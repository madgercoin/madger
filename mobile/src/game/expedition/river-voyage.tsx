import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as physics from './river';
import { RiverSession } from './river-session';
import { createRiverBoundary, riverInputBlocked, riverCheckpointConfirmed, riverCheckpointRecoveryNeeded } from './river-boundary';
import type { RiverJourney } from './river-journey';
import type { createExpeditionStore } from './profile';

type Store = ReturnType<typeof createExpeditionStore>;
type MountOptions = {physics:typeof physics;session:RiverSession;runId:string;calm:boolean;onCheckpoint:(state:physics.RiverState)=>void;onError:(message:string)=>void;isSaveBlocked:()=>boolean};
type Mounted = {dispose:()=>void};
declare global { interface Window { madgerMountRiverVoyage?:(host:HTMLElement,options:MountOptions,signal:AbortSignal)=>Mounted; } }
let moduleLoad:Promise<void>|null=null;
function loadRiver(){
 if(window.madgerMountRiverVoyage)return Promise.resolve();
 if(!moduleLoad)moduleLoad=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.type='module';script.src='/blackroot/river-voyage.mjs?v=way03-20261210-1';
  const fail=()=>{moduleLoad=null;script.remove();reject(Error('The bundled river scene could not load.'));};
  script.onload=()=>window.madgerMountRiverVoyage?resolve():fail();
  script.onerror=fail;document.head.appendChild(script);
 });
 return moduleLoad;
}

export function RiverVoyage({journey,store,calm,saveError,onExit,onSettled}:{journey:RiverJourney;store:Store;calm:boolean;saveError:string|null;onExit:(runId:string,state:physics.RiverState)=>Promise<boolean>;onSettled:(outcome:'docked'|'lost')=>boolean}){
 const [session]=useState(()=>new RiverSession(journey.state.seed,journey.state));
 const [persistBoundary]=useState(()=>createRiverBoundary(store,journey.runId));
 const saved=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot);
 const [viewState,setViewState]=useState(()=>session.snapshot());
 const mode=viewState.mode;
 const [checkpointFailed,setCheckpointFailed]=useState(false);
 const [ready,setReady]=useState(false),[error,setError]=useState(''),[initialSaved,setInitialSaved]=useState(false);
 const [attempt,setAttempt]=useState(0),[busy,setBusy]=useState(false),[boundaryError,setBoundaryError]=useState('');
 const owner=useRef<object|null>(null),locked=useRef(false),checkpointRejected=useRef(false),initialBoundary=useRef(false),handlers=useRef({onExit,onSettled});
 useEffect(()=>{handlers.current={onExit,onSettled};},[onExit,onSettled]);
 useEffect(()=>{
  // The keyed voyage can replay its effects while a durable write drains.
  // Only the current lifetime may navigate or release its UI lock.
  const active={};owner.current=active;locked.current=false;
  // A retired owner cannot clear the busy UI for a new boundary.
  void Promise.resolve().then(()=>{if(owner.current===active&&!locked.current)setBusy(false);});
  return()=>{if(owner.current===active)owner.current=null;};
 },[]);
 // New atlas departures are not allowed to move before their initial intent
 // is durably queued and flushed. Subsequent periodic saves do not stall play.
 useEffect(()=>{
  let cancelled=false;
  void store.flush().then(()=>{if(!cancelled){initialBoundary.current=true;setInitialSaved(true);}});
  return()=>{cancelled=true;};
 },[store]);
 useEffect(()=>{
  const controller=new AbortController();let surface:Mounted|null=null;
  const showError=(message:string)=>{if(!controller.signal.aborted){setError(message);setReady(false);}};
  const save=(state:physics.RiverState)=>{
   // An explicit boundary owns the final write; lifecycle disposal cannot
   // queue a later checkpoint behind it.
   if(controller.signal.aborted||locked.current)return;
   setViewState(state);
   void store.saveRiverCheckpoint(journey.runId,state).then(written=>{
    if(!written&&!controller.signal.aborted&&!locked.current){
     checkpointRejected.current=true;setCheckpointFailed(true);session.pause('user');setViewState(session.snapshot());
     setBoundaryError('The exact voyage save is not confirmed. Retry before leaving.');
    }
   });
  };
  void loadRiver().then(()=>{
   if(controller.signal.aborted)return;
   const host=document.getElementById('madger-river-host');
   if(!host||!window.madgerMountRiverVoyage)throw Error('The river viewport is unavailable.');
   surface=window.madgerMountRiverVoyage(host,{physics,session,calm,runId:journey.runId,onCheckpoint:save,onError:showError,isSaveBlocked:()=>controller.signal.aborted||!initialBoundary.current||locked.current||checkpointRejected.current||riverInputBlocked(store.getSnapshot(),journey.runId,session.snapshot())},controller.signal);
   setReady(true);
  }).catch(e=>showError(e instanceof Error?e.message:'The river scene could not start.'));
  return()=>{try{surface?.dispose();}finally{controller.abort();}};
 },[attempt,journey.runId,session,store,calm]);
 const boundary=async(settle:boolean)=>{
  const active=owner.current;
  if(!active||locked.current||checkpointRejected.current||store.getSnapshot().error||
     (initialBoundary.current&&riverCheckpointRecoveryNeeded(store.getSnapshot(),journey.runId,session.snapshot())))return;
  locked.current=true;setBusy(true);setBoundaryError('');session.pause('user');setViewState(session.snapshot());
  let done=false,confirmed=false;
  try{
   const state=session.snapshot();
   confirmed=await persistBoundary(state,settle,false,()=>owner.current===active);
   done=confirmed;
   if(done&&owner.current===active){
    if(settle)done=(state.mode==='docked'||state.mode==='lost')&&handlers.current.onSettled(state.mode)===true;
    else done=await handlers.current.onExit(journey.runId,state);
   }
   if(!done&&owner.current===active){
    // A rejected boundary can leave an older, structurally identical save in
    // memory. It is not a receipt for this attempt. Explicit recovery owns
    // the next write; neither Native Back nor a second arrival can bypass it.
    if(!confirmed){checkpointRejected.current=true;setCheckpointFailed(true);}
    setBoundaryError(confirmed?'Voyage saved. Leaving was interrupted. Try leaving again.':'The exact voyage save is not confirmed. Retry before leaving.');
   }
  }catch{done=false;if(owner.current===active){
   if(!confirmed){checkpointRejected.current=true;setCheckpointFailed(true);}
   setBoundaryError(confirmed?'Voyage saved. Leaving was interrupted. Try leaving again.':'Voyage save interrupted. Retry before leaving.');
  }}
  finally{if(!done&&owner.current===active){locked.current=false;setBusy(false);}}
 };
 const backRef=useRef(boundary);useEffect(()=>{backRef.current=boundary;});
 useEffect(()=>{
  const active=owner.current;
  const back=()=>{if(active&&owner.current===active)void backRef.current(false);};
  window.addEventListener('madger-native-back',back);return()=>window.removeEventListener('madger-native-back',back);
 },[]);
 const terminal=mode==='docked'||mode==='lost';
 const retry=async()=>{
  const active=owner.current;
  if(!active||locked.current)return;
  locked.current=true;setBusy(true);session.pause('user');setViewState(session.snapshot());
  try{
   const state=session.snapshot();
   // The terminal transaction may already have removed the journey in memory
   // even though its durable write failed. Only its owning boundary can retry.
   const retryTerminal=(state.mode==='docked'||state.mode==='lost')&&!store.getSnapshot().profile.riverJourney;
   const written=retryTerminal?await persistBoundary(state,true,true,()=>owner.current===active):await store.saveRiverCheckpoint(journey.runId,state);
   if(!retryTerminal)await store.flush();
   const snapshot=store.getSnapshot();
   if(owner.current===active&&written&&snapshot.ready&&!snapshot.saving&&!snapshot.error&&
      (retryTerminal||riverCheckpointConfirmed(snapshot,journey.runId,state))){checkpointRejected.current=false;setCheckpointFailed(false);setBoundaryError('');}
   else if(owner.current===active){checkpointRejected.current=true;setCheckpointFailed(true);setBoundaryError('The exact voyage save is not confirmed. Retry before leaving.');}
  }catch{if(owner.current===active){checkpointRejected.current=true;setCheckpointFailed(true);setBoundaryError('Voyage save interrupted. Retry before leaving.');}}
  finally{if(owner.current===active){locked.current=false;setBusy(false);}}
 };
 const receiptMissing=initialSaved&&riverCheckpointRecoveryNeeded(saved,journey.runId,viewState);
 // A confirmed checkpoint followed by a failed navigation is not a save failure.
 const recoveryNeeded=Boolean(saveError||saved.error||checkpointFailed||receiptMissing);
 return <View style={styles.root}>
  <View nativeID="madger-river-host" style={StyleSheet.absoluteFill}/>
  {mode==='paused'&&ready&&initialSaved&&!error&&!recoveryNeeded&&!boundaryError?<View pointerEvents="none" style={styles.saveStatus}>
   <Text accessibilityLiveRegion="polite" style={styles.body}>{saved.saving?'Saving voyage…':
    !checkpointFailed&&!riverInputBlocked(saved,journey.runId,viewState)?'Voyage saved':'Voyage save not confirmed'}</Text>
  </View>:null}
  {!ready||!initialSaved||error||terminal||recoveryNeeded||boundaryError||busy?<View style={styles.overlay}>
   <Text style={styles.title}>{recoveryNeeded?'Voyage save needs attention':boundaryError?'Voyage saved':terminal?(mode==='docked'?'Berth secured':'Voyage interrupted'):error?'River graphics unavailable':'Preparing the river'}</Text>
   <Text style={styles.body}>{saveError||saved.error||boundaryError||(receiptMissing?'The exact voyage save is not confirmed. Retry before leaving.':'')||error||(terminal?(mode==='docked'?'Confirm the saved arrival at Millmere.':'Return to Reedbank without an arrival reward.'):'Loading the bundled waterway and your exact recovery point.')}</Text>
   {recoveryNeeded?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{void retry();}} style={styles.button}><Text style={styles.buttonText}>Retry voyage save</Text></Pressable>:null}
   {error&&!terminal&&!recoveryNeeded?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{setError('');setReady(false);setAttempt(a=>a+1);}} style={styles.button}><Text style={styles.buttonText}>Retry river graphics</Text></Pressable>:null}
   {terminal?<Pressable disabled={busy||recoveryNeeded} accessibilityRole="button" onPress={()=>{void boundary(true);}} style={styles.button}><Text style={styles.buttonText}>{mode==='docked'?'Confirm Millmere arrival':'Return to Reedbank'}</Text></Pressable>:null}
   <Pressable disabled={busy||recoveryNeeded} accessibilityRole="button" onPress={()=>{void boundary(false);}} style={styles.button}><Text style={styles.buttonText}>Save voyage and exit</Text></Pressable>
  </View>:<View style={styles.exit}><Pressable accessibilityRole="button" onPress={()=>{void boundary(false);}} style={styles.button}><Text style={styles.buttonText}>Save and exit</Text></Pressable></View>}
 </View>;
}
const styles=StyleSheet.create({saveStatus:{position:'absolute',left:12,top:118,backgroundColor:'#142D38EE',padding:8,borderRadius:8},root:{flex:1,backgroundColor:'#142D38'},overlay:{...StyleSheet.absoluteFill,backgroundColor:'#142D38EE',justifyContent:'center',alignItems:'center',padding:22,gap:12},title:{fontSize:27,fontWeight:'800',color:'#FFD078',textAlign:'center'},body:{color:'#F9EED6',fontSize:15,lineHeight:21,textAlign:'center',maxWidth:340},button:{backgroundColor:'#EBC66E',borderRadius:12,padding:14},buttonText:{fontWeight:'800',color:'#142D38'},exit:{position:'absolute',right:12,top:118}});
