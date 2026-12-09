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
 result:{id:'fresh-way02',won:true,distance:1080,score:6000},resultCopies:1,coins:b.coins+p.coins,gems:b.gems+p.gems,runs:2,heroShards:{snow:2,gorilla:0,bot:0},completedIds:['earned-way01','fresh-way02']};};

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
  const frame=(number,at,drawPatch={},graphicsPatch={})=>{now=at;window.madgerRenderedExpedition=Object.freeze({...observation().draw,frameAt:at,renderedFrames:number,...drawPatch});window.madgerForestDiagnostics=Object.freeze({transitBoard:board(),biome:'river',drawCalls:42,triangles:80000,resolutionScale:.8,scanCpuMs:1,webglSubmitMs:2,...graphicsPatch});const [key,fn]=callbacks.entries().next().value;callbacks.delete(key);fn();};
  run({observer,frame,window,document,focus:v=>{focused=v;},callbacks});observer.dispose();
 }finally{for(const name of names){const d=original.get(name);if(d)Object.defineProperty(globalThis,name,d);else delete globalThis[name];}}
}
test('per-document foreground timing observes real draw markers with bounded raw retention',()=>withPerformancePage(({observer,frame})=>{
 for(let i=0;i<605;i++)frame(i+1,1000+i*16);
 const p=observer.read();assert.equal(p.observedSamples,605);assert.equal(p.rawSampleLimit,600);assert.equal(p.rawSamples.length,600);assert.equal(p.rawSamplesDiscarded,5);assert.equal(p.first.renderedFrames,1);assert.equal(p.last.renderedFrames,605);
 assert.equal(p.observedSpanMs,604*16);assert.deepEqual(p.observedDrawIntervals,{count:604,min:16,max:16,mean:16});assert.equal(p.metrics.drawCalls.mean,42);assert.match(p.scope,/not presented GPU frames/);assert.match(p.spanMeaning,/not active rendering time/);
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
 let reads=0,disposals=0;const stats={observedSamples:123};
 const env={exports:{},metrics:{async evaluate(){reads++;return stats;},dispose(){disposals++;return new Promise(()=>{});}},observer:null,result:{performanceSessions:[]},record(){},observeWithDeadline:operation=>observeWithDeadline(operation,20)};
 vm.runInNewContext('exports.remove='+declaration.initializer.getText(parsed),env);
 const outcome=await Promise.race([env.exports.remove().then(()=>({done:true}),error=>({error})),new Promise(resolve=>setTimeout(()=>resolve({stranded:true}),100))]);
 assert.equal(outcome.stranded,undefined,'A handle disposal stranded outer failure/browser cleanup');assert.match(String(outcome.error),/did not return within 20 ms/);
 assert.equal(reads,1);assert.equal(disposals,1);assert.equal(env.metrics,null);assert.deepEqual(env.result.performanceSessions,[stats]);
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
async function exercisePausedReload({lateReadyMs=0}={}){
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
 async phase(expected){assert.equal(expected,'paused');events.push('phase');assert.notEqual(installedAt,null);
  const o={...observation('paused'),at:now,hudAt:now,drawAt:now,receivedAt:trace.receivedAt,roundTripMs:trace.roundTripMs,documentAt:trace.documentAt,draw};
  // The same production validator must reject stale one-shot evidence.
  W.validateWay02Observation(o,'fresh-way02',{phase:'paused'});return o;
 },async save(){events.push('save');return pausedSave();}};
 const outcome=await vm.runInNewContext('(async()=>{'+statements+';return {restored,restoredSave};})()',env);
 return {events,installedAt,drawAt,...outcome};
}
test('cold reload observes the one-shot paused draw before an unrelated network tail can age it out',async()=>{
 const result=await exercisePausedReload();assert(result.installedAt<result.drawAt,'Read-only observers must be ready before the sole draw');
 assert.deepEqual(result.events,['reload:domcontentloaded','install','dialog','draw-ready','phase','save']);
 assert.equal(result.restored.draw.frameAt,pausedReloadRace.restoredLastObservation.draw.frameAt,'Observation must not refresh the production timestamp');
 assert.equal(result.restored.draw.renderedFrames,1,'A forced replacement draw cannot substitute for prompt observation');
 assert.equal(pausedReloadRace.restoredDrawAgePlusTransportMs,pausedReloadRace.restoredLastObservation.at-pausedReloadRace.restoredLastObservation.draw.frameAt+pausedReloadRace.restoredLastObservation.roundTripMs);
 assert(pausedReloadRace.restoredDrawAgePlusTransportMs>2000);
});
test('prompt observer setup still rejects a completed paused draw that actually becomes stale',async()=>{
 await assert.rejects(exercisePausedReload({lateReadyMs:2001}),/Actual completed draw is stale/);
});
