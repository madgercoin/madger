'use strict';
/** Optional continuation of the completed real WAY-01/Latchford acceptance.
 * Policy reads only the visible HUD/warnings. Detached current/earned snapshots
 * establish identity and recovery; no course, seed, storage write or game call.
 */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {KEYS,parseHud,parseRoadCue,validateObservation,createRoadPlanner,confirmedInputDeliverySeconds,installJourneyObserver,observeWithDeadline}=require('./visible-road-input.cjs');
const {createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
const {observeOwnedHandle}=require('./observer-deadline.cjs');
const BOARD=Object.freeze({id:'way02-raised-causeway',revision:1});
const WAY04_BOARD=Object.freeze({id:'way04-canal-service-road',revision:1});
const WAY02=Object.freeze({id:'WAY-02',key:'way02',board:BOARD,destination:'reedbank',name:'Reedbank',brand:'MADGER / WAY-02 HIGH ROUTE',biome:'river',material:'causeway-stone'});
const WAY04=Object.freeze({id:'WAY-04',key:'way04',board:WAY04_BOARD,destination:'millmere',name:'Millmere',brand:'MADGER / WAY-04 CANAL ROAD',biome:'service-road',material:'canal-earth-gravel'});
function way02DepartureReady(spec){
 const draw=window.madgerRenderedExpedition;
 // The actual first running draw can precede the visible GO text disappearing.
 // Wait for both within the original startup and total journey bounds;
 // subsequent full observation/input validation remains unchanged.
 return Boolean(draw?.transitBoard?.id===(spec?.board.id??'way02-raised-causeway')&&draw.transitBoard.revision===1&&draw.mode==='running'&&
  !/(?:^|\n)(?:GO! )?FOLLOW THE GOLD\s*$/m.test(document.body.innerText));
}
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const median=values=>values.length?[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]:.1;
const exactSet=(actual,expected,label)=>{assert(Array.isArray(actual),label);assert.deepEqual([...actual].sort(),[...expected].sort(),label);};
const board=(value,spec=WAY02)=>assert.deepEqual(value,spec.board,'Unsupported or mismatched rendered/saved transit board');
function validateProgress(p){
 assert(p&&['distance','x','y','time'].every(key=>finite(p[key])),'Missing exact current transit position/time');
 exactSet(Object.keys(p),['distance','x','y','time','coins','gems','hp','lives','shields','keys','usedCount','used','heroShards'],'Unexpected transit evidence fields');
 assert(p.distance>=0&&p.distance<=1080&&Math.abs(p.x)<=2.19&&p.y>=0&&p.time>=0,'Invalid exact transit position/time');
 for(const key of ['coins','gems','hp','lives','shields','keys','usedCount'])assert(Number.isSafeInteger(p[key])&&p[key]>=0,'Invalid earned transit value: '+key);
 assert(p.hp<=3&&Array.isArray(p.used)&&p.usedCount===p.used.length&&p.used.length<=256,'Used-item observation is incomplete or invalid');
 assert(p.used.every(value=>Number.isSafeInteger(value)&&value>=0)&&new Set(p.used).size===p.used.length,'Used-item identities are invalid or duplicated');
 for(const id of ['snow','gorilla','bot'])assert(Number.isSafeInteger(p.heroShards?.[id])&&p.heroShards[id]>=0,'Invalid earned ally fragment observation');
 return p;
}
function validateOriginWorld(world){
 assert.equal(world?.at,'latchford','WAY-02 must depart the actually earned Latchford origin');assert.equal(world.gameDays,2);
 exactSet(world.visited,['burrow','latchford'],'Unexpected pre-WAY-02 visited places');exactSet(world.completed,['WAY-01'],'Unexpected pre-WAY-02 completed roads');
}
function validateBaseline(saved,priorRunId){
 validateOriginWorld(saved.world);assert.equal(saved.checkpoint,null);assert.equal(saved.journey,null);
 assert(saved.priorResult?.id===priorRunId&&saved.priorResult.won&&saved.priorResult.distance===1080,'The original actual WAY-01 win is missing');assert.equal(saved.priorCopies,1);
 assert.equal(saved.local?.stage,4,'The original Latchford quest scope has not completed');
 exactSet(saved.local.visitedRooms,['Passage','Shelter west','Shelter east','Dry store','Guide/wash'],'The original five-room visit scope is incomplete');
 for(const key of ['coins','gems','runs'])assert(Number.isSafeInteger(saved[key])&&saved[key]>=0,'Invalid baseline '+key);
 assert(Array.isArray(saved.completedIds)&&saved.completedIds.includes(priorRunId),'Missing already-banked original journey');return saved;
}
function validateBinding(binding,runId,spec=WAY02){
 assert.equal(binding?.checkpoint?.id,runId,'Saved checkpoint belongs to another run');board(binding.checkpoint.transitBoard,spec);
 assert.equal(binding.checkpoint.board,'overgrown');assert.equal(binding.checkpoint.courseRevision,2);assert.equal(binding.checkpoint.route,'main');
 assert.deepEqual(binding.journey,{runId,routeId:spec.id,from:'latchford',to:spec.destination,transitBoard:spec.board});validateOriginWorld(binding.world);
}
function validateWay02Observation(observation,runId,{phase='running',saved=true,hostNow=observation.receivedAt,spec=WAY02}={}){
 validateObservation(observation,runId,hostNow);
 const d=observation.draw,g=observation.renderInfo;
 assert(d?.runId===runId&&d.mode===phase&&observation.mode===phase,'Actual post-draw run/phase does not match the visible journey');board(d.transitBoard,spec);
 assert(Number.isSafeInteger(d.renderedFrames)&&d.renderedFrames>0&&Number.isSafeInteger(d.contextGeneration)&&d.contextGeneration>0,'Missing actual draw identity');
 assert(finite(d.frameAt)&&d.frameAt>=0&&observation.at>=d.frameAt&&observation.at-d.frameAt+observation.roundTripMs+hostNow-observation.receivedAt<=2000,'Actual completed draw is stale');
 assert(finite(observation.documentAt)&&observation.documentAt>0,'Missing actual browser document identity');
 assert.equal(d.route,'main');assert.equal(observation.hud?.route,'main');
 assert([-1,0,1].includes(d.lane)&&['running','jumping','burrowing'].includes(d.action)&&Number.isSafeInteger(d.score)&&d.score>=0,'Invalid actual rendered HUD state');
 const p=validateProgress(d.transitProgress);assert.equal(d.distance_m,Math.floor(p.distance),'Draw distance disagrees with its exact snapshot');
 board(g?.transitBoard,spec);assert.equal(g.biome,spec.biome);assert.equal(g.route,'main');assert.equal(g.terrainMaterial,spec.material);assert.equal(g.madgerRig,'authored-3d');
 if(spec===WAY04){
  const road=g.canalRoad;
  assert(g.causeway==null&&Number.isSafeInteger(road?.surfaceRects)&&road.surfaceRects>0&&road.roadTriangles===road.surfaceRects*2&&[1,2].includes(road.roadDrawGroups),'The actual canal road draw is missing or invalid');
  // The channel is part of the reviewed PBR environment, not merely a road
  // label. Bind the producer receipt and independently check its bounded
  // service-section coverage at the actual rendered pose (not rounded HUD).
  assert(g.runId===runId&&finite(g.submittedAt)&&g.submittedAt===observation.drawAt&&g.submittedAt<=d.frameAt,'Canal road diagnostics are not bound to the observed draw');
  const anchor=Math.floor(p.distance/6)*6,lo=Math.max(180,anchor-18),hi=Math.min(590,anchor+102);
  const expectedChannelTriangles=4*Math.ceil(Math.max(0,hi-lo)/6);
  assert.equal(road.channelTriangles,expectedChannelTriangles,'Actual canal channel geometry does not match the rendered service-road window');
 }else assert(g.causeway?.pavementTriangles>0&&g.causeway.riverTriangles>0,'The actual river/pavement draw is missing');
 if(saved)validateBinding(observation.binding,runId,spec);return observation;
}
function validatePausedSave(observation,saved,baseline,spec=WAY02){
 validateWay02Observation(observation,observation.runId,{phase:'paused',spec});validateBinding(saved,observation.runId,spec);
 assert.equal(saved.checkpoint.mode,'paused','The actual recovery record is not paused');
 assert(/^[a-f0-9]{64}$/.test(saved.checkpointSha256),'Missing complete saved-checkpoint digest');
 assert.deepEqual(saved.checkpoint.progress,observation.draw.transitProgress,'The pause draw and durable earned/position record differ');
 assert(saved.checkpoint.progress.usedCount>0,'Midcourse recovery must contain actually used items');
 assert.deepEqual(saved.local,baseline.local,'Travel changed the completed Latchford room/quest');
 assert.deepEqual(saved.priorResult,baseline.priorResult);assert.equal(saved.priorCopies,1);
 for(const key of ['coins','gems','runs','heroShards','heroUnlocks','completedIds'])assert.deepEqual(saved[key],baseline[key],'Unfinished travel banked '+key);
 return saved;
}
function validateColdRestore(before,after,baseline,spec=WAY02){
 validatePausedSave(before.observation,before.saved,baseline,spec);validatePausedSave(after.observation,after.saved,baseline,spec);
 assert(after.observation.documentAt>before.observation.documentAt,'A cold reload must create a new browser document');
 assert.equal(after.observation.runId,before.observation.runId,'Reload replaced the journey');
 assert.equal(after.saved.checkpointSha256,before.saved.checkpointSha256,'The full saved checkpoint changed across direct reload');
 assert.deepEqual(after.saved.checkpoint,before.saved.checkpoint,'Checkpoint descriptor or exact state changed across reload');
 assert.deepEqual(after.observation.draw.transitProgress,before.observation.draw.transitProgress,'Actual rendered position/earned items changed across reload');
 for(const key of ['lane','action','score','route','distance_m'])assert.equal(after.observation.draw[key],before.observation.draw[key],'Rendered '+key+' changed across cold restore');
}
function validateWay02Arrival(saved,runId,baseline,earned,spec=WAY02){
 validateProgress(earned);assert.equal(earned.distance,1080,'Actual rendered victory did not reach the end');
 assert(runId!==baseline.priorResult.id&&saved.result?.id===runId&&saved.result.won&&saved.result.distance===1080,'Missing actual same-run WAY-02 victory');
 assert.equal(saved.resultCopies,1);assert.equal(saved.checkpoint,null);assert.equal(saved.journey,null);assert.equal(saved.world?.at,spec.destination);assert.equal(saved.world.gameDays,5);
 exactSet(saved.world.visited,['burrow','latchford',spec.destination],'Wrong visited locations after '+spec.id);exactSet(saved.world.completed,['WAY-01',spec.id],'Wrong completed roads after '+spec.id);
 assert.deepEqual(saved.priorResult,baseline.priorResult);assert.equal(saved.priorCopies,1);assert.deepEqual(saved.local,baseline.local);
 // The history row and the banked totals are independent persisted evidence.
 assert.equal(saved.result.coins,earned.coins,'Saved result coin count differs from the winning draw');
 assert.equal(saved.result.gems,earned.gems,'Saved result gem count differs from the winning draw');
 assert.equal(saved.coins,baseline.coins+earned.coins);assert.equal(saved.gems,baseline.gems+earned.gems);assert.equal(saved.runs,baseline.runs+1);
 exactSet(saved.completedIds,[...baseline.completedIds,runId],'The result was not banked exactly once');
 // Both versioned outward courses use revision 2 (eight fragments), while
 // already earned legacy unlocks must survive even below that threshold.
 for(const id of ['snow','gorilla','bot']){
  assert.equal(saved.heroShards[id],baseline.heroShards[id]+earned.heroShards[id]);
  assert.equal(saved.heroUnlocks[id],baseline.heroUnlocks[id]===true||saved.heroShards[id]>=8,'Saved companion unlock differs from earned fragments: '+id);
 }
 return saved;
}
function validatePerformanceSessions(sessions,runId,beforeDocument,afterDocument){
 assert.equal(sessions.length,2,'Expected separate observed travel sessions before and after cold reload');
 for(const [index,s]of sessions.entries()){
  assert.equal(s.runId,runId);assert.equal(s.documentAt,index===0?beforeDocument:afterDocument);
  assert(s.observedSamples>=2&&s.observedSpanMs>0&&s.first&&s.last&&s.last.frameAt>s.first.frameAt,'Travel timing has no distinct observed draw interval');
  assert(s.metrics?.drawCalls?.min>0&&s.metrics?.triangles?.min>0&&s.rawSamples.length<=600,'Travel timing lacks bounded actual geometry samples');
 }
 assert(afterDocument>beforeDocument,'Performance sessions do not span an actual reload');
}
/** In-page read only. No hidden course/seed is returned to the input policy. */
function readWay02Page(observer,spec){
 const read=()=>{
  const value=observer.read(true),g=window.madgerForestDiagnostics;
  return {...value,documentAt:window.performance.timeOrigin,draw:window.madgerRenderedExpedition??null,
   renderInfo:g?{transitBoard:g.transitBoard,route:g.route,biome:g.biome,terrainMaterial:g.terrainMaterial,madgerRig:g.madgerRig,causeway:g.causeway,...(spec?.id==='WAY-04'?{canalRoad:g.canalRoad,runId:g.runId,submittedAt:g.submittedAt}: {})}:null};
 };
 // Sample Resume on the next real animation callback, rather than repeatedly
 // reading just after a deferred HUD commit. No draw or state change is made
 // here; the host's existing deadline and subsequent producer-time gates stay.
 if(spec?.afterFrame!==true)return read();
 return new Promise((resolve,reject)=>window.requestAnimationFrame(()=>{
  try{resolve(read());}catch(error){reject(error);}
 }));
}
/** Opaque full-checkpoint digest is proof only; its seed/course are never exposed. */
async function readWay02SavedProof({priorRunId,runId}){
 const p=JSON.parse(localStorage.getItem('madger-expedition-3d-v1')||'null'),c=p?.checkpoint,w=p?.world,history=p?.history||[];
 const result=history.find(r=>r.id===runId),prior=history.find(r=>r.id===priorRunId);
 const digest=c?await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(c))):null;
 const progress=c?{distance:c.distance,x:c.x,y:c.y,time:c.time,coins:c.coins,gems:c.gems,hp:c.hp,lives:c.lives,shields:c.shields,keys:c.keys,
  usedCount:c.used.length,used:c.used.slice(0,256),heroShards:{snow:c.heroShards?.snow??0,gorilla:c.heroShards?.gorilla??0,bot:c.heroShards?.bot??0}}:null;
 return {checkpoint:c?{id:c.id,board:c.board,courseRevision:c.courseRevision,transitBoard:c.transitBoard,route:c.route,mode:c.mode,progress}:null,
  checkpointSha256:digest?Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''):null,
  journey:w?.journey??null,world:w?{at:w.at,visited:w.visited,completed:w.completed,gameDays:w.gameDays}:null,local:w?.settlements?.latchford??null,
  coins:p?.coins,gems:p?.gems,runs:p?.runs,heroShards:p?.heroShards,heroUnlocks:p?.heroUnlocks,completedIds:p?.completedIds,
  priorResult:prior??null,priorCopies:history.filter(r=>r.id===priorRunId).length,result:result??null,resultCopies:history.filter(r=>r.id===runId).length};
}
/** Bounded, independent post-draw observation; no clocks or renderer are replaced. */
function installWay02PerformanceObserver(input){
 const expectedRunId=typeof input==='string'?input:input.runId;
 const expectedBoard=typeof input==='string'?'way02-raised-causeway':input.board;
 const expectedBiome=typeof input==='string'?'river':input.biome;
 const limit=600,ring=new Array(limit),excluded={identity:0,inactive:0,invalid:0},metrics=Object.fromEntries(['drawCalls','triangles','resolutionScale','scanCpuMs','webglSubmitMs'].map(k=>[k,{min:Infinity,max:-Infinity,sum:0}]));
 let count=0,seen=null,first=null,last=null,raf=null,stopped=false,intervals=0,intervalSum=0,intervalMin=Infinity,intervalMax=0,unobserved=0;
 const tick=()=>{
  if(stopped)return;raf=requestAnimationFrame(tick);const d=window.madgerRenderedExpedition,g=window.madgerForestDiagnostics;
  if(!d||d===seen)return;seen=d;
  if(d.runId!==expectedRunId||d.transitBoard?.id!==expectedBoard||d.transitBoard.revision!==1||d.mode!=='running'){excluded.identity++;return;}
  if(document.hidden||!document.hasFocus()){excluded.inactive++;return;}
  const now=window.performance.now();
  if(!Number.isFinite(d.frameAt)||d.frameAt>now||now-d.frameAt>2000||!Number.isSafeInteger(d.renderedFrames)||d.renderedFrames<1||
   !g||g.runId!==expectedRunId||g.biome!==expectedBiome||g.transitBoard?.id!==expectedBoard||g.transitBoard.revision!==1||
   // Pair producer-timed GPU submissions with the completed draw. A retained
   // diagnostics object from another run or an earlier submission is not proof.
   !Number.isFinite(g.submittedAt)||g.submittedAt<0||g.submittedAt>d.frameAt||now-g.submittedAt>2000||
   (last&&(g.submittedAt<=last.submittedAt||g.submittedAt<last.frameAt))||
   !Object.keys(metrics).every(k=>Number.isFinite(g[k])&&(k==='scanCpuMs'||k==='webglSubmitMs'?g[k]>=0:g[k]>0))||
   (last&&(d.contextGeneration!==last.contextGeneration||d.renderedFrames<=last.renderedFrames||d.frameAt<=last.frameAt))){excluded.invalid++;return;}
  const sample={frameAt:d.frameAt,submittedAt:g.submittedAt,renderedFrames:d.renderedFrames,contextGeneration:d.contextGeneration,distance_m:d.distance_m,
   ...Object.fromEntries(Object.keys(metrics).map(k=>[k,g[k]]))};
  if(last){const delta=d.frameAt-last.frameAt;intervals++;intervalSum+=delta;intervalMin=Math.min(intervalMin,delta);intervalMax=Math.max(intervalMax,delta);unobserved+=d.renderedFrames-last.renderedFrames-1;}
  first??=sample;last=sample;ring[count%limit]=sample;count++;for(const[k,m]of Object.entries(metrics)){m.min=Math.min(m.min,g[k]);m.max=Math.max(m.max,g[k]);m.sum+=g[k];}
 };tick();
 return {read:()=>({runId:expectedRunId,documentAt:window.performance.timeOrigin,scope:'Foreground completed-draw snapshots observed by requestAnimationFrame. Intervals span observed submissions, not presented GPU frames; excluded gaps and unobserved frame numbers are not dropped-frame or benchmark evidence.',
  observedSamples:count,observedSpanMs:count?last.frameAt-first.frameAt:0,spanMeaning:'First-to-last accepted snapshot span, not active rendering time or an FPS denominator.',first,last,
  observedDrawIntervals:intervals?{count:intervals,min:intervalMin,max:intervalMax,mean:intervalSum/intervals}:null,unobservedSnapshotFrameNumbers:unobserved,
  metrics:Object.fromEntries(Object.entries(metrics).map(([k,m])=>[k,count?{min:m.min,max:m.max,mean:m.sum/count}:null])),excludedObservations:{...excluded},
  rawSampleLimit:limit,rawSamplesDiscarded:Math.max(0,count-limit),rawSamples:Array.from({length:Math.min(count,limit)},(_,i)=>ring[(Math.max(0,count-limit)+i)%limit])}),
  dispose(){if(stopped)return;stopped=true;cancelAnimationFrame(raf);}};
}
const brief=o=>({at:o.at,hudAt:o.hudAt,hudVersion:o.hudVersion,drawAt:o.drawAt,drawFrames:o.drawFrames,renderer:o.renderer,
 receivedAt:o.receivedAt,roundTripMs:o.roundTripMs,documentAt:o.documentAt,runId:o.runId,mode:o.mode,hud:o.hud,hint:o.hint,
 draw:o.draw?{runId:o.draw.runId,mode:o.draw.mode,transitBoard:o.draw.transitBoard,frameAt:o.draw.frameAt,renderedFrames:o.draw.renderedFrames,contextGeneration:o.draw.contextGeneration,distance_m:o.draw.distance_m,action:o.draw.action,lane:o.draw.lane,score:o.draw.score}:null,
 focused:o.focused,hidden:o.hidden,graphics:o.graphics,renderInfo:o.renderInfo});
/** Read-only capture-phase receipt, before the app handles the real click.
 * Paused geometry intentionally draws once: do not manufacture a replacement
 * paused frame or reset the visible-HUD observer's timestamp to resume it. */
function installWay02ResumeReceipt(){
 let count=0,disposed=false;const clicks=[];
 const onClick=event=>{
  const target=event.target?.closest?.('[role="button"],button');
  if(target?.getAttribute('aria-label')!=='Resume expedition')return;
  count=Math.min(count+1,3);if(clicks.length===2)return;
  const d=window.madgerRenderedExpedition;
  clicks.push({label:'Resume expedition',trusted:event.isTrusted===true,at:window.performance.now(),documentAt:window.performance.timeOrigin,
   runId:d?.runId??null,mode:d?.mode??null,contextGeneration:d?.contextGeneration??null,renderedFrames:d?.renderedFrames??null});
 };
 window.addEventListener('click',onClick,true);
 return {read:()=>({count,clicks:clicks.map(value=>({...value}))}),dispose(){if(disposed)return;disposed=true;window.removeEventListener('click',onClick,true);}};
}
function validateWay02ResumeReceipt(receipt,paused){
 assert(receipt?.count===1&&receipt.clicks?.length===1,'Resume requires exactly one observed click');const c=receipt.clicks[0];
 assert(c.label==='Resume expedition'&&c.trusted===true,'Resume requires the trusted visible Resume expedition control');
 assert(finite(c.at)&&c.at>=paused.at,'Resume click precedes the validated paused observation');
 assert.equal(c.documentAt,paused.documentAt,'Resume click changed browser document');assert.equal(c.runId,paused.runId,'Resume click changed run');
 assert.equal(c.mode,'paused','Resume click was not delivered to the paused run');assert.equal(c.contextGeneration,paused.draw.contextGeneration,'Resume click changed renderer context');
 assert(Number.isSafeInteger(c.renderedFrames)&&c.renderedFrames>=paused.draw.renderedFrames,'Resume click lost the actual paused draw');return c;
}
async function resumeWay02Journey({page,sample,paused,entry,record,clock=performance,spec=WAY02}){
 assert(paused.mode==='paused'&&paused.draw?.mode==='paused','Resume requires the already validated paused run');
 assert(Number.isSafeInteger(paused.hudVersion)&&paused.hudVersion>0,'Resume lacks its original visible-HUD version');
 assert(entry.label==='Resume expedition'&&entry.attempt===1,'Resume permits one control input');
 entry.proof='One trusted Resume click, then a changed visible HUD and subsequent same-document/run/context completed draw within the original two-second response scope';
 entry.before=brief(paused);entry.observations=[];let handle=null,deadline=null,click=null,accepted=null,failed=false,failure;
 const inTime=()=>{const remaining=deadline-clock.now();assert(finite(remaining)&&remaining>0,'WAY-02 resume did not produce fresh HUD and draw within 2000 ms');return remaining;};
 const bounded=async operation=>{const value=await observeWithDeadline(operation,Math.min(2000,inTime()));inTime();return value;};
 const sinceClick=(o,now)=>{
  assert(finite(o.at)&&finite(o.roundTripMs)&&o.roundTripMs>=0&&finite(o.receivedAt)&&now>=o.receivedAt,'Invalid resumed observation clocks');
  const elapsed=o.at-click.at+o.roundTripMs+now-o.receivedAt;
  assert(o.at>=click.at&&elapsed<=2000,'Resume response is stale relative to its actual trusted click');return elapsed;
 };
 try{
  handle=await observeOwnedHandle(observeWithDeadline,()=>page.evaluateHandle(installWay02ResumeReceipt),(stage,error)=>{
   (entry.cleanupErrors??=[]).push(stage+': '+String(error));entry.cleanupError??=String(error);record();
  });
  entry.inputStartedAt=clock.now();await page.getByRole('button',{name:'Resume expedition',exact:true}).last().click({timeout:10000});
  entry.inputReturnedAt=clock.now();entry.inputDurationMs=entry.inputReturnedAt-entry.inputStartedAt;deadline=entry.inputReturnedAt+2000;
  entry.receipt=await bounded(()=>handle.evaluate(o=>o.read()));click=validateWay02ResumeReceipt(entry.receipt,paused);record();
  while(clock.now()<deadline){
   const current=await bounded(()=>sample({afterFrame:true})),now=clock.now();entry.observations.push(brief(current));
   assert.equal(current.runId,paused.runId,'Resume changed run');assert.equal(current.documentAt,paused.documentAt,'Resume changed browser document');
   assert(current.focused===true&&current.hidden===false,'Resume requires the visible focused document');
   assert(['paused','running'].includes(current.mode)&&['paused','running'].includes(current.draw?.mode),'Resume lost or left its paused/running journey');
   assert.equal(current.draw.runId,paused.runId,'Resume draw changed run');assert.equal(current.draw.contextGeneration,paused.draw.contextGeneration,'Resume draw changed renderer context');
   board(current.draw.transitBoard,spec);validateBinding(current.binding,paused.runId,spec);sinceClick(current,now);
   assert(Number.isSafeInteger(current.hudVersion)&&current.hudVersion>=paused.hudVersion&&finite(current.hudAt),'Resume lost its original visible-HUD observation');
   assert(current.hudAt>=0&&current.hudAt<=current.at&&finite(current.draw.frameAt)&&current.draw.frameAt<=current.at,'Resume contains a future HUD or draw');
   // A first running draw can retain the old paused integer-metre label. It is
   // pending evidence only: no hazard input or success may use it. A genuine
   // post-click HUD mutation and a later draw must pass the unchanged validator.
   if(current.mode==='running'&&current.draw.mode==='running'&&current.hudVersion>paused.hudVersion&&current.hudAt>click.at&&
      current.draw.renderedFrames>click.renderedFrames&&current.draw.frameAt>=current.hudAt){
    validateWay02Observation(current,paused.runId,{hostNow:now,spec});
    entry.finalReceipt=await bounded(()=>handle.evaluate(o=>o.read()));validateWay02ResumeReceipt(entry.finalReceipt,paused);
    assert.deepEqual(entry.finalReceipt,entry.receipt,'Resume receipt changed during its response');accepted=current;break;
   }
   await bounded(()=>page.waitForTimeout(Math.min(20,inTime())));
  }
  assert(accepted,'WAY-02 resume did not produce fresh HUD and draw within 2000 ms');
 }catch(error){failed=true;failure=error;}
 if(handle){const old=handle;handle=null;
  const cleanupDeadline=accepted&&!failed?deadline:clock.now()+2000;
  // Always attempt handle release even if listener removal rejects or hangs.
  // A spent cleanup budget permits only a bounded 1 ms release attempt; that
  // cannot extend acceptance, which is checked again against the same deadline.
  for(const operation of [()=>old.evaluate(o=>o.dispose()),()=>old.dispose()]){
   try{await observeWithDeadline(operation,Math.max(1,Math.min(2000,cleanupDeadline-clock.now())));
    assert(clock.now()<=cleanupDeadline,'Resume observer cleanup exceeded its existing response deadline');}
   catch(error){(entry.cleanupErrors??=[]).push(String(error));entry.cleanupError??=String(error);if(!failed){failed=true;failure=error;}}
  }
 }
 if(!failed){try{inTime();entry.responseElapsedUpperMs=sinceClick(accepted,clock.now());validateWay02Observation(accepted,paused.runId,{hostNow:clock.now(),spec});}
  catch(error){failed=true;failure=error;}}
 if(failed){entry.status='FAIL';entry.failure=String(failure?.stack||failure);record();throw failure;}
 entry.status='PASS';entry.after=brief(accepted);entry.completedAt=clock.now();record();return accepted;
}
// Keep each observer's existing two-second budget and attempt every release.
// A cleanup failure is still an acceptance failure, never a retry or a pass.
async function removeWay02Observers({metrics,observer,telemetry,spec,result,record,clock=performance}){
 let failed=false,failure;
 const errors=result.cleanupErrors??[];
 const fault=(label,error)=>{errors.push({label,error:String(error)});result.cleanupErrors=errors;if(!failed){failed=true;failure=error;}};
 for(const [kind,handle] of [['performance-observer',metrics],['journey-observer',observer]]){
  if(!handle)continue;
  const deadline=clock.now()+2000;
  const stage=async(name,operation)=>{
   const label=spec.key+'.'+kind+'.'+name;
   try{
    const value=await telemetry.observe(label,operation,Math.max(1,Math.min(2000,deadline-clock.now())));
    assert(clock.now()<=deadline,'Observer cleanup exceeded its existing deadline');
    return value;
   }catch(error){fault(label,error);}
  };
  if(kind==='performance-observer'){
   // A failed in-page snapshot must not leave its RAF running after the
   // JSHandle is released. Keep one RPC and the same cleanup deadline.
   const stats=await stage('read-dispose',()=>handle.evaluate(o=>{
    let value;
    try{value=o.read();}
    catch(error){try{o.dispose();}catch{/* Preserve the original read failure. */}throw error;}
    o.dispose();return value;
   }));
   if(stats!==undefined)result.performanceSessions.push(stats);
  }else await stage('dispose',()=>handle.evaluate(o=>o.dispose()));
  await stage('release',()=>handle.dispose());
 }
 record();
 if(failed)throw failure;
}
async function waitForLinkedRoadPause({sample,wait,runId,spec=WAY02,clock=performance}){
 const deadline=clock.now()+2000;
 while(clock.now()<deadline){
  const remaining=deadline-clock.now();if(remaining<=0)break;
  const current=await observeWithDeadline(sample,Math.min(2000,remaining));
  assert.equal(current.runId,runId,'Pause changed linked-road run identity');
  assert(!current.error,'Visible save/render recovery error during linked-road pause');
  assert(['running','paused'].includes(current.mode)&&['running','paused'].includes(current.draw?.mode),'Unexpected linked-road pause outcome');
  assert.equal(current.draw.runId,runId,'Pause draw changed linked-road run identity');
  if(clock.now()>=deadline)break;
  // A paused frame alone is not a durable recovery receipt. Both HUD and
  // modal Resume controls are disabled by the exact checkpoint/renderer gate.
  // Wait for a player-visible enabled control before checking the saved digest.
  if(current.mode==='paused'&&current.draw.mode==='paused'&&current.buttons.some(b=>b.label==='Resume expedition'&&b.enabled===true)){
   validateWay02Observation(current,runId,{phase:'paused',hostNow:clock.now(),spec});
   if(clock.now()<deadline)return current;
   break;
  }
  const left=deadline-clock.now();if(left>0)await wait(Math.min(20,left));
 }
 throw Error(spec.id+' did not reach confirmed observed pause within 2000 ms');
}
async function verifyWay02Journey({page,report,record,click,shot,runId:priorRunId,assertHealthy},spec=WAY02){
 assert.equal(report.latchford?.status,'PASS',spec.id+' cannot bypass the original physical Latchford acceptance');
 const result=report[spec.key]={status:'FAIL',scope:'Optional single real-input outward '+spec.id+' after actual WAY-01 and five-room Latchford completion; no physical-device claim',attempts:1,source:report.source,startedAt:new Date().toISOString(),checks:[],inputs:[],observations:[],screenshots:[],performanceSessions:[]};record();
 const telemetry=createObserverTelemetry(page,result,spec.id);
 let observer=null,metrics=null,runId=null,last=null;
 const save=()=>observeWithDeadline(()=>page.evaluate(readWay02SavedProof,{priorRunId,runId}));
 const sample=async({afterFrame=false}={})=>{const began=performance.now(),raw=await telemetry.observe(spec.key+'.journey-observer.'+(afterFrame?'read-on-frame':'read'),()=>observer.evaluate(readWay02Page,afterFrame?{...spec,afterFrame:true}:spec)),receivedAt=performance.now();last={...raw,receivedAt,roundTripMs:receivedAt-began,hud:raw.hudLabel?parseHud(raw.hudLabel,raw.scoreLabel):null};assert(!last.error,'Visible save/render recovery error');assertHealthy();return last;};
 const install=async()=>{observer=await telemetry.observeHandle(spec.key+'.journey-observer.install',()=>installJourneyObserver(page));if(runId)metrics=await telemetry.observeHandle(spec.key+'.performance-observer.install',()=>page.evaluateHandle(installWay02PerformanceObserver,{runId,board:spec.board.id,biome:spec.biome}));};
 const remove=async()=>{
  const ownedMetrics=metrics,ownedObserver=observer;metrics=null;observer=null;
  await removeWay02Observers({metrics:ownedMetrics,observer:ownedObserver,telemetry,spec,result,record});
 };
 const latencies=[];
 const input=async(control,before,warning=null)=>{
  validateWay02Observation(before,runId,{hostNow:performance.now(),spec});assert.equal(before.draw.action,'running');assert(before.buttons.some(b=>b.label===control&&b.enabled),'Visible input is not enabled');
  const entry={control,warning,before:brief(before),proof:'One trusted keydown plus subsequent visible HUD and actual same-run post-draw action'};result.inputs.push(entry);
  const began=performance.now();entry.inputStartedAt=began;await page.keyboard.press(KEYS[control]);entry.inputDurationMs=performance.now()-began;
  const deadline=performance.now()+2000;
  while(performance.now()<deadline){const current=await sample();validateWay02Observation(current,runId,{spec});const receipts=current.inputs.filter(e=>e.sequence>before.inputSequence),latency=confirmedInputDeliverySeconds(before,current,control,receipts,began);
   if(latency!==null&&current.draw.renderedFrames>before.draw.renderedFrames&&receipts.some(e=>e.type==='keydown'&&e.trusted&&e.code===KEYS[control]&&current.draw.frameAt>=e.at)&&
    (control==='LEFT'||control==='RIGHT'?current.draw.lane===current.hud.lane:current.draw.action===(control==='JUMP'?'jumping':'burrowing'))){entry.after=brief(current);entry.receipts=receipts;entry.deliverySeconds=latency;latencies.push(latency);record();return current;}
   await page.waitForTimeout(20);
  }throw Error('One trusted '+spec.id+' input had no fresh same-run visible/rendered response: '+control);
 };
 const confirmedPause=()=>waitForLinkedRoadPause({sample,wait:ms=>page.waitForTimeout(ms),runId,spec});
 const capture=async(name,current)=>{validateWay02Observation(current,runId,{spec});await shot(name);const after=await sample();validateWay02Observation(after,runId,{spec});result.screenshots.push({name,before:brief(current),after:brief(after)});record();return after;};
 try{
  const baseline=validateBaseline(await save(),priorRunId);result.baseline=baseline;
  // Attach on the earned settlement result before opening the atlas. CI252
  // timed out in the initial observer install with the atlas already open.
  // Keep the exact same owner, 2s RPC deadline and all subsequent draw/input
  // gates; this changes preparation order, not acceptance or proof freshness.
  await install();
  await click('Explore the world map');await page.getByText('Departures from Latchford',{exact:true}).waitFor({timeout:10000});
  await page.getByText('2 GAME DAYS',{exact:true}).waitFor({timeout:10000});await shot('16-'+spec.key+'-earned-latchford-departure');
  const journeyBegan=performance.now(),journeyDeadline=journeyBegan+180000;result.departureInput={label:'Travel to '+spec.name,attempt:1,at:journeyBegan};await click('Travel to '+spec.name);
  await page.getByText(spec.brand,{exact:true}).waitFor({timeout:30000});
  await page.waitForFunction(way02DepartureReady,spec,{timeout:30000});
  const first=await sample();runId=first.draw?.runId;assert(typeof runId==='string'&&runId&&runId!==priorRunId&&!baseline.completedIds.includes(runId),'Departure did not start a genuinely fresh run');validateWay02Observation(first,runId,{spec});
  result.runId=runId;result.departure=brief(first);metrics=await telemetry.observeHandle(spec.key+'.performance-observer.install',()=>page.evaluateHandle(installWay02PerformanceObserver,{runId,board:spec.board.id,biome:spec.biome}));
  const viewport=page.viewportSize();assert.deepEqual(viewport,{width:430,height:920});
  for(const label of ['LEFT','JUMP','BURROW','RIGHT','Pause expedition']){const b=await page.getByRole('button',{name:label,exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width+1&&b.y+b.height<=viewport.height+1,'Clipped '+spec.id+' control: '+label);}
  let planner=createRoadPlanner(),lastLogged=-Infinity,riverCaptured=false,bankCaptured=false;
  const captured=await capture('17-'+spec.key+'-live-departure',await sample());
  planner.primeMotion(captured);
  const beforeLeft=await sample();validateWay02Observation(beforeLeft,runId,{spec});
  planner.primeMotion(beforeLeft);
  const afterLeft=await input('LEFT',beforeLeft); // trusted key, changed HUD and same-run draw required
  planner.primeMotion(afterLeft);
  result.checks.push('One real atlas input starts a fresh, saved, actual rendered outward '+spec.id+' with visible narrow-viewport controls');record();
  while(performance.now()<journeyDeadline){
   let current=await sample();assert.equal(current.runId,runId);assert(!['lost','paused'].includes(current.mode)&&!['lost','paused'].includes(current.draw?.mode),spec.id+' lost or safety-paused before its planned checkpoint');
   if(current.mode==='won'&&current.draw?.mode==='won'){validateWay02Observation(current,runId,{phase:'won',saved:false,spec});result.victoryObservedAt=performance.now();assert(result.victoryObservedAt<=journeyDeadline,'Actual victory exceeded the 180-second wall-clock deadline');result.victory=current;break;}
   if(current.mode!==current.draw?.mode){await page.waitForTimeout(20);continue;}
   validateWay02Observation(current,runId,{spec});assert.equal(current.mode,'running','A main-only '+spec.id+' cannot enter a legacy fork or chamber');
   if(current.at-lastLogged>=500){result.observations.push(brief(current));lastLogged=current.at;record();}
   const cue=parseRoadCue(current.hint),clear=current.hud.action==='running'&&current.draw.action==='running'&&!cue;
   if(clear&&!riverCaptured&&current.hud.distance>=350&&current.hud.distance<800&&(spec===WAY04?current.renderInfo.canalRoad.channelTriangles===80:current.renderInfo.causeway.surfaceRects>84)){
    current=await capture(spec===WAY04?'18-way04-live-midcourse':'18-way02-live-river-and-cut-pavement',current);
    if(spec===WAY04)assert(current.renderInfo.canalRoad.channelTriangles>0,'Midcourse capture no longer brackets the visible canal channel');
    riverCaptured=true;
   }
   if(!result.reload&&riverCaptured&&current.hud.distance>=350&&current.hud.distance<800&&current.hud.action==='running'&&current.draw.action==='running'&&!parseRoadCue(current.hint)){
    validateWay02Observation(current,runId,{hostNow:performance.now(),spec});result.reload={status:'FAIL',pauseInput:{label:'Pause expedition',attempt:1,before:brief(current)}};record();await click('Pause expedition');
    const paused=await confirmedPause(),saved=validatePausedSave(paused,await save(),baseline,spec);result.reload.before={observation:paused,saved};record();
    await shot('19-'+spec.key+'-paused-recovery');await remove();await page.reload({waitUntil:'domcontentloaded',timeout:90000});await install();
    // Paused geometry intentionally draws once. Attach read-only observers
    // before that draw instead of waiting for unrelated network quiescence
    // and then installing them after it. Keep the original startup limits
    // and require the actual completed draw to be fresh within two seconds.
    await page.getByText('Your run is safe.',{exact:true}).waitFor({timeout:90000});
    await page.waitForFunction(id=>{const d=window.madgerRenderedExpedition;return d?.runId===id&&d.mode==='paused'&&window.madgerActiveRenderer==='pbr';},runId,{timeout:90000});
    const restored=await confirmedPause(),restoredSave=await save();result.reload.after={observation:restored,saved:restoredSave};validateColdRestore(result.reload.before,result.reload.after,baseline,spec);result.reload.status='PASS';record();await shot('20-'+spec.key+'-cold-restored');
    result.reload.resumeInput={label:'Resume expedition',attempt:1};const resumed=await resumeWay02Journey({page,sample,paused:restored,entry:result.reload.resumeInput,record,spec});
    assert(resumed.hud.distance>=restored.hud.distance,'Resume moved backwards');result.reload.resumed=brief(resumed);planner=createRoadPlanner();lastLogged=-Infinity;
    result.checks.push('Direct full-page reload creates a new document and restores the exact same paused descriptor/run/full checkpoint digest and actually rendered position/earned items');record();continue;
   }
   if(clear&&!bankCaptured&&current.hud.distance>=920&&(spec===WAY04?current.renderInfo.canalRoad.roadTriangles>0:current.renderInfo.causeway.stagedReedbankHouses>0)){current=await capture(spec===WAY04?'21-way04-live-arrival-approach':'21-way02-live-high-bank-approach',current);bankCaptured=true;}
   if(current.draw.action!=='running'){await page.waitForTimeout(20);continue;}
   const plan=planner.decide(current,{inputSeconds:median(latencies.slice(-3)),hostNow:performance.now()});
   if(plan){planner.dispatched(plan);await input(plan.control,current,{name:plan.name,text:plan.text,rowEstimate:plan.row,speed:plan.speed,remainingAdjusted:plan.remainingAdjusted,inputSeconds:plan.inputSeconds,leadSeconds:plan.leadSeconds,decisionHudAgeMs:plan.decisionHudAgeMs});}
   else await page.waitForTimeout(40);
  }
  assert(result.victory,'The one '+spec.id+' attempt did not win within 180 wall-clock seconds including its planned reload');result.journeyDurationSeconds=(result.victoryObservedAt-journeyBegan)/1000;
  assert(result.reload?.status==='PASS'&&riverCaptured&&bankCaptured,'Required recovery or actual '+spec.id+' midcourse/arrival captures are missing');assert(result.inputs.some(i=>i.control==='LEFT'&&i.after));assert(result.inputs.some(i=>i.warning&&i.after),'No visible hazard action was exercised');
  await page.getByRole('button',{name:'Run another expedition',exact:true}).waitFor({timeout:10000});await page.waitForFunction(()=>{const b=[...document.querySelectorAll('[role="button"],button')].find(e=>(e.getAttribute('aria-label')||e.textContent.trim())==='Run another expedition');return b&&!b.disabled&&b.getAttribute('aria-disabled')!=='true';},null,{timeout:10000});
  result.arrival=validateWay02Arrival(await save(),runId,baseline,result.victory.draw.transitProgress,spec);assert.equal(result.arrival.result.score,result.victory.draw.score,'Saved score differs from the actual winning draw');await shot('22-'+spec.key+'-actual-victory');
  const atlas=async()=>{
   if(spec===WAY04){
    assert.equal(await page.getByRole('button',{name:'Enter Millmere Records House',exact:true}).count(),0,'Road arrival incorrectly grants the Records House');
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('madger-expedition-3d-v1')).world.settlements?.millmere??null),null,'Road arrival created unauthorized Millmere quest state');
   }
   await click('Explore the world map');for(const text of ['Departures from '+spec.name,'3/7 PLACES VISITED','2/7 WAYS TRAVELLED','5 GAME DAYS','The full register covers 15 places and 16 connections. Only playable journeys count toward exploration.'])await page.getByText(text,{exact:true}).waitFor({timeout:10000});await (spec===WAY04?page.getByText(/^You are in Millmere\. Complete a travel board/):page.getByText(/^You are in Reedbank\. Complete a travel board/)).waitFor({timeout:10000});if(spec===WAY04){
    await page.getByText('Records House · outward river itinerary',{exact:true}).waitFor({timeout:10000});
    await page.getByText('8 estimated game days · 150 km · 3 legs',{exact:true}).waitFor({timeout:10000});
    await page.getByText('River leg 1. Millmere → Latchford · WAY-04 · 3 prototype return days',{exact:true}).waitFor({timeout:10000});
    await page.getByText('River leg 3. Reedbank → Millmere · WAY-03 · 2 planning days',{exact:true}).waitFor({timeout:10000});
    assert.equal(await page.getByText('Records House · visit status',{exact:true}).count(),0,'Road arrival must not display earned Records House status');
   }
   return validateWay02Arrival(await save(),runId,baseline,result.victory.draw.transitProgress,spec);};
  result.atlasArrival=await atlas();assert.deepEqual(result.atlasArrival,result.arrival);await shot('23-'+spec.destination+'-atlas');await remove();validatePerformanceSessions(result.performanceSessions,runId,result.reload.before.observation.documentAt,result.reload.after.observation.documentAt);
  await page.reload({waitUntil:'networkidle',timeout:90000});await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});result.reloadedArrival=await atlas();assert.deepEqual(result.reloadedArrival,result.arrival,'Reload duplicated banking or changed the completed route');await shot('24-'+spec.destination+'-persisted');
  result.checks.push('Actual same-run victory persists '+spec.name+', five days, two routes, three visited places and one exact earned reward transaction across atlas and cold reload');
  assertHealthy();result.status='PASS';result.completedAt=new Date().toISOString();record();return result;
 }catch(error){result.failure=String(error?.stack||error);result.lastObservation=last?brief(last):null;record();throw error;}
 finally{try{if(observer||metrics){try{await remove();}catch(error){result.cleanupError=String(error);if(result.status==='PASS'){result.status='FAIL';record();throw error;}record();}}}finally{telemetry.dispose();}}
}
const verifyWay04Journey=args=>verifyWay02Journey(args,WAY04);
module.exports={waitForLinkedRoadPause,removeWay02Observers,BOARD,WAY02,WAY04_BOARD,WAY04,verifyWay04Journey,way02DepartureReady,validateProgress,validateBaseline,validateBinding,validateWay02Observation,validatePausedSave,validateColdRestore,validateWay02Arrival,validatePerformanceSessions,readWay02Page,readWay02SavedProof,installWay02PerformanceObserver,installWay02ResumeReceipt,validateWay02ResumeReceipt,resumeWay02Journey,verifyWay02Journey};
