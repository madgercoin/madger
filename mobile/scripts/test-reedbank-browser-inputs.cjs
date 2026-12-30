'use strict';
/** Unit fixtures for proof rejection and observer ownership. These are not
 * gameplay attempts, earned saves or a claimed browser/native release. */
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const K=require('./reedbank-kitchen-browser.cjs');
const clone=structuredClone,board={id:'way02-raised-causeway',revision:1};
const local=(stage=0,position=[-120,-8,2.4])=>({version:1,space:'kitchen',floor:0,stage,carrying:stage===2?'empty':stage===3?'prepared':null,position,visited:stage?['serving','basket']:[],visitedRooms:stage?['Common room']:[]});
const origin=()=>({checkpoint:null,checkpointSha256:null,journey:null,world:{at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2},local:{stage:4,floor:0,space:'accord',position:[-120,5.2,0],visited:['arrival','list','guide'],visitedRooms:['Passage','Shelter west','Shelter east','Dry store','Guide/wash']},priorResult:{id:'won-way01',won:true,distance:1080,score:9000,coins:12,date:'2026-12-09T00:00:00Z'},priorCopies:1,result:null,resultCopies:0,coins:22,gems:3,runs:1,heroShards:{snow:1,gorilla:0,bot:0},heroUnlocks:{snow:false,gorilla:false,bot:false},completedIds:['won-way01']});
const earned=()=>({distance:1080,x:-2.15,y:0,time:95,coins:5,gems:2,hp:2,lives:0,shields:0,keys:0,usedCount:3,used:[20001,20004,20012],heroShards:{snow:1,gorilla:0,bot:0}});
function saved(stage=0,position=stage?[-124.1,-4.1,2.4]:[-120,-8,2.4]){const b=origin();return {sha256:'a'.repeat(64),profile:{version:1,best:9000,runs:2,gems:5,coins:27+(stage===5?10:0),heroShards:{snow:2,gorilla:0,bot:0},heroUnlocks:b.heroUnlocks,upgrades:{armor:0,magnet:0,fortune:0},discoveries:[],history:[{id:'won-way02',won:true,distance:1080,score:6000,coins:5,gems:2,date:'2026-12-09T00:02:00Z'},b.priorResult],completedIds:['won-way01','won-way02'],checkpoint:null,settings:{sound:true,calm:false,music:true},world:{version:1,at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,journey:null,hub:{position:[288,0,0],stage:3,terraceErrand:3,visited:['gate']},settlements:{latchford:b.local,reedbank:local(stage,position)}}}};}
function report(){const source={checkoutHead:'1'.repeat(40),exportEntrySha256:'2'.repeat(64)},victory={runId:'won-way02',mode:'won',focused:true,hidden:false,at:2000,hudAt:1980,hudVersion:5,drawAt:1990,drawFrames:10,receivedAt:5000,roundTripMs:20,documentAt:1700000000000,renderer:'pbr',graphics:{drawCalls:42,triangles:80000},hud:{distance:1080,lane:-1,action:'running',route:'main',score:6000},draw:{runId:'won-way02',mode:'won',transitBoard:board,transitProgress:earned(),frameAt:1990,renderedFrames:15,contextGeneration:1,distance_m:1080,lane:-1,action:'running',route:'main',score:6000},renderInfo:{transitBoard:board,biome:'river',route:'main',terrainMaterial:'causeway-stone',madgerRig:'authored-3d',causeway:{pavementTriangles:700,riverTriangles:2128}}};return {attempts:1,source,latchford:{status:'PASS',runId:'won-way01'},way02:{status:'PASS',attempts:1,source,runId:'won-way02',baseline:origin(),reload:{status:'PASS'},victory,inputs:[{warning:{text:'BROKEN TRAIL'},after:{},receipts:[{type:'keydown',trusted:true}]}],reloadedArrival:K.journeyProof(saved().profile,'won-way01','won-way02')}};}
const draw=(extra={})=>({sessionId:'kitchen-a',place:'reedbank',mode:'settlement',space:'kitchen',active:true,frameAt:1000,renderedFrames:20,drawCalls:50,triangles:42000,pixelRatio:.9,frameMs:16,footprints:1,measuredDoors:8,floor:0,position:[-124.1,-4.1,2.4],room:'Common room',velocity:[0,0],input:[0,0],distance:20,stage:2,carrying:'empty',...extra});
const sample=(extra={})=>({at:1020,receivedAt:5000,roundTripMs:20,documentAt:1700000000000,draw:draw(),focused:true,hidden:false,error:false,canvasVisible:true,loadingOverlay:false,...extra});
test('earned access rejects a standalone preloaded profile, an unfinished original scope or an unobserved replacement victory',()=>{
 K.validateEarnedKitchenAccess(report(),saved());
 for(const mutate of [r=>r.attempts=2,r=>r.latchford.status='FAIL',r=>r.latchford.runId='other',r=>r.way02.status='FAIL',r=>r.way02.attempts=0,r=>r.way02.reload.status='FAIL',r=>r.way02.victory=null,r=>r.way02.victory.draw.transitBoard={id:'causeway',revision:1},r=>r.way02.victory.draw.transitProgress.distance=1079,r=>r.way02.inputs=[],r=>r.way02.inputs[0].receipts[0].trusted=false,r=>r.way02.source={checkoutHead:'other'},r=>r.way02.reloadedArrival.coins++]){const r=report();mutate(r);assert.throws(()=>K.validateEarnedKitchenAccess(r,saved()));}
 for(const s of [saved(2),saved(5)])assert.throws(()=>K.validateEarnedKitchenAccess(report(),s));assert.throws(()=>K.validateEarnedKitchenAccess({},saved()));
});
test('the helper refuses input when only a durable fixture is provided without actual prior journey proof',async()=>{
 let clicks=0,reads=0;const r={attempts:1,source:{}};await assert.rejects(K.verifyReedbankKitchen({page:{evaluate:async()=>{reads++;return saved();}},report:r,record(){},click:async()=>{clicks++;},shot:async()=>{},assertHealthy(){}}),/original real journey/);assert.equal(clicks,0);assert.equal(reads,1);assert.equal(r.reedbank.status,'FAIL');assert(r.reedbank.failure);
});
test('fresh post-draw Kitchen validation retains the two-second bound, exact datum, room and carry identity',()=>{
 assert.equal(K.validateKitchenSample(sample(),'kitchen-a',sample().documentAt).carrying,'empty');
 for(const patch of [{place:'latchford'},{space:'civic'},{mode:'hub'},{sessionId:'old'},{active:false},{frameAt:1021},{frameAt:-1000},{renderedFrames:1},{renderedFrames:2.5},{drawCalls:0},{triangles:0},{floor:1},{position:[-124.1,-4.1,0]},{position:[-128,1,2.4]},{room:'Kitchen'},{footprints:49},{measuredDoors:98},{stage:6},{carrying:null},{velocity:[NaN,0]},{input:[0,Infinity]},{frameMs:-1}])assert.throws(()=>K.validateKitchenSample(sample({draw:draw(patch)}),'kitchen-a',sample().documentAt));
 for(const patch of [{hidden:true},{focused:false},{error:true},{roundTripMs:2000},{roundTripMs:-1},{at:999},{documentAt:0},{documentAt:sample().documentAt+1}])assert.throws(()=>K.validateKitchenSample(sample(patch),'kitchen-a',sample().documentAt));assert.throws(()=>K.validateKitchenSample(sample(),'kitchen-a',sample().documentAt,7000));
});
test('a completed draw behind the React loading overlay cannot attest interactive Kitchen readiness',()=>{
 const dismissed=sample(),after=sample({at:1080,draw:draw({renderedFrames:21,frameAt:1070})});K.validateKitchenEntry(dismissed,after);
 for(const patch of [{loadingOverlay:true},{canvasVisible:false}])assert.throws(()=>K.validateKitchenEntry({...dismissed,...patch},after),/loading overlay/);
 for(const patch of [{loadingOverlay:true},{draw:draw()},{draw:draw({renderedFrames:21,frameAt:1020})},{draw:draw({renderedFrames:21,frameAt:1070,sessionId:'other'})},{documentAt:after.documentAt+1}])assert.throws(()=>K.validateKitchenEntry(dismissed,{...after,...patch}));
});
const still=(frame,at,patch={})=>sample({at:at+20,draw:draw({frameAt:at,renderedFrames:frame,...patch})});
test('exact stationary evidence needs three distinct increasing draws over 250 ms with no braking tail',()=>{
 const next=K.createKitchenStationaryObserver('kitchen-a',sample().documentAt);assert.equal(next(still(20,1000)),null);assert.equal(next(still(21,1120)),null);assert.equal(next(still(22,1240)),null);const proof=next(still(23,1260));assert.equal(proof.drawCount,4);assert.equal(proof.spanMs,260);assert.deepEqual(proof.first.draw.position,proof.last.draw.position);
 for(const patch of [{input:[.0001,0]},{velocity:[.001,0]},{position:[-124.1+1e-12,-4.1,2.4]}]){const observe=K.createKitchenStationaryObserver('kitchen-a',sample().documentAt);observe(still(20,1000));observe(still(21,1200));assert.equal(observe(still(22,1300,patch)),null);assert.equal(observe(still(23,1400)),null);assert.equal(observe(still(24,1550)),null);assert(observe(still(25,1700)));}
});
test('stale, repeated, contradictory and wrong-document frames cannot accumulate stationary evidence',()=>{
 const next=K.createKitchenStationaryObserver('kitchen-a',sample().documentAt);next(still(20,1000));for(let i=0;i<5;i++)assert.equal(next({...still(20,1000),at:1300+i*10}),null);
 for(const current of [still(19,1100),still(21,1000),still(20,1100),still(20,1000,{position:[-124.2,-4.1,2.4]}),{...still(21,1200),documentAt:1},{...still(21,1200),at:4000}]){const observe=K.createKitchenStationaryObserver('kitchen-a',sample().documentAt);observe(still(20,1000));assert.throws(()=>observe(current));}
});
test('saved carry/reward proof preserves the complete prior profile and the exact resting position',()=>{
 K.validateKitchenSave(saved(2),saved(),2,draw());
 for(const mutate of [s=>s.profile.coins++,s=>s.profile.world.gameDays++,s=>s.profile.world.hub.position[0]++,s=>s.profile.world.settlements.latchford.stage=0,s=>s.profile.heroShards.snow++,s=>s.profile.gems++,s=>s.profile.history[0].won=false,s=>s.profile.completedIds.push('duplicate'),s=>s.profile.settings.music=false,s=>s.profile.world.settlements.reedbank.position[0]+=1e-12,s=>s.profile.world.settlements.reedbank.carrying='prepared',s=>s.profile.world.settlements.reedbank.floor=1,s=>s.profile.world.settlements.reedbank.visitedRooms.push('Guest A')]){const s=saved(2);mutate(s);assert.throws(()=>K.validateKitchenSave(s,saved(),2,draw()));}
 K.validateKitchenSave(saved(5),saved(),5,draw({stage:5,carrying:null}));const twice=saved(5);twice.profile.coins+=10;assert.throws(()=>K.validateKitchenSave(twice,saved(),5));
});
test('direct stage-2 reload needs a new document and scene plus identical full durable profile and rendered pose',()=>{
 const before={observation:sample(),saved:saved(2)},after={observation:sample({documentAt:sample().documentAt+5000,draw:draw({sessionId:'kitchen-b'})}),saved:saved(2)};K.validateKitchenColdRestore(before,after,saved());
 for(const mutate of [a=>a.observation.documentAt=before.observation.documentAt,a=>a.observation.draw.sessionId='kitchen-a',a=>a.observation.draw.position[0]+=.000001,a=>a.observation.draw.carrying='prepared',a=>a.saved.sha256='b'.repeat(64),a=>a.saved.profile.world.settlements.reedbank.visited.reverse(),a=>a.saved.profile.world.settlements.reedbank.stage=3,a=>a.saved.profile.world.hub.stage=0]){const a=clone(after);mutate(a);assert.throws(()=>K.validateKitchenColdRestore(before,a,saved()));}
});
test('atlas reentry uses a new renderer in the same document and cannot tolerate even subvisible pose movement',()=>{
 const before=sample({draw:draw({stage:5,carrying:null})}),after=sample({draw:draw({stage:5,carrying:null,sessionId:'kitchen-b'})});K.validateKitchenReentry(before,after,saved(5));
 for(const patch of [{documentAt:sample().documentAt+1},{draw:{...after.draw,sessionId:'kitchen-a'}},{draw:{...after.draw,position:[-124.1+1e-12,-4.1,2.4]}},{draw:{...after.draw,stage:0}}])assert.throws(()=>K.validateKitchenReentry(before,{...after,...patch},saved(5)));
});
test('the complete durable-profile reader never writes storage or exposes an active checkpoint',async()=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');let raw=JSON.stringify(saved(2).profile),writes=0;Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>raw,setItem(){writes++;throw Error('Forbidden write');}}});
 try{const proof=await K.readKitchenSavedProof();assert.deepEqual(proof.profile,saved(2).profile);assert.equal(proof.sha256,crypto.createHash('sha256').update(raw).digest('hex'));const active=saved(2).profile;active.checkpoint={seed:123456,course:['unobserved']};raw=JSON.stringify(active);await assert.rejects(K.readKitchenSavedProof(),/completed journey/);assert.equal(writes,0);}
 finally{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage;}
});
function withPage(run){
 const names=['window','document','requestAnimationFrame','cancelAnimationFrame'],old=new Map(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));let now=1000,id=0,focused=true;const callbacks=new Map(),listeners=new Map(),window={performance:{now:()=>now,timeOrigin:1700000000000},madgerSettlementDiagnostics:null,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:(k,f)=>{if(listeners.get(k)===f)listeners.delete(k);}},document={hidden:false,hasFocus:()=>focused};
 try{for(const [k,v]of Object.entries({window,document,requestAnimationFrame:f=>{callbacks.set(++id,f);return id;},cancelAnimationFrame:k=>callbacks.delete(k)}))Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:v});const observer=K.installKitchenObserver();const frame=(d,at=d.frameAt)=>{now=at;window.madgerSettlementDiagnostics=Object.freeze(d);const [k,f]=callbacks.entries().next().value;callbacks.delete(k);f();};run({observer,frame,document,focus:v=>{focused=v;},callbacks,listeners});observer.dispose();}
 finally{for(const k of names){const v=old.get(k);if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];}}
}
test('the independent observer counts only actual completed draws and labels callback/frame-number evidence honestly',()=>withPage(({observer,frame})=>{
 frame(draw());frame(draw(),1100);frame(draw({renderedFrames:22,frameAt:1200,frameMs:40,pixelRatio:.6}));const stats=observer.performance();assert.equal(stats.observedSamples,2);assert.equal(stats.observedSpanMs,200);assert.equal(stats.unobservedSnapshotFrameNumbers,1);assert.deepEqual(stats.metrics.frameMs,{min:16,max:40,mean:28});assert.match(stats.scope,/not GPU time/);assert.match(stats.spanMeaning,/not active rendering time/);assert.equal(stats.documentAt,sample().documentAt);
}));
test('unchanged frozen frames still expose focus loss and stale health instead of hiding a stalled tail',()=>withPage(({observer,frame,focus})=>{
 frame(draw());focus(false);frame(draw(),1100);focus(true);frame(draw(),4001);const stats=observer.performance();assert.equal(stats.observedSamples,1);assert.equal(stats.excludedObservations.inactive,1);assert.equal(stats.excludedObservations.stale,1);assert.equal(stats.observedSpanMs,0);
}));
test('observer retention is bounded and disposal removes its own receipts and animation callback',()=>withPage(({observer,frame,callbacks,listeners})=>{
 for(let i=0;i<610;i++)frame(draw({renderedFrames:20+i,frameAt:1000+i*16}));const s=observer.performance();assert.equal(s.observedSamples,610);assert.equal(s.rawSamples.length,600);assert.equal(s.rawSamplesDiscarded,10);assert.equal(s.rawSamples[0].renderedFrames,30);
 const target={getAttribute:()=>null,textContent:'Enter Reedbank Kitchen'};listeners.get('click')({type:'click',isTrusted:true,target:{closest:()=>target},clientX:15,clientY:30});const receipt=observer.read().receipts[0];assert.equal(receipt.trusted,true);assert.equal(receipt.label,'Enter Reedbank Kitchen');assert.equal(receipt.type,'click');observer.dispose();observer.dispose();assert.equal(callbacks.size,0);assert.equal(listeners.size,0);
}));
test('failed or never-returning observer cleanup still attempts bounded handle disposal and retains recorded stats',async()=>{
 let disposed=0,recorded=null;await K.disposeKitchenObserver({evaluate:async()=>({samples:3}),dispose:async()=>{disposed++;}},s=>{recorded=s;},25);assert.deepEqual(recorded,{samples:3});assert.equal(disposed,1);
 await assert.rejects(K.disposeKitchenObserver({evaluate:()=>new Promise(()=>{}),dispose:async()=>{disposed++;}},()=>{},25),/within 25 ms/);assert.equal(disposed,2);
 recorded=null;await assert.rejects(K.disposeKitchenObserver({evaluate:async()=>({samples:4}),dispose:()=>new Promise(()=>{})},s=>{recorded=s;},25),/within 25 ms/);assert.deepEqual(recorded,{samples:4});
 await assert.rejects(K.disposeKitchenObserver({evaluate:async()=>{throw Error('observed read failure');},dispose:async()=>{disposed++;}},()=>{},25),/observed read failure/);assert.equal(disposed,3);
});
test('the new scope retains original transport helpers, exact stage-2 direct reload and a single finite budget',()=>{
 const source=fs.readFileSync(path.join(__dirname,'reedbank-kitchen-browser.cjs'),'utf8');assert.equal(K.SCOPE_MS,360000);assert.match(source,/require\('\.\/latchford-arrival-browser\.cjs'\)/);assert.match(source,/require\('\.\/hub-joystick-pulse\.cjs'\)/);assert.match(source,/page\.reload\(\{waitUntil:'domcontentloaded'/);assert(source.indexOf("followLeg('collect')")<source.indexOf('page.reload('));assert(source.indexOf('page.reload(')<source.indexOf("clickObserved('LEAVE KITCHEN')"));assert(!/localStorage\.(?:setItem|removeItem|clear)\s*\(|\bevaluate\([^\n]*=>[^\n]*(?:setState|teleport|madgerMount)/.test(source));assert.match(source,/left<\.035/);assert.match(source,/Math\.hypot\(\.\.\.d\.velocity\)>1e-9/);assert.match(source,/getByText\('Entering Reedbank Kitchen'.*state:'hidden'/);assert.match(source,/getByRole\('button',\{name:'Return to Expedition'.*state:'hidden'/);
});
async function physicalItinerary(frameMs,{fine=false,extra=1}={}){
 const {precisePulse,joystickCoordinates}=require('./latchford-arrival-browser.cjs'),{observePulse}=require('./hub-joystick-pulse.cjs');
 const {createReedbankLayout,stepReedbank,reedbankPosition}=await import('../public/blackroot/reedbank-layout.mjs'),{hubFrameSeconds}=await import('../public/blackroot/hub-layout.mjs');const source=JSON.parse(fs.readFileSync(path.join(__dirname,'../public/blackroot/canon/reedbank-kitchen-3.1.json'))),ts=require('typescript'),os=require('node:os'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'reedbank-input-contract-'));
 try{for(const name of ['companions','core','canal-road-course','transit-boards','profile','river','river-journey','math'])fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);require('./caravan-test-fixture.cjs').copyCaravanModules(dir);const P=require(path.join(dir,'profile.js'));
 // One extra held frame represents delayed pointer-up delivery. This tests
 // the actual walker, door width and integer pointer lattice, not GPU timing.
  const layout=createReedbankLayout(source);let state=layout.spawnAt(),profile=P.normalizeProfile(saved().profile),totalMs=0,travelled=0,waypoints=0;const stages=[],startPosition=reedbankPosition(state);
  const step=input=>{const before=state.distance;stepReedbank(state,input,hubFrameSeconds(frameMs),layout);totalMs+=frameMs;travelled+=state.distance-before;assert.equal(layout.groundAt(state.x,state.n,state.h),2.4);};
  for(const leg of K.KITCHEN_ROUTE){for(const target of leg.points){
   let gain=0,elapsed=0,pulses=0;
   while(Math.hypot(target[0]-state.x,target[1]-state.n)>=.035||Math.hypot(state.vx,state.vn)>=.08){
    assert(elapsed<20000&&pulses++<80,'Quantized input did not align at '+frameMs+' ms: '+target);
    const dx=target[0]-state.x,dn=target[1]-state.n,distance=Math.hypot(dx,dn),plan=precisePulse(distance,frameMs,gain),pointer=(fine?K.kitchenJoystickCoordinates:joystickCoordinates)(81,830,distance?[plan.strength*dx/distance,plan.strength*dn/distance]:[0,0],distance),start=state.distance;
    for(let i=0;i<Math.ceil(plan.holdMs/frameMs)+extra;i++){step({x:pointer.input[0],n:pointer.input[1]});elapsed+=frameMs;}
    do{step({x:0,n:0});elapsed+=frameMs;}while(Math.hypot(state.vx,state.vn)>=.08);
    gain=observePulse({...plan,strength:Math.hypot(...pointer.input)},state.distance-start);
   }
   assert(Math.abs(state.n-target[1])<.035,'Doorway lateral tolerance was weakened');assert.equal(layout.roomAt(state.x,state.n),target[2]);waypoints++;
  }
  // Use the same exact stationary evidence rule before the real profile action.
  const observe=K.createKitchenStationaryObserver('kitchen-a',sample().documentAt);let proof=null;for(let i=0;i<Math.ceil(10000/frameMs);i++){step({x:0,n:0});proof=observe(still(100+i,1000+i*frameMs,{position:reedbankPosition(state),velocity:[state.vx,state.vn],stage:profile.world.settlements.reedbank.stage,carrying:profile.world.settlements.reedbank.carrying,room:layout.roomAt(state.x,state.n)}));if(proof)break;}assert(proof,'The physical actor must really settle before the contextual action');
  if(leg.station){const result=P.reedbankInteraction(profile,leg.station,reedbankPosition(state));assert.equal(result.reply.stage,leg.stage,result.reply.message);profile=P.normalizeProfile(JSON.parse(JSON.stringify(result.profile)));layout.setStage(leg.stage);stages.push(leg.stage);assert.deepEqual(profile.world.settlements.reedbank.position,reedbankPosition(state));assert.equal(layout.groundAt(state.x,state.n,state.h),2.4);
   if(leg.id==='collect'){const durable=JSON.stringify(profile);profile=P.normalizeProfile(JSON.parse(durable));assert.equal(JSON.stringify(profile),durable);state=layout.spawnAt(profile.world.settlements.reedbank.position);assert.equal(profile.world.settlements.reedbank.carrying,'empty');}
  }
 }
  const targets=K.KITCHEN_ROUTE.flatMap(leg=>leg.points),nominalMetres=targets.reduce((sum,target,i)=>{const prior=i?targets[i-1]:startPosition;return sum+Math.hypot(target[0]-prior[0],target[1]-prior[1]);},0);
  // Every actual waypoint is at most .035 m from its prescribed center. Each
  // interior endpoint can shorten two adjacent legs; the final endpoint only
  // one. The first source spawn is exact, so this is the geometric lower bound
  // for the authored route, independent of braking tails or path overshoot.
  const minimumMetres=nominalMetres-(2*targets.length-1)*.035;
  assert.deepEqual(stages,[1,2,3,4,5]);assert.equal(profile.coins,saved().profile.coins+10);assert.equal(waypoints,targets.length);assert(travelled>=minimumMetres,'The physical traversal did not cover the route-derived minimum distance');assert(totalMs<K.SCOPE_MS,'Modeled input/settling alone exceeds the complete scope budget');return {frameMs,waypoints,stages,nominalMetres,minimumMetres,travelled,totalMs};
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
test('the exact exported itinerary completes every carry phase through pixel-quantized physical inputs at observed CI cadences',async t=>{
 const results=[];for(const frameMs of [83,90,100,105,160])results.push(await physicalItinerary(frameMs));t.diagnostic('Physics/transport cadence model only, excluding asset/UI/automation overhead: '+JSON.stringify(results));
});
test('the retained unobserved 250 ms plus extra-held-frame counterexample rejects rather than relaxing door precision',async()=>{
 await assert.rejects(physicalItinerary(250),/Quantized input did not align at 250 ms/);
});

test('Reedbank input reads return only events after the requested cursor',()=>withPage(({observer,listeners})=>{
 const tag='360 degree movement joystick';
 const fire=(type,n)=>listeners.get(type)({type,isTrusted:true,target:{closest:()=>({getAttribute:()=>tag})},clientX:n,clientY:n});
 for(let i=0;i<700;i++)fire('pointerdown',i);
 const before=observer.cursor();
 assert.equal(before,700);assert.equal(observer.read().receipts.length,48);
 fire('pointerdown',701);fire('pointerup',702);
 const next=observer.read(before);
 assert.deepEqual(next.receipts.map(r=>r.sequence),[701,702]);
 assert(next.receipts.every(r=>r.label===tag&&r.trusted));
 assert.deepEqual(observer.read(next.sequence).receipts,[]);
 observer.dispose();
}));
test('a stalled remote release is identified separately from a failed reading, with no retry',async()=>{
 const events=[];let attempts=0;
 await assert.rejects(K.disposeKitchenObserver({evaluate:async()=>({samples:1}),dispose:()=>{attempts++;return new Promise(()=>{});}},()=>{},30,
  (name,t)=>events.push([name,t.outcome])),/within 30 ms/);
 assert.equal(attempts,1);assert.deepEqual(events,[['dispose-frame-observer','returned'],['release-observer-handle','timed_out']]);
});

test('same-document atlas rotation archives the prior renderer and retains monotonic trusted input receipts',()=>withPage(({observer,frame,callbacks,listeners})=>{
 frame(draw());frame(draw({renderedFrames:21,frameAt:1016}));const target={getAttribute:()=>null,textContent:'Close world map'};const click=()=>listeners.get('click')({type:'click',isTrusted:true,target:{closest:()=>target},clientX:15,clientY:30});click();const before=observer.cursor();
 assert.throws(()=>observer.rotateScene('foreign'),/foreign scene/);const archived=observer.rotateScene('kitchen-a');assert.equal(archived.observedSamples,2);assert.equal(archived.sessionId,'kitchen-a');assert.equal(archived.inputCursorAtRotation,before);assert.equal(callbacks.size,1);assert.equal(listeners.size,4);
 frame(draw({renderedFrames:22,frameAt:1032}));assert.equal(observer.performance().observedSamples,0);frame(draw({sessionId:'fresh',renderedFrames:2,frameAt:1048}),4000);assert.equal(observer.performance().observedSamples,0);
 frame(draw({sessionId:'fresh',renderedFrames:3,frameAt:4016}));assert.equal(observer.performance().sessionId,'fresh');assert.equal(observer.performance().observedSamples,1);assert.equal(observer.performance().excludedObservations.identity,1);assert.equal(observer.performance().excludedObservations.stale,1);
 click();assert.equal(observer.read(before).receipts.length,1);assert.equal(observer.read(before).receipts[0].sequence,before+1);assert.equal(archived.rawSamples.length,2);assert.equal(archived.rawSamples[0].renderedFrames,20);assert.throws(()=>observer.rotateScene('kitchen-a'),/foreign scene/);
}));
test('atlas rotation fails before a valid renderer has been bound',()=>withPage(({observer})=>{assert.throws(()=>observer.rotateScene('kitchen-a'),/foreign scene/);}));

test('the rotated input cursor needs no second transport read and accepts only a new trusted Close world map receipt',async()=>{
 const label='Close world map',before=17;
 const old={sequence:before,type:'click',trusted:true,label},fresh={...old,sequence:before+1};
 const attempt=async(events,prior=before)=>{
  const result={inputs:[]},counts={cursor:0,click:0,read:0,record:0};
  const run=K.clickKitchenButton({label,before:prior,cursor:async()=>{counts.cursor++;throw Error('Redundant input cursor RPC');},click:async(name,timeout)=>{counts.click++;assert.equal(name,label);assert.equal(timeout,10000);},receipts:async(n)=>{counts.read++;assert.equal(n,before);return events;},remaining:n=>n,result,record:()=>counts.record++});
  return {run,result,counts};
 };
 const good=await attempt([old,fresh]);await good.run;assert.deepEqual(good.counts,{cursor:0,click:1,read:1,record:2});assert.equal(good.result.inputs[0].attempt,1);
 for(const receipts of [[old],[{...fresh,trusted:false}],[{...fresh,label:'Enter Reedbank Kitchen'}],[{...fresh,type:'pointerup'}],[{...fresh,sequence:NaN}]]){
  const bad=await attempt(receipts);await assert.rejects(bad.run,/lacks a trusted click/);assert.equal(bad.counts.cursor,0);assert.equal(bad.counts.click,1);assert.equal(bad.counts.read,1);
 }
 const invalid=await attempt([fresh],-1);await assert.rejects(invalid.run,/Invalid Kitchen input cursor/);assert.equal(invalid.counts.click,0);
});
test('ordinary Kitchen clicks still read a current cursor and propagate cursor/receipt errors without a retry',async()=>{
 const label='LEAVE KITCHEN';let reads=0,clicks=0;
 const args={label,cursor:async()=>{reads++;return 3;},click:async()=>{clicks++;},receipts:async n=>[{sequence:n+1,type:'click',trusted:true,label}],remaining:n=>n,result:{inputs:[]},record(){}};
 await K.clickKitchenButton(args);assert.equal(reads,1);assert.equal(clicks,1);
 await assert.rejects(K.clickKitchenButton({...args,cursor:async()=>{throw Error('cursor deadline');}}),/cursor deadline/);assert.equal(clicks,1);
 await assert.rejects(K.clickKitchenButton({...args,receipts:async()=>{throw Error('receipt deadline');}}),/receipt deadline/);assert.equal(clicks,2);
});

const chainReceipt=(sequence,label,type='click',trusted=true)=>({sequence,label,type,trusted});
test('Build50 close-to-entry handoff uses last verified click and no redundant RPC',async()=>{
 const result={inputs:[]},reads=[],clicks=[];let cursorCalls=0;
 const args={before:528,cursor:async()=>{cursorCalls++;throw Error('Redundant input cursor RPC');},click:async(label,timeout)=>{clicks.push([label,timeout]);},receipts:async(n)=>{reads.push(n);return n===528?[chainReceipt(529,'Close world map','pointerdown'),chainReceipt(530,'Close world map','pointerup'),chainReceipt(531,'Close world map')]:[chainReceipt(532,'Enter Reedbank Kitchen','pointerdown'),chainReceipt(533,'Enter Reedbank Kitchen','pointerup'),chainReceipt(534,'Enter Reedbank Kitchen')];},remaining:n=>n,result,record(){}};
 const closed=await K.clickKitchenButton({...args,label:'Close world map',handoff:true});assert.equal(closed,531);
 await K.clickKitchenButton({...args,label:'Enter Reedbank Kitchen',timeout:90000,before:closed});
 assert.equal(cursorCalls,0);assert.deepEqual(reads,[528,531]);assert.deepEqual(clicks,[['Close world map',10000],['Enter Reedbank Kitchen',90000]]);assert.equal(result.inputs[0].handoffCursor,531);
 const source=fs.readFileSync(path.join(__dirname,'reedbank-kitchen-browser.cjs'),'utf8');
 assert(source.includes("const closed=await clickObserved('Close world map',10000,departureCursor,true);const reentered=await enter(closed);"));
 assert(source.indexOf('const departureCursor=await beginKitchenAtlasDeparture')<source.indexOf("await shot('32-kitchen-reedbank-atlas')"));
 assert(source.includes("await clickObserved('Enter Reedbank Kitchen',90000,before);"));
});

test('Build60 archives the old renderer before the atlas mount and chains all three trusted inputs',async()=>{
 const events=[],result={inputs:[]};let sequence=528,atlasOpen=false;
 const clickObserved=(label,timeout,before,handoff=false)=>K.clickKitchenButton({label,timeout,before,handoff,cursor:async()=>{throw Error('Unexpected cursor RPC');},click:async(label)=>{
  events.push(label);if(label==='Interact with Reedbank departures'){assert.equal(atlasOpen,false);atlasOpen=true;}if(label==='Close world map'){assert.equal(atlasOpen,true);atlasOpen=false;}
 },receipts:async n=>{assert.equal(n,sequence);const label=events.at(-1);return [chainReceipt(++sequence,label,'pointerdown'),chainReceipt(++sequence,label,'pointerup'),chainReceipt(++sequence,label)];},remaining:n=>n,result,record(){}});
 const departureCursor=await K.beginKitchenAtlasDeparture({beforeAtlas:{draw:{sessionId:'old-scene'}},rotate:async id=>{assert.equal(id,'old-scene');assert.equal(atlasOpen,false);events.push('rotate');return {sessionId:id,inputCursorAtRotation:sequence};},archive:s=>{assert.equal(s.sessionId,'old-scene');events.push('archive');},clickObserved});
 assert.equal(departureCursor,531);const closed=await clickObserved('Close world map',10000,departureCursor,true);assert.equal(closed,534);await clickObserved('Enter Reedbank Kitchen',90000,closed);
 assert.deepEqual(events,['rotate','archive','Interact with Reedbank departures','Close world map','Enter Reedbank Kitchen']);assert.equal(sequence,537);assert.equal(result.inputs.length,3);
});
test('Build60 rotation and archive failures never initiate departure input',async()=>{
 for(const [rotate,archive,pattern] of [
  [async()=>{throw Error('observation deadline');},()=>{},/observation deadline/],
  [async()=>({sessionId:'wrong',inputCursorAtRotation:5}),()=>{},/foreign renderer/],
  [async()=>({sessionId:'old-scene',inputCursorAtRotation:-1}),()=>{},/archive cursor/],
  [async()=>({sessionId:'old-scene',inputCursorAtRotation:5}),()=>{throw Error('archive write failed');},/archive write failed/]
 ]){
  let clicks=0;await assert.rejects(K.beginKitchenAtlasDeparture({beforeAtlas:{draw:{sessionId:'old-scene'}},rotate,archive,clickObserved:async()=>{clicks++;}}),pattern);assert.equal(clicks,0);
 }
});

test('later or malformed receipts fail the chained handoff without further input',async()=>{
 for(const events of [[chainReceipt(531,'Close world map'),chainReceipt(532,'Other')],[chainReceipt(531,'Close world map'),chainReceipt(530,'Close world map')],[chainReceipt(531,'Close world map'),chainReceipt(532,'Close world map','click',false)],[chainReceipt(531,'Close world map'),chainReceipt(NaN,'Other')]]){
  let clicks=0;await assert.rejects(K.clickKitchenButton({label:'Close world map',before:528,handoff:true,cursor:async()=>{throw Error('redundant');},click:async()=>{clicks++;},receipts:async()=>events,remaining:n=>n,result:{inputs:[]},record(){}}),/terminal trusted click/);assert.equal(clicks,1);
 }
});
test('chained entry still requires a strictly newer trusted click for the actual entry control',async()=>{
 for(const events of [[chainReceipt(531,'Enter Reedbank Kitchen')],[chainReceipt(532,'Enter Reedbank Kitchen','click',false)],[chainReceipt(532,'Close world map')]]){
  let clicks=0;await assert.rejects(K.clickKitchenButton({label:'Enter Reedbank Kitchen',before:531,cursor:async()=>{throw Error('redundant');},click:async()=>{clicks++;},receipts:async()=>events,remaining:n=>n,result:{inputs:[]},record(){}}),/lacks a trusted click/);assert.equal(clicks,1);
 }
});

test('fine trusted-pointer coordinates preserve the coarse driver and its unit-vector limits',()=>{
 const {joystickCoordinates}=require('./latchford-arrival-browser.cjs');
 for(const input of [[0,0],[1,0],[.45,-.35],[.004,.003],[-.004,.003]]){
  assert.deepEqual(K.kitchenJoystickCoordinates(81,830,input,.2),joystickCoordinates(81,830,input));
  const p=K.kitchenJoystickCoordinates(81,830,input,.1);assert(Math.hypot(...p.input)<=1+1e-12);
  const actual=[(p.x-81)/48,-(p.y-830)/48],mag=Math.max(1,Math.hypot(...actual));assert(p.input.every((v,i)=>Math.abs(v-actual[i]/mag)<1e-12));
 }
 const near=K.kitchenJoystickCoordinates(81,830,[.003,.003],.04);
 assert.deepEqual([near.x,near.y],[81.25,829.75]);
});
test('fine approach retains all measured waypoints, carry phases and profile invariants at slow observed-like cadences',async t=>{
 const results=[];
 for(const [frameMs,extra] of [[150,1],[160,2],[200,2],[250,1]])results.push(await physicalItinerary(frameMs,{fine:true,extra}));
 t.diagnostic('Production-walker model, not browser or Android acceptance: '+JSON.stringify(results));
});

test('one post-release observation retains the exact completed draw and strictly newer trusted pulse receipts',()=>withPage(({observer,frame,document,listeners})=>{
 document.body={innerText:''};document.querySelector=()=>({getBoundingClientRect:()=>({width:430,height:920})});frame(draw());
 const target={getAttribute:()=> '360 degree movement joystick',textContent:'Stick'},event=type=>({type,isTrusted:true,target:{closest:()=>target},clientX:25,clientY:50});
 const before=observer.cursor();listeners.get('pointerdown')(event('pointerdown'));listeners.get('pointerup')(event('pointerup'));
 const plain=K.readKitchenPage(),combined=K.readKitchenPage({observer,sequence:before});
 assert.deepEqual(combined.observation.draw,plain.draw);assert.equal(combined.observation.canvasVisible,true);assert.equal(combined.observation.loadingOverlay,false);
 assert.deepEqual(combined.input,observer.read(before));assert.deepEqual(combined.input.receipts.map(e=>[e.type,e.trusted,e.label]),[['pointerdown',true,'360 degree movement joystick'],['pointerup',true,'360 degree movement joystick']]);
 const cursor=combined.input.sequence;listeners.get('click')({...event('click'),isTrusted:false});assert.equal(K.readKitchenPage({observer,sequence:cursor}).input.receipts[0].trusted,false);
 for(const sequence of [-1,1.5,cursor+999])assert.throws(()=>K.readKitchenPage({observer,sequence}),/Invalid Kitchen pulse/);
 assert.throws(()=>K.readKitchenPage({observer:{read:()=>({sequence:3,receipts:[{sequence:1},{sequence:1}]})},sequence:0}),/Invalid Kitchen pulse receipt sequence/);
 document.body.innerText='Entering Reedbank Kitchen';assert.equal(K.readKitchenPage({observer,sequence:cursor}).observation.loadingOverlay,true);
 const source=fs.readFileSync(path.join(__dirname,'reedbank-kitchen-browser.cjs'),'utf8');assert.match(source,/const combined=await read\(prior\);current=combined\.observation;validateKitchenSample\(current,sessionId,documentAt\);const events=combined\.input\.receipts/);assert.match(source,/sequence===undefined\?page\.evaluate\(readKitchenPage\):page\.evaluate\(readKitchenPage,\{observer,sequence\}\)/);
}));
