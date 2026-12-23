/** Scoped, read-only input evidence; this observer never decides acceptance. */
const {performance}=require('node:perf_hooks');
const {randomUUID}=require('node:crypto');
const TIMEOUT_MS=5000;

// A late protocol rejection is still handled by Promise.race. Never let a
// diagnostic request hide an action error or wait forever for an unresponsive page.
async function boundedDiagnostic(name,operation){
 let timer;
 const started=performance.now();
 try{
  const value=await Promise.race([
   Promise.resolve().then(operation),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(name+' timed out after '+TIMEOUT_MS+' ms')),TIMEOUT_MS);}),
  ]);
  return {ok:true,value,durationMs:Math.round((performance.now()-started)*100)/100};
 }catch(error){
  return {ok:false,error:String(error),durationMs:Math.round((performance.now()-started)*100)/100};
 }finally{clearTimeout(timer);}
}

async function observeHubInput(page,evidence,persist,action){
 const id=randomUUID(),key='__madgerInputObservation_'+id;
 const prefix='MADGER_HUB_INPUT_OBSERVATION '+id+' ',started=performance.now();
 Object.assign(evidence,{scope:'verifyHubActionInput only',timeoutMs:TIMEOUT_MS,events:[],diagnosticErrors:[],actionStatus:'not_started'});
 const errorRecord=(operation,error)=>evidence.diagnosticErrors.push({operation,error:String(error)});
 const save=()=>{
  try{persist();}
  catch(error){
   // Keep the action's result/error authoritative even when evidence storage fails.
   if(!evidence.persistenceError){evidence.persistenceError=String(error);console.error('HUB_INPUT_OBSERVATION_WRITE_ERROR',String(error));}
  }
 };
 const listener=message=>{
  try{
   const text=message.text();if(!text.startsWith(prefix))return;
   const event=JSON.parse(text.slice(prefix.length));
   evidence.events.push({...event,hostElapsedMs:Math.round((performance.now()-started)*100)/100});
   save();
  }catch(error){errorRecord('console receipt',error);save();}
 };
 try{page.on('console',listener);}catch(error){errorRecord('host listener installation',error);}
 try{
  save();
  const installed=await boundedDiagnostic('input observer installation',()=>page.evaluate(({key,prefix})=>{
   const state={stopped:false,raf:0,rafFrames:0,rafAt:null,sequence:0,bindings:[]};
   const snapshot=()=>{
    const hub=window.madgerHubDiagnostics,buttons=document.querySelectorAll('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button');
    return {at:performance.now(),hasFocus:document.hasFocus(),visibility:document.visibilityState,
     rafFrames:state.rafFrames,rafAt:state.rafAt,observedEvents:state.sequence,
     buttonCount:buttons.length,pressed:buttons[1]?.getAttribute('aria-pressed')??null,
     activeElement:document.activeElement?.tagName??null,
     hub:hub?{renderedFrames:hub.renderedFrames,frameAt:hub.frameAt,frameMs:hub.frameMs,
      simulationSeconds:hub.simulationSeconds,position:hub.position,stage:hub.stage}:null};
   };
   const emit=(event,phase)=>{
    if(state.stopped)return;
    const target=event.target,button=target?.closest?.('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button');
    state.sequence++;
    const row={...snapshot(),sequence:state.sequence,type:event.type,phase,
     trusted:event.isTrusted,prevented:event.defaultPrevented,eventAt:event.timeStamp,
     label:button?.textContent??null,
     target:target===window?'window':target===document?'document':target?.nodeName??null,
     button:typeof event.button==='number'?event.button:null,
     buttons:typeof event.buttons==='number'?event.buttons:null,
     pointerId:typeof event.pointerId==='number'?event.pointerId:null,
     pointerType:event.pointerType??null,key:event.key??null,code:event.code??null,
     repeat:event.repeat??null};
    // Emit each receipt now; the host saves it even if the action never returns.
    console.info(prefix+JSON.stringify(row));
   };
   const bind=(target,type,listener,capture=false)=>{
    target.addEventListener(type,listener,capture);state.bindings.push([target,type,listener,capture]);
   };
   state.snapshot=snapshot;
   state.stop=()=>{
    state.stopped=true;cancelAnimationFrame(state.raf);
    for(const [target,type,listener,capture] of state.bindings)target.removeEventListener(type,listener,capture);
    state.bindings.length=0;delete window[key];
   };
   window[key]=state;
   for(const type of ['pointerdown','pointerup','mousedown','mouseup','auxclick','click','contextmenu','keydown','keyup'])
    bind(window,type,event=>emit(event,'capture'),true);
   // At the end of bubbling, allow all synchronous handlers to finish before
   // reading defaultPrevented. This observes cancellation without changing it.
   for(const type of ['contextmenu','keydown','keyup'])
    bind(window,type,event=>queueMicrotask(()=>emit(event,'bubble')));
   for(const type of ['focus','blur'])
    bind(window,type,event=>{if(event.target===window)emit(event,'window');});
   bind(document,'visibilitychange',event=>emit(event,'document'));
   const tick=at=>{if(state.stopped)return;state.rafFrames++;state.rafAt=at;state.raf=requestAnimationFrame(tick);};
   state.raf=requestAnimationFrame(tick);
   return snapshot();
  },{key,prefix}));
  evidence.before=installed.ok?installed.value:{error:installed.error};
  evidence.installation={ok:installed.ok,durationMs:installed.durationMs};
  if(!installed.ok)errorRecord('installation',installed.error);
  evidence.actionStatus='running';save();
  try{
   const result=await action();evidence.actionStatus='passed';return result;
  }catch(error){
   evidence.actionStatus='failed';evidence.actionError=String(error);
   if(error?.hubActionCleanupErrors)evidence.actionCleanupErrors=error.hubActionCleanupErrors;
   save();throw error;
  }
 }finally{
  // Snapshot and cleanup share one bounded operation, so a failed snapshot
  // cannot prevent listener/RAF removal once the page can execute this callback.
  try{
   const stopped=await boundedDiagnostic('input observer snapshot and cleanup',()=>page.evaluate(key=>{
    const state=window[key];
    if(!state)return {observerPresent:false,hasFocus:document.hasFocus(),visibility:document.visibilityState};
    try{return {observerPresent:true,...state.snapshot()};}
    finally{state.stop();}
   },key));
   evidence.after=stopped.ok?stopped.value:{error:stopped.error};
   evidence.cleanup={ok:stopped.ok,durationMs:stopped.durationMs};
   if(!stopped.ok)errorRecord('snapshot and cleanup',stopped.error);
  }finally{
   try{page.off('console',listener);}catch(error){errorRecord('host listener removal',error);}
   evidence.hostElapsedMs=Math.round((performance.now()-started)*100)/100;
   save();
  }
 }
}

module.exports={boundedDiagnostic,observeHubInput};
