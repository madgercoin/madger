/** EXT-01-B01's measured ground floor. This deliberately has no exterior
 * surface adapter: its +2.4 m floor is entered by an explicit staged transition.
 * The complete two-floor source and all props remain in the canonical subset. */
import { accordWalls,stepLatchford } from './latchford-layout.mjs';
export const REEDBANK_BLUEPRINT_SHA='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8';
export const REEDBANK_LIVING_SHA='d75c96d682b335211209c231557d8c681ae61551672acd57afb075d0aa13d627';
export const REEDBANK_FLOOR=2.4;
// Narrow measured carry doorways need slower advisory approach velocity for
// held touches. This does not alter the player's physical movement controls.
export const REEDBANK_GUIDE_INTERMEDIATE_GAIN=.25;
export const REEDBANK_SPAWN=Object.freeze([-120,-8,REEDBANK_FLOOR]);
export const REEDBANK_ROOMS=Object.freeze(['Common room','Kitchen','Passage/stairs']);
export const reedbankCarry=stage=>stage===2?'empty':stage===3?'prepared':null;
export const reedbankRadius=stage=>reedbankCarry(stage)?.52:.37;
export const REEDBANK_STATIONS=Object.freeze([
 {id:'serving',name:'Long serving table',prop:'INT-EXT-01-B01-P01',room:'Common room',at:[-129.95,-8.825,2.4]},
 {id:'basket',name:'Repaired river basket',prop:'INT-EXT-01-B01-P04',room:'Common room',at:[-123.35,-2.95,2.4]},
 {id:'wash',name:'Covered wash bench',prop:'INT-EXT-01-B01-P08',room:'Kitchen',at:[-110.05,-3.175,2.4]},
 {id:'token',name:'Red-token bowl',prop:'INT-EXT-01-B01-P02',room:'Common room',at:[-130.65,-2.95,2.4]},
 {id:'departures',name:'Reedbank departures',room:'Passage/stairs',at:[-120,-8.4,2.4]},
]);
export const REEDBANK_OBJECTIVES=Object.freeze([
 {station:'serving',text:'Offer a hand at the serving table'},
 {station:'basket',text:'Collect the repaired river basket'},
 {station:'wash',text:'Carry the basket to the covered wash bench'},
 {station:'basket',text:'Return the prepared basket to its place'},
 {station:'serving',text:'Report back at the serving table'},
 {station:'departures',text:'Carry errand complete · explore or view departures'},
]);
export const reedbankObjective=stage=>REEDBANK_OBJECTIVES[stage]??REEDBANK_OBJECTIVES[0];
export const reedbankPosition=s=>[s.x,s.n,s.h];
export const stepReedbank=stepLatchford;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite3=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
export function reedbankOverlaps(x,n,r,box){
 const [cx,cn,w,d]=box;
 if(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)return true;
 const dx=x-clamp(x,cx-w/2,cx+w/2),dn=n-clamp(n,cn-d/2,cn+d/2),limit=r-1e-8;
 // A circle cannot reach the box if either axis alone exceeds its radius.
 // Retain the exact rounded-corner test and original strict contact tolerance.
 if(Math.abs(dx)>=limit||Math.abs(dn)>=limit)return false;
 return Math.hypot(dx,dn)<limit;
}
/** Mesh envelopes stay at the exact source centers. The portable basket is
 * interpreted inside its placement envelope and uses its visible compact hull. */
export function reedbankFurniture(source){
 return source.landmark.props.filter(p=>p.room==='Common room'||p.room==='Kitchen').map(p=>({
  ...p,box:[p.world_center_m[0],p.world_center_m[1],...(p.id.endsWith('-P04')?[.56,.4]:[p.width_m,p.depth_m])],
 }));
}
export function createReedbankLayout(source){
 if(source?.schema!==1||source.id!=='reedbank-kitchen'||source.canonicalId!=='EXT-01-B01'||source.source?.blueprint?.sha256!==REEDBANK_BLUEPRINT_SHA||source.source?.livingPlaces?.sha256!==REEDBANK_LIVING_SHA)throw Error('Unsupported Reedbank Kitchen source.');
 const plan=source.kitchen;
 if(plan?.id!=='EXT-01-B01'||plan.width_m!==24||plan.depth_m!==20||plan.levels!==2||plan.rotation_deg!==0||plan.wall_m!==.25||plan.floor_height_m!==3.2||JSON.stringify(plan.center_m)!=='[-120,0,2.4]'||plan.floors?.length!==2||plan.floors[0].z_m!==0||plan.floors[0].internal_doors?.length!==6||source.doors?.length!==2||source.landmark?.props?.length!==24)throw Error('Incomplete measured Reedbank Kitchen.');
 if(JSON.stringify(source.landmark.geometry)!==JSON.stringify(plan))throw Error('Reedbank source geometry disagrees.');
 const rooms=plan.floors[0].rooms.map(r=>({...r,x:plan.center_m[0]-plan.width_m/2+r.x,n:plan.center_m[1]-plan.depth_m/2+r.y}));
 const roomAt=(x,n)=>rooms.find(r=>x>=r.x&&x<r.x+r.w&&n>=r.n&&n<r.n+r.d)?.name??null;
 const wallSegments=accordWalls(plan),furnishings=reedbankFurniture(source),closedDoors=[];
 // These are closed leaves in recorded openings, not new walls or entrances.
 for(const d of plan.floors[0].internal_doors)if(!d.rooms.every(room=>REEDBANK_ROOMS.includes(room)))closedDoors.push({id:d.rooms.find(room=>room!=='Passage/stairs'),box:[-132+d.center_m[0],-10+d.center_m[1],d.orientation==='V'?.12:d.width_m,d.orientation==='V'?d.width_m:.12],width:d.width_m});
 for(const d of source.doors){if(d.center_m[2]!==REEDBANK_FLOOR||!['S','N'].includes(d.side))throw Error('Unreviewed Reedbank exterior opening.');closedDoors.push({id:d.side==='S'?'South entrance':'North exit',box:[d.center_m[0],d.center_m[1],d.width_m,.12],width:d.width_m});}
 let stage=0;
 const setStage=value=>{if(!Number.isInteger(value)||value<0||value>5)throw Error('Unsupported Reedbank carry stage.');stage=value;};
 const solids=(atStage=stage)=>[...wallSegments.map(w=>({id:'wall',box:w.box})),...closedDoors,...furnishings.filter(p=>!p.id.endsWith('-P04')||!reedbankCarry(atStage))];
 // The measured collider envelopes are fixed for this mount. Index their
 // conservative padded bounds once; the carry phase still selects the same
 // basket collider at query time. Larger custom radii keep exhaustive checks.
 const colliders=[...wallSegments.map(w=>({id:'wall',box:w.box})),...closedDoors,...furnishings].map(c=>({...c,carryHidden:c.id.endsWith('-P04')}));
 const columns=13,rows=11,cell=2,maxIndexedRadius=.52,pad=maxIndexedRadius+1e-8;
 const cellX=x=>Math.floor((x+132)/cell),cellN=n=>Math.floor((n+10)/cell);
 const collisionCells=Array.from({length:columns*rows},()=>[]);
 for(const c of colliders){
  const [x,n,w,d]=c.box;
  for(let ix=Math.max(0,cellX(x-w/2-pad));ix<=Math.min(columns-1,cellX(x+w/2+pad));ix++)
   for(let iz=Math.max(0,cellN(n-d/2-pad));iz<=Math.min(rows-1,cellN(n+d/2+pad));iz++)collisionCells[iz*columns+ix].push(c);
 }
 const groundAt=(x,n,h=REEDBANK_FLOOR,radius=reedbankRadius(stage),ignoreProp=null)=>{
  if(![x,n,h,radius].every(Number.isFinite)||radius<0||h!==REEDBANK_FLOOR||x< -132+radius||x> -108-radius||n< -10+radius||n>10-radius||!REEDBANK_ROOMS.includes(roomAt(x,n)))return null;
  const candidates=radius<=maxIndexedRadius?collisionCells[cellN(n)*columns+cellX(x)]:colliders;
  const carrying=reedbankCarry(stage);
  for(const c of candidates)if(c.id!==ignoreProp&&(!carrying||!c.carryHidden)&&reedbankOverlaps(x,n,radius,c.box))return null;
  return REEDBANK_FLOOR;
 };
 const traceClear=(a,b,ignoreProp=null)=>{
  if(!finite3(a)||!finite3(b)||a[2]!==REEDBANK_FLOOR||b[2]!==REEDBANK_FLOOR)return false;
  const steps=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.1));
  for(let i=0;i<=steps;i++)if(groundAt(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,REEDBANK_FLOOR,.05,ignoreProp)===null)return false;
  return true;
 };
 const spawnAt=position=>{const p=finite3(position)&&groundAt(...position)!==null?position:REEDBANK_SPAWN;return {x:p[0],n:p[1],h:REEDBANK_FLOOR,vx:0,vn:0,heading:0,distance:0,clock:0};};
 const nearestStation=(state,radius=2.2)=>{
  if(groundAt(state.x,state.n,state.h)===null)return null;const room=roomAt(state.x,state.n);let nearest=null,distance=radius;
  for(const station of REEDBANK_STATIONS){const d=Math.hypot(state.x-station.at[0],state.n-station.at[1]);if(station.room===room&&d<=distance&&traceClear(reedbankPosition(state),station.at,station.prop)){nearest=station;distance=d;}}
  return nearest;
 };
 return {source,plan,rooms,roomAt,wallSegments,closedDoors,furnishings,setStage,getStage:()=>stage,solids,groundAt,spawnAt,traceClear,nearestStation};
}

/** Walking advice for the optional carry errand. The five approach poses are
 * the existing physically exercised task waypoints, not new furnishings.
 * The guide never writes a pose, changes a stage or grants an opening. */
const taskApproaches=Object.freeze([[-129.95,-6.9],[-124.1,-4.1],[-110.05,-5],[-124.1,-4.1],[-129.95,-6.9]]);
function segmentBoxDistance(a,b,box){
 const [x,n,w,d]=box,lo=[x-w/2,n-d/2],hi=[x+w/2,n+d/2],delta=[b[0]-a[0],b[1]-a[1]];
 let enter=0,exit=1;
 for(let k=0;k<2;k++){
  if(delta[k]===0){if(a[k]<lo[k]||a[k]>hi[k]){enter=1;exit=0;break;}continue;}
  const t0=(lo[k]-a[k])/delta[k],t1=(hi[k]-a[k])/delta[k];
  enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1));
 }
 if(enter<=exit)return 0;
 const pointBox=p=>Math.hypot(p[0]-clamp(p[0],lo[0],hi[0]),p[1]-clamp(p[1],lo[1],hi[1]));
 const length2=delta[0]**2+delta[1]**2;
 const cornerDistance=(x,n)=>{
  const t=length2===0?0:clamp(((x-a[0])*delta[0]+(n-a[1])*delta[1])/length2,0,1);
  return Math.hypot(x-a[0]-t*delta[0],n-a[1]-t*delta[1]);
 };
 return Math.min(pointBox(a),pointBox(b),cornerDistance(lo[0],lo[1]),cornerDistance(lo[0],hi[1]),cornerDistance(hi[0],lo[1]),cornerDistance(hi[0],hi[1]));
}
function walkSegment(layout,a,b,radius,solids){
 if(!finite3(a)||!finite3(b)||layout.groundAt(...a,radius)===null||layout.groundAt(...b,radius)===null)return false;
 // Split at the public-room boundaries; each open interval lies in one
 // measured rectangle. Never use a straight shortcut through guest rooms.
 const cuts=[0,1];
 for(const [axis,edge] of [[0,-122],[0,-118],[1,-2]]){
  const delta=b[axis]-a[axis];if(delta){const t=(edge-a[axis])/delta;if(t>0&&t<1)cuts.push(t);}
 }
 cuts.sort((a,b)=>a-b);
 for(let i=1;i<cuts.length;i++){
  const t=(cuts[i-1]+cuts[i])/2;
  if(!REEDBANK_ROOMS.includes(layout.roomAt(a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]))))return false;
 }
 const minX=Math.min(a[0],b[0]),maxX=Math.max(a[0],b[0]),minN=Math.min(a[1],b[1]),maxN=Math.max(a[1],b[1]);
 for(const {box} of solids){
  const [x,n,w,d]=box;
  if(minX-(x+w/2)>radius||(x-w/2)-maxX>radius||minN-(n+d/2)>radius||(n-d/2)-maxN>radius)continue;
  if(!(segmentBoxDistance(a,b,box)>=radius-1e-8))return false;
 }
 return true;
}
// Guidance only: align both body sizes to the measured opening before
// crossing. The collision hull and safe task approach remain unchanged.
function reedbankGuideEdge(layout,a,b,radius,solids,doors,movingStart=false){
 for(const {x,n,width} of doors){
  const crosses=(a[0]<x)!==(b[0]<x),approach=p=>Math.abs(Math.abs(p[0]-x)-.8)<1e-8&&Math.abs(p[1]-n)<1e-8;
  const clearance=width/2-radius,dx=Math.abs(a[0]-x),dn=Math.abs(a[1]-n);
  const throat=movingStart&&dx<layout.plan.wall_m/2+radius+.055&&dn<=clearance+1e-8;
  if(throat&&!approach(b))return false;
  if(crosses&&!(approach(a)&&approach(b))&&!(movingStart&&approach(b)&&(throat||dx<=1&&dn<=clearance/2)))return false;
 }
 return walkSegment(layout,a,b,radius,solids);
}
function safeTaskPose(layout,p,stage){
 if(layout.nearestStation({x:p[0],n:p[1],h:p[2]})?.id!==reedbankObjective(stage).station)return false;
 // The pickup increases the body envelope and removes the original basket;
 // a return puts that exact solid back. Check the resulting pose as well.
 const nextRadius=reedbankRadius(stage+1);
 return layout.solids(stage+1).every(({box})=>!reedbankOverlaps(p[0],p[1],nextRadius,box))
  &&p[0]>=-132+nextRadius&&p[0]<=-108-nextRadius&&p[1]>=-10+nextRadius&&p[1]<=10-nextRadius;
}
/** Reuse the fixed shortest-path graph per carry phase; never cache a moving
 * starting pose. The route ends at a safe usable approach, not inside a prop. */
export function createReedbankObjectiveGuide(layout){
 const cache=new Map();
 return (position,stage)=>{
  if(!Number.isInteger(stage)||stage<0||stage>=5||layout.getStage()!==stage||!finite3(position)||layout.groundAt(...position)===null)return null;
  const station=reedbankObjective(stage).station;
  if(safeTaskPose(layout,position,stage))return {points:[[...position]],distance:0,station};
  let graph=cache.get(stage);
  if(!graph){
   const radius=reedbankRadius(stage),solids=layout.solids(stage),nodes=[],keys=new Set(),doors=[];
   const add=(x,n)=>{
    const key=x+','+n;if(keys.has(key)||layout.groundAt(x,n,REEDBANK_FLOOR,radius)===null)return;
    keys.add(key);nodes.push([x,n,REEDBANK_FLOOR]);
   };
   add(...taskApproaches[stage]);
   if(!nodes.length||!safeTaskPose(layout,nodes[0],stage))return null;
   // Only the two measured public doorways, with room-side approaches.
   for(const door of layout.plan.floors[0].internal_doors){
    if(!door.rooms.every(room=>REEDBANK_ROOMS.includes(room)))continue;
    const [x,n]=[layout.plan.center_m[0]-layout.plan.width_m/2+door.center_m[0],layout.plan.center_m[1]-layout.plan.depth_m/2+door.center_m[1]];
    doors.push({x,n,width:door.width_m});
    for(const offset of [-.8,.8])add(x+offset,n);
   }
   for(const room of layout.rooms.filter(room=>REEDBANK_ROOMS.includes(room.name)))add(room.x+room.w/2,room.n+room.d/2);
   for(const {box:[x,n,w,d]} of solids)for(const sx of [-1,1])for(const sn of [-1,1])add(x+sx*(w/2+radius+.02),n+sn*(d/2+radius+.02));
   const distance=Array(nodes.length).fill(Infinity),next=Array(nodes.length).fill(-1),done=new Set();distance[0]=0;
   while(done.size<nodes.length){
    let i=-1;for(let j=0;j<nodes.length;j++)if(!done.has(j)&&(i===-1||distance[j]<distance[i]))i=j;
    if(i===-1||!Number.isFinite(distance[i]))break;done.add(i);
    for(let j=0;j<nodes.length;j++)if(!done.has(j)&&reedbankGuideEdge(layout,nodes[i],nodes[j],radius,solids,doors)){
     const cost=distance[i]+Math.hypot(nodes[i][0]-nodes[j][0],nodes[i][1]-nodes[j][1]);
     if(cost<distance[j]){distance[j]=cost;next[j]=i;}
    }
   }
   graph={radius,solids,nodes,distance,next,doors};cache.set(stage,graph);
  }
  const {radius,solids,nodes,distance,next,doors}=graph;
  let best=-1,total=Infinity;
  for(let i=0;i<nodes.length;i++){
   const cost=distance[i]+Math.hypot(position[0]-nodes[i][0],position[1]-nodes[i][1]);
   if(cost<total&&reedbankGuideEdge(layout,position,nodes[i],radius,solids,doors,true)){total=cost;best=i;}
  }
  if(best<0)return null;
  const points=[[...position]];
  // At an exact approach the live graph can select the same node as its
  // start. Do not advertise a zero-length next waypoint.
  for(let i=best;i!==-1;i=next[i]){
   if(nodes[i].some((value,axis)=>value!==points[points.length-1][axis]))points.push([...nodes[i]]);
  }
  return {points,distance:total,station};
 };
}
