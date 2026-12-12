/** EXT-01-B01's measured ground floor. This deliberately has no exterior
 * surface adapter: its +2.4 m floor is entered by an explicit staged transition.
 * The complete two-floor source and all props remain in the canonical subset. */
import { accordWalls,stepLatchford } from './latchford-layout.mjs';
export const REEDBANK_BLUEPRINT_SHA='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8';
export const REEDBANK_LIVING_SHA='d75c96d682b335211209c231557d8c681ae61551672acd57afb075d0aa13d627';
export const REEDBANK_FLOOR=2.4;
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
 const groundAt=(x,n,h=REEDBANK_FLOOR,radius=reedbankRadius(stage),ignoreProp=null)=>{
  if(![x,n,h,radius].every(Number.isFinite)||radius<0||h!==REEDBANK_FLOOR||x< -132+radius||x> -108-radius||n< -10+radius||n>10-radius||!REEDBANK_ROOMS.includes(roomAt(x,n)))return null;
  // Physics and station sightlines query this repeatedly. Walk the actual
  // collider groups without constructing a new flattened list on every query.
  // The portable basket is still included/excluded from the current carry phase.
  if(ignoreProp!=='wall')for(const w of wallSegments)if(reedbankOverlaps(x,n,radius,w.box))return null;
  for(const d of closedDoors)if(d.id!==ignoreProp&&reedbankOverlaps(x,n,radius,d.box))return null;
  const carrying=reedbankCarry(stage);
  for(const p of furnishings)if(p.id!==ignoreProp&&(!carrying||!p.id.endsWith('-P04'))&&reedbankOverlaps(x,n,radius,p.box))return null;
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
 return {source,plan,rooms,roomAt,wallSegments,closedDoors,furnishings,setStage,solids,groundAt,spawnAt,traceClear,nearestStation};
}
