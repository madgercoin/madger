'use strict';
// Actual source-matched offline Expo app, starting from an explicitly seeded
// pending-voyage fixture. NOT a public departure, full journey or Android gate.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process');
const ts=require('typescript'),{chromium}=require('playwright');
const mobile=path.resolve(__dirname,'..'),dist=path.join(mobile,'.offline-game'),out=process.env.MADGER_RIVER_APP_EVIDENCE_DIR;
assert(out,'Set a new MADGER_RIVER_APP_EVIDENCE_DIR');fs.mkdirSync(out,{recursive:false});
const analog=process.env.MADGER_RIVER_APP_HELM==='1',departure=process.env.MADGER_RIVER_APP_DEPARTURE==='1'||analog;
const report={status:'FAIL',scope:departure?'Verified offline Expo draft atlas departure from seeded earned Reedbank history, real input and lost voyage return; not complete docking or Android':'Verified offline Expo app, test-only seeded pending WAY03 voyage; actual input and cold recovery, not public map departure, docking, Android or sustained performance',checks:[],errors:[],inputs:[]};
if(analog)report.scope='Verified offline Expo atlas departure from seeded earned Reedbank history; real mobile touch helm, pause, exit and exact reentry; not full docking or Android';
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'madger-river-app-'));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{try{
 const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
 let file=path.resolve(dist,'.'+(p==='/'?'/index.html':p));if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}
 if(!path.extname(file))file+='.html';if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
 }catch{res.writeHead(400);res.end();}});
(async()=>{let browser,page,started=false;
 try{
  report.verification=cp.execFileSync(process.execPath,[path.join(mobile,'scripts/prepare-offline-game.mjs'),'--verify'],{cwd:mobile,encoding:'utf8'}).trim();
  const manifest=fs.readFileSync(path.join(dist,'offline-manifest.json'));report.manifestSha256=sha(manifest);report.sourceFingerprint=JSON.parse(manifest).sourceFingerprint;
  for(const f of ['river','river-journey','profile','core','companions','transit-boards','math'])fs.writeFileSync(path.join(tmp,f+'.js'),ts.transpileModule(fs.readFileSync(path.join(mobile,'src/game/expedition',f+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
  const P=require(path.join(tmp,'profile.js')),J=require(path.join(tmp,'river-journey.js'));
  const fixture={...P.emptyExpeditionProfile(),coins:67,world:{...P.freshWorld(),at:'reedbank',visited:['burrow','latchford','reedbank'],completed:['WAY-01','WAY-02'],gameDays:5,settlements:{latchford:P.normalizeLatchford({stage:4}),reedbank:P.normalizeReedbank(null)}}};
  if(!departure){fixture.riverJourney=J.beginRiverJourney(fixture,'app-recovery-fixture',29);assert(fixture.riverJourney);}assert.equal(P.routeById('WAY-03').playable,false);
  report.fixture=fixture;record();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));started=true;
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,args:process.env.MADGER_SOFTWARE_GL==='1'?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await context.addInitScript(({key,value})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,value);},{key:P.EXPEDITION_KEY,value:JSON.stringify(fixture)});
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text()+' @ '+JSON.stringify(m.location()));});page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,viewport:{width:430,height:920}};
  const button=name=>page.getByRole('button',{name,exact:true});
  const read=()=>page.evaluate(key=>({profile:JSON.parse(localStorage.getItem(key)||'null'),documentAt:performance.timeOrigin,canvas:!!document.querySelector('canvas[aria-label="3D WAY03 river voyage"]')}),P.EXPEDITION_KEY);
  const waitTick=t=>page.waitForFunction(({key,t})=>JSON.parse(localStorage.getItem(key)||'null')?.riverJourney?.state?.tick>t,{key:P.EXPEDITION_KEY,t},{timeout:15000});
  if(departure){
   await page.goto(base+'/expedition');await button('Start expedition').waitFor({timeout:90000});
   assert.deepEqual((await read()).profile,fixture);
   await button('Explore the world map').click();const depart=button('Travel to Millmere');
   await depart.waitFor({timeout:20000});assert(await depart.isEnabled());
   await page.screenshot({path:path.join(out,'01-atlas.png')});
   await depart.click();report.inputs.push('atlas Travel to Millmere click');
   await button('Resume voyage').waitFor({timeout:25000});
   await page.waitForFunction(key=>Boolean(JSON.parse(localStorage.getItem(key)||'null')?.riverJourney),P.EXPEDITION_KEY);
   const initial=await read();report.initial=initial;assert(initial.canvas);
   const j=initial.profile.riverJourney;assert.equal(j.routeId,'WAY-03');assert.equal(j.state.tick,0);
   assert.equal(j.state.mode,'paused');assert.equal(initial.profile.checkpoint,null);
   assert.deepEqual(initial.profile.world,fixture.world);
   await page.screenshot({path:path.join(out,'02-departed.png')});
   if(analog){
    const helm=page.getByRole('group',{name:'Proportional river helm'}),b=await helm.boundingBox();
    assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=430&&b.y+b.height<=920);
    const cdp=await context.newCDPSession(page),touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}]});
    const input=()=>helm.evaluate(e=>({steer:Number(e.dataset.steer),throttle:Number(e.dataset.throttle)}));
    await button('Resume voyage').click();
    await touch('touchStart',b.x+b.width*.56,b.y+b.height*.17);report.inputs.push('trusted touchStart on proportional helm');
    try{
     const command=await input();assert(command.steer>0&&command.steer<.1);assert(command.throttle>.5&&command.throttle<.75);report.helmInput=command;
     await waitTick(120);
    }finally{await touch('touchEnd');}
    assert.deepEqual(await input(),{steer:0,throttle:0});report.inputs.push('trusted touchEnd neutralizes both axes');
    await button('Pause voyage').click();await button('Resume voyage').waitFor();
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'null')?.riverJourney?.state?.mode==='paused',P.EXPEDITION_KEY);
    const paused=await read();report.paused=paused;const state=paused.profile.riverJourney.state;
    assert(state.tick>120&&state.distance>1&&state.x>0&&state.hull===3);assert.equal(paused.profile.world.at,'reedbank');
    await page.screenshot({path:path.join(out,'03-helm-paused.png')});
    await button('Save and exit').click();await page.waitForURL('**/legacy',{timeout:15000});
    const exited=await read();assert.deepEqual(exited.profile,paused.profile);report.exited=exited;
    await page.goto(base+'/expedition');await button('Resume voyage').waitFor({timeout:25000});
    const reentry=await read();assert.deepEqual(reentry.profile,exited.profile);assert(reentry.canvas);assert.deepEqual(await input(),{steer:0,throttle:0});report.reentry=reentry;
    await page.screenshot({path:path.join(out,'04-helm-reentry.png')});
    assert.deepEqual(report.errors,[]);report.checks=['Actual atlas departure from earned Reedbank fixture','Trusted touch fractional helm power and rudder drive saved physical motion','Release neutralizes both axes','Actual offline application saves, exits and resumes the exact checkpoint'];report.status='PASS';return;
   }
   await button('Resume voyage').click();await page.keyboard.down('ArrowUp');await page.keyboard.down('ArrowRight');
   report.inputs.push('held ArrowUp and ArrowRight to test bank-contact loss');
   try{await button('Return to Reedbank').waitFor({timeout:30000});}
   finally{await page.keyboard.up('ArrowRight');await page.keyboard.up('ArrowUp');}
   const lost=await read();report.lost=lost;assert.equal(lost.profile.riverJourney.state.mode,'lost');assert.equal(lost.profile.riverJourney.state.hull,0);
   assert.deepEqual(lost.profile.world,fixture.world);await page.screenshot({path:path.join(out,'03-lost.png')});
   await button('Return to Reedbank').click();await depart.waitFor({timeout:25000});
   const returned=await read();report.returned=returned;assert.equal(returned.profile.riverJourney,undefined);
   assert.deepEqual(returned.profile.world,fixture.world);assert.equal(returned.profile.coins,fixture.coins);
   assert.deepEqual(returned.profile.completedIds,[j.runId]);assert.equal(returned.profile.riverArrival,undefined);
   await page.screenshot({path:path.join(out,'04-returned.png')});
   assert.deepEqual(report.errors,[]);report.checks=['Actual atlas departure with no pending fixture','Durable paused river intent at earned Reedbank origin, no road checkpoint','Real keyboard navigation and bank-contact loss','Return to Reedbank without arrival, currency or route-day credit'];report.status='PASS';return;
  }
  await page.goto(base+'/expedition');await button('Resume voyage').waitFor({timeout:25000});assert((await read()).canvas);
  const start=await read();assert.deepEqual(start.profile,fixture);report.initial=start;await page.screenshot({path:path.join(out,'01-initial.png')});
  for(const label of ['RUDDER LEFT','RUDDER RIGHT','THROTTLE','BRAKE','Resume voyage','Save and exit']){const b=await button(label).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=430&&b.y+b.height<=920,label+' outside viewport');}
  await button('Resume voyage').click();const throttle=await button('THROTTLE').boundingBox();
  await page.mouse.move(throttle.x+throttle.width/2,throttle.y+throttle.height/2);await page.mouse.down();report.inputs.push('pointer held THROTTLE');
  try{await waitTick(60);await page.keyboard.down('ArrowRight');report.inputs.push('keyboard held ArrowRight');try{await page.waitForTimeout(350);}finally{await page.keyboard.up('ArrowRight');}}finally{await page.mouse.up();}
  await button('Pause voyage').click();await button('Resume voyage').waitFor();await page.waitForTimeout(350);
  const paused=await read();assert(paused.profile.riverJourney.state.tick>60);assert(paused.profile.riverJourney.state.distance>1);assert.equal(paused.profile.riverJourney.state.mode,'paused');assert.equal(paused.profile.world.at,'reedbank');assert.equal(paused.profile.world.gameDays,5);report.paused=paused;await page.screenshot({path:path.join(out,'02-paused.png')});
  await page.reload();await button('Resume voyage').waitFor({timeout:25000});const recovered=await read();assert(recovered.documentAt>paused.documentAt);assert.deepEqual(recovered.profile,paused.profile);assert(recovered.canvas);report.recovered=recovered;
  await button('Resume voyage').click();await page.keyboard.down('ArrowUp');report.inputs.push('keyboard held ArrowUp');
  try{await waitTick(paused.profile.riverJourney.state.tick+30);}finally{await page.keyboard.up('ArrowUp');}
  await button('Save and exit').click();await page.waitForURL('**/legacy',{timeout:15000});const exited=await read();assert(exited.profile.riverJourney.state.tick>paused.profile.riverJourney.state.tick+30);assert.equal(exited.profile.riverJourney.state.mode,'paused');report.exited=exited;
  await page.goto(base+'/expedition');await button('Resume voyage').waitFor({timeout:25000});const reentry=await read();assert.deepEqual(reentry.profile,exited.profile);assert(reentry.canvas);report.reentry=reentry;await page.screenshot({path:path.join(out,'03-reentry.png')});
  assert.deepEqual(report.errors,[]);report.checks=['Exact seeded pending profile mounts actual Expo offline 3D screen','Actual held pointer throttle and keyboard controls','Paused durable checkpoint unchanged after document reload','Explicit save and exit then reentry retains exact pending voyage'];report.status='PASS';
 }catch(e){report.failure=String(e.stack||e);if(page)try{await page.screenshot({path:path.join(out,'failure.png'),timeout:5000});}catch{}process.exitCode=1;}
 finally{if(browser)await browser.close();if(started)await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});record();console.log(JSON.stringify({status:report.status,checks:report.checks,errors:report.errors,failure:report.failure}));}
})();
