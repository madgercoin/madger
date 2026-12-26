import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {createRequire} from 'node:module';
const {PNG}=createRequire(import.meta.url)('pngjs');
import * as THREE from '../public/blackroot/vendor/build/three.module.js';
import {MadgerHero,sampleFootGait,creamCoatAt,batchRigidParts,settlementGaitBlend} from '../public/blackroot/madger-hero.mjs';

const mobile=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=readFileSync(path.join(mobile,'assets/images/madger-mascot.webp'));
const shipped=readFileSync(path.join(mobile,'public/blackroot/assets/madger-official-face.webp'));
const sha=buffer=>createHash('sha256').update(buffer).digest('hex');
const fixture=(options={})=>({
 board:'overgrown',route:'rootway',routeSide:-1,routeStart:140,routeEnd:450,
 mode:'running',distance:200,time:20,x:0,vx:0,y:0,slide:0,slideAge:0,
 lastHurt:-10,...options
});

test('approved facial reference is shipped unmodified, not replaced by invented artwork',()=>{
 assert.equal(sha(shipped),sha(source));
 assert(source.length>30000);
});

test('modeled facial anatomy replaces the failed photograph projection',()=>{
 const portrait=new THREE.Texture(),hero=new MadgerHero(new THREE.Scene(),()=>0,portrait);
 try{
   assert(hero.root.isGroup);
   assert(hero.triangles>20000 && hero.triangles<55000);
   assert(hero.renderMeshCount<=28,'rigid batching must bound hero submissions');
   assert.equal(hero.root.getObjectByName('approved-face-projection'),undefined);
   const meshes=[];hero.root.traverse(node=>{if(node.isMesh)meshes.push(node);});
   assert(meshes.every(node=>node.material.map!==portrait),'full portrait must never be rendered on skin');
   for(const name of ['projecting-short-muzzle','projecting-triangular-nose','left-amber-iris','right-amber-iris','left-cheek-ruff','right-cheek-ruff','3d-chevron-tail-mesh'])
     assert(hero.root.getObjectByName(name),name+' missing');
   assert.equal(meshes.filter(node=>/^(left|right)-ear-rim$/.test(node.name)).length,2,'only two volumetric ears');
   const nose=hero.root.getObjectByName('projecting-triangular-nose');
   assert(nose.position.z<-.65,'side profile needs a genuinely projecting nose');
   const muzzle=hero.root.getObjectByName('projecting-short-muzzle');
   muzzle.geometry.computeBoundingBox();
   assert(muzzle.geometry.boundingBox.min.z<-.65,'muzzle geometry must protrude beyond the skull');
   const tail=hero.root.getObjectByName('3d-chevron-tail-mesh').geometry;
   assert(tail.attributes.position.count>2000 && tail.attributes.uv,'sharp tail shader requires continuous UVs');
   assert.equal(hero.mats.tail.customProgramCacheKey(),'madger-tail-sharp-chevron-v2');
   assert.deepEqual(hero.clawCount,{hands:[5,5],feet:[5,5]});
 }finally{hero.dispose();}
});

test('warm crown, rear stripe and small chest V are skin/fur marks, not a flat necklace',()=>{
 assert(creamCoatAt(0,.42,-.2,'head'));
 assert(creamCoatAt(0,-.25,.25,'head'));
 assert(!creamCoatAt(.3,.3,.2,'head'));
 assert(creamCoatAt(0,.2,.25,'body'));
 assert(creamCoatAt(.2,.29,-.2,'body'));
 assert(!creamCoatAt(.2,.13,-.2,'body'));
});

test('run, idle, jump and burrow animate geometry without changing any saved game values',()=>{
 const scene=new THREE.Scene(),hero=new MadgerHero(scene,()=>-3,new THREE.Texture());
 try {
   for(const state of [
     fixture({mode:'ready',distance:0}),
     fixture({mode:'running',distance:200}),
     fixture({mode:'running',distance:202,y:.8}),
     fixture({mode:'running',distance:204,slide:.72,slideAge:.15}),
     fixture({mode:'paused',distance:204,slide:0})
   ]) {
     const before=structuredClone(state);
     hero.update(state,state.time,false);
     assert.deepEqual(state,before,'character rendering modified deterministic game state');
     assert(hero.root.visible && hero.shadow.visible);
     assert.equal(hero.lastPose.faceTechnique,'modeled-3d');
     assert.equal(hero.lastPose.faceProjection,false);
     assert.equal(hero.lastPose.likenessStatus,'pending-visual-review');
     assert(hero.lastPose.patternedTail && hero.lastPose.rearCreamBlaze);
     assert(hero.lastPose.position.every(Number.isFinite));
     assert.equal(hero.lastPose.clawsPerPaw,5);
     assert(hero.root.position.x<-2,'route offset from the real game was lost');
   }
   hero.update(fixture({slide:.72,slideAge:.18}),40);
   assert(hero.lastPose.burrowing);
   hero.update(fixture({y:.9}),45);
   assert(hero.lastPose.jumping);
   const before=hero.tail.rotation.z;
   hero.update(fixture({y:0,distance:202}),47);
   assert.notEqual(hero.tail.rotation.z,before,'tail animation was fixed');
 }finally{hero.dispose();}
});


test('native portrait is a decoder-compatible PNG with identical approved RGBA pixels',()=>{
 const bytes=readFileSync(path.join(mobile,'assets/images/madger-mascot-native.png'));
 assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 const decoded=PNG.sync.read(bytes);
 assert.equal(decoded.width,1254);assert.equal(decoded.height,1254);
 // Hash of decoded approved WebP, independently checked with Pillow and sharp.
 assert.equal(sha(decoded.data),'deaedace5829d58ad744fe0fccba3fadeb264e7ba4c296c86fc2c8a4243f56b5');
});


test('planted paws follow the passing ground and swing feet clear it',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0,new THREE.Texture());
 try{
   for(let d=.04;d<5.6;d+=.04){
     hero.update(fixture({distance:d}),10);
     for(let i=0;i<2;i++){
       const gait=sampleFootGait(d,i*.5),foot=hero.feet[i];
       const p=foot.getWorldPosition(new THREE.Vector3());
       const q=foot.getWorldQuaternion(new THREE.Quaternion());
       assert(p.y>=-.212,'paw penetrated the ground');
       assert(Math.abs(new THREE.Euler().setFromQuaternion(q).x)<.001,'paw lost its horizontal contact');
       if(gait.contact){
         assert(Math.abs(p.y-(-.205))<.012,'stance paw floated above the ground');
         const next=sampleFootGait(d+.001,i*.5);
         if(next.contact)assert(Math.abs((next.z-gait.z)/.001-1)<1e-8,'stance slipped against the scrolling ground');
       } else assert(gait.lift>=0 && gait.lift<=.181);
     }
   }
 }finally{hero.dispose();}
});

test('burrow entry and exit ease into the pose instead of snapping',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0,new THREE.Texture());
 try{
   hero.update(fixture({slide:.82,slideAge:0}),10);const initial=hero.body.scale.y;
   hero.update(fixture({slide:.80,slideAge:.02}),10.02);const entering=hero.body.scale.y;
   hero.update(fixture({slide:.5,slideAge:.30}),10.3);const deep=hero.body.scale.y;
   hero.update(fixture({slide:.01,slideAge:.80}),10.8);const exit=hero.body.scale.y;
   assert.equal(initial,1);assert(entering<initial && entering>deep);assert(exit>.99);
 }finally{hero.dispose();}
});


test('full burrow dives beneath real terrain, then the result pose emerges with frozen timers',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0,new THREE.Texture());
 try{
   const state=fixture({slide:.5,slideAge:.3});hero.update(state,10);
   const bounds=new THREE.Box3().setFromObject(hero.root,true);
   assert(bounds.max.y<-.33,'a fully burrowing hero still clips through overhead hazards');
   hero.update({...state,mode:'won'},11);hero.update({...state,mode:'won'},11.3);
   assert(!hero.lastPose.burrowing,'frozen finished slide timer kept the hero underground');
 }finally{hero.dispose();}
});


test('arm skins and directional fur have outward triangle winding',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 try{
   const arm=hero.root.getObjectByName('continuous-shoulder-to-wrist').geometry;
   assert(arm.attributes.normal.getX(0)>.9,'front-side arm material would cull its exterior');
   assert(arm.attributes.normal.getX(12*21+10)<-.9,'opposite arm side must face outward too');
   const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),normal=new THREE.Vector3();
   for(const name of ['sculpted-cranium-and-crown-directional-fur','furred-paw-directional-fur','continuous-spine-and-chest-coat-directional-fur']){
     const geometry=hero.root.getObjectByName(name).geometry,position=geometry.attributes.position,normals=geometry.attributes.normal;
     for(let i=0;i<position.count;i+=3){
       a.fromBufferAttribute(position,i);b.fromBufferAttribute(position,i+1);c.fromBufferAttribute(position,i+2);
       const actual=b.sub(a).cross(c.sub(a));normal.fromBufferAttribute(normals,i);
       assert(actual.dot(normal)>0,name+' triangle '+i/3+' is inward-facing');
     }
   }
 }finally{hero.dispose();}
});


test('front smirk keeps restrained almond eyes and one small fang at viewer right',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 try{
   assert.equal(hero.root.userData.reference,'MADGER_Approved_Likeness.png');
   assert.equal(hero.root.getObjectByName('small-inset-signature-tooth'),undefined);
   const fangs=hero.head.children.filter(o=>o.name==='smirk-fang');
   assert.equal(fangs.length,1);
   const fang=fangs[0];
   assert(fang.userData.batchedSource && !fang.visible,'no duplicate draw after batching');
   hero.root.updateMatrixWorld(true);
   const box=new THREE.Box3().setFromObject(fang).getSize(new THREE.Vector3());
   assert(box.y>.035 && box.y<.065 && box.x<.045);
   const camera=new THREE.PerspectiveCamera(35,1,.01,10);
   camera.position.set(0,0,-2);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
   assert(fang.position.clone().project(camera).x>0,'front view must not be mirrored');
   const face=hero.head.children.filter(o=>o.visible && o.isMesh);
   function visibleAt(x){
     const origin=hero.head.localToWorld(new THREE.Vector3(x,-.326,-2));
     const ray=new THREE.Raycaster(origin,new THREE.Vector3(0,0,1));
     return ray.intersectObjects(face,false)[0]?.object.material;
   }
   assert.equal(visibleAt(-.153),hero.mats.eyeWhite,'smirk detail is visible on the batched mesh');
   assert.notEqual(visibleAt(.153),hero.mats.eyeWhite,'no mirrored tooth');
   for(const side of ['left','right']){
     const eye=hero.root.getObjectByName(side+'-sclera');
     assert(eye.scale.y<eye.scale.x,'neutral eyes must not return to tall surprised circles');
     const iris=hero.root.getObjectByName(side+'-amber-iris');
     assert(iris.scale.y<=.11,'iris height must fit beneath the lowered intent brow');
   }
 }finally{hero.dispose();}
});

test('continuous coat coordinates survive rigid batching without vertex-color patches',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 try{
   assert.equal(hero.mats.coat.vertexColors,false);
   assert.equal(hero.mats.coat.customProgramCacheKey(),'madger-continuous-coat-v1');
   let batches=0;
   hero.root.traverse(node=>{
     if(!node.isMesh||!node.visible||node.material!==hero.mats.coat)return;
     batches++;
     assert.equal(node.geometry.attributes.coatLocal.count,node.geometry.attributes.position.count);
     assert.equal(node.geometry.attributes.coatRegion.count,node.geometry.attributes.position.count);
   });
   assert(batches>5,'articulated coat batches must retain volumetric marking coordinates');
   const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};
   hero.mats.coat.onBeforeCompile(shader);
   assert(shader.vertexShader.includes('vCoatLocal=coatLocal'));
   assert(shader.fragmentShader.includes('smoothstep(-aa,aa,mark)'));
   assert(!shader.fragmentShader.includes('NaN'));
 }finally{hero.dispose();}
});

test('path tangent drives bounded smooth heading without a new lane command',async()=>{
 const {locomotionPose}=await import('../public/blackroot/locomotion.mjs');
 const road=(_s,d)=>d<=140?0:Math.min(6,(d-140)*.4);
 let prev=locomotionPose(null,fixture({id:'turn',distance:136,x:0,vx:0,speed:10}),1,road);
 const input=fixture({id:'turn',distance:141,x:0,vx:0,speed:10});
 const before=structuredClone(input),next=locomotionPose(prev,input,1.016,road);
 assert(next.yaw<prev.yaw);assert(Math.abs(next.yaw-prev.yaw)<.08);assert.deepEqual(input,before);
 prev=next;
 for(let i=0;i<60;i++)prev=locomotionPose(prev,fixture({id:'turn',distance:141+(i+1)*.1,x:0,vx:0,speed:10}),1.032+i*.016,road);
 assert(Math.abs(prev.yaw)<=.42&&Math.abs(prev.lean)<=.11);
});

test('hero retirement continues after a failing disposal or detach listener, once per owned resource',()=>{
 for(const fault of ['geometry','material','texture','root','shadow']){
  const scene=new THREE.Scene(),hero=new MadgerHero(scene,()=>0);
  const geometries=new Set([hero.shadow.geometry]),materials=new Set([...Object.values(hero.mats),hero.shadow.material]),textures=new Set();
  hero.root.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);materials.add(o.material);}});
  for(const m of Object.values(hero.mats))for(const t of [m.map,m.bumpMap,m.alphaMap])if(t)textures.add(t);
  const resources=[...geometries,...materials,...textures],counts=new Map();
  for(const r of resources)r.addEventListener('dispose',()=>counts.set(r,(counts.get(r)||0)+1));
  const marker=new Error('injected '+fault);
  const [target,event]=fault==='root'?[hero.root,'removed']:fault==='shadow'?[hero.shadow,'removed']:[(fault==='geometry'?geometries:fault==='material'?materials:textures).values().next().value,'dispose'];
  target.addEventListener(event,()=>{throw marker;});
  assert.throws(()=>hero.dispose(),error=>error===marker);
  assert.equal(hero.root.parent,null);
  assert.equal(hero.shadow.parent,null);
  assert(resources.every(r=>counts.get(r)===1),'owned resource was skipped or duplicated');
  assert.doesNotThrow(()=>hero.dispose());
  assert(resources.every(r=>counts.get(r)===1),'repeat retirement disposed a resource twice');
 }
});

test('rigid batching commits only after staging resources retire and rolls back failed batches',()=>{
 for(const fault of ['none','transform','conversion','second-attach','staging-dispose','attach-and-detach']){
  const group=new THREE.Group(),materials=[new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial()];
  const originals=materials.map(m=>new THREE.Mesh(new THREE.BoxGeometry(1,1,1),m));
  group.add(...originals);
  const owned=new Set(originals.map(o=>o.geometry)),disposed=new Map(),marker=new Error('injected '+fault);
  const originalDispose=THREE.BufferGeometry.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose=function(){disposed.set(this,(disposed.get(this)||0)+1);return originalDispose.call(this);};
  const originalClone=originals[0].geometry.clone.bind(originals[0].geometry);
  if(['transform','conversion','staging-dispose'].includes(fault))originals[0].geometry.clone=()=>{
   const g=originalClone();
   if(fault==='transform')g.applyMatrix4=()=>{throw marker;};
   if(fault==='conversion')g.toNonIndexed=()=>{throw marker;};
   if(fault==='staging-dispose')g.addEventListener('dispose',()=>{throw marker;});
   return g;
  };
  const add=group.add.bind(group);let attachCount=0;
  if(fault==='second-attach'||fault==='attach-and-detach')group.add=object=>{
   add(object);
   if(++attachCount===2){
    if(fault==='attach-and-detach')object.addEventListener('removed',()=>{throw new Error('secondary cleanup failure');});
    throw marker;
   }
   return group;
  };
  try{
   if(fault==='none'){
    batchRigidParts(group);
    assert.equal(group.children.length,4);
    assert(originals.every(o=>!o.visible&&o.userData.batchedSource));
    assert(group.children.slice(2).every(o=>o.visible&&o.userData.rigidBatch&&o.castShadow&&o.receiveShadow));
    assert.equal(disposed.size,4);
   }else{
    assert.throws(()=>batchRigidParts(group),error=>error===marker);
    assert.equal(group.children.length,2);
    assert(originals.every(o=>o.visible&&!o.userData.batchedSource&&o.parent===group));
    assert.equal(disposed.size,fault==='transform'||fault==='conversion'?1:6);
   }
   assert([...disposed].every(([g,count])=>!owned.has(g)&&count===1));
  }finally{
   THREE.BufferGeometry.prototype.dispose=originalDispose;
   for(const object of group.children)object.geometry.dispose();
   for(const material of materials)material.dispose();
  }
 }
});

test('hero constructor rolls back incomplete rig publication and orphan mesh attachment',()=>{
 const faults=['none','root-before','root-after','shadow-before','shadow-after-cleanup','mesh-before','mesh-after'];
 let fullResourceCount;
 for(const fault of faults){
  const scene=new THREE.Scene(),unrelated=new THREE.Group();scene.add(unrelated);
  const marker=new Error('initialization '+fault),counts=new Map();
  const prototypes=[THREE.BufferGeometry.prototype,THREE.Material.prototype,THREE.Texture.prototype];
  const disposers=prototypes.map(p=>p.dispose),add=scene.add.bind(scene),groupAdd=THREE.Group.prototype.add;
  let failedGeometry;
  for(let i=0;i<prototypes.length;i++)prototypes[i].dispose=function(){
   counts.set(this,(counts.get(this)||0)+1);return disposers[i].call(this);
  };
  scene.add=object=>{
   const root=object.name==='MADGER_AUTHORED_3D_RIG',shadow=object.name==='ground-contact-shadow';
   if(root&&fault==='root-before'||shadow&&fault==='shadow-before')throw marker;
   add(object);
   if(root&&fault==='root-after')throw marker;
   if(shadow&&fault==='shadow-after-cleanup'){
    object.geometry.addEventListener('dispose',()=>{throw new Error('secondary cleanup fault');});
    throw marker;
   }
   return scene;
  };
  THREE.Group.prototype.add=function(...objects){
   const object=objects[0],target=object?.name==='continuous-spine-and-chest-coat';
   if(target&&(fault==='mesh-before'||fault==='mesh-after')){
    failedGeometry=object.geometry;
    if(fault==='mesh-after')groupAdd.apply(this,objects);
    throw marker;
   }
   return groupAdd.apply(this,objects);
  };
  try{
   if(fault==='none'){
    const hero=new MadgerHero(scene,()=>0);
    assert.equal(scene.children.length,3);
    hero.dispose();fullResourceCount=counts.size;
    assert(fullResourceCount>100);
   }else{
    assert.throws(()=>new MadgerHero(scene,()=>0),error=>error===marker);
    if(fault.startsWith('mesh')){
     assert.equal(counts.get(failedGeometry),1,'failed mesh geometry was not retired');
     assert.equal([...counts.keys()].filter(r=>r.isMaterial).length,10);
     assert.equal([...counts.keys()].filter(r=>r.isTexture).length,1);
    }else{
     assert.equal(counts.size,fullResourceCount,'complete rig resources were not retired');
    }
   }
   assert.equal(scene.children.length,1,'partial rig remained in the scene');
   assert.equal(scene.children[0],unrelated);
   assert([...counts.values()].every(n=>n===1),'owned resource retired more than once');
  }finally{
   THREE.Group.prototype.add=groupAdd;
   prototypes.forEach((p,i)=>p.dispose=disposers[i]);
  }
 }
});

test('settlement gait blend is bounded, frame-rate stable and settles at rest',()=>{
 const simulate=hz=>{let w=0;for(let i=0;i<hz/4;i++)w=settlementGaitBlend(w,1,1/hz);return w;};
 assert(Math.abs(simulate(60)-simulate(120))<1e-12);
 assert(simulate(60)>.96&&simulate(60)<1);
 assert.equal(settlementGaitBlend(.4,9,0),.4);
 assert.equal(settlementGaitBlend(.4,9,NaN),.4);
 assert.equal(settlementGaitBlend(NaN,NaN,.1),0);
 let w=1;for(let i=0;i<60;i++){const next=settlementGaitBlend(w,0,1/60);assert(next<=w&&next>=0);w=next;}
 assert.equal(w,0);
 assert(settlementGaitBlend(0,.05,.25)<.01);
});

test('real hero rig blends settlement start and stop without changing saved state or transit poses',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 const state={id:'hub',board:'overgrown',route:'main',mode:'running',distance:0,x:0,vx:0,y:0,speed:0,slide:0,slideAge:0,time:0,hubGaitDelta:1/60,hubGaitSpeed:0};
 const pose=()=>[hero.body.position.y,hero.body.rotation.x,...hero.arms.map(a=>a.rotation.x),...hero.feet.flatMap(f=>f.getWorldPosition(new THREE.Vector3()).toArray())];
 const update=()=>{const before=structuredClone(state);hero.update(state,state.time);hero.root.position.set(0,-.125,0);hero.root.rotation.y=0;hero.root.updateMatrixWorld(true);assert.deepEqual(state,before);assert(pose().every(Number.isFinite));};
 try{
  update();assert.equal(hero.hubGaitWeight,0);
  for(let i=0;i<90;i++){state.time+=1/60;state.distance+=.9/60;state.hubGaitSpeed=.9;update();}
  assert.equal(hero.hubGaitWeight,1);
  assert.deepEqual(hero.lastPose.footContacts,[0,.5].map(phase=>sampleFootGait(state.distance,phase).contact));
  const before=pose();state.mode='ready';state.hubGaitSpeed=0;state.hubGaitDelta=0;update();
  assert.deepEqual(pose(),before,'zero-time frame cannot snap the limbs');
  state.hubGaitDelta=1/60;state.time+=1/60;update();
  assert(hero.hubGaitWeight>.7&&hero.hubGaitWeight<1);
  assert(Math.abs(hero.arms[0].rotation.x-before[2])<.16);
  for(let i=0;i<60;i++){state.time+=1/60;update();}
  assert.equal(hero.hubGaitWeight,0);assert.equal(hero.arms[0].rotation.x,-.08);
  assert.equal(hero.body.rotation.x,0);assert(hero.lastPose.footContacts.every(c=>!c));
  const legacy={...state,id:'legacy',mode:'running',distance:5,time:10};delete legacy.hubGaitDelta;delete legacy.hubGaitSpeed;
  hero.update(legacy,10);assert.equal(hero.hubGaitWeight,undefined);
  assert.equal(hero.arms[0].rotation.x,-.50*Math.sin(legacy.distance/2.8*Math.PI*2));
  assert(hero.root.getObjectByName('smirk-fang'));
 }finally{hero.dispose();}
});

test('both arms have closed rounded shoulders and wrists at the original triangle budget',()=>{
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 try{
  for(const arm of hero.arms){
   const g=arm.getObjectByName('continuous-shoulder-to-wrist').geometry;
   const {position:p,normal:n}=g.attributes,index=g.index.array;
   assert.equal(index.length/3,960);
   const point=(i,a=p)=>new THREE.Vector3().fromBufferAttribute(a,i);
   // Count physical edges, welding coincident UV seam vertices for the test.
   const keys=Array.from({length:p.count},(_,i)=>point(i).toArray().map(v=>Math.round(v*1e6)).join(','));
   const edges=new Map();
   let peak=0;
   for(let i=0;i<index.length;i+=3){
    const ids=index.slice(i,i+3),a=point(ids[0]),b=point(ids[1]),c=point(ids[2]);
    const face=b.sub(a).cross(c.sub(a));
    assert(face.lengthSq()>1e-14,'degenerate arm triangle');
    ids.forEach((id,k)=>{
     assert(face.dot(point(id,n))>0,'inconsistent arm shading normal');
     if(p.getY(id)>p.getY(peak))peak=id;
     const from=keys[id],to=keys[ids[(k+1)%3]];
     const key=from<to?from+'|'+to:to+'|'+from;
     const record=edges.get(key)??{count:0,balance:0};
     record.count++;record.balance+=from<to?1:-1;edges.set(key,record);
    });
   }
   for(const e of edges.values())assert(e.count===2&&e.balance===0,'open or flipped arm edge');
   assert(p.getY(peak)>.08&&n.getY(peak)>.95,'shoulder must rise above its socket and face up');
  }
 }finally{hero.dispose();}
});

test('rigid hero indices preserve every triangle corner, coat seam and blink target',async()=>{
 const {mergeGeometries}=await import('../public/blackroot/vendor/examples/jsm/utils/BufferGeometryUtils.js');
 const hero=new MadgerHero(new THREE.Scene(),()=>0);
 const bits=a=>new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length);
 const payload=g=>Object.values(g.attributes).reduce((n,a)=>n+a.array.byteLength,0)
  +(g.index?.array.byteLength??0)+Object.values(g.morphAttributes).flat().reduce((n,a)=>n+a.array.byteLength,0);
 let corners=0,vertices=0,before=0,after=0,blinkCorners=0;
 try{
  hero.root.updateMatrixWorld(true);
  hero.root.traverse(mesh=>{
   if(!mesh.isMesh||!mesh.visible||!mesh.userData.rigidBatch)return;
   const group=mesh.parent,inverse=group.matrixWorld.clone().invert(),parts=[];
   let expected,expanded;
   try{
    for(const source of group.children){
     if(!source.userData.batchedSource||source.material!==mesh.material)continue;
     let g=source.geometry.clone();g.applyMatrix4(inverse.clone().multiply(source.matrixWorld));
     if(g.index){const flat=g.toNonIndexed();g.dispose();g=flat;}
     parts.push(g);
    }
    expected=mergeGeometries(parts,false);assert(expected);
    const actual=mesh.geometry;expanded=actual.index?actual.toNonIndexed():actual;
    assert.deepEqual(Object.keys(expanded.attributes),Object.keys(expected.attributes));
    for(const name of Object.keys(expected.attributes))assert.deepEqual(bits(expanded.attributes[name]),bits(expected.attributes[name]),mesh.name+' '+name);
    corners+=expected.attributes.position.count;vertices+=actual.attributes.position.count;
    before+=payload(expected);after+=payload(actual);
    if(hero.eyes.includes(mesh)){
     const closed=expected.attributes.position.clone();
     for(let i=0;i<closed.count;i++){
      if(closed.getY(i)<-.21)continue;
      const x=closed.getX(i);closed.setXYZ(i,x,-.038+.084*(Math.abs(x)-.22),-.314);
     }
     assert.deepEqual(bits(expanded.morphAttributes.position[0]),bits(closed));
     before+=closed.array.byteLength;blinkCorners+=closed.count;
    }
   }finally{parts.forEach(g=>g.dispose());expected?.dispose();if(expanded&&expanded!==mesh.geometry)expanded.dispose();}
  });
  assert.equal(corners,hero.triangles*3);assert(blinkCorners>0);
  assert(vertices<corners*.5,'retain exact shared corners rather than expanded triangle arrays');
  assert(after<before*.5,'indexed vertex, morph and index payload should be smaller');
 }finally{hero.dispose();}
});


test('rigid indexing never treats a hash collision as an equal vertex',()=>{
 // These custom attribute words are intentionally distinct but share the
 // same initial slot in a 256-entry hash table. Position bits are all zero.
 const bucket=v=>{
  let h=2166136261;
  for(const w of [0,0,0,v])h=Math.imul(h^w,16777619);
  h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);
  return (h^(h>>>16))&255;
 };
 const words=[0,0x80000000,0x7fc00001,0x7fc00002];
 for(let v=1;words.length<16;v++)if(bucket(v)===bucket(1))words.push(v);
 assert.equal(new Set(words.slice(4).map(bucket)).size,1);
 const group=new THREE.Group(),material=new THREE.MeshStandardMaterial(),g=new THREE.BufferGeometry();
 const count=96,custom=new Float32Array(count),raw=new Uint32Array(custom.buffer);
 for(let i=0;i<count;i++)raw[i]=words[i%words.length];
 g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*3),3));
 g.setAttribute('custom',new THREE.BufferAttribute(custom,1));
 group.add(new THREE.Mesh(g,material));
 try{
  batchRigidParts(group);
  const actual=group.children[1].geometry,attribute=actual.attributes.custom;
  assert.equal(actual.attributes.position.count,words.length);
  assert.deepEqual([...new Uint32Array(attribute.array.buffer,attribute.array.byteOffset,attribute.array.length)],words);
  assert.deepEqual([...actual.index.array],Array.from({length:count},(_,i)=>i%words.length));
  assert.deepEqual([...new Uint32Array(raw.buffer)],Array.from({length:count},(_,i)=>words[i%words.length]));
 }finally{for(const object of group.children)object.geometry.dispose();material.dispose();}
});

test('all settlement rigs blend measured gait and defer only redundant world-matrix passes',()=>{
 for(const id of ['hub','latchford','reedbank','millmere']){
  const eagerScene=new THREE.Scene(),deferredScene=new THREE.Scene();
  const eager=new MadgerHero(eagerScene,()=>0),deferred=new MadgerHero(deferredScene,()=>0);
  const instrument=hero=>{let calls=0;hero.root.traverse(node=>{const update=node.updateMatrixWorld;node.updateMatrixWorld=function(force){calls++;return update.call(this,force);};});return ()=>calls;};
  const eagerCalls=instrument(eager),deferredCalls=instrument(deferred);
  const pose=hero=>{const matrices=[];hero.root.traverse(node=>matrices.push([...node.matrixWorld.elements]));return matrices;};
  let distance=0,time=0;
  try{
   for(let i=0;i<240;i++){
    const dt=[1/60,1/30,0,1/120,1/20][i%5];
    const speed=i<20?0:i<50?.35:i<120?2:i<145?.05:0;
    distance+=dt*speed;time+=dt;
    const state={id,board:'overgrown',route:'main',mode:dt*speed>.0008?'running':'ready',distance,x:0,vx:0,y:0,speed,slide:0,slideAge:0,time,hubGaitDelta:dt,hubGaitSpeed:speed};
    const before=structuredClone(state),calm=i%47===0;
    eager.update({...state,id:'hub'},time,calm);deferred.update(state,time,calm,true);
    for(const h of [eager,deferred]){h.root.position.set(Math.sin(i*.05)*5,Math.sin(i*.02)*.2-.125,Math.cos(i*.04)*7);h.root.rotation.y=i*.023;}
    eager.root.updateMatrixWorld(true);
    // WebGLRenderer updates the scene hierarchy before its culling/draw pass.
    eagerScene.updateMatrixWorld();deferredScene.updateMatrixWorld();
    assert.deepEqual(state,before);assert.deepEqual(deferred.lastPose,eager.lastPose);assert.equal(deferred.hubGaitWeight,eager.hubGaitWeight);
    assert.deepEqual(pose(deferred),pose(eager));
    if(i===50)assert(deferred.hubGaitWeight>0&&deferred.hubGaitWeight<1);
   }
   assert.equal(deferred.hubGaitWeight,0);
   assert.equal(eagerCalls(),3*deferredCalls());
   // Non-settlement callers still publish current matrices immediately.
   deferred.update(fixture({id:'route',distance:90,x:2}),10);
   assert.equal(deferred.hubGaitWeight,undefined);
   assert.equal(deferred.root.matrixWorld.elements[12],2);
  }finally{eager.dispose();deferred.dispose();}
 }
});
