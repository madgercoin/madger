import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {RiverScene} from '../public/blackroot/river-scene.mjs';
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
