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
const fields=new Map();
function fieldFor(id){
 if(fields.has(id))return fields.get(id);
 const station=STATIONS.find(s=>s.id===id);
 if(!station)return null;
 const goal=points.findIndex(p=>distance(p,station.at)<1e-5&&Math.abs(p[2]-station.at[2])<.05);
 if(goal<0)return null;
 const costs=new Float64Array(points.length).fill(Infinity),next=new Int32Array(points.length).fill(-1),done=new Uint8Array(points.length);
 costs[goal]=0;
 // Small bounded graph; cached once per actual station, never per frame.
 for(let count=0;count<points.length;count++){
  let i=-1,best=Infinity;
  for(let j=0;j<points.length;j++)if(!done[j]&&costs[j]<best){i=j;best=costs[j];}
  if(i<0)break;
  done[i]=1;
  for(const [j,w] of edges[i])if(!done[j]&&best+w<costs[j]){costs[j]=best+w;next[j]=i;}
 }
 const field={goal,costs,next};fields.set(id,field);return field;
}
export function hubObjectiveRoute(state,id){
 const start=[state?.x,state?.n,state?.h];
 if(!start.every(Number.isFinite))return null;
 const h=groundAt(...start);
 if(h===null||Math.abs(h-start[2])>.05)return null;
 start[2]=h;
 const f=fieldFor(id);
 if(!f)return null;
 const x=Math.floor(start[0]/CELL),n=Math.floor(start[1]/CELL),candidates=[];
 for(let dx=-1;dx<=1;dx++)for(let dn=-1;dn<=1;dn++)
  for(const i of bins.get(key(x+dx,n+dn))??[]){
   const d=distance(start,points[i]);
   if(d<=CELL&&Number.isFinite(f.costs[i]))candidates.push({i,cost:d+f.costs[i]});
  }
 candidates.sort((a,b)=>a.cost-b.cost||a.i-b.i);
 // Validate the live connection, not just the distance to the nearest node.
 // A wrong-floor or canal-side point must not be suggested as a shortcut.
 const best=candidates.find(c=>hubNavigationSegment(start,points[c.i]));
 if(!best)return null;
 const path=[start];
 let i=best.i;
 for(let count=0;count<points.length&&i>=0;count++){
  const p=points[i];
  if(distance(path[path.length-1],p)>1e-8||Math.abs(path[path.length-1][2]-p[2])>1e-8)path.push([...p]);
  if(i===f.goal)return {points:path,distance:best.cost};
  i=f.next[i];
 }
 return null;
}
