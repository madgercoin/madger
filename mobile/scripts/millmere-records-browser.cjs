'use strict';
// Actual exported application. Seed only the exact earned-arrival profile from
// an independently retained prior browser voyage; no state injection during play.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process');
const {chromium}=require('playwright');
const mobile=path.resolve(__dirname,'..'),dist=path.join(mobile,'.offline-game'),out=process.env.MADGER_MILLMERE_EVIDENCE_DIR,previous=process.env.MADGER_MILLMERE_ARRIVAL_REPORT;
assert(out&&previous,'Set new evidence directory and retained arrival report');fs.mkdirSync(out,{recursive:false});
const key='madger-expedition-3d-v1',sha=b=>crypto.createHash('sha256').update(b).digest('hex'),report={status:'FAIL',scope:'Offline Expo Millmere public visit from hash-pinned earned WAY03 browser arrival; trusted touch movement, quest, cold recovery and atlas reentry; not Android or full Burrow chain',errors:[],inputs:[],waypoints:[]};
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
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
  const old=fs.readFileSync(previous);report.arrivalEvidenceSha256=sha(old);assert.equal(report.arrivalEvidenceSha256,'5f13271ab3ef30ce03b3f8c8aa09b885a407a4d537ef5e1c019bf7c88ab4c925');
  const arrival=JSON.parse(old);assert.equal(arrival.status,'PASS');const fixture=arrival.recovered.profile;assert.equal(fixture.world.at,'millmere');assert.equal(fixture.world.settlements.millmere,undefined);assert.deepEqual(fixture,arrival.arrived.profile);report.fixture=fixture;record();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));started=true;const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,args:process.env.MADGER_SOFTWARE_GL==='1'?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  // Apply the declared fixture once, at context creation. A reload must
  // expose missing storage rather than silently reinstalling the fixture.
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true,
   storageState:{cookies:[],origins:[{origin:base,localStorage:[{name:key,value:JSON.stringify(fixture)}]}]}});
  report.fixturePolicy='initial browser context storage only; no navigation reseed';
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text()+' @ '+JSON.stringify(m.location()));});page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,viewport:{width:430,height:920}};
  const button=name=>page.getByRole('button',{name,exact:true}),read=()=>page.evaluate(key=>({profile:JSON.parse(localStorage.getItem(key)||'null'),documentAt:performance.timeOrigin}),key),diag=()=>page.evaluate(()=>window.madgerSettlementDiagnostics);
  const enter=async()=>{await button('Enter Millmere Records House').waitFor({timeout:90000});await button('Enter Millmere Records House').click();report.inputs.push('Enter Millmere Records House click');await page.waitForFunction(()=>window.madgerSettlementDiagnostics?.place==='millmere'&&window.madgerSettlementDiagnostics.renderedFrames>=3,null,{timeout:25000});};
  const screenshot=name=>page.screenshot({path:path.join(out,name+'.png')});
  await page.goto(base+'/expedition');await enter();report.initial=await diag();assert.deepEqual(report.initial.position,[0,-7,1.2]);assert.equal(report.initial.stage,0);await screenshot('01-public-entry');
  const cdp=await context.newCDPSession(page),joy=page.getByRole('group',{name:'360 degree movement joystick'});
  if(process.argv.includes('--camera-only')){
   report.scope='Actual offline Expo Millmere camera-only acceptance from earned WAY03 fixture; trusted touchscreen orbit and cutaway, no quest replay';
   const before=await diag(),profileBefore=await read();
   const drag=async(x1,y1,x2,y2)=>{
    const point=(x,y)=>({x,y,id:1});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point(x1,y1)]});
    try{for(let i=1;i<=12;i++){const t=i/12;await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point(x1+(x2-x1)*t,y1+(y2-y1)*t)]});await page.waitForTimeout(25);}}
    finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
   };
   assert.equal(before.upperWallsHidden,0);assert.equal(before.upperWallsTotal,14);assert.equal(before.upperDoorsHidden,1);assert.equal(before.upperDoorsTotal,5);
   await drag(325,425,101,373);report.inputs.push('Trusted orbit touch drag');
   await page.waitForFunction(()=>{const d=window.madgerSettlementDiagnostics;return d?.upperWallsHidden>0&&d.upperWallsHidden<d.upperWallsTotal;},null,{timeout:5000});
   await page.waitForTimeout(500);report.occluded=await diag();assert.deepEqual(report.occluded.position,before.position);await screenshot('02-camera-cutaway');
   await drag(101,373,325,425);report.inputs.push('Trusted reverse orbit touch drag');
   await page.waitForFunction(()=>window.madgerSettlementDiagnostics?.upperWallsHidden===0,null,{timeout:5000});
   await page.waitForTimeout(500);report.restored=await diag();assert.deepEqual(report.restored.position,before.position);assert.equal(report.restored.upperDoorsHidden,1);assert.equal(report.restored.upperDoorsTotal,5);
   assert.deepEqual((await read()).profile,profileBefore.profile);assert.deepEqual(report.errors,[]);
   await screenshot('03-camera-restored');report.status='PASS';report.checks=['Actual cutaway hides a strict subset','Entry door upper panel yields without opening the door','Reverse orbit restores walls','No movement or saved progression mutation','No browser errors'];record();return;
  }
  const guidance=async(label,stage)=>{
   const readGuide=()=>page.evaluate(()=>{
    const task=document.querySelector('[aria-label="Millmere records objective"]'),map=document.querySelector('[aria-label="Millmere Records House ground floor minimap"]');
    if(!task||!map)return null;
    const data=map.getContext('2d').getImageData(0,0,map.width,map.height).data;
    let gold=0;for(let i=0;i<data.length;i+=4)if(data[i]===255&&data[i+1]===211&&data[i+2]===127&&data[i+3]===255)gold++;
    const text=task.nextElementSibling.textContent,match=text.match(/(\d+) m walking route/);
    const marker=document.querySelector('[data-millmere-bearing]'),stick=marker?.parentElement;
    const bearing=marker&&!marker.hidden&&stick?(()=>{const m=marker.getBoundingClientRect(),s=stick.getBoundingClientRect();return {x:m.x+m.width/2-s.x-s.width/2,y:m.y+m.height/2-s.y-s.height/2};})():null;
    return {stage:Number(task.dataset.stage),text,bearing,metres:match?Number(match[1]):null,gold,cue:text.match(/Stick: (?:forward-right|back-right|back-left|forward-left|forward|right|back|left)|Interact now/)?.[0]??null,walkAtDoorway:text.includes('Walk at doorway')};
   });
   await page.waitForFunction(stage=>Number(document.querySelector('[aria-label="Millmere records objective"]')?.dataset.stage)===stage,stage,{timeout:5000});
   const g=await readGuide();assert.equal(g.stage,stage);
   if(stage<2){assert(Number.isInteger(g.metres)&&g.metres>=0,'Missing visible walking distance');assert(g.gold>0,'Missing painted gold route/target');assert(g.cue,'Missing visible camera-relative waypoint cue');if(g.cue==='Interact now')assert.equal(g.bearing,null,'Marker remained at valid interaction station');else{assert(g.bearing,'Missing exact gold stick marker');assert(Math.hypot(g.bearing.x,g.bearing.y)<=48.2,'Marker outside the actual joystick input radius');}}
   else{assert(g.text.includes('Free exploration'));assert.equal(g.metres,null);assert.equal(g.gold,0,'Completed minimap retained objective gold');assert.equal(g.cue,null,'Completed visit retained objective cue');assert.equal(g.bearing,null,'Completed visit retained stick marker');}
   (report.guidance??=[]).push({label,...g});record();return g;
  };
  let commands=0;
  const go=async(x,n)=>{
   const box=await joy.boundingBox();assert(box&&box.x>=0&&box.y>=0&&box.x+box.width<=430&&box.y+box.height<=920);
   const touch=(type,dx=0,dn=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:box.x+box.width/2+48*dx,y:box.y+box.height/2-48*dn,id:1}]});
   await touch('touchStart');let reached=false;
   const start=Date.now();
   try{while(Date.now()-start<20000){
    const d=await diag();assert.equal(d.place,'millmere');assert.equal(d.position[2],1.2);
    const dx=x-d.position[0],dn=n-d.position[1],r=Math.hypot(dx,dn),speed=Math.hypot(...d.velocity);
    if(r<.10&&speed<.20){reached=true;break;}
    const max=Math.max(1,Math.hypot(dx,dn)*.7);await touch('touchMove',dx*.7/max,dn*.7/max);commands++;await page.waitForTimeout(70);
   }}finally{await touch('touchEnd');}
   assert(reached,'Failed waypoint '+x+','+n+' at '+JSON.stringify(await diag()));
   // Braking is asymptotic. Do not interact or capture a durable record
   // while the visible character still has a residual movement tail.
   let rest=null,restFrames=0,restStart=0,stable=false;
   const restDeadline=Date.now()+5000;
   while(Date.now()<restDeadline){
    const d=await diag();
    if(d.input.some(v=>v!==0)||Math.hypot(...d.velocity)>1e-9){rest=null;restFrames=0;}
    else if(!rest||d.position.some((v,i)=>v!==rest.position[i])){rest=d;restFrames=1;restStart=d.frameAt;}
    else if(d.renderedFrames>rest.renderedFrames&&d.frameAt>rest.frameAt){
     rest=d;restFrames++;
     if(restFrames>=3&&d.frameAt-restStart>=250){stable=true;break;}
    }
    await page.waitForTimeout(50);
   }
   assert(stable,'Movement did not settle at an exact resting pose within the original 5-second bound');
   const d=await diag();report.waypoints.push({target:[x,n],actual:d.position,room:d.room,distance:d.distance,drawCalls:d.drawCalls,triangles:d.triangles,renderedFrames:d.renderedFrames});record();
  };
  const initialGuide=await guidance('entrance',0);assert(initialGuide.walkAtDoorway,'Missing visible walking cue near the measured public doorway');
  // Rotate the rendered camera by trusted touch and return it to the initial
  // orbit before the existing world-space joystick playthrough.
  const cameraPose=await diag();
  const canvas=await page.getByLabel('3D Millmere Records House',{exact:true}).boundingBox();assert(canvas);
  const y=canvas.y+canvas.height*.47,left=canvas.x+canvas.width*.25,right=canvas.x+canvas.width*.75;
  const drag=async(from,to)=>{
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:from,y,id:8}]});
   try{await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:to,y,id:8}]});}
   finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  };
  const waitCue=async(equal)=>page.waitForFunction(({cue,equal})=>{
   const text=document.querySelector('[aria-label="Millmere records objective"]')?.nextElementSibling?.textContent;
   const current=text?.match(/Stick: (?:forward-right|back-right|back-left|forward-left|forward|right|back|left)/)?.[0];
   return Boolean(current)&&(current===cue)===equal;
  },{cue:initialGuide.cue,equal},{timeout:5000});
  await drag(right,left);await waitCue(false);const turned=await guidance('camera turned',0);
  assert.notEqual(turned.cue,initialGuide.cue);assert(Math.hypot(turned.bearing.x-initialGuide.bearing.x,turned.bearing.y-initialGuide.bearing.y)>10,'Exact stick marker did not rotate with the visible camera');assert.deepEqual((await diag()).position,cameraPose.position);
  await drag(left,right);await waitCue(true);assert.deepEqual((await diag()).position,cameraPose.position);
  report.inputs.push('Trusted camera orbit and inverse orbit at fixed entrance pose');record();
  // Deliberately approach the east doorway waypoint from the side, where
  // the previously full-strength marker gave misleading touch advice.
  await go(-.9,-5.6);
  const partialGuide=await guidance('proportional doorway target',0);
  assert(partialGuide.bearing&&partialGuide.text.includes('Ease stick to gold marker'));
  const strength=Math.hypot(partialGuide.bearing.x,partialGuide.bearing.y)/48;
  assert(strength>.12&&strength<.6,'Expected the reduced intermediate-waypoint touch target near the doorway');
  const box=await joy.boundingBox();assert(box);
  const vector=[partialGuide.bearing.x/48,-partialGuide.bearing.y/48];
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2+partialGuide.bearing.x,y:box.y+box.height/2+partialGuide.bearing.y,id:9}]});
  try{await page.waitForFunction(v=>{const i=window.madgerSettlementDiagnostics?.input;return i&&Math.hypot(i[0]-v[0],i[1]-v[1])<.04;},vector,{timeout:5000});}
  finally{await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  await page.waitForFunction(()=>window.madgerSettlementDiagnostics?.input?.every(v=>v===0),null,{timeout:5000});
  report.inputs.push('Trusted touch directly on proportional gold marker, observed partial input and release');record();
  await go(0,-5);await go(-4,-5);await go(-8,-6);
  const noticesGuide=await guidance('notices',0);assert.equal(noticesGuide.walkAtDoorway,false,'Doorway cue remained after walking away');assert(noticesGuide.metres<initialGuide.metres,'Walking distance did not decrease during actual travel');
  assert.equal((await diag()).room,'Public reading');await screenshot('02-public-notices');await button('Interact with Public canal notices').click();report.inputs.push('Read public canal notices click');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'null')?.world?.settlements?.millmere?.stage===1,key,{timeout:10000});
  const saved=await read();report.saved=saved;assert.equal(saved.profile.world.settlements.millmere.stage,1);
  const returnGuide=await guidance('return objective',1);assert(returnGuide.metres>noticesGuide.metres,'New objective did not switch to the exit');
  // Cold reload from the exact durable position, no coordinate injection.
  await page.reload();const cold=await read();report.coldCheckpoint=cold;assert(cold.documentAt>saved.documentAt,'Expected a new document');assert.deepEqual(cold.profile,saved.profile,'Cold reload must retain exact durable profile before entering');await enter();report.recovered=await diag();assert.equal(report.recovered.stage,1);assert.deepEqual(report.recovered.position,saved.profile.world.settlements.millmere.position);await screenshot('03-cold-reentry');
  const restoredGuide=await guidance('cold return objective',1);assert.equal(restoredGuide.walkAtDoorway,false);assert.equal(restoredGuide.metres,returnGuide.metres,'Cold recovery changed walking distance');
  await go(-4,-5);await go(0,-5);await go(0,-7);
  const exitGuide=await guidance('exit',1);assert(exitGuide.walkAtDoorway,'Missing walking cue after return');assert(exitGuide.metres<restoredGuide.metres,'Return distance did not decrease during actual travel');
  await button('Interact with Records House exit').click();report.inputs.push('Records House exit click');
  await page.getByText('Departures from Millmere',{exact:true}).waitFor({timeout:30000});
  const arrived=await read();report.completed=arrived;const {millmere,...older}=arrived.profile.world.settlements;
  assert.equal(millmere.stage,2);assert.equal(millmere.floor,0);assert.deepEqual([...millmere.visitedRooms].sort(),['Passage/stairs','Public reading']);
  assert.deepEqual({...arrived.profile,world:{...arrived.profile.world,settlements:older}},fixture);
  assert.equal(await button('Travel to Reedbank').count(),0);await screenshot('04-atlas');
  await page.reload();const completedCold=await read();report.completedColdCheckpoint=completedCold;assert(completedCold.documentAt>arrived.documentAt,'Expected a new completed document');assert.deepEqual(completedCold.profile,arrived.profile,'Completed profile must survive before reentry');await enter();const final=await diag();assert.equal(final.stage,2);assert.deepEqual(final.position,millmere.position);report.final=final;await screenshot('05-completed-reentry');
  assert((await guidance('completed cold reentry',2)).walkAtDoorway,'Free exploration should retain local doorway safety advice');await button('LEAVE RECORDS HOUSE').click();report.inputs.push('Leave Records House click');await button('Enter Millmere Records House').waitFor({timeout:30000});assert.deepEqual((await read()).profile,arrived.profile);
  report.touchMoveCommands=commands;assert(commands>0);assert.deepEqual(report.errors,[]);report.status='PASS';report.checks=['Exact retained earned arrival as sole fixture','Trusted proportional touch through measured public opening','Public notice task persists','Cold reload restores exact saved position and stage','Exit persists completed task and returns to atlas without modifying prior economy, route or arrival','Completed task remains after cold reentry and leave'];record();
 }catch(e){report.failure=String(e.stack||e);if(page)try{report.last=await page.evaluate(()=>window.madgerSettlementDiagnostics);await page.screenshot({path:path.join(out,'failure.png')});}catch{}record();console.error(report.failure);process.exitCode=1;}
 finally{if(browser)await browser.close();if(started)await new Promise(r=>server.close(r));console.log(JSON.stringify({status:report.status,report:path.join(out,'report.json'),errors:report.errors,commands:report.touchMoveCommands}));}
})();
