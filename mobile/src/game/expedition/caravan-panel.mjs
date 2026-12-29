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
  let ok=false;
  try{ok=await settle(runId)===true;}catch{/* Retry exact terminal receipt. */}
  pending=false;phase=ok?'settled':'settle-retry';publish();return ok;
 }
 function leave(token){
  if(!valid(token)||!view.canLeave)return false;
  closed=true;phase='closed';session.close();publish();return true;
 }
 return Object.freeze({getSnapshot:()=>view,subscribe:f=>{listeners.add(f);return()=>listeners.delete(f);},
  choose:(token,action)=>perform(token,action),retry:token=>phase==='settle-retry'?finish(token):perform(token,null,true),
  finish,leave});
}
