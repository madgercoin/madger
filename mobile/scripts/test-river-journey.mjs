import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-river-world-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
for(const f of ['river','river-session','river-journey','profile','core','companions','transit-boards','math'])writeFileSync(join(dir,f+'.js'),ts.transpileModule(readFileSync(new URL('../src/game/expedition/'+f+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const R=require(join(dir,'river.js')),J=require(join(dir,'river-journey.js')),P=require(join(dir,'profile.js')),G=require(join(dir,'core.js'));
const {RiverSession}=require(join(dir,'river-session.js'));
const fresh=()=>({...P.emptyExpeditionProfile(),coins:67,world:{...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,settlements:{latchford:P.normalizeLatchford({stage:4}),reedbank:P.normalizeReedbank(null)}}});
const round=x=>JSON.parse(JSON.stringify(x));
test('outward eligibility requires actual prior arrival and idle road state, not optional Kitchen completion',()=>{
 const p=fresh(),j=J.beginRiverJourney(p,'voyage1',29);assert(j);assert.equal(j.state.mode,'paused');assert.equal(p.world.settlements.reedbank.stage,0);
 for(const blocked of [P.emptyExpeditionProfile(),{...p,world:{...p.world,at:'millmere'}},{...p,world:{...p.world,completed:[]}},{...p,checkpoint:G.freshExpedition(1,'road')},{...p,completedIds:['voyage1']},{...p,world:{...p.world,journey:{runId:'road',routeId:'WAY-02',from:'reedbank',to:'latchford'}}}])assert.equal(J.beginRiverJourney(blocked,'voyage1',29),null);
 assert.equal(P.routeById('WAY-03').playable,false);assert.equal(P.beginJourney(p.world,'WAY-03','road'),null);
 assert.equal(J.beginRiverJourney(p,'',29),null);assert.equal(J.beginRiverJourney(p,'voyage1',-1),null);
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
