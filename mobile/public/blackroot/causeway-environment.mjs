/** WAY-02 high-route game staging, not a surveyed regional road.
 * Only the deterministic course supplies gaps. Floodglass Ford is a separate
 * local branch and is deliberately absent. Reedbank silhouettes use Atlas3.0
 * raised houses/terracotta/timber/flood-stair cues without inventing an interior.
 */
import * as T from './vendor/build/three.module.js';
import {releaseAll} from './settlement-texture-lifetime.mjs';
export const CAUSEWAY_VIEW_LENGTH=168;
export const CAUSEWAY_VERTEX_LIMIT=16000;
const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
export const causewayFloor=d=>Math.sin(d/34)*.12;
const hash=n=>{const v=Math.sin(n*127.13+71.7)*43758.5453;return v-Math.floor(v);};

function roofGeometry(owned){
 const g=new T.BufferGeometry();owned.add(g);const p=[
  -1,0,-1, 0,1,-1, 1,0,-1, -1,0,1, 1,0,1, 0,1,1,
  -1,0,-1, 0,1,1, 0,1,-1, -1,0,-1, -1,0,1, 0,1,1,
  0,1,-1, 1,0,1, 1,0,-1, 0,1,-1, 0,1,1, 1,0,1,
 ];
 g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.computeVertexNormals();return g;
}
export class CausewayEnvironment {
 constructor(scene,stonePbr,woodPbr,surfaceRects){
  this.root=new T.Group();this.root.name='WAY02_RAISED_CAUSEWAY';this.root.visible=false;
  this.surfaceRects=surfaceRects;this.course=null;this.anchor=null;this.dead=false;this.stats={};
  this.materials=new Set();this.geometries=new Set();this.batches=[];
  // Own every allocation before a fallible operation; publish only a complete scene.
  try{
  this.matrix=new T.Matrix4();
  this.position=new T.Vector3();this.quaternion=new T.Quaternion();this.scale=new T.Vector3();this.euler=new T.Euler();
  const material=p=>{const m=new T.MeshStandardMaterial(p);this.materials.add(m);return m;};
  const stone=material({...stonePbr,color:'#c4b692',roughness:.94,normalScale:new T.Vector2(.30,.30)});
  const earth=material({...stonePbr,color:'#837b59',roughness:1,normalScale:new T.Vector2(.24,.24)});
  const wood=material({...woodPbr,color:'#8a7152',roughness:.88,normalScale:new T.Vector2(.22,.22)});
  const plaster=material({color:'#e3d9b8',roughness:.95}),terracotta=material({color:'#a85739',roughness:.88});
  const reed=material({color:'#7f9556',roughness:.98}),marks=material({color:'#eee5c6',roughness:.9});
  const batch=(name,geometry,mat,capacity)=>{
   this.geometries.add(geometry);const mesh=new T.InstancedMesh(geometry,mat,capacity);mesh.name=name;
   const b={mesh,count:0,capacity};this.batches.push(b);
   mesh.frustumCulled=false;mesh.count=0;mesh.castShadow=false;mesh.receiveShadow=false;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
   this.root.add(mesh);return b;
  };
  const box=new T.BoxGeometry(1,1,1);
  this.bank=batch('CAUSEWAY_EARTH_BANK',box,earth,128);
  this.kerb=batch('CAUSEWAY_STONE_EDGES',box,stone,128);
  this.timber=batch('CAUSEWAY_TIMBER_AND_FLOOD_STAIRS',box,wood,240);
  this.marks=batch('CAUSEWAY_PHYSICAL_WATERMARKS',box,marks,120);
  this.reeds=batch('CAUSEWAY_RIVER_REEDS',new T.ConeGeometry(.08,.9,5),reed,144);
  this.houses=batch('REEDBANK_STAGED_RAISED_HOUSES',box,plaster,12);
  this.roofs=batch('REEDBANK_STAGED_TERRACOTTA_ROOFS',roofGeometry(this.geometries),terracotta,12);
  this.roadGeometry=new T.BufferGeometry();this.geometries.add(this.roadGeometry);
  this.roadGeometry.setAttribute('position',new T.BufferAttribute(new Float32Array(CAUSEWAY_VERTEX_LIMIT*3),3).setUsage(T.DynamicDrawUsage));
  this.roadGeometry.setAttribute('normal',new T.BufferAttribute(new Float32Array(CAUSEWAY_VERTEX_LIMIT*3),3).setUsage(T.DynamicDrawUsage));
  this.roadGeometry.setAttribute('uv',new T.BufferAttribute(new Float32Array(CAUSEWAY_VERTEX_LIMIT*2),2).setUsage(T.DynamicDrawUsage));
  this.roadGeometry.setDrawRange(0,0);this.road=new T.Mesh(this.roadGeometry,stone);this.road.frustumCulled=false;this.road.name='CAUSEWAY_PAVEMENT_WITH_REAL_GAPS';this.root.add(this.road);
  this.waterTime={value:0};const water=material({color:'#4b7e86',roughness:.28,metalness:.18,envMapIntensity:.6});
  water.onBeforeCompile=shader=>{shader.uniforms.uCausewayTime=this.waterTime;shader.vertexShader='uniform float uCausewayTime;\n'+shader.vertexShader;shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.y+=.035*sin(position.x*.13+position.z*.09+uCausewayTime*.7);');};
  water.customProgramCacheKey=()=> 'madger-way02-water-v1';
  const waterGeometry=new T.PlaneGeometry(170,230,28,38);this.geometries.add(waterGeometry);waterGeometry.rotateX(-Math.PI/2);
  this.water=new T.Mesh(waterGeometry,water);this.water.name='CAUSEWAY_SEPARATE_RIVER_SURFACE';this.water.frustumCulled=false;this.root.add(this.water);
  scene.add(this.root);
  }catch(error){
   try{this.dispose();}catch{/* preserve the initiating construction failure */}
   throw error;
  }
 }
 add(batch,x,y,z,sx,sy,sz,ry=0){
  if(batch.count>=batch.capacity)throw Error('Causeway instance budget exceeded: '+batch.mesh.name);
  this.position.set(x,y,z);this.scale.set(sx,sy,sz);this.euler.set(0,ry,0);this.quaternion.setFromEuler(this.euler);
  this.matrix.compose(this.position,this.quaternion,this.scale);batch.mesh.setMatrixAt(batch.count++,this.matrix);
 }
 uploadBatch(b){
  b.mesh.count=b.count;b.mesh.instanceMatrix.clearUpdateRanges();if(b.count){b.mesh.instanceMatrix.addUpdateRange(0,b.count*16);b.mesh.instanceMatrix.needsUpdate=true;}
 }
 rebuildReeds(anchor,tier,curveAt=curve){
  const from=anchor-18,to=from+CAUSEWAY_VIEW_LENGTH;this.reeds.count=0;
  for(let d=Math.ceil(from/18)*18;d<to;d+=18){
   if(!tier&&d-anchor>=48)continue;
   for(const side of [-1,1])for(let reed=0;reed<4;reed++){
    const spread=hash(d+side*7+reed),rx=curveAt(d)+side*(8+spread*6),z=anchor-d;
    this.add(this.reeds,rx,-2.3+spread*.18,z+reed*1.3,1,1+spread*.5,1,spread*3);
   }
  }
  this.uploadBatch(this.reeds);
 }
 rebuild(course,anchor,quality){
  const from=anchor-18,to=from+CAUSEWAY_VIEW_LENGTH,rects=this.surfaceRects(course,from,to);
  if(rects.length*6>CAUSEWAY_VERTEX_LIMIT)throw Error('Causeway road vertex budget exceeded.');
  // All pavement corners and bank/marker rows share this exact longitudinal
  // profile. Cache only for this rebuild; no route or rewind state survives.
  const rows=new Map(),profile=d=>{
   let row=rows.get(d);if(!row){const slope=.12/34*Math.cos(d/34),ny=1/Math.hypot(1,slope);row={x:curve(d),y:causewayFloor(d),ny,nz:slope*ny};rows.set(d,row);}return row;
  };
  const p=this.roadGeometry.attributes.position,n=this.roadGeometry.attributes.normal,uv=this.roadGeometry.attributes.uv;let vertex=0;
  for(const r of rects){
   const corners=[[r.minX,r.from],[r.maxX,r.from],[r.maxX,r.to],[r.minX,r.to]];
   for(const index of [0,1,2,0,2,3]){
    const [x,d]=corners[index],row=profile(d);
    p.setXYZ(vertex,x+row.x,row.y,anchor-d);n.setXYZ(vertex,0,row.ny,row.nz);uv.setXY(vertex,x*.35,d*.35);vertex++;
   }
  }
  this.roadGeometry.setDrawRange(0,vertex);for(const a of [p,n,uv]){a.clearUpdateRanges();a.addUpdateRange(0,vertex*a.itemSize);a.needsUpdate=true;}
  for(const b of this.batches)b.count=0;
  for(let d=Math.ceil(from/3)*3;d<to;d+=3)for(const side of [-1,1]){
   const {x,y}=profile(d),z=anchor-d;
   this.add(this.bank,x+side*4.7,y-1.35,z,2.9,2.7,3.04);
   this.add(this.kerb,x+side*3.39,y+.09,z,.24,.18,3.03);
  }
  for(let d=Math.ceil(from/18)*18;d<to;d+=18)for(const side of [-1,1]){
   const row=profile(d),x=row.x+side*3.8,y=row.y,z=anchor-d;
   this.add(this.timber,x,y+.65,z,.14,1.3,.14);
   for(let mark=0;mark<3;mark++)this.add(this.marks,x,y+.20+mark*.29,z+.078,.16,.06,.018);
  }
  // Departure cargo stays beyond the playable corridor; these are movable
  // staging props, not additional Latchford roads, named buildings or NPCs.
  for(const d of [24,66,108,150])if(d>from&&d<to){
   const side=d%4?1:-1,x=curve(d)+side*8.8,z=anchor-d;
   this.add(this.timber,x,.45,z,2.1,.9,2.8);this.add(this.timber,x+.35,1.08,z,.9,.55,1.6);
  }
  // The silhouette is background interpretation only. Arrival remains the
  // existing matching won-journey transaction; no Reedbank interior opens.
  let houses=0;
  for(const [d,x,width,depth] of [[986,-16,5,6],[1020,19,6,7],[1050,-24,7,6],[1086,14,5,7],[1116,-17,6,6]]){
   if(d<from-8||d>to+8)continue;const z=anchor-d,cx=curve(d)+x;
   this.add(this.houses,cx,2.9,z,width,3.2,depth);this.add(this.roofs,cx,4.5,z,width*.58,1.8,depth*.58);houses++;
   for(const sx of [-1,1])for(const sz of [-1,1])this.add(this.timber,cx+sx*(width/2-.3),-.5,z+sz*(depth/2-.3),.28,3.6,.28);
   this.add(this.timber,cx,1.2,z+depth/2+.9,width+1,.20,2.1);
   for(let step=0;step<7;step++)this.add(this.timber,cx+width/2+1,1.08-step*.3,z+depth/2+step*.42,1.5,.24,.46);
  }
  for(const b of this.batches)if(b!==this.reeds)this.uploadBatch(b);
  this.rebuildReeds(anchor,quality>.5?1:0,d=>profile(d).x);
  this.water.position.set(curve(anchor),-2.9,-60);
  this.stats={surfaceRects:rects.length,pavementTriangles:vertex/3,stagedReedbankHouses:houses,
   riverTriangles:this.water.geometry.index.count/3,instances:this.batches.reduce((sum,b)=>sum+b.count,0)};
 }
 update(run,course,quality=1){
  if(this.dead)return;const distance=Number.isFinite(run.distance)?run.distance:0,anchor=Math.floor(distance/6)*6,tier=quality>.5?1:0;
  if(this.course!==course||this.anchor!==anchor){
   // Streaming writes into reused buffers. Invalidate the old cache before
   // the first write so an interrupted rebuild cannot masquerade as a hit.
   this.course=null;this.anchor=null;this.tier=null;this.stats={};
   this.rebuild(course,anchor,quality);this.course=course;this.anchor=anchor;this.tier=tier;
  }else if(this.tier!==tier){
   // Only reeds differ by tier. Avoid re-planning and re-uploading the
   // collision-matched road, banks, stairs and houses on adaptive transitions.
   // Invalidate before writes: any interrupted upload requires a full rebuild.
   const stats=this.stats;this.course=null;this.anchor=null;this.tier=null;this.stats={};
   this.rebuildReeds(anchor,tier);
   this.stats={...stats,instances:this.batches.reduce((sum,b)=>sum+b.count,0)};
   this.course=course;this.anchor=anchor;this.tier=tier;
  }
  this.root.position.set(-curve(distance),0,distance-anchor);this.waterTime.value=Number.isFinite(run.time)?run.time:0;
 }
 dispose(){
  if(this.dead)return;this.dead=true;this.root.visible=false;
  const resources=[...this.batches.map(b=>b.mesh),...this.geometries,...this.materials];
  this.batches=[];this.geometries.clear();this.materials.clear();this.course=null;this.anchor=null;this.tier=null;this.surfaceRects=null;this.stats={};
  // Borrowed PBR maps remain with the renderer. Drain all owned resources
  // even if detaching or an individual disposal callback fails.
  releaseAll([()=>this.root.removeFromParent(),...resources.map(resource=>()=>resource.dispose())],fn=>fn());
 }
}
