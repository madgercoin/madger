import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSettlementExit } from './use-settlement-exit';
import type { createExpeditionStore, HubPosition, HubProgress, HubReply, HubStation } from './profile';
type ExitMode='close'|'map'|'shop';
type HubOptions={progress:HubProgress;sound:boolean;calm:boolean;onPosition:(p:HubPosition)=>void;onInteract:(id:HubStation,p:HubPosition)=>HubReply;onExit:(mode:ExitMode)=>void;onError:(message:string)=>void;isSaveBlocked:()=>boolean};
type HubSession={dispose:()=>void;snapshot:()=>HubPosition};
declare global {interface Window {madgerMountBurrowHub?:(host:HTMLElement,options:HubOptions,signal:AbortSignal)=>Promise<HubSession>;}}
let moduleLoad:Promise<void>|null=null;
function loadHub(){
 if(window.madgerMountBurrowHub)return Promise.resolve();
 if(!moduleLoad)moduleLoad=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.type='module';script.src='/blackroot/hub-scene.mjs?v=burrow-surface-20261207-1';
  script.onload=()=>{if(window.madgerMountBurrowHub)resolve();else{moduleLoad=null;reject(Error('The Burrow scene did not register.'));}};
  script.onerror=()=>{moduleLoad=null;script.remove();reject(Error('The bundled Burrow scene could not load.'));};
  document.head.appendChild(script);
 });
 return moduleLoad;
}
type Props=Omit<HubOptions,'onError'>&{store:ReturnType<typeof createExpeditionStore>;saveError:string|null;onRetrySave:()=>void};
export function BurrowHub(props:Props){
 const [initial]=useState(()=>({progress:props.progress,sound:props.sound,calm:props.calm}));
 const [ready,setReady]=useState(false),[error,setError]=useState('');
 const {surface,locked,blocked,dismiss,requestExit,pending,boundaryError}=useSettlementExit(props.store,'burrow',props.onExit);
 const handlers=useRef(props);
 useEffect(()=>{handlers.current=props;},[props]);
 useEffect(()=>{
  if(Platform.OS!=='web')return;
  const controller=new AbortController();let session:HubSession|null=null;
  const showError=(message:string)=>{if(!controller.signal.aborted){setError(message);setReady(false);}};
  void loadHub().then(async()=>{
   if(controller.signal.aborted)return;
   const host=document.getElementById('madger-burrow-hub-host');
   if(!host||!window.madgerMountBurrowHub)throw Error('The Burrow viewport is unavailable.');
   const next=await window.madgerMountBurrowHub(host,{...initial,onPosition:p=>{if(!locked.current)handlers.current.onPosition(p);},onInteract:(id,p)=>handlers.current.onInteract(id,p),onExit:mode=>{void requestExit(mode);},onError:showError,isSaveBlocked:()=>blocked()||handlers.current.isSaveBlocked()},controller.signal);
   if(controller.signal.aborted){next.dispose();return;}
   session=next;surface.current=next;setReady(true);
  }).catch(e=>showError(e instanceof Error?e.message:'The Burrow scene could not start.'));
  return()=>{session?.dispose();surface.current=null;controller.abort();};
 },[initial,blocked,locked,requestExit,surface]);
 return <View style={styles.root}>
  <View nativeID="madger-burrow-hub-host" style={StyleSheet.absoluteFill}/>
  {!ready||error?<View style={styles.loading}>
   <Text style={styles.title}>{error?'Burrow graphics unavailable':'Entering the Burrow'}</Text>
   <Text style={styles.body}>{error||'Preparing the measured settlement, textures and character rig.'}</Text>
   <Pressable accessibilityRole="button" disabled={pending||Boolean(props.saveError)} onPress={()=>{void requestExit('close');}} style={styles.button}><Text style={styles.buttonText}>Return to Expedition</Text></Pressable>
  </View>:null}
  {props.saveError?<View style={styles.loading}><Text style={styles.title}>Settlement save interrupted</Text><Text style={styles.body}>{props.saveError}</Text><Text style={styles.body}>Your latest progress is held here. Retry the save to continue exploring.</Text><Pressable accessibilityRole="button" disabled={pending} onPress={props.onRetrySave} style={styles.button}><Text style={styles.buttonText}>Retry settlement save</Text></Pressable></View>:null}
  {pending?<View style={styles.loading}><Text style={styles.title}>Saving your departure</Text><Text style={styles.body}>Waiting for the exact position and quest progress to be saved.</Text></View>:null}{boundaryError&&!props.saveError?<View style={styles.loading}><Text style={styles.title}>Departure save not confirmed</Text><Text style={styles.body}>Your settlement remains open. Continue exploring, then try leaving again.</Text><Pressable accessibilityRole="button" onPress={dismiss} style={styles.button}><Text style={styles.buttonText}>Continue exploring</Text></Pressable></View>:null}
 </View>;
}
const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:'#0C241B'},loading:{position:'absolute',top:0,right:0,bottom:0,left:0,backgroundColor:'#102C23EE',justifyContent:'center',alignItems:'center',padding:22,gap:12},
 title:{fontSize:27,fontWeight:'800',color:'#FFD078',textAlign:'center'},body:{color:'#F9EED6',fontSize:15,textAlign:'center',lineHeight:21,maxWidth:320},
 button:{backgroundColor:'#EBC66E',borderRadius:12,padding:14},buttonText:{fontWeight:'800',color:'#102C23'},
});
