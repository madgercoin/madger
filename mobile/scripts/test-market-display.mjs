import test from 'node:test';import assert from 'node:assert/strict';import {marketDisplayPlan} from '../public/blackroot/market-display.mjs';import {STALLS} from '../public/blackroot/hub-layout.mjs';
test('merchandise is deterministic, varied and bounded by stall collision footprint',()=>{
 const a=marketDisplayPlan();assert.deepEqual(a,marketDisplayPlan());assert.ok(a.produce.length>100&&a.pots.length>0);
 for(const [kind,records] of Object.entries(a))for(const r of records){
 const factor=kind==='boxes'?.5:1;
 assert.ok(STALLS.some(([x,n,w,d])=>Math.abs(r.p[0]-x)+r.s[0]*factor<=w/2&&Math.abs(r.p[2]+n)+r.s[2]*factor<=d/2),JSON.stringify(r));
 assert.ok(r.p[1]>1&&r.p[1]<2);
 }
 assert.equal(Object.keys(a).length,4);
});
