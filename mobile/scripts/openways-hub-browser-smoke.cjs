/** Open Ways settlement acceptance: physical user inputs only; diagnostics are read-only. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {planPulse,observePulse}=require('./hub-joystick-pulse.cjs');
const {verifyHubActionInput}=require('./hub-action-input.cjs');
const {verifyDistrictPrecision}=require('./hub-district-input.cjs');
const {boundedDiagnostic,observeHubInput}=require('./hub-input-observation.cjs');
const dist=path.resolve(__dirname,'../dist'),out=path.resolve(process.env.MADGER_HUB_EVIDENCE_DIR||path.resolve(__dirname,'../expedition-evidence/openways-hub'));
const software=process.env.MADGER_SOFTWARE_GL==='1',probe=process.env.MADGER_HUB_CONTROLLER_PROBE==='1',terraceQuest=process.env.MADGER_HUB_TERRACE_QUEST==='1';
assert(!(probe&&terraceQuest),'Select either the controller probe or the terrace quest playthrough');
const cpuRate=Number(process.env.MADGER_HUB_CPU_THROTTLE||1);
assert(Number.isFinite(cpuRate)&&cpuRate>=1&&cpuRate<=20,'CPU throttle must be between 1 and 20');
fs.mkdirSync(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{try{let pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);let file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}if(!path.extname(file))file+='.html';if(!fs.existsSync(file)){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}catch{res.writeHead(400);res.end();}});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser,page;
 const report={status:'FAIL',checks:[],waypoints:[],errors:[],badRequests:[]};
 const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 try{
  browser=await chromium.launch({headless:true,args:software?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.badRequests.push({url:r.url(),status:r.status()});});
  if(cpuRate>1){const session=await context.newCDPSession(page);await session.send('Emulation.setCPUThrottlingRate',{rate:cpuRate});}
  report.controller={software,cpuRate,probe,terraceQuest};
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const click=(name,timeout=90000)=>page.getByRole('button',{name,exact:true}).click({timeout});
  const diag=()=>page.evaluate(()=>window.madgerHubDiagnostics);
  let previousHubSession=null;
  const enter=async()=>{await click('Enter the 3D Burrow');await page.getByLabel('3D Burrow settlement',{exact:true}).waitFor({timeout:90000});await page.waitForFunction(previous=>{const d=window.madgerHubDiagnostics;return typeof d?.sessionId==='string'&&d.sessionId!==previous&&d.active===true&&d.renderedFrames>=2;},previousHubSession,{timeout:90000});const d=await diag();assert(d.sessionId!==previousHubSession);previousHubSession=d.sessionId;assert.equal(d.landmarks,16);assert.equal(d.bridges,3);assert(d.scanMeshes>0&&d.triangles>0&&d.drawCalls>0,'Expected real scanned 3D scenery');return d;};
  const walk=async(target,tolerance=.65)=>{
   report.activeTarget=target;record();
   const initial=await diag(),distance=Math.hypot(target[0]-initial.position[0],target[1]-initial.position[1]);
   const rect=await page.getByLabel('360 degree movement joystick',{exact:true}).boundingBox();assert(rect,'Missing physical joystick');
   const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,deadline=Date.now()+Math.max(30000,12000+distance*1000);
   const sprint=await page.getByRole('button',{name:'WALK',exact:true}).count()>0;
   let reached=false,held=false,observed=initial,learnedGain=0;
   const pulses=[],remaining=()=>Math.max(1,deadline-Date.now());
   try{while(Date.now()<deadline){
    const {position}=observed,dx=target[0]-position[0],dn=target[1]-position[1],d=Math.hypot(dx,dn);
    if(d<tolerance&&Math.hypot(...observed.velocity)<.12){reached=true;break;}
    const plan=planPulse(d,observed.frameMs,sprint,learnedGain),input=[plan.strength*dx/d,plan.strength*dn/d],before=observed;
    // Position before pressing, acknowledge an actual rendered movement frame,
    // then release. Never chase stale feedback with an indefinitely held stick.
    await page.mouse.move(cx+48*input[0],cy-48*input[1]);
    const began=Date.now();await page.mouse.down();held=true;
    await page.waitForFunction(({frame,input})=>{const s=window.madgerHubDiagnostics;return s?.renderedFrames>frame&&s.input.every((v,i)=>Math.abs(v-input[i])<.012);},{frame:before.renderedFrames,input},{timeout:remaining()});
    const acknowledged=await diag(),holdLeft=plan.holdMs-(Date.now()-began);
    if(holdLeft>0)await page.waitForTimeout(Math.min(holdLeft,remaining()));
    await page.mouse.up();held=false;
    await page.waitForFunction(frame=>{const s=window.madgerHubDiagnostics;return s?.renderedFrames>frame&&s.input.every(v=>Math.abs(v)<.01)&&Math.hypot(...s.velocity)<.12;},acknowledged.renderedFrames,{timeout:remaining()});
    observed=await diag();learnedGain=observePulse(plan,observed.distance-before.distance);
    const settled=Math.hypot(observed.position[0]-target[0],observed.position[1]-target[1]);
    pulses.push({strength:plan.strength,holdMs:plan.holdMs,elapsedMs:Date.now()-began,travel:observed.distance-before.distance,remaining:settled,frameMs:observed.frameMs,position:observed.position});
    report.activePulse={target,...pulses.at(-1),position:observed.position};record();
    if(tolerance===.65?Math.min(settled,Math.hypot(acknowledged.position[0]-target[0],acknowledged.position[1]-target[1]))<.65&&settled<1.5:settled<tolerance){reached=true;break;}
   }}finally{if(held)await page.mouse.up();}
   await page.waitForTimeout(400);
   const after=await diag();report.waypoints.push({target,position:after.position,distance:after.distance,frames:after.renderedFrames,frameMs:after.frameMs,input:after.input,pixelRatio:after.pixelRatio,triangles:after.triangles,pulses});record();
   assert(reached,'Physical joystick could not reach '+JSON.stringify(target)+'; last position '+JSON.stringify(after.position));
   assert(Math.hypot(after.position[0]-target[0],after.position[1]-target[1])<(tolerance===.65?1.5:.6),'Movement did not settle near waypoint');
  };
  const walkAll=async targets=>{for(const target of targets)await walk(target);};
  const expectGuidance=async(objective,longRoute=false)=>{
   await page.waitForFunction(({objective,longRoute})=>{
    const label=document.querySelector('[aria-label="Burrow objective guidance"]');
    const canvas=document.querySelector('canvas[aria-label="Burrow local minimap"]');
    if(!label||!canvas||label.dataset.objective!==objective||!/\d+ m walk to objective/.test(label.textContent))return false;
    if(!longRoute)return true;
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let gold=0;for(let i=0;i<pixels.length;i+=4)if(pixels[i]===255&&pixels[i+1]===211&&pixels[i+2]===127)gold++;
    return gold>80; // More than a single 4-pixel-radius objective marker.
   },{objective,longRoute},{timeout:10000});
  };
  const interact=async(name,stage,message)=>{
   await click('Interact with '+name,10000);
   await page.waitForFunction(stage=>window.madgerHubDiagnostics?.stage===stage,stage,{timeout:10000});
   await page.getByRole('status').filter({hasText:message}).waitFor({timeout:10000});
  };
  await page.goto('http://127.0.0.1:'+server.address().port+'/expedition',{waitUntil:'networkidle',timeout:90000});
  await click('Explore the world map');
  await page.getByText('Choose your next journey.',{exact:true}).waitFor({timeout:90000});
  assert(await page.getByRole('button',{name:'Travel to Latchford',exact:true}).isDisabled());
  assert(await page.getByRole('button',{name:'Travel to Stonewake',exact:true}).isDisabled());
  await click('Close world map');report.checks.push('Lobby atlas cannot bypass the East Gate');
  const initial=await enter();await expectGuidance('market');assert.equal(initial.stage,0);assert(Math.hypot(initial.position[0],initial.position[1]+9)<.5);
  report.graphics=await page.getByLabel('3D Burrow settlement',{exact:true}).evaluate(canvas=>{const gl=canvas.getContext('webgl2')||canvas.getContext('webgl'),ext=gl?.getExtension('WEBGL_debug_renderer_info');return {renderer:gl?.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),vendor:gl?.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR)};});
  if(software)assert.match(report.graphics.renderer,/SwiftShader/i,'Requested software renderer was not active');
  report.controlDiagnostic={browserVersion:browser.version(),playwrightVersion:require('playwright/package.json').version};
  report.actionControls=await observeHubInput(page,report.controlDiagnostic,record,()=>verifyHubActionInput(page));
  report.checks.push('Hub buttons reject trusted context menus and retain touch, keyboard and disabled behavior');
  await shot('01-settlement');
  // The full settlement pass tests custom map navigation without replacing
  // the earned market, workshop, gate, travel or reentry checks below.
  const customPin=!probe&&!terraceQuest;
  let initialPinWalk=0;
  if(customPin){
   const before=await diag(),dialog=page.getByRole('dialog',{name:'Burrow district map'});
   await page.getByRole('button',{name:'DISTRICT MAP',exact:true}).tap({timeout:10000});
   await dialog.waitFor({timeout:10000});
   const canvas=dialog.getByLabel('Geographical map: tap public ground to set waypoint; drag to pan');
   const tapWorld=async(x,n)=>{
    // Read the displayed canvas dimensions only. Dispatch real trusted touch.
    const point=await canvas.evaluate((e,{x,n})=>{
     const r=e.getBoundingClientRect(),k=Math.min(e.clientWidth/620,e.clientHeight/460);
     return {x:r.left+e.clientLeft+e.clientWidth/2+x*k,y:r.top+e.clientTop+e.clientHeight/2-n*k};
    },{x,n});
    await page.touchscreen.tap(point.x,point.y);
   };
   await tapWorld(0,9);
   const status=dialog.getByRole('status');
   await status.filter({hasText:/\d+ m advisory walk along surveyed paths/}).waitFor({timeout:10000});
   const first=await status.innerText(),direct=Number(first.match(/(\d+) m direct distance/)?.[1]);
   initialPinWalk=Number(first.match(/(\d+) m advisory walk/)?.[1]);
   assert(direct>=16&&direct<=20&&initialPinWalk>direct,'Fountain requires a surveyed detour, not a direct shortcut: '+first);
   await tapWorld(0,0);
   await status.filter({hasText:'Your previous pin is unchanged.'}).waitFor({timeout:10000});
   await dialog.getByRole('button',{name:'+',exact:true}).tap({timeout:10000});
   await shot('01a-custom-pin-map');
   await dialog.getByRole('button',{name:'Return to world',exact:true}).tap({timeout:10000});
   await page.waitForFunction(()=>{
    const cue=document.querySelector('[aria-label="Burrow walking guidance"]'),marker=document.querySelector('[data-settlement-guide]');
    return cue?.dataset.guideKind==='custom'&&/cyan/i.test(cue.getAttribute('aria-description')||'')&&marker?.dataset.guideKind==='custom'&&!marker.hidden;
   },null,{timeout:10000});
   const after=await diag();
   assert.equal(after.stage,before.stage);assert.equal(after.terraceErrand,before.terraceErrand);
   assert.deepEqual(after.position,before.position);assert.equal(after.distance,before.distance);
   report.customPin={first,stage:after.stage,initialPosition:after.position};record();
   await shot('01b-custom-pin-guidance');
  }
  await walkAll([[10,-9],[10,0]]);
  assert((await diag()).distance>8,'Input did not produce continuous movement');
  if(customPin){
   await page.waitForFunction(previous=>{
    const text=document.querySelector('[aria-label="Custom waypoint walking guidance"]')?.textContent||'';
    const distance=Number(text.match(/Custom pin · (\d+) m walk/)?.[1]);
    return Number.isFinite(distance)&&distance<previous-3;
   },initialPinWalk,{timeout:10000});
   report.customPin.afterWalk=await page.getByLabel('Custom waypoint walking guidance').innerText();
   const before=await diag(),dialog=page.getByRole('dialog',{name:'Burrow district map'});
   await page.getByRole('button',{name:'DISTRICT MAP',exact:true}).tap({timeout:10000});
   await dialog.getByRole('button',{name:'Clear pin',exact:true}).tap({timeout:10000});
   await dialog.getByRole('button',{name:'Return to world',exact:true}).tap({timeout:10000});
   await page.waitForFunction(()=>{
    const cue=document.querySelector('[aria-label="Burrow walking guidance"]'),pin=document.querySelector('[aria-label="Custom waypoint walking guidance"]');
    return cue?.dataset.guideKind==='objective'&&pin?.textContent==='';
   },null,{timeout:10000});
   const after=await diag();assert.equal(after.stage,before.stage);assert.equal(after.terraceErrand,before.terraceErrand);
   assert.deepEqual(after.position,before.position);
   report.checks.push('Trusted district map pin, fountain detour, invalid tap, live custom stick guidance, walking-distance update and quest guidance restoration');record();
   await verifyDistrictPrecision(page,{diag,shot,record,report,walk});
  }
  await interact('Sunwell Market',1,'SUPPLY RUN: Take the repair requisition');await expectGuidance('workshop',true);
  await shot('02-market-requisition');report.checks.push('3D settlement, real joystick movement and market quest acceptance');
  await click('LEAVE HUB');await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
  // Native CI #230 captured Android selecting Start expedition instead of activating it.
  // Check the actual exported label, not the wrapper's inherited style or a mock.
  const startLabel=page.getByRole('button',{name:'Start expedition',exact:true}).getByText('Start expedition',{exact:true});
  assert.equal(await startLabel.evaluate(node=>getComputedStyle(node).userSelect,undefined,{timeout:5000}),'none','Expedition action text must not be selectable');
  report.checks.push('Expedition start label is nonselectable after physical hub exit');
  await page.reload({waitUntil:'networkidle',timeout:90000});
  const reentered=await enter();await expectGuidance('workshop',true);assert.equal(reentered.stage,1,'Quest did not survive reload');assert(Math.hypot(reentered.position[0]-10,reentered.position[1])<1.5,'Hub position did not survive reload');
  await shot('03-restored-quest');report.checks.push('Hub position and quest persist across a real reload');
  await click('SPRINT');
  if(probe){
   await walk([10,-9]);assert.deepEqual(report.errors,[]);assert.deepEqual(report.badRequests,[]);
   report.activeTarget=null;report.status='CONTROLLER_PROBE_PASS';record();console.log('OPENWAYS_CONTROLLER_PROBE_PASS',JSON.stringify(report));return;
  }
  if(terraceQuest){
   const optional=page.getByLabel('Optional quest',{exact:true});
   const expectErrand=async(value)=>{
    await page.waitForFunction(value=>window.madgerHubDiagnostics?.terraceErrand===value,value,{timeout:10000});
    assert.equal(await optional.getAttribute('data-stage'),String(value));
    assert.equal((await diag()).stage,1,'Optional work must not advance or replace the market supply quest');
   };
   const checkQuestLayout=async()=>{
    const bounds=await page.evaluate(()=>{
     const rect=selector=>{const r=document.querySelector(selector)?.getBoundingClientRect();return r?{x:r.x,y:r.y,width:r.width,height:r.height}:null;};
     return {width:innerWidth,height:innerHeight,quest:rect('[aria-label="Optional quest"]'),message:rect('[role="status"]'),joystick:rect('[aria-label="360 degree movement joystick"]'),interact:rect('button[aria-label^="Interact with"]')};
    });
    for(const name of ['quest','message','joystick','interact']){const r=bounds[name];assert(r&&r.width>0&&r.height>0,'Missing visible '+name);assert(r.x>=0&&r.y>=0&&r.x+r.width<=bounds.width&&r.y+r.height<=bounds.height,name+' outside viewport');}
    assert(bounds.quest.y+bounds.quest.height<=bounds.message.y,'Quest and dialogue overlap');
    assert(bounds.message.y+bounds.message.height<Math.min(bounds.joystick.y,bounds.interact.y),'Dialogue covers the movement or interaction controls');
    (report.questLayouts??=[]).push({stage:(await diag()).terraceErrand,...bounds});record();
   };
   await walkAll([[10,-9],[0,-9],[-5,-58],[-86,-56]]);
   await interact('Care House',1,'TERRACE PROVISIONS:');await expectErrand(1);await checkQuestLayout();
   await shot('04-care-house-request');report.checks.push('Care House accepts an independent optional provision request');
   await walkAll([[-5,-58],[0,-9],[-10,-9],[-10,10],[0,10],[0,55],[0,62],[0,80],[0,105],[0,135]]);
   assert(Math.abs((await diag()).position[2]-12)<.4,'Garden pickup must be on the public middle terrace');
   await interact('Garden Terraces',1,'BUNDLE COLLECTED.');await expectErrand(2);await checkQuestLayout();
   await shot('05-garden-bundle');
   await click('LEAVE HUB');await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
   await page.reload({waitUntil:'networkidle',timeout:90000});
   const carrying=await enter();await expectErrand(2);
   assert(Math.hypot(carrying.position[0],carrying.position[1]-135)<1.5&&Math.abs(carrying.position[2]-12)<.4,'Terrace position must survive a real reload');
   assert.match(await optional.innerText(),/return the bundle to the Care House/);
   await shot('06-restored-bundle');report.checks.push('Actual north footbridge and elevated public path traversed; carried bundle and 12 m terrace position survive reload');
   await click('SPRINT');
   await walkAll([[0,105],[0,80],[0,62],[0,55],[0,10],[-10,10],[-10,-9],[0,-9],[-5,-58],[-86,-56]]);
   await interact('Care House',1,'TERRACE PROVISIONS COMPLETE.');await expectErrand(3);await checkQuestLayout();
   await shot('07-care-house-delivery');
   await page.waitForTimeout(500);
   await interact('Care House',1,'Your terrace delivery is recorded.');await expectErrand(3);
   await click('LEAVE HUB');await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
   await page.getByText('COINS 12',{exact:true}).waitFor({timeout:10000});
   await page.reload({waitUntil:'networkidle',timeout:90000});
   await page.getByText('COINS 12',{exact:true}).waitFor({timeout:90000});
   await enter();await expectErrand(3);
   assert.match(await optional.innerText(),/complete/);
   await shot('08-restored-completion');report.checks.push('Delivery pays exactly 12 earned coins once, persists completion and leaves the main supply quest at stage 1');
   assert.deepEqual(report.errors,[]);assert.deepEqual(report.badRequests,[]);
   report.activeTarget=null;report.status='TERRACE_QUEST_PASS';record();console.log('OPENWAYS_TERRACE_QUEST_PASS',JSON.stringify(report));return;
  }
  await walkAll([[10,-9],[-10,-9],[-10,0],[-39,0],[-120,0],[-163,18]]);
  await interact('Gorilla White’s Workshop',2,'Repair supplies checked');await expectGuidance('records',true);
  await shot('04-workshop-receipt');
  await walkAll([[-120,0],[-10,0],[-10,-9],[10,-9],[10,0],[45,0],[62,28]]);
  await interact('Records House',3,'SUPPLY RUN COMPLETE. Earned 18 gameplay coins');await expectGuidance('gate',true);
  await shot('05-quest-completed');report.checks.push('Supply quest completed by physically reaching workshop and Records House');
  await walkAll([[45,0],[132,0],[164,0],[176,0],[225,0],[270,0],[288,0]]);
  await click('Interact with East Gate',10000);
  await page.getByText('Choose your next journey.',{exact:true}).waitFor({timeout:90000});
  await page.getByText('Departures from The Burrow',{exact:true}).waitFor();
  await shot('06-east-gate-world-map');
  await click('Travel to Latchford');
  await page.getByText('The Burrow → Latchford',{exact:true}).waitFor({timeout:30000});
  await page.waitForFunction(()=>{const label=document.querySelector('[aria-label^="Expedition distance"]')?.getAttribute('aria-label')||'';return Number(label.match(/distance (\d+)/)?.[1]||0)>=12;},null,{timeout:30000});
  await click('Pause expedition',10000);
  await page.getByText('Recovery point saved on this device.',{exact:true}).waitFor({timeout:30000});
  await shot('07-transit-checkpoint');
  await page.reload({waitUntil:'networkidle',timeout:90000});
  await page.getByText('The Burrow → Latchford',{exact:true}).waitFor({timeout:90000});
  await page.getByText('Your run is safe.',{exact:true}).waitFor({timeout:90000});
  await page.getByText('Recovery point saved on this device.',{exact:true}).waitFor({timeout:30000});
  await shot('08-restored-transit');
  report.checks.push('Physical East Gate opens map; real travel input starts Latchford transit; journey checkpoint survives reload without claiming arrival');
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.badRequests,[]);
  report.activeTarget=null;report.status='PASS';record();console.log('OPENWAYS_HUB_BROWSER_PASS',JSON.stringify(report));
 }catch(e){
  report.failure=String(e);
  const saveFailure=()=>{try{record();}catch(error){console.error('HUB_FAILURE_EVIDENCE_WRITE_ERROR',String(error));}};
  saveFailure();
  if(page){
   const {value:failureSnapshot,...snapshot}=await boundedDiagnostic('hub failure snapshot',()=>page.evaluate(()=>window.madgerHubDiagnostics));
   report.failureSnapshot=snapshot.ok?failureSnapshot:null;report.failureCapture={snapshot};saveFailure();
   report.failureCapture.screenshot=await boundedDiagnostic('hub failure screenshot',async()=>{
    await page.screenshot({path:path.join(out,'failure.png'),timeout:5000});return 'failure.png';
   });
   saveFailure();
  }
  throw e;
 }
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
