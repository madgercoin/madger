import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createCinematicPlayback,sunwellEstablishing} from '../public/blackroot/cinematic-timeline.mjs';
import {createSettlementSurfaceLifetime,releaseSettlementAudio} from '../public/blackroot/settlement-texture-lifetime.mjs';
import {createSettlementPositionCheckpoint,CANON,DAY_GATE,SPAWN,STATIONS,PUBLIC_COURTS,STALLS,waterAt,groundAt,bridgeAt,spawnAt,stepHub,nearestStation,objectiveFor,terraceObjectiveFor,pos,hubFrameSeconds,createSettlementCameraDamping,createSettlementHudCadence,createSettlementControlSync,hubRenderDensity,hubRenderPressure,hubShadowBudget,hubCameraClearance,createHubCameraBroadphase,settlementHeadingChanged,drawSettlementHeading,createSettlementFrameGuard,createSettlementFrameLoop,bindSettlementPointer,bindSettlementWheel,SETTLEMENT_GUIDE_RADIUS,hubNavigationSegment,createSettlementGuideCache,createSettlementStationCache,settlementCameraInput,createSettlementKeyboardState,createSettlementStageUpdater} from '../public/blackroot/hub-layout.mjs';
import {hubObjectiveRoute,hubObjectiveRoutes,buildHubNavigationField,createHubWaypointTracker} from '../public/blackroot/hub-navigation.mjs';
import {HUB_NAV_POINTS,HUB_NAV_LINKS} from '../public/blackroot/hub-navigation-data.mjs';
import {buildHubNavigationData} from './generate-hub-navigation.mjs';
import {LATCHFORD_STATIONS,latchfordObjective,createLatchfordLayout,stepLatchford} from '../public/blackroot/latchford-layout.mjs';
import {REEDBANK_STATIONS,reedbankObjective,createReedbankLayout,stepReedbank} from '../public/blackroot/reedbank-layout.mjs';
import {MILLMERE_STATIONS,createMillmereLayout,stepMillmere} from '../public/blackroot/millmere-layout.mjs';

test('Burrow geometry agrees with the shared public subset of the Bible',()=>{
 const b=JSON.parse(fs.readFileSync(new URL('../docs/world-bible.json',import.meta.url),'utf8'));
 assert.deepEqual(CANON.nodes,b.nodes);
 assert.deepEqual(CANON.landmarks,b.landmarks);
 assert.deepEqual(CANON.crossings,b.crossings);
 assert.deepEqual(CANON.routes,b.paths);
});
test('East Bridge keeps the four-metre lane inside the wider timber deck',()=>{
 for(const side of [-1,1]){
  assert.equal(groundAt(170,side*1.99,0,0),0);
  assert.equal(groundAt(170,side*2.01,0,0),null);
  assert(bridgeAt(170,side*2.24));
  assert(!bridgeAt(170,side*2.26));
 }
});
test('daylight leaves and stowed bar clear the aisle without creating a free route',()=>{
 const leaves=DAY_GATE.filter(p=>p.part==='leaf');
 assert.equal(leaves.length,2);
 assert.equal(DAY_GATE.filter(p=>p.part==='bar').length,1);
 assert(leaves[0].at[2]*leaves[1].at[2]<0);
 for(const leaf of leaves)assert.equal(leaf.at[0]+leaf.size[0]/2,294);
 for(const part of DAY_GATE)assert(Math.abs(part.at[2])-part.size[2]/2>7);
 assert.equal(groundAt(288,0,0),0);
 assert.equal(groundAt(294,0,0),null);
});
test('canonical anchors, thresholds, elevations and three crossings retained',()=>{
 assert.equal(CANON.landmarks.length,16);
 assert.deepEqual(CANON.nodes.gate_inner,[288,0,0]);
 assert.deepEqual(CANON.nodes.home_entry,[-80,-132,12]);
 assert.deepEqual(CANON.crossings.map(c=>c.at),[[170,0,0],[0,62,0],[170,-90,0]]);
 assert.equal(groundAt(294,0,0),null);
 assert.equal(groundAt(-240,-95,0),null);
 assert.equal(groundAt(170,-30,0),null);
 assert.equal(groundAt(170,0,0),0);
 assert.equal(groundAt(170,-90,0),0);
 assert.equal(groundAt(0,62,0),0);
 assert(!bridgeAt(170,-30));
 assert.deepEqual(pos(spawnAt([999,999,0])),SPAWN);
 assert.equal(groundAt(-120,-165,6),6);
});
test('movement accelerates, changes direction gradually, and stops without a lane snap',()=>{
 const s=spawnAt(SPAWN);
 for(let i=0;i<60;i++)stepHub(s,{x:1,n:0},1/120);
 assert(s.x>0&&s.x<4);assert(s.vx>5);assert(s.heading<-.5);
 const old=s.x;stepHub(s,{x:0,n:1},1/120);assert(s.x>=old);assert(s.vn<1);
 for(let i=0;i<180;i++)stepHub(s,{x:0,n:0},1/120);
 assert(Math.hypot(s.vx,s.vn)<.001);
 const before=pos(s);stepHub(s,{x:1,n:0,sprint:true},2);assert.deepEqual(pos(s),before);
});
test('swept movement never leaves the road, crosses water outside bridges or penetrates the gate',()=>{
 const s=spawnAt([288,0,0]);
 for(let i=0;i<240;i++)stepHub(s,{x:1,n:0,sprint:true},1/120);
 assert(s.x<293&&groundAt(s.x,s.n,s.h)!==null);
 const bridge=spawnAt([164,0,0]);
 for(let i=0;i<240;i++)stepHub(bridge,{x:1,n:0,sprint:true},1/120);
 assert(bridge.x>176);
 const approach=spawnAt([164,-90,0]);
 for(let i=0;i<240;i++)stepHub(approach,{x:0,n:1,sprint:true},1/120);
 assert(approach.n<-87);
});
test('stations are public-reachable and only nearby, matching elevations can interact',()=>{
 for(const st of STATIONS){assert.notEqual(groundAt(...st.at),null,st.id);assert.equal(nearestStation(spawnAt(st.at))?.id,st.id);}
 assert.equal(nearestStation(spawnAt([132,0,0])),null);
 assert.deepEqual([0,1,2,3].map(objectiveFor),['market','workshop','records','gate']);
});
test('optional provision objectives use the existing Care House and elevated garden approach',()=>{
 assert.deepEqual([0,1,2,3].map(stage=>terraceObjectiveFor(stage).station),['care','garden','care',null]);
 const garden=STATIONS.find(station=>station.id===terraceObjectiveFor(1).station);
 assert.deepEqual(garden.at,[0,135,12]);assert.equal(groundAt(...garden.at),12);
 assert.equal(nearestStation({x:0,n:135,h:0}),null,'The ground below cannot reach the upper garden');
 assert.equal(terraceObjectiveFor(99),terraceObjectiveFor(0));
 assert.deepEqual([0,1,2,3].map(objectiveFor),['market','workshop','records','gate'],'Optional guidance must not replace the main objective');
});
test('the provision route is traversable continuously across the north bridge and terrace elevations',()=>{
 const state=spawnAt(SPAWN),targets=[[-5,-58],[-86,-56],[-5,-58],[0,-9],[-10,-9],[-10,10],[0,10],[0,55],[0,62],[0,80],[0,105],[0,135],[0,105],[0,80],[0,62],[0,55],[0,10],[-10,10],[-10,-9],[0,-9],[-5,-58],[-86,-56]];
 let visitedTerrace=false;
 for(const target of targets){
  let reached=false;
  for(let frame=0;frame<12000;frame++){
   const dx=target[0]-state.x,dn=target[1]-state.n,d=Math.hypot(dx,dn),strength=d<.15?0:Math.min(1,d*.2);
   stepHub(state,{x:d?dx/d*strength:0,n:d?dn/d*strength:0,sprint:true},1/60);
   if(d<.2&&Math.hypot(state.vx,state.vn)<.1){reached=true;break;}
  }
  assert(reached,'Public path could not reach '+target);
  if(target[1]===135){assert.equal(state.h,12);assert.equal(nearestStation(state)?.id,'garden');visitedTerrace=true;}
 }
 assert(visitedTerrace);assert.equal(state.h,0);assert.equal(nearestStation(state)?.id,'care');
});
test('fixed substeps make the same input consistent on different displays',()=>{
 const a=spawnAt(SPAWN),b=spawnAt(SPAWN);
 for(let i=0;i<30;i++)stepHub(a,{x:.3,n:.4},1/30);
 for(let i=0;i<120;i++)stepHub(b,{x:.3,n:.4},1/120);
 assert(Math.hypot(a.x-b.x,a.n-b.n)<1e-6);
});

test('foreground slow frames advance settlement movement using bounded swept steps',()=>{
 const s=spawnAt(SPAWN),fast=spawnAt(SPAWN);
 for(let i=0;i<8;i++)stepHub(s,{x:1,n:0},hubFrameSeconds(500));
 for(let i=0;i<240;i++)stepHub(fast,{x:1,n:0},1/120);
 assert(s.x>10);
 assert(Math.hypot(s.x-fast.x,s.n-fast.n)<1e-6);
 const before=pos(s);
 stepHub(s,{x:1,n:0,sprint:true},hubFrameSeconds(2000));
 assert.deepEqual(pos(s),before);
 assert.equal(hubFrameSeconds(NaN),0);
 assert.equal(hubFrameSeconds(250),.25);
});
test('hub density rapidly reduces under severe sustained frame pressure, recovers conservatively',()=>{
 let d=1.5;
 for(let i=0;i<8;i++)d=hubRenderDensity(d,500);
 assert.equal(d,.55);
 assert.equal(hubRenderDensity(d,30),d);
 assert(Math.abs(hubRenderDensity(d,16)-.59)<1e-9);
 assert.equal(hubRenderDensity(1.69,16),1.7);
});

test('two consecutive severe foreground frames reduce the hub budget without waiting for twelve frames',()=>{
 const samples=[];
 assert.equal(hubRenderPressure(samples,1183),null);
 assert.equal(hubRenderPressure(samples,1528),1183);
 assert.equal(samples.length,0);
 assert.equal(hubRenderDensity(1,1183),.72);
 assert.equal(hubRenderPressure(samples,2100),null);
 assert.equal(hubRenderPressure(samples,2200),2100);
 assert.equal(hubRenderDensity(.72,2100),.55);
});
test('isolated hitches and lifecycle reset samples do not prematurely lower or promote density',()=>{
 const samples=[];
 const eleven=Array(11).fill(16);eleven[2]=800;
 for(const raw of [0,NaN,-1,...eleven])assert.equal(hubRenderPressure(samples,raw),null);
 assert.equal(hubRenderPressure(samples,16),16);
 assert.equal(samples.length,0);
 assert.equal(hubRenderPressure(samples,1000),null);
 samples.length=0;
 assert.equal(hubRenderPressure(samples,1000),null);
 assert.equal(hubRenderPressure(samples,16),null);
});

test('released movement reaches exact rest, remains save-stable, and preserves gentle analog motion',()=>{
 for(const hz of [30,60,120]){
  const s=spawnAt(SPAWN);
  for(let i=0;i<hz/2;i++)stepHub(s,{x:1,n:.2},1/hz);
  const before=pos(s);
  for(let i=0;i<hz;i++)stepHub(s,{x:0,n:0},1/hz);
  assert(Math.hypot(s.x-before[0],s.n-before[1])>0,'release must retain smooth braking');
  assert.deepEqual([s.vx,s.vn],[0,0]);
  const stopped=[...pos(s),s.distance,s.heading];
  for(let i=0;i<hz;i++)stepHub(s,{x:0,n:0},1/hz);
  assert.deepEqual([...pos(s),s.distance,s.heading],stopped);
  stepHub(s,{x:.00001,n:0},1/hz);
  assert(s.vx>0,'nonzero analog input must not be dead-zoned');
 }
});

function frameFailureFixture({badFrame=false,badSave=false,badReporter=false,badDispose=false}={}){
 const events=[];let dead=false,active=true,queued=null,ticks=0,position=0;
 const guard=createSettlementFrameGuard({
  isDead:()=>dead,pause:()=>{active=false;events.push('pause');},
  checkpoint:()=>{assert.equal(active,false);events.push('save:'+position);if(badSave)throw Error('storage');},
  onError:message=>{events.push(message);if(badReporter)throw Error('reporter');},
  dispose:()=>{dead=true;queued=null;events.push('dispose');if(badDispose)throw Error('dispose');},
 });
 const tick=guard.wrap(()=>{queued=tick;ticks++;position++;if(badFrame)throw Error('draw failure');});
 return {guard,tick,events,read:()=>({dead,active,queued,ticks,position}),externalDispose:()=>{dead=true;queued=null;}};
}
test('settlement guard preserves healthy continuous frame scheduling',()=>{
 const f=frameFailureFixture();f.tick();f.read().queued();assert.equal(f.read().ticks,2);assert.equal(f.read().active,true);assert.deepEqual(f.events,[]);
});
test('failed draw stops future simulation and requests the latest exact position before notifying the host',()=>{
 const f=frameFailureFixture({badFrame:true});f.tick();assert.deepEqual(f.events.slice(0,3),['pause','save:1','dispose']);assert.match(f.events[3],/draw failure/);assert.match(f.events[3],/Check save status/);
 f.tick();f.guard.fail('late loss');assert.equal(f.read().ticks,1);assert.equal(f.read().queued,null);assert.equal(f.events.length,4);
});
test('settlement checkpoint exception cannot prevent teardown or honest error reporting',()=>{
 const f=frameFailureFixture({badFrame:true,badSave:true});f.tick();assert.equal(f.read().dead,true);assert.match(f.events[3],/draw failure/);assert.match(f.events[3],/save request failed/);
});
test('throwing error reporter cannot leave a hidden settlement running',()=>{
 const f=frameFailureFixture({badFrame:true,badReporter:true});assert.throws(()=>f.tick(),/reporter/);assert.equal(f.read().dead,true);f.tick();assert.equal(f.read().ticks,1);
});
test('disposer failure still reaches the original graphics error reporter',()=>{
 const f=frameFailureFixture({badFrame:true,badDispose:true});assert.throws(()=>f.tick(),/dispose/);assert.match(f.events[3],/draw failure/);f.tick();assert.equal(f.read().ticks,1);
});
test('context loss is idempotent and disposed scenes cannot restart movement',()=>{
 const f=frameFailureFixture();f.tick();f.guard.fail('WebGL context lost.');f.guard.fail('second loss');f.tick();assert.equal(f.read().ticks,1);assert.equal(f.events.length,4);assert.match(f.events[3],/WebGL context lost/);
 const g=frameFailureFixture();g.externalDispose();g.tick();g.guard.fail('late loss');assert.deepEqual(g.events,[]);assert.equal(g.read().ticks,0);
});
for(const file of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
 test(file+' mounts the shared fail-closed frame and context-loss boundary',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+file,import.meta.url),'utf8');
  assert.match(source,/const frameGuard=createSettlementFrameGuard\(\{isDead:\(\)=>(?:dead|lifetime\.closed),pause:\(\)=>\{active=false;\},checkpoint:\(\)=>save\(true\),onError:message=>options\.onError\(/);
  assert.match(source,/const tick=frameGuard\.wrap\(now=>\{/);
  assert.match(source,/webglcontextlost',e=>\{e\.preventDefault\(\);frameGuard\.fail\('WebGL context lost\.'\);\}/);
  assert.match(source,/return \{dispose:\(\)=>dispose\(true\),snapshot:/);
  assert.match(source,/const lifetime=createSettlementSurfaceLifetime\(\{\s*retire:\(\)=>\{(?:dead=true;)?active=false;\},checkpoint:\(\)=>save\(true\)/);
  assert.match(source,/frameLoop=createSettlementFrameLoop\(tick,requestAnimationFrame\.bind\(window\),cancelAnimationFrame\.bind\(window\),frameGuard\.fail\);frameLoop\.setActive\(active\)/);
  assert.match(source,/beforeListeners:\[\(\)=>frameLoop\?\.dispose\(\),\(\)=>resize\?\.disconnect\(\)\]/);
  assert.doesNotMatch(source,/raf=requestAnimationFrame\(tick\)/);
 });
}

test('settlement pointer capture failures, independent contacts and blocked movement stay neutral',()=>{
 const handlers=new Map(),captured=new Set(),calls=[];
 let blocked=false,fail=true,noop=false;
 const target={setPointerCapture(id){if(fail)throw Error('expired');if(!noop)captured.add(id);},hasPointerCapture:id=>captured.has(id),releasePointerCapture(id){captured.delete(id);calls.push(['release',id]);}};
 const clear=bindSettlementPointer((t,n,f)=>handlers.set(n,f),target,{
  blocked:()=>blocked,start:e=>calls.push(['start',e.pointerId]),move:e=>calls.push(['move',e.pointerId]),end:()=>calls.push(['end'])
 });
 const event=(name,pointerId)=>handlers.get(name)({pointerId,isTrusted:true});
 event('pointerdown',1);event('pointermove',1);assert.deepEqual(calls,[]);
 fail=false;noop=true;event('pointerdown',2);assert.deepEqual(calls,[]);
 noop=false;event('pointerdown',3);event('pointerdown',4);event('pointercancel',4);event('lostpointercapture',4);event('pointermove',3);
 assert.deepEqual(calls,[['start',3],['move',3]]);
 blocked=true;event('pointermove',3);event('pointerdown',4);event('pointerup',3);clear();
 assert.deepEqual(calls,[['start',3],['move',3],['release',3],['end']]);assert.equal(captured.size,0);
 blocked=false;event('pointerdown',5);clear();clear();event('lostpointercapture',5);
 assert.deepEqual(calls.slice(-3),[['start',5],['release',5],['end']]);assert.equal(captured.size,0);
});
test('all four settlement mounts use independent shared pointer bindings',()=>{
 for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  assert(source.includes('bindSettlementPointer(listen,joystick,'));
  assert(source.includes('bindSettlementPointer(listen,renderer.domElement,'));
  assert(!/\b(?:joyId|dragId)\b|\.setPointerCapture\(/.test(source),name+' retains a competing capture owner');
 }
});


// Execute the mounted controls and frame prelude with controlled DOM/storage
// fixtures, including failures arriving before a React rerender.
const presentationFixture=(createCinematicPlayback,sunwellEstablishing)=>{
 const element=()=>({style:{},focus(){},append(){},setAttribute(){},addEventListener(){},removeEventListener(){}});
 let open=false;
 return {el:element,title:element(),mapButton:element(),scene:{add(){}},T:{Group:class{add(){}},Mesh:class{rotation={};position={};},TorusGeometry:class{},CylinderGeometry:class{},MeshBasicMaterial:class{}},GOLD:'#ffd37f',mountDistrictMap:(root,read,onOpen,onClose)=>({isOpen:()=>open,open(){open=true;onOpen();},close(){open=false;onClose();},render(){},getWaypoint:()=>null}),root:element(),createCinematicPlayback,sunwellEstablishing,createHubWaypointTracker};
};
function settlementSaveFixture(source){
 const start=source.indexOf('const doInteract=()=>{'),end=source.indexOf('const setActive=',start);
 const tickStart=source.indexOf('const tick=frameGuard.wrap(now=>{'),tickEnd=source.indexOf('const pressure=',tickStart);
 assert(start>=0&&end>start&&tickStart>=0&&tickEnd>tickStart,'Expected actual control/frame boundaries');
 const body=source.slice(start,end),prelude=source.slice(tickStart+'const tick=frameGuard.wrap(now=>{'.length,tickEnd);
 return new Function('bindSettlementPointer','createSettlementKeyboardState','bindSettlementWheel','SETTLEMENT_GUIDE_RADIUS','createSettlementControlSync','presentation', 'const {el,title,mapButton,scene,T,GOLD,mountDistrictMap,root,createCinematicPlayback,sunwellEstablishing,createHubWaypointTracker}=presentation;const lifetime={closed:false};const handlers=new Map();let failed=false,active=true,dead=false,last=10,raf=0,stage=0,terraceErrand=0,lastInteract=-100,sprint=false,joy={x:0,n:0},dragX=0,dragY=0,orbit=0,pitch=5,zoom=10;const state={vx:2,vn:3,clock:20};const keys=createSettlementKeyboardState();const calls={interact:0,save:0,exit:0,wake:0};const target=()=>({disabled:false,capture:null,setPointerCapture(id){this.capture=id;},hasPointerCapture(id){return this.capture===id;},releasePointerCapture(){this.capture=null;},getBoundingClientRect(){return {left:0,top:0,width:96,height:96};},setAttribute(){},style:{}});const document={hidden:false},window=target(),joystick=target(),renderer={domElement:target()},knob=target(),interact=target(),run=target(),exit=target();const listen=(t,n,f)=>{if(!handlers.has(t))handlers.set(t,new Map());handlers.get(t).set(n,f);};const nearestStation=()=>({id:"station"}),layout={nearestStation},pos=()=>[0,0,0],latchfordPosition=pos,reedbankPosition=pos,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),wake=()=>calls.wake++,save=()=>calls.save++,options={isSaveBlocked:()=>failed,onInteract:()=>{calls.interact++;return null;},onExit:()=>calls.exit++};const hubFrameSeconds=ms=>ms/1000,requestAnimationFrame=()=>1;'+body+'const tick=now=>{'+prelude+'return true;};return {state,keys,calls,joystick,renderer,knob,run,exit,interact,window,tick,sampleStation:()=>syncControls(nearestStation(state)),setFailed:v=>{failed=v;},setActive:v=>{active=v;},retire:()=>{dead=true;lifetime.closed=true;},read:()=>({last,joy,sprint,lastInteract}),fire:(t,n,e={})=>handlers.get(t).get(n)({isTrusted:true,preventDefault(){},...e})};')(bindSettlementPointer,createSettlementKeyboardState,bindSettlementWheel,SETTLEMENT_GUIDE_RADIUS,createSettlementControlSync,presentationFixture(createCinematicPlayback,sunwellEstablishing));
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene']){
 test(name+' stops held movement and actions on a failed save, then resumes on fresh input',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8'),f=settlementSaveFixture(source);
  f.fire(f.joystick,'pointerdown',{pointerId:1,clientX:90,clientY:48});
  f.fire(f.renderer.domElement,'pointerdown',{pointerId:2,clientX:20,clientY:20});
  f.fire(f.window,'keydown',{key:'w'});assert(f.keys.has('w'));assert(f.read().joy.x>0);
  f.setFailed(true);assert.equal(f.tick(26),undefined);assert.deepEqual([f.state.vx,f.state.vn,f.read().last],[0,0,0]);assert.equal(f.keys.size,0);assert.deepEqual(f.read().joy,{x:0,n:0});assert.equal(f.joystick.capture,null);assert.equal(f.renderer.domElement.capture,null);
  const before={...f.calls};f.fire(f.window,'keydown',{key:'w'});f.fire(f.window,'keydown',{key:'e'});f.fire(f.interact,'click');f.fire(f.run,'click');f.fire(f.exit,'click');f.fire(f.joystick,'pointerdown',{pointerId:3,clientX:90,clientY:48});
  assert.deepEqual(f.calls,before);assert.equal(f.keys.size,0);assert.equal(f.read().sprint,false);assert.equal(f.read().lastInteract,-100);assert.equal(f.joystick.capture,null);
  f.setFailed(false);assert.equal(f.tick(42),true);assert.equal(f.keys.size,0);assert.deepEqual(f.read().joy,{x:0,n:0});
  f.fire(f.window,'keydown',{key:'w'});f.fire(f.interact,'click');f.fire(f.run,'click');f.fire(f.exit,'click');
  assert(f.keys.has('w'));assert.equal(f.calls.interact,before.interact+1);assert.equal(f.calls.save,before.save+1);assert.equal(f.calls.exit,before.exit+1);assert.equal(f.read().sprint,true);
 });
}
test('settlement hosts read live storage error, show retry, and block known failed exits',()=>{
 const screen=fs.readFileSync(new URL('../src/app/expedition.tsx',import.meta.url),'utf8');
 for(const [component,file,leave] of [['BurrowHub','burrow-hub','Hub'],['LatchfordSettlement','latchford-settlement','Latchford'],['ReedbankKitchen','reedbank-kitchen','Reedbank']]){
  const host=fs.readFileSync(new URL('../src/game/expedition/'+file+'.tsx',import.meta.url),'utf8');
  assert(host.includes('isSaveBlocked:()=>!mount.live()||blocked()||handlers.current.isSaveBlocked()'));
  assert(host.includes('props.saveError||retrying||recoveryRequired?'));assert(host.includes('Retry settlement save'));assert(host.includes('if(mount.attach(next))setReady(true)'));assert(host.includes('if(mount.live())void requestExit(mode)'));assert(host.includes('onPosition:p=>mount.canSavePosition()&&!locked.current?handlers.current.onPosition(p):Promise.resolve(false)'));assert(host.includes('void retrySave()'));
  const row=screen.split('\n').find(line=>line.includes('<'+component+' '));assert(row?.includes('isSaveBlocked={()=>Boolean(store.getSnapshot().error)}'));
  assert(row?.includes('store={store}'));assert(row?.includes('saveError={saved.error}'));assert(host.includes("useSettlementExit(props.store,"));assert(host.includes('createSettlementMount(surface)'));
  const start=screen.indexOf('const leave'+leave+'=useCallback'),end=screen.indexOf('},[acceptSettlementExit,',start);
  assert(start>=0&&end>start);
  const callback=screen.slice(start,end);
  const place={Hub:'burrow',Latchford:'latchford',Reedbank:'reedbank'}[leave];
  assert(callback.includes("if(!acceptSettlementExit(settlementReceipt,'"+place+"'))return false;"));
  const gate=screen.slice(screen.indexOf('const acceptSettlementExit='),screen.indexOf('},[store,setSettlement]);',screen.indexOf('const acceptSettlementExit=')));
  assert(gate.includes('!snapshot.ready||snapshot.error||snapshot.saving'));
  assert(gate.indexOf('snapshot.error')<gate.indexOf('setSettlement(null)'));
 }
});

test('native Back delegates to the mounted settlement departure owner',()=>{
 const screen=fs.readFileSync(new URL('../src/app/expedition.tsx',import.meta.url),'utf8');
 const hook=fs.readFileSync(new URL('../src/game/expedition/use-settlement-exit.ts',import.meta.url),'utf8');
 assert(screen.includes('if(caravanActive||riverActive||millmereOpen||hubOpen||latchfordOpen||reedbankOpen)return;'));
 assert(hook.includes("window.addEventListener('madger-native-back',back)"));
 assert(hook.includes("window.removeEventListener('madger-native-back',back)"));
 assert(hook.indexOf('locked.current=true;')<hook.indexOf('await confirmSettlementExit'));
 assert(hook.indexOf('surface.current?.snapshot()')<hook.indexOf('await confirmSettlementExit'));
});

test('Millmere Back ownership lives in its durable host even during loading or graphics recovery',()=>{
 const host=fs.readFileSync(new URL('../src/game/expedition/millmere-records.tsx',import.meta.url),'utf8');
 const scene=fs.readFileSync(new URL('../public/blackroot/millmere-visit.mjs',import.meta.url),'utf8');
 assert(host.includes("useSettlementExit(store,'millmere',onExit)"));
 assert(host.includes('onExit:mode=>mount.live()?requestExit(mode):Promise.resolve(false)'));
 assert(host.includes('if(mount.attach(next))setReady(true)'));
 assert(host.includes('isSaveBlocked:()=>!mount.live()||blocked()'));
 assert(host.includes('onPosition:p=>mount.canSavePosition()&&!locked.current?store.saveMillmerePosition(p):Promise.resolve(false)'));
 assert(host.includes('createSettlementMount(surface)'));assert(host.includes('void retrySave()'));
 assert(host.includes("void requestExit('close')"));
 assert(!scene.includes('madger-native-back'),'no competing viewport Back listener');
});

for(const pointerType of ['mouse','pen']){
 test('settlement '+pointerType+' needs primary contact and clears on chorded release',()=>{
  const handlers=new Map(),captures=new Set(),calls=[];
  const target={setPointerCapture:id=>captures.add(id),hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id)};
  const clear=bindSettlementPointer((t,n,f)=>handlers.set(n,f),target,{blocked:()=>false,start:()=>calls.push('start'),move:()=>calls.push('move'),end:()=>calls.push('end')});
  const fire=(name,button,buttons)=>handlers.get(name)({pointerId:7,pointerType,button,buttons,isTrusted:true});
  fire('pointerdown',2,2);fire('pointermove',-1,2);fire('pointerup',2,0);
  assert.deepEqual(calls,[]);assert.equal(captures.size,0);
  fire('pointerdown',0,1);fire('pointermove',-1,1);fire('pointermove',2,3);
  fire('pointermove',0,2);fire('pointermove',-1,2);fire('pointerup',2,0);clear();
  assert.deepEqual(calls,['start','move','move','end']);assert.equal(captures.size,0);
  fire('pointerdown',0,1);fire('pointermove',-1,1);fire('pointerup',0,0);
  assert.deepEqual(calls.slice(-3),['start','move','end']);assert.equal(captures.size,0);
 });
}

// Real keydown auto-repeat must not re-arm input after a save, focus or
// suspension boundary cleared the held-key set. Ordinary held keys still work.
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 test(name+' requires a fresh keyboard press after movement is cleared',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  const start=source.indexOf("listen(window,'keydown',"),end=source.indexOf(name==='hub-scene'?"\n listen(run,'click'":";listen(interact,'click',doInteract)",start);
  assert(start>=0&&end>start,'Expected mounted keyboard handlers');
  const f=new Function("createSettlementKeyboardState","const handlers=new Map(),keys=createSettlementKeyboardState(),window={};let locked=false,actions=0;const moveKeys=['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift','e'],movementKeys=moveKeys;const blocked=()=>locked,pointerBlocked=blocked,doInteract=()=>actions++,wake=()=>{},listen=(t,n,f)=>handlers.set(n,f);"+source.slice(start,end)+";return {keys,actions:()=>actions,block:v=>locked=v,fire:(n,key,repeat=false,target,extra={})=>{let prevented=false;handlers.get(n)({key,repeat,target,isTrusted:true,preventDefault(){prevented=true;},...extra});return prevented;}}")(createSettlementKeyboardState);
  f.fire('keydown','w');f.fire('keydown','w',true);assert(f.keys.has('w'));
  f.block(true);f.keys.clear();f.fire('keydown','w',true);assert.equal(f.keys.size,0);
  f.block(false);f.fire('keydown','w',true);assert.equal(f.keys.size,0,'held key rearmed after recovery');
  f.fire('keyup','w');f.fire('keydown','w');assert(f.keys.has('w'));f.fire('keyup','w');
  f.fire('keydown','Shift',true);assert(!f.keys.has('shift'));
  f.fire('keyup','Shift');f.fire('keydown','Shift');assert(f.keys.has('shift'));f.fire('keyup','Shift');
  f.fire('keydown','e');f.fire('keydown','e',true);assert.equal(f.actions(),1);
  f.keys.clear();f.fire('keydown','e',true);assert.equal(f.keys.size,0);assert.equal(f.actions(),1);
  f.fire('keyup','e');f.fire('keydown','e');assert.equal(f.actions(),2);
  f.fire('keyup','e');f.fire('keydown','w',false,{closest:()=>true});assert.equal(f.keys.size,0);
  f.fire('keydown','Shift',false,null,{code:'ShiftLeft'});f.fire('keydown','Shift',false,null,{code:'ShiftRight'});
  f.fire('keyup','Shift',false,null,{code:'ShiftLeft'});assert(f.keys.has('shift'));f.fire('keyup','Shift',false,null,{code:'ShiftRight'});assert(!f.keys.has('shift'));
  f.fire('keydown','w',false,null,{code:'KeyW'});f.fire('keyup','z',false,null,{code:'KeyW'});assert(!f.keys.has('w'),'release by physical identity even if the keyboard mapping changes');
  for(const modifier of ['ctrlKey','metaKey','altKey','isComposing']){
   f.fire('keydown','w');assert(f.keys.has('w'));assert.equal(f.fire('keydown','e',false,null,{[modifier]:true}),false);assert.equal(f.keys.size,0);assert.equal(f.actions(),2);
  }
  f.fire('keydown','w');f.fire('focusin','',false,{isContentEditable:true});assert.equal(f.keys.size,0);
  assert.equal(f.fire('keydown','e',false,{isContentEditable:true}),false);assert.equal(f.actions(),2);
 });
}


test('settlement physical keyboard contacts survive synthetic events and respect consumed input and assistive focus',()=>{
 const k=createSettlementKeyboardState();let actions=0,wakes=0,blocked=false;
 const event=(key,extra={})=>({key,code:'Key'+key,isTrusted:true,repeat:false,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra});
 const press=(key,extra)=>{const e=event(key,extra);k.press(e,()=>blocked,()=>actions++,()=>wakes++);return e.defaultPrevented;};
 for(const key of ['w','a','s','d','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Shift','e']){
  const logical=key.toLowerCase(),before=actions;
  assert.equal(press(key,{isTrusted:false}),false);assert.equal(k.size,0);assert.equal(actions,before);
  assert.equal(press(key),true);assert(k.has(logical));
  k.release(event(key,{isTrusted:false}));assert(k.has(logical));
  k.focus(event(key,{isTrusted:false,target:{isContentEditable:true}}));assert(k.has(logical));
  press(key,{isTrusted:false,ctrlKey:true});assert(k.has(logical));
  k.release(event(key));assert.equal(k.size,0);
  press(key,{defaultPrevented:true});assert.equal(k.size,0);
  for(const role of ['textbox','combobox','spinbutton','slider']){
   const target={closest:s=>s.split(',').includes('[role="'+role+'"]')};
   press(key);k.focus(event(key,{target}));assert.equal(k.size,0);
   assert.equal(press(key,{target}),false);assert.equal(k.size,0);
  }
  press(key);blocked=true;press(key,{repeat:true});assert.equal(k.size,0);
  blocked=false;press(key,{repeat:true});assert.equal(k.size,0);
  press(key);assert(k.has(logical));k.release(event(key));assert.equal(k.size,0);
 }
 assert(wakes>0);
});
test('settlement pointer ownership ignores same-id synthetic events but retains real cancellation',()=>{
 for(const pointerType of ['mouse','pen','touch']){
  const handlers=new Map(),captured=new Set(),calls=[];let blocked=false;
  const target={setPointerCapture:id=>captured.add(id),hasPointerCapture:id=>captured.has(id),releasePointerCapture:id=>captured.delete(id)};
  const clear=bindSettlementPointer((t,n,f)=>handlers.set(n,f),target,{blocked:()=>blocked,start:()=>calls.push('start'),move:()=>calls.push('move'),end:()=>calls.push('end')});
  const fire=(name,extra={})=>handlers.get(name)({pointerId:1,pointerType,button:0,buttons:1,isTrusted:true,defaultPrevented:false,...extra});
  fire('pointerdown',{isTrusted:false});fire('pointerdown',{defaultPrevented:true});assert.deepEqual(calls,[]);
  fire('pointerdown');assert.deepEqual(calls,['start']);
  for(const name of ['pointermove','pointerup','pointercancel','lostpointercapture']){
   fire(name,{isTrusted:false});assert.deepEqual(calls,['start']);assert(captured.has(1));
  }
  fire('pointermove',{pointerId:2});assert.deepEqual(calls,['start']);
  fire('pointermove');fire('pointercancel');assert.deepEqual(calls,['start','move','end']);assert.equal(captured.size,0);
  fire('pointerdown');blocked=true;fire('pointermove');clear();
  assert.deepEqual(calls,['start','move','end','start','end']);assert.equal(captured.size,0);
 }
});

function settlementLifecycleFixture(source){
 const saveStart=source.indexOf('const checkpointPosition='),saveEnd=source.indexOf('const lifetime=',saveStart);
 const lifetimeEnd=source.indexOf('const {listen,dispose}=lifetime;',saveEnd);
 const lifecycleStart=source.indexOf('const setActive=value=>'),lifecycleEnd=source.indexOf('const frameGuard=',lifecycleStart);
 const exitStart=source.indexOf('return {dispose:()=>dispose(true),snapshot:()=>'),exitEnd=source.indexOf(';',exitStart);
 if([saveStart,saveEnd,lifetimeEnd,lifecycleStart,lifecycleEnd,exitStart,exitEnd].some(v=>v<0))throw Error('Missing production lifecycle boundary');
 // Run the real mounted checkpoint, lifetime and event callbacks. Only
 // resources unrelated to the lifecycle (GPU, audio, DOM) are stand-ins.
 return new Function('createSettlementSurfaceLifetime','releaseSettlementAudio','createSettlementPositionCheckpoint','createSettlementFrameGuard',
  "const listeners=new Map(),captured=new Map(),writes=[],frameStates=[],cleanup=[],errors=[];let faultSite=null;"+
  "const target=()=>({addEventListener(n,f){listeners.set(n,f);captured.set(n,f);},removeEventListener(n,f){if(listeners.get(n)===f)listeners.delete(n);}});"+
  "const window=target(),document=Object.assign(target(),{hidden:false}),frameLoop={setActive:v=>{frameStates.push(v);if(faultSite==='frame')throw Error('controlled lifecycle frame');},dispose:()=>cleanup.push('frame')},resize={disconnect:()=>cleanup.push('resize')},state={vx:1,vn:1},s=state,keys=new Set(['w']),audio={ambience:null};"+
  "let active=true,last=100,timing=[],pressureHistory=[],current=[0,0,0],dead=false,exiting=false,pageHidden=false,hero=null,staticCulling=null;"+
  "const nativeHubSession='hub',sessionId='settlement',scene={},meshResources={add(){},dispose:()=>cleanup.push('meshes')},shadowLight={shadow:{dispose:()=>cleanup.push('shadow')}},renderer={dispose:()=>cleanup.push('renderer'),forceContextLoss:()=>cleanup.push('context')},root={remove:()=>cleanup.push('root')};"+
  "const options={onPosition:p=>{writes.push(p.slice());if(faultSite==='save')throw Error('controlled lifecycle save');return true;},onError:m=>errors.push(m)},pos=()=>current,latchfordPosition=pos,reedbankPosition=pos,position=pos,clearJoy=()=>{},endDrag=()=>{},clearInput=()=>{keys.clear();state.vx=0;state.vn=0;};"+
  source.slice(saveStart,lifetimeEnd+'const {listen,dispose}=lifetime;'.length)+
  // The separate control tests exercise UI availability; this fixture owns checkpoint/lifetime only.
  "const syncControls=()=>{if(faultSite==='controls')throw Error('controlled lifecycle controls');};"+source.slice(lifecycleStart,lifecycleEnd)+source.slice(lifecycleEnd,source.indexOf('\n',lifecycleEnd))+
  "const session=(()=>{"+source.slice(exitStart,exitEnd)+"})();return {writes,frameStates,cleanup,errors,failAt:site=>faultSite=site,keys,state,clock:()=>last,active:()=>active,move:p=>current=p,hide:()=>{document.hidden=true;},show:()=>{document.hidden=false;},native:v=>{window.__madgerNativeActive=v;},save,fire:(n,e={})=>listeners.get(n)?.(e),stale:(n,e={})=>captured.get(n)?.(e),listenerCount:()=>listeners.size,dispose:session.dispose};"
 )(createSettlementSurfaceLifetime,releaseSettlementAudio,createSettlementPositionCheckpoint,createSettlementFrameGuard);
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 for(const boundary of ['blur','visibilitychange','madger-native-lifecycle','pagehide','dispose']){
  test(name+' captures exact subthreshold pose on '+boundary,()=>{
   const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
   const f=settlementLifecycleFixture(source),p=[.01,.01,0];f.move(p);f.save();assert.equal(f.writes.length,0,'periodic movement threshold remains');
   if(boundary==='dispose')f.dispose();else if(boundary==='visibilitychange'){f.hide();f.fire('visibilitychange');}else f.fire(boundary,{detail:{active:false}});
   assert.deepEqual(f.writes,[p],boundary+' must capture the exact pose');
   if(boundary==='dispose')f.dispose();else f.save();
   assert.deepEqual(f.writes,[p],'disposal remains idempotent and periodic sampling remains thresholded');
  });
 }
}


for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 test(name+' explicit exit retires real listeners and GPU ownership exactly once',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8'),f=settlementLifecycleFixture(source);
  assert.equal(f.listenerCount(),6);
  const p=[.01,.01,1.2];f.move(p);f.dispose();
  assert.equal(f.active(),false);assert.deepEqual(f.writes,[p]);assert.equal(f.listenerCount(),0);
  assert.deepEqual(f.cleanup,name==='hub-scene'?['frame','resize','meshes','shadow','renderer','context','root']:['frame','resize','meshes','renderer','context','root']);
  f.move([2,3,1.2]);f.stale('focus');f.stale('pageshow');f.stale('madger-native-lifecycle',{detail:{active:true}});f.stale('blur');
  f.dispose();assert.equal(f.active(),false);assert.deepEqual(f.writes,[p]);assert.deepEqual(f.frameStates,[]);
  assert.deepEqual(f.cleanup,name==='hub-scene'?['frame','resize','meshes','shadow','renderer','context','root']:['frame','resize','meshes','renderer','context','root']);
 });
}

function settlementStartupFixture(source){
 const start=source.indexOf('export async function mount'),end=source.indexOf('const setActive=value=>',start);
 assert(start>=0&&end>start,'Expected settlement mount and lifecycle handlers');
 const setup=source.slice(start,end),loadBoundary=setup.lastIndexOf('await ');
 const samples=[...setup.matchAll(/\bactive=(?:false|!document\.hidden&&window\.__madgerNativeActive!==false)(?=[,;])/g)];
 assert(samples.length>=1&&loadBoundary>samples[0].index,'Expected deferred settlement asset loading');
 const before=samples.filter(m=>m.index<loadBoundary).map(m=>m[0]).join(';');
 const after=samples.filter(m=>m.index>loadBoundary).map(m=>m[0]).join(';');
 // Execute the exact production activation expressions on each side of
 // an asynchronous asset-load barrier, not an invented activation rule.
 return new Function('document','window','load','return (async()=>{let '+before+';await load();'+after+';return active;})();');
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene']){
 for(const [label,initialHidden,initialNative,finalHidden,finalNative] of [
  ['native suspend during load',false,true,false,false],
  ['native resume during load',false,false,false,true],
  ['hidden during load',false,true,true,true],
  ['visible during load',true,true,false,true],
  ['resume while still hidden',true,false,true,true],
  ['visible while still native-paused',true,false,false,false],
  ['unchanged active',false,true,false,true],
  ['unchanged inactive',true,false,true,false],
 ]){
  test(name+' samples current lifecycle after deferred assets: '+label,async()=>{
   const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
   const start=settlementStartupFixture(source),doc={hidden:initialHidden},win={__madgerNativeActive:initialNative};
   let release;const loading=new Promise(resolve=>{release=resolve;});
   const active=start(doc,win,()=>loading);
   doc.hidden=finalHidden;win.__madgerNativeActive=finalNative;release();
   assert.equal(await active,!finalHidden&&finalNative,'first frame must reflect current lifecycle');
  });
 }
}

function frameLoopFixture(tick){
 let serial=0;const pending=new Map(),all=new Map(),draws=[];
 const loop=createSettlementFrameLoop(now=>{draws.push(now);tick?.(loop);},fn=>{const id=serial++;pending.set(id,fn);all.set(id,fn);return id;},id=>pending.delete(id));
 return {loop,pending,draws,fire:(id,now)=>{pending.delete(id);all.get(id)(now);}};
}
test('settlement frame ownership remains idle until active and never doubles on repeated resume',()=>{
 const f=frameLoopFixture();
 f.loop.setActive(false);assert.equal(f.pending.size,0);
 f.loop.setActive(true);f.loop.setActive(true);assert.deepEqual([...f.pending.keys()],[0]);
 f.fire(0,10);assert.deepEqual(f.draws,[10]);assert.deepEqual([...f.pending.keys()],[1]);
 f.loop.setActive(false);assert.equal(f.pending.size,0);
});
test('settlement frame ownership rejects cancelled callbacks before and after a fresh resume',()=>{
 const f=frameLoopFixture();
 f.loop.setActive(true);f.loop.setActive(false);f.fire(0,10);assert.deepEqual(f.draws,[]);
 f.loop.setActive(true);assert.deepEqual([...f.pending.keys()],[1]);
 f.fire(0,20);assert.deepEqual(f.draws,[]);assert.deepEqual([...f.pending.keys()],[1]);
 f.fire(1,30);assert.deepEqual(f.draws,[30]);assert.deepEqual([...f.pending.keys()],[2]);
 f.loop.dispose();f.loop.dispose();f.loop.setActive(true);f.fire(2,40);assert.deepEqual(f.draws,[30]);assert.equal(f.pending.size,0);
});
test('settlement frame ownership cannot reschedule after disposal inside a failing frame',()=>{
 const f=frameLoopFixture(loop=>loop.dispose());
 f.loop.setActive(true);f.fire(0,10);assert.deepEqual(f.draws,[10]);assert.equal(f.pending.size,0);
 f.loop.setActive(true);assert.equal(f.pending.size,0);
});
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 test(name+' pagehide suspends frame ownership and ignores foreground hints until pageshow',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8'),f=settlementLifecycleFixture(source),p=[.01,.01,1.2];
  f.move(p);f.fire('pagehide');assert.equal(f.active(),false);assert.deepEqual(f.writes,[p]);assert.deepEqual(f.frameStates,[false]);
  f.fire('focus');f.fire('visibilitychange');f.fire('madger-native-lifecycle',{detail:{active:true}});
  assert.equal(f.active(),false);assert(f.frameStates.every(v=>v===false));
  f.fire('pageshow');assert.equal(f.active(),true);assert.equal(f.frameStates.at(-1),true);
 });
 test(name+' pageshow does not reopen movement while document or native host remains inactive',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8'),f=settlementLifecycleFixture(source);
  f.fire('pagehide');f.hide();f.native(false);f.fire('madger-native-lifecycle',{detail:{active:false}});f.fire('pageshow');assert.equal(f.active(),false);
  f.show();f.fire('visibilitychange');assert.equal(f.active(),false);
  f.native(true);f.fire('madger-native-lifecycle',{detail:{active:true}});assert.equal(f.active(),true);
  assert.deepEqual(f.frameStates,[false,true]);
 });
}


for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 const mount=()=>settlementLifecycleFixture(fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8'));
 test(name+' blur survives unrelated visibility and native foreground notifications',()=>{
  const f=mount();f.fire('blur');f.hide();f.fire('visibilitychange');f.show();f.fire('visibilitychange');
  f.fire('madger-native-lifecycle',{detail:{active:true}});
  assert.equal(f.active(),false);assert.deepEqual(f.frameStates,[false]);
  f.fire('focus');assert.equal(f.active(),true);assert.deepEqual(f.frameStates,[false,true]);
 });
 test(name+' native suspend survives focus and pageshow before the global mirror updates',()=>{
  const f=mount();f.fire('madger-native-lifecycle',{detail:{active:false}});
  f.fire('blur');f.fire('focus');f.fire('visibilitychange');f.fire('pagehide');f.fire('pageshow');
  assert.equal(f.active(),false);assert.deepEqual(f.frameStates,[false]);
  f.native(true);f.fire('madger-native-lifecycle',{detail:{active:true}});
  assert.equal(f.active(),true);assert.deepEqual(f.frameStates,[false,true]);
 });
 test(name+' duplicate foreground hints retain held movement and the frame clock',()=>{
  const f=mount();f.fire('focus');f.fire('visibilitychange');f.fire('madger-native-lifecycle',{detail:{active:true}});f.fire('pageshow');
  assert.equal(f.active(),true);assert.deepEqual(f.frameStates,[]);assert(f.keys.has('w'));
  assert.equal(f.state.vx,1);assert.equal(f.state.vn,1);assert.equal(f.clock(),100);
 });
 test(name+' combined suspension captures the subthreshold pose once and resumes only after all gates',()=>{
  const f=mount(),p=[.01,.01,1.2];f.move(p);f.fire('blur');f.fire('pagehide');f.hide();f.fire('visibilitychange');
  f.fire('madger-native-lifecycle',{detail:{active:false}});assert.deepEqual(f.writes,[p]);assert.deepEqual(f.frameStates,[false]);assert.equal(f.keys.size,0);
  f.fire('focus');f.show();f.fire('visibilitychange');f.fire('pageshow');assert.equal(f.active(),false);
  f.fire('madger-native-lifecycle',{detail:{active:true}});assert.equal(f.active(),true);assert.deepEqual(f.frameStates,[false,true]);assert.deepEqual(f.writes,[p]);
 });
}

// Independent exhaustive water oracle: retain the source order and exact
// floating-point projection, including ties at shared endpoints.
function exhaustiveWaterAt(x,n){
 let best={d:Infinity,h:-3};
 for(let i=1;i<CANON.water.length;i++){
  const a=CANON.water[i-1],b=CANON.water[i],dx=b[0]-a[0],dn=b[1]-a[1];
  const t=Math.max(0,Math.min(1,((x-a[0])*dx+(n-a[1])*dn)/(dx*dx+dn*dn||1)));
  const d=Math.hypot(x-a[0]-dx*t,n-a[1]-dn*t);
  if(d<best.d)best={d,h:a[2]+(b[2]-a[2])*t,t};
 }
 return best;
}
test('water nearest point and elevation exactly match exhaustive projection throughout the measured world',()=>{
 const check=(x,n)=>assert.deepEqual(waterAt(x,n),exhaustiveWaterAt(x,n),String([x,n]));
 for(let x=-330;x<=330;x+=3)for(let n=-240;n<=240;n+=3)check(x,n);
 // Check either side of every indexed cell edge and the outer fallback.
 for(let x=-336;x<=336;x+=24)for(let n=-264;n<=264;n+=24)
  for(const dx of [-1e-8,0,1e-8])for(const dn of [-1e-8,0,1e-8])check(x+dx,n+dn);
 for(let i=1;i<CANON.water.length;i++){
  const a=CANON.water[i-1],b=CANON.water[i],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(let j=0;j<=128;j++)for(const offset of [-9,-8,-7.999999,-3.37,-3,-.0000001,0,.0000001,3,3.37,7.999999,8,9]){
   check(a[0]+dx*j/128-dn/len*offset,a[1]+dn*j/128+dx/len*offset);
  }
 }
 for(const x of [NaN,Infinity,-Infinity,1e200,-1e200,1001,-1001,null,'17'])for(const n of [0,NaN,Infinity,-1e200,1001,null,'31'])check(x,n);
});
test('nearest water projection returns independent results without contaminating future terrain samples',()=>{
 for(const [x,n] of [[20,10],[-330,240],[NaN,0]]){
  const first=waterAt(x,n),expected=exhaustiveWaterAt(x,n);
  assert.deepEqual(first,expected);
  first.d=-1;first.h=100;first.t=42;
  const second=waterAt(x,n);
  assert.notEqual(first,second);
  assert.deepEqual(second,expected);
 }
});
test('water collision index preserves reach boundaries and exhaustive fallbacks',()=>{
 const original=fs.readFileSync(new URL('../public/blackroot/hub-layout.mjs',import.meta.url),'utf8');
 const start=original.indexOf('export const CANON'),end=original.indexOf('export function bridgeAt(');
 assert(start>=0&&end>start);
 const within=new Function(original.slice(start,end).replace(/\bexport /g,'')+';return waterWithin;')();
 for(let i=1;i<CANON.water.length;i++){
  const a=CANON.water[i-1],b=CANON.water[i],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(let j=0;j<=64;j++)for(const offset of [-9,-8,-7.999999,-3.37,-3,0,3,3.37,7.999999,8,9]){
   const x=a[0]+dx*j/64-dn/len*offset,n=a[1]+dn*j/64+dx/len*offset;
   const distance=exhaustiveWaterAt(x,n).d;
   for(const reach of [-1,0,3,3.37,8,8.000001,12,NaN,Infinity])
    assert.equal(within(x,n,reach),distance<reach,String([x,n,reach]));
  }
 }
});

test('dry measured navigation samples never scan bridge exemptions, while wet and unusual margins retain exact decisions',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-layout.mjs',import.meta.url),'utf8');
 const start=source.indexOf('export const CANON'),end=source.indexOf('export function spawnAt(');
 assert(start>=0&&end>start);
 const measured=source.slice(start,end).replace(/\bexport /g,'')
  .replace('function bridgeAt(x,n,margin=0){','function bridgeAt(x,n,margin=0){counts.bridge++;')
  .replace('function waterWithin(x,n,reach){','function waterWithin(x,n,reach){counts.water++;');
 const counts={bridge:0,water:0},surface=new Function('counts',measured+';return groundAt;')(counts);
 let dry=0,wet=0;
 for(const [x,n,h] of HUB_NAV_POINTS){
  const expected=groundAt(x,n,h,.37);
  if(expected!==null&&exhaustiveWaterAt(x,n).d>=3.37){
   assert.equal(surface(x,n,h,.37),expected);dry++;
  }
 }
 assert(dry>100);
 assert.equal(counts.bridge,0,'dry navigation should not scan bridge exemptions');
 assert.equal(counts.water,dry);
 for(const {at:[x,n,h]} of CANON.crossings){
  for(const dx of [-5,-1,0,1,5])for(const dn of [-5,-1,0,1,5])for(const m of [0,.37,.8,-.75,8,NaN,Infinity]){
   assert.equal(surface(x+dx,n+dn,h,m),groundAt(x+dx,n+dn,h,m));wet++;
  }
 }
 assert(wet>100&&counts.bridge>0);
});

test('Burrow broad phase preserves exhaustive measured surface decisions',()=>{
 const reference=(x,n,h,margin=.37)=>{
  if(![x,n,h].every(Number.isFinite)||x>292.7||x*x/90000+n*n/48400>1)return null;
  if(exhaustiveWaterAt(x,n).d<3+margin&&!bridgeAt(x,n,margin))return null;
  if(Math.hypot(x,n)<4+margin)return null;
  if(STALLS.some(([sx,sn,w,d])=>Math.abs(x-sx)<w/2+margin&&Math.abs(n-sn)<d/2+margin))return null;
  let best=null,cost=Infinity;
  const offer=(height,d)=>{const c=Math.abs(height-h)*4+d*.04;if(c<cost){best=height;cost=c;}};
  for(const c of PUBLIC_COURTS)if(Math.abs(x-c.x)<=c.w/2-margin&&Math.abs(n-c.n)<=c.d/2-margin)offer(c.h,0);
  for(const e of CANON.routes){
   const a=CANON.nodes[e.a],b=CANON.nodes[e.b],dx=b[0]-a[0],dn=b[1]-a[1];
   const t=Math.max(0,Math.min(1,((x-a[0])*dx+(n-a[1])*dn)/(dx*dx+dn*dn||1)));
   const d=Math.hypot(x-a[0]-dx*t,n-a[1]-dn*t);
   if(d<=e.width/2-margin)offer(a[2]+(b[2]-a[2])*t,d);
  }
  return best!==null&&Math.abs(best-h)<1.1?best:null;
 };
 const check=(x,n,h,m)=>assert.equal(groundAt(x,n,h,m),reference(x,n,h,m),JSON.stringify([x,n,h,m]));
 for(let x=-300;x<=300;x+=7)for(let n=-220;n<=220;n+=7)for(const h of [0,6,12,18])check(x,n,h,.37);
 // Probe both sides of the route-index cell boundaries, including negative
 // coordinates and expanded margins (which must use the exhaustive fallback).
 for(let x=-312;x<=312;x+=24)for(let n=-240;n<=240;n+=24)
  for(const dx of [-1e-8,0,1e-8])for(const dn of [-1e-8,0,1e-8])
   for(const h of [0,6,12,18])for(const m of [0,.37,.8,-.75])check(x+dx,n+dn,h,m);
 // Courts can supply surfaces even in cells without a road. Probe their
 // exact margins, corners and degenerate widths before the route edge cases.
 for(const c of PUBLIC_COURTS)for(const m of [0,.37,.8,8,26,32,42])
  for(const delta of [-1e-8,0,1e-8])for(const sx of [-1,1])for(const sn of [-1,1]){
   const x=c.x+sx*(c.w/2-m+delta),n=c.n+sn*(c.d/2-m+delta);
   check(x,n,c.h,m);check(x,c.n,c.h,m);check(c.x,n,c.h,m);
  }
 // Probe the true collision edge, route endpoints and elevation transitions.
 for(const e of CANON.routes){
  const a=CANON.nodes[e.a],b=CANON.nodes[e.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn)||1;
  for(const t of [0,.1,.5,.9,1])for(const m of [0,.37,.8])for(const delta of [-1e-7,0,1e-7])for(const side of [-1,1]){
   const offset=(e.width/2-m+delta)*side;
   check(a[0]+dx*t-dn/len*offset,a[1]+dn*t+dx/len*offset,a[2]+(b[2]-a[2])*t,m);
  }
 }
 for(const [x,n,h] of CANON.crossings.map(c=>c.at))for(let dx=-7;dx<=7;dx+=.5)for(let dn=-7;dn<=7;dn+=.5)check(x+dx,n+dn,h,.37);
 // Every authored navigation attachment, including unusually expanded or
 // invalid margins, must retain the original surface and elevation result.
 for(const [x,n,h] of HUB_NAV_POINTS)for(const d of [-1,-.37,0,.37,1])for(const m of [-1,0,.37,.52,2,8,Infinity,NaN])check(x+d,n-d,h,m);
 for(const invalid of [NaN,Infinity,-Infinity,null,'0']){
  check(invalid,0,0,.37);check(0,invalid,0,.37);check(10,0,invalid,.37);
 }
});

test('derived Burrow guide matches measured public surfaces and all stations',()=>{
 const regenerated=buildHubNavigationData();
 assert.deepEqual(regenerated.points,HUB_NAV_POINTS);
 assert.deepEqual(regenerated.links,HUB_NAV_LINKS);
 for(const s of STATIONS)assert(HUB_NAV_POINTS.some(p=>Math.hypot(p[0]-s.at[0],p[1]-s.at[1],p[2]-s.at[2])<.05),s.id);
});
test('Burrow guide detours around the fountain and water and connects the elevated garden',()=>{
 const sample=[[0,-9,0],[10,0,0],[-163,18,0],[62,28,0],[0,135,12],[225,0,0],[164,-90,0],[288,0,0]];
 const poses=[...sample,...HUB_NAV_POINTS.filter((p,i)=>i%31===0)];
 // Offset samples exercise a live attachment, not just cached graph vertices.
 for(const p of HUB_NAV_POINTS.filter((p,i)=>i%19===0)){
  for(const [dx,dn] of [[.71,.49],[-.69,.43]]){
   const h=groundAt(p[0]+dx,p[1]+dn,p[2]);
   if(h!==null)poses.push([p[0]+dx,p[1]+dn,h]);
  }
 }
 for(const p of poses)for(const id of ['market','workshop','records','gate','garden','care']){
  const route=hubObjectiveRoute({x:p[0],n:p[1],h:p[2]},id);
  assert(route,'No public guide from '+p+' to '+id);
  const goal=STATIONS.find(s=>s.id===id).at,last=route.points.at(-1);
  assert(Math.hypot(last[0]-goal[0],last[1]-goal[1],last[2]-goal[2])<.051);
  let sum=0;
  for(let i=1;i<route.points.length;i++){
   const a=route.points[i-1],b=route.points[i];
   assert(hubNavigationSegment(a,b),'Unsafe guide segment '+a+' -> '+b);
   sum+=Math.hypot(a[0]-b[0],a[1]-b[1]);
  }
  assert(Math.abs(sum-route.distance)<1e-5);
 }
 const state={x:10,n:0,h:0},route=hubObjectiveRoute(state,'workshop');
 assert(route.distance>Math.hypot(173,18)+3,'Fountain detour must not be a direct arrow');
 route.points[1][0]=999;
 assert(hubObjectiveRoute(state,'workshop').points[1][0]!==999,'Caller cannot poison cached graph');
 for(const [x,n,h] of [[170,-30,0],[0,0,0],[294,0,0],[0,135,0],[NaN,0,0]])
  assert.equal(hubObjectiveRoute({x,n,h},'gate'),null);
 assert.equal(hubObjectiveRoute(state,'private'),null);
 assert.deepEqual(state,{x:10,n:0,h:0});
});

test('Burrow priority fields preserve exact measured costs, predecessor ties and unreachable nodes',()=>{
 const reference=(edges,goal)=>{
  const costs=new Float64Array(edges.length).fill(Infinity),next=new Int32Array(edges.length).fill(-1),done=new Uint8Array(edges.length);
  costs[goal]=0;
  for(let count=0;count<edges.length;count++){
   let i=-1,best=Infinity;
   for(let j=0;j<edges.length;j++)if(!done[j]&&costs[j]<best){i=j;best=costs[j];}
   if(i<0)break;done[i]=1;
   for(const [j,w] of edges[i])if(!done[j]&&best+w<costs[j]){costs[j]=best+w;next[j]=i;}
  }
  return {goal,costs,next};
 };
 const edges=HUB_NAV_POINTS.map(()=>[]);
 for(const [i,j] of HUB_NAV_LINKS){
  const a=HUB_NAV_POINTS[i],b=HUB_NAV_POINTS[j],w=Math.hypot(a[0]-b[0],a[1]-b[1]);
  edges[i].push([j,w]);edges[j].push([i,w]);
 }
 for(const station of STATIONS){
  const goal=HUB_NAV_POINTS.findIndex(p=>Math.hypot(p[0]-station.at[0],p[1]-station.at[1])<1e-5&&Math.abs(p[2]-station.at[2])<.05);
  assert(goal>=0,station.id);
  assert.deepEqual(buildHubNavigationField(edges,goal),reference(edges,goal),station.id);
 }
 // Reversed insertion order, an improved tentative cost, and an isolated
 // vertex exercise deterministic ties, stale heap entries and infinity.
 const synthetic=[[[2,1],[1,1],[3,9]],[[3,1]],[[3,1]],[],[]];
 const field=buildHubNavigationField(synthetic,0);
 assert.deepEqual(field,reference(synthetic,0));
 assert.deepEqual([...field.costs],[0,1,1,2,Infinity]);
 assert.deepEqual([...field.next],[-1,0,0,1,-1]);
});

test('settlement objective sample is cached only at the exact current pose and stage',()=>{
 let calls=0,fail=false;
 const read=createSettlementGuideCache((p,stage)=>{
  calls++;if(fail)throw Error('guide failed');
  return stage===2?null:{points:[p.slice(),[0,0,p[2]]],distance:Math.hypot(p[0],p[1])};
 });
 const pose=[-8,-6,1.2],first=read(pose,0);
 for(let i=0;i<100;i++)assert.equal(read([...pose],0),first);
 assert.equal(calls,1);
 pose[0]+=1e-10;const moved=read(pose,0);assert.notEqual(moved,first);assert.equal(moved.x,pose[0]);assert.equal(calls,2);
 assert.deepEqual(first.route.points[0],[-8,-6,1.2]);
 pose[2]+=1e-10;const floor=read(pose,0);assert.notEqual(floor,moved);assert.equal(calls,3);
 const next=read(pose,1);assert.notEqual(next,floor);assert.equal(calls,4);
 const complete=read(pose,2);assert.equal(complete.route,null);assert.equal(read([...pose],2),complete);assert.equal(calls,5);
 fail=true;assert.throws(()=>read(pose,0),/guide failed/);assert.equal(read(pose,2),complete);
 fail=false;assert.notEqual(read(pose,0),first);assert.equal(calls,7);
 const separate=createSettlementGuideCache(()=>null);assert.notEqual(separate(pose,2),complete);
});


/** Exercise actual observer registration and resize closures without a GPU.
 * Initial allocation stays under mount error handling. Later allocations and
 * projection updates must use the same recovery boundary as a failed draw. */
function exerciseSettlementResize(source,fault,initialFault=false){
 const begin=source.indexOf('const viewSize=new T.Vector2()');
 const marker='resize.observe(host);size();',finish=source.indexOf(marker,begin);
 assert(begin>=0&&finish>begin,'production resize closure missing');
 const body=source.slice(begin,finish+marker.length);
 let callback,dead=false,active=true,saveCount=0,projectionCount=0,failure=initialFault?'buffer':null,bufferAttempts=0;
 const errors=[],events=[],sizes=[],host={clientWidth:480,clientHeight:960},win={devicePixelRatio:1},T={Vector2:class{}};
 let width=0,height=0,ratio=0;
 const renderer={
  getSize(out){out.x=width;out.y=height;},
  getPixelRatio(){return ratio;},
  setDrawingBufferSize(w,h,r){bufferAttempts++;if(failure==='buffer')throw Error('buffer allocation fault');width=w;height=h;ratio=r;sizes.push([w,h,r]);},
 };
 const camera={aspect:1,updateProjectionMatrix(){projectionCount++;if(failure==='projection')throw Error('projection fault');}};
 const guard=createSettlementFrameGuard({isDead:()=>dead,pause:()=>{active=false;events.push('pause');},checkpoint:()=>{assert.equal(active,false);saveCount++;events.push('save:exact-pose');},dispose:()=>{dead=true;events.push('dispose');},onError:message=>{errors.push(message);events.push('error');}});
 class Observer{constructor(fn){callback=fn;}observe(target){assert.equal(target,host);}}
 new Function('T','host','window','renderer','camera','frameGuard','ResizeObserver','lifetime','let dead=false,resize=null,density=1.5;const districtMap={render(){}};'+body)(T,host,win,renderer,camera,guard,Observer,{get closed(){return dead;}});
 assert.deepEqual(sizes,[[480,960,1]]);
 for(let i=0;i<100;i++)callback([]);
 assert.equal(bufferAttempts,1);assert.equal(projectionCount,1);assert.equal(saveCount,0);
 host.clientWidth=600;callback([]);assert.deepEqual(sizes.at(-1),[600,960,1]);assert.equal(projectionCount,2);
 host.clientWidth=2000;host.clientHeight=2000;callback([]);
 assert.equal(sizes.at(-1)[2],Math.sqrt(1450000/4000000));assert.equal(projectionCount,3);
 for(let i=0;i<100;i++)callback([]);
 assert.equal(bufferAttempts,3);assert.equal(projectionCount,3);
 failure=fault;host.clientWidth=500;host.clientHeight=960;
 callback([]);
 assert.deepEqual(events,['pause','save:exact-pose','dispose','error']);
 assert.equal(dead,true);assert.equal(active,false);assert.equal(saveCount,1);
 assert.equal(errors.length,1);assert.match(errors[0],fault==='buffer'?/buffer allocation fault/:/projection fault/);
 assert.match(errors[0],/Check save status/);
 const attempts=bufferAttempts,projections=projectionCount;
 for(let i=0;i<100;i++)callback([]);
 guard.fail('late context loss');
 assert.equal(bufferAttempts,attempts);assert.equal(projectionCount,projections);assert.equal(saveCount,1);assert.equal(errors.length,1);
}
for(const file of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
 for(const fault of ['buffer','projection'])test(file+' asynchronous '+fault+' resize failure checkpoints and retires once',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+file,import.meta.url),'utf8');
  exerciseSettlementResize(source,fault);
 });
 test(file+' initial resize allocation still throws to the mount boundary',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+file,import.meta.url),'utf8');
  assert.throws(()=>exerciseSettlementResize(source,'buffer',true),/buffer allocation fault/);
 });
}

/** Actual minimap/HUD functions with real public-surface route geometry and a
 * recording 2D canvas, independent of WebGL and the full application. */
function exerciseBurrowOptionalGuidance(source){
 const start=source.indexOf('function drawMap('),end=source.indexOf('const objectives=',start);
 assert(start>=0&&end>start);
 let calls=0;
 const route=(state,ids)=>{calls++;return hubObjectiveRoutes(state,ids);};
 const GOLD='#ffd37f',BLUE='#91cffa',MINT='#9ad7bc',CREAM='#f9ecd3';
 const refresh=new Function('CANON','STATIONS','nearestStation','objectiveFor','terraceObjectiveFor','hubObjectiveRoutes','GOLD','BLUE','MINT','CREAM','settlementHeadingChanged','drawSettlementHeading',source.slice(start,end)+'return refreshHubHud;')(CANON,STATIONS,nearestStation,objectiveFor,terraceObjectiveFor,route,GOLD,BLUE,MINT,CREAM,settlementHeadingChanged,drawSettlementHeading);
 const strokes=[],stack=[];
 let dash=[],points=[];
 const ctx={strokeStyle:'',lineWidth:1,fillRect(){},fill(){},fillText(){},ellipse(){},arc(){},
  beginPath(){points=[];},moveTo(x,y){points.push([x,y]);},lineTo(x,y){points.push([x,y]);},
  setLineDash(value){dash=[...value];},
  save(){stack.push({dash:[...dash],strokeStyle:this.strokeStyle,lineWidth:this.lineWidth});},
  restore(){const previous=stack.pop();dash=previous.dash;this.strokeStyle=previous.strokeStyle;this.lineWidth=previous.lineWidth;},
  stroke(){strokes.push({color:this.strokeStyle,width:this.lineWidth,dash:[...dash],points:points.map(p=>[...p])});}};
 const view={interact:{disabled:true,style:{},textContent:'',getAttribute(){return this.aria;},setAttribute(_,value){this.aria=value;}},
  location:{textContent:'',dataset:{}},errand:{textContent:''},minimap:{width:260,height:200,getContext(){return ctx;}}};
 let map=null;
 const verify=(state,mainStage,optionalStage)=>{
  strokes.length=0;map=refresh(view,state,mainStage,map,optionalStage);
  const mainId=objectiveFor(mainStage),optional=terraceObjectiveFor(optionalStage);
  assert.equal(view.location.dataset.objective,mainId);
  assert.deepEqual(map.route,hubObjectiveRoute(state,mainId));
  assert.equal(view.location.textContent.endsWith(Math.round(map.route.distance)+' m walk to objective'),true);
  const gold=strokes.find(s=>s.color===GOLD&&s.points.length>1);
  assert(gold);assert.deepEqual(gold.dash,[]);
  const blue=strokes.find(s=>s.color===BLUE&&s.points.length>1);
  if(optional.station){
   assert.deepEqual(map.optionalRoute,hubObjectiveRoute(state,optional.station));
   assert(map.optionalRoute);
   const goal=STATIONS.find(s=>s.id===optional.station).at;
   assert.deepEqual(map.optionalRoute.points.at(-1),goal);
   for(let i=1;i<map.optionalRoute.points.length;i++)assert(hubNavigationSegment(map.optionalRoute.points[i-1],map.optionalRoute.points[i]));
   assert.equal(view.errand.textContent,optional.text+' · '+Math.round(map.optionalRoute.distance)+' m walk');
   assert(blue);assert.deepEqual(blue.dash,[5,4]);assert(blue.width>gold.width);
   assert(strokes.indexOf(blue)<strokes.indexOf(gold));
   const k=Math.min((view.minimap.width-18)/600,(view.minimap.height-12)/440);
   assert.deepEqual(blue.points,map.optionalRoute.points.map(([x,n])=>[view.minimap.width/2+x*k,view.minimap.height/2-n*k]));
  }else{
   assert.equal(map.optionalRoute,null);assert.equal(blue,undefined);assert.equal(view.errand.textContent,optional.text);
   assert(!view.errand.textContent.includes('m walk'));
  }
  assert.equal(stack.length,0);assert.deepEqual(dash,[]);
  const before=calls,old=map;strokes.length=0;
  for(let i=0;i<30;i++)assert.equal(refresh(view,{...state},mainStage,map,optionalStage),old);
  assert.equal(calls,before);assert.equal(strokes.length,0);
 };
 // Use earned stage transitions at valid public locations, including the
 // elevated garden. Main stage is independent of the optional provisions.
 const care=STATIONS.find(s=>s.id==='care').at,garden=STATIONS.find(s=>s.id==='garden').at;
 const state=pose=>({x:pose[0],n:pose[1],h:pose[2]});
 verify(state(SPAWN),0,0);
 verify(state(care),0,1);
 verify(state(garden),1,2);
 verify(state(care),1,3);
 // Resize and movement invalidate both maps; completion does not revive blue.
 view.minimap.width=320;verify(state(care),1,3);
 verify(state(SPAWN),2,3);
 verify(state(SPAWN),3,0);
 // A disconnected or wrong-floor pose never gets a fabricated advisory line.
 strokes.length=0;map=refresh(view,{x:0,n:135,h:0},3,map,1);
 assert.equal(map.route,null);assert.equal(map.optionalRoute,null);
 assert.equal(view.errand.textContent,terraceObjectiveFor(1).text+' · Route unavailable');
 assert(!strokes.some(s=>s.color===BLUE&&s.points.length>1));
}
test('Burrow optional provisions draw collision-checked dashed guidance without replacing gold or reviving completed work',()=>{
 exerciseBurrowOptionalGuidance(fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8'));
});

test('optional provisions browser evidence rejects stale, unearned, duplicate and wrong-floor recovery',async()=>{
 const {validateProvisionsSave,validateProvisionsDraw,validateProvisionsReentry}=await import('./burrow-provisions-browser.cjs');

 const sample=(stage,sessionId,documentAt)=>({
  at:500,roundTripMs:5,documentAt,focused:true,hidden:false,coins:stage===3?12:0,checkpointId:null,hasRiverJourney:false,
  world:{at:'burrow',visited:['burrow'],completed:[],gameDays:0,journey:null},
  hub:{stage:0,terraceErrand:stage,position:[0,135,12],visited:['care','garden']},
  draw:{mode:'hub',active:true,sessionId,frameAt:480,renderedFrames:3,drawCalls:30,triangles:100,stage:0,terraceErrand:stage,position:[0,135,12],station:'garden'},
  hud:{stage:String(stage),text:stage===3?'Terrace provisions complete · 12 coins earned':'Terrace provisions: return the bundle to the Care House · 258 m walk'}
 });
 const fresh={hasSavedProfile:false,coins:undefined,world:null,hub:null,checkpointId:null,hasRiverJourney:false};
 validateProvisionsSave(fresh,0,0,[]);
 validateProvisionsSave({...fresh,hasSavedProfile:true,coins:0},0,0,[]);
 assert.throws(()=>validateProvisionsSave(fresh,1,0,['care']));
 assert.throws(()=>validateProvisionsSave({...fresh,hasSavedProfile:true},0,0,[]));
 assert.throws(()=>validateProvisionsSave({...fresh,coins:12},0,0,[]));
 assert.throws(()=>validateProvisionsSave({...fresh,checkpointId:'unfinished'},0,0,[]));
 const before=sample(2,'first',1000),after=sample(2,'second',2000),exited={...before,draw:null,hud:null};
 validateProvisionsReentry(before,exited,after,0);
 for(const mutate of [
  s=>s.draw.frameAt=-2000,s=>s.draw.active=false,s=>s.draw.drawCalls=0,s=>s.focused=false,s=>s.draw.position[2]=0,
  s=>s.draw.sessionId='first',s=>s.documentAt=1000,s=>s.hub.terraceErrand=1,s=>s.hub.position[0]=1,s=>s.hub.visited=['garden'],
  s=>s.coins=12,s=>s.world.gameDays=1,s=>s.world.completed=['WAY-01'],s=>s.hud.text='Terrace provisions: return the bundle to the Care House · Route unavailable',
  s=>s.draw.stage=1,s=>s.checkpointId='unfinished'
 ]){const bad=JSON.parse(JSON.stringify(after));mutate(bad);assert.throws(()=>validateProvisionsReentry(before,exited,bad,0));}
 const done=sample(3,'second',2000);validateProvisionsSave(done,3,12,['care','garden']);validateProvisionsDraw(done,3,'second');
 const duplicate=JSON.parse(JSON.stringify(done));duplicate.coins=24;assert.throws(()=>validateProvisionsSave(duplicate,3,12,['care','garden']));
 done.hud.text+=' · 1 m walk';assert.throws(()=>validateProvisionsDraw(done,3,'second'));
});


test('settlement objective art only changes on earned stage transitions, not every rendered frame',()=>{
 const GOLD='#ffd37f',BLUE='#7ba5aa';
 const cases=[
  {file:'latchford-scene.mjs',ids:LATCHFORD_STATIONS.map(s=>s.id),stages:[0,1,2,3,4,4,0],select:stage=>latchfordObjective(stage).station},
  {file:'reedbank-scene.mjs',ids:REEDBANK_STATIONS.map(s=>s.id),stages:[0,1,2,3,4,5,5,0],select:stage=>stage<5?reedbankObjective(stage).station:null},
  {file:'millmere-visit.mjs',ids:[0,1],stages:[0,1,2,2,0],select:stage=>stage<2?stage:null}
 ];
 for(const c of cases){
  const source=fs.readFileSync(new URL('../public/blackroot/'+c.file,import.meta.url),'utf8');
  const begin=source.indexOf('const updateObjectiveMarkers=createSettlementStageUpdater('),end=source.indexOf('const tick=frameGuard.wrap',begin);
  assert(begin>=0&&end>begin);assert(source.slice(end).includes('updateObjectiveMarkers(stage);'));
  let writes=0;
  const color=()=>({value:null,set(v){writes++;this.value=v;}});
  const markers=c.ids.map(id=>({id,material:{color:color()},ring:{material:{color:color()}},notice:{material:{color:color()},scale:{value:null,setScalar(v){writes++;this.value=v;}}}}));
  const signs=c.ids.map(()=>({value:null,set visible(v){writes++;this.value=v;}}));
  const update=new Function('createSettlementStageUpdater','town','kitchen','records','signs','latchfordObjective','reedbankObjective','GOLD',source.slice(begin,end)+'return updateObjectiveMarkers;')(createSettlementStageUpdater,{markers},{markers},{markers},signs,latchfordObjective,reedbankObjective,GOLD);
  const millmere=c.file==='millmere-visit.mjs',perStage=markers.length*(millmere?2:3);
  let previous=-1;
  for(const stage of c.stages){
   const before=writes;update(stage);
   assert.equal(writes-before,stage===previous?0:perStage);
   for(let frame=0;frame<120;frame++){
    const count=writes;update(stage);assert.equal(writes,count);
    for(const [i,m] of markers.entries()){
     const chosen=m.id===c.select(stage);
     if(millmere){assert.equal(m.material.color.value,chosen?GOLD:BLUE);assert.equal(signs[i].value,chosen);}
     else{assert.equal(m.ring.material.color.value,chosen?GOLD:BLUE);assert.equal(m.notice.material.color.value,chosen?GOLD:BLUE);assert.equal(m.notice.scale.value,chosen?1.15:.72);}
    }
   }
   previous=stage;
  }
 }
 let attempts=0;const retry=createSettlementStageUpdater(()=>{if(++attempts===1)throw Error('paint');});
 assert.throws(()=>retry(0),/paint/);retry(0);retry(0);assert.equal(attempts,2);
});

test('stationary settlement substeps preserve the exact clock, pose and live surface validation',()=>{
 const read=name=>JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/'+name,import.meta.url),'utf8'));
 const clockAfter=(clock,seconds)=>{let left=seconds;while(left>1e-8){const dt=Math.min(1/120,left);left-=dt;clock+=dt;}return clock;};
 const layoutCases=[
  [createLatchfordLayout(read('latchford-3.0.json')),stepLatchford,LATCHFORD_STATIONS],
  [createReedbankLayout(read('reedbank-kitchen-3.1.json')),stepReedbank,REEDBANK_STATIONS],
  [createMillmereLayout(read('millmere-3.0.json')),stepMillmere,MILLMERE_STATIONS],
 ];
 const idle={x:0,n:0,sprint:true};
 for(const [layout,step,stations] of layoutCases){
  for(const stage of layout.setStage?[0,1,2,3,4,5]:[0]){
   layout.setStage?.(stage);
   for(const start of [undefined,...stations.map(st=>st.at)]){
    const s=layout.spawnAt(start);
    let calls=0;
    const live={...layout,groundAt(...args){calls++;return layout.groundAt(...args);}};
    for(const seconds of [.25,1/30,1/60,1/120]){
     const expected={...s,clock:clockAfter(s.clock,seconds)};
     calls=0;step(s,idle,seconds,live);
     assert.deepEqual(s,expected);
     assert.equal(calls,1,'Each new frame must check the current surface exactly once at rest');
    }
    // A new frame can see changed collision rules; never reuse a prior frame's
    // successful result, even if the player has not moved.
    calls=0;const invalid={...live,groundAt(){calls++;return null;}};
    const expected={...s,clock:clockAfter(s.clock,.25)};
    step(s,idle,.25,invalid);assert.deepEqual(s,expected);assert(calls>1);
   }
  }
 }
 for(const start of [SPAWN,...STATIONS.map(st=>st.at),CANON.nodes.garden_mid,CANON.nodes.home_entry]){
  const s=spawnAt(start);
  for(const seconds of [.25,1/30,1/60,1/120]){
   const expected={...s,clock:clockAfter(s.clock,seconds)};
   stepHub(s,idle,seconds);assert.deepEqual(s,expected);
  }
 }
});


test('settlement presentation station cache uses exact pose, collision stage and mount ownership, never a stale interaction',()=>{
 let calls=0,answer=null;
 const sense=()=>{calls++;return answer;};
 const first=createSettlementStationCache(sense),second=createSettlementStationCache(sense);
 const state={x:1,n:2,h:3,clock:0};
 assert.equal(first(state,0),null);state.clock=1;
 assert.equal(first(state,0),null);assert.equal(calls,1);
 answer={id:'station'};
 assert.equal(second(state,0),answer);assert.equal(calls,2);
 assert.equal(first(state,1),answer);assert.equal(calls,3);
 state.x+=.0000001;assert.equal(first(state,1),answer);assert.equal(calls,4);
 state.n+=.0000001;assert.equal(first(state,1),answer);assert.equal(calls,5);
 state.h+=.0000001;assert.equal(first(state,1),answer);assert.equal(calls,6);
 state.x=NaN;assert.equal(first(state,1),answer);assert.equal(first(state,1),answer);assert.equal(calls,8);
 let attempts=0;const failing=createSettlementStationCache(()=>{if(++attempts===1)throw Error('interrupted');return null;});
 assert.throws(()=>failing({x:0,n:0,h:0},0));assert.equal(failing({x:0,n:0,h:0},0),null);assert.equal(attempts,2);
});

test('settlement station presentation remains exact throughout measured walking, pauses and stage changes',()=>{
 const read=name=>JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/'+name,import.meta.url),'utf8'));
 const cases=[
  [createLatchfordLayout(read('latchford-3.0.json')),stepLatchford,LATCHFORD_STATIONS,[0,1,2,3,4]],
  [createReedbankLayout(read('reedbank-kitchen-3.1.json')),stepReedbank,REEDBANK_STATIONS,[0,1,2,3,4,5]],
  [createMillmereLayout(read('millmere-3.0.json')),stepMillmere,MILLMERE_STATIONS,[0,1,2]],
 ];
 let baseline=0,cached=0;
 for(const [layout,step,stations,stages] of cases){
  const sense=createSettlementStationCache(s=>{cached++;return layout.nearestStation(s);});
  const compare=(s,stage)=>{
   const expected=layout.nearestStation(s);baseline++;
   assert.equal(sense(s,stage),expected);
   // HUD and frame proof may both query the same pose, including null.
   baseline++;assert.equal(sense(s,stage),expected);
  };
  for(const stage of stages){
   layout.setStage?.(stage);
   for(const start of [undefined,...stations.map(st=>st.at)]){
    const s=layout.spawnAt(start);
    for(let i=0;i<120;i++){
     const input=i<30?{x:0,n:0}:i<60?{x:Math.cos(i/9),n:Math.sin(i/9),sprint:i%2===0}:{x:0,n:0};
     step(s,input,[1/120,1/60,1/30][i%3],layout);
     compare(s,stage);
    }
   }
  }
  // Keep exactly the same pose across actual collision-stage transitions.
  const s=layout.spawnAt();
  for(const stage of [...stages,...stages.slice().reverse()]){
   layout.setStage?.(stage);compare(s,stage);
  }
 }
 assert(cached<baseline*.5,'station sensing should not rescan a stationary or already-sampled pose');
});

test('Burrow simultaneous objective routes preserve exact independent guidance and caller ownership',()=>{
 const ids=['market','workshop','records','gate','care','garden','private'];
 const poses=[SPAWN,...STATIONS.map(s=>s.at),...HUB_NAV_POINTS.filter((_,i)=>i%17===0),[0,135,0],[0,-9,12],[NaN,0,0]];
 for(const [x,n,h] of poses){
  const state={x,n,h},before={...state};
  const expected=ids.map(id=>hubObjectiveRoute(state,id));
  const actual=hubObjectiveRoutes(state,ids);
  assert.deepEqual(actual,expected);
  assert.deepEqual(state,before);
  assert.deepEqual(hubObjectiveRoutes(state,[]),[]);
  const duplicates=hubObjectiveRoutes(state,['market','market']);
  assert.deepEqual(duplicates[0],duplicates[1]);
  if(duplicates[0]){
   duplicates[0].points[0][0]=999;
   assert.deepEqual(duplicates[1],expected[0]);
   assert.deepEqual(hubObjectiveRoute(state,'market'),expected[0]);
  }
 }
});

test('settlement camera pinch owns two touch contacts with absolute scale and safe release',()=>{
 for(const mode of ['touch','mouse','pen']){
  const handlers=new Map(),captures=new Set(),starts=[],moves=[],scales=[],ends=[];let blocked=false,fail=false;
  const target={setPointerCapture:id=>{if(fail)throw Error('failed');captures.add(id);},hasPointerCapture:id=>captures.has(id),releasePointerCapture:id=>captures.delete(id)};
  const clear=bindSettlementPointer((t,n,f)=>handlers.set(n,f),target,{blocked:()=>blocked,start:e=>starts.push(e.clientX),move:e=>moves.push(e.clientX),end:()=>ends.push(1),pinch:(f,b)=>scales.push([f,b])});
  const fire=(n,id,x,opts={})=>handlers.get(n)({pointerId:id,pointerType:mode,button:0,buttons:1,isTrusted:true,clientX:x,clientY:0,...opts});
  assert.equal(clear.isPinching(),false);
  fire('pointerdown',1,0,{isTrusted:false});assert.equal(captures.size,0);
  fire('pointerdown',1,0);assert.equal(captures.size,1);assert.equal(clear.isPinching(),false);
  fail=true;fire('pointerdown',2,100);assert.equal(captures.size,1);assert.equal(clear.isPinching(),false);fail=false;
  fire('pointermove',1,10);assert.equal(moves.at(-1),10);
  fire('pointerdown',2,110);
  if(mode==='touch'){
   assert.equal(captures.size,2);assert.deepEqual(scales.at(-1),[1,true]);assert.equal(clear.isPinching(),true);
   fire('pointerdown',3,200);assert.equal(captures.size,2);
   fire('pointermove',2,210);assert.deepEqual(scales.at(-1),[.5,false]);
   fire('pointermove',1,110);assert.deepEqual(scales.at(-1),[1,false]);
   const count=scales.length;fire('pointermove',1,205);assert.equal(scales.length,count);assert.equal(clear.isPinching(),true);
   fire('pointermove',1,190);assert.equal(scales.length,count+1);assert.deepEqual(scales.at(-1),[1,true]);
   fire('pointercancel',1,190,{isTrusted:false});assert.equal(captures.size,2);
   fire('pointerup',2,210);assert.equal(captures.size,1);assert.equal(starts.at(-1),190);assert.equal(clear.isPinching(),false);
   fire('pointermove',1,180);assert.equal(moves.at(-1),180);
  }else{
   assert.equal(captures.size,1);assert.equal(scales.length,0);assert.equal(clear.isPinching(),false);fire('pointermove',1,20,{buttons:2});assert.equal(captures.size,0);fire('pointerdown',1,20);
  }
  blocked=true;fire('pointermove',1,30);assert.equal(captures.size,0);const ended=ends.length;clear();assert.equal(ends.length,ended);assert.equal(clear.isPinching(),false);
 }
});

test('every settlement reduces actual capped framebuffer quality on the first moderate pressure window',()=>{
 const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`expected ${b}, received ${a}`);
 for(const file of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+file,import.meta.url),'utf8');
  const start=source.indexOf('const pressure=hubRenderPressure('),finish=source.indexOf(file==='hub-scene.mjs'?"if(cinematic.status==='playing'){":'const ix=',start);
  assert(start>=0&&finish>start,'production pressure block missing');
  const make=new Function('hubRenderPressure','hubRenderDensity','hubShadowBudget','cap','initial',
   'let density=initial,ratio=Math.min(cap,density),allocations=0,timing=[],pressureHistory=[];'+
   'let shadowBudget={enabled:false,fast:0,slow:0,retired:false};const districtMap={isOpen:()=>false},cinematic={status:"idle"},options={calm:false},sun={castShadow:false};const renderer={shadowMap:{enabled:false},getPixelRatio:()=>ratio},size=()=>{const next=Math.min(cap,density);if(next!==ratio){ratio=next;allocations++;}};'+
   'return {frame:raw=>{'+source.slice(start,finish)+'return {density,ratio,allocations};},resize:newCap=>{cap=newCap;size();}};');
  const sample=(run,ms,count=12)=>{let receipt;for(let i=0;i<count;i++)receipt=run.frame(ms);return receipt;};
  for(const cap of [1,.8,1.2,1.7]){
   const run=make(hubRenderPressure,hubRenderDensity,hubShadowBudget,cap,1.5),base=Math.min(cap,1.5);
   const waiting=sample(run,60,11);close(waiting.ratio,base);assert.equal(waiting.allocations,0);
   const first=run.frame(60),reduced=Math.max(.55,base-.12);
   close(first.density,reduced);close(first.ratio,reduced);assert.equal(first.allocations,1);
   const steady=sample(run,30);close(steady.ratio,reduced);assert.equal(steady.allocations,1);
   const severe=sample(run,125,2),lower=Math.max(.55,reduced*.72);
   close(severe.ratio,lower);assert.equal(severe.allocations,lower===reduced?1:2);
   const recovered=sample(run,16);close(recovered.ratio,lower+.04);
   assert.equal(recovered.allocations,severe.allocations+1);
   for(let i=0;i<20;i++)sample(run,60);
   const floor=sample(run,60);close(floor.density,.55);close(floor.ratio,.55);
   assert.equal(sample(run,60).allocations,floor.allocations);
   run.resize(1.7);close(run.frame(30).ratio,.55);
  }
  // A viewport whose area cap is already below the configured quality floor
  // cannot allocate additional pixels until the viewport or DPR changes.
  const limited=make(hubRenderPressure,hubRenderDensity,hubShadowBudget,.45,1.5);
  const first=sample(limited,60);close(first.density,.55);close(first.ratio,.45);assert.equal(first.allocations,0);
  const stable=sample(limited,60);close(stable.ratio,.45);assert.equal(stable.allocations,0);
  limited.resize(1.5);close(limited.frame(30).ratio,.55);
 }
 close(hubRenderDensity(1.5,60,NaN),1.38);
 close(hubRenderDensity(1.5,60,0),1.38);
 close(hubRenderDensity(1.5,45,1),1.5);
 close(hubRenderDensity(1.5,19,1),1.5);
 close(hubRenderDensity(1.5,16,1),1.54);
});

test('north-up settlement arrows preserve locomotion facing and wrapped redraw thresholds',()=>{
 const close=(a,b)=>assert(Math.abs(a-b)<1e-9);
 for(const [heading,dx,dy] of [[0,0,-1],[-Math.PI/2,1,0],[Math.PI,0,1],[Math.PI/2,-1,0],[-Math.PI/4,Math.SQRT1_2,-Math.SQRT1_2]]){
  const paths=[],strokes=[];let depth=0;
  const ctx={save(){depth++;},restore(){depth--;},setLineDash(d){assert.deepEqual(d,[]);},beginPath(){},moveTo(x,y){paths.push([x,y]);},lineTo(x,y){paths.push([x,y]);},stroke(){strokes.push([this.strokeStyle,this.lineWidth]);}};
  drawSettlementHeading(ctx,[90,70],heading);
  assert.equal(depth,0);assert.equal(paths.length,5);
  close(paths[0][0],90+6*dx);close(paths[0][1],70+6*dy);
  for(const i of [1,3]){close(paths[i][0],90+13*dx);close(paths[i][1],70+13*dy);}
  assert.deepEqual(strokes,[['#10272a',4],['#fff3c3',1.6]]);
 }
 for(const bad of [undefined,NaN,Infinity,-Infinity]){drawSettlementHeading({},[90,70],bad);assert.equal(settlementHeadingChanged(bad,bad),false);assert.equal(settlementHeadingChanged(bad,0),true);assert.equal(settlementHeadingChanged(0,bad),true);}
 assert.equal(settlementHeadingChanged(0,.1),false);
 assert.equal(settlementHeadingChanged(0,.3),true);
 assert.equal(settlementHeadingChanged(Math.PI-.04,-Math.PI+.04),false);
 assert.equal(settlementHeadingChanged(Math.PI-.2,-Math.PI+.2),true);
 for(const heading of [0,Math.PI/2,-Math.PI/2,Math.PI]){
  const x=-Math.sin(heading),n=Math.cos(heading);
  const state={x:0,n:0,h:0,vx:0,vn:0,heading,distance:0,clock:0};
  stepLatchford(state,{x,n},.25,{groundAt:()=>0});
  close(Math.sin(state.heading),Math.sin(heading));close(Math.cos(state.heading),Math.cos(heading));
  assert(state.x*x+state.n*n>0);
 }
 for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  assert.match(source,/drawSettlementHeading\(g,/);
  assert.match(source,/settlementHeadingChanged\(lastMap\.heading,/);
 }
});

test('settlement movement follows the displayed camera while a new orbit is still damping',()=>{
 const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
 for(const yaw of [0,.2,Math.PI/2,Math.PI,-Math.PI/2,-2.8]){
  for(const orbit of [0,Math.PI/2,Math.PI,-Math.PI/2]){
   for(const [x,n] of [[0,1],[1,0],[0,-1],[-1,0],[.3,.4],[.01,-.02],[0,0]]){
    for(const sprint of [false,true]){
     const look={x:12,y:1.3,z:-6},eye={x:12+Math.sin(yaw)*8,y:6,z:-6+Math.cos(yaw)*8};
     const input=settlementCameraInput(x,n,sprint,eye,look,orbit);
     close(input.x,x*Math.cos(yaw)-n*Math.sin(yaw));
     close(input.n,x*Math.sin(yaw)+n*Math.cos(yaw));
     close(Math.hypot(input.x,input.n),Math.hypot(x,n));assert.equal(input.sprint,sprint);
    }
   }
  }
 }
 // A vertical view has no horizontal bearing; retain the existing orbit
 // fallback rather than divide by zero or inject movement.
 const look={x:3,y:1,z:4};
 const fallback=settlementCameraInput(0,1,true,{x:3,y:5,z:4},look,Math.PI/2);
 close(fallback.x,-1);close(fallback.n,0);assert.equal(fallback.sprint,true);
});

test('all four settlement movement call sites use the previous displayed bearing',()=>{
 for(const file of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+file,import.meta.url),'utf8');
  const line=source.split('\n').find(line=>/if\(dt>0(?:&&!districtMap\.isOpen\(\))?\)step(Hub|Latchford|Reedbank|Millmere)\(/.test(line));
  assert(line,file);
  const match=line.match(/step(?:Hub|Latchford|Reedbank|Millmere)\((?:state|s),(.+),dt(?:,layout)?\);/);
  assert(match,file);
  const convert=new Function('settlementCameraInput','ix','yn','sprint','keys','camera','look','orbit','return '+match[1]);
  // The player just rotated the requested orbit by 180 degrees. Until the
  // next draw, pressing forward must still walk up the visible screen.
  const input=convert(settlementCameraInput,0,1,false,new Set(),{position:{x:0,y:5,z:10}},{x:0,y:1,z:0},Math.PI);
  assert(input.n>.999&&Math.abs(input.x)<1e-9,file);
  // Run the exact emitted movement vector through real Burrow locomotion
  // on its measured public spawn, without a lane snap or input teleport.
  const state=spawnAt(SPAWN);
  stepHub(state,input,.25);
  assert(state.n>SPAWN[1]&&state.n<SPAWN[1]+1.8,file);
  assert(Math.abs(state.x-SPAWN[0])<1e-9,file);
 }
});

import {settlementGuideStick,createSettlementGuideMarker,burrowGuideSample,BURROW_GUIDE_INTERMEDIATE_GAIN} from '../public/blackroot/hub-layout.mjs';
import {createLatchfordObjectiveGuide,latchfordPosition} from '../public/blackroot/latchford-layout.mjs';
import {createReedbankObjectiveGuide,reedbankPosition} from '../public/blackroot/reedbank-layout.mjs';

test('Latchford and Reedbank analogue guidance reaches every measured optional objective at realistic held-input intervals',()=>{
 const ls=JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/latchford-3.0.json',import.meta.url)));
 const rs=JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/reedbank-kitchen-3.1.json',import.meta.url)));
 let approaches=0;
 for(const isL of [true,false]){
  const layout=isL?createLatchfordLayout(ls):createReedbankLayout(rs);
  const guide=isL?createLatchfordObjectiveGuide(layout):createReedbankObjectiveGuide(layout);
  const position=isL?latchfordPosition:reedbankPosition,objective=isL?latchfordObjective:reedbankObjective,step=isL?stepLatchford:stepReedbank;
  for(const interval of [.15,.25,.5])for(const angle of [0,1.4,3.1])for(const sprint of [false,true]){
   if(!isL)layout.setStage(0);
   const state=layout.spawnAt(),eye={x:Math.sin(angle),z:Math.cos(angle)},look={x:0,z:0};
   for(let stage=0;stage<(isL?4:5);stage++){
    if(!isL)layout.setStage(stage);
    assert.notEqual(layout.groundAt(...position(state)),null);
    let done=false;
    for(let elapsed=0;elapsed<70;elapsed+=interval){
     const pose=position(state),route=guide(pose,stage),station=layout.nearestStation(state);
     const ready=Boolean(route&&station?.id===objective(stage).station&&(isL||route.points.length===1));
     const target=settlementGuideStick(route,pose,ready,eye,look,angle,sprint);
     if(ready){assert.equal(target,null);done=true;break;}
     assert(target&&Math.hypot(target.x,target.n)<=1+1e-9,'missing/invalid advice '+[isL,stage,interval,angle,sprint,pose]);
     const input=settlementCameraInput(target.x,target.n,sprint,eye,look,angle);
     for(let left=interval;left>1e-8;){const dt=Math.min(.05,left);step(state,input,dt,layout);left-=dt;}
     assert.notEqual(layout.groundAt(...position(state)),null,'guidance must not cross measured solids');
    }
    assert(done,'approach did not complete '+[isL,stage,interval,angle,sprint,position(state)]);
    approaches++;
    for(let i=0;i<10;i++)step(state,{x:0,n:0},.05,layout);
   }
   const final=position(state);
   if(!isL)layout.setStage(5);
   assert.equal(guide(final,isL?4:5),null);
   assert.equal(settlementGuideStick(null,final,false,eye,look,angle,sprint),null);
  }
 }
 assert.equal(approaches,162);
});

test('shared settlement marker follows displayed camera, does not intercept input and clears on completion',()=>{
 const marker={style:{},dataset:{},setAttribute(name,value){this[name]=value;}},joystick={ownerDocument:{createElement:()=>marker},append(value){assert.equal(value,marker);}},location={textContent:''};
 const project=createSettlementGuideMarker(joystick,location),pose=[0,0,0],route={station:'task',points:[pose,[0,2,0]],distance:2};
 const sample={route,pose,ready:false,base:'Public room'};
 const look={x:0,z:0};
 project(sample,{x:0,z:1},look,Math.PI);
 assert.equal(marker.hidden,false);assert.equal(marker['aria-hidden'],'true');assert(marker.style.cssText.includes('pointer-events:none'));
 assert.equal(marker.style.transform,'translate(-50%,-50%) translate(0.00px,-48.00px)');assert(location.textContent.includes('Stick: forward'));
 project(sample,{x:1,z:0},look,0,true);
 assert.equal(marker.style.transform,'translate(-50%,-50%) translate(24.69px,0.00px)');assert(location.textContent.includes('Stick: right'));
 project({...sample,ready:true},{x:1,z:0},look,0);assert.equal(marker.hidden,true);assert.equal(location.textContent,'Public room · Interact now');
 project({route:null,pose,ready:false,base:'Free exploration'},{x:1,z:0},look,0);assert.equal(marker.hidden,true);assert.equal(location.textContent,'Free exploration');
});

test('Burrow joystick guidance follows the existing measured minimap route without additional path searches',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('function refreshHubHud('),end=source.indexOf('const objectives=',start);
 assert(start>=0&&end>start);
 let routeCalls=0,approaches=0,physicsCalls=0;
 const refresh=new Function('nearestStation','objectiveFor','terraceObjectiveFor','hubObjectiveRoutes','settlementHeadingChanged','drawMap',source.slice(start,end)+'return refreshHubHud;')(
  nearestStation,objectiveFor,terraceObjectiveFor,(state,ids)=>{routeCalls++;return hubObjectiveRoutes(state,ids);},settlementHeadingChanged,()=>{});
 const view={interact:{disabled:true,style:{},textContent:'',getAttribute(){return this.aria;},setAttribute(_,value){this.aria=value;}},location:{textContent:'',dataset:{}},errand:{textContent:''},minimap:{width:260,height:200}};
 const walk=(from,stage,hold,sprint,angle)=>{
  const state=spawnAt(from),goal=objectiveFor(stage),eye={x:Math.sin(angle)*10,z:Math.cos(angle)*10},look={x:0,z:0};
  let map=null,arrived=false;
  for(let i=0;i<=Math.ceil(180/hold);i++){
   const station=nearestStation(state)?.id??null;
   if(station===goal){arrived=true;assert.equal(burrowGuideSample(map,stage,station).ready,true);break;}
   map=refresh(view,state,stage,map,3);
   const calls=routeCalls,sample=burrowGuideSample(map,stage,station);
   assert.equal(sample.route,map.route);
   assert.equal(sample.ready,false);
   const target=settlementGuideStick(sample.route,sample.pose,sample.ready,eye,look,angle,sprint,BURROW_GUIDE_INTERMEDIATE_GAIN);
   assert(target,'measured route must provide a stick bearing');
   assert.equal(routeCalls,calls,'projection cannot search the graph');
   let remaining=hold;
   while(remaining>1e-8){
    const dt=Math.min(.05,remaining);remaining-=dt;
    stepHub(state,settlementCameraInput(target.x,target.n,sprint,eye,look,angle),dt);physicsCalls++;
    assert.notEqual(groundAt(...pos(state)),null,'movement must remain on the measured public surface');
   }
  }
  assert(arrived,JSON.stringify({from,stage,hold,sprint,angle,position:pos(state)}));
  approaches++;
 };
 for(let stage=0;stage<4;stage++){
  const from=stage?STATIONS.find(s=>s.id===objectiveFor(stage-1)).at:SPAWN;
  for(const hold of [.15,.25,.5])for(const sprint of [false,true])for(const angle of [0,1.3,-2.1])walk(from,stage,hold,sprint,angle);
  for(const station of STATIONS)for(const hold of [.15,.5])walk(station.at,stage,hold,false,0);
 }
 assert.equal(approaches,160);
 assert(physicsCalls>0&&routeCalls>0);
 console.log('Burrow guide verification:',JSON.stringify({approaches,physicsCalls,routeCalls}));
});
test('Burrow joystick marker clears on changed objectives, unavailable routes and real interaction readiness',()=>{
 const state=spawnAt(SPAWN),route=hubObjectiveRoute(state,'market'),map={stage:0,x:state.x,n:state.n,height:state.h,route};
 const marker={style:{},dataset:{},setAttribute(key,value){this[key]=value;}};
 const joystick={ownerDocument:{createElement(){return marker;}},append(node){assert.equal(node,marker);}};
 const location={textContent:''},project=createSettlementGuideMarker(joystick,location),eye={x:0,z:10},look={x:0,z:0};
 project(burrowGuideSample(map,0,null),eye,look,0);
 assert.equal(marker.hidden,false);assert.equal(marker.style.cssText.includes('pointer-events:none'),true);
 assert(location.textContent.includes('Stick:'));
 const before=marker.style.transform;
 project(burrowGuideSample(map,0,null),{x:10,z:0},look,Math.PI/2);
 assert.notEqual(marker.style.transform,before);
 project(burrowGuideSample(map,1,'market'),eye,look,0);
 assert.equal(marker.hidden,true);assert.equal(location.textContent,'');
 project(burrowGuideSample({...map,route:null},0,null),eye,look,0);
 assert.equal(marker.hidden,true);assert.equal(location.textContent,'');
 project(burrowGuideSample(map,0,'market'),eye,look,0);
 assert.equal(marker.hidden,true);assert.equal(location.textContent,'Main objective · Interact now');
 assert.equal(burrowGuideSample(map,0,'care').ready,false);
 assert.equal(burrowGuideSample(null,1,null).route,null);
 assert.equal(burrowGuideSample(null,1,'workshop').ready,true);
});

test('settlement camera wheel normalizes units and owns only cancellable trusted vertical input',()=>{
 const target={clientHeight:320},deltas=[];let handler,locked=false;
 bindSettlementWheel((t,n,f,o)=>{assert.equal(t,target);assert.equal(n,'wheel');assert.deepEqual(o,{passive:false});handler=f;},target,{blocked:()=>locked,adjust:d=>deltas.push(d)});
 const send=(overrides={},expected=null)=>{
  let prevented=false;const before=deltas.length;
  handler({isTrusted:true,cancelable:true,defaultPrevented:false,deltaMode:0,deltaX:0,deltaY:50,preventDefault(){prevented=true;},...overrides});
  assert.equal(prevented,expected!==null);assert.equal(deltas.length,before+(expected!==null?1:0));
  if(expected!==null)assert(Math.abs(deltas.at(-1)-expected)<1e-10);
 };
 send({},.75);send({deltaY:-50},-.75);send({deltaY:2000},1.8);send({deltaY:-2000},-1.8);
 send({deltaMode:1,deltaY:2},.48);send({deltaMode:2,deltaY:1},1.8);
 for(const e of [{isTrusted:false},{cancelable:false},{defaultPrevented:true},{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{deltaX:80},{deltaY:0},{deltaY:NaN},{deltaX:Infinity},{deltaMode:3}])send(e);
 locked=true;send();locked=false;send({},.75);
 for(const name of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name,import.meta.url),'utf8');
  assert.equal((source.match(/bindSettlementWheel\(listen,renderer\.domElement,/g)||[]).length,1,name);
  assert(!source.includes("listen(renderer.domElement,'wheel'"),name);
 }
});

test('settlement camera snaps only on a new mount, not on a zero-delta recovery frame',()=>{
 const damping=createSettlementCameraDamping();
 assert.equal(damping(hubFrameSeconds(0)),1);
 const normal=1-Math.exp(-.016*6);
 assert.equal(damping(hubFrameSeconds(16)),normal);
 for(const raw of [0,1601,NaN,Infinity,-1,0])assert.equal(damping(hubFrameSeconds(raw)),0);
 assert.equal(damping(hubFrameSeconds(16)),normal);
 assert.equal(damping(hubFrameSeconds(250)),1-Math.exp(-.1*6));
 assert.equal(createSettlementCameraDamping()(0),1);
 for(const name of ['hub-scene.mjs','latchford-scene.mjs','reedbank-scene.mjs','millmere-visit.mjs']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name,import.meta.url),'utf8');
  assert.equal((source.match(/const cameraDamping=createSettlementCameraDamping\(\);/g)||[]).length,1,name);
  assert(source.includes('const f=cameraDamping(dt);'),name);
  assert(source.includes('camera.position.lerp(desired,f);look.lerp(target,f);'),name);
  assert(!source.includes('camera.position.lerp(desired,f||1)'),name);
 }
});

test('Latchford and Reedbank HUD follows drawn station boundaries without per-frame route refresh',()=>{
 const read=name=>JSON.parse(fs.readFileSync(new URL('../public/blackroot/canon/'+name,import.meta.url),'utf8'));
 const cases=[
  [createLatchfordLayout(read('latchford-3.0.json')),stepLatchford,LATCHFORD_STATIONS],
  [createReedbankLayout(read('reedbank-kitchen-3.1.json')),stepReedbank,REEDBANK_STATIONS],
 ];
 for(const [layout,step,stations] of cases){
  let frames=0,boundaries=0,refreshes=0,projects=0;
  for(const hz of [30,60,90])for(const st of stations)for(const [x,n] of [[1,0],[-1,0],[0,1],[0,-1]]){
   const s=layout.spawnAt(st.at);let visible=null,previous;
   const sense=createSettlementStationCache(layout.nearestStation);
   const update=createSettlementHudCadence(station=>{visible=station?.id??null;refreshes++;},()=>{projects++;});
   for(let i=0;i<2*hz;i++){
    step(s,i<hz?{x,n}:{x:-x,n:-n},1/hz,layout);
    const station=sense(s,0),id=station?.id??null;
    update(i*1000/hz,station,i===0);
    assert.equal(visible,id,'The drawn station and interaction affordance must agree');
    if(i&&previous!==id)boundaries++;
    previous=id;frames++;
   }
  }
  assert(boundaries>0,'Measured walk must exercise actual station changes');
  assert(refreshes<frames*.2,'Do not solve guidance every frame');
  assert.equal(refreshes+projects,frames);
 }
 let refreshes=0,projects=0;
 const update=createSettlementHudCadence(()=>refreshes++,()=>projects++);
 update(0,{id:'desk'},true);update(16,{id:'desk'});update(32,{id:'desk'},true);
 update(48,null);update(64,null);update(200,null);
 assert.equal(refreshes,4);assert.equal(projects,2);
});

test('settlement control availability follows live gates independently of HUD cadence',()=>{
 let blocked=false,writes=0;
 const button=()=>{let disabled=false;return {get disabled(){return disabled;},set disabled(v){disabled=v;writes++;}};};
 const controls=[button(),button(),button()],sync=createSettlementControlSync(...controls,()=>blocked);
 const expect=values=>assert.deepEqual(controls.map(c=>c.disabled),values);
 sync(null);expect([true,false,false]);
 sync({id:'station'});expect([false,false,false]);
 blocked=true;sync();expect([true,true,true]);
 const before=writes;for(let i=0;i<180;i++)sync();assert.equal(writes,before);
 blocked=false;sync();expect([false,false,false]);
 sync(null);expect([true,false,false]);
 blocked=true;sync({id:'other'});expect([true,true,true]);
 blocked=false;sync();expect([false,false,false]);
});

for(const name of ['latchford-scene','reedbank-scene']){
 test(name+' blocks visible controls on a failed save and rejects inactive or retired departure',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  const f=settlementSaveFixture(source);
  f.setFailed(true);assert.equal(f.tick(26),undefined);
  assert.deepEqual([f.interact.disabled,f.run.disabled,f.exit.disabled],[true,true,true]);
  f.setFailed(false);f.setActive(false);
  f.fire(f.exit,'click');assert.equal(f.calls.exit,0);assert.equal(f.calls.save,0);
  f.setActive(true);f.retire();
  f.fire(f.exit,'click');assert.equal(f.calls.exit,0);assert.equal(f.calls.save,0);
  assert(source.includes('updateHud(now,station);syncControls(station);'));
  assert(source.includes('endDrag();syncControls();frameLoop?.setActive(active);'));
 });
}


test('Burrow live action gates reject inactive or retired departure and refresh on blocked frames',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const f=settlementSaveFixture(source);
 f.setFailed(true);assert.equal(f.tick(26),undefined);
 assert.deepEqual([f.interact.disabled,f.run.disabled,f.exit.disabled],[true,true,true]);
 f.setFailed(false);f.setActive(false);f.fire(f.exit,'click');assert.equal(f.calls.exit,0);assert.equal(f.calls.save,0);
 f.setActive(true);f.retire();f.fire(f.exit,'click');assert.equal(f.calls.exit,0);assert.equal(f.calls.save,0);
});

test('Burrow shares drawn station with live HUD, forcing quest changes without per-frame route refresh',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('const updateHud=createSettlementHudCadence('),end=source.indexOf('\n // Optional authoring preview;',start);
 const sampleStart=source.indexOf('const sensed=nearestStation(state)??null;'),sampleEnd=source.indexOf('\n  // Reproject',sampleStart);
 assert(start>=0&&end>start&&sampleStart>=0&&sampleEnd>sampleStart);
 const run=new Function('createSettlementHudCadence','createSettlementControlSync',
 'let stage=0,terraceErrand=0,lastMap=null,state={distance:0},hud={},sample=null,reads=0,refreshes=0;const msg={style:{},dismissAt:4};const pin=null,pinStatus={textContent:""};const interact={disabled:true},sprint={disabled:false},exit={disabled:false};const syncControls=createSettlementControlSync(interact,sprint,exit,()=>false);const nearestStation=()=>{reads++;return sample;};const refreshHubHud=(h,s,stage,map,terraceErrand,st)=>{refreshes++;return {stage,terraceErrand,station:st?.id??null};};'+source.slice(start,end)+'return (now,st,main=stage,optional=terraceErrand,distance=0,reply=false)=>{state.distance=distance;if(reply)msg.dismissAt=distance+6;sample=st;stage=main;terraceErrand=optional;'+source.slice(sampleStart,sampleEnd)+'return {station,visible:lastMap.station,disabled:interact.disabled,reads,refreshes,opacity:msg.style.opacity};};')(createSettlementHudCadence,createSettlementControlSync);
 const market={id:'market'};let receipt=run(0,null);assert.equal(receipt.visible,null);assert.equal(receipt.disabled,true);
 receipt=run(16,market);assert.equal(receipt.visible,'market');assert.equal(receipt.disabled,false);
 receipt=run(32,market);assert.equal(receipt.refreshes,2);
 receipt=run(48,market,1);assert.equal(receipt.refreshes,3);
 receipt=run(64,market,1,1);assert.equal(receipt.refreshes,4);
 receipt=run(80,null);assert.equal(receipt.visible,null);assert.equal(receipt.disabled,true);
 for(let i=1;i<=120;i++)receipt=run(80+i*16,null);
 assert.equal(receipt.reads,126);assert(receipt.refreshes<25);
 assert.equal(receipt.opacity,'1');
 assert.equal(run(2100,null,1,1,4).opacity,'0');
 assert.equal(run(2200,market,1,1,7,true).opacity,'1');
 assert.equal(run(2300,null,1,1,12.9).opacity,'1');
 assert.equal(run(2400,null,1,1,13).opacity,'0');
});

 // Exercise the actual production lifecycle, live action gate and frame
 // prelude together. No physics/rendering is mocked as an acceptance pass:
 // reaching the end of the prelude means the frame would proceed to them.
function settlementVisibilityRaceFixture(source){
 const gate=source.match(/const (pointerBlocked|blocked)=\(\)=>[^;]+;/);
 const lifecycleStart=source.indexOf('const setActive=value=>');
 const lifecycleEnd=source.indexOf("listen(window,'blur',",lifecycleStart);
 const frameStart=source.indexOf('const tick=frameGuard.wrap(now=>{');
 const frameEnd=source.indexOf('const pressure=',frameStart);
 assert(gate&&lifecycleStart>=0&&lifecycleEnd>lifecycleStart&&frameStart>=0&&frameEnd>frameStart);
 const definition=gate[0],name=gate[1];
 return new Function(
  'const document={hidden:false},window={__madgerNativeActive:true},lifetime={closed:false},cinematic={status:"idle"},districtMap={isOpen:()=>false};'+
  'let active=true,dead=false,exiting=false,pageHidden=false,last=100,timing=[],pressureHistory=[],saves=0,clears=0,frames=[],syncs=0;'+
  'const state={vx:2,vn:3},s=state,options={isSaveBlocked:()=>false},keys={clear(){clears++;}},clearJoy=()=>{},endDrag=()=>{},clearInput=()=>{keys.clear();s.vx=s.vn=0;},audio={ambience:{pause(){}}},save=()=>saves++,frameLoop={setActive:v=>frames.push(v)},syncControls=()=>syncs++,hubFrameSeconds=ms=>ms/1000;'+
  definition+source.slice(lifecycleStart,lifecycleEnd)+
  'const tick=now=>{'+source.slice(frameStart+'const tick=frameGuard.wrap(now=>{'.length,frameEnd)+'return true;};'+
  'return {blocked:'+name+',tick,visibility:v=>{document.hidden=v;},event:syncActivity,read:()=>({active,last,saves,clears,frames:[...frames],syncs,vx:state.vx,vn:state.vn}),native:v=>{nativeActive=v;syncActivity();}};'
 )();
}
function exerciseSettlementVisibilityRace(source,checkActions){
 const f=settlementVisibilityRaceFixture(source);
 assert.equal(f.blocked(),false);assert.equal(f.tick(116),true);
 f.visibility(true);
 if(checkActions)assert.equal(f.blocked(),true,'No new input or quest/exit action before visibility event');
 assert.equal(f.tick(132),undefined,'Hidden frame must not reach physics or rendering');
 let r=f.read();assert.equal(r.active,false);assert.equal(r.last,0);assert.equal(r.saves,1);assert.equal(r.clears,1);assert.equal(r.vx,0);assert.equal(r.vn,0);assert.deepEqual(r.frames,[false]);
 f.event();assert.equal(f.read().saves,1,'Delayed event must not save twice');assert.equal(f.read().clears,1);
 f.native(false);f.visibility(false);f.event();assert.equal(f.blocked(),true,'Visibility must not override native suspension');
 f.native(true);assert.equal(f.blocked(),false);assert.equal(f.tick(148),true);r=f.read();
 assert.equal(r.saves,1);assert.deepEqual(r.frames,[false,true]);assert.equal(r.vx,0);assert.equal(r.vn,0);
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 for(const checkActions of [true,false])test(name+' visibility race '+(checkActions?'new action':'queued frame'),()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  exerciseSettlementVisibilityRace(source,checkActions);
 });
}


test('settlement checkpoint retries rejected stationary and subthreshold forced samples',async()=>{
 const writes=[];let result=false;
 const save=createSettlementPositionCheckpoint([0,0,0],p=>{writes.push(p);return result;},.25,3);
 save([.01,0,0]);assert.equal(writes.length,0);
 save([.01,0,0],true);save([.01,0,0]);assert.equal(writes.length,2);
 result=true;save([.01,0,0]);save([.01,0,0]);assert.equal(writes.length,3);
 save([.01,0,.3]);assert.equal(writes.length,4);
});
test('settlement pending exact sample does not multiply periodic writes and forced saves remain exact',async()=>{
 const writes=[],pending=[];
 const save=createSettlementPositionCheckpoint([0,0,0],p=>{writes.push(p);return new Promise(resolve=>pending.push(resolve));},.06);
 save([1,0,0]);save([1,0,0]);save([1.01,0,0]);assert.equal(writes.length,1);
 save([1.01,0,0],true);assert.deepEqual(writes,[[1,0,0],[1.01,0,0]]);
 pending[0](true);pending[1](true);await Promise.resolve();save([1.01,0,0]);assert.equal(writes.length,2);
});
test('settlement newer acknowledgement cannot be replaced by an obsolete successful sample',async()=>{
 const writes=[],pending=[];
 const save=createSettlementPositionCheckpoint([0,0,0],p=>{writes.push(p);return new Promise(resolve=>pending.push(resolve));},.06);
 save([1,0,0]);save([2,0,0]);pending[1](true);await Promise.resolve();pending[0](true);await Promise.resolve();
 save([2,0,0]);assert.equal(writes.length,2);
});
test('settlement older success cannot erase a newer failed receipt; rejected promises retry',async()=>{
 const writes=[],pending=[];
 const save=createSettlementPositionCheckpoint([0,0,0],p=>{writes.push(p);return new Promise((resolve,reject)=>pending.push({resolve,reject}));},.06);
 save([1,0,0]);save([2,0,0]);pending[1].reject(Error('storage'));await Promise.resolve();pending[0].resolve(true);await Promise.resolve();
 save([2,0,0]);assert.equal(writes.length,3);pending[2].resolve(true);await Promise.resolve();save([2,0,0]);assert.equal(writes.length,3);
});
test('settlement checkpoint owns its sampled array and retains synchronous error handling',()=>{
 const writes=[];let fail=true;
 const save=createSettlementPositionCheckpoint([0,0,0],p=>{writes.push([...p]);p[0]=999;if(fail)throw Error('storage');return true;},.06);
 const pose=[1,0,0];assert.throws(()=>save(pose));assert.deepEqual(pose,[1,0,0]);fail=false;save(pose);save(pose);assert.equal(writes.length,2);
});

test('Burrow held-touch guidance clears measured bridge and gate turns without per-frame path searches',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('function refreshHubHud('),end=source.indexOf('const objectives=',start);
 assert(start>=0&&end>start);
 let queries=0;
 const refresh=new Function('nearestStation','objectiveFor','terraceObjectiveFor','hubObjectiveRoutes','settlementHeadingChanged','drawMap',source.slice(start,end)+'return refreshHubHud;')(
  nearestStation,objectiveFor,terraceObjectiveFor,(s,ids)=>{queries++;return hubObjectiveRoutes(s,ids);},settlementHeadingChanged,()=>{});
 const cases=[
  {p:[260.12,-24.83,0],stage:3,sprint:true,hz:4,orbit:0},
  {p:[260.12,-24.83,0],stage:3,sprint:true,hz:10,orbit:.73},
  {p:[-86,-56,0],stage:0,sprint:false,hz:10,orbit:.73},
  {p:[-86,-56,0],stage:2,sprint:false,hz:10,orbit:.73},
  {p:[-77.88,-164.83,8.808],stage:3,sprint:true,hz:10,orbit:.73},
  {p:[-182.232941,133.258235,18],stage:1,sprint:true,hz:10,orbit:.73},
  {p:[-182.232941,133.258235,18],stage:3,sprint:true,hz:10,orbit:.73},
 ];
 for(const {p,stage,sprint,hz,orbit} of cases){
  const state=spawnAt(p),eye={x:Math.sin(orbit)*10,z:Math.cos(orbit)*10},look={x:0,z:0};
  const view={interact:{style:{},getAttribute(){return this.aria;},setAttribute(_,v){this.aria=v;}},location:{dataset:{}},errand:{},minimap:{width:260,height:200}};
  let map=null,station,marker,move={x:0,n:0},hit=false;
  const hud=createSettlementHudCadence(()=>{map=refresh(view,state,stage,map,3,station);},()=>{});
  for(let i=0;i<=180*hz;i++){
   station=nearestStation(state);
   if(station?.id===objectiveFor(stage)){hit=true;break;}
   hud(i*1000/hz,station);
   const before=queries,sample=burrowGuideSample(map,stage,station?.id);
   marker=settlementGuideStick(sample.route,sample.pose,sample.ready,eye,look,orbit,sprint,BURROW_GUIDE_INTERMEDIATE_GAIN);
   assert.equal(queries,before,'Marker projection must not search the graph');
   if(i%hz===0){
    assert(marker,'Missing advisory marker');
    // Pixel-rounded, one-second held touch; no automatic steering in gameplay.
    move=settlementCameraInput(Math.round(marker.x*4800)/4800,Math.round(marker.n*4800)/4800,sprint,eye,look,orbit);
   }
   stepHub(state,move,1/hz);
   assert.notEqual(groundAt(...pos(state)),null,'Movement left measured public surfaces');
  }
  assert(hit,'Held marker stalled: '+JSON.stringify({p,stage,hz,sprint,orbit,final:pos(state)}));
  // Repeated stationary HUD samples cannot issue additional graph searches.
  map=refresh(view,state,stage,map,3,station);const count=queries,drawn=map;
  for(let i=0;i<30;i++)assert.equal(refresh(view,state,stage,map,3,station),drawn);
  assert.equal(queries,count);
 }
});

test('all settlement lifecycle event faults checkpoint and retire the failed surface before reentry',()=>{
 for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  for(const [suspend,resume] of [['blur','focus'],['visibilitychange','visibilitychange'],['madger-native-lifecycle','madger-native-lifecycle'],['pagehide','pageshow']]){
   const event=(f,name,active)=>{
    if(name==='visibilitychange'){if(active)f.show();else f.hide();}
    f.fire(name,{detail:{active}});
   };
   for(const [phase,site] of [['suspend','controls'],['suspend','frame'],['suspend','save'],['resume','controls'],['resume','frame']]){
    const f=settlementLifecycleFixture(source),p=[.01,.01,0],label=name+' '+suspend+' '+phase+' '+site;
    if(phase==='resume')event(f,suspend,false);
    const before=f.writes.length;f.move(p);f.failAt(site);
    event(f,phase==='resume'?resume:suspend,phase==='resume');
    assert.equal(f.active(),false,label);
    assert.equal(f.listenerCount(),0,label);
    assert.deepEqual(f.cleanup,name==='hub-scene'?['frame','resize','meshes','shadow','renderer','context','root']:['frame','resize','meshes','renderer','context','root'],label);
    assert.equal(f.errors.length,1,label);
    assert.match(f.errors[0],new RegExp('controlled lifecycle '+site));
    assert.match(f.errors[0],/Check save status/);
    const writes=f.writes.slice(before);
    assert.deepEqual(writes,site==='save'?[p,p]:[p],label);
    if(site==='save')assert.match(f.errors[0],/save request failed/);
    f.failAt(null);f.move([3,4,0]);
    f.stale('focus');f.stale('pageshow');f.stale('madger-native-lifecycle',{detail:{active:true}});f.stale('blur');f.dispose();
    assert.equal(f.active(),false,label);assert.deepEqual(f.writes.slice(before),writes,label);
    assert.equal(f.errors.length,1,label);
   }
  }
 }
});

 // Station callbacks run outside the animation frame. A synchronous failure
 // in sensing, quest mutation or presentation must retire the same owner
 // rather than leave a moving surface with a partially published quest.
function settlementInteractionFaultFixture(source,site,blockedInitially=false){
 const row=source.split('\n').find(l=>l.includes('const doInteract=()=>{'));
 assert(row,'Missing production station callback');
 let dead=false,active=true,events=[],calls=0,departures=0;
 const frameGuard=createSettlementFrameGuard({
  isDead:()=>dead,pause:()=>{active=false;events.push('pause');},
  checkpoint:()=>events.push('checkpoint'),dispose:()=>{dead=true;events.push('dispose');},
  onError:message=>{assert.match(message,/controlled station/);events.push('error');}
 });
 const fault=key=>{if(key===site)throw Error('controlled station '+key);};
 const action=new Function('frameGuard','fault','record','blocked','depart',
  "const state={clock:5},s=state;let lastInteract=-100,stage=0,terraceErrand=0;const active=true;const pointerBlocked=blocked;const pos=()=>[0,0,0],position=pos,latchfordPosition=pos,reedbankPosition=pos;"+
  "const nearestStation=()=>{fault('sense');return {id:'station'};};const layout={nearestStation,setStage(){fault('stage');},getStage(){return stage;}};const senseStation=nearestStation;"+
  "const msg={},quest={},errand={dataset:{}},status={};const objectives=['a','b','c','d'],terraceObjectiveFor=()=>({text:'task'});const audio={pickup:0},play=()=>fault('presentation');"+
  "const updateHud=()=>fault('presentation'),save=()=>fault('save'),leave=()=>depart();const options={onInteract(){record();fault('quest');return {stage:1,message:'ok',open:'map'};},onExit(){depart();}};const performance={now:()=>0};"+
  row+";return doInteract;")(frameGuard,fault,()=>calls++,()=>blockedInitially||dead||!active,()=>{departures++;fault('exit');});
 return {action,events,dead:()=>dead,calls:()=>calls,departures:()=>departures};
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 test(name+' retires its surface after a synchronous station interaction fault',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  // Millmere owns an asynchronous leave boundary separately; do not treat
  // the synchronous departure stand-in here as proof of that boundary.
  const sites=['sense','quest','presentation',...(name==='reedbank-scene'?['stage']:[]),...(name==='millmere-visit'?[]:['save','exit'])];
  for(const site of sites){
   const f=settlementInteractionFaultFixture(source,site);
   assert.doesNotThrow(f.action);assert(f.dead());assert.deepEqual(f.events,['pause','checkpoint','dispose','error']);
   const calls=f.calls(),departures=f.departures();
   f.action();assert.equal(f.calls(),calls);assert.equal(f.departures(),departures);assert.equal(f.events.length,4);
  }
  const normal=settlementInteractionFaultFixture(source,null);normal.action();normal.action();
  assert.equal(normal.calls(),1);assert.equal(normal.departures(),1);assert.equal(normal.dead(),false);assert.deepEqual(normal.events,[]);
  const blocked=settlementInteractionFaultFixture(source,'quest',true);blocked.action();
  assert.equal(blocked.calls(),0);assert.equal(blocked.departures(),0);assert.equal(blocked.dead(),false);
 });
}

 // The departure callback is async even when invoked by a station. Its
 // setup and post-await UI failures cannot escape into a discarded promise.
function millmereDepartureFixture(source,site,outcome){
 const begin=source.indexOf('const leave=async mode=>{'),end=source.indexOf('const doInteract=',begin);
 assert(begin>=0&&end>begin);
 let dead=false,active=true,events=[],writes=[],calls=0,checks=0,resolveExit,rejectExit;
 const frameGuard=createSettlementFrameGuard({
  isDead:()=>dead,pause:()=>{active=false;events.push('pause');},
  checkpoint:()=>{events.push('checkpoint');if(!read().exiting)writes.push([1,2,0]);},
  dispose:()=>{dead=true;events.push('dispose');},
  onError:message=>{assert.match(message,/controlled departure/);events.push('error');}
 });
 const fault=key=>{if(site===key)throw Error('controlled departure '+key);};
 const status={set textContent(value){fault('status');events.push(value);}};
 const exit=()=>{calls++;if(outcome==='throw')throw Error('save');if(outcome==='pending')return new Promise((resolve,reject)=>{resolveExit=resolve;rejectExit=reject;});return Promise.resolve(outcome);};
 const api=new Function('frameGuard','status','exit','fault','isDead','sync',
  'let exiting=false;const s={};const position=()=>[1,2,0],options={onExit:exit};'+
  "const blocked=()=>{fault('blocked');return exiting||isDead();};const clearInput=()=>fault('clear');const syncControls=sync;"+
  source.slice(begin,end).replace(/\bdead\b/g,'isDead()')+
  ';return {leave,read:()=>({exiting})};')(frameGuard,status,exit,fault,()=>dead,()=>{checks++;fault(checks===1?'setup':'restore');});
 const read=api.read;
 return {leave:api.leave,read,events,writes,calls:()=>calls,active:()=>active,retire:()=>{dead=true;},resolve:v=>resolveExit(v),reject:()=>rejectExit(Error('save'))};
}
test('Millmere departure presentation faults retire the owner without suppressing its checkpoint',async()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/millmere-visit.mjs',import.meta.url),'utf8');
 for(const [site,outcome,calls] of [['blocked',false,0],['clear',false,0],['setup',false,0],['restore',false,1],['status',false,1],['restore','throw',1],['status','throw',1]]){
  const f=millmereDepartureFixture(source,site,outcome);
  await f.leave('map');
  assert.equal(f.active(),false,site);assert.equal(f.read().exiting,false,site);
  assert.deepEqual(f.events,['pause','checkpoint','dispose','error'],site);
  assert.deepEqual(f.writes,[[1,2,0]],site);assert.equal(f.calls(),calls,site);
 }
});
test('Millmere departure preserves retry, duplicate suppression and retired-owner isolation',async()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/millmere-visit.mjs',import.meta.url),'utf8');
 for(const outcome of [false,'throw']){
  const f=millmereDepartureFixture(source,null,outcome);await f.leave('map');
  assert.equal(f.active(),true);assert.equal(f.read().exiting,false);assert.equal(f.calls(),1);
  assert.deepEqual(f.events,[outcome===false?'Save not confirmed. Retry before leaving.':'Save interrupted. Retry before leaving.']);
  await f.leave('map');assert.equal(f.calls(),2);assert.deepEqual(f.writes,[]);
 }
 for(const result of [true,false,'reject']){
  const f=millmereDepartureFixture(source,null,'pending'),pending=f.leave('map');
  assert.equal(f.read().exiting,true);await f.leave('close');assert.equal(f.calls(),1);
  if(result==='reject')f.reject();else f.resolve(result);
  await pending;assert.equal(f.read().exiting,result===true);assert.equal(f.active(),true);assert.equal(f.events.length,result===true?0:1);
 }
 for(const result of [false,'reject',true]){
  const f=millmereDepartureFixture(source,null,'pending'),pending=f.leave('map');f.retire();
  if(result==='reject')f.reject();else f.resolve(result);await pending;
  assert.deepEqual(f.events,[]);assert.deepEqual(f.writes,[]);assert.equal(f.read().exiting,true);
 }
});


// Exercise actual registered input callbacks through the owning event lifetime.
// The controlled targets deliberately throw at DOM/storage boundaries. No
// synthetic fixture is used to claim physical input, GPU or durable save proof.
function settlementInputFailureFixture(source,kind,createLifetime=createSettlementSurfaceLifetime){
 const start=source.indexOf('const updateJoy='),end=source.indexOf('const setActive=',start);
 assert(start>=0&&end>start);
 const body=source.slice(start,end);
 const millmere=kind==='millmere-visit';
 return new Function('createSettlementSurfaceLifetime','createSettlementFrameGuard','createSettlementKeyboardState','bindSettlementPointer','bindSettlementWheel','createSettlementControlSync','SETTLEMENT_GUIDE_RADIUS','MILLMERE_STICK_RADIUS','presentation',
  "const {el,title,mapButton,scene,T,GOLD,mountDistrictMap,root,createCinematicPlayback,sunwellEstablishing,createHubWaypointTracker}=presentation;let active=true,dead=false,site=null,sprint=false,joy={x:0,n:0},dragX=0,dragY=0,orbit=0,pitch=5,zoom=8;const keys=createSettlementKeyboardState(),events=[];"+
  "const fault=name=>{if(site===name)throw Error('controlled input '+name);};"+
  "const target=()=>({handlers:new Map(),capture:new Set(),style:{},disabled:false,clientHeight:740,addEventListener(n,f,opt){this.handlers.set(n,{f,opt});},removeEventListener(n,f,opt){const entry=this.handlers.get(n);if(entry?.f!==f||entry?.opt!==opt)throw Error('listener identity changed');this.handlers.delete(n);},setPointerCapture(id){this.capture.add(id);},hasPointerCapture(id){return this.capture.has(id);},releasePointerCapture(id){this.capture.delete(id);},getBoundingClientRect(){fault('bounds');return {left:0,top:0,width:96,height:96};},setAttribute(){fault('sprint');}});"+
  "const window=target(),document={hidden:false},joystick=target(),renderer={domElement:target()},knob=target(),run=target(),interact=target(),exit=target();"+
  "const lifetime=createSettlementSurfaceLifetime({retire:()=>{dead=true;events.push('retire');},checkpoint:()=>events.push('unexpected explicit checkpoint'),beforeListeners:[()=>events.push('stop')],afterListeners:[()=>events.push('release')]});const {listen,dispose}=lifetime;"+
  "const frameGuard=createSettlementFrameGuard({isDead:()=>dead,pause:()=>{active=false;events.push('pause');},checkpoint:()=>events.push(active?'invalid live checkpoint':'checkpoint'),dispose,onError:message=>events.push(message)});"+
  "const options={isSaveBlocked:()=>{fault('blocked');return false;},onExit:()=>{fault('exit');events.push('exit');}},save=()=>fault('save'),wake=()=>{},doInteract=()=>{},clamp=(v,a,b)=>Math.min(b,Math.max(a,v));"+
  (millmere?"const blocked=()=>dead||!active||options.isSaveBlocked(),leave=()=>{},syncControls=()=>{};":"")+
  body+
  (source.includes('lifetime.setEventErrorHandler(frameGuard.fail);')?"lifetime.setEventErrorHandler(frameGuard.fail);":"")+
  "const fire=(target,name,extra={})=>{const event={isTrusted:true,key:'w',pointerId:1,pointerType:'touch',button:0,buttons:1,clientX:60,clientY:48,deltaMode:0,deltaX:0,deltaY:30,cancelable:true,preventDefault(){fault('prevent');}};Object.defineProperties(event,Object.getOwnPropertyDescriptors(extra));return target.handlers.get(name)?.f.call(target,event);};"+
  "return {events,window,joystick,renderer,run,exit,fire,keys,closed:()=>lifetime.closed,active:()=>active,fault:name=>{site=name;}};"
 )(createLifetime,createSettlementFrameGuard,createSettlementKeyboardState,bindSettlementPointer,bindSettlementWheel,createSettlementControlSync,SETTLEMENT_GUIDE_RADIUS,SETTLEMENT_GUIDE_RADIUS,presentationFixture(createCinematicPlayback,sunwellEstablishing));
}
for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit']){
 const cases=['blocked','keydown','keyup','focusin','joystick-start','joystick-move','camera-move','wheel','sprint',...(name==='millmere-visit'?[]:['save','exit'])];
 for(const site of cases)test(name+' retires failed '+site+' input through its mounted event owner',()=>{
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  const f=settlementInputFailureFixture(source,name);
  const retained=f.window.handlers.get('keydown').f;
  const bad=()=>{throw Error('controlled input '+site);};
  if(site==='joystick-move')f.fire(f.joystick,'pointerdown');
  if(site==='camera-move')f.fire(f.renderer.domElement,'pointerdown');
  if(site==='blocked'){f.fault('blocked');f.fire(f.window,'keydown');}
  if(site==='keydown'){f.fault('prevent');f.fire(f.window,'keydown');}
  if(site==='keyup')f.fire(f.window,'keyup',{get code(){return bad();}});
  if(site==='focusin')f.fire(f.window,'focusin',{target:{closest:bad}});
  if(site==='joystick-start'||site==='joystick-move'){f.fault('bounds');f.fire(f.joystick,site==='joystick-start'?'pointerdown':'pointermove');}
  if(site==='camera-move'){f.fire(f.renderer.domElement,'pointermove',{get clientX(){return bad();}});}
  if(site==='wheel'){f.fault('prevent');f.fire(f.renderer.domElement,'wheel');}
  if(site==='sprint'){f.fault('sprint');f.fire(f.run,'click');}
  if(site==='save'||site==='exit'){f.fault(site);f.fire(f.exit,'click');}
  assert.equal(f.closed(),true,site);assert.equal(f.active(),false,site);
  assert.deepEqual(f.events.slice(0,-1),['pause','checkpoint','retire','stop','release'],site);
  assert.match(f.events.at(-1),/controlled input/);
  assert.equal(f.window.handlers.size,0);
  const before=f.events.length;retained.call(f.window,{isTrusted:true,key:'w',preventDefault:bad});assert.equal(f.events.length,before);
 });
}
test('settlement event error handler preserves pre-mount and teardown failures, argument identity and retired listener isolation',()=>{
 const events=[],handlers=new Map(),target={addEventListener(n,f,o){handlers.set(n,{f,o});},removeEventListener(n,f,o){assert.equal(handlers.get(n).f,f);assert.equal(handlers.get(n).o,o);handlers.delete(n);}};
 const owner=createSettlementSurfaceLifetime({retire:()=>events.push('retire'),checkpoint:()=>events.push('save'),beforeListeners:[],afterListeners:[()=>events.push('release')]});
 const opt={capture:true},arg={value:1};
 owner.listen(target,'ordinary',function(a,b){assert.equal(this,target);assert.equal(a,arg);assert.equal(b,2);return 7;},opt);
 owner.listen(target,'fault',()=>{throw 0;});
 owner.listen(target,'cleanup',()=>{owner.dispose();throw Error('cleanup failure');});
 assert.equal(handlers.get('ordinary').f.call(target,arg,2),7);
 let caught=false;try{handlers.get('fault').f();}catch(e){caught=true;assert.equal(e,0);}assert.equal(caught,true);
 owner.setEventErrorHandler(e=>events.push(e));
 handlers.get('fault').f();assert.deepEqual(events,[0]);
 const stale=handlers.get('ordinary').f;
 assert.throws(()=>handlers.get('cleanup').f(),/cleanup failure/);
 assert.deepEqual(events,[0,'retire','release']);assert.equal(handlers.size,0);
 assert.equal(stale.call(target,arg,2),undefined);
});



// A failed successor RAF request happens after the guarded draw, not inside
// the mount or input callback. Exercise the shared production scheduler and
// settlement guard with controlled scheduling, without claiming GPU proof.
test('successor frame request failure checkpoints and retires the live owner',()=>{
 const events=[],queued=[];let dead=false,loop,draws=0;
 const guard=createSettlementFrameGuard({
  isDead:()=>dead,pause:()=>events.push('pause'),
  checkpoint:()=>events.push('checkpoint'),
  dispose:()=>{dead=true;loop.dispose();events.push('dispose');},
  onError:message=>events.push(message)
 });
 loop=createSettlementFrameLoop(guard.wrap(()=>draws++),callback=>{
  queued.push(callback);
  if(queued.length===2)throw Error('successor RAF fault');
  return queued.length;
 },()=>{},guard.fail);
 loop.setActive(true);
 queued[0](16);
 assert.equal(draws,1);
 assert.deepEqual(events,['pause','checkpoint','dispose','successor RAF fault Check save status before reentering.']);
 queued[1](32);queued[0](48);loop.setActive(true);
 assert.equal(draws,1);assert.equal(queued.length,2);
});
test('initial frame request errors propagate and abandon the failed ticket',()=>{
 const queued=[];let draws=0,recoveries=0;
 const loop=createSettlementFrameLoop(()=>draws++,callback=>{
  queued.push(callback);
  if(queued.length===1)throw Error('initial RAF fault');
  return queued.length;
 },()=>{},()=>recoveries++);
 assert.throws(()=>loop.setActive(true),/initial RAF fault/);
 queued[0](16);assert.equal(draws,0);
 loop.setActive(true);
 assert.equal(queued.length,2);queued[0](32);queued[1](48);
 assert.equal(draws,1);assert.equal(queued.length,3);assert.equal(recoveries,0);
 loop.dispose();queued[2](64);assert.equal(draws,1);
});
test('all five continuous world surfaces route successor RAF faults to their existing recovery owner',()=>{
 for(const name of ['hub-scene','latchford-scene','reedbank-scene','millmere-visit','river-voyage']){
  const source=fs.readFileSync(new URL('../public/blackroot/'+name+'.mjs',import.meta.url),'utf8');
  if(name==='river-voyage')assert(source.includes('createSettlementFrameLoop(tick,requestAnimationFrame,cancelAnimationFrame,failGraphics)'));
  else assert(source.includes('createSettlementFrameLoop(tick,requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window),frameGuard.fail)'));
 }
});

test('local sun shadows activate only after sustained completed-frame headroom and retire under real pressure',()=>{
 let s={enabled:false,fast:0,slow:0,retired:false};
 for(let i=0;i<7;i++)s=hubShadowBudget(s,18);
 assert.equal(s.enabled,false);s=hubShadowBudget(s,24);assert.equal(s.fast,0);
 for(let i=0;i<8;i++)s=hubShadowBudget(s,20);
 assert.equal(s.enabled,true);
 s=hubShadowBudget(s,45);assert.equal(s.enabled,true);
 s=hubShadowBudget(s,20);assert.equal(s.slow,0);
 s=hubShadowBudget(s,40);s=hubShadowBudget(s,42);assert.equal(s.enabled,false);assert.equal(s.retired,true);
 for(let i=0;i<16;i++)s=hubShadowBudget(s,15);
 assert.equal(s.enabled,false);
});
test('calm effects disable local shadows and severe pressure immediately restores fallback',()=>{
 const enabled={enabled:true,fast:8,slow:0,retired:false};
 assert.equal(hubShadowBudget(enabled,18,true).enabled,false);
 assert.equal(hubShadowBudget(enabled,100).retired,true);
 assert.equal(hubShadowBudget(enabled,NaN),enabled);
});
test('camera clips before solid architecture, preserves free sightlines and reports embedded targets',()=>{
 const box={min:[2,0,-1],max:[4,4,1]},target=[0,2,0],eye=[10,2,0];
 const hit=hubCameraClearance(target,eye,[box]);
 assert(hit.fraction>0.17&&hit.fraction<0.18);assert.equal(hit.inside,0);
 assert.equal(hubCameraClearance([0,6,0],[10,6,0],[box]).fraction,1);
 assert.equal(hubCameraClearance(target,[-10,2,0],[box]).fraction,1);
 assert.equal(hubCameraClearance(target,[1,2,0],[box]).fraction,1);
 assert.deepEqual(hubCameraClearance([3,2,0],[10,2,0],[box]),{fraction:1,inside:1});
 assert(hubCameraClearance([10,2,0],target,[box]).fraction<.58);
 const closer={min:[1,0,-1],max:[1.5,4,1]};
 assert.deepEqual(hubCameraClearance(target,eye,[box,closer]),hubCameraClearance(target,eye,[closer,box]));
 assert.deepEqual(target,[0,2,0]);assert.deepEqual(eye,[10,2,0]);
});

test('camera near a solid face clips approaching rays without trapping outward and tangent views',()=>{
 const box={min:[2,0,-1],max:[4,4,1]};
 for(const gap of [.000001,.001,.01,.05,.2199,.22,.2201,.44,1]){
  const focus=[2-gap,2,0],eye=[10,2,0];
  const hit=hubCameraClearance(focus,eye,[box]);
  assert.equal(hit.inside,0,'padding is not actual solid overlap');
  assert(hit.fraction>0&&hit.fraction<1);
  const camera=focus[0]+(eye[0]-focus[0])*hit.fraction;
  assert(camera>focus[0]&&camera<2,'camera stays on the public side of the wall');
  assert.equal(hubCameraClearance(focus,[-10,2,0],[box]).fraction,1);
  assert.equal(hubCameraClearance(focus,[focus[0],2,10],[box]).fraction,1);
 }
 const focus=[1.99,2,0],eye=[10,2,0];
 const closer={min:[1.995,0,-1],max:[1.997,4,1]};
 assert.deepEqual(hubCameraClearance(focus,eye,[box,closer]),hubCameraClearance(focus,eye,[closer,box]));
 assert.equal(hubCameraClearance([2.01,2,0],eye,[box]).inside,1);
});

test('camera broadphase is exactly equivalent across measured-scale walls, boundaries and orbits',()=>{
 let seed=19781;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const boxes=Array.from({length:800},()=>{const x=random()*600-300,z=random()*440-220,y=random()*8-3;return {min:[x,y,z],max:[x+.2+random()*15,y+random()*10,z+.2+random()*15]};});
 const wall={min:[12,0,-12],max:[12.1,5,12]};
 const giant={min:[-400,-10,-400],max:[400,-9,400]};
 boxes.push(wall,giant);
 const query=createHubCameraBroadphase(boxes);
 let total=0;
 for(let i=0;i<8000;i++){
  const target=i%8===0?[12+(i%3-1)*.000001,2,12]:[random()*600-300,random()*12-3,random()*440-220];
  const a=random()*Math.PI*2,r=7.5+random()*9.5,eye=[target[0]+Math.sin(a)*r,target[1]+random()*9,target[2]+Math.cos(a)*r];
  const padding=[0,.22,.5,2][i%4],candidates=query(target,eye,padding);
  assert.equal(new Set(candidates).size,candidates.length);
  assert(candidates.includes(giant));
  assert.deepEqual(hubCameraClearance(target,eye,candidates,padding),hubCameraClearance(target,eye,boxes,padding));
  total+=candidates.length;
 }
 assert(total<boxes.length*8000*.08,'static spatial broadphase should reject distant architecture');
 console.log('Synthetic survey: '+total+' exact slab candidates versus '+boxes.length*8000+' exhaustive candidates');
 for(const [target,eye,padding] of [[[12,2,0],[12,2,20],.22],[[12-.000001,2,0],[12+10,2,0],.22],[[12,2,0],[12,2,0],.22],[[0,2,0],[9999,2,9999],.22],[[0,2,0],[10,2,0],-1],[[0,2,0],[10,2,0],10000]]){
  assert.deepEqual(hubCameraClearance(target,eye,query(target,eye,padding),padding),hubCameraClearance(target,eye,boxes,padding));
 }
 assert.equal(query([0,2,0],[9999,2,9999]),boxes);
 assert.equal(query([NaN,2,0],[1,2,0]),boxes);
 const repeated=[wall,wall],inside=[12.05,2,0],eye=[10,2,0];
 assert.deepEqual(hubCameraClearance(inside,eye,createHubCameraBroadphase(repeated)(inside,eye)),hubCameraClearance(inside,eye,repeated));
});

test('owned static camera reuses only candidate cells, never a previous clearance',()=>{
 const wall={min:[4,0,3],max:[4.2,5,7]},distant={min:[28,0,0],max:[29,5,9]};
 const giant={min:[-400,-10,-400],max:[400,-9,400]},boxes=[wall,distant,giant];
 const query=createHubCameraBroadphase(boxes,{reuseCandidates:true}),ordinary=createHubCameraBroadphase(boxes);
 const target=[2,2,4],eye=[8,2,4],first=query(target,eye);
 assert(Object.isFrozen(first));assert.deepEqual(first,ordinary(target,eye));
 for(let i=0;i<1000;i++){
  const a=[2+i*.001,2,4],b=[8,2,4+i*.003],padding=.22+i*.00001;
  const candidates=query(a,b,padding);
  assert.equal(candidates,first);assert.deepEqual(candidates,ordinary(a,b,padding));
  assert.deepEqual(hubCameraClearance(a,b,candidates,padding),hubCameraClearance(a,b,boxes,padding));
 }
 const clearEye=[8,2,9];
 assert.equal(query(target,clearEye),first);
 assert.notDeepEqual(hubCameraClearance(target,clearEye,first),hubCameraClearance(target,eye,first));
 const across=query([26,2,4],[30,2,4]);
 assert.notEqual(across,first);assert(across.includes(distant));assert(!across.includes(wall));
 assert.deepEqual(across,ordinary([26,2,4],[30,2,4]));
 assert.equal(query([0,2,0],[9999,2,9999]),boxes);
 assert.equal(query([NaN,2,0],[1,2,0]),boxes);
 assert.equal(query([26,2,4],[30,2,4]),across);
 assert.notEqual(query(target,eye),first);
 const mutable=ordinary(target,eye);mutable.length=0;
 assert.deepEqual(ordinary(target,eye),first);
});

test('mounted camera uses actual town mesh bounds and clips after damping without changing locomotion',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert.match(source,/cameraSolids=scene\.children\.slice\(townStart\).*?isMesh/);
 assert.match(source,/new T\.Box3\(\)\.setFromObject\(o\)/);
 const start=source.indexOf('camera.position.lerp(desired,f);look.lerp(target,f);'),end=source.indexOf('camera.lookAt(look);',start);
 assert(start>=0&&end>start);assert(source.includes('const cameraCandidates=createHubCameraBroadphase(cameraSolids,{reuseCandidates:true});'));assert(source.slice(start,end).includes('hubCameraClearance(cameraTarget,cameraEye,cameraCandidates(cameraTarget,cameraEye))'));
 assert(source.slice(start,end).includes('camera.position.lerp(look,1-clearance.fraction)'));
});

test('opaque district map retires hidden 3D submissions while preserving checkpoint cadence and fresh resume',()=>{
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const marker='const tick=frameGuard.wrap(now=>{',start=source.indexOf(marker),end=source.indexOf('const pressure=',start);
 assert(start>=0&&end>start);
 // Run the exact mounted frame prelude. Reaching its end would proceed to
 // graphics adaptation and rendering; this fixture is not GPU performance proof.
 const f=new Function(
  'let active=true,last=100,timing=[16,17,18],saveAt=0,saves=0,open=true,blocked=false,clears=0;'+
  'const state={vx:0,vn:0},lifetime={closed:false},document={hidden:false},options={isSaveBlocked:()=>blocked},districtMap={isOpen:()=>open},hubFrameSeconds=ms=>ms/1000,keys={clear(){clears++;}},clearJoy=()=>{},endDrag=()=>{},syncControls=()=>{},syncActivity=()=>{},save=()=>saves++;'+
  'const tick=now=>{'+source.slice(start+marker.length,end)+'return {raw,dt};};'+
  'return {tick,setOpen:v=>open=v,setBlocked:v=>blocked=v,read:()=>({last,timing:[...timing],saveAt,saves,clears})};'
 )();
 assert.equal(f.tick(116),undefined);
 assert.equal(f.read().last,0);assert.deepEqual(f.read().timing,[]);
 for(let now=132;now<60000;now+=16)assert.equal(f.tick(now),undefined,'No hidden frame submission');
 assert.equal(f.read().saves,5,'Keep periodic checkpoint attempts while the map is open');
 f.setOpen(false);
 assert.deepEqual(f.tick(60000),{raw:0,dt:0});
 assert.deepEqual(f.tick(60016),{raw:16,dt:.016});
 f.setOpen(true);f.setBlocked(true);
 assert.equal(f.tick(60032),undefined);
 assert.equal(f.read().clears,1,'Save failure guard retains precedence');
 assert.equal(f.read().saves,5);
 assert(source.includes('state.vx=0;state.vn=0;last=0;syncControls();'),'Opening and closing between animation frames also retires elapsed time');
});

function hubDepartureTouch(){
 const f=settlementSaveFixture(fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8'));
 const point={identifier:7,clientX:50,clientY:48};
 const fire=(name,extra={})=>{
  let prevented=false;
  f.fire(f.exit,name,{touches:name==='touchend'?[]:[point],changedTouches:[point],cancelable:true,
   preventDefault(){prevented=true;this.defaultPrevented=true;},...extra});
  return prevented;
 };
 const check=count=>assert.deepEqual([f.calls.save,f.calls.exit],[count,count]);
 return {f,fire,point,check};
}
test('LEAVE HUB accepts a stationary Android release without a synthesized click and retains keyboard, assistive and mouse clicks',()=>{
 const {fire,point,check}=hubDepartureTouch();
 assert(fire('touchstart'));check(0);
 fire('touchend',{changedTouches:[{...point,clientY:50}]});check(1);
 fire('touchend');fire('click',{pointerType:'touch',detail:1});
 fire('click',{sourceCapabilities:{firesTouchEvents:true},detail:1});check(1);
 fire('click',{detail:0});check(2);
 fire('click',{pointerType:'mouse',button:0,detail:1});check(3);
 fire('click',{pointerType:'mouse',button:2});check(3);
 assert(!fire('touchstart',{cancelable:false}));fire('touchend');check(3);
 fire('click',{pointerType:'touch',detail:1});check(4);
});
test('LEAVE HUB drops dragged, cancelled, foreign and interrupted touches before saving',()=>{
 for(const action of ['cancel','drag','outside','foreign','secondary','save','inactive','retired','prevented','untrusted']){
  const {f,fire,point,check}=hubDepartureTouch();
  assert(fire('touchstart'));check(0);
  const end={};
  if(action==='cancel')fire('touchcancel');
  if(action==='drag')fire('touchmove',{touches:[{...point,clientX:79}]});
  if(action==='outside')f.exit.getBoundingClientRect=()=>({left:70,top:10,width:90,height:45});
  if(action==='foreign')end.changedTouches=[{...point,identifier:42}];
  if(action==='secondary')end.touches=[{...point,identifier:42}];
  if(action==='save'){f.setFailed(true);f.tick(30);f.setFailed(false);f.exit.disabled=false;}
  if(action==='inactive')f.setActive(false);
  if(action==='retired')f.retire();
  if(action==='prevented')end.defaultPrevented=true;
  if(action==='untrusted')end.isTrusted=false;
  fire('touchend',end);check(0);
  fire('click',{pointerType:'touch',detail:1});check(0);
 }
});

test('Burrow multi-objective entry selection matches sorted swept-edge oracle across the measured graph',()=>{
 const points=HUB_NAV_POINTS,ids=STATIONS.map(s=>s.id),distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const edges=points.map(()=>[]);
 for(const [i,j] of HUB_NAV_LINKS){const d=distance(points[i],points[j]);edges[i].push([j,d]);edges[j].push([i,d]);}
 const fields=STATIONS.map(st=>buildHubNavigationField(edges,points.findIndex(p=>distance(p,st.at)<1e-5&&Math.abs(p[2]-st.at[2])<.05)));
 const expected=(pose)=>{
  const start=[...pose],h=groundAt(...start);
  if(h===null||Math.abs(h-start[2])>.05)return ids.map(()=>null);
  start[2]=h;
  const near=points.map((p,i)=>({i,d:distance(start,p)})).filter(c=>c.d<=9);
  const visible=new Map();
  return fields.map(f=>{
   const candidates=near.filter(c=>Number.isFinite(f.costs[c.i])).map(c=>({i:c.i,cost:c.d+f.costs[c.i]})).sort((a,b)=>a.cost-b.cost||a.i-b.i);
   const best=candidates.find(({i})=>{
    if(!visible.has(i))visible.set(i,hubNavigationSegment(start,points[i]));
    return visible.get(i);
   });
   if(!best)return null;
   const path=[[...start]];let i=best.i;
   for(let count=0;count<points.length&&i>=0;count++){
    const p=points[i],last=path.at(-1);
    if(distance(last,p)>1e-8||Math.abs(last[2]-p[2])>1e-8)path.push([...p]);
    if(i===f.goal)return {points:path,distance:best.cost};
    i=f.next[i];
   }
   return null;
  });
 };
 const poses=[...points,...points.filter((_,i)=>i%7===0).flatMap(([x,n,h])=>[[x+.71,n+.49,h],[x-.69,n+.43,h]])];
 for(const pose of poses){
  const [x,n,h]=pose,state={x,n,h},want=expected(pose);
  assert.deepEqual(hubObjectiveRoutes(state,ids),want,String(pose));
  assert.deepEqual(hubObjectiveRoutes(state,[...ids].reverse()),[...want].reverse(),String(pose));
 }
});


// Exercise the actual mounted Burrow tap owner independently of the renderer.
// The existing mounted exit, storage/lifecycle and keyboard tests remain in force.
function burrowActionTapFixture(){
 const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf(' const bindActionTap='),end=source.indexOf(' cancelInteractTap=bindActionTap',start);
 assert(start>=0&&end>start);
 const create=new Function('listen','pointerBlocked',source.slice(start,end)+';return bindActionTap;');
 let locked=false,id='market:0',calls=0;
 const handlers=new Map(),control={disabled:false,getBoundingClientRect(){return {left:0,top:0,width:96,height:96};}};
 const cancel=create((t,n,f,o)=>{assert.equal(t,control);handlers.set(n,f);if(n==='touchstart')assert.deepEqual(o,{passive:false});},()=>locked)(control,()=>calls++,()=>id);
 const point={identifier:7,clientX:50,clientY:48};
 const fire=(name,extra={})=>{const e={isTrusted:true,touches:name==='touchend'?[]:[point],changedTouches:[point],cancelable:true,preventDefault(){this.defaultPrevented=true;},...extra};handlers.get(name)(e);return Boolean(e.defaultPrevented);};
 return {fire,point,control,cancel,block:v=>locked=v,identity:v=>id=v,count:()=>calls};
}
test('owned Burrow action uses trusted release exactly once, with mouse, keyboard and noncancelable fallback',()=>{
 const f=burrowActionTapFixture();assert(f.fire('touchstart'));assert.equal(f.count(),0);f.fire('touchend');assert.equal(f.count(),1);
 f.fire('touchend');f.fire('click',{pointerType:'touch',detail:1});f.fire('click',{sourceCapabilities:{firesTouchEvents:true},detail:1});assert.equal(f.count(),1);
 f.fire('click',{detail:0});f.fire('click',{pointerType:'mouse',detail:1});assert.equal(f.count(),3);
 f.fire('click',{button:2});assert.equal(f.count(),3);
 assert(!f.fire('touchstart',{cancelable:false}));f.fire('touchend');f.fire('click',{pointerType:'touch',detail:1});assert.equal(f.count(),4);
});
test('owned Burrow action rejects drag, cancellation, changed identity, blocked lifecycle, foreign/multiple and untrusted events',()=>{
 for(const kind of ['drag','cancel','identity','blocked','reset','disabled','outside','foreign','multiple','untrusted','prevented']){
  const f=burrowActionTapFixture();assert(f.fire('touchstart'));const e={};
  if(kind==='drag')f.fire('touchmove',{touches:[{...f.point,clientX:75}]});
  if(kind==='cancel')f.fire('touchcancel');if(kind==='identity')f.identity('workshop:1');
  if(kind==='blocked')f.block(true);if(kind==='reset'){f.block(true);f.cancel();f.block(false);}if(kind==='disabled')f.control.disabled=true;
  if(kind==='outside')f.control.getBoundingClientRect=()=>({left:60,top:60,width:96,height:96});
  if(kind==='foreign')e.changedTouches=[{...f.point,identifier:8}];if(kind==='multiple')e.touches=[f.point];
  if(kind==='untrusted')e.isTrusted=false;if(kind==='prevented')e.defaultPrevented=true;
  f.fire('touchend',e);f.fire('click',{pointerType:'touch',detail:1});assert.equal(f.count(),0,kind);
 }
});
test('mounted Burrow interaction uses the original quest callback and rejects a delayed duplicate touch click',()=>{
 const f=settlementSaveFixture(fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8'));
 const point={identifier:9,clientX:50,clientY:48};
 const fire=(name,extra={})=>f.fire(f.interact,name,{touches:name==='touchend'?[]:[point],changedTouches:[point],cancelable:true,preventDefault(){this.defaultPrevented=true;},...extra});
 assert.equal(f.interact.disabled,true,'initial frame has not sampled a station');
 fire('touchstart');fire('touchend');assert.equal(f.calls.interact,0);
 f.sampleStation();assert.equal(f.interact.disabled,false,'station sample enables action');
 fire('touchstart');assert.equal(f.calls.interact,0);fire('touchend');assert.equal(f.calls.interact,1);
 f.state.clock+=1;fire('click',{pointerType:'touch',detail:1});assert.equal(f.calls.interact,1);
 fire('click',{detail:0});assert.equal(f.calls.interact,2);
 f.state.clock+=1;fire('touchstart');f.setFailed(true);f.tick(30);f.setFailed(false);f.sampleStation();assert.equal(f.interact.disabled,false);
 fire('touchend');fire('click',{pointerType:'touch',detail:1});assert.equal(f.calls.interact,2);
});
