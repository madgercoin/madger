'use strict';
// Source-level staging test only: not an exported Expo app or world acceptance.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const ts=require('typescript'),{chromium}=require('playwright');
const publicRoot=path.resolve(__dirname,'../public'),src=path.resolve(__dirname,'../src/game/expedition');
const out=process.env.MADGER_RIVER_EVIDENCE_DIR;assert(out,'Set a new MADGER_RIVER_EVIDENCE_DIR');fs.mkdirSync(out,{recursive:false});
const report={status:'FAIL',scope:'WAY03 staged source-only 3D surface; no exported app, profile binding, docking or Android acceptance',attempts:1,checks:[],inputs:[],errors:[],source:{}};
const sources=['river.ts','river-session.ts'].map(f=>[f,fs.readFileSync(path.join(src,f),'utf8')]);
const transpiled=new Map(sources.map(([f,s])=>['/'+f.replace('.ts',''),ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText]));
for(const [f,s] of sources)report.source[f]=crypto.createHash('sha256').update(s).digest('hex');
for(const f of ['river-voyage.mjs','river-scene.mjs','madger-hero.mjs','hub-layout.mjs','vendor/build/three.module.js'])report.source[f]=crypto.createHash('sha256').update(fs.readFileSync(path.join(publicRoot,'blackroot',f))).digest('hex');
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><body style="margin:0"><main id="host" style="position:absolute;inset:0"></main><script type="module">
import * as physics from '/river';import {RiverSession} from '/river-session';import {mountRiverVoyage} from '/blackroot/river-voyage.mjs';
const key='way03-staging-only';const previous=localStorage.getItem(key);const session=new RiverSession(29,previous?JSON.parse(previous):undefined);
const view=mountRiverVoyage(document.querySelector('#host'),{physics,session,onCheckpoint:s=>localStorage.setItem(key,JSON.stringify(s)),onError:e=>{throw Error(e)}});
window.riverRead=()=>({state:view.snapshot(),draw:view.observation(),saved:JSON.parse(localStorage.getItem(key)||'null'),documentAt:performance.timeOrigin});
</script>`;
const server=http.createServer((req,res)=>{try{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
 if(p==='/'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(html);}
 if(transpiled.has(p)){res.writeHead(200,{'Content-Type':'application/javascript'});return res.end(transpiled.get(p));}
 const f=path.resolve(publicRoot,'.'+p);if(!f.startsWith(publicRoot+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':'application/javascript'});fs.createReadStream(f).pipe(res);
 }catch{res.writeHead(500);res.end();}});
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
(async()=>{
 let browser,page;
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  browser=await chromium.launch({headless:true,args:process.env.MADGER_SOFTWARE_GL==='1'?['--enable-webgl','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[],executablePath:process.env.CHROMIUM_PATH||undefined});
  const context=await browser.newContext({viewport:{width:430,height:920},deviceScaleFactor:1,isMobile:true,hasTouch:true});page=await context.newPage();
  page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text()+' @ '+JSON.stringify(m.location()));});page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,software:process.env.MADGER_SOFTWARE_GL==='1',viewport:{width:430,height:920}};
  await page.goto('http://127.0.0.1:'+server.address().port);const read=()=>page.evaluate(()=>window.riverRead?.());
  await page.waitForFunction(()=>window.riverRead?.().draw.rendered>0,{},{timeout:15000});
  const before=await read();assert.equal(before.state.mode,'paused');assert(before.draw.triangles>0&&before.draw.drawCalls>0);report.before=before;record();
  for(const label of ['RUDDER LEFT','RUDDER RIGHT','THROTTLE','BRAKE','Begin voyage']){const b=await page.getByRole('button',{name:label,exact:true}).boundingBox();assert(b&&b.x>=0&&b.y>=0&&b.x+b.width<=430&&b.y+b.height<=920,label+' outside viewport');}
  await page.screenshot({path:path.join(out,'01-before.png')});
  await page.getByRole('button',{name:'Begin voyage',exact:true}).click();
  const throttle=await page.getByRole('button',{name:'THROTTLE',exact:true}).boundingBox();await page.mouse.move(throttle.x+throttle.width/2,throttle.y+throttle.height/2);await page.mouse.down();
  try{
   report.inputs.push({type:'pointerdown',label:'THROTTLE'});
   await page.waitForFunction(()=>window.riverRead().state.distance>3&&window.riverRead().state.speed>3,null,{timeout:12000});
   const straight=await read();assert.equal(straight.state.mode,'running');
   await page.keyboard.down('ArrowRight');report.inputs.push({type:'keydown',key:'ArrowRight'});
   try{await page.waitForFunction(x=>window.riverRead().state.x>x+.20,straight.state.x,{timeout:4000});}finally{await page.keyboard.up('ArrowRight');}
   report.steer=await read();assert(report.steer.state.heading>0);assert(report.steer.state.distance>straight.state.distance);
  }finally{await page.mouse.up();}
  await page.keyboard.down('ArrowDown');report.inputs.push({type:'keydown',key:'ArrowDown'});
  try{await page.waitForFunction(v=>window.riverRead().state.speed<v-.75,report.steer.state.speed,{timeout:4000});}finally{await page.keyboard.up('ArrowDown');}
  const brake=await read();assert.equal(brake.state.mode,'running');assert(brake.draw.rendered>before.draw.rendered);report.brake=brake;
  await page.getByRole('button',{name:'Pause voyage',exact:true}).click();const paused=await read();assert.equal(paused.state.mode,'paused');assert.deepEqual(paused.saved,paused.state);report.paused=paused;record();
  await page.screenshot({path:path.join(out,'02-paused.png')});
  await page.reload();await page.waitForFunction(()=>window.riverRead?.().draw.rendered>0,null,{timeout:15000});
  const recovered=await read();assert(recovered.documentAt>paused.documentAt);assert.deepEqual(recovered.state,paused.state);assert.deepEqual(recovered.saved,paused.saved);assert(recovered.draw.triangles>0&&recovered.draw.drawCalls>0);report.recovered=recovered;
  await page.getByRole('button',{name:'Resume voyage',exact:true}).click();
  await page.keyboard.down('ArrowUp');report.inputs.push({type:'keydown',key:'ArrowUp'});
  try{await page.waitForFunction(t=>window.riverRead().state.tick>t+60,paused.state.tick,{timeout:8000});}finally{await page.keyboard.up('ArrowUp');}
  await page.getByRole('button',{name:'Pause voyage',exact:true}).click();const resumed=await read();assert(resumed.state.tick>paused.state.tick);assert.deepEqual(resumed.saved,resumed.state);report.resumed=resumed;await page.screenshot({path:path.join(out,'03-resumed.png')});
  assert.deepEqual(report.errors,[]);report.checks=['Actual authored 3D draw at narrow viewport','Real pointer-held throttle and keyboard steering/brake','Exact user-paused durable state after full page reload and manual resume'];report.status='PASS';
 }catch(e){report.failure=String(e.stack||e);if(page){try{report.last=await page.evaluate(()=>window.riverRead?.());await page.screenshot({path:path.join(out,'failure.png'),timeout:5000});}catch{}}process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(r=>server.close(r));record();console.log(JSON.stringify({status:report.status,checks:report.checks,failure:report.failure,errors:report.errors}));}
})();
