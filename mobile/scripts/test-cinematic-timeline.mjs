import test from 'node:test';import assert from 'node:assert/strict';import {createCinematicTimeline,createCinematicPlayback,sunwellEstablishing} from '../public/blackroot/cinematic-timeline.mjs';
test('three original establishing shots total thirteen seconds',()=>{assert.equal(sunwellEstablishing.duration,13);assert.equal(sunwellEstablishing.sample(13).done,true);});
test('cuts fade fully to black rather than jump visibly',()=>{for(const t of [0,5,9,13])assert.equal(sunwellEstablishing.sample(t).blackout,1);for(const t of [2,7,11])assert.equal(sunwellEstablishing.sample(t).blackout,0);});
test('sampled poses finite and non-degenerate',()=>{for(let i=0;i<=1300;i++){const f=sunwellEstablishing.sample(i/100);assert.ok([...f.eye,...f.target,f.fov].every(Number.isFinite));assert.ok(Math.hypot(...f.eye.map((x,j)=>x-f.target[j]))>.5);}});
test('playback rejects duplicate start, suspension gap, and invalid steps',()=>{const p=createCinematicPlayback(sunwellEstablishing);assert.ok(p.start());assert.equal(p.start(),false);assert.equal(p.advance(45),null);assert.equal(p.advance(-.1),null);assert.equal(p.elapsed,0);p.advance(.25);assert.equal(p.elapsed,.25);});
test('skip and replays remain presentation-only and reset time',()=>{const p=createCinematicPlayback(sunwellEstablishing);p.start();p.advance(.2);assert.equal(p.skip(),true);assert.equal(p.advance(.2),null);assert.equal(p.skip(),false);assert.equal(p.status,'skipped');p.start();assert.equal(p.elapsed,0);for(let i=0;i<52;i++)p.advance(.25);assert.equal(p.status,'complete');});
test('reject malformed or coincident camera poses',()=>{assert.throws(()=>createCinematicTimeline([]));const p={eye:[0,0,0],target:[0,0,0],fov:50};assert.throws(()=>createCinematicTimeline([{seconds:3,from:p,to:p}]));});

import fs from 'node:fs';
const mountedHub=()=>fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
test('market film lights the authored shot rather than a distant player and advances presentation only',()=>{
 const source=mountedHub(),start=source.indexOf('const updateShadowCamera='),end=source.indexOf('const loader=',start);
 const tick=source.indexOf('const tick=frameGuard.wrap(now=>{'),film=source.indexOf("if(cinematic.status==='playing'){",tick),after=source.indexOf('const ix=',film);
 assert.ok(start>=0&&end>start&&tick>=0&&film>tick&&after>film);
 const f=new Function('createCinematicPlayback','sunwellEstablishing',
  'const state=Object.freeze({x:240,n:170,h:22,clock:9,distance:125,stage:2});let shadowBudget={enabled:true};const events=[];const sun={position:{set(...v){events.push(["light",...v]);}},target:{position:{set(...v){events.push(["focus",...v]);}}}};'+source.slice(start,end)+
  'const cinematic=createCinematicPlayback(sunwellEstablishing),camera={position:{set(){}},updateProjectionMatrix(){},lookAt(){}},fade={style:{}},waypointMarker={visible:true},waypointTurn={visible:true},scene={},renderer={render(){events.push(["render"]);assertMarkerHidden();}},animateResidents=(dt,track)=>events.push(["resident",dt,track]),updateContacts=()=>{},animateWater=()=>{},options={calm:false},animateGarden=(dt,calm)=>events.push(["garden",dt,calm]),finishFilm=()=>events.push(["complete"]);'+
  'const assertMarkerHidden=()=>{if(waypointMarker.visible||waypointTurn.visible)throw Error("Film exposed a waypoint marker");};const draw=dt=>{'+source.slice(film,after)+'};return {state,events,draw,cinematic,updateShadowCamera,options,disable:()=>shadowBudget.enabled=false};'
 )(createCinematicPlayback,sunwellEstablishing);
 f.updateShadowCamera();assert.deepEqual(f.events.at(-1).slice(0,1),['focus']);assert.equal(f.events.at(-1)[2],22);
 f.events.length=0;f.cinematic.start();f.draw(.1);
 const shot=sunwellEstablishing.sample(.1),focus=f.events.find(x=>x[0]==='focus');
 assert.deepEqual(f.events[0],['resident',.1,false]);assert.deepEqual(f.events[1],['garden',.1,false]);assert.ok(focus);
 assert.ok(Math.abs(focus[1]-shot.target[0])<=56/1024);assert.equal(focus[2],shot.target[1]);assert.ok(Math.abs(focus[3]-shot.target[2])<=56/1024);
 assert.deepEqual(f.events.at(-1),['render']);
 assert.deepEqual(f.state,{x:240,n:170,h:22,clock:9,distance:125,stage:2});
 f.disable();f.options.calm=true;f.events.length=0;f.draw(.1);assert.equal(f.events.some(x=>x[0]==='focus'),false);assert.deepEqual(f.events[1],['garden',.1,true]);assert.deepEqual(f.events.at(-1),['render']);
});
test('film entry and exit preserve original marker visibility and isolate elapsed gameplay time',()=>{
 const source=mountedHub(),start=source.indexOf('const finishFilm=()=>{'),end=source.indexOf('const requestFilmSkip=',start);
 assert.ok(start>=0&&end>start);
 const f=new Function('createCinematicPlayback','sunwellEstablishing',
  'let cameraBeforeFilm=null,last=120,timing=[16,20];const npcs=[{marker:{visible:true}},{marker:{visible:false}}],camera={position:{clone:()=>[1,2,3],copy(){}},fov:58,updateProjectionMatrix(){},lookAt(){}},look={clone:()=>[0,1,0],copy(){}},cinematic=createCinematicPlayback(sunwellEstablishing),cinematicButton={focus(){}},skipFilm={focus(){}},film={style:{}},fade={style:{}},gameHud=[{style:{}}],state={vx:2,vn:3},keys={clear(){}},clearJoy=()=>{},endDrag=()=>{},syncControls=()=>{},pointerBlocked=()=>false;let enter;const listen=(target,event,fn)=>{enter=fn;};'+source.slice(start,end)+
  'return {enter,finishFilm,npcs,read:()=>({last,timing:[...timing],status:cinematic.status,film:film.style.display}),setElapsed:()=>{last=500;timing.push(30);}};'
 )(createCinematicPlayback,sunwellEstablishing);
 f.enter();assert.deepEqual(f.npcs.map(n=>n.marker.visible),[false,false]);assert.deepEqual(f.read(),{last:0,timing:[],status:'playing',film:'block'});
 f.setElapsed();f.finishFilm();assert.deepEqual(f.npcs.map(n=>n.marker.visible),[true,false]);assert.deepEqual(f.read(),{last:0,timing:[],status:'skipped',film:'none'});
 f.enter();f.finishFilm();assert.deepEqual(f.npcs.map(n=>n.marker.visible),[true,false]);
});
test('resident visual time continues from film to gameplay without moving or advancing the saved hero',()=>{
 const source=mountedHub(),start=source.indexOf('let residentClock=state.clock;'),end=source.indexOf('let scanMeshes=',start);
 assert.ok(start>=0&&end>start);
 const f=new Function('const state=Object.freeze({clock:6,x:2,n:3,h:0}),options={calm:false},npcs=[{}],calls=[];const updateResidentRig=(n,s,dt,calm,clock,track)=>calls.push([dt,clock,track]);'+source.slice(start,end)+'return {animateResidents,calls,state,options};')();
 f.animateResidents(.125);f.animateResidents(.125,false);f.animateResidents(.125);
 assert.deepEqual(f.calls,[[.125,6.125,true],[.125,6.25,false],[.125,6.375,true]]);
 assert.deepEqual(f.state,{clock:6,x:2,n:3,h:0});f.options.calm=true;f.animateResidents(.125,false);assert.equal(f.calls.length,3);
});

test('film skip rejects suspended, hidden, save-blocked and stale input without altering playback',()=>{
 const source=mountedHub(),start=source.indexOf('const requestFilmSkip='),end=source.indexOf('const tick=frameGuard.wrap',start);
 assert.ok(start>=0&&end>start);
 const f=new Function('createCinematicPlayback','sunwellEstablishing',
  'const cinematic=createCinematicPlayback(sunwellEstablishing),lifetime={closed:false},document={hidden:false},window={__madgerNativeActive:true},options={isSaveBlocked:()=>blocked};let active=true,blocked=false,finishes=0,prevented=0;const skipFilm={},handlers={};const finishFilm=()=>{finishes++;cinematic.skip();};const listen=(target,type,handler)=>{handlers[type]=handler;};'+source.slice(start,end)+
  'return {cinematic,lifetime,document,window,setActive:v=>active=v,setBlocked:v=>blocked=v,click:e=>handlers.click(e??{}),escape:()=>handlers.keydown({key:"Escape",preventDefault(){prevented++;}}),counts:()=>[finishes,prevented]};'
 )(createCinematicPlayback,sunwellEstablishing);
 f.cinematic.start();f.cinematic.advance(.25);
 const unchanged=()=>{f.click();f.escape();assert.equal(f.cinematic.status,'playing');assert.equal(f.cinematic.elapsed,.25);assert.deepEqual(f.counts(),[0,0]);};
 f.setActive(false);unchanged();f.setActive(true);
 f.document.hidden=true;unchanged();f.document.hidden=false;
 f.window.__madgerNativeActive=false;unchanged();f.window.__madgerNativeActive=true;
 f.setBlocked(true);unchanged();f.setBlocked(false);
 f.lifetime.closed=true;unchanged();f.lifetime.closed=false;
 f.click({defaultPrevented:true});f.click({button:2});assert.deepEqual(f.counts(),[0,0]);
 f.escape();assert.equal(f.cinematic.status,'skipped');assert.deepEqual(f.counts(),[1,1]);
 f.click();f.escape();assert.deepEqual(f.counts(),[1,1]);
 f.cinematic.start();f.click();assert.deepEqual(f.counts(),[2,1]);
});
