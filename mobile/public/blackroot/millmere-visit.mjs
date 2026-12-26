/* Public Records House visit. All movement uses measured layout; camera,
 * material colors, public notice markers and the task are game staging. */
import * as T from './vendor/build/three.module.js';
import {MadgerHero} from './madger-hero.mjs';
import {hubFrameSeconds,createSettlementCameraDamping,hubRenderDensity,hubRenderPressure,settlementHeadingChanged,drawSettlementHeading,createSettlementFrameGuard,createSettlementFrameLoop,bindSettlementPointer,bindSettlementWheel,createSettlementGuideCache,createSettlementStationCache,settlementCameraInput,createSettlementKeyboardState,createSettlementStageUpdater} from './hub-layout.mjs';
import {createSettlementPositionCheckpoint} from './hub-layout.mjs';
import {createMillmereLayout,MILLMERE_FLOOR as F,MILLMERE_ROOMS,MILLMERE_STATIONS,stepMillmere,createMillmereObjectiveGuide,millmereGuideCue,millmereGuideStick,MILLMERE_STICK_RADIUS,createMillmereHudCadence,syncMillmereControls} from './millmere-layout.mjs';
import {buildMillmereRecords} from './millmere-scene.mjs';
import {createMillmereMaterials,createMillmerePlaque} from './millmere-art.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';
import {createTextureLifetime,createSettlementMeshLifetime,createSettlementSurfaceLifetime} from './settlement-texture-lifetime.mjs';

const GOLD='#ffd37f',CREAM='#f9ecd3';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const el=(tag,style='',text='')=>{const e=document.createElement(tag);e.style.cssText=style;e.textContent=text;return e;};
function button(label){
 const b=el('button','min-height:48px;border-radius:10px;border:1px solid #a0b7b5;background:linear-gradient(#43636f,#203641);color:#f9ecd3;font:800 13px system-ui;padding:8px;touch-action:none;cursor:pointer;',label);b.type='button';return b;
}
const position=s=>[s.x,s.n,s.h];
const objective=stage=>stage===0?'Check public canal notices':stage===1?'Return to the Records House exit':'Public records visit complete';
function drawMap(canvas,layout,s,route){
 const g=canvas.getContext('2d');if(!g)return;
 const w=canvas.width,h=canvas.height,k=Math.min((w-20)/24,(h-26)/18),p=(x,n)=>[w/2+x*k,h/2-n*k];
 g.fillStyle='#102c38';g.fillRect(0,0,w,h);
 for(const r of layout.rooms){g.fillStyle=MILLMERE_ROOMS.includes(r.name)?'#bbab8a':'#485157';g.fillRect(...p(r.x,r.n+r.d),r.w*k,r.d*k);}
 for(const {box:[x,n,bw,bd]} of [...layout.wallSegments,...layout.closedDoors]){g.fillStyle='#e8debf';g.fillRect(...p(x-bw/2,n+bd/2),Math.max(1,bw*k),Math.max(1,bd*k));}
 if(route){
  g.strokeStyle=GOLD;g.lineWidth=3;g.lineJoin='round';g.lineCap='round';g.setLineDash([6,4]);g.beginPath();
  route.points.forEach(([x,n],i)=>{if(i===0)g.moveTo(...p(x,n));else g.lineTo(...p(x,n));});g.stroke();g.setLineDash([]);
  const [x,n]=route.points.at(-1);g.fillStyle=GOLD;g.beginPath();g.arc(...p(x,n),5,0,Math.PI*2);g.fill();
 }
 g.fillStyle=CREAM;g.beginPath();g.arc(...p(s.x,s.n),4,0,Math.PI*2);g.fill();drawSettlementHeading(g,p(s.x,s.n),s.heading);
 g.fillStyle=CREAM;g.font='12px system-ui';g.fillText('N ↑',4,13);
}
export async function mountMillmere(host,options,signal){
 if(signal.aborted)throw Error('Millmere loading cancelled.');
 const response=await fetch('/blackroot/canon/millmere-3.0.json',{signal});
 if(!response.ok)throw Error('The bundled Records House plan is unavailable.');
 const layout=createMillmereLayout(await response.json());if(signal.aborted)throw Error('Millmere loading cancelled.');
 const guide=createSettlementGuideCache(createMillmereObjectiveGuide(layout));
 const senseStation=createSettlementStationCache(layout.nearestStation);
 const s=layout.spawnAt(options.progress.position),scene=new T.Scene();scene.background=new T.Color('#96aeb5');
 let renderer=null,root=null;
 const cameraDamping=createSettlementCameraDamping();
 const camera=new T.PerspectiveCamera(55,1,.08,80),look=new T.Vector3(s.x,F+1.25,-s.n),desired=new T.Vector3(),target=new T.Vector3(),keys=createSettlementKeyboardState(),textures=createTextureLifetime(),meshResources=createSettlementMeshLifetime(textures),materials={add:meshResources.addMaterial};
 let hero=null,dead=false,frameLoop=null,pageHidden=false,resize=null,stage=options.progress.stage,active=!document.hidden&&window.__madgerNativeActive!==false,orbit=0,pitch=5.9,zoom=6.8,joy={x:0,n:0},dragX=0,dragY=0,sprint=false,last=0,saveAt=0,lastRoom=layout.roomAt(s.x,s.n),pressureHistory=[],density=1.5,frames=0,lastInteract=-100,exiting=false;
 const sessionId='millmere-records-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_SETTLEMENT_FRAME',(...args)=>console.info(...args));
 const checkpointPosition=createSettlementPositionCheckpoint(position(s),options.onPosition,0.06,2);
 const save=(force=false)=>{if(exiting)return;checkpointPosition(position(s),force);};
 const lifetime=createSettlementSurfaceLifetime({
  retire:()=>{dead=true;active=false;},checkpoint:()=>save(true),
  beforeListeners:[()=>frameLoop?.dispose(),()=>resize?.disconnect()],
  afterListeners:[
   ()=>{const owned=hero;hero=null;owned?.dispose();},
   ()=>meshResources.add(scene),()=>meshResources.dispose(),
   ()=>renderer?.dispose(),()=>renderer?.forceContextLoss(),()=>root?.remove(),
   ()=>{if(window.madgerSettlementDiagnostics?.sessionId===sessionId)delete window.madgerSettlementDiagnostics;}
  ]
 });
 const {listen,dispose}=lifetime;
 try{
  listen(signal,'abort',()=>dispose(),{once:true});
  if(signal.aborted)throw Error('Millmere loading cancelled.');
  renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.16;
  root=el('div','position:absolute;inset:0;overflow:hidden;background:#18323b;touch-action:none;color:'+CREAM+';font-family:system-ui');
  renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';
  renderer.domElement.setAttribute('aria-label','3D Millmere Records House');root.append(renderer.domElement);host.append(root);
  const m=createMillmereMaterials(renderer,materials,textures);
  scene.add(new T.HemisphereLight('#d6e8ff','#7f6249',2.4));const sun=new T.DirectionalLight('#ffe0ae',2.5);sun.position.set(-10,18,6);scene.add(sun);
  const records=buildMillmereRecords(scene,layout,m);
  for(const marker of records.markers){marker.material=marker.material.clone();materials.add(marker.material);}
  // Readable, provisional wayfinding plaques rather than invented canon fixtures.
  const signs=MILLMERE_STATIONS.map(station=>{
   const sign=createMillmerePlaque(station,textures,materials);sign.position.set(station.at[0],F+2.65,-station.at[1]);sign.scale.set(2.6,.65,1);scene.add(sign);return sign;
  });
  hero=new MadgerHero(scene,()=>0,null,()=>0);
  const top=el('div','position:absolute;top:12px;left:12px;right:12px;display:flex;flex-direction:column;gap:8px;pointer-events:none;'),header=el('div','display:flex;gap:8px;align-items:flex-start;'),title=el('div','flex:1;min-width:0;background:#142e39ed;border:1px solid #829b9c;border-radius:11px;padding:10px;');
  title.append(el('div','font-size:11px;font-weight:900;color:'+GOLD+';letter-spacing:1px;','MADGER / MILLMERE'));
  const task=el('div','font-weight:800;font-size:15px;margin-top:4px;');task.setAttribute('aria-label','Millmere records objective');
  const location=el('div','font-size:11px;color:#b3d9d5;margin-top:5px;');title.append(task,location);
  const map=el('canvas','width:122px;height:110px;border:1px solid #829b9c;border-radius:9px;');map.width=244;map.height=220;map.setAttribute('aria-label','Millmere Records House ground floor minimap');
  const status=el('div','padding:9px 11px;border-radius:11px;background:#122d39eb;border:1px solid #789797;font-size:12px;line-height:1.4;',stage>=2?'Canal notices reviewed. Explore the public rooms or return to the atlas.':stage===1?'Notices read. Return to the entrance to finish your visit.':'Read the canal notices, then return to the entrance.');status.setAttribute('role','status');header.append(title,map);top.append(header,status);root.append(top);
  const joystick=el('div','position:absolute;left:16px;bottom:25px;width:126px;height:126px;border-radius:50%;border:2px solid #d4bc7b99;background:#102a369e;touch-action:none;');joystick.setAttribute('role','group');joystick.setAttribute('aria-label','360 degree movement joystick');
  const knob=el('div','position:absolute;left:40px;top:40px;width:42px;height:42px;border-radius:50%;background:linear-gradient(#c2d2c1,#617f85);border:2px solid #e4d9a2;pointer-events:none;');joystick.append(knob);
  // The gold target indicates both direction and input strength, independently
  // of the moving knob. It is purely visual and never intercepts input.
  const bearingMarker=el('span','position:absolute;left:50%;top:50%;width:12px;height:12px;border-radius:50%;background:#ffd37f;border:2px solid #142e39;box-sizing:border-box;box-shadow:0 0 5px #ffd37f;pointer-events:none;z-index:1;');
  bearingMarker.setAttribute('aria-hidden','true');bearingMarker.dataset.millmereBearing='';bearingMarker.hidden=true;joystick.append(bearingMarker);root.append(joystick);
  const controls=el('div','position:absolute;right:14px;bottom:25px;display:flex;flex-direction:column;gap:8px;width:145px;'),interact=button('INTERACT'),run=button('SPRINT'),exit=button('LEAVE RECORDS HOUSE');interact.style.background='linear-gradient(#ffe3a0,#c7953e)';interact.style.color='#16291d';run.setAttribute('aria-pressed','false');controls.append(interact,run,exit);root.append(controls);
  root.append(el('div','position:absolute;bottom:5px;left:10px;right:10px;text-align:center;font-size:10px;pointer-events:none;',window.matchMedia('(pointer:coarse)').matches?'Stick to move · Drag to look · Pinch to zoom':'WASD / arrows · E interact · Shift sprint'));
  const clearInput=()=>{keys.clear();clearJoy();endDrag();s.vx=0;s.vn=0;};
  let lastMap=null,guidance=null;
  const blocked=()=>dead||exiting||!active||document.hidden||options.isSaveBlocked();
  const syncControls=(station=guidance?.station)=>syncMillmereControls(interact,run,exit,station,blocked());
  const updateProjection=()=>{
   const {route,pose,station,base,doorway}=guidance;
   const cue=millmereGuideCue(route,pose,station,camera.position,look,orbit);
   const bearing=millmereGuideStick(route,pose,station,camera.position,look,orbit,sprint||keys.has('shift'));
   if(bearingMarker.hidden===Boolean(bearing))bearingMarker.hidden=!bearing;
   if(bearing){
    const transform='translate(-50%,-50%) translate('+(bearing.x*MILLMERE_STICK_RADIUS).toFixed(2)+'px,'+(-bearing.n*MILLMERE_STICK_RADIUS).toFixed(2)+'px)';
    if(bearingMarker.style.transform!==transform)bearingMarker.style.transform=transform;
   }
   const where=base+(cue?' · '+cue+(bearing?(bearing.strength<.99?' · Ease stick to gold marker':' · Gold stick marker'):''):'')+(doorway?' · Walk at doorway':'');
   if(location.textContent!==where)location.textContent=where;
  };
  const refreshHud=()=>{
   const station=senseStation(s,stage),sample=guide(position(s),stage),route=sample.route,title=objective(stage);
   if(task.textContent!==title)task.textContent=title;
   if(task.dataset.stage!==String(stage))task.dataset.stage=String(stage);
   // The sampled route and station share one measured pose. Only reproject
   // that advisory direction between refreshes; actual station changes force
   // a fresh sample, so the visible interaction never uses an old station.
   const pose=position(s);
   guidance={route,pose,station,base:layout.roomAt(s.x,s.n)+' · '+(stage===2?'Free exploration':route?Math.ceil(route.distance)+' m walking route':'Route guide unavailable'),doorway:layout.doorwayWalkRecommended(pose)};
   const label=station?'Interact with '+station.name:'Interact with a nearby station',action=station?.id==='departure'?'RETURN TO ATLAS':station?'READ NOTICES':'INTERACT';
   syncControls(station);
   if(interact.getAttribute('aria-label')!==label)interact.setAttribute('aria-label',label);
   if(interact.textContent!==action)interact.textContent=action;
   if(!lastMap||lastMap.sample!==sample||lastMap.w!==map.width||lastMap.h!==map.height||settlementHeadingChanged(lastMap.heading,s.heading)){
    drawMap(map,layout,s,route);lastMap={sample,w:map.width,h:map.height,heading:s.heading};
   }
  };
  const updateHud=createMillmereHudCadence(refreshHud,updateProjection);
  const leave=async mode=>{
   try{
    if(blocked())return;
    exiting=true;clearInput();syncControls();
    let confirmed=false,message='Save not confirmed. Retry before leaving.';
    try{confirmed=await options.onExit(mode,position(s));}
    catch{message='Save interrupted. Retry before leaving.';}
    if(!confirmed&&!dead){exiting=false;syncControls();status.textContent=message;}
   }catch(error){
    if(!dead){exiting=false;frameGuard.fail(error);}
   }
  };
  const doInteract=()=>{try{if(blocked()||s.clock-lastInteract<.25)return;const station=layout.nearestStation(s);if(!station)return;lastInteract=s.clock;const reply=options.onInteract(station.id,position(s));if(!reply)return;stage=reply.stage;status.textContent=reply.message;updateHud(performance.now(),true,senseStation(s,stage)?.id??null);if(reply.open)void leave(reply.open);}catch(error){frameGuard.fail(error);}};
  const updateJoy=e=>{const b=joystick.getBoundingClientRect(),dx=(e.clientX-b.left-b.width/2)/MILLMERE_STICK_RADIUS,dy=(e.clientY-b.top-b.height/2)/MILLMERE_STICK_RADIUS,mag=Math.max(1,Math.hypot(dx,dy));joy={x:dx/mag,n:-dy/mag};knob.style.transform='translate('+joy.x*42+'px,'+(-joy.n*42)+'px)';};
  const clearJoy=bindSettlementPointer(listen,joystick,{blocked:blocked,start:e=>{updateJoy(e);},move:updateJoy,end:()=>{joy={x:0,n:0};knob.style.transform='';}});
  const endDrag=bindSettlementPointer(listen,renderer.domElement,{blocked:blocked,start:e=>{dragX=e.clientX;dragY=e.clientY;},move:e=>{orbit-=(e.clientX-dragX)*.007;pitch=clamp(pitch+(e.clientY-dragY)*.025,4.6,8);dragX=e.clientX;dragY=e.clientY;},pinch:(()=>{let baseline=zoom;return (factor,begin)=>{if(begin)baseline=zoom;zoom=clamp(baseline*factor,5.2,9);};})()});
  bindSettlementWheel(listen,renderer.domElement,{blocked:()=>blocked()||endDrag.isPinching(),adjust:delta=>{zoom=clamp(zoom+delta,5.2,9);}});
  listen(window,'keydown',e=>keys.press(e,blocked,doInteract));listen(window,'keyup',e=>keys.release(e),true);listen(window,'focusin',e=>keys.focus(e),true);listen(interact,'click',doInteract);listen(run,'click',()=>{if(blocked())return;sprint=!sprint;run.setAttribute('aria-pressed',String(sprint));run.textContent=sprint?'WALK':'SPRINT';});listen(exit,'click',()=>void leave('close'));
  const setActive=value=>{if(dead||active===value)return;active=value;last=0;pressureHistory=[];clearInput();syncControls();frameLoop?.setActive(active);if(!active)save(true);};
  let nativeActive=window.__madgerNativeActive!==false,focused=true;
  // Independent lifecycle gates: duplicate foreground hints must neither
  // restart suspended movement nor discard held input in a live frame.
  const syncActivity=()=>setActive(nativeActive&&focused&&!pageHidden&&!document.hidden);
  // Lifecycle event callbacks share the same fail-closed recovery as a draw.
  const guardedActivity=()=>frameGuard.wrap(syncActivity)();
  listen(window,'blur',()=>{focused=false;guardedActivity();});listen(window,'focus',()=>{focused=true;guardedActivity();});listen(document,'visibilitychange',guardedActivity);listen(window,'madger-native-lifecycle',e=>{nativeActive=Boolean(e.detail?.active);guardedActivity();});listen(window,'pagehide',()=>{pageHidden=true;guardedActivity();});listen(window,'pageshow',()=>{pageHidden=false;guardedActivity();});
  const frameGuard=createSettlementFrameGuard({isDead:()=>dead,pause:()=>{active=false;},checkpoint:()=>save(true),onError:message=>options.onError('Millmere graphics interrupted. '+message),dispose});
  lifetime.setEventErrorHandler(frameGuard.fail);
  listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();frameGuard.fail('WebGL context lost.');});
  const viewSize=new T.Vector2(),size=()=>{if(dead)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));renderer.getSize(viewSize);if(viewSize.x!==w||viewSize.y!==h||renderer.getPixelRatio()!==ratio)renderer.setDrawingBufferSize(w,h,ratio);if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}};
  resize=new ResizeObserver(frameGuard.wrap(size));resize.observe(host);size();camera.position.set(s.x,F+pitch,-s.n+zoom);updateHud(performance.now(),true,senseStation(s,stage)?.id??null);
  const updateObjectiveMarkers=createSettlementStageUpdater(stage=>{records.markers.forEach((marker,i)=>{marker.material.color.set(stage<2&&i===stage?GOLD:'#7ba5aa');});signs.forEach((sign,i)=>{sign.visible=stage<2&&i===(stage===0?0:1);});});
  const tick=frameGuard.wrap(now=>{
   if(dead||!active)return;if(document.hidden){syncActivity();return;}const raw=last?now-last:0,dt=hubFrameSeconds(raw);last=now;const inputBlocked=blocked();if(inputBlocked||raw>1500){clearInput();last=0;if(inputBlocked){syncControls();return;}}
   const pressure=hubRenderPressure(pressureHistory,raw);if(pressure!==null){const next=hubRenderDensity(density,pressure,renderer.getPixelRatio());if(next!==density){density=next;size();}}
   const ix=joy.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),yn=joy.n+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),before=s.distance;
   if(dt>0)stepMillmere(s,settlementCameraInput(ix,yn,sprint||keys.has('shift'),camera.position,look,orbit),dt,layout);
   hero.update({id:'millmere',board:'overgrown',route:'main',mode:s.distance-before>.0008?'running':'ready',distance:s.distance,x:0,vx:0,y:0,speed:Math.hypot(s.vx,s.vn),slide:0,slideAge:0,time:s.clock,hubGaitDelta:dt,hubGaitSpeed:dt>0?Math.max(0,s.distance-before)/dt:0},s.clock,options.calm,true);
   hero.root.position.set(s.x,F-.125,-s.n);hero.root.rotation.y=s.heading;hero.shadow.position.set(s.x,F+.025,-s.n);
   updateObjectiveMarkers(stage);
   const f=cameraDamping(dt);desired.set(s.x+Math.sin(orbit)*zoom,F+pitch,-s.n+Math.cos(orbit)*zoom);target.set(s.x+s.vx*.12,F+1.25,-s.n-s.vn*.12);camera.position.lerp(desired,f);look.lerp(target,f);camera.lookAt(look);const cutaway=records.upper.update(camera,s);const doorCutaway=records.upperDoors.update(camera,s);renderer.render(scene,camera);frames++;const renderedAt=Date.now();
   // Reuse this frame's station receipt for the visible interaction and diagnostics.
   const station=senseStation(s,stage);updateHud(now,false,station?.id??null);syncControls(station);
   const room=layout.roomAt(s.x,s.n),snapshot={sessionId,mode:'settlement',place:'millmere',space:'records',room,floor:0,active,position:position(s),velocity:[s.vx,s.vn],input:[ix,yn],distance:s.distance,stage,station:station?.id??null,renderedFrames:frames,frameMs:raw,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,upperWallsHidden:cutaway.hidden,upperWallsTotal:cutaway.total,upperDoorsHidden:doorCutaway.hidden,upperDoorsTotal:doorCutaway.total};
   window.madgerSettlementDiagnostics={...snapshot,heading:s.heading,frameAt:performance.now(),simulationSeconds:dt,pixelRatio:renderer.getPixelRatio()};
   if(window.MadgerNative)nativeReceipt(now,renderedAt,Date.now(),{...snapshot,active:active&&!document.hidden&&window.__madgerNativeActive!==false},Math.hypot(s.vx,s.vn)>.01||Math.hypot(ix,yn)>.01);
   if(room!==lastRoom){lastRoom=room;save(true);}if(now-saveAt>8000){saveAt=now;save();}
  });
  frameLoop=createSettlementFrameLoop(tick,requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window),frameGuard.fail);frameLoop.setActive(active);return {dispose:()=>dispose(true),snapshot:()=>position(s)};
 }catch(e){try{dispose();}catch{/* Preserve the original mount failure. */}throw e;}
}
if(typeof window!=='undefined')window.madgerMountMillmere=mountMillmere;
