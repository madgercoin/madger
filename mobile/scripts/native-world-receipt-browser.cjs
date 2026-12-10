'use strict';
// Actual exported WebGL surfaces with browser-only mock Android bridge.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process');
const {chromium}=require('playwright');
const mobile=path.resolve(__dirname,'..'),dist=path.join(mobile,'.offline-game'),out=process.env.MADGER_RECEIPT_EVIDENCE_DIR,previous=process.env.MADGER_MILLMERE_ARRIVAL_REPORT;
assert(out&&previous);fs.mkdirSync(out,{recursive:false});
const key='madger-expedition-3d-v1',sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const ts=require('typescript'),protocolSource=ts.transpileModule(fs.readFileSync(path.join(mobile,'src/game/expedition/native-save-protocol.ts'),'utf8'),{fileName:'native-save-protocol.ts',compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const report={status:'FAIL',scope:'Verified Expo browser with mock Android bridge; new post-render receipts only, not Android or full journey acceptance',checks:[],errors:[]};
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg'};
const server=http.createServer((req,res)=>{try{
 const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
 let f=path.resolve(dist,'.'+(p==='/'?'/index.html':p));if(!f.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}
 if(!path.extname(f))f+='.html';if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
}catch{res.writeHead(400);res.end();}});
async function until(test,label){const end=Date.now()+10000;while(Date.now()<end){const v=test();if(v)return v;await new Promise(r=>setTimeout(r,50));}throw Error(label);}
function verify(receipts,match){
 assert(receipts.length>=3);let last=null;
 for(const {receivedAt,payload:p} of receipts){
  const r=p.rendered,c=p.current;assert.equal(c.active,true);assert(match(c));
  assert(typeof c.sessionId==='string'&&Number.isInteger(c.renderedFrames)&&c.renderedFrames>0);
  assert(Number.isFinite(r.at)&&r.at<=p.observedAt&&receivedAt>=p.observedAt&&receivedAt-r.at<=2000);
  const {at,...draw}=r;assert.deepEqual(draw,c);
  if(last){assert.equal(c.sessionId,last.sessionId);assert(c.renderedFrames>last.renderedFrames);}last=c;
 }
 return {count:receipts.length,maxAgeMs:Math.max(...receipts.map(r=>r.receivedAt-r.payload.rendered.at)),sessionId:last.sessionId};
}
(async()=>{let browser,started=false;
 try{
  report.verification=cp.execFileSync(process.execPath,[path.join(mobile,'scripts/prepare-offline-game.mjs'),'--verify'],{cwd:mobile,encoding:'utf8'}).trim();
  const manifest=fs.readFileSync(path.join(dist,'offline-manifest.json'));report.manifestSha256=sha(manifest);report.sourceFingerprint=JSON.parse(manifest).sourceFingerprint;
  const old=fs.readFileSync(previous);assert.equal(sha(old),'5f13271ab3ef30ce03b3f8c8aa09b885a407a4d537ef5e1c019bf7c88ab4c925');report.arrivalEvidenceSha256=sha(old);
  const arrival=JSON.parse(old);assert.equal(arrival.status,'PASS');assert.equal(arrival.fixture.world.at,'reedbank');assert.equal(arrival.recovered.profile.world.at,'millmere');assert.deepEqual(arrival.recovered.profile,arrival.arrived.profile);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));started=true;const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,viewport:{width:430,height:920}};
  async function scope(fixture,marker,play,match){
   const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});
   await context.addInitScript(({key,value,protocolSource})=>{
    // Explicitly mocked native storage, using the real bounded protocol. These
    // in-memory ACKs are browser fixture setup, never Android durability proof.
    const api={};new Function('exports',protocolSource)(api);
    const records=new Map([[key,value]]),session='mock-browser-host';let pending=Promise.resolve();
    const storage={getItem:async k=>records.get(k)??null,setItem:async(k,v)=>{records.set(k,v);}};
    window.MadgerNative={getInitialStorage:()=>JSON.stringify({[key]:value,[api.NATIVE_SAVE_KEY]:null,[api.NATIVE_SESSION_KEY]:session}),postMessage:message=>{
     if(JSON.parse(message).type!=='save-profile')return;
     const request=api.parseSaveRequest(message);if(request.hostSessionId!==session)throw Error('Mock host session mismatch');
     pending=pending.then(async()=>{let ok=false;try{await api.commitNativeSave(storage,request);ok=true;}catch{}window.dispatchEvent(new CustomEvent(api.NATIVE_SAVE_EVENT,{detail:api.saveAcknowledgement(request,ok)}));});
    }};
   },{key,value:JSON.stringify(fixture),protocolSource});
   const page=await context.newPage(),receipts=[],result={marker,receipts,status:'FAIL'};report.checks.push(result);record();
   page.on('pageerror',e=>report.errors.push(String(e)));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
   page.on('console',m=>{const s=m.text();if(m.type()==='error')report.errors.push(s);if(s.startsWith(marker+' ')){try{receipts.push({receivedAt:Date.now(),payload:JSON.parse(s.slice(marker.length+1))});}catch(e){report.errors.push(String(e));}}});
   const button=name=>page.getByRole('button',{name,exact:true});
   try{await page.goto(base+'/expedition');await button('Start expedition').waitFor({timeout:90000});await play(page,button,receipts);result.summary=verify(receipts,match);result.status='PASS';}
   finally{record();await context.close();}
  }
  await scope(arrival.fixture,'MADGER_OFFLINE_RIVER_FRAME',async(page,button,receipts)=>{
   await button('Explore the world map').click();await button('Travel to Millmere').click();
   await until(()=>receipts.find(r=>r.payload.current.mode==='paused'),'No initial river draw');
   await page.getByRole('button',{name:/^(Begin|Resume) voyage$/}).click();await page.keyboard.down('w');
   try{await until(()=>receipts.find(r=>r.payload.current.mode==='running'&&r.payload.current.input[1]>0&&r.payload.current.distance>.1),'No rendered river movement');}
   finally{await page.keyboard.up('w');}
   await button('Pause voyage').click();await until(()=>receipts.filter(r=>r.payload.current.mode==='paused').length>=3,'No paused redraws');
   const rest=receipts.filter(r=>r.payload.current.mode==='paused').slice(-2).map(r=>r.payload.current);assert.equal(rest[0].tick,rest[1].tick);assert.equal(rest[0].distance,rest[1].distance);
   await page.screenshot({path:path.join(out,'river-receipt.png')});
  },c=>c.routeId==='WAY-03'&&typeof c.courseId==='string'&&typeof c.runId==='string'&&c.input.length===2&&Array.isArray(c.used));
  await scope(arrival.recovered.profile,'MADGER_OFFLINE_SETTLEMENT_FRAME',async(page,button,receipts)=>{
   await button('Enter Millmere Records House').click();await until(()=>receipts.find(r=>r.payload.current.renderedFrames>=2),'No Millmere entry');
   assert.deepEqual(receipts[0].payload.current.position,[0,-7,1.2]);await page.keyboard.down('w');
   try{await until(()=>receipts.find(r=>r.payload.current.input[1]>0&&r.payload.current.distance>.1),'No rendered Millmere movement');}
   finally{await page.keyboard.up('w');}
   await until(()=>receipts.some(r=>r.payload.current.distance>.1&&r.payload.current.input.every(v=>v===0)&&Math.hypot(...r.payload.current.velocity)<.08),'No stationary Millmere receipt');
   await page.screenshot({path:path.join(out,'millmere-receipt.png')});
  },c=>c.mode==='settlement'&&c.place==='millmere'&&c.space==='records'&&c.floor===0);
  assert.deepEqual(report.errors,[]);report.status='PASS';record();console.log(JSON.stringify(report.checks.map(x=>x.summary)));
 }catch(e){report.failure=String(e.stack||e);record();console.error(report.failure);process.exitCode=1;}
 finally{await browser?.close();if(started)await new Promise(r=>server.close(r));}
})();
