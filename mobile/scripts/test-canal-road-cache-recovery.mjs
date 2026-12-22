import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CanalRoadEnvironment} from '../public/blackroot/canal-road-environment.mjs';

const board={id:'way04-canal-service-road',revision:1};
const run=(distance,seed=0)=>({distance,seed,transitBoard:board});
const palette=Object.fromEntries(['departure','service','staging','arrival'].map(section=>[section,{road:'#97816a',verge:'#78855c'}]));
// Controlled fixture with different surfaces and stone/marker instances across
// chunk and seed changes. The actual Three buffers and environment run;
// this is not the collision planner or a GPU gameplay acceptance test.
const plan=(seed,board,from,to)=>{
 const surface=[],details=[];
 for(const [section,start,end] of [['departure',0,180],['service',180,590],['staging',590,770],['arrival',770,1080]]){
  const lo=Math.max(start,from),hi=Math.min(end,to);
  if(hi>lo)surface.push({from:lo,to:hi,minX:seed?-2.1:-3.25,maxX:3.25,section,material:section==='service'||section==='staging'?'packed-earth':'compacted-gravel'});
 }
 for(let distance=Math.ceil(Math.max(0,from)/18)*18;distance<Math.min(to,1080);distance+=18){
  details.push({kind:'roadside-post',distance,x:4,width:.2,height:.8,length:.2});
  details.push({kind:'verge-stone',distance,x:-4-(seed?.3:0),width:.5,height:.3,length:.4});
 }
 return {surface,details};
};
const make=()=>{
 let calls=0;
 const env=new CanalRoadEnvironment(new T.Scene(),{},{},(...args)=>{calls++;return plan(...args);},palette);
 return {env,calls:()=>calls};
};
const active=(a,count)=>Array.from(a.array.slice(0,count*a.itemSize));
const snapshot=env=>({
 stats:{...env.stats},position:env.root.position.toArray(),channel:env.channel.visible,bed:env.bed.visible,
 geometry:[env.roadGeometry,env.bedGeometry,env.channelGeometry].map(g=>({draw:{...g.drawRange},groups:g.groups.map(x=>({...x})),attributes:Object.fromEntries(Object.entries(g.attributes).map(([k,a])=>[k,active(a,g.drawRange.count)]))})),
 batches:env.batches.map(b=>({count:b.count,visibleCount:b.mesh.count,matrix:active(b.mesh.instanceMatrix,b.mesh.count),color:b.mesh.instanceColor?active(b.mesh.instanceColor,b.mesh.count):null})),
});
// Throw after the real operation has touched a live buffer. Restore the
// method before the subsequent update, exactly as after a transient failure.
const failAfter=(target,name,marker,when=()=>true)=>{
 const original=target[name];let fired=false;
 target[name]=function(...args){const result=original.apply(this,args);if(!fired&&when(...args)){fired=true;throw marker;}return result;};
 return ()=>{target[name]=original;assert(fired,'fault must actually execute');};
};
for(const fault of ['pavement','gap-bed','channel','bank-upload','marker-upload','stone-upload','seed-change']){
 test(`interrupted ${fault} update cannot reuse overwritten prior viewport`,()=>{
  const {env,calls}=make(),marker=new Error(fault),original=run(300),next=fault==='seed-change'?run(300,1):run(480);
  try{
   env.update(original,1);const before=snapshot(env),resources=[...env.geometries,...env.materials,...env.batches.map(b=>b.mesh)];
   const target=fault==='pavement'||fault==='seed-change'?env.roadGeometry.attributes.position:fault==='gap-bed'?env.bedGeometry.attributes.position:fault==='channel'?env.channelGeometry.attributes.position:env;
   const batch=fault==='bank-upload'?env.banks:fault==='marker-upload'?env.posts:env.stones;
   const undo=target===env?failAfter(env,'uploadBatch',marker,b=>b===batch):failAfter(target,'setXYZ',marker,i=>i===2);
   try{assert.throws(()=>env.update(next,1),e=>e===marker);}finally{undo();}
   env.update(original,1);
   assert.equal(calls(),3,'must rebuild the previously valid viewport, not hit its stale cache');
   assert.deepEqual(snapshot(env),before);
   assert.deepEqual([...env.geometries,...env.materials,...env.batches.map(b=>b.mesh)],resources);
   env.update(original,1);assert.equal(calls(),3,'successful rebuild restores the fast path');
   env.update(next,1);
   const fresh=make().env;try{fresh.update(next,1);assert.deepEqual(snapshot(env),snapshot(fresh));}finally{fresh.dispose();}
  }finally{env.dispose();}
 });
}
for(const [beforeTier,nextTier] of [[1,.4],[.4,1]]){
 test(`interrupted tier ${beforeTier} to ${nextTier} restores complete prior detail`,()=>{
  const {env,calls}=make(),marker=new Error('stone upload'),s=run(300);
  try{
   env.update(s,beforeTier);const before=snapshot(env);
   const undo=failAfter(env,'uploadBatch',marker,b=>b===env.stones);
   try{assert.throws(()=>env.update(s,nextTier),e=>e===marker);}finally{undo();}
   env.update(s,beforeTier);assert.deepEqual(snapshot(env),before);
   const recoveredCalls=calls(),versions=Object.values(env.roadGeometry.attributes).map(a=>a.version);
   env.update(s,nextTier);env.update(s,beforeTier);
   assert.equal(calls(),recoveredCalls,'successful tier toggles must not replan');
   assert.deepEqual(Object.values(env.roadGeometry.attributes).map(a=>a.version),versions);
   assert.deepEqual(snapshot(env),before);
  }finally{env.dispose();}
 });
}
