import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createMillmereLayout,MILLMERE_SPAWN,MILLMERE_STATIONS,MILLMERE_FLOOR,MILLMERE_ROOMS,stepMillmere,millmereWalkSegment,millmereObjectiveRoute,createMillmereObjectiveGuide,millmereGuideCue,millmereGuideBearing,millmereGuideStick,MILLMERE_STICK_RADIUS,createMillmereHudCadence,syncMillmereControls} from '../public/blackroot/millmere-layout.mjs';
import {settlementCameraInput,hubFrameSeconds} from '../public/blackroot/hub-layout.mjs';
import {reedbankOverlaps} from '../public/blackroot/reedbank-layout.mjs';
import {buildMillmereRecords,millmereUpperOccludes,createMillmereUpper,createMillmereVisibility} from '../public/blackroot/millmere-scene.mjs';
const bytes=fs.readFileSync(new URL('../public/blackroot/canon/millmere-3.0.json',import.meta.url)),source=JSON.parse(bytes);
const layout=createMillmereLayout(source);
test('measured source subset is byte pinned and retains all registered buildings, doors and plans',()=>{
 assert.equal(createHash('sha256').update(bytes).digest('hex'),'81bdba2be3b308fa9f20e2531c891530ebd7572b9b02a86f244ca9966a76f432');
 const ids=new Set(source.buildings.map(b=>b.id));assert.equal(ids.size,59);
 assert.equal(new Set(source.doors.map(d=>d.id)).size,118);
 assert(source.doors.every(d=>ids.has(d.building)));
 assert(source.buildings.every(b=>source.doors.filter(d=>d.building===b.id).length===2));
 assert.deepEqual(source.plans.map(p=>p.name),['Varr Workshop','Canal Records House','Wheelstill Market']);
 assert.equal(layout.plan.center_m[2],1.2);
});
test('invalid source, altered door or room cannot silently create new access',()=>{
 for(const mutate of [
  s=>s.source.blueprint.sha256='x',s=>s.buildings.pop(),
  s=>s.plans[1].floors[0].internal_doors[0].width_m=2,
  s=>s.plans[1].floors[0].rooms[0].w=12,
  s=>s.doors.find(d=>d.id==='EXT-04-B02-entry').center_m[2]=0,
 ]){const copy=structuredClone(source);mutate(copy);assert.throws(()=>createMillmereLayout(copy));}
});
test('measured public opening is passable while dispatch, archives, exterior and upper floor are inaccessible',()=>{
 for(const p of [[0,-7,1.2],[-2,-5,1.2],[-8,-6,1.2],[0,7,1.2]])assert.equal(layout.groundAt(...p),1.2);
 for(const p of [[2,-5,1.2],[-2,4,1.2],[2,4,1.2],[-8,4,1.2],[8,-5,1.2],[0,-9,1.2],[0,9,1.2],[0,0,4.4],[0,0,0],[NaN,0,1.2]])assert.equal(layout.groundAt(...p),null);
 assert.equal(layout.closedDoors.length,5);
 assert.deepEqual(layout.closedDoors.map(d=>d.id),['Dispatch','Archive A','Archive B','EXT-04-B02-entry','EXT-04-B02-secondary']);
 assert.equal(layout.traceClear([0,-5,1.2],[-8,-5,1.2]),true);
 assert.equal(layout.traceClear([0,-7,1.2],[-8,-7,1.2]),false);
 assert.equal(layout.traceClear([0,4,1.2],[-8,4,1.2]),false);
});
test('continuous walker travels through actual opening to public notices and returns to exit; no teleport',()=>{
 const s=layout.spawnAt();
 function walkTo(x,n){
  for(let i=0;i<1200;i++){
   const dx=x-s.x,dn=n-s.n,d=Math.hypot(dx,dn);
   if(d<.04){for(let j=0;j<60;j++)stepMillmere(s,{x:0,n:0},1/120,layout);return;}
   const gain=Math.min(1,d/1.2);
   stepMillmere(s,{x:dx/d*gain,n:dn/d*gain},1/120,layout);
   assert.equal(layout.groundAt(s.x,s.n,s.h),1.2);
  }
  assert.fail('unreachable waypoint '+x+','+n);
 }
 walkTo(0,-5);walkTo(-4,-5);walkTo(-8,-6);
 assert.equal(layout.nearestStation(s)?.id,'public-records');
 assert(s.distance>8);
 const saved=[s.x,s.n,s.h];assert.deepEqual([layout.spawnAt(saved).x,layout.spawnAt(saved).n,layout.spawnAt(saved).h],saved);
 walkTo(-4,-5);walkTo(0,-5);walkTo(0,-7);assert.equal(layout.nearestStation(s)?.id,'departure');
 assert(s.distance>16);
});
test('sprinting cannot tunnel through closed doors, exterior or archive partition',()=>{
 for(const [p,input] of [[[0,-5,1.2],{x:1,n:0}],[[0,4,1.2],{x:-1,n:0}],[[0,4,1.2],{x:1,n:0}],[[0,-7,1.2],{x:0,n:-1}],[[0,7,1.2],{x:0,n:1}]]){
  const s=layout.spawnAt(p);
  for(let i=0;i<180;i++){stepMillmere(s,{...input,sprint:true},1/30,layout);assert.equal(layout.groundAt(s.x,s.n,s.h),1.2);}
  assert.equal(layout.roomAt(s.x,s.n),'Passage/stairs');
 }
});
test('unsafe recovery falls back to staged public spawn; station interaction requires range and clear line',()=>{
 for(const p of [[-8,4,1.2],[0,-9,1.2],[0,-7,4.4],[Infinity,0,1.2],null]){
  const s=layout.spawnAt(p);assert.deepEqual([s.x,s.n,s.h],MILLMERE_SPAWN);
 }
 assert.equal(layout.nearestStation({x:0,n:-5,h:1.2},20)?.id,'departure');
 assert.equal(layout.nearestStation({x:-8,n:4,h:1.2},20),null);
 assert.equal(layout.nearestStation({x:-8,n:-6,h:1.2})?.id,'public-records');
 assert.equal(layout.nearestStation({x:-8,n:-6,h:4.4}),null);
 assert.equal(layout.nearestStation({x:-8,n:-6,h:1.2},NaN),null);
});
test('3D geometry follows measured datum and exact closed openings with bounded draw inventory',()=>{
 const scene=new T.Scene(),m=Object.fromEntries(['floor','closedFloor','brick','cutaway','door','marker'].map(k=>[k,new T.MeshStandardMaterial({transparent:k==='cutaway',opacity:k==='cutaway'?.15:1})]));
 try{
  const {root,panels,markers}=buildMillmereRecords(scene,layout,m);assert.equal(root.parent,scene);assert.equal(panels.length,5);assert.equal(markers.length,2);
  for(const [i,panel] of panels.entries()){
   const [x,n,w,d]=layout.closedDoors[i].box,b=new T.Box3().setFromObject(panel);
   assert(Math.abs(b.min.x-(x-w/2))<1e-6);assert(Math.abs(b.max.z-(-n+d/2))<1e-6);assert(Math.abs(b.min.y-MILLMERE_FLOOR)<1e-6);
  }
  for(const [i,marker] of markers.entries())assert.deepEqual(marker.position.toArray(),[MILLMERE_STATIONS[i].at[0],MILLMERE_FLOOR+.025,-MILLMERE_STATIONS[i].at[1]]);
  let draws=0,triangles=0;root.traverseVisible(o=>{if(o.isMesh){draws++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});
  assert(draws<=12);assert(triangles<2000);
  const floor=new T.Box3().setFromObject(root.getObjectByName('millmere-floor'));assert(Math.abs(floor.max.y-MILLMERE_FLOOR)<1e-6);
 }finally{scene.traverse(o=>o.geometry?.dispose());Object.values(m).forEach(v=>v.dispose());}
});

test('camera cutaway hides only upper foreground walls and restores exact original matrices',()=>{
 const wall={box:[-2,-5,.25,2],height:3.2,orientation:'V'},state={x:-3,n:-5};
 assert.equal(millmereUpperOccludes(wall,{position:{x:1,y:4,z:5}},state),true);
 assert.equal(millmereUpperOccludes(wall,{position:{x:-6,y:4,z:5}},state),false);
 assert.equal(millmereUpperOccludes(wall,{position:{x:1,y:30,z:25}},state),false);
 assert.equal(millmereUpperOccludes(wall,{position:{x:NaN,y:4,z:5}},state),false);
 const root=new T.Group(),mat=new T.MeshStandardMaterial(),upper=createMillmereUpper(root,layout,mat);
 try{
  const initial=upper.mesh.instanceMatrix.array.slice(),count=layout.wallSegments.length;
  const result=upper.update({position:{x:3,y:4,z:7}},{x:-4,n:-7});
  assert(result.hidden>0&&result.hidden<count);assert.equal(upper.mesh.count,count-result.hidden);
  assert.equal(upper.update({position:{x:NaN,y:4,z:7}},state).hidden,0);
  assert.equal(upper.mesh.count,count);assert.deepEqual(upper.mesh.instanceMatrix.array,initial);
  assert.equal(layout.groundAt(2,-5,1.2),null);
 }finally{upper.mesh.dispose();upper.mesh.geometry.dispose();mat.dispose();}
});

test('entry camera reveals the body behind a closed door while the lower panel and collision remain',()=>{
 const scene=new T.Scene(),m=Object.fromEntries(['floor','closedFloor','brick','cutaway','door','marker'].map(k=>[k,new T.MeshStandardMaterial()]));
 try{
  const {panels,upperDoors}=buildMillmereRecords(scene,layout,m),original=upperDoors.mesh.instanceMatrix.array.slice();
  const state={x:0,n:-7},camera={position:{x:0,y:MILLMERE_FLOOR+5.9,z:13.8}};
  assert.equal(upperDoors.mesh.count,5);
  const entry=upperDoors.update(camera,state);
  assert.equal(entry.hidden,1);assert.equal(entry.total,5);assert.equal(upperDoors.mesh.count,4);
  const lower=panels.find(p=>p.name==='closed-EXT-04-B02-entry'),box=new T.Box3().setFromObject(lower);
  assert(lower.visible);assert(Math.abs(box.max.y-(MILLMERE_FLOOR+.72))<1e-6);
  assert.equal(layout.groundAt(0,-9,MILLMERE_FLOOR),null);
  assert.equal(upperDoors.update({position:{x:0,y:MILLMERE_FLOOR+5.9,z:.2}},state).hidden,0);
  assert.equal(upperDoors.mesh.count,5);assert.deepEqual(upperDoors.mesh.instanceMatrix.array,original);
  const matrix=new T.Matrix4(),pos=new T.Vector3(),rot=new T.Quaternion(),scale=new T.Vector3();
  for(let i=0;i<layout.closedDoors.length;i++){
   upperDoors.mesh.getMatrixAt(i,matrix);matrix.decompose(pos,rot,scale);
   const [x,n,w,d]=layout.closedDoors[i].box;
   assert(Math.abs(pos.x-x)<1e-6&&Math.abs(pos.z+n)<1e-6);
   assert(Math.abs(scale.x-w)<1e-6&&Math.abs(scale.z-d)<1e-6);
   assert(Math.abs(pos.y+scale.y/2-(MILLMERE_FLOOR+2.2))<1e-6);
  }
 }finally{scene.traverse(o=>{if(o.isInstancedMesh)o.dispose();o.geometry?.dispose();});Object.values(m).forEach(v=>v.dispose());}
});

test('wayfinding follows measured public opening, not the misleading straight line through a wall',()=>{
 const start=[...MILLMERE_SPAWN],route=millmereObjectiveRoute(layout,start,0);
 assert.equal(millmereWalkSegment(layout,start,MILLMERE_STATIONS[0].at),false);
 assert(route);assert.equal(route.station,'public-records');assert(route.points.length>2);
 assert.deepEqual(route.points[0],start);assert.deepEqual(route.points.at(-1),MILLMERE_STATIONS[0].at);
 assert(route.distance>Math.hypot(8,1));
 const reverse=millmereObjectiveRoute(layout,MILLMERE_STATIONS[0].at,1);
 assert(reverse);assert.equal(reverse.station,'departure');assert(Math.abs(reverse.distance-route.distance)<1e-8);
});
test('advisory route never uses private rooms, exterior or upper level and disappears on completion',()=>{
 for(const position of [[8,-5,1.2],[-8,4,1.2],[0,-9,1.2],[0,0,4.4],[NaN,0,1.2],null])assert.equal(millmereObjectiveRoute(layout,position,0),null);
 for(const stage of [2,-1,3,'0',null])assert.equal(millmereObjectiveRoute(layout,MILLMERE_SPAWN,stage),null);
 assert.equal(millmereWalkSegment(layout,[0,4,1.2],[-8,-6,1.2]),false);
 assert.equal(millmereWalkSegment(layout,[0,-5.4,1.2],[-8,-5.4,1.2]),false,'body clearance, not just line of sight');
});
test('both objectives have deterministic collision-clear routes from every valid half-metre lattice point',()=>{
 let points=0;
 for(let x=-12;x<=2;x+=.5)for(let n=-9;n<=9;n+=.5){
  const p=[x,n,1.2];if(layout.groundAt(...p)===null)continue;points++;
  for(const stage of [0,1]){
   const route=millmereObjectiveRoute(layout,p,stage);assert(route,'no route for '+p+' stage '+stage);
   assert.deepEqual(route,millmereObjectiveRoute(layout,p,stage));
   let distance=0;
   for(let i=1;i<route.points.length;i++){
    const a=route.points[i-1],b=route.points[i],d=Math.hypot(b[0]-a[0],b[1]-a[1]);distance+=d;
    const steps=Math.max(1,Math.ceil(d/.04));
    for(let j=0;j<=steps;j++)assert.equal(layout.groundAt(a[0]+(b[0]-a[0])*j/steps,a[1]+(b[1]-a[1])*j/steps,1.2),1.2);
   }
   assert(Math.abs(route.distance-distance)<1e-8);
  }
 }
 assert(points>400);
});
test('actual continuous physics can follow the advisory waypoints out and back',()=>{
 const s=layout.spawnAt();
 for(const stage of [0,1]){
  const route=millmereObjectiveRoute(layout,[s.x,s.n,s.h],stage);assert(route);
  for(const [x,n] of route.points.slice(1)){
   let arrived=false;
   for(let i=0;i<1500;i++){
    const dx=x-s.x,dn=n-s.n,d=Math.hypot(dx,dn);
    if(d<.025){for(let j=0;j<60;j++)stepMillmere(s,{x:0,n:0},1/120,layout);arrived=true;break;}
    const gain=Math.min(1,d/1.2);
    stepMillmere(s,{x:dx/d*gain,n:dn/d*gain},1/120,layout);
    assert.equal(layout.groundAt(s.x,s.n,s.h),1.2);
   }
   assert(arrived,'unreachable waypoint '+x+','+n);
  }
  assert.equal(layout.nearestStation(s)?.id,MILLMERE_STATIONS[stage].id);
 }
});

test('shared settlement locomotion settles exactly at a valid recoverable public pose',()=>{
 for(const hz of [30,60,120]){
  const s=layout.spawnAt();
  for(let i=0;i<hz/2;i++)stepMillmere(s,{x:0,n:.25},1/hz,layout);
  const before=[s.x,s.n];
  for(let i=0;i<hz;i++)stepMillmere(s,{x:0,n:0},1/hz,layout);
  assert(s.n>before[1]&&s.n-before[1]<1);
  assert.deepEqual([s.vx,s.vn],[0,0]);
  const saved=[s.x,s.n,s.h],distance=s.distance;
  for(let i=0;i<hz;i++)stepMillmere(s,{x:0,n:0},1/hz,layout);
  assert.deepEqual([s.x,s.n,s.h],saved);assert.equal(s.distance,distance);
  const recovered=layout.spawnAt(saved);assert.deepEqual([recovered.x,recovered.n,recovered.h],saved);
  stepMillmere(s,{x:0,n:.00001},1/hz,layout);assert(s.vn>0);
  assert.equal(layout.groundAt(s.x,s.n,s.h),1.2);
 }
});

test('mounted objective guide preserves exact paths while avoiding repeated static collision queries',()=>{
 let coldChecks=0,warmChecks=0;
 const cold={...layout,groundAt:(...args)=>{coldChecks++;return layout.groundAt(...args);}};
 const warm={...layout,groundAt:(...args)=>{warmChecks++;return layout.groundAt(...args);}};
 const guide=createMillmereObjectiveGuide(warm);
 for(let x=-12;x<=2;x+=.5)for(let n=-9;n<=9;n+=.5){
  const p=[x,n,MILLMERE_FLOOR];if(layout.groundAt(...p)===null)continue;
  for(const stage of [0,1])assert.deepEqual(guide(p,stage),millmereObjectiveRoute(cold,p,stage));
 }
 assert(warmChecks<coldChecks*.8,'fixed visibility edges should not be recomputed each HUD update');
 for(const stage of [2,-1,'0',null])assert.equal(guide(MILLMERE_SPAWN,stage),null);
 assert.equal(guide([8,-5,MILLMERE_FLOOR],0),null);
});
test('mounted guides isolate layout lifetimes and return caller-owned waypoint arrays',()=>{
 const guide=createMillmereObjectiveGuide(layout);
 const initial=guide(MILLMERE_SPAWN,0),expected=JSON.parse(JSON.stringify(initial));
 initial.points[1][0]=999;initial.points.pop();
 assert.deepEqual(guide(MILLMERE_SPAWN,0),expected);
 let checks=0;
 const other=createMillmereObjectiveGuide({...layout,groundAt:(...p)=>{checks++;return layout.groundAt(...p);}});
 assert.deepEqual(other(MILLMERE_SPAWN,0),expected);
 assert(checks>0);
 assert.deepEqual(guide(MILLMERE_STATIONS[0].at,1),millmereObjectiveRoute(layout,MILLMERE_STATIONS[0].at,1));
});

test('wayfinding broad phase matches the unpruned measured segment clearance at walls and door edges',()=>{
 // Preserve the prior exact narrow phase as an independent reference.
 function referenceDistance(a,b,box){
 const [x,n,w,d]=box,lo=[x-w/2,n-d/2],hi=[x+w/2,n+d/2],delta=[b[0]-a[0],b[1]-a[1]];
 let enter=0,exit=1;
 for(let k=0;k<2;k++){
  if(delta[k]===0){if(a[k]<lo[k]||a[k]>hi[k]){enter=1;exit=0;break;}continue;}
  const t0=(lo[k]-a[k])/delta[k],t1=(hi[k]-a[k])/delta[k];
  enter=Math.max(enter,Math.min(t0,t1));exit=Math.min(exit,Math.max(t0,t1));
 }
 if(enter<=exit)return 0;
 const pointBox=p=>Math.hypot(p[0]-Math.max(lo[0],Math.min(hi[0],p[0])),p[1]-Math.max(lo[1],Math.min(hi[1],p[1])));
 const length2=delta[0]**2+delta[1]**2;
 const cornerDistance=(x,n)=>{
  const t=length2===0?0:Math.max(0,Math.min(1,((x-a[0])*delta[0]+(n-a[1])*delta[1])/length2));
  return Math.hypot(x-a[0]-t*delta[0],n-a[1]-t*delta[1]);
 };
 return Math.min(pointBox(a),pointBox(b),cornerDistance(lo[0],lo[1]),cornerDistance(lo[0],hi[1]),cornerDistance(hi[0],lo[1]),cornerDistance(hi[0],hi[1]));
}
 const reference=(a,b)=>{
  if(layout.groundAt(...a)===null||layout.groundAt(...b)===null)return false;
  if((a[0]<-2)!==(b[0]<-2)){
   const n=a[1]+(-2-a[0])/(b[0]-a[0])*(b[1]-a[1]);
   if(n< -9||n>= -1)return false;
  }
  return [...layout.wallSegments,...layout.closedDoors].every(({box})=>referenceDistance(a,b,box)>=.37-1e-8);
 };
 const points=[];
 for(let x=-12;x<=2;x+=.5)for(let n=-9;n<=9;n+=.5){
  const p=[x,n,MILLMERE_FLOOR];if(layout.groundAt(...p)!==null)points.push(p);
 }
 const targets=[...MILLMERE_STATIONS.map(s=>s.at),[0,7,MILLMERE_FLOOR],[-7,-5,MILLMERE_FLOOR]];
 for(const d of [-.6,-.23,-.22999999,-.105,0,.105,.22999999,.23,.6]){
  targets.push([-2.7,-5+d,MILLMERE_FLOOR],[-1.3,-5+d,MILLMERE_FLOOR]);
 }
 for(const p of points)for(const q of targets){
  assert.equal(millmereWalkSegment(layout,p,q),reference(p,q),'forward '+p+' to '+q);
  assert.equal(millmereWalkSegment(layout,q,p),reference(q,p),'reverse '+q+' to '+p);
 }
 // Exercise exact body-clearance thresholds and endpoints without changing
 // any canonical wall or admission rule.
 for(const d of [.37-2e-8,.37-1e-8,.37,.37+1e-8]){
  for(const [a,b] of [[[0,-5+d,1.2],[-8,-5+d,1.2]],[[0,-5-d,1.2],[-8,-5-d,1.2]]]){
   assert.equal(millmereWalkSegment(layout,a,b),reference(a,b));
  }
 }
});


test('Millmere fixed cutaway bounds classify every real camera pose without stale wall or door visibility',()=>{
 const groups=[[layout.wallSegments,[.85,1.5,2.15]],[layout.closedDoors.map(door=>({...door,height:2.2,orientation:door.box[2]<door.box[3]?'V':'H'})),[.3,.85,1.5,2.15]]];
 for(const [walls,heights] of groups){
  const classify=createMillmereVisibility(walls,heights),visible=[];
  for(const [x,n] of [[0,-7],[-8,-6],[-2,-5],[0,7],[-2.5,-5],[0,0],[NaN,0]])for(const cx of [-16,-8,-2,0,2,8,16,NaN])for(const cy of [1.2,1.92,4,7.1,30])for(const cz of [-14,-5,0,5,14]){
   const state={x,n},camera={position:{x:cx,y:cy,z:cz}},expected=walls.map((wall,i)=>millmereUpperOccludes(wall,camera,state,heights)?-1:i).filter(i=>i>=0);
   assert.equal(classify(camera,state,visible),visible);
   assert.deepEqual(visible,expected);
  }
  assert.deepEqual(classify(null,{x:0,n:0},visible),walls.map((_,i)=>i));
 }
});

test('Millmere collision index preserves exhaustive measured hulls, exact contacts and unusual radii',()=>{
 const solids=[...layout.wallSegments,...layout.closedDoors];
 const reference=(x,n,h=MILLMERE_FLOOR,radius=.37)=>{
  if(![x,n,h,radius].every(Number.isFinite)||radius<0||h!==MILLMERE_FLOOR||Math.abs(x)>12-radius||Math.abs(n)>9-radius||!MILLMERE_ROOMS.includes(layout.roomAt(x,n)))return null;
  return solids.some(s=>reedbankOverlaps(x,n,radius,s.box))?null:MILLMERE_FLOOR;
 };
 const compare=(x,n,h,r)=>assert.equal(layout.groundAt(x,n,h,r),reference(x,n,h,r));
 for(const r of [0,.05,.37,.5,.50000001,.85,2,20]){
  for(let x=-12.25;x<=12.25;x+=.25)for(let n=-9.25;n<=9.25;n+=.25)compare(x,n,MILLMERE_FLOOR,r);
  for(const {box:[x,n,w,d]} of solids)for(const sign of [-1,1])for(const epsilon of [-2e-8,-1e-8,0,1e-8,2e-8]){
   const off=r+epsilon;
   compare(x+sign*(w/2+off),n,MILLMERE_FLOOR,r);
   compare(x,n+sign*(d/2+off),MILLMERE_FLOOR,r);
   compare(x+sign*(w/2+off/Math.SQRT2),n+sign*(d/2+off/Math.SQRT2),MILLMERE_FLOOR,r);
  }
 }
 for(const p of [[NaN,0,1.2,.37],[0,Infinity,1.2,.37],[0,0,4.4,.37],[0,0,1.2,NaN],[0,0,1.2,-1]])compare(...p);
 // The original unindexed ground predicate remains the movement oracle.
 // Do not merely compare sampled points: exercise actual acceleration,
 // contact/slide, sprint and stop over identical elapsed time and inputs.
 const slow={...layout,groundAt:reference};
 for(const start of [MILLMERE_SPAWN,...MILLMERE_STATIONS.map(s=>s.at),[-2,-5,1.2],[0,7,1.2]]){
  const a=layout.spawnAt(start),b=layout.spawnAt(start);
  for(let i=0;i<900;i++){
   const input=i%150>=120?{x:0,n:0}:{x:Math.cos(i/51),n:Math.sin(i/51),sprint:i%80<40};
   const dt=[1/120,1/60,1/30][i%3];stepMillmere(a,input,dt,layout);stepMillmere(b,input,dt,slow);
   assert.deepEqual(a,b);
  }
 }
});

test('Millmere cutaway shares horizontal ray clipping across body heights without changing measured visibility',()=>{
 const reference=(wall,camera,state,heights)=>{
  const [x,n,w,d]=wall.box,axis=wall.orientation==='V'?0:2,plane=axis===0?x:-n,pad=.45;
  const b=[x-w/2-pad,MILLMERE_FLOOR+.72,-n-d/2-pad,x+w/2+pad,MILLMERE_FLOOR+wall.height,-n+d/2+pad];
  const eye=[camera.position.x,camera.position.y,camera.position.z],body=[state.x,MILLMERE_FLOOR,-state.n];
  if(![...eye,state.x,state.n].every(Number.isFinite)||(plane-body[axis])*(eye[axis]-body[axis])<=1e-7)return false;
  for(const h of heights){
   body[1]=MILLMERE_FLOOR+h;let lo=0,hi=1;
   for(let i=0;i<3;i++){
    const delta=body[i]-eye[i];
    if(Math.abs(delta)<1e-9){if(eye[i]<b[i]||eye[i]>b[i+3]){lo=2;break;}continue;}
    let a=(b[i]-eye[i])/delta,c=(b[i+3]-eye[i])/delta;
    if(a>c){const swap=a;a=c;c=swap;}
    lo=Math.max(lo,a);hi=Math.min(hi,c);if(lo>hi)break;
   }
   if(lo<=hi&&hi>=0&&lo<1-1e-7)return true;
  }
  return false;
 };
 const groups=[[layout.wallSegments,[.85,1.5,2.15]],[layout.closedDoors.map(d=>({...d,height:2.2,orientation:d.box[2]<d.box[3]?'V':'H'})),[.3,.85,1.5,2.15]]];
 for(const [walls,heights] of groups)for(const wall of walls){
  const [wx,wn]=wall.box;
  for(const [x,n] of [[0,-7],[-8,-6],[-2,-5],[0,7],[wx,wn],[wx+1e-10,wn-1e-10],[NaN,0]]){
   for(const cx of [-15,-2,0,2,15,x,x+1e-10])for(const cy of [MILLMERE_FLOOR+.85,MILLMERE_FLOOR+1.5,4,7.1,30])for(const cz of [-20,-5,0,5,20,-n,-n+1e-10]){
    const state={x,n},camera={position:{x:cx,y:cy,z:cz}};
    assert.equal(millmereUpperOccludes(wall,camera,state,heights),reference(wall,camera,state,heights));
   }
  }
 }
 // Synchronous operation-count regression; restore global math even on failure.
 const wall={box:[-2,-5,.25,2],height:3.2,orientation:'V'},state={x:-3,n:-5},camera={position:{x:1,y:4,z:35}};
 const abs=Math.abs;let calls=0,hidden;
 try{Math.abs=v=>{calls++;return abs(v);};hidden=millmereUpperOccludes(wall,camera,state);}
 finally{Math.abs=abs;}
 assert.equal(hidden,false);
 assert.equal(calls,2,'horizontal miss should be classified once, not once per body height');
});

test('Millmere doorway guidance remains physically followable from all public approaches, including live replanning',()=>{
 const starts=new Map(),add=(x,n)=>{const p=[x,n,MILLMERE_FLOOR];if(layout.groundAt(...p)!==null)starts.set(p.join(','),p);};
 for(let x=-12;x<=2;x+=.5)for(let n=-9;n<=9;n+=.5)add(x,n);
 for(let x=-2.69;x<=-1.3;x+=.07)for(let n=-5.23;n<=-4.77;n+=.115)add(x,n);
 // Sample the exact doorway and steering-band edges as well as the lattice.
 for(const x of [-3,-2.7001,-2.7,-2.6999,-2.5501,-2.55,-2.5499,-2,-1.4501,-1.45,-1.4499,-1.3001,-1.3,-1.2999,-1])
  for(const n of [-5.229999,-5.115001,-5.115,-5,-4.885,-4.884999,-4.770001])add(x,n);
 assert(starts.size>=700);
 const guide=createMillmereObjectiveGuide(layout);
 const advance=(s,x,n)=>{
  const dx=x-s.x,dn=n-s.n,d=Math.hypot(dx,dn),gain=Math.min(1,d/1.2);
  stepMillmere(s,d>0?{x:dx/d*gain,n:dn/d*gain}:{x:0,n:0},1/120,layout);
  assert.equal(layout.groundAt(s.x,s.n,s.h),MILLMERE_FLOOR);
 };
 for(const p of starts.values())for(const stage of [0,1]){
  // A player may follow a displayed segment without consulting each HUD
  // refresh. Also model the current 150 ms map refresh and changing waypoints.
  for(const live of [false,true]){
   const s=layout.spawnAt(p);let route=guide(p,stage);assert(route);
   if(live){
    let arrived=false;
    for(let i=0;i<3600;i++){
     if(i%18===0)route=guide([s.x,s.n,s.h],stage);
     assert(route);const [x,n]=route.points[1]??route.points[0];
     if(Math.hypot(x-s.x,n-s.n)<.025&&layout.nearestStation(s)?.id===MILLMERE_STATIONS[stage].id){arrived=true;break;}
     advance(s,x,n);
    }
    assert(arrived,'live route stalled from '+p+' stage '+stage);
   }else{
    for(const [x,n] of route.points.slice(1)){
     let arrived=false;
     for(let i=0;i<1500;i++){
      if(Math.hypot(x-s.x,n-s.n)<.025){
       for(let j=0;j<60;j++){stepMillmere(s,{x:0,n:0},1/120,layout);assert.equal(layout.groundAt(s.x,s.n,s.h),MILLMERE_FLOOR);}
       arrived=true;break;
      }
      advance(s,x,n);
     }
     assert(arrived,'displayed segment stalled from '+p+' stage '+stage+' toward '+x+','+n);
    }
   }
   assert.equal(layout.nearestStation(s)?.id,MILLMERE_STATIONS[stage].id);
  }
 }
});

test('Millmere walking cue is local to the measured public doorway and supports held sprint inputs at ordinary response intervals',()=>{
 const cue=layout.doorwayWalkRecommended;
 assert.equal(cue([0,-7,MILLMERE_FLOOR]),true);
 assert.equal(cue([-2,-5,MILLMERE_FLOOR]),true);
 assert.equal(cue([-5,-5,MILLMERE_FLOOR]),true);
 assert.equal(cue([-5.00001,-5,MILLMERE_FLOOR]),false);
 for(const p of [MILLMERE_STATIONS[0].at,[8,-5,MILLMERE_FLOOR],[-8,4,MILLMERE_FLOOR],[0,-9,MILLMERE_FLOOR],[-2,-5,4.4],[NaN,-5,MILLMERE_FLOOR],null])
  assert.equal(cue(p),false);
 const starts=new Map(),add=(x,n)=>{const p=[x,n,MILLMERE_FLOOR];if(layout.groundAt(...p)!==null)starts.set(p.join(','),p);};
 for(let x=-12;x<=2;x+=.5)for(let n=-9;n<=9;n+=.5)add(x,n);
 for(let x=-2.69;x<=-1.3;x+=.07)for(let n=-5.23;n<=-4.77;n+=.115)add(x,n);
 for(const x of [-3,-2.7001,-2.7,-2.6999,-2.5501,-2.55,-2.5499,-2,-1.4501,-1.45,-1.4499,-1.3001,-1.3,-1.2999,-1])
  for(const n of [-5.229999,-5.115001,-5.115,-5,-4.885,-4.884999,-4.770001])add(x,n);
 assert(starts.size>=700);
 const guide=createMillmereObjectiveGuide(layout);
 let scenarios=0,steps=0,walkCommands=0,sprintCommands=0;
 // Model a player who follows the displayed guide and voluntarily switches
 // to walking when prompted. Hold the actual input between updates; do not
 // give the controller a continuously corrected direction or auto-sprint.
 for(const interval of [18,24,30,36])for(const p of starts.values())for(const stage of [0,1]){
  const s=layout.spawnAt(p);let input,arrived=false;
  for(let i=0;i<2400;i++){
   if(layout.nearestStation(s)?.id===MILLMERE_STATIONS[stage].id){arrived=true;break;}
   if(i%interval===0){
    const position=[s.x,s.n,s.h],route=guide(position,stage);assert(route);
    const [x,n]=route.points[1]??route.points[0],dx=x-s.x,dn=n-s.n,d=Math.hypot(dx,dn),gain=Math.min(1,d/1.2);
    const walk=cue(position);if(walk)walkCommands++;else sprintCommands++;
    input=d>0?{x:dx/d*gain,n:dn/d*gain,sprint:!walk}:{x:0,n:0};
   }
   stepMillmere(s,input,1/120,layout);steps++;
   assert.equal(layout.groundAt(s.x,s.n,s.h),MILLMERE_FLOOR);
  }
  assert(arrived,'held input failed from '+p+' stage '+stage+' interval '+interval);
  scenarios++;
 }
 assert(scenarios>=5600&&walkCommands>0&&sprintCommands>0);
 console.log(JSON.stringify({scenarios,steps,walkCommands,sprintCommands}));
});

test('Millmere same-room sightline fast path retains the original sampled admission and reduces station sensing work',()=>{
 const original=(a,b)=>{
  if(![a,b].every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)&&p[2]===MILLMERE_FLOOR&&layout.groundAt(...p,.05)!==null))return false;
  const steps=Math.max(1,Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.05));
  for(let i=1;i<steps;i++)if(layout.groundAt(a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,MILLMERE_FLOOR,.05)===null)return false;
  return true;
 };
 const points=[];
 for(let x=-12;x<=2;x+=.25)for(let n=-9;n<=9;n+=.25)if(layout.groundAt(x,n,MILLMERE_FLOOR,.05)!==null)points.push([x,n,MILLMERE_FLOOR]);
 const targets=[...MILLMERE_STATIONS.map(s=>s.at),[0,7,1.2],[-7,-5,1.2],[-2,-5,1.2],[-2,-5.5,1.2],[-2,-4.5,1.2],[-8,-1.05,1.2],[0,8.95,1.2]];
 for(const p of points)for(const q of targets){
  assert.equal(layout.traceClear(p,q),original(p,q));assert.equal(layout.traceClear(q,p),original(q,p));
 }
 for(const p of [null,[NaN,0,1.2],[0,-7,4.4],[8,-5,1.2],[0,-9,1.2]])assert.equal(layout.traceClear(p,MILLMERE_SPAWN),false);
 const poses=points.filter(p=>layout.groundAt(...p)!==null);
 const oracle=([x,n,h])=>{
  let best=null,distance=2.2;
  for(const station of MILLMERE_STATIONS){
   const d=Math.hypot(x-station.at[0],n-station.at[1]);
   if(station.room===layout.roomAt(x,n)&&d<=distance&&original([x,n,h],station.at)){best=station;distance=d;}
  }
  return best;
 };
 for(const p of poses)assert.equal(layout.nearestStation({x:p[0],n:p[1],h:p[2]})?.id,oracle(p)?.id);
 // Count spatial-index cell lookups, not elapsed wall-clock time. The
 // exhaustive predecessor performs 29,144 floor operations on this survey.
 let lookups=0;const floor=Math.floor;
 try{
  Math.floor=x=>{lookups++;return floor(x);};
  for(const [x,n,h] of poses)layout.nearestStation({x,n,h});
 }finally{Math.floor=floor;}
 assert(poses.length>=1900&&lookups<7000,'station sensing still samples clear same-room rays: '+lookups);
});

test('Millmere waypoint cues use the displayed camera bearing and clear on completed objectives',()=>{
 const directions=['forward','forward-right','right','back-right','back','back-left','left','forward-left'];
 let cues=0,ready=0;
 for(let x=-11;x<=1;x+=.5)for(let n=-8;n<=8;n+=.5){
  const p=[x,n,MILLMERE_FLOOR];if(layout.groundAt(...p)===null)continue;
  const station=layout.nearestStation(layout.spawnAt(p));
  for(const stage of [0,1]){
   const route=millmereObjectiveRoute(layout,p,stage);assert(route);
   for(let i=0;i<24;i++){
    const bearing=i*Math.PI/12,eye={x:Math.sin(bearing)*7,y:7,z:Math.cos(bearing)*7},look={x:0,y:2,z:0};
    // Requested orbit deliberately differs from the actual camera.
    const cue=millmereGuideCue(route,p,station,eye,look,bearing+Math.PI);
    if(station?.id===route.station){assert.equal(cue,'Interact now');ready++;continue;}
    const index=directions.indexOf(cue?.slice(7));assert(index>=0);
    const angle=index*Math.PI/4,move=settlementCameraInput(Math.sin(angle),Math.cos(angle),false,eye,look,bearing+Math.PI);
    const [dx,dn]=[route.points[1][0]-p[0],route.points[1][1]-p[1]],length=Math.hypot(dx,dn);
    assert((move.x*dx+move.n*dn)/length>=Math.cos(Math.PI/8)-1e-10,'Cue must point within one half-sector of the next safe waypoint');
    cues++;
   }
  }
  assert.equal(millmereGuideCue(millmereObjectiveRoute(layout,p,2),p,station,{x:0,z:7},{x:0,z:0},0),null);
 }
 assert(cues>10000&&ready>1000);
 const p=[0,-7,MILLMERE_FLOOR],route=millmereObjectiveRoute(layout,p,0);
 assert.equal(millmereGuideCue(route,p,null,{x:0,z:0},{x:0,z:0},0),'Stick: forward-left');
 assert.equal(millmereGuideCue(route,p,null,{x:0,z:0},{x:0,z:0},NaN),null);
 console.log(JSON.stringify({cues,ready}));
});

test('Millmere exact analogue bearing resolves the narrow public opening without automating movement',()=>{
 const positions=[];
 for(let x=-3.5;x<=-.5;x+=.25)for(let n=-7;n<=-3;n+=.25)
  if(layout.groundAt(x,n,MILLMERE_FLOOR)!==null)positions.push([x,n,MILLMERE_FLOOR]);
 let reached=0,steps=0;
 for(const p of positions)for(const stage of [0,1])for(const orbit of [0,.21,.39,.61,1.2]){
  const s=layout.spawnAt(p),guide=createMillmereObjectiveGuide(layout);
  const eye={x:Math.sin(orbit),z:Math.cos(orbit)},look={x:0,z:0};
  let hit=false;
  for(let i=0;i<120;i++){
   const pos=[s.x,s.n,s.h],station=layout.nearestStation(s),route=guide(pos,stage);assert(route);
   const bearing=millmereGuideBearing(route,pos,station,eye,look,orbit+Math.PI);
   if(station?.id===route.station){assert.equal(bearing,null);hit=true;break;}
   assert(bearing);
   const [x,n]=route.points[1],dx=x-s.x,dn=n-s.n,length=Math.hypot(dx,dn);
   assert(Math.abs(Math.hypot(bearing.x,bearing.n)-1)<1e-10);
   const strength=Math.min(1,length*.9),move=settlementCameraInput(bearing.x*strength,bearing.n*strength,false,eye,look,orbit+Math.PI);
   assert(Math.abs(move.x-strength*dx/length)<1e-10&&Math.abs(move.n-strength*dn/length)<1e-10);
   stepMillmere(s,move,.15,layout);steps++;
   assert.notEqual(layout.groundAt(s.x,s.n,s.h),null);
  }
  assert(hit,'Exact bearing did not reach the objective from '+p+' at orbit '+orbit);reached++;
 }
 assert.equal(reached,1770);assert(steps>10000);
 assert.equal(millmereGuideBearing(null,[0,-7,MILLMERE_FLOOR],null,{x:0,z:1},{x:0,z:0},0),null);
 console.log(JSON.stringify({reached,steps}));
});

test('Millmere projects waypoint advice on every displayed camera frame without resampling routes at frame rate',()=>{
 const p=[0,-7,MILLMERE_FLOOR],station=layout.nearestStation(layout.spawnAt(p));
 let stage=0,route=null,eye={x:0,z:7},look={x:0,z:0},orbit=0,refreshes=0,projections=0,bearing=null,cue=null,checks=0;
 const update=createMillmereHudCadence(
  ()=>{refreshes++;route=millmereObjectiveRoute(layout,p,stage);},
  ()=>{projections++;bearing=millmereGuideBearing(route,p,station,eye,look,orbit);cue=millmereGuideCue(route,p,station,eye,look,orbit);}
 );
 // Observe the same stationary pose through camera damping with irregular
 // frame intervals. The route is sampled at the existing 150 ms cadence.
 let now=0;
 for(let i=0;i<720;i++){
  now+=[8,16,33,47,83][i%5];orbit=i*.19;
  const displayed=i*.087;
  eye={x:Math.sin(displayed)*7,z:Math.cos(displayed)*7};
  update(now);
  assert(bearing&&cue?.startsWith('Stick: '));
  const move=settlementCameraInput(bearing.x,bearing.n,false,eye,look,orbit);
  const dx=route.points[1][0]-p[0],dn=route.points[1][1]-p[1],d=Math.hypot(dx,dn);
  assert(Math.abs(move.x-dx/d)<1e-10&&Math.abs(move.n-dn/d)<1e-10,'marker must match the actually displayed camera');
  checks++;
 }
 assert.equal(projections,720);
 assert(refreshes<180&&refreshes>100,'route refresh should remain bounded: '+refreshes);
 // A stage change is sampled immediately; no obsolete gold marker during
 // the accepted interaction or after completion, even at the same clock.
 const before=refreshes;
 stage=1;update(now,true);assert.equal(cue,'Interact now');assert.equal(bearing,null);
 stage=2;update(now,true);assert.equal(cue,null);assert.equal(bearing,null);
 assert.equal(refreshes,before+2);assert.equal(projections,722);
 console.log(JSON.stringify({checks,refreshes,projections}));
});

test('Millmere displayed gold touch target supplies proportional input through the measured narrow doorway',()=>{
 const positions=[];
 for(let x=-3.5;x<=-.5;x+=.25)for(let n=-7;n<=-3;n+=.25)
  if(layout.groundAt(x,n,MILLMERE_FLOOR)!==null)positions.push([x,n,MILLMERE_FLOOR]);
 let reached=0,steps=0,partial=0,full=0;
 // Hold the input represented by the actually displayed marker, including
 // its CSS pixel rounding. No hidden distance gain in the test controller.
 for(const interval of [.15,.2,.25])for(const p of positions)for(const stage of [0,1])for(const orbit of [0,.21,.39,.61,1.2]){
  const s=layout.spawnAt(p),guide=createMillmereObjectiveGuide(layout);
  const eye={x:Math.sin(orbit),z:Math.cos(orbit)},look={x:0,z:0};
  let hit=false;
  for(let i=0;i<120;i++){
   const pos=[s.x,s.n,s.h],station=layout.nearestStation(s),route=guide(pos,stage);assert(route);
   const target=millmereGuideStick(route,pos,station,eye,look,orbit+Math.PI);
   if(station?.id===route.station){assert.equal(target,null);hit=true;break;}
   assert(target);
   const [x,n]=route.points[1],d=Math.hypot(x-s.x,n-s.n),strength=Math.min(1,d*(route.points.length>2?.25:.9));
   assert(Math.abs(Math.hypot(target.x,target.n)-strength)<1e-10);
   if(strength<.99)partial++;else full++;
   const dx=Number((target.x*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS,dn=-Number((-target.n*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
   const mag=Math.max(1,Math.hypot(dx,dn));
   const move=settlementCameraInput(dx/mag,dn/mag,false,eye,look,orbit+Math.PI);
   stepMillmere(s,move,interval,layout);steps++;
   assert.notEqual(layout.groundAt(s.x,s.n,s.h),null);
  }
  assert(hit,'Displayed touch target stalled from '+p+' stage '+stage+' interval '+interval+' orbit '+orbit);reached++;
 }
 assert.equal(reached,5310);assert(steps>10000&&partial>0&&full>0);
 assert.equal(millmereGuideStick(null,MILLMERE_SPAWN,null,{x:0,z:1},{x:0,z:0},0),null);
 console.log(JSON.stringify({reached,steps,partial,full}));
});

test('Millmere sampled HUD guidance reaches both objectives from the public floor with held touch input',()=>{
 const positions=[];
 for(let x=-11.5;x<=1.5;x+=.5)for(let n=-8.5;n<=8.5;n+=.5)
  if(layout.groundAt(x,n,MILLMERE_FLOOR)!==null)positions.push([x,n,MILLMERE_FLOOR]);
 assert.equal(positions.length,531);
 let reached=0,steps=0;
 // Render cadence and human input cadence are independent. The displayed
 // target uses the last HUD sample, not an ideal fresh route on each touch.
 for(const [hz,interval,orbit] of [[60,.25,0],[60,.2,.39],[60,.15,.39],[30,.25,.39],[90,.25,.39]])for(const p of positions)for(const stage of [0,1]){
  const s=layout.spawnAt(p),guide=createMillmereObjectiveGuide(layout);
  const eye={x:Math.sin(orbit),z:Math.cos(orbit)},look={x:0,z:0};
  let route,pose,station,marker,move={x:0,n:0},hit=false;
  const update=createMillmereHudCadence(()=>{
   pose=[s.x,s.n,s.h];route=guide(pose,stage);station=layout.nearestStation(s);
  },()=>{marker=millmereGuideStick(route,pose,station,eye,look,orbit);});
  const every=Math.round(interval*hz);
  for(let i=0;i<30*hz;i++){
   update(i*1000/hz);
   assert(route);
   if(station?.id===route.station){assert.equal(marker,null);hit=true;break;}
   if(i%every===0){
    assert(marker);
    const dx=Number((marker.x*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const dn=-Number((-marker.n*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const mag=Math.max(1,Math.hypot(dx,dn));
    move=settlementCameraInput(dx/mag,dn/mag,false,eye,look,orbit);
   }
   stepMillmere(s,move,1/hz,layout);steps++;
   assert.notEqual(layout.groundAt(s.x,s.n,s.h),null);
  }
  assert(hit,'Sampled marker stalled from '+p+' stage '+stage+' Hz '+hz+' interval '+interval);reached++;
 }
 assert.equal(reached,5310);
 console.log(JSON.stringify({reached,steps}));
});

test('Millmere sampled sprint guidance preserves walking target velocity across the measured public floor',()=>{
 const positions=[];
 for(let x=-11.5;x<=1.5;x+=.5)for(let n=-8.5;n<=8.5;n+=.5)
  if(layout.groundAt(x,n,MILLMERE_FLOOR)!==null)positions.push([x,n,MILLMERE_FLOOR]);
 assert.equal(positions.length,531);
 let reached=0,steps=0;
 const hz=60,orbit=.39,eye={x:Math.sin(orbit),z:Math.cos(orbit)},look={x:0,z:0};
 for(const p of positions)for(const stage of [0,1]){
  const s=layout.spawnAt(p),guide=createMillmereObjectiveGuide(layout);
  let route,pose,station,marker,move={x:0,n:0,sprint:true},hit=false;
  const update=createMillmereHudCadence(()=>{
   pose=[s.x,s.n,s.h];route=guide(pose,stage);station=layout.nearestStation(s);
  },()=>{marker=millmereGuideStick(route,pose,station,eye,look,orbit,true);});
  // A real HUD sample is retained between refreshes and the rounded
  // marker input is held for 250 ms, independently of the render clock.
  for(let i=0;i<30*hz;i++){
   update(i*1000/hz);assert(route);
   if(station?.id===route.station){assert.equal(marker,null);hit=true;break;}
   if(i%15===0){
    assert(marker);
    const walking=millmereGuideStick(route,pose,station,eye,look,orbit);
    assert(Math.abs(marker.strength*14-walking.strength*7.2)<1e-10);
    const x=Number((marker.x*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const n=-Number((-marker.n*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const mag=Math.max(1,Math.hypot(x,n));
    move=settlementCameraInput(x/mag,n/mag,true,eye,look,orbit);
   }
   stepMillmere(s,move,1/hz,layout);steps++;
   assert.notEqual(layout.groundAt(s.x,s.n,s.h),null);
  }
  assert(hit,'Sampled sprint marker stalled from '+p+' stage '+stage);reached++;
 }
 assert.equal(reached,1062);assert(steps>10000);
 assert.equal(millmereGuideStick(null,MILLMERE_SPAWN,null,eye,look,orbit,true),null);
 console.log(JSON.stringify({reached,steps}));
});

test('Millmere publishes station entry and departure on the drawn frame without frame-rate path solving',()=>{
 let frames=0,boundaries=0,refreshes=0;
 for(const stage of [0,1,2])for(const hz of [30,60,90])for(const dir of [-1,1]){
  const target=MILLMERE_STATIONS[stage===0?0:1],s=layout.spawnAt(target.at),guide=createMillmereObjectiveGuide(layout);
  const eye={x:0,z:7},look={x:0,z:0};
  let sampled=null,route=null,pose,cue,marker,prior,localRefreshes=0,localBoundaries=0;
  const update=createMillmereHudCadence(()=>{
   sampled=layout.nearestStation(s);pose=[s.x,s.n,s.h];route=guide(pose,stage);localRefreshes++;
  },()=>{
   cue=millmereGuideCue(route,pose,sampled,eye,look,0);
   marker=millmereGuideStick(route,pose,sampled,eye,look,0);
  });
  for(let i=0;i<3*hz;i++){
   // Leave the actual station radius and reenter it through the public
   // room, using real acceleration, collision and movement integration.
   const sign=i<hz*.65?1:i<hz*1.5?-1:0;
   const input=stage===0?{x:dir*sign,n:0}:{x:0,n:sign};
   stepMillmere(s,input,1/hz,layout);
   assert.equal(layout.groundAt(s.x,s.n,s.h),MILLMERE_FLOOR);
   const station=layout.nearestStation(s),id=station?.id??null;
   update(i*1000/hz,false,id);frames++;
   if(prior!==undefined&&id!==prior){localBoundaries++;assert.equal(sampled?.id??null,id,'stale interact affordance on actual station transition');}
   assert.equal(sampled?.id??null,id,'station presentation must describe the current draw');
   if(stage===2){assert.equal(cue,null);assert.equal(marker,null);}
   else if(id===target.id){assert.equal(cue,'Interact now');assert.equal(marker,null);}
   else assert.notEqual(cue,'Interact now');
   prior=id;
  }
  assert.equal(localBoundaries,2);assert(localRefreshes<=23,'stable station must not force per-frame route solves');
  boundaries+=localBoundaries;refreshes+=localRefreshes;
 }
 assert.equal(frames,3240);assert.equal(boundaries,36);assert(refreshes<420);
});

test('Millmere control availability follows save and lifecycle gates without route resampling or repeated DOM writes',()=>{
 let writes=0;
 const control=()=>{let disabled=false;return {get disabled(){return disabled;},set disabled(value){writes++;disabled=value;}};};
 const interact=control(),run=control(),exit=control(),station=MILLMERE_STATIONS[0];
 const sync=(near,blocked)=>{syncMillmereControls(interact,run,exit,near,blocked);return [interact.disabled,run.disabled,exit.disabled];};
 assert.deepEqual(sync(null,false),[true,false,false]);
 assert.deepEqual(sync(station,false),[false,false,false]);
 assert.deepEqual(sync(station,true),[true,true,true]);
 const atLock=writes;
 for(let i=0;i<180;i++)assert.deepEqual(sync(station,true),[true,true,true]);
 assert.equal(writes,atLock);
 assert.deepEqual(sync(null,true),[true,true,true]);
 assert.equal(writes,atLock);
 assert.deepEqual(sync(null,false),[true,false,false]);
 assert.deepEqual(sync(station,false),[false,false,false]);
 assert.deepEqual(sync(station,true),[true,true,true]);
 assert.deepEqual(sync(station,false),[false,false,false]);
});

test('Millmere held touch advice remains followable at low render rates and one-second response intervals',()=>{
 const positions=[];
 for(let x=-11.5;x<=1.5;x+=.5)for(let n=-8.5;n<=8.5;n+=.5)
  if(layout.groundAt(x,n,MILLMERE_FLOOR)!==null)positions.push([x,n,MILLMERE_FLOOR]);
 assert.equal(positions.length,531);
 let reached=0,steps=0;const stalled=[];
 for(const hz of [4,10])for(const sprint of [false,true])for(const p of positions)for(const stage of [0,1]){
  const s=layout.spawnAt(p),guide=createMillmereObjectiveGuide(layout);
  const orbit=.39,eye={x:Math.sin(orbit),z:Math.cos(orbit)},look={x:0,z:0};
  let pose,route,station,marker,move={x:0,n:0},hit=false;
  const update=createMillmereHudCadence(()=>{
   pose=[s.x,s.n,s.h];route=guide(pose,stage);station=layout.nearestStation(s);
  },()=>{marker=millmereGuideStick(route,pose,station,eye,look,orbit,sprint);});
  for(let i=0;i<30*hz;i++){
   update(i*1000/hz,false,layout.nearestStation(s)?.id??null);assert(route);
   if(station?.id===route.station){assert.equal(marker,null);hit=true;break;}
   // One real-time second of held, pixel-rounded advice. This is a
   // controlled physics test, not an actual browser or emulator input pass.
   if(i%hz===0){
    assert(marker);
    const x=Number((marker.x*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const n=Number((marker.n*MILLMERE_STICK_RADIUS).toFixed(2))/MILLMERE_STICK_RADIUS;
    const mag=Math.max(1,Math.hypot(x,n));
    move=settlementCameraInput(x/mag,n/mag,sprint,eye,look,orbit);
   }
   stepMillmere(s,move,hubFrameSeconds(1000/hz),layout);steps++;
   assert.equal(layout.groundAt(s.x,s.n,s.h),MILLMERE_FLOOR);
  }
  if(hit)reached++;else stalled.push({p,stage,hz,sprint});
 }
 assert.equal(reached,4248,'Stalled approaches: '+stalled.length+'; first '+JSON.stringify(stalled[0]));
 assert(steps>10000);
});
