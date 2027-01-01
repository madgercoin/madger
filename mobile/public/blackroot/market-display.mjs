// Decorative merchandise stays completely inside existing stall collision footprints.
// No new shop inventory, purchases or canon assignments are implied.
import {STALLS,groundAt,hubNavigationSegment,CANON,PUBLIC_COURTS,waterAt} from './hub-layout.mjs';
import {levelRoadCaps,gardenTerracePlan} from './burrow-architecture.mjs';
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
    for(let k=0;k<4;k++)pots.push({p:[tx+(k-1.5)*.52,1.425,z],s:[.23,.45,.23],c:k%2?'#937b63':'#ba7752'});
   }else{
    for(let j=0;j<15;j++){
     const sx=tx+(j%5-2)*.40+jitter(i,j),sz=z+(Math.floor(j/5)-1)*.38;
     const r=.145+(j%3)*.017;
     const height=r*(i%2?.85:1.1);
     produce.push({p:[sx,1.20+.93*height,sz],s:[r,height,r],c:palette[(i+(j%4===0?1:0))%palette.length]});
     if(j%3===0)leaves.push({p:[sx,1.20+1.86*height+.035,sz],s:[.032,.10,.032],c:'#47764a'});
    }
   }
  }
 }
 return {boxes,produce,pots,leaves};
}

// Original tailored canvas roof, not a scaled solid box. Coordinates are
// local to the stall: eaves meet the existing 3.7 m support posts, a curved
// ridge sheds rain, and the hanging hems remain above merchandise/headroom.
export function marketCanopyPlan(w,d,variant=0){
 if(!Number.isFinite(w)||!Number.isFinite(d)||w<=1||d<=1)throw RangeError('Invalid stall dimensions');
 const positions=[],uv=[],shade=[],indices=[],nx=28,nz=16;
 const halfW=w/2+.14,halfD=d/2+.30,support=d/2-.25;
 const height=(x,z)=>3.7+.68*(1-Math.min(1,Math.abs(z)/support)**2)
  -.07*Math.max(0,Math.abs(z)-support)/(.55)
  -.045*Math.sin(Math.PI*(x+halfW)/(2*halfW))**2;
 // Four original cloth treatments share the measured roof geometry.
 // Broad panel patterns, seams and bound hems survive at phone distance.
 const style=Number.isInteger(variant)&&variant>=0&&variant<4?variant:0;
 const panelTone=(i,j)=>{
  const u=i/nx,v=Math.abs(j/nz*2-1),panel=Math.floor(i/7);
  const pattern=[panel%2===0?.93:.79,Math.abs(u-.5)<.23?.80:.97,
    u<.22||u>.78?.78:.96,panel%2===0?.82:.96][style];
  const seam=i%7===0?.87:1,fade=1-.095*v*v;
  return Math.min(1,pattern*seam*fade+.025*Math.sin(Math.PI*u)*Math.sin(Math.PI*j/nz));
 };
 const point=(x,y,z,tone)=>{positions.push(x,y,z);uv.push(x*8,z*8);
  shade.push(tone,tone,tone);return positions.length/3-1;};
 for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){
  const x=(i/nx*2-1)*halfW,z=(j/nz*2-1)*halfD;
  point(x,height(x,z),z,panelTone(i,j));
 }
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const a=j*(nx+1)+i,b=a+nx+1;indices.push(a,b,a+1,a+1,b,b+1);}
 // Independently indexed folded eaves with a shallow scalloped cloth hem.
 for(const sign of [-1,1]){
  const z=sign*halfD,start=positions.length/3;
  for(let i=0;i<=nx;i++){
   const x=(i/nx*2-1)*halfW,y=height(x,z);
   const lower=y-.18-.055*Math.sin(i/nx*4*Math.PI)**2,topTone=panelTone(i,sign<0?0:nz);
   point(x,y,z,topTone);
   // Retain the exact original coordinates; a lighter binding finishes the edge.
   point(x,lower,z-sign*.035,Math.min(1,topTone+.105));
   // Continue the weave in the outward direction along the actual fold.
   uv[uv.length-1]=(z+sign*Math.hypot(y-lower,.035))*8;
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
// Original dressed-stone paving: a larger eight-metre period with irregular
// courses, staggered unequal setts and periodic mineral/weathering detail.
// Existing world UVs are retained; mount both maps at the same half repeat.
// This changes only material, not the measured surface or collision.
export function marketPavingTexture(){
 const size=512,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length),tau=2*Math.PI;
 const wrap=(n,m)=>((n%m)+m)%m,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const hash=(a,b)=>{let v=Math.imul(a+13,374761393)^Math.imul(b+19,668265263);v=Math.imul(v^(v>>>13),1274126177);return ((v^(v>>>16))>>>0)/4294967295;};
 const smooth=v=>{v=clamp(v,0,1);return v*v*(3-2*v);};
 const rows=16,weights=Array.from({length:rows},(_,r)=>.78+.44*hash(71,r)),total=weights.reduce((a,b)=>a+b,0);
 let edge=0;const courses=[0,...weights.map(w=>edge+=w/total)];courses[rows]=1;
 const stones=weights.map((_,r)=>{
  const count=11+r%3,widths=Array.from({length:count},(_,c)=>.72+.56*hash(c,r)),sum=widths.reduce((a,b)=>a+b,0);
  let t=0;const edges=[0,...widths.map(w=>t+=w/sum)];edges[count]=1;
  return {count,edges,shift:hash(57,r),tones:widths.map((_,c)=>hash(c+41,r))};
 });
 // Coarse interval lookup seeds the exact edge search. A final correction
 // uses the original edge comparisons; no texel is classified by rounding.
 const bins=256;
 const edgeLookup=edges=>{const out=new Uint8Array(bins);let i=0;
  for(let b=0;b<bins;b++){while(i<edges.length-2&&b/bins>=edges[i+1])i++;out[b]=i;}return out;};
 const rowLookup=edgeLookup(courses),stoneLookup=stones.map(stone=>edgeLookup(stone.edges));
 // Periodic smooth lattice noise, precomputed separately along both axes.
 // Reusing coordinates and samples avoids repeated hashing for each pixel.
 function noiseField(k,salt){
  const lattice=new Float32Array(k*k),indices=new Uint16Array(size),mix=new Float32Array(size);
  for(let y=0;y<k;y++)for(let x=0;x<k;x++)lattice[y*k+x]=hash(x+salt,y+salt*3);
  for(let i=0;i<size;i++){const v=(i+.5)/size*k;indices[i]=Math.floor(v);mix[i]=smooth(v-indices[i]);}
  // Two active horizontally interpolated lattice rows per field. Keep
  // Float32 samples/weights and Float64 intermediate arithmetic exactly as
  // before; do not retain an expanded texture-sized noise field.
  const upper=Uint16Array.from(indices,i=>(i+1)%k);
  let lo=-1,hi=-1,fy=0,p=new Float64Array(size),q=new Float64Array(size);
  const fill=(row,dest)=>{const base=row*k;for(let x=0;x<size;x++){
   const fx=mix[x];dest[x]=lattice[base+indices[x]]*(1-fx)+lattice[base+upper[x]]*fx;
  }};
  return {prepare(y){
   const a=indices[y],b=upper[y];fy=mix[y];
   if(a!==lo){if(a===hi){const swap=p;p=q;q=swap;hi=-1;}else fill(a,p);lo=a;}
   if(b!==hi){fill(b,q);hi=b;}
  },at:x=>p[x]*(1-fy)+q[x]*fy};
 }
 const mineral=noiseField(16,37),grain=noiseField(96,19),chips=noiseField(128,73),weather=noiseField(4,29);
 // Reuse the exact periodic texel-centre phase lattice for joint warping.
 // Retain independent output buffers and the original arithmetic order.
 const phase=(a,b)=>Float64Array.from({length:size},(_,k)=>Math.sin(tau*((k+(a+b)/2)/size)));
 const rowWarp=phase(7,2),colWarp=phase(3,11),xWarp=phase(19,0),yWarp=phase(0,23);
 for(let y=0;y<size;y++){
  mineral.prepare(y);grain.prepare(y);chips.prepare(y);weather.prepare(y);
  for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;
  const py=wrap(v+.0025*rowWarp[(7*x+2*y)&(size-1)]+.001*xWarp[(19*x)&(size-1)],1);
  let row=rowLookup[Math.min(bins-1,Math.floor(py*bins))];while(row<rows-1&&py>=courses[row+1])row++;
  const {count,edges,shift,tones}=stones[row];
  const px=wrap(u+shift+.002*colWarp[(3*x+11*y)&(size-1)]+.001*yWarp[(23*y)&(size-1)],1);
  let col=stoneLookup[row][Math.min(bins-1,Math.floor(px*bins))];while(col<count-1&&px>=edges[col+1])col++;
  const dx=Math.min(px-edges[col],edges[col+1]-px)*count,dy=Math.min(py-courses[row],courses[row+1]-py)*rows;
  // Rounded chipped corners; small joint width is always preserved.
  const corner=dx<.07&&dy<.07?.07-Math.hypot(.07-dx,.07-dy):Math.min(dx,dy);
  const d=Math.min(dx,dy,corner),chip=chips.at(x),face=smooth((d-.025-.018*chip)/.054),rim=smooth(d/.12);
  const tone=tones[col],strata=mineral.at(x)-.5,detail=grain.at(x)-.5,noise=hash(x,y)-.5,wet=weather.at(x),damp=smooth((wet-.35)*1.5);
  const patina=smooth((wet-.61)*3)*(.24+.76*(1-rim));
  const light=131+tone*47+strata*30+detail*24+noise*7-damp*18-8*(1-rim);
  const mortar=72+detail*10+noise*4-damp*10,base=mortar+(light-mortar)*face;
  const i=(y*size+x)*4;
  albedo[i]=Math.round(clamp(base*(1.10-.23*patina),0,255));albedo[i+1]=Math.round(clamp(base*(1.02+.08*patina),0,255));albedo[i+2]=Math.round(clamp(base*(.88-.08*patina),0,255));albedo[i+3]=255;
  const h=Math.round(clamp(28+face*(172+tone*19+strata*20+detail*18+noise*8)-patina*5,0,255));
  relief[i]=relief[i+1]=relief[i+2]=h;relief[i+3]=255;
  }
 }
 return {size,albedo,relief};
}

// Cut the raised beds and coping at the surveyed walk-cart lanes. Take the
// conservative projection over the full depth of each strip, not just its
// centre. Only the two level western approaches cross a planting block.
function gardenOpenSpans(xmin,xmax,north,halfDepth,level,dx,dn){
 let spans=[[xmin,xmax]];
 for(const r of CANON.routes){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b];
  if(a[2]!==level||b[2]!==level||!r.b.startsWith('garden_'))continue;
  const x=b[0]-a[0],n=b[1]-a[1],margin=r.width/2+.08;
  if(Math.max(a[0],b[0])+dx+margin<xmin||Math.min(a[0],b[0])+dx-margin>xmax||
     Math.abs(north-(a[1]+b[1])*.5-dn)>Math.abs(n)*.5+halfDepth+margin)continue;
  if(!n)return [];
  const middle=a[0]+dx+(north-a[1]-dn)*x/n;
  const buffer=(margin*Math.hypot(x,n)+halfDepth*Math.abs(x))/Math.abs(n);
  spans=spans.flatMap(([lo,hi])=>[[lo,Math.min(hi,middle-buffer)],[Math.max(lo,middle+buffer),hi]]).filter(([lo,hi])=>hi-lo>.1);
 }
 return spans;
}

// Allocate planting by usable length so the approach through a row stays
// open. The beds remain anchored to the same measured terrace footprint.
export function gardenPlantingPlan(x,n){
 if(![x,n].every(Number.isFinite))throw RangeError('Invalid garden origin');
 const random=k=>{let v=Math.imul(k+113,1597334677);v=Math.imul(v^(v>>>16),2246822519);return ((v^(v>>>13))>>>0)/4294967296;};
 const origin=CANON.landmarks.find(l=>l.id==='BRW-04').at;
 const blocks=[];
 for(const {x:xx,n:nn,level,levelIndex,side} of gardenTerracePlan(x,n)){
  const block={x:xx,n:nn,level,beds:[],coping:[],stems:[],leaves:[],flowers:[]};
  const spans=(width,z,halfDepth)=>gardenOpenSpans(xx-width/2,xx+width/2,-z,halfDepth,level,x-origin[0],n-origin[1]);
  for(const edge of [-1,1]){
   const z=-nn+edge*8.25,stones=[];
   for(const [lo,hi] of spans(70,z,.24)){
    const count=Math.max(1,Math.round((hi-lo)/1.72));
    let a=lo;
    for(let i=0;i<count;i++){
     const k=levelIndex*1600+edge*700+i*5+side*300;
     const b=i===count-1?hi:lo+(hi-lo)*(i+1)/count+(random(k)-.5)*.38;
     const h=.18+random(k+1)*.042;
     stones.push({p:[(a+b)/2,level+h/2,z],s:[b-a-.018,h,.44+.04*random(k+2)],c:['#eddcbc','#d2c9a8','#dbd4bb','#dbcfb9'][Math.floor(random(k+3)*4)]});
     a=b;
    }
   }
   block.coping.push({stones});
  }
  for(let row=-1;row<=1;row++){
   const z=-nn+row*4.8,kind=(row+1+levelIndex+(side===1?1:0))%3;
   const parts=spans(67,z,1.4).filter(([a,b])=>b-a>2.7).map(([a,b])=>({a,b,z,roots:[]}));
   block.beds.push({parts});
   // Keep the first and last rosettes inside the bed even at full spread.
   const usable=parts.reduce((sum,p)=>sum+p.b-p.a-2.4,0);
   if(!(usable>0))continue;
   for(let i=0;i<28;i++){
    const k=levelIndex*1000+(side===1?500:0)+(row+1)*100+i;
    if(random(k*31+1)<.12)continue;
    let u=usable*(i+.5+(random(k*31+2)-.5)*.26)/28;
    const part=parts.find(p=>{const len=p.b-p.a-2.4;if(u<=len)return true;u-=len;return false;});
    const px=part.a+1.2+u,pz=z+(random(k*31+3)-.5)*.54;
    part.roots.push([px,pz]);
    const ht=[.27,.82,.54][kind]*(.75+random(k*31+4)*.5),phase=random(k*31+5)*Math.PI*2;
    block.stems.push({p:[px,level+.16+ht/2,pz],s:[kind===1?.045:.065,ht,kind===1?.045:.065]});
    const count=[9,6,7][kind],palette=[['#385e3e','#679747','#a8b957'],['#6a9654','#3d775a','#92af62'],['#235640','#539357','#a8af52']][kind];
    // The blade starts at local (-1,0,0). Rotate and scale its centre from
    // that root so even a high branch actually intersects the measured stem.
    const blade=(angle,y,length,width,lift,curve,c)=>{
     const arm=length*Math.cos(lift);
     block.leaves.push({p:[px+Math.cos(angle)*arm,y+length*Math.sin(lift),pz+Math.sin(angle)*arm],s:[length,curve,width],rot:[0,-angle,lift],c});
    };
    for(let a=0;a<count;a++){
     const angle=phase+a*2.399963,r=random(k*31+19+a),f=(a+.5)/count;
     const length=[.46,.29,.36][kind]*(.86+.26*r)*(1.06-.25*f);
     const lift=kind===0?.03+.62*f:kind===1?.20+.42*r:.13+.32*f;
     blade(angle,level+.16+ht*f*.88,length,[.34,.13,.21][kind]*(.8+r*.35),lift,.20+.12*random(k*31+6+a),palette[Math.min(2,Math.floor(f*3))]);
    }
    if(kind===2&&random(k*31+30)>.28){
     const tone=['#f2be54','#bc8ad8','#f4e3bc','#d67060'][k%4],y=level+.16+ht;
     block.flowers.push({p:[px,y+.02,pz],s:[.075,.06,.075],c:'#ba843d'});
     for(let a=0;a<5;a++)blade(phase+a*Math.PI*2/5,y,.14,.108,.12,.08,tone);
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
// Each contact probe only needs roads whose original bounding rectangles
// contain its point. Keep road order and the exact cap/height tests unchanged.
const CONTACT_CELL=24;
const contactCell=v=>Math.floor(v/CONTACT_CELL);
const contactRoadCells=new Map();
for(const road of CONTACT_ROADS){
 for(let x=contactCell(road.minX);x<=contactCell(road.maxX);x++){
  let column=contactRoadCells.get(x);
  if(!column){column=new Map();contactRoadCells.set(x,column);}
  for(let n=contactCell(road.minN);n<=contactCell(road.maxN);n++){
   let entries=column.get(n);
   if(!entries){entries=[];column.set(n,entries);}
   entries.push(road);
  }
 }
}
const NO_CONTACT_ROADS=Object.freeze([]);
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
 for(const road of contactRoadCells.get(contactCell(x))?.get(contactCell(n))??NO_CONTACT_ROADS){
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
// Fixed fan topology is shared across patches, not the sampled terrain heights.
// Number the undirected edges once, preserving the original traversal order.
const CONTACT_SECTORS=16;
const CONTACT_DIRECTIONS=Array.from({length:CONTACT_SECTORS},(_,i)=>{
 const angle=2*Math.PI*i/CONTACT_SECTORS;return [Math.cos(angle),Math.sin(angle)];
});
const CONTACT_TRIANGLES=[],contactEdgeIds=new Map();
function contactEdgeId(a,b){
 const key=Math.min(a,b)*(2*CONTACT_SECTORS+1)+Math.max(a,b);
 if(!contactEdgeIds.has(key))contactEdgeIds.set(key,contactEdgeIds.size);
 return contactEdgeIds.get(key);
}
function contactTriangle(a,b,c){
 CONTACT_TRIANGLES.push([a,b,c,contactEdgeId(a,b),contactEdgeId(b,c),contactEdgeId(c,a)]);
}
for(let i=0;i<CONTACT_SECTORS;i++){
 const j=(i+1)%CONTACT_SECTORS,a=1+i,b=1+j,c=1+CONTACT_SECTORS+i,d=1+CONTACT_SECTORS+j;
 contactTriangle(0,a,b);contactTriangle(a,c,d);contactTriangle(a,d,b);
}
// Each live patch owns its scratch storage and existing attribute arrays.
 // Static callers still receive independent ordinary arrays with identical fan output.
export function createContactShadowWriter(positions,colors){
 const vertices=CONTACT_TRIANGLES.length*3;
 if(positions.length!==vertices*3||colors.length!==vertices*4)throw RangeError('Invalid contact buffers');
 const count=2*CONTACT_SECTORS+1,px=new Array(count),pn=new Array(count),py=new Array(count),edges=new Array(contactEdgeIds.size);
 let height=0;
 const edgeValid=(a,b,id)=>{
  let y=edges[id];if(y===undefined){y=contactSurfaceHeight((px[a]+px[b])/2,(pn[a]+pn[b])/2,height);edges[id]=y;}
  return y!==null&&Math.abs(y-(py[a]+py[b])/2)<=.06;
 };
 return (x,n,h,radius=.72)=>{
  if(!Number.isFinite(x)||!Number.isFinite(n)||!Number.isFinite(h)||!Number.isFinite(radius)||radius<=0||radius>1)throw RangeError('Invalid contact patch');
  height=h;edges.fill(undefined);
  px[0]=x;pn[0]=n;py[0]=contactSurfaceHeight(x,n,h);
  for(let ring=0;ring<2;ring++){
   const r=ring===0?radius*.48:radius;
   for(let j=0;j<CONTACT_SECTORS;j++){
    const [dx,dn]=CONTACT_DIRECTIONS[j],i=1+ring*CONTACT_SECTORS+j,sx=x+dx*r,sn=n+dn*r;
    px[i]=sx;pn[i]=sn;py[i]=contactSurfaceHeight(sx,sn,h);
   }
  }
  let p=0,k=0;
  for(const triangle of CONTACT_TRIANGLES){
   const [a,b,c,ab,bc,ca]=triangle;
   const valid=py[a]!==null&&py[b]!==null&&py[c]!==null&&edgeValid(a,b,ab)&&edgeValid(b,c,bc)&&edgeValid(c,a,ca);
   for(let j=0;j<3;j++){
    const i=triangle[j];
    positions[p++]=valid?px[i]:x;positions[p++]=valid?py[i]:h;positions[p++]=-(valid?pn[i]:n);
    colors[k++]=.025;colors[k++]=.035;colors[k++]=.028;colors[k++]=valid?(i===0?.33:i<=CONTACT_SECTORS?.20:0):0;
   }
  }
 };
}
export function contactShadowPlan(x,n,h,radius=.72){
 const vertices=CONTACT_TRIANGLES.length*3,positions=new Array(vertices*3),colors=new Array(vertices*4);
 createContactShadowWriter(positions,colors)(x,n,h,radius);
 return {positions,colors};
}
