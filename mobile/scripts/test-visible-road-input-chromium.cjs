'use strict';
// Real Chromium input regression, independent of game state and CI builds.
// Run with Playwright installed; MADGER_CHROME optionally selects host Chrome.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {installJourneyObserver}=require('./visible-road-input.cjs');
const {readWay02Page}=require('./way02-journey-browser.cjs');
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
  for(const caption of ['GO! FOLLOW THE GOLD','FOLLOW THE GOLD','SAVING DEPARTURE']){
   await page.locator('#banner').evaluate((e,t)=>e.textContent=t,caption);
   assert.equal(await observer.evaluate(o=>o.read().mode),'countdown');
   await page.locator('#banner').evaluate(e=>e.textContent='');
   assert.equal(await observer.evaluate(o=>o.read().mode),'running');
  }
  // These are the actual two pause headings and the disabled duplicate HUD
  // Resume control. A pending checkpoint must never be identified as running.
  for(const title of ['Expedition paused.','Your run is safe.']){
   await page.locator('#banner').evaluate((e,t)=>e.textContent=t,title);
   await page.getByRole('button',{name:'Pause expedition'}).evaluate(e=>{e.setAttribute('aria-label','Resume expedition');e.setAttribute('aria-disabled','true');});
   const paused=await observer.evaluate(o=>o.read());
   assert.equal(paused.mode,'paused');assert.equal(paused.buttons.find(b=>b.label==='Resume expedition').enabled,false);
   await page.getByRole('button',{name:'Resume expedition'}).evaluate(e=>{e.setAttribute('aria-label','Pause expedition');e.removeAttribute('aria-disabled');});
   await page.locator('#banner').evaluate(e=>e.textContent='');
   assert.equal(await observer.evaluate(o=>o.read().mode),'running');
  }
  // The running engine can be behind a durable choice/support barrier.
  // The actual global error title uses lower-case "save".
  for(const [caption,expected,error] of [['Saving your choice…','saving',false],['Saving companion support…','saving',false],['Expedition save needs attention.','running',true],['Save needs attention.','running',true],['Saving your choice… then onward','running',false],['','running',false]]){
   await page.locator('#banner').evaluate((e,t)=>e.textContent=t,caption);
   const observed=await observer.evaluate(o=>o.read());
   assert.equal(observed.mode,expected);assert.equal(observed.error,error);
  }
  await observer.evaluate(o=>o.dispose());await observer.dispose();await page.close();
  console.log('PASS real Chromium DOM fixture: canal guidance, pending departure, choice/support saves, global recovery error and both paused states remain distinct');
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
   window.madgerForestDiagnostics={submittedAt:performance.now(),runId:'cache-fixture',drawCalls:1};await frames(2);const draw=o.read();await frames(2);
   const unchanged=o.read();check(unchanged.drawAt===draw.drawAt&&unchanged.drawFrames===draw.drawFrames,'Unchanged graphics refreshed draw age');
   o.dispose();body.firstElementChild.setAttribute('aria-label','Expedition distance 101 meters');
   check(o.read().hudLabel==='Expedition distance 101 meters','Disposed direct read changed');
   return {idleScans,absentIdleScans};
  });
  // Allow an isolated unrelated DOM invalidation, but not a scan each frame.
  assert(cacheProof.idleScans<=2&&cacheProof.absentIdleScans<=2,JSON.stringify(cacheProof));
  await cacheObserver.dispose();await cachePage.close();
  console.log('PASS HUD selector caching and mutation invalidation',cacheProof);

  // Producer-timed diagnostics: a late observer cannot rejuvenate an old
  // submission or borrow geometry from another run. Synthetic isolated DOM
  // fixture only; this does not write a game profile or claim a gameplay pass.
  const drawPage=await browser.newPage();
  await drawPage.route('http://madger-draw-fixture.test/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><button aria-label="Pause expedition">Pause</button></body></html>'}));
  await drawPage.goto('http://madger-draw-fixture.test/');
  const submitted=await drawPage.evaluate(()=>{
   localStorage.setItem('madger-expedition-3d-v1',JSON.stringify({checkpoint:{id:'fixture-run'}}));
   window.madgerForestDiagnostics={submittedAt:performance.now(),runId:'fixture-run',drawCalls:2,triangles:3};
   return window.madgerForestDiagnostics.submittedAt;
  });
  await drawPage.waitForFunction(at=>performance.now()-at>2000,submitted,{timeout:5000});
  const drawObserver=await installJourneyObserver(drawPage);
  let receipt=await drawObserver.evaluate(o=>o.read());
  assert.equal(receipt.drawAt,submitted);assert(receipt.at-receipt.drawAt>2000,'Late install refreshed stale geometry');
  await drawPage.evaluate(()=>{window.madgerForestDiagnostics={submittedAt:performance.now(),runId:'different-run',drawCalls:2,triangles:3};});
  assert.equal((await drawObserver.evaluate(o=>o.read())).graphics,null);
  for(const invalid of ['missing','future','negative']){
   await drawPage.evaluate(kind=>{window.madgerForestDiagnostics={runId:'fixture-run',drawCalls:2,triangles:3,...(kind==='missing'?{}:{submittedAt:kind==='future'?performance.now()+10000:-1})};},invalid);
   receipt=await drawObserver.evaluate(o=>o.read());assert.equal(receipt.drawAt,null);assert.equal(receipt.graphics,null);
  }
  const fresh=await drawPage.evaluate(()=>{window.madgerForestDiagnostics={submittedAt:performance.now(),runId:'fixture-run',drawCalls:2,triangles:3};return window.madgerForestDiagnostics.submittedAt;});
  receipt=await drawObserver.evaluate(o=>o.read());assert.equal(receipt.drawAt,fresh);assert.equal(receipt.graphics.drawCalls,2);
  await drawPage.evaluate(()=>{delete window.madgerForestDiagnostics;});
  receipt=await drawObserver.evaluate(o=>o.read());assert.equal(receipt.drawAt,null);assert.equal(receipt.graphics,null);
  // Actual trusted click and real canvas callback in an isolated DOM fixture.
  // Reproduce CI Build47's draw-before-deferred-HUD order; no gameplay or
  // checkpoint is fabricated outside this fixture.
  await drawPage.addScriptTag({content:readWay02Page.toString()+';window.readWay02Page=readWay02Page;'});
  await drawPage.evaluate(()=>{
   document.body.innerHTML='<button aria-label="Resume expedition">Resume</button><div id="resume-hud" aria-label="Expedition distance 384 meters; lane 0; running; route main"></div><div aria-label="Current expedition score 0"></div><canvas width="32" height="32"></canvas>';
   const hud=document.querySelector('#resume-hud'),ctx=document.querySelector('canvas').getContext('2d');let frame=2;
   window.fixtureDraw=(mode,distance)=>{ctx.fillStyle=frame%2?'red':'green';ctx.fillRect(0,0,32,32);const submittedAt=performance.now();
    window.madgerForestDiagnostics={runId:'fixture-run',submittedAt,route:'main',drawCalls:1,triangles:2};
    window.madgerRenderedExpedition={runId:'fixture-run',mode,distance_m:distance,frameAt:performance.now(),renderedFrames:++frame,contextGeneration:1};};
   window.fixtureDraw('paused',384);
   document.querySelector('button').addEventListener('click',e=>{window.fixtureTrusted=e.isTrusted;window.fixtureClickAt=performance.now();window.fixtureDraw('running',385);
    setTimeout(()=>{hud.setAttribute('aria-label','Expedition distance 385 meters; lane 0; running; route main');window.fixtureHudCommitted=true;},30);});
  });
  await drawObserver.evaluate(o=>o.read());
  await drawPage.getByRole('button',{name:'Resume expedition',exact:true}).click();
  await drawPage.waitForFunction(()=>window.fixtureHudCommitted===true,null,{timeout:2000});
  const phase=await drawObserver.evaluate(async o=>{
   const before=window.readWay02Page(o,{id:'WAY-02'});
   requestAnimationFrame(()=>window.fixtureDraw('running',385));
   const after=await window.readWay02Page(o,{id:'WAY-02',afterFrame:true});
   const idle=await window.readWay02Page(o,{id:'WAY-02',afterFrame:true});
   return {trusted:window.fixtureTrusted,clickAt:window.fixtureClickAt,before,after,idle};
  });
  assert(phase.trusted&&phase.before.hudAt>phase.before.draw.frameAt,'Fixture did not reproduce the observed draw/HUD order');
  assert(phase.after.hudAt>phase.clickAt&&phase.after.draw.frameAt>=phase.after.hudAt&&phase.after.draw.renderedFrames>phase.before.draw.renderedFrames);
  assert(phase.after.at-phase.clickAt<=2000,'Fixture exceeded the existing resume budget');
  assert.equal(phase.after.runId,'fixture-run');assert.equal(phase.after.draw.runId,'fixture-run');
  assert.deepEqual(phase.idle.draw,phase.after.draw);assert.equal(phase.idle.hudAt,phase.after.hudAt);assert.equal(phase.idle.drawAt,phase.after.drawAt);
  console.log('PASS trusted resume fixture: frame-aligned read, original HUD mutation time, unchanged producer receipt');
  await drawObserver.evaluate(o=>o.dispose());await drawObserver.dispose();await drawPage.close();
  console.log('PASS producer-timed draw freshness, run isolation and invalid/removed receipt rejection');

  // Real keyboard contacts on the shared settlement input state. This is
  // isolated DOM input evidence, not a mounted 3D settlement acceptance.
  const keyboardPage=await browser.newPage();
  await keyboardPage.setContent('<button id="world">World</button><div id="edit" contenteditable="true">notes</div><div id="slider" role="slider" tabindex="0">slider</div><div id="textbox" role="textbox" tabindex="0">text</div><div id="combobox" role="combobox" tabindex="0">combo</div><div id="spinbutton" role="spinbutton" tabindex="0">spin</div>');
  const {createSettlementKeyboardState}=await import('../public/blackroot/hub-layout.mjs');
  await keyboardPage.addScriptTag({content:createSettlementKeyboardState.toString()+';window.createSettlementKeyboardState=createSettlementKeyboardState;'});
  await keyboardPage.evaluate(()=>{
   const keys=window.createSettlementKeyboardState();let actions=0,locked=false,consume=false;const events=[];
   window.addEventListener('keydown',e=>{if(consume)e.preventDefault();},true);
   window.keyboardConsume=value=>{consume=value;};
   window.addEventListener('keydown',e=>keys.press(e,()=>locked,()=>actions++));
   window.addEventListener('keyup',e=>keys.release(e));window.addEventListener('focusin',e=>keys.focus(e));
   window.addEventListener('keydown',e=>events.push({trusted:e.isTrusted,prevented:e.defaultPrevented}));
   window.keyboardProof=()=>({keys:['w','shift','e','a','arrowup'].filter(k=>keys.has(k)),actions,events});
   window.keyboardLock=value=>{locked=value;keys.clear();};
  });
  const keyboard=keyboardPage.keyboard,proofKeys=()=>keyboardPage.evaluate(()=>window.keyboardProof());
  await keyboardPage.locator('#world').click();
  await keyboard.down('ShiftLeft');await keyboard.down('ShiftRight');await keyboard.up('ShiftLeft');
  assert.deepEqual((await proofKeys()).keys,['shift']);await keyboard.up('ShiftRight');assert.deepEqual((await proofKeys()).keys,[]);
  await keyboard.down('w');assert.deepEqual((await proofKeys()).keys,['w']);await keyboard.down('Control');
  assert.deepEqual((await proofKeys()).keys,[]);await keyboard.press('e');assert.equal((await proofKeys()).actions,0);assert.equal((await proofKeys()).events.at(-1).prevented,false);
  await keyboard.press('a');assert.equal((await proofKeys()).events.at(-1).prevented,false);await keyboard.up('Control');await keyboard.up('w');
  await keyboard.press('e');assert.equal((await proofKeys()).actions,1);
  await keyboard.down('w');await keyboardPage.locator('#edit').click();assert.deepEqual((await proofKeys()).keys,[]);
  await keyboard.press('e');assert.equal((await proofKeys()).actions,1);assert.equal((await proofKeys()).events.at(-1).prevented,false);assert.equal((await keyboardPage.locator('#edit').innerText()).length,6);await keyboard.up('w');
  await keyboardPage.locator('#world').click();await keyboard.down('ArrowUp');assert.deepEqual((await proofKeys()).keys,['arrowup']);
  await keyboardPage.evaluate(()=>window.keyboardLock(true));await keyboard.down('ArrowUp');assert.deepEqual((await proofKeys()).keys,[]);
  await keyboardPage.evaluate(()=>window.keyboardLock(false));await keyboard.down('ArrowUp');assert.deepEqual((await proofKeys()).keys,[]);
  await keyboard.up('ArrowUp');await keyboard.down('ArrowUp');assert.deepEqual((await proofKeys()).keys,['arrowup']);await keyboard.up('ArrowUp');
  assert.deepEqual((await proofKeys()).keys,[]);assert((await proofKeys()).events.every(e=>e.trusted));
  // Same physical identity must not allow synthetic release or interaction.
  await keyboard.down('w');
  await keyboardPage.evaluate(()=>{window.dispatchEvent(new KeyboardEvent('keyup',{key:'w',code:'KeyW'}));window.dispatchEvent(new KeyboardEvent('keydown',{key:'e',code:'KeyE',cancelable:true}));});
  assert.deepEqual((await proofKeys()).keys,['w']);assert.equal((await proofKeys()).actions,1);await keyboard.up('w');
  for(const role of ['slider','textbox','combobox','spinbutton']){
   await keyboardPage.locator('#world').focus();await keyboard.down('w');await keyboardPage.locator('#'+role).focus();
   assert.deepEqual((await proofKeys()).keys,[]);await keyboard.press('e');assert.equal((await proofKeys()).actions,1);assert.equal((await proofKeys()).events.at(-1).prevented,false);await keyboard.up('w');
  }
  await keyboardPage.locator('#world').focus();await keyboard.down('w');
  await keyboardPage.evaluate(()=>window.keyboardConsume(true));await keyboard.press('e');
  assert.deepEqual((await proofKeys()).keys,[]);assert.equal((await proofKeys()).actions,1);
  await keyboardPage.evaluate(()=>window.keyboardConsume(false));await keyboard.up('w');await keyboard.press('e');assert.equal((await proofKeys()).actions,2);
  // Tabbing between ordinary buttons must retire held walking input, not just
  // focus in an editable control. Native focus traversal must remain unconsumed.
  await keyboardPage.locator('#world').evaluate(e=>{
   e.insertAdjacentHTML('beforebegin','<button id="prev">Previous</button>');
   e.insertAdjacentHTML('afterend','<button id="next">Next</button>');
  });
  for(const viewport of [{width:320,height:740},{width:480,height:960}]){
   await keyboardPage.setViewportSize(viewport);
   for(const direction of ['Tab','Shift+Tab']){
    for(const movement of ['w','ArrowUp','a']){
     const heldKey=movement.toLowerCase();
     await keyboardPage.locator('#world').focus();await keyboard.down(movement);
     assert.deepEqual((await proofKeys()).keys,[heldKey]);
     await keyboard.press(direction);
     assert.equal(await keyboardPage.evaluate(()=>document.activeElement.id),direction==='Tab'?'next':'prev');
     let tabProof=await proofKeys();assert.deepEqual(tabProof.keys,[]);
     assert.equal(tabProof.events.at(-1).trusted,true);assert.equal(tabProof.events.at(-1).prevented,false);
     assert.equal(tabProof.actions,2);
     await keyboard.down(movement);assert.deepEqual((await proofKeys()).keys,[]);
     await keyboard.up(movement);await keyboard.down(movement);
     assert.deepEqual((await proofKeys()).keys,[heldKey]);await keyboard.up(movement);
     assert.deepEqual((await proofKeys()).keys,[]);
    }
   }
  }
  console.log('PASS physical Tab and Shift+Tab focus traversal, held movement retirement and fresh reentry');
  await keyboardPage.close();
  console.log('PASS physical settlement keyboard: independent Shift contacts, shortcut/text isolation, fresh press recovery');


  // Actual production road keyboard registration with trusted DOM input.
  // This fixture covers the event boundary, not mounted 3D gameplay.
  const roadPage=await browser.newPage();
  await roadPage.setContent('<button id="road">Road</button><button id="action" onclick="window.activated=(window.activated||0)+1">Action</button><input id="input"><textarea id="notes"></textarea><select id="choice"><option>a</option><option>b</option></select><div id="edit" contenteditable="true">notes</div><div id="slider" role="slider" tabindex="0">slider</div>');
  const roadTs=require('typescript'),roadFs=require('node:fs'),roadPath=require('node:path');
  const roadSource=roadTs.createSourceFile('expedition.tsx',roadFs.readFileSync(roadPath.join(__dirname,'../src/app/expedition.tsx'),'utf8'),roadTs.ScriptTarget.Latest,true,roadTs.ScriptKind.TSX);
  const roadHelper=roadSource.statements.find(n=>roadTs.isFunctionDeclaration(n)&&n.name?.text==='roadKeyboardCommand');
  const roadScreen=roadSource.statements.find(n=>roadTs.isFunctionDeclaration(n)&&n.name?.text==='ExpeditionScreen');
  const roadEffect=roadScreen?.body.statements.find(n=>roadTs.isExpressionStatement(n)&&n.getText(roadSource).includes("window.addEventListener('keydown',onKey)"));
  assert(roadHelper&&roadEffect);
  const roadHarness=[
   "const Platform={OS:'web'},runRef={current:{mode:'running'}},actions=[],receipts=[];let caravanActive=false,riverActive=false,hubOpen=false,latchfordOpen=false,reedbankOpen=false,millmereOpen=false,worldMap=false,journal=false,crew=false,shop=false;",
   "const command=a=>actions.push(a),useEffect=fn=>fn();",
   roadHelper.getText(roadSource),roadEffect.getText(roadSource),
   "window.addEventListener('keydown',e=>receipts.push({trusted:e.isTrusted,prevented:e.defaultPrevented,repeat:e.repeat}));window.roadProof=()=>({actions:[...actions],last:receipts.at(-1)});window.roadMode=m=>runRef.current.mode=m;window.roadOwner=v=>{caravanActive=v==='caravanActive';riverActive=v==='riverActive';hubOpen=v==='hubOpen';latchfordOpen=v==='latchfordOpen';reedbankOpen=v==='reedbankOpen';millmereOpen=v==='millmereOpen';worldMap=v==='worldMap';journal=v==='journal';crew=v==='crew';shop=v==='shop';};"
  ].join('\n');
  await roadPage.addScriptTag({content:roadTs.transpileModule(roadHarness,{compilerOptions:{target:roadTs.ScriptTarget.ES2022}}).outputText});
  const roadProof=()=>roadPage.evaluate(()=>window.roadProof()),roadKey=roadPage.keyboard;
  const roadPress=async(key,actions,prevented)=>{
   const before=await roadProof();await roadKey.press(key);const after=await roadProof();
   assert.deepEqual(after.actions.slice(before.actions.length),actions);assert.equal(after.last.trusted,true);assert.equal(after.last.prevented,prevented);
  };
  await roadPage.locator('body').click({position:{x:700,y:300}});
  for(const mode of ['running','countdown','paused']){
   await roadPage.evaluate(m=>window.roadMode(m),mode);
   for(const [key,action]of Object.entries({ArrowLeft:'left',a:'left',ArrowRight:'right',d:'right',ArrowUp:'jump',w:'jump',Space:'jump',ArrowDown:'burrow',s:'burrow',b:'burst',p:'pause',Escape:'pause'}))await roadPress(key,[action],true);
  }
  await roadPage.evaluate(()=>window.roadMode('running'));
  for(const key of ['Control+a','Control+w','Alt+ArrowLeft','Meta+p','Control+Space'])await roadPress(key,[],false);
  for(const id of ['input','notes','choice','edit','slider']){
   await roadPage.locator('#'+id).focus();
   for(const key of ['a','w','ArrowDown','Space'])await roadPress(key,[],false);
  }
  await roadPage.locator('#action').focus();await roadPress('Space',[],false);assert.equal(await roadPage.evaluate(()=>window.activated),1);
  await roadPage.locator('body').click({position:{x:700,y:300}});
  for(const owner of ['caravanActive','riverActive','hubOpen','latchfordOpen','reedbankOpen','millmereOpen','worldMap','journal','crew','shop']){
   await roadPage.evaluate(v=>window.roadOwner(v),owner);await roadPress('ArrowUp',[],false);await roadPress('Escape',[],false);
  }
  await roadPage.evaluate(()=>window.roadOwner(null));await roadPress('ArrowUp',['jump'],true);
  const beforeRepeat=await roadProof();await roadKey.down('ArrowUp');await roadKey.down('ArrowUp');await roadKey.up('ArrowUp');
  const afterRepeat=await roadProof();assert.deepEqual(afterRepeat.actions.slice(beforeRepeat.actions.length),['jump']);assert.equal(afterRepeat.last.repeat,true);
  await roadPage.evaluate(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',code:'ArrowUp',bubbles:true,cancelable:true})));
  const synthetic=await roadProof();assert.deepEqual(synthetic.actions,afterRepeat.actions);assert.equal(synthetic.last.trusted,false);assert.equal(synthetic.last.prevented,false);
  await roadPage.close();console.log('PASS real road keyboard input: all commands, shortcuts, editor/assistive controls, other world surfaces and fresh reentry');

  // Trusted mouse and two-contact input on the production pointer binder.
  // This is a DOM fixture, not application or renderer acceptance.
  const controlsPage=await browser.newPage({viewport:{width:480,height:400},hasTouch:true});
  await controlsPage.setContent('<style>body{margin:0;touch-action:none}div{position:absolute;touch-action:none;top:20px;width:180px;height:180px}#joy{left:20px}#camera{left:240px}</style><div id="joy"></div><div id="camera"></div>');
  const {bindSettlementPointer}=await import('../public/blackroot/hub-layout.mjs');
  await controlsPage.addScriptTag({content:bindSettlementPointer.toString()+';window.bindSettlementPointer=bindSettlementPointer;'});
  await controlsPage.evaluate(()=>{
   const p=window.pointerProof={blocked:false,joy:{start:0,move:0,end:0},camera:{start:0,move:0,end:0},errors:[]};
   window.addEventListener('error',e=>p.errors.push(e.message));
   for(const key of ['joy','camera']){
    const element=document.getElementById(key),data=p[key];
    window.bindSettlementPointer((t,n,f)=>t.addEventListener(n,f),element,{
     blocked:()=>p.blocked,start:e=>{data.start++;data.id=e.pointerId;data.trusted=e.isTrusted;data.x=e.clientX;},
     move:e=>{data.move++;data.x=e.clientX;},end:()=>{data.end++;data.x=null;}
    });
   }
   const e=document.getElementById('joy'),real=e.setPointerCapture.bind(e);
   e.setPointerCapture=id=>{e.setPointerCapture=real;throw new DOMException('expired','NotFoundError');};
  });
  const proof=()=>controlsPage.evaluate(()=>window.pointerProof);
  await controlsPage.mouse.move(60,60);await controlsPage.mouse.down();await controlsPage.mouse.move(450,300);await controlsPage.mouse.up();
  await controlsPage.mouse.move(80,80);await controlsPage.mouse.down();await controlsPage.mouse.move(100,80);await controlsPage.mouse.up();
  let result=await proof();assert.equal(result.joy.start,1);assert.equal(result.joy.move,1);assert.equal(result.joy.end,1);assert.equal(result.joy.trusted,true);assert.deepEqual(result.errors,[]);
  const cdp=await controlsPage.context().newCDPSession(controlsPage);
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([id,x,y])=>({id,x,y}))});
  await touch('touchStart',[[1,65,65]]);await touch('touchStart',[[1,65,65],[2,285,65]]);await touch('touchMove',[[1,115,65],[2,330,75]]);
  await controlsPage.waitForFunction(()=>window.pointerProof.joy.x===115&&window.pointerProof.camera.x===330,null,{timeout:3000});
  result=await proof();assert.equal(result.joy.start,2);assert.equal(result.camera.start,1);assert.equal(result.joy.trusted,true);assert.equal(result.camera.trusted,true);
  // Same-id synthetic pointer events must not move or cancel either real contact.
  const beforeSynthetic=await proof();
  await controlsPage.evaluate(()=>{for(const key of ['joy','camera']){const d=window.pointerProof[key],e=document.getElementById(key);for(const type of ['pointermove','pointercancel','lostpointercapture','pointerup'])e.dispatchEvent(new PointerEvent(type,{pointerId:d.id,pointerType:'touch',clientX:10,buttons:1}));}});
  assert.deepEqual(await proof(),beforeSynthetic);
  // Deliberately injected unrelated cancel/loss (not counted as trusted input).
  await controlsPage.evaluate(()=>{const p=window.pointerProof,e=document.getElementById('joy');for(const name of ['pointercancel','lostpointercapture'])e.dispatchEvent(new PointerEvent(name,{pointerId:p.camera.id}));});
  result=await proof();assert.equal(result.joy.end,1);assert.equal(result.camera.end,0);
  await touch('touchMove',[[1,145,65],[2,360,75]]);
  await controlsPage.waitForFunction(()=>window.pointerProof.joy.x===145&&window.pointerProof.camera.x===360,null,{timeout:3000});
  await controlsPage.evaluate(()=>{window.pointerProof.blocked=true;});
  await touch('touchMove',[[1,175,65],[2,390,75]]);
  await controlsPage.waitForFunction(()=>window.pointerProof.joy.end===2&&window.pointerProof.camera.end===1,null,{timeout:3000});
  result=await proof();assert.equal(result.joy.x,null);assert.equal(result.camera.x,null);
  await touch('touchEnd',[]);await controlsPage.evaluate(()=>{window.pointerProof.blocked=false;});
  await touch('touchStart',[[3,75,75]]);await touch('touchMove',[[3,105,75]]);
  await controlsPage.waitForFunction(()=>window.pointerProof.joy.x===105,null,{timeout:3000});await touch('touchEnd',[]);
  await controlsPage.waitForFunction(()=>window.pointerProof.joy.end===3,null,{timeout:3000});
  result=await proof();assert.equal(result.joy.start,3);assert.deepEqual(result.errors,[]);
  // A mouse release can be a pointermove while another button remains held.
  // Check immediately before releasing the other button, not only at pointerup.
  await controlsPage.evaluate(()=>document.addEventListener('contextmenu',e=>e.preventDefault()));
  const mouseBase=(await proof()).joy;
  await controlsPage.mouse.move(65,65);await controlsPage.mouse.down({button:'right'});
  await controlsPage.mouse.move(100,80);await controlsPage.mouse.up({button:'right'});
  assert.deepEqual((await proof()).joy,mouseBase,'secondary mouse button started settlement input');
  await controlsPage.mouse.move(65,65);await controlsPage.mouse.down({button:'left'});
  await controlsPage.mouse.move(100,80);await controlsPage.mouse.down({button:'right'});
  await controlsPage.mouse.up({button:'left'});
  const released=(await proof()).joy;
  assert.equal(released.start,mouseBase.start+1);assert.equal(released.end,mouseBase.end+1);assert.equal(released.x,null);
  assert.equal(released.trusted,true);
  await controlsPage.mouse.move(130,90);await controlsPage.mouse.up({button:'right'});
  assert.deepEqual((await proof()).joy,released,'secondary button continued input after primary release');
  await controlsPage.mouse.move(65,65);await controlsPage.mouse.down();await controlsPage.mouse.move(100,80);await controlsPage.mouse.up();
  result=await proof();assert.equal(result.joy.start,released.start+1);assert.equal(result.joy.end,released.end+1);assert.equal(result.joy.trusted,true);assert.deepEqual(result.errors,[]);
  console.log('PASS trusted settlement mouse: secondary inert, primary chord release, fresh drag recovery');
  await cdp.detach();await controlsPage.close();
  console.log('PASS trusted mouse and two-contact settlement control fixture: capture recovery, independent ownership, save block and resume');

  // Real simultaneous walking and camera pinch contacts. Load the actual
  // module (including its private pinch helper), not a replacement gesture.
  {
   const fs=require('node:fs'),source=fs.readFileSync(require('node:path').join(__dirname,'../public/blackroot/hub-layout.mjs'),'utf8');
   const page=await browser.newPage({viewport:{width:480,height:400},hasTouch:true});
   await page.setContent('<style>body{margin:0;touch-action:none}div{position:absolute;touch-action:none;top:10px;height:370px}#joy{left:0;width:140px}#cam{left:150px;width:330px}</style><div id="joy"></div><div id="cam"></div>');
   await page.addScriptTag({type:'module',content:source+'\nwindow.bindSettlementPointer=bindSettlementPointer;'});
   await page.waitForFunction(()=>typeof window.bindSettlementPointer==='function',null,{timeout:3000});
   await page.evaluate(()=>{
    const p=window.cameraProof={blocked:false,joy:[],orbit:[],pinch:[],ends:0,errors:[]};
    window.addEventListener('error',e=>p.errors.push(e.message));
    const listen=(t,n,f)=>t.addEventListener(n,f),record=e=>[e.clientX,e.clientY,e.isTrusted];
    window.bindSettlementPointer(listen,document.getElementById('joy'),{blocked:()=>p.blocked,start:e=>p.joy.push(['start',...record(e)]),move:e=>p.joy.push(['move',...record(e)]),end:()=>p.joy.push(['end'])});
    window.bindSettlementPointer(listen,document.getElementById('cam'),{blocked:()=>p.blocked,start:e=>p.orbit.push(['start',...record(e)]),move:e=>p.orbit.push(['move',...record(e)]),end:()=>p.ends++,pinch:(ratio,baseline)=>p.pinch.push([ratio,baseline])});
   });
   const cdp=await page.context().newCDPSession(page),touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([id,x,y])=>({id,x,y}))});
   const proof=()=>page.evaluate(()=>window.cameraProof),near=(a,b)=>Math.abs(a-b)<.02;
   const wait=fn=>page.waitForFunction(fn,null,{timeout:3000});
   await touch('touchStart',[[1,60,60]]);
   await touch('touchStart',[[1,60,60],[2,230,100]]);
   await touch('touchStart',[[1,60,60],[2,230,100],[3,330,100]]);
   await wait(()=>window.cameraProof.pinch.length===1);
   let p=await proof();assert.deepEqual(p.pinch,[[1,true]]);assert.deepEqual(p.orbit,[['start',230,100,true]]);
   await touch('touchMove',[[1,85,80],[2,200,100],[3,360,100]]);
   await wait(()=>window.cameraProof.pinch.length>=3&&window.cameraProof.joy.at(-1)[1]===85);
   p=await proof();assert(near(p.pinch.at(-1)[0],.625));assert.equal(p.orbit.length,1);
   // Translation at fixed separation does not introduce lasting zoom drift.
   await touch('touchMove',[[1,95,90],[2,220,130],[3,380,130]]);
   await wait(()=>window.cameraProof.joy.at(-1)[1]===95&&window.cameraProof.pinch.length>=5);
   p=await proof();assert(near(p.pinch.at(-1)[0],.625));assert.equal(p.orbit.length,1);
   // Returning to the original separation returns to the original zoom.
   await touch('touchMove',[[1,95,90],[2,250,130],[3,350,130]]);
   await wait(()=>window.cameraProof.pinch.length>=7);
   p=await proof();assert(near(p.pinch.at(-1)[0],1));
   // A third camera finger cannot steal either of the two camera contacts.
   await touch('touchStart',[[1,95,90],[2,250,130],[3,350,130],[4,420,210]]);
   const beforeThird=await proof();
   await touch('touchMove',[[1,95,90],[2,250,130],[3,350,130],[4,450,220]]);
   assert.deepEqual(await proof(),beforeThird);
   // CDP touchEnd points identify released contacts, not remaining contacts.
   // The remaining camera contact rebases; joystick ownership stays intact.
   await touch('touchEnd',[[4,450,220]]);
   await touch('touchEnd',[[3,350,130]]);
   await wait(()=>window.cameraProof.orbit.length===2);
   p=await proof();assert.deepEqual(p.orbit.at(-1),['start',250,130,true]);assert.equal(p.ends,0);assert.equal(p.joy.filter(x=>x[0]==='end').length,0);
   await touch('touchMove',[[1,105,100],[2,270,140]]);
   await wait(()=>window.cameraProof.orbit.length===3&&window.cameraProof.joy.at(-1)[1]===105);
   p=await proof();assert.deepEqual(p.orbit.at(-1),['move',270,140,true]);
   await page.evaluate(()=>window.cameraProof.blocked=true);
   await touch('touchMove',[[1,115,110],[2,290,150]]);
   await wait(()=>window.cameraProof.ends===1&&window.cameraProof.joy.at(-1)[0]==='end');
   await touch('touchEnd',[]);await page.evaluate(()=>window.cameraProof.blocked=false);
   await touch('touchStart',[[5,260,100]]);await touch('touchMove',[[5,280,100]]);
   await wait(()=>window.cameraProof.orbit.length===5);await touch('touchEnd',[]);
   await wait(()=>window.cameraProof.ends===2);
   p=await proof();assert.deepEqual(p.orbit.slice(-2),[['start',260,100,true],['move',280,100,true]]);assert.deepEqual(p.errors,[]);
   await cdp.detach();await page.close();
   console.log('PASS trusted settlement pinch: absolute zoom, independent walking, third contact isolation, rebase, save-block recovery');
  }
  // Real Chromium quarter-pixel pointer transport through the production
  // capture/ownership binding. No state import or synthetic input acceptance.
  {
   const {kitchenJoystickCoordinates}=require('./reedbank-kitchen-browser.cjs');
   const fs=require('node:fs'),source=fs.readFileSync(require('node:path').join(__dirname,'../public/blackroot/hub-layout.mjs'),'utf8');
   const page=await browser.newPage({viewport:{width:430,height:920}});
   await page.setContent('<div id="joy" style="position:absolute;left:16px;top:765px;width:126px;height:126px;border:2px solid black;touch-action:none"></div>');
   await page.addScriptTag({type:'module',content:source+'\nconst joy=document.getElementById("joy");window.fineProof=[];const update=e=>{const r=joy.getBoundingClientRect(),dx=(e.clientX-r.left-r.width/2)/SETTLEMENT_GUIDE_RADIUS,dy=(e.clientY-r.top-r.height/2)/SETTLEMENT_GUIDE_RADIUS,mag=Math.max(1,Math.hypot(dx,dy));fineProof.push({input:[dx/mag,-dy/mag],trusted:e.isTrusted});};bindSettlementPointer((t,n,f,o)=>t.addEventListener(n,f,o),joy,{blocked:()=>false,start:update,move:update,end:()=>fineProof.push({release:true})});window.fineReady=true;'});
   await page.waitForFunction(()=>window.fineReady===true);
   const rect=await page.locator('#joy').boundingBox();assert(rect);
   for(const input of [[.005,.005],[.01,-.005],[-.005,0],[0,-.005]]){
    const pointer=kitchenJoystickCoordinates(rect.x+rect.width/2,rect.y+rect.height/2,input,.04);
    await page.mouse.move(pointer.x,pointer.y);await page.mouse.down();await page.mouse.up();
    const proof=await page.evaluate(()=>window.fineProof.slice(-2));
    assert.equal(proof[0].trusted,true);assert(proof[0].input.every((v,i)=>Math.abs(v-pointer.input[i])<1e-8));assert.deepEqual(proof[1],{release:true});
   }
   const before=await page.evaluate(()=>window.fineProof.length);
   await page.locator('#joy').evaluate(e=>e.dispatchEvent(new PointerEvent('pointerdown',{pointerId:99,pointerType:'mouse',button:0,clientX:81.25,clientY:830.25,bubbles:true})));
   assert.equal(await page.evaluate(()=>window.fineProof.length),before);
   await page.close();console.log('PASS trusted quarter-pixel Kitchen steering and synthetic rejection');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
