/** Source-controlled Latchford footprints and the measured Accord interior.
 * The flat civic ground between footprints is a gameplay interpretation of
 * existing public/courtyard space, not a new surveyed road or court outline.
 * See canon/latchford-3.0.json for original IDs, dimensions and provenance.
 */
export const LATCHFORD_SOURCE_SHA='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8';
// Game staging just outside the recorded south entrance. No source maps a
// regional arrival route to a precise local spawn coordinate.
// Narrow Accord door approaches require slower advisory velocity for held
// touch input; the physical locomotion and collision model stay unchanged.
export const LATCHFORD_GUIDE_INTERMEDIATE_GAIN=.25;
export const LATCHFORD_SPAWN=Object.freeze([-120,-11,0]);
export const LATCHFORD_STATIONS=Object.freeze([
 {id:'arrival',name:'Arrival desk',room:'Passage',at:[-120,-5.2,0]},
 {id:'list',name:'Traveler list',room:'Shelter west',at:[-126,-3,0]},
 {id:'guide',name:'Route briefing',room:'Guide/wash',at:[-114,5,0]},
 {id:'dispatch',name:'Registered departures',room:'Passage',at:[-120,5.2,0]},
]);
// Movable gameplay dressing, not measured source furniture. These three
// standing-height props are solid; flat sleeping mats remain walkable.
export const LATCHFORD_FURNISHINGS=Object.freeze([
 {id:'refuge-crates',box:[-128.3,6.5,2.3,1.2],height:.7,material:'wood'},
 {id:'refuge-supplies',box:[-125.5,6.5,2.5,1.2],height:.34,material:'cloth'},
 {id:'wash-tray',box:[-111.1,6.2,1.1,1.5],height:1.04,material:'stone'},
]);
export const LATCHFORD_OBJECTIVES=Object.freeze([
 {station:'arrival',text:'Check in at the Accord arrival desk'},
 {station:'list',text:'Check the traveler list in the west shelter'},
 {station:'guide',text:'Collect the route briefing in Guide/wash'},
 {station:'arrival',text:'Bring the checked briefing to the arrival desk'},
 {station:'dispatch',text:'Arrival recorded · explore or choose a registered journey'},
]);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const finite3=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite);
const near=(a,b)=>Math.abs(a-b)<1e-7;
export const latchfordObjective=stage=>LATCHFORD_OBJECTIVES[stage]??LATCHFORD_OBJECTIVES[0];
export const latchfordPosition=s=>[s.x,s.n,s.h];
function overlapsCircle(x,n,r,box){
 const [cx,cn,w,d]=box;
 // Keep point-in-box blocking even for radius zero. Reject distant axes
 // before the rounded-corner calculation, with the same strict tolerance.
 if(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)return true;
 const limit=r-1e-8,dx=x-clamp(x,cx-w/2,cx+w/2);
 if(Math.abs(dx)>=limit)return false;
 const dn=n-clamp(n,cn-d/2,cn+d/2);
 if(Math.abs(dn)>=limit)return false;
 return Math.hypot(dx,dn)<limit;
}
function roomEdges(room){
 const {x,y,w,d}=room;
 return [['V',x,y,y+d],['V',x+w,y,y+d],['H',y,x,x+w],['H',y+d,x,x+w]];
}
/** Build every wall once, cutting only the doors recorded in the plan. */
export function accordWalls(plan){
 const w=plan.width_m,d=plan.depth_m,t=plan.wall_m,[cx,cn]=plan.center_m;
 const lines=new Map(),add=(orientation,axis,from,to)=>{
  const key=orientation+':'+axis;if(!lines.has(key))lines.set(key,[]);lines.get(key).push([from,to]);
 };
 for(const room of plan.floors[0].rooms)for(const edge of roomEdges(room))add(...edge);
 const doors=plan.floors[0].internal_doors.map(door=>({orientation:door.orientation,axis:door.orientation==='V'?door.center_m[0]:door.center_m[1],centre:door.orientation==='V'?door.center_m[1]:door.center_m[0],width:door.width_m}));
 for(const door of [plan.entry,plan.secondary_exit]){
  const vertical=door.side==='W'||door.side==='E';
  doors.push({orientation:vertical?'V':'H',axis:vertical?(door.side==='W'?0:w):(door.side==='S'?0:d),centre:(vertical?d:w)/2+door.offset_m,width:door.width_m});
 }
 const result=[];
 for(const [key,ranges] of lines){
  const [orientation,rawAxis]=key.split(':'),axis=Number(rawAxis),merged=[];
  for(const [a,b] of ranges.sort((a,b)=>a[0]-b[0])){
   const last=merged.at(-1);if(last&&a<=last[1]+1e-7)last[1]=Math.max(last[1],b);else merged.push([a,b]);
  }
  for(const [from,to] of merged){
   let pieces=[[from,to]];
   for(const door of doors.filter(door=>door.orientation===orientation&&near(door.axis,axis))){
    const lo=door.centre-door.width/2,hi=door.centre+door.width/2;
    pieces=pieces.flatMap(([a,b])=>hi<=a||lo>=b?[[a,b]]:[[a,Math.min(b,lo)],[Math.max(a,hi),b]].filter(([p,q])=>q-p>1e-7));
   }
   for(const [a,b] of pieces){
    const x=cx-w/2+(orientation==='V'?axis:(a+b)/2),n=cn-d/2+(orientation==='V'?(a+b)/2:axis);
    result.push({orientation,box:[x,n,orientation==='V'?t:b-a,orientation==='V'?b-a:t],height:plan.floor_height_m,outer:orientation==='V'?(near(axis,0)||near(axis,w)):(near(axis,0)||near(axis,d))});
   }
  }
 }
 return result;
}
// The private exterior footprint boxes are fixed for the lifetime of a
// layout. Index their expanded bounds once; walls and movable gameplay
// furnishings still use the original live checks. Larger radii or unusual
// source dimensions fall back to the exhaustive footprint list.
function indexFootprints(boxes){
 const cell=32,padding=2,cells=new Map(),empty=[];
 for(const box of boxes){
  const [x,n,w,d]=box;
  const loX=Math.floor((x-w/2-padding)/cell),hiX=Math.floor((x+w/2+padding)/cell),
   loN=Math.floor((n-d/2-padding)/cell),hiN=Math.floor((n+d/2+padding)/cell);
  if(!box.every(Number.isFinite)||![loX,hiX,loN,hiN].every(Number.isSafeInteger)||
   (hiX-loX+1)*(hiN-loN+1)>64)return ()=>boxes;
  for(let i=loX;i<=hiX;i++)for(let j=loN;j<=hiN;j++){
   const key=i+','+j;
   if(!cells.has(key))cells.set(key,[]);
   cells.get(key).push(box);
  }
 }
 return (x,n,r)=>r>padding?boxes:cells.get(Math.floor(x/cell)+','+Math.floor(n/cell))??empty;
}
export function createLatchfordLayout(source){
 if(source?.schema!==1||source.id!=='latchford'||source.canonicalId!=='EXT-03'||source.source?.blueprintSha256!==LATCHFORD_SOURCE_SHA)throw Error('Unsupported Latchford source data.');
 const {settlement,buildings,doors,accord}=source;
 if(settlement?.id!=='EXT-03'||accord?.id!=='EXT-03-B01'||accord.levels!==1||accord.floors?.length!==1||accord.rotation_deg!==0||!Array.isArray(buildings)||buildings.length!==49||!Array.isArray(doors)||doors.length!==98)throw Error('Incomplete measured Latchford layout.');
 const [minX,minN,maxX,maxN]=settlement.bounds_m;
 if(![minX,minN,maxX,maxN].every(Number.isFinite)||minX>=maxX||minN>=maxN)throw Error('Invalid Latchford bounds.');
 const seen=new Set();
 for(const b of buildings){
  if(seen.has(b.id)||b.settlement!=='EXT-03'||!finite3(b.center_m)||b.center_m[2]!==0||b.rotation_deg!==0||!(b.width_m>0&&b.depth_m>0))throw Error('Invalid measured Latchford footprint.');
  seen.add(b.id);
 }
 if(!seen.has(accord.id))throw Error('Accord footprint missing.');
 const wallSegments=accordWalls(accord),footprints=buildings.filter(b=>b.id!==accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),
  candidates=indexFootprints(footprints),furnishings=LATCHFORD_FURNISHINGS.map(f=>f.box);
 const rooms=accord.floors[0].rooms.map(r=>({...r,x:accord.center_m[0]-accord.width_m/2+r.x,n:accord.center_m[1]-accord.depth_m/2+r.y}));
 const roomAt=(x,n)=>rooms.find(r=>x>=r.x&&x<r.x+r.w&&n>=r.n&&n<r.n+r.d)?.name??null;
 const spaceAt=(x,n)=>roomAt(x,n)?'accord':'civic';
 const groundAt=(x,n,previousHeight=0,radius=.37)=>{
  if(![x,n,previousHeight,radius].every(Number.isFinite)||radius<0||previousHeight!==0||x<minX+radius||x>maxX-radius||n<minN+radius||n>maxN-radius)return null;
  if(candidates(x,n,radius).some(box=>overlapsCircle(x,n,radius,box))||furnishings.some(box=>overlapsCircle(x,n,radius,box))||wallSegments.some(wall=>overlapsCircle(x,n,radius,wall.box)))return null;
  return 0;
 };
 const traceClear=(a,b)=>{
  const length=Math.hypot(a[0]-b[0],a[1]-b[1]),steps=Math.max(1,Math.ceil(length/.1));
  for(let i=0;i<=steps;i++)if(groundAt(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,0,.05)===null)return false;
  return true;
 };
 const spawnAt=position=>{
  const p=finite3(position)&&groundAt(...position)!==null?position:LATCHFORD_SPAWN;
  return {x:p[0],n:p[1],h:0,vx:0,vn:0,heading:0,distance:0,clock:0};
 };
 const nearestStation=(state,radius=2.4)=>{
  const room=roomAt(state.x,state.n);if(!room||groundAt(state.x,state.n,state.h)===null)return null;
  let nearest=null,distance=radius;
  for(const station of LATCHFORD_STATIONS){
   const d=Math.hypot(state.x-station.at[0],state.n-station.at[1],2*(state.h-station.at[2]));
   if(station.room===room&&d<=distance&&traceClear(latchfordPosition(state),station.at)){nearest=station;distance=d;}
  }
  return nearest;
 };
 return {source,bounds:[minX,minN,maxX,maxN],buildings,doors,accord,rooms,wallSegments,furnishings:LATCHFORD_FURNISHINGS,groundAt,spawnAt,roomAt,spaceAt,traceClear,nearestStation};
}
/** Independent surface adapter retains the Burrow's proven locomotion values
 * without changing its code, geometry, controls or frame safety behavior. */
export function stepLatchford(s,input,seconds,layout){
 if(!Number.isFinite(seconds)||seconds<=0||seconds>.25)return s;
 const x=Number.isFinite(input?.x)?input.x:0,n=Number.isFinite(input?.n)?input.n:0,strength=Math.min(1,Math.hypot(x,n)),norm=Math.max(1,Math.hypot(x,n)),speed=input?.sprint?14:7.2;
 let left=seconds,idleStable=false;
 while(left>1e-8){
  const dt=Math.min(1/120,left);left-=dt;s.clock+=dt;
  // The previous substep confirmed this exact stationary pose on the current
  // surface. Keep the fixed-step clock, but do not rescan unchanged colliders.
  // The flag is local to this call: stage/geometry changes are checked again.
  if(idleStable)continue;
  const alpha=1-Math.exp(-dt*(strength?7:13));s.vx+=(x/norm*speed-s.vx)*alpha;s.vn+=(n/norm*speed-s.vn)*alpha;
  // Released input brakes to exact rest; keep even tiny deliberate analog input.
  // The omitted exponential tail is less than 0.08 mm at this threshold.
  if(strength===0&&Math.hypot(s.vx,s.vn)<.001){s.vx=0;s.vn=0;}
  const oldX=s.x,oldN=s.n,tx=s.x+s.vx*dt,tn=s.n+s.vn*dt;
  if(layout.groundAt(tx,tn,s.h)!==null){idleStable=strength===0&&s.vx===0&&s.vn===0;s.x=tx;s.n=tn;}
  else{
   if(layout.groundAt(tx,s.n,s.h)!==null)s.x=tx;else s.vx=0;
   if(layout.groundAt(s.x,tn,s.h)!==null)s.n=tn;else s.vn=0;
  }
  const dx=s.x-oldX,dn=s.n-oldN,walked=Math.hypot(dx,dn);s.distance+=walked;
  if(walked>.0001){const target=-Math.atan2(dx,dn),turn=Math.atan2(Math.sin(target-s.heading),Math.cos(target-s.heading));s.heading=Math.atan2(Math.sin(s.heading+turn*(1-Math.exp(-dt*11))),Math.cos(s.heading+turn*(1-Math.exp(-dt*11))));}
 }
 return s;
}
/** Preserve the six registered lane intents, clipping display strips at all
 * recorded footprints. The source's coarse centre lines cross B01/B02; that
 * inconsistency must never become an opening or a through-building road. */
export function latchfordRoadPieces(layout){
 const pieces=[],seen=new Set();
 for(const route of layout.source.settlement.routes){
  for(let i=1;i<route.points_m.length;i++){
   const a=route.points_m[i-1],b=route.points_m[i],vertical=a[0]===b[0];
   if(!vertical&&a[1]!==b[1])throw Error('Unreviewed diagonal Latchford lane.');
   const axis=vertical?a[0]:a[1],lo=Math.min(a[vertical?1:0],b[vertical?1:0]),hi=Math.max(a[vertical?1:0],b[vertical?1:0]);
   let spans=[[lo,hi]];
   for(const building of layout.buildings){
    const [x,n]=building.center_m,w=building.width_m,d=building.depth_m;
    if(Math.abs(axis-(vertical?x:n))>=(vertical?w:d)/2+route.width_m/2)continue;
    const cutLo=(vertical?n:x)-(vertical?d:w)/2-.15,cutHi=(vertical?n:x)+(vertical?d:w)/2+.15;
    spans=spans.flatMap(([s,e])=>cutHi<=s||cutLo>=e?[[s,e]]:[[s,Math.min(e,cutLo)],[Math.max(s,cutHi),e]].filter(([p,q])=>q-p>.01));
   }
   for(const [s,e] of spans){const box=vertical?[axis,(s+e)/2,route.width_m,e-s]:[(s+e)/2,axis,e-s,route.width_m],key=box.join(',');if(!seen.has(key)){seen.add(key);pieces.push({routeId:route.id,box});}}
  }
 }
 return pieces;
}

/** Advisory arrival route: measured walls, furniture and other footprints
 * remain solid. The exact swept circle test uses the movement body radius;
 * graph corners add 2 cm of clearance. No pose or quest state is changed. */
function segmentBoxDistance(a,b,box){
 const [x,n,w,d]=box,lo=[x-w/2,n-d/2],hi=[x+w/2,n+d/2],delta=[b[0]-a[0],b[1]-a[1]];
 let enter=0,exit=1;
 for(let k=0;k<2;k++){
  if(delta[k]===0){if(a[k]<lo[k]||a[k]>hi[k]){enter=1;exit=0;break;}continue;}
  const t0=(lo[k]-a[k])/delta[k],t1=(hi[k]-a[k])/delta[k];
  enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1));
 }
 if(enter<=exit)return 0;
 const pointBox=p=>Math.hypot(p[0]-clamp(p[0],lo[0],hi[0]),p[1]-clamp(p[1],lo[1],hi[1]));
 const length2=delta[0]**2+delta[1]**2;
 const cornerDistance=(x,n)=>{
  const t=length2===0?0:clamp(((x-a[0])*delta[0]+(n-a[1])*delta[1])/length2,0,1);
  return Math.hypot(x-a[0]-t*delta[0],n-a[1]-t*delta[1]);
 };
 return Math.min(pointBox(a),pointBox(b),cornerDistance(lo[0],lo[1]),cornerDistance(lo[0],hi[1]),cornerDistance(hi[0],lo[1]),cornerDistance(hi[0],hi[1]));
}

export function createLatchfordObjectiveGuide(layout){
 const radius=.37,localBoxes=[...layout.wallSegments.map(w=>w.box),...layout.furnishings.map(f=>f.box)],
  distantBoxes=layout.buildings.filter(b=>b.id!==layout.accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),
  boxes=[...localBoxes,...distantBoxes];
 const clear=(a,b)=>{
  if(layout.groundAt(...a,radius)===null||layout.groundAt(...b,radius)===null)return false;
  const minX=Math.min(a[0],b[0]),maxX=Math.max(a[0],b[0]),minN=Math.min(a[1],b[1]),maxN=Math.max(a[1],b[1]);
  for(const box of boxes){
   const [x,n,w,d]=box;
   if(minX-(x+w/2)>radius||(x-w/2)-maxX>radius||minN-(n+d/2)>radius||(n-d/2)-maxN>radius)continue;
   if(segmentBoxDistance(a,b,box)<radius-1e-8)return false;
  }
  return true;
 };
 const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const graphs=new Map();
 const makeGraph=wide=>{
  const nodes=[],keys=new Set(),add=(x,n)=>{
   const key=x+','+n;if(keys.has(key)||layout.groundAt(x,n,0,radius)===null)return;
   keys.add(key);nodes.push([x,n,0]);
  };
  for(const station of LATCHFORD_STATIONS)add(...station.at);
  const plan=layout.accord,[cx,cn]=plan.center_m;
  for(const door of plan.floors[0].internal_doors){
   const x=cx-plan.width_m/2+door.center_m[0],n=cn-plan.depth_m/2+door.center_m[1];
   for(const offset of [-.8,0,.8])add(x+(door.orientation==='V'?offset:0),n+(door.orientation==='H'?offset:0));
  }
  for(const door of [plan.entry,plan.secondary_exit]){
   const n=cn+(door.side==='S'?-1:1)*plan.depth_m/2;
   for(const offset of [-.8,0,.8])add(cx+door.offset_m,n+offset);
  }
  for(const [x,n,w,d] of wide?boxes:localBoxes)for(const sx of [-1,1])for(const sn of [-1,1])add(x+sx*(w/2+radius+.02),n+sn*(d/2+radius+.02));
  return {nodes,edges:new Map(),routes:new Map()};
 };
 const route=(position,goal,wide)=>{
  let graph=graphs.get(wide);if(!graph){graph=makeGraph(wide);graphs.set(wide,graph);}
  const {nodes,edges,routes}=graph,key=goal.join(',');
  let paths=routes.get(key);
  if(!paths){
   const target=nodes.findIndex(p=>p.join(',')===key);if(target<0)return null;
   const distance=Array(nodes.length).fill(Infinity),next=Array(nodes.length).fill(-1),done=new Set();distance[target]=0;
   while(done.size<nodes.length){
    let i=-1;for(let j=0;j<nodes.length;j++)if(!done.has(j)&&(i<0||distance[j]<distance[i]))i=j;
    if(i<0||!Number.isFinite(distance[i]))break;done.add(i);
    for(let j=0;j<nodes.length;j++)if(!done.has(j)){
     const pair=Math.min(i,j)*nodes.length+Math.max(i,j);
     if(!edges.has(pair))edges.set(pair,clear(nodes[i],nodes[j])?length(nodes[i],nodes[j]):Infinity);
     const cost=distance[i]+edges.get(pair);
     if(cost<distance[j]){distance[j]=cost;next[j]=i;}
    }
   }
   paths={distance,next};routes.set(key,paths);
  }
  let best=-1,total=Infinity;
  // Cheapest complete walking distance first. Preserve graph-index tie order
  // while avoiding expensive clearance checks on routes we cannot select.
  const candidates=[];
  for(let i=0;i<nodes.length;i++){
   const cost=paths.distance[i]+length(position,nodes[i]);
   if(Number.isFinite(cost))candidates.push({i,cost});
  }
  candidates.sort((a,b)=>a.cost-b.cost||a.i-b.i);
  for(const {i,cost} of candidates)if(clear(position,nodes[i])){best=i;total=cost;break;}
  if(best<0)return null;
  const points=[[...position]];
  // A live replan can begin exactly on a graph node. Do not advertise a
  // zero-length next waypoint: the walking direction would stay at rest.
  for(let i=best;i!==-1;i=paths.next[i]){
   if(nodes[i].some((value,axis)=>value!==points[points.length-1][axis]))points.push([...nodes[i]]);
  }
  return {points,distance:total};
 };
 return (position,stage)=>{
  if(!Number.isInteger(stage)||stage<0||stage>=4||!finite3(position)||layout.groundAt(...position,radius)===null)return null;
  const station=latchfordObjective(stage).station,goal=LATCHFORD_STATIONS.find(s=>s.id===station).at;
  if(clear(position,goal))return {points:[[...position],[...goal]],distance:length(position,goal),station};
  // The common Accord round needs only its compact graph. A distant
  // obstruction can fall back to the full measured civic footprint graph.
  const result=route(position,goal,false)??route(position,goal,true);
  return result?{...result,station}:null;
 };
}
