/** Visible map evidence and trusted Chromium inputs; never write game state. */
const assert=require('node:assert/strict');
const near=(a,b,t=1.5)=>Array.isArray(a)&&Array.isArray(b)&&Math.hypot(a[0]-b[0],a[1]-b[1])<=t;
function readMarker(e,rgb){
 const {width:w,height:h}=e,d=e.getContext('2d').getImageData(0,0,w,h).data;
 let left=w,right=-1,top=h,bottom=-1;
 for(let i=0;i<d.length;i+=4)if(d[i]===rgb[0]&&d[i+1]===rgb[1]&&d[i+2]===rgb[2]){
  const x=i/4%w,y=Math.floor(i/4/w);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
 }
 return right<0?null:[(left+right+1)/2*e.clientWidth/w,(top+bottom+1)/2*e.clientHeight/h];
}
async function verifyDistrictPrecision(page,{diag,shot,record,report,walk}){
 const original=page.viewportSize(),initial=await diag(),target=[initial.position[0]+2,initial.position[1]-12,initial.position[2]];
 const dialog=page.getByRole('dialog',{name:'Burrow district map'}),button=name=>dialog.getByRole('button',{name,exact:true}),canvas=dialog.getByLabel('Geographical map: tap public ground to set waypoint; drag to pan'),status=dialog.getByRole('status');
 const player=[35,136,146],gold=[255,227,96];
 report.precisionMap=[];
 const mapOpen=async()=>{await page.getByRole('button',{name:'DISTRICT MAP',exact:true}).tap({timeout:10000});await dialog.waitFor({timeout:10000});};
 const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const eventState=()=>page.evaluate(()=>window.__madgerDistrictInputQA?.events??[]);
 const waitEvents=(type,count)=>page.waitForFunction(({type,count})=>window.__madgerDistrictInputQA?.events.filter(e=>e.type===type).length>=count,{type,count},{timeout:10000});
 const cdp=await page.context().newCDPSession(page);
 let touching=false;
 const send=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
 try{
  await mapOpen();
  for(const [width,height,lift] of [[320,740,0],[390,844,1]]){
   const evidence={width,height,lift,target,events:[]};report.precisionMap.push(evidence);record();
   await page.setViewportSize({width,height});
   await button('Clear pin').tap({timeout:10000});
   for(let i=0;i<5;i++)await button('−').tap({timeout:10000});
   await button('Center player').tap({timeout:10000});
   evidence.controls={};
   const view=await page.evaluate(()=>({width:innerWidth,height:innerHeight}));
   for(const [name,locator] of [...['Return to world','−','+','Center player','Pin center','Clear pin'].map(n=>[n,button(n)]),['landmark selector',dialog.getByLabel('Choose waypoint landmark')]]){
    assert(await locator.isVisible(),name+' hidden');const r=await locator.boundingBox();
    assert(r&&r.width>=44&&r.height>=44&&r.x>=0&&r.y>=0&&r.x+r.width<=view.width+.5&&r.y+r.height<=view.height+.5,name+' outside phone viewport');evidence.controls[name]=r;
   }
   const g=await canvas.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+e.clientLeft,y:r.top+e.clientTop,w:e.clientWidth,h:e.clientHeight};});
   assert(g.w>=160&&g.h>=160,'District map has insufficient usable canvas');evidence.geometry=g;
   const cx=g.x+g.w/2,cy=g.y+g.h/2,k=Math.min(g.w/620,g.h/460)*3;
   const point=(id,x,y)=>({id,x,y}),first=[point(11,cx-20,cy),point(22,cx+20,cy)],spread=[point(11,cx-60,cy),point(22,cx+60,cy)];
   const baseline=await status.innerText(),centered=await canvas.evaluate(readMarker,player);
   assert(near(centered,[g.w/2,g.h/2]),'Center player did not center the visible player marker');
   await canvas.evaluate(e=>{
    const observer={events:[],abort:new AbortController()};window.__madgerDistrictInputQA=observer;
    for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])e.addEventListener(type,v=>observer.events.push({type,trust:v.isTrusted,id:v.pointerId,x:v.clientX,y:v.clientY,pointerType:v.pointerType}),{signal:observer.abort.signal});
   });
   try{
    touching=true;await send('touchStart',first);await waitEvents('pointerdown',2);
    await send('touchMove',spread);await waitEvents('pointermove',2);await paint();
    evidence.spread=await canvas.evaluate(readMarker,player);assert(near(evidence.spread,centered),'Symmetric pinch moved the map center');
    await send('touchEnd',[spread[lift]]);await waitEvents('pointerup',1);await paint();
    evidence.afterLift=await canvas.evaluate(readMarker,player);
    assert(near(evidence.afterLift,evidence.spread),'Camera jumped when one finger lifted');
    assert.equal(await status.innerText(),baseline,'Pinch/lift created a phantom pin');
    const survivor=spread[1-lift],end=point(survivor.id,survivor.x-2*k,survivor.y-12*k);
    await send('touchMove',[end]);await send('touchEnd',[end]);touching=false;await waitEvents('pointerup',2);await paint();
    evidence.panned=await canvas.evaluate(readMarker,player);evidence.expected=[g.w/2-2*k,g.h/2-12*k];
    assert(near(evidence.panned,evidence.expected),'Surviving finger did not pan the exact scaled camera');
    assert.equal(await status.innerText(),baseline,'Pinch-to-pan release created a phantom pin');
    evidence.events=await eventState();const downs=evidence.events.filter(e=>e.type==='pointerdown').sort((a,b)=>a.x-b.x),ups=evidence.events.filter(e=>e.type==='pointerup');
    assert(evidence.events.every(e=>e.trust&&e.pointerType==='touch'&&e.type!=='pointercancel'),'Missing genuine touch input');
    assert.equal(downs.length,2);assert.equal(ups.length,2);assert.notEqual(downs[0].id,downs[1].id);assert.equal(ups[0].id,downs[lift].id);assert.equal(ups[1].id,downs[1-lift].id);
   }finally{evidence.events=await eventState();record();await page.evaluate(()=>{window.__madgerDistrictInputQA?.abort.abort();delete window.__madgerDistrictInputQA;});}
   await button('Pin center').tap({timeout:10000});evidence.status=await status.innerText();
   assert.match(evidence.status,/12 m direct distance.*12 m advisory walk/,'Expected off-path straight public-court pin');
   await shot('precision-map-'+width);record();
  }
  await button('Center player').tap({timeout:10000});
  for(let i=0;i<10;i++)await canvas.press('Shift+ArrowLeft',{timeout:10000});
  const prior=await canvas.evaluate(readMarker,gold);assert(prior,'Valid pin is not rendered');
  await button('Pin center').tap({timeout:10000});
  assert.match(await status.innerText(),/previous pin is unchanged/i);assert.deepEqual(await canvas.evaluate(readMarker,gold),prior);
  await shot('precision-map-invalid-retained');
  await button('Return to world').tap({timeout:10000});
  const closed=await diag();assert.equal(closed.stage,initial.stage);assert.equal(closed.terraceErrand,initial.terraceErrand);assert.deepEqual(closed.position,initial.position);assert.equal(closed.distance,initial.distance);
  await walk(target,.35);
  await page.getByLabel('Custom waypoint walking guidance').filter({hasText:'Custom pin reached'}).waitFor({timeout:10000});
  const after=await diag(),trace=report.waypoints.at(-1);
  assert(Math.hypot(after.position[0]-target[0],after.position[1]-target[1])<.6,'Actual movement missed the off-path pin');
  assert(trace.pulses.some(p=>p.position&&Math.abs(p.position[0]-initial.position[0])>.05&&Math.abs(p.position[1]-initial.position[1])>.3),'No observed diagonal movement');
  assert(after.distance-initial.distance<Math.hypot(2,12)+2.5,'Unobstructed diagonal walk took an artificial detour');
  assert.equal(after.stage,initial.stage);assert.equal(after.terraceErrand,initial.terraceErrand);
  report.precisionWalk={initial:initial.position,target,arrived:after.position,distance:after.distance-initial.distance};await shot('precision-map-arrival-390');record();
  await mapOpen();await button('Clear pin').tap({timeout:10000});await button('Return to world').tap({timeout:10000});
  await page.setViewportSize(original);await walk(initial.position);
  report.checks.push('Trusted two-finger pinch/lift/pan on 320 and 390 phone widths, visible controls, exact reticle pin, invalid retention and real diagonal public-court arrival');record();
 }finally{
  if(touching)try{await send('touchCancel',[]);}catch{/* Preserve original failure. */}
  await cdp.detach();
  if(page.viewportSize()?.width!==original.width||page.viewportSize()?.height!==original.height)await page.setViewportSize(original);
 }
}
module.exports={verifyDistrictPrecision,readMarker,near};
