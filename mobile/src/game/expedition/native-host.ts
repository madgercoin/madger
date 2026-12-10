import AsyncStorage from '@react-native-async-storage/async-storage';
import { EXPEDITION_KEY } from './profile';
import { createNativeSaveClient, nativeSaveObservation, NATIVE_SAVE_EVENT } from './native-save-protocol';
declare global { interface Window { __madgerNativeActive?: boolean; MadgerNative?: {getInitialStorage:()=>string;postMessage:(message:string)=>void}; } }
export function nativeGameHost(){return typeof window!=='undefined'?window.MadgerNative:undefined;}
let client: ReturnType<typeof createNativeSaveClient> | null = null;
export function installNativeGameStorage(){
 const host=nativeGameHost();if(!host||client)return;
 // Initialization and migration are awaited by store.load, before it is ready.
 client=createNativeSaveClient({legacyKey:EXPEDITION_KEY,initial:()=>JSON.parse(host.getInitialStorage()),local:localStorage,
  post:message=>host.postMessage(message),listen:receive=>window.addEventListener(NATIVE_SAVE_EVENT,event=>receive((event as CustomEvent).detail)),
  observe:(request,mirrored)=>console.info('MADGER_NATIVE_SAVE_ACK',JSON.stringify(nativeSaveObservation(request,Date.now(),mirrored)))});
}
export const expeditionStorage={
 async getItem(key:string){installNativeGameStorage();return key===EXPEDITION_KEY&&client?client.getItem():AsyncStorage.getItem(key);},
 async setItem(key:string,value:string){installNativeGameStorage();if(key===EXPEDITION_KEY&&client)await client.setItem(value);else await AsyncStorage.setItem(key,value);},
};
