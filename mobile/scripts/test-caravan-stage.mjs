import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createCaravanStagePlan,stepCaravanStage,caravanGroundGeometry,CaravanStageScene} from '../public/blackroot/caravan-stage.mjs';

test('nine deterministic encounter stages retain two wells and one temporary shelter',()=>{
 const kinds=new Set(),landmarks=[];
 for(let stage=0;stage<9;stage++){
  const a=createCaravanStagePlan(42,stage),b=createCaravanStagePlan(42,stage),c=createCaravanStagePlan(43,stage);
  kinds.add(a.kind);if(a.landmark)landmarks.push(a.landmark.type);
  assert.deepEqual(a.solids,b.solids);assert.deepEqual(a.grass,b.grass);assert.notDeepEqual(a.grass,c.grass);
  assert(a.canStand(a.spawn.x,a.spawn.z)&&a.canStand(a.focus.x,a.focus.z));
  for(let z=-23;z<=23;z+=.25)assert(a.canStand(a.trail(z),z));
  for(const s of a.solids){assert(!a.canStand(s.x,s.z));assert.equal(s.y,a.height(s.x,s.z));}
  assert(a.grass.length<=420);assert(a.solids.length<=39);
 }
 assert.equal(kinds.size,9);assert.deepEqual(landmarks,['well','temporary-shelter','well']);
 for(const [seed,stage] of [[-1,0],[0,9],[0,1.5],[NaN,2],[0xffffffff+1,2]])assert.equal(createCaravanStagePlan(seed,stage),null);
});
test('real Three terrain raycasts match collision heights and outward normals',()=>{
 const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),g=caravanGroundGeometry(plan),m=new T.Mesh(g,new T.MeshBasicMaterial());
  m.updateMatrixWorld(true);assert.equal(g.index.count,32*48*6);assert.equal(g.attributes.position.count,33*49);
  for(let i=0;i<40;i++){
   const x=-15.9+31.8*((i*31%41)/41),z=-23.9+47.8*((i*17%43)/43);
   ray.set(new T.Vector3(x,10,z),down);const hit=ray.intersectObject(m,false)[0];
   assert(hit);assert(Math.abs(hit.point.y-plan.height(x,z))<1e-6);assert(hit.face.normal.y>.5);
  }
  assert.equal(plan.height(-17,0),null);assert.equal(plan.height(0,25),null);m.material.dispose();g.dispose();
 }
});
test('bounded swept analog movement allows off-road travel and respects every solid footprint',()=>{
 for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(42,stage);
  let pos={...p.spawn,y:p.height(p.spawn.x,p.spawn.z)};
  const start={...pos},small=stepCaravanStage(p,pos,.25,0,.1);assert(Math.abs(small.x-pos.x-.1)<1e-9);assert.deepEqual(pos,start);
  for(let i=0;i<800;i++){
   const old=pos;pos=stepCaravanStage(p,pos,Math.sin(i*.071),Math.cos(i*.071),1);
   assert(pos);assert(Math.hypot(pos.x-old.x,pos.z-old.z)<=.400000001);assert(p.canStand(pos.x,pos.z));assert.equal(pos.y,p.height(pos.x,pos.z));
  }
  for(const s of p.solids){
   const x=s.x-s.r-.39,z=s.z;if(!p.canStand(x,z))continue;let q={x,z};
   for(let i=0;i<8;i++){q=stepCaravanStage(p,q,1,0,.1);assert(q);assert(p.canStand(q.x,q.z));assert(q.x<=s.x-s.r-.38+1e-6);}
  }
  assert.equal(stepCaravanStage(p,pos,NaN,0,.1),null);assert.equal(stepCaravanStage(p,pos,0,0,-1),null);
  let free={...p.spawn};for(let i=0;i<12;i++)free=stepCaravanStage(p,free,1,0,.1);
  assert(Math.abs(free.x-p.trail(free.z))>3);
 }
});
test('scene construction and disposal own exact resources, not gameplay progress',()=>{
 for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(19,stage),before=JSON.stringify(p),parent=new T.Scene(),view=new CaravanStageScene(parent,p);
  assert.equal(parent.children.length,1);assert.equal(JSON.stringify(p),before);
  assert.equal(view.instances.size,2);assert(view.root.children.length<=10);
  const resources=[...view.geometries,...view.materials,...view.instances],count=new Map(resources.map(x=>[x,0]));
  for(const x of resources)x.addEventListener('dispose',()=>count.set(x,count.get(x)+1));
  assert.equal(view.root.children.some(x=>x.name==='well-water'),stage===3||stage===6);
  assert.equal(view.root.children.filter(x=>x.name==='shelter-post').length,stage===5?4:0);
  view.dispose();view.dispose();assert.equal(parent.children.length,0);assert([...count.values()].every(n=>n===1));assert.equal(JSON.stringify(p),before);
 }
});
