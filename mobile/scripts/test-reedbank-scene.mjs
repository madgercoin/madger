import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createReedbankLayout,reedbankRadius} from '../public/blackroot/reedbank-layout.mjs';
// These imports exercise the real geometry without a DOM, WebGL renderer,
// generated game state, a browser or an emulator session.
const oldWindow=globalThis.window;globalThis.window={};
const {buildReedbankKitchen,updateReedbankBasket,batchReedbankRigidParts}=await import('../public/blackroot/reedbank-scene.mjs');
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
 const enter=app.slice(app.indexOf(' const enterReedbank='),app.indexOf(' const leaveReedbank='));assert.match(enter,/world\?\.at!=='reedbank'\|\|world\.journey/);assert.match(enter,/snapshot\.profile\.checkpoint/);assert(enter.indexOf('sceneRef.current?.dispose()')<enter.indexOf('setReedbankOpen(true)'));assert.match(app,/if\(reedbankOpen\)return <ReedbankKitchen/);assert.match(host,/controller\.signal\.aborted\)\{next\.dispose\(\);return;/);
 assert.match(scene,/listen\(window,'pagehide',\(\)=>\{pageHidden=true;setActive\(false\);\}\)/);assert.match(scene,/listen\(window,'pageshow',\(\)=>\{pageHidden=false;setActive\(!document\.hidden&&window\.__madgerNativeActive!==false\);\}\)/);assert.match(scene,/dispose:\(\)=>\{if\(dead\)return;try\{save\(true\);\}finally\{dispose\(\);\}\}/);assert(scene.indexOf('renderer.render(scene,camera);rendered++')<scene.indexOf('window.madgerSettlementDiagnostics='));assert.match(scene,/place:'reedbank',space:'kitchen'/);assert.match(scene,/carrying:reedbankCarry\(stage\)/);assert.match(scene,/hero\.root\.position\.set\(state\.x,F-\.125,-state\.n\)/);assert.match(scene,/new Set\(ownedMaterials\)/);
});
