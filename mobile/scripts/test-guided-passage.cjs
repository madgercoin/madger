'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way07-'));
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey']){
 const file=path.join(__dirname,'../src/game/expedition',name+'.ts');
 const {outputText}=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 fs.writeFileSync(path.join(dir,name+'.js'),outputText);
}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const P=require(path.join(dir,'profile.js')),G=require(path.join(dir,'core.js'));
const willow=()=>({...P.freshWorld(),at:'willowmere',visited:['burrow','latchford','willowmere'],completed:['WAY-01','WAY-06'],gameDays:7});
const profile=()=>({...P.emptyExpeditionProfile(),best:512,coins:27,gems:4,runs:2,world:willow()});
const result=(changes={})=>({day:7,direction:'out',condition:'spring',seals:8,retries:0,elapsed:47.51,span:'south',...changes});
function disk(initial=profile()){
 let payload=JSON.stringify(initial);
 const storage={
  writes:[],fail:false,delay:null,
  getItem:async key=>{assert.equal(key,P.EXPEDITION_KEY);return payload;},
  async setItem(key,value){
   assert.equal(key,P.EXPEDITION_KEY);storage.writes.push(value);
   if(storage.delay)await storage.delay;
   if(storage.fail)throw Error('offline disk failure');
   payload=value;
  },
  read:()=>JSON.parse(payload),
  async open(){const store=P.createExpeditionStore(storage);await store.init();return store;}
 };
 return storage;
}

test('WAY-07 stays outside generic roads and requires the correct earned, visited endpoint',async()=>{
 const w=willow(),c={...w,at:'crownrest',visited:[...w.visited,'crownrest'],completed:[...w.completed,'WAY-07'],gameDays:13};
 assert.equal(P.guidedDeparture(w),'out');assert.equal(P.guidedDeparture(c),'back');
 assert.equal(P.routeById('WAY-07').playable,false);
 for(const world of [w,c]){
  assert(!P.availableMapJourneys(world,true).some(route=>route.id==='WAY-07'));
  assert.equal(P.beginJourney(world,'WAY-07','fake-road'),null);
  for(const patch of [{at:'latchford'},{version:2},{visited:[]},{completed:[]},{journey:{runId:'busy'}},{gameDays:-1},{gameDays:NaN},{gameDays:3.5},{gameDays:999994}])
   assert.equal(P.guidedDeparture({...world,...patch}),null);
 }
 assert.equal(P.guidedDeparture({...c,completed:w.completed}),null);
 assert.equal(P.guidedDeparture({...w,completed:['WAY-07']}),null);
 const data=disk(),store=await data.open(),run=G.freshOvergrownExpedition(27,'road');G.begin(run);
 assert.equal(store.depart(run,'WAY-07'),false);assert.equal(data.writes.length,0);
});

for(const [weather,cost] of [['spring',6],['wet',8]]){
 test(weather+' arrival and return survive cold loads, preserve currency and credit only once',async()=>{
  const data=disk(),store=await data.open(),before=structuredClone(store.getSnapshot().profile);
  const out=Object.freeze(result({condition:weather,seals:0,elapsed:54.75,retries:1}));
  assert.equal(await store.finishGuidedPassage(out),true);
  assert.equal(await store.finishGuidedPassage(out),false);
  const expected={...before,world:{...before.world,at:'crownrest',visited:[...before.world.visited,'crownrest'],
   completed:[...before.world.completed,'WAY-07'],gameDays:7+cost}};
  assert.deepEqual(data.read(),expected);assert.equal(data.writes.length,1);
  store.dispose();const next=await data.open();
  assert.deepEqual(next.getSnapshot().profile,expected);
  assert.equal(P.guidedDeparture(next.getSnapshot().profile.world),'back');
  assert.equal(await next.finishGuidedPassage(out),false);
  const back=result({day:7+cost,direction:'back',condition:weather});
  assert.equal(await next.finishGuidedPassage({...back,day:7}),false);
  assert.equal(await next.finishGuidedPassage(back),true);
  assert.equal(await next.finishGuidedPassage(back),false);
  next.dispose();const restored=await data.open();
  const returning={...expected,world:{...expected.world,at:'willowmere',gameDays:7+cost*2}};
  assert.deepEqual(restored.getSnapshot().profile,returning);assert.deepEqual(data.read(),returning);
  assert.equal(await restored.finishGuidedPassage(out),false,'A previous departure cannot be reused after a round trip');
  assert.equal(data.writes.length,2);
  assert.equal(P.guidedDeparture(returning.world),'out');
  assert.equal(P.beginJourney(returning.world,'WAY-06','return-road').journey.to,'latchford');
 });
}

test('a malformed, truncated, stale or physically impossible summary never writes or advances the map',async()=>{
 const data=disk(),store=await data.open(),before=structuredClone(store.getSnapshot());
 const invalid=[null,undefined,false,0,[],Object.create(result()),{...result(),phase:'retry'}];
 for(const key of Object.keys(result())){
  const partial=result();delete partial[key];invalid.push(partial);
 }
 let accessed=false;
 invalid.push(Object.defineProperty(result(),'seals',{get(){accessed=true;return 8;}}));
 for(const patch of [
  {span:'north'},{span:'middle'},{condition:'summer'},{condition:null},{direction:'back'},{direction:'OUT'},
  {day:6},{day:8},{day:'7'},{day:NaN},{day:Infinity},{seals:-1},{seals:9},{seals:1.5},{seals:'8'},
  {retries:NaN},{retries:-1},{retries:.5},{retries:'0'},{retries:4,elapsed:46},
  {elapsed:Infinity},{elapsed:Number.MAX_VALUE},{elapsed:NaN},{elapsed:'55'},{elapsed:0},{elapsed:34},
  {condition:'wet',elapsed:39},{condition:'wet',retries:1,elapsed:43}
 ])invalid.push(result(patch));
 for(const input of invalid)assert.equal(await store.finishGuidedPassage(input),false);
 assert.equal(accessed,false);assert.deepEqual(store.getSnapshot(),before);assert.equal(data.writes.length,0);
});

test('unready, disposed, busy and road-bound stores cannot settle a crossing',async()=>{
 const data=disk(),store=P.createExpeditionStore(data);
 assert.equal(await store.finishGuidedPassage(result()),false);await store.init();
 const pending=store.preferences({calm:true});
 assert.equal(await store.finishGuidedPassage(result()),false);await pending;
 const s=G.freshOvergrownExpedition(77,'another-run');G.begin(s);
 assert.equal(await store.checkpoint(s),true);
 assert.equal(await store.finishGuidedPassage(result()),false);
 assert.equal(data.writes.length,2);assert.equal(data.read().checkpoint.id,s.id);
 const separate=disk(),other=await separate.open();
 const transit=G.freshOvergrownExpedition(88,'return-trip');G.begin(transit);
 assert.equal(other.depart(transit,'WAY-06'),true);await other.flush();
 assert.equal(await other.finishGuidedPassage(result()),false);
 assert.equal(separate.read().world.journey.routeId,'WAY-06');assert.equal(separate.writes.length,1);
 const retired=disk(),closed=await retired.open();closed.dispose();
 assert.equal(await closed.finishGuidedPassage(result()),false);assert.equal(retired.writes.length,0);
});

test('only the exact durable arrival resolves true, even on synchronous subscriber reentry',async()=>{
 const data=disk(),store=await data.open();
 let release,completed=false,nested;
 data.delay=new Promise(resolve=>{release=resolve;});
 const unsubscribe=store.subscribe(()=>{if(store.getSnapshot().saving)nested=store.finishGuidedPassage(result());});
 const pending=store.finishGuidedPassage(result()).then(ok=>{completed=true;return ok;});
 assert.equal(await nested,false);unsubscribe();
 assert.equal(await store.finishGuidedPassage(result({direction:'back',day:13})),false);
 assert.equal(completed,false);assert.equal(data.writes.length,1);assert.deepEqual(data.read().world,willow());
 release();assert.equal(await pending,true);assert.equal(data.read().world.gameDays,13);
 assert.equal(data.writes.length,1);
});

test('a failed write retains one pending arrival, retries the same payload and never charges twice',async()=>{
 const data=disk(),store=await data.open();data.fail=true;
 assert.equal(await store.finishGuidedPassage(result()),false);
 assert(store.getSnapshot().error);assert.equal(store.getSnapshot().profile.world.at,'crownrest');
 assert.deepEqual(data.read().world,willow());
 assert.equal(await store.finishGuidedPassage(result()),false);
 assert.equal(await store.finishGuidedPassage(result({day:13,direction:'back'})),false);
 assert.equal(data.writes.length,1);
 data.fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);
 assert.equal(data.writes.length,2);assert.equal(data.writes[1],data.writes[0]);
 const cold=await data.open();assert.equal(cold.getSnapshot().profile.world.gameDays,13);
 assert.equal(await cold.finishGuidedPassage(result()),false);
});

test('a passage must fit its full calendar cost without reaching the save limit',async()=>{
 for(const [day,condition,ok] of [[999991,'wet',true],[999992,'wet',false],[999993,'spring',true],[999994,'spring',false],[1000000,'spring',false]]){
  const start=profile();start.world.gameDays=day;
  const data=disk(start),store=await data.open();
  assert.equal(await store.finishGuidedPassage(result({day,condition})),ok);
  assert.equal(data.writes.length,Number(ok));assert.equal(data.read().world.gameDays,ok?999999:day);
 }
});

test('all four course itineraries including an anchor retry settle from the actual final state',async()=>{
 const {startPassage,inspect,windAt,stepExercise,retrySpan,finish}=await import('../public/blackroot/guided-crossing.mjs');
 for(const condition of ['spring','wet']){
  const data=disk(),cost=condition==='spring'?6:8;
  for(const direction of ['out','back']){
   const store=await data.open(),day=store.getSnapshot().profile.world.gameDays;
   assert.equal(P.guidedDeparture(store.getSnapshot().profile.world),direction);
   const course=startPassage(day,direction,condition);
   inspect(course,'south');
   // Let the first gust catch us. On retry, brace through each warning and gust.
   for(let frame=0;frame<90*90&&course.phase!=='complete';frame++){
    if(course.phase==='retry')retrySpan(course);
    const brace=course.phase==='cross'&&course.tries>0&&windAt(course.clock)!=='clear';
    stepExercise(course,{steer:1,brace},1/90);
   }
   assert.equal(course.phase,'complete');assert.equal(course.d,finish);assert.equal(course.tries,1);
   assert.equal(course.marks+course.missed,8);assert.equal(course.marks,4);
   const summary={day:course.day,direction:course.direction,condition:course.condition,
    seals:course.marks,retries:course.tries,elapsed:course.elapsed,span:course.stamp.span};
   assert.equal(await store.finishGuidedPassage(summary),true);
   assert.equal(data.read().world.at,direction==='out'?'crownrest':'willowmere');
   assert.equal(data.read().world.gameDays,day+cost);
   store.dispose();
  }
  assert.equal(data.writes.length,2);
 }
});
