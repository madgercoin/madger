import * as T from './vendor/build/three.module.js';
import { MadgerHero } from './madger-hero.mjs';
import {bindSettlementPointer,bindSettlementWheel,createSettlementKeyboardState,createSettlementFrameLoop,createSettlementFrameGuard,createSettlementStationCache,hubRenderDensity} from './hub-layout.mjs';
import {createSettlementSurfaceLifetime} from './settlement-texture-lifetime.mjs';

// Local staging only, not a surveyed regional route, additional settlements
// or new planning days. Bible 3.4 p.11 specifies two water stops, salt grass,
// animal rest and a storm reserve. The decision core remains the sole owner
// of the caravan's supplies, outcomes and progression.
const X=16,Z=24,ROW=33,R=.38;
const SHELTER_HALF_WIDTH=1.9,SHELTER_HALF_DEPTH=2.05;
const kinds=Object.freeze(['manifest','approach','harness','water-1','plateau','shelter','water-2','final-leg','inspection']);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function random(seed){let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
export function createCaravanStagePlan(seed,stage){
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||!Number.isSafeInteger(stage)||stage<0||stage>=kinds.length)return null;
 const rnd=random(seed^Math.imul(stage+1,0x9e3779b9)),phase=rnd()*Math.PI*2;
 const trail=z=>1.7*Math.sin(z*.075+phase)+.65*Math.sin(z*.19+phase*.5);
 const relief=stage===4?2.1:stage===2?1.5:.85;
 // Each sampled row shares the same trail centre and baseline elevation.
 // Preserve the original vertex arithmetic, Float32 storage, and RNG order.
 const heights=new Float32Array(ROW*49);
 for(let z=-Z;z<=Z;z++){
  const centre=trail(z),baseline=.18*Math.sin(z*.13+phase);
  for(let x=-X;x<=X;x++){
   const d=clamp((Math.abs(x-centre)-2.5)/7,0,1);
   heights[(z+Z)*ROW+x+X]=baseline+d*d*relief*(.48+.28*Math.sin(x*.31+z*.12+phase)+.20*Math.cos(z*.37-x*.16+phase));
  }
 }
 // Interpolate the actual indexed triangles (not a second terrain model).
 const height=(x,z)=>{
  if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>X||Math.abs(z)>Z)return null;
  const ix=Math.min(31,Math.floor(x+X)),iz=Math.min(47,Math.floor(z+Z));
  const u=x+X-ix,v=z+Z-iz,i=iz*ROW+ix,a=heights[i],b=heights[i+1],c=heights[i+ROW],d=heights[i+ROW+1];
  return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
 };
 const solids=[],grass=[];
 const add=(type,x,z,r)=>solids.push(Object.freeze({type,x,z,y:height(x,z),r}));
 let landmark=null;
 if(stage===3||stage===6){
  const z=-10,x=trail(z)+(stage===6?-5.3:5.3);
  add('well',x,z,1.1);landmark=Object.freeze({type:'well',x,z});
 }else if(stage===5){
  const z=-10,x=trail(z)+5.4;
  landmark=Object.freeze({type:'temporary-shelter',x,z});
  for(const dx of [-1.55,1.55])for(const dz of [-1.65,1.65])add('post',x+dx,z+dz,.16);
 }
 // A detached harness on a field stand is a local inspection prop, not
 // a substitute design for the canonical six-legged sailfin.
 if(stage===2){const z=-10;add('harness',trail(z)+4.6,z,.8);}
 // Local arrival ledger stand; no new regional stop or arrival authority.
 if(stage===8){const z=-10;add('ledger',trail(z)+4.6,z,.8);}
 // The same three accessible containers remain in every local encounter,
 // even when empty. Reserve their footprints before rocks and grass.
 // This staging does not create a regional stop or define packbeast art.
 for(let i=0;i<3;i++){
  const z=5+i*1.35,x=trail(z)+4;
  add('vessel',x,z,.45);
 }
 const spawn=Object.freeze({x:trail(15),z:15}),focus=Object.freeze({x:trail(-10),z:-10});
 for(let i=0;i<34;i++){
  const z=-21+rnd()*42,x=(rnd()<.5?-1:1)*(6+rnd()*8),r=.4+rnd()*.65;
  if(Math.abs(x-trail(z))<3.3+r||(landmark&&Math.hypot(x-landmark.x,z-landmark.z)<4+r)||
   solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+r+.35))continue;
  add('rock',x,z,r);
 }
 // Conservative static broad phase: a cell owns every solid whose
 // expanded footprint AABB touches it. The original strict circular test
 // remains authoritative, including exact tangency. The tiny AABB padding
 // covers floating-point cell-boundary rounding; it does not expand collision.
 const cell=4,columns=2*X/cell,rows=2*Z/cell,bins=Array.from({length:columns*rows},()=>[]);
 const col=x=>clamp(Math.floor((x+X)/cell),0,columns-1);
 const row=z=>clamp(Math.floor((z+Z)/cell),0,rows-1);
 for(const solid of solids){
  const reach=solid.r+R+1e-9;
  for(let iz=row(solid.z-reach);iz<=row(solid.z+reach);iz++)
   for(let ix=col(solid.x-reach);ix<=col(solid.x+reach);ix++)bins[iz*columns+ix].push(solid);
 }
 // The player-expanded bins conservatively contain the smaller grass
 // exclusion radius (.30 < R). Reuse them after all solids are placed;
 // retain exact distance comparisons and seeded random consumption.
 for(let i=0;i<420;i++){
  const x=-15+rnd()*30,z=-23+rnd()*46;
  if(Math.abs(x-trail(z))<2.65||bins[row(z)*columns+col(x)].some(s=>Math.hypot(x-s.x,z-s.z)<s.r+.3)||
   (landmark?.type==='temporary-shelter'&&Math.abs(x-landmark.x)<2&&Math.abs(z-landmark.z)<2))continue;
  grass.push(Object.freeze({x,z,y:height(x,z),yaw:rnd()*Math.PI*2,scale:.45+rnd()*.65,shade:.68+rnd()*.32}));
 }
 const canStand=(x,z)=>{
  if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>X-R||Math.abs(z)>Z-R)return false;
  for(const solid of bins[row(z)*columns+col(x)])if(Math.hypot(x-solid.x,z-solid.z)<solid.r+R)return false;
  return true;
 };
 // Endpoints alone miss a shallow chord through a circular solid.
 // Sweep the same player-radius footprint along the segment, using all
 // touched bins and the exact original strict interior test.
 const canTraverse=(x,z,a,b)=>{
  if(!canStand(x,z)||!canStand(a,b))return false;
  const dx=a-x,dz=b-z,sq=dx*dx+dz*dz;
  if(sq===0)return true;
  for(let iz=row(Math.min(z,b));iz<=row(Math.max(z,b));iz++)
   for(let ix=col(Math.min(x,a));ix<=col(Math.max(x,a));ix++)
    for(const solid of bins[iz*columns+ix]){
     const t=((solid.x-x)*dx+(solid.z-z)*dz)/sq;
     if(t>0&&t<1&&Math.hypot(x+dx*t-solid.x,z+dz*t-solid.z)<solid.r+R)return false;
    }
  return true;
 };
 return Object.freeze({seed,stage,kind:kinds[stage],trail,height,canStand,canTraverse,spawn,focus,landmark,solids:Object.freeze(solids),grass:Object.freeze(grass)});
}

// Swept walking primitive for the future real input host. Analog magnitude
// is preserved and terrain is free-roam; no path snap or progress mutation.
export function stepCaravanStage(plan,pos,axisX,axisZ,seconds){
 if(!plan||!pos||!plan.canStand(pos.x,pos.z)||!Number.isFinite(axisX)||!Number.isFinite(axisZ)||
  !Number.isFinite(seconds)||seconds<0)return null;
 let {x,z}=pos;const len=Math.hypot(axisX,axisZ);if(!Number.isFinite(len))return null;
 const scale=4*Math.min(seconds,.1)/Math.max(1,len),dx=axisX*scale,dz=axisZ*scale;
 const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1)),sx=dx/n,sz=dz/n;
 // The plan height sampler is deterministic. Keep the current triangle
 // height through accepted substeps; never reuse an obstructed candidate.
 // The original swept footprint, slope limit and fallback order remain.
 let ground=plan.height(x,z);
 const tryStep=(a,b)=>{
  if(!plan.canTraverse(x,z,a,b))return false;
  const next=a===x&&b===z?ground:plan.height(a,b);
  if(!(Math.abs(next-ground)<=.7*Math.hypot(a-x,b-z)+1e-6))return false;
  x=a;z=b;ground=next;return true;
 };
 for(let i=0;i<n;i++){
  if(tryStep(x+sx,z+sz))continue;
  if(Math.abs(sx)>=Math.abs(sz)){tryStep(x+sx,z);tryStep(x,z+sz);}
  else{tryStep(x,z+sz);tryStep(x+sx,z);}
 }
 return Object.freeze({x,z,y:ground});
}
// Advisory local waypoints only. Pick an approach on actual walkable
// ground, never inside the vessel/well footprint. No route or journal writes.
export function caravanStageTarget(plan){
 if(!plan)return null;
 let object=null,label='Trail viewpoint',clearance=0;
 if(plan.landmark?.type==='well'){
  object=plan.landmark;label='Water stop approach';clearance=1.9;
 }else if(plan.landmark?.type==='temporary-shelter'){
  object=plan.landmark;label='Storm shelter approach';
 }else if(plan.stage===2){
  object=plan.solids.find(s=>s.type==='harness');label='Harness inspection approach';clearance=1.6;
 }else if(plan.stage===8){
  object=plan.solids.find(s=>s.type==='ledger');label='Arrival ledger approach';clearance=1.6;
 }else if(plan.stage===0){
  object=plan.solids.filter(s=>s.type==='vessel')[1];label='Supply vessel approach';clearance=1.45;
 }
 if(!object)return Object.freeze({...plan.focus,y:plan.height(plan.focus.x,plan.focus.z),label});
 const z=object.z,origin=plan.trail(z),direction=Math.sign(object.x-origin);
 const wanted=object.x-direction*clearance;
 // A short swept approach from the clear trail, including actual slopes.
 // If a rock intervenes, keep the marker on the last reachable ground.
 let pos={x:origin,z};
 for(let i=0;i<100;i++){
  const gap=wanted-pos.x;if(Math.abs(gap)<1e-7)break;
  const next=stepCaravanStage(plan,pos,Math.sign(gap)*Math.min(1,Math.abs(gap)/.1),0,.025);
  if(!next||Math.abs(next.x-pos.x)<1e-7)break;
  pos=next;
 }
 if(Math.abs(pos.x-wanted)>.15)label='Trail viewpoint near '+(plan.landmark?.type==='well'?'water stop':plan.landmark?'storm shelter':plan.stage===2?'harness':plan.stage===8?'arrival ledger':'supply vessels');
 return Object.freeze({x:pos.x,z,y:plan.height(pos.x,z),label});
}

// A stage-local map uses the actual encounter coordinate grid, not the
// regional itinerary. It is read-only, with no route or save authority.
export function caravanStageMapPoint(pose){
 if(!pose||![pose.x,pose.z].every(Number.isFinite)||Math.abs(pose.x)>X||Math.abs(pose.z)>Z)return null;
 return {x:pose.x+X,y:pose.z+Z};
}
// Reserve the bottom 120 CSS pixels for walking and interaction controls.
// Three short legend lines leave a measured map area at compact sizes.
export function caravanStageMapWidth(w,h){
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)return 0;
 const width=Math.floor(Math.min(144,w*.4,10+(h-56-120-52)*2/3));
 return width>=96?width:0;
}
// Convert the actual rendered map area into the same world coordinates used
// by collision. No snapping to the trail or moving the player. An invalid
// tap leaves the existing optional waypoint unchanged.
export function caravanStageMapWaypoint(plan,rect,clientX,clientY){
 if(!plan||!rect||![rect.left,rect.top,rect.width,rect.height,clientX,clientY].every(Number.isFinite)||
  rect.width<=0||rect.height<=0)return null;
 const u=(clientX-rect.left)/rect.width,v=(clientY-rect.top)/rect.height;
 if(u<0||u>1||v<0||v>1)return null;
 return caravanPinAt(plan,2*X*u-X,2*Z*v-Z);
}
function caravanPinAt(plan,x,z){
 if(!plan.canStand(x,z))return null;
 const y=plan.height(x,z);
 return Number.isFinite(y)?Object.freeze({x,z,y,label:'Map pin'}):null;
}
// Keyboard selection shares the exact tap collision/height rule. A pin is
// advisory and can move independently of the actor. No route authority.
export function caravanStageMapNudge(plan,anchor,key){
 if(!plan||!anchor||![anchor.x,anchor.z].every(Number.isFinite))return null;
 const dx=key==='ArrowRight'?1:key==='ArrowLeft'?-1:0;
 const dz=key==='ArrowDown'?1:key==='ArrowUp'?-1:0;
 if(!dx&&!dz)return null;
 return caravanPinAt(plan,anchor.x+dx,anchor.z+dz);
}
// Walker heading zero faces +Z (down on the local map); +PI/2 faces +X.
export function caravanStageMapBearing(heading){
 return Number.isFinite(heading)?((180-heading*180/Math.PI)%360+360)%360:null;
}
// Derive contours from the same one-metre indexed triangles as collision.
// At an exact-level vertex use a half-open edge rule; discard point-only
// intersections. One SVG path per level keeps the DOM cost bounded.
function caravanTerrainContours(plan){
 const levels=[.25,.5,.75,1.25], contours=levels.map(level=>({level,segments:[]}));
 const grid=Array.from({length:(2*X+1)*(2*Z+1)},(_,i)=>{
  const x=i%ROW,z=Math.floor(i/ROW);return {x,z,h:plan.height(x-X,z-Z)};
 });
 if(grid.some(p=>!Number.isFinite(p.h)))return null;
 // Every straddling finite triangle has exactly two half-open crossings.
 // Preserve AB, BC, CA edge order and original interpolation arithmetic,
 // without allocating edge-pair arrays or a temporary crossing list.
 const crossing=(p,q,level)=>{
  const u=(level-p.h)/(q.h-p.h);
  return {x:p.x+(q.x-p.x)*u,y:p.z+(q.z-p.z)*u};
 };
 const triangle=(a,b,c)=>{
  const low=Math.min(a.h,b.h,c.h),high=Math.max(a.h,b.h,c.h);
  for(const {level,segments} of contours){
   if(level<=low||level>high)continue;
   const ab=(a.h<level)!==(b.h<level),bc=(b.h<level)!==(c.h<level);
   const p=ab?crossing(a,b,level):crossing(b,c,level);
   const q=ab&&bc?crossing(b,c,level):crossing(c,a,level);
   if(Math.hypot(p.x-q.x,p.y-q.y)>1e-9)segments.push([p,q]);
  }
 };
 for(let z=0;z<2*Z;z++)for(let x=0;x<2*X;x++){
  const i=z*ROW+x,a=grid[i],b=grid[i+1],c=grid[i+ROW],d=grid[i+ROW+1];
  triangle(a,b,c);triangle(b,d,c);
 }
 return contours;
}
export function caravanStageMap(plan){
 if(!plan||typeof plan.height!=='function'||typeof plan.trail!=='function'||!Array.isArray(plan.solids))return null;
 const target=caravanStageMapPoint(caravanStageTarget(plan));
 if(!target)return null;
 const trail=Array.from({length:2*Z+1},(_,i)=>caravanStageMapPoint({x:plan.trail(i-Z),z:i-Z}));
 const props=plan.solids.map(s=>({point:caravanStageMapPoint(s),r:s.r,type:s.type}));
 if(trail.some(p=>!p)||props.some(s=>!s.point||!Number.isFinite(s.r)||s.r<=0))return null;
 // Coarse relief tint is sampled from the real indexed terrain, not a
 // separate collision grid. The thin trail trace is advisory only.
 const cells=[];
 for(let z=-Z;z<Z;z+=4)for(let x=-X;x<X;x+=4){
  const h=plan.height(x+2,z+2);
  if(!Number.isFinite(h))return null;
  const t=clamp((h+.2)/2.3,0,1),v=Math.round(t*37);
  cells.push({x:x+X,y:z+Z,h,fill:'rgb('+ (72+v)+','+(84+Math.round(v*.7))+','+(57+Math.round(v*.4))+')'});
 }
 const contours=caravanTerrainContours(plan);if(!contours)return null;
 const coord=n=>Number(n.toFixed(4));
 const contourPaths=contours.filter(c=>c.segments.length).map(({level,segments})=>'<path data-contour="'+level+'" d="'+segments.map(([a,b])=>'M'+coord(a.x)+' '+coord(a.y)+'L'+coord(b.x)+' '+coord(b.y)).join('')+'" fill="none" stroke="#E4D3AB" stroke-opacity=".34" stroke-width=".16"/>').join('');
 // The pitched canvas is walkable underneath; draw its actual projection
 // as an open shelter outline, not a solid collision footprint. Posts retain
 // their individual solid circles above the canopy layer.
 let shelter=null;
 if(plan.landmark?.type==='temporary-shelter'){
  const p=caravanStageMapPoint(plan.landmark);
  if(!p||p.x<SHELTER_HALF_WIDTH||p.x+SHELTER_HALF_WIDTH>2*X||
   p.y<SHELTER_HALF_DEPTH||p.y+SHELTER_HALF_DEPTH>2*Z)return null;
  shelter={x:p.x-SHELTER_HALF_WIDTH,y:p.y-SHELTER_HALF_DEPTH,width:2*SHELTER_HALF_WIDTH,depth:2*SHELTER_HALF_DEPTH};
 }
 const canopy=shelter?'<g data-shelter="walkable-underneath"><rect x="'+coord(shelter.x)+'" y="'+coord(shelter.y)+'" width="'+shelter.width+'" height="'+shelter.depth+'" fill="#D7B984" fill-opacity=".18" stroke="#F2D3A0" stroke-width=".26" stroke-dasharray=".55 .3"/><path d="M'+coord(shelter.x+shelter.width/2)+' '+coord(shelter.y)+'v'+shelter.depth+'" fill="none" stroke="#F2D3A0" stroke-width=".18"/></g>':'';
 const colors={rock:'#384538',vessel:'#DAB680',well:'#70C7CB',post:'#BDAF86',harness:'#DCB572',ledger:'#DCB572'};
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 48" width="100%" aria-hidden="true" style="display:block">'+
  cells.map(c=>'<rect x="'+c.x+'" y="'+c.y+'" width="4" height="4" fill="'+c.fill+'"/>').join('')+
  contourPaths+
  '<polyline points="'+trail.map(p=>p.x+','+p.y).join(' ')+'" fill="none" stroke="#D9C49A" stroke-width=".48" stroke-linecap="round" stroke-linejoin="round"/>'+
  canopy+
  props.map(s=>'<circle cx="'+s.point.x+'" cy="'+s.point.y+'" r="'+s.r+'" fill="'+(colors[s.type]||'#DAB680')+'" stroke="#17291F" stroke-width=".12"/>').join('')+
  '<circle cx="'+target.x+'" cy="'+target.y+'" r=".75" fill="none" stroke="#FFD078" stroke-width=".3"/></svg>';
 return {svg,target,trail,props,cells,contours,shelter};
}

export function caravanStageGuidance(target,pose,yaw){
 if(!target||!pose||![target.x,target.z,pose.x,pose.z,yaw].every(Number.isFinite))return null;
 const dx=target.x-pose.x,dz=target.z-pose.z,distance=Math.hypot(dx,dz);
 if(!Number.isFinite(distance))return null;
 const angle=Math.atan2(Math.sin(Math.atan2(dx,dz)-yaw),Math.cos(Math.atan2(dx,dz)-yaw));
 const sector=(Math.round(angle/(Math.PI/4))+8)%8;
 const direction=['ahead','ahead left','left','behind left','behind','behind right','right','ahead right'][sector];
 const nearby=distance<=.85;
 return Object.freeze({distance,nearby,label:target.label,direction:nearby?null:direction});
}

// Inspect only a nearby physical prop using the current local pose and
// acknowledged journal water. Never estimate a well yield or change supplies.
export function inspectCaravanStage(plan,pose,supplies){
 const water=supplies?.water;
 if(!plan||!pose||!plan.canStand(pose.x,pose.z)||!Array.isArray(water)||water.length!==3||
  ![0,1,2].every(i=>Number.isInteger(water[i])&&water[i]>=0&&water[i]<=3))return null;
 // Reject only when every physical inspection footprint is outside the
 // exact existing interaction range. While walking the long trail this
 // avoids building item descriptors, receipt strings and terrain probes.
 // Near a prop the original independent range/visibility/receipt checks
 // still run, including for actual clicks and ties between props.
 let inRange=false;
 for(const solid of plan.solids){
  const type=solid.type;
  if(type!=='vessel'&&type!=='harness'&&type!=='ledger'&&type!=='well')continue;
  if(!(Math.max(0,Math.hypot(solid.x-pose.x,solid.z-pose.z)-solid.r)>1.25)){inRange=true;break;}
 }
 if(!inRange&&plan.landmark?.type==='temporary-shelter'){
  const l=plan.landmark;
  inRange=!(Math.hypot(l.x-pose.x,l.z-pose.z)>1.25);
 }
 if(!inRange)return null;
 const items=plan.solids.filter(s=>s.type==='vessel').map((s,i)=>({
  solid:s,x:s.x,z:s.z,r:s.r,h:.7,id:'vessel-'+(i+1),label:'Inspect vessel '+(i+1),
  detail:'Saved water: '+water[i]+'/3 units. Refill only through the journal.'
 }));
 const harness=plan.solids.find(s=>s.type==='harness');
 if(harness)items.push({solid:harness,x:harness.x,z:harness.z,r:harness.r,h:1.05,id:'harness',label:'Inspect harness',
  detail:'Check the straps and fittings before judging the shortcut. Record the check through the journal.'});
 const ledger=plan.solids.find(s=>s.type==='ledger');
 // A ledger inspection must have a coherent acknowledged inventory. Never
 // infer supplies from the props or manufacture a reconciliation.
 if(ledger&&[supplies.feed,supplies.cargo,supplies.load,supplies.capacity].every(Number.isSafeInteger)&&
  supplies.feed>=0&&supplies.cargo>=0&&supplies.capacity===18&&supplies.load>=0&&supplies.load<=supplies.capacity&&
  water.reduce((a,b)=>a+b,0)+supplies.feed+supplies.cargo===supplies.load)
  items.push({solid:ledger,x:ledger.x,z:ledger.z,r:ledger.r,h:1.05,id:'ledger',label:'Inspect arrival ledger',
   detail:'Saved load '+supplies.load+'/'+supplies.capacity+' · Water '+water.reduce((a,b)=>a+b,0)+' · Feed '+supplies.feed+' · Cargo '+supplies.cargo+'. Reconcile through the journal; arrival still requires confirmation.'});
 const well=plan.solids.find(s=>s.type==='well');
 if(well)items.push({solid:well,x:well.x,z:well.z,r:well.r,h:.6,id:'well',label:'Inspect water stop',
  detail:'Confirmed water stop. Measure and load supplies through the journal.'});
 if(plan.landmark?.type==='temporary-shelter'){
  const l=plan.landmark;
  items.push({solid:null,x:l.x,z:l.z,r:0,h:1.3,id:'shelter',label:'Inspect shelter',
   detail:'Temporary storm shelter. Reserve use is recorded through the journal.'});
 }
 const y=plan.height(pose.x,pose.z)+1.15;
 let best=null;
 for(const item of items){
  const dx=item.x-pose.x,dz=item.z-pose.z,d=Math.hypot(dx,dz),gap=Math.max(0,d-item.r);
  if(gap>1.25||(best&&gap>=best.gap))continue;
  const f=d>0?gap/d:0,ex=dx*f,ez=dz*f,sq=ex*ex+ez*ez;
  // No interaction through another vessel, rock or shelter support.
  if(plan.solids.some(s=>{
   if(s===item.solid)return false;
   const t=sq>0?clamp(((s.x-pose.x)*ex+(s.z-pose.z)*ez)/sq,0,1):0;
   return Math.hypot(s.x-pose.x-ex*t,s.z-pose.z-ez*t)<s.r+.05;
  }))continue;
  const endY=plan.height(item.x,item.z)+item.h;
  // The rendered terrain is affine inside each unit-grid triangle.
  // Clearance along a straight sightline is therefore affine between
  // crossings of x, z or x+z integer boundaries. Check every extremum,
  // not equally spaced samples that can miss a narrow intervening crest.
  const clearAt=t=>{
   const ground=plan.height(pose.x+ex*t,pose.z+ez*t);
   return Number.isFinite(ground)&&ground<=y+(endY-y)*t-.05;
  };
  let clear=clearAt(0)&&clearAt(1);
  for(const [origin,delta] of [[pose.x,ex],[pose.z,ez],[pose.x+pose.z,ex+ez]]){
   if(!clear||delta===0)continue;
   const end=origin+delta;
   for(let k=Math.ceil(Math.min(origin,end));k<=Math.floor(Math.max(origin,end));k++){
    const t=(k-origin)/delta;
    if(t>0&&t<1&&!clearAt(t)){clear=false;break;}
   }
  }
  if(clear)best={id:item.id,label:item.label,detail:item.detail,gap};
 }
 return best?Object.freeze(best):null;
}

// The encounter's fixed plan and frozen acknowledged supplies permit exact
// presentation reuse while standing still. Never use a cached preview to
// authorize a click: inspection() below always performs the original check.
export function createCaravanInspectionPreview(plan){
 const sample=createSettlementStationCache(({x,n,supplies})=>inspectCaravanStage(plan,{x,z:n},supplies));
 return (pose,supplies)=>{
  if(!pose||!plan||!Object.isFrozen(plan)||!Object.isFrozen(plan.solids)||!supplies||!Object.isFrozen(supplies)||
   !Array.isArray(supplies.water)||!Object.isFrozen(supplies.water))return inspectCaravanStage(plan,pose,supplies);
  return sample({x:pose.x,n:pose.z,h:0,supplies},supplies);
 };
}

// The terrain is piecewise linear on a unit grid. Extrema on a clipped
// rectangle occur at its corners and its intersections with cell diagonals.
export function caravanPropGroundRange(plan,x,z,radius,halfDepth=radius){
 if(!plan||![x,z,radius,halfDepth].every(Number.isFinite)||radius<=0||halfDepth<=0||
  Math.abs(x)+radius>X||Math.abs(z)+halfDepth>Z)return null;
 const left=x-radius,right=x+radius,front=z-halfDepth,back=z+halfDepth;
 let low=Infinity,high=-Infinity;
 const sample=(a,b)=>{const y=plan.height(a,b);low=Math.min(low,y);high=Math.max(high,y);};
 for(let ix=Math.floor(left);ix<Math.ceil(right);ix++)for(let iz=Math.floor(front);iz<Math.ceil(back);iz++){
  const a=Math.max(left,ix),b=Math.min(right,ix+1),c=Math.max(front,iz),d=Math.min(back,iz+1);
  sample(a,c);sample(a,d);sample(b,c);sample(b,d);
  const diagonal=ix+iz+1;
  for(const u of [a,b]){const v=diagonal-u;if(v>=c&&v<=d)sample(u,v);}
  for(const v of [c,d]){const u=diagonal-v;if(u>=a&&u<=b)sample(u,v);}
 }
 return Object.freeze({low,high});
}

// Original periodic detail modulates the authored vertex palette in linear
// light. World-space UVs leave surveyed height and collision unchanged.
export function caravanGroundDetail(seed,stage){
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||
  !Number.isSafeInteger(stage)||stage<0||stage>=kinds.length)return null;
 const size=128,rnd=random(seed^Math.imul(stage+1,0x85ebca6b)),rgba=new Uint8Array(size*size*4);
 // The two axes have identical sampling coordinates. Precompute wrapped
 // cell indices and smoothstep weights once per layer, not per texel.
 // Preserve the original RNG order and interpolation arithmetic exactly.
 const layers=[8,16,32,64].map(n=>{
  const values=Float32Array.from({length:n*n},()=>rnd());
  const lo=new Uint8Array(size),hi=new Uint8Array(size),weight=new Float64Array(size);
  for(let i=0;i<size;i++){
   const u=(i+.5)*n/size,k=Math.floor(u);let a=u-k;a=a*a*(3-2*a);
   lo[i]=k;hi[i]=(k+1)%n;weight[i]=a;
  }
  // Retain only the two active horizontal interpolation rows. Float64
  // preserves the original p+(q-p)*a order and periodic last-row seam.
  let lower=-1,upper=-1,b=0,p=new Float64Array(size),q=new Float64Array(size);
  const fill=(row,out)=>{
   const start=row*n;
   for(let x=0;x<size;x++){
    const left=values[start+lo[x]],right=values[start+hi[x]];
    out[x]=left+(right-left)*weight[x];
   }
  };
  return {
   prepare(z){
    const l=lo[z],h=hi[z];b=weight[z];
    if(l!==lower){
     if(l===upper){const swap=p;p=q;q=swap;upper=-1;}
     else fill(l,p);
     lower=l;
    }
    if(h!==upper){fill(h,q);upper=h;}
   },
   at:x=>p[x]+(q[x]-p[x])*b,
  };
 });
 for(let z=0;z<size;z++){
  for(const layer of layers)layer.prepare(z);
  for(let x=0;x<size;x++){
   const a=layers[0].at(x),b=layers[1].at(x),c=layers[2].at(x),d=layers[3].at(x);
   const value=Math.round(clamp(.79+.09*a+.07*b+.045*c+.07*Math.pow(d,6),0,1)*255);
   const i=(z*size+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=value;rgba[i+3]=255;
  }
 }
 return {size,rgba};
}
// Match microrelief to the existing world-anchored grayscale detail.
// A 4m UV tile and a bounded 12cm normalized height range keep the actual
// millimetre/centimetre-scale variations shallow. Wrapped central
// differences preserve the periodic seam; this is shading, not collision.
export function caravanGroundNormal(detail){
 const size=detail?.size,src=detail?.rgba;
 if(size!==128||!(src instanceof Uint8Array)||src.length!==size*size*4)return null;
 const rgba=new Uint8Array(src.length),scale=.12*size/(8*255);
 const sample=(x,y)=>src[((y+size)%size*size+(x+size)%size)*4];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const dx=(sample(x+1,y)-sample(x-1,y))*scale;
  const dy=(sample(x,y+1)-sample(x,y-1))*scale;
  const inv=1/Math.hypot(dx,dy,1),i=(y*size+x)*4;
  rgba[i]=Math.round(127.5*(1-dx*inv));
  rgba[i+1]=Math.round(127.5*(1-dy*inv));
  rgba[i+2]=Math.round(127.5*(1+inv));rgba[i+3]=255;
 }
 return {size,rgba};
}
// Original periodic woven cloth detail in linear light. The repeat and
// mipmaps retain the broad canvas shading when threads are subpixel.
// Original periodic stave and vertical grain detail for the three shared
// opaque supply vessels. No added geometry or inventory representation.
export function caravanVesselGrain(){
 const size=128,rgba=new Uint8Array(size*size*4),tau=Math.PI*2;
 // Separable terms: retain the original exact grain arithmetic.
 const seams=new Float64Array(size),coarseU=new Float64Array(size),fineU=new Float64Array(size);
 for(let x=0;x<size;x++){
  const u=(x+.5)/size;
  seams[x]=Math.pow(.5+.5*Math.cos(tau*8*u),32);coarseU[x]=37*u;fineU[x]=59*u;
 }
 for(let y=0;y<size;y++){
  const v=(y+.5)/size,a=.16*Math.sin(tau*v),b=.08*Math.cos(tau*2*v),c=.11*Math.sin(tau*3*v);
  for(let x=0;x<size;x++){
   const coarse=.5+.5*Math.sin(tau*(coarseU[x]+a+b)),fine=.5+.5*Math.sin(tau*(fineU[x]+c));
   const grain=.82+.08*coarse+.055*fine-.15*seams[x];
   const shade=Math.round(255*grain),i=(y*size+x)*4;
   rgba[i]=rgba[i+1]=rgba[i+2]=shade;rgba[i+3]=255;
  }
 }
 return {size,rgba};
}
// Original shallow stave relief follows the same periodic grain field.
// Tangent-space material only: no collision or inventory changes.
export function caravanVesselNormal(detail){
 const size=detail?.size,src=detail?.rgba;
 if(size!==128||!(src instanceof Uint8Array)||src.length!==size*size*4)return null;
 const rgba=new Uint8Array(src.length),sx=.018*size/(2*255),sy=.012*size/(2*255);
 const sample=(x,y)=>src[(((y+size)%size)*size+(x+size)%size)*4];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const dx=(sample(x+1,y)-sample(x-1,y))*sx,dy=(sample(x,y+1)-sample(x,y-1))*sy;
  const inv=1/Math.hypot(dx,dy,1),i=(y*size+x)*4;
  rgba[i]=Math.round(127.5*(1-dx*inv));rgba[i+1]=Math.round(127.5*(1-dy*inv));
  rgba[i+2]=Math.round(127.5*(1+inv));rgba[i+3]=255;
 }
 return {size,rgba};
}
export function caravanShelterWeave(){
 const size=64,rgba=new Uint8Array(size*size*4);
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const warp=.5+.5*Math.cos((x+.5)*Math.PI/2),weft=.5+.5*Math.cos((z+.5)*Math.PI/2);
  const over=(Math.floor(x/4)+Math.floor(z/4))%2===0;
  const thread=over?warp:weft,under=over?weft:warp;
  const mottling=.5+.5*Math.sin((x+.5)*Math.PI/16)*Math.cos((z+.5)*Math.PI/8);
  const v=Math.round(255*(.73+.13*thread+.045*under+.045*mottling));
  const i=(z*size+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=v;rgba[i+3]=255;
 }
 return {size,rgba};
}
// A woven canvas height field follows the existing over/under thread
// pattern without treating the broad colour mottling as physical relief.
// Wrapped central differences give continuous seams. At four repeats over
// the supported roof, the represented cloth relief is bounded to 2.5mm;
// lighting only, no changes to its geometry, camera or walking collision.
export function caravanShelterNormal(){
 const size=64,heights=new Float64Array(size*size),rgba=new Uint8Array(size*size*4);
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const warp=.5+.5*Math.cos((x+.5)*Math.PI/2),weft=.5+.5*Math.cos((z+.5)*Math.PI/2);
  const over=(Math.floor(x/4)+Math.floor(z/4))%2===0;
  const thread=over?warp:weft,under=over?weft:warp;
  heights[z*size+x]=.0025*(.76*thread+.24*under);
 }
 const sample=(x,z)=>heights[((z+size)%size)*size+(x+size)%size];
 // UV tile is 3.8/4 by 4.1/4 metres on the projected cloth.
 const sx=size/(2*(3.8/4)),sz=size/(2*(4.1/4));
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const dx=(sample(x+1,z)-sample(x-1,z))*sx,dz=(sample(x,z+1)-sample(x,z-1))*sz;
  const inv=1/Math.hypot(dx,dz,1),i=(z*size+x)*4;
  rgba[i]=Math.round(127.5*(1-dx*inv));
  rgba[i+1]=Math.round(127.5*(1-dz*inv));
  rgba[i+2]=Math.round(127.5*(1+inv));rgba[i+3]=255;
 }
 return {size,rgba};
}
// Original periodic mineral grain for load-bearing stone. One shared
// linear colour and shallow tangent-space relief pair, no displacement.
export function caravanStoneSurface(){
 const size=64,rnd=random(0x4d414447),heights=new Float64Array(size*size);
 const color=new Uint8Array(size*size*4),normal=new Uint8Array(color.length);
 const layers=[4,8,16,32].map(n=>({n,values:Float64Array.from({length:n*n},rnd)}));
 const noise=({n,values},x,z)=>{
  const u=(x+.5)*n/size,v=(z+.5)*n/size,i=Math.floor(u),j=Math.floor(v);
  const a=u-i,b=v-j,s=a*a*(3-2*a),t=b*b*(3-2*b),i1=(i+1)%n,j1=(j+1)%n;
  const low=values[j*n+i]+(values[j*n+i1]-values[j*n+i])*s;
  const high=values[j1*n+i]+(values[j1*n+i1]-values[j1*n+i])*s;
  return low+(high-low)*t;
 };
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const broad=noise(layers[0],x,z),grain=noise(layers[1],x,z),fine=noise(layers[2],x,z),pit=noise(layers[3],x,z);
  heights[z*size+x]=.38*broad+.27*grain+.23*fine+.12*pit;
  const tone=Math.round(255*(.74+.14*broad+.07*grain+.04*fine-.06*(1-pit)**3));
  const i=(z*size+x)*4;color[i]=color[i+1]=color[i+2]=tone;color[i+3]=255;
 }
 const sample=(x,z)=>heights[((z+size)%size)*size+(x+size)%size];
 // Normalized amplitude; UV scale varies across the existing props.
 const scale=.014*size/2;
 for(let z=0;z<size;z++)for(let x=0;x<size;x++){
  const dx=(sample(x+1,z)-sample(x-1,z))*scale,dz=(sample(x,z+1)-sample(x,z-1))*scale;
  const inv=1/Math.hypot(dx,dz,1),i=(z*size+x)*4;
  normal[i]=Math.round(127.5*(1-dx*inv));normal[i+1]=Math.round(127.5*(1-dz*inv));
  normal[i+2]=Math.round(127.5*(1+inv));normal[i+3]=255;
 }
 return {size,color,normal};
}
// Baked world-space ambient contact shading for fixed props. One red
// channel at 8 texels/metre, no new geometry or per-frame shadow passes.
// This affects indirect light, not directional cast shadows.
export function caravanGroundOcclusion(plan){
 const density=8,width=2*X*density,height=2*Z*density;
 const pixels=new Uint8Array(width*height);pixels.fill(255);
 for(const {x,z,r,type} of plan.solids){
  const extent=r+(.32+.35*r),depth=type==='rock'?.36:type==='post'?.25:.42;
  const ix0=Math.max(0,Math.ceil((x-extent+X)*density-.5)),ix1=Math.min(width-1,Math.floor((x+extent+X)*density-.5));
  const iz0=Math.max(0,Math.ceil((z-extent+Z)*density-.5)),iz1=Math.min(height-1,Math.floor((z+extent+Z)*density-.5));
  for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
   const distance=Math.hypot((ix+.5)/density-X-x,(iz+.5)/density-Z-z);
   const u=clamp((distance-r*.55)/(extent-r*.55),0,1);
   const tone=Math.round(255*(1-depth*(1-u*u*(3-2*u))));
   const i=iz*width+ix;
   // Darkest union avoids compounded black overlaps.
   if(tone<pixels[i])pixels[i]=tone;
  }
 }
 // The canvas also blocks part of the ambient sky beneath its measured
 // projection. Feather its edge in world metres; retain the darkest
 // solid-contact contribution rather than multiplying shadows. This is
 // baked indirect-light occlusion, not a directional cast shadow.
 const canopy=plan.landmark?.type==='temporary-shelter'?plan.landmark:null;
 if(canopy){
  const feather=.45,inside=.6;
  const ix0=Math.max(0,Math.ceil((canopy.x-SHELTER_HALF_WIDTH-feather+X)*density-.5));
  const ix1=Math.min(width-1,Math.floor((canopy.x+SHELTER_HALF_WIDTH+feather+X)*density-.5));
  const iz0=Math.max(0,Math.ceil((canopy.z-SHELTER_HALF_DEPTH-feather+Z)*density-.5));
  const iz1=Math.min(height-1,Math.floor((canopy.z+SHELTER_HALF_DEPTH+feather+Z)*density-.5));
  for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
   const edge=Math.min(SHELTER_HALF_WIDTH-Math.abs((ix+.5)/density-X-canopy.x),
    SHELTER_HALF_DEPTH-Math.abs((iz+.5)/density-Z-canopy.z));
   const u=clamp((edge+feather)/(feather+inside),0,1);
   const tone=Math.round(255*(1-.30*u*u*(3-2*u)));
   const i=iz*width+ix;
   if(tone<pixels[i])pixels[i]=tone;
  }
 }
 return {width,height,pixels};
}
export function caravanGroundGeometry(plan){
 const p=[],colors=[],uv=[],uv1=[],indices=[],road=new T.Color('#A58D68'),bank=new T.Color('#77784D'),stone=new T.Color('#8A8170');
 for(let z=-Z;z<=Z;z++)for(let x=-X;x<=X;x++){
  const y=plan.height(x,z);p.push(x,y,z);uv.push(x/4,z/4);uv1.push((x+X)/(2*X),(z+Z)/(2*Z));
  const c=road.clone().lerp(bank,clamp((Math.abs(x-plan.trail(z))-1.6)/2.7,0,1)).lerp(stone,clamp(y*.18,0,.5));
  c.multiplyScalar(.91+.06*Math.sin(x*2.21+z*1.79)+.035*Math.cos(x*4.13-z*2.32));colors.push(c.r,c.g,c.b);
 }
 for(let z=0;z<48;z++)for(let x=0;x<32;x++){
  const a=z*ROW+x,b=a+1,c=a+ROW,d=c+1;indices.push(a,c,b,b,c,d);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('uv1',new T.Float32BufferAttribute(uv1,2));g.setIndex(indices);
 g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return g;
}
// Owned hero contact decal: reuse the actual terrain's grid and diagonal.
// Four cells per axis contain the soft one-metre radius at every cell
// crossing. This affects presentation only, never walkability or physics.
export function writeCaravanContactPatch(plan,x,z,positions,uvs,previousCell=-1){
 if(!plan||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>X||Math.abs(z)>Z||
  positions?.length!==75||uvs?.length!==50)return null;
 const left=clamp(Math.floor(x)-1,-X,X-4),back=clamp(Math.floor(z)-1,-Z,Z-4);
 const cell=(back+Z)*ROW+left+X;
 for(let j=0;j<5;j++)for(let i=0;i<5;i++){
  const n=j*5+i,gx=left+i,gz=back+j;
  if(cell!==previousCell){
   positions[n*3]=gx;positions[n*3+1]=plan.height(gx,gz)+.012;positions[n*3+2]=gz;
  }
  uvs[n*2]=.5+(gx-x)/2;uvs[n*2+1]=.5+(gz-z)/2;
 }
 return cell;
}
export function createCaravanContactShadow(stage,plan){
 const positions=new Float32Array(75),uvs=new Float32Array(50),indices=[];
 for(let j=0;j<4;j++)for(let i=0;i<4;i++){
  const a=j*5+i,b=a+1,c=a+5,d=c+1;indices.push(a,c,b,b,c,d);
 }
 const g=new T.BufferGeometry();stage.geometries.add(g);
 const p=new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage);
 const uv=new T.BufferAttribute(uvs,2).setUsage(T.DynamicDrawUsage);
 g.setAttribute('position',p);g.setAttribute('uv',uv);g.setIndex(indices);
 // Zero-alpha border is preserved by clamp-to-edge sampling.
 const size=32,rgba=new Uint8Array(size*size*4);
 for(let j=0;j<size;j++)for(let i=0;i<size;i++){
  const r=Math.hypot(2*i/(size-1)-1,2*j/(size-1)-1),f=clamp((1-r)/.75,0,1);
  rgba[(j*size+i)*4+3]=Math.round(255*f*f*(3-2*f));
 }
 const map=new T.DataTexture(rgba,size,size,T.RGBAFormat,T.UnsignedByteType);stage.textures.add(map);
 map.name='caravan-contact-opacity';map.wrapS=map.wrapT=T.ClampToEdgeWrapping;
 map.colorSpace=T.NoColorSpace;map.magFilter=map.minFilter=T.LinearFilter;map.generateMipmaps=false;map.needsUpdate=true;
 const material=new T.MeshBasicMaterial({color:0x000000,map,transparent:true,opacity:.36,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
 stage.materials.add(material);
 const mesh=new T.Mesh(g,material);mesh.name='caravan-hero-contact';mesh.visible=false;
 // Not a solid camera obstacle; no stale frustum bound during cell changes.
 mesh.frustumCulled=false;stage.root.add(mesh);
 let lastX=NaN,lastZ=NaN,cell=-1;
 return {mesh,update(pose){
  if(!pose||!plan.canStand(pose.x,pose.z)){mesh.visible=false;return false;}
  mesh.visible=true;
  if(pose.x===lastX&&pose.z===lastZ)return true;
  const next=writeCaravanContactPatch(plan,pose.x,pose.z,positions,uvs,cell);
  if(next===null){mesh.visible=false;return false;}
  if(next!==cell)p.needsUpdate=true;
  uv.needsUpdate=true;cell=next;lastX=pose.x;lastZ=pose.z;return true;
 }};
}

// Sculpt the existing 80-triangle rock silhouette vertically, preserving
// every horizontal vertex and the original collision footprint. A smooth
// bounded warp gives a layered mineral surface without another draw pass,
// texture, or per-frame calculation. Transform the original sphere normals
// by the inverse transpose of the warp, rather than breaking UV seams.
export function caravanRockGeometry(){
 const g=new T.IcosahedronGeometry(1,1),p=g.attributes.position,n=g.attributes.normal,colors=[];
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
  const a=5*x+3*z,b=4*z-2*x,delta=.09*Math.sin(a)+.055*Math.cos(b),envelope=1-y*y;
  const height=y+envelope*delta;
  const fx=envelope*(.45*Math.cos(a)+.11*Math.sin(b));
  const fz=envelope*(.27*Math.cos(a)-.22*Math.sin(b));
  const fy=1-2*y*delta;
  const nx=n.getX(i)-fx*n.getY(i)/fy,ny=n.getY(i)/fy,nz=n.getZ(i)-fz*n.getY(i)/fy;
  const length=Math.hypot(nx,ny,nz);
  p.setY(i,height);n.setXYZ(i,nx/length,ny/length,nz/length);
  // Irregular horizontal mineral seams with warm oxide and cool slate.
  const layer=height+.14*x-.08*z+.055*Math.sin(7*x+4*z);
  const stripe=Math.pow(.5+.5*Math.sin(25*layer+1.2*Math.sin(4*z)),5);
  const grain=.5+.5*Math.sin(19*x+13*z+11*y);
  const shade=.79+.16*grain-.16*stripe;
  const warmth=.5+.5*Math.sin(8*layer+2*x);
  colors.push(shade*(.96+.12*warmth),shade*(.98+.025*warmth),shade*(1.045-.11*warmth));
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 g.computeBoundingBox();g.computeBoundingSphere();return g;
}

// Static tangent-space ripples from three periodic wave trains. Derive
// normals from one height field (no unrelated random RGB channels). This
// small linear-data texture is owned only by the two local water stops.
export function caravanWellNormal(){
 const size=64,rgba=new Uint8Array(size*size*4),tau=Math.PI*2;
 const waves=[[3,2,.046,.4],[-2,4,.031,1.7],[5,-1,.016,2.8]];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;let dx=0,dy=0;
  for(const [kx,ky,a,phase] of waves){
   const c=a*Math.cos(tau*(kx*u+ky*v)+phase);
   dx+=kx*c;dy+=ky*c;
  }
  const length=Math.hypot(dx,dy,1),i=(y*size+x)*4;
  rgba[i]=Math.round(127.5*(1-dx/length));
  rgba[i+1]=Math.round(127.5*(1-dy/length));
  rgba[i+2]=Math.round(127.5*(1+1/length));rgba[i+3]=255;
 }
 return {size,rgba};
}

export function saltGrassGeometry(){
 const p=[],i=[],colors=[];
 for(let blade=0;blade<5;blade++){
  // Five individually shaped leaves, narrow rooted bases, asymmetric
  // blades and a curved tip. Retain 25 vertices and 15 triangles per tuft.
  // The maximum horizontal footprint stays within the old 0.24m envelope.
  const a=blade*Math.PI*2/5+[.1,-.19,.13,-.08,.17][blade],dx=Math.cos(a),dz=Math.sin(a),sx=-dz,sz=dx;
  const h=[.49,.33,.56,.41,.37][blade],lean=[.19,.24,.14,.21,.23][blade],width=[.028,.019,.032,.024,.021][blade],o=p.length/3;
  const twist=[.025,-.014,.02,-.018,.012][blade],bend=lean*.34;
  p.push(-sx*width*.65,-.035,-sz*width*.65,sx*width*.65,-.035,sz*width*.65,
   dx*bend+sx*(twist-width),h*.57,dz*bend+sz*(twist-width),
   dx*bend+sx*(twist+width),h*.57,dz*bend+sz*(twist+width),
   dx*lean,h,dz*lean);
  i.push(o,o+1,o+2,o+1,o+3,o+2,o+2,o+3,o+4);
  const warmth=[.04,-.015,.02,.055,-.01][blade];
  colors.push(.44+warmth,.42,.31,.48+warmth,.44,.33,.76+warmth,.78,.62,.79+warmth,.80,.66,.94+warmth,.97,.82);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(i);g.computeVertexNormals();return g;
}

// A shared, bounded local leaf bend gives the salt grass motion without
// per-instance geometry, new draw calls or shader compilation. The root
// pair and all heights stay fixed. Only the owned 25 vertices are updated
// at 20 Hz; instance transforms and terrain collision remain immutable.
// The existing well normal map drifts without uploading new texture bytes.
function createCaravanAmbient(grass,waterNormal){
 const geometry=grass.geometry,position=geometry.attributes.position,normal=geometry.attributes.normal;
 const base=position.array.slice(),baseNormals=normal.array.slice();
 position.setUsage(T.DynamicDrawUsage);normal.setUsage(T.DynamicDrawUsage);
 geometry.computeBoundingSphere();geometry.boundingSphere.radius+=.04;
 geometry.computeBoundingBox();geometry.boundingBox.expandByVector(new T.Vector3(.04,0,.04));
 // InstancedMesh caches its own aggregate bounds. Include the complete
 // deformation envelope before the first render; do not disable culling.
 grass.computeBoundingSphere();grass.computeBoundingBox();
 let last=0;
 return seconds=>{
  if(!Number.isFinite(seconds)||seconds<0)return false;
  const frame=Math.floor(seconds*20);
  if(!Number.isSafeInteger(frame)||frame===last)return false;
  last=frame;
  if(frame===0){
   position.array.set(base);normal.array.set(baseNormals);normal.needsUpdate=true;
  }else{
   const time=frame/20;
   for(let blade=0;blade<5;blade++){
    const tip=(blade*5+4)*3,dx=base[tip],dz=base[tip+2],length=Math.hypot(dx,dz);
    const wave=.035*(.65*Math.sin(time*2.1+blade*.87)+.35*Math.sin(time*3.7-blade*.49));
    const bend=clamp(length+wave,0,.24)-length;
    for(let j=2;j<5;j++){
     const i=(blade*5+j)*3,f=(j===4?1:.45)*bend/length;
     position.array[i]=base[i]+dx*f;position.array[i+2]=base[i+2]+dz*f;
    }
   }
   geometry.computeVertexNormals();
  }
  position.needsUpdate=true;
  if(waterNormal)waterNormal.offset.set((frame/20*.014)%1,(frame/20*.009)%1);
  return true;
 };
}

// Real Three scene resources, no actor substitute and no WebGL context
// created here. An eventual host owns the camera, renderer and actual input.
export class CaravanStageScene{
 #plan;
 constructor(parent,plan){
  if(!parent?.isObject3D||!plan)throw Error('Invalid caravan stage');
  this.#plan=plan;this.root=new T.Group();this.root.name='WAY08_STAGE_'+plan.kind;this.dead=false;
  this.geometries=new Set();this.materials=new Set();this.instances=new Set();this.textures=new Set();
  const own=g=>{this.geometries.add(g);return g;};
  const mat=(color,extra={})=>{const m=new T.MeshStandardMaterial({color,roughness:.88,...extra});this.materials.add(m);return m;};
  const mesh=(name,g,m,x,y,z)=>{const a=new T.Mesh(g,m);a.name=name;a.position.set(x,y,z);this.root.add(a);return a;};
  try{
   parent.add(this.root);
   const detail=caravanGroundDetail(plan.seed,plan.stage);
   const groundMap=new T.DataTexture(detail.rgba,detail.size,detail.size,T.RGBAFormat,T.UnsignedByteType);
   this.textures.add(groundMap);groundMap.name='caravan-ground-detail';
   groundMap.wrapS=groundMap.wrapT=T.RepeatWrapping;groundMap.colorSpace=T.NoColorSpace;
   groundMap.magFilter=T.LinearFilter;groundMap.minFilter=T.LinearMipmapLinearFilter;
   groundMap.generateMipmaps=true;groundMap.needsUpdate=true;
   const relief=caravanGroundNormal(detail);
   const groundNormal=new T.DataTexture(relief.rgba,relief.size,relief.size,T.RGBAFormat,T.UnsignedByteType);
   groundNormal.name='caravan-ground-normal';this.textures.add(groundNormal);
   groundNormal.wrapS=groundNormal.wrapT=T.RepeatWrapping;groundNormal.colorSpace=T.NoColorSpace;
   groundNormal.magFilter=T.LinearFilter;groundNormal.minFilter=T.LinearMipmapLinearFilter;
   groundNormal.generateMipmaps=true;groundNormal.needsUpdate=true;
   const contact=caravanGroundOcclusion(plan);
   const groundAO=new T.DataTexture(contact.pixels,contact.width,contact.height,T.RedFormat,T.UnsignedByteType);
   groundAO.name='caravan-ground-contact-ao';this.textures.add(groundAO);
   groundAO.channel=1;groundAO.colorSpace=T.NoColorSpace;
   groundAO.wrapS=groundAO.wrapT=T.ClampToEdgeWrapping;
   groundAO.magFilter=T.LinearFilter;groundAO.minFilter=T.LinearMipmapLinearFilter;
   groundAO.generateMipmaps=true;groundAO.needsUpdate=true;
   this.ground=mesh('walkable-terrain',own(caravanGroundGeometry(plan)),mat('#FFFFFF',{vertexColors:true,map:groundMap,normalMap:groundNormal,aoMap:groundAO,aoMapIntensity:.85}),0,0,0);
   const mineral=caravanStoneSurface();
   const stoneTexture=(name,bytes)=>{
    const texture=new T.DataTexture(bytes,mineral.size,mineral.size,T.RGBAFormat,T.UnsignedByteType);
    texture.name=name;this.textures.add(texture);
    texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.colorSpace=T.NoColorSpace;
    texture.magFilter=T.LinearFilter;texture.minFilter=T.LinearMipmapLinearFilter;
    texture.generateMipmaps=true;texture.needsUpdate=true;return texture;
   };
   const stoneDetail={map:stoneTexture('caravan-stone-grain',mineral.color),normalMap:stoneTexture('caravan-stone-normal',mineral.normal)};
   const stone=mat('#847A68',stoneDetail),timber=mat('#62472F'),grass=mat('#9C9F62',{side:T.DoubleSide,vertexColors:true});
   const dummy=new T.Object3D(),color=new T.Color();
   const batch=(name,g,m,items,pose)=>{
    const b=new T.InstancedMesh(g,m,items.length);b.name=name;this.instances.add(b);this.root.add(b);
    items.forEach((s,i)=>{pose(s,i);dummy.updateMatrix();b.setMatrixAt(i,dummy.matrix);b.setColorAt(i,color);});
    b.instanceMatrix.needsUpdate=true;if(b.instanceColor)b.instanceColor.needsUpdate=true;b.computeBoundingSphere();return b;
   };
   // The deformed rock mesh already carries periodic UVs and mineral
   // strata vertex colours. Reuse the owned mineral maps at restrained
   // normal strength rather than upload another texture or add geometry.
   batch('solid-rocks',own(caravanRockGeometry()),mat('#A29B8D',{...stoneDetail,vertexColors:true,roughness:.94,normalScale:new T.Vector2(.6,.6)}),plan.solids.filter(s=>s.type==='rock'),(s,i)=>{
    dummy.position.set(s.x,s.y+s.r*.32,s.z);dummy.rotation.set(0,i*2.4,0);dummy.scale.set(s.r,s.r*.77,s.r);
    color.setScalar(.78+.17*Math.sin(i*2.7)**2);
   });
   const grassBatch=batch('salt-grass',own(saltGrassGeometry()),grass,plan.grass,s=>{
    dummy.position.set(s.x,s.y,s.z);dummy.rotation.set(0,s.yaw,0);dummy.scale.setScalar(s.scale);color.setScalar(s.shade);
   });
   // Physical containers are opaque; the acknowledged journal supplies the
   // exact unit display. Geometry and collision are independent of contents.
   const vessels=new T.Group();vessels.name='caravan-supply-vessels';this.root.add(vessels);
   const body=own(new T.LatheGeometry([
    [0,0],[.24,0],[.36,.08],[.42,.26],[.39,.58],[.25,.77],[.18,.81],[.18,.86],[0,.86]
   ].map(([x,y])=>new T.Vector2(x,y)),20));
   const lowerBand=own(new T.TorusGeometry(.405,.022,6,20));
   const upperBand=own(new T.TorusGeometry(.388,.022,6,20));
   const cap=own(new T.CylinderGeometry(.185,.185,.065,20));
   const vesselFooting=own(new T.CylinderGeometry(.32,.32,1,20));
   const grain=caravanVesselGrain();
   const vesselMap=new T.DataTexture(grain.rgba,grain.size,grain.size,T.RGBAFormat,T.UnsignedByteType);
   vesselMap.name='caravan-vessel-grain';this.textures.add(vesselMap);
   vesselMap.wrapS=vesselMap.wrapT=T.RepeatWrapping;vesselMap.colorSpace=T.NoColorSpace;
   vesselMap.magFilter=T.LinearFilter;vesselMap.minFilter=T.LinearMipmapLinearFilter;
   vesselMap.generateMipmaps=true;vesselMap.needsUpdate=true;
   const staveRelief=caravanVesselNormal(grain);
   const vesselNormal=new T.DataTexture(staveRelief.rgba,staveRelief.size,staveRelief.size,T.RGBAFormat,T.UnsignedByteType);
   vesselNormal.name='caravan-vessel-normal';this.textures.add(vesselNormal);
   vesselNormal.wrapS=vesselNormal.wrapT=T.RepeatWrapping;vesselNormal.colorSpace=T.NoColorSpace;
   vesselNormal.magFilter=T.LinearFilter;vesselNormal.minFilter=T.LinearMipmapLinearFilter;
   vesselNormal.generateMipmaps=true;vesselNormal.needsUpdate=true;
   const vesselWood=mat('#98663D',{roughness:.78,map:vesselMap,normalMap:vesselNormal}),vesselBand=mat('#39352C',{roughness:.66,metalness:.18});
   for(const [i,p] of plan.solids.filter(s=>s.type==='vessel').entries()){
    const group=new T.Group();group.name='water-vessel-'+(i+1);group.position.set(p.x,p.y,p.z);vessels.add(group);
    const part=(name,g,m,y,ring=false)=>{
     const o=new T.Mesh(g,m);o.name=name;o.position.y=y;if(ring)o.rotation.x=Math.PI/2;group.add(o);
    };
    // Support the upright container across its complete footprint, even
    // on a slope. The buried stone remains inside the existing collision.
    const range=caravanPropGroundRange(plan,p.x,p.z,.32);
    const bottom=range.low-p.y-.025,top=range.high-p.y+.035;
    const footing=new T.Mesh(vesselFooting,stone);
    footing.name='vessel-stone-footing';footing.position.y=(top+bottom)/2;footing.scale.y=top-bottom;group.add(footing);
    part('vessel-body',body,vesselWood,top);
    part('vessel-lower-band',lowerBand,vesselBand,top+.25,true);
    part('vessel-upper-band',upperBand,vesselBand,top+.57,true);
    part('vessel-cap',cap,timber,top+.875);
   }
   const harness=plan.solids.find(s=>s.type==='harness');
   if(harness){
    const stand=new T.Group();stand.name='caravan-harness-stand';stand.position.set(harness.x,harness.y,harness.z);this.root.add(stand);
    const leather=mat('#59402C',{roughness:.92}),fitting=mat('#A18B59',{roughness:.48,metalness:.45});
    const unit=own(new T.BoxGeometry(1,1,1)),loop=own(new T.TorusGeometry(.22,.035,8,24)),buckle=own(new T.TorusGeometry(.073,.014,6,12));
    const part=(name,g,m,x,y,z,sx=1,sy=1,sz=1)=>{
     const o=new T.Mesh(g,m);o.name=name;o.position.set(x,y,z);o.scale.set(sx,sy,sz);stand.add(o);return o;
    };
    // Each cross-foot rests on a level stone sill seated across its
    // actual rectangular terrain footprint, rather than at one point.
    const feet=[-.42,.42].map(z=>{
     const range=caravanPropGroundRange(plan,harness.x,harness.z+z,.275,.08);
     return {z,bottom:range.low-harness.y-.025,seat:range.high-harness.y+.025};
    });
    const top=Math.max(...feet.map(f=>f.seat))+1.14;
    for(const f of feet){
     part('stand-stone-sill',unit,stone,0,(f.bottom+f.seat)/2,f.z,.55,f.seat-f.bottom,.16);
     part('stand-foot',unit,timber,0,f.seat+.065,f.z,.55,.13,.16);
     part('stand-upright',unit,timber,0,(f.seat+.13+top)/2,f.z,.13,top-f.seat-.13,.13);
    }
    part('stand-crossbar',unit,timber,0,top,0,.18,.14,1.04);
    for(const z of [-.25,.25]){
     part('leather-harness-loop',loop,leather,0,top-.22,z,1,1.3,1);
     part('harness-strap',unit,leather,-.21,top-.32,z,.045,.53,.13);
     part('brass-harness-fitting',buckle,fitting,-.24,top-.43,z).rotation.y=Math.PI/2;
    }
   }
   const ledger=plan.solids.find(s=>s.type==='ledger');
   if(ledger){
    const stand=new T.Group();stand.name='caravan-arrival-ledger';stand.position.set(ledger.x,ledger.y,ledger.z);this.root.add(stand);
    const unit=own(new T.BoxGeometry(1,1,1)),paper=mat('#D8C69D'),ink=mat('#69543A'),binding=mat('#573A29');
    const part=(name,m,x,y,z,sx,sy,sz)=>{
     const o=new T.Mesh(unit,m);o.name=name;o.position.set(x,y,z);o.scale.set(sx,sy,sz);stand.add(o);return o;
    };
    // Separate stone pads protect the timber legs and meet the actual
    // terrain under all four corners, while retaining a level desk.
    const feet=[-.34,.34].flatMap(x=>[-.26,.26].map(z=>{
     const range=caravanPropGroundRange(plan,ledger.x+x,ledger.z+z,.07);
     return {x,z,bottom:range.low-ledger.y-.025,seat:range.high-ledger.y+.025};
    }));
    const top=Math.max(...feet.map(f=>f.seat))+1.04;
    for(const f of feet){
     part('ledger-stone-pad',stone,f.x,(f.bottom+f.seat)/2,f.z,.14,f.seat-f.bottom,.14);
     part('ledger-leg',timber,f.x,(f.seat+top)/2,f.z,.1,top-f.seat,.1);
    }
    part('ledger-desk',timber,0,top,0,.88,.12,.68);
    part('ledger-binding',binding,0,top+.092,0,.62,.064,.48);
    for(const x of [-.145,.145]){
     part('ledger-page',paper,x,top+.132,0,.28,.024,.44);
     for(let i=0;i<4;i++)part('ledger-rule',ink,x,top+.146,-.14+i*.08,.21,.004,.012);
    }
   }
   this.target=caravanStageTarget(plan);
   this.marker=mesh('advisory-encounter-marker',own(new T.OctahedronGeometry(.27)),mat('#F1CC79',{emissive:'#CF8B2E',emissiveIntensity:.35}),this.target.x,this.target.y+1.6,this.target.z);
   // Share the goal's owned geometry; cyan pin is independently visible.
   // The goal parent has only a translation. Separate the markers in Y
   // even when their ground positions coincide; neither is a solid.
   this.pinMarker=new T.Mesh(this.marker.geometry,mat('#62E4E8',{emissive:'#249CA5',emissiveIntensity:.55}));
   this.pinMarker.name='advisory-caravan-map-pin';
   this.pinMarker.visible=false;this.marker.add(this.pinMarker);
   let waterNormal=null;
   const well=plan.solids.find(s=>s.type==='well');
   if(well){
    // Continuous annular masonry: the opening is real, not a painted disk
    // over a solid cylinder. Bound the actual triangulated ground by its
    // surrounding grid vertices, so the foundation and water cannot float
    // or intersect exposed terrain even on a sloped water-stop site.
    let low=Infinity,high=-Infinity;
    for(let x=Math.floor(well.x-well.r);x<=Math.ceil(well.x+well.r);x++)
     for(let z=Math.floor(well.z-well.r);z<=Math.ceil(well.z+well.r);z++){
      const y=plan.height(x,z)-well.y;low=Math.min(low,y);high=Math.max(high,y);
     }
    const bottom=low-.12,top=high+.70,neck=top-.16;
    const masonry=mat('#847A68',{...stoneDetail,vertexColors:true,roughness:.94});
    const ashlar=(profile)=>{
     const g=own(new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),48));
     const p=g.attributes.position,colors=[];
     for(let i=0;i<p.count;i++){
      const ring=i%profile.length,sector=Math.floor(i/profile.length)%48;
      const shade=profile[ring][2]*(.91+.09*Math.sin(Math.floor(sector/4)*2.17+ring*.31)**2);
      colors.push(shade,shade,shade);
     }
     g.setAttribute('color',new T.Float32BufferAttribute(colors,3));return g;
    };
    const h=(neck-bottom)/3;
    const wall=[[.72,bottom,.67],[1.04,bottom,.76],[1.08,bottom+.055,.89]];
    for(let i=1;i<=2;i++){
     const y=bottom+h*i;
     wall.push([1.08,y-.025,.97],[1.045,y-.008,.72],[1.045,y+.008,.72],[1.08,y+.025,.96]);
    }
    wall.push([1.08,neck,.95],[.72,neck,.73],[.72,bottom,.67]);
    mesh('well-base',ashlar(wall),masonry,well.x,well.y,well.z);
    mesh('well-stone-rim',ashlar([[.72,neck,.72],[1.075,neck,.8],[1.1,neck+.04,.93],
     [1.1,top-.045,.98],[1.055,top,1],[.765,top,.95],[.72,top-.04,.78],[.72,neck,.72]]),
     masonry,well.x,well.y,well.z);
    // The slightly overlapping water disk seals the inner polygon; its
    // height is visual only and never changes the acknowledged refill.
    const detail=caravanWellNormal();
    const normal=new T.DataTexture(detail.rgba,detail.size,detail.size,T.RGBAFormat,T.UnsignedByteType);
    normal.name='caravan-well-normal';this.textures.add(normal);
    normal.wrapS=normal.wrapT=T.RepeatWrapping;normal.colorSpace=T.NoColorSpace;
    normal.magFilter=T.LinearFilter;normal.minFilter=T.LinearMipmapLinearFilter;
    normal.generateMipmaps=true;normal.needsUpdate=true;waterNormal=normal;
    const disk=own(new T.CircleGeometry(.735,48)),p=disk.attributes.position,colors=[];
    // A darker central pool and slightly lighter shallow masonry edge,
    // in linear vertex colors. Exact disk geometry and refill logic remain.
    for(let i=0;i<p.count;i++){
     const f=clamp(Math.hypot(p.getX(i),p.getY(i))/.735,0,1);
     colors.push(.69+.28*f,.78+.22*f,.87+.13*f);
    }
    disk.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const water=mesh('well-water',disk,
     mat('#345B5F',{roughness:.22,vertexColors:true,normalMap:normal,normalScale:new T.Vector2(.75,.75)}),well.x,well.y+top-.29,well.z);
    water.rotation.x=-Math.PI/2;
   }
   if(plan.landmark?.type==='temporary-shelter'){
    const l=plan.landmark,roofY=plan.height(l.x,l.z)+2.55,pole=own(new T.CylinderGeometry(.12,.16,1,8));
    const foot=own(new T.CylinderGeometry(.16,.16,1,12));
    // Tensioned cloth has a shallow sag, actual support heights and sewn
    // panel shading. Ground collision and the canonical stop are unchanged.
    const clothY=x=>{const u=Math.abs(x)/SHELTER_HALF_WIDTH;return .62*(1-u)-.44*u*(1-u);};
    const supports=plan.solids.filter(s=>s.type==='post');
    // Batch all four seated footings under the existing static shelter
    // owner. The recursive camera probe still sees their exact geometry,
    // and the root object budget is unchanged by the new masonry.
    const canopy=new T.Group();canopy.name='temporary-canvas';canopy.position.set(l.x,roofY,l.z);
    const footings=new T.InstancedMesh(foot,stone,supports.length);
    footings.name='shelter-post-footings';this.instances.add(footings);canopy.add(footings);
    const matrix=new T.Matrix4();
    for(const [i,s] of supports.entries()){
     const range=caravanPropGroundRange(plan,s.x,s.z,s.r);
     const bottom=range.low-.025,seat=range.high+.025,top=roofY+clothY(s.x-l.x);
     matrix.makeScale(1,seat-bottom,1).setPosition(s.x-l.x,(bottom+seat)/2-roofY,s.z-l.z);
     footings.setMatrixAt(i,matrix);
     const post=mesh('shelter-post',pole,timber,s.x,(seat+top)/2,s.z);post.scale.y=top-seat;
    }
    footings.instanceMatrix.needsUpdate=true;footings.computeBoundingSphere();
    // Preserve the original direct-child order for the remaining props.
    this.root.add(canopy);
    const xs=[-SHELTER_HALF_WIDTH,-1.55,-1.35,-1.05,-.75,-.45,-.15,0,.15,.45,.75,1.05,1.35,1.55,SHELTER_HALF_WIDTH];
    const pos=[],colors=[],uv=[],indices=[];
    for(let j=0;j<=12;j++){
     const z=-SHELTER_HALF_DEPTH+2*SHELTER_HALF_DEPTH*j/12;
     for(const x of xs){
      pos.push(x,clothY(x),z);uv.push((x+SHELTER_HALF_WIDTH)/(2*SHELTER_HALF_WIDTH),j/12);
      const hem=Math.abs(x)>1.89||j===0||j===12;
      const shade=hem?.76:(j%3===0?.86:.96-.025*Math.abs(x)/SHELTER_HALF_WIDTH);
      colors.push(shade,shade,shade);
     }
    }
    const stride=xs.length;
    for(let j=0;j<12;j++)for(let i=0;i<stride-1;i++){
     const a=j*stride+i,b=a+1,c=a+stride,d=c+1;indices.push(a,c,b,b,c,d);
    }
    const g=own(new T.BufferGeometry());
    g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
    const weave=caravanShelterWeave();
    const canvasMap=new T.DataTexture(weave.rgba,weave.size,weave.size,T.RGBAFormat,T.UnsignedByteType);
    canvasMap.name='caravan-shelter-weave';this.textures.add(canvasMap);
    canvasMap.wrapS=canvasMap.wrapT=T.RepeatWrapping;canvasMap.repeat.set(4,4);
    canvasMap.colorSpace=T.NoColorSpace;canvasMap.magFilter=T.LinearFilter;
    canvasMap.minFilter=T.LinearMipmapLinearFilter;canvasMap.generateMipmaps=true;canvasMap.needsUpdate=true;
    const wovenRelief=caravanShelterNormal();
    const canvasNormal=new T.DataTexture(wovenRelief.rgba,wovenRelief.size,wovenRelief.size,T.RGBAFormat,T.UnsignedByteType);
    canvasNormal.name='caravan-shelter-normal';this.textures.add(canvasNormal);
    canvasNormal.wrapS=canvasNormal.wrapT=T.RepeatWrapping;canvasNormal.repeat.copy(canvasMap.repeat);
    canvasNormal.colorSpace=T.NoColorSpace;canvasNormal.magFilter=T.LinearFilter;
    canvasNormal.minFilter=T.LinearMipmapLinearFilter;canvasNormal.generateMipmaps=true;canvasNormal.needsUpdate=true;
    const cloth=new T.Mesh(g,mat('#C4AC80',{side:T.DoubleSide,vertexColors:true,roughness:.96,map:canvasMap,normalMap:canvasNormal}));
    cloth.name='shelter-tensioned-cloth';canopy.add(cloth);
    const unit=own(new T.BoxGeometry(1,1,1));
    for(const x of [-1.55,0,1.55]){
     const beam=new T.Mesh(unit,timber);beam.name='shelter-longitudinal-rail';
     beam.position.set(x,clothY(x)-.115,0);beam.scale.set(.12,.12,3.48);canopy.add(beam);
    }
    // Bent cross frames follow the roof underneath the fabric.
    for(const z of [-1.65,1.65]){
     const frame=[-1.55,-.75,0,.75,1.55];
     for(let i=1;i<frame.length;i++){
      const a=frame[i-1],b=frame[i],ay=clothY(a)-.14,by=clothY(b)-.14;
      const beam=new T.Mesh(unit,timber);beam.name='shelter-cross-frame';
      beam.position.set((a+b)/2,(ay+by)/2,z);beam.scale.set(Math.hypot(b-a,by-ay),.12,.13);
      beam.rotation.z=Math.atan2(by-ay,b-a);canopy.add(beam);
     }
    }
   }
   this.ambient=createCaravanAmbient(grassBatch,waterNormal);
  }catch(e){this.dispose();throw e;}
 }
 setWaypoint(target){
  if(this.dead)return false;
  if(target===null){this.pinMarker.visible=false;return true;}
  const pin=caravanPinAt(this.#plan,target?.x,target?.z);
  if(!pin)return false;
  this.pinMarker.position.set(pin.x-this.marker.position.x,pin.y+2.25-this.marker.position.y,pin.z-this.marker.position.z);
  this.pinMarker.visible=true;return true;
 }
 animate(seconds,calm=false){return !this.dead&&this.ambient(calm?0:seconds);}
 dispose(){
  if(this.dead)return;this.dead=true;this.root.removeFromParent();
  for(const b of this.instances)b.dispose();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();
  for(const t of this.textures)t.dispose();
  this.root.clear();this.instances.clear();this.geometries.clear();this.materials.clear();this.textures.clear();
 }
}

/** Session-local locomotion for a single encounter stage. The scene host
 * supplies normalized input and camera yaw (+Z forward at yaw 0). Only
 * actual swept motion contributes to speed/heading; no save or board
 * operation is performed here. Dispose with the owning stage/context.
 */
export class CaravanStageWalker {
 #plan; #position; #vx=0; #vz=0; #heading=0; #speed=0; #dead=false;
 constructor(plan){
  if(!plan||!plan.spawn||!plan.canStand(plan.spawn.x,plan.spawn.z))throw Error('Invalid caravan walker stage');
  this.#plan=plan;this.#position=Object.freeze({...plan.spawn,y:plan.height(plan.spawn.x,plan.spawn.z)});
 }
 snapshot(){
  return Object.freeze({...this.#position,heading:this.#heading,speed:this.#speed});
 }
 // Immediate stop on pause, focus loss or pointer cancellation. Ordinary
 // neutral analog input uses acceleration-limited deceleration instead.
 stop(){
  this.#vx=0;this.#vz=0;this.#speed=0;
  return this.snapshot();
 }
 dispose(){this.stop();this.#dead=true;}
 advance(axisX,axisZ,cameraYaw,seconds){
  if(this.#dead||![axisX,axisZ,cameraYaw,seconds].every(Number.isFinite)||seconds<0)return null;
  const length=Math.hypot(axisX,axisZ);if(!Number.isFinite(length))return null;
  const elapsed=Math.min(seconds,.1);
  if(elapsed===0)return this.snapshot();
  const norm=Math.max(1,length),c=Math.cos(cameraYaw),s=Math.sin(cameraYaw);
  const tx=4*(axisX/norm*c+axisZ/norm*s),tz=4*(axisZ/norm*c-axisX/norm*s);
  // At exact rest, one zero-distance swept step preserves the ground check
  // and pose without repeating identical collision/height work at 120 Hz.
  // Any residual velocity or nonzero input retains the full integration.
  const n=length===0&&this.#vx===0&&this.#vz===0?1:Math.ceil(elapsed*120),dt=elapsed/n;
  let travelled=0;
  for(let i=0;i<n;i++){
   const dx=tx-this.#vx,dz=tz-this.#vz,delta=Math.hypot(dx,dz);
   const limit=(length===0?16:12)*dt;
   const f=delta===0?0:Math.min(1,limit/delta);
   this.#vx+=dx*f;this.#vz+=dz*f;
   const before=this.#position,next=stepCaravanStage(this.#plan,before,this.#vx/4,this.#vz/4,dt);
   // Use achieved, rather than requested, velocity after swept collision.
   if(!next){this.stop();return null;}
   const mx=next.x-before.x,mz=next.z-before.z,moved=Math.hypot(mx,mz);
   this.#position=next;this.#vx=mx/dt;this.#vz=mz/dt;travelled+=moved;
   if(moved>1e-7){
    const target=Math.atan2(mx,mz),angle=target-this.#heading;
    const shortest=Math.atan2(Math.sin(angle),Math.cos(angle));
    this.#heading+=clamp(shortest,-8*dt,8*dt);
    this.#heading=Math.atan2(Math.sin(this.#heading),Math.cos(this.#heading));
   }
  }
  this.#speed=travelled/elapsed;
  return this.snapshot();
 }
}


/** Third-person encounter camera. The probes use the actual rendered solid
 * geometry, including the pitched shelter canvas; grass and the actor never
 * obstruct the view. Inward clipping is immediate; outward recovery is damped.
 * The caller supplies the sole camera/context. No renderer or RAF is allocated.
 */
export class CaravanStageCamera {
 #camera; #solids; #ray=new T.Raycaster(); #look=new T.Vector3();
 #direction=new T.Vector3(); #right=new T.Vector3(); #up=new T.Vector3();
 #origin=new T.Vector3(); #desiredYaw=0; #yaw=0; #desiredPitch=.48; #pitch=.48;
 #desiredRadius=8; #radius=8; #visibleRadius=8; #ready=false;
 #staticCollision=false; #probeKey=null; #probeLimit=0; #probeHits=[];
 #propBounds=null; #probeObjects=[];
 constructor(camera,scene,{staticCollision=false}={}){
  if(!camera?.isPerspectiveCamera||!scene?.root?.isObject3D)throw Error('Invalid caravan camera');
  this.#camera=camera;
  // Only the owned encounter view opts in: these terrain/prop meshes and
  // their world transforms remain fixed for the lifetime of its camera.
  // Other callers keep the live geometry probes by default.
  this.#staticCollision=staticCollision===true;
  this.#solids=scene.root.children.filter(o=>['walkable-terrain','solid-rocks','well-stone-rim','well-base','shelter-post','shelter-post-footing','temporary-canvas','caravan-supply-vessels','caravan-harness-stand','caravan-arrival-ledger'].includes(o.name));
  scene.root.updateWorldMatrix(true,true);
  // Only the immutable encounter owner may cache world-space solid bounds.
  // Include the actual terrain and instanced rocks: upward eye probes often
  // miss their entire height range. Box3 includes all instance transforms.
  // A hit still uses the original exact recursive geometry raycast.
  if(this.#staticCollision)this.#propBounds=this.#solids.map(o=>{
   const box=new T.Box3().setFromObject(o);
   if(box.isEmpty()||![box.min.x,box.min.y,box.min.z,box.max.x,box.max.y,box.max.z].every(Number.isFinite))return null;
   return box.expandByScalar(1e-5);
  });
 }
 orbit(yaw,pitch,radius){
  if(![yaw,pitch,radius].every(Number.isFinite))return false;
  this.#desiredYaw=Math.atan2(Math.sin(yaw),Math.cos(yaw));
  this.#desiredPitch=clamp(pitch,.26,.92);this.#desiredRadius=clamp(radius,4,12);return true;
 }
 update(pose,seconds){
  if(!pose||![pose.x,pose.y,pose.z,seconds].every(Number.isFinite)||seconds<0)return null;
  const dt=Math.min(.1,seconds),f=this.#ready?1-Math.exp(-10*dt):1;
  const delta=this.#desiredYaw-this.#yaw;
  this.#yaw+=Math.atan2(Math.sin(delta),Math.cos(delta))*f;
  this.#pitch+=(this.#desiredPitch-this.#pitch)*f;this.#radius+=(this.#desiredRadius-this.#radius)*f;
  this.#look.set(pose.x,pose.y+1.45,pose.z);
  const c=Math.cos(this.#pitch);
  this.#direction.set(Math.sin(this.#yaw)*c,Math.sin(this.#pitch),Math.cos(this.#yaw)*c);
  this.#right.set(Math.cos(this.#yaw),0,-Math.sin(this.#yaw));
  this.#up.crossVectors(this.#direction,this.#right).normalize();
  // Five parallel visibility probes bound the near-camera clearance rather
  // than relying on a centre ray alone. This is not a physics sphere cast.
  let limit=this.#radius;
  const key=this.#probeKey;
  // Exact same ray origins/direction/range only; never quantize a moving
  // camera or reuse a previous obstruction after a change of pose.
  if(this.#staticCollision&&key&&key[0]===pose.x&&key[1]===pose.y&&key[2]===pose.z&&
   key[3]===this.#yaw&&key[4]===this.#pitch&&key[5]===this.#radius){
   limit=this.#probeLimit;
  }else{
   const padding=.20;
   for(const [x,y] of [[0,0],[padding,0],[-padding,0],[0,padding],[0,-padding]]){
    this.#origin.copy(this.#look).addScaledVector(this.#right,x).addScaledVector(this.#up,y);
    this.#ray.set(this.#origin,this.#direction);this.#ray.near=0;this.#ray.far=this.#radius;
    this.#probeHits.length=0;
    let objects=this.#solids;
    if(this.#propBounds){
     objects=this.#probeObjects;objects.length=0;
     for(let i=0;i<this.#solids.length;i++){
      const box=this.#propBounds[i];
      if(!box||this.#ray.ray.intersectsBox(box))objects.push(this.#solids[i]);
     }
    }
    this.#ray.intersectObjects(objects,true,this.#probeHits);
    this.#probeObjects.length=0;
    const hit=this.#probeHits[0];
    if(hit)limit=Math.min(limit,Math.max(.03,hit.distance-padding));
   }
   this.#probeHits.length=0;
   if(this.#staticCollision){
    this.#probeKey=[pose.x,pose.y,pose.z,this.#yaw,this.#pitch,this.#radius];
    this.#probeLimit=limit;
   }
  }
  const outward=this.#ready?this.#visibleRadius+(limit-this.#visibleRadius)*(1-Math.exp(-5*dt)):limit;
  this.#visibleRadius=Math.min(limit,outward);this.#ready=true;
  this.#camera.position.copy(this.#look).addScaledVector(this.#direction,this.#visibleRadius);
  this.#camera.lookAt(this.#look);this.#camera.updateMatrixWorld(true);
  // View forward is opposite eye orbit. Walker's mathematical +X axis is
  // opposite screen-right for its +Z-forward convention; the view maps it.
  return Object.freeze({yaw:Math.atan2(-this.#direction.x,-this.#direction.z),radius:this.#visibleRadius,limit});
 }
}

/** The real shipped hero rig and terrain share one owner. A browser/native
 * host supplies an existing camera, frame clock and real input. No board,
 * profile, reward, travel day or navigation operation is available here.
 */
export class CaravanStageView {
 #root; #stage; #walker; #hero; #contact; #plan; #camera; #drawn; #clock=0; #distance=0; #dead=false; #calm; #guidance=null; #inspectionPreview;
 constructor(parent,camera,plan,{calm=false}={}){
  if(!parent?.isScene||!camera?.isPerspectiveCamera||!plan)throw Error('Invalid caravan view');
  this.#plan=plan;this.#inspectionPreview=createCaravanInspectionPreview(plan);this.#root=new T.Group();this.#root.name='WAY08_ENCOUNTER_VIEW';this.#calm=Boolean(calm);
  try{
   parent.add(this.#root);
   this.#stage=new CaravanStageScene(this.#root,plan);
   this.#contact=createCaravanContactShadow(this.#stage,plan);
   this.#walker=new CaravanStageWalker(plan);
   this.#hero=new MadgerHero(this.#root,()=>0,null,()=>0);
   this.#hero.shadow.visible=false;
   this.#root.add(new T.HemisphereLight('#DCEBFA','#8F785D',1.7));
   const sun=new T.DirectionalLight('#FFE2B4',2.2);sun.position.set(-8,16,6);this.#root.add(sun);
   this.#camera=new CaravanStageCamera(camera,this.#stage,{staticCollision:true});
   this.#present(this.#walker.snapshot(),0);
  }catch(error){try{this.dispose();}catch{}throw error;}
 }
 #present(pose,dt){
  this.#clock+=dt;this.#distance+=pose.speed*dt;
  this.#stage.animate(this.#clock,this.#calm);
  this.#hero.update({id:'way08-stage',board:'overgrown',route:'main',mode:pose.speed>.03?'running':'ready',
   distance:this.#distance,x:0,vx:0,y:0,speed:pose.speed,slide:0,slideAge:0,time:this.#clock,
   hubGaitDelta:dt,hubGaitSpeed:pose.speed},this.#clock,this.#calm,true);
  this.#hero.root.position.set(pose.x,pose.y-.125,pose.z);
  this.#hero.root.rotation.y=pose.heading+Math.PI;
  this.#hero.shadow.visible=false;
  this.#contact.update(pose);
  this.#drawn=this.#camera.update(pose,dt);
  const previous=this.#guidance;
  this.#guidance=caravanStageGuidance(this.#stage.target,pose,this.#drawn.yaw);
  if(previous?.nearby!==this.#guidance.nearby)this.#stage.marker.material.color.set(this.#guidance.nearby?'#A4E6B7':'#F1CC79');
  return Object.freeze({pose,camera:this.#drawn});
 }
 guidance(target=null){return this.#dead?null:target?caravanStageGuidance(target,this.#walker.snapshot(),this.#drawn.yaw):this.#guidance;
 }
 setWaypoint(target){return !this.#dead&&this.#stage.setWaypoint(target);}
 mapPosition(){return this.#dead?null:this.#walker.snapshot();}
 inspection(supplies){return this.#dead?null:inspectCaravanStage(this.#plan,this.#walker.snapshot(),supplies);}
 previewInspection(supplies){return this.#dead?null:this.#inspectionPreview(this.#walker.snapshot(),supplies);}
 orbit(yaw,pitch,radius){return !this.#dead&&this.#camera.orbit(yaw,pitch,radius);}
 advance(screenX,forward,seconds){
  if(this.#dead||![screenX,forward,seconds].every(Number.isFinite)||seconds<0)return null;
  const pose=this.#walker.advance(-screenX,forward,this.#drawn.yaw,seconds);
  return pose?this.#present(pose,Math.min(.1,seconds)):null;
 }
 stop(){return this.#dead?null:this.#present(this.#walker.stop(),0);}
 dispose(){
  if(this.#dead)return;this.#dead=true;
  this.#walker?.dispose();
  try{this.#hero?.dispose();}finally{
   try{this.#stage?.dispose();}finally{this.#root.removeFromParent();this.#root.clear();}
  }
 }
}


/** Stage-local trusted input adapter for the externally owned scene and
 * frame clock. Distinct movement and camera surfaces prevent a second
 * touch from stealing the walking contact. The host owns lifecycle and
 * durable journal permissions; this adapter cannot change the board.
 * Set active only after the mounted renderer is ready and the journal
 * permits interaction. The host supplies touch-action:none surfaces.
 */
export function bindCaravanStageInput({view,root,stick,cameraSurface,windowTarget,documentTarget,canInteract}){
 if(!view||!root?.contains(stick)||!root.contains(cameraSurface)||stick===cameraSurface||
  stick.contains(cameraSurface)||cameraSurface.contains(stick)||typeof canInteract!=='function')throw Error('Invalid caravan input owner');
 let active=false,dead=false,focused=true,pageVisible=true,ax=0,az=0,walkId=null,drag=null,frameRetired=false;
 let yaw=0,pitch=.48,radius=8,pinchRadius=8,clearWalk=()=>{},clearCamera=()=>{};
 const keys=createSettlementKeyboardState(),listeners=[];
 const listen=(target,name,fn,options)=>{
  target.addEventListener(name,fn,options);listeners.push(()=>target.removeEventListener(name,fn,options));
 };
 const blocked=()=>dead||!active||!focused||!pageVisible||documentTarget.hidden||!canInteract();
 const stop=(force=true)=>{
  keys.clear();clearWalk();clearCamera();ax=az=0;walkId=null;drag=null;
  // A journal can withhold permission for many rendered frames. Retire
  // contacts each time (permission may have flickered between frames),
  // but do not repeatedly present the same stopped hero/camera pose.
  if(!force&&frameRetired)return null;
  const result=view.stop();frameRetired=true;return result;
 };
 const sync=()=>{if(blocked())stop();};
 const orbit=()=>view.orbit(yaw,pitch,radius);
 const stickMove=e=>{
  const b=stick.getBoundingClientRect(),r=Math.min(b.width,b.height)*.36;
  if(!Number.isFinite(r)||r<=0||![e.clientX,e.clientY,b.left,b.top].every(Number.isFinite)){ax=az=0;return;}
  const x=(e.clientX-b.left-b.width/2)/r,z=(b.top+b.height/2-e.clientY)/r,l=Math.hypot(x,z);
  if(!Number.isFinite(l)||l<.08){ax=az=0;return;}
  const gain=Math.min(1,(l-.08)/.92)/l;
  ax=x*gain;az=z*gain;
 };
 const retire=()=>{
  if(dead)return;
  active=false;dead=true;
  try{stop();}finally{for(const off of listeners.splice(0).reverse())off();}
 };
 try{
  // Observe the owning cancellation before the common pointer binding
  // clears its identity. Normal pointerup leaves acceleration-limited coast.
  for(const name of ['pointercancel','lostpointercapture'])listen(stick,name,e=>{
   if(e.isTrusted===true&&e.pointerId===walkId)stop();
  });
  // A chorded mouse/pen can lose its primary button without pointerup.
  // Match the common binding's contact test, but stop achieved velocity
  // immediately instead of treating cancellation as ordinary analog coast.
  listen(stick,'pointermove',e=>{
   if(e.isTrusted===true&&e.pointerId===walkId&&(e.pointerType==='mouse'||e.pointerType==='pen')&&(e.buttons&1)===0)stop();
  });
  clearWalk=bindSettlementPointer(listen,stick,{blocked,
   start:e=>{walkId=e.pointerId;stickMove(e);},move:stickMove,end:()=>{ax=az=0;walkId=null;}});
  clearCamera=bindSettlementPointer(listen,cameraSurface,{blocked,
   start:e=>{drag=[e.clientX,e.clientY];},
   move:e=>{
    if(!drag||![e.clientX,e.clientY,...drag].every(Number.isFinite)){drag=null;return;}
    yaw=Math.atan2(Math.sin(yaw-(e.clientX-drag[0])*.008),Math.cos(yaw-(e.clientX-drag[0])*.008));
    pitch=clamp(pitch+(e.clientY-drag[1])*.005,.26,.92);drag=[e.clientX,e.clientY];orbit();
   },end:()=>{drag=null;},pinch:(ratio,begin)=>{
    if(begin){pinchRadius=radius;drag=null;}
    else if(Number.isFinite(ratio)&&ratio>0){radius=clamp(pinchRadius*ratio,4,12);orbit();}
   }});
  bindSettlementWheel(listen,cameraSurface,{blocked:()=>blocked()||clearCamera.isPinching(),adjust:d=>{radius=clamp(radius+d,4,12);orbit();}});
  const uiControl=target=>Boolean(target?.closest?.('[data-caravan-map-control]')||target?.closest?.('[data-caravan-action-control]'));
  listen(root,'keydown',e=>{
   // Focused map and journal controls must not acquire physical walking keys.
   // The separate touch contact remains independent.
   if(e.isTrusted===true&&uiControl(e.target)){keys.clear();return;}
   // Discrete keyboard orbit uses the same bounded camera state as touch.
   // Do not steal a live drag/pinch, a control, editable focus or OS shortcut.
   if(typeof e.key!=='string')return;
   const key=e.key.toLowerCase();
   if(['j','l','i','k','u','o','home'].includes(key)){
    const editable=Boolean(e.target?.isContentEditable||e.target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="spinbutton"],[role="slider"]'));
    if(e.isTrusted!==true)return;
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing||editable||blocked()){keys.clear();return;}
    if(e.shiftKey||drag!==null||clearCamera.isPinching())return;
    e.preventDefault();
    // No repeat can resume a camera command after a lifecycle boundary.
    if(e.repeat)return;
    if(key==='home'){yaw=0;pitch=.48;radius=8;}
    else if(key==='j'||key==='l'){
     const next=yaw+(key==='j'?-.18:.18);
     yaw=Math.atan2(Math.sin(next),Math.cos(next));
    }else if(key==='i'||key==='k')pitch=clamp(pitch+(key==='i'?.08:-.08),.26,.92);
    else radius=clamp(radius+(key==='u'?-.75:.75),4,12);
    orbit();return;
   }
   // Movement only; leave journal activation and other controls untouched.
   if(['e','shift'].includes(key))return;
   keys.press(e,blocked,()=>{});
  });
  listen(windowTarget,'keyup',e=>keys.release(e),true);
  listen(root,'focusin',e=>{
   if(e.isTrusted===true&&uiControl(e.target))keys.clear();
   else keys.focus(e);
  },true);
  listen(root,'focusout',e=>{if(e.isTrusted===true&&!root.contains(e.relatedTarget))stop();});
  listen(windowTarget,'blur',()=>{focused=false;sync();});
  listen(windowTarget,'focus',()=>{focused=true;sync();});
  listen(windowTarget,'pagehide',()=>{pageVisible=false;sync();});
  listen(windowTarget,'pageshow',()=>{pageVisible=true;sync();});
  listen(documentTarget,'visibilitychange',sync);
 }catch(error){try{retire();}catch{}throw error;}
 return Object.freeze({
  setActive(value){if(dead)return false;active=value===true;sync();return !blocked();},
  step(seconds){
   if(dead)return null;
   if(blocked()){stop(false);return null;}
   if(!Number.isFinite(seconds)||seconds<0){stop();return null;}
   const right=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));
   const forward=Number(keys.has('w')||keys.has('arrowup'))-Number(keys.has('s')||keys.has('arrowdown'));
   // Physical pointer owns analog walking until its release; keyboard
   // diagonals are normalized by the same real stage walker.
   frameRetired=false;
   return view.advance(walkId===null?right:ax,walkId===null?forward:az,seconds);
  },
  dispose:retire
 });
}


// Own a dedicated empty encounter surface. The journal alone owns choices
// and saves. Retire the previous world renderer before mounting here.
// No native proof or progression is produced by local exploration.
const caravanSurfaceOwners=new WeakMap();
export function mountCaravanStageSurface(host,{plan,supplies,canInteract,onError,onReady,action=null,onAction,calm=false},signal){
 if(!host||host.childElementCount!==0||caravanSurfaceOwners.has(host)||!plan||
  typeof canInteract!=='function'||typeof onError!=='function'||!signal||signal.aborted)throw Error('Invalid caravan surface owner');
 const doc=host.ownerDocument,win=doc?.defaultView;
 if(!win)throw Error('Missing caravan document owner');
 const root=doc.createElement('div'),stick=doc.createElement('div'),guide=doc.createElement('div'),inspect=doc.createElement('button'),readout=doc.createElement('div'),decision=doc.createElement('button');
 const mapToggle=doc.createElement('button'),mapPanel=doc.createElement('div'),mapArea=doc.createElement('div'),mapMarker=doc.createElement('div'),pinMarker=doc.createElement('div'),mapLegend=doc.createElement('div');
 const owner={};caravanSurfaceOwners.set(host,owner);
 let renderer=null,view=null,input=null,loop=null,resize=null,active=false,ready=false,firstDraw=false;
 let focused=true,pageVisible=true,nativeActive=win.__madgerNativeActive!==false,last=null,lastDrawAt=null,density=1.5,timing=[],candidate=null,reviewed=null,lastViewport=null;
 const evidence=Array.isArray(supplies?.water)?Object.freeze({water:Object.freeze([...supplies.water]),feed:supplies.feed,cargo:supplies.cargo,load:supplies.load,capacity:supplies.capacity}):null;
 const life=createSettlementSurfaceLifetime({
  retire:()=>{active=false;ready=false;},checkpoint:()=>{},
  beforeListeners:[()=>loop?.dispose(),()=>resize?.disconnect(),()=>input?.dispose()],
  afterListeners:[()=>view?.dispose(),()=>renderer?.dispose(),()=>renderer?.forceContextLoss(),
   ()=>root.remove(),()=>{if(caravanSurfaceOwners.get(host)===owner)caravanSurfaceOwners.delete(host);}]
 });
 const {listen,dispose}=life;
 const guard=createSettlementFrameGuard({isDead:()=>life.closed,pause:()=>{active=false;ready=false;},
  checkpoint:()=>{},dispose,onError});
 // An input event can be delivered after a stalled frame but before the next
 // animation callback. Only a completed draw, not a scheduled callback or
 // stale visible control, supplies the monotonic freshness receipt.
 // ResizeObserver can arrive after a trusted event or a queued frame.
 // Bind every draw receipt to the actual viewport and its drawn density.
 // A collapsed host never earns a completed-draw receipt.
 const viewport=quality=>{
  const w=host.clientWidth,h=host.clientHeight;
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<2||h<2)return null;
  const ratio=Math.min(win.devicePixelRatio||1,quality,Math.sqrt(1450000/(w*h)));
  return Number.isFinite(ratio)&&ratio>0?{w,h,ratio,density:quality}:null;
 };
 const sameViewport=(a,b)=>b!==null&&a.w===b.w&&a.h===b.h&&a.ratio===b.ratio;
 const freshDraw=()=>{
  const now=win.performance?.now?.();
  return Number.isFinite(lastDrawAt)&&Number.isFinite(now)&&now>=lastDrawAt&&now-lastDrawAt<=250&&
   lastViewport!==null&&sameViewport(lastViewport,viewport(lastViewport.density));
 };
 const permitted=()=>active&&ready&&!life.closed&&!signal.aborted&&freshDraw()&&canInteract();
 try{
  listen(signal,'abort',()=>dispose(),{once:true});
  if(signal.aborted)throw Error('Caravan surface cancelled');
  const scene=new T.Scene();scene.background=new T.Color('#B9C4C1');scene.fog=new T.FogExp2('#B9C4C1',.021);
  const camera=new T.PerspectiveCamera(58,1,.05,100);
  renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});
  renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;
  root.style.cssText='position:relative;width:100%;height:100%;overflow:hidden;background:#26362e;touch-action:none;';
  root.tabIndex=0;root.setAttribute('aria-label','Caravan encounter exploration');
  root.setAttribute('aria-keyshortcuts','J L I K U O Home');
  const canvas=renderer.domElement;
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';
  canvas.setAttribute('aria-label','3D caravan terrain; drag to orbit, pinch to zoom. Keyboard: J L orbit, I K pitch, U O zoom, Home reset');
  canvas.title='Drag to orbit · pinch or scroll to zoom · keyboard J/L orbit, I/K pitch, U/O zoom, Home reset';
  stick.style.cssText='position:absolute;bottom:14px;left:14px;width:96px;height:96px;border:2px solid #e8d2a1;border-radius:50%;background:rgba(24,39,31,.68);color:#fff;display:grid;place-items:center;touch-action:none;user-select:none;';
  stick.setAttribute('aria-label','Walk in any direction');stick.textContent='↕ ↔';
  guide.style.cssText='position:absolute;top:8px;left:8px;right:76px;width:max-content;max-width:calc(100% - 84px);box-sizing:border-box;padding:7px 10px;background:#17291FE6;color:#F9EED6;border-radius:6px;font:600 13px/1.4 system-ui;pointer-events:none;';
  guide.setAttribute('aria-label','Local encounter guidance; straight-line distance');
  inspect.type='button';inspect.hidden=true;inspect.disabled=true;
  inspect.setAttribute('data-caravan-action-control','');
  inspect.style.cssText='position:absolute;bottom:14px;right:14px;max-width:calc(100% - 136px);min-height:48px;padding:9px 12px;border:1px solid #E8D2A1;border-radius:8px;background:#253D30;color:#F9EED6;font:700 14px/1.3 system-ui;touch-action:manipulation;';
  readout.hidden=true;readout.style.cssText='position:absolute;bottom:76px;right:14px;max-width:calc(100% - 28px);padding:8px 10px;border-radius:6px;background:#17291FEF;color:#F9EED6;font:600 13px/1.4 system-ui;pointer-events:none;';
  readout.setAttribute('aria-live','polite');
  decision.type='button';decision.hidden=true;decision.disabled=true;
  decision.setAttribute('data-caravan-action-control','');
  decision.style.cssText='position:absolute;bottom:76px;right:14px;max-width:calc(100% - 28px);min-height:48px;padding:9px 12px;border:1px solid #E8D2A1;border-radius:8px;background:#FFD078;color:#17291F;font:700 14px/1.3 system-ui;touch-action:manipulation;';
  // Optional compact map. A tap may choose an advisory local pin only.
  // No movement, journal mutation, extra rendering context or animation loop.
  mapToggle.type='button';mapToggle.textContent='Map';mapToggle.disabled=true;
  mapToggle.setAttribute('data-caravan-map-control','');
  mapToggle.setAttribute('aria-label','Toggle local encounter map');mapToggle.setAttribute('aria-expanded','false');
  mapToggle.style.cssText='position:absolute;top:8px;right:8px;width:60px;min-height:44px;border:1px solid #E8D2A1;border-radius:6px;background:#253D30;color:#F9EED6;font:700 13px system-ui;touch-action:manipulation;';
  mapPanel.hidden=true;mapPanel.setAttribute('role','group');mapPanel.setAttribute('aria-label','Local encounter map: white player, gold objective, cyan optional pin. Tap open ground to pin; hide map to clear it. A dashed shelter roof is walkable underneath except its posts. Advisory only.');
  mapPanel.style.cssText='position:absolute;top:56px;right:8px;width:144px;padding:4px;box-sizing:border-box;background:#17291FEF;border:1px solid #D9C49A;border-radius:6px;color:#F9EED6;font:600 10px/1.3 system-ui;pointer-events:none;';
  mapArea.style.cssText='position:relative;width:100%;aspect-ratio:2/3;overflow:hidden;pointer-events:auto;touch-action:manipulation;cursor:crosshair;';
  mapArea.tabIndex=0;mapArea.setAttribute('data-caravan-map-control','');
  mapArea.setAttribute('role','group');
  mapArea.setAttribute('aria-label','Choose a map pin: arrow keys move one metre; Escape clears. Touch or click open ground.');
  mapMarker.hidden=true;mapMarker.setAttribute('aria-hidden','true');mapMarker.style.cssText='position:absolute;width:12px;height:12px;background:#FFFFFF;transform:translate(-50%,-50%);box-sizing:border-box;filter:drop-shadow(0 0 1px #17291F);';
  pinMarker.hidden=true;pinMarker.setAttribute('aria-hidden','true');
  pinMarker.style.cssText='position:absolute;width:10px;height:10px;border:2px solid #62E4E8;border-radius:50%;background:#17291F;transform:translate(-50%,-50%);box-sizing:border-box;pointer-events:none;';
  mapLegend.setAttribute('aria-live','polite');
  mapLegend.textContent='White: you\nGold: goal\nTap to pin';mapLegend.style.cssText='white-space:pre-line;line-height:14px;height:42px;';
  mapPanel.append(mapArea,mapLegend);
  root.append(canvas,stick,guide,inspect,readout,decision,mapToggle,mapPanel);host.append(root);
  view=new CaravanStageView(scene,camera,plan,{calm});
  input=bindCaravanStageInput({view,root,stick,cameraSurface:canvas,windowTarget:win,documentTarget:doc,canInteract:permitted});
  const measured=new T.Vector2();
  const size=({w,h,ratio})=>{
   renderer.getSize(measured);
   const bufferChanged=measured.x!==w||measured.y!==h||renderer.getPixelRatio()!==ratio;
   const projectionChanged=camera.aspect!==w/h;
   if(bufferChanged)renderer.setDrawingBufferSize(w,h,ratio);
   if(projectionChanged){camera.aspect=w/h;camera.updateProjectionMatrix();}
   return bufferChanged||projectionChanged;
  };
  let mapBuilt=false,mapX=null,mapY=null,mapBearing=undefined,mapWidth=0,mapPin=null,mapPress=null;
  const refreshGuide=()=>{
   const g=view.guidance(mapPin);
   const message=g?(g.nearby?g.label+(mapPin?' · Nearby':' · Nearby (return to journal for decisions)'):g.label+' · '+Math.ceil(g.distance)+' m direct · '+g.direction):'';
   if(guide.textContent!==message)guide.textContent=message;
  };
  const clearPin=()=>{
   if(mapPin){
    view.setWaypoint(null);mapPin=null;pinMarker.hidden=true;
    mapLegend.textContent='White: you\nGold: goal\nTap to pin';
    if(permitted())refreshGuide();else if(guide.textContent!=='')guide.textContent='';
   }
  };
  const closeMap=()=>{
   mapPress=null;
   if(!mapPanel.hidden){mapPanel.hidden=true;mapToggle.setAttribute('aria-expanded','false');mapToggle.setAttribute('aria-label','Toggle local encounter map');}
   clearPin();
  };
  const refreshMap=()=>{
   const width=caravanStageMapWidth(host.clientWidth,host.clientHeight);
   const allowed=permitted()&&width>0&&readout.hidden&&decision.hidden;
   if(mapToggle.disabled===allowed)mapToggle.disabled=!allowed;
   if(!allowed){closeMap();return;}
   if(mapPanel.hidden)return;
   if(mapWidth!==width){mapWidth=width;mapPanel.style.width=width+'px';}
   const pose=view.mapPosition(),point=caravanStageMapPoint(pose);
   if(!point){if(!mapMarker.hidden)mapMarker.hidden=true;return;}
   if(mapMarker.hidden)mapMarker.hidden=false;
   if(mapX!==point.x){mapX=point.x;mapMarker.style.left=(point.x/32*100)+'%';}
   if(mapY!==point.y){mapY=point.y;mapMarker.style.top=(point.y/48*100)+'%';}
   const bearing=caravanStageMapBearing(pose.heading);
   if(mapBearing!==bearing){mapBearing=bearing;mapMarker.style.clipPath=bearing===null?'circle(40%)':'polygon(50% 0,100% 100%,50% 75%,0 100%)';mapMarker.style.transform='translate(-50%,-50%)'+(bearing===null?'':' rotate('+bearing+'deg)');}
  };
  const clearReview=()=>{
   reviewed=null;
   if(!decision.hidden)decision.hidden=true;
   if(!decision.disabled)decision.disabled=true;
   if(!readout.hidden)readout.hidden=true;
   if(readout.textContent!=='')readout.textContent='';
   if(readout.style.bottom!=='76px')readout.style.bottom='76px';
  };
  const clearInspection=()=>{
   candidate=null;
   if(!inspect.hidden)inspect.hidden=true;
   if(!inspect.disabled)inspect.disabled=true;
   clearReview();
  };
  const refreshInspection=()=>{
   const next=permitted()?view.previewInspection(evidence):null;
   if(!next){clearInspection();return;}
   if(candidate?.id!==next.id)clearReview();
   candidate=next;
   if(inspect.hidden)inspect.hidden=false;
   if(inspect.disabled)inspect.disabled=false;
   if(inspect.textContent!==next.label)inspect.textContent=next.label;
  };
  const invalidateDraw=()=>{
   ready=false;lastDrawAt=null;lastViewport=null;input.setActive(false);clearInspection();refreshMap();
  };
  const retireStaleDraw=()=>{
   if(freshDraw())return false;
   invalidateDraw();return true;
  };
  // A resize outside the render callback can clear the drawing buffer
  // or change projection while an inspection from the old frame is open.
  // Require a new completed draw and a fresh explicit review. The normal
  // adaptive size adjustment inside tick is immediately followed by render.
  const resizeSurface=()=>{
   const next=viewport(density);
   if(!next||size(next)){invalidateDraw();last=null;timing=[];}
  };
  listen(mapToggle,'click',e=>{
   if(e.isTrusted!==true||retireStaleDraw()||!permitted()||!caravanStageMapWidth(host.clientWidth,host.clientHeight)||!readout.hidden||!decision.hidden)return;
   if(!mapPanel.hidden){closeMap();return;}
   if(!mapBuilt){
    const map=caravanStageMap(plan);if(!map)return;
    mapArea.innerHTML=map.svg;mapArea.append(pinMarker,mapMarker);mapBuilt=true;
   }
   mapPanel.hidden=false;mapToggle.setAttribute('aria-expanded','true');mapToggle.setAttribute('aria-label','Hide map and clear optional pin');refreshMap();
  });
  const selectPin=selected=>{
   if(!selected||!view.setWaypoint(selected))return;
   mapPin=selected;
   const point=caravanStageMapPoint(selected);
   pinMarker.style.left=(point.x/32*100)+'%';pinMarker.style.top=(point.y/48*100)+'%';
   if(pinMarker.hidden){pinMarker.hidden=false;mapLegend.textContent='White: you\nGold: goal\nCyan: pin';}
   refreshGuide();
  };
  // A pin requires the same primary physical contact and map rectangle.
  // Drag, multi-touch, cancellation and layout changes retire the press.
  const mapRect=()=>{
   const {left,top,width,height}=mapArea.getBoundingClientRect();
   return [left,top,width,height].every(Number.isFinite)&&width>0&&height>0?{left,top,width,height}:null;
  };
  const mapEnabled=()=>!mapPanel.hidden&&!retireStaleDraw()&&permitted()&&readout.hidden&&decision.hidden;
  const contactMatches=(p,e,r)=>r&&p.id===e.pointerId&&e.isPrimary===true&&
   [e.clientX,e.clientY].every(Number.isFinite)&&
   p.rect.left===r.left&&p.rect.top===r.top&&p.rect.width===r.width&&p.rect.height===r.height&&
   Math.hypot(e.clientX-p.x,e.clientY-p.y)<=8;
  listen(mapArea,'pointerdown',e=>{
   if(e.isTrusted!==true)return;
   const hadContact=mapPress!==null;mapPress=null;
   if(hadContact||e.isPrimary!==true||e.button!==0||!mapEnabled())return;
   const rect=mapRect();
   if(!rect||![e.clientX,e.clientY].every(Number.isFinite)||
    e.clientX<rect.left||e.clientX>=rect.left+rect.width||e.clientY<rect.top||e.clientY>=rect.top+rect.height)return;
   mapPress={id:e.pointerId,x:e.clientX,y:e.clientY,rect};
  });
  listen(mapArea,'pointermove',e=>{
   if(e.isTrusted!==true||!mapPress||e.pointerId!==mapPress.id)return;
   if(!mapEnabled()||!mapPress||!contactMatches(mapPress,e,mapRect())||
    ((e.pointerType==='mouse'||e.pointerType==='pen')&&(e.buttons&1)===0))mapPress=null;
  });
  for(const type of ['pointercancel','pointerleave','lostpointercapture'])listen(mapArea,type,e=>{
   if(e.isTrusted===true&&mapPress?.id===e.pointerId)mapPress=null;
  });
  listen(mapArea,'pointerup',e=>{
   if(e.isTrusted!==true||!mapPress||e.pointerId!==mapPress.id)return;
   const press=mapPress;mapPress=null;
   if(e.button!==0||!mapEnabled())return;
   const rect=mapRect();
   if(!contactMatches(press,e,rect))return;
   selectPin(caravanStageMapWaypoint(plan,rect,e.clientX,e.clientY));
  });
  listen(mapArea,'keydown',e=>{
   if(e.isTrusted!==true||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.isComposing||
    !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(e.key))return;
   // Do not forward map navigation into the root movement listener.
   e.preventDefault();e.stopPropagation();
   if(mapPanel.hidden||retireStaleDraw()||!permitted()||!readout.hidden||!decision.hidden)return;
   if(e.key==='Escape'){clearPin();return;}
   selectPin(caravanStageMapNudge(plan,mapPin??view.mapPosition(),e.key));
  });
  listen(inspect,'click',e=>{
   if(e.isTrusted!==true||retireStaleDraw()||!permitted()||!candidate)return;
   const actual=view.inspection(evidence);
   if(!actual||actual.id!==candidate.id){clearInspection();return;}
   reviewed=actual.id;readout.textContent=actual.detail;readout.hidden=false;
   if(action?.prop===reviewed&&typeof action.id==='string'&&typeof action.label==='string'&&typeof onAction==='function'){
    decision.textContent=action.label;decision.hidden=false;decision.disabled=false;readout.style.bottom='156px';
   }
   refreshMap();
  });
  listen(decision,'click',e=>{
   if(e.isTrusted!==true||retireStaleDraw()||!permitted()||decision.hidden||decision.disabled||!reviewed||!action||action.prop!==reviewed)return;
   const actual=view.inspection(evidence);
   if(!actual||actual.id!==reviewed||candidate?.id!==reviewed){clearInspection();return;}
   const prop=reviewed;clearInspection();
   // Intent only: the host checks the acknowledged journal lease and
   // submits its normal decision transaction.
   onAction(prop,action.id);
  });
  const sync=()=>{
   const next=!signal.aborted&&nativeActive&&focused&&pageVisible&&!doc.hidden;
   if(next===active)return;
   active=next;ready=false;last=null;lastDrawAt=null;lastViewport=null;timing=[];clearInspection();refreshMap();
   input.setActive(false);
   loop.setActive(active);
  };
  const tick=guard.wrap(now=>{
   if(!active||signal.aborted)return;
   const dimensions=viewport(density);
   if(!dimensions){invalidateDraw();last=null;timing=[];return;}
   const raw=last===null?0:now-last;last=now;
   // Clear held input rather than carrying elapsed motion across a stall.
   if(!Number.isFinite(raw)||raw<0||raw>250||(ready&&!freshDraw())){invalidateDraw();timing=[];}
   else if(ready)input.step(Math.min(.1,raw/1000));
   size(dimensions);renderer.render(scene,camera);
   lastViewport=dimensions;lastDrawAt=win.performance?.now?.();
   refreshGuide();
   if(!ready){ready=true;input.setActive(true);}
   refreshInspection();refreshMap();
   if(!firstDraw){firstDraw=true;onReady?.();}
   if(raw>0&&raw<=250){
    timing.push(raw);
    if(timing.length===24){
     const p75=[...timing].sort((a,b)=>a-b)[17];
     density=hubRenderDensity(density,p75,renderer.getPixelRatio());timing=[];
    }
   }
  });
  loop=createSettlementFrameLoop(tick,win.requestAnimationFrame.bind(win),win.cancelAnimationFrame.bind(win),guard.fail);
  life.setEventErrorHandler(guard.fail);
  listen(win,'blur',()=>{focused=false;sync();});listen(win,'focus',()=>{focused=true;sync();});
  listen(win,'pagehide',()=>{pageVisible=false;sync();});listen(win,'pageshow',()=>{pageVisible=true;sync();});
  listen(doc,'visibilitychange',sync);
  listen(win,'madger-native-lifecycle',e=>{nativeActive=e.detail?.active===true;sync();});
  listen(canvas,'webglcontextlost',e=>{e.preventDefault();guard.fail('Caravan WebGL context lost.');});
  if(typeof win.ResizeObserver==='function'){resize=new win.ResizeObserver(guard.wrap(resizeSurface));resize.observe(host);}
  else listen(win,'resize',resizeSurface);
  const initial=viewport(density);if(initial)size(initial);sync();
  return Object.freeze({dispose, get ready(){return ready&&active&&!life.closed&&freshDraw();}});
 }catch(error){try{dispose();}catch{}throw error;}
}

// Offline browser and bundled Android WebView use this same entrypoint.
// The host passes only the acknowledged stage identity; no save capability.
if(typeof window!=='undefined')window.madgerMountCaravanEncounter=(host,{seed,stage,...options},signal)=>{
 const plan=createCaravanStagePlan(seed,stage);
 if(!plan)throw Error('Invalid caravan encounter identity');
 return mountCaravanStageSurface(host,{...options,plan},signal);
};
