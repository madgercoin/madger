'use strict';
/**
 * One real-input WAY-01 journey, including a successful saved arrival and reload.
 * Run after exporting the source under test: node scripts/world-journey-browser-smoke.cjs
 * MADGER_JOURNEY_EVIDENCE_DIR selects the evidence directory; CHROMIUM_PATH selects
 * the browser. MADGER_SOFTWARE_GL=1 requests the existing SwiftShader browser mode.
 * MADGER_BURROW_PROVISIONS=1 first requires the optional elevated delivery,
 * direct cold recovery while carrying, and the once-only reward.
 * MADGER_LATCHFORD_EXPLORE=1 additionally requires the physical arrival-round
 * playthrough after the original successful transit and reload gates pass.
 * MADGER_WAY02_CONTINUE=1 requires that entire Latchford scope, then one real
 * outward causeway, exact midcourse reload and saved Reedbank arrival.
 * MADGER_REEDBANK_KITCHEN=1 additionally requires the measured interior,
 * physical carry work, exact carried-state reload and once-only reward.
 * No checkpoints, seeds, course rows, clock overrides or application calls are injected.
 */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const http=require('node:http'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {chromium}=require('playwright');
const {planPulse,observePulse}=require('./hub-joystick-pulse.cjs');
const {boundedDiagnostic}=require('./hub-input-observation.cjs');
const {KEYS,parseHud,validateObservation,createRoadPlanner,confirmedInputDeliverySeconds,validateArrival,installJourneyObserver,waitForChoiceContinuation}=require('./visible-road-input.cjs');
const {createObserverTelemetry,createJourneyObserverOwner}=require('./journey-observer-telemetry.cjs');

const offline=process.env.MADGER_JOURNEY_OFFLINE==='1';
const dist=path.resolve(__dirname,offline?'../.offline-game':'../dist');
const out=path.resolve(process.env.MADGER_JOURNEY_EVIDENCE_DIR||path.resolve(__dirname,'../expedition-evidence/world-journey'));
const software=process.env.MADGER_SOFTWARE_GL==='1';
const exploreProvisions=process.env.MADGER_BURROW_PROVISIONS==='1';
const exploreKitchen=process.env.MADGER_REEDBANK_KITCHEN==='1';
const continueWay02=process.env.MADGER_WAY02_CONTINUE==='1'||exploreKitchen;
const continueWay04=process.env.MADGER_WAY04_CONTINUE==='1';
assert(!(continueWay04&&continueWay02),'Select a single outward Latchford continuation');
const exploreLatchford=process.env.MADGER_LATCHFORD_EXPLORE==='1'||continueWay02||continueWay04;
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  let file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}
  if(!path.extname(file))file+='.html';
  if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end('Not found');}
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
 }catch{res.writeHead(400);res.end();}
});
const median=values=>values.length?[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]:.1;
const brief=observation=>({at:observation.at,receivedAt:observation.receivedAt,roundTripMs:observation.roundTripMs,
 runId:observation.runId,mode:observation.mode,hud:observation.hud,hint:observation.hint,
 hudAt:observation.hudAt,hudVersion:observation.hudVersion,drawAt:observation.drawAt,drawFrames:observation.drawFrames,
 focused:observation.focused,hidden:observation.hidden,renderer:observation.renderer,graphics:observation.graphics});

(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const report={status:'FAIL',scope:'One real-input browser WAY-01 completion and saved Latchford arrival; no Android or physical-device performance claim',
  requestedScopes:[...(exploreProvisions?['burrow-terrace-provisions']:[]),'way01-arrival',...(exploreLatchford?['latchford-arrival-round']:[]),...(continueWay02?['way02-causeway-reedbank']:[]),...(continueWay04?['way04-canal-road-millmere']:[]),...(exploreKitchen?['reedbank-kitchen-carry']:[])],
  attempts:1,startedAt:new Date().toISOString(),checks:[],waypoints:[],observations:[],inputs:[],choices:[],errors:[],badRequests:[],stallWarnings:[]};
 const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 let browser,page,telemetry,owner,runId=null,last=null,serverStarted=false;
 const begun=performance.now();
 try{
  if(offline)report.offlineVerification=execFileSync(process.execPath,[path.join(__dirname,'prepare-offline-game.mjs'),'--verify'],{cwd:path.resolve(__dirname,'..'),encoding:'utf8'}).trim();
  assert(fs.existsSync(path.join(dist,'expedition.html')),'Export the source under test before running the journey acceptance');
  report.source={checkoutHead:execFileSync('git',['rev-parse','HEAD'],{cwd:path.resolve(__dirname,'../..'),encoding:'utf8'}).trim(),
   exportEntrySha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(dist,'expedition.html'))).digest('hex'),
   provenance:'Checkout identity and exported HTML digest only; match the export to its recorded build before attributing these results to a commit.'};
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));serverStarted=true;
  browser=await chromium.launch({headless:true,args:software?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],
   executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page=await context.newPage();
  telemetry=createObserverTelemetry(page,report,'WAY-01');
  owner=createJourneyObserverOwner(telemetry,'way01.journey-observer',()=>installJourneyObserver(page));
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,software,viewport:{width:430,height:920}};
  page.on('pageerror',error=>report.errors.push(String(error)));
  page.on('response',response=>{if(response.status()>=400&&!response.url().endsWith('favicon.ico'))report.badRequests.push({url:response.url(),status:response.status()});});
  page.on('console',message=>{if(message.text().includes('MADGER_EXPEDITION_FRAME_STALL'))report.stallWarnings.push(message.text());});
  const assertHealthy=()=>{assert.deepEqual(report.errors,[],'Browser runtime errors');assert.deepEqual(report.badRequests,[],'Failed game assets');assert.deepEqual(report.stallWarnings,[],'The existing protective frame-stall gate fired');};
  const click=(label,timeout=10000)=>page.getByRole('button',{name:label,exact:true}).click({timeout});
  const shot=name=>page.screenshot({path:path.join(out,name+'.png'),timeout:10000});
  const diag=()=>page.evaluate(()=>window.madgerHubDiagnostics);
  const walk=async target=>{
   const initial=await diag(),distance=Math.hypot(target[0]-initial.position[0],target[1]-initial.position[1]);
   const rect=await page.getByLabel('360 degree movement joystick',{exact:true}).boundingBox();assert(rect,'Missing physical joystick');
   const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,deadline=Date.now()+Math.max(30000,12000+distance*1000);
   const sprint=await page.getByRole('button',{name:'WALK',exact:true}).count()>0;
   const pulses=[],remaining=()=>Math.max(1,deadline-Date.now());
   let reached=false,held=false,observed=initial,learnedGain=0;
   report.activeTarget=target;record();
   try{while(Date.now()<deadline){
    assertHealthy();
    const dx=target[0]-observed.position[0],dn=target[1]-observed.position[1],distance=Math.hypot(dx,dn);
    if(distance<.65&&Math.hypot(...observed.velocity)<.12){reached=true;break;}
    const plan=planPulse(distance,observed.frameMs,sprint,learnedGain),input=[plan.strength*dx/distance,plan.strength*dn/distance],before=observed;
    await page.mouse.move(cx+48*input[0],cy-48*input[1]);
    const began=Date.now();await page.mouse.down();held=true;
    await page.waitForFunction(({frame,input})=>{const d=window.madgerHubDiagnostics;return d?.renderedFrames>frame&&d.input.every((v,i)=>Math.abs(v-input[i])<.012);},
     {frame:before.renderedFrames,input},{timeout:remaining()});
    const acknowledged=await diag(),holdLeft=plan.holdMs-(Date.now()-began);
    if(holdLeft>0)await page.waitForTimeout(Math.min(holdLeft,remaining()));
    await page.mouse.up();held=false;
    await page.waitForFunction(frame=>{const d=window.madgerHubDiagnostics;return d?.renderedFrames>frame&&d.input.every(v=>Math.abs(v)<.01)&&Math.hypot(...d.velocity)<.12;},
     acknowledged.renderedFrames,{timeout:remaining()});
    observed=await diag();learnedGain=observePulse(plan,observed.distance-before.distance);
    const settled=Math.hypot(observed.position[0]-target[0],observed.position[1]-target[1]);
    pulses.push({strength:plan.strength,holdMs:plan.holdMs,elapsedMs:Date.now()-began,travel:observed.distance-before.distance,remaining:settled,frameMs:observed.frameMs});
    if(Math.min(settled,Math.hypot(acknowledged.position[0]-target[0],acknowledged.position[1]-target[1]))<.65&&settled<1.5){reached=true;break;}
   }}finally{if(held)await page.mouse.up();}
   const after=await diag();report.waypoints.push({target,position:after.position,distance:after.distance,frames:after.renderedFrames,frameMs:after.frameMs,pulses});record();
   assert(reached,'Physical joystick did not reach '+JSON.stringify(target));
   assert(Math.hypot(after.position[0]-target[0],after.position[1]-target[1])<1.5,'Joystick did not settle near waypoint');
  };
  const sample=async()=>{
   const began=performance.now(),raw=await owner.read(),receivedAt=performance.now();
   last={...raw,receivedAt,roundTripMs:receivedAt-began,hud:raw.hudLabel?parseHud(raw.hudLabel,raw.scoreLabel):null};
   assert(!last.error,'Visible application recovery/save error');assertHealthy();
   return last;
  };
  const inputs=[];
  const sendInput=async(control,before,warning=null)=>{
   validateObservation(before,runId,performance.now());
   assert(before.buttons.some(button=>button.label===control&&button.enabled),'Required visible control is disabled: '+control);
   const action={control,warning,before:brief(before),proof:'Trusted key delivery and a subsequent visible HUD action; browser observer does not expose native jumpAt'};
   report.inputs.push(action); // Retain attempted input even if response fails.
   const began=performance.now();action.inputStartedAt=began;action.hostInputHandlingMs=began-before.receivedAt;
   await page.keyboard.press(KEYS[control]);
   action.inputDurationMs=performance.now()-began;
   const deadline=performance.now()+2000;
   while(performance.now()<deadline){
    const current=await sample(),receipts=current.inputs.filter(event=>event.sequence>before.inputSequence);
    const deliverySeconds=confirmedInputDeliverySeconds(before,current,control,receipts,began);
    if(deliverySeconds!==null){
     action.deliverySeconds=deliverySeconds;inputs.push(deliverySeconds);
     action.after=brief(current);action.receipts=receipts;record();return current;
    }
    await page.waitForTimeout(20);
   }
   throw Error('No fresh same-run visible response to one trusted '+control+' input');
  };
  await page.goto('http://127.0.0.1:'+server.address().port+'/expedition',{waitUntil:'networkidle',timeout:90000});
  if(exploreProvisions)await page.getByText('COINS 0',{exact:true}).waitFor({timeout:90000});
  await click('Enter the 3D Burrow',90000);
  await page.getByLabel('3D Burrow settlement',{exact:true}).waitFor({timeout:90000});
  await page.waitForFunction(()=>window.madgerHubDiagnostics?.renderedFrames>=2,null,{timeout:90000});
  const hub=await diag();assert.equal(hub.landmarks,16);assert.equal(hub.bridges,3);
  assert(hub.scanMeshes>0&&hub.triangles>0&&hub.drawCalls>0,'Expected actual scanned Burrow scenery');
  assert.equal(hub.stage,0,'This acceptance must begin in a fresh profile');
  assert(Math.hypot(hub.position[0],hub.position[1]+9)<.5,'Unexpected initial Burrow position');
  report.graphics=await page.getByLabel('3D Burrow settlement',{exact:true}).evaluate(canvas=>{
   const gl=canvas.getContext('webgl2')||canvas.getContext('webgl'),extension=gl?.getExtension('WEBGL_debug_renderer_info');
   return {renderer:gl?.getParameter(extension?extension.UNMASKED_RENDERER_WEBGL:gl.RENDERER),vendor:gl?.getParameter(extension?extension.UNMASKED_VENDOR_WEBGL:gl.VENDOR)};
  });
  if(software)assert.match(report.graphics.renderer,/SwiftShader/i,'Requested software renderer is not active');
  await shot('01-burrow');
  if(exploreProvisions){
   const {verifyBurrowProvisions}=require('./burrow-provisions-browser.cjs');
   await verifyBurrowProvisions({page,report,record,click,shot,walk,assertHealthy});
   assert.equal(report.provisions?.status,'PASS','Requested real provisions acceptance is incomplete');
  }else await click('SPRINT');
  for(const target of [[10,-9],[10,0],[45,0],[132,0],[164,0],[176,0],[225,0],[270,0],[288,0]])await walk(target);
  // Install while still in the measured hub, before atlas layout, capture and
  // itinerary selection compete for the same renderer/main thread. Keep the
  // 2s install/read deadlines and all post-input producer-age checks unchanged.
  await owner.install();
  await click('Interact with East Gate');
  await page.getByText('Departures from The Burrow',{exact:true}).waitFor({timeout:10000});
  await shot('02-east-gate-departure');
  report.activeTarget=null;report.checks.push('Physical joystick approach to the measured East Gate opens the canonical Burrow departure map');record();
  // Choose the actual multi-leg itinerary before physical travel. This does not grant any progression.
  await click('Select Millmere');await click('Follow outward river itinerary');
  await page.getByRole('button',{name:'Travel to Latchford',exact:true}).getByText('FIRST LEG OF SELECTED ROUTE',{exact:true}).waitFor();
  await click('Travel to Latchford');
  await page.getByText('The Burrow → Latchford',{exact:true}).waitFor({timeout:30000});
  const departureDeadline=performance.now()+30000;
  while(performance.now()<departureDeadline){
   const current=await sample();
   assert(!['lost','won','paused'].includes(current.mode),'Unexpected mode during real departure: '+current.mode);
   if(current.mode==='running'&&current.runId){runId=current.runId;validateObservation(current,runId);break;}
   await page.waitForTimeout(40);
  }
  assert(runId,'Travel input did not produce a running saved journey');
  assert.deepEqual(last.identity.journey,{runId,routeId:'WAY-01',from:'burrow',to:'latchford'});
  assert.equal(last.identity.world.at,'burrow','A journey cannot arrive before successful completion');
  report.runId=runId;report.departure=brief(last);
  report.checks.push('Real WAY-01 travel input starts one saved Burrow-to-Latchford journey');
  // A normal left-steer input exercises lateral control. There is no fixed
  // course distance, seed, concealed junction or route row in this policy.
  await sendInput('LEFT',last);
  const planner=createRoadPlanner(),journeyBegan=performance.now(),journeyDeadline=journeyBegan+180000;
  let lastLogged=-Infinity,lastPhase='',lastRoute='';
  while(performance.now()<journeyDeadline){
   const current=await sample();
   assert.equal(current.runId,runId,'The ongoing journey identity changed');
   if(current.mode==='won'){report.victory=brief(current);break;}
   assert(!['lost','paused'].includes(current.mode),'Journey ended or safety-paused before arrival: '+current.mode);
   validateObservation(current,runId);
   if(current.at-lastLogged>=500||current.mode!==lastPhase||current.hud?.route!==lastRoute){
    report.observations.push(brief(current));lastLogged=current.at;lastPhase=current.mode;lastRoute=current.hud?.route;record();
   }
   if(current.mode==='running'){
    assert(current.hint,'The running road warning region is not visible to the observer');
    const plan=planner.decide(current,{inputSeconds:median(inputs.slice(-3)),hostNow:performance.now()});
    if(plan){planner.dispatched(plan);await sendInput(plan.control,current,{name:plan.name,text:plan.text,rowEstimate:plan.row,speed:plan.speed,
     remainingAdjusted:plan.remainingAdjusted,inputSeconds:plan.inputSeconds,leadSeconds:plan.leadSeconds,decisionHudAgeMs:plan.decisionHudAgeMs});}
    else await page.waitForTimeout(40);
   }else if(['chamber','upgrade','fork'].includes(current.mode)){
    let label=current.mode==='chamber'?'Take survival supplies':current.mode==='upgrade'?'Reinforced shield. Two blocked hits and longer protection. Gaps still require a jump.':null;
    if(current.mode==='fork'){
     const choices=current.buttons.filter(button=>button.enabled&&/^Choose .+, (low|medium|high) risk, /.test(button.label));
     choices.sort((a,b)=>['low','medium','high'].indexOf(a.label.match(/, (low|medium|high) risk, /)[1])-['low','medium','high'].indexOf(b.label.match(/, (low|medium|high) risk, /)[1]));
     label=choices[0]?.label;
    }
    assert(label&&current.buttons.some(button=>button.label===label&&button.enabled),'No observed earned choice is available');
    const choice={label,before:brief(current)};report.choices.push(choice);await click(label);
    const after=await waitForChoiceContinuation(current,{sample,wait:ms=>page.waitForTimeout(ms)});
    choice.after=brief(after);record();
   }else throw Error('Unexpected journey phase: '+current.mode);
  }
  assert(report.victory,'The single journey did not achieve its actual success result within 180 seconds');
  report.journeyDurationSeconds=(performance.now()-journeyBegan)/1000;
  await page.getByRole('button',{name:'Run another expedition',exact:true}).waitFor({timeout:10000});
  await page.waitForFunction(()=>{const button=[...document.querySelectorAll('[role="button"],button')].find(e=>(e.getAttribute('aria-label')||e.textContent.trim())==='Run another expedition');return button&&button.getAttribute('aria-disabled')!=='true'&&!button.disabled;},null,{timeout:10000});
  const won=await sample();validateArrival(won.identity,runId);report.arrival=won.identity;
  await shot('03-actual-journey-complete');
  report.checks.push('Visible success, saved successful result from the same run, and canonical WAY-01 destination are all observed');
  const assertAtlas=async()=>{
   await click('Explore the world map');
   await page.getByText('Departures from Latchford',{exact:true}).waitFor({timeout:10000});
   await page.getByText(/^You are in Latchford\. Complete a travel board/).waitFor({timeout:10000});
   const identity=(await sample()).identity;validateArrival(identity,runId);return identity;
  };
  report.atlasArrival=await assertAtlas();
  await page.getByText('Continuing your itinerary',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Select Millmere',exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Travel to Reedbank',exact:true}).getByText('FIRST LEG OF SELECTED ROUTE',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Follow outward river itinerary',exact:true}).getAttribute('aria-pressed'),'true');
  report.checks.push('Actual WAY-01 arrival carries the selected outward river itinerary and recalculates its next leg at Latchford');
  await shot('04-latchford-atlas');
  await owner.remove();
  await page.reload({waitUntil:'networkidle',timeout:90000});
  await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
  await owner.install();
  report.reloadedArrival=await assertAtlas();
  assert.equal(await page.getByText('Continuing your itinerary',{exact:true}).count(),0,'Session-only navigation preference must not masquerade as durable progression');
  assert.deepEqual(report.reloadedArrival,report.arrival,'Arrival, planning days or result changed across a real reload');
  await shot('05-reloaded-latchford');
  report.checks.push('Real reload retains Latchford, both visited locations, WAY-01 completion, two planning days, one successful result, and no active journey/checkpoint');
  if(exploreLatchford){
   // The settlement helper performs another real reload. Remove our own DOM
   // observer first; no stale Expedition handle may attest a different scene.
   await owner.remove();
   record();
   const {verifyLatchfordArrival}=require('./latchford-arrival-browser.cjs');
   await verifyLatchfordArrival({page,report,record,click,shot,runId});
   assert.equal(report.latchford?.status,'PASS','Requested physical Latchford acceptance is incomplete');
  }
  assertHealthy();assert(report.inputs.some(input=>input.control==='LEFT'&&input.after),'Missing confirmed lateral control');
  assert(report.inputs.some(input=>input.warning&&input.after),'No visible road hazard input was actually exercised');
  if(continueWay02){
   const {verifyWay02Journey}=require('./way02-journey-browser.cjs');
   await verifyWay02Journey({page,report,record,click,shot,runId,assertHealthy});
   assert.equal(report.way02?.status,'PASS','Requested actual WAY-02 continuation is incomplete');
  }
  if(continueWay04){
   const {verifyWay04Journey}=require('./way02-journey-browser.cjs');
   await verifyWay04Journey({page,report,record,click,shot,runId,assertHealthy});
   assert.equal(report.way04?.status,'PASS','Requested actual WAY-04 continuation is incomplete');
  }
  if(exploreKitchen){
   const {verifyReedbankKitchen}=require('./reedbank-kitchen-browser.cjs');
   await verifyReedbankKitchen({page,report,record,click,shot,assertHealthy});
   assert.equal(report.reedbank?.status,'PASS','Requested physical Reedbank Kitchen acceptance is incomplete');
  }
  await owner.remove(); // Required before publishing a successful report.
  report.status='PASS';report.durationSeconds=(performance.now()-begun)/1000;report.completedAt=new Date().toISOString();record();
  fs.writeFileSync(path.join(out,'arrival.json'),JSON.stringify({runId,arrival:report.arrival,reloadedArrival:report.reloadedArrival},null,2));
  console.log('WORLD_JOURNEY_ARRIVAL_PASS',JSON.stringify({runId,journeyDurationSeconds:report.journeyDurationSeconds,inputs:report.inputs.length,choices:report.choices.length,evidence:out}));
 }catch(error){
  report.status='FAIL';report.failure=String(error.stack||error);report.durationSeconds=(performance.now()-begun)/1000;report.lastObservation=last?brief(last):null;record();
  if(owner?.handle){const owned=owner.handle;const {value,...capture}=await boundedDiagnostic('journey failure observation',()=>owned.evaluate(o=>o.read()));report.failureObservation=capture.ok?value:null;report.failureCapture={observation:capture};record();}
  if(page){report.failureCapture??={};report.failureCapture.screenshot=await boundedDiagnostic('journey failure screenshot',async()=>{await page.screenshot({path:path.join(out,'failure.png'),timeout:5000});return 'failure.png';});record();}
  throw error;
 }finally{
  try{
   if(owner?.handle){try{await owner.remove();}catch(error){report.cleanupError=String(error);report.status='FAIL';}}
   if(browser)await browser.close();
  }finally{
   telemetry?.dispose();record();
   if(serverStarted)await new Promise(resolve=>server.close(resolve));
  }
 }
})().catch(error=>{console.error('WORLD_JOURNEY_ARRIVAL_FAIL',error.stack||String(error));process.exitCode=1;});
