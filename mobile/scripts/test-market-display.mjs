import test from 'node:test';import assert from 'node:assert/strict';import {marketDisplayPlan,marketCanopyPlan,marketCanvasWeave} from '../public/blackroot/market-display.mjs';import {STALLS} from '../public/blackroot/hub-layout.mjs';
test('merchandise is deterministic, varied and bounded by stall collision footprint',()=>{
 const a=marketDisplayPlan();assert.deepEqual(a,marketDisplayPlan());assert.ok(a.produce.length>100&&a.pots.length>0);
 for(const [kind,records] of Object.entries(a))for(const r of records){
 const factor=kind==='boxes'?.5:1;
 assert.ok(STALLS.some(([x,n,w,d])=>Math.abs(r.p[0]-x)+r.s[0]*factor<=w/2&&Math.abs(r.p[2]+n)+r.s[2]*factor<=d/2),JSON.stringify(r));
 assert.ok(r.p[1]>1&&r.p[1]<2);
 }
 assert.equal(Object.keys(a).length,4);
});

test('tailored market canopy has bounded watertight roof grid and folded hems within existing overhang',()=>{
 for(const [,,w,d] of STALLS){
  const p=marketCanopyPlan(w,d),n=p.positions.length/3;
  assert.deepEqual(p,marketCanopyPlan(w,d));
  assert.equal(p.uv.length,n*2);assert.equal(p.shade.length,n*3);
  assert.ok(p.indices.length/3<1100);assert.ok(p.indices.every(i=>Number.isInteger(i)&&i>=0&&i<n));
  for(let i=0;i<n;i++){const [x,y,z]=p.positions.slice(i*3,i*3+3);
   assert.ok(Math.abs(x)<=w/2+.14+1e-8&&Math.abs(z)<=d/2+.30+1e-8);
   assert.ok(y>3.35&&y<=4.38+1e-8);
  }
  for(let i=0;i<p.indices.length;i+=3){
   const [a,b,c]=p.indices.slice(i,i+3).map(k=>p.positions.slice(k*3,k*3+3));
   const u=b.map((v,k)=>v-a[k]),v=c.map((v,k)=>v-a[k]);
   const cross=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
   assert.ok(Math.hypot(...cross)>1e-6);
   if(i<28*16*6)assert.ok(cross[1]>0,'Roof normals must face upward');
  }
  assert.ok(Math.max(...p.positions.filter((_,i)=>i%3===1))>4.3);
 }
 assert.throws(()=>marketCanopyPlan(0,4),RangeError);
});
test('original canvas weave is deterministic, opaque, mipmap friendly and bounded',()=>{
 const {size,data}=marketCanvasWeave();assert.equal(size,64);assert.equal(data.length,size*size*4);
 assert.deepEqual(data,marketCanvasWeave().data);
 const tones=new Set();for(let i=0;i<data.length;i+=4){assert.equal(data[i+3],255);assert.equal(data[i],data[i+1]);assert.equal(data[i],data[i+2]);tones.add(data[i]);}
 assert.equal(tones.size,4);
});