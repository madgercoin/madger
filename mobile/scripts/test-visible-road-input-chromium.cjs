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
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
