'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {observeWithDeadline,observeOwnedHandle}=require('./observer-deadline.cjs');

const blockHost=ms=>{const end=performance.now()+ms;while(performance.now()<end){/* Deliberate test-only host starvation. */}};

test('a resolved RPC cannot bypass an expired deadline while the host timer is starved',async()=>{
 let receipt,calls=0;
 await assert.rejects(observeWithDeadline(()=>{calls++;blockHost(40);return 'late';},10,r=>receipt=r),/did not return within 10 ms/);
 assert.equal(calls,1);assert.equal(receipt.outcome,'timed_out');assert.equal(receipt.deadlineDetectedBy,'host-clock');
 assert.equal(receipt.timerElapsedMs,null);assert.equal(receipt.timerLateByMs,null);assert.ok(receipt.hostElapsedMs>=40);
});
test('an ordinary pending RPC still fails on the original timer without retry',async()=>{
 let receipt,calls=0;
 await assert.rejects(observeWithDeadline(()=>{calls++;return new Promise(()=>{});},10,r=>receipt=r),/did not return within 10 ms/);
 assert.equal(calls,1);assert.equal(receipt.outcome,'timed_out');assert.equal(receipt.deadlineDetectedBy,'timer');
 assert.ok(receipt.timerElapsedMs>=0);assert.ok(receipt.timerLateByMs>=0);
});
test('prompt value and transport error identity survive diagnostics, including sink failure',async()=>{
 const value={},error=new Error('transport');let receipt;
 assert.equal(await observeWithDeadline(()=>value,1000,r=>receipt=r),value);assert.equal(receipt.outcome,'returned');
 assert.equal(await observeWithDeadline(()=>value,1000,()=>{throw Error('sink');}),value);
 await assert.rejects(observeWithDeadline(()=>{throw error;},1000,r=>{receipt=r;throw Error('sink');}),e=>e===error);
 assert.equal(receipt.outcome,'rejected');assert.equal(receipt.deadlineDetectedBy,undefined);
});
test('a late genuine transport rejection remains authoritative and never succeeds',async()=>{
 const error=new Error('transport');let receipt;
 await assert.rejects(observeWithDeadline(()=>{blockHost(40);throw error;},10,r=>receipt=r),e=>e===error);
 assert.equal(receipt.outcome,'rejected');assert.equal(receipt.timerElapsedMs,null);
});
test('the existing two-second maximum and invalid input guards are preserved',async()=>{
 let calls=0;const operation=()=>{calls++;};
 for(const ms of [0,-1,NaN,Infinity,2001])await assert.rejects(observeWithDeadline(operation,ms),/Invalid observer deadline/);
 assert.equal(calls,0);
 await assert.rejects(observeWithDeadline(null),/Invalid observer deadline/);
});

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function ownedFixture(){
 const calls=[];
 const handle={async evaluate(fn){calls.push('evaluate');fn({dispose(){calls.push('observer');}});},async dispose(){calls.push('handle');}};
 return {calls,handle};
}
test('a handle arriving after timer expiry is disposed once without another install or acceptance',async()=>{
 const {calls,handle}=ownedFixture(),late=deferred();let installs=0,receipt;
 await assert.rejects(observeOwnedHandle(op=>observeWithDeadline(op,10,r=>receipt=r),()=>{installs++;return late.promise;}),/did not return within 10 ms/);
 assert.equal(receipt.outcome,'timed_out');assert.equal(installs,1);assert.deepEqual(calls,[]);
 late.resolve(handle);await flush();assert.deepEqual(calls,['evaluate','observer','handle']);
});
test('a handle rejected by the monotonic clock is also disposed',async()=>{
 const {calls,handle}=ownedFixture();let receipt;
 await assert.rejects(observeOwnedHandle(op=>observeWithDeadline(op,10,r=>receipt=r),()=>{blockHost(40);return handle;}),/did not return within 10 ms/);
 await flush();assert.equal(receipt.deadlineDetectedBy,'host-clock');assert.deepEqual(calls,['evaluate','observer','handle']);
});
test('a timely handle transfers ownership untouched',async()=>{
 const {calls,handle}=ownedFixture();
 assert.equal(await observeOwnedHandle(observeWithDeadline,()=>handle),handle);await flush();assert.deepEqual(calls,[]);
});
test('late transport rejection does not retry or produce an unhandled rejection',async()=>{
 const late=deferred();let installs=0;
 await assert.rejects(observeOwnedHandle(op=>observeWithDeadline(op,10),()=>{installs++;return late.promise;}),/did not return within 10 ms/);
 late.reject(Error('late transport failure'));await flush();assert.equal(installs,1);
 const original=Error('immediate transport failure');
 await assert.rejects(observeOwnedHandle(observeWithDeadline,()=>{throw original;}),e=>e===original);
});
test('cleanup failures stay separate from the authoritative expiry and still release the handle',async()=>{
 const late=deferred(),errors=[],handle={async evaluate(){throw Error('page closed');},async dispose(){throw Error('handle closed');}};
 await assert.rejects(observeOwnedHandle(op=>observeWithDeadline(op,10),()=>late.promise,(stage,cause)=>{errors.push([stage,cause.message]);throw Error('sink');}),/did not return within 10 ms/);
 late.resolve(handle);await flush();assert.deepEqual(errors,[['observer dispose','page closed'],['handle release','handle closed']]);
});
test('linked-route telemetry keeps the failed install receipt after a late handle is reclaimed',async()=>{
 const {createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
 const page=new (require('node:events').EventEmitter)(),result={},late=deferred(),{handle,calls}=ownedFixture();
 const telemetry=createObserverTelemetry(page,result),label='way02.journey-observer.install';
 await assert.rejects(telemetry.observeHandle(label,()=>late.promise,10),/did not return within 10 ms/);
 telemetry.dispose();late.resolve(handle);await flush();
 assert.deepEqual(calls,['evaluate','observer','handle']);
 const trace=result.observerTelemetry;assert.equal(trace.operationCount,1);assert.equal(trace.operations[0].label,label);
 assert.equal(trace.operations[0].outcome,'timed_out');assert.equal(trace.operations[0].timeoutMs,10);assert.deepEqual(trace.diagnosticErrors,[]);
 assert.equal(page.listenerCount('close'),0);
});

const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
// Deterministic clock runs exact production module, not a replacement deadline implementation.
function fixture(){
 let now=1000,next=0;const timers=new Map(),calls=[],errors=[];
 const context={module:{exports:{}},require:id=>id==='node:perf_hooks'?{performance:{now:()=>now}}:require(id),
  setTimeout:(callback,delay)=>{const id=++next;timers.set(id,{callback,delay});return id;},clearTimeout:id=>timers.delete(id)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'observer-deadline.cjs'),'utf8'),context);
 const {observeOwnedHandle,observeWithDeadline}=context.module.exports;
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const fire=async delay=>{const entries=[...timers.values()];assert.equal(entries.length,1);assert.equal(entries[0].delay,delay);now+=delay;entries[0].callback();await flush();};
 const start=async handle=>{let resolve;const late=new Promise(yes=>{resolve=yes;});const p=observeOwnedHandle(op=>observeWithDeadline(op,10),()=>{calls.push('install');return late;},(stage,error)=>errors.push([stage,error.message]));const rejection=assert.rejects(p,/did not return within 10 ms/);await flush();await fire(10);await rejection;resolve(handle);await flush();};
 return {timers,calls,errors,start,fire,flush};
}
test('hung late observer disposal cannot prevent independent bounded handle release',async()=>{
 const h=fixture();let resolve;
 await h.start({evaluate(){h.calls.push('evaluate');return new Promise(yes=>{resolve=yes;});},dispose(){h.calls.push('release');}});
 assert.deepEqual(h.calls,['install','evaluate']);await h.fire(2000);
 assert.deepEqual(h.calls,['install','evaluate','release']);assert.equal(h.timers.size,0);
 assert.deepEqual(h.errors,[['observer dispose','Journey observation did not return within 2000 ms']]);
 resolve();await h.flush();assert.equal(h.calls.length,3);assert.equal(h.errors.length,1);
});
test('hung late handle release is recorded and its deadline timer is cleared',async()=>{
 const h=fixture();let reject;
 await h.start({evaluate(){h.calls.push('evaluate');},dispose(){h.calls.push('release');return new Promise((_,no)=>{reject=no;});}});
 assert.deepEqual(h.calls,['install','evaluate','release']);await h.fire(2000);assert.equal(h.timers.size,0);
 assert.deepEqual(h.errors,[['handle release','Journey observation did not return within 2000 ms']]);reject(Error('late transport'));await h.flush();assert.equal(h.errors.length,1);
});

test('WAY01 observer owner transfers one handle, removes it before reentry and records every RPC',async()=>{
 const {createJourneyObserverOwner,createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
 const page=new (require('node:events').EventEmitter)(),result={},calls=[];let installs=0;
 const telemetry=createObserverTelemetry(page,result,'WAY-01');
 const owner=createJourneyObserverOwner(telemetry,'way01.journey-observer',()=>{
  const id=++installs;return {evaluate:fn=>fn({read:()=>({id}),dispose:()=>calls.push('dispose '+id)}),dispose:()=>calls.push('release '+id)};
 });
 await assert.rejects(owner.read(),/not installed/);await owner.install();
 await assert.rejects(owner.install(),/already installed/);assert.deepEqual(await owner.read(),{id:1});
 await owner.remove();assert.equal(owner.handle,null);await owner.remove();
 await owner.install();assert.deepEqual(await owner.read(),{id:2});await owner.remove();
 assert.deepEqual(calls,['dispose 1','release 1','dispose 2','release 2']);
 assert.deepEqual(result.observerTelemetry.operations.map(o=>o.label),['install','read','dispose','release','install','read','dispose','release'].map(s=>'way01.journey-observer.'+s));
 assert(result.observerTelemetry.operations.every(o=>o.outcome==='returned'&&o.timeoutMs<=2000));telemetry.dispose();
});
test('WAY01 cleanup failure remains authoritative and forbids reinstallation after release',async()=>{
 const {createJourneyObserverOwner,createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
 const page=new (require('node:events').EventEmitter)(),result={},calls=[],original=Error('observer disposal failed');
 const telemetry=createObserverTelemetry(page,result,'WAY-01');
 const owner=createJourneyObserverOwner(telemetry,'way01.journey-observer',()=>({evaluate(){calls.push('dispose');throw original;},dispose(){calls.push('release');throw Error('release failed');}}));
 await owner.install();await assert.rejects(owner.remove(),e=>e===original);assert.equal(owner.handle,null);
 await owner.remove();await assert.rejects(owner.install(),/invalidated/);await assert.rejects(owner.read(),/invalidated/);
 assert.deepEqual(calls,['dispose','release']);assert.deepEqual(result.observerTelemetry.operations.map(o=>o.outcome),['returned','rejected','rejected']);telemetry.dispose();
});
test('WAY01 late installation does not transfer ownership or retry',async()=>{
 const {createJourneyObserverOwner,createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
 const page=new (require('node:events').EventEmitter)(),result={},calls=[];let release,installs=0;
 const telemetry=createObserverTelemetry(page,result,'WAY-01');
 // Exercise the actual production deadline and late cleanup, with a short
 // test-only deadline at the telemetry adapter, never in the browser smoke.
 const owner=createJourneyObserverOwner({...telemetry,observeHandle:(label,operation)=>telemetry.observeHandle(label,operation,10)},'way01.journey-observer',()=>{installs++;return new Promise(resolve=>{release=resolve;});});
 await assert.rejects(owner.install(),/did not return within 10 ms/);assert.equal(owner.handle,null);
 release({evaluate:fn=>fn({dispose:()=>calls.push('dispose')}),dispose:()=>calls.push('release')});
 await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,['dispose','release']);assert.equal(installs,1);
 await assert.rejects(owner.install(),/invalidated/);assert.equal(result.observerTelemetry.operations[0].outcome,'timed_out');telemetry.dispose();
});
test('WAY01 read failure still permits exact owner cleanup but never reuse',async()=>{
 const {createJourneyObserverOwner,createObserverTelemetry}=require('./journey-observer-telemetry.cjs');
 const page=new (require('node:events').EventEmitter)(),result={},calls=[],original=Error('read transport lost');
 const telemetry=createObserverTelemetry(page,result,'WAY-01');
 const owner=createJourneyObserverOwner(telemetry,'way01.journey-observer',()=>({evaluate:fn=>fn({read(){throw original;},dispose:()=>calls.push('dispose')}),dispose:()=>calls.push('release')}));
 await owner.install();await assert.rejects(owner.read(),e=>e===original);assert(owner.handle);
 await owner.remove();assert.deepEqual(calls,['dispose','release']);await assert.rejects(owner.install(),/invalidated/);telemetry.dispose();
});
test('WAY01 cleanup shares one original two-second deadline even when first stage is slow',async()=>{
 const {createJourneyObserverOwner}=require('./journey-observer-telemetry.cjs');
 let now=1000;const calls=[],clock={now:()=>now};
 const handle={evaluate:fn=>fn({dispose:()=>{now+=1999;}}),dispose:()=>{now+=2;}};
 const telemetry={observeHandle:async()=>handle,observe:async(label,operation,timeout)=>{calls.push([label,timeout]);return operation();}};
 const owner=createJourneyObserverOwner(telemetry,'way01',()=>handle,clock);
 await owner.install();await assert.rejects(owner.remove(),/existing deadline/);
 assert.deepEqual(calls,[['way01.dispose',2000],['way01.release',1]]);assert.equal(owner.handle,null);await assert.rejects(owner.install(),/invalidated/);
});

test('linked journey observer cleanup treats every rejected value as failure and preserves the first rejection',async()=>{
 const {createJourneyObserverOwner}=require('./journey-observer-telemetry.cjs');
 const {removeWay02Observers,WAY02,WAY04}=require('./way02-journey-browser.cjs');
 const faults=[undefined,null,false,0,'',NaN];
 const rejectsExactly=async(p,expected)=>{let caught=false;try{await p;}catch(error){caught=true;assert(Object.is(error,expected),'Original rejection was replaced');}assert.equal(caught,true,'Rejected cleanup was treated as success');};
 for(const fault of faults){
  for(const site of ['dispose','release']){
   const calls=[],handle={evaluate(){calls.push('dispose');if(site==='dispose')throw fault;},dispose(){calls.push('release');throw site==='release'?fault:Error('secondary');}};
   const telemetry={observeHandle:async()=>handle,observe:async(label,operation)=>operation()};
   const owner=createJourneyObserverOwner(telemetry,'way01',()=>handle);
   await owner.install();await rejectsExactly(owner.remove(),fault);
   assert.equal(owner.handle,null);assert.deepEqual(calls,['dispose','release']);
   await assert.rejects(owner.install(),/invalidated/);
  }
  for(const spec of [WAY02,WAY04])for(const site of ['metrics-read','metrics-release','journey-dispose','journey-release']){
   const calls=[],result={performanceSessions:[]},step=name=>{calls.push(name);if(name===site)throw fault;if(name==='journey-release'&&site!=='journey-release')throw Error('secondary');};
   const metrics={evaluate:fn=>fn({read(){step('metrics-read');return {frames:1};},dispose(){step('metrics-dispose');}}),dispose:()=>step('metrics-release')};
   const observer={evaluate:fn=>fn({dispose:()=>step('journey-dispose')}),dispose:()=>step('journey-release')};
   const telemetry={observe:async(label,operation)=>operation()};
   await rejectsExactly(removeWay02Observers({metrics,observer,telemetry,spec,result,record:()=>calls.push('record')}),fault);
   assert.deepEqual(calls,['metrics-read','metrics-dispose','metrics-release','journey-dispose','journey-release','record']);
   assert.equal(result.cleanupErrors[0].error,String(fault));
   assert.equal(result.performanceSessions.length,site==='metrics-read'?0:1);
  }
 }
});

test('linked-road resume records a failed install or click even when the original rejection is falsy',async()=>{
 const {resumeWay02Journey,WAY02,WAY04}=require('./way02-journey-browser.cjs');
 for(const spec of [WAY02,WAY04])for(const fault of [undefined,null,false,0,'',NaN])for(const site of ['install','click']){
  const calls=[],entry={label:'Resume expedition',attempt:1};
  const page={
   async evaluateHandle(){calls.push('install');if(site==='install')throw fault;return {evaluate:fn=>fn({dispose:()=>calls.push('dispose')}),dispose:()=>calls.push('release')};},
   getByRole(){return {last:()=>({click:async()=>{calls.push('click');throw fault;}})};}
  };
  let caught=false;
  try{await resumeWay02Journey({page,sample:()=>{throw Error('must not sample');},paused:{mode:'paused',draw:{mode:'paused'},hudVersion:1},entry,record:()=>calls.push('record'),spec});}
  catch(error){caught=true;assert(Object.is(error,fault),'Original rejection was replaced');}
  assert.equal(caught,true);assert.equal(entry.status,'FAIL');assert.equal(entry.failure,String(fault));
  assert.deepEqual(calls,site==='install'?['install','record']:['install','click','dispose','release','record']);
 }
});
