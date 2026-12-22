import test,{after} from 'node:test';
import './test-causeway-owner.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import ts from 'typescript';
import * as THREE from '../public/blackroot/vendor/build/three.module.js';
import {CausewayEnvironment,CAUSEWAY_VERTEX_LIMIT,causewayFloor} from '../public/blackroot/causeway-environment.mjs';
import {MadgerHero,sampleFootGait} from '../public/blackroot/madger-hero.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-causeway-view-'));after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards'])fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(new URL('../src/game/expedition/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const require=createRequire(import.meta.url),B=require(path.join(dir,'transit-boards.js')),G=require(path.join(dir,'core.js'));
const board={id:'way02-raised-causeway',revision:1},course=seed=>B.buildTransitCourse(seed,board),make=()=>new CausewayEnvironment(new THREE.Scene(),{},{},B.causewaySurfaceRects);

test('actual causeway mesh is finite, bounded and uses the exact cut-pavement rectangles',()=>{
 const env=make(),attributes={...env.roadGeometry.attributes},geometryCount=env.geometries.size,materialCount=env.materials.size;
 for(let seed=0;seed<6;seed++)for(let distance=0;distance<=1080;distance+=12){
  const c=course(seed),before=JSON.stringify(c);env.update({distance,time:distance/12},c,seed%2?1:.44);
  assert.equal(JSON.stringify(c),before,'presentation changed deterministic course');
  const anchor=Math.floor(distance/6)*6,rects=B.causewaySurfaceRects(c,anchor-18,anchor+150);
  assert.equal(env.roadGeometry.drawRange.count,rects.length*6);assert(env.roadGeometry.drawRange.count<=CAUSEWAY_VERTEX_LIMIT);
  const p=env.roadGeometry.attributes.position;
  for(let i=0;i<p.count&&i<env.roadGeometry.drawRange.count;i++)assert([p.getX(i),p.getY(i),p.getZ(i)].every(Number.isFinite));
  for(const batch of env.batches)assert(batch.mesh.count<=batch.capacity);
  assert.equal(env.geometries.size,geometryCount);assert.equal(env.materials.size,materialCount);
  for(const key of Object.keys(attributes))assert.equal(env.roadGeometry.attributes[key],attributes[key],'streaming replaced GPU attribute ownership');
 }
 env.dispose();
});
test('each generated top-surface triangle stays outside the actual gap footprint',()=>{
 const env=make(),c=course(17),gap=c.find(i=>i.kind==='gap'),anchor=Math.floor(gap.d/6)*6;env.update({distance:gap.d,time:1},c,1);
 const p=env.roadGeometry.attributes.position,curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
 for(let i=0;i<env.roadGeometry.drawRange.count;i+=3){
  const d=(3*anchor-p.getZ(i)-p.getZ(i+1)-p.getZ(i+2))/3;
  const x=(p.getX(i)-curve(anchor-p.getZ(i))+p.getX(i+1)-curve(anchor-p.getZ(i+1))+p.getX(i+2)-curve(anchor-p.getZ(i+2)))/3;
  assert(!c.some(item=>item.kind==='gap'&&Math.abs(item.d-d)<1.55-1e-5&&Math.abs(item.lane*2.15-x)<.82-1e-5),'solid pavement covers a gap');
 }
 env.dispose();
});
test('staged terracotta roof faces point outward so the visible slopes are not backface-culled',()=>{
 const env=make(),g=env.roofs.mesh.geometry,p=g.attributes.position,n=g.attributes.normal;
 for(let i=0;i<p.count;i+=3){
  const cx=(p.getX(i)+p.getX(i+1)+p.getX(i+2))/3,cy=(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3,cz=(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3;
  assert(cx*n.getX(i)+(cy-.25)*n.getY(i)+cz*n.getZ(i)>0,'roof face points into its enclosed volume');
 }
 env.dispose();
});
test('adaptive scenery changes decorative reeds but preserves every road/gap and high-bank cue',()=>{
 const env=make(),c=course(5),capture=()=>Array.from(env.roadGeometry.attributes.position.array.slice(0,env.roadGeometry.drawRange.count*3));
 env.update({distance:1000,time:2},c,1);const full=capture(),reeds=env.reeds.mesh.count;assert(env.stats.stagedReedbankHouses>0);
 env.update({distance:1000,time:3},c,.44);assert.deepEqual(capture(),full);assert(env.reeds.mesh.count<reeds);assert(env.stats.stagedReedbankHouses>0);
 env.update({distance:40,time:0},c,1);assert.equal(env.stats.stagedReedbankHouses,0);assert(env.timber.mesh.count>0);env.dispose();
});
test('the unchanged authored hero contacts the same causeway surface as hazards and companions',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0,null,(s,d)=>causewayFloor(d)+.33);
 for(const d of [0,28,180,410,720,980,1080]){
  const s={...G.freshOvergrownExpedition(17,'ground'),transitBoard:board,mode:'running',distance:d,speed:12,time:d/12};hero.update(s,s.time,true);
  assert(Math.abs(hero.root.position.y-causewayFloor(d))<1e-10);
  for(let i=0;i<2;i++)if(sampleFootGait(d,i*.5).contact){const p=hero.feet[i].getWorldPosition(new THREE.Vector3());assert(Math.abs(p.y-.125-causewayFloor(d))<.002,'planted paw lost the actual road height');}
  assert.equal(hero.lastPose.meshCount,hero.meshCount);assert.equal(hero.lastPose.clawsPerPaw,5);
 }
 hero.dispose();
});
test('environment disposal owns each resource once and never disposes borrowed PBR textures',()=>{
 const texture=new THREE.Texture(),env=new CausewayEnvironment(new THREE.Scene(),{map:texture},{map:texture},B.causewaySurfaceRects);let textureDisposals=0;texture.addEventListener('dispose',()=>textureDisposals++);
 env.update({distance:1000,time:1},course(9));const counts=new Map();
 for(const r of [...env.geometries,...env.materials]){counts.set(r,0);r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));}
 env.dispose();env.dispose();assert.equal(env.root.parent,null);assert.equal(env.course,null);assert.equal(textureDisposals,0);for(const n of counts.values())assert.equal(n,1);
 texture.dispose();
});
test('the actual renderer selects the river environment and hides unrelated forest/cavern/ruin surfaces',async()=>{
 const oldWindow=globalThis.window;globalThis.window={};let ForestRenderer;
 try{({ForestRenderer}=await import('../public/blackroot/renderer.mjs'));}finally{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}
 const scene=new THREE.Scene();scene.fog=new THREE.FogExp2('#abc',.01);scene.background=new THREE.Color('#abc');
 const env=new CausewayEnvironment(scene,{},{},B.causewaySurfaceRects),run={...G.freshOvergrownExpedition(7,'river'),transitBoard:board,mode:'running',distance:400};
 const calls=[],renderer=Object.assign(Object.create(ForestRenderer.prototype),{
  run,course:course(7),causeway:env,scene,terrain:{visible:true},trees:{count:12},shafts:{count:4},scanBatches:[{mesh:{count:17}}],sceneryQuality:1,
  cavernVault:{update:s=>{assert.equal(s.route,'main');calls.push('cavern-hidden');}},ruins:{update:s=>{assert.equal(s.route,'main');calls.push('ruins-hidden');}},
  backdrop:{update:()=>calls.push('sky'),hills:{count:10},stats:{landforms:10}},
  hemi:{intensity:0},sun:{intensity:0,position:new THREE.Vector3(),target:{position:new THREE.Vector3()}},fill:{position:new THREE.Vector3(),color:new THREE.Color()},gpu:{toneMappingExposure:0},stats:{},
 });
 renderer.scans(run.distance);assert.equal(env.root.visible,true);assert.equal(renderer.terrain.visible,false);assert.equal(renderer.trees.count,0);assert.equal(renderer.scanBatches[0].mesh.count,0);assert.equal(renderer.backdrop.hills.count,0);
 assert.deepEqual(renderer.stats.transitBoard,board);assert.equal(renderer.stats.biome,'river');assert.equal(renderer.stats.terrainMaterial,'causeway-stone');assert.deepEqual(calls,['cavern-hidden','ruins-hidden','sky']);assert(env.stats.pavementTriangles>0);env.dispose();
});
