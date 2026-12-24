import test from 'node:test';
import assert from 'node:assert/strict';
import {startExercise,stepExercise,retrySpan,crossingPoint,inspect,windAt,south,east,finish} from '../public/blackroot/guided-crossing.mjs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {buildRavine} from '../public/blackroot/root-ravine.mjs';
function begin(day=7){
 const s=startExercise(day);inspect(s,'south');return s;
}
test('SITE-02 walks from the fixed hut approach, crosses only the 35 m inspected south span and stops at east ridge',()=>{
 const near=(d,x,n)=>{const p=crossingPoint(d);assert(Math.hypot(p.x-x,p.n-n)<.00001);};
 near(0,-10,38.4);near(10,-20,38.4);near(48.4,-20,0);near(78.4,-20,-30);
 near(south,10,-30);near(east,45,-30);near(finish,80,0);
 for(let i=0;i<=1000;i++)for(const shift of [-.78,0,.78]){
  const p=crossingPoint(south+35*i/1000,shift);assert(Math.abs(p.n+30)<1);
 }
});
test('dated inspection is mandatory, authorizes no other span or day, and cannot be replaced while walking',()=>{
 assert.throws(()=>startExercise(-1));
 for(const key of ['middle','north','South',null]){
  const s=startExercise(9);inspect(s,key);assert.equal(s.phase,'denied');
  inspect(s,'south');stepExercise(s,{},.1);assert.equal(s.d,0);assert.equal(s.stamp,null);
 }
 const s=begin();inspect(s,'north');assert.equal(s.stamp.span,'south');
 s.day++;stepExercise(s,{},.1);assert.equal(s.phase,'denied');assert.equal(s.d,0);
});
const marks=[22,40,65,92,south+9,south+24,east+15,east+33];
const input=s=>{
 const next=marks.findIndex(d=>d>s.d);
 return {steer:next%2===0?1:-1,brace:s.phase==='cross'&&windAt(s.clock)!=='clear'};
};
for(const hz of [15,30,60,120]){
 test('a complete drill is possible with all eight seals at '+hz+' Hz',()=>{
  const s=begin(23);
  for(let i=0;i<hz*100&&s.phase!=='complete';i++){
   const prev=s.d;
   stepExercise(s,input(s),1/hz);
   assert(s.d>=prev);assert(s.d-prev<=6.21/hz);assert(Math.abs(s.lateral)<=.78);
  }
  assert.equal(s.phase,'complete');assert.equal(s.marks,8);assert.equal(s.missed,0);
  assert.equal(s.d,finish);assert.equal(s.tries,0);assert.equal(s.day,23);
  const copy=structuredClone(s);stepExercise(s,{steer:-1},.1);retrySpan(s);assert.deepEqual(s,copy);
 });
}
test('failure retries at the west bank with pre-bridge seals, without double-credit',()=>{
 const s=begin();
 for(let i=0;i<2000&&s.phase!=='retry';i++)stepExercise(s,{...input(s),brace:false},1/30);
 assert.equal(s.phase,'retry');assert(s.marks>4);assert.equal(s.tries,1);
 const clock=s.elapsed;retrySpan(s);assert.equal(s.elapsed,clock);assert.equal(s.d,south);assert.equal(s.marks,4);
 for(let i=0;i<2000&&s.phase!=='complete';i++)stepExercise(s,input(s),1/30);
 assert.equal(s.phase,'complete');assert.equal(s.marks,8);assert.equal(s.tries,1);
});
test('long frame gaps, invalid elapsed values and held brace do not skip the trail',()=>{
 const s=begin();
 for(const dt of [0,NaN,-1,Infinity])stepExercise(s,{steer:Infinity},dt);
 assert.equal(s.elapsed,0);stepExercise(s,{steer:NaN},180);
 assert(s.d<.63);assert(s.elapsed<=.100001);assert.equal(s.lateral,0);
 for(let i=0;i<100;i++)stepExercise(s,{brace:true},.1);assert(s.d<1);
});
test('ravine builds on real Three geometry within the submission budget',()=>{
 const scene=new T.Scene();buildRavine(T,scene);let calls=0,triangles=0;
 scene.traverse(o=>{
  if(!o.isMesh)return;
  const geo=o.geometry,count=(geo.index||geo.attributes.position).count;
  assert.equal(count%3,0);assert(geo.attributes.position.array.every(Number.isFinite));
  calls+=Array.isArray(o.material)?geo.groups.length:1;
  triangles+=count/3*(o.isInstancedMesh?o.count:1);
 });
 assert(calls>0&&calls<=90);assert(triangles>1000&&triangles<=180000);
});
