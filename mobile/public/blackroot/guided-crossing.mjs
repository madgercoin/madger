// SITE-02 spring field exercise. Coordinates in metres, north is negative
// Three.js Z. Marked path only. Practice owns no saves or travel receipts.
import * as T from './vendor/build/three.module.js';
import {MadgerHero} from './madger-hero.mjs';
import {buildRavine} from './root-ravine.mjs';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const ridge=[[-10,38.4],[-20,38.4],[-20,0],[-20,-30],[10,-30],[45,-30],[80,0]];
const legs=ridge.slice(1).map(([x,n],i)=>{
 const [a,b]=ridge[i],length=Math.hypot(x-a,n-b);
 return {x:a,n:b,dx:(x-a)/length,dn:(n-b)/length,length};
});
export const south=legs.slice(0,4).reduce((n,l)=>n+l.length,0),east=south+35;
export const finish=legs.reduce((n,l)=>n+l.length,0);
const posts=[{d:22,side:1},{d:40,side:-1},{d:65,side:1},{d:92,side:-1},{d:south+9,side:1},{d:south+24,side:-1},{d:east+15,side:1},{d:east+33,side:-1}];
export function crossingPoint(d,offset=0){
 d=clamp(d,0,finish);
 for(let i=0;i<legs.length;i++){
  const {x,n,dx,dn,length}=legs[i];
  if(d<=length||i===legs.length-1){
   // Follow the tangent around a turn. Keep the lateral offset continuous
   // through the shared vertex without cutting the path's centreline.
   const edge=Math.min(d,length-d),lateral=offset*clamp(edge/2,0,1);
   return {x:x+dx*d+dn*lateral,n:n+dn*d-dx*lateral,dx,dn};
  }
  d-=length;
 }
}
// The hut backs the starting point. Pull the camera in until it has cleared the porch.
export const crossingBoom=d=>4.3+1.9*clamp(d/4,0,1);
export function startExercise(day){
 if(!Number.isSafeInteger(day)||day<0)throw Error('Invalid practice day');
 return {day,phase:'brief',d:0,lateral:0,speed:0,elapsed:0,marks:0,missed:0,tries:0,exposure:0,clock:0,stamp:null,bankMarks:0};
}
export function inspect(s,span){
 if(s.phase!=='brief')return;
 if(span!=='south'){s.phase='denied';return;}
 s.stamp={span,day:s.day};s.phase='approach';
}
export function windAt(t){
 const cycle=t%5.5;
 return cycle<2.9?'clear':cycle<4?'warning':'gust';
}
export function stepExercise(s,input,seconds){
 if(!['approach','cross','return'].includes(s.phase)||!Number.isFinite(seconds)||seconds<=0)return;
 if(s.stamp?.day!==s.day||s.stamp?.span!=='south'){s.phase='denied';return;}
 let left=Math.min(seconds,.1);
 while(left>1e-7){
  const dt=Math.min(1/90,left);left-=dt;
  const onBridge=s.phase==='cross';
  const steer=Number.isFinite(input.steer)?clamp(input.steer,-1,1):0;
  const braced=Boolean(input.brace);
  s.elapsed+=dt;
  if(onBridge)s.clock+=dt;
  const gust=onBridge&&windAt(s.clock)==='gust';
  s.exposure=clamp(s.exposure+(gust&&!braced?dt*1.5:-dt*.95),0,1);
  if(s.exposure>=1){
   // Stop the attempt at the west bank. No descent or new route is implied.
   s.phase='retry';s.speed=0;s.tries++;return;
  }
  const target=braced?0:onBridge?3.7:6.2;
  s.speed+=(target-s.speed)*(1-Math.exp(-dt*(braced?18:8)));
  if(!braced)s.lateral+=(steer*.78-s.lateral)*(1-Math.exp(-dt*9));
  const before=s.d;
  s.d=Math.min(finish,s.d+dt*s.speed);
  if(s.phase==='approach'&&s.d>=south){s.phase='cross';s.bankMarks=s.marks;s.d=south;s.clock=0;s.speed=0;}
  else if(onBridge&&s.d>=east){s.phase='return';s.d=east;s.exposure=0;}
  for(const p of posts)if(before<p.d&&s.d>=p.d){
   if(p.side*s.lateral>.24)s.marks++;else s.missed++;
  }
  if(s.d>=finish){s.phase='complete';s.speed=0;return;}
 }
}
export function retrySpan(s){
 if(s.phase!=='retry')return;
 const awarded=s.bankMarks;
 if(!Number.isInteger(awarded)||awarded<0||awarded>4){Object.assign(s,startExercise(s.day));return;}
 Object.assign(s,{phase:'cross',d:south,clock:0,speed:0,lateral:0,exposure:0,marks:awarded,missed:4-awarded});
}
function badge(T,group){
 const halo=new T.Mesh(new T.TorusGeometry(.34,.04,7,24),new T.MeshBasicMaterial({color:0xffdf7a}));
 const stamp=new T.Mesh(new T.OctahedronGeometry(.24),new T.MeshStandardMaterial({color:0xffb234,emissive:0xbe6614,roughness:.25}));
 const sprite=new T.Group();sprite.add(halo,stamp);group.add(sprite);return sprite;
}
export function mountCrossing(host,day,calm,close,onError=close){
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(51,1,.08,180);
 const signal=new AbortController(),on=(target,name,fn)=>target.addEventListener(name,fn,{signal:signal.signal});
 const elm=(parent,tag,style,txt='')=>{const e=document.createElement(tag);e.style.cssText=style;e.textContent=txt;parent.append(e);return e;};
 const root=elm(host,'div','position:absolute;inset:0;isolation:isolate;background:#132d29;overflow:hidden;touch-action:none;user-select:none;color:#fff4d6;font:600 14px/1.45 system-ui;');
 let renderer,hero,frame=null,dead=false,releaseInputs=()=>{};
 const dispose=()=>{
  if(dead)return;dead=true;
  // Keep draining the remaining resources if a WebGL disposal listener throws.
  const attempt=fn=>{try{fn();}catch(error){console.warn('Crossing cleanup failed',error);}};
  attempt(()=>signal.abort());attempt(releaseInputs);
  if(frame!==null)attempt(()=>cancelAnimationFrame(frame));
  frame=null;attempt(()=>root.remove());attempt(()=>hero?.dispose());
  const retired=new Set();
  const retire=v=>{if(v&&!retired.has(v)){retired.add(v);attempt(()=>v.dispose?.());}};
  attempt(()=>scene.traverse(o=>{retire(o.geometry);for(const m of [o.material].flat())if(m){for(const v of Object.values(m))if(v?.isTexture)retire(v);retire(m);}if(o.isInstancedMesh)retire(o);}));
  attempt(()=>renderer?.dispose());attempt(()=>renderer?.forceContextLoss?.());
 };
 const leave=()=>{if(dead)return;dispose();close();};
 const fail=()=>{if(dead)return;dispose();onError('The 3D view was interrupted. Reopen practice to try again.');};
 try{
  renderer=new T.WebGLRenderer({antialias:!calm,powerPreference:'high-performance',alpha:false});
  root.append(renderer.domElement);
  renderer.domElement.style.cssText='display:block;width:100%;height:100%;position:absolute;inset:0;z-index:-1;';
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
  scene.background=new T.Color(0xe0eed9);scene.fog=new T.FogExp2(0xb5d8c5,.018);
  scene.add(new T.HemisphereLight(0xfff9df,0xb7b48f,1.62));
  const sun=new T.DirectionalLight(0xffdc96,2.55);sun.position.set(-16,32,14);scene.add(sun);
  const rim=new T.DirectionalLight(0xc2f9ff,.85);rim.position.set(8,11,-18);scene.add(rim);
  buildRavine(T,scene);
  hero=new MadgerHero(scene,()=>0,null,()=>.33);
  const medallions=posts.map(({d,side})=>{
   const g=badge(T,scene),p=crossingPoint(d,side*.74);
   g.position.set(p.x,1.2,-p.n);g.rotation.y=Math.atan2(-p.dx,p.dn);return g;
  });
  const section='background:#0b2925ef;border:1px solid #819d77;border-radius:17px;padding:12px 15px;box-shadow:0 6px 25px #021b1866;';
  const bar=elm(root,'div','position:absolute;left:12px;right:12px;top:max(12px,env(safe-area-inset-top));display:flex;align-items:flex-start;gap:8px;');
  const stats=elm(bar,'div',section+'flex:1;max-width:420px;');
  const heading=elm(stats,'strong','display:block;color:#ffda86;font-size:11px;letter-spacing:1.3px;','WALKING ROOT CROSSING');
  const hint=elm(stats,'div','font-size:15px;');hint.setAttribute('aria-live','polite');
  const tally=elm(stats,'div','font-size:12px;color:#bee7d9;margin-top:4px;');
  const meter=elm(stats,'div','height:4px;border-radius:4px;background:#173934;margin-top:7px;overflow:hidden;');
  const fill=elm(meter,'div','height:100%;background:#ffd17c;');
  const button=(parent,txt,fn)=>{
   const e=elm(parent,'button','min-height:48px;border-radius:14px;background:linear-gradient(#fadb93,#dbac57);border:1px solid #ffe5b2;border-bottom:3px solid #866028;color:#132421;font:800 14px system-ui;padding:8px 13px;touch-action:none;',txt);
   e.type='button';if(fn)on(e,'click',event=>{if(foreground()&&!event.defaultPrevented)fn();});return e;
  };
  button(bar,'Exit',leave);
  const bottom='position:absolute;left:12px;right:12px;bottom:max(18px,env(safe-area-inset-bottom));max-width:440px;margin:auto;';
  const controls=elm(root,'div',bottom+'display:none;gap:8px;');
  let s=startExercise(day),stamp='',last=0,paused=false,hidden=false,focused=document.hasFocus?.()!==false,native=window.__madgerNativeActive!==false;
  const foreground=()=>!dead&&!document.hidden&&!hidden&&focused&&native&&window.__madgerNativeActive!==false;
  const enabled=()=>!paused&&foreground();
  const active=()=>['approach','cross','return'].includes(s.phase);
  const held=new Map(),contacts=new Map();
  const release=(b,id)=>{try{if(b.hasPointerCapture(id))b.releasePointerCapture(id);}catch{/* Already released by the browser. */}};
  const clear=()=>{
   held.clear();
   const captured=[...contacts];contacts.clear();
   for(const [id,b] of captured)release(b,id);
   for(const el of controls.children)el.style.filter='';
  };
  releaseInputs=clear;
  for(const [txt,key] of [['Left','a'],['Brace',' '],['Right','d']]){
   const b=button(controls,txt);b.style.flex=key===' '?'1.4':'1';b.style.minHeight='66px';
   const end=e=>{
    const id=e.pointerId;
    if(contacts.get(id)!==b)return;
    contacts.delete(id);held.delete(id);release(b,id);
    if(![...contacts.values()].includes(b))b.style.filter='';
   };
   on(b,'pointerdown',e=>{
    const id=e.pointerId;
    if(!enabled()||!active()||e.defaultPrevented||e.button!==0||contacts.has(id))return;
    e.preventDefault();
    // A short tap can expire before a slow frame handles pointerdown.
    // Arm the action only after the browser confirms capture.
    try{b.setPointerCapture(id);if(!b.hasPointerCapture(id))return;}catch{release(b,id);return;}
    contacts.set(id,b);held.set(id,key);b.style.filter='brightness(.7)';
   });
   on(b,'pointermove',e=>{if(e.pointerType!=='touch'&&!(e.buttons&1))end(e);});
   for(const type of ['pointerup','pointercancel','lostpointercapture'])on(b,type,end);
   on(b,'contextmenu',e=>e.preventDefault());
  }
  const pause=button(stats,'Pause',()=>{if(active()){paused=true;clear();}});pause.style.cssText+=';margin-top:6px;min-height:44px;padding:5px 12px;';
  const card=elm(root,'div',bottom+section+'max-height:66%;overflow-y:auto;box-sizing:border-box;');
  const message=elm(card,'div','line-height:1.5;margin-bottom:10px;');
  const actions=elm(card,'div','display:flex;gap:6px;flex-wrap:wrap;');
  function show(){
   const key=paused?'paused':s.phase;if(key===stamp)return;stamp=key;if(!active()||paused)clear();
   const playing=active()&&!paused;
   controls.style.display=playing?'flex':'none';card.style.display=playing?'none':'block';
   pause.style.display=playing?'block':'none';
   actions.replaceChildren();
   if(playing)return;
   const option=(title,fn)=>button(actions,title,()=>{if((paused?'paused':s.phase)===key)fn();});
   if(key==='paused'){message.textContent='The guide is waiting. Time and wind are paused.';option('Resume',()=>{paused=false;last=0;});}
   if(key==='brief'){
    message.textContent='Spring training · Day '+(day+1)+'. The guide inspected the span beside the two southern anchors. Choose that crossing. Follow the guide automatically. Hold Left or Right for gold seals. Hold Brace through each gust.';
    for(const name of ['North','Middle','South'])option(name,()=>{if(s.phase==='brief')inspect(s,name.toLowerCase());});
   }
   if(key==='denied'){message.textContent='That span has no current inspection. The guide will only sign off the southern crossing.';option('Review crossing',()=>{s=startExercise(day);});}
   if(key==='retry'){message.textContent='The wind caught you. Wait at the west anchor and brace as soon as the wind rises. Hold until the path clears.';option('Retry from anchor',()=>retrySpan(s));}
   if(key==='complete'){
    message.textContent='East ridge reached · '+s.marks+'/8 seals · '+s.elapsed.toFixed(1)+' s · '+s.tries+' retries. Training ends here. Your journey and calendar are unchanged.';
    option('Run again',()=>{s=startExercise(day);});option('Back to map',leave);
   }
  }
  const keyFor=e=>({ArrowLeft:'a',ArrowRight:'d',a:'a',d:'d',' ':' '})[e.key];
  on(window,'keydown',e=>{
   if(!enabled()||!active()||e.repeat||e.defaultPrevented||e.isComposing||e.metaKey||e.altKey||e.ctrlKey)return;
   if(e.key===' '&&e.target?.closest?.('button')&&!controls.contains(e.target))return;
   const key=keyFor(e);if(key){e.preventDefault();held.set(e.code,key);}
  });
  on(window,'keyup',e=>held.delete(e.code));
  const schedule=()=>{
   if(frame===null&&foreground())frame=requestAnimationFrame(tick);
  };
  // The outstanding callback may drain once after suspension. No new draws
  // are scheduled until every independent foreground gate is restored.
  const suspend=()=>{if(active())paused=true;clear();last=0;};
  on(window,'blur',()=>{focused=false;suspend();});on(window,'focus',()=>{focused=true;schedule();});
  on(window,'pagehide',()=>{hidden=true;suspend();});on(window,'pageshow',()=>{hidden=false;schedule();});
  on(document,'visibilitychange',()=>{if(document.hidden)suspend();else schedule();});
  on(window,'madger-native-lifecycle',e=>{native=!!e.detail?.active;if(!native)suspend();else schedule();});
  on(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();fail();});
  const goal=new T.Vector3(),eye=new T.Vector3(),aim=new T.Vector3();
  let w=0,h=0,angle=0,resetCamera=true,prevPhase='';
  function tick(now){
   frame=null;
   if(!foreground()){last=0;return;}
   try{
    const dt=last?clamp((now-last)/1000,0,.066):0;last=now;
    // Keep input and resize handling live on static panels without
    // submitting another full woodland frame until something changes.
    if((paused||!active())&&stamp===(paused?'paused':s.phase)&&root.clientWidth===w&&root.clientHeight===h){
     schedule();return;
    }
    const keys=[...held.values()];
    if(enabled())stepExercise(s,{steer:Number(keys.includes('d'))-Number(keys.includes('a')),brace:keys.includes(' ')},dt);
    show();
    const wind=s.phase==='cross'?windAt(s.clock):'clear';
    const prompt=wind==='warning'?'Wind rising · Brace now':wind==='gust'?'Gust · Keep bracing':s.phase==='cross'?'Clear · Release brace':s.phase==='approach'?'Follow the gold seals':s.phase==='return'?'Climb to the east ridge':'Canopy guide practice';
    if(hint.textContent!==prompt)hint.textContent=prompt;
    const text=(s.phase==='complete'?Math.ceil(finish):Math.floor(s.d))+' / '+Math.ceil(finish)+' m   ·   '+s.marks+' / 8 seals';
    if(tally.textContent!==text)tally.textContent=text;
    heading.style.color=wind==='clear'?'#ffda86':'#ffd3af';
    fill.style.width=(100*(wind==='clear'?s.d/finish:1-s.exposure))+'%';fill.style.background=wind==='clear'?'#ffd17c':'#ff957b';
    if(root.clientWidth!==w||root.clientHeight!==h){w=Math.max(1,root.clientWidth);h=Math.max(1,root.clientHeight);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,calm?1:1.7,Math.sqrt(1250000/(w*h))));renderer.setSize(w,h,false);}
    if(prevPhase==='retry'&&s.phase==='cross'||prevPhase==='complete'&&s.phase==='brief')resetCamera=true;
    prevPhase=s.phase;
    const p=crossingPoint(s.d,s.lateral),front=crossingPoint(s.d+3),rear=crossingPoint(s.d-1);
    const yaw=Math.atan2(-(front.x-rear.x),front.n-rear.n);
    const blend=resetCamera?1:1-Math.exp(-dt*8);
    angle+=Math.atan2(Math.sin(yaw-angle),Math.cos(yaw-angle))*blend;
    const v=active()&&!paused?s.speed:0;
    hero.update({id:'hub',board:'overgrown',route:'main',mode:v>.1?'running':'ready',distance:s.d,x:0,vx:0,y:0,slide:0,speed:v,hubGaitDelta:paused?0:dt,hubGaitSpeed:v},s.elapsed,calm);
    hero.root.position.set(p.x,.008,-p.n);hero.root.rotation.y=angle;hero.shadow.position.set(p.x,.038,-p.n);
    for(let i=0;i<posts.length;i++){const m=medallions[i];m.visible=posts[i].d>s.d;if(!calm)m.children[1].rotation.y=s.elapsed*1.8;}
    const boom=crossingBoom(s.d);
    eye.set(p.x+Math.sin(angle)*boom,3.45,-p.n+Math.cos(angle)*boom);
    camera.position.lerp(eye,blend);
    goal.set(p.x-Math.sin(angle)*2,1.32,-p.n-Math.cos(angle)*2);aim.lerp(goal,blend);
    camera.lookAt(aim);resetCamera=false;
    renderer.render(scene,camera);
    schedule();
   }catch{fail();}
  }
  schedule();return dispose;
 }catch(error){dispose();throw error;}
}
if(typeof window!=='undefined')window.madgerMountCrossing=mountCrossing;
