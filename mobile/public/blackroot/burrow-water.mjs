// Original tileable surface ripples. No additional simulation forces,
// depth or collision changes. World UVs keep adjoining strips coherent.
export const WATER_TILE_METRES=3;
export function waterSurfaceUV(x,z){return [x/WATER_TILE_METRES,z/WATER_TILE_METRES];}
const wrap=x=>x-Math.floor(x);
export function waterPhase(previous,dt,calm=false){
 const phase=Number.isFinite(previous)?wrap(previous):0;
 return calm?0:wrap(phase+Math.min(.1,Math.max(0,Number.isFinite(dt)?dt:0))/20);
}
export function waterOffsets(phase){
 const t=Number.isFinite(phase)?wrap(phase):0;
 return {normal:[wrap(t),wrap(-2*t)],color:[wrap(-t),wrap(-t)]};
}
export function waterRippleTexture(){
 const size=128,normal=new Uint8Array(size*size*4),color=new Uint8Array(normal.length),tau=Math.PI*2;
 const waves=[[2,3,.19],[4,-2,.12],[7,5,.055],[1,-4,.10]];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;
  let dx=0,dy=0,h=0;
  for(const [a,b,amp] of waves){
   const angle=tau*(a*u+b*v),len=Math.hypot(a,b),s=amp*Math.cos(angle);
   dx+=s*a/len;dy+=s*b/len;h+=amp*Math.sin(angle);
  }
  const l=Math.hypot(dx,dy,1),i=(y*size+x)*4;
  normal.set([Math.round(127.5*(1-dx/l)),Math.round(127.5*(1-dy/l)),Math.round(127.5*(1+1/l)),255],i);
  const tone=Math.round(211+h*52);
  color.set([tone-8,tone,tone+5,255],i);
 }
 return {size,normal,color};
}
// Decorative section through the existing Sunwell basin. All radii and
// water heights stay within the original exterior presentation envelope.
export function sunwellMasonryProfiles(){
 return {
  basin:[[0,.02],[3.82,.02],[4.05,.10],[4.05,.20],[3.96,.26],[3.96,.59],[3.88,.66],[3.88,.76],[3.96,.83],[3.96,.99],[3.88,1.06],[3.64,1.06],[3.49,1.00],[3.42,.90],[3.42,.64],[0,.64]],
  pedestal:[[0,.64],[.86,.64],[.86,.77],[.76,.84],[.60,.91],[.49,1.06],[.44,1.20],[.45,1.65],[.55,1.80],[.69,1.89],[.81,1.97],[.86,2.04],[.86,2.16],[.80,2.16],[.76,2.08],[0,2.08]]
 };
}