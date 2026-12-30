'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'src/game/expedition/render-observation.ts'),'utf8');
const moduleExports={};vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:moduleExports});
const {renderSnapshot,renderObservationKey,renderObservationInterval}=moduleExports;
const app=fs.readFileSync(path.join(root,'src/app/expedition.tsx'),'utf8');
const ast=ts.createSourceFile('expedition.tsx',app,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let nativeBlock;
(function visit(n){if(ts.isIfStatement(n)&&n.expression.getText(ast)==='nativeGameHost()&&renderedSnapshot.current'&&n.getText(ast).includes('MADGER_OFFLINE_FRAME')){assert.equal(nativeBlock,undefined);nativeBlock=n.getText(ast);}ts.forEachChild(n,visit);})(ast);
assert(nativeBlock,'Missing actual native observation frame block');
const execute=new vm.Script(nativeBlock);
const state=()=>({id:'run-1',mode:'running',board:'overgrown',distance:0,lane:0,y:0,slide:0,x:0,time:0,coins:0,gems:0,hp:3,lives:0,shields:0,keys:0,used:[1,2],heroShards:{snow:1},route:'main',score:0,transitBoard:{id:'way02-raised-causeway',revision:1}});

test('heartbeat identity exactly matches existing snapshot action precedence across modes and lanes',()=>{
 for(const mode of ['ready','countdown','running','paused','fork','chamber','upgrade','won','lost'])for(const lane of [-1,0,1])for(const y of [0,.1,.1001,2])for(const slide of [0,.2]){
  const s={...state(),mode,lane,y,slide};const current=renderSnapshot(s);
  assert.equal(renderObservationKey(s),current.runId+':'+current.mode+':'+current.lane+':'+current.action);
 }
});

test('actual frame block skips current snapshot and hint scans only on non-emitting frames, preserving exact output',()=>{
 const frames=600,s=state(),rendered={current:{at:17,runId:'rendered-earlier',distance_m:0}},lastObservation={current:0},lastObservedAction={current:''},courseRef={current:[]};
 let snapshotCalls=0,hintCalls=0;const logs=[],expected=[];let oldAt=0,oldKey='';
 const hint=(x)=>'visible hint '+Math.floor(x.distance);
 const context=vm.createContext({s,renderedSnapshot:rendered,lastObservation,lastObservedAction,courseRef,nativeGameHost:()=>true,renderObservationKey,renderObservationInterval,renderSnapshot:(...a)=>{snapshotCalls++;return renderSnapshot(...a);},nearbyHint:x=>{hintCalls++;return hint(x);},Date:{now:()=>context.timestamp+10000},console:{info:(...a)=>logs.push(a)}});
 for(let i=0;i<frames;i++){
  const timestamp=i*16;context.timestamp=timestamp;s.distance=i*.9;s.time=i*.016;s.score=i*3;
  if(i===35)s.lane=1;if(i===60)s.y=.1001;if(i===72)s.y=.1;if(i===80)s.slide=.4;if(i===96)s.slide=0;
  if(i===180)s.mode='paused';if(i===220)s.mode='running';if(i===390)s.id='run-2';if(i===560)s.mode='won';
  if(i===250)s.transitBoard={id:'way04-canal-service-road',revision:1};if(i===500)s.transitBoard=undefined;
  if(i%10===0)s.used.push(i);
  const current=renderSnapshot(s,hint(s)),key=current.runId+':'+current.mode+':'+current.lane+':'+current.action;
  if(timestamp-oldAt>=renderObservationInterval(s)||key!==oldKey){oldAt=timestamp;oldKey=key;expected.push(['MADGER_OFFLINE_FRAME',JSON.stringify({observedAt:timestamp+10000,rendered:rendered.current,current})]);}
  execute.runInContext(context);
 }
 assert.deepEqual(logs,expected);assert.equal(snapshotCalls,expected.length);assert.equal(hintCalls,expected.length);assert(snapshotCalls<frames/5);
 assert.equal(lastObservation.current,oldAt);assert.equal(lastObservedAction.current,oldKey);
 console.log(`Native observation fixture: ${frames} frames, ${snapshotCalls} current snapshots and hint scans instead of ${frames}; identical ${logs.length} log records`);
});

test('browser host and missing completed draw never construct native telemetry',()=>{
 for(const [native,rendered] of [[false,{at:1}],[true,null]]){
  const fail=()=>{throw Error('Unexpected telemetry work');};
  execute.runInNewContext({nativeGameHost:()=>native,renderedSnapshot:{current:rendered},renderSnapshot:fail,renderObservationKey:fail,nearbyHint:fail});
 }
});

test('standing and burrowing on the solid raised terrace do not report a jump',()=>{
 for(const [slide,action] of [[0,'running'],[.2,'burrowing']]){
  const s={...state(),transitBoard:undefined,route:'ridge',y:.9,groundHeight:.9,slide};
  assert.equal(renderSnapshot(s).action,action);
  assert.equal(renderObservationKey(s),'run-1:running:0:'+action);
 }
});
test('real airborne pose above the terrace reports jumping, then landing changes the heartbeat identity',()=>{
 const s={...state(),transitBoard:undefined,route:'ridge',y:1.2,groundHeight:.9,slide:0};
 assert.equal(renderSnapshot(s).action,'jumping');
 const airborne=renderObservationKey(s);s.y=.9;
 assert.equal(renderSnapshot(s).action,'running');assert.notEqual(renderObservationKey(s),airborne);
});
test('flat roads and legacy checkpoints preserve the original action labels',()=>{
 for(const groundHeight of [undefined,0])for(const y of [0,.1,.1001,2])for(const slide of [0,.2]){
  const s={...state(),groundHeight,y,slide};const expected=y>.1?'jumping':slide>0?'burrowing':'running';
  assert.equal(renderSnapshot(s).action,expected);assert.equal(renderObservationKey(s),'run-1:running:0:'+expected);
 }
});

test('only already-rendered Deep barricade and gap warnings within visible range increase native cadence',()=>{
 const s={...state(),transitBoard:undefined,route:'deep',distance:316};
 for(const cue of ['BARRICADE · JUMP OR BURST','BROKEN TRAIL · JUMP'])for(const metres of [1,8,12,18,19,23,31,32])assert.equal(renderObservationInterval(s,`${cue} · ${metres}m`),100);
 for(const hint of [undefined,'BARRICADE · JUMP OR BURST · 33m','BARRICADE · JUMP OR BURST · 0m','BARRICADE · JUMP · 12m','BROKEN TRAIL · BURROW · 12m','BROKEN TRAIL · JUMP · 33m','BROKEN TRAIL · JUMP · 0m','FRESH CLAW MARKS UNDER THE BANK'])assert.equal(renderObservationInterval(s,hint),500);
 assert.equal(renderObservationInterval(s,'BARRICADE · JUMP OR BURST · 12m · LEFT OPEN'),100);
 assert.equal(renderObservationInterval(s,'BROKEN TRAIL · JUMP · 12m · LEFT/RIGHT OPEN'),100);
 assert.equal(renderObservationInterval(s,'BROKEN TRAIL · JUMP · 12m · RIGHT/LEFT OPEN'),500);
 for(const change of [{mode:'paused'},{mode:'lost'},{route:'rootway'},{board:undefined}])assert.equal(renderObservationInterval({...s,...change},'BARRICADE · JUMP OR BURST · 12m'),500);
 assert.equal(renderObservationInterval({...s,distance:130,route:'main'}),80);
 // Exercise the actual native frame block: an existing completed draw can
 // trigger emission at 100ms but never a newly minted rendered timestamp.
 const records=[],rendered={current:{at:17,runId:s.id,hint:'BROKEN TRAIL · JUMP · 23m'}};
 const context=vm.createContext({s,renderedSnapshot:rendered,lastObservation:{current:0},lastObservedAction:{current:renderObservationKey(s)},courseRef:{current:[]},nativeGameHost:()=>true,renderObservationKey,renderObservationInterval,renderSnapshot,nearbyHint:()=>rendered.current.hint,Date:{now:()=>12345},console:{info:(...args)=>records.push(args)}});
 for(const timestamp of [99,100,199,200]){context.timestamp=timestamp;execute.runInContext(context);}
 assert.equal(records.length,2);
 assert(records.every(record=>JSON.parse(record[1]).rendered.at===17));
});

test('native jump command diagnostics distinguish ownership vetoes, actual takeoff and physics refusal without changing input',()=>{
 const screen=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='ExpeditionScreen');
 const declaration=screen.body.statements.find(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)==='command'));
 assert(declaration,'Expected actual road command callback');
 const coreText=fs.readFileSync(path.join(root,'src/game/expedition/core.ts'),'utf8');
 const coreAst=ts.createSourceFile('core.ts',coreText,ts.ScriptTarget.Latest,true);
 const jumpDeclaration=coreAst.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='jump');
 assert(jumpDeclaration,'Expected actual jump physics');
 const js=ts.transpileModule(jumpDeclaration.getText(coreAst).replace(/^export /,'')+'\n'+declaration.getText(ast)+'\nexports.command=command;',{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText;
 const cases=[
  ['save-not-ready',e=>e.save.ready=false],['save-error',e=>e.save.error='error'],
  ['caravan-write',e=>e.save.caravanWritePending=true],['caravan-owner',e=>e.save.profile.caravanJourney={}],
  ['unfocused',e=>e.focused.current=false],['no-scene',e=>e.sceneRef.current=null],
  ['no-frame',e=>e.raf.current=null],['background',e=>e.foreground=false],
  ['decision',e=>e.decisionReceipt.current={}],[null,()=>{}]
 ];
 const states=[{}, {mode:'countdown'}, {vy:-1,y:1}, {vy:1,y:1}, {slide:.5}];
 for(const [veto,configure] of cases)for(const initial of states)for(const native of [false,true])for(const brokenSink of [false,true]){
  const s={id:'run-test',mode:'running',time:1,distance:189,lane:0,y:0,vy:0,slide:0,lastJumpAt:-100,jumpBuffer:0,...initial};
  const logs=[],calls=[],env={exports:{},useCallback:f=>f,runRef:{current:s},save:{ready:true,profile:{}},focused:{current:true},sceneRef:{current:{}},raf:{current:1},decisionReceipt:{current:null},foreground:true,
   Date:{now:()=>123},nativeGameHost:()=>native,console:{info:(...args)=>{if(brokenSink)throw Error('diagnostic unavailable');logs.push(args);}},
   roadForegroundNow:()=>{calls.push('foreground');return env.foreground;},store:{getSnapshot:()=>env.save},
   event:(_state,events,kind)=>events.push({kind}),onEvents:events=>calls.push(events.map(e=>e.kind).join(',')),publish:()=>calls.push('publish'),
   stopAndSave:()=>{throw Error('jump must not save');}
  };
  configure(env);vm.runInNewContext(js,env);env.exports.command('jump');
  const takeoff=!veto&&initial.mode!=='countdown'&&!initial.vy&&!initial.slide;
  assert.equal(s.lastJumpAt,takeoff?1:-100);
  assert.equal(s.jumpBuffer,!veto&&initial.vy<0?.12:0);
  assert.equal(calls.includes('publish'),!veto);
  assert.equal(calls.includes('foreground'),!veto||veto==='background'||veto==='decision');
  assert.equal(logs.length,native&&!brokenSink?1:0);
  if(logs.length){
   assert.equal(logs[0][0],'MADGER_OFFLINE_JUMP_COMMAND');const p=JSON.parse(logs[0][1]);
   assert.equal(p.runId,'run-test');assert.equal(p.receivedAt,123);assert.equal(p.veto,veto);
   assert.equal(p.takeoff,takeoff);assert.equal(p.before.jumpAt,-100);assert.equal(p.after.jumpAt,s.lastJumpAt);
   assert.equal(p.after.jumpBuffer,s.jumpBuffer);assert.equal(p.before.distance,p.after.distance);
  }
 }
});
