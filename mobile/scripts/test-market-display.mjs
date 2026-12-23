import test from 'node:test';import assert from 'node:assert/strict';import {marketDisplayPlan,marketCanopyPlan,marketCanvasWeave,marketPavingTexture,gardenPlantingPlan,residentDisplayAnchor,residentPresentationYaw,contactSurfaceHeight,contactShadowPlan} from '../public/blackroot/market-display.mjs';import {STALLS,CANON,STATIONS,groundAt,hubNavigationSegment} from '../public/blackroot/hub-layout.mjs';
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
 const a=marketPavingTexture(),b=marketPavingTexture();assert.equal(a.size,256);
 assert.deepEqual(a,b);assert.equal(a.albedo.length,256*256*4);assert.equal(a.relief.length,a.albedo.length);
 let low=0,high=0;const tone=new Set();
 for(let i=0;i<a.relief.length;i+=4){
  assert.equal(a.albedo[i+3],255);assert.equal(a.relief[i+3],255);
  assert.equal(a.relief[i],a.relief[i+1]);assert.equal(a.relief[i],a.relief[i+2]);
  if(a.relief[i]<70)low++;if(a.relief[i]>170)high++;tone.add(a.albedo[i]);
 }
 assert.ok(low>2000&&high>30000&&tone.size>60);
 let seam=0;
 for(let y=0;y<256;y++){const i=y*256*4;seam+=Math.abs(a.relief[i]-a.relief[i+255*4]);}
 assert.ok(seam/256<24,'Periodic horizontal stone seam must not introduce a broad discontinuity');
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
 const start=source.indexOf('function createContactShading('),end=source.indexOf('function resident(',start);
 assert(start>=0&&end>start);
 const make=new Function('T','contactShadowPlan',source.slice(start,end)+';return createContactShading;')(T,contactShadowPlan);
 const scene=new T.Scene(),mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,toneMapped:false}),s={x:12,n:-12,h:0};
 const before=structuredClone(s),npcs=[{anchor:{at:[12,-12,0]}},{anchor:{at:[0,135,12]}}];
 const update=make(scene,s,npcs,mat),[staticPatch,dynamic]=scene.children;
 try{
  assert.equal(scene.children.length,2);assert.equal(staticPatch.geometry.attributes.position.count,288);assert.equal(dynamic.geometry.attributes.color.itemSize,4);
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
 assert(start>=0&&end>start);assert(source.includes('for(const n of npcs)updateResidentRig(n,state,dt);'));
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
