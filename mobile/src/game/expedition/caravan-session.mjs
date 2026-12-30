import {inspectCaravan,chooseCaravan} from './caravan-board.mjs';

// The caller must open a record that has already been durably reserved by the
// world owner. No independent storage key, departure, arrival or award here.
// commit(expected,next) must atomically compare the FULL record and the
// enclosing journey/profile identity, persist next, and return "committed"
// only on durable acknowledgement. A repeat of an already committed exact
// next record is idempotently committed; unrelated data returns "conflict".
// An unavailable/uncertain acknowledgement returns "retry" or throws.
const freeze=value=>{
 if(value&&typeof value==='object'&&!Object.isFrozen(value)){
  for(const child of Object.values(value))freeze(child);
  Object.freeze(value);
 }
 return value;
};
function readRecord(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||
 !Object.hasOwn(raw,'runId')||!Object.hasOwn(raw,'checkpoint')||
 typeof raw.runId!=='string'||raw.runId.length<1||raw.runId.length>160||
 /[\u0000-\u0020\u007f]/.test(raw.runId))return null;
 const board=inspectCaravan(raw.checkpoint);
 if(!board)return null;
 return {record:freeze({runId:raw.runId,checkpoint:board.checkpoint}),board:freeze(board)};
}

// Use an actual snapshot identity as the input token: queued callbacks from
// an old stage, double taps and earlier failed writes cannot advance another
// stage even if its action has the same name (e.g. "steady").
export function openCaravanSession(raw,commit){
 const initial=readRecord(raw);
 if(!initial||typeof commit!=='function')return null;
 let current=initial,pending=null,closed=false;
 let snapshot=freeze({phase:'ready',runId:current.record.runId,board:current.board});
 const publish=phase=>{snapshot=freeze({phase,runId:current.record.runId,board:current.board});};
 async function persist(){
  const attempt=pending;
  publish('saving');
  let outcome;
  try{outcome=await commit(attempt.expected,attempt.next.record);}catch{outcome='retry';}
  // Closing the panel is not cancellation of an in-flight disk write.
  // A reopened owner must read the actual durable record.
  if(closed)return false;
  if(outcome==='committed'){
   current=attempt.next;pending=null;publish('ready');return true;
  }
  if(outcome==='conflict'){pending=null;publish('conflict');return false;}
  publish('retry');return false;
 }
 function choose(token,action){
  if(closed||token!==snapshot||snapshot.phase!=='ready')return Promise.resolve(false);
  const board=chooseCaravan(current.record.checkpoint,action);
  if(!board)return Promise.resolve(false);
  const next=readRecord({runId:current.record.runId,checkpoint:board.checkpoint});
  if(!next)return Promise.resolve(false);
  pending={expected:current.record,next};
  return persist();
 }
 function retry(token){
  if(closed||token!==snapshot||snapshot.phase!=='retry'||!pending)return Promise.resolve(false);
  return persist();
 }
 function close(){
  if(!closed){closed=true;pending=null;publish('closed');}
 }
 return Object.freeze({getSnapshot:()=>snapshot,choose,retry,close});
}
