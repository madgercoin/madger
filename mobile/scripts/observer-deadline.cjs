'use strict';
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const finite=value=>typeof value==='number'&&Number.isFinite(value);

// A delayed host timer must not let a late successful RPC pass the freshness gate.
async function observeWithDeadline(operation,timeoutMs=2000,reportTiming){
 assert(typeof operation==='function'&&finite(timeoutMs)&&timeoutMs>0&&timeoutMs<=2000,'Invalid observer deadline');
 const traced=typeof reportTiming==='function',started=traced?performance.now():null;
 let timer,deadlineError,timerScheduledAt=null,timerAt=null,outcome='returned',deadlineDetectedBy=null;
 const timeout=()=>deadlineError??=Error('Journey observation did not return within '+timeoutMs+' ms');
 try{
  const value=await Promise.race([
   Promise.resolve().then(operation),
   new Promise((_,reject)=>{timerScheduledAt=performance.now();timer=setTimeout(()=>{
    timerAt=performance.now();deadlineDetectedBy='timer';reject(timeout());
   },timeoutMs);}),
  ]);
  if(performance.now()-timerScheduledAt>=timeoutMs){deadlineDetectedBy='host-clock';throw timeout();}
  return value;
 }catch(error){outcome=deadlineError!==undefined&&error===deadlineError?'timed_out':'rejected';throw error;}
 finally{
  clearTimeout(timer);
  // Never invent timer firing evidence when the monotonic host clock detected expiry.
  if(traced){try{reportTiming({outcome,timeoutMs,hostStartedAtMs:started,hostElapsedMs:performance.now()-started,
   timerScheduledAtMs:timerScheduledAt,timerElapsedMs:timerAt===null?null:timerAt-timerScheduledAt,timerLateByMs:timerAt===null?null:Math.max(0,timerAt-timerScheduledAt-timeoutMs),
   ...(deadlineDetectedBy?{deadlineDetectedBy}:{})});}catch{}}
 }
}
module.exports={observeWithDeadline};
