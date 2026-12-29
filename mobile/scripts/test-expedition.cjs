const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-expedition-test-'));test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','math','animation']){const text=fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8');fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const G=require(path.join(dir,'core.js')),P=require(path.join(dir,'profile.js')),M=require(path.join(dir,'math.js')),A=require(path.join(dir,'animation.js'));
function running(seed=17){const s=G.freshExpedition(seed,'test-'+seed);s.mode='running';return s;}
function at(kind,opts={}){const s=running();s.distance=99.8;Object.assign(s,opts);const item={id:1,d:100,lane:0,kind,route:'main',phase:0};return {s,course:[item],events:[]};}
function stepFor(s,course,seconds,events=[]){for(let i=0;i<Math.round(seconds/G.STEP);i++)G.fixedStep(s,course,events);return events;}
test('150 course seeds are reproducible, bounded, sorted and leave an unobstructed lane',()=>{
 for(let seed=0;seed<150;seed++){const c=G.buildCourse(seed);assert.deepEqual(c,G.buildCourse(seed));assert(c.length<250);assert.equal(new Set(c.map(x=>x.id)).size,c.length);c.forEach((x,i)=>{assert(G.KINDS.includes(x.kind));if(i)assert(c[i-1].d<=x.d);assert(x.d<G.TRACK_LENGTH);});const rows=new Map();for(const x of c.filter(x=>G.HAZARDS.has(x.kind))){const v=rows.get(x.d)||new Set();v.add(x.lane);rows.set(x.d,v);}for(const lanes of rows.values())assert(lanes.size<=2);assert(c.filter(x=>G.HAZARDS.has(x.kind)).every(x=>x.d>=64));}
});
test('steering is continuous and collision follows physical x, not selected lane',()=>{const {s,course,events}=at('boulder');G.steer(s,1);assert.equal(s.x,0);G.fixedStep(s,course,events);assert(s.x>0&&s.x<.03);assert.equal(s.hp,2);const safe=at('boulder',{x:2.15,lane:1});G.steer(safe.s,-1);G.fixedStep(safe.s,safe.course,safe.events);assert.equal(safe.s.hp,3);});
test('jump follows gravity, lands on the surface and cannot stack airborne impulses',()=>{const s=running(),e=[];G.jump(s,e);const initial=s.vy;G.jump(s,e);assert.equal(s.vy,initial);stepFor(s,[],.35,e);assert(s.y>1.2&&s.y<1.8);stepFor(s,[],.6,e);assert.equal(s.y,0);assert.equal(s.vy,0);assert(e.some(x=>x.kind==='land'));});
test('jump avoids low traps and gaps; burrowing avoids overhead roots and drones',()=>{for(const kind of ['saw','gap','crate','mud','boulder']){const {s,course,events}=at(kind,{y:1.4,vy:0});G.fixedStep(s,course,events);assert.equal(s.hp,3,kind);assert.equal(s.mud,0);}for(const kind of ['roots','drone']){const {s,course,events}=at(kind);G.burrow(s,events);G.fixedStep(s,course,events);assert.equal(s.hp,3,kind);}const root=at('roots',{y:1,vy:0});G.fixedStep(root.s,root.course,root.events);assert.equal(root.s.hp,2);});
test('Down starts a bounded burrow, respects cooldown and keeps legacy callers compatible',()=>{
 const s=running(),events=[];G.burrow(s,events);assert.equal(s.slide,.83);assert.equal(s.slideCooldown,1.02);assert.equal(events.length,1);assert.equal(events[0].kind,'slide');
 stepFor(s,[],.2,events);const timer=s.slide;G.burrow(s,events);assert.equal(s.slide,timer);assert.equal(events.filter(e=>e.kind==='slide').length,1);
 stepFor(s,[],.64,events);assert.equal(s.slide,0);assert(s.slideCooldown>0);stepFor(s,[],.2,events);G.slide(s,events);assert.equal(s.slide,.83);assert.equal(G.slide,G.burrow);
 for(const mode of ['ready','countdown','paused','upgrade','won','lost']){const stopped=running();stopped.mode=mode;G.burrow(stopped,[]);assert.equal(stopped.slide,0,mode);}
});
test('airborne Down descends without digging through a gap or gaining immunity',()=>{
 const s=running(),events=[];G.jump(s,events);stepFor(s,[],.2,events);G.burrow(s,events);assert.equal(s.slide,0);assert(s.vy<=-11);assert.equal(events.filter(e=>e.kind==='slide').length,0);
 for(const kind of ['gap','saw','crate','boulder']){const item=at(kind);G.burrow(item.s,item.events);G.fixedStep(item.s,item.course,item.events);assert.equal(item.s.hp,2,kind);}
 const mud=at('mud');G.burrow(mud.s,mud.events);G.fixedStep(mud.s,mud.course,mud.events);assert(mud.s.mud>0);
});
test('hits resolve once, shields consume one charge and immunity prevents stacked damage',()=>{const {s,course,events}=at('boulder',{shields:2,shieldTime:10});stepFor(s,course,.1,events);assert.equal(s.hp,3);assert.equal(s.shields,1);assert.equal(events.filter(e=>e.kind==='block').length,1);const multi=at('crate');multi.course.push({...multi.course[0],id:2});G.fixedStep(multi.s,multi.course,multi.events);assert.equal(multi.s.hp,2);assert.equal(multi.s.hits,1);});
test('extra life revives once, restores grit and grants a safe recovery period',()=>{const {s,course,events}=at('boulder',{hp:1,lives:1});G.fixedStep(s,course,events);assert.equal(s.hp,3);assert.equal(s.lives,0);assert(s.immune>2.9);assert.equal(s.finished,false);assert(events.some(e=>e.kind==='revive'));});
test('dead runs cannot score, move or emit another failure',()=>{const {s,course,events}=at('boulder',{hp:1});G.fixedStep(s,course,events);assert.equal(s.mode,'lost');const before=JSON.stringify(s);G.fixedStep(s,course,events);assert.equal(JSON.stringify(s),before);assert.equal(events.filter(e=>e.kind==='lose').length,1);});
test('pause freezes physics, hazards, upgrade timers and score',()=>{const s=running(),c=G.buildCourse(17),e=[];s.magnet=5;s.shieldTime=6;G.pause(s);const before=JSON.stringify(s);G.advance(s,c,10,G.createClock(),e);assert.equal(JSON.stringify(s),before);assert.equal(e.length,0);G.resume(s);assert.equal(s.mode,'running');});
test('30 and 144 Hz displays produce identical simulation; long stalls pause safely',()=>{const course=G.buildCourse(9),a=running(9),b=running(9),ca=G.createClock(),cb=G.createClock();for(let i=0;i<300;i++)G.advance(a,course,1/30,ca,[]);for(let i=0;i<1440;i++)G.advance(b,course,1/144,cb,[]);assert.deepEqual(a,b);const before=a.distance,hp=a.hp;G.advance(a,course,1.2,ca,[]);assert.equal(a.mode,'paused');assert.equal(a.distance,before);assert.equal(a.hp,hp);});
test('hidden gate needs a burrow and provides a continuous, safe, valuable shortcut',()=>{const s=running(),course=G.buildCourse(17),gate=course.find(i=>i.kind==='burrow');s.distance=gate.d-.2;s.x=gate.lane*G.LANE_WIDTH;s.lane=gate.lane;G.fixedStep(s,course,[]);assert.equal(s.route,'main');const e=[];G.burrow(s,e);G.fixedStep(s,course,e);assert.equal(s.route,'hollow');assert(s.secrets.includes('hollow'));assert(s.score>=500);assert(Math.abs(G.routeOffset(s)-gate.lane*G.LANE_WIDTH)<.05);assert.equal(G.branchOffset(270,180,270,1),0);s.distance=269.99;G.fixedStep(s,course,e);assert.equal(s.route,'main');assert(s.immune>=1.9);});
test('workshop opens by jumping, freezes play and grants a functional upgrade',()=>{const miss=at('workshop');G.fixedStep(miss.s,miss.course,miss.events);assert.equal(miss.s.mode,'running');assert.equal(miss.s.hp,2);const {s,course,events}=at('workshop',{distance:96.5});G.jump(s,events);for(let i=0;i<60&&s.mode==='running';i++)G.fixedStep(s,course,events);assert.equal(s.mode,'upgrade');const d=s.distance;stepFor(s,course,1,events);assert.equal(s.distance,d);G.chooseUpgrade(s,'armor',events);assert.equal(s.shields,2);assert.equal(s.mode,'running');});
test('a vault consumes a real key and cannot be farmed repeatedly',()=>{const {s,course,events}=at('vault',{keys:1});stepFor(s,course,.1,events);assert.equal(s.keys,0);assert.equal(s.lives,1);assert.equal(s.score,1800);assert(s.secrets.includes('sealed-vault'));});
test('magnet reaches adjacent lanes; full life reserves convert to a bonus',()=>{const {s,course,events}=at('gem',{x:2.15,lane:1,magnet:5});G.fixedStep(s,course,events);assert.equal(s.gems,1);const life=at('life',{lives:2});G.fixedStep(life.s,life.course,life.events);assert.equal(life.s.lives,2);assert.equal(life.s.score,750);});
test('finish is banked once and does not use the legacy storage key',()=>{const s=running();s.distance=1079.99;G.fixedStep(s,[],[]);assert.equal(s.mode,'won');const p=P.bankExpedition(P.emptyExpeditionProfile(),s,'2026-10-18T00:00:00Z');assert.equal(p.runs,1);assert.equal(P.bankExpedition(p,s),p);assert(P.EXPEDITION_KEY.includes('expedition'));assert.equal(p.best,2500);});
test('checkpoint roundtrip preserves a seeded interrupted run but restores paused',()=>{const s=running(7);s.magnet=7;stepFor(s,G.buildCourse(7),5);const restored=P.sanitizeExpedition(JSON.parse(JSON.stringify(s)));assert(restored);assert.equal(restored.mode,'paused');G.resume(restored);assert.deepEqual({...s,resumeMode:'running'},restored);});
test('corrupt checkpoints cannot admit impossible routes, infinite scores or invalid health',()=>{assert.equal(P.sanitizeExpedition({version:1,seed:1,distance:Infinity}),null);const s=running();s.route='hollow';s.routeStart=400;s.routeEnd=405;assert.equal(P.sanitizeExpedition(s),null);const p=P.normalizeProfile({version:1,best:-2,gems:NaN,history:[null,{id:'x',date:'no'}],checkpoint:{}});assert.equal(p.best,0);assert.equal(p.gems,0);assert.equal(p.checkpoint,null);});
test('failed writes remain visible; retry saves the latest score without resurrecting the run',async()=>{let fail=false,value=null;const store=P.createExpeditionStore({getItem:async()=>value,setItem:async(k,v)=>{if(fail)throw Error('disk');value=v;}});await store.init();const s=running();await store.checkpoint(s);fail=true;s.distance=1079.99;G.fixedStep(s,[],[]);await store.finish(s);assert(store.getSnapshot().error);assert.equal(store.getSnapshot().profile.runs,1);await store.checkpoint(s);fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);const saved=JSON.parse(value);assert.equal(saved.checkpoint,null);assert.equal(saved.runs,1);});
test('malformed saved JSON is not overwritten by loading, checkpointing or preferences',async()=>{let writes=0;const store=P.createExpeditionStore({getItem:async()=>'{broken',setItem:async()=>{writes++;}});await store.init();assert.equal(store.getSnapshot().ready,false);await store.checkpoint(running());await store.preferences({sound:false});assert.equal(writes,0);assert(store.getSnapshot().error);});
test('twenty scripted runs maintain finite state and bounded retained objects',()=>{for(let n=0;n<20;n++){const s=running(n),c=G.buildCourse(n);for(let tick=0;tick<18000&&!s.finished;tick++){if(tick%144===0)G.steer(s,tick%288===0?-1:1);if(tick%100===0)G.jump(s,[]);if(s.mode==='upgrade')G.chooseUpgrade(s,'armor',[]);G.fixedStep(s,c,[]);for(const key of ['distance','x','y','vx','vy','score','hp','speed'])assert(Number.isFinite(s[key]),key);assert(s.used.length<=c.length);assert(s.hp>=0&&s.hp<=3);}}});
test('all five discoveries and a winning run are reachable with ordinary controls',()=>{
 for(let seed=0;seed<12;seed++){
  const s=running(seed),c=G.buildCourse(seed),e=[];
  for(let tick=0;tick<18000&&!s.finished;tick++){
   if(s.mode==='upgrade')G.chooseUpgrade(s,'armor',e);
   let target=s.lane;
   if(s.route!=='main')target=0;
   else{
    const special=c.find(i=>i.route==='main'&&['burrow','workshop','key','vault'].includes(i.kind)&&i.d-s.distance>-.6&&i.d-s.distance<17&&!s.used.includes(i.id));
    if(special){target=special.lane;if(special.kind==='burrow'&&special.d-s.distance<5&&special.d>=s.distance)G.burrow(s,e);if(special.kind==='workshop'&&special.d-s.distance<4&&s.y===0)G.jump(s,e);}
    else{const next=c.find(i=>i.route==='main'&&G.HAZARDS.has(i.kind)&&i.d-s.distance>-.5&&i.d-s.distance<10);if(next){const blocked=c.filter(i=>G.HAZARDS.has(i.kind)&&i.d===next.d).map(i=>i.lane);target=[-1,0,1].find(l=>!blocked.includes(l));}}
   }
   if(target!==s.lane)G.steer(s,target<s.lane?-1:1);
   G.fixedStep(s,c,e);
  }
  assert.equal(s.mode,'won',`seed ${seed} stopped at ${s.distance}`);
  for(const id of ['hollow','grotto','workshop','sealed-vault','finish-vault'])assert(s.secrets.includes(id),`${id} missing for seed ${seed}`);
  assert(s.score>10000);assert(s.gems>=10);
 }
});
test('geometry transforms remain finite for vertical bones and unusual camera angles',()=>{for(const a of [[0,0,0],[1,2,3]])for(const b of [[0,2,0],[0,-1,0],[4,5,-2]]){const m=M.segment(a,b,.2);assert.equal(m.length,16);assert([...m].every(Number.isFinite));}const t=M.transform(1,2,3),product=M.multiply(M.identity(),t);for(let i=0;i<16;i++)assert(Math.abs(product[i]-t[i])<1e-7);});
test('burst requires earned charge and does not bridge a gap',()=>{const {s,course,events}=at('gap',{energy:99});G.burst(s,events);assert.equal(s.burst,0);s.energy=100;G.burst(s,events);assert.equal(s.energy,0);G.fixedStep(s,course,events);assert.equal(s.hp,2);});

test('stance foot stays locked to the travelling ground instead of skating',()=>{for(const side of [-1,1]){const d=side>0?2.0:.1,a=A.gaitPose(d,side),b=A.gaitPose(d+.01,side);assert(a.stance&&b.stance);assert(Math.abs((b.z-a.z)-.01)<1e-8);}});
test('gait transitions and jump/burrow blends do not snap foot positions',()=>{for(const d of [.27*3.8,3.8]){const a=A.gaitPose(d-1e-5,-1),b=A.gaitPose(d+1e-5,-1);assert(Math.abs(a.z-b.z)<1e-3);assert(Math.abs(a.y-b.y)<1e-3);}assert.equal(A.reactionEnvelope(0),0);assert.equal(A.reactionEnvelope(1.2),0);assert.equal(A.burrowPose(.83).depth,0);assert.equal(A.burrowPose(0).depth,0);});
test('burrow animation dives fully underground and emerges continuously within the original action window',()=>{
 const middle=A.burrowPose(.43,.4),headY=Math.cos(middle.bodyX)*middle.headY-Math.sin(middle.bodyX)*middle.headZ+middle.bodyY-middle.depth;
 assert(middle.depth>2);assert(headY+.75<0,'even the head and ears must be below the surface at mid-burrow');
 let previous=A.burrowPose(.83,0).depth;
 for(let i=1;i<=830;i++){const age=i/1000,p=A.burrowPose(Math.max(0,.83-age),age);assert(Object.values(p).every(Number.isFinite));assert(p.depth>=0&&p.depth<=2.05);assert(Math.abs(p.depth-previous)<.032);previous=p.depth;}
 assert.equal(previous,0);assert.equal(A.burrowPose(.5,.33,true,.35).depth,0,'ledge recovery remains visibly airborne');
});
test('full crouch keeps head and muzzle under the overhead root beam',()=>{const p=A.crouchPose(1,true);const cy=Math.cos(p.bodyX)*p.headY-Math.sin(p.bodyX)*p.headZ+p.bodyY;const rotation=p.bodyX+p.headX;const radius=Math.sqrt((.616*Math.cos(rotation))**2+(.546*Math.sin(rotation))**2);assert(cy+radius<.93);assert(cy>0);});

test('a secret entry extends the burrow without snapping out of the underground pose',()=>{const s=running(),c=G.buildCourse(17),g=c.find(i=>i.kind==='burrow');s.distance=g.d-.1;s.x=g.lane*G.LANE_WIDTH;s.lane=g.lane;s.slide=.4;s.slideAge=.43;const before=A.burrowPose(s.slide,s.slideAge).depth;G.fixedStep(s,c,[]);assert.equal(s.route,'hollow');assert(s.slide>=1.0);assert.equal(A.burrowPose(s.slide,s.slideAge).depth,before);});
test('old sliding checkpoints restore as the same paused burrow without a storage migration',()=>{
 const old=running(7);old.distance=44;old.slide=.42;old.slideAge=.41;old.slideCooldown=.61;
 const restored=P.sanitizeExpedition(JSON.parse(JSON.stringify(old)));assert(restored);assert.equal(restored.mode,'paused');assert.equal(restored.slide,old.slide);assert.equal(restored.slideAge,old.slideAge);assert.equal(restored.slideCooldown,old.slideCooldown);
 const before=A.burrowPose(restored.slide,restored.slideAge);G.advance(restored,[],.3,G.createClock(),[]);assert.deepEqual(A.burrowPose(restored.slide,restored.slideAge),before);
 G.resume(restored);stepFor(restored,[],.5);assert.equal(restored.slide,0);assert.equal(A.burrowPose(restored.slide,restored.slideAge).depth,0);
});
test('finished runs emerge for the result reaction even while their burrow timer is frozen',()=>{
 const remaining=.43,age=.4,paused=A.burrowPose(remaining,age,true,0);
 assert.equal(A.burrowPose(remaining,age,false,0,0).depth,paused.depth);
 let depth=paused.depth;
 for(let tick=1;tick<=240;tick++){const next=A.burrowPose(remaining,age,false,0,tick/1000).depth;assert(next<=depth);assert(depth-next<.014);depth=next;}
 assert.equal(depth,0);assert.equal(A.burrowPose(remaining,age,false,0,2).depth,0);
 assert.deepEqual(A.burrowPose(remaining,age,true,0),paused,'paused and upgrade poses must not consume visual-time emergence');
});


test('Snow White waits for a drone already being hacked instead of wasting an attack',()=>{
 const s=running(),course=[{id:1,d:18,lane:0,kind:'drone',route:'main',phase:0}],events=[];
 G.recruitCompanion(s,'snow',events);G.recruitCompanion(s,'bot',events);
 s.time=1;s.companions.snow.cooldown=.10;s.companions.bot.cooldown=0;
 G.fixedStep(s,course,events);assert.equal(s.companions.bot.targetId,1);
 stepFor(s,course,.16,events);
 assert.equal(s.companions.snow.targetId,null);assert.equal(s.companions.snow.actionRemaining,0);
 stepFor(s,course,.4,events);
 assert.equal(s.companions.bot.actions,1);assert.equal(s.companions.snow.actions,0);
 assert.equal(s.companions.snow.cooldown,0);assert.equal(events.filter(e=>e.kind==='companion-boost').length,1);
});

test('Open Ways retains registered connections and corrected planning days',()=>{
 assert.equal(Object.keys(P.PLACES).length,15);assert.equal(P.WORLD_ROUTES.length,16);
 assert.equal(new Set(P.WORLD_ROUTES.map(r=>r.id)).size,16);
 for(const r of P.WORLD_ROUTES){assert(P.PLACES[r.from]&&P.PLACES[r.to]);assert(r.km>0&&r.days>0);}
 assert.deepEqual(['WAY-09','WAY-10','WAY-11'].map(id=>P.routeById(id).days),[15,6,4]);
 assert.deepEqual(P.availableJourneys('burrow').map(r=>r.id),['WAY-01','WAY-05']);
 assert.equal(P.beginJourney(P.freshWorld(),'WAY-15','unreachable'),null);
});
test('journeys require matching completed runs; failure cannot change location',()=>{
 const original=P.freshWorld(),pending=P.beginJourney(original,'WAY-01','journey-1');
 assert.equal(original.journey,null);assert.equal(pending.at,'burrow');
 assert.equal(P.finishJourney(pending,'other-run',true),pending);
 assert.equal(P.finishJourney(pending,'journey-1',false).at,'burrow');
 const arrived=P.finishJourney(pending,'journey-1',true);
 assert.equal(arrived.at,'latchford');assert.equal(arrived.gameDays,2);assert.deepEqual(arrived.completed,['WAY-01']);
 assert.equal(P.finishJourney(arrived,'journey-1',true),arrived);
 const home=P.beginJourney(arrived,'WAY-01','return-run');assert.equal(home.journey.to,'burrow');
 assert.equal(P.finishJourney(home,'return-run',true).at,'burrow');
});
test('journey checkpoint roundtrip; stale journey is cleared',()=>{
 const pending=P.beginJourney(P.freshWorld(),'WAY-05','travel-5');
 assert.deepEqual(P.normalizeWorld(JSON.parse(JSON.stringify(pending)),'travel-5'),pending);
 assert.equal(P.normalizeWorld(pending,'wrong').journey,null);
 assert.equal(P.normalizeWorld({version:1,at:'__proto__'}).at,'burrow');
 assert.notEqual(P.travelSeed(42,'WAY-01'),P.travelSeed(42,'WAY-05'));
 assert.equal(P.travelSeed(42,'WAY-01'),P.travelSeed(42,'WAY-01'));
});
test('world travel and checkpoint persist atomically; a finished run banks arrival once',async()=>{
 let raw=null;
 const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}});
 await store.init();
 const s=G.freshOvergrownExpedition(42,'journey-atomic');G.begin(s);
 assert.equal(store.depart(s,'WAY-01'),false);
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 assert.equal(store.depart(s,'WAY-01'),true);await store.flush();
 const saved=JSON.parse(raw);assert.equal(saved.world.journey.runId,saved.checkpoint.id);
 const restored=P.normalizeProfile(saved);assert.equal(restored.world.journey.runId,s.id);
 const before=store.getSnapshot(),beforeRaw=raw;
 for(const distance of [0,1,1079.99]){
  await store.finish({...s,mode:'won',finished:true,distance});await store.flush();
  assert.equal(store.getSnapshot(),before);assert.equal(raw,beforeRaw);
 }
 // This transaction fixture supplies a terminal receipt; the physics suite
 // separately exercises actual arrival at the clamped track endpoint.
 s.mode='won';s.finished=true;s.distance=G.TRACK_LENGTH;await store.finish(s);await store.flush();
 assert.equal(JSON.parse(raw).world.at,'latchford');
 await store.finish(s);assert.equal(JSON.parse(raw).world.gameDays,2);
 store.dispose();
});

test('hub supply quest is ordered, proximity checked, durable and rewarded once',async()=>{
 let raw=null;const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async(_k,value)=>{raw=value;}});await store.init();
 assert.equal(store.interactHub('records',[62,28,0]).stage,0);await store.flush();
 assert.equal(store.interactHub('market',[0,-50,0]).stage,0);
 assert.equal(store.interactHub('market',[10,0,0]).stage,1);await store.flush();
 assert.equal(store.interactHub('records',[62,28,0]).stage,1);await store.flush();
 assert.equal(store.interactHub('workshop',[-163,18,0]).stage,2);await store.flush();
 assert.equal(store.interactHub('records',[62,28,0]).stage,3);await store.flush();
 assert.equal(JSON.parse(raw).coins,18);assert.equal(P.normalizeProfile(JSON.parse(raw)).world.hub.stage,3);
 store.interactHub('records',[62,28,0]);await store.flush();assert.equal(JSON.parse(raw).coins,18);
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 await store.saveHubPosition([0,-9,0]);await store.flush();assert.deepEqual(JSON.parse(raw).world.hub.position,[0,-9,0]);store.dispose();
});

test('Burrow departures require current gate interaction, not just a saved visit or quest',async()=>{
 let raw=null;const storage={getItem:async()=>raw,setItem:async(_k,value)=>{raw=value;}};
 let store=P.createExpeditionStore(storage);await store.init();
 const s=G.freshOvergrownExpedition(42,'gate-test');G.begin(s);
 assert.equal(store.depart(s,'WAY-05'),false);
 assert.equal(store.interactHub('gate',[10,0,0]).open,undefined);
 assert.equal(store.depart(s,'WAY-05'),false);
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 store.cancelGateDeparture();assert.equal(store.depart(s,'WAY-05'),false);
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 await store.saveHubPosition([225,0,0]);await store.saveHubPosition([288,0,0]);
 assert.equal(store.depart(s,'WAY-05'),false);
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.equal(store.depart(s,'WAY-05'),false);
 assert.equal(store.interactHub('gate',[288,0,0]).stage,0);await store.flush();
 assert.equal(store.depart(s,'WAY-05'),true);await store.flush();
 s.mode='lost';s.finished=true;await store.finish(s);await store.flush();
 const next=G.freshOvergrownExpedition(43,'gate-retry');G.begin(next);
 assert.equal(store.depart(next,'WAY-05'),false);store.dispose();
});

test('old hub saves gain an unstarted optional errand without changing their main quest or visits',()=>{
 const old={position:[62,28,0],stage:3,visited:['market','workshop','records']};
 const migrated=P.normalizeHub(old);
 assert.equal(migrated.terraceErrand,0);assert.equal(migrated.stage,3);
 assert.deepEqual(migrated.position,old.position);assert.deepEqual(migrated.visited,old.visited);
 for(const invalid of [-1,4,1.5,'2',null,{},Infinity])assert.equal(P.normalizeHub({...old,terraceErrand:invalid}).terraceErrand,0);
});

test('optional terrace provisions require accepted work and the correct elevation, survive reload, and reward once',async()=>{
 let raw=null;const storage={getItem:async()=>raw,setItem:async(_key,value)=>{raw=value;}};
 let store=P.createExpeditionStore(storage);await store.init();
 const use=async(station,position)=>{const reply=store.interactHub(station,position);await store.flush();return reply;};
 assert.equal((await use('garden',[0,135,12])).terraceErrand,0,'A garden visit before acceptance is not a pickup');
 assert.equal((await use('care',[-86,-56,0])).terraceErrand,1);
 assert.equal((await use('care',[-86,-56,0])).terraceErrand,1,'The return requires the actual bundle');
 assert.equal((await use('garden',[0,135,0])).terraceErrand,1,'A lower path cannot reach the terrace resident');
 assert.equal((await use('garden',[8,135,12])).terraceErrand,1,'Proximity is still required at the correct elevation');
 assert.equal((await use('garden',[0,135,12])).terraceErrand,2);
 assert.equal(JSON.parse(raw).coins,0);assert.equal(JSON.parse(raw).world.hub.stage,0);
 store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.deepEqual(store.getSnapshot().profile.world.hub.position,[0,135,12]);
 assert.equal(store.getSnapshot().profile.world.hub.terraceErrand,2);
 assert.equal((await use('garden',[0,135,12])).terraceErrand,2);
 assert.equal((await use('care',[-86,-56,0])).terraceErrand,3);
 assert.equal(JSON.parse(raw).coins,12);
 await use('care',[-86,-56,0]);assert.equal(JSON.parse(raw).coins,12);
 await use('market',[10,0,0]);await use('workshop',[-163,18,0]);await use('records',[62,28,0]);
 assert.equal(JSON.parse(raw).world.hub.stage,3);assert.equal(JSON.parse(raw).world.hub.terraceErrand,3);
 assert.equal(JSON.parse(raw).coins,30,'Both independent one-time rewards remain available');
 assert.equal(await store.buy('armor'),true);assert.equal(JSON.parse(raw).coins,12,'The earned reward remains usable by the established workshop');
 store.dispose();
});

test('a failed optional delivery save cannot double-pay and retries the completed transaction',async()=>{
 let raw=JSON.stringify({...P.emptyExpeditionProfile(),world:{...P.freshWorld(),hub:{position:[-86,-56,0],stage:1,terraceErrand:2,visited:['care','garden']}}}),fail=true;
 const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{if(fail)throw Error('device storage unavailable');raw=value;}});
 await store.init();
 assert.equal(store.interactHub('care',[-86,-56,0]).terraceErrand,3);
 store.interactHub('care',[-86,-56,0]);await store.flush();
 assert.equal(store.getSnapshot().profile.coins,12);assert(store.getSnapshot().error);
 assert.equal(JSON.parse(raw).world.hub.terraceErrand,2,'Failed persistence does not claim durable completion');
 store.interactHub('care',[-86,-56,0]);assert.equal(store.getSnapshot().profile.coins,12);
 fail=false;await store.retry();
 assert.equal(JSON.parse(raw).world.hub.terraceErrand,3);assert.equal(JSON.parse(raw).coins,12);
 store.interactHub('care',[-86,-56,0]);await store.flush();assert.equal(JSON.parse(raw).coins,12);
 store.dispose();
});

test('optional settlement work cannot run during transit or in another canonical location',()=>{
 const base={...P.emptyExpeditionProfile(),world:{...P.freshWorld(),hub:{position:[-86,-56,0],stage:0,terraceErrand:2,visited:['care','garden']}}};
 const elsewhere={...base,world:{...base.world,at:'latchford'}};
 assert.equal(P.hubInteraction(elsewhere,'care',[-86,-56,0]).profile,elsewhere);
 const pending={...base,world:P.beginJourney(base.world,'WAY-01','trip')};
 assert.equal(P.hubInteraction(pending,'care',[-86,-56,0]).profile,pending);
 const checkpoint={...base,checkpoint:running()};
 assert.equal(P.hubInteraction(checkpoint,'care',[-86,-56,0]).profile,checkpoint);
});

test('initial load retries a synchronous adapter failure without losing the durable expedition',async()=>{
 const s=running(41);s.distance=36;s.tick=120;s.score=850;
 const original={...P.emptyExpeditionProfile(),coins:37,best:1234,checkpoint:s};
 const raw=JSON.stringify(original),expected=P.normalizeProfile(original);
 let reads=0,writes=0,notifications=0;
 const store=P.createExpeditionStore({getItem(key){assert.equal(key,P.EXPEDITION_KEY);if(++reads===1)throw Error('bridge not ready');return Promise.resolve(raw);},async setItem(){writes++;}});
 store.subscribe(()=>notifications++);
 const first=store.init();await first;
 assert.equal(store.getSnapshot().ready,false);assert.match(store.getSnapshot().error,/could not be loaded/);
 const retry=store.retry();assert.notEqual(retry,first);await retry;
 assert.equal(reads,2);assert.equal(writes,0);assert.equal(notifications,2);
 assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().error,null);
 assert.deepEqual(store.getSnapshot().profile,expected);
 assert.equal(store.getSnapshot().profile.checkpoint.id,s.id);assert.equal(store.getSnapshot().profile.checkpoint.mode,'paused');
 store.dispose();
});
test('a synchronous reentrant storage adapter and concurrent initialization share exactly one read',async()=>{
 let reads=0,writes=0,inner,release,notifications=0;
 const raw=JSON.stringify({...P.emptyExpeditionProfile(),coins:53,gems:7});
 const gate=new Promise(resolve=>{release=resolve;});
 const store=P.createExpeditionStore({getItem(){if(++reads===1)inner=store.init();return gate;},async setItem(){writes++;}});
 store.subscribe(()=>notifications++);
 const first=store.init(),callers=Array.from({length:50},()=>store.init());
 await Promise.resolve();assert.equal(inner,first);assert(callers.every(p=>p===first));
 assert.equal(reads,1);assert.equal(store.getSnapshot().ready,false);
 release(raw);await Promise.all([first,inner,...callers]);
 assert.equal(reads,1);assert.equal(writes,0);assert.equal(notifications,1);
 assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().profile.coins,53);assert.equal(store.getSnapshot().profile.gems,7);
 store.dispose();
});
test('read rejection, malformed JSON and unsupported versions preserve the record until a successful retry',async()=>{
 for(const bad of [()=>Promise.reject(Error('storage unavailable')),()=>Promise.resolve('{broken'),()=>Promise.resolve('{"version":2}')]){
  let reads=0,writes=0,notifications=0;
  const raw=JSON.stringify({...P.emptyExpeditionProfile(),coins:67});
  const store=P.createExpeditionStore({getItem(){return ++reads===1?bad():Promise.resolve(raw);},async setItem(){writes++;}});
  store.subscribe(()=>notifications++);await store.init();assert.equal(store.getSnapshot().ready,false);assert(store.getSnapshot().error);
  await store.checkpoint(running());await store.preferences({sound:false});assert.equal(writes,0);
  await store.retry();assert.equal(reads,2);assert.equal(writes,0);assert.equal(notifications,2);
  assert.equal(store.getSnapshot().ready,true);assert.equal(store.getSnapshot().error,null);assert.equal(store.getSnapshot().profile.coins,67);
  store.dispose();
 }
});

test('repeated init preserves an acknowledged position and the exact durable receipt',async()=>{
 let raw=null,reads=0,writes=0,notifications=0;
 const store=P.createExpeditionStore({async getItem(){reads++;return raw;},async setItem(_k,v){writes++;raw=v;}});
 await store.init();store.subscribe(()=>notifications++);
 assert.equal(await store.saveHubPosition([0,-9,0]),true);
 const before=store.getSnapshot(),notified=notifications;
 await Promise.all(Array.from({length:50},()=>store.init()));
 assert.equal(store.getSnapshot(),before);assert.equal(notifications,notified);
 assert.equal(await store.saveHubPosition([0,-9,0]),true);
 assert.equal(reads,1);assert.equal(writes,1);
 assert.deepEqual(JSON.parse(raw).world.hub.position,[0,-9,0]);store.dispose();
});
test('repeated init during a pending checkpoint cannot reload stale progress or clear saving',async()=>{
 const original={...P.emptyExpeditionProfile(),coins:47};let raw=JSON.stringify(original),reads=0,writes=0,release;
 const gate=new Promise(resolve=>{release=resolve;});
 const store=P.createExpeditionStore({async getItem(){reads++;return raw;},async setItem(_k,v){writes++;await gate;raw=v;}});
 await store.init();
 const s=running(61);s.distance=36;s.tick=120;s.score=850;
 const write=store.checkpoint(s);
 try{
  await Promise.all(Array.from({length:50},()=>store.init()));
  assert.equal(reads,1);assert.equal(store.getSnapshot().saving,true);
  assert.deepEqual(store.getSnapshot().profile.checkpoint,s);
  assert.equal(store.getSnapshot().profile.coins,47);
 }finally{release();await write;}
 assert.equal(await write,true);assert.equal(writes,1);
 assert.equal(store.getSnapshot().saving,false);
 assert.deepEqual(JSON.parse(raw).checkpoint,s);store.dispose();
});
test('repeated init cannot discard a failed checkpoint before retry and cold recovery',async()=>{
 let raw=JSON.stringify({...P.emptyExpeditionProfile(),coins:27}),reads=0,writes=0,fail=true;
 const storage={async getItem(){reads++;return raw;},async setItem(_k,v){writes++;if(fail)throw Error('disk');raw=v;}};
 const store=P.createExpeditionStore(storage);await store.init();
 const s=running(71);s.distance=48;s.tick=150;s.score=930;
 assert.equal(await store.checkpoint(s),false);
 const before=store.getSnapshot();assert.match(before.error,/Progress is in memory only/);
 await store.init();
 assert.equal(store.getSnapshot(),before);assert.equal(reads,1);
 assert.deepEqual(store.getSnapshot().profile.checkpoint,s);
 fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);
 assert.equal(writes,2);assert.equal(reads,1);
 assert.deepEqual(JSON.parse(raw).checkpoint,s);store.dispose();
 const cold=P.createExpeditionStore(storage);await cold.init();
 assert.equal(reads,2);assert.equal(cold.getSnapshot().profile.coins,27);
 assert.equal(cold.getSnapshot().profile.checkpoint.id,s.id);
 assert.equal(cold.getSnapshot().profile.checkpoint.mode,'paused');
 assert.equal(cold.getSnapshot().profile.checkpoint.distance,48);cold.dispose();
});

test('invalid live Burrow samples cannot reset an elevated saved pose or quest progress',async()=>{
 let raw=null,writes=0;
 const storage={getItem:async()=>raw,setItem:async(_key,value)=>{writes++;raw=value;}};
 let store=P.createExpeditionStore(storage);await store.init();
 assert.equal(store.interactHub('care',[-86,-56,0]).terraceErrand,1);await store.flush();
 assert.equal(store.interactHub('garden',[0,135,12]).terraceErrand,2);await store.flush();
 const before=store.getSnapshot(),saved=raw,count=writes;
 for(const invalid of [null,undefined,{},[],[0,0],[0,0,0,0],[NaN,0,0],[0,Infinity,0],
   [0,0,-.01],[0,0,18.01],[293.001,0,0],[-293.001,0,0],[0,220.001,0],[0,-220.001,0],['0',0,0],[295,0,0]]){
   assert.equal(await store.saveHubPosition(invalid),false);
   assert.equal(store.getSnapshot(),before);assert.equal(writes,count);assert.equal(raw,saved);
   assert.deepEqual(P.normalizeHub({position:invalid}).position,[0,-9,0],'legacy migration fallback remains unchanged');
 }
 store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.deepEqual(store.getSnapshot().profile.world.hub.position,[0,135,12]);
 assert.equal(store.getSnapshot().profile.world.hub.terraceErrand,2);
 assert.equal(store.interactHub('care',[-86,-56,0]).terraceErrand,3);await store.flush();
 store.interactHub('care',[-86,-56,0]);await store.flush();
 assert.equal(JSON.parse(raw).coins,12);store.dispose();
});

test('Burrow position bounds retain exact accepted values and reject out-of-bounds gate interactions',async()=>{
 let raw=null,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{writes++;raw=value;}});await store.init();
 for(const position of [[293,0,0],[-293,0,0],[0,220,0],[0,-220,0],[0,135,12],[0,0,18],[0,-9,0]]){
   assert.equal(await store.saveHubPosition(position),true);
   assert.deepEqual(JSON.parse(raw).world.hub.position,position);
 }
 const before=store.getSnapshot(),saved=raw,count=writes;
 for(const position of [[294,0,0],[295,0,0],[288,0,-1]]){
   assert.equal(store.interactHub('gate',position).open,undefined);
   assert.equal(store.getSnapshot(),before);assert.equal(writes,count);assert.equal(raw,saved);
 }
 const s=G.freshOvergrownExpedition(42,'invalid-gate-position');G.begin(s);
 assert.equal(store.depart(s,'WAY-05'),false);store.dispose();
});

test('a rejected Burrow movement sample leaves the current valid gate departure intact',async()=>{
 let raw=null,writes=0;
 const store=P.createExpeditionStore({getItem:async()=>raw,setItem:async(_key,value)=>{writes++;raw=value;}});await store.init();
 assert.equal(store.interactHub('gate',[288,0,0]).open,'map');await store.flush();
 const before=store.getSnapshot(),count=writes;
 assert.equal(await store.saveHubPosition([NaN,0,0]),false);
 assert.equal(store.getSnapshot(),before);assert.equal(writes,count);
 const s=G.freshOvergrownExpedition(42,'valid-gate-position');G.begin(s);
 assert.equal(store.depart(s,'WAY-05'),true);await store.flush();
 assert.equal(JSON.parse(raw).world.journey.runId,s.id);store.dispose();
});

test('all local position validators reject incomplete tuples before collision or proximity math',()=>{
 const specs=[
  ['Burrow',[0,135,12],[0,-9,0],P.hubPositionAllowed,p=>P.normalizeHub({position:p})],
  ['Latchford',[-114,5,0],P.LATCHFORD_SPAWN,P.latchfordPositionAllowed,p=>P.normalizeLatchford({position:p,stage:2})],
  ['Reedbank',[-120,-8,2.4],P.REEDBANK_SPAWN,p=>P.reedbankPositionAllowed(p,2),p=>P.normalizeReedbank({version:1,position:p,stage:2})],
  ['Millmere',[0,-7,1.2],P.MILLMERE_SPAWN,P.millmerePositionAllowed,p=>P.normalizeMillmere({version:1,position:p,stage:1})],
 ];
 for(const [name,valid,spawn,allow,normalize] of specs){
  assert.equal(allow(valid),true,name);assert.deepEqual(normalize(valid).position,valid,name);
  for(let i=0;i<3;i++){
   const sparse=valid.slice();delete sparse[i];
   const bypass=valid.slice();bypass[i]=NaN;bypass.every=()=>true;
   for(const bad of [sparse,bypass,...[undefined,NaN,Infinity,null,'0'].map(v=>valid.map((n,j)=>i===j?v:n))]){
    assert.equal(allow(bad),false,name);
    assert.deepEqual(normalize(bad).position,spawn,name);
   }
  }
 }
 assert.equal(P.nearMillmereStation('departure',[0,,1.2]),false);
 assert.equal(P.nearMillmereStation('departure',[0,-7,1.2]),true);
});

test('incomplete Latchford pose cannot advance the briefing or overwrite a durable position',async()=>{
 const world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,
  settlements:{latchford:P.normalizeLatchford({position:[-114,5,0],stage:2})}};
 let raw=JSON.stringify({...P.emptyExpeditionProfile(),world}),writes=0;
 const storage={getItem:async()=>raw,setItem:async(_k,v)=>{writes++;raw=v;}};
 let store=P.createExpeditionStore(storage);await store.init();
 const before=store.getSnapshot(),saved=raw;
 for(const pose of [[-114,,0],[,5,0]]){
  assert.equal(await store.saveLatchfordPosition(pose),false);
  assert.equal(store.interactLatchford('guide',pose).stage,2);
  assert.equal(store.getSnapshot(),before);assert.equal(writes,0);assert.equal(raw,saved);
 }
 assert.equal(store.interactLatchford('guide',[-114,5,0]).stage,3);await store.flush();
 assert.equal(writes,1);store.dispose();store=P.createExpeditionStore(storage);await store.init();
 assert.equal(store.getSnapshot().profile.world.settlements.latchford.stage,3);
 assert.deepEqual(store.getSnapshot().profile.world.settlements.latchford.position,[-114,5,0]);store.dispose();
});

test('incomplete Reedbank pose cannot prepare the basket or persist a broken kitchen coordinate',async()=>{
 const world={...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,
  settlements:{reedbank:P.normalizeReedbank({version:1,position:[-120,-8,2.4],stage:2})}};
 let raw=JSON.stringify({...P.emptyExpeditionProfile(),world}),writes=0;
 const storage={getItem:async()=>raw,setItem:async(_k,v)=>{writes++;raw=v;}};
 let store=P.createExpeditionStore(storage);await store.init();
 const before=store.getSnapshot(),saved=raw;
 for(const pose of [[,-3.175,2.4],[-112.15,,2.4]]){
  assert.equal(await store.saveReedbankPosition(pose),false);
  assert.equal(store.interactReedbank('wash',pose).stage,2);
  assert.equal(store.getSnapshot(),before);assert.equal(writes,0);assert.equal(raw,saved);
 }
 const wash=[-112.15,-3.175,2.4];
 assert.equal(store.interactReedbank('wash',wash).stage,3);await store.flush();
 assert.equal(writes,1);store.dispose();store=P.createExpeditionStore(storage);await store.init();
 const local=store.getSnapshot().profile.world.settlements.reedbank;
 assert.equal(local.stage,3);assert.equal(local.carrying,'prepared');assert.deepEqual(local.position,wash);store.dispose();
});

test('same-frame and low-altitude actions cannot overlap jump and ground burrow',()=>{
 const s=running(),events=[];
 G.jump(s,events);const launched={...s};G.jump(s,events);
 assert.deepEqual(s,launched);assert.equal(events.filter(e=>e.kind==='jump').length,1);
 G.burrow(s,events);assert.equal(s.slide,0);assert.equal(s.slideCooldown,0);assert.equal(s.vy,-11);
 assert.equal(events.filter(e=>e.kind==='slide').length,0);
 stepFor(s,[],.1,events);assert.equal(s.y,0);assert.equal(s.vy,0);
 G.burrow(s,events);assert.equal(s.slide,.83);assert.equal(events.filter(e=>e.kind==='slide').length,1);
 for(const vy of [-4,4]){
  const low=running(),e=[];low.y=.06;low.vy=vy;low.jumpBuffer=.1;
  G.burrow(low,e);assert.equal(low.slide,0);assert.equal(low.slideCooldown,0);assert.equal(low.vy,-11);assert.equal(low.jumpBuffer,0);assert.equal(e.length,0);
 }
 const deck=running(),deckEvents=[];deck.y=.9;deck.groundHeight=.9;deck.x=G.LANE_WIDTH;deck.lane=1;
 G.burrow(deck,deckEvents);assert.equal(deck.lane,0);assert.equal(deck.y,.9);assert.equal(deck.slide,0);
 G.jump(deck,deckEvents);assert.equal(deck.vy,8.7);assert.equal(deck.groundHeight,0);
 const deckLaunch={...deck};G.jump(deck,deckEvents);assert.deepEqual(deck,deckLaunch);assert.equal(deckEvents.filter(e=>e.kind==='jump').length,1);
 G.burrow(deck,deckEvents);assert.equal(deck.vy,-11);assert.equal(deck.slide,0);
 const late=running();late.y=.3;late.vy=-4;G.jump(late,[]);assert.equal(late.jumpBuffer,.12);
});

test('late descent buffers until physical landing, including a raised deck',()=>{
 for(const height of [0,.9]){
  const s=running(),e=[];s.y=height+.01;s.vy=-3;s.groundHeight=height;
  let course=[];
  if(height){s.distance=105;s.x=G.LANE_WIDTH;s.lane=1;course=[{id:1,d:100,lane:1,kind:'bonus-ledge',route:'main',phase:0}];}
  G.jump(s,e);assert.equal(s.vy,-3);assert.equal(s.jumpBuffer,.12);assert.equal(e.length,0);
  G.fixedStep(s,course,e);assert.equal(s.vy,8.7);assert.equal(s.jumpBuffer,0);
  assert.equal(e.filter(x=>x.kind==='jump').length,1);
 }
});
test('gap rescue retires burrowing and buffered actions without awarding a deliberate jump',()=>{
 for(const courseRevision of [undefined,1,2])for(const guard of [false,true]){
  const {s,course,events}=at('gap',{courseRevision,y:.12,vy:-2,slide:.5,slideAge:.33,slideCooldown:.8,jumpBuffer:.1,time:1.2,lastJumpAt:1});
  if(guard)Object.assign(s.companions.gorilla,{timeLeft:10,charges:3,cooldown:0});
  G.fixedStep(s,course,events);assert.equal(s.y,.35);assert.equal(s.vy,6);
  assert.equal(s.slide,0);assert.equal(s.slideAge,0);assert.equal(s.jumpBuffer,0);assert.equal(s.lastJumpAt,-100);
  assert.equal(s.hp,guard?3:2);assert.equal(s.companions.gorilla.charges,guard?2:0);
  stepFor(s,[],.2,events);assert(!G.actionSatisfied(s,'jump'));assert(!G.actionSatisfied(s,'burrow'));
  assert.equal(events.filter(x=>x.kind==='jump').length,0);
 }
});

test('zero-height downward velocity resolves contact and restores input',()=>{
 for(const courseRevision of [undefined,1,2])for(const board of [undefined,'overgrown'])for(const queued of [false,true]){
  const s=running(),events=[];Object.assign(s,{courseRevision,board,y:0,vy:-3,time:1.2});
  if(queued)G.jump(s,events);
  G.fixedStep(s,[],events);
  assert.equal(s.vy,queued?8.7:0);assert.equal(s.jumpBuffer,0);
  assert.equal(events.filter(e=>e.kind==='jump').length,queued?1:0);
  assert.equal(events.filter(e=>e.kind==='land').length,0);
  if(!queued){G.burrow(s,events);assert.equal(s.slide,.83);}
 }
});
test('active immunity protects grit but does not bypass physical gap recovery',()=>{
 for(const courseRevision of [undefined,1,2])for(const board of [undefined,'overgrown'])for(const guard of [false,true]){
  const {s,course,events}=at('gap',{courseRevision,board,y:.12,vy:-2,slide:.5,slideAge:.33,slideCooldown:.8,jumpBuffer:.1,time:1.2,lastJumpAt:1,immune:.5,shields:1,shieldTime:10,score:350});
  if(guard)Object.assign(s.companions.gorilla,{timeLeft:10,charges:3,cooldown:0});
  G.fixedStep(s,course,events);
  assert.equal(s.y,.35);assert.equal(s.vy,6);assert.equal(s.slide,0);assert.equal(s.slideAge,0);
  assert.equal(s.jumpBuffer,0);assert.equal(s.lastJumpAt,-100);assert.equal(s.hp,3);assert.equal(s.hits,0);
  assert.equal(s.shields,1);assert.equal(s.score,350);assert.equal(s.companions.gorilla.charges,guard?3:0);
  assert.deepEqual(s.used,[1]);assert.equal(events.filter(e=>e.kind==='block').length,1);
  stepFor(s,course,.2,events);assert(!G.actionSatisfied(s,'jump'));assert(!G.actionSatisfied(s,'burrow'));
  assert.equal(events.filter(e=>e.kind==='block').length,1);
 }
});


test('workshop requires deliberate jump attribution and preserves an earned jump on cold recovery',()=>{
 for(const lastJumpAt of [undefined,-100,3,6,NaN,Infinity]){
  const {s,course,events}=at('workshop',{time:5,y:1,vy:0,lastJumpAt});
  G.fixedStep(s,course,events);assert.equal(s.mode,'running');assert(!s.secrets.includes('workshop'));assert.equal(s.score,0);
 }
 const {s,course,events}=at('workshop',{time:5,y:1,vy:0,lastJumpAt:4.8,lastHurt:4.9});
 G.fixedStep(s,course,events);assert.equal(s.mode,'running');assert.equal(s.score,0);
 const approach=at('workshop',{distance:96.5,time:5});
 G.jump(approach.s,approach.events);stepFor(approach.s,[],.2,approach.events);
 const restored=P.sanitizeExpedition(JSON.parse(JSON.stringify(approach.s)));
 assert(restored);assert.equal(restored.lastJumpAt,5);G.resume(restored);
 for(let i=0;i<60&&restored.mode==='running';i++)G.fixedStep(restored,approach.course,approach.events);
 assert.equal(restored.mode,'upgrade');assert(restored.secrets.includes('workshop'));assert.equal(restored.score,500);
 for(const timestamp of [-1,Infinity,NaN,6]){
  const invalid=P.sanitizeExpedition({...approach.s,lastJumpAt:timestamp});assert(invalid);assert.equal(invalid.lastJumpAt,-100);
 }
 const historical=P.sanitizeExpedition(running());assert(historical);assert.equal(historical.lastJumpAt,undefined);
});

test('a real terrace landing consumes the old jump before walking off the edge',()=>{
 const deck={id:1,kind:'bonus-ledge',route:'main',d:100,lane:1,phase:0};
 for(const courseRevision of [undefined,1,2])for(const distance of [105.4,105.6]){
  const s=running(),events=[];Object.assign(s,{courseRevision,distance,time:5,x:G.LANE_WIDTH,lane:1,y:.9,groundHeight:.9});
  G.jump(s,events);let landed=false,walked=false;
  for(let i=0;i<140;i++){
   G.fixedStep(s,[deck],events);
   if(events.some(e=>e.kind==='land')&&s.groundHeight===.9){landed=true;assert.equal(s.lastJumpAt,-100);}
   if(landed&&s.groundHeight===0&&s.y>.65&&s.time-5<.85){walked=true;assert(!G.actionSatisfied(s,'jump'));}
   if(s.y===0&&s.vy===0)break;
  }
  assert(landed&&walked,'must exercise a real landing and early fall');
 }
});
test('grounded cold recovery retires prior jump while a buffered new jump earns its own timestamp',()=>{
 const grounded=running();Object.assign(grounded,{time:5,lastJumpAt:4.8});
 const recovered=P.sanitizeExpedition(grounded);assert(recovered);assert.equal(recovered.lastJumpAt,-100);
 const old=P.sanitizeExpedition(running());assert(old);assert.equal(old.lastJumpAt,undefined);
 for(const height of [0,.9]){
  const s=running(),events=[];Object.assign(s,{time:5,distance:height?104:20,y:height+.04,vy:-2,lastJumpAt:4.8,x:height?G.LANE_WIDTH:0,lane:height?1:0});
  const course=height?[{id:1,kind:'bonus-ledge',route:'main',d:100,lane:1,phase:0}]:[];
  G.jump(s,events);assert(s.jumpBuffer>0);
  for(let i=0;i<8&&s.vy<=0;i++)G.fixedStep(s,course,events);
  assert(s.vy>0);assert(s.lastJumpAt>5);assert.equal(events.filter(e=>e.kind==='jump').length,1);
 }
});
