import test from 'node:test';
import assert from 'node:assert/strict';
import {createCaravanPanel} from '../src/game/expedition/caravan-panel.mjs';
import {openCaravanSession} from '../src/game/expedition/caravan-session.mjs';
import {reserveCaravan,advanceCaravan,settleCaravan} from '../src/game/expedition/caravan-profile.mjs';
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
