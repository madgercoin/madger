const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-companions-test-'));test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','math','gl','companion-models']){fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const C=require(path.join(dir,'companions.js')),G=require(path.join(dir,'core.js')),P=require(path.join(dir,'profile.js')),Models=require(path.join(dir,'companion-models.js'));
function run(seed=17){const s=G.freshExpedition(seed,'companions-'+seed);s.mode='running';return s;}
function support(s,id){G.recruitCompanion(s,id,[]);s.companions[id].joinedAt=s.time-1;s.companions[id].cooldown=0;}
function item(kind,id=1,d=100,lane=0,route='main'){return {kind,id,d,lane,route,phase:0};}
function steps(s,course,seconds,e=[]){for(let i=0;i<Math.round(seconds/G.STEP);i++)G.fixedStep(s,course,e);return e;}
function recorder(){const calls=[];const check=v=>{if(typeof v==='number')assert(Number.isFinite(v));else if(Array.isArray(v)||ArrayBuffer.isView(v))for(const n of v)check(n);};return {calls,shape:(...args)=>{args.forEach(check);calls.push(args);},add:(...args)=>{args.forEach(check);calls.push(args);}};}
test('all three companions have distinct, isolated state and requested roles',()=>{const s=run();assert.notEqual(s.companions.snow,s.companions.bot);assert.equal(C.COMPANIONS.snow.role,'ATTACK');assert.equal(C.COMPANIONS.gorilla.role,'DEFENSE');assert.equal(C.COMPANIONS.bot.role,'TECH BOOST');assert.equal(C.companionId('toString'),null);assert.equal(C.companionId('madger-bot'),'bot');});
test('companion encounters exist in every seeded world without changing baseline item identity',()=>{for(let seed=0;seed<100;seed++){const c=G.buildCourse(seed);for(const id of C.COMPANION_IDS)assert(c.some(i=>C.companionId(i.kind)===id));assert.equal(c.filter(i=>C.companionId(i.kind)).length,7);assert(c.some(i=>i.route==='hollow'&&i.kind==='madger-bot'));assert.equal(c.find(i=>i.id===0).kind,'coin');}});
test('actual course pickup recruits once, even over many collision ticks',()=>{const s=run(),e=[];s.distance=99.8;steps(s,[item('madger-bot')],.2,e);assert.equal(s.companions.bot.arrivals,1);assert.equal(e.filter(x=>x.kind==='companion-join').length,1);assert(s.energy>=45&&s.energy<46);assert.equal(s.used.length,1);});
test('recruitment is disallowed while paused or finished',()=>{for(const mode of ['paused','ready','upgrade','won','lost']){const s=run();s.mode=mode;G.recruitCompanion(s,'bot',[]);assert.equal(s.companions.bot.timeLeft,0);assert.equal(s.energy,0);}});
test('Snow White visibly winds up and strikes only once at contact',()=>{const s=run(),e=[],c=[item('crate')];s.distance=80;support(s,'snow');G.fixedStep(s,c,e);assert(s.companions.snow.actionRemaining>0);assert.equal(s.used.length,0);steps(s,c,.15,e);assert.equal(s.used.length,0);steps(s,c,.4,e);assert(s.used.includes(1));assert.equal(s.companions.snow.actions,1);assert.equal(s.score,125);assert.equal(e.filter(x=>x.kind==='companion-attack').length,1);steps(s,c,2,e);assert.equal(s.score,125);});
test('Snow cannot attack terrain, vaults, keys or rewards',()=>{for(const kind of ['boulder','gap','steam','saw','roots','vault','coin','key']){const s=run();s.distance=80;support(s,'snow');steps(s,[item(kind)],.5);assert.equal(s.companions.snow.targetId,null,kind);assert.equal(s.companions.snow.actions,0);}});
test('Snow targets the current route and collision corridor, not off-lane scenery',()=>{const s=run();s.distance=80;support(s,'snow');steps(s,[item('crate',1,100,1),item('drone',2,99,0,'hollow')],.5);assert.equal(s.companions.snow.targetId,null);});
test('a route change cancels an attack instead of striking another branch',()=>{const s=run();s.distance=180;support(s,'snow');const c=[item('crate',1,200)];G.fixedStep(s,c,[]);assert.equal(s.companions.snow.targetId,1);s.route='hollow';s.routeStart=180;s.routeEnd=270;s.routeSide=1;steps(s,c,.5);assert.equal(s.companions.snow.targetId,null);assert.equal(s.companions.snow.actions,0);assert.equal(s.score,0);});
test('a recovered forged target cannot remove a vault or grant an attack reward',()=>{const s=run(),e=[];s.distance=80;support(s,'snow');Object.assign(s.companions.snow,{targetId:1,targetD:100,targetRoute:'main',actionRemaining:.51,resolved:false});steps(s,[item('vault')],.2,e);assert.equal(s.used.length,0);assert.equal(s.score,0);assert.equal(s.companions.snow.targetId,null);});
test('Snow and Bot reserve shared drone targets and cannot double-bank destruction',()=>{const s=run(),e=[];s.distance=80;support(s,'snow');support(s,'bot');steps(s,[item('drone')],1.4,e);assert.equal(s.companions.snow.actions,1);assert.equal(s.companions.bot.actions,0);assert.equal(s.score,125);assert.equal(e.filter(x=>x.kind==='companion-attack'||x.kind==='companion-boost').length,1);});
test('Gorilla intercepts damage before consuming an ordinary shield',()=>{const s=run(),e=[];s.distance=99.8;s.shields=2;s.shieldTime=12;support(s,'gorilla');G.fixedStep(s,[item('boulder')],e);assert.equal(s.hp,3);assert.equal(s.hits,0);assert.equal(s.shields,2);assert.equal(s.companions.gorilla.charges,2);assert.equal(s.companions.gorilla.actions,1);assert(e.some(x=>x.kind==='companion-guard'));});
test('Gorilla rescues a broken ledge with a real save charge',()=>{const s=run();s.distance=99.8;support(s,'gorilla');G.fixedStep(s,[item('gap')],[]);assert.equal(s.hp,3);assert(s.y>=.35);assert(s.vy>0);assert.equal(s.companions.gorilla.charges,2);assert(s.immune>=.79);});
test('three guard saves are bounded; a fourth unprotected collision hurts',()=>{const s=run(),e=[];support(s,'gorilla');for(let i=0;i<4;i++){s.distance=99.8+i*10;s.immune=0;s.companions.gorilla.cooldown=0;G.fixedStep(s,[item('boulder',i+1,100+i*10)],e);}assert.equal(s.companions.gorilla.charges,0);assert.equal(s.companions.gorilla.actions,3);assert.equal(s.hp,2);assert.equal(s.hits,1);});
test('overlapping hazards do not consume multiple guard charges in one tick',()=>{const s=run();s.distance=99.8;support(s,'gorilla');G.fixedStep(s,[item('crate'),item('boulder',2)],[]);assert.equal(s.companions.gorilla.charges,2);assert.equal(s.hp,3);});
test('Bot grants and regenerates bounded energy, attracts gems and extends earned burst',()=>{const s=run();s.distance=99.8;support(s,'bot');assert.equal(s.energy,45);steps(s,[item('gem',1,100,1)],.5);assert.equal(s.gems,1);assert(s.energy>52);s.energy=100;G.burst(s,[]);assert.equal(s.burst,3.6);assert.equal(s.energy,0);steps(s,[],1);assert(s.energy>2.4&&s.energy<2.6);s.energy=99.9;steps(s,[],1);assert.equal(s.energy,100);});
test('Bot hacks electronics but does not erase stone, gaps or treasure',()=>{for(const kind of ['drone','steam','saw']){const s=run();s.distance=80;support(s,'bot');steps(s,[item(kind)],.8);assert.equal(s.companions.bot.actions,1,kind);assert.equal(s.score,80);}for(const kind of ['boulder','gap','vault','key','heart']){const s=run();s.distance=80;support(s,'bot');steps(s,[item(kind)],.8);assert.equal(s.companions.bot.actions,0,kind);}});
test('refreshes are capped, retain one follower and preserve accumulated assists',()=>{const s=run();support(s,'snow');const c=s.companions.snow;c.actions=4;c.timeLeft=6;c.followX=-.93;G.recruitCompanion(s,'snow',[]);assert.equal(c,s.companions.snow);assert.equal(c.timeLeft,18);assert.equal(c.actions,4);assert.equal(c.followX,-.93);assert.equal(c.arrivals,2);support(s,'gorilla');s.companions.gorilla.charges=0;G.recruitCompanion(s,'gorilla',[]);assert.equal(s.companions.gorilla.charges,3);});
test('expiration clears combat targets and charges and stops Bot energy',()=>{const s=run(),e=[];for(const id of C.COMPANION_IDS){support(s,id);s.companions[id].timeLeft=G.STEP*.5;}const energy=s.energy;G.fixedStep(s,[],e);for(const id of C.COMPANION_IDS){assert.equal(s.companions[id].timeLeft,0);assert.equal(s.companions[id].targetId,null);}assert.equal(s.companions.gorilla.charges,0);assert.equal(s.energy,energy);assert.equal(e.filter(x=>x.kind==='companion-leave').length,3);});
test('pause, workshop and long stalls freeze every companion and power timer',()=>{for(const mode of ['paused','upgrade']){const s=run();for(const id of C.COMPANION_IDS)support(s,id);s.mode=mode;const before=JSON.stringify(s);G.advance(s,[],.2,G.createClock(),[]);assert.equal(JSON.stringify(s),before);}const s=run();support(s,'bot');const c=JSON.stringify(s.companions),energy=s.energy;G.advance(s,[],1,G.createClock(),[]);assert.equal(s.mode,'paused');assert.equal(JSON.stringify(s.companions),c);assert.equal(s.energy,energy);});
test('legacy checkpoints gain no phantom companions or boosts',()=>{const s=run();delete s.companions;s.distance=30;s.energy=22;const recovered=P.sanitizeExpedition(s);assert(recovered);assert.deepEqual(recovered.companions,C.freshCompanions());assert.equal(recovered.energy,22);});
test('mid-attack checkpoint recovery preserves the contact time and exact resulting state',()=>{const s=run(),course=G.buildCourse(17);s.distance=58;support(s,'snow');support(s,'bot');steps(s,course,.16);assert(s.companions.snow.actionRemaining>0);const copy=P.sanitizeExpedition(JSON.parse(JSON.stringify(s)));assert(copy);G.resume(copy);steps(s,course,1.4);steps(copy,course,1.4);assert.deepEqual(copy,s);assert.equal(copy.companions.snow.actions,1);});
test('active companion simulations are identical at 30 and 144 display Hz',()=>{const a=run(),b=run();for(const id of C.COMPANION_IDS){support(a,id);support(b,id);}const ca=G.createClock(),cb=G.createClock(),c=G.buildCourse(17);for(let i=0;i<180;i++)G.advance(a,c,1/30,ca,[]);for(let i=0;i<864;i++)G.advance(b,c,1/144,cb,[]);assert.deepEqual(a,b);});
test('corrupt companion data cannot create infinite power, invalid targets or extra charges',()=>{const s=run();s.distance=100;s.time=10;s.companions.bot.timeLeft=Infinity;s.companions.gorilla.timeLeft=999;s.companions.gorilla.charges=99;s.companions.snow.timeLeft=12;s.companions.snow.targetId=999999;s.companions.snow.actionRemaining=.5;const a=P.sanitizeExpedition(s);assert.equal(a.companions.bot.timeLeft,0);assert.equal(a.companions.gorilla.timeLeft,16);assert.equal(a.companions.gorilla.charges,3);assert.equal(a.companions.snow.targetId,null);assert.equal(a.companions.snow.actionRemaining,0);});
test('quadruped stance is ground-locked and wrap/stance boundaries are continuous',()=>{const a=C.pawCycle(.1,0,true),b=C.pawCycle(.11,0,true);assert(a.stance&&b.stance);assert(Math.abs(b.z-a.z-.01)<1e-9);for(const d of [.22*3.4,3.4]){const l=C.pawCycle(d-1e-6,0,true),r=C.pawCycle(d+1e-6,0,true);assert(Math.abs(l.z-r.z)<.001);assert(Math.abs(l.y-r.y)<.001);}});
test('all three rigs generate finite, animated three-dimensional geometry',()=>{for(const id of C.COMPANION_IDS){const a=recorder(),b=recorder();Models.drawCompanion(a,id,{x:0,y:0,z:0,time:1,distance:0,running:false});Models.drawCompanion(b,id,{x:0,y:0,z:0,time:1.31,distance:0,running:false});assert(a.calls.length>20);assert(a.calls.length<200);assert.notEqual(JSON.stringify(a.calls),JSON.stringify(b.calls),id+' is static');}});
test('team poses remain finite while attacking, defending, hacking and rejoining a secret path',()=>{const s=run();s.distance=204;s.time=20;s.route='hollow';s.routeStart=180;s.routeEnd=270;s.routeSide=1;for(const id of C.COMPANION_IDS){support(s,id);Object.assign(s.companions[id],{joinedAt:18,targetId:1,targetD:215,targetX:0,targetRoute:'hollow',actionRemaining:C.COMPANIONS[id].actionDuration*.60});}const r=recorder();Models.drawTeam(r,s,20,false,d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1,d=>Math.sin(d/34)*.12);assert(r.calls.length>150&&r.calls.length<500);});
test('companion foley is valid mono PCM with nonempty signal and no clipped samples',()=>{for(const name of ['snow-bark.wav','gorilla-guard.wav','bot-hack.wav']){const b=fs.readFileSync(path.join(__dirname,'../assets/audio/expedition',name));assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.readUInt16LE(22),1);assert.equal(b.readUInt32LE(40),b.length-44);let peak=0;for(let i=44;i<b.length;i+=2)peak=Math.max(peak,Math.abs(b.readInt16LE(i)));assert(peak>5000&&peak<30000);}});


test('Bot face has no protruding fang geometry',()=>{const r=recorder();Models.drawCompanion(r,'bot',{x:0,y:0,z:0,time:0,distance:0,running:false});const head=r.calls.filter(c=>c.length===12&&c[11]&&c[11][13]>.9);assert(head.length>5);assert(!head.some(c=>c[0]==='cone'),'robot face contains a fang cone');assert.equal(Models.COMPANION_ART_CONTRACT.bot.signatureFangs,0);});

test('Gorilla rear pads and toes lift together during the return stroke',()=>{function feet(distance){const r=recorder();Models.drawCompanion(r,'gorilla',{x:0,y:0,z:0,time:0,distance,running:true});return {pad:r.calls.find(c=>c[0]==='sphere'&&c[2]>0&&c[5]===.18&&c[6]===.10&&c[7]===.25),toes:r.calls.filter(c=>c[0]==='sphere'&&c[2]>0&&c[5]===.035&&c[6]===.047&&c[7]===.060)};}const stance=feet(1.326),swing=feet(3.026);assert(stance.pad&&swing.pad);assert(swing.pad[3]-stance.pad[3]>.20);for(const pose of [stance,swing]){assert.equal(pose.toes.length,5);for(const toe of pose.toes)assert(Math.abs(toe[3]-pose.pad[3]-.001)<1e-9);}});

test('exhausted Gorilla finishes his brace then releases the hero slot',()=>{const s=G.freshOvergrownExpedition(17,'guard-exit',{snow:G.HERO_SHARD_TARGET,gorilla:G.HERO_SHARD_TARGET,bot:G.HERO_SHARD_TARGET});s.mode='running';support(s,'gorilla');s.companions.gorilla.charges=1;s.distance=99.8;const e=[];G.fixedStep(s,[item('boulder')],e);assert.equal(s.hp,3);assert.equal(s.companions.gorilla.charges,0);assert(s.companions.gorilla.actionRemaining>0);steps(s,[],1.5,e);assert.equal(s.companions.gorilla.timeLeft,0);assert.equal(e.filter(x=>x.kind==='companion-leave').length,1);s.heroCharge=100;assert.equal(G.activateHero(s,'snow',e),true);});

test('manual companion readiness matches activation and preserves the charged support on cold recovery',()=>{
 for(const id of C.COMPANION_IDS){
  const make=()=>{const s=G.freshOvergrownExpedition(17,'manual-'+id,{snow:G.HERO_SHARD_TARGET,gorilla:G.HERO_SHARD_TARGET,bot:G.HERO_SHARD_TARGET});s.mode='running';s.heroCharge=100;return s;};
  for(const alter of [s=>s.mode='countdown',s=>s.mode='paused',s=>s.mode='fork',s=>s.finished=true,s=>s.heroUnlocked[id]=false,s=>s.heroCharge=99,s=>s.heroCharge=NaN,s=>s.heroCharge=Infinity,s=>s.heroCharge=101,s=>s.companions.snow.timeLeft=1,s=>s.companions.bot.timeLeft=NaN]){
   const s=make();alter(s);const before=JSON.stringify(s),events=[];
   assert.equal(G.canActivateHero(s,id),false);assert.equal(G.activateHero(s,id,events),false);
   assert.equal(JSON.stringify(s),before);assert.equal(events.length,0);
  }
  const s=make(),events=[];assert.equal(G.canActivateHero(s,id),true);assert.equal(G.activateHero(s,id,events),true);
  assert.equal(s.heroCharge,0);assert.equal(s.companions[id].arrivals,1);assert.equal(s.companions[id].timeLeft,C.COMPANIONS[id].duration);
  assert.equal(events.filter(e=>e.kind==='companion-join').length,1);
  assert.equal(G.canActivateHero(s,id),false);assert.equal(G.activateHero(s,id,events),false);
  const expected=JSON.stringify(s),saved={ready:true,saving:false,error:null,profile:{...P.emptyExpeditionProfile(),checkpoint:JSON.parse(expected)}};
  assert.equal(P.roadDecisionContinuation(saved,s,expected,null),'hold');
  assert.equal(P.roadDecisionContinuation(saved,s,expected,false),'reject');
  assert.equal(P.roadDecisionContinuation(saved,s,expected,true),'release');
  const cold=P.sanitizeExpedition(JSON.parse(expected));assert.ok(cold);assert.equal(cold.mode,'paused');
  assert.equal(cold.heroCharge,0);assert.deepEqual(cold.companions[id],s.companions[id]);
  G.resume(cold);assert.equal(G.canActivateHero(cold,id),false);
 }
});


test('frame-local terrace queries preserve complete direct-step state and events across authored routes',()=>{
 const advanceReference=(s,course,seconds,clock,events)=>{
  clock.accumulator+=seconds;
  while(clock.accumulator>=G.STEP-1e-9){
   G.fixedStep(s,course,events);
   clock.accumulator=Math.max(0,clock.accumulator-G.STEP);
   if(s.mode!=='running'&&s.mode!=='countdown'){clock.accumulator=0;break;}
  }
 };
 for(const seed of [0,17,0xffffffff])for(const revision of [1,2]){
  const course=G.buildOvergrownCourse(seed,revision),inventory=JSON.stringify(course);
  const locations=[{d:139.94,route:'main',stage:0,lane:0},{d:449.94,route:'rootway',stage:1,lane:0},{d:454.94,route:'main',stage:1,lane:0},
   ...course.filter(i=>i.kind==='bonus-ledge').map(i=>({d:i.d-.5,route:i.route,stage:i.d<455?1:2,lane:i.lane,terrace:true}))];
  for(const loc of locations)for(const team of [[],['snow','gorilla','bot']]){
   const s=G.freshOvergrownExpedition(seed,'terrace-comparison');
   Object.assign(s,{mode:'running',courseRevision:revision,distance:loc.d,route:loc.route,forkStage:loc.stage,majorPath:'rootway',routeStart:loc.d<455?140:455,routeEnd:loc.route==='main'?0:loc.d<455?450:900,lane:loc.lane,x:loc.lane*G.LANE_WIDTH,immune:1.5});
   if(loc.terrace)Object.assign(s,{y:.96,vy:-.4});
   for(const id of team)support(s,id);
   const reference=structuredClone(s),a=G.createClock(),b=G.createClock(),actual=[],expected=[];
   for(const seconds of [1/144,1/144,1/30,1/60,.05,.1,.2]){
    G.advance(s,course,seconds,a,actual);
    if(reference.mode==='running'||reference.mode==='countdown')advanceReference(reference,course,seconds,b,expected);
    else b.accumulator=0;
    assert.deepEqual(s,reference);
    assert.deepEqual(a,b);
    assert.deepEqual(actual,expected);
   }
  }
  assert.equal(JSON.stringify(course),inventory);
 }
});

test('the terrace subset is prepared only for advancing frames, once per frame, and never retained between calls',()=>{
 const course=G.buildOvergrownCourse(17),counts={find:0,filter:0};
 Object.defineProperty(course,'find',{value:function(fn){counts.find++;return Array.prototype.find.call(this,fn);}});
 Object.defineProperty(course,'filter',{value:function(fn){counts.filter++;return Array.prototype.filter.call(this,fn);}});
 const s=G.freshOvergrownExpedition(17,'terrace-query-budget');s.mode='running';
 for(const id of C.COMPANION_IDS){support(s,id);s.companions[id].cooldown=10;}
 const clock=G.createClock();G.advance(s,course,G.STEP/2,clock,[]);
 assert.deepEqual(counts,{find:0,filter:0});
 G.advance(s,course,.05-G.STEP/2,clock,[]);
 assert.equal(s.tick,6);
 assert.deepEqual(counts,{find:0,filter:1});
 const edited=[],p=run(),c=G.createClock();G.advance(p,edited,G.STEP,c,[]);
 edited.push(item('bonus-ledge',1,100,1));
 Object.assign(p,{distance:103,lane:1,x:G.LANE_WIDTH,y:.9,vy:0,groundHeight:.9});
 G.advance(p,edited,G.STEP,c,[]);
 assert.equal(p.groundHeight,.9);
 edited.length=0;
 G.advance(p,edited,G.STEP,c,[]);
 assert.equal(p.groundHeight,0);
});


test('frame-local collision prefix preserves ordered rewards, hazards and irregular inventories',()=>{
 const advanceReference=(s,course,seconds,clock,events)=>{
  if(s.mode!=='running'&&s.mode!=='countdown'){clock.accumulator=0;return;}
  clock.accumulator+=seconds;
  while(clock.accumulator>=G.STEP-1e-9){
   G.fixedStep(s,course,events);
   clock.accumulator=Math.max(0,clock.accumulator-G.STEP);
   if(s.mode!=='running'&&s.mode!=='countdown'){clock.accumulator=0;break;}
  }
 };
 const prefix=Array.from({length:80},(_,i)=>item('coin',i+1000,i*10));
 const overlap=[item('coin',1,800),item('gem',2,800),item('crate',3,800),item('shield',4,800.2),item('gap',5,802)];
 const ordered=[...prefix,...overlap,item('coin',6,810)];
 const irregular=[...prefix,item('coin',6,810),...overlap];
 for(const initial of [798.5,799.5,800,802])for(const course of [ordered,irregular,G.buildCourse(17)]){
  const s=run(),reference=run(),a=G.createClock(),b=G.createClock(),actual=[],expected=[];
  for(const state of [s,reference]){
   state.distance=initial;state.immune=1.5;
   for(const id of C.COMPANION_IDS)support(state,id);
  }
  const original=JSON.stringify(course);
  for(const duration of [1/144,1/144,1/60,.05,.1,.2]){
   G.advance(s,course,duration,a,actual);
   advanceReference(reference,course,duration,b,expected);
   assert.deepEqual(s,reference);
   assert.deepEqual(a,b);
   assert.deepEqual(actual,expected);
  }
  assert.equal(JSON.stringify(course),original);
 }
 // Replacing or editing a course between calls must not retain an old prefix.
 const c=ordered.slice(),s=run(),reference=run(),a=G.createClock(),b=G.createClock(),actual=[],expected=[];
 s.distance=reference.distance=799.8;
 G.advance(s,c,.05,a,actual);advanceReference(reference,c,.05,b,expected);
 c.unshift(item('gem',999,s.distance+.15));
 G.advance(s,c,.05,a,actual);advanceReference(reference,c,.05,b,expected);
 assert.deepEqual(s,reference);assert.deepEqual(a,b);assert.deepEqual(actual,expected);
});
