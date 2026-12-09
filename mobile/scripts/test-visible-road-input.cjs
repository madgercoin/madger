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
