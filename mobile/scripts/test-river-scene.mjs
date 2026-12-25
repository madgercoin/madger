import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {RiverScene,riverReedGeometry,riverCanopyGeometry} from '../public/blackroot/river-scene.mjs';
import {riverStickInput,riverHelmReadout,riverBerthHint,riverNavigationHint,RIVER_BERTH_CREEP} from '../public/blackroot/river-voyage.mjs';
import {createSettlementFrameLoop,hubRenderDensity} from '../public/blackroot/hub-layout.mjs';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-river-scene-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const out=join(dir,'river.cjs');writeFileSync(out,ts.transpileModule(readFileSync(new URL('../src/game/expedition/river.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const P=require(out),W=P.WAY03_RIVER;
test('physical channel vertices and marked berth use the exact physics geometry',()=>{
 const scene=new RiverScene(new T.Scene(),P,1),p=scene.channel.geometry.attributes.position,n=scene.channel.geometry.attributes.normal;
 for(let d=0;d<=W.length;d++){const c=P.riverChannel(d);assert(Math.abs(p.getX(2*d)-(c.centre-c.halfWidth))<1e-6);assert(Math.abs(p.getX(2*d+1)-(c.centre+c.halfWidth))<1e-6);assert.equal(p.getZ(2*d),-d);assert(n.getY(2*d)>.99);}
 assert.equal(scene.berth.position.x,W.berthX);assert.equal(scene.berth.position.z,-(W.berthStart+W.berthEnd)/2);
 scene.dispose();
});
test('vessel, camera and obstacles follow continuous state; recovery is exact and presentation cannot mutate it',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29),course=P.riverObstacles(29);
 for(let i=0;i<1200;i++){P.stepRiver(s,{steer:Math.sin(i/300)*.07,throttle:.7},course);if(i%100!==0)continue;const before=JSON.stringify(s);scene.update(s,.48);assert.equal(JSON.stringify(s),before);assert.equal(scene.vessel.position.x,s.x);assert.equal(scene.vessel.position.z,-s.distance);assert.equal(scene.vessel.rotation.y,-s.heading);
 for(const item of course){const p=P.riverObstaclePose(item,s.tick),m=scene.hazards.get(item.id);assert.equal(m.position.x,p.x);assert.equal(m.position.z,-p.d);assert.equal(m.visible,!s.used.includes(item.id));}
 const recovered=P.restoreRiver(s);assert(recovered);const camera=scene.camera.position.toArray(),rotation=scene.camera.quaternion.toArray();scene.update(recovered,.48);assert.deepEqual(scene.camera.position.toArray(),camera);assert.deepEqual(scene.camera.quaternion.toArray(),rotation);}
 assert.throws(()=>scene.update(P.freshRiver(30)),/identity/);scene.dispose();
});
test('scene reuses resources and original hero; all owned resources are disposed exactly once',()=>{
 const parent=new T.Scene(),scene=new RiverScene(parent,P,9),s=P.freshRiver(9);
 assert.equal(scene.hero.lastPose.faceTechnique,'modeled-3d');assert.equal(scene.hero.lastPose.clawsPerPaw,5);
 const counts=new Map(),resources=[...scene.geometries,...scene.materials];for(const r of resources){counts.set(r,0);r.addEventListener('dispose',()=>counts.set(r,counts.get(r)+1));}
 const initial=scene.root.children.length;for(let i=0;i<100;i++)scene.update(s);assert.equal(scene.root.children.length,initial);assert.equal(scene.geometries.size+scene.materials.size,resources.length);scene.dispose();scene.dispose();assert.equal(parent.children.length,0);assert([...counts.values()].every(x=>x===1));
});

test('bank instances are deterministic, bounded and stay outside the channel and berth',()=>{
 const a=new RiverScene(new T.Scene(),P,42),b=new RiverScene(new T.Scene(),P,42),c=new RiverScene(new T.Scene(),P,43);
 assert(a.bankBatches.length>30&&a.bankBatches.length<=45);
 let different=false,total=0;const m=new T.Matrix4(),position=new T.Vector3(),scale=new T.Vector3(),rotation=new T.Quaternion();
 for(const [i,batch] of a.bankBatches.entries()){
  assert(batch.isInstancedMesh&&batch.boundingSphere.radius<32);
  assert.deepEqual(batch.instanceMatrix.array,b.bankBatches[i].instanceMatrix.array);
  if(batch.instanceMatrix.array.some((v,j)=>v!==c.bankBatches[i].instanceMatrix.array[j]))different=true;
  for(let j=0;j<batch.count;j++){
   batch.getMatrixAt(j,m);m.decompose(position,rotation,scale);const d=-position.z,channel=P.riverChannel(d);
   assert(d<W.berthStart-6);
   assert(Math.abs(position.x-channel.centre)>channel.halfWidth+1.5);
   total++;
  }
 }
 assert(different&&total<2400&&total>1000);
 const disposed=new Map(a.bankBatches.map(x=>[x,0]));for(const x of disposed.keys())x.addEventListener('dispose',()=>disposed.set(x,disposed.get(x)+1));
 a.dispose();a.dispose();assert([...disposed.values()].every(x=>x===1));b.dispose();c.dispose();
});
test('water shader uses physical bank coordinates and the exact simulation clock',()=>{
 const scene=new RiverScene(new T.Scene(),P,9),uv=scene.channel.geometry.attributes.uv,s=P.freshRiver(9);
 for(let d=0;d<=W.length;d++){assert.equal(uv.getX(2*d),0);assert.equal(uv.getX(2*d+1),1);}
 const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};scene.channel.material.onBeforeCompile(shader);
 assert.match(shader.vertexShader,/vRiverAcross=uv.x/);assert.match(shader.fragmentShader,/edgeDist/);
 for(let i=0;i<120;i++)P.stepRiver(s,{steer:0,throttle:1},P.riverObstacles(9));scene.update(s);
 assert.equal(shader.uniforms.uRiverTime.value,s.tick*W.step);scene.dispose();
});

test('spawn water continues behind the boat without extending the physical course',()=>{
 const scene=new RiverScene(new T.Scene(),P,4),p=scene.spawnWater.geometry.attributes.position,main=scene.channel.geometry.attributes.position;
 assert.equal(p.getZ(0),18);assert.equal(p.getZ(p.count-2),main.getZ(0));assert.equal(p.getX(p.count-2),main.getX(0));assert.equal(p.getX(p.count-1),main.getX(1));
 assert.equal(P.freshRiver(4).distance,0);assert.equal(main.count,2*(W.length+1));scene.dispose();
});

test('proportional helm has independent bounded axes, a neutral dead zone and invalid-input recovery',()=>{
 const rect={left:10,top:20,width:200,height:100};
 assert.deepEqual(riverStickInput(110,70,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(115,72,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(300,-100,rect),{steer:1,throttle:1});
 assert.deepEqual(riverStickInput(-100,300,rect),{steer:-1,throttle:-1});
 const partial=riverStickInput(135,45,rect);
 assert(partial.steer>0&&partial.steer<.25&&partial.throttle>.4&&partial.throttle<.5);
 assert.deepEqual(riverStickInput(NaN,45,rect),{steer:0,throttle:0});
 assert.deepEqual(riverStickInput(135,45,{...rect,width:0}),{steer:0,throttle:0});
});
test('helm readout follows exact current, centre and berth without changing simulation state',()=>{
 const s=P.freshRiver(29);s.distance=160;s.x=P.riverChannel(160).centre+.25;s.vx=-.2;
 const prior=JSON.stringify(s),h=riverHelmReadout(P,s);
 assert(!h.approaching);assert(Math.abs(h.offset-.25)<1e-9);assert.equal(h.current,P.riverChannel(160).current);assert.equal(h.drift,-.2);assert.equal(JSON.stringify(s),prior);
 s.distance=711;s.x=W.berthX-.2;const b=riverHelmReadout(P,s);assert(b.approaching);assert(Math.abs(b.offset+.2)<1e-9);assert.equal(b.remaining,0);
});


test('berth guidance explains exact physical gates, earned dwell and an overshot berth without mutating the voyage',()=>{
 const s={...P.freshRiver(29),distance:715,x:W.berthX};
 const cases=[
  [{distance:0},'approach',/Avoid driftwood/],
  [{distance:W.berthStart-1},'approach',/Gold berth ahead/],
  [{distance:W.berthEnd+.01},'overshot',/Berth missed/],
  [{speed:.65001},'speed',/brake to 0.65/],
  [{x:W.berthX-.55001},'lateral',/steer starboard/],
  [{x:W.berthX+.55001},'lateral',/steer port/],
  [{vx:-.35001},'drift',/settle sideways drift/],
  [{heading:.18001},'heading',/release rudder/],
  [{speed:.65,vx:.35,heading:.18},'ready',/0.0 \/ 2.0 s/],
  [{berthTicks:100},'ready',/0.8 \/ 2.0 s/],
  [{berthTicks:239},'ready',/1.9 \/ 2.0 s/],
 ];
 for(const [patch,readiness,message] of cases){
  const state={...s,...patch},before=JSON.stringify(state);
  assert.equal(P.riverBerthReadiness(state),readiness);
  assert.match(riverBerthHint(P,state),message);assert.equal(JSON.stringify(state),before);
 }
 // These comparisons retain the predecessor's exact boundary semantics.
 for(const distance of [NaN,709.999,710,715,718,718.001])for(const dx of [-.551,-.55,0,.55,.551])for(const speed of [0,.65,.651])for(const vx of [-.351,-.35,0,.35,.351])for(const heading of [-.181,-.18,0,.18,.181]){
  const state={...s,distance,x:W.berthX+dx,speed,vx,heading};
  const prior=distance>=W.berthStart&&distance<=W.berthEnd&&Math.abs(state.x-W.berthX)<=.55&&Math.abs(vx)<=.35&&speed<=.65&&Math.abs(heading)<=.18;
  assert.equal(P.riverBerthReadiness(state)==='ready',prior);
 }
 const live={...s};
 for(let tick=0;tick<W.dwellTicks-1;tick++)P.stepRiver(live,{steer:0,throttle:0},[]);
 assert.equal(live.berthTicks,W.dwellTicks-1);assert.equal(live.mode,'running');assert.match(riverBerthHint(P,live),/1.9 \/ 2.0 s/);
 P.stepRiver(live,{steer:.2,throttle:0},[]);assert.equal(live.berthTicks,0);
 assert.match(riverBerthHint(P,live),/0.0 \/ 2.0 s/);
 for(let tick=0;tick<W.dwellTicks;tick++)P.stepRiver(live,{steer:0,throttle:0},[]);
 assert.equal(live.mode,'docked');assert.equal(live.berthTicks,W.dwellTicks);
});

test('reduced effects freezes cosmetic water and bobbing while preserving actual navigation and hazards',()=>{
 const seed=29,normal=new RiverScene(new T.Scene(),P,seed),calm=new RiverScene(new T.Scene(),P,seed,{calm:true});
 const s=P.freshRiver(seed),course=P.riverObstacles(seed),firstHazard=calm.hazards.get(course[0].id).position.toArray();
 let sawNormalMotion=false,sawHazardMotion=false;
 try{
  for(let i=1;i<=720;i++){
   P.stepRiver(s,{steer:.02,throttle:.7},course);
   if(i%120)continue;
   const saved=JSON.stringify(s);normal.update(s,.48);calm.update(s,.48);
   assert.equal(JSON.stringify(s),saved,'presentation must not rewrite the shared physics checkpoint');
   assert.equal(calm.waterTime.value,0,'reduced effects must freeze the cosmetic water shader');
   assert.equal(calm.vessel.position.y,0,'reduced effects must suppress vertical boat bobbing');
   assert.equal(normal.waterTime.value,s.tick*W.step);
   sawNormalMotion ||= Math.abs(normal.vessel.position.y)>.001;
   assert.equal(calm.vessel.position.x,normal.vessel.position.x);
   assert.equal(calm.vessel.position.z,normal.vessel.position.z);
   assert.deepEqual(calm.vessel.rotation.toArray(),normal.vessel.rotation.toArray());
   assert.deepEqual(calm.camera.position.toArray(),normal.camera.position.toArray());
   assert.deepEqual(calm.camera.quaternion.toArray(),normal.camera.quaternion.toArray());
   for(const item of course){
    const a=calm.hazards.get(item.id),b=normal.hazards.get(item.id),pose=P.riverObstaclePose(item,s.tick);
    assert.deepEqual(a.position.toArray(),b.position.toArray());assert.equal(a.visible,b.visible);
    assert.equal(a.position.x,pose.x);assert.equal(a.position.z,-pose.d);
   }
   sawHazardMotion ||= calm.hazards.get(course[0].id).position.toArray().some((v,j)=>v!==firstHazard[j]);
  }
  assert(sawNormalMotion,'normal effects retain the existing boat animation');
  assert(sawHazardMotion,'hazards retain real tick-dependent movement in reduced effects');
  assert(s.distance>0,'the same physical voyage still advances');
 }finally{normal.dispose();calm.dispose();}
});


// Controlled mount fixture: the real module owns the frame callback, listeners,
// save request and cleanup. Only DOM/WebGL/clock dependencies are substituted.
// This is not a real GPU or a gameplay acceptance test.
function exerciseRiverFrameFailure(source,stage,assert){
 let mutations=0,receipts=0,captureFault=false,saveBlocked=false,cleanupFault=null,inputFault=null,reenter=null;
 const failInput=name=>{if(inputFault===name){inputFault=null;throw Error('input '+name);}};const elements=[];
 class Element {
  constructor(){this.style={};this.attributes=new Map();this.dataset=new Proxy({},{set:(obj,key,value)=>{if(key==='riverDraw')receipts++;else {failInput('dataset');mutations++;}obj[key]=value;return true;}});this.listeners=new Map();this.clientWidth=480;this.clientHeight=960;this._text='';this._disabled=false;elements.push(this);}
  get textContent(){return this._text;}set textContent(value){mutations++;this._text=value;}
  get disabled(){return this._disabled;}set disabled(value){mutations++;this._disabled=value;}
  append(...nodes){for(const node of nodes)node.parent=this;}
  remove(){this.removed=true;if(cleanupFault==='root')throw Error('cleanup root');}
  setAttribute(name,value){failInput('attribute');mutations++;this.attributes.set(name,value);}
  getAttribute(name){return this.attributes.get(name)??null;}
  addEventListener(name,fn){this.listeners.set(name,fn);}
  removeEventListener(name){this.listeners.delete(name);if(cleanupFault==='listener'&&name==='pointerdown')throw Error('cleanup listener');}
  setPointerCapture(id){if(captureFault==='silent')return;if(captureFault)throw Error('pointer no longer active');this.captured=id;}
  hasPointerCapture(id){return this.captured===id;}
  releasePointerCapture(id){if(this.captured===id)this.captured=undefined;}
  getBoundingClientRect(){failInput('bounds');return {left:0,top:0,width:200,height:100};}
 }
 const host=new Element(),win=new Element(),doc=new Element();doc.createElement=()=>new Element();doc.hidden=stage==='initial-inactive';
 let viewportReads=0;const aspects=[];
 if(stage==='viewport-authority')for(const name of ['clientWidth','clientHeight']){
  let value=host[name];Object.defineProperty(host,name,{get(){viewportReads++;return value;},set(next){value=next;}});
 }
 const frames=new Map(),saves=[],errors=[],logs=[],sizes=[];let sequence=0,phase='setup',renderer,resizeCallback,resizeDisconnected=0,pressure=null,sceneDisposed=0,rendererDisposed=0,contextLost=0,advances=0,draws=0;
 const request=fn=>{frames.set(++sequence,fn);return sequence;},cancel=id=>{frames.delete(id);if(cleanupFault==='raf')throw Error('cleanup raf');};
 const state={seed:29,revision:1,mode:'paused',tick:0,distance:0,x:0,vx:0,speed:0,heading:0,hull:3,berthTicks:0,cargo:0,used:[],contactCooldown:0};
 const session={get mode(){return state.mode;},pauseReason:'ready',snapshot:()=>({...state}),pause(reason){if(state.mode==='running'){state.mode='paused';this.pauseReason=reason;}},resume(){state.mode='running';return true;},setActive(value){if(!value)this.pause('background');},advance(){advances++;if(state.mode==='running'){state.tick++;state.distance++;}if(stage==='advance'&&phase==='frame')throw Error('advance fault');}};
 class Renderer {
  constructor(){renderer=this;this.domElement=new Element();this.info={render:{calls:1,triangles:10}};}
  setDrawingBufferSize(...args){sizes.push(args);if(phase==='resize-fault')throw Error('buffer allocation fault');}
  render(){draws++;if(phase==='frame'&&(stage==='render'||stage==='reporter'||stage==='logger'))throw Error('render fault');}
  dispose(){rendererDisposed++;if(cleanupFault==='renderer')throw Error('cleanup renderer');}
  forceContextLoss(){contextLost++;if(cleanupFault==='context')throw Error('cleanup context');}
 }
 class Scene {add(){}}
 class Light {constructor(){this.position={set(){}};}}
 class River {constructor(){this.camera={};this.course=stage==='navigation-guidance'?P.riverObstacles(29):[];}update(s,aspect){if(stage==='viewport-authority')aspects.push(aspect);if(phase==='frame'&&stage==='scene')throw Error('scene fault');}dispose(){sceneDisposed++;if(cleanupFault==='scene')throw Error('cleanup scene');}}
 class Observer {constructor(callback){resizeCallback=callback;}observe(){} disconnect(){resizeDisconnected++;if(cleanupFault==='resize')throw Error('cleanup resize');}}
 const T={WebGLRenderer:Renderer,Scene,Color:class{},FogExp2:class{},HemisphereLight:Light,DirectionalLight:Light};
 // Load the actual module body with explicit, local fixture dependencies.
 const body=source.replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
 const mount=new Function('T','RiverScene','createNativeWorldReceipt','hubRenderDensity','hubRenderPressure','createSettlementFrameLoop','window','document','ResizeObserver','requestAnimationFrame','cancelAnimationFrame','console','performance',body+'\nreturn mountRiverVoyage;')(T,River,()=>()=>{},stage==='actual-density-pressure'?hubRenderDensity:()=>1,()=>pressure,createSettlementFrameLoop,win,doc,Observer,request,cancel,{error:(...args)=>{logs.push(args);if(stage==='logger')throw Error('log sink');}},{now:()=>16});
 const physics=['berth-guidance','navigation-guidance','net-drive-guidance'].includes(stage)?P:{WAY03_RIVER:{length:720,berthStart:710,berthX:2.4},riverChannel:()=>({centre:0,current:1})};
 const signal=new Element();signal.aborted=false;
 const surface=mount(host,{physics,session,runId:'fixture',isSaveBlocked:()=>saveBlocked,onCheckpoint:s=>{saves.push(s);const action=reenter;reenter=null;action?.();if(stage==='dispose-checkpoint'||stage==='abort-checkpoint'||stage==='cleanup-primary'&&cleanupFault)throw Error('checkpoint fault');},onError:message=>{errors.push(message);if(stage==='reporter')throw Error('reporter fault');}},signal);
 assert.equal(frames.size,stage==='initial-inactive'?0:1);assert.equal(draws,1);
 const deliver=(now=16)=>{const [id,fn]=frames.entries().next().value;frames.delete(id);fn(now);};
 if(stage.startsWith('input-fault-')){
  const kind=stage.slice('input-fault-'.length);
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  const pointer=(id=7,extra={})=>({isTrusted:true,pointerType:'touch',pointerId:id,clientX:200,clientY:0,preventDefault(){},...extra});
  const key=(extra={})=>({isTrusted:true,code:'ArrowUp',preventDefault(){},...extra});
  toggle.listeners.get('click')({isTrusted:true});
  let target,name,event,fault;
  switch(kind){
   case 'button-down': target=power;name='pointerdown';event=pointer();fault='attribute';break;
   case 'button-up':case 'button-cancel':case 'button-lost':case 'button-move':
    power.listeners.get('pointerdown')(pointer());target=power;name=({'button-up':'pointerup','button-cancel':'pointercancel','button-lost':'lostpointercapture','button-move':'pointermove'})[kind];event=pointer(7,{pointerType:'mouse',buttons:0});fault='attribute';break;
   case 'helm-down':target=helm;name='pointerdown';event=pointer();fault='bounds';break;
   case 'helm-move':case 'helm-up':case 'helm-cancel':case 'helm-lost':
    helm.listeners.get('pointerdown')(pointer());target=helm;name=({'helm-move':'pointermove','helm-up':'pointerup','helm-cancel':'pointercancel','helm-lost':'lostpointercapture'})[kind];event=pointer();fault=kind==='helm-move'?'bounds':'dataset';break;
   case 'key-down':target=win;name='keydown';event=key();fault='attribute';break;
   case 'key-up':case 'focus-in':case 'shortcut':
    win.listeners.get('keydown')(key());target=win;name=kind==='key-up'?'keyup':kind==='focus-in'?'focusin':'keydown';event=key(kind==='focus-in'?{target:{isContentEditable:true}}:kind==='shortcut'?{ctrlKey:true}:{});fault='attribute';break;
   case 'dispose':case 'abort':power.listeners.get('pointerdown')(pointer());break;
   default:throw Error(kind);
  }
  deliver();const frozen=state.tick,count=saves.length,drawCount=draws,retired=frames.values().next().value;
  if(kind==='dispose'||kind==='abort'){
   inputFault='dataset';
   assert.throws(()=>kind==='dispose'?surface.dispose():signal.listeners.get('abort')(),/input dataset/);
   assert.equal(errors.length,0);
  }else{
   const handler=target.listeners.get(name);
   inputFault=fault;handler(event);
   assert.equal(errors.length,1);assert.match(errors[0],/Confirm the save/);
   handler(event);assert.equal(errors.length,1);
  }
  assert.equal(state.mode,'paused');assert.equal(state.tick,frozen);
  assert.equal(saves.length,count+1);assert.deepEqual(saves.at(-1),state);
  assert.equal(power.hasPointerCapture(7),false);assert.equal(helm.hasPointerCapture(7),false);
  assert.equal(helm.dataset.throttle,'0');assert.equal(helm.dataset.steer,'0');
  assert.equal(frames.size,0);assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);assert.equal(contextLost,1);
  assert(elements.every(e=>e.listeners.size===0));
  retired(16);resizeCallback();surface.dispose();assert.equal(draws,drawCount);assert.equal(saves.length,count+1);
  return;
 }


 if(stage==='independent-stationary-checkpoints'){
  win.listeners.get('blur')();win.listeners.get('focus')();win.listeners.get('blur')();
  assert.equal(saves.length,2);assert.deepEqual(saves[0],saves[1]);
  surface.dispose();assert.equal(saves.length,3);assert.deepEqual(saves[1],saves[2]);
  assert.equal(sceneDisposed,1);assert.equal(errors.length,0);return;
 }
 if(stage.startsWith('checkpoint-owner-')){
  const kind=stage.slice('checkpoint-owner-'.length),toggle=elements.find(e=>e.textContent==='Begin voyage');
  const click=()=>toggle.listeners.get('click')({isTrusted:true});
  let afterRetire=null;
  if(kind!=='start-retire')click();
  const beforeDraws=draws,beforeSaves=saves.length;
  reenter=()=>{
   if(kind==='periodic-pause'){session.pause('user');return;}
   surface.dispose();afterRetire=mutations;
  };
  if(kind==='start-retire'||kind==='pause-retire')click();
  else if(kind==='lifecycle-retire')win.listeners.get('blur')();
  else if(kind==='save-block-retire'){saveBlocked=true;deliver();}
  else if(kind==='dock-retire'){
   session.advance=()=>{state.mode='docked';state.tick++;state.distance++;};
   deliver();
  }else if(kind==='periodic-retire'||kind==='periodic-pause')deliver(3000);
  else throw Error(kind);
  assert.equal(draws,beforeDraws,'checkpoint changed owner or mode before draw');
  const submitted=saves.slice(beforeSaves);
  const runningRetire=kind==='start-retire'||kind==='periodic-retire';
  assert.equal(submitted.length,runningRetire?2:1,'only a distinct paused successor may be submitted during synchronous retirement');
  if(runningRetire){
   assert.equal(submitted[0].mode,'running');
   assert.deepEqual(submitted[1],{...submitted[0],mode:'paused'});
  }else if(kind==='dock-retire')assert.equal(submitted[0].mode,'docked');
  else if(kind!=='periodic-pause')assert.equal(submitted[0].mode,'paused');
  if(kind==='periodic-pause'){
   assert.equal(state.mode,'paused');assert.equal(frames.size,1);
   deliver(3016);assert.equal(draws,beforeDraws+1);
   assert.equal(JSON.parse(renderer.domElement.dataset.riverDraw).mode,'paused');
   surface.dispose();
  }else{
   assert.notEqual(afterRetire,null);
   assert.equal(mutations,afterRetire,'retired controls were changed after checkpoint returned');
   assert.equal(frames.size,0);assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);
   assert.equal(contextLost,1);assert(elements.every(e=>e.listeners.size===0));
   assert.equal(errors.length,0);
   surface.dispose();assert.equal(sceneDisposed,1);
  }
  return;
 }

 if(stage.startsWith('retirement-')){
  const kind=stage.slice('retirement-'.length);
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  toggle.listeners.get('click')({isTrusted:true});
  power.listeners.get('pointerdown')({isTrusted:true,pointerId:7,preventDefault(){}});
  deliver();
  const abort=signal.listeners.get('abort'),lost=renderer.domElement.listeners.get('webglcontextlost');
  const pending=frames.values().next().value,drawCount=draws,tick=state.tick,count=saves.length,sizeCount=sizes.length;
  let prevented=0;
  const context={preventDefault(){prevented++;}};
  if(kind==='context-fault')lost({preventDefault(){throw Error('context cancellation fault');}});
  else if(kind==='context-normal')lost(context);
  else if(kind==='stale-abort')surface.dispose();
  else {
   reenter=()=>{
    if(kind==='dispose-abort')abort();
    else if(kind==='abort-dispose')surface.dispose();
    else if(kind==='dispose-observers'){host.clientWidth=320;resizeCallback();deliver();lost(context);}
    else throw Error(kind);
   };
   if(kind==='abort-dispose')abort();else surface.dispose();
  }
  assert.equal(state.mode,'paused');assert.equal(state.tick,tick);
  assert.equal(saves.length,count+1,'one retiring checkpoint');
  assert.deepEqual(saves.at(-1),state);
  assert.equal(draws,drawCount);assert.equal(sizes.length,sizeCount);
  assert.equal(errors.length,kind.startsWith('context-')?1:0);
  assert.equal(prevented,kind==='context-normal'?1:0);
  assert.equal(power.hasPointerCapture(7),false);assert.equal(helm.dataset.throttle,'0');
  assert.equal(frames.size,0);assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);assert.equal(contextLost,1);
  assert(elements.every(e=>e.listeners.size===0));
  const changed=mutations;
  abort();assert.equal(saves.length,count+1,'retained abort cannot save again');
  lost({preventDefault(){throw Error('retired context callback');}});surface.dispose();resizeCallback();pending(16);
  assert.equal(saves.length,count+1);assert.equal(draws,drawCount);assert.equal(mutations,changed);
  return;
 }
 if(stage==='owner-pause'){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  const click=()=>toggle.listeners.get('click')({isTrusted:true});
  const pointer=(id,x=200,y=0)=>({isTrusted:true,pointerId:id,clientX:x,clientY:y,preventDefault(){}});
  const key=(repeat=false)=>({isTrusted:true,code:'ArrowLeft',repeat,preventDefault(){}});
  for(const blocked of [false,true]){
   click();power.listeners.get('pointerdown')(pointer(7));helm.listeners.get('pointerdown')(pointer(8));
   win.listeners.get('keydown')(key());deliver();
   assert.equal(power.hasPointerCapture(7),true);assert.equal(helm.hasPointerCapture(8),true);
   assert.equal(helm.dataset.throttle,'1');assert.equal(helm.dataset.steer,'-1');
   const frozen=state.tick,count=saves.length,drawCount=draws;
   // Parent boundary or rejected checkpoint has already paused the session.
   session.pause('user');saveBlocked=blocked;deliver();
   assert.equal(state.mode,'paused');assert.equal(state.tick,frozen);
   assert.equal(power.hasPointerCapture(7),false);assert.equal(helm.hasPointerCapture(8),false);
   assert.equal(power.getAttribute('aria-pressed'),'false');
   assert.equal(helm.dataset.throttle,'0');assert.equal(helm.dataset.steer,'0');
   assert.equal(saves.length,count,'surface must not duplicate the owner checkpoint');
   assert.equal(draws,drawCount+1);assert.equal(receipts,draws);
   deliver();assert.equal(state.tick,frozen);assert.equal(saves.length,count);
   saveBlocked=false;deliver();click();win.listeners.get('keydown')(key(true));
   assert.equal(helm.dataset.throttle,'0');assert.equal(helm.dataset.steer,'0');
   deliver();assert.equal(state.tick,frozen+1);
   click();assert.equal(state.mode,'paused');
  }
  assert.equal(errors.length,0);surface.dispose();return;
 }
 if(stage.startsWith('cleanup-')){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  toggle.listeners.get('click')({isTrusted:true});
  power.listeners.get('pointerdown')({isTrusted:true,pointerId:7,preventDefault(){}});
  assert.equal(power.hasPointerCapture(7),true);assert.equal(helm.dataset.throttle,'1');
  deliver();const frozen=state.tick,count=saves.length,drawCount=draws,retired=frames.values().next().value;
  const root=elements.find(e=>e.parent===host);
  cleanupFault=stage==='cleanup-primary'?'scene':stage.slice(8);
  assert.throws(()=>surface.dispose(),stage==='cleanup-primary'?/checkpoint fault/:new RegExp('cleanup '+cleanupFault));
  assert.equal(state.mode,'paused');assert.equal(state.tick,frozen);
  assert.equal(saves.length,count+1);assert.deepEqual(saves.at(-1),state);
  assert.equal(power.hasPointerCapture(7),false);assert.equal(helm.dataset.throttle,'0');
  assert.equal(frames.size,0);assert.equal(resizeDisconnected,1);assert.equal(sceneDisposed,1);
  assert.equal(rendererDisposed,1);assert.equal(contextLost,1);assert.equal(root.removed,true);
  assert(elements.every(e=>e.listeners.size===0),'all owned listeners must be removed');
  if(stage==='cleanup-primary')assert.equal(logs.at(-1)[0],'MADGER_RIVER_CLEANUP_ERROR');
  retired(16);resizeCallback();surface.dispose();assert.equal(draws,drawCount);
  assert.equal(saves.length,count+1);assert.equal(sceneDisposed,1);return;
 }
 if(stage==='viewport-authority'){
  assert.deepEqual(sizes,[[480,960,1]]);
  assert.deepEqual(aspects,[.5]);assert.equal(viewportReads,2);
  const toggle=elements.find(e=>e.textContent==='Begin voyage');
  toggle.listeners.get('click')({isTrusted:true});
  for(let i=0;i<120;i++)deliver();
  assert.equal(viewportReads,2,'steady frames must not force host layout reads');
  assert(aspects.every(a=>a===.5));
  // A CSS layout change before the resize notification must not distort
  // a drawing buffer that still has the previous dimensions.
  host.clientWidth=960;host.clientHeight=480;deliver();
  assert.equal(aspects.at(-1),.5);assert.equal(sizes.length,1);
  resizeCallback();deliver();
  assert.deepEqual(sizes.at(-1),[960,480,1]);assert.equal(aspects.at(-1),2);
  assert.equal(viewportReads,4);
  // The adaptive path also owns an actual buffer resize.
  win.devicePixelRatio=2;resizeCallback();pressure=60;deliver();pressure=null;
  assert.deepEqual(sizes.at(-1),[960,480,1]);assert.equal(aspects.at(-1),2);
  const reads=viewportReads;for(let i=0;i<60;i++)deliver();
  assert.equal(viewportReads,reads);assert.equal(errors.length,0);
  assert.equal(receipts,draws,'all completed draws still emit receipts');
  assert.equal(state.mode,'running');surface.dispose();
  return;
 }
 if(stage==='actual-density-pressure'){
  assert.deepEqual(sizes[0],[480,960,1]);
  pressure=60;deliver();pressure=null;
  assert.deepEqual(sizes.at(-1),[480,960,.88]);assert.equal(sizes.length,2);
  resizeCallback();assert.equal(sizes.length,2);
  pressure=120;deliver();pressure=null;
  assert.equal(sizes.at(-1)[2],.88*.72);
  pressure=120;deliver();pressure=null;
  assert.equal(sizes.at(-1)[2],.55);
  const count=sizes.length;pressure=120;deliver();pressure=null;
  assert.equal(sizes.length,count);
  assert.equal(state.mode,'paused');assert.equal(state.tick,0);assert.equal(errors.length,0);
  surface.dispose();return;
 }
 if(stage==='net-drive-guidance'){
  const toggle=elements.find(e=>e.textContent==='Begin voyage');
  const alignment=elements.find(e=>e.attributes.has('data-river-alignment'));
  const hint=elements.find(e=>e.textContent.startsWith('Voyage paused.'));
  assert(alignment&&hint);toggle.listeners.get('click')({isTrusted:true});
  assert.match(alignment.textContent,/Net drive: .*downstream/);
  assert.match(hint.textContent,/Hold throttle/);
  state.speed=4;deliver();
  assert.match(alignment.textContent,/Net drive: .*upstream/);
  assert.match(hint.textContent,/Use the helm/);
  toggle.listeners.get('click')({isTrusted:true});
  assert.match(hint.textContent,/Voyage paused/);
  assert.equal(errors.length,0);surface.dispose();return;
 }
 if(stage==='navigation-guidance'){
  const toggle=elements.find(e=>e.textContent==='Begin voyage');
  const hint=elements.find(e=>e.textContent.startsWith('Voyage paused.'));
  assert(hint);toggle.listeners.get('click')({isTrusted:true});
  const [wood,cargo]=physics.riverObstacles(state.seed);
  Object.assign(state,{distance:wood.d-11,x:physics.riverChannel(wood.d-11).centre});
  deliver();assert.match(hint.textContent,/Driftwood .* ahead/);
  state.used=[wood.id];Object.assign(state,{distance:cargo.d-9,x:physics.riverChannel(cargo.d-9).centre});
  deliver();assert.match(hint.textContent,/Cargo 8 m ahead/);
  const c=physics.riverChannel(101);
  Object.assign(state,{distance:100,x:c.centre+c.halfWidth-.75});
  deliver();assert.match(hint.textContent,/Bank close on starboard/);
  Object.assign(state,{distance:710,x:physics.WAY03_RIVER.berthX,speed:.7});
  deliver();assert.match(hint.textContent,/brake to 0.65/);
  toggle.listeners.get('click')({isTrusted:true});
  assert.match(hint.textContent,/Voyage paused/);
  assert.equal(state.mode,'paused');assert.equal(errors.length,0);
  surface.dispose();return;
 }
 if(stage==='berth-guidance'){
  const toggle=elements.find(e=>e.textContent==='Begin voyage');
  const hint=elements.find(e=>e.textContent.startsWith('Voyage paused.'));
  assert(hint);toggle.listeners.get('click')({isTrusted:true});
  Object.assign(state,{distance:710,x:physics.WAY03_RIVER.berthX,speed:.7});
  deliver();assert.match(hint.textContent,/brake to 0.65/);
  Object.assign(state,{distance:711,speed:0,berthTicks:100});
  deliver();assert.match(hint.textContent,/0.8 \/ 2.0 s/);
  state.berthTicks=239;deliver();assert.match(hint.textContent,/1.9 \/ 2.0 s/);
  state.berthTicks=0;deliver();assert.match(hint.textContent,/0.0 \/ 2.0 s/);
  toggle.listeners.get('click')({isTrusted:true});
  assert.match(hint.textContent,/Voyage paused/);assert.equal(state.mode,'paused');
  assert.equal(errors.length,0);surface.dispose();return;
 }
 if(['resize-stability','resize-running-fault','resize-paused-fault'].includes(stage)){
  assert.equal(sizes.length,1);assert.deepEqual(sizes[0],[480,960,1]);
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  if(stage==='resize-stability'){
   for(let i=0;i<100;i++)resizeCallback();
   assert.equal(sizes.length,1,'identical layout notifications must not reallocate');
   win.devicePixelRatio=2;resizeCallback();assert.deepEqual(sizes.at(-1),[480,960,1.4]);
   for(let i=0;i<100;i++)resizeCallback();
   assert.equal(sizes.length,2);
   pressure=1;deliver();pressure=null;
   assert.deepEqual(sizes.at(-1),[480,960,1]);assert.equal(sizes.length,3);
   resizeCallback();assert.equal(sizes.length,3,'adaptive resize and observer must share the cache');
   host.clientWidth=1920;host.clientHeight=1080;resizeCallback();
   assert.deepEqual(sizes.at(-1),[1920,1080,Math.sqrt(1450000/(1920*1080))]);
   for(let i=0;i<100;i++)resizeCallback();
   assert.equal(sizes.length,4);
   surface.dispose();resizeCallback();assert.equal(sizes.length,4);assert.equal(resizeDisconnected,1);return;
  }
  if(stage==='resize-running-fault'){
   toggle.listeners.get('click')({isTrusted:true});
   win.listeners.get('keydown')({isTrusted:true,code:'ArrowUp',preventDefault(){}});
   deliver();assert.equal(state.tick,1);assert.equal(helm.dataset.throttle,'1');
  }
  const count=saves.length,frozen=state.tick,drawCount=draws,retired=frames.values().next().value;
  host.clientWidth=320;phase='resize-fault';
  assert.doesNotThrow(()=>resizeCallback());
  assert.equal(state.mode,'paused');assert.equal(state.tick,frozen);
  assert.equal(saves.length,count+1);assert.deepEqual(saves.at(-1),state);
  assert.equal(helm.dataset.throttle,'0');assert.equal(errors.length,1);assert.match(errors[0],/Voyage paused/);
  assert.equal(logs.length,1);assert.equal(frames.size,0);assert.equal(resizeDisconnected,1);
  assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);assert.equal(contextLost,1);
  assert.equal(win.listeners.size,0);assert.equal(signal.listeners.size,0);
  retired(16);resizeCallback();surface.dispose();assert.equal(draws,drawCount);
  assert.equal(saves.length,count+1);assert.equal(sizes.length,2);return;
 }
 if(['independent-activity','duplicate-activity','stale-frame','native-event-authority'].includes(stage)){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  const click=()=>toggle.listeners.get('click')({isTrusted:true});
  const key=()=>win.listeners.get('keydown')({isTrusted:true,code:'ArrowUp',preventDefault(){}});
  const native=value=>{win.__madgerNativeActive=value;win.listeners.get('madger-native-lifecycle')({detail:{active:value}});};
  const event=name=>win.listeners.get(name)(),visibility=()=>doc.listeners.get('visibilitychange')();
  click();key();deliver();assert.equal(state.tick,1);assert.equal(helm.dataset.throttle,'1');
  if(stage==='independent-activity'){
   event('blur');assert.equal(frames.size,0);assert.equal(state.mode,'paused');
   visibility();native(true);assert.equal(frames.size,0);assert.equal(toggle.disabled,true);
   click();assert.equal(state.mode,'paused');native(false);event('focus');assert.equal(frames.size,0);
   native(true);assert.equal(frames.size,1);assert.equal(state.mode,'paused');
  }else if(stage==='duplicate-activity'){
   const id=frames.keys().next().value,count=saves.length;
   visibility();native(true);event('focus');
   assert.equal(helm.dataset.throttle,'1');assert.equal(frames.keys().next().value,id);
   assert.equal(saves.length,count);deliver();assert.equal(state.tick,2);
  }else if(stage==='stale-frame'){
   const retired=frames.values().next().value;
   native(false);native(true);click();key();
   const current=frames.entries().next().value;retired(16);
   assert.equal(state.tick,1);assert.equal(frames.size,1);assert.equal(frames.keys().next().value,current[0]);
   deliver();assert.equal(state.tick,2);const successor=frames.keys().next().value;
   current[1](16);assert.equal(state.tick,2);assert.equal(frames.size,1);assert.equal(frames.keys().next().value,successor);
   const lastCallback=frames.values().next().value;surface.dispose();lastCallback(16);assert.equal(state.tick,2);assert.equal(frames.size,0);return;
  }else{
   // The event itself is authoritative even if a legacy host updates the
   // mirrored global after dispatch. Focus cannot override that pause.
   win.listeners.get('madger-native-lifecycle')({detail:{active:false}});
   event('focus');visibility();assert.equal(frames.size,0);assert.equal(toggle.disabled,true);
   native(true);assert.equal(frames.size,1);assert.equal(state.mode,'paused');
  }
  surface.dispose();assert.equal(frames.size,0);assert.equal(win.listeners.size,0);return;
 }
 if(['hidden-before-start','hidden-before-frame','hidden-before-frame-only'].includes(stage)){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  const click=()=>toggle.listeners.get('click')({isTrusted:true});
  const key=()=>win.listeners.get('keydown')({isTrusted:true,code:'ArrowUp',preventDefault(){}});
  const pointer=id=>({isTrusted:true,pointerType:'touch',pointerId:id,button:0,buttons:1,clientX:100,clientY:0,preventDefault(){}});
  const visibility=()=>doc.listeners.get('visibilitychange')();
  if(stage!=='hidden-before-start'){
   click();key();power.listeners.get('pointerdown')(pointer(7));deliver();
   assert.equal(state.tick,1);assert(power.hasPointerCapture(7));assert.equal(helm.dataset.throttle,'1');
  }
  const before=state.tick,count=saves.length,drawCount=draws;
  // The platform's visibility property changes before the queued event.
  doc.hidden=true;
  if(stage==='hidden-before-start'){
   click();assert.equal(state.mode,'paused','hidden document cannot begin a voyage');
  }else if(stage==='hidden-before-frame'){
   power.listeners.get('pointerdown')(pointer(8));
   assert(!power.hasPointerCapture(8),'hidden document cannot capture a new control');
  }
  deliver();
  assert.equal(state.tick,before,'no earned movement while hidden');
  assert.equal(state.mode,'paused');assert.equal(draws,drawCount);assert.equal(frames.size,0);
  assert.equal(saves.length,count+1);assert.equal(saves.at(-1).tick,before);
  assert.equal(helm.dataset.throttle,'0');assert(!power.hasPointerCapture(7));assert(toggle.disabled);
  visibility();assert.equal(saves.length,count+1,'delayed visibility event must not double-save');
  doc.hidden=false;visibility();deliver();assert.equal(state.tick,before);assert.equal(state.mode,'paused');
  click();deliver();assert.equal(state.tick,before+1);assert.equal(helm.dataset.throttle,'0');
  surface.dispose();return;
 }
 if(['initial-inactive','native-suspend','page-cache'].includes(stage)){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  const click=()=>toggle.listeners.get('click')({isTrusted:true});
  const visibility=()=>doc.listeners.get('visibilitychange')();
  const native=value=>{win.__madgerNativeActive=value;win.listeners.get('madger-native-lifecycle')({detail:{active:value}});};
  if(stage==='initial-inactive'){
   assert.equal(toggle.disabled,true);
   doc.hidden=false;visibility();assert.equal(frames.size,1);
   visibility();assert.equal(frames.size,1);
   deliver();assert.equal(state.tick,0);assert.equal(frames.size,1);
  }else{
   click();win.listeners.get('keydown')({isTrusted:true,code:'ArrowUp',preventDefault(){}});
   deliver();assert.equal(state.tick,1);assert.equal(helm.dataset.throttle,'1');
   const frozen=state.tick;
   if(stage==='native-suspend'){
    native(false);assert.equal(frames.size,0);assert.equal(state.mode,'paused');
    win.listeners.get('focus')();assert.equal(frames.size,0);
    native(true);assert.equal(frames.size,1);native(true);assert.equal(frames.size,1);
   }else{
    win.listeners.get('pagehide')();assert.equal(frames.size,0);assert.equal(state.mode,'paused');
    win.listeners.get('focus')();visibility();native(true);assert.equal(frames.size,0);
    win.listeners.get('pageshow')();assert.equal(frames.size,1);
   }
   assert.equal(helm.dataset.throttle,'0');assert.equal(saves.at(-1).tick,frozen);
   deliver();assert.equal(state.tick,frozen);assert.equal(state.mode,'paused');
   click();deliver();assert.equal(state.tick,frozen+1);
  }
  surface.dispose();assert.equal(frames.size,0);assert.equal(win.listeners.size,0);return;
 }
 if(['pointer-recovery','save-input-gate','chorded-button','chorded-helm','keyboard-recovery','keyboard-shortcuts','capture-unconfirmed','physical-input-ownership'].includes(stage)){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),left=elements.find(e=>e.textContent==='RUDDER LEFT'),power=elements.find(e=>e.textContent==='THROTTLE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  assert(toggle&&left&&power&&helm);toggle.listeners.get('click')({isTrusted:true});
  const pointer=(id,x=200,y=0)=>({isTrusted:true,pointerId:id,clientX:x,clientY:y,preventDefault(){}});
  const key=code=>({isTrusted:true,code,preventDefault(){}});
  if(stage==='chorded-button'||stage==='chorded-helm'){
   const node=stage==='chorded-button'?power:helm;
   const event=(button,buttons,id=7,type='mouse')=>({...pointer(id,100,0),pointerType:type,button,buttons});
   for(const type of ['mouse','pen']){
    node.listeners.get('pointerdown')(event(2,2,7,type));assert.equal(helm.dataset.throttle,'0');
    node.listeners.get('pointerdown')(event(0,1,7,type));assert.equal(helm.dataset.throttle,'1');
    node.listeners.get('pointermove')(event(-1,3,7,type));assert.equal(helm.dataset.throttle,'1');
    node.listeners.get('pointermove')(event(0,2,7,type));assert.equal(helm.dataset.throttle,'0');
    node.listeners.get('pointermove')(event(0,3,7,type));assert.equal(helm.dataset.throttle,'0');
    node.listeners.get('pointerup')(event(2,0,7,type));
   }
   node.listeners.get('pointerdown')(event(0,1,8,'touch'));assert.equal(helm.dataset.throttle,'1');
   node.listeners.get('pointercancel')(event(0,0,8,'touch'));assert.equal(helm.dataset.throttle,'0');
  }else if(stage==='keyboard-recovery'){
   win.listeners.get('keydown')(key('ArrowUp'));assert.equal(helm.dataset.throttle,'1');
   toggle.listeners.get('click')({isTrusted:true});toggle.listeners.get('click')({isTrusted:true});
   assert.equal(helm.dataset.throttle,'0');
   win.listeners.get('keydown')({...key('ArrowUp'),repeat:true});assert.equal(helm.dataset.throttle,'0');
   win.listeners.get('keyup')(key('ArrowUp'));win.listeners.get('keydown')(key('ArrowUp'));assert.equal(helm.dataset.throttle,'1');
   win.listeners.get('keyup')(key('ArrowUp'));assert.equal(helm.dataset.throttle,'0');
  }else if(stage==='keyboard-shortcuts'){
   const down=win.listeners.get('keydown'),up=win.listeners.get('keyup'),focus=win.listeners.get('focusin');
   const event=(code,extra={})=>{const e={...key(code),prevented:false,preventDefault(){this.prevented=true;},...extra};down(e);return e;};
   const axes=(steer,throttle)=>{assert.equal(helm.dataset.steer,String(steer));assert.equal(helm.dataset.throttle,String(throttle));};
   assert.equal(event('ArrowUp').prevented,true);assert.equal(event('KeyW').prevented,true);axes(0,1);
   up(key('ArrowUp'));axes(0,1);
   for(const [code,extra] of [['KeyA',{ctrlKey:true}],['ArrowLeft',{altKey:true}],['KeyW',{metaKey:true}],['KeyD',{isComposing:true}],['ControlLeft',{}],['AltRight',{}],['MetaLeft',{}]]){
    up(key('KeyW'));event('KeyW');axes(0,1);
    assert.equal(event(code,extra).prevented,false);axes(0,0);
    event('KeyW',{repeat:true});axes(0,0);up(key('KeyW'));
   }
   for(const target of [{isContentEditable:true},{closest:s=>s.startsWith('input,textarea,select')?{}:null}]){
    event('ArrowRight');axes(1,0);focus({target,isTrusted:true});axes(0,0);
    assert.equal(event('KeyW',{target}).prevented,false);axes(0,0);
    assert.equal(event('ArrowLeft',{target}).prevented,false);axes(0,0);
    event('ArrowRight',{repeat:true});axes(0,0);up(key('ArrowRight'));
   }
   // A shortcut clears the keyboard, not the separately captured pointer.
   power.listeners.get('pointerdown')(pointer(5));event('ArrowRight');axes(1,1);
   assert.equal(event('KeyA',{ctrlKey:true}).prevented,false);axes(0,1);
   power.listeners.get('pointerup')(pointer(5));axes(0,0);
   assert.equal(event('constructor').prevented,false);axes(0,0);
   assert.equal(event('KeyA',{isTrusted:false}).prevented,false);axes(0,0);
   assert.equal(event('KeyA').prevented,true);axes(-1,0);
   up({...key('KeyA'),isTrusted:false});axes(-1,0);up(key('KeyA'));axes(0,0);
  }else if(stage==='physical-input-ownership'){
   const axes=(steer,throttle)=>{assert.equal(helm.dataset.steer,String(steer));assert.equal(helm.dataset.throttle,String(throttle));};
   const event=(id,extra={})=>({...pointer(id,200,50),pointerType:'touch',button:0,buttons:1,...extra});
   const send=(node,type,id,extra)=>node.listeners.get(type)(event(id,extra));
   send(power,'pointerdown',10);send(helm,'pointerdown',11);axes(1,1);
   for(const type of ['pointerup','pointercancel','lostpointercapture','pointermove']){
    send(power,type,10,{isTrusted:false,pointerType:'mouse',buttons:0});send(helm,type,11,{isTrusted:false,pointerType:'mouse',buttons:0});axes(1,1);
   }
   send(left,'pointerdown',10);send(left,'pointerdown',11);axes(1,1);assert.equal(left.hasPointerCapture(10),false);assert.equal(left.hasPointerCapture(11),false);
   send(left,'pointerdown',12,{defaultPrevented:true});axes(1,1);assert.equal(left.hasPointerCapture(12),false);
   send(power,'pointerup',10);axes(1,0);assert.equal(power.hasPointerCapture(10),false);
   send(helm,'pointercancel',11);axes(0,0);assert.equal(helm.hasPointerCapture(11),false);
   const down=win.listeners.get('keydown'),up=win.listeners.get('keyup'),focus=win.listeners.get('focusin');
   const target={closest:s=>s.includes('[role="slider"]')?{}:null};
   down(key('ArrowRight'));axes(1,0);focus({target,isTrusted:false});axes(1,0);focus({target,isTrusted:true});axes(0,0);
   down({...key('ArrowRight'),target});axes(0,0);up(key('ArrowRight'));
   down(key('ArrowUp'));axes(0,1);down({...key('ArrowLeft'),defaultPrevented:true});axes(0,0);
   down({...key('ArrowUp'),repeat:true});axes(0,0);up(key('ArrowUp'));
   send(power,'pointerdown',20);send(helm,'pointerdown',21);axes(1,1);
   toggle.listeners.get('click')({isTrusted:true});axes(0,0);assert.equal(power.hasPointerCapture(20),false);assert.equal(helm.hasPointerCapture(21),false);
   toggle.listeners.get('click')({isTrusted:true});axes(0,0);
   send(helm,'pointerdown',22);axes(1,0);send(helm,'pointerup',22);axes(0,0);
  }else if(stage==='capture-unconfirmed'){
   captureFault='silent';
   power.listeners.get('pointerdown')(pointer(10));assert.equal(helm.dataset.throttle,'0');
   helm.listeners.get('pointerdown')(pointer(11,100,0));assert.equal(helm.dataset.throttle,'0');
   captureFault=false;
   helm.listeners.get('pointerdown')(pointer(12,100,0));assert.equal(helm.dataset.throttle,'1');
   helm.listeners.get('pointerup')(pointer(12));assert.equal(helm.dataset.throttle,'0');
  }else if(stage==='pointer-recovery'){
   captureFault=true;
   assert.doesNotThrow(()=>left.listeners.get('pointerdown')(pointer(1)));
   assert.equal(helm.dataset.steer,'0');
   assert.doesNotThrow(()=>helm.listeners.get('pointerdown')(pointer(2)));
   assert.equal(helm.dataset.throttle,'0');
   captureFault=false;
   // The failed pad capture must not monopolize subsequent touches.
   helm.listeners.get('pointerdown')(pointer(3));assert.equal(helm.dataset.steer,'1');assert.equal(helm.dataset.throttle,'1');
   left.listeners.get('pointerdown')(pointer(4));assert.equal(helm.dataset.steer,'-1');assert.equal(helm.dataset.throttle,'1');
   left.listeners.get('lostpointercapture')(pointer(4));assert.equal(helm.dataset.steer,'1');
   helm.listeners.get('pointercancel')(pointer(3));assert.equal(helm.dataset.steer,'0');assert.equal(helm.dataset.throttle,'0');
  }else{
   helm.listeners.get('pointerdown')(pointer(3,100,0));assert.equal(helm.dataset.throttle,'1');
   saveBlocked=true;
   helm.listeners.get('pointermove')(pointer(3,0,100));assert.equal(helm.dataset.steer,'0');assert.equal(helm.dataset.throttle,'1');
   left.listeners.get('pointerdown')(pointer(4));power.listeners.get('pointerdown')(pointer(5));win.listeners.get('keydown')(key('ArrowRight'));
   assert.equal(left.getAttribute('aria-pressed'),'false');assert.equal(power.getAttribute('aria-pressed'),'false');assert.equal(helm.dataset.steer,'0');
   deliver();assert.equal(state.mode,'paused');assert.equal(session.pauseReason,'save');assert.equal(helm.dataset.throttle,'0');assert.equal(helm.dataset.steer,'0');
   saveBlocked=false;toggle.listeners.get('click')({isTrusted:true});assert.equal(state.mode,'running');assert.equal(helm.dataset.throttle,'0');
  }
  surface.dispose();return;
 }
 if(stage==='berth-creep'){
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),creep=elements.find(e=>e.textContent==='BERTH CREEP (C)'),power=elements.find(e=>e.textContent==='THROTTLE'),brake=elements.find(e=>e.textContent==='BRAKE'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  assert(creep&&toggle&&power&&brake&&helm,'a dedicated hold-to-creep control must be present');
  const event=(id,extra={})=>({isTrusted:true,pointerId:id,pointerType:'touch',button:0,buttons:1,clientX:100,clientY:50,preventDefault(){},...extra});
  const send=(node,type,id,extra)=>node.listeners.get(type)(event(id,extra));
  const key=(type,code,extra={})=>win.listeners.get(type)({isTrusted:true,code,preventDefault(){},...extra});
  const axes=(steer,throttle)=>{assert.equal(helm.dataset.steer,String(steer));assert.equal(helm.dataset.throttle,String(throttle));};
  assert(creep.disabled);send(creep,'pointerdown',1);axes(0,0);
  toggle.listeners.get('click')({isTrusted:true});assert(!creep.disabled);
  send(creep,'pointerdown',2,{isTrusted:false});axes(0,0);
  captureFault='silent';send(creep,'pointerdown',3);axes(0,0);captureFault=false;
  send(creep,'pointerdown',4);axes(0,RIVER_BERTH_CREEP);assert(creep.hasPointerCapture(4));assert.equal(creep.getAttribute('aria-pressed'),'true');
  send(helm,'pointerdown',5,{clientX:200,clientY:0});axes(1,RIVER_BERTH_CREEP);
  send(helm,'pointermove',5,{clientX:100,clientY:100});axes(0,-1);
  send(helm,'pointerup',5);axes(0,RIVER_BERTH_CREEP);
  send(brake,'pointerdown',6);axes(0,-1);send(brake,'pointerup',6);axes(0,RIVER_BERTH_CREEP);
  send(power,'pointerdown',7);axes(0,1);send(power,'pointerup',7);axes(0,RIVER_BERTH_CREEP);
  send(creep,'pointercancel',4);axes(0,0);assert(!creep.hasPointerCapture(4));
  key('keydown','KeyC');axes(0,RIVER_BERTH_CREEP);key('keydown','ArrowRight');axes(1,RIVER_BERTH_CREEP);key('keyup','ArrowRight');axes(0,RIVER_BERTH_CREEP);
  key('keyup','KeyC');axes(0,0);
  send(creep,'pointerdown',8);axes(0,RIVER_BERTH_CREEP);saveBlocked=true;deliver();axes(0,0);assert(creep.disabled);assert(!creep.hasPointerCapture(8));assert.equal(state.mode,'paused');
  saveBlocked=false;toggle.listeners.get('click')({isTrusted:true});axes(0,0);
  key('keydown','KeyC');axes(0,RIVER_BERTH_CREEP);win.listeners.get('blur')();axes(0,0);assert(creep.disabled);
  win.listeners.get('focus')();toggle.listeners.get('click')({isTrusted:true});key('keydown','KeyC',{repeat:true});axes(0,0);
  send(creep,'pointerdown',9);axes(0,RIVER_BERTH_CREEP);surface.dispose();axes(0,0);assert(!creep.hasPointerCapture(9));assert.equal(frames.size,0);return;
 }
 if(stage==='quiet-hud'){
  const before=mutations,first=receipts;
  for(let i=0;i<120;i++)deliver();
  assert.equal(mutations-before,0,'unchanged paused HUD must not rewrite DOM');assert.equal(receipts-first,120,'every actual completed draw remains observable');
  const toggle=elements.find(e=>e.textContent==='Begin voyage'),left=elements.find(e=>e.textContent==='RUDDER LEFT'),helm=elements.find(e=>e.getAttribute('aria-label')==='Proportional river helm');
  assert(toggle&&left&&helm);toggle.listeners.get('click')({isTrusted:true});assert.equal(toggle.textContent,'Pause voyage');
  win.listeners.get('keydown')({isTrusted:true,code:'ArrowLeft',preventDefault(){}});assert.equal(left.getAttribute('aria-pressed'),'true');assert.equal(helm.dataset.steer,'-1');
  deliver();assert.equal(JSON.parse(renderer.domElement.dataset.riverDraw).tick,1);
  win.listeners.get('keyup')({isTrusted:true,code:'ArrowLeft'});assert.equal(left.getAttribute('aria-pressed'),'false');assert.equal(helm.dataset.steer,'0');
  toggle.listeners.get('click')({isTrusted:true});assert.equal(toggle.textContent,'Resume voyage');assert.equal(helm.getAttribute('aria-disabled'),'true');
  surface.dispose();return;
 }
 session.resume();
 if(stage==='dispose-checkpoint'||stage==='abort-checkpoint'){
  assert.throws(()=>stage==='dispose-checkpoint'?surface.dispose():signal.listeners.get('abort')(),/checkpoint fault/);
  assert.equal(state.mode,'paused');assert.equal(frames.size,0);assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);assert.equal(contextLost,1);assert.equal(win.listeners.size,0);assert.equal(signal.listeners.size,0);
  surface.dispose();assert.equal(saves.length,1);return;
 }
 phase='frame';
 if(stage==='context'){
  let prevented=false;renderer.domElement.listeners.get('webglcontextlost')({preventDefault(){prevented=true;}});assert.equal(prevented,true);
 }else if(stage==='reporter'){
  assert.throws(deliver,/reporter fault/);
 }else if(stage==='healthy'){
  deliver();assert.equal(advances,1);assert.equal(draws,2);assert.equal(state.mode,'running');assert.equal(frames.size,1);assert.equal(errors.length,0);
  surface.dispose();assert.equal(state.mode,'paused');assert.equal(frames.size,0);assert.equal(saves.length,1);assert.equal(sceneDisposed,1);return;
 }else deliver();
 assert.equal(state.mode,'paused');assert.equal(session.pauseReason,'graphics');
 assert.equal(frames.size,0);assert.equal(errors.length,1);assert.match(errors[0],/Voyage paused/);
 assert.equal(saves.length,1);assert.deepEqual(saves[0],state);
 assert.equal(sceneDisposed,1);assert.equal(rendererDisposed,1);assert.equal(contextLost,1);
 assert.equal(renderer.domElement.listeners.size,0);assert.equal(win.listeners.size,0);assert.equal(doc.listeners.size,0);
 assert.equal(advances,stage==='context'?0:1);
 assert.equal(logs.length,1);
 assert.equal(logs[0][0],'MADGER_RIVER_FRAME_ERROR');
 if(stage==='context')assert.match(String(logs[0][1]),/River WebGL context lost/);
 surface.dispose();assert.equal(saves.length,1);assert.equal(sceneDisposed,1);
}
for(const stage of ['healthy','advance','scene','render','reporter','context','logger','dispose-checkpoint','abort-checkpoint','quiet-hud','owner-pause','pointer-recovery','save-input-gate','chorded-button','chorded-helm','keyboard-recovery','keyboard-shortcuts','capture-unconfirmed','physical-input-ownership','initial-inactive','hidden-before-start','hidden-before-frame','hidden-before-frame-only','native-suspend','page-cache','independent-activity','duplicate-activity','stale-frame','native-event-authority','resize-stability','resize-running-fault','resize-paused-fault','viewport-authority','actual-density-pressure','berth-guidance','navigation-guidance','net-drive-guidance','cleanup-raf','cleanup-resize','cleanup-listener','cleanup-scene','cleanup-renderer','cleanup-context','cleanup-root','cleanup-primary','berth-creep'])test('river frame lifecycle: '+stage,()=>{
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 exerciseRiverFrameFailure(source,stage,assert);
});

test('all channel marker instance buffers are disposed exactly once on repeated scene entry',()=>{
 for(let i=0;i<3;i++){
  const parent=new T.Scene(),scene=new RiverScene(parent,P,29+i),markers=[];
  scene.root.traverse(o=>{if(o.isInstancedMesh&&/^CHANNEL_(POSTS|MARKS)_/.test(o.name))markers.push(o);});
  assert.equal(markers.length,4);
  const counts=new Map(markers.map(o=>[o,0]));
  for(const o of markers)o.addEventListener('dispose',()=>counts.set(o,counts.get(o)+1));
  scene.dispose();scene.dispose();
  assert.equal(parent.children.length,0);
  assert([...counts.values()].every(n=>n===1),'marker instance buffers must receive disposal');
 }
});
test('river camera projection is stable across unchanged viewport frames and updates on resize',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29),reference=new T.PerspectiveCamera(54,1,.1,160);
 let calls=0;const update=scene.camera.updateProjectionMatrix.bind(scene.camera);
 scene.camera.updateProjectionMatrix=()=>{calls++;return update();};
 try{
  for(const aspect of [1,1,.48,.48,.48,9,8,.05,.1,1]){
   scene.update(s,aspect);
   reference.aspect=Math.max(.2,Math.min(4,aspect));reference.updateProjectionMatrix();
   assert.deepEqual(scene.camera.projectionMatrix.toArray(),reference.projectionMatrix.toArray());
   assert.deepEqual(scene.camera.projectionMatrixInverse.toArray(),reference.projectionMatrixInverse.toArray());
  }
  assert.equal(calls,4,'only effective aspect changes require projection recomputation');
 }finally{scene.dispose();}
});

test('river camera and strip frustum are reused only for identical effective view inputs',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29),reference=new T.PerspectiveCamera(54,1,.1,160);
 let calls=0;const ranges=scene.updateStripRanges.bind(scene);
 scene.updateStripRanges=()=>{calls++;return ranges();};
 const hazard=scene.course[0],mesh=scene.hazards.get(hazard.id);
 const views=[
  [0,0,1,0,[],0],[0,0,1,0,[],0],
  [0,0,1,1,[hazard.id],0],[0,0,1,2,[],0],
  [0,0,.48,2,[],1],[0,0,.48,3,[],1],
  [0,0,9,3,[],2],[0,0,8,3,[],2],
  [1,0,8,4,[],3],[1,5,8,5,[],4],[1,3,8,6,[],5],
  [0,0,1,0,[],6],[0,0,1,0,[hazard.id],6],
 ];
 try{
  for(const [x,distance,aspect,tick,used,expected] of views){
   Object.assign(s,{x,distance,tick,used});const before=JSON.stringify(s);
   scene.update(s,aspect);
   assert.equal(calls,expected);
   assert.equal(JSON.stringify(s),before);
   assert.equal(mesh.visible,!used.includes(hazard.id));
   reference.aspect=Math.max(.2,Math.min(4,aspect));reference.updateProjectionMatrix();
   reference.position.set(x*.55,6.8,-distance+9.8);
   reference.lookAt(x*.35,.15,-distance-9);
   assert.deepEqual(scene.camera.position.toArray(),reference.position.toArray());
   assert.deepEqual(scene.camera.quaternion.toArray(),reference.quaternion.toArray());
   assert.deepEqual(scene.camera.projectionMatrix.toArray(),reference.projectionMatrix.toArray());
   const draw=()=>scene.strips.map(({geometry})=>[geometry.drawRange.start,geometry.drawRange.count]);
   const cached=draw();ranges();assert.deepEqual(draw(),cached,'cached strip rows must equal a fresh frustum calculation');
  }
 }finally{scene.dispose();}
});

test('river strip submissions retain every potentially visible row across camera aspect, travel and cold recovery',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29);
 const stripNames=/^(WATER_ACTUAL_CHANNEL|WATER_BEHIND_SPAWN|RIVER_BANK_|SPAWN_BANK_)/;
 const strips=scene.root.children.filter(m=>stripNames.test(m.name));
 assert.equal(strips.length,10);
 const resources=strips.map(m=>({mesh:m,position:m.geometry.attributes.position,normal:m.geometry.attributes.normal,uv:m.geometry.attributes.uv,index:m.geometry.index}));
 const corner=new T.Vector3();
 let maxSubmitted=0,fullRows=0,totalRows=0,views=0;
 for(const {position} of resources)fullRows+=position.count/2-1;
 try{
  for(const aspect of [.2,.333,.5,1,1.777,4])for(const distance of [0,1,20,80,160,300,500,640,709,718,720,320,0])for(const offset of [-3,0,3]){
   Object.assign(s,{distance,x:P.riverChannel(distance).centre+offset});
   const before=JSON.stringify(s);
   scene.update(s,aspect);
   assert.equal(JSON.stringify(s),before);
   // Independent full frustum oracle: all eight near/far corners, not the
   // production apex approximation. A triangle cannot intersect if all
   // its depth coordinates lie strictly outside this interval.
   scene.camera.updateMatrixWorld();
   const depths=[];
   for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])depths.push(-corner.set(x,y,z).unproject(scene.camera).z);
   const low=Math.min(...depths),high=Math.max(...depths);
   let rows=0;
   for(const {mesh,position,normal,uv,index} of resources){
    const g=mesh.geometry,{start,count}=g.drawRange;
    assert.equal(g.attributes.position,position);assert.equal(g.attributes.normal,normal);assert.equal(g.attributes.uv,uv);assert.equal(g.index,index);
    assert(Number.isInteger(start)&&Number.isInteger(count)&&start>=0&&count>=0&&start%6===0&&count%6===0&&start+count<=index.count);
    const origin=-position.getZ(0),segments=position.count/2-1;
    for(let row=0;row<segments;row++)if(origin+row<=high&&origin+row+1>=low){
     assert(row*6>=start&&(row+1)*6<=start+count,'potentially visible strip segment was omitted');
    }
    rows+=count/6;
   }
   maxSubmitted=Math.max(maxSubmitted,rows);totalRows+=rows;views++;
  }
  assert(maxSubmitted<fullRows/2,'camera must not submit the entire river depth');
  assert(totalRows<views*fullRows/2);
 }finally{scene.dispose();}
});

test('local river guidance follows actual moving poses, excludes spent and distant objects, and prioritizes hazards and docking',()=>{
 const s=P.freshRiver(29);s.speed=2;
 const fallback=riverBerthHint(P,s);
 const wood={id:30000,d:65,x:0,radius:.7,kind:'driftwood'};
 const cargo={id:30001,d:68,x:2,radius:.55,kind:'cargo'};
 for(let tick=0;tick<1200;tick+=13){
  const p=P.riverObstaclePose(wood,tick);
  Object.assign(s,{tick,distance:p.d-10,x:p.x,used:[]});
  const before=JSON.stringify(s),course=[cargo,wood];
  assert.equal(riverNavigationHint(P,s,course),'Driftwood 10 m ahead · near your line. Keep clear.');
  assert.equal(JSON.stringify(s),before);
  s.x=p.x+1.5;assert.match(riverNavigationHint(P,s,course),/to port/);
  s.x=p.x-1.5;assert.match(riverNavigationHint(P,s,course),/to starboard/);
  s.used=[wood.id];s.distance=cargo.d-8;s.x=cargo.x;
  assert.equal(riverNavigationHint(P,s,course),'Cargo 8 m ahead · near your line. Optional pickup.');
  s.used=[wood.id,cargo.id];assert.equal(riverNavigationHint(P,s,course),fallback);
  s.used=[];s.distance=p.d-22.01;s.x=P.riverChannel(s.distance).centre;
  assert.equal(riverNavigationHint(P,s,[wood]),fallback);
  s.distance=p.d+.01;assert.equal(riverNavigationHint(P,s,[wood]),fallback);
 }
 // Exact, deterministic nearest choice independent of canonical course ordering.
 for(let seed=0;seed<32;seed++){
  const course=P.riverObstacles(seed);
  for(const item of course){
   for(const tick of [0,61,277]){
    const p=P.riverObstaclePose(item,tick);
    Object.assign(s,{seed,tick,distance:p.d-6,x:P.riverChannel(p.d-6).centre,used:[]});
    const before=JSON.stringify(s),courseBefore=JSON.stringify(course);
    const hint=riverNavigationHint(P,s,course);
    assert.equal(hint,riverNavigationHint(P,s,[...course].reverse()));
    assert.match(hint,/^(Driftwood|Cargo) /);
    assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify(course),courseBefore);
    s.used=course.map(i=>i.id);assert.equal(riverNavigationHint(P,s,course),fallback);
   }
  }
 }
 Object.assign(s,{distance:100,x:P.riverChannel(100).centre+P.riverChannel(100).halfWidth-.75,used:[]});
 assert.match(riverNavigationHint(P,s,[wood,cargo]),/Bank close on starboard/);
 s.x=P.riverChannel(100).centre-P.riverChannel(100).halfWidth+.75;
 assert.match(riverNavigationHint(P,s,[]),/Bank close on port/);
 Object.assign(s,{distance:711,x:W.berthX,speed:.7});
 assert.match(riverNavigationHint(P,s,[]),/brake to 0.65/);
});

test('river advisory broad phase preserves exhaustive guidance and avoids distant moving-pose work',()=>{
 // Independent exhaustive predecessor: use every actual moving pose before
 // selecting the nearest hazard/cargo, preserving original priority and ties.
 const exhaustive=(s,course)=>{
  if(W.berthStart-s.distance<45)return riverBerthHint(P,s);
  const c=P.riverChannel(s.distance),offset=s.x-c.centre;
  if(c.halfWidth-Math.abs(offset)<=1.2)return 'Bank close on '+(offset<0?'port':'starboard')+' · Steer toward channel centre.';
  let driftwood=null,cargo=null,astern=null;
  const downstream=s.distance>0&&s.speed*Math.cos(s.heading)-c.current<-.05;
  for(const item of course){
   if(s.used.includes(item.id))continue;
   const p=P.riverObstaclePose(item,s.tick),ahead=p.d-s.distance;
   if(downstream&&item.kind==='driftwood'&&ahead<0&&ahead>=-8&&(!astern||ahead>astern.ahead))astern={p,ahead};
   if(ahead<=0)continue;
   if(item.kind==='driftwood'&&ahead<=22&&(!driftwood||ahead<driftwood.ahead))driftwood={p,ahead};
   if(item.kind==='cargo'&&ahead<=12&&(!cargo||ahead<cargo.ahead))cargo={p,ahead};
  }
  const bearing=p=>Math.abs(p.x-s.x)<=1?'near your line':p.x<s.x?'to port':'to starboard';
  if(astern)return 'Driftwood '+Math.ceil(-astern.ahead)+' m astern · '+bearing(astern.p)+'. Current is carrying you back; steer clear or regain upstream drive.';
  if(driftwood)return 'Driftwood '+Math.ceil(driftwood.ahead)+' m ahead · '+bearing(driftwood.p)+'. Keep clear.';
  if(cargo)return 'Cargo '+Math.ceil(cargo.ahead)+' m ahead · '+bearing(cargo.p)+'. Optional pickup.';
  return riverBerthHint(P,s);
 };
 let poses=0,fullPoses=0,checks=0;
 const observed={...P,riverObstaclePose(...args){poses++;return P.riverObstaclePose(...args);}};
 const compare=(state,course)=>{for(const speed of [0,2]){
  const s={...state,speed};
  const before=JSON.stringify(s);
  const c=P.riverChannel(s.distance);
  if(W.berthStart-s.distance>=45&&c.halfWidth-Math.abs(s.x-c.centre)>1.2)
   fullPoses+=course.filter(i=>!s.used.includes(i.id)).length;
  assert.equal(riverNavigationHint(observed,s,course),exhaustive(s,course));
  assert.equal(JSON.stringify(s),before);checks++;
 }};
 for(const seed of [0,1,29,4294967295]){
  const s=P.freshRiver(seed),course=P.riverObstacles(seed);
  for(const tick of [0,61,277,6000]){
   for(let distance=0;distance<=W.length;distance+=3){
    Object.assign(s,{tick,distance,x:P.riverChannel(distance).centre,used:distance%2?[]:course.filter((_,i)=>i%5===0).map(i=>i.id)});
    compare(s,course);
   }
   for(const item of course){
    const p=P.riverObstaclePose(item,tick),range=item.kind==='driftwood'?22:12;
    for(const ahead of [-8.000001,-8,-7.999999,-.000001,0,.000001,range-.000001,range,range+.000001]){
     const distance=p.d-ahead;
     Object.assign(s,{tick,distance,x:P.riverChannel(distance).centre,used:[]});
     compare(s,course);
    }
   }
  }
 }
 // Two overlapping objects and reversed ordering preserve exact tie selection.
 const s=P.freshRiver(3),wood={id:30000,d:65,x:0,radius:.7,kind:'driftwood'};
 const cargo={id:30001,d:65,x:0,radius:.55,kind:'cargo'};
 for(const tick of [0,31,91]){
  const distance=P.riverObstaclePose(wood,tick).d-10;
  Object.assign(s,{tick,distance,x:P.riverChannel(distance).centre});
  compare(s,[wood,cargo]);compare(s,[cargo,wood]);
 }
 assert(checks>6000);
 assert(poses<fullPoses/10,`advisory pose calls ${poses}/${fullPoses}`);
 console.log(`River advisory: ${checks} exact comparisons; moving pose calls ${poses}/${fullPoses}`);
});

test('river hazard transforms reuse the physical tick and stationary cargo without stale recovery visibility',()=>{
 const seed=29,course=P.riverObstacles(seed),wood=course.find(i=>i.kind==='driftwood'),cargo=course.find(i=>i.kind==='cargo');
 const counts={driftwood:0,cargo:0};
 const observed={...P,riverObstaclePose(item,tick){counts[item.kind]++;return P.riverObstaclePose(item,tick);}};
 const scene=new RiverScene(new T.Scene(),observed,seed),s=P.freshRiver(seed);
 const nWood=course.filter(i=>i.kind==='driftwood').length,nCargo=course.length-nWood;
 const check=(tick,used,aspect)=>{
  Object.assign(s,{tick,used:[...used]});
  const before=JSON.stringify(s);
  scene.update(s,aspect);
  assert.equal(JSON.stringify(s),before);
  for(const item of course){
   const p=P.riverObstaclePose(item,tick),mesh=scene.hazards.get(item.id);
   assert.deepEqual(mesh.position.toArray(),[p.x,item.kind==='cargo'?.24:.16,-p.d]);
   assert.equal(mesh.visible,!used.includes(item.id));
  }
 };
 try{
  assert.deepEqual(counts,{driftwood:nWood,cargo:nCargo});
  for(let i=0;i<120;i++)check(0,i%2?[cargo.id]:[],i%2?.48:1);
  assert.deepEqual(counts,{driftwood:nWood,cargo:nCargo});
  check(120,[wood.id,cargo.id],.48);
  check(120,[],.48);
  check(1,[wood.id],1);
  check(0,[],1);
  assert.deepEqual(counts,{driftwood:nWood*4,cargo:nCargo});
 }finally{scene.dispose();}
});

test('river static scenery skips local matrix recomposition without freezing world propagation or moving actors',()=>{
 const parent=new T.Scene(),scene=new RiverScene(parent,P,29),state=P.freshRiver(29),course=P.riverObstacles(29);
 const dynamic=new Set([scene.vessel,...scene.hazards.values()]),staticNodes=[];
 for(const child of scene.root.children)if(!dynamic.has(child))child.traverse(o=>staticNodes.push(o));
 const local=new T.Matrix4(),world=new T.Matrix4();
 let staticCalls=0;
 try{
  assert(staticNodes.length>50);
  for(const o of staticNodes){
   assert.equal(o.matrixAutoUpdate,false);
   assert.equal(o.matrixWorldAutoUpdate,true);
   const update=o.updateMatrix.bind(o);
   o.updateMatrix=()=>{staticCalls++;update();};
  }
  for(const o of dynamic)assert.equal(o.matrixAutoUpdate,true);
  for(let i=0;i<120;i++){
   if(i<60)for(let j=0;j<4;j++)P.stepRiver(state,{steer:Math.sin(i*.04)*.3,throttle:.8},course);
   if(i===75)Object.assign(state,{tick:500,distance:350,x:P.riverChannel(350).centre,used:[course[0].id]});
   if(i===90)Object.assign(state,{tick:500,distance:711,x:W.berthX,used:[]});
   if(i===100)Object.assign(state,P.freshRiver(29));
   if(i===110){scene.root.position.set(3,1,-4);scene.root.rotation.y=.15;}
   const saved=JSON.stringify(state);
   scene.update(state,i%2?.48:1.6);
   parent.updateMatrixWorld(true);
   assert.equal(JSON.stringify(state),saved);
   for(const o of staticNodes){
    local.compose(o.position,o.quaternion,o.scale);
    world.multiplyMatrices(o.parent.matrixWorld,local);
    assert.deepEqual(o.matrix.toArray(),local.toArray());
    assert.deepEqual(o.matrixWorld.toArray(),world.toArray());
   }
   assert.equal(scene.vessel.position.x,state.x);
   assert.equal(scene.vessel.position.z,-state.distance);
   for(const item of course){
    const o=scene.hazards.get(item.id),p=P.riverObstaclePose(item,state.tick);
    assert.equal(o.position.x,p.x);assert.equal(o.position.z,-p.d);
    assert.equal(o.visible,!state.used.includes(item.id));
   }
  }
  assert.equal(staticCalls,0,'static local matrices must not be recomposed each frame');
 }finally{scene.dispose();}
});

test('berth approach warns before the actual braking distance and preserves physical docking',()=>{
 const late={...P.freshRiver(29),distance:W.berthStart,x:W.berthX,speed:10.5};
 for(let i=0;i<300&&late.speed>0&&late.mode==='running';i++)P.stepRiver(late,{steer:0,throttle:-1},[]);
 assert(late.distance>W.berthEnd,'waiting until the berth at full power is too late');
 assert.match(riverBerthHint(P,{...P.freshRiver(29),distance:700,x:W.berthX,speed:10.5}),/Brake now/);
 assert.match(riverBerthHint(P,{...P.freshRiver(29),distance:707,x:W.berthX,speed:0}),/gentle power to enter/);
 let bounds=0,docked=0,minMargin=Infinity,minCue=Infinity,maxCue=-Infinity;
 for(const distance of [666,680,690,700,705,709])for(const speed of [0,.5,1,2,4,6,8,10.5])for(const heading of [-.1,0,.1]){
  const s={...P.freshRiver(29),distance,x:W.berthX,speed,heading},lead=P.riverBerthBrakingLead(speed);
  for(let i=0;i<90;i++)P.stepRiver(s,{steer:0,throttle:1},[]);
  for(let i=0;i<300&&s.speed>0&&s.mode==='running';i++)P.stepRiver(s,{steer:0,throttle:-1},[]);
  const margin=lead-(s.distance-distance);
  assert(margin>=-1e-6,'braking lead must bound the simulated forward distance');minMargin=Math.min(minMargin,margin);bounds++;
 }
 for(const speed of [1,3,6,8,10.5])for(const delay of [0,30,60,90]){
  const s={...P.freshRiver(29),distance:690,x:W.berthX,speed};
  // Test input models a player keeping alignment; the game has no auto helm.
  const input=throttle=>P.stepRiver(s,{steer:Math.max(-.1,Math.min(.1,(W.berthX-s.x)*.9-s.vx*.4)),throttle},[]);
  for(let i=0;i<10000&&s.distance<W.berthStart&&!riverBerthHint(P,s).includes('Brake now');i++)input(1);
  assert(s.distance<W.berthStart);assert.match(riverBerthHint(P,s),/Brake now/);
  minCue=Math.min(minCue,s.distance);maxCue=Math.max(maxCue,s.distance);
  for(let i=0;i<delay;i++)input(1);
  for(let i=0;i<300&&s.speed>0&&s.mode==='running';i++)input(-1);
  assert(s.distance<=W.berthEnd&&s.mode!=='lost');
  for(let i=0;i<5000&&s.distance<W.berthStart+.05;i++)input(.055);
  for(let i=0;i<400&&s.mode==='running';i++)P.stepRiver(s,{steer:0,throttle:0},[]);
  assert.equal(s.mode,'docked',JSON.stringify(s));assert.equal(s.berthTicks,W.dwellTicks);assert.equal(s.hull,3);docked++;
 }
 console.log(JSON.stringify({bounds,docked,minMargin,minCue,maxCue,lateDistance:late.distance}));
});

test('fixed berth creep permits precise powered approach without granting docking dwell',()=>{
 let completed=0;
 for(const distance of [702,704,706,708,709.9])for(const offset of [-.15,0,.15])for(const initialSpeed of [0,.25,.65]){
  const s={...P.freshRiver(29),distance,x:W.berthX+offset,speed:initialSpeed};
  // Hold ordinary low power, keeping alignment through normal player input.
  for(let i=0;i<6000&&s.distance<W.berthStart+.05;i++){
   P.stepRiver(s,{steer:Math.max(-.1,Math.min(.1,(W.berthX-s.x)*.9-s.vx*.4)),throttle:RIVER_BERTH_CREEP},[]);
   assert(s.speed<=.65+1e-9);assert.equal(s.berthTicks,0);
  }
  assert(s.distance>=W.berthStart&&s.distance<W.berthEnd);assert.equal(s.hull,3);assert.equal(s.mode,'running');
  // Even perfect alignment while still holding creep cannot earn dwell.
  for(let i=0;i<W.dwellTicks;i++)P.stepRiver(s,{steer:0,throttle:RIVER_BERTH_CREEP},[]);
  assert.equal(s.mode,'running');assert.equal(s.berthTicks,0);
  for(let i=0;i<W.dwellTicks+120&&s.mode==='running';i++)P.stepRiver(s,{steer:0,throttle:0},[]);
  assert.equal(s.mode,'docked',JSON.stringify(s));assert.equal(s.berthTicks,W.dwellTicks);assert.equal(s.hull,3);completed++;
 }
 assert.equal(completed,45);
});

test('river scene cleanup attempts every owned resource and preserves the first failure',()=>{
 const names=['hero','scene','bank0','bank1','marker0','marker1','geo0','geo1','mat0','mat1'];
 for(const failures of [[],...names.map(n=>[n]),['hero','geo0','mat1'],['scene','bank1','marker0'],['mat0','mat1']]){
  const seen=[],faults=new Map(failures.map(n=>[n,Error(n)]));
  const operation=n=>()=>{seen.push(n);if(faults.has(n))throw faults.get(n);};
  const resource=n=>({dispose:operation(n)});
  const owner={dead:false,hero:resource('hero'),scene:{remove:operation('scene')},root:{},
   bankBatches:[resource('bank0'),resource('bank1')],markerBatches:[resource('marker0'),resource('marker1')],
   geometries:new Set([resource('geo0'),resource('geo1')]),materials:new Set([resource('mat0'),resource('mat1')]),
   hazards:new Map([[1,{}]]),strips:[{}]};
  const dispose=()=>RiverScene.prototype.dispose.call(owner);
  if(failures.length)assert.throws(dispose,e=>e===faults.get(names.find(n=>faults.has(n))));
  else dispose();
  assert.deepEqual(seen,names);
  assert.equal(owner.dead,true);
  for(const collection of [owner.bankBatches,owner.markerBatches,owner.strips])assert.equal(collection.length,0);
  for(const collection of [owner.geometries,owner.materials,owner.hazards])assert.equal(collection.size,0);
  dispose();assert.deepEqual(seen,names,'retired resources must not be disposed a second time');
 }
});

test('a throwing Three.js disposal listener cannot strand the rest of the actual river scene',()=>{
 const parent=new T.Scene(),scene=new RiverScene(parent,P,29),root=scene.root;
 const resources=[...scene.bankBatches,...scene.markerBatches,...scene.geometries,...scene.materials];
 const observed=new Map(resources.map(r=>[r,0]));
 const failure=Error('river geometry disposal listener');
 const target=[...scene.geometries][0];
 for(const r of resources)r.addEventListener('dispose',()=>{observed.set(r,observed.get(r)+1);});
 target.addEventListener('dispose',()=>{throw failure;});
 assert.throws(()=>scene.dispose(),e=>e===failure);
 assert.equal(root.parent,null);
 assert.equal(scene.dead,true);
 assert.equal(scene.geometries.size+scene.materials.size+scene.hazards.size,0);
 assert.equal(scene.bankBatches.length+scene.markerBatches.length+scene.strips.length,0);
 for(const count of observed.values())assert.equal(count,1);
 scene.dispose();
 for(const count of observed.values())assert.equal(count,1);
});

test('a failed river constructor removes its partial root and retires resources before returning ownership',()=>{
 const fail=Error('river initialization failure');
 const originalAdd=T.Scene.prototype.add;
 const attach=new T.Scene();
 attach.add=function(...nodes){originalAdd.apply(this,nodes);throw fail;};
 assert.throws(()=>new RiverScene(attach,P,29),e=>e===fail);
 assert.equal(attach.children.length,0);
 const geo=T.BufferGeometry.prototype,mat=T.Material.prototype,inst=T.InstancedMesh.prototype;
 const owners=[geo,mat,inst],original=owners.map(o=>o.dispose);
 const seen=new Map();
 try{
  owners.forEach((o,i)=>{o.dispose=function(...args){
   seen.set(this,(seen.get(this)||0)+1);
   return original[i].apply(this,args);
  };});
  const early=new T.Scene();
  assert.throws(()=>new RiverScene(early,{...P,riverChannel(){throw fail;}},29),e=>e===fail);
  assert.equal(early.children.length,0);
  assert.equal(seen.size,8,'two staging geometries and six materials must already be owned');
  assert([...seen.values()].every(n=>n===1));
  seen.clear();
  const normalParent=new T.Scene(),normal=new RiverScene(normalParent,P,29);
  normal.dispose();
  const normalCount=seen.size;
  assert(normalCount>8);
  assert([...seen.values()].every(n=>n===1));
  seen.clear();
  const late=new T.Scene();
  assert.throws(()=>new RiverScene(late,{...P,freshRiver(){throw fail;}},29),e=>e===fail);
  assert.equal(late.children.length,0);
  assert.equal(seen.size,normalCount);
  assert([...seen.values()].every(n=>n===1));
  // A cleanup failure may not replace the original initialization exception.
  seen.clear();
  geo.dispose=function(...args){
   seen.set(this,(seen.get(this)||0)+1);
   original[0].apply(this,args);
   throw Error('injected disposal failure');
  };
  const failedCleanup=new T.Scene();
  assert.throws(()=>new RiverScene(failedCleanup,{...P,riverChannel(){throw fail;}},29),e=>e===fail);
  assert.equal(failedCleanup.children.length,0);
  assert.equal(seen.size,8);
  assert([...seen.values()].every(n=>n===1));
 }finally{owners.forEach((o,i)=>{o.dispose=original[i];});}
});

test('berth approach aligns before suggesting power and retains the urgent braking cue',()=>{
 let checks=0;
 for(const distance of [666,680,690,702,707,709.99])for(const dx of [-1.25,-.55001,-.2,0,.2,.55001,1.25])
  for(const vx of [-.351,0,.351])for(const heading of [-.181,0,.181])for(const speed of [0,.5,.65,1,6,10.5]){
   const s={...P.freshRiver(29),distance,x:W.berthX+dx,vx,heading,speed};
   const before=JSON.stringify(s),hint=riverBerthHint(P,s);
   const brake=speed>.65&&distance+P.riverBerthBrakingLead(speed)>=(W.berthStart+W.berthEnd)/2;
   if(brake)assert.match(hint,/Brake now/);
   else if(Math.abs(s.x-W.berthX)>.55)assert.match(hint,dx<0?/steer starboard/:/steer port/);
   else if(Math.abs(vx)>.35)assert.match(hint,/settle sideways drift/);
   else if(Math.abs(heading)>.18)assert.match(hint,/straighten the boat/);
   else if(speed<=.65&&W.berthStart-distance<=8)assert.match(hint,/gentle power to enter/);
   else assert.match(hint,/prepare to brake/);
   if(!brake&&(Math.abs(s.x-W.berthX)>.55||Math.abs(vx)>.35||Math.abs(heading)>.18))assert(!hint.includes('gentle power to enter'));
   assert.equal(P.riverBerthReadiness(s),'approach');assert.equal(JSON.stringify(s),before);checks++;
 }
 assert.equal(checks,2268);
});

test('berth HUD distinguishes approach, marked water and overshoot at the physical boundaries',()=>{
 for(const [distance,label] of [[0,null],[W.berthStart-45,null],[W.berthStart-1,'1.0 m ahead'],[W.berthStart,'inside marked area'],[(W.berthStart+W.berthEnd)/2,'inside marked area'],[W.berthEnd,'inside marked area'],[W.berthEnd+.5,'missed by 0.5 m'],[W.length,'missed by 2.0 m']]){
  const s={...P.freshRiver(29),distance,x:W.berthX},before=JSON.stringify(s),h=riverHelmReadout(P,s);
  assert.equal(h.berthDistanceLabel,label);assert.equal(h.remaining,Math.max(0,W.berthStart-distance));assert.equal(JSON.stringify(s),before);
 }
});

test('misaligned berth approaches can correct with ordinary rudder and creep before earning physical dwell',()=>{
 let docked=0;
 for(const distance of [707,708.5,709.5])for(const offset of [-1.1,-.7,.7,1.1])for(const initialSpeed of [0,.5]){
  let s={...P.freshRiver(29),distance,x:W.berthX+offset,speed:initialSpeed},aligned=false,recovered=false;
  assert(P.restoreRiver(s),'The isolated approach fixture must start inside the physical banks');
  // A controlled physics fixture follows the visible instructions; it is
  // not a saved journey, browser input, native acceptance or a game feature.
  for(let i=0;i<6000&&s.mode==='running';i++){
   const hint=riverBerthHint(P,s);
   let steer=0,throttle=0;
   if(hint.includes('steer starboard')){steer=.65;throttle=-1;}
   else if(hint.includes('steer port')){steer=-.65;throttle=-1;}
   else if(hint.includes('Release rudder')||hint.includes('Brake now'))throttle=-1;
   else if(hint.includes('gentle power to enter')){
    assert(Math.abs(s.x-W.berthX)<=.55);assert(Math.abs(s.vx)<=.35);assert(Math.abs(s.heading)<=.18);
    aligned=true;throttle=RIVER_BERTH_CREEP;
    if(!recovered){const restored=P.restoreRiver(s);assert(restored);P.resumeRiver(restored);assert.deepEqual(restored,s);s=restored;recovered=true;}
   }
   P.stepRiver(s,{steer,throttle},[]);
  }
  assert(aligned&&recovered,'Approach must align and restore before entry');
  assert.equal(s.mode,'docked',JSON.stringify(s));assert.equal(s.berthTicks,W.dwellTicks);assert.equal(s.hull,3,JSON.stringify({distance,offset,initialSpeed,state:s}));docked++;
 }
 assert.equal(docked,24);
});

test('river unchanged sub-step draws reuse vessel setters and used-ID visibility without stale recovery',()=>{
 const scene=new RiverScene(new T.Scene(),P,29),s=P.freshRiver(29),course=P.riverObstacles(29);
 const counts={position:0,rotation:0,visibility:0};
 for(const name of ['position','rotation']){
  const transform=scene.vessel[name],set=transform.set.bind(transform);
  transform.set=(...args)=>{counts[name]++;return set(...args);};
 }
 for(const mesh of scene.hazards.values()){
  let visible=mesh.visible;
  Object.defineProperty(mesh,'visible',{configurable:true,get:()=>visible,set:value=>{counts.visibility++;visible=value;}});
 }
 const check=()=>{
  const before=JSON.stringify(s);scene.update(s,.48);assert.equal(JSON.stringify(s),before);
  assert.equal(scene.vessel.position.x,s.x);assert.equal(scene.vessel.position.z,-s.distance);
  assert.equal(scene.vessel.rotation.y,-s.heading);
  for(const item of course){
   const mesh=scene.hazards.get(item.id),pose=P.riverObstaclePose(item,s.tick);
   assert.deepEqual(mesh.position.toArray(),[pose.x,item.kind==='cargo'?.24:.16,-pose.d]);
   assert.equal(mesh.visible,!s.used.includes(item.id));
  }
 };
 try{
  for(let i=0;i<120;i++){s.used=[...s.used];check();}
  assert.deepEqual(counts,{position:0,rotation:0,visibility:0});
  Object.assign(s,{tick:120,x:1,distance:12,heading:.1,used:[course[0].id]});check();
  assert.deepEqual(counts,{position:1,rotation:1,visibility:course.length});
  for(let i=0;i<120;i++){s.used=[...s.used];check();}
  assert.deepEqual(counts,{position:1,rotation:1,visibility:course.length});
  // Same tick, same array identity and length, different content: visibility
  // must reflect the replaced checkpoint, not the prior snapshot.
  s.used[0]=course[1].id;check();
  assert.equal(counts.visibility,course.length*2);
  // Rewind and recover a different pose; all visible transforms stay exact.
  Object.assign(s,{tick:0,x:0,distance:0,heading:0,used:[]});check();
  assert.deepEqual(counts,{position:2,rotation:2,visibility:course.length*3});
 }finally{scene.dispose();}
});

test('river guidance gives early lateral drift warnings without changing the physical helm',()=>{
 let traces=0;
 for(const seed of [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15])for(const direction of [-1,1]){
  const state=P.freshRiver(seed),course=P.riverObstacles(seed),side=direction<0?'port':'starboard';
  let driftWarning=null,closeWarning=null,contact=null;
  for(let i=0;i<2000&&state.mode==='running';i++){
   const before=JSON.stringify(state),hint=riverNavigationHint(P,state,course);
   assert.equal(JSON.stringify(state),before,'advice must not drive the boat');
   if(hint.startsWith('Drifting toward ')){
    assert.equal(hint,'Drifting toward '+side+' bank · Steer toward channel centre.');
    if(driftWarning===null)driftWarning=state.tick;
   }
   if(hint.startsWith('Bank close on ')&&closeWarning===null)closeWarning=state.tick;
   const hull=state.hull;
   P.stepRiver(state,{steer:direction,throttle:1},course);
   if(state.hull<hull){contact=state.tick;break;}
  }
  assert(driftWarning!==null&&closeWarning!==null&&contact!==null,'Expected earned physical bank approach and contact');
  assert((closeWarning-driftWarning)*W.step>=.5,'Drift cue should precede the close-bank cue');
  assert((contact-driftWarning)*W.step>=.75,'Provide a useful reaction interval in this held-rudder trace');
  traces++;
 }
 assert.equal(traces,32);
 const s=P.freshRiver(29),distance=100,c=P.riverChannel(distance);
 for(const direction of [-1,1]){
  Object.assign(s,{distance,x:c.centre+direction*(c.halfWidth-1.5),vx:direction*2,speed:4,heading:0});
  assert.match(riverNavigationHint(P,s,[]),/^Drifting toward /);
  s.vx=-direction*2;assert.doesNotMatch(riverNavigationHint(P,s,[]),/^Drifting toward /);
  s.vx=0;assert.equal(riverNavigationHint(P,s,[]),riverBerthHint(P,s));
  s.x=c.centre+direction*(c.halfWidth-.75);
  assert.match(riverNavigationHint(P,s,[]),/^Bank close on /);
 }
 Object.assign(s,{distance:711,x:W.berthX,speed:.7,vx:2});
 assert.match(riverNavigationHint(P,s,[]),/brake to 0.65/,'Actual berth guidance retains priority');
});


test('river lifecycle and voyage toggle faults pause, request exact checkpoint and retire the surface',()=>{
 // Actual production callbacks in controlled event/renderer fixtures, not
 // integrated gameplay or durable storage verification.
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 const recovery=source.slice(source.indexOf(' const failGraphics=error=>'),source.indexOf(' // Visibility may change'));
 const activity=source.slice(source.indexOf('  const syncActivity=()=>'),source.indexOf("  listen(renderer.domElement,'webglcontextlost'"));
 const toggle=source.split('\n').find(line=>line.startsWith("  listen(toggle,'click',"));
 const factory=new Function('fault','startActive','startRunning',`
  let dead=false,recovering=false,active=startActive,nativeActive=true,focused=startActive,pageHidden=false;
  let last=9,saveAt=0,pressure=[],remaining=true;
  const window={},document={hidden:false},toggle={},handlers=new Map(),calls=[],messages=[],saved=[];
  const pose={seed:29,tick:123,distance:711,used:[42],mode:startRunning?'running':'paused'};
  const hit=name=>{calls.push(name);if(name===fault&&remaining){remaining=false;throw Error(name);}};
  const session={get mode(){return pose.mode;},setActive(value){hit('activity');if(!value)pose.mode='paused';},pause(){hit('pause');pose.mode='paused';},resume(){hit('resume');pose.mode='running';return true;},snapshot(){return {...pose,used:[...pose.used]};}};
  const frameLoop={setActive(){hit('frame');}},clear=()=>hit('clear'),checkpoint=()=>{hit('save');saved.push(session.snapshot());};
  const stop=reason=>{clear();session.pause(reason);checkpoint();},updateHud=()=>hit('hud');
  const performance={now:()=>99},console={error(){hit('log');}},options={onError:message=>messages.push(message)};
  const retire=operation=>{try{operation();}finally{dead=true;calls.push('dispose');}};
  const listen=(_target,name,fn)=>handlers.set(name,fn);
  ${recovery}
  ${toggle}
  ${activity}
  return {calls,messages,saved,pose,fire(name,event={}){handlers.get(name)(event);},hide(){document.hidden=true;},get dead(){return dead;}};
 `);
 const cases=[
  ['blur',true,true,{}],['visibilitychange',true,true,{}],['madger-native-lifecycle',true,true,{detail:{active:false}}],['pagehide',true,true,{}],['focus',false,false,{}],['click',true,true,{isTrusted:true}],['click',true,false,{isTrusted:true}]
 ];
 for(const [name,active,running,event] of cases){
  const faults=name==='click'?(running?['clear','pause','save','hud']:['resume','clear','save','hud']):['frame','activity','clear','hud',...(active?['save']:[])];
  for(const fault of faults){
   const h=factory(fault,active,running);if(name==='visibilitychange')h.hide();
   h.fire(name,event);
   assert.equal(h.dead,true,name+' '+fault);
   assert.equal(h.pose.mode,'paused');
   assert.equal(h.messages.length,1);
   assert.match(h.messages[0],/Confirm the save/);
   assert.deepEqual(h.saved.at(-1),h.pose);
   const calls=h.calls.length;h.fire(name,event);assert.equal(h.calls.length,calls,'retired callback must be inert');
  }
 }
 const normal=factory(null,true,true);normal.fire('blur');normal.fire('blur');
 assert.equal(normal.dead,false);assert.equal(normal.saved.length,1);assert.equal(normal.pose.mode,'paused');
});


test('river input and teardown faults cannot leave propulsion active or skip the exact checkpoint',()=>{
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 for(const kind of ["button-down","button-up","button-cancel","button-lost","button-move","helm-down","helm-move","helm-up","helm-cancel","helm-lost","key-down","key-up","focus-in","shortcut","dispose","abort"])exerciseRiverFrameFailure(source,'input-fault-'+kind,assert);
});

// Controlled event/renderer fixtures: no browser or durable storage claim.
for(const kind of ["stale-abort","dispose-abort","abort-dispose","dispose-observers","context-fault","context-normal"])test('river retirement is single-owner: '+kind,()=>{
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 exerciseRiverFrameFailure(source,'retirement-'+kind,assert);
});

// Checkpoint delivery can synchronously reenter the profile/surface owner.
for(const kind of ["start-retire","pause-retire","lifecycle-retire","save-block-retire","dock-retire","periodic-retire","periodic-pause"])test('river checkpoint owner change: '+kind,()=>{
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 exerciseRiverFrameFailure(source,'checkpoint-owner-'+kind,assert);
});

test('separate stationary lifecycle checkpoints are not suppressed by synchronous delivery ownership',()=>{
 const source=readFileSync(new URL('../public/blackroot/river-voyage.mjs',import.meta.url),'utf8');
 exerciseRiverFrameFailure(source,'independent-stationary-checkpoints',assert);
});

test('river helm distinguishes through-water speed from signed net drive and preserves hazard/berth advice',()=>{
 const s={...P.freshRiver(29),distance:160,heading:.3};
 s.x=P.riverChannel(s.distance).centre;
 const current=P.riverChannel(s.distance).current;
 for(const [net,label] of [[-.6,'0.6 m/s downstream'],[0,'balanced'],[.6,'0.6 m/s upstream']]){
  s.speed=(current+net)/Math.cos(s.heading);
  const before=JSON.stringify(s),readout=riverHelmReadout(P,s);
  assert(Math.abs(readout.netDrive-net)<1e-9);
  assert.equal(readout.driveLabel,label);
  const hint=riverNavigationHint(P,s,[]);
  if(net<=.05)assert.match(hint,/Current is matching or exceeding your drive/);
  else assert.match(hint,/Use the helm/);
  assert.equal(JSON.stringify(s),before);
 }
 // At the origin the clamp can keep the vessel stationary despite negative
 // potential drive. The label deliberately describes drive, not measured motion.
 Object.assign(s,P.freshRiver(29));
 assert.match(riverHelmReadout(P,s).driveLabel,/downstream/);
 assert.match(riverNavigationHint(P,s,[]),/Hold throttle/);
 Object.assign(s,{distance:160,x:P.riverChannel(160).centre,speed:.2,heading:0});
 assert.match(riverNavigationHint(P,s,[{id:999,d:170,x:s.x,radius:.7,kind:'driftwood'}]),/^Driftwood /);
 Object.assign(s,{distance:715,x:W.berthX,speed:.2});
 assert.match(riverNavigationHint(P,s,[]),/Berth dwell/);
});


test('downstream drift warns about a real trailing obstacle before a preventable collision',()=>{
 // Isolated physics fixtures, not an earned save or automated game feature.
 // The same physical moving obstacle is used by both guidance and collision.
 for(let seed=0;seed<32;seed++){
  const item=P.riverObstacles(seed)[0],p=P.riverObstaclePose(item,0);
  const initial={...P.freshRiver(seed),distance:p.d+3,x:p.x};
  const s={...initial,used:[]},safe={...initial,used:[]},before=JSON.stringify(s);
  assert.match(riverNavigationHint(P,s,[item]),/^Driftwood 3 m astern · near your line/);
  assert.equal(JSON.stringify(s),before);
  let firstHit=-1;
  for(let i=0;i<600;i++){
   P.stepRiver(s,{steer:0,throttle:0},[item]);
   // A quarter-second response with the existing physical throttle.
   P.stepRiver(safe,{steer:0,throttle:i<30?0:1},[item]);
   if(firstHit<0&&s.hull<3)firstHit=i+1;
  }
  assert(firstHit>=120,'cue precedes the isolated collision by at least one second');
  assert.equal(safe.hull,3);assert(!safe.used.includes(item.id));
  assert(safe.distance>initial.distance);
 }
});

test('astern guidance retains bank and docking priority and excludes spent or distant objects',()=>{
 const s=P.freshRiver(29);
 for(const seed of [0,1,2,29,42,4294967295])for(const item of P.riverObstacles(seed).filter(x=>x.kind==='driftwood'))for(const tick of [0,61,277,6000]){
  const p=P.riverObstaclePose(item,tick);
  Object.assign(s,{seed,tick,distance:p.d+6,x:P.riverChannel(p.d+6).centre,speed:0,used:[]});
  const before=JSON.stringify(s),course=[item];
  assert.match(riverNavigationHint(P,s,course),/^Driftwood [67] m astern/);
  assert.equal(JSON.stringify(s),before);
  s.speed=2;assert.doesNotMatch(riverNavigationHint(P,s,course),/astern/);
  s.speed=0;s.used=[item.id];assert.doesNotMatch(riverNavigationHint(P,s,course),/astern/);
  s.used=[];s.distance=p.d+8.001;assert.doesNotMatch(riverNavigationHint(P,s,course),/astern/);
  s.distance=p.d+6;const c=P.riverChannel(s.distance);s.x=c.centre+c.halfWidth-.75;
  assert.match(riverNavigationHint(P,s,course),/^Bank close/);
 }
 const wood={id:30000,d:65,x:0,radius:.7,kind:'driftwood'};
 const farther={id:30002,d:62,x:2,radius:.7,kind:'driftwood'};
 const ahead={id:30004,d:76,x:0,radius:.7,kind:'driftwood'};
 Object.assign(s,{tick:0,distance:68,x:0,speed:0,used:[]});
 const expected=riverNavigationHint(P,s,[wood]);
 assert.match(expected,/astern/);
 assert.equal(riverNavigationHint(P,s,[farther,ahead,wood]),expected);
 assert.equal(riverNavigationHint(P,s,[wood,ahead,farther]),expected);
 Object.assign(s,{distance:715,x:W.berthX,speed:.2});
 assert.match(riverNavigationHint(P,s,[{...wood,d:713}]),/Berth dwell/);
});

test('wake follows through-water speed, heading and rewind without changing the course or promoting calm effects',()=>{
 const normal=new RiverScene(new T.Scene(),P,19),calm=new RiverScene(new T.Scene(),P,19,{calm:true});
 try{
  const shader={uniforms:{},vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};
  normal.channel.material.onBeforeCompile(shader);
  const hull=shader.uniforms.uRiverHull.value;
  assert.match(shader.fragmentShader,/float wakeLine/);
  assert.equal(normal.channel.material,normal.spawnWater.material);
  const poses=[[80,.3,-.18,0],[33,-.28,.22,10.5],[65,.8,-.35,4.5],[33,-.28,.22,10.5]];
  for(const [distance,x,heading,speed] of poses){
   const s=Object.freeze({...P.freshRiver(19),distance,x,heading,speed,tick:8400,mode:'paused'});
   normal.update(s,.5);calm.update(s,.5);
   assert.equal(hull,normal.waterHull.value);
   assert.deepEqual(hull.toArray(),[x,-distance,heading,Math.min(1,speed/9)]);
   assert.deepEqual(calm.waterHull.value.toArray(),[x,-distance,heading,0]);
   assert.deepEqual(normal.vessel.position.toArray().filter((_,i)=>i!==1),[x,-distance]);
  }
 }finally{normal.dispose();calm.dispose();}
});
test('pickup and damage silhouettes retain one mesh apiece and separate reusable surface shaders',()=>{
 const scene=new RiverScene(new T.Scene(),P,19);
 try{
  const byKind=new Map();
  for(const item of scene.course){
   const m=scene.hazards.get(item.id);
   assert(m.isMesh&&m.children.length===0);
   if(byKind.has(item.kind))assert.equal(m.material,byKind.get(item.kind));
   byKind.set(item.kind,m.material);
  }
  assert.equal(byKind.size,2);
  assert.notEqual(byKind.get('driftwood').customProgramCacheKey(),byKind.get('cargo').customProgramCacheKey());
  for(const [kind,mat] of byKind){
   const shader={vertexShader:'#include <begin_vertex>',fragmentShader:'#include <color_fragment>'};
   mat.onBeforeCompile(shader);
   assert.match(shader.vertexShader,/vTimber=position/);
   assert.match(shader.fragmentShader,kind==='driftwood'?/endRing/:/strap/);
   assert(scene.materials.has(mat));
  }
 }finally{scene.dispose();}
});

test('river vegetation replaces primitive cones and crowns without increasing triangle budgets',()=>{
 const old=[new T.ConeGeometry(.15,1,5),new T.IcosahedronGeometry(1,1)];
 const fresh=[riverReedGeometry(),riverCanopyGeometry()],repeat=[riverReedGeometry(),riverCanopyGeometry()];
 const count=g=>(g.index?.count??g.attributes.position.count)/3;
 try{
  for(let j=0;j<fresh.length;j++){
   const g=fresh[j],{position,normal,color}=g.attributes;
   assert(count(g)<=count(old[j]));assert.equal(position.count,normal.count);assert.equal(position.count,color.count);
   for(const name of ['position','normal','color'])assert.deepEqual(g.attributes[name].array,repeat[j].attributes[name].array);
   assert(new Set(color.array).size>5);
   for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    assert([x,y,z].every(Number.isFinite));
    assert(j===0?Math.hypot(x,z)<=.150001&&Math.abs(y)<=.500001:Math.max(Math.abs(x),Math.abs(y),Math.abs(z))<=1.000001);
    assert(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5);
   }
  }
 }finally{for(const g of [...old,...fresh,...repeat])g.dispose();}
});

test('authored river plants use the existing shared batches and stay clear of the water and berth',()=>{
 const vertex=new T.Vector3(),matrix=new T.Matrix4();let checked=0;
 for(const seed of [1,42,97]){
  const scene=new RiverScene(new T.Scene(),P,seed),shared=new Map();
  try{
   for(const batch of scene.bankBatches){
    const kind=batch.name.split('_')[1];if(kind==='TRUNKS')continue;
    assert(batch.material.vertexColors);
    if(shared.has(kind))assert.equal(batch.geometry,shared.get(kind));else shared.set(kind,batch.geometry);
    const position=batch.geometry.attributes.position;
    for(let i=0;i<batch.count;i++){
     batch.getMatrixAt(i,matrix);
     for(let j=0;j<position.count;j++){
      vertex.fromBufferAttribute(position,j).applyMatrix4(matrix);const d=-vertex.z,channel=P.riverChannel(d);
      assert(Math.abs(vertex.x-channel.centre)>channel.halfWidth);assert(d<W.berthStart);checked++;
     }
    }
   }
   assert.equal(shared.size,2);
  }finally{scene.dispose();}
 }
 assert(checked>10000);
});
