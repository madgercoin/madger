import { useCallback, useEffect, useRef, useState } from 'react';
import type { createExpeditionStore, HubPosition } from './profile';
import { confirmSettlementExit, type SettlementPlace } from './settlement-boundary';

type Store=ReturnType<typeof createExpeditionStore>;
type Surface={snapshot:()=>HubPosition};

/** One mounted settlement owns its departure. Native Back, the viewport
 * exit, and the loading/error overlay all take the same durable path. */
export function useSettlementExit<M extends 'close'|'map'|'shop'>(store:Store,place:SettlementPlace,onExit:(mode:M)=>void){
 const surface=useRef<Surface|null>(null),locked=useRef(false),failure=useRef(false),live=useRef(false),handler=useRef(onExit);
 const [pending,setPending]=useState(false),[boundaryError,setBoundaryError]=useState(false);
 useEffect(()=>{handler.current=onExit;},[onExit]);
 const blocked=useCallback(()=>locked.current||failure.current||Boolean(store.getSnapshot().error),[store]);
 const dismiss=useCallback(()=>{failure.current=false;setBoundaryError(false);},[]);
 const requestExit=useCallback(async(mode:M)=>{
  if(!live.current||locked.current||store.getSnapshot().error)return false;
  locked.current=true;failure.current=false;setPending(true);setBoundaryError(false);
  let done=false;
  try{
   const position=surface.current?.snapshot();
   if(await confirmSettlementExit(store,place,position)&&live.current){
    handler.current(mode);done=true;
   }
   return done;
  }catch{return false;}
  finally{if(!done){locked.current=false;if(live.current){failure.current=true;setPending(false);setBoundaryError(true);}}}
 },[place,store]);
 useEffect(()=>{
  live.current=true;
  const back=()=>{void requestExit('close' as M);};
  if(typeof window!=='undefined')window.addEventListener('madger-native-back',back);
  return()=>{live.current=false;if(typeof window!=='undefined')window.removeEventListener('madger-native-back',back);};
 },[requestExit]);
 return {surface,locked,blocked,dismiss,requestExit,pending,boundaryError};
}
