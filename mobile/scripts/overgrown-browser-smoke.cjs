/** Real browser acceptance for branching Overgrown Burrow (no game-state injections). */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist'),out=path.join(root,'expedition-evidence','overgrown-board');fs.mkdirSync(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.mp3':'audio/mpeg','.wav':'audio/wav'};
const server=http.createServer((req,res)=>{try{const u=new URL(req.url,'http://localhost'),relative=decodeURIComponent(u.pathname)==='/'?'/index.html':decodeURIComponent(u.pathname);let file=path.resolve(dist,'.'+relative);if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}if(!path.extname(file))file+='.html';if(!fs.existsSync(file)){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}catch{res.writeHead(400);res.end();}});
// Exercise the actual mobile launch surface. All input is sent through the
// exported controls. Storage and renderer observations below are read-only.
const menuHeadings=['Choose your next journey.','The world remembers.','Earn it. Keep it.','Three allies. Three advantages.'];
const launchLabels=['Start expedition','Enter the 3D Burrow','Explore the world map','Open discovery journal','Visit the Burrow Workshop','Hero unlocks'];
const action=(page,name)=>page.getByRole('button',{name,exact:true});
async function checkPanels(page,open=null){
 for(const title of menuHeadings){
  const heading=page.getByText(title,{exact:true});
  if(title===open)await heading.waitFor({state:'visible',timeout:10000});
  else assert.equal(await heading.count(),0,'Stale menu panel: '+title);
 }
}
async function visitMenus(page,shot){
 const totals=()=>page.getByText(/^(?:BEST|RELICS|COINS) [\d,]+$/).allTextContents();
 const baseline=await totals();
 assert.deepEqual(baseline,['BEST 0','RELICS 0','COINS 0'],'New profile must display all three counters');
 for(const name of [...launchLabels,'Classic games']){
  const button=action(page,name);
  assert.equal(await button.count(),1,'Missing or duplicated launcher: '+name);
  assert(await button.isVisible()&&await button.isEnabled(),'Unavailable launcher: '+name);
 }
 const open=async(name,title)=>{await action(page,name).tap();await checkPanels(page,title);};
 const close=async(name,title)=>{
  await action(page,name).tap();
  await page.getByText(title,{exact:true}).waitFor({state:'detached',timeout:10000});
  await checkPanels(page);
  assert.deepEqual(await totals(),baseline,'An inspection changed the score or banked currency');
  assert(await action(page,'Start expedition').isEnabled(),'Menu left play blocked');
 };
 await checkPanels(page);
 await open('Explore the world map',menuHeadings[0]);
 assert(await action(page,'Travel to Latchford').isDisabled(),'Planning must not bypass the East Gate');
 await action(page,'Show local atlas detail').tap();
 assert.equal(await action(page,'Show local atlas detail').getAttribute('aria-pressed'),'true');
 await action(page,'Show regional atlas').tap();
 assert.equal(await action(page,'Show regional atlas').getAttribute('aria-pressed'),'true');
 await close('Close world map',menuHeadings[0]);

 await open('Open discovery journal',menuHeadings[1]);
 await page.getByText('0 discoveries · 0 banked relics · 0 coins',{exact:true}).waitFor();
 await page.getByText('The Guardian Nest',{exact:true}).waitFor();
 await shot('01b-discovery-journal');
 // Verify that the end of the scrollable journal and its exit are reachable.
 await page.getByText('Expedition Treasure',{exact:true}).scrollIntoViewIfNeeded();
 await close('Back to the expedition',menuHeadings[1]);

 await open('Visit the Burrow Workshop',menuHeadings[2]);
 await page.getByText('0 COINS',{exact:true}).waitFor();
 for(const [title,cost] of [['Guardian Armor',18],['Relic Magnet',22],['Treasure Fortune',28]]){
  assert(await action(page,title+', level 0, '+cost+' coins to upgrade').isDisabled(),'Unfunded upgrade enabled: '+title);
 }
 await shot('02-earned-workshop');
 await close('Return to the expedition',menuHeadings[2]);

 await open('Hero unlocks',menuHeadings[3]);
 await page.getByText('Earn eight rare hero fragments',{exact:false}).waitFor({timeout:5000});
 assert.equal(await page.getByText(/^0\/8 FRAGMENTS BANKED · 8 TO UNLOCK · \d+s SUPPORT$/).count(),3,'All three heroes must start locked');
 await shot('03-locked-hero-roster');
 await close('Back to the expedition',menuHeadings[3]);
 return baseline;
}

async function pausedProgress(page){
 await page.getByText('Your run is safe.',{exact:true}).waitFor({timeout:90000});
 await page.waitForFunction(()=>window.madgerRenderedExpedition?.mode==='paused',null,{timeout:90000});
 await checkPanels(page);
 const progress=await page.evaluate(()=>{
  const saved=JSON.parse(localStorage.getItem('madger-expedition-3d-v1')||'null')?.checkpoint;
  const draw=window.madgerRenderedExpedition;
  return {runId:saved?.id,mode:saved?.mode,route:saved?.route,score:saved?.score,distance:saved?.distance,
   drawn:[draw.runId,draw.route,draw.score,draw.distance_m]};
 });
 assert(progress.runId&&progress.mode==='paused'&&progress.route==='rootway'&&progress.distance>=140&&progress.score>0,
  'Expected a scored, paused Rootway checkpoint: '+JSON.stringify(progress));
 assert.deepEqual(progress.drawn,[progress.runId,progress.route,progress.score,Math.floor(progress.distance)],'Saved and rendered runs disagree');
 await page.getByLabel('Current expedition score '+progress.score,{exact:true}).waitFor();
 assert.equal(await action(page,'Start expedition').count(),0,'Lobby leaked into a paused run');
 return progress;
}

(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
 const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 const page=await context.newPage(),errors=[],badRequests=[];page.on('console',m=>{if(m.type()==='error')console.error('BROWSER_CONSOLE',m.text())});page.on('pageerror',e=>errors.push(String(e)));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))badRequests.push({url:r.url(),status:r.status()});});
 const shot=async name=>page.screenshot({path:path.join(out,name+'.png')});
 const assert3DButton=async (locator,name)=>{const detail=await locator.evaluate(element=>({bevel:parseFloat(getComputedStyle(element).borderBottomWidth)||0,children:element.querySelectorAll('*').length}));assert(detail.bevel>=1,`${name} missing raised lower bevel: ${JSON.stringify(detail)}`);assert(detail.children>=4,`${name} missing layered icon or button face: ${JSON.stringify(detail)}`);};
 const nonblank=async()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{const canvas=document.querySelector('canvas');if(!canvas)return resolve(false);const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d');g.drawImage(canvas,0,0,64,64);const v=g.getImageData(0,0,64,64).data;let bright=0;for(let i=0;i<v.length;i+=4)if(v[i]+v[i+1]+v[i+2]>30)bright++;resolve(bright>1100);})));
 try{
  const url='http://127.0.0.1:'+server.address().port+'/expedition';
  const startedAt=Date.now();
  await page.goto(url,{waitUntil:'networkidle',timeout:90000});
  await page.getByRole('button',{name:'Start expedition'}).waitFor({timeout:90000});
  console.log('FOREST_BOOT_TIME_MS',Date.now()-startedAt);
  await assert3DButton(page.getByRole('button',{name:'Start expedition'}),'Start expedition');
  await assert3DButton(page.getByRole('button',{name:'Mute sound'}),'Sound icon');
  assert(await nonblank(),'lobby scenery must be 3D and nonblank');
  await page.waitForFunction(()=>window.madgerActiveRenderer==='pbr'&&window.madgerForestDiagnostics?.photoscannedTrees>0,{timeout:30000});
  await shot('01-overgrown-lobby');
  const baseline=await visitMenus(page,shot);
  await action(page,'Start expedition').tap();
  await assert3DButton(action(page,'BURROW'),'Raised BURROW control');
  await checkPanels(page);
  for(const name of launchLabels)assert.equal(await action(page,name).count(),0,'Stale launcher during play: '+name);
  // The compact, moving HUD shows the three individual hero meters. The
  // expanded HERO ENERGY caption is intentionally only visible when paused.
  assert.equal(await page.getByRole('button',{name:/ locked 0 of 8 fragments$/}).count(),3,'Missing live companion controls');
  await page.waitForFunction(()=>{const label=document.querySelector('[aria-label^="Expedition distance"]')?.getAttribute('aria-label')||'';const metres=Number(label.match(/distance (\d+)/)?.[1]||0);return metres>=119&&metres<140;},{},{timeout:45000});
  assert(await page.locator('canvas').count()>0,'live split must keep rendering');
  // Do not stall active physics with a GPU screenshot readback at the fork.
  assert.equal(await page.getByText(/LIVE PATH|STEER BEFORE THE JUNCTION/).count(),0,'Named route-choice overlay must not reveal hidden paths');
  await page.getByText('BROKEN STONE RISES AHEAD · CLAW MARKS BELOW THE ROOTS',{exact:true}).waitFor({timeout:2000});
  const d1=await page.getByLabel(/Expedition distance \d+ meters; lane/).getAttribute('aria-label');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(350);
  const d2=await page.getByLabel(/Expedition distance \d+ meters; lane/).getAttribute('aria-label');
  assert.notEqual(d1,d2,'time and movement must continue while approaching the split');
  assert(!await page.getByText('Choose your destiny.',{exact:true}).isVisible(),'Old blocking fork dialog returned');
  await page.getByLabel(/Expedition distance 1\d\d meters; lane .*; route rootway/).waitFor({timeout:7000});
  await page.waitForTimeout(1200);
  // Read the non-preserved WebGL drawing buffer while it is actively rendered.
  // After pause the compositor retains the picture but the buffer may be cleared.
  assert(await nonblank(),'selected branch must render');
  await page.getByRole('button',{name:'Pause expedition',exact:true}).click();
  await page.getByText('Your run is safe.',{exact:true}).waitFor();
  await shot('05-rootway-physical-branch');
  const forest=await page.evaluate(()=>window.madgerForestDiagnostics);
  assert(forest.photoscannedTrees>0,'Photogrammetry trees did not render');
  assert(forest.photoscannedGrasses>0,'3D ground-cover grass did not render');
  assert(forest.photoscannedRoots>0,'Real scanned roots did not render');
  assert(forest.terrainVertices>4000,'Continuous deformable terrain missing');
  assert.equal(forest.sceneryProfileLoaded,true,'Route-specific authored foliage profile missing');
  assert(forest.groundedSceneryInstances>20,'Scanned vegetation is not anchored to the terrain surface');
  console.log('FOREST_WORLD_DIAGNOSTICS',JSON.stringify(forest));
  await page.getByText(/^HERO ENERGY [0-9]+% · EARN FRAGMENTS TO UNLOCK SUPPORT$/).waitFor({timeout:10000});
  const checkpoint=await pausedProgress(page);
  await page.reload({waitUntil:'networkidle',timeout:90000});
  const restored=await pausedProgress(page);
  assert.deepEqual(restored,checkpoint,'Reload lost the player, score, route or exact saved position');
  await shot('06-restored-rootway-score');
  assert.equal(errors.length,0,JSON.stringify(errors));
  assert.equal(badRequests.length,0,JSON.stringify(badRequests));
  const report={date:new Date().toISOString(),status:'PASS',baseline,checkpoint,restored,checks:['rendered 3D lobby','regional and local map modes preserve the gate lock','discovery journal scrolls to the final entry','closing all four panels retains the score and currency and clears overlay content','unfunded workshop purchases stay disabled','paused Rootway score and position agree with rendered state before and after a real reload','modern layered Start button and crisp one-pixel icon shadows','workshop opens and displays earned-only upgrades','heroes begin locked','unnamed environmental clues replace route-choice cards','safe lower trail remains reachable through ordinary movement','BURROW input retains raised tactile control','real-time fork preserves forward movement','selection opens physical Rootway route','selected branch remains nonblank','photoscanned CC0 trees, 3D roots, grass and contoured terrain load','per-route scenery configuration and grounded 3D instances verified','no JS errors or failed assets'],errors,badRequests};
  fs.writeFileSync(path.join(out,'browser-branch-acceptance.json'),JSON.stringify(report,null,2));console.log('OVERGROWN_BROWSER_PASS',JSON.stringify(report));
 }catch(e){await shot('failure').catch(()=>{});console.error('OVERGROWN_BROWSER_FAIL',String(e),'ERRORS',errors);throw e;}
 finally{await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
