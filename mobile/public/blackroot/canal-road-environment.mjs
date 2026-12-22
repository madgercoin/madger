/** WAY04 arcade staging. No surveyed canal crossing, building or overnight
 * destination is introduced; the versioned planner owns all playable cuts. */
import * as T from './vendor/build/three.module.js';
import {releaseAll} from './settlement-texture-lifetime.mjs';
import {configureCanalChannelGeometry,rebuildCanalChannel} from './canal-road-channel.mjs';

export const CANAL_ROAD_VERTEX_LIMIT=4096;
export const CANAL_ROAD_VIEW_LENGTH=120;
const BED_STEP=6,BED_HALF_WIDTH=3.27,BED_DEPTH=2.44;
const BED_VERTEX_LIMIT=(Math.ceil(CANAL_ROAD_VIEW_LENGTH/BED_STEP)+1)*6;
const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
export const canalRoadFloor=d=>Math.sin(d/34)*.12;

// The collision planner splits each lateral strip independently around gaps.
// On a curved/elevated road, unmatched longitudinal vertices along a shared
// edge interpolate different curves and leave cracks. Sweep the exact plan
// boundaries, then join contiguous pavement across each common slice. Never
// bridge a missing interval or mix section/material identities.
export function weldCanalRoadSurface(surface){
 const sections=new Map();
 for(const r of surface){
  const key=r.section+'|'+r.material;
  let events=sections.get(key);
  if(!events){events=new Map();sections.set(key,events);}
  const event=d=>{let e=events.get(d);if(!e){e={start:[],end:[]};events.set(d,e);}return e;};
  event(r.from).start.push(r);event(r.to).end.push(r);
 }
 const result=[];
 for(const events of sections.values()){
  const cuts=[...events.keys()].sort((a,b)=>a-b),active=new Set();
  for(let i=0;i<cuts.length-1;i++){
   const from=cuts[i],to=cuts[i+1],e=events.get(from);
   for(const r of e.end)active.delete(r);
   for(const r of e.start)active.add(r);
   let span=null;
   for(const r of [...active].sort((a,b)=>a.minX-b.minX)){
    if(span&&r.minX<=span.maxX)span.maxX=Math.max(span.maxX,r.maxX);
    else{span={...r,from,to};result.push(span);}
   }
  }
 }
 return result;
}

export class CanalRoadEnvironment {
 constructor(scene,stonePbr,woodPbr,plan,palette){
  this.root=new T.Group();this.root.name='WAY04_CANAL_SERVICE_ROAD';this.root.visible=false;
  this.plan=plan;this.palette=palette;this.dead=false;this.anchor=null;this.stats={};
  this.materials=new Set();this.geometries=new Set();this.batches=[];this.optionalStones=[];
  // Do not publish a partial road owner to the renderer. Every allocated
  // resource is registered before any subsequent operation can fail.
  try{
  this.matrix=new T.Matrix4();this.position=new T.Vector3();this.scale=new T.Vector3();this.rotation=new T.Quaternion();this.tint=new T.Color();
  const material=values=>{const m=new T.MeshStandardMaterial(values);this.materials.add(m);return m;};
  const gravel=material({...stonePbr,color:'#ffffff',vertexColors:true,roughness:.96,normalScale:new T.Vector2(.18,.18)});
  const earth=material({...stonePbr,color:'#ffffff',vertexColors:true,roughness:1,normalScale:new T.Vector2(.10,.10)});
  const bank=material({...stonePbr,color:'#ffffff',roughness:1,normalScale:new T.Vector2(.12,.12)});
  const wood=material({...woodPbr,color:'#ffffff',roughness:.96,normalScale:new T.Vector2(.12,.12)});
  const stone=material({...stonePbr,color:'#7f796d',roughness:1,normalScale:new T.Vector2(.15,.15)});
  const box=new T.BoxGeometry(1,1,1);this.geometries.add(box);
  const batch=(name,mat,capacity)=>{
   const mesh=new T.InstancedMesh(box,mat,capacity);mesh.name=name;mesh.count=0;mesh.frustumCulled=false;
   const b={mesh,count:0,capacity};this.batches.push(b);
   mesh.castShadow=false;mesh.receiveShadow=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);this.root.add(mesh);return b;
  };
  this.banks=batch('CANAL_ROAD_OFF_TRACK_VERGES',bank,44);
  this.posts=batch('CANAL_ROAD_AND_STAGING_MARKERS',wood,24);
  this.stones=batch('CANAL_ROAD_OPTIONAL_VERGE_STONES',stone,24);
  this.roadGeometry=new T.BufferGeometry();this.geometries.add(this.roadGeometry);
  for(const [name,size] of [['position',3],['normal',3],['uv',2],['color',3]])
   this.roadGeometry.setAttribute(name,new T.BufferAttribute(new Float32Array(CANAL_ROAD_VERTEX_LIMIT*size),size).setUsage(T.DynamicDrawUsage));
  this.roadGeometry.setDrawRange(0,0);
  this.road=new T.Mesh(this.roadGeometry,[gravel,earth]);this.road.name='CANAL_ROAD_WITH_PHYSICAL_GAPS';this.road.frustumCulled=false;this.root.add(this.road);
  const bedMaterial=material({color:'#4c4438',roughness:1});
  this.bedGeometry=new T.BufferGeometry();this.geometries.add(this.bedGeometry);
  for(const name of ['position','normal'])
   this.bedGeometry.setAttribute(name,new T.BufferAttribute(new Float32Array(BED_VERTEX_LIMIT*3),3).setUsage(T.DynamicDrawUsage));
  this.bedGeometry.setDrawRange(0,0);
  this.bed=new T.Mesh(this.bedGeometry,bedMaterial);this.bed.name='CANAL_ROAD_GAP_BED_BELOW_TRAIL';this.bed.frustumCulled=false;this.root.add(this.bed);
  this.channelGeometry=new T.BufferGeometry();this.geometries.add(this.channelGeometry);
  configureCanalChannelGeometry(this.channelGeometry);
  const water=material({color:'#ffffff',vertexColors:true,roughness:.28,metalness:.12});
  this.channel=new T.Mesh(this.channelGeometry,[water,gravel]);this.channel.name='CANAL_SERVICE_CHANNEL';
  this.channel.frustumCulled=false;this.channel.visible=false;this.root.add(this.channel);
  scene.add(this.root);
  }catch(error){
   try{this.dispose();}catch{/* preserve the initiating construction failure */}
   throw error;
  }
 }
 add(batch,x,y,z,width,height,length,tint){
  if(batch.count>=batch.capacity)throw Error('Canal road instance budget exceeded: '+batch.mesh.name);
  this.position.set(x,y,z);this.scale.set(width,height,length);this.matrix.compose(this.position,this.rotation,this.scale);
  batch.mesh.setMatrixAt(batch.count,this.matrix);
  if(tint)batch.mesh.setColorAt(batch.count,this.tint.set(tint));
  batch.count++;
 }
 uploadBatch(b){
  b.mesh.count=b.count;b.mesh.instanceMatrix.clearUpdateRanges();
  if(b.count){b.mesh.instanceMatrix.addUpdateRange(0,b.count*16);b.mesh.instanceMatrix.needsUpdate=true;if(b.mesh.instanceColor)b.mesh.instanceColor.needsUpdate=true;}
 }
 setStoneTier(anchor,tier){
  // Detail tiers differ only in optional verge stones. Keep the physical
  // surface, shoulder and required markers resident on quality transitions.
  this.stones.count=0;
  if(tier){
   let lastDistance,px,py;
   for(const d of this.optionalStones){
    if(d.distance!==lastDistance){lastDistance=d.distance;px=curve(lastDistance);py=canalRoadFloor(lastDistance);}
    this.add(this.stones,px+d.x,py+d.height/2,anchor-d.distance,d.width,d.height,d.length);
   }
  }
  this.uploadBatch(this.stones);
  this.stats={...this.stats,optionalVergeStones:this.stones.count,instances:this.batches.reduce((sum,b)=>sum+b.count,0)};
 }
 rebuild(run,anchor,tier){
  // The planner's full/reduced contract changes only optional verge stones.
  // Retain their bounded descriptors for same-chunk tier transitions.
  const from=anchor-18,to=from+CANAL_ROAD_VIEW_LENGTH,planned=this.plan(run.seed,run.transitBoard,from,to,'full');
  const surface=weldCanalRoadSurface(planned.surface);
  // Shared longitudinal edges, repeated triangle corners, paired markers
  // and the gap bed use the same exact track profile. Scope the cache to
  // this rebuild so travel, rewind and adaptive detail cannot retain it.
  const profiles=new Map();
  const profile=d=>{
   let p=profiles.get(d);
   if(!p){
    const slope=.12/34*Math.cos(d/34),ny=1/Math.hypot(1,slope);
    p={x:curve(d),y:canalRoadFloor(d),ny,nz:slope*ny};profiles.set(d,p);
   }
   return p;
  };
  if(surface.length*6>CANAL_ROAD_VERTEX_LIMIT)throw Error('Canal road vertex budget exceeded.');
  const {position:p,normal:n,uv,color}=this.roadGeometry.attributes;let vertex=0,groupStart=0,groupMaterial=-1;
  this.roadGeometry.clearGroups();
  for(const r of surface){
   const material=r.material==='compacted-gravel'?0:1;
   if(groupMaterial!==material){
    if(vertex>groupStart)this.roadGeometry.addGroup(groupStart,vertex-groupStart,groupMaterial);
    groupStart=vertex;groupMaterial=material;
   }
   this.tint.set(this.palette[r.section].road);
   const corners=[[r.minX,r.from],[r.maxX,r.from],[r.maxX,r.to],[r.minX,r.to]];
   for(const index of [0,1,2,0,2,3]){
    const [x,d]=corners[index],sample=profile(d);
    p.setXYZ(vertex,x+sample.x,sample.y,anchor-d);n.setXYZ(vertex,0,sample.ny,sample.nz);
    uv.setXY(vertex,x*.4,d*.4);color.setXYZ(vertex,this.tint.r,this.tint.g,this.tint.b);vertex++;
   }
  }
  if(vertex>groupStart)this.roadGeometry.addGroup(groupStart,vertex-groupStart,groupMaterial);
  this.roadGeometry.setDrawRange(0,vertex);
  for(const a of [p,n,uv,color]){a.clearUpdateRanges();if(vertex){a.addUpdateRange(0,vertex*a.itemSize);a.needsUpdate=true;}}
  for(const b of this.batches)b.count=0;
  const optionalStones=planned.details.filter(d=>d.kind==='verge-stone').map(d=>({...d}));
  for(const detail of planned.details){
   if(!tier&&detail.kind==='verge-stone')continue;
   const batch=detail.kind==='verge-stone'?this.stones:this.posts;
   const sample=profile(detail.distance);
   this.add(batch,sample.x+detail.x,sample.y+detail.height/2,anchor-detail.distance,
    detail.width,detail.height,detail.length,detail.kind==='staging-marker'?'#e2bd76':detail.kind==='roadside-post'?'#837456':undefined);
  }
  // The shoulder stays beyond the 6.5-unit playable corridor. The visible
  // bottom of each hole remains over two units below the physical road.
  const lo=Math.max(0,from),hi=Math.min(1080,to);
  for(let a=lo;a<hi;a+=6){
   const b=Math.min(hi,a+6),d=(a+b)/2,section=planned.surface.find(r=>r.from<=d&&r.to>d)?.section;
   const tint=this.palette[section??'arrival'].verge,sample=profile(d);
   for(const side of [-1,1])this.add(this.banks,sample.x+side*5.4,sample.y-.65,anchor-d,4,1.2,b-a+.02,tint);
  }
  this.bed.visible=hi>lo;
  // A single straight box left the curved pavement's outer edges without
  // a visible floor. Follow the existing track in bounded six-unit strips.
  // The 0.02-unit side overlap covers the curve chord error, stays beneath
  // the playable top, and changes no gap collision.
  const {position:bp,normal:bn}=this.bedGeometry.attributes;let bv=0;
  for(let a=lo;a<hi;a+=BED_STEP){
   const b=Math.min(hi,a+BED_STEP);
   if(bv+6>BED_VERTEX_LIMIT)throw Error('Canal road bed vertex budget exceeded.');
   const corners=[[-BED_HALF_WIDTH,a],[BED_HALF_WIDTH,a],[BED_HALF_WIDTH,b],[-BED_HALF_WIDTH,b]];
   for(const i of [0,1,2,0,2,3]){
    const [x,d]=corners[i],sample=profile(d);
    bp.setXYZ(bv,x+sample.x,sample.y-BED_DEPTH,anchor-d);bn.setXYZ(bv,0,sample.ny,sample.nz);bv++;
   }
  }
  this.bedGeometry.setDrawRange(0,bv);
  for(const a of [bp,bn]){a.clearUpdateRanges();if(bv){a.addUpdateRange(0,bv*a.itemSize);a.needsUpdate=true;}}
  const channelTriangles=rebuildCanalChannel(this.channelGeometry,from,to,anchor,profile,this.palette.service.verge);
  this.channel.visible=channelTriangles>0;
  for(const b of this.batches)this.uploadBatch(b);
  this.optionalStones=optionalStones;
  this.stats={surfaceRects:surface.length,sourceSurfaceRects:planned.surface.length,roadTriangles:vertex/3,roadDrawGroups:this.roadGeometry.groups.length,bedTriangles:bv/3,channelTriangles,
   roadsideMarkers:this.posts.count,optionalVergeStones:this.stones.count,instances:this.batches.reduce((sum,b)=>sum+b.count,0)};
 }
 update(run,quality=1){
  if(this.dead)return;
  const distance=run.distance,anchor=Math.floor(distance/6)*6,tier=quality>.5?1:0;
  if(!Number.isFinite(distance)||distance<0||distance>1080||run.transitBoard?.id!=='way04-canal-service-road'||run.transitBoard.revision!==1)throw Error('Unsupported canal road viewport.');
  const keys=Array.isArray(run.transitBoard)?[]:Object.keys(run.transitBoard);
  if(keys.length!==2||!keys.includes('id')||!keys.includes('revision'))throw Error('Unsupported canal road descriptor.');
  if(!Number.isSafeInteger(run.seed)||run.seed<0||run.seed>0xffffffff)throw Error('Unsupported canal road seed.');
  // Both streaming and tier changes mutate live buffers. A failed write
  // invalidates the entire cached viewport: returning to the old anchor or
  // tier must rebuild rather than render partially overwritten geometry.
  try{
   if(this.anchor!==anchor||this.seed!==run.seed){this.rebuild(run,anchor,tier);this.anchor=anchor;this.seed=run.seed;this.tier=tier;}
   else if(this.tier!==tier){this.setStoneTier(anchor,tier);this.tier=tier;}
  }catch(error){
   this.anchor=null;this.seed=null;this.tier=null;this.stats={};this.optionalStones=[];
   throw error;
  }
  this.root.position.set(-curve(distance),0,distance-anchor);
 }
 dispose(){
  if(this.dead)return;this.dead=true;
  const resources=[...this.batches.map(b=>b.mesh),...this.geometries,...this.materials];
  this.batches=[];this.geometries.clear();this.materials.clear();this.optionalStones=[];this.plan=null;this.palette=null;
  // Borrowed PBR maps are not owned here. A detach or disposal listener
  // failure must not interrupt retirement of the remaining road resources.
  releaseAll([()=>this.root.removeFromParent(),...resources.map(resource=>()=>resource.dispose())],fn=>fn());
 }
}
