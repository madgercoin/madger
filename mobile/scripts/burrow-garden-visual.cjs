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
 // Isolated visual-review fixture, not earned travel or progression proof.
 await page.addInitScript(()=>localStorage.setItem('madger-expedition-3d-v1',JSON.stringify({version:1,world:{version:1,at:'burrow',visited:['burrow'],completed:[],gameDays:0,journey:null,hub:{position:[0,135,12],stage:0,terraceErrand:0,visited:[]}}})));
 await page.goto('http://127.0.0.1:'+server.address().port+'/expedition',{waitUntil:'networkidle',timeout:90000});
 await tap('Enter the 3D Burrow');
 await page.waitForFunction(()=>window.madgerHubDiagnostics?.renderedFrames>=2,undefined,{timeout:90000});
 const d=await diag();report.initial=d;assert(Math.abs(d.position[1]-135)<1&&Math.abs(d.position[0])<1,JSON.stringify(d.position));
 await shot('garden-01-default');
 const s=await page.context().newCDPSession(page);
 const b=await page.getByLabel('3D Burrow settlement',{exact:true}).boundingBox(),x=b.x+b.width*.48,y=b.y+b.height*.48;
 await s.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]});
 for(let i=1;i<=9;i++){await s.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+i*20,y:y+i*3,id:1}]});await page.waitForTimeout(30);}
 await s.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await page.waitForTimeout(500); await shot('garden-02-orbit');
 stationary(d,await diag());assert.deepEqual(report.errors,[]);assert.deepEqual(report.badRequests,[]);report.status='PASS';report.checks.push('Isolated saved garden visual fixture renders at surveyed pose and orbit does not alter progression');
 }catch(e){report.failure=String(e.stack||e);if(page)try{await page.screenshot({path:path.join(out,'garden-failure.png')});}catch{}process.exitCode=1;}finally{write();if(browser)await browser.close();server.close();console.log(JSON.stringify(report,null,2));}})();
