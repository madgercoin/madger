import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createSettlementCameraDamping,createSettlementPositionCheckpoint} from '../public/blackroot/hub-layout.mjs';
// Import actual production loading/ownership functions without constructing a
// DOM, renderer or game session. The temporary window only accepts registration.
const previousWindow=globalThis.window;globalThis.window={};
const {createTextureLifetime,loadLatchfordMaterialMaps,loadAll}=await import('../public/blackroot/latchford-scene.mjs');
const {loadBurrowMaterialMaps,createBurrowMeshLifetime}=await import('../public/blackroot/hub-scene.mjs');
if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
const {createSettlementSurfaceLifetime,releaseSettlementAudio,createSettlementMeshLifetime}=await import('../public/blackroot/settlement-texture-lifetime.mjs');
function texture(){const t=new T.Texture();let disposals=0;t.addEventListener('dispose',()=>disposals++);return {t,count:()=>disposals};}
function loaders(resources,loadMaps){
 const requests=[],loader={loadAsync:url=>new Promise((resolve,reject)=>requests.push({url,resolve,reject}))};
 const loading=loadAll(['forest_ground_04','aerial_grass_rock','bark_brown_02'].map(name=>loadMaps(loader,name,resources,8)));
 return {requests,loading};
}
for(const [settlement,loadMaps] of [['Latchford',loadLatchfordMaterialMaps],['Burrow',loadBurrowMaterialMaps]]){
test(settlement+': abort plus one failed image disposes all successful late texture results exactly once',async()=>{
 const resources=createTextureLifetime(),{requests,loading}=loaders(resources,loadMaps),failed=Error('controlled missing texture'),textures=[];
 const rejected=assert.rejects(loading,error=>error===failed);
 const first=texture();textures.push(first);requests[0].resolve(first.t);await Promise.resolve();await Promise.resolve();assert.equal(resources.size,1);assert.equal(first.count(),0);
 resources.dispose();assert.equal(first.count(),1);assert.equal(resources.size,0);requests[1].reject(failed);
 for(let i=2;i<requests.length;i++){const result=texture();textures.push(result);requests[i].resolve(result.t);}await rejected;
 assert.equal(textures.length,8);assert(textures.every(t=>t.count()===1),'Late successes were abandoned after scene abort');assert.equal(resources.size,0);
 resources.dispose();for(const t of textures)resources.add(t.t);assert(textures.every(t=>t.count()===1),'Repeated cleanup disposed shared texture twice');
});
test(settlement+': abort before any texture finishes releases every eventual success without retaining a scene',async()=>{
 const resources=createTextureLifetime(),{requests,loading}=loaders(resources,loadMaps),textures=requests.map(()=>texture());resources.dispose();
 for(let i=0;i<requests.length;i++)requests[i].resolve(textures[i].t);const maps=await loading;
 assert.equal(maps.length,3);assert.equal(resources.size,0);assert(textures.every(t=>t.count()===1));
});
test(settlement+': ordinary successful loading retains configured PBR maps until one final teardown',async()=>{
 const resources=createTextureLifetime(),{requests,loading}=loaders(resources,loadMaps),textures=requests.map(()=>texture());
 for(let i=0;i<requests.length;i++)requests[i].resolve(textures[i].t);const maps=await loading;
 assert.equal(resources.size,9);assert(textures.every(t=>t.count()===0));
 for(const [i,group] of maps.entries()){assert.equal(group.map,textures[i*3].t);assert.equal(group.normalMap,textures[i*3+1].t);assert.equal(group.roughnessMap,textures[i*3+2].t);assert.equal(group.map.colorSpace,T.SRGBColorSpace);if(settlement==='Burrow'){assert.equal(group.normalScale.x,.83);assert.equal(group.normalScale.y,.83);}for(const t of [group.map,group.normalMap,group.roughnessMap]){assert.equal(t.wrapS,T.RepeatWrapping);assert.equal(t.wrapT,T.RepeatWrapping);assert.equal(t.anisotropy,8);resources.add(t);}}
 resources.dispose();assert.equal(resources.size,0);assert(textures.every(t=>t.count()===1));
});
test(settlement+': partial load failure preserves its original error and disposes retained successes on teardown',async()=>{
 const resources=createTextureLifetime(),{requests,loading}=loaders(resources,loadMaps),failure=Error('asset failed'),textures=[];const rejected=assert.rejects(loading,error=>error===failure);
 requests[0].reject(failure);for(let i=1;i<requests.length;i++){const result=texture();textures.push(result);requests[i].resolve(result.t);}await rejected;
 assert.equal(resources.size,8);assert(textures.every(t=>t.count()===0));resources.dispose();assert(textures.every(t=>t.count()===1));assert.equal(resources.size,0);
});
}

// Source GLTF and its rendered instanced tiles may share all their resources.
function meshFixture(){
 const counters=new Map();
 const resource=(extra={})=>{const value={...extra,dispose(){counters.set(value,(counters.get(value)||0)+1);}};return value;};
 const count=value=>counters.get(value)||0;
 const texture=resource({isTexture:true}),geometry=resource(),material=resource({map:texture,normalMap:texture});
 const unusedTexture=resource({isTexture:true}),unusedGeometry=resource(),unusedMaterial=resource({map:unusedTexture});
 const tile=resource({isInstancedMesh:true,geometry,material}),tile2=resource({isInstancedMesh:true,geometry,material:[material]});
 const root=(...nodes)=>({traverse(fn){nodes.forEach(fn);}});
 const source=root({geometry,material},{geometry,material:[material,material]},{geometry:unusedGeometry,material:unusedMaterial});
 const rendered=root(tile,tile2);
 return {count,texture,geometry,material,unusedTexture,unusedGeometry,unusedMaterial,tile,tile2,source,rendered};
}
test('Burrow scan: source and rendered tile resources share one lifetime, including uninstanced source nodes',()=>{
 const f=meshFixture(),textures=createTextureLifetime(),owner=createBurrowMeshLifetime(textures);
 owner.add(f.source);owner.add(f.rendered);owner.addMaterial(f.material);
 for(const v of [f.texture,f.geometry,f.material,f.unusedTexture,f.unusedGeometry,f.unusedMaterial,f.tile,f.tile2])assert.equal(f.count(v),0);
 owner.dispose();owner.dispose();
 for(const v of [f.texture,f.geometry,f.material,f.unusedTexture,f.unusedGeometry,f.unusedMaterial,f.tile,f.tile2])assert.equal(f.count(v),1);
 assert.equal(textures.size,0);
});
test('Burrow scan: late aborted GLTF with aliased maps and materials releases every resource once',()=>{
 const f=meshFixture(),textures=createTextureLifetime(),owner=createBurrowMeshLifetime(textures);
 owner.dispose();owner.add(f.source);owner.add(f.source);owner.dispose();
 for(const v of [f.texture,f.geometry,f.material,f.unusedTexture,f.unusedGeometry,f.unusedMaterial])assert.equal(f.count(v),1);
 assert.equal(textures.size,0);
});
test('Burrow scan: failed construction releases unmounted authored materials and partial source assets',()=>{
 const f=meshFixture(),textures=createTextureLifetime(),owner=createBurrowMeshLifetime(textures);
 owner.addMaterial(f.unusedMaterial);owner.add(f.source);owner.add(f.rendered);owner.dispose();
 for(const v of [f.texture,f.geometry,f.material,f.unusedTexture,f.unusedGeometry,f.unusedMaterial,f.tile,f.tile2])assert.equal(f.count(v),1);
 assert.equal(textures.size,0);
});

test('settlement lifetime drains every retained resource and preserves the first disposal fault',()=>{
 const owner=createTextureLifetime(),calls=[],fault=Error('first disposal fault');
 const late={dispose(){calls.push('late');}};
 const a={dispose(){calls.push('first');owner.dispose();owner.add(late);throw fault;}};
 const b={dispose(){calls.push('second');throw Error('second fault');}};
 const c={dispose(){calls.push('last');}};
 for(const value of [a,b,c,a])owner.add(value);
 assert.equal(owner.size,3);
 assert.throws(()=>owner.dispose(),error=>error===fault);
 assert.deepEqual(calls,['first','late','second','last']);assert.equal(owner.size,0);
 owner.dispose();for(const value of [a,b,c,late])owner.add(value);
 assert.deepEqual(calls,['first','late','second','last']);assert.equal(owner.size,0);
});
test('settlement lifetime preserves even an undefined thrown value and drains subsequent resources',()=>{
 const owner=createTextureLifetime();let attempted=0,caught=false;
 owner.add({dispose(){throw undefined;}});owner.add({dispose(){attempted++;}});
 try{owner.dispose();}catch(error){caught=true;assert.equal(error,undefined);}
 assert.equal(caught,true);assert.equal(attempted,1);assert.equal(owner.size,0);
});
test('Burrow mesh lifetime closes every resource class even when an earlier class throws',()=>{
 for(const faultType of ['instance','material','geometry','texture']){
  const textures=createTextureLifetime(),owner=createBurrowMeshLifetime(textures),calls=[];
  const fault=Error(faultType),resource=(type,extra={})=>({...extra,dispose(){calls.push(type);if(type===faultType)throw fault;}});
  const texture=resource('texture',{isTexture:true}),material=resource('material',{map:texture}),geometry=resource('geometry');
  const tile=resource('instance',{isInstancedMesh:true,material,geometry});
  const root={traverse(fn){fn(tile);fn(tile);}};
  owner.add(root);
  assert.throws(()=>owner.dispose(),error=>error===fault);
  assert.deepEqual(calls,['instance','material','geometry','texture']);assert.equal(textures.size,0);
  owner.dispose();owner.add(root);
  const late=resource('late',{isTexture:true});textures.add(late);
  assert.deepEqual(calls,['instance','material','geometry','texture','late']);assert.equal(textures.size,0);
 }
});

test('settlement surface retires before checkpoint, guards removed listeners and prevents reentrant save',()=>{
 const calls=[],options={capture:true};let savedListener,lifetime,active=true;
 const target={
  addEventListener(name,fn,opt){assert.equal(name,'input');assert.equal(opt,options);savedListener=fn;},
  removeEventListener(name,fn,opt){assert.equal(name,'input');assert.equal(fn,savedListener);assert.equal(opt,options);calls.push('remove');}
 };
 lifetime=createSettlementSurfaceLifetime({
  retire(){active=false;calls.push('retire');},
  checkpoint(){assert.equal(lifetime.closed,true);assert.equal(active,false);calls.push('save');savedListener.call(target,'stale');lifetime.dispose(true);lifetime.listen(target,'new',()=>{});},
  beforeListeners:[()=>calls.push('frame'),()=>calls.push('resize')],
  afterListeners:[()=>calls.push('scene'),()=>calls.push('renderer'),()=>calls.push('root')]
 });
 lifetime.listen(target,'input',function(value){assert.equal(this,target);calls.push(value);},options);
 savedListener.call(target,'live');
 lifetime.dispose(true);savedListener.call(target,'stale');lifetime.dispose(true);
 assert.deepEqual(calls,['live','retire','save','frame','resize','remove','scene','renderer','root']);
});
test('settlement surface drains all stages despite any individual cleanup failure',()=>{
 const expected=['retire','save','frame','resize','remove1','remove2','audio','hero','collect','mesh','renderer','context','root','diagnostics'];
 for(const site of expected){
  const calls=[],stale=[],fault=Error(site),step=name=>()=>{calls.push(name);if(name===site)throw fault;};
  const lifetime=createSettlementSurfaceLifetime({retire:step('retire'),checkpoint:step('save'),beforeListeners:[step('frame'),step('resize')],afterListeners:expected.slice(6).map(step)});
  for(const name of ['remove1','remove2'])lifetime.listen({addEventListener(event,fn){stale.push(fn);},removeEventListener:step(name)},'input',()=>calls.push('stale'));
  assert.throws(()=>lifetime.dispose(true),error=>error===fault);
  assert.equal(lifetime.closed,true);stale.forEach(fn=>fn());lifetime.dispose(true);
  assert.deepEqual(calls,expected);
 }
});
test('settlement abort skips checkpoint and preserves an undefined original failure',()=>{
 const calls=[],lifetime=createSettlementSurfaceLifetime({
  retire(){calls.push('retire');throw undefined;},checkpoint(){calls.push('unexpected checkpoint');},
  beforeListeners:[()=>{calls.push('second fault');throw Error('secondary');}],
  afterListeners:[()=>calls.push('root')]
 });
 let caught=false;try{lifetime.dispose({type:'abort'});}catch(error){caught=true;assert.equal(error,undefined);}
 assert.equal(caught,true);assert.equal(lifetime.closed,true);assert.deepEqual(calls,['retire','second fault','root']);
});
test('settlement audio attempts every operation on every retained element after a fault',()=>{
 const expected=['step:pause','step:remove','step:load','ambience:pause','ambience:remove','ambience:load'];
 for(const site of expected){
  const calls=[],fault=Error(site),step=name=>{calls.push(name);if(name===site)throw fault;};
  const element=name=>({pause(){step(name+':pause');},removeAttribute(key){assert.equal(key,'src');step(name+':remove');},load(){step(name+':load');}});
  assert.throws(()=>releaseSettlementAudio({step:element('step'),pickup:null,ambience:element('ambience')}),error=>error===fault);
  assert.deepEqual(calls,expected);
 }
});
test('settlement listener registration failure still attempts removal and rejects stale callbacks',()=>{
 const calls=[],fault=Error('registration failed');let stale;
 const lifetime=createSettlementSurfaceLifetime({retire(){},checkpoint(){calls.push('unexpected save');},beforeListeners:[],afterListeners:[()=>calls.push('root')]});
 assert.throws(()=>lifetime.listen({addEventListener(name,fn){stale=fn;throw fault;},removeEventListener(name,fn){assert.equal(fn,stale);calls.push('remove');}},'input',()=>calls.push('stale')),error=>error===fault);
 lifetime.dispose();stale();assert.deepEqual(calls,['remove','root']);
});

test('shared settlement mesh owner tracks unmounted materials and aliased scene resources',()=>{
 const f=meshFixture(),textures=createTextureLifetime(),owner=createSettlementMeshLifetime(textures);
 owner.addMaterial(f.unusedMaterial);owner.add(f.rendered);owner.add(f.rendered);owner.dispose();owner.dispose();
 for(const v of [f.texture,f.geometry,f.material,f.unusedTexture,f.unusedMaterial,f.tile,f.tile2])assert.equal(f.count(v),1);
 assert.equal(f.count(f.unusedGeometry),0);assert.equal(textures.size,0);
});

// Controlled startup fault injection: execute the complete production mount
// body with substituted browser/Three APIs. No rendered frame or native pass
// is claimed. Real-input acceptance stays in millmere-records-browser.cjs.
const millmereMountSource=readFileSync(new URL('../public/blackroot/millmere-visit.mjs',import.meta.url),'utf8')
 .replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
function millmereStartupFixture(kind){
 const calls=[],primary=Error(kind),secondary=Error('renderer disposal'),foreign={sessionId:'foreign'},window={madgerSettlementDiagnostics:foreign};
 let listener,resource;
 const signal={aborted:kind==='pre-aborted',addEventListener(n,fn){listener=fn;calls.push('listen');if(kind==='listener')throw primary;},removeEventListener(){calls.push('remove');}};
 const node=()=>({style:{},setAttribute(){},append(){},remove(){calls.push('root');}});
 const Generic=class{constructor(){this.position={set(){}};}};
 const T={Scene:class{traverse(fn){if(resource)fn(resource);}},Color:Generic,PerspectiveCamera:Generic,Vector3:Generic,
  WebGLRenderer:class{constructor(){calls.push('renderer');this.domElement=node();if(kind==='renderer')throw primary;}dispose(){calls.push('dispose');throw secondary;}forceContextLoss(){calls.push('context');}}};
 const document={hidden:false,createElement(){if(kind==='root')throw primary;return node();}};
 const layout={spawnAt(){return{x:0,n:0,h:1.2};},roomAt(){return'public';},nearestStation(){}};
 const deps={createTextureLifetime,createSettlementMeshLifetime,createSettlementSurfaceLifetime,createSettlementCameraDamping,createSettlementPositionCheckpoint,T,window,document,
  fetch:async()=>{calls.push('fetch');return{ok:true,json:async()=>({})};},F:1.2,createMillmereLayout:()=>layout,createMillmereObjectiveGuide:()=>()=>null,
  createSettlementGuideCache:x=>x,createSettlementStationCache:x=>x,createSettlementKeyboardState:()=>({}),createNativeWorldReceipt:()=>()=>{},
  createMillmereMaterials:(r,m,t)=>{const tex={isTexture:true,dispose(){calls.push('texture');throw secondary;}},mat={map:tex,dispose(){calls.push('material');}},geo={dispose(){calls.push('geometry');}};t.add(tex);m.add(mat);resource={geometry:geo,material:mat};throw primary;}};
 const mount=new Function(...Object.keys(deps),millmereMountSource+'\nreturn mountMillmere;')(...Object.values(deps));
 const host={append(){calls.push('append');if(kind==='append')throw primary;}};
 return {calls,primary,foreign,window,late:()=>listener?.(),start:()=>mount(host,{progress:{stage:0,position:[0,0,1.2]},onPosition(){calls.push('save');}},signal)};
}
for(const kind of ['pre-aborted','listener','renderer','root','append','material']){
 test('Millmere startup fault: '+kind,async()=>{
  const f=millmereStartupFixture(kind);
  if(kind==='pre-aborted'){
   await assert.rejects(f.start(),{message:'Millmere loading cancelled.'});assert.deepEqual(f.calls,[]);return;
  }
  await assert.rejects(f.start(),error=>error===f.primary);
  assert.equal(f.window.madgerSettlementDiagnostics,f.foreign);
  assert.equal(f.calls.includes('remove'),true);assert.equal(f.calls.includes('save'),false);
  if(['root','append','material'].includes(kind)){assert.equal(f.calls.includes('context'),true);assert.equal(f.calls.includes('dispose'),true);}
  if(['append','material'].includes(kind))assert.equal(f.calls.includes('root'),true);
  if(kind==='material')for(const name of ['texture','material','geometry'])assert.equal(f.calls.filter(x=>x===name).length,1);
  const before=[...f.calls];f.late();assert.deepEqual(f.calls,before);
 });
}

test('late aborted settlement mesh traversal drains every resource despite a disposal fault',()=>{
 const order=['instance','geometry','map','normal','material','secondMaterial','secondGeometry','secondMap','lastMaterial'];
 for(const faultName of order){
  const ownerTextures=createTextureLifetime(),owner=createSettlementMeshLifetime(ownerTextures),calls=[];
  const fault=Error(faultName);
  const resource=(name,extra={})=>({...extra,dispose(){calls.push(name);if(name===faultName)throw fault;}});
  const map=resource('map',{isTexture:true}),normal=resource('normal',{isTexture:true});
  const material=resource('material',{map,normalMap:normal});
  const secondMaterial=resource('secondMaterial',{map});
  const first=resource('instance',{isInstancedMesh:true,geometry:resource('geometry'),material:[material,secondMaterial]});
  const last={geometry:resource('secondGeometry'),material:resource('lastMaterial',{map:resource('secondMap',{isTexture:true})})};
  const root={traverse(fn){fn(first);fn(last);fn(first);}};
  owner.dispose();
  assert.throws(()=>owner.add(root),error=>error===fault);
  assert.deepEqual(calls,order,faultName);
  assert.equal(ownerTextures.size,0);
  owner.add(root);owner.dispose();
  assert.deepEqual(calls,order,'repeated late teardown must not dispose a resource twice');
 }
});
test('late standalone material drains every map and its material even when a listener throws undefined',()=>{
 const textures=createTextureLifetime(),owner=createSettlementMeshLifetime(textures),calls=[];
 const map={isTexture:true,dispose(){calls.push('map');throw undefined;}};
 const normal={isTexture:true,dispose(){calls.push('normal');throw Error('secondary');}};
 const material={map,normalMap:normal,dispose(){calls.push('material');}};
 owner.dispose();
 let caught=false;try{owner.addMaterial(material);}catch(error){caught=true;assert.equal(error,undefined);}
 assert.equal(caught,true);assert.deepEqual(calls,['map','normal','material']);assert.equal(textures.size,0);
 owner.addMaterial(material);owner.dispose();assert.deepEqual(calls,['map','normal','material']);
});
