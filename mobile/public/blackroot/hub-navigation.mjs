/** Collision-checked advisory routes for the measured public Burrow.
 * The graph is derived offline so startup never runs the geometric survey.
 * No movement, quest or permission state is written by this module.
 */
import {groundAt,STATIONS,PUBLIC_COURTS,hubNavigationSegment} from './hub-layout.mjs';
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
  // Choose the same least-cost/ascending-ID entry without sorting a fresh
  // candidate list for every objective. An invalid live edge can never win
  // another objective in this synchronous sample. Every unknown edge still
  // receives the original swept collision check before it can be selected.
  let best=null;
  for(let attempt=0;attempt<near.length;attempt++){
   let index=-1,cost=Infinity;
   for(const {i,d} of near){
    if(visibility.get(i)===false||!Number.isFinite(f.costs[i]))continue;
    const c=d+f.costs[i];
    if(c<cost||(c===cost&&i<index)){index=i;cost=c;}
   }
   if(index<0)break;
   if(!visibility.has(index))visibility.set(index,hubNavigationSegment(start,points[index]));
   if(visibility.get(index)){best={i:index,cost};break;}
  }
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
 return createHubWaypointPlanner()(state,waypoint);
}

/** One mount-local destination field. Reuse only the exact normalized pin;
 * every moved origin still validates the live surface and swept entry edge. */
export function createHubWaypointPlanner(){
 let planned=null;
 return (state,waypoint)=>{
  if(!Array.isArray(waypoint)||waypoint.length!==3||!waypoint.every(Number.isFinite)){planned=null;return null;}
  const start=[state?.x,state?.n,state?.h],goal=[...waypoint];
  if(!start.every(Number.isFinite))return null;
  for(const p of [start,goal]){
   const h=groundAt(...p);
   if(h===null||Math.abs(h-p[2])>.05)return null;
   p[2]=h;
  }
  if(planned&&goal.some((v,i)=>v!==planned.goal[i]))planned=null;
  const direct=distance(start,goal);
  if(direct<=CELL&&hubNavigationSegment(start,goal))return {points:direct===0&&start[2]===goal[2]?[start]:[start,goal],distance:direct};
  // Open courts support free diagonal walking. Prefer an exact straight
  // advisory line over the graph's artificial detours, but never extend the
  // existing 9 m swept-edge contract or allow a shortcut between floors.
  if(direct>CELL&&direct<=CELL*3&&start[2]===goal[2]&&PUBLIC_COURTS.some(c=>
   start[2]===c.h&&[start,goal].every(p=>Math.abs(p[0]-c.x)<=c.w/2&&Math.abs(p[1]-c.n)<=c.d/2))){
   const path=[start],parts=Math.ceil(direct/(CELL-.1));
   for(let i=1;i<=parts;i++){
    const t=i/parts,p=i===parts?goal:[start[0]+(goal[0]-start[0])*t,start[1]+(goal[1]-start[1])*t,start[2]];
    if(!hubNavigationSegment(path.at(-1),p))break;
    path.push(p);
   }
   if(path.length===parts+1)return {points:path,distance:direct};
  }
  const local=p=>{
   const x=Math.floor(p[0]/CELL),n=Math.floor(p[1]/CELL),result=[];
   for(let dx=-1;dx<=1;dx++)for(let dn=-1;dn<=1;dn++)
    for(const i of bins.get(key(x+dx,n+dn))??[]){
     const d=distance(p,points[i]);if(d<=CELL)result.push({i,d});
    }
   return result;
  };
  const goalId=points.length;
  if(!planned){
   const exits=local(goal).filter(({i})=>hubNavigationSegment(points[i],goal));
   let field=null;
   if(exits.length){
    const adjacency=edges.slice();
    adjacency.push(exits.map(({i,d})=>[i,d]));
    for(const {i,d} of exits)adjacency[i]=[...adjacency[i],[goalId,d]];
    field=buildHubNavigationField(adjacency,goalId);
   }
   planned={goal,field};
  }
  const {field}=planned;
  if(!field)return null;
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
 };
}

/** In-world advisory turn marker at the HUD cadence. A changed or cleared
 * pin invalidates immediately, even when stationary. No input or progression
 * is synthesized. Arrival is descriptive and never clears the user's pin. */
export function createHubWaypointTracker(plan=createHubWaypointPlanner()){
 let sample=null;
 return (state,pin,now)=>{
  if(!Array.isArray(pin)||pin.length!==3||!pin.every(Number.isFinite)){
   if(sample)plan(state,null);
   sample=null;return null;
  }
  const pose=[state?.x,state?.n,state?.h];
  if(!pose.every(Number.isFinite)||!Number.isFinite(now)){sample=null;return null;}
  const changed=!sample||pin.some((v,i)=>v!==sample.pin[i]);
  const moved=sample?Math.hypot(pose[0]-sample.pose[0],pose[1]-sample.pose[1],pose[2]-sample.pose[2]):Infinity;
  const reached=Math.hypot(pose[0]-pin[0],pose[1]-pin[1])<=.6&&Math.abs(pose[2]-pin[2])<=.25;
  // A proportional stick can settle within a fraction of a metre of an
  // intermediate graph vertex. Refresh near the turn even below the normal
  // movement threshold; skip that vertex only with a fresh swept edge.
  const atTurn=sample?.next&&distance(pose,sample.next)<=.75&&moved>=.01;
  if(changed||reached!==sample.reached||now<sample.at||((moved>=.25||atTurn)&&now-sample.at>=150)){
   let route=plan(state,pin);
   if(route?.points.length>2&&distance(route.points[0],route.points[1])<=.75&&hubNavigationSegment(route.points[0],route.points[2])){
    const [a,b,c]=route.points;
    route={points:[a,...route.points.slice(2)],distance:route.distance-distance(a,b)-distance(b,c)+distance(a,c)};
   }
   const arrived=Boolean(route&&reached);
   const next=route&&!arrived&&route.points.length>2?[...route.points[1]]:null;
   const text=arrived?'Custom pin reached':route?'Custom pin · '+Math.round(route.distance)+' m walk · '+(next?'Follow cyan ring':'Gold destination'):'Custom pin · No surveyed walking route';
   sample={pin:[...pin],pose,at:now,reached,arrived,next,text,route};
  }
  return sample;
 };
}

/** Custom guidance temporarily owns the one stick cue, never the quest.
 * A cleared, reached or unconnected pin restores the original objective.
 * The route is advisory and its first turn is reprojected from the live pose. */
export function selectBurrowStickGuide(objective,pinGuide,state){
 if(!pinGuide?.route||pinGuide.arrived||pinGuide.route.points.length<2)return objective;
 const pose=[state.x,state.n,state.h];
 if(!pose.every(Number.isFinite))return objective;
 return {route:pinGuide.route,pose,ready:false,base:'Custom waypoint',kind:'custom'};
}
