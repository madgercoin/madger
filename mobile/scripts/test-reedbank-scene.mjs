import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createSettlementPositionCheckpoint} from '../public/blackroot/hub-layout.mjs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createReedbankLayout,reedbankRadius} from '../public/blackroot/reedbank-layout.mjs';
// These imports exercise the real geometry without a DOM, WebGL renderer,
// generated game state, a browser or an emulator session.
const oldWindow=globalThis.window;globalThis.window={};
const {buildReedbankKitchen,updateReedbankBasket,batchReedbankRigidParts,createReedbankCutaway,retireReedbankBatchSources,prepareReedbankStaticTransforms}=await import('../public/blackroot/reedbank-scene.mjs');
if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
const source=JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/reedbank-kitchen-3.1.json',import.meta.url))),layout=createReedbankLayout(source);
function build(){const scene=new T.Scene(),materials={};for(const key of ['floor','closedFloor','plaster','cutaway','door','wood','cover','basket','weave','clay','token','iron','marker'])materials[key]=new T.MeshStandardMaterial({color:0xabcdef,transparent:key==='cutaway',opacity:key==='cutaway'?.12:1,depthWrite:key!=='cutaway'});return {scene,materials,kitchen:buildReedbankKitchen(scene,layout,materials)};}
function dispose({scene,materials}){const geometry=new Set(),material=new Set(Object.values(materials));scene.traverse(o=>{if(o.geometry)geometry.add(o.geometry);if(o.material)material.add(o.material);});geometry.forEach(g=>g.dispose());material.forEach(m=>m.dispose());}
function vertices(object,visibleOnly=false){const out=[];object.updateMatrixWorld(true);(visibleOnly?object.traverseVisible.bind(object):object.traverse.bind(object))(o=>{if(!o.isMesh)return;const attr=o.geometry.attributes.position;for(let i=0;i<attr.count;i++)out.push(new T.Vector3().fromBufferAttribute(attr,i).applyMatrix4(o.matrixWorld));});return out;}
test('all eight source furnishings render at their exact original centers and inside their source placement envelopes',()=>{
 const built=build();try{assert.equal(built.kitchen.props.size,8);for(const prop of layout.furnishings){const object=built.kitchen.props.get(prop.id),[x,n,h]=prop.world_center_m;assert.deepEqual(object.position.toArray(),[x,h,-n]);assert.deepEqual(object.userData.sourceCenter,prop.world_center_m);const points=vertices(object,true);assert(points.length>0);for(const p of points){assert(Math.abs(p.x-x)<=prop.width_m/2+1e-6,prop.id+' x');assert(Math.abs(p.z+n)<=prop.depth_m/2+1e-6,prop.id+' north');assert(Math.abs(p.y-h)<=prop.height_m/2+1e-6,prop.id+' height');}const box=new T.Box3().setFromPoints(points);assert(Math.abs(box.min.y-2.4)<1e-6,prop.id+' must sit at the raised datum');}}
 finally{dispose(built);}
});
test('visible compact basket geometry is fully enclosed by the carried collision clearance at all headings',()=>{
 const built=build();try{const original=built.kitchen.basket;for(const stage of [2,3])for(let angle=0;angle<2*Math.PI;angle+=Math.PI/12){const s={x:-120,n:-6,heading:angle};updateReedbankBasket(built.kitchen,s,stage);assert.equal(built.kitchen.basket,original);for(const v of vertices(original,true))assert(Math.hypot(v.x-s.x,v.z+s.n)<=reedbankRadius(stage)+1e-6,'carried mesh protrudes beyond the physical clearance');assert.equal(original.userData.carrying,stage===2?'empty':'prepared');}
 for(const stage of [0,1,4,5]){updateReedbankBasket(built.kitchen,{x:0,n:0,heading:2},stage);assert.deepEqual(original.position.toArray(),[-123.35,2.8,2.95]);assert.equal(original.rotation.y,0);assert.equal(original.userData.carrying,null);}let baskets=0;built.scene.traverse(o=>{if(o.name==='INT-EXT-01-B01-P04')baskets++;});assert.equal(baskets,1);}
 finally{dispose(built);}
});
test('closed leaves match all six original unavailable openings; available doors have no floor-height panel',()=>{
 const built=build();try{for(const door of layout.closedDoors){const panel=built.scene.getObjectByName('closed-'+door.id);assert(panel);const bounds=new T.Box3().setFromObject(panel),[x,n,w,d]=door.box;assert(Math.abs(bounds.min.x-(x-w/2))<1e-6);assert(Math.abs(bounds.max.x-(x+w/2))<1e-6);assert(Math.abs(bounds.min.z-(-n-d/2))<1e-6);assert(Math.abs(bounds.max.z-(-n+d/2))<1e-6);assert(Math.abs(bounds.min.y-2.4)<1e-6);}
 for(const x of [-122,-118]){const point=new T.Vector3(x,3.4,6);let blockers=0;built.scene.traverseVisible(o=>{if(o.isMesh&&o.userData.rigidBatch){const ray=new T.Raycaster(point,new T.Vector3(1,0,0),0,.01);blockers+=ray.intersectObject(o).length;}});assert.equal(blockers,0);assert.equal(layout.groundAt(x,-6,2.4),2.4);}}
 finally{dispose(built);}
});
test('rigid batching preserves triangle positions, UVs, normals and material identities without changing a movable prop group',()=>{
 const group=new T.Group(),a=new T.MeshStandardMaterial(),b=new T.MeshStandardMaterial();group.position.set(12,2.4,-8);group.rotation.y=.3;
 for(const [i,material] of [a,b,a].entries()){const o=new T.Mesh(new T.BoxGeometry(1+i,.5,2),material);o.position.set(i*2,.4,-i);o.rotation.y=.2*i;group.add(o);}
 group.updateMatrixWorld(true);const old=group.children.slice();batchReedbankRigidParts(group);assert(old.every(o=>o.visible===false&&o.userData.batchedSource));assert.equal(group.children.filter(o=>o.userData.rigidBatch).length,2);
 for(const material of [a,b]){const merged=group.children.find(o=>o.userData.rigidBatch&&o.material===material),parts=old.filter(o=>o.material===material);let offset=0;for(const original of parts){const copy=original.geometry.toNonIndexed().applyMatrix4(original.matrix);for(const attr of ['position','normal','uv']){const expected=copy.attributes[attr],actual=merged.geometry.attributes[attr];for(let i=0;i<expected.array.length;i++)assert(Math.abs(actual.array[offset*expected.itemSize+i]-expected.array[i])<1e-5,attr+' changed');}offset+=copy.attributes.position.count;copy.dispose();}assert.equal(merged.geometry.attributes.position.count,offset);}
 const count=group.children.length;batchReedbankRigidParts(group);assert.equal(group.children.length,count,'batching twice duplicates geometry');group.traverse(o=>o.geometry?.dispose());a.dispose();b.dispose();
});
test('new interior draw inventory remains bounded and every mesh is owned by the scene or its movable prop groups',t=>{
 const built=build();try{let draws=0,triangles=0,hidden=0;built.scene.traverse(o=>{if(o.isMesh&&!o.visible)hidden++;});built.scene.traverseVisible(o=>{if(o.isMesh){draws++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});assert.equal(built.kitchen.markers.length,5);assert(draws<=34,'small furnishing parts became separate draw submissions');assert(triangles<6000,'unbounded interior mesh detail');assert(hidden>60,'source geometry should remain available for ownership inspection');assert.equal(built.kitchen.basket.parent,built.scene);t.diagnostic('Interior only, no hero/GPU: '+draws+' visible mesh submissions, '+triangles+' triangles.');}
 finally{dispose(built);}
});
test('host source hands off one scene and real exits preserve the latest physical pose',()=>{
 const app=fs.readFileSync(new URL('../src/app/expedition.tsx',import.meta.url),'utf8'),scene=fs.readFileSync(new URL('../public/blackroot/reedbank-scene.mjs',import.meta.url),'utf8'),host=fs.readFileSync(new URL('../src/game/expedition/reedbank-kitchen.tsx',import.meta.url),'utf8');
 const enter=app.slice(app.indexOf(' const enterReedbank='),app.indexOf(' const leaveReedbank='));
 // The shared durable-activity guard owns pending checkpoints, journeys and
 // save failures; the shared mount owner handles stale async scenes.
 assert.match(enter,/!settlementEntryReady\(\)\|\|!roadActivityReady\(snapshot,s\)\|\|world\?\.at!=='reedbank'/);
 const dispose=enter.indexOf('sceneRef.current?.dispose()'),open=enter.indexOf("setSettlement('reedbank')");assert(dispose>=0&&open>dispose);
 const profile=fs.readFileSync(new URL('../src/game/expedition/profile.ts',import.meta.url),'utf8');
 const activity=profile.slice(profile.indexOf('export function roadActivityReady('),profile.indexOf('export function roadResumeReady('));
 for(const guard of ['!saved.ready','saved.saving','saved.error','saved.profile.checkpoint','saved.profile.riverJourney','saved.profile.world?.journey'])assert(activity.includes(guard));
 assert.match(app,/if\(reedbankOpen\)return <ReedbankKitchen/);
 assert.match(host,/createSettlementMount\(surface\)/);assert.match(host,/if\(mount\.attach\(next\)\)setReady\(true\)/);
 assert.match(scene,/listen\(window,'pagehide',\(\)=>\{pageHidden=true;guardedActivity\(\);\}\)/);assert.match(scene,/listen\(window,'pageshow',\(\)=>\{pageHidden=false;guardedActivity\(\);\}\)/);assert.match(scene,/dispose:\(\)=>dispose\(true\)/);assert(scene.indexOf('renderer.render(scene,camera);rendered++')<scene.indexOf('window.madgerSettlementDiagnostics='));assert.match(scene,/place:'reedbank',space:'kitchen'/);assert.match(scene,/carrying:reedbankCarry\(stage\)/);assert.match(scene,/hero\.root\.position\.set\(state\.x,F-\.125,-state\.n\)/);assert.match(scene,/meshResources\.addMaterial\(material\)/);assert.match(scene,/const guardedActivity=\(\)=>frameGuard\.wrap\(syncActivity\)\(\)/);
 assert.match(host,/return mount\.dispose;/);assert.match(host,/mount\.canSavePosition\(\)&&!locked\.current/);
 const mount=fs.readFileSync(new URL('../src/game/expedition/settlement-mount.ts',import.meta.url),'utf8');
 assert.match(mount,/if\(!live\(\)\)\{next\.dispose\(\);return false;\}/);
 assert.match(mount,/try\{session\?\.dispose\(\);\}[\s\S]*?finally\{[\s\S]*?if\(session!==null&&surface\.current===session\)surface\.current=null;[\s\S]*?controller\.abort\(\);/);
});


// Exercise the production mount body with an isolated fault-injection platform.
// Geometry/DOM tests above remain unchanged; these cases do not create WebGL.
const mountSource=fs.readFileSync(new URL('../public/blackroot/reedbank-scene.mjs',import.meta.url),'utf8');
function reedbankStartupFixture(source,ownership,faultSite){
 const calls=[],requests=[],fault=Error('startup '+faultSite),foreign={sessionId:'foreign'},window={madgerSettlementDiagnostics:foreign};
 let abortListener,aborted=faultSite==='preaborted',saves=0;
 const signal={get aborted(){return aborted;},addEventListener(name,fn){abortListener=fn;calls.push('listen');if(faultSite==='listen')throw fault;},removeEventListener(name,fn){calls.push('remove listener');if(abortListener===fn)abortListener=null;}};
 const abort=()=>{aborted=true;const fn=abortListener;if(fn)fn();};
 const count=name=>calls.filter(x=>x===name).length;
 const root={style:{},append(){},remove(){calls.push('root remove');}};
 const renderer={domElement:{style:{},setAttribute(){}},capabilities:{getMaxAnisotropy:()=>4},dispose(){calls.push('renderer dispose');throw Error('secondary renderer cleanup');},forceContextLoss(){calls.push('context loss');}};
 const T={Scene:class{traverse(fn){fn(this);}add(){}},Color:class{},FogExp2:class{},PerspectiveCamera:class{},HemisphereLight:class{},DirectionalLight:class{position={set(){}};},PointLight:class{position={set(){}};},
  WebGLRenderer:class{constructor(){calls.push('renderer construct');if(faultSite==='renderer')throw fault;return renderer;}},TextureLoader:class{}};
 let audioCount=0;
 class Audio{constructor(){const index=++audioCount;if(faultSite==='audio'&&index===2)throw fault;calls.push('audio '+index);this.pause=()=>{calls.push('audio pause '+index);throw Error('secondary audio cleanup');};this.removeAttribute=()=>calls.push('audio detach '+index);this.load=()=>calls.push('audio load '+index);}}
 const layout={setStage(){},spawnAt:()=>({x:0,n:0,h:2.4}),nearestStation:()=>null,roomAt:()=> 'Passage'};
 const deps={...ownership,createSettlementPositionCheckpoint,T,window,Audio,fetch:async()=>{calls.push('fetch');return {ok:true,json:async()=>({})};},
  el:()=>{if(faultSite==='root')throw fault;return root;},createReedbankLayout:()=>layout,createSettlementGuideCache:x=>x,createReedbankObjectiveGuide:()=>()=>null,
  createSettlementStationCache:x=>x,createSettlementKeyboardState:()=>({}),createNativeWorldReceipt:()=>()=>{},reedbankPosition:s=>[s.x,s.n,s.h],ASSET:'/blackroot/assets/',CREAM:'cream',F:2.4,
  materialMaps:(_loader,name,textures)=>new Promise((resolve,reject)=>requests.push({name,resolve:t=>{textures.add(t);resolve({map:t});},reject}))};
 const body=source.slice(source.indexOf('export async function mountReedbank'),source.lastIndexOf('window.madgerMountReedbank=')).replace('export async function','async function');
 const mount=Function(...Object.keys(deps),body+'\nreturn mountReedbank;')(...Object.values(deps));
 const promise=mount({append(){calls.push('host append');if(faultSite==='host')throw fault;}},{progress:{stage:0},sound:true,onPosition(){saves++;}},signal);
 return {calls,requests,fault,foreign,window,abort,count,promise,saves:()=>saves,hasListener:()=>Boolean(abortListener)};
}
async function verifyReedbankStartup(source,ownership,assert){
 for(const site of ['preaborted','listen','renderer','root','host','audio']){
  const f=reedbankStartupFixture(source,ownership,site);
  await assert.rejects(f.promise,site==='preaborted'?/loading cancelled/:e=>e===f.fault);
  assert.equal(f.saves(),0);assert.equal(f.hasListener(),false);assert.equal(f.window.madgerSettlementDiagnostics,f.foreign);
  assert.equal(f.count('fetch'),site==='preaborted'?0:1);
  const allocated=['root','host','audio'].includes(site);
  assert.equal(f.count('renderer dispose'),Number(allocated));assert.equal(f.count('context loss'),Number(allocated));
  assert.equal(f.count('root remove'),Number(['host','audio'].includes(site)));
  if(site==='audio'){assert.equal(f.count('audio pause 1'),1);assert.equal(f.count('audio detach 1'),1);assert.equal(f.count('audio load 1'),1);}
 }
 for(const abort of [false,true]){
  const f=reedbankStartupFixture(source,ownership,'images');
  const rejected=assert.rejects(f.promise,abort?/loading cancelled/:e=>e===f.fault);
  for(let i=0;i<10&&f.requests.length<2;i++)await Promise.resolve();
  assert.equal(f.requests.length,2);
  const images=[0,1].map(i=>({dispose(){f.calls.push('image '+i);}}));
  f.requests[0].resolve(images[0]);
  if(abort){assert.throws(()=>f.abort(),/secondary audio cleanup/);f.requests[1].resolve(images[1]);}
  else f.requests[1].reject(f.fault);
  await rejected;
  assert.equal(f.count('image 0'),1);assert.equal(f.count('image 1'),Number(abort));
  assert.equal(f.count('renderer dispose'),1);assert.equal(f.count('context loss'),1);assert.equal(f.count('root remove'),1);
  assert.equal(f.saves(),0);assert.equal(f.hasListener(),false);assert.equal(f.window.madgerSettlementDiagnostics,f.foreign);
  for(let i=1;i<=3;i++){assert.equal(f.count('audio pause '+i),1);assert.equal(f.count('audio detach '+i),1);assert.equal(f.count('audio load '+i),1);}
 }
}
test('Reedbank startup retirement preserves primary failures, drains late textures and all owned resources',async()=>{
 const ownership=await import('../public/blackroot/settlement-texture-lifetime.mjs');
 await verifyReedbankStartup(mountSource,ownership,assert);
});


test('retiring invisible source meshes preserves all drawn matrices, cutaway partitions and owned resources',async t=>{
 const {createSettlementMeshLifetime,createTextureLifetime}=await import('../public/blackroot/settlement-texture-lifetime.mjs');
 function world(){const scene=new T.Scene(),m={};for(const k of ['floor','closedFloor','plaster','cutaway','door','wood','cover','basket','weave','clay','token','iron','marker'])m[k]=new T.MeshStandardMaterial({name:k,transparent:k==='cutaway',opacity:k==='cutaway'?.12:1,depthWrite:k!=='cutaway'});const kitchen=buildReedbankKitchen(scene,layout,m),owner=createSettlementMeshLifetime(createTextureLifetime()),update=createReedbankCutaway(scene,kitchen,m,owner.addMaterial);return {scene,kitchen,owner,update};}
 function inventory(scene){let all=0,draws=0,triangles=0;scene.traverse(()=>all++);scene.traverseVisible(o=>{if(o.isMesh){draws++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});return {all,draws,triangles};}
 function visible(scene){scene.updateMatrixWorld(true);const parts=[];scene.traverseVisible(o=>{if(o.isMesh)parts.push({name:o.name,matrix:o.matrixWorld.elements.slice(),materials:(Array.isArray(o.material)?o.material:[o.material]).map(m=>[m.name,m.opacity,m.transparent,m.depthWrite]),groups:o.geometry.groups.map(g=>({...g})),index:o.geometry.index?Array.from(o.geometry.index.array):null});});return parts;}
 const a=world(),b=world(),before=inventory(b.scene),removed=[];b.scene.traverse(o=>{if(o.userData.batchedSource)removed.push(o);});const events=new Map();for(const o of removed)o.geometry.addEventListener('dispose',()=>events.set(o,(events.get(o)??0)+1));
 const count=retireReedbankBatchSources(b.scene,b.owner.add),after=inventory(b.scene);assert.equal(count,removed.length);assert(count>60);assert.equal(after.all,before.all-count);assert.equal(after.draws,before.draws);assert.equal(after.triangles,before.triangles);assert(removed.every(o=>!o.parent));assert.equal(retireReedbankBatchSources(b.scene,b.owner.add),0);assert.equal(events.size,0);
 let samples=0;
 try{for(const stage of [0,2,3,5])for(const x of [-129,-124,-120,-116,-111])for(const n of [-8,-6,-4])for(let j=0;j<8;j++){const heading=j*Math.PI/4,state={x,n,heading},camera={position:{x:x+6*Math.sin(heading),y:7.6,z:-n+6*Math.cos(heading)}};for(const world of [a,b]){updateReedbankBasket(world.kitchen,state,stage);world.update(camera,state);}assert.deepEqual(visible(b.scene),visible(a.scene));samples++;}}
 finally{for(const world of [a,b]){world.owner.add(world.scene);world.owner.dispose();world.owner.dispose();}}
 assert.equal(events.size,count);assert([...events.values()].every(n=>n===1));t.diagnostic(JSON.stringify({before,after,count,samples}));
});

test('static local matrices preserve measured geometry and dynamic world transforms without forced scene recomposition',async t=>{
 const {createSettlementMeshLifetime,createTextureLifetime}=await import('../public/blackroot/settlement-texture-lifetime.mjs');
 const make=(freeze)=>{const scene=new T.Scene(),materials={};for(const key of ['floor','closedFloor','plaster','cutaway','door','wood','cover','basket','weave','clay','token','iron','marker'])materials[key]=new T.MeshStandardMaterial({name:key,transparent:key==='cutaway',opacity:key==='cutaway'?.12:1,depthWrite:key!=='cutaway'});
  const light=new T.PointLight();light.position.set(-129,5.2,8);scene.add(light);
  const kitchen=buildReedbankKitchen(scene,layout,materials),owner=createSettlementMeshLifetime(createTextureLifetime()),cutaway=createReedbankCutaway(scene,kitchen,materials,owner.addMaterial);retireReedbankBatchSources(scene,owner.add);if(freeze)prepareReedbankStaticTransforms(scene,kitchen);
  // A late-mounted rig must still update even though the scene root is fixed.
  const hero=new T.Group(),paw=new T.Mesh(new T.BoxGeometry(.1,.1,.1),materials.marker);hero.add(paw);scene.add(hero);
  const calls={compose:0,multiply:0};scene.traverse(o=>{const compose=o.matrix.compose.bind(o.matrix),multiply=o.matrixWorld.multiplyMatrices.bind(o.matrixWorld);o.matrix.compose=(...args)=>{calls.compose++;return compose(...args);};o.matrixWorld.multiplyMatrices=(...args)=>{calls.multiply++;return multiply(...args);};});return {scene,kitchen,owner,cutaway,hero,paw,calls};};
 const a=make(false),b=make(true);let count=0;
 const inventory=scene=>{const rows=[];scene.traverse(o=>rows.push({name:o.name,matrix:o.matrixWorld.elements.slice(),visible:o.visible,material:o.material?(Array.isArray(o.material)?o.material:[o.material]).map(m=>[m.name,m.color?.getHex(),m.opacity]):null,groups:o.geometry?.groups.map(g=>({...g})),index:o.geometry?.index?Array.from(o.geometry.index.array):null}));return rows;};
 try{for(const stage of [0,1,2,3,4,5])for(const x of [-129,-124,-120,-116,-111])for(const n of [-8,-6,-4])for(let j=0;j<8;j++){
  const heading=j*Math.PI/4,state={x,n,heading};const camera={position:{x:x+6*Math.sin(heading),y:7.6,z:-n+6*Math.cos(heading)}};
  for(const w of [a,b]){updateReedbankBasket(w.kitchen,state,stage);w.cutaway(camera,state);w.hero.position.set(x,2.4,-n);w.hero.rotation.y=heading;w.paw.position.set(.1,.2+.1*Math.sin(heading),.3);for(const {notice,height} of w.kitchen.markers){notice.rotation.y=heading;notice.position.y=height+.07*Math.sin(heading);notice.scale.setScalar(j%2?.72:1.15);}w.scene.updateMatrixWorld();}
  assert.deepEqual(inventory(b.scene),inventory(a.scene));count++;
 }
 assert.equal(count,720);assert(a.calls.compose>b.calls.compose);assert(a.calls.multiply>b.calls.multiply);assert.equal(b.scene.matrixAutoUpdate,false);assert.equal(b.kitchen.basket.matrixAutoUpdate,true);assert.equal(b.hero.matrixAutoUpdate,true);assert(b.kitchen.markers.every(({notice})=>notice.matrixAutoUpdate));
 // Explicit rebase and forced world update still propagate; only local
 // transform composition is disabled, not matrixWorldAutoUpdate.
 for(const w of [a,b]){w.scene.position.set(1,2,3);w.scene.updateMatrix();w.scene.updateMatrixWorld(true);}assert.deepEqual(inventory(b.scene),inventory(a.scene));
 t.diagnostic(JSON.stringify({count,baseline:a.calls,candidate:b.calls}));
 }finally{for(const w of [a,b]){w.owner.add(w.scene);w.owner.dispose();}}
});

test('Reedbank minimap retains the measured background across movement and rebuilds for carry or size changes',async()=>{
 const {createReedbankMapPainter}=await import('../public/blackroot/reedbank-scene.mjs');
 function canvas(){const ops=[],ctx=new Proxy({}, {get:(o,k)=>k in o?o[k]:(...args)=>ops.push([k,...args]),set:(o,k,v)=>{o[k]=v;return true;}});return {width:244,height:220,ops,getContext:()=>ctx};}
 const visible=canvas(),base=canvas();let allocations=0;
 const paint=createReedbankMapPainter(layout,()=>{allocations++;return base;});
 const state={x:-120,n:-8,heading:0},route={points:[[-120,-8,2.4],[-120,-6,2.4]]};
 const rectCount=()=>base.ops.filter(o=>o[0]==='fillRect').length;
 paint(visible,state,0,route);const full=rectCount();assert.equal(full,1+layout.rooms.length+layout.wallSegments.length+layout.closedDoors.length+layout.furnishings.length);
 paint(visible,{...state,n:-7,heading:.8},1,route);assert.equal(rectCount(),full);assert.equal(visible.ops.filter(o=>o[0]==='drawImage').length,2);
 paint(visible,state,2,route);assert.equal(rectCount(),2*full-1);
 paint(visible,state,3,route);assert.equal(rectCount(),2*full-1);
 paint(visible,state,4,route);assert.equal(rectCount(),3*full-1);
 paint(visible,state,5,null);assert.equal(rectCount(),3*full-1);
 visible.width=320;visible.height=250;paint(visible,state,5,null);assert.equal(rectCount(),4*full-1);assert.equal(base.width,320);assert.equal(base.height,250);
 assert.equal(allocations,1);assert.equal(visible.ops.filter(o=>o[0]==='drawImage').length,7);assert.equal(visible.ops.filter(o=>o[0]==='fillText').length,14);
 const fallbackCanvas=canvas(),fallback=createReedbankMapPainter(layout,()=>({getContext:()=>null}));fallback(fallbackCanvas,state,0,route);fallback(fallbackCanvas,state,2,route);assert.equal(fallbackCanvas.ops.filter(o=>o[0]==='fillRect').length,2*full-1);assert.equal(fallbackCanvas.ops.filter(o=>o[0]==='drawImage').length,0);
});
