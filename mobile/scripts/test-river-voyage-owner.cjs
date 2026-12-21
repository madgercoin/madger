'use strict';
// Controlled hook/renderer lifecycle tests. No actual browser, Android, or disk IO.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const file=path.join(__dirname,'../src/game/expedition/river-voyage.tsx');
const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const drain=()=>new Promise(resolve=>setImmediate(resolve));
function harness(mode='paused'){
 const slots=[],effects=[],surfaces=[],requests=[],writes=[],exits=[],listeners=new Map();let cursor=0;
 const changed=(a,b)=>!a||!b||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
 const react={
  useRef(value){const i=cursor++;return slots[i]??(slots[i]={current:value});},
  useState(value){const i=cursor++;if(!slots[i])slots[i]={value:typeof value==='function'?value():value};return [slots[i].value,v=>{slots[i].value=typeof v==='function'?v(slots[i].value):v;}];},
  useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const previous=slots[i];const slot={fn,deps,cleanup:null};slots[i]=slot;effects.push({previous,slot});}},
  useSyncExternalStore(_subscribe,getSnapshot){cursor++;return getSnapshot();},
 };
 const journey={runId:'route-run',state:{mode,seed:7,tick:1}};
 const saved={profile:{riverJourney:journey},ready:true,error:null,saving:false};
 const store={subscribe:()=>()=>{},getSnapshot:()=>saved,flush:()=>Promise.resolve(),saveRiverCheckpoint:(runId,state)=>new Promise((resolve,reject)=>writes.push({runId,state,resolve,reject}))};
 class RiverSession{constructor(_seed,state){this.state={...state};}get mode(){return this.state.mode;}snapshot(){return {...this.state};}pause(){if(this.state.mode==='running')this.state.mode='paused';}}
 const window={addEventListener(name,fn){assert(!listeners.has(name));listeners.set(name,fn);},removeEventListener(name,fn){assert.equal(listeners.get(name),fn);listeners.delete(name);},madgerMountRiverVoyage(_host,options,signal){const record={options,signal,throwOnDispose:false,saveOnDispose:false};surfaces.push(record);return{dispose(){if(record.saveOnDispose)options.onCheckpoint(options.session.snapshot());if(record.throwOnDispose)throw Error('dispose failed');}};}};
 const jsx=(type,props)=>({type,props});
 const modules={'react':react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{absoluteFill:{},create:x=>x}},'./river':{},'./river-session':{RiverSession},'./river-boundary':{riverInputBlocked:(...args)=>boundaryExports.riverInputBlocked(...args),riverCheckpointRecoveryNeeded:(...args)=>boundaryExports.riverCheckpointRecoveryNeeded(...args),riverCheckpointConfirmed:(...args)=>boundaryExports.riverCheckpointConfirmed(...args),createRiverBoundary:()=> (state,settle,retry,isCurrent)=>new Promise((resolve,reject)=>requests.push({state,settle,retry,isCurrent,resolve,reject}))}};
 const exports={};vm.runInNewContext(code,{exports,window,document:{getElementById:()=>({})},AbortController,require:name=>modules[name]??assert.fail(name)});
 const defaults={journey,store,calm:false,saveError:null,onExit:async()=>{exits.push('exit');return true;},onSettled:()=>{exits.push('settled');return true;}};
 const render=(patch={})=>{cursor=0;const tree=exports.RiverVoyage({...defaults,...patch});const batch=effects.splice(0);for(const {previous} of batch)previous?.cleanup?.();for(const {slot} of batch)slot.cleanup=slot.fn();return tree;};
 const replay=()=>{const active=slots.filter(s=>s?.fn&&Object.hasOwn(s,'cleanup'));for(const s of active)s.cleanup?.();for(const s of active)s.cleanup=s.fn();};
 const unmount=()=>{for(const s of slots)s?.cleanup?.();};
 const press=(tree,label)=>{const search=node=>{if(!node||typeof node!=='object')return null;if(Array.isArray(node)){for(const item of node){const hit=search(item);if(hit)return hit;}return null;}if(node.type==='Pressable'&&node.props.children?.props?.children===label)return node.props;return search(node.props?.children);};const button=search(tree);assert(button,'missing '+label);assert.notEqual(button.disabled,true,'disabled '+label);button.onPress();};
 return{render,replay,unmount,press,surfaces,requests,writes,exits,listeners,journey,saved};
}
test('retired graphics callback cannot write a new checkpoint or report drive-ready; final disposal checkpoint still writes',async()=>{
 const h=harness();h.render();await drain();const old=h.surfaces[0];old.saveOnDispose=true;h.render({calm:true});await drain();
 assert.equal(h.surfaces.length,2);assert.equal(old.signal.aborted,true);assert.equal(h.writes.length,1);h.writes[0].resolve(true);
 old.options.onCheckpoint({...h.journey.state,tick:2});assert.equal(h.writes.length,1);assert.equal(old.options.isSaveBlocked(),true);
 const active=h.surfaces[1];assert.equal(active.options.isSaveBlocked(),false);active.options.onCheckpoint({...h.journey.state,tick:3});assert.equal(h.writes.length,2);h.writes[1].resolve(true);await drain();h.unmount();
});
test('a graphics disposer that throws still retires its callback and aborts',async()=>{
 const h=harness();h.render();await drain();const old=h.surfaces[0];old.throwOnDispose=true;
 assert.throws(()=>h.unmount(),/dispose failed/);assert.equal(old.signal.aborted,true);
 old.options.onCheckpoint(h.journey.state);assert.equal(h.writes.length,0);assert.equal(old.options.isSaveBlocked(),true);
});
test('an old native Back listener and durable exit completion cannot navigate a replayed owner',async()=>{
 const h=harness();h.render();await drain();const oldBack=h.listeners.get('madger-native-back');oldBack();assert.equal(h.requests.length,1);h.replay();await drain();
 oldBack();assert.equal(h.requests.length,1);h.listeners.get('madger-native-back')();assert.equal(h.requests.length,2);
 assert.equal(h.requests[0].isCurrent(),false);assert.equal(h.requests[1].isCurrent(),true);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,[]);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,2,'new boundary remains locked');
 h.requests[1].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});
test('obsolete terminal completion cannot settle a replayed owner; the new receipt can',async()=>{
 const h=harness('docked');h.render();await drain();h.press(h.render(),'Confirm Millmere arrival');assert.equal(h.requests.length,1);h.replay();await drain();
 h.press(h.render(),'Confirm Millmere arrival');assert.equal(h.requests.length,2);assert.equal(h.requests[1].settle,true);
 assert.equal(h.requests[0].isCurrent(),false);assert.equal(h.requests[1].isCurrent(),true);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,[]);h.requests[1].resolve(true);await drain();assert.deepEqual(h.exits,['settled']);h.unmount();
});
test('obsolete save retry cannot unlock a newer departure or report its failure',async()=>{
 const h=harness();h.render();await drain();h.press(h.render({saveError:'retry needed'}),'Retry voyage save');assert.equal(h.writes.length,1);h.replay();await drain();
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);h.writes[0].resolve(false);await drain();
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});
test('current owner can recover a failed navigation after a confirmed save and use the latest handler',async()=>{
 const h=harness();h.render({onExit:async()=>false});await drain();h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);h.requests[0].resolve(true);await drain();
 const tree=h.render({onExit:async()=>{h.exits.push('latest');return true;}});
 assert.throws(()=>h.press(tree,'Retry voyage save'),/missing Retry voyage save/);assert.equal(h.writes.length,0);
 h.press(tree,'Save voyage and exit');assert.equal(h.requests.length,2);h.requests[1].resolve(true);await drain();assert.deepEqual(h.exits,['latest']);h.unmount();
});

// Controlled storage receipts and physics fixtures; real boundary await ordering.
const boundarySource=fs.readFileSync(path.join(__dirname,'../src/game/expedition/river-boundary.ts'),'utf8');
const boundaryCode=ts.transpileModule(boundarySource,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const boundaryExports={};
const settleFixture=(p,j,id)=>({profile:{world:{at:'millmere',gameDays:7},completedIds:[id]},report:{routeId:'WAY-03'}});
vm.runInNewContext(boundaryCode,{exports:boundaryExports,require:name=>name==='./river'?{restoreRiver:s=>({...s})}:name==='./river-journey'?{settleRiverJourney:settleFixture}:assert.fail(name)});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function receiptFixture(mode='docked'){
 const state={mode,seed:29,tick:123},id='route-run',snap={ready:true,saving:false,error:null,profile:{world:{at:'reedbank',gameDays:5},completedIds:[],riverJourney:{runId:id,state:{...state,tick:0}}}},flushes=[],writes=[],finishes=[],retries=[];
 const store={getSnapshot:()=>snap,flush:()=>new Promise(resolve=>flushes.push(resolve)),saveRiverCheckpoint:async(runId,pose)=>{assert.equal(runId,id);writes.push(pose);snap.profile.riverJourney.state=pose;return true;},finishRiver:async runId=>{assert.equal(runId,id);finishes.push(runId);const r=settleFixture(snap.profile,snap.profile.riverJourney,id);snap.profile={...r.profile,riverArrival:{runId:id,report:r.report}};return true;},retry:async()=>{retries.push(id);snap.error=null;}};
 return {state,id,snap,flushes,writes,finishes,retries,store,boundary:boundaryExports.createRiverBoundary(store,id)};
}
for(const mode of ['paused','docked','lost'])test('retired '+mode+' boundary cannot submit checkpoint after initial flush',async()=>{
 const f=receiptFixture(mode);let active=true;const old=f.boundary(f.state,mode!=='paused',false,()=>active);
 active=false;f.flushes[0]();await turn();assert.equal(f.writes.length,0);assert.equal(await old,false);assert.equal(f.finishes.length,0);
 const next=f.boundary(f.state,mode!=='paused');f.flushes[1]();await turn();assert.equal(f.writes.length,1);f.flushes[2]();await turn();
 if(mode!=='paused'){assert.equal(f.finishes.length,1);f.flushes[3]();}assert.equal(await next,true);
});
for(const mode of ['docked','lost'])test('retired '+mode+' boundary drains checkpoint without submitting settlement',async()=>{
 const f=receiptFixture(mode);let active=true;const old=f.boundary(f.state,true,false,()=>active);f.flushes[0]();await turn();assert.equal(f.writes.length,1);
 active=false;f.flushes[1]();await turn();assert.equal(f.finishes.length,0);assert.equal(await old,false);
 const next=f.boundary(f.state,true);f.flushes[2]();await turn();f.flushes[3]();await turn();assert.equal(f.finishes.length,1);f.flushes[4]();assert.equal(await next,true);
});
test('submitted terminal write drains, exact next owner can confirm without rebanking',async()=>{
 const f=receiptFixture();let active=true;const old=f.boundary(f.state,true,false,()=>active);f.flushes[0]();await turn();f.flushes[1]();await turn();assert.equal(f.finishes.length,1);
 active=false;f.flushes[2]();assert.equal(await old,false);
 const next=f.boundary(f.state,true);f.flushes[3]();assert.equal(await next,true);assert.equal(f.finishes.length,1);assert.equal(f.writes.length,1);
});
test('retired terminal recovery cannot initiate a retry after its first flush',async()=>{
 const f=receiptFixture();const first=f.boundary(f.state,true);f.flushes[0]();await turn();f.flushes[1]();await turn();f.snap.error='disk';f.flushes[2]();assert.equal(await first,false);
 let active=true;const old=f.boundary(f.state,true,true,()=>active);active=false;f.flushes[3]();await turn();assert.equal(f.retries.length,0);assert.equal(await old,false);
 const next=f.boundary(f.state,true,true);f.flushes[4]();await turn();assert.equal(f.retries.length,1);f.flushes[5]();assert.equal(await next,true);assert.equal(f.finishes.length,1);
});

for(const mode of ['paused','docked','lost'])for(const issue of ['saving','not-ready','wrong-run','wrong-tick','wrong-seed','other-road'])test(mode+' retry retains recovery without an exact durable receipt: '+issue,async()=>{
 const h=harness(mode);h.render();await drain();
 h.press(h.render({saveError:'retry needed'}),'Retry voyage save');
 const original=h.journey;h.saved.profile.riverJourney={...original,state:{...original.state}};
 if(issue==='saving')h.saved.saving=true;
 if(issue==='not-ready')h.saved.ready=false;
 if(issue==='wrong-run')h.saved.profile.riverJourney.runId='other-run';
 if(issue==='wrong-tick')h.saved.profile.riverJourney.state.tick++;
 if(issue==='wrong-seed')h.saved.profile.riverJourney.state.seed++;
 if(issue==='other-road')h.saved.profile.world={journey:{}};
 h.writes[0].resolve(true);await drain();
 h.render();assert.equal(h.surfaces[0].options.isSaveBlocked(),true);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,0);
 h.saved.ready=true;h.saved.saving=false;h.saved.profile={riverJourney:original};
 h.press(h.render(),'Retry voyage save');h.writes[1].resolve(true);await drain();
 h.render();assert.equal(h.surfaces[0].options.isSaveBlocked(),mode!=='paused');
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});

// The retiring surface is allowed to submit its final checkpoint; a silent
// rejection after disposal cannot leave the replacement's resume gate stranded.
for(const mode of ['paused','docked','lost'])test(mode+' rejected disposal save exposes recovery on replacement graphics',async()=>{
 const h=harness(mode);h.render();await drain();const retired=h.surfaces[0];
 retired.options.session.state.tick++;retired.saveOnDispose=true;
 h.render({calm:true});await drain();assert.equal(h.writes.length,1);
 assert.equal(retired.signal.aborted,true);h.writes[0].resolve(false);await drain();
 const tree=h.render({calm:true});
 assert.equal(h.surfaces[1].options.isSaveBlocked(),true);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,0);
 h.press(tree,'Retry voyage save');assert.equal(h.writes.length,2);
 h.saved.profile.riverJourney={...h.journey,state:{...h.writes[1].state}};
 h.writes[1].resolve(true);await drain();h.render({calm:true});
 assert.equal(h.surfaces[1].options.isSaveBlocked(),mode!=='paused');
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});
for(const mode of ['paused','docked','lost'])test(mode+' replacement does not invent recovery during pending or confirmed disposal save',async()=>{
 const h=harness(mode);h.render();await drain();const retired=h.surfaces[0];
 retired.options.session.state.tick++;retired.saveOnDispose=true;h.saved.saving=true;
 h.render({calm:true});await drain();
 assert.throws(()=>h.press(h.render({calm:true}),'Retry voyage save'),/missing Retry voyage save/);
 h.saved.profile.riverJourney={...h.journey,state:{...h.writes[0].state}};
 h.saved.saving=false;h.writes[0].resolve(true);await drain();
 assert.throws(()=>h.press(h.render({calm:true}),'Retry voyage save'),/missing Retry voyage save/);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});

for(const mode of ['paused','docked','lost'])for(const failure of ['rejected','exception'])test(mode+' explicit boundary '+failure+' requires a fresh durable retry even when an older exact snapshot remains',async()=>{
 const h=harness(mode);h.render();await drain();
 const terminal=mode!=='paused',label=mode==='docked'?'Confirm Millmere arrival':'Return to Reedbank';
 if(terminal)h.press(h.render(),label);else h.listeners.get('madger-native-back')();
 assert.equal(h.requests.length,1);
 if(failure==='rejected')h.requests[0].resolve(false);else h.requests[0].reject(Error('write failed'));
 await drain();const recovery=h.render();
 assert.throws(()=>h.press(recovery,'Save voyage and exit'),/disabled Save voyage and exit/);
 if(terminal)assert.throws(()=>h.press(recovery,label),/disabled/);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
 h.press(recovery,'Retry voyage save');assert.equal(h.writes.length,1);
 h.writes[0].resolve(true);await drain();
 if(terminal)h.press(h.render(),label);else h.listeners.get('madger-native-back')();
 assert.equal(h.requests.length,2);
 h.requests[1].resolve(true);await drain();assert.deepEqual(h.exits,[terminal?'settled':'exit']);h.unmount();
});

// The store subscription is authoritative even before a parent re-renders its error prop.
for(const mode of ['paused','docked','lost'])test(mode+' live save error blocks departure with a stale parent error prop',async()=>{
 const h=harness(mode);h.render();await drain();h.saved.error='disk interrupted';
 const tree=h.render({saveError:null});
 assert.throws(()=>h.press(tree,'Save voyage and exit'),/disabled Save voyage and exit/);
 if(mode!=='paused')assert.throws(()=>h.press(tree,mode==='docked'?'Confirm Millmere arrival':'Return to Reedbank'),/disabled/);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,0);
 h.press(tree,'Retry voyage save');assert.equal(h.writes.length,1);
 h.saved.error=null;h.writes[0].resolve(true);await drain();
 assert.throws(()=>h.press(h.render(),'Retry voyage save'),/missing Retry voyage save/);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
 h.requests[0].resolve(true);await drain();assert.deepEqual(h.exits,['exit']);h.unmount();
});
for(const mode of ['docked','lost'])test(mode+' confirmed settlement callback failure is not a checkpoint failure',async()=>{
 const h=harness(mode),label=mode==='docked'?'Confirm Millmere arrival':'Return to Reedbank';
 h.render({onSettled:()=>{throw Error('navigation interrupted');}});await drain();
 h.press(h.render({onSettled:()=>{throw Error('navigation interrupted');}}),label);
 h.requests[0].resolve(true);await drain();
 const tree=h.render();assert.throws(()=>h.press(tree,'Retry voyage save'),/missing Retry voyage save/);
 assert.equal(h.writes.length,0);h.press(tree,label);assert.equal(h.requests.length,2);
 h.requests[1].resolve(true);await drain();assert.deepEqual(h.exits,['settled']);h.unmount();
});

for(const mode of ['docked','lost'])test(mode+' rejected parent arrival acknowledgement keeps retry available without another checkpoint',async()=>{
 const h=harness(mode),label=mode==='docked'?'Confirm Millmere arrival':'Return to Reedbank',outcomes=[];
 h.render({onSettled:outcome=>{outcomes.push(outcome);return false;}});await drain();
 h.press(h.render({onSettled:outcome=>{outcomes.push(outcome);return false;}}),label);
 h.requests[0].resolve(true);await drain();
 const tree=h.render({onSettled:outcome=>{outcomes.push(outcome);return true;}});
 assert.throws(()=>h.press(tree,'Retry voyage save'),/missing Retry voyage save/);
 assert.equal(h.writes.length,0);h.press(tree,label);assert.equal(h.requests.length,2);
 h.requests[1].resolve(true);await drain();assert.deepEqual(outcomes,[mode,mode]);h.unmount();
});

for(const mode of ['paused','docked','lost'])test(mode+' save-and-exit passes the exact confirmed voyage checkpoint to the parent',async()=>{
 const h=harness(mode),receipts=[];
 const handler=async(runId,state)=>{receipts.push({runId,state});return true;};
 h.render({onExit:handler});await drain();
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);assert.deepEqual(receipts,[]);
 const request=h.requests[0];request.resolve(true);await drain();
 assert.equal(receipts.length,1);assert.equal(receipts[0].runId,h.journey.runId);
 assert.equal(receipts[0].state,request.state);assert.equal(request.settle,false);h.unmount();
});
