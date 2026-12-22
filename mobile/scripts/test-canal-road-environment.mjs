import test,{after} from 'node:test';
import './test-canal-road-channel.mjs';
import './test-canal-channel-owner.mjs';
import './test-canal-road-cache-recovery.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import ts from 'typescript';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CanalRoadEnvironment,CANAL_ROAD_VERTEX_LIMIT,canalRoadFloor,weldCanalRoadSurface} from '../public/blackroot/canal-road-environment.mjs';
import {CausewayEnvironment} from '../public/blackroot/causeway-environment.mjs';
import {MadgerHero,sampleFootGait} from '../public/blackroot/madger-hero.mjs';
import {legacyCharacters} from '../public/blackroot/characters.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way04-environment-'));after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','canal-road-visual-plan'])
 fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(new URL('../src/game/expedition/'+name+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const require=createRequire(import.meta.url),G=require(path.join(dir,'core.js')),B=require(path.join(dir,'transit-boards.js')),V=require(path.join(dir,'canal-road-visual-plan.js'));
const board={id:'way04-canal-service-road',revision:1},curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
const run=(distance=100,seed=0)=>({...G.freshOvergrownExpedition(seed,'canal-render'),transitBoard:board,mode:'running',distance});
const make=(plan=V.planCanalRoadVisuals)=>new CanalRoadEnvironment(new T.Scene(),{},{},plan,V.CANAL_ROAD_PALETTE);
const positions=env=>Array.from(env.roadGeometry.attributes.position.array.slice(0,env.roadGeometry.drawRange.count*3));

test('actual bounded road buffers match the versioned planner across both layouts and all sections',()=>{
 const env=make(),attributes={...env.roadGeometry.attributes},geometryCount=env.geometries.size,materialCount=env.materials.size;
 for(const seed of [0,0x80000000])for(let distance=0;distance<=1080;distance+=12){
  const s=run(distance,seed),before=JSON.stringify(s),anchor=Math.floor(distance/6)*6;
  env.update(s,1);assert.equal(JSON.stringify(s),before);
  assert.equal(env.channel.visible,anchor+102>180&&anchor-18<590);assert.equal(env.channelGeometry.drawRange.count,env.stats.channelTriangles*3);
  const plan=V.planCanalRoadVisuals(seed,board,anchor-18,anchor+102,'full');
  assert.equal(env.roadGeometry.drawRange.count,weldCanalRoadSurface(plan.surface).length*6);assert.equal(env.stats.sourceSurfaceRects,plan.surface.length);assert.equal(env.stats.surfaceRects*6,env.roadGeometry.drawRange.count);assert(env.roadGeometry.drawRange.count<=CANAL_ROAD_VERTEX_LIMIT);
  assert(env.roadGeometry.groups.length<=2);assert.equal(env.roadGeometry.groups.reduce((n,g)=>n+g.count,0),env.roadGeometry.drawRange.count);
  for(const [name,a] of Object.entries(attributes)){assert.equal(env.roadGeometry.attributes[name],a);assert(Array.from(a.array.slice(0,env.roadGeometry.drawRange.count*a.itemSize)).every(Number.isFinite));}
  assert.equal(env.geometries.size,geometryCount);assert.equal(env.materials.size,materialCount);
  for(const b of env.batches)assert(b.mesh.count<=b.capacity);
  assert.equal(env.posts.mesh.count,plan.details.filter(d=>d.kind!=='verge-stone').length);
  assert.equal(env.stones.mesh.count,plan.details.filter(d=>d.kind==='verge-stone').length);
 }
 env.dispose();
});


test('curved canal pavement has common edge subdivisions without covering a physical hole',()=>{
 const mismatch=rs=>{
  let n=0;
  for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++){
   const a=rs[i],b=rs[j];
   if(a.section===b.section&&(a.maxX===b.minX||b.maxX===a.minX)&&Math.min(a.to,b.to)-Math.max(a.from,b.from)>1e-8&&
    (Math.abs(a.from-b.from)>1e-8||Math.abs(a.to-b.to)>1e-8))n++;
  }
  return n;
 };
 const area=rs=>rs.reduce((n,r)=>n+(r.maxX-r.minX)*(r.to-r.from),0);
 const identity=(rs,x,d)=>rs.filter(r=>r.from<d&&r.to>d&&r.minX<x&&r.maxX>x).map(r=>r.section+'|'+r.material);
 let oldTotal=0,newTotal=0,oldMismatch=0;
 for(const seed of [0,0x80000000])for(let anchor=0;anchor<=1080;anchor+=6){
  const source=V.planCanalRoadVisuals(seed,board,anchor-18,anchor+102).surface,before=JSON.stringify(source);
  const welded=weldCanalRoadSurface(source);
  assert.equal(JSON.stringify(source),before,'must not mutate cached planner output');
  assert.equal(mismatch(welded),0,'unmatched subdivisions create cracks on the curved road');
  assert(Math.abs(area(source)-area(welded))<1e-7);
  assert(welded.length*6<=CANAL_ROAD_VERTEX_LIMIT);
  const ds=[...new Set(source.flatMap(r=>[r.from,r.to]))].sort((a,b)=>a-b);
  const xs=[...new Set(source.flatMap(r=>[r.minX,r.maxX]))].sort((a,b)=>a-b);
  // Every elementary cell in the exact original partition retains its
  // coverage count and material, including both mirrored gap layouts.
  for(let i=1;i<ds.length;i++)for(let j=1;j<xs.length;j++){
   const d=(ds[i]+ds[i-1])/2,x=(xs[j]+xs[j-1])/2;
   if(d===ds[i]||d===ds[i-1])continue;
   assert.deepEqual(identity(welded,x,d),identity(source,x,d));
  }
  oldTotal+=source.length;newTotal+=welded.length;oldMismatch+=mismatch(source);
 }
 assert(oldMismatch>0,'the test must exercise the former nonmatching edges');
 assert(newTotal<oldTotal,'the shared slices should also reduce submitted triangles');
 assert.deepEqual(weldCanalRoadSurface([]),[]);
});

test('every actual top triangle leaves the physical gaps open and the hole bed stays below the road',()=>{
 const env=make();
 for(const seed of [0,0x80000000]){
  const course=B.buildExpeditionCourse(run(0,seed));
  for(const gap of course.filter(i=>i.kind==='gap')){
   env.update(run(gap.d,seed),1);const p=env.roadGeometry.attributes.position,anchor=env.anchor;
   for(let i=0;i<env.roadGeometry.drawRange.count;i+=3){
    const d=(3*anchor-p.getZ(i)-p.getZ(i+1)-p.getZ(i+2))/3;
    const x=(p.getX(i)-curve(anchor-p.getZ(i))+p.getX(i+1)-curve(anchor-p.getZ(i+1))+p.getX(i+2)-curve(anchor-p.getZ(i+2)))/3;
    assert(!course.some(item=>item.kind==='gap'&&Math.abs(item.d-d)<1.55-1e-5&&Math.abs(item.lane*2.15-x)<.82-1e-5));
   }
   const bed=env.bed.geometry.attributes.position;
   for(let i=0;i<env.bed.geometry.drawRange.count;i++)assert(bed.getY(i)<-2.2);
  }
 }
 env.dispose();
});

test('curved gap floor covers pavement edges within a bounded reused strip mesh',()=>{
 const env=make(),geometry=env.bed.geometry,attrs={...geometry.attributes};
 for(const seed of [0,0x80000000])for(let distance=0;distance<=1080;distance+=6){
  env.update(run(distance,seed),1);
  const lo=Math.max(0,env.anchor-18),hi=Math.min(1080,env.anchor+102),count=geometry.drawRange.count;
  assert.equal(env.bed.geometry,geometry);assert.equal(geometry.attributes.position,attrs.position);assert.equal(geometry.attributes.normal,attrs.normal);
  assert.equal(count,Math.ceil((hi-lo)/6)*6);assert(count<=126);assert.equal(env.stats.bedTriangles,count/3);
  const p=attrs.position,n=attrs.normal,road=env.roadGeometry.attributes.position;
  for(let i=0;i<count;i+=6){
   const a=env.anchor-p.getZ(i),b=env.anchor-p.getZ(i+2);
   assert(Math.abs(a-(lo+i))<1e-5);assert(Math.abs(b-Math.min(hi,a+6))<1e-5);
   for(let j=i;j<i+6;j++){
    const d=env.anchor-p.getZ(j);
    assert(Math.abs(p.getY(j)-(canalRoadFloor(d)-2.44))<1e-5);
    assert(Math.abs(Math.abs(p.getX(j)-curve(d))-3.27)<1e-5);
    assert(n.getY(j)>.9999);
   }
  }
  // The bed must cover every road vertex at the same distance, while
  // remaining well below the collision-matched top surface.
  for(let i=0;i<env.roadGeometry.drawRange.count;i++){
   const d=env.anchor-road.getZ(i),j=Math.min(count-6,Math.floor(Math.max(0,d-lo)/6)*6);
   const a=env.anchor-p.getZ(j),b=env.anchor-p.getZ(j+2),t=(d-a)/(b-a);
   const left=p.getX(j)+(p.getX(j+5)-p.getX(j))*t;
   const right=p.getX(j+1)+(p.getX(j+2)-p.getX(j+1))*t;
   const y=p.getY(j)+(p.getY(j+2)-p.getY(j))*t;
   assert(road.getX(i)>=left-1e-5&&road.getX(i)<=right+1e-5);
   assert(road.getY(i)-y>2.2);
  }
 }
 env.dispose();
});

test('same-chunk frames reuse the plan and reduced detail preserves surfaces and required markers',()=>{
 let calls=0;const env=make((...args)=>{calls++;return V.planCanalRoadVisuals(...args);});
 env.update(run(640),1);const full=positions(env),markers=env.posts.mesh.count,geometries=[...env.geometries];assert.equal(calls,1);
 env.update({...run(640.5),time:23,lane:1},1);assert.equal(calls,1);assert.deepEqual(positions(env),full);
 env.update(run(640),.4);assert.equal(calls,1);assert.deepEqual(positions(env),full);assert.equal(env.posts.mesh.count,markers);assert.equal(env.stones.mesh.count,0);assert.deepEqual([...env.geometries],geometries);
 env.update(run(646),.4);assert.equal(calls,2);env.update(run(646,0x80000000),.4);assert.equal(calls,3);
 for(const patch of [{distance:-1},{distance:Infinity},{distance:1081},{seed:2**32},{transitBoard:{...board,revision:2}},{transitBoard:{id:'way02-raised-causeway',revision:1}}])assert.throws(()=>env.update({...run(),...patch}));
 env.dispose();
});

test('generated bridge and fallback scene use the same geometry without calling the planner every frame',()=>{
 const bridge=legacyCharacters(class {});
 assert.deepEqual(bridge.planCanalRoadVisuals(17,board,580,700),V.planCanalRoadVisuals(17,board,580,700));
 assert.deepEqual(bridge.canalRoadPalette,V.CANAL_ROAD_PALETTE);
 const scene=Object.create(bridge.Scene.prototype),shapes=[];scene.renderer={authoredWorld:false,sceneryBudget:2};scene.shape=(...args)=>shapes.push(args);
 const s=run(640,17);scene.canalRoadScenery(s);const cached=scene.canalRoadCache;
 const road=shapes.filter(a=>a[6]===.32);assert.equal(road.length,cached.plan.surface.length);
 scene.canalRoadScenery({...s,distance:640.5});assert.equal(scene.canalRoadCache,cached);
 scene.renderer.sceneryBudget=0;shapes.length=0;scene.canalRoadScenery(s);
 assert.deepEqual(scene.canalRoadCache.plan.surface,cached.plan.surface);assert(scene.canalRoadCache.plan.details.every(d=>d.kind!=='verge-stone'));
 scene.renderer.authoredWorld=true;shapes.length=0;scene.canalRoadScenery(s);assert.equal(shapes.length,0,'fallback must not overdraw the authored road');
});

test('authored Madger feet retain the same main-road height as the canal road and existing physical items',()=>{
 const hero=new MadgerHero(new T.Scene(),()=>0,null,(s,d)=>canalRoadFloor(d)+.33);
 for(const distance of [0,180,358,590,640,770,1000,1080]){
  const s={...run(distance),speed:12,time:distance/12};hero.update(s,s.time,true);
  assert(Math.abs(hero.root.position.y-canalRoadFloor(distance))<1e-10);
  for(let i=0;i<2;i++)if(sampleFootGait(distance,i*.5).contact)assert(Math.abs(hero.feet[i].getWorldPosition(new T.Vector3()).y-.125-canalRoadFloor(distance))<.002);
 }
 hero.dispose();
});

test('renderer explicitly switches WAY04 and WAY02 environments without reusing the wrong destination scenery',async()=>{
 const previous=globalThis.window;globalThis.window={};let ForestRenderer;
 try{({ForestRenderer}=await import('../public/blackroot/renderer.mjs'));}finally{if(previous===undefined)delete globalThis.window;else globalThis.window=previous;}
 const scene=new T.Scene();scene.fog=new T.FogExp2('#abc',.01);scene.background=new T.Color('#abc');
 const canal=new CanalRoadEnvironment(scene,{},{},V.planCanalRoadVisuals,V.CANAL_ROAD_PALETTE),causeway=new CausewayEnvironment(scene,{},{},B.causewaySurfaceRects);
 const renderer=Object.assign(Object.create(ForestRenderer.prototype),{run:run(640),course:B.buildExpeditionCourse(run(640)),canalRoad:canal,causeway,scene,
  terrain:{visible:true},trees:{count:12},shafts:{count:3},scanBatches:[{mesh:{count:9}}],sceneryQuality:1,cavernVault:{update(){}},ruins:{update(){}},backdrop:{update(){},hills:{count:10},stats:{landforms:10}},
  hemi:{},sun:{position:new T.Vector3(),target:{position:new T.Vector3()}},fill:{position:new T.Vector3(),color:new T.Color()},gpu:{},stats:{}});
 renderer.scans(640);assert(canal.root.visible);assert.equal(causeway.root.visible,false);assert.equal(renderer.terrain.visible,false);assert.equal(renderer.scanBatches[0].mesh.count,0);
 assert.equal(renderer.stats.biome,'service-road');assert.equal(renderer.stats.terrainMaterial,'canal-earth-gravel');assert.equal(renderer.stats.causeway,null);assert(renderer.stats.canalRoad.roadTriangles>0);
 renderer.run={...run(640),transitBoard:{id:'way02-raised-causeway',revision:1}};renderer.course=B.buildExpeditionCourse(renderer.run);renderer.scans(640);
 assert(causeway.root.visible);assert.equal(canal.root.visible,false);assert.equal(renderer.stats.canalRoad,null);assert.equal(renderer.stats.terrainMaterial,'causeway-stone');
 const before={canal:canal.root.visible,causeway:causeway.root.visible,terrain:renderer.terrain.visible,stats:JSON.stringify(renderer.stats)};
 const fallback=Object.create(legacyCharacters(class {}).Scene.prototype);let draws=0;
 fallback.renderer={authoredWorld:false,sceneryBudget:2};fallback.shape=()=>draws++;
 for(const id of ['way02-raised-causeway','way04-canal-service-road']){
  const good={id,revision:1};
  for(const malformed of [Object.create(good),Object.assign([],good),{...good,revision:2},{...good,extra:1},Object.defineProperties({extra:1,other:2},{id:{value:id},revision:{value:1}}),null]){
   assert.equal(B.parseTransitBoard(malformed),null);
   renderer.run={...run(),transitBoard:malformed};assert.throws(()=>renderer.scans(100),/Unsupported transit environment/);
   assert.deepEqual({canal:canal.root.visible,causeway:causeway.root.visible,terrain:renderer.terrain.visible,stats:JSON.stringify(renderer.stats)},before);
   assert.throws(()=>fallback.scenery(renderer.run,0,false),/Unsupported transit environment/);assert.equal(draws,0);
  }
 }
 canal.dispose();causeway.dispose();
});

test('each owned resource is disposed once and borrowed texture lifetimes remain with their owner',()=>{
 const texture=new T.Texture(),env=new CanalRoadEnvironment(new T.Scene(),{map:texture},{map:texture},V.planCanalRoadVisuals,V.CANAL_ROAD_PALETTE);let textureDisposals=0;
 texture.addEventListener('dispose',()=>textureDisposals++);env.update(run(640));const counts=new Map();
 for(const item of [...env.materials,...env.geometries,...env.batches.map(b=>b.mesh)]){counts.set(item,0);item.addEventListener('dispose',()=>counts.set(item,counts.get(item)+1));}
 env.dispose();env.dispose();assert.equal(env.root.parent,null);assert.equal(env.plan,null);assert.equal(textureDisposals,0);for(const n of counts.values())assert.equal(n,1);
 texture.dispose();
});

test('fallback cache rejects an unsupported revision before drawing an existing plan',()=>{
 const bridge=legacyCharacters(class {}),scene=Object.create(bridge.Scene.prototype);
 let shapes=0;scene.renderer={authoredWorld:false,sceneryBudget:2};scene.shape=()=>shapes++;
 const s=run(640,17);scene.canalRoadScenery(s);
 const cache=scene.canalRoadCache,drawn=shapes;assert(cache);assert(drawn>0);
 assert.throws(()=>scene.canalRoadScenery({...s,transitBoard:{...board,revision:2}}),/Unsupported canal road revision/);
 assert.equal(scene.canalRoadCache,cache);assert.equal(shapes,drawn,'invalid revision cannot draw cached revision-one surfaces');
});

test('road rebuild evaluates the exact longitudinal profile once per sampled distance',()=>{
 const anchor=640-640%6,seed=0x80000000;
 const plan=V.planCanalRoadVisuals(seed,board,anchor-18,anchor+102,'full');
 const samples=new Set(weldCanalRoadSurface(plan.surface).flatMap(r=>[r.from,r.to]));
 for(const d of plan.details)samples.add(d.distance);
 for(let a=anchor-18;a<anchor+102;a+=6){const b=Math.min(anchor+102,a+6);samples.add(a);samples.add(b);samples.add((a+b)/2);}
 const env=make(()=>plan),original=Math.cos;let calls=0;
 try{
  Math.cos=(x)=>{calls++;return original(x);};
  env.update(run(640,seed),1);
 }finally{Math.cos=original;env.dispose();}
 assert.equal(calls,samples.size,'each distinct longitudinal profile should be sampled only once');
});

test('same-chunk quality transitions upload only optional stones, preserving required road geometry',()=>{
 const env=make(),s=run(640,0x80000000);
 env.update(s,1);
 const attrs=[...Object.values(env.roadGeometry.attributes),...Object.values(env.bedGeometry.attributes),
  env.banks.mesh.instanceMatrix,env.banks.mesh.instanceColor,env.posts.mesh.instanceMatrix,env.posts.mesh.instanceColor];
 const versions=attrs.map(a=>a.version),originalStones=Array.from(env.stones.mesh.instanceMatrix.array.slice(0,env.stones.mesh.count*16));
 const originalStats={...env.stats},stoneCount=env.stones.mesh.count;
 assert(stoneCount>0);
 for(let i=0;i<12;i++){
  env.update({...s,distance:640.5},.4);
  assert.deepEqual(attrs.map(a=>a.version),versions);
  assert.equal(env.stones.mesh.count,0);
  assert.equal(env.stats.instances,originalStats.instances-stoneCount);
  env.update(s,1);
  assert.deepEqual(attrs.map(a=>a.version),versions);
  assert.deepEqual(env.stats,originalStats);
  assert.deepEqual(Array.from(env.stones.mesh.instanceMatrix.array.slice(0,stoneCount*16)),originalStones);
 }
 env.update(run(646,0x80000000),.4);
 assert(attrs.some((a,i)=>a.version!==versions[i]),'new chunk must rebuild physical geometry');
 env.update(run(640,0x80000000),.4);env.update(s,1);
 assert.deepEqual(Array.from(env.stones.mesh.instanceMatrix.array.slice(0,stoneCount*16)),originalStones);
 env.dispose();assert.equal(env.optionalStones.length,0);
});

test('both WAY04 render paths reject malformed cached descriptors before touching existing geometry',()=>{
 const env=make(),bridge=legacyCharacters(class {}),scene=Object.create(bridge.Scene.prototype);
 let draws=0;scene.renderer={authoredWorld:false,sceneryBudget:2};scene.shape=()=>draws++;
 const s=run(1080,17);env.update(s);scene.canalRoadScenery(s);
 const cache=scene.canalRoadCache,anchor=env.anchor,pos=env.root.position.toArray(),drawn=draws;
 const versions=Object.values(env.roadGeometry.attributes).map(a=>a.version);
 for(const patch of [
  {transitBoard:{...board,extra:true}},
  {transitBoard:Object.create(board)},
  {transitBoard:Object.assign(Object.create({id:board.id}),{revision:1})},
  {transitBoard:Object.assign([],board)},
  {transitBoard:Object.defineProperties({extra:1,other:2},{id:{value:board.id},revision:{value:1}})},
  {transitBoard:{...board,revision:2}},
  {distance:1080.1},{seed:-1},{seed:2**32},{seed:NaN}
 ]){
  assert.throws(()=>env.update({...s,...patch}),/Unsupported canal road/);
  assert.throws(()=>scene.canalRoadScenery({...s,...patch}),/Unsupported canal road/);
  assert.equal(scene.canalRoadCache,cache);assert.equal(draws,drawn);
  assert.equal(env.anchor,anchor);assert.deepEqual(env.root.position.toArray(),pos);
  assert.deepEqual(Object.values(env.roadGeometry.attributes).map(a=>a.version),versions);
 }
 // A new but valid descriptor on the same anchor retains the reviewed cache.
 env.update({...s,transitBoard:{...board}});scene.canalRoadScenery({...s,transitBoard:{...board}});
 assert.equal(scene.canalRoadCache,cache);assert(draws>drawn);
 assert.deepEqual(Object.values(env.roadGeometry.attributes).map(a=>a.version),versions);
 env.dispose();
});

test('WAY04 construction and retirement are transactional even when scene or GPU listeners fail',()=>{
 const cases=['normal','batch-before','batch-after','road-before','bed-after','root-before','root-after','root-after-cleanup','dispose-detach','dispose-batch','dispose-geometry','dispose-material','dispose-multiple'];
 let completeCount;
 for(const fault of cases){
  const scene=new T.Scene(),other=new T.Group(),texture=new T.Texture();scene.add(other);
  const counts=new Map(),marker=new Error(fault),secondary=new Error('cleanup');
  const prototypes=[T.InstancedMesh.prototype,T.BufferGeometry.prototype,T.Material.prototype];
  const originals=prototypes.map(p=>p.dispose),groupAdd=T.Group.prototype.add,sceneAdd=scene.add.bind(scene);
  let textureDisposals=0,failedBatch;
  texture.addEventListener('dispose',()=>textureDisposals++);
  prototypes.forEach((p,i)=>p.dispose=function(){
   counts.set(this,(counts.get(this)||0)+1);return originals[i].call(this);
  });
  T.Group.prototype.add=function(...objects){
   const o=objects[0],batch=o?.name==='CANAL_ROAD_OFF_TRACK_VERGES',road=o?.name==='CANAL_ROAD_WITH_PHYSICAL_GAPS',bed=o?.name==='CANAL_ROAD_GAP_BED_BELOW_TRAIL';
   if(batch&&(fault==='batch-before'||fault==='batch-after'))failedBatch=o;
   if(batch&&fault==='batch-before'||road&&fault==='road-before')throw marker;
   const result=groupAdd.apply(this,objects);
   if(batch&&fault==='batch-after'||bed&&fault==='bed-after')throw marker;
   return result;
  };
  scene.add=o=>{
   if(fault==='root-before')throw marker;
   sceneAdd(o);
   if(fault==='root-after-cleanup'){
    o.children[0].addEventListener('dispose',()=>{throw secondary;});
    throw marker;
   }
   if(fault==='root-after')throw marker;
   return scene;
  };
  try{
   if(fault==='normal'||fault.startsWith('dispose-')){
    const env=new CanalRoadEnvironment(scene,{map:texture},{map:texture},V.planCanalRoadVisuals,V.CANAL_ROAD_PALETTE);
    if(fault==='normal'){env.dispose();completeCount=counts.size;assert.equal(completeCount,14);}
    else{
     const fail=()=>{throw marker;};
     if(fault==='dispose-detach'||fault==='dispose-multiple')env.root.addEventListener('removed',fail);
     if(fault==='dispose-batch'||fault==='dispose-multiple')env.batches[0].mesh.addEventListener('dispose',fail);
     if(fault==='dispose-geometry')env.roadGeometry.addEventListener('dispose',fail);
     if(fault==='dispose-material')env.materials.values().next().value.addEventListener('dispose',fail);
     assert.throws(()=>env.dispose(),e=>e===marker);
     assert.equal(counts.size,completeCount);
    }
    env.dispose();assert.equal(env.plan,null);assert.equal(env.palette,null);
   }else{
    assert.throws(()=>new CanalRoadEnvironment(scene,{map:texture},{map:texture},V.planCanalRoadVisuals,V.CANAL_ROAD_PALETTE),e=>e===marker);
    if(failedBatch)assert.equal(counts.get(failedBatch),1);
    const expected=fault.startsWith('batch-')?7:fault==='road-before'?10:fault==='bed-after'?12:completeCount;
    assert.equal(counts.size,expected,'partial allocations not fully retired');
   }
   assert.equal(scene.children.length,1);assert.equal(scene.children[0],other);
   assert.equal(textureDisposals,0);assert([...counts.values()].every(n=>n===1));
  }finally{
   T.Group.prototype.add=groupAdd;prototypes.forEach((p,i)=>p.dispose=originals[i]);texture.dispose();
  }
 }
});
