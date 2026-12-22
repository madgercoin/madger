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
