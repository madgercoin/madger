/** Run the driver policy against the real swept hub simulation with delayed input delivery. */
const test=require('node:test'),assert=require('node:assert/strict');
const {planPulse,observePulse}=require('./hub-joystick-pulse.cjs');
for(const frameMs of [1000/60,200,250])test('joystick pulses reach and stop across delayed '+Math.round(frameMs)+' ms frames',async()=>{
 const {spawnAt,SPAWN,stepHub}=await import('../public/blackroot/hub-layout.mjs');
 const state=spawnAt(SPAWN),targets=[[10,-9],[10,0],[10,-9]];
 let pulseIndex=0;
 for(const [index,target] of targets.entries()){
  const initialDistance=Math.hypot(target[0]-state.x,target[1]-state.n),deadline=Math.max(30,12+initialDistance),sprint=index===2;
  let elapsed=0,gain=0;
  while(Math.hypot(target[0]-state.x,target[1]-state.n)>=.65&&elapsed<deadline){
   const dx=target[0]-state.x,dn=target[1]-state.n,d=Math.hypot(dx,dn),before=state.distance;
   const plan=planPulse(d,frameMs,sprint,gain),input={x:plan.strength*dx/d,n:plan.strength*dn/d,sprint};
   const delayedFrames=[2,5,1,7][pulseIndex++%4];
   const frames=Math.ceil(plan.holdMs/frameMs)+delayedFrames;
   for(let frame=0;frame<frames;frame++){stepHub(state,input,Math.min(.25,frameMs/1000));elapsed+=frameMs/1000;}
   do{stepHub(state,{x:0,n:0,sprint},Math.min(.25,frameMs/1000));elapsed+=frameMs/1000;}while(Math.hypot(state.vx,state.vn)>=.12);
   elapsed+=.15;gain=observePulse(plan,state.distance-before);
  }
  assert(elapsed<deadline,'Original waypoint deadline exceeded');
  assert(Math.hypot(target[0]-state.x,target[1]-state.n)<.65,'Approach threshold missed');
  assert(Math.hypot(state.vx,state.vn)<.12,'Pointer release did not settle');
 }
 assert(state.distance<45,'Latency feedback caused excessive overshoot/oscillation');
});
