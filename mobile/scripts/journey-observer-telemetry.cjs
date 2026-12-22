'use strict';
/** Bounded host diagnostics only; this module never decides browser acceptance. */
const {performance}=require('node:perf_hooks');
const {observeWithDeadline,observeOwnedHandle}=require('./observer-deadline.cjs');
const OPERATION_LIMIT=128,LIFECYCLE_LIMIT=32,ERROR_LIMIT=8;

function createObserverTelemetry(page,result,route='WAY-02'){
 const trace=result.observerTelemetry={
  scope:route+' journey/performance observer RPC timings and observed page lifecycle; no inferred browser execution or runtime cause',
  operationLimit:OPERATION_LIMIT,lifecycleLimit:LIFECYCLE_LIMIT,
  operationCount:0,operationsDiscarded:0,operations:[],lifecycleCount:0,lifecycleDiscarded:0,lifecycle:[],diagnosticErrors:[],
 };
 let activeOperationId=null,closed=false;
 const bindings=[];
 const message=error=>{try{return String(error).slice(0,512);}catch{return 'Unprintable diagnostic error';}};
 const fault=(operation,error)=>{
  if(trace.diagnosticErrors.length<ERROR_LIMIT)trace.diagnosticErrors.push({operation,error:message(error)});
 };
 const lifecycle=event=>{
  if(closed)return;
  trace.lifecycleCount++;
  trace.lifecycle.push({event,hostAtMs:performance.now(),activeOperationId});
  if(trace.lifecycle.length>LIFECYCLE_LIMIT){trace.lifecycle.shift();trace.lifecycleDiscarded++;}
 };
 const bind=(event,listener)=>{
  try{page.on(event,listener);bindings.push([event,listener]);}catch(error){fault('page listener '+event,error);}
 };
 // These existing Playwright events require no CDP session, evaluation or URL capture.
 bind('framenavigated',frame=>{try{if(frame===page.mainFrame())lifecycle('main-frame-navigated');}catch(error){fault('main-frame observation',error);}});
 for(const event of ['domcontentloaded','load','crash','close'])bind(event,()=>lifecycle(event));
 return {
  async observe(label,operation,timeoutMs=2000){
   const entry={id:++trace.operationCount,label,timeoutMs,outcome:'pending',hostStartedAtMs:performance.now()};
   trace.operations.push(entry);
   if(trace.operations.length>OPERATION_LIMIT){trace.operations.shift();trace.operationsDiscarded++;}
   activeOperationId=entry.id;
   try{
    return await observeWithDeadline(operation,timeoutMs,timing=>Object.assign(entry,timing));
   }catch(error){
    // Keep the original thrown object and timeout message authoritative.
    entry.error=message(error);
    if(entry.outcome==='pending'){entry.outcome='rejected';entry.hostElapsedMs=performance.now()-entry.hostStartedAtMs;}
    throw error;
   }finally{if(activeOperationId===entry.id)activeOperationId=null;}
  },
  observeHandle(label,operation,timeoutMs=2000){
   return observeOwnedHandle(op=>this.observe(label,op,timeoutMs),operation,(stage,error)=>fault(label+' '+stage,error));
  },
  dispose(){
   if(closed)return;closed=true;
   for(const [event,listener]of bindings){try{page.off(event,listener);}catch(error){fault('page listener removal '+event,error);}}
   bindings.length=0;
  },
 };
}

/** Own one WAY-01 observer across the actual navigation/reload boundaries.
 * Late installations are reclaimed by the existing deadline helper. A failed
 * cleanup invalidates the owner; it cannot attest another page or retry. */
function createJourneyObserverOwner(telemetry,label,install,clock=performance){
 let handle=null,busy=false,failed=false;
 const available=()=>{if(busy||failed)throw Error('Journey observer owner is busy or invalidated');};
 return {
  get handle(){return handle;},
  async install(){
   available();if(handle)throw Error('Journey observer already installed');busy=true;
   try{handle=await telemetry.observeHandle(label+'.install',install);}
   catch(error){failed=true;throw error;}finally{busy=false;}
  },
  async read(){
   available();if(!handle)throw Error('Journey observer is not installed');
   const owned=handle;busy=true;
   try{return await telemetry.observe(label+'.read',()=>owned.evaluate(o=>o.read()));}
   catch(error){failed=true;throw error;}finally{busy=false;}
  },
  async remove(){
   if(busy)throw Error('Journey observer operation is still active');
   if(!handle)return;
   const owned=handle;handle=null;busy=true;
   const deadline=clock.now()+2000;let failedCleanup=false,failure;
   const stage=async(name,operation)=>{
    try{
     await telemetry.observe(label+'.'+name,operation,Math.max(1,Math.min(2000,deadline-clock.now())));
     if(clock.now()>deadline)throw Error('Observer cleanup exceeded its existing deadline');
    }catch(error){if(!failedCleanup){failedCleanup=true;failure=error;}}
   };
   try{
    await stage('dispose',()=>owned.evaluate(o=>o.dispose()));
    // Release even if remote disposal rejected. The original error remains
    // authoritative; a successful release cannot convert it into acceptance.
    await stage('release',()=>owned.dispose());
    if(failedCleanup){failed=true;throw failure;}
   }finally{busy=false;}
  },
 };
}

module.exports={createObserverTelemetry,createJourneyObserverOwner};
