const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way02-'));test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','render-observation'])fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const G=require(path.join(dir,'core.js')),B=require(path.join(dir,'transit-boards.js')),P=require(path.join(dir,'profile.js')),O=require(path.join(dir,'render-observation.js'));
const descriptor=()=>({id:'way02-raised-causeway',revision:1});
const run=(seed=17,id='way02-'+seed)=>Object.assign(G.freshOvergrownExpedition(seed,id),{transitBoard:descriptor(),mode:'running'});
const origin=()=>({...P.emptyExpeditionProfile(),coins:10,world:{...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,settlements:{latchford:{...P.normalizeLatchford(null),stage:4,position:[-120,5.2,0]}}}});
const memory=initial=>{let text=JSON.stringify(initial),fail=false;return {async getItem(){return text;},async setItem(k,v){if(fail)throw Error('disk unavailable');text=v;},get text(){return text;},set fail(v){fail=v;}};};
const digest=course=>crypto.createHash('sha256').update(JSON.stringify(course)).digest('hex');

test('the exact source subset retains WAY-02 outward distance, timing and separate Ford constraints',()=>{
 const bytes=fs.readFileSync(path.join(__dirname,'../public/blackroot/canon/way02-3.4.json')),source=JSON.parse(bytes);
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'b9f2e70cb1bbf1f2bb59577141e7aa53dedbf98b5763a455395f2ff2b313f15a');
 assert.equal(source.source.journeysSha256,B.WAY02_TRANSIT.sourceSha256);
 assert.deepEqual(source.route.baseline,{a:'EXT-03',b:'EXT-01',mode:'road',length_km:48,days:3,conditions:'Raised river causeway; flood season can close the lower branch.',id:'WAY-02'});
 assert.match(source.route.timing,/does not automatically close the high route/);assert.match(source.route.production,/SITE-01 a separate local branch/);
 assert.equal(source.destination.id,'EXT-01');assert.match(source.destination.appearance,/terracotta roofs, timber wharves and long flood stairs/);
 assert.match(source.interpretation.geometry,/game staging/);assert.equal(B.WAY02_TRANSIT.gameLength,G.TRACK_LENGTH);
});
test('untagged revisions 1 and 2 retain their exact pre-feature course bytes',()=>{
 const pins=[
  [0,1,'16af5f07bf99360b737017b46131f4f396791f256a565336391bc2787da2676f'],[0,2,'6ae81e1a8c5848bd97b42486e66bb8d162a0670befaab5771a1295bd9c7b4012'],
  [17,1,'57245e93527832e345a080086f618ad83857feef9151721687b4e774b544c587'],[17,2,'8f685f8fe5fb11e592280fa4cf699f4bd4de62de77fef7e1aa673c6b7ae5fda2'],
  [414141,1,'702daec66e57475359e83392bc16be1785bfec50478f37d0109b73548d9ac11f'],[414141,2,'4087c23f89dca15de4ba31b69bf8bb0d6e2acc1ccc78f61fdd965a832531bbcc'],
  [4294967295,1,'5bf10a2003aff880d3e27c6328a0ee793e9eb595f01e0bcfdaffbf5b4db246c0'],[4294967295,2,'f460fd33b3eebca2f82261f4f87a06a1a57bc7e04c483f2c6a66a97d611f51bd'],
 ];
 // Captured from clean71a7a1d before implementation, not regenerated expectations.
 for(const [seed,revision,sha] of pins)assert.equal(digest(B.buildExpeditionCourse({seed,board:'overgrown',courseRevision:revision})),sha);
 assert.equal(digest(B.buildExpeditionCourse({seed:17,board:'overgrown'})),pins[2][2]);
 assert.deepEqual(B.buildExpeditionCourse(G.freshExpedition(17,'classic')),G.buildCourse(17));
});
test('100 causeway seeds are deterministic, main-only and leave a static safe lane at every obstacle row',()=>{
 const signatures=new Set();
 for(let seed=0;seed<100;seed++){
  const c=B.buildTransitCourse(seed,descriptor());assert.deepEqual(c,B.buildTransitCourse(seed,descriptor()));signatures.add(digest(c));
  assert.equal(new Set(c.map(i=>i.id)).size,c.length);assert(c.every(i=>i.route==='main'&&G.KINDS.includes(i.kind)&&i.id>=20000&&i.d<1080));
  assert(c.every((i,n)=>n===0||i.d>=c[n-1].d));assert(!c.some(i=>['burrow','chamber-door','vault','snow-white','gorilla-white','madger-bot'].includes(i.kind)));
  const rows=new Map();for(const i of c.filter(i=>G.HAZARDS.has(i.kind))){const lanes=rows.get(i.d)||new Set();lanes.add(i.lane);rows.set(i.d,lanes);assert(['gap','crate','mud'].includes(i.kind));}
  for(const lanes of rows.values())assert(lanes.size<3);
  assert.equal(c.filter(i=>['snow-sigil','guardian-totem','tech-cell'].includes(i.kind)).length,3);
  for(const i of c.filter(i=>['snow-sigil','guardian-totem','tech-cell'].includes(i.kind)))assert.equal(i.requiredAction,'jump');
 }
 assert(signatures.size>90);assert.notEqual(digest(B.buildTransitCourse(17,descriptor())),digest(G.buildOvergrownCourse(17)));
});
test('supported descriptors bind only the outward canonical WAY-02; reverse travel stays historical',()=>{
 assert.deepEqual(B.transitBoardForJourney('WAY-02','latchford','reedbank'),descriptor());
 for(const args of [['WAY-02','reedbank','latchford'],['WAY-04','millmere','latchford'],['causeway','latchford','reedbank']])assert.equal(B.transitBoardForJourney(...args),undefined);
 for(const bad of [null,[],{},'causeway',{id:'causeway',revision:1},{id:descriptor().id,revision:2},{...descriptor(),routeId:'WAY-01'},Object.create(descriptor()),Object.assign(Object.create({id:descriptor().id}),{revision:1}),Object.assign([] ,descriptor()),Object.defineProperty({id:descriptor().id},'revision',{value:1}),Object.defineProperties({extra:1,other:2},{id:{value:descriptor().id},revision:{value:1}})]){
  assert.equal(B.parseTransitBoard(bad),null);assert.throws(()=>B.buildTransitCourse(17,bad));
  assert.equal(P.sanitizeExpedition({...run(),transitBoard:bad}),null);
 }
 assert.equal(P.sanitizeExpedition({...run(),board:undefined}),null);assert.equal(P.sanitizeExpedition({...run(),courseRevision:1}),null);
 assert.equal(P.beginJourney(origin().world,'WAY-04','wrong',descriptor()),null);
});
test('the new course never commits an Overgrown fork and is winnable through ordinary physics inputs',()=>{
 for(let seed=0;seed<20;seed++){
  const s=run(seed),course=B.buildExpeditionCourse(s),events=[];
  for(let ticks=0;ticks<20000&&!s.finished;ticks++){
   const approaching=course.filter(i=>G.HAZARDS.has(i.kind)&&i.d>=s.distance+3&&i.d<s.distance+32);
   if(approaching.length){const nearest=approaching[0].d,blocked=new Set(approaching.filter(i=>i.d===nearest).map(i=>i.lane));const safe=[s.lane,-1,0,1].find(lane=>!blocked.has(lane));if(safe!==s.lane)G.steer(s,Math.sign(safe-s.lane));}
   G.fixedStep(s,course,events);
  }
  assert.equal(s.mode,'won','seed'+seed);assert.equal(s.distance,1080);assert.equal(s.route,'main');assert.equal(s.forkStage,0);assert.equal(s.majorPath,undefined);assert.equal(s.subPath,undefined);
  assert(!events.some(e=>e.kind==='fork'));assert(!s.secrets.some(v=>G.OVERGROWN_ROUTES.includes(v)));
  assert.equal(G.chooseFork({...s,mode:'fork'},'causeway',[]),false);
 }
});
test('departure persists board and journey in one transaction and recovery uses the same exact items',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();const s=run(43);s.mode='countdown';
 assert.equal(store.depart(s,'WAY-02'),true);await store.flush();
 let saved=JSON.parse(storage.text);assert.deepEqual(saved.checkpoint.transitBoard,descriptor());assert.deepEqual(saved.world.journey.transitBoard,descriptor());
 s.mode='running';s.distance=510;s.time=45;s.used=B.buildExpeditionCourse(s).filter(i=>i.d<500).map(i=>i.id);
 await store.checkpoint(s);const reloaded=P.createExpeditionStore(storage);await reloaded.init();saved=reloaded.getSnapshot().profile;
 assert.equal(saved.checkpoint.mode,'paused');assert.deepEqual(B.buildExpeditionCourse(saved.checkpoint),B.buildExpeditionCourse(s));assert.deepEqual(saved.checkpoint.used,s.used);
 assert.equal(saved.world.at,'latchford');assert.equal(saved.world.gameDays,2);assert.equal(saved.world.settlements.latchford.stage,4);
 assert.match(G.nearbyHint({...s,distance:980},[]),/REEDBANK HIGH-BANK/);
});
test('historical untagged WAY-02 checkpoints retain their original course and internal causeway identity',()=>{
 const profile=origin(),s=G.freshOvergrownExpedition(17,'old-way02');Object.assign(s,{mode:'running',distance:500,forkStage:2,majorPath:'ridge',subPath:'causeway',route:'causeway',routeStart:455,routeEnd:900,routeSide:-1});
 profile.world=P.beginJourney(profile.world,'WAY-02',s.id);profile.checkpoint=s;const restored=P.normalizeProfile(JSON.parse(JSON.stringify(profile)));
 assert(restored.checkpoint);assert.equal(restored.checkpoint.transitBoard,undefined);assert.equal(restored.checkpoint.route,'causeway');assert.equal(restored.world.journey.transitBoard,undefined);
 assert.deepEqual(B.buildExpeditionCourse(restored.checkpoint),G.buildOvergrownCourse(17,2));
});
test('new departures and mid-run saves cannot strip, replace or cross-bind their board',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();
 const plain=G.freshOvergrownExpedition(7,'plain');G.begin(plain);assert.equal(store.depart(plain,'WAY-02'),false);
 const s=run(7);s.mode='countdown';assert.equal(store.depart(s,'WAY-04'),false);assert.equal(store.depart(s,'WAY-02'),true);await store.flush();const before=storage.text;
 await store.checkpoint({...s,transitBoard:undefined});assert.equal(storage.text,before);
 await store.checkpoint({...s,transitBoard:{id:descriptor().id,revision:2}});assert.equal(storage.text,before);
 await store.checkpoint({...s,id:'unrelated',transitBoard:undefined});assert.equal(storage.text,before);
 const detached=origin();detached.checkpoint={...s,mode:'running'};assert.equal(P.normalizeProfile(detached).checkpoint,null);
 const wrong=JSON.parse(before);wrong.world.journey.routeId='WAY-04';wrong.world.journey.to='millmere';const normalized=P.normalizeProfile(wrong);assert.equal(normalized.checkpoint,null);assert.equal(normalized.world.journey,null);
 for(const patch of [{route:'causeway'},{forkStage:1},{mode:'fork'},{mode:'chamber'},{routeStart:1},{routeEnd:900},{routeSide:1}])assert.equal(P.sanitizeExpedition({...s,...patch}),null);
});
test('either half of an early tagged atomic pair must match, even before the original fork boundary',()=>{
 const s=run(4),paired=origin();s.distance=10;s.mode='paused';paired.world=P.beginJourney(paired.world,'WAY-02',s.id,descriptor());paired.checkpoint=s;
 for(const half of ['checkpoint','journey'])for(const bad of [undefined,null,{}, {...descriptor(),revision:2}]){
  const p=JSON.parse(JSON.stringify(paired));(half==='checkpoint'?p.checkpoint:p.world.journey).transitBoard=bad;
  const normalized=P.normalizeProfile(p);assert.equal(normalized.checkpoint,null,half+' malformed descriptor');assert.equal(normalized.world.journey,null);
 }
 for(const half of ['checkpoint','journey']){const p=JSON.parse(JSON.stringify(paired));if(half==='checkpoint')p.checkpoint.id='unrelated';else p.world.journey.runId='unrelated';const normalized=P.normalizeProfile(p);assert.equal(normalized.checkpoint,null);assert.equal(normalized.world.journey,null);}
 const old=JSON.parse(JSON.stringify(paired));delete old.checkpoint.transitBoard;delete old.world.journey.transitBoard;const restored=P.normalizeProfile(old);assert(restored.checkpoint);assert(restored.world.journey);assert.equal(restored.checkpoint.transitBoard,undefined);
});
test('tagged save boundaries reject an incompatible engine board, revision or internal fork without replacing recovery',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();const s=run(5);s.mode='countdown';
 for(const patch of [{board:undefined},{courseRevision:1},{route:'causeway'},{forkStage:1}])assert.equal(store.depart({...s,...patch},'WAY-02'),false);
 assert(store.depart(s,'WAY-02'));await store.flush();const before=storage.text;
 for(const patch of [{board:undefined},{courseRevision:1},{route:'causeway'},{forkStage:1}]){
  await store.checkpoint({...s,...patch});assert.equal(storage.text,before,'incompatible engine state replaced recovery');
  const profile=store.getSnapshot().profile;assert.equal(P.bankExpedition(profile,{...s,mode:'won',finished:true,distance:1080,...patch}),profile);
 }
});
test('direct journey completion also rejects a supported descriptor bound to another road or direction',()=>{
 const world=origin().world;
 for(const journey of [
  {runId:'foreign-road',routeId:'WAY-04',from:'latchford',to:'millmere',transitBoard:descriptor()},
  {runId:'reverse',routeId:'WAY-02',from:'reedbank',to:'latchford',transitBoard:descriptor()},
 ]){
  const forged={...world,at:journey.from,journey};assert.equal(P.finishJourney(forged,journey.runId,true,descriptor()),forged);
  assert.equal(P.finishJourney(forged,journey.runId,false,descriptor()),forged);
 }
});
test('only the same-board matching victory banks one Reedbank arrival, three outward days and earned rewards',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();const s=run(6);s.mode='countdown';assert(store.depart(s,'WAY-02'));await store.flush();
 const winner={...s,mode:'won',finished:true,distance:1080,coins:7,gems:2,heroShards:{snow:1,gorilla:0,bot:0}};
 assert.equal(P.bankExpedition(store.getSnapshot().profile,{...winner,transitBoard:undefined}),store.getSnapshot().profile);
 await store.finish(winner);await store.finish(winner);const p=store.getSnapshot().profile;
 assert.equal(p.world.at,'reedbank');assert.equal(p.world.gameDays,5);assert.deepEqual(p.world.completed,['WAY-01','WAY-02']);assert.equal(p.coins,17);assert.equal(p.heroShards.snow,1);assert.equal(p.heroUnlocks.snow,false);assert.equal(p.runs,1);assert.equal(p.checkpoint,null);assert.equal(p.world.journey,null);
 assert.deepEqual(p.world.settlements.latchford.position,[-120,5.2,0]);assert.equal(p.world.settlements.latchford.stage,4);
});
test('defeat and failed-write retry retain Latchford progress without paying or advancing twice',async()=>{
 const storage=memory(origin()),store=P.createExpeditionStore(storage);await store.init();const s=run(8);s.mode='countdown';assert(store.depart(s,'WAY-02'));await store.flush();
 storage.fail=true;const lost={...s,mode:'lost',finished:true,distance:370,coins:3};await store.finish(lost);assert(store.getSnapshot().error);assert.equal(store.getSnapshot().profile.world.at,'latchford');
 storage.fail=false;await store.retry();await store.finish(lost);const p=P.normalizeProfile(JSON.parse(storage.text));assert.equal(p.world.at,'latchford');assert.equal(p.world.gameDays,2);assert.equal(p.coins,13);assert.equal(p.runs,1);assert.equal(p.world.settlements.latchford.stage,4);assert.equal(p.world.journey,null);
});
test('the road mesh leaves exactly the physical gap footprint open with no painted solid floor',()=>{
 const gap={id:20001,kind:'gap',d:200,lane:0,route:'main',phase:0},rects=B.causewaySurfaceRects([gap],180,220);
 const supported=(x,d)=>rects.some(r=>x>r.minX&&x<r.maxX&&d>r.from&&d<r.to);
 assert.equal(supported(0,199),false);assert.equal(supported(.81,199),false);assert.equal(supported(.83,199),true);assert.equal(supported(0,198.44),true);assert.equal(supported(0,201.56),true);
 for(const x of [0,1.25]){const s=run();s.distance=198.5;s.x=x;s.lane=x?1:0;s.immune=0;G.fixedStep(s,[gap],[]);assert.equal(s.hits,x?0:1);}
 assert.throws(()=>B.causewaySurfaceRects([],0,Infinity));assert.throws(()=>B.causewaySurfaceRects([],0,251));
});
test('earned companions retain bounded original roles on the tagged board',()=>{
 for(const id of ['snow','gorilla','bot']){const s=run();s.heroCharge=100;assert.equal(G.activateHero(s,id,[]),false,'locked ally');s.heroUnlocked[id]=true;assert.equal(G.activateHero(s,id,[]),true);assert.equal(s.heroCharge,0);assert.equal(G.activateHero(s,id,[]),false,'no overlapping summon');}
 const course=B.buildTransitCourse(17,descriptor()),crate=course.find(i=>i.kind==='crate'),snow=run();snow.distance=crate.d-24;snow.x=crate.lane*G.LANE_WIDTH;snow.lane=crate.lane;snow.heroUnlocked.snow=true;snow.heroCharge=100;const events=[];G.activateHero(snow,'snow',events);
 // Preserve the original physical arrival and wind-up before expecting impact.
 for(let n=0;n<240;n++)G.fixedStep(snow,course,events);assert(snow.companions.snow.actions>=1);assert(snow.used.includes(crate.id));
 const gap=course.find(i=>i.kind==='gap'),guard=run();Object.assign(guard,{distance:gap.d-1.5,x:gap.lane*G.LANE_WIDTH,lane:gap.lane});guard.heroUnlocked.gorilla=true;guard.heroCharge=100;G.activateHero(guard,'gorilla',[]);G.fixedStep(guard,course,[]);assert.equal(guard.hits,0);assert.equal(guard.companions.gorilla.charges,2);
 const bot=run();bot.heroUnlocked.bot=true;bot.heroCharge=100;G.activateHero(bot,'bot',[]);const energy=bot.energy;for(let n=0;n<60;n++)G.fixedStep(bot,course,[]);assert(bot.energy>=energy&&bot.energy<=100);assert(bot.companions.bot.timeLeft>0);
});
test('post-draw observations expose a detached board identity without changing legacy fields',()=>{
 const s=run(),observed=O.renderSnapshot(s,'Visible cue');assert.deepEqual(observed.transitBoard,descriptor());assert.notEqual(observed.transitBoard,s.transitBoard);observed.transitBoard.revision=9;assert.equal(s.transitBoard.revision,1);
 assert.equal(Object.prototype.hasOwnProperty.call(O.renderSnapshot(G.freshOvergrownExpedition(7,'old')),'transitBoard'),false);
});

test('WAY02 guidance follows visible static rows, retired obstacles, optional jumps and persistent gap cuts',()=>{
 const {parseRoadCue}=require('./visible-road-input.cjs');
 for(const seed of [0,17,414141,0xffffffff]){
  const s=run(seed),course=B.buildTransitCourse(seed,descriptor()),names=['LEFT','CENTRE','RIGHT'];
  const rows=[...new Set(course.filter(i=>G.HAZARDS.has(i.kind)).map(i=>i.d))];
  const label=blocked=>[-1,0,1].filter(l=>!blocked.includes(l)).map(l=>names[l+1]).join('/')+' OPEN';
  for(const d of rows){
   const hazards=course.filter(i=>i.d===d&&G.HAZARDS.has(i.kind));
   // Isolated visible rows cover every layout without optional pickup priority.
   for(const lane of [-1,0,1]){
    const state={...s,distance:d-16,x:lane*G.LANE_WIDTH,lane,used:[]};
    const before=JSON.stringify(state),inventory=JSON.stringify(hazards);
    const hint=G.nearbyHint(state,hazards);
    assert(hint.includes(label(hazards.map(i=>i.lane))),hint);
    assert(hint.includes('16m'),hint);
    const cue=parseRoadCue(hint),hazard=hazards.find(i=>i.lane===lane);
    if(hazard){assert.equal(cue.remaining,16);assert.equal(cue.control,'JUMP');assert.equal(cue.text,hint);}
    else assert.equal(cue,null,'Open-lane advice alone is not an action command');
    assert.equal(JSON.stringify(state),before);assert.equal(JSON.stringify(hazards),inventory);
    const cleared={...state,used:hazards.map(i=>i.id)};
    const remaining=hazards.filter(i=>i.kind==='gap').map(i=>i.lane);
    const after=G.nearbyHint(cleared,hazards);
    if(remaining.length)assert(after.includes(label(remaining)),after);
    else assert(!/(LEFT|CENTRE|RIGHT) OPEN/.test(after),after);
    assert(!/(LEFT|CENTRE|RIGHT) OPEN/.test(G.nearbyHint({...state,distance:d-32},hazards)));
   }
  }
  // A Snow-cleared crate cannot still be described as a blocked lane on
  // the full authored road.
  const crate=course.find(i=>i.kind==='crate'),state={...s,distance:crate.d-16,x:crate.lane*G.LANE_WIDTH,lane:crate.lane,used:[]};
  assert(G.nearbyHint(state,course).includes(label([crate.lane])));
  assert(!G.nearbyHint({...state,used:[crate.id]},course).includes(label([crate.lane])));
  for(const fragment of course.filter(i=>['snow-sigil','guardian-totem','tech-cell'].includes(i.kind))){
   const state={...s,distance:fragment.d-10,x:0,used:[]};
   assert.match(G.nearbyHint(state,[fragment]),/OPTIONAL .* FRAGMENT .*JUMP/);
   assert(!G.nearbyHint({...state,used:[fragment.id]},[fragment]).includes('OPTIONAL'));
  }
  const secret=course.find(i=>i.secret);
  assert.equal(G.nearbyHint({...s,distance:secret.d-10,x:0},[secret]),'A SEALED CACHE HUMS WITH BURST ENERGY');
  assert(!G.nearbyHint({...s,distance:secret.d-32,x:0},[secret]).includes('CACHE'));
 }
});
