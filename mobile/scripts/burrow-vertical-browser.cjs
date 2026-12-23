const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'.offline-game');
const {execFileSync}=require('node:child_process');
const source=execFileSync('git',['rev-parse','--verify','HEAD'],{cwd:root,encoding:'utf8'}).trim();
// This is a diagnostic acceptance test, not an APK release gate override.
execFileSync(process.execPath,[path.join(__dirname,'prepare-offline-game.mjs'),'--verify'],{cwd:root,stdio:'inherit',env:{...process.env,MADGER_BUILD_REVISION:source}});
const out=path.resolve(process.env.MADGER_VERTICAL_EVIDENCE_DIR||path.join(root,'expedition-evidence','burrow-vertical-'+source.slice(0,12)+'-'+Date.now()));
assert(!fs.existsSync(out),'Refusing to overwrite prior browser evidence');fs.mkdirSync(out,{recursive:true});
const {chromium}=require('playwright');
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const report={source,status:'FAIL',checks:[],errors:[],badRequests:[]};
const write=()=>fs.writeFileSync(path.join(out,'vertical-browser.json'),JSON.stringify(report,null,2));
const server=http.createServer((req,res)=>{try{let p=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=path.resolve(dist,'.'+(p==='/'?'/index.html':p));if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}if(!path.extname(file))file+='.html';if(!fs.existsSync(file)){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);}catch(e){res.writeHead(400);res.end();}});
(async()=>{let browser,page;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
 page=await browser.newPage({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 page.on('pageerror',e=>report.errors.push(String(e)));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.badRequests.push([r.status(),r.url()]);});
 const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
 const tap=n=>page.getByRole('button',{name:n,exact:true}).tap({timeout:90000});
 const diag=()=>page.evaluate(()=>window.madgerHubDiagnostics);
 const after=async before=>{await page.waitForFunction(f=>window.madgerHubDiagnostics?.renderedFrames>f,before.renderedFrames,{timeout:20000});return diag();};
 const stationary=(a,b)=>{assert.deepEqual(a.position,b.position);assert.equal(a.stage,b.stage);assert.equal(a.terraceErrand,b.terraceErrand);assert.equal(a.distance,b.distance);};
 await page.goto('http://127.0.0.1:'+server.address().port+'/expedition',{waitUntil:'networkidle',timeout:90000});
 await tap('Enter the 3D Burrow');
 await page.waitForFunction(()=>window.madgerHubDiagnostics?.renderedFrames>=2,undefined,{timeout:90000});
 const initial=await diag();report.initial=initial;report.graphics=await page.getByLabel('3D Burrow settlement',{exact:true}).evaluate(c=>{const gl=c.getContext('webgl2')||c.getContext('webgl'),ext=gl?.getExtension('WEBGL_debug_renderer_info');return {renderer:gl?.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER),vendor:gl?.getParameter(ext?ext.UNMASKED_VENDOR_WEBGL:gl.VENDOR)};});assert(initial.scanMeshes>0&&initial.triangles>0&&initial.drawCalls>0);await shot('vertical-01-market');
 report.checks.push('Actual 3D market first draw');write();
 await page.waitForFunction(phase=>window.madgerHubDiagnostics?.waterPhase>phase+.005,initial.waterPhase,{timeout:15000});
 const waterLater=await diag();stationary(initial,waterLater);await shot('vertical-01b-water');
 report.water={first:initial.waterPhase,later:waterLater.waterPhase};
 report.checks.push('Rendered water animation advances independently of stationary player and quest');write();
 await tap('DISTRICT MAP');const map=page.getByRole('dialog',{name:'Burrow district map'});await map.waitFor({state:'visible'});
 await tap('+');await tap('+');await tap('+');await tap('+');
 const canvas=map.getByLabel('Geographical map: tap public ground to set waypoint; drag to pan');
 const dims=await canvas.evaluate(c=>{const r=c.getBoundingClientRect();return {x:r.left+c.clientLeft,y:r.top+c.clientTop,w:c.width,h:c.height};});
 const k=Math.min(dims.w/620,dims.h/460)*Math.min(6,1.5**4);
 const at=async(x,n)=>page.touchscreen.tap(dims.x+dims.w/2+x*k,dims.y+dims.h/2-n*k);
 await at(12,-12);const status=map.getByRole('status');await status.getByText(/Waypoint:.*direct distance/).waitFor({timeout:10000});
 const priorDistance=(await status.textContent()).match(/Waypoint: (\d+) m direct distance/)[1];await shot('vertical-02-map-pin');
 await at(0,0);await status.getByText(/not accessible public ground/).waitFor({timeout:10000});
 // Real two-finger gesture: shrink around the map centre, then release.
 // Neither finger's release may create a pin or clear the invalid-tap status.
 const touch=await page.context().newCDPSession(page),cx=dims.x+dims.w/2,cy=dims.y+dims.h/2;
 const pair=d=>[{x:cx-d,y:cy,id:1},{x:cx+d,y:cy,id:2}];
 const beforePinch=await canvas.evaluate(c=>c.toDataURL());
 await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pair(80)});
 try{for(const d of [70,60,50,40])await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:pair(d)});}
 finally{await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
 assert.notEqual(await canvas.evaluate(c=>c.toDataURL()),beforePinch,'Pinch must redraw the map');
 assert.match(await status.textContent(),/not accessible public ground/,'Pinch release must not set a pin');
 await page.touchscreen.tap(cx+12*k/2,cy+12*k/2);
 await status.getByText(/Waypoint:.*direct distance/).waitFor({timeout:10000});
 assert.equal((await status.textContent()).match(/Waypoint: (\d+) m direct distance/)[1],priorDistance,'Same geographic pin at half zoom');
 await shot('vertical-02b-map-pinch');await touch.detach();
 report.checks.push('Trusted two-finger pinch zoom, no release-created pin, exact geographic retap');
 await tap('Return to world');await map.waitFor({state:'hidden'});const afterMap=await after(initial);stationary(initial,afterMap);assert(await page.getByText(new RegExp('Custom pin.*'+priorDistance+' m direct')).isVisible());
 report.checks.push('Trusted map taps: zoom, valid pin, invalid fountain pin retains prior pin, return without progress or movement');write();
 await tap('MARKET FILM');const film=page.getByRole('dialog',{name:'Sunwell Market cinematic preview'});await film.waitFor({state:'visible'});await page.waitForTimeout(1800);await shot('vertical-03-film');await tap('SKIP');await film.waitFor({state:'hidden'});const skipped=await after(afterMap);stationary(afterMap,skipped);
 await tap('MARKET FILM');await film.waitFor({state:'visible'});await film.waitFor({state:'hidden',timeout:60000});const completed=await after(skipped);stationary(skipped,completed);
 report.checks.push('Trusted cinematic start, skip, replay, natural completion; quest and pose unchanged');write();
 const j=await page.getByLabel('360 degree movement joystick').boundingBox(),s=await page.context().newCDPSession(page),x=j.x+j.width/2,y=j.y+j.height/2;
 await s.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+30,y}]});
 try{await page.waitForFunction(f=>window.madgerHubDiagnostics?.renderedFrames>f&&window.madgerHubDiagnostics.input[0]>.2,completed.renderedFrames,{timeout:15000});await page.waitForTimeout(500);}finally{await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
 await page.waitForFunction(p=>{const d=window.madgerHubDiagnostics;return d&&Math.hypot(d.position[0]-p[0],d.position[1]-p[1])>.2&&Math.hypot(...d.velocity)<.12;},completed.position,{timeout:20000});
 report.final=await diag();assert.equal(report.final.stage,initial.stage);await shot('vertical-04-returned-movement');
 report.checks.push('Trusted touch joystick moves real character after cinematic completion and releases to rest');
 // Navigate by actual trusted joystick events to the existing southeast
 // market stall, then tilt the orbit through its solid awning. No position
 // setter, seeded save, quest grant, or test-only renderer hook is used.
 const drive=async(dx,dy,until)=>{
  await s.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+dx,y:y+dy}]});
  try{await page.waitForFunction(until,undefined,{timeout:25000});}
  finally{await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  await page.waitForFunction(()=>window.madgerHubDiagnostics.velocity.every(v=>v===0)&&window.madgerHubDiagnostics.input.every(v=>v===0),undefined,{timeout:15000});
 };
 await drive(42,0,()=>window.madgerHubDiagnostics.position[0]>26.8);
 await drive(0,42,()=>window.madgerHubDiagnostics.position[1]<-15);
 const nearStall=await diag();
 assert(nearStall.position[0]>24.5&&nearStall.position[0]<31.5&&nearStall.position[1]<-14&&nearStall.position[1]>-18,JSON.stringify(nearStall.position));
 const cameraCanvas=await page.getByLabel('3D Burrow settlement',{exact:true}).boundingBox();
 const dragX=cameraCanvas.x+cameraCanvas.width*.52,dragY=cameraCanvas.y+cameraCanvas.height*.35;
 await s.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:dragX,y:dragY,id:7}]});
 try{for(let i=1;i<=8;i++){await s.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:dragX,y:dragY+i*18,id:7}]});await page.waitForTimeout(35);}}
 finally{await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
 await page.waitForFunction(()=>window.madgerHubDiagnostics.cameraClearance<.99&&window.madgerHubDiagnostics.cameraTargetOverlap===0,undefined,{timeout:15000});
 const clipped=await diag();assert.deepEqual(clipped.position,nearStall.position);assert.equal(clipped.stage,initial.stage);
 report.cameraObstruction={nearStall,clipped};await shot('vertical-05-camera-occlusion');
 report.checks.push('Trusted joystick approaches market stall and trusted camera orbit clips against mounted architecture without moving player or quest');write();
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.badRequests,[]);report.status='PASS';
 }catch(e){report.failure=String(e.stack||e);if(page)try{await page.screenshot({path:path.join(out,'vertical-failure.png')});}catch{}process.exitCode=1;}finally{write();if(browser)await browser.close();server.close();console.log(JSON.stringify(report,null,2));}})();
