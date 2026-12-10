/* Public Records House visit. All movement uses measured layout; camera,
 * material colors, public notice markers and the task are game staging. */
import * as T from './vendor/build/three.module.js';
import {MadgerHero} from './madger-hero.mjs';
import {hubFrameSeconds,hubRenderDensity,hubRenderPressure} from './hub-layout.mjs';
import {createMillmereLayout,MILLMERE_FLOOR as F,MILLMERE_ROOMS,MILLMERE_STATIONS,stepMillmere} from './millmere-layout.mjs';
import {buildMillmereRecords} from './millmere-scene.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';

const GOLD='#ffd37f',CREAM='#f9ecd3';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const el=(tag,style='',text='')=>{const e=document.createElement(tag);e.style.cssText=style;e.textContent=text;return e;};
function button(label){
 const b=el('button','min-height:48px;border-radius:10px;border:1px solid #a0b7b5;background:linear-gradient(#43636f,#203641);color:#f9ecd3;font:800 13px system-ui;padding:8px;touch-action:none;cursor:pointer;',label);b.type='button';return b;
}
const position=s=>[s.x,s.n,s.h];
const objective=stage=>stage===0?'Check public canal notices':stage===1?'Return to the Records House exit':'Public records visit complete';
function drawMap(canvas,layout,s,stage){
 const g=canvas.getContext('2d');if(!g)return;
 const w=canvas.width,h=canvas.height,k=Math.min((w-20)/24,(h-26)/18),p=(x,n)=>[w/2+x*k,h/2-n*k];
 g.fillStyle='#102c38';g.fillRect(0,0,w,h);
 for(const r of layout.rooms){g.fillStyle=MILLMERE_ROOMS.includes(r.name)?'#bbab8a':'#485157';g.fillRect(...p(r.x,r.n+r.d),r.w*k,r.d*k);}
 for(const {box:[x,n,bw,bd]} of [...layout.wallSegments,...layout.closedDoors]){g.fillStyle='#e8debf';g.fillRect(...p(x-bw/2,n+bd/2),Math.max(1,bw*k),Math.max(1,bd*k));}
 const goal=MILLMERE_STATIONS[stage===0?0:1];
 for(const [x,n,color,r] of [[goal.at[0],goal.at[1],GOLD,5],[s.x,s.n,CREAM,4]]){g.fillStyle=color;g.beginPath();g.arc(...p(x,n),r,0,Math.PI*2);g.fill();}
 g.fillStyle=CREAM;g.font='12px system-ui';g.fillText('N ↑  +1.2 m',4,13);
}
export async function mountMillmere(host,options,signal){
 const response=await fetch('/blackroot/canon/millmere-3.0.json',{signal});
 if(!response.ok)throw Error('The bundled Records House plan is unavailable.');
 const layout=createMillmereLayout(await response.json());if(signal.aborted)throw Error('Millmere loading cancelled.');
 const s=layout.spawnAt(options.progress.position),scene=new T.Scene();scene.background=new T.Color('#96aeb5');
 const renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
 renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.16;
 const root=el('div','position:absolute;inset:0;overflow:hidden;background:#18323b;touch-action:none;color:'+CREAM+';font-family:system-ui');
 renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';
 renderer.domElement.setAttribute('aria-label','3D Millmere Records House');root.append(renderer.domElement);host.append(root);
 const camera=new T.PerspectiveCamera(55,1,.08,80),look=new T.Vector3(s.x,F+1.25,-s.n),desired=new T.Vector3(),target=new T.Vector3(),keys=new Set(),listeners=[],materials=new Set(),textures=new Set();
 let hero=null,dead=false,raf=0,resize=null,stage=options.progress.stage,active=!document.hidden&&window.__madgerNativeActive!==false,orbit=0,pitch=5.9,zoom=6.8,joy={x:0,n:0},joyId=null,dragId=null,dragX=0,dragY=0,sprint=false,last=0,lastSaved=position(s),saveAt=0,lastRoom=layout.roomAt(s.x,s.n),uiAt=0,pressureHistory=[],density=1.5,frames=0,lastInteract=-100,exiting=false;
 const sessionId='millmere-records-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_SETTLEMENT_FRAME',(...args)=>console.info(...args));
 const listen=(t,n,f,o)=>{t.addEventListener(n,f,o);listeners.push(()=>t.removeEventListener(n,f,o));};
 const save=(force=false)=>{if(exiting)return;const p=position(s);if(force||Math.hypot(p[0]-lastSaved[0],p[1]-lastSaved[1])>.06){lastSaved=p;options.onPosition(p);}};
 const dispose=()=>{
  if(dead)return;dead=true;cancelAnimationFrame(raf);resize?.disconnect();listeners.splice(0).forEach(f=>f());hero?.dispose();hero=null;
  const geometry=new Set();scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.geometry)geometry.add(o.geometry);if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));});geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());renderer.dispose();renderer.forceContextLoss();root.remove();
  if(window.madgerSettlementDiagnostics?.sessionId===sessionId)delete window.madgerSettlementDiagnostics;
 };
 listen(signal,'abort',dispose,{once:true});
 try{
  const std=p=>{const m=new T.MeshStandardMaterial(p);materials.add(m);return m;};
  const m={floor:std({color:'#c4b191',roughness:.85}),closedFloor:std({color:'#4b5a60',roughness:1}),brick:std({color:'#8e624b',roughness:.94}),cutaway:std({color:'#b98e76',roughness:.95}),door:std({color:'#355c65',roughness:.78}),marker:std({color:GOLD,emissive:'#996d20',emissiveIntensity:.65})};
  scene.add(new T.HemisphereLight('#d6e8ff','#7f6249',2.4));const sun=new T.DirectionalLight('#ffe0ae',2.5);sun.position.set(-10,18,6);scene.add(sun);
  const records=buildMillmereRecords(scene,layout,m);
  for(const marker of records.markers){marker.material=marker.material.clone();materials.add(marker.material);}
  // Readable, provisional wayfinding plaques rather than invented canon fixtures.
  const signs=MILLMERE_STATIONS.map(station=>{
   const c=document.createElement('canvas');c.width=512;c.height=128;
   const g=c.getContext('2d');g.fillStyle='#18323b';g.fillRect(0,0,512,128);
   g.strokeStyle=GOLD;g.lineWidth=5;g.strokeRect(5,5,502,118);
   g.fillStyle='#b3d9d5';g.font='bold 22px system-ui';g.textAlign='center';g.fillText('MILLMERE / RECORDS HOUSE',256,36);
   g.fillStyle=CREAM;g.font='bold 32px system-ui';g.fillText(station.name.toUpperCase(),256,86,470);
   const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;textures.add(texture);
   const material=new T.SpriteMaterial({map:texture,depthTest:true,depthWrite:false});materials.add(material);
   const sign=new T.Sprite(material);sign.position.set(station.at[0],F+2.65,-station.at[1]);sign.scale.set(2.6,.65,1);scene.add(sign);return sign;
  });
  hero=new MadgerHero(scene,()=>0,null,()=>0);
  const top=el('div','position:absolute;top:12px;left:12px;right:12px;display:flex;flex-direction:column;gap:8px;pointer-events:none;'),header=el('div','display:flex;gap:8px;align-items:flex-start;'),title=el('div','flex:1;min-width:0;background:#142e39ed;border:1px solid #829b9c;border-radius:11px;padding:10px;');
  title.append(el('div','font-size:11px;font-weight:900;color:'+GOLD+';letter-spacing:1px;','MADGER / MILLMERE'));
  const task=el('div','font-weight:800;font-size:15px;margin-top:4px;');task.setAttribute('aria-label','Millmere records objective');
  const location=el('div','font-size:11px;color:#b3d9d5;margin-top:5px;');title.append(task,location);
  const map=el('canvas','width:122px;height:110px;border:1px solid #829b9c;border-radius:9px;');map.width=244;map.height=220;map.setAttribute('aria-label','Millmere Records House ground floor minimap');
  const status=el('div','padding:9px 11px;border-radius:11px;background:#122d39eb;border:1px solid #789797;font-size:12px;line-height:1.4;','Public ground-floor visit. Dispatch, archives, exterior and upper floor remain closed.');status.setAttribute('role','status');header.append(title,map);top.append(header,status);root.append(top);
  const joystick=el('div','position:absolute;left:16px;bottom:25px;width:126px;height:126px;border-radius:50%;border:2px solid #d4bc7b99;background:#102a369e;touch-action:none;');joystick.setAttribute('role','group');joystick.setAttribute('aria-label','360 degree movement joystick');
  const knob=el('div','position:absolute;left:40px;top:40px;width:42px;height:42px;border-radius:50%;background:linear-gradient(#c2d2c1,#617f85);border:2px solid #e4d9a2;pointer-events:none;');joystick.append(knob);root.append(joystick);
  const controls=el('div','position:absolute;right:14px;bottom:25px;display:flex;flex-direction:column;gap:8px;width:145px;'),interact=button('INTERACT'),run=button('SPRINT'),exit=button('LEAVE RECORDS HOUSE');interact.style.background='linear-gradient(#ffe3a0,#c7953e)';interact.style.color='#16291d';run.setAttribute('aria-pressed','false');controls.append(interact,run,exit);root.append(controls);
  root.append(el('div','position:absolute;bottom:5px;left:10px;right:10px;text-align:center;font-size:10px;pointer-events:none;','WASD / arrows · E interact · Shift sprint'));
  const clearJoy=()=>{joyId=null;joy={x:0,n:0};knob.style.transform='';},clearInput=()=>{keys.clear();clearJoy();dragId=null;s.vx=0;s.vn=0;};
  const updateHud=()=>{const station=layout.nearestStation(s),goal=MILLMERE_STATIONS[stage===0?0:1];task.textContent=objective(stage);task.dataset.stage=String(stage);location.textContent=layout.roomAt(s.x,s.n)+' · +1.2 m · '+Math.round(Math.hypot(s.x-goal.at[0],s.n-goal.at[1]))+' m to objective';interact.disabled=!station||exiting;interact.setAttribute('aria-label',station?'Interact with '+station.name:'Interact with a nearby station');interact.textContent=station?.id==='departure'?'RETURN TO ATLAS':station?'READ NOTICES':'INTERACT';drawMap(map,layout,s,stage);};
  const blocked=()=>exiting||!active||options.isSaveBlocked();
  const leave=async mode=>{if(exiting||options.isSaveBlocked())return;exiting=true;clearInput();try{if(!await options.onExit(mode,position(s))&&!dead){exiting=false;status.textContent='Save not confirmed. Retry before leaving.';}}catch{if(!dead){exiting=false;status.textContent='Save interrupted. Retry before leaving.';}}};
  const doInteract=()=>{if(blocked()||s.clock-lastInteract<.25)return;const station=layout.nearestStation(s);if(!station)return;lastInteract=s.clock;const reply=options.onInteract(station.id,position(s));if(!reply)return;stage=reply.stage;status.textContent=reply.message;updateHud();if(reply.open)void leave(reply.open);};
  const updateJoy=e=>{const b=joystick.getBoundingClientRect(),dx=(e.clientX-b.left-b.width/2)/48,dy=(e.clientY-b.top-b.height/2)/48,mag=Math.max(1,Math.hypot(dx,dy));joy={x:dx/mag,n:-dy/mag};knob.style.transform='translate('+joy.x*42+'px,'+(-joy.n*42)+'px)';};
  listen(joystick,'pointerdown',e=>{if(blocked()||joyId!==null)return;joyId=e.pointerId;joystick.setPointerCapture(joyId);updateJoy(e);});
  listen(joystick,'pointermove',e=>{if(joyId===e.pointerId)updateJoy(e);});listen(joystick,'pointerup',e=>{if(joyId===e.pointerId)clearJoy();});listen(joystick,'pointercancel',clearJoy);listen(joystick,'lostpointercapture',clearJoy);
  listen(renderer.domElement,'pointerdown',e=>{if(blocked()||dragId!==null)return;dragId=e.pointerId;renderer.domElement.setPointerCapture(dragId);dragX=e.clientX;dragY=e.clientY;});
  listen(renderer.domElement,'pointermove',e=>{if(e.pointerId!==dragId)return;orbit-=(e.clientX-dragX)*.007;pitch=clamp(pitch+(e.clientY-dragY)*.025,4.6,8);dragX=e.clientX;dragY=e.clientY;});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])listen(renderer.domElement,name,()=>{dragId=null;});
  listen(renderer.domElement,'wheel',e=>{e.preventDefault();zoom=clamp(zoom+e.deltaY*.015,5.2,9);},{passive:false});
  const movementKeys=['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright','shift','e'];
  listen(window,'keydown',e=>{if(blocked()||e.target?.closest?.('input,textarea,select'))return;const k=e.key.toLowerCase();if(!movementKeys.includes(k))return;e.preventDefault();keys.add(k);if(k==='e'&&!e.repeat)doInteract();});
  listen(window,'keyup',e=>keys.delete(e.key.toLowerCase()));listen(interact,'click',doInteract);listen(run,'click',()=>{if(blocked())return;sprint=!sprint;run.setAttribute('aria-pressed',String(sprint));run.textContent=sprint?'WALK':'SPRINT';});listen(exit,'click',()=>void leave('close'));listen(window,'madger-native-back',()=>void leave('close'));
  const setActive=value=>{active=value;last=0;pressureHistory=[];clearInput();if(!active)save(true);};
  listen(window,'blur',()=>setActive(false));listen(window,'focus',()=>setActive(!document.hidden&&window.__madgerNativeActive!==false));listen(document,'visibilitychange',()=>setActive(!document.hidden&&window.__madgerNativeActive!==false));listen(window,'madger-native-lifecycle',e=>setActive(Boolean(e.detail?.active)&&!document.hidden));listen(window,'pagehide',()=>save(true));
  listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();save(true);options.onError('Millmere graphics interrupted. Your latest checkpoint is held.');dispose();});
  const viewSize=new T.Vector2(),size=()=>{if(dead)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));renderer.getSize(viewSize);if(viewSize.x!==w||viewSize.y!==h||renderer.getPixelRatio()!==ratio)renderer.setDrawingBufferSize(w,h,ratio);if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}};
  resize=new ResizeObserver(size);resize.observe(host);size();camera.position.set(s.x,F+pitch,-s.n+zoom);updateHud();
  const tick=now=>{
   if(dead)return;raf=requestAnimationFrame(tick);const raw=last?now-last:0,dt=hubFrameSeconds(raw);last=now;if(!active)return;if(blocked()||raw>1500){clearInput();last=0;if(blocked())return;}
   const pressure=hubRenderPressure(pressureHistory,raw);if(pressure!==null){const next=hubRenderDensity(pressure>100?Math.min(density,renderer.getPixelRatio()):density,pressure);if(next!==density){density=next;size();}}
   const ix=joy.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),yn=joy.n+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),before=s.distance;
   if(dt>0)stepMillmere(s,{x:ix*Math.cos(orbit)-yn*Math.sin(orbit),n:ix*Math.sin(orbit)+yn*Math.cos(orbit),sprint:sprint||keys.has('shift')},dt,layout);
   hero.update({id:'millmere',board:'overgrown',route:'main',mode:s.distance-before>.0008?'running':'ready',distance:s.distance,x:0,vx:0,y:0,speed:Math.hypot(s.vx,s.vn),slide:0,slideAge:0,time:s.clock},s.clock,options.calm);
   hero.root.position.set(s.x,F-.125,-s.n);hero.root.rotation.y=s.heading;hero.root.updateMatrixWorld(true);hero.shadow.position.set(s.x,F+.025,-s.n);
   records.markers.forEach((marker,i)=>{marker.material.color.set(i===(stage===0?0:1)?GOLD:'#7ba5aa');});
   const f=1-Math.exp(-Math.min(dt,.1)*6);desired.set(s.x+Math.sin(orbit)*zoom,F+pitch,-s.n+Math.cos(orbit)*zoom);target.set(s.x+s.vx*.12,F+1.25,-s.n-s.vn*.12);camera.position.lerp(desired,f||1);look.lerp(target,f||1);camera.lookAt(look);const cutaway=records.upper.update(camera,s);signs.forEach((sign,i)=>{sign.visible=stage<2&&i===(stage===0?0:1);});renderer.render(scene,camera);frames++;const renderedAt=Date.now();
   if(now-uiAt>150){uiAt=now;updateHud();}
   const room=layout.roomAt(s.x,s.n),snapshot={sessionId,mode:'settlement',place:'millmere',space:'records',room,floor:0,active,position:position(s),velocity:[s.vx,s.vn],input:[ix,yn],distance:s.distance,stage,station:layout.nearestStation(s)?.id??null,renderedFrames:frames,frameMs:raw,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,upperWallsHidden:cutaway.hidden,upperWallsTotal:cutaway.total};
   window.madgerSettlementDiagnostics={...snapshot,heading:s.heading,frameAt:performance.now(),simulationSeconds:dt,pixelRatio:renderer.getPixelRatio()};
   if(window.MadgerNative)nativeReceipt(now,renderedAt,Date.now(),{...snapshot,active:active&&!document.hidden&&window.__madgerNativeActive!==false},Math.hypot(s.vx,s.vn)>.01||Math.hypot(ix,yn)>.01);
   if(room!==lastRoom){lastRoom=room;save(true);}if(now-saveAt>8000){saveAt=now;save();}
  };
  raf=requestAnimationFrame(tick);return {dispose:()=>{save(true);dispose();},snapshot:()=>position(s)};
 }catch(e){dispose();throw e;}
}
if(typeof window!=='undefined')window.madgerMountMillmere=mountMillmere;
