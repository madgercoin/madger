/** Verify actual hub controls using trusted browser input and read-only observations. */
const assert=require('node:assert/strict');
const {boundedDiagnostic}=require('./hub-input-observation.cjs');
async function verifyHubActionInput(page){
 const buttons=page.locator('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button'),interact=buttons.nth(0),run=buttons.nth(1),leave=buttons.nth(2);
 assert.equal(await buttons.count(),3,'Expected the three semantic hub action buttons');
 const evidence={initial:await buttons.evaluateAll(elements=>elements.map(e=>({text:e.textContent,type:e.type,disabled:e.disabled,label:e.getAttribute('aria-label'),pressed:e.getAttribute('aria-pressed'),userSelect:getComputedStyle(e).userSelect})))};
 assert.match(evidence.initial[0].label,/^Interact with /,'The first action must be the resident interaction');
 assert.equal(evidence.initial[1].text,'SPRINT','Fresh hub must begin in walking mode');
 assert.equal(evidence.initial[2].text,'LEAVE HUB','The third action must leave the hub');
 assert(evidence.initial.every(button=>button.type==='button'),'Hub actions must retain semantic button behavior');
 assert(evidence.initial.every(button=>button.userSelect==='none'),'Hub action text must remain nonselectable in the effective styles');
 const bounded={timeout:5000};
 const center=async button=>{const r=await button.boundingBox(bounded);assert(r,'Missing visible action bounds');return{x:r.x+r.width/2,y:r.y+r.height/2};};
 const pressed=()=>run.getAttribute('aria-pressed',bounded);
 const tapRun=async()=>{
  const before=await pressed(),p=await center(run);await page.touchscreen.tap(p.x,p.y);
  await page.waitForFunction(expected=>document.querySelectorAll('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button')[1]?.getAttribute('aria-pressed')===expected,before==='true'?'false':'true',{timeout:5000});
 };
 const session=await page.context().newCDPSession(page);let held=false,actionFailed=false,actionError;
 try{
  await page.evaluate(()=>{
   const events=[],listener=event=>{
    const button=event.target.closest?.('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button');if(!button)return;
    events.push({type:event.type,label:button.textContent,trusted:event.isTrusted,prevented:event.defaultPrevented,disabled:button.disabled});
   };
   window.__madgerHubActionProbe={events,listener};
   document.addEventListener('contextmenu',listener);document.addEventListener('click',listener);
  });
  const beforeMenus=await pressed(),menuLabels=evidence.initial.slice(1).map(button=>button.text);
  // CI #227: both native mouse acknowledgements arrived, but multiple
  // locator/DOM RPCs consumed the existing five-second budget before dispatch.
  // Resolve the visible enabled hit target in one read-only renderer call.
  // Keep the same deadline, single trusted press/release and event assertions.
  for(const [index,label] of menuLabels.entries()){
   const result=await boundedDiagnostic('right mouse input',async()=>{
    const point=await page.evaluate(({index,label})=>{
     const elements=document.querySelectorAll('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button');
     const e=elements[index+1];
     if(elements.length!==3||!e||e.textContent!==label||e.disabled)return null;
     const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
     return r.width>0&&r.height>0&&e.contains(document.elementFromPoint(x,y))?{x,y}:null;
    },{index,label});
    assert(point,'Right mouse target must be visible and enabled');
    await session.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'right',buttons:2,clickCount:1});
    await session.send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'right',buttons:0,clickCount:1});
   });
   assert(result.ok,result.error);
   await page.keyboard.press('Escape');
  }
  await page.waitForFunction(labels=>labels.every(label=>window.__madgerHubActionProbe?.events.some(event=>event.type==='contextmenu'&&event.label===label&&event.trusted&&event.prevented)),menuLabels,bounded);
  evidence.contextMenus=await page.evaluate(()=>window.__madgerHubActionProbe.events.filter(e=>e.type==='contextmenu'));
  assert(evidence.contextMenus.length>=2&&evidence.contextMenus.every(e=>e.trusted&&e.prevented),'Hub action context menus must be cancelled on trusted input');
  evidence.afterContextMenus={buttonCount:await buttons.count(),pressed:await pressed()};
  assert.equal(evidence.afterContextMenus.buttonCount,3,'Context-menu input must leave the hub open');
  assert.equal(evidence.afterContextMenus.pressed,beforeMenus,'Context-menu input must not activate sprint');
  const point=await center(run);held=true;
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1,radiusX:1,radiusY:1,force:1}]});
  await page.waitForTimeout(900);await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});held=false;
  evidence.selectionAfterHold=await page.evaluate(()=>window.getSelection()?.toString()||'');
  assert.equal(evidence.selectionAfterHold,'','Holding an action must not select its text');
  const beforeTouch=await pressed();await tapRun();await tapRun();
  assert.equal(await pressed(),beforeTouch,'Ordinary touch must toggle the action exactly once');
  evidence.touchActivation=true;
  for(let i=0;i<6&&!await run.evaluate(e=>document.activeElement===e,undefined,bounded);i++)await page.keyboard.press('Tab');
  assert(await run.evaluate(e=>document.activeElement===e,undefined,bounded),'Hub action must remain keyboard focusable');
  const beforeKey=await pressed();await page.keyboard.press('Enter');
  await page.waitForFunction(expected=>document.querySelectorAll('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button')[1]?.getAttribute('aria-pressed')===expected,beforeKey==='true'?'false':'true',{timeout:5000});
  await page.keyboard.press('Space');
  await page.waitForFunction(expected=>document.querySelectorAll('#madger-burrow-hub-host div:has(> button[aria-label^="Interact with "]) > button')[1]?.getAttribute('aria-pressed')===expected,beforeKey,{timeout:5000});
  assert.equal(await pressed(),beforeKey,'Enter and Space must preserve keyboard activation');
  evidence.keyboardActivation=true;
  assert(await interact.isDisabled(bounded),'Unavailable interaction must remain disabled');
  const stage=await page.evaluate(()=>window.madgerHubDiagnostics.stage),p=await center(interact);
  await page.touchscreen.tap(p.x,p.y);assert.equal(await page.evaluate(()=>window.madgerHubDiagnostics.stage),stage,'Disabled interaction must not advance the quest');
  evidence.disabledInteraction=true;
  evidence.events=await page.evaluate(()=>window.__madgerHubActionProbe.events);
  return evidence;
 }catch(error){
  actionFailed=true;actionError=error;throw error;
 }finally{
  let walkingFailed=false,walkingError;const cleanupErrors=[];
  try{
   if(held)await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   if(await pressed()==='true')await tapRun();
   evidence.finalPressed=await pressed();assert.equal(evidence.finalPressed,'false','Leave the hub in walking mode');
  }catch(error){
   walkingFailed=true;walkingError=error;cleanupErrors.push({operation:'walking/input cleanup',error:String(error)});
  }
  const removed=await boundedDiagnostic('action observer removal',()=>page.evaluate(()=>{const p=window.__madgerHubActionProbe;if(p){document.removeEventListener('contextmenu',p.listener);document.removeEventListener('click',p.listener);delete window.__madgerHubActionProbe;}}));
  if(!removed.ok)cleanupErrors.push({operation:'action observer removal',error:removed.error});
  const detached=await boundedDiagnostic('action CDP detach',()=>session.detach());
  if(!detached.ok)cleanupErrors.push({operation:'action CDP detach',error:detached.error});
  if(cleanupErrors.length){
   evidence.cleanupErrors=cleanupErrors;
   const primary=actionFailed?actionError:walkingError;
   if(primary&&(typeof primary==='object'||typeof primary==='function')){
    try{primary.hubActionCleanupErrors=cleanupErrors;}catch{}
   }
   console.error('MADGER_HUB_ACTION_CLEANUP',JSON.stringify(cleanupErrors));
  }
  // Walking cleanup still fails an otherwise successful check. If an input
  // already failed, preserve that exact error and retain cleanup errors beside it.
  if(!actionFailed&&walkingFailed)throw walkingError;
 }
}
module.exports={verifyHubActionInput};
