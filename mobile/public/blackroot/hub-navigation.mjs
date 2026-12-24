/** Collision-checked advisory routes for the measured public Burrow.
 * The graph is derived offline so startup never runs the geometric survey.
 * No movement, quest or permission state is written by this module.
 */
import {groundAt,STATIONS,hubNavigationSegment} from './hub-layout.mjs';
import {HUB_NAV_POINTS,HUB_NAV_LINKS} from './hub-navigation-data.mjs';
const CELL=9,points=HUB_NAV_POINTS;
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const key=(x,n)=>x+':'+n;
const bins=new Map(),edges=points.map(()=>[]);
for(let i=0;i<points.length;i++){
 const p=points[i],k=key(Math.floor(p[0]/CELL),Math.floor(p[1]/CELL));
 if(!bins.has(k))bins.set(k,[]);
 bins.get(k).push(i);
}
for(const [i,j] of HUB_NAV_LINKS){
 const cost=distance(points[i],points[j]);edges[i].push([j,cost]);edges[j].push([i,cost]);
}
/** Exact destination field on the measured sparse graph. Heap ordering
 * includes vertex ID, preserving the previous ascending-ID tie break and
 * strict-relaxation semantics. Stale entries can never settle a vertex. */
export function buildHubNavigationField(adjacency,goal){
 const costs=new Float64Array(adjacency.length).fill(Infinity),next=new Int32Array(adjacency.length).fill(-1),done=new Uint8Array(adjacency.length);
 const heap=[],before=(a,b)=>a.cost<b.cost||(a.cost===b.cost&&a.i<b.i);
 const push=(i,cost)=>{
  const entry={i,cost};let k=heap.length;heap.push(entry);
  while(k>0){const p=(k-1)>>1;if(!before(entry,heap[p]))break;heap[k]=heap[p];k=p;}
  heap[k]=entry;
 };
 const pop=()=>{
  const first=heap[0],last=heap.pop();
  if(heap.length){let k=0;
   while(k*2+1<heap.length){let child=k*2+1;
    if(child+1<heap.length&&before(heap[child+1],heap[child]))child++;
    if(!before(heap[child],last))break;
    heap[k]=heap[child];k=child;
   }
   heap[k]=last;
  }
  return first;
 };
 costs[goal]=0;push(goal,0);
 while(heap.length){
  const {i,cost}=pop();
  if(done[i]||cost!==costs[i])continue;
  done[i]=1;
  for(const [j,w] of adjacency[i])if(!done[j]&&cost+w<costs[j]){
   costs[j]=cost+w;next[j]=i;push(j,costs[j]);
  }
 }
 return {goal,costs,next};
}
const fields=new Map();
function fieldFor(id){
 if(fields.has(id))return fields.get(id);
 const station=STATIONS.find(s=>s.id===id);
 if(!station)return null;
 const goal=points.findIndex(p=>distance(p,station.at)<1e-5&&Math.abs(p[2]-station.at[2])<.05);
 if(goal<0)return null;
 const field=buildHubNavigationField(edges,goal);fields.set(id,field);return field;
}
/** Share only exact, live start validation and candidate visibility across
 * objectives in one synchronous HUD sample. No cross-frame cache and no
 * change to destination costs, tie breaking or collision decisions. */
export function hubObjectiveRoutes(state,ids){
 const start=[state?.x,state?.n,state?.h];
 const unavailable=()=>ids.map(()=>null);
 if(!start.every(Number.isFinite))return unavailable();
 const h=groundAt(...start);
 if(h===null||Math.abs(h-start[2])>.05)return unavailable();
 start[2]=h;
 const x=Math.floor(start[0]/CELL),n=Math.floor(start[1]/CELL),near=[];
 for(let dx=-1;dx<=1;dx++)for(let dn=-1;dn<=1;dn++)
  for(const i of bins.get(key(x+dx,n+dn))??[]){
   const d=distance(start,points[i]);
   if(d<=CELL)near.push({i,d});
  }
 const visibility=new Map();
 return ids.map(id=>{
  const f=fieldFor(id);
  if(!f)return null;
  const candidates=[];
  for(const {i,d} of near)if(Number.isFinite(f.costs[i]))candidates.push({i,cost:d+f.costs[i]});
  candidates.sort((a,b)=>a.cost-b.cost||a.i-b.i);
  // Each live edge still uses the same swept public surface. Cache both
  // acceptance and rejection only within this exact synchronous sample.
  const best=candidates.find(({i})=>{
   if(!visibility.has(i))visibility.set(i,hubNavigationSegment(start,points[i]));
   return visibility.get(i);
  });
  if(!best)return null;
  const path=[[...start]];
  let i=best.i;
  for(let count=0;count<points.length&&i>=0;count++){
   const p=points[i];
   if(distance(path[path.length-1],p)>1e-8||Math.abs(path[path.length-1][2]-p[2])>1e-8)path.push([...p]);
   if(i===f.goal)return {points:path,distance:best.cost};
   i=f.next[i];
  }
  return null;
 });
}
export function hubObjectiveRoute(state,id){
 return hubObjectiveRoutes(state,[id])[0];
}

/** Advisory custom-pin routing on the measured public graph. The virtual
 * destination is local to this call and never mutates station fields or
 * permissions. Walking distance is horizontal metres, as for objectives. */
export function hubWaypointRoute(state,waypoint){
 const start=[state?.x,state?.n,state?.h];
 if(!start.every(Number.isFinite)||!Array.isArray(waypoint)||waypoint.length!==3||!waypoint.every(Number.isFinite))return null;
 const goal=[...waypoint];
 for(const p of [start,goal]){
  const h=groundAt(...p);
  if(h===null||Math.abs(h-p[2])>.05)return null;
  p[2]=h;
 }
 const direct=distance(start,goal);
 if(direct<=CELL&&hubNavigationSegment(start,goal))return {points:direct===0&&start[2]===goal[2]?[start]:[start,goal],distance:direct};
 const local=p=>{
  const x=Math.floor(p[0]/CELL),n=Math.floor(p[1]/CELL),result=[];
  for(let dx=-1;dx<=1;dx++)for(let dn=-1;dn<=1;dn++)
   for(const i of bins.get(key(x+dx,n+dn))??[]){
    const d=distance(p,points[i]);if(d<=CELL)result.push({i,d});
   }
  return result;
 };
 const exits=local(goal).filter(({i})=>hubNavigationSegment(points[i],goal));
 if(!exits.length)return null;
 const goalId=points.length,adjacency=edges.slice();
 adjacency.push(exits.map(({i,d})=>[i,d]));
 for(const {i,d} of exits)adjacency[i]=[...adjacency[i],[goalId,d]];
 const field=buildHubNavigationField(adjacency,goalId);
 const candidates=local(start).filter(({i})=>Number.isFinite(field.costs[i])).map(({i,d})=>({i,cost:d+field.costs[i]}));
 candidates.sort((a,b)=>a.cost-b.cost||a.i-b.i);
 const best=candidates.find(({i})=>hubNavigationSegment(start,points[i]));
 if(!best)return null;
 const path=[start];let i=best.i;
 for(let count=0;count<=points.length&&i>=0;count++){
  const p=i===goalId?goal:points[i],last=path.at(-1);
  if(p.some((v,j)=>v!==last[j]))path.push([...p]);
  if(i===goalId)return {points:path,distance:best.cost};
  i=field.next[i];
 }
 return null;
}
