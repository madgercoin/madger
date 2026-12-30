import {restoreCaravanEnvelope,restoreCaravanReceipt} from './caravan-profile.mjs';
import {inspectCaravan} from './caravan-board.mjs';
import {openCaravanSession} from './caravan-session.mjs';

// Presentation owner for an already reserved caravan session. Neither
// leaving nor rendering grants progress. settle(runId) must acknowledge
// the exact durable terminal transaction, including idempotent retries.
export function createCaravanPanel(session,settle){
 if(!session||typeof settle!=='function')return null;
 let phase='open',pending=false,closed=false,revision=0,view;
 const listeners=new Set();
 function publish(){
  const s=session.getSnapshot(),b=s.board;
  view=Object.freeze({revision:++revision,phase:phase==='open'?s.phase:phase,runId:s.runId,board:b,
   canChoose:phase==='open'&&!pending&&s.phase==='ready'&&b.status==='active',
   canRetry:!pending&&(phase==='settle-retry'||(phase==='open'&&s.phase==='retry')),
   canSettle:phase==='open'&&!pending&&s.phase==='ready'&&b.status!=='active',
   canLeave:!pending&&phase==='open'&&s.phase==='ready'&&b.status==='active'});
  for(const f of listeners)try{f();}catch{/* A view cannot own the transaction. */}
 }
 publish();
 const valid=token=>!closed&&!pending&&token===view;
 async function perform(token,action,retry=false){
  if(!valid(token)||!(retry?view.canRetry&&phase==='open':view.canChoose))return false;
  pending=true;
  try{const s=session.getSnapshot(),operation=retry?session.retry(s):session.choose(s,action);publish();return await operation;}
  finally{pending=false;publish();}
 }
 async function finish(token){
  if(!valid(token)||!(view.canSettle||phase==='settle-retry'))return false;
  pending=true;phase='settling';const runId=view.runId;publish();
  // A synchronous unmount during notification must not start a new write.
  if(closed){pending=false;return false;}
  let ok=false;
  try{ok=await settle(runId)===true;}catch{/* Retry exact terminal receipt. */}
  pending=false;if(closed)return false;
  phase=ok?'settled':'settle-retry';publish();return ok;
 }
 function leave(token){
  if(!valid(token)||!view.canLeave)return false;
  closed=true;phase='closed';session.close();publish();listeners.clear();return true;
 }
 function dispose(){
  if(closed)return;
  closed=true;phase='closed';session.close();listeners.clear();publish();
 }
 return Object.freeze({getSnapshot:()=>view,subscribe:f=>{if(closed)return()=>{};listeners.add(f);return()=>listeners.delete(f);},
  choose:(token,action)=>perform(token,action),retry:token=>phase==='settle-retry'?finish(token):perform(token,null,true),
  finish,leave,dispose});
}

// Bind the existing serialized profile owner to a single live journal.
// Opening is read-only; reservation and recovery must be acknowledged first.
// Disposing releases the view, not any already-started disk transaction.
const ownedPanels=new WeakMap();
const recoveringPanels=new WeakSet();
export function openOwnedCaravanPanel(store){
 if(!store||typeof store.getSnapshot!=='function'||typeof store.caravan?.advance!=='function'||
  typeof store.caravan?.finish!=='function'||ownedPanels.has(store)||recoveringPanels.has(store))return null;
 const s=store.getSnapshot();
 if(!s?.ready||s.saving||s.error||s.caravanWritePending||s.profile?.caravanReceipt!==undefined)return null;
 const active=restoreCaravanEnvelope(s.profile,s.profile?.caravanJourney);
 if(!active)return null;
 const session=openCaravanSession(active.record,(before,next)=>store.caravan.advance(before,next));
 const panel=createCaravanPanel(session,id=>store.caravan.finish(id));
 if(!panel)return null;
 const release=()=>{if(ownedPanels.get(store)===owned)ownedPanels.delete(store);};
 const owned=Object.freeze({...panel,
  leave:token=>{const left=panel.leave(token);if(left)release();return left;},
  dispose:()=>{panel.dispose();release();},
 });
 ownedPanels.set(store,owned);
 return owned;
}

// Host recovery is explicit and owns no journal or gameplay action.
// A still-live journal must retry its own exact pending operation.
// A disposed journal can recover only the currently observed store token.
export async function recoverOwnedCaravanPanel(store,expected){
 if(!store||typeof store.getSnapshot!=='function'||typeof store.caravan?.recover!=='function'||
  ownedPanels.has(store)||recoveringPanels.has(store))return false;
 if(store.getSnapshot()!==expected||!expected?.ready||expected.saving||!expected.error)return false;
 recoveringPanels.add(store);
 try{return await store.caravan.recover(expected)===true;}
 catch{return false;}
 finally{recoveringPanels.delete(store);}
}

// Both browser and the bundled Android web host use the same surface rule.
// A historical acknowledged receipt alone is not a new caravan session.
export function caravanSurfaceRequired(s){
 return Boolean(s?.ready&&(s.caravanWritePending===true||s.profile?.caravanJourney!==undefined));
}
export function caravanHostStatus(s){
 const blocked={kind:'blocked',runId:null};
 if(!s?.ready||!s.profile)return blocked;
 const p=s.profile;
 if(p.caravanJourney!==undefined&&p.caravanReceipt!==undefined)return blocked;
 const active=restoreCaravanEnvelope(p,p.caravanJourney),terminal=restoreCaravanReceipt(p,p.caravanReceipt);
 const record=active??terminal;
 if(!record)return blocked;
 const runId=record.record.runId;
 if(s.saving||(s.caravanWritePending&&!s.error))return {kind:'saving',runId};
 if(s.error)return s.caravanWritePending?{kind:'recover',runId}:blocked;
 return {kind:active?'journal':'settled',runId};
}
// Check the actual acknowledged store snapshot, never merely a view phase.
export function caravanExitDisposition(s,runId){
 const status=caravanHostStatus(s);
 if(status.runId!==runId)return null;
 if(status.kind==='settled')return 'terminal';
 if(status.kind!=='journal')return null;
 const board=inspectCaravan(s.profile.caravanJourney.record.checkpoint);
 return board?.status==='active'?'checkpoint':null;
}

// Navigation is a separate acknowledgement from the durable record. Keep
// the journal live if the host rejects a stale/foreground transition.
// A queued callback cannot close a replacement owner or a later stage.
const exitingPanels=new WeakSet();
export function exitOwnedCaravanPanel(store,panel,token,onExit){
 if(!panel||ownedPanels.get(store)!==panel||exitingPanels.has(panel)||
  typeof onExit!=='function'||token!==panel.getSnapshot())return false;
 const expected=token.canLeave?'checkpoint':token.phase==='settled'?'terminal':null;
 const saved=store.getSnapshot();
 if(!expected||caravanExitDisposition(saved,token.runId)!==expected)return false;
 exitingPanels.add(panel);
 try{
  if(onExit(saved,token.runId)!==true)return false;
  panel.dispose();return true;
 }catch{return false;}
 finally{exitingPanels.delete(panel);}
}

// A local encounter can only explore the exact acknowledged journal stage.
// Neither mounting nor movement grants supplies, decisions or arrival. Capture
// the saved identity once; the per-frame permission check is constant-time.
export function caravanEncounterLease(store,panel,token){
 if(!panel||ownedPanels.get(store)!==panel||exitingPanels.has(panel)||
  token!==panel.getSnapshot()||token.phase!=='ready'||!token.canChoose)return null;
 const saved=store.getSnapshot();
 if(caravanExitDisposition(saved,token.runId)!=='checkpoint')return null;
 const record=restoreCaravanEnvelope(saved.profile,saved.profile.caravanJourney)?.record;
 if(!record||record.runId!==token.runId||JSON.stringify(record.checkpoint)!==JSON.stringify(token.board.checkpoint))return null;
 const board=inspectCaravan(record.checkpoint);
 if(!board||board.status!=='active'||board.step!==token.board.step)return null;
 const supplies=Object.freeze({water:Object.freeze([...board.water]),feed:board.feed,cargo:board.cargo,load:board.load,capacity:board.capacity});
 const isCurrent=()=>ownedPanels.get(store)===panel&&!exitingPanels.has(panel)&&panel.getSnapshot()===token&&store.getSnapshot()===saved;
 // Expose only the matching physical harness, well, shelter or ledger decision, using the
 // original journal transaction. Rendering and inspection remain read-only.
 const prop=board.step===2?'harness':board.step===3||board.step===6?'well':board.step===5?'shelter':board.step===8?'ledger':null;
 const id=prop==='harness'?'inspect':prop==='well'?'measure-full':prop==='shelter'?'shelter':prop==='ledger'?'reconcile':null;
 const choice=board.stage.choices.find(c=>c.id===id);
 const localAction=choice?Object.freeze({prop,id:choice.id,label:choice.label}):null;
 const chooseLocalAction=(propId,actionId)=>{
  if(!isCurrent()||!localAction||propId!==localAction.prop||actionId!==localAction.id)return Promise.resolve(false);
  return panel.choose(token,localAction.id);
 };
 return Object.freeze({runId:record.runId,seed:record.checkpoint.seed,stage:board.step,supplies,localAction,isCurrent,chooseLocalAction});
}
