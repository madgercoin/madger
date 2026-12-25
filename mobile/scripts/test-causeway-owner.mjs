import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CausewayEnvironment} from '../public/blackroot/causeway-environment.mjs';

// Controlled surface planner: real Three geometry and owner lifecycle, not a
// physics course, a GPU draw, or an integrated gameplay acceptance test.
const rects=(course,from,to)=>[{from,to,minX:-3.25,maxX:3.25}];
const make=(scene=new T.Scene(),texture=new T.Texture())=>new CausewayEnvironment(scene,{map:texture},{map:texture},rects);
const resources=env=>[...env.materials,...env.geometries,...env.batches.map(b=>b.mesh)];

for(const [fault,expected] of [['bank-before',9],['bank-after',9],['roof-normals',16],['road-after',18],['water-rotate',20],['water-after',20],['scene-before',20],['scene-after',20]])test(`partial causeway creation retires all resources: ${fault}`,()=>{
 const scene=new T.Scene(),texture=new T.Texture(),marker=new Error(fault),counts=new Map();
 const prototypes=[T.InstancedMesh.prototype,T.BufferGeometry.prototype,T.Material.prototype],originals=prototypes.map(p=>p.dispose);
 const add=T.Group.prototype.add,sceneAdd=scene.add,normals=T.BufferGeometry.prototype.computeVertexNormals,rotate=T.BufferGeometry.prototype.rotateX;
 prototypes.forEach((p,i)=>p.dispose=function(){counts.set(this,(counts.get(this)||0)+1);return originals[i].call(this);});
 T.Group.prototype.add=function(...objects){
  const name=objects[0]?.name;
  if(fault==='bank-before'&&name==='CAUSEWAY_EARTH_BANK')throw marker;
  const result=add.apply(this,objects);
  if((fault==='bank-after'&&name==='CAUSEWAY_EARTH_BANK')||(fault==='road-after'&&name==='CAUSEWAY_PAVEMENT_WITH_REAL_GAPS')||(fault==='water-after'&&name==='CAUSEWAY_SEPARATE_RIVER_SURFACE'))throw marker;
  return result;
 };
 scene.add=function(...objects){if(fault==='scene-before')throw marker;const result=sceneAdd.apply(this,objects);if(fault==='scene-after')throw marker;return result;};
 T.BufferGeometry.prototype.computeVertexNormals=function(){if(fault==='roof-normals'&&this.attributes.position?.count===18)throw marker;return normals.call(this);};
 T.BufferGeometry.prototype.rotateX=function(angle){if(fault==='water-rotate'&&this instanceof T.PlaneGeometry)throw marker;return rotate.call(this,angle);};
 try{
  assert.throws(()=>make(scene,texture),error=>error===marker);
  assert.equal(scene.children.length,0,'partial scene was published');
  assert.equal(counts.size,expected,'allocated resources were abandoned');
  assert([...counts.values()].every(n=>n===1));assert(!counts.has(texture));
 }finally{
  prototypes.forEach((p,i)=>p.dispose=originals[i]);T.Group.prototype.add=add;scene.add=sceneAdd;T.BufferGeometry.prototype.computeVertexNormals=normals;T.BufferGeometry.prototype.rotateX=rotate;texture.dispose();
 }
});

for(const fault of ['detach','instance','geometry','material','multiple'])test(`causeway retirement drains resources after ${fault} failure`,()=>{
 const scene=new T.Scene(),texture=new T.Texture(),env=make(scene,texture),owned=resources(env),counts=new Map(owned.map(r=>[r,0]));
 const marker=new Error(fault),secondary=new Error('secondary');let borrowed=0;
 texture.addEventListener('dispose',()=>borrowed++);for(const r of owned)r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));
 if(fault==='detach'||fault==='multiple')env.root.addEventListener('removed',()=>{throw marker;});
 if(fault==='instance')env.bank.mesh.addEventListener('dispose',()=>{throw marker;});
 if(fault==='geometry')env.roadGeometry.addEventListener('dispose',()=>{throw marker;});
 if(fault==='material'||fault==='multiple')env.water.material.addEventListener('dispose',()=>{throw fault==='multiple'?secondary:marker;});
 assert.throws(()=>env.dispose(),error=>error===marker);env.dispose();
 assert.equal(scene.children.length,0);assert.equal(borrowed,0);assert.equal(owned.length,20);assert([...counts.values()].every(n=>n===1));
 assert.equal(env.course,null);assert.equal(env.batches.length,0);texture.dispose();
});

test('a partially written chunk cannot be reused as the prior successful viewport',()=>{
 const env=make(),c=[];const p=env.roadGeometry.attributes.position;
 const capture=()=>({road:Array.from(p.array.slice(0,env.roadGeometry.drawRange.count*3)),banks:Array.from(env.bank.mesh.instanceMatrix.array.slice(0,env.bank.mesh.count*16)),stats:{...env.stats}});
 env.update({distance:300,time:1},c,1);const before=capture(),marker=new Error('interrupted upload');
 const set=env.bank.mesh.setMatrixAt;let calls=0;
 env.bank.mesh.setMatrixAt=function(...args){const result=set.apply(this,args);if(++calls===2)throw marker;return result;};
 try{assert.throws(()=>env.update({distance:480,time:2},c,1),error=>error===marker);}finally{env.bank.mesh.setMatrixAt=set;}
 assert.notDeepEqual(capture().road,before.road,'test must actually overwrite prior chunk');
 env.update({distance:300,time:3},c,1);assert.deepEqual(capture(),before);assert.equal(env.waterTime.value,3);
 env.dispose();
});

test('adaptive reeds retain the exact static chunk and avoid its planner and uploads',()=>{
 let plans=0;const env=new CausewayEnvironment(new T.Scene(),{},{},(...args)=>{plans++;return rects(...args)}),c=[];
 const staticState=()=>({road:Object.values(env.roadGeometry.attributes).map(a=>[a.version,Array.from(a.array.slice(0,env.roadGeometry.drawRange.count*a.itemSize))]),
  batches:env.batches.filter(b=>b!==env.reeds).map(b=>[b.mesh.count,b.mesh.instanceMatrix.version,Array.from(b.mesh.instanceMatrix.array.slice(0,b.mesh.count*16))]),water:env.water.position.toArray()});
 env.update({distance:1000,time:1},c,1);const full=staticState(),stats={...env.stats},reedCount=env.reeds.mesh.count,reedVersion=env.reeds.mesh.instanceMatrix.version;
 env.update({distance:1001,time:2},c,.44);assert.equal(plans,1);assert.deepEqual(staticState(),full);assert(env.reeds.mesh.count<reedCount);assert(env.reeds.mesh.instanceMatrix.version>reedVersion);assert.equal(env.waterTime.value,2);
 env.update({distance:1000,time:3},c,1);assert.equal(plans,1);assert.deepEqual(staticState(),full);assert.equal(env.reeds.mesh.count,reedCount);assert.deepEqual(env.stats,stats);
 env.update({distance:1006,time:4},c,1);assert.equal(plans,2);assert.notDeepEqual(staticState(),full);
 env.update({distance:1006,time:5},[],1);assert.equal(plans,3,'changed course must rebuild even at the same anchor');env.dispose();
});
test('failed adaptive reed upload invalidates the whole cached causeway chunk',()=>{
 let plans=0;const env=new CausewayEnvironment(new T.Scene(),{},{},(...args)=>{plans++;return rects(...args)}),c=[];
 env.update({distance:300,time:1},c,1);const before=Array.from(env.reeds.mesh.instanceMatrix.array.slice(0,env.reeds.mesh.count*16)),stats={...env.stats};
 const marker=new Error('interrupted adaptive reeds'),set=env.reeds.mesh.setMatrixAt;let calls=0;
 env.reeds.mesh.setMatrixAt=function(...args){set.apply(this,args);if(++calls===2)throw marker;};
 try{assert.throws(()=>env.update({distance:300,time:2},c,.44),error=>error===marker);}finally{env.reeds.mesh.setMatrixAt=set;}
 assert.equal(env.course,null);assert.equal(env.anchor,null);assert.equal(env.tier,null);assert.deepEqual(env.stats,{});assert.equal(plans,1);
 env.update({distance:300,time:3},c,1);assert.equal(plans,2);assert.deepEqual(Array.from(env.reeds.mesh.instanceMatrix.array.slice(0,env.reeds.mesh.count*16)),before);assert.deepEqual(env.stats,stats);env.dispose();
});
