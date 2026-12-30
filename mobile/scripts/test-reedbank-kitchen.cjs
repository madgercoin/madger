const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-reedbank-'));test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','math']){const source=fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8');fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);}
require('./caravan-test-fixture.cjs').copyCaravanModules(dir);
const P=require(path.join(dir,'profile.js')),G=require(path.join(dir,'core.js')),B=require(path.join(dir,'transit-boards.js'));
const bytes=fs.readFileSync(path.join(__dirname,'../public/blackroot/canon/reedbank-kitchen-3.1.json')),source=JSON.parse(bytes);let L;
test.before(async()=>{L=await import('../public/blackroot/reedbank-layout.mjs');});
const fresh=()=>({...P.emptyExpeditionProfile(),world:{...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,settlements:{latchford:P.normalizeLatchford({stage:4,position:[-120,5.2,0]}),reedbank:P.normalizeReedbank(null)}}});
const roundtrip=p=>P.normalizeProfile(JSON.parse(JSON.stringify(p)));
function go(layout,s,target){
 for(let i=0;i<12000;i++){
  const dx=target[0]-s.x,dn=target[1]-s.n,d=Math.hypot(dx,dn);if(d<.025&&Math.hypot(s.vx,s.vn)<.07)return;
  const strength=Math.min(1,d/1.1),before=[s.x,s.n];L.stepReedbank(s,{x:d?dx/d*strength:0,n:d?dn/d*strength:0},1/60,layout);
  assert(Math.hypot(s.x-before[0],s.n-before[1])<=14/60+1e-8,'movement teleported');assert.equal(layout.groundAt(s.x,s.n,s.h),2.4,'movement entered a solid or wrong datum');
 }assert.fail('Unreachable physical waypoint '+target+' from '+L.reedbankPosition(s));
}
test('the exact canonical subset retains both floors, 24 original props and the measured +2.4 m door datum',()=>{
 assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),'0446ca3e754d191d9141981375ec818f9e34eea493d8625939b2871dac4f6244');
 assert.equal(source.source.blueprint.sha256,L.REEDBANK_BLUEPRINT_SHA);assert.equal(source.source.livingPlaces.sha256,L.REEDBANK_LIVING_SHA);assert.equal(source.source.livingPlaces.edition,'3.1.0');
 assert.equal(source.source.worldAtlas.sha256,'7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64');assert.equal(source.community.id,'EXT-01');
 const p=source.kitchen;assert.equal(p.id,'EXT-01-B01');assert.deepEqual(p.center_m,[-120,0,2.4]);assert.deepEqual([p.width_m,p.depth_m,p.wall_m,p.levels],[24,20,.25,2]);assert.deepEqual(p.floors.map(f=>f.z_m),[0,3.2]);assert.deepEqual(source.landmark.geometry,p);
 assert.deepEqual(source.doors.map(d=>[d.side,d.center_m,d.width_m]),[['S',[-120,-10,2.4],2.4],['N',[-120,10,2.4],1.8]]);
 assert.deepEqual(p.floors[0].internal_doors.map(d=>[d.center_m,d.width_m]),[[[10,4],1.2],[[14,4],1.2],[[10,11],1.2],[[14,11],1.2],[[10,17],1.2],[[14,17],1.2]]);
 assert.equal(source.landmark.props.length,24);assert(source.landmark.daily_life.includes('brought out only for Watermark Night'));assert(source.landmark.material_direction.includes('No water or river channel inside the common room'));
 const basket=source.landmark.props.find(p=>p.id.endsWith('-P04'));assert.deepEqual(basket.world_center_m,[-123.35,-2.95,2.8]);assert.deepEqual([basket.width_m,basket.depth_m,basket.height_m],[1.6,.8,.8]);assert.equal(basket.footprint_kind,'placement envelope; includes seat where named');
});
test('host recovery and scene collision agree for every room, every carry phase and the visible furnishing hulls',()=>{
 const layout=L.createReedbankLayout(source);assert.deepEqual(layout.wallSegments.map(w=>w.box),P.REEDBANK_WALL_BOXES);assert.equal(layout.wallSegments.length,18);assert.deepEqual(layout.closedDoors.map(d=>d.box),P.REEDBANK_CLOSED_DOORS);assert.deepEqual(layout.furnishings.map(p=>({id:p.id,box:p.box})),P.REEDBANK_FURNITURE);assert.deepEqual(L.REEDBANK_SPAWN,P.REEDBANK_SPAWN);
 for(const station of L.REEDBANK_STATIONS){assert.deepEqual(P.REEDBANK_POINTS[station.id].at,station.at);assert.equal(P.REEDBANK_POINTS[station.id].room,station.room);}
 let samples=0;for(const stage of [0,2,3,4]){layout.setStage(stage);for(let x=-132.5;x<=-107.5;x+=.125)for(let n=-10.5;n<=10.5;n+=.125){const p=[x,n,2.4],allowed=layout.groundAt(...p)!==null;assert.equal(P.reedbankPositionAllowed(p,stage),allowed,JSON.stringify({p,stage}));if(allowed)assert.equal(P.reedbankRoomAt(p),layout.roomAt(x,n));samples++;}}
 assert(samples>130000);
});
test('the two exact available-room openings pass at +2.4 m while closed doors, private rooms, upper floor and exterior stay closed',()=>{
 const layout=L.createReedbankLayout(source);
 for(const stage of [0,2]){layout.setStage(stage);for(const x of [-122,-118])assert.equal(layout.groundAt(x,-6,2.4),2.4);}
 assert.equal(layout.groundAt(-122,-6.09,2.4),null,'carried clearance at the narrow jamb is real');
 for(const p of [[-122,1,2.4],[-118,1,2.4],[-122,7,2.4],[-118,7,2.4],[-120,-10,2.4],[-120,10,2.4],[-128,1,2.4],[-112,7,2.4],[-120,-11,2.4]])assert.equal(layout.groundAt(...p),null,String(p));
 for(const h of [0,4,5.6,2.40001,NaN]){assert.equal(layout.groundAt(-120,-6,h),null);assert.equal(P.reedbankPositionAllowed([-120,-6,h]),false);}
 assert.deepEqual(L.reedbankPosition(layout.spawnAt([-120,-6,0])),L.REEDBANK_SPAWN);assert.throws(()=>layout.setStage(6));
 const corrupt=JSON.parse(JSON.stringify(source));corrupt.kitchen.center_m[2]=0;assert.throws(()=>L.createReedbankLayout(corrupt));
});
test('ordinary continuous inputs carry the same basket through both measured doors, persist in the Kitchen and earn once on return',()=>{
 const layout=L.createReedbankLayout(source),s=layout.spawnAt();let profile=fresh();profile.coins=30;profile.world.hub={position:[288,0,0],stage:3,terraceErrand:3,visited:['gate']};const worldBefore=JSON.stringify({...profile.world,settlements:undefined}),latchfordBefore=JSON.stringify(profile.world.settlements.latchford);const rooms=new Set();
 const walk=points=>{for(const point of points){go(layout,s,point);rooms.add(layout.roomAt(s.x,s.n));}};
 const use=id=>{const result=P.reedbankInteraction(profile,id,L.reedbankPosition(s));assert.notEqual(result.profile,profile,result.reply.message);profile=roundtrip(result.profile);layout.setStage(result.reply.stage);assert.deepEqual(profile.world.settlements.reedbank.position,L.reedbankPosition(s));return result.reply;};
 walk([[-120,-6],[-124,-6],[-129.95,-6.9]]);assert.equal(use('serving').stage,1);
 walk([[-126,-6],[-124.1,-4.1]]);assert.equal(use('basket').stage,2);assert.equal(profile.world.settlements.reedbank.carrying,'empty');
 walk([[-124,-6],[-120,-6],[-116,-6],[-110.05,-5]]);const saved=JSON.stringify(profile.world.settlements.reedbank={...profile.world.settlements.reedbank,position:L.reedbankPosition(s)});profile=roundtrip(profile);assert.equal(JSON.stringify(profile.world.settlements.reedbank),saved);const reconstructed=layout.spawnAt(profile.world.settlements.reedbank.position);assert.deepEqual(L.reedbankPosition(reconstructed),L.reedbankPosition(s));
 assert.equal(use('wash').stage,3);assert.equal(profile.world.settlements.reedbank.carrying,'prepared');
 walk([[-116,-6],[-120,-6],[-124,-6],[-124.1,-4.1]]);assert.equal(use('basket').stage,4);assert.equal(profile.world.settlements.reedbank.carrying,null);assert.equal(layout.groundAt(-123.35,-2.95,2.4),null);
 walk([[-126,-6],[-129.95,-6.9]]);assert.equal(use('serving').stage,5);assert.equal(profile.coins,40);for(let i=0;i<4;i++){assert.equal(use('serving').stage,5);assert.equal(profile.coins,40);}
 walk([[-124,-6],[-120,-6],[-120,7],[-120,-8]]);assert.equal(use('departures').open,'map');assert(s.distance>90);assert.deepEqual([...rooms].sort(),[...L.REEDBANK_ROOMS].sort());assert.equal(JSON.stringify({...profile.world,settlements:undefined}),worldBefore);assert.equal(JSON.stringify(profile.world.settlements.latchford),latchfordBefore);
});
test('carry actions cannot create a new collider over the actor or silently relocate the checkpoint',()=>{
 let p=fresh();p.world.settlements.reedbank=P.normalizeReedbank({version:1,stage:1,position:[-122.5,-3.9,2.4]});assert(P.reedbankPositionAllowed([-122.5,-3.9,2.4],1));assert(!P.reedbankPositionAllowed([-122.5,-3.9,2.4],2));
 let r=P.reedbankInteraction(p,'basket',[-122.5,-3.9,2.4]);assert.equal(r.profile,p);assert.equal(r.reply.stage,1);assert.match(r.reply.message,/make room/);
 p=fresh();p.world.settlements.reedbank=P.normalizeReedbank({version:1,stage:3,position:[-123.35,-2.95,2.4]});assert.deepEqual(p.world.settlements.reedbank.position,[-123.35,-2.95,2.4]);
 r=P.reedbankInteraction(p,'basket',[-123.35,-2.95,2.4]);assert.equal(r.profile,p);assert.equal(r.reply.stage,3);assert.match(r.reply.message,/Step clear/);assert.equal(p.coins,0);
});
test('spatial and chronological actions cannot be claimed through walls, from another floor, or during transit',()=>{
 const p=fresh();for(const [id,position] of [['basket',[-121.5,-3.1,2.4]],['wash',[-120,-6,2.4]],['serving',[-129.95,-6.9,0]],['serving',[-129.95,-8.825,2.4]],['__proto__',[-120,-8,2.4]]])assert.equal(P.reedbankInteraction(p,id,position).profile,p);
 const outOfOrder=P.reedbankInteraction(p,'wash',[-110.05,-5,2.4]);assert.equal(outOfOrder.reply.stage,0);assert.equal(outOfOrder.profile.coins,0);
 const token=P.reedbankInteraction(p,'token',[-130.5,-4.1,2.4]);assert.equal(token.reply.stage,0);assert.equal(token.profile.coins,0);assert.match(token.reply.message,/never required/);
 for(const blocked of [{...p,world:{...p.world,at:'latchford'}},{...p,checkpoint:G.freshExpedition(2,'active')},{...p,world:{...p.world,journey:{runId:'active',routeId:'WAY-02',from:'reedbank',to:'latchford'}}}])assert.equal(P.reedbankInteraction(blocked,'serving',[-129.95,-6.9,2.4]).profile,blocked);
});
test('slow accepted frames cannot tunnel through measured walls, closed leaves or visible furniture',()=>{
 for(const dt of [1/120,1/30,.2,.25]){
  const layout=L.createReedbankLayout(source),wall=layout.spawnAt([-125,-4,2.4]);for(let i=0;i<100;i++)L.stepReedbank(wall,{x:1,n:0,sprint:true},dt,layout);assert(wall.x< -122.49);
  const door=layout.spawnAt([-120,1,2.4]);for(let i=0;i<100;i++)L.stepReedbank(door,{x:-1,n:0,sprint:true},dt,layout);assert(door.x> -121.58);
  const table=layout.spawnAt([-129.95,-6.9,2.4]);for(let i=0;i<100;i++)L.stepReedbank(table,{x:0,n:-1,sprint:true},dt,layout);assert(table.n> -7.84);
 }
 const layout=L.createReedbankLayout(source),s=layout.spawnAt(),before={...s};for(const dt of [0,-1,.251,Infinity,NaN])L.stepReedbank(s,{x:1,n:1},dt,layout);assert.deepEqual(s,before);
});
test('normalization reconstructs carried state from its phase and preserves all older settlement and journey saves',()=>{
 const r=P.normalizeReedbank({version:1,stage:3,position:[-115,-6,2.4],carrying:'empty',floor:1,space:'river',visited:['wash','wash','__proto__'],visitedRooms:['Kitchen','Kitchen','Guest A']});assert.equal(r.carrying,'prepared');assert.equal(r.floor,0);assert.equal(r.space,'kitchen');assert.deepEqual(r.visited,['wash']);assert.deepEqual(r.visitedRooms,['Kitchen']);assert.deepEqual(r.position,[-115,-6,2.4]);
 for(const position of [[-128,1,2.4],[-120,-6,0],[-120,-6,5.6],[-120,-11,2.4],[NaN,0,2.4]])assert.deepEqual(P.normalizeReedbank({version:1,stage:2,position}).position,P.REEDBANK_SPAWN);
 assert.equal(P.normalizeReedbank({version:9,stage:5,carrying:'prepared'}).stage,0);assert.equal(P.normalizeReedbank({version:1,stage:99}).carrying,null);
 const p=fresh(),round=roundtrip(p);assert.deepEqual(round.world,p.world);const historical=P.normalizeProfile({version:1,world:{...P.freshWorld(),settlements:{latchford:p.world.settlements.latchford}}});assert.equal(historical.world.settlements.reedbank,undefined);assert.deepEqual(historical.world.settlements.latchford,p.world.settlements.latchford);
});
test('only actual matching arrival initializes the interior and the carry reward cannot change travel days or route locks',()=>{
 const world={...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,settlements:{latchford:P.normalizeLatchford({stage:4})}},board=B.transitBoardForJourney('WAY-02','latchford','reedbank'),pending=P.beginJourney(world,'WAY-02','earned-arrival',board);assert(pending);
 assert.equal(P.finishJourney(pending,'wrong-id',true,board),pending);assert.equal(P.finishJourney(pending,'earned-arrival',true),pending);assert.equal(P.finishJourney(pending,'earned-arrival',false,board).at,'latchford');
 const arrived=P.finishJourney(pending,'earned-arrival',true,board);assert.equal(arrived.at,'reedbank');assert.equal(arrived.gameDays,5);assert.deepEqual(arrived.completed,['WAY-01','WAY-02']);assert.deepEqual(arrived.settlements.reedbank,P.normalizeReedbank(null));assert.deepEqual(arrived.settlements.latchford,world.settlements.latchford);assert.equal(P.routeById('WAY-03').playable,false);
 const returning={...world,settlements:{...arrived.settlements,reedbank:P.normalizeReedbank({version:1,stage:5,position:[-129.95,-6.9,2.4]})}};const again=P.finishJourney(P.beginJourney(returning,'WAY-02','again',board),'again',true,board);assert.deepEqual(again.settlements,returning.settlements);
});
test('serialized persistence survives mid-carry recreation and retries held completion without banking twice',async()=>{
 let value=JSON.stringify(fresh()),fail=false,writes=0;const adapter={getItem:async()=>value,setItem:async(_,v)=>{writes++;if(fail)throw Error('disk full');value=v;}};let store=P.createExpeditionStore(adapter);await store.init();
 store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.flush();store.interactReedbank('basket',[-124.1,-4.1,2.4]);await store.flush();await store.saveReedbankPosition([-115,-6,2.4]);store.dispose();
 store=P.createExpeditionStore(adapter);await store.init();assert.equal(store.getSnapshot().profile.world.settlements.reedbank.stage,2);assert.equal(store.getSnapshot().profile.world.settlements.reedbank.carrying,'empty');assert.deepEqual(store.getSnapshot().profile.world.settlements.reedbank.position,[-115,-6,2.4]);
 store.interactReedbank('wash',[-110.05,-5,2.4]);await store.flush();store.interactReedbank('basket',[-124.1,-4.1,2.4]);await store.flush();fail=true;store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.flush();assert(store.getSnapshot().error);assert.equal(store.getSnapshot().profile.coins,10);assert.equal(JSON.parse(value).world.settlements.reedbank.stage,4);const count=writes;
 store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.saveReedbankPosition([-120,-6,2.4]);assert.equal(writes,count);fail=false;await store.retry();assert.equal(store.getSnapshot().error,null);assert.equal(JSON.parse(value).coins,10);assert.equal(JSON.parse(value).world.settlements.reedbank.stage,5);store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.flush();assert.equal(JSON.parse(value).coins,10);store.dispose();
});
test('malformed storage and active journeys refuse interior writes without overwriting an existing record',async()=>{
 let writes=0,value='{invalid';let store=P.createExpeditionStore({getItem:async()=>value,setItem:async()=>{writes++;}});await store.init();store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.saveReedbankPosition([-120,-6,2.4]);assert.equal(writes,0);assert.equal(store.getSnapshot().ready,false);store.dispose();
 const p=fresh(),run=G.freshOvergrownExpedition(2,'return-run');G.begin(run);p.world=P.beginJourney(p.world,'WAY-02',run.id);p.checkpoint=run;value=JSON.stringify(p);store=P.createExpeditionStore({getItem:async()=>value,setItem:async()=>{writes++;}});await store.init();store.interactReedbank('serving',[-129.95,-6.9,2.4]);await store.saveReedbankPosition([-120,-6,2.4]);assert.equal(writes,0);assert.equal(store.getSnapshot().profile.world.journey.runId,'return-run');store.dispose();
});

test('allocation-free Reedbank ground queries match original flattened collider rules across every carry phase',()=>{
 const layout=L.createReedbankLayout(source);
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const original=(x,n,r,[cx,cn,w,d])=>(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)||Math.hypot(x-clamp(x,cx-w/2,cx+w/2),n-clamp(n,cn-d/2,cn+d/2))<r-1e-8;
 for(let stage=0;stage<=5;stage++){
  layout.setStage(stage);const solids=layout.solids();
  for(let x=-132;x<=-108;x+=.5)for(let n=-10;n<=10;n+=.5)for(const r of [0,.05,.37,.52,1.3])for(const ignore of [null,'wall','INT-EXT-01-B01-P04','South entrance']){
   const publicGround=x>=-132+r&&x<=-108-r&&n>=-10+r&&n<=10-r&&L.REEDBANK_ROOMS.includes(layout.roomAt(x,n));
   const expected=publicGround&&!solids.some(s=>s.id!==ignore&&original(x,n,r,s.box))?2.4:null;
   assert.equal(layout.groundAt(x,n,2.4,r,ignore),expected);
  }
 }
});
test('shared circle-box broad phase skips distant rounded-corner math without changing contact tolerance',()=>{
 const box=[0,0,2,2],hypot=Math.hypot;let calls=0;
 Math.hypot=(...args)=>{calls++;return hypot(...args);};
 try{
  for(let i=0;i<200;i++)assert.equal(L.reedbankOverlaps(10+i,0,.37,box),false);
  assert.equal(calls,0);
  assert.equal(L.reedbankOverlaps(0,0,0,box),true);
  assert.equal(L.reedbankOverlaps(1.37,0,.37,box),false);
  assert.equal(L.reedbankOverlaps(1.2,1.2,.37,box),true);
  assert.equal(L.reedbankOverlaps(1.3,1.3,.37,box),false);
  assert.equal(calls,2);
 }finally{Math.hypot=hypot;}
});

test('Reedbank walking advice stays in measured public clearance and ends at a usable carry-transition pose',()=>{
 const layout=L.createReedbankLayout(source),guide=L.createReedbankObjectiveGuide(layout);
 for(let stage=0;stage<5;stage++){
  layout.setStage(stage);
  for(let x=-131.5;x<=-108.5;x+=1)for(let n=-9.5;n<=9.5;n+=1){
   const p=[x,n,2.4];if(layout.groundAt(...p)===null)continue;
   const route=guide(p,stage);assert(route,JSON.stringify({stage,p}));assert.equal(route.station,L.reedbankObjective(stage).station);assert.deepEqual(route.points[0],p);
   let distance=0;
   for(let i=1;i<route.points.length;i++){
    const a=route.points[i-1],b=route.points[i],len=Math.hypot(a[0]-b[0],a[1]-b[1]);distance+=len;
    const steps=Math.max(1,Math.ceil(len/.1));for(let j=0;j<=steps;j++)assert.equal(layout.groundAt(a[0]+(b[0]-a[0])*j/steps,a[1]+(b[1]-a[1])*j/steps,2.4),2.4,'route clips a solid or unavailable room');
   }
   assert(Math.abs(distance-route.distance)<1e-8);
   const goal=route.points.at(-1);assert(P.nearReedbankStation(route.station,goal,stage));assert(P.reedbankPositionAllowed(goal,stage+1),'task transition would obstruct the actor');
   assert.equal(layout.getStage(),stage,'advice changed the active carry phase');
  }
  const p=[-120,-8,2.4],first=guide(p,stage),expected=JSON.parse(JSON.stringify(first));first.points.at(-1)[0]=0;assert.deepEqual(guide(p,stage),expected,'guide exposes cached coordinates');
  assert.equal(guide([-128,1,2.4],stage),null);assert.equal(guide(p,stage+1),null);assert.equal(guide([-120,-8,0],stage),null);
 }
 layout.setStage(5);assert.equal(guide([-120,-8,2.4],5),null);
});


test('Reedbank guidance can be walked through both measured doors in all carry phases and during HUD replanning',()=>{
 const layout=L.createReedbankLayout(source),guide=L.createReedbankObjectiveGuide(layout);
 let cases=0;
 for(let stage=0;stage<5;stage++){
  layout.setStage(stage);const poses=new Map(),add=(x,n)=>{const p=[x,n,2.4];if(layout.groundAt(...p)!==null)poses.set(p.join(','),p);};
  for(let x=-131.5;x<=-108.5;x+=1)for(let n=-9.5;n<=9.5;n+=1)add(x,n);
  // Both measured 1.2 m openings, including the much tighter carry radius,
  // exact approach points and positions partway across the wall thickness.
  for(const doorX of [-122,-118])for(const dx of [-1,-.8001,-.8,-.7999,-.7001,-.7,-.6999,-.55,-.3,-.1,0,.1,.3,.55,.6999,.7,.7001,.7999,.8,.8001,1]){
   const c=.6-L.reedbankRadius(stage);
   for(const dn of [-c+.000001,-c/2,0,c/2,c-.000001,-c-.04,c+.04])add(doorX+dx,-6+dn);
  }
  for(const p of poses.values())for(const live of [false,true]){
   const s=layout.spawnAt(p);let route=guide(p,stage);assert(route,'missing route from '+p+' stage '+stage);
   const advance=(x,n)=>{
    const dx=x-s.x,dn=n-s.n,d=Math.hypot(dx,dn),gain=Math.min(1,d/1.2);
    L.stepReedbank(s,d?{x:dx/d*gain,n:dn/d*gain}:{x:0,n:0},1/120,layout);
    assert.equal(layout.groundAt(s.x,s.n,s.h),2.4,'walk left public surface');
   };
   if(live){
    let arrived=false;
    for(let i=0;i<4800;i++){
     if(i%18===0)route=guide([s.x,s.n,s.h],stage);
     assert(route,'live route disappeared');
     const [x,n]=route.points[1]??route.points[0];
     if(Math.hypot(x-s.x,n-s.n)<.025&&layout.nearestStation(s)?.id===L.reedbankObjective(stage).station){arrived=true;break;}
     advance(x,n);
    }
    assert(arrived,'live route stalled from '+p+' stage '+stage);
   }else{
    for(const [x,n] of route.points.slice(1)){
     let reached=false;
     for(let i=0;i<1500;i++){
      if(Math.hypot(x-s.x,n-s.n)<.025){
       for(let k=0;k<60;k++){
        L.stepReedbank(s,{x:0,n:0},1/120,layout);
        assert.equal(layout.groundAt(s.x,s.n,s.h),2.4);
       }
       reached=true;break;
      }
      advance(x,n);
     }
     assert(reached,'displayed route stalled from '+p+' stage '+stage+' toward '+x+','+n);
    }
   }
   assert.equal(layout.nearestStation(s)?.id,L.reedbankObjective(stage).station);
   assert.equal(layout.getStage(),stage,'guidance changed carry state');
   cases++;
  }
 }
 assert(cases>=4400,'doorway coverage unexpectedly shrank');
});


test('Reedbank sampled marker supports held walking and sprint touches through measured carry doorways',async()=>{
 const {settlementGuideStick,settlementCameraInput,createSettlementHudCadence,SETTLEMENT_GUIDE_RADIUS}=await import('../public/blackroot/hub-layout.mjs');
 const layout=L.createReedbankLayout(source),guide=L.createReedbankObjectiveGuide(layout);
 const orbit=.73,eye={x:Math.sin(orbit)*7,z:Math.cos(orbit)*7},look={x:0,z:0};
 let cases=0;
 for(let stage=0;stage<5;stage++){
  layout.setStage(stage);const poses=[],add=(x,n)=>{if(layout.groundAt(x,n,2.4)!==null)poses.push([x,n,2.4]);};
  for(let x=-131.5;x<=-108.5;x+=2)for(let n=-9.5;n<=9.5;n+=2)add(x,n);
  for(const x of [-122,-118])for(const dx of [-.8,-.55,0,.55,.8])for(const dn of [-.06,0,.06])add(x+dx,-6+dn);
  for(const p of poses)for(const hz of [4,10])for(const sprint of [false,true]){
   const s=layout.spawnAt(p);let route,pose,station,marker,move={x:0,n:0,sprint},hit=false;
   const refresh=()=>{pose=[s.x,s.n,s.h];route=guide(pose,stage);station=layout.nearestStation(s);assert(route,'Missing measured route');project();};
   const project=()=>{marker=settlementGuideStick(route,pose,Boolean(route&&station?.id===route.station&&route.points.length===1),eye,look,orbit,sprint,L.REEDBANK_GUIDE_INTERMEDIATE_GAIN);};
   const hud=createSettlementHudCadence(refresh,project);
   for(let i=0;i<=40*hz;i++){
    const live=layout.nearestStation(s);hud(1000*i/hz,live);
    if(route.points.length===1&&live?.id===route.station){assert.equal(marker,null);hit=true;break;}
    // Reproduce a one-second held input using the marker's displayed pixel
    // precision rather than continuously steering a mathematical controller.
    if(i%hz===0){assert(marker);const x=Number((marker.x*SETTLEMENT_GUIDE_RADIUS).toFixed(2))/SETTLEMENT_GUIDE_RADIUS,n=-Number((-marker.n*SETTLEMENT_GUIDE_RADIUS).toFixed(2))/SETTLEMENT_GUIDE_RADIUS,mag=Math.max(1,Math.hypot(x,n));move=settlementCameraInput(x/mag,n/mag,sprint,eye,look,orbit);}
    L.stepReedbank(s,move,1/hz,layout);assert.equal(layout.groundAt(s.x,s.n,s.h),2.4,'Guided input left the public floor');
   }
   assert(hit,'Held marker stalled: '+JSON.stringify({p,stage,hz,sprint,final:[s.x,s.n]}));
   assert.equal(layout.getStage(),stage,'Guidance changed carry phase');cases++;
  }
 }
 assert.equal(cases,1408,'Measured scenario coverage changed');
 const p=[0,0,0],direct={points:[p,[.5,0,0]]},via={points:[p,[.5,0,0],[1,0,0]]};
 assert.deepEqual(settlementGuideStick(direct,p,false,eye,look,orbit,false,L.REEDBANK_GUIDE_INTERMEDIATE_GAIN),settlementGuideStick(direct,p,false,eye,look,orbit));
 assert.equal(settlementGuideStick(via,p,false,eye,look,orbit).strength,.225,'Other settlements retain their existing gain');
 assert.equal(settlementGuideStick(via,p,false,eye,look,orbit,false,L.REEDBANK_GUIDE_INTERMEDIATE_GAIN).strength,.125);
});
test('indexed Reedbank collision matches exhaustive measured solids across all carry phases and custom radii',()=>{
 const layout=L.createReedbankLayout(source);
 const points=[];
 for(let x=-132;x<=-108;x+=.5)for(let n=-10;n<=10;n+=.5)points.push([x,n]);
 for(const {box:[x,n,w,d]} of layout.solids())for(const radius of [0,.05,.37,.52,.52000001,1])for(const sign of [-1,1])for(const delta of [-1e-9,0,1e-9]){
  points.push([x+sign*(w/2+radius+delta),n],[x,n+sign*(d/2+radius+delta)]);
 }
 for(let stage=0;stage<=5;stage++){
  layout.setStage(stage);const solids=layout.solids(stage);
  for(const [x,n] of points)for(const radius of [0,.05,.37,.52,.52000001,1,3])for(const ignore of [null,'wall','INT-EXT-01-B01-P04']){
   const inside=x>=-132+radius&&x<=-108-radius&&n>=-10+radius&&n<=10-radius&&L.REEDBANK_ROOMS.includes(layout.roomAt(x,n));
   const expected=inside&&!solids.some(c=>c.id!==ignore&&L.reedbankOverlaps(x,n,radius,c.box))?2.4:null;
   assert.equal(layout.groundAt(x,n,2.4,radius,ignore),expected);
  }
 }
});
