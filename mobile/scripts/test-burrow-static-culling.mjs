import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CANON,PUBLIC_COURTS,waterAt} from '../public/blackroot/hub-layout.mjs';
import {createBurrowTerrainField} from '../public/blackroot/burrow-architecture.mjs';
const previous=globalThis.window;globalThis.window={};
const {buildGround,buildTown,createBurrowCulling}=await import('../public/blackroot/hub-scene.mjs');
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

test('spatial bins preserve measured terrain index order with fewer plane tests at every surveyed pose',()=>{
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
 const cull=createBurrowCulling(scene,m);
 let checks=0,baselineTotal=0,actualTotal=0,poses=0;
 const distance=T.Plane.prototype.distanceToPoint;
 T.Plane.prototype.distanceToPoint=function(point){checks++;return distance.call(this,point);};
 try{
  for(const [x,n,h] of Object.values(CANON.nodes))for(const aspect of [.35,.47,1.77])for(let i=0;i<8;i++){
   const angle=i*Math.PI/4,camera=new T.PerspectiveCamera(58,aspect,.1,360);
   camera.position.set(x+10.4*Math.sin(angle),h+4.7,-n+10.4*Math.cos(angle));
   camera.lookAt(x,h+1.45,-n);camera.updateMatrixWorld(true);
   const view=frustum(camera);checks=0;
   const expected=strips.filter(s=>view.intersectsBox(s.box)),baseline=checks;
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
  cull.restore();assert.deepEqual(g.index.array,original);assert.equal(g.drawRange.count,Infinity);
 }finally{T.Plane.prototype.distanceToPoint=distance;cull.dispose();g.dispose();m.ground.dispose();}
});
