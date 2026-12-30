const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-latchford-test-'));test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','math']){const source=fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8');fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const P=require(path.join(dir,'profile.js')),G=require(path.join(dir,'core.js'));
const fixtureBytes=fs.readFileSync(path.join(__dirname,'../public/blackroot/canon/latchford-3.0.json')),source=JSON.parse(fixtureBytes);
let L,layout;test.before(async()=>{L=await import('../public/blackroot/latchford-layout.mjs');layout=L.createLatchfordLayout(source);});
const profile=()=>({...P.emptyExpeditionProfile(),world:{...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],settlements:{latchford:P.normalizeLatchford(null)}}});
const roundtrip=p=>P.normalizeProfile(JSON.parse(JSON.stringify(p)));
function go(state,target,dt=1/60){
 for(let i=0;i<12000;i++){
  const dx=target[0]-state.x,dn=target[1]-state.n,d=Math.hypot(dx,dn);
  if(d<.08&&Math.hypot(state.vx,state.vn)<.22)return;
  const strength=Math.min(1,d/1.3),before=[state.x,state.n];L.stepLatchford(state,{x:d?dx/d*strength:0,n:d?dn/d*strength:0},dt,layout);
  assert(Math.hypot(state.x-before[0],state.n-before[1])<=14*dt+1e-7,'waypoint movement teleported');
  assert.equal(layout.groundAt(state.x,state.n,state.h),0,'walk penetrated a measured wall');
 }
 assert.fail('Ordinary movement could not reach '+target+' from '+L.latchfordPosition(state));
}
test('reviewed source fixture retains all measured EXT-03 records and source identities',()=>{
 assert.equal(crypto.createHash('sha256').update(fixtureBytes).digest('hex'),'5231e758f6fc3fd4975a90c3a35c1491ee55c6b5409b83ebf85b8e332b6eaed5');
 assert.equal(source.source.blueprintSha256,'fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8');assert.equal(source.source.worldAtlasSha256,'7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64');assert.equal(source.source.livingPlacesEdition,'3.1.0');
 assert.equal(source.buildings.length,49);assert.equal(source.doors.length,98);assert.equal(source.settlement.routes.length,6);assert.deepEqual(source.implementation.approaches,['west','east','south']);assert.equal(source.community.datum_z_m,12);
 assert.deepEqual(source.accord.center_m,[-120,0,0]);assert.equal(source.accord.width_m,20);assert.equal(source.accord.depth_m,16);assert.equal(source.accord.levels,1);assert.equal(source.accord.wall_m,.25);
 assert.deepEqual(source.doors.filter(d=>d.building==='EXT-03-B01').map(d=>[d.side,d.center_m,d.width_m]),[['S',[-120,-8,0],2.4],['N',[-120,8,0],1.8]]);
 assert.deepEqual(source.accord.floors[0].internal_doors.map(d=>[d.orientation,d.center_m,d.width_m]),[['V',[8,5],1.2],['V',[12,5],1.2],['V',[8,13],1.2],['V',[12,13],1.2]]);
 assert.equal(source.module_exteriors.find(m=>m.id==='MOD-11').front_elevation.wall_height_m,6);
});
test('scene and profile use the same solid footprint/wall guards and all five exact rooms',()=>{
 const boxes=[...layout.buildings.filter(b=>b.id!==layout.accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),...layout.wallSegments.map(w=>w.box)];assert.deepEqual(P.LATCHFORD_COLLISION_BOXES,boxes);assert.equal(layout.wallSegments.length,14);
 assert.deepEqual(P.LATCHFORD_FURNITURE_BOXES,layout.furnishings.map(f=>f.box));
 assert.deepEqual(P.LATCHFORD_SPAWN,L.LATCHFORD_SPAWN);
 for(const s of L.LATCHFORD_STATIONS){assert.deepEqual(P.LATCHFORD_POINTS[s.id].at,s.at);assert.equal(P.LATCHFORD_POINTS[s.id].room,s.room);}
 let count=0;for(let x=-133;x<=-107;x+=.125)for(let n=-11;n<=11;n+=.125){const p=[x,n,0];assert.equal(P.latchfordPositionAllowed(p),layout.groundAt(...p)!==null);if(P.latchfordPositionAllowed(p))assert.equal(P.latchfordRoomAt(p),layout.roomAt(x,n));count++;}assert(count>36000);
 for(const b of layout.buildings.filter(b=>b.id!==layout.accord.id)){assert.equal(layout.groundAt(...b.center_m),null);assert.equal(P.latchfordPositionAllowed(b.center_m),false);}
});
test('staged standing-height furnishings block motion and cannot be loaded as valid player positions',()=>{
 for(const f of layout.furnishings){const [x,n,,d]=f.box;assert.equal(layout.groundAt(x,n,0),null);assert.equal(P.latchfordPositionAllowed([x,n,0]),false);const state=layout.spawnAt([x,n-d/2-1,0]);assert.notDeepEqual(L.latchfordPosition(state),L.LATCHFORD_SPAWN);for(let i=0;i<50;i++)L.stepLatchford(state,{x:0,n:1,sprint:true},.2,layout);assert(state.n<=n-d/2-.36,'walked into '+f.id);assert.equal(layout.groundAt(state.x,state.n,0),0);}
});
test('only four internal and two external doors pass a player; there is no side-wall road',()=>{
 for(const p of [[-120,-8,0],[-120,8,0],[-122,-3,0],[-118,-3,0],[-122,5,0],[-118,5,0]])assert.equal(layout.groundAt(...p),0,String(p));
 for(const p of [[-130,0,0],[-110,0,0],[-122,0,0],[-118,0,0],[-126,2,0],[-114,2,0],[-125,-8,0],[-115,8,0]])assert.equal(layout.groundAt(...p),null,String(p));
 assert.equal(layout.groundAt(-130,0,0,0),null,'even a point cannot be inside a wall');
 assert.equal(layout.traceClear([-123,-1,0],[-121,-1,0]),false);assert.equal(layout.traceClear([-123,-3,0],[-121,-3,0]),true);
 for(const h of [-12,-.01,.01,1,12,NaN]){assert.equal(layout.groundAt(-120,-5,h),null);assert.equal(P.latchfordPositionAllowed([-120,-5,h]),false);}
 assert.equal(layout.groundAt(811,0,0),null);assert.deepEqual(L.latchfordPosition(layout.spawnAt([0,0,0])),L.LATCHFORD_SPAWN);
});
test('ordinary continuous inputs traverse all measured rooms and both actual entrances',()=>{
 const state=layout.spawnAt(L.LATCHFORD_SPAWN),rooms=new Set();
 for(const target of [[-120,-5.2],[-120,-3],[-126,-3],[-120,-3],[-114,-3],[-120,-3],[-120,5],[-126,5],[-120,5],[-114,5],[-120,5],[-120,11]]){go(state,target);const room=layout.roomAt(state.x,state.n);if(room)rooms.add(room);}
 assert.deepEqual([...rooms].sort(),[...P.LATCHFORD_ROOMS].sort());assert.equal(layout.spaceAt(state.x,state.n),'civic');assert(state.distance>68,'continuous movement must cover the 70 m waypoint itinerary within endpoint tolerances');assert.equal(state.h,0);
});
test('swept slow-frame motion cannot tunnel through an Accord wall or private footprint',()=>{
 for(const dt of [1/120,1/30,.2,.25]){
  const state=layout.spawnAt([-132,0,0]);for(let i=0;i<60;i++)L.stepLatchford(state,{x:1,n:0,sprint:true},dt,layout);assert(state.x< -130.36,dt+' crossed the west wall');
  const inn=layout.spawnAt([-15,0,0]);for(let i=0;i<60;i++)L.stepLatchford(inn,{x:1,n:0,sprint:true},dt,layout);assert(inn.x< -12.36,dt+' crossed into the Inn');
 }
 const state=layout.spawnAt([-120,-11,0]),before={...state};for(const dt of [0,-1,.251,2,Infinity,NaN])L.stepLatchford(state,{x:1,n:1,sprint:true},dt,layout);assert.deepEqual(state,before);
});
test('displayed district lane pieces never cross any full building footprint',()=>{
 const roads=L.latchfordRoadPieces(layout);assert.deepEqual([...new Set(roads.map(r=>r.routeId))].sort(),source.settlement.routes.map(r=>r.id).sort());
 for(const {box:[x,n,w,d]} of roads)for(const b of layout.buildings){const [bx,bn]=b.center_m;assert(Math.abs(x-bx)>=(w+b.width_m)/2||Math.abs(n-bn)>=(d+b.depth_m)/2,'through-building road '+b.id);}
});
test('a won matching journey alone initializes arrival; failure and stale results do not relocate',()=>{
 const w=P.beginJourney(P.freshWorld(),'WAY-01','arrival-run');assert(w);assert.equal(P.finishJourney(w,'different',true),w);assert.equal(P.finishJourney(w,'arrival-run',false).at,'burrow');
 const arrived=P.finishJourney(w,'arrival-run',true);assert.equal(arrived.at,'latchford');assert.deepEqual(arrived.settlements.latchford,P.normalizeLatchford(null));assert.equal(arrived.gameDays,2);assert.deepEqual(arrived.completed,['WAY-01']);
 const local=P.normalizeLatchford({position:[-126,-3,0],stage:2,visited:['arrival','list'],visitedRooms:['Passage','Shelter west']});const returning={...arrived,at:'burrow',settlements:{latchford:local},hub:{position:[288,0,0],stage:3,terraceErrand:3,visited:['gate']}};const second=P.finishJourney(P.beginJourney(returning,'WAY-01','second'),'second',true);assert.deepEqual(second.settlements.latchford,local);assert.deepEqual(second.hub,returning.hub);
});
test('optional arrival round survives a mid-quest restart and grants one earned reward once',()=>{
 let p=profile();p.world.hub={position:[288,0,0],stage:3,terraceErrand:3,visited:['gate']};p.coins=30;
 const use=id=>{const result=P.latchfordInteraction(p,id,P.LATCHFORD_POINTS[id].at);p=roundtrip(result.profile);return result.reply;};
 assert.equal(use('arrival').stage,1);assert.equal(use('list').stage,2);assert.deepEqual(p.world.settlements.latchford.position,[-126,-3,0]);assert.equal(p.world.settlements.latchford.space,'accord');
 assert.equal(use('guide').stage,3);assert.equal(use('arrival').stage,4);assert.equal(p.coins,40);const completed=JSON.stringify(p.world.settlements.latchford);
 for(let i=0;i<5;i++){assert.equal(use('arrival').stage,4);assert.equal(p.coins,40);}assert.equal(JSON.stringify(p.world.settlements.latchford),completed);assert.equal(p.world.hub.stage,3);assert.equal(p.world.hub.terraceErrand,3);assert.equal(use('dispatch').open,'map');
});
test('station actions require the correct room, local elevation, physical range and settled journey',()=>{
 const p=profile();for(const [id,position] of [['arrival',[-120,-9,0]],['list',[-121.7,-3,0]],['guide',[-118.2,5,0]],['list',[-126,-3,12]],['list',[-126,-3,NaN]],['arrival',[0,0,0]],['__proto__',[-120,-5.2,0]]])assert.equal(P.latchfordInteraction(p,id,position).profile,p,id+' accepted invalid interaction');
 const away={...p,world:{...p.world,at:'burrow'}};assert.equal(P.latchfordInteraction(away,'arrival',[-120,-5.2,0]).profile,away);
 const journey={...p,world:P.beginJourney(p.world,'WAY-02','moving')};assert.equal(P.latchfordInteraction(journey,'arrival',[-120,-5.2,0]).profile,journey);
 const active={...p,checkpoint:G.freshExpedition(2,'checkpoint')};assert.equal(P.latchfordInteraction(active,'arrival',[-120,-5.2,0]).profile,active);
 const outOfOrder=P.latchfordInteraction(p,'guide',P.LATCHFORD_POINTS.guide.at);assert.equal(outOfOrder.reply.stage,0);assert.equal(outOfOrder.profile.coins,0);
});
test('normalization cannot restore a private room, wrong floor, unsupported room or forged visit name',()=>{
 for(const position of [[0,0,0],[-130,0,0],[-120,-5,12],[Infinity,0,0],[0,641,0]])assert.deepEqual(P.normalizeLatchford({position}).position,P.LATCHFORD_SPAWN);
 const local=P.normalizeLatchford({position:[-126,-3,0],space:'civic',floor:7,stage:99,visited:['arrival','arrival','__proto__','private'],visitedRooms:['Shelter west','Shelter west','Inn bedroom']});assert.equal(local.space,'accord');assert.equal(local.floor,0);assert.equal(local.stage,0);assert.deepEqual(local.visited,['arrival']);assert.deepEqual(local.visitedRooms,['Shelter west']);
 const original=P.normalizeProfile({version:1,world:{...P.freshWorld(),hub:{position:[62,28,0],stage:3,terraceErrand:2,visited:['records']}}});assert.equal(original.world.hub.terraceErrand,2);assert.equal(original.world.settlements,undefined);
});
test('serialized saves retain arrival progress and retry the latest held reward without duplication',async()=>{
 let value=JSON.stringify(profile()),fail=false,writes=0;const adapter={getItem:async()=>value,setItem:async(_,v)=>{writes++;if(fail)throw Error('disk full');value=v;}};let store=P.createExpeditionStore(adapter);await store.init();
 store.interactLatchford('arrival',[-120,-5.2,0]);await store.flush();store.interactLatchford('list',[-126,-3,0]);await store.flush();await store.saveLatchfordPosition([-125,-3,0]);store.dispose();
 store=P.createExpeditionStore(adapter);await store.init();assert.equal(store.getSnapshot().profile.world.settlements.latchford.stage,2);assert.deepEqual(store.getSnapshot().profile.world.settlements.latchford.position,[-125,-3,0]);
 store.interactLatchford('guide',[-114,5,0]);await store.flush();fail=true;store.interactLatchford('arrival',[-120,-5.2,0]);await store.flush();assert(store.getSnapshot().error);assert.equal(store.getSnapshot().profile.coins,10);assert.equal(JSON.parse(value).world.settlements.latchford.stage,3);
 const failedWrites=writes;store.interactLatchford('arrival',[-120,-5.2,0]);await store.saveLatchfordPosition([-120,0,0]);assert.equal(writes,failedWrites);assert.equal(store.getSnapshot().profile.coins,10);
 fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);assert.equal(JSON.parse(value).world.settlements.latchford.stage,4);assert.equal(JSON.parse(value).coins,10);store.interactLatchford('arrival',[-120,-5.2,0]);await store.flush();assert.equal(JSON.parse(value).coins,10);store.dispose();
});
test('settlement storage refuses position/quest writes during transit and preserves malformed saves',async()=>{
 let writes=0,value='{invalid';const store=P.createExpeditionStore({getItem:async()=>value,setItem:async()=>{writes++;}});await store.init();await store.saveLatchfordPosition([-120,0,0]);store.interactLatchford('arrival',[-120,-5.2,0]);assert.equal(writes,0);assert.equal(store.getSnapshot().ready,false);store.dispose();
 const p=profile(),run=G.freshOvergrownExpedition(2,'outbound');G.begin(run);p.world=P.beginJourney(p.world,'WAY-02',run.id);p.checkpoint=run;value=JSON.stringify(p);const active=P.createExpeditionStore({getItem:async()=>value,setItem:async()=>{writes++;}});await active.init();await active.saveLatchfordPosition([-120,0,0]);active.interactLatchford('arrival',[-120,-5.2,0]);assert.equal(writes,0);assert.equal(active.getSnapshot().profile.world.journey.runId,'outbound');active.dispose();
});

test('Latchford broad phase preserves measured surfaces, corner contacts and swept locomotion',()=>{
 const boxes=[...layout.buildings.filter(b=>b.id!==layout.accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),...layout.furnishings.map(f=>f.box),...layout.wallSegments.map(w=>w.box)];
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const [minX,minN,maxX,maxN]=layout.bounds;
 const reference=(x,n,h=0,r=.37)=>{
  if(![x,n,h,r].every(Number.isFinite)||r<0||h!==0||x<minX+r||x>maxX-r||n<minN+r||n>maxN-r)return null;
  return boxes.some(([cx,cn,w,d])=>(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)||Math.hypot(x-clamp(x,cx-w/2,cx+w/2),n-clamp(n,cn-d/2,cn+d/2))<r-1e-8)?null:0;
 };
 const check=(x,n,r,h=0)=>assert.equal(layout.groundAt(x,n,h,r),reference(x,n,h,r),String([x,n,h,r]));
 for(let x=minX;x<=maxX;x+=10)for(let n=minN;n<=maxN;n+=10)check(x,n,.37);
 for(const [cx,cn,w,d] of boxes)for(const r of [0,1e-9,1e-8,.05,.37,.52,2])for(const u of [-1,0,1])for(const v of [-1,0,1])for(const e of [-1e-7,0,1e-7]){
  check(cx+u*(w/2+r+e),cn+v*(d/2+r+e),r);
  check(cx+u*(w/2+r/Math.SQRT2+e),cn+v*(d/2+r/Math.SQRT2+e),r);
 }
 // Query on both sides of every index-cell boundary near each footprint.
 // Expanded and very large radii must retain the exhaustive result.
 for(const [cx,cn,w,d] of boxes){
  for(let x=Math.floor((cx-w/2-3)/32)*32;x<=cx+w/2+35;x+=32)
   for(let n=Math.floor((cn-d/2-3)/32)*32;n<=cn+d/2+35;n+=32)
    for(const dx of [-1e-8,0,1e-8])for(const dn of [-1e-8,0,1e-8])
     for(const r of [0,.05,.37,.52,2,2.000001,12,100])check(x+dx,n+dn,r);
 }
 for(const h of [-1,1,NaN,Infinity])check(-120,-5,.37,h);
 for(const r of [-1,NaN,Infinity])check(-120,-5,r);
 const referenceLayout={...layout,groundAt:reference};
 for(const p of [L.LATCHFORD_SPAWN,...L.LATCHFORD_STATIONS.map(s=>s.at),[-132,0,0],[-15,0,0]]){
  const actual=layout.spawnAt(p),expected={...actual};
  for(let i=0;i<1440;i++){
   const input={x:Math.sin(i/35),n:Math.cos(i/51),sprint:i%300<150};
   L.stepLatchford(actual,input,1/60,layout);L.stepLatchford(expected,input,1/60,referenceLayout);
   assert.deepEqual(actual,expected);
  }
 }
});

test('arrival guidance uses walkable measured paths, clears completed tasks and owns cached coordinates',()=>{
 const guide=L.createLatchfordObjectiveGuide(layout),positions=[];
 for(let x=-135;x<=-105;x+=1)for(let n=-13;n<=13;n+=1)positions.push([x,n,0]);
 for(let x=-790;x<=790;x+=137)for(let n=-620;n<=620;n+=149)positions.push([x,n,0]);
 let count=0,detours=0;
 for(const p of positions){
  if(layout.groundAt(...p)===null)continue;
  for(let stage=0;stage<4;stage++){
   const g=guide(p,stage),goal=L.LATCHFORD_STATIONS.find(s=>s.id===L.latchfordObjective(stage).station);
   assert(g,'No walkable route '+JSON.stringify({p,stage}));
   assert.equal(g.station,goal.id);assert.deepEqual(g.points[0],p);assert.deepEqual(g.points.at(-1),goal.at);
   assert.equal(layout.nearestStation(layout.spawnAt(goal.at))?.id,goal.id);
   let total=0;
   for(let i=1;i<g.points.length;i++){
    const a=g.points[i-1],b=g.points[i],d=Math.hypot(b[0]-a[0],b[1]-a[1]);total+=d;
    const steps=Math.max(1,Math.ceil(d/(d>70?1:.18)));
    for(let j=0;j<=steps;j++)assert.equal(layout.groundAt(a[0]+(b[0]-a[0])*j/steps,a[1]+(b[1]-a[1])*j/steps,0),0,'Guidance crossed a solid');
   }
   assert(Math.abs(total-g.distance)<1e-7);if(g.points.length>2)detours++;count++;
  }
 }
 assert(count>3000&&detours>1000);
 const position=[-126,-3,0],g=guide(position,2),saved=JSON.stringify(g);
 assert(g.distance>Math.hypot(12,8));g.points.forEach(p=>p[0]=9999);
 assert.equal(JSON.stringify(guide(position,2)),saved);
 for(const stage of [-1,4,5,NaN,1.5])assert.equal(guide(position,stage),null);
 for(const p of [[-122,0,0],[-120,-5,2],[999,0,0],[NaN,0,0],null])assert.equal(guide(p,2),null);
});

test('live Accord guidance advances from exact stations and doorway graph nodes',()=>{
 const guide=L.createLatchfordObjectiveGuide(layout);
 for(const p of [[-126,-3,0],[-114,5,0],[-122,-3,0],[-118,-3,0],[-122,5,0],[-118,5,0],[-120,-8,0],[-120,8,0]]){
  for(let stage=0;stage<4;stage++){
   const goal=L.LATCHFORD_STATIONS.find(t=>t.id===L.latchfordObjective(stage).station),s=layout.spawnAt(p);
   let target,arrived=false;
   for(let k=0;k<600;k++){
    if(Math.hypot(s.x-goal.at[0],s.n-goal.at[1])<.12){arrived=true;break;}
    if(k%5===0){
     const route=guide([s.x,s.n,0],stage);assert(route);
     for(let i=1;i<route.points.length;i++)assert(Math.hypot(route.points[i][0]-route.points[i-1][0],route.points[i][1]-route.points[i-1][1])>0,'Repeated graph node '+JSON.stringify({p,stage}));
     target=route.points[1];assert(target);
    }
    const dx=target[0]-s.x,dn=target[1]-s.n,d=Math.hypot(dx,dn),strength=Math.min(1,d/1.1);
    L.stepLatchford(s,{x:d?dx/d*strength:0,n:d?dn/d*strength:0},1/30,layout);
    assert.equal(layout.groundAt(s.x,s.n,s.h),0);
   }
   assert(arrived,'Live guidance stalled '+JSON.stringify({p,stage}));
   assert.equal(layout.nearestStation(s)?.id,goal.id);
  }
 }
});

test('warm Latchford route guidance avoids redundant measured clearance queries',()=>{
 const measured=L.createLatchfordLayout(source),groundAt=measured.groundAt;
 let queries=0;measured.groundAt=(...args)=>{queries++;return groundAt(...args);};
 const guide=L.createLatchfordObjectiveGuide(measured),cases=[];
 for(let x=-145;x<=-95;x+=5)for(let n=-25;n<=25;n+=5)if(groundAt(x,n,0)!==null)cases.push([x,n,0]);
 for(let x=-750;x<=750;x+=300)for(let n=-600;n<=600;n+=300)if(groundAt(x,n,0)!==null)cases.push([x,n,0]);
 // Warm the measured graphs for every objective, including distant routes.
 for(let stage=0;stage<4;stage++)for(const p of cases)assert(guide(p,stage));
 queries=0;
 for(let stage=0;stage<4;stage++)for(const p of cases){
  const route=guide(p,stage),goal=L.LATCHFORD_STATIONS.find(s=>s.id===L.latchfordObjective(stage).station);
  assert(route);assert.deepEqual(route.points[0],p);assert.deepEqual(route.points.at(-1),goal.at);assert.equal(route.station,goal.id);
 }
 assert(cases.length>=100,'measured guidance coverage shrank');
 // Predecessor: 44,878 queries; ordered candidate selection: 27,872.
 // Allow headroom while preventing a return to repeated candidate scans.
 assert(queries<=32000,'warm guidance made '+queries+' clearance queries');
});


test('sampled Accord guidance supports held walking and sprint touches through measured doors',async()=>{
 const H=await import('../public/blackroot/hub-layout.mjs');
 const measured=L.createLatchfordLayout(source),guide=H.createSettlementGuideCache(L.createLatchfordObjectiveGuide(measured)),sense=H.createSettlementStationCache(measured.nearestStation);
 const poses=[];
 for(let x=-133;x<=-107;x+=3)for(let n=-11;n<=11;n+=3)if(measured.groundAt(x,n,0)!==null)poses.push([x,n,0]);
 assert.equal(poses.length,52,'Measured starting coverage changed');
 let cases=0;
 for(const orbit of [0,.73]){
  const eye={x:Math.sin(orbit)*7,z:Math.cos(orbit)*7},look={x:0,z:0};
  for(const p of poses)for(let stage=0;stage<4;stage++)for(const hz of [4,10])for(const sprint of [false,true]){
   const s=measured.spawnAt(p);let route,pose,marker,station,move={x:0,n:0,sprint},hit=false;
   const project=()=>{marker=H.settlementGuideStick(route,pose,Boolean(route&&station?.id===route.station),eye,look,orbit,sprint,L.LATCHFORD_GUIDE_INTERMEDIATE_GAIN);};
   const refresh=()=>{pose=[s.x,s.n,s.h];route=guide(pose,stage).route;assert(route,'Missing measured route');project();};
   const hud=H.createSettlementHudCadence(refresh,project);
   for(let i=0;i<=40*hz;i++){
    station=sense(s,stage);hud(1000*i/hz,station);
    if(route&&station?.id===route.station){assert.equal(marker,null);hit=true;break;}
    // Hold the displayed, pixel-rounded marker direction for a full second.
    // This is a controlled movement probe, not injected in-game steering.
    if(i%hz===0){
     assert(marker,'Missing actionable guide marker');
     const r=H.SETTLEMENT_GUIDE_RADIUS,x=Number((marker.x*r).toFixed(2))/r,n=Number((marker.n*r).toFixed(2))/r,mag=Math.max(1,Math.hypot(x,n));
     move=H.settlementCameraInput(x/mag,n/mag,sprint,eye,look,orbit);
    }
    L.stepLatchford(s,move,1/hz,measured);
    assert.equal(measured.groundAt(s.x,s.n,s.h),0,'Guided input left the public floor');
   }
   assert(hit,'Held marker stalled: '+JSON.stringify({p,stage,hz,sprint,orbit,final:[s.x,s.n]}));
   cases++;
  }
 }
 assert.equal(cases,1664,'Measured scenario coverage changed');
 const p=[0,0,0],eye={x:0,z:7},look={x:0,z:0},direct={points:[p,[.5,0,0]]},via={points:[p,[.5,0,0],[1,0,0]]};
 assert.deepEqual(H.settlementGuideStick(direct,p,false,eye,look,0,false,L.LATCHFORD_GUIDE_INTERMEDIATE_GAIN),H.settlementGuideStick(direct,p,false,eye,look,0));
 assert.equal(H.settlementGuideStick(via,p,false,eye,look,0).strength,.225);
 assert.equal(H.settlementGuideStick(via,p,false,eye,look,0,false,L.LATCHFORD_GUIDE_INTERMEDIATE_GAIN).strength,.125);
});
