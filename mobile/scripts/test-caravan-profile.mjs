import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseCaravan,inspectCaravan} from '../src/game/expedition/caravan-board.mjs';
import {openCaravanSession} from '../src/game/expedition/caravan-session.mjs';
import {caravanWorldEligible,reserveCaravan,restoreCaravanEnvelope,restoreCaravanFields,advanceCaravan,settleCaravan} from '../src/game/expedition/caravan-profile.mjs';

const profile=()=>({version:1,coins:77,checkpoint:null,completedIds:['prior'],
 world:{version:1,at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5,journey:null}});
const clone=o=>JSON.parse(JSON.stringify(o));
const start=(seed=1)=>reserveCaravan(profile(),'caravan-1',seed);
const record=p=>p.caravanJourney.record;
const next=(p,action)=>({runId:record(p).runId,checkpoint:chooseCaravan(record(p).checkpoint,action).checkpoint});
const step=(p,action)=>{const r=advanceCaravan(p,record(p),next(p,action));assert.equal(r.outcome,'committed');return r.profile;};
const safe=['balanced','steady','inspect','measure-full','steady','shelter','measure-full','steady','reconcile'];

test('reserve only at earned idle Millmere, with a new run identity and safe day budget',()=>{
 const p=profile();assert.equal(caravanWorldEligible(p),true);assert.equal(p.caravanJourney,undefined);
 for(const changes of [{checkpoint:{}},{riverJourney:{}},{completedIds:['caravan-1']},{caravanJourney:{}}])
  assert.equal(reserveCaravan({...p,...changes},'caravan-1',1),null);
 for(const changes of [{at:'ossara'},{visited:['burrow']},{completed:[]},{journey:{}},{gameDays:999989}])
  assert.equal(reserveCaravan({...p,world:{...p.world,...changes}},'caravan-1',1),null);
 assert.equal(reserveCaravan(p,'bad id',1),null);assert.equal(reserveCaravan(p,'ok',-1),null);
 const j=start();assert.deepEqual(j.world,p.world);
 assert.equal(j.coins,77);assert.deepEqual(record(j).checkpoint.actions,[]);
 const river={...p,world:{...p.world,completed:['WAY-03']}};assert.ok(reserveCaravan(river,'river-arrival',1));
});
test('cold restore binds exact envelope, earned origin, day and run',()=>{
 const p=step(start(),'balanced');assert.deepEqual(restoreCaravanEnvelope(p,clone(p.caravanJourney)),p.caravanJourney);
 for(const changes of [{version:2},{originDay:6},{unknown:1},{record:{...record(p),runId:'prior'}}])
  assert.equal(restoreCaravanEnvelope(p,{...p.caravanJourney,...changes}),null);
 const wrong=clone(p);wrong.caravanJourney.record.checkpoint.to='millmere';assert.equal(restoreCaravanEnvelope(wrong,wrong.caravanJourney),null);
 assert.equal(restoreCaravanEnvelope({...p,world:{...p.world,gameDays:6}},p.caravanJourney),null);
});
test('CAS accepts exactly one reachable action and retries only the same transition',()=>{
 const p=start(),a=record(p),b=next(p,'balanced'),r=advanceCaravan(p,a,b);
 assert.equal(r.outcome,'committed');assert.deepEqual(record(r.profile),b);assert.deepEqual(record(p),a);
 assert.equal(advanceCaravan(r.profile,a,b).profile,r.profile);
 const alternative=next(p,'water-heavy');
 assert.equal(advanceCaravan(r.profile,a,alternative).outcome,'conflict');
 const forged=clone(b);forged.checkpoint.seed++;
 assert.equal(advanceCaravan(p,a,forged).outcome,'conflict');
 const skip=clone(b);skip.checkpoint.actions.push('steady');
 assert.equal(advanceCaravan(p,a,skip).outcome,'conflict');
 assert.equal(advanceCaravan(r.profile,b,a).outcome,'conflict');
 assert.equal(advanceCaravan(p,{...a,runId:'foreign'},b).outcome,'conflict');
});
test('safe journey advances days once, preserves unrelated profile fields and rejects stale settlement',()=>{
 for(const seed of [0,1,2,7,42,4294967295]){
  let p=start(seed);assert.equal(settleCaravan(p,'caravan-1'),null);
  for(const action of safe){p=step(p,action);p={...p,caravanJourney:restoreCaravanEnvelope(p,clone(p.caravanJourney))};assert.ok(p.caravanJourney);}
  assert.equal(inspectCaravan(record(p).checkpoint).status,'complete');
  assert.equal(settleCaravan(p,'wrong'),null);
  const r=settleCaravan(p,'caravan-1');assert.equal(r.outcome,'complete');assert.equal(r.profile.world.at,'ossara');
  assert.equal(r.profile.world.gameDays,17);assert.equal(r.profile.coins,77);assert.equal(r.report.measuredStops.length,2);
  assert.deepEqual(r.profile.world.completed,['WAY-01','WAY-04','WAY-08']);
  assert.equal(r.profile.caravanJourney,undefined);assert.equal(settleCaravan(r.profile,'caravan-1'),null);
  assert.equal(advanceCaravan(r.profile,record(p),record(p)).outcome,'conflict');
  assert.equal(p.world.at,'millmere');assert.equal(p.world.gameDays,5);
 }
});
test('loss and cancellation remain at origin without days or new access',()=>{
 for(const actions of [['cancel'],['balanced','steady','force-shortcut']]){
  let p=start();for(const a of actions)p=step(p,a);
  const r=settleCaravan(p,'caravan-1');assert.ok(['lost','cancelled'].includes(r.outcome));
  assert.deepEqual(r.profile.world,profile().world);assert.equal(r.report,null);
  assert.ok(r.profile.completedIds.includes('caravan-1'));assert.equal(reserveCaravan(r.profile,'caravan-1',1),null);
 }
});
test('session adapter retries an unknown acknowledgement without a second mutation',async()=>{
 let p=start(),writes=0,first=true;
 const owner=openCaravanSession(record(p),async(a,b)=>{
  const r=advanceCaravan(p,a,b);if(r.profile!==p){writes++;p=r.profile;}
  if(first){first=false;throw Error('ack lost');}return r.outcome;
 });
 assert.equal(await owner.choose(owner.getSnapshot(),'balanced'),false);
 assert.equal(owner.getSnapshot().phase,'retry');assert.equal(writes,1);
 assert.equal(await owner.retry(owner.getSnapshot()),true);assert.equal(writes,1);
 assert.deepEqual(owner.getSnapshot().board.checkpoint.actions,['balanced']);
 owner.close();const reopened=openCaravanSession(record(p),()=>{throw Error('unexpected write');});
 assert.deepEqual(reopened.getSnapshot().board.checkpoint.actions,['balanced']);
});

const baseWithoutCaravan=p=>{const {caravanJourney,caravanReceipt,...base}=p;return clone(base);};
test('cold-loader preserves old profiles and never creates a journey from an absent record',()=>{
 const p=profile();
 assert.equal(restoreCaravanFields(null,p),p);
 assert.equal(restoreCaravanFields(clone(p),p),p);
 assert.throws(()=>restoreCaravanFields(p,{...p,caravanJourney:{}}));
});
test('cold-loader reconstructs every active or terminal checkpoint before settlement',()=>{
 for(const seed of [0,1,2,7,42,4294967295]){
  let p=start(seed);
  for(const action of safe){
   const base=baseWithoutCaravan(p),raw=clone(p);
   assert.deepEqual(restoreCaravanFields(raw,base),p);
   assert.deepEqual(base,baseWithoutCaravan(p));
   p=step(p,action);
  }
  const restored=restoreCaravanFields(clone(p),baseWithoutCaravan(p));
  assert.deepEqual(restored,p);
  assert.equal(inspectCaravan(record(restored).checkpoint).status,'complete');
  assert.equal(restored.world.at,'millmere');
  assert.equal(restored.world.gameDays,5);
 }
});
test('cold-loader refuses repaired eligibility and competing raw records without losing a checkpoint',()=>{
 const p=step(start(),'balanced'),base=baseWithoutCaravan(p);
 assert.deepEqual(restoreCaravanFields(clone(p),base),p);
 const variants=[
  {...p,checkpoint:{}},{...p,riverJourney:{}},{...p,caravanReceipt:{}},
  {...p,caravanJourney:null},{...p,completedIds:['caravan-1']},
  {...p,world:{...p.world,visited:['burrow','latchford']}},
  {...p,world:{...p.world,gameDays:5.1}},
  {...p,world:{...p.world,journey:{runId:'broken-road'}}},
  {...p,world:{...p.world,completed:[]}},
 ];
 for(const raw of variants)assert.throws(()=>restoreCaravanFields(clone(raw),base));
 assert.throws(()=>restoreCaravanFields(clone(p),{...base,checkpoint:{}}));
 assert.throws(()=>restoreCaravanFields(clone(p),{...base,completedIds:['caravan-1']}));
 assert.throws(()=>restoreCaravanFields(clone(p),{...base,world:{...base.world,gameDays:6}}));
 assert.deepEqual(base,baseWithoutCaravan(p));
});
test('cold-loader retains exact terminal acknowledgement but cannot grant arrival or planning days',()=>{
 for(const actions of [safe,['cancel'],['balanced','steady','force-shortcut']]){
  let p=start();for(const action of actions)p=step(p,action);
  const settled=settleCaravan(p,'caravan-1').profile,base=baseWithoutCaravan(settled);
  const restored=restoreCaravanFields(clone(settled),base);
  assert.deepEqual(restored,settled);
  assert.equal(restored.world.gameDays,actions===safe?17:5);
  assert.equal(settleCaravan(restored,'caravan-1'),null);
  const stale={...settled,world:{...settled.world,gameDays:settled.world.gameDays+1}};
  const staleBase=baseWithoutCaravan(stale);
  assert.equal(restoreCaravanFields(clone(stale),staleBase),staleBase);
  const forged={...settled,caravanReceipt:{...settled.caravanReceipt,record:{...settled.caravanReceipt.record,runId:'foreign'}}};
  assert.equal(restoreCaravanFields(clone(forged),base),base);
 }
});

test('caravan recovery cannot erase falsy malformed competing records',()=>{
 const p=step(start(),'balanced'),base=baseWithoutCaravan(p);
 for(const invalid of [false,0,'',null]){
  const wrongRiver={...p,riverJourney:invalid};
  assert.equal(caravanWorldEligible(wrongRiver),false);
  assert.equal(restoreCaravanEnvelope(wrongRiver,p.caravanJourney),null);
  assert.throws(()=>restoreCaravanFields(clone(wrongRiver),base));
  assert.equal(reserveCaravan({...base,riverJourney:invalid},'new-run',1),null);
  const wrongReceipt={...p,caravanReceipt:invalid};
  assert.equal(restoreCaravanEnvelope(wrongReceipt,p.caravanJourney),null);
  assert.equal(advanceCaravan(wrongReceipt,record(p),next(p,'steady')).outcome,'conflict');
  assert.equal(reserveCaravan({...base,caravanJourney:invalid},'new-run',1),null);
 }
 for(const invalid of [false,0,'',undefined]){
  const wrongRoad={...p,checkpoint:invalid};
  assert.equal(caravanWorldEligible(wrongRoad),false);
  assert.equal(restoreCaravanEnvelope(wrongRoad,p.caravanJourney),null);
  assert.throws(()=>restoreCaravanFields(clone(wrongRoad),base));
 }
 assert.deepEqual(restoreCaravanFields(clone(p),base),p);
});
test('terminal receipt recovery retires malformed conflicting state without awarding progress',()=>{
 const terminal=settleCaravan(step(start(),'cancel'),'caravan-1').profile;
 const base=baseWithoutCaravan(terminal);
 for(const key of ['checkpoint','riverJourney','caravanJourney']){
  for(const invalid of [false,0,'']){
   const damaged={...terminal,[key]:invalid};
   if(key==='caravanJourney')assert.throws(()=>restoreCaravanFields(damaged,base));
   else assert.equal(restoreCaravanFields(damaged,base),base);
  }
 }
 assert.deepEqual(restoreCaravanFields(clone(terminal),base),terminal);
 assert.equal(base.world.gameDays,5);
});
