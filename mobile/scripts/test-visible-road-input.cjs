'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseHud,parseRoadCue,validateObservation,createRoadPlanner,confirmInput,confirmedInputDeliverySeconds,validateArrival,observeWithDeadline}=require('./visible-road-input.cjs');

// These are observer-contract fixtures, not a substitute for a real browser win.
const observation=(extra={})=>({runId:'one-observed-run',mode:'running',focused:true,hidden:false,
 at:1000,hudAt:990,hudVersion:10,drawAt:995,drawFrames:60,receivedAt:2000,roundTripMs:10,
 renderer:'pbr',graphics:{drawCalls:52,triangles:280000},hint:'LOOK FOR GLEAMS ABOVE THE TRAIL AND CLAW MARKS BELOW',
 hud:{distance:50,lane:0,action:'running',route:'main',score:100},inputSequence:0,...extra});
const sample=(at,distance,remaining,extra={})=>observation({at,hudAt:at,drawAt:at,receivedAt:at+1000,roundTripMs:0,
 hudVersion:at,hud:{distance,lane:0,action:'running',route:'rootway',score:100},
 hint:remaining===null?'LOOK FOR GLEAMS ABOVE THE TRAIL AND CLAW MARKS BELOW':'BROKEN TRAIL · JUMP · '+remaining+'m',...extra});
const receipt=(extra={})=>({sequence:1,type:'keydown',code:'ArrowUp',key:'ArrowUp',trusted:true,prevented:true,repeat:false,at:1010,...extra});
const response=(extra={})=>observation({at:1100,hudAt:1080,hudVersion:11,drawAt:1090,receivedAt:2100,
 hud:{distance:52,lane:0,action:'jumping',route:'main',score:100},...extra});

test('observer RPC cannot hang the acceptance past its freshness deadline',async()=>{
 await assert.rejects(observeWithDeadline(()=>new Promise(()=>{}),10),/did not return within 10 ms/);
});
test('observer RPC preserves returned observations and actual transport errors',async()=>{
 const original=Error('Browser process closed');
 assert.equal(await observeWithDeadline(()=>42),42);
 await assert.rejects(observeWithDeadline(()=>{throw original;}),error=>error===original);
});
test('observer deadline cannot be loosened beyond the original two seconds',async()=>{
 for(const deadline of [0,-1,NaN,Infinity,2001])await assert.rejects(observeWithDeadline(()=>42,deadline),/Invalid observer deadline/);
});

test('HUD parses the actual route, pose, score and three legal lanes',()=>{
 for(const lane of [-1,0,1])assert.deepEqual(parseHud('Expedition distance 123 meters; lane '+lane+'; jumping; route rootway','Current expedition score 1400'),
  {distance:123,lane,action:'jumping',route:'rootway',score:1400});
});
for(const label of [
 'Expedition distance 123 meters; lane 2; running; route main',
 'Expedition distance 123 meters; lane -0; running; route main',
 'Expedition distance -3 meters; lane 0; running; route main',
 'Expedition distance 3 meters; lane 0; flying; route main',
 'Expedition distance 3 meters; lane 0; running; route ../../hidden',
 'Expedition distance 999999999999999999 meters; lane 0; running; route main',
])test('malformed visible HUD fails: '+label,()=>assert.throws(()=>parseHud(label,'Current expedition score 10')));
test('score must come from the actual score label',()=>assert.throws(()=>parseHud('Expedition distance 3 meters; lane 0; running; route main','10')));

for(const [name,action,control] of [
 ['LOW ROOT CANOPY','BURROW','BURROW'],['LOW FLYING DRONE','BURROW','BURROW'],['BROKEN TRAIL','JUMP','JUMP'],['DEEP MUD','JUMP','JUMP'],
 ...['ROLLING BOULDER','SPINNING SAW','STEAM VENT','BARRICADE'].map(name=>[name,'JUMP OR BURST','JUMP']),
])test('visible '+name+' warning maps to its public action',()=>{
 assert.deepEqual(parseRoadCue(name+' · '+action+' · 12m'),{name,control,remaining:12,text:name+' · '+action+' · 12m'});
});
for(const hint of ['', 'FRESH CLAW MARKS UNDER THE BANK','RAISED TREASURE 9m · LEFT + JUMP · CENTRE ROAD IS SAFE',
 'BROKEN STONE RISES AHEAD · CLAW MARKS BELOW THE ROOTS','THE BURROW TREASURY · 1080m FINISH'])
 test('narrative/secret clue is not a road command: '+hint,()=>assert.equal(parseRoadCue(hint),null));
for(const hint of ['BROKEN TRAIL · JUMP · 0m','BROKEN TRAIL · JUMP · 33m','BROKEN TRAIL · BURROW · 10m',
 'BROKEN TRAIL · JUMP · 2.5m','LOW ROOT CANOPY · BURROW','BROKEN TRAIL · JUMP · 7m · extra'])
 test('malformed known warning fails: '+hint,()=>assert.throws(()=>parseRoadCue(hint)));

test('authored road warnings accept only ordered, nonempty visible open-lane advisories',()=>{
 for(const [name,action,control] of [
  ['LOW ROOT CANOPY','BURROW','BURROW'],['BROKEN TRAIL','JUMP','JUMP'],['DEEP MUD','JUMP','JUMP'],['BARRICADE','JUMP OR BURST','JUMP'],
 ])for(const lanes of ['LEFT','CENTRE','RIGHT','LEFT/CENTRE','LEFT/RIGHT','CENTRE/RIGHT'])for(const metres of [1,12,32]){
  const text=name+' · '+action+' · '+metres+'m · '+lanes+' OPEN';
  assert.deepEqual(parseRoadCue(text),{name,control,remaining:metres,text});
 }
 for(const lanes of ['','OPEN','LEFT OPEN ','LEFT/LEFT OPEN','RIGHT/LEFT OPEN','LEFT/CENTRE/RIGHT OPEN','UP OPEN','LEFT + JUMP','LEFT OPEN · RIGHT OPEN'])
  assert.throws(()=>parseRoadCue('BROKEN TRAIL · JUMP · 12m · '+lanes),/Malformed visible road warning/);
 for(const invalid of ['BROKEN TRAIL · BURROW · 12m','BROKEN TRAIL · JUMP · 0m','BROKEN TRAIL · JUMP · 33m'])
  assert.throws(()=>parseRoadCue(invalid+' · LEFT OPEN'));
 for(const hint of ['HIGH ROUTE · LEFT OPEN · 12m','CANAL ROAD · LEFT/RIGHT OPEN · 12m','OPTIONAL SNOW WHITE FRAGMENT · LEFT + JUMP · 12m'])
  assert.equal(parseRoadCue(hint),null);
});
test('open-lane advisory preserves measured action timing, deduplication and freshness',()=>{
 const planner=createRoadPlanner(),cue=(at,distance,metres)=>sample(at,distance,metres,{hint:'BROKEN TRAIL · JUMP · '+metres+'m · LEFT/RIGHT OPEN'});
 assert.equal(planner.decide(cue(1000,50,22)),null);
 assert.equal(planner.decide(cue(1400,58,14)),null);
 const plan=planner.decide(cue(1700,64,8));
 assert.equal(plan.control,'JUMP');assert.equal(plan.row,72);assert.equal(plan.remainingAdjusted,7.5);
 planner.dispatched(plan);
 assert.equal(planner.decide(cue(1800,66,6)),null);
 assert.throws(()=>planner.decide({...cue(1900,67,5),roundTripMs:2001}),/stale/);
});

test('fresh visible PBR observation includes browser HUD age and transport age',()=>{
 assert.equal(validateObservation(observation(),'one-observed-run',2030).hudAgeMs,50);
});
for(const [label,extra,hostNow] of [
 ['different identity',{runId:'another-run'}],['missing identity',{runId:null}],['lost focus',{focused:false}],['hidden page',{hidden:true}],
 ['stale transport',{roundTripMs:2001}],['stale host delivery',{},4001],['backwards host clock',{},1999],['invalid host clock',{},Infinity],
 ['future HUD',{hudAt:1001}],['future draw',{drawAt:1001}],['stale HUD',{at:4000,drawAt:4000}],
 ['stale submitted geometry',{at:4000,hudAt:4000}],['wrong renderer',{renderer:'fallback'}],['empty draw',{graphics:{drawCalls:0,triangles:100}}],
 ['empty triangles',{graphics:{drawCalls:10,triangles:0}}],['absent HUD',{hud:null}],['invalid distance',{hud:{distance:-1,lane:0,action:'running',route:'main'}}],
 ['invalid timestamp',{hudAt:NaN}],
])test('observation fails closed for '+label,()=>assert.throws(()=>validateObservation(observation(extra),'one-observed-run',hostNow)));

test('planner waits for measured pace and the visible action window',()=>{
 const planner=createRoadPlanner();
 assert.equal(planner.decide(sample(1000,50,22)),null,'No pace before enough displayed motion');
 assert.equal(planner.decide(sample(1400,58,14)),null,'Do not jump too early');
 const plan=planner.decide(sample(1700,64,8));
 assert.equal(plan.control,'JUMP');assert.equal(plan.speed,20);assert.equal(plan.row,72);assert.equal(plan.remainingAdjusted,7.5);
});
test('planner never derives pace from an old paused interval',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,14));
 assert.equal(planner.decide(sample(4000,51,13)),null,'Expired samples cannot time the newly resumed warning');
});
test('planner accounts for old displayed metres and actual measured input latency',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,30));
 const plan=planner.decide(sample(1500,60,20,{at:1700,receivedAt:2700,roundTripMs:50}),{inputSeconds:.6});
 assert.equal(plan.speed,20);assert.equal(plan.remainingAdjusted,15.5);assert.equal(plan.leadSeconds,1);
 assert.equal(plan.decisionHudAgeMs,200);
 assert.equal(plan.before.hudAgeMs,250,'The full transport freshness bound remains unchanged');
});
test('road timing counts host handling age but does not count a pre-read RPC wait as future motion',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,30));
 const plan=planner.decide(sample(1500,60,20,{at:1700,receivedAt:2700,roundTripMs:50}),{inputSeconds:.6,hostNow:2750});
 assert.equal(plan.decisionHudAgeMs,250);assert.equal(plan.remainingAdjusted,14.5);
 assert.equal(plan.before.hudAgeMs,300,'The stricter transport-inclusive validation still runs');
});
test('the observed CI244 gap cue waits instead of jumping early from whole keypress latency',()=>{
 const planner=createRoadPlanner();
 planner.decide(sample(216468.3,487,18));
 planner.decide(sample(217006.6,493,12));
 const observed=sample(217012.2,494,11,{at:217128.1,receivedAt:217786.26,roundTripMs:79.684});
 assert.equal(planner.decide(observed,{inputSeconds:.1517}),null,
  '11m is still outside the action window with the measured read-to-keydown latency');
 const plan=planner.decide(sample(217300,497,8,{at:217400,receivedAt:218050,roundTripMs:80}),{inputSeconds:.1517});
 assert.equal(plan.control,'JUMP','A later, fresh visible approach must still produce the real control');
});
test('burrow uses the observed burrow warning and its shorter physical lead',()=>{
 const planner=createRoadPlanner();
 planner.decide(sample(1000,50,null,{hint:'LOW ROOT CANOPY · BURROW · 18m'}));
 const plan=planner.decide(sample(1500,60,null,{hint:'LOW ROOT CANOPY · BURROW · 8m'}));
 assert.equal(plan.control,'BURROW');assert.equal(plan.leadSeconds,.4);
});
test('moving hazard closing rate comes from its visible countdown',()=>{
 const planner=createRoadPlanner();
 planner.decide(sample(1000,50,null,{hint:'ROLLING BOULDER · JUMP OR BURST · 28m'}));
 const plan=planner.decide(sample(1500,60,null,{hint:'ROLLING BOULDER · JUMP OR BURST · 12m'}));
 assert.equal(plan.speed,32);assert.equal(plan.control,'JUMP');
});
test('a missing or non-road hint never produces physical input',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,null));
 assert.equal(planner.decide(sample(1500,60,null)),null);
});
test('a dispatched warning is not retried while it remains visible',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 const plan=planner.decide(sample(1700,64,8));planner.dispatched(plan);
 assert.equal(planner.decide(sample(1800,66,6)),null);
 assert.throws(()=>planner.dispatched(plan),/already acted on/);
});
test('deduplication does not hide the next public hazard of the same kind',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 planner.dispatched(planner.decide(sample(1700,64,8)));
 planner.decide(sample(2500,80,24));
 assert.equal(planner.decide(sample(3300,96,8)).row,104);
});
test('planner will not command another action while a visible action is underway',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 assert.equal(planner.decide(sample(1700,64,8,{hud:{distance:64,lane:0,action:'jumping',route:'rootway',score:100}})),null);
});
test('a missed physical response window fails instead of issuing a late rescue input',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 assert.throws(()=>planner.decide(sample(2050,71,1)),/Missed visible road response window/);
});
test('a changed run, reversed progress, or a non-running phase cannot be silently retimed',()=>{
 for(const next of [sample(1500,60,12,{runId:'another-run'}),sample(1500,49,23),sample(1500,60,12,{mode:'paused'}),sample(1500,60,12,{mode:'lost'})]){
  const planner=createRoadPlanner();planner.decide(sample(1000,50,22));assert.throws(()=>planner.decide(next));
 }
});
test('a fabricated input plan cannot be dispatched into another run',()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 assert.throws(()=>planner.dispatched({runId:'other',key:'other',row:72}));
});
for(const inputSeconds of [-1,NaN,3])test('invalid measured key latency fails: '+inputSeconds,()=>{
 const planner=createRoadPlanner();planner.decide(sample(1000,50,22));
 assert.throws(()=>planner.decide(sample(1700,64,8),{inputSeconds}),/Invalid measured input latency/);
});

test('a trusted accepted key plus new displayed pose and draw confirms a visible response',()=>{
 assert.equal(confirmInput(observation(),response(),'JUMP',[receipt()]),true);
 assert.equal(confirmInput(observation(),response({hud:{distance:52,lane:0,action:'burrowing',route:'main',score:100}}),'BURROW',[receipt({code:'ArrowDown'})]),true);
 assert.equal(confirmInput(observation(),response({hud:{distance:52,lane:-1,action:'running',route:'main',score:100}}),'LEFT',[receipt({code:'ArrowLeft'})]),true);
});
for(const [label,extra] of [
 ['untrusted input',{trusted:false}],['unhandled input',{prevented:false}],['repeated key',{repeat:true}],['key-up only',{type:'keyup'}],
 ['wrong key',{code:'ArrowDown'}],['old receipt',{sequence:0}],['invalid receipt sequence',{sequence:1.5}],
])test('visible pose alone cannot replace '+label,()=>assert.equal(confirmInput(observation(),response(),'JUMP',[receipt(extra)]),false));
for(const [label,extra] of [
 ['unchanged HUD version',{hudVersion:10}],['pre-key HUD',{hudAt:1005}],['pre-key draw',{drawAt:1005}],
 ['no visible action',{hud:{distance:52,lane:0,action:'running',route:'main',score:100}}],
])test('input delivery alone cannot replace '+label,()=>assert.equal(confirmInput(observation(),response(extra),'JUMP',[receipt()]),false));
test('input confirmation rejects wrong-run, loss, pause, backwards progress and stale observations',()=>{
 for(const after of [response({runId:'different'}),response({mode:'lost'}),response({mode:'paused'}),
  response({hud:{distance:49,lane:0,action:'jumping',route:'main',score:100}}),response({at:4000})]){
  assert.throws(()=>confirmInput(observation(),after,'JUMP',[receipt()]));
 }
 assert.throws(()=>confirmInput(observation({at:4000}),response(),'JUMP',[receipt()]),/stale/);
 assert.throws(()=>confirmInput(observation(),response(),'TELEPORT',[receipt()]),/Unknown physical road control/);
 assert.throws(()=>confirmInput(observation(),response(),'JUMP',[receipt({at:900})]),/predates/);
});
test('an already airborne HUD cannot establish a newly commanded jump',()=>{
 assert.equal(confirmInput(observation({hud:{distance:50,lane:0,action:'jumping',route:'main',score:100}}),response(),'JUMP',[receipt()]),false);
});
test('confirmed input latency ends at the trusted keydown, never the later keyup',()=>{
 assert.equal(confirmedInputDeliverySeconds(observation(),response(),'JUMP',[
  receipt(),receipt({sequence:2,type:'keyup',prevented:false,at:1070}),
 ]),.01);
});
test('known host handling is removed from calibration before the current handling is added once',()=>{
 assert.equal(confirmedInputDeliverySeconds(observation(),response(),'JUMP',[receipt({at:1050})],2030),.02);
});
test('input calibration ignores a malformed earlier receipt sequence',()=>{
 assert.equal(confirmedInputDeliverySeconds(observation(),response(),'JUMP',[
  receipt({sequence:1.5,at:1001}),receipt({sequence:2,at:1010}),
 ]),.01);
});
for(const sentAt of [NaN,Infinity,1999,2020])test('impossible host input timestamp is rejected: '+sentAt,()=>{
 assert.throws(()=>confirmedInputDeliverySeconds(observation(),response(),'JUMP',[receipt()],sentAt),/handling timestamps/);
});
test('CI244 input calibration uses the observed 124.3ms delivery, not the 252.5ms press duration',()=>{
 const before=observation({at:217128.1,hudAt:217012.2,drawAt:217012.2,receivedAt:217786.26,roundTripMs:79.684});
 const after=response({at:217514.3,hudAt:217513.1,drawAt:217513.1,receivedAt:218172.46,roundTripMs:133.851});
 const actual=confirmedInputDeliverySeconds(before,after,'JUMP',[
  receipt({at:217252.4}),receipt({sequence:2,type:'keyup',prevented:false,at:217382.7}),
 ]);
 assert(Math.abs(actual-.1243)<1e-10);
});
for(const [label,events] of [
 ['untrusted key',[receipt({trusted:false})]],['unhandled key',[receipt({prevented:false})]],
 ['repeated key',[receipt({repeat:true})]],['keyup only',[receipt({type:'keyup'})]],
 ['wrong key',[receipt({code:'ArrowDown'})]],['old sequence',[receipt({sequence:0})]],
])test('input latency cannot be learned from '+label,()=>{
 assert.equal(confirmedInputDeliverySeconds(observation(),response(),'JUMP',events),null);
});
test('input timing retains wrong-run, lost, paused, stale and missing visible-response guards',()=>{
 for(const after of [response({runId:'other'}),response({mode:'lost'}),response({mode:'paused'}),response({at:4000})]){
  assert.throws(()=>confirmedInputDeliverySeconds(observation(),after,'JUMP',[receipt()]));
 }
 assert.equal(confirmedInputDeliverySeconds(observation(),response({hudVersion:10}),'JUMP',[receipt()]),null);
});
test('a trusted but over-two-second delivery cannot calibrate later actions',()=>{
 const after=response({at:3101,hudAt:3101,drawAt:3101,receivedAt:4101});
 assert.throws(()=>confirmedInputDeliverySeconds(observation(),after,'JUMP',[receipt({at:3101})]),/two-second observation window/);
});

const arrival=(extra={})=>({result:{id:'one-observed-run',won:true,distance:1080,score:2000},checkpointId:null,journey:null,
 world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2},resultCopies:1,...extra});
test('actual saved win and cleared active journey prove the canonical arrival',()=>assert.equal(validateArrival(arrival(),'one-observed-run').world.at,'latchford'));
for(const [label,extra] of [
 ['another run',{result:{id:'other',won:true}}],['lost result',{result:{id:'one-observed-run',won:false}}],['pending checkpoint',{checkpointId:'one-observed-run'}],
 ['pending journey',{journey:{runId:'one-observed-run'}}],['origin retained',{world:{at:'burrow',visited:['burrow'],completed:[],gameDays:0}}],
 ['missing visit',{world:{at:'latchford',visited:['burrow'],completed:['WAY-01'],gameDays:2}}],
 ['wrong route',{world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-05'],gameDays:2}}],
 ['wrong planning days',{world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:3}}],['duplicate saved result',{resultCopies:2}],
])test('arrival gate fails for '+label,()=>assert.throws(()=>validateArrival(arrival(extra),'one-observed-run')));

// Observer telemetry contracts use mocked transport only, never a browser attempt.
const {EventEmitter}=require('node:events');
const {createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
function deadlineTimingHarness(){
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 let now=1000,next=0;const timers=new Map();
 const context={module:{exports:{}},require:id=>id==='node:perf_hooks'?{performance:{now:()=>now}}:require(id),
  setTimeout:(callback,delay)=>{const id=++next;timers.set(id,{callback,delay});return id;},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'observer-deadline.cjs'),'utf8'),context);
 return {observe:context.module.exports.observeWithDeadline,timers,setNow:value=>{now=value;},fire:()=>{const pending=[...timers.values()];for(const timer of pending)timer.callback();}};
}

test('observer timing records the unchanged two-second timer and its actual host lateness',async()=>{
 const h=deadlineTimingHarness(),rows=[];let calls=0,resolve,settled=false;
 const pending=h.observe(()=>{calls++;return new Promise(done=>{resolve=done;});},2000,row=>rows.push(row));
 const rejected=assert.rejects(pending,/^Error: Journey observation did not return within 2000 ms$/).then(()=>{settled=true;});
 await Promise.resolve();assert.equal(calls,1);assert.equal([...h.timers.values()][0].delay,2000);
 h.setNow(2999);await Promise.resolve();assert.equal(settled,false);
 h.setNow(3025);h.fire();await rejected;
 assert.equal(rows.length,1);assert.equal(rows[0].outcome,'timed_out');
 assert.equal(rows[0].hostStartedAtMs,1000);assert.equal(rows[0].hostElapsedMs,2025);
 assert.equal(rows[0].timerElapsedMs,2025);assert.equal(rows[0].timerLateByMs,25);assert.equal(h.timers.size,0);
 resolve('late browser result');await Promise.resolve();await Promise.resolve();
 assert.equal(rows.length,1);assert.equal(rows[0].outcome,'timed_out');assert.equal(calls,1);
});

test('observer timing preserves return values and rejection identity even if its sink throws',async()=>{
 const h=deadlineTimingHarness(),original=Error('execution context destroyed'),rows=[];
 const value={actual:'read result'};
 assert.equal(await h.observe(()=>{h.setNow(1015);return value;},2000,row=>rows.push(row)),value);
 assert.equal(rows[0].outcome,'returned');assert.equal(rows[0].hostElapsedMs,15);assert.equal(rows[0].timerElapsedMs,null);assert.equal(rows[0].timerLateByMs,null);
 await assert.rejects(h.observe(()=>{throw original;},2000,()=>{throw Error('diagnostic sink failed');}),error=>error===original);
 assert.equal(await h.observe(()=>42,2000,()=>{throw Error('diagnostic sink failed');}),42);assert.equal(h.timers.size,0);
 await h.observe(()=>Promise.reject(undefined),2000,row=>rows.push(row)).then(()=>assert.fail('Expected the original rejection'),value=>assert.equal(value,undefined));
 assert.equal(rows.at(-1).outcome,'rejected');assert.equal(rows.at(-1).timerElapsedMs,null);
});

test('adding observer timing cannot enlarge or bypass the original deadline validation',async()=>{
 const h=deadlineTimingHarness();let calls=0,receipts=0;
 for(const deadline of [0,-1,NaN,Infinity,2001])await assert.rejects(h.observe(()=>{calls++;},deadline,()=>{receipts++;}),/Invalid observer deadline/);
 assert.equal(calls,0);assert.equal(receipts,0);assert.equal(h.timers.size,0);
});

function telemetryPage(){
 const page=new EventEmitter(),main={};page.mainFrame=()=>main;return {page,main};
}
test('observer diagnostics retain bounded labels and lifecycle events without browser requests',async()=>{
 const {page,main}=telemetryPage(),result={},telemetry=createObserverTelemetry(page,result),trace=result.observerTelemetry;
 let calls=0;
 await telemetry.observe('way02.journey-observer.install',()=>{calls++;page.emit('framenavigated',{});page.emit('framenavigated',main);page.emit('domcontentloaded');return 7;});
 assert.equal(calls,1);assert.equal(trace.operations[0].label,'way02.journey-observer.install');assert.equal(trace.operations[0].outcome,'returned');
 assert.deepEqual(trace.lifecycle.map(row=>row.event),['main-frame-navigated','domcontentloaded']);
 assert(trace.lifecycle.every(row=>row.activeOperationId===1));
 for(let i=0;i<140;i++)await telemetry.observe('way02.journey-observer.read',()=>i);
 for(let i=0;i<40;i++)page.emit('load');
 assert.equal(trace.operationCount,141);assert.equal(trace.operations.length,128);assert.equal(trace.operationsDiscarded,13);
 assert.equal(trace.lifecycleCount,42);assert.equal(trace.lifecycle.length,32);assert.equal(trace.lifecycleDiscarded,10);
 const count=trace.lifecycleCount;telemetry.dispose();telemetry.dispose();page.emit('crash');
 assert.equal(trace.lifecycleCount,count);assert.equal(page.eventNames().length,0);
});

test('observer diagnostic listener failures cannot mask an authoritative transport failure',async()=>{
 const original=Error('Browser process closed'),page={on(){throw Error('listener unavailable');}},result={};
 const telemetry=createObserverTelemetry(page,result);
 await assert.rejects(telemetry.observe('way02.journey-observer.read',()=>{throw original;}),error=>error===original);
 assert.equal(result.observerTelemetry.operations[0].outcome,'rejected');
 assert.match(result.observerTelemetry.operations[0].error,/Browser process closed/);assert.equal(result.observerTelemetry.diagnosticErrors.length,5);
 telemetry.dispose();
});

test('WAY02 records a failed pre-departure observer install without a travel input or retry',async()=>{
 const W=require('./way02-journey-browser.cjs'),{page}=telemetryPage(),original=Error('mock installer transport failure');
 const prior='earned-way01',saved={checkpoint:null,journey:null,world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2},
  local:{stage:4,visitedRooms:['Passage','Shelter west','Shelter east','Dry store','Guide/wash']},
  priorResult:{id:prior,won:true,distance:1080},priorCopies:1,coins:10,gems:0,runs:1,completedIds:[prior]};
 const clicks=[],screenshots=[],report={latchford:{status:'PASS'},source:{fixture:true}};let installs=0;
 page.evaluate=async()=>saved;page.getByText=()=>({waitFor:async()=>{}});
 page.evaluateHandle=async()=>{installs++;page.emit('framenavigated',page.mainFrame());throw original;};
 await assert.rejects(W.verifyWay02Journey({page,report,record(){},click:async label=>{clicks.push(label);},shot:async name=>{screenshots.push(name);},runId:prior,assertHealthy(){}}),error=>error===original);
 assert.deepEqual(clicks,[],'Install fails before any atlas or departure input');assert.deepEqual(screenshots,[]);assert.equal(installs,1);
 assert.equal(report.way02.status,'FAIL');assert.equal(Object.hasOwn(report.way02,'departureInput'),false);assert.equal(report.way02.lastObservation,null);
 const operation=report.way02.observerTelemetry.operations[0];assert.equal(operation.label,'way02.journey-observer.install');assert.equal(operation.timeoutMs,2000);assert.equal(operation.outcome,'rejected');
 assert.equal(report.way02.observerTelemetry.lifecycle[0].activeOperationId,operation.id);assert.equal(page.eventNames().length,0);
});

/** Actual serialized observer, with a controlled DOM and clock. Installation
 * must not perform a synchronous scan on the atlas RPC; this fixture is not
 * evidence that the historical transport timeout had that cause. */
async function observerStartupFixture(install,{failAt=null,readProfile=()=>JSON.stringify({checkpoint:{id:'fixture'}})}={}){
 const vm=require('node:vm');
 let now=1000,scans=0,graphicsReads=0,next=0,mutations=null,connected=false;
 const listeners=new Map(),frames=new Map(),queue=[],original=Error('fixture setup failure');
 const selector='[aria-label^="Expedition distance"]';
 const hud={label:'Expedition distance 1 meters',isConnected:true,nodeType:1,matches:s=>s===selector,getAttribute:()=>hud.label};
 let selected=hud;
 const document={body:{innerText:''},hidden:false,hasFocus:()=>true,querySelector:s=>{if(s===selector){scans++;return selected;}return null;},querySelectorAll:()=>[]};
 const graphics={submittedAt:100,runId:'fixture',drawCalls:2,triangles:4};
 const window={get madgerForestDiagnostics(){graphicsReads++;return graphics;},madgerActiveRenderer:'pbr',
  addEventListener(type,fn){if(failAt===type)throw original;listeners.set(type,fn);},removeEventListener(type,fn){if(listeners.get(type)===fn)listeners.delete(type);}};
 const context={document,window,performance:{now:()=>now},localStorage:{getItem:readProfile},
  MutationObserver:class {constructor(fn){mutations=fn;}observe(){connected=true;}disconnect(){connected=false;queue.length=0;}takeRecords(){return queue.splice(0);}},
  requestAnimationFrame(fn){if(failAt==='raf')throw original;const id=next++;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id)};
 let observer,error;
 try{observer=await install({evaluateHandle:async fn=>vm.runInNewContext('('+fn.toString()+')()',context)});}catch(e){error=e;}
 return {observer,error,original,hud,queue,listeners,frames,connected:()=>connected,counts:()=>[scans,graphicsReads],setNow:n=>{now=n;},setSelected:n=>{selected=n;},
  frame(){const [id,fn]=frames.entries().next().value;frames.delete(id);fn();},deliver(){mutations(queue.splice(0));}};
}
test('journey observer returns before scanning and preserves conservative first HUD and producer age',async()=>{
 const h=await observerStartupFixture(require('./visible-road-input.cjs').installJourneyObserver);
 assert.equal(h.error,undefined);assert.deepEqual(h.counts(),[0,0]);assert.equal(h.frames.size,1);assert.equal(h.listeners.size,2);assert.equal(h.connected(),true);
 h.setNow(3101);const first=h.observer.read();
 assert.equal(first.hudLabel,'Expedition distance 1 meters');assert.equal(first.hudAt,1000);assert.equal(first.hudVersion,1);
 assert.equal(first.drawAt,100);assert(first.at-first.drawAt>2000);assert(first.at-first.hudAt>2000);
 h.frame();const unchanged=h.observer.read();assert.equal(unchanged.hudAt,first.hudAt);assert.equal(unchanged.drawAt,first.drawAt);assert.equal(unchanged.drawFrames,first.drawFrames);
 h.setNow(3200);h.hud.label='Expedition distance 2 meters';h.queue.push({type:'attributes',target:h.hud});const changed=h.observer.read();
 assert.equal(changed.hudAt,3200);assert.equal(changed.hudVersion,2);
 h.listeners.get('keydown')({code:'ArrowUp',key:'ArrowUp',type:'keydown',eventPhase:0,isTrusted:true,defaultPrevented:true,repeat:false});
 const key=h.observer.read().inputs[0];assert.equal(key.trusted,true);assert.equal(key.prevented,true);assert.equal(key.at,3200);
 h.observer.dispose();h.observer.dispose();assert.equal(h.listeners.size,0);assert.equal(h.frames.size,0);assert.equal(h.connected(),false);
});
test('journey observer setup failures clean up owned listeners and mutation registration',async()=>{
 for(const failAt of ['keydown','keyup','raf']){
  const h=await observerStartupFixture(require('./visible-road-input.cjs').installJourneyObserver,{failAt});
  assert.equal(h.error,h.original);assert.equal(h.connected(),false);assert.equal(h.listeners.size,0);assert.equal(h.frames.size,0);assert.deepEqual(h.counts(),[0,0]);
 }
});
test('deferred initial observer scan drains the first HUD insertion before any animation frame',async()=>{
 const h=await observerStartupFixture(require('./visible-road-input.cjs').installJourneyObserver);
 h.setSelected(null);h.setNow(1100);h.setSelected(h.hud);h.queue.push({type:'childList',addedNodes:[h.hud]});
 const first=h.observer.read();assert.equal(first.hudVersion,1);assert.equal(first.hudLabel,h.hud.label);assert.equal(h.queue.length,0);assert.equal(first.hudAt,1000);
 h.setNow(1200);h.hud.label='Expedition distance 3 meters';h.queue.push({type:'attributes',target:h.hud});h.deliver();
 assert.equal(h.observer.read().hudAt,1200);h.observer.dispose();assert.equal(h.frames.size,0);
});

test('linked-road read projects ordinary identity and binding from exactly one fresh persisted snapshot',async()=>{
 const {installJourneyObserver}=require('./visible-road-input.cjs'),{readWay02Page}=require('./way02-journey-browser.cjs');
 let reads=0,raw;
 const profile=id=>({checkpoint:{id,seed:123,board:'overgrown',courseRevision:2,transitBoard:{id:'way02-raised-causeway',revision:1},route:'main',used:[987]},
  world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,journey:{runId:id,routeId:'WAY-02',from:'latchford',to:'reedbank',transitBoard:{id:'way02-raised-causeway',revision:1}}},history:[]});
 raw=JSON.stringify(profile('first'));
 const h=await observerStartupFixture(installJourneyObserver,{readProfile:()=>{reads++;return raw;}});
 assert.equal(reads,0);assert.equal(h.error,undefined);
 const base=h.observer.read();assert.equal(reads,1);assert.equal(base.runId,'first');assert.equal(Object.hasOwn(base,'binding'),false);
 const oldWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'window',{configurable:true,value:{performance:{timeOrigin:300},madgerForestDiagnostics:null,madgerRenderedExpedition:null}});
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(){reads++;return raw;}}});
 try{
  for(const id of ['first','second','third']){
   raw=JSON.stringify(profile(id));const before=reads,linked=readWay02Page(h.observer,{id:'WAY-02'});
   assert.equal(reads-before,1);assert.equal(linked.runId,id);assert.equal(linked.identity.checkpointId,id);assert.equal(linked.identity.journey.runId,id);
   assert.equal(linked.binding.checkpoint.id,id);assert.equal(linked.binding.journey.runId,id);
   assert.deepEqual(JSON.parse(JSON.stringify(linked.binding.world)),profile(id).world?{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2}:null);
   assert.deepEqual(Object.keys(linked.binding.checkpoint).sort(),['board','courseRevision','id','route','transitBoard']);
   assert(!JSON.stringify(linked).includes('"seed"'));assert(!JSON.stringify(linked).includes('"used"'));
  }
  raw=null;const before=reads,empty=readWay02Page(h.observer,{id:'WAY-04'});assert.equal(reads-before,1);assert.equal(empty.runId,null);
  assert.deepEqual(JSON.parse(JSON.stringify(empty.binding)),{checkpoint:null,journey:null,world:null});
  raw='{';const malformedBefore=reads;assert.throws(()=>readWay02Page(h.observer,{id:'WAY-04'}),/JSON/);assert.equal(reads-malformedBefore,1);
 }finally{
  if(oldWindow)Object.defineProperty(globalThis,'window',oldWindow);else delete globalThis.window;
  if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete globalThis.localStorage;
  h.observer.dispose();
 }
});

test('earned road choice waits through the exact save barrier and rejects alternate or late continuation',async()=>{
 const {waitForChoiceContinuation}=require('./visible-road-input.cjs');
 const current={mode:'fork',runId:'same-run'};
 const setup=(rows,readCost=0)=>{
  let now=0,reads=0;return {clock:{now:()=>now},sample:async()=>{now+=readCost;const row=rows[Math.min(reads++,rows.length-1)];return {runId:'same-run',...(typeof row==='string'?{mode:row}:row)};},wait:async ms=>{now+=ms;},reads:()=>reads};
 };
 const success=setup(['fork','saving','saving','running']);
 assert.equal((await waitForChoiceContinuation(current,success)).mode,'running');assert.equal(success.reads(),4);
 for(const row of ['lost','paused','upgrade','other',{mode:'running',runId:'different'},{mode:'running',error:true}]){
  await assert.rejects(waitForChoiceContinuation(current,setup([row])));
 }
 const pending=setup(['saving'],100);await assert.rejects(waitForChoiceContinuation(current,pending),/did not resume/);
 const late=setup(['running'],2000);await assert.rejects(waitForChoiceContinuation(current,late),/did not resume/);
 const direct=setup(['running']);assert.equal((await waitForChoiceContinuation(current,direct)).mode,'running');assert.equal(direct.reads(),1);
});


 // Execute the actual WAY-01 departure block with mocked transport. This is
 // sequencing evidence, not a substitute for a real browser journey.
 async function simulateWay01Departure(failInstall=false){
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
  const source=fs.readFileSync(path.join(__dirname,'world-journey-browser-smoke.cjs'),'utf8');
  const start=source.indexOf('await walk(target);'),travel="await click('Travel to Latchford');",end=source.indexOf(travel,start);
  assert(start>=0&&end>start,'Missing actual WAY-01 departure block');
  const block=source.slice(start+'await walk(target);'.length,end+travel.length);
  const events=[],original=Error('observer transport deadline'),report={activeTarget:[288,0],checks:[]};
  const click=async label=>{events.push(label);};
  const getByText=label=>({waitFor:async()=>{events.push(label);}});
  const page={getByText,getByRole:()=>({getByText})};
  const owner={install:async()=>{events.push('install');if(failInstall)throw original;}};
  const shot=async label=>{events.push(label);},record=()=>{};
  const run=()=>vm.runInNewContext('(async()=>{'+block+'})()', {click,page,owner,shot,record,report});
  if(failInstall){await assert.rejects(run(),error=>error===original);assert.deepEqual(events,['install']);assert.deepEqual(report.checks,[]);}
  else {await run();assert.deepEqual(events,['install','Interact with East Gate','Departures from The Burrow','02-east-gate-departure','Select Millmere','Follow outward river itinerary','FIRST LEG OF SELECTED ROUTE','Travel to Latchford']);assert.equal(report.checks.length,1);assert.equal(report.activeTarget,null);}
 }
 test('WAY01 installs its observer before opening the departure atlas',()=>simulateWay01Departure());
 test('WAY01 failed observer install cannot open the atlas or depart',()=>simulateWay01Departure(true));

test('visible branch cluster bypass uses one early physical steer, not repeated jumps',()=>{
 const p=createRoadPlanner();
 const first=sample(1000,506,null,{hint:'BARRICADE · JUMP OR BURST · 27m · LEFT/RIGHT OPEN'});
 const second=sample(1500,512,null,{hint:'BARRICADE · JUMP OR BURST · 21m · LEFT/RIGHT OPEN'});
 assert.equal(p.decide(first),null);
 const plan=p.decide(second);
 assert.equal(plan.control,'LEFT');p.dispatched(plan);
 const settled=sample(2000,518,null,{hint:second.hint,hud:{...second.hud,distance:518,lane:-1}});
 assert.equal(p.decide(settled),null);
});
test('barricade bypass preserves the stale observation and missed-window failures',()=>{
 const first=sample(1000,506,null,{hint:'BARRICADE · JUMP OR BURST · 27m · LEFT/RIGHT OPEN'});
 const late=sample(3500,532,null,{hint:'BARRICADE · JUMP OR BURST · 1m · LEFT/RIGHT OPEN'});
 const p=createRoadPlanner();p.decide(first);
 p.decide(sample(3000,526,null,{hint:'BARRICADE · JUMP OR BURST · 7m'})); // ordinary warning retains action timing
 assert.throws(()=>p.decide(late),/Missed visible barricade bypass window/);
 const stale=createRoadPlanner();stale.decide(first);
 assert.throws(()=>stale.decide({...first,roundTripMs:2001}),/stale/);
});


// Archive-derived geometry from Build 63 WAY01: 306m low canopy, 310m
// burrowing with an 11m open-lane barricade, then 317m with only 4m left.
// Fixture clocks and receipts below are controlled test values, not new
// gameplay evidence. The full linked browser must earn its own receipts.
const clusterDuringPose=(at,distance,metres,action,extra={})=>sample(at,distance,null,{
 hint:'BARRICADE · JUMP OR BURST · '+metres+'m · LEFT/RIGHT OPEN',
 hud:{distance,lane:0,action,route:'rootway',score:650},...extra
});
test('WAY01 canopy followed by a barricade can steer before the burrow pose ends',()=>{
 const p=createRoadPlanner();
 assert.equal(p.decide(sample(1000,306,null,{hint:'LOW ROOT CANOPY · BURROW · 4m'})),null);
 assert.equal(p.decide(sample(1300,309,null,{hud:{distance:309,lane:0,action:'burrowing',route:'rootway',score:650}})),null);
 const current=clusterDuringPose(1400,310,11,'burrowing');
 const plan=p.decide(current);
 assert.equal(plan?.control,'LEFT');
 assert.equal(plan.row,321);assert.equal(plan.remainingAdjusted,10.5);
 assert(plan.remainingAdjusted>plan.speed*plan.leadSeconds+.5);
 p.dispatched(plan);
 const next=clusterDuringPose(1450,311,10,'burrowing',{hud:{...current.hud,distance:311,lane:-1}});
 const key=receipt({code:'ArrowLeft',key:'ArrowLeft',at:1410});
 assert.equal(confirmInput(current,next,'LEFT',[key]),true);
 assert.equal(confirmInput(current,next,'LEFT',[{...key,trusted:false}]),false);
 assert.equal(confirmInput(current,{...next,hud:current.hud},'LEFT',[key]),false);
 assert.equal(confirmInput(current,{...next,drawAt:1409},'LEFT',[key]),false);
 assert.equal(p.decide(next),null);
 assert.equal(p.decide(clusterDuringPose(2100,317,4,'running')),null);
});
test('an airborne branch bypass remains lateral and ordinary pose-gated actions stay suppressed',()=>{
 const p=createRoadPlanner();p.decide(sample(1000,306,null));
 const current=clusterDuringPose(1400,310,11,'jumping');
 assert.equal(p.decide(current)?.control,'LEFT');
 for(const action of ['jumping','burrowing']){
  for(const hint of ['LOW ROOT CANOPY · BURROW · 2m','BROKEN TRAIL · JUMP · 2m','BARRICADE · JUMP OR BURST · 2m']){
   const q=createRoadPlanner();q.decide(sample(1000,306,null));
   assert.equal(q.decide(clusterDuringPose(1400,310,2,action,{hint})),null);
  }
  const main=createRoadPlanner();main.decide(sample(1000,306,null));
  assert.equal(main.decide(clusterDuringPose(1400,310,2,action,{hud:{distance:310,lane:0,action,route:'main',score:650}})),null);
 }
});
test('branch steering during a pose still rejects late, stale and foreign observations',()=>{
 const initial=sample(1000,306,null);
 const active=clusterDuringPose(1400,310,11,'burrowing');
 for(const [next,error] of [
  [clusterDuringPose(2100,317,4,'burrowing'),/Missed visible barricade bypass window/],
  [{...active,roundTripMs:2001},/stale/],
  [{...active,runId:'different-run'},/identity changed/],
 ]){
  const p=createRoadPlanner();p.decide(initial);assert.throws(()=>p.decide(next),error);
 }
 const p=createRoadPlanner();p.decide(initial);
 assert.equal(p.decide({...active,hud:{...active.hud,lane:1}}),null);
});


// Actual sparse read sequence from Build 65, CI 52400062136, archive
// 18092519866 (sha256 72fa4325607a3778e15ab2d8e7acae0f7d152a7cced9ca2388d3f02963edf4d9).
// Keep the captured browser/host clocks, visible warning and lane changes.
// The fixture is not a replay of actual game input or evidence of a win.
function build65DepartureSamples(){
 const row=(distance,lane,hint,at,hudAt,drawAt,receivedAt,roundTripMs,hudVersion,drawFrames)=>observation({
  runId:'expedition-1798498127553-3627831378',at,hudAt,drawAt,receivedAt,roundTripMs,hudVersion,drawFrames,
  hud:{distance,lane,action:'running',route:'main',score:250},hint
 });
 return {
  captured:row(64,0,'HIGH ROUTE · CENTRE/RIGHT OPEN · 12m',276841.1,276839.9,276726,624843.495521,120.04186700005084,58,90),
  before:row(65,0,'HIGH ROUTE · CENTRE/RIGHT OPEN · 11m',276955.80000000005,276955,276845.6,624958.063488,102.30153900000732,59,91),
  after:row(69,-1,'BARRICADE · JUMP OR BURST · 7m · CENTRE/RIGHT OPEN',277291,277290.19999999995,277181.5,625293.553073,116.01196200004779,61,94),
  first:row(70,-1,'BARRICADE · JUMP OR BURST · 6m · CENTRE/RIGHT OPEN',277410.80000000005,277409.69999999995,277295,625413.502449,95.2701019999804,62,95),
  late:row(75,-1,'BARRICADE · JUMP OR BURST · 1m · CENTRE/RIGHT OPEN',277879.6,277878.80000000005,277762.80000000005,625881.892238,77.53566499997396,66,99)
 };
}
test('Build 65 first causeway warning retains measured departure pace without a discarded input plan',()=>{
 const {captured,before,after,first,late}=build65DepartureSamples(),inputSeconds=.10798366599995643;
 const old=createRoadPlanner();
 assert.equal(old.decide(first,{inputSeconds}),null);
 assert.throws(()=>old.decide(late,{inputSeconds}),/Missed visible road response window/);
 const planner=createRoadPlanner();
 const key=receipt({code:'ArrowLeft',key:'ArrowLeft',at:277064.30000000005});
 assert.equal(confirmInput(before,after,'LEFT',[key]),true);
 assert.equal(planner.primeMotion(captured),undefined);
 assert.equal(planner.primeMotion(before),undefined);
 assert.equal(planner.primeMotion(after),undefined);
 const plan=planner.decide(first,{inputSeconds});
 assert.equal(plan.control,'JUMP');assert.equal(plan.row,76);
 assert(plan.remainingAdjusted>.5&&plan.remainingAdjusted<=plan.speed*plan.leadSeconds);
 planner.dispatched(plan);
 assert.equal(planner.decide(late,{inputSeconds}),null);
});
test('motion priming fails closed for wrong run, pause, stale proof and backward HUD',()=>{
 const {captured,before,after}=build65DepartureSamples();
 const planner=createRoadPlanner();planner.primeMotion(captured);
 assert.throws(()=>planner.primeMotion({...before,runId:'foreign'}),/identity/);
 assert.throws(()=>planner.primeMotion({...before,mode:'paused'}),/running journey/);
 assert.throws(()=>planner.primeMotion(before,{hostNow:before.receivedAt+2001}),/stale/);
 planner.primeMotion(before);
 assert.throws(()=>planner.primeMotion(captured),/backwards/);
 assert.throws(()=>planner.primeMotion({...after,hudAt:captured.hudAt}),/time moved backwards/);
 planner.primeMotion(after);
});
test('expired motion primes cannot supply an invented approach speed',()=>{
 const planner=createRoadPlanner(),{captured}=build65DepartureSamples();planner.primeMotion(captured);
 const later={...captured,at:captured.at+2000,hudAt:captured.hudAt+2000,drawAt:captured.drawAt+2000,
  receivedAt:captured.receivedAt+2000,hud:{...captured.hud,distance:85},hint:'BROKEN TRAIL · JUMP · 4m'};
 assert.equal(planner.decide(later),null);
});
