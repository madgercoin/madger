import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createLatchfordLayout,LATCHFORD_STATIONS,latchfordRoadPieces} from '../public/blackroot/latchford-layout.mjs';
const previousWindow=globalThis.window;globalThis.window={};
const {createLatchfordCutaway,createLatchfordStaticCulling}=await import('../public/blackroot/latchford-scene.mjs');
if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
const publicRoot=new URL('../public/blackroot/',import.meta.url);
const source=fs.readFileSync(new URL('latchford-scene.mjs',publicRoot),'utf8');
const canonical=fs.readFileSync(new URL('canon/latchford-3.0.json',publicRoot));
function fixture(t){
 // Execute the actual existing production mesh builder. Only its canvas text
 // sink is omitted: no WebGL, browser, mock walls or generated player progress.
 const document={createElement(){return {getContext(){return {fillRect(){},strokeRect(){},fillText(){}};}};}};
 const body=source.slice(source.indexOf('function boxGeometry('),source.indexOf('function drawMap('));
 const build=new Function('T','document','LATCHFORD_STATIONS','latchfordRoadPieces','GOLD','CREAM','createLatchfordStaticCulling',body+';return buildSettlement;')(T,document,LATCHFORD_STATIONS,latchfordRoadPieces,'#ffd37f','#f9ecd3',createLatchfordStaticCulling);
 const scene=new T.Scene(),textures=new Set(),materials=Object.fromEntries(['ground','paving','stone','plaster','wood','floor','roof','door','window','cloth','water','marker'].map(name=>[name,new T.MeshStandardMaterial({name,side:name==='roof'?T.DoubleSide:T.FrontSide})]));
 const layout=createLatchfordLayout(JSON.parse(canonical)),town=build(scene,layout,materials,textures);
 scene.updateMatrixWorld(true);
 const cutaway=createLatchfordCutaway(layout,town.upper,town.accordRoof);
 t.after(()=>{town.staticCulling.dispose();const geometries=new Set(),allMaterials=new Set();scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry)geometries.add(o.geometry);if(o.material)allMaterials.add(o.material);});for(const g of geometries)g.dispose();for(const m of allMaterials)m.dispose();for(const texture of textures)texture.dispose();});
 return {scene,layout,town,cutaway};
}
function cameraFor(state,orbit=0,height=4.2,arm=6.2){
 const camera=new T.PerspectiveCamera(58,480/960,.08,650);
 camera.position.set(state.x+Math.sin(orbit)*arm,height,-state.n+Math.cos(orbit)*arm);
 camera.lookAt(state.x,1.3,-state.n);camera.updateWorldMatrix(true,false);return camera;
}
const values=town=>[town.accordRoof.material.opacity,...town.upper.map(wall=>wall.material.opacity)];
const near=(actual,expected,message)=>assert(Math.abs(actual-expected)<1e-9,message??(actual+' != '+expected));
function indices(layout,axis,coordinate){
 return layout.wallSegments.flatMap((wall,i)=>wall.orientation===axis&&Math.abs(wall.box[axis==='V'?0:1]-coordinate)<1e-9?[i]:[]);
}
function opaque(town,ids){for(const i of ids){near(town.upper[i].material.opacity,1,'non-blocking wall '+i+' lost its volume');assert.equal(town.upper[i].material.depthWrite,true);}}
function faded(town,ids){assert(ids.length>0);assert(ids.some(i=>town.upper[i].material.opacity<.11),'expected near-wall section did not reveal the character');}
function geometryDigest(scene){
 const hash=crypto.createHash('sha256');scene.updateMatrixWorld(true);
 scene.traverse(o=>{
  hash.update(o.type);hash.update(JSON.stringify(o.matrixWorld.elements));
  if(o.geometry){for(const key of Object.keys(o.geometry.attributes).sort()){hash.update(key);const a=o.geometry.attributes[key].array;hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));}if(o.geometry.index){const a=o.geometry.index.array;hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));}}
  if(o.isInstancedMesh){hash.update(String(o.count));for(const attr of [o.instanceMatrix,o.instanceColor])if(attr){const a=attr.array;hash.update(Buffer.from(a.buffer,a.byteOffset,a.byteLength));}}
 });return hash.digest('hex');
}

test('courtyard arrival retains the complete exterior; both measured doorway approaches ramp only the roof',t=>{
 for(const [x,n,roofOpacity] of [[-120,-11,1],[-120,-10,1],[-120,-9,.5],[-120,9,.5],[-120,10,1],[-131,0,1],[-109,0,1]]){
  const f=fixture(t),state={x,n};f.cutaway.update(cameraFor(state,0,5.2,10.4),state,0);
  near(f.town.accordRoof.material.opacity,roofOpacity);opaque(f.town,f.layout.wallSegments.map((_,i)=>i));
 }
 const f=fixture(t),state={x:-120,n:-5.2};f.cutaway.update(cameraFor(state),state,0);
 near(f.town.accordRoof.material.opacity,0);assert.equal(f.town.accordRoof.visible,false);
 // The recorded 2.4 m south entry remains clear; revealing the interior must
 // not require fading the whole facade or the passage's parallel walls.
 opaque(f.town,f.layout.wallSegments.map((_,i)=>i));
});

test('the arrival name clears the unchanged roof at frontal courtyard and approach pitch extremes',t=>{
 const f=fixture(t),sign=f.town.signs[0],roof=f.town.accordRoof;
 assert.equal(sign.material.depthTest,true);near(sign.position.y,3);near(sign.scale.x,7);near(sign.scale.y,7*96/512);
 assert.equal(sign.userData.labelWidth,7);
 const ray=new T.Raycaster(),right=new T.Vector3(),up=new T.Vector3();
 const blocked=(camera,center,u,v)=>{
  right.setFromMatrixColumn(camera.matrixWorld,0);up.setFromMatrixColumn(camera.matrixWorld,1);
  const point=center.clone().addScaledVector(right,u*sign.scale.x).addScaledVector(up,v*sign.scale.y),direction=point.clone().sub(camera.position);
  ray.set(camera.position,direction.clone().normalize());ray.near=0;ray.far=direction.length()-1e-6;
  return ray.intersectObject(roof,false).length>0;
 };
 let samples=0;
 for(const n of [-11,-10,-9,-8.2])for(const height of [3.2,5.2,10])for(const arm of [7.5,10.4,18]){
  const camera=cameraFor({x:-120,n},0,height,arm);
  // The actual screen cap only shrinks the billboard. Checking its full world
  // size conservatively proves clearance independently of the sizing formula.
  for(const u of [-.5,0,.5])for(const v of [-.5,0,.5]){
   assert.equal(blocked(camera,sign.position,u,v),false,'roof clipped arrival name '+JSON.stringify({n,height,arm,u,v}));samples++;
  }
 }
 assert.equal(samples,324);
 const arrival=cameraFor({x:-120,n:-11},0,5.2,10.4),oldCenter=new T.Vector3(-120,3,8.14);
 assert(blocked(arrival,oldCenter,0,.5),'regression must expose the original opaque-gable overlap');
 for(let i=1;i<f.town.signs.length;i++){
  const b=f.layout.source.settlement.signature_buildings[i],other=f.town.signs[i];
  assert.deepEqual(other.position.toArray(),[b.center_m[0],3,-b.center_m[1]+b.depth_m/2+.14]);
 }
});

test('opposite camera orbits reveal different near walls and preserve far and side room volume',t=>{
 const state={x:-126,n:4};
 const south=fixture(t);south.cutaway.update(cameraFor(state),state,0);
 faded(south.town,indices(south.layout,'H',2));
 opaque(south.town,indices(south.layout,'H',8));
 opaque(south.town,indices(south.layout,'V',-130));
 opaque(south.town,indices(south.layout,'V',-118));
 const north=fixture(t);north.cutaway.update(cameraFor(state,Math.PI),state,0);
 faded(north.town,indices(north.layout,'H',8));
 opaque(north.town,indices(north.layout,'H',2));
 opaque(north.town,indices(north.layout,'V',-130));
 assert(south.town.upper.filter(w=>w.material.opacity===1).length>=9);
 assert(north.town.upper.filter(w=>w.material.opacity===1).length>=9);
});

test('silhouette padding never fades a wall behind a player standing near its collision clearance',t=>{
 const cases=[
  {state:{x:-129.45,n:-3},orbit:Math.PI/2,axis:'V',plane:-130},
  {state:{x:-110.55,n:-3},orbit:-Math.PI/2,axis:'V',plane:-110},
  {state:{x:-123.2,n:7.45},orbit:0,axis:'H',plane:8},
  {state:{x:-126,n:-7.45},orbit:Math.PI,axis:'H',plane:-8},
  {state:{x:-122.55,n:0},orbit:-Math.PI/2,axis:'V',plane:-122},
  {state:{x:-117.45,n:0},orbit:Math.PI/2,axis:'V',plane:-118},
 ];
 for(const {state,orbit,axis,plane} of cases){
  const f=fixture(t);assert.equal(f.layout.groundAt(state.x,state.n,0),0,'test actor must occupy valid physical clearance '+JSON.stringify(state));
  f.cutaway.update(cameraFor(state,orbit,5.2),state,0);opaque(f.town,indices(f.layout,axis,plane));
 }
});

test('an independent Three ray/geometry-box oracle sees no solid wall across the character sight lines',t=>{
 let blockers=0,poses=0;
 for(const [x,n] of [[-120,-5.2],[-126,-3],[-114,-3],[-126,5],[-114,5],[-120,5.2]])for(const orbit of [0,Math.PI/4,Math.PI/2,Math.PI,Math.PI*1.5]){
  const f=fixture(t),state={x,n},camera=cameraFor(state,orbit);f.cutaway.update(camera,state,0);poses++;
  for(const wall of f.town.upper){
   const bounds=new T.Box3().setFromObject(wall);
   for(const height of [.85,1.5,2.15]){
    const target=new T.Vector3(x,height,-n),direction=target.clone().sub(camera.position),length=direction.length();
    const hit=new T.Ray(camera.position,direction.normalize()).intersectBox(bounds,new T.Vector3());
    if(hit&&hit.distanceTo(camera.position)<length-1e-7){blockers++;assert(wall.material.opacity<.11,'actual foreground wall still hides body');}
   }
  }
  assert(f.town.upper.some(w=>w.material.opacity===1),'whole-house fading returned');
 }
 assert.equal(poses,30);assert(blockers>20,'oracle did not cover enough actual wall intersections');
});

test('a high unobstructed camera preserves every wall even while the roof is open',t=>{
 const f=fixture(t),state={x:-120,n:0};f.cutaway.update(cameraFor(state,0,18,3),state,0);
 near(f.town.accordRoof.material.opacity,0);opaque(f.town,f.layout.wallSegments.map((_,i)=>i));
});

test('opacity eases independently across entry, orbit and exit instead of popping',t=>{
 const f=fixture(t),outside={x:-120,n:-11},inside={x:-126,n:4};
 f.cutaway.update(cameraFor(outside),outside,0);
 const southCamera=cameraFor(inside),northCamera=cameraFor(inside,Math.PI);
 f.cutaway.update(southCamera,inside,1/60);
 const partition=indices(f.layout,'H',2).find(i=>f.town.upper[i].material.opacity<1);
 assert.notEqual(partition,undefined);const first=f.town.upper[partition].material.opacity;
 assert(first>.1&&first<1);assert(f.town.accordRoof.material.opacity>0&&f.town.accordRoof.material.opacity<1);
 for(let i=0;i<90;i++)f.cutaway.update(southCamera,inside,1/60);
 assert(f.town.upper[partition].material.opacity<.101);assert.equal(f.town.upper[partition].material.depthWrite,false);
 const before=f.town.upper[partition].material.opacity;f.cutaway.update(northCamera,inside,1/60);
 assert(f.town.upper[partition].material.opacity>before&&f.town.upper[partition].material.opacity<1);
 const now=values(f.town);f.cutaway.update(southCamera,inside,0);assert.deepEqual(values(f.town),now,'zero-time lifecycle frame snapped a wall');
 for(let i=0;i<120;i++)f.cutaway.update(cameraFor(outside),outside,1/60);
 assert(values(f.town).every(v=>v>.999));assert.equal(f.town.accordRoof.visible,true);assert.equal(f.town.accordRoof.material.depthWrite,true);assert(f.town.upper.every(w=>w.material.depthWrite));
});

test('cold interior reentry has no first-draw opaque flash and invalid timing cannot hide geometry',t=>{
 const f=fixture(t),state={x:-126,n:4},camera=cameraFor(state);
 f.cutaway.update(camera,state,0);faded(f.town,indices(f.layout,'H',2));near(f.town.accordRoof.material.opacity,0);
 const before=values(f.town);
 for(const dt of [NaN,Infinity,-1]){assert.equal(f.cutaway.update(cameraFor(state,Math.PI),state,dt),false);assert.deepEqual(values(f.town),before);}
 const invalidCamera=cameraFor(state);invalidCamera.position.x=NaN;
 assert.equal(f.cutaway.update(invalidCamera,state,.016),false);assert.deepEqual(values(f.town),before);
 assert.equal(f.cutaway.update(camera,{x:NaN,n:4},.016),false);assert.deepEqual(values(f.town),before);
 const fresh=fixture(t);assert.equal(fresh.cutaway.update(invalidCamera,state,0),false);assert(values(fresh.town).every(v=>v===1));
});

test('cutaway retains source bytes, exact geometry and UVs, collision, meshes, materials and static culling ownership',t=>{
 const f=fixture(t),before=geometryDigest(f.scene),sourceBefore=JSON.stringify(f.layout.source),segments=JSON.stringify(f.layout.wallSegments),children=f.scene.children.slice();
 const matrices=f.town.upper.map(w=>w.matrix.clone()),geometries=f.town.upper.map(w=>w.geometry),materials=f.town.upper.map(w=>w.material),versions=materials.map(m=>m.version),culler=f.town.staticCulling;
 for(let i=0;i<72;i++){const state={x:-126,n:4};f.cutaway.update(cameraFor(state,i*Math.PI/36),state,1/60);}
 assert.equal(geometryDigest(f.scene),before);assert.deepEqual(f.scene.children,children);assert.equal(f.town.staticCulling,culler);assert.equal(JSON.stringify(f.layout.source),sourceBefore);assert.equal(JSON.stringify(f.layout.wallSegments),segments);
 for(let i=0;i<f.town.upper.length;i++){const wall=f.town.upper[i];assert.equal(wall.geometry,geometries[i]);assert.equal(wall.material,materials[i]);assert(wall.matrix.equals(matrices[i]));assert.equal(wall.material.version,versions[i]);assert.equal(wall.material.transparent,true);}
 for(const [x,n] of [[-130,0],[-110,0],[-122,0],[-118,0],[-126,2],[-114,2]])assert.equal(f.layout.groundAt(x,n,0),null);
 for(const [x,n] of [[-120,-8],[-120,8],[-122,-3],[-118,-3],[-122,5],[-118,5]])assert.equal(f.layout.groundAt(x,n,0),0);
 assert.equal(crypto.createHash('sha256').update(canonical).digest('hex'),'5231e758f6fc3fd4975a90c3a35c1491ee55c6b5409b83ebf85b8e332b6eaed5');
});

test('production visibility uses the eased camera before the unchanged static culler and draw',()=>{
 const start=source.indexOf('const tick=frameGuard.wrap(now=>{');assert(start>=0);const tick=source.slice(start);
 const pose=tick.indexOf('camera.lookAt(look)'),cutaway=tick.indexOf('cutaway.update(camera,state,dt)');assert(pose>=0&&cutaway>pose);
 assert(tick.indexOf('cutaway.update(camera,state,dt)')<tick.indexOf('staticCulling.update(camera)'));
 assert(tick.indexOf('staticCulling.update(camera)')<tick.indexOf('renderer.render(scene,camera)'));
 assert(source.includes('createLatchfordCutaway(layout,town.upper,town.accordRoof)'));
 assert(!source.includes('wall.material.opacity=1-cutaway*.9'));
});
