import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {legacyCharacters} from '../public/blackroot/characters.mjs';
import {visibleRoads,nearestRoad,terrainProfile,roadSurfaceHeight} from '../public/blackroot/terrain.mjs';
globalThis.window??={};
const {ForestRenderer}=await import('../public/blackroot/renderer.mjs');
const source=readFileSync(new URL('../public/blackroot/renderer.mjs',import.meta.url),'utf8');
const presets=JSON.parse(readFileSync(new URL('../public/blackroot/world-presets.json',import.meta.url),'utf8'));
// Exercise the actual course-owner wrapper and production terrain construction.
function terrainCourseFixture(){
 const renderer=Object.create(ForestRenderer.prototype),scene=new T.Scene();
 const ground=new T.PlaneGeometry(100,205,56,96);ground.rotateX(-Math.PI/2);
 ground.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(ground.attributes.position.count*3),3));
 const material=new T.MeshStandardMaterial();
 const terrain=new T.Mesh(ground,material),noUpdate={update(){}};
 const light=()=>({intensity:0,position:new T.Vector3(),target:{position:new T.Vector3()},color:new T.Color()});
 scene.fog=new T.FogExp2();scene.background=new T.Color();
 Object.assign(renderer,{scene,terrain,ground:{normalScale:new T.Vector2()},stone:{normalScale:new T.Vector2()},soilTint:new T.Color(),worldPresets:presets,stats:{},budget:{scenery:0},sceneryQuality:.44,scanBatches:[],trees:{count:0},shafts:{count:0},cavernVault:noUpdate,ruins:noUpdate,backdrop:noUpdate,hemi:light(),sun:light(),fill:light(),gpu:{toneMappingExposure:1}});
 const owner={renderer,setCourse(course){this.forwarded=course;}};
 const start=source.indexOf('  const setCourse=scene.setCourse.bind(scene);'),end=source.indexOf('  const previousDispose=',start);
 assert.ok(start>=0&&end>start);
 new Function('scene',source.slice(start,end))(owner);
 const draw=(route='main',travel=64,majorPath)=>{renderer.run={route,majorPath,mode:'running',time:1};renderer.scans(travel);return ground.attributes.position.array.slice();};
 return {renderer,owner,draw,version:()=>ground.attributes.position.version,dispose(){ground.dispose();material.dispose();}};
}
test('same-anchor course replacement regenerates the exact gap geometry and does not redraw identical gap topology',()=>{
 const a=terrainCourseFixture(),fresh=terrainCourseFixture();
 try{
  const first=[];a.owner.setCourse(first);const before=a.draw(),version=a.version();
  const next=[{kind:'gap',route:'main',d:70,lane:0}];
  a.owner.setCourse(next);const after=a.draw();fresh.owner.setCourse(next);
  assert.ok(after.some((v,i)=>v!==before[i]),'new course must cut its gap even at an unchanged terrain anchor');
  assert.deepEqual(after,fresh.draw(),'reused renderer must equal a fresh scene');
  assert.equal(a.owner.forwarded,next);assert.equal(a.renderer.course,next);
  assert.ok(a.version()>version);const current=a.version();
  const identical=[{kind:'gap',route:'main',d:70,lane:0},{kind:'coin',route:'main',d:74,lane:1}];
  a.owner.setCourse(identical);
  assert.deepEqual(a.draw(),after);assert.equal(a.version(),current,'non-geometric course changes must not upload terrain');
  // Callers may reuse course objects; the retained topology must be a snapshot.
  identical[0].d=78;a.owner.setCourse(identical);const moved=a.draw();fresh.owner.setCourse(identical);
  assert.notDeepEqual(moved,after);assert.deepEqual(moved,fresh.draw());
  a.owner.setCourse([]);assert.deepEqual(a.draw(),before,'removed gap must restore the previous surface');
 }finally{a.dispose();fresh.dispose();}
});
test('same-anchor recovered minor route without majorPath refreshes the matching road family',()=>{
 const a=terrainCourseFixture(),fresh=terrainCourseFixture();
 try{
  a.owner.setCourse([]);fresh.owner.setCourse([]);
  const root=a.draw('mosswalk',480),deep=a.draw('crystal-vein',480);
  assert.ok(root.some((v,i)=>v!==deep[i]),'inferred family must invalidate stale rootway geometry');
  assert.deepEqual(deep,fresh.draw('crystal-vein',480));
  const version=a.version();assert.deepEqual(a.draw('ancient-vault',480),deep);assert.equal(a.version(),version);
  const legacy=a.draw('hollow',480);assert.notDeepEqual(legacy,deep);assert.deepEqual(legacy,fresh.draw('hollow',480));
 }finally{a.dispose();fresh.dispose();}
});

test('scan anchoring bounds terrain profile reads at all tiers and refreshes profiles between draws',()=>{
 const cases=[['main',64],['rootway',230,'rootway'],['mosswalk',480,'rootway'],['watchtower',620,'ridge'],['crystal-vein',620,'deep'],['hollow',480],['grotto',480]];
 for(const scenery of [0,1,2])for(const [route,d,majorPath] of cases){
  const f=terrainCourseFixture(),r=f.renderer,geometry=new T.BoxGeometry(1,1,1),material=new T.MeshStandardMaterial();
  const data=structuredClone(presets);let reads=0;
  data.terrainProfiles=new Proxy(data.terrainProfiles,{get(obj,key){if(typeof key==='string')reads++;return Reflect.get(obj,key);}});
  r.worldPresets=data;r.budget.scenery=scenery;r.sceneryQuality=[.44,.70,1][scenery];
  r.scanBatches=['grass_medium_02','root_cluster_01','island_tree_02','fern_02','dead_tree_trunk','rock_face_02','rock_moss_set_01'].map(id=>({id,mesh:new T.InstancedMesh(geometry,material,256)}));
  const matrices=()=>r.scanBatches.map(({mesh})=>mesh.instanceMatrix.array.slice(0,mesh.count*16));
  try{
   for(const travel of [d,d+.05,d+3]){
    reads=0;f.draw(route,travel,majorPath);
    assert.ok(r.stats.groundedSceneryInstances>0,'Must exercise production scan anchoring');
    assert.ok(reads<=8,`${route}/${scenery} repeated ${reads} profile reads`);
   }
   // At the same anchor, changed authoring data must still reach the scans;
   // never persist sanitized profiles across frames or route selections.
   const before=matrices();
   for(const key of Object.keys(data.terrainProfiles))data.terrainProfiles[key]={bank:4,ripple:0,frequency:.13,strata:0};
   reads=0;f.draw(route,d+3,majorPath);
   assert.notDeepEqual(matrices(),before);assert.ok(reads<=8);
  }finally{r.scanBatches.forEach(({mesh})=>mesh.dispose());geometry.dispose();material.dispose();f.dispose();}
 }
});

test('forest scan placement reuses one transform per renderer without aliasing instance buffers',()=>{
 const cases=[['main',64],['rootway',230,'rootway'],['mosswalk',480,'rootway'],['watchtower',620,'ridge'],['crystal-vein',620,'deep'],['hollow',480],['grotto',480]];
 const f=terrainCourseFixture(),other=terrainCourseFixture(),geometry=new T.BoxGeometry(1,1,1),material=new T.MeshStandardMaterial();
 const ids=['grass_medium_02','root_cluster_01','island_tree_02','fern_02','dead_tree_trunk','rock_face_02','rock_moss_set_01','fern_02'];
 const matrices=new Map(),writes=new Map();
 function configure(r){
  matrices.set(r,new Set());writes.set(r,0);
  r.scanBatches=ids.map(id=>{
   const mesh=new T.InstancedMesh(geometry,material,256),set=mesh.setMatrixAt.bind(mesh);
   mesh.setMatrixAt=(index,m)=>{matrices.get(r).add(m);writes.set(r,writes.get(r)+1);set(index,m);};
   return {id,mesh};
  });
 }
 configure(f.renderer);configure(other.renderer);
 const snapshot=r=>r.scanBatches.map(({mesh})=>mesh.instanceMatrix.array.slice(0,mesh.count*16));
 try{
  for(const tier of [0,1,2])for(const [route,d,majorPath] of cases){
   const r=f.renderer;r.budget.scenery=tier;r.sceneryQuality=[.44,.70,1][tier];
   for(const travel of [d,d+.05,d+3]){
    f.draw(route,travel,majorPath);
    const saved=snapshot(r),fern=r.scanBatches[3].mesh,duplicate=r.scanBatches[7].mesh;
    assert.equal(fern.count,duplicate.count);
    assert.deepEqual(saved[3],saved[7]);
    // A later draw owned by another renderer must never mutate this one's
    // placed matrices (including the copied multi-material group).
    other.draw('rootway',travel,'rootway');assert.deepEqual(snapshot(r),saved);
   }
  }
  assert.ok(writes.get(f.renderer)>1000);
  assert.equal(matrices.get(f.renderer).size,1);
  assert.equal(matrices.get(other.renderer).size,1);
  assert.notEqual([...matrices.get(f.renderer)][0],[...matrices.get(other.renderer)][0]);
  console.log(`scan placement writes ${writes.get(f.renderer)}; distinct transforms ${matrices.get(f.renderer).size}`);
 }finally{
  for(const {renderer} of [f,other])renderer.scanBatches.forEach(({mesh})=>mesh.dispose());
  geometry.dispose();material.dispose();f.dispose();other.dispose();
 }
});

test('primitive transforms reuse scratch storage and preserve parented instances through batch growth',()=>{
 const r=Object.create(ForestRenderer.prototype),geometry=new T.BoxGeometry(),material=new T.MeshStandardMaterial();
 Object.assign(r,{scene:new T.Scene(),batches:new Map(),temp:new T.Matrix4(),tint:new T.Color(),geometry:()=>geometry,material:()=>material});
 const arrays=new Set(),add=r.add.bind(r),expected=[],parent=new T.Matrix4().makeRotationY(.48).setPosition(3,1,-2);
 r.add=(shape,values,c)=>{arrays.add(values);add(shape,values,c);};
 try{
  for(let i=0;i<130;i++){
   const x=i*.17,y=1+i*.02,z=-i*.14,sx=.6+i*.01,sy=1.2,sz=.85,rx=i*.017,ry=-i*.03,rz=i*.009;
   const e=new T.Euler(rx,ry,rz,'YXZ');
   // Independent Three Euler/scale reference, not the production formula.
   const m=new T.Matrix4().makeRotationFromEuler(e).scale(new T.Vector3(sx,sy,sz)).setPosition(x,y,z);
   if(i%2)m.premultiply(parent);
   expected.push(m);
   r.shape('box',[.3,.4,.5,0],x,y,z,sx,sy,sz,rx,ry,rz,i%2?parent.elements:undefined);
  }
  const batch=r.batches.get('box:plain');assert.equal(batch.count,130);assert.equal(batch.capacity,256);
  const m=new T.Matrix4();
  for(let i=0;i<expected.length;i++){
   batch.mesh.getMatrixAt(i,m);
   for(let j=0;j<16;j++)assert.ok(Math.abs(m.elements[j]-expected[i].elements[j])<.00001,`primitive ${i} element ${j}`);
  }
  assert.equal(arrays.size,1);
  assert.notEqual(r.shapeMatrix,r.temp);
 }finally{for(const {mesh} of r.batches.values())mesh.dispose();geometry.dispose();material.dispose();}
});

test('row-local road descriptors retain exact bank clearance, tie order and surface height',()=>{
 const start=source.indexOf('    const roadRows=new Map()'),end=source.indexOf('    const underground=biome',start);
 assert.ok(start>=0&&end>start);
 const build=new Function('s','travel','curve','bridge','visibleRoads','nearestRoad','terrainProfile','roadSurfaceHeight','worldPresets',`let anchored=0;${source.slice(start,end)}return {roadsAt,bankX,surface};`);
 const cases=[['main',64],['rootway',230,'rootway'],['mosswalk',480,'rootway'],['watchtower',620,'ridge'],['crystal-vein',620,'deep'],['hollow',480],['grotto',480]];
 const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1,bridge=legacyCharacters(ForestRenderer);
 let checks=0,oldRoadObjects=0,roadObjects=0;
 for(const [route,travel,majorPath] of cases){
  const s={route,majorPath},seen=new Set();let calls=0;
  const row=build.call({worldPresets:presets},s,travel,curve,bridge,visibleRoads,nearestRoad,terrainProfile,(p,r,x,d)=>{seen.add(r);calls++;return roadSurfaceHeight(p,r,x,d);},presets);
  for(const d of [139.9,140,144,230,449.9,450,455,459,480,899.9,900]){
   const roads=row.roadsAt(d);
   for(const margin of [.4,.5,.6,1.2,2.7,3])for(let x=-16;x<=16;x+=.5){
    const clear=c=>roads.every(r=>Math.abs(c-r.centre)>=r.halfWidth+margin-.001);
    const expected=clear(x)?x:roads.flatMap(r=>[r.centre-r.halfWidth-margin,r.centre+r.halfWidth+margin]).filter(clear).sort((a,b)=>Math.abs(a-x)-Math.abs(b-x))[0]??x;
    const actual=row.bankX(x,d,margin);assert.equal(actual,expected);checks++;
    const near=nearestRoad(roads,actual),base=curve(travel);
    assert.equal(row.surface(actual,d),roadSurfaceHeight(terrainProfile(presets,near.route),{...near,centre:near.centre+base},actual+base,d));checks++;
   }
  }
  oldRoadObjects+=calls;roadObjects+=seen.size;
 }
 assert.equal(checks,60060);assert.equal(oldRoadObjects,30030);
 assert.ok(roadObjects<=231,`unexpected road descriptor churn: ${roadObjects}`);
 console.log({checks,oldRoadObjects,roadObjects});
});
