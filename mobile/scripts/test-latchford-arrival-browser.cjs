const test=require('node:test'),assert=require('node:assert/strict');
const {validateSettlement,validateLocalSave,validateReentry,createStationaryObserver,validateRestingSave,precisePulse,joystickCoordinates}=require('./latchford-arrival-browser.cjs');
const draw=()=>({sessionId:'latchford-a',place:'latchford',mode:'settlement',active:true,frameAt:1000,renderedFrames:20,drawCalls:24,triangles:25000,footprints:49,measuredDoors:98,floor:0,position:[-126,-3,0],space:'accord',room:'Shelter west',velocity:[0,0],input:[0,0],stage:2});
const sample=()=>({at:1050,roundTripMs:20,draw:draw(),focused:true,hidden:false,error:false});
const saved=()=>({checkpointId:null,journey:null,world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2},result:{id:'won-route',won:true,distance:1080,score:9000},resultCopies:1,coins:41,local:{position:[-126,-3,0],space:'accord',floor:0,stage:2,visited:['arrival','list'],visitedRooms:['Passage','Shelter west']}});
test('acceptance needs fresh active actual settlement frames from the expected scene',()=>{
 assert.equal(validateSettlement(sample(),'latchford-a').room,'Shelter west');
 for(const override of [{place:'burrow'},{mode:'hub'},{sessionId:'old-session'},{active:false},{frameAt:-1001},{frameAt:2000},{renderedFrames:1},{drawCalls:0},{triangles:0},{footprints:48},{measuredDoors:99},{floor:1},{position:[-126,-3,12]},{position:[811,0,0]},{space:'civic',room:'Shelter west'},{space:'accord',room:'Inn bedroom'},{stage:5},{velocity:[NaN,0]}])assert.throws(()=>validateSettlement({...sample(),draw:{...draw(),...override}},'latchford-a'));
 for(const override of [{hidden:true},{focused:false},{error:true},{at:3001},{roundTripMs:1951},{roundTripMs:NaN}])assert.throws(()=>validateSettlement({...sample(),...override},'latchford-a'));
});
test('saved quest proof still requires the actual matching won WAY-01 and exact earned reward',()=>{
 assert.equal(validateLocalSave(saved(),'won-route',2,41).stage,2);
 for(const override of [{checkpointId:'unfinished'},{journey:{runId:'moving'}},{result:{id:'wrong',won:true}},{result:{id:'won-route',won:false}},{resultCopies:2},{world:{...saved().world,at:'burrow'}},{world:{...saved().world,gameDays:3}},{world:{...saved().world,completed:[]}},{coins:51},{local:{...saved().local,stage:3}},{local:{...saved().local,floor:1}},{local:{...saved().local,position:[Infinity,0,0]}}])assert.throws(()=>validateLocalSave({...saved(),...override},'won-route',2,41));
});
test('cold/atlas reentry cannot reuse a context, move the character or reset an objective',()=>{
 const before=draw(),after={...draw(),sessionId:'latchford-b'};validateReentry(before,after,saved().local);
 for(const override of [{sessionId:before.sessionId},{stage:0},{space:'civic'},{floor:1},{position:[-125.8,-3,0]},{position:[-126+1e-12,-3,0]}])assert.throws(()=>validateReentry(before,{...after,...override},saved().local));
});
const restSample=(frame,at,extra={})=>({...sample(),at:at+20,draw:{...draw(),renderedFrames:frame,frameAt:at,...extra}});
test('stationary proof needs three distinct fresh draws spanning time at exactly the same pose',()=>{
 const observe=createStationaryObserver('latchford-a');
 assert.equal(observe(restSample(20,1000)),null);
 assert.equal(observe(restSample(21,1120)),null);
 assert.equal(observe(restSample(22,1240)),null);
 const proof=observe(restSample(23,1260));assert.equal(proof.drawCount,4);assert.equal(proof.spanMs,260);
 assert.deepEqual(proof.first.draw.position,proof.last.draw.position);
});
test('a repeated draw cannot attest passage of stationary time',()=>{
 const observe=createStationaryObserver('latchford-a');assert.equal(observe(restSample(20,1000)),null);
 for(let i=0;i<10;i++)assert.equal(observe({...restSample(20,1000),at:1400+i*10}),null);
 assert.equal(observe(restSample(21,1300)),null);
 assert.equal(observe(restSample(22,1320)).drawCount,3);
});
test('stationary observation rejects stale, hidden, inactive, wrong-scene and contradictory frames',()=>{
 for(const value of [{...restSample(20,1000),at:4000},{...restSample(20,1000),hidden:true},restSample(20,1000,{active:false}),restSample(20,1000,{sessionId:'other'}),restSample(20.5,1000)])assert.throws(()=>createStationaryObserver('latchford-a')(value));
 for(const value of [restSample(19,1100),restSample(21,999),restSample(21,1000),restSample(20,1100),restSample(20,1000,{position:[-125,-3,0]})]){
  const observe=createStationaryObserver('latchford-a');observe(restSample(20,1000));assert.throws(()=>observe(value));
 }
});
test('held input, residual motion or a one-trillionth-metre change restarts stationary evidence',()=>{
 for(const extra of [{input:[.000001,0]},{velocity:[.001,0]},{position:[-126+1e-12,-3,0]},{stage:3},{room:'Passage'}]){
  const observe=createStationaryObserver('latchford-a');observe(restSample(20,1000));observe(restSample(21,1200));
  assert.equal(observe(restSample(22,1300,extra)),null);
  assert.equal(observe(restSample(23,1400)),null);assert.equal(observe(restSample(24,1550)),null);
  assert(observe(restSample(25,1700)));
 }
});
test('saved resting-pose proof rejects the actual 2.7 mm interaction/reload discrepancy',()=>{
 const before=draw(),stored=saved();validateRestingSave(stored,'won-route',before,41);
 const actual=restSample(20,1000,{position:[-125.92850562558509,-3.0482943705788776,0]}).draw;
 const earlier={...stored,local:{...stored.local,position:[-125.92579675808288,-3.0482943705788776,0]}};
 assert.throws(()=>validateRestingSave(earlier,'won-route',actual,41),/exact resting position/);
 for(const local of [{...stored.local,space:'civic'},{...stored.local,floor:1},{...stored.local,stage:1},{...stored.local,position:[-126+1e-12,-3,0]}])assert.throws(()=>validateRestingSave({...stored,local},'won-route',before,41));
 assert.throws(()=>validateRestingSave({...stored,coins:51},'won-route',before,41));
});
test('actual released-joystick physics settles before acceptance without changing locomotion',async()=>{
 const fs=require('node:fs'),path=require('node:path');
 const {createLatchfordLayout,stepLatchford,latchfordPosition}=await import('../public/blackroot/latchford-layout.mjs');
 const layout=createLatchfordLayout(JSON.parse(fs.readFileSync(path.join(__dirname,'../public/blackroot/canon/latchford-3.0.json'),'utf8')));
 const state=layout.spawnAt([-125.92391019295161,-3.0482943705788776,0]);state.vx=-.08;
 const observe=createStationaryObserver('latchford-a'),released=latchfordPosition(state);let proof=null,frame=20;
 for(;frame<200;frame++){
  stepLatchford(state,{x:0,n:0},1/60,layout);
  proof=observe(restSample(frame,1000+(frame-20)*1000/60,{position:latchfordPosition(state),velocity:[state.vx,state.vn]}));
  if(proof)break;
 }
 assert(proof,'The unchanged production physics must reach an observed resting pose');
 assert(frame>80,'The earlier low-velocity waypoint must not count as stationary');
 assert(Math.abs(released[0]-state.x)>.0027,'The real braking tail must remain physically simulated');
 const resting=latchfordPosition(state);for(let i=0;i<600;i++)stepLatchford(state,{x:0,n:0},1/60,layout);
 assert.deepEqual(latchfordPosition(state),resting,'The observed resting pose must remain exactly stable through later idle frames');
});
test('physical fine-control planning remains bounded and accounts for learned pulse travel',()=>{
 for(const remaining of [.02,.08,.2,1,8,20])for(const frame of [16,120,250,900]){const p=precisePulse(remaining,frame,0);assert(p.strength>0&&p.strength<=1);assert(p.holdMs>=120&&p.holdMs<=600);assert(p.gain>=p.baseGain);const slower=precisePulse(remaining,frame,p.gain*2);assert(slower.strength<=p.strength);}
});
test('subpixel intended pulses become a nonzero measured pointer displacement with matching input evidence',()=>{
 for(const input of [[.003,0],[0,-.003],[-.002,.003],[.4,.6],[-1,0]]){const p=joystickCoordinates(81,832,input);assert(Number.isInteger(p.x)&&Number.isInteger(p.y));assert(Math.hypot(...p.input)>0&&Math.hypot(...p.input)<=1);const dx=(p.x-81)/48,dn=-(p.y-832)/48,n=Math.max(1,Math.hypot(dx,dn));assert(p.input.every((v,i)=>Math.abs(v-[dx/n,dn/n][i])<1e-12));}
 assert.equal(Math.hypot(...joystickCoordinates(81,832,[0,0]).input),0);
 for(const [cx,cy] of [[81.5,832.5],[81.125,832.375]]){
  const idle=joystickCoordinates(cx,cy,[0,0]);assert.equal(idle.x,cx);assert.equal(idle.y,cy);assert.equal(Math.hypot(...idle.input),0);
  const horizontal=joystickCoordinates(cx,cy,[.003,0]);assert.equal(horizontal.x,cx+1);assert.equal(horizontal.y,cy);assert.equal(horizontal.input[0],1/48);assert.equal(Math.abs(horizontal.input[1]),0);
  const north=joystickCoordinates(cx,cy,[0,.003]);assert.equal(north.x,cx);assert.equal(north.y,cy-1);assert.deepEqual(north.input,[0,1/48]);
 }
});
