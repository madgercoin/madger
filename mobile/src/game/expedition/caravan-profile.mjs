import {WAY08_CARAVAN as W,newCaravanCheckpoint,inspectCaravan,chooseCaravan} from './caravan-board.mjs';

// Pure profile transactions for the outward WAY-08 caravan. The caller owns
// serialization and durable acknowledgement. No storage key, route enablement,
// UI unlock, currency award, or reverse itinerary is provided here.
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const idOK=id=>typeof id==='string'&&id.length>0&&id.length<=100&&!/[\u0000-\u0020\u007f]/.test(id);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function caravanWorldEligible(p){
 const w=p?.world;
 return Boolean(p?.version===1&&w?.version===1&&w.at===W.from&&w.journey===null&&
  Array.isArray(w.visited)&&w.visited.includes(W.from)&&Array.isArray(w.completed)&&
  (w.completed.includes('WAY-03')||w.completed.includes('WAY-04'))&&
  Number.isSafeInteger(w.gameDays)&&w.gameDays>=0&&w.gameDays+W.days<=1000000&&
  Array.isArray(p.completedIds)&&p.checkpoint===null&&p.riverJourney===undefined);
}
function validatedRecord(raw){
 if(!exact(raw,['runId','checkpoint'])||!idOK(raw.runId))return null;
 const board=inspectCaravan(raw.checkpoint);
 return board?{record:{runId:raw.runId,checkpoint:board.checkpoint},board}:null;
}
export function reserveCaravan(p,runId,seed){
 if(!caravanWorldEligible(p)||p.caravanJourney!==undefined||!idOK(runId)||p.completedIds.includes(runId))return null;
 const checkpoint=newCaravanCheckpoint(seed);if(!checkpoint)return null;
 const {caravanReceipt:previous,...rest}=p;
 return {...rest,caravanJourney:{version:1,originDay:p.world.gameDays,record:{runId,checkpoint}}};
}
export function restoreCaravanEnvelope(p,raw){
 if(!caravanWorldEligible(p)||p.caravanReceipt!==undefined||!exact(raw,['version','originDay','record'])||
  raw.version!==1||raw.originDay!==p.world.gameDays)return null;
 const v=validatedRecord(raw.record);
 if(!v||p.completedIds.includes(v.record.runId))return null;
 return {version:1,originDay:raw.originDay,record:v.record};
}
// A successful command must add exactly one reachable decision from the
// expected record. Even the idempotent path validates that transition.
export function advanceCaravan(p,expected,next){
 const current=restoreCaravanEnvelope(p,p?.caravanJourney);
 const before=validatedRecord(expected),after=validatedRecord(next);
 const conflict={outcome:'conflict',profile:p};
 if(!current||!before||!after||before.record.runId!==current.record.runId||
  after.record.runId!==current.record.runId)return conflict;
 const a=before.record.checkpoint,b=after.record.checkpoint;
 if(b.actions.length!==a.actions.length+1)return conflict;
 const reachable=chooseCaravan(a,b.actions.at(-1));
 if(!reachable||!same(reachable.checkpoint,b))return conflict;
 if(same(current.record,after.record))return {outcome:'committed',profile:p};
 if(!same(current.record,before.record))return conflict;
 return {outcome:'committed',profile:{...p,caravanJourney:{...current,record:after.record}}};
}
// Only the actual stored terminal record is eligible to settle. Completion
// removes it and records the same run ID, destination and days in one profile.
// Lost/cancelled journeys consume no regional planning days or unlocks.
export function settleCaravan(p,runId){
 const current=restoreCaravanEnvelope(p,p?.caravanJourney);
 if(!current||current.record.runId!==runId)return null;
 const board=inspectCaravan(current.record.checkpoint);
 if(!board||board.status==='active')return null;
 const {caravanJourney:unused,...rest}=p;
 const w=p.world,complete=board.status==='complete';
 const world=complete?{...w,at:W.to,visited:[...new Set([...w.visited,W.to])],
  completed:[...new Set([...w.completed,W.routeId])],gameDays:w.gameDays+W.days}:w;
 const caravanReceipt={version:1,originDay:current.originDay,record:current.record};
 return {profile:{...rest,world,caravanReceipt,completedIds:[...p.completedIds,runId].slice(-512)},
  outcome:board.status,report:complete?board.result:null};
}

// Re-derive a terminal receipt from the stored history and resulting world.
// A generic completedIds hit is not a caravan settlement acknowledgement.
export function restoreCaravanReceipt(p,raw){
 if(!exact(raw,['version','originDay','record'])||raw.version!==1||
  !Number.isSafeInteger(raw.originDay)||raw.originDay<0||raw.originDay+W.days>1000000||
  p?.version!==1||p.caravanJourney!==undefined||p.checkpoint!==null||p.riverJourney!==undefined||
  p.world?.version!==1||p.world.journey!==null||!Array.isArray(p.completedIds))return null;
 const v=validatedRecord(raw.record);
 if(!v||v.board.status==='active'||!p.completedIds.includes(v.record.runId))return null;
 const w=p.world,complete=v.board.status==='complete';
 if(!Array.isArray(w.visited)||!Array.isArray(w.completed)||
  !w.visited.includes(W.from)||!(w.completed.includes('WAY-03')||w.completed.includes('WAY-04'))||
  w.at!==(complete?W.to:W.from)||w.gameDays!==raw.originDay+(complete?W.days:0)||
  (complete&&(!w.visited.includes(W.to)||!w.completed.includes(W.routeId))))return null;
 return {version:1,originDay:raw.originDay,record:v.record};
}

// Validate both serialized and normalized profiles. Adding visited places,
// clamping days or discarding damaged competing journeys during normalization
// must never manufacture caravan eligibility. Invalid active records stop
// loading so the store can preserve the original bytes. Stale terminal
// receipts may retire: they acknowledge an arrival, never grant one.
export function restoreCaravanFields(raw,normalized){
 if(!normalized||normalized.version!==1||
  normalized.caravanJourney!==undefined||normalized.caravanReceipt!==undefined)
  throw Error('Invalid caravan normalization base');
 if(raw?.caravanJourney!==undefined){
  if(raw.caravanReceipt!==undefined)throw Error('Conflicting caravan records');
  const before=restoreCaravanEnvelope(raw,raw.caravanJourney);
  const after=restoreCaravanEnvelope(normalized,raw.caravanJourney);
  if(!before||!after||!same(before,after))throw Error('Saved caravan could not be recovered');
  return {...normalized,caravanJourney:after};
 }
 if(raw?.caravanReceipt!==undefined){
  const before=restoreCaravanReceipt(raw,raw.caravanReceipt);
  const after=restoreCaravanReceipt(normalized,raw.caravanReceipt);
  if(before&&after&&same(before,after))return {...normalized,caravanReceipt:after};
 }
 return normalized;
}
