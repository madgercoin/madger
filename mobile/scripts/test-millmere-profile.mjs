import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMillmereLayout,MILLMERE_STATIONS,MILLMERE_SPAWN} from '../public/blackroot/millmere-layout.mjs';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-millmere-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
for(const f of ['river','river-journey','profile','core','companions','canal-road-course','transit-boards','math'])writeFileSync(join(dir,f+'.js'),ts.transpileModule(readFileSync(new URL('../src/game/expedition/'+f+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const P=require(join(dir,'profile.js')),R=require(join(dir,'river.js')),G=require(join(dir,'core.js'));
const W=R.WAY03_RIVER;
const layout=createMillmereLayout(JSON.parse(readFileSync(new URL('../public/blackroot/canon/millmere-3.0.json',import.meta.url))));
const p0=()=>({...P.emptyExpeditionProfile(),coins:67,world:{...P.freshWorld(),at:'millmere',visited:['burrow','latchford','reedbank','millmere'],completed:['WAY-01','WAY-02','WAY-03'],gameDays:7,settlements:{reedbank:P.normalizeReedbank(null)}},riverArrival:{runId:'earned-river',report:{direction:'reedbank-to-millmere',waterMark:{datum:'staged-channel',surfaceY:0},passengers:['MADGER'],berth:{courseId:W.id,x:W.berthX,distance:W.berthStart,dwellTicks:W.dwellTicks}}}});
const pos=[-8,-6,1.2],exit=[0,-7,1.2];
test('host and measured scene agree across public room boundaries and station sightlines',()=>{
 assert.deepEqual(P.MILLMERE_WALL_BOXES,layout.wallSegments.map(w=>w.box));assert.deepEqual(P.MILLMERE_CLOSED_DOORS,layout.closedDoors.map(d=>d.box));assert.deepEqual(P.MILLMERE_SPAWN,MILLMERE_SPAWN);
 let samples=0;for(let x=-12.5;x<=12.5;x+=.125)for(let n=-9.5;n<=9.5;n+=.125){
 const p=[x,n,1.2],allowed=layout.groundAt(...p)!==null;
 assert.equal(P.millmerePositionAllowed(p),allowed,JSON.stringify(p));
 if(allowed){assert.equal(P.millmereRoomAt(p),layout.roomAt(x,n));const station=layout.nearestStation({x,n,h:1.2});for(const q of MILLMERE_STATIONS)assert.equal(P.nearMillmereStation(q.id,p),station?.id===q.id,JSON.stringify(p));}samples++;
 }assert(samples>30000);
});
test('arrival evidence and idle location jointly gate entry and interaction',()=>{
 const p=p0();assert(P.millmereEligible(p));assert(P.millmereEligible(P.normalizeProfile(p)));
 for(const bad of [{...p,riverArrival:undefined},{...p,world:{...p.world,completed:['WAY-02']}},{...p,world:{...p.world,at:'reedbank'}},{...p,checkpoint:G.freshExpedition(1,'road')},{...p,riverJourney:{}},{...p,riverArrival:{...p.riverArrival,report:{...p.riverArrival.report,berth:{...p.riverArrival.report.berth,dwellTicks:0}}}}]){
 assert(!P.millmereEligible(bad));assert.equal(P.millmereInteraction(bad,'public-records',pos).profile,bad);
 }
 for(const pBad of [[0,-6,1.2],[-8,4,1.2],[-8,-6,4.4],[-8,-6,0]])assert.equal(P.millmereInteraction(p,'public-records',pBad).profile,p);
 assert.equal(P.millmereInteraction(p,'__proto__',exit).profile,p);
});
test('optional notice task and departure preserve route, report, economy and other settlement',()=>{
 const p=p0(),early=P.millmereInteraction(p,'departure',exit);assert.equal(early.reply.stage,0);assert.equal(early.reply.open,'map');
 const read=P.millmereInteraction(p,'public-records',pos);assert.equal(read.reply.stage,1);
 const complete=P.millmereInteraction(read.profile,'departure',exit);assert.equal(complete.reply.stage,2);assert.equal(complete.reply.open,'map');
 assert.equal(P.millmereInteraction(complete.profile,'departure',exit).profile,complete.profile);
 const {millmere,...other}=complete.profile.world.settlements;assert.deepEqual(other,p.world.settlements);
 assert.deepEqual({...complete.profile,world:{...complete.profile.world,settlements:other}},p);
 assert.deepEqual(P.normalizeProfile(complete.profile),complete.profile);
 assert.deepEqual(P.normalizeMillmere({version:1,position:[-8,4,1.2],stage:99,visitedRooms:['Archive A','Public reading','Public reading']}),{version:1,position:exit,space:'records',floor:0,stage:0,visitedRooms:['Public reading']});
});
test('serialized store retains exact position and task through cold reload and failed-write retry',async()=>{
 let value=JSON.stringify(p0()),fail=false,writes=0;const storage={getItem:async()=>value,setItem:async(_,v)=>{writes++;if(fail)throw Error('disk');value=v;}};
 let store=P.createExpeditionStore(storage);await store.init();
 store.interactMillmere('public-records',pos);await store.flush();
 const saved=[-6,-5.4,1.2];await store.saveMillmerePosition(saved);store.dispose();
 store=P.createExpeditionStore(storage);await store.init();assert.deepEqual(store.getSnapshot().profile.world.settlements.millmere.position,saved);assert.equal(store.getSnapshot().profile.world.settlements.millmere.stage,1);
 fail=true;store.interactMillmere('departure',exit);await store.flush();assert(store.getSnapshot().error);assert.equal(JSON.parse(value).world.settlements.millmere.stage,1);
 const count=writes;store.interactMillmere('departure',exit);await store.saveMillmerePosition(saved);assert.equal(writes,count);
 fail=false;await store.retry();assert.equal(JSON.parse(value).world.settlements.millmere.stage,2);assert.equal(JSON.parse(value).coins,67);assert.equal(JSON.parse(value).world.gameDays,7);assert.equal(store.getSnapshot().error,null);store.dispose();
});

test('atlas distinguishes an unearned road arrival, earned return, and public visit progression',()=>{
 const p=p0(),before=JSON.stringify(p);
 assert.equal(P.recordsHouseAtlasStatus({...p,riverArrival:undefined}),'needs-river');
 assert.equal(P.recordsHouseAtlasStatus({...p,world:{...p.world,at:'latchford'}}),'earned-away');
 assert.equal(P.recordsHouseAtlasStatus(p),'ready');
 const read=P.millmereInteraction(p,'public-records',pos).profile;
 assert.equal(P.recordsHouseAtlasStatus(read),'notices-read');
 const complete=P.millmereInteraction(read,'departure',exit).profile;
 assert.equal(P.recordsHouseAtlasStatus(complete),'complete');
 assert.equal(P.recordsHouseAtlasStatus(P.normalizeProfile(complete)),'complete');
 assert.equal(P.recordsHouseAtlasStatus({...complete,world:{...complete.world,at:'latchford'}}),'earned-away');
 assert.equal(JSON.stringify(p),before);
});
test('atlas status never substitutes route flags or quest stage for the retained arrival receipt',()=>{
 const p=p0(),complete=P.millmereInteraction(P.millmereInteraction(p,'public-records',pos).profile,'departure',exit).profile;
 for(const bad of [{...complete,riverArrival:undefined},{...complete,world:{...complete.world,completed:['WAY-01','WAY-04']}},{...complete,riverArrival:{...complete.riverArrival,report:{...complete.riverArrival.report,berth:{...complete.riverArrival.report.berth,dwellTicks:0}}}}]){
  assert.equal(P.recordsHouseAtlasStatus(bad),'needs-river');assert.equal(P.millmereEligible(bad),false);
 }
 for(const active of [{...p,checkpoint:G.freshExpedition(1,'road')},{...p,riverJourney:{}},{...p,world:{...p.world,journey:{runId:'road'}}}]){
  assert.equal(P.recordsHouseAtlasStatus(active),'journey-active');assert.equal(P.millmereEligible(active),false);
 }
});
