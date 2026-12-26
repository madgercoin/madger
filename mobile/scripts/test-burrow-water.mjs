import {createHash} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {waterSurfaceUV,waterPhase,waterOffsets,waterRippleTexture,sunwellMasonryProfiles,waterRacePlan} from '../public/blackroot/burrow-water.mjs';
import {CANON,waterAt} from '../public/blackroot/hub-layout.mjs';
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
test('sculpted fountain sections retain original surveyed footprint, water levels and supported bowls',()=>{
 const {basin,pedestal}=sunwellMasonryProfiles();
 for(const [profile,limit] of [[basin,4.05],[pedestal,.86]]){
  assert.equal(profile[0][0],0);assert.equal(profile.at(-1)[0],0);
  assert.ok(profile.every(([r,y])=>Number.isFinite(r)&&Number.isFinite(y)&&r>=0&&r<=limit&&y>=0&&y<=2.16));
  for(let i=1;i<profile.length;i++)assert.ok(Math.hypot(profile[i][0]-profile[i-1][0],profile[i][1]-profile[i-1][1])>0);
 }
 assert.ok(basin.some(([r,y])=>r===3.42&&y<.7675)&&basin.some(([r,y])=>r===3.42&&y>.7675));
 assert.ok(pedestal.some(([r,y])=>r===.80&&y>2.13)&&pedestal.some(([r,y])=>r<.80&&y<2.13));
});

// Actual surveyed bends and end caps, not a synthetic straight river. Check
// strict interior samples to avoid double-counting shared triangle edges.
test('joined water race covers measured banks without holes, overlap or changed height',()=>{
 const plan=waterRacePlan(CANON.water),{positions,uv,indices}=plan;
 assert.deepEqual(plan,waterRacePlan(CANON.water));
 const vertices=Array.from({length:positions.length/3},(_,i)=>positions.slice(i*3,i*3+3));
 for(const [i,[x,y,z]] of vertices.entries()){
  assert.ok(Math.abs(y-waterAt(x,-z).h-.01)<1e-8);
  assert.deepEqual(uv.slice(i*2,i*2+2),waterSurfaceUV(x,z));
  assert.ok(waterAt(x,-z).d<=3+1e-8);
 }
 const triangles=Array.from({length:indices.length/3},(_,i)=>indices.slice(i*3,i*3+3).map(j=>vertices[j]));
 const cross=(a,b,x,z)=>(b[0]-a[0])*(z-a[2])-(b[2]-a[2])*(x-a[0]);
 for(const [a,b,c] of triangles)assert.ok(cross(a,b,c[0],c[2])<0,'Upward nondegenerate winding');
 assert.ok(triangles.length<=128,'Bound the joined mesh');
 let checked=0;
 for(const a of CANON.water)for(let x=a[0]-5+.031;x<a[0]+5;x+=.137)for(let n=a[1]-5+.071;n<a[1]+5;n+=.137){
  const d=waterAt(x,n).d,z=-n;
  const count=triangles.filter(([a,b,c])=>[cross(a,b,x,z),cross(b,c,x,z),cross(c,a,x,z)].every(t=>t< -1e-8)).length;
  assert.ok(count<=1,'No overlapping water triangles');
  if(d<2.98)assert.equal(count,1,'No dry wedge inside measured water');
  if(d>3.001)assert.equal(count,0,'No water beyond measured bank');
  checked++;
 }
 assert.equal(checked,53290);
});
test('mounted ground constructs a single joined water mesh with upward normals',async()=>{
 globalThis.window??={};
 const T=await import('../public/blackroot/vendor/build/three.module.js');
 const {buildGround}=await import('../public/blackroot/hub-scene.mjs');
 const scene=new T.Scene(),m={};
 for(const key of ['ground','water','stone','retaining','wood','paving'])m[key]=new T.MeshStandardMaterial();
 try{
  buildGround(scene,m);
  const water=scene.children.filter(o=>o.material===m.water);
  assert.equal(water.length,1);
  assert.equal(water[0].geometry.index.count,waterRacePlan(CANON.water).indices.length);
  assert.ok(water[0].receiveShadow);
  const n=water[0].geometry.attributes.normal;
  for(let i=0;i<n.count;i++)assert.ok(n.getY(i)>.99);
 }finally{scene.traverse(o=>o.geometry?.dispose());Object.values(m).forEach(v=>v.dispose());}
});

test('ripple phase cache preserves every Build 52 authored texture byte and independent output buffers',()=>{
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const a=waterRippleTexture(),b=waterRippleTexture();
 assert.equal(digest(a.normal),'a72bd57bbda2a3007fbadcdd8e2edd72b8e0bbc099f2c8613dabf52c248ca17a');
 assert.equal(digest(a.color),'9de27d0cb47273996a4722fdec641c67050f32f605467fe823b343ebc4679052');
 a.normal.fill(0);a.color.fill(0);
 assert.equal(digest(b.normal),'a72bd57bbda2a3007fbadcdd8e2edd72b8e0bbc099f2c8613dabf52c248ca17a');
 assert.equal(digest(b.color),'9de27d0cb47273996a4722fdec641c67050f32f605467fe823b343ebc4679052');
});
