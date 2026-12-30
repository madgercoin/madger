import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-atlas-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
for(const f of ['atlas-plan','river','river-session','river-journey','river-boundary','profile','core','companions','canal-road-course','transit-boards','math']){
 const source=readFileSync(new URL('../src/game/expedition/'+f+'.ts',import.meta.url),'utf8');
 writeFileSync(join(dir,f+'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const P=require(join(dir,'profile.js')),A=require(join(dir,'atlas-plan.js'));
const bible=JSON.parse(readFileSync(new URL('../docs/world-bible.json',import.meta.url),'utf8'));
test('Atlas coordinates, local-only sites and all scheduled outward legs match the Bible',()=>{
 const places=Object.fromEntries(Object.entries(bible.communities).map(([key,{id,...place}])=>[key,place]));
 assert.equal(Object.keys(places).length,15);
 assert.deepEqual(P.PLACES,places);
 assert.equal(bible.routes.length,16);
 const routes=P.WORLD_ROUTES.map(({id,from,to,km,days,mode})=>({id,from,to,km,days,mode}));
 assert.deepEqual(routes,bible.routes);
 assert.equal(P.freshWorld().at,'burrow');
});
test('companion display names and gameplay functions match the shared cast',()=>{
 const {COMPANIONS}=require(join(dir,'companions.js'));
 for(const id of ['snow','bot','gorilla']){
  assert.equal(COMPANIONS[id].name,bible.heroes[id].name);
  assert.equal(COMPANIONS[id].role,bible.heroes[id].role);
 }
});
test('day gate directs the player to the map without advancing time or creating a journey',()=>{
 const profile={...P.emptyExpeditionProfile(),world:P.freshWorld()};
 const {profile:next,reply}=P.hubInteraction(profile,'gate',[288,0,0]);
 assert.equal(reply.open,'map');
 assert.equal(next.world.gameDays,0);
 assert.equal(next.world.at,'burrow');
 assert.equal(next.world.journey,null);
 assert.deepEqual(next.world.completed,[]);
});
const ids=plan=>plan.legs.map(leg=>leg.routeId);
const reedbank=()=>({...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5});
test('initial itinerary prefers the shorter supported road and does not mutate the save',()=>{
 const w=P.freshWorld(),before=JSON.stringify(w);
 const p=A.planAtlasJourney(w,'millmere',true);
 assert.deepEqual(ids(p),['WAY-01','WAY-04']);assert.equal(p.days,5);assert.equal(p.km,78);
 assert.deepEqual(A.planAtlasJourney(w,'burrow',true),{legs:[],km:0,days:0});
 assert.equal(JSON.stringify(w),before);
});
test('earned river is the shortest outward option, never a reverse itinerary',()=>{
 const w=reedbank(),p=A.planAtlasJourney(w,'millmere',true);
 assert.deepEqual(ids(p),['WAY-03']);assert.equal(p.days,2);assert.equal(p.km,58);
 assert.equal(p.legs[0].prototypeReturn,false);
 const back=A.planAtlasJourney({...w,at:'millmere',visited:[...w.visited,'millmere'],completed:[...w.completed,'WAY-03']},'reedbank',true);
 assert.deepEqual(ids(back),['WAY-04','WAY-02']);assert.equal(back.days,6);
 assert.equal(back.legs[0].prototypeReturn,true);assert.equal(back.legs[1].prototypeReturn,false);
});
test('disabled river support and missing prior causeway proof cannot produce a direct voyage',()=>{
 for(const [world,supported] of [[reedbank(),false],[{...reedbank(),completed:['WAY-01']},true],[{...reedbank(),visited:['burrow','latchford']},true]]){
  assert.deepEqual(ids(A.planAtlasJourney(world,'millmere',supported)),['WAY-02','WAY-04']);
 }
});
test('unfinished locations and a pending journey do not yield invented departures',()=>{
 for(const id of ['crownrest','ossara','nacre','aurel','hushvale','cinder','kettle','lumen','bellwater'])
  assert.equal(A.planAtlasJourney(P.freshWorld(),id,true),null);
 const active={...P.freshWorld(),journey:{runId:'r',routeId:'WAY-01',from:'burrow',to:'latchford'}};
 assert.equal(A.planAtlasJourney(active,'latchford',true),null);
});
test('every proposed leg obeys the actual existing departure selector at its hypothetical stop',()=>{
 for(const source of Object.keys(P.PLACES))for(const target of Object.keys(P.PLACES))for(const supported of [false,true]){
  const w={...P.freshWorld(),at:source,visited:['burrow',source],completed:source==='reedbank'?['WAY-02']:[]};
  const before=JSON.stringify(w),plan=A.planAtlasJourney(w,target,supported);
  if(!plan)continue;
  let state=w,km=0,days=0;
  for(const leg of plan.legs){
   const route=P.availableMapJourneys(state,supported).find(r=>r.id===leg.routeId);
   assert(route);assert.equal(leg.from,state.at);assert.equal(leg.to,P.destination(state.at,route));
   assert.equal(leg.prototypeReturn,leg.from===route.to);assert.equal(leg.km,route.km);assert.equal(leg.days,route.days);
   if(route.id==='WAY-03')assert.equal(leg.from,'reedbank');
   km+=leg.km;days+=leg.days;state={...state,at:leg.to,visited:[...new Set([...state.visited,leg.to])],completed:[...new Set([...state.completed,leg.routeId])]};
  }
  assert.equal(state.at,target);assert.equal(plan.km,km);assert.equal(plan.days,days);assert.equal(JSON.stringify(w),before);
 }
});

test('Records House planning offers an outward river itinerary instead of the shorter road',()=>{
 const w=P.freshWorld(),before=JSON.stringify(w);
 assert.deepEqual(ids(A.planAtlasJourney(w,'millmere',true)),['WAY-01','WAY-04']);
 const p=A.planAtlasRiverArrival(w,true);
 assert.deepEqual(ids(p),['WAY-01','WAY-02','WAY-03']);assert.equal(p.days,7);assert.equal(p.km,140);
 assert.equal(JSON.stringify(w),before);
});
test('a road arrival at Millmere can plan a fresh outward voyage without reverse river travel',()=>{
 const w={...P.freshWorld(),at:'millmere',visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5};
 const p=A.planAtlasRiverArrival(w,true);
 assert.deepEqual(ids(p),['WAY-04','WAY-02','WAY-03']);assert.equal(p.days,8);assert.equal(p.km,150);
 assert.equal(p.legs[0].prototypeReturn,true);assert.equal(p.legs[2].prototypeReturn,false);
 assert.equal(w.completed.includes('WAY-03'),false);
});
test('eligible Reedbank has a direct river itinerary; unavailable support and pending road journeys remain blocked',()=>{
 const w=reedbank();assert.deepEqual(ids(A.planAtlasRiverArrival(w,true)),['WAY-03']);
 assert.equal(A.planAtlasRiverArrival(w,false),null);
 assert.equal(A.planAtlasRiverArrival({...w,journey:{runId:'r',routeId:'WAY-02',from:'reedbank',to:'latchford'}},true),null);
 assert.equal(A.planAtlasRiverArrival({...w,at:'bellwater'},true),null);
});
test('every proposed Records House itinerary ends in the legal outward river and preserves source progress',()=>{
 for(const at of Object.keys(P.PLACES))for(const earned of [false,true]){
  const w={...P.freshWorld(),at,visited:['burrow',at],completed:earned?['WAY-02']:[]};
  const before=JSON.stringify(w),p=A.planAtlasRiverArrival(w,true);
  if(!p){assert.equal(P.availableMapJourneys(w,true).length,0);continue;}
  let state=w,km=0,days=0;
  for(const leg of p.legs){
   const route=P.availableMapJourneys(state,true).find(r=>r.id===leg.routeId);assert(route);
   assert.equal(leg.from,state.at);assert.equal(leg.to,P.destination(state.at,route));assert.equal(leg.prototypeReturn,leg.from===route.to);
   km+=route.km;days+=route.days;state={...state,at:leg.to,visited:[...new Set([...state.visited,leg.to])],completed:[...new Set([...state.completed,leg.routeId])]};
  }
  assert.equal(p.legs.at(-1).routeId,'WAY-03');assert.equal(p.legs.at(-1).from,'reedbank');assert.equal(state.at,'millmere');
  assert.equal(p.km,km);assert.equal(p.days,days);assert.equal(JSON.stringify(w),before);
 }
});

test('session itinerary continues until actual destination or earned outward arrival, not planning alone',()=>{
 const road={target:'millmere',outwardRiver:false},river={target:'millmere',outwardRiver:true};
 assert.equal(A.remainingAtlasIntent(null,'burrow','needs-river'),null);
 assert.equal(A.remainingAtlasIntent(road,'latchford','needs-river'),road);
 assert.equal(A.remainingAtlasIntent(road,'millmere','needs-river'),null);
 for(const place of ['burrow','latchford','reedbank','millmere']){
  assert.equal(A.remainingAtlasIntent(river,place,'needs-river'),river);
  assert.equal(A.remainingAtlasIntent(river,place,'journey-active'),river);
  for(const status of ['ready','earned-away','notices-read','complete'])assert.equal(A.remainingAtlasIntent(river,place,status),null);
 }
});

test('the guided 100 km passage requires the lodge and a separate journey back',()=>{
 const start=P.freshWorld();
 assert.equal(A.planAtlasJourney(start,'crownrest',true),null);
 const plan=A.planAtlasJourney(start,'crownrest',true,true);
 assert.deepEqual(plan.legs.map(l=>l.routeId),['WAY-01','WAY-06','WAY-07']);
 assert.equal(plan.days,13);assert.equal(plan.km,216);
 assert.deepEqual(start,P.freshWorld());
 const arrived={...start,at:'crownrest',gameDays:13,visited:['burrow','latchford','willowmere','crownrest'],completed:plan.legs.map(l=>l.routeId)};
 assert.equal(P.beginJourney(arrived,'WAY-07','invalid'),null);
 const home=A.planAtlasJourney(arrived,'burrow',true,true);
 assert.deepEqual(home.legs.map(l=>l.routeId),['WAY-07','WAY-06','WAY-01']);
 assert.equal(home.legs[0].prototypeReturn,true);
 const river=A.planAtlasRiverArrival(arrived,true,true);
 assert.deepEqual(river.legs.map(l=>l.routeId),['WAY-07','WAY-06','WAY-02','WAY-03']);
 assert.equal(river.days,16);
 assert.equal(A.planAtlasJourney({...arrived,completed:[]},'willowmere',true,true),null);
});
