const test=require('node:test'),assert=require('node:assert/strict');
const {validateSettlement,validateLocalSave,validateReentry,precisePulse,joystickCoordinates}=require('./latchford-arrival-browser.cjs');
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
 for(const override of [{sessionId:before.sessionId},{stage:0},{space:'civic'},{floor:1},{position:[-125.8,-3,0]}])assert.throws(()=>validateReentry(before,{...after,...override},saved().local));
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
