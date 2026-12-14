import { LANE_WIDTH, TRACK_LENGTH, type CourseItem } from './core';
import { buildCanalRoadCourse, CANAL_ROAD_SECTIONS, canalRoadSection, parseCanalRoadBoard, type CanalRoadBoard } from './canal-road-course';
import { causewaySurfaceRects, CAUSEWAY_ROAD_HALF_WIDTH } from './transit-boards';

export type CanalRoadSectionId=ReturnType<typeof canalRoadSection>['id'];
export type CanalRoadSurface={minX:number;maxX:number;from:number;to:number;section:CanalRoadSectionId;material:'packed-earth'|'compacted-gravel'};
export type CanalRoadDetail={id:string;x:number;distance:number;width:number;length:number;height:number;kind:'verge-stone'|'roadside-post'|'staging-marker'};
export const CANAL_ROAD_VIEW_LIMIT=120;
export const CANAL_ROAD_PALETTE=Object.freeze({
 departure:Object.freeze({road:'#97816a',verge:'#7e805e'}),
 service:Object.freeze({road:'#ae9775',verge:'#78855c'}),
 staging:Object.freeze({road:'#b5a18a',verge:'#93916b'}),
 arrival:Object.freeze({road:'#9c907c',verge:'#6e836d'}),
});
// Only the private physical gaps are needed by the visual cutter. Retain a
// single validated seed, never mutable caller output or a historical course.
let visualGapCache:{seed:number;gaps:readonly CourseItem[]}|undefined;
/** Unmounted, renderer-independent visual geometry. Coordinates are in the
 * existing arcade track frame, not a geographic or architectural survey.
 * Reuse the verified exact gap cutter; never cap a hole with decorative road.
 * Bounds describe a half-open viewport so adjoining plans do not double props. */
export function planCanalRoadVisuals(seed:number,board:CanalRoadBoard,from:number,to:number,detail:'full'|'reduced'='full'){
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||to-from>CANAL_ROAD_VIEW_LIMIT)throw Error('Invalid canal road view extent.');
 if(detail!=='full'&&detail!=='reduced')throw Error('Invalid canal road detail.');
 if(!parseCanalRoadBoard(board)||!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff)throw Error('Unsupported canal road course.');
 if(!visualGapCache||visualGapCache.seed!==seed)visualGapCache={seed,gaps:buildCanalRoadCourse(seed,board).filter(item=>item.kind==='gap')};
 const course=visualGapCache.gaps;
 const lo=Math.max(0,from),hi=Math.min(TRACK_LENGTH,to);
 const surface:CanalRoadSurface[]=[],details:CanalRoadDetail[]=[];
 if(lo>=hi)return {surface,details};
 // Split at section boundaries before tessellation to prevent a staging
 // material from leaking onto the previous or following road section.
 for(const section of CANAL_ROAD_SECTIONS){
  const a=Math.max(lo,section.start),b=Math.min(hi,section.end);
  if(a>=b)continue;
  for(const r of causewaySurfaceRects(course,a,b))surface.push({...r,section:section.id,material:section.id==='departure'||section.id==='arrival'?'compacted-gravel':'packed-earth'});
 }
 // All detail is on the shoulder. Full/reduced only changes optional
 // off-track stones, never the road, coins, gaps, obstacle cues or physics.
 const add=(kind:CanalRoadDetail['kind'],distance:number,side:-1|1,width:number,length:number,height:number,offset:number)=>{
  details.push({id:kind+':'+distance+':'+side,x:side*(CAUSEWAY_ROAD_HALF_WIDTH+offset),distance,width,length,height,kind});
 };
 for(let d=Math.ceil(lo/12)*12;d<hi;d+=12){
  if(d===0||d===TRACK_LENGTH)continue;
  for(const side of [-1,1] as const){
   add(canalRoadSection(d).id==='staging'?'staging-marker':'roadside-post',d,side,.18,.18,.85,.45);
   if(detail==='full'&&d+4<hi&&d+4<TRACK_LENGTH)add('verge-stone',d+4,side,.42,.65,.19,.8);
  }
 }
 // Stones are globally anchored at multiples of 12 plus 4. A clipped
 // viewport beginning after the post must still contain the same stone.
 if(detail==='full'){
  const d=Math.floor(lo/12)*12;
  if(d>0&&d<lo&&d+4>=lo&&d+4<hi&&d+4<TRACK_LENGTH)
   for(const side of [-1,1] as const)add('verge-stone',d+4,side,.42,.65,.19,.8);
 }
 return {surface,details};
}
export const CANAL_ROAD_LANE_CENTRES=Object.freeze([-LANE_WIDTH,0,LANE_WIDTH]);
