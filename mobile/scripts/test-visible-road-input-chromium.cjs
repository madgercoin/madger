'use strict';
// Real Chromium input regression, independent of game state and CI builds.
// Run with Playwright installed; MADGER_CHROME optionally selects host Chrome.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {installJourneyObserver}=require('./visible-road-input.cjs');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.MADGER_CHROME?{executablePath:process.env.MADGER_CHROME}:{})});
 try{
  for(const order of ['observer-first','game-first','no-cancel']){
   const page=await browser.newPage();
   await page.route('http://madger-input.test/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><button>Focus</button></body></html>'}));
   await page.goto('http://madger-input.test/');
   const installGame=()=>page.evaluate(()=>{window.addEventListener('keydown',e=>{if(e.code==='ArrowUp')e.preventDefault()});});
   if(order==='game-first')await installGame();
   const observer=await installJourneyObserver(page);
   if(order==='observer-first')await installGame();
   await page.getByRole('button').click();
   await page.keyboard.press('ArrowUp');
   let inputs=await observer.evaluate(o=>o.read().inputs);
   assert.equal(inputs.length,2);
   assert.deepEqual(inputs.map(({type,trusted,prevented,repeat,sequence})=>({type,trusted,prevented,repeat,sequence})),[
    {type:'keydown',trusted:true,prevented:order!=='no-cancel',repeat:false,sequence:1},
    {type:'keyup',trusted:true,prevented:false,repeat:false,sequence:2}]);
   assert(inputs[1].at>=inputs[0].at);
   await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',code:'ArrowUp',cancelable:true,bubbles:true})));
   inputs=await observer.evaluate(o=>o.read().inputs);
   assert.equal(inputs.at(-1).trusted,false);
   assert.equal(inputs.at(-1).sequence,3);
   for(let i=0;i<35;i++)await page.keyboard.press('ArrowLeft');
   inputs=await observer.evaluate(o=>o.read().inputs);
   assert.equal(inputs.length,64);assert.equal(inputs[0].sequence,10);assert.equal(inputs.at(-1).sequence,73);
   await observer.evaluate(o=>o.dispose());
   await page.keyboard.press('ArrowUp');
   assert.deepEqual(await observer.evaluate(o=>o.read().inputs),inputs);
   await observer.dispose();await page.close();
   console.log('PASS trusted receipt: '+order+'; synthetic rejection, bounded history, disposal');
  }
  // The actual WAY-04 running hint includes a countdown phrase but is not a countdown.
  const page=await browser.newPage();
  await page.route('http://madger-input.test/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><div id="hint">WAY-04 &#183; CANAL SERVICE ROAD &#183; FOLLOW THE GOLD PATH</div><button aria-label="Pause expedition">Pause</button><div id="banner"></div></body></html>'}));
  await page.goto('http://madger-input.test/');
  const observer=await installJourneyObserver(page);
  assert.equal(await observer.evaluate(o=>o.read().mode),'running');
  for(const caption of ['GO! FOLLOW THE GOLD','FOLLOW THE GOLD']){
   await page.locator('#banner').evaluate((e,t)=>e.textContent=t,caption);
   assert.equal(await observer.evaluate(o=>o.read().mode),'countdown');
   await page.locator('#banner').evaluate(e=>e.textContent='');
   assert.equal(await observer.evaluate(o=>o.read().mode),'running');
  }
  await observer.evaluate(o=>o.dispose());await observer.dispose();await page.close();
  console.log('PASS real Chromium DOM fixture: canal guidance and countdown remain distinct');
  // Count only the HUD selector in a controlled DOM, never instrument the game.
  const cachePage=await browser.newPage();
  await cachePage.route('http://madger-input.test/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><div id="earlier"></div><div id="hud" aria-label="Expedition distance 1 meters"></div><button id="noise">Focus</button><div id="noiseTarget"></div></body></html>'}));
  await cachePage.goto('http://madger-input.test/');
  await cachePage.evaluate(()=>{
   const query=document.querySelector.bind(document);window.hudScans=0;
   document.querySelector=s=>{if(s==='[aria-label^="Expedition distance"]')window.hudScans++;return query(s);};
  });
  const cacheObserver=await installJourneyObserver(cachePage);
  // Actual trusted clicks cause unrelated label, text and subtree updates,
  // as ordinary HUD and pickup rendering does. No full HUD query is needed.
  await cachePage.evaluate(()=>{
   let n=0;window.trustedNoiseClicks=0;
   document.getElementById('noise').addEventListener('click',event=>{
    window.trustedNoiseClicks+=Number(event.isTrusted);
    const target=document.getElementById('noiseTarget');
    target.textContent='score '+ ++n;target.setAttribute('aria-label','Score '+n);
    const span=document.createElement('span');span.textContent='pickup';target.append(span);
   });
  });
  const beforeNoise=await cacheObserver.evaluate(o=>({...o.read(),scans:window.hudScans}));
  for(let i=0;i<20;i++)await cachePage.getByRole('button',{name:'Focus'}).click();
  const afterNoise=await cacheObserver.evaluate(o=>({...o.read(),scans:window.hudScans,clicks:window.trustedNoiseClicks}));
  assert.equal(afterNoise.clicks,20);assert.equal(afterNoise.scans,beforeNoise.scans,'Unrelated mutations scanned the entire HUD document');
  assert.equal(afterNoise.hudAt,beforeNoise.hudAt);assert.equal(afterNoise.hudVersion,beforeNoise.hudVersion);
  const cacheProof=await cacheObserver.evaluate(async o=>{
   const check=(ok,message)=>{if(!ok)throw Error(message);};
   const frames=async n=>{for(let i=0;i<n;i++)await new Promise(requestAnimationFrame);};
   await frames(3);const first=o.read(),start=window.hudScans;
   await frames(12);const idle=o.read(),idleScans=window.hudScans-start;
   check(idle.hudVersion===first.hudVersion&&idle.hudAt===first.hudAt,'Idle frame refreshed HUD');
   const node=document.getElementById('hud');
   node.setAttribute('aria-label','Expedition distance 12 meters');const changed=o.read();
   check(changed.hudLabel==='Expedition distance 12 meters'&&changed.hudVersion===first.hudVersion+1,'Same-task label change missed');
   const earlier=document.getElementById('earlier');earlier.setAttribute('aria-label','Expedition distance 5 meters');
   check(o.read().hudLabel==='Expedition distance 5 meters','Earlier candidate missed');
   earlier.remove();check(o.read().hudLabel===changed.hudLabel,'Removal missed');
   node.setAttribute('aria-label','Other');check(o.read().hudLabel==='','Last HUD removal missed');
   await frames(3);o.read();const absent=window.hudScans;
   await frames(12);o.read();const absentIdleScans=window.hudScans-absent;
   const noise=document.getElementById('noiseTarget');
   noise.innerHTML='<section><div aria-label="Expedition distance 4 meters"></div></section>';
   check(o.read().hudLabel==='Expedition distance 4 meters','Nested inserted HUD missed');
   node.setAttribute('aria-label','Expedition distance 5 meters');
   check(o.read().hudLabel==='Expedition distance 5 meters','Earlier candidate restoration missed');
   document.body.append(node);
   check(o.read().hudLabel==='Expedition distance 4 meters','Moving the current HUD after another candidate missed');
   noise.remove();check(o.read().hudLabel==='Expedition distance 5 meters','Nested HUD removal missed');
   const body=document.createElement('body');body.innerHTML='<div aria-label="Expedition distance 99 meters"></div>';document.body.replaceWith(body);
   check(o.read().hudLabel==='Expedition distance 99 meters','Body replacement missed');
   body.firstElementChild.setAttribute('aria-label','Expedition distance 100 meters');await Promise.resolve();
   check(o.read().hudLabel==='Expedition distance 100 meters','Delivered mutation missed');
   window.madgerForestDiagnostics={drawCalls:1};await frames(2);const draw=o.read();await frames(2);
   const unchanged=o.read();check(unchanged.drawAt===draw.drawAt&&unchanged.drawFrames===draw.drawFrames,'Unchanged graphics refreshed draw age');
   o.dispose();body.firstElementChild.setAttribute('aria-label','Expedition distance 101 meters');
   check(o.read().hudLabel==='Expedition distance 101 meters','Disposed direct read changed');
   return {idleScans,absentIdleScans};
  });
  // Allow an isolated unrelated DOM invalidation, but not a scan each frame.
  assert(cacheProof.idleScans<=2&&cacheProof.absentIdleScans<=2,JSON.stringify(cacheProof));
  await cacheObserver.dispose();await cachePage.close();
  console.log('PASS HUD selector caching and mutation invalidation',cacheProof);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
