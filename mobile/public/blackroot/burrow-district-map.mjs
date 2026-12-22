// Geographical map of the measured Burrow layout; advisory only, never moves a player.
import {CANON,STATIONS,STALLS,PUBLIC_COURTS,groundAt} from './hub-layout.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function mapTransform(w,h,zoom=1,center=[0,0]){
 const k=Math.min(w/620,h/460)*clamp(zoom,1,6);
 return {k,toPixel:([x,n])=>[w/2+(x-center[0])*k,h/2-(n-center[1])*k],
 toWorld:([x,y])=>[center[0]+(x-w/2)/k,center[1]-(y-h/2)/k]};
}
// Preserve the world coordinate under the two-finger midpoint as fingers
// translate and spread. Bounds apply to the resulting camera, not the pin.
export function pinchMap(w,h,zoom,center,from,to,scale){
 const next=clamp(zoom*scale,1,6);
 const anchor=mapTransform(w,h,zoom,center).toWorld(from);
 const k=mapTransform(w,h,next,center).k;
 return {zoom:next,center:[clamp(anchor[0]-(to[0]-w/2)/k,-300,300),clamp(anchor[1]+(to[1]-h/2)/k,-220,220)]};
}
export function waypointAt(x,n,preferredHeight=0){
 if(![x,n,preferredHeight].every(Number.isFinite))return null;
 // Choose the closest accessible elevation; never snap to a path or open a door.
 for(const h of [preferredHeight,0,6,12,18,...Object.values(CANON.nodes).map(p=>p[2])].sort((a,b)=>Math.abs(a-preferredHeight)-Math.abs(b-preferredHeight))){
  const y=groundAt(x,n,h);if(y!==null)return [x,n,y];
 }
 return null;
}
export function waypointDistance(state,p){return Math.hypot(state.x-p[0],state.n-p[1],state.h-p[2]);}
export function mountDistrictMap(parent,readState,onOpen,onClose){
 const doc=parent.ownerDocument;
 const el=(tag,text,style)=>{const e=doc.createElement(tag);e.textContent=text;e.style.cssText=style;return e;};
 const control=(text,fn)=>{const b=el('button',text,'min-height:44px;min-width:44px;background:#214439;color:#f8eed0;border:1px solid #9bb49b;border-radius:8px;font-weight:700;padding:8px;');b.type='button';b.addEventListener('click',fn);return b;};
 const panel=el('section','','position:absolute;inset:0;z-index:30;background:#142c25;color:#f8eed0;display:none;flex-direction:column;padding:12px;gap:8px;box-sizing:border-box;touch-action:none;');
 panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Burrow district map');panel.setAttribute('aria-modal','true');
 const header=el('div','','display:flex;align-items:center;justify-content:space-between;gap:8px;');
 const title=el('strong','The Burrow • district map','font-size:18px;');
 const canvas=el('canvas','','width:100%;min-height:0;flex:1;display:block;background:#233f32;touch-action:none;border:1px solid #728b73;border-radius:8px;');
 canvas.setAttribute('aria-label','Geographical map: tap public ground to set waypoint; drag to pan');canvas.tabIndex=0;canvas.setAttribute('aria-description','Pinch with two fingers to zoom around the midpoint.');
 const status=el('div','Tap accessible ground or choose a landmark.','font-size:13px;min-height:38px;');status.setAttribute('role','status');
 const controls=el('div','','display:flex;gap:6px;flex-wrap:wrap;');
 const select=el('select','','max-width:100%;min-height:44px;color:#f8eed0;background:#214439;border:1px solid #9bb49b;border-radius:6px;font-size:14px;');
 select.setAttribute('aria-label','Choose waypoint landmark');
 for(const s of [{id:'',name:'Select landmark'},...STATIONS]){const opt=el('option',s.name,'');opt.value=s.id;select.append(opt);}
 let open=false,zoom=1,center=[0,0],waypoint=null,drag=null,pinch=null,lastStatus='',invalid=false;
 const pointers=new Map();
 const clearGesture=()=>{pointers.clear();drag=null;pinch=null;};
 const close=()=>{if(!open)return;clearGesture();open=false;panel.style.display='none';onClose();};
 const openMap=()=>{if(open)return;open=true;panel.style.display='flex';onOpen();render();closeButton.focus();};
 const closeButton=control('Return to world',close);header.append(title,closeButton);
 const zoomBy=f=>{zoom=clamp(zoom*f,1,6);render();};
 controls.append(control('−',()=>zoomBy(1/1.5)),control('+',()=>zoomBy(1.5)),control('Center player',()=>{const s=readState();center=[s.x,s.n];render();}),control('Clear pin',()=>{waypoint=null;invalid=false;select.value='';render();}));
 panel.append(header,canvas,controls,select,status);parent.append(panel);
 function render(){
  if(!open)return;
  const w=Math.max(1,Math.round(canvas.clientWidth)),h=Math.max(1,Math.round(canvas.clientHeight));
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  const g=canvas.getContext('2d'),s=readState(),t=mapTransform(w,h,zoom,center),p=t.toPixel;
  g.fillStyle='#1a342a';g.fillRect(0,0,w,h);
  g.fillStyle='#536c46';g.beginPath();g.ellipse(...p([0,0]),300*t.k,220*t.k,0,0,Math.PI*2);g.fill();
  const rect=(x,n,width,depth,color)=>{g.fillStyle=color;const [a,b]=p([x-width/2,n+depth/2]);g.fillRect(a,b,width*t.k,depth*t.k);};
  const line=(pts,color,width)=>{g.strokeStyle=color;g.lineWidth=Math.max(1,width*t.k);g.lineCap='round';g.lineJoin='round';g.beginPath();pts.forEach((q,i)=>i?g.lineTo(...p(q)):g.moveTo(...p(q)));g.stroke();};
  line(CANON.water,'#5287a1',6);
  for(const c of PUBLIC_COURTS)rect(c.x,c.n,c.w,c.d,'#b7a47a');
  for(const r of CANON.routes)line([CANON.nodes[r.a],CANON.nodes[r.b]],r.mode==='stairs'?'#c1a77d':'#d5c6a2',r.width);
  for(const l of CANON.landmarks){if(!['BRW-01','BRW-12','BRW-13'].includes(l.id))rect(l.at[0],l.at[1],...l.size,l.at[2]>0?'#A18C70':'#806d56');}
  for(const [x,n,a,b] of STALLS)rect(x,n,a,b,'#694b39');
  // Explicit bridge footprints reappear above the water.
  for(const c of CANON.crossings){const ns=c.id==='BRW-C02';rect(c.at[0],c.at[1],ns?c.width:c.span,ns?c.span:c.width,'#e2cfa6');}
  g.font='600 11px system-ui';g.textAlign='center';g.lineWidth=3;g.strokeStyle='#22372a';g.fillStyle='#f6ecd4';
  for(const l of CANON.landmarks){const [x,y]=p(l.at);const label=l.name.replace(' & Tables','').replace(' & Trading Court','');if(zoom<1.5&&!['BRW-01','BRW-04','BRW-07','BRW-09','BRW-13','BRW-14'].includes(l.id))continue;g.strokeText(label,x,y-7);g.fillText(label,x,y-7);}
  if(waypoint){g.save();g.setLineDash([4,5]);line([[s.x,s.n],waypoint],'#f8d16b',1);g.restore();const [x,y]=p(waypoint);g.fillStyle='#ffdf74';g.beginPath();g.moveTo(x,y-9);g.lineTo(x+7,y);g.lineTo(x,y+9);g.lineTo(x-7,y);g.closePath();g.fill();}
  const [x,y]=p([s.x,s.n]);g.save();g.translate(x,y);g.rotate(-s.heading);g.fillStyle='#eaffff';g.strokeStyle='#174249';g.lineWidth=2;g.beginPath();g.moveTo(0,-9);g.lineTo(6,7);g.lineTo(0,4);g.lineTo(-6,7);g.closePath();g.fill();g.stroke();g.restore();
  g.textAlign='left';g.fillStyle='#fff4d5';g.fillText('N ↑',8,15);
  const scale=50*t.k;g.fillRect(8,h-18,scale,2);g.fillText('50 m',8,h-22);
  const text=invalid?'That location is not accessible public ground. Your previous pin is unchanged.':waypoint?('Waypoint: '+Math.round(waypointDistance(s,waypoint))+' m direct distance · elevation '+Math.round(waypoint[2])+' m. Dashed line is a bearing, not a walkable route.'):'Tap accessible ground or choose a landmark. Tan paths are guidance; blue is water.';
  if(text!==lastStatus){status.textContent=text;lastStatus=text;}
 }
 function choose(x,n,h){const pin=waypointAt(x,n,h);invalid=!pin;if(pin)waypoint=pin;render();}
 select.addEventListener('change',()=>{const st=STATIONS.find(s=>s.id===select.value);if(st)choose(...st.at);});
 // Pointer coordinates are mapped into canvas pixels, including CSS borders.
 const local=e=>{const r=canvas.getBoundingClientRect();return [e.clientX-r.left-canvas.clientLeft,e.clientY-r.top-canvas.clientTop];};
 const pair=()=>{const [a,b]=pointers.values();return {mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],span:Math.hypot(a[0]-b[0],a[1]-b[1])};};
 canvas.addEventListener('pointerdown',e=>{
  if(e.pointerType==='mouse'&&e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);const p=local(e);pointers.set(e.pointerId,p);
  if(pointers.size===1)drag={id:e.pointerId,p,center:[...center],moved:false};
  else{drag=null;pinch=pointers.size===2?pair():null;}
 });
 canvas.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const p=local(e);pointers.set(e.pointerId,p);
  if(pointers.size===2){
   const next=pair();
   if(pinch&&pinch.span>1&&next.span>1){const v=pinchMap(canvas.width,canvas.height,zoom,center,pinch.mid,next.mid,next.span/pinch.span);zoom=v.zoom;center=v.center;render();}
   pinch=next;return;
  }
  if(drag?.id!==e.pointerId)return;
  const dx=p[0]-drag.p[0],dy=p[1]-drag.p[1];
  if(Math.hypot(dx,dy)>5)drag.moved=true;
  if(drag.moved){const k=mapTransform(canvas.width,canvas.height,zoom,center).k;center=[clamp(drag.center[0]-dx/k,-300,300),clamp(drag.center[1]+dy/k,-220,220)];render();}
 });
 const finish=(e,tap)=>{
  if(!pointers.has(e.pointerId))return;
  const d=drag;const single=pointers.size===1;
  pointers.delete(e.pointerId);drag=null;pinch=null;
  if(pointers.size===2)pinch=pair();
  // A pinch or cancelled pointer can never become a waypoint tap on release.
  if(tap&&single&&d?.id===e.pointerId&&!d.moved){const p=local(e);if(Math.hypot(p[0]-d.p[0],p[1]-d.p[1])<=5){const [x,n]=mapTransform(canvas.width,canvas.height,zoom,center).toWorld(p);select.value='';choose(x,n,readState().h);}}
 };
 canvas.addEventListener('pointerup',e=>finish(e,true));
 for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>finish(e,false));
 canvas.addEventListener('wheel',e=>{e.preventDefault();zoomBy(e.deltaY<0?1.25:.8);},{passive:false});
 panel.addEventListener('keydown',e=>{
  if(e.key==='Escape'){e.preventDefault();close();}
  if(e.key==='Tab'){const items=[...panel.querySelectorAll('button,select,canvas')];const i=items.indexOf(doc.activeElement);if((e.shiftKey&&i===0)||(!e.shiftKey&&i===items.length-1)){e.preventDefault();items[e.shiftKey?items.length-1:0].focus();}}
  if(e.target===canvas&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();const amount=30/zoom;center=[clamp(center[0]+(e.key==='ArrowRight'?amount:e.key==='ArrowLeft'?-amount:0),-300,300),clamp(center[1]+(e.key==='ArrowUp'?amount:e.key==='ArrowDown'?-amount:0),-220,220)];render();}
  e.stopPropagation();
 });
 return {open:openMap,close,render,isOpen:()=>open,getWaypoint:()=>waypoint&&[...waypoint],dispose:()=>panel.remove()};
}
