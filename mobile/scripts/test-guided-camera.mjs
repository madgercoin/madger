import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from '../public/blackroot/vendor/build/three.module.js';
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';
import {buildRavine} from '../public/blackroot/root-ravine.mjs';

// Execute the shipped mount, tick and input code. Only the browser shell and
// GPU submission are replaced. No changes to the course, pose or camera.
test('mounted crossing keeps Madger in view from the guide house to the east ridge',()=>{
 const source=readFileSync(new URL('../public/blackroot/guided-crossing.mjs',import.meta.url),'utf8');
 const body=source.replace(/^import .*;$/gm,'').replace(/^export /gm,'');
 class Element extends EventTarget{
  children=[];style={};clientWidth=390;clientHeight=844;
  append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n);}}
  remove(){this.parent.children=this.parent.children.filter(c=>c!==this);}
  replaceChildren(){this.children=[];}
  setAttribute(){}
  setPointerCapture(){}
  find(text){return (text instanceof RegExp?text.test(this.textContent):this.textContent===text)?this:this.children.map(n=>n.find(text)).find(Boolean);}
 }
 const document=new EventTarget(),window=new EventTarget(),host=new Element();
 document.createElement=()=>new Element();
 let scene,camera,queued,draws=0,disposed=0,lost=0,exits=0,now=0;
 class Renderer {
  domElement=new Element();
  setPixelRatio(){}
  setSize(){}
  render(s,c){scene=s;camera=c;draws++;s.updateMatrixWorld(true);c.updateMatrixWorld(true);}
  dispose(){disposed++;}
  forceContextLoss(){lost++;}
 }
 const mount=new Function('T','MadgerHero','buildRavine','window','document','requestAnimationFrame','cancelAnimationFrame',
  body+'\nreturn mountCrossing;')({...THREE,WebGLRenderer:Renderer},MadgerHero,buildRavine,window,document,
   fn=>{queued=fn;return 1;},()=>{queued=null;});
 const release=mount(host,3,false,()=>{exits++;});
 const advance=()=>{assert(queued,'Missing frame callback');queued(now+=1000/30);assert.equal(exits,0,'Mount failed during drawing');};
 const click=text=>{const button=host.find(text);assert(button,'Missing '+text);button.dispatchEvent(new Event('click'));};
 const key=(down,key,code)=>window.dispatchEvent(Object.assign(new Event(down?'keydown':'keyup'),{key,code}));
 const ray=new THREE.Raycaster(),segment=new THREE.Box3(),target=new THREE.Vector3();
 let checks=0;
 try{
  advance();
  const hero=scene.getObjectByName('MADGER_AUTHORED_3D_RIG');
  const forest=scene.getObjectByName('Walking Root Crossing');
  assert(hero&&forest);
  const bounds=forest.children.map(mesh=>[mesh,new THREE.Box3().setFromObject(mesh)]);
  function visible(){
   // Three lines through the rear silhouette, including the upper crown.
   for(const [x,y] of [[0,1.1],[.28,1.8],[-.28,1.8]]){
    target.set(x,y,0).applyMatrix4(hero.matrixWorld);
    const projected=target.clone().project(camera);
    const place='Hero '+hero.position.toArray().map(n=>n.toFixed(2)).join(', ');
    assert(Math.abs(projected.x)<1&&Math.abs(projected.y)<1&&Math.abs(projected.z)<1,place+' left the portrait view');
    segment.setFromPoints([camera.position,target]);
    ray.set(camera.position,target.clone().sub(camera.position).normalize());
    ray.near=camera.near;ray.far=target.distanceTo(camera.position)-.1;
    for(const [mesh,box] of bounds){
     if(!segment.intersectsBox(box)||!ray.ray.intersectsBox(box))continue;
     const hit=ray.intersectObject(mesh,false)[0];
     assert(!hit,place+' hidden by '+mesh.name+' at '+hit?.distance+' m');
    }
    checks++;
   }
  }
  visible();
  click('North');advance();visible();click('Review crossing');advance();visible();
  for(const steer of [0,-1,1]){
   assert(hero.position.distanceTo(new THREE.Vector3(-10,.008,-38.4))<1e-5);
   visible();click('South');advance();
   if(!steer){
    const pos=hero.position.clone(),before=draws;
    window.dispatchEvent(new Event('blur'));advance();assert.equal(draws,before);
    window.dispatchEvent(new Event('focus'));advance();visible();
    assert(hero.position.equals(pos),'Focus restoration advanced a suspended exercise');
    click('Resume');advance();
   }
   const direction=steer<0?'ArrowLeft':'ArrowRight';
   if(steer)key(true,direction,direction);
   let braced=false,retried=false;
   for(let i=0;i<2400&&!host.find('Run again');i++){
    if(host.find('Retry from anchor')){
     assert(!steer&&!retried,'Unexpected failed crossing');
     retried=true;click('Retry from anchor');
    }
    const hold=Boolean((steer||retried)&&(host.find('Wind rising · Brace now')||host.find('Gust · Keep bracing')));
    if(hold!==braced){key(hold,' ','Space');braced=hold;}
    advance();
    if(i<30||i%3===0)visible();
   }
   assert(host.find('Run again'),'Exercise never reached the east ridge');
   assert.equal(retried,!steer);
   assert(hero.position.distanceTo(new THREE.Vector3(80,.008,0))<1e-5);
   if(steer)assert(host.find(/4\s*\/\s*8 seals/),'Held direction lost at a phase change');
   assert(host.find(/190 \/ 190 m/));
   const idle=draws;advance();advance();assert.equal(draws,idle,'Completed crossing resubmitted a static frame');
   visible();
   if(steer)key(false,direction,direction);
   click('Run again');advance();visible();
  }
  assert(draws>3000&&checks>3000);
 }finally{
  release();release();
  assert.equal(disposed,1);assert.equal(lost,1);assert.equal(queued,null);assert.equal(host.children.length,0);
 }
});

// Execute the mounted input handlers with a deterministic frame queue.
// The camera test above separately verifies the complete rig and ravine.
function crossingSurface({focused=true}={}){
 const body=readFileSync(new URL('../public/blackroot/guided-crossing.mjs',import.meta.url),'utf8')
  .replace(/^import .*;$/gm,'').replace(/^export /gm,'');
 class Element extends EventTarget{
  children=[];style={};clientWidth=390;clientHeight=844;contacts=new Set();
  append(...elements){for(const el of elements){el.parent=this;this.children.push(el);}}
  replaceChildren(){this.children=[];}
  remove(){this.parent.children=this.parent.children.filter(n=>n!==this);}
  setAttribute(){}
  setPointerCapture(id){if(this.expired)throw Error('expired');if(!this.ignored)this.contacts.add(id);}
  hasPointerCapture(id){return this.contacts.has(id);}
  releasePointerCapture(id){this.contacts.delete(id);}
  find(label){return this.textContent===label?this:this.children.map(n=>n.find(label)).find(Boolean);}
 }
 const document=new EventTarget(),window=new EventTarget(),host=new Element(),canvas=new Element();
 document.createElement=()=>new Element();document.hasFocus=()=>focused;
 const state={draws:0,frame:null,queued:null,closes:0,errors:[],cleaned:[],warnings:[],breakDraw:false,breakCleanup:false};
 class Renderer{
  domElement=canvas;
  setSize(){} setPixelRatio(){}
  render(){if(state.breakDraw)throw Error('draw');state.draws++;}
  dispose(){state.cleaned.push('renderer');}
  forceContextLoss(){state.cleaned.push('context');}
 }
 class Hero{
  root=new THREE.Group();shadow=new THREE.Group();
  update(frame){state.frame=frame;}
  dispose(){state.cleaned.push('hero');if(state.breakCleanup)throw Error('hero');}
 }
 const mount=new Function('T','MadgerHero','buildRavine','window','document','requestAnimationFrame','cancelAnimationFrame','console',
  body+'\nreturn mountCrossing;')({...THREE,WebGLRenderer:Renderer},Hero,()=>{},window,document,
  fn=>{assert.equal(state.queued,null,'Two draw callbacks were scheduled');state.queued=fn;return 9;},
  ()=>{state.queued=null;},{warn:(...args)=>state.warnings.push(args)});
 const release=mount(host,0,false,()=>state.closes++,message=>state.errors.push(message));
 let now=0;
 const advance=(delta=40)=>{const action=state.queued;assert(action,'Expected one frame');state.queued=null;action(now+=delta);};
 const find=label=>host.find(label);
 const fire=(target,type,extra={})=>target.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),extra));
 const click=label=>{const el=find(label);assert(el,label);fire(el,'click');};
 const pointer=(label,type,id,extra={})=>fire(find(label),type,{button:0,pointerType:'touch',pointerId:id,...extra});
 return {state,advance,find,fire,click,pointer,window,document,canvas,host,release};
}

test('crossing gates pending actions across native suspension, page hiding and focus without skipping the trail',()=>{
 const {window,document,state,advance,find,click,pointer,fire,release}=crossingSurface({focused:false});
 try{
  assert.equal(state.queued,null);fire(window,'focus');advance();
  fire(window,'blur');click('South');advance();assert.equal(state.queued,null);
  fire(window,'focus');advance();assert(find('South'));click('South');advance();
  for(let i=0;i<8;i++)advance();
  const before=state.frame.distance;
  pointer('Brace','pointerdown',6);assert(find('Brace').hasPointerCapture(6));
  fire(window,'pagehide');assert(!find('Brace').hasPointerCapture(6));
  document.hidden=true;fire(document,'visibilitychange');fire(window,'blur');
  fire(window,'madger-native-lifecycle',{detail:{active:false}});advance(60000);
  fire(window,'pageshow');fire(window,'focus');document.hidden=false;fire(document,'visibilitychange');
  assert.equal(state.queued,null);
  fire(window,'madger-native-lifecycle',{detail:{active:true}});fire(window,'focus');advance(10000);
  assert.equal(state.frame.distance,before);assert(find('Resume'));
  fire(window,'blur');click('Resume');click('Exit');assert.equal(state.closes,0);advance();
  fire(window,'focus');advance(20000);
  assert.equal(state.frame.distance,before);assert(find('Resume'));
  click('Resume');advance(20000);assert.equal(state.frame.distance,before);
  advance();assert(state.frame.distance>before);assert.equal(state.errors.length,0);
 }finally{release();}
});

test('failed pointer capture cannot stick Brace and only the owning finger releases it',()=>{
 const {state,advance,find,click,pointer,release}=crossingSurface();
 try{
  advance();click('South');advance();const brace=find('Brace');
  brace.expired=true;pointer('Brace','pointerdown',1);brace.expired=false;
  brace.ignored=true;pointer('Brace','pointerdown',2);brace.ignored=false;
  advance();assert(state.frame.speed>0);assert(!brace.style.filter);
  pointer('Brace','pointerdown',3);pointer('Brace','pointerdown',4);
  pointer('Left','pointerup',3);assert(brace.hasPointerCapture(3));
  pointer('Brace','lostpointercapture',4);assert(brace.style.filter);
  for(let i=0;i<20;i++)advance();
  assert.equal(state.frame.mode,'ready');
  pointer('Brace','pointercancel',3);assert.equal(brace.style.filter,'');
  advance();assert.equal(state.frame.mode,'running');
  pointer('Brace','pointerdown',5,{pointerType:'mouse'});
  pointer('Brace','pointermove',5,{pointerType:'mouse',buttons:0});
  assert(!brace.hasPointerCapture(5));assert.equal(state.errors.length,0);
  pointer('Right','pointerdown',7);click('Pause');advance();
  assert.equal(find('Right').contacts.size,0);
 }finally{release();}
});

test('render failure and context loss release the surface exactly once and report a recoverable error',()=>{
 for(const reason of ['draw','context','normal']){
  const {state,canvas,host,advance,click,fire,release}=crossingSurface();
  advance();click('South');advance();
  state.breakCleanup=reason==='draw';
  if(reason==='draw'){state.breakDraw=true;advance();}
  if(reason==='context')fire(canvas,'webglcontextlost');
  if(reason==='normal')click('Exit');
  release();release();fire(canvas,'webglcontextlost');
  assert.equal(state.queued,null);assert.equal(host.children.length,0);
  assert.deepEqual(state.cleaned,['hero','renderer','context']);
  assert.equal(state.closes,reason==='normal'?1:0);
  assert.equal(state.errors.length,reason==='normal'?0:1);
  assert.equal(state.warnings.length,reason==='draw'?1:0);
 }
});
