// Decorative merchandise stays completely inside existing stall collision footprints.
// No new shop inventory, purchases or canon assignments are implied.
import {STALLS} from './hub-layout.mjs';
export function marketDisplayPlan(){
 const boxes=[],produce=[],pots=[],leaves=[];
 const jitter=(i,j)=>Math.sin((i+1)*29+(j+3)*41)*.035;
 for(const [i,[x,n,w,d]] of STALLS.entries()){
  const palette=['#aa422b','#c99a32','#658643','#7b4470','#be7442','#a8a052','#b65531','#7f9a48'];
  // Two shallow slatted display trays across the existing counter top.
  for(const side of [-1,1]){
   const tx=x+side*w*.23,z=-n;
   boxes.push({p:[tx,1.15,z],s:[2.45,.10,1.5],c:'#9f7548'});
   for(const sign of [-1,1]){
    boxes.push({p:[tx+sign*1.20,1.27,z],s:[.09,.25,1.5],c:'#c2a16e'});
    boxes.push({p:[tx,1.27,z+sign*.72],s:[2.45,.25,.09],c:'#c2a16e'});
   }
   if(i===3||i===6){
    for(let k=0;k<4;k++)pots.push({p:[tx+(k-1.5)*.52,1.45,z],s:[.23,.45,.23],c:k%2?'#937b63':'#ba7752'});
   }else{
    for(let j=0;j<15;j++){
     const sx=tx+(j%5-2)*.40+jitter(i,j),sz=z+(Math.floor(j/5)-1)*.38;
     const r=.145+(j%3)*.017;
     produce.push({p:[sx,1.24+r,sz],s:[r,r*(i%2?.85:1.1),r],c:palette[(i+(j%4===0?1:0))%palette.length]});
     if(j%3===0)leaves.push({p:[sx,1.24+2*r,sz],s:[.032,.10,.032],c:'#47764a'});
    }
   }
  }
 }
 return {boxes,produce,pots,leaves};
}

// Original tailored canvas roof, not a scaled solid box. Coordinates are
// local to the stall: eaves meet the existing 3.7 m support posts, a curved
// ridge sheds rain, and the hanging hems remain above merchandise/headroom.
export function marketCanopyPlan(w,d){
 if(!Number.isFinite(w)||!Number.isFinite(d)||w<=1||d<=1)throw RangeError('Invalid stall dimensions');
 const positions=[],uv=[],shade=[],indices=[],nx=28,nz=16;
 const halfW=w/2+.14,halfD=d/2+.30,support=d/2-.25;
 const height=(x,z)=>3.7+.68*(1-Math.min(1,Math.abs(z)/support)**2)
  -.07*Math.max(0,Math.abs(z)-support)/(.55)
  -.045*Math.sin(Math.PI*(x+halfW)/(2*halfW))**2;
 const tone=i=>i%7===0||i%7===1?.78:1;
 const point=(x,y,z,i)=>{positions.push(x,y,z);uv.push(x*8,z*8);const v=tone(i);shade.push(v,v,v);return positions.length/3-1;};
 for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
  const x=(i/nx*2-1)*halfW,z=(j/nz*2-1)*halfD;
  point(x,height(x,z),z,i);
 }
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+nx+1;indices.push(a,b,a+1,a+1,b,b+1);}
 // Independently indexed folded eaves with a shallow scalloped cloth hem.
 for(const sign of [-1,1]){
  const z=sign*halfD,start=positions.length/3;
  for(let i=0;i<=nx;i++){
   const x=(i/nx*2-1)*halfW,y=height(x,z);
   point(x,y,z,i);
   point(x,y-.18-.055*Math.sin(i/nx*4*Math.PI)**2,z-sign*.035,i);
   // Vertical texture axis for woven hem rather than a collapsed planar UV.
   uv[uv.length-1]=z*8+.18*8;
  }
  for(let i=0;i<nx;i++){const a=start+2*i;indices.push(a,a+1,a+2,a+2,a+1,a+3);}
 }
 return {positions,uv,shade,indices};
}

// Small repeatable original weave, no downloaded art or per-frame texture work.
export function marketCanvasWeave(){
 const size=64,data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const warp=x%4<2,weft=y%4<2,over=((x>>2)+(y>>2))%2===0;
  const v=warp&&weft?(over?239:213):warp||weft?229:199;
  const i=(y*size+x)*4;data.set([v,v,v,255],i);
 }
 return {size,data};
}
// Tileable original weathered stone setts. Albedo and relief are independent,
// so the public circulation reads as laid masonry instead of grassy terrain.
// One 4 m repeat is shared by plaza and road UVs; no geometric trip hazards.
export function marketPavingTexture(){
 const size=256,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length);
 const wrap=(n,m)=>((n%m)+m)%m;
 const hash=(a,b)=>{let v=Math.imul(a+13,374761393)^Math.imul(b+19,668265263);v=Math.imul(v^(v>>>13),1274126177);return ((v^(v>>>16))>>>0)/4294967295;};
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  // Periodic deviations keep the mortar continuous across texture boundaries.
  const u=(x+.5)/size,v=(y+.5)/size;
  const py=v*8+.035*Math.sin(2*Math.PI*u*4),row=Math.floor(py),fy=wrap(py,1);
  const px=u*6+(wrap(row,2)? .5:0)+.035*Math.sin(2*Math.PI*v*8),col=Math.floor(px),fx=wrap(px,1);
  const r=wrap(row,8),c=wrap(col,6),stone=hash(c,r);
  const edge=Math.min(fx,1-fx,fy,1-fy);
  const noise=hash(x,y),grain=(noise-.5)*18;
  const face=clamp((edge-.028)/.045,0,1),bevel=face*face*(3-2*face);
  const light=125+stone*35+grain+5*Math.sin((u*19+v*13)*Math.PI*2);
  const mortar=77+grain*.6,base=mortar+(light-mortar)*bevel;
  const i=(y*size+x)*4;
  albedo.set([clamp(Math.round(base*1.06),0,255),clamp(Math.round(base*1.02),0,255),clamp(Math.round(base*.94),0,255),255],i);
  const h=Math.round(28+bevel*(176+noise*20));relief.set([h,h,h,255],i);
 }
 return {size,albedo,relief};
}