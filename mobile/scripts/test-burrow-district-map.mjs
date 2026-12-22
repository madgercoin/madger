import test from 'node:test';import assert from 'node:assert/strict';
import {mapTransform,waypointAt,waypointDistance} from '../public/blackroot/burrow-district-map.mjs';
import {STATIONS,groundAt,spawnAt,stepHub} from '../public/blackroot/hub-layout.mjs';
test('metric map inverse is stable across zoom, pan and portrait/landscape',()=>{for(const [w,h] of [[320,450],[800,320]])for(const zoom of [1,2.5,6]){const t=mapTransform(w,h,zoom,[20,-13]);for(const p of [[0,0],[270,0],[-120,-165]]){const q=t.toWorld(t.toPixel(p));assert.ok(Math.hypot(p[0]-q[0],p[1]-q[1])<1e-9);}}});
test('each public station resolves at an actual traversable elevation',()=>{for(const st of STATIONS){const p=waypointAt(...st.at);assert.ok(p,st.id);assert.equal(groundAt(...p),p[2]);}});
test('custom waypoint off-path in market stays exact, no snapping',()=>{assert.deepEqual(waypointAt(12,-12,0),[12,-12,0]);});
test('fountain, stall, water and outside world do not become waypoints',()=>{for(const p of [[0,0],[-29,20],[170,-40],[400,0]])assert.equal(waypointAt(...p),null);});
test('waypoint elevation and distance are measured in metres',()=>{assert.equal(waypointDistance({x:0,n:0,h:0},[3,4,12]),13);const p=waypointAt(0,135,12);assert.ok(p);assert.equal(p[2],12);});
test('waypoint query does not mutate locomotion or grant new access',()=>{const s=spawnAt();const before=structuredClone(s);waypointAt(12,-12);assert.deepEqual(s,before);stepHub(s,{x:1,n:0},.1);assert.ok(s.x>0);});
