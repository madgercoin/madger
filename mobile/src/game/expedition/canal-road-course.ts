import { HAZARDS, randomGenerator, TRACK_LENGTH, type CourseItem, type Kind, type Lane } from './core';

/** A staged arcade road, not a measured regional road or an approved new
 * access point. The existing route register supplies the geographic facts. */
export const WAY04_CANAL_ROAD = Object.freeze({
 id:'way04-canal-service-road', revision:1, routeId:'WAY-04', from:'latchford', to:'millmere',
 regionalKm:44, outwardPlanningDays:3, gameLength:TRACK_LENGTH,
 sourcePath:'mobile/src/game/expedition/profile.ts', sourceRecord:'WORLD_ROUTES/WAY-04',
 sourceRevision:'e9c880b309a0dee8600614a7154e53618c360597',
} as const);
export type CanalRoadBoard=Pick<typeof WAY04_CANAL_ROAD,'id'|'revision'>;
export const CANAL_ROAD_SECTIONS=Object.freeze([
 Object.freeze({id:'departure',start:0,end:180,label:'Latchford service-road departure'}),
 Object.freeze({id:'service',start:180,end:590,label:'Canal service road'}),
 Object.freeze({id:'staging',start:590,end:770,label:'Overnight staging approach'}),
 Object.freeze({id:'arrival',start:770,end:TRACK_LENGTH,label:'Millmere road approach'}),
] as const);
export function canalRoadSection(distance:number){
 if(!Number.isFinite(distance)||distance<0||distance>TRACK_LENGTH)throw Error('Invalid canal road distance.');
 return CANAL_ROAD_SECTIONS.find(s=>distance>=s.start&&distance<s.end)??CANAL_ROAD_SECTIONS[3];
}
export function parseCanalRoadBoard(value:unknown):CanalRoadBoard|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const p=value as Partial<CanalRoadBoard>,keys=Object.keys(p);
 if(p.id!==WAY04_CANAL_ROAD.id||p.revision!==1||keys.length!==2||!keys.includes('id')||!keys.includes('revision'))return null;
 return {id:p.id,revision:p.revision};
}
type RoadHazard=Extract<Kind,'crate'|'mud'|'roots'|'gap'>;
type Row={distance:number;safe:Lane;hazards:readonly RoadHazard[]};
const lanes:readonly Lane[]=[-1,0,1];
/** Deliberate 52–62m spacing provides time to steer; staging has an
 * obstacle-free stretch. Authored obstacles represent generic road gameplay,
 * not surveyed canals, bridges, buildings or actual overnight stops. */
const rows:readonly Row[]=[
 {distance:88,safe:0,hazards:['crate']},
 {distance:140,safe:1,hazards:['mud','crate']},
 {distance:202,safe:0,hazards:['roots','mud']},
 {distance:254,safe:-1,hazards:['crate','gap']},
 {distance:306,safe:0,hazards:['mud','roots']},
 {distance:358,safe:1,hazards:['gap','crate']},
 {distance:410,safe:0,hazards:['roots','mud']},
 {distance:462,safe:-1,hazards:['crate','gap']},
 {distance:514,safe:0,hazards:['mud','roots']},
 {distance:566,safe:1,hazards:['crate','mud']},
 {distance:792,safe:0,hazards:['crate','roots']},
 {distance:844,safe:-1,hazards:['mud','crate']},
 {distance:896,safe:0,hazards:['roots','crate']},
 {distance:948,safe:1,hazards:['mud','crate']},
 {distance:1000,safe:0,hazards:['crate']},
];
/** A separate deterministic namespace is necessary before this route can
 * participate in versioned saved-course selection. Never re-use WAY02 IDs. */
export function buildCanalRoadCourse(seed:number,board:CanalRoadBoard):CourseItem[]{
 if(!parseCanalRoadBoard(board)||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Unsupported canal road course.');
 const random=randomGenerator(seed),items:CourseItem[]=[];
 const mirror=random()<.5?-1:1;
 const side=(lane:Lane):Lane=>lane===0?0:(lane*mirror) as Lane;
 const add=(d:number,lane:Lane,kind:Kind,extra:Pick<CourseItem,'requiredAction'|'elevation'|'secret'>={})=>{
  items.push({id:24000+items.length,d,lane:side(lane),kind,route:'main',phase:random()*Math.PI*2,...extra});
 };
 for(const d of [16,24,32,40,48,56])add(d,0,'coin');
 for(const row of rows){
  const blocked=lanes.filter(lane=>lane!==row.safe);
  for(const [i,kind] of row.hazards.entries())add(row.distance,blocked[i],kind);
  for(const offset of [-18,-10,-3,8])add(row.distance+offset,row.safe,'coin');
 }
 // Optional actions are located between rows, not on the required gold path.
 add(228,1,'snow-sigil',{requiredAction:'jump',elevation:1.15});
 add(384,-1,'guardian-totem',{requiredAction:'burrow'});
 add(540,-1,'tech-cell',{requiredAction:'jump',elevation:1.15});
 add(714,-1,'treasure-cache',{requiredAction:'burrow',secret:true});
 // Staging is a genuine recovery interval, not a forced stop or time skip.
 for(const d of [602,614,626,638,650,662,674,686,698,710,722,734,746,758])add(d,0,'coin');
 add(634,0,'heart');add(682,0,'shield');add(736,0,'gem');
 for(const d of [1020,1030,1040,1050,1060])add(d,0,d===1060?'gem':'coin');
 return items.sort((a,b)=>a.d-b.d||a.id-b.id);
}
export function canalRoadHazardRows(course:readonly CourseItem[]){
 const result=new Map<number,Set<Lane>>();
 for(const item of course)if(HAZARDS.has(item.kind)){
  const row=result.get(item.d)??new Set<Lane>();row.add(item.lane);result.set(item.d,row);
 }
 return result;
}
