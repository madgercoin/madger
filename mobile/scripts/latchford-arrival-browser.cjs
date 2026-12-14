'use strict';
/** Supplemental acceptance after a real, won WAY-01 and saved atlas reload.
 * Read-only saved-profile/rendered observations; all movement and interactions
 * use trusted browser input. This helper never seeds storage or calls gameplay.
 */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {planPulse,observePulse}=require('./hub-joystick-pulse.cjs');
const {validateArrival,observeWithDeadline}=require('./visible-road-input.cjs');
const ROOMS=['Passage','Shelter west','Shelter east','Dry store','Guide/wash'];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
function validateSettlement(sample,sessionId){
 const d=sample?.draw;assert(d?.place==='latchford'&&d.mode==='settlement','A rendered Latchford scene is required');
 assert(typeof d.sessionId==='string'&&d.sessionId&&(!sessionId||d.sessionId===sessionId),'Unexpected settlement scene identity');
 assert(d.active&&sample.focused&&!sample.hidden,'Settlement is not an active foreground scene');
 assert(Number.isFinite(sample.at)&&Number.isFinite(d.frameAt)&&Number.isFinite(sample.roundTripMs)&&sample.roundTripMs>=0&&sample.at-d.frameAt>=0&&sample.at-d.frameAt+sample.roundTripMs<=2000,'Settlement rendered observation is stale');
 assert(d.renderedFrames>=2&&d.drawCalls>0&&d.triangles>0,'Settlement lacks a completed visible draw');
 assert(d.footprints===49&&d.measuredDoors===98,'Wrong measured settlement source');
 assert(d.floor===0&&d.position?.length===3&&d.position.every(Number.isFinite)&&d.position[2]===0,'Wrong local settlement floor');
 assert(Math.abs(d.position[0])<=810&&Math.abs(d.position[1])<=640,'Settlement position left the source bounds');assert(Number.isInteger(d.stage)&&d.stage>=0&&d.stage<=4,'Invalid arrival stage');
 assert(d.space==='civic'||d.space==='accord','Unknown settlement space');
 assert(d.space==='accord'?ROOMS.includes(d.room):d.room===null,'Room and settlement space disagree');
 assert(d.velocity?.length===2&&d.velocity.every(Number.isFinite)&&d.input?.length===2&&d.input.every(Number.isFinite),'Invalid movement observation');
 assert(!sample.error,'Visible settlement save or graphics recovery error');return d;
}
function validateLocalSave(saved,runId,stage,coins){
 validateArrival(saved,runId);assert(saved.local&&saved.local.stage===stage,'Arrival objective stage was not persisted');
 assert(saved.local.floor===0&&saved.local.position?.length===3&&saved.local.position.every(Number.isFinite)&&saved.local.position[2]===0,'Invalid saved local position');
 if(coins!==undefined)assert.equal(saved.coins,coins,'Arrival reward changed unexpectedly');return saved.local;
}
function validateReentry(before,after,saved){
 assert.notEqual(after.sessionId,before.sessionId,'Reentry reused the previous settlement renderer');
 assert.equal(after.stage,saved.stage,'Objective changed during reentry');assert.equal(after.space,saved.space,'Saved space was not restored');
 assert.equal(after.floor,saved.floor,'Saved floor was not restored');assert.deepEqual(after.position,saved.position,'Settlement reentry moved the saved character');
}
const samePosition=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===3&&b.length===3&&a.every((value,index)=>value===b[index]);
/** A waypoint can be reached while the released joystick still has a small
 * physical braking tail. Observe its actual resting pose before asking an
 * interaction to save it; never pause, snap or otherwise alter the character. */
function createStationaryObserver(sessionId){
 let previous=null,first=null,drawCount=0;
 return current=>{
  const d=validateSettlement(current,sessionId);
  assert(Number.isSafeInteger(d.renderedFrames),'Invalid rendered frame count');
  if(previous){
   assert(d.renderedFrames>=previous.draw.renderedFrames&&d.frameAt>=previous.draw.frameAt,'Stationary observation moved backwards');
   if(d.renderedFrames===previous.draw.renderedFrames){
    assert.deepEqual(d,previous.draw,'A repeated frame changed its rendered contents');return null;
   }
   assert(d.frameAt>previous.draw.frameAt,'A new draw must have a later frame timestamp');
  }
  previous=structuredClone(current);
  if(d.input.some(value=>value!==0)||Math.hypot(...d.velocity)>1e-9){first=null;drawCount=0;return null;}
  if(!first||!samePosition(first.draw.position,d.position)||first.draw.space!==d.space||first.draw.room!==d.room||first.draw.floor!==d.floor||first.draw.stage!==d.stage){first=previous;drawCount=1;}
  else drawCount++;
  return drawCount>=3&&d.frameAt-first.draw.frameAt>=250?{first,last:previous,drawCount,spanMs:d.frameAt-first.draw.frameAt}:null;
 };
}
function validateRestingSave(saved,runId,draw,coins){
 const local=validateLocalSave(saved,runId,draw.stage,coins);
 assert.deepEqual(local.position,draw.position,'Interaction did not persist the exact resting position');
 assert.equal(local.space,draw.space,'Saved resting space changed');assert.equal(local.floor,draw.floor,'Saved resting floor changed');return local;
}
function precisePulse(remaining,frameMs,learnedGain){
 const p=planPulse(remaining,frameMs,false,learnedGain);
 // Retain the existing controller's conservative 65% travel target, while
 // allowing smaller analogue inputs at measured 1.2 m doors. CI245 showed
 // that lowering the target further to 45% made a clear doorway consume its entire
 // unchanged 20-second budget in repeated low-gain software-rendered pulses.
 return {...p,strength:Math.min(p.strength,Math.max(.003,.65*remaining/p.gain))};
}
function joystickCoordinates(cx,cy,input){
 let ox=Math.round(48*input[0]),oy=Math.round(-48*input[1]);
 if(ox===0&&oy===0&&Math.hypot(...input)>0){if(Math.abs(input[0])>=Math.abs(input[1]))ox=Math.sign(input[0]);else oy=-Math.sign(input[1]);}
 const dx=ox/48,dn=-oy/48,scale=Math.max(1,Math.hypot(dx,dn));return {x:cx+ox,y:cy+oy,input:[dx/scale,dn/scale]};
}
/** Runs in the page, observing only completed scene diagnostics and trusted
 * input events. Its own rAF does not call gameplay or modify application state. */
function installSettlementObserver(expectedSession){
 const receipts=[],limit=600,ring=new Array(limit),excluded={wrongSession:0,inactive:0,stale:0,invalid:0};
 let sequence=0,raf=null,stopped=false,seen='',count=0,first=null,last=null,unobserved=0;
 const metrics=Object.fromEntries(['frameMs','pixelRatio','drawCalls','triangles'].map(key=>[key,{min:Infinity,max:-Infinity,sum:0}]));
 const listen=e=>{if(!e.target?.closest?.('[aria-label="360 degree movement joystick"]'))return;receipts.push({sequence:++sequence,type:e.type,trusted:e.isTrusted,x:e.clientX,y:e.clientY,at:window.performance.now()});if(receipts.length>32)receipts.shift();};
 const tick=()=>{
  if(stopped)return;raf=requestAnimationFrame(tick);
  const d=window.madgerSettlementDiagnostics;if(!d)return;
  const key=d.sessionId+':'+d.renderedFrames;if(key===seen)return;seen=key;
  if(d.sessionId!==expectedSession||d.place!=='latchford'||d.mode!=='settlement'){excluded.wrongSession++;return;}
  if(!d.active||document.hidden||!document.hasFocus()){excluded.inactive++;return;}
  const now=window.performance.now();
  if(!Number.isFinite(d.frameAt)||d.frameAt>now||now-d.frameAt>2000){excluded.stale++;return;}
  if(!Number.isSafeInteger(d.renderedFrames)||d.renderedFrames<2||
   !Object.keys(metrics).every(key=>Number.isFinite(d[key])&&(key==='frameMs'?d[key]>=0:d[key]>0))||
   (last&&(d.renderedFrames<=last.renderedFrames||d.frameAt<=last.frameAt))){excluded.invalid++;return;}
  const value={renderedFrames:d.renderedFrames,frameAt:d.frameAt,frameMs:d.frameMs,pixelRatio:d.pixelRatio,drawCalls:d.drawCalls,triangles:d.triangles,space:d.space,room:d.room,stage:d.stage};
  if(last)unobserved+=d.renderedFrames-last.renderedFrames-1;
  first??=value;last=value;ring[count%limit]=value;count++;
  for(const [key,metric] of Object.entries(metrics)){metric.min=Math.min(metric.min,d[key]);metric.max=Math.max(metric.max,d[key]);metric.sum+=d[key];}
 };
 window.addEventListener('pointerdown',listen,true);window.addEventListener('pointerup',listen,true);window.addEventListener('pointercancel',listen,true);tick();
 return {
  read:()=>({sequence,receipts:[...receipts]}),
  performance:()=>({sessionId:expectedSession,
   scope:'Read-only foreground post-draw diagnostics observed by browser requestAnimationFrame. Summary covers observed frames only; frame-number gaps are unobserved snapshots, not evidence of dropped GPU frames or a device benchmark.',
   observedSamples:count,observedSpanMs:count?last.frameAt-first.frameAt:0,spanMeaning:'Last accepted frameAt minus first; may include excluded intervals and is not active rendering time or an FPS denominator.',first,last,unobservedSnapshotFrameNumbers:unobserved,excludedObservations:{...excluded},
   metrics:Object.fromEntries(Object.entries(metrics).map(([key,metric])=>[key,count?{min:metric.min,max:metric.max,mean:metric.sum/count}:null])),
   rawSampleLimit:limit,rawSamplesDiscarded:Math.max(0,count-limit),rawSamples:Array.from({length:Math.min(count,limit)},(_,index)=>ring[(Math.max(0,count-limit)+index)%limit]),
  }),
  dispose:()=>{if(stopped)return;stopped=true;cancelAnimationFrame(raf);window.removeEventListener('pointerdown',listen,true);window.removeEventListener('pointerup',listen,true);window.removeEventListener('pointercancel',listen,true);},
 };
}
async function verifyLatchfordArrival({page,report,record,click,shot,runId}){
 assert(typeof runId==='string'&&runId,'The completed journey ID is required');
 const result=report.latchford={status:'FAIL',scope:'Supplemental real-input Latchford exploration after a won WAY-01',runId,startedAt:new Date().toISOString(),checks:[],waypoints:[],interactions:[],reentries:[],inputs:[],rests:[],performanceSessions:[]};record();
 let observer=null,held=false,sessionId=null;
 const saveRead=()=>observeWithDeadline(()=>page.evaluate(id=>{
  const p=JSON.parse(localStorage.getItem('madger-expedition-3d-v1')||'null'),history=p?.history||[],r=history.find(item=>item.id===id),w=p?.world;
  return {checkpointId:p?.checkpoint?.id??null,journey:w?.journey??null,world:w?{at:w.at,visited:w.visited,completed:w.completed,gameDays:w.gameDays}:null,result:r?{id:r.id,won:r.won,distance:r.distance,score:r.score}:null,resultCopies:history.filter(item=>item.id===id).length,coins:p?.coins,local:w?.settlements?.latchford??null};
 },runId));
 const read=async()=>{const began=performance.now(),value=await observeWithDeadline(()=>page.evaluate(()=>({at:performance.now(),draw:window.madgerSettlementDiagnostics,focused:document.hasFocus(),hidden:document.hidden,error:/Settlement save interrupted|Latchford graphics unavailable/.test(document.body.innerText)})));return {...value,roundTripMs:performance.now()-began};};
 const sample=async()=>{const current=await read();validateSettlement(current,sessionId);return current.draw;};
 const installObserver=async()=>{observer=await observeWithDeadline(()=>page.evaluateHandle(installSettlementObserver,sessionId));};
 const removeObserver=async()=>{if(!observer)return;const current=observer;observer=null;await observeWithDeadline(async()=>{const stats=await current.evaluate(o=>{const value=o.performance();o.dispose();return value;});result.performanceSessions.push(stats);record();await current.dispose();});};
 const enter=async()=>{
  await click('Enter Latchford',90000);await page.getByLabel('3D Latchford settlement',{exact:true}).waitFor({timeout:90000});
  await page.waitForFunction(()=>window.madgerSettlementDiagnostics?.renderedFrames>=2,null,{timeout:90000});
  const current=await read();const d=validateSettlement(current);sessionId=d.sessionId;await installObserver();
  const viewport=page.viewportSize();assert(viewport,'Missing browser viewport');
  for(const label of ['360 degree movement joystick','Latchford arrival objective','Latchford local minimap']){const b=await page.getByLabel(label,{exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,'Clipped settlement control: '+label);}
  for(const name of ['SPRINT','LEAVE LATCHFORD']){const b=await page.getByRole('button',{name,exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,'Clipped settlement action: '+name);}
  return d;
 };
 const walk=async(target,{room,space}={})=>{
  const before=await sample(),span=distance(before.position,[...target,0]),deadline=Date.now()+Math.max(20000,12000+span*1200),rect=await page.getByLabel('360 degree movement joystick',{exact:true}).boundingBox();assert(rect,'The physical movement control is unavailable');
  const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,waypoint={target:[...target,0],before:before.position,pulses:[],status:'FAIL'};result.waypoints.push(waypoint);record();let current=before,gain=0;
  while(Date.now()<deadline){
   const dx=target[0]-current.position[0],dn=target[1]-current.position[1],remaining=Math.hypot(dx,dn);
   if(remaining<.10&&Math.hypot(...current.velocity)<.08)break;
   const plan=precisePulse(remaining,current.frameMs,gain),pointer=joystickCoordinates(cx,cy,remaining?[plan.strength*dx/remaining,plan.strength*dn/remaining]:[0,0]),input=pointer.input,frame=current.renderedFrames,startDistance=current.distance;
   const eventBefore=await observeWithDeadline(()=>observer.evaluate(o=>o.read())),pulse={...plan,input,from:current.position,requestedAt:new Date().toISOString()};waypoint.pulses.push(pulse);record();
   await page.mouse.move(pointer.x,pointer.y);const began=Date.now();await page.mouse.down();held=true;
   try{
    await page.waitForFunction(({frame,input,id})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.renderedFrames>frame&&d.input.every((v,i)=>Math.abs(v-input[i])<.0005);},{frame,input,id:sessionId},{timeout:Math.max(1,deadline-Date.now())});
    const rest=plan.holdMs-(Date.now()-began);if(rest>0)await page.waitForTimeout(Math.min(rest,Math.max(1,deadline-Date.now())));
   }finally{await page.mouse.up();held=false;}
   await page.waitForFunction(({frame,id})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.renderedFrames>frame&&d.input.every(v=>Math.abs(v)<.001)&&Math.hypot(...d.velocity)<.08;},{frame,id:sessionId},{timeout:Math.max(1,deadline-Date.now())});
   current=await sample();const receipts=(await observeWithDeadline(()=>observer.evaluate(o=>o.read()))).receipts.filter(e=>e.sequence>eventBefore.sequence);
   assert(receipts.some(e=>e.type==='pointerdown'&&e.trusted)&&receipts.some(e=>e.type==='pointerup'&&e.trusted),'Joystick pulse lacks trusted physical pointer receipts');
   const travel=current.distance-startDistance;assert(travel>=0,'Movement distance went backwards');gain=observePulse({...plan,strength:Math.hypot(...input)},travel);Object.assign(pulse,{after:current.position,travel,elapsedMs:Date.now()-began,receipts,frameMs:current.frameMs});result.inputs.push({kind:'joystick',sessionId,receipts});record();
  }
  current=await sample();assert(distance(current.position,[...target,0])<.10,'Physical joystick did not align to the measured waypoint '+target);assert(Math.hypot(...current.velocity)<.08,'Character did not settle at measured doorway');
  if(room)assert.equal(current.room,room);if(space)assert.equal(current.space,space);Object.assign(waypoint,{position:current.position,room:current.room,space:current.space,frames:current.renderedFrames,status:'PASS'});record();return current;
 };
 const rest=async(label)=>{
  const entry={label,status:'FAIL',observations:[]},observe=createStationaryObserver(sessionId),deadline=performance.now()+10000;result.rests.push(entry);record();
  try{while(performance.now()<deadline){
   const current=await read(),proof=observe(current);assert(performance.now()<deadline,'Character did not reach an observed stationary pose within ten seconds');
   if(current.draw.renderedFrames!==entry.observations.at(-1)?.draw.renderedFrames){entry.observations.push(current);if(entry.observations.length>24)entry.observations.shift();}
   if(proof){entry.proof=proof;entry.status='PASS';return proof.last.draw;}
   await page.waitForTimeout(Math.min(25,Math.max(1,deadline-performance.now())));
  }throw Error('Character did not reach an observed stationary pose within ten seconds');}
  finally{record();}
 };
 const waitSave=async(stage,coins,draw)=>{
  const deadline=Date.now()+10000;let saved;
  while(Date.now()<deadline){saved=await saveRead();if(saved.local?.stage===stage&&(coins===undefined||saved.coins===coins)&&(!draw||samePosition(saved.local.position,draw.position)))return draw?validateRestingSave(saved,runId,draw,coins):validateLocalSave(saved,runId,stage,coins);await page.waitForTimeout(25);}
  return draw?validateRestingSave(saved,runId,draw,coins):validateLocalSave(saved,runId,stage,coins);
 };
 const verifyWalkingGuidance=async stage=>{
  const label=page.getByLabel('Latchford walking guidance',{exact:true});
  const value=await label.textContent();
  assert(stage===4?value.includes('Free exploration · departures available'):/\d+ m walking to task/.test(value),'Missing stage-correct visible walking guidance: '+value);
 };
 const interact=async(label,stage,coins)=>{
  const before=await rest(label),entry={label,beforeStage:before.stage,position:before.position,before,status:'FAIL'};result.interactions.push(entry);record();
  await click(label);if(label==='Interact with Arrival desk'&&before.stage===4)await page.getByRole('status').filter({hasText:'Your arrival round is already recorded.'}).waitFor({timeout:10000});await page.waitForFunction(({expected,frame,id})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.stage===expected&&d.renderedFrames>frame;},{expected:stage,frame:before.renderedFrames,id:sessionId},{timeout:10000});const after=await sample();assert.deepEqual(after.position,before.position,'The stationary character moved during interaction');const saved=await waitSave(stage,coins,after);
  const visible=await page.getByLabel('Latchford arrival objective',{exact:true}).getAttribute('data-stage');assert.equal(visible,String(stage));await verifyWalkingGuidance(stage);Object.assign(entry,{afterStage:after.stage,room:after.room,after,saved,status:'PASS'});record();return after;
 };
 try{
  const baseline=await saveRead();validateLocalSave(baseline,runId,0);result.baseline=baseline;const coins=baseline.coins;assert(Number.isSafeInteger(coins)&&coins>=0&&coins<999990,'Invalid baseline earned currency');
  await page.getByText('Departures from Latchford',{exact:true}).waitFor({timeout:10000});await click('Close world map');
  const initial=await enter();assert(distance(initial.position,[-120,-11,0])<.06,'First arrival did not use its disclosed staging position');assert.equal(initial.stage,0);await verifyWalkingGuidance(0);result.initial=initial;await shot('06-latchford-courtyard');
  await walk([-120,-5.2],{room:'Passage',space:'accord'});await interact('Interact with Arrival desk',1,coins);
  await walk([-120,-3],{room:'Passage'});await walk([-126,-3],{room:'Shelter west'});await interact('Interact with Traveler list',2,coins);await shot('07-latchford-west-shelter');
  const preReload=await rest('Before cold page reload'),savedInside=await waitSave(2,coins,preReload);assert.equal(savedInside.space,'accord');
  result.reloadCheckpoint={status:'FAIL',before:preReload,saved:savedInside};record();
  await removeObserver();await page.reload({waitUntil:'networkidle',timeout:90000});await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
  const restoredSave=await saveRead();result.reloadCheckpoint.restoredSave=restoredSave;record();validateLocalSave(restoredSave,runId,2,coins);assert.deepEqual(restoredSave.local,savedInside,'Saved quest or room position changed during cold page reload');const restored=await enter();result.reloadCheckpoint.after=restored;record();validateReentry(preReload,restored,savedInside);assert.equal(restored.room,'Shelter west');await verifyWalkingGuidance(2);result.reloadCheckpoint.status='PASS';result.reentries.push({kind:'cold-page-reload',before:preReload,after:restored,saved:savedInside});await shot('08-latchford-restored-inside');
  result.checks.push('Real full-page reload creates a new scene and restores the exact inside-room position, stage 2, floor and earned currency');record();
  await walk([-120,-3],{room:'Passage'});await walk([-114,-3],{room:'Shelter east'});await shot('09-latchford-east-shelter');
  await walk([-120,-3],{room:'Passage'});await walk([-120,5],{room:'Passage'});await walk([-126,5],{room:'Dry store'});await shot('10-latchford-dry-store');
  await walk([-120,5],{room:'Passage'});await walk([-114,5],{room:'Guide/wash'});await interact('Interact with Route briefing',3,coins);await shot('11-latchford-guide-wash');
  await walk([-120,5],{room:'Passage'});await walk([-120,11],{space:'civic'});await shot('12-latchford-north-exit');result.checks.push('Physical directional input enters through the measured south door, visits all five rooms through their actual internal doors, and exits through the north door');
  await walk([-120,5],{room:'Passage'});await walk([-120,-5.2],{room:'Passage'});await interact('Interact with Arrival desk',4,coins+10);await shot('13-latchford-arrival-complete');
  await interact('Interact with Arrival desk',4,coins+10);const completed=await saveRead();validateLocalSave(completed,runId,4,coins+10);assert.deepEqual([...new Set(completed.local.visitedRooms)].sort(),[...ROOMS].sort());result.completed=completed;result.checks.push('Contextual arrival round grants exactly 10 gameplay coins once, retains all five room visits, and preserves the original successful WAY-01 result');
  await walk([-120,5.2],{room:'Passage'});const preAtlas=await rest('Interact with Registered departures');await click('Interact with Registered departures');await page.getByText('Departures from Latchford',{exact:true}).waitFor({timeout:10000});await removeObserver();
  const atlasSave=await saveRead();validateRestingSave(atlasSave,runId,preAtlas,coins+10);await shot('14-latchford-departures');await click('Close world map');
  const reentered=await enter();validateReentry(preAtlas,reentered,atlasSave.local);await verifyWalkingGuidance(4);result.reentries.push({kind:'departures-atlas',before:preAtlas,after:reentered,saved:atlasSave.local});await shot('15-latchford-atlas-reentry');result.checks.push('Registered departures opens the existing Latchford atlas; UI reentry creates a fresh scene at the exact saved position with completed quest and unchanged reward');
  await click('LEAVE LATCHFORD');await page.getByRole('button',{name:'Enter Latchford',exact:true}).waitFor({timeout:90000});await removeObserver();const final=await saveRead();validateLocalSave(final,runId,4,coins+10);result.final=final;result.status='PASS';result.completedAt=new Date().toISOString();record();return result;
 }catch(error){result.failure=String(error.stack||error);record();throw error;}
 finally{if(held)await page.mouse.up().catch(()=>{});if(observer){try{await removeObserver();}catch(error){result.cleanupError=String(error);record();}}}
}
module.exports={verifyLatchfordArrival,validateSettlement,validateLocalSave,validateReentry,createStationaryObserver,validateRestingSave,precisePulse,joystickCoordinates,installSettlementObserver};
