import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { millmereEligible, normalizeMillmere, type createExpeditionStore, type HubPosition, type MillmereProgress, type MillmereReply, type MillmereStation } from './profile';
import { useSettlementExit } from './use-settlement-exit';
import { createSettlementMount } from './settlement-mount';

type ExitMode='close'|'map';
type Store=ReturnType<typeof createExpeditionStore>;
type Options={progress:MillmereProgress;calm:boolean;onPosition:(p:HubPosition)=>void;onInteract:(id:MillmereStation,p:HubPosition)=>MillmereReply|null;onExit:(mode:ExitMode,p:HubPosition)=>Promise<boolean>;onError:(message:string)=>void;isSaveBlocked:()=>boolean};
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
 const [initial]=useState(()=>({progress,calm})),[ready,setReady]=useState(false),[error,setError]=useState(''),[retrying,setRetrying]=useState(false),[attempt,setAttempt]=useState(0);
 const live=useRef(false);
 const {surface,locked,blocked,dismiss,requestExit,pending,boundaryError}=useSettlementExit(store,'millmere',onExit);
 const busy=pending||retrying;
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 useEffect(()=>{
  const mount=createSettlementMount(surface);
  const showError=(message:string)=>{if(mount.live()){setError(message);setReady(false);}};
  void loadRecords().then(async()=>{
   if(!mount.live())return;
   const host=document.getElementById('madger-millmere-host');if(!host||!window.madgerMountMillmere)throw Error('The Records House viewport is unavailable.');
   const current=store.getSnapshot();
   if(!current.ready||!millmereEligible(current.profile))throw Error('Complete the outward river arrival before entering.');
   const next=await window.madgerMountMillmere(host,{...initial,progress:normalizeMillmere(current.profile.world?.settlements?.millmere),
    onPosition:p=>{if(mount.canSavePosition()&&!locked.current)void store.saveMillmerePosition(p);},onInteract:(id,p)=>mount.live()?store.interactMillmere(id,p):null,onExit:mode=>mount.live()?requestExit(mode):Promise.resolve(false),onError:showError,isSaveBlocked:()=>!mount.live()||blocked()},mount.signal);
   if(mount.attach(next))setReady(true);
  }).catch(e=>showError(e instanceof Error?e.message:'The Records House scene could not start.'));
  return mount.dispose;
 },[attempt,initial,store,requestExit,blocked,locked,surface]);
 const retry=async()=>{
  if(locked.current)return;locked.current=true;setRetrying(true);
  try{await store.retry();await store.flush();if(live.current&&!store.getSnapshot().error)dismiss();}
  finally{locked.current=false;if(live.current)setRetrying(false);}
 };
 return <View style={styles.root}><View nativeID="madger-millmere-host" style={StyleSheet.absoluteFill}/>
  {!ready||error||saveError||boundaryError||busy?<View style={styles.overlay}>
   <Text style={styles.title}>{saveError||boundaryError?'Records House save needs attention':error?'Millmere graphics unavailable':pending?'Saving your departure':'Entering Millmere Records House'}</Text>
   <Text style={styles.body}>{saveError||(boundaryError?'The exact Records House save is not confirmed. Retry before leaving.':error)|| (pending?'Waiting for the exact position and quest progress to be saved.':'Preparing the measured public ground floor. This visit begins inside the Records House.')}</Text>
   {saveError?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{void retry();}} style={styles.button}><Text style={styles.buttonText}>Retry settlement save</Text></Pressable>:null}
   {error&&!saveError?<Pressable disabled={busy} accessibilityRole="button" onPress={()=>{setError('');setReady(false);setAttempt(v=>v+1);}} style={styles.button}><Text style={styles.buttonText}>Retry Millmere graphics</Text></Pressable>:null}
   {boundaryError&&!saveError&&!error?<Pressable disabled={busy} accessibilityRole="button" onPress={dismiss} style={styles.button}><Text style={styles.buttonText}>Continue exploring</Text></Pressable>:null}
   <Pressable disabled={busy||Boolean(saveError)} accessibilityRole="button" onPress={()=>{void requestExit('close');}} style={styles.button}><Text style={styles.buttonText}>Save and return to Expedition</Text></Pressable>
  </View>:null}
 </View>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:'#122D38'},overlay:{...StyleSheet.absoluteFill,backgroundColor:'#122D38EE',justifyContent:'center',alignItems:'center',padding:22,gap:12},title:{fontSize:27,fontWeight:'800',color:'#FFD078',textAlign:'center'},body:{color:'#F9EED6',fontSize:15,textAlign:'center',lineHeight:21,maxWidth:320},button:{backgroundColor:'#EBC66E',borderRadius:12,padding:14},buttonText:{fontWeight:'800',color:'#142D38'}});
