import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CanalRoadEnvironment} from '../public/blackroot/canal-road-environment.mjs';
import {CANAL_CHANNEL_VERTEX_LIMIT} from '../public/blackroot/canal-road-channel.mjs';
const palette=Object.fromEntries(['departure','service','staging','arrival'].map(section=>[section,{road:'#97816a',verge:'#78855c'}]));
const board={id:'way04-canal-service-road',revision:1};
const run=(distance,seed=0)=>({distance,seed,transitBoard:board});
// Deliberately controlled planner fixture: the real environment and real
// Three buffers run, but this does not exercise actual collision planning.
const plan=(seed,board,from,to)=>{
 const surface=[];for(const [section,start,end] of [['departure',0,180],['service',180,590],['staging',590,770],['arrival',770,1080]]){
  const lo=Math.max(start,from),hi=Math.min(end,to);if(hi>lo)surface.push({from:lo,to:hi,minX:-3.25,maxX:3.25,section,material:section==='service'||section==='staging'?'packed-earth':'compacted-gravel'});
 }
 return {surface,details:[]};
};
const full=(g)=>Array.from(g.attributes.position.array.slice(0,g.drawRange.count*3));
test('actual road owner retains physical pavement, shares channel buffers on tier changes and clears on exit',()=>{
 const scene=new T.Scene(),texture=new T.Texture();let calls=0;
 const env=new CanalRoadEnvironment(scene,{map:texture},{},(...args)=>{calls++;return plan(...args);},palette);
 const g=env.channelGeometry,attributes={...g.attributes},materials=[...env.materials],geometries=[...env.geometries];
 assert.equal(env.channel.material[0].transparent,false);assert.equal(env.channel.material[0].map,null);assert.equal(env.channel.material[1],env.road.material[0]);
 env.update(run(300),1);assert(env.channel.visible);assert(env.stats.channelTriangles>0);assert.equal(g.drawRange.count/3,env.stats.channelTriangles);
 const road=full(env.roadGeometry),water=full(g),versions=Object.values(attributes).map(x=>x.version);
 for(let i=0;i<20;i++){env.update(run(300.5),i%2?.4:1);assert.equal(calls,1);assert.deepEqual(full(env.roadGeometry),road);assert.deepEqual(full(g),water);assert.deepEqual(Object.values(attributes).map(x=>x.version),versions);}
 env.update(run(646),1);assert(!env.channel.visible);assert.equal(g.drawRange.count,0);assert.equal(env.stats.channelTriangles,0);
 env.update(run(300),1);assert.deepEqual(full(g),water);assert.deepEqual(full(env.roadGeometry),road);
 for(let d=0;d<=1080;d+=6){env.update(run(d),.4);assert.equal(env.channelGeometry,g);assert(g.drawRange.count<=CANAL_CHANNEL_VERTEX_LIMIT);assert.deepEqual([...env.materials],materials);assert.deepEqual([...env.geometries],geometries);}
 let borrowed=0;texture.addEventListener('dispose',()=>borrowed++);const resources=[...materials,...geometries,...env.batches.map(b=>b.mesh)],counts=new Map(resources.map(x=>[x,0]));for(const x of resources)x.addEventListener('dispose',()=>counts.set(x,counts.get(x)+1));
 env.dispose();env.dispose();assert.equal(scene.children.length,0);assert.equal(borrowed,0);assert.equal(resources.length,14);assert([...counts.values()].every(n=>n===1));texture.dispose();
});

test('channel creation and disposal faults retire every allocated Three resource once',()=>{
 for(const fault of ['channel-before','channel-after','channel-geometry','channel-material']){
  const scene=new T.Scene(),texture=new T.Texture(),marker=new Error(fault),counts=new Map();
  const prototypes=[T.InstancedMesh.prototype,T.BufferGeometry.prototype,T.Material.prototype],originals=prototypes.map(p=>p.dispose),add=T.Group.prototype.add;
  prototypes.forEach((p,i)=>p.dispose=function(){counts.set(this,(counts.get(this)||0)+1);return originals[i].call(this);});
  T.Group.prototype.add=function(...objects){const channel=objects[0]?.name==='CANAL_SERVICE_CHANNEL';if(channel&&fault==='channel-before')throw marker;const result=add.apply(this,objects);if(channel&&fault==='channel-after')throw marker;return result;};
  try{
   if(fault.startsWith('channel-')&&['channel-before','channel-after'].includes(fault))assert.throws(()=>new CanalRoadEnvironment(scene,{map:texture},{},plan,palette),e=>e===marker);
   else{const env=new CanalRoadEnvironment(scene,{map:texture},{},plan,palette),resource=fault==='channel-geometry'?env.channelGeometry:env.channel.material[0];resource.addEventListener('dispose',()=>{throw marker;});assert.throws(()=>env.dispose(),e=>e===marker);env.dispose();}
   assert.equal(scene.children.length,0);assert.equal(counts.size,14);assert([...counts.values()].every(n=>n===1));assert(!counts.has(texture));
  }finally{T.Group.prototype.add=add;prototypes.forEach((p,i)=>p.dispose=originals[i]);texture.dispose();}
 }
});
