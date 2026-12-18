'use strict';
// Source-level staging test only: not an exported Expo app or world acceptance.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const ts=require('typescript'),{chromium}=require('playwright');
const publicRoot=path.resolve(__dirname,'../public'),src=path.resolve(__dirname,'../src/game/expedition');
const out=process.env.MADGER_RIVER_EVIDENCE_DIR;assert(out,'Set a new MADGER_RIVER_EVIDENCE_DIR');fs.mkdirSync(out,{recursive:false});
const analog=process.env.MADGER_RIVER_HELM_TEST==='1',journey=process.env.MADGER_RIVER_HELM_TEST==='journey';
const viewportName=process.env.MADGER_RIVER_VIEWPORT||'430x920';
const viewports={'320x740':{width:320,height:740},'430x920':{width:430,height:920},'480x960':{width:480,height:960}};
assert(Object.hasOwn(viewports,viewportName),'Unsupported MADGER_RIVER_VIEWPORT');
const viewport=viewports[viewportName];
const inside=b=>Boolean(b&&b.x>=0&&b.y>=0&&b.x+b.width<=viewport.width&&b.y+b.height<=viewport.height);
const report={status:'FAIL',scope:'WAY03 staged source-only 3D surface; no exported app, profile binding, docking or Android acceptance',attempts:1,checks:[],inputs:[],errors:[],source:{}};
if(journey)report.scope='Source-level full staged WAY03 journey driven by trusted touch controls and read-only feedback; no exported app, world settlement or Android acceptance';
if(analog)report.scope='Source-level 3D surface: trusted mobile touch proportional helm, actual motion and release, pause/reload; not full docking, Expo or Android acceptance';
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
  const context=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:true,hasTouch:true});page=await context.newPage();
  page.on('pageerror',e=>report.errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text()+' @ '+JSON.stringify(m.location()));});page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version,software:process.env.MADGER_SOFTWARE_GL==='1',viewport};
  await page.goto('http://127.0.0.1:'+server.address().port);const read=()=>page.evaluate(()=>window.riverRead?.());
  await page.waitForFunction(()=>window.riverRead?.().draw.rendered>0,{},{timeout:15000});
  const before=await read();assert.equal(before.state.mode,'paused');assert(before.draw.triangles>0&&before.draw.drawCalls>0);report.before=before;record();
  const controlBoxes=[];
  for(const label of ['RUDDER LEFT','RUDDER RIGHT','THROTTLE','BRAKE','BERTH CREEP (C)','Begin voyage']){
   const locator=page.getByRole('button',{name:label,exact:true}),b=await locator.boundingBox();
   assert(inside(b)&&b.width>=44&&b.height>=44,label+' outside viewport or below 44px touch target');
   assert(await locator.evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),label+' covered at centre');
   controlBoxes.push({label,...b});
  }
  report.controlBoxes=controlBoxes;
  await page.screenshot({path:path.join(out,'01-before.png')});
  await page.getByRole('button',{name:'Begin voyage',exact:true}).click();
  if(journey){
   const helm=page.getByRole('group',{name:'Proportional river helm'}),b=await helm.boundingBox();assert(inside(b)&&b.width>=44&&b.height>=44);
   const cdp=await context.newCDPSession(page);
   const raw=v=>v===0?0:Math.sign(v)*(.08+.92*Math.min(1,Math.abs(v)));
   // Feedback is strictly read-only. Every movement goes through the actual
   // trusted touch pointer path, never session.advance or direct state writes.
   const feedback=()=>page.evaluate(async()=>{const p=await import('/river'),r=window.riverRead();return {...r,channel:p.riverChannel(r.state.distance),bounds:p.WAY03_RIVER};});
   const touch=(type,steer=0,throttle=0)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:b.x+Math.max(1,Math.min(b.width-1,b.width*(.5+.5*raw(steer)))),y:b.y+Math.max(1,Math.min(b.height-1,b.height*(.5-.5*raw(throttle)))),id:1}]});
   const start=Date.now();let commands=0,lastSample=0;report.samples=[];
   await touch('touchStart',0,.8);report.inputs.push('trusted touchStart inside helm, upstream power');
   try{
    await page.waitForFunction(()=>window.riverRead().state.speed>.5,null,{timeout:4000});
    while(Date.now()-start<180000){
     const r=await feedback(),s=r.state,c=r.channel,W=r.bounds;
     if(Date.now()-start-lastSample>=10000){lastSample=Date.now()-start;report.samples.push({elapsedMs:lastSample,state:s,draw:r.draw,commands});record();}
     if(s.mode!=='running'){report.terminal=r;break;}
     const target=s.distance>670?W.berthX:c.centre;
     const stable=s.distance>=W.berthStart&&Math.abs(s.x-W.berthX)<.35&&Math.abs(s.vx)<.2;
     const steer=stable?0:Math.max(-1,Math.min(1,(target-s.x)*.7-s.vx*.35-c.crossCurrent*.22));
     const throttle=s.distance<680?1:s.distance<707?.35:s.distance<712?.18:-1;
     await touch('touchMove',steer,throttle);commands++;
     await page.waitForTimeout(60);
    }
   }finally{await touch('touchEnd');}
   report.commands=commands;report.elapsedMs=Date.now()-start;report.inputs.push('trusted touchMove feedback commands: '+commands,'trusted touchEnd');record();
   const terminal=await read();report.terminal=terminal;assert.equal(terminal.state.mode,'docked');assert.equal(terminal.state.berthTicks,240);assert(terminal.state.hull>0);assert(terminal.state.distance>=710&&terminal.state.distance<=718);assert.deepEqual(terminal.saved,terminal.state);assert(commands>100);
   await page.screenshot({path:path.join(out,'02-docked.png')});
   assert.deepEqual(report.errors,[]);report.checks=['Entire staged channel driven by trusted proportional touch input and read-only feedback','Physical hull survives and exact two-second berth dwell earns terminal docking','Terminal checkpoint matches actual state'];report.status='PASS';return;
  }
  if(analog){
   const helm=page.getByRole('group',{name:'Proportional river helm'}),b=await helm.boundingBox();
   assert(inside(b)&&b.width>=44&&b.height>=44);
   const cdp=await context.newCDPSession(page);
   const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x,y,id:1}]});
   const input=()=>helm.evaluate(e=>({steer:Number(e.dataset.steer),throttle:Number(e.dataset.throttle)}));
   await touch('touchStart',b.x+b.width*.5,b.y+b.height*.23);report.inputs.push('trusted touchStart, fractional power');
   try{
    await page.waitForFunction(()=>window.riverRead().state.speed>2,null,{timeout:10000});
    const power=await read();report.power=power;const first=await input();report.firstInput=first;
    assert.equal(first.steer,0);assert(first.throttle>.4&&first.throttle<.6);assert(power.state.speed<6.3);assert(power.state.distance>0);
    await touch('touchMove',b.x+b.width*.61,b.y+b.height*.23);report.inputs.push('trusted touchMove, fractional starboard rudder');
    await page.waitForFunction(()=>window.riverRead().state.heading>.035,null,{timeout:5000});
    const turn=await read();report.turn=turn;const second=await input();report.secondInput=second;
    assert(second.steer>.1&&second.steer<.25);assert(turn.state.heading<.13);
    await page.screenshot({path:path.join(out,'02-proportional-turn.png')});
    await touch('touchMove',b.x+b.width*.5,b.y+b.height*.9);report.inputs.push('trusted touchMove, proportional brake');
    await page.waitForFunction(v=>window.riverRead().state.speed<v-.65,turn.state.speed,{timeout:5000});
    report.brake=await read();const third=await input();report.thirdInput=third;assert(third.throttle<-.7&&third.throttle>-1);
   }finally{await touch('touchEnd');}
   assert.deepEqual(await input(),{steer:0,throttle:0});report.inputs.push('trusted touchEnd, spring return');
   // A cancelled touch must neutralize both axes as well.
   await touch('touchStart',b.x+b.width*.39,b.y+b.height*.25);assert((await input()).steer<0);
   await touch('touchCancel');assert.deepEqual(await input(),{steer:0,throttle:0});report.inputs.push('trusted touchCancel, spring return');
   // The dedicated creep contact must remain independent of a second helm
   // contact. Verify actual slow propulsion, braking precedence, cancellation
   // and keyboard release, with no direct state mutation or save injection.
   const creepButton=page.getByRole('button',{name:'BERTH CREEP (C)',exact:true}),cb=await creepButton.boundingBox();
   assert(inside(cb)&&cb.width>=44&&cb.height>=44);
   const point=(box,x,y,id)=>({x:box.x+box.width*x,y:box.y+box.height*y,id});
   const creep=point(cb,.5,.5,1),turnPoint=point(b,.8,.5,2),brakePoint=point(b,.5,.9,2);
   const multi=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
   const waitAxes=(steer,throttle)=>page.waitForFunction(([s,t])=>{const h=document.querySelector('[aria-label="Proportional river helm"]');return h&&Math.abs(Number(h.dataset.steer)-s)<.015&&Math.abs(Number(h.dataset.throttle)-t)<.015;},[steer,throttle],{timeout:2000});
   const beforeCreep=await read();
   await multi('touchStart',creep);
   try{
    await waitAxes(0,.055);
    await page.waitForFunction(t=>{const s=window.riverRead().state;return s.mode==='running'&&s.tick>t&&Math.abs(s.speed-.5775)<.04;},beforeCreep.state.tick,{timeout:10000});
    report.creep=await read();
    await multi('touchStart',creep,turnPoint);await waitAxes((.6-.08)/.92,.055);
    report.creepSteering=await input();
    await multi('touchMove',creep,brakePoint);await waitAxes(0,-(.8-.08)/.92);
    report.creepBrake=await input();
   }finally{await multi('touchCancel');}
   await waitAxes(0,0);
   await page.keyboard.down('c');
   try{
    await waitAxes(0,.055);await page.keyboard.down('ArrowRight');
    try{await waitAxes(1,.055);}finally{await page.keyboard.up('ArrowRight');}
    await waitAxes(0,.055);
   }finally{await page.keyboard.up('c');}
   await waitAxes(0,0);
   await multi('touchStart',creep);try{await waitAxes(0,.055);}finally{await multi('touchEnd');}
   await waitAxes(0,0);
   report.inputs.push('trusted two-contact berth creep, independent rudder, brake override, cancellation, keyboard chord and fresh release');
   await page.getByRole('button',{name:'Pause voyage',exact:true}).click();
   const paused=await read();assert.equal(paused.state.mode,'paused');assert.deepEqual(paused.saved,paused.state);report.paused=paused;
   await page.reload();await page.waitForFunction(()=>window.riverRead?.().draw.rendered>0,null,{timeout:15000});
   const recovered=await read();assert.deepEqual(recovered.state,paused.state);assert(recovered.documentAt>paused.documentAt);report.recovered=recovered;
   assert.deepEqual(await input(),{steer:0,throttle:0});
   assert.equal(await creepButton.getAttribute('aria-pressed'),'false');
   await page.screenshot({path:path.join(out,'03-recovered.png')});
   assert.deepEqual(report.errors,[]);report.checks=['Trusted mobile touch proportional power and rudder drive actual continuous physics','Trusted touch brake, release and cancellation return both axes to neutral; dedicated berth creep drives slow physics with independent second-contact rudder, brake override and keyboard release','Exact pause checkpoint survives reload with neutral helm'];report.status='PASS';return;
  }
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
  // Actual browser input against the mounted river surface. The temporary
  // input below belongs to this staging document, not the game or its saves.
  const keyboardHelm=page.getByRole('group',{name:'Proportional river helm'});
  const axes=()=>keyboardHelm.evaluate(e=>({steer:Number(e.dataset.steer),throttle:Number(e.dataset.throttle)}));
  await page.keyboard.down('ArrowUp');await page.keyboard.down('w');
  try{
   assert.deepEqual(await axes(),{steer:0,throttle:1});
   await page.keyboard.up('ArrowUp');assert.deepEqual(await axes(),{steer:0,throttle:1});
   await page.keyboard.down('Control');
   try{await page.keyboard.press('a');assert.deepEqual(await axes(),{steer:0,throttle:0});}
   finally{await page.keyboard.up('Control');}
  }finally{await page.keyboard.up('ArrowUp');await page.keyboard.up('w');}
  await page.evaluate(()=>{const node=document.createElement('input');node.id='river-staging-text';node.setAttribute('aria-label','Staging text input');node.style.cssText='position:fixed;top:4px;left:4px;width:180px;z-index:10000';document.body.append(node);});
  const edit=page.getByRole('textbox',{name:'Staging text input'});
  await page.keyboard.down('ArrowRight');
  try{
   assert.deepEqual(await axes(),{steer:1,throttle:0});
   await edit.click();assert.deepEqual(await axes(),{steer:0,throttle:0});
   await page.keyboard.type('wasd');assert.equal(await edit.inputValue(),'wasd');
   assert.deepEqual(await axes(),{steer:0,throttle:0});
  }finally{await page.keyboard.up('ArrowRight');await edit.evaluate(node=>node.remove());}
  await page.keyboard.down('ArrowLeft');try{assert.deepEqual(await axes(),{steer:-1,throttle:0});}finally{await page.keyboard.up('ArrowLeft');}
  // The real pointer is captured by the actual helm. An untrusted cancellation
  // using that same pointer ID must not override it; physical release must.
  const power=page.getByRole('button',{name:'THROTTLE',exact:true});
  await power.evaluate(node=>node.addEventListener('pointerdown',event=>{if(event.isTrusted)node.dataset.qaPointerId=String(event.pointerId);},{once:true,capture:true}));
  const bounds=await power.boundingBox();assert(bounds);await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);await page.mouse.down();
  try{
   assert.deepEqual(await axes(),{steer:0,throttle:1});
   await power.evaluate(node=>{const id=Number(node.dataset.qaPointerId);if(!Number.isInteger(id)||!node.hasPointerCapture(id))throw Error('No physical throttle capture');
    for(const type of ['pointerup','pointercancel','lostpointercapture','pointermove'])node.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'mouse',buttons:0,bubbles:true}));});
   assert.deepEqual(await axes(),{steer:0,throttle:1});
  }finally{await page.mouse.up();}
  assert.deepEqual(await axes(),{steer:0,throttle:0});
  assert.deepEqual(await axes(),{steer:0,throttle:0});
  report.keyboardIsolation={aliases:true,shortcut:true,editableFocus:true,freshPress:true};
  await page.getByRole('button',{name:'Pause voyage',exact:true}).click();const paused=await read();assert.equal(paused.state.mode,'paused');assert.deepEqual(paused.saved,paused.state);report.paused=paused;record();
  await page.screenshot({path:path.join(out,'02-paused.png')});
  await page.reload();await page.waitForFunction(()=>window.riverRead?.().draw.rendered>0,null,{timeout:15000});
  const recovered=await read();assert(recovered.documentAt>paused.documentAt);assert.deepEqual(recovered.state,paused.state);assert.deepEqual(recovered.saved,paused.saved);assert(recovered.draw.triangles>0&&recovered.draw.drawCalls>0);report.recovered=recovered;
  await page.getByRole('button',{name:'Resume voyage',exact:true}).click();
  await page.keyboard.down('ArrowUp');report.inputs.push({type:'keydown',key:'ArrowUp'});
  try{await page.waitForFunction(t=>window.riverRead().state.tick>t+60,paused.state.tick,{timeout:8000});}finally{await page.keyboard.up('ArrowUp');}
  await page.getByRole('button',{name:'Pause voyage',exact:true}).click();const resumed=await read();assert(resumed.state.tick>paused.state.tick);assert.deepEqual(resumed.saved,resumed.state);report.resumed=resumed;await page.screenshot({path:path.join(out,'03-resumed.png')});
  assert.deepEqual(report.errors,[]);report.checks=['Actual authored 3D draw at narrow viewport','Real pointer-held throttle and keyboard steering/brake','Real physical keyboard aliases, shortcut and text-focus cancellation, and fresh helm input','Exact user-paused durable state after full page reload and manual resume'];report.status='PASS';
 }catch(e){report.failure=String(e.stack||e);if(page){try{report.last=await page.evaluate(()=>window.riverRead?.());await page.screenshot({path:path.join(out,'failure.png'),timeout:5000});}catch{}}process.exitCode=1;}
 finally{if(browser)await browser.close();await new Promise(r=>server.close(r));record();console.log(JSON.stringify({status:report.status,checks:report.checks,failure:report.failure,errors:report.errors}));}
})();
