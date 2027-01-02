import test from 'node:test';import assert from 'node:assert/strict';
import {mapTransform,pinchMap,waypointAt,waypointDistance} from '../public/blackroot/burrow-district-map.mjs';
import {STATIONS,groundAt,spawnAt,stepHub} from '../public/blackroot/hub-layout.mjs';
test('metric map inverse is stable across zoom, pan and portrait/landscape',()=>{for(const [w,h] of [[320,450],[800,320]])for(const zoom of [1,2.5,6]){const t=mapTransform(w,h,zoom,[20,-13]);for(const p of [[0,0],[270,0],[-120,-165]]){const q=t.toWorld(t.toPixel(p));assert.ok(Math.hypot(p[0]-q[0],p[1]-q[1])<1e-9);}}});
test('each public station resolves at an actual traversable elevation',()=>{for(const st of STATIONS){const p=waypointAt(...st.at);assert.ok(p,st.id);assert.equal(groundAt(...p),p[2]);}});
test('custom waypoint off-path in market stays exact, no snapping',()=>{assert.deepEqual(waypointAt(12,-12,0),[12,-12,0]);});
test('fountain, stall, water and outside world do not become waypoints',()=>{for(const p of [[0,0],[-29,20],[170,-40],[400,0]])assert.equal(waypointAt(...p),null);});
test('waypoint elevation and distance are measured in metres',()=>{assert.equal(waypointDistance({x:0,n:0,h:0},[3,4,12]),13);const p=waypointAt(0,135,12);assert.ok(p);assert.equal(p[2],12);});
test('waypoint query does not mutate locomotion or grant new access',()=>{const s=spawnAt();const before=structuredClone(s);waypointAt(12,-12);assert.deepEqual(s,before);stepHub(s,{x:1,n:0},.1);assert.ok(s.x>0);});

test('pinch maintains focal world coordinate during zoom and translation',()=>{for(const [w,h] of [[320,450],[800,320]]){const from=[w*.43,h*.58],to=[w*.55,h*.45],center=[20,-13];const anchor=mapTransform(w,h,2,center).toWorld(from);const v=pinchMap(w,h,2,center,from,to,1.8);assert.equal(v.zoom,3.6);const result=mapTransform(w,h,v.zoom,v.center).toWorld(to);assert.ok(Math.hypot(anchor[0]-result[0],anchor[1]-result[1])<1e-9);}});
test('pinch clamps zoom and camera limits without snapping pins',()=>{assert.equal(pinchMap(320,450,5,[0,0],[160,225],[160,225],4).zoom,6);assert.equal(pinchMap(320,450,2,[0,0],[160,225],[160,225],.1).zoom,1);assert.deepEqual(pinchMap(320,450,1,[0,0],[160,225],[10000,-10000],1).center,[-300,-220]);});

import {districtLabelLayout,districtScale} from '../public/blackroot/burrow-district-map.mjs';
import {CANON} from '../public/blackroot/hub-layout.mjs';
test('district labels respect viewport, markers, compass and scale across measured panning and zoom',()=>{
 const measure=text=>text.length*7;
 const separate=(a,b)=>a[2]+3<=b[0]||b[2]+3<=a[0]||a[3]+3<=b[1]||b[3]+3<=a[1];
 let checked=0;
 for(const [w,h] of [[296,400],[456,650],[776,190],[240,180]])for(const zoom of [1,1.5,3,6])for(const center of [[0,0],[282,0],[0,135],[-185,18],[300,-220]]){
  const t=mapTransform(w,h,zoom,center),player=[10,0],waypoint=[0,135,12],selected='garden';
  const labels=districtLabelLayout(w,h,zoom,t.toPixel,measure,{player,waypoint,selected});
  const scale=districtScale(t.k,w);
  assert.equal(scale.pixels,scale.metres*t.k);assert(scale.pixels<=Math.min(100,w*.32)+1e-9);
  const bounds=[[3,2,34,22],[3,h-36,Math.max(44,scale.pixels+13),h-7]];
  for(const pin of [player,waypoint]){const [x,y]=t.toPixel(pin);bounds.push([x-11,y-12,x+11,y+12]);}
  for(const label of labels){
   const [x0,y0,x1,y1]=label.bounds;
   assert(x0>=4&&y0>=4&&x1<=w-4&&y1<=h-4);
   assert(bounds.every(b=>separate(label.bounds,b)),label.id);
   assert.deepEqual(label.anchor,t.toPixel(CANON.landmarks.find(l=>l.id===label.id).at));
   bounds.push(label.bounds);checked++;
  }
  assert.deepEqual(labels,districtLabelLayout(w,h,zoom,t.toPixel,measure,{player,waypoint,selected}));
 }
 assert(checked>100);
});
test('overview and selected station remain legible even when projected landmarks collide',()=>{
 const t=mapTransform(296,400,1),measure=text=>text.length*7;
 const normal=districtLabelLayout(296,400,1,t.toPixel,measure,{player:[10,0]});
 assert(normal.some(l=>l.id==='BRW-01'));assert(normal.some(l=>l.id==='BRW-14'));assert(normal.length>=5);
 for(const [selected,id] of Object.entries({market:'BRW-01',workshop:'BRW-07',records:'BRW-09',training:'BRW-08',care:'BRW-11',tables:'BRW-02',garden:'BRW-04',store:'BRW-10',makers:'BRW-16',arrival:'BRW-13',gate:'BRW-14'})){
  const st=STATIONS.find(s=>s.id===selected),options={player:[10,0],waypoint:st.at,selected};
  const before=structuredClone(options),labels=districtLabelLayout(296,400,1,t.toPixel,measure,options);
  assert.equal(labels[0]?.id,id);assert.equal(labels[0]?.selected,true);assert.deepEqual(options,before);
 }
});

import {mountDistrictMap,districtRasterSize} from '../public/blackroot/burrow-district-map.mjs';

// Execute the actual mounted map with a recording canvas and controlled
// pointer-capture/lifecycle I/O. These are not browser or Android input proof.
function mountedMap(dpr=2,canvasOps={},useFrames=false){
 const nodes=[],transforms=[],released=[],failCapture=new Set(),captures=new Set();
 let doc;
 const ctx=new Proxy(canvasOps, {get(o,k){if(k in o)return o[k];if(k==='measureText')return s=>({width:s.length*7});if(k==='setTransform')return (...a)=>transforms.push(a);return ()=>{};}});
 const eventTarget=()=>({handlers:new Map(),addEventListener(n,f){this.handlers.set(n,f);},emit(n,e={}){return this.handlers.get(n)?.(e);}});
 const win=Object.assign(eventTarget(),{devicePixelRatio:dpr,__madgerNativeActive:true});
 const frames=new Map(),retired=[],flushFrames=()=>{for(const [id,fn] of [...frames]){frames.delete(id);fn(100);}};
 let frameId=0;
 if(useFrames){
  win.requestAnimationFrame=fn=>{const id=frameId++;frames.set(id,fn);return id;};
  win.cancelAnimationFrame=id=>{if(frames.has(id))retired.push(frames.get(id));frames.delete(id);};
 }
 const element=tag=>{
  const e=Object.assign(eventTarget(),{tag,ownerDocument:doc,style:{},children:[],clientWidth:320,clientHeight:450,clientLeft:1,clientTop:1,width:300,height:150,
   append(...items){this.children.push(...items);},setAttribute(){},focus(){doc.activeElement=this;},remove(){this.removed=true;},
   rect:{left:10,top:20},getBoundingClientRect(){return this.rect;},getContext(){return ctx;},
   setPointerCapture(id){if(failCapture.has(id))throw Error('expired capture');captures.add(id);},
   hasPointerCapture:id=>captures.has(id),releasePointerCapture(id){captures.delete(id);released.push(id);this.emit('lostpointercapture',{pointerId:id,isTrusted:true});}
  });nodes.push(e);return e;
 };
 doc=Object.assign(eventTarget(),{hidden:false,defaultView:win,createElement:element});
 const root=element('root'),state=spawnAt(),before=structuredClone(state);
 let opened=0,closed=0;
 const map=mountDistrictMap(root,()=>state,()=>opened++,()=>closed++,(t,n,f,o)=>t.addEventListener(n,f,o));
 const canvas=nodes.find(e=>e.tag==='canvas');
 const send=(type,id,p,extra={})=>canvas.emit(type,{isTrusted:true,pointerType:'touch',button:0,buttons:1,pointerId:id,clientX:p[0]+11,clientY:p[1]+21,...extra});
 const tap=(p,id=1)=>{send('pointerdown',id,p);send('pointerup',id,p);};
 const checkPin=(p)=>{const actual=map.getWaypoint();assert(actual);assert(Math.hypot(actual[0]-p[0],actual[1]-p[1],actual[2]-p[2])<1e-8);assert.deepEqual(state,before);};
 return {map,canvas,win,doc,nodes,captures,released,failCapture,transforms,send,tap,checkPin,frames,retired,flushFrames,counts:()=>[opened,closed]};
}
test('mounted district map renders high-DPI without changing touch-to-world coordinates',()=>{
 for(const dpr of [1,1.25,2,3]){
  const f=mountedMap(dpr);f.map.open();
  const [w,h]=districtRasterSize(320,450,dpr);
  assert.deepEqual([f.canvas.width,f.canvas.height],[w,h]);
  assert.deepEqual(f.transforms.at(-1),[w/320,0,0,h/450,0,0]);
  f.tap(mapTransform(320,450).toPixel([12,-12]));f.checkPin([12,-12,0]);
  assert.equal(f.captures.size,0);
  // Two-finger zoom remains centred on the CSS midpoint even on Retina.
  f.send('pointerdown',2,[120,225]);f.send('pointerdown',3,[200,225]);
  f.send('pointermove',2,[80,225]);f.send('pointermove',3,[240,225]);
  f.send('pointerup',2,[80,225]);f.send('pointerup',3,[240,225]);
  f.checkPin([12,-12,0]);assert.equal(f.captures.size,0);
  f.tap(mapTransform(320,450,2).toPixel([-12,-12]));f.checkPin([-12,-12,0]);
  f.map.close();assert.deepEqual(f.counts(),[1,1]);
 }
 const [w,h]=districtRasterSize(1600,1000,4);assert(w*h<=1200000);
});
test('district contacts fail closed on capture failure, foreign input and lifecycle boundaries',()=>{
 const f=mountedMap();f.map.open();const p=mapTransform(320,450).toPixel([12,-12]);
 f.failCapture.add(1);f.tap(p);assert.equal(f.map.getWaypoint(),null);
 f.failCapture.delete(1);f.send('pointerdown',1,p,{isTrusted:false});f.send('pointerup',1,p);assert.equal(f.map.getWaypoint(),null);
 for(const boundary of ['blur','pagehide','visibilitychange','native','resize','close']){
  f.send('pointerdown',1,p);assert.equal(f.captures.size,1);
  if(boundary==='visibilitychange'){f.doc.hidden=true;f.doc.emit('visibilitychange');f.doc.hidden=false;}
  else if(boundary==='native'){f.win.__madgerNativeActive=false;f.win.emit('madger-native-lifecycle',{detail:{active:false}});f.tap(p,8);assert.equal(f.captures.size,0);f.win.__madgerNativeActive=true;f.win.emit('madger-native-lifecycle',{detail:{active:true}});}
  else if(boundary==='resize'){f.canvas.clientWidth=321;f.map.render();f.canvas.clientWidth=320;f.map.render();}
  else if(boundary==='close'){f.map.close();f.map.open();}
  else {f.win.emit(boundary);f.win.emit(boundary==='blur'?'focus':'pageshow');}
  assert.equal(f.captures.size,0,boundary);f.send('pointerup',1,p);assert.equal(f.map.getWaypoint(),null,boundary);
 }
 f.tap(p);f.checkPin([12,-12,0]);
});
test('third finger, cancellation, lost capture and retired map cannot create waypoint taps',()=>{
 const f=mountedMap();f.map.open();const p=mapTransform(320,450).toPixel([12,-12]);
 f.send('pointerdown',1,p);f.send('pointerdown',2,[220,200]);f.send('pointerdown',3,[240,200]);
 assert.equal(f.captures.size,2);
 f.send('pointerup',3,p);f.send('pointercancel',2,p);f.send('pointerup',1,p);
 assert.equal(f.captures.size,0);assert.equal(f.map.getWaypoint(),null);
 f.send('pointerdown',1,p);f.send('lostpointercapture',1,p);f.send('pointerup',1,p);assert.equal(f.map.getWaypoint(),null);
 f.send('pointerdown',1,p);f.map.dispose();assert.equal(f.captures.size,0);f.send('pointerup',1,p);assert.equal(f.map.getWaypoint(),null);
});

import {districtStructurePlan} from '../public/blackroot/burrow-district-map.mjs';
import {buildingShellPlan,hearthShellPlan,gardenTerracePlan} from '../public/blackroot/burrow-architecture.mjs';
test('district cartography uses exact authored shells instead of solid landmark envelopes',()=>{
 const {outlines,structures}=districtStructurePlan(),by=id=>structures.filter(p=>p.id===id);
 const contains=(b,x,n)=>Math.abs(x-b.x)<b.width/2&&Math.abs(n-b.n)<b.depth/2;
 for(const id of ['BRW-07','BRW-10','BRW-11']){
  const l=CANON.landmarks.find(p=>p.id===id),p=buildingShellPlan(l),b=by(id);
  assert.deepEqual(b,[{id,kind:'solid',...p}]);
  const st=STATIONS.find(s=>({workshop:'BRW-07',store:'BRW-10',care:'BRW-11'})[s.id]===id);
  assert.equal(contains(b[0],...st.at),false);
  assert(groundAt(...st.at)!==null);
  assert(outlines.some(a=>a.id===id));
 }
 const hearth=CANON.landmarks.find(p=>p.id==='BRW-03');
 assert.deepEqual(by('BRW-03').map(({x,n,width,depth})=>({x,n,width,depth})),hearthShellPlan(hearth).map(({x,n,width,depth})=>({x,n,width,depth})));
 const garden=CANON.landmarks.find(p=>p.id==='BRW-04');
 assert.deepEqual(by('BRW-04').map(({x,n,width,depth})=>({x,n,width,depth})),gardenTerracePlan(...garden.at).map(({x,n,width,depth})=>({x,n,width,depth})));
 assert.equal(by('BRW-04').some(b=>contains(b,0,135)),false);
 assert(by('BRW-02').some(b=>b.kind==='canopy'));assert(!by('BRW-02').some(b=>b.kind==='solid'));
 assert(by('BRW-14').length>=2);assert(!by('BRW-14').some(b=>contains(b,288,0)));
 assert.deepEqual(districtStructurePlan(),{outlines,structures});
});

// An opaque map remains open over suspension, but queued controls cannot change
// its camera, waypoint or modal state until every foreground gate is restored.
test('map controls and fresh contacts reject suspended or unfocused input',()=>{
 const f=mountedMap();f.map.open();const point=mapTransform(320,450).toPixel([12,-12]),other=mapTransform(320,450).toPixel([-12,-12]);
 const control=label=>f.nodes.find(e=>e.tag==='button'&&e.textContent===label);
 const panel=f.nodes.find(e=>e.tag==='section'),select=f.nodes.find(e=>e.tag==='select');
 f.tap(point);f.checkPin([12,-12,0]);
 const blocked=()=>{
  const draws=f.transforms.length;
  for(const label of ['+','−','Center player','Clear pin','Return to world'])control(label).emit('click',{isTrusted:true});
  select.value='garden';select.emit('change',{isTrusted:true});
  f.tap(other,7);f.canvas.emit('wheel',{isTrusted:true,cancelable:true,deltaY:-10,preventDefault(){throw Error('inactive wheel consumed');}});
  panel.emit('keydown',{key:'Escape',stopPropagation(){},preventDefault(){throw Error('inactive Escape consumed');}});
  assert.equal(f.transforms.length,draws);assert.equal(f.map.isOpen(),true);f.checkPin([12,-12,0]);
 };
 f.win.emit('blur');blocked();f.win.emit('pagehide');f.win.emit('focus');blocked();f.win.emit('pageshow');
 f.doc.hidden=true;f.doc.emit('visibilitychange');blocked();f.doc.hidden=false;f.doc.emit('visibilitychange');
 f.win.emit('madger-native-lifecycle',{detail:{active:false}});blocked();f.win.emit('madger-native-lifecycle',{detail:{active:true}});
 f.tap(other,8);f.checkPin([-12,-12,0]);control('Clear pin').emit('click',{isTrusted:true});assert.equal(f.map.getWaypoint(),null);
 control('Return to world').emit('click',{isTrusted:true});assert.deepEqual(f.counts(),[1,1]);
});

test('terrain plate is lazy, north-up and anchored in metres across zoom and reopening',()=>{
 const plates=[],draws=[];
 const f=mountedMap(2,{
  createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
  putImageData:im=>plates.push(im),drawImage:(...args)=>draws.push(args),
 });
 assert.equal(plates.length,0);f.map.open();
 assert.equal(plates.length,1);assert.equal(draws.length,1);
 const plate=plates[0],source=draws[0][0];
 assert.deepEqual([plate.width,plate.height],[180,132]);
 const checkBounds=zoom=>{
  const [image,x,y,width,height]=draws.at(-1),t=mapTransform(320,450,zoom);
  assert.equal(image,source);
  assert.deepEqual([x,y],t.toPixel([-300,220]));
  assert.equal(width,600*t.k);assert.equal(height,440*t.k);
 };
 checkBounds(1);
 // The northern channel crosses x=0 at n=62. The reflected southern
 // coordinate is dry, and a flipped plate would colour it as a bank.
 function sample(x,n){
  const u=Math.floor((x+300)/600*plate.width),v=Math.floor((220-n)/440*plate.height);
  const offset=4*(v*plate.width+u);
  return plate.data.slice(offset,offset+4);
 }
 const wet=sample(0,62),dry=sample(0,-62);
 assert.equal(wet[3],255);assert.equal(dry[3],255);
 assert(wet[2]>wet[0]);assert(dry[0]>dry[2]);
 assert(wet[2]>dry[2]+15);
 f.nodes.find(e=>e.textContent==='+').emit('click',{isTrusted:true});
 checkBounds(1.5);
 f.tap(mapTransform(320,450,1.5).toPixel([12,-12]));f.checkPin([12,-12,0]);
 f.map.close();f.map.open();checkBounds(1.5);f.checkPin([12,-12,0]);
 assert.equal(plates.length,1);
 assert.equal(f.nodes.filter(e=>e.tag==='canvas').length,2);
 f.map.dispose();
});

import {hubWaypointRoute,hubObjectiveRoute} from '../public/blackroot/hub-navigation.mjs';
import {hubNavigationSegment} from '../public/blackroot/hub-layout.mjs';
function assertWalk(route,start,goal){
 assert(route,'expected a measured public route');
 assert.deepEqual(route.points[0],[start.x,start.n,start.h]);
 assert.deepEqual(route.points.at(-1),goal);
 let length=0;
 for(let i=1;i<route.points.length;i++){
  const a=route.points[i-1],b=route.points[i];
  assert(hubNavigationSegment(a,b),'waypoint route crosses unavailable ground');
  length+=Math.hypot(b[0]-a[0],b[1]-a[1]);
 }
 assert(Math.abs(length-route.distance)<1e-7);
}
test('arbitrary waypoint routing retains exact endpoints and measured crossings',()=>{
 const start=spawnAt(),before=structuredClone(start);
 for(const target of [[12,-12,0],[-12,-12,0],[0,135,12],...STATIONS.map(s=>s.at)]){
  const goal=waypointAt(...target);assert(goal);
  assertWalk(hubWaypointRoute(start,goal),start,goal);
 }
 assert.deepEqual(start,before);
});
test('custom paths cannot create a fountain shortcut, wrong floor or external access',()=>{
 const start=spawnAt([0,-9,0]),goal=waypointAt(0,9,0);
 assert(goal);const route=hubWaypointRoute(start,goal);assertWalk(route,start,goal);assert(route.distance>18);
 for(const pin of [[0,0,0],[-29,20,0],[400,0,0],[12,-12,12],[NaN,1,0],null])assert.equal(hubWaypointRoute(start,pin),null);
 assert.equal(hubWaypointRoute({x:400,n:0,h:0},goal),null);
 assert.deepEqual(hubWaypointRoute(start,[0,-9,0]),{points:[[0,-9,0]],distance:0});
});
test('custom pin searches cannot mutate existing objective fields',()=>{
 const start=spawnAt(),baseline=hubObjectiveRoute(start,'market'),pin=waypointAt(0,135,12);
 const one=hubWaypointRoute(start,pin),two=hubWaypointRoute(start,pin);
 assert.deepEqual(one,two);one.points[0][0]=999;
 assert.deepEqual(hubWaypointRoute(start,pin),two);assert.deepEqual(hubObjectiveRoute(start,'market'),baseline);
});
test('mounted district map reports a surveyed walk without moving the actor',()=>{
 const f=mountedMap();f.map.open();f.tap(mapTransform(320,450).toPixel([0,135]));f.checkPin([0,135,12]);
 const status=f.nodes.find(e=>e.tag==='div'&&e.textContent.includes('advisory walk'));
 assert(status);assert(/\d+ m advisory walk along surveyed paths/.test(status.textContent));
 f.nodes.find(e=>e.textContent==='+').emit('click',{isTrusted:true});f.checkPin([0,135,12]);
 assert(status.textContent.includes('advisory walk'));
 f.nodes.find(e=>e.textContent==='Clear pin').emit('click',{isTrusted:true});assert.equal(f.map.getWaypoint(),null);
 assert(!status.textContent.includes('advisory walk'));
});

import {createHubWaypointPlanner,createHubWaypointTracker} from '../public/blackroot/hub-navigation.mjs';
test('mount-local custom destination fields match fresh routes after movement and pin replacement',()=>{
 const plan=createHubWaypointPlanner(),other=createHubWaypointPlanner();
 const goals=[[0,135,12],[12,-12,0],[-12,-12,0]];
 const poses=[spawnAt(),spawnAt([0,-9,0]),spawnAt([12,-12,0]),...STATIONS.map(s=>spawnAt(s.at))];
 for(const goal of [...goals,goals[0],null,goals[1]])for(const state of poses){
  const before=structuredClone(state);
  const route=plan(state,goal);
  assert.deepEqual(route,hubWaypointRoute(state,goal));
  assert.deepEqual(other(state,goal),route);
  if(route){assertWalk(route,state,goal);route.points[0][0]=999;assert.notEqual(plan(state,goal).points[0][0],999);}
  assert.deepEqual(state,before);
 }
});
test('in-world custom guidance refreshes on movement cadence, immediate pin changes and clearing',()=>{
 let calls=0;
 const tracker=createHubWaypointTracker((s,p)=>{calls++;return hubWaypointRoute(s,p);});
 const state=spawnAt([0,-9,0]),pin=[0,9,0],before=structuredClone(state);
 const first=tracker(state,pin,0);
 assertWalk(first.route,state,pin);assert(first.next);assert(first.text.includes('Follow cyan ring'));
 for(let now=1;now<150;now++)assert.equal(tracker(state,pin,now),first);
 assert.equal(calls,1);
 const moved=spawnAt([.5,-9,0]);
 assert.equal(tracker(moved,pin,149),first);
 const updated=tracker(moved,pin,150);assert.notEqual(updated,first);assertWalk(updated.route,moved,pin);
 const direct=[.5,-8,0],directGuide=tracker(moved,direct,151);
 assert.equal(directGuide.next,null);assert(directGuide.text.includes('Gold destination'));
 const arrived=tracker(spawnAt(direct),direct,152);
 assert.equal(arrived.arrived,true);assert.equal(arrived.next,null);assert.equal(arrived.text,'Custom pin reached');
 assert.equal(tracker(moved,direct,153).arrived,false);
 assert.equal(tracker(moved,null,154),null);
 assert.equal(tracker(moved,null,155),null);
 assert.equal(tracker(moved,[0,0,0],156).route,null);
 assert.deepEqual(state,before);
});

test('a rejected arbitrary map tap retains the selected landmark and its exact pin',()=>{
 const f=mountedMap();f.map.open();
 const select=f.nodes.find(e=>e.tag==='select');
 select.value='garden';select.emit('change',{isTrusted:true});
 f.checkPin([0,135,12]);assert.equal(select.value,'garden');
 const t=mapTransform(320,450);
 f.tap(t.toPixel([0,0]));f.checkPin([0,135,12]);assert.equal(select.value,'garden');
 f.tap(t.toPixel([12,-12]));f.checkPin([12,-12,0]);assert.equal(select.value,'');
 f.nodes.find(e=>e.textContent==='Clear pin').emit('click',{isTrusted:true});
 assert.equal(f.map.getWaypoint(),null);assert.equal(select.value,'');
});

test('high-rate map pan and pinch draw once per display frame and flush the final camera before a tap',()=>{
 const f=mountedMap(2,{},true);f.map.open();const initial=f.transforms.length;
 f.tap(mapTransform(320,450).toPixel([12,-12]));f.checkPin([12,-12,0]);
 const before=f.transforms.length,origin=[160,225],k=mapTransform(320,450).k;
 f.send('pointerdown',1,origin);
 for(let i=1;i<=100;i++)f.send('pointermove',1,[origin[0]+i*.3,origin[1]-i*.2]);
 assert.equal(f.frames.size,1);assert.equal(f.transforms.length,before);
 f.flushFrames();assert.equal(f.transforms.length,before+1);assert.equal(f.frames.size,0);
 f.send('pointermove',1,[192,205]);assert.equal(f.frames.size,1);
 f.send('pointerup',1,[192,205]);assert.equal(f.frames.size,0);assert.equal(f.transforms.length,before+2);
 const center=[-32/k,-20/k];
 f.tap(mapTransform(320,450,1,center).toPixel([-12,-12]));f.checkPin([-12,-12,0]);
 const prior=f.transforms.length;
 f.send('pointerdown',2,[120,225]);f.send('pointerdown',3,[200,225]);
 for(let i=1;i<=40;i++){f.send('pointermove',2,[120-i,225]);f.send('pointermove',3,[200+i,225]);}
 assert.equal(f.frames.size,1);assert.equal(f.transforms.length,prior);
 f.send('pointerup',2,[80,225]);f.send('pointerup',3,[240,225]);
 assert.equal(f.frames.size,0);assert.equal(f.transforms.length,prior+1);f.checkPin([-12,-12,0]);
 f.tap(mapTransform(320,450,2,center).toPixel([12,-12]));f.checkPin([12,-12,0]);
 assert(f.transforms.length>initial);
});
test('queued map paints cannot survive suspension, resize, close or disposal and never synthesize pins',()=>{
 const f=mountedMap(2,{},true);f.map.open();
 const origin=[160,225],move=[180,225];
 const start=()=>{f.send('pointerdown',1,origin);f.send('pointermove',1,move);assert.equal(f.frames.size,1);};
 start();let count=f.transforms.length;
 f.win.emit('blur');assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);
 f.retired.at(-1)(100);assert.equal(f.transforms.length,count);
 f.send('pointerup',1,move);assert.equal(f.map.getWaypoint(),null);
 f.win.emit('focus');assert.equal(f.transforms.length,++count);
 start();f.canvas.clientWidth=321;f.send('pointerup',1,move);
 assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);assert.equal(f.map.getWaypoint(),null);
 assert.equal(f.transforms.length,++count);f.retired.at(-1)(100);assert.equal(f.transforms.length,count);
 start();f.map.close();assert.equal(f.frames.size,0);f.retired.at(-1)(100);assert.equal(f.transforms.length,count);
 f.map.open();assert.equal(f.transforms.length,++count);start();f.map.dispose();
 assert.equal(f.frames.size,0);f.retired.at(-1)(100);assert.equal(f.transforms.length,count);
 assert.equal(f.map.getWaypoint(),null);
});

test('final trusted pointerup motion pans even when the browser coalesces the last move',()=>{
 for(const withMove of [false,true]){
  const f=mountedMap(2,{},true);f.map.open();
  const origin=[160,225],end=[190,205],k=mapTransform(320,450).k;
  f.send('pointerdown',1,origin);
  if(withMove)f.send('pointermove',1,[180,215]);
  const before=f.transforms.length;
  f.send('pointerup',1,end);
  assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);
  assert.equal(f.transforms.length,before+1);assert.equal(f.map.getWaypoint(),null);
  f.tap(mapTransform(320,450,1,[-30/k,-20/k]).toPixel([-12,-12]));f.checkPin([-12,-12,0]);
 }
});
test('pinch consumes the final release coordinate but cancellation retains only the last accepted move',()=>{
 for(const ending of ['pointerup','pointercancel']){
  const f=mountedMap(2,{},true);f.map.open();
  f.send('pointerdown',1,[120,225]);f.send('pointerdown',2,[200,225]);
  f.send('pointermove',2,[220,225]);
  f.send(ending,2,[240,225]);f.send('pointerup',1,[120,225]);
  assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);assert.equal(f.map.getWaypoint(),null);
  const v=ending==='pointerup'?pinchMap(320,450,1,[0,0],[160,225],[180,225],1.5):pinchMap(320,450,1,[0,0],[160,225],[170,225],1.25);
  f.tap(mapTransform(320,450,v.zoom,v.center).toPixel([12,-12]));f.checkPin([12,-12,0]);
 }
});

test('lifting either pinch finger hands off continuous pan without an accidental waypoint',()=>{
 for(const released of [1,2])for(const deferred of [false,true]){
  const f=mountedMap(2,{},deferred);f.map.open();
  f.tap(mapTransform(320,450).toPixel([12,-12]),9);f.checkPin([12,-12,0]);
  f.send('pointerdown',1,[120,225]);f.send('pointerdown',2,[200,225]);
  f.send('pointermove',1,[80,225]);f.send('pointermove',2,[240,225]);
  const remain=3-released,start=remain===1?[80,225]:[240,225];
  f.send('pointerup',released,released===1?[80,225]:[240,225]);
  assert.deepEqual([...f.captures],[remain]);f.checkPin([12,-12,0]);
  const before=f.transforms.length;
  f.send('pointermove',remain,[start[0]+12,start[1]-9]);
  if(deferred){assert.equal(f.frames.size,1);assert.equal(f.transforms.length,before);}
  else assert.equal(f.transforms.length,before+1);
  f.send('pointerup',remain,[start[0]+20,start[1]-15]);
  assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);f.checkPin([12,-12,0]);
  const k=mapTransform(320,450,2).k;
  f.tap(mapTransform(320,450,2,[-20/k,-15/k]).toPixel([-12,-12]),9);f.checkPin([-12,-12,0]);
 }
});
test('a cancelled or lost pinch retires both contacts and consumes no late input',()=>{
 for(const ending of ['pointercancel','lostpointercapture']){
  const f=mountedMap(2,{},true);f.map.open();f.tap(mapTransform(320,450).toPixel([12,-12]),9);
  f.send('pointerdown',1,[120,225]);f.send('pointerdown',2,[200,225]);f.send('pointermove',2,[220,225]);
  f.send(ending,2,[240,225]);assert.equal(f.captures.size,0);assert.equal(f.frames.size,0);
  const draws=f.transforms.length;
  f.send('pointermove',1,[160,250]);f.send('pointerup',1,[170,260]);
  assert.equal(f.transforms.length,draws);f.checkPin([12,-12,0]);
  const v=pinchMap(320,450,1,[0,0],[160,225],[170,225],1.25);
  f.tap(mapTransform(320,450,v.zoom,v.center).toPixel([-12,-12]),9);f.checkPin([-12,-12,0]);
 }
});
test('discrete camera changes retire an active drag without stale pan or tap',()=>{
 for(const action of ['zoom','center','wheel','keyboard']){
  const f=mountedMap(2,{},true);f.map.open();f.tap(mapTransform(320,450).toPixel([12,-12]),9);
  f.send('pointerdown',1,[160,225]);f.send('pointermove',1,[180,225]);
  assert.equal(f.frames.size,1);
  if(action==='zoom'||action==='center')f.nodes.find(e=>e.textContent===(action==='zoom'?'+':'Center player')).emit('click',{isTrusted:true});
  else if(action==='wheel')f.canvas.emit('wheel',{isTrusted:true,cancelable:true,deltaY:-10,preventDefault(){}});
  else f.nodes.find(e=>e.tag==='section').emit('keydown',{key:'ArrowRight',target:f.canvas,preventDefault(){},stopPropagation(){}});
  assert.equal(f.captures.size,0);assert.equal(f.frames.size,0);
  const draws=f.transforms.length;
  f.send('pointermove',1,[190,240]);f.send('pointerup',1,[190,240]);
  assert.equal(f.transforms.length,draws);f.checkPin([12,-12,0]);
 }
});

test('metric scale stays within its intended width on deeply zoomed tablet and desktop maps',()=>{
 for(const [w,h] of [[296,400],[776,190],[1600,1000],[1920,1080],[3840,2160]])for(const zoom of [1,1.5,3,6]){
  const {k}=mapTransform(w,h,zoom),scale=districtScale(k,w);
  assert.equal(scale.pixels,scale.metres*k);
  assert(scale.pixels<=Math.min(100,w*.32)+1e-9,`${w}x${h} at ${zoom}`);
 }
});
test('the map reticle reserves label space across surveyed camera centers',()=>{
 let checked=0;
 for(const [w,h] of [[296,400],[776,190],[456,650]])for(const zoom of [1,1.5,3,6])for(const center of CANON.landmarks.map(l=>l.at.slice(0,2))){
  const t=mapTransform(w,h,zoom,center),measure=text=>text.length*7;
  const labels=districtLabelLayout(w,h,zoom,t.toPixel,measure,{player:[10,0],waypoint:[12,-12,0],aim:true});
  for(const {bounds:[l,top,r,b]} of labels){
   assert(r+3<=w/2-13||l>=w/2+16||b+3<=h/2-13||top>=h/2+16);
   checked++;
  }
 }
 assert(checked>100);
});
test('explicit center waypoint uses the live panned camera, retires contacts and keeps locomotion unchanged',()=>{
 const f=mountedMap(2,{},true);f.map.open();
 const pinButton=f.nodes.find(e=>e.textContent==='Pin center');assert(pinButton);
 const select=f.nodes.find(e=>e.tag==='select');select.value='garden';select.emit('change',{isTrusted:true});f.checkPin([0,135,12]);
 // The initial fountain is not accessible, so the selected landmark survives.
 pinButton.emit('click',{isTrusted:true});f.checkPin([0,135,12]);assert.equal(select.value,'garden');
 f.nodes.find(e=>e.textContent==='+').emit('click',{isTrusted:true});
 const k=mapTransform(320,450,1.5).k;
 f.send('pointerdown',1,[160,225]);f.send('pointermove',1,[160-12*k,225-12*k]);
 assert.equal(f.frames.size,1);
 pinButton.emit('click',{isTrusted:true});f.checkPin([12,-12,0]);assert.equal(select.value,'');
 assert.equal(f.frames.size,0);assert.equal(f.captures.size,0);
 f.send('pointerup',1,[180,240]);f.checkPin([12,-12,0]);
 f.win.emit('madger-native-lifecycle',{detail:{active:false}});
 f.nodes.find(e=>e.textContent==='Center player').emit('click',{isTrusted:true});pinButton.emit('click',{isTrusted:true});f.checkPin([12,-12,0]);
});
test('keyboard map aiming can select a public point at one-metre precision without an accidental tap',()=>{
 const f=mountedMap(2,{},true);f.map.open();const panel=f.nodes.find(e=>e.tag==='section');
 const key=(key,extra={})=>panel.emit('keydown',{key,target:f.canvas,isTrusted:true,preventDefault(){},stopPropagation(){},...extra});
 f.nodes.find(e=>e.textContent==='Center player').emit('click',{isTrusted:true});
 key('ArrowRight',{shiftKey:true});key('ArrowRight',{shiftKey:true});key('ArrowDown',{shiftKey:true});
 assert.equal(f.map.getWaypoint(),null);
 key('Enter',{isTrusted:false});assert.equal(f.map.getWaypoint(),null);
 key('Enter',{repeat:true});assert.equal(f.map.getWaypoint(),null);
 key('Enter');f.checkPin([2,-10,0]);
 key('ArrowLeft',{shiftKey:true});key(' ');f.checkPin([1,-10,0]);
});


// Preserve previously accepted elevation decisions while filling real gaps
// between measured node heights. All new pins use the same actor clearance.
function priorSlopePin(x,n,preferredHeight=0){
 for(const h of [preferredHeight,0,6,12,18,...Object.values(CANON.nodes).map(p=>p[2])].sort((a,b)=>Math.abs(a-preferredHeight)-Math.abs(b-preferredHeight))){
  const y=groundAt(x,n,h);if(y!==null)return [x,n,y];
 }
 return null;
}
test('public slopes accept exact pins from different elevations',()=>{
 let checked=0,recovered=0;
 for(const e of CANON.routes){const a=CANON.nodes[e.a],b=CANON.nodes[e.b];if(a[2]===b[2])continue;
  const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);if(!len)continue;
  for(let j=0;j<=100;j++){const t=j/100,h=a[2]+(b[2]-a[2])*t;
   for(const fraction of [-.8,0,.8]){const offset=(e.width/2-.37)*fraction;
    const x=a[0]+dx*t-dn/len*offset,n=a[1]+dn*t+dx/len*offset;
    if(groundAt(x,n,h)===null)continue;
    for(const preferred of [0,6,12,18]){
     const pin=waypointAt(x,n,preferred);assert(pin,JSON.stringify({e,x,n,h,preferred}));
     assert.equal(pin[0],x);assert.equal(pin[1],n);assert.equal(groundAt(...pin),pin[2]);
     const old=priorSlopePin(x,n,preferred);if(old)assert.deepEqual(pin,old);else recovered++;checked++;
    }
   }
  }
 }
 assert(checked>1000);assert(recovered>100);
});
test('district pin grid retains existing pins and collision checks every new pin',()=>{
 let added=0;
 for(let x=-300;x<=300;x+=3)for(let n=-220;n<=220;n+=3){
  const old=priorSlopePin(x,n,0),pin=waypointAt(x,n,0);
  if(old)assert.deepEqual(pin,old);else if(pin){assert.equal(pin[0],x);assert.equal(pin[1],n);assert.equal(groundAt(...pin),pin[2]);added++;}
 }
 for(const p of [[0,0],[-29,20],[170,-40],[400,0],[NaN,0],[0,Infinity]])assert.equal(waypointAt(...p),null);
 assert(added>0);
});

test('clear public courts offer a straight diagonal advisory walk with bounded collision edges',()=>{
 for(const [a,b] of [[[-40,-21,0],[-28,-9,0]],[[-40,-30,0],[-40,-12,0]],[[200,-20,0],[218,-2,0]]]){
  for(const [from,to] of [[a,b],[b,a]]){
   const state=spawnAt(from),before=structuredClone(state),route=hubWaypointRoute(state,to);
   assertWalk(route,state,to);
   assert(Math.abs(route.distance-Math.hypot(to[0]-from[0],to[1]-from[1]))<1e-7);
   for(const p of route.points)assert(Math.abs((p[0]-from[0])*(to[1]-from[1])-(p[1]-from[1])*(to[0]-from[0]))<1e-7);
   assert.deepEqual(state,before);
  }
 }
});
test('the court shortcut falls back to surveyed turns at a fountain or market obstacle',()=>{
 for(const [a,b] of [[[0,-9,0],[0,9,0]],[[-30,-25,0],[-18,-13,0]]]){
  const state=spawnAt(a),route=hubWaypointRoute(state,b);
  assertWalk(route,state,b);
  assert(route.distance>Math.hypot(b[0]-a[0],b[1]-a[1])+.1);
 }
 assert.equal(hubWaypointRoute(spawnAt([0,-9,0]),[12,-12,12]),null);
});

test('same-size district map relocation retires a tap or pinch without changing its last accepted camera',()=>{
 for(const ending of ['pointermove','pointerup','pointerdown']){
  const f=mountedMap(2,{},true);f.map.open();
  f.tap(mapTransform(320,450).toPixel([12,-12]),9);f.checkPin([12,-12,0]);
  f.send('pointerdown',1,[160,225]);
  if(ending!=='pointerdown'){f.send('pointerdown',2,[200,225]);f.send('pointermove',2,[220,225]);}
  else f.send('pointermove',1,[180,225]);
  assert.equal(f.frames.size,1);
  f.canvas.rect.left+=3;f.canvas.rect.top-=2;
  if(ending==='pointerdown')f.send(ending,2,[200,225]);
  else f.send(ending,1,[170,225]);
  assert.equal(f.captures.size,0);assert.equal(f.frames.size,0);
  const draws=f.transforms.length;
  f.send('pointermove',1,[180,225]);f.send('pointerup',1,[180,225]);f.send('pointerup',2,[240,225]);
  assert.equal(f.transforms.length,draws);f.checkPin([12,-12,0]);
  f.canvas.rect.left-=3;f.canvas.rect.top+=2;
  const v=ending==='pointerdown'?{zoom:1,center:[-20/mapTransform(320,450).k,0]}:pinchMap(320,450,1,[0,0],[180,225],[190,225],1.5);
  f.tap(mapTransform(320,450,v.zoom,v.center).toPixel([-12,-12]),9);f.checkPin([-12,-12,0]);
 }
 for(const shift of ['origin','border']){
  const f=mountedMap();f.map.open();const p=mapTransform(320,450).toPixel([12,-12]);
  f.send('pointerdown',1,p);
  if(shift==='origin')f.canvas.rect.left+=1;else f.canvas.clientLeft+=1;
  f.send('pointerup',1,p);
  assert.equal(f.map.getWaypoint(),null);assert.equal(f.captures.size,0);
  if(shift==='origin')f.canvas.rect.left-=1;else f.canvas.clientLeft-=1;
  f.tap(p);f.checkPin([12,-12,0]);
 }
});
test('district canvas borders cannot start a contact and captured outside release cannot select',()=>{
 const f=mountedMap();f.map.open();
 for(const p of [[-1,225],[320,225],[160,-1],[160,450]]){
  f.send('pointerdown',1,p);assert.equal(f.captures.size,0);
  f.send('pointerup',1,p);assert.equal(f.map.getWaypoint(),null);
 }
 f.tap(mapTransform(320,450).toPixel([12,-12]));f.checkPin([12,-12,0]);
 const panel=f.nodes.find(e=>e.tag==='section');
 const key=key=>panel.emit('keydown',{key,target:f.canvas,isTrusted:true,shiftKey:true,preventDefault(){},stopPropagation(){}});
 f.nodes.find(e=>e.textContent==='Center player').emit('click',{isTrusted:true});
 for(let i=0;i<5;i++)f.nodes.find(e=>e.textContent==='+').emit('click',{isTrusted:true});
 for(let i=0;i<75;i++)key('ArrowRight');
 // Verify the edge would otherwise be navigable: the rejection is a
 // screen-input rule, not a world collision failure.
 const p=mapTransform(320,450,6,[75,-9]).toWorld([-1,225]);
 assert(waypointAt(...p,0));
 f.send('pointerdown',1,[1,225]);assert.equal(f.captures.size,1);
 f.send('pointerup',1,[-1,225]);assert.equal(f.captures.size,0);f.checkPin([12,-12,0]);
});

test('mouse and pen button chords never turn the final secondary release into a waypoint',()=>{
 for(const pointerType of ['mouse','pen'])for(const withMove of [false,true]){
  const f=mountedMap(2,{},true);f.map.open();
  const t=mapTransform(320,450),p=t.toPixel([-12,-12]);
  f.tap(t.toPixel([12,-12]),9);f.checkPin([12,-12,0]);
  f.send('pointerdown',1,p,{pointerType,button:0,buttons:1});
  assert.equal(f.captures.size,1);
  if(withMove)f.send('pointermove',1,p,{pointerType,button:-1,buttons:2});
  f.send('pointerup',1,p,{pointerType,button:2,buttons:0});
  assert.equal(f.captures.size,0);assert.equal(f.frames.size,0);
  f.checkPin([12,-12,0]);
  f.send('pointerdown',2,p,{pointerType,button:0,buttons:1});
  f.send('pointerup',2,p,{pointerType,button:0,buttons:0});
  f.checkPin([-12,-12,0]);
 }
});
