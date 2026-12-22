/** Staged WAY04 canal scenery, not a surveyed waterway or a playable route.
 * A level water surface sits beyond the existing non-playable verge. The
 * channel opens and closes within the service-road section, without changing
 * any road, hazard, marker, settlement or planning-day identity. */
import * as T from './vendor/build/three.module.js';

const START=180,END=590,STEP=6,OPEN=24,NEAR=7.25,WIDTH=6,BANK=3.9,LEVEL=-.84;
export const CANAL_CHANNEL_VERTEX_LIMIT=264;
export function configureCanalChannelGeometry(geometry){
 for(const [name,size] of [['position',3],['normal',3],['uv',2],['color',3]])
  geometry.setAttribute(name,new T.BufferAttribute(new Float32Array(CANAL_CHANNEL_VERTEX_LIMIT*size),size).setUsage(T.DynamicDrawUsage));
 geometry.setDrawRange(0,0);
}

/** All vertices use the road owner's shared longitudinal profile. The water
 * is opaque PBR (no transparency ordering or extra texture), and the far
 * earth bank overlaps its edge. Geometry is reused across chunks and tiers. */
export function rebuildCanalChannel(geometry,from,to,anchor,profile,vergeColor){
 const lo=Math.max(START,from),hi=Math.min(END,to),{position,normal,uv,color}=geometry.attributes;
 geometry.clearGroups();let vertex=0;
 const nearTint=new T.Color('#416a70'),farTint=new T.Color('#749b99'),bankTint=new T.Color(vergeColor);
 const width=d=>Math.max(.15,WIDTH*Math.min(1,(d-START)/OPEN,(END-d)/OPEN));
 const strip=(bank,a,b)=>{
  const corners=[[a,false],[a,true],[b,true],[b,false]];
  for(const i of [0,1,2,0,2,3]){
   if(vertex>=CANAL_CHANNEL_VERTEX_LIMIT)throw Error('Canal channel vertex budget exceeded.');
   const [d,far]=corners[i],sample=profile(d),edge=NEAR+width(d);
   const x=bank?(far?edge+BANK:edge-.04):(far?edge:NEAR);
   const y=bank&&far?sample.y-.05:LEVEL;
   const slope=(sample.y-.05-LEVEL)/(BANK+.04),ny=1/Math.hypot(1,slope);
   position.setXYZ(vertex,sample.x+x,y,anchor-d);
   normal.setXYZ(vertex,bank?-slope*ny:0,bank?ny:1,0);
   uv.setXY(vertex,x*.4,d*.4);
   const tint=bank?bankTint:far?farTint:nearTint;
   color.setXYZ(vertex,tint.r,tint.g,tint.b);vertex++;
  }
 };
 if(hi>lo){
  for(const bank of [false,true]){
   const start=vertex;
   for(let a=lo;a<hi;a+=STEP)strip(bank,a,Math.min(hi,a+STEP));
   geometry.addGroup(start,vertex-start,bank?1:0);
  }
 }
 geometry.setDrawRange(0,vertex);
 for(const a of [position,normal,uv,color]){a.clearUpdateRanges();if(vertex){a.addUpdateRange(0,vertex*a.itemSize);a.needsUpdate=true;}}
 return vertex/3;
}
