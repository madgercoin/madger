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
 // Integer wave frequencies repeat on the texel-centre phase lattice.
 // Store the original Float64 derivative terms for one period per wave;
 // preserve accumulation order and the exact authored RGBA8 output.
 const waves=[[2,3,.19],[4,-2,.12],[7,5,.055],[1,-4,.10]].map(([a,b,amp])=>{
  const len=Math.hypot(a,b),phase=new Float64Array(size*3);
  for(let k=0;k<size;k++){
   const angle=tau*((k+(a+b)/2)/size),s=amp*Math.cos(angle),i=k*3;
   phase[i]=s*a/len;phase[i+1]=s*b/len;phase[i+2]=amp*Math.sin(angle);
  }
  return {a,b,phase};
 });
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let dx=0,dy=0,h=0;
  for(const {a,b,phase} of waves){
   const i=((a*x+b*y)&(size-1))*3;
   dx+=phase[i];dy+=phase[i+1];h+=phase[i+2];
  }
  const l=Math.hypot(dx,dy,1),i=(y*size+x)*4;
  normal[i]=Math.round(127.5*(1-dx/l));normal[i+1]=Math.round(127.5*(1-dy/l));normal[i+2]=Math.round(127.5*(1+1/l));normal[i+3]=255;
  const tone=Math.round(211+h*52);
  color[i]=tone-8;color[i+1]=tone;color[i+2]=tone+5;color[i+3]=255;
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
// Join the measured water race into one non-overlapping surface. Independent
// rectangles leave dry wedges at bends and fight for depth on the inner bank.
// Rounded outside joins follow the same distance-to-segment envelope as
// waterAt; nothing here changes water depth, public ground or collision.
export function waterRacePlan(points,width=6,offset=.01){
 if(!Array.isArray(points)||points.length<2||!Number.isFinite(width)||width<=0||!Number.isFinite(offset)||points.some(p=>!Array.isArray(p)||p.length!==3||!p.every(Number.isFinite)))throw RangeError('Invalid water race');
 const r=width/2,positions=[],uv=[],indices=[],segments=[];
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i],dx=b[0]-a[0],dn=b[1]-a[1],length=Math.hypot(dx,dn);
  if(length<=width)throw RangeError('Water segment too short for joined banks');
  segments.push({a,b,dx:dx/length,dn:dn/length,length,left:[-dn/length,dx/length]});
 }
 const height=(x,n)=>{
  let distance=Infinity,h=0;
  for(const s of segments){
   const dx=s.b[0]-s.a[0],dn=s.b[1]-s.a[1];
   const t=Math.max(0,Math.min(1,((x-s.a[0])*dx+(n-s.a[1])*dn)/(dx*dx+dn*dn)));
   const d=Math.hypot(x-s.a[0]-dx*t,n-s.a[1]-dn*t);
   if(d<distance){distance=d;h=s.a[2]+(s.b[2]-s.a[2])*t;}
  }
  return h+offset;
 };
 const point=(x,n)=>{const id=positions.length/3;positions.push(x,height(x,n),-n);uv.push(...waterSurfaceUV(x,-n));return id;};
 const bank=(p,v)=>point(p[0]+r*v[0],p[1]+r*v[1]);
 const side=(s,sign)=>s.left.map(v=>v*sign);
 const triangle=(a,b,c)=>{
  const ax=positions[b*3]-positions[a*3],az=positions[b*3+2]-positions[a*3+2],bx=positions[c*3]-positions[a*3],bz=positions[c*3+2]-positions[a*3+2];
  const up=az*bx-ax*bz;
  if(Math.abs(up)>1e-9)indices.push(a,...(up>0?[b,c]:[c,b]));
 };
 const fan=(p,from,sweep,pivot,first,last)=>{
  const angle=Math.atan2(from[1],from[0]),count=Math.max(1,Math.ceil(Math.abs(sweep)/(Math.PI/24)));
  let previous=first;
  for(let k=1;k<=count;k++){
   const a=angle+sweep*k/count,next=k===count?last:bank(p,[Math.cos(a),Math.sin(a)]);
   triangle(pivot,previous,next);previous=next;
  }
 };
 const first=segments[0],last=segments.at(-1);
 first.start=[bank(first.a,first.left),bank(first.a,side(first,-1))];
 last.end=[bank(last.b,last.left),bank(last.b,side(last,-1))];
 // Round terminal caps remain inside the measured radius.
 fan(first.a,first.left,Math.PI,point(first.a[0],first.a[1]),...first.start);
 fan(last.b,last.left,-Math.PI,point(last.b[0],last.b[1]),...last.end);
 for(let i=1;i<segments.length;i++){
  const a=segments[i-1],b=segments[i],p=b.a,dot=a.dx*b.dx+a.dn*b.dn,cross=a.dx*b.dn-a.dn*b.dx;
  if(dot<=-.8)throw RangeError('Water bend too sharp for joined banks');
  if(Math.abs(cross)<1e-10){a.end=b.start=[bank(p,a.left),bank(p,side(a,-1))];continue;}
  const sign=cross>0?1:-1,inner=sign===1?0:1,outer=1-inner;
  const v=[sign*(a.left[0]+b.left[0])/(1+dot),sign*(a.left[1]+b.left[1])/(1+dot)];
  const inset=r*Math.hypot(...v);
  if(inset>=Math.min(a.length,b.length)/2)throw RangeError('Water bend overlaps adjacent join');
  const shared=bank(p,v),va=side(a,-sign),vb=side(b,-sign),before=bank(p,va),after=bank(p,vb);
  a.end=[];b.start=[];a.end[inner]=b.start[inner]=shared;a.end[outer]=before;b.start[outer]=after;
  fan(p,va,Math.atan2(cross,dot),shared,before,after);
 }
 for(const {start:[a,b],end:[c,d]} of segments){triangle(a,b,c);triangle(b,d,c);}
 return {positions,uv,indices};
}

// Shade the existing joined race, not a new bed or navigable surface. Split
// each original triangle into 16 coplanar faces with shared edge midpoints.
// This gives the shallow margins and centre distinct linear-light tints
// without another texture, draw, shader loop or per-frame geometry work.
// The distance is a presentation proxy for shallows, not a depth model.
export function waterRaceShadingPlan(points,width=6,offset=.01){
 const base=waterRacePlan(points,width,offset);
 const positions=base.positions.slice(),uv=base.uv.slice();
 let indices=base.indices;
 for(let level=0;level<2;level++){
  const edges=new Map(),next=[];
  const midpoint=(a,b)=>{
   const key=Math.min(a,b)+':'+Math.max(a,b);
   if(edges.has(key))return edges.get(key);
   const id=positions.length/3,x=(positions[a*3]+positions[b*3])/2,
    y=(positions[a*3+1]+positions[b*3+1])/2,z=(positions[a*3+2]+positions[b*3+2])/2;
   positions.push(x,y,z);uv.push(...waterSurfaceUV(x,z));edges.set(key,id);return id;
  };
  for(let i=0;i<indices.length;i+=3){
   const [a,b,c]=indices.slice(i,i+3),ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
   next.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);
  }
  indices=next;
 }
 const segments=points.slice(1).map((b,i)=>{
  const a=points[i],dx=b[0]-a[0],dn=b[1]-a[1];return {x:a[0],n:a[1],dx,dn,len2:dx*dx+dn*dn};
 });
 const color=[],deep=[.66,.81,.94],shallows=[.98,1,.79],bank=[.56,.72,.59];
 const smooth=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t);};
 for(let i=0;i<positions.length;i+=3){
  const x=positions[i],n=-positions[i+2];let distance2=Infinity;
  for(const s of segments){
   const dx=x-s.x,dn=n-s.n,t=Math.min(1,Math.max(0,(dx*s.dx+dn*s.dn)/s.len2));
   distance2=Math.min(distance2,(dx-s.dx*t)**2+(dn-s.dn*t)**2);
  }
  const d=Math.sqrt(distance2)/(width/2),a=smooth((d-.22)/.53),b=smooth((d-.77)/.23);
  for(let c=0;c<3;c++){const v=deep[c]+(shallows[c]-deep[c])*a;color.push(v+(bank[c]-v)*b);}
 }
 return {positions,uv,indices,color};
}
