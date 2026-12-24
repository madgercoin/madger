import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {buildRavine} from '../public/blackroot/root-ravine.mjs';

const scene=new T.Scene(),world=buildRavine(T,scene);
scene.updateMatrixWorld(true);
const get=name=>world.getObjectByName(name);
const solids=world.children.filter(m=>m.material.isMeshLambertMaterial);
const hits=(x,n,y,d,east,north,length)=>new T.Raycaster(
 new T.Vector3(x,y,-n),new T.Vector3(east,d,-north).normalize(),0,length
).intersectObjects(solids,false);

test('Walking Root draws finite indexed geometry within the woodland budget',()=>{
 assert.equal(scene.children.length,1);
 assert.equal(world.parent,scene);
 let tris=0;
 for(const m of world.children){
  assert(m.isMesh&&!Array.isArray(m.material));
  const g=m.geometry,vertices=g.attributes.position.count;
  assert(g.index&&g.index.count%3===0);
  tris+=g.index.count/3;
  assert.equal(g.attributes.normal.count,vertices);
  assert.equal(g.attributes.color.count,vertices);
  if(m.material.map)assert.equal(g.attributes.uv.count,vertices);
  for(const a of Object.values(g.attributes))assert(a.array.every(Number.isFinite),m.name);
  assert(g.index.array.every(i=>i<vertices),m.name);
  assert(Number.isFinite(g.boundingSphere.radius));
 }
 assert(world.children.length<=90);
 assert(tris<=180000);
 console.log('Walking Root Crossing',world.children.length,'batches,',tris,'triangles');
});

test('All five terrain surfaces retain surveyed east, north and elevation limits',()=>{
 for(const [name,bounds] of [
  ['West ridge',[-80,10,-60,60,0]],
  ['West spur',[10,20,30,60,0]],
  ['East shelf',[45,80,-60,60,0]],
  ['Chasm floor',[-80,80,-60,60,-18]],
  ['Rescue ledge',[15,41,-52,-42,-8]]
 ]){
  const b=new T.Box3().setFromObject(get(name),true);
  assert.deepEqual([b.min.x,b.max.x,-b.max.z,-b.min.z,b.min.y],bounds);
  assert.equal(b.min.y,b.max.y);
  assert(get(name).geometry.attributes.normal.getY(0)>.999,'upward terrain faces');
 }
});

test('The ravine has three separate spans, with a clear southern entrance only',()=>{
 for(const n of [-30,-10,10]){
  for(const x of [10.5,15,23,32,41,44.5])for(const offset of [-1.75,0,1.75]){
   const floor=hits(x,n+offset,.12,-1,0,0,.22);
   assert(floor.length,'uncovered deck at '+[x,n+offset]);
  }
  const entry=hits(9,n,.77,0,1,0,2);
  const exit=hits(46,n,.77,0,-1,0,2);
  assert.equal(Boolean(entry.length),n!==-30);
  assert.equal(Boolean(exit.length),n!==-30);
 }
 for(const n of [-48,-35,-24,-20,-17,-5,0,5,14,25,35,45,55])
  assert.equal(hits(27,n,2,-1,0,0,4).length,0,'extra crossing at north '+n);
});

test('A two-metre-wide corridor remains open at boot, torso and camera heights',()=>{
 const paths=[[[-80,0],[-20,0],[-20,-30],[10,-30],[45,-30],[80,0]],[[-20,0],[-20,38.4],[-10,38.4]]];
 for(const route of paths)for(let i=1;i<route.length;i++){
  const [x,n]=route[i-1],[a,b]=route[i],dx=a-x,dn=b-n,length=Math.hypot(dx,dn);
  for(const offset of [-1,0,1])for(const y of [.13,1.2,2.34,3.25]){
   const found=hits(x+offset*dn/length,n-offset*dx/length,y,0,dx,dn,length);
   assert.equal(found.length,0,'blocked from '+[x,n,y,offset]+' by '+found[0]?.object.name);
  }
 }
});
