// Original tile roof surface. Four independently indexed faces preserve
// hard ridge/gable edges, outward winding and world-scale material density.
// The measured shell extents, height and existing collision stay unchanged.
export function gabledRoofPlan(w,d,rise,timbered=false){
 if(![w,d,rise].every(n=>Number.isFinite(n)&&n>0))throw RangeError('Invalid roof dimensions');
 const a=[-w/2,0,-d/2],b=[w/2,0,-d/2],c=[-w/2,0,d/2],e=[w/2,0,d/2],f=[0,rise,-d/2],g=[0,rise,d/2];
 const slope=Math.hypot(w/2,rise),positions=[],uv=[],indices=[],groups=[];
 const face=(points,coords,tri,materialIndex)=>{
  const base=positions.length/3,start=indices.length;
  points.forEach((v,i)=>{positions.push(...v);uv.push(...coords[i]);});
  indices.push(...tri.map(i=>i+base));const previous=groups.at(-1);if(previous?.materialIndex===materialIndex)previous.count+=tri.length;else groups.push({start,count:tri.length,materialIndex});
 };
 const u=d/3,v=slope/3;
 face([a,c,g,f],[[0,0],[u,0],[u,v],[0,v]],[0,1,2,0,2,3],0);
 face([b,f,g,e],[[0,0],[0,v],[u,v],[u,0]],[0,1,2,0,2,3],0);
 if(!timbered){
  const end=[[0,0],[w/6,rise/3],[w/3,0]];
  face([a,f,b],end,[0,1,2],1);
  face([c,e,g],[end[0],end[2],end[1]],[0,1,2],1);
 }else{
  // Partition each original gable plane into plaster infill and timber
  // framing: tie beam, raking verge, kingpost and paired diagonal braces.
  // The roof slopes and whole shell envelope are unchanged. Infill and wood
  // are disjoint faces, not coplanar overlays (no depth fighting).
  const half=w/2,base=Math.min(.16,rise*.12),top=rise-Math.min(.22,rise*.15);
  const inner=half*(top-base)/rise,beam=Math.min(.14,inner*.09);
  const left=[-half,0],right=[half,0],peak=[0,rise];
  const il=[-inner,base],ir=[inner,base],ip=[0,top];
  const lower=[-beam,base],upper=[-beam,top-(top-base)*beam/inner];
  const mirror=p=>[-p[0],p[1]],lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const q1=lerp(il,upper,.40),q2=lerp(il,upper,.50);
  const p1=lerp(lower,upper,.10),p2=lerp(lower,upper,.26);
  const reflect=poly=>poly.map(mirror).reverse();
  const infill=[[il,q1,p1,lower],[q2,upper,p2]];
  const timber=[
   {poly:[left,peak,ip,il],axis:[half,rise]},
   {poly:[peak,right,ir,ip],axis:[half,-rise]},
   {poly:[right,left,il,ir],axis:[1,0]},
   {poly:[lower,upper,ip,mirror(upper),mirror(lower)],axis:[0,1]},
   {poly:[q1,q2,p2,p1],axis:[p1[0]-q1[0],p1[1]-q1[1]]},
   {poly:reflect([q1,q2,p2,p1]),axis:[q1[0]-p1[0],p1[1]-q1[1]]},
  ];
  const gable=(poly,z,mat,axis)=>{
   const ordered=z<0?poly:[...poly].reverse(),tri=[];
   for(let i=1;i<ordered.length-1;i++)tri.push(0,i,i+1);
   const len=axis?Math.hypot(...axis):1,dx=axis?axis[0]/len:0,dy=axis?axis[1]/len:1;
   // Timber's lengthwise grain follows its actual member; plaster retains
   // the original metre-scale gable mapping.
   const coords=ordered.map(([x,y])=>mat===1?[(x+half)/3,y/3]:[(x*dy-y*dx)/3,(x*dx+y*dy)/3]);
   face(ordered.map(([x,y])=>[x,y,z]),coords,tri,mat);
  };
  // Three contiguous material groups; a single extra group per roof.
  for(const z of [-d/2,d/2])for(const poly of infill){gable(poly,z,1);gable(reflect(poly),z,1);}
  for(const z of [-d/2,d/2])for(const {poly,axis} of timber)gable(poly,z,2,axis);
 }
 return {positions,uv,indices,groups};
}

// Periodic overlapping clay courses, staggered joints, weathered fired
// colour and relief. Shared small texture, no new assets or geometry cost.
export function roofTileTexture(){
 const size=256,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length);
 const wrap=(x,m)=>((x%m)+m)%m;
 const hash=(x,y)=>{let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 // The repeat has two staggered column patterns and eight tile rows.
 // Cache only invariant terms; keep per-pixel grain and operation order.
 const columns=[0,1].map(parity=>Array.from({length:size},(_,x)=>{
  const u=(x+.5)/size,px=u*8+parity*.5,col=Math.floor(px),fx=wrap(px,1);
  return {col:wrap(col,8),seam:clamp(Math.min(fx,1-fx)/.05,0,1),crown:Math.sin(Math.PI*fx)**.7};
 }));
 const tiles=Array.from({length:8},(_,row)=>Array.from({length:8},(_,col)=>hash(col,row)));
 // Integer frequencies at power-of-two texel centres form an exact phase
 // lattice. The byte-level regression guards the periodic sine reduction.
 const weatherTable=Array.from({length:size},(_,k)=>4*Math.sin(2*Math.PI*((k+2.5)/size)));
 for(let y=0;y<size;y++){
  const v=(y+.5)/size,py=v*8,row=Math.floor(py),fy=wrap(py,1),pattern=columns[row%2],tileRow=tiles[row];
  const nose=clamp(fy/.065,0,1),lap=clamp((1-fy)/.035,0,1);
  for(let x=0;x<size;x++){
   const {col,seam,crown}=pattern[x],tile=tileRow[col],grain=(hash(x,y)-.5)*12;
   const weather=weatherTable[(3*x+2*y)%size];
   const shade=.54+.46*seam*nose*lap;
   const base=(118+35*tile+16*crown+weather+grain)*shade;
   const h=Math.round(25+seam*nose*lap*(70+85*crown+42*(1-fy)));
   const i=(y*size+x)*4;
   albedo[i]=Math.round(base);albedo[i+1]=Math.round(base*.58);albedo[i+2]=Math.round(base*.41);albedo[i+3]=255;
   relief[i]=h;relief[i+1]=h;relief[i+2]=h;relief[i+3]=255;
  }
 }
 return {size,albedo,relief};
}
// Render-only masonry deck under a measured raised public path. The top
// remains the existing walkable strip; no new collider or route is created.
// Hard face normals and metric UVs prevent the edge from reading as paper.
export function raisedDeckPlan(a,b,width,offset=.045,depth=.42){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==3||b.length!==3||![...a,...b,width,offset,depth].every(Number.isFinite)||width<=0||depth<=0)throw RangeError('Invalid raised deck');
 const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
 if(len<=0)throw RangeError('Degenerate raised deck');
 const x=-dn/len*width/2,z=-dx/len*width/2;
 const al=[a[0]+x,a[2]+offset,-a[1]+z],ar=[a[0]-x,a[2]+offset,-a[1]-z],bl=[b[0]+x,b[2]+offset,-b[1]+z],br=[b[0]-x,b[2]+offset,-b[1]-z];
 const down=p=>[p[0],p[1]-depth,p[2]],A=down(al),B=down(ar),C=down(bl),D=down(br);
 const positions=[],uv=[],indices=[];
 const face=(p,u,v)=>{const i=positions.length/3;positions.push(...p.flat());uv.push(0,0,u/3,0,u/3,v/3,0,v/3);indices.push(i,i+2,i+1,i,i+3,i+2);};
 const slope=Math.hypot(len,b[2]-a[2]);
 face([A,C,bl,al],slope,depth); // left
 face([D,B,ar,br],slope,depth); // right
 face([B,A,al,ar],width,depth); // start cap
 face([C,D,br,bl],width,depth); // end cap
 face([A,B,D,C],width,slope); // underside
 return {positions,uv,indices};
}

// Original irregular dressed-stone masonry. The 6 m repeat uses unequal
// courses and staggered blocks, recessed mortar, broken edges, stone grain
// and damp/moss patches. The independent height map preserves surface relief
// even when the albedo is dark. No added draw calls or collision geometry.
export function retainingWallTexture(){
 const size=512,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length),tau=2*Math.PI;
 const wrap=v=>v-Math.floor(v),clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
 const hash=(x,y)=>{let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
 const course=[0,.112,.247,.351,.488,.615,.728,.874,1];
 // Every row closes exactly at one repeat; unequal spans avoid a paving grid.
 const rows=course.slice(0,-1).map((_,r)=>{
  const count=6+r%3,weights=Array.from({length:count},(_,c)=>.65+hash(c,r)*.85),sum=weights.reduce((a,b)=>a+b,0);
  let t=0;return {edges:[0,...weights.map(w=>t+=w/sum)],shift:wrap(.083+r*.381966),seeds:weights.map((_,c)=>hash(c,r))};
 });
 // A coarse interval table starts the original exact edge search. The
 // lower-bin sample cannot be above the texel; finish with the same
 // inclusive edge comparisons (including the irregular last course).
 const bins=256,edgeLookup=edges=>{const out=new Uint8Array(bins);let i=0;
  for(let b=0;b<bins;b++){while(i<edges.length-2&&b/bins>=edges[i+1])i++;out[b]=i;}return out;};
 const courseLookup=edgeLookup(course),blockLookup=rows.map(r=>edgeLookup(r.edges));
 // One Float64 period per authored integer-frequency wave, sampled at
 // the original half-texel centres. No texture buffer is shared.
 const phase=(a,b)=>Float64Array.from({length:size},(_,k)=>Math.sin(tau*((k+(a+b)/2)/size)));
 const w32=phase(3,2),w7n3=phase(7,-3),w25=phase(2,5),w11n7=phase(11,-7),
  w129=phase(12,9),w27n17=phase(27,-17),w23=phase(2,3),w5n4=phase(5,-4),w1311=phase(13,11);
 // Periodic lattice noise gives the stone face continuous multiscale mineral
 // variation, rather than independent pixel speckles or painted smooth tiles.
 // Each lattice value and axis interpolation weight is invariant within this
 // texture. Float64 preserves the original hash/interpolation arithmetic.
 function noiseField(k,salt){
  const lattice=new Float64Array(k*k),lower=new Uint16Array(size),upper=new Uint16Array(size),mix=new Float64Array(size);
  for(let j=0;j<k;j++)for(let i=0;i<k;i++)lattice[j*k+i]=hash(i+salt,j+salt*3);
  for(let i=0;i<size;i++){const p=(i+.5)/size*k;lower[i]=Math.floor(p);upper[i]=(lower[i]+1)%k;mix[i]=smooth(p-lower[i]);}
  // Cache horizontal interpolation of only the two active lattice rows.
  // Float64 retains the exact multiply/add order and uses 8 KiB per field
  // instead of allocating a full expanded noise map during hub startup.
  let previousLower=-1,previousUpper=-1,blend=0,p=new Float64Array(size),q=new Float64Array(size);
  const fill=(row,dest)=>{const offset=row*k;for(let x=0;x<size;x++){
   const a=mix[x];dest[x]=lattice[offset+lower[x]]*(1-a)+lattice[offset+upper[x]]*a;
  }};
  return {
   prepare(y){
    const lo=lower[y],hi=upper[y];blend=mix[y];
    if(lo!==previousLower){
     if(lo===previousUpper){const swap=p;p=q;q=swap;previousUpper=-1;}
     else fill(lo,p);
     previousLower=lo;
    }
    if(hi!==previousUpper){fill(hi,q);previousUpper=hi;}
   },
   at:x=>p[x]*(1-blend)+q[x]*blend,
  };
 }
 const chipField=noiseField(96,13),strataField=noiseField(14,31),grainField=noiseField(64,71),microField=noiseField(192,43);
 for(let y=0;y<size;y++){
  chipField.prepare(y);strataField.prepare(y);grainField.prepare(y);microField.prepare(y);
  for(let x=0;x<size;x++){
   const u=(x+.5)/size,v=(y+.5)/size;
   const py=wrap(v+.006*w32[(3*x+2*y)&(size-1)]+.003*w7n3[(7*x-3*y)&(size-1)]);
   let r=courseLookup[Math.min(bins-1,Math.floor(py*bins))];while(r<7&&py>=course[r+1])r++;
   const {edges,shift,seeds}=rows[r],px=wrap(u+shift+.006*w25[(2*x+5*y)&(size-1)]+.003*w11n7[(11*x-7*y)&(size-1)]);
   let c=blockLookup[r][Math.min(bins-1,Math.floor(px*bins))];while(c<edges.length-2&&px>=edges[c+1])c++;
   const d=Math.min(py-course[r],course[r+1]-py,px-edges[c],edges[c+1]-px);
   const chips=chipField.at(x),face=smooth((d-.0025-.004*chips)/.007),rim=smooth(d/.014),seed=seeds[c];
   const strata=strataField.at(x)-.5,stoneGrain=grainField.at(x)-.5,micro=microField.at(x)-.5;
   const grain=(hash(x,y)-.5)*7+strata*28+stoneGrain*22+micro*13,vein=w129[(12*x+9*y)&(size-1)]*3+w27n17[(27*x-17*y)&(size-1)]*2;
   const cloud=.5+.24*w23[(2*x+3*y)&(size-1)]+.16*w5n4[(5*x-4*y)&(size-1)]+.10*w1311[(13*x+11*y)&(size-1)];
   const damp=smooth((cloud-.40)*2.0),moss=smooth((cloud-.66)*4)*(.24+.76*(1-rim));
   const stone=113+seed*47+grain+vein-17*damp-8*(1-rim);
   const mortar=66+grain*.55-9*damp,base=mortar+(stone-mortar)*face;
   const pit=smooth((.27-chips)*5)*24;
   const height=Math.round(clamp(28+face*(153+seed*28+strata*18+stoneGrain*28+micro*14-pit+vein*.6)-moss*7,0,255));
   const i=(y*size+x)*4;
   albedo[i]=Math.round(clamp(base*(1.07-.26*moss),0,255));albedo[i+1]=Math.round(clamp(base*(1.01+.14*moss),0,255));albedo[i+2]=Math.round(clamp(base*(.92-.18*moss),0,255));albedo[i+3]=255;
   relief[i]=relief[i+1]=relief[i+2]=height;relief[i+3]=255;
  }
 }
 return {size,albedo,relief};
}

// Original weathered rock strata, applied only to the existing decorative
// cliff mass. Radius never grows beyond the original unit sphere envelope.
// Analytic surface normals (central differences in direction space) stay
// continuous across duplicated UV vertices and preserve the PBR texture path.
export function sculptCliffGeometry(g,variant=0){
 const p=g.attributes.position,n=g.attributes.normal;
 if(!p||!n||p.count!==n.count||!Number.isInteger(variant)||variant<0||variant>2)throw RangeError('Invalid cliff geometry');
 const phase=variant*2.173;
 const clamp01=v=>Math.max(0,Math.min(1,v));
 const smooth=v=>{v=clamp01(v);return v*v*(3-2*v);};
 const ridge=(x,y,z)=>.5+.5*Math.sin(18*(y+.13*x-.09*z)+.65*Math.sin(4*x+5*z+phase)+phase);
 const radius=(x,y,z)=>{
  const len=Math.hypot(x,y,z);x/=len;y/=len;z/=len;
  const mass=.5+.5*Math.sin(3.8*x+2.7*y-2.1*z+phase)*Math.cos(3.2*z-1.7*y+phase);
  const fracture=.5+.5*Math.sin(9*x-3*y+7*z+phase)*Math.cos(6*x+5*y-4*z);
  const carved=.79+.105*mass+.055*fracture+.05*ridge(x,y,z)**2;
  const foundation=smooth((-y-.52)/.40);
  return carved+(1-carved)*foundation;
 };
 const color=new Float32Array(p.count*3),eps=.0005;
 for(let i=0;i<p.count;i++){
  let x=p.getX(i),y=p.getY(i),z=p.getZ(i);const l=Math.hypot(x,y,z);if(!(l>0&&Number.isFinite(l)))throw RangeError('Invalid cliff vertex');x/=l;y/=l;z/=l;
  const r=radius(x,y,z),dx=(radius(x+eps,y,z)-radius(x-eps,y,z))/(2*eps),dy=(radius(x,y+eps,z)-radius(x,y-eps,z))/(2*eps),dz=(radius(x,y,z+eps)-radius(x,y,z-eps))/(2*eps);
  const dot=dx*x+dy*y+dz*z,nx=x-(dx-dot*x)/r,ny=y-(dy-dot*y)/r,nz=z-(dz-dot*z)/r,nl=Math.hypot(nx,ny,nz);
  p.setXYZ(i,x*r,y*r,z*r);n.setXYZ(i,nx/nl,ny/nl,nz/nl);
  const band=ridge(x,y,z),mineral=.5+.5*Math.sin(6*x+4*y-5*z+phase),moss=smooth((-y-.10)/.65)*smooth((mineral-.38)*2.2);
  const shade=.76+.17*band+.07*mineral;
  color.set([shade*(1-.15*moss),shade*(.97+.03*moss),shade*(.91-.13*moss)],i*3);
 }
 p.needsUpdate=n.needsUpdate=true;
 // Use the geometry's own attribute class so the helper works with the
 // existing Three version and does not add a new import/export dependency.
 g.setAttribute('color',new p.constructor(color,3));g.computeBoundingBox();g.computeBoundingSphere();g.boundingSphere.center.set(0,0,0);g.boundingSphere.radius=1.000001;
 return g;
}

// Decorative relief on the existing terrain grid. Canonical circulation,
// structures, banks and camera approaches retain the original surface.
// This does not define traversable terrain or modify saved player positions.
export function createBurrowTerrainField(canon,courts,waterAt){
 const routes=canon.routes.map(r=>{
  const a=canon.nodes[r.a],b=canon.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1];
  const reach=46+r.width/2+1e-7;
  return {a,dx,dn,len2:dx*dx+dn*dn,width:r.width,minX:Math.min(a[0],b[0])-reach,maxX:Math.max(a[0],b[0])+reach,minN:Math.min(a[1],b[1])-reach,maxN:Math.max(a[1],b[1])+reach};
 });
 // Index the existing conservative route rectangles once. Keep source order
 // and the original per-route bounds/projection checks in every cell.
 // Non-surveyed or unusually large input falls back to the exhaustive list.
 const cellSize=48,cell=v=>Math.floor(v/cellSize),columns=new Map(),empty=[];
 const indexed=routes.every(r=>[r.minX,r.maxX,r.minN,r.maxN].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000));
 if(indexed)for(const r of routes){
  for(let ix=cell(r.minX);ix<=cell(r.maxX);ix++){
   let col=columns.get(ix);if(!col){col=new Map();columns.set(ix,col);}
   for(let iz=cell(r.minN);iz<=cell(r.maxN);iz++){
    let entries=col.get(iz);if(!entries){entries=[];col.set(iz,entries);}
    entries.push(r);
   }
  }
 }
 // Landmark footprints are construction-time snapshots, just like the
 // route rectangles above. Their influence on relief is capped at 46m.
 // Index only those immutable snapshots; caller-supplied court objects
 // retain their live dimensions and original position in the search.
 const landmarks=canon.landmarks.map(l=>({x:l.at[0],n:l.at[1],w:l.size[0],d:l.size[1]})),liveCourts=[...courts];
 const landmarkBounds=landmarks.map(b=>({b,minX:b.x-b.w/2-46-1e-7,maxX:b.x+b.w/2+46+1e-7,minN:b.n-b.d/2-46-1e-7,maxN:b.n+b.d/2+46+1e-7}));
 const indexedLandmarks=landmarkBounds.every(r=>r.b.w>=0&&r.b.d>=0&&
  [r.b.x,r.b.n,r.b.w,r.b.d,r.minX,r.maxX,r.minN,r.maxN].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000));
 const landmarkColumns=new Map();
 if(indexedLandmarks)for(const r of landmarkBounds){
  for(let ix=cell(r.minX);ix<=cell(r.maxX);ix++){
   let col=landmarkColumns.get(ix);if(!col){col=new Map();landmarkColumns.set(ix,col);}
   for(let iz=cell(r.minN);iz<=cell(r.maxN);iz++){
    let entries=col.get(iz);if(!entries){entries=[];col.set(iz,entries);}
    entries.push(r.b);
   }
  }
 }
 const clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
 return (x,n)=>{
  const river=waterAt(x,n),bank=smooth((river.d-2.1)/3),base=(river.h-.65)*(1-bank)+(-.26+.16*Math.sin(x*.05)*Math.cos(n*.055))*bank;
  let clearance=river.d-8;
  // Relief is exactly zero at clearance <=22 and saturated at >=46.
  // Reject only routes whose entire expanded bounding box misses the point;
  // the precise projection stays unchanged for all potentially relevant routes.
  const candidates=indexed&&Number.isFinite(x)&&Number.isFinite(n)?columns.get(cell(x))?.get(cell(n))??empty:routes;
  for(const r of candidates){
   if(clearance<=22)break;
   if(x<r.minX||x>r.maxX||n<r.minN||n>r.maxN)continue;
   const t=clamp(((x-r.a[0])*r.dx+(n-r.a[1])*r.dn)/(r.len2||1));
   clearance=Math.min(clearance,Math.hypot(x-r.a[0]-r.dx*t,n-r.a[1]-r.dn*t)-r.width/2);
  }
  const localLandmarks=indexedLandmarks&&Number.isFinite(x)&&Number.isFinite(n)?landmarkColumns.get(cell(x))?.get(cell(n))??empty:landmarks;
  for(let i=0;i<localLandmarks.length+liveCourts.length;i++){
   if(clearance<=22)break;
   const b=i<localLandmarks.length?localLandmarks[i]:liveCourts[i-localLandmarks.length];
   const dx=Math.max(0,Math.abs(x-b.x)-b.w/2),dn=Math.max(0,Math.abs(n-b.n)-b.d/2);
   if(dx>46||dn>46)continue;
   clearance=Math.min(clearance,Math.hypot(dx,dn));
  }
  // The 22m untouched buffer exceeds the maximum 17m orbit and the
  // 4.3m grid-cell diagonal, so raised scenery cannot cut through public decks.
  const envelope=smooth((clearance-22)/24);
  // Protected public surfaces have exactly zero relief. Avoid four
  // trigonometric evaluations there; preserve the original sum and
  // nonfinite behavior for unusual input.
  let height=base;
  if(envelope!==0||!Number.isFinite(x)||!Number.isFinite(n)){
   const broad=.5+.5*Math.sin(.029*x+.018*n+.7)*Math.cos(.022*n-.014*x);
   const detail=.5+.5*Math.sin(.11*x+.036*n)*Math.cos(.083*n-.029*x);
   height=base+envelope*(4.2*broad*broad+.8*detail);
  }else height=base+0;
  const damp=1-smooth((river.d-3)/24),soil=.5+.5*Math.sin(.043*x-.071*n+1.6*Math.sin(.022*n));
  return {height,damp,soil,relief:envelope};
 };
}

// Sample the actual PlaneGeometry triangles, not a continuous approximation
// of the field. Row zero is north; the diagonal joins SW and NE vertices.
// Trees stay grounded even where the underlying grid is coarse.
export function burrowTerrainHeightSampler(g){
 const p=g.attributes.position,{width, height, widthSegments, heightSegments}=g.parameters;
 const cols=widthSegments,rows=heightSegments,stride=cols+1;
 if(!(width>0&&height>0&&cols>0&&rows>0&&p.count===stride*(rows+1)))throw RangeError('Invalid Burrow terrain grid');
 return (x,n)=>{
  if(!Number.isFinite(x)||!Number.isFinite(n)||Math.abs(x)>width/2||Math.abs(n)>height/2)return null;
  const u=(x+width/2)*cols/width,v=(height/2-n)*rows/height;
  const i=Math.min(cols-1,Math.floor(u)),j=Math.min(rows-1,Math.floor(v)),fx=u-i,fy=v-j,k=j*stride+i;
  const a=p.getY(k),b=p.getY(k+stride),c=p.getY(k+stride+1),d=p.getY(k+1);
  return fx+fy<=1?a*(1-fx-fy)+d*fx+b*fy:c*(fx+fy-1)+b*(1-fx)+d*(1-fy);
 };
}

// Flat road ribbon with optional collision-capsule ends. World-space paving
// coordinates keep adjacent road and plaza textures aligned. Bridges and
// water-adjacent endpoints retain their exact rectangular deck geometry.
export function levelRoadRibbon(a,b,width,offset=.045,capA=false,capB=false){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==3||b.length!==3||![...a,...b,width,offset].every(Number.isFinite)||width<=0||a[2]!==b[2])throw RangeError('Invalid level road');
 const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
 if(!(len>0))throw RangeError('Invalid road length');
 const tx=dx/len,tn=dn/len,r=width/2,px=-tn,pn=tx;
 const positions=[],uv=[],indices=[];
 const vertex=(x,n)=>{positions.push(x,a[2]+offset,-n);uv.push(x/4,n/4);return positions.length/3-1;};
 vertex(a[0]+px*r,a[1]+pn*r);vertex(a[0]-px*r,a[1]-pn*r);
 vertex(b[0]+px*r,b[1]+pn*r);vertex(b[0]-px*r,b[1]-pn*r);
 indices.push(0,1,2,1,3,2);
 // Reuse the edge vertices; each cap is an inscribed semicircle, never
 // beyond the measured route capsule. Eight segments at each end.
 function cap(center,first,last,sign){
  const c=vertex(center[0],center[1]);let prev=first;
  for(let k=1;k<=8;k++){
   const t=k*Math.PI/8,side=Math.cos(t),along=Math.sin(t)*sign;
   const i=k===8?last:vertex(center[0]+r*(px*side+tx*along),center[1]+r*(pn*side+tn*along));
   if(sign<0)indices.push(c,prev,i);else indices.push(c,i,prev);
   prev=i;
  }
 }
 if(capA)cap(a,0,1,-1);if(capB)cap(b,2,3,1);
 return {positions,uv,indices};
}

// Do not round an elevated deck, stair, or a registered water crossing.
// The dry-bank clearance uses the full visual radius, not the actor margin.
export function levelRoadCaps(a,b,width,crossings,waterAt){
 if(a[2]!==0||b[2]!==0)return null;
 const dx=b[0]-a[0],dn=b[1]-a[1],len2=dx*dx+dn*dn;
 if(!(len2>0))return null;
 const crossing=crossings.some(({at:[x,n,h]})=>{
  const t=((x-a[0])*dx+(n-a[1])*dn)/len2;
  return h===0&&t>=0&&t<=1&&Math.hypot(x-a[0]-t*dx,n-a[1]-t*dn)<.01;
 });
 if(crossing)return null;
 return [a,b].map(([x,n])=>waterAt(x,n).d>3+width/2+.2);
}

// Shared rendered footprints for 3D and district cartography, not collision or access rules.
export function buildingShellPlan(l){
 const [x,n]=l.at,[w,d]=l.size;
 const fit={
  'BRW-07':[-5,-2.5,32,23], // workshop: clear the diagonal to the Waterhouse
  'BRW-10':[-4,10.5,42,15], // storehouse north of the through trading lane
  'BRW-11':[2,-3,24,16], // Care House behind its public approach
 }[l.id];
 return fit?{x:x+fit[0],n:n+fit[1],width:fit[2],depth:fit[3]}:{x,n,width:w*.82,depth:d*.79};
}
export function hearthShellPlan(l){
 const [x,n,h]=l.at,[w]=l.size;
 return Array.from({length:5},(_,i)=>({x:x-w/2+13+i*25,n:n+15,h,width:20,depth:13}));
}
export function gardenTerracePlan(x,n){
 if(![x,n].every(Number.isFinite))throw RangeError('Invalid garden origin');
 return Array.from({length:3},(_,levelIndex)=>[-1,1].map(side=>({
  x:x+side*39,n:n-21+levelIndex*21,level:6+levelIndex*6,width:70,depth:17,levelIndex,side
 }))).flat();
}


// Original leaded cottage glazing. A single bounded texture pair replaces
// the featureless dark window boxes: six panes, bevelled oak frame, thin
// lead bars and softly mottled reflected light. The separate emissive mask
// leaves the frame and lead completely unlit. No additional mesh, collider,
// light source, material draw, external art or per-frame texture update.
export function cottageWindowTexture(){
 const size=128,albedo=new Uint8Array(size*size*4),emission=new Uint8Array(albedo.length);
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const hash=(x,y)=>{let h=Math.imul(x+31,374761393)^Math.imul(y+17,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;};
 const axis=Float64Array.from({length:size},(_,i)=>(i+.5)/size);
 const woodRows=axis.map(v=>2*Math.sin(13*v));
 const panes=Array.from({length:3},(_,row)=>[0,1].map(col=>(hash(col+9,row+13)-.5)*19));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=axis[x],v=axis[y];
  const edge=Math.min(u,1-u,v,1-v),bar=Math.min(Math.abs(u-.5),Math.abs(v-.35),Math.abs(v-.65));
  const frame=edge<.095||v<.125,lead=!frame&&bar<.019;
  const grain=(hash(x,y)-.5)*6;
  let red,green,blue,glow=0;
  if(frame){
   const bevel=edge<.022?-.22:edge<.046?.18:edge>.073?-.14:0;
   const wood=Math.sin(95*u+woodRows[y])*4+Math.sin(37*u+7*v)*3;
   const k=1+bevel;red=(99+wood+grain)*k;green=(66+wood*.7+grain)*k;blue=(37+wood*.45+grain)*k;
  }else if(lead){
   const highlight=bar<.007?9:0;red=49+highlight+grain;green=47+highlight+grain;blue=39+highlight+grain;
  }else{
   const col=u<.5?0:1,row=v<.35?0:v<.65?1:2;
   const variation=panes[row][col];
   const cloud=9*Math.sin(u*13+v*17)+6*Math.cos(u*21-v*8)+grain;
   const reflection=Math.max(0,1-Math.abs(u-.22-.36*v)/.095)*15;
   const inset=Math.min(1,Math.min(edge-.095,bar-.019)/.022);
   const k=.72+.28*Math.max(0,inset);
   red=(92+variation+cloud+reflection+19*(1-v))*k;green=(100+variation+cloud+reflection)*k;blue=(82+variation+cloud*.8+reflection)*k;
   glow=clamp((76+variation+cloud+38*(1-v))*k);
  }
  // Direct writes preserve the authored channels without temporary pixel arrays.
  const i=(y*size+x)*4;albedo[i]=clamp(red);albedo[i+1]=clamp(green);albedo[i+2]=clamp(blue);albedo[i+3]=255;
  emission[i]=emission[i+1]=emission[i+2]=glow;emission[i+3]=255;
 }
 return {size,albedo,emission};
}


// Sawn oak, not tree bark: directional grain, sparse knots, fine split
// lines and subtle weathering. Periodic fields make the 3m material repeat
// seamless. Existing UVs, mesh topology and collision are untouched.
export function burrowJoineryTexture(){
 const size=256,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length),tau=2*Math.PI;
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const wrap=v=>v-Math.floor(v+.5);
 const knots=[[.23,.31,.066,.13],[.71,.78,.052,.11],[.92,.14,.039,.09]];
 const axis=Float64Array.from({length:size},(_,i)=>(i+.5)/size);
 // The periodic knot axes do not depend on the other texel coordinate.
 // Retain the exact per-pixel sum, weight and grain arithmetic.
 const fields=knots.map(([cx,cy,rx,ry])=>({dx:axis.map(u=>wrap(u-cx)/rx),dy2:axis.map(v=>{const dy=wrap(v-cy)/ry;return dy*dy;})}));
 const rows=axis.map(v=>Math.sin(tau*3*v)*.12),stripeRows=axis.map(v=>.22*Math.sin(tau*v));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=axis[x],v=axis[y];
  let bend=.010*Math.sin(tau*(2*v+u))+.006*Math.sin(tau*(5*v-2*u)),knot=0;
  for(const field of fields){
   const dx=field.dx[x],r2=dx*dx+field.dy2[y];
   if(r2<9){const w=Math.exp(-r2*1.25);bend+=.026*dx*w;knot+=w*(.64+.36*Math.cos(9*Math.sqrt(r2)));}
  }
  const phase=u+bend,grain=Math.sin(tau*29*phase),fine=Math.sin(tau*(71*phase+rows[y]));
  const stripe=Math.sin(tau*(7*u+stripeRows[y]));
  const split=Math.max(0,grain-.87)*Math.max(0,Math.sin(tau*(3*v+2*u)))*30;
  const weather=5*Math.sin(tau*(2*u+3*v))+4*Math.cos(tau*(5*u-v));
  const value=163+9*grain+4*fine+8*stripe+weather-36*knot-split;
  const height=151+8*grain+5*fine-37*knot-split;
  const i=(y*size+x)*4;
  albedo[i]=clamp(value);albedo[i+1]=clamp(value*.70+7);albedo[i+2]=clamp(value*.45+10);albedo[i+3]=255;
  relief[i]=relief[i+1]=relief[i+2]=clamp(height);relief[i+3]=255;
 }
 return {size,albedo,relief};
}

// Limewashed cottage walls: low-contrast mineral clouds and small trowel
// pores, instead of the shared aerial rock material. All coarse fields
// interpolate on periodic lattices, so the existing repeating UVs remain
// seamless. A small, shared colour/relief pair has no per-frame work.
export function burrowLimePlasterTexture(){
 const size=128,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length);
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const hash=(x,y,seed)=>{
  let h=Math.imul(x+19,374761393)^Math.imul(y+37,668265263)^Math.imul(seed,1274126177);
  h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;
 };
 const field=(cols,rows,seed)=>{
  const grid=Float64Array.from({length:cols*rows},(_,i)=>hash(i%cols,Math.floor(i/cols),seed));
  const axis=(count,i)=>{
   const p=(i+.5)*count/size,k=Math.floor(p),f=p-k;
   return [k,(k+1)%count,f*f*(3-2*f)];
  };
  const xs=Array.from({length:size},(_,i)=>axis(cols,i)),ys=Array.from({length:size},(_,i)=>axis(rows,i));
  // Two active horizontal rows are sufficient for exact bilinear sampling.
  // Reuse the previous upper row as the next lower row, retaining the
  // original Float64 interpolation order, including the periodic seam.
  let lower=-1,upper=-1,v=0,p=new Float64Array(size),q=new Float64Array(size);
  const fill=(row,dest)=>{
   const offset=row*cols;
   for(let x=0;x<size;x++){
    const [a,b,u]=xs[x];
    dest[x]=grid[offset+a]+(grid[offset+b]-grid[offset+a])*u;
   }
  };
  return {
   prepare(y){
    const [c,d,mix]=ys[y];v=mix;
    if(c!==lower){
     if(c===upper){const swap=p;p=q;q=swap;upper=-1;}
     else fill(c,p);
     lower=c;
    }
    if(d!==upper){fill(d,q);upper=d;}
   },
   at:x=>p[x]+(q[x]-p[x])*v,
  };
 };
 const clouds=field(4,4,31),trowel=field(8,16,73),grit=field(32,32,91);
 for(let y=0;y<size;y++){
  clouds.prepare(y);trowel.prepare(y);grit.prepare(y);
  for(let x=0;x<size;x++){
   const cloud=clouds.at(x),sweep=trowel.at(x),grain=grit.at(x),dust=hash(x,y,107);
   const stain=Math.max(0,.42-cloud)*24,pores=Math.max(0,.20-grain)*45;
   const value=220+(cloud-.5)*24+(sweep-.5)*9+(dust-.5)*5-stain-pores*.42;
   const height=154+(sweep-.5)*24+(grain-.5)*17+(dust-.5)*4-pores;
   const i=(y*size+x)*4;
   albedo[i]=clamp(value);albedo[i+1]=clamp(value*.966-3);albedo[i+2]=clamp(value*.88-5);albedo[i+3]=255;
   relief[i]=relief[i+1]=relief[i+2]=clamp(height);relief[i+3]=255;
  }
 }
 return {size,albedo,relief};
}
