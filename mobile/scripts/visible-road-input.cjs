'use strict';
/** Player-visible road decisions. No engine imports, course rows, seeds or state writes. */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');

const KEYS=Object.freeze({LEFT:'ArrowLeft',RIGHT:'ArrowRight',JUMP:'ArrowUp',BURROW:'ArrowDown'});
const WARNINGS=Object.freeze({
 'LOW ROOT CANOPY':'BURROW','LOW FLYING DRONE':'BURROW','BROKEN TRAIL':'JUMP','DEEP MUD':'JUMP',
 'ROLLING BOULDER':'JUMP OR BURST','SPINNING SAW':'JUMP OR BURST','STEAM VENT':'JUMP OR BURST','BARRICADE':'JUMP OR BURST',
});
const finite=value=>typeof value==='number'&&Number.isFinite(value);

const {observeWithDeadline}=require('./observer-deadline.cjs');

function parseHud(label,scoreLabel){
 const match=/^Expedition distance (\d+) meters; lane (-1|0|1); (jumping|burrowing|running); route ([a-z]+(?:-[a-z]+)*)$/.exec(label||'');
 const score=/^Current expedition score (\d+)$/.exec(scoreLabel||'');
 assert(match&&score,'Missing or malformed actual visible journey HUD');
 const hud={distance:Number(match[1]),lane:Number(match[2]),action:match[3],route:match[4],score:Number(score[1])};
 assert(Number.isSafeInteger(hud.distance)&&Number.isSafeInteger(hud.score),'Invalid journey HUD numbers');
 return hud;
}

function parseRoadCue(hint){
 assert.equal(typeof hint,'string','Player-visible road hint is missing');
 const parts=hint.split(' · '),expected=WARNINGS[parts[0]];
 if(!expected)return null;
 // Authored WAY02/WAY04 warnings can append a visible open-lane advisory.
 // It is not an input command: keep the original action and timing contract.
 const validAdvisory=parts.length===4&&/^(?:LEFT|CENTRE|RIGHT|LEFT\/CENTRE|LEFT\/RIGHT|CENTRE\/RIGHT) OPEN$/.test(parts[3]);
 assert((parts.length===3||validAdvisory)&&parts[1]===expected&&/^[1-9][0-9]?m$/.test(parts[2]),'Malformed visible road warning: '+hint);
 const remaining=Number(parts[2].slice(0,-1));
 assert(remaining<=32,'Visible road warning exceeds its approach range');
 return {name:parts[0],control:expected==='BURROW'?'BURROW':'JUMP',remaining,text:hint};
}

function validateObservation(observation,runId,hostNow=observation.receivedAt){
 assert(observation&&observation.runId===runId&&typeof runId==='string'&&runId,'Journey run identity changed or is missing');
 assert(observation.focused===true&&observation.hidden===false,'Journey input requires the visible focused document');
 for(const name of ['at','hudAt','drawAt','receivedAt','roundTripMs'])assert(finite(observation[name]),'Invalid observation timestamp: '+name);
 assert(finite(hostNow)&&observation.roundTripMs>=0&&hostNow>=observation.receivedAt,'Observation clocks moved backwards');
 const transport=observation.roundTripMs+hostNow-observation.receivedAt;
 assert(transport<=2000,'Journey observation transport is stale (>2 seconds)');
 assert(observation.at>=observation.hudAt&&observation.at>=observation.drawAt,'Observation contains a future HUD or draw');
 assert(observation.renderer==='pbr'&&observation.graphics?.drawCalls>0&&observation.graphics?.triangles>0,
  'Journey lacks observed PBR draw geometry');
 assert(observation.at-observation.drawAt+transport<=2000,'Journey render observation is stale (>2 seconds)');
 if(observation.mode==='running'){
  assert(observation.at-observation.hudAt+transport<=2000,'Visible running HUD is stale (>2 seconds)');
  assert(observation.hud&&Number.isSafeInteger(observation.hud.distance)&&observation.hud.distance>=0&&
   [-1,0,1].includes(observation.hud.lane)&&['running','jumping','burrowing'].includes(observation.hud.action)&&
   /^[a-z]+(?:-[a-z]+)*$/.test(observation.hud.route),'Running journey lacks its displayed HUD');
 }
 return {...observation,hudAgeMs:observation.at-observation.hudAt+transport};
}

function createRoadPlanner(){
 let runId=null,previousDistance=-1;
 let samples=[],cues=[],responses=[];
 // Capture and confirmed steering observations can establish real pace
 // without interpreting a warning or dispatching any input. Never seed a
 // guessed speed, reuse a previous document, or weaken the decision gate.
 function observeMotion(observation,hostNow){
  const current=validateObservation(observation,runId??observation.runId,hostNow);
  assert.equal(current.mode,'running','Visible road decisions require a running journey');
  const at=current.hudAt,hud=current.hud;
  assert(hud.distance>=previousDistance,'Journey progress moved backwards');
  assert(!samples.length||at>=samples.at(-1).at,'Journey HUD observation time moved backwards');
  runId??=current.runId;previousDistance=hud.distance;
  if(!samples.length||at>samples.at(-1).at)samples.push({at,distance:hud.distance});
  samples=samples.filter(sample=>at-sample.at<=1400);
  return current;
 }
 return {
  primeMotion(observation,{hostNow=observation.receivedAt}={}){
   observeMotion(observation,hostNow);
  },
  decide(observation,{inputSeconds=.1,hostNow=observation.receivedAt}={}){
   const current=observeMotion(observation,hostNow),at=current.hudAt,hud=current.hud;
   const rates=samples.filter(sample=>at-sample.at>=350&&hud.distance-sample.distance>=3)
    .map(sample=>(hud.distance-sample.distance)*1000/(at-sample.at)).sort((a,b)=>a-b);
   let speed=rates.length?rates[Math.floor(rates.length/2)]:null;
   const cue=parseRoadCue(current.hint);if(!cue)return null;
   const row=hud.distance+cue.remaining,key=[runId,hud.route,hud.lane,cue.name].join(':');
   if(!cues.length||at>cues.at(-1).at)cues.push({at,remaining:cue.remaining,row,key});
   cues=cues.filter(sample=>at-sample.at<=1400);
   const closing=cues.filter(sample=>sample.key===key&&Math.abs(sample.row-row)<=8&&at-sample.at>=350&&sample.remaining-cue.remaining>=3)
    .map(sample=>(sample.remaining-cue.remaining)*1000/(at-sample.at)).sort((a,b)=>a-b);
   if(closing.length)speed=closing[Math.floor(closing.length/2)];
   if(!speed||responses.some(response=>response.key===key&&Math.abs(response.row-row)<=4))return null;
   assert(finite(inputSeconds)&&inputSeconds>=0&&inputSeconds<=2,'Invalid measured input latency');
   // Input timing measures browser-read-to-keydown delivery with the known
   // host handling interval removed; add current host handling exactly once.
   // Full RPC round trip remains a conservative freshness bound, not elapsed
   // motion after the browser read. Counting it again, and timing keyup,
   // caused early jumps on the software-rendered run.
   const decisionHudAgeMs=current.at-current.hudAt+hostNow-current.receivedAt;
   const remaining=cue.remaining-.5-speed*decisionHudAgeMs/1000;
   // A non-main barricade warning with a public open-lane suffix is the
   // explicit cluster bypass. Keep ordinary single-hazard timing unchanged.
   if(cue.name==='BARRICADE'&&hud.route!=='main'&&cue.text.split(' · ').length===4){
    const laneNames={LEFT:-1,CENTRE:0,RIGHT:1};
    const open=cue.text.split(' · ')[3].slice(0,-5).split('/').map(name=>laneNames[name]);
    if(open.includes(hud.lane))return null; // already steering into that lane
    const target=open.find(lane=>Math.abs(lane-hud.lane)===1);
    assert(target!==undefined,'Barricade bypass requires an adjacent public lane');
    const leadSeconds=.5+inputSeconds;
    assert(remaining>speed*leadSeconds+.5,'Missed visible barricade bypass window: '+cue.text);
    return {...cue,control:target<hud.lane?'LEFT':'RIGHT',key,row,runId,speed,remainingAdjusted:remaining,inputSeconds,leadSeconds,decisionHudAgeMs,before:current};
   }
   // Lateral steering remains legal during jump/burrow. Only the ordinary
   // vertical actions need to wait for the running pose. Preserve all
   // freshness, same-run, deduplication and physical response-window gates.
   if(hud.action!=='running')return null;
   const leadSeconds=(cue.control==='BURROW'?.3:.4)+inputSeconds;
   if(remaining>speed*leadSeconds)return null;
   assert(remaining>.5,'Missed visible road response window: '+cue.text);
   return {...cue,key,row,runId,speed,remainingAdjusted:remaining,inputSeconds,leadSeconds,decisionHudAgeMs,before:current};
  },
  dispatched(plan){
   assert(plan.runId===runId,'Input plan belongs to another journey');
   assert(!responses.some(response=>response.key===plan.key&&Math.abs(response.row-plan.row)<=4),'Road warning was already acted on');
   responses.push(plan);
  },
 };
}

function confirmInput(before,after,control,receipts){
 assert(Object.hasOwn(KEYS,control),'Unknown physical road control');
 validateObservation(before,before.runId);
 validateObservation(after,before.runId);
 assert.equal(before.mode,'running','Input must begin during observed gameplay');
 assert.equal(after.mode,'running','Input response is not a running journey');
 assert(after.hud.distance>=before.hud.distance,'Input response went backwards');
 assert(Number.isSafeInteger(before.inputSequence)&&before.inputSequence>=0,'Missing pre-input receipt sequence');
 const receipt=receipts.find(event=>Number.isSafeInteger(event.sequence)&&event.sequence>before.inputSequence&&
  event.type==='keydown'&&event.code===KEYS[control]&&event.trusted&&event.prevented&&!event.repeat);
 if(!receipt)return false;
 assert(finite(receipt.at)&&receipt.at>=before.at,'Trusted input receipt predates the observation');
 if(after.hudVersion<=before.hudVersion||after.hudAt<receipt.at||after.drawAt<receipt.at)return false;
 if(control==='LEFT'||control==='RIGHT')return after.hud.lane===Math.max(-1,Math.min(1,before.hud.lane+(control==='LEFT'?-1:1)));
 return before.hud.action==='running'&&after.hud.action===(control==='JUMP'?'jumping':'burrowing');
}

function confirmedInputDeliverySeconds(before,after,control,receipts,inputStartedAt=before.receivedAt){
 if(!confirmInput(before,after,control,receipts))return null;
 const receipt=receipts.find(event=>Number.isSafeInteger(event.sequence)&&event.sequence>before.inputSequence&&event.type==='keydown'&&
  event.code===KEYS[control]&&event.trusted&&event.prevented&&!event.repeat);
 // Both endpoints are on the same browser monotonic clock. A completed
 // keyboard.press also waits for keyup, which does not start this action.
 const readToKeyMs=receipt.at-before.at,hostHandlingMs=inputStartedAt-before.receivedAt;
 assert(finite(readToKeyMs)&&readToKeyMs>=0&&readToKeyMs<=2000,'Confirmed input delivery exceeded the two-second observation window');
 assert(finite(inputStartedAt)&&hostHandlingMs>=0&&hostHandlingMs<=readToKeyMs,
  'Input handling timestamps do not fit the observed browser delivery');
 return (readToKeyMs-hostHandlingMs)/1000;
}

// A visible choice is not completed until the save barrier releases into
// actual running mode. The original two-second response budget is unchanged;
// neither a pending acknowledgement nor a different dialog is continuation.
async function waitForChoiceContinuation(current,{sample,wait,clock=performance}){
 assert(['chamber','upgrade','fork'].includes(current.mode),'Expected an earned choice');
 const deadline=clock.now()+2000;
 while(clock.now()<deadline){
  const remaining=deadline-clock.now();if(remaining<=0)break;
  const after=await observeWithDeadline(sample,Math.min(2000,remaining));
  assert.equal(after.runId,current.runId,'Earned choice changed run identity');
  assert(!['lost','paused'].includes(after.mode),'Unexpected outcome after an earned choice');
  assert(!after.error,'Visible save/render recovery error after an earned choice');
  if(clock.now()>=deadline)break;
  if(after.mode==='running')return after;
  assert(after.mode===current.mode||after.mode==='saving','Unexpected phase after an earned choice: '+after.mode);
  const left=deadline-clock.now();if(left>0)await wait(Math.min(20,left));
 }
 throw Error('One visible choice input did not resume the current journey');
}

function validateArrival(identity,runId){
 assert(identity?.result?.id===runId&&identity.result.won===true,'Arrival lacks a saved successful result from this journey');
 assert(identity.checkpointId===null&&identity.journey===null,'Completed journey remains unfinished in the saved profile');
 assert(identity.world?.at==='latchford','Successful board did not arrive at Latchford');
 assert(Array.isArray(identity.world.visited)&&identity.world.visited.includes('burrow')&&identity.world.visited.includes('latchford'),'Arrival is missing its visited locations');
 assert(Array.isArray(identity.world.completed)&&identity.world.completed.includes('WAY-01')&&identity.world.gameDays===2,'WAY-01 completion or canonical planning days changed');
 assert.equal(identity.resultCopies,1,'Journey reward/result was recorded more than once');
 return identity;
}

async function installJourneyObserver(page){
 // All retained state below belongs to this observer. The application, storage,
 // renderer functions and inputs are never replaced or called from evaluate().
 return page.evaluateHandle(()=>{
  let hudLabel='',hudVersion=0,hudAt=performance.now(),drawAt=null,drawFrames=0,lastGraphics=null,raf=null,stopped=false;
  const inputs=[];let sequence=0;
  const hudSelector='[aria-label^="Expedition distance"]';
  let hudNode=null,hudDirty=true,initialized=false;
  const update=(records=[])=>{
   // Ordinary score, button and text mutations must not scan the whole DOM.
   // Only a newly matching element/subtree can precede the cached HUD. Removal
   // or relabelling of the current HUD is checked below, even within one task.
   // Drain queued mutations too: read() can run before observer delivery.
   const invalidates=record=>record.type==='attributes'
    ?record.target!==hudNode&&record.target.matches(hudSelector)
    :Array.from(record.addedNodes).some(node=>node.nodeType===1&&(node.matches(hudSelector)||node.querySelector(hudSelector)));
   const queued=mutations.takeRecords();
   if(records.some(invalidates)||queued.some(invalidates)||
      (hudNode&&(!hudNode.isConnected||!hudNode.matches(hudSelector))))hudDirty=true;
   if(hudDirty||stopped){hudNode=document.querySelector(hudSelector);hudDirty=false;}
   const label=hudNode?.getAttribute('aria-label')||'';
   // The first deferred scan cannot make an existing HUD look younger than
   // observer installation. Later observed changes retain their actual times.
   if(label!==hudLabel){hudLabel=label;if(initialized)hudAt=performance.now();hudVersion++;}
   initialized=true;
   const graphics=window.madgerForestDiagnostics;
   if((graphics??null)!==lastGraphics){
    lastGraphics=graphics??null;
    // A late observer must never refresh an old GPU submission. Count only
    // producer-timed receipts; missing/invalid timestamps are not draw proof.
    drawAt=Number.isFinite(graphics?.submittedAt)&&graphics.submittedAt>=0&&graphics.submittedAt<=performance.now()?graphics.submittedAt:null;
    if(drawAt!==null)drawFrames++;
   }
  };
  const tick=()=>{if(stopped)return;update();raf=requestAnimationFrame(tick);};
  const mutations=new MutationObserver(update);
  const onKey=event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.code))return;
   const at=performance.now();
   // A trusted browser event can run microtasks between native listeners.
   // Keep the bounded event reference until read(), after dispatch completes,
   // so listener registration order cannot falsify defaultPrevented.
   if(stopped)return;inputs.push({sequence:++sequence,event,at});
   if(inputs.length>64)inputs.shift();};
  const identity=saved=>{
   const history=saved?.history||[],result=history[0];
   return {checkpointId:saved?.checkpoint?.id??null,
    journey:saved?.world?.journey?{runId:saved.world.journey.runId,routeId:saved.world.journey.routeId,from:saved.world.journey.from,to:saved.world.journey.to}:null,
    world:saved?.world?{at:saved.world.at,visited:saved.world.visited,completed:saved.world.completed,gameDays:saved.world.gameDays}:null,
    result:result?{id:result.id,won:result.won,distance:result.distance,score:result.score}:null,
    resultCopies:result?history.filter(item=>item.id===result.id).length:0};
  };
  const read=(includeBinding=false)=>{
   update();
   const text=document.body.innerText;
   const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden';};
   const buttons=[...document.querySelectorAll('[role="button"],button')].filter(visible)
    .map(e=>({label:e.getAttribute('aria-label')||e.textContent.trim(),enabled:!e.disabled&&e.getAttribute('aria-disabled')!=='true'}));
   const has=label=>buttons.some(button=>button.label===label&&button.enabled);
   const mode=text.includes('Expedition complete.')?'won':text.includes('Every run teaches you.')?'lost':
    (text.includes('Your run is safe.')||text.includes('Expedition paused.'))?'paused':text.includes('SECRET CHAMBER DISCOVERED')?'chamber':
    text.includes('HIDDEN WORKSHOP DISCOVERED')?'upgrade':text.includes('Choose your destiny.')||text.includes('Where will you dig next?')?'fork':
    /(?:^|\n)(?:(?:GO! )?FOLLOW THE GOLD|SAVING DEPARTURE)\s*$/m.test(text)?'countdown':
    /(?:^|\n)Saving (?:your choice|companion support)…\s*$/m.test(text)?'saving':has('Pause expedition')?'running':has('Start expedition')?'ready':'other';
   const left=document.querySelector('[role="button"][aria-label="LEFT"]');
   const hint=left?.parentElement?.previousElementSibling?.lastElementChild?.textContent?.trim()||'';
   // One current persisted snapshot per observation. Linked-road binding
   // and ordinary identity must come from the same read, not separate parses.
   const raw=localStorage.getItem('madger-expedition-3d-v1'),profile=raw?JSON.parse(raw):null;
   const saved=identity(profile),runId=saved.checkpointId||saved.result?.id||null;
   const c=profile?.checkpoint,w=profile?.world;
   const binding=includeBinding===true?{checkpoint:c?{id:c.id,board:c.board,courseRevision:c.courseRevision,transitBoard:c.transitBoard,route:c.route}:null,journey:w?.journey??null,
    world:w?{at:w.at,visited:w.visited,completed:w.completed,gameDays:w.gameDays}:null}:undefined;
   const graphics=drawAt!==null&&runId&&lastGraphics?.runId===runId?lastGraphics:null;
   return {at:performance.now(),hudAt,hudVersion,hudLabel,drawAt,drawFrames,mode,hint,
    scoreLabel:document.querySelector('[aria-label^="Current expedition score"]')?.getAttribute('aria-label')||'',
    runId,identity:saved,buttons,...(includeBinding===true?{binding}:{}),
    focused:document.hasFocus(),hidden:document.hidden,renderer:window.madgerActiveRenderer,
    graphics:graphics?{route:graphics.route,biome:graphics.biome,drawCalls:graphics.drawCalls,triangles:graphics.triangles,
     scanCpuMs:graphics.scanCpuMs,webglSubmitMs:graphics.webglSubmitMs,resolutionScale:graphics.resolutionScale}:null,
    inputs:inputs.filter(({event})=>event.eventPhase===0).map(({sequence,event,at})=>({sequence,type:event.type,key:event.key,code:event.code,trusted:event.isTrusted,prevented:event.defaultPrevented,repeat:event.repeat,at})),inputSequence:sequence,
    error:/The 3D view (did not start|needs a restart)|Progress is in memory only|Saved expedition could not be loaded|(?:Expedition save|Save) needs attention\./.test(text)};
  };
  const dispose=()=>{if(stopped)return;stopped=true;if(raf!==null)cancelAnimationFrame(raf);mutations.disconnect();window.removeEventListener('keydown',onKey);window.removeEventListener('keyup',onKey);};
  try{
   mutations.observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-label']});
   window.addEventListener('keydown',onKey);window.addEventListener('keyup',onKey);
   // Return the handle without a synchronous document/renderer scan. The
   // first animation callback or explicit read drains pending mutations.
   // Keep the original transport deadline, producer timestamps and input proof.
   raf=requestAnimationFrame(tick);
  }catch(error){try{dispose();}catch{}throw error;}
  return {read,dispose};
 });
}

module.exports={KEYS,parseHud,parseRoadCue,validateObservation,createRoadPlanner,confirmInput,confirmedInputDeliverySeconds,validateArrival,installJourneyObserver,observeWithDeadline,waitForChoiceContinuation};
