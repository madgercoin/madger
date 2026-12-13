import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
// Import actual production loading/ownership functions without constructing a
// DOM, renderer or game session. The temporary window only accepts registration.
const previousWindow=globalThis.window;globalThis.window={};
const {createTextureLifetime,loadLatchfordMaterialMaps,loadAll}=await import('../public/blackroot/latchford-scene.mjs');
const {loadBurrowMaterialMaps}=await import('../public/blackroot/hub-scene.mjs');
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
