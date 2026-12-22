import * as T from './vendor/build/three.module.js';
import {RiverScene} from './river-scene.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';
import {hubRenderDensity,hubRenderPressure,createSettlementFrameLoop} from './hub-layout.mjs';

const el=(tag,css,text)=>{const a=document.createElement(tag);a.style.cssText=css;if(text)a.textContent=text;return a;};
// Avoid rebuilding unchanged text nodes and emitting redundant accessibility
// mutations on every draw. Actual post-draw receipts below remain per-frame.
const setText=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
const setAttr=(node,name,value)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
const setData=(node,name,value)=>{if(node.dataset[name]!==value)node.dataset[name]=value;};
const setDisabled=(node,value)=>{if(node.disabled!==value)node.disabled=value;};
const controlCSS='min-height:48px;min-width:0;touch-action:none;user-select:none;border:1px solid #b8c9af;border-bottom:3px solid #162e37;border-radius:10px;background:linear-gradient(#37616a,#213e4c);color:#fff3d7;font:800 13px system-ui;padding:9px 4px;';
// Hold-to-creep gives touch players a repeatable sub-berth-speed command.
// It is still ordinary positive throttle, never automatic docking or steering.
export const RIVER_BERTH_CREEP=.055;
// A spring-return two-axis helm: independent proportional steering and power.
export function riverStickInput(clientX,clientY,rect){
 if(![clientX,clientY,rect?.left,rect?.top,rect?.width,rect?.height].every(Number.isFinite)||rect.width<=0||rect.height<=0)return {steer:0,throttle:0};
 const axis=value=>{const v=Math.max(-1,Math.min(1,value));return Math.abs(v)<=.08?0:Math.sign(v)*(Math.abs(v)-.08)/.92;};
 return {steer:axis(2*(clientX-rect.left)/rect.width-1),throttle:axis(1-2*(clientY-rect.top)/rect.height)};
}
// Signed longitudinal drive before the physical channel-end clamp. Through-
// water vessel speed alone cannot tell a player whether current is winning.
const riverNetDrive=(s,current)=>s.speed*Math.cos(s.heading)-current;
export function riverHelmReadout(physics,s){
 const W=physics.WAY03_RIVER,c=physics.riverChannel(s.distance),approaching=W.berthStart-s.distance<45;
 const remaining=Math.max(0,W.berthStart-s.distance);
 const berthDistanceLabel=!approaching?null:s.distance>W.berthEnd?'missed by '+(s.distance-W.berthEnd).toFixed(1)+' m':
  s.distance>=W.berthStart?'inside marked area':remaining.toFixed(1)+' m ahead';
 const netDrive=riverNetDrive(s,c.current);
 const driveLabel=Math.abs(netDrive)<.05?'balanced':Math.abs(netDrive).toFixed(1)+' m/s '+(netDrive>0?'upstream':'downstream');
 return {approaching,offset:s.x-(approaching?W.berthX:c.centre),remaining,berthDistanceLabel,current:c.current,drift:s.vx,netDrive,driveLabel};
}
/** Explain the actual docking gate without changing controls, physics or
 * settlement. Dwell is earned simulation time, never a wall-clock countdown. */
export function riverBerthHint(physics,s){
 const W=physics.WAY03_RIVER;
 if(W.berthStart-s.distance>=45){
  if(riverNetDrive(s,physics.riverChannel(s.distance).current)<=.05)
   return 'Current is matching or exceeding your drive · Hold throttle to move upstream. Avoid driftwood and follow marked banks.';
  return 'Use the helm for fine steering and power, or hold throttle. Avoid driftwood and follow marked banks.';
 }
 switch(physics.riverBerthReadiness(s)){
  case 'approach':{
   const middle=(W.berthStart+W.berthEnd)/2;
   if(s.speed>.65&&s.distance+physics.riverBerthBrakingLead(s.speed)>=middle)
    return 'Gold berth ahead · Brake now. Use BERTH CREEP (C) if you stop short.';
   // Brake first if the stopping window is closing. Otherwise align before
   // suggesting positive power; creeping while misaligned risks overshooting.
   const alignment=physics.riverBerthAlignment(s);
   if(alignment==='lateral')return 'Gold berth ahead · Gently steer '+(s.x<W.berthX?'starboard':'port')+' toward the marker before entering.';
   if(alignment==='drift')return 'Gold berth ahead · Release rudder to settle sideways drift before entering.';
   if(alignment==='heading')return 'Gold berth ahead · Release rudder to straighten the boat before entering.';
   if(s.speed<=.65&&W.berthStart-s.distance<=8)
    return 'Gold berth ahead · Use gentle power to enter while aligned: hold BERTH CREEP (C), then release.';
   return 'Gold berth ahead. Align with the berth and prepare to brake before entering.';
  }
  case 'overshot':return 'Berth missed. Reach the channel end to retry the voyage.';
  case 'speed':return 'Inside berth: brake to 0.65 m/s or less.';
  case 'lateral':return 'Inside berth: gently steer '+(s.x<W.berthX?'starboard':'port')+' toward the marker.';
  case 'drift':return 'Inside berth: settle sideways drift before docking.';
  case 'heading':return 'Inside berth: release rudder to straighten the boat.';
  case 'ready':{
   const elapsed=Math.floor(s.berthTicks*W.step*10)/10;
   return 'Neutral rudder, no power · Berth dwell '+elapsed.toFixed(1)+' / '+(W.dwellTicks*W.step).toFixed(1)+' s';
  }
 }
}
/** Local guidance uses the same seeded obstacle poses as the rendered course.
 * These are advisory upstream-relative bearings, including downstream drift
 * warnings, not a collision prediction or
 * autopilot. Only nearby, still-present objects are described. Docking keeps
 * priority and cargo never takes priority over a nearby hazard. */
export function riverNavigationHint(physics,s,course=[]){
 const W=physics.WAY03_RIVER;
 if(W.berthStart-s.distance<45)return riverBerthHint(physics,s);
 const c=physics.riverChannel(s.distance),offset=s.x-c.centre;
 if(c.halfWidth-Math.abs(offset)<=1.2)
  return 'Bank close on '+(offset<0?'port':'starboard')+' · Steer toward channel centre.';
 // Warn about sustained sideways drift before the existing close-bank cue.
 // This is a short advisory projection, not collision prediction or steering.
 // The projected channel uses the same physical centre, width and current.
 if(Math.abs(s.vx)>.35){
  const horizon=.75,projectedDistance=s.distance+(s.speed*Math.cos(s.heading)-c.current)*horizon;
  const projected=physics.riverChannel(projectedDistance),lateral=s.x+s.vx*horizon-projected.centre;
  if(lateral*s.vx>0&&projected.halfWidth-Math.abs(lateral)<=1.2)
   return 'Drifting toward '+(lateral<0?'port':'starboard')+' bank · Steer toward channel centre.';
 }
 // Current can carry a slow vessel back toward already-passed obstacles.
 // Keep the normal upstream lookahead; additionally warn about nearby
 // driftwood astern only while the signed drive is downstream. Reuse the
 // physical pose envelope in reversed longitudinal coordinates.
 const downstream=riverNetDrive(s,c.current)<-.05&&s.distance>0;
 const asternRange=8;
 let driftwood=null,cargo=null,astern=null;
 for(const item of course){
  // Cull only objects whose entire longitudinal motion envelope is outside
  // the advisory range. Exact poses below retain boundary/tie behavior.
  const range=item.kind==='driftwood'?22:item.kind==='cargo'?12:0;
  if(!range||s.used.includes(item.id))continue;
  const forward=physics.riverObstacleMayBeAhead(item,s.distance,range);
  const reverse=downstream&&item.kind==='driftwood'&&
   physics.riverObstacleMayBeAhead({kind:item.kind,d:-item.d},-s.distance,asternRange);
  if(!forward&&!reverse)continue;
  const p=physics.riverObstaclePose(item,s.tick),ahead=p.d-s.distance;
  if(reverse&&ahead<0&&-ahead<=asternRange&&(!astern||-ahead<astern.distance))
   astern={p,distance:-ahead};
  if(ahead<=0)continue;
  if(item.kind==='driftwood'&&ahead<=22&&(!driftwood||ahead<driftwood.ahead))driftwood={p,ahead};
  if(item.kind==='cargo'&&ahead<=12&&(!cargo||ahead<cargo.ahead))cargo={p,ahead};
 }
 const bearing=p=>Math.abs(p.x-s.x)<=1?'near your line':p.x<s.x?'to port':'to starboard';
 if(astern)return 'Driftwood '+Math.ceil(astern.distance)+' m astern · '+bearing(astern.p)+'. Current is carrying you back; steer clear or regain upstream drive.';
 if(driftwood)return 'Driftwood '+Math.ceil(driftwood.ahead)+' m ahead · '+bearing(driftwood.p)+'. Keep clear.';
 if(cargo)return 'Cargo '+Math.ceil(cargo.ahead)+' m ahead · '+bearing(cargo.p)+'. Optional pickup.';
 return riverBerthHint(physics,s);
}
const keys={ArrowUp:'throttle',KeyW:'throttle',ArrowDown:'brake',KeyS:'brake',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',KeyC:'creep'};

/** Shared browser/offline WebView surface. The caller owns actual profile saves,
 * route intent and earned arrival. This surface does not write world progress. */
export function mountRiverVoyage(host,options,signal){
 if(signal?.aborted)throw Error('River mount aborted');
 const {physics,session}=options;
 let nativeActive=window.__madgerNativeActive!==false,focused=true,pageHidden=false;
 let dead=false,recovering=false,frameLoop=null,resize=null,renderer=null,river=null,root=null,active=!document.hidden&&nativeActive;
 let last=0,saveAt=0,mode=null,rendered=0,density=1.4,pressure=[],frameAt=0;
 const listeners=[],held=new Map(),pressed=new Set(),buttons=new Map();
 const sessionId='way03-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_RIVER_FRAME',(...args)=>console.info(...args));
 let stickId=null,stick={steer:0,throttle:0},helm=null,knob=null;
 const showStick=()=>{if(knob){knob.style.left=(50+stick.steer*44)+'%';knob.style.top=(50-stick.throttle*40)+'%';}};
 // Retire ownership before release: a resulting lostpointercapture event
 // must not clear another live contact. Lifecycle pauses release capture too.
 const releaseCapture=(node,id)=>{try{if(node?.hasPointerCapture(id))node.releasePointerCapture(id);}catch{/* Contact already ended. */}};
 const resetStick=()=>{const id=stickId;stickId=null;stick={steer:0,throttle:0};if(id!==null)releaseCapture(helm,id);showStick();};
 const listen=(a,n,f,o)=>{a.addEventListener(n,f,o);listeners.push(()=>a.removeEventListener(n,f,o));};
 const clear=()=>{for(const [id,name] of held){held.delete(id);releaseCapture(buttons.get(name),id);}pressed.clear();resetStick();for(const b of buttons.values())setAttr(b,'aria-pressed','false');if(helm){setData(helm,'steer','0');setData(helm,'throttle','0');}};
 // Synchronous checkpoint delivery may cause the parent to retire this
 // surface. Do not request an identical paused/terminal sample twice in
 // that nested shutdown. A running sample still needs its distinct paused
 // successor, and a later independent retry must never be suppressed.
 const delivering=new Set();
 const checkpoint=()=>{
  const state=session.snapshot(),identity=JSON.stringify(state);
  if(delivering.has(identity))return;
  delivering.add(identity);
  try{return options.onCheckpoint(state);}finally{delivering.delete(identity);}
 };
 // Stop propulsion before fallible presentation cleanup. Even if a control
 // reset throws, request the exact paused checkpoint and preserve the first
 // failure for the owner. A checkpoint request is not a durable receipt.
 const stop=reason=>{
  let failed=false,failure;
  const attempt=operation=>{try{operation();}catch(error){if(!failed){failed=true;failure=error;}}};
  attempt(()=>session.pause(reason));attempt(clear);attempt(checkpoint);
  if(failed)throw failure;
 };
 // A failed frame cannot leave physics advancing behind a frozen viewport.
 // Pause first, then request the exact checkpoint; never claim durability here.
 const failGraphics=error=>{
  if(dead||recovering)return;
  recovering=true;
  retire(()=>{
   let message='River graphics interrupted.';
   // A control reset failure must not prevent the exact checkpoint request.
   // A request is not a durable save receipt.
   try{session.pause('graphics');message+=' Voyage paused.';}
   catch{message+=' Voyage pause request failed.';}
   try{clear();}catch{message+=' Helm reset failed.';}
   try{checkpoint();}catch{message+=' Latest voyage save request failed.';}
   try{console.error('MADGER_RIVER_FRAME_ERROR',error);}catch{/* Diagnostics must not suppress recovery UI. */}
   options.onError(message+' Confirm the save before retrying graphics.');
  });
 };
 // DOM lifecycle and toggle callbacks are outside the draw try/catch.
 const guardEvent=operation=>event=>{
  if(dead||recovering)return;
  try{operation(event);}catch(error){failGraphics(error);}
 };
 // Visibility may change before its event reaches this surface. Never admit
 // a command in that interval; the frame gate below freezes any held input.
 const canDrive=()=>!dead&&!recovering&&active&&!document.hidden&&session.mode==='running'&&!options.isSaveBlocked?.();
 // Do not retain a command unless the pointer is actually captured. A stale
 // or cancelled pointer can throw here, particularly during WebView focus loss.
 const capture=(node,id)=>{try{node.setPointerCapture(id);return node.hasPointerCapture(id);}catch{return false;}};
 // Chorded mouse/pen buttons do not emit pointerup until the final button
 // releases. Never let a secondary button start or sustain power or rudder.
 const contact=e=>e.pointerType==='mouse'||e.pointerType==='pen';
 const primaryDown=e=>!contact(e)||e.button===0;
 const primaryHeld=e=>!contact(e)||(e.buttons&1)!==0;
 const controls=()=>{
  const commands=new Set([...held.values(),...[...pressed].map(k=>keys[k])]);
  for(const [name,button] of buttons)setAttr(button,'aria-pressed',String(commands.has(name)));
  const input={
   steer:commands.has('right')||commands.has('left')?Number(commands.has('right'))-Number(commands.has('left')):stick.steer,
   throttle:commands.has('throttle')||commands.has('brake')?Number(commands.has('throttle'))-Number(commands.has('brake')):commands.has('creep')&&stick.throttle>=0?RIVER_BERTH_CREEP:stick.throttle,
  };
  if(helm){setData(helm,'steer',String(input.steer));setData(helm,'throttle',String(input.throttle));}
  return input;
 };
 // Retire the surface before touching any external cleanup API. A failing
 // resource must not prevent other listeners, captures, GPU resources or the
 // canvas from being retired. Preserve the first failure for the caller.
 const dispose=()=>{
  if(dead)return;dead=true;let failure,failed=false;
  const attempt=operation=>{try{operation();}catch(error){if(!failed){failed=true;failure=error;}}};
  attempt(()=>frameLoop?.dispose());attempt(()=>resize?.disconnect());
  for(const remove of listeners.splice(0))attempt(remove);
  attempt(clear);attempt(()=>river?.dispose());attempt(()=>renderer?.dispose());
  attempt(()=>renderer?.forceContextLoss());attempt(()=>root?.remove());
  if(failed)throw failure;
 };
 // A cleanup fault must not replace an earlier checkpoint, mount or recovery
 // error. Report the secondary failure without granting durable-save success.
 const retire=operation=>{
  // Retire input and observers before requesting the final checkpoint.
  // Reentrant callbacks must not pause or save the same owner twice.
  recovering=true;
  let failure,failed=false;
  try{operation();}catch(error){failed=true;failure=error;}
  try{dispose();}catch(error){
   if(!failed){failed=true;failure=error;}
   else{try{console.error('MADGER_RIVER_CLEANUP_ERROR',error);}catch{}}
  }
  if(failed)throw failure;
 };
 try{
  renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
  const scene=new T.Scene();scene.background=new T.Color('#b0cbd1');scene.fog=new T.FogExp2('#b0cbd1',.014);
  scene.add(new T.HemisphereLight('#e2f2f5','#767357',2.35));const sun=new T.DirectionalLight('#fff1c3',2.15);sun.position.set(-16,26,-8);scene.add(sun);
  river=new RiverScene(scene,physics,session.snapshot().seed,{calm:options.calm===true});
  root=el('section','position:absolute;inset:0;overflow:hidden;background:#173741;touch-action:none;font-family:system-ui;color:#fff3d7;');
  renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';
  renderer.domElement.setAttribute('aria-label','3D WAY03 river voyage');root.append(renderer.domElement);host.append(root);
  const hud=el('header','position:absolute;left:10px;right:10px;top:12px;background:#142d3ddd;border:1px solid #9bc1bd;border-radius:12px;padding:12px;pointer-events:none;');
  hud.append(el('div','font-size:12px;font-weight:900;letter-spacing:.14em;color:#f3cc82','WAY03 / REEDBANK TO MILLMERE'));
  const status=el('div','font-size:14px;font-weight:700;line-height:1.45;'),alignment=el('div','font-size:12px;font-variant-numeric:tabular-nums;color:#f3cc82;line-height:1.35;'),hint=el('div','font-size:12px;color:#c6dfd7;margin-top:4px;');alignment.setAttribute('data-river-alignment','');hud.append(status,alignment,hint);root.append(hud);
  const panel=el('div','position:absolute;left:8px;right:8px;bottom:12px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;');
  for(const [name,label] of [['left','RUDDER LEFT'],['throttle','THROTTLE'],['brake','BRAKE'],['right','RUDDER RIGHT'],['creep','BERTH CREEP (C)']]){
   const b=el('button',controlCSS,label);b.type='button';b.setAttribute('aria-pressed','false');buttons.set(name,b);if(name!=='creep')panel.append(b);else b.style.gridColumn='span 2';
   listen(b,'pointerdown',guardEvent(e=>{if(e.isTrusted!==true||e.defaultPrevented||!primaryDown(e)||!canDrive()||held.has(e.pointerId)||stickId===e.pointerId)return;e.preventDefault();if(!capture(b,e.pointerId))return;held.set(e.pointerId,name);controls();}));
   const release=e=>{if(e.isTrusted!==true||held.get(e.pointerId)!==name)return;held.delete(e.pointerId);releaseCapture(b,e.pointerId);controls();};
   listen(b,'pointermove',guardEvent(e=>{if(e.isTrusted===true&&!primaryHeld(e))release(e);}));for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(b,event,guardEvent(release));
  }
  // The full-width pad gives touch players fractional rudder and power
  // without removing the existing independent buttons and keyboard controls.
  helm=el('div','grid-column:span 4;position:relative;isolation:isolate;height:clamp(62px,11vh,100px);touch-action:none;user-select:none;overflow:hidden;border:1px solid #9bc1bd;border-radius:12px;background:linear-gradient(180deg,#2f605c,#193644 50%,#573f39);');
  helm.setAttribute('role','group');helm.setAttribute('aria-label','Proportional river helm');
  helm.append(el('div','position:absolute;left:8px;top:4px;font-size:10px;pointer-events:none;','PORT'),el('div','position:absolute;right:8px;top:4px;font-size:10px;pointer-events:none;','STARBOARD'),el('div','position:absolute;left:50%;top:3px;transform:translateX(-50%);font-size:10px;font-weight:800;pointer-events:none;','POWER'),el('div','position:absolute;left:50%;bottom:3px;transform:translateX(-50%);font-size:10px;font-weight:800;pointer-events:none;','BRAKE'));
  helm.append(el('div','position:absolute;left:50%;top:16px;bottom:16px;border-left:1px dashed #c5dcc780;pointer-events:none;'),el('div','position:absolute;top:50%;left:6%;right:6%;border-top:1px dashed #c5dcc780;pointer-events:none;'));
  knob=el('div','position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:50%;border:2px solid #fff1cd;background:#d8ac5d;box-shadow:0 2px 7px #0008;pointer-events:none;');
  helm.append(knob);panel.append(helm);controls();
  const moveStick=e=>{stick=riverStickInput(e.clientX,e.clientY,helm.getBoundingClientRect());showStick();controls();};
  listen(helm,'pointerdown',guardEvent(e=>{if(e.isTrusted!==true||e.defaultPrevented||!primaryDown(e)||stickId!==null||held.has(e.pointerId)||!canDrive())return;e.preventDefault();if(!capture(helm,e.pointerId))return;stickId=e.pointerId;moveStick(e);}));
  listen(helm,'pointermove',guardEvent(e=>{if(e.isTrusted!==true||e.pointerId!==stickId)return;if(!primaryHeld(e)){releaseStick(e);return;}if(canDrive())moveStick(e);}));
  const releaseStick=e=>{if(e.isTrusted===true&&e.pointerId===stickId){resetStick();controls();}};
  for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(helm,event,guardEvent(releaseStick));
  const toggle=el('button',controlCSS+'grid-column:span 2;background:linear-gradient(#d7ac60,#a87c36);color:#172a31;','Begin voyage');toggle.type='button';panel.append(buttons.get('creep'),toggle);root.append(panel);
  // Completed-render telemetry is observational only. It never drives physics,
  // authorizes an arrival, or replaces the durable profile checkpoint.
  const observeDraw=(s,renderedAt,input)=>{
   const draw={mode:s.mode,tick:s.tick,distance:s.distance,x:s.x,vx:s.vx,speed:s.speed,heading:s.heading,hull:s.hull,berthTicks:s.berthTicks,rendered,frameAt,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
   renderer.domElement.dataset.riverDraw=JSON.stringify(draw);
   if(window.MadgerNative)nativeReceipt(frameAt,renderedAt,Date.now(),{...draw,sessionId,runId:options.runId,revision:s.revision,cargo:s.cargo,contactCooldown:s.contactCooldown,used:[...s.used],routeId:physics.WAY03_RIVER.routeId,courseId:physics.WAY03_RIVER.id,active:active&&!document.hidden&&window.__madgerNativeActive!==false,renderedFrames:rendered,input:[input.steer,input.throttle]},s.mode==='running');
  };
  const updateHud=s=>{
   setText(status,'Channel '+Math.floor(s.distance)+' / '+physics.WAY03_RIVER.length+' m  |  Hull '+s.hull+'/3  |  Cargo '+s.cargo+'  |  Speed '+s.speed.toFixed(1)+' m/s');
   const h=riverHelmReadout(physics,s);
   const side=Math.abs(h.offset)<.05?'centred':Math.abs(h.offset).toFixed(1)+' m '+(h.offset<0?'port':'starboard');
   setText(alignment,h.approaching?'Berth: '+h.berthDistanceLabel+' | '+side+' of berth | Drift '+Math.abs(h.drift).toFixed(1)+' m/s':'Channel: '+side+' | Current '+h.current.toFixed(1)+' m/s | Net drive: '+h.driveLabel);
   const saveBlocked=Boolean(options.isSaveBlocked?.());
   setAttr(helm,'aria-disabled',String(!active||s.mode!=='running'||saveBlocked));
   setText(hint,s.mode==='docked'?'Berth secured. Awaiting voyage settlement.':s.mode==='lost'?'Voyage interrupted. No arrival recorded.':s.mode==='paused'?(session.pauseReason==='stall'?'Graphics interrupted; voyage paused. Resume when ready.':'Voyage paused. Resume to continue.') :riverNavigationHint(physics,s,river.course));
   setText(toggle,s.mode==='running'?'Pause voyage':s.mode==='paused'?(session.pauseReason==='ready'?'Begin voyage':'Resume voyage'):s.mode==='docked'?'Docked':'Voyage lost');
   setDisabled(toggle,!active||['docked','lost'].includes(s.mode)||saveBlocked);
   for(const b of buttons.values())setDisabled(b,s.mode!=='running'||!active||saveBlocked);
  };
  listen(toggle,'click',guardEvent(e=>{if(!e.isTrusted||!active||document.hidden||options.isSaveBlocked?.())return;if(session.mode==='running')stop('user');else if(session.resume()){clear();saveAt=performance.now();checkpoint();}if(!dead&&!recovering)updateHud(session.snapshot());}));
  // A browser shortcut or text-entry focus must not operate the vessel.
  // Cancel only keyboard ownership: a separate, captured touch still owns
  // its control until released or a save/lifecycle boundary clears all input.
  const editable=target=>Boolean(target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="spinbutton"],[role="slider"]'));
  const clearKeyboard=()=>{if(pressed.size){pressed.clear();controls();}};
  listen(window,'keydown',guardEvent(e=>{
   if(e.isTrusted!==true)return;
   if(e.code==='Tab'||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.key==='AltGraph'||/^(?:Control|Alt|Meta)(?:Left|Right)$/.test(e.code)||editable(e.target)||e.defaultPrevented||!canDrive()){
    clearKeyboard();return;
   }
   if(!Object.hasOwn(keys,e.code))return;
   e.preventDefault();if(e.repeat&&!pressed.has(e.code))return;
   pressed.add(e.code);controls();
  }));
  // Release and editable-focus events must clear keyboard ownership even
  // when a nested control consumes their bubbling phase. Never cancel the
  // target's default behavior or release a separately captured pointer.
  listen(window,'keyup',guardEvent(e=>{if(e.isTrusted===true&&pressed.delete(e.code))controls();}),true);
  listen(window,'focusin',guardEvent(e=>{if(e.isTrusted===true&&editable(e.target))clearKeyboard();}),true);
  // Each lifecycle source owns its own gate. An unrelated focus/visibility
  // notification must not undo a native pause (or vice versa). Duplicate
  // active notifications must not clear the helm or reset the frame clock.
  // Paused foreground voyages still draw; reentry never resumes propulsion.
  const syncActivity=()=>{
   if(dead)return;
   const next=nativeActive&&focused&&!pageHidden&&!document.hidden;
   if(next===active)return;
   active=next;frameLoop?.setActive(active);session.setActive(active);
   last=0;pressure=[];clear();if(!active)checkpoint();
   if(!dead&&!recovering)updateHud(session.snapshot());
  };
  listen(window,'blur',guardEvent(()=>{focused=false;syncActivity();}));
  listen(window,'focus',guardEvent(()=>{focused=true;syncActivity();}));
  listen(document,'visibilitychange',guardEvent(syncActivity));
  listen(window,'madger-native-lifecycle',guardEvent(e=>{nativeActive=Boolean(e.detail?.active);syncActivity();}));
  listen(window,'pagehide',guardEvent(()=>{pageHidden=true;syncActivity();}));
  listen(window,'pageshow',guardEvent(()=>{pageHidden=false;syncActivity();}));
  listen(renderer.domElement,'webglcontextlost',e=>{
   if(dead||recovering)return;
   try{e.preventDefault();}catch(error){failGraphics(error);return;}
   failGraphics(Error('River WebGL context lost'));
  });
  if(signal)listen(signal,'abort',()=>{if(!dead&&!recovering)retire(()=>stop('background'));},{once:true});
  // Repeated layout notifications must not reallocate the same drawing
  // buffer. Keep the existing pixel budget and adaptive density unchanged.
  let sizedWidth=0,sizedHeight=0,sizedRatio=0;
  const size=()=>{
   if(dead||recovering)return;
   const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));
   if(w===sizedWidth&&h===sizedHeight&&ratio===sizedRatio)return;
   renderer.setDrawingBufferSize(w,h,ratio);
   sizedWidth=w;sizedHeight=h;sizedRatio=ratio;
  };
  // ResizeObserver runs outside the frame's try/catch. A failed allocation
  // must pause/checkpoint and retire the same graphics session, not leave
  // propulsion active behind a broken viewport.
  resize=new ResizeObserver(()=>{try{size();}catch(error){failGraphics(error);}});
  resize.observe(host);size();
  session.setActive(active);
  const tick=now=>{
   if(dead||recovering||!active)return;
   try{
    // Do not integrate even one step after visibility is lost but before
    // visibilitychange is delivered. The same lifecycle boundary clears
    // captures, pauses and checkpoints exactly once.
    if(document.hidden){syncActivity();return;}
    const elapsed=last?now-last:0;last=now;
    const p=hubRenderPressure(pressure,elapsed);if(p!==null){const next=hubRenderDensity(density,p,sizedRatio);if(next!==density){density=next;size();}}
    if(options.isSaveBlocked?.()&&session.mode==='running')stop('save');
    if(dead||recovering||!active)return;
    // The profile owner can pause the session outside this frame (Native Back,
    // departure or a rejected asynchronous checkpoint). Retire its captured
    // input before sampling the paused draw; the owner owns the save boundary.
    if(session.mode!=='running'&&(held.size||pressed.size||stickId!==null))clear();
    const before=session.mode;
    const appliedInput=controls();session.advance(now,appliedInput);
    const s=session.snapshot();
    if(s.mode!==before){clear();checkpoint();}
    if(s.mode==='running'&&now-saveAt>=2500){saveAt=now;checkpoint();}
    // The profile callback may synchronously retire or pause this owner.
    // Never render a retired surface or publish a now-obsolete running pose.
    if(dead||recovering||!active||session.mode!==s.mode)return;
    // The successfully allocated buffer is the viewport authority. Avoid a
    // layout read after input/HUD DOM writes, and do not apply a new CSS
    // aspect to an old buffer before ResizeObserver has reconciled it.
    river.update(s,sizedWidth/sizedHeight);
    renderer.render(scene,river.camera);if(dead)return;
    rendered++;const renderedAt=Date.now();frameAt=performance.now();
    observeDraw(s,renderedAt,appliedInput);updateHud(s);mode=s.mode;
   }catch(error){failGraphics(error);}
  };
  frameLoop=createSettlementFrameLoop(tick,requestAnimationFrame,cancelAnimationFrame,failGraphics);
  // Initial actual draw precedes any user input. No hidden time advance.
  river.update(session.snapshot(),sizedWidth/sizedHeight);renderer.render(scene,river.camera);rendered++;const renderedAt=Date.now();frameAt=performance.now();
  observeDraw(session.snapshot(),renderedAt,{steer:0,throttle:0});updateHud(session.snapshot());frameLoop.setActive(active);
  return {snapshot:()=>session.snapshot(),observation:()=>({mode,rendered,frameAt,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,resolution:renderer.getPixelRatio()}),dispose:()=>{if(dead||recovering)return;retire(()=>stop('background'));}};
 }catch(error){retire(()=>{throw error;});}
}
if(typeof window!=='undefined')window.madgerMountRiverVoyage=mountRiverVoyage;
