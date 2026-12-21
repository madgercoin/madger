/** Bounded public interior of EXT-04-B02. No invented canal, stair or
 * berth connector. Dispatch and archives remain closed pending permissions.
 * Stations are provisional gameplay positions, not source furnishings. */
import {accordWalls,stepLatchford} from './latchford-layout.mjs';
import {reedbankOverlaps} from './reedbank-layout.mjs';
import {settlementCameraInput} from './hub-layout.mjs';
export const MILLMERE_BLUEPRINT_SHA='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8';
export const MILLMERE_FLOOR=1.2;
export const MILLMERE_RADIUS=.37;
export const MILLMERE_SPAWN=Object.freeze([0,-7,MILLMERE_FLOOR]);
export const MILLMERE_ROOMS=Object.freeze(['Public reading','Passage/stairs']);
export const MILLMERE_STATIONS=Object.freeze([
 Object.freeze({id:'public-records',name:'Public canal notices',room:'Public reading',at:Object.freeze([-8,-6,MILLMERE_FLOOR])}),
 Object.freeze({id:'departure',name:'Records House exit',room:'Passage/stairs',at:Object.freeze([0,-7,MILLMERE_FLOOR])}),
]);
export const stepMillmere=stepLatchford;
const finite3=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// The measured wall/door hulls are fixed for this layout's lifetime. Index
// their expanded bounds once for ordinary walking and interaction rays.
// Keep the original rounded-contact test and exhaustive fallback for larger
// radii; never infer public access from the index itself.
function indexMillmereSolids(solids){
 const cell=2,pad=.5+1e-8,cells=new Map(),empty=[];
 const key=(x,n)=>x+':'+n;
 for(const solid of solids){
  const [x,n,w,d]=solid.box;
  for(let i=Math.floor((x-w/2-pad)/cell);i<=Math.floor((x+w/2+pad)/cell);i++)
   for(let j=Math.floor((n-d/2-pad)/cell);j<=Math.floor((n+d/2+pad)/cell);j++){
    const k=key(i,j);if(!cells.has(k))cells.set(k,[]);cells.get(k).push(solid);
   }
 }
 return (x,n,radius)=>radius<=.5?(cells.get(key(Math.floor(x/cell),Math.floor(n/cell)))??empty):solids;
}
export function createMillmereLayout(source){
 if(source?.schema!==1||source.id!=='millmere-records'||source.canonicalId!=='EXT-04-B02'||source.source?.blueprint?.sha256!==MILLMERE_BLUEPRINT_SHA||source.settlement?.id!=='EXT-04'||source.buildings?.length!==59||source.doors?.length!==118||source.plans?.length!==3)throw Error('Unsupported Millmere source');
 const plan=source.plans.find(p=>p.id===source.canonicalId);
 if(!plan||plan.settlement!=='EXT-04'||!eq(plan.center_m,[0,0,1.2])||plan.width_m!==24||plan.depth_m!==18||plan.rotation_deg!==0||plan.wall_m!==.25||plan.floor_height_m!==3.2||plan.levels!==2||plan.floors?.length!==2||plan.floors[0].z_m!==0)throw Error('Unreviewed Records House geometry');
 const expectedRooms=[['Public reading',0,0,10,8],['Dispatch',14,0,10,8],['Passage/stairs',10,0,4,18],['Archive A',0,8,10,10],['Archive B',14,8,10,10]];
 if(!eq(plan.floors[0].rooms.map(r=>[r.name,r.x,r.y,r.w,r.d]),expectedRooms)||!eq(plan.floors[0].internal_doors.map(d=>[d.rooms,d.orientation,d.center_m,d.width_m]),[
 [['Passage/stairs','Public reading'],'V',[10,4],1.2],
 [['Passage/stairs','Dispatch'],'V',[14,4],1.2],
 [['Archive A','Passage/stairs'],'V',[10,13],1.2],
 [['Archive B','Passage/stairs'],'V',[14,13],1.2],
 ])||!eq(plan.entry,{side:'S',offset_m:0,width_m:2.4})||!eq(plan.secondary_exit,{side:'N',offset_m:0,width_m:1.8}))throw Error('Unreviewed Records House rooms or openings');
 const exterior=source.doors.filter(d=>d.building===plan.id);
 if(exterior.length!==2||!exterior.some(d=>d.side==='S'&&eq(d.center_m,[0,-9,1.2])&&d.width_m===2.4)||!exterior.some(d=>d.side==='N'&&eq(d.center_m,[0,9,1.2])&&d.width_m===1.8))throw Error('Unreviewed Records House exterior');
 const rooms=plan.floors[0].rooms.map(r=>({...r,x:r.x-12,n:r.y-9}));
 const roomAt=(x,n)=>rooms.find(r=>x>=r.x&&x<r.x+r.w&&n>=r.n&&n<r.n+r.d)?.name??null;
 const wallSegments=accordWalls(plan);
 const closedDoors=plan.floors[0].internal_doors.filter(d=>!d.rooms.every(r=>MILLMERE_ROOMS.includes(r))).map(d=>({id:d.rooms.find(r=>r!=='Passage/stairs'),box:[d.center_m[0]-12,d.center_m[1]-9,.12,d.width_m]}));
 for(const d of exterior)closedDoors.push({id:d.id,box:[d.center_m[0],d.center_m[1],d.width_m,.12]});
 const solids=[...wallSegments,...closedDoors],candidates=indexMillmereSolids(solids);
 const groundAt=(x,n,h=MILLMERE_FLOOR,radius=MILLMERE_RADIUS)=>{
  if(![x,n,h,radius].every(Number.isFinite)||radius<0||h!==MILLMERE_FLOOR||Math.abs(x)>12-radius||Math.abs(n)>9-radius||!MILLMERE_ROOMS.includes(roomAt(x,n)))return null;
  return candidates(x,n,radius).some(s=>reedbankOverlaps(x,n,radius,s.box))?null:MILLMERE_FLOOR;
 };
 const traceClear=(a,b)=>{
  if(!finite3(a)||!finite3(b)||a[2]!==MILLMERE_FLOOR||b[2]!==MILLMERE_FLOOR||groundAt(...a,.05)===null||groundAt(...b,.05)===null)return false;
  // A same-room segment stays inside its convex measured room and the
  // inset exterior bounds. If its entire rectangle also clears every
  // solid by more than the sight radius, every original sample is safe.
  // Near walls, corners and cross-room rays retain the exact sampled test.
  if(roomAt(a[0],a[1])===roomAt(b[0],b[1])){
   const minX=Math.min(a[0],b[0]),maxX=Math.max(a[0],b[0]),minN=Math.min(a[1],b[1]),maxN=Math.max(a[1],b[1]),margin=.05+1e-8;
   if(solids.every(({box:[x,n,w,d]})=>minX-(x+w/2)>margin||(x-w/2)-maxX>margin||minN-(n+d/2)>margin||(n-d/2)-maxN>margin))return true;
  }
  const steps=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.05));
  for(let i=1;i<steps;i++)if(groundAt(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,MILLMERE_FLOOR,.05)===null)return false;
  return true;
 };
 const spawnAt=p=>{
  const [x,n]=finite3(p)&&groundAt(...p)!==null?p:MILLMERE_SPAWN;
  return {x,n,h:MILLMERE_FLOOR,vx:0,vn:0,heading:0,distance:0,clock:0};
 };
 const nearestStation=(s,radius=2.2)=>{
  if(!Number.isFinite(radius)||radius<0||groundAt(s.x,s.n,s.h)===null)return null;
  let best=null,dist=radius;
  for(const station of MILLMERE_STATIONS){
   const d=Math.hypot(s.x-station.at[0],s.n-station.at[1]);
   if(station.room===roomAt(s.x,s.n)&&d<=dist&&traceClear([s.x,s.n,s.h],station.at)){best=station;dist=d;}
  }
  return best;
 };
 if(groundAt(...MILLMERE_SPAWN)===null||MILLMERE_STATIONS.some(s=>groundAt(...s.at)===null))throw Error('Unsafe Millmere staging');
 // The single measured public opening is only 1.2 m wide. A sprinting
 // body can overshoot its approach between ordinary input updates. Offer a
 // local walking cue, including in free exploration; never change input,
 // collision, routes, stage or permissions.
 const publicDoor=plan.floors[0].internal_doors.find(d=>d.rooms.every(r=>MILLMERE_ROOMS.includes(r)));
 const doorX=publicDoor.center_m[0]-12,doorN=publicDoor.center_m[1]-9;
 const doorwayWalkRecommended=p=>finite3(p)&&groundAt(...p)!==null&&Math.hypot(p[0]-doorX,p[1]-doorN)<=3;
 return {source,plan,rooms,roomAt,wallSegments,closedDoors,groundAt,traceClear,spawnAt,nearestStation,doorwayWalkRecommended};
}

/** Advisory route only. Uses the walker's radius, not the much thinner
 * interaction sightline. No movement, permissions or profile changes. */
function segmentBoxDistance(a,b,box){
 const [x,n,w,d]=box,lo=[x-w/2,n-d/2],hi=[x+w/2,n+d/2],delta=[b[0]-a[0],b[1]-a[1]];
 let enter=0,exit=1;
 for(let k=0;k<2;k++){
  if(delta[k]===0){if(a[k]<lo[k]||a[k]>hi[k]){enter=1;exit=0;break;}continue;}
  const t0=(lo[k]-a[k])/delta[k],t1=(hi[k]-a[k])/delta[k];
  enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1));
 }
 if(enter<=exit)return 0;
 const pointBox=p=>Math.hypot(p[0]-Math.max(lo[0],Math.min(hi[0],p[0])),p[1]-Math.max(lo[1],Math.min(hi[1],p[1])));
 const length2=delta[0]**2+delta[1]**2;
 const cornerDistance=(x,n)=>{
  const t=length2===0?0:Math.max(0,Math.min(1,((x-a[0])*delta[0]+(n-a[1])*delta[1])/length2));
  return Math.hypot(x-a[0]-t*delta[0],n-a[1]-t*delta[1]);
 };
 return Math.min(pointBox(a),pointBox(b),cornerDistance(lo[0],lo[1]),cornerDistance(lo[0],hi[1]),cornerDistance(hi[0],lo[1]),cornerDistance(hi[0],hi[1]));
}
export function millmereWalkSegment(layout,a,b){
 if(!finite3(a)||!finite3(b)||layout.groundAt(...a)===null||layout.groundAt(...b)===null)return false;
 // The public union is L-shaped. A cross-room segment must cross its
 // shared x=-2 edge inside the reading-room interval, not through archives.
 if((a[0]<-2)!==(b[0]<-2)){
  const t=(-2-a[0])/(b[0]-a[0]),n=a[1]+t*(b[1]-a[1]);
  if(n< -9||n>= -1)return false;
 }
 // Broad phase: when the segment's entire bounding rectangle is farther
 // than one full body radius on an axis, the exact distance cannot block it.
 // Use a full radius here (not the contact epsilon); near-wall and corner
 // cases retain the original exact distance and strict acceptance predicate.
 const minX=Math.min(a[0],b[0]),maxX=Math.max(a[0],b[0]),minN=Math.min(a[1],b[1]),maxN=Math.max(a[1],b[1]);
 for(const group of [layout.wallSegments,layout.closedDoors])for(const {box} of group){
  const [x,n,w,d]=box;
  if(minX-(x+w/2)>MILLMERE_RADIUS||(x-w/2)-maxX>MILLMERE_RADIUS||minN-(n+d/2)>MILLMERE_RADIUS||(n-d/2)-maxN>MILLMERE_RADIUS)continue;
  if(!(segmentBoxDistance(a,b,box)>=MILLMERE_RADIUS-1e-8))return false;
 }
 return true;
}
function solveMillmereObjectiveRoute(layout,position,stage,cache){
 if(stage!==0&&stage!==1||!finite3(position)||layout.groundAt(...position)===null)return null;
 const goal=MILLMERE_STATIONS[stage].at;
 const door=layout.plan.floors[0].internal_doors.find(d=>d.rooms.every(r=>MILLMERE_ROOMS.includes(r)));
 // The sole measured public opening. Side approaches are advisory staging.
 const [x,n]=[door.center_m[0]-12,door.center_m[1]-9];
 // Fixed geometry is owned by one mounted Records House. Keep the
 // directional edge costs per objective so the original ordering and
 // floating-point distances remain unchanged. The moving start is never cached.
 const fixed=cache?.[stage]??{points:[[...goal],[x+.7,n,MILLMERE_FLOOR],[x-.7,n,MILLMERE_FLOOR],[0,0,MILLMERE_FLOOR],[-7,-5,MILLMERE_FLOOR]],links:new Map()};
 if(cache)cache[stage]=fixed;
 const nodes=[[...position],...fixed.points];
 // Align with the measured public opening before crossing. A mathematically
 // clear diagonal can still steer a moving body into the narrow door jamb.
 // Keep a small steering margin outside the collision hull, not a new wall.
 const eastApproach=2,westApproach=3,destination=goal[0]<x?westApproach:eastApproach;
 const dx=Math.abs(position[0]-x),dn=Math.abs(position[1]-n);
 const clearance=door.width_m/2-MILLMERE_RADIUS;
 const inThroat=dx<layout.plan.wall_m/2+MILLMERE_RADIUS+.055&&dn<=clearance+1e-8;
 const oppositeSide=(position[0]<x)!==(goal[0]<x);
 // Replanning while approaching or crossing must not demand an exact visit
 // to the near waypoint, nor point back at it halfway through the doorway.
 const aligned=oppositeSide&&dx<=1&&dn<=clearance/2;
 const exitThroat=(inThroat||aligned)&&millmereWalkSegment(layout,position,nodes[destination]);
 const distance=Array(nodes.length).fill(Infinity),previous=Array(nodes.length).fill(-1),done=new Set();
 distance[0]=0;
 while(done.size<nodes.length){
  let next=-1;
  for(let i=0;i<nodes.length;i++)if(!done.has(i)&&(next===-1||distance[i]<distance[next]))next=i;
  if(next===-1||!Number.isFinite(distance[next]))return null;
  if(next===1){
   const points=[];for(let i=1;i!==-1;i=previous[i])points.unshift([...nodes[i]]);
   return {points,distance:distance[1],station:MILLMERE_STATIONS[stage].id};
  }
  done.add(next);
  for(let i=0;i<nodes.length;i++)if(!done.has(i)){
   const key=next*nodes.length+i;
   let edge=cache&&next!==0?fixed.links.get(key):undefined;
   if(edge===undefined){
    const a=nodes[next],b=nodes[i],crosses=(a[0]<x)!==(b[0]<x);
    const portal=(next===eastApproach&&i===westApproach)||(next===westApproach&&i===eastApproach);
    const allowed=next===0&&exitThroat?i===destination:!crosses||portal;
    edge=allowed&&millmereWalkSegment(layout,a,b)?Math.hypot(a[0]-b[0],a[1]-b[1]):Infinity;
    if(cache&&next!==0)fixed.links.set(key,edge);
   }
   const cost=distance[next]+edge;
   if(cost<distance[i]){distance[i]=cost;previous[i]=next;}
  }
 }
 return null;
}

/** Standalone route calculation for arbitrary layout snapshots. */
export function millmereObjectiveRoute(layout,position,stage){
 return solveMillmereObjectiveRoute(layout,position,stage,null);
}
/** Reuse only fixed visibility edges for the lifetime of this immutable
 * measured layout. Every live position is checked again; completed or
 * invalid objectives still return null. Returned points are caller-owned. */
export function createMillmereObjectiveGuide(layout){
 const cache=[null,null];
 return (position,stage)=>solveMillmereObjectiveRoute(layout,position,stage,cache);
}

/** Visible, camera-relative advice for the next measured walking waypoint.
 * Use the very same camera basis as locomotion, including during orbit
 * damping. A cue never moves the player or authorizes a station interaction. */
export function millmereGuideCue(route,position,station,eye,look,orbit){
 if(!route||!finite3(position))return null;
 if(station?.id===route.station)return 'Interact now';
 const next=route.points?.[1];
 if(!finite3(next)||!eye||!look||!Number.isFinite(orbit))return null;
 const dx=next[0]-position[0],dn=next[1]-position[1];
 if(Math.hypot(dx,dn)<1e-6)return null;
 const right=settlementCameraInput(1,0,false,eye,look,orbit);
 const angle=Math.atan2(dx*right.x+dn*right.n,-dx*right.n+dn*right.x);
 const index=(Math.round(angle/(Math.PI/4))+8)%8;
 return 'Stick: '+['forward','forward-right','right','back-right','back','back-left','left','forward-left'][index];
}

/** Exact advisory stick bearing for the next measured walking waypoint.
 * Unlike the eight-way text, this preserves the full analogue direction at
 * narrow doors. It uses the displayed camera and never generates input. */
export function millmereGuideBearing(route,position,station,eye,look,orbit){
 if(!route||!finite3(position)||station?.id===route.station)return null;
 const next=route.points?.[1];
 if(!finite3(next)||!eye||!look||!Number.isFinite(orbit))return null;
 const dx=next[0]-position[0],dn=next[1]-position[1],length=Math.hypot(dx,dn);
 if(length<1e-6||!Number.isFinite(length))return null;
 const right=settlementCameraInput(1,0,false,eye,look,orbit);
 return {x:(dx*right.x+dn*right.n)/length,n:(-dx*right.n+dn*right.x)/length};
}


/** Advisory touch target, including analogue strength. A rim-only marker
 * tells a player to hold full speed even a fraction of a metre from a
 * narrow-door waypoint. Use the same 48 px input radius for display and
 * capture; this is advice only, never an input or access grant. */
export const MILLMERE_STICK_RADIUS=48;
export function millmereGuideStick(route,position,station,eye,look,orbit,sprint=false){
 const bearing=millmereGuideBearing(route,position,station,eye,look,orbit);
 if(!bearing)return null;
 // The HUD samples the walking route every 150+ ms. A one-second held
 // touch at the old intermediate gain could oscillate across a narrow
 // doorway approach at 4–10 Hz. Limit advisory strength near waypoints
 // without reducing direct-objective gain or changing physical movement.
 const next=route.points[1],gain=route.points.length>2?.25:.9;
 // Preserve the walking target velocity even with sprint selected. Advice
 // stays analogue; the player still chooses input and the movement mode.
 const strength=Math.min(1,Math.hypot(next[0]-position[0],next[1]-position[1])*gain)*(sprint?7.2/14:1);
 return {x:bearing.x*strength,n:bearing.n*strength,strength};
}

/** Route/station sensing stays at the existing HUD cadence; its camera-relative
 * projection must follow every actually drawn frame. Force a fresh sample on
 * mount and accepted station interaction, even within the same interval. */
export function createMillmereHudCadence(refresh,project){
 let last=-Infinity,lastStation=undefined;
 return (now,force=false,stationId=undefined)=>{
  // The actual station boundary changes the available interaction. Publish
  // that boundary on the next drawn frame, without solving paths every frame.
  if(force||stationId!==lastStation||now-last>150){refresh();last=now;lastStation=stationId;}
  project();
 };
}

/** Control availability follows the live save/lifecycle gate, independently
 * of sampled walking guidance. Avoid repeated DOM mutations on stable frames. */
export function syncMillmereControls(interact,run,exit,station,blocked){
 const disabled=Boolean(blocked);
 for(const [control,value] of [[interact,disabled||!station],[run,disabled],[exit,disabled]]){
  if(control.disabled!==value)control.disabled=value;
 }
}
