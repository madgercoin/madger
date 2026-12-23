// Decorative merchandise stays completely inside existing stall collision footprints.
// No new shop inventory, purchases or canon assignments are implied.
import {STALLS,groundAt,hubNavigationSegment,CANON,PUBLIC_COURTS,waterAt} from './hub-layout.mjs';
import {levelRoadCaps} from './burrow-architecture.mjs';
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

// Decorative garden crops: alternating rosettes, upright herbs and flowering
// rows, with deterministic variation and fallow gaps. Each terrace block is
// a separate culling unit. No changes to paths, quest state or collision.
export function gardenPlantingPlan(x,n){
 if(![x,n].every(Number.isFinite))throw RangeError('Invalid garden origin');
 const random=k=>{let v=Math.imul(k+113,1597334677);v=Math.imul(v^(v>>>16),2246822519);return ((v^(v>>>13))>>>0)/4294967296;};
 const blocks=[];
 for(let levelIndex=0;levelIndex<3;levelIndex++)for(const side of [-1,1]){
  const xx=x+side*39,nn=n-21+levelIndex*21,level=6+levelIndex*6;
  const block={x:xx,n:nn,level,beds:[],coping:[],stems:[],leaves:[],flowers:[]};
  for(const edge of [-1,1])block.coping.push({p:[xx,level+.10,-nn+edge*8.25],s:[70,.20,.48]});
  for(let row=-1;row<=1;row++){
   const z=-nn+row*4.8,kind=(row+1+levelIndex+(side===1?1:0))%3;
   block.beds.push({p:[xx,level+.08,z],s:[67,.16,2.8]});
   for(let i=0;i<28;i++){
    const k=levelIndex*1000+(side===1?500:0)+(row+1)*100+i;
    if(random(k*31+1)<.12)continue;
    const px=xx-32.4+i*2.4+(random(k*31+2)-.5)*.45,pz=z+(random(k*31+3)-.5)*.30;
    const ht=[.27,.82,.54][kind]*(.75+random(k*31+4)*.5),phase=random(k*31+5)*Math.PI*2;
    block.stems.push({p:[px,level+.16+ht/2,pz],s:[kind===1?.045:.065,ht,kind===1?.045:.065]});
    const count=[9,6,7][kind],palette=[['#355e37','#65934a','#8fa65a'],['#527f51','#42704e','#779d71'],['#315c44','#588d57','#749f58']][kind];
    for(let a=0;a<count;a++){
     const angle=phase+a*2.399963,reach=[.29,.19,.24][kind]*(.7+.5*random(k*31+6+a)),r=random(k*31+19+a);
     const lift=kind===1?.18+ht*(a+1)/(count+1):.16+ht*.52+r*.13;
     block.leaves.push({p:[px+Math.cos(angle)*reach,level+lift,pz+Math.sin(angle)*reach],s:[[.34,.23,.30][kind]*(.8+r*.35),.35,[.25,.10,.17][kind]*(.8+r*.35)],rot:[0,-angle,kind===1?.68:.12+r*.24],c:palette[(a+k)%3]});
    }
    if(kind===2&&random(k*31+30)>.28){
     const tone=['#dfb66e','#c77982','#e4d6a5'][k%3],y=level+.16+ht;
     block.flowers.push({p:[px,y+.02,pz],s:[.075,.06,.075],c:'#ba843d'});
     for(let a=0;a<5;a++){
      const angle=phase+a*Math.PI*2/5;
      block.leaves.push({p:[px+Math.cos(angle)*.105,y,pz+Math.sin(angle)*.105],s:[.11,.07,.06],rot:[0,-angle,.12],c:tone});
     }
    }
   }
  }
  blocks.push(block);
 }
 return blocks;
}

// Keep the interaction anchor and navigation data exactly where surveyed.
// Select a separate, flat, measured standing location for the visual resident.
// This is presentation only: it does not add collision, an access grant or a
// quest target. The resident faces the existing interaction point at rest.
export function residentDisplayAnchor(station){
 const [x,n,h]=station.at;
 for(const radius of [2.8,2.4,2]){
  for(let i=0;i<32;i++){
   const angle=i*Math.PI/16,px=x+Math.cos(angle)*radius,pn=n+Math.sin(angle)*radius;
   const height=groundAt(px,pn,h,.62);
   if(height===null||Math.abs(height-h)>.12||!hubNavigationSegment(station.at,[px,pn,height]))continue;
   return {at:[px,pn,height],yaw:Math.atan2(x-px,pn-n)};
  }
 }
 return {at:[...station.at],yaw:0};
}
// Near residents turn toward the player without sliding, snapping or reading
// the quest state. Outside conversation range they return to their idle pose.
export function residentPresentationYaw(anchor,current,player,dt,calm=false){
 if(calm||!(dt>0)||!Number.isFinite(dt))return current;
 const dx=player.x-anchor.at[0],dn=player.n-anchor.at[1],distance=Math.hypot(dx,dn);
 const target=distance>.65&&distance<9&&Math.abs(player.h-anchor.at[2])<.8?Math.atan2(dx,-dn):anchor.yaw;
 const delta=Math.atan2(Math.sin(target-current),Math.cos(target-current));
 return current+delta*(1-Math.exp(-Math.min(dt,.1)*5));
}

// Presentation-only contact shading, constrained to the rendered measured floor.
// The top offsets mirror buildGround's road, court and bridge meshes.
// Immutable measured route projection: cache direction, bounds and the same
// dry-bank cap decisions used by the mounted paving meshes. Contact sampling
// is frequent; do not recalculate road directions or water clearance per ray.
const CONTACT_ROADS=CANON.routes.map((r,i)=>{
 const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn),half=r.width/2;
 const wood=r.a==='bridge_w'&&r.b==='bridge_e';
 const caps=wood?null:levelRoadCaps(a,b,r.width,CANON.crossings,waterAt);
 return {a,b,len,half,ux:dx/len,un:dn/len,caps,offset:.045+i*.0004,
  minX:Math.min(a[0],b[0])-half,maxX:Math.max(a[0],b[0])+half,
  minN:Math.min(a[1],b[1])-half,maxN:Math.max(a[1],b[1])+half};
});
// The mounted cap is an eight-segment inscribed semicircle, not a disc.
// Use its chord radius so an alpha patch cannot float over the clipped edge.
function contactCapContains(out,side,half){
 const sector=Math.PI/8,angle=Math.atan2(out,side);
 const mid=(Math.min(7,Math.floor(angle/sector))+.5)*sector;
 return Math.hypot(out,side)<=half*Math.cos(sector/2)/Math.cos(angle-mid)+1e-9;
}
export function contactSurfaceHeight(x,n,h){
 const floor=groundAt(x,n,h,0);
 if(floor===null||Math.abs(floor-h)>.45)return null;
 let top=-Infinity;
 const offer=(y,offset)=>{if(Math.abs(y-floor)<.025)top=Math.max(top,y+offset);};
 for(const c of PUBLIC_COURTS)if(Math.abs(x-c.x)<=c.w/2&&Math.abs(n-c.n)<=c.d/2)offer(c.h,.065);
 for(const road of CONTACT_ROADS){
  const {a,b,len,half,ux,un,caps,offset,minX,maxX,minN,maxN}=road;
  if(!len||x<minX||x>maxX||n<minN||n>maxN)continue;
  const dx=x-a[0],dn=n-a[1],along=dx*ux+dn*un,side=dn*ux-dx*un;
  if(along<0||along>len){
   const first=along<0;
   if(!caps?.[first?0:1]||!contactCapContains(first?-along:along-len,side,half))continue;
   offer(first?a[2]:b[2],offset);
  }else if(Math.abs(side)<=half+1e-9)offer(a[2]+(b[2]-a[2])*along/len,offset);
 }
 for(const c of CANON.crossings){
  const [cx,cn,y]=c.at,ns=c.id==='BRW-C02';
  if(Math.abs(x-cx)<=(ns?c.width:c.span)/2&&Math.abs(n-cn)<=(ns?c.span:c.width)/2)offer(y,.09);
 }
 return Number.isFinite(top)?top+.006:null;
}
// A fixed 16-sector feathered patch, no texture or shadow-map pass. Unsupported
// sectors collapse to transparent degenerate triangles instead of bridging a
// void. Positions are world-space to simplify static batching and dynamic update.
export function contactShadowPlan(x,n,h,radius=.72){
 if(![x,n,h,radius].every(Number.isFinite)||radius<=0||radius>1)throw RangeError('Invalid contact patch');
 const positions=[],colors=[],center=contactSurfaceHeight(x,n,h),count=16;
 const sample=(r,i,alpha)=>{
  const angle=2*Math.PI*i/count,px=x+Math.cos(angle)*r,pn=n+Math.sin(angle)*r;
  return {x:px,n:pn,y:contactSurfaceHeight(px,pn,h),alpha};
 };
 const c={x,n,y:center,alpha:.33};
 const inner=Array.from({length:count},(_,i)=>sample(radius*.48,i,.20));
 const outer=Array.from({length:count},(_,i)=>sample(radius,i,0));
 const triangle=(a,b,d)=>{
  // A midpoint check also rejects triangles across a small gap or
  // abrupt level transition even when their corner samples are valid.
  const points=[a,b,d];let valid=points.every(p=>p.y!==null);
  if(valid){
   for(const [u,v] of [[a,b],[b,d],[d,a]]){
    const y=contactSurfaceHeight((u.x+v.x)/2,(u.n+v.n)/2,h);
    if(y===null||Math.abs(y-(u.y+v.y)/2)>.06){valid=false;break;}
   }
  }
  for(const p of points){positions.push(valid?p.x:x,valid?p.y:h,-(valid?p.n:n));colors.push(.025,.035,.028,valid?p.alpha:0);}
 };
 for(let i=0;i<count;i++){
  const j=(i+1)%count;
  triangle(c,inner[i],inner[j]);triangle(inner[i],outer[i],outer[j]);triangle(inner[i],outer[j],inner[j]);
 }
 return {positions,colors};
}
