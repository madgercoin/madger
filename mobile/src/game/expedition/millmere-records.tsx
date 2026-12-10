import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { millmereEligible, normalizeMillmere, type createExpeditionStore, type HubPosition, type MillmereProgress, type MillmereReply, type MillmereStation } from './profile';

type ExitMode='close'|'map';
type Store=ReturnType<typeof createExpeditionStore>;
type Options={progress:MillmereProgress;calm:boolean;onPosition:(p:HubPosition)=>void;onInteract:(id:MillmereStation,p:HubPosition)=>MillmereReply;onExit:(mode:ExitMode,p:HubPosition)=>Promise<boolean>;onError:(message:string)=>void;isSaveBlocked:()=>boolean};
type Session={dispose:()=>void;snapshot:()=>HubPosition};
declare global {interface Window {madgerMountMillmere?:(host:HTMLElement,options:Options,signal:AbortSignal)=>Promise<Session>;}}
let moduleLoad:Promise<void>|null=null;
function loadRecords(){
 if(window.madgerMountMillmere)return Promise.resolve();
 if(!moduleLoad)moduleLoad=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.type='module';script.src='/blackroot/millmere-visit.mjs?v=records-20261210-1';
  const fail=()=>{moduleLoad=null;script.remove();reject(Error('The bundled Millmere scene could not load.'));};
  script.onload=()=>window.madgerMountMillmere?resolve():fail();script.onerror=fail;document.head.appendChild(script);
 });
 return moduleLoad;
}
export function MillmereRecords({store,progress,calm,onExit,saveError}:{store:Store;progress:MillmereProgress;calm:boolean;onExit:(mode:ExitMode)=>void;saveError:string|null}){
 const [initial]=useState(()=>({progress,calm})),[ready,setReady]=useState(false),[error,setError]=useState(''),[boundaryError,setBoundaryError]=useState(''),[busy,setBusy]=useState(false),[attempt,setAttempt]=useState(0);
 const live=useRef(false),locked=useRef(false),surface=useRef<Session|null>(null),exitHandler=useRef(onExit);
 useEffect(()=>{exitHandler.current=onExit;},[onExit]);
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const boundary=useCallback(async(mode:ExitMode,p?:HubPosition)=>{
  if(locked.current)return false;
  locked.current=true;setBusy(true);setBoundaryError('');
  let done=false;
  try{
   await store.flush();let current=store.getSnapshot();
   if(!current.ready||current.error||!millmereEligible(current.profile))return false;
   if(p){await store.saveMillmerePosition(p);await store.flush();current=store.getSnapshot();
    if(current.error||!millmereEligible(current.profile)||JSON.stringify(current.profile.world?.settlements?.millmere?.position)!==JSON.stringify(p))return false;}
   if(live.current){done=true;exitHandler.current(mode);}
   return done;
  }catch{return false;}
  finally{if(!done){locked.current=false;if(live.current){setBusy(false);setBoundaryError('The exact Records House save is not confirmed. Retry before leaving.');}}}
 },[store]);
 useEffect(()=>{
  const controller=new AbortController();let session:Session|null=null;
  const showError=(message:string)=>{if(!controller.signal.aborted){setError(message);setReady(false);}};
  void loadRecords().then(async()=>{
   if(controller.signal.aborted)return;
   const host=document.getElementById('madger-millmere-host');if(!host||!window.madgerMountMillmere)throw Error('The Records House viewport is unavailable.');
   const current=store.getSnapshot();
   if(!current.ready||!millmereEligible(current.profile))throw Error('Complete the outward river arrival before entering.');
   const next=await window.madgerMountMillmere(host,{...initial,progress:normalizeMillmere(current.profile.world?.settlements?.millmere),
    onPosition:p=>{if(!locked.current)void store.saveMillmerePosition(p);},onInteract:store.interactMillmere,onExit:(mode,p)=>boundary(mode,p),onError:showError,isSaveBlocked:()=>locked.current||Boolean(store.getSnapshot().error)},controller.signal);
   if(controller.signal.aborted){next.dispose();return;}session=next;surface.current=next;setReady(true);
  }).catch(e=>showError(e instanceof Error?e.message:'The Records House scene could not start.'));
  return()=>{session?.dispose();surface.current=null;controller.abort();};
 },[attempt,initial,store,boundary]);
 const retry=async()=>{
  if(locked.current)return;locked.current=true;setBusy(true);
  try{await store.retry();await store.flush();if(live.current&&!store.getSnapshot().error)setBoundaryError('');}
  finally{locked.current=false;if(live.current)setBusy(false);}
 };
 return <View style={styles.root}><View nativeID="madger-millmere-host" style={StyleSheet.absoluteFill}/>
  {!ready||error||saveError||boundaryError||busy?<View style={styles.overlay}>
   <Text style={styles.title}>{saveError||boundaryError?'Records House save needs attention':error?'Millmere graphics unavailable':'Entering Millmere Records House'}</Text>
   <Text style={styles.body}>{saveError||boundaryError||error||'Preparing the measured public ground floor. This visit begins inside the Records House.'}</Text>
   {saveError?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{void retry();}} style={styles.button}><Text style={styles.buttonText}>Retry settlement save</Text></Pressable>:null}
   {error&&!saveError?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{setError('');setReady(false);setAttempt(v=>v+1);}} style={styles.button}><Text style={styles.buttonText}>Retry Millmere graphics</Text></Pressable>:null}
   {boundaryError&&!saveError&&!error?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>setBoundaryError('')} style={styles.button}><Text style={styles.buttonText}>Continue exploring</Text></Pressable>:null}
   <Pressable disabled={busy||Boolean(saveError)} accessibilityRole="button" onPress={()=>{void boundary('close',surface.current?.snapshot());}} style={styles.button}><Text style={styles.buttonText}>Save and return to Expedition</Text></Pressable>
  </View>:null}
 </View>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:'#122D38'},overlay:{...StyleSheet.absoluteFill,backgroundColor:'#122D38EE',justifyContent:'center',alignItems:'center',padding:22,gap:12},title:{fontSize:27,fontWeight:'800',color:'#FFD078',textAlign:'center'},body:{color:'#F9EED6',fontSize:15,textAlign:'center',lineHeight:21,maxWidth:320},button:{backgroundColor:'#EBC66E',borderRadius:12,padding:14},buttonText:{fontWeight:'800',color:'#142D38'}});
