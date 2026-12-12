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
