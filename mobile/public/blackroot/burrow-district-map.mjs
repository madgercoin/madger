// Geographical map of the measured Burrow layout; advisory only, never moves a player.
import {CANON,DAY_GATE,STATIONS,STALLS,PUBLIC_COURTS,groundAt,waterAt} from './hub-layout.mjs';
import {buildingShellPlan,hearthShellPlan,gardenTerracePlan,createBurrowTerrainField} from './burrow-architecture.mjs';
import {createHubWaypointPlanner} from './hub-navigation.mjs';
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
 // A map pin may target a sloping public surface far above the player's
 // current height and between all surveyed node elevations. Derive exact
 // candidate heights from the same segment projection as groundAt, then
 // require that the normal actor-clearance query accepts that exact point.
 // Existing accepted pins retain their original elevation preference.
 let best=null,cost=Infinity;
 for(const e of CANON.routes){
  const a=CANON.nodes[e.a],b=CANON.nodes[e.b];
  if(a[2]===b[2])continue;
  const dx=b[0]-a[0],dn=b[1]-a[1];
  const t=clamp(((x-a[0])*dx+(n-a[1])*dn)/(dx*dx+dn*dn||1),0,1);
  if(Math.hypot(x-a[0]-dx*t,n-a[1]-dn*t)>e.width/2-.37)continue;
  const h=a[2]+(b[2]-a[2])*t;
  const y=groundAt(x,n,h),d=Math.abs(h-preferredHeight);
  if(y===h&&d<cost){best=[x,n,y];cost=d;}
 }
 return best;
}
export function waypointDistance(state,p){return Math.hypot(state.x-p[0],state.n-p[1],state.h-p[2]);}
// Cartographic labels share the measured geometry but never change it. Keep
// them inside the viewport and clear of the player, waypoint and scale bar.
const overviewIds=['BRW-01','BRW-04','BRW-07','BRW-09','BRW-14','BRW-13'];
const stationLandmarks={market:'BRW-01',workshop:'BRW-07',records:'BRW-09',training:'BRW-08',care:'BRW-11',tables:'BRW-02',garden:'BRW-04',store:'BRW-10',makers:'BRW-16',arrival:'BRW-13',gate:'BRW-14'};
const shortNames={'BRW-02':'Common House','BRW-07':'GW Workshop','BRW-10':'Trading Court','BRW-13':'Arrival Court','BRW-15':'Gate Relay','BRW-16':'Makers & Archive'};
const overlaps=(a,b)=>a[0]<b[2]+3&&a[2]+3>b[0]&&a[1]<b[3]+3&&a[3]+3>b[1];
export function districtScale(k,w){
 const metres=[1,2,5,10,20,50,100,200,500].filter(m=>m*k<=Math.min(100,w*.32)).at(-1)??1;
 return {metres,pixels:metres*k};
}
export function districtLabelLayout(w,h,zoom,project,measure,{player=null,waypoint=null,selected='',aim=false}={}){
 const occupied=[[3,2,34,22],[3,h-36,Math.max(44,districtScale(project([1,0])[0]-project([0,0])[0],w).pixels+13),h-7]];
 for(const pin of [player,waypoint])if(pin){const [x,y]=project(pin);occupied.push([x-11,y-12,x+11,y+12]);}
 if(aim)occupied.push([w/2-13,h/2-13,w/2+13,h/2+13]);
 const chosen=stationLandmarks[selected];
 const priority=id=>id===chosen?-2:id==='BRW-01'?-1:overviewIds.includes(id)?overviewIds.indexOf(id):20;
 const candidates=CANON.landmarks.filter(l=>zoom>=1.5||overviewIds.includes(l.id)||l.id===chosen).sort((a,b)=>priority(a.id)-priority(b.id));
 const labels=[];
 for(const l of candidates){
  const [x,y]=project(l.at);if(x<0||x>w||y<0||y>h)continue;
  const label=shortNames[l.id]??l.name;
  const width=Math.ceil(measure(label))+8,height=18;
  if(!Number.isFinite(width)||width>w-8||h<height+8)continue;
  const offsets=[[0,-19],[0,19],[18,0],[-18,0],[18,-19],[-18,-19],[18,19],[-18,19],[0,-40],[0,40],[0,-61],[0,61]];
  let placed=null;
  for(const [dx,dy] of offsets){
   const left=clamp(x+dx-width/2+(dx>0?width/2:dx<0?-width/2:0),4,w-width-4);
   const top=clamp(y+dy-height/2,4,h-height-4);
   const bounds=[left,top,left+width,top+height];
   if(occupied.some(b=>overlaps(bounds,b)))continue;
   placed={id:l.id,label,x:left+4,y:top+height/2,anchor:[x,y],bounds,selected:l.id===chosen};break;
  }
  if(placed){labels.push(placed);occupied.push(placed.bounds);}
 }
 return labels;
}
// Keep the map's layout and input in CSS pixels, independent of the
// backing-store resolution. Limit the allocation on high-DPI tablets.
export function districtRasterSize(w,h,dpr){
 if(!Number.isFinite(dpr)||dpr<=0)dpr=1;
 const ratio=Math.min(2,dpr,Math.sqrt(1200000/(w*h)));
 return [Math.max(1,Math.floor(w*ratio)),Math.max(1,Math.floor(h*ratio))];
}
// Distinguish surveyed district limits from the footprint of rendered walls.
// A landmark's complete envelope is not a solid building or an access rule.
export function districtStructurePlan(){
 const outlines=CANON.landmarks.filter(l=>!['BRW-01','BRW-12','BRW-13'].includes(l.id)).map(l=>({id:l.id,x:l.at[0],n:l.at[1],width:l.size[0],depth:l.size[1]}));
 const structures=[];
 const add=(id,kind,x,n,width,depth)=>structures.push({id,kind,x,n,width,depth});
 for(const l of CANON.landmarks){
  const [x,n]=l.at,[w,d]=l.size;
  if(['BRW-01','BRW-12','BRW-13','BRW-15'].includes(l.id))continue;
  if(l.id==='BRW-03'){for(const p of hearthShellPlan(l))add(l.id,'solid',p.x,p.n,p.width,p.depth);continue;}
  if(l.id==='BRW-04'){for(const p of gardenTerracePlan(x,n))add(l.id,'garden',p.x,p.n,p.width,p.depth);continue;}
  if(l.id==='BRW-08'){for(const side of [-1,1])add(l.id,'wall',x-6,n+side*(d/2-2),w*.65,.24);continue;}
  if(l.id==='BRW-14'){
   for(const side of [-1,1])add(l.id,'wall',x,n+side*9,24,.65);
   for(const p of DAY_GATE)add(l.id,'wall',p.at[0],-p.at[2],p.size[0],p.size[2]);
   continue;
  }
  const p=buildingShellPlan(l);
  if(l.id==='BRW-02'){
   add(l.id,'canopy',p.x,p.n,p.width+2,p.depth+2);
   for(const sx of [-1,1])for(const sn of [-1,1])add(l.id,'wall',p.x+sx*(p.width/2-1),p.n+sn*(p.depth/2-1),.55,.55);
  }else add(l.id,'solid',p.x,p.n,p.width,p.depth);
 }
 return {outlines,structures};
}
// One small, north-up colour plate per map. Evaluate the scenery field only on
// first open. Neither slope shading nor contour interpolation grants access.
function districtRelief(doc){
 const cols=90,rows=66,stride=cols+1,step=600/cols;
 const plate=doc.createElement('canvas');
 plate.width=cols*2;plate.height=rows*2;
 const ctx=plate.getContext?.('2d'),pixels=ctx?.createImageData?.(plate.width,plate.height);
 if(!pixels?.data||typeof ctx.putImageData!=='function')return null;
 const field=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 const grid=[],contours=[],groves=[];
 for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
  const x=i*step-300,n=220-j*step;
  const sample=field(x,n);
  grid.push(sample);
  // Small clusters of inked foliage are a relief symbol, never a destination.
  if(sample.relief>.75&&sample.height>.5&&((i*37+j*71+i*j*13)%41)<4&&x*x/90000+n*n/48400<.94)groves.push([x,n]);
 }
 for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
  const k=j*stride+i,a=grid[k],b=grid[k+1],c=grid[k+stride+1],d=grid[k+stride];
  const x=i*step-300,n=220-j*step,ha=a.height,hb=b.height,hc=c.height,hd=d.height;
  // Intersect both triangles on the terrain's SW–NE diagonal. All segments
  // share one batched stroke at draw time so they stay crisp under zoom.
  function trace(z,p,q,r){
   if((z<p[2])===(z<q[2])&&(z<p[2])===(z<r[2]))return;
   function edge(u,v){
    if((z<u[2])===(z<v[2]))return;
    const t=(z-u[2])/(v[2]-u[2]);
    contours.push(u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t);
   }
   edge(p,q);edge(q,r);edge(r,p);
  }
  for(let z=.45;z<Math.max(ha,hb,hc,hd);z+=.75){
   const ne=[x+step,n,hb],sw=[x,n-step,hd];
   trace(z,[x,n,ha],ne,sw);trace(z,ne,[x+step,n-step,hc],sw);
  }
  for(let v=0;v<2;v++)for(let u=0;u<2;u++){
   const fx=(u+.5)/2,fy=(v+.5)/2;
   const blend=key=>(1-fy)*((1-fx)*a[key]+fx*b[key])+fy*((1-fx)*d[key]+fx*c[key]);
   const soil=blend('soil'),damp=blend('damp'),height=blend('height'),relief=blend('relief');
   const dx=(hb-ha)*(1-fy)+(hc-hd)*fy,dy=(hd-ha)*(1-fx)+(hc-hb)*fx;
   const light=clamp((dx+dy)*37,-38,40)*relief+Math.max(0,height)*5;
   const grain=((k*37+u*23+v*71+k*k*11)%19)-9;
   const tint=light+grain*.6;
   const index=4*((2*j+v)*plate.width+2*i+u);
   pixels.data[index]=130+soil*31-relief*77-damp*71+tint;
   pixels.data[index+1]=153+soil*18-relief*43-damp*15+tint*.89;
   pixels.data[index+2]=93+soil*4-relief*11+damp*34+tint*.49;
   pixels.data[index+3]=255;
  }
 }
 ctx.putImageData(pixels,0,0);
 return {plate,contours,groves};
}

function drawField(g,t,w,h,relief){
 const [cx,cy]=t.toPixel([0,0]),rx=300*t.k,ry=220*t.k;
 g.save();
 g.fillStyle='#102e2d';g.fillRect(0,0,w,h);
 const grid=50*t.k;
 g.strokeStyle='#8db5a427';g.lineWidth=.6;g.beginPath();
 for(let x=cx%grid;x<w;x+=grid){g.moveTo(x,0);g.lineTo(x,h);}
 for(let y=cy%grid;y<h;y+=grid){g.moveTo(0,y);g.lineTo(w,y);}
 g.stroke();
 for(const offset of [11,4,0]){
  g.beginPath();g.ellipse(cx,cy,rx+offset,ry+offset,0,0,Math.PI*2);
  g.strokeStyle=offset===0?'#efcd86':offset===4?'#f5ce87a0':'#b1c9ac50';
  g.lineWidth=offset===0?3:1;g.stroke();
 }
 g.clip();
 if(!relief){g.fillStyle='#84965c';g.fillRect(0,0,w,h);g.restore();return;}
 g.imageSmoothingEnabled=true;
 g.drawImage(relief.plate,cx-rx,cy-ry,2*rx,2*ry);
 const {contours,groves}=relief;
 g.strokeStyle='#f4edbb69';g.lineWidth=.8;g.beginPath();
 for(let i=0;i<contours.length;i+=4){
  g.moveTo(cx+contours[i]*t.k,cy-contours[i+1]*t.k);
  g.lineTo(cx+contours[i+2]*t.k,cy-contours[i+3]*t.k);
 }
 g.stroke();
 for(const [x,n] of groves){
  const a=cx+x*t.k,b=cy-n*t.k,k=t.k;
  if(a< -10*k||a>w+10*k||b< -10*k||b>h+10*k)continue;
  for(const [dx,dy,r] of [[-3,0,4],[3,1,3.5],[0,-4,4.4]]){
   g.fillStyle='#1b5144aa';g.beginPath();g.arc(a+dx*k,b+dy*k,r*k,0,Math.PI*2);g.fill();
   g.fillStyle='#9fbe75af';g.beginPath();g.arc(a+(dx-1)*k,b+(dy-1.4)*k,r*.63*k,0,Math.PI*2);g.fill();
  }
 }
 g.restore();
}

// The crest and key fit in the unoccupied margins of a portrait overview.
// Compact or panned views always retain the north indicator and metric scale.
function drawMapKey(g,w,h,t){
 const [cx,cy]=t.toPixel([0,0]),ry=220*t.k;
 g.save();g.font='bold 11px system-ui';g.textBaseline='middle';g.textAlign='center';
 if(cy-ry>104&&Math.abs(cx-w/2)<1&&Math.abs(cy-h/2)<1){
  g.save();g.translate(cx,(cy-ry)/2);
  g.strokeStyle='#d5b574';g.lineWidth=1;
  for(const side of [-1,1]){
   g.beginPath();g.moveTo(45*side,0);g.lineTo(Math.min(w*.33,100)*side,0);g.stroke();
  }
  g.beginPath();g.arc(0,0,23,0,2*Math.PI);g.stroke();
  for(let i=0;i<8;i++){
   const r=i%2===0?26:16;
   for(const dir of [-1,1]){
    g.fillStyle=dir===1?'#f8dc9c':'#a97b45';g.beginPath();g.moveTo(0,0);g.lineTo(5*dir,-5);g.lineTo(0,-r);g.closePath();g.fill();
   }
   g.rotate(Math.PI/4);
  }
  g.fillStyle='#fff1c4';g.fillText('N',0,-36);g.fillText('S',0,36);g.fillText('W',-35,0);g.fillText('E',35,0);
  g.restore();
 }else{
  g.fillStyle='#0e302cde';g.fillRect(4,3,30,18);g.fillStyle='#fff1c4';g.fillText('N ↑',19,12);
 }
 if(h-cy-ry>100&&w>=280&&Math.abs(cx-w/2)<1&&Math.abs(cy-h/2)<1){
  const y=(cy+ry+h)/2-8;
  for(const [i,[name,color]] of [['Path','#ffe0a5'],['Water','#64dae1'],['Roof','#d8834f'],['Garden','#badd70']].entries()){
   const x=w/2+(i-1.5)*Math.min(78,(w-24)/4);
   g.fillStyle=color;g.fillRect(x-8,y-11,16,6);
   g.fillStyle='#f7edd4';g.fillText(name,x,y+10);
  }
 }
 const scale=districtScale(t.k,w);
 g.fillStyle='#0e302cde';g.fillRect(3,h-36,Math.max(41,scale.pixels+10),29);
 g.fillStyle='#fbebc2';g.fillRect(8,h-16,scale.pixels,2);
 for(const dx of [0,scale.pixels/2,scale.pixels-1])g.fillRect(8+dx,h-19,1,5);
 g.textAlign='left';g.fillText(scale.metres+' m',8,h-27);
 g.restore();
}

export function mountDistrictMap(parent,readState,onOpen,onClose,listen){
 const doc=parent.ownerDocument,win=doc.defaultView;
 const on=listen??((target,type,fn,options)=>target.addEventListener(type,fn,options));
 const el=(tag,text,style)=>{const e=doc.createElement(tag);e.textContent=text;e.style.cssText=style;return e;};
 const control=(text,fn)=>{const b=el('button',text,'min-height:44px;min-width:44px;background:#214439;color:#f8eed0;border:1px solid #9bb49b;border-radius:8px;font-weight:700;padding:8px;');b.type='button';on(b,'click',e=>{if(interactive()&&!e.defaultPrevented){clearGesture();fn();}});return b;};
 const panel=el('section','','position:absolute;inset:0;z-index:30;background:#142c25;color:#f8eed0;display:none;flex-direction:column;padding:12px;gap:8px;box-sizing:border-box;touch-action:none;');
 panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Burrow district map');panel.setAttribute('aria-modal','true');
 const header=el('div','','display:flex;align-items:center;justify-content:space-between;gap:8px;');
 const title=el('strong','The Burrow • district map','font-size:18px;');
 const canvas=el('canvas','','width:100%;min-height:0;flex:1;display:block;background:#233f32;touch-action:none;border:1px solid #728b73;border-radius:8px;');
 canvas.setAttribute('aria-label','Geographical map: tap public ground to set waypoint; drag to pan');canvas.tabIndex=0;canvas.setAttribute('aria-description','Pinch to zoom; arrow keys pan, Shift plus arrow moves one metre, Enter sets a waypoint at the center crosshair.');
 const status=el('div','Tap accessible ground or choose a landmark.','font-size:13px;min-height:38px;');status.setAttribute('role','status');
 const controls=el('div','','display:flex;gap:6px;flex-wrap:wrap;');
 const select=el('select','','max-width:100%;min-height:44px;color:#f8eed0;background:#214439;border:1px solid #9bb49b;border-radius:6px;font-size:14px;');
 select.setAttribute('aria-label','Choose waypoint landmark');
 for(const s of [{id:'',name:'Select landmark'},...STATIONS]){const opt=el('option',s.name,'');opt.value=s.id;select.append(opt);}
 let relief,routeSample=null;
 const planPin=createHubWaypointPlanner();
 // Pan and zoom reuse the exact stationary pose and pin sample.
 function pinRoute(s,p){
  if(!p){if(routeSample)planPin(s,null);routeSample=null;return null;}
  const key=[s.x,s.n,s.h,...p];
  if(!routeSample||key.some((v,i)=>v!==routeSample.key[i]))routeSample={key,route:planPin(s,p)};
  return routeSample.route;
 }
 let open=false,zoom=1,center=[0,0],waypoint=null,drag=null,pinch=null,lastStatus='',invalid=false;
 const pointers=new Map();let firstType=null,viewW=1,viewH=1,gestureOrigin=null;
 // Pointer events may arrive faster than the display refresh. Update the
 // camera immediately, but paint at most once per animation frame during
 // a drag/pinch. Flush on contact end; discrete controls remain synchronous.
 let paintTicket=null,gestureDirty=false;
 const cancelPaint=()=>{
  if(!paintTicket)return;
  const ticket=paintTicket;paintTicket=null;
  win.cancelAnimationFrame(ticket.id);
 };
 const paintGesture=()=>{
  gestureDirty=true;
  if(!interactive())return;
  if(typeof win?.requestAnimationFrame!=='function'||typeof win?.cancelAnimationFrame!=='function'){render();return;}
  if(paintTicket)return;
  const ticket={id:null};paintTicket=ticket;
  ticket.id=win.requestAnimationFrame(()=>{
   if(paintTicket!==ticket)return;
   paintTicket=null;
   if(interactive())render();
  });
 };
 const flushGesture=()=>{if(gestureDirty&&interactive())render();};
 const suspendGesture=()=>{clearGesture();cancelPaint();};
 const geometryCurrent=()=>Math.max(1,Math.round(canvas.clientWidth))===viewW&&Math.max(1,Math.round(canvas.clientHeight))===viewH;
 const {outlines,structures}=districtStructurePlan();
 let focused=doc.hasFocus?.()!==false,pageHidden=false,nativeActive=win?.__madgerNativeActive!==false;
 const interactive=()=>open&&focused&&!pageHidden&&!doc.hidden&&nativeActive&&win?.__madgerNativeActive!==false;
 const release=id=>{try{if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);}catch{}};
 const clearGesture=()=>{const owned=[...pointers.keys()];pointers.clear();drag=null;pinch=null;firstType=null;gestureOrigin=null;for(const id of owned)release(id);};
 // The host lifetime owns the external listeners. An interruption discards
 // contact identity; a later pointerup cannot create a new waypoint.
 if(listen&&win){
  on(win,'blur',()=>{focused=false;suspendGesture();});on(win,'focus',()=>{focused=true;flushGesture();});
  on(win,'pagehide',()=>{pageHidden=true;suspendGesture();});on(win,'pageshow',()=>{pageHidden=false;flushGesture();});
  on(doc,'visibilitychange',()=>{suspendGesture();flushGesture();});
  on(win,'madger-native-lifecycle',e=>{nativeActive=Boolean(e.detail?.active);if(!nativeActive)suspendGesture();else flushGesture();});
 }
 const close=()=>{if(!open)return;open=false;suspendGesture();gestureDirty=false;panel.style.display='none';onClose();};
 const openMap=()=>{if(open)return;clearGesture();open=true;panel.style.display='flex';onOpen();render();closeButton.focus();};
 const closeButton=control('Return to world',close);header.append(title,closeButton);
 const zoomBy=f=>{clearGesture();zoom=clamp(zoom*f,1,6);render();};
 controls.append(control('−',()=>zoomBy(1/1.5)),control('+',()=>zoomBy(1.5)),control('Center player',()=>{const s=readState();center=[s.x,s.n];render();}),control('Pin center',()=>chooseCenter()),control('Clear pin',()=>{waypoint=null;invalid=false;selectedLandmark='';select.value='';render();}));
 panel.append(header,canvas,controls,select,status);parent.append(panel);
 function render(){
  if(!open)return;
  cancelPaint();gestureDirty=false;
  const w=Math.max(1,Math.round(canvas.clientWidth)),h=Math.max(1,Math.round(canvas.clientHeight));
  if(viewW!==w||viewH!==h){clearGesture();viewW=w;viewH=h;}
  const [pixelW,pixelH]=districtRasterSize(w,h,win?.devicePixelRatio);
  if(canvas.width!==pixelW||canvas.height!==pixelH){canvas.width=pixelW;canvas.height=pixelH;}
  const g=canvas.getContext('2d'),s=readState(),t=mapTransform(w,h,zoom,center),p=t.toPixel;
  if(!g){status.textContent='Map graphics unavailable. Choose a landmark to set a waypoint.';return;}
  g.setTransform(pixelW/w,0,0,pixelH/h,0,0);
  if(relief===undefined)relief=districtRelief(doc);
  drawField(g,t,w,h,relief);
  const rect=(x,n,width,depth,color)=>{g.fillStyle=color;const [a,b]=p([x-width/2,n+depth/2]);g.fillRect(a,b,width*t.k,depth*t.k);};
  const line=(pts,color,width,edge=0)=>{g.strokeStyle=color;g.lineWidth=Math.max(1,width*t.k)+edge;g.lineCap='round';g.lineJoin='round';g.beginPath();pts.forEach((q,i)=>i?g.lineTo(...p(q)):g.moveTo(...p(q)));g.stroke();};
  const outline=(x,n,width,depth,color)=>{const [a,b]=p([x-width/2,n+depth/2]);g.strokeStyle=color;g.lineWidth=1;g.strokeRect(a,b,width*t.k,depth*t.k);};
  const disc=(x,y,r,color)=>{g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill();};
  g.save();g.setLineDash([3,3]);
  for(const a of outlines)outline(a.x,a.n,a.width,a.depth,'#394f39ca');
  g.restore();
  line(CANON.water,'#285f65',6,2.6);line(CANON.water,'#47b8c7',6);line(CANON.water,'#9fe7df',1.5);
  for(const c of PUBLIC_COURTS){
   rect(c.x,c.n,c.w,c.d,'#d9b477');outline(c.x,c.n,c.w,c.d,'#715236');
   outline(c.x,c.n,c.w-6,c.d-6,'#f7d895');
  }
  for(const r of CANON.routes)line([CANON.nodes[r.a],CANON.nodes[r.b]],'#705538',r.width,1.8);
  for(const r of CANON.routes)line([CANON.nodes[r.a],CANON.nodes[r.b]],r.mode==='stairs'?'#dfa467':'#ffe3a8',r.width);
  for(const {x,n,width,depth,kind} of structures){
   if(kind==='canopy'){outline(x,n,width,depth,'#ffe7a7');continue;}
   if(kind==='wall'){rect(x,n,width,depth,'#473b2f');continue;}
   if(kind==='garden'){
    rect(x,n,width,depth,'#51672d');
    for(let row=-1;row<=1;row++)rect(x,n+row*depth*.29,width-2,depth*.19,row?'#bbd773':'#9cbf55');
    outline(x,n,width,depth,'#445631');continue;
   }
   // Draw hipped roofs entirely within the measured shells.
   const [a,b]=p([x-width/2,n+depth/2]),rw=width*t.k,rh=depth*t.k,hip=Math.min(rw*.35,rh*.5);
   rect(x,n,width,depth,'#92482d');
   g.fillStyle='#d67d48';g.beginPath();g.moveTo(a,b);g.lineTo(a+rw,b);g.lineTo(a+rw-hip,b+rh/2);g.lineTo(a+hip,b+rh/2);g.closePath();g.fill();
   g.fillStyle='#f2aa65';g.beginPath();g.moveTo(a,b);g.lineTo(a+hip,b+rh/2);g.lineTo(a,b+rh);g.closePath();g.fill();
   g.fillStyle='#ffe0a1';g.fillRect(a+hip,b+rh/2-.5,rw-2*hip,1);
   outline(x,n,width,depth,'#553424');
  }
  disc(...p([0,0]),4.05*t.k,'#694e33');disc(...p([0,0]),3.42*t.k,'#5dc6d2');disc(...p([0,0]),1.2*t.k,'#cbfff8');
  for(const [x,n,a,b] of STALLS){rect(x,n,a,b,'#8c462d');rect(x,n+b/4,a,b/2,'#e0904d');}
  // Explicit bridge footprints reappear above the water.
  for(const c of CANON.crossings){
   const ns=c.id==='BRW-C02',a=ns?c.width:c.span,b=ns?c.span:c.width;
   rect(c.at[0],c.at[1],a,b,'#ffdc90');outline(c.at[0],c.at[1],a,b,'#755134');
   if(t.k>1)for(const u of [-3,0,3])rect(c.at[0]+(ns?0:u),c.at[1]+(ns?u:0),ns?a:.55,ns?.55:b,'#b77d44');
  }
  const walking=pinRoute(s,waypoint);
  if(waypoint){
   g.save();
   if(walking?.points.length>1){
    line(walking.points,'#49351c',0,4.8);line(walking.points,'#ffe566',0,2.4);
   }else if(!walking){
    // Unconnected public pin: muted bearing, never a walking-route claim.
    g.setLineDash([4,5]);const bearing=[[s.x,s.n],waypoint];
    line(bearing,'#493f35',0,2.7);line(bearing,'#c7c1b2',0,.8);
   }
   g.restore();
  }
  g.font='600 11px system-ui';g.textAlign='left';g.textBaseline='middle';
  const labels=districtLabelLayout(w,h,zoom,p,label=>g.measureText(label).width,{player:[s.x,s.n],waypoint,selected:select.value,aim:true});
  for(const label of labels){
   const [x,y]=label.anchor,[left,top,right,bottom]=label.bounds;
   const tx=clamp(x,left,right),ty=clamp(y,top,bottom);
   g.strokeStyle='#493d26';g.lineWidth=2.6;g.beginPath();g.moveTo(x,y);g.lineTo(tx,ty);g.stroke();
   g.strokeStyle='#ffe9bc';g.lineWidth=1;g.stroke();
   disc(x,y,3.2,'#463320');disc(x,y,2,'#ffe9bc');
  }
  for(const label of labels){
   const [left,top,right,bottom]=label.bounds;
   g.beginPath();
   if(g.roundRect)g.roundRect(left,top,right-left,bottom-top,5);
   else g.rect(left,top,right-left,bottom-top);
   g.fillStyle=label.selected?'#ffdf74':'#102f2b';g.fill();
   g.lineWidth=.9;g.strokeStyle=label.selected?'#553e1e':'#dec081';g.stroke();
   g.fillStyle=label.selected?'#362612':'#fff4d9';g.fillText(label.label,label.x,label.y);
  }
  if(waypoint){
   const [x,y]=p(waypoint);
   g.fillStyle='#ffe360';g.strokeStyle='#563812';g.lineWidth=2;g.beginPath();g.moveTo(x,y-9);g.lineTo(x+7,y);g.lineTo(x,y+9);g.lineTo(x-7,y);g.closePath();g.fill();g.stroke();
   disc(x,y,2,'#563812');
  }
  const [x,y]=p([s.x,s.n]);g.save();g.translate(x,y);g.rotate(-s.heading);
  disc(0,0,11,'#134a54');disc(0,0,9.5,'#238892');
  g.fillStyle='#f5ffff';g.strokeStyle='#133845';g.lineWidth=1.5;g.beginPath();g.moveTo(0,-9);g.lineTo(6,7);g.lineTo(0,4);g.lineTo(-6,7);g.closePath();g.fill();g.stroke();g.restore();
  // A screen-space reticle identifies the exact world point chosen by the
  // explicit center action. It remains separate from the player and pin.
  g.save();g.lineCap='round';g.beginPath();
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
   g.moveTo(w/2+dx*7,h/2+dy*7);g.lineTo(w/2+dx*12,h/2+dy*12);
  }
  g.strokeStyle='#142c25';g.lineWidth=3;g.stroke();g.strokeStyle='#fff4d9';g.lineWidth=1.2;g.stroke();g.restore();
  drawMapKey(g,w,h,t);
  const text=invalid?'That location is not accessible public ground. Your previous pin is unchanged.':waypoint?('Waypoint: '+Math.round(waypointDistance(s,waypoint))+' m direct distance · elevation '+Math.round(waypoint[2])+' m. '+(walking?Math.round(walking.distance)+' m advisory walk along surveyed paths.':'No surveyed walking route; dashed bearing only.')):'Tap ground, choose a landmark, or use Pin center. Tan: paths; brown: structures; green: gardens; dashes: districts.';
  if(text!==lastStatus){status.textContent=text;lastStatus=text;}
 }
 let selectedLandmark='';
 function choose(x,n,h,id=''){
  const pin=waypointAt(x,n,h);invalid=!pin;
  if(pin){waypoint=pin;selectedLandmark=id;}
  // A rejected tap must retain the previous pin AND its landmark label.
  select.value=selectedLandmark;render();
 }
 function chooseCenter(){clearGesture();choose(center[0],center[1],readState().h);}
 on(select,'change',()=>{if(!interactive()){select.value=selectedLandmark;return;}const st=STATIONS.find(s=>s.id===select.value);if(st){clearGesture();choose(...st.at,st.id);}else select.value=selectedLandmark;});
 // Pointer coordinates are mapped into canvas pixels, including CSS borders.
 const contentOrigin=()=>{const r=canvas.getBoundingClientRect();return [r.left,r.top,canvas.clientLeft,canvas.clientTop];};
 const local=(e,origin)=>[e.clientX-origin[0]-origin[2],e.clientY-origin[1]-origin[3]];
 const inside=p=>p[0]>=0&&p[0]<viewW&&p[1]>=0&&p[1]<viewH;
 // An unchanged canvas size does not imply an unchanged screen position.
 // A toolbar, safe-area or parent layout shift can move the canvas while a
 // contact is captured. Retire the gesture instead of interpreting the
 // layout shift as a drag, pinch or waypoint. Keep its last accepted camera.
 const originCurrent=origin=>gestureOrigin!==null&&origin.every((v,i)=>v===gestureOrigin[i]);
 const retireShift=()=>{clearGesture();flushGesture();};
 const pair=()=>{const [a,b]=pointers.values();return {mid:[(a[0]+b[0])/2,(a[1]+b[1])/2],span:Math.hypot(a[0]-b[0],a[1]-b[1])};};
 on(canvas,'pointerdown',e=>{
  if(!interactive()||!e.isTrusted||e.defaultPrevented||e.button!==0||pointers.has(e.pointerId)||pointers.size>=2)return;
  if(pointers.size&&(firstType!=='touch'||e.pointerType!=='touch'))return;
  if(!geometryCurrent()){const hadContacts=pointers.size;render();if(hadContacts)return;}
  else flushGesture();
  const origin=contentOrigin();
  if(pointers.size&&!originCurrent(origin)){retireShift();return;}
  const p=local(e,origin);if(!p.every(Number.isFinite)||!inside(p))return;
  try{canvas.setPointerCapture(e.pointerId);if(!canvas.hasPointerCapture(e.pointerId))return;}catch{release(e.pointerId);return;}
  pointers.set(e.pointerId,p);
  if(pointers.size===1){firstType=e.pointerType;gestureOrigin=origin;drag={id:e.pointerId,p,center:[...center],moved:false};}
  else{drag=null;pinch=pair();}
 });
 // Pointerup can carry a final coalesced motion not present in pointermove.
 // Apply that coordinate before removing the contact; cancellation never
 // consumes a new coordinate. Keep all painting at the existing cadence.
 const updateContact=(id,p,paint)=>{
  const previous=pointers.get(id);
  if(previous[0]===p[0]&&previous[1]===p[1])return;
  pointers.set(id,p);
  if(pointers.size===2){
   const next=pair();
   if(pinch&&pinch.span>1&&next.span>1){
    const v=pinchMap(viewW,viewH,zoom,center,pinch.mid,next.mid,next.span/pinch.span);
    zoom=v.zoom;center=v.center;paint();
   }
   pinch=next;return;
  }
  if(drag?.id!==id)return;
  const dx=p[0]-drag.p[0],dy=p[1]-drag.p[1];
  if(Math.hypot(dx,dy)>5)drag.moved=true;
  if(drag.moved){
   const k=mapTransform(viewW,viewH,zoom,center).k;
   center=[clamp(drag.center[0]-dx/k,-300,300),clamp(drag.center[1]+dy/k,-220,220)];
   paint();
  }
 };
 const finish=(e,tap)=>{
  if(!e.isTrusted||!pointers.has(e.pointerId))return;
  if(!geometryCurrent()){render();return;}
  if(!interactive()){suspendGesture();return;}
  const origin=contentOrigin();
  if(!originCurrent(origin)){retireShift();return;}
  const p=tap?local(e,origin):null;
  // Cancellation/lost capture retires the entire gesture. A stale surviving
  // contact must not pan or select after the input stream was interrupted.
  if(!p?.every(Number.isFinite)){clearGesture();flushGesture();return;}
  updateContact(e.pointerId,p,()=>{gestureDirty=true;});
  const d=drag,single=pointers.size===1;
  pointers.delete(e.pointerId);drag=null;pinch=null;if(!pointers.size){firstType=null;gestureOrigin=null;}
  // A normal pinch lift rebases the remaining finger at the exact camera
  // produced by the final two-contact sample. It can pan immediately but
  // is permanently ineligible for a tap until all contacts are released.
  if(!single&&pointers.size===1){
   const [id,point]=pointers.entries().next().value;
   drag={id,p:point,center:[...center],moved:true};
  }
  release(e.pointerId);
  // Pinches, cancellations and interrupted contacts can never become taps.
  if(inside(p)&&single&&d?.id===e.pointerId&&!d.moved){
   if(Math.hypot(p[0]-d.p[0],p[1]-d.p[1])<=5){
    const [x,n]=mapTransform(viewW,viewH,zoom,center).toWorld(p);choose(x,n,readState().h);
   }
  }
  flushGesture();
 };
 on(canvas,'pointermove',e=>{
  if(!e.isTrusted||!pointers.has(e.pointerId))return;
  if(!interactive()){suspendGesture();return;}
  if(!geometryCurrent()){render();return;}
  if(firstType!=='touch'&&!(e.buttons&1)){finish(e,false);return;}
  const origin=contentOrigin();
  if(!originCurrent(origin)){retireShift();return;}
  const p=local(e,origin);if(!p.every(Number.isFinite)){finish(e,false);return;}
  updateContact(e.pointerId,p,paintGesture);
 });
 // Mouse/pen pointerup fires only when the final held button is released.
 // If the primary button was lost in a chord without a delivered move,
 // the final secondary release must retire the contact, not place a pin.
 on(canvas,'pointerup',e=>finish(e,firstType==='touch'||e.button===0));
 for(const type of ['pointercancel','lostpointercapture'])on(canvas,type,e=>finish(e,false));
 on(canvas,'wheel',e=>{if(!interactive()||!e.isTrusted||e.defaultPrevented||!e.cancelable||e.ctrlKey||e.metaKey||!Number.isFinite(e.deltaY)||!e.deltaY)return;e.preventDefault();zoomBy(e.deltaY<0?1.25:.8);},{passive:false});
 on(panel,'keydown',e=>{
  if(!interactive()){e.stopPropagation();return;}
  if(e.key==='Escape'){e.preventDefault();close();}
  if(e.key==='Tab'){const items=[...panel.querySelectorAll('button,select,canvas')];const i=items.indexOf(doc.activeElement);if((e.shiftKey&&i===0)||(!e.shiftKey&&i===items.length-1)){e.preventDefault();items[e.shiftKey?items.length-1:0].focus();}}
  if(e.target===canvas&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();clearGesture();const amount=e.shiftKey?1:30/zoom;center=[clamp(center[0]+(e.key==='ArrowRight'?amount:e.key==='ArrowLeft'?-amount:0),-300,300),clamp(center[1]+(e.key==='ArrowUp'?amount:e.key==='ArrowDown'?-amount:0),-220,220)];render();}
  if(e.target===canvas&&['Enter',' '].includes(e.key)&&e.isTrusted&&!e.defaultPrevented){e.preventDefault();if(!e.repeat)chooseCenter();}
  e.stopPropagation();
 });
 return {open:openMap,close,render,isOpen:()=>open,getWaypoint:()=>waypoint&&[...waypoint],dispose:()=>{open=false;relief=null;routeSample=null;suspendGesture();gestureDirty=false;panel.remove();}};
}
