import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { HubPosition, LatchfordProgress, LatchfordReply, LatchfordStation } from './profile';
type ExitMode='close'|'map';
type Options={progress:LatchfordProgress;sound:boolean;calm:boolean;onPosition:(p:HubPosition)=>void;onInteract:(id:LatchfordStation,p:HubPosition)=>LatchfordReply;onExit:(mode:ExitMode)=>void;onError:(message:string)=>void;isSaveBlocked:()=>boolean};
type Session={dispose:()=>void;snapshot:()=>HubPosition};
declare global {interface Window {madgerMountLatchford?:(host:HTMLElement,options:Options,signal:AbortSignal)=>Promise<Session>;}}
let moduleLoad:Promise<void>|null=null;
function loadSettlement(){
 if(window.madgerMountLatchford)return Promise.resolve();
 if(!moduleLoad)moduleLoad=new Promise<void>((resolve,reject)=>{
  const script=document.createElement('script');script.type='module';script.src='/blackroot/latchford-scene.mjs?v=accord-20261209-1';
  script.onload=()=>{if(window.madgerMountLatchford)resolve();else{moduleLoad=null;reject(Error('The Latchford scene did not register.'));}};
  script.onerror=()=>{moduleLoad=null;script.remove();reject(Error('The bundled Latchford scene could not load.'));};document.head.appendChild(script);
 });return moduleLoad;
}
export function LatchfordSettlement(props:Omit<Options,'onError'|'isSaveBlocked'>&{saveError:string|null;onRetrySave:()=>void}){
 const [initial]=useState(()=>({progress:props.progress,sound:props.sound,calm:props.calm})),[ready,setReady]=useState(false),[error,setError]=useState('');
 const handlers=useRef(props);useEffect(()=>{handlers.current=props;},[props]);
 useEffect(()=>{
  if(Platform.OS!=='web')return;const controller=new AbortController();let session:Session|null=null;
  const showError=(message:string)=>{if(!controller.signal.aborted){setError(message);setReady(false);}};
  void loadSettlement().then(async()=>{
   if(controller.signal.aborted)return;const host=document.getElementById('madger-latchford-host');if(!host||!window.madgerMountLatchford)throw Error('The Latchford viewport is unavailable.');
   const next=await window.madgerMountLatchford(host,{...initial,onPosition:p=>handlers.current.onPosition(p),onInteract:(id,p)=>handlers.current.onInteract(id,p),onExit:mode=>handlers.current.onExit(mode),onError:showError,isSaveBlocked:()=>Boolean(handlers.current.saveError)},controller.signal);
   if(controller.signal.aborted){next.dispose();return;}session=next;setReady(true);
  }).catch(e=>showError(e instanceof Error?e.message:'The Latchford scene could not start.'));
  return()=>{session?.dispose();controller.abort();};
 },[initial]);
 return <View style={styles.root}><View nativeID="madger-latchford-host" style={StyleSheet.absoluteFill}/>{!ready||error?<View style={styles.loading}><Text style={styles.title}>{error?'Latchford graphics unavailable':'Entering Latchford'}</Text><Text style={styles.body}>{error||'Preparing the civic settlement and the Accord Convoy House.'}</Text><Pressable accessibilityRole="button" onPress={()=>props.onExit('close')} style={styles.button}><Text style={styles.buttonText}>Return to Expedition</Text></Pressable></View>:null}{props.saveError?<View style={styles.loading}><Text style={styles.title}>Settlement save interrupted</Text><Text style={styles.body}>{props.saveError}</Text><Text style={styles.body}>Your latest progress is held here. Retry the save to continue exploring.</Text><Pressable accessibilityRole="button" onPress={props.onRetrySave} style={styles.button}><Text style={styles.buttonText}>Retry settlement save</Text></Pressable></View>:null}</View>;
}
const styles=StyleSheet.create({root:{flex:1,backgroundColor:'#122D38'},loading:{position:'absolute',top:0,right:0,bottom:0,left:0,backgroundColor:'#122D38EE',justifyContent:'center',alignItems:'center',padding:22,gap:12},title:{fontSize:27,fontWeight:'800',color:'#FFD078',textAlign:'center'},body:{color:'#F9EED6',fontSize:15,textAlign:'center',lineHeight:21,maxWidth:320},button:{backgroundColor:'#EBC66E',borderRadius:12,padding:14},buttonText:{fontWeight:'800',color:'#142D38'}});
