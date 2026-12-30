import test from 'node:test';
import assert from 'node:assert/strict';
import {createCaravanPanel,openOwnedCaravanPanel,recoverOwnedCaravanPanel,caravanSurfaceRequired,caravanHostStatus,caravanExitDisposition,exitOwnedCaravanPanel,caravanEncounterLease} from '../src/game/expedition/caravan-panel.mjs';
import {openCaravanSession} from '../src/game/expedition/caravan-session.mjs';
import {reserveCaravan,advanceCaravan,settleCaravan} from '../src/game/expedition/caravan-profile.mjs';
import {createCaravanTransactions} from '../src/game/expedition/caravan-transactions.mjs';
const safe=['balanced','steady','inspect','measure-full','steady','shelter','measure-full','steady','reconcile'];
function fixture(){
 let profile=reserveCaravan({version:1,coins:77,checkpoint:null,completedIds:[],world:{version:1,at:'millmere',visited:['millmere'],completed:['WAY-04'],gameDays:5,journey:null}},'panel-run',1);
 let writes=0,settles=0,fail=false,loseAck=false,hold=null;
 const panel=createCaravanPanel(openCaravanSession(profile.caravanJourney.record,async(a,b)=>{
  if(hold)await hold;
  if(fail)return 'retry';
  const r=advanceCaravan(profile,a,b);if(r.profile!==profile){writes++;profile=r.profile;}return r.outcome;
 }),async(id)=>{
  if(profile.completedIds.includes(id))return true;
  const r=settleCaravan(profile,id);if(!r)return false;
  profile=r.profile;settles++;if(loseAck)throw Error('ack lost');return true;
 });
 return {panel,profile:()=>profile,counts:()=>[writes,settles],fail:v=>fail=v,loseAck:()=>loseAck=true,hold:v=>hold=v};
}
test('panel blocks duplicate stale and in-flight input; leave preserves acknowledged checkpoint',async()=>{
 const f=fixture(),p=f.panel,t=p.getSnapshot();let release;f.hold(new Promise(r=>release=r));
 const a=p.choose(t,'balanced');assert.equal(p.getSnapshot().phase,'saving');assert.equal(p.getSnapshot().canLeave,false);
 assert.equal(await p.choose(t,'water-heavy'),false);assert.equal(await p.finish(p.getSnapshot()),false);assert.equal(p.leave(p.getSnapshot()),false);
 release();assert.equal(await a,true);assert.equal(await p.choose(t,'steady'),false);
 assert.equal(p.getSnapshot().board.step,1);assert.equal(p.leave(p.getSnapshot()),true);
 assert.equal(p.getSnapshot().phase,'closed');assert.equal(f.profile().world.at,'millmere');assert.deepEqual(f.counts(),[1,0]);
});
test('failed decision keeps old board and retries same transition',async()=>{
 const f=fixture(),p=f.panel;f.fail(true);assert.equal(await p.choose(p.getSnapshot(),'balanced'),false);
 const t=p.getSnapshot();assert.equal(t.phase,'retry');assert.equal(t.board.step,0);assert.equal(t.canLeave,false);assert.equal(t.canChoose,false);
 f.fail(false);assert.equal(await p.retry(t),true);assert.equal(p.getSnapshot().board.step,1);assert.deepEqual(f.counts(),[1,0]);
});
test('explicit terminal confirmation and unknown acknowledgement retry award once',async()=>{
 const f=fixture(),p=f.panel;let notices=0;p.subscribe(()=>{notices++;});p.subscribe(()=>{throw Error('view');});
 for(const a of safe)assert.equal(await p.choose(p.getSnapshot(),a),true);
 const t=p.getSnapshot();assert.equal(t.board.status,'complete');assert.equal(t.canSettle,true);assert.equal(t.canLeave,false);
 assert.equal(f.profile().world.at,'millmere');assert.equal(f.profile().world.gameDays,5);
 f.loseAck();assert.equal(await p.finish(t),false);assert.equal(p.getSnapshot().phase,'settle-retry');
 assert.equal(await p.retry(p.getSnapshot()),true);assert.equal(p.getSnapshot().phase,'settled');
 assert.equal(await p.finish(t),false);assert.equal(f.profile().world.at,'ossara');assert.equal(f.profile().world.gameDays,17);
 assert.equal(f.profile().coins,77);assert.deepEqual(f.counts(),[9,1]);assert.ok(notices>=20);
});
test('cancel is persisted and separately confirmed without arrival',async()=>{
 const f=fixture(),p=f.panel;assert.equal(await p.choose(p.getSnapshot(),'cancel'),true);
 assert.equal(p.getSnapshot().board.status,'cancelled');assert.equal(p.leave(p.getSnapshot()),false);
 assert.equal(await p.finish(p.getSnapshot()),true);assert.equal(f.profile().world.at,'millmere');assert.equal(f.profile().world.gameDays,5);
 assert.deepEqual(f.counts(),[1,1]);
});

// Exercise the actual transaction module with one simulated profile owner.
// Real device storage and React mounting remain separate acceptance gates.
function storedOwner(){
 let snapshot={ready:true,saving:false,error:null,profile:{version:1,coins:77,checkpoint:null,completedIds:[],
  world:{version:1,at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-04'],gameDays:5,journey:null}}};
 let durable=JSON.parse(JSON.stringify(snapshot.profile)),writes=0,hold=null,fail=false;
 const getSnapshot=()=>snapshot;
 const store={getSnapshot,caravan:createCaravanTransactions(getSnapshot,async(expected,next)=>{
  if(expected!==snapshot.profile||snapshot.saving)return false;
  writes++;snapshot={...snapshot,profile:next,saving:true};
  if(hold)await hold;
  durable=JSON.parse(JSON.stringify(next));
  snapshot={...snapshot,saving:false,error:fail?'unacknowledged':null};
  return !fail;
 })};
 return {store,writes:()=>writes,durable:()=>durable,hold:x=>hold=x,fail:x=>fail=x,
  set:x=>{snapshot={...snapshot,...x};}};
}
test('stored owner opens only acknowledged active records and grants one journal lease',async()=>{
 const f=storedOwner(),s=f.store;
 assert.equal(openOwnedCaravanPanel(s),null);
 assert.equal(await s.caravan.reserve('leased-run',1),true);
 for(const blocked of [{ready:false},{saving:true},{error:'uncertain'}]){
  const before=s.getSnapshot();f.set(blocked);assert.equal(openOwnedCaravanPanel(s),null);f.set(before);
 }
 const p=openOwnedCaravanPanel(s);assert.ok(p);assert.equal(f.writes(),1);
 assert.equal(openOwnedCaravanPanel(s),null);
 const first=p.getSnapshot();assert.equal(await p.choose(first,'balanced'),true);
 const next=p.getSnapshot();assert.equal(p.leave(next),true);
 const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(q.getSnapshot().board.step,1);
 assert.equal(await p.choose(next,'steady'),false);
 p.dispose();assert.equal(openOwnedCaravanPanel(s),null,'old owner cannot release replacement');
 q.dispose();const r=openOwnedCaravanPanel(s);assert.ok(r);r.dispose();
 assert.equal(f.writes(),2);assert.equal(f.durable().world.at,'millmere');
});
test('unmount during pending choice preserves the actual committed action',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('unmounted',1),true);
 const p=openOwnedCaravanPanel(s);let release,notices=0;f.hold(new Promise(r=>release=r));
 p.subscribe(()=>notices++);
 const work=p.choose(p.getSnapshot(),'balanced');assert.equal(p.getSnapshot().phase,'saving');
 p.dispose();const atDispose=notices;
 assert.equal(openOwnedCaravanPanel(s),null);assert.equal(p.getSnapshot().phase,'closed');
 release();assert.equal(await work,false);assert.equal(notices,atDispose);
 const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(q.getSnapshot().board.step,1);
 assert.deepEqual(f.durable().caravanJourney.record.checkpoint.actions,['balanced']);
 q.dispose();assert.equal(f.writes(),2);
});
test('unknown write acknowledgement cannot mount a competing owner',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('retry-owner',1),true);
 const p=openOwnedCaravanPanel(s);f.fail(true);
 assert.equal(await p.choose(p.getSnapshot(),'balanced'),false);
 assert.equal(p.getSnapshot().board.step,0);assert.equal(openOwnedCaravanPanel(s),null);
 f.fail(false);assert.equal(await p.retry(p.getSnapshot()),true);
 assert.equal(p.getSnapshot().board.step,1);assert.equal(f.writes(),3);
 p.dispose();const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(q.getSnapshot().board.step,1);q.dispose();
});
test('unmount during terminal acknowledgement keeps exact arrival but never revives the closed view',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('arrival-owner',1),true);
 const p=openOwnedCaravanPanel(s);
 for(const action of safe)assert.equal(await p.choose(p.getSnapshot(),action),true);
 assert.equal(f.durable().world.at,'millmere');assert.equal(p.getSnapshot().canSettle,true);
 let release;f.hold(new Promise(r=>release=r));
 const done=p.finish(p.getSnapshot());assert.equal(p.getSnapshot().phase,'settling');
 p.dispose();release();assert.equal(await done,false);assert.equal(p.getSnapshot().phase,'closed');
 assert.equal(openOwnedCaravanPanel(s),null);assert.equal(f.durable().world.at,'ossara');
 assert.equal(f.durable().world.gameDays,17);assert.equal(f.durable().completedIds.filter(x=>x==='arrival-owner').length,1);
 assert.equal(f.writes(),11);
});
test('synchronous disposal before terminal write starts does not grant arrival',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('dispose-before',1),true);
 const p=openOwnedCaravanPanel(s);
 assert.equal(await p.choose(p.getSnapshot(),'cancel'),true);
 p.subscribe(()=>{if(p.getSnapshot().phase==='settling')p.dispose();});
 assert.equal(await p.finish(p.getSnapshot()),false);assert.equal(p.getSnapshot().phase,'closed');
 assert.equal(f.writes(),2);assert.ok(f.durable().caravanJourney);
 const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(await q.finish(q.getSnapshot()),true);
 assert.equal(f.durable().world.at,'millmere');assert.equal(f.durable().world.gameDays,5);
 assert.equal(f.writes(),3);q.dispose();
});

test('host recovery rejects live journal and stale token; disposed decision recovers once',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('orphan-view',1),true);
 const p=openOwnedCaravanPanel(s);f.fail(true);
 assert.equal(await p.choose(p.getSnapshot(),'balanced'),false);
 const t=s.getSnapshot();assert.equal(await recoverOwnedCaravanPanel(s,t),false);
 p.dispose();assert.equal(await recoverOwnedCaravanPanel(s,{...t}),false);
 assert.equal(openOwnedCaravanPanel(s),null);
 f.fail(false);assert.equal(await recoverOwnedCaravanPanel(s,t),true);
 assert.equal(await recoverOwnedCaravanPanel(s,t),false);
 const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(q.getSnapshot().board.step,1);
 assert.deepEqual(f.durable().caravanJourney.record.checkpoint.actions,['balanced']);
 assert.equal(f.writes(),3);q.dispose();
});
test('disposed terminal recovery preserves exact arrival and does not reopen journal',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('orphan-arrival',1),true);
 const p=openOwnedCaravanPanel(s);for(const action of safe)assert.equal(await p.choose(p.getSnapshot(),action),true);
 f.fail(true);assert.equal(await p.finish(p.getSnapshot()),false);p.dispose();
 const pending=s.getSnapshot(),exact=JSON.parse(JSON.stringify(pending.profile));
 f.fail(false);assert.equal(await recoverOwnedCaravanPanel(s,pending),true);
 assert.deepEqual(f.durable(),exact);assert.equal(f.durable().world.at,'ossara');assert.equal(f.durable().world.gameDays,17);
 assert.equal(f.durable().completedIds.filter(x=>x==='orphan-arrival').length,1);
 assert.equal(openOwnedCaravanPanel(s),null);assert.equal(f.writes(),12);
});
test('uncertain reservation can recover after host disposal without replay; overlapping recovery refused',async()=>{
 const f=storedOwner(),s=f.store;f.fail(true);assert.equal(await s.caravan.reserve('orphan-reserve',1),false);
 const token=s.getSnapshot();f.fail(false);let release;f.hold(new Promise(r=>release=r));
 const work=recoverOwnedCaravanPanel(s,token);
 assert.equal(await recoverOwnedCaravanPanel(s,s.getSnapshot()),false);assert.equal(openOwnedCaravanPanel(s),null);
 release();assert.equal(await work,true);
 const p=openOwnedCaravanPanel(s);assert.ok(p);assert.equal(p.getSnapshot().board.step,0);
 assert.equal(f.writes(),2);assert.equal(f.durable().world.gameDays,5);p.dispose();
});
test('recovery fails closed without a valid token and blocks competing mount through acknowledgement',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await recoverOwnedCaravanPanel(s,s.getSnapshot()),false);
 assert.equal(await s.caravan.reserve('pending-host',1),true);
 const active=s.getSnapshot();f.set({profile:{...active.profile,caravanReceipt:{}}});
 assert.equal(openOwnedCaravanPanel(s),null);
 f.set(active);f.set({error:'uncertain'});
 const uncertain=s.getSnapshot();let release;let calls=0;
 const proxy={getSnapshot:s.getSnapshot,caravan:{...s.caravan,recover:async token=>{
  calls++;assert.equal(token,uncertain);f.set({error:null});await new Promise(r=>release=r);return true;
 }}};
 const work=recoverOwnedCaravanPanel(proxy,uncertain);
 assert.equal(openOwnedCaravanPanel(proxy),null);assert.equal(await recoverOwnedCaravanPanel(proxy,proxy.getSnapshot()),false);
 release();assert.equal(await work,true);assert.equal(calls,1);
 const p=openOwnedCaravanPanel(proxy);assert.ok(p);p.dispose();
});

test('shared host requires only an active or truly uncertain caravan and fails closed at exit',async()=>{
 const f=storedOwner(),s=f.store;
 assert.equal(caravanSurfaceRequired(s.getSnapshot()),false);
 assert.equal(await s.caravan.reserve('host-record',1),true);
 const a=s.getSnapshot();
 assert.equal(caravanSurfaceRequired(a),true);
 assert.deepEqual(caravanHostStatus(a),{kind:'journal',runId:'host-record'});
 assert.equal(caravanExitDisposition(a,'host-record'),'checkpoint');
 assert.equal(caravanExitDisposition(a,'wrong'),null);
 const pending={...a,caravanWritePending:true};
 assert.equal(caravanHostStatus(pending).kind,'saving');assert.equal(caravanExitDisposition(pending,'host-record'),null);
 f.set(pending);assert.equal(openOwnedCaravanPanel(s),null);f.set(a);f.set({caravanWritePending:undefined});
 const uncertain={...a,caravanWritePending:true,error:'unknown'};
 assert.equal(caravanHostStatus(uncertain).kind,'recover');assert.equal(caravanExitDisposition(uncertain,'host-record'),null);
 assert.equal(caravanHostStatus({...a,error:'unrelated'}).kind,'blocked');
 const p=openOwnedCaravanPanel(s);assert.ok(p);assert.equal(await p.choose(p.getSnapshot(),'cancel'),true);
 assert.equal(caravanExitDisposition(s.getSnapshot(),'host-record'),null);
 assert.equal(await p.finish(p.getSnapshot()),true);p.dispose();
 const terminal=s.getSnapshot();
 assert.equal(caravanSurfaceRequired(terminal),false);
 assert.deepEqual(caravanHostStatus(terminal),{kind:'settled',runId:'host-record'});
 assert.equal(caravanExitDisposition(terminal,'host-record'),'terminal');
 assert.equal(caravanSurfaceRequired({...terminal,error:'ordinary'}),false);
 assert.equal(caravanHostStatus({...terminal,error:'ordinary'}).kind,'blocked');
 assert.equal(caravanSurfaceRequired({...terminal,error:'uncertain',caravanWritePending:true}),true);
 assert.equal(caravanHostStatus({...terminal,error:'uncertain',caravanWritePending:true}).kind,'recover');
 assert.equal(caravanExitDisposition({...terminal,caravanWritePending:true},'host-record'),null);
 assert.equal(caravanHostStatus({...terminal,profile:{...terminal.profile,caravanJourney:a.profile.caravanJourney}}).kind,'blocked');
 assert.equal(f.durable().world.gameDays,5);
});

test('journal keeps the live checkpoint when navigation rejects or throws; exact retry exits once',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('exit-checkpoint',1),true);
 const p=openOwnedCaravanPanel(s);assert.ok(p);const old=p.getSnapshot();
 assert.equal(await p.choose(old,'balanced'),true);const t=p.getSnapshot();let calls=0;
 assert.equal(exitOwnedCaravanPanel(s,p,old,()=>{calls++;return true;}),false);
 assert.equal(exitOwnedCaravanPanel(s,p,t,()=>{calls++;return false;}),false);
 assert.equal(exitOwnedCaravanPanel(s,p,t,()=>{calls++;throw Error('host rejected');}),false);
 assert.equal(p.getSnapshot(),t);assert.equal(openOwnedCaravanPanel(s),null);assert.equal(f.writes(),2);
 const exit=(saved,id)=>{calls++;assert.equal(saved,s.getSnapshot());assert.equal(id,'exit-checkpoint');
  assert.equal(exitOwnedCaravanPanel(s,p,t,exit),false);return true;};
 assert.equal(exitOwnedCaravanPanel(s,p,t,exit),true);assert.equal(p.getSnapshot().phase,'closed');
 assert.equal(exitOwnedCaravanPanel(s,p,t,exit),false);assert.equal(calls,3);
 const q=openOwnedCaravanPanel(s);assert.ok(q);assert.equal(q.getSnapshot().board.step,1);
 assert.equal(exitOwnedCaravanPanel(s,p,t,exit),false);q.dispose();assert.equal(f.writes(),2);
});
test('terminal journal navigation is withheld until exact acknowledgement and retained on rejected exit',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('exit-arrival',1),true);
 const p=openOwnedCaravanPanel(s);
 for(const a of safe)assert.equal(await p.choose(p.getSnapshot(),a),true);
 let calls=0;const exit=()=>{calls++;return true;};
 assert.equal(exitOwnedCaravanPanel(s,p,p.getSnapshot(),exit),false);
 f.fail(true);assert.equal(await p.finish(p.getSnapshot()),false);
 assert.equal(exitOwnedCaravanPanel(s,p,p.getSnapshot(),exit),false);
 f.fail(false);assert.equal(await p.retry(p.getSnapshot()),true);
 const t=p.getSnapshot();assert.equal(t.phase,'settled');
 assert.equal(exitOwnedCaravanPanel(s,p,t,()=>{calls++;return false;}),false);
 assert.equal(p.getSnapshot(),t);assert.equal(exitOwnedCaravanPanel(s,p,t,exit),true);
 assert.equal(exitOwnedCaravanPanel(s,p,t,exit),false);assert.equal(calls,2);
 assert.equal(f.durable().world.gameDays,17);
 assert.equal(f.durable().completedIds.filter(x=>x==='exit-arrival').length,1);
 assert.equal(openOwnedCaravanPanel(s),null);assert.equal(f.writes(),12);
});
test('synchronous host unmount during acknowledged navigation cannot release a new journal',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('exit-reentry',1),true);
 const p=openOwnedCaravanPanel(s),t=p.getSnapshot();let q;
 assert.equal(exitOwnedCaravanPanel(s,p,t,()=>{p.dispose();q=openOwnedCaravanPanel(s);return true;}),true);
 assert.ok(q);assert.equal(openOwnedCaravanPanel(s),null);
 assert.equal(q.getSnapshot().phase,'ready');q.dispose();assert.equal(f.writes(),1);
});

test('local encounter lease matches acknowledged stage and never writes progress',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('stage-owner',37),true);
 const p=openOwnedCaravanPanel(s),t=p.getSnapshot(),before=f.writes();
 const a=caravanEncounterLease(s,p,t);assert.ok(a);assert.equal(a.runId,'stage-owner');assert.equal(a.seed,37);assert.equal(a.stage,0);assert.equal(a.isCurrent(),true);
 assert.equal(caravanEncounterLease(s,p,{...t}),null);assert.equal(f.writes(),before);
 assert.equal(await p.choose(t,'balanced'),true);assert.equal(a.isCurrent(),false);assert.equal(caravanEncounterLease(s,p,t),null);
 const b=caravanEncounterLease(s,p,p.getSnapshot());assert.ok(b);assert.equal(b.stage,1);assert.equal(b.isCurrent(),true);
 f.set({saving:true});assert.equal(b.isCurrent(),false);assert.equal(caravanEncounterLease(s,p,p.getSnapshot()),null);
 f.set({saving:false,error:'uncertain'});assert.equal(caravanEncounterLease(s,p,p.getSnapshot()),null);
 f.set({error:null});const c=caravanEncounterLease(s,p,p.getSnapshot());assert.ok(c);assert.equal(c.isCurrent(),true);
 p.dispose();assert.equal(c.isCurrent(),false);const q=openOwnedCaravanPanel(s);assert.ok(q);
 assert.equal(caravanEncounterLease(s,p,p.getSnapshot()),null);const d=caravanEncounterLease(s,q,q.getSnapshot());assert.ok(d);assert.equal(d.stage,1);
 assert.equal(await q.choose(q.getSnapshot(),'cancel'),true);assert.equal(d.isCurrent(),false);assert.equal(caravanEncounterLease(s,q,q.getSnapshot()),null);
 assert.equal(f.writes(),before+2);assert.equal(f.durable().world.at,'millmere');assert.equal(f.durable().world.gameDays,5);q.dispose();
});
test('local encounter rejects a different acknowledged record even with matching stage and run id',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('stage-exact',9),true);
 const p=openOwnedCaravanPanel(s),t=p.getSnapshot();const snap=s.getSnapshot();
 const altered={...snap.profile,caravanJourney:{...snap.profile.caravanJourney,record:{...snap.profile.caravanJourney.record,checkpoint:{...snap.profile.caravanJourney.record.checkpoint,seed:10}}}};
 f.set({profile:altered});assert.equal(caravanEncounterLease(s,p,t),null);f.set({profile:snap.profile});
 const a=caravanEncounterLease(s,p,t);assert.ok(a);assert.equal(a.seed,9);
 assert.equal(exitOwnedCaravanPanel(s,p,t,()=>{assert.equal(a.isCurrent(),false);assert.equal(caravanEncounterLease(s,p,t),null);return false;}),false);
 assert.equal(a.isCurrent(),true);assert.equal(f.writes(),1);p.dispose();
});

test('encounter supply display is immutable, exact and never changes the acknowledged journal',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('stage-supplies',1),true);
 const p=openOwnedCaravanPanel(s);let old=null;
 for(const [i,action] of safe.entries()){
  const t=p.getSnapshot(),writes=f.writes(),lease=caravanEncounterLease(s,p,t);assert.ok(lease);
  assert.equal(lease.stage,i);assert.equal(lease.isCurrent(),true);assert(Object.isFrozen(lease.supplies));assert(Object.isFrozen(lease.supplies.water));
  assert.deepEqual(lease.supplies,{water:t.board.water,feed:t.board.feed,cargo:t.board.cargo,load:t.board.load,capacity:t.board.capacity});
  assert.notEqual(lease.supplies.water,t.board.water);assert.equal(lease.supplies.water.length,3);
  assert.equal(lease.supplies.water.reduce((a,b)=>a+b,0)+lease.supplies.feed+lease.supplies.cargo,lease.supplies.load);
  assert.equal(f.writes(),writes);
  if(old)assert.equal(old.isCurrent(),false);
  old=lease;assert.equal(await p.choose(t,action),true);assert.equal(lease.isCurrent(),false);
 }
 assert.equal(caravanEncounterLease(s,p,p.getSnapshot()),null);assert.equal(f.writes(),10);
 assert.equal(f.durable().world.at,'millmere');assert.equal(f.durable().world.gameDays,5);p.dispose();
});

test('physical harness, well, shelter and arrival ledger actions use the exact acknowledged journal once',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('physical-choices',1),true);
 const p=openOwnedCaravanPanel(s);let previous=null;
 for(const [i,id] of safe.entries()){
  const token=p.getSnapshot(),lease=caravanEncounterLease(s,p,token),before=f.writes();
  assert.ok(lease);if(previous)assert.equal(await previous.chooseLocalAction('well','measure-full'),false);
  const prop=i===2?'harness':i===3||i===6?'well':i===5?'shelter':i===8?'ledger':null;
  if(!prop){assert.equal(lease.localAction,null);assert.equal(await lease.chooseLocalAction('well','measure-full'),false);assert.equal(f.writes(),before);assert.equal(await p.choose(token,id),true);}
  else{
   assert(Object.isFrozen(lease.localAction));assert.equal(lease.localAction.prop,prop);assert.equal(lease.localAction.id,id);
   assert.equal(lease.localAction.label,token.board.stage.choices.find(c=>c.id===id).label);
   assert.equal(await lease.chooseLocalAction('vessel-1',id),false);assert.equal(await lease.chooseLocalAction(prop,'cancel'),false);
   assert.equal(f.writes(),before);let release;f.hold(new Promise(r=>release=r));
   const pending=lease.chooseLocalAction(prop,id);assert.equal(lease.isCurrent(),false);
   assert.equal(await lease.chooseLocalAction(prop,id),false);release();assert.equal(await pending,true);f.hold(null);
  }
  assert.equal(f.writes(),before+1);assert.equal(f.durable().world.at,'millmere');assert.equal(f.durable().world.gameDays,5);previous=lease;
 }
 assert.equal(p.getSnapshot().board.status,'complete');assert.equal(f.writes(),10);p.dispose();
});
test('physical choice uncertain save returns to normal journal retry without replay',async()=>{
 const f=storedOwner(),s=f.store;assert.equal(await s.caravan.reserve('physical-retry',1),true);
 const p=openOwnedCaravanPanel(s);for(const id of safe.slice(0,3))assert.equal(await p.choose(p.getSnapshot(),id),true);
 const lease=caravanEncounterLease(s,p,p.getSnapshot());f.fail(true);
 assert.equal(await lease.chooseLocalAction('well','measure-full'),false);
 assert.equal(lease.isCurrent(),false);assert.equal(p.getSnapshot().phase,'retry');
 assert.equal(await lease.chooseLocalAction('well','measure-full'),false);f.fail(false);
 assert.equal(await p.retry(p.getSnapshot()),true);assert.equal(p.getSnapshot().board.step,4);
 assert.equal(p.getSnapshot().board.stops.length,1);assert.equal(f.durable().world.gameDays,5);p.dispose();
});
