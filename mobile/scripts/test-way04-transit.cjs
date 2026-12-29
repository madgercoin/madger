'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way04-transit-'));
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','render-observation'])
 fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const G=require(path.join(dir,'core.js')),B=require(path.join(dir,'transit-boards.js')),C=require(path.join(dir,'canal-road-course.js')),P=require(path.join(dir,'profile.js')),O=require(path.join(dir,'render-observation.js'));
const board=()=>({id:'way04-canal-service-road',revision:1}),causeway=()=>({id:'way02-raised-causeway',revision:1});
const clone=x=>JSON.parse(JSON.stringify(x));
const origin=()=>({...P.emptyExpeditionProfile(),coins:11,world:{...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,
 settlements:{latchford:{...P.normalizeLatchford(null),stage:4,position:[-120,5.2,0]}}}});
const run=(seed=17,id='way04-'+seed)=>Object.assign(G.freshOvergrownExpedition(seed,id),{transitBoard:board(),mode:'countdown'});
function memory(initial){
 let text=JSON.stringify(initial);const calls=[],adapter={calls,fail:false,hold:null,
  async getItem(){return text;},async setItem(key,value){calls.push({key,value});if(adapter.hold)await adapter.hold;if(adapter.fail)throw Error('disk unavailable');text=value;},get text(){return text;}};
 return adapter;
}
async function started(seed=17){const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();const s=run(seed);assert(store.depart(s,'WAY-04'));await store.flush();return {storage,store,s};}
function advanceGold(s,course,end=G.TRACK_LENGTH){
 const events=[];let ticks=0;
 while(!s.finished&&s.distance<end&&ticks++<18000){
  const coin=course.find(i=>i.kind==='coin'&&i.d>=s.distance-.6&&i.d<=s.distance+32);
  if(coin&&coin.lane!==s.lane)G.steer(s,Math.sign(coin.lane-s.lane));
  G.fixedStep(s,course,events);
 }
 assert(ticks<18000,'actual tagged physics must advance');return events;
}

test('WAY04 selection is outward-only and cannot dispatch through the WAY02 generator',()=>{
 assert.deepEqual(B.transitBoardForJourney('WAY-04','latchford','millmere'),board());
 for(const args of [['WAY-04','millmere','latchford'],['WAY-04','reedbank','millmere'],['WAY-03','reedbank','millmere'],['WAY-01','burrow','latchford']])assert.equal(B.transitBoardForJourney(...args),undefined);
 assert.deepEqual(B.transitBoardForJourney('WAY-02','latchford','reedbank'),causeway());
 assert.equal(B.sameTransitBoard(board(),causeway()),false);assert.throws(()=>B.buildTransitCourse(17,board()));
 for(const seed of [0,17,0x80000000,0xffffffff])assert.deepEqual(B.buildExpeditionCourse(run(seed)),C.buildCanalRoadCourse(seed,board()));
 for(const bad of [{...board(),revision:2},{...board(),routeId:'WAY-04'},Object.create(board())])assert.equal(B.parseTransitBoard(bad),null);
});

test('new departure writes one immutable route/run pair while delayed storage remains visibly pending',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();let release;storage.hold=new Promise(resolve=>release=resolve);
 const s=run();assert(store.depart(s,'WAY-04'));await Promise.resolve();
 assert.equal(storage.calls.length,1);assert.equal(storage.calls[0].key,P.EXPEDITION_KEY);assert(store.getSnapshot().saving);
 const payload=JSON.parse(storage.calls[0].value);assert.equal(payload.checkpoint.id,s.id);assert.equal(payload.world.journey.runId,s.id);
 assert.deepEqual(payload.checkpoint.transitBoard,board());assert.deepEqual(payload.world.journey.transitBoard,board());
 assert.equal(payload.world.at,'latchford');assert.equal(payload.world.gameDays,2);assert.equal(JSON.parse(storage.text).world.journey,null);
 assert.equal(store.depart(run(18),'WAY-04'),false);s.transitBoard.revision=9;assert.deepEqual(store.getSnapshot().profile.checkpoint.transitBoard,board());
 release();await store.flush();assert.equal(store.getSnapshot().saving,false);assert.equal(storage.text,storage.calls[0].value);
});

test('failed departure preserves the old disk record; retry commits both identities together',async()=>{
 const storage=memory(origin()),before=storage.text,store=P.createExpeditionStore(storage);await store.init();storage.fail=true;
 const s=run(8);assert(store.depart(s,'WAY-04'));await store.flush();assert(store.getSnapshot().error);assert.equal(storage.text,before);
 const old=P.createExpeditionStore(storage);await old.init();assert.equal(old.getSnapshot().profile.checkpoint,null);assert.equal(old.getSnapshot().profile.world.journey,null);
 storage.fail=false;await store.retry();const recovered=P.createExpeditionStore(storage);await recovered.init();const p=recovered.getSnapshot().profile;
 assert.equal(p.checkpoint.id,s.id);assert.equal(p.world.journey.runId,s.id);assert.deepEqual(p.checkpoint.transitBoard,p.world.journey.transitBoard);
 assert.equal(p.checkpoint.mode,'paused');assert.equal(p.world.at,'latchford');assert.equal(p.world.gameDays,2);
});

test('unsupported raw seeds are rejected before uint32 normalization at every WAY04 save boundary',async()=>{
 const {storage,store,s}=await started();const before=storage.text;
 for(const seed of [-1,.5,NaN,Infinity,2**32,Number.MAX_SAFE_INTEGER,'17',null,undefined]){
  const corrupt={...s,seed};assert.equal(P.sanitizeExpedition(corrupt),null);
  await store.checkpoint(corrupt);assert.equal(storage.text,before);
  const p=store.getSnapshot().profile;assert.equal(P.bankExpedition(p,{...corrupt,mode:'won',finished:true,distance:1080}),p);
  const fresh=P.createExpeditionStore(memory(origin()));await fresh.init();assert.equal(fresh.depart(corrupt,'WAY-04'),false);
 }
 assert(P.sanitizeExpedition({...s,seed:0xffffffff}));
});

test('either damaged half, a foreign board, route, direction or run id invalidates the tagged recovery pair',async()=>{
 const {storage}=await started();const saved=JSON.parse(storage.text);
 for(const key of ['checkpoint','journey'])for(const bad of [undefined,null,{},causeway(),{...board(),revision:2}]){
  const p=clone(saved);(key==='checkpoint'?p.checkpoint:p.world.journey).transitBoard=bad;
  const restored=P.normalizeProfile(p);assert.equal(restored.checkpoint,null,key);assert.equal(restored.world.journey,null,key);
 }
 for(const mutate of [p=>p.checkpoint.id='foreign',p=>p.world.journey.runId='foreign',p=>p.world.journey.routeId='WAY-02',p=>p.world.journey.to='reedbank',p=>p.world.at='millmere']){
  const p=clone(saved);mutate(p);const restored=P.normalizeProfile(p);assert.equal(restored.checkpoint,null);assert.equal(restored.world.journey,null);
 }
 for(const patch of [{transitBoard:undefined},{transitBoard:causeway()},{route:'causeway'},{forkStage:1},{mode:'fork'},{mode:'chamber'},{board:undefined},{courseRevision:1}]){
  const {storage,store,s}=await started(),before=storage.text;await store.checkpoint({...s,...patch});assert.equal(storage.text,before);
 }
});

test('old untagged WAY04 saves and reverse prototypes keep their original Overgrown course',async()=>{
 for(const revision of [1,2]){
  const p=origin(),s=Object.assign(G.freshOvergrownExpedition(17,'old-'+revision),{courseRevision:revision,mode:'paused',distance:500,route:'causeway',forkStage:2,majorPath:'ridge',subPath:'causeway',routeStart:455,routeEnd:900,routeSide:-1});
  p.world=P.beginJourney(p.world,'WAY-04',s.id);p.checkpoint=s;
  const restored=P.normalizeProfile(clone(p));assert(restored.checkpoint);assert.equal(restored.checkpoint.transitBoard,undefined);assert.equal(restored.world.journey.transitBoard,undefined);
  assert.deepEqual(B.buildExpeditionCourse(restored.checkpoint),G.buildOvergrownCourse(17,revision));assert.equal(restored.checkpoint.route,'causeway');
 }
 const p=origin();p.world.at='millmere';p.world.visited.push('millmere');p.world.completed.push('WAY-04');
 const storage=memory(p),store=P.createExpeditionStore(storage);await store.init();const s=G.freshOvergrownExpedition(19,'prototype-return');G.begin(s);
 assert(store.depart(s,'WAY-04'));await store.flush();assert.equal(store.getSnapshot().profile.world.journey.transitBoard,undefined);assert.equal(store.getSnapshot().profile.world.journey.to,'latchford');
 const fresh=P.createExpeditionStore(memory(origin()));await fresh.init();assert.equal(fresh.depart(s,'WAY-04'),false,'new outward departure must carry the new descriptor');
});

test('both tagged layouts recover exact used items and finish through real steering without a fork or damage',async()=>{
 for(const seed of [0,0x80000000]){
  const {storage,store,s}=await started(seed);s.mode='running';const course=B.buildExpeditionCourse(s),beforeOrigin=clone(store.getSnapshot().profile.world);
  let events=advanceGold(s,course,640);G.pause(s);await store.checkpoint(s);
  const reloaded=P.createExpeditionStore(storage);await reloaded.init();const resumed=reloaded.getSnapshot().profile.checkpoint;
  assert.deepEqual(B.buildExpeditionCourse(resumed),course);assert.deepEqual(resumed.used,s.used);assert.equal(resumed.distance,s.distance);assert.equal(resumed.time,s.time);
  assert.deepEqual(reloaded.getSnapshot().profile.world,beforeOrigin);
  const checkpointSnapshot=reloaded.getSnapshot(),checkpointBytes=storage.text,checkpointWrites=storage.calls.length;
  await reloaded.finish({...resumed,mode:'won',finished:true});await reloaded.flush();
  assert.equal(reloaded.getSnapshot(),checkpointSnapshot);assert.equal(storage.text,checkpointBytes);assert.equal(storage.calls.length,checkpointWrites);
  G.resume(resumed);events.push(...advanceGold(resumed,course));
  assert.equal(resumed.mode,'won');assert.equal(resumed.hp,3);assert.equal(resumed.hits,0);assert.equal(resumed.route,'main');assert.equal(resumed.forkStage,0);assert(!events.some(e=>e.kind==='fork'));
  await reloaded.finish(resumed);const result=reloaded.getSnapshot().profile;assert.equal(result.world.at,'millmere');assert.equal(result.world.gameDays,5);assert.equal(result.coins,11+resumed.coins);
 }
});

test('used-item restoration admits only this versioned course namespace',async()=>{
 const {storage}=await started(17),p=JSON.parse(storage.text),valid=C.buildCanalRoadCourse(17,board())[0].id;
 p.checkpoint.used=[valid,20000,0,24999,valid];
 const restored=P.normalizeProfile(p);assert.deepEqual(restored.checkpoint.used,[valid]);
});

test('matching arrival banks once, adds three days, and never grants WAY02, WAY03 or Records House access',async()=>{
 const {storage,store,s}=await started();const winner={...s,mode:'won',finished:true,distance:1080,coins:7,gems:2,heroShards:{snow:1,gorilla:0,bot:0}};
 for(const patch of [{id:'foreign'},{transitBoard:undefined},{transitBoard:causeway()}])assert.equal(P.bankExpedition(store.getSnapshot().profile,{...winner,...patch}),store.getSnapshot().profile);
 await store.finish(winner);const first=storage.text;await store.finish(winner);await store.checkpoint({...s,mode:'paused'});assert.equal(storage.text,first);
 const p=P.normalizeProfile(JSON.parse(first));assert.equal(p.runs,1);assert.equal(p.world.at,'millmere');assert.equal(p.world.gameDays,5);
 assert.deepEqual(p.world.completed,['WAY-01','WAY-04']);assert.deepEqual(p.world.visited,['burrow','latchford','millmere']);assert.equal(p.world.journey,null);assert.equal(p.checkpoint,null);
 assert.equal(p.coins,18);assert.equal(p.gems,2);assert.equal(p.heroShards.snow,1);assert.equal(P.millmereEligible(p),false);assert.equal(p.world.settlements.millmere,undefined);
 assert.equal(p.world.settlements.latchford.stage,4);assert.deepEqual(p.world.settlements.latchford.position,[-120,5.2,0]);
});

test('defeat clears travel without arrival, while failed bank retry cannot pay twice',async()=>{
 const {storage,store,s}=await started(5);storage.fail=true;
 const lost={...s,mode:'lost',finished:true,distance:500,coins:3};await store.finish(lost);assert(store.getSnapshot().error);
 storage.fail=false;await store.retry();await store.finish(lost);const p=P.normalizeProfile(JSON.parse(storage.text));
 assert.equal(p.world.at,'latchford');assert.equal(p.world.gameDays,2);assert.deepEqual(p.world.completed,['WAY-01']);assert.equal(p.world.journey,null);assert.equal(p.runs,1);assert.equal(p.coins,14);
});

test('player labels and bounded draw observations distinguish WAY04 without exposing its seed or future course',()=>{
 const s=run(),info=B.transitBoardPresentation(s.transitBoard);assert.equal(info.km,44);assert.equal(info.days,3);assert.equal(info.arrival,'MILLMERE REACHED');assert.match(info.brand,/WAY-04/);assert.match(info.name,/CANAL/);
 assert.equal(B.transitBoardPresentation(causeway()).arrival,'REEDBANK REACHED');assert.equal(B.transitBoardPresentation(undefined),undefined);
 for(const [distance,word] of [[100,/WAY-04/],[300,/CANAL ROAD/],[640,/STAGING/],[980,/MILLMERE/]])assert.match(G.nearbyHint({...s,distance},[]),word);
 s.mode='paused';s.distance=640;s.used=[24000,24001];const before=structuredClone(s),observed=O.renderSnapshot(s,'Canal road');
 assert.deepEqual(observed.transitBoard,board());assert.deepEqual(observed.transitProgress.used,s.used);assert.equal('seed' in observed,false);assert.equal('course' in observed,false);
 observed.transitProgress.used.push(123);assert.deepEqual(s,before);
 assert.equal(O.pausedCausewayDrawDue(s,1000,1999),false);assert.equal(O.pausedCausewayDrawDue(s,1000,2000),true);
 for(const patch of [{mode:'running'},{transitBoard:{...board(),revision:2}},{transitBoard:undefined}])assert.equal(O.pausedCausewayDrawDue({...s,...patch},1000,2000),false);
});

test('WAY04 visible row guidance mirrors actual authored obstacles without revealing secrets or steering',()=>{
 const {parseRoadCue}=require('./visible-road-input.cjs');
 for(const seed of [0,17,0x80000000,0xffffffff]){
  const s=run(seed),course=C.buildCanalRoadCourse(seed,board());
  const rows=C.canalRoadHazardRows(course);
  assert.equal(rows.size,15);
  for(const [distance,blocked] of rows){
   const names=['LEFT','CENTRE','RIGHT'];
   const open=[-1,0,1].filter(l=>!blocked.has(l)).map(l=>names[l+1]).join('/')+' OPEN';
   for(const lane of [-1,0,1]){
    const state={...s,distance:distance-25,lane,x:lane*G.LANE_WIDTH,used:[]};
    const before=JSON.stringify(state),courseBefore=JSON.stringify(course);
    const hint=G.nearbyHint(state,course);
    assert(hint.includes(open),seed+' '+distance+' '+lane+' '+hint);
    assert(hint.includes('25m'),hint);
    const cue=parseRoadCue(hint);
    if(blocked.has(lane)){
     assert.match(hint,/JUMP|BURROW/);
     const hazard=course.find(i=>i.d===distance&&i.lane===lane&&G.HAZARDS.has(i.kind));
     assert.equal(cue.remaining,25);assert.equal(cue.control,hazard.kind==='roots'?'BURROW':'JUMP');assert.equal(cue.text,hint);
    }else assert.equal(cue,null,'Open-lane advice alone is not an action command');
    assert.equal(JSON.stringify(state),before);
    assert.equal(JSON.stringify(course),courseBefore);
   }
   const used=course.filter(i=>i.d===distance&&G.HAZARDS.has(i.kind)).map(i=>i.id);
   const state={...s,distance:distance-25,x:0,used};
   const gaps=course.filter(i=>i.d===distance&&i.kind==='gap').map(i=>i.lane);
   const after=G.nearbyHint(state,course);
   if(gaps.length)assert(after.includes([-1,0,1].filter(l=>!gaps.includes(l)).map(l=>names[l+1]).join('/')+' OPEN'),'consumed gap does not become pavement');
   else assert(!/(LEFT|CENTRE|RIGHT) OPEN/.test(after),'cleared non-gap obstacle no longer blocks the row');
   assert(!G.nearbyHint({...state,distance:distance-32},course).includes(open),'outside visible window');
   assert(!G.nearbyHint({...state,distance},course).includes(open),'passed row is not ahead');
  }
  const secret=course.find(i=>i.secret);
  assert.equal(G.nearbyHint({...s,distance:secret.d-10,x:0},course),'FRESH CLAW MARKS UNDER THE BANK');
  assert(!G.nearbyHint({...s,distance:secret.d-30,x:0},course).includes('CACHE'));
  for(const fragment of course.filter(i=>['snow-sigil','guardian-totem','tech-cell'].includes(i.kind))){
   const state={...s,distance:fragment.d-10,x:0};
   assert.match(G.nearbyHint(state,course),/OPTIONAL .* FRAGMENT/);
  }
 }
 const course=C.buildCanalRoadCourse(0,board()),state={...run(0),distance:58,x:0};
 for(const tag of [undefined,{...board(),revision:2}]){
  assert(!/(LEFT|CENTRE|RIGHT) OPEN/.test(G.nearbyHint({...state,transitBoard:tag},course)),'guidance belongs to revision 1 only');
 }
});

test('all playable road journeys reject premature victory without losing the exact recovery pair',async()=>{
 for(const route of P.WORLD_ROUTES.filter(r=>r.playable))for(const reverse of [false,true]){
  const from=reverse?route.to:route.from,to=reverse?route.from:route.to;
  const selected=B.transitBoardForJourney(route.id,from,to);
  // Historical untagged outward records must stay recoverable alongside the
  // newer versioned routes; reverse prototype travel is still untagged.
  for(const transitBoard of selected?[selected,undefined]:[undefined]){
   const s=Object.assign(G.freshOvergrownExpedition(17,'terminal-'+route.id+'-'+from+(transitBoard?'-tagged':'-legacy')),{mode:'paused',transitBoard});
   const world=P.beginJourney({...P.freshWorld(),at:from,visited:['burrow',from],gameDays:2},route.id,s.id,transitBoard);
   assert(world);
   const storage=memory({...P.emptyExpeditionProfile(),coins:11,checkpoint:s,world}),store=P.createExpeditionStore(storage);
   await store.init();const previous=store.getSnapshot(),previousBytes=storage.text,previousWrites=storage.calls.length;
   const recovered=previous.profile.checkpoint;assert(recovered);assert.equal(previous.profile.world.journey.runId,s.id);
   for(const distance of [0,1,500,1079,1079.99,1079.999999]){
    const invalid={...recovered,tick:recovered.tick+1,mode:'won',finished:true,distance,coins:3,gems:2};
    assert.equal(P.bankExpedition(previous.profile,invalid),previous.profile);
    await store.finish(invalid);await store.flush();
    assert.equal(store.getSnapshot(),previous);assert.equal(storage.text,previousBytes);assert.equal(storage.calls.length,previousWrites);
   }
   // A loss at any position is not an arrival; preserve its existing banking
   // semantics, including a collision on the final simulation step.
   for(const distance of [0,500,G.TRACK_LENGTH]){
    const lost=P.bankExpedition(previous.profile,{...recovered,tick:recovered.tick+1,mode:'lost',finished:true,distance});
    assert.equal(lost.world.at,from);assert.equal(lost.world.gameDays,2);assert.equal(lost.world.journey,null);assert.equal(lost.checkpoint,null);
   }
   // Terminal transaction fixture only. The steering test above runs the
   // actual WAY04 course through the real endpoint before banking.
   const winner={...recovered,tick:recovered.tick+1,mode:'won',finished:true,distance:G.TRACK_LENGTH,coins:3,gems:2};
   await store.finish(winner);await store.finish(winner);await store.flush();
   assert.equal(storage.calls.length,previousWrites+1);
   const cold=P.createExpeditionStore(storage);await cold.init();const arrived=cold.getSnapshot().profile;
   assert.equal(arrived.world.at,to);assert.equal(arrived.world.gameDays,2+route.days);assert(arrived.world.completed.includes(route.id));
   assert.equal(arrived.world.journey,null);assert.equal(arrived.checkpoint,null);assert.equal(arrived.coins,14);assert.equal(arrived.gems,2);assert.equal(arrived.runs,1);
   store.dispose();cold.dispose();
  }
 }
});

test('later road ticks cannot rewind a durable distance or bank an obsolete loss',async()=>{
 const {storage,store,s}=await started(17),course=B.buildExpeditionCourse(s);
 advanceGold(s,course,240);
 const earlier=clone(s);
 advanceGold(s,course,320);
 G.pause(s);assert.equal(await store.checkpoint(s),true);
 const previous=store.getSnapshot(),previousBytes=storage.text,previousWrites=storage.calls.length;
 for(const tick of [s.tick,s.tick+1,s.tick+1000]){
  const stale={...earlier,tick,mode:'paused'};
  assert.equal(await store.checkpoint(stale),false);
  const loss={...stale,mode:'lost',finished:true};
  assert.equal(P.bankExpedition(previous.profile,loss),previous.profile);
  await store.finish(loss);await store.flush();
  assert.equal(store.getSnapshot(),previous);
  assert.equal(storage.text,previousBytes);
  assert.equal(storage.calls.length,previousWrites);
 }
 assert.equal(await store.checkpoint(s),true);
 assert.equal(storage.calls.length,previousWrites);
 G.resume(s);advanceGold(s,course,350);G.pause(s);
 assert.equal(await store.checkpoint(s),true);
 const cold=P.createExpeditionStore(storage);await cold.init();
 assert.equal(cold.getSnapshot().profile.checkpoint.distance,s.distance);
 assert.equal(cold.getSnapshot().profile.checkpoint.tick,s.tick);
 assert.deepEqual(cold.getSnapshot().profile.world,previous.profile.world);
 store.dispose();cold.dispose();
});


test('both authored roads preserve the open lane when an optional fragment lies beyond a blocking row',()=>{
 const names=['LEFT','CENTRE','RIGHT'],kinds=['snow-sigil','guardian-totem','tech-cell'];
 let checked=0;
 for(const [tag,build] of [[causeway(),B.buildTransitCourse],[board(),C.buildCanalRoadCourse]]){
  let optional=0;
  for(let seed=0;seed<128;seed++){
   const course=build(seed,tag);
   for(const fragment of course.filter(i=>kinds.includes(i.kind))){
    for(let offset=1;offset<=24;offset++)for(const lane of [-1,0,1]){
     const state={board:'overgrown',transitBoard:tag,route:'main',distance:fragment.d-offset,x:lane*G.LANE_WIDTH,lane,time:0,used:[],metaFortune:0};
     const row=course.find(i=>G.HAZARDS.has(i.kind)&&i.d>state.distance&&i.d-state.distance<32);
     const blocked=row?course.filter(i=>G.HAZARDS.has(i.kind)&&i.d===row.d).map(i=>i.lane):[];
     const hint=G.nearbyHint(state,course);
     if(row&&row.d<=fragment.d&&blocked.includes(fragment.lane)){
      const open=names.filter((_,index)=>!blocked.includes(index-1)).join('/')+' OPEN';
      assert(!hint.includes('OPTIONAL'),hint);
      assert(hint.includes(open),hint);
     }
     if(hint.includes('OPTIONAL'))optional++;
     checked++;
    }
   }
  }
  assert(optional>0,'Safe fragment advice must remain available on each road');
 }
 assert.equal(checked,55296);
});

test('fragment advice distinguishes a consumed physical gap, a cleared crate and a pickup before the row',()=>{
 for(const tag of [causeway(),board()]){
  const state={board:'overgrown',transitBoard:tag,route:'main',distance:90,x:0,lane:0,time:0,used:[],metaFortune:0};
  const gap={id:1,kind:'gap',d:100,lane:1,route:'main',phase:0};
  const fragment={id:2,kind:'snow-sigil',d:108,lane:1,route:'main',phase:0,requiredAction:'jump',elevation:1.15};
  const course=[gap,fragment];
  const before=JSON.stringify(course);
  assert.match(G.nearbyHint(state,course),/LEFT\/CENTRE OPEN/);
  assert.match(G.nearbyHint({...state,used:[1]},course),/LEFT\/CENTRE OPEN/);
  assert.match(G.nearbyHint({...state,used:[1]},[{...gap,kind:'crate'},fragment]),/OPTIONAL SNOW WHITE FRAGMENT/);
  assert.match(G.nearbyHint(state,[{...fragment,d:98},gap]),/OPTIONAL SNOW WHITE FRAGMENT/);
  assert.match(G.nearbyHint({...state,distance:101},course),/OPTIONAL SNOW WHITE FRAGMENT/);
  assert.equal(JSON.stringify(course),before);
 }
});
