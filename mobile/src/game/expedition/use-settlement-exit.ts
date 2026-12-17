import { useCallback, useEffect, useRef, useState } from 'react';
import type { createExpeditionStore, HubPosition } from './profile';
import { confirmSettlementExit, type SettlementPlace } from './settlement-boundary';

type Store=ReturnType<typeof createExpeditionStore>;
type Surface={snapshot:()=>HubPosition};

/** One mounted settlement owns its departure. Native Back, the viewport
 * exit, and the loading/error overlay all take the same durable path. */
export function useSettlementExit<M extends 'close'|'map'|'shop'>(store:Store,place:SettlementPlace,onExit:(mode:M)=>void){
 const surface=useRef<Surface|null>(null),locked=useRef(false),failure=useRef(false),owner=useRef<{store:Store;place:SettlementPlace}|null>(null),handler=useRef(onExit);
 const [pending,setPending]=useState(false),[boundaryError,setBoundaryError]=useState(false);
 useEffect(()=>{handler.current=onExit;},[onExit]);
 const owns=useCallback(()=>owner.current?.store===store&&owner.current?.place===place,[store,place]);
 const blocked=useCallback(()=>!owns()||locked.current||failure.current||Boolean(store.getSnapshot().error),[owns,store]);
 const dismiss=useCallback(()=>{if(owns()){failure.current=false;setBoundaryError(false);}},[owns]);
 const requestExit=useCallback(async(mode:M)=>{
  const active=owner.current;
  if(!active||!owns()||locked.current||store.getSnapshot().error)return false;
  locked.current=true;failure.current=false;setPending(true);setBoundaryError(false);
  let done=false;
  try{
   const position=surface.current?.snapshot();
   if(await confirmSettlementExit(store,place,position)&&owner.current===active){
    handler.current(mode);done=true;
   }
   return done;
  }catch{return false;}
  finally{if(!done&&owner.current===active){locked.current=false;failure.current=true;setPending(false);setBoundaryError(true);}}
 },[place,store,owns]);
 useEffect(()=>{
  // An effect replay or replacement may overlap an older durable write.
  // Let that write finish, but never let it navigate or unlock this owner.
  const active={store,place};owner.current=active;
  locked.current=false;failure.current=false;setPending(false);setBoundaryError(false);
  const back=()=>{if(owner.current===active)void requestExit('close' as M);};
  if(typeof window!=='undefined')window.addEventListener('madger-native-back',back);
  return()=>{if(owner.current===active)owner.current=null;if(typeof window!=='undefined')window.removeEventListener('madger-native-back',back);};
 },[requestExit,store,place]);
 return {surface,locked,blocked,dismiss,requestExit,pending,boundaryError};
}
