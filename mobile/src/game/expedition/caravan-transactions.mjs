import {reserveCaravan,restoreCaravanEnvelope,advanceCaravan,settleCaravan,restoreCaravanReceipt} from './caravan-profile.mjs';

// Bind to one serialized expedition profile owner. persistProfile must
// synchronously compare expected profile identity and enqueue the exact
// replacement through the existing durable receipt path. True means the
// exact payload was acknowledged. Never introduce another storage queue.
// Other world mutations must reject an active caravan before route enablement.
export function createCaravanTransactions(getSnapshot,persistProfile){
 if(typeof getSnapshot!=='function'||typeof persistProfile!=='function')return null;
 let pending=false,disposed=false;
 async function write(expected,next){
  if(disposed||pending)return false;
  pending=true;
  try{return await persistProfile(expected,next)===true;}
  catch{return false;}
  finally{pending=false;}
 }
 function current(){
  if(disposed||pending)return null;
  const s=getSnapshot();
  return s?.ready&&!s.saving?s:null;
 }
 async function reserve(runId,seed){
  const s=current();if(!s)return false;
  const p=s.profile,existing=restoreCaravanEnvelope(p,p.caravanJourney);
  if(existing&&existing.record.runId===runId&&existing.record.checkpoint.seed===seed&&
   existing.record.checkpoint.actions.length===0)return write(p,p);
  if(s.error)return false;
  const next=reserveCaravan(p,runId,seed);
  return next?write(p,next):false;
 }
 async function advance(expected,next){
  if(disposed)return 'conflict';
  const s=current();if(!s)return 'retry';
  const p=s.profile,result=advanceCaravan(p,expected,next);
  if(result.outcome!=='committed')return 'conflict';
  if(s.error&&result.profile!==p)return 'retry';
  return await write(p,result.profile)?'committed':'retry';
 }
 async function finish(runId){
  const s=current();if(!s)return false;
  const p=s.profile,receipt=restoreCaravanReceipt(p,p.caravanReceipt);
  if(receipt?.record.runId===runId)return write(p,p);
  if(s.error)return false;
  const result=settleCaravan(p,runId);
  return result?write(p,result.profile):false;
 }
 // Recover an uncertain optimistic publication after its original view is gone.
 // The exact current snapshot is the token; resubmit only the same profile.
 async function recover(expectedSnapshot){
  const s=current();if(!s||s!==expectedSnapshot||!s.error)return false;
  const p=s.profile;
  if(p.caravanJourney!==undefined&&p.caravanReceipt!==undefined)return false;
  if(!restoreCaravanEnvelope(p,p.caravanJourney)&&!restoreCaravanReceipt(p,p.caravanReceipt))return false;
  return write(p,p);
 }
 return Object.freeze({reserve,advance,finish,recover,dispose:()=>{disposed=true;}});
}
