import test from 'node:test';import assert from 'node:assert/strict';import {marketDisplayPlan,marketCanopyPlan,marketCanvasWeave,marketPavingTexture,gardenPlantingPlan,residentDisplayAnchor,residentPresentationYaw,contactSurfaceHeight,contactShadowPlan,createContactShadowWriter} from '../public/blackroot/market-display.mjs';import {STALLS,CANON,STATIONS,groundAt,hubNavigationSegment,PUBLIC_COURTS,waterAt} from '../public/blackroot/hub-layout.mjs';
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
test('stone paving has deterministic independent relief, broad stone faces and continuous periodic grout',()=>{
 const a=marketPavingTexture(),b=marketPavingTexture(),size=a.size;assert.equal(size,512);
 assert.deepEqual(a,b);assert.equal(a.albedo.length,size*size*4);assert.equal(a.relief.length,a.albedo.length);
 let low=0,high=0;const tone=new Set();
 for(let i=0;i<a.relief.length;i+=4){
  assert.equal(a.albedo[i+3],255);assert.equal(a.relief[i+3],255);
  assert.equal(a.relief[i],a.relief[i+1]);assert.equal(a.relief[i],a.relief[i+2]);
  if(a.relief[i]<70)low++;if(a.relief[i]>170)high++;tone.add(a.albedo[i]);
 }
 assert.ok(low>8000&&high>120000&&tone.size>60);
 let seamX=0,seamY=0,maxX=0,maxY=0;
 for(let k=0;k<size;k++){
  seamX+=Math.abs(a.relief[k*size*4]-a.relief[(k*size+size-1)*4]);
  seamY+=Math.abs(a.relief[k*4]-a.relief[((size-1)*size+k)*4]);
 }
 for(let k=1;k<size;k++){
  let x=0,y=0;
  for(let n=0;n<size;n++){
   x+=Math.abs(a.relief[(n*size+k)*4]-a.relief[(n*size+k-1)*4]);
   y+=Math.abs(a.relief[(k*size+n)*4]-a.relief[((k-1)*size+n)*4]);
  }
  maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
 }
 assert.ok(seamX/size<24&&seamX<=maxX,'Horizontal wrap cannot introduce a new dominant seam');
 assert.ok(seamY<=maxY,'Vertical wrap cannot introduce a new dominant seam');
 let different=0;
 for(let y=0;y<size;y++)for(let x=0;x<size/2;x++)if(a.relief[(y*size+x)*4]!==a.relief[(y*size+x+size/2)*4])different++;
 assert.ok(different>size*size*.25);
});
test('mounted paving keeps existing world UV scale and registered color/relief repeats',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert(source.includes('pavingColor.repeat.set(.5,.5);pavingRelief.repeat.set(.5,.5);'));
 assert(source.includes('uv.setXY(i,(p.getX(i)+x)/4,(-p.getZ(i)+n)/4);'));
 const {size,albedo,relief}=marketPavingTexture();
 const maps=[albedo,relief].map(data=>new T.DataTexture(data,size,size,T.RGBAFormat));
 try{for(const map of maps){map.repeat.set(.5,.5);map.updateMatrix();const u=new T.Vector2(8/4,4/4).applyMatrix3(map.matrix);assert.deepEqual(u.toArray(),[1,.5]);}}
 finally{maps.forEach(m=>m.dispose());}
});
import {readFileSync} from 'node:fs';import * as T from '../public/blackroot/vendor/build/three.module.js';

test('mixed decorative garden plan retains the six measured terrace blocks and reduces leaf submissions',()=>{
 const [x,n]=CANON.landmarks.find(l=>l.id==='BRW-04').at,plan=gardenPlantingPlan(x,n);
 assert.deepEqual(plan,gardenPlantingPlan(x,n));assert.equal(plan.length,6);assert.throws(()=>gardenPlantingPlan(NaN,n),RangeError);
 let total=0,stems=0,flower=0;
 for(const b of plan){
  assert.equal(b.beds.length,3);assert.equal(b.coping.length,2);assert(b.flowers.length>0);assert(b.stems.length<84&&b.stems.length>55);
  for(const r of [...b.leaves,...b.stems,...b.flowers]){
   assert(r.p.every(Number.isFinite)&&r.s.every(v=>v>0));const radius=Math.hypot(...r.s)*1.5;
   assert(Math.abs(r.p[0]-b.x)+radius<35);assert(Math.abs(r.p[2]+b.n)+radius<8.5);assert(r.p[1]>b.level&&r.p[1]<b.level+1.3);
  }
  total+=b.leaves.length;stems+=b.stems.length;flower+=b.flowers.length;
 }
 assert.deepEqual([total,stems,flower],[3872,450,115]);assert(total<5040);
});
test('production terrace branch creates six independently bounded foliage batches with real Three geometry',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const section=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j);};
 const box=section('function boxGeometry','function cylinder'),batch=section('function batch(','function buildGround('),leaf=section('function gardenLeafGeometry','function buildTown'),branch=section("  if(l.id==='BRW-04'){","  if(l.id==='BRW-03'){");
 const scene=new T.Scene(),m=Object.fromEntries(['retaining','gardenSoil','stone','paving','stem','crop'].map(k=>[k,new T.MeshStandardMaterial()])),l=CANON.landmarks.find(l=>l.id==='BRW-04');
 try{
  new Function('T','scene','m','l','gardenPlantingPlan',box+batch+leaf+'\nfor(const [x,n] of [l.at]){'+branch+'}')(T,scene,m,l,gardenPlantingPlan);
  assert.equal(scene.children.length,36);const groups=scene.children.filter(o=>o.isInstancedMesh);assert.equal(groups.length,30);
  const plants=groups.filter(o=>o.material===m.crop&&o.count>100);assert.equal(plants.length,6);assert.equal(plants.reduce((sum,o)=>sum+o.count,0),3872);
  for(const mesh of groups)assert(mesh.geometry.attributes.normal.array.every(Number.isFinite));
  for(const mesh of plants){assert(mesh.boundingSphere.radius<36);assert.equal(mesh.geometry.index.count/3,16);}
 }finally{scene.traverse(o=>{o.geometry?.dispose();o.isInstancedMesh&&o.dispose();});Object.values(m).forEach(mat=>mat.dispose());}
});

test('rooted garden wind updates six original batches at bounded cadence and retains conservative culling bounds',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const section=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i);return s.slice(i,j);};
 const leaf=section(source,'function gardenLeafGeometry','function buildTown');
 const {createGardenWind,gardenLeafGeometry}=new Function('T',leaf+';return {createGardenWind,gardenLeafGeometry};')(T);
 const scene=new T.Scene(),m=Object.fromEntries(['retaining','gardenSoil','stone','paving','stem','crop'].map(k=>[k,new T.MeshStandardMaterial()])),l=CANON.landmarks.find(l=>l.id==='BRW-04');
 const make=new Function('T','scene','m','l','gardenPlantingPlan',section(source,'function boxGeometry','function cylinder')+section(source,'function batch(','function buildGround(')+leaf+'\nfor(const [x,n] of [l.at]){'+section(source,"  if(l.id==='BRW-04'){","  if(l.id==='BRW-03'){")+'}');
 make(T,scene,m,l,gardenPlantingPlan);
 const plants=scene.children.filter(o=>o.userData.gardenWind===true),point=new T.Vector3(),matrix=new T.Matrix4();
 const original=plants.map(mesh=>({mesh,position:mesh.geometry.attributes.position,normal:mesh.geometry.attributes.normal,base:mesh.geometry.attributes.position.array.slice(),index:mesh.geometry.index.array.slice(),matrix:mesh.instanceMatrix.array.slice(),color:mesh.instanceColor.array.slice(),box:mesh.geometry.boundingBox.clone(),sphere:mesh.geometry.boundingSphere.clone(),aggregate:mesh.boundingSphere.clone(),normalVersion:mesh.geometry.attributes.normal.version}));
 const wind=createGardenWind(plants);
 try{
  assert.equal(plants.length,6);assert.equal(plants.reduce((s,o)=>s+o.count,0),3872);assert.equal(scene.children.length,36);
  const blocks=gardenPlantingPlan(l.at[0],l.at[1]);
  // Bound every transformed vertex analytically over all phases, not just
  // sampled frames. A rotated AABB includes corners the blade never reaches.
  for(const [i,v] of original.entries()){
   const b=blocks[i];
   for(let j=0;j<v.mesh.count;j++){
    v.mesh.getMatrixAt(j,matrix);const e=matrix.elements;
    for(let k=0;k<v.position.count;k++){
     point.fromBufferAttribute(v.position,k);const w=((point.x+1)*.5)**2;
     point.applyMatrix4(matrix);
     const dx=w*(Math.abs(e[4])*.135+Math.abs(e[8])*.24),dy=w*(Math.abs(e[5])*.135+Math.abs(e[9])*.24),dz=w*(Math.abs(e[6])*.135+Math.abs(e[10])*.24);
     assert(point.x-dx>=b.x-35&&point.x+dx<=b.x+35);
     assert(point.z-dz>=-b.n-8.5&&point.z+dz<=-b.n+8.5);
     assert(point.y-dy>=b.level&&point.y+dy<=b.level+1.3);
    }
   }
  }
  let updates=0,maximum=0;
  for(let frame=0;frame<360;frame++){
   if(wind(1/60))updates++;
   for(const v of original){
    const g=v.mesh.geometry;
    assert.equal(g.attributes.position,v.position);assert.equal(g.attributes.normal,v.normal);
    assert(g.boundingBox.equals(v.box)&&g.boundingSphere.equals(v.sphere)&&v.mesh.boundingSphere.equals(v.aggregate));
    assert.deepEqual(g.index.array,v.index);assert.equal(v.position.version,updates);assert.equal(v.normal.version,updates+v.normalVersion);
    for(let k=0;k<v.position.count;k++){
     point.fromBufferAttribute(v.position,k);assert(v.box.containsPoint(point));assert(v.sphere.containsPoint(point));
     assert.equal(point.x,v.base[k*3]);
     if(k<3){assert.equal(point.y,v.base[k*3+1]);assert.equal(point.z,v.base[k*3+2]);}
     maximum=Math.max(maximum,Math.abs(point.z-v.base[k*3+2]));
     const len=Math.hypot(v.normal.getX(k),v.normal.getY(k),v.normal.getZ(k));assert(Math.abs(len-1)<1e-6);
    }
   }
  }
  assert.equal(updates,120);assert(maximum>.10&&maximum<=.26);
  for(const v of original){assert.deepEqual(v.mesh.instanceMatrix.array,v.matrix);assert.deepEqual(v.mesh.instanceColor.array,v.color);}
  const frozen=original.map(v=>v.position.array.slice());
  for(const dt of [0,-1,NaN,Infinity])assert.equal(wind(dt),false);
  for(let i=0;i<120;i++)assert.equal(wind(1/60,true),false);
  for(const [i,v] of original.entries()){assert.deepEqual(v.position.array,frozen[i]);assert.equal(v.position.version,updates);}
  const atRate=hz=>{const g=gardenLeafGeometry(),w=createGardenWind([{geometry:g}]);try{for(let i=0;i<hz*3;i++)w(1/hz);return g.attributes.position.array.slice();}finally{g.dispose();}};
  assert.deepEqual(atRate(30),atRate(60));assert.deepEqual(atRate(120),atRate(60));
  assert.equal((source.match(/animateGarden\(dt,Boolean\(options\.calm\)\)/g)||[]).length,2);
  // The actual static culler caches bounds while changing submitted slots.
  // Exercise moving cameras against the deforming mesh, including restore.
  const cullSource=readFileSync(new URL('../public/blackroot/latchford-scene.mjs',import.meta.url),'utf8');
  const cull=new Function('T',section(cullSource,'export const LATCHFORD_STATIC_CULL_MARGIN','/** Reveal only upper walls').replace(/^export /gm,'')+';return createLatchfordStaticCulling;')(T);
  scene.updateMatrixWorld(true);
  const controller=cull(plants),cam=new T.PerspectiveCamera(54,.65,.1,180),frustum=new T.Frustum(),projection=new T.Matrix4(),box=new T.Box3();
  const counts=original.map(v=>v.mesh.count);
  let visibleChecks=0;
  try{
   for(const block of blocks)for(const [dx,dz] of [[-33,15],[33,15],[-25,-15],[25,-15]]){
    wind(.075);cam.position.set(block.x+dx,block.level+4,-block.n+dz);
    cam.lookAt(block.x,block.level+.5,-block.n);cam.updateMatrixWorld(true);
    projection.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection,cam.coordinateSystem,cam.reversedDepth);
    controller.update(cam);
    for(const [i,v] of original.entries()){
     const live=new Set();
     for(let j=0;j<v.mesh.count;j++)live.add(Array.from(v.mesh.instanceMatrix.array.subarray(j*16,j*16+16)).join(','));
     const current=new T.Box3().setFromBufferAttribute(v.position);
     for(let j=0;j<counts[i];j++){
      matrix.fromArray(v.matrix,j*16);box.copy(current).applyMatrix4(matrix);
      if(frustum.intersectsBox(box)){
       assert(live.has(Array.from(v.matrix.subarray(j*16,j*16+16)).join(',')),'animated leaf incorrectly culled');visibleChecks++;
      }
     }
    }
   }
   assert(visibleChecks>20000);
  }finally{controller.restore();controller.dispose();}
  for(const [i,v] of original.entries()){
   assert.equal(v.mesh.count,counts[i]);assert.deepEqual(v.mesh.instanceMatrix.array,v.matrix);assert.deepEqual(v.mesh.instanceColor.array,v.color);
  }

 }finally{scene.traverse(o=>{o.geometry?.dispose();o.isInstancedMesh&&o.dispose();});Object.values(m).forEach(mat=>mat.dispose());}
});

test('resident standing locations leave the surveyed interaction centre clear without changing the station or its floor',()=>{
 const before=structuredClone(STATIONS);
 for(const st of STATIONS){
  const a=residentDisplayAnchor(st),[x,n,h]=a.at;
  assert.deepEqual(a,residentDisplayAnchor(st));
  assert(Math.hypot(x-st.at[0],n-st.at[1])>=1.99);
  assert.equal(groundAt(x,n,h,.62),h);
  assert(hubNavigationSegment(st.at,a.at));assert(Math.abs(h-st.at[2])<=.12);
  assert(Math.cos(a.yaw)*(-(st.at[1]-n))+Math.sin(a.yaw)*(st.at[0]-x)>1.99);
 }
 assert.deepEqual(STATIONS,before);
});
test('resident facing is presentation-only, frame-consistent, bounded, and respects reduced motion',()=>{
 const anchor={at:[0,0,0],yaw:0},p={x:3,n:0,h:0},before=structuredClone(p);
 const run=(hz,player=p)=>{let y=0;for(let i=0;i<hz;i++)y=residentPresentationYaw(anchor,y,player,1/hz);return y;};
 const y=run(120);assert(Math.abs(y-Math.PI/2)<.02);assert(Math.abs(run(30)-y)<1e-10);
 assert.equal(run(60,{...p,h:2}),0);assert.equal(run(60,{...p,x:12}),0);
 assert.equal(residentPresentationYaw(anchor,y,p,.1,true),y);assert.equal(residentPresentationYaw(anchor,y,p,0),y);
 const nearWrap=residentPresentationYaw({at:[0,0,0],yaw:-Math.PI+.02},Math.PI-.02,{x:0,n:12,h:0},.016);
 assert(nearWrap>Math.PI-.02&&nearWrap<Math.PI);assert.deepEqual(p,before);
});
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';
import {mergeGeometries} from '../public/blackroot/vendor/examples/jsm/utils/BufferGeometryUtils.js';
test('actual resident and hero meshes do not overlap at the surveyed interaction centre',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const section=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j);};
 const resident=new Function('T','mergeGeometries','residentDisplayAnchor',section('function cylinder(','function roof(')+section('function resident(','function drawMap(')+'return resident;')(T,mergeGeometries,residentDisplayAnchor);
 const scene=new T.Scene(),m={lantern:new T.MeshStandardMaterial()},hero=new MadgerHero(scene,()=>0,new T.Texture());
 try{
  for(const [i,st] of STATIONS.entries()){
   const npc=resident(scene,st,i,m),[x,n,h]=st.at;
   try{
    hero.update({id:'hub',board:'overgrown',route:'main',mode:'ready',distance:0,x:0,vx:0,y:0,speed:0,slide:0,slideAge:0,time:0},0,false);
    hero.root.position.set(x,h-.125,-n);hero.root.updateMatrixWorld(true);npc.group.updateMatrixWorld(true);
    const hb=new T.Box3().setFromObject(hero.root,true),nb=new T.Box3().setFromObject(npc.group,true);
    assert(!hb.intersectsBox(nb),st.id+' intersects station-centred hero');
    assert(npc.group.position.toArray().every(Number.isFinite));assert.equal(groundAt(...npc.anchor.at,.62),npc.anchor.at[2]);assert(hubNavigationSegment(st.at,npc.anchor.at));
   }finally{scene.remove(npc.group);const materials=new Set();npc.group.traverse(o=>{o.geometry?.dispose();if(o.material&&o.material!==m.lantern)materials.add(o.material);});materials.forEach(mat=>mat.dispose());}
  }
 }finally{hero.dispose();m.lantern.dispose();}
});

test('contact shadows sit above actual market and crossing surfaces, reject fountain, stalls, water and wrong elevation',()=>{
 assert(Math.abs(contactSurfaceHeight(12,-12,0)-.071)<1e-9);
 assert(Math.abs(contactSurfaceHeight(170,0,0)-.096)<1e-9);
 for(const p of [[0,0,0],[-29,20,0],[170,-40,0],[0,135,0],[294,0,0]])assert.equal(contactSurfaceHeight(...p),null);
 for(const st of STATIONS)assert.notEqual(contactSurfaceHeight(...st.at),null,st.id);
});
test('fixed geometry has feathered alpha and positive winding on flat and sloping floors; invalid sectors collapse',()=>{
 const samples=[[12,-12,0],[170,0,0],[0,135,12],[0,106,6.2],[0,0,0],[170,1.75,0]];
 for(const [x,n,h] of samples){const p=contactShadowPlan(x,n,h);assert.equal(p.positions.length,432);assert.equal(p.colors.length,576);const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p.positions,3));g.setAttribute('color',new T.Float32BufferAttribute(p.colors,4));g.computeVertexNormals();
  let drawn=0;
  for(let i=0;i<144;i+=3){const active=p.colors[i*4+3]||p.colors[(i+1)*4+3]||p.colors[(i+2)*4+3];
   if(active){drawn++;for(let j=i;j<i+3;j++){const [px,y,z]=p.positions.slice(j*3,j*3+3);assert.equal(y,contactSurfaceHeight(px,-z,h));assert(groundAt(px,-z,h,0)!==null);}assert(g.attributes.normal.getY(i)>0);}
   else if(p.positions[i*3]===x&&p.positions[i*3+1]===h)assert.deepEqual(p.positions.slice(i*3,i*3+9),[x,h,-n,x,h,-n,x,h,-n]);
  }
  assert(g.attributes.normal.array.every(Number.isFinite));g.dispose();
  if(x===0&&n===0)assert.equal(drawn,0);else assert(drawn>0,JSON.stringify([x,n,h]));
 }
 assert.throws(()=>contactShadowPlan(0,0,0,2),RangeError);
});
test('static contacts batch once, dynamic contact retains buffers and fades under sun shadow budget',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('export function marketAmbientContactPlan('),end=source.indexOf('function resident(',start);
 assert(start>=0&&end>start);
 const mounted=source.slice(start,end).replace('export function marketAmbientContactPlan(', 'function marketAmbientContactPlan(');
 const {make,marketAmbientContactPlan}=new Function('T','contactShadowPlan','createContactShadowWriter','STALLS','PUBLIC_COURTS','waterAt',mounted+';return {make:createContactShading,marketAmbientContactPlan};')(T,contactShadowPlan,createContactShadowWriter,STALLS,PUBLIC_COURTS,waterAt);
 const scene=new T.Scene(),mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,toneMapped:false}),s={x:12,n:-12,h:0};
 const before=structuredClone(s),npcs=[{anchor:{at:[12,-12,0]}},{anchor:{at:[0,135,12]}}];
 const update=make(scene,s,npcs,mat),[staticPatch,dynamic]=scene.children;
 try{
  assert.equal(scene.children.length,2);
  const market=marketAmbientContactPlan();
  assert.equal(STALLS.length,8);
  for(const stall of STALLS){const patch=marketAmbientContactPlan([stall]);assert.equal(patch.positions.length,120*3);assert.equal(patch.colors.length,120*4);}
  assert.equal(market.positions.length,960*3);assert.equal(market.colors.length,960*4);
  const residents=npcs.map(npc=>contactShadowPlan(...npc.anchor.at,.58));
  assert.equal(staticPatch.geometry.attributes.position.count,1248);assert.equal(staticPatch.geometry.attributes.color.count,1248);
  assert.deepEqual(staticPatch.geometry.attributes.position.array,Float32Array.from([...market.positions,...residents.flatMap(p=>p.positions)]));
  assert.deepEqual(staticPatch.geometry.attributes.color.array,Float32Array.from([...market.colors,...residents.flatMap(p=>p.colors)]));
  assert.equal(dynamic.geometry.attributes.color.itemSize,4);
  const p=dynamic.geometry.attributes.position,c=dynamic.geometry.attributes.color,old=p.array.slice(),version=p.version;
  update(s,true);assert.equal(mat.opacity,.42);assert.equal(p.version,version);assert.deepEqual(s,before);
  update({...s,x:13},false);assert.equal(mat.opacity,1);assert.equal(dynamic.geometry.attributes.position,p);assert.equal(dynamic.geometry.attributes.color,c);assert(p.version>version);assert.notDeepEqual(p.array,old);
  assert.equal(dynamic.frustumCulled,false);assert.equal(staticPatch.frustumCulled,true);assert.equal(scene.children.length,2);
 }finally{scene.traverse(o=>o.geometry?.dispose());mat.dispose();}
});

// Exercise the mounted resident authoring code against the shipped Three
// implementation. The marker is a separate objective affordance, not skin.
function mountedResidentRig(){
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('function resident('),end=source.indexOf('\nfunction drawMap(',start);
 assert(start>=0&&end>start);assert(source.includes('animateResidents(dt);')&&source.includes('for(const n of npcs)updateResidentRig(n,state,dt,false,residentClock,trackPlayer);'));
 return new Function('T','mergeGeometries','residentDisplayAnchor','residentPresentationYaw',source.slice(start,end)+'\nreturn {resident,updateResidentRig};')(T,mergeGeometries,residentDisplayAnchor,residentPresentationYaw);
}
test('resident articulation reduces skin submissions without adding triangles or changing measured standing anchors',()=>{
 const {resident}=mountedResidentRig(),scene=new T.Scene(),m={lantern:new T.MeshStandardMaterial()};
 try{
  for(const [i,st] of STATIONS.entries()){
   const npc=resident(scene,st,i,m),meshes=[];
   npc.group.traverse(o=>{if(o.isMesh&&o!==npc.marker)meshes.push(o);});
   assert.equal(meshes.length,4);assert.equal(new Set(meshes.map(o=>o.material)).size,1);
   assert.equal(meshes.reduce((sum,o)=>sum+o.geometry.index.count/3,0),st.id==='garden'?5520:5412);
   for(const o of meshes){
    const {position,normal,color}=o.geometry.attributes;
    assert(o.material.vertexColors&&o.castShadow&&o.receiveShadow);assert.equal(color.count,position.count);
    assert(normal.array.every(Number.isFinite));assert(color.array.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
   }
   assert.deepEqual(npc.anchor,residentDisplayAnchor(st));assert.equal(groundAt(...npc.anchor.at,.62),npc.anchor.at[2]);
  }
 }finally{const mats=new Set();scene.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material);});mats.forEach(mat=>mat.dispose());}
});
test('resident head and both arms animate independently, remain bounded and respect frozen or reduced-motion frames',()=>{
 const {resident,updateResidentRig}=mountedResidentRig(),scene=new T.Scene(),m={lantern:new T.MeshStandardMaterial()};
 const npc=resident(scene,STATIONS[0],0,m),a=npc.anchor.at,root=npc.group.position.toArray();
 const pose=()=>[npc.group.rotation.y,...npc.head.rotation.toArray(),...npc.leftArm.rotation.toArray(),...npc.arm.rotation.toArray(),npc.marker.position.y,npc.marker.rotation.y];
 try{
  let yaw=0,left=0,right=0;
  for(let i=0;i<240;i++){
   const p={x:a[0]+4,n:a[1],h:a[2],clock:i/60},before=structuredClone(p);
   updateResidentRig(npc,p,1/60);assert.deepEqual(p,before);assert.deepEqual(npc.group.position.toArray(),root);
   yaw=Math.max(yaw,Math.abs(npc.head.rotation.y));left=Math.max(left,Math.abs(npc.leftArm.rotation.x));right=Math.max(right,Math.abs(npc.arm.rotation.x));
  }
  assert(yaw>.05&&yaw<=.350001);assert(left>.03&&left<=.065001);assert(right>.03&&right<=.085001);
  const frozen=pose(),p={x:a[0]+4,n:a[1],h:a[2],clock:100};
  for(const dt of [0,-1,NaN,Infinity]){updateResidentRig(npc,p,dt);assert.deepEqual(pose(),frozen);}
  updateResidentRig(npc,p,.1,true);assert.deepEqual(pose(),frozen);
  for(let i=0;i<120;i++)updateResidentRig(npc,{...p,h:a[2]+2,clock:4+i/60},1/60);
  assert(Math.abs(npc.head.rotation.y)<1e-4,'wrong-floor player must not retain the local gaze');
 }finally{const mats=new Set();scene.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material);});mats.forEach(mat=>mat.dispose());}
});

test('all surveyed resident roles have distinct smooth work cycles and return to conversation without root movement',()=>{
 const {resident,updateResidentRig}=mountedResidentRig(),scene=new T.Scene(),m={lantern:new T.MeshStandardMaterial()};
 const signatures=new Set();
 try{
  for(const [index,st] of STATIONS.entries()){
   const npc=resident(scene,st,index,m),[x,n,h]=npc.anchor.at,root=npc.group.position.toArray();
   const pose=()=>[npc.head.rotation.x,npc.head.rotation.z,npc.arm.rotation.x,npc.arm.rotation.z,npc.leftArm.rotation.x,npc.leftArm.rotation.z];
   const far={x:x+20,n,h,clock:0},near={x:x+4,n,h,clock:0};
   let peak=0,previous=pose(),signature=[];
   for(let frame=0;frame<480;frame++){
    const p={...far,clock:frame/60},saved=structuredClone(p);
    updateResidentRig(npc,p,1/60);
    const angles=pose();
    assert.deepEqual(p,saved);assert.deepEqual(npc.group.position.toArray(),root);
    assert(angles.every(Number.isFinite));
    assert(Math.abs(angles[0])<=.10&&Math.abs(angles[1])<=.04);
    assert(Math.abs(angles[2])<=.24&&Math.abs(angles[4])<=.24);
    assert(Math.abs(angles[3])<=.09&&Math.abs(angles[5])<=.09);
    assert(angles.every((v,j)=>Math.abs(v-previous[j])<.035));
    previous=angles;peak=Math.max(peak,Math.abs(angles[2]),Math.abs(angles[4]));
    if(frame%60===0)signature.push(...angles.map(v=>v.toFixed(4)));
   }
   assert(peak>.05);signatures.add(signature.join(','));
   assert.equal(npc.attention,0);
   const old=pose();updateResidentRig(npc,{...near,clock:8},1/60);
   assert(npc.attention>0&&npc.attention<.1);
   assert(pose().every((v,j)=>Math.abs(v-old[j])<.035));
   for(let frame=1;frame<=240;frame++)updateResidentRig(npc,{...near,clock:8+frame/60},1/60);
   assert(npc.attention>.999999);assert(Math.abs(npc.arm.rotation.x)<=.08501);assert(Math.abs(npc.leftArm.rotation.x)<=.06501);
   const frozen=pose(),attention=npc.attention;
   updateResidentRig(npc,{...far,clock:50},.1,true);
   assert.deepEqual(pose(),frozen);assert.equal(npc.attention,attention);
   // An establishing shot or a player on another floor cannot attract a resident.
   for(let frame=0;frame<240;frame++)updateResidentRig(npc,{...near,clock:12+frame/60},1/60,false,12+frame/60,false);
   assert(npc.attention<.000001);assert(Math.abs(npc.head.rotation.y)<1e-6);
   for(let frame=0;frame<240;frame++)updateResidentRig(npc,{...near,h:h+2,clock:16+frame/60},1/60);
   assert(npc.attention<.000001);assert.deepEqual(npc.group.position.toArray(),root);
   const skin=[];npc.group.traverse(o=>{if(o.isMesh&&o!==npc.marker)skin.push(o);});assert.equal(skin.length,4);
  }
  assert.equal(signatures.size,STATIONS.length);
 }finally{const mats=new Set();scene.traverse(o=>{o.geometry?.dispose();if(o.material)mats.add(o.material);});mats.forEach(mat=>mat.dispose());}
});

import {levelRoadCaps,levelRoadRibbon} from '../public/blackroot/burrow-architecture.mjs';
test('contact shading agrees with rendered paving at all 52 dry caps and measured routes',()=>{
// Independent projection of the actual authored paving triangles. Check the
// complete rendered support (including overlapping courts and crossings).
const roads=CANON.routes.map((r,i)=>{
 const a=CANON.nodes[r.a],b=CANON.nodes[r.b],offset=.045+i*.0004,wood=r.a==='bridge_w'&&r.b==='bridge_e';
 const caps=wood?null:levelRoadCaps(a,b,r.width,CANON.crossings,waterAt);
 if(caps)return levelRoadRibbon(a,b,r.width,offset,...caps);
 const len=Math.hypot(b[0]-a[0],b[1]-a[1]),dx=-(b[1]-a[1])/len*r.width/2,dn=(b[0]-a[0])/len*r.width/2;
 return {positions:[a[0]+dx,a[2]+offset,-a[1]-dn,a[0]-dx,a[2]+offset,-a[1]+dn,b[0]+dx,b[2]+offset,-b[1]-dn,b[0]-dx,b[2]+offset,-b[1]+dn],indices:[0,2,1,1,2,3]};
});
const triangles=roads.flatMap(({positions,indices},i)=>{
 const offset=.045+i*.0004,triangles=[];
 for(let j=0;j<indices.length;j+=3){
  const v=indices.slice(j,j+3).map(k=>positions.slice(3*k,3*k+3));
  triangles.push({v,offset,minX:Math.min(...v.map(p=>p[0])),maxX:Math.max(...v.map(p=>p[0])),minN:Math.min(...v.map(p=>-p[2])),maxN:Math.max(...v.map(p=>-p[2]))});
 }
 return triangles;
});
function expected(x,n,h){
 const floor=groundAt(x,n,h,0);
 if(floor===null||Math.abs(floor-h)>.45)return null;
 let top=-Infinity;
 const offer=(y,offset)=>{if(Math.abs(y-offset-floor)<.025)top=Math.max(top,y);};
 for(const c of PUBLIC_COURTS)if(Math.abs(x-c.x)<=c.w/2&&Math.abs(n-c.n)<=c.d/2)offer(c.h+.065,.065);
 for(const c of CANON.crossings){
  const [cx,cn,y]=c.at,ns=c.id==='BRW-C02';
  if(Math.abs(x-cx)<=(ns?c.width:c.span)/2&&Math.abs(n-cn)<=(ns?c.span:c.width)/2)offer(y+.09,.09);
 }
 for(const {v:[a,b,c],offset,minX,maxX,minN,maxN} of triangles){
  if(x<minX-1e-9||x>maxX+1e-9||n<minN-1e-9||n>maxN+1e-9)continue;
  const u=[b[0]-a[0],a[2]-b[2]],v=[c[0]-a[0],a[2]-c[2]],p=[x-a[0],n+a[2]],det=u[0]*v[1]-u[1]*v[0];
  const s=(p[0]*v[1]-p[1]*v[0])/det,t=(u[0]*p[1]-u[1]*p[0])/det;
  if(s>=-1e-9&&t>=-1e-9&&s+t<=1+1e-9)offer(a[1]+s*(b[1]-a[1])+t*(c[1]-a[1]),offset);
 }
 return Number.isFinite(top)?top+.006:null;
}
let samples=0,caps=0;
for(const r of CANON.routes){
 const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn),half=r.width/2;
 const cap=levelRoadCaps(a,b,r.width,CANON.crossings,waterAt);
 for(const [j,p] of [a,b].entries()){
  if(cap?.[j])caps++;
  for(let k=0;k<32;k++)for(const radius of [.4,.8,.96,.99,1.01,1.1]){
   const angle=(k+.37)*Math.PI/16,x=p[0]+Math.cos(angle)*half*radius,n=p[1]+Math.sin(angle)*half*radius;
   const want=expected(x,n,p[2]),got=contactSurfaceHeight(x,n,p[2]);
   if(want===null?got!==null:got===null||Math.abs(got-want)>1e-8)throw Error('Contact differs from rendered paving '+JSON.stringify({x,n,h:p[2],want,got}));
   samples++;
  }
 }
 for(const t of [.125,.5,.875])for(const side of [-.8,0,.8]){
  const x=a[0]+dx*t-dn/len*half*side,n=a[1]+dn*t+dx/len*half*side,h=a[2]+(b[2]-a[2])*t;
  const want=expected(x,n,h),got=contactSurfaceHeight(x,n,h);
  if(want===null?got!==null:got===null||Math.abs(got-want)>1e-8)throw Error('Contact differs from rendered road '+JSON.stringify({x,n,h,want,got}));
  samples++;
 }
}
if(caps!==52||samples!==43*(2*32*6+9))throw Error('Unexpected coverage '+samples+'/'+caps);
assert.equal(samples,16899);assert.equal(caps,52);

});

test('garden soil, coping and leaves leave both cart lanes clear, including the diagonal west approaches',()=>{
 const [x,n]=CANON.landmarks.find(l=>l.id==='BRW-04').at;
 const plan=gardenPlantingPlan(x,n),euler=new T.Euler(),blade=new T.Vector3();
 let stems=0,leaves=0,stones=0;
 for(const b of plan){
  const lanes=CANON.routes.map(r=>[CANON.nodes[r.a],CANON.nodes[r.b],r.width/2])
   .filter(([a,b2])=>a[2]===b.level&&b2[2]===b.level);
  const clear=(px,z,radius)=>{
   for(const [a,c,half] of lanes){
    const dx=c[0]-a[0],dn=c[1]-a[1];
    const t=Math.max(0,Math.min(1,((px-a[0])*dx+(-z-a[1])*dn)/(dx*dx+dn*dn)));
    assert(Math.hypot(px-a[0]-t*dx,-z-a[1]-t*dn)>half+radius);
   }
  };
  for(const row of b.beds)for(const {a,b:end,z,roots} of row.parts){
   for(let i=0;i<=80;i++)for(const d of [-1.4,0,1.4])clear(a+(end-a)*i/80,z+d,0);
   for(let i=0;i<roots.length;i++){
    if(i)assert(roots[i][0]-roots[i-1][0]>.58,'soil cross-sections must never reverse');
    assert(roots[i][0]>a+1.2&&roots[i][0]<end-1.2);
    stems++;
   }
  }
  for(const edge of b.coping)for(const {p,s} of edge.stones){
   for(const a of [-.5,.5])for(const d of [-.5,.5])clear(p[0]+a*s[0],p[2]+d*s[2],0);
   assert(Math.abs(p[0]-b.x)+s[0]/2<35);
   assert(Math.abs(p[2]+b.n)+s[2]/2<=8.5);
   stones++;
  }
  for(const {p,s,rot} of b.leaves){
   clear(p[0],p[2],Math.hypot(...s)*1.1);
   blade.set(-s[0],0,0).applyEuler(euler.set(...rot));
   const root=b.stems.find(st=>Math.hypot(st.p[0]-p[0]-blade.x,st.p[2]-p[2]-blade.z)<1e-6);
   assert(root,'every leaf and petal must actually meet a stem');
   assert(Math.abs(p[1]+blade.y-root.p[1])<root.s[1]/2+1e-6);leaves++;
  }
 }
 assert.equal(stems,450);assert.equal(leaves,3872);assert(stones>400&&stones<=500);
});
test('sculpted terrace soil has grounded root shading and oriented, nondegenerate surfaces in the existing batches',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function gardenLeafGeometry'),source.indexOf('function buildTown'));
 const [leaf,bed]=new Function('T',code+';return [gardenLeafGeometry,gardenBedGeometry];')(T);
 let triangles=0;
 for(const g of [leaf(),...gardenPlantingPlan(0,135).map(b=>bed(b))]){
  try{
   const {color,normal,position}=g.attributes;
   assert.equal(color.count,position.count);assert(color.array.every(v=>v>0&&Number.isFinite(v)));
   assert(Math.min(...color.array)<.65&&Math.max(...color.array)>.85);
   for(let i=0;i<normal.count;i++)assert(normal.getY(i)>0,'top-facing normals');
   for(let i=0;i<g.index.count;i+=3){
    const a=new T.Vector3().fromBufferAttribute(position,g.index.getX(i));
    const b=new T.Vector3().fromBufferAttribute(position,g.index.getX(i+1));
    const c=new T.Vector3().fromBufferAttribute(position,g.index.getX(i+2));
    assert(b.sub(a).cross(c.sub(a)).y>0,'soil strips and foliage must face up');
    triangles++;
   }
  }finally{g.dispose();}
 }
 assert(triangles>10000&&triangles<12000);
});

test('terrace edge boxes and trellises clear the road, gardener and clipped camera in three static batches',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function batch('),source.indexOf('function buildGround('))+
  source.slice(source.indexOf('function terraceEdges('),source.indexOf('function buildTown('));
 const mount=new Function('T',code+';return terraceEdges;')(T);
 const town=source.slice(source.indexOf('function buildTown('),source.indexOf('function scannedTrees('));
 assert.equal(town.match(/terraceEdges\(scene,m\);/g)?.length,1);
 const st=STATIONS.find(s=>s.id==='garden'),[rx,rn]=residentDisplayAnchor(st).at;
 const scene=new T.Scene(),m={crop:new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})};
 const lanes=CANON.routes.filter(r=>r.b.startsWith('garden_')).map(r=>{
  const [x,n]=CANON.nodes[r.a],[ex,en]=CANON.nodes[r.b];
  return {x,n,dx:ex-x,dn:en-n,half:r.width/2};
 });
 let triangles=0;
 try{
  mount(scene,m);scene.updateMatrixWorld(true);
  assert.equal(scene.children.length,3);
  for(const [i,o] of scene.children.entries()){
   assert.equal(o.material,m.crop);assert.equal(o.count,1);assert(o.isInstancedMesh&&!o.castShadow);
   assert(o.boundingSphere.radius<12);assert.equal(o.name,'Terrace edge planting '+(i+1)*6);
   const g=o.geometry,p=g.attributes.position;
   assert(g.attributes.normal.array.every(Number.isFinite));
   assert(g.attributes.color.array.every(v=>v>=0&&Number.isFinite(v)));
   assert.equal(g.attributes.color.count,p.count);triangles+=g.index.count/3;
   let onWall=0,onRoadEdge=0;
   for(let j=0;j<p.count;j++){
    const x=p.getX(j),n=-p.getZ(j),y=p.getY(j);
    assert(Math.hypot(x-rx,n-rn)>1.38,'plants intersect gardener');
    for(const {x:a,n:b,dx,dn,half} of lanes){
     const t=Math.max(0,Math.min(1,((x-a)*dx+(n-b)*dn)/(dx*dx+dn*dn)));
     assert(Math.hypot(x-a-t*dx,n-b-t*dn)>=half-1e-6,'inside public lane '+[x,n]);
    }
    if(Math.abs(x)>3){
     assert(Math.abs(x)>=3.80&&Math.abs(x)<4.05,'wall growth escapes camera setback');
     assert(Math.abs(n-(114+i*21))<8.5);
     onWall++;
    }else{
     const h=6+(n-105)*.2;
     assert(y>h-.42&&y<h+1.1,'edge detail exceeds stair profile');
     onRoadEdge++;
    }
   }
   assert(onWall>200&&onRoadEdge>200);
  }
  assert(triangles<22000,'terrace detail mesh budget');
  const direction=new T.Vector3(),origin=new T.Vector3();
  for(const n of [106,115,127,134.67,135,139,146,153,162]){
   origin.set(0,6+(n-105)*.2+1.45,-n);
   for(let i=0;i<16;i++){
    direction.set(Math.sin(i*Math.PI/8),.3125,Math.cos(i*Math.PI/8)).normalize();
    const stop=Math.min(10.89,3.78/Math.abs(direction.x));
    assert.equal(new T.Raycaster(origin,direction,0,stop).intersectObjects(scene.children,false).length,0);
   }
  }
  console.log('Terrace edges',triangles,'triangles in',scene.children.length,'draws');
 }finally{scene.children.forEach(o=>{o.geometry.dispose();o.dispose();});m.crop.dispose();}
});

// Retain the uncached fan as a geometric oracle. Surface heights already have
// an independent triangle-by-triangle rendered paving oracle above.
function exhaustiveContactPatch(x,n,h,radius=.72){
 if(![x,n,h,radius].every(Number.isFinite)||radius<=0||radius>1)throw RangeError('Invalid contact patch');
 const positions=[],colors=[],center=contactSurfaceHeight(x,n,h),count=16;
 const sample=(r,i,alpha)=>{
  const angle=2*Math.PI*i/count,px=x+Math.cos(angle)*r,pn=n+Math.sin(angle)*r;
  return {x:px,n:pn,y:contactSurfaceHeight(px,pn,h),alpha};
 };
 const c={x,n,y:center,alpha:.33};
 const inner=Array.from({length:count},(_,i)=>sample(radius*.48,i,.20));
 const outer=Array.from({length:count},(_,i)=>sample(radius,i,0));
 const triangle=(a,b,d)=>{
  // A midpoint check also rejects triangles across a small gap or
  // abrupt level transition even when their corner samples are valid.
  const points=[a,b,d];let valid=points.every(p=>p.y!==null);
  if(valid){
   for(const [u,v] of [[a,b],[b,d],[d,a]]){
    const y=contactSurfaceHeight((u.x+v.x)/2,(u.n+v.n)/2,h);
    if(y===null||Math.abs(y-(u.y+v.y)/2)>.06){valid=false;break;}
   }
  }
  for(const p of points){positions.push(valid?p.x:x,valid?p.y:h,-(valid?p.n:n));colors.push(.025,.035,.028,valid?p.alpha:0);}
 };
 for(let i=0;i<count;i++){
  const j=(i+1)%count;
  triangle(c,inner[i],inner[j]);triangle(inner[i],outer[i],outer[j]);triangle(inner[i],outer[j],inner[j]);
 }
 return {positions,colors};
}
test('contact patch preserves exact fan output on measured routes, gaps, residents and cell boundaries',()=>{
 let count=0,visible=0;
 const check=(x,n,h,radius)=>{
  const expected=exhaustiveContactPatch(x,n,h,radius),actual=contactShadowPlan(x,n,h,radius);
  assert.deepEqual(actual,expected,'contact mismatch '+[x,n,h,radius]);
  count++;if(actual.colors.some((v,i)=>i%4===3&&v>0))visible++;
 };
 for(const route of CANON.routes){
  const a=CANON.nodes[route.a],b=CANON.nodes[route.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(const t of [0,.125,.375,.625,.875,1])for(const offset of [-1.05,-.96,-.5,0,.5,.96,1.05])for(const radius of [.58,.72]){
   check(a[0]+dx*t-dn/len*route.width/2*offset,a[1]+dn*t+dx/len*route.width/2*offset,a[2]+(b[2]-a[2])*t,radius);
  }
 }
 for(const st of STATIONS)for(const x of [-.9,0,.9])for(const n of [-.9,0,.9])check(st.at[0]+x,st.at[1]+n,st.at[2],.72);
 for(let x=-288;x<=288;x+=24)for(let n=-216;n<=216;n+=24)for(const h of [0,6,12])check(x,n,h,.72);
 assert.equal(count,5136);assert.equal(visible,3645);
});

// Mount actual production geometry with the shipped Three build; no GPU or
// screenshot acceptance is implied by these structural tests.
test('joined market counters preserve every surveyed footprint and top while batching real textured cabinet geometry',async()=>{
 const old=globalThis.window;globalThis.window={};let hub;
 try{hub=await import('../public/blackroot/hub-scene.mjs');}finally{if(old===undefined)delete globalThis.window;else globalThis.window=old;}
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 const before=structuredClone(STALLS);
 try{
  hub.buildTown(scene,m,()=>0);
  const counters=scene.children.filter(o=>o.name==='Sunwell market joined timber counters');
  assert.equal(counters.length,4);assert.equal(counters.reduce((n,o)=>n+o.count,0),STALLS.length);
  assert.equal(new Set(counters.map(o=>o.geometry)).size,1);assert.equal(new Set(counters.map(o=>o.material)).size,1);
  let triangles=0;const locations=[];
  for(const mesh of counters){
   const g=mesh.geometry;assert(mesh.castShadow&&mesh.receiveShadow&&mesh.material.vertexColors);
   assert(g.attributes.position.array.every(Number.isFinite)&&g.attributes.normal.array.every(Number.isFinite));
   assert.equal(g.attributes.color.count,g.attributes.position.count);
   assert(new Set(g.attributes.color.array).size>10);
   triangles+=g.index.count/3*mesh.count;
   for(let i=0;i<mesh.count;i++){
    const matrix=new T.Matrix4();mesh.getMatrixAt(i,matrix);
    const box=g.boundingBox.clone().applyMatrix4(matrix),[x,,z]=new T.Vector3().setFromMatrixPosition(matrix).toArray();
    const stall=STALLS.find(s=>s[0]===x&&s[1]===-z);assert(stall);
    const [,,w,d]=stall;assert(box.min.distanceTo(new T.Vector3(x-w/2,0,z-d/2))<1e-6);
    assert(box.max.distanceTo(new T.Vector3(x+w/2,1.1,z+d/2))<1e-6);locations.push([x,-z]);
   }
  }
  assert.equal(new Set(locations.map(p=>p.join(','))).size,STALLS.length);assert(triangles>STALLS.length*12&&triangles<=6000);
  const fruit=scene.getObjectByName('Sunwell sculpted fruit'),pot=scene.getObjectByName('Sunwell hollow pottery');
  assert(fruit.isInstancedMesh&&pot.isInstancedMesh&&fruit.material.vertexColors&&pot.material.vertexColors);
  const goods=marketDisplayPlan();assert.equal(fruit.count,goods.produce.length);assert.equal(pot.count,goods.pots.length);
  for(const mesh of [fruit,pot])for(let i=0;i<mesh.count;i++){
   const matrix=new T.Matrix4();mesh.getMatrixAt(i,matrix);
   const box=mesh.geometry.boundingBox.clone().applyMatrix4(matrix);assert(Math.abs(box.min.y-1.20)<1e-6);
  }
  assert.deepEqual(STALLS,before);
 }finally{
  const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const mat of [o.material].flat())materials.add(mat);if(o.isInstancedMesh)o.dispose();});
  const textures=new Set();for(const mat of materials)for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);
  geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());materials.forEach(mat=>mat.dispose());
 }
});
test('pottery has a real open mouth, inner base, outward rim and bounded triangle cost',async()=>{
 const old=globalThis.window;globalThis.window={};let hub;
 try{hub=await import('../public/blackroot/hub-scene.mjs');}finally{if(old===undefined)delete globalThis.window;else globalThis.window=old;}
 const g=hub.marketPotteryGeometry(),mat=new T.MeshStandardMaterial(),mesh=new T.Mesh(g,mat);
 try{
  const ray=(x,z)=>new T.Raycaster(new T.Vector3(x,2,z),new T.Vector3(0,-1,0)).intersectObject(mesh)[0];
  assert(ray(0,0).point.y<-.35,'A central downward ray must enter the pot instead of hitting a lid');
  assert(Math.abs(ray(.50,0).point.y-.5)<1e-6,'Rim has real horizontal surface');
  assert(g.attributes.normal.array.every(Number.isFinite));assert(g.index.count/3<=600);
  const fruit=hub.marketFruitGeometry(),sphere=new T.SphereGeometry(1,12,8);
  try{assert.equal(fruit.index.count,sphere.index.count);assert.notDeepEqual(fruit.attributes.position.array,sphere.attributes.position.array);assert(fruit.attributes.color.array.every(Number.isFinite));assert(fruit.boundingBox.max.length()<Math.sqrt(3));}
  finally{fruit.dispose();sphere.dispose();}
 }finally{g.dispose();mat.dispose();}
});

test('fixed contact fan topology preserves exact output across deterministic arbitrary positions and radius limits',()=>{
 const points=[];let state=173;
 const rand=()=>((state=Math.imul(state,1664525)+1013904223|0)>>>0)/4294967296;
 for(const route of CANON.routes){
  const a=CANON.nodes[route.a],b=CANON.nodes[route.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(let j=0;j<140;j++){
   const t=rand()*1.2-.1,off=(rand()-.5)*(route.width+2),x=a[0]+dx*t-dn/len*off,n=a[1]+dn*t+dx/len*off,h=a[2]+(b[2]-a[2])*Math.max(0,Math.min(1,t));
   points.push([x,n,h,[.58,.72,1][j%3]]);
  }
 }
 for(const c of PUBLIC_COURTS)for(let j=0;j<300;j++)points.push([c.x+(rand()-.5)*(c.w+3),c.n+(rand()-.5)*(c.d+3),c.h,.72]);
 for(let j=0;j<1000;j++){const x=rand()*600-300,n=rand()*440-220;points.push([x,n,groundAt(x,n,0,0)??0,.72]);}
 let visible=0;
 const positions=new Float32Array(432),colors=new Float32Array(576),write=createContactShadowWriter(positions,colors);
 const otherPositions=new Float32Array(432),otherColors=new Float32Array(576),other=createContactShadowWriter(otherPositions,otherColors);
 for(const p of points){
  const actual=contactShadowPlan(...p);assert.deepEqual(actual,exhaustiveContactPatch(...p),JSON.stringify(p));
  write(...p);other(p[0]+1,p[1]-1,p[2],p[3]);
  assert.deepEqual(positions,Float32Array.from(actual.positions));assert.deepEqual(colors,Float32Array.from(actual.colors));
  if(actual.colors.some((v,i)=>i%4===3&&v>0))visible++;
 }
 assert.equal(points.length,7620);assert.equal(visible,5220);
 assert.throws(()=>createContactShadowWriter(new Float32Array(431),colors),RangeError);
 const prior=positions.slice();assert.throws(()=>write(NaN,0,0),RangeError);assert.deepEqual(positions,prior);
 for(const p of [[NaN,0,0],[0,0,0,0],[0,0,0,2]])assert.throws(()=>contactShadowPlan(...p),RangeError);
});

test('mounted town camera uses per-instance solid bounds rather than an opaque aggregate',async()=>{
 const old=globalThis.window;globalThis.window={};let hub;
 try{hub=await import('../public/blackroot/hub-scene.mjs');}finally{if(old===undefined)delete globalThis.window;else globalThis.window=old;}
 const {hubCameraClearance,createHubCameraBroadphase}=await import('../public/blackroot/hub-layout.mjs');
 const scene=new T.Scene(),m=new Proxy({},{get:(o,k)=>o[k]??=new T.MeshStandardMaterial({name:k})});
 try{
  hub.buildTown(scene,m,()=>0);scene.updateMatrixWorld(true);
  const oldBoxes=scene.children.filter(o=>o.isMesh&&!o.isInstancedMesh&&o.material!==m.water&&o.geometry?.type!=='TorusGeometry').map(o=>{const b=new T.Box3().setFromObject(o);return {min:b.min.toArray(),max:b.max.toArray()};});
  const boxes=hub.townInstanceCameraSolids?.(scene.children)??[],query=createHubCameraBroadphase(boxes);
  const mounted=[...oldBoxes,...boxes],mountedQuery=createHubCameraBroadphase(mounted);
  for(const [x,n,w,d] of STALLS)for(const sx of [-1,1])for(const sz of [-1,1]){
   const px=x+sx*(w/2-.25),pz=-n+sz*(d/2-.25),a=[px+sx*1,1.45,pz],b=[a[0]-sx*7.5,2.8,pz];
   assert.equal(hubCameraClearance(a,b,oldBoxes).fraction,1,'Retain the original missed post ray as a reproduction');
   assert(hubCameraClearance(a,b,mountedQuery(a,b)).fraction<1,'Real low orbit must stop before the mounted post');
  }
  const tagged=scene.children.filter(o=>o.isInstancedMesh&&o.userData.cameraSolidInstances===true);
  assert.equal(tagged.filter(o=>o.name==='Sunwell market joined timber counters').reduce((sum,o)=>sum+o.count,0),STALLS.length);
  assert.equal(tagged.filter(o=>o.name==='Burrow solid timber supports').length,1);
  assert.equal(boxes.length,tagged.reduce((sum,o)=>sum+o.count,0));
  const matrix=new T.Matrix4(),world=new T.Matrix4(),expected=[];
  for(const o of tagged){o.geometry.computeBoundingBox();for(let i=0;i<o.count;i++){o.getMatrixAt(i,matrix);world.multiplyMatrices(o.matrixWorld,matrix);const b=o.geometry.boundingBox.clone().applyMatrix4(world);expected.push({min:b.min.toArray(),max:b.max.toArray()});}}
  assert.deepEqual(boxes,expected);
  for(const [x,n,w,d] of STALLS){
   for(const sx of [-1,1])for(const sz of [-1,1]){
    const px=x+sx*(w/2-.25),pz=-n+sz*(d/2-.25);
    const a=[px+sx*1,2,pz],b=[px-sx*2,2,pz];
    const hit=hubCameraClearance(a,b,query(a,b));
    assert(hit.fraction>0&&hit.fraction<1);assert.equal(hit.inside,0);
    const eye=a[0]+(b[0]-a[0])*hit.fraction;
    assert(sx*(eye-px)>.07999,'Eye must remain before real timber face');
    const away=[px+sx*2,2,pz];assert.equal(hubCameraClearance(a,away,query(a,away)).fraction,1);
   }
   const a=[x,2,-n-d/2-1],b=[x,2,-n+d/2+1];
   assert.equal(hubCameraClearance(a,b,query(a,b)).fraction,1,'Do not close the open stall with aggregate bounds');
  }
  for(let i=0;i<2000;i++){
   const [x,n]=STALLS[i%STALLS.length],a=[x+Math.sin(i*.71)*6,1.45+Math.sin(i*.19),-n+Math.cos(i*.71)*6],b=[a[0]+Math.sin(i*1.31)*12,2.8+Math.sin(i*.17)*.8,a[2]+Math.cos(i*1.31)*12];
   assert.deepEqual(hubCameraClearance(a,b,query(a,b)),hubCameraClearance(a,b,boxes));
  }
  assert(readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8').includes('cameraSolids.push(...townInstanceCameraSolids(scene.children.slice(townStart)));'));
 }finally{
  const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)for(const mat of [o.material].flat())materials.add(mat);if(o.isInstancedMesh)o.dispose();});
  const textures=new Set();for(const mat of materials)for(const v of Object.values(mat))if(v?.isTexture)textures.add(v);
  geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());materials.forEach(mat=>mat.dispose());
 }
});


test('market paving phase cache preserves Build 52 authored pixels and independent buffers',async()=>{
 const {createHash}=await import('node:crypto');
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const a=marketPavingTexture(),b=marketPavingTexture();
 assert.equal(a.size,512);assert.notEqual(a.albedo.buffer,b.albedo.buffer);assert.notEqual(a.relief.buffer,b.relief.buffer);
 assert.equal(digest(a.albedo),'57183761aa3664bb0da0e4b1b984b42900ff363160aa95f8b73223817d8877fd');
 assert.equal(digest(a.relief),'2ae9c7b93f15342e4db1299dcb0887c98301f3c5951070898879ad43d6141d19');
 a.albedo.fill(0);a.relief.fill(0);
 assert.equal(digest(b.albedo),'57183761aa3664bb0da0e4b1b984b42900ff363160aa95f8b73223817d8877fd');
 assert.equal(digest(b.relief),'2ae9c7b93f15342e4db1299dcb0887c98301f3c5951070898879ad43d6141d19');
});

test('culled garden batches skip buffer work but catch up exactly before their first visible draw',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const code=source.slice(source.indexOf('function gardenLeafGeometry'),source.indexOf('function buildTown'));
 const {createGardenWind,gardenLeafGeometry}=new Function('T',code+';return {createGardenWind,gardenLeafGeometry};')(T);
 const make=()=>Array.from({length:6},()=>({isInstancedMesh:true,count:1,castShadow:false,geometry:gardenLeafGeometry()}));
 const eager=make(),deferred=make(),reference=createGardenWind(eager),actual=createGardenWind(deferred,true);
 const versions=meshes=>meshes.map(m=>m.geometry.attributes.position.version);
 let checked=0;
 try{
  for(let frame=0;frame<360;frame++){
   const calm=frame>=180&&frame<210;
   reference(1/60,calm);actual(1/60,calm);
   const before=versions(deferred);
   for(const [i,m] of deferred.entries()){
    m.count=frame<120?0:frame>=300?1:Number((frame+i)%4===0);
    m.castShadow=i===5&&frame>=240&&frame<270;
   }
   actual.flush();
   for(const [i,m] of deferred.entries()){
    if(m.count||m.castShadow){
     assert.deepEqual(m.geometry.attributes.position.array,eager[i].geometry.attributes.position.array);
     assert.deepEqual(m.geometry.attributes.normal.array,eager[i].geometry.attributes.normal.array);
     checked++;
    }else assert.equal(m.geometry.attributes.position.version,before[i]);
    assert(m.geometry.boundingBox.equals(eager[i].geometry.boundingBox));
   }
   if(frame===119)assert.deepEqual(versions(deferred),[0,0,0,0,0,0]);
   const after=versions(deferred);assert.equal(actual.flush(),false);assert.deepEqual(versions(deferred),after);
  }
  assert.equal(checked,653);
  assert(versions(deferred).reduce((a,b)=>a+b,0)<versions(eager).reduce((a,b)=>a+b,0));
  assert(source.includes('staticCulling.update(camera);animateGarden.flush();'));
 }finally{for(const m of [...eager,...deferred])m.geometry.dispose();}
});

test('court wear is deterministic, bounded, seam-neutral and preserves the measured floor',async()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const old=globalThis.window;globalThis.window={};let hub;
 try{hub=await import('../public/blackroot/hub-scene.mjs');}finally{if(old===undefined)delete globalThis.window;else globalThis.window=old;}
 const before=structuredClone(PUBLIC_COURTS),routes=structuredClone(CANON.routes);let triangles=0,nonneutral=0,vertices=0;
 for(const c of PUBLIC_COURTS){
  const g=hub.courtPavingGeometry(c),again=hub.courtPavingGeometry(c),p=g.attributes.position,u=g.attributes.uv,col=g.attributes.color;
  try{
   assert.deepEqual(col.array,again.attributes.color.array);assert.equal(p.count,col.count);g.computeBoundingBox();
   assert(Math.abs(g.boundingBox.min.x+c.w/2)<1e-6&&Math.abs(g.boundingBox.max.x-c.w/2)<1e-6);
   assert(Math.abs(g.boundingBox.min.z+c.d/2)<1e-6&&Math.abs(g.boundingBox.max.z-c.d/2)<1e-6);
   triangles+=g.index.count/3;vertices+=p.count;
   for(let i=0;i<p.count;i++){
    const x=p.getX(i),n=-p.getZ(i),color=[col.getX(i),col.getY(i),col.getZ(i)];
    assert(Math.abs(p.getY(i))<1e-6&&g.attributes.normal.getY(i)>.99999);
    assert(Math.abs(u.getX(i)-(c.x+x)/4)<1e-5&&Math.abs(u.getY(i)-(c.n+n)/4)<1e-5);
    assert(color.every(v=>Number.isFinite(v)&&v>=.70&&v<=1));
    if(Math.abs(Math.abs(x)-c.w/2)<1e-6||Math.abs(Math.abs(n)-c.d/2)<1e-6)assert.deepEqual(color,[1,1,1]);
    if(color.some(v=>v<.95))nonneutral++;
   }
   const mat=new T.MeshBasicMaterial({side:T.DoubleSide}),mesh=new T.Mesh(g,mat);
   try{for(let i=0;i<=10;i++)for(let j=0;j<=10;j++){
    const x=(i/10-.5)*(c.w-.02),z=(j/10-.5)*(c.d-.02);
    const hit=new T.Raycaster(new T.Vector3(x,3,z),new T.Vector3(0,-1,0)).intersectObject(mesh)[0];
    assert(hit&&Math.abs(hit.point.y)<1e-6);
   }}finally{mat.dispose();}
  }finally{g.dispose();again.dispose();}
 }
 assert(nonneutral>30);assert(triangles<=800);assert.deepEqual(PUBLIC_COURTS,before);assert.deepEqual(CANON.routes,routes);
 assert(source.includes('new T.Mesh(courtPavingGeometry(c),m.courtPaving)'));
 assert(source.includes("courtPaving:std({map:pavingColor,bumpMap:pavingRelief,bumpScale:.055,color:'#ffffff',roughness:.92,vertexColors:true})"));
 console.log({triangles,vertices,nonneutral});
});

test('market cloth variants retain identical roof geometry and continuous eave UVs',()=>{
 for(const [,,w,d] of STALLS){
  const base=marketCanopyPlan(w,d),roofCount=29*17;
  const signatures=new Set();
  for(let style=0;style<4;style++){
   const p=marketCanopyPlan(w,d,style);
   assert.deepEqual(p,marketCanopyPlan(w,d,style));
   assert.deepEqual(p.positions,base.positions);assert.deepEqual(p.indices,base.indices);
   assert(p.shade.every(t=>Number.isFinite(t)&&t>=.60&&t<=1));
   signatures.add(JSON.stringify(p.shade));
   for(const sign of [-1,1])for(let i=0;i<=28;i++){
    const top=roofCount+(sign===1?58:0)+i*2,bottom=top+1,roof=(sign===1?16*29:0)+i;
    assert.deepEqual(p.positions.slice(top*3,top*3+3),p.positions.slice(roof*3,roof*3+3));
    assert.deepEqual(p.uv.slice(top*2,top*2+2),p.uv.slice(roof*2,roof*2+2));
    assert.equal(p.shade[top*3],p.shade[roof*3]);
    assert(p.shade[bottom*3]>p.shade[top*3]);
    const dy=p.positions[top*3+1]-p.positions[bottom*3+1],dz=p.positions[top*3+2]-p.positions[bottom*3+2];
    assert(Math.abs((p.uv[bottom*2+1]-p.uv[top*2+1])*sign-8*Math.hypot(dy,dz))<1e-9);
   }
  }
  assert.equal(signatures.size,4);
 }
 assert.deepEqual(marketCanopyPlan(7,4,-1),marketCanopyPlan(7,4));
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert(source.includes("const variant=i%4,key=w+':'+d+':'+variant;"));
 assert(source.includes('marketCanopyPlan(w,d,variant)'));
});
