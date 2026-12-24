import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';

test('eye closure keeps the fang stationary and idle motion respects reduced motion',()=>{
 const hero=new MadgerHero(new T.Scene(),()=>0);
 const pose={id:'hub',mode:'ready',board:'overgrown',hubGaitDelta:1/60,hubGaitSpeed:0};
 const read=()=>[hero.head.position.y,...hero.head.rotation.toArray(),hero.arms[0].position.y,hero.arms[0].rotation.z,hero.tail.rotation.y,hero.tail.rotation.z];
 try{
  hero.update(pose,1.93);
  assert.equal(hero.eyes.length,3);
  for(const mesh of hero.eyes){
   assert.equal(mesh.morphTargetInfluences[0],1);
   const p=mesh.geometry.attributes.position,q=mesh.geometry.morphAttributes.position[0];
   for(let i=0;i<p.count;i++){
    if(p.getY(i)<-.21){
     assert.equal(p.getY(i),q.getY(i));
     assert.equal(p.getZ(i),q.getZ(i));
    }else assert(q.getZ(i)>p.getZ(i));
   }
  }
  const poseA=read();
  hero.update(pose,2.1);
  assert.notDeepEqual(poseA,read());
  assert(hero.eyes.every(o=>o.morphTargetInfluences[0]===0));
  hero.update(pose,1.93,true);
  assert(hero.eyes.every(o=>o.morphTargetInfluences[0]===0));
  const calm=read();
  hero.update(pose,5.2,true);
  assert.deepEqual(calm,read());
 }finally{hero.dispose();}
});
