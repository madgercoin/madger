import test from 'node:test';
import assert from 'node:assert/strict';
import {waterSurfaceUV,waterPhase,waterOffsets,waterRippleTexture} from '../public/blackroot/burrow-water.mjs';
test('water world projection has stable repeat scale across independent surface pieces',()=>{
 assert.deepEqual(waterSurfaceUV(0,0),[0,0]);
 assert.deepEqual(waterSurfaceUV(3,-6),[1,-2]);
 assert.deepEqual(waterSurfaceUV(-12,9),[-4,3]);
});
test('visual water clock is bounded, periodic, and reduced-motion safe',()=>{
 assert.equal(waterPhase(0,0),0);
 assert.equal(waterPhase(0,10),.005);
 assert.equal(waterPhase(.2,-1),.2);
 assert.equal(waterPhase(.2,Infinity),.2);
 assert.equal(waterPhase(.8,.1,true),0);
 assert.deepEqual(waterOffsets(0),waterOffsets(1));
 assert.deepEqual(waterOffsets(.25),{normal:[.25,.5],color:[.75,.75]});
 assert.ok(waterPhase(.999,.1)<.01);
});
test('original ripple maps are compact, deterministic, seamless and physically valid tangent normals',()=>{
 const a=waterRippleTexture(),b=waterRippleTexture();
 assert.deepEqual(a,b);assert.equal(a.size,128);assert.equal(a.normal.length,128*128*4);assert.equal(a.color.length,a.normal.length);
 const tones=new Set(),nx=new Set();let maxSeam=0;
 for(let i=0;i<a.normal.length;i+=4){
  assert.equal(a.normal[i+3],255);assert.equal(a.color[i+3],255);
  const v=[...a.normal.slice(i,i+3)].map(n=>n/127.5-1);
  assert.ok(Math.abs(Math.hypot(...v)-1)<.015);assert.ok(v[2]>.8);
  tones.add(a.color[i]);nx.add(a.normal[i]);
 }
 for(let j=0;j<128;j++)for(let c=0;c<3;c++){
  maxSeam=Math.max(maxSeam,Math.abs(a.normal[j*128*4+c]-a.normal[(j*128+127)*4+c]),Math.abs(a.normal[j*4+c]-a.normal[(127*128+j)*4+c]));
 }
 assert.ok(maxSeam<35,'Wave derivative must not jump across tile edges');
 assert.ok(tones.size>20&&nx.size>30);
});