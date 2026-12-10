/** Bounded public interior of EXT-04-B02. No invented canal, stair or
 * berth connector. Dispatch and archives remain closed pending permissions.
 * Stations are provisional gameplay positions, not source furnishings. */
import {accordWalls,stepLatchford} from './latchford-layout.mjs';
import {reedbankOverlaps} from './reedbank-layout.mjs';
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
 const solids=[...wallSegments,...closedDoors];
 const groundAt=(x,n,h=MILLMERE_FLOOR,radius=MILLMERE_RADIUS)=>{
  if(![x,n,h,radius].every(Number.isFinite)||radius<0||h!==MILLMERE_FLOOR||Math.abs(x)>12-radius||Math.abs(n)>9-radius||!MILLMERE_ROOMS.includes(roomAt(x,n)))return null;
  return solids.some(s=>reedbankOverlaps(x,n,radius,s.box))?null:MILLMERE_FLOOR;
 };
 const traceClear=(a,b)=>{
  if(!finite3(a)||!finite3(b)||a[2]!==MILLMERE_FLOOR||b[2]!==MILLMERE_FLOOR||groundAt(...a,.05)===null||groundAt(...b,.05)===null)return false;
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
 return {source,plan,rooms,roomAt,wallSegments,closedDoors,groundAt,traceClear,spawnAt,nearestStation};
}
