import { buildCourse, buildOvergrownCourse, randomGenerator, type CourseItem, type Expedition, type Kind, type Lane } from './core';
import { buildCanalRoadCourse, parseCanalRoadBoard, WAY04_CANAL_ROAD, type CanalRoadBoard } from './canal-road-course';

/** A game course is not a regional road survey. This independent identity keeps
 * historical Overgrown revisions (including its unrelated `causeway` fork)
 * recoverable without reinterpreting their item IDs or geometry. */
export type CausewayBoard={id:'way02-raised-causeway';revision:1};
export type TransitBoard=CausewayBoard|CanalRoadBoard;
export const WAY02_TRANSIT=Object.freeze({
 id:'way02-raised-causeway' as const,revision:1 as const,routeId:'WAY-02',from:'latchford',to:'reedbank',
 name:'Raised river causeway',regionalKm:48,outwardPlanningDays:3,gameLength:1080,
 source:'Journeys_Bible.json',sourceEdition:'3.4.0',sourceSha256:'565e5bffc7b258485280742ef522e9720c697d9187759830faca4f8da4825bde',
});
export function parseTransitBoard(input:unknown):TransitBoard|null {
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const p=input as Partial<TransitBoard>;
 if(p.id===WAY04_CANAL_ROAD.id)return parseCanalRoadBoard(p);
 const keys=Object.keys(p);
 if(p.id!==WAY02_TRANSIT.id||p.revision!==1||keys.length!==2||!keys.includes('id')||!keys.includes('revision'))return null;
 return {id:WAY02_TRANSIT.id,revision:1};
}
export function sameTransitBoard(a:unknown,b:unknown){
 if(a===undefined&&b===undefined)return true;
 const left=parseTransitBoard(a),right=parseTransitBoard(b);
 return Boolean(left&&right&&left.id===right.id&&left.revision===right.revision);
}
export function transitBoardForJourney(routeId:string,from:string,to:string):TransitBoard|undefined {
 // Only these outward itineraries own their independently versioned boards.
 // Reverse prototype travel retains its previous course and timing disclaimer.
 if(routeId==='WAY-02'&&from==='latchford'&&to==='reedbank')return {id:WAY02_TRANSIT.id,revision:1};
 if(routeId==='WAY-04'&&from==='latchford'&&to==='millmere')return {id:WAY04_CANAL_ROAD.id,revision:1};
 return undefined;
}
export function transitBoardPresentation(input:unknown){
 const board=parseTransitBoard(input);
 if(board?.id===WAY02_TRANSIT.id)return {brand:'MADGER / WAY-02 HIGH ROUTE',name:'RAISED RIVER CAUSEWAY',challenge:'HIGH ROUTE CHALLENGE',arrival:'REEDBANK REACHED',km:WAY02_TRANSIT.regionalKm,days:WAY02_TRANSIT.outwardPlanningDays};
 if(board?.id===WAY04_CANAL_ROAD.id)return {brand:'MADGER / WAY-04 CANAL ROAD',name:'CANAL SERVICE ROAD',challenge:'CANAL ROAD CHALLENGE',arrival:'MILLMERE REACHED',km:WAY04_CANAL_ROAD.regionalKm,days:WAY04_CANAL_ROAD.outwardPlanningDays};
 return undefined;
}
export function transitBoardMatchesJourney(board:unknown,journey:{routeId:string;from:string;to:string}){
 return board!==undefined&&sameTransitBoard(board,transitBoardForJourney(journey.routeId,journey.from,journey.to));
}
export function transitSection(distance:number){
 return distance<180?'Latchford departure approach':distance<880?'Raised river causeway':'Reedbank high-bank approach';
}
export const CAUSEWAY_ROAD_HALF_WIDTH=3.25;
export const CAUSEWAY_GAP_HALF_WIDTH=.82;
export const CAUSEWAY_GAP_HALF_LENGTH=1.55;
/** Exact gap footprints match the existing centre-based gap collision rule.
 * Split the pavement rather than painting a dark, still-solid road surface. */
export function causewaySurfaceRects(course:readonly CourseItem[],from:number,to:number){
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>250)throw Error('Invalid causeway view extent.');
 const gaps=course.filter(i=>i.route==='main'&&i.kind==='gap'&&i.d+CAUSEWAY_GAP_HALF_LENGTH>from&&i.d-CAUSEWAY_GAP_HALF_LENGTH<to);
 const xs=[...new Set([-CAUSEWAY_ROAD_HALF_WIDTH,CAUSEWAY_ROAD_HALF_WIDTH,...gaps.flatMap(i=>[i.lane*2.15-CAUSEWAY_GAP_HALF_WIDTH,i.lane*2.15+CAUSEWAY_GAP_HALF_WIDTH])])].sort((a,b)=>a-b);
 const rects:{minX:number;maxX:number;from:number;to:number}[]=[];
 for(let x=1;x<xs.length;x++){
  const minX=xs[x-1],maxX=xs[x],centre=(minX+maxX)/2;
  let spans:[[number,number]]|[number,number][]=[[from,to]];
  for(const gap of gaps)if(Math.abs(centre-gap.lane*2.15)<CAUSEWAY_GAP_HALF_WIDTH){
   const lo=gap.d-CAUSEWAY_GAP_HALF_LENGTH,hi=gap.d+CAUSEWAY_GAP_HALF_LENGTH;
   spans=spans.flatMap(([a,b])=>hi<=a||lo>=b?[[a,b] as [number,number]]:[[a,Math.min(b,lo)],[Math.max(a,hi),b]].filter(([p,q])=>q-p>1e-8) as [number,number][]);
  }
  for(const [a,b] of spans)for(let d=a;d<b-1e-8;d+=2)rects.push({minX,maxX,from:d,to:Math.min(b,d+2)});
 }
 return rects;
}

/** Revision 1 uses the existing physical obstacle/companion rules. Every row has
 * a visible open lane; optional action-earned fragments never require taking a
 * closed lower river branch. Positions are authored arcade metres, not an
 * asserted survey, a new road, or the measured SITE-01 Floodglass Ford. */
export function buildTransitCourse(seed:number,board:TransitBoard):CourseItem[]{
 if(parseTransitBoard(board)?.id!==WAY02_TRANSIT.id||!Number.isSafeInteger(seed)||seed<0)throw Error('Unsupported transit course.');
 const random=randomGenerator(seed),items:CourseItem[]=[];
 const add=(d:number,lane:Lane,kind:Kind,extra:Partial<CourseItem>={})=>items.push({id:20000+items.length,d,lane,kind,route:'main',phase:random()*Math.PI*2,...extra});
 for(const d of [16,24,32,40,48])add(d,0,'coin');
 add(76,-1,'crate');add(104,1,'mud');add(112,0,'gem');add(130,-1,'heart');
 let safe:Lane=0;
 for(let row=0,d=170;d<=938;row++,d+=48){
  safe=Math.max(-1,Math.min(1,safe+(random()<.5?-1:1))) as Lane;
  const palette:Kind[]=d<350?['crate','mud']:d<830?['gap','crate','mud']:['mud','crate'];
  const blocked=([-1,0,1] as Lane[]).filter(lane=>lane!==safe);
  // Alternating paired/static rows and single obstacles leave enough room to
  // recover a lane choice. No moving object can drift into the advertised gap.
  for(const [index,lane] of blocked.entries())if(row%3!==1||index===0)add(d,lane,palette[(row+index)%palette.length]);
  for(const delta of [-12,-5,7])add(d+delta,safe,'coin');
  if(row%4===2)add(d+17,safe,'gem');
 }
 // Existing fragments and action verification preserve permanent progression.
 add(286,1,'snow-sigil',{requiredAction:'jump',elevation:1.15});
 add(574,-1,'guardian-totem',{requiredAction:'jump',elevation:1.15});
 add(862,1,'tech-cell',{requiredAction:'jump',elevation:1.15});
 add(708,-1,'treasure-cache',{requiredAction:'burst',secret:true});
 add(404,0,'shield');add(644,0,'heart');add(974,0,'heart');
 for(const d of [1004,1014,1024,1034,1044,1054])add(d,0,d===1054?'gem':'coin');
 return items.sort((a,b)=>a.d-b.d||a.id-b.id);
}

/** Departure, checkpoint recovery and used-item validation share one selector.
 * An untagged record uses exactly its old generator, including revision 1. */
export function buildExpeditionCourse(s:Pick<Expedition,'board'|'seed'|'courseRevision'|'transitBoard'>):CourseItem[]{
 if(s.transitBoard!==undefined){
  const board=parseTransitBoard(s.transitBoard);
  if(!board||s.board!=='overgrown'||s.courseRevision!==2)throw Error('Unsupported saved transit board.');
  return board.id===WAY04_CANAL_ROAD.id?buildCanalRoadCourse(s.seed,board):buildTransitCourse(s.seed,board);
 }
 return s.board==='overgrown'?buildOvergrownCourse(s.seed,s.courseRevision??1):buildCourse(s.seed);
}
