import * as T from './vendor/build/three.module.js';
import {MadgerHero} from './madger-hero.mjs';

// Surface cues are local to each moving solid so that boards, lashings and
// end grain stay attached even when a recovered voyage rewinds the clock.
// Sharing one material per kind keeps the existing single draw per object.
function finishRiverTimber(material,kind){
 const grain=kind==='driftwood'?`
  vec3 timberPos=vTimber;
  float ring=length(timberPos.yz-vec2(.035,-.02));
  float phase=atan(timberPos.y,timberPos.z);
  float seam=sin(phase*14.0+sin(timberPos.x*7.0+phase*2.0)*.85);
  float bark=sin(phase*35.0+sin(timberPos.x*9.0)*.55);
  vec3 surface=vec3(.19,.071,.026)*(.90+.15*bark-.44*smoothstep(.45,.98,seam));
  float endRing=sin(ring*96.0+sin(timberPos.y*27.0));
  vec3 cut=vec3(.65,.355,.135)*(.84+.16*endRing);
  surface=mix(surface,cut,step(.6998,abs(timberPos.x))*(1.0-smoothstep(.272,.311,ring)));
  diffuseColor.rgb=surface*mix(.53,1.0,smoothstep(-.17,-.13,timberPos.y));
 `:`
  vec3 timberPos=abs(vTimber);
  vec2 uv=abs(vTimberNormal.y)>.5?vTimber.xz:abs(vTimberNormal.z)>.5?vTimber.xy:vTimber.zy;
  float seam=1.0-smoothstep(.013,.039,abs(fract((uv.y+.5)*4.0+.5)-.5));
  float grain=sin(uv.y*84.0+sin(uv.x*12.0+uv.y*7.0)*.8);
  vec3 plank=vec3(.92,.48,.075)*(.88+.10*grain-.5*seam);
  float frame=smoothstep(.385,.405,max(abs(uv.x),abs(uv.y)));
  vec3 surface=mix(plank,vec3(.29,.102,.032),frame);
  float strap=1.0-smoothstep(.035,.045,abs(abs(uv.x)-.267));
  float stitch=1.0-smoothstep(.020,.029,abs(abs(uv.x)-.267));
  surface=mix(surface,vec3(.025,.125,.13),strap);
  surface=mix(surface,vec3(.97,.81,.38),stitch);
  diffuseColor.rgb=surface;
 `;
 material.onBeforeCompile=shader=>{
  const varyings='varying vec3 vTimber; varying vec3 vTimberNormal;\n';
  shader.vertexShader=varyings+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTimber=position;vTimberNormal=normal;');
  shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+grain);
 };
 material.customProgramCacheKey=()=> 'madger-river-timber-v1-'+kind;
 return material;
}

// Original low-poly floodplain vegetation. These meshes replace the cone and
// single spherical crown within the same local bounds and triangle budgets.
// They share the existing per-strip instance batches; no extra draws or RNG.
export function riverReedGeometry(){
 const p=[],c=[],idx=[];
 for(let i=0;i<3;i++){
  const angle=i*2*Math.PI/3,dx=Math.cos(angle),dz=Math.sin(angle),sx=-dz,sz=dx;
  const tip=.5-i*.09,base=p.length/3;
  for(const [r,y,w,shade] of [[.015,-.5,-.022,.64],[.015,-.5,.022,.64],[.063,.04,-.032,.91],[.063,.04,.032,.96],[.137,tip,0,1.17]]){
   p.push(dx*r+sx*w,y,dz*r+sz*w);c.push(shade*.97,shade,shade*.91);
  }
  idx.push(base,base+1,base+2,base+1,base+3,base+2,base+2,base+3,base+4);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.setIndex(idx);g.computeVertexNormals();g.computeBoundingSphere();return g;
}
export function riverCanopyGeometry(){
 // Four overlapping lobes: a central crown and three uneven outer clusters.
 // A detail-zero icosahedron has twenty faces, so this is the same eighty
 // triangles as the previous detail-one crown. Vertex colours add depth.
 const p=[],n=[],c=[];
 const lobes=[[0,.29,0,.62,.65,.62],[-.32,-.14,.08,.61,.58,.62],[.30,-.12,.20,.63,.56,.60],[.06,-.19,-.34,.61,.57,.61]];
 const source=new T.IcosahedronGeometry(1,0),pos=source.attributes.position,norm=source.attributes.normal;
 try{
  for(const [ox,oy,oz,sx,sy,sz] of lobes){
   for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),height=oy+y*sy;
    p.push(ox+x*sx,height,oz+z*sz);
    const nx=norm.getX(i)/sx,ny=norm.getY(i)/sy,nz=norm.getZ(i)/sz,l=Math.hypot(nx,ny,nz);
    n.push(nx/l,ny/l,nz/l);
    const shade=.70+.33*(height+1)/2+.09*Math.sin(x*7.3+z*4.1+ox*8);
    c.push(shade*.94,shade,shade*.88);
   }
  }
 }finally{source.dispose();}
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('normal',new T.Float32BufferAttribute(n,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.computeBoundingSphere();return g;
}

// All dimensions below are game staging. The physics adapter is the sole
// authority for collision geometry, moving hazards and the earned berth.
export class RiverScene {
 constructor(scene, physics, seed, {calm=false}={}) {
  this.scene=scene; this.physics=physics; this.W=physics.WAY03_RIVER;
  this.course=physics.riverObstacles(seed); this.seed=seed; this.calm=calm===true;
  this.geometries=new Set();this.materials=new Set();this.dead=false;
  this.strips=[];this.bankBatches=[];this.markerBatches=[];this.hazards=new Map();
  this.root=new T.Group();this.root.name='WAY03_STAGED_RIVER';
  // A constructor that throws never returns an owner to the surface. Register
  // resources before fallible setup and roll back this partial scene locally.
  try{
  scene.add(this.root);this.depthCorner=new T.Vector3();
  const own=g=>{this.geometries.add(g);return g;};
  const mat=(color,roughness=.85,metalness=0)=>{const m=new T.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const mesh=(parent,name,g,m)=>{this.geometries.add(g);const a=new T.Mesh(g,m);a.name=name;parent.add(a);return a;};
  const box=own(new T.BoxGeometry(1,1,1)),pole=own(new T.CylinderGeometry(.065,.09,1,8));
  const wood=mat('#805738'),deck=mat('#b99160'),edge=mat('#352b20'),earth=mat('#756b48'),grass=mat('#6f8548');
  const water=mat('#397d85',.28,.04);this.waterTime={value:0};
  // One reused uniform follows the physical hull: x, z, heading and drive.
  // No accumulating wake history, extra geometry or frame-time integration.
  this.waterHull={value:new T.Vector4(0,0,0,0)};
  // World-aligned waves and edge foam remain stationary when the camera moves.
  // The water mesh itself retains its exact physical channel boundary.
  water.onBeforeCompile=s=>{
   s.uniforms.uRiverTime=this.waterTime;s.uniforms.uRiverHull=this.waterHull;
   s.vertexShader='varying vec2 vRiverXZ; varying float vRiverAcross;\n'+s.vertexShader;
   s.vertexShader=s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvRiverXZ=position.xz; vRiverAcross=uv.x;');
   s.fragmentShader='uniform float uRiverTime; uniform vec4 uRiverHull; varying vec2 vRiverXZ; varying float vRiverAcross;\n'+s.fragmentShader;
   s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 q=vRiverXZ;
    float wave=sin(q.y*2.8+q.x*.85+sin(q.x*.65+q.y*.19)*.8-uRiverTime*2.1);
    float crossWave=sin(q.x*6.4-q.y*1.3-uRiverTime*.9);
    float broad=sin(q.y*.42+q.x*.7-uRiverTime*.6);
    float edgeDist=min(vRiverAcross,1.0-vRiverAcross);
    float foam=(1.0-smoothstep(.012,.065,edgeDist))*(.30+.35*wave+.25*crossWave);
    float crest=smoothstep(.60,1.0,wave)*(.65+.35*crossWave);
    diffuseColor.rgb*=.88+.13*broad+.11*wave;
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.57,.76,.70),clamp(foam+crest*.045,0.0,.65));
    // Hull-relative waterlines with break-up from the world-space waves.
    // Bow travels along (sin(heading), -cos(heading)) in the xz plane.
    vec2 delta=q-uRiverHull.xy;
    if(dot(delta,delta)<49.0){
     vec2 forwardHull=vec2(sin(uRiverHull.z),-cos(uRiverHull.z));
     float aft=-dot(delta,forwardHull);
     float beam=abs(dot(delta,vec2(-forwardHull.y,forwardHull.x)));
     float contact=1.0-smoothstep(.55,1.0,length(vec2(beam*1.38,aft*.85)));
     diffuseColor.rgb*=1.0-contact*.48;
     float drive=uRiverHull.w;
     float falloff=1.0-smoothstep(.30,1.35+drive*5.35,aft);
     float line=.44+.23*max(aft,0.0)+.048*wave;
     float wakeLine=1.0-smoothstep(.022,.115+max(aft,0.0)*.04,abs(beam-line));
     float churn=(1.0-smoothstep(.12,.46,beam))*smoothstep(.56,.85,aft);
     float spray=smoothstep(-.55,.06,aft)*falloff*drive*(wakeLine*.80+churn*.45);
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.79,.95,.88),spray*(.70+.17*wave+.13*crossWave));
    }
   `);
  };
  water.customProgramCacheKey=()=> 'madger-way03-water-v3';
  const makeStrip=(name,material,edges,start=0,end=this.W.length)=>{
   const p=[],uv=[],idx=[];
   for(let d=start;d<=end;d++){
    const c=physics.riverChannel(d),e=edges(c,d);
    for(let j=0;j<e.length;j++){const [x,y]=e[j];p.push(x,y,-d);uv.push(material===water?j:x*.18,d*.18);}
    if(d>start){const a=2*(d-start)-2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}
   }
   const g=own(new T.BufferGeometry());g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
   this.strips.push({geometry:g,start,end});
   return mesh(this.root,name,g,material);
  };
  this.channel=makeStrip('WATER_ACTUAL_CHANNEL',water,c=>[[c.centre-c.halfWidth,0],[c.centre+c.halfWidth,0]]);
  // Cosmetic downstream continuation behind spawn, never navigable.
  const downstream=physics.riverChannel(0);
  this.spawnWater=makeStrip('WATER_BEHIND_SPAWN',water,()=>[[downstream.centre-downstream.halfWidth,0],[downstream.centre+downstream.halfWidth,0]],-18,0);
  for(const side of [-1,1]){
   const border=(c,n,y)=>[c.centre+side*(c.halfWidth+n),y];
   const pair=(a,b)=>side===1?[a,b]:[b,a];
   makeStrip('RIVER_BANK_SLOPE_'+side,earth,c=>pair(border(c,0,-.04),border(c,1.6,.85)));
   makeStrip('RIVER_BANK_MEADOW_'+side,grass,c=>pair(border(c,1.6,.85),border(c,17,.85)));
   makeStrip('SPAWN_BANK_SLOPE_'+side,earth,()=>pair(border(downstream,0,-.04),border(downstream,1.6,.85)),-18,0);
   makeStrip('SPAWN_BANK_MEADOW_'+side,grass,()=>pair(border(downstream,1.6,.85),border(downstream,17,.85)),-18,0);
  }
  // Staged floodplain vegetation, not mapped geography. Separate spatial
  // batches give Three.js conservative frustum bounds without per-plant draws.
  // Keep every plant outside the navigable channel and marked wharf.
  const reeds=own(riverReedGeometry()),trunk=own(new T.CylinderGeometry(.10,.16,1,6));
  const canopy=own(riverCanopyGeometry());
  const reedMat=mat('#8c9c51'),bark=mat('#594632'),leaf=mat('#536e39');
  reedMat.vertexColors=true;reedMat.side=T.DoubleSide;leaf.vertexColors=true;
  let random=(seed^0x5ca1ab1e)>>>0;
  const rand=()=>((random=(Math.imul(random,1664525)+1013904223)>>>0)/4294967296);
  const o=new T.Object3D(),color=new T.Color();
  const makeBatch=(name,g,m,poses)=>{
   if(!poses.length)return;
   const a=new T.InstancedMesh(g,m,poses.length);this.bankBatches.push(a);a.name=name;
   poses.forEach((p,i)=>{
    o.position.set(p.x,p.y,-p.d);o.rotation.set(0,p.r,0);o.scale.set(p.sx,p.sy,p.sz);o.updateMatrix();
    a.setMatrixAt(i,o.matrix);color.setScalar(p.tint);a.setColorAt(i,color);
   });
   a.instanceMatrix.needsUpdate=true;a.instanceColor.needsUpdate=true;a.computeBoundingSphere();
   this.root.add(a);
  };
  for(let start=0;start<this.W.length;start+=48){
   const reedPos=[],trunkPos=[],leafPos=[];
   for(const side of [-1,1]){
    for(let d=start+3;d<Math.min(start+48,this.W.berthStart-8);d+=4){
     const c=physics.riverChannel(d);
     for(let i=0;i<5;i++){
      const dd=d+rand()*1.4,channel=physics.riverChannel(dd),h=.5+rand()*.75;
      reedPos.push({x:channel.centre+side*(channel.halfWidth+1.8+rand()*.9),y:.85+h/2,d:dd,r:rand()*6.28,sx:.7+rand()*.6,sy:h,sz:.7+rand()*.6,tint:.68+rand()*.32});
     }
     if(Math.floor(d/4)%3!==0)continue;
     const x=c.centre+side*(c.halfWidth+5+rand()*6),h=2.4+rand()*2,r=rand()*6.28;
     trunkPos.push({x,y:.85+h/2,d,r,sx:1,sy:h,sz:1,tint:.75+rand()*.25});
     leafPos.push({x,y:.85+h,d,r,sx:1.45+rand()*.8,sy:1.3+rand()*.8,sz:1.4+rand()*.7,tint:.65+rand()*.35});
    }
   }
   makeBatch('RIVER_REEDS_'+start,reeds,reedMat,reedPos);
   makeBatch('RIVER_TRUNKS_'+start,trunk,bark,trunkPos);
   makeBatch('RIVER_CANOPY_'+start,canopy,leaf,leafPos);
  }
  const addBox=(parent,name,m,x,y,z,sx,sy,sz)=>{const a=mesh(parent,name,box,m);a.position.set(x,y,z);a.scale.set(sx,sy,sz);return a;};
  const markerMats=[mat('#b76436'),mat('#e5d49b')];
  // Fixed, readable channel markers remain visible even at minimum detail.
  for(const side of [-1,1]){
   const posts=new T.InstancedMesh(pole,wood,Math.floor(this.W.length/12));this.markerBatches.push(posts);posts.name='CHANNEL_POSTS_'+side;this.root.add(posts);
   const caps=new T.InstancedMesh(box,markerMats[side===-1?0:1],posts.count);this.markerBatches.push(caps);caps.name='CHANNEL_MARKS_'+side;this.root.add(caps);
   const o=new T.Object3D();let i=0;
   for(let d=12;d<this.W.length;d+=12){
    const c=physics.riverChannel(d),x=c.centre+side*c.halfWidth;
    o.position.set(x,.55,-d);o.scale.set(1,1.2,1);o.updateMatrix();posts.setMatrixAt(i,o.matrix);
    o.position.y=1.18;o.scale.set(.22,.22,.22);o.updateMatrix();caps.setMatrixAt(i++,o.matrix);
   }
   posts.count=caps.count=i;posts.instanceMatrix.needsUpdate=caps.instanceMatrix.needsUpdate=true;
  }
  // Mooring target is a water-level marker, not solid geometry in the lane.
  const berthLength=this.W.berthEnd-this.W.berthStart,berthD=(this.W.berthStart+this.W.berthEnd)/2;
  this.berth=new T.Group();this.berth.name='EARNED_BERTH_MARKER';this.root.add(this.berth);this.berth.position.set(this.W.berthX,.065,-berthD);
  const gold=mat('#e7bd67');
  for(const side of [-1,1])addBox(this.berth,'BERTH_EDGE',gold,side*.55,0,0,.065,.035,berthLength);
  for(const side of [-1,1])addBox(this.berth,'BERTH_END',gold,0,0,side*berthLength/2,1.1,.035,.065);
  const bankX=physics.riverChannel(berthD).centre+physics.riverChannel(berthD).halfWidth;
  addBox(this.root,'MILLMERE_STAGED_WHARF',deck,bankX+1.3,.65,-berthD,2.5,.25,berthLength+3);
  for(const d of [this.W.berthStart,this.W.berthEnd])addBox(this.root,'MOORING_PILE',wood,bankX+.08,.45,-d,.3,1.5,.3);
  // Boat footprint is intentionally modest; the physics collision radius is
  // unchanged. Use the existing character rig rather than a substitute model.
  this.vessel=new T.Group();this.vessel.name='MADGER_RIVER_VESSEL';this.root.add(this.vessel);
  const outline=new T.Shape();outline.moveTo(0,1.05);outline.lineTo(.46,.45);outline.lineTo(.46,-.68);outline.lineTo(-.46,-.68);outline.lineTo(-.46,.45);outline.closePath();
  const hullGeometry=own(new T.ExtrudeGeometry(outline,{depth:.28,bevelEnabled:true,bevelSize:.055,bevelThickness:.045,bevelSegments:1,steps:1}));
  hullGeometry.rotateX(-Math.PI/2);
  mesh(this.vessel,'TIMBER_HULL',hullGeometry,wood);
  addBox(this.vessel,'DECK',deck,0,.30,.08,.83,.07,1.34);
  for(const x of [-.42,.42])addBox(this.vessel,'GUNWALE',edge,x,.39,.08,.09,.12,1.42);
  this.pilot=new T.Group();this.pilot.position.set(0,.34,.18);this.pilot.scale.setScalar(.53);this.vessel.add(this.pilot);
  this.hero=new MadgerHero(this.pilot,()=>0,null,()=>.33);
  this.hero.update({board:'overgrown',mode:'paused',route:'main',distance:0,x:0,y:0},0,true);
  this.hero.shadow.visible=false;
  const logGeometry=own(new T.CylinderGeometry(.32,.38,1.4,10));logGeometry.rotateZ(Math.PI/2);
  const cargoMat=finishRiverTimber(mat('#d2aa52'),'cargo');
  const logMat=finishRiverTimber(mat('#805738'),'driftwood');
  for(const item of this.course){
   const a=mesh(this.root,item.kind==='driftwood'?'FLOATING_DRIFTWOOD':'RECOVERABLE_CARGO',item.kind==='driftwood'?logGeometry:box,item.kind==='driftwood'?logMat:cargoMat);
   if(item.kind==='cargo')a.scale.set(.66,.48,.66);
   this.hazards.set(item.id,a);
  }
  // Scenery is authored once. Bake its local matrices so each render does
  // not recompose static TRS for banks, markers, wharf and berth meshes.
  // Keep world-matrix propagation enabled: parent transforms still apply.
  // The vessel/hero and all obstacle meshes remain fully dynamic.
  const dynamic=new Set([this.vessel,...this.hazards.values()]);
  for(const child of this.root.children)if(!dynamic.has(child))child.traverse(object=>{
   object.updateMatrix();object.matrixAutoUpdate=false;
  });
  this.camera=new T.PerspectiveCamera(54,1,.1,160);
  this.update(physics.freshRiver(seed));
  }catch(error){
   // Preserve the initiating construction error even if a disposal listener
   // also throws; dispose still attempts every registered resource.
   try{this.dispose();}catch{}
   throw error;
  }
 }
 update(state,aspect=1){
  if(this.dead)throw Error('River scene disposed');
  if(state.seed!==this.seed||state.revision!==this.W.revision)throw Error('River scene identity mismatch');
  // Reduced effects changes only cosmetic time. Hazard poses and navigation
   // continue to use the actual physical tick, distance, heading and current.
   const waterTime=this.calm?0:state.tick*this.W.step;
  this.waterTime.value=waterTime;
  // Through-water speed drives churn, not movement over ground. Current can
  // push a powerless vessel downstream. Reduced effects keeps contact only.
  this.waterHull.value.set(state.x,-state.distance,state.heading,this.calm?0:Math.min(1,Math.max(0,state.speed/9)));
  const bob=.035*Math.sin(waterTime*2.4),position=this.vessel.position,rotation=this.vessel.rotation;
  // A paused or sub-step draw still submits a real frame. Avoid redundant
  // transform setters (including Euler-to-quaternion conversion) on that draw.
  if(!Object.is(position.x,state.x)||!Object.is(position.y,bob)||!Object.is(position.z,-state.distance))
   position.set(state.x,bob,-state.distance);
  if(!Object.is(rotation.x,0)||!Object.is(rotation.y,-state.heading)||!Object.is(rotation.z,0))
   rotation.set(0,-state.heading,0);
  const firstPose=this.lastObstacleTick===undefined;
  const tickChanged=this.lastObstacleTick!==state.tick;
  // The snapshot array is freshly copied by RiverSession. Compare values,
  // not object identity or just tick/length: a same-tick recovery may replace
  // the used IDs. Own a copy so a caller cannot mutate the cached receipt.
  const usedChanged=!this.lastUsed||this.lastUsed.length!==state.used.length||
   state.used.some((id,i)=>id!==this.lastUsed[i]);
  if(firstPose||tickChanged||usedChanged){
   const used=usedChanged?new Set(state.used):null;
   for(const item of this.course){
    const a=this.hazards.get(item.id);
    if(used)a.visible=!used.has(item.id);
    // Cargo is stationary; moving hazards use the exact tick on rewind too.
    if(firstPose||(tickChanged&&item.kind==='driftwood')){
     const p=this.physics.riverObstaclePose(item,state.tick);
     a.position.set(p.x,item.kind==='cargo'?.24:.16,-p.d);
    }
   }
   if(usedChanged)this.lastUsed=[...state.used];
   this.lastObstacleTick=state.tick;
  }
  // A fixed offset follows continuous physics, including backwards current.
  // It snaps to the same pose on cold restore instead of interpolating from spawn.
  const nextAspect=Math.max(.2,Math.min(4,aspect));
  const aspectChanged=this.camera.aspect!==nextAspect;
  if(aspectChanged){this.camera.aspect=nextAspect;this.camera.updateProjectionMatrix();}
  // Paused and sub-step frames still render and publish fresh observations.
  // The camera and its strip frustum depend only on the exact pose and aspect;
  // avoid repeating matrix transforms and four corner unprojections until
  // one of those inputs changes. Cold recovery and backwards travel invalidate
  // this cache just like forward movement.
  if(aspectChanged||this.lastCameraX!==state.x||this.lastCameraDistance!==state.distance){
   this.camera.position.set(state.x*.55,6.8,-state.distance+9.8);
   this.camera.lookAt(state.x*.35,.15,-state.distance-9);
   this.updateStripRanges();
   this.lastCameraX=state.x;this.lastCameraDistance=state.distance;
  }
 }
 /** Every strip is already indexed as two triangles per metre. Submit only
  * rows that can intersect the current camera frustum. Use the actual far
  * corners and camera apex, which enclose the complete perspective frustum;
  * round outward and keep one extra row at either end. Vertex buffers, UVs,
  * normals, water shader and collision geometry are never rebuilt or moved. */
 updateStripRanges(){
  const camera=this.camera,corner=this.depthCorner;
  camera.updateMatrixWorld();
  let min=-camera.position.z,max=min;
  for(const x of [-1,1])for(const y of [-1,1]){
   const d=-corner.set(x,y,1).unproject(camera).z;
   min=Math.min(min,d);max=Math.max(max,d);
  }
  for(const {geometry,start,end} of this.strips){
   const first=Number.isFinite(min)?Math.max(start,Math.min(end,Math.floor(min)-1)):start;
   const last=Number.isFinite(max)?Math.max(first,Math.min(end,Math.ceil(max)+1)):end;
   const offset=6*(first-start),count=6*(last-first);
   if(geometry.drawRange.start!==offset||geometry.drawRange.count!==count)geometry.setDrawRange(offset,count);
  }
 }
 dispose(){
  if(this.dead)return;this.dead=true;
  // A failing hero, Three.js dispose listener or scene detach must not strand
  // the remaining river GPU resources. Retire ownership once and preserve the
  // first cleanup failure for the voyage surface's recovery boundary.
  let failed=false,failure;
  const attempt=operation=>{try{operation();}catch(error){if(!failed){failed=true;failure=error;}}};
  if(this.hero)attempt(()=>this.hero.dispose());
  attempt(()=>this.scene.remove(this.root));
  for(const a of this.bankBatches)attempt(()=>a.dispose());
  this.bankBatches.length=0;
  for(const a of this.markerBatches)attempt(()=>a.dispose());
  this.markerBatches.length=0;
  for(const g of this.geometries)attempt(()=>g.dispose());
  this.geometries.clear();
  for(const m of this.materials)attempt(()=>m.dispose());
  this.materials.clear();
  this.hazards.clear();this.strips.length=0;
  if(failed)throw failure;
 }
}
