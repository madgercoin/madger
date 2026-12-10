'use strict';
// Targeted real-renderer regression for CI250. Seed only a declared test
// checkpoint before first navigation; never inject state or clock during play.
// This does not replace the unseeded linked-world or Android acceptance.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),cp=require('node:child_process'),{performance}=require('node:perf_hooks');
const ts=require('typescript'),{chromium}=require('playwright');
const {installJourneyObserver,parseHud}=require('./visible-road-input.cjs');
const {readWay02Page,validateWay02Observation}=require('./way02-journey-browser.cjs');
const mobile=path.resolve(__dirname,'..'),dist=path.join(mobile,'.offline-game'),out=process.env.MADGER_WAY02_PAUSED_EVIDENCE_DIR;
assert(out,'Set a new MADGER_WAY02_PAUSED_EVIDENCE_DIR');fs.mkdirSync(out,{recursive:false});
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way02-paused-'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={status:'FAIL',scope:'Actual offline Expo paused WAY02 redraw and cold recovery; declared seeded midcourse checkpoint, no state or time injection during play; not unseeded journey, Android or physical-device acceptance',errors:[],sessions:[],inputs:[]};
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg','.json':'application/json'};
const server=http.createServer((req,res)=>{try{
 const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
 let file=path.resolve(dist,'.'+(p==='/'?'/index.html':p));if(!file.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}
 if(!path.extname(file))file+='.html';if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
}catch{res.writeHead(400);res.end();}});
(async()=>{let browser,page,observer,started=false;
 try{
  report.verification=cp.execFileSync(process.execPath,[path.join(mobile,'scripts/prepare-offline-game.mjs'),'--verify'],{cwd:mobile,encoding:'utf8'}).trim();
  const manifest=fs.readFileSync(path.join(dist,'offline-manifest.json'));report.manifestSha256=sha(manifest);report.sourceFingerprint=JSON.parse(manifest).sourceFingerprint;
  report.head=cp.execFileSync('git',['rev-parse','HEAD'],{cwd:mobile,encoding:'utf8'}).trim();
  for(const f of ['profile','core','companions','canal-road-course','transit-boards','river','river-journey','math'])fs.writeFileSync(path.join(tmp,f+'.js'),ts.transpileModule(fs.readFileSync(path.join(mobile,'src/game/expedition',f+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
  const P=require(path.join(tmp,'profile.js')),G=require(path.join(tmp,'core.js')),B=require(path.join(tmp,'transit-boards.js'));
  const id='qa-paused-way02-midcourse',board={id:'way02-raised-causeway',revision:1};
  const run=Object.assign(G.freshOvergrownExpedition(43,id),{transitBoard:board,mode:'paused',distance:510,time:45});
  run.used=B.buildExpeditionCourse(run).filter(i=>i.d<500).map(i=>i.id);
  const world=P.beginJourney({...P.freshWorld(),at:'latchford',visited:['burrow','latchford'],completed:['WAY-01'],gameDays:2,settlements:{latchford:P.normalizeLatchford({stage:4})}},'WAY-02',id,board);
  assert(world);const fixture=P.normalizeProfile({...P.emptyExpeditionProfile(),coins:10,world,checkpoint:run});
  assert.equal(fixture.checkpoint?.mode,'paused');assert(fixture.checkpoint.used.length>0);
  report.fixture=fixture;record();
  await new Promise(r=>server.listen(0,'127.0.0.1',r));started=true;const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,args:process.env.MADGER_SOFTWARE_GL==='1'?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await context.addInitScript(({key,value})=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,value);},{key:P.EXPEDITION_KEY,value:JSON.stringify(fixture)});
  page=await context.newPage();page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error'||m.text().includes('MADGER_EXPEDITION_FRAME_STALL'))report.errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+r.url());});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,viewport:{width:430,height:920}};
  const saved=()=>page.evaluate(key=>localStorage.getItem(key),P.EXPEDITION_KEY);
  const sample=async()=>{const began=performance.now(),raw=await observer.evaluate(readWay02Page),receivedAt=performance.now();return {...raw,receivedAt,roundTripMs:receivedAt-began,hud:raw.hudLabel?parseHud(raw.hudLabel,raw.scoreLabel):null};};
  const ready=async()=>{
   observer=await installJourneyObserver(page);
   await page.getByText('Your run is safe.',{exact:true}).waitFor({timeout:90000});
   await page.waitForFunction(id=>{const d=window.madgerRenderedExpedition;return d?.runId===id&&d.mode==='paused'&&window.madgerActiveRenderer==='pbr';},id,{timeout:90000});
  };
  const release=async()=>{await observer.evaluate(o=>o.dispose());await observer.dispose();observer=null;};
  const hold=async(label)=>{
   const first=await sample();validateWay02Observation(first,id,{phase:'paused'});
   const text=await saved(),progress=first.draw.transitProgress;
   const session={label,documentAt:first.documentAt,profileSha256:sha(text),samples:[]};report.sessions.push(session);record();
   const start=performance.now();let last=first.draw,changed=0;
   while(performance.now()-start<5400){
    const s=await sample(),age=s.at-s.draw.frameAt+s.roundTripMs;
    session.samples.push({elapsedMs:performance.now()-start,ageMs:age,frameAt:s.draw.frameAt,frames:s.draw.renderedFrames});record();
    validateWay02Observation(s,id,{phase:'paused'});assert.deepEqual(s.draw.transitProgress,progress);
    assert.equal(s.documentAt,first.documentAt);assert(s.draw.renderedFrames>=last.renderedFrames);assert(s.draw.frameAt>=last.frameAt);
    if(s.draw.renderedFrames>last.renderedFrames){assert(s.draw.frameAt>last.frameAt);changed++;last=s.draw;}
    await page.waitForTimeout(100);
   }
   assert(changed>=3,'Expected repeated completed draws after initial pause');assert.equal(await saved(),text,'Paused redraw altered saved bytes');
   assert.deepEqual(report.errors,[]);session.changed=changed;session.maxAgeMs=Math.max(...session.samples.map(s=>s.ageMs));session.progress=progress;record();
   await page.screenshot({path:path.join(out,label+'.png')});return session;
  };
  await page.goto(base+'/expedition',{waitUntil:'domcontentloaded',timeout:90000});await ready();
  const first=await hold('01-initial-paused');await release();
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});await ready();
  const second=await hold('02-cold-paused');assert(second.documentAt>first.documentAt);assert.equal(second.profileSha256,first.profileSha256);assert.deepEqual(second.progress,first.progress);
  await release();assert.deepEqual(report.errors,[]);report.status='PASS';record();
 }catch(e){report.failure=String(e.stack||e);record();process.exitCode=1;}
 finally{if(browser)await browser.close();if(started)await new Promise(r=>server.close(r));fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
