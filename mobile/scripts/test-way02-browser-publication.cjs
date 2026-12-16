'use strict';
/** Execute the actual screen's post-draw publication, without a browser or GPU. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/expedition.tsx'),'utf8');
const parsed=ts.createSourceFile('expedition.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let body;
function visit(node){if(ts.isTryStatement(node)&&node.tryBlock.statements.some(s=>s.getText(parsed).startsWith('renderedSnapshot.current={at:Date.now()')))body=node.tryBlock;ts.forEachChild(node,visit);}
visit(parsed);assert(body,'Expected the production post-draw pipeline');
const end=body.statements.findIndex(s=>ts.isIfStatement(s)&&s.getText(parsed).includes('madgerRenderedExpedition'));
assert(end>1,'Expected diagnostics after the actual draw and snapshot');
const submitCode=ts.transpileModule('exports.submit=s=>{'+body.statements.slice(0,end+1).map(s=>s.getText(parsed)).join('\n')+'};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const observation={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition/render-observation.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,observation);
function harness(){
 let now=1000,fail=false,draws=0;const window={},env={exports:{},window,performance:{now:()=>now},Date:{now:()=>123456},
  sceneRef:{current:{draw(){draws++;if(fail)throw Error('actual draw failed');}}},visualTime:{current:0},calm:false,
  renderedSnapshot:{current:null},renderedFrames:{current:0},contextGeneration:{current:1},courseRef:{current:[]},
  renderSnapshot:observation.exports.renderSnapshot,nearbyHint:()=> 'WAY-02 · RAISED CAUSEWAY · THE LOWER RIVER BRANCH IS SEPARATE'};
 vm.runInNewContext(submitCode,env);return {env,window,submit:env.exports.submit,set time(value){now=value;},set fail(value){fail=value;},get draws(){return draws;}};
}
const state=()=>({id:'real-rendered-run',mode:'running',distance:412.75,lane:0,x:.02,y:0,time:35,slide:0,score:500,
 transitBoard:{id:'way02-raised-causeway',revision:1},coins:8,gems:2,hp:3,lives:0,shields:1,keys:0,used:[20001,20002],heroShards:{snow:1,gorilla:0,bot:0},seed:987654321});
test('actual successful draw publishes the detached current run with monotonic frame identity',()=>{
 const h=harness(),s=state(),before=JSON.stringify(s);h.submit(s);const first=h.window.madgerRenderedExpedition;
 assert.equal(h.draws,1);assert.equal(first.runId,s.id);assert.equal(first.at,123456);assert.equal(first.frameAt,1000);assert.equal(first.renderedFrames,1);assert.equal(first.contextGeneration,1);
 assert.equal(JSON.stringify(s),before);assert.equal(first.transitProgress.distance,s.distance);assert.equal(Object.hasOwn(first,'seed'),false);assert.equal(Object.hasOwn(first,'course'),false);
 first.transitProgress.used.push(9);first.transitProgress.heroShards.snow=99;assert.equal(JSON.stringify(s),before,'Published diagnostics retained a game-state reference');
 h.time=1016;h.env.contextGeneration.current=2;h.submit(s);const second=h.window.madgerRenderedExpedition;
 assert.notEqual(first,second);assert.equal(second.renderedFrames,2);assert(second.frameAt>first.frameAt);assert.equal(second.contextGeneration,2);assert.equal(second.at,first.at,'Freshness must not depend on changing wall-clock milliseconds');
});
test('a failed draw cannot publish the attempted run or advance its post-draw marker',()=>{
 const h=harness();h.submit(state());const completed=h.window.madgerRenderedExpedition;h.fail=true;h.time=1100;
 assert.throws(()=>h.submit({...state(),id:'never-drawn-run'}),/actual draw failed/);
 assert.equal(h.window.madgerRenderedExpedition,completed);assert.equal(h.env.renderedFrames.current,1);assert.equal(h.env.renderedSnapshot.current.runId,'real-rendered-run');
});

test('road performance evidence requires a fresh producer submission from the same run and draw interval',()=>{
 const {installWay02PerformanceObserver}=require('./way02-journey-browser.cjs');
 for(const [board,biome] of [['way02-raised-causeway','river'],['way04-canal-service-road','service-road']]){
  let now=5000,next=null,serial=0,cancelled=0;
  const window={performance:{now:()=>now,timeOrigin:1234}},document={hidden:false,hasFocus:()=>true};
  const install=vm.runInNewContext('('+installWay02PerformanceObserver.toString()+')',{window,document,
   requestAnimationFrame:fn=>{next=fn;return ++serial;},cancelAnimationFrame:()=>{next=null;cancelled++;}});
  const runId='earned-road',transitBoard={id:board,revision:1};
  const handle=install({runId,board,biome});
  let frame=0;
  const draw=(offset=0,changes={},graphics={})=>{
   now+=40;
   window.madgerRenderedExpedition={runId,transitBoard,mode:'running',frameAt:now-1,renderedFrames:++frame,contextGeneration:1,distance_m:frame,...changes};
   window.madgerForestDiagnostics={runId,transitBoard,biome,submittedAt:now-2+offset,drawCalls:7,triangles:100,resolutionScale:1,scanCpuMs:0,webglSubmitMs:1,...graphics};
   next();
  };
  draw();assert.equal(handle.read().observedSamples,1);
  const first=handle.read().first;
  // Every case has otherwise legal route/geometry values and a fresh draw.
  const invalid=[
   {runId:'earlier-road'},{runId:null},{submittedAt:undefined},{submittedAt:NaN},{submittedAt:Infinity},
   {submittedAt:-1},{submittedAt:0},{submittedAt:now+1000},{submittedAt:first.submittedAt},
  ];
  for(const g of invalid){draw(0,{},g);assert.equal(handle.read().observedSamples,1);}
  draw(0,{}, {submittedAt:first.frameAt-0.25});assert.equal(handle.read().observedSamples,1);
  draw();const final=handle.read();assert.equal(final.observedSamples,2);
  assert.equal(final.first.submittedAt,first.frameAt-1);assert.equal(final.last.submittedAt,final.last.frameAt-1);
  assert.equal(final.excludedObservations.invalid,invalid.length+1);
  assert.equal(final.unobservedSnapshotFrameNumbers,invalid.length+1);
  assert.equal(final.metrics.drawCalls.min,7);assert.equal(final.metrics.triangles.max,100);
  handle.dispose();handle.dispose();assert.equal(cancelled,1);assert.equal(next,null);
 }
});
