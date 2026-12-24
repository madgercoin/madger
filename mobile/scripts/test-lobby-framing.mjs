import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';
import {legacyCharacters} from '../public/blackroot/characters.mjs';
const prior=globalThis.window;
globalThis.window={};
const {frameExpeditionLobby}=await import('../public/blackroot/renderer.mjs');
if(prior===undefined)delete globalThis.window;else globalThis.window=prior;
test('ready portrait keeps the visible rig above the menu and restores the full road projection',t=>{
 const bridge=legacyCharacters({}),hero=new MadgerHero(new T.Scene(),(s,d)=>bridge.pathOffset(s.route,d),null,(s,d)=>bridge.pathHeight(s.route,d));
 t.after(()=>hero.dispose());
 for(const [w,h] of [[320,640],[360,720],[390,844],[430,920],[412,915],[768,1024]]){
  const camera=new T.PerspectiveCamera(T.MathUtils.radToDeg(2*Math.atan(Math.max(Math.tan(33*Math.PI/180),Math.tan(17*Math.PI/180)/(w/h)))),w/h,.1,176);
  camera.position.set(3.8,3.3,8.6);camera.lookAt(0,1.35,-.6);camera.updateMatrixWorld(true);
  const original=camera.projectionMatrix.clone();
  frameExpeditionLobby(camera,true,w,h,h);
  const bounds=new T.Box3(),v=new T.Vector3();
  for(const time of [0,2,7]){
   hero.update({id:'lobby',mode:'ready',board:'overgrown',route:'main',distance:0},time);
   hero.root.updateMatrixWorld(true);
   hero.root.traverseVisible(mesh=>{
    if(!mesh.isMesh)return;
    const p=mesh.geometry.attributes.position;
    for(let i=0;i<p.count;i++)bounds.expandByPoint(v.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld).project(camera));
   });
  }
  const head=(1-bounds.max.y)*h/2,feet=(1-bounds.min.y)*h/2;
  t.diagnostic(JSON.stringify({w,h,head,feet,center:(2+bounds.max.x+bounds.min.x)*.25}));
  assert(head>64&&feet<Math.max(h*.30+32,h-408),'clear the HUD and the portrait lobby at '+w);
  assert(bounds.min.x>-1&&bounds.max.x<1);
  const expected=camera.projectionMatrix.clone();
  frameExpeditionLobby(camera,true,2*w,2*h,h);
  assert(camera.projectionMatrix.equals(expected));
  frameExpeditionLobby(camera,false,2*w,2*h,h);
  assert(camera.projectionMatrix.equals(original));
 }
});
