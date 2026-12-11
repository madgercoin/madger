'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {observeWithDeadline}=require('./observer-deadline.cjs');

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
