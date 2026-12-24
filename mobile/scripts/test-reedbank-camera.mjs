import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';
import {createReedbankLayout,REEDBANK_FLOOR as F} from '../public/blackroot/reedbank-layout.mjs';
const previousWindow=globalThis.window;globalThis.window={};
const {buildReedbankKitchen,updateReedbankBasket,createReedbankCutaway}=await import('../public/blackroot/reedbank-scene.mjs');
if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;

function fixture(t){
 const blueprint=JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/reedbank-kitchen-3.1.json',import.meta.url)));
 const layout=createReedbankLayout(blueprint),scene=new T.Scene(),m={};
 for(const key of ['floor','closedFloor','plaster','cutaway','door','wood','cover','basket','weave','clay','token','iron','marker']){
  const ghost=key==='cutaway';
  m[key]=new T.MeshStandardMaterial({name:key,transparent:ghost,opacity:ghost?.12:1,depthWrite:!ghost});
 }
 const ownedGhosts=new Set();
 const kitchen=buildReedbankKitchen(scene,layout,m),camera=new T.PerspectiveCamera(58,430/920,.08,80);
 const state=layout.spawnAt();camera.position.set(state.x,F+5.2,-state.n+6.2);
 const solids=[];scene.updateMatrixWorld(true);
 scene.traverseVisible(o=>{if(o.isMesh&&o.userData.rigidBatch)solids.push(o);});
 const ray=new T.Raycaster(),dir=new T.Vector3();
 function hits(x,y,z,origin=camera.position){
  dir.set(x,y,z).sub(origin);ray.far=dir.length()-.001;ray.set(origin,dir.normalize());
  return ray.intersectObjects(solids,false).map(hit=>{
   const mat=hit.object.material;
   return Array.isArray(mat)?mat[hit.face.materialIndex]:mat;
  });
 }
 t.after(()=>{
  const owned=new Set([...Object.values(m),...ownedGhosts]);
  scene.traverse(o=>{o.geometry?.dispose();if(o.material)for(const material of [o.material].flat())owned.add(material);});
  for(const material of owned)material.dispose();
 });
 return {scene,m,kitchen,layout,camera,state,hits,solids,ownedGhosts,install:()=>createReedbankCutaway(scene,kitchen,m,material=>ownedGhosts.add(material))};
}

test('south entrance obscures real paw sightlines before the first cutaway and stays physically closed after it',t=>{
 const {scene,m,camera,state,hits,layout,install}=fixture(t);
 const hero=new MadgerHero(scene,()=>0,null,()=>0);
 try{
  hero.update({id:'reedbank',board:'overgrown',route:'main',mode:'ready',distance:0,x:0,vx:0,y:0,speed:0,slide:0,slideAge:0,time:0},0,false);
  hero.root.position.set(state.x,F-.125,-state.n);hero.root.updateMatrixWorld(true);
  const paws=hero.feet.map(foot=>{
   const b=new T.Box3().setFromObject(foot,true),p=b.getCenter(new T.Vector3());
   p.y=b.max.y-.02;assert(p.y>F);return p.toArray();
  });
  assert.equal(paws.length,2);
  for(const p of paws)assert(hits(...p).includes(m.door),'must reproduce the opaque spawn obstruction');
  const before=structuredClone(state),eye=camera.position.clone(),geometry=structuredClone(layout.solids());
  const update=install();assert.equal(update(camera,state),true);
  for(const p of paws){
   const materials=hits(...p);assert(materials.some(mat=>mat.name===m.door.name+'-cutaway'));
   assert(materials.every(mat=>mat.transparent&&!mat.depthWrite&&mat.opacity<=.12));
  }
  assert.deepEqual(state,before);assert(camera.position.equals(eye));
  assert.deepEqual(layout.solids(),geometry);
  assert.equal(layout.groundAt(-120,-9.7,F),null);
  // The other five panels retain their original opaque wood in the same batch.
  for(const door of layout.closedDoors){
   const [x,n,w,d]=door.box,along=w>d;
   const from=new T.Vector3(x+(along?0:.23),F+.8,-n+(along?.23:0));
   const through=hits(x,F+.8,-n,from);
   assert(through.some(mat=>door.id==='South entrance'?mat.name===m.door.name+'-cutaway':mat===m.door),door.id);
  }
  camera.position.z=-state.n-6.2;assert(update(camera,state));
  assert(hits(-120,F+.8,10,new T.Vector3(-120,F+.8,9.6)).includes(m.door),'reverse the orbit to restore the entrance');
 }finally{hero.dispose();}
});

test('camera sweep across public rooms and pitch/zoom extremes leaves the full silhouette clear',t=>{
 const {hits,camera,install,layout}=fixture(t),update=install();
 let samples=0;
 for(let x=-131.5;x<-108;x+=1.31)for(let n=-9.5;n<9.6;n+=1.22){
  if(layout.groundAt(x,n)===null)continue;
  for(const [zoom,pitch] of [[9,4.2],[6.2,5.2],[5.2,7.5]])for(let k=0;k<12;k++){
   const a=k*Math.PI/6,dx=Math.sin(a),dz=Math.cos(a);
   camera.position.set(x+zoom*dx,F+pitch,-n+zoom*dz);update(camera,{x,n});
   for(const [side,h] of [[0,.06],[-.31,.14],[.31,.14],[0,1],[-.46,1.1],[.46,1.1],[0,2.1]]){
    const opaque=hits(x+side*dz,F+h,-n-side*dx).find(mat=>!mat.transparent||mat.depthWrite);
    assert(!opaque,'opaque '+opaque?.name+' at '+[x,n,zoom,pitch,k,side,h]);samples++;
   }
  }
 }
 assert(samples>23000);t.diagnostic(samples+' representative sightlines through the real rendered batches');
});

test('partition changes preserve triangles, never rebuild geometry and do not upload on stable frames',t=>{
 const {solids,camera,state,m,install}=fixture(t),update=install();
 const pairs=solids.filter(o=>Array.isArray(o.material));assert.equal(pairs.length,2);
 const geometry=pairs.map(o=>o.geometry),indices=geometry.map(g=>g.index);
 const versions=()=>indices.map(index=>index.version);
 update(camera,state);
 const version=versions();
 for(let i=0;i<90;i++)assert.equal(update(camera,state),false);
 assert.equal(update({position:{x:NaN,y:8,z:0}},state),false);
 assert.equal(update(camera,{x:1,n:NaN}),false);
 assert.deepEqual(versions(),version);
 for(let i=0;i<=12;i++){
  camera.position.set(state.x+6.2*Math.sin(i*Math.PI/6),F+5.2,-state.n+6.2*Math.cos(i*Math.PI/6));
  update(camera,state);
  let calls=0;
  for(const o of solids)calls+=Array.isArray(o.material)?o.geometry.groups.filter(g=>g.count).length:1;
  assert(calls<=solids.length+2);
  pairs.forEach((o,j)=>{
   const g=o.geometry;assert.equal(g,geometry[j]);assert.equal(g.index,indices[j]);
   assert.equal(o.material[1].name,o.material[0].name+'-cutaway');assert(o.material[1].transparent&&!o.material[1].depthWrite);
   const [a,b]=g.groups;
   assert.equal(a.start,0);assert.equal(b.start,a.count);assert.equal(a.count+b.count,g.attributes.position.count);
   assert.equal(a.count%3,0);assert.equal(b.count%3,0);
   assert.deepEqual(Array.from(g.index.array).sort((x,y)=>x-y),Array.from({length:g.index.count},(_,k)=>k));
   for(let k=0;k<g.index.count;k+=3){
    assert.equal(g.index.getX(k+1),g.index.getX(k)+1);assert.equal(g.index.getX(k+2),g.index.getX(k)+2);
   }
  });
 }
 assert.equal(m.door.transparent,false);assert.equal(m.plaster.transparent,false);
});

test('a temporarily faded home basket is restored on pickup and never fades during the carry',t=>{
 const {kitchen,camera,m,install}=fixture(t),update=install(),basket=kitchen.basket;
 const parts=basket.children.filter(o=>o.userData.rigidBatch),materials=parts.map(o=>o.material);
 const state={x:-123.35,n:-3.68,heading:0};
 camera.position.set(state.x,F+4.2,-state.n-9);update(camera,state);
 assert(parts.every((o,i)=>o.material.name===materials[i].name+'-cutaway'));
 for(const stage of [2,3]){
  updateReedbankBasket(kitchen,state,stage);update(camera,state);
  parts.forEach((o,i)=>assert.equal(o.material,materials[i]));
 }
 updateReedbankBasket(kitchen,state,4);update(camera,state);assert(parts.every((o,i)=>o.material.name===materials[i].name+'-cutaway'));
 camera.position.z=-state.n+6;update(camera,state);
 parts.forEach((o,i)=>assert.equal(o.material,materials[i]));
});

test('mounted cutaway uses the damped camera and current basket before the same frame draws',()=>{
 const src=fs.readFileSync(new URL('../public/blackroot/reedbank-scene.mjs',import.meta.url),'utf8');
 const tick=src.slice(src.indexOf('const tick=frameGuard.wrap('));
 assert(src.includes('const updateCutaway=createReedbankCutaway(scene,kitchen,m,meshResources.addMaterial);'));
 assert(tick.indexOf('updateReedbankBasket(kitchen,state,stage)')>=0);
 assert.match(tick,/updateReedbankBasket\(kitchen,state,stage\)[\s\S]*?camera\.lookAt\(look\);\s*updateCutaway\(camera,state\);[\s\S]*?renderer\.render\(scene,camera\)/);
});


test('cutaway materials retain authored PBR appearance and are owned even before first draw',t=>{
 const {m,ownedGhosts,install,camera,state}=fixture(t);
 const texture=new T.Texture();t.after(()=>texture.dispose());
 for(const material of [m.door,m.plaster,m.wood,m.basket,m.weave]){
  material.color.set('#516a83');material.map=texture;material.normalMap=texture;material.roughness=.73;material.metalness=.17;material.normalScale.set(.3,.4);
 }
 const update=install(),count=ownedGhosts.size;
 assert(count>=5);
 for(const material of [m.door,m.plaster,m.wood,m.basket,m.weave]){
  const matches=[...ownedGhosts].filter(ghost=>ghost.name===material.name+'-cutaway');assert.equal(matches.length,1);
  const [ghost]=matches;assert.notEqual(ghost,material);assert(ghost.color.equals(material.color));
  for(const key of ['map','normalMap','roughness','metalness','side'])assert.equal(ghost[key],material[key]);
  assert(ghost.normalScale.equals(material.normalScale));assert(ghost.transparent&&!ghost.depthWrite&&ghost.opacity===.12);
  assert(!material.transparent&&material.depthWrite&&material.opacity===1);
 }
 for(let i=0;i<24;i++){
  const a=i*Math.PI/12;camera.position.set(state.x+6.2*Math.sin(a),F+5.2,-state.n+6.2*Math.cos(a));update(camera,state);
 }
 assert.equal(ownedGhosts.size,count,'orbit must reuse the same owned ghost materials');
});
