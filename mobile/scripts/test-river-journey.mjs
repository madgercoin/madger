import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-river-world-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
for(const f of ['native-save-protocol','river','river-session','river-journey','river-boundary','profile','core','companions','canal-road-course','transit-boards','math'])writeFileSync(join(dir,f+'.js'),ts.transpileModule(readFileSync(new URL('../src/game/expedition/'+f+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const R=require(join(dir,'river.js')),J=require(join(dir,'river-journey.js')),P=require(join(dir,'profile.js')),G=require(join(dir,'core.js'));
const {RiverSession}=require(join(dir,'river-session.js'));const B=require(join(dir,'river-boundary.js'));
const fresh=()=>({...P.emptyExpeditionProfile(),coins:67,world:{...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,settlements:{latchford:P.normalizeLatchford({stage:4}),reedbank:P.normalizeReedbank(null)}}});
const round=x=>JSON.parse(JSON.stringify(x));
test('outward eligibility requires actual prior arrival and idle road state, not optional Kitchen completion',()=>{
 const p=fresh(),j=J.beginRiverJourney(p,'voyage1',29);assert(j);assert.equal(j.state.mode,'paused');assert.equal(p.world.settlements.reedbank.stage,0);
 for(const blocked of [P.emptyExpeditionProfile(),{...p,world:{...p.world,at:'millmere'}},{...p,world:{...p.world,completed:[]}},{...p,checkpoint:G.freshExpedition(1,'road')},{...p,completedIds:['voyage1']},{...p,world:{...p.world,journey:{runId:'road',routeId:'WAY-02',from:'reedbank',to:'latchford'}}}])assert.equal(J.beginRiverJourney(blocked,'voyage1',29),null);
 assert.equal(P.routeById('WAY-03').playable,false);assert.equal(P.beginJourney(p.world,'WAY-03','road'),null);
 assert.equal(J.beginRiverJourney(p,'',29),null);assert.equal(J.beginRiverJourney(p,'voyage1',-1),null);
});
test('atlas candidate exposes only earned outward river departure, never the generic road board or reverse timing',()=>{
 const p=fresh(),world=p.world;
 const ids=w=>P.availableMapJourneys(w,true).map(r=>r.id);
 assert.deepEqual(P.availableMapJourneys(world,false),P.availableJourneys(world.at));
 assert(ids(world).includes('WAY-03'));assert.equal(P.riverMapDeparture(world).mode,'River');
 assert(!P.availableJourneys('reedbank').some(r=>r.id==='WAY-03'));
 assert.equal(P.beginJourney(world,'WAY-03','road'),null);
 for(const blocked of [P.freshWorld(),{...world,at:'millmere',visited:[...world.visited,'millmere']},
  {...world,visited:['burrow','latchford']},{...world,completed:['WAY-01']},
  {...world,journey:{runId:'road',routeId:'WAY-02',from:'reedbank',to:'latchford'}}]){
  assert.equal(P.riverMapDeparture(blocked),undefined);assert(!ids(blocked).includes('WAY-03'));
 }
 assert(P.beginJourney({...world,at:'millmere'},'WAY-04','return-road'));
});
test('checkpoint binds route, direction, identity and immutable physical state',()=>{
 const p=fresh(),j=J.beginRiverJourney(p,'voyage1',29),s=new RiverSession(29,j.state);s.resume();s.advance(0,{steer:0,throttle:1});s.advance(300,{steer:0,throttle:1});
 const next=J.checkpointRiverJourney(p,j,'voyage1',s.snapshot());assert(next);assert.equal(next.state.tick,36);assert.equal(next.state.mode,'paused');
 assert.deepEqual(J.restoreRiverJourney(p,round(next)),next);
 assert.equal(J.checkpointRiverJourney(p,next,'other',s.snapshot()),null);
 assert.equal(J.checkpointRiverJourney(p,next,'voyage1',j.state),null);
 assert.equal(J.checkpointRiverJourney(p,next,'voyage1',{...next.state,x:next.state.x+.1}),null);
 assert.equal(J.checkpointRiverJourney(p,next,'voyage1',{...next.state,seed:30,tick:37}),null);
 for(const corrupt of [{...next,from:'millmere'},{...next,to:'reedbank'},{...next,routeId:'WAY-02'},{...next,courseId:'road'},{...next,version:2},{...next,state:{...next.state,used:[999],cargo:1}},{...next,state:{...next.state,mode:'docked'}}])assert.equal(J.restoreRiverJourney(p,corrupt),null);
 const clone=J.restoreRiverJourney(p,next);clone.state.used.push(999);assert.equal(next.state.used.length,0);
 assert.equal(J.settleRiverJourney(p,next,'voyage1'),null);
 assert.equal(J.settleRiverJourney(p,{receipt:true,runId:'voyage1'},'voyage1'),null);
});
test('a full session earns docking and exactly one outward transaction across cold checkpoints',()=>{
 const p=fresh(),original=round(p);let j=J.beginRiverJourney(p,'voyage1',29),session=new RiverSession(29,j.state);session.resume();let now=0;session.advance(now,{steer:0,throttle:0});
 for(let i=1;i<=22000&&session.mode==='running';i++){
  const s=session.snapshot(),c=R.riverChannel(s.distance),target=s.distance>670?R.WAY03_RIVER.berthX:c.centre;
  const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
  const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
  const stable=s.distance>=R.WAY03_RIVER.berthStart&&Math.abs(s.x-R.WAY03_RIVER.berthX)<.35&&Math.abs(s.vx)<.2;
  now+=1000/120;session.advance(now,{steer:stable?0:steer,throttle});
  if(i%1000===0){j=J.checkpointRiverJourney(p,j,'voyage1',session.snapshot());assert(j);session=new RiverSession(29,J.restoreRiverJourney(p,round(j)).state);assert(session.resume());session.advance(now,{steer:0,throttle:0});}
 }
 assert.equal(session.mode,'docked');j=J.checkpointRiverJourney(p,j,'voyage1',session.snapshot());assert(j);assert.equal(j.state.mode,'docked');
 assert.equal(J.settleRiverJourney(p,j,'wrong'),null);
 const settled=J.settleRiverJourney(p,round(j),'voyage1');assert(settled);assert.equal(settled.outcome,'docked');assert.equal(settled.profile.world.at,'millmere');assert.equal(settled.profile.world.gameDays,7);
 assert.deepEqual(settled.profile.world.completed,['WAY-01','WAY-02','WAY-03']);assert.deepEqual(settled.profile.world.visited,['burrow','latchford','reedbank','millmere']);
 assert.deepEqual(settled.profile.world.settlements,p.world.settlements);assert.deepEqual({...settled.profile,world:undefined,completedIds:[]},{...p,world:undefined,completedIds:[]});
 assert.equal(settled.report.direction,'reedbank-to-millmere');assert.deepEqual(settled.report.passengers,['MADGER']);assert.equal(settled.report.berth.dwellTicks,240);
 assert.deepEqual(p,original);assert.equal(J.settleRiverJourney(settled.profile,j,'voyage1'),null);
 assert.equal(J.beginRiverJourney(settled.profile,'reverse',29),null);
 assert.deepEqual(P.normalizeProfile(round(settled.profile)),settled.profile);
});
test('lost voyage does not award location, route days or cargo; stale terminal callbacks cannot replay',()=>{
 const p=fresh(),j=J.beginRiverJourney(p,'lost1',2),session=new RiverSession(2,j.state);session.resume();let now=0;session.advance(now,{steer:1,throttle:1});
 for(let i=0;i<2000&&session.mode==='running';i++){now+=1000/60;session.advance(now,{steer:1,throttle:1});}
 assert.equal(session.mode,'lost');const lost=J.checkpointRiverJourney(p,j,'lost1',session.snapshot());assert(lost);
 const outcome=J.settleRiverJourney(p,round(lost),'lost1');assert.equal(outcome.outcome,'lost');assert.equal(outcome.report,null);assert.deepEqual(outcome.profile.world,p.world);assert.equal(outcome.profile.coins,p.coins);
 assert.equal(J.settleRiverJourney(outcome.profile,lost,'lost1'),null);assert.equal(J.beginRiverJourney(outcome.profile,'lost1',2),null);assert(J.beginRiverJourney(outcome.profile,'new',2));
 assert.equal(J.checkpointRiverJourney(p,lost,'lost1',{...lost.state,tick:lost.state.tick+1}),null);
});

test('serialized store owns river intent and blocks road/settlement mutations while it is pending',async()=>{
 let text=JSON.stringify(fresh()),writes=0;
 const storage={getItem:async()=>text,setItem:async(key,value)=>{assert.equal(key,P.EXPEDITION_KEY);text=value;writes++;}};
 let store=P.createExpeditionStore(storage);await store.init();
 assert(store.departRiver('river-store',29));await store.flush();
 const initial=round(store.getSnapshot().profile);assert.equal(initial.riverJourney.state.mode,'paused');
 assert.equal(P.routeById('WAY-03').playable,false);
 assert.equal(store.departRiver('other',29),false);
 const road=G.freshExpedition(7,'road');
 await store.checkpoint(road);assert.equal(store.depart(road,'WAY-02'),false);
 await store.saveReedbankPosition([-120,-7,2.4]);
 store.interactReedbank('serving',[-129.95,-6.9,2.4]);
 assert.deepEqual(store.getSnapshot().profile,initial);
 assert.equal(P.reedbankInteraction(initial,'serving',[-129.95,-6.9,2.4]).profile,initial);
 await store.finishRiver('river-store');assert.equal(writes,1);
 const s=new RiverSession(29,initial.riverJourney.state);s.resume();s.advance(0,{steer:0,throttle:1});s.advance(300,{steer:0,throttle:1});
 await store.saveRiverCheckpoint('wrong',s.snapshot());assert.equal(writes,1);
 await store.saveRiverCheckpoint('river-store',s.snapshot());assert.equal(writes,2);
 const saved=round(store.getSnapshot().profile);store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.deepEqual(store.getSnapshot().profile,saved);assert.equal(saved.riverJourney.state.tick,36);
 assert.equal(P.normalizeProfile({...saved,checkpoint:{bad:true}}).riverJourney,undefined);
 assert.equal(P.normalizeProfile({...saved,world:{...saved.world,journey:{bad:true}}}).riverJourney,undefined);
 assert.equal(P.normalizeProfile({...saved,riverJourney:{...saved.riverJourney,to:'reedbank'}}).riverJourney,undefined);
});
test('terminal checkpoint survives cold load and settles exactly once even after a failed durable write',async()=>{
 let text=JSON.stringify(fresh()),fail=false;
 const storage={getItem:async()=>text,setItem:async(key,value)=>{if(fail)throw Error('disk');text=value;}};
 let store=P.createExpeditionStore(storage);await store.init();assert(store.departRiver('river-dock',29));await store.flush();
 let session=new RiverSession(29,store.getSnapshot().profile.riverJourney.state);session.resume();let now=0;session.advance(now,{steer:0,throttle:0});
 for(let i=1;i<=22000&&session.mode==='running';i++){
  const s=session.snapshot(),c=R.riverChannel(s.distance),target=s.distance>670?R.WAY03_RIVER.berthX:c.centre;
  const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
  const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
  const stable=s.distance>=R.WAY03_RIVER.berthStart&&Math.abs(s.x-R.WAY03_RIVER.berthX)<.35&&Math.abs(s.vx)<.2;
  now+=1000/120;session.advance(now,{steer:stable?0:steer,throttle});
  if(i%1000===0)await store.saveRiverCheckpoint('river-dock',session.snapshot());
 }
 assert.equal(session.mode,'docked');await store.saveRiverCheckpoint('river-dock',session.snapshot());
 const terminal=JSON.parse(text);assert.equal(terminal.world.at,'reedbank');assert.equal(terminal.riverJourney.state.mode,'docked');
 store.dispose();store=P.createExpeditionStore(storage);await store.init();
 await store.finishRiver('wrong');assert.deepEqual(store.getSnapshot().profile,terminal);
 fail=true;await store.finishRiver('river-dock');assert(store.getSnapshot().error);assert.equal(JSON.parse(text).world.at,'reedbank');
 const settled=round(store.getSnapshot().profile);assert.equal(settled.world.at,'millmere');assert.equal(settled.world.gameDays,7);
 assert.equal(settled.riverJourney,undefined);assert.equal(settled.riverArrival.runId,'river-dock');
 assert.deepEqual(settled.riverArrival.report.passengers,['MADGER']);assert.equal(settled.riverArrival.report.berth.dwellTicks,240);
 await store.finishRiver('river-dock');await store.saveRiverCheckpoint('river-dock',session.snapshot());
 assert.deepEqual(store.getSnapshot().profile,settled);
 fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);assert.deepEqual(JSON.parse(text),settled);
 store.dispose();store=P.createExpeditionStore(storage);await store.init();assert.deepEqual(store.getSnapshot().profile,settled);
 assert.equal(P.normalizeProfile({...settled,riverArrival:{...settled.riverArrival,report:{...settled.riverArrival.report,passengers:['MADGER','OTHER']}}}).riverArrival,undefined);
 assert.equal(P.normalizeProfile({...settled,world:{...settled.world,completed:[]}}).riverArrival,undefined);
});
test('loss clears the pending record without moving or paying the traveler',async()=>{
 let text=JSON.stringify(fresh());const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{text=v;}});
 await store.init();assert(store.departRiver('river-lost',2));await store.flush();
 const session=new RiverSession(2,store.getSnapshot().profile.riverJourney.state);session.resume();let now=0;session.advance(now,{steer:1,throttle:1});
 for(let i=0;i<2000&&session.mode==='running';i++){now+=1000/60;session.advance(now,{steer:1,throttle:1});}
 assert.equal(session.mode,'lost');await store.saveRiverCheckpoint('river-lost',session.snapshot());await store.finishRiver('river-lost');
 const p=JSON.parse(text);assert.deepEqual(p,{...fresh(),completedIds:['river-lost']});assert(store.departRiver('river-retry',2));await store.flush();
});

test('screen boundary waits for the exact checkpoint write before allowing exit',async()=>{
 let text=JSON.stringify(fresh()),release=null,block=false;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{if(block)await new Promise(resolve=>{release=resolve;});text=v;}});
 await store.init();assert(store.departRiver('screen-exit',29));await store.flush();
 const session=new RiverSession(29,store.getSnapshot().profile.riverJourney.state),boundary=B.createRiverBoundary(store,'screen-exit');
 session.resume();session.advance(0,{steer:0,throttle:1});session.advance(300,{steer:0,throttle:1});
 assert.equal(await boundary(session.snapshot(),false),false,'running must pause first');
 session.pause();const state=session.snapshot();assert.equal(await boundary(state,true),false,'paused is not terminal');
 block=true;let done=false;
 const exit=boundary(state,false).then(result=>{done=true;return result;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(done,false);assert.equal(typeof release,'function');
 assert.equal(JSON.parse(text).riverJourney.state.tick,0);
 release();assert.equal(await exit,true);assert.deepEqual(JSON.parse(text).riverJourney.state,state);
 block=false;assert.equal(await boundary({...state,x:state.x+.1},false),false,'same tick mutation is not durable');
 assert.equal(await B.createRiverBoundary(store,'wrong')(state,false),false);
});
test('screen boundary retries only its own verified terminal write, not a generic completed id',async()=>{
 let text=JSON.stringify(fresh()),failTerminal=false;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{if(failTerminal&&!JSON.parse(v).riverJourney)throw Error('disk');text=v;}});
 await store.init();assert(store.departRiver('screen-lost',2));await store.flush();
 const session=new RiverSession(2,store.getSnapshot().profile.riverJourney.state),boundary=B.createRiverBoundary(store,'screen-lost');
 session.resume();let now=0;session.advance(now,{steer:1,throttle:1});
 for(let i=0;i<2000&&session.mode==='running';i++){now+=1000/60;session.advance(now,{steer:1,throttle:1});}
 assert.equal(session.mode,'lost');const state=session.snapshot();
 failTerminal=true;assert.equal(await boundary(state,true),false);assert(store.getSnapshot().error);
 assert.deepEqual(JSON.parse(text).riverJourney.state,state);assert.equal(store.getSnapshot().profile.riverJourney,undefined);
 assert.equal(await boundary(state,true),false,'retry cannot bypass the write failure');
 failTerminal=false;await store.retry();await store.flush();
 assert.equal(await B.createRiverBoundary(store,'screen-lost')(state,true),false,'a new boundary has no verified attempt');
 assert.equal(await boundary({...state,tick:state.tick+1},true),false,'exact terminal identity required');
 assert.equal(await boundary(state,true),true);assert.equal(await boundary(state,true),true);
 assert.deepEqual(JSON.parse(text),{...fresh(),completedIds:['screen-lost']});
});

test('river checkpoint result distinguishes rejected admission and failed storage from exact completion',async()=>{
 let text=JSON.stringify(fresh()),fail=false,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{writes++;if(fail)throw Error('disk');text=v;}});
 assert.equal(await store.saveRiverCheckpoint('unloaded',{}),false);await store.init();assert(store.departRiver('accepted',29));await store.flush();
 const before=round(store.getSnapshot().profile.riverJourney.state),count=writes;
 assert.equal(await store.saveRiverCheckpoint('wrong',{...before,tick:328}),false);
 assert.equal(await store.saveRiverCheckpoint('accepted',{...before,x:1}),false);assert.equal(writes,count);
 assert.deepEqual(store.getSnapshot().profile.riverJourney.state,before);
 fail=true;assert.equal(await store.saveRiverCheckpoint('accepted',{...before,tick:328}),false);assert(store.getSnapshot().error);assert.equal(JSON.parse(text).riverJourney.state.tick,0);
 fail=false;assert.equal(await store.saveRiverCheckpoint('accepted',{...before,tick:328}),true);assert.equal(store.getSnapshot().error,null);assert.equal(JSON.parse(text).riverJourney.state.tick,328);
});
test('exact paused tick328 ACK cold-loads from native generation despite stale legacy and local data',async()=>{
 const N=require(join(dir,'native-save-protocol.js')),legacy=P.EXPEDITION_KEY,key=N.NATIVE_SAVE_KEY;
 const start=fresh();start.riverJourney=J.beginRiverJourney(start,'exact-paused-run',29);
 const original=JSON.stringify(start),native=new Map([[legacy,original]]),local=new Map([[legacy,original]]),receipts=[];
 let pending=[],receive,hold=false;
 const storage={getItem:async k=>native.get(k)??null,setItem:async(k,v)=>{native.set(k,v);}};
 const makeClient=(session)=>{
  let receiver;const initial={ [legacy]:native.get(legacy),[key]:native.get(key)??null,[N.NATIVE_SESSION_KEY]:session};
  const client=N.createNativeSaveClient({legacyKey:legacy,initial:()=>initial,local:{getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)},
   listen:callback=>{receiver=callback;receive=callback;},post:message=>{const request=N.parseSaveRequest(message);const complete=async()=>{await N.commitNativeSave(storage,request);receiver(N.saveAcknowledgement(request,true));};if(hold)pending.push({request,complete});else void complete();},
   observe:(request,mirrored)=>receipts.push(N.nativeSaveObservation(request,Date.now(),mirrored))});
  return {getItem:k=>k===legacy?client.getItem():storage.getItem(k),setItem:(k,v)=>k===legacy?client.setItem(v):storage.setItem(k,v)};
 };
 let store=P.createExpeditionStore(makeClient('first-host'));await store.init();assert.equal(store.getSnapshot().ready,true);
 const expected={...store.getSnapshot().profile.riverJourney.state,tick:328};hold=true;let completed=false;
 const pause=store.saveRiverCheckpoint('exact-paused-run',expected).then(written=>{completed=true;return written;});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(completed,false);assert.equal(store.getSnapshot().saving,true);assert.equal(receipts.at(-1).river.tick,0);
 assert.equal(N.parseEnvelope(native.get(key)).payload,original);const priorLocal=local.get(key);
 await pending.shift().complete();assert.equal(await pause,true);assert.equal(store.getSnapshot().saving,false);
 assert.equal(receipts.at(-1).river.tick,328);assert.equal('seed' in receipts.at(-1).river,false);
 assert.equal(native.get(legacy),original);assert.equal(local.get(legacy),original);
 // Simulate an old WebView mirror surviving a process stop, without changing
 // the native committed record. This is a CPU regression, not device evidence.
 local.set(key,priorLocal);hold=false;store.dispose();store=P.createExpeditionStore(makeClient('cold-host'));await store.init();
 assert.equal(store.getSnapshot().ready,true);assert.deepEqual(store.getSnapshot().profile.riverJourney.state,expected);
 assert.equal(native.get(legacy),original);assert.equal(local.get(legacy),original);assert.equal(receipts.at(-1).river.tick,328);
 assert.notEqual(receipts.at(-1).sessionId,receipts.at(-2).sessionId);assert.equal(pending.length,0);assert.equal(typeof receive,'function');
});

for(const outcome of ['lost','docked'])test('explicit screen Retry recovers exact '+outcome+' terminal write once',async()=>{
 let text=JSON.stringify(fresh()),failTerminal=true,terminalWrites=0;
 const storage={getItem:async()=>text,setItem:async(k,v)=>{
  const p=JSON.parse(v);
  if(!p.riverJourney){terminalWrites++;if(failTerminal)throw Error('disk');}
  text=v;
 }};
 let store=P.createExpeditionStore(storage);await store.init();
 const seed=outcome==='lost'?2:29,runId='screen-retry-'+outcome;
 assert(store.departRiver(runId,seed));await store.flush();
 const session=new RiverSession(seed,store.getSnapshot().profile.riverJourney.state),boundary=B.createRiverBoundary(store,runId);
 session.resume();let now=0;session.advance(now,{steer:0,throttle:0});
 for(let i=1;i<=22000&&session.mode==='running';i++){
  const state=session.snapshot(),c=R.riverChannel(state.distance),target=state.distance>670?R.WAY03_RIVER.berthX:c.centre;
  const steer=Math.max(-1,Math.min(1,(target-state.x)*.7-state.vx*.35-c.crossCurrent*.22));
  const throttle=state.distance<680?1:state.distance<707?.35:state.distance<712?.18:-1;
  const stable=state.distance>=R.WAY03_RIVER.berthStart&&Math.abs(state.x-R.WAY03_RIVER.berthX)<.35&&Math.abs(state.vx)<.2;
  now+=1000/120;session.advance(now,outcome==='lost'?{steer:1,throttle:1}:{steer:stable?0:steer,throttle});
 }
 assert.equal(session.mode,outcome);const state=session.snapshot();
 assert.equal(await boundary(state,true),false);assert(store.getSnapshot().error);
 assert.deepEqual(JSON.parse(text).riverJourney.state,state);assert.equal(terminalWrites,1);
 assert.equal(await boundary(state,true),false);
 assert.equal(await B.createRiverBoundary(store,runId)(state,true,true),false);
 assert.equal(await boundary({...state,tick:state.tick+1},true,true),false);
 assert.equal(await boundary(state,false,true),false);assert.equal(terminalWrites,1);
 assert.equal(await boundary(state,true,true),false);assert.equal(terminalWrites,2);
 failTerminal=false;assert.equal(await boundary(state,true,true),true);assert.equal(terminalWrites,3);
 assert.equal(await boundary(state,true,true),true);assert.equal(await boundary(state,true),true);assert.equal(terminalWrites,3);
 const persisted=JSON.parse(text);assert.equal(persisted.riverJourney,undefined);
 assert.equal(persisted.world.at,outcome==='docked'?'millmere':'reedbank');
 assert.equal(persisted.world.gameDays,outcome==='docked'?7:5);
 assert.equal(persisted.completedIds.filter(id=>id===runId).length,1);
 store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.deepEqual(store.getSnapshot().profile,persisted);
 assert.equal(await B.createRiverBoundary(store,runId)(state,true,true),false);
});


test('identical river lifecycle saves share only their exact durable acknowledgement',async()=>{
 let text=JSON.stringify(fresh()),writes=0,hold=false,fail=false,release;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{
  writes++;if(hold)await new Promise(r=>{release=r;});if(fail)throw Error('disk');text=v;
 }});
 await store.init();assert(store.departRiver('shared-river',29));await store.flush();
 const initial=store.getSnapshot().profile.riverJourney.state;
 assert.equal(await store.saveRiverCheckpoint('shared-river',initial),true);
 assert.equal(writes,1,'initial intent already acknowledged');
 const state={...initial,tick:328};hold=true;let settled=0;
 const duplicate=()=>store.saveRiverCheckpoint('shared-river',state).then(value=>{settled++;return value;});
 const a=duplicate(),b=duplicate(),c=duplicate();
 await new Promise(r=>setImmediate(r));assert.equal(settled,0);assert.equal(writes,2);
 hold=false;release();assert.deepEqual(await Promise.all([a,b,c]),[true,true,true]);
 assert.equal(writes,2);assert.deepEqual(JSON.parse(text).riverJourney.state,state);
 const newer={...state,tick:329};hold=true;fail=true;
 const d=store.saveRiverCheckpoint('shared-river',newer),e=store.saveRiverCheckpoint('shared-river',newer);
 await new Promise(r=>setImmediate(r));hold=false;release();
 assert.deepEqual(await Promise.all([d,e]),[false,false]);assert.equal(writes,3);
 assert(store.getSnapshot().error);assert.deepEqual(JSON.parse(text).riverJourney.state,state);
 fail=false;assert.equal(await store.saveRiverCheckpoint('shared-river',newer),true);
 assert.equal(writes,4);assert.deepEqual(JSON.parse(text).riverJourney.state,newer);
 assert.equal(await store.saveRiverCheckpoint('shared-river',state),false);
 assert.equal(await store.saveRiverCheckpoint('other',newer),false);assert.equal(writes,4);
});
test('river ACK is registered before subscribers, survives live init and cannot survive a fresh store',async()=>{
 let text=JSON.stringify(fresh()),writes=0,joined;
 const adapter={getItem:async()=>text,setItem:async(k,v)=>{writes++;text=v;}};
 let store=P.createExpeditionStore(adapter);
 await store.init();assert(store.departRiver('subscriber-river',29));await store.flush();
 const state={...store.getSnapshot().profile.riverJourney.state,tick:328};
 const unsubscribe=store.subscribe(()=>{if(store.getSnapshot().saving){unsubscribe();joined=store.saveRiverCheckpoint('subscriber-river',state);}});
 assert.equal(await store.saveRiverCheckpoint('subscriber-river',state),true);
 assert.equal(await joined,true);assert.equal(writes,2);
 await store.init();assert.equal(await store.saveRiverCheckpoint('subscriber-river',state),true);assert.equal(writes,2);
 store.dispose();store=P.createExpeditionStore(adapter);await store.init();
 assert.deepEqual(store.getSnapshot().profile.riverJourney.state,state);
 assert.equal(await store.saveRiverCheckpoint('subscriber-river',state),true);assert.equal(writes,3);
 store.dispose();
});
test('distinct river checkpoints preserve ordered acknowledgements and exact latest recovery',async()=>{
 let text=JSON.stringify(fresh()),writes=0,hold=false,release;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{writes++;if(hold)await new Promise(r=>{release=r;});text=v;}});
 await store.init();assert(store.departRiver('ordered-river',29));await store.flush();
 const state={...store.getSnapshot().profile.riverJourney.state,tick:328},newer={...state,tick:329};
 hold=true;const a=store.saveRiverCheckpoint('ordered-river',state),b=store.saveRiverCheckpoint('ordered-river',newer);
 assert.equal(await store.saveRiverCheckpoint('ordered-river',state),false);
 await new Promise(r=>setImmediate(r));hold=false;release();
 assert.deepEqual(await Promise.all([a,b]),[true,true]);assert.equal(writes,3);
 assert.deepEqual(JSON.parse(text).riverJourney.state,newer);
});

function earnedTerminalForAckTest(seed=29){
 const s=R.freshRiver(seed),course=R.riverObstacles(seed);
 for(let i=0;i<22000&&s.mode==='running';i++){
  const c=R.riverChannel(s.distance),target=s.distance>670?R.WAY03_RIVER.berthX:c.centre;
  const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
  const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
  const stable=s.distance>=R.WAY03_RIVER.berthStart&&Math.abs(s.x-R.WAY03_RIVER.berthX)<.35&&Math.abs(s.vx)<.2;
  R.stepRiver(s,{steer:stable?0:steer,throttle},course);
 }
 assert.equal(s.mode,'docked');return s;
}
test('terminal arrival cannot be granted while the exact docking checkpoint is awaiting storage',async()=>{
 let text=JSON.stringify(fresh()),hold=false,release,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{
  writes++;if(hold)await new Promise(r=>{release=r;});text=v;
 }});
 await store.init();assert(store.departRiver('held-berth',29));await store.flush();
 const terminal=earnedTerminalForAckTest();hold=true;
 const checkpoint=store.saveRiverCheckpoint('held-berth',terminal);
 await Promise.resolve();
 const early=store.finishRiver('held-berth'),before=store.getSnapshot().profile;
 hold=false;release();const [checkpointAck,earlyAck]=await Promise.all([checkpoint,early]);
 assert.equal(before.world.at,'reedbank');assert.equal(before.riverJourney.state.mode,'docked');
 assert.equal(checkpointAck,true);assert.equal(earlyAck,false);assert.equal(writes,2);
 assert.equal(await store.finishRiver('held-berth'),true);
 assert.equal(await store.finishRiver('held-berth'),false);
 const after=JSON.parse(text);assert.equal(after.world.at,'millmere');assert.equal(after.world.gameDays,7);
 assert.equal(after.completedIds.filter(id=>id==='held-berth').length,1);assert.equal(writes,3);
});
test('a failed docking checkpoint cannot grant arrival until its own save is recovered',async()=>{
 let text=JSON.stringify(fresh()),fail=false,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{
  writes++;if(fail)throw Error('disk');text=v;
 }});
 await store.init();assert(store.departRiver('failed-berth',29));await store.flush();
 const terminal=earnedTerminalForAckTest();fail=true;
 assert.equal(await store.saveRiverCheckpoint('failed-berth',terminal),false);assert(store.getSnapshot().error);
 fail=false;assert.equal(await store.finishRiver('failed-berth'),false);
 assert.equal(writes,2);assert.equal(store.getSnapshot().profile.world.at,'reedbank');
 assert.equal(JSON.parse(text).riverJourney.state.tick,0);
 assert.equal(await store.saveRiverCheckpoint('failed-berth',terminal),true);
 assert.equal(await store.finishRiver('failed-berth'),true);
 assert.equal(JSON.parse(text).world.gameDays,7);assert.equal(writes,4);
});
test('cold-loaded matching river boundary obtains an exact ACK and rejects a failed rewrite',async()=>{
 let text=JSON.stringify(fresh()),fail=false,writes=0;
 const adapter={getItem:async()=>text,setItem:async(k,v)=>{writes++;if(fail)throw Error('disk');text=v;}};
 let store=P.createExpeditionStore(adapter);await store.init();assert(store.departRiver('cold-ack',29));await store.flush();
 const state={...store.getSnapshot().profile.riverJourney.state,tick:328};
 assert.equal(await store.saveRiverCheckpoint('cold-ack',state),true);store.dispose();
 store=P.createExpeditionStore(adapter);await store.init();
 const boundary=B.createRiverBoundary(store,'cold-ack');fail=true;
 assert.equal(await boundary(state,false),false);assert(store.getSnapshot().error);assert.equal(writes,3);
 fail=false;assert.equal(await store.saveRiverCheckpoint('cold-ack',state),true);
 assert.equal(await boundary(state,false),true);assert.equal(writes,4,'reuse the exact acknowledged payload');
 assert.deepEqual(JSON.parse(text).riverJourney.state,state);
});
test('river boundary requires the checkpoint ACK even when the in-memory terminal state matches',async()=>{
 let text=JSON.stringify(fresh()),writes=0;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(k,v)=>{writes++;text=v;}});
 await store.init();assert(store.departRiver('rejected-ack',29));await store.flush();
 const terminal=earnedTerminalForAckTest();assert.equal(await store.saveRiverCheckpoint('rejected-ack',terminal),true);
 const boundary=B.createRiverBoundary({...store,saveRiverCheckpoint:async()=>false},'rejected-ack');
 assert.equal(await boundary(terminal,true),false);
 assert.equal(writes,2);assert.equal(store.getSnapshot().profile.world.at,'reedbank');
 assert.equal(store.getSnapshot().profile.riverJourney.state.mode,'docked');
 assert.equal(await B.createRiverBoundary(store,'rejected-ack')(terminal,true),true);
 assert.equal(JSON.parse(text).world.gameDays,7);assert.equal(writes,3);
});


// Fault injection at the boundary observation, not a save import or a voyage
// completion shortcut. The full suite earns the actual terminal physics state.
for(const fault of ['days','route','visited','report','checkpoint','retry-days','preferences','exact'])test('river settlement verifies transaction-owned progress: '+fault,async()=>{
 const runId='receipt-'+fault,original=fresh(),terminal=earnedTerminalForAckTest();
 const initial=J.beginRiverJourney(original,runId,terminal.seed);
 const journey=J.checkpointRiverJourney(original,initial,runId,terminal);
 assert(journey);
 let profile={...original,riverJourney:journey},error=null,finished=false,retries=0,inject=true;
 const result=J.settleRiverJourney(profile,journey,runId);assert(result);
 const {riverJourney,...rest}=result.profile;
 const settled={...rest,riverArrival:{runId,report:result.report}};
 const store={
  getSnapshot:()=>{
   const view=round(profile);
   if(finished&&inject){
    if(fault==='days'||fault==='retry-days')view.world.gameDays--;
    if(fault==='route')view.world.completed=view.world.completed.filter(id=>id!=='WAY-03');
    if(fault==='visited')view.world.visited=view.world.visited.filter(id=>id!=='millmere');
    if(fault==='report')view.riverArrival.report.passengers=['OTHER'];
    if(fault==='checkpoint')view.checkpoint={id:'unrelated-road'};
    if(fault==='preferences')view.settings.sound=!view.settings.sound;
   }
   return {ready:true,saving:false,error,profile:view};
  },
  flush:async()=>{},
  saveRiverCheckpoint:async()=>true,
  finishRiver:async()=>{profile=settled;finished=true;if(fault==='retry-days'){error='disk';return false;}return true;},
  retry:async()=>{retries++;error=null;},
 };
 const boundary=B.createRiverBoundary(store,runId);
 if(fault==='retry-days'){
  assert.equal(await boundary(terminal,true),false);
  assert.equal(await boundary(terminal,true,true),false,'a changed settlement cannot be retried');
  assert.equal(retries,0);inject=false;
  assert.equal(await boundary(terminal,true,true),true);
  assert.equal(retries,1);
 }else{
  assert.equal(await boundary(terminal,true),fault==='preferences'||fault==='exact');
  inject=false;assert.equal(await boundary(terminal,true),true);
 }
});

test('sparse river obstacle ledger cannot acknowledge or destroy a recoverable voyage',async()=>{
 let text=JSON.stringify(fresh()),writes=0;
 const adapter={getItem:async()=>text,setItem:async(k,v)=>{writes++;text=v;}};
 let store=P.createExpeditionStore(adapter);
 await store.init();assert(store.departRiver('dense-river',29));await store.flush();
 const durable=text,before=store.getSnapshot(),initial=before.profile.riverJourney.state;
 for(const used of [Array(1),[,30001],[30000,,30001],Array(3),[undefined],[null]]){
  const malformed={...initial,tick:300,used,cargo:used.filter(id=>id===30001).length};
  assert.equal(await store.saveRiverCheckpoint('dense-river',malformed),false);
  assert.equal(store.getSnapshot(),before);assert.equal(writes,1);assert.equal(text,durable);
 }
 const session=new RiverSession(29,initial);session.resume();
 session.advance(0,{steer:0,throttle:1});session.advance(300,{steer:0,throttle:1});
 const expected=R.restoreRiver(session.snapshot());assert(expected);
 assert.equal(await store.saveRiverCheckpoint('dense-river',session.snapshot()),true);
 assert.equal(writes,2);
 store.dispose();store=P.createExpeditionStore(adapter);await store.init();
 assert.deepEqual(store.getSnapshot().profile.riverJourney.state,expected);
 assert.equal(store.getSnapshot().profile.world.at,'reedbank');
 assert.equal(store.getSnapshot().profile.world.gameDays,5);
 store.dispose();
});

test('river receipts reject impossible travel, dwell and driftwood increments without changing durable progress',async()=>{
 let text=JSON.stringify(fresh()),writes=0;
 const adapter={getItem:async()=>text,setItem:async(k,v)=>{writes++;text=v;}};
 let store=P.createExpeditionStore(adapter);await store.init();
 assert(store.departRiver('bounded-river',29));await store.flush();
 const initial=store.getSnapshot().profile.riverJourney.state;
 const durable=text;
 const driftwood=R.riverObstacles(29).find(o=>o.kind==='driftwood');
 const malformed=[
  {...initial,tick:1,distance:1},
  {...initial,tick:1,x:.3},
  {...initial,tick:1,heading:.2},
  {...initial,tick:1,used:[driftwood.id]},
  {...initial,tick:240,distance:R.WAY03_RIVER.berthStart,x:R.WAY03_RIVER.berthX,mode:'docked',berthTicks:240},
 ];
 for(const sample of malformed){
  assert(R.restoreRiver(sample),'structural validity is not transition validity');
  assert.equal(await store.saveRiverCheckpoint('bounded-river',sample),false);
  assert.equal(text,durable);assert.equal(writes,1);
  assert.deepEqual(store.getSnapshot().profile.riverJourney.state,initial);
 }
 // Generate a real terminal state, with samples before and during berth dwell.
 const s=R.freshRiver(29),course=R.riverObstacles(29);
 let previousTick=0,previousDwell=0;
 for(let i=0;i<22000&&s.mode==='running';i++){
  const c=R.riverChannel(s.distance),target=s.distance>670?R.WAY03_RIVER.berthX:c.centre;
  const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
  const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
  const stable=s.distance>=R.WAY03_RIVER.berthStart&&Math.abs(s.x-R.WAY03_RIVER.berthX)<.35&&Math.abs(s.vx)<.2;
  R.stepRiver(s,{steer:stable?0:steer,throttle},course);
  if(s.tick-previousTick>=137||(s.berthTicks>0&&previousDwell===0)||s.mode!=='running'){
   assert.equal(await store.saveRiverCheckpoint('bounded-river',s),true);
   previousTick=s.tick;previousDwell=s.berthTicks;
   if(s.berthTicks>0&&s.berthTicks<239){
    const premature={...s,mode:'docked',tick:s.tick+1,berthTicks:240,speed:0,vx:0};
    assert(R.restoreRiver(premature));
    const before=text,count=writes;
    assert.equal(await store.saveRiverCheckpoint('bounded-river',premature),false);
    assert.equal(text,before);assert.equal(writes,count);
   }
  }
 }
 assert.equal(s.mode,'docked');
 store.dispose();store=P.createExpeditionStore(adapter);await store.init();
 assert.equal(await store.finishRiver('bounded-river'),true);
 assert.equal(await store.finishRiver('bounded-river'),false);
 assert.equal(JSON.parse(text).world.at,'millmere');assert.equal(JSON.parse(text).world.gameDays,7);
 store.dispose();
});

test('river input waits for the exact durable paused checkpoint without stalling running periodic saves',async()=>{
 const writes=[];let text=JSON.stringify(fresh());
 const adapter={getItem:async()=>text,setItem:async(k,v)=>new Promise((resolve,reject)=>writes.push({resolve:()=>{text=v;resolve();},reject}))};
 let store=P.createExpeditionStore(adapter);await store.init();
 const id='river-resume';assert(store.departRiver(id,29));
 const session=new RiverSession(29,store.getSnapshot().profile.riverJourney.state);
 const blocked=()=>B.riverInputBlocked(store.getSnapshot(),id,session.snapshot());
 const turn=()=>new Promise(resolve=>setImmediate(resolve));
 assert.equal(blocked(),true,'departure is not durable yet');
 await turn();writes[0].resolve();await store.flush();
 assert.equal(blocked(),false);
 assert(session.resume());session.advance(0,{steer:0,throttle:1});session.advance(300,{steer:0,throttle:1});
 const periodic=store.saveRiverCheckpoint(id,session.snapshot());
 assert.equal(blocked(),false,'periodic writes do not interrupt propulsion');
 session.pause('user');
 assert.equal(blocked(),true,'the pause must wait for the same exact receipt');
 await turn();writes[1].resolve();assert.equal(await periodic,true);
 assert.equal(blocked(),false);
 assert(session.resume());session.advance(300,{steer:0,throttle:1});session.advance(600,{steer:0,throttle:1});
 session.pause('user');
 assert.equal(blocked(),true,'a newer unsaved pause is not the previous receipt');
 const pause=store.saveRiverCheckpoint(id,session.snapshot());await turn();
 assert.equal(blocked(),true);writes[2].reject(Error('disk'));assert.equal(await pause,false);
 assert.equal(blocked(),true);
 const retry=store.saveRiverCheckpoint(id,session.snapshot());await turn();
 assert.equal(blocked(),true);writes[3].resolve();assert.equal(await retry,true);
 assert.equal(blocked(),false);
 store.dispose();store=P.createExpeditionStore(adapter);await store.init();
 assert.equal(blocked(),false,'cold load of the exact normalized pause needs no extra write');
 assert.equal(writes.length,4);store.dispose();
});

test('river input rejects competing intent, mismatched voyage and terminal or stale pause samples',()=>{
 const p=fresh(),id='river-input',journey=J.beginRiverJourney(p,id,29);assert(journey);
 const state=journey.state,saved={ready:true,saving:false,error:null,profile:{...p,riverJourney:journey}};
 assert.equal(B.riverInputBlocked(saved,id,state),false);
 for(const view of [{...saved,ready:false},{...saved,error:'disk'},{...saved,saving:true},
  {...saved,profile:{...p}},{...saved,profile:{...saved.profile,checkpoint:{id:'road'}}},
  {...saved,profile:{...saved.profile,world:{...p.world,journey:{runId:'road'}}}}])
  assert.equal(B.riverInputBlocked(view,id,state),true);
 assert.equal(B.riverInputBlocked(saved,'other',state),true);
 for(const sample of [{...state,seed:30},{...state,tick:1},{...state,x:state.x+.1},{...state,mode:'lost'},{...state,mode:'docked'}])
  assert.equal(B.riverInputBlocked(saved,id,sample),true);
 assert.equal(B.riverInputBlocked({...saved,saving:true},id,{...state,mode:'running'}),false);
 assert.equal(B.riverInputBlocked({...saved,error:'disk'},id,{...state,mode:'running'}),true);
});

test('running river input permits forward periodic saves but rejects superseded and divergent samples',()=>{
 const id='river-live-checkpoint',seed=29,state=R.freshRiver(seed),course=R.riverObstacles(seed);
 const view=(checkpoint,saving=false)=>({ready:true,saving,error:null,profile:{checkpoint:null,world:{journey:null},riverJourney:{runId:id,state:checkpoint}}});
 const initial=R.restoreRiver(state),older=round(state);assert(initial);
 assert.equal(B.riverInputBlocked(view(initial),id,state),false);
 for(let i=0;i<120;i++)R.stepRiver(state,{steer:.1,throttle:1},course);
 assert.equal(state.mode,'running');const current=R.restoreRiver(state);assert(current);
 for(const saving of [false,true]){
  assert.equal(B.riverInputBlocked(view(initial,saving),id,state),false,'live simulation may lead a periodic save');
  assert.equal(B.riverInputBlocked(view(current,saving),id,state),false,'the exact running pose may continue');
  assert.equal(B.riverInputBlocked(view(current,saving),id,older),true,'an older surface cannot advance');
  const divergent={...state,heading:state.heading+.01};assert(R.restoreRiver(divergent));
  assert.equal(B.riverInputBlocked(view(current,saving),id,divergent),true,'a different same-tick pose cannot advance');
 }
 assert.equal(B.riverInputBlocked(view(current),id,current),false,'an exact durable paused checkpoint may resume');
 assert.equal(B.riverInputBlocked(view(current,true),id,current),true,'paused input still waits for durability');
});

test('terminal river checkpoints retire running input without granting another voyage or arrival',()=>{
 const id='river-terminal-checkpoint',seed=29,course=R.riverObstacles(seed),w=R.WAY03_RIVER;
 const dock={...R.freshRiver(seed),tick:240,distance:w.berthStart,x:w.berthX,berthTicks:w.dwellTicks-1};
 R.stepRiver(dock,{steer:0,throttle:0},course);assert.equal(dock.mode,'docked');
 const loss=R.freshRiver(seed);for(let i=0;i<6000&&loss.mode==='running';i++)R.stepRiver(loss,{steer:1,throttle:1},course);
 assert.equal(loss.mode,'lost');
 for(const terminal of [dock,loss]){
  const checkpoint=R.restoreRiver(terminal);assert(checkpoint);
  const view={ready:true,saving:false,error:null,profile:{checkpoint:null,world:{journey:null},riverJourney:{runId:id,state:checkpoint}}};
  const live=R.freshRiver(seed);live.tick=terminal.tick+1;assert(R.restoreRiver(live));
  assert.equal(B.riverInputBlocked(view,id,live),true,'even a later running tick cannot supersede terminal progress');
  assert.equal(B.riverInputBlocked(view,id,terminal),true);
  assert.equal(B.riverInputBlocked({...view,saving:true},id,live),true);
 }
});

test('cold journey rejects structurally valid but impossible origin progress and cannot settle it',()=>{
 const W=R.WAY03_RIVER;
 const p=fresh(),j=J.beginRiverJourney(p,'cold-origin',29),s=j.state;
 assert.deepEqual(J.restoreRiverJourney(p,round(j)),j);
 for(const state of [
  {...s,x:.1}, {...s,speed:.1}, {...s,hull:2}, {...s,used:[30001],cargo:1},
  {...s,tick:1,distance:1}, {...s,tick:1,x:.3}, {...s,tick:1,heading:.2}, {...s,tick:1,used:[30000]},
  {...s,tick:240,distance:W.berthStart,x:W.berthX,mode:'docked',berthTicks:W.dwellTicks},
 ]){
  assert(R.restoreRiver(state),'exercise journey-level rejection, not structural rejection');
  const raw=round({...j,state});
  assert.equal(J.restoreRiverJourney(p,raw),null);
  assert.equal(J.settleRiverJourney(p,raw,j.runId),null);
  assert.equal(J.checkpointRiverJourney(p,j,j.runId,state),null);
 }
});
test('actual earned voyage states remain recoverable and settle once after serialized recovery',()=>{
 const W=R.WAY03_RIVER;
 let sampleCount=0;
 for(const seed of [0,1,2,17,29,42,123,0xffffffff])for(const shouldDock of [true,false]){
  const p=fresh(),runId=`earned-${seed}-${shouldDock}`,j=J.beginRiverJourney(p,runId,seed),s=R.freshRiver(seed),course=R.riverObstacles(seed);let current=j;
  for(let i=0;i<24000&&s.mode==='running';i++){
   const c=R.riverChannel(s.distance),target=s.distance>670?W.berthX:c.centre;
   const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
   const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
   const stable=s.distance>=W.berthStart&&Math.abs(s.x-W.berthX)<.35&&Math.abs(s.vx)<.2;
   R.stepRiver(s,shouldDock?{steer:stable?0:steer,throttle}:{steer:1,throttle:1},course);
   if(i%97===0||s.mode!=='running'){
    current=J.checkpointRiverJourney(p,current,runId,s);assert(current);assert.deepEqual(J.restoreRiverJourney(p,round(current)),current);sampleCount++;
   }
  }
  assert.equal(s.mode,shouldDock?'docked':'lost');
  const settled=J.settleRiverJourney(p,round(current),runId);assert(settled);
  assert.equal(settled.profile.world.at,shouldDock?'millmere':'reedbank');
  assert.equal(settled.profile.world.gameDays,shouldDock?7:5);
  assert.equal(J.settleRiverJourney(settled.profile,current,runId),null);
 }
 assert(sampleCount>500);
});
