/** Open Ways settlement acceptance: physical pointer inputs only; diagnostics are read-only. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const dist=path.resolve(__dirname,'../dist'),out=path.resolve(__dirname,'../expedition-evidence/openways-hub');
fs.mkdirSync(out,{recursive:true});
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{try{let pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);let file=path.resolve(dist,'.'+(pathname==='/'?'/index.html':pathname));if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}if(!path.extname(file))file+='.html';if(!fs.existsSync(file)){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}catch{res.writeHead(400);res.end();}});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser,page;
 const report={status:'FAIL',checks:[],waypoints:[],errors:[],badRequests:[]};
 const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.badRequests.push({url:r.url(),status:r.status()});});
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const click=(name,timeout=90000)=>page.getByRole('button',{name,exact:true}).click({timeout});
  const diag=()=>page.evaluate(()=>window.madgerHubDiagnostics);
  const enter=async()=>{await click('Enter the 3D Burrow');await page.getByLabel('3D Burrow settlement',{exact:true}).waitFor({timeout:90000});await page.waitForFunction(()=>window.madgerHubDiagnostics?.renderedFrames>=2,null,{timeout:90000});const d=await diag();assert.equal(d.landmarks,16);assert.equal(d.bridges,3);assert(d.scanMeshes>0&&d.triangles>0&&d.drawCalls>0,'Expected real scanned 3D scenery');return d;};
  const walk=async(target)=>{
   const initial=await diag(),distance=Math.hypot(target[0]-initial.position[0],target[1]-initial.position[1]);
   const rect=await page.getByLabel('360 degree movement joystick',{exact:true}).boundingBox();assert(rect,'Missing physical joystick');
   const cx=rect.x+rect.width/2,cy=rect.y+rect.height/2,deadline=Date.now()+Math.max(30000,12000+distance*1000);
   await page.mouse.move(cx,cy);await page.mouse.down();
   let reached=false;
   try{while(Date.now()<deadline){
    const {position}=await diag(),dx=target[0]-position[0],dn=target[1]-position[1],d=Math.hypot(dx,dn);
    if(d<.65){reached=true;break;}
    const strength=Math.min(1,Math.max(.13,d/6));
    await page.mouse.move(cx+48*strength*dx/d,cy-48*strength*dn/d);
    await page.waitForTimeout(180);
   }}finally{await page.mouse.up();}
   await page.waitForTimeout(400);
   const after=await diag();report.waypoints.push({target,position:after.position,distance:after.distance,frames:after.renderedFrames,triangles:after.triangles});record();
   assert(reached,'Physical joystick could not reach '+JSON.stringify(target)+'; last position '+JSON.stringify(after.position));
   assert(Math.hypot(after.position[0]-target[0],after.position[1]-target[1])<1.5,'Movement did not settle near waypoint');
  };
  const walkAll=async targets=>{for(const target of targets)await walk(target);};
  const interact=async(name,stage,message)=>{
   await click('Interact with '+name,10000);
   await page.waitForFunction(stage=>window.madgerHubDiagnostics?.stage===stage,stage,{timeout:10000});
   await page.getByRole('status').filter({hasText:message}).waitFor({timeout:10000});
  };
  await page.goto('http://127.0.0.1:'+server.address().port+'/expedition',{waitUntil:'networkidle',timeout:90000});
  const initial=await enter();assert.equal(initial.stage,0);assert(Math.hypot(initial.position[0],initial.position[1]+9)<.5);
  await shot('01-settlement');
  await walkAll([[10,-9],[10,0]]);
  assert((await diag()).distance>8,'Input did not produce continuous movement');
  await interact('Sunwell Market',1,'SUPPLY RUN: Take the repair requisition');
  await shot('02-market-requisition');report.checks.push('3D settlement, real joystick movement and market quest acceptance');
  await click('LEAVE HUB');await page.getByRole('button',{name:'Start expedition',exact:true}).waitFor({timeout:90000});
  await page.reload({waitUntil:'networkidle',timeout:90000});
  const reentered=await enter();assert.equal(reentered.stage,1,'Quest did not survive reload');assert(Math.hypot(reentered.position[0]-10,reentered.position[1])<1.5,'Hub position did not survive reload');
  await shot('03-restored-quest');report.checks.push('Hub position and quest persist across a real reload');
  await click('SPRINT');
  await walkAll([[10,-9],[-10,-9],[-10,0],[-39,0],[-120,0],[-163,18]]);
  await interact('Gorilla White’s Workshop',2,'Repair supplies checked');
  await shot('04-workshop-receipt');
  await walkAll([[-120,0],[-10,0],[-10,-9],[10,-9],[10,0],[45,0],[62,28]]);
  await interact('Records House',3,'SUPPLY RUN COMPLETE. Earned 18 gameplay coins');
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
  report.status='PASS';record();console.log('OPENWAYS_HUB_BROWSER_PASS',JSON.stringify(report));
 }catch(e){report.failure=String(e);record();if(page)await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e;}
 finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
