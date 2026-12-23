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
