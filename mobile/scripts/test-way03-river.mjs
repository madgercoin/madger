import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript');
const dir=mkdtempSync(join(tmpdir(),'madger-way03-'));test.after(()=>rmSync(dir,{recursive:true,force:true}));
const source=readFileSync(new URL('../src/game/expedition/river.ts',import.meta.url),'utf8');
const out=join(dir,'river.cjs');writeFileSync(out,ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const { WAY03_RIVER: W, freshRiver, riverChannel, riverObstacles, riverObstaclePose, stepRiver, pauseRiver, resumeRiver, restoreRiver }=require(out);
const tick = (s, course, input, n) => { for (let i = 0; i < n; i++) stepRiver(s,input,course); };
test('route metadata retains outward 58 km and two days; game length is independent',()=>{
 assert.deepEqual([W.routeId,W.from,W.to,W.regionalKm,W.outwardPlanningDays],['WAY-03','reedbank','millmere',58,2]);assert.notEqual(W.length,58000);
});
test('seeded obstacles stay in-channel and never invade docking area',()=>{
 for(let seed=0;seed<100;seed++){const items=riverObstacles(seed);assert.deepEqual(items,riverObstacles(seed));assert.equal(new Set(items.map(i=>i.id)).size,items.length);for(const i of items){const c=riverChannel(i.d);assert(Math.abs(i.x-c.centre)+i.radius<c.halfWidth);assert(i.d<W.berthStart-40);}}
});
test('current opposes movement; throttle and continuous steering move the vessel',()=>{
 const s=freshRiver(1);s.distance=50;tick(s,[],{steer:0,throttle:0},120);assert(s.distance<50);
 tick(s,[],{steer:.3,throttle:1},600);assert(s.distance>50);assert(s.x>0);assert(s.speed>0);assert(s.hull>0);
});
test('pause and exact restore resume the same fixed-step state, without duplicate cargo',()=>{
 const a=freshRiver(42),course=riverObstacles(42);tick(a,course,{steer:.08,throttle:.6},400);pauseRiver(a);const before=JSON.stringify(a);tick(a,course,{steer:1,throttle:1},600);assert.equal(JSON.stringify(a),before);
 const b=restoreRiver(JSON.parse(before));assert.deepEqual(b,a);assert.notEqual(b.used,a.used);resumeRiver(a);resumeRiver(b);tick(a,course,{steer:-.1,throttle:.5},500);tick(b,course,{steer:-.1,throttle:.5},500);assert.deepEqual(b,a);
});
test('bank collision costs hull and cargo is collected once',()=>{
 const s=freshRiver(2);s.x=riverChannel(0).halfWidth-.55;s.vx=4;s.speed=3;stepRiver(s,{steer:1,throttle:1},[]);assert.equal(s.hull,2);assert(s.contactCooldown>0);
 const t=freshRiver(2);const cargo={id:30001,d:0,x:0,radius:.55,kind:'cargo'};tick(t,[cargo],{steer:0,throttle:0},30);assert.equal(t.cargo,1);assert.deepEqual(t.used,[30001]);
});
test('docking requires slow aligned continuous dwell; overshooting or receipt alone cannot win',()=>{
 const s=freshRiver(3);Object.assign(s,{distance:715,x:W.berthX});tick(s,[],{steer:0,throttle:0},W.dwellTicks-1);assert.equal(s.mode,'running');tick(s,[],{steer:0,throttle:0},1);assert.equal(s.mode,'docked');assert.deepEqual(restoreRiver(s),s);
 const b=freshRiver(3);Object.assign(b,{distance:715,x:0});tick(b,[],{steer:0,throttle:0},W.dwellTicks+10);assert.equal(b.mode,'running');assert.equal(b.berthTicks,0);
 const c=freshRiver(3);Object.assign(c,{distance:719.99,speed:10});stepRiver(c,{steer:0,throttle:1},[]);assert.equal(c.mode,'lost');
 assert.equal(restoreRiver({...s,berthTicks:0}),null);assert.equal(restoreRiver({...s,x:0}),null);
});
test('interrupted berth dwell is reset and partial dwell survives exact cold recovery',()=>{
 const s=freshRiver(4);Object.assign(s,{distance:714,x:W.berthX});tick(s,[],{steer:0,throttle:0},100);const b=restoreRiver(s);assert.equal(b.mode,'paused');assert.equal(b.berthTicks,100);resumeRiver(b);tick(b,[],{steer:.2,throttle:0},1);assert.equal(b.berthTicks,0);
});
test('malformed and inconsistent checkpoints fail closed',()=>{
 const s=freshRiver(1);for(const v of [{...s,seed:-1},{...s,revision:2},{...s,x:Infinity},{...s,used:[30001,30001],cargo:2},{...s,used:[999],cargo:1},{...s,cargo:1},{...s,hull:0},{...s,berthTicks:1},{...s,mode:'docked'},{...s,distance:721}])assert.equal(restoreRiver(v),null);
});
test('entire staged course is navigable through continuous input and earned docking, without teleport',()=>{
 for(let seed=0;seed<100;seed++){const s=freshRiver(seed),course=riverObstacles(seed);for(let i=0;i<22000&&s.mode==='running';i++){
 const c=riverChannel(s.distance);
 const target=s.distance>670?W.berthX:c.centre;
 const steer=Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
 const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
 // Once stationary and aligned, stop issuing rudder commands so the berth latch can engage.
 const stable=s.distance>=W.berthStart&&Math.abs(s.x-W.berthX)<.35&&Math.abs(s.vx)<.2;
 stepRiver(s,{steer:stable?0:steer,throttle},course);
 if(i%1000===0){const saved=restoreRiver(s);assert(saved,JSON.stringify(s));if(s.mode==='running')resumeRiver(saved);assert.deepEqual(saved,s);}
 }assert.equal(s.mode,'docked',JSON.stringify(s));assert(s.hull>0);assert(s.tick>W.dwellTicks);}
});


test('moving obstacles share a deterministic bounded pose and use swept collision',()=>{
 const course=riverObstacles(17);const wood=course.find(i=>i.kind==='driftwood');
 for(let tick=0;tick<1200;tick+=17){const pose=riverObstaclePose(wood,tick);assert.deepEqual(pose,riverObstaclePose(wood,tick));assert(Math.abs(pose.x-wood.x)<=.220001);assert(Math.abs(pose.d-wood.d)<=.450001);}
 assert.notDeepEqual(riverObstaclePose(wood,0),riverObstaclePose(wood,120));
 const s=freshRiver(17),pose=riverObstaclePose(wood,0);Object.assign(s,{distance:pose.d,x:pose.x,speed:5});stepRiver(s,{steer:0,throttle:1},course);assert.equal(s.hull,2);assert(s.used.includes(wood.id));tick(s,course,{steer:0,throttle:0},3);assert.equal(s.hull,2);
});
test('canonical reference and prototype route agree without enabling WAY03',async()=>{
 const {readFile}=await import('node:fs/promises');const source=JSON.parse(await readFile(new URL('../public/blackroot/canon/way03-3.4.json',import.meta.url),'utf8'));
 assert.deepEqual(source.route.baseline,{a:'EXT-01',b:'EXT-04',mode:'river',length_km:W.regionalKm,days:W.outwardPlanningDays,conditions:'One upstream day plus docking and current allowance.',id:W.routeId});
 const profile=await readFile(new URL('../src/game/expedition/profile.ts',import.meta.url),'utf8');assert.match(profile,/WAY-03[^\n]+playable:\s*false/);
});

test('river checkpoint obstacle ledger must be dense before serialization',()=>{
 for(const seed of [0,1,29,0xffffffff]){
  const base={...freshRiver(seed),tick:300};
  for(const used of [Array(1),[,30001],[30000,,30001],Array(3),[undefined],[null],[30001,30001],[999],['30001']]){
   const cargo=used.filter(id=>id===30001).length;
   assert.equal(restoreRiver({...base,used,cargo}),null);
  }
  for(const used of [[],[30000],[30001],[30000,30001]]){
   const cargo=used.filter(id=>id===30001).length;
   const restored=restoreRiver({...base,used,cargo});
   assert(restored);
   assert.deepEqual(restored.used,used);
   assert.deepEqual(restoreRiver(JSON.parse(JSON.stringify(restored))),restored);
  }
 }
});

// Replay the same actual helm commands on uninterrupted and cold-restored
// physics. Reconstruct only from serialized, naturally earned checkpoints.
// This is a deterministic simulation contract, not browser or Android proof.
test('repeated cold river recovery preserves earned movement and both terminal outcomes',()=>{
 const {riverCheckpointReachable}=require(out);
 const clamp=n=>Math.max(-1,Math.min(1,n));
 let samples=0,damage=0,cargo=0,losses=0,docked=0,downstream=0,partialBerth=0;
 for(const seed of [0,1,2,17,29,42,123,0xffffffff])for(const shouldDock of [true,false]){
  const course=riverObstacles(seed),a=freshRiver(seed);let b=freshRiver(seed),prior=restoreRiver(b),nextSample=97;
  for(let i=0;i<24000&&a.mode==='running';i++){
   const c=riverChannel(a.distance),target=shouldDock&&a.distance>670?W.berthX:
    a.distance>45&&a.distance<77?course.find(item=>item.kind==='cargo').x:c.centre;
   let steer=clamp((target-a.x)*.7-a.vx*.35-c.crossCurrent*.22);
   let throttle=shouldDock?(a.distance<680?1:a.distance<707?.35:a.distance<712?.18:-1):1;
   // A short genuine upstream braking interval tests signed drift; a sustained
   // rudder command on the loss path exercises real bank contact and damage.
   if(a.tick>=900&&a.tick<1600){steer=clamp((c.centre-a.x)*.7-a.vx*.35);throttle=-1;}
   if(!shouldDock&&a.distance>230)steer=1;
   if(shouldDock&&a.distance>=W.berthStart&&Math.abs(a.x-W.berthX)<.35&&Math.abs(a.vx)<.2)steer=0;
   const input={steer,throttle},before=a.distance;
   stepRiver(a,input,course);stepRiver(b,input,course);
   if(a.distance<before)downstream++;
   if(a.tick>=nextSample||a.mode!=='running'||(a.berthTicks>0&&a.berthTicks%31===0)){
    assert.deepEqual(b,a,`seed ${seed}, tick ${a.tick}`);
    const expected=JSON.parse(JSON.stringify(a));if(expected.mode==='running')expected.mode='paused';
    pauseRiver(b);const durable=JSON.parse(JSON.stringify(b)),restored=restoreRiver(durable);
    assert.deepEqual(restored,expected);assert(riverCheckpointReachable(prior,restored));
    assert.notEqual(restored.used,b.used);prior=restored;b=restored;samples++;
    if(b.berthTicks>0&&b.berthTicks<W.dwellTicks)partialBerth++;
    if(a.mode==='running'){resumeRiver(b);nextSample=a.tick+97+(a.tick%67);}
   }
  }
  assert.deepEqual(b,a);assert.equal(a.mode,shouldDock?'docked':'lost',`seed ${seed}`);
  if(a.mode==='docked')docked++;else losses++;
  damage+=3-a.hull;cargo+=a.cargo;
  const final=JSON.stringify(a);stepRiver(a,{steer:1,throttle:1},course);assert.equal(JSON.stringify(a),final);
 }
 assert.equal(docked,8);assert.equal(losses,8);assert(samples>500);assert(damage>0);assert(cargo>0);assert(downstream>0);assert(partialBerth>0);
});

{
const {riverCheckpointReachable}=require(out);
test('river reachability budgets propulsion, berth dwell, damage cooldown and pickup contact',()=>{
 const start=restoreRiver(freshRiver(29)),firstCargo=riverObstacles(29).find(item=>item.kind==='cargo');
 const cases=[
  {...start,tick:1,speed:1},
  {...start,tick:10,distance:.5},
  {...start,tick:Math.ceil(W.berthStart/(W.step*10.5)),distance:W.berthStart,x:W.berthX,mode:'docked',berthTicks:W.dwellTicks},
  {...start,tick:1,hull:1,contactCooldown:120},
  {...start,tick:10,used:[firstCargo.id],cargo:1},
 ];
 for(const sample of cases){assert(restoreRiver(sample));assert.equal(riverCheckpointReachable(start,sample),false,JSON.stringify(sample));}
 const hit={...start,tick:200,hull:2,contactCooldown:120};
 const tooSoon={...hit,tick:319,hull:1,contactCooldown:120};
 assert(restoreRiver(hit));assert(restoreRiver(tooSoon));assert.equal(riverCheckpointReachable(hit,tooSoon),false);
});
test('river reachability admits actual earned states across short and long save intervals',()=>{
 const clamp=n=>Math.max(-1,Math.min(1,n));
 let samples=0,steps=0,docked=0,lost=0,pickups=0,drift=0,partial=0;
 for(const seed of [0,1,2,17,29,42,123,0xffffffff])for(const mode of ['dock','loss','wandering']){
  const s=freshRiver(seed),origin=restoreRiver(s),course=riverObstacles(seed);let prior=origin,previous=origin;
  let random=seed>>>0;
  for(let i=0;i<26000&&s.mode==='running';i++){
   const c=riverChannel(s.distance),target=s.distance>670?W.berthX:s.distance>45&&s.distance<77?course.find(o=>o.kind==='cargo').x:c.centre;
   let steer=clamp((target-s.x)*.7-s.vx*.35-c.crossCurrent*.22),throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
   if(s.tick>=900&&s.tick<1600){steer=clamp((c.centre-s.x)*.7-s.vx*.35);throttle=-1;}
   if(mode==='loss'&&s.distance>230)steer=1;
   if(mode==='wandering'){
    if(i%71===0)random=(Math.imul(random,1664525)+1013904223)>>>0;
    steer=(random%2001-1000)/1000;throttle=((random>>>12)%2001-1000)/1000;
   }
   if(mode==='dock'&&s.distance>=W.berthStart&&Math.abs(s.x-W.berthX)<.35&&Math.abs(s.vx)<.2)steer=0;
   stepRiver(s,{steer,throttle},course);steps++;
   if(s.distance<previous.distance)drift++;
   const current={...s,used:[...s.used],mode:s.mode==='running'?'paused':s.mode};
   assert(riverCheckpointReachable(previous,current),`single tick ${seed}/${mode}/${s.tick}`);previous=current;
   if(i%137===0||s.mode!=='running'||(s.berthTicks>0&&s.berthTicks%31===0)){
    const saved=restoreRiver(JSON.parse(JSON.stringify(s)));assert(saved);
    assert(riverCheckpointReachable(prior,saved),`interval ${seed}/${mode}/${s.tick}`);
    assert(riverCheckpointReachable(origin,saved),`origin ${seed}/${mode}/${s.tick}`);
    prior=saved;samples++;if(s.berthTicks>0&&s.berthTicks<W.dwellTicks)partial++;
   }
  }
  if(mode==='dock'){assert.equal(s.mode,'docked');docked++;}
  if(mode==='loss'){assert.equal(s.mode,'lost');lost++;}
  pickups+=s.cargo;
 }
 assert.equal(docked,8);assert.equal(lost,8);assert(samples>500);assert(pickups>0);assert(drift>0);assert(partial>0);
 console.log(JSON.stringify({steps,samples,docked,lost,pickups,drift,partial}));
});
}

test('river recovery cannot erase or invent a physical contact cooldown',()=>{
 const {riverCheckpointReachable}=require(out);
 const seed=29,s=freshRiver(seed),course=riverObstacles(seed),origin=restoreRiver(s);
 let prior=origin,beforeHit=null,hit=null,afterHit=null,samples=0;
 for(let i=0;i<2000&&s.mode==='running';i++){
  stepRiver(s,{steer:1,throttle:1},course);
  const current=restoreRiver(s);assert(current);
  if(!hit&&current.hull<prior.hull){beforeHit=prior;hit=current;}
  if(hit&&current.tick===hit.tick+10)afterHit=current;
  if(i%37===0||current.hull<prior.hull||s.mode==='lost'){
   for(let cooldown=0;cooldown<=120;cooldown++){
    const altered=restoreRiver({...current,contactCooldown:cooldown});
    assert(altered);
    assert.equal(riverCheckpointReachable(prior,altered),cooldown===current.contactCooldown,
      'single tick '+current.tick+' cooldown '+cooldown);
   }
   samples++;
  }
  prior=current;
 }
 assert(samples>10);assert(hit&&beforeHit&&afterHit);
 assert.equal(s.mode,'lost');assert.equal(prior.hull,0);
 assert.equal(hit.contactCooldown,120);assert.equal(afterHit.contactCooldown,110);
 for(const start of [beforeHit,hit]){
  assert(riverCheckpointReachable(start,afterHit));
  // The real contact happened too recently for these timer values.
  for(let cooldown=0;cooldown<110;cooldown++)
   assert.equal(riverCheckpointReachable(start,{...afterHit,contactCooldown:cooldown}),false);
 }
 assert(riverCheckpointReachable(origin,prior));
 for(let cooldown=0;cooldown<120;cooldown++)
  assert.equal(riverCheckpointReachable(origin,{...prior,contactCooldown:cooldown}),false,
    'fatal contact must be the last physical step');
});

test('river checkpoints reject lateral jumps and impossible heading changes but admit real helm movement',()=>{
 const {riverCheckpointReachable}=require(out);
 let valid=0,invalid=0,bankContacts=0;
 for(const seed of [0,1,2,17,29,42,123,0xffffffff])for(const direction of [-1,1]){
  const s=freshRiver(seed),course=riverObstacles(seed),origin=restoreRiver(s);
  for(const elapsed of [1,2,5,12]){
   for(const delta of [-1,1]){
    const lateral=restoreRiver({...origin,tick:elapsed,x:delta*(elapsed*W.step*6.2+.02)});
    const heading=restoreRiver({...origin,tick:elapsed,heading:delta*(.48*(1-(1-W.step*3.5)**elapsed)+.01)});
    for(const sample of [lateral,heading]){
     assert(sample);assert.equal(riverCheckpointReachable(origin,sample),false);invalid++;
    }
   }
  }
  let prior=origin;
  for(let i=0;i<2000&&s.mode==='running';i++){
   stepRiver(s,{steer:direction,throttle:1},course);
   const saved=restoreRiver(s);assert(saved);assert(riverCheckpointReachable(prior,saved));valid++;
   if(saved.hull<prior.hull)bankContacts++;
   for(const delta of [-1,1]){
    const altered=restoreRiver({...saved,x:prior.x+delta*.1});
    if(altered){assert.equal(riverCheckpointReachable(prior,altered),false);invalid++;}
   }
   if(i%7===0){
    const blend=W.step*3.5;
    for(const bound of [prior.heading+(-.48-prior.heading)*blend-.001,prior.heading+(.48-prior.heading)*blend+.001]){
     const altered=restoreRiver({...saved,heading:bound});
     if(altered){assert.equal(riverCheckpointReachable(prior,altered),false);invalid++;}
    }
   }
   prior=saved;
  }
  assert.equal(s.mode,'lost');
 }
 assert(valid>1000);assert(invalid>1000);assert(bankContacts>0);
 console.log(JSON.stringify({valid,invalid,bankContacts}));
});
