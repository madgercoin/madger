import AsyncStorage from '@react-native-async-storage/async-storage';
import { EXPEDITION_KEY } from './profile';
import { createNativeSaveClient, nativeSaveObservation, NATIVE_SAVE_EVENT } from './native-save-protocol';
declare global { interface Window { __madgerNativeActive?: boolean; MadgerNative?: {getInitialStorage:()=>string;postMessage:(message:string)=>void}; } }
export function nativeGameHost(){return typeof window!=='undefined'?window.MadgerNative:undefined;}
let client: ReturnType<typeof createNativeSaveClient> | null = null;
// The Android view explicitly loads /expedition?nativeHost=1. Once hosted
// intent is observed, a missing bridge must never authorize browser storage.
let expectsNative = false;
let installedHost: ReturnType<typeof nativeGameHost>;
// One Android view owns one bridge and one ACK client. Never send a queued
// transaction to a detached bridge or silently bind its generation to another.
function requireCurrentHost(host:ReturnType<typeof nativeGameHost>){
 if(!host||host!==nativeGameHost()||!bridgeAvailable(host))throw Error('Android save bridge is unavailable. Retry when the game host is connected.');
 return host;
}
function bridgeAvailable(host:ReturnType<typeof nativeGameHost>){
 return Boolean(host&&typeof host.getInitialStorage==='function'&&typeof host.postMessage==='function');
}
export function installNativeGameStorage(){
 const host=nativeGameHost();
 if(host||(typeof window!=='undefined'&&(typeof window.__madgerNativeActive==='boolean'||new URLSearchParams(window.location.search).get('nativeHost')==='1')))expectsNative=true;
 if(!host||!bridgeAvailable(host)||client)return;
 // Initialization and migration are awaited by store.load, before it is ready.
 client=createNativeSaveClient({legacyKey:EXPEDITION_KEY,initial:()=>JSON.parse(requireCurrentHost(host).getInitialStorage()),local:localStorage,
  post:message=>requireCurrentHost(host).postMessage(message),listen:receive=>window.addEventListener(NATIVE_SAVE_EVENT,event=>receive((event as CustomEvent).detail)),
  observe:(request,mirrored)=>console.info('MADGER_NATIVE_SAVE_ACK',JSON.stringify(nativeSaveObservation(request,Date.now(),mirrored)))});
 installedHost=host;
}
function expeditionClient(key:string){
 if(key!==EXPEDITION_KEY)return null;
 installNativeGameStorage();
 if(expectsNative)requireCurrentHost(installedHost);
 return client;
}
export const expeditionStorage={
 async getItem(key:string){
  const native=expeditionClient(key);if(!native)return AsyncStorage.getItem(key);
  const host=installedHost,value=await native.getItem();
  // A queued or restored read may finish from the ACK client's cache without
  // contacting the bridge. Do not publish even a null profile to a retired view.
  requireCurrentHost(host);return value;
 },
 async setItem(key:string,value:string){const native=expeditionClient(key);if(native)await native.setItem(value);else await AsyncStorage.setItem(key,value);},
};
