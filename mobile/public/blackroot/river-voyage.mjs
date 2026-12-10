import * as T from './vendor/build/three.module.js';
import {RiverScene} from './river-scene.mjs';
import {hubRenderDensity,hubRenderPressure} from './hub-layout.mjs';

const el=(tag,css,text)=>{const a=document.createElement(tag);a.style.cssText=css;if(text)a.textContent=text;return a;};
const controlCSS='min-height:48px;min-width:0;touch-action:none;user-select:none;border:1px solid #b8c9af;border-bottom:3px solid #162e37;border-radius:10px;background:linear-gradient(#37616a,#213e4c);color:#fff3d7;font:800 13px system-ui;padding:9px 4px;';
const keys={ArrowUp:'throttle',KeyW:'throttle',ArrowDown:'brake',KeyS:'brake',ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right'};

/** Shared browser/offline WebView surface. The caller owns actual profile saves,
 * route intent and earned arrival. This surface does not write world progress. */
export function mountRiverVoyage(host,options,signal){
 if(signal?.aborted)throw Error('River mount aborted');
 const {physics,session}=options;
 let dead=false,raf=0,resize=null,renderer=null,river=null,root=null,active=!document.hidden&&window.__madgerNativeActive!==false;
 let last=0,saveAt=0,mode=null,rendered=0,density=1.4,pressure=[],frameAt=0;
 const listeners=[],held=new Map(),pressed=new Set(),buttons=new Map();
 const listen=(a,n,f,o)=>{a.addEventListener(n,f,o);listeners.push(()=>a.removeEventListener(n,f,o));};
 const clear=()=>{held.clear();pressed.clear();for(const b of buttons.values())b.setAttribute('aria-pressed','false');};
 const checkpoint=()=>options.onCheckpoint(session.snapshot());
 const stop=reason=>{clear();session.pause(reason);checkpoint();};
 const controls=()=>{
  const commands=new Set([...held.values(),...[...pressed].map(k=>keys[k])]);
  for(const [name,button] of buttons)button.setAttribute('aria-pressed',String(commands.has(name)));
  return {steer:Number(commands.has('right'))-Number(commands.has('left')),throttle:Number(commands.has('throttle'))-Number(commands.has('brake'))};
 };
 const dispose=()=>{if(dead)return;dead=true;cancelAnimationFrame(raf);resize?.disconnect();for(const remove of listeners.splice(0))remove();clear();river?.dispose();renderer?.dispose();renderer?.forceContextLoss();root?.remove();};
 try{
  renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
  const scene=new T.Scene();scene.background=new T.Color('#b0cbd1');scene.fog=new T.FogExp2('#b0cbd1',.024);
  scene.add(new T.HemisphereLight('#e2f2f5','#767357',2.35));const sun=new T.DirectionalLight('#fff1c3',2.15);sun.position.set(-16,26,-8);scene.add(sun);
  river=new RiverScene(scene,physics,session.snapshot().seed);
  root=el('section','position:absolute;inset:0;overflow:hidden;background:#173741;touch-action:none;font-family:system-ui;color:#fff3d7;');
  renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';
  renderer.domElement.setAttribute('aria-label','3D WAY03 river voyage');root.append(renderer.domElement);host.append(root);
  const hud=el('header','position:absolute;left:10px;right:10px;top:12px;background:#142d3ddd;border:1px solid #9bc1bd;border-radius:12px;padding:12px;pointer-events:none;');
  hud.append(el('div','font-size:12px;font-weight:900;letter-spacing:.14em;color:#f3cc82','WAY03 / REEDBANK TO MILLMERE'));
  const status=el('div','font-size:14px;font-weight:700;line-height:1.45;'),hint=el('div','font-size:12px;color:#c6dfd7;margin-top:4px;');hud.append(status,hint);root.append(hud);
  const panel=el('div','position:absolute;left:8px;right:8px;bottom:12px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;');
  for(const [name,label] of [['left','RUDDER LEFT'],['throttle','THROTTLE'],['brake','BRAKE'],['right','RUDDER RIGHT']]){
   const b=el('button',controlCSS,label);b.type='button';b.setAttribute('aria-pressed','false');buttons.set(name,b);panel.append(b);
   listen(b,'pointerdown',e=>{if(!e.isTrusted||session.mode!=='running'||!active)return;e.preventDefault();held.set(e.pointerId,name);b.setPointerCapture(e.pointerId);controls();});
   const release=e=>{held.delete(e.pointerId);controls();};for(const event of ['pointerup','pointercancel','lostpointercapture'])listen(b,event,release);
  }
  const toggle=el('button',controlCSS+'grid-column:span 4;background:linear-gradient(#d7ac60,#a87c36);color:#172a31;','Begin voyage');toggle.type='button';panel.append(toggle);root.append(panel);
  const updateHud=s=>{
   status.textContent='Channel '+Math.floor(s.distance)+' / '+physics.WAY03_RIVER.length+' m  |  Hull '+s.hull+'/3  |  Cargo '+s.cargo+'  |  Speed '+s.speed.toFixed(1)+' m/s';
   const remain=physics.WAY03_RIVER.berthStart-s.distance;
   hint.textContent=s.mode==='docked'?'Berth secured. Awaiting voyage settlement.':s.mode==='lost'?'Voyage interrupted. No arrival recorded.':s.mode==='paused'?(session.pauseReason==='stall'?'Graphics interrupted; voyage paused. Resume when ready.':'Voyage paused. Resume to continue.') :remain<45?'Gold berth ahead. Align to starboard, brake and hold still for two seconds.':'Hold throttle upstream. Follow marked banks, avoid driftwood and collect cargo.';
   toggle.textContent=s.mode==='running'?'Pause voyage':s.mode==='paused'?(session.pauseReason==='ready'?'Begin voyage':'Resume voyage'):s.mode==='docked'?'Docked':'Voyage lost';
   toggle.disabled=!active||['docked','lost'].includes(s.mode)||Boolean(options.isSaveBlocked?.());
   for(const b of buttons.values())b.disabled=s.mode!=='running'||!active||Boolean(options.isSaveBlocked?.());
  };
  listen(toggle,'click',e=>{if(!e.isTrusted||!active||options.isSaveBlocked?.())return;if(session.mode==='running')stop('user');else if(session.resume()){clear();saveAt=performance.now();checkpoint();}updateHud(session.snapshot());});
  listen(window,'keydown',e=>{if(!e.isTrusted||!keys[e.code]||!active||session.mode!=='running')return;e.preventDefault();pressed.add(e.code);controls();});
  listen(window,'keyup',e=>{if(keys[e.code]){pressed.delete(e.code);controls();}});
  const setActive=value=>{active=value;session.setActive(value);last=0;pressure=[];clear();if(!value)checkpoint();updateHud(session.snapshot());};
  listen(window,'blur',()=>setActive(false));listen(window,'focus',()=>setActive(!document.hidden&&window.__madgerNativeActive!==false));
  listen(document,'visibilitychange',()=>setActive(!document.hidden&&window.__madgerNativeActive!==false));
  listen(window,'madger-native-lifecycle',e=>setActive(Boolean(e.detail?.active)&&!document.hidden));listen(window,'pagehide',()=>{stop('background');});
  listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();stop('graphics');options.onError('River graphics interrupted. Voyage checkpoint preserved.');dispose();});
  if(signal)listen(signal,'abort',()=>{stop('background');dispose();},{once:true});
  const size=()=>{if(dead)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));renderer.setDrawingBufferSize(w,h,ratio);};
  resize=new ResizeObserver(size);resize.observe(host);size();
  session.setActive(active);
  const tick=now=>{
   if(dead)return;raf=requestAnimationFrame(tick);
   if(!active)return;
   const elapsed=last?now-last:0;last=now;
   const p=hubRenderPressure(pressure,elapsed);if(p!==null){const next=hubRenderDensity(density,p);if(next!==density){density=next;size();}}
   if(options.isSaveBlocked?.()&&session.mode==='running')stop('save');
   const before=session.mode;
   session.advance(now,controls());
   const s=session.snapshot();
   if(s.mode!==before){clear();checkpoint();}
   if(s.mode==='running'&&now-saveAt>=2500){saveAt=now;checkpoint();}
   river.update(s,Math.max(2,host.clientWidth)/Math.max(2,host.clientHeight));
   renderer.render(scene,river.camera);rendered++;frameAt=performance.now();
   updateHud(s);mode=s.mode;
  };
  // Initial actual draw precedes any user input. No hidden time advance.
  river.update(session.snapshot(),Math.max(2,host.clientWidth)/Math.max(2,host.clientHeight));renderer.render(scene,river.camera);rendered++;frameAt=performance.now();
  updateHud(session.snapshot());raf=requestAnimationFrame(tick);
  return {snapshot:()=>session.snapshot(),observation:()=>({mode,rendered,frameAt,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,resolution:renderer.getPixelRatio()}),dispose:()=>{if(dead)return;stop('background');dispose();}};
 }catch(error){dispose();throw error;}
}
if(typeof window!=='undefined')window.madgerMountRiverVoyage=mountRiverVoyage;
