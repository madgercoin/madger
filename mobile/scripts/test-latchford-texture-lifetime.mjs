import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
// Import actual production loading/ownership functions without constructing a
// DOM, renderer or game session. The temporary window only accepts registration.
const previousWindow=globalThis.window;globalThis.window={};
const {createTextureLifetime,loadLatchfordMaterialMaps,loadAll}=await import('../public/blackroot/latchford-scene.mjs');
const {loadBurrowMaterialMaps,createBurrowMeshLifetime}=await import('../public/blackroot/hub-scene.mjs');
if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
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
