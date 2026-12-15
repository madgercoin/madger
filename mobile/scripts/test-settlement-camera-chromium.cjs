'use strict';
// Real Chromium pointer capture on an isolated DOM, not integrated gameplay.
// Run with pinned Playwright installed; MADGER_CHROME selects host Chromium.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../public/blackroot/hub-layout.mjs'),'utf8');
const start=source.indexOf('export function bindSettlementPointer('),end=source.indexOf('/** Own one animation callback',start);
assert(start>=0&&end>start,'Missing actual pointer bindings');
const bindings=source.slice(start,end).replace('export function bindSettlementPointer','function bindSettlementPointer');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.MADGER_CHROME?{executablePath:process.env.MADGER_CHROME}:{})});
 let checks=0;const check=(ok,message)=>{assert(ok,message);checks++;};
 try{
  for(const [width,height] of [[320,740],[480,960]]){
   const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
   await page.setContent('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;touch-action:none"><div id="camera" style="position:absolute;inset:0;touch-action:none"></div><div id="joystick" style="position:absolute;left:0;bottom:0;width:130px;height:130px;touch-action:none"></div></body></html>');
   await page.addScriptTag({content:bindings});
   await page.evaluate(()=>{
    const camera=document.querySelector('#camera'),joystick=document.querySelector('#joystick'),listen=(t,n,f)=>t.addEventListener(n,f);
    let zoom=10,pinchZoom=10,orbit=0,pitch=5,x=0,y=0,blocked=false,walking=false;const ids=new Set(),clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
    camera.addEventListener('pointerdown',e=>{if(e.isTrusted)ids.add(e.pointerId);});
    const clear=bindSettlementPointer(listen,camera,{blocked:()=>blocked,start:e=>{x=e.clientX;y=e.clientY;},move:e=>{orbit-=(e.clientX-x)*.007;pitch=clamp(pitch+(e.clientY-y)*.025,2.8,9);x=e.clientX;y=e.clientY;},pinch:(factor,begin)=>{if(begin)pinchZoom=zoom;zoom=clamp(pinchZoom*factor,7.5,17);}});
    bindSettlementPointer(listen,joystick,{blocked:()=>blocked,start:()=>{walking=true;},move:()=>{},end:()=>{walking=false;}});
    window.read=()=>({zoom,orbit,pitch,walking,captures:[...ids].filter(id=>camera.hasPointerCapture(id))});
    window.blockCamera=()=>{blocked=true;clear();};window.unblockCamera=()=>{blocked=false;};
    window.fake=()=>{for(const n of ['pointermove','pointerup','pointercancel','lostpointercapture'])camera.dispatchEvent(new PointerEvent(n,{pointerId:[...ids][0],pointerType:'touch',clientX:400,clientY:400,bubbles:true}));};
   });
   const cdp=await page.context().newCDPSession(page);
   const send=async(type,pts)=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([id,x,y])=>({id,x,y}))});await page.evaluate(()=>new Promise(requestAnimationFrame));};
   const read=()=>page.evaluate(()=>window.read());
   const a=[1,105,210],q=[2,190,200],j=[3,60,height-60];
   await send('touchStart',[[1,90,200]]);await send('touchMove',[a]);let r=await read();check(Math.abs(r.orbit+.105)<1e-8,'single orbit');check(Math.abs(r.pitch-5.25)<1e-8,'single pitch');
   await send('touchStart',[a,q]);r=await read();check(r.captures.length===2,'two real captures');const base=r;
   await send('touchStart',[a,q,j]);check((await read()).walking,'independent joystick contact');
   await send('touchMove',[[1,70,210],[2,230,200],j]);r=await read();check(r.zoom<base.zoom,'spread zooms in');check(r.orbit===base.orbit&&r.pitch===base.pitch,'pinch never orbits');check(r.walking,'walking continues');check(r.zoom>=7.5,'minimum clamp');
   const atLimit=r;await send('touchMove',[[1,85,210],[2,245,200],j]);r=await read();check(r.zoom===atLimit.zoom,'two-finger translation at clamp cannot drift');await send('touchMove',[[1,70,210],[2,230,200],j]);r=await read();
   await page.evaluate(()=>window.fake());let after=await read();check(JSON.stringify(after.captures)===JSON.stringify(r.captures)&&after.zoom===r.zoom,'synthetic motion and cancellation ignored');
   // CDP touchEnd names the released contact; the other two remain down.
   await send('touchEnd',[[2,230,200]]);r=await read();check(r.captures.length===1,'one camera contact remains');let before=r;
   await send('touchMove',[[1,80,210],j]);r=await read();check(Math.abs(r.orbit-before.orbit+.07)<1e-8,'remaining drag rebased');check(r.zoom===before.zoom,'single drag not zoom');check(r.walking,'still walking');
   await send('touchEnd',[]);r=await read();check(r.captures.length===0,'all camera contacts released');check(!r.walking,'joystick ended');
   await send('touchStart',[[4,65,200],[5,260,200]]);before=await read();await send('touchMove',[[4,140,200],[5,165,200]]);r=await read();check(r.zoom>before.zoom,'contract zooms out');check(r.zoom<=17,'maximum clamp');
   await page.evaluate(()=>window.blockCamera());check((await read()).captures.length===0,'block releases both captures');before=await read();await send('touchMove',[[4,115,200],[5,195,200]]);check((await read()).zoom===before.zoom,'blocked motion ignored');
   await page.evaluate(()=>window.unblockCamera());await send('touchMove',[[4,100,200],[5,210,200]]);check((await read()).zoom===before.zoom,'held touch cannot rearm');await send('touchEnd',[]);
   await send('touchStart',[[6,100,220],[7,200,220]]);check((await read()).captures.length===2,'fresh pinch after recovery');await send('touchCancel',[]);check((await read()).captures.length===0,'real cancellation clears');
   await page.close();console.log(`PASS ${width}x${height}: ${checks} cumulative checks`);
  }
 }finally{await browser.close();}
 console.log(`PASS ${checks} trusted-input checks (isolated DOM)`);
})().catch(error=>{console.error(error);process.exitCode=1;});
