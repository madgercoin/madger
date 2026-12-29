const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const cache = new Map();
function load(name) {
  // Use the exact ESM dependencies rather than transpiling them as TypeScript.
  if (name === 'caravan-profile.mjs' || name === 'caravan-transactions.mjs') return require(path.join(__dirname, '../src/game/expedition', name));
  if (cache.has(name)) return cache.get(name);
  const exports = {}; cache.set(name, exports);
  const source = fs.readFileSync(path.join(__dirname, '../src/game/expedition', name + '.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, {
    exports, require: dependency => { assert.match(dependency, /^\.\//); return load(dependency.slice(2)); },
  });
  return exports;
}
const { createExpeditionStore, emptyExpeditionProfile } = load('profile');
const { freshOvergrownExpedition } = load('core');
async function fixture(initial = emptyExpeditionProfile()) {
  const writes = [], durable = []; initial.coins = 100;
  const store = createExpeditionStore({
    getItem: async () => JSON.stringify(initial),
    setItem: (key, value) => new Promise((resolve, reject) => writes.push({ key, value, reject, resolve: () => { durable.push(JSON.parse(value)); resolve(); } })),
  });
  await store.init();
  return { store, writes, durable };
}
const turn = () => new Promise(resolve => setImmediate(resolve));
async function assertExitWaits(store, run, writes) {
  let exited = false;
  const exit = (async () => { await store.checkpoint(run); await store.flush(); if (!store.getSnapshot().error) exited = true; })();
  await turn();
  assert.equal(exited, false, 'exit must not pass the outstanding durable write');
  assert.equal(writes.length, 1);
  writes[0].resolve();
  await exit;
  assert.equal(exited, true);
}
test('ready-screen preferences must become durable before hosted exit', async () => {
  const { store, writes, durable } = await fixture();
  void store.preferences({ sound: false });
  await assertExitWaits(store, freshOvergrownExpedition(42, 'ready'), writes);
  assert.equal(durable[0].settings.sound, false);
});
test('ready-screen workshop purchase must become durable before hosted exit', async () => {
  const { store, writes, durable } = await fixture();
  void store.buy('armor');
  await assertExitWaits(store, freshOvergrownExpedition(42, 'ready'), writes);
  assert.equal(durable[0].upgrades.armor, 1);
  assert.equal(durable[0].coins, 82);
});
test('finished reward banking must become durable before hosted exit', async () => {
  const { store, writes, durable } = await fixture();
  const run = freshOvergrownExpedition(42, 'completed');
  Object.assign(run, { finished: true, mode: 'won', coins: 9 });
  void store.finish(run);
  await assertExitWaits(store, run, writes);
  assert.equal(durable[0].coins, 109);
  assert.equal(durable[0].runs, 1);
  assert.equal(durable[0].completedIds[0], 'completed');
});
test('flush covers every already queued write, not only the first', async () => {
  const { store, writes, durable } = await fixture();
  void store.preferences({ sound: false }); void store.preferences({ music: false });
  let flushed = false; const completion = store.flush().then(() => { flushed = true; });
  await turn(); writes[0].resolve(); await turn();
  assert.equal(flushed, false); assert.equal(writes.length, 2);
  writes[1].resolve(); await completion;
  assert.equal(durable[1].settings.sound, false); assert.equal(durable[1].settings.music, false);
});
test('failed queued save leaves an actionable error and prevents hosted exit', async () => {
  const { store, writes } = await fixture();
  void store.preferences({ sound: false });
  let exited = false;
  const completion = store.flush().then(() => { if (!store.getSnapshot().error) exited = true; });
  await turn(); writes[0].reject(new Error('disk full')); await completion;
  assert.equal(exited, false); assert.match(store.getSnapshot().error, /Retry saving/);
  const retry = store.retry(); await turn(); writes[1].resolve(); await retry; await store.flush();
  assert.equal(store.getSnapshot().error, null);
});

test('a synchronous saving subscriber flushes the write being announced', async () => {
  const { store, writes } = await fixture();
  let observed, flushed = false;
  const off = store.subscribe(() => {
    if (store.getSnapshot().saving && !observed) observed = store.flush().then(() => { flushed = true; });
  });
  const first = store.preferences({ sound: false });
  await turn();
  assert.equal(flushed, false, 'a saving notification must not expose an older queue barrier');
  assert.equal(writes.length, 1);
  writes[0].resolve();
  await first; await observed;
  assert.equal(flushed, true);
  off();
});
test('a reentrant workshop purchase cannot be overwritten by an older save', async () => {
  const { store, writes, durable } = await fixture();
  let purchase, entered = false;
  const off = store.subscribe(() => {
    if (store.getSnapshot().saving && !entered) { entered = true; purchase = store.buy('armor'); }
  });
  const first = store.preferences({ sound: false });
  await turn();
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0].value).coins, 100);
  writes[0].resolve(); await turn();
  assert.equal(writes.length, 2);
  const newest = JSON.parse(writes[1].value);
  assert.equal(newest.coins, 82); assert.equal(newest.upgrades.armor, 1);
  assert.equal(newest.settings.sound, false);
  writes[1].resolve(); await Promise.all([first, purchase, store.flush()]);
  assert.equal(JSON.stringify(durable.at(-1)), JSON.stringify(store.getSnapshot().profile));
  const reloaded = createExpeditionStore({ getItem: async () => JSON.stringify(durable.at(-1)), setItem: async () => { throw Error('unexpected write'); } });
  await reloaded.init();
  assert.equal(reloaded.getSnapshot().profile.coins, 82);
  assert.equal(reloaded.getSnapshot().profile.upgrades.armor, 1);
  assert.equal(reloaded.getSnapshot().profile.settings.sound, false);
  off(); reloaded.dispose();
});
test('a save promise acknowledges its own write, not a later subscriber write', async () => {
  const { store, writes } = await fixture();
  let second, entered = false, firstDone = false;
  const off = store.subscribe(() => {
    if (store.getSnapshot().saving && !entered) { entered = true; second = store.preferences({ music: false }); }
  });
  const first = store.preferences({ sound: false }).then(() => { firstDone = true; });
  await turn(); assert.equal(writes.length, 1);
  writes[0].resolve(); await turn();
  assert.equal(firstDone, true);
  assert.equal(writes.length, 2); assert.equal(store.getSnapshot().saving, true);
  writes[1].resolve(); await Promise.all([first, second, store.flush()]);
  assert.equal(store.getSnapshot().saving, false);
  off();
});

const P = load('profile');
const W = load('river').WAY03_RIVER;
for (const [place, method, position, completed, days] of [
  ['burrow', 'saveHubPosition', [0,-9,0], [], 0],
  ['latchford', 'saveLatchfordPosition', P.LATCHFORD_SPAWN, ['WAY-01'], 3],
  ['reedbank', 'saveReedbankPosition', P.REEDBANK_SPAWN, ['WAY-01','WAY-02'], 5],
  ['millmere', 'saveMillmerePosition', [-8,-6,1.2], ['WAY-01','WAY-02','WAY-03'], 7],
]) {
  test(place + ' identical position samples share the outstanding durable write', async () => {
    const initial = emptyExpeditionProfile();
    initial.world = {...P.freshWorld(), at:place, completed, gameDays:days,
      visited: ['burrow','latchford','reedbank','millmere'].slice(0, completed.length+1)};
    if (place === 'millmere') initial.riverArrival = {runId:'earned-river',report:{
      direction:'reedbank-to-millmere',waterMark:{datum:'staged-channel',surfaceY:0},passengers:['MADGER'],
      berth:{courseId:W.id,x:W.berthX,distance:W.berthStart,dwellTicks:W.dwellTicks}}};
    const {store,writes,durable} = await fixture(initial);
    if (place === 'millmere') assert(P.millmereEligible(store.getSnapshot().profile));
    const first = store[method](position);
    const duplicates = Array.from({length:50}, () => store[method]([...position]));
    let completedDuplicate = false;
    duplicates.at(-1).then(() => {completedDuplicate = true;});
    await turn();
    assert.equal(completedDuplicate,false,'duplicate must not acknowledge an uncommitted position');
    assert.equal(writes.length,1);
    writes[0].resolve();
    await turn();
    assert.equal(writes.length,1,'stationary samples must not queue more storage writes');
    const receipts=await Promise.all([first,...duplicates]);
    assert(receipts.every(value=>value===true),'each duplicate must acknowledge the exact durable pose');
    await store.flush();
    const readLocal = p => place === 'burrow' ? p.world.hub : p.world.settlements[place];
    assert.equal(JSON.stringify(readLocal(durable[0]).position),JSON.stringify(position));
    const reloaded = P.createExpeditionStore({getItem:async()=>JSON.stringify(durable[0]),setItem:async()=>{throw Error('unexpected write');}});
    await reloaded.init();
    assert.equal(JSON.stringify(readLocal(reloaded.getSnapshot().profile)),JSON.stringify(readLocal(durable[0])));
    assert.equal(reloaded.getSnapshot().profile.world.gameDays,days);
    assert.equal(reloaded.getSnapshot().profile.coins,100);
    await store[method](position);
    assert.equal(writes.length,1,'already durable stationary sample must not write');
    store.dispose();reloaded.dispose();
  });
}


for (const [routeId, place, board] of [
  ['WAY-01','burrow',undefined],
  ['WAY-02','latchford',{id:'way02-raised-causeway',revision:1}],
  ['WAY-04','latchford',{id:'way04-canal-service-road',revision:1}],
]) {
  test(routeId + ' rejects foreign run and seed at checkpoint and reward boundaries', async () => {
    const route = P.routeById(routeId);
    const run = Object.assign(freshOvergrownExpedition(17,'owned-'+routeId), {mode:'running',distance:10,...(board?{transitBoard:board}:{})});
    const base = emptyExpeditionProfile();
    const origin = {...P.freshWorld(),at:place,visited:place==='burrow'?['burrow']:['burrow','latchford'],completed:place==='burrow'?[]:['WAY-01']};
    base.world = P.beginJourney(origin,routeId,run.id,board);
    assert(base.world);
    base.checkpoint = run;
    let raw = JSON.stringify(base), writes = 0;
    const storage = {getItem:async()=>raw,setItem:async(_key,value)=>{writes++;raw=value;}};
    let store = P.createExpeditionStore(storage);
    await store.init();
    const original = store.getSnapshot().profile;
    assert.equal(original.world.journey.runId,run.id);
    assert.equal(original.checkpoint.seed,17);
    for(const patch of [{id:'foreign'},{seed:18}]) {
      await store.checkpoint({...run,...patch,distance:20});
      await store.finish({...run,...patch,mode:'won',finished:true,distance:1080,coins:9});
      await store.flush();
      assert.equal(store.getSnapshot().profile,original,'foreign state must not change the active journey');
      assert.equal(writes,0);
    }
    await store.checkpoint({...run,distance:20});
    await store.flush();
    assert.equal(writes,1);
    store.dispose();store = P.createExpeditionStore(storage);await store.init();
    assert.equal(store.getSnapshot().profile.checkpoint.distance,20);
    assert.equal(store.getSnapshot().profile.checkpoint.seed,17);
    assert.equal(store.getSnapshot().profile.world.journey.runId,run.id);
    const winner = {...run,mode:'won',finished:true,distance:1080,coins:9};
    await store.finish(winner);await store.finish(winner);await store.flush();
    assert.equal(writes,2);
    const final = JSON.parse(raw);
    assert.equal(final.world.at,P.destination(place,route));
    assert.equal(final.world.gameDays,route.days);
    assert.equal(final.world.journey,null);
    assert.equal(final.checkpoint,null);
    assert.equal(final.coins,9);
    assert.equal(final.runs,1);
    store.dispose();
  });
}


// Untagged historical road journeys are still atomic pairs on cold recovery.
for (const routeId of ['WAY-01','WAY-02','WAY-04']) {
  const route = P.routeById(routeId);
  for (const [at,to] of [[route.from,route.to],[route.to,route.from]]) {
    test(routeId + ' from ' + at + ' never restores a broken journey as a free run', async () => {
      const base = emptyExpeditionProfile();
      base.coins = 87; base.runs = 2;
      const origin = {...P.freshWorld(),at,visited:[...new Set(['burrow',at])],gameDays:4};
      const run = Object.assign(freshOvergrownExpedition(17,'historical-'+routeId),{mode:'running',distance:10});
      base.world = P.beginJourney(origin,routeId,run.id);
      assert(base.world); base.checkpoint = run;
      const reload = async raw => {
        const store = P.createExpeditionStore({getItem:async()=>JSON.stringify(raw),setItem:async()=>{throw Error('unexpected write');}});
        await store.init(); assert.equal(store.getSnapshot().ready,true);
        const p = store.getSnapshot().profile; store.dispose(); return p;
      };
      const intact = await reload(base);
      assert.equal(intact.world.journey.runId,run.id); assert.equal(intact.checkpoint.seed,17);
      const mutations = [
        p=>{p.checkpoint.id='foreign';},p=>{p.world.journey.runId='foreign';},
        p=>{p.world.journey.from=to;},p=>{p.world.journey.to=at;},
        p=>{p.world.journey.routeId='WAY-03';},p=>{p.world.journey={};},p=>{p.world.journey=false;},
      ];
      for (const mutate of mutations) {
        const broken = JSON.parse(JSON.stringify(base)); mutate(broken);
        const p = await reload(broken);
        assert.equal(p.world.journey,null); assert.equal(p.checkpoint,null);
        assert.equal(p.world.at,at); assert.equal(p.world.gameDays,4);
        assert.equal(p.coins,87); assert.equal(p.runs,2);
      }
      for (const empty of [null,undefined]) {
        const free = JSON.parse(JSON.stringify(base)); free.world.journey=empty;
        const p = await reload(free);
        assert.equal(p.world.journey,null); assert.equal(p.checkpoint.id,run.id);
      }
    });
  }
}


// A malformed scalar must not be coerced into a live zero-grit run or a
// nonnumeric lane. Tagged and legacy road pairs fail together on cold load.
for (const [label, makeRun, routeId, board] of [
  ['Classic free run',load('core').freshExpedition,undefined,undefined],
  ['Overgrown legacy WAY01',freshOvergrownExpedition,'WAY-01',undefined],
  ['WAY02 causeway',freshOvergrownExpedition,'WAY-02',{id:'way02-raised-causeway',revision:1}],
  ['WAY04 canal road',freshOvergrownExpedition,'WAY-04',{id:'way04-canal-service-road',revision:1}],
]) {
  test(label + ' restores only numeric lanes and live integer grit', async () => {
    const run = Object.assign(makeRun(17,'scalar-guard'),{mode:'running',distance:10,...(board?{transitBoard:board}:{})});
    const base = emptyExpeditionProfile();
    base.coins=87; base.runs=2;
    const at = !routeId || routeId==='WAY-01'?'burrow':'latchford';
    const origin = {...P.freshWorld(),at,visited:at==='burrow'?['burrow']:['burrow','latchford'],gameDays:4};
    base.world=routeId?P.beginJourney(origin,routeId,run.id,board):origin;
    assert(base.world);
    const restore = async checkpoint => {
      const store=P.createExpeditionStore({
        getItem:async()=>JSON.stringify({...base,checkpoint}),
        setItem:async()=>{throw Error('unexpected write during recovery');},
      });
      await store.init(); assert.equal(store.getSnapshot().ready,true);
      const p=store.getSnapshot().profile; store.dispose(); return p;
    };
    for(const hp of [1,2,3])for(const lane of [-1,0,1]){
      const p=await restore({...run,hp,lane});
      assert.equal(p.checkpoint.hp,hp);
      assert.equal(p.checkpoint.lane,lane);
      assert.equal(p.world.journey?.runId,routeId?run.id:undefined);
    }
    const malformed=[
      ...[undefined,null,false,true,'1','3',[],[2],{},NaN,Infinity,-Infinity,0,-1,4,.5,1.5,2.5].map(hp=>({hp})),
      ...[undefined,null,false,true,'0','-1','1','',[],[0],{},NaN,Infinity,-Infinity,2,-2,.5].map(lane=>({lane})),
    ];
    for(const patch of malformed){
      const damaged={...run,...patch};
      assert.equal(P.sanitizeExpedition(damaged),null);
      const p=await restore(damaged);
      assert.equal(p.checkpoint,null);
      assert.equal(p.world.journey,null);
      assert.equal(p.world.at,at); assert.equal(p.world.gameDays,4);
      assert.equal(p.coins,87); assert.equal(p.runs,2);
    }
  });
}


// Stale callbacks from an earlier physics tick must never rewind a saved run
// or settle the journey. Same-tick player actions are still legitimate.
for (const [label, routeId, board] of [
  ['free run',undefined,undefined],
  ['legacy WAY01','WAY-01',undefined],
  ['WAY02 causeway','WAY-02',{id:'way02-raised-causeway',revision:1}],
  ['WAY04 canal road','WAY-04',{id:'way04-canal-service-road',revision:1}],
]) {
  test(label + ' rejects older road checkpoints and finish callbacks', async () => {
    const run = {...freshOvergrownExpedition(17,'tick-guard'),mode:'running',tick:240,distance:18,coins:4,...(board?{transitBoard:board}:{})};
    const base = emptyExpeditionProfile();
    const at = !routeId || routeId==='WAY-01'?'burrow':'latchford';
    const origin = {...P.freshWorld(),at,visited:at==='burrow'?['burrow']:['burrow','latchford'],gameDays:4};
    base.world=routeId?P.beginJourney(origin,routeId,run.id,board):origin;
    assert(base.world); base.checkpoint=run;
    let raw=JSON.stringify(base),writes=0;
    const storage={getItem:async()=>raw,setItem:async(key,value)=>{raw=value;writes++;}};
    let store=P.createExpeditionStore(storage);await store.init();
    const original=store.getSnapshot().profile;
    assert.equal(original.checkpoint.tick,240);
    for(const tick of [0,239,-1,1.5,NaN,Infinity,undefined,'241',Number.MAX_SAFE_INTEGER+1]){
      await store.checkpoint({...run,tick,distance:5,coins:0});
      await store.finish({...run,tick,mode:'won',finished:true,distance:1080});
      await store.flush();
      assert.equal(store.getSnapshot().profile,original);
      assert.equal(writes,0);
    }
    await store.checkpoint({...run,mode:'paused',lane:1});
    assert.equal(store.getSnapshot().profile.checkpoint.lane,1,'same-tick action remains valid');
    await store.checkpoint({...run,tick:241,distance:19,coins:5});
    await store.flush();assert.equal(writes,2);
    store.dispose();store=P.createExpeditionStore(storage);await store.init();
    assert.equal(store.getSnapshot().profile.checkpoint.tick,241);
    assert.equal(store.getSnapshot().profile.checkpoint.coins,5);
    await store.checkpoint(run);
    await store.finish({...run,mode:'won',finished:true,distance:1080});
    await store.flush();assert.equal(writes,2);
    const winner={...run,tick:242,mode:'won',finished:true,distance:1080,coins:5};
    await store.finish(winner);await store.finish(winner);await store.flush();
    assert.equal(writes,3);
    const final=JSON.parse(raw);
    assert.equal(final.checkpoint,null);assert.equal(final.runs,1);
    assert.equal(final.coins,5);
    if(routeId){
      const route=P.routeById(routeId);
      assert.equal(final.world.at,P.destination(at,route));
      assert.equal(final.world.gameDays,4+route.days);
      assert.equal(final.world.journey,null);
    }
    store.dispose();
  });
}


test('a throwing subscriber cannot prevent load, save or healthy view updates', async () => {
  let raw=JSON.stringify(emptyExpeditionProfile()), writes=0;
  const store=createExpeditionStore({getItem:async()=>raw,setItem:async(k,v)=>{raw=v;writes++;}});
  const seen=[];
  store.subscribe(()=>{throw Error('view failed');});
  store.subscribe(()=>seen.push([store.getSnapshot().ready,store.getSnapshot().saving]));
  await store.init();
  await store.preferences({sound:false});await store.flush();
  assert.equal(writes,1);assert.equal(JSON.parse(raw).settings.sound,false);
  assert.equal(JSON.stringify(seen),JSON.stringify([[true,false],[true,true],[true,false]]));
  assert.equal(store.getSnapshot().error,null);store.dispose();
});

test('a throwing completion subscriber cannot poison the next durable write', async () => {
  let raw=JSON.stringify(emptyExpeditionProfile());const writes=[];
  const storage={getItem:async()=>raw,setItem:async(k,v)=>{raw=v;writes.push(JSON.parse(v));}};
  const store=createExpeditionStore(storage);await store.init();
  store.subscribe(()=>{if(!store.getSnapshot().saving)throw Error('completion view failed');});
  const first=await Promise.allSettled([store.preferences({sound:false})]);
  const second=await Promise.allSettled([store.preferences({music:false})]);
  const barrier=await Promise.allSettled([store.flush()]);
  assert.equal(writes.length,2,'completion failure must not skip the next write');
  assert([first[0],second[0],barrier[0]].every(r=>r.status==='fulfilled'));
  assert.equal(writes[0].settings.music,true);assert.equal(writes[1].settings.sound,false);
  assert.equal(writes[1].settings.music,false);assert.equal(store.getSnapshot().saving,false);
  assert.equal(store.getSnapshot().error,null);
  const reload=createExpeditionStore(storage);await reload.init();
  assert.equal(reload.getSnapshot().profile.settings.sound,false);
  assert.equal(reload.getSnapshot().profile.settings.music,false);store.dispose();reload.dispose();
});

test('subscriber failure never hides a real disk failure or prevents retry', async () => {
  let raw=JSON.stringify(emptyExpeditionProfile()),fail=false;
  const storage={getItem:async()=>raw,setItem:async(k,v)=>{if(fail)throw Error('disk');raw=v;}};
  const store=createExpeditionStore(storage);await store.init();
  const seen=[];
  store.subscribe(()=>{throw Error('view failed');});store.subscribe(()=>seen.push(store.getSnapshot().error));
  const before=raw;fail=true;
  await store.preferences({sound:false});await store.flush();
  assert.equal(raw,before);assert.match(store.getSnapshot().error,/Retry saving/);
  assert.match(seen.at(-1),/Retry saving/);assert.equal(store.getSnapshot().saving,false);
  fail=false;await store.retry();await store.flush();
  assert.equal(store.getSnapshot().error,null);assert.equal(seen.at(-1),null);
  assert.equal(JSON.parse(raw).settings.sound,false);store.dispose();
});

test('throwing view does not suppress another subscriber queuing a newer save', async () => {
  let raw=JSON.stringify(emptyExpeditionProfile());const writes=[];
  const store=createExpeditionStore({getItem:async()=>raw,setItem:async(k,v)=>{raw=v;writes.push(JSON.parse(v));}});
  await store.init();
  store.subscribe(()=>{throw Error('view failed');});
  let second,entered=false;
  store.subscribe(()=>{if(store.getSnapshot().saving&&!entered){entered=true;second=store.preferences({music:false});}});
  await store.preferences({sound:false});await second;await store.flush();
  assert.equal(writes.length,2);assert.equal(writes[0].settings.music,true);
  assert.equal(writes[1].settings.music,false);assert.equal(writes[1].settings.sound,false);
  assert.equal(store.getSnapshot().saving,false);assert.equal(store.getSnapshot().error,null);
  store.dispose();
});

test('throwing view cannot turn a failed load into a rejected retry barrier', async () => {
  let fail=true,writes=0;const raw=JSON.stringify(emptyExpeditionProfile());
  const store=createExpeditionStore({getItem:async()=>{if(fail)throw Error('disk read');return raw;},setItem:async()=>{writes++;}});
  const seen=[];
  store.subscribe(()=>{throw Error('view failed');});store.subscribe(()=>seen.push(store.getSnapshot().ready));
  await store.init();assert.equal(store.getSnapshot().ready,false);
  assert.match(store.getSnapshot().error,/not been overwritten/);assert.equal(writes,0);
  fail=false;await store.retry();assert.equal(store.getSnapshot().ready,true);
  assert.equal(store.getSnapshot().error,null);assert.equal(writes,0);
  assert.equal(JSON.stringify(seen),JSON.stringify([false,true]));store.dispose();
});

const {confirmSettlementExit}=load('settlement-boundary');
for(const [place,position,completed,days] of [
 ['burrow',[0,-8.95,0],[],0],
 ['latchford',[-120,-11.05,0],['WAY-01'],3],
 ['reedbank',[-120,-7.95,2.4],['WAY-01','WAY-02'],5],
]){
 test(place+' departure awaits prior quest/profile writes and exact final pose',async()=>{
  const initial=emptyExpeditionProfile();
  initial.world={...P.freshWorld(),at:place,completed,gameDays:days,visited:['burrow','latchford','reedbank'].slice(0,completed.length+1)};
  const {store,writes,durable}=await fixture(initial);
  void store.preferences({sound:false});let done=false;
  const departure=confirmSettlementExit(store,place,position).then(value=>{done=true;return value;});
  await turn();assert.equal(done,false);assert.equal(writes.length,1);
  writes[0].resolve();await turn();assert.equal(done,false);assert.equal(writes.length,2);
  const latest=JSON.parse(writes[1].value),local=place==='burrow'?latest.world.hub:latest.world.settlements[place];
  assert.equal(JSON.stringify(local.position),JSON.stringify(position));assert.equal(latest.settings.sound,false);
  writes[1].resolve();assert.equal(await departure,true);
  const cold=createExpeditionStore({getItem:async()=>JSON.stringify(durable.at(-1)),setItem:async()=>{throw Error('unexpected write');}});
  await cold.init();const restored=cold.getSnapshot().profile;
  assert.equal(JSON.stringify((place==='burrow'?restored.world.hub:restored.world.settlements[place]).position),JSON.stringify(position));
  assert.equal(restored.world.at,place);assert.equal(restored.world.gameDays,days);assert.equal(restored.coins,100);
  cold.dispose();store.dispose();
 });
}
test('settlement departure fails closed on final write error, then confirms after explicit retry',async()=>{
 const {store,writes,durable}=await fixture();
 const position=[0,-8.95,0];
 const departure=confirmSettlementExit(store,'burrow',position);
 await turn();assert.equal(writes.length,1);writes[0].reject(Error('disk full'));
 assert.equal(await departure,false);assert.match(store.getSnapshot().error,/Retry saving/);
 assert.equal(await confirmSettlementExit(store,'burrow',position),false);
 const retry=store.retry();await turn();writes[1].resolve();await retry;
 assert.equal(await confirmSettlementExit(store,'burrow',position),true);
 assert.equal(JSON.stringify(durable.at(-1).world.hub.position),JSON.stringify(position));assert.equal(writes.length,2);
});
test('settlement departure cannot confirm a foreign or rejected pose or active journey',async()=>{
 const {store,writes}=await fixture();
 assert.equal(await confirmSettlementExit(store,'latchford'),false);
 assert.equal(await confirmSettlementExit(store,'burrow',[NaN,0,0]),false);
 assert.equal(await confirmSettlementExit(store,'burrow',[999,0,0]),false);
 assert.equal(writes.length,0,'invalid pose must not initialize or reset the saved hub');
 assert.equal(await confirmSettlementExit(store,'burrow'),true);
 const run=freshOvergrownExpedition(42,'active');run.mode='paused';
 const write=store.checkpoint(run);await turn();assert.equal(writes.length,1);writes[0].resolve();await write;
 assert.equal(await confirmSettlementExit(store,'burrow'),false);
});

function earnedMillmereProfile(){
 const initial=emptyExpeditionProfile();
 initial.world={...P.freshWorld(),at:'millmere',completed:['WAY-01','WAY-02','WAY-03'],gameDays:7,visited:['burrow','latchford','reedbank','millmere']};
 initial.riverArrival={runId:'earned-river',report:{direction:'reedbank-to-millmere',waterMark:{datum:'staged-channel',surfaceY:0},passengers:['MADGER'],berth:{courseId:W.id,x:W.berthX,distance:W.berthStart,dwellTicks:W.dwellTicks}}};
 return initial;
}
test('Millmere departure awaits public notices quest and exact final pose, including cold recovery',async()=>{
 const {store,writes,durable}=await fixture(earnedMillmereProfile());
 assert(P.millmereEligible(store.getSnapshot().profile));
 const reply=store.interactMillmere('public-records',[-8,-6,1.2]);assert.equal(reply.stage,1);
 const position=[-8,-5.95,1.2];assert(P.millmerePositionAllowed(position));let done=false;
 const departure=confirmSettlementExit(store,'millmere',position).then(ok=>{done=true;return ok;});
 await turn();assert.equal(done,false);assert.equal(writes.length,1);
 writes[0].resolve();await turn();assert.equal(done,false);assert.equal(writes.length,2);
 writes[1].resolve();assert.equal(await departure,true);
 const cold=createExpeditionStore({getItem:async()=>JSON.stringify(durable.at(-1)),setItem:async()=>{throw Error('unexpected write');}});
 await cold.init();const p=cold.getSnapshot().profile;
 assert(P.millmereEligible(p));assert.equal(JSON.stringify(p.world.settlements.millmere.position),JSON.stringify(position));assert.equal(p.world.settlements.millmere.stage,1);assert.equal(p.world.gameDays,7);
 store.dispose();cold.dispose();
});
test('Millmere completed visit returns to atlas only after the quest write, without a duplicate pose write',async()=>{
 const {store,writes,durable}=await fixture(earnedMillmereProfile());
 assert.equal(store.interactMillmere('public-records',[-8,-6,1.2]).stage,1);
 await turn();writes[0].resolve();await store.flush();
 const position=[0,-7,1.2],reply=store.interactMillmere('departure',position);
 assert.equal(reply.stage,2);assert.equal(reply.open,'map');let done=false;
 const departure=confirmSettlementExit(store,'millmere',position).then(ok=>{done=true;return ok;});
 await turn();assert.equal(done,false);assert.equal(writes.length,2);
 writes[1].resolve();assert.equal(await departure,true);
 assert.equal(writes.length,2);assert.equal(durable.at(-1).world.settlements.millmere.stage,2);
 assert.equal(JSON.stringify(durable.at(-1).world.settlements.millmere.position),JSON.stringify(position));
 assert.equal(durable.at(-1).world.gameDays,7);store.dispose();
});
test('Millmere loading return and restricted or unearned departure fail closed',async()=>{
 const {store,writes}=await fixture(earnedMillmereProfile());
 assert.equal(await confirmSettlementExit(store,'millmere'),true);
 assert.equal(await confirmSettlementExit(store,'millmere',[8,-5,1.2]),false);
 assert.equal(await confirmSettlementExit(store,'millmere',[-8,-6,0]),false);
 assert.equal(writes.length,0);
 const initial=earnedMillmereProfile();delete initial.riverArrival;
 const unearned=await fixture(initial);
 assert.equal(await confirmSettlementExit(unearned.store,'millmere'),false);
 assert.equal(await confirmSettlementExit(unearned.store,'millmere',[-8,-6,1.2]),false);
 assert.equal(unearned.writes.length,0);store.dispose();unearned.store.dispose();
});
test('Millmere failed final departure save retains position until acknowledged retry',async()=>{
 const {store,writes,durable}=await fixture(earnedMillmereProfile());const position=[-8,-6,1.2];
 const departure=confirmSettlementExit(store,'millmere',position);
 await turn();assert.equal(writes.length,1);writes[0].reject(Error('disk full'));
 assert.equal(await departure,false);assert.equal(await confirmSettlementExit(store,'millmere'),false);
 const retry=store.retry();await turn();writes[1].resolve();await retry;
 assert.equal(await confirmSettlementExit(store,'millmere',position),true);
 assert.equal(JSON.stringify(durable.at(-1).world.settlements.millmere.position),JSON.stringify(position));assert.equal(writes.length,2);store.dispose();
});

test('free road checkpoint owns the run and course through cold recovery and once-only banking',async()=>{
 const run={...freshOvergrownExpedition(17,'owned-free'),mode:'running',tick:240,distance:18,coins:4};
 let raw=JSON.stringify({...emptyExpeditionProfile(),checkpoint:run}),writes=0;
 const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
 let store=createExpeditionStore(storage);await store.init();
 const original=store.getSnapshot().profile;
 assert.equal(original.checkpoint.id,run.id);
 for(const patch of [{id:'foreign'},{seed:18},{board:undefined},{courseRevision:1}]){
   const foreign={...run,...patch,tick:241,distance:19};
   const winner={...foreign,mode:'won',finished:true,distance:1080};
   assert.equal(P.bankExpedition(original,winner),original);
   await store.finish(winner);await store.checkpoint(foreign);await store.flush();
   assert.equal(store.getSnapshot().profile,original);
   assert.equal(writes,0);
 }
 await store.checkpoint({...run,mode:'paused',lane:1});
 await store.checkpoint({...run,tick:241,distance:19,coins:5});
 assert.equal(writes,2);store.dispose();store=createExpeditionStore(storage);await store.init();
 assert.equal(store.getSnapshot().profile.checkpoint.tick,241);
 assert.equal(store.getSnapshot().profile.checkpoint.seed,17);
 assert.equal(store.getSnapshot().profile.checkpoint.courseRevision,2);
 const winner={...run,tick:242,mode:'won',finished:true,distance:1080,coins:5};
 await store.finish(winner);await store.finish(winner);await store.flush();
 const result=JSON.parse(raw);
 assert.equal(result.checkpoint,null);assert.equal(result.runs,1);assert.equal(result.coins,5);
 assert.equal(writes,3);
 await store.checkpoint({...freshOvergrownExpedition(18,'next-free'),mode:'running'});
 assert.equal(JSON.parse(raw).checkpoint.id,'next-free');assert.equal(writes,4);
 store.dispose();
});

test('a held free-road write cannot be replaced or rewarded by a delayed foreign callback',async()=>{
 const run={...freshOvergrownExpedition(17,'owned-held'),mode:'running',tick:240,distance:18};
 let raw=JSON.stringify({...emptyExpeditionProfile(),checkpoint:run}),writes=0,release,hold=true;
 const store=createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{
   writes++;if(hold)await new Promise(resolve=>{release=resolve;});raw=value;
 }});
 await store.init();
 const current=store.checkpoint({...run,tick:241,distance:19});
 await turn();assert.equal(writes,1);
 const delayed=store.checkpoint({...run,id:'delayed',tick:242});
 const finish=store.finish({...run,id:'delayed',tick:243,mode:'won',finished:true,distance:1080});
 hold=false;release();await Promise.all([current,delayed,finish]);await store.flush();
 const saved=JSON.parse(raw);
 assert.equal(writes,1);assert.equal(saved.checkpoint.id,run.id);assert.equal(saved.checkpoint.tick,241);
 assert.equal(saved.runs,0);assert.equal(saved.completedIds.length,0);store.dispose();
});

test('legacy untagged course revision one remains compatible with its historical missing tag',async()=>{
 let raw=null,writes=0;
 const store=createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}});
 await store.init();
 const run={...freshOvergrownExpedition(17,'legacy-free'),courseRevision:undefined,mode:'running',tick:240,distance:18};
 await store.checkpoint(run);
 await store.checkpoint({...run,courseRevision:1,tick:241});
 assert.equal(writes,2);assert.equal(JSON.parse(raw).checkpoint.courseRevision,1);
 await store.checkpoint({...run,courseRevision:2,tick:242});
 assert.equal(writes,2);assert.equal(JSON.parse(raw).checkpoint.tick,241);store.dispose();
});

test('road recovery acknowledgement belongs to the exact full profile and deduplicates lifecycle saves', async()=>{
 const run={...freshOvergrownExpedition(17,'road-ack'),mode:'paused',tick:240,distance:18};
 const {store,writes,durable}=await fixture();
 const first=store.checkpoint(run),second=store.checkpoint({...run});
 let exited=false;const boundary=P.confirmRoadExit(store,second,()=>run).then(value=>{exited=value;return value;});
 await turn();assert.equal(writes.length,1);assert.equal(exited,false);
 writes[0].resolve();assert.equal(await first,true);assert.equal(await boundary,true);
 assert.equal(await store.checkpoint({...run}),true);assert.equal(writes.length,1);
 assert.equal(JSON.stringify(durable.at(-1).checkpoint),JSON.stringify(run));
 const changed={...run,tick:241,distance:19};
 const third=store.checkpoint(changed);await turn();writes[1].reject(Error('disk full'));
 assert.equal(await third,false);assert.equal(await P.confirmRoadExit(store,Promise.resolve(false),()=>changed),false);
 const retry=store.checkpoint(changed);await turn();writes[2].resolve();assert.equal(await retry,true);
 assert.equal(await P.confirmRoadExit(store,Promise.resolve(true),()=>changed),true);
 assert.equal(await store.checkpoint({...changed,id:'foreign'}),false);
 assert.equal(await store.checkpoint(run),false);assert.equal(writes.length,3);store.dispose();
});

test('road exit rejects stale or rejected checkpoints even after unrelated successful persistence',async()=>{
 const run={...freshOvergrownExpedition(17,'road-exit'),mode:'paused',tick:240,distance:18};
 const {store,writes}=await fixture();
 const saved=store.checkpoint(run);await turn();writes[0].resolve();assert.equal(await saved,true);
 const newer={...run,tick:241,distance:19};let active=run;
 const old=store.checkpoint(run);
 const boundary=P.confirmRoadExit(store,old,()=>active);
 const update=store.checkpoint(newer);active=newer;
 await turn();writes[1].resolve();await update;assert.equal(await boundary,false);
 const foreign={...newer,id:'foreign'};
 assert.equal(await P.confirmRoadExit(store,store.checkpoint(foreign),()=>foreign),false);
 // A terminal result must actually be banked; lobby departure has no run to save.
 const terminal={...newer,finished:true,mode:'won',distance:1080};
 assert.equal(await P.confirmRoadExit(store,Promise.resolve(true),()=>terminal),false);
 const finish=store.finish(terminal);await turn();writes[2].resolve();await finish;
 assert.equal(await P.confirmRoadExit(store,Promise.resolve(true),()=>terminal),true);
 assert.equal(await P.confirmRoadExit(store,Promise.resolve(true),()=>freshOvergrownExpedition(17,'lobby')),true);
 store.dispose();
});

test('cold-loaded road recovery needs a fresh exact acknowledgement before hosted exit',async()=>{
 const run={...freshOvergrownExpedition(17,'road-cold'),mode:'paused',tick:240,distance:18};
 const initial={...emptyExpeditionProfile(),checkpoint:run};
 const {store,writes}=await fixture(initial);
 const restored=store.getSnapshot().profile.checkpoint;
 const first=store.checkpoint(restored);
 const boundary=P.confirmRoadExit(store,first,()=>restored);
 await turn();assert.equal(writes.length,1);
 writes[0].resolve();assert.equal(await boundary,true);
 store.dispose();
});

for(const [place,method,position] of [
 ['burrow','saveHubPosition',[0,-8.95,0]],
 ['latchford','saveLatchfordPosition',[-120,-11.05,0]],
 ['reedbank','saveReedbankPosition',[-120,-7.95,2.4]],
 ['millmere','saveMillmerePosition',[-8,-5.95,1.2]],
]){
 test(place+' failed pose receipt cannot be replaced by a later unrelated successful save',async()=>{
  const initial=place==='millmere'?earnedMillmereProfile():emptyExpeditionProfile();
  if(place!=='millmere'){
   const index=['burrow','latchford','reedbank'].indexOf(place);
   initial.world={...P.freshWorld(),at:place,completed:['WAY-01','WAY-02'].slice(0,index),visited:['burrow','latchford','reedbank'].slice(0,index+1),gameDays:[0,3,5][index]};
  }
  const {store,writes,durable}=await fixture(initial);
  const departure=confirmSettlementExit(store,place,position);
  await turn();assert.equal(writes.length,1);
  const duplicate=store[method](position);
  const other=store.preferences({music:false});
  writes[0].reject(Error('pose write failed'));await turn();
  assert.equal(await duplicate,false);assert.equal(writes.length,2);
  writes[1].resolve();await other;
  assert.equal(await departure,false);
  assert.equal(store.getSnapshot().error,null);
  assert.equal(await confirmSettlementExit(store,place,position),true);
  assert.equal(writes.length,2,'retry reuses the matching durable receipt');
  const cold=createExpeditionStore({getItem:async()=>JSON.stringify(durable.at(-1)),setItem:async(_key,value)=>{durable.push(JSON.parse(value));}});
  await cold.init();const count=durable.length;
  assert.equal(await confirmSettlementExit(cold,place,position),true);
  assert.equal(durable.length,count+1,'cold pose obtains a fresh receipt');
  cold.dispose();store.dispose();
 });
}


// Fresh simulations always emit a uint32 seed and versioned string identity.
// A bad first sample must not produce a write that cannot recover cold.
const invalidLiveRoadIdentity=[
 ...['',null,undefined,7,'x'.repeat(101)].map(id=>({id})),
 ...[-1,.5,NaN,Infinity,2**32,Number.MAX_SAFE_INTEGER,'17',null,undefined].map(seed=>({seed})),
 ...[0,2,undefined].map(version=>({version})),
 ...[-1,.5,NaN,Infinity].map(tick=>({tick})),
];
test('malformed first free-road sample cannot save or bank unrecoverable progress',async()=>{
 for(const create of [load('core').freshExpedition,freshOvergrownExpedition]){
  let raw=JSON.stringify(emptyExpeditionProfile()),writes=0;
  const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
  let store=createExpeditionStore(storage);await store.init();
  const run={...create(0xffffffff,'valid-road'),mode:'paused'},before=store.getSnapshot(),original=raw;
  for(const patch of invalidLiveRoadIdentity){
   const invalid={...run,...patch};
   assert.equal(await store.checkpoint(invalid),false);
   await store.finish({...invalid,finished:true,mode:'won',distance:1080});
   assert.equal(store.getSnapshot(),before);assert.equal(raw,original);assert.equal(writes,0);
  }
  assert.equal(await store.checkpoint(run),true);
  assert.equal(writes,1);store.dispose();
  store=createExpeditionStore(storage);await store.init();
  const recovered=store.getSnapshot().profile.checkpoint;
  assert.equal(recovered.id,run.id);assert.equal(recovered.seed,run.seed);
  store.dispose();
 }
});

test('outward transit and historical reverse travel reject invalid initial identities before intent or checkpoint writes',async()=>{
 for(const [routeId,from,to,board] of [
  ['WAY-02','latchford','reedbank',{id:'way02-raised-causeway',revision:1}],
  ['WAY-04','latchford','millmere',{id:'way04-canal-service-road',revision:1}],
  ['WAY-02','reedbank','latchford',undefined],
 ]){
  const world={...P.freshWorld(),at:from,visited:['burrow',from],completed:['WAY-01'],gameDays:2};
  let raw=JSON.stringify({...emptyExpeditionProfile(),world}),writes=0;
  const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
  let store=createExpeditionStore(storage);await store.init();
  const run={...freshOvergrownExpedition(0,'valid-transit'),mode:'countdown',...(board?{transitBoard:board}:{})};
  const before=store.getSnapshot(),original=raw;
  for(const patch of invalidLiveRoadIdentity){
   assert.equal(store.depart({...run,...patch},routeId),false);
   assert.equal(store.getSnapshot(),before);assert.equal(writes,0);assert.equal(raw,original);
  }
  assert.equal(store.depart(run,routeId),true);await store.flush();
  assert.equal(writes,1);store.dispose();
  store=createExpeditionStore(storage);await store.init();
  const p=store.getSnapshot().profile;
  assert.equal(p.world.journey.runId,run.id);assert.equal(p.world.journey.to,to);
  assert.equal(p.checkpoint.id,run.id);assert.equal(p.checkpoint.seed,0);
  assert.deepEqual(JSON.parse(JSON.stringify(p.checkpoint.transitBoard??null)),board??null);
  assert.equal(p.world.gameDays,2);store.dispose();
 }
});

test('direct road intent construction requires a bounded string run identity',()=>{
 const world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01']};
 const board={id:'way02-raised-causeway',revision:1};
 for(const id of [7,{},[],null,undefined,'','x'.repeat(101)])assert.equal(P.beginJourney(world,'WAY-02',id,board),null);
 assert.equal(P.beginJourney(world,'WAY-02','x'.repeat(100),board).journey.runId.length,100);
});

test('road receipts reject mandatory cold-restore field failures without replacing earned progress',async()=>{
 const invalid=[
  ...[-1,1080,1081,NaN,Infinity,'20',null,undefined].map(distance=>({distance})),
  ...[0,4,-1,1.5,NaN,'2',null,undefined].map(hp=>({hp})),
  ...[-2,2,.5,NaN,'0',null,undefined].map(lane=>({lane})),
  ...['ready','won','lost','unknown',null,undefined].map(mode=>({mode})),
  ...['unknown',null,undefined].map(route=>({route})),
  {finished:true},
 ];
 for(const [create,transit] of [[load('core').freshExpedition,undefined],[freshOvergrownExpedition,undefined],
  [freshOvergrownExpedition,{id:'way02-raised-causeway',revision:1}],
  [freshOvergrownExpedition,{id:'way04-canal-service-road',revision:1}]]){
  const tagged=Boolean(transit),routeId=transit?.id==='way04-canal-service-road'?'WAY-04':'WAY-02';
  const world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2};
  let raw=JSON.stringify({...emptyExpeditionProfile(),...(tagged?{world}:{})}),writes=0;
  const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
  let store=createExpeditionStore(storage);await store.init();
  const run={...create(17,'recoverable-road'),...(tagged?{transitBoard:transit}:{}),mode:'countdown'};
  const initial=store.getSnapshot(),initialRaw=raw;
  for(const patch of invalid){
   const broken={...run,...patch};
   assert.equal(P.sanitizeExpedition(broken),null);
   assert.equal(await store.checkpoint(broken),false);
   if(tagged)assert.equal(store.depart(broken,routeId),false);
   assert.equal(store.getSnapshot(),initial);assert.equal(raw,initialRaw);assert.equal(writes,0);
  }
  if(tagged){assert.equal(store.depart(run,routeId),true);await store.flush();}
  else assert.equal(await store.checkpoint(run),true);
  const earned={...run,mode:'paused',distance:20,tick:100,coins:2};
  assert.equal(await store.checkpoint(earned),true);
  const previous=store.getSnapshot(),previousRaw=raw,previousWrites=writes;
  for(const patch of invalid){
   const broken={...earned,tick:101,...patch};
   assert.equal(P.sanitizeExpedition(broken),null);
   assert.equal(await store.checkpoint(broken),false);
   assert.equal(store.getSnapshot(),previous);assert.equal(raw,previousRaw);assert.equal(writes,previousWrites);
  }
  store.dispose();store=createExpeditionStore(storage);await store.init();
  const recovered=store.getSnapshot().profile;
  assert.equal(recovered.checkpoint.id,earned.id);assert.equal(recovered.checkpoint.distance,20);
  assert.equal(recovered.checkpoint.tick,100);assert.equal(recovered.checkpoint.coins,2);
  if(tagged){assert.equal(recovered.world.journey.runId,earned.id);assert.equal(recovered.world.gameDays,2);}
  store.dispose();
 }
});

test('road receipts preserve recoverable legacy branches, fork choices and action-earned chambers',async()=>{
 const core=load('core'),course=load('transit-boards').buildExpeditionCourse;
 const classic={...core.freshExpedition(17,'legacy-branch'),mode:'paused',distance:200,route:'hollow',routeStart:180,routeEnd:270,routeSide:-1,tick:100};
 const first={...freshOvergrownExpedition(17,'first-fork'),mode:'fork',distance:140,forkStage:1,tick:100};
 const chosen={...first,id:'major-branch',mode:'paused',distance:200,majorPath:'rootway',route:'rootway',routeStart:140,routeEnd:450,routeSide:-1};
 const second={...chosen,id:'second-fork',mode:'fork',distance:455,forkStage:2,route:'main'};
 const sub={...second,id:'sub-branch',mode:'paused',distance:600,subPath:'root-arch',route:'root-arch',routeStart:455,routeEnd:900,routeSide:0};
 const scenarios=[
  [classic,[{routeStart:181},{routeEnd:271},{routeSide:0},{distance:178},{distance:270}]],
  [first,[{distance:138},{route:'rootway'},{mode:'paused'}]],
  [chosen,[{majorPath:'deep'},{routeSide:1},{routeEnd:451},{forkStage:0}]],
  [second,[{distance:453},{mode:'paused'},{route:'root-arch'}]],
  [sub,[{subPath:'gearworks'},{majorPath:'ridge'},{routeStart:456},{routeSide:1},{distance:453}]],
 ];
 for(const chamber of core.CHAMBERS){
  const major=core.MAJOR_FORKS.find(m=>core.SUB_FORKS[m.id].some(s=>s.id===chamber.route));
  const choice=core.SUB_FORKS[major.id].find(s=>s.id===chamber.route);
  const run={...sub,id:'chamber-'+chamber.id,mode:'chamber',distance:chamber.d,majorPath:major.id,subPath:choice.id,
   route:choice.id,routeSide:choice.side,chamber:chamber.id};
  const door=course(run).find(i=>i.kind==='chamber-door'&&i.route===chamber.route&&i.d===chamber.d);
  assert.ok(door,'the deterministic course must contain the chamber door');
  run.used=[door.id];
  scenarios.push([run,[{used:[]},{secrets:[chamber.id]},{distance:chamber.d+2},{chamber:'unknown'}]]);
 }
 for(const [run,patches] of scenarios){
  let raw=JSON.stringify(emptyExpeditionProfile()),writes=0;
  const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
  let store=createExpeditionStore(storage);await store.init();
  const clean=store.getSnapshot(),initialRaw=raw;
  assert.ok(P.sanitizeExpedition(run),'fixture must be cold-recoverable');
  for(const patch of patches){
   const broken={...run,...patch};
   assert.equal(P.sanitizeExpedition(broken),null);
   assert.equal(await store.checkpoint(broken),false);
   assert.equal(store.getSnapshot(),clean);assert.equal(raw,initialRaw);assert.equal(writes,0);
  }
  assert.equal(await store.checkpoint(run),true);
  const earned=store.getSnapshot(),earnedRaw=raw;
  for(const patch of patches){
   const broken={...run,...patch,tick:101};
   assert.equal(await store.checkpoint(broken),false);
   assert.equal(store.getSnapshot(),earned);assert.equal(raw,earnedRaw);assert.equal(writes,1);
  }
  store.dispose();store=createExpeditionStore(storage);await store.init();
  const restored=store.getSnapshot().profile.checkpoint;
  assert.equal(restored.id,run.id);assert.equal(restored.tick,100);assert.equal(restored.distance,run.distance);
  assert.equal(restored.route,run.route);assert.equal(restored.mode,run.mode);
  store.dispose();
 }
});


test('malformed live road rewards cannot replace earned checkpoints or bank a damaged wallet',async()=>{
 const invalid=[
  ...['score','coins','gems','hits'].flatMap(key=>[-1,.5,NaN,Infinity,'3',null,undefined,Number.MAX_SAFE_INTEGER].map(value=>({[key]:value}))),
  {score:100000001},{coins:5001},{gems:1001},{hits:1001},
  ...[null,undefined,'hollow',['unknown'],[1],[null],new Array(1)].map(secrets=>({secrets})),
  ...[-1,.5,NaN,Infinity,'3',101,undefined].map(snow=>({heroShards:{snow,gorilla:0,bot:0}})),
  {heroShards:null},{heroShards:'bad'},{heroUnlocked:{snow:'true',gorilla:false,bot:false}},
  {heroUnlocked:null},{heroUnlocked:{}},
 ];
 for(const [create,transit] of [[load('core').freshExpedition,undefined],[freshOvergrownExpedition,undefined],
  [freshOvergrownExpedition,{id:'way02-raised-causeway',revision:1}],
  [freshOvergrownExpedition,{id:'way04-canal-service-road',revision:1}]]){
  const world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2};
  const routeId=transit?.id==='way04-canal-service-road'?'WAY-04':'WAY-02';
  let raw=JSON.stringify({...emptyExpeditionProfile(),coins:100,gems:9,best:140,...(transit?{world}:{})}),writes=0;
  const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;writes++;}};
  let store=createExpeditionStore(storage);await store.init();
  const run={...create(17,'reward-road'),...(transit?{transitBoard:transit}:{}),mode:'countdown'};
  const initial=store.getSnapshot(),original=raw;
  for(const patch of invalid){
   const broken={...run,...patch};
   assert.equal(await store.checkpoint(broken),false);
   if(transit)assert.equal(store.depart(broken,routeId),false);
   await store.finish({...broken,finished:true,mode:'won',distance:1080});
   assert.equal(store.getSnapshot(),initial);assert.equal(raw,original);assert.equal(writes,0);
  }
  if(transit){assert.equal(store.depart(run,routeId),true);await store.flush();}
  else assert.equal(await store.checkpoint(run),true);
  const earned={...run,mode:'paused',distance:20,tick:100,score:120,coins:4,gems:2,hits:1,secrets:['hollow']};
  assert.equal(await store.checkpoint(earned),true);
  const previous=store.getSnapshot(),previousRaw=raw,previousWrites=writes;
  for(const patch of invalid){
   const broken={...earned,tick:101,...patch};
   assert.equal(await store.checkpoint(broken),false);
   await store.finish({...broken,finished:true,mode:'won',distance:1080});
   assert.equal(store.getSnapshot(),previous);assert.equal(raw,previousRaw);assert.equal(writes,previousWrites);
  }
  const terminal={...earned,tick:101,finished:true,mode:'won',distance:1080};
  for(const distance of [-1,1081,NaN,Infinity,'20',null,undefined]){
   await store.finish({...terminal,distance});
   assert.equal(store.getSnapshot(),previous);assert.equal(raw,previousRaw);assert.equal(writes,previousWrites);
  }
  for(const date of ['not-a-date',null,0])assert.equal(P.bankExpedition(previous.profile,terminal,date),previous.profile);
  store.dispose();store=createExpeditionStore(storage);await store.init();
  const recovered=store.getSnapshot().profile.checkpoint;
  assert.equal(recovered.score,120);assert.equal(recovered.coins,4);assert.equal(recovered.gems,2);
  assert.equal(recovered.hits,1);assert.equal(recovered.secrets.join(','),'hollow');
  await store.finish(terminal);await store.finish(terminal);await store.flush();
  assert.equal(writes,previousWrites+1);
  store.dispose();store=createExpeditionStore(storage);await store.init();
  const saved=store.getSnapshot().profile;
  assert.equal(saved.runs,1);assert.equal(saved.best,140);assert.equal(saved.gems,11);
  assert.equal(saved.coins,100+(run.board==='overgrown'?4:0));
  assert.equal(saved.checkpoint,null);assert.equal(saved.history[0].score,120);
  assert.equal(saved.history[0].secrets.join(','),'hollow');
  assert.equal(saved.completedIds.filter(id=>id===run.id).length,1);
  if(transit){assert.equal(saved.world.at,transit.id==='way04-canal-service-road'?'millmere':'reedbank');assert.equal(saved.world.gameDays,5);}
  store.dispose();
 }
});

test('a failed workshop purchase reports its own missing receipt and retries without charging twice', async () => {
  const { store, writes, durable } = await fixture();
  let done = false;
  const purchase = store.buy('armor').then(value => { done = true; return value; });
  await turn();
  assert.equal(done, false);
  assert.equal(writes.length, 1);
  writes[0].reject(new Error('disk full'));
  assert.equal(await purchase, false);
  assert.equal(store.getSnapshot().profile.coins, 82);
  assert.equal(store.getSnapshot().profile.upgrades.armor, 1);
  assert.match(store.getSnapshot().error, /Retry saving/);
  assert.equal(await store.buy('armor'), false);
  assert.equal(writes.length, 1);
  const retry = store.retry();
  await turn();
  writes[1].resolve();
  await retry;
  assert.equal(durable[0].coins, 82);
  assert.equal(durable[0].upgrades.armor, 1);
  assert.equal(store.getSnapshot().error, null);
  store.dispose();
});

test('a later successful profile write cannot retroactively acknowledge a failed workshop receipt', async () => {
  const { store, writes, durable } = await fixture();
  const purchase = store.buy('armor'), later = store.preferences({ sound: false });
  await turn();
  assert.equal(writes.length, 1);
  writes[0].reject(new Error('failed receipt'));
  assert.equal(await purchase, false);
  await turn();
  assert.equal(writes.length, 2);
  writes[1].resolve();
  await later;
  assert.equal(durable[0].coins, 82);
  assert.equal(durable[0].settings.sound, false);
  assert.equal(store.getSnapshot().error, null);
  store.dispose();
});

test('an acknowledged workshop purchase remains acknowledged if a later preference write fails', async () => {
  const { store, writes, durable } = await fixture();
  const purchase = store.buy('armor'), later = store.preferences({ music: false });
  await turn();
  writes[0].resolve();
  assert.equal(await purchase, true);
  await turn();
  assert.equal(writes.length, 2);
  writes[1].reject(new Error('later failure'));
  await later;
  assert.equal(durable[0].upgrades.armor, 1);
  assert.equal(durable[0].coins, 82);
  assert.match(store.getSnapshot().error, /Retry saving/);
  store.dispose();
});

test('a rejected or not yet durable terminal result cannot open another road or settlement', () => {
  const { roadActivityReady } = load('profile');
  const profile = emptyExpeditionProfile();
  const run = {id:'finished-road', mode:'won', finished:true};
  const saved = {ready:true, saving:false, error:null, profile};
  assert.equal(roadActivityReady(saved,run),false,'an idle queue is not a bank receipt');
  assert.equal(roadActivityReady({...saved,profile:{...profile,completedIds:['other-road']}},run),false);
  const banked = {...saved,profile:{...profile,completedIds:[run.id]}};
  assert.equal(roadActivityReady({...banked,saving:true},run),false);
  assert.equal(roadActivityReady({...banked,error:'disk full'},run),false);
  assert.equal(roadActivityReady({...banked,ready:false},run),false);
  assert.equal(roadActivityReady(banked,run),true);
  assert.equal(roadActivityReady(banked,{...run,mode:'lost'}),true);
  assert.equal(roadActivityReady(banked,{...run,mode:'running'}),false);
  assert.equal(roadActivityReady({...banked,profile:{...banked.profile,checkpoint:{id:run.id}}},run),false);
  assert.equal(roadActivityReady({...banked,profile:{...banked.profile,world:{journey:{runId:run.id}}}},run),false);
  assert.equal(roadActivityReady({...banked,profile:{...banked.profile,riverJourney:{runId:'river'}}},run),false);
});
test('the ready lobby cannot replace a loaded but not yet mounted recovery point', () => {
  const { roadActivityReady } = load('profile');
  const profile = emptyExpeditionProfile();
  const run = {id:'lobby', mode:'ready', finished:false};
  const saved = {ready:true, saving:false, error:null, profile};
  assert.equal(roadActivityReady(saved,run),true);
  assert.equal(roadActivityReady({...saved,ready:false},run),false);
  assert.equal(roadActivityReady({...saved,saving:true},run),false);
  assert.equal(roadActivityReady({...saved,error:'load failed'},run),false);
  assert.equal(roadActivityReady({...saved,profile:{...profile,checkpoint:{id:'restored-road'}}},run),false);
  assert.equal(roadActivityReady({...saved,profile:{...profile,world:{journey:{runId:'restored-road'}}}},run),false);
  assert.equal(roadActivityReady({...saved,profile:{...profile,riverJourney:{runId:'restored-river'}}},run),false);
  for(const mode of ['countdown','running','paused','fork','chamber','upgrade','won','lost']){
    assert.equal(roadActivityReady(saved,{...run,mode}),false);
  }
});

test('road resume waits for the exact paused save and fails closed until retry',async()=>{
 const {store,writes}=await fixture();
 const run={...freshOvergrownExpedition(17,'road-resume'),mode:'paused',tick:240,distance:18};
 assert.equal(P.roadResumeReady(store.getSnapshot(),run),false);
 const first=store.checkpoint(run);await turn();
 assert.equal(P.roadResumeReady(store.getSnapshot(),run),false);
 writes[0].resolve();assert.equal(await first,true);
 assert.equal(P.roadResumeReady(store.getSnapshot(),run),true);
 const newer={...run,tick:241,distance:19};
 assert.equal(P.roadResumeReady(store.getSnapshot(),newer),false);
 const second=store.checkpoint(newer);await turn();
 assert.equal(P.roadResumeReady(store.getSnapshot(),newer),false);
 writes[1].reject(Error('pause write failed'));assert.equal(await second,false);
 assert.equal(P.roadResumeReady(store.getSnapshot(),newer),false);
 const retry=store.retry();await turn();
 assert.equal(P.roadResumeReady(store.getSnapshot(),newer),false);
 writes[2].resolve();await retry;
 assert.equal(P.roadResumeReady(store.getSnapshot(),newer),true);
 assert.equal(P.roadResumeReady(store.getSnapshot(),run),false);
 assert.equal(P.roadResumeReady(store.getSnapshot(),{...newer,id:'other-run'}),false);
 store.dispose();
});
test('a normalized cold recovery can resume without rewriting the loaded checkpoint',async()=>{
 const run={...freshOvergrownExpedition(17,'resume-cold'),mode:'paused',tick:240,distance:18};
 const {store,writes}=await fixture({...emptyExpeditionProfile(),checkpoint:run});
 const restored=store.getSnapshot().profile.checkpoint;
 assert.ok(restored);
 const saved=store.getSnapshot();
 assert.equal(P.roadResumeReady(saved,restored),true);
 assert.equal(P.roadResumeReady({...saved,ready:false},restored),false);
 assert.equal(P.roadResumeReady({...saved,profile:{...saved.profile,riverJourney:{runId:'river'}}},restored),false);
 assert.equal(P.roadResumeReady(saved,{...restored,mode:'running'}),false);
 assert.equal(P.roadResumeReady(saved,{...restored,finished:true}),false);
 assert.equal(writes.length,0);
 store.dispose();
});

test('each road decision requires its own exact durable checkpoint',()=>{
 const run=freshOvergrownExpedition(17,'decision'),base=emptyExpeditionProfile();
 for(const mode of ['fork','chamber','upgrade']){
  const sample={...run,mode},saved={ready:true,saving:false,error:null,profile:{...base,checkpoint:sample}};
  assert.equal(P.roadDecisionReady(saved,sample,mode),true);
  for(const v of [{...saved,ready:false},{...saved,saving:true},{...saved,error:'disk'},
    {...saved,profile:{...base}},{...saved,profile:{...saved.profile,riverJourney:{runId:'river'}}},
    {...saved,profile:{...base,checkpoint:{...sample,tick:sample.tick+1}}}])
   assert.equal(P.roadDecisionReady(v,sample,mode),false);
  for(const v of [{...sample,id:'other'},{...sample,mode:'running'},{...sample,finished:true},{...sample,score:sample.score+1}])
   assert.equal(P.roadDecisionReady(saved,v,mode),false);
  assert.equal(P.roadDecisionReady(saved,sample,'paused'),false);
 }
});
test('a fork cannot be chosen until its recovery point is saved, including retry and cold load',async()=>{
 const {store,writes,durable}=await fixture();
 const run={...freshOvergrownExpedition(17,'decision-fork'),mode:'fork',distance:140,forkStage:1,tick:100};
 const ready=()=>P.roadDecisionReady(store.getSnapshot(),run,'fork');
 assert.equal(ready(),false);
 const first=store.checkpoint(run);await turn();assert.equal(ready(),false);
 writes[0].reject(Error('disk'));assert.equal(await first,false);assert.equal(ready(),false);
 const retry=store.checkpoint(run);await turn();assert.equal(ready(),false);
 writes[1].resolve();assert.equal(await retry,true);assert.equal(ready(),true);
 const cold=await fixture(durable[0]);const restored=cold.store.getSnapshot().profile.checkpoint;
 assert.ok(restored);assert.equal(P.roadDecisionReady(cold.store.getSnapshot(),restored,'fork'),true);
 assert.equal(cold.writes.length,0);cold.store.dispose();store.dispose();
});

test('post-choice simulation waits for the exact acknowledged decision',()=>{
 for(const id of ['fork','chamber','upgrade']){
  const run={...freshOvergrownExpedition(17,id),mode:'running',tick:100,score:900};
  const expected=JSON.stringify(run),saved={ready:true,saving:false,error:null,profile:{...emptyExpeditionProfile(),checkpoint:{...run}}};
  const check=(want,s=saved,r=run,a=true,e=expected)=>assert.equal(P.roadDecisionContinuation(s,r,e,a),want);
  check('release');check('hold',saved,run,null);check('hold',{...saved,saving:true});check('hold',{...saved,saving:true},run,null);
  check('reject',saved,run,false);check('reject',{...saved,ready:false});check('reject',{...saved,error:'disk'});
  check('reject',{...saved,error:'disk'},run,null);check('reject',{...saved,profile:{...saved.profile,riverJourney:{}}});
  check('reject',{...saved,profile:{...saved.profile,checkpoint:null}});
  check('reject',{...saved,profile:{...saved.profile,checkpoint:{...run,score:899}}});
  check('reject',saved,{...run,tick:101});check('reject',saved,{...run,mode:'paused'});
  check('reject',saved,{...run,finished:true});check('reject',saved,{...run,id:'other'});
  check('reject',saved,run,true,'different');check('hold',{...saved,profile:{checkpoint:null}},run,null);
 }
});

test('initial road countdown waits for its exact departure receipt',()=>{
 for(const tag of ['free','WAY-01','WAY-02','WAY-04']){
  const run={...freshOvergrownExpedition(17,'departure-'+tag),mode:'countdown'};
  const expected=JSON.stringify(run),saved={ready:true,saving:false,error:null,profile:{...emptyExpeditionProfile(),checkpoint:{...run}}};
  const check=(want,s=saved,r=run,a=true,e=expected,m='countdown')=>assert.equal(P.roadDecisionContinuation(s,r,e,a,m),want);
  check('release');check('hold',saved,run,null);check('hold',{...saved,saving:true});check('hold',{...saved,saving:true},run,null);
  check('reject',saved,run,false);check('reject',{...saved,ready:false});check('reject',{...saved,error:'disk'});
  check('reject',{...saved,error:'disk'},run,null);check('reject',{...saved,profile:{...saved.profile,riverJourney:{}}});
  check('reject',{...saved,profile:{...saved.profile,checkpoint:null}});
  check('reject',{...saved,profile:{...saved.profile,checkpoint:{...run,lane:1}}});
  check('reject',saved,{...run,tick:1});check('reject',saved,{...run,mode:'paused'});
  check('reject',saved,{...run,finished:true});check('reject',saved,{...run,id:'other'});
  check('reject',saved,run,true,'different');check('reject',saved,run,true,expected,'running');
  check('reject',saved,run,true,expected,'paused');
 }
});
test('free departure receipt coalesces exact writes and fails closed on rejection',async()=>{
 const {store,writes,durable}=await fixture();
 const run=freshOvergrownExpedition(17,'departure-receipt');load('core').begin(run);
 const expected=JSON.stringify(run),status=(ack)=>P.roadDecisionContinuation(store.getSnapshot(),run,expected,ack,'countdown');
 const first=store.checkpoint(run),same=store.checkpoint(run);
 await turn();assert.equal(writes.length,1);assert.equal(status(null),'hold');
 writes[0].reject(Error('disk'));assert.equal(await first,false);assert.equal(await same,false);assert.equal(status(false),'reject');
 const retry=store.checkpoint(run);await turn();assert.equal(writes.length,2);
 assert.match(store.getSnapshot().error,/Progress is in memory only/);
 // A pending retry does not clear the previous failure or authorize simulation.
 assert.equal(status(null),'reject');
 writes[1].resolve();assert.equal(await retry,true);assert.equal(status(true),'release');
 assert.deepEqual(durable[0].checkpoint,JSON.parse(expected));store.dispose();
});

/** A truncated storage value must never be mistaken for an absent save. */
for(const [label,raw] of [
 ['empty text',''],['whitespace','  '],['truncated JSON','{"version":1'],
 ['encoded null','null'],['encoded boolean','false'],['encoded scalar','0'],
 ['encoded array','[]'],['unsupported version','{"version":2}'],
 ['undefined adapter result',undefined],['boolean adapter result',false],
 ['numeric adapter result',0],['object adapter result',{version:1,coins:91}],
]){
 test('cold load preserves invalid record: '+label,async()=>{
  let disk=raw,reads=0,writes=0;
  const store=createExpeditionStore({
   getItem:async()=>{reads++;return disk;},
   setItem:async(_key,value)=>{writes++;disk=value;},
  });
  await store.init();
  assert.equal(store.getSnapshot().ready,false);
  assert.match(store.getSnapshot().error,/existing record has not been overwritten/);
  await store.preferences({sound:false});
  assert.equal(await store.buy('armor'),false);
  await store.retry();await store.flush();
  assert.equal(store.getSnapshot().ready,false);
  assert.equal(reads,2);assert.equal(writes,0);assert.equal(disk,raw);
  const restored={...emptyExpeditionProfile(),coins:91,runs:3};
  disk=JSON.stringify(restored);
  await store.retry();
  assert.equal(store.getSnapshot().ready,true);
  assert.equal(store.getSnapshot().error,null);
  assert.equal(store.getSnapshot().profile.coins,91);
  assert.equal(store.getSnapshot().profile.runs,3);
  assert.equal(writes,0,'retrying a repaired record does not rewrite it');
  await store.preferences({sound:false});await store.flush();
  assert.equal(writes,1);assert.equal(JSON.parse(disk).coins,91);
  assert.equal(JSON.parse(disk).runs,3);assert.equal(JSON.parse(disk).settings.sound,false);
  store.dispose();
 });
}
test('an explicitly absent key still permits fresh progress and a subsequent cold load',async()=>{
 let disk=null,writes=0;
 const storage={getItem:async()=>disk,setItem:async(_key,value)=>{writes++;disk=value;}};
 let store=createExpeditionStore(storage);await store.init();
 assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().error,null);
 assert.equal(writes,0);assert.equal(store.getSnapshot().profile.coins,0);
 await store.preferences({music:false});await store.flush();
 assert.equal(writes,1);store.dispose();
 store=createExpeditionStore(storage);await store.init();
 assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().profile.settings.music,false);
 assert.equal(writes,1);store.dispose();
});


test('chamber reward opt-in pauses through the real checkpoint boundary without weakening normal continuation',async()=>{
 const core=load('core'),course=load('transit-boards').buildExpeditionCourse;
 const src=fs.readFileSync(path.join(__dirname,'../src/app/expedition.tsx'),'utf8');
 const handler=src.split('\n').find(line=>line.startsWith(' const claimChamber='));
 assert.ok(handler);
 const code=ts.transpileModule(handler+'\nexports.claim=claimChamber;',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const chamber of core.CHAMBERS)for(const stay of [false,true])for(const choice of ['fragment','supplies']){
  const major=core.MAJOR_FORKS.find(m=>core.SUB_FORKS[m.id].some(s=>s.id===chamber.route));
  const sub=core.SUB_FORKS[major.id].find(s=>s.id===chamber.route);
  const run=core.freshOvergrownExpedition(23,'reward-'+chamber.id+'-'+stay+'-'+choice);
  Object.assign(run,{mode:'chamber',forkStage:2,majorPath:major.id,subPath:sub.id,route:sub.id,routeSide:sub.side,
   routeStart:455,routeEnd:900,distance:chamber.d,chamber:chamber.id,hp:1,tick:100});
  const door=course(run).find(i=>i.kind==='chamber-door'&&i.route===chamber.route&&i.d===chamber.d);
  assert.ok(door);run.used=[door.id];
  const {store,writes,durable}=await fixture();
  const first=store.checkpoint(run);await turn();writes[0].resolve();assert.equal(await first,true);
  let focused={current:false},normal=0,paused=0,events=0,receipt;
  const exports={};
  const checkpoint=()=>store.checkpoint(run);
  vm.runInNewContext(code,{exports,store,runRef:{current:run},focused,sceneRef:{current:{}},raf:{current:1},
   roadForegroundNow:()=>true,roadDecisionReady:P.roadDecisionReady,resolveChamber:core.resolveChamber,pauseAfterReward:stay,
   stopAndSave:()=>{paused++;core.pause(run);return receipt=checkpoint();},
   saveRoadBoundary:()=>{normal++;receipt=checkpoint();},onEvents:()=>events++});
  exports.claim(choice);assert.equal(run.mode,'chamber');assert.equal(events,0);
  focused.current=true;const before={distance:run.distance,time:run.time,coins:run.coins,gems:run.gems};
  exports.claim(choice);exports.claim(choice);
  assert.equal(events,1);assert.equal(normal,stay?0:1);assert.equal(paused,stay?1:0);
  assert.equal(run.mode,stay?'paused':'running');assert.equal(run.distance,before.distance);assert.equal(run.time,before.time);
  assert.equal(run.coins,before.coins+8);assert.equal(run.gems,before.gems+2);assert.ok(run.secrets.includes(chamber.id));
  await turn();assert.equal(writes.length,2);assert.equal(P.roadResumeReady(store.getSnapshot(),run),false);
  writes[1].resolve();assert.equal(await receipt,true);
  if(stay)assert.equal(P.roadResumeReady(store.getSnapshot(),run),true);
  const cold=await fixture(durable[1]);const restored=cold.store.getSnapshot().profile.checkpoint;
  assert.ok(restored);assert.equal(restored.mode,'paused');assert.equal(restored.coins,run.coins);assert.equal(restored.gems,run.gems);
  assert.equal(JSON.stringify(restored.heroShards),JSON.stringify(run.heroShards));assert.equal(restored.distance,before.distance);assert.equal(restored.time,before.time);
  assert.equal(P.roadResumeReady(cold.store.getSnapshot(),restored),true);
  cold.store.dispose();store.dispose();
 }
});

test('caravan transactions share the actual serialized profile owner and block competing activities', async()=>{
  const board=require('../src/game/expedition/caravan-board.mjs');
  const initial={...P.emptyExpeditionProfile(),coins:100,world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}};
  const {store,writes,durable}=await fixture(initial);
  const reserve=store.caravan.reserve('caravan-store-1',42);
  await turn();
  assert.equal(writes.length,1);
  assert.equal(store.getSnapshot().saving,true);
  const run=freshOvergrownExpedition(3,'competing-road');run.mode='running';
  assert.equal(await store.checkpoint(run),false);
  assert.equal(store.departRiver('competing-river',1),false);
  assert.equal(await store.finishGuidedPassage({}),false);
  assert.equal(await store.saveMillmerePosition([0,0,0]),false);
  assert.equal(await store.buy('armor'),false);
  await store.preferences({sound:false});
  assert.equal(writes.length,1);
  writes[0].resolve();assert.equal(await reserve,true);
  const first=JSON.parse(writes[0].value);
  assert.equal(first.caravanJourney.originDay,5);
  assert.equal(first.caravanJourney.record.runId,'caravan-store-1');
  assert.deepEqual(first.caravanJourney.record.checkpoint.actions,[]);
  store.dispose();
  let text=JSON.stringify(first),failAfterWrite=false,hold=null;
  const storage={getItem:async()=>text,setItem:async(k,v)=>{text=v;if(hold)await hold;if(failAfterWrite)throw Error('ack lost');}};
  const cold=P.createExpeditionStore(storage);await cold.init();
  assert.equal(cold.getSnapshot().ready,true);
  assert.equal(JSON.stringify(cold.getSnapshot().profile.caravanJourney),JSON.stringify(first.caravanJourney));
  const old=cold.getSnapshot().profile.caravanJourney.record;
  const next={runId:old.runId,checkpoint:board.chooseCaravan(old.checkpoint,'balanced').checkpoint};
  failAfterWrite=true;
  assert.equal(await cold.caravan.advance(old,next),'retry');
  assert(cold.getSnapshot().error);
  assert.equal(await cold.checkpoint(run),false);
  failAfterWrite=false;
  assert.equal(await cold.caravan.advance(old,next),'committed');
  assert.deepEqual(JSON.parse(text).caravanJourney.record.checkpoint.actions,['balanced']);
  const saved=cold.getSnapshot().profile.caravanJourney.record;
  const cancelled={runId:saved.runId,checkpoint:board.chooseCaravan(saved.checkpoint,'cancel').checkpoint};
  assert.equal(await cold.caravan.advance(saved,cancelled),'committed');
  let release;hold=new Promise(r=>{release=r;});
  const settle=cold.caravan.finish(saved.runId);
  await turn();
  assert.equal(cold.getSnapshot().saving,true);
  assert.equal(cold.getSnapshot().profile.caravanJourney,undefined);
  assert.equal(await cold.checkpoint(run),false,'terminal pending receipt still owns the profile');
  failAfterWrite=true;release();hold=null;
  assert.equal(await settle,false);
  assert.equal(await cold.checkpoint(run),false,'unacknowledged terminal record still owns the profile');
  failAfterWrite=false;
  assert.equal(await cold.caravan.finish(saved.runId),true);
  const final=JSON.parse(text);
  assert.equal(final.world.at,'millmere');assert.equal(final.world.gameDays,5);
  assert.equal(final.coins,100);assert.equal(final.completedIds.filter(x=>x===saved.runId).length,1);
  assert.equal(final.caravanReceipt.record.runId,saved.runId);
  cold.dispose();
  const reopened=P.createExpeditionStore(storage);await reopened.init();
  assert.equal(reopened.getSnapshot().ready,true);
  assert.equal(await reopened.caravan.finish(saved.runId),true);
  assert.equal(JSON.parse(text).completedIds.filter(x=>x===saved.runId).length,1);
  reopened.dispose();
});
test('malformed competing caravan load never replaces existing bytes',async()=>{
  const raw={...P.emptyExpeditionProfile(),world:{...P.freshWorld(),at:'millmere',visited:['burrow','millmere'],completed:['WAY-04'],gameDays:5},caravanJourney:{version:1,originDay:5,record:{runId:'bad',checkpoint:{}}}};
  let writes=0;const text=JSON.stringify(raw);
  const store=P.createExpeditionStore({getItem:async()=>text,setItem:async()=>{writes++;}});
  await store.init();
  assert.equal(store.getSnapshot().ready,false);assert(store.getSnapshot().error);
  assert.equal(await store.caravan.reserve('new',0),false);
  await store.preferences({sound:false});await store.retry();assert.equal(writes,0);
  store.dispose();
});

test('completed caravan survives cold store reentry and grants its actual arrival exactly once',async()=>{
  const board=require('../src/game/expedition/caravan-board.mjs');
  const original={...P.emptyExpeditionProfile(),coins:79,world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}};
  let text=JSON.stringify(original),writes=0;
  const storage={getItem:async()=>text,setItem:async(k,v)=>{text=v;writes++;}};
  let store=P.createExpeditionStore(storage);await store.init();
  assert.equal(await store.caravan.reserve('earned-caravan',42),true);
  const actions=['balanced','steady','inspect','measure-full','steady','shelter','measure-full','steady','reconcile'];
  for(const action of actions){
    const before=store.getSnapshot().profile.caravanJourney.record;
    const selected=board.chooseCaravan(before.checkpoint,action);assert(selected);
    const next={runId:before.runId,checkpoint:selected.checkpoint};
    assert.equal(await store.caravan.advance(before,next),'committed');
    const saved=JSON.parse(text);assert.equal(saved.world.at,'millmere');assert.equal(saved.world.gameDays,5);
    assert.equal(saved.world.visited.includes('ossara'),false);
    store.dispose();store=P.createExpeditionStore(storage);await store.init();
    assert.equal(store.getSnapshot().ready,true);
    assert.equal(JSON.stringify(store.getSnapshot().profile.caravanJourney.record),JSON.stringify(next));
  }
  assert.equal(board.inspectCaravan(store.getSnapshot().profile.caravanJourney.record.checkpoint).status,'complete');
  assert.equal(await store.caravan.finish('foreign-run'),false);
  assert.equal(await store.caravan.finish('earned-caravan'),true);
  const earned=JSON.parse(text);
  assert.equal(earned.world.at,'ossara');assert.equal(earned.world.gameDays,17);assert.equal(earned.coins,79);
  assert.equal(earned.world.completed.filter(x=>x==='WAY-08').length,1);
  assert.equal(earned.world.visited.filter(x=>x==='ossara').length,1);
  assert.equal(earned.completedIds.filter(x=>x==='earned-caravan').length,1);
  assert.equal(earned.caravanJourney,undefined);
  const count=writes;assert.equal(await store.caravan.finish('earned-caravan'),true);
  assert.equal(writes,count,'same acknowledged payload reuses its exact receipt');
  store.dispose();store=P.createExpeditionStore(storage);await store.init();
  assert.equal(store.getSnapshot().ready,true);
  assert.equal(await store.caravan.finish('earned-caravan'),true);
  assert.equal(JSON.stringify(JSON.parse(text).world),JSON.stringify(earned.world));
  assert.equal(JSON.parse(text).completedIds.filter(x=>x==='earned-caravan').length,1);
  store.dispose();
});

test('caravan journal unmount and cold reentry bind to the actual serialized profile owner',async()=>{
  const {openOwnedCaravanPanel}=require('../src/game/expedition/caravan-panel.mjs');
  const initial={...P.emptyExpeditionProfile(),coins:79,world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}};
  let text=JSON.stringify(initial),hold=null,failAfter=false,writes=0;
  const storage={getItem:async()=>text,setItem:async(k,v)=>{writes++;text=v;if(hold)await hold;if(failAfter)throw Error('ack lost');}};
  let store=P.createExpeditionStore(storage);await store.init();
  assert.equal(openOwnedCaravanPanel(store),null);
  assert.equal(await store.caravan.reserve('journal-owner',42),true);
  const first=openOwnedCaravanPanel(store);assert.ok(first);
  assert.equal(openOwnedCaravanPanel(store),null);
  let release;hold=new Promise(r=>{release=r;});
  const decision=first.choose(first.getSnapshot(),'balanced');await turn();
  assert.equal(store.getSnapshot().saving,true);
  first.dispose();assert.equal(openOwnedCaravanPanel(store),null);
  release();hold=null;assert.equal(await decision,false);
  assert.equal(first.getSnapshot().phase,'closed');
  assert.deepEqual(JSON.parse(text).caravanJourney.record.checkpoint.actions,['balanced']);
  store.dispose();store=P.createExpeditionStore(storage);await store.init();
  const second=openOwnedCaravanPanel(store);assert.ok(second);
  assert.equal(second.getSnapshot().board.step,1);
  assert.equal(await second.choose(second.getSnapshot(),'cancel'),true);
  failAfter=true;assert.equal(await second.finish(second.getSnapshot()),false);
  assert.equal(second.getSnapshot().phase,'settle-retry');
  assert.equal(openOwnedCaravanPanel(store),null);
  failAfter=false;assert.equal(await second.retry(second.getSnapshot()),true);
  assert.equal(second.getSnapshot().phase,'settled');
  const final=JSON.parse(text);
  assert.equal(final.world.at,'millmere');assert.equal(final.world.gameDays,5);
  assert.equal(final.coins,79);assert.equal(final.caravanJourney,undefined);
  assert.equal(final.completedIds.filter(id=>id==='journal-owner').length,1);
  assert.equal(final.world.visited.includes('ossara'),false);
  second.dispose();assert.equal(openOwnedCaravanPanel(store),null);
  assert.equal(writes,5);store.dispose();
});

test('orphaned caravan writes recover through the actual store, before and after persistence',async()=>{
 const {openOwnedCaravanPanel,recoverOwnedCaravanPanel}=require('../src/game/expedition/caravan-panel.mjs');
 const initial={...P.emptyExpeditionProfile(),coins:79,world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}};
 for(const mode of ['before','after']){
  let text=JSON.stringify(initial),failure=mode,writes=0;
  const storage={getItem:async()=>text,setItem:async(k,v)=>{
   writes++;if(failure==='before')throw Error('write interrupted');
   text=v;if(failure==='after')throw Error('ack interrupted');
  }};
  let store=P.createExpeditionStore(storage);await store.init();
  const recover=async previous=>{
   const token=store.getSnapshot(),expected=JSON.stringify(token.profile),count=writes;
   assert.ok(token.error);assert.equal(token.saving,false);
   assert.equal(openOwnedCaravanPanel(store),null);
   assert.equal(text,mode==='before'?previous:expected);
   assert.equal(await recoverOwnedCaravanPanel(store,{...token}),false);
   failure=null;assert.equal(await recoverOwnedCaravanPanel(store,token),true);
   assert.equal(writes,count+1);assert.equal(text,expected);
   assert.equal(await recoverOwnedCaravanPanel(store,token),false);
   assert.equal(writes,count+1);assert.equal(store.getSnapshot().error,null);
  };
  let previous=text;
  assert.equal(await store.caravan.reserve('orphan-'+mode,42),false);
  await recover(previous);
  let panel=openOwnedCaravanPanel(store);assert.ok(panel);
  assert.equal(panel.getSnapshot().board.step,0);
  previous=text;failure=mode;
  assert.equal(await panel.choose(panel.getSnapshot(),'balanced'),false);
  const token=store.getSnapshot();assert.equal(await recoverOwnedCaravanPanel(store,token),false);
  panel.dispose();await recover(previous);
  store.dispose();store=P.createExpeditionStore(storage);await store.init();
  panel=openOwnedCaravanPanel(store);assert.ok(panel);assert.equal(panel.getSnapshot().board.step,1);
  for(const action of ['steady','inspect','measure-full','steady','shelter','measure-full','steady','reconcile'])
   assert.equal(await panel.choose(panel.getSnapshot(),action),true);
  previous=text;failure=mode;
  assert.equal(await panel.finish(panel.getSnapshot()),false);
  panel.dispose();await recover(previous);
  const final=JSON.parse(text);
  assert.equal(final.world.at,'ossara');assert.equal(final.world.gameDays,17);assert.equal(final.coins,79);
  assert.equal(final.completedIds.filter(x=>x==='orphan-'+mode).length,1);
  assert.equal(final.caravanJourney,undefined);assert.equal(openOwnedCaravanPanel(store),null);
  store.dispose();store=P.createExpeditionStore(storage);await store.init();
  assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().profile.world.at,'ossara');
  assert.equal(await store.caravan.finish('orphan-'+mode),true);
  assert.equal(JSON.parse(text).world.gameDays,17);
  assert.equal(JSON.parse(text).completedIds.filter(x=>x==='orphan-'+mode).length,1);
  store.dispose();
 }
});
test('cold store rejects malformed falsy competitors without replacing the caravan record',async()=>{
 const {reserveCaravan}=require('../src/game/expedition/caravan-profile.mjs');
 const p=reserveCaravan({...P.emptyExpeditionProfile(),world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}},'malformed-competitor',42);
 assert.ok(p);
 for(const [key,value] of [['checkpoint',false],['checkpoint',0],['checkpoint',''],['riverJourney',null],['riverJourney',false],['riverJourney',0],['riverJourney',''],['caravanReceipt',null]]){
  const raw=JSON.stringify({...p,[key]:value});let writes=0;
  const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async()=>{writes++;}});
  await store.init();assert.equal(store.getSnapshot().ready,false);assert.ok(store.getSnapshot().error);
  assert.equal(await store.caravan.reserve('new',42),false);
  await store.retry();await store.preferences({sound:false});
  assert.equal(writes,0);store.dispose();
 }
});

test('caravan ACK ownership never captures a later ordinary failed save',async()=>{
 const board=require('../src/game/expedition/caravan-board.mjs');
 const {recoverOwnedCaravanPanel}=require('../src/game/expedition/caravan-panel.mjs');
 let text=JSON.stringify({...P.emptyExpeditionProfile(),world:{...P.freshWorld(),at:'millmere',visited:['burrow','millmere'],completed:['WAY-04'],gameDays:5}});
 let fail=false,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>text,setItem:async(_key,value)=>{writes++;if(fail)throw Error('no ACK');text=value;}});
 await store.init();
 fail=true;assert.equal(await store.caravan.reserve('ack-owner',1),false);
 const pending=store.getSnapshot();assert.equal(pending.caravanWritePending,true);
 await store.retry();await store.preferences({sound:false});assert.equal(writes,1);
 fail=false;assert.equal(await recoverOwnedCaravanPanel(store,pending),true);
 assert.equal(store.getSnapshot().caravanWritePending,undefined);
 const a=store.getSnapshot().profile.caravanJourney.record;
 const b={runId:a.runId,checkpoint:board.chooseCaravan(a.checkpoint,'cancel').checkpoint};
 assert.equal(await store.caravan.advance(a,b),'committed');
 fail=true;assert.equal(await store.caravan.finish(a.runId),false);
 const terminal=store.getSnapshot();assert.equal(terminal.caravanWritePending,true);
 assert.equal(terminal.profile.caravanJourney,undefined);
 const count=writes;await store.retry();await store.preferences({sound:false});assert.equal(writes,count);
 fail=false;assert.equal(await recoverOwnedCaravanPanel(store,terminal),true);
 assert.equal(store.getSnapshot().caravanWritePending,undefined);
 assert.equal(JSON.parse(text).completedIds.filter(x=>x===a.runId).length,1);
 fail=true;await store.preferences({sound:false});
 const ordinary=store.getSnapshot();assert.equal(ordinary.caravanWritePending,undefined);
 fail=false;const after=writes;
 assert.equal(await recoverOwnedCaravanPanel(store,ordinary),false);
 assert.equal(await store.caravan.finish(a.runId),false);
 assert.equal(writes,after);await store.retry();
 assert.equal(writes,after+1);assert.equal(JSON.parse(text).settings.sound,false);
 assert.equal(JSON.parse(text).world.gameDays,5);store.dispose();
});
