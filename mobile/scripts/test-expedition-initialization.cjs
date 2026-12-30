/** Exercise the screen's actual initialization across HUD rerenders and recovery. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/expedition.tsx'),'utf8');
const parsed=ts.createSourceFile('expedition.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const screen=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='ExpeditionScreen');
assert(screen,'Expected the real Expedition screen');
const identityDeclaration=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='createRunIdentity');
assert(identityDeclaration,'Expected actual run identity factory');
const declares=(node,name)=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(declaration=>declaration.name.getText(parsed)===name);
const start=screen.body.statements.findIndex(node=>declares(node,'runRef'));
const end=screen.body.statements.findIndex(node=>declares(node,'booted'));
assert(start>=0&&end>start,'Expected the screen simulation initialization region');
const initialization=screen.body.statements.slice(start,end);
const code='exports.initialize=()=>{\n'+initialization.map(node=>node.getText(parsed)).join('\n')+'\nreturn {runRef,courseRef,clockRef};};';
function mount(){
 const slots=[],calls={run:[],course:[],clock:0};let cursor=0;
 const exports={};
 vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports,
  useRef(initial){const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];},
  freshOvergrownExpedition(seed,id){calls.run.push([seed,id]);return {seed,id,mode:'ready'};},
  buildOvergrownCourse(seed){calls.course.push(seed);return [{seed}];},
  createClock(){calls.clock++;return {accumulator:0};},
 });
 return {calls,render(){cursor=0;return exports.initialize();}};
}
test('HUD rerenders construct the lobby once and preserve mutable recovery refs',()=>{
 const app=mount(),first=app.render();
 assert.deepEqual(app.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
 assert.equal(first.runRef.current.seed,4242);assert.equal(first.runRef.current.id,'lobby');
 const restored={seed:19,id:'restored-run',mode:'paused'},course=[{seed:19}],clock={accumulator:.125};
 first.runRef.current=restored;first.courseRef.current=course;first.clockRef.current=clock;
 for(let i=0;i<100;i++){
  const next=app.render();
  assert.equal(next.runRef,first.runRef);assert.equal(next.courseRef,first.courseRef);assert.equal(next.clockRef,first.clockRef);
  assert.equal(next.runRef.current,restored);assert.equal(next.courseRef.current,course);assert.equal(next.clockRef.current,clock);
 }
 assert.deepEqual(app.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
 const independent=mount(),second=independent.render();
 assert.notEqual(second.runRef,first.runRef);assert.notEqual(second.courseRef.current,first.courseRef.current);
 assert.equal(second.runRef.current.id,'lobby');
 assert.deepEqual(independent.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
});

// Use the actual single-owner scheduler in the canvas and lifecycle fixtures.
const schedulerNames=['cancelFrame','retireFrame','scheduleFrame'];
const schedulerCode=ts.transpileModule(schedulerNames.map(name=>screen.body.statements.find(node=>declares(node,name)).getText(parsed)).join('\n')+'\nexports.scheduler={'+schedulerNames.join(',')+'};',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function installScheduler(env){
 vm.runInNewContext(schedulerCode,env);
 Object.assign(env,env.exports.scheduler);
}
/** Run the actual async canvas initialization with deferred factories. */
const contextDeclaration=screen.body.statements.find(node=>declares(node,'context'));
assert(contextDeclaration,'Expected canvas initialization callback');
const contextCode=ts.transpileModule(contextDeclaration.getText(parsed)+'\nexports.context=context;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function contextHarness(){
 const ref=current=>({current}),loads=[],frames=[],cancelled=[],errors=[],ready=[];
 const env={exports:{},mounted:ref(true),contextGeneration:ref(0),raf:ref(null),sceneRef:ref(null),foreground:ref(true),focused:ref(true),frameTask:ref(null),frameTicket:ref(0),
  courseRef:ref([]),runRef:ref({}),visualTime:ref(0),preferences:ref({calm:false}),renderedSnapshot:ref({old:true}),
  rendererEvidence:ref('old'),lastObservedAction:ref('old'),lastObservation:ref(123),needsDraw:ref(false),lastFrame:ref(50),
  Platform:{OS:'web'},window:{madgerActiveRenderer:'pbr'},nativeGameHost:()=>({}),frame:()=>{},
   caravanOwner:ref(false),caravanSurfaceRequired:s=>Boolean(s.ready&&(s.caravanWritePending||s.profile?.caravanJourney!==undefined)),store:{getSnapshot:()=>({ready:true,profile:{}})},
  stopAndSave:()=>{throw Error('unexpected checkpoint in canvas fixture');},
  useCallback:fn=>fn,requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},cancelAnimationFrame:id=>cancelled.push(id),
  setRenderError:e=>errors.push(e),setReady3d:v=>ready.push(v),console:{error(){}},Error,
  createWebExpeditionScene:()=>new Promise((resolve,reject)=>loads.push({resolve,reject})),
 };
 installScheduler(env);
 vm.runInNewContext(contextCode,env);
 function scene({drawError=false,authored=true}={}){return {disposals:0,draws:0,stats:{madgerRig:authored?'authored-3d':'fallback'},
  setCourse(){},draw(){this.draws++;if(drawError)throw Error('draw failed');},dispose(){this.disposals++;}};}
 return {env,context:env.exports.context,loads,frames,cancelled,errors,ready,scene};
}
test('out-of-order canvas completions cannot replace the current scene or start another frame loop',async()=>{
 const h=contextHarness(),old=h.scene(),fresh=h.scene();
 const first=h.context({}),second=h.context({});
 h.loads[1].resolve(fresh);await second;
 h.loads[0].resolve(old);await first;
 assert.equal(h.env.sceneRef.current,fresh);assert.equal(fresh.disposals,0);assert.equal(old.disposals,1);
 assert.equal(old.draws,0);assert.equal(fresh.draws,1);assert.equal(h.frames.length,1);
 assert.equal(h.env.renderedSnapshot.current,null);assert.equal(h.env.rendererEvidence.current,'');
 assert.equal(h.errors.at(-1),null);assert.equal(h.ready.at(-1),true);
});
test('a superseded rejection cannot overwrite the successful scene',async()=>{
 const h=contextHarness(),fresh=h.scene(),first=h.context({}),second=h.context({});
 h.loads[1].resolve(fresh);await second;h.loads[0].reject(Error('stale failure'));await first;
 assert.deepEqual(h.errors,[null]);assert.equal(h.env.sceneRef.current,fresh);assert.equal(h.frames.length,1);
});
test('failed first draw or missing authored PBR proof disposes the uninstalled renderer',async()=>{
 for(const options of [{drawError:true},{authored:false}]){
  const h=contextHarness(),scene=h.scene(options),load=h.context({});
  h.loads[0].resolve(scene);await load;
  assert.equal(scene.disposals,1);assert.equal(h.env.sceneRef.current,null);
  assert.equal(h.frames.length,0);assert.equal(h.ready.at(-1),false);assert.match(h.errors.at(-1),/draw failed|No simplified scene/);
 }
});
test('retirement during loading disposes the stale scene without publishing state or frames',async()=>{
 for(const retire of [h=>{h.env.mounted.current=false;},h=>{h.env.contextGeneration.current++;}]){
  const h=contextHarness(),scene=h.scene(),load=h.context({});retire(h);h.loads[0].resolve(scene);await load;
  assert.equal(scene.disposals,1);assert.equal(scene.draws,0);assert.equal(h.env.sceneRef.current,null);
  assert.equal(h.frames.length,0);assert.deepEqual(h.errors,[]);assert.deepEqual(h.ready,[false]);
 }
});
test('replacement cancels the previous frame and retires the previous installed scene once',async()=>{
 const h=contextHarness(),old=h.scene(),fresh=h.scene(),first=h.context({});
 h.loads[0].resolve(old);await first;
 const second=h.context({});assert.equal(old.disposals,1);assert.deepEqual(h.cancelled,[1]);assert.equal(h.env.sceneRef.current,null);
 h.loads[1].resolve(fresh);await second;assert.equal(h.env.sceneRef.current,fresh);assert.equal(fresh.disposals,0);
 assert.equal(h.frames.length,2);assert.equal(h.env.raf.current,2);
});


// A replacement may arrive without a context-lost notification. Exercise
// the actual stopAndSave callback before disposal, with controlled storage.
const replacementStopCode=ts.transpileModule(screen.body.statements.find(node=>declares(node,'stopAndSave')).getText(parsed)+'\nexports.stopAndSave=stopAndSave;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
for(const mode of ['running','countdown']){
 for(const outcome of ['success','failure','superseded']){
  test('active '+mode+' is checkpointed on canvas replacement: '+outcome,async()=>{
   const h=contextHarness(),old=h.scene(),first=h.context({});
   h.loads[0].resolve(old);await first;
   const run={id:'active',mode,distance:126.25},events=[],receipts=[];
   const ref=current=>({current});
   Object.assign(h.env,{decisionReceipt:ref({expected:'old',acknowledged:null}),clockRef:ref({accumulator:.5}),
    audioRef:ref({active:value=>events.push('audio:'+value)}),pause:s=>{if(s.mode==='running'||s.mode==='countdown'){s.resumeMode=s.mode;s.mode='paused';}},
    checkpoint:()=>{events.push('checkpoint');receipts.push(JSON.parse(JSON.stringify(run)));return Promise.resolve(true);},
    publish:()=>events.push('publish')});
   h.env.runRef.current=run;
   vm.runInNewContext(replacementStopCode,h.env);
   h.env.stopAndSave=h.env.exports.stopAndSave;
   const dispose=old.dispose.bind(old);
   old.dispose=()=>{events.push('dispose');dispose();};
   const replacement=h.context({});
   assert.equal(run.mode,'paused');
   assert.equal(run.resumeMode,mode);
   assert.equal(run.distance,126.25);
   assert.equal(h.env.decisionReceipt.current,null);
   assert.equal(h.env.clockRef.current.accumulator,0);
   assert.equal(h.env.lastFrame.current,null);
   assert.deepEqual(events,['audio:false','checkpoint','publish','dispose']);
   assert.deepEqual(receipts,[{id:'active',mode:'paused',distance:126.25,resumeMode:mode}]);
   assert.equal(h.env.sceneRef.current,null);
   assert.equal(h.env.raf.current,null);
   if(outcome==='failure'){
    h.loads[1].reject(Error('replacement failed'));await replacement;
    assert.equal(h.env.sceneRef.current,null);
    assert.equal(h.env.raf.current,null);
   }else if(outcome==='superseded'){
    const latest=h.context({}),fresh=h.scene(),stale=h.scene();
    h.loads[2].resolve(fresh);await latest;
    h.loads[1].resolve(stale);await replacement;
    assert.equal(stale.disposals,1);
    assert.equal(h.env.sceneRef.current,fresh);
   }else{
    const fresh=h.scene();h.loads[1].resolve(fresh);await replacement;
    assert.equal(h.env.sceneRef.current,fresh);
   }
   assert.equal(run.mode,'paused');
   assert.deepEqual(events,['audio:false','checkpoint','publish','dispose']);
  });
 }
}
for(const mode of ['ready','paused','fork','upgrade','chamber','won','lost']){
 test('canvas replacement does not duplicate a '+mode+' checkpoint',async()=>{
  const h=contextHarness(),old=h.scene(),first=h.context({});
  h.loads[0].resolve(old);await first;
  h.env.runRef.current={mode};
  const replacement=h.context({}),fresh=h.scene();
  h.loads[1].resolve(fresh);await replacement;
  assert.equal(h.env.sceneRef.current,fresh);
  assert.equal(old.disposals,1);
  assert.equal(h.env.runRef.current.mode,mode);
 });
}

/** Execute the real frame callback with a controlled clock and fake draw
 * backend. This is a logic contract, not WebGL or device evidence. */
test('paused causeway draws refresh without advancing, resaving or inventing frame receipts',()=>{
 const declaration=screen.body.statements.find(node=>declares(node,'frame'));
 const code=ts.transpileModule(declaration.getText(parsed)+'\nexports.frame=frame;',{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const obs=fs.readFileSync(path.join(__dirname,'../src/game/expedition/render-observation.ts'),'utf8');
 const obsEnv={exports:{}};
 vm.runInNewContext(ts.transpileModule(obs,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,obsEnv);
 const ref=current=>({current}),state=Object.freeze({id:'cold',mode:'paused',board:'overgrown',distance:367.138261,route:'main',transitBoard:{id:'way02-raised-causeway',revision:1}});
 let now=2289.6,draws=0,advances=0,saves=0,publishes=0,stops=0,fail=false;
 const env={exports:{},mounted:ref(true),sceneRef:ref({stats:{},draw(s,time){assert.equal(s,state);assert.equal(time,.5);if(fail)throw Error('draw interrupted');draws++;}}),
 lastFrame:ref(null),runRef:ref(state),courseRef:ref([]),foreground:ref(true),focused:ref(true),visualTime:ref(.5),
 decisionReceipt:ref(null),roadForegroundNow:()=>env.foreground.current,
 finishedBanked:ref(''),lastFinish:ref(0),terminalVisualStart:ref(null),audioRef:ref(null),clockRef:ref({}),lastSave:ref(0),lastSnapshot:ref(0),preferences:ref({calm:false}),
 lastDrawn:ref({id:'',mode:null,calm:false,at:0}),needsDraw:ref(true),atlasVisible:ref(false),lastDrawMs:ref(0),renderedSnapshot:ref(null),renderedFrames:ref(0),contextGeneration:ref(2),rendererEvidence:ref(''),raf:ref(null),
 window:{},performance:{now:()=>now},Date,Math,console:{warn(){},error(){}},nativeGameHost:()=>false,nearbyHint:()=>undefined,environmentZone:()=>0,
 renderSnapshot:s=>({runId:s.id,mode:s.mode,distance_m:Math.floor(s.distance)}),pausedCausewayDrawDue:obsEnv.exports.pausedCausewayDrawDue,
 advance:()=>{advances++;},checkpoint:()=>{saves++;},onEvents:()=>{},publish:()=>{publishes++;},stopAndSave:()=>{stops++;},store:{getSnapshot:()=>({ready:true,profile:{}}),finish(){throw Error('Unexpected finish');}},
 setRenderError:()=>{},setReady3d:()=>{},useCallback:fn=>fn,scheduleFrame:()=>{env.raf.current=1;},retireFrame:()=>{env.raf.current=null;}};
 vm.runInNewContext(code,env);
 const tick=t=>{now=t;env.exports.frame(t);};
 tick(now);assert.equal(draws,1);assert.equal(env.window.madgerRenderedExpedition.frameAt,2289.6);
 tick(3000);assert.equal(draws,1);assert.equal(env.window.madgerRenderedExpedition.frameAt,2289.6);
 tick(3300);assert.equal(draws,2);assert.equal(env.window.madgerRenderedExpedition.frameAt,3300);
 tick(4400);assert.equal(draws,3);assert.equal(env.window.madgerRenderedExpedition.renderedFrames,3);
 tick(4534.7);assert.equal(draws,3);assert(4534.7-env.window.madgerRenderedExpedition.frameAt+8.0227<=2000);
 env.foreground.current=false;tick(6500);assert.equal(draws,3);
 env.foreground.current=true;env.focused.current=false;tick(7000);assert.equal(draws,3);
 env.focused.current=true;fail=true;env.console.error=()=>{throw Error('diagnostic unavailable');};tick(7500);assert.equal(draws,3);assert.equal(env.window.madgerRenderedExpedition.frameAt,4400);assert.equal(stops,1);assert.equal(env.raf.current,null);
 assert.equal(advances,0);assert.equal(saves,0);assert.equal(publishes,0);assert.equal(env.visualTime.current,.5);
});

/** A queued input may retain ready3d=true after a renderer was retired.
 * Execute the real callbacks, not a duplicate guard or simulated click. */
for(const [label,scene,frameId,live,saveError=null,foregroundActive=true,focusActive=true] of [
 ['retired canvas',null,null,false],['interrupted frame',{},null,false],
 ['live frame ID zero',{},0,true],['replacement scene',{},17,true],
 ['live store failed before React rerender',{},17,false,'disk full'],
 ['backgrounded with live canvas',{},17,false,null,false,true],
 ['unfocused with live canvas',{},17,false,null,true,false],
]){
 test('gameplay input follows live canvas ownership: '+label,()=>{
  const names=['command','startRun','continueRun','upgrade','fork','claimChamber','summon'];
  const declarations=names.map(name=>screen.body.statements.find(node=>declares(node,name)));
  assert(declarations.every(Boolean));
  const code=ts.transpileModule(identityDeclaration.getText(parsed)+'\n'+declarations.map(node=>node.getText(parsed)).join('\n')+
   '\nexports.actions={'+names.join(',')+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const calls=[],ref=current=>({current}),sentinel=Error('course construction');
  const env={exports:{},useCallback:fn=>fn,runRef:ref({mode:'paused'}),foreground:ref(foregroundActive),focused:ref(focusActive),
   sceneRef:ref(scene),raf:ref(frameId),resume:()=>calls.push('resume'),stopAndSave:()=>calls.push('pause'),
   decisionReceipt:ref(null),roadForegroundNow:()=>env.foreground.current,
   roadActivityReady:save=>save.ready&&!save.error,roadResumeReady:save=>save.ready&&!save.error,roadDecisionReady:save=>save.ready&&!save.error,
   lastFrame:ref(0),clockRef:ref({accumulator:0}),audioRef:ref(null),environmentZone:()=>0,publish:()=>{},
   steer:()=>calls.push('steer'),jump:()=>{},burrow:()=>{},burst:()=>{},onEvents:()=>{},riverActive:false,
   ready3d:true,saved:{ready:true,error:null,saving:false,profile:{}},worldMap:false,mapOwner:ref(null),
   store:{getSnapshot:()=>({...env.saved,error:saveError})},
   freshOvergrownExpedition:()=>{calls.push('start');throw sentinel;},
   chooseUpgrade:()=>calls.push('upgrade'),chooseFork:()=>{calls.push('fork');return false;},
   resolveChamber:()=>{calls.push('chamber');return false;},activateHero:()=>{calls.push('summon');return false;},
   checkpoint:()=>{}};
  vm.runInNewContext(code,env);
  const actions=env.exports.actions;
  actions.command('pause');actions.command('left');actions.continueRun();
  if(live)assert.throws(()=>actions.startRun(),e=>e===sentinel);else assert.doesNotThrow(()=>actions.startRun());
  actions.upgrade('test');actions.fork('test');actions.claimChamber('supplies');actions.summon('snow');
  assert.deepEqual(calls,live?['resume','steer','resume','start','upgrade','fork','chamber','summon']:[]);
 });
}

/** Diagnostics are not authoritative gameplay/render lifecycle operations.
 * Execute actual screen callbacks with an intentionally failing log sink. */
function diagnosticFrameHarness(frameSource, state, options={}){
 const ref=current=>({current}),attempts=[],advances=[],errors=[],ready=[];
 let now=1000,draws=0,frames=0,stops=0,saves=0;
 const env={exports:{},useCallback:fn=>fn,mounted:ref(true),foreground:ref(true),focused:ref(true),
  runRef:ref(state),courseRef:ref([]),sceneRef:ref({stats:{madgerRig:'authored-3d'},setAtlasIdle(idle){this.atlasIdle=idle;},draw(){draws++;}}),
  decisionReceipt:ref(null),roadForegroundNow:()=>env.foreground.current,
  lastFrame:ref(options.lastFrame??null),visualTime:ref(0),clockRef:ref({}),audioRef:ref(null),finishedBanked:ref(''),lastFinish:ref(0),terminalVisualStart:ref(null),
  lastSave:ref(0),lastSnapshot:ref(0),preferences:ref({calm:false}),lastDrawn:ref({id:'',mode:null,calm:false,at:0}),
  needsDraw:ref(true),atlasVisible:ref(options.atlasVisible??false),lastDrawMs:ref(0),renderedSnapshot:ref(null),renderedFrames:ref(0),contextGeneration:ref(2),
  rendererEvidence:ref(''),lastObservation:ref(0),lastObservedAction:ref(''),raf:ref(1),
  window:{madgerActiveRenderer:'pbr'},performance:{now:()=>now},Date,Math,
  console:{info(tag){attempts.push(tag);throw Error('log sink unavailable');},warn(tag){attempts.push(tag);throw Error('log sink unavailable');},error(){}},
  nativeGameHost:()=>true,nearbyHint:()=>undefined,environmentZone:()=>0,
  renderSnapshot:s=>({runId:s.id,mode:s.mode,distance_m:Math.floor(s.distance)}),
  renderObservationKey:s=>s.id+':'+s.mode,renderObservationInterval:()=>500,pausedCausewayDrawDue:()=>false,
  advance:(s,c,seconds)=>advances.push(seconds),checkpoint:()=>{saves++;},onEvents:()=>{},publish:()=>{},
  pause:s=>{if(s.mode==='running'||s.mode==='countdown'){s.resumeMode=s.mode;s.mode='paused';}},
  storageError:options.saveError??null,stopAndSave:()=>{stops++;},store:{getSnapshot:()=>({error:env.storageError}),finish(){throw Error('Unexpected finish');}},
  setRenderError:e=>errors.push(e),setReady3d:v=>ready.push(v),scheduleFrame:()=>{env.raf.current=++frames+1;},retireFrame:()=>{env.raf.current=null;}};
 frameSource(env);
 return {env,attempts,advances,errors,ready,get draws(){return draws;},get frames(){return frames;},get stops(){return stops;},get saves(){return saves;},
  tick(t){now=t;env.exports.frame(t);}};
}
const diagnosticFrameDeclaration=screen.body.statements.find(node=>declares(node,'frame'));
const diagnosticFrameCode=ts.transpileModule(diagnosticFrameDeclaration.getText(parsed)+'\nexports.frame=frame;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const installDiagnosticFrame=env=>vm.runInNewContext(diagnosticFrameCode,env);
test('failed post-draw diagnostics cannot interrupt the actual frame or repeat before cadence',()=>{
 const h=diagnosticFrameHarness(installDiagnosticFrame,{id:'run',mode:'running',board:'overgrown',distance:110,route:'main'});
 h.tick(1000);h.tick(1016);
 assert.equal(h.draws,2);assert.equal(h.frames,2);assert.equal(h.stops,0);
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.ready,[]);
 assert.equal(h.env.window.madgerRenderedExpedition.frameAt,1016);
 assert.equal(h.env.window.madgerRenderedExpedition.renderedFrames,2);
 assert.deepEqual(h.attempts,['MADGER_OFFLINE_RENDER','MADGER_OFFLINE_FRAME']);
});
test('failed paused heartbeat cannot stop scheduling or fabricate a draw',()=>{
 const h=diagnosticFrameHarness(installDiagnosticFrame,{id:'run',mode:'paused',board:'overgrown',distance:110,route:'main'});
 h.tick(1000);h.tick(1500);h.tick(1516);
 assert.equal(h.draws,1);assert.equal(h.frames,3);assert.equal(h.stops,0);
 assert.equal(h.env.window.madgerRenderedExpedition.frameAt,1000);
 assert.equal(h.env.window.madgerRenderedExpedition.renderedFrames,1);
 assert.deepEqual(h.attempts,['MADGER_OFFLINE_RENDER','MADGER_OFFLINE_FRAME','MADGER_OFFLINE_FRAME']);
});
for(const [distance,tag,seconds] of [[20,'MADGER_INTRO_GPU_WARMUP',0],[110,'MADGER_EXPEDITION_FRAME_STALL',.5]]){
 test('failed '+tag+' log preserves the simulation time argument',()=>{
  const h=diagnosticFrameHarness(installDiagnosticFrame,{id:'run',mode:'running',board:'overgrown',distance,route:'main'},{lastFrame:500});
  h.tick(1000);
  assert.equal(h.attempts[0],tag);assert.deepEqual(h.advances,[seconds]);
  assert.equal(h.draws,1);assert.equal(h.frames,1);assert.equal(h.stops,0);
 });
}
test('failed initialization diagnostic still reports original graphics error and disposes scene',async()=>{
 const h=contextHarness(),scene=h.scene({drawError:true}),load=h.context({});
 h.env.console.error=()=>{throw Error('log sink unavailable');};
 h.loads[0].resolve(scene);await load;
 assert.equal(scene.disposals,1);assert.equal(h.env.sceneRef.current,null);
 assert.equal(h.frames.length,0);assert.equal(h.ready.at(-1),false);assert.equal(h.errors.at(-1),'draw failed');
});

for(const phase of ['running','countdown']){
 test('known save failure freezes '+phase+' before physics and checkpoints once',()=>{
  const state={id:'save-blocked',mode:phase,board:'overgrown',distance:110,route:'main'};
  const h=diagnosticFrameHarness(installDiagnosticFrame,state,{lastFrame:984,saveError:'disk full'});
  h.env.clockRef.current.accumulator=.012;
  h.tick(1000);
  assert.equal(state.mode,'paused');assert.equal(state.resumeMode,phase);
  assert.equal(h.env.clockRef.current.accumulator,0);assert.equal(h.env.lastFrame.current,null);
  assert.deepEqual(h.advances,[]);assert.equal(h.saves,1);assert.equal(h.draws,1);
  h.tick(1016);assert.equal(h.saves,1);assert.deepEqual(h.advances,[]);
  h.env.storageError=null;h.tick(1032);
  assert.equal(state.mode,'paused','a recovered save must not automatically resume the run');
  assert.equal(h.saves,1);assert.deepEqual(h.advances,[]);assert.equal(h.frames,3);
 });
}
test('storage recovery overlay follows the graphics and choice overlays',()=>{
 const errorOverlay=source.indexOf('Expedition save needs attention.');
 assert(errorOverlay>source.indexOf('The 3D view needs a restart.'));
 assert(errorOverlay>source.indexOf('Choose your destiny.'));
 assert.match(source.slice(errorOverlay,errorOverlay+700),/Retry save/);
});

test('idle atlas retains real bounded draws without animating the obscured lobby',()=>{
 const state={id:'lobby',mode:'ready',board:'overgrown',distance:0,route:'main'};
 const h=diagnosticFrameHarness(installDiagnosticFrame,state,{atlasVisible:true});
 for(let time=1000;time<=2000;time+=20)h.tick(time);
 assert.equal(h.draws,3);assert.equal(h.frames,51);assert.equal(h.env.visualTime.current,0);assert.equal(h.env.sceneRef.current.atlasIdle,true);
 assert.equal(h.env.window.madgerRenderedExpedition.frameAt,2000);
 assert.equal(h.env.window.madgerRenderedExpedition.renderedFrames,3);
 assert.deepEqual(h.advances,[]);assert.equal(h.saves,0);
 h.tick(2020);assert.equal(h.draws,3);
 h.env.needsDraw.current=true;h.tick(2040);assert.equal(h.draws,4);
 h.env.preferences.current.calm=true;h.tick(2060);assert.equal(h.draws,5);
 h.env.atlasVisible.current=false;h.tick(2080);h.tick(2100);assert.equal(h.draws,7);
 assert(h.env.visualTime.current>0);assert.equal(h.env.sceneRef.current.atlasIdle,false);
});
for(const phase of ['won','lost']){
 test('atlas over a '+phase+' result keeps bounded genuine draws and banks only once',()=>{
  const state={id:'terminal-'+phase,mode:phase,finished:true,board:'overgrown',distance:110,route:'main'};
  const h=diagnosticFrameHarness(installDiagnosticFrame,state,{atlasVisible:true});let banks=0;
  h.env.store.finish=s=>{assert.equal(s,state);banks++;};
  for(let time=1000;time<=2000;time+=20)h.tick(time);
  assert.equal(h.draws,3);assert.equal(h.frames,51);assert.equal(h.env.visualTime.current,0);
  assert.equal(h.env.sceneRef.current.atlasIdle,true);assert.equal(banks,1);assert.deepEqual(h.advances,[]);assert.equal(h.saves,0);
  assert.equal(h.env.window.madgerRenderedExpedition.frameAt,2000);
  assert.equal(h.env.window.madgerRenderedExpedition.renderedFrames,3);
  h.env.needsDraw.current=true;h.tick(2020);assert.equal(h.draws,4);
  h.env.preferences.current.calm=true;h.tick(2040);assert.equal(h.draws,5);
  h.env.atlasVisible.current=false;h.tick(2060);h.tick(2080);
  assert.equal(h.draws,7);assert.equal(h.env.sceneRef.current.atlasIdle,false);assert(h.env.visualTime.current>0);
  assert.equal(banks,1);assert.deepEqual(h.advances,[]);assert.equal(h.saves,0);
 });
 test('uncovered '+phase+' result retains existing reaction animation',()=>{
  const state={id:'terminal-'+phase,mode:phase,finished:true,board:'overgrown',distance:110,route:'main'};
  const h=diagnosticFrameHarness(installDiagnosticFrame,state);h.env.finishedBanked.current=state.id;
  h.tick(1000);h.tick(1020);h.tick(1040);
  assert.equal(h.draws,3);assert(h.env.visualTime.current>0);assert.equal(h.env.sceneRef.current.atlasIdle,false);
 });
}
for(const phase of ['won','lost']){
 test('settled '+phase+' backdrop stays quiet across atlas close without cutting off its visual reaction',()=>{
  const state={id:'settled-'+phase,mode:phase,finished:true,board:'overgrown',distance:110,route:'main'};
  const h=diagnosticFrameHarness(installDiagnosticFrame,state);let banks=0;
  h.env.store.finish=()=>{banks++;};
  h.tick(1000);h.tick(2800);
  // 1.8s elapsed in wall time, but the visual reaction advanced only 75ms.
  assert.equal(h.draws,2);assert.equal(h.env.sceneRef.current.atlasIdle,false);
  assert(h.env.visualTime.current<.1);
  for(let time=2820;time<=5000;time+=20)h.tick(time);
  assert(h.env.visualTime.current>=1.25);assert.equal(h.env.sceneRef.current.atlasIdle,true);
  const frozen=h.env.visualTime.current,prior=h.draws;
  for(let time=5020;time<=7000;time+=20)h.tick(time);
  assert.equal(h.draws-prior,4);assert.equal(h.env.visualTime.current,frozen);
  h.env.atlasVisible.current=true;h.env.needsDraw.current=true;h.tick(7020);
  const openDraws=h.draws;h.env.atlasVisible.current=false;h.env.needsDraw.current=true;h.tick(7040);h.tick(7060);
  assert.equal(h.draws,openDraws+1);assert.equal(h.env.sceneRef.current.atlasIdle,true);
  assert.equal(h.env.window.madgerRenderedExpedition.frameAt,7040);
  h.env.preferences.current.calm=true;h.tick(7080);
  assert.equal(h.env.window.madgerRenderedExpedition.frameAt,7080);
  assert.equal(h.env.visualTime.current,frozen);assert.equal(banks,1);assert.deepEqual(h.advances,[]);assert.equal(h.saves,0);
  // Renderer replacement must retain its own terminal reaction, not inherit a
  // stale settled flag. A subsequent run must immediately return to full draw.
  h.env.contextGeneration.current++;h.env.needsDraw.current=true;h.tick(7100);
  assert.equal(h.env.sceneRef.current.atlasIdle,false);
  assert(h.env.visualTime.current>frozen);
  state.id='new-run';state.mode='running';state.finished=false;
  const before=h.draws;h.tick(7120);h.tick(7140);
  assert.equal(h.draws,before+2);assert.equal(h.env.sceneRef.current.atlasIdle,false);
  assert.equal(h.env.terminalVisualStart.current,null);assert.deepEqual(h.advances,[.02,.02]);
  assert.equal(banks,1);
 });
}
for(const phase of ['running','countdown']){
 test('atlas idle cadence cannot suppress '+phase+' physics or draw',()=>{
  const state={id:'active',mode:phase,board:'overgrown',distance:110,route:'main'};
  const h=diagnosticFrameHarness(installDiagnosticFrame,state,{atlasVisible:true});
  h.tick(1000);h.tick(1020);h.tick(1040);
  assert.equal(h.draws,3);assert.deepEqual(h.advances,[0,.02,.02]);
  assert.equal(h.env.window.madgerRenderedExpedition.renderedFrames,3);
 });
}
test('idle atlas does not fabricate receipts when foreground is lost or the next draw fails',()=>{
 const h=diagnosticFrameHarness(installDiagnosticFrame,{id:'lobby',mode:'ready',board:'overgrown',distance:0,route:'main'},{atlasVisible:true});
 h.tick(1000);h.env.foreground.current=false;h.tick(1500);
 assert.equal(h.draws,1);assert.equal(h.env.window.madgerRenderedExpedition.frameAt,1000);
 h.env.foreground.current=true;h.env.sceneRef.current.draw=()=>{throw Error('draw interrupted');};
 h.tick(1520);assert.equal(h.env.window.madgerRenderedExpedition.frameAt,1000);
 assert.equal(h.stops,1);assert.equal(h.env.raf.current,null);
});

test('renderer without atlas-aware timing retains its existing draw cadence',()=>{
 const h=diagnosticFrameHarness(installDiagnosticFrame,{id:'lobby',mode:'ready',board:'overgrown',distance:0,route:'main'},{atlasVisible:true});
 delete h.env.sceneRef.current.setAtlasIdle;
 h.tick(1000);h.tick(1020);h.tick(1040);
 assert.equal(h.draws,3);assert(h.env.visualTime.current>0);
});

/** Independently ordered native, document and AppState events must not
 * revive a suspended road or accept queued commands before foreground. */
const syncDeclaration=screen.body.statements.find(node=>declares(node,'syncForeground'));
const lifecycleEffect=screen.body.statements.find(node=>ts.isExpressionStatement(node)&&node.getText(parsed).includes("AppState.addEventListener('change'"));
assert(syncDeclaration&&lifecycleEffect,'Expected the live road lifecycle effect');
const lifecycleCode=ts.transpileModule(syncDeclaration.getText(parsed)+'\n'+lifecycleEffect.getText(parsed),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function roadLifecycle(install,{host=true,initialNative=true,initialApp='active',initialHidden=false}={}){
 const ref=current=>({current}),listeners=new Map(),appListeners=new Set();
 let stops=0,cancels=0,schedules=0,cleanup;
 const makeTarget=prefix=>({addEventListener:(key,fn)=>{assert(!listeners.has(prefix+key));listeners.set(prefix+key,fn);},removeEventListener:(key,fn)=>{assert.equal(listeners.get(prefix+key),fn);listeners.delete(prefix+key);}});
 const window={...makeTarget('w:'),__madgerNativeActive:initialNative},document={...makeTarget('d:'),hidden:initialHidden};
 const AppState={currentState:initialApp,addEventListener(_key,fn){appListeners.add(fn);return {remove:()=>appListeners.delete(fn)};}};
 const env={window,document,AppState,Platform:{OS:'web'},nativeGameHost:()=>host?{}:undefined,
  foreground:ref(initialApp==='active'&&initialNative&&!initialHidden),appActive:ref(initialApp==='active'),nativeActive:ref(initialNative),pageHidden:ref(false),
  lastFrame:ref(123),needsDraw:ref(false),runRef:ref({mode:'running'}),
  stopAndSave:()=>{stops++;},cancelFrame:()=>{cancels++;},scheduleFrame:()=>{schedules++;},useCallback:fn=>fn,useEffect:fn=>{cleanup=fn();},
  BackHandler:{addEventListener:()=>({remove(){}})}};
 install(env);
 const emit=(key,event={})=>{const fn=listeners.get(key);assert(fn,key);fn(event);};
 return {env,get stops(){return stops;},get cancels(){return cancels;},get schedules(){return schedules;},get active(){return env.foreground.current;},
  native(active){window.__madgerNativeActive=active;emit('w:madger-native-lifecycle',{detail:{active}});},
  visibility(hidden){document.hidden=hidden;emit('d:visibilitychange');},
  app(state){AppState.currentState=state;for(const fn of appListeners)fn(state);},
  hide(){emit('w:pagehide');},show(){emit('w:pageshow');},
  dispose(){cleanup();assert.equal(listeners.size,0);assert.equal(appListeners.size,0);}};
}
const mountRoad=options=>roadLifecycle(env=>vm.runInNewContext(lifecycleCode,env),options);
test('native and document suspension cannot be overridden by another positive lifecycle hint',()=>{
 const h=mountRoad();h.native(false);assert.equal(h.active,false);assert.equal(h.stops,1);
 h.visibility(false);h.app('active');assert.equal(h.active,false);assert.equal(h.stops,1);
 h.visibility(true);h.native(true);assert.equal(h.active,false);assert.equal(h.stops,1);
 h.visibility(false);assert.equal(h.active,true);assert.equal(h.stops,1);assert.equal(h.env.lastFrame.current,null);assert.equal(h.env.needsDraw.current,true);
 h.app('background');h.native(true);assert.equal(h.active,false);assert.equal(h.stops,2);
 h.app('active');assert.equal(h.active,true);h.dispose();
});
test('pagehide veto holds through native and AppState activity until pageshow',()=>{
 const h=mountRoad();h.hide();assert.equal(h.active,false);assert.equal(h.stops,1);
 h.app('active');h.native(true);h.visibility(false);assert.equal(h.active,false);
 h.native(false);h.show();assert.equal(h.active,false);h.native(true);assert.equal(h.active,true);assert.equal(h.stops,1);h.dispose();
});
test('initially suspended native road cannot activate from a document event',()=>{
 const h=mountRoad({initialNative:false});h.visibility(false);h.app('active');assert.equal(h.active,false);assert.equal(h.stops,0);
 h.native(true);assert.equal(h.active,true);h.dispose();
});
test('ordinary browser page lifecycle still vetoes visible AppState and cleans all handlers',()=>{
 const h=mountRoad({host:false});h.hide();h.app('active');assert.equal(h.active,false);h.show();assert.equal(h.active,true);
 h.visibility(true);h.app('active');assert.equal(h.active,false);h.visibility(false);assert.equal(h.active,true);assert.equal(h.stops,2);h.dispose();
});

test('road foreground cancels once and only the last independent veto schedules recovery',()=>{
 const h=mountRoad();
 h.native(false);h.hide();h.app('background');assert.equal(h.cancels,1);assert.equal(h.schedules,0);
 h.native(true);h.show();assert.equal(h.schedules,0);
 h.app('active');assert.equal(h.schedules,1);assert.equal(h.stops,1);h.dispose();
});
test('hidden canvas completion owns no scheduled frame until visible',async()=>{
 const h=contextHarness();h.env.foreground.current=false;
 const load=h.context({});h.loads[0].resolve(h.scene());await load;
 assert.equal(h.frames.length,0);assert.equal(h.env.raf.current,null);assert.equal(h.ready.at(-1),true);
 h.env.foreground.current=true;h.env.scheduleFrame();h.env.scheduleFrame();
 assert.equal(h.frames.length,1);
});
test('canceled and duplicate road callbacks cannot consume a new frame or restart the loop',async()=>{
 const h=contextHarness(),load=h.context({});h.loads[0].resolve(h.scene());await load;
 let ticks=0;h.env.frameTask.current=()=>{ticks++;h.env.scheduleFrame();};
 h.env.foreground.current=false;h.env.cancelFrame();const stale=h.frames[0];
 assert.deepEqual(h.cancelled,[1]);assert.equal(h.env.raf.current,null);
 h.env.foreground.current=true;h.env.scheduleFrame();assert.equal(h.env.raf.current,2);
 stale(10);assert.equal(ticks,0);assert.equal(h.env.raf.current,2);
 h.frames[1](20);assert.equal(ticks,1);assert.equal(h.env.raf.current,3);
 h.frames[1](30);assert.equal(ticks,1);assert.equal(h.env.raf.current,3);
});
test('retired road canvas cannot resume on later foreground or focus',async()=>{
 const h=contextHarness(),load=h.context({});h.loads[0].resolve(h.scene());await load;
 h.env.retireFrame();h.env.scheduleFrame();h.frames[0](10);
 assert.equal(h.frames.length,1);assert.equal(h.env.raf.current,null);assert.equal(h.env.frameTask.current,null);
});
test('unfocused road does not schedule until focus returns, including frame ID zero',()=>{
 const h=contextHarness();let ticks=0;h.env.sceneRef.current=h.scene();h.env.frameTask.current=()=>{ticks++;};
 h.env.focused.current=false;h.env.scheduleFrame();assert.equal(h.frames.length,0);
 h.env.focused.current=true;h.env.requestAnimationFrame=fn=>{h.frames.push(fn);return 0;};
 h.env.scheduleFrame();h.env.scheduleFrame();assert.equal(h.frames.length,1);assert.equal(h.env.raf.current,0);
 h.env.cancelFrame();assert.deepEqual(h.cancelled,[0]);h.frames[0](10);assert.equal(ticks,0);
});

/** Road input must be owned by the visible game surface, not the browser or a modal. */
const roadKeyHelper=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='roadKeyboardCommand');
const roadKeyEffect=screen.body.statements.find(node=>ts.isExpressionStatement(node)&&node.getText(parsed).includes("window.addEventListener('keydown',onKey)"));
assert(roadKeyHelper&&roadKeyEffect,'Expected actual road keyboard policy and registration');
const roadKeyCode=ts.transpileModule(roadKeyHelper.getText(parsed)+'\n'+roadKeyEffect.getText(parsed),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const roadOwners=['caravanActive','riverActive','hubOpen','latchfordOpen','reedbankOpen','millmereOpen','worldMap','journal','crew','shop'];
function mountRoadKeys(mode='running',owner=null,os='web'){
 const events=new Map(),commands=[],runRef={current:{mode}};let cleanup;
 const state=Object.fromEntries(roadOwners.map(name=>[name,name===owner]));
 vm.runInNewContext(roadKeyCode,{...state,runRef,Platform:{OS:os},command:a=>commands.push(a),window:{
  addEventListener(name,fn){assert(!events.has(name));events.set(name,fn);},
  removeEventListener(name,fn){assert.equal(events.get(name),fn);events.delete(name);},
 },useEffect(fn){cleanup=fn();}});
 return {events,commands,press(key,extra={}){
  const event={key,isTrusted:true,defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...extra};
  events.get('keydown')?.(event);return event.defaultPrevented;
 },dispose(){cleanup?.();}};
}
test('actual road keyboard registration preserves every existing command and rejects inactive phases',()=>{
 const keys={'ArrowLeft':'left',a:'left','ArrowRight':'right',d:'right','ArrowUp':'jump',w:'jump',' ':'jump','ArrowDown':'burrow',s:'burrow',b:'burst',p:'pause','Escape':'pause'};
 for(const mode of ['running','countdown','paused']){
  const game=mountRoadKeys(mode);
  for(const [key,action]of Object.entries(keys)){assert.equal(game.press(key),true);assert.equal(game.commands.at(-1),action);}
  assert.equal(game.commands.length,Object.keys(keys).length);game.dispose();assert.equal(game.events.size,0);
 }
 for(const mode of ['ready','upgrade','fork','chamber','won','lost','invalid']){
  const game=mountRoadKeys(mode);
  for(const key of Object.keys(keys))assert.equal(game.press(key),false);
  assert.equal(game.commands.length,0);game.dispose();
 }
 const native=mountRoadKeys('running',null,'android');assert.equal(native.events.size,0);native.dispose();
});
test('actual road keyboard registration rejects shortcuts, composition, other controls and synthetic input',()=>{
 const game=mountRoadKeys();
 for(const extra of [{ctrlKey:true},{altKey:true},{metaKey:true},{isComposing:true},{repeat:true},{isTrusted:false},{defaultPrevented:true}]){
  for(const key of ['a','w','p','ArrowLeft','Escape',' '])assert.equal(game.press(key,extra),Boolean(extra.defaultPrevented));
 }
 for(const selector of ['input','textarea','select','[role="textbox"]','[role="combobox"]','[role="spinbutton"]','[role="slider"]']){
  const target={closest:s=>s.split(',').includes(selector)?{}:null};
  for(const key of ['a','ArrowDown',' '])assert.equal(game.press(key,{target}),false);
 }
 assert.equal(game.press('w',{target:{isContentEditable:true}}),false);
 assert.equal(game.press(' ',{target:{closest:s=>s.includes('button')?{}:null}}),false);
 for(const key of ['constructor','toString','__proto__','Tab'])assert.equal(game.press(key),false);
 assert.equal(game.commands.length,0);
 assert.equal(game.press('ArrowUp'),true);assert.deepEqual(game.commands,['jump']);game.dispose();
});
test('every non-road world surface owns its input until road reentry',()=>{
 for(const owner of roadOwners){
  const covered=mountRoadKeys('paused',owner);
  for(const key of ['ArrowUp','a','p','Escape',' '])assert.equal(covered.press(key),false);
  assert.equal(covered.commands.length,0);covered.dispose();assert.equal(covered.events.size,0);
  const returned=mountRoadKeys('paused');assert.equal(returned.press('Escape'),true);assert.deepEqual(returned.commands,['pause']);returned.dispose();
 }
 // Dependency changes must rebind the effect whenever ownership changes.
 const expression=roadKeyEffect.expression;
 const deps=expression.arguments[1].elements.map(node=>node.getText(parsed));
 for(const owner of roadOwners)assert(deps.includes(owner),'missing ownership dependency '+owner);
});


/** A rejected exact checkpoint must not be hidden by persisting an older
 * profile; an unconfirmed pause without a storage error must offer recovery. */
const retryRoadDeclaration=screen.body.statements.find(node=>declares(node,'retryRoadSave'));
const previousRetry=source.match(/label="Retry save"[^\n]*?onPress=\{(\(\)=>\{if\(store\.getSnapshot\(\)\.saving\)return;stopAndSave\(\);void store\.retry\(\);\})\}/);
const retryRoadCode=ts.transpileModule(retryRoadDeclaration?retryRoadDeclaration.getText(parsed)+'\nexports.retry=retryRoadSave;':'exports.retry='+previousRetry[1]+';',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function retryRoadFixture(mode,{ready=true,saving=false,finished=false,rejected=false}={}){
 const calls=[],saved={ready,saving,error:'save needs attention'},runRef={current:{mode,finished}};
 const store={getSnapshot:()=>saved,retry:()=>{calls.push('profile');saved.saving=true;return Promise.resolve();}};
 const env={exports:{},runRef,store,useCallback:fn=>fn,stopAndSave:()=>{calls.push('checkpoint');if(!rejected)saved.saving=true;return Promise.resolve(!rejected);}};
 vm.runInNewContext(retryRoadCode,env);
 return {calls,saved,retry:env.exports.retry};
}
for(const mode of ['running','countdown','paused','fork','upgrade','chamber']){
 test('road save recovery retries only the exact '+mode+' checkpoint',()=>{
  const h=retryRoadFixture(mode);h.retry();h.retry();assert.deepEqual(h.calls,['checkpoint']);
 });
}
test('rejected road recovery never acknowledges the older profile via a generic write',()=>{
 const h=retryRoadFixture('paused',{rejected:true});h.retry();assert.deepEqual(h.calls,['checkpoint']);assert.equal(h.saved.saving,false);assert.equal(h.saved.error,'save needs attention');
});
for(const [mode,options] of [['ready',{}],['won',{finished:true}],['lost',{finished:true}],['ready',{ready:false}]]){
 test('non-live road recovery retries only the '+mode+' profile '+JSON.stringify(options),()=>{
  const h=retryRoadFixture(mode,options);h.retry();h.retry();assert.deepEqual(h.calls,['profile']);
 });
}
test('pending road recovery does not enqueue another write',()=>{
 const h=retryRoadFixture('paused',{saving:true});h.retry();assert.deepEqual(h.calls,[]);
});
test('an unconfirmed paused checkpoint without a storage error offers an explicit retry',()=>{
 assert(source.includes('{!recoveryConfirmed&&!saved.saving&&!saved.error?<Button label="Retry recovery save" secondary onPress={retryRoadSave}/>:null}'));
});

// The HUD must expose the same disabled resume gate as the modal, rather
// than advertising a second enabled action that the callback cannot honor.
test('road HUD resume advertises the exact recovery and renderer gate',()=>{
 const icon=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='IconButton');
 assert(icon);const iconSource=icon.getText(parsed);
 assert(iconSource.includes('accessibilityState={{selected,disabled}} disabled={disabled}'));
 assert(source.includes("label={active?'Pause expedition':phase==='paused'?'Resume expedition':'Classic games'} disabled={phase==='paused'&&(!ready3d||!recoveryConfirmed)}"));
});

/** A browser can update document.hidden before delivering visibilitychange.
 * Execute the actual road action, frame and lifecycle declarations in that gap.
 * Fixture storage/drawing are not browser or Android acceptance. */
const liveRoadDeclaration=screen.body.statements.find(node=>declares(node,'roadForegroundNow'));
const liveRoadCode=ts.transpileModule(syncDeclaration.getText(parsed)+'\n'+
 (liveRoadDeclaration?liveRoadDeclaration.getText(parsed)+'\nexports.roadForegroundNow=roadForegroundNow;':'')+
 '\nexports.syncForeground=syncForeground;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const liveRoadActions=['command','startRun','continueRun','upgrade','fork','claimChamber','summon'];
const liveRoadActionCode=ts.transpileModule(identityDeclaration.getText(parsed)+'\n'+liveRoadActions.map(name=>screen.body.statements.find(node=>declares(node,name)).getText(parsed)).join('\n')+
 '\nexports.actions={'+liveRoadActions.join(',')+'};',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function liveRoadGapFixture(phase){
 const state={id:'visibility-gap',mode:phase,board:'overgrown',distance:110,route:'main'};
 const h=diagnosticFrameHarness(installDiagnosticFrame,state,{lastFrame:984}),env=h.env;
 const ref=current=>({current}),mutations=[];let cancels=0;
 const mutate=name=>()=>{mutations.push(name);};
 Object.assign(env,{Platform:{OS:'web'},document:{hidden:false},appActive:ref(true),nativeActive:ref(true),pageHidden:ref(false),
  cancelFrame:()=>{cancels++;env.raf.current=null;},ready3d:true,riverActive:false,worldMap:false,mapOwner:ref(null),
  roadActivityReady:()=>true,roadResumeReady:()=>true,roadDecisionReady:()=>true,
  steer:mutate('steer'),jump:mutate('jump'),burrow:mutate('burrow'),burst:mutate('burst'),resume:mutate('resume'),
  freshOvergrownExpedition:()=>{mutations.push('start');throw Error('unexpected departure');},
  chooseUpgrade:mutate('upgrade'),chooseFork:mutate('fork'),resolveChamber:mutate('chamber'),activateHero:mutate('summon'),
  saveRoadBoundary:mutate('decision'),store:{getSnapshot:()=>({ready:true,error:null,profile:{}})}});
 vm.runInNewContext(replacementStopCode,env);env.stopAndSave=env.exports.stopAndSave;
 vm.runInNewContext(liveRoadCode,env);
 if(env.exports.roadForegroundNow)env.roadForegroundNow=env.exports.roadForegroundNow;
 vm.runInNewContext(liveRoadActionCode,env);
 return {h,env,state,mutations,actions:env.exports.actions,sync:env.exports.syncForeground,get cancels(){return cancels;}};
}
for(const phase of ['running','countdown']){
 for(const action of ['frame','left','pause','startRun','continueRun','upgrade','fork','claimChamber','summon']){
  test('live hidden road '+phase+' vetoes '+action+' before notification',()=>{
   const f=liveRoadGapFixture(phase),{h,env,state,actions}=f;
   env.clockRef.current.accumulator=.012;
   env.document.hidden=true; // no event delivered yet
   if(action==='frame')h.tick(1000);
   else if(action==='left'||action==='pause')actions.command(action);
   else if(action==='startRun'||action==='continueRun')actions[action]();
   else actions[action]('snow');
   assert.equal(state.mode,'paused');
   assert.equal(state.distance,110);
   assert.equal(env.foreground.current,false);
   assert.equal(env.clockRef.current.accumulator,0);
   assert.equal(env.lastFrame.current,null);
   assert.equal(env.raf.current,null);
   assert.equal(f.cancels,1);
   assert.equal(h.saves,1);
   assert.equal(h.draws,0);
   assert.deepEqual(h.advances,[]);
   assert.deepEqual(f.mutations,[]);
   f.sync();h.tick(1016); // delayed event and retired frame
   assert.equal(h.saves,1);
   assert.equal(f.cancels,1);
   assert.equal(h.draws,0);
   env.document.hidden=false;
   env.nativeActive.current=false;f.sync();
   assert.equal(env.foreground.current,false);
   env.nativeActive.current=true;f.sync();h.tick(1032);
   assert.equal(state.mode,'paused');
   assert.equal(h.saves,1);
   assert.deepEqual(h.advances,[]);
   assert.equal(h.draws,1);
  });
 }
}


/** Actual lobby entry callbacks; no scene creation, browser or native acceptance. */
const entryNames=['enterHub','enterLatchford','enterReedbank','enterMillmere'];
const entryDeclarations=['settlementEntryReady',...entryNames].map(name=>screen.body.statements.find(node=>declares(node,name))).filter(Boolean);
const entryCode=ts.transpileModule(entryDeclarations.map(node=>node.getText(parsed)).join('\n')+
 '\nexports.actions={'+entryNames.join(',')+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const [index,name] of entryNames.entries()){
 for(const issue of ['hidden','native','focus','unmounted','retired','no-frame','not-ready','river','save','wrong-place','atlas-owner','gate-owner','valid','duplicate']){
  test(name+' owns exactly one live foreground scene: '+issue,()=>{
   const place=['burrow','latchford','reedbank','millmere'][index],calls=[],ref=current=>({current});
   const env={exports:{},useCallback:f=>f,Platform:{OS:'web'},mounted:ref(true),ready3d:true,riverActive:false,
    settlementOwner:ref(null),focused:ref(true),mapOwner:ref(issue==='atlas-owner'?{mode:'atlas'}:issue==='gate-owner'?{mode:'gate'}:null),sceneRef:ref({dispose:()=>calls.push('dispose')}),raf:ref(4),contextGeneration:ref(1),lastFrame:ref(5),
    audioRef:ref({active:()=>calls.push('audio')}),roadForegroundNow:()=>!['hidden','native'].includes(issue),
    store:{getSnapshot:()=>({profile:{world:{at:issue==='wrong-place'?'other':place}}})},runRef:ref({mode:'ready'}),
    roadActivityReady:()=>issue!=='save',millmereEligible:p=>p.world.at==='millmere',
    retireFrame:()=>{calls.push('retire');env.raf.current=null;},setReady3d:()=>calls.push('ready'),
    closeWorldMap:()=>calls.push('map'),setJournal:()=>{},setCrew:()=>{},setShop:()=>{},
    setSettlement:place=>{env.settlementOwner.current={place};calls.push(place==='burrow'?'hub':place);}};
   if(issue==='focus')env.focused.current=false;
   if(issue==='unmounted')env.mounted.current=false;
   if(issue==='retired')env.sceneRef.current=null;
   if(issue==='no-frame')env.raf.current=null;
   if(issue==='not-ready')env.ready3d=false;
   if(issue==='river')env.riverActive=true;
   vm.runInNewContext(entryCode,env);
   env.exports.actions[name]();
   if(issue==='duplicate')env.exports.actions[name]();
   const accepted=issue==='valid'||issue==='duplicate';
   assert.deepEqual(calls,accepted?['retire','dispose','ready','audio','map',place==='burrow'?'hub':place]:[]);
   assert.equal(env.contextGeneration.current,accepted?2:1);
   assert.equal(env.lastFrame.current,accepted?null:5);
  });
 }
}

/** A queued atlas input owns only the specific map opening and departure place. */
const atlasNames=['setWorldMap','closeWorldMap','closeOwnedMap','forgetAtlasIntent','startRun'];
const atlasCode=ts.transpileModule(identityDeclaration.getText(parsed)+'\n'+atlasNames.map(name=>screen.body.statements.find(node=>declares(node,name)).getText(parsed)).join('\n')+
 '\nexports.actions={'+atlasNames.join(',')+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const issue of ['closed','reopened','moved','no-receipt','burrow-atlas','burrow-gate','valid-road','valid-river','stale-river','stale-close']){
 test('atlas departure receipt: '+issue,()=>{
  const place=issue.startsWith('burrow-')?'burrow':issue.includes('river')?'reedbank':'latchford';
  const profile={world:{at:place}},calls=[],ref=current=>({current}),sentinel=Error('road entered');
  const env={exports:{},useCallback:f=>f,mapOwner:ref(null),atlasIntent:ref(null),mapSerial:ref(0),setMapReceipt:()=>{},worldMap:'atlas',
   Platform:{OS:'web'},riverActive:false,ready3d:true,focused:ref(true),sceneRef:ref({}),raf:ref(1),roadForegroundNow:()=>true,
   runRef:ref({mode:'ready'}),roadActivityReady:()=>true,travelSeed:n=>n,riverMapDeparture:()=>true,
   freshOvergrownExpedition:()=>{calls.push('road');throw sentinel;},
   store:{getSnapshot:()=>({profile}),cancelGateDeparture:()=>calls.push('close'),departRiver:()=>{calls.push('river');return true;}}};
  vm.runInNewContext(atlasCode,env);
  const a=env.exports.actions;a.setWorldMap(issue==='burrow-gate'?'gate':'atlas');
  const old=env.mapOwner.current;
  if(['closed','reopened','stale-river','stale-close'].includes(issue))a.closeWorldMap();
  if(['reopened','stale-river','stale-close'].includes(issue))a.setWorldMap('atlas');
  if(issue==='moved')profile.world.at='millmere';
  if(issue==='stale-close'){const current=env.mapOwner.current;a.closeOwnedMap(old);assert.equal(env.mapOwner.current,current);assert.deepEqual(calls,['close']);return;}
  const route=issue.includes('river')?'WAY-03':place==='burrow'?'WAY-01':'WAY-04';
  const receipt=issue==='no-receipt'?undefined:old;
  const road=issue==='burrow-gate'||issue==='valid-road';
  if(road)assert.throws(()=>a.startRun(route,receipt),e=>e===sentinel);
  else assert.doesNotThrow(()=>a.startRun(route,receipt));
  assert.equal(calls.filter(c=>c==='road').length,road?1:0);
  assert.equal(calls.filter(c=>c==='river').length,issue==='valid-river'?1:0);
 });
}

test('accepted journeys alone carry itinerary and stale map cannot clear the next one',()=>{
 const ref=current=>({current}),intent={target:'millmere',outwardRiver:true};
 for(const scenario of ['road','river','denied','stale','clear']){
  const profile={world:{at:scenario==='river'?'reedbank':'latchford'},heroShards:{},upgrades:{},heroUnlocks:{}};
  const calls=[],accepted=scenario!=='denied';let status='needs-river';
  const env={exports:{},useCallback:f=>f,mapOwner:ref(null),atlasIntent:ref(null),mapSerial:ref(0),setMapReceipt:()=>{},
   // Policy is tested separately with the actual profile module.
   remainingAtlasIntent:(value,at,s)=>s==='ready'?null:value,recordsHouseAtlasStatus:()=>status,
   Platform:{OS:'web'},riverActive:false,ready3d:true,focused:ref(true),sceneRef:ref({setCourse(){}}),raf:ref(1),roadForegroundNow:()=>true,
   runRef:ref({mode:'ready'}),roadActivityReady:()=>true,travelSeed:n=>n,riverMapDeparture:()=>true,
   freshOvergrownExpedition:()=>({mode:'ready'}),routeById:()=>({}),destination:()=> 'millmere',transitBoardForJourney:()=>undefined,begin:n=>{n.mode='countdown';},
   courseRef:ref(null),buildExpeditionCourse:()=>[],clockRef:ref(null),createClock:()=>({}),lastFrame:ref(null),lastSave:ref(0),finishedBanked:ref(''),
   setBanner(){},setJournal(){},setCrew(){},setShop(){},audioRef:ref(null),saveRoadBoundary(){},
   store:{getSnapshot:()=>({profile}),cancelGateDeparture(){},depart:()=>{calls.push('road');return accepted;},departRiver:()=>{calls.push('river');return accepted;}}};
  vm.runInNewContext(atlasCode,env);const a=env.exports.actions;a.setWorldMap('atlas');const old=env.mapOwner.current;
  if(scenario==='stale'){a.closeWorldMap();a.setWorldMap('atlas');}
  a.startRun(scenario==='river'?'WAY-03':'WAY-04',old,intent);
  if(scenario==='stale'||scenario==='denied'){assert.equal(env.atlasIntent.current,null);assert.equal(calls.length,scenario==='stale'?0:1);continue;}
  assert.equal(env.atlasIntent.current,intent);profile.world.at='reedbank';a.setWorldMap('atlas');const next=env.mapOwner.current;
  assert.equal(next.intent,intent);assert.notEqual(next.serial,old.serial);a.forgetAtlasIntent(old);assert.equal(env.atlasIntent.current,intent);
  if(scenario==='clear'){a.forgetAtlasIntent(next);assert.equal(env.atlasIntent.current,null);continue;}
  status='ready';profile.world.at='millmere';a.setWorldMap('atlas');assert.equal(env.mapOwner.current.intent,null);assert.equal(env.atlasIntent.current,null);
 }
});

/** A delayed lobby atlas press must not replace a gate receipt or cover live gameplay. */
const lobbyAtlasDeclaration=screen.body.statements.find(node=>declares(node,'openLobbyAtlas'));
const lobbyAtlasCode=ts.transpileModule(lobbyAtlasDeclaration.getText(parsed)+'\nexports.open=openLobbyAtlas;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const issue of ["valid-ready","valid-finished","save-loading","save-error-planning","hidden","unfocused","unmounted","no-scene","no-frame","not-ready3d","river-screen","river-pending","road-checkpoint","road-journey","running","countdown","paused","fork","chamber","upgrade","gate-owner","atlas-owner","duplicate"]){
 test('lobby atlas ownership: '+issue,()=>{
  const ref=current=>({current}),snapshot={ready:issue!=='save-loading',error:issue==='save-error-planning'?'save error':null,profile:{riverJourney:issue==='river-pending'?{}:null,checkpoint:issue==='road-checkpoint'?{}:null,world:{journey:issue==='road-journey'?{}:null}}};
  const mode=['running','countdown','paused','fork','chamber','upgrade'].includes(issue)?issue:issue==='valid-finished'?'won':'ready';
  const env={exports:{},store:{getSnapshot:()=>snapshot},runRef:ref({mode,finished:issue==='valid-finished'}),
   mounted:ref(issue!=='unmounted'),focused:ref(issue!=='unfocused'),roadForegroundNow:()=>issue!=='hidden',
   riverActive:issue==='river-screen',ready3d:issue!=='not-ready3d',sceneRef:ref(issue==='no-scene'?null:{}),raf:ref(issue==='no-frame'?null:1),
   mapOwner:ref(issue==='gate-owner'?{mode:'gate'}:issue==='atlas-owner'?{mode:'atlas'}:null)};
  const original=env.mapOwner.current,calls=[];
  env.setWorldMap=mode=>{calls.push(mode);env.mapOwner.current={mode};};
  vm.runInNewContext(lobbyAtlasCode,env);env.exports.open();
  if(issue==='duplicate')env.exports.open();
  const allowed=['valid-ready','valid-finished','save-error-planning','duplicate'].includes(issue);
  assert.deepEqual(calls,allowed?['atlas']:[]);
  if(!allowed)assert.equal(env.mapOwner.current,original);
 });
}

/** The covered lobby may not launch an unrelated expedition from a queued tap. */
for(const mode of [null,'atlas','gate']){
 test('ordinary expedition respects current atlas owner: '+mode,()=>{
  const ref=current=>({current}),calls=[],sentinel=Error('road entered');
  const owner=mode?{mode,from:'burrow'}:null;
  const env={exports:{},useCallback:f=>f,mapOwner:ref(owner),store:{getSnapshot:()=>({profile:{world:{at:'burrow'}}})},
   riverActive:false,ready3d:true,focused:ref(true),sceneRef:ref({}),raf:ref(1),roadForegroundNow:()=>true,
   runRef:ref({mode:'ready'}),roadActivityReady:()=>true,freshOvergrownExpedition:()=>{calls.push('road');throw sentinel;}};
  vm.runInNewContext(atlasCode,env);
  if(mode)assert.doesNotThrow(()=>env.exports.actions.startRun());
  else assert.throws(()=>env.exports.actions.startRun(),e=>e===sentinel);
  assert.deepEqual(calls,mode?[]:['road']);assert.equal(env.mapOwner.current,owner);
 });
}

/** Actual parent departure callbacks consume only the current durable opening. */
const departureNames=['acceptSettlementExit','leaveHub','leaveLatchford','leaveReedbank','leaveMillmere'];
const departureCode=ts.transpileModule(['setSettlement',...departureNames].map(name=>screen.body.statements.find(node=>declares(node,name)).getText(parsed)).join('\n')+'\nexports.actions={'+departureNames.join(',')+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const [index,name] of departureNames.slice(1).entries())for(const issue of ['valid','duplicate','stale-opening','wrong-place','unmounted','saving','error','not-ready','checkpoint','journey','river','missing'])test(name+' acknowledges exact settlement exit: '+issue,()=>{
 const place=['burrow','latchford','reedbank','millmere'][index],ref=current=>({current}),receipt={place},calls=[];
 const snapshot={ready:issue!=='not-ready',saving:issue==='saving',error:issue==='error'?'disk':null,profile:{checkpoint:issue==='checkpoint'?{}:null,riverJourney:issue==='river'?{}:null,world:{at:issue==='wrong-place'?'other':place,journey:issue==='journey'?{}:null}}};
 const env={exports:{},useCallback:f=>f,mounted:ref(issue!=='unmounted'),settlementReceipt:issue==='missing'?null:receipt,settlementOwner:ref(issue==='stale-opening'?{place}:receipt),store:{getSnapshot:()=>snapshot},millmereEligible:()=>true,lastFrame:ref(7),needsDraw:ref(false),setContextKey:()=>calls.push('context'),closeWorldMap:()=>calls.push('close'),setWorldMap:mode=>calls.push(mode),setShop:()=>calls.push('shop'),setSettlementReceipt:next=>{assert.equal(next,null);calls.push('consume');}};
 vm.runInNewContext(departureCode,env);const accepted=issue==='valid'||issue==='duplicate';assert.equal(env.exports.actions[name]('map'),accepted);
 if(issue==='duplicate')assert.equal(env.exports.actions[name]('map'),false);
 assert.deepEqual(calls,accepted?(place==='burrow'?['consume','context','gate']:['consume','context','close','atlas']):[]);assert.equal(env.lastFrame.current,accepted?null:7);assert.equal(env.needsDraw.current,accepted);
});

test('settlement owner is replaced even when the same place is reopened',()=>{
 const declaration=screen.body.statements.find(node=>declares(node,'setSettlement'));
 const code=ts.transpileModule(declaration.getText(parsed)+'\nexports.set=setSettlement;',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const env={exports:{},useCallback:f=>f,settlementOwner:{current:null},setSettlementReceipt:next=>assert.equal(env.settlementOwner.current,next)};
 vm.runInNewContext(code,env);env.exports.set('burrow');const old=env.settlementOwner.current;
 env.exports.set(null);assert.equal(env.settlementOwner.current,null);env.exports.set('burrow');assert.notEqual(env.settlementOwner.current,old);assert.equal(env.settlementOwner.current.place,'burrow');
});

/** Arrival consumes the exact voyage screen only after the durable terminal outcome. */
const riverExitCode=ts.transpileModule(screen.body.statements.find(node=>declares(node,'leaveRiver')).getText(parsed)+'\nexports.leave=leaveRiver;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
for(const outcome of ['docked','lost'])for(const issue of ['valid','duplicate','stale','unmounted','missing','not-ready','saving','error','pending','checkpoint','road','unearned','wrong-place','wrong-report','wrong-route'])test(outcome+' river arrival receipt: '+issue,()=>{
 const ref=current=>({current}),receipt={runId:'earned-voyage'},calls=[];
 const profile={world:{at:issue==='wrong-place'?'burrow':outcome==='docked'?'millmere':'reedbank',completed:issue==='wrong-route'?[]:['WAY-03'],journey:issue==='road'?{}:null},completedIds:issue==='unearned'?[]:[receipt.runId],riverArrival:{runId:issue==='wrong-report'?'older-voyage':receipt.runId},riverJourney:issue==='pending'?receipt:null,checkpoint:issue==='checkpoint'?{}:null};
 const originalOwner=issue==='stale'?{...receipt}:receipt;
 const env={exports:{},useCallback:f=>f,mounted:ref(issue!=='unmounted'),riverScreen:issue==='missing'?null:receipt,riverOwner:ref(originalOwner),store:{getSnapshot:()=>({ready:issue!=='not-ready',saving:issue==='saving',error:issue==='error'?'disk':null,profile})},runRef:ref({}),courseRef:ref([]),clockRef:ref({}),lastFrame:ref(7),needsDraw:ref(false),freshOvergrownExpedition:()=>({}),buildOvergrownCourse:()=>[],createClock:()=>({}),setContextKey:()=>calls.push('context'),setBanner:()=>calls.push('banner'),publish:()=>calls.push('publish'),setRiverScreen:()=>calls.push('consume'),setWorldMap:mode=>calls.push(mode)};
 vm.runInNewContext(riverExitCode,env);
 const accepted=['valid','duplicate'].includes(issue)||(outcome==='lost'&&['wrong-report','wrong-route'].includes(issue));
 assert.equal(env.exports.leave(outcome),accepted);
 if(issue==='duplicate')assert.equal(env.exports.leave(outcome),false);
 assert.deepEqual(calls,accepted?['context','banner','publish','consume','atlas']:[]);
 assert.equal(env.riverOwner.current,accepted?null:originalOwner);
 assert.equal(env.lastFrame.current,accepted?null:7);
});

/** The road exit's durable acknowledgement must still own the road surface. */
const roadExitDeclaration=screen.body.statements.find(node=>declares(node,'exit'));
assert(roadExitDeclaration,'Expected actual road exit callback');
const roadExitCode=ts.transpileModule(roadExitDeclaration.getText(parsed)+'\nexports.exit=exit;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function roadExitHarness(native=true){
 const ref=current=>({current}),actions=[],warnings=[],writes=[],snapshot={profile:{riverJourney:null},error:null};
 let complete;
 const env={exports:{},mounted:ref(true),focused:ref(true),mapSerial:ref(0),contextGeneration:ref(1),mapOwner:ref(null),settlementOwner:ref(null),riverOwner:ref(null),caravanOwner:ref(false),
  exitInFlight:ref(false),runRef:ref({id:'lobby',mode:'ready'}),snapshot,store:{getSnapshot:()=>snapshot},
  setExitWarning:v=>warnings.push(v),stopAndSave:()=>{writes.push('save');return Promise.resolve(true);},
  confirmRoadExit:()=>new Promise(resolve=>{complete=resolve;}),
  nativeGameHost:()=>native?{postMessage:m=>actions.push(m)}:null,router:{replace:m=>actions.push(m)},useCallback:fn=>fn};
 vm.runInNewContext(roadExitCode,env);
 return {env,actions,warnings,writes,exit:env.exports.exit,complete:value=>complete(value),hasConfirmation:()=>Boolean(complete)};
}
const competingRoadExitSurfaces=[
 ['unmounted',e=>{e.mounted.current=false;}],['unfocused',e=>{e.focused.current=false;}],
 ['atlas',e=>{e.mapOwner.current={};}],['settlement',e=>{e.settlementOwner.current={};}],
 ['river screen',e=>{e.riverOwner.current={};}],['pending river',e=>{e.snapshot.profile.riverJourney={};}],
 ['restored caravan',e=>{e.snapshot.profile.caravanJourney={};}],
 ['unacknowledged caravan write',e=>{e.snapshot.caravanWritePending=true;}],
 // The terminal write has already cleared active intent and its pending flag,
 // but the journal still owns the viewport until the player returns to the world.
 ['acknowledged caravan terminal surface',e=>{e.caravanOwner.current=true;e.snapshot.profile.caravanReceipt={runId:'caravan'};}],
];
for(const [label,takeOwnership] of competingRoadExitSurfaces){
 test('queued road exit cannot start behind '+label,async()=>{
  const h=roadExitHarness();takeOwnership(h.env);const pending=h.exit();
  // Resolve a mistakenly initiated confirmation so a failing test never hangs.
  if(h.hasConfirmation())h.complete(true);
  assert.equal(await pending,false);assert.deepEqual(h.writes,[]);assert.deepEqual(h.actions,[]);assert.deepEqual(h.warnings,[]);
 });
}
for(const [label,takeOwnership] of [...competingRoadExitSurfaces,
 ['map opened and closed',e=>{e.mapSerial.current++;}],['canvas replaced',e=>{e.contextGeneration.current++;}]]){
 for(const confirmed of [true,false])test('road exit acknowledgement cannot retire '+label+' (saved='+confirmed+')',async()=>{
  const h=roadExitHarness(),pending=h.exit();takeOwnership(h.env);h.complete(confirmed);
  assert.equal(await pending,false);assert.deepEqual(h.actions,[]);assert.deepEqual(h.warnings,[false]);assert.equal(h.env.exitInFlight.current,false);
 });
}
test('historical caravan receipt alone does not block an ordinary road exit',async()=>{
 const h=roadExitHarness();h.env.snapshot.profile.caravanReceipt={runId:'old-caravan'};
 const pending=h.exit();assert.equal(h.hasConfirmation(),true);h.complete(true);
 assert.equal(await pending,true);assert.deepEqual(h.writes,['save']);assert.deepEqual(h.actions,['{"type":"exit"}']);
});
for(const native of [true,false])test('owned road exit confirms once using '+(native?'native host':'browser router'),async()=>{
 const h=roadExitHarness(native),pending=h.exit();assert.equal(await h.exit(),false);assert.deepEqual(h.writes,['save']);
 h.complete(true);assert.equal(await pending,true);assert.deepEqual(h.actions,[native?'{"type":"exit"}':'/legacy']);assert.equal(h.env.exitInFlight.current,false);
});
for(const error of [null,'write failed'])test('owned rejected road exit preserves recovery UI ('+error+')',async()=>{
 const h=roadExitHarness(),pending=h.exit();h.env.snapshot.error=error;h.complete(false);
 assert.equal(await pending,false);assert.deepEqual(h.actions,[]);assert.deepEqual(h.warnings,error?[false]:[false,true]);assert.equal(h.env.exitInFlight.current,false);
});

/** A voyage's own exact acknowledged save is a distinct exit boundary. */
const voyageNavigationDeclaration=screen.body.statements.find(node=>declares(node,'exitRiver'));
assert(voyageNavigationDeclaration,'Expected actual voyage exit callback');
const voyageNavigationCode=ts.transpileModule(voyageNavigationDeclaration.getText(parsed)+'\nexports.exit=exitRiver;',{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
const riverBoundarySource=fs.readFileSync(path.join(__dirname,'../src/game/expedition/river-boundary.ts'),'utf8');
const riverBoundaryExports={};
vm.runInNewContext(ts.transpileModule(riverBoundarySource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
 exports:riverBoundaryExports,require:name=>name==='./river'?{restoreRiver:s=>({...s})}:name==='./river-journey'?{}:assert.fail(name)
});
function voyageNavigationHarness(mode='paused',native=true){
 const ref=current=>({current}),actions=[],state={seed:19,tick:42,mode},receipt={runId:'voyage',state:{...state,tick:0}};
 const profile={riverJourney:{runId:receipt.runId,state:{...state}},checkpoint:null,world:{at:'reedbank',completed:[]},completedIds:[]};
 const snapshot={ready:true,saving:false,error:null,profile};
 const env={exports:{},useCallback:f=>f,mounted:ref(true),focused:ref(true),riverScreen:receipt,riverOwner:ref(receipt),
  mapOwner:ref(null),settlementOwner:ref(null),exitInFlight:ref(false),riverExitRequested:ref(null),store:{getSnapshot:()=>snapshot},
  riverCheckpointConfirmed:riverBoundaryExports.riverCheckpointConfirmed,nativeGameHost:()=>native?{postMessage:m=>actions.push(m)}:null,
  router:{replace:m=>actions.push(m)}};
 vm.runInNewContext(voyageNavigationCode,env);
 return {env,receipt,state,snapshot,profile,actions,exit:env.exports.exit};
}
for(const mode of ['paused','docked','lost'])for(const native of [true,false])test(mode+' exact voyage save exits once via '+(native?'native':'browser'),async()=>{
 const h=voyageNavigationHarness(mode,native);
 assert.equal(await h.exit(h.receipt.runId,h.state),true);assert.equal(await h.exit(h.receipt.runId,h.state),false);
 assert.deepEqual(h.actions,[native?'{"type":"exit"}':'/legacy']);assert.equal(h.env.riverOwner.current,h.receipt);
});
for(const [label,change] of [
 ['unmounted',h=>{h.env.mounted.current=false;}],['unfocused',h=>{h.env.focused.current=false;}],
 ['stale screen',h=>{h.env.riverOwner.current={...h.receipt};}],['atlas',h=>{h.env.mapOwner.current={};}],
 ['settlement',h=>{h.env.settlementOwner.current={};}],['road exit pending',h=>{h.env.exitInFlight.current=true;}],
 ['wrong run',h=>{h.profile.riverJourney.runId='other';}],['wrong seed',h=>{h.state.seed++;}],
 ['wrong tick',h=>{h.state.tick++;}],['running',h=>{h.state.mode='running';h.profile.riverJourney.state.mode='running';}],
 ['saving',h=>{h.snapshot.saving=true;}],['not ready',h=>{h.snapshot.ready=false;}],
 ['save error',h=>{h.snapshot.error='disk';}],['road checkpoint',h=>{h.profile.checkpoint={};}],
 ['road journey',h=>{h.profile.world.journey={};}],['removed journey',h=>{h.profile.riverJourney=null;}]
])test('voyage exit rejects '+label,async()=>{
 const h=voyageNavigationHarness();change(h);assert.equal(await h.exit(h.receipt.runId,h.state),false);
 assert.deepEqual(h.actions,[]);assert.equal(h.env.riverExitRequested.current,null);
});
for(const mode of ['docked','lost'])for(const issue of ['valid','unearned','wrong-place','wrong-receipt','wrong-route','saving'])test(mode+' already settled voyage exit: '+issue,async()=>{
 const h=voyageNavigationHarness(mode);
 h.profile.riverJourney=null;h.profile.completedIds=issue==='unearned'?[]:[h.receipt.runId];
 h.profile.world={at:issue==='wrong-place'?'burrow':mode==='docked'?'millmere':'reedbank',completed:issue==='wrong-route'?[]:['WAY-03']};
 h.profile.riverArrival={runId:issue==='wrong-receipt'?'other':h.receipt.runId};h.snapshot.saving=issue==='saving';
 const accepted=issue==='valid'||(mode==='lost'&&['wrong-receipt','wrong-route'].includes(issue));
 assert.equal(await h.exit(h.receipt.runId,h.state),accepted);assert.equal(h.actions.length,accepted?1:0);
});
test('a rejected native navigation can retry its exact voyage',async()=>{
 const h=voyageNavigationHarness(),host=h.env.nativeGameHost;
 h.env.nativeGameHost=()=>({postMessage(){throw Error('host interrupted');}});
 await assert.rejects(h.exit(h.receipt.runId,h.state),/host interrupted/);assert.equal(h.env.riverExitRequested.current,null);
 h.env.nativeGameHost=host;assert.equal(await h.exit(h.receipt.runId,h.state),true);assert.deepEqual(h.actions,['{"type":"exit"}']);
});

test('restored caravan cancels an in-flight road canvas before installation',async()=>{
 const h=contextHarness(),scene=h.scene(),load=h.context({});
 h.env.caravanOwner.current=true;h.loads[0].resolve(scene);await load;
 assert.equal(scene.disposals,1);assert.equal(scene.draws,0);assert.equal(h.env.sceneRef.current,null);assert.equal(h.frames.length,0);
});
