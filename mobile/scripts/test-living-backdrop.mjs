import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {LivingBackdrop,BACKDROP_INSTANCE_LIMIT,bankVisibility,canopyWind,canopyFade}
  from '../public/blackroot/living-backdrop.mjs';

const stone=()=>({map:new T.Texture(),normalMap:new T.Texture(),
  roughnessMap:new T.Texture(),normalScale:new T.Vector2(.8,.8)});
const centre=d=>Math.sin(d*.015)*1.7;
const state=(travel=300,time=10,biome='forest',quality=1)=>
  ({travel,time,biome,quality,centre});
const make=()=>new LivingBackdrop(new T.Scene(),stone());
const centres=(b,travel)=>{
  const found=new Map(),m=new T.Matrix4(),p=new T.Vector3();
  for(let i=0;i<b.hills.count;i++){
    b.hills.getMatrixAt(i,m);
    p.setFromMatrixPosition(m);
    // Correct absolute-distance identity, despite motion across camera.
    found.set(Math.round((travel-p.z)/24)+'/'+(p.x<0?-1:1),[p.x,p.y,p.z]);
  }
  return found;
};

test('sky and far terrain are stable GPU batches with real PBR maps',()=>{
  const b=make();
  try{
    b.update(state());
    assert.equal(b.sky.name,'LIVING_WORLD_LAYERED_SKY');
    assert(b.hills.isInstancedMesh&&b.hills.instanceMatrix.isInstancedBufferAttribute);
    assert(b.hills.material.map?.isTexture);
    assert(b.hills.material.normalMap?.isTexture);
    assert(b.hills.material.roughnessMap?.isTexture);
    assert.equal(b.hills.material.metalness,0);
    assert(b.hills.count>=5&&b.hills.count<=BACKDROP_INSTANCE_LIMIT);
    assert(b.sky.visible&&b.hills.visible);
    const geo=b.hills.geometry;
    assert(geo.attributes.position.count>200&&geo.attributes.position.count<600);
    assert.equal(geo.attributes.normal.count,geo.attributes.position.count);
    assert.equal(geo.attributes.uv.count,geo.attributes.position.count);
    assert(geo.attributes.position.array.every(Number.isFinite));
    assert(geo.attributes.normal.array.every(Number.isFinite));
    assert(geo.attributes.uv.array.every(Number.isFinite));
    assert(b.skyGeometry.attributes.color.array.every(Number.isFinite));
    assert.equal(b.sky.material.depthWrite,false);
    assert.equal(b.sky.material.fog,false);
  }finally{b.dispose();}
});
test('all distant PBR vertices clear the existing playable lane corridor',()=>{
  const b=make();
  try{
    for(const biome of ['forest','ruins']) {
      b.update(state(380,10,biome));
      const positions=b.hills.geometry.attributes.position;
      const m=new T.Matrix4(),v=new T.Vector3();
      for(let i=0;i<b.hills.count;i++){
        b.hills.getMatrixAt(i,m);
        for(let j=0;j<positions.count;j+=13){
          v.fromBufferAttribute(positions,j).applyMatrix4(m);
          const d=380-v.z;
          assert(Math.abs(v.x-centre(d))>7.5,'distant bank crossed protected lanes');
        }
      }
    }
  }finally{b.dispose();}
});
test('streamed geometry moves continuously at cell seams without randomized jumps',()=>{
  const b=make();
  try{
    b.update(state(311.94));const first=centres(b,311.94);
    b.update(state(312.06));const second=centres(b,312.06);
    let common=0;
    for(const [key,at] of first)if(second.has(key)){
      const next=second.get(key);common++;
      assert(Math.abs(next[0]-at[0])<.01,'bank horizontally teleported');
      assert(Math.abs(next[2]-at[2]-.12)<.01,'bank moved discontinuously');
    }
    assert(common>=5,'world-distance identities failed to survive a cell seam');
    assert.equal(bankVisibility(-24),0);
    assert.equal(bankVisibility(1),1,'near hills retain their full silhouette');
    assert.equal(bankVisibility(150),0);
    assert(bankVisibility(75)>.97);
    assert(bankVisibility(146)<.1,'new distant terrain must ease in at horizon');
    assert.equal(canopyFade(9),1,'near trees remain rooted and full-sized');
    assert.equal(canopyFade(-24),0,'retire trees behind the camera');
    assert.equal(canopyFade(96),0,'new canopy instance must appear at zero scale');
    assert(canopyFade(55)>.99,'detailed scanned trees must remain visible midground');
  }finally{b.dispose();}
});
test('living wind and shifting sky animate in elapsed world time without mutating gameplay',()=>{
  const b=make(),game={route:'ridge',time:18.1,distance:345.7,coins:72,
    heroShards:{snow:2,bot:1,gorilla:4},secrets:['moonwell']};
  const before=structuredClone(game);
  try{
    b.update({...state(game.distance,game.time,'ruins'),chamber:false});
    const first=Array.from(b.skyGeometry.attributes.color.array),updates=b.stats.skyColorUpdates;
    b.update({...state(game.distance,game.time,'ruins'),chamber:false});
    assert.equal(b.stats.skyColorUpdates,updates,'unnecessary sky upload');
    b.update({...state(game.distance,game.time+2,'ruins'),chamber:false});
    assert.notDeepEqual(Array.from(b.skyGeometry.attributes.color.array),first,
      'cloud banks cannot remain fixed in time');
    assert.equal(b.stats.skyAnimated,true);
    assert.deepEqual(game,before,'visual updates must not change rewards or saves');
    assert(Math.abs(canopyWind(10,300,4))<.04);
    assert.notEqual(canopyWind(10,300,4),canopyWind(11,300,4));
    assert.equal(canopyWind(NaN,300,4),0);
  }finally{b.dispose();}
});
test('low detail removes only distant terrain, while caverns and chambers hide sky',()=>{
  const scene=new T.Scene(),b=new LivingBackdrop(scene,stone());
  try{
    b.update(state(300,2,'forest',1));const full=b.hills.count;
    b.update(state(300,2,'forest',.50));
    assert(b.hills.count<full,'background must scale down without touching lanes');
    b.update(state(300,2,'cavern'));
    assert(!b.sky.visible&&!b.hills.visible&&b.hills.count===0);
    assert.equal(b.stats.skyAnimated,false,'cave sky animation must be disabled');
    b.update({...state(300,2,'ruins'),chamber:true});
    assert(!b.sky.visible&&!b.hills.visible);
    b.update(state(300,2,'ruins'));
    assert(b.sky.visible&&b.hills.visible);
  }finally{b.dispose();}
  assert.equal(scene.children.length,0,'scene resources leak between runs');
});


// Independent prior gradient oracle. The static sky sample cache may only
// change CPU work, not the uploaded animation colours or palette transitions.
test('cached sky preserves exact animated gradients while avoiding static trigonometry',()=>{
  const b=make(),p=b.skyGeometry.attributes.position;
  const palettes={forest:['#29506a','#86afb6','#d9d4b2','#e4e9d6'],ruins:['#354d63','#a3ac9d','#dfcaab','#d8ddcc']};
  const clamp=v=>Math.max(0,Math.min(1,v));
  const smooth=v=>{const x=clamp(v);return x*x*(3-2*x);};
  const atan=Math.atan2;let calls=0;
  try{
    for(const biome of ['forest','ruins','forest','unknown'])for(const time of [0,.18,4.2,180.5,-3.1]){
      const [high,mid,low,cloud]=(palettes[biome]||palettes.forest).map(x=>new T.Color(x));
      const expected=new Float32Array(p.count*3),c=new T.Color();
      for(let i=0;i<p.count;i++){
        const elevation=clamp((p.getY(i)/138+.07)*1.7);
        c.copy(low).lerp(mid,smooth(elevation*1.7));c.lerp(high,smooth((elevation-.38)*1.36));
        const direction=atan(p.getZ(i),p.getX(i)),drift=time*.032;
        const cloudBand=smooth((elevation-.16)*5)*smooth((.82-elevation)*4);
        const wave=Math.sin(direction*10+drift+Math.sin(elevation*15)*.8)*Math.sin(direction*4.4-time*.017+elevation*19);
        c.lerp(cloud,cloudBand*smooth((wave+.3)*1.7)*.29);expected.set([c.r,c.g,c.b],i*3);
      }
      Math.atan2=(...args)=>{calls++;return atan(...args);};
      try{b.colorSky(biome,time);}finally{Math.atan2=atan;}
      assert.deepEqual(b.skyGeometry.attributes.color.array,expected,biome+' '+time);
    }
    assert.equal(calls,0,'static sphere directions must not be recomputed during animation');
  }finally{Math.atan2=atan;b.dispose();}
});

test('far hills carry slope-dependent rock and moss tint with unchanged indexed geometry budget',()=>{
  const b=make();
  try{
    const g=b.hills.geometry,p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color;
    assert.equal(b.hills.material.vertexColors,true);assert.equal(c.count,p.count);
    assert.equal(g.index.count,30*18*6);
    assert(c.array.every(v=>Number.isFinite(v)&&v>=.75&&v<=1.05));
    let moss=0,rock=0;
    for(let i=0;i<p.count;i++){
      if(c.getY(i)>c.getX(i)+.02)moss++;
      if(c.getX(i)>c.getY(i)+.02)rock++;
      assert(p.getY(i)>=0&&Math.abs(p.getX(i))<=1&&Math.abs(p.getZ(i))<=1);
      assert(Number.isFinite(n.getY(i)));
    }
    assert(moss>100&&rock>20,'both vegetated and exposed slopes must be visible in the mesh');
  }finally{b.dispose();}
});

test('custom transit retains animated sky without updating hidden hill buffers',()=>{
  const b=make();
  try{
    const stateAt=state(345,5,'ruins');
    b.update(stateAt);
    const sky=Array.from(b.skyGeometry.attributes.color.array);
    const matrices=b.hills.instanceMatrix.version,colors=b.hills.instanceColor.version;
    const fail=()=>{throw Error('hidden landform bounds queried');};
    b.update({...stateAt,time:7,landforms:false,banks:fail});
    assert(b.sky.visible&&!b.hills.visible);
    assert.equal(b.hills.count,0);assert.equal(b.stats.landforms,0);
    assert.equal(b.hills.instanceMatrix.version,matrices);
    assert.equal(b.hills.instanceColor.version,colors);
    assert.notDeepEqual(Array.from(b.skyGeometry.attributes.color.array),sky);
    assert.equal(b.stats.skyAnimated,true);
    b.update({...stateAt,time:8});
    assert(b.hills.visible&&b.hills.count>0);
    assert(b.hills.instanceMatrix.version>matrices);
    assert(b.hills.instanceColor.version>colors);
  }finally{b.dispose();}
});

test('outdoor hill bounds are evaluated once per visible absolute-distance row',()=>{
  const b=make(),rows=new Set();
  try{
    b.update({...state(312.06,12,'forest'),banks:d=>{
      assert(!rows.has(d),'duplicate bank bounds query');rows.add(d);
      return [centre(d)-9,centre(d)+9];
    }});
    assert.equal(rows.size*2,b.hills.count);
    assert(b.hills.count<=BACKDROP_INSTANCE_LIMIT);
  }finally{b.dispose();}
});

test('sky animation evaluates only the two dynamic waves inside the cloud band',()=>{
  const b=make(),sin=Math.sin;let calls=0;
  try{
    const p=b.skyGeometry.attributes.position;let active=0;
    for(let i=0;i<p.count;i++){
      const e=Math.max(0,Math.min(1,(p.getY(i)/138+.07)*1.7));
      if(e>.16&&e<.82)active++;
    }
    Math.sin=(...args)=>{calls++;return sin(...args);};
    try{b.colorSky('forest',17.25);}finally{Math.sin=sin;}
    assert.equal(calls,active*2);
    assert(calls<2*p.count);
    assert(b.skyGeometry.attributes.color.array.every(Number.isFinite));
  }finally{Math.sin=sin;b.dispose();}
});
