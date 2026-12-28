'use strict';
/** Additive acceptance after the actual WAY-01, Latchford and WAY-02 scopes.
 * Reads rendered/earned state only. Every movement and contextual action uses
 * the visible UI with trusted pointer input; no seed, storage or game mutation. */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {observeWithDeadline,observeOwnedHandle}=require('./observer-deadline.cjs');
const {precisePulse,joystickCoordinates}=require('./latchford-arrival-browser.cjs');
const {observePulse}=require('./hub-joystick-pulse.cjs');
const {validateWay02Arrival,validateWay02Observation}=require('./way02-journey-browser.cjs');
const ROOMS=['Common room','Kitchen','Passage/stairs'],STATIONS=['serving','basket','wash','token','departures'],SCOPE_MS=360000;
// This same route is exercised against the production walker in contracts.
// It prescribes ordinary input targets, never a saved pose or a game setter.
const KITCHEN_ROUTE=Object.freeze([
 {id:'offer',points:[[-120,-6,'Passage/stairs'],[-124,-6,'Common room'],[-129.95,-6.9,'Common room']],station:'serving',label:'Interact with Long serving table',stage:1},
 {id:'collect',points:[[-126,-6,'Common room'],[-124.1,-4.1,'Common room']],station:'basket',label:'Interact with Repaired river basket',stage:2},
 {id:'wash',points:[[-124,-6,'Common room'],[-120,-6,'Passage/stairs'],[-116,-6,'Kitchen'],[-110.05,-5,'Kitchen']],station:'wash',label:'Interact with Covered wash bench',stage:3},
 {id:'return',points:[[-116,-6,'Kitchen'],[-120,-6,'Passage/stairs'],[-124,-6,'Common room'],[-124.1,-4.1,'Common room']],station:'basket',label:'Interact with Repaired river basket',stage:4},
 {id:'report',points:[[-126,-6,'Common room'],[-129.95,-6.9,'Common room']],station:'serving',label:'Interact with Long serving table',stage:5},
 {id:'departures',points:[[-124,-6,'Common room'],[-120,-6,'Passage/stairs'],[-120,-8,'Passage/stairs']]},
].map(leg=>Object.freeze({...leg,points:Object.freeze(leg.points.map(p=>Object.freeze(p)))})));
const finite=Number.isFinite,carry=stage=>stage===2?'empty':stage===3?'prepared':null;
const equalSet=(a,b,label)=>{assert(Array.isArray(a),label);assert.deepEqual([...a].sort(),[...b].sort(),label);};
const samePosition=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===3&&b.length===3&&a.every((v,i)=>v===b[i]);
function kitchenRoom(p){
 if(!Array.isArray(p)||p.length!==3||!p.every(finite)||p[2]!==2.4||p[0]<-132||p[0]>=-108||p[1]<-10||p[1]>=10)return null;
 return p[0]>=-122&&p[0]<-118?'Passage/stairs':p[1]<-2?(p[0]<-122?'Common room':'Kitchen'):null;
}
function validateKitchenSample(s,sessionId,documentAt,hostNow=s.receivedAt){
 const d=s?.draw;assert(d?.mode==='settlement'&&d.place==='reedbank'&&d.space==='kitchen','A real rendered Reedbank Kitchen is required');
 assert(typeof d.sessionId==='string'&&d.sessionId&&(!sessionId||d.sessionId===sessionId),'Wrong Kitchen scene identity');
 assert(finite(s.documentAt)&&s.documentAt>0&&(documentAt===undefined||s.documentAt===documentAt),'Wrong browser document');
 assert(d.active&&s.focused&&!s.hidden&&!s.error,'Kitchen is inactive or has a visible save/graphics error');
 assert(s.canvasVisible===true&&s.loadingOverlay===false,'The Kitchen loading overlay still covers the visible input controls');
 assert([s.at,s.roundTripMs,s.receivedAt,hostNow,d.frameAt].every(finite)&&s.roundTripMs>=0&&s.at>=d.frameAt&&hostNow>=s.receivedAt&&s.at-d.frameAt+s.roundTripMs+hostNow-s.receivedAt<=2000,'Kitchen completed draw is stale');
 assert(Number.isSafeInteger(d.renderedFrames)&&d.renderedFrames>=2&&d.drawCalls>0&&d.triangles>0,'Kitchen lacks an actual completed draw');
 assert(d.floor===0&&kitchenRoom(d.position)===d.room&&ROOMS.includes(d.room),'Position, measured room or +2.4 m floor disagree');
 assert(d.footprints===1&&d.measuredDoors===8,'Wrong measured Kitchen source inventory');
 assert(Number.isInteger(d.stage)&&d.stage>=0&&d.stage<=5&&d.carrying===carry(d.stage),'Carry item and objective phase disagree');
 assert(d.velocity?.length===2&&d.velocity.every(finite)&&d.input?.length===2&&d.input.every(finite)&&finite(d.distance)&&d.distance>=0&&finite(d.frameMs)&&d.frameMs>=0,'Invalid physical movement observation');
 return d;
}
function journeyProof(profile,priorRunId,runId){
 const history=profile?.history??[],w=profile?.world;
 return {checkpoint:profile?.checkpoint,checkpointSha256:null,journey:w?.journey,world:w?{at:w.at,visited:w.visited,completed:w.completed,gameDays:w.gameDays}:null,local:w?.settlements?.latchford??null,
  coins:profile?.coins,gems:profile?.gems,runs:profile?.runs,heroShards:profile?.heroShards,heroUnlocks:profile?.heroUnlocks,completedIds:profile?.completedIds,
  priorResult:history.find(r=>r.id===priorRunId)??null,priorCopies:history.filter(r=>r.id===priorRunId).length,result:history.find(r=>r.id===runId)??null,resultCopies:history.filter(r=>r.id===runId).length};
}
function validateEarnedKitchenAccess(report,saved){
 const w=report.way02;assert(report.attempts===1&&report.latchford?.status==='PASS'&&w?.status==='PASS'&&w.attempts===1,'The original real journey and Latchford scopes must complete first');
 assert(w.reload?.status==='PASS'&&w.runId&&w.runId!==w.baseline?.priorResult?.id,'The actual tagged WAY-02 and cold recovery are required');
 assert.equal(report.latchford.runId,w.baseline.priorResult.id);assert.deepEqual(w.source,report.source,'Route and Kitchen evidence sources differ');
 validateWay02Observation(w.victory,w.runId,{phase:'won',saved:false});
 assert(w.inputs?.some(i=>i.warning&&i.after&&i.receipts?.some(e=>e.type==='keydown'&&e.trusted)),'Actual visible WAY-02 hazard input evidence is missing');
 assert(/^[a-f0-9]{64}$/.test(saved.sha256),'Missing exact durable-profile digest');assert.equal(saved.profile?.checkpoint,null);assert.equal(saved.profile?.world?.journey,null);
 const proof=journeyProof(saved.profile,w.baseline.priorResult.id,w.runId);validateWay02Arrival(proof,w.runId,w.baseline,w.victory.draw.transitProgress);assert.deepEqual(proof,w.reloadedArrival,'The actual earned arrival changed before the Kitchen visit');
 const local=saved.profile.world.settlements?.reedbank;assert(local?.version===1&&local.stage===0&&local.carrying===null,'A fresh earned Kitchen record is required, not a precompleted fixture');assert.deepEqual(local.position,[-120,-8,2.4]);
 return saved;
}
function conservedProfile(profile){const copy=structuredClone(profile);copy.coins=0;delete copy.world.settlements.reedbank;return copy;}
function validateKitchenSave(saved,baseline,stage,draw){
 assert(/^[a-f0-9]{64}$/.test(saved?.sha256),'Missing complete durable-profile digest');const p=saved.profile,local=p?.world?.settlements?.reedbank;
 assert.deepEqual(conservedProfile(p),conservedProfile(baseline.profile),'Kitchen changed the prior hub, Latchford, route, companion, inventory or result records');
 assert.equal(p.coins,baseline.profile.coins+(stage===5?10:0),'The optional reward was missing, early or duplicated');
 assert(local?.version===1&&local.space==='kitchen'&&local.floor===0&&local.stage===stage&&local.carrying===carry(stage),'Invalid saved Kitchen phase/item/floor');
 assert(ROOMS.includes(kitchenRoom(local.position)),'Saved Kitchen position is outside the available measured rooms');
 assert(Array.isArray(local.visited)&&local.visited.every(id=>STATIONS.includes(id))&&new Set(local.visited).size===local.visited.length,'Invalid contextual visit records');
 assert(Array.isArray(local.visitedRooms)&&local.visitedRooms.every(r=>ROOMS.includes(r))&&new Set(local.visitedRooms).size===local.visitedRooms.length,'Invalid room visit records');
 if(draw){assert.equal(draw.stage,stage);assert.equal(draw.carrying,local.carrying);assert.equal(draw.room,kitchenRoom(local.position));assert.deepEqual(local.position,draw.position,'Saved Kitchen checkpoint differs from the exact resting actor pose');}
 return local;
}
function validateKitchenReentry(before,after,saved,{cold=false}={}){
 assert.notEqual(after.draw.sessionId,before.draw.sessionId,'Kitchen reentry reused the renderer');
 assert(cold?after.documentAt>before.documentAt:after.documentAt===before.documentAt,'Kitchen reentry has the wrong document identity');
 const local=saved.profile.world.settlements.reedbank;assert.deepEqual(after.draw.position,local.position,'Reentry moved the exact saved actor');assert.equal(after.draw.stage,local.stage);assert.equal(after.draw.carrying,local.carrying);assert.equal(after.draw.room,kitchenRoom(local.position));assert.equal(after.draw.floor,0);
}
function validateKitchenColdRestore(before,after,baseline){
 validateKitchenSample(before.observation);validateKitchenSample(after.observation);
 validateKitchenSave(before.saved,baseline,2,before.observation.draw);validateKitchenSave(after.saved,baseline,2,after.observation.draw);
 assert.deepEqual(after.saved.profile,before.saved.profile,'The full profile changed during direct stage-2 reload');assert.equal(after.saved.sha256,before.saved.sha256,'The durable profile bytes changed during direct reload');
 validateKitchenReentry(before.observation,after.observation,before.saved,{cold:true});
}
function validateKitchenEntry(dismissed,current){
 validateKitchenSample(dismissed);validateKitchenSample(current,dismissed.draw.sessionId,dismissed.documentAt);
 assert(current.draw.renderedFrames>dismissed.draw.renderedFrames&&current.draw.frameAt>dismissed.at,'Kitchen entry needs a fresh completed draw after the loading overlay was observed dismissed');return current;
}
function createKitchenStationaryObserver(sessionId,documentAt){
 let previous=null,first=null,count=0;
 return current=>{
  const d=validateKitchenSample(current,sessionId,documentAt);
  if(previous){assert(d.renderedFrames>=previous.draw.renderedFrames&&d.frameAt>=previous.draw.frameAt,'Kitchen draw counter/time moved backwards');if(d.renderedFrames===previous.draw.renderedFrames){assert.deepEqual(d,previous.draw,'One draw has contradictory contents');return null;}assert(d.frameAt>previous.draw.frameAt,'New Kitchen draw has no fresh timestamp');}
  previous=structuredClone(current);
  if(d.input.some(v=>v!==0)||Math.hypot(...d.velocity)>1e-9){first=null;count=0;return null;}
  if(!first||!samePosition(first.draw.position,d.position)||first.draw.room!==d.room||first.draw.stage!==d.stage||first.draw.carrying!==d.carrying){first=previous;count=1;}else count++;
  return count>=3&&d.frameAt-first.draw.frameAt>=250?{first,last:previous,drawCount:count,spanMs:d.frameAt-first.draw.frameAt}:null;
 };
}
/** Full profile is read only after proving that there is no live checkpoint.
 * No future course, seed, setter or injected profile is returned/installed. */
async function readKitchenSavedProof(){
 const raw=localStorage.getItem('madger-expedition-3d-v1'),p=raw?JSON.parse(raw):null;
 if(!p||p.version!==1||p.checkpoint!==null||p.world?.journey!==null)throw Error('The real completed journey profile is unavailable');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));return {profile:p,sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')};
}
function readKitchenPage(request){
 const text=document.body.innerText,canvas=document.querySelector('[aria-label="3D Reedbank Kitchen"]'),rect=canvas?.getBoundingClientRect();
 const observation={at:performance.now(),documentAt:performance.timeOrigin,draw:window.madgerSettlementDiagnostics,focused:document.hasFocus(),hidden:document.hidden,error:/Settlement save interrupted|Reedbank graphics unavailable/.test(text),loadingOverlay:text.includes('Entering Reedbank Kitchen')||text.includes('Return to Expedition'),canvasVisible:Boolean(rect&&rect.width>0&&rect.height>0)};
 if(request==null)return observation;
 // The same transport read captures the completed draw and the existing
 // observer's trusted input receipts after release. Never replay an input.
 const {observer,sequence}=request;
 if(!Number.isSafeInteger(sequence)||sequence<0||typeof observer?.read!=='function')throw Error('Invalid Kitchen pulse observation cursor');
 const input=observer.read(sequence);
 if(!Number.isSafeInteger(input?.sequence)||input.sequence<sequence||!Array.isArray(input.receipts)||input.receipts.some((e,i)=>!Number.isSafeInteger(e.sequence)||e.sequence<=(i?input.receipts[i-1].sequence:sequence)||e.sequence>input.sequence))throw Error('Invalid Kitchen pulse receipt sequence');
 return {observation,input};
}
function installKitchenObserver(){
 const limit=600,ring=new Array(limit),receipts=[],excluded={identity:0,inactive:0,stale:0,invalid:0},metrics=Object.fromEntries(['frameMs','pixelRatio','drawCalls','triangles'].map(k=>[k,{min:Infinity,max:-Infinity,sum:0}]));
 let expected=null,retired=new Set(),sequence=0,raf=null,stopped=false,count=0,first=null,last=null,unobserved=0;
 const listen=e=>{const target=e.target?.closest?.('[aria-label="360 degree movement joystick"],button,[role="button"]');if(!target)return;receipts.push({sequence:++sequence,type:e.type,trusted:e.isTrusted,label:target.getAttribute('aria-label')||target.textContent.trim(),x:e.clientX,y:e.clientY,at:window.performance.now()});if(receipts.length>48)receipts.shift();};
 const tick=()=>{
  if(stopped)return;raf=requestAnimationFrame(tick);const d=window.madgerSettlementDiagnostics;if(!d)return;
  if(d.place!=='reedbank'||d.mode!=='settlement'||retired.has(d.sessionId)||(expected&&d.sessionId!==expected)){excluded.identity++;return;}
  // Check health even when the last submitted frame has not changed.
  if(!d.active||document.hidden||!document.hasFocus()){excluded.inactive++;return;}const now=window.performance.now();
  if(!Number.isFinite(d.frameAt)||d.frameAt>now||now-d.frameAt>2000){excluded.stale++;return;}
  if(!Number.isSafeInteger(d.renderedFrames)||d.renderedFrames<2||!Object.keys(metrics).every(k=>Number.isFinite(d[k])&&(k==='frameMs'?d[k]>=0:d[k]>0))){excluded.invalid++;return;}
  expected??=d.sessionId;if(last&&d.renderedFrames===last.renderedFrames)return;
  if(last&&(d.renderedFrames<last.renderedFrames||d.frameAt<=last.frameAt)){excluded.invalid++;return;}
  const sample={renderedFrames:d.renderedFrames,frameAt:d.frameAt,frameMs:d.frameMs,pixelRatio:d.pixelRatio,drawCalls:d.drawCalls,triangles:d.triangles,room:d.room,stage:d.stage,carrying:d.carrying};
  if(last)unobserved+=d.renderedFrames-last.renderedFrames-1;first??=sample;last=sample;ring[count%limit]=sample;count++;for(const [k,m]of Object.entries(metrics)){m.min=Math.min(m.min,d[k]);m.max=Math.max(m.max,d[k]);m.sum+=d[k];}
 };for(const type of ['pointerdown','pointerup','pointercancel','click'])window.addEventListener(type,listen,true);tick();
 const snapshot=()=>({sessionId:expected,documentAt:window.performance.timeOrigin,scope:'Read-only foreground completed-draw observations; frameMs is a raw callback interval, not GPU time. Waypoint/capture observations do not establish a benchmark or dropped-frame count.',observedSamples:count,observedSpanMs:count?last.frameAt-first.frameAt:0,spanMeaning:'First-to-last accepted draw span; may include excluded gaps, not active rendering time or an FPS denominator.',first,last,unobservedSnapshotFrameNumbers:unobserved,excludedObservations:{...excluded},metrics:Object.fromEntries(Object.entries(metrics).map(([k,m])=>[k,count?{min:m.min,max:m.max,mean:m.sum/count}:null])),rawSampleLimit:limit,rawSamplesDiscarded:Math.max(0,count-limit),rawSamples:Array.from({length:Math.min(count,limit)},(_,i)=>ring[(Math.max(0,count-limit)+i)%limit])});
 return {cursor:()=>sequence,read:(since=0)=>({sequence,receipts:receipts.filter(e=>e.sequence>since)}),performance:snapshot,rotateScene(sessionId){
  if(stopped||!expected||expected!==sessionId)throw Error('Kitchen observer cannot rotate an unbound or foreign scene');
  const stats=snapshot();retired.add(expected);expected=null;count=0;first=null;last=null;unobserved=0;ring.fill(undefined);
  for(const key of Object.keys(excluded))excluded[key]=0;for(const m of Object.values(metrics)){m.min=Infinity;m.max=-Infinity;m.sum=0;}
  return {...stats,inputCursorAtRotation:sequence};
 },dispose(){if(stopped)return;stopped=true;cancelAnimationFrame(raf);for(const type of ['pointerdown','pointerup','pointercancel','click'])window.removeEventListener(type,listen,true);}};
}
async function disposeKitchenObserver(observer,onStats,timeoutMs=2000,reportTiming){
 const errors=[];try{const stats=await observeWithDeadline(()=>observer.evaluate(o=>{const result=o.performance();o.dispose();return result;}),timeoutMs,t=>reportTiming?.('dispose-frame-observer',t));onStats(stats);}catch(error){errors.push(error);}
 // Even failed or non-returning observation must attempt a bounded handle
 // release. These are two cleanup bounds, not a relaxation of draw freshness.
 try{await observeWithDeadline(()=>observer.dispose(),timeoutMs,t=>reportTiming?.('release-observer-handle',t));}catch(error){errors.push(error);}
 if(errors.length===1)throw errors[0];if(errors.length>1)throw new AggregateError(errors,'Kitchen observer cleanup failed: '+errors.map(String).join('; '));
}
// The rotation RPC can provide the input cursor atomically with its archived
// renderer stats. No second transport read is required before the one click.
// A receipt must still be trusted, correctly labelled and strictly newer.
async function clickKitchenButton({label,timeout=10000,before,cursor,receipts,click,remaining,result,record,handoff=false}){
 const prior=before===undefined?await cursor():before;
 assert(Number.isSafeInteger(prior)&&prior>=0,'Invalid Kitchen input cursor');
 const entry={kind:'button',label,attempt:1,requestedAt:new Date().toISOString()};result.inputs.push(entry);record();
 await click(label,remaining(timeout));entry.receipts=await receipts(prior);
 const matches=e=>Number.isSafeInteger(e.sequence)&&e.sequence>prior&&e.type==='click'&&e.trusted===true&&e.label===label;
 assert(entry.receipts.some(matches),'Visible button lacks a trusted click receipt: '+label);
 // For a chained input, the receipt batch must end with this verified click.
 // Any later event invalidates the handoff; never carry a cursor past it.
 if(handoff){
  const terminal=entry.receipts.at(-1);
  assert(matches(terminal)&&entry.receipts.every((e,i)=>Number.isSafeInteger(e.sequence)&&e.sequence>(i?entry.receipts[i-1].sequence:prior)),'Kitchen chained input lacks a terminal trusted click: '+label);
  entry.handoffCursor=terminal.sequence;
 }
 record();return entry.handoffCursor;
}
// Archive the outgoing renderer while its document is still responsive. The
// atlas may be expensive to mount; never move the sample archive RPC onto
// that transition. Retire only the measured scene; keep the trusted listener
// and require a terminal departure receipt before handing off to map close.
async function beginKitchenAtlasDeparture({beforeAtlas,rotate,archive,clickObserved}){
 const sessionId=beforeAtlas.draw.sessionId;
 const stats=await rotate(sessionId);
 assert.equal(stats.sessionId,sessionId,'Kitchen atlas archive belongs to a foreign renderer');
 assert(Number.isSafeInteger(stats.inputCursorAtRotation)&&stats.inputCursorAtRotation>=0,'Invalid Kitchen atlas archive cursor');
 archive(stats);
 return clickObserved('Interact with Reedbank departures',10000,stats.inputCursorAtRotation,true);
}
// Near a measured doorway, a whole CSS pixel can move the actor farther
// than the unchanged 35 mm arrival tolerance (Build51, Kitchen return).
// Trusted PointerEvent coordinates carry quarter pixels without rounding.
// Keep the original coarse driver outside this final approach.
function kitchenJoystickCoordinates(cx,cy,input,distance){
 if(distance>=.2)return joystickCoordinates(cx,cy,input);
 const step=.25;
 let ox=Math.round(48*input[0]/step)*step,oy=Math.round(-48*input[1]/step)*step;
 if(ox===0&&oy===0&&Math.hypot(...input)>0){if(Math.abs(input[0])>=Math.abs(input[1]))ox=step*Math.sign(input[0]);else oy=-step*Math.sign(input[1]);}
 const dx=ox/48,dn=-oy/48,scale=Math.max(1,Math.hypot(dx,dn));return {x:cx+ox,y:cy+oy,input:[dx/scale,dn/scale]};
}
async function verifyReedbankKitchen({page,report,record,click,shot,assertHealthy}){
 assert.equal(typeof assertHealthy,'function','The original error/stall gate must remain installed');
 const result=report.reedbank={status:'FAIL',scope:'One earned Reedbank Kitchen visit after actual WAY-01/Latchford/WAY-02; no native or physical-device claim',source:report.source,runId:report.way02?.runId,attempts:1,startedAt:new Date().toISOString(),budgetMs:SCOPE_MS,checks:[],entries:[],waypoints:[],inputs:[],interactions:[],rests:[],reentries:[],screenshots:[],performanceSessions:[]};record();
 const began=performance.now(),deadline=began+SCOPE_MS;let observer=null,held=false,sessionId=null,documentAt=null,last=null,baseline=null;
 const remaining=cap=>{const left=deadline-performance.now();assert(left>0,'The single Kitchen scope exceeded its six-minute wall-clock budget');return Math.max(1,Math.min(cap,left));};
 // Attribute a deadline failure to its exact observer operation, without
 // extending the two-second RPC limit or the full six-minute scope.
 const trace=(operation,timing)=>{
  if(timing.outcome!=='returned')result.observerFailure={operation,...timing};
 };
 const observe=(fn,operation='live-input')=>observeWithDeadline(fn,remaining(2000),t=>trace(operation,t));
 const saveRead=()=>observe(()=>page.evaluate(readKitchenSavedProof),'read-saved-profile');
 const read=async(sequence)=>{const started=performance.now(),value=await observe(()=>sequence===undefined?page.evaluate(readKitchenPage):page.evaluate(readKitchenPage,{observer,sequence}),sequence===undefined?'observe-scene':'observe-pulse-and-receipts');const observation=sequence===undefined?value:value.observation;last={...observation,receivedAt:performance.now(),roundTripMs:performance.now()-started};assertHealthy();return sequence===undefined?last:{observation:last,input:value.input};};
 const sample=async()=>{const s=await read();validateKitchenSample(s,sessionId,documentAt);return s;};
 const install=async()=>{assert(!observer);observer=await observeOwnedHandle(fn=>observe(fn,'install-observer'),()=>page.evaluateHandle(installKitchenObserver),
  (stage,error)=>{(result.lateCleanupErrors??=[]).push({stage,message:String(error)});record();});};
 const remove=async()=>{if(!observer)return;const old=observer;observer=null;await disposeKitchenObserver(old,s=>{result.performanceSessions.push(s);record();},remaining(2000),trace);};
 const cursor=()=>observe(()=>observer.evaluate(o=>o.cursor()),'read-input-cursor');
 const receipts=async sequence=>(await observe(()=>observer.evaluate((o,n)=>o.read(n),sequence),'read-input-receipts')).receipts;
 const clickObserved=(label,timeout=10000,before,handoff=false)=>clickKitchenButton({label,timeout,before,cursor,receipts,click,remaining,result,record,handoff});
 const capture=async name=>{const before=await sample();await shot(name);const after=await sample();assert.equal(after.documentAt,before.documentAt);assert.equal(after.draw.sessionId,before.draw.sessionId);assert(after.draw.renderedFrames>=before.draw.renderedFrames);result.screenshots.push({name,before,after});record();return after;};
 const verifyWalkingGuidance=async(stage)=>{
  const proof=await observe(()=>page.evaluate(()=>{
   const node=document.querySelector('[aria-label="Reedbank walking guidance"]'),map=document.querySelector('canvas[aria-label="Reedbank Kitchen ground-floor minimap"]');
   if(!node||!map)return null;
   const pixels=map.getContext('2d').getImageData(0,0,map.width,map.height).data;let gold=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]===255&&pixels[i+1]===211&&pixels[i+2]===127&&pixels[i+3]===255)gold++;
   return {text:node.textContent,gold,stage:Number(document.querySelector('[aria-label="Reedbank carry objective"]')?.dataset.stage)};
  }));
  assert(proof&&proof.stage===stage,'Walking guide did not follow the real carry phase');
  if(stage<5){
   // The movement layer appends an eight-way cue or a station action.
   // Check the complete line, including the distance and any visible cue.
   const walking=/ · \d+ m walking to task(?: · (?:Interact now|Stick: (?:forward(?:-left|-right)?|back(?:-left|-right)?|left|right) · (?:Ease stick to gold marker|Gold stick marker)))?$/;
   assert(walking.test(proof.text),'Invalid walking guidance: '+proof.text);
   assert(proof.gold>0,'Missing painted task route');
  }
  else{assert(proof.text.endsWith('Free exploration'));assert.equal(proof.gold,0,'Completed carry retained objective gold');}
  (result.walkingGuidance??=[]).push(proof);record();
 };
 const enter=async(before)=>{
  assert(observer,'Observe the real entry input before mounting');await clickObserved('Enter Reedbank Kitchen',90000,before);await page.getByLabel('3D Reedbank Kitchen',{exact:true}).waitFor({timeout:remaining(90000)});
  await page.waitForFunction(()=>{const d=window.madgerSettlementDiagnostics;return d?.place==='reedbank'&&d.renderedFrames>=2;},null,{timeout:remaining(90000)});
  await page.getByText('Entering Reedbank Kitchen',{exact:true}).waitFor({state:'hidden',timeout:remaining(90000)});await page.getByRole('button',{name:'Return to Expedition',exact:true}).waitFor({state:'hidden',timeout:remaining(90000)});
  const dismissed=await read();validateKitchenSample(dismissed);const entry={dismissed,status:'FAIL'};result.entries.push(entry);record();
  await page.waitForFunction(({id,frame,at})=>{const d=window.madgerSettlementDiagnostics,text=document.body.innerText;return d?.sessionId===id&&d.renderedFrames>frame&&d.frameAt>at&&!text.includes('Entering Reedbank Kitchen')&&!text.includes('Return to Expedition');},{id:dismissed.draw.sessionId,frame:dismissed.draw.renderedFrames,at:dismissed.at},{timeout:remaining(90000)});
  const current=validateKitchenEntry(dismissed,await read());entry.ready=current;entry.status='PASS';record();sessionId=current.draw.sessionId;documentAt=current.documentAt;const viewport=page.viewportSize();assert.deepEqual(viewport,{width:430,height:920});
  for(const label of ['360 degree movement joystick','Reedbank carry objective','Reedbank Kitchen ground-floor minimap']){const b=await page.getByLabel(label,{exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,'Clipped Kitchen control: '+label);}
  for(const label of ['SPRINT','LEAVE KITCHEN']){const b=await page.getByRole('button',{name:label,exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,'Clipped Kitchen action: '+label);}const action=await page.getByRole('button',{name:/^Interact with /}).boundingBox();assert(action&&action.x>=0&&action.y>=0&&action.x+action.width<=viewport.width+1&&action.y+action.height<=viewport.height+1,'Clipped Kitchen contextual action');await verifyWalkingGuidance(current.draw.stage);return current;
 };
 const release=async()=>{if(!held)return;held=false;await observeWithDeadline(()=>page.mouse.up());};
 const walk=async(target,room)=>{
  let current=await sample();const before=current.draw,span=Math.hypot(target[0]-before.position[0],target[1]-before.position[1]),until=Math.min(deadline,performance.now()+Math.max(20000,12000+span*1200));
  const rect=await page.getByLabel('360 degree movement joystick',{exact:true}).boundingBox();assert(rect);const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,waypoint={target:[...target,2.4],room,before:before.position,status:'FAIL',pulses:[]};result.waypoints.push(waypoint);record();let gain=0;
  const time=cap=>{const left=until-performance.now();assert(left>0,'Kitchen physical waypoint timed out: '+target);return Math.max(1,Math.min(cap,left));};
  while(performance.now()<until){
   const d=current.draw,dx=target[0]-d.position[0],dn=target[1]-d.position[1],left=Math.hypot(dx,dn);if(left<.035&&Math.hypot(...d.velocity)<.08)break;
   const plan=precisePulse(left,d.frameMs,gain),pointer=kitchenJoystickCoordinates(cx,cy,left?[plan.strength*dx/left,plan.strength*dn/left]:[0,0],left),input=pointer.input,prior=await cursor(),pulse={...plan,input,before:current,requestedAt:new Date().toISOString(),status:'FAIL'};waypoint.pulses.push(pulse);record();validateKitchenSample(current,sessionId,documentAt,performance.now());
   await observe(()=>page.mouse.move(pointer.x,pointer.y));const started=performance.now();held=true;
   try{await observe(()=>page.mouse.down());await page.waitForFunction(({frame,input,id})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.renderedFrames>frame&&d.input.every((v,i)=>Math.abs(v-input[i])<.0005);},{frame:d.renderedFrames,input,id:sessionId},{timeout:time(20000)});const hold=plan.holdMs-(performance.now()-started);if(hold>0)await page.waitForTimeout(Math.min(hold,time(1000)));}finally{await release();}
   await page.waitForFunction(({frame,id})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.renderedFrames>frame&&d.input.every(v=>Math.abs(v)<.001)&&Math.hypot(...d.velocity)<.08;},{frame:d.renderedFrames,id:sessionId},{timeout:time(20000)});
   const combined=await read(prior);current=combined.observation;validateKitchenSample(current,sessionId,documentAt);const events=combined.input.receipts;assert(events.some(e=>e.type==='pointerdown'&&e.trusted&&e.label==='360 degree movement joystick')&&events.some(e=>e.type==='pointerup'&&e.trusted&&e.label==='360 degree movement joystick'),'Physical joystick receipts are missing');
   const travel=current.draw.distance-d.distance;assert(travel>=0);gain=observePulse({...plan,strength:Math.hypot(...input)},travel);Object.assign(pulse,{after:current,travel,receipts:events,elapsedMs:performance.now()-started,status:'PASS'});result.inputs.push({kind:'joystick',sessionId,receipts:events});record();
  }
  current=await sample();assert(Math.hypot(current.draw.position[0]-target[0],current.draw.position[1]-target[1])<.035,'Physical movement missed the measured narrow-door alignment');assert(Math.hypot(...current.draw.velocity)<.08);assert.equal(current.draw.room,room);Object.assign(waypoint,{after:current,status:'PASS'});record();return current;
 };
 const rest=async label=>{const entry={label,status:'FAIL',observations:[]},next=createKitchenStationaryObserver(sessionId,documentAt),until=performance.now()+remaining(10000);result.rests.push(entry);record();try{while(performance.now()<until){const s=await sample(),proof=next(s);assert(performance.now()<until,'Kitchen did not reach a stationary pose within ten seconds');if(s.draw.renderedFrames!==entry.observations.at(-1)?.draw.renderedFrames){entry.observations.push(s);if(entry.observations.length>24)entry.observations.shift();}if(proof){entry.proof=proof;entry.status='PASS';return proof.last;}await page.waitForTimeout(Math.min(25,Math.max(1,until-performance.now())));}throw Error('Kitchen did not reach a stationary pose within ten seconds');}finally{record();}};
 const waitSave=async(stage,draw)=>{const until=performance.now()+remaining(10000);let saved;while(performance.now()<until){saved=await saveRead();const local=saved.profile.world.settlements?.reedbank;if(local?.stage===stage&&samePosition(local.position,draw.position)){validateKitchenSave(saved,baseline,stage,draw);return saved;}await page.waitForTimeout(25);}validateKitchenSave(saved,baseline,stage,draw);return saved;};
 const interact=async(label,stage)=>{const before=await rest(label),entry={label,before,status:'FAIL'};result.interactions.push(entry);record();await clickObserved(label);if(stage===5&&before.draw.stage===5)await page.getByRole('status').filter({hasText:'Your kitchen carry is already recorded.'}).waitFor({timeout:remaining(10000)});await page.waitForFunction(({id,frame,stage})=>{const d=window.madgerSettlementDiagnostics;return d?.sessionId===id&&d.renderedFrames>frame&&d.stage===stage;},{id:sessionId,frame:before.draw.renderedFrames,stage},{timeout:remaining(10000)});const after=await sample();assert.deepEqual(after.draw.position,before.draw.position,'A contextual action moved the stationary actor');const saved=await waitSave(stage,after.draw);assert.equal(await page.getByLabel('Reedbank carry objective',{exact:true}).getAttribute('data-stage'),String(stage));await verifyWalkingGuidance(stage);Object.assign(entry,{after,saved,status:'PASS'});record();return after;};
 const followLeg=async(id,onWaypoint)=>{const leg=KITCHEN_ROUTE.find(value=>value.id===id);assert(leg);for(const [index,[x,n,room]]of leg.points.entries()){await walk([x,n],room);if(onWaypoint)await onWaypoint(index);}if(leg.label)await interact(leg.label,leg.stage);};
 try{
  baseline=validateEarnedKitchenAccess(report,await saveRead());result.baseline=baseline;assert(Number.isSafeInteger(baseline.profile.coins)&&baseline.profile.coins>=0&&baseline.profile.coins<999990);assertHealthy();
  for(const text of ['Departures from Reedbank','3/7 PLACES VISITED','2/7 WAYS TRAVELLED','5 GAME DAYS','The full register covers 15 places and 16 connections. Only playable journeys count toward exploration.'])await page.getByText(text,{exact:true}).waitFor({timeout:remaining(10000)});
  await install();await clickObserved('Close world map');const initial=await enter();assert.deepEqual(initial.draw.position,[-120,-8,2.4]);assert.equal(initial.draw.stage,0);result.initial=initial;await capture('25-kitchen-staged-raised-entry');
  await followLeg('offer');await followLeg('collect');await capture('26-kitchen-basket-collected');
  const stopped=await rest('Stage 2 direct cold reload'),saved=await waitSave(2,stopped.draw);result.reload={status:'FAIL',before:stopped,saved};record();await remove();
  await page.reload({waitUntil:'domcontentloaded',timeout:remaining(90000)});await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:remaining(90000)});
  const restoredSave=await saveRead();result.reload.restoredSave=restoredSave;record();validateKitchenSave(restoredSave,baseline,2);assert.deepEqual(restoredSave.profile,saved.profile,'The full profile changed during direct stage-2 reload');assert.equal(restoredSave.sha256,saved.sha256,'The durable profile bytes changed during direct reload');
  await install();const restored=await enter();result.reload.after=restored;record();validateKitchenColdRestore({observation:stopped,saved},{observation:restored,saved:restoredSave},baseline);assert.equal(restored.draw.room,'Common room');assert.equal(restored.draw.carrying,'empty');result.reload.status='PASS';result.reentries.push({kind:'cold-page-reload',before:stopped,after:restored,saved});await capture('27-kitchen-cold-carried-basket');result.checks.push('A direct page reload after real stage-2 pickup restores a new document/scene, the exact stopped raised-floor pose, carried basket and complete unchanged profile');record();
  await followLeg('wash',async index=>{if(index===1)await capture('28-kitchen-carried-through-common-door');});await capture('29-kitchen-wash-prepared-basket');
  await followLeg('return');await capture('30-kitchen-returned-basket');
  await followLeg('report');await interact('Interact with Long serving table',5);await capture('31-kitchen-one-earned-reward');result.completed=await saveRead();validateKitchenSave(result.completed,baseline,5);equalSet(result.completed.profile.world.settlements.reedbank.visitedRooms,ROOMS,'All three physical rooms must be recorded');result.checks.push('Trusted continuous joystick movement carries the basket through both exact narrow doors, visits all three available rooms, returns the same prop and earns exactly ten coins once');record();
  await followLeg('departures');const beforeAtlas=await rest('Registered Reedbank departures');
  // Build 60 actually timed out transferring the old scene archive after
  // the atlas screenshot. Rotate before the departure input and chain the
  // resulting trusted click cursor into close and then settlement entry.
  const departureCursor=await beginKitchenAtlasDeparture({beforeAtlas,
   rotate:id=>observe(()=>observer.evaluate((o,id)=>o.rotateScene(id),id),'rotate-before-atlas-departure'),
   archive:stats=>{result.performanceSessions.push(stats);record();},clickObserved});
  for(const text of ['Departures from Reedbank','3/7 PLACES VISITED','2/7 WAYS TRAVELLED','5 GAME DAYS','The full register covers 15 places and 16 connections. Only playable journeys count toward exploration.'])await page.getByText(text,{exact:true}).waitFor({timeout:remaining(10000)});const atlas=await saveRead();validateKitchenSave(atlas,baseline,5,beforeAtlas.draw);await shot('32-kitchen-reedbank-atlas');
  const closed=await clickObserved('Close world map',10000,departureCursor,true);const reentered=await enter(closed);validateKitchenReentry(beforeAtlas,reentered,atlas);result.reentries.push({kind:'atlas-reentry',before:beforeAtlas,after:reentered,saved:atlas});await capture('33-kitchen-exact-atlas-reentry');
  await clickObserved('LEAVE KITCHEN');await page.getByRole('button',{name:'Enter Reedbank Kitchen',exact:true}).waitFor({timeout:remaining(90000)});await remove();result.final=await saveRead();validateKitchenSave(result.final,baseline,5);assert.deepEqual(result.final.profile,atlas.profile,'Leaving/reentering changed the complete saved profile');
  assert.equal(result.performanceSessions.length,3);for(const s of result.performanceSessions){assert(s.observedSamples>=2&&s.observedSpanMs>0&&s.first&&s.last&&s.rawSamples.length<=600,'Missing bounded actual Kitchen draw evidence');assert(s.metrics.drawCalls.min>0&&s.metrics.triangles.min>0);}
  result.checks.push('Atlas reentry restores the exact completed position in a fresh scene; original hub/Latchford saves, travel totals, result banking and all other profile fields remain unchanged');assertHealthy();remaining(1);result.status='PASS';result.durationSeconds=(performance.now()-began)/1000;result.completedAt=new Date().toISOString();record();return result;
 }catch(error){result.failure=String(error.stack||error);result.lastObservation=last;result.durationSeconds=(performance.now()-began)/1000;record();throw error;}
 finally{if(held){try{held=false;await observeWithDeadline(()=>page.mouse.up());}catch(error){result.inputCleanupError=String(error);record();}}if(observer){try{const old=observer;observer=null;await disposeKitchenObserver(old,s=>{result.performanceSessions.push(s);record();});}catch(error){result.cleanupError=String(error);if(result.status==='PASS'){result.status='FAIL';record();throw error;}record();}}}
}
module.exports={SCOPE_MS,KITCHEN_ROUTE,kitchenRoom,validateKitchenSample,journeyProof,validateEarnedKitchenAccess,conservedProfile,validateKitchenSave,validateKitchenReentry,validateKitchenColdRestore,validateKitchenEntry,createKitchenStationaryObserver,readKitchenSavedProof,readKitchenPage,installKitchenObserver,disposeKitchenObserver,clickKitchenButton,beginKitchenAtlasDeparture,kitchenJoystickCoordinates,verifyReedbankKitchen};
