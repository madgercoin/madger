import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {RiverScene} from '../public/blackroot/river-scene.mjs';
import {riverStickInput,riverHelmReadout} from '../public/blackroot/river-voyage.mjs';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-river-scene-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const out=join(dir,'river.cjs');writeFileSync(out,ts.transpileModule(readFileSync(new URL('../src/game/expedition/river.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const P=require(out),W=P.WAY03_RIVER;
test('physical channel vertices and marked berth use the exact physics geometry',()=>{
 const scene=new RiverScene(new T.Scene(),P,1),p=scene.channel.geometry.attributes.position,n=scene.channel.geometry.attributes.normal;
 for(let d=0;d<=W.length;d++){const c=P.riverChannel(d);assert(Math.abs(p.getX(2*d)-(c.centre-c.halfWidth))<1e-6);assert(Math.abs(p.getX(2*d+1)-(c.centre+c.halfWidth))<1e-6);assert.equal(p.getZ(2*d),-d);assert(n.getY(2*d)>.99);}
 assert.equal(scene.berth.position.x,W.berthX);assert.equal(scene.berth.position.z,-(W.berthStart+W.berthEnd)/2);
 scene.dispose();
});
test('vessel, camera and obstacles follow continuous state; recovery is exact and presentation cannot mutate it',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29),course=P.riverObstacles(29);
 for(let i=0;i<1200;i++){P.stepRiver(s,{steer:Math.sin(i/300)*.07,throttle:.7},course);if(i%100!==0)continue;const before=JSON.stringify(s);scene.update(s,.48);assert.equal(JSON.stringify(s),before);assert.equal(scene.vessel.position.x,s.x);assert.equal(scene.vessel.position.z,-s.distance);assert.equal(scene.vessel.rotation.y,-s.heading);
 for(const item of course){const p=P.riverObstaclePose(item,s.tick),m=scene.hazards.get(item.id);assert.equal(m.position.x,p.x);assert.equal(m.position.z,-p.d);assert.equal(m.visible,!s.used.includes(item.id));}
 const recovered=P.restoreRiver(s);assert(recovered);const camera=scene.camera.position.toArray(),rotation=scene.camera.quaternion.toArray();scene.update(recovered,.48);assert.deepEqual(scene.camera.position.toArray(),camera);assert.deepEqual(scene.camera.quaternion.toArray(),rotation);}
 assert.throws(()=>scene.update(P.freshRiver(30)),/identity/);scene.dispose();
});
test('scene reuses resources and original hero; all owned resources are disposed exactly once',()=>{
 const parent=new T.Scene(),scene=new RiverScene(parent,P,9),s=P.freshRiver(9);
 assert.equal(scene.hero.lastPose.faceTechnique,'modeled-3d');assert.equal(scene.hero.lastPose.clawsPerPaw,5);
 const counts=new Map(),resources=[...scene.geometries,...scene.materials];for(const r of resources){counts.set(r,0);r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));}
 const initial=scene.root.children.length;for(let i=0;i<100;i++)scene.update(s);assert.equal(scene.root.children.length,initial);assert.equal(scene.geometries.size+scene.materials.size,resources.length);scene.dispose();scene.dispose();assert.equal(parent.children.length,0);assert([...counts.values()].every(x=>x===1));
});

test('bank instances are deterministic, bounded and stay outside the channel and berth',()=>{
 const a=new RiverScene(new T.Scene(),P,42),b=new RiverScene(new T.Scene(),P,42),c=new RiverScene(new T.Scene(),P,43);
 assert(a.bankBatches.length>30&&a.bankBatches.length<=45);
 let different=false,total=0;const m=new T.Matrix4(),position=new T.Vector3(),scale=new T.Vector3(),rotation=new T.Quaternion();
 for(const [i,batch] of a.bankBatches.entries()){
  assert(batch.isInstancedMesh&&batch.boundingSphere.radius<32);
  assert.deepEqual(batch.instanceMatrix.array,b.bankBatches[i].instanceMatrix.array);
  if(batch.instanceMatrix.array.some((v,j)=>v!==c.bankBatches[i].instanceMatrix.array[j]))different=true;
  for(let j=0;j<batch.count;j++){
   batch.getMatrixAt(j,m);m.decompose(position,rotation,scale);const d=-position.z,channel=P.riverChannel(d);
   assert(d<W.berthStart-6);
   assert(Math.abs(position.x-channel.centre)>channel.halfWidth+1.5);
   total++;
  }
 }
 assert(different&&total<2400&&total>1000);
 const disposed=new Map(a.bankBatches.map(x=>[x,0]));for(const x of disposed.keys())x.addEventListener('dispose',()=>disposed.set(x,disposed.get(x)+1));
 a.dispose();a.dispose();assert([...disposed.values()].every(x=>x===1));b.dispose();c.dispose();
});
test('water shader uses physical bank coordinates and the exact simulation clock',()=>{
 const scene=new RiverScene(new T.Scene(),P,9),uv=scene.channel.geometry.attributes.uv,s=P.freshRiver(9);
 for(let d=0;d<=W.length;d++){assert.equal(uv.getX(2*d),0);assert.equal(uv.getX(2*d+1),1);}
 const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};scene.channel.material.onBeforeCompile(shader);
 assert.match(shader.vertexShader,/vRiverAcross=uv.x/);assert.match(shader.fragmentShader,/edgeDist/);
 for(let i=0;i<120;i++)P.stepRiver(s,{steer:0,throttle:1},P.riverObstacles(9));scene.update(s);
 assert.equal(shader.uniforms.uRiverTime.value,s.tick*W.step);scene.dispose();
});

test('spawn water continues behind the boat without extending the physical course',()=>{
 const scene=new RiverScene(new T.Scene(),P,4),p=scene.spawnWater.geometry.attributes.position,main=scene.channel.geometry.attributes.position;
 assert.equal(p.getZ(0),18);assert.equal(p.getZ(p.count-2),main.getZ(0));assert.equal(p.getX(p.count-2),main.getX(0));assert.equal(p.getX(p.count-1),main.getX(1));
 assert.equal(P.freshRiver(4).distance,0);assert.equal(main.count,2*(W.length+1));scene.dispose();
});

test('proportional helm has independent bounded axes, a neutral dead zone and invalid-input recovery',()=>{
 const rect={left:10,top:20,width:200,height:100};
 assert.deepEqual(riverStickInput(110,70,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(115,72,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(300,-100,rect),{steer:1,throttle:1});
 assert.deepEqual(riverStickInput(-100,300,rect),{steer:-1,throttle:-1});
 const partial=riverStickInput(135,45,rect);
 assert(partial.steer>0&&partial.steer<.25&&partial.throttle>.4&&partial.throttle<.5);
 assert.deepEqual(riverStickInput(NaN,45,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(135,45,{...rect,width:0}),{steer:0,throttle:0});
});
test('helm readout follows exact current, centre and berth without changing simulation state',()=>{
 const s=P.freshRiver(29);s.distance=160;s.x=P.riverChannel(160).centre+.25;s.vx=-.2;
 const prior=JSON.stringify(s),h=riverHelmReadout(P,s);
 assert(!h.approaching);assert(Math.abs(h.offset-.25)<1e-9);assert.equal(h.current,P.riverChannel(160).current);assert.equal(h.drift,-.2);assert.equal(JSON.stringify(s),prior);
 s.distance=711;s.x=W.berthX-.2;const b=riverHelmReadout(P,s);assert(b.approaching);assert(Math.abs(b.offset+.2)<1e-9);assert.equal(b.remaining,0);
});
