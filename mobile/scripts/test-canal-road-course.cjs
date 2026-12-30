'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way04-course-'));
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','render-observation']){
 const source=fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8');
 fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
}
// profile.ts imports native ESM caravan helpers. Preserve their extensions
// and copy the complete local caravan dependency closure before loading it.
for(const name of ['caravan-board','caravan-profile','caravan-transactions']){
 fs.copyFileSync(path.join(__dirname,'../src/game/expedition',name+'.mjs'),path.join(dir,name+'.mjs'));
}
const G=require(path.join(dir,'core.js')),C=require(path.join(dir,'canal-road-course.js'));
const B=require(path.join(dir,'transit-boards.js')),P=require(path.join(dir,'profile.js'));
const descriptor=()=>({id:'way04-canal-service-road',revision:1});
const course=seed=>C.buildCanalRoadCourse(seed,descriptor());
const seeds=[0,1,17,414141,0x12345678,0x80000000,0xdeadbeef,0xffffffff];
const mirrors=[0,0x80000000];
const optionalKinds=['snow-sigil','guardian-totem','tech-cell','treasure-cache'];
function steerTo(s,lane){if(lane!==s.lane)G.steer(s,Math.sign(lane-s.lane));}
function followGold(s,items){
 const next=items.find(i=>i.kind==='coin'&&i.d>=s.distance-.6&&i.d<=s.distance+32);
 if(next)steerTo(s,next.lane);
}
function roadState(seed){
 // Shared main-road collision fixture only. No production course selector,
 // save/profile admission, arrival transaction or route grant is bypassed.
 const s=G.freshExpedition(seed,'way04-physics-'+seed);G.begin(s);return s;
}
function until(s,items,end=G.TRACK_LENGTH,events=[]){
 let ticks=0;
 while(!s.finished&&s.distance<end&&ticks++<18000){followGold(s,items);G.fixedStep(s,items,events);}
 assert(ticks<18000,'bounded shared-physics simulation must advance');
 return events;
}
function pickupState(item){
 // A single-item Overgrown reward fixture, isolated from unrelated fork
 // discovery. This is deliberately not a supported persisted WAY04 run.
 const s=G.freshOvergrownExpedition(17,'optional-collision');
 Object.assign(s,{mode:'running',forkStage:2,distance:item.d-2.2,lane:item.lane,x:item.lane*G.LANE_WIDTH});
 return s;
}
function earned(s){return {shards:{...s.heroShards},coins:s.coins,gems:s.gems,unlocked:{...s.heroUnlocked}};}
function crossPickup(s,item,action){
 const events=[];if(action)G[action](s,events);
 for(let i=0;i<150&&s.distance<item.d+3;i++)G.fixedStep(s,[item],events);
 return events;
}

test('metadata cites the reviewed e9 WAY04 register without inventing a surveyed course',()=>{
 const route=P.routeById('WAY-04'),m=C.WAY04_CANAL_ROAD;
 assert.deepEqual({id:m.routeId,from:m.from,to:m.to,km:m.regionalKm,days:m.outwardPlanningDays},
                  {id:route.id,from:route.from,to:route.to,km:route.km,days:route.days});
 assert.equal(route.mode,'Road');assert.equal(route.brief,'Canal service road and overnight staging.');
 assert.equal(m.gameLength,1080);assert.equal(m.gameLength,G.TRACK_LENGTH);
 assert.equal(m.sourceRevision,'e9c880b309a0dee8600614a7154e53618c360597');
 assert.equal(m.sourcePath,'mobile/src/game/expedition/profile.ts');assert.equal(m.sourceRecord,'WORLD_ROUTES/WAY-04');
 assert(Object.isFrozen(m));
});

test('descriptor and seed validation preserve an exact reproducible uint32 identity',()=>{
 const input=Object.freeze(descriptor()),parsed=C.parseCanalRoadBoard(input);
 assert.deepEqual(parsed,input);assert.notEqual(parsed,input);
 const inherited=Object.create(descriptor());
 for(const bad of [null,[],{},'WAY-04',inherited,{id:input.id},{...input,revision:2},{...input,routeId:'WAY-04'},{...input,id:'way02-raised-causeway'}]){
  assert.equal(C.parseCanalRoadBoard(bad),null);assert.throws(()=>C.buildCanalRoadCourse(17,bad));
 }
 for(const bad of [-1,.5,NaN,Infinity,2**32,Number.MAX_SAFE_INTEGER,'17',null,undefined]){
  assert.throws(()=>C.buildCanalRoadCourse(bad,input));
 }
 assert.equal(G.freshExpedition(0xffffffff).seed,0xffffffff);
 assert.deepEqual(course(0xffffffff),course(JSON.parse(JSON.stringify(0xffffffff))));
});

test('seeded items are stable, independent, main-only and distinct from every existing course namespace',()=>{
 for(const seed of seeds){
  const items=course(seed);assert.deepEqual(items,course(seed));assert.equal(items.length,120);
  assert.equal(new Set(items.map(i=>i.id)).size,items.length);
  assert(items.every(i=>Number.isInteger(i.id)&&i.id>=24000&&i.id<24200&&i.route==='main'
   &&G.KINDS.includes(i.kind)&&Number.isFinite(i.d)&&i.d>0&&i.d<G.TRACK_LENGTH
   &&[-1,0,1].includes(i.lane)&&!Object.is(i.lane,-0)&&Number.isFinite(i.phase)&&i.phase>=0&&i.phase<Math.PI*2));
  assert(items.every((item,index)=>index===0||item.d>items[index-1].d||item.d===items[index-1].d&&item.id>items[index-1].id));
  assert(!items.some(i=>['burrow','chamber-door','vault','workshop','snow-white','gorilla-white','madger-bot'].includes(i.kind)));
  const previous=[...G.buildCourse(seed),...G.buildOvergrownCourse(seed,1),...G.buildOvergrownCourse(seed,2),
   ...B.buildTransitCourse(seed,{id:'way02-raised-causeway',revision:1})];
  const ids=new Set(previous.map(i=>i.id));assert(items.every(i=>!ids.has(i.id)));
  items[0].d=-1;assert(course(seed).every(i=>i.d>0),'one caller cannot mutate the next generated course');
 }
});

test('the two mirrored layouts preserve every distance, action and stable item identity',()=>{
 const left=course(mirrors[0]),right=course(mirrors[1]);
 assert(left.some((item,index)=>item.lane!==right[index].lane));
 for(let i=0;i<left.length;i++){
  const a=left[i],b=right[i];assert.deepEqual({...a,lane:0,phase:0},{...b,lane:0,phase:0});
  assert.equal(a.lane===0?0:-a.lane,b.lane);
 }
});

test('sections cover the complete game course once and reject invalid distances',()=>{
 const sections=C.CANAL_ROAD_SECTIONS;
 assert(Object.isFrozen(sections));assert(sections.every(Object.isFrozen));
 assert.deepEqual(sections.map(s=>[s.start,s.end]),[[0,180],[180,590],[590,770],[770,1080]]);
 for(let i=0;i<sections.length;i++){
  assert.equal(C.canalRoadSection(sections[i].start),sections[i]);
  assert.equal(C.canalRoadSection(sections[i].end-.001),sections[i]);
 }
 assert.equal(C.canalRoadSection(1080),sections[3]);
 for(const d of [-1,1080.001,NaN,Infinity,'590',null])assert.throws(()=>C.canalRoadSection(d));
});

test('every hazard row leaves its gold lane open and the staging interval remains free of hazards',()=>{
 for(const seed of seeds){
  const items=course(seed),rows=C.canalRoadHazardRows(items),positions=[...rows.keys()];
  assert.equal(rows.size,15);
  assert(items.filter(i=>G.HAZARDS.has(i.kind)).every(i=>['crate','mud','roots','gap'].includes(i.kind)));
  for(const [distance,blocked] of rows){
   assert(blocked.size>=1&&blocked.size<=2);
   const gold=items.filter(i=>i.kind==='coin'&&[-18,-10,-3,8].some(offset=>i.d===distance+offset));
   assert.equal(gold.length,4);assert(gold.every(i=>i.lane===gold[0].lane&&!blocked.has(i.lane)));
  }
  for(let i=1;i<positions.length;i++){
   const gap=positions[i]-positions[i-1];
   assert(gap===52||gap===62||positions[i-1]===566&&positions[i]===792);
  }
  assert(!items.some(i=>G.HAZARDS.has(i.kind)&&i.d>=590&&i.d<=770));
  rows.values().next().value.add(0);
  assert.notDeepEqual(rows,C.canalRoadHazardRows(items),'hazard inspection must not mutate course geometry');
 }
});

test('ordinary gold-following steering completes both mirror layouts without damage, actions or hidden forks',()=>{
 for(const seed of mirrors){
  const s=roadState(seed),events=until(s,course(seed));
  assert.equal(s.mode,'won');assert.equal(s.distance,1080);assert.equal(s.hits,0);assert.equal(s.hp,3);
  assert.equal(s.route,'main');assert.deepEqual(s.secrets,[]);
  assert(!events.some(e=>['jump','slide','burst','hit','block','splash','fork','hero-shard'].includes(e.kind)));
  assert(s.coins>=75,'most authored guide coins must be reachable by the ordinary path');
 }
});

test('staging supplies a continuous damage-free recovery interval, not an overnight time skip',()=>{
 for(const seed of mirrors){
  const items=course(seed),s=roadState(seed);Object.assign(s,{mode:'running',distance:590,hp:1});
  const events=until(s,items,770);
  assert.equal(s.mode,'running');assert.equal(s.hp,2);assert.equal(s.hits,0);assert(s.shields>0);
  assert(s.time>10&&s.time<25);assert(s.gems>=1);
  assert(!events.some(e=>['hit','block','splash','fork','secret'].includes(e.kind)));
 }
});

test('a paused physics snapshot regenerates identical item identities and continues to the same result',()=>{
 for(const seed of mirrors){
  const items=course(seed),s=roadState(seed);until(s,items,650);G.pause(s);
  const payload=JSON.parse(JSON.stringify({board:descriptor(),seed:s.seed,state:s}));
  const restoredCourse=C.buildCanalRoadCourse(payload.seed,C.parseCanalRoadBoard(payload.board));
  assert.deepEqual(restoredCourse,items);assert.deepEqual(payload.state.used,s.used);
  assert(s.used.every(id=>items.some(item=>item.id===id)));
  const paused=JSON.stringify(payload.state);for(let i=0;i<30;i++)G.fixedStep(payload.state,restoredCourse,[]);
  assert.equal(JSON.stringify(payload.state),paused,'paused recovery cannot consume items or time');
  G.resume(s);G.resume(payload.state);
  const a=until(s,items),b=until(payload.state,restoredCourse);
  assert.deepEqual(payload.state,s);assert.deepEqual(b,a);
  assert.equal(s.mode,'won');assert.equal(s.hits,0);
 }
});

test('optional action pickups sit between hazards and away from the next required gold lane',()=>{
 for(const seed of mirrors){
  const items=course(seed),optional=items.filter(i=>i.requiredAction);
  assert.deepEqual(optional.map(i=>i.kind),optionalKinds);
  for(const item of optional){
   assert(items.filter(i=>G.HAZARDS.has(i.kind)).every(h=>Math.abs(h.d-item.d)>=26));
   const next=items.find(i=>i.kind==='coin'&&i.d>=item.d&&i.d<=item.d+20);
   assert(next);assert.notEqual(item.lane,next.lane);
   if(item.requiredAction==='jump')assert.equal(item.elevation,1.15);
   else {assert.equal(item.requiredAction,'burrow');assert.equal(item.elevation,undefined);}
  }
  assert(items.filter(i=>!optionalKinds.includes(i.kind)).every(i=>i.requiredAction===undefined));
 }
});

test('optional fragments and cache require the real action and remain single-award across a pickup-window snapshot',()=>{
 for(const seed of mirrors)for(const item of course(seed).filter(i=>i.requiredAction)){
  for(const action of [null,item.requiredAction==='jump'?'burrow':'jump']){
   const s=pickupState(item),before=earned(s),events=crossPickup(s,item,action);
   assert.deepEqual(earned(s),before);assert(!events.some(e=>['hero-shard','secret'].includes(e.kind)));
  }
  const s=pickupState(item),events=[];G[item.requiredAction](s,events);
  for(let i=0;i<150&&!s.used.includes(item.id);i++)G.fixedStep(s,[item],events);
  const rewarded=events.filter(e=>['hero-shard','secret'].includes(e.kind));
  assert.equal(rewarded.length,1,item.kind+' must be reachable by its action');
  if(item.kind==='treasure-cache'){assert.equal(s.coins,5);assert.equal(s.gems,3);}
  else {assert.equal(Object.values(s.heroShards).reduce((n,x)=>n+x,0),1);assert(Object.values(s.heroUnlocked).every(v=>v===false));}
  const once=earned(s);G.pause(s);const restored=JSON.parse(JSON.stringify(s));G.resume(restored);
  const replay=crossPickup(restored,item,null);
  assert.deepEqual(earned(restored),once);assert(!replay.some(e=>['hero-shard','secret'].includes(e.kind)));
 }
});

test('each optional detour can be taken and rejoined through actual full-course steering without damage',()=>{
 for(const seed of mirrors)for(const kind of optionalKinds){
  const items=course(seed),item=items.find(i=>i.kind===kind),s=G.freshOvergrownExpedition(seed,'detour-'+kind),events=[];
  // Enable existing fragment/cache collision rules only; fork discovery is
  // excluded from this isolated course fixture, never from a saved journey.
  s.forkStage=2;G.begin(s);
  let ticks=0,acted=false;
  while(!s.finished&&ticks++<18000){
   if(s.distance>=item.d-16&&s.distance<=item.d+2.5)steerTo(s,item.lane);else followGold(s,items);
   if(!acted&&s.mode==='running'&&s.distance>=item.d-2.2){G[item.requiredAction](s,events);acted=true;}
   G.fixedStep(s,items,events);
  }
  assert(ticks<18000);assert.equal(s.mode,'won');assert.equal(s.hits,0);assert.equal(s.hp,3);
  assert(s.used.includes(item.id));assert.equal(s.route,'main');
  const awards=events.filter(e=>['hero-shard','secret'].includes(e.kind));
  assert.equal(awards.length,1,kind+' must be an optional attainable detour');
  assert(!events.some(e=>['hit','block','splash','fork'].includes(e.kind)));
 }
});

test('production dispatch admits this exact outward board while untagged and reverse courses stay historical',()=>{
 const board=descriptor(),world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01']};
 assert.deepEqual(B.transitBoardForJourney('WAY-04','latchford','millmere'),board);
 assert.equal(B.transitBoardForJourney('WAY-04','millmere','latchford'),undefined);
 const tagged={...G.freshOvergrownExpedition(17,'versioned-way04'),mode:'paused',transitBoard:board};
 const journey=P.beginJourney(world,'WAY-04',tagged.id,board);assert.deepEqual(journey.journey.transitBoard,board);
 assert(P.sanitizeExpedition(tagged));assert.deepEqual(B.buildExpeditionCourse(tagged),course(17));
 assert.throws(()=>B.buildExpeditionCourse({...tagged,transitBoard:{...board,revision:2}}));
 assert.deepEqual(B.buildExpeditionCourse(G.freshOvergrownExpedition(17,'existing')),G.buildOvergrownCourse(17,2));
 assert.equal(world.at,'latchford');assert.equal(world.gameDays,0);
});

test('WAY04 optional companion guidance is mirrored, action-specific, bounded and never overrides hazards or reveals a hidden cache',()=>{
 for(const seed of seeds){
  const items=course(seed),s=G.freshOvergrownExpedition(seed,'road-hint-'+seed);
  s.transitBoard=descriptor();s.mode='running';s.forkStage=2;
  for(const item of items.filter(i=>i.requiredAction&&!i.secret)){
   const name=item.kind==='snow-sigil'?'SNOW WHITE':item.kind==='guardian-totem'?'GORILLA WHITE':'MADGER BOT';
   const direction=['LEFT','CENTRE','RIGHT'][item.lane+1],action=item.requiredAction.toUpperCase();
   s.x=item.lane*G.LANE_WIDTH;s.distance=item.d-24;s.used=[];
   const before=JSON.stringify(s),originalItems=JSON.stringify(items);
   assert.equal(G.nearbyHint(s,items),`OPTIONAL ${name} FRAGMENT · ${direction} + ${action} · 24m`);
   assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify(items),originalItems);
   // Isolate boundary checks: the next actual road hazard can legitimately
   // take precedence before the player crosses the fragment.
   s.distance=item.d-24.001;assert(!G.nearbyHint(s,[item]).startsWith('OPTIONAL'));
   s.distance=item.d-.01;assert.equal(G.nearbyHint(s,[item]),`OPTIONAL ${name} FRAGMENT · ${direction} + ${action} · 1m`);
   s.distance=item.d;assert(!G.nearbyHint(s,[item]).startsWith('OPTIONAL'));
   s.distance=item.d-12;s.used=[item.id];assert(!G.nearbyHint(s,[item]).startsWith('OPTIONAL'));
   s.used=[];const hazard={id:99999,d:s.distance+8,lane:item.lane,route:'main',kind:'roots',phase:0};
   const open=['LEFT','CENTRE','RIGHT'].filter((_,index)=>index!==item.lane+1).join('/')+' OPEN';
   const hazardPrefix='LOW ROOT CANOPY · BURROW · 8m';
   assert.equal(G.nearbyHint(s,[hazard]),hazardPrefix+' · '+open);
   const full=G.nearbyHint(s,[hazard,...items]);
   assert.ok(full.startsWith(hazardPrefix));
   assert.equal(full,G.nearbyHint(s,[hazard,...items.filter(i=>!i.requiredAction&&!i.secret)]),'Optional loot must not change hazard advice');
   // Both reviewed outward road boards now expose the same optional-fragment
   // hint contract; unsupported revisions and legacy courses still must not.
   s.transitBoard={id:'way02-raised-causeway',revision:1};
   assert.equal(G.nearbyHint(s,[item]),G.nearbyHint({...s,transitBoard:descriptor()},[item]));
   for(const transitBoard of [undefined,{id:'way02-raised-causeway',revision:2},{id:'way04-canal-service-road',revision:2}]){
    s.transitBoard=transitBoard;assert(!G.nearbyHint(s,[item]).startsWith('OPTIONAL'));
   }
   s.transitBoard=descriptor();
  }
  const cache=items.find(i=>i.secret);s.x=cache.lane*G.LANE_WIDTH;s.distance=cache.d-12;s.used=[];
  assert.equal(G.nearbyHint(s,items),'FRESH CLAW MARKS UNDER THE BANK');
  s.distance=cache.d-19;assert(!G.nearbyHint(s,items).includes('CLAW MARKS'));
 }
});

test('WAY04 visible warning controller completes both mirrors and cold physics recovery under sampled HUD and delayed input',()=>{
 const {createRoadPlanner}=require('./visible-road-input.cjs');
 const {renderAction}=require(path.join(dir,'render-observation.js'));
 let runs=0,steps=0,actions=0;
 // Separate deterministic clocks model the published >80ms HUD, observer
 // polling, and delayed control delivery. Only the synthetic visible HUD
 // and actual nearbyHint text reach the QA controller. This is a CPU
 // contract, not trusted browser input, real draws, save-store or device proof.
 for(const seed of mirrors)for(const initialLane of [-1,1])for(const poll of [5,10,15])for(const latency of [0,6,12,24]){
  let s=G.freshOvergrownExpedition(seed,'way04-visible-'+seed+'-'+initialLane+'-'+poll+'-'+latency);
  s.transitBoard=descriptor();s.forkStage=2;G.begin(s);
  let items=course(seed),planner=createRoadPlanner(),ticks=0,steered=false,recovered=false;
  let hud=null,hint='',hudAt=0,pending=null,delivered=0;const events=[];
  while(!s.finished&&ticks++<18000){
   G.fixedStep(s,items,events);steps++;
   if(s.mode!=='running')continue;
   if(!steered){G.steer(s,initialLane);steered=true;}
   if(!recovered&&s.distance>=650){
    assert.equal(pending,null);assert.equal(renderAction(s),'running');
    G.pause(s);const saved=JSON.stringify(s),restored=JSON.parse(saved);
    const restoredItems=C.buildCanalRoadCourse(restored.seed,C.parseCanalRoadBoard(restored.transitBoard));
    assert.deepEqual(restoredItems,items);assert.deepEqual(restored.used,s.used);
    for(let i=0;i<30;i++)G.fixedStep(restored,restoredItems,[]);
    assert.equal(JSON.stringify(restored),saved,'Paused serialization must not advance or consume rewards');
    s=restored;items=restoredItems;G.resume(s);
    planner=createRoadPlanner();recovered=true;hud=null;
   }
   if(pending&&ticks>=pending.due){
    const prior=events.length;G[pending.control==='JUMP'?'jump':'burrow'](s,events);
    assert(events.slice(prior).some(e=>e.kind===(pending.control==='JUMP'?'jump':'slide')),'Delayed input did not trigger its real action');
    pending=null;delivered++;
   }
   const now=ticks*1000/120;
   if(!hud||ticks%10===0){
    hud={distance:Math.floor(s.distance),lane:s.lane,action:renderAction(s),route:s.route};
    hint=G.nearbyHint(s,items);hudAt=now;
   }
   if(ticks%poll!==0||pending||renderAction(s)!=='running')continue;
   const observation={runId:s.id,focused:true,hidden:false,at:now,hudAt,drawAt:now,receivedAt:now,roundTripMs:0,
    renderer:'pbr',graphics:{drawCalls:1,triangles:1},mode:'running',hud,hint};
   const plan=planner.decide(observation,{inputSeconds:latency/120,hostNow:now});
   if(plan){planner.dispatched(plan);pending={due:ticks+latency,control:plan.control};}
  }
  assert(ticks<18000);assert(steered&&recovered&&delivered>=5);
  assert.equal(s.mode,'won');assert.equal(s.distance,1080);assert.equal(s.hits,0);assert.equal(s.hp,3);assert.equal(s.route,'main');
  assert(events.some(e=>e.kind==='jump')&&events.some(e=>e.kind==='slide'),'Exercise both required action classes');
  assert.equal(new Set(s.used).size,s.used.length);assert(s.used.every(id=>items.some(item=>item.id===id)));
  runs++;actions+=delivered;
 }
 assert.equal(runs,48);
 console.log(JSON.stringify({scope:'simulated visible-warning policy and cold physics serialization',runs,steps,actions}));
});
