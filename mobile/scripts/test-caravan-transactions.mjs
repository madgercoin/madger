import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseCaravan} from '../src/game/expedition/caravan-board.mjs';
import {restoreCaravanReceipt} from '../src/game/expedition/caravan-profile.mjs';
import {createCaravanTransactions} from '../src/game/expedition/caravan-transactions.mjs';
const fresh=()=>({version:1,coins:77,checkpoint:null,completedIds:['prior'],
 world:{version:1,at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5,journey:null}});
const clone=x=>JSON.parse(JSON.stringify(x));
// Simulate optimistic publication and exact acknowledgement, not device IO.
function owner(initial=fresh()){
 let durable=clone(initial),snapshot={ready:true,saving:false,error:null,profile:clone(initial)},attempts=0,mode='ok',release;
 const persist=async(expected,next)=>{
  if(snapshot.profile!==expected||snapshot.saving)return false;
  attempts++;snapshot={...snapshot,profile:next,saving:true};
  const m=mode;mode='ok';
  if(m==='hold')await new Promise(r=>{release=r;});
  if(m!=='before')durable=clone(next);
  const ok=m!=='before'&&m!=='after';
  snapshot={...snapshot,saving:false,error:ok?null:'uncertain'};
  return ok;
 };
 return {tx:createCaravanTransactions(()=>snapshot,persist),get:()=>snapshot,durable:()=>clone(durable),attempts:()=>attempts,
  fail:m=>{mode=m;},release:()=>release(),set:x=>{snapshot={...snapshot,...x};}};
}
const record=o=>o.get().profile.caravanJourney.record;
const next=(o,a)=>({...record(o),checkpoint:chooseCaravan(record(o).checkpoint,a).checkpoint});
const step=async(o,a)=>assert.equal(await o.tx.advance(record(o),next(o,a)),'committed');
const safe=['balanced','steady','inspect','measure-full','steady','shelter','measure-full','steady','reconcile'];
test('unknown reservation acknowledgement preserves identity',async()=>{
 const o=owner();o.fail('after');
 assert.equal(await o.tx.reserve('r1',42),false);
 assert.deepEqual(o.durable().caravanJourney.record,record(o));
 assert.equal(await o.tx.reserve('r2',42),false);
 assert.equal(await o.tx.reserve('r1',43),false);
 assert.equal(await o.tx.reserve('r1',42),true);
 assert.equal(o.attempts(),2);await step(o,'balanced');
 assert.equal(await o.tx.reserve('r1',42),false);
});
test('failed write retries only exact action',async()=>{
 const o=owner();assert.equal(await o.tx.reserve('r1',1),true);
 const a=record(o),b=next(o,'balanced');o.fail('before');
 assert.equal(await o.tx.advance(a,b),'retry');
 assert.deepEqual(o.durable().caravanJourney.record,a);
 assert.equal(await o.tx.advance(record(o),next(o,'steady')),'retry');
 assert.equal(await o.tx.advance(a,b),'committed');
 assert.deepEqual(o.durable().caravanJourney.record,b);
 assert.equal(o.attempts(),3);
});
test('synchronous pending ownership rejects concurrent writes',async()=>{
 const o=owner();assert.equal(await o.tx.reserve('r1',1),true);
 const a=record(o),b=next(o,'balanced');o.fail('hold');
 const first=o.tx.advance(a,b);
 assert.equal(await o.tx.advance(a,b),'retry');
 assert.equal(await o.tx.finish('r1'),false);
 assert.equal(await o.tx.reserve('r2',1),false);
 o.release();assert.equal(await first,'committed');
 assert.equal(o.attempts(),2);
});
test('terminal retry and cold reentry preserve exact once-only arrival',async()=>{
 for(const mode of ['before','after']){
  const o=owner();assert.equal(await o.tx.reserve('r1',1),true);
  for(const a of safe)await step(o,a);
  o.fail(mode);assert.equal(await o.tx.finish('r1'),false);
  const p=o.get().profile,receipt=p.caravanReceipt;
  assert.equal(p.world.at,'ossara');assert.equal(p.world.gameDays,17);
  assert.deepEqual(restoreCaravanReceipt(p,receipt),receipt);
  assert.equal(await o.tx.finish('prior'),false);
  assert.equal(await o.tx.finish('r1'),true);
  assert.equal(o.durable().world.gameDays,17);assert.equal(o.durable().coins,77);
  assert.equal(o.durable().completedIds.filter(x=>x==='r1').length,1);
  const cold=owner(o.durable());assert.equal(await cold.tx.finish('r1'),true);
  assert.equal(cold.durable().world.gameDays,17);assert.equal(await cold.tx.finish('prior'),false);
  assert.equal(restoreCaravanReceipt(p,{...receipt,originDay:6}),null);
  assert.equal(restoreCaravanReceipt(p,{...receipt,record:{...receipt.record,checkpoint:{...receipt.record.checkpoint,actions:[]}}}),null);
  assert.equal(restoreCaravanReceipt({...p,world:{...p.world,at:'millmere'}},receipt),null);
  assert.equal(restoreCaravanReceipt({...p,world:{...p.world,gameDays:18}},receipt),null);
  assert.equal(restoreCaravanReceipt({...p,checkpoint:{}},receipt),null);
 }
});
test('cancel receipt never unlocks destination; new departure retires it',async()=>{
 const o=owner();assert.equal(await o.tx.reserve('r1',1),true);await step(o,'cancel');
 o.fail('after');assert.equal(await o.tx.finish('r1'),false);
 assert.equal(await o.tx.finish('r1'),true);
 assert.deepEqual(o.durable().world,fresh().world);
 assert.equal(await o.tx.reserve('r1',1),false);
 assert.equal(await o.tx.reserve('r2',1),true);
 assert.equal(o.durable().caravanReceipt,undefined);
 assert.equal(await o.tx.finish('r1'),false);
});
test('foreign run and disposed or unready owner cannot write',async()=>{
 const o=owner();assert.equal(await o.tx.finish('prior'),false);o.set({ready:false});
 assert.equal(await o.tx.reserve('r1',1),false);
 o.set({ready:true});o.tx.dispose();assert.equal(await o.tx.reserve('r1',1),false);
 assert.equal(await o.tx.advance({},{}),'conflict');assert.equal(o.attempts(),0);
});

test('orphaned reservation and decision acknowledgement retries the identical profile',async()=>{
 for(const mode of ['before','after']){
  const o=owner();o.fail(mode);assert.equal(await o.tx.reserve('orphan',42),false);
  const reservation=o.get(),exact=clone(reservation.profile);
  assert.equal(await o.tx.recover({...reservation}),false);
  assert.equal(await o.tx.recover(reservation),true);
  assert.deepEqual(o.durable(),exact);assert.equal(o.attempts(),2);
  assert.equal(await o.tx.recover(reservation),false);
  const a=record(o),b=next(o,'balanced');o.fail(mode);
  assert.equal(await o.tx.advance(a,b),'retry');
  const decision=o.get(),same=clone(decision.profile);
  assert.equal(await o.tx.recover(decision),true);
  assert.deepEqual(o.durable(),same);
  assert.deepEqual(o.durable().caravanJourney.record.checkpoint.actions,['balanced']);
  assert.equal(o.durable().world.at,'millmere');assert.equal(o.durable().world.gameDays,5);
  assert.equal(o.attempts(),4);
 }
});
test('orphaned terminal receipt recovery does not repeat arrival or cancellation',async()=>{
 for(const mode of ['before','after'])for(const complete of [true,false]){
  const o=owner();assert.equal(await o.tx.reserve('orphan-terminal',42),true);
  for(const a of complete?safe:['cancel'])await step(o,a);
  o.fail(mode);assert.equal(await o.tx.finish('orphan-terminal'),false);
  const pending=o.get(),exact=clone(pending.profile),attempts=o.attempts();
  assert.equal(await o.tx.recover(pending),true);
  assert.deepEqual(o.durable(),exact);assert.equal(o.attempts(),attempts+1);
  assert.equal(o.durable().world.at,complete?'ossara':'millmere');
  assert.equal(o.durable().world.gameDays,complete?17:5);
  assert.equal(o.durable().completedIds.filter(x=>x==='orphan-terminal').length,1);
  assert.equal(await o.tx.recover(pending),false);
 }
});
test('orphan recovery refuses unrelated, malformed, stale and competing snapshots',async()=>{
 const o=owner();o.set({error:'unrelated'});
 assert.equal(await o.tx.recover(o.get()),false);assert.equal(o.attempts(),0);
 o.set({error:null});assert.equal(await o.tx.reserve('orphan',1),true);
 assert.equal(await o.tx.recover(o.get()),false);
 const a=record(o),b=next(o,'balanced');o.fail('before');assert.equal(await o.tx.advance(a,b),'retry');
 const expected=o.get();
 for(const patch of [{ready:false},{saving:true},{profile:{...expected.profile,caravanReceipt:{}}},{profile:{...expected.profile,caravanJourney:{}}}]){
  o.set(patch);assert.equal(await o.tx.recover(o.get()),false);
  o.set(expected);assert.equal(await o.tx.recover(expected),false);
 }
 const current=o.get();o.fail('hold');const work=o.tx.recover(current);
 assert.equal(await o.tx.recover(current),false);assert.equal(await o.tx.finish('orphan'),false);
 o.release();assert.equal(await work,true);assert.equal(o.attempts(),3);
 o.tx.dispose();assert.equal(await o.tx.recover(o.get()),false);
});
