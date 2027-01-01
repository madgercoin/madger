import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CANON,PUBLIC_COURTS,waterAt} from '../public/blackroot/hub-layout.mjs';
import {createBurrowTerrainField} from '../public/blackroot/burrow-architecture.mjs';
const previous=globalThis.window;globalThis.window={};
const {buildGround,buildTown,createBurrowCulling,marketAmbientContactPlan}=await import('../public/blackroot/hub-scene.mjs');
if(previous===undefined)delete globalThis.window;else globalThis.window=previous;
function pose(aspect,angle=0){
 const camera=new T.PerspectiveCamera(58,aspect,.1,360);
 camera.position.set(10.4*Math.sin(angle),4.7,9+10.4*Math.cos(angle));
 camera.lookAt(0,1.45,9);camera.updateMatrixWorld(true);
 return camera;
}
function frustum(camera){
 return new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
}
function submitted(scene,camera){
 let total=0,calls=0;
 const view=frustum(camera);
 scene.updateMatrixWorld(true);
 scene.traverseVisible(o=>{
  if(!o.isMesh||o.frustumCulled&&!view.intersectsObject(o))return;
  const n=o.isInstancedMesh?o.count:1,g=o.geometry;
  if(!n)return;
  total+=Math.min(g.drawRange.count,g.index?.count??g.attributes.position.count)*n/3;
  calls+=Array.isArray(o.material)?g.groups.length:1;
 });
 return {total,calls};
}
test('authored Burrow ground and town reduce submissions across spawn and rotation without extra passes',()=>{
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 buildTown(scene,m,buildGround(scene,m));
 const cull=createBurrowCulling(scene,m);
 for(const camera of [pose(430/920),pose(16/9,1.31),pose(.7,Math.PI)]){
  cull.restore();
  const before=submitted(scene,camera);
  assert(cull.update(camera));
  const after=submitted(scene,camera);
  assert(before.total-after.total>(camera.aspect<.5?145000:30000));
  assert(after.calls<=before.calls);
  assert.equal(cull.update(camera),false);
  cull.restore();assert.deepEqual(submitted(scene,camera),before);
 }
 cull.dispose();
});
test('every rejected terrain triangle lies outside a common clip plane, buffers restore, shadow and transparent draws are untouched',()=>{
 const scene=new T.Scene(),m={ground:new T.MeshStandardMaterial()};
 const g=new T.PlaneGeometry(96,82,37,33).rotateX(-Math.PI/2);
 const ground=new T.Mesh(g,m.ground);ground.rotation.y=.23;ground.position.set(2,0,5);scene.add(ground);
 const original=g.index.array.slice();
 const batches=[0,1,2].map(k=>{
  const batch=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial({transparent:k===1}),17);
  batch.castShadow=k===2;
  for(let i=0;i<17;i++){
   batch.setMatrixAt(i,new T.Matrix4().makeTranslation(i*4-32,0,0));
   batch.setColorAt(i,new T.Color(i/16,0,1));
  }
  scene.add(batch);return batch;
 });
 const cull=createBurrowCulling(scene,m);
 const vertices=Array.from({length:g.attributes.position.count},(_,i)=>new T.Vector3().fromBufferAttribute(g.attributes.position,i));
 for(let j=0;j<14;j++){
  const camera=pose(j%2?.46:1.9,j*.47),view=frustum(camera);
  cull.update(camera);
  assert.equal(batches[1].count,17);assert.equal(batches[2].count,17);
  const selected=new Set();
  for(let i=0;i<batches[0].count;i++){
   const id=(batches[0].instanceMatrix.array[i*16+12]+32)/4;
   assert.equal(batches[0].instanceColor.array[i*3],id/16);selected.add(id);
  }
  for(let i=0;i<17;i++){
   const box=new T.Box3().setFromCenterAndSize(new T.Vector3(i*4-32,0,0),new T.Vector3(1,1,1));
   if(view.intersectsBox(box))assert(selected.has(i));
  }
  const world=vertices.map(v=>v.clone().applyMatrix4(ground.matrixWorld));
  const submitted=Math.min(original.length,g.drawRange.count);let slot=0;
  for(let i=0;i<original.length;i+=3){
   const a=original[i],b=original[i+1],c=original[i+2];
   if(slot<submitted&&g.index.array[slot]===a&&g.index.array[slot+1]===b&&g.index.array[slot+2]===c){slot+=3;continue;}
   assert(view.planes.some(p=>[a,b,c].every(id=>p.distanceToPoint(world[id])<0)));
  }
  assert.equal(slot,submitted);
  const version=g.index.version;
  assert.equal(cull.update(camera),false);assert.equal(g.index.version,version);
 }
 const broken=pose(.5);broken.projectionMatrix.elements[0]=NaN;
 cull.update(broken);assert.deepEqual(g.index.array,original);
 assert.equal(g.drawRange.count,Infinity);assert.equal(batches[0].count,17);
 cull.dispose();assert.equal(cull.update(pose(.5)),false);
});

test('spatial plane masks preserve measured terrain index order with fewer plane tests at every surveyed pose',()=>{
 const scene=new T.Scene(),m={ground:new T.MeshStandardMaterial()};
 const g=new T.PlaneGeometry(600,440,200,146).rotateX(-Math.PI/2),p=g.attributes.position;
 const field=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 for(let i=0;i<p.count;i++)p.setY(i,field(p.getX(i),-p.getZ(i)).height);
 scene.add(new T.Mesh(g,m.ground));
 const original=g.index.array.slice(),stride=120,strips=[],v=new T.Vector3();
 for(let i=0;i<original.length;i+=stride){
  const source=original.subarray(i,i+stride),box=new T.Box3();
  for(const id of source)box.expandByPoint(v.fromBufferAttribute(p,id));
  strips.push({source,box:box.expandByScalar(.5)});
 }
 // Reproduce the previously shipped boolean-bin culling as a comparison.
 const bins=new Map();
 for(const strip of strips){
  const {min,max}=strip.box,key=Math.floor((min.x+max.x)/120)+','+Math.floor((min.z+max.z)/120);
  let bin=bins.get(key);if(!bin){bin={box:new T.Box3(),visible:true};bins.set(key,bin);}
  bin.box.union(strip.box);strip.bin=bin;
 }
 const cull=createBurrowCulling(scene,m);
 let checks=0,baselineTotal=0,binnedTotal=0,actualTotal=0,poses=0;
 const distance=T.Plane.prototype.distanceToPoint;
 T.Plane.prototype.distanceToPoint=function(point){checks++;return distance.call(this,point);};
 try{
  for(const [x,n,h] of Object.values(CANON.nodes))for(const aspect of [.35,.47,1.77])for(let i=0;i<8;i++){
   const angle=i*Math.PI/4,camera=new T.PerspectiveCamera(58,aspect,.1,360);
   camera.position.set(x+10.4*Math.sin(angle),h+4.7,-n+10.4*Math.cos(angle));
   camera.lookAt(x,h+1.45,-n);camera.updateMatrixWorld(true);
   const view=frustum(camera);checks=0;
   const expected=strips.filter(s=>view.intersectsBox(s.box)),baseline=checks;
   checks=0;for(const bin of bins.values())bin.visible=view.intersectsBox(bin.box);
   const binned=strips.filter(s=>s.bin.visible&&view.intersectsBox(s.box));binnedTotal+=checks;
   assert.deepEqual(binned,expected);
   checks=0;cull.update(camera);const actual=checks;
   let cursor=0;
   for(const strip of expected)for(const id of strip.source){
    if(g.index.array[cursor++]!==id)assert.fail('terrain index selection changed at pose '+poses);
   }
   assert.equal(Math.min(g.drawRange.count,original.length),cursor);
   assert(actual<baseline,'expected fewer plane tests at pose '+poses);
   baselineTotal+=baseline;actualTotal+=actual;poses++;
   const version=g.index.version;assert.equal(cull.update(camera),false);assert.equal(g.index.version,version);
  }
  assert.equal(poses,Object.keys(CANON.nodes).length*24);
  assert(actualTotal<baselineTotal*.6,'expected at least 40% fewer plane evaluations');
  assert(actualTotal<binnedTotal*.55,`expected at least 45% fewer plane evaluations than boolean bins; ${actualTotal}/${binnedTotal}`);
  cull.restore();assert.deepEqual(g.index.array,original);assert.equal(g.drawRange.count,Infinity);
 }finally{T.Plane.prototype.distanceToPoint=distance;cull.dispose();g.dispose();m.ground.dispose();}
});


test('ordered static blocks retain exact sphere-plane selections and reduce work across real Burrow views',async()=>{
 const {createLatchfordStaticCulling,LATCHFORD_STATIC_CULL_MARGIN}=await import('../public/blackroot/latchford-scene.mjs');
 const {STATIONS}=await import('../public/blackroot/hub-layout.mjs');
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 buildTown(scene,m,buildGround(scene,m));
 const batches=scene.children.filter(o=>o.isInstancedMesh&&o.count>1&&!o.castShadow&&!Array.isArray(o.material)&&!o.material.transparent);
 const originals=batches.map(mesh=>({mesh,count:mesh.count,matrix:mesh.instanceMatrix.array.slice(),color:mesh.instanceColor?.array.slice()}));
 const cull=createLatchfordStaticCulling(batches),matrix=new T.Matrix4(),world=new T.Matrix4(),box=new T.Box3(),sphere=new T.Sphere();
 let baseline=0,actual=0,poses=0,track=false;
 const project=T.Frustum.prototype.setFromProjectionMatrix;
 T.Frustum.prototype.setFromProjectionMatrix=function(...args){
  const result=project.apply(this,args);
  for(const plane of this.planes)if(!Object.getOwnPropertyDescriptor(plane,'normal').get){
   const normal=plane.normal;Object.defineProperty(plane,'normal',{configurable:true,get(){if(track)actual++;return normal;}});
  }
  return result;
 };
 function check(camera){
  camera.updateWorldMatrix(true,false);scene.updateMatrixWorld(true);const view=frustum(camera);
  const expected=originals.map(({mesh,count,matrix:source})=>{
   const selected=[];
   for(let i=0;i<count;i++){
    matrix.fromArray(source,i*16);world.multiplyMatrices(mesh.matrixWorld,matrix);
    box.copy(mesh.geometry.boundingBox).applyMatrix4(world).getBoundingSphere(sphere);
    const {x,y,z}=sphere.center,r=sphere.radius+LATCHFORD_STATIC_CULL_MARGIN;
    if(view.planes.every(plane=>{baseline++;const n=plane.normal;return !(n.x*x+n.y*y+n.z*z+plane.constant < -r);}))selected.push(i);
   }
   return selected;
  });
  track=true;try{cull.update(camera);}finally{track=false;}
  for(const [k,{mesh,matrix:source,color}] of originals.entries()){
   assert.equal(mesh.count,expected[k].length);
   for(const [slot,index] of expected[k].entries()){
    assert.deepEqual(mesh.instanceMatrix.array.subarray(slot*16,slot*16+16),source.subarray(index*16,index*16+16));
    if(color)assert.deepEqual(mesh.instanceColor.array.subarray(slot*3,slot*3+3),color.subarray(index*3,index*3+3));
   }
  }
  assert.equal(cull.update(camera),false);poses++;
 }
 try{
  const camera=new T.PerspectiveCamera(58,.47,.08,650);
  for(const st of STATIONS)for(const aspect of [.35,.47,1.77])for(let i=0;i<8;i++){
   const [x,n,h]=st.at,a=i*Math.PI/4;camera.aspect=aspect;camera.updateProjectionMatrix();
   camera.position.set(x+Math.sin(a)*10.4,h+5.2,-n+Math.cos(a)*10.4);camera.lookAt(x,h+1.3,-n);check(camera);
  }
  const wide=new T.OrthographicCamera(-1000,1000,1000,-1000,.01,3000);
  for(const x of [0,5000,0]){wide.position.set(x,1000,0);wide.lookAt(x,0,0);check(wide);}
  scene.position.set(12,3,-4);scene.rotation.y=.4;scene.scale.set(1.3,.9,.8);
  for(let i=0;i<8;i++){const a=i*Math.PI/4;camera.position.set(Math.sin(a)*12,6,Math.cos(a)*12);camera.lookAt(0,1,0);check(camera);}
  assert.equal(poses,STATIONS.length*24+11);assert(originals.reduce((n,o)=>n+o.count,0)>5000);
  assert(actual<baseline*.65,`Expected at least 35% fewer static plane reads; ${actual}/${baseline}`);
  camera.projectionMatrix.elements[0]=NaN;cull.update(camera);
  for(const {mesh,count,matrix:source,color} of originals){assert.equal(mesh.count,count);assert.deepEqual(mesh.instanceMatrix.array,source);if(color)assert.deepEqual(mesh.instanceColor.array,color);}
  console.log('Static block culling: '+JSON.stringify({poses,baseline,actual}));
 }finally{
  T.Frustum.prototype.setFromProjectionMatrix=project;cull.dispose();const geoms=new Set(),mats=new Set(),textures=new Set();
  scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry)geoms.add(o.geometry);if(o.material)for(const mat of [o.material].flat())mats.add(mat);});
  for(const mat of mats)for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);
  geoms.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());mats.forEach(mat=>mat.dispose());
 }
});

test('market ambient contact is a bounded, upward-facing, feathered part of the existing ground batch',()=>{
 const a=marketAmbientContactPlan(),court=PUBLIC_COURTS.find(c=>c.id==='BRW-01');
 assert.deepEqual(a,marketAmbientContactPlan());
 assert.equal(a.positions.length,8*40*9);assert.equal(a.colors.length,8*40*12);
 const bounds=new T.Box3();
 for(let i=0;i<a.positions.length;i+=9){
  const tri=[0,3,6].map(k=>new T.Vector3(...a.positions.slice(i+k,i+k+3)));
  assert.ok(new T.Triangle(...tri).getNormal(new T.Vector3()).y>.999999);
  for(const v of tri){
   bounds.expandByPoint(v);assert.ok(Math.abs(v.y-(court.h+.072))<1e-9);
   assert.ok(Math.abs(v.x-court.x)<=court.w/2&&Math.abs(-v.z-court.n)<=court.d/2);
   assert.ok(waterAt(v.x,-v.z).d>3&&Math.hypot(v.x,v.z)>4);
  }
 }
 const opacity=a.colors.filter((_,i)=>i%4===3);
 assert.deepEqual([...new Set(opacity)].sort((a,b)=>a-b),[0,.18,.28,.31]);
 assert.ok(bounds.min.x<-30&&bounds.max.x>31);
 assert.deepEqual(marketAmbientContactPlan([[0,0,7,4],[100,100,7,4],[0,25,0,4],[NaN,25,7,4]]),{positions:[],colors:[]});
});

test('batched surveyed roads retain ordered triangle attributes and reduce modeled submissions',async()=>{
 const {createHash}=await import('node:crypto');
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 buildGround(scene,m);
 const roads=scene.children.filter(o=>o.name==='Burrow surveyed road ribbons');
 assert.equal(roads.length,7);
 const ordered=[];
 for(const o of roads){
  assert.ok(o.receiveShadow&&!o.castShadow);
  assert.ok(o.material===m.paving||o.material===m.wood);
  const {index,attributes}=o.geometry;
  for(const v of index.array)ordered.push([o.material.name,...['position','normal','uv'].flatMap(k=>Array.from(attributes[k].array.slice(v*attributes[k].itemSize,(v+1)*attributes[k].itemSize)))]);
 }
 // Reference generated from the unbatched Build52 surveyed ribbons.
 assert.equal(ordered.length,1506);
 assert.equal(createHash('sha256').update(JSON.stringify(ordered)).digest('hex'),'ab785e1716aa76f4a3b7a01467768c31e734bc636ff5459de8106cabed501957');
 let calls=0,poses=0;
 for(const [x,n,h] of Object.values(CANON.nodes))for(const aspect of [.35,.47,1.77])for(let i=0;i<8;i++){
  const angle=i*Math.PI/4,camera=new T.PerspectiveCamera(58,aspect,.1,360);
  camera.position.set(x+10.4*Math.sin(angle),h+4.7,-n+10.4*Math.cos(angle));
  camera.lookAt(x,h+1.45,-n);camera.updateMatrixWorld(true);
  const view=frustum(camera),visible=roads.filter(o=>view.intersectsObject(o));
  calls+=visible.length;poses++;
  assert.ok(visible.reduce((n,o)=>n+o.geometry.index.count/3,0)<=502);
 }
 assert.equal(poses,1008);
 assert.ok(calls<10893*.45,'expected at least 55% fewer modeled road draws over the original surveyed poses');
});


test('stationary Burrow scenery avoids repeated transforms without changing measured draw selection or live poses',async()=>{
 const {createHash}=await import('node:crypto');
 const {STATIONS}=await import('../public/blackroot/hub-layout.mjs');
 const {prepareBurrowStaticTransforms}=await import('../public/blackroot/hub-scene.mjs');
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 buildTown(scene,m,buildGround(scene,m));
 const scenery=scene.children.filter(o=>o.isMesh);
 const dynamic=new T.Group(),child=new T.Mesh(new T.BoxGeometry(),m.wood),light=new T.DirectionalLight();
 child.position.set(.2,1,0);dynamic.add(child);scene.add(dynamic,light,light.target);
 const late=new T.Mesh(new T.BoxGeometry(),m.stone);scene.add(late);
 const cull=createBurrowCulling(scene,m),camera=new T.PerspectiveCamera(58,.47,.08,650);
 const compose=T.Matrix4.prototype.compose,multiply=T.Matrix4.prototype.multiplyMatrices;
 const hash=a=>createHash('sha256').update(new Uint8Array(a.buffer,a.byteOffset,a.byteLength)).digest('hex');
 function measure(){
  let compositions=0,multiplications=0;
  T.Matrix4.prototype.compose=function(...args){compositions++;return compose.apply(this,args);};
  T.Matrix4.prototype.multiplyMatrices=function(...args){multiplications++;return multiply.apply(this,args);};
  const results=[];
  try{
   for(const st of STATIONS)for(const aspect of [.35,.47,1.77])for(let i=0;i<8;i++){
    const [x,n,h]=st.at,a=i*Math.PI/4;camera.aspect=aspect;camera.updateProjectionMatrix();
    camera.position.set(x+10.4*Math.sin(a),h+4.7,-n+10.4*Math.cos(a));camera.lookAt(x,h+1.45,-n);
    dynamic.position.set(x,h,-n);dynamic.rotation.y=a;child.rotation.x=a*.3;
    light.position.set(x-120,h+150,-n+65);light.target.position.set(x,h,-n);late.position.set(x+1,h,-n-1);
    m.water.map??=new T.Texture();m.water.map.offset.set(i*.01,i*.02);
    scene.updateMatrixWorld();camera.updateMatrixWorld();cull.update(camera);
    const state=[];scene.traverse(o=>state.push([o.matrixWorld.toArray(),o.visible,o.isInstancedMesh?o.count:null,o.isMesh?o.geometry.drawRange.count:null]));
    const mesh=scene.children.find(o=>o.material===m.ground),count=Math.min(mesh.geometry.index.count,mesh.geometry.drawRange.count);
    const digest=hash(mesh.geometry.index.array.subarray(0,count));
    const instances=scene.children.filter(o=>o.isInstancedMesh).map(o=>[hash(o.instanceMatrix.array.subarray(0,o.count*16)),o.instanceColor?hash(o.instanceColor.array.subarray(0,o.count*3)):null]);
    results.push([state,digest,instances]);
   }
  }finally{T.Matrix4.prototype.compose=compose;T.Matrix4.prototype.multiplyMatrices=multiply;}
  return {results,compositions,multiplications};
 }
 try{
  const before=measure();cull.restore();prepareBurrowStaticTransforms(scene,scenery);const after=measure();
  assert.equal(before.results.length,STATIONS.length*24);assert.deepEqual(after.results,before.results);
  assert.ok(scenery.length>100&&scenery.every(o=>!o.matrixAutoUpdate));
  assert.ok(dynamic.matrixAutoUpdate&&child.matrixAutoUpdate&&light.matrixAutoUpdate&&light.target.matrixAutoUpdate&&late.matrixAutoUpdate);
  assert.ok(after.compositions<before.compositions*.2);assert.ok(after.multiplications<before.multiplications*.4);
  console.log('Static Burrow transforms: '+JSON.stringify({scenery:scenery.length,poses:before.results.length,before:{compositions:before.compositions,multiplications:before.multiplications},after:{compositions:after.compositions,multiplications:after.multiplications}}));
 }finally{
  cull.dispose();const geometries=new Set(),materials=new Set(),textures=new Set();
  scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry)geometries.add(o.geometry);if(o.material)for(const mat of [o.material].flat())materials.add(mat);});
  for(const mat of materials)for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);
  geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());materials.forEach(mat=>mat.dispose());
 }
});

test('terrain strip bounds visit each indexed vertex once and preserve exact ordered draws and restore',()=>{
 for(const [width,height,cols,rows] of [[600,440,200,146],[96,82,37,33]]){
  const scene=new T.Scene(),m={ground:new T.MeshStandardMaterial()};
  const g=new T.PlaneGeometry(width,height,cols,rows).rotateX(-Math.PI/2),p=g.attributes.position;
  for(let i=0;i<p.count;i++)p.setY(i,Math.sin(p.getX(i)*.027)*Math.cos(p.getZ(i)*.031));
  const ground=new T.Mesh(g,m.ground);ground.rotation.y=.23;ground.position.set(2,0,5);scene.add(ground);
  const original=g.index.array.slice(),strips=[],v=new T.Vector3();let expectedVisits=0;
  for(let i=0;i<original.length;i+=120){
   const source=original.subarray(i,i+120),box=new T.Box3();
   for(const id of source)box.expandByPoint(v.fromBufferAttribute(p,id));
   expectedVisits+=new Set(source).size;strips.push({source,box:box.expandByScalar(.5)});
  }
  let visits=0,cull;const read=T.Vector3.prototype.fromBufferAttribute;
  T.Vector3.prototype.fromBufferAttribute=function(attribute,index){if(attribute===p)visits++;return read.call(this,attribute,index);};
  try{cull=createBurrowCulling(scene,m);}finally{T.Vector3.prototype.fromBufferAttribute=read;}
  try{
   assert.equal(visits,expectedVisits,'Do not resample repeated vertices within the same strip');
   assert(visits<original.length*.45);
   for(let i=0;i<18;i++){
    const camera=new T.PerspectiveCamera(58,[.35,.47,1.77][i%3],.1,360),x=Math.sin(i*.71)*width*.4,z=Math.cos(i*.41)*height*.4;
    camera.position.set(x+Math.sin(i*.81)*10.4,4.7,z+Math.cos(i*.81)*10.4);
    camera.lookAt(x,1.45,z);camera.updateMatrixWorld(true);ground.updateWorldMatrix(true,false);
    const local=new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(ground.matrixWorld);
    const view=new T.Frustum().setFromProjectionMatrix(local,camera.coordinateSystem,camera.reversedDepth);
    cull.update(camera);let offset=0;
    for(const strip of strips)if(view.intersectsBox(strip.box))for(const id of strip.source)assert.equal(g.index.array[offset++],id);
    assert.equal(Math.min(g.drawRange.count,original.length),offset);
    const version=g.index.version;assert.equal(cull.update(camera),false);assert.equal(g.index.version,version);
   }
   cull.restore();assert.deepEqual(g.index.array,original);assert.equal(g.drawRange.count,Infinity);
  }finally{cull.dispose();g.dispose();m.ground.dispose();}
 }
});
