import test from 'node:test';
import assert from 'node:assert/strict';
import {CANON,SPAWN,STATIONS,groundAt,bridgeAt,spawnAt,stepHub,nearestStation,objectiveFor,terraceObjectiveFor,pos,hubFrameSeconds,hubRenderDensity,hubRenderPressure} from '../public/blackroot/hub-layout.mjs';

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
