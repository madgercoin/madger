import { useCallback, useEffect, useRef, useState } from 'react';
import type { createExpeditionStore, HubPosition } from './profile';
import { confirmSettlementExit, type SettlementPlace } from './settlement-boundary';

type Store=ReturnType<typeof createExpeditionStore>;
type Surface={snapshot:()=>HubPosition};

/** One mounted settlement owns its departure. Native Back, the viewport
 * exit, and the loading/error overlay all take the same durable path. */
export function useSettlementExit<M extends 'close'|'map'|'shop'>(store:Store,place:SettlementPlace,onExit:(mode:M)=>boolean){
 const surface=useRef<Surface|null>(null),locked=useRef(false),failure=useRef(false),recovery=useRef(false),owner=useRef<{store:Store;place:SettlementPlace}|null>(null),handler=useRef(onExit);
 const [pending,setPending]=useState(false),[boundaryError,setBoundaryError]=useState(false),[retrying,setRetrying]=useState(false),[recoveryRequired,setRecoveryRequired]=useState(false);
 useEffect(()=>{handler.current=onExit;},[onExit]);
 const owns=useCallback(()=>owner.current?.store===store&&owner.current?.place===place,[store,place]);
 const blocked=useCallback(()=>!owns()||locked.current||failure.current||Boolean(store.getSnapshot().error),[owns,store]);
 const dismiss=useCallback(()=>{if(owns()&&!locked.current&&!recovery.current){failure.current=false;setBoundaryError(false);}},[owns]);
 const requestExit=useCallback(async(mode:M)=>{
  const active=owner.current;
  if(!active||!owns()||locked.current||recovery.current||store.getSnapshot().error)return false;
  locked.current=true;failure.current=false;setPending(true);setBoundaryError(false);setRetrying(false);setRecoveryRequired(false);
  let done=false;
  try{
   const position=surface.current?.snapshot();
   if(await confirmSettlementExit(store,place,position,()=>owner.current===active)&&owner.current===active){
    done=handler.current(mode)===true;
   }
   return done;
  }catch{return false;}
  finally{if(!done&&owner.current===active){locked.current=false;failure.current=true;setPending(false);setBoundaryError(true);}}
 },[place,store,owns]);
 // A failed retry remains a recovery obligation even if the store clears its error.
 // Retry owns the same lock as departure, but only its exact mount receipt may
 // release it or clear an error. Durable writes from a retired owner still drain.
 const retrySave=useCallback(async()=>{
  const active=owner.current;
  if(!active||!owns()||locked.current)return false;
  locked.current=true;recovery.current=true;setPending(false);setRecoveryRequired(true);setRetrying(true);let recovered=false;
  try{
   await store.retry();await store.flush();
   const snapshot=store.getSnapshot();
   if(owner.current!==active||!snapshot.ready||snapshot.error||snapshot.saving)return false;
   recovered=true;return true;
  }catch{return false;}
  finally{if(owner.current===active){locked.current=false;failure.current=!recovered;recovery.current=!recovered;setRecoveryRequired(!recovered);setBoundaryError(!recovered);setRetrying(false);}}
 },[owns,store]);
 useEffect(()=>{
  // An effect replay or replacement may overlap an older durable write.
  // Let that write finish, but never let it navigate or unlock this owner.
  const active={store,place};owner.current=active;
  locked.current=false;failure.current=false;recovery.current=false;
  // Reset presentation only for the same idle owner. An immediately queued
  // departure/retry owns its own flags and must not be cleared by the reset.
  void Promise.resolve().then(()=>{if(owner.current===active&&!locked.current&&!failure.current&&!recovery.current){setRecoveryRequired(false);setPending(false);setBoundaryError(false);setRetrying(false);}});
  const back=()=>{if(owner.current===active)void requestExit('close' as M);};
  if(typeof window!=='undefined')window.addEventListener('madger-native-back',back);
  return()=>{if(owner.current===active)owner.current=null;if(typeof window!=='undefined')window.removeEventListener('madger-native-back',back);};
 },[requestExit,store,place]);
 return {surface,locked,blocked,dismiss,requestExit,pending,boundaryError,retrySave,retrying,recoveryRequired};
}
