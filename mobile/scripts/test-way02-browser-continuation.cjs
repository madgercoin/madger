'use strict';
/** Contract fixtures only: these do not claim a browser attempt or a victory. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const W=require('./way02-journey-browser.cjs');
const departureRace=require('./fixtures/way02-departure-ui-race.json');
const pausedReloadRace=require('./fixtures/ci246-way02-paused-reload.json');
const clone=value=>structuredClone(value),board=()=>({...W.BOARD});
const progress=()=>({distance:410.25,x:-2.15,y:0,time:34.75,coins:5,gems:2,hp:2,lives:0,shields:0,keys:0,usedCount:3,used:[20001,20004,20012],heroShards:{snow:1,gorilla:0,bot:0}});
const baseline=()=>({checkpoint:null,checkpointSha256:null,journey:null,world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2},
 local:{stage:4,floor:0,space:'accord',position:[-120,5.2,0],visited:['arrival','list','guide'],visitedRooms:['Passage','Shelter west','Shelter east','Dry store','Guide/wash']},
 priorResult:{id:'earned-way01',won:true,distance:1080,score:9000,coins:12,date:'source-recorded-date'},priorCopies:1,result:null,resultCopies:0,
 coins:22,gems:3,runs:1,heroShards:{snow:1,gorilla:0,bot:0},heroUnlocks:{snow:false,gorilla:false,bot:false},completedIds:['earned-way01']});
const checkpoint=()=>({id:'fresh-way02',board:'overgrown',courseRevision:2,transitBoard:board(),route:'main',mode:'paused',progress:progress()});
const journey=()=>({runId:'fresh-way02',routeId:'WAY-02',from:'latchford',to:'reedbank',transitBoard:board()});
const pausedSave=()=>({...baseline(),checkpoint:checkpoint(),checkpointSha256:'a'.repeat(64),journey:journey()});
const observation=(phase='running')=>({runId:'fresh-way02',mode:phase,focused:true,hidden:false,at:2000,hudAt:1980,hudVersion:5,drawAt:1990,drawFrames:10,receivedAt:5000,roundTripMs:20,
 documentAt:1700000000000,renderer:'pbr',graphics:{drawCalls:42,triangles:80000},hud:{distance:410,lane:-1,action:'running',route:'main',score:800},hint:'WAY-02 · RAISED CAUSEWAY · THE LOWER RIVER BRANCH IS SEPARATE',
 draw:{runId:'fresh-way02',mode:phase,transitBoard:board(),transitProgress:progress(),frameAt:1990,renderedFrames:15,contextGeneration:1,distance_m:410,lane:-1,action:'running',route:'main',score:800},
 renderInfo:{transitBoard:board(),biome:'river',route:'main',terrainMaterial:'causeway-stone',madgerRig:'authored-3d',causeway:{pavementTriangles:700,riverTriangles:2128,surfaceRects:350,stagedReedbankHouses:0}},
 binding:{checkpoint:checkpoint(),journey:journey(),world:baseline().world}});
const arrival=()=>{const b=baseline(),p=progress();return {...b,world:{at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5},
 result:{id:'fresh-way02',won:true,distance:1080,score:6000,coins:p.coins,gems:p.gems},resultCopies:1,coins:b.coins+p.coins,gems:b.gems+p.gems,runs:2,heroShards:{snow:2,gorilla:0,bot:0},completedIds:['earned-way01','fresh-way02']};};

test('actual departure draw cannot outrun the still-visible GO countdown readiness gate',()=>{
 const names=['window','document'],prior=new Map(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 const window={madgerRenderedExpedition:clone(departureRace.lastObservation.draw)},document={body:{innerText:departureRace.visibleCountdownText}};
 try{
  for(const [name,value]of Object.entries({window,document}))Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
  assert.equal(departureRace.lastObservation.mode,'countdown');assert.equal(window.madgerRenderedExpedition.mode,'running');
  assert.equal(W.way02DepartureReady(),false,'The exact observed transition must keep waiting without accepting input');
  document.body.innerText='MADGER / WAY-02 HIGH ROUTE';assert.equal(W.way02DepartureReady(),true);
  for(const patch of [{mode:'countdown'},{mode:'lost'},{mode:'paused'},{transitBoard:{id:'overgrown',revision:1}},{transitBoard:{...board(),revision:2}}]){
   window.madgerRenderedExpedition={...departureRace.lastObservation.draw,...patch};assert.equal(W.way02DepartureReady(),false);
  }
  window.madgerRenderedExpedition=null;assert.equal(W.way02DepartureReady(),false);
 }finally{for(const name of names){const value=prior.get(name);if(value)Object.defineProperty(globalThis,name,value);else delete globalThis[name];}}
});

test('continuation requires the genuinely completed original road and all five Latchford rooms',()=>{
 assert.equal(W.validateBaseline(baseline(),'earned-way01').local.stage,4);
 for(const patch of [{world:{...baseline().world,at:'burrow'}},{world:{...baseline().world,gameDays:3}},{checkpoint:{id:'unfinished'}},{journey:journey()},
  {priorResult:{id:'other',won:true,distance:1080}},{priorResult:{...baseline().priorResult,won:false}},{priorCopies:2},{local:{...baseline().local,stage:3}},{local:{...baseline().local,visitedRooms:['Passage']}},
  {world:{...baseline().world,completed:['WAY-01','WAY-02']}},{completedIds:[]}])assert.throws(()=>W.validateBaseline({...baseline(),...patch},'earned-way01'));
});
test('same descriptor in only one half cannot attest an active saved WAY-02',()=>{
 W.validateBinding(observation().binding,'fresh-way02');
 for(const mutate of [b=>delete b.checkpoint.transitBoard,b=>delete b.journey.transitBoard,b=>b.checkpoint.transitBoard.revision=2,b=>b.journey.transitBoard.id='causeway',
  b=>b.checkpoint.courseRevision=1,b=>b.checkpoint.board='classic',b=>b.checkpoint.route='causeway',b=>b.checkpoint.id='other',b=>b.journey.runId='other',
  b=>b.journey.routeId='WAY-04',b=>b.journey.from='reedbank',b=>b.journey.to='latchford']){const b=clone(observation().binding);mutate(b);assert.throws(()=>W.validateBinding(b,'fresh-way02'));}
});
test('actual post-draw ID, board, geometry and monotonic timestamp bind the visible current run',()=>{
 assert.equal(W.validateWay02Observation(observation(),'fresh-way02').draw.transitProgress.distance,410.25);
 for(const patch of [{runId:'old-run'},{mode:'paused'},{mode:'lost'},{transitBoard:{id:'causeway',revision:1}},{transitBoard:{...board(),revision:2}},
  {frameAt:-1},{frameAt:2001},{frameAt:0},{renderedFrames:0},{renderedFrames:1.5},{contextGeneration:0},{distance_m:409},{route:'causeway'},{action:'flying'},{lane:3}]){
  assert.throws(()=>W.validateWay02Observation({...observation(),draw:{...observation().draw,...patch}},'fresh-way02'));
 }
 for(const patch of [{transitBoard:undefined},{biome:'forest'},{route:'ridge'},{terrainMaterial:'dirt'},{madgerRig:'fallback'},{causeway:{pavementTriangles:0,riverTriangles:2128}}])assert.throws(()=>W.validateWay02Observation({...observation(),renderInfo:{...observation().renderInfo,...patch}},'fresh-way02'));
 for(const patch of [{hidden:true},{focused:false},{roundTripMs:2100},{documentAt:0},{runId:'saved-other'},{mode:'paused'}])assert.throws(()=>W.validateWay02Observation({...observation(),...patch},'fresh-way02'));
 assert.throws(()=>W.validateWay02Observation(observation(),'fresh-way02',{hostNow:7000}));
});
test('earned-state proof rejects truncation, duplicate items and unbounded or concealed fields',()=>{
 W.validateProgress(progress());
 for(const patch of [{usedCount:4},{used:[20001,20001,20012]},{used:[-1,20004,20012]},{used:Array.from({length:257},(_,i)=>i),usedCount:257},
  {distance:1080.1},{distance:NaN},{x:3},{y:-1},{time:Infinity},{coins:-1},{gems:.5},{hp:4},{heroShards:{snow:1,gorilla:0,bot:Infinity}},{seed:123}])assert.throws(()=>W.validateProgress({...progress(),...patch}));
});
test('the freshly observed intentional pause must match the durable exact earned/position record',()=>{
 const o=observation('paused'),s=pausedSave();W.validatePausedSave(o,s,baseline());
 for(const mutate of [s=>s.checkpoint.mode='running',s=>s.checkpointSha256=null,s=>s.checkpoint.progress.x+=1e-12,s=>s.checkpoint.progress.distance+=.001,
  s=>s.checkpoint.progress.used.reverse(),s=>s.checkpoint.progress.heroShards.snow++,s=>s.coins++,s=>s.gems++,s=>s.runs++,s=>s.local.position[0]+=.01,
  s=>s.priorCopies=2,s=>s.checkpoint.progress.usedCount=256]){const copy=clone(s);mutate(copy);assert.throws(()=>W.validatePausedSave(o,copy,baseline()));}
 assert.throws(()=>W.validatePausedSave(observation(),s,baseline()));
});
test('cold recovery requires a new document and exact checkpoint digest plus actual rendered state',()=>{
 const before={observation:observation('paused'),saved:pausedSave()},after=clone(before);after.observation.documentAt+=2000;
 W.validateColdRestore(before,after,baseline());
 for(const mutate of [p=>p.observation.documentAt=before.observation.documentAt,p=>p.saved.checkpointSha256='b'.repeat(64),
  p=>p.observation.draw.transitProgress.x+=1e-12,p=>p.observation.draw.transitProgress.used.reverse(),p=>p.observation.draw.lane=0,p=>p.observation.draw.score++,
  p=>p.observation.runId='replacement',p=>p.saved.checkpoint.transitBoard.revision=2]){const copy=clone(after);mutate(copy);assert.throws(()=>W.validateColdRestore(before,copy,baseline()));}
});
test('actual WAY-02 victory banks only its earned rewards and exact Reedbank progression',()=>{
 const earned={...progress(),distance:1080};W.validateWay02Arrival(arrival(),'fresh-way02',baseline(),earned);
 for(const patch of [{checkpoint:checkpoint()},{journey:journey()},{result:{...arrival().result,won:false}},{result:{...arrival().result,id:'other'}},{resultCopies:2},
  {world:{...arrival().world,at:'latchford'}},{world:{...arrival().world,gameDays:8}},{world:{...arrival().world,visited:['burrow','reedbank']}},
  {world:{...arrival().world,completed:['WAY-02']}},{coins:arrival().coins+5},{gems:arrival().gems+2},{runs:3},{completedIds:['earned-way01','fresh-way02','fresh-way02']},
  {heroShards:{snow:3,gorilla:0,bot:0}},{local:{...baseline().local,stage:0}},{priorCopies:2}])assert.throws(()=>W.validateWay02Arrival({...arrival(),...patch},'fresh-way02',baseline(),earned));
 assert.throws(()=>W.validateWay02Arrival(arrival(),'fresh-way02',baseline(),progress()));
});
test('the opaque saved-checkpoint digest proves hidden seed identity without exposing it to policy',async()=>{
 const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),cp={...checkpoint(),...progress(),seed:123456789};delete cp.progress;
 const raw={...baseline(),checkpoint:cp,world:{...baseline().world,journey:journey(),settlements:{latchford:baseline().local}},history:[baseline().priorResult]};
 let writes=0;Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>JSON.stringify(raw),setItem(){writes++;throw Error('Forbidden write');}}});
 try{const first=await W.readWay02SavedProof({priorRunId:'earned-way01',runId:'fresh-way02'});assert.match(first.checkpointSha256,/^[a-f0-9]{64}$/);assert(!JSON.stringify(first).includes('123456789'));assert.equal(Object.hasOwn(first.checkpoint,'seed'),false);assert.deepEqual(first.checkpoint.progress,progress());
  raw.checkpoint.seed++;const changed=await W.readWay02SavedProof({priorRunId:'earned-way01',runId:'fresh-way02'});assert.notEqual(changed.checkpointSha256,first.checkpointSha256);assert.deepEqual(changed.checkpoint,first.checkpoint);assert.equal(writes,0);
 }finally{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage;}
});
function withPerformancePage(run){
 const names=['window','document','performance','requestAnimationFrame','cancelAnimationFrame'],original=new Map(names.map(n=>[n,Object.getOwnPropertyDescriptor(globalThis,n)]));
 let now=1000,id=0,focused=true;const callbacks=new Map(),window={performance:{now:()=>now,timeOrigin:1700000000000},madgerRenderedExpedition:null,madgerForestDiagnostics:null},document={hidden:false,hasFocus:()=>focused};
 const replacements={window,document,performance:{now:()=>now,timeOrigin:1700000000000},requestAnimationFrame:fn=>{callbacks.set(++id,fn);return id;},cancelAnimationFrame:key=>callbacks.delete(key)};
 try{for(const name of names)Object.defineProperty(globalThis,name,{configurable:true,writable:true,value:replacements[name]});
  const observer=W.installWay02PerformanceObserver('fresh-way02');
  const frame=(number,at,drawPatch={},graphicsPatch={})=>{now=at;window.madgerRenderedExpedition=Object.freeze({...observation().draw,frameAt:at,renderedFrames:number,...drawPatch});window.madgerForestDiagnostics=Object.freeze({runId:'fresh-way02',submittedAt:at-1,transitBoard:board(),biome:'river',drawCalls:42,triangles:80000,resolutionScale:.8,scanCpuMs:1,webglSubmitMs:2,...graphicsPatch});const [key,fn]=callbacks.entries().next().value;callbacks.delete(key);fn();};
  run({observer,frame,window,document,focus:v=>{focused=v;},callbacks});observer.dispose();
 }finally{for(const name of names){const d=original.get(name);if(d)Object.defineProperty(globalThis,name,d);else delete globalThis[name];}}
}
test('per-document foreground timing observes real draw markers with bounded raw retention',()=>withPerformancePage(({observer,frame})=>{
 for(let i=0;i<605;i++)frame(i+1,1000+i*16);
 const p=observer.read();assert.equal(p.observedSamples,605);assert.equal(p.rawSampleLimit,600);assert.equal(p.rawSamples.length,600);assert.equal(p.rawSamplesDiscarded,5);assert.equal(p.first.renderedFrames,1);assert.equal(p.last.renderedFrames,605);
 assert.equal(p.first.submittedAt,p.first.frameAt-1);assert.equal(p.last.submittedAt,p.last.frameAt-1);assert.equal(p.observedSpanMs,604*16);assert.deepEqual(p.observedDrawIntervals,{count:604,min:16,max:16,mean:16});assert.equal(p.metrics.drawCalls.mean,42);assert.match(p.scope,/not presented GPU frames/);assert.match(p.spanMeaning,/not active rendering time/);
}));
test('timing excludes pause, another run/context, hidden windows and malformed graphics without inventing FPS',()=>withPerformancePage(({observer,frame,document,focus})=>{
 frame(1,1000);frame(2,1016,{runId:'other'});frame(3,1032,{mode:'paused'});document.hidden=true;frame(4,1048);document.hidden=false;
 focus(false);frame(5,1064);focus(true);frame(6,1080,{contextGeneration:2});frame(7,1096,{}, {drawCalls:0});frame(8,1112,{frameAt:4000});frame(9,1128);
 const p=observer.read();assert.equal(p.observedSamples,2);assert.deepEqual(p.excludedObservations,{identity:2,inactive:2,invalid:3});assert.equal(p.unobservedSnapshotFrameNumbers,7);assert.equal(p.observedDrawIntervals.max,128);
}));
test('an unchanged draw is counted once and observer disposal cancels only its own callback',()=>withPerformancePage(({observer,frame,window,callbacks})=>{
 frame(1,1000);const same=window.madgerRenderedExpedition;const [key,fn]=callbacks.entries().next().value;callbacks.delete(key);fn();assert.equal(window.madgerRenderedExpedition,same);assert.equal(observer.read().observedSamples,1);
 observer.dispose();observer.dispose();assert.equal(callbacks.size,0);
}));
test('required travel timing cannot pass with an empty, single-document or wrong-run performance record',()=>{
 const session=documentAt=>({runId:'fresh-way02',documentAt,observedSamples:2,observedSpanMs:16,first:{frameAt:10},last:{frameAt:26},metrics:{drawCalls:{min:40},triangles:{min:80000}},rawSamples:[{},{}]});
 const good=[session(1000),session(2000)];W.validatePerformanceSessions(good,'fresh-way02',1000,2000);
 for(const bad of [[],[good[0]],[good[0],good[0]],[good[0],{...good[1],runId:'other'}],[good[0],{...good[1],observedSamples:0}],[good[0],{...good[1],observedSpanMs:0}],
  [good[0],{...good[1],rawSamples:Array(601).fill({})}],[good[0],{...good[1],metrics:{drawCalls:{min:0},triangles:{min:80000}}}]])assert.throws(()=>W.validatePerformanceSessions(bad,'fresh-way02',1000,2000));
});
test('actual metrics cleanup bounds a non-returning handle disposal and retains already-read evidence',async()=>{
 const vm=require('node:vm'),ts=require('typescript'),{observeWithDeadline}=require('./visible-road-input.cjs');
 const source=fs.readFileSync(path.join(__dirname,'way02-journey-browser.cjs'),'utf8'),parsed=ts.createSourceFile('helper.cjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const fn=parsed.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='verifyWay02Journey');
 const declaration=fn.body.statements.filter(ts.isVariableStatement).flatMap(n=>[...n.declarationList.declarations]).find(d=>d.name.getText(parsed)==='remove');assert(declaration);
 let reads=0,disposals=0;const stats={observedSamples:123},labels=[];
 const env={exports:{},removeWay02Observers:W.removeWay02Observers,spec:W.WAY02,metrics:{async evaluate(){reads++;return stats;},dispose(){disposals++;return new Promise(()=>{});}},observer:null,result:{performanceSessions:[]},record(){},telemetry:{observe(label,operation){labels.push(label);return observeWithDeadline(operation,20);}}};
 vm.runInNewContext('exports.remove='+declaration.initializer.getText(parsed),env);
 const outcome=await Promise.race([env.exports.remove().then(()=>({done:true}),error=>({error})),new Promise(resolve=>setTimeout(()=>resolve({stranded:true}),100))]);
 assert.equal(outcome.stranded,undefined,'A handle disposal stranded outer failure/browser cleanup');assert.match(String(outcome.error),/did not return within 20 ms/);
 assert.equal(reads,1);assert.equal(disposals,1);assert.equal(env.metrics,null);assert.deepEqual(env.result.performanceSessions,[stats]);
 assert.deepEqual(labels,['way02.performance-observer.read-dispose','way02.performance-observer.release']);
});
test('the opt-in driver retains original scopes and proof order before it can report WAY-02 success',()=>{
 const source=fs.readFileSync(path.join(__dirname,'world-journey-browser-smoke.cjs'),'utf8');
 assert.match(source,/const exploreLatchford=process\.env\.MADGER_LATCHFORD_EXPLORE==='1'\|\|continueWay02/);
 const original=source.indexOf("'No visible road hazard input was actually exercised'"),helper=source.indexOf('await verifyWay02Journey('),gate=source.indexOf("assert.equal(report.way02?.status,'PASS'"),pass=source.indexOf("report.status='PASS'");
 assert(original>0&&helper>original&&gate>helper&&pass>gate,'Optional continuation bypassed original or supplemental required proofs');
 assert(source.includes('journeyDeadline=journeyBegan+180000'),'Original WAY-01 deadline changed');
});

/** Execute the production reload sequence with a one-shot paused draw. Only
 * the recorded draw/sampling/RPC times are CI evidence. DOM/dialog scheduling
 * here is a synthetic startup model, not a reconstruction of unlogged timings.
 */
async function exercisePausedReload({lateReadyMs=0,readyDelayMs=0}={}){
 const vm=require('node:vm'),ts=require('typescript');
 const source=fs.readFileSync(path.join(__dirname,'way02-journey-browser.cjs'),'utf8'),parsed=ts.createSourceFile('helper.cjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 let statements;
 const visit=node=>{if(ts.isBlock(node)&&node.statements.some(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(parsed)==='restored'))){
  const rows=[...node.statements],start=rows.findIndex(s=>s.getText(parsed).includes('await page.reload(')),end=rows.findIndex(s=>ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(parsed)==='restored'));
  assert(start>=0&&end>start);statements=rows.slice(start,end+1).map(s=>s.getText(parsed)).join('\n');
 }ts.forEachChild(node,visit);};visit(parsed);assert(statements,'Missing actual cold-reload sequence');
 const trace=pausedReloadRace.restoredLastObservation,drawAt=trace.draw.frameAt,events=[];
 let now=0,installedAt=null,draw=null;
 const env={runId:'fresh-way02',window:{},page:{
  async reload(options){assert.equal(options.timeout,90000);events.push('reload:'+options.waitUntil);
   // An unrelated network tail may outlast the sole completed paused draw.
   now=options.waitUntil==='networkidle'?trace.at:100;
   assert(['networkidle','domcontentloaded'].includes(options.waitUntil));
  },
  getByText(text,options){assert.equal(text,'Your run is safe.');assert.equal(options.exact,true);return {async waitFor(options){assert.equal(options.timeout,90000);events.push('dialog');now=Math.max(now,drawAt-200);}};},
  async waitForFunction(predicate,id,options){assert.equal(id,'fresh-way02');assert.equal(options.timeout,90000);events.push('draw-ready');now=Math.max(now,drawAt)+lateReadyMs;
   draw=Object.freeze({...observation('paused').draw,frameAt:drawAt,renderedFrames:1,contextGeneration:1});env.window.madgerRenderedExpedition=draw;env.window.madgerActiveRenderer='pbr';assert.equal(predicate(id),true);
  },
 },async install(){events.push('install');installedAt=now;},
 async confirmedPause(){events.push('confirmed-pause');assert.notEqual(installedAt,null);
  // The browser and host clocks remain independent; the synthetic gate may
  // become enabled later, but the one actual completed draw never changes.
  const clock={now:()=>trace.receivedAt+now};
  return W.waitForLinkedRoadPause({runId:'fresh-way02',clock,
   sample:async()=>{events.push('sample');return {...observation('paused'),at:now,hudAt:now,drawAt:now,receivedAt:clock.now(),roundTripMs:trace.roundTripMs,documentAt:trace.documentAt,draw,
    buttons:[{label:'Resume expedition',enabled:now>=drawAt+readyDelayMs}]};},
   wait:async ms=>{assert(ms>0&&ms<=20);now+=ms;}});
 },async save(){events.push('save');return pausedSave();}};
 const outcome=await vm.runInNewContext('(async()=>{'+statements+';return {restored,restoredSave};})()',env);
 return {events,installedAt,drawAt,...outcome};
}
test('cold reload observes the one-shot paused draw before an unrelated network tail can age it out',async()=>{
 const result=await exercisePausedReload();assert(result.installedAt<result.drawAt,'Read-only observers must be ready before the sole draw');
 assert.deepEqual(result.events,['reload:domcontentloaded','install','dialog','draw-ready','confirmed-pause','sample','save']);
 assert.equal(result.restored.draw.frameAt,pausedReloadRace.restoredLastObservation.draw.frameAt,'Observation must not refresh the production timestamp');
 assert.equal(result.restored.draw.renderedFrames,1,'A forced replacement draw cannot substitute for prompt observation');
 assert.equal(pausedReloadRace.restoredDrawAgePlusTransportMs,pausedReloadRace.restoredLastObservation.at-pausedReloadRace.restoredLastObservation.draw.frameAt+pausedReloadRace.restoredLastObservation.roundTripMs);
 assert(pausedReloadRace.restoredDrawAgePlusTransportMs>2000);
});
test('prompt observer setup still rejects a completed paused draw that actually becomes stale',async()=>{
 await assert.rejects(exercisePausedReload({lateReadyMs:2001}),/Actual completed draw is stale/);
});
test('cold reload waits for a delayed enabled recovery control without refreshing the only draw',async()=>{
 const result=await exercisePausedReload({readyDelayMs:60});assert.equal(result.events.filter(e=>e==='sample').length,4);
 assert.equal(result.restored.draw.frameAt,pausedReloadRace.restoredLastObservation.draw.frameAt);assert.equal(result.restored.draw.renderedFrames,1);
 await assert.rejects(exercisePausedReload({readyDelayMs:2000}),/within 2000 ms/);
});


/** CI247 retained the old paused HUD timestamp and a later running brief, but
 * not the final raw HUD timestamp. The pending/fresh live records below are
 * explicit synthetic scheduling fixtures, never reconstructed gameplay proof. */
async function exerciseResumeHandshake({neverAdvance=false,extraReceipt=false,lateRead=false,mutateSample=()=>{},mutateReceipt=()=>{},lateReceipt=false,lateCleanup=false,cleanupFailure=false,listenerFailure=false,clickFailure=false}={}){
 const vm=require('node:vm'),ts=require('typescript'),trace=require('./fixtures/ci247-way02-resume-hud.json');
 const source=fs.readFileSync(path.join(__dirname,'way02-journey-browser.cjs'),'utf8'),parsed=ts.createSourceFile('helper.cjs',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
 const fn=parsed.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='verifyWay02Journey');
 let statements;const visit=node=>{if(ts.isBlock(node)){const rows=[...node.statements],start=rows.findIndex(s=>s.getText(parsed).startsWith('result.reload.resumeInput='));
  if(start>=0){const end=rows.findIndex((s,i)=>i>=start&&ts.isVariableStatement(s)&&s.declarationList.declarations.some(d=>d.name.getText(parsed)==='resumed'));assert(end>=start);statements=rows.slice(start,end+1).map(s=>s.getText(parsed)).join('\n');}}
  ts.forEachChild(node,visit);};visit(fn);assert(statements,'Missing production one-click resume flow');
 const paused=clone(trace.restoredPausedObservation),initial=JSON.stringify(paused),events=[];
 let now=paused.at+20,clickAt=null,clicks=0,reads=0,disposed=0,step=0;
 const clock={now:()=>now},runId=paused.runId;
 const sample=async options=>{
  assert.equal(options?.afterFrame,true,'Resume must observe inside a real animation callback');
  step++;now=step===1?trace.resumedLastBrief.at:now+(lateRead?2100:70);
  const fresh=step>1&&!neverAdvance,o=clone(paused);
  Object.assign(o,{at:now,receivedAt:now,roundTripMs:0,mode:'running',drawAt:now-10,drawFrames:step+2,
   hudAt:fresh?now-20:paused.hudAt,hudVersion:fresh?paused.hudVersion+1:paused.hudVersion});
  o.hud={...paused.hud,distance:fresh?363:362};o.hudLabel='Expedition distance '+o.hud.distance+' meters; lane -1; running; route main';
  o.draw={...paused.draw,mode:'running',frameAt:now-10,renderedFrames:step+2,distance_m:o.hud.distance,
   transitProgress:{...paused.draw.transitProgress,distance:fresh?363.1:362.7}};
  mutateSample(o,{step,paused,clickAt,now});
  return o;
 };
 const page={
  async evaluateHandle(install){assert.equal(install,W.installWay02ResumeReceipt);events.push('install-read-only-click-observer');
   const listener={read(){reads++;const receipt={count:clicks+(extraReceipt?1:0),clicks:clicks?[{label:'Resume expedition',trusted:true,at:clickAt,
    documentAt:paused.documentAt,runId,mode:'paused',contextGeneration:paused.draw.contextGeneration,renderedFrames:paused.draw.renderedFrames}]:[]};
    mutateReceipt(receipt,{reads,paused});if(lateReceipt&&reads===2)now+=2001;return receipt;},dispose(){events.push('dispose-listener');if(lateCleanup)now+=2001;if(listenerFailure)throw Error('Synthetic listener removal failure');}};
   return {async evaluate(fn){return fn(listener);},async dispose(){disposed++;if(cleanupFailure)throw Error('Synthetic cleanup failure');}};
  },
  getByRole(role,options){assert.equal(role,'button');assert.deepEqual({...options},{name:'Resume expedition',exact:true});return {last(){return {async click(options){assert.equal(options.timeout,10000);clicks++;clickAt=now+=60;events.push('trusted-click');if(clickFailure)throw Error('Synthetic original click failure');}};}};},
  async waitForTimeout(ms){assert(ms>=0&&ms<=20);now+=ms;}
 };
 const env={performance:clock,spec:W.WAY02,sample,assert,validateWay02Observation:W.validateWay02Observation,page,runId,restored:paused,
  result:{reload:{}},record(){},resumeWay02Journey:options=>W.resumeWay02Journey({...options,clock})};
 let resumed;try{resumed=await vm.runInNewContext('(async()=>{'+statements+';return resumed;})()',env);}
 catch(error){error.resumeExercise={clicks,reads,disposed,step,events,entry:env.result.reload.resumeInput};throw error;}
 assert.equal(JSON.stringify(paused),initial,'The previously validated paused baseline must stay immutable');
 return {resumed,clicks,reads,disposed,step,events,entry:env.result.reload.resumeInput};
}
test('resume waits for a real HUD mutation after one click instead of accepting the first running draw',async()=>{
 const result=await exerciseResumeHandshake();assert.equal(result.clicks,1);assert.equal(result.resumed.hud.distance,363);
 assert(result.step>=2,'The old still-paused HUD must not attest resumed input readiness');assert.equal(result.disposed,1);
 assert.equal(result.events[0],'install-read-only-click-observer');assert.equal(result.events[1],'trusted-click');
 assert.equal(result.entry.status,'PASS');assert(result.entry.responseElapsedUpperMs<=2000);
 assert.equal(result.entry.observations[0].hudAt,require('./fixtures/ci247-way02-resume-hud.json').restoredPausedObservation.hudAt,'The old paused timestamp must remain in retained evidence');
 assert(result.entry.after.hudAt>result.entry.receipt.clicks[0].at);assert(result.entry.after.draw.frameAt>=result.entry.after.hudAt);
});

test('resume never retries its click or accepts an unchanged, pre-click or undrawn HUD',async()=>{
 for(const options of [
  {neverAdvance:true},{mutateSample:(o,{clickAt})=>{o.hudAt=clickAt-1;}},
  {mutateSample:(o,{step})=>{if(step>1)o.draw.frameAt=o.hudAt-1;}},
  {mutateSample:(o,{paused})=>{o.draw.renderedFrames=paused.draw.renderedFrames;}},
 ])await assert.rejects(exerciseResumeHandshake(options),error=>{
  assert.match(String(error),/within 2000 ms|stale relative to its actual trusted click|cleanup exceeded its existing response deadline/);
  assert.equal(error.resumeExercise.clicks,1);assert.equal(error.resumeExercise.disposed,1);assert.equal(error.resumeExercise.entry.status,'FAIL');return true;
 });
});
test('late samples, receipt reads and cleanup cannot extend the original resume deadline',async()=>{
 for(const options of [{lateRead:true},{lateReceipt:true},{lateCleanup:true}])await assert.rejects(exerciseResumeHandshake(options),error=>{
  assert.match(String(error),/within 2000 ms|stale relative to its actual trusted click|cleanup exceeded its existing response deadline/);
  assert.equal(error.resumeExercise.clicks,1);assert.equal(error.resumeExercise.disposed,1);return true;
 });
});
test('resume receipts must be unique, trusted and bound to the same paused document/run/context',async()=>{
 const patches=[r=>r.count=0,r=>r.clicks=[],r=>r.clicks.push({...r.clicks[0]}),r=>r.clicks[0].trusted=false,
  r=>r.clicks[0].label='Pause expedition',r=>r.clicks[0].at=0,r=>r.clicks[0].at=NaN,r=>r.clicks[0].documentAt++,
  r=>r.clicks[0].runId='other',r=>r.clicks[0].mode='running',r=>r.clicks[0].contextGeneration++,r=>r.clicks[0].renderedFrames=0];
 for(const mutateReceipt of patches)await assert.rejects(exerciseResumeHandshake({mutateReceipt}),error=>{
  assert.match(String(error),/Resume/);assert.equal(error.resumeExercise.step,0);assert.equal(error.resumeExercise.clicks,1);assert.equal(error.resumeExercise.disposed,1);return true;
 });
 await assert.rejects(exerciseResumeHandshake({extraReceipt:true}),/exactly one observed click/);
 await assert.rejects(exerciseResumeHandshake({mutateReceipt:(r,{reads})=>{if(reads===2){r.count++;r.clicks.push({...r.clicks[0]});}}}),/exactly one observed click/);
});
test('pending resume cannot change identity/focus/binding and accepted data retains full freshness checks',async()=>{
 const patches=[o=>o.runId='other',o=>o.documentAt++,o=>o.focused=false,o=>o.hidden=true,o=>o.mode='lost',o=>o.draw.mode='lost',
  o=>o.draw.runId='other',o=>o.draw.contextGeneration++,o=>o.draw.transitBoard.revision++,o=>o.binding.journey.runId='other',
  o=>o.roundTripMs=2001,o=>o.at=Infinity,o=>o.receivedAt=Infinity,o=>o.hudVersion=0,
  o=>o.renderer='fallback',o=>o.graphics.triangles=0,o=>o.drawAt=o.at-2001,o=>o.hudAt=o.at+1,o=>o.renderInfo.terrainMaterial='dirt'];
 for(const patch of patches)await assert.rejects(exerciseResumeHandshake({mutateSample:(o,{step})=>{if(step===2)patch(o);}}),error=>{
  assert.equal(error.resumeExercise.clicks,1);assert.equal(error.resumeExercise.disposed,1);return true;
 });
});
test('read-only resume cleanup retains the original failure and prevents a cleanup error from passing',async()=>{
 await assert.rejects(exerciseResumeHandshake({clickFailure:true,cleanupFailure:true}),error=>{
  assert.match(String(error),/original click failure/);assert.match(error.resumeExercise.entry.cleanupError,/cleanup failure/);
  assert.equal(error.resumeExercise.clicks,1);assert.equal(error.resumeExercise.disposed,1);return true;
 });
 await assert.rejects(exerciseResumeHandshake({cleanupFailure:true}),/Synthetic cleanup failure/);
 await assert.rejects(exerciseResumeHandshake({listenerFailure:true}),error=>{
  assert.match(String(error),/listener removal failure/);assert.equal(error.resumeExercise.disposed,1,'Failed listener removal must still release the handle');return true;
 });
 await assert.rejects(exerciseResumeHandshake({clickFailure:true,listenerFailure:true,cleanupFailure:true}),error=>{
  assert.match(String(error),/original click failure/);assert.equal(error.resumeExercise.entry.cleanupErrors.length,2);assert.equal(error.resumeExercise.disposed,1);return true;
 });
});
test('capture-phase resume observer copies bounded primitive receipts without mutating the page',()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),events=[],listeners=new Map();let now=4100;
 const draw=Object.freeze({runId:'actual-run',mode:'paused',contextGeneration:2,renderedFrames:4});
 const window={performance:{now:()=>now,timeOrigin:1700000000000},madgerRenderedExpedition:draw,
  addEventListener(type,fn,capture){assert.equal(type,'click');assert.equal(capture,true);events.push('listen');listeners.set(type,fn);},
  removeEventListener(type,fn,capture){assert.equal(type,'click');assert.equal(capture,true);assert.equal(fn,listeners.get(type));events.push('remove');listeners.delete(type);}};
 const forbidden=()=>{throw Error('Read-only observer attempted to change event delivery');};
 const event=(label,trusted)=>({target:{closest(selector){assert.equal(selector,'[role="button"],button');return {getAttribute:key=>{assert.equal(key,'aria-label');return label;}};}},
  isTrusted:trusted,preventDefault:forbidden,stopPropagation:forbidden});
 try{Object.defineProperty(globalThis,'window',{configurable:true,value:window});const observer=W.installWay02ResumeReceipt(),dispatch=()=>listeners.get('click');
  dispatch()(event('Pause expedition',true));dispatch()({target:null});assert.deepEqual(observer.read(),{count:0,clicks:[]});
  dispatch()(event('Resume expedition',false));now++;dispatch()(event('Resume expedition',true));
  const snapshot=observer.read();assert.equal(snapshot.count,2);assert.equal(snapshot.clicks[0].trusted,false);assert.equal(snapshot.clicks[1].trusted,true);
  assert.deepEqual(snapshot.clicks[1],{label:'Resume expedition',trusted:true,at:4101,documentAt:1700000000000,runId:'actual-run',mode:'paused',contextGeneration:2,renderedFrames:4});
  snapshot.clicks[0].at=-1;assert.equal(observer.read().clicks[0].at,4100,'A caller cannot rewrite retained click evidence');
  for(let i=0;i<100;i++)dispatch()(event('Resume expedition',true));assert.equal(observer.read().count,3);assert.equal(observer.read().clicks.length,2);
  assert.equal(window.madgerRenderedExpedition,draw);observer.dispose();observer.dispose();assert.deepEqual(events,['listen','remove']);assert.equal(listeners.size,0);
 }finally{if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;}
});

// WAY04 extends the existing proof contract, not a synthetic gameplay pass.
const canalObservation=(phase='running')=>{
 const o=observation(phase),board=()=>({...W.WAY04_BOARD});
 o.draw.transitBoard=board();o.binding.checkpoint.transitBoard=board();
 o.binding.journey={...o.binding.journey,routeId:'WAY-04',to:'millmere',transitBoard:board()};
 o.renderInfo={...o.renderInfo,transitBoard:board(),biome:'service-road',terrainMaterial:'canal-earth-gravel',causeway:null,canalRoad:{roadTriangles:200,surfaceRects:100,roadDrawGroups:2,channelTriangles:80},runId:o.runId,submittedAt:o.drawAt};
 return o;
};
test('WAY04 is distinguished from the causeway and rejects foreign geometry or saved route bindings',()=>{
 const o=canalObservation();W.validateWay02Observation(o,'fresh-way02',{spec:W.WAY04});
 assert.throws(()=>W.validateWay02Observation(o,'fresh-way02'));
 for(const mutate of [x=>x.binding.journey.to='reedbank',x=>x.binding.journey.routeId='WAY-02',x=>x.binding.checkpoint.transitBoard.revision=2,x=>x.renderInfo.canalRoad.roadTriangles=0,x=>x.renderInfo.canalRoad.surfaceRects=0,x=>x.renderInfo.canalRoad.roadDrawGroups=3,x=>x.renderInfo.causeway={},x=>x.renderInfo.biome='river',x=>x.draw.frameAt=0]){
  const bad=clone(o);mutate(bad);assert.throws(()=>W.validateWay02Observation(bad,'fresh-way02',{spec:W.WAY04}));
 }
});
test('WAY04 requires the exact channel extent and current producer receipt at the rendered pose',()=>{
 // Independent boundary fixtures: partial, full and absent service channel.
 // HUD may lag the completed draw, so keep it deliberately unchanged.
 for(const [distance,triangles] of [[0,0],[78,0],[84,4],[180,68],[198,80],[410.25,80],[492,80],[498,76],[600,8],[606,4],[612,0],[1080,0]]){
  const o=canalObservation();o.draw.transitProgress.distance=distance;o.draw.distance_m=Math.floor(distance);
  o.renderInfo.canalRoad.channelTriangles=triangles;
  W.validateWay02Observation(o,'fresh-way02',{spec:W.WAY04});
  for(const value of [undefined,null,-1,triangles+1,triangles===0?80:0,triangles===80?84:80,'80']){
   if(value===triangles)continue;
   const bad=clone(o);bad.renderInfo.canalRoad.channelTriangles=value;
   assert.throws(()=>W.validateWay02Observation(bad,'fresh-way02',{spec:W.WAY04}),/Actual canal channel geometry/);
  }
 }
 const o=canalObservation();
 for(const mutate of [x=>delete x.renderInfo.runId,x=>x.renderInfo.runId='retired',x=>delete x.renderInfo.submittedAt,x=>x.renderInfo.submittedAt=x.drawAt-1,x=>x.draw.frameAt=x.drawAt-1]){
  const bad=clone(o);mutate(bad);assert.throws(()=>W.validateWay02Observation(bad,'fresh-way02',{spec:W.WAY04}),/diagnostics are not bound/);
 }
 for(const mutate of [x=>x.renderInfo.canalRoad.surfaceRects=.5,x=>x.renderInfo.canalRoad.roadTriangles++,x=>x.renderInfo.canalRoad.roadDrawGroups=1.5]){
  const bad=clone(o);mutate(bad);assert.throws(()=>W.validateWay02Observation(bad,'fresh-way02',{spec:W.WAY04}),/canal road draw is missing/);
 }
});
test('WAY04 arrival banks exactly once with only its own route and three outward days',()=>{
 const b=baseline(),a=arrival();a.world={at:'millmere',gameDays:5,visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04']};
 W.validateWay02Arrival(a,'fresh-way02',b,{...progress(),distance:1080},W.WAY04);
 for(const mutate of [x=>x.world.completed.push('WAY-03'),x=>x.world.at='reedbank',x=>x.world.gameDays=6,x=>x.coins++,x=>x.resultCopies=2]){
  const bad=clone(a);mutate(bad);assert.throws(()=>W.validateWay02Arrival(bad,'fresh-way02',b,{...progress(),distance:1080},W.WAY04));
 }
});
test('both linked roads reject inconsistent result rewards and unearned or missing companion unlocks',()=>{
 // Revision 2 uses the production eight-fragment target; preserve earlier
 // earned unlocks without retroactively requiring another four fragments.
 const source=fs.readFileSync(path.join(__dirname,'../src/game/expedition/core.ts'),'utf8');
 assert.match(source,/export const HERO_SHARD_TARGET=8;/);
 for(const spec of [W.WAY02,W.WAY04]){
  const make=()=>{const b=baseline(),a=arrival(),earned={...progress(),distance:1080};
   a.world={at:spec.destination,gameDays:5,visited:['burrow','latchford',spec.destination],completed:['WAY-01',spec.id]};
   return {b,a,earned};};
  for(const field of ['coins','gems'])for(const bad of [undefined,-1,0,999]){
   const {b,a,earned}=make();a.result[field]=bad;
   assert.throws(()=>W.validateWay02Arrival(a,'fresh-way02',b,earned,spec),/Saved result/);
  }
  for(const id of ['snow','gorilla','bot'])for(const [base,earnedCount,legacy] of [[0,0,false],[6,1,false],[7,1,false],[8,0,true],[4,0,true]]){
   const {b,a,earned}=make();b.heroShards[id]=base;b.heroUnlocks[id]=legacy;earned.heroShards[id]=earnedCount;
   a.heroShards[id]=base+earnedCount;a.heroUnlocks[id]=legacy||base+earnedCount>=8;
   W.validateWay02Arrival(a,'fresh-way02',b,earned,spec);
   a.heroUnlocks[id]=!a.heroUnlocks[id];
   assert.throws(()=>W.validateWay02Arrival(a,'fresh-way02',b,earned,spec),/Saved companion unlock/);
  }
 }
});
test('WAY04 recovery requires exact actual draw, descriptor and checkpoint digest',()=>{
 const o=canalObservation('paused'),s={...pausedSave(),checkpoint:o.binding.checkpoint,journey:o.binding.journey};
 const before={observation:o,saved:s},after=clone(before);after.observation.documentAt+=1000;
 W.validateColdRestore(before,after,baseline(),W.WAY04);
 after.saved.checkpointSha256='b'.repeat(64);
 assert.throws(()=>W.validateColdRestore(before,after,baseline(),W.WAY04));
});
test('WAY04 ordinary road guidance cannot impersonate the actual countdown',()=>{
 const priorWindow=Object.getOwnPropertyDescriptor(globalThis,'window'),priorDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
 try{
  globalThis.window={madgerRenderedExpedition:{mode:'running',transitBoard:W.WAY04_BOARD}};
  globalThis.document={body:{innerText:'MADGER / WAY-04 CANAL ROAD\nWAY-04 / CANAL SERVICE ROAD / FOLLOW THE GOLD PATH'}};
  assert(W.way02DepartureReady(W.WAY04));assert(!W.way02DepartureReady());
  for(const text of ['FOLLOW THE GOLD','GO! FOLLOW THE GOLD','3\nFOLLOW THE GOLD\nWAY-04 / CANAL SERVICE ROAD / FOLLOW THE GOLD PATH']){
   document.body.innerText=text;assert(!W.way02DepartureReady(W.WAY04));
  }
 }finally{for(const [name,prior]of [['window',priorWindow],['document',priorDocument]]){if(prior)Object.defineProperty(globalThis,name,prior);else delete globalThis[name];}}
});

test('cleanup releases both linked-road observers even when a read or listener removal fails',async()=>{
 for(const spec of [W.WAY02,W.WAY04]){
  const primary=Error('performance read failed'),secondary=Error('journey listener failed'),calls=[],result={performanceSessions:[]};
  const metrics={async evaluate(){calls.push('metrics-read');throw primary;},async dispose(){calls.push('metrics-release');}};
  const observer={async evaluate(){calls.push('journey-dispose');throw secondary;},async dispose(){calls.push('journey-release');}};
  const telemetry={async observe(label,operation,timeout){assert(timeout>0&&timeout<=2000);return operation();}};
  await assert.rejects(W.removeWay02Observers({metrics,observer,telemetry,spec,result,record(){calls.push('record');}}),error=>error===primary);
  assert.deepEqual(calls,['metrics-read','metrics-release','journey-dispose','journey-release','record']);
  assert.deepEqual(result.performanceSessions,[]);
  assert.deepEqual(result.cleanupErrors,[{label:spec.key+'.performance-observer.read-dispose',error:String(primary)},{label:spec.key+'.journey-observer.dispose',error:String(secondary)}]);
 }
});
test('cleanup does not extend an observer budget after its read uses the deadline',async()=>{
 let now=0;const calls=[],clock={now:()=>now},result={performanceSessions:[]};
 const metrics={async evaluate(){now=2001;return {observedSamples:4};},async dispose(){calls.push('release');}};
 const observer={async evaluate(){calls.push('dispose second');},async dispose(){calls.push('release second');}};
 const budgets=[];
 const telemetry={async observe(label,operation,timeout){budgets.push(timeout);return operation();}};
 await assert.rejects(W.removeWay02Observers({metrics,observer,telemetry,spec:W.WAY04,result,record(){},clock}),/existing deadline/);
 assert.deepEqual(budgets,[2000,1,2000,2000]);
 assert.deepEqual(calls,['release','dispose second','release second']);
 assert.equal(result.performanceSessions.length,0,'Late evidence cannot be accepted');
});
test('cleanup retains valid timing evidence and still rejects a failed handle release',async()=>{
 const result={performanceSessions:[]},stats={observedSamples:9},primary=Error('release failed');let other=0;
 const metrics={async evaluate(){return stats;},async dispose(){throw primary;}};
 const observer={async evaluate(){other++;},async dispose(){other++;}};
 const telemetry={async observe(label,operation){return operation();}};
 await assert.rejects(W.removeWay02Observers({metrics,observer,telemetry,spec:W.WAY02,result,record(){}}),error=>error===primary);
 assert.deepEqual(result.performanceSessions,[stats]);assert.equal(other,2);
});
test('expired resume observer installation releases the late handle without clicking',async()=>{
 const paused=observation('paused'),entry={label:'Resume expedition',attempt:1},calls=[];
 let resolveInstall,resolveRelease;
 const installed=new Promise(resolve=>{resolveInstall=resolve;});
 const released=new Promise(resolve=>{resolveRelease=resolve;});
 const page={evaluateHandle(){calls.push('install');return installed;},getByRole(){throw Error('Unexpected resume click');}};
 await assert.rejects(W.resumeWay02Journey({page,paused,entry,record(){}}),/within 2000 ms/);
 assert.equal(entry.status,'FAIL');assert.deepEqual(calls,['install']);
 resolveInstall({async evaluate(fn){fn({dispose(){calls.push('listener-dispose');}});},async dispose(){calls.push('handle-release');resolveRelease();}});
 let timer;try{await Promise.race([released,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Late resume observer leaked')),250);})]);}finally{clearTimeout(timer);}
 assert.deepEqual(calls,['install','listener-dispose','handle-release']);assert.equal(entry.status,'FAIL');
});

test('linked-road in-page performance read failure still stops its actual observer before handle release',async()=>{
 for(const spec of [W.WAY02,W.WAY04])for(const disposeFails of [false,true]){
  const primary=Error('snapshot failed'),secondary=Error('RAF cancellation failed'),calls=[],result={performanceSessions:[]};
  const metrics={async evaluate(fn){return fn({read(){calls.push('read');throw primary;},dispose(){calls.push('stop RAF');if(disposeFails)throw secondary;}});},async dispose(){calls.push('release metrics');}};
  const observer={async evaluate(fn){return fn({dispose(){calls.push('stop journey');}});},async dispose(){calls.push('release journey');}};
  const telemetry={async observe(label,operation,timeout){assert(timeout>0&&timeout<=2000);return operation();}};
  await assert.rejects(W.removeWay02Observers({metrics,observer,telemetry,spec,result,record(){calls.push('record');}}),error=>error===primary);
  assert.deepEqual(calls,['read','stop RAF','release metrics','stop journey','release journey','record']);
  assert.deepEqual(result.performanceSessions,[]);
  assert.deepEqual(result.cleanupErrors,[{label:spec.key+'.performance-observer.read-dispose',error:String(primary)}]);
 }
});
test('linked-road snapshot success with in-page disposal failure cannot bank timing evidence',async()=>{
 for(const spec of [W.WAY02,W.WAY04]){
  const primary=Error('RAF cancellation failed'),calls=[],result={performanceSessions:[]};
  const metrics={async evaluate(fn){return fn({read(){calls.push('read');return {observedSamples:5};},dispose(){calls.push('stop RAF');throw primary;}});},async dispose(){calls.push('release');}};
  const telemetry={async observe(label,operation,timeout){assert(timeout>0&&timeout<=2000);return operation();}};
  await assert.rejects(W.removeWay02Observers({metrics,observer:null,telemetry,spec,result,record(){calls.push('record');}}),error=>error===primary);
  assert.deepEqual(calls,['read','stop RAF','release','record']);
  assert.deepEqual(result.performanceSessions,[]);
  assert.deepEqual(result.cleanupErrors,[{label:spec.key+'.performance-observer.read-dispose',error:String(primary)}]);
 }
});

test('linked-road pause waits for the visible durable recovery gate inside the existing deadline',async()=>{
 for(const spec of [W.WAY02,W.WAY04]){
 const observe=spec===W.WAY04?canalObservation:observation;
 const ready=(enabled=true)=>({...observe('paused'),buttons:[{label:'Resume expedition',enabled}]});
 const pending=ready(false),confirmed=ready(),running={...observe('running'),buttons:[]};
 const scenarios=[
  {rows:[pending,confirmed],count:2,success:true},
  {rows:[confirmed],count:1,success:true},
  {rows:[running,confirmed],count:2,success:true},
  {rows:[{...pending,draw:{...pending.draw,mode:'running'}},confirmed],count:2,success:true},
  {rows:[{...running,draw:{...running.draw,mode:'paused'}},confirmed],count:2,success:true},
  {rows:[confirmed],advance:2000,count:1,match:/within 2000 ms/},
  {rows:[pending],advance:1999,count:1,match:/within 2000 ms/},
  {rows:[{...confirmed,error:true}],count:1,match:/recovery error/},
  {rows:[{...confirmed,runId:'different'}],count:1,match:/run identity/},
  {rows:[{...confirmed,draw:{...confirmed.draw,runId:'different'}}],count:1,match:/draw changed/},
  {rows:[{...confirmed,mode:'lost'}],count:1,match:/Unexpected/},
  {rows:[{...confirmed,drawAt:0}],count:1,match:/stale/},
 ];
 for(const scenario of scenarios){
  let now=5000,calls=0;const clock={now:()=>now};
  const promise=W.waitForLinkedRoadPause({runId:confirmed.runId,clock,spec,
   sample:async()=>{now+=scenario.advance??0;return scenario.rows[Math.min(calls++,scenario.rows.length-1)];},
   wait:async ms=>{assert(ms>0&&ms<=20);now+=ms;}});
  if(scenario.success)assert.equal(await promise,confirmed);
  else await assert.rejects(promise,scenario.match);
  assert.equal(calls,scenario.count,'A pause observation must not retry physical input or accept late success');
 }
 }
});

/** CI252 failed at initial observer installation, before any departure input.
 * Keep the full earned baseline and fail closed if any preparation fails.
 * These are controlled RPC/UI boundary cases, not real gameplay receipts. */
for(const spec of [W.WAY02,W.WAY04])for(const failure of ['install','atlas','heading','screenshot','departure']){
 test(spec.id+' installs its observer before the atlas and cleans up after '+failure+' failure',async()=>{
  const page=new (require('node:events').EventEmitter)(),calls=[],stop=Error(failure),report={latchford:{status:'PASS'}};
  page.evaluate=async(fn,args)=>{assert.equal(fn,W.readWay02SavedProof);assert.deepEqual(args,{priorRunId:'earned-way01',runId:null});calls.push('baseline');return baseline();};
  page.evaluateHandle=async fn=>{
   calls.push('install');if(failure==='install')throw stop;
   return {async evaluate(fn){return fn({dispose(){calls.push('dispose');}});},async dispose(){calls.push('release');}};
  };
  page.getByText=label=>({async waitFor(){calls.push(label);if(failure==='heading')throw stop;}});
  const click=async label=>{calls.push(label);if((failure==='atlas'&&label==='Explore the world map')||label==='Travel to '+spec.name)throw stop;};
  const shot=async()=>{calls.push('shot');if(failure==='screenshot')throw stop;};
  await assert.rejects(W.verifyWay02Journey({page,report,record(){},click,shot,runId:'earned-way01',assertHealthy(){}},spec),error=>error===stop);
  const expected=['baseline','install'];
  if(failure!=='install'){
   expected.push('Explore the world map');
   if(failure!=='atlas'){
    expected.push('Departures from Latchford');
    if(failure!=='heading'){
     expected.push('2 GAME DAYS','shot');
     if(failure!=='screenshot')expected.push('Travel to '+spec.name);
    }
   }
   expected.push('dispose','release');
  }
  assert.deepEqual(calls,expected);assert.equal(report[spec.key].status,'FAIL');
  assert.equal(report[spec.key].observerTelemetry.operations[0].timeoutMs,2000);
  assert.equal(report[spec.key].observerTelemetry.operations[0].label,spec.key+'.journey-observer.install');
  assert.equal(report[spec.key].observerTelemetry.operations[0].outcome,failure==='install'?'rejected':'returned');
  assert.equal(page.eventNames().length,0,'Lifecycle telemetry listeners leaked');
  assert.equal(Boolean(report[spec.key].departureInput),failure==='departure');
 });
}

test('resume frame reads wait for the real callback without refreshing an unchanged producer receipt',async()=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'window'),callbacks=[];let reads=0;
 const stale={runId:'actual-run',frameAt:100,renderedFrames:4},fresh={...stale,frameAt:220,renderedFrames:5};
 const window={performance:{timeOrigin:1700000000000},madgerRenderedExpedition:stale,madgerForestDiagnostics:{runId:'actual-run',submittedAt:99,biome:'river'},requestAnimationFrame:fn=>callbacks.push(fn)};
 const observer={read(binding){assert.equal(binding,true);reads++;return {at:230,hudAt:180,hudVersion:2};}};
 try{
  Object.defineProperty(globalThis,'window',{configurable:true,value:window});
  assert.equal(W.readWay02Page(observer,W.WAY02).draw,stale);assert.equal(reads,1);
  const pending=W.readWay02Page(observer,{...W.WAY02,afterFrame:true});
  assert.equal(reads,1);assert.equal(callbacks.length,1);
  window.madgerRenderedExpedition=fresh;callbacks.shift()();
  const actual=await pending;assert.equal(actual.draw,fresh);assert.equal(actual.hudAt,180);assert.equal(reads,2);
  const idle=W.readWay02Page(observer,{...W.WAY02,afterFrame:true});callbacks.shift()();
  assert.equal((await idle).draw,fresh);assert.equal(reads,3);
  const failure=Error('original observer error'),failed=W.readWay02Page({read(){throw failure;}},{...W.WAY02,afterFrame:true});
  callbacks.shift()();await assert.rejects(failed,e=>e===failure);
 }finally{if(previous)Object.defineProperty(globalThis,'window',previous);else delete globalThis.window;}
});
