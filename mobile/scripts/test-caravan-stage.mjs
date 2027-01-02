import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createSettlementFrameLoop,createSettlementFrameGuard,hubRenderDensity} from '../public/blackroot/hub-layout.mjs';
import {createSettlementSurfaceLifetime} from '../public/blackroot/settlement-texture-lifetime.mjs';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createCaravanStagePlan,stepCaravanStage,caravanStageTarget,caravanStageMapPoint,caravanStageMapWidth,caravanStageMapBearing,caravanStageMapWaypoint,caravanStageMapNudge,caravanStageMap,caravanStageGuidance,inspectCaravanStage,createCaravanInspectionPreview,caravanPropGroundRange,caravanGroundDetail,caravanGroundNormal,caravanVesselGrain,caravanVesselNormal,caravanShelterWeave,caravanShelterNormal,caravanStoneSurface,caravanGroundOcclusion,caravanGroundGeometry,caravanRockGeometry,caravanWellNormal,saltGrassGeometry,writeCaravanContactPatch,createCaravanContactShadow,CaravanStageScene,CaravanStageWalker,CaravanStageCamera,CaravanStageView,bindCaravanStageInput} from '../public/blackroot/caravan-stage.mjs';

test('nine deterministic encounter stages retain two wells and one temporary shelter',()=>{
 const kinds=new Set(),landmarks=[];
 for(let stage=0;stage<9;stage++){
  const a=createCaravanStagePlan(42,stage),b=createCaravanStagePlan(42,stage),c=createCaravanStagePlan(43,stage);
  kinds.add(a.kind);if(a.landmark)landmarks.push(a.landmark.type);
  assert.deepEqual(a.solids,b.solids);assert.deepEqual(a.grass,b.grass);assert.notDeepEqual(a.grass,c.grass);
  assert(a.canStand(a.spawn.x,a.spawn.z)&&a.canStand(a.focus.x,a.focus.z));
  for(let z=-23;z<=23;z+=.25)assert(a.canStand(a.trail(z),z));
  for(const s of a.solids){assert(!a.canStand(s.x,s.z));assert.equal(s.y,a.height(s.x,s.z));}
  assert(a.grass.length<=420);assert(a.solids.filter(s=>s.type==='rock').length<=34);assert.equal(a.solids.filter(s=>s.type==='vessel').length,3);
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
  assert.equal(view.instances.size,stage===5?3:2);assert(view.root.children.length<=10);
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
 const marker=root.getObjectByName('advisory-encounter-marker');assert(marker);assert.equal(marker.position.x,caravanStageTarget(p).x);assert.equal(view.guidance().nearby,false);
 let q=view.advance(1,0,.1);assert(q.pose.x>start.x);assert(Math.abs(q.pose.z-start.z)<1e-8);
 q=view.advance(0,1,.1);assert(q.pose.z<start.z);
 const contact=root.getObjectByName('caravan-hero-contact');assert(contact?.visible);assert.equal(contact.geometry.index.count,96);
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
 // Keyboard view controls use the same desired orbit, never movement or a
 // journal action, and respect lifecycle, physical pointer and UI ownership.
 const cameraKey=(key,props={})=>root.emit('keydown',{key,code:key,...props});
 const beforeOrbit=orbits.length;
 assert.equal(cameraKey('j',{isTrusted:false}).defaultPrevented,false);
 assert.equal(cameraKey('j',{ctrlKey:true}).defaultPrevented,false);
 assert.equal(cameraKey('j',{target:{isContentEditable:true}}).defaultPrevented,false);
 assert.equal(orbits.length,beforeOrbit);
 assert.equal(cameraKey('j').defaultPrevented,true);assert(orbits.at(-1)[0]<0);
 assert.equal(cameraKey('l').defaultPrevented,true);assert(Math.abs(orbits.at(-1)[0])<1e-12);
 cameraKey('i');assert(orbits.at(-1)[1]>.48);
 for(let i=0;i<30;i++)cameraKey('i');assert.equal(orbits.at(-1)[1],.92);
 for(let i=0;i<30;i++)cameraKey('k');assert.equal(orbits.at(-1)[1],.26);
 for(let i=0;i<30;i++)cameraKey('u');assert.equal(orbits.at(-1)[2],4);
 for(let i=0;i<30;i++)cameraKey('o');assert.equal(orbits.at(-1)[2],12);
 cameraKey('Home');assert.deepEqual(orbits.at(-1),[0,.48,8]);
 const resetCount=orbits.length;cameraKey('l',{repeat:true});assert.equal(orbits.length,resetCount);
 cameraSurface.emit('pointerdown',{pointerId:8});
 assert.equal(cameraKey('j').defaultPrevented,false);assert.equal(orbits.length,resetCount);
 cameraSurface.emit('pointerup',{pointerId:8});
 permission=false;assert.equal(cameraKey('j').defaultPrevented,false);assert.equal(orbits.length,resetCount);
 permission=true;root.emit('keydown',{key:'d',code:'KeyD'});
 cameraKey('Home');assert.deepEqual(input.step(.05),[1,0,.05]);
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
 const mapTarget={closest:selector=>selector==='[data-caravan-map-control]'?mapTarget:null};
 root.emit('keydown');root.emit('focusin',{target:mapTarget,isTrusted:false});assert.deepEqual(input.step(.05),[0,1,.05]);
 root.emit('focusin',{target:mapTarget});assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown',{key:'ArrowUp',code:'ArrowUp',target:mapTarget});assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown',{target:mapTarget});assert.deepEqual(input.step(.05),[0,0,.05]);
 const actionTarget={closest:selector=>selector==='[data-caravan-action-control]'?actionTarget:null};
 const controlOrbitCount=orbits.length;
 for(const target of [mapTarget,actionTarget])for(const key of ['j','l','i','k','u','o','Home']){
  assert.equal(cameraKey(key,{target}).defaultPrevented,false);
 }
 assert.equal(orbits.length,controlOrbitCount);
 root.emit('keydown');assert.deepEqual(input.step(.05),[0,1,.05]);
 root.emit('focusin',{target:actionTarget,isTrusted:false});assert.deepEqual(input.step(.05),[0,1,.05]);
 root.emit('focusin',{target:actionTarget});assert.deepEqual(input.step(.05),[0,0,.05]);
 for(const key of ['w','ArrowUp','d','ArrowLeft','Enter',' ']){
  const event=root.emit('keydown',{key,code:key,target:actionTarget});
  assert.equal(event.defaultPrevented,false);assert.deepEqual(input.step(.05),[0,0,.05]);
 }
 // A real touch contact is not stolen by keyboard focus on a control.
 stick.emit('pointerdown',{clientX:68});const touch=input.step(.05);
 root.emit('focusin',{target:actionTarget});assert.deepEqual(input.step(.05),touch);
 stick.emit('pointerup');assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');assert.deepEqual(input.step(.05),[0,1,.05]);
 windowTarget.emit('blur');assert.equal(input.step(.05),null);
 windowTarget.emit('focus');assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');documentTarget.hidden=true;documentTarget.emit('visibilitychange');assert.equal(input.step(.05),null);
 documentTarget.hidden=false;documentTarget.emit('visibilitychange');assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');permission=false;const beforeHold=stops;
 assert.equal(input.step(.05),null);assert.equal(stops,beforeHold+1);
 const frozenSteps=steps.length;
 // A long journal hold may leave the scene drawing, but should not
 // re-present the stopped rig/camera on every frame.
 for(let i=0;i<120;i++)assert.equal(input.step(.05),null);
 assert.equal(stops,beforeHold+1);assert.equal(steps.length,frozenSteps);
 // Permission may flicker between frames: retire a newly captured
 // contact and held key even if the pose was already stopped.
 permission=true;stick.emit('pointerdown',{clientX:68});cameraSurface.emit('pointerdown',{pointerId:2});
 root.emit('keydown',{key:'d',code:'KeyD'});assert(stick.hasPointerCapture(1));assert(cameraSurface.hasPointerCapture(2));
 permission=false;assert.equal(input.step(.05),null);assert.equal(stops,beforeHold+1);
 assert(!stick.hasPointerCapture(1));assert(!cameraSurface.hasPointerCapture(2));
 permission=true;assert.deepEqual(input.step(.05),[0,0,.05]);
 root.emit('keydown');assert.deepEqual(input.step(.05),[0,1,.05]);
 permission=false;assert.equal(input.step(.05),null);assert.equal(stops,beforeHold+2);
 permission=true;assert.deepEqual(input.step(.05),[0,0,.05]);
 // A primary-button chord ending while another button remains held is
 // not ordinary pointerup. Retire walking and camera immediately.
 for(const pointerType of ['mouse','pen']){
  root.emit('keydown',{key:'d',code:'KeyD'});
  stick.emit('pointerdown',{pointerType,clientX:68});
  cameraSurface.emit('pointerdown',{pointerId:2});
  const beforeChord=stops,held=input.step(.05);
  stick.emit('pointermove',{pointerType,pointerId:99,buttons:2});
  stick.emit('pointermove',{pointerType,isTrusted:false,buttons:2});
  assert.equal(stops,beforeChord);assert.deepEqual(input.step(.05),held);
  stick.emit('pointermove',{pointerType,buttons:2,clientX:80});
  assert(stops>beforeChord);assert(!stick.hasPointerCapture(1));assert(!cameraSurface.hasPointerCapture(2));
  assert.deepEqual(input.step(.05),[0,0,.05]);
 }
 // Untrusted focusout may not cancel a physical contact, whereas real
 // focus leaving the owner immediately retires it.
 stick.emit('pointerdown',{clientX:68});const heldTouch=input.step(.05);
 const beforeFocus=stops;
 root.emit('focusout',{isTrusted:false,relatedTarget:null});
 assert.equal(stops,beforeFocus);assert.deepEqual(input.step(.05),heldTouch);
 root.emit('focusout',{relatedTarget:cameraSurface});
 assert.equal(stops,beforeFocus);assert.deepEqual(input.step(.05),heldTouch);
 root.emit('focusout',{relatedTarget:null});assert(stops>beforeFocus);
 assert.deepEqual(input.step(.05),[0,0,.05]);assert(!stick.hasPointerCapture(1));
 root.emit('keydown');assert.equal(input.setActive(false),false);assert.equal(input.step(.05),null);
 input.setActive(true);assert.deepEqual(input.step(.05),[0,0,.05]);
 stick.emit('pointerdown',{clientX:100});input.dispose();input.dispose();
 assert(!stick.hasPointerCapture(1));assert.equal(input.step(.05),null);assert.equal(input.setActive(true),false);
 for(const t of [root,stick,cameraSurface,windowTarget,documentTarget])assert.equal(t.count(),0);
});


// Exact production mount with actual lifecycle helpers and controlled
// DOM/renderer/input adapters: not real WebGL or trusted input acceptance.
test('caravan surface owns one frame loop and renderer across save, suspend, failure and disposal',()=>{
 for(const observerMode of [false,true]){
 const file=readFileSync(new URL('../public/blackroot/caravan-stage.mjs',import.meta.url),'utf8');
 const start=file.indexOf('const caravanSurfaceOwners=new WeakMap();');
 assert(start>=0);
 const hostSource=file.slice(start).replace('export function mountCaravanStageSurface','function mountCaravanStageSurface');

let renders=0,contexts=0,disposes=0,losses=0,viewDisposes=0,inputDisposes=0,steps=[],actives=[],failRender=false,failMount=false,nearby=false,previewChecks=0,freshChecks=0,domWrites=0;
function target(){const events=new Map();return {addEventListener(n,f){if(!events.has(n))events.set(n,new Set());events.get(n).add(f)},removeEventListener(n,f){events.get(n)?.delete(f)},emit(n,p={}){for(const f of [...(events.get(n)||[])])f(p)},count(){return [...events.values()].reduce((n,x)=>n+x.size,0)}}}
function node(){const el=Object.assign(target(),{children:[],style:{},attributes:new Map(),setAttribute(k,v){this.attributes.set(k,v)},append(...x){for(const y of x){y.parent=this;this.children.push(y)}},remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}});for(const key of ['hidden','disabled','textContent']){let value=el[key];Object.defineProperty(el,key,{get(){return value},set(next){domWrites++;value=next;}});}Object.defineProperty(el,'childElementCount',{get(){return this.children.length}});return el;}
const T={
 Scene:class{},Color:class{},FogExp2:class{},PerspectiveCamera:class{updateProjectionMatrix(){}},
 Vector2:class{},WebGLRenderer:class{constructor(){contexts++;this.domElement=node();this.ratio=1;this.w=this.h=0}getSize(v){v.x=this.w;v.y=this.h}getPixelRatio(){return this.ratio}setDrawingBufferSize(w,h,r){this.w=w;this.h=h;this.ratio=r}render(){if(failRender)throw Error('draw failed');renders++}dispose(){disposes++}forceContextLoss(){losses++}}
};
let mapPose={x:0,z:0,heading:0},worldPin=null;
class CaravanStageView{constructor(){if(failMount)throw Error('view failed')}mapPosition(){return mapPose}setWaypoint(target){worldPin=target;return true}guidance(target){return target?caravanStageGuidance(target,mapPose,0):{label:'Water stop approach',distance:7.1,direction:'ahead',nearby:false}}previewInspection(s){previewChecks++;return nearby&&s?.water?.[0]===2?{id:'well',label:'Inspect water stop',detail:'Confirmed water stop.'}:null}inspection(s){freshChecks++;return nearby&&s?.water?.[0]===2?{id:'well',label:'Inspect water stop',detail:'Confirmed water stop.'}:null}dispose(){viewDisposes++}}
function bindCaravanStageInput({canInteract}){return {setActive(v){actives.push(v);return v&&canInteract()},step(dt){if(canInteract())steps.push(dt)},dispose(){inputDisposes++}}}
const win=target(),doc=Object.assign(target(),{hidden:false,defaultView:win,createElement:node});
let callbacks=new Map(),id=0,clock=0;win.performance={now:()=>clock};win.requestAnimationFrame=f=>{callbacks.set(++id,f);return id};win.cancelAnimationFrame=i=>callbacks.delete(i);win.devicePixelRatio=3;
const frame=(t,actual=t)=>{clock=actual;const all=[...callbacks];callbacks.clear();assert.equal(all.length,1);all[0][1](t)};
const host=Object.assign(node(),{ownerDocument:doc,clientWidth:400,clientHeight:800});
let resizeCallback=null;
if(observerMode)win.ResizeObserver=class{
 constructor(callback){this.callback=callback;}
 observe(element){assert.equal(element,host);resizeCallback=this.callback;}
 disconnect(){resizeCallback=null;}
};
const notifyResize=()=>{if(observerMode){assert(resizeCallback);resizeCallback([]);}else win.emit('resize');};
const signal=Object.assign(target(),{aborted:false});
let errors=[],allowed=true,readyEvents=0,intents=[];
const args={plan:createCaravanStagePlan(42,3),supplies:{water:[2,0,1]},canInteract:()=>allowed,onError:e=>errors.push(e),onReady:()=>readyEvents++,action:{prop:'well',id:'measure-full',label:'Measure and refill'},onAction:(...args)=>intents.push(args)};
const mount=Function('T','CaravanStageView','bindCaravanStageInput','createSettlementSurfaceLifetime','createSettlementFrameLoop','createSettlementFrameGuard','hubRenderDensity','caravanStageMap','caravanStageMapPoint','caravanStageMapWidth','caravanStageMapBearing','caravanStageMapWaypoint','caravanStageMapNudge',hostSource+';return mountCaravanStageSurface;')(T,CaravanStageView,bindCaravanStageInput,createSettlementSurfaceLifetime,createSettlementFrameLoop,createSettlementFrameGuard,hubRenderDensity,caravanStageMap,caravanStageMapPoint,caravanStageMapWidth,caravanStageMapBearing,caravanStageMapWaypoint,caravanStageMapNudge);
const owner=mount(host,args,signal);
assert.equal(contexts,1);assert.equal(host.childElementCount,1);assert.equal(callbacks.size,1);assert.equal(owner.ready,false);assert.equal(readyEvents,0);
assert.throws(()=>mount(host,args,signal),/Invalid caravan surface owner/);assert.equal(contexts,1);
frame(100);assert.equal(host.children[0].children[2].textContent,'Water stop approach · 8 m direct · ahead');assert.equal(renders,1);assert.equal(owner.ready,true);assert.equal(steps.length,0);assert.equal(readyEvents,1);
const idleWrites=domWrites;frame(116);assert.equal(steps.length,1);assert.equal(steps[0],.016);assert.equal(domWrites,idleWrites);assert.equal(previewChecks,2);assert.equal(freshChecks,0);
nearby=true;const button=host.children[0].children[3],readout=host.children[0].children[4];assert(button.hidden);
allowed=false;frame(132);assert.equal(steps.length,1);assert.equal(renders,3);assert(button.hidden);allowed=true;
frame(700);assert.equal(steps.length,1);assert.equal(owner.ready,true);assert(actives.includes(false));
const decision=host.children[0].children[5];
assert(!button.hidden);assert(decision.hidden);decision.emit('click',{isTrusted:true});assert.deepEqual(intents,[]);
const beforeClick=freshChecks;button.emit('click',{isTrusted:false});assert.equal(freshChecks,beforeClick);assert(readout.hidden);assert(decision.hidden);button.emit('click',{isTrusted:true});assert(!readout.hidden);assert.equal(readout.textContent,'Confirmed water stop.');assert.equal(freshChecks,beforeClick+1);
assert(!decision.hidden);decision.emit('click',{isTrusted:false});assert.deepEqual(intents,[]);
nearby=false;decision.emit('click',{isTrusted:true});assert.deepEqual(intents,[]);assert(decision.hidden);
nearby=true;frame(708);button.emit('click',{isTrusted:true});assert(!decision.hidden);
allowed=false;decision.emit('click',{isTrusted:true});assert.deepEqual(intents,[]);allowed=true;
decision.emit('click',{isTrusted:true});assert.deepEqual(intents,[['well','measure-full']]);assert(decision.hidden);
decision.emit('click',{isTrusted:true});assert.equal(intents.length,1);
nearby=false;frame(716);assert.equal(steps.length,3);assert(button.hidden);assert(readout.hidden);button.emit('click',{isTrusted:true});assert(readout.hidden);
const stale=[...callbacks.values()][0];win.emit('madger-native-lifecycle',{detail:{active:false}});assert.equal(callbacks.size,0);assert.equal(owner.ready,false);
stale(800);assert.equal(renders,6);
doc.hidden=true;win.emit('madger-native-lifecycle',{detail:{active:true}});assert.equal(callbacks.size,0);
doc.hidden=false;doc.emit('visibilitychange');assert.equal(callbacks.size,1);frame(2000);assert.equal(steps.length,3);assert.equal(owner.ready,true);
win.emit('blur');assert.equal(callbacks.size,0);win.emit('focus');assert.equal(callbacks.size,1);frame(3000);assert.equal(steps.length,3);assert.equal(readyEvents,1);
const canvas=host.children[0].children[0];let prevented=false;canvas.emit('webglcontextlost',{preventDefault(){prevented=true}});
assert(prevented);assert.equal(errors.length,1);assert.equal(host.childElementCount,0);assert.equal(callbacks.size,0);assert.equal(disposes,1);assert.equal(losses,1);assert.equal(viewDisposes,1);assert.equal(inputDisposes,1);
assert.equal(win.count(),0);assert.equal(doc.count(),0);assert.equal(signal.count(),0);assert.equal(canvas.count(),0);
owner.dispose();assert.equal(disposes,1);
const next=mount(host,args,signal);failRender=true;frame(4000);assert.equal(errors.length,2);assert.equal(host.childElementCount,0);assert.equal(disposes,2);assert.equal(callbacks.size,0);assert.equal(next.ready,false);assert.equal(readyEvents,1);
failRender=false;failMount=true;assert.throws(()=>mount(host,args,signal),/view failed/);assert.equal(disposes,3);assert.equal(host.childElementCount,0);assert.equal(signal.count(),0);
failMount=false;const aborted=mount(host,args,signal);signal.aborted=true;signal.emit('abort');assert.equal(disposes,4);assert.equal(host.childElementCount,0);assert.equal(callbacks.size,0);assert.equal(aborted.ready,false);assert.equal(readyEvents,1);

// Deliver real-handler contract events after a stalled clock but BEFORE
// the next animation callback. Neither an old decision nor an old inspect
// button may act; a newly drawn frame and explicit reinspection are required.
nearby=true;const freshSignal=Object.assign(target(),{aborted:false});
const freshOwner=mount(host,args,freshSignal);
frame(5000);
const controls=host.children[0].children,oldInspect=controls[3],oldReadout=controls[4],oldDecision=controls[5];
oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
clock=5250;assert.equal(freshOwner.ready,true);
clock=5251;assert.equal(freshOwner.ready,false);
oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,1);assert(oldDecision.hidden);assert(oldReadout.hidden);
frame(5260);assert(freshOwner.ready);assert(!oldInspect.hidden);assert(oldDecision.hidden);
clock=5511;oldInspect.emit('click',{isTrusted:true});assert(oldInspect.hidden);assert(oldReadout.hidden);assert(oldDecision.hidden);
frame(5520);oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
clock=5519;oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,1);assert(oldDecision.hidden);
frame(5536);oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
// A RAF timestamp can still be within 250ms even though the actual
// callback starts late. The review must retire before the next draw.
frame(5776,5787);assert(freshOwner.ready);assert(oldDecision.hidden);assert(oldReadout.hidden);
oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,1);
oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
oldDecision.emit('click',{isTrusted:true});assert.deepEqual(intents,[['well','measure-full'],['well','measure-full']]);
// A same-size notification preserves the drawn receipt; a real resize
// invalidates it immediately, even though the old frame is still recent.
frame(5790);oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
const activeBeforeResize=actives.length;
notifyResize();assert(freshOwner.ready);assert(!oldDecision.hidden);
assert.equal(actives.length,activeBeforeResize);
host.clientWidth=360;notifyResize();
assert.equal(freshOwner.ready,false);assert(oldDecision.hidden);assert(oldReadout.hidden);assert(oldInspect.hidden);
assert.equal(actives.at(-1),false);
oldDecision.emit('click',{isTrusted:true});oldInspect.emit('click',{isTrusted:true});assert.equal(intents.length,2);
frame(5806);assert(freshOwner.ready);assert(!oldInspect.hidden);assert(oldDecision.hidden);
oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,2);
oldInspect.emit('click',{isTrusted:true});oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,3);
// Layout can change before either resize observer or window event arrives.
frame(5822);oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
host.clientWidth=320;assert.equal(freshOwner.ready,false);
oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,3);assert(oldDecision.hidden);assert(oldReadout.hidden);
const beforeUnannouncedFrame=steps.length;
frame(5838);assert(freshOwner.ready);assert.equal(steps.length,beforeUnannouncedFrame);
oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
// A changed layout on a frame, without an intervening input or observer,
// also retires old movement and the review before the draw.
host.clientHeight=700;frame(5854);assert(freshOwner.ready);assert(oldDecision.hidden);
assert.equal(steps.length,beforeUnannouncedFrame);
oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
// A zero-sized host must not draw or activate, including without a resize event.
host.clientHeight=0;const beforeCollapsed=renders;
frame(5870);assert.equal(renders,beforeCollapsed);assert(!freshOwner.ready);assert(oldDecision.hidden);
oldInspect.emit('click',{isTrusted:true});assert(oldInspect.hidden);assert.equal(intents.length,3);
host.clientHeight=800;frame(5886);assert(freshOwner.ready);assert(oldDecision.hidden);
oldInspect.emit('click',{isTrusted:true});oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,4);
// A DPR change below the rendered cap changes the draw contract; one
// above that cap does not, since no pixels or projection change.
frame(5902);oldInspect.emit('click',{isTrusted:true});assert(!oldDecision.hidden);
win.devicePixelRatio=4;assert(freshOwner.ready);assert(!oldDecision.hidden);
win.devicePixelRatio=1;assert(!freshOwner.ready);
oldDecision.emit('click',{isTrusted:true});assert.equal(intents.length,4);assert(oldDecision.hidden);
frame(5918);assert(freshOwner.ready);assert(oldDecision.hidden);
win.devicePixelRatio=3;
host.clientWidth=400;
freshOwner.dispose();assert.equal(host.childElementCount,0);assert.equal(callbacks.size,0);assert.equal(resizeCallback,null);
// An initially collapsed host cannot issue onReady until a real viewport draws.
host.clientWidth=0;const beforeInitialReady=readyEvents,beforeInitialDraw=renders;
const collapsed=mount(host,args,Object.assign(target(),{aborted:false}));
frame(6000);assert(!collapsed.ready);assert.equal(readyEvents,beforeInitialReady);assert.equal(renders,beforeInitialDraw);
host.clientWidth=400;notifyResize();frame(6016);assert(collapsed.ready);assert.equal(readyEvents,beforeInitialReady+1);
collapsed.dispose();assert.equal(host.childElementCount,0);assert.equal(callbacks.size,0);
 // Map is a session-local optional overlay. It follows only actual posed
 // coordinates, cannot issue an action, and retires with stale/lost draws.
 const mapOwner=mount(host,args,Object.assign(target(),{aborted:false}));
 const mapControls=host.children[0].children,toggle=mapControls[6],panel=mapControls[7],area=panel.children[0];
 assert(toggle.disabled);assert(panel.hidden);assert.equal(area.children.length,0);
 assert(toggle.attributes.has('data-caravan-map-control'));assert(area.attributes.has('data-caravan-map-control'));
 assert(mapControls[3].attributes.has('data-caravan-action-control'));assert(mapControls[5].attributes.has('data-caravan-action-control'));
 const legend=panel.children[1];assert.equal(legend.attributes.get('aria-live'),'polite');
 assert.equal(legend.textContent,'White: you\nGold: goal\nTap to pin');
 frame(6100);assert(!toggle.disabled);toggle.emit('click',{isTrusted:false});assert(panel.hidden);
 const beforeMapIntents=intents.length;toggle.emit('click',{isTrusted:true});assert(!panel.hidden);assert.equal(area.children.length,2);
 const pin=area.children[0],marker=area.children[1],markup=area.innerHTML;assert.equal(marker.style.left,'50%');assert.equal(marker.style.top,'50%');
 assert.equal(marker.style.transform,'translate(-50%,-50%) rotate(180deg)');assert.equal(panel.style.width,'144px');
 mapPose={x:8,z:-12,heading:Math.PI/2};frame(6116);assert.equal(marker.style.transform,'translate(-50%,-50%) rotate(90deg)');assert.equal(marker.style.left,'75%');assert.equal(marker.style.top,'25%');assert.equal(area.innerHTML,markup);
 const mapIdle=domWrites;frame(6132);assert.equal(domWrites,mapIdle);assert.equal(intents.length,beforeMapIntents);
 // Select the actual clear spawn from the rendered map rectangle. No
 // synthetic click, blocked well or outside coordinate may replace it.
 const rect={left:240,top:56,width:134,height:201};
 area.getBoundingClientRect=()=>rect;
 const contact=(pose,props={})=>({isTrusted:true,pointerId:1,isPrimary:true,pointerType:'touch',button:0,buttons:1,clientX:rect.left+(pose.x+16)/32*rect.width,clientY:rect.top+(pose.z+24)/48*rect.height,...props});
 const tap=(pose,isTrusted=true)=>{const e=contact(pose,{isTrusted});area.emit('pointerdown',e);area.emit('pointerup',{...e,buttons:0});area.emit('click',e);};
 const beforePose={...mapPose},beforeSteps=steps.length;
 tap(args.plan.spawn,false);assert(pin.hidden);assert.equal(worldPin,null);
 tap(args.plan.spawn);assert(!pin.hidden);assert.equal(legend.textContent,'White: you\nGold: goal\nCyan: pin');
 assert(mapControls[2].textContent.startsWith('Map pin · '));assert(worldPin);assert(Math.abs(worldPin.x-args.plan.spawn.x)<1e-8);assert(Math.abs(worldPin.z-args.plan.spawn.z)<1e-8);
 const pinLeft=pin.style.left,pinTop=pin.style.top;
 const acceptedPin=worldPin;tap(args.plan.landmark);assert.equal(pin.style.left,pinLeft);assert.equal(pin.style.top,pinTop);assert.equal(worldPin,acceptedPin);
 const alternate=caravanStageMapNudge(args.plan,args.plan.spawn,'ArrowUp');assert(alternate);
 const alt=contact(alternate);
 area.emit('click',alt);assert.equal(worldPin,acceptedPin);
 area.emit('pointerdown',alt);rect.top+=12;
 area.emit('pointerup',{...alt,buttons:0});area.emit('click',alt);assert.equal(worldPin,acceptedPin);rect.top-=12;
 for(const interruption of ['drag','cancel','leave','lost','multi','secondary','primary-loss']){
  const e=contact(alternate,{pointerType:interruption==='secondary'||interruption==='primary-loss'?'mouse':'touch'});
  area.emit('pointerdown',e);
  if(interruption==='drag')area.emit('pointermove',{...e,clientX:e.clientX+9});
  if(interruption==='cancel')area.emit('pointercancel',e);
  if(interruption==='leave')area.emit('pointerleave',e);
  if(interruption==='lost')area.emit('lostpointercapture',e);
  if(interruption==='multi')area.emit('pointerdown',{...e,pointerId:2,isPrimary:false});
  if(interruption==='primary-loss')area.emit('pointermove',{...e,buttons:2});
  area.emit('pointerup',{...e,buttons:0,button:interruption==='secondary'?2:0});area.emit('click',e);
  assert.equal(worldPin,acceptedPin,interruption);
 }
 const outside={...alt,clientX:rect.left-1,clientY:rect.top};
 area.emit('pointerdown',outside);area.emit('pointerup',alt);area.emit('click',outside);assert.equal(worldPin,acceptedPin);
 tap(alternate);assert(Math.abs(worldPin.z-alternate.z)<1e-8);tap(args.plan.spawn);
 assert.equal(pin.style.left,pinLeft);assert.equal(pin.style.top,pinTop);
 assert.deepEqual(mapPose,beforePose);assert.equal(steps.length,beforeSteps);assert.equal(intents.length,beforeMapIntents);
 assert.equal(area.tabIndex,0);
 const key=(key,props={})=>{const receipt={isTrusted:true,key,prevented:false,stopped:false,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true},...props};area.emit('keydown',receipt);return receipt};
 const expected=caravanStageMapNudge(args.plan,args.plan.spawn,'ArrowUp');assert(expected);
 key('ArrowUp',{isTrusted:false});assert.equal(pin.style.top,pinTop);
 key('ArrowUp',{ctrlKey:true});assert.equal(pin.style.top,pinTop);
 const arrow=key('ArrowUp');assert(arrow.prevented&&arrow.stopped);
 assert(Math.abs(parseFloat(pin.style.top)-(expected.z+24)/48*100)<1e-8);assert(Math.abs(worldPin.z-expected.z)<1e-8);
 assert.equal(intents.length,beforeMapIntents);assert.deepEqual(mapPose,beforePose);assert.equal(steps.length,beforeSteps);
 key('Escape');assert(pin.hidden);assert.equal(worldPin,null);assert.equal(legend.textContent,'White: you\nGold: goal\nTap to pin');assert(!panel.hidden);assert(mapControls[2].textContent.startsWith('Water stop approach'));
 tap(args.plan.spawn);assert(!pin.hidden);
 toggle.emit('click',{isTrusted:true});assert(panel.hidden);assert(pin.hidden);assert.equal(worldPin,null);assert(mapControls[2].textContent.startsWith('Water stop approach'));toggle.emit('click',{isTrusted:true});assert(!panel.hidden);assert.equal(area.children.length,2);
 tap(args.plan.spawn);assert(!pin.hidden);clock=6383;key('ArrowUp');assert(panel.hidden);assert(pin.hidden);assert.equal(worldPin,null);assert.equal(legend.textContent,'White: you\nGold: goal\nTap to pin');assert(toggle.disabled);assert.equal(intents.length,beforeMapIntents);
 frame(6400);toggle.emit('click',{isTrusted:true});assert(!panel.hidden);win.emit('blur');assert(panel.hidden);assert(toggle.disabled);
 win.emit('focus');frame(6416);assert(panel.hidden);assert(!toggle.disabled);
 toggle.emit('click',{isTrusted:true});assert(!panel.hidden);
 mapControls[3].emit('click',{isTrusted:true});assert(panel.hidden);assert(toggle.disabled);assert(!mapControls[4].hidden);
 toggle.emit('click',{isTrusted:true});assert(panel.hidden);nearby=false;frame(6432);assert(!toggle.disabled);
 host.clientHeight=340;notifyResize();frame(6448);assert(toggle.disabled);toggle.emit('click',{isTrusted:true});assert(panel.hidden);
 host.clientHeight=360;notifyResize();frame(6464);assert(!toggle.disabled);toggle.emit('click',{isTrusted:true});assert(!panel.hidden);assert.equal(panel.style.width,'98px');
 mapOwner.dispose();assert.equal(host.childElementCount,0);assert.equal(callbacks.size,0);
 }
});

test('every stage retains the same three accessible vessel props and matched footprints',()=>{
 for(const seed of [0,1,42,65535,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),v=plan.solids.filter(s=>s.type==='vessel');
  assert.equal(v.length,3);
  const root=new T.Scene(),scene=new CaravanStageScene(root,plan);
  const group=scene.root.getObjectByName('caravan-supply-vessels');assert(group);assert.equal(group.children.length,3);
  root.updateMatrixWorld(true);
  for(let i=0;i<3;i++){
   const p=v[i],mesh=group.children[i];
   assert.equal(mesh.name,'water-vessel-'+(i+1));assert.equal(mesh.children.length,5);
   assert.equal(mesh.position.x,p.x);assert.equal(mesh.position.y,p.y);assert.equal(mesh.position.z,p.z);
   assert.equal(p.y,plan.height(p.x,p.z));assert(!plan.canStand(p.x,p.z));
   assert(!plan.canStand(p.x-p.r-.37,p.z));assert(plan.canStand(plan.trail(p.z),p.z));
   assert(plan.solids.filter(s=>s!==p).every(s=>Math.hypot(s.x-p.x,s.z-p.z)>s.r+p.r+.30));
   const box=new T.Box3().setFromObject(mesh);
   assert(box.min.x>=p.x-p.r-1e-6&&box.max.x<=p.x+p.r+1e-6);
   assert(box.min.z>=p.z-p.r-1e-6&&box.max.z<=p.z+p.r+1e-6);
   const support=mesh.getObjectByName('vessel-stone-footing'),body=mesh.getObjectByName('vessel-body');
   assert(support&&body);const range=caravanPropGroundRange(plan,p.x,p.z,.32);
   const supportBox=new T.Box3().setFromObject(support),bodyBox=new T.Box3().setFromObject(body);
   assert(Math.abs(supportBox.min.y-(range.low-.025))<1e-6);
   assert(Math.abs(supportBox.max.y-(range.high+.035))<1e-6);
   assert(Math.abs(bodyBox.min.y-supportBox.max.y)<1e-6);assert(box.max.y-p.y>.8);
   for(let a=0;a<=12;a++)for(let b=0;b<=12;b++){
    const y=plan.height(p.x-.32+.64*a/12,p.z-.32+.64*b/12);
    assert(y>=range.low-1e-7&&y<=range.high+1e-7);
   }
   const ray=new T.Raycaster(new T.Vector3(p.x-2,p.y+.4,p.z),new T.Vector3(1,0,0),0,4);
   const hit=ray.intersectObject(mesh,true)[0];assert(hit);assert(Math.abs(hit.point.x-p.x)<=p.r+1e-6);
  }
  const resources=[...scene.geometries,...scene.materials],counts=new Map(resources.map(x=>[x,0]));
  for(const x of resources)x.addEventListener('dispose',()=>counts.set(x,counts.get(x)+1));
  scene.dispose();scene.dispose();assert([...counts.values()].every(n=>n===1));assert.equal(root.children.length,0);
 }
});

test('local caravan advice follows collision-matched approaches and never advances progress',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>(Math.imul(i,2654435761)>>>0))])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan),target=caravanStageTarget(plan);
  assert(target&&Object.isFrozen(target));assert(plan.canStand(target.x,target.z));assert.equal(target.y,plan.height(target.x,target.z));
  let pos={x:plan.trail(target.z),z:target.z};
  for(let i=0;i<100;i++){
   const gap=target.x-pos.x;if(Math.abs(gap)<1e-7)break;
   const next=stepCaravanStage(plan,pos,Math.sign(gap)*Math.min(1,Math.abs(gap)/.1),0,.025);
   assert(next&&plan.canStand(next.x,next.z));pos=next;
  }
  assert(Math.abs(pos.x-target.x)<1e-6);
  const g=caravanStageGuidance(target,plan.spawn,0);
  assert(g&&Object.isFrozen(g));assert.equal(g.distance,Math.hypot(target.x-plan.spawn.x,target.z-plan.spawn.z));
  assert.equal(caravanStageGuidance(target,target,0).nearby,true);
  assert.equal(JSON.stringify(plan),before);
 }
 const target={x:0,z:4,label:'Trail viewpoint'},pose={x:0,z:0};
 assert.equal(caravanStageGuidance(target,pose,0).direction,'ahead');
 assert.equal(caravanStageGuidance(target,pose,Math.PI/2).direction,'right');
 assert.equal(caravanStageGuidance(target,pose,-Math.PI/2).direction,'left');
 assert.equal(caravanStageGuidance(target,pose,Math.PI).direction,'behind');
 assert.equal(caravanStageGuidance(target,pose,NaN),null);
 assert.equal(caravanStageTarget(null),null);
});

test('owned static encounter camera reuses only exact probes while recovering identically',()=>{
 const p=createCaravanStagePlan(42,5),stage=new CaravanStageScene(new T.Scene(),p);
 const liveCamera=new T.PerspectiveCamera(55,1,.05,100),cachedCamera=new T.PerspectiveCamera(55,1,.05,100);
 const live=new CaravanStageCamera(liveCamera,stage),cached=new CaravanStageCamera(cachedCamera,stage,{staticCollision:true});
 let probes=0,terrainProbes=0;
 // Count logical visibility queries independently of the solid broadphase.
 // A culled terrain mesh is not evidence of a reused camera probe.
 const original=T.Raycaster.prototype.intersectObjects,groundRaycast=stage.ground.raycast;
 T.Raycaster.prototype.intersectObjects=function(...args){probes++;return original.apply(this,args);};
 stage.ground.raycast=function(...args){terrainProbes++;return groundRaycast.apply(this,args);};
 try{
  const compare=(pose,dt)=>{
   const before=terrainProbes;
   const a=live.update(pose,dt);assert.equal(terrainProbes-before,5,'default camera still visits terrain for every ray');
   const b=cached.update(pose,dt);
   assert.deepEqual(b,a);
   assert.deepEqual(cachedCamera.position.toArray(),liveCamera.position.toArray());
   assert.deepEqual(cachedCamera.quaternion.toArray(),liveCamera.quaternion.toArray());
   return b;
  };
  const l=p.landmark,close={x:l.x,y:p.height(l.x,l.z),z:l.z},open={...p.spawn,y:p.height(p.spawn.x,p.spawn.z)};
  live.orbit(0,.92,8);cached.orbit(0,.92,8);
  const a=compare(close,0);assert(a.radius<4);
  assert.equal(probes,10);
  for(let i=0;i<60;i++)compare(close,1/60);
  assert.equal(probes,10+60*5);
  const b=compare(open,.1);assert(b.radius>a.radius&&b.radius<b.limit);
  assert.equal(probes,10+60*5+10);
  for(let i=0;i<120;i++)compare(open,1/60);
  assert.equal(probes,20+180*5);
  assert(cachedCamera.position.distanceTo(new T.Vector3(open.x,open.y+1.45,open.z))>7.9);
  // Moving and orbiting must retain exact live collision and camera results.
  for(let i=0;i<24;i++){
   const z=open.z-i*.2,x=p.trail(z),pose={x,y:p.height(x,z),z};
   live.orbit(i*.03,.48+i*.005,7+i*.05);cached.orbit(i*.03,.48+i*.005,7+i*.05);
   const before=probes;compare(pose,.016);assert.equal(probes-before,10);
  }
  // Default callers still probe on every update, even if the pose is fixed.
  const before=probes;live.update(open,0);live.update(open,0);assert.equal(probes-before,10);
 }finally{
  T.Raycaster.prototype.intersectObjects=original;
  stage.ground.raycast=groundRaycast;
  stage.dispose();
 }
});

test('local inspection requires reachable actual props and reports only acknowledged water',()=>{
 const supplies=Object.freeze({water:Object.freeze([0,2,3])});
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage),before=JSON.stringify(p),v=p.solids.filter(s=>s.type==='vessel');
  assert.equal(inspectCaravanStage(p,p.spawn,supplies),null);
  for(let i=0;i<3;i++){
   const s=v[i],pose={x:s.x-s.r-.45,z:s.z};
   assert(p.canStand(pose.x,pose.z));
   const found=inspectCaravanStage(p,pose,supplies);
   assert(found&&Object.isFrozen(found));assert.equal(found.id,'vessel-'+(i+1));
   assert(found.detail.includes(supplies.water[i]+'/3 units'));
   assert.equal(inspectCaravanStage(p,s,supplies),null);
   assert.equal(inspectCaravanStage(p,pose,{water:[4,0,0]}),null);
   assert.equal(inspectCaravanStage(p,pose,{water:new Array(3)}),null);
  }
  if(p.landmark?.type==='well'){
   const w=p.solids.find(s=>s.type==='well'),pose={x:w.x+(stage===6?1:-1)*(w.r+.45),z:w.z};
   assert.equal(inspectCaravanStage(p,pose,supplies)?.id,'well');
  }
  if(p.landmark?.type==='temporary-shelter')assert.equal(inspectCaravanStage(p,p.landmark,supplies)?.id,'shelter');
  assert.equal(JSON.stringify(p),before);
 }
 const p=createCaravanStagePlan(42,0),s=p.solids.filter(x=>x.type==='vessel')[0],pose={x:s.x-s.r-1,z:s.z};
 const blocked={...p,solids:[...p.solids,{type:'rock',x:pose.x+.5,z:pose.z,r:.24}]};
 assert.equal(inspectCaravanStage(blocked,pose,supplies),null);
 assert.equal(inspectCaravanStage(p,pose,null),null);
});


test('harness stand is a stage-two physical prop with a reachable inspection, exact collision and actual geometry',()=>{
 const supplies={water:[4-1,2,1]};
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)]){
  for(let step=0;step<9;step++){
   const p=createCaravanStagePlan(seed,step),props=p.solids.filter(s=>s.type==='harness');
   assert.equal(props.length,step===2?1:0);
   if(step!==2)continue;
   const h=props[0],target=caravanStageTarget(p),before=JSON.stringify(p);
   assert(!p.canStand(h.x,h.z));assert(p.canStand(target.x,target.z));
   assert.equal(target.label,'Harness inspection approach');
   assert.equal(inspectCaravanStage(p,target,supplies)?.id,'harness');
   assert.equal(inspectCaravanStage(p,p.spawn,supplies),null);
   assert.equal(inspectCaravanStage(p,h,supplies),null);
   const blocked={...p,solids:[...p.solids,{type:'rock',x:target.x+.4,z:target.z,r:.12}]};
   assert.equal(inspectCaravanStage(blocked,target,supplies),null);
   const root=new T.Scene(),scene=new CaravanStageScene(root,p),stand=scene.root.getObjectByName('caravan-harness-stand');
   assert(stand);root.updateMatrixWorld(true);
   const box=new T.Box3().setFromObject(stand);
   for(const x of [box.min.x,box.max.x])for(const z of [box.min.z,box.max.z])assert(Math.hypot(x-h.x,z-h.z)<=h.r);
   assert.equal(stand.children.filter(o=>o.name==='leather-harness-loop').length,2);
   assert.equal(stand.children.filter(o=>o.name==='brass-harness-fitting').length,2);
   const ray=new T.Raycaster(new T.Vector3(h.x-2,stand.position.y+stand.children.find(o=>o.name==='stand-crossbar').position.y,h.z),new T.Vector3(1,0,0),0,4);
   assert(ray.intersectObject(stand,true).length>0);
   assert.equal(JSON.stringify(p),before);
   scene.dispose();assert.equal(root.children.length,0);
  }
 }
});


test('arrival ledger is reachable only in the final encounter and reads a coherent acknowledged inventory',()=>{
 const supplies={water:[0,2,3],feed:2,cargo:4,load:11,capacity:18};
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)]){
  for(let step=0;step<9;step++){
   const p=createCaravanStagePlan(seed,step),props=p.solids.filter(s=>s.type==='ledger');
   assert.equal(props.length,step===8?1:0);
   if(step!==8)continue;
   const h=props[0],target=caravanStageTarget(p),before=JSON.stringify(p);
   assert(!p.canStand(h.x,h.z));assert(p.canStand(target.x,target.z));
   assert.equal(target.label,'Arrival ledger approach');
   const inspection=inspectCaravanStage(p,target,supplies);
   assert.equal(inspection?.id,'ledger');assert(inspection.detail.includes('Saved load 11/18'));
   assert(inspection.detail.includes('Water 5 · Feed 2 · Cargo 4'));
   assert.equal(inspectCaravanStage(p,p.spawn,supplies),null);
   assert.equal(inspectCaravanStage(p,h,supplies),null);
   for(const invalid of [{...supplies,load:12},{...supplies,cargo:-1},{...supplies,capacity:19},{water:[0,2,3]}])
    assert.equal(inspectCaravanStage(p,target,invalid),null);
   const blocked={...p,solids:[...p.solids,{type:'rock',x:target.x+.4,z:target.z,r:.12}]};
   assert.equal(inspectCaravanStage(blocked,target,supplies),null);
   const root=new T.Scene(),scene=new CaravanStageScene(root,p),stand=scene.root.getObjectByName('caravan-arrival-ledger');
   assert(stand);root.updateMatrixWorld(true);
   const box=new T.Box3().setFromObject(stand);
   for(const x of [box.min.x,box.max.x])for(const z of [box.min.z,box.max.z])assert(Math.hypot(x-h.x,z-h.z)<=h.r);
   assert.equal(stand.children.filter(o=>o.name==='ledger-page').length,2);
   const ray=new T.Raycaster(new T.Vector3(h.x-2,stand.position.y+stand.children.find(o=>o.name==='ledger-desk').position.y,h.z),new T.Vector3(1,0,0),0,4);
   assert(ray.intersectObject(stand,true).length>0);
   assert.equal(JSON.stringify(p),before);
   scene.dispose();assert.equal(root.children.length,0);
  }
 }
});

test('caravan ground detail is deterministic, world-anchored and owned once per stage',()=>{
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage),saved=JSON.stringify(p),detail=caravanGroundDetail(seed,stage),again=caravanGroundDetail(seed,stage);
  assert.equal(detail.size,128);assert.equal(detail.rgba.length,128*128*4);
  assert.deepEqual(detail.rgba,again.rgba);assert.notEqual(detail.rgba,again.rgba);
  assert.notDeepEqual(detail.rgba,caravanGroundDetail(seed,(stage+1)%9).rgba);
  let lo=255,hi=0,seam=0,channels=true;
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
   const i=(y*128+x)*4,v=detail.rgba[i];lo=Math.min(lo,v);hi=Math.max(hi,v);
   channels=channels&&detail.rgba[i+1]===v&&detail.rgba[i+2]===v&&detail.rgba[i+3]===255;
   if(x===0)seam=Math.max(seam,Math.abs(v-detail.rgba[(y*128+127)*4]));
   if(y===0)seam=Math.max(seam,Math.abs(v-detail.rgba[(127*128+x)*4]));
  }
  assert(channels);assert(lo>=201&&hi<=255&&hi-lo>=12);assert(seam<=35);
  const parent=new T.Scene(),scene=new CaravanStageScene(parent,p),ground=scene.ground;
  const tex=ground.material.map,uv=ground.geometry.attributes.uv,pos=ground.geometry.attributes.position;
  const expected=['caravan-ground-detail','caravan-ground-normal','caravan-ground-contact-ao','caravan-vessel-grain','caravan-vessel-normal','caravan-stone-grain','caravan-stone-normal',...(stage===5?['caravan-shelter-weave','caravan-shelter-normal']:[]),...([3,6].includes(stage)?['caravan-well-normal']:[])];
  assert.deepEqual([...scene.textures].map(t=>t.name).sort(),expected.sort());
  assert(scene.textures.has(tex));assert(tex.isDataTexture);
  assert.equal(tex.wrapS,T.RepeatWrapping);assert.equal(tex.wrapT,T.RepeatWrapping);
  assert.equal(tex.minFilter,T.LinearMipmapLinearFilter);assert.equal(tex.magFilter,T.LinearFilter);
  assert.equal(tex.colorSpace,T.NoColorSpace);assert.equal(tex.generateMipmaps,true);
  assert.deepEqual(tex.image.data,detail.rgba);assert.equal(uv.count,pos.count);
  assert.equal(ground.geometry.index.count,32*48*6);
  for(let i=0;i<pos.count;i++){
   assert.equal(uv.getX(i),pos.getX(i)/4);assert.equal(uv.getY(i),pos.getZ(i)/4);
   assert(Math.abs(pos.getY(i)-p.height(pos.getX(i),pos.getZ(i)))<1e-6);
  }
  const grass=scene.root.getObjectByName('salt-grass'),color=grass.geometry.attributes.color;
  assert.equal(grass.material.vertexColors,true);assert.equal(color.count,grass.geometry.attributes.position.count);
  assert.equal(grass.geometry.index.count,45);
  for(let i=0;i<25;i+=5)assert(color.getX(i)<color.getX(i+2)&&color.getX(i+2)<color.getX(i+4));
  let released=0;tex.addEventListener('dispose',()=>released++);scene.dispose();scene.dispose();
  assert.equal(released,1);assert.equal(scene.textures.size,0);assert.equal(parent.children.length,0);
  assert.equal(JSON.stringify(p),saved);
 }
 for(const args of [[-1,0],[0,9],[0,1.5],[NaN,0],[0xffffffff+1,0]])assert.equal(caravanGroundDetail(...args),null);
});

test('storm shelter cloth and timber follow the real supported roof and preserve walkable ground',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)]){
  const p=createCaravanStagePlan(seed,5),before=JSON.stringify(p),root=new T.Scene(),scene=new CaravanStageScene(root,p),l=p.landmark;
  const canopy=scene.root.getObjectByName('temporary-canvas'),cloth=canopy.getObjectByName('shelter-tensioned-cloth');
  assert(cloth,'tensioned cloth is present');root.updateMatrixWorld(true);
  const pos=cloth.geometry.attributes.position,colors=cloth.geometry.attributes.color;
  const mapRoof=caravanStageMap(p).shelter;cloth.geometry.computeBoundingBox();const box=cloth.geometry.boundingBox;
  assert(Math.abs(box.min.x+l.x+16-mapRoof.x)<1e-6);assert(Math.abs(box.min.z+l.z+24-mapRoof.y)<1e-6);
  assert(Math.abs(box.max.x-box.min.x-mapRoof.width)<1e-6);assert(Math.abs(box.max.z-box.min.z-mapRoof.depth)<1e-6);
  assert.equal(pos.count,195);assert.equal(colors.count,pos.count);assert.equal(cloth.geometry.index.count,1008);
  assert.equal(cloth.geometry.attributes.uv.count,pos.count);assert.equal(cloth.material.vertexColors,true);
  assert.equal(canopy.children.filter(o=>o.name==='shelter-longitudinal-rail').length,3);
  assert.equal(canopy.children.filter(o=>o.name==='shelter-cross-frame').length,8);
  const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
  const hitAt=(x,z)=>{ray.set(new T.Vector3(x,10,z),down);return ray.intersectObject(cloth,false)[0];};
  for(const post of scene.root.children.filter(o=>o.name==='shelter-post')){
   const hit=hitAt(post.position.x,post.position.z);assert(hit,'post roof intersection');
   assert(Math.abs(hit.point.y-(post.position.y+post.scale.y/2))<1e-5,'post reaches fabric');
   assert(!p.canStand(post.position.x,post.position.z));
  }
  for(let i=0;i<=12;i++)for(let j=0;j<=12;j++){
   const x=l.x-1.89+3.78*i/12,z=l.z-2.04+4.08*j/12,hit=hitAt(x,z);
   assert(hit,'roof coverage');assert(hit.face.normal.y>.75,'roof normals');
   assert(hit.point.y-p.height(x,z)>2.2,'cloth ground clearance');
   if(i!==6&&i!==0&&i!==12){
    const oldRoof=canopy.position.y+.62*(1-Math.abs(x-l.x)/1.9);
    assert(hit.point.y<oldRoof-0.01,'cloth tension profile');
   }
  }
  for(const beam of canopy.children.filter(o=>o!==cloth)){
   const b=beam.geometry.attributes.position;
   for(let i=0;i<b.count;i++){
    const v=new T.Vector3().fromBufferAttribute(b,i).applyMatrix4(beam.matrixWorld);
    const hit=hitAt(v.x,v.z);assert(hit,'beam below footprint');assert(v.y<=hit.point.y+1e-5,'beam penetrates canvas '+seed+' '+beam.name);
    assert(v.y-p.height(v.x,v.z)>2.0,'beam ground clearance '+seed);
   }
  }
  const camera=new T.PerspectiveCamera(55,1,.05,100),rig=new CaravanStageCamera(camera,scene);
  rig.orbit(0,.92,8);assert(rig.update({x:l.x,z:l.z,y:p.height(l.x,l.z)},0).radius<4);
  assert(p.canStand(l.x,l.z));assert.equal(JSON.stringify(p),before);
  const resources=[...scene.geometries,...scene.materials],counts=new Map(resources.map(x=>[x,0]));
  for(const x of resources)x.addEventListener('dispose',()=>counts.set(x,counts.get(x)+1));
  scene.dispose();scene.dispose();assert([...counts.values()].every(n=>n===1));
 }
});

test('both water stops have recessed water, terrain-seated masonry and a bounded collision footprint',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:32},(_,i)=>Math.imul(i,2654435761)>>>0)])for(const stage of [3,6]){
  const p=createCaravanStagePlan(seed,stage),saved=JSON.stringify(p),w=p.solids.find(s=>s.type==='well');
  const root=new T.Scene(),scene=new CaravanStageScene(root,p);
  const base=scene.root.getObjectByName('well-base'),rim=scene.root.getObjectByName('well-stone-rim'),water=scene.root.getObjectByName('well-water');
  root.updateMatrixWorld(true);
  assert.equal(base.geometry.type,'LatheGeometry');assert.equal(rim.geometry.type,'LatheGeometry');
  assert(scene.root.children.length<=10);assert(!p.canStand(w.x,w.z));
  const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
  for(let i=0;i<48;i++){
   const angle=(i+.37)*Math.PI*2/48;
   for(const radius of [0,.4,.69,.87,1.025]){
    const x=w.x+Math.cos(angle)*radius,z=w.z+Math.sin(angle)*radius;
    ray.set(new T.Vector3(x,10,z),down);
    const hits=ray.intersectObjects([base,rim,water,scene.ground],false);
    assert(hits.length>0);
    const hit=hits[0];assert.equal(hit.object,radius<.7?water:rim);
    assert(hit.point.y>p.height(x,z)+.25);
    if(radius<.7)assert(hit.face.normal.z>.99);else assert(hit.face.normal.y>.1);
   }
  }
  // Verify the inner wall actually faces the opening and the foundation
  // remains buried at every outer-ring terrain sample.
  for(let i=0;i<48;i++){
   const angle=(i+.5)*Math.PI*2/48,dx=Math.cos(angle),dz=Math.sin(angle);
   ray.set(new T.Vector3(w.x,water.position.y-.08,w.z),new T.Vector3(dx,0,dz));
   const hit=ray.intersectObject(base,false)[0];assert(hit);
   assert(hit.distance>.70&&hit.distance<.73);
   const v=base.geometry.attributes.position;
   const x=w.x+dx*1.04,z=w.z+dz*1.04;
   assert(base.position.y+v.getY(0)<p.height(x,z));
  }
  for(const o of [base,rim]){
   const v=o.geometry.attributes.position,c=o.geometry.attributes.color;
   assert.equal(v.count,c.count);assert.equal(o.material.vertexColors,true);
   for(let i=0;i<v.count;i++)assert(Math.hypot(v.getX(i),v.getZ(i))<=w.r+1e-6);
  }
  const resources=[...scene.geometries,...scene.materials,...scene.textures],counts=new Map(resources.map(v=>[v,0]));
  for(const v of resources)v.addEventListener('dispose',()=>counts.set(v,counts.get(v)+1));
  scene.dispose();scene.dispose();assert([...counts.values()].every(x=>x===1));assert.equal(root.children.length,0);
  assert.equal(JSON.stringify(p),saved);
 }
});

test('vessel supports bound real clipped terrain cells without changing movement',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan);
  for(const vessel of plan.solids.filter(s=>s.type==='vessel')){
   const range=caravanPropGroundRange(plan,vessel.x,vessel.z,.32);
   assert(range&&Object.isFrozen(range));
   for(let a=0;a<=16;a++)for(let b=0;b<=16;b++){
    const y=plan.height(vessel.x-.32+.64*a/16,vessel.z-.32+.64*b/16);
    assert(y>=range.low-1e-7&&y<=range.high+1e-7);
   }
   assert(!plan.canStand(vessel.x,vessel.z));
  }
  assert.equal(JSON.stringify(plan),before);
 }
 const p=createCaravanStagePlan(42,0);
 for(const args of [[16,0,.32],[0,24,.32],[0,0,0],[NaN,0,.32]])assert.equal(caravanPropGroundRange(p,...args),null);
});

test('harness and ledger timber rests on terrain-seated stone within existing footprints',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:16},(_,i)=>Math.imul(i,2654435761)>>>0)])for(const stage of [2,8]){
  const plan=createCaravanStagePlan(seed,stage),saved=JSON.stringify(plan);
  const prop=plan.solids.find(s=>s.type===(stage===2?'harness':'ledger'));
  const root=new T.Scene(),scene=new CaravanStageScene(root,plan);
  try{
   root.updateMatrixWorld(true);
   const stand=scene.root.getObjectByName(stage===2?'caravan-harness-stand':'caravan-arrival-ledger');
   const supports=stand.children.filter(o=>o.name===(stage===2?'stand-stone-sill':'ledger-stone-pad'));
   assert.equal(supports.length,stage===2?2:4);
   const timber=stand.children.filter(o=>o.name===(stage===2?'stand-foot':'ledger-leg'));
   assert.equal(timber.length,supports.length);
   const envelope=new T.Box3().setFromObject(stand);
   for(const x of [envelope.min.x,envelope.max.x])for(const z of [envelope.min.z,envelope.max.z])
    assert(Math.hypot(x-prop.x,z-prop.z)<=prop.r+1e-6);
   for(const [i,pad] of supports.entries()){
    const box=new T.Box3().setFromObject(pad),wood=new T.Box3().setFromObject(timber[i]);
    assert(Math.abs(wood.min.y-box.max.y)<1e-6);
    for(let a=0;a<=12;a++)for(let b=0;b<=12;b++){
     const x=box.min.x+(box.max.x-box.min.x)*a/12,z=box.min.z+(box.max.z-box.min.z)*b/12;
     const y=plan.height(x,z);
     assert(y>=box.min.y-1e-6&&y<=box.max.y+1e-6);
     assert(!plan.canStand(x,z));
    }
   }
   assert.equal(JSON.stringify(plan),saved);
  }finally{scene.dispose();}
  assert.equal(root.children.length,0);
 }
 const plan=createCaravanStagePlan(42,2);
 assert.equal(caravanPropGroundRange(plan,0,23.9,.1,.2),null);
 assert.equal(caravanPropGroundRange(plan,0,0,.1,0),null);
 assert.equal(caravanPropGroundRange(plan,0,0,.1,Infinity),null);
});

// Independent pre-cache implementation: do not share the optimized axis
// tables, row offsets or RNG helper with production.
function referenceCaravanGroundDetail(seed,stage){
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||
  !Number.isSafeInteger(stage)||stage<0||stage>=9)return null;
 const size=128,rnd=(()=>{let s=(seed^Math.imul(stage+1,0x85ebca6b))>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};})(),rgba=new Uint8Array(size*size*4);
 const layers=[8,16,32,64].map(n=>({n,values:Float32Array.from({length:n*n},()=>rnd())}));
 const noise=(layer,x,z)=>{
  const {n,values}=layer,u=x*n/size,v=z*n/size,ix=Math.floor(u),iz=Math.floor(v);
  let a=u-ix,b=v-iz;a=a*a*(3-2*a);b=b*b*(3-2*b);
  const at=(i,j)=>values[(j%n)*n+i%n],p=at(ix,iz),q=at(ix+1,iz),r=at(ix,iz+1),s=at(ix+1,iz+1);
  const t=p+(q-p)*a;return t+(r+(s-r)*a-t)*b;
 };
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const a=noise(layers[0],x+.5,z+.5),b=noise(layers[1],x+.5,z+.5),
   c=noise(layers[2],x+.5,z+.5),d=noise(layers[3],x+.5,z+.5);
  const value=Math.round(Math.max(0,Math.min(1,.79+.09*a+.07*b+.045*c+.07*Math.pow(d,6)))*255);
  const i=(z*size+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=value;rgba[i+3]=255;
 }
 return {size,rgba};
}

test('cached caravan terrain noise preserves the original RGBA bytes',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:12},(_,i)=>Math.imul(i+1,2654435761)>>>0)])for(let stage=0;stage<9;stage++){
  const expected=referenceCaravanGroundDetail(seed,stage),actual=caravanGroundDetail(seed,stage);
  assert.equal(actual.size,expected.size);assert.deepEqual(actual.rgba,expected.rgba);
 }
});

test('caravan hero contact decal follows exact terrain triangles and reuses owned buffers',()=>{
 const positions=new Float32Array(75),uvs=new Float32Array(50);
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage);let cell=-1;
  for(let i=0;i<80;i++){
   const x=-16+32*((i*31%81)/80),z=-24+48*((i*17%83)/82);
   cell=writeCaravanContactPatch(plan,x,z,positions,uvs,cell);
   assert(Number.isSafeInteger(cell));
   for(let n=0;n<25;n++){
    const gx=positions[n*3],gz=positions[n*3+2];
    assert(Math.abs(positions[n*3+1]-plan.height(gx,gz)-.012)<1e-6);
    assert(Math.abs(uvs[n*2]-(.5+(gx-x)/2))<1e-6);
    assert(Math.abs(uvs[n*2+1]-(.5+(gz-z)/2))<1e-6);
   }
   for(let j=0;j<4;j++)for(let k=0;k<4;k++){
    const gx=positions[(j*5+k)*3],gz=positions[(j*5+k)*3+2];
    for(const [u,v] of [[.2,.3],[.7,.8]]){
     const a=(j*5+k)*3+1,b=a+3,c=a+15,d=c+3;
     const y=u+v<=1?positions[a]+(positions[b]-positions[a])*u+(positions[c]-positions[a])*v:positions[d]+(positions[c]-positions[d])*(1-u)+(positions[b]-positions[d])*(1-v);
     assert(Math.abs(y-plan.height(gx+u,gz+v)-.012)<1e-6);
    }
   }
  }
 }
 const plan=createCaravanStagePlan(42,4),parent=new T.Scene(),stage=new CaravanStageScene(parent,plan);
 const {mesh,update}=createCaravanContactShadow(stage,plan),g=mesh.geometry,p=g.attributes.position,uv=g.attributes.uv,map=mesh.material.map;
 assert(!mesh.visible);assert(update(plan.spawn));assert(mesh.visible);
 assert.equal(g.index.count,96);assert.equal(p.count,25);assert.equal(uv.count,25);
 assert.equal(mesh.material.depthWrite,false);assert.equal(map.image.data.length,4096);
 for(let j=0;j<32;j++)for(let i=0;i<32;i++)if(i===0||i===31||j===0||j===31)assert.equal(map.image.data[(j*32+i)*4+3],0);
 assert(map.image.data[(16*32+16)*4+3]>240);
 const pv=p.version,uvv=uv.version;assert(update(plan.spawn));assert.equal(p.version,pv);assert.equal(uv.version,uvv);
 const next={x:plan.spawn.x+.001,z:plan.spawn.z};assert(update(next));assert.equal(p.version,pv);assert.equal(uv.version,uvv+1);
 assert.equal(update({x:NaN,z:0}),false);assert(!mesh.visible);assert(update(next));assert(mesh.visible);
 let disposals=0;for(const res of [g,mesh.material,map])res.addEventListener('dispose',()=>disposals++);
 stage.dispose();stage.dispose();assert.equal(disposals,3);assert.equal(parent.children.length,0);
});

test('caravan collision broad phase is identical to the original circular oracle at cell edges, tangencies and during walking',()=>{
 const seeds=[0,1,2,17,42,73,99,123,65535,0x80000000,0xffffffff];
 for(const seed of seeds)for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage);
  const oracle=(x,z)=>Number.isFinite(x)&&Number.isFinite(z)&&Math.abs(x)<=16-.38&&Math.abs(z)<=24-.38&&
   !p.solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+.38);
  const check=(x,z)=>assert.equal(p.canStand(x,z),oracle(x,z));
  for(let z=-24;z<=24;z+=1)for(let x=-16;x<=16;x+=1)check(x,z);
  for(let z=-24;z<=24;z+=4)for(let x=-16;x<=16;x+=4)
   for(const d of [-1e-10,0,1e-10]){check(x+d,z);check(x,z+d);}
  for(const s of p.solids)for(let i=0;i<24;i++){
   const a=i*Math.PI/12;
   for(const d of [-1e-10,0,1e-10])check(s.x+(s.r+.38+d)*Math.cos(a),s.z+(s.r+.38+d)*Math.sin(a));
  }
  for(const x of [NaN,Infinity,-Infinity,16-.38,-16+.38,16-.38+1e-10])check(x,0);
  for(const z of [NaN,Infinity,-Infinity,24-.38,-24+.38,24-.38+1e-10])check(0,z);
  // Independent full-solid oracle for a swept player circle. The bin
  // optimization must retain exact circular and swept collision behavior.
  const sweep=(x,z,a,b)=>{
   if(!oracle(x,z)||!oracle(a,b))return false;
   const dx=a-x,dz=b-z,n=dx*dx+dz*dz;
   if(!n)return true;
   return !p.solids.some(s=>{
    const u=((s.x-x)*dx+(s.z-z)*dz)/n;
    return u>0&&u<1&&Math.hypot(x+dx*u-s.x,z+dz*u-s.z)<s.r+.38;
   });
  };
  for(let i=0;i<150;i++){
   const x=-15.5+31*((i*31%151)/151),z=-23.5+47*((i*79%151)/151);
   const a=-15.5+31*((i*73%151)/151),b=-23.5+47*((i*13%151)/151);
   assert.equal(p.canTraverse(x,z,a,b),sweep(x,z,a,b));
  }
  const reference={...p,canStand:oracle,canTraverse:sweep};
  let a=p.spawn,b=p.spawn;
  for(let i=0;i<900;i++){
   const heading=i*.011,ax=Math.sin(heading),az=-Math.cos(heading);
   a=stepCaravanStage(p,a,ax,az,.025);b=stepCaravanStage(reference,b,ax,az,.025);
   assert.deepEqual(a,b);
  }
 }
});

test('storm shelter posts sit on terrain-seated stone and woven canvas owns its filtered detail',()=>{
 const weave=caravanShelterWeave(),again=caravanShelterWeave();
 assert.equal(weave.size,64);assert.deepEqual(weave.rgba,again.rgba);
 assert.equal(weave.rgba.length,64*64*4);
 const shades=new Set();
 for(let i=0;i<weave.rgba.length;i+=4){
  const v=weave.rgba[i];shades.add(v);
  assert(v>=185&&v<=245);assert.equal(weave.rgba[i+1],v);assert.equal(weave.rgba[i+2],v);assert.equal(weave.rgba[i+3],255);
 }
 assert(shades.size>20);
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:32},(_,i)=>Math.imul(i,2654435761)>>>0)]){
  const p=createCaravanStagePlan(seed,5),before=JSON.stringify(p),root=new T.Scene(),scene=new CaravanStageScene(root,p);
  const feet=scene.root.getObjectByName('shelter-post-footings');
  const posts=scene.root.children.filter(o=>o.name==='shelter-post');
  const supports=p.solids.filter(o=>o.type==='post');
  assert(feet?.isInstancedMesh&&scene.instances.has(feet));
  assert.equal(feet.count,4);assert.equal(posts.length,4);assert(scene.root.children.length<=10);
  assert.equal(feet.parent.name,'temporary-canvas');
  scene.root.updateWorldMatrix(true,true);
  const matrix=new T.Matrix4(),local=new T.Matrix4(),position=new T.Vector3(),scale=new T.Vector3(),rotation=new T.Quaternion();
  const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
  for(const [i,s] of supports.entries()){
   feet.getMatrixAt(i,local);matrix.multiplyMatrices(feet.matrixWorld,local);
   matrix.decompose(position,rotation,scale);
   assert(Math.abs(position.x-s.x)<1e-6&&Math.abs(position.z-s.z)<1e-6);
   const post=posts.find(o=>o.position.x===s.x&&o.position.z===s.z);
   assert(post);assert(scale.y>0&&post.scale.y>0);
   const range=caravanPropGroundRange(p,s.x,s.z,s.r);
   const bottom=position.y-scale.y/2,seat=position.y+scale.y/2;
   // Instanced matrix attributes are Float32, unlike Object3D positions.
   assert(Math.abs(bottom-(range.low-.025))<1e-6);
   assert(Math.abs(seat-(range.high+.025))<1e-6);
   assert(Math.abs(seat-(post.position.y-post.scale.y/2))<1e-6);
   // Real recursive raycast must still hit the correct footing, not just
   // the bounding sphere. The top centre is clear of triangle edges.
   ray.set(new T.Vector3(s.x+.02,seat+.15,s.z+.02),down);ray.far=.3;
   const hit=ray.intersectObject(feet,false)[0];
   assert(hit&&hit.instanceId===i);assert(Math.abs(hit.point.y-seat)<1e-6);
   for(let i=0;i<=12;i++)for(let j=0;j<=12;j++){
    const x=s.x-s.r+2*s.r*i/12,z=s.z-s.r+2*s.r*j/12,y=p.height(x,z);
    assert(bottom<y&&seat>y);
   }
   const pos=feet.geometry.attributes.position;
   for(let i=0;i<pos.count;i++)assert(Math.hypot(pos.getX(i),pos.getZ(i))<=s.r+1e-7);
  }
  const cloth=scene.root.getObjectByName('shelter-tensioned-cloth'),map=cloth.material.map;
  assert(map&&scene.textures.has(map));assert.equal(map.name,'caravan-shelter-weave');
  assert.equal(map.wrapS,T.RepeatWrapping);assert.equal(map.wrapT,T.RepeatWrapping);
  assert.equal(map.repeat.x,4);assert.equal(map.repeat.y,4);
  assert.equal(map.minFilter,T.LinearMipmapLinearFilter);assert.equal(map.generateMipmaps,true);
  assert.equal(map.colorSpace,T.NoColorSpace);assert.deepEqual(map.image.data,weave.rgba);
  assert.equal(JSON.stringify(p),before);
  let disposed=0,footDisposed=0;map.addEventListener('dispose',()=>disposed++);
  feet.addEventListener('dispose',()=>footDisposed++);
  scene.dispose();scene.dispose();assert.equal(disposed,1);assert.equal(footDisposed,1);
 }
 const other=new CaravanStageScene(new T.Scene(),createCaravanStagePlan(42,4));
 assert(![...other.textures].some(t=>t.name==='caravan-shelter-weave'));other.dispose();
});


test('immutable caravan camera rejects missed prop bounds without changing real collision probes',()=>{
 let baselineCalls=0,candidateCalls=0;
 for(const seed of [0,42,4294967295])for(const index of [0,2,3,5,8]){
  const plan=createCaravanStagePlan(seed,index),stage=new CaravanStageScene(new T.Scene(),plan);
  const a=new T.PerspectiveCamera(55,1,.05,100),b=new T.PerspectiveCamera(55,1,.05,100);
  const live=new CaravanStageCamera(a,stage),cached=new CaravanStageCamera(b,stage,{staticCollision:true});
  let candidate=false;
  for(const root of stage.root.children.filter(o=>['caravan-supply-vessels','caravan-harness-stand','caravan-arrival-ledger','well-base','well-stone-rim','temporary-canvas','shelter-post'].includes(o.name)))root.traverse(o=>{
   if(!o.isMesh)return;const original=o.raycast;
   o.raycast=function(...args){if(candidate)candidateCalls++;else baselineCalls++;return original.apply(this,args);};
  });
  try{
   const targets=[plan.spawn,plan.focus,...plan.solids.filter(s=>['vessel','well','harness','ledger','post'].includes(s.type))];
   for(const point of targets)for(let i=0;i<8;i++){
    const x=point.x+.61*Math.cos(i*Math.PI/4),z=point.z+.61*Math.sin(i*Math.PI/4),pose={x,z,y:plan.height(x,z)};
    const yaw=i*Math.PI/4,pitch=.26+.08*i,radius=4+i;
    live.orbit(yaw,pitch,radius);cached.orbit(yaw,pitch,radius);
    candidate=false;const expected=live.update(pose,.083);
    candidate=true;const actual=cached.update(pose,.083);
    assert.deepEqual(actual,expected);assert.deepEqual(b.position.toArray(),a.position.toArray());assert.deepEqual(b.quaternion.toArray(),a.quaternion.toArray());
   }
  }finally{stage.dispose();}
 }
 assert(baselineCalls>0);assert(candidateCalls<baselineCalls*.65,'static props should avoid most missed raycasts: '+candidateCalls+'/'+baselineCalls);
});

test('all three opaque vessels share a deterministic filtered original stave material with exact texture ownership',()=>{
 // Retained independent pre-hoist albedo oracle.
 function originalGrain(){
 const size=128,rgba=new Uint8Array(size*size*4),tau=Math.PI*2;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;
  const stave=.5+.5*Math.cos(tau*8*u);
  const seam=Math.pow(stave,32);
  const coarse=.5+.5*Math.sin(tau*(37*u+.16*Math.sin(tau*v)+.08*Math.cos(tau*2*v)));
  const fine=.5+.5*Math.sin(tau*(59*u+.11*Math.sin(tau*3*v)));
  const grain=.82+.08*coarse+.055*fine-.15*seam;
  const shade=Math.round(255*grain),i=(y*size+x)*4;
  rgba[i]=rgba[i+1]=rgba[i+2]=shade;rgba[i+3]=255;
 }
 return {size,rgba};
}
 const detail=caravanVesselGrain(),again=caravanVesselGrain(),original=originalGrain().rgba;
 assert.deepEqual(detail.rgba,original);
 const relief=caravanVesselNormal(detail);
 assert(relief);assert.equal(relief.size,128);
 assert.deepEqual(relief.rgba,caravanVesselNormal(detail).rgba);
 for(const invalid of [null,{size:64,rgba:original},{size:128,rgba:new Uint8Array(4)}])assert.equal(caravanVesselNormal(invalid),null);
 const flat=caravanVesselNormal({size:128,rgba:new Uint8Array(original.length).fill(190)});
 let tilt=0;
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const i=(y*128+x)*4,s=(a,b)=>original[(((b+128)%128)*128+(a+128)%128)*4];
  const dx=(s(x+1,y)-s(x-1,y))*.018*128/(2*255),dy=(s(x,y+1)-s(x,y-1))*.012*128/(2*255),len=Math.hypot(dx,dy,1);
  const a=relief.rgba[i]/127.5-1,b=relief.rgba[i+1]/127.5-1,c=relief.rgba[i+2]/127.5-1;
  assert(Math.abs(a+dx/len)<=1/255+1e-10&&Math.abs(b+dy/len)<=1/255+1e-10&&Math.abs(c-1/len)<=1/255+1e-10);
  assert(Math.abs(Math.hypot(a,b,c)-1)<.008&&relief.rgba[i+3]===255);
  assert(flat.rgba[i]===128&&flat.rgba[i+1]===128&&flat.rgba[i+2]===255&&flat.rgba[i+3]===255);
  tilt=Math.max(tilt,Math.hypot(a,b));
 }
 assert(tilt>.03&&tilt<.5);assert.deepEqual(detail.rgba,original);
 assert.equal(detail.size,128);assert.equal(detail.rgba.length,128*128*4);
 assert.deepEqual(detail.rgba,again.rgba);assert.notEqual(detail.rgba,again.rgba);
 let low=255,high=0;
 for(let i=0;i<detail.rgba.length;i+=4){
  const v=detail.rgba[i];low=Math.min(low,v);high=Math.max(high,v);
  assert(v===detail.rgba[i+1]&&v===detail.rgba[i+2]&&detail.rgba[i+3]===255);
 }
 assert(low>=165&&high<=245&&high-low>=30);
 for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(42,stage),saved=JSON.stringify(plan),parent=new T.Scene(),scene=new CaravanStageScene(parent,plan);
  const vessels=scene.root.getObjectByName('caravan-supply-vessels');
  const bodies=vessels.children.map(v=>v.getObjectByName('vessel-body'));
  const map=bodies[0].material.map;
  assert(map&&scene.textures.has(map));assert.equal(map.name,'caravan-vessel-grain');
  assert.equal(map.wrapS,T.RepeatWrapping);assert.equal(map.wrapT,T.RepeatWrapping);
  assert.equal(map.colorSpace,T.NoColorSpace);assert.equal(map.minFilter,T.LinearMipmapLinearFilter);
  assert.equal(map.magFilter,T.LinearFilter);assert.equal(map.generateMipmaps,true);
  assert.deepEqual(map.image.data,detail.rgba);
  const normal=bodies[0].material.normalMap;
  assert(normal&&scene.textures.has(normal));assert.equal(normal.name,'caravan-vessel-normal');
  assert.equal(normal.wrapS,T.RepeatWrapping);assert.equal(normal.wrapT,T.RepeatWrapping);
  assert.equal(normal.colorSpace,T.NoColorSpace);assert.equal(normal.minFilter,T.LinearMipmapLinearFilter);
  assert.equal(normal.magFilter,T.LinearFilter);assert.equal(normal.generateMipmaps,true);
  assert.deepEqual(normal.image.data,relief.rgba);
  assert(bodies.every(b=>b.material.normalMap===normal&&b.material===bodies[0].material));
  assert.equal(bodies.length,3);assert(bodies.every(b=>b.material.map===map&&b.geometry===bodies[0].geometry));
  assert(bodies.every(b=>b.geometry.attributes.uv.count===b.geometry.attributes.position.count));
  const names=['caravan-ground-detail','caravan-ground-normal','caravan-ground-contact-ao','caravan-vessel-grain','caravan-vessel-normal','caravan-stone-grain','caravan-stone-normal',...(stage===5?['caravan-shelter-weave','caravan-shelter-normal']:[]),...([3,6].includes(stage)?['caravan-well-normal']:[])];
  assert.deepEqual([...scene.textures].map(t=>t.name).sort(),names.sort());
  const released=new Map([...scene.textures].map(t=>[t,0]));
  for(const t of released.keys())t.addEventListener('dispose',()=>released.set(t,released.get(t)+1));
  scene.dispose();scene.dispose();assert([...released.values()].every(n=>n===1));
  assert.equal(scene.textures.size,0);assert.equal(parent.children.length,0);assert.equal(JSON.stringify(plan),saved);
 }
});

test('inspection checks triangle boundary crests between uniform terrain samples',()=>{
 // This is a deliberately constructed unit-grid ridge, not a new map or
 // an earned traversal. The crest falls between the old .15m samples.
 const vessel={type:'vessel',x:.6,z:.04,r:.45};
 const pose={x:-.9,z:.04},supplies={water:[0,0,0]};
 const plan=height=>({height,solids:[vessel],canStand:()=>true});
 const ridge=h=>(x,z)=>Math.max(0,1-Math.abs(x))*h;
 assert.equal(inspectCaravanStage(plan(ridge(1.112)),pose,supplies),null);
 assert.equal(inspectCaravanStage(plan(ridge(1.10)),pose,supplies)?.id,'vessel-1');
 assert.equal(inspectCaravanStage(plan(()=>0),pose,supplies)?.id,'vessel-1');
 // Test the reverse direction as well, with the same exact grid crest.
 const reverse={x:.9,z:.04},other={...vessel,x:-.6};
 assert.equal(inspectCaravanStage({...plan(ridge(1.112)),solids:[other]},reverse,supplies),null);
 assert.equal(inspectCaravanStage({...plan(ridge(1.10)),solids:[other]},reverse,supplies)?.id,'vessel-1');
 // Invalid terrain may not provide an interaction proof.
 assert.equal(inspectCaravanStage(plan(x=>x===0?NaN:0),pose,supplies),null);
});

test('continuous caravan footprint rejects a shallow vessel chord between clear endpoints',()=>{
 const p=createCaravanStagePlan(42,0),v=p.solids.find(s=>s.type==='vessel');
 const r=v.r+.38,start={x:v.x-.04,z:v.z-r+.0004},end={x:v.x+.04,z:start.z};
 assert(p.canStand(start.x,start.z));assert(p.canStand(end.x,end.z));
 assert(!p.canStand(v.x,start.z));
 const result=stepCaravanStage(p,start,1,0,.02);
 assert.equal(result.x,start.x);assert.equal(result.z,start.z);
 assert(!p.canTraverse(start.x,start.z,end.x,end.z));
 assert(!p.canTraverse(end.x,end.z,start.x,start.z));
 const clearZ=v.z-r-.0004;
 assert(p.canTraverse(start.x,clearZ,end.x,clearZ));
 assert(p.canTraverse(end.x,clearZ,start.x,clearZ));
 assert(p.canTraverse(start.x,start.z,start.x,start.z));
 assert(!p.canTraverse(start.x,start.z,NaN,clearZ));
 assert(!p.canTraverse(start.x,start.z,16,clearZ));
});

test('caravan rock strata sculpt the existing footprint with coherent normals and exact instance ownership',()=>{
 const original=new T.IcosahedronGeometry(1,1),g=caravanRockGeometry(),again=caravanRockGeometry();
 const a=original.attributes.position,b=g.attributes.position,n=g.attributes.normal,c=g.attributes.color;
 assert.equal(a.count,240);assert.equal(b.count,a.count);assert.equal(g.index,null);
 assert.equal(c.count,b.count);assert.deepEqual(Array.from(b.array),Array.from(again.attributes.position.array));
 assert.deepEqual(Array.from(c.array),Array.from(again.attributes.color.array));
 let changed=0;const colors=new Set(),shared=new Map();
 for(let i=0;i<a.count;i++){
  const x=a.getX(i),y=a.getY(i),z=a.getZ(i);
  assert.equal(b.getX(i),x);assert.equal(b.getZ(i),z);assert(Math.abs(b.getY(i))<=1);
  if(Math.abs(b.getY(i)-y)>1e-5)changed++;
  const normal=[n.getX(i),n.getY(i),n.getZ(i)],rgb=[c.getX(i),c.getY(i),c.getZ(i)];
  assert(Math.abs(Math.hypot(...normal)-1)<1e-6);
  assert(rgb.every(v=>Number.isFinite(v)&&v>.5&&v<1.2));colors.add(rgb.join(','));
  const key=[x,y,z].map(v=>Math.round(v*1e6)).join(',');
  const previous=shared.get(key);
  if(previous)for(let j=0;j<7;j++)assert(Math.abs(previous[j]-[b.getY(i),...normal,...rgb][j])<2e-5);
  else shared.set(key,[b.getY(i),...normal,...rgb]);
 }
 assert(changed>100);assert(colors.size>30);assert.equal(g.boundingBox.min.y,-1);assert.equal(g.boundingBox.max.y,1);
 original.dispose();g.dispose();again.dispose();
 const ray=new T.Raycaster(),matrix=new T.Matrix4(),point=new T.Vector3();
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan),world=new T.Scene(),scene=new CaravanStageScene(world,plan);
  world.updateMatrixWorld(true);
  const rocks=scene.root.getObjectByName('solid-rocks'),solids=plan.solids.filter(s=>s.type==='rock');
  assert(rocks.isInstancedMesh);assert.equal(rocks.count,solids.length);assert.equal(rocks.geometry.attributes.position.count,240);
  assert.equal(rocks.material.vertexColors,true);
  const color=[...scene.textures].find(t=>t.name==='caravan-stone-grain'),normal=[...scene.textures].find(t=>t.name==='caravan-stone-normal');
  assert(color&&normal);assert.equal(rocks.material.map,color);assert.equal(rocks.material.normalMap,normal);
  assert.deepEqual(rocks.material.normalScale.toArray(),[.6,.6]);assert.equal(rocks.material.roughness,.94);
  const uv=rocks.geometry.attributes.uv;assert.equal(uv.count,rocks.geometry.attributes.position.count);
  assert.deepEqual(uv.array,original.attributes.uv.array);
  for(let j=0;j<uv.count;j++)assert(Number.isFinite(uv.getX(j))&&Number.isFinite(uv.getY(j)));
  assert.equal(JSON.stringify(plan),before);let disposed=0;
  rocks.geometry.addEventListener('dispose',()=>disposed++);
  for(const [i,s] of solids.entries()){
   rocks.getMatrixAt(i,matrix);
   for(let j=0;j<b.count;j++){
    point.fromBufferAttribute(rocks.geometry.attributes.position,j).applyMatrix4(matrix);
    assert(Math.hypot(point.x-s.x,point.z-s.z)<=s.r+1e-6);
   }
   ray.set(new T.Vector3(s.x,s.y+3,s.z),new T.Vector3(0,-1,0));
   const top=ray.intersectObject(rocks,false).find(h=>h.instanceId===i);
   ray.set(new T.Vector3(s.x,s.y-3,s.z),new T.Vector3(0,1,0));
   const bottom=ray.intersectObject(rocks,false).find(h=>h.instanceId===i);
   assert(top&&top.point.y>s.y);assert(bottom&&bottom.point.y<s.y);
  }
  scene.dispose();scene.dispose();assert.equal(disposed,1);assert.equal(world.children.length,0);
 }
});

test('immutable caravan camera skips terrain and rock bounds without changing exact five-probe results',()=>{
 const count={baselineTerrain:0,candidateTerrain:0,baselineRock:0,candidateRock:0};
 for(const seed of [0,19,42,4294967295])for(let index=0;index<9;index++){
  const p=createCaravanStagePlan(seed,index),stage=new CaravanStageScene(new T.Scene(),p);
  const a=new T.PerspectiveCamera(55,1,.05,100),b=new T.PerspectiveCamera(55,1,.05,100);
  const live=new CaravanStageCamera(a,stage),cached=new CaravanStageCamera(b,stage,{staticCollision:true});
  let who='baseline';
  for(const [name,type] of [['walkable-terrain','Terrain'],['solid-rocks','Rock']]){
   const o=stage.root.getObjectByName(name),original=o.raycast;
   o.raycast=function(...args){count[who+type]++;return original.apply(this,args);};
  }
  try{
   const points=[p.spawn,p.focus,...p.solids.filter(s=>s.type!=='rock'),{x:-14,z:10},{x:14,z:10}];
   for(const point of points)for(let j=0;j<8;j++){
    const x=point.x+.61*Math.cos(j*Math.PI/4),z=point.z+.61*Math.sin(j*Math.PI/4),pose={x,z,y:p.height(x,z)};
    const yaw=j*Math.PI/4,pitch=.26+.08*j,radius=4+j;
    live.orbit(yaw,pitch,radius);cached.orbit(yaw,pitch,radius);
    who='baseline';const expected=live.update(pose,.083);
    who='candidate';const actual=cached.update(pose,.083);
    assert.deepEqual(actual,expected);
    assert.deepEqual(b.position.toArray(),a.position.toArray());
    assert.deepEqual(b.quaternion.toArray(),a.quaternion.toArray());
   }
  }finally{stage.dispose();}
 }
 assert(count.baselineTerrain>0&&count.baselineRock>0);
 assert(count.candidateTerrain<count.baselineTerrain*.2,'terrain broad phase: '+JSON.stringify(count));
 assert(count.candidateRock<count.baselineRock*.9,'rock broad phase: '+JSON.stringify(count));
});

test('salt grass has individually curved rooted leaves within the old triangle and footprint budget',()=>{
 const g=saltGrassGeometry(),p=g.attributes.position,c=g.attributes.color,n=g.attributes.normal;
 assert.equal(p.count,25);assert.equal(g.index.count,45);assert.equal(c.count,p.count);assert.equal(n.count,p.count);
 const heights=new Set();
 for(let i=0;i<p.count;i++){
  assert(Math.hypot(p.getX(i),p.getZ(i))<=.240001);
  assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5);
  if(i%5<2)assert(p.getY(i)<0);
  if(i%5===4)heights.add(p.getY(i));
  assert(c.getX(i)>=0&&c.getX(i)<=1);
 }
 assert.equal(heights.size,5);
 for(let i=0;i<g.index.count;i+=3){
  const a=new T.Vector3().fromBufferAttribute(p,g.index.getX(i));
  const b=new T.Vector3().fromBufferAttribute(p,g.index.getX(i+1));
  const c=new T.Vector3().fromBufferAttribute(p,g.index.getX(i+2));
  assert(b.sub(a).cross(c.sub(a)).lengthSq()>1e-7);
 }
 // Check the actual instance transform and surveyed terrain, not only
 // negative local height. Each blade root must remain seated.
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),parent=new T.Scene(),scene=new CaravanStageScene(parent,plan);
  const grass=scene.root.getObjectByName('salt-grass'),matrix=new T.Matrix4(),v=new T.Vector3();
  assert.equal(grass.count,plan.grass.length);
  for(let i=0;i<grass.count;i++){
   grass.getMatrixAt(i,matrix);
   for(let blade=0;blade<5;blade++)for(let j=0;j<2;j++){
    v.fromBufferAttribute(p,blade*5+j).applyMatrix4(matrix);
    assert(v.y<=plan.height(v.x,v.z)+1e-6);
   }
  }
  scene.dispose();
 }
 g.dispose();
});

test('well ripple normals are periodic, unit length and owned only by the water stop',()=>{
 const detail=caravanWellNormal(),again=caravanWellNormal(),{size,rgba}=detail;
 assert.equal(size,64);assert.equal(rgba.length,16384);assert.deepEqual(rgba,again.rgba);assert.notEqual(rgba,again.rgba);
 let maxTilt=0,minTilt=1,edge=0;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=(y*size+x)*4,nx=rgba[i]/127.5-1,ny=rgba[i+1]/127.5-1,nz=rgba[i+2]/127.5-1;
  assert(Math.abs(Math.hypot(nx,ny,nz)-1)<.012);assert(nz>.94);assert.equal(rgba[i+3],255);
  const tilt=Math.hypot(nx,ny);maxTilt=Math.max(maxTilt,tilt);minTilt=Math.min(minTilt,tilt);
  for(const j of [((y*size+(x+1)%size)*4),((((y+1)%size)*size+x)*4)])
   for(let k=0;k<3;k++)edge=Math.max(edge,Math.abs(rgba[i+k]-rgba[j+k]));
 }
 assert(maxTilt>.15&&minTilt<.04);assert(edge<32);
 for(const stage of [0,3,6]){
  const plan=createCaravanStagePlan(42,stage),before=JSON.stringify(plan),parent=new T.Scene(),scene=new CaravanStageScene(parent,plan);
  const water=scene.root.getObjectByName('well-water');
  if(stage===0){assert.equal(water,undefined);assert(![...scene.textures].some(t=>t.name==='caravan-well-normal'));scene.dispose();continue;}
  const normal=water.material.normalMap,p=water.geometry.attributes.position,c=water.geometry.attributes.color;
  assert(normal&&scene.textures.has(normal));assert.equal(normal.name,'caravan-well-normal');
  assert.equal(normal.wrapS,T.RepeatWrapping);assert.equal(normal.wrapT,T.RepeatWrapping);assert.equal(normal.colorSpace,T.NoColorSpace);
  assert.equal(normal.minFilter,T.LinearMipmapLinearFilter);assert.equal(normal.magFilter,T.LinearFilter);assert.equal(normal.generateMipmaps,true);
  assert.deepEqual(normal.image.data,rgba);assert.equal(water.material.vertexColors,true);assert.equal(water.geometry.index.count,144);
  assert.equal(c.count,p.count);assert(c.getX(0)<c.getX(1));assert(Math.abs(water.geometry.parameters.radius-.735)<1e-8);
  let released=0;normal.addEventListener('dispose',()=>released++);scene.dispose();scene.dispose();assert.equal(released,1);
  assert.equal(parent.children.length,0);assert.equal(JSON.stringify(plan),before);
 }
});

test('ground microrelief follows the original periodic detail without changing terrain or collision',()=>{
 const flat={size:128,rgba:new Uint8Array(128*128*4).fill(190)};
 const neutral=caravanGroundNormal(flat);
 assert(neutral);assert.equal(neutral.rgba.length,65536);
 for(let i=0;i<neutral.rgba.length;i+=4)assert(neutral.rgba[i]===128&&neutral.rgba[i+1]===128&&neutral.rgba[i+2]===255&&neutral.rgba[i+3]===255);
 for(const invalid of [null,{size:64,rgba:flat.rgba},{size:128,rgba:new Uint8Array(4)}])assert.equal(caravanGroundNormal(invalid),null);
 for(const stage of [0,3,4,5,6,8]){
  const plan=createCaravanStagePlan(42,stage),saved=JSON.stringify(plan),detail=caravanGroundDetail(42,stage),original=detail.rgba.slice();
  const normal=caravanGroundNormal(detail),again=caravanGroundNormal(detail),n=normal.size;
  assert.equal(n,128);assert.deepEqual(normal.rgba,again.rgba);assert.notEqual(normal.rgba,again.rgba);
  assert.deepEqual(detail.rgba,original);
  let maxTilt=0;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const i=(y*n+x)*4,read=(a,b)=>original[(((b+n)%n)*n+(a+n)%n)*4];
   const dx=(read(x+1,y)-read(x-1,y))/255*.12/(8/n);
   const dy=(read(x,y+1)-read(x,y-1))/255*.12/(8/n);
   const len=Math.hypot(dx,dy,1),a=normal.rgba[i]/127.5-1,b=normal.rgba[i+1]/127.5-1,c=normal.rgba[i+2]/127.5-1;
   assert(Math.abs(a+dx/len)<=1/255+1e-10&&Math.abs(b+dy/len)<=1/255+1e-10&&Math.abs(c-1/len)<=1/255+1e-10);
   assert(Math.abs(Math.hypot(a,b,c)-1)<.008&&normal.rgba[i+3]===255);
   maxTilt=Math.max(maxTilt,Math.hypot(a,b));
  }
  assert(maxTilt>.08&&maxTilt<.6);
  const parent=new T.Scene(),scene=new CaravanStageScene(parent,plan),mesh=scene.ground,tex=mesh.material.normalMap;
  const baseline=caravanGroundGeometry(plan);
  assert(tex&&scene.textures.has(tex));assert.equal(tex.name,'caravan-ground-normal');
  assert.equal(tex.wrapS,T.RepeatWrapping);assert.equal(tex.wrapT,T.RepeatWrapping);
  assert.equal(tex.colorSpace,T.NoColorSpace);assert.equal(tex.minFilter,T.LinearMipmapLinearFilter);
  assert.equal(tex.magFilter,T.LinearFilter);assert.equal(tex.generateMipmaps,true);
  assert.deepEqual(tex.image.data,normal.rgba);assert.deepEqual(mesh.material.map.image.data,original);
  for(const k of ['position','normal','uv','color'])assert.deepEqual(mesh.geometry.attributes[k].array,baseline.attributes[k].array);
  assert.deepEqual(mesh.geometry.index.array,baseline.index.array);
  baseline.dispose();
  let released=0;tex.addEventListener('dispose',()=>released++);
  scene.dispose();scene.dispose();assert.equal(released,1);assert.equal(parent.children.length,0);
  assert.equal(JSON.stringify(plan),saved);
 }
});

test('caravan ambient motion keeps grass rooted, bounded and calm-safe with unchanged ownership',()=>{
 for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(42,stage),parent=new T.Scene(),scene=new CaravanStageScene(parent,plan);
  const grass=scene.root.getObjectByName('salt-grass'),g=grass.geometry,p=g.attributes.position,n=g.attributes.normal;
  const base=p.array.slice(),normals=n.array.slice(),matrices=grass.instanceMatrix.array.slice(),colors=grass.instanceColor.array.slice();
  const resources=[scene.geometries.size,scene.materials.size,scene.instances.size,scene.textures.size],snapshot=JSON.stringify(plan);
  const water=scene.root.getObjectByName('well-water')?.material.normalMap,bytes=water?.image.data.slice(),texVersion=water?.version;
  const v=new T.Vector3(),matrix=new T.Matrix4();
  assert.equal(scene.animate(0),false);assert.equal(scene.animate(.01),false);
  let movement=0;
  for(const time of [.05,.3,1,1.6,3,6,13]){
   assert.equal(scene.animate(time),true);const version=p.version;
   assert.equal(scene.animate(time+.001),false);assert.equal(p.version,version);
   for(let i=0;i<p.count;i++){
    assert.equal(p.getY(i),base[i*3+1]);
    if(i%5<2){assert.equal(p.getX(i),base[i*3]);assert.equal(p.getZ(i),base[i*3+2]);}
    const delta=Math.hypot(p.getX(i)-base[i*3],p.getZ(i)-base[i*3+2]);movement=Math.max(movement,delta);
    assert(delta<=.035001);assert(Math.hypot(p.getX(i),p.getZ(i))<=.240001);
    assert(Math.abs(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))-1)<1e-5);
    v.fromBufferAttribute(p,i);assert(g.boundingSphere.containsPoint(v));assert(g.boundingBox.containsPoint(v));
   }
   for(let i=0;i<grass.count;i++){
    grass.getMatrixAt(i,matrix);
    for(let j=0;j<p.count;j++){
     v.fromBufferAttribute(p,j).applyMatrix4(matrix);
     assert(grass.boundingSphere.containsPoint(v));assert(grass.boundingBox.containsPoint(v));
     if(j%5<2)assert(v.y<=plan.height(v.x,v.z)+1e-6);
    }
   }
  }
  assert(movement>.015);assert.equal(g.index.count,45);assert.equal(p.count,25);
  assert.deepEqual(grass.instanceMatrix.array,matrices);assert.deepEqual(grass.instanceColor.array,colors);
  assert.deepEqual([scene.geometries.size,scene.materials.size,scene.instances.size,scene.textures.size],resources);
  if(water){assert(water.offset.x>0&&water.offset.y>0);assert.equal(water.version,texVersion);assert.deepEqual(water.image.data,bytes);}
  assert.equal(scene.animate(15,true),true);assert.deepEqual(p.array,base);assert.deepEqual(n.array,normals);
  if(water){assert.equal(water.offset.x,0);assert.equal(water.offset.y,0);}
  assert.equal(scene.animate(16,true),false);assert.equal(scene.animate(NaN),false);
  assert.equal(JSON.stringify(plan),snapshot);
  scene.dispose();assert.equal(scene.animate(17),false);assert.equal(parent.children.length,0);
 }
});

test('caravan grass placement reuses conservative solid bins without changing any seeded encounter',()=>{
 const source=readFileSync(new URL('../public/blackroot/caravan-stage.mjs',import.meta.url),'utf8');
 const start=source.indexOf('const X=16,Z=24'),end=source.indexOf('// Swept walking primitive',start);
 assert(start>=0&&end>start);
 const planSource=source.slice(start,end).replace('export function createCaravanStagePlan','function createCaravanStagePlan');
 const indexed='bins[row(z)*columns+col(x)].some(s=>Math.hypot(x-s.x,z-s.z)<s.r+.3)';
 const full='solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+.3)';
 assert.equal(planSource.split(indexed).length,2);
 let oldVisits=0,newVisits=0;
 const build=(predicate,visit)=>new Function('visit',planSource.replace(indexed,predicate.replace('s=>Math.hypot','s=>(visit(),Math.hypot').replace('<s.r+.3)','<s.r+.3))'))+';return createCaravanStagePlan;')(visit);
 const baseline=build(full,()=>oldVisits++),observed=build(indexed,()=>newVisits++);
 const seeds=[0,1,42,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i+1,2654435761)>>>0)];
 for(const seed of seeds)for(let stage=0;stage<9;stage++){
  const a=baseline(seed,stage),b=observed(seed,stage),c=createCaravanStagePlan(seed,stage);
  assert.deepEqual(b.grass,a.grass);assert.deepEqual(c.grass,a.grass);
  assert.deepEqual(c.solids,a.solids);assert.deepEqual(c.landmark,a.landmark);
  assert.deepEqual(c.spawn,a.spawn);assert.deepEqual(c.focus,a.focus);
 }
 assert(oldVisits>0&&newVisits<oldVisits*.25);
});

test('woven shelter relief is periodic, physically bounded and owned only by the supported canvas',()=>{
 const relief=caravanShelterNormal(),again=caravanShelterNormal();
 assert.equal(relief.size,64);assert.equal(relief.rgba.length,64*64*4);
 assert.deepEqual(relief.rgba,again.rgba);assert.notEqual(relief.rgba,again.rgba);
 const size=relief.size;
 // Independent height oracle uses explicit two-thread over/under weights.
 const height=(x,z)=>{
  x=(x+size)%size;z=(z+size)%size;
  const wx=(1+Math.cos((x+.5)*Math.PI/2))/2,wz=(1+Math.cos((z+.5)*Math.PI/2))/2;
  const a=(Math.floor(x/4)+Math.floor(z/4))%2===0?.76:.24;
  return .0025*(a*wx+(1-a)*wz);
 };
 let directional=0;
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const dx=(height(x+1,z)-height(x-1,z))/(2*(3.8/4)/size);
  const dy=(height(x,z+1)-height(x,z-1))/(2*(4.1/4)/size);
  const n=Math.hypot(dx,dy,1),i=(z*size+x)*4;
  const decoded=[0,1,2].map(k=>relief.rgba[i+k]/127.5-1);
  for(const [k,v] of [-dx/n,-dy/n,1/n].entries())assert(Math.abs(decoded[k]-v)<=1/255+1e-12);
  assert(decoded[2]>.99&&Math.abs(Math.hypot(...decoded)-1)<.01);
  assert(Math.hypot(dx,dy)<.12);assert.equal(relief.rgba[i+3],255);
  if(Math.abs(decoded[0])>.01||Math.abs(decoded[1])>.01)directional++;
  const j=(z*size+(x+8)%size)*4,k=(((z+8)%size)*size+x)*4;
  for(let c=0;c<4;c++){assert.equal(relief.rgba[i+c],relief.rgba[j+c]);assert.equal(relief.rgba[i+c],relief.rgba[k+c]);}
 }
 assert(directional>size*size/2);
 for(const seed of [0,42,97,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),saved=JSON.stringify(plan),parent=new T.Scene(),scene=new CaravanStageScene(parent,plan);
  const cloth=scene.root.getObjectByName('shelter-tensioned-cloth'),normals=[...scene.textures].filter(t=>t.name==='caravan-shelter-normal');
  assert.equal(normals.length,stage===5?1:0);
  if(stage===5){
   const map=normals[0];assert.equal(cloth.material.normalMap,map);assert.equal(cloth.material.side,T.DoubleSide);
   assert.equal(map.colorSpace,T.NoColorSpace);assert.equal(map.wrapS,T.RepeatWrapping);assert.equal(map.wrapT,T.RepeatWrapping);
   assert.equal(map.minFilter,T.LinearMipmapLinearFilter);assert.equal(map.magFilter,T.LinearFilter);assert.equal(map.generateMipmaps,true);
   assert.deepEqual(map.repeat.toArray(),cloth.material.map.repeat.toArray());assert.deepEqual(map.image.data,relief.rgba);
   assert.equal(cloth.geometry.attributes.position.count,195);assert.equal(cloth.geometry.index.count,1008);
   let disposed=0;map.addEventListener('dispose',()=>disposed++);scene.dispose();scene.dispose();assert.equal(disposed,1);
  }else{assert.equal(cloth,undefined);scene.dispose();}
  assert.equal(scene.textures.size,0);assert.equal(parent.children.length,0);assert.equal(JSON.stringify(plan),saved);
 }
});

test('stationary caravan walker performs one checked sweep without skipping moving integration',()=>{
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage);let sweeps=0,allow=true;
  const wrapped={...p,canStand:(x,z)=>allow&&p.canStand(x,z),canTraverse:(...args)=>{sweeps++;return p.canTraverse(...args);}};
  const w=new CaravanStageWalker(wrapped),start=w.snapshot();
  for(const dt of [1/120,1/60,.05,.1,10]){
   sweeps=0;assert.deepEqual(w.advance(0,0,Math.PI,dt),start);assert.equal(sweeps,1);
  }
  sweeps=0;const moving=w.advance(0,-1,0,.1);
  assert(moving.speed>0);assert.equal(sweeps,12);
  let accelerating=moving;
  for(let i=0;i<4;i++){
   sweeps=0;accelerating=w.advance(0,-1,0,.1);assert.equal(sweeps,12);
  }
  assert(accelerating.speed>3.9);
  sweeps=0;const coasting=w.advance(0,0,0,.05);
  assert(coasting.speed>0);assert(coasting.speed<accelerating.speed);assert.equal(sweeps,6);
  const stopped=w.stop();sweeps=0;
  assert.deepEqual(w.advance(0,0,0,.1),stopped);assert.equal(sweeps,1);
  allow=false;sweeps=0;assert.equal(w.advance(0,0,0,.1),null);assert.equal(sweeps,0);
  assert.deepEqual(w.snapshot(),stopped);w.dispose();
 }
});


test('caravan mineral grain and relief share one periodic owned stone pair',()=>{
 const a=caravanStoneSurface(),b=caravanStoneSurface();
 assert.equal(a.size,64);assert.deepEqual(a.color,b.color);assert.deepEqual(a.normal,b.normal);
 assert.notEqual(a.color,b.color);assert.notEqual(a.normal,b.normal);
 assert.equal(a.color.length,16384);assert.equal(a.normal.length,16384);
 let lo=255,hi=0,slopes=0;
 for(let z=0;z<64;z++)for(let x=0;x<64;x++){
  const i=(z*64+x)*4,v=a.color[i],n=a.normal;
  lo=Math.min(lo,v);hi=Math.max(hi,v);
  assert.equal(a.color[i+1],v);assert.equal(a.color[i+2],v);assert.equal(a.color[i+3],255);
  const nx=n[i]/127.5-1,nz=n[i+1]/127.5-1,up=n[i+2]/127.5-1;
  assert.equal(n[i+3],255);assert(up>.97);assert(Math.abs(Math.hypot(nx,nz,up)-1)<.009);
  if(n[i]!==127&&n[i]!==128||n[i+1]!==127&&n[i+1]!==128)slopes++;
  const right=(z*64+(x+1)%64)*4,down=(((z+1)%64)*64+x)*4;
  assert(Math.abs(v-a.color[right])<36);assert(Math.abs(v-a.color[down])<36);
  for(let k=0;k<3;k++){assert(Math.abs(n[i+k]-n[right+k])<25);assert(Math.abs(n[i+k]-n[down+k])<25);}
 }
 assert(lo>=155&&hi<=255&&hi-lo>=20);assert(slopes>128);
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),saved=JSON.stringify(plan),root=new T.Scene(),scene=new CaravanStageScene(root,plan);
  const map=[...scene.textures].filter(t=>t.name==='caravan-stone-grain'),normal=[...scene.textures].filter(t=>t.name==='caravan-stone-normal');
  assert.equal(map.length,1);assert.equal(normal.length,1);
  assert.deepEqual(map[0].image.data,a.color);assert.deepEqual(normal[0].image.data,a.normal);
  for(const t of [...map,...normal]){
   assert.equal(t.wrapS,T.RepeatWrapping);assert.equal(t.wrapT,T.RepeatWrapping);assert.equal(t.colorSpace,T.NoColorSpace);
   assert.equal(t.minFilter,T.LinearMipmapLinearFilter);assert.equal(t.magFilter,T.LinearFilter);assert.equal(t.generateMipmaps,true);
  }
  const supportNames=new Set(['solid-rocks','vessel-stone-footing','stand-stone-sill','ledger-stone-pad','shelter-post-footings','well-base','well-stone-rim']);
  let supports=0;
  scene.root.traverse(o=>{
   if(supportNames.has(o.name)){supports++;assert.equal(o.material.map,map[0]);assert.equal(o.material.normalMap,normal[0]);}
   else if(o.isMesh){assert.notEqual(o.material.map,map[0]);assert.notEqual(o.material.normalMap,normal[0]);}
  });
  assert(supports>=3);assert.equal(JSON.stringify(plan),saved);
  let freed=0;for(const t of [...map,...normal])t.addEventListener('dispose',()=>freed++);
  scene.dispose();scene.dispose();assert.equal(freed,2);assert.equal(scene.textures.size,0);assert.equal(root.children.length,0);
 }
});

test('static caravan contact AO is terrain-registered, bounded, independent and owned',()=>{
 const sample=(plan,x,z)=>{
  let tone=255;
  for(const {x:sx,z:sz,r,type} of plan.solids){
   const extent=r+(.32+.35*r),depth=type==='rock'?.36:type==='post'?.25:.42;
   const u=Math.max(0,Math.min(1,(Math.hypot(x-sx,z-sz)-r*.55)/(extent-r*.55)));
   tone=Math.min(tone,Math.round(255*(1-depth*(1-u*u*(3-2*u)))));
  }
  if(plan.landmark?.type==='temporary-shelter'){
   const edge=Math.min(1.9-Math.abs(x-plan.landmark.x),2.05-Math.abs(z-plan.landmark.z));
   const f=Math.max(0,Math.min(1,(edge+.45)/1.05));
   tone=Math.min(tone,Math.round(255*(1-.30*f*f*(3-2*f))));
  }
  return tone;
 };
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),saved=JSON.stringify(plan);
  const field=caravanGroundOcclusion(plan),again=caravanGroundOcclusion(plan);
  assert.equal(field.width,256);assert.equal(field.height,384);assert.equal(field.pixels.length,98304);
  assert.notEqual(field.pixels,again.pixels);assert.deepEqual(field.pixels,again.pixels);
  let changed=0;
  for(let i=0;i<field.pixels.length;i++){
   const value=field.pixels[i];assert(value>=148&&value<=255);
   if(value<255)changed++;
   if(value<255||i%67===0){
    const x=(i%256+.5)/8-16,z=(Math.floor(i/256)+.5)/8-24;
    assert.equal(value,sample(plan,x,z));
   }
  }
  assert(changed>0&&changed<field.pixels.length*.35);
  for(const solid of plan.solids){
   const ix=Math.floor((solid.x+16)*8),iz=Math.floor((solid.z+24)*8);
   assert(field.pixels[iz*256+ix]<255);
  }
  field.pixels[0]=0;assert.notEqual(again.pixels[0],0);
  const parent=new T.Group(),scene=new CaravanStageScene(parent,plan);
  const ground=scene.ground,ao=ground.material.aoMap,uv=ground.geometry.attributes.uv1,pos=ground.geometry.attributes.position;
  assert(scene.textures.has(ao));assert(ao.isDataTexture);assert.equal(ao.channel,1);
  assert.equal(ao.format,T.RedFormat);assert.equal(ao.colorSpace,T.NoColorSpace);
  assert.equal(ao.wrapS,T.ClampToEdgeWrapping);assert.equal(ao.wrapT,T.ClampToEdgeWrapping);
  assert.equal(ao.minFilter,T.LinearMipmapLinearFilter);assert.equal(ao.generateMipmaps,true);
  assert.equal(ground.material.aoMapIntensity,.85);assert.deepEqual(ao.image.data,again.pixels);
  assert.equal(uv.count,pos.count);assert.equal(ground.geometry.index.count,32*48*6);
  for(let i=0;i<pos.count;i++){
   assert(Math.abs(uv.getX(i)-(pos.getX(i)+16)/32)<1e-7);
   assert(Math.abs(uv.getY(i)-(pos.getZ(i)+24)/48)<1e-7);
   assert.equal(pos.getY(i),Math.fround(plan.height(pos.getX(i),pos.getZ(i))));
  }
  let freed=0;ao.addEventListener('dispose',()=>freed++);
  scene.dispose();scene.dispose();assert.equal(freed,1);assert.equal(scene.textures.size,0);
  assert.equal(parent.children.length,0);assert.equal(JSON.stringify(plan),saved);
 }
});

test('caravan stationary inspection preview uses exact pose and frozen receipt only; real checks stay independent',()=>{
 const freeze=water=>Object.freeze({water:Object.freeze(water),feed:2,cargo:4,load:water.reduce((a,b)=>a+b,0)+6,capacity:18});
 const supplies=freeze([2,0,1]),changed=freeze([1,0,1]);
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const original=createCaravanStagePlan(seed,stage);
  let checks=0;
  const plan=Object.freeze({...original,canStand(x,z){checks++;return original.canStand(x,z);}});
  const preview=createCaravanInspectionPreview(plan);
  const poses=[plan.spawn,caravanStageTarget(plan),...plan.solids.filter(s=>s.type==='vessel').map(s=>({x:s.x-1,z:s.z}))];
  for(const pose of poses){
   const expected=inspectCaravanStage(original,pose,supplies),start=checks;
   assert.deepEqual(preview(pose,supplies),expected);
   assert.equal(checks,start+1);
   for(let i=0;i<60;i++)assert.deepEqual(preview({...pose},supplies),expected);
   assert.equal(checks,start+1);
   const moved={x:pose.x+1e-8,z:pose.z};
   assert.deepEqual(preview(moved,supplies),inspectCaravanStage(original,moved,supplies));
   assert.equal(checks,start+2);
   assert.deepEqual(preview(moved,changed),inspectCaravanStage(original,moved,changed));
   assert.equal(checks,start+3);
   const mutable={water:[2,0,1]};
   assert.deepEqual(preview(moved,mutable),inspectCaravanStage(original,moved,mutable));
   mutable.water[0]=0;
   assert.deepEqual(preview(moved,mutable),inspectCaravanStage(original,moved,mutable));
   assert.equal(checks,start+5);
   // The exact authoritative check never depends on the cached presentation.
   assert.deepEqual(inspectCaravanStage(plan,moved,changed),inspectCaravanStage(original,moved,changed));
   assert.equal(checks,start+6);
  }
 }
});

test('caravan local map uses the actual terrain, trail, props and advisory target without modifying the stage',()=>{
 assert.deepEqual(caravanStageMapPoint({x:-16,z:-24}),{x:0,y:0});
 assert.deepEqual(caravanStageMapPoint({x:16,z:24}),{x:32,y:48});
 for(const p of [null,{x:17,z:0},{x:0,z:-25},{x:NaN,z:0},{x:0,z:Infinity}])assert.equal(caravanStageMapPoint(p),null);
 assert.equal(caravanStageMap(null),null);
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage),before=JSON.stringify(p),m=caravanStageMap(p);
  assert.equal(m.cells.length,96);assert.equal(m.trail.length,49);assert.equal(m.props.length,p.solids.length);
  assert.deepEqual(m.target,caravanStageMapPoint(caravanStageTarget(p)));
  for(const c of m.cells)assert.equal(c.h,p.height(c.x-14,c.y-22));
  for(let i=0;i<m.trail.length;i++)assert.deepEqual(m.trail[i],caravanStageMapPoint({x:p.trail(i-24),z:i-24}));
  for(let i=0;i<m.props.length;i++){const s=p.solids[i],prop=m.props[i];assert.deepEqual(prop.point,caravanStageMapPoint(s));assert.equal(prop.r,s.r);assert.equal(prop.type,s.type);}
  assert.equal(m.svg,caravanStageMap(p).svg);assert(!m.svg.includes('<script'));assert.equal(JSON.stringify(p),before);
 }
});

 test('caravan local map fits the usable viewport and follows actual walker heading',()=>{
  for(const [heading,expected] of [[0,180],[Math.PI/2,90],[Math.PI,0],[-Math.PI/2,270],[-Math.PI,0],[2*Math.PI,180]])assert.equal(caravanStageMapBearing(heading),expected);
  for(const heading of [undefined,null,NaN,Infinity])assert.equal(caravanStageMapBearing(heading),null);
  for(let w=100;w<=800;w+=10)for(let h=100;h<=900;h+=10){const size=caravanStageMapWidth(w,h);assert(size===0||(size>=96&&size<=144&&size<=w*.4&&56+10+42+(size-10)*1.5+120<=h));}
  assert.equal(caravanStageMapWidth(320,340),0);assert.equal(caravanStageMapWidth(320,360),98);assert.equal(caravanStageMapWidth(320,740),128);assert.equal(caravanStageMapWidth(NaN,740),0);
 });

 test('caravan contour overlay follows the indexed terrain rather than a schematic slope',()=>{
  const levels=[.25,.5,.75,1.25];
  let seen=0;
  for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
   const p=createCaravanStagePlan(seed,stage),snapshot=JSON.stringify(p),m=caravanStageMap(p);
   assert.deepEqual(m.contours.map(c=>c.level),levels);
   assert.equal((m.svg.match(/data-contour=/g)||[]).length,m.contours.filter(c=>c.segments.length).length);
   for(const {level,segments} of m.contours){
    assert(segments.length<=32*48*2);
    for(const [a,b] of segments){
     assert(Math.hypot(a.x-b.x,a.y-b.y)>1e-9);
     for(const u of [0,.25,.5,.75,1]){
      const x=a.x+(b.x-a.x)*u,y=a.y+(b.y-a.y)*u;
      assert(x>=0&&x<=32&&y>=0&&y<=48);
      assert(Math.abs(p.height(x-16,y-24)-level)<1e-7);
     }
     seen++;
    }
   }
   assert.deepEqual(m.contours,caravanStageMap(p).contours);
   assert.equal(JSON.stringify(p),snapshot);
  }
  assert(seen>500);
  const p=createCaravanStagePlan(42,0),broken={...p,height:(x,z)=>x===-16&&z===-24?NaN:p.height(x,z)};
  assert.equal(caravanStageMap(broken),null);
 });

test('local map distinguishes a walkable shelter roof from the four solid posts',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:64},(_,i)=>Math.imul(i,2654435761)>>>0)]){
  for(let stage=0;stage<9;stage++){
   const p=createCaravanStagePlan(seed,stage),before=JSON.stringify(p),m=caravanStageMap(p);
   assert(m);
   if(stage!==5){
    assert.equal(m.shelter,null);assert(!m.svg.includes('data-shelter='));
   }else{
    const l=p.landmark,c=caravanStageMapPoint(l),roof=m.shelter;
    assert.deepEqual(roof,{x:c.x-1.9,y:c.y-2.05,width:3.8,depth:4.1});
    assert(p.canStand(l.x,l.z));assert(p.canTraverse(l.x,l.z,l.x,l.z+.5));
    assert.equal(p.solids.filter(s=>s.type==='post').length,4);
    for(const post of m.props.filter(s=>s.type==='post')){
     assert(post.point.x>roof.x&&post.point.x<roof.x+roof.width);
     assert(post.point.y>roof.y&&post.point.y<roof.y+roof.depth);
     assert(!p.canStand(post.point.x-16,post.point.y-24));
    }
    assert(m.svg.includes('data-shelter="walkable-underneath"'));
    assert(m.svg.indexOf('data-shelter=')<m.svg.indexOf('<circle cx='));
    assert.deepEqual(caravanStageMap(p).shelter,roof);
   }
   assert.equal(JSON.stringify(p),before);
  }
 }
 const p=createCaravanStagePlan(42,5);
 assert.equal(caravanStageMap({...p,landmark:{...p.landmark,x:15}}),null);
});

test('caravan height reuse preserves exact swept motion and cuts repeated ground samples',()=>{
 // Retained pre-optimization oracle: same collision, slope and axis order.
 function reference(plan,pos,axisX,axisZ,seconds){
 if(!plan||!pos||!plan.canStand(pos.x,pos.z)||!Number.isFinite(axisX)||!Number.isFinite(axisZ)||
  !Number.isFinite(seconds)||seconds<0)return null;
 let {x,z}=pos;const len=Math.hypot(axisX,axisZ);if(!Number.isFinite(len))return null;
 const scale=4*Math.min(seconds,.1)/Math.max(1,len),dx=axisX*scale,dz=axisZ*scale;
 const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1)),sx=dx/n,sz=dz/n;
 const legal=(a,b)=>plan.canTraverse(x,z,a,b)&&Math.abs(plan.height(a,b)-plan.height(x,z))<=.7*Math.hypot(a-x,b-z)+1e-6;
 for(let i=0;i<n;i++){
  if(legal(x+sx,z+sz)){x+=sx;z+=sz;}
  else if(Math.abs(sx)>=Math.abs(sz)){if(legal(x+sx,z))x+=sx;if(legal(x,z+sz))z+=sz;}
  else{if(legal(x,z+sz))z+=sz;if(legal(x+sx,z))x+=sx;}
 }
 return Object.freeze({x,z,y:plan.height(x,z)});
}
 let oldHeight=0,newHeight=0,oldSweep=0,newSweep=0;
 for(const seed of [0,1,42,119,0x7fffffff,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage);
  const instrument=optimized=>({...plan,
   height:(x,z)=>{if(optimized)newHeight++;else oldHeight++;return plan.height(x,z);},
   canTraverse:(...args)=>{if(optimized)newSweep++;else oldSweep++;return plan.canTraverse(...args);}
  });
  const before=instrument(false),after=instrument(true);
  const compare=(pos,args)=>{
   const expected=reference(before,pos,...args),actual=stepCaravanStage(after,pos,...args);
   assert.deepEqual(actual,expected);
   if(actual){assert(Object.isFrozen(actual));assert(plan.canStand(actual.x,actual.z));assert.equal(actual.y,plan.height(actual.x,actual.z));}
   return expected;
  };
  let pos={...plan.spawn};
  for(let i=0;i<400;i++){
   const args=i%9===0?[0,0,.1]:[Math.sin(i*.037),Math.cos(i*.053),[0,1/120,1/60,.025,.05,.1,1][i%7]];
   pos=compare(pos,args);
  }
  for(const solid of plan.solids){
   const x=solid.x-solid.r-.39,z=solid.z;if(!plan.canStand(x,z))continue;
   let q={x,z};
   for(let j=0;j<12;j++)q=compare(q,[1,j%2?.8:0,.1]);
  }
  for(const args of [[0,0,0],[NaN,0,.1],[0,1,-1],[Infinity,0,.1],[1e308,1e308,.1],[Number.MAX_VALUE,Number.MAX_VALUE,.1]])compare(pos,args);
 }
 assert.equal(newSweep,oldSweep,'retain all swept footprint checks');
 assert(newHeight<oldHeight*.65,'avoid duplicate ground queries in both moving and stationary steps');
});

test('shelter ambient occlusion follows the actual canopy footprint without altering other stages or post contacts',()=>{
 for(const seed of [0,1,42,123456,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),saved=JSON.stringify(plan);
  const base=caravanGroundOcclusion({...plan,landmark:null}),field=caravanGroundOcclusion(plan);
  if(stage!==5){assert.deepEqual(field.pixels,base.pixels);continue;}
  const l=plan.landmark;let changed=0,fullShade=0,softShade=0;
  for(let i=0;i<field.pixels.length;i++){
   const x=(i%field.width+.5)/8-16,z=(Math.floor(i/field.width)+.5)/8-24;
   const edge=Math.min(1.9-Math.abs(x-l.x),2.05-Math.abs(z-l.z));
   const f=Math.max(0,Math.min(1,(edge+.45)/1.05));
   const expected=Math.min(base.pixels[i],Math.round(255*(1-.30*f*f*(3-2*f))));
   assert.equal(field.pixels[i],expected);
   if(field.pixels[i]<base.pixels[i])changed++;
   if(edge>=.6){assert(field.pixels[i]<=179);fullShade++;}
   if(edge<0&&edge>-.45&&field.pixels[i]<base.pixels[i])softShade++;
   if(edge<=-.45)assert.equal(field.pixels[i],base.pixels[i]);
  }
  assert(changed>500);assert(fullShade>200);assert(softShade>50);
  assert(plan.canStand(l.x,l.z));
  assert.equal(JSON.stringify(plan),saved);
 }
});


// Independent vertex oracle retains the original phase, field and indexed
// interpolation arithmetic; no production row constants are reused.
test('caravan terrain row reuse preserves exact vertices and triangle heights',()=>{
 for(const seed of [0,1,42,65535,0xffffffff,...Array.from({length:12},(_,i)=>Math.imul(i+1,2654435761)>>>0)])for(let stage=0;stage<9;stage++){
  const phase=(((Math.imul((seed^Math.imul(stage+1,0x9e3779b9))>>>0,1664525)+1013904223)>>>0)/4294967296)*Math.PI*2;
  const relief=stage===4?2.1:stage===2?1.5:.85;
  const field=(x,z)=>{
   const trail=1.7*Math.sin(z*.075+phase)+.65*Math.sin(z*.19+phase*.5);
   const d=Math.max(0,Math.min(1,(Math.abs(x-trail)-2.5)/7));
   return Math.fround(.18*Math.sin(z*.13+phase)+d*d*relief*(.48+.28*Math.sin(x*.31+z*.12+phase)+.20*Math.cos(z*.37-x*.16+phase)));
  };
  const plan=createCaravanStagePlan(seed,stage);
  for(let z=-24;z<=24;z+=.5)for(let x=-16;x<=16;x+=.5){
   const ix=Math.min(15,Math.floor(x)),iz=Math.min(23,Math.floor(z)),u=x-ix,v=z-iz;
   const a=field(ix,iz),b=field(ix+1,iz),c=field(ix,iz+1),d=field(ix+1,iz+1);
   const expected=u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
   assert.equal(plan.height(x,z),expected);
  }
 }
});
test('caravan ground row cache never exposes a shared texture buffer',()=>{
 for(const stage of [0,4,8]){
  const expected=referenceCaravanGroundDetail(42,stage).rgba;
  const first=caravanGroundDetail(42,stage);
  assert.deepEqual(first.rgba,expected);
  first.rgba.fill(0);
  const second=caravanGroundDetail(42,stage);
  assert.notEqual(first.rgba.buffer,second.rgba.buffer);
  assert.deepEqual(second.rgba,expected);
 }
});


test('map pin uses actual viewport and legal stage coordinates without snapping or progress',()=>{
 const rect={left:31.25,top:19.5,width:128.5,height:192.75};
 for(const seed of [0,1,42,65535,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan);
  const select=(x,z)=>caravanStageMapWaypoint(plan,rect,rect.left+(x+16)*rect.width/32,rect.top+(z+24)*rect.height/48);
  for(const p of [plan.spawn,plan.focus]){
   const target=select(p.x,p.z);assert(target);assert(Object.isFrozen(target));
   assert(Math.abs(target.x-p.x)<1e-10&&Math.abs(target.z-p.z)<1e-10);
   assert.equal(target.y,plan.height(target.x,target.z));assert.equal(target.label,'Map pin');
  }
  for(const solid of plan.solids)assert.equal(select(solid.x,solid.z),null);
  for(const [x,z] of [[-16,0],[16,0],[0,-24],[0,24],[-17,0],[0,25]])assert.equal(select(x,z),null);
  assert.equal(caravanStageMapWaypoint(plan,{...rect,width:0},rect.left,rect.top),null);
  assert.equal(caravanStageMapWaypoint(plan,rect,NaN,rect.top),null);
  assert.equal(JSON.stringify(plan),before);
 }
});

test('keyboard map selection uses exact legal world coordinates without moving the actor',()=>{
 for(const seed of [0,1,42,65535,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan);
  for(const anchor of [plan.spawn,plan.focus,...plan.solids]){
   for(const [key,dx,dz] of [['ArrowUp',0,-1],['ArrowDown',0,1],['ArrowLeft',-1,0],['ArrowRight',1,0]]){
    const x=anchor.x+dx,z=anchor.z+dz,actual=caravanStageMapNudge(plan,anchor,key);
    if(plan.canStand(x,z)){
     assert.deepEqual(actual,{x,z,y:plan.height(x,z),label:'Map pin'});
     assert(Object.isFrozen(actual));
    }else assert.equal(actual,null);
   }
  }
  assert.equal(caravanStageMapNudge(plan,{x:15.5,z:0},'ArrowRight'),null);
  assert.equal(caravanStageMapNudge(plan,{x:NaN,z:0},'ArrowUp'),null);
  assert.equal(caravanStageMapNudge(plan,plan.spawn,'Enter'),null);
  assert.equal(JSON.stringify(plan),before);
 }
});

test('caravan contours preserve ordered half-open crossings at exact vertices and level edges',()=>{
 const levels=[.25,.5,.75,1.25];
 const oracle=plan=>{
  const out=levels.map(level=>({level,segments:[]}));
  const grid=Array.from({length:33*49},(_,i)=>{
   const x=i%33,z=Math.floor(i/33);return {x,z,h:plan.height(x-16,z-24)};
  });
  for(let z=0;z<48;z++)for(let x=0;x<32;x++){
   const i=z*33+x,a=grid[i],b=grid[i+1],c=grid[i+33],d=grid[i+34];
   for(const triangle of [[a,b,c],[b,d,c]])for(const {level,segments} of out){
    const points=[];
    for(let edge=0;edge<3;edge++){
     const p=triangle[edge],q=triangle[(edge+1)%3];
     if((p.h<level)===(q.h<level))continue;
     const t=(level-p.h)/(q.h-p.h);
     points.push({x:p.x+(q.x-p.x)*t,y:p.z+(q.z-p.z)*t});
    }
    if(points.length===2&&Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)>1e-9)segments.push(points);
   }
  }
  return out;
 };
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const p=createCaravanStagePlan(seed,stage);
  assert.deepEqual(caravanStageMap(p).contours,oracle(p));
 }
 const base=createCaravanStagePlan(42,0),samples=[-.5,0,.25,.5,.75,1.25,2];
 for(const a of samples)for(const b of samples)for(const c of samples){
  const p={...base,height:(x,z)=>x===-16&&z===-24?a:x===-15&&z===-24?b:x===-16&&z===-23?c:0};
  assert.deepEqual(caravanStageMap(p).contours,oracle(p));
 }
});

test('optional caravan world pin shares owned geometry and never moves or replaces the goal',()=>{
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const plan=createCaravanStagePlan(seed,stage),before=JSON.stringify(plan),world=new T.Scene(),scene=new CaravanStageScene(world,plan);
  const goal=scene.marker,pin=scene.root.getObjectByName('advisory-caravan-map-pin'),goalBefore=goal.position.clone();
  assert(pin);assert.equal(pin.visible,false);assert.equal(pin.geometry,goal.geometry);assert.notEqual(pin.material,goal.material);
  const target={...plan.spawn,y:999};assert(scene.setWaypoint(target));assert(pin.visible);
  const pos=pin.getWorldPosition(new T.Vector3());assert(Math.abs(pos.x-target.x)<1e-8);assert(Math.abs(pos.z-target.z)<1e-8);assert(Math.abs(pos.y-plan.height(target.x,target.z)-2.25)<1e-8);
  assert.equal(scene.setWaypoint(plan.solids[0]),false);assert(pin.visible);
  assert(pin.getWorldPosition(new T.Vector3()).distanceTo(pos)<1e-8);
  assert.equal(scene.setWaypoint({x:NaN,z:0}),false);
  assert(goal.position.equals(goalBefore));assert(goal.visible);
  assert(scene.setWaypoint(scene.target));assert(pin.getWorldPosition(new T.Vector3()).distanceTo(goal.getWorldPosition(new T.Vector3()))>.54);
  assert(scene.setWaypoint(null));assert.equal(pin.visible,false);assert(goal.visible);
  assert.equal(JSON.stringify(plan),before);
  let gd=0,md=0;pin.geometry.addEventListener('dispose',()=>gd++);pin.material.addEventListener('dispose',()=>md++);
  scene.dispose();scene.dispose();assert.equal(gd,1);assert.equal(md,1);
  assert.equal(scene.setWaypoint(target),false);assert.equal(world.children.length,0);
 }
});


test('far caravan inspection skips terrain probes without changing independent near checks',()=>{
 const supplies={water:[2,0,1],feed:2,cargo:4,load:9,capacity:18};
 let observedNear=0;
 for(const seed of [0,42,0xffffffff])for(let stage=0;stage<9;stage++){
  const original=createCaravanStagePlan(seed,stage);
  let probes=0,checks=0;
  const plan={...original,height(x,z){probes++;return original.height(x,z);},canStand(x,z){checks++;return original.canStand(x,z);}};
  assert.equal(inspectCaravanStage(plan,plan.spawn,supplies),null);
  assert.equal(probes,0,'a distant spawn does not sample a sightline');
  assert.equal(checks,1,'the actual legal-standing check is retained');
  const target=caravanStageTarget(original);
  const expected=inspectCaravanStage(original,target,supplies);
  assert.deepEqual(inspectCaravanStage(plan,target,supplies),expected);
  if(expected){assert.ok(probes>0,'near inspection still samples terrain');observedNear++;}
  const props=[...original.solids.filter(s=>['vessel','harness','ledger','well'].includes(s.type))];
  if(original.landmark?.type==='temporary-shelter')props.push({...original.landmark,r:0});
  for(const solid of props){
   for(const delta of [-1e-9,0,1e-9])for(let k=0;k<16;k++){
    const angle=k*Math.PI/8,d=solid.r+1.25+delta;
    const pose={x:solid.x+d*Math.cos(angle),z:solid.z+d*Math.sin(angle)};
    assert.deepEqual(inspectCaravanStage(plan,pose,supplies),inspectCaravanStage(original,pose,supplies));
   }
  }
 }
 assert.ok(observedNear>0,'near checks were exercised');
});
