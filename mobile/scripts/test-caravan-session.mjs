import test from 'node:test';
import assert from 'node:assert/strict';
import {newCaravanCheckpoint} from '../src/game/expedition/caravan-board.mjs';
import {openCaravanSession} from '../src/game/expedition/caravan-session.mjs';

const initial=(id='caravan-17')=>({runId:id,checkpoint:newCaravanCheckpoint(17)});
const clone=v=>JSON.parse(JSON.stringify(v));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function disk(start=initial()){
 let stored=clone(start);
 const writes=[];
 return {writes,read:()=>clone(stored),async commit(expected,next){
  writes.push({expected:clone(expected),next:clone(next)});
  if(same(stored,next))return 'committed';
  if(!same(stored,expected))return 'conflict';
  stored=clone(next);return 'committed';
 }};
}
const take=(owner,action)=>owner.choose(owner.getSnapshot(),action);
const path=['balanced','steady','inspect-rest','measure-full','steady','shelter','measure-full','steady','reconcile'];

test('only acknowledged actions advance the owned view, even across synchronous repeated input',async()=>{
 const d=disk();let release,entered=false;
 const owner=openCaravanSession(d.read(),async(a,b)=>{
  entered=true;await new Promise(r=>{release=r;});return d.commit(a,b);
 });
 const first=owner.getSnapshot(),save=owner.choose(first,'balanced');
 assert(entered);assert.equal(owner.getSnapshot().phase,'saving');
 assert.equal(owner.getSnapshot().board.step,0);assert.equal(d.read().checkpoint.actions.length,0);
 assert.equal(await owner.choose(first,'balanced'),false);
 assert.equal(await take(owner,'balanced'),false);
 assert.equal(await owner.retry(owner.getSnapshot()),false);
 release();assert.equal(await save,true);assert.equal(owner.getSnapshot().board.step,1);
 assert.equal(await owner.choose(first,'steady'),false);assert.equal(d.writes.length,1);
 assert.equal(owner.getSnapshot().board.waterTotal,8);
 assert.throws(()=>{owner.getSnapshot().board.water[0]=99;},TypeError);
 assert.throws(()=>{owner.getSnapshot().board.checkpoint.actions.push('cancel');},TypeError);
});

test('uncertain acknowledgements retry the identical record and never spend twice',async()=>{
 for(const afterWrite of [false,true]){
  const d=disk();let attempt=0;const calls=[];
  const owner=openCaravanSession(d.read(),async(a,b)=>{
   calls.push({a:clone(a),b:clone(b)});
   if(attempt++===0){if(afterWrite)await d.commit(a,b);throw Error('unknown write outcome');}
   return d.commit(a,b);
  });
  const before=owner.getSnapshot();
  assert.equal(await take(owner,'balanced'),false);
  assert.equal(owner.getSnapshot().phase,'retry');
  assert.equal(owner.getSnapshot().board.step,0);
  assert.equal(await take(owner,'cargo-heavy'),false);
  assert.equal(await owner.retry(before),false);
  const token=owner.getSnapshot();
  assert.equal(await owner.retry(token),true);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(owner.getSnapshot().board.step,1);
  assert.deepEqual(d.read().checkpoint.actions,['balanced']);
  assert.equal(await owner.retry(token),false);
 }
});

test('competing records conflict and stale callbacks cannot rewrite a different journey',async()=>{
 const d=disk(),a=openCaravanSession(d.read(),d.commit),b=openCaravanSession(d.read(),d.commit);
 assert.equal(await take(a,'balanced'),true);
 assert.equal(await take(b,'water-heavy'),false);
 assert.equal(b.getSnapshot().phase,'conflict');
 assert.equal(await b.retry(b.getSnapshot()),false);
 assert.equal(await take(b,'cargo-heavy'),false);
 assert.deepEqual(d.read().checkpoint.actions,['balanced']);
 const reopened=openCaravanSession(d.read(),d.commit);
 assert.equal(await take(reopened,'steady'),true);
 assert.deepEqual(d.read().checkpoint.actions,['balanced','steady']);
 assert.equal(await take(a,'press'),false);
 assert.equal(a.getSnapshot().phase,'conflict');
});

test('cold reentry at every stage reconstructs the same manifest and no terminal action can repeat',async()=>{
 const d=disk();
 for(const action of path){
  const owner=openCaravanSession(d.read(),d.commit);
  const before=owner.getSnapshot();
  assert.equal(before.phase,'ready');assert.equal(before.board.result,null);
  assert.equal(await owner.choose(before,action),true);
  const board=owner.getSnapshot().board;owner.close();
  const restored=openCaravanSession(d.read(),d.commit);
  assert.deepEqual(restored.getSnapshot().board,board);
  assert.equal(await owner.choose(before,action),false);
  restored.close();
 }
 const done=openCaravanSession(d.read(),d.commit);
 assert.equal(done.getSnapshot().board.status,'complete');
 assert.equal(done.getSnapshot().board.result.planningDays,12);
 assert.equal(await take(done,'reconcile'),false);
 assert.equal(await take(done,'cancel'),false);
 assert.equal(d.writes.length,path.length);
});

test('cancel, loss, malformed records and closed sessions do not create an arrival report',async()=>{
 for(const raw of [null,{},initial(''),initial('bad id'),initial('x'.repeat(161)),
 {...initial(),extra:true},{...initial(),checkpoint:{...initial().checkpoint,revision:99}}])
  assert.equal(openCaravanSession(raw,async()=>{throw Error('unexpected write');}),null);
 for(const actions of [['cancel'],['balanced','steady','force-shortcut']]){
  const d=disk(),o=openCaravanSession(d.read(),d.commit);
  for(const a of actions)assert.equal(await take(o,a),true);
  assert.equal(o.getSnapshot().board.result,null);
  assert.equal(await take(o,'reconcile'),false);
  o.close();assert.equal(await take(o,'cancel'),false);
  assert.equal(d.writes.length,actions.length);
 }
});

test('closing while a save is pending cannot report an unacknowledged arrival or erase a durable action',async()=>{
 const d=disk();let release;
 const o=openCaravanSession(d.read(),async(a,b)=>{
  await new Promise(r=>{release=r;});return d.commit(a,b);
 });
 const p=take(o,'balanced');o.close();
 assert.equal(o.getSnapshot().phase,'closed');
 assert.equal(await take(o,'cancel'),false);
 release();assert.equal(await p,false);
 assert.equal(o.getSnapshot().phase,'closed');
 const reopened=openCaravanSession(d.read(),d.commit);
 assert.equal(reopened.getSnapshot().board.step,1);assert.equal(d.writes.length,1);
});
