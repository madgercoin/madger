import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnAt,STATIONS,stepHub,groundAt,settlementGuideStick,settlementCameraInput,createSettlementGuideMarker,BURROW_GUIDE_INTERMEDIATE_GAIN} from '../public/blackroot/hub-layout.mjs';
import {createHubWaypointTracker,selectBurrowStickGuide} from '../public/blackroot/hub-navigation.mjs';

// Follow the actual advisory stick in the physics harness. This does not
// generate input in the game or replace the separate trusted browser tests.
for(const sprint of [false,true])test('custom guide completes every directed station approach with changing camera ('+(sprint?'sprint':'walk')+')',()=>{
 let completed=0,steps=0;
 for(const a of STATIONS)for(const b of STATIONS)if(a!==b){
  const state=spawnAt(a.at),track=createHubWaypointTracker();
  const pin=b.at,objective={route:null,pose:a.at,ready:false,base:'Main objective'};
  let arrived=false;
  for(let i=0;i<2200;i++){
   const guide=track(state,pin,i*100);
   assert(guide?.route,a.id+' → '+b.id+': missing route');
   if(guide.arrived){arrived=true;break;}
   const sample=selectBurrowStickGuide(objective,guide,state);
   const angle=(completed%3)*1.3+Math.floor(i/13)*.18,eye={x:Math.sin(angle),z:Math.cos(angle)},look={x:0,z:0};
   const stick=settlementGuideStick(sample.route,sample.pose,sample.ready,eye,look,angle,sprint,BURROW_GUIDE_INTERMEDIATE_GAIN);
   assert(stick,a.id+' → '+b.id+': stalled at '+JSON.stringify([state.x,state.n,state.h]));
   assert(Math.hypot(stick.x,stick.n)<=1+1e-9);
   stepHub(state,settlementCameraInput(stick.x,stick.n,sprint,eye,look,angle),.1);
   assert.notEqual(groundAt(state.x,state.n,state.h),null);
   steps++;
  }
  assert(arrived,a.id+' → '+b.id+': guide did not reach destination');
  assert(Math.hypot(state.x-pin[0],state.n-pin[1])<=.6&&Math.abs(state.h-pin[2])<=.25);
  completed++;
 }
 assert.equal(completed,110);assert(steps>10000);
});

test('one camera-relative cue temporarily guides the custom pin, then restores the objective',()=>{
 const marker={style:{},dataset:{},setAttribute(name,value){this[name]=value;}};
 const joystick={ownerDocument:{createElement:()=>marker},append(value){assert.equal(value,marker);}};
 const location={textContent:''},project=createSettlementGuideMarker(joystick,location);
 const state=spawnAt([10,0,0]),track=createHubWaypointTracker(),pin=[0,135,12];
 const objective={route:{points:[[10,0,0],[10,-5,0]]},pose:[10,0,0],ready:false,base:'Main objective'};
 const guide=track(state,pin,0),before=structuredClone({state,guide,objective,pin});
 const look={x:0,z:0};
 project(objective,{x:0,z:10},look,0);
 assert.equal(marker.dataset.guideKind,'objective');assert.equal(marker.style.background,'#ffd37f');
 const sample=selectBurrowStickGuide(objective,guide,state);
 project(sample,{x:0,z:10},look,0);
 assert.equal(marker.dataset.guideKind,'custom');assert.equal(marker.style.background,'#8ff8ff');assert.equal(marker.hidden,false);
 assert.match(location.textContent,/^Custom waypoint · Stick: .*cyan|^Custom waypoint · Stick: .*Cyan/);
 const original=marker.style.transform;project(sample,{x:10,z:0},look,Math.PI/2);assert.notEqual(marker.style.transform,original);
 for(const replacement of [null,{route:null},{...guide,arrived:true}])assert.equal(selectBurrowStickGuide(objective,replacement,state),objective);
 project(selectBurrowStickGuide(objective,null,state),{x:0,z:10},look,0);
 assert.equal(marker.dataset.guideKind,'objective');assert.equal(marker.style.background,'#ffd37f');assert.match(location.textContent,/^Main objective · Stick:/);
 assert.deepEqual({state,guide,objective,pin},before);
});
