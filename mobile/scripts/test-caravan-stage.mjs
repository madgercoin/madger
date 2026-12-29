import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createCaravanStagePlan,stepCaravanStage,caravanGroundGeometry,CaravanStageScene,CaravanStageWalker,CaravanStageCamera,CaravanStageView,bindCaravanStageInput} from '../public/blackroot/caravan-stage.mjs';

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

test('caravan walker preserves analog magnitude, camera-relative heading and bounded time',()=>{
 const p=createCaravanStagePlan(42,0),a=new CaravanStageWalker(p);
 const first=a.advance(0,1,0,.1);
 assert(first.z>p.spawn.z);assert(first.z-p.spawn.z<.4);
 assert(Math.abs(first.x-p.spawn.x)<1e-9);
 assert(first.speed>0&&first.speed<4);
 const b=new CaravanStageWalker(p),q=b.advance(0,1,Math.PI/2,.1);
 assert(q.x>p.spawn.x);assert(Math.abs(q.z-p.spawn.z)<1e-9);
 assert(q.heading>0&&q.heading<=.8+1e-9);
 const c=new CaravanStageWalker(p),d=new CaravanStageWalker(p);
 for(let i=0;i<8;i++){c.advance(.25,0,0,.1);d.advance(1,0,0,.1);}
 assert(Math.abs(c.snapshot().speed-1)<1e-7);assert(Math.abs(d.snapshot().speed-4)<1e-7);
 const e=new CaravanStageWalker(p),f=new CaravanStageWalker(p);
 e.advance(1,1,0,10);f.advance(1,1,0,.1);assert.deepEqual(e.snapshot(),f.snapshot());
 const g=new CaravanStageWalker(p),h=new CaravanStageWalker(p);
 for(let i=0;i<6;i++)g.advance(0,-1,0,.1);
 for(let i=0;i<36;i++)h.advance(0,-1,0,1/60);
 assert(Math.hypot(g.snapshot().x-h.snapshot().x,g.snapshot().z-h.snapshot().z)<1e-7);
 assert(Object.isFrozen(g.snapshot()));
});
test('caravan walker releases immediately on pause and cannot move a retired stage',()=>{
 const p=createCaravanStagePlan(0,0),w=new CaravanStageWalker(p);
 for(let i=0;i<5;i++)w.advance(0,-1,0,.1);
 const active=w.snapshot();assert(active.speed>3.9);
 const slowing=w.advance(0,0,0,.1);assert(slowing.speed>0&&slowing.speed<active.speed);
 const stopped=w.stop();assert.equal(stopped.speed,0);
 assert.deepEqual(w.advance(0,0,Math.PI,.1),stopped);
 for(const args of [[NaN,0,0,.1],[0,0,Infinity,.1],[0,0,0,-1],[Number.MAX_VALUE,Number.MAX_VALUE,0,.1]]){
  assert.equal(w.advance(...args),null);assert.deepEqual(w.snapshot(),stopped);
 }
 const bounded=w.advance(1e308,1e308,0,.1);
 assert(bounded&&p.canStand(bounded.x,bounded.z)&&bounded.speed<=4.000001);
 w.dispose();w.dispose();const retired=w.snapshot();
 assert.equal(retired.speed,0);assert.equal(w.advance(1,0,0,.1),null);
 assert.deepEqual(w.snapshot(),retired);
});
test('caravan walker reports achieved motion and remains on legal ground through all encounters',()=>{
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage),w=new CaravanStageWalker(p);
  let previous=w.snapshot();
  for(let i=0;i<500;i++){
   const yaw=Math.sin(i*.02)*Math.PI;
   const q=w.advance(Math.cos(i*.047),Math.sin(i*.081),yaw,.05);
   assert(q);assert(p.canStand(q.x,q.z));assert.equal(q.y,p.height(q.x,q.z));
   assert(q.speed<=4.000001);assert(Math.hypot(q.x-previous.x,q.z-previous.z)<=q.speed*.05+1e-8);
   const angle=q.heading-previous.heading;assert(Math.abs(Math.atan2(Math.sin(angle),Math.cos(angle)))<=.4+1e-8);
   previous=q;
  }
  // Push into the southern stage boundary; actual speed must settle at zero.
  const edge=new CaravanStageWalker(p);
  for(let i=0;i<80;i++)edge.advance(0,1,0,.1);
  const q=edge.snapshot();assert(p.canStand(q.x,q.z));assert(q.z>23);assert(q.speed<1e-7);
 }
});


test('caravan camera contracts through actual shelter geometry and recovers gradually',()=>{
 const p=createCaravanStagePlan(42,5),parent=new T.Scene(),stage=new CaravanStageScene(parent,p);
 const camera=new T.PerspectiveCamera(55,1,.05,100),rig=new CaravanStageCamera(camera,stage);
 const l=p.landmark,pose={x:l.x,y:p.height(l.x,l.z),z:l.z};
 rig.orbit(0,.92,8);
 const close=rig.update(pose,0);assert(close.radius<4);assert(close.radius<=close.limit);
 const open={...p.spawn,y:p.height(p.spawn.x,p.spawn.z)};
 const first=rig.update(open,.1);assert(first.radius>close.radius);assert(first.radius<8);assert(first.radius<=first.limit);
 for(let i=0;i<40;i++)rig.update(open,.1);
 assert(camera.position.distanceTo(new T.Vector3(open.x,open.y+1.45,open.z))>7.9);
 assert.equal(rig.orbit(NaN,.4,8),false);assert.equal(rig.update(open,-1),null);
 stage.dispose();
});

test('actual hero view maps screen direction against the drawn camera and releases owned resources',()=>{
 const p=createCaravanStagePlan(42,0),parent=new T.Scene(),camera=new T.PerspectiveCamera(55,1,.05,100);
 const view=new CaravanStageView(parent,camera,p,{calm:true});
 const root=parent.children[0],hero=root.getObjectByName('MADGER_AUTHORED_3D_RIG');
 assert(hero);assert.equal(hero.userData.reference,'MADGER_Approved_Likeness.png');
 const unchanged=JSON.stringify(p),start=view.advance(0,0,0).pose;
 let q=view.advance(1,0,.1);assert(q.pose.x>start.x);assert(Math.abs(q.pose.z-start.z)<1e-8);
 q=view.advance(0,1,.1);assert(q.pose.z<start.z);
 assert(Math.abs(hero.position.x-q.pose.x)<1e-10);assert(Math.abs(hero.position.y-(q.pose.y-.125))<1e-10);
 view.stop();view.orbit(Math.PI/2,.48,8);
 for(let i=0;i<40;i++)view.advance(0,0,.1);
 const a=view.advance(0,0,0).pose,b=view.advance(0,1,.1).pose;
 assert(b.x<a.x);assert(Math.abs(b.z-a.z)<1e-5);assert.equal(view.stop().pose.speed,0);
 assert.equal(JSON.stringify(p),unchanged);
 const geometry=hero.getObjectByProperty('isMesh',true).geometry;let disposed=0;
 geometry.addEventListener('dispose',()=>disposed++);
 view.dispose();view.dispose();assert.equal(disposed,1);assert.equal(parent.children.length,0);
 assert.equal(view.advance(1,0,.1),null);assert.equal(view.orbit(0,.48,8),false);
});


test('caravan input adapter owns real event contracts without owning a frame or journal',()=>{
 const target=()=>{
  const handlers=new Map(),captures=new Set();
  return {children:new Set(),hidden:false,clientHeight:200,
   contains(x){return x===this||this.children.has(x);},
   addEventListener(n,f){if(!handlers.has(n))handlers.set(n,new Set());handlers.get(n).add(f);},
   removeEventListener(n,f){handlers.get(n)?.delete(f);},
   emit(n,props={}){const e={isTrusted:true,pointerType:'touch',button:0,buttons:1,pointerId:1,
    clientX:50,clientY:50,defaultPrevented:false,cancelable:true,key:'w',code:'KeyW',
    preventDefault(){this.defaultPrevented=true;},...props};
    for(const f of [...(handlers.get(n)??[])])f(e);return e;},
   setPointerCapture(id){captures.add(id);},hasPointerCapture:id=>captures.has(id),
   releasePointerCapture(id){captures.delete(id);},getBoundingClientRect(){return {left:0,top:0,width:100,height:100};},
   count(){return [...handlers.values()].reduce((n,h)=>n+h.size,0);}};
 };
 const root=target(),stick=target(),cameraSurface=target(),windowTarget=target(),documentTarget=target();
 root.children.add(stick);root.children.add(cameraSurface);
 const steps=[],orbits=[];let stops=0,permission=true;
 const view={advance(...args){steps.push(args);return args;},orbit(...args){orbits.push(args);return true;},stop(){stops++;}};
 const input=bindCaravanStageInput({view,root,stick,cameraSurface,windowTarget,documentTarget,canInteract:()=>permission});
 assert.equal(input.step(.05),null);assert.equal(input.setActive(true),true);
 root.emit('keydown',{isTrusted:false});assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');assert.deepEqual(input.step(.05),[0,1,.05]);
 root.emit('keydown',{key:'d',code:'KeyD'});assert.deepEqual(input.step(.05),[1,1,.05]);
 windowTarget.emit('keyup',{key:'w',code:'KeyW'});assert.deepEqual(input.step(.05),[1,0,.05]);
 assert.equal(root.emit('keydown',{key:'e',code:'KeyE'}).defaultPrevented,false);
 stick.emit('pointerdown',{clientX:68});const analog=input.step(.05);
 assert(analog[0]>.4&&analog[0]<.5);assert.equal(analog[1],0);
 stick.emit('pointermove',{pointerId:2,clientX:100});assert.deepEqual(input.step(.05),analog);
 cameraSurface.emit('pointerdown',{pointerId:2});cameraSurface.emit('pointermove',{pointerId:2,clientX:80});
 assert(orbits.at(-1)[0]<0);assert.deepEqual(input.step(.05),analog);
 cameraSurface.emit('pointerdown',{pointerId:3,clientX:100});
 cameraSurface.emit('pointermove',{pointerId:3,clientX:130});
 assert(orbits.at(-1)[2]<8);assert.deepEqual(input.step(.05),analog);
 stick.emit('pointerup',{pointerId:99});assert.deepEqual(input.step(.05),analog);
 stick.emit('pointerup');assert(!stick.hasPointerCapture(1));assert.deepEqual(input.step(.05),[1,0,.05]);
 stick.emit('pointerdown',{clientY:0});const prior=stops;stick.emit('pointercancel');
 assert(stops>prior);assert.deepEqual(input.step(.05),[0,0,.05]);assert(!cameraSurface.hasPointerCapture(2));
 root.emit('keydown');windowTarget.emit('blur');assert.equal(input.step(.05),null);
 windowTarget.emit('focus');assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');documentTarget.hidden=true;documentTarget.emit('visibilitychange');assert.equal(input.step(.05),null);
 documentTarget.hidden=false;documentTarget.emit('visibilitychange');assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');permission=false;assert.equal(input.step(.05),null);permission=true;
 assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');assert.equal(input.setActive(false),false);assert.equal(input.step(.05),null);
 input.setActive(true);assert.deepEqual(input.step(.05),[0,0,.05]);
 stick.emit('pointerdown',{clientX:100});input.dispose();input.dispose();
 assert(!stick.hasPointerCapture(1));assert.equal(input.step(.05),null);assert.equal(input.setActive(true),false);
 for(const t of [root,stick,cameraSurface,windowTarget,documentTarget])assert.equal(t.count(),0);
});
