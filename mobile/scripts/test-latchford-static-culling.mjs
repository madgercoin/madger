import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {createLatchfordLayout,LATCHFORD_STATIONS,latchfordRoadPieces} from '../public/blackroot/latchford-layout.mjs';
import {MadgerHero} from '../public/blackroot/madger-hero.mjs';
const previousWindow=globalThis.window;globalThis.window={};
const {createLatchfordStaticCulling,LATCHFORD_STATIC_CULL_MARGIN,staticInstanceBounds}=await import('../public/blackroot/latchford-scene.mjs');
if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow;
const publicRoot=new URL('../public/blackroot/',import.meta.url);
const source=fs.readFileSync(new URL('latchford-scene.mjs',publicRoot),'utf8');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
// These byte fixtures were recorded from the untouched source3909 builder,
// before culling implementation. They include all geometry attributes/indexes,
// every original instance transform, and every authored instance color.
const FIXTURES=[
 ['paving',16,12,'4ba7d98999a4d376586c7e213733a7fdb6f3608b2722e87fd010b124cafa6f3c'],
 ['plaster',48,12,'a14e5d7ba391b462652b2650f34326c55014b7d61f5ddfed212d32e8fe592cb4'],
 ['roof',48,6,'32434cc628b48bd6839e529653501bbfb968b1bad3ccb6b830370f5bdc0ea32c'],
 ['wood',1734,12,'772e3d61c25e9530d80dff40a0e89e6a4fb2ebf07273bebf04091e27da4a303d'],
 ['window',1538,12,'a84bac2b65a5410888f39b98a4f45cd66ba2608660179f457e611b0c52ff3085'],
 ['door',96,12,'d3aea7eea9dc9d4fcb311f29c369f14956ac9ccf69cbf2f27234f502942e9f14'],
 ['cloth',24,12,'991a867e599dc69c912af80b4fbf9a5b7c603f794f704cbc3fced002305daafc'],
];
const triangles=mesh=>(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
function signature(mesh){
 const hash=crypto.createHash('sha256');for(const name of Object.keys(mesh.geometry.attributes).sort()){hash.update(name);hash.update(Buffer.from(mesh.geometry.attributes[name].array.buffer));}
 if(mesh.geometry.index)hash.update(Buffer.from(mesh.geometry.index.array.buffer));hash.update(Buffer.from(mesh.instanceMatrix.array.buffer));if(mesh.instanceColor)hash.update(Buffer.from(mesh.instanceColor.array.buffer));return hash.digest('hex');
}
function fixtureTown(t,{hero=false,createCulling=createLatchfordStaticCulling}={}){
 // Run the actual production construction functions without a WebGL context.
 // Only the canvas text sink and material textures are omitted from inventory.
 const document={createElement(){return {getContext(){return {fillRect(){},strokeRect(){},fillText(){}};}};}};
 const body=source.slice(source.indexOf('function boxGeometry('),source.indexOf('function drawMap('));
 const build=new Function('T','document','LATCHFORD_STATIONS','latchfordRoadPieces','GOLD','CREAM','createLatchfordStaticCulling',body+';return buildSettlement;')(T,document,LATCHFORD_STATIONS,latchfordRoadPieces,'#ffd37f','#f9ecd3',createCulling);
 const layout=createLatchfordLayout(JSON.parse(fs.readFileSync(new URL('canon/latchford-3.0.json',publicRoot),'utf8')));
 const scene=new T.Scene(),textures=new Set(),materials=Object.fromEntries(['ground','paving','stone','plaster','wood','floor','roof','door','window','cloth','water','marker'].map(name=>[name,new T.MeshStandardMaterial({name,side:name==='roof'?T.DoubleSide:T.FrontSide})]));
 const town=build(scene,layout,materials,textures),batches=scene.children.filter(object=>object.isInstancedMesh),rig=hero?new MadgerHero(scene,()=>0,null,()=>0):null;
 if(rig){rig.root.userData.review='hero';rig.shadow.userData.review='hero-shadow';}
 t.after(()=>{town.staticCulling.dispose();rig?.dispose();const geometries=new Set(),allMaterials=new Set();scene.traverse(object=>{if(object.isInstancedMesh)object.dispose();if(object.geometry)geometries.add(object.geometry);if(object.material)allMaterials.add(object.material);});for(const geometry of geometries)geometry.dispose();for(const material of allMaterials)material.dispose();for(const texture of textures)texture.dispose();});
 return {scene,layout,town,batches,rig,materials};
}
function snapshot(mesh){return {mesh,count:mesh.count,matrices:mesh.instanceMatrix.array.slice(),colors:mesh.instanceColor?.array.slice(),geometry:mesh.geometry,material:mesh.material,sphere:mesh.boundingSphere.clone()};}
function visibleOriginals(original){
 const {mesh,matrices,colors,count}=original,selected=[];let last=-1;
 for(let slot=0;slot<mesh.count;slot++){
  let found=-1;for(let i=last+1;i<count;i++){
   let same=true;for(let k=0;k<16;k++)if(mesh.instanceMatrix.array[slot*16+k]!==matrices[i*16+k]){same=false;break;}
   if(same&&colors)for(let k=0;k<3;k++)if(mesh.instanceColor.array[slot*3+k]!==colors[i*3+k]){same=false;break;}
   if(same){found=i;break;}
  }assert(found>=0,'Submitted transform/color was changed or original order was lost');selected.push(found);last=found;
 }
 assert.equal(mesh.geometry,original.geometry);assert.equal(mesh.material,original.material);assert(mesh.boundingSphere.equals(original.sphere),'Full aggregate bounds changed during compaction');return selected;
}
function pose(fixture,n,inside){
 const {rig,town,scene}=fixture,camera=new T.PerspectiveCamera(58,430/920,.08,650);
 rig?.update({id:'latchford',board:'overgrown',route:'main',mode:'ready',distance:0,x:0,vx:0,y:0,speed:0,slide:0,slideAge:0,time:10},10,false);
 if(rig){rig.root.position.set(-120,-.125,-n);rig.root.rotation.y=0;rig.shadow.position.set(-120,.025,-n);}
 town.accordRoof.visible=false;for(const wall of town.upper){wall.material.opacity=.1;wall.material.depthWrite=false;}for(const sign of town.signs)sign.visible=!inside;
 camera.position.set(-120,5.2,-n+(inside?6.2:10.4));camera.lookAt(-120,1.3,-n);camera.updateWorldMatrix(true,false);scene.updateMatrixWorld(true);return camera;
}
function submitted(scene,camera){
 scene.updateMatrixWorld(true);camera.updateWorldMatrix(true,false);const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));let calls=0,total=0,hero=0;
 scene.traverse(object=>{
  if(!object.isMesh&&!object.isSprite)return;for(let ancestor=object;ancestor;ancestor=ancestor.parent)if(!ancestor.visible)return;
  if(object.isInstancedMesh&&object.count===0)return;if(object.frustumCulled&&!(object.isSprite?frustum.intersectsSprite(object):frustum.intersectsObject(object)))return;
  const material=object.material;assert(!Array.isArray(material));if(!material.visible)return;
  const passes=material.transparent&&material.side===T.DoubleSide&&!material.forceSinglePass?2:1,count=(object.isSprite?2:triangles(object))*(object.isInstancedMesh?object.count:1)*passes;
  calls+=passes;total+=count;for(let ancestor=object;ancestor;ancestor=ancestor.parent)if(ancestor.userData.review){hero+=count;break;}
 });return {calls,triangles:total,hero};
}
function smallBatch(t,records,{geometry=new T.BoxGeometry(1,1,1)}={}){
 const material=new T.MeshStandardMaterial(),mesh=new T.InstancedMesh(geometry,material,records.length),object=new T.Object3D();
 for(const [i,record] of records.entries()){object.position.fromArray(record.position);object.scale.fromArray(record.scale??[1,1,1]);object.rotation.set(...(record.rotation??[0,0,0]));object.updateMatrix();mesh.setMatrixAt(i,object.matrix);mesh.setColorAt(i,new T.Color(record.color??(i%2?'#668a91':'#b4a078')));}
 mesh.computeBoundingSphere();const culling=createLatchfordStaticCulling([mesh]),original=snapshot(mesh);t.after(()=>{culling.dispose();mesh.dispose();geometry.dispose();material.dispose();});return {mesh,culling,original};
}
const orthographic=()=>{const camera=new T.OrthographicCamera(-2,2,2,-2,1,10);camera.lookAt(0,0,-1);return camera;};

test('all 3,504 static instances retain original geometry/matrix/color bytes and canonical collision data',t=>{
 const {batches,layout,town,scene,materials}=fixtureTown(t);
 assert.deepEqual(batches.map(mesh=>[mesh.material.name,mesh.count,triangles(mesh),signature(mesh)]),FIXTURES);
 assert.equal(batches.reduce((sum,mesh)=>sum+mesh.count,0),3504);assert.equal(batches.reduce((sum,mesh)=>sum+mesh.count*triangles(mesh),0),41760);
 assert(batches.every(mesh=>!mesh.material.transparent&&!mesh.castShadow),'Only original opaque non-shadow batches qualify');
 assert.equal(layout.buildings.length,49);assert.equal(layout.doors.length,98);assert.equal(layout.wallSegments.length,14);assert.equal(town.upper.length,14);
 assert.equal(scene.children.filter(mesh=>mesh.isMesh&&!mesh.isInstancedMesh&&mesh.material===materials.plaster).length,14);
 // Pin the full reviewed layout, then reverse only the approved navigation,
 // collision fast path and exact-rest/idle optimizations to the frozen geometry baseline.
 const layoutBytes=fs.readFileSync(new URL('latchford-layout.mjs',publicRoot));
 assert.equal(digest(layoutBytes),'fd8156785a1cec9aa90180ca23b2f7ff0fb4e6854c033e8f161519ba0b32cad4');
 // Reviewed e4204c2, 95df96a, da37b78 and e61c7ac: indexed exterior footprints,
 // zero-length waypoint elimination, ordered route checks and held-touch gain.
 // Undo their exact byte deltas before the original historical hash checks.
 const reviewedDeltas=[
  {"at":8,"added":["// Narrow Accord door approaches require slower advisory velocity for held","// touch input; the physical locomotion and collision model stay unchanged.","export const LATCHFORD_GUIDE_INTERMEDIATE_GAIN=.25;"],"removed":[]},
  {"at":84,"added":["// The private exterior footprint boxes are fixed for the lifetime of a","// layout. Index their expanded bounds once; walls and movable gameplay","// furnishings still use the original live checks. Larger radii or unusual","// source dimensions fall back to the exhaustive footprint list.","function indexFootprints(boxes){"," const cell=32,padding=2,cells=new Map(),empty=[];"," for(const box of boxes){","  const [x,n,w,d]=box;","  const loX=Math.floor((x-w/2-padding)/cell),hiX=Math.floor((x+w/2+padding)/cell),","   loN=Math.floor((n-d/2-padding)/cell),hiN=Math.floor((n+d/2+padding)/cell);","  if(!box.every(Number.isFinite)||![loX,hiX,loN,hiN].every(Number.isSafeInteger)||","   (hiX-loX+1)*(hiN-loN+1)>64)return ()=>boxes;","  for(let i=loX;i<=hiX;i++)for(let j=loN;j<=hiN;j++){","   const key=i+','+j;","   if(!cells.has(key))cells.set(key,[]);","   cells.get(key).push(box);","  }"," }"," return (x,n,r)=>r>padding?boxes:cells.get(Math.floor(x/cell)+','+Math.floor(n/cell))??empty;","}"],"removed":[]},
  {"at":116,"added":[" const wallSegments=accordWalls(accord),footprints=buildings.filter(b=>b.id!==accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),","  candidates=indexFootprints(footprints),furnishings=LATCHFORD_FURNISHINGS.map(f=>f.box);"],"removed":[" const wallSegments=accordWalls(accord),solids=[...buildings.filter(b=>b.id!==accord.id).map(b=>[b.center_m[0],b.center_m[1],b.width_m,b.depth_m]),...LATCHFORD_FURNISHINGS.map(f=>f.box)];"]},
  {"at":123,"added":["  if(candidates(x,n,radius).some(box=>overlapsCircle(x,n,radius,box))||furnishings.some(box=>overlapsCircle(x,n,radius,box))||wallSegments.some(wall=>overlapsCircle(x,n,radius,wall.box)))return null;"],"removed":["  if(solids.some(box=>overlapsCircle(x,n,radius,box))||wallSegments.some(wall=>overlapsCircle(x,n,radius,wall.box)))return null;"]},
  {"at":271,"added":["  // Cheapest complete walking distance first. Preserve graph-index tie order","  // while avoiding expensive clearance checks on routes we cannot select.","  const candidates=[];"],"removed":[]},
  {"at":276,"added":["   if(Number.isFinite(cost))candidates.push({i,cost});"],"removed":["   if(cost<total&&clear(position,nodes[i])){total=cost;best=i;}"]},
  {"at":278,"added":["  candidates.sort((a,b)=>a.cost-b.cost||a.i-b.i);","  for(const {i,cost} of candidates)if(clear(position,nodes[i])){best=i;total=cost;break;}"],"removed":[]},
  {"at":281,"added":["  const points=[[...position]];","  // A live replan can begin exactly on a graph node. Do not advertise a","  // zero-length next waypoint: the walking direction would stay at rest.","  for(let i=best;i!==-1;i=paths.next[i]){","   if(nodes[i].some((value,axis)=>value!==points[points.length-1][axis]))points.push([...nodes[i]]);","  }"],"removed":["  const points=[[...position]];for(let i=best;i!==-1;i=paths.next[i])points.push([...nodes[i]]);"]}
 ];
 const reviewedLines=layoutBytes.toString('utf8').split('\n');
 for(const h of [...reviewedDeltas].reverse()){
  assert.deepEqual(reviewedLines.slice(h.at,h.at+h.added.length),h.added);
  reviewedLines.splice(h.at,h.added.length,...h.removed);
 }
 const layoutText=reviewedLines.join('\n');
 assert.equal(digest(Buffer.from(layoutText)),'0f6db96e0ea9b1e0e3dd6a6a985eb58f89e41a31458353e9dfc3c0ee56ddfa14');
 const reverse=(source,from,to)=>{assert.equal(source.split(from).length,2,'Expected exactly one reviewed layout delta');return source.replace(from,to);};
 const guideBoundary='\n/** Advisory arrival route: measured walls, furniture and other footprints\n';
 assert.equal(layoutText.split(guideBoundary).length,2);
 let baseline=layoutText.split(guideBoundary)[0];
 baseline=reverse(baseline,' let left=seconds,idleStable=false;',' let left=seconds;');
 baseline=reverse(baseline,'  // The previous substep confirmed this exact stationary pose on the current\n  // surface. Keep the fixed-step clock, but do not rescan unchanged colliders.\n  // The flag is local to this call: stage/geometry changes are checked again.\n  if(idleStable)continue;\n','');
 baseline=reverse(baseline,'  if(layout.groundAt(tx,tn,s.h)!==null){idleStable=strength===0&&s.vx===0&&s.vn===0;s.x=tx;s.n=tn;}','  if(layout.groundAt(tx,tn,s.h)!==null){s.x=tx;s.n=tn;}');
 baseline=reverse(baseline,' // Keep point-in-box blocking even for radius zero. Reject distant axes\n // before the rounded-corner calculation, with the same strict tolerance.\n if(x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)return true;\n const limit=r-1e-8,dx=x-clamp(x,cx-w/2,cx+w/2);\n if(Math.abs(dx)>=limit)return false;\n const dn=n-clamp(n,cn-d/2,cn+d/2);\n if(Math.abs(dn)>=limit)return false;\n return Math.hypot(dx,dn)<limit;',' return (x>=cx-w/2&&x<=cx+w/2&&n>=cn-d/2&&n<=cn+d/2)||Math.hypot(x-clamp(x,cx-w/2,cx+w/2),n-clamp(n,cn-d/2,cn+d/2))<r-1e-8;');
 assert.equal(digest(Buffer.from(baseline)),'6d58f7ef8d3de542ac31a9ea1f4d54590ced763d3df4ea73756ff6d2ac2312bc');
 const restDelta='  // Released input brakes to exact rest; keep even tiny deliberate analog input.\n  // The omitted exponential tail is less than 0.08 mm at this threshold.\n  if(strength===0&&Math.hypot(s.vx,s.vn)<.001){s.vx=0;s.vn=0;}\n';
 assert.equal(digest(Buffer.from(reverse(baseline,restDelta,''))),'b18020744ab472e0ebfadb18e4c2c3270200157ebc313c482cd43f0b8ba43c92');
 assert.equal(digest(fs.readFileSync(new URL('canon/latchford-3.0.json',publicRoot))),'5231e758f6fc3fd4975a90c3a35c1491ee55c6b5409b83ebf85b8e332b6eaed5');
});

test('actual arrival and doorway workloads match frozen baseline; only static submitted instances change',t=>{
 const fixture=fixtureTown(t,{hero:true}),originals=fixture.batches.map(snapshot),results=[];
 // Retain the original town and draw-call baselines. The sole increase is
 // the approved six-point, twelve-segment fang in the hero's enamel batch.
 const fang=fixture.rig.head.getObjectByName('smirk-fang');
 assert(fang&&fang.userData.batchedSource);
 const fangTriangles=triangles(fang);
 assert.equal(fangTriangles,120);
 for(const [label,n,inside,original] of [['courtyard',-11,false,{calls:71,triangles:98936,hero:52682}],['doorway',-5.44,true,{calls:67,triangles:98402,hero:52682}]]){
  const before={...original,hero:original.hero+fangTriangles,triangles:original.triangles+fangTriangles};
  fixture.town.staticCulling.restore();const camera=pose(fixture,n,inside);assert.deepEqual(submitted(fixture.scene,camera),before);
  fixture.town.staticCulling.update(camera);const after=submitted(fixture.scene,camera);assert.equal(after.hero,before.hero);assert(after.triangles<before.triangles-39000);assert(after.calls<=before.calls);
  results.push({label,before,after,instances:fixture.batches.map(mesh=>[mesh.material.name,mesh.count])});for(const original of originals)visibleOriginals(original);
 }
 t.diagnostic(JSON.stringify({scope:'Actual Three geometry submission inventory; no WebGL/GPU timing or visual-pass claim',results}));
 fixture.town.staticCulling.restore();assert.deepEqual(fixture.batches.map(mesh=>[mesh.material.name,mesh.count,triangles(mesh),signature(mesh)]),FIXTURES);
});

test('all six planes retain tangent geometry and an outward margin, while wholly distant instances can be omitted',t=>{
 const tangents=smallBatch(t,[[2.5,0,-5.5],[-2.5,0,-5.5],[0,2.5,-5.5],[0,-2.5,-5.5],[0,0,-.5],[0,0,-10.5]].map(position=>({position})));
 tangents.culling.update(orthographic());assert.deepEqual(visibleOriginals(tangents.original),[0,1,2,3,4,5],'Geometry exactly touching each clipping plane must remain');
 const r=Math.sqrt(3)/2+LATCHFORD_STATIC_CULL_MARGIN,epsilon=.0001,records=[];
 for(const delta of [-epsilon,epsilon])for(const [axis,sign,boundary] of [[0,1,2],[0,-1,2],[1,1,2],[1,-1,2],[2,1,-1],[2,-1,10]]){
  const position=[0,0,-5.5];position[axis]=axis===2&&sign===1?-1+r+delta:sign*(boundary+r+delta);records.push({position});
 }
 const {mesh,culling,original}=smallBatch(t,records);culling.update(orthographic());assert.equal(mesh.count,6);assert.deepEqual(visibleOriginals(original),[0,1,2,3,4,5]);
});

test('near-plane crossing geometry remains even when its centre is behind the camera',t=>{
 const {culling,original}=smallBatch(t,[{position:[0,0,.5],scale:[1,1,4]},{position:[0,0,6]}]);culling.update(orthographic());assert.deepEqual(visibleOriginals(original),[0]);
});

test('rotation away and all-visible return restore every original matrix/color without reconstructing geometry',t=>{
 const {mesh,culling,original}=smallBatch(t,[{position:[0,0,-5]},{position:[0,0,5]},{position:[20,0,0],rotation:[.2,.7,.1],scale:[1,2,3]},{position:[-20,0,0]}]);
 const camera=orthographic();culling.update(camera);assert.deepEqual(visibleOriginals(original),[0]);camera.lookAt(0,0,1);culling.update(camera);assert.deepEqual(visibleOriginals(original),[1]);
 const all=new T.OrthographicCamera(-100,100,100,-100,.1,200);all.position.set(0,0,100);all.lookAt(0,0,0);culling.update(all);assert.equal(mesh.count,4);assert.deepEqual(mesh.instanceMatrix.array,original.matrices);assert.deepEqual(mesh.instanceColor.array,original.colors);
 assert.equal(mesh.geometry,original.geometry);assert.equal(mesh.material,original.material);assert(mesh.boundingSphere.equals(original.sphere));
});

test('fixed views and changed views with the same selection cause no repeated instance-buffer uploads',t=>{
 const {mesh,culling,original}=smallBatch(t,[{position:[20,0,-5]},{position:[0,0,-5]},{position:[-20,0,-5]}]);const camera=orthographic();culling.update(camera);assert.deepEqual(visibleOriginals(original),[1]);
 const versions=[mesh.instanceMatrix.version,mesh.instanceColor.version];for(let i=0;i<30;i++)assert.equal(culling.update(camera),false);
 camera.position.x=.01;assert.equal(culling.update(camera),false);assert.deepEqual([mesh.instanceMatrix.version,mesh.instanceColor.version],versions);
 camera.left=-30;camera.right=30;camera.updateProjectionMatrix();assert.equal(culling.update(camera),true);assert.equal(mesh.count,3);assert.deepEqual(mesh.instanceMatrix.array,original.matrices);assert.deepEqual(mesh.instanceColor.array,original.colors);
 const restored=[mesh.instanceMatrix.version,mesh.instanceColor.version];culling.update(camera);assert.deepEqual([mesh.instanceMatrix.version,mesh.instanceColor.version],restored);
});

test('actual changed parent/world transforms update bounds even with an unchanged camera',t=>{
 const {mesh,culling,original}=smallBatch(t,[{position:[0,0,-5]},{position:[20,0,-5]}]);const parent=new T.Group();parent.add(mesh);const camera=orthographic();culling.update(camera);assert.deepEqual(visibleOriginals(original),[0]);
 parent.position.x=-20;culling.update(camera);assert.deepEqual(visibleOriginals(original),[1]);parent.position.x=0;culling.update(camera);assert.deepEqual(visibleOriginals(original),[0]);
});

test('an independent geometry-plane oracle finds no removed potentially visible source instance across camera/viewport poses',t=>{
 const {scene,batches,town}=fixtureTown(t),originals=batches.map(snapshot),matrix=new T.Matrix4(),world=new T.Matrix4(),vertex=new T.Vector3();let candidates=0;
 for(const [x,n] of [[-120,-11],[-120,-5.44],[-126,-3],[-114,-3],[-126,5],[-114,5],[-120,11],[90,-90]])for(const [orbit,aspect] of [[0,430/920],[Math.PI/2,1],[Math.PI,920/430],[Math.PI*1.5,.3]]){
  const camera=new T.PerspectiveCamera(58,aspect,.08,650);camera.position.set(x+Math.sin(orbit)*10.4,5.2,-n+Math.cos(orbit)*10.4);camera.lookAt(x,1.3,-n);town.staticCulling.update(camera);scene.updateMatrixWorld(true);
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  for(const original of originals){const selected=new Set(visibleOriginals(original)),positions=original.geometry.attributes.position;
   for(let i=0;i<original.count;i++){
    matrix.fromArray(original.matrices,i*16);world.multiplyMatrices(original.mesh.matrixWorld,matrix);let outside=false;
    for(const plane of frustum.planes){let allOutside=true;for(let v=0;v<positions.count;v++){vertex.fromBufferAttribute(positions,v).applyMatrix4(world);if(plane.distanceToPoint(vertex)>=0){allOutside=false;break;}}if(allOutside){outside=true;break;}}
    if(!outside){candidates++;assert(selected.has(i),'A potentially intersecting original geometry was omitted: '+original.mesh.material.name+' '+i);}
   }
  }
 }
 assert(candidates>1000,'The geometry oracle must exercise a substantial visible sample');town.staticCulling.restore();assert.deepEqual(batches.map(mesh=>[mesh.material.name,mesh.count,triangles(mesh),signature(mesh)]),FIXTURES);
});

test('invalid projection fails open and disposal leaves GPU resource ownership with the scene',t=>{
 const {mesh,culling,original}=smallBatch(t,[{position:[20,0,-5]},{position:[0,0,-5]}]);const camera=orthographic();let disposed=0;for(const resource of [mesh,mesh.geometry,mesh.material])resource.addEventListener('dispose',()=>disposed++);
 culling.update(camera);assert.equal(mesh.count,1);camera.projectionMatrix.elements[0]=NaN;culling.update(camera);assert.equal(mesh.count,2);assert.deepEqual(mesh.instanceMatrix.array,original.matrices);assert.deepEqual(mesh.instanceColor.array,original.colors);
 camera.updateProjectionMatrix();culling.update(camera);assert.equal(mesh.count,1);culling.dispose();culling.dispose();assert.equal(disposed,0);assert.equal(culling.update(camera),false);assert.equal(culling.restore(),false);
});

test('production compacts only settlement static batches after the current camera pose and before its actual draw',()=>{
 assert(source.includes('staticCulling:createLatchfordStaticCulling(scene.children.filter(o=>o.isInstancedMesh))'));
 const tickStart=source.indexOf('const tick=frameGuard.wrap(now=>{');assert(tickStart>=0);const tick=source.slice(tickStart);const poseAt=tick.indexOf('camera.lookAt(look)'),cullAt=tick.indexOf('staticCulling.update(camera)'),drawAt=tick.indexOf('renderer.render(scene,camera)');assert(poseAt>=0&&poseAt<cullAt&&cullAt<drawAt);
 const retire=source.indexOf('const owned=staticCulling;staticCulling=null;owned?.dispose();'),drain=source.indexOf('()=>meshResources.dispose()');assert(retire>=0&&drain>retire);
});

// Exercise the pinned Three upload implementation with a byte-copying GL sink.
// This proves pending ranges reach the draw's active slots, not GPU speed.
function staticUploadSink(){
 const vendor=fs.readFileSync(new URL('vendor/build/three.module.js',publicRoot),'utf8');
 const start=vendor.indexOf('function WebGLAttributes( gl )'),end=vendor.indexOf('var alphahash_fragment',start);
 assert(start>=0&&end>start,'Pinned Three upload implementation not found');
 let bound,bytes=0,fullBytes=0,calls=0;
 const gl={FLOAT:5126,ARRAY_BUFFER:34962,createBuffer:()=>({}),bindBuffer:(type,buffer)=>{bound=buffer;},bufferData:(type,array)=>{bound.data=array.slice();},bufferSubData:(type,offset,array,from=0,count=array.length-from)=>{bound.data.set(array.subarray(from,from+count),offset/array.BYTES_PER_ELEMENT);bytes+=count*array.BYTES_PER_ELEMENT;calls++;}};
 const uploader=new Function('gl',vendor.slice(start,end)+';return WebGLAttributes(gl);')(gl);
 return {upload(attribute,visible){
  const prior=uploader.get(attribute);if(prior&&prior.version<attribute.version)fullBytes+=attribute.array.byteLength;
  uploader.update(attribute,gl.ARRAY_BUFFER);
  assert.deepEqual(uploader.get(attribute).buffer.data.subarray(0,visible*attribute.itemSize),attribute.array.subarray(0,visible*attribute.itemSize),'Submitted GPU slots differ from the current CPU matrix/color data');
 },stats:()=>({bytes,fullBytes,calls})};
}

test('static culling uploads bounded dirty matrix/color ranges across moving cameras, skipped draws and restore',t=>{
 const {scene,town,batches}=fixtureTown(t),sink=staticUploadSink(),camera=new T.PerspectiveCamera(58,430/920,.08,650),culling=town.staticCulling;
 const full=batches.map(mesh=>({matrix:mesh.instanceMatrix.array.slice(),color:mesh.instanceColor?.array.slice()}));
 const flush=()=>{for(const mesh of batches){if(!mesh.count)continue;sink.upload(mesh.instanceMatrix,mesh.count);if(mesh.instanceColor)sink.upload(mesh.instanceColor,mesh.count);}};
 const view=(x,n,angle,arm)=>{camera.position.set(x+Math.sin(angle)*arm,5.2,-n+Math.cos(angle)*arm);camera.lookAt(x,1.3,-n);scene.updateMatrixWorld(true);culling.update(camera);};
 flush(); // First allocations are always full, and not part of the optimization.
 for(let i=0;i<240;i++){
  const angle=i*Math.PI/60,x=-120+Math.sin(i/17)*8,n=-3+Math.cos(i/13)*10;
  camera.aspect=i%2?430/920:320/740;camera.updateProjectionMatrix();view(x,n,angle,6.2+(i%11)/3);
  if(i%5===0)continue; // Leave pending writes unconsumed for the next cull.
  if(i%11===0){view(x+30,n+40,-angle,10.4);}
  flush();
 }
 // A renderer may skip every slot of a batch before it becomes visible again.
 view(100000,100000,0,6.2);flush();view(-120,-11,0,10.4);flush();
 // Restore with pending changes, then fail-open on non-finite camera data.
 view(-120,5.2,Math.PI,6.2);culling.restore();flush();
 view(-120,-11,0,10.4);camera.projectionMatrix.elements[0]=NaN;culling.update(camera);flush();
 for(let i=0;i<batches.length;i++){const mesh=batches[i];assert.equal(mesh.count,full[i].matrix.length/16);assert.deepEqual(mesh.instanceMatrix.array,full[i].matrix);if(full[i].color)assert.deepEqual(mesh.instanceColor.array,full[i].color);assert.equal(mesh.instanceMatrix.updateRanges.length,0);}
 const stats=sink.stats();t.diagnostic(JSON.stringify({scope:'Pinned Three GL byte-copy sink, not FPS',...stats}));
 assert(stats.fullBytes>0&&stats.calls>0);assert(stats.bytes<stats.fullBytes,'Moving-camera culling still uploads the entire static instance arrays');
});


// The block's conservative positive-plane proof must also be reusable by
// its individual spheres. Count only actual narrow-phase plane predicates;
// the independent oracle below still evaluates every original sphere.
test('static block plane proofs reduce narrow-phase work without changing any selected instance',t=>{
 const metrics={spheres:0},start=source.indexOf('export const LATCHFORD_STATIC_CULL_MARGIN'),end=source.indexOf('/** Reveal only upper walls',start);
 assert(start>=0&&end>start);
 const predicate='if(n.x*bounds[b]+n.y*bounds[b+1]+n.z*bounds[b+2]+plane.constant < -bounds[b+3])';
 const raw=source.slice(start,end).replaceAll('export ','');assert.equal(raw.split(predicate).length,2);
 const instrumented=raw.replace(predicate,predicate.replace('if(','if(++metrics.spheres&&'));
 const createCulling=new Function('T','metrics',instrumented+';return createLatchfordStaticCulling;')(T,metrics);
 const {layout,batches,town}=fixtureTown(t,{createCulling}),originals=batches.map(snapshot),matrix=new T.Matrix4(),world=new T.Matrix4(),box=new T.Box3(),sphere=new T.Sphere();
 const bounds=originals.map(original=>{
  original.mesh.updateWorldMatrix(true,false);
  return Array.from({length:original.count},(_,i)=>{
   matrix.fromArray(original.matrices,i*16);world.multiplyMatrices(original.mesh.matrixWorld,matrix);
   box.copy(original.geometry.boundingBox).applyMatrix4(world).getBoundingSphere(sphere);
   return [sphere.center.x,sphere.center.y,sphere.center.z,sphere.radius+LATCHFORD_STATIC_CULL_MARGIN];
  });
 });
 let poses=0;
 for(const [x,n] of [[-120,-11],...LATCHFORD_STATIONS.map(s=>s.at.slice(0,2)),...layout.buildings.map(b=>b.center_m)])for(const aspect of [430/920,16/9])for(let i=0;i<8;i++){
  const angle=i*Math.PI/4,camera=new T.PerspectiveCamera(58,aspect,.08,650);
  camera.position.set(x+10.4*Math.sin(angle),5.2,-n+10.4*Math.cos(angle));camera.lookAt(x,1.3,-n);town.staticCulling.update(camera);
  camera.updateWorldMatrix(true,false);const planes=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),camera.coordinateSystem,camera.reversedDepth).planes;
  for(let j=0;j<originals.length;j++){
   const {mesh,matrices,colors}=originals[j];let slot=0;
   for(let k=0;k<bounds[j].length;k++){
    const [x,y,z,r]=bounds[j][k];if(planes.some(p=>p.normal.x*x+p.normal.y*y+p.normal.z*z+p.constant < -r))continue;
    assert.deepEqual(mesh.instanceMatrix.array.subarray(slot*16,slot*16+16),matrices.subarray(k*16,k*16+16));
    if(colors)assert.deepEqual(mesh.instanceColor.array.subarray(slot*3,slot*3+3),colors.subarray(k*3,k*3+3));slot++;
   }
   assert.equal(mesh.count,slot);
  }
  poses++;
 }
 assert.equal(poses,864);t.diagnostic(JSON.stringify({poses,narrowPhasePlanes:metrics.spheres}));
 // Unchanged binary classifier: 3,060,786 tests. Keep this work limit
 // deterministic, independent of host clock speed or rendering hardware.
 assert(metrics.spheres<2100000,'Static blocks repeated resolved plane tests');
 town.staticCulling.restore();for(const {mesh,matrices,colors,count} of originals){assert.equal(mesh.count,count);assert.deepEqual(mesh.instanceMatrix.array,matrices);if(colors)assert.deepEqual(mesh.instanceColor.array,colors);}
});

test('diagonal static bounds use two corners with the same Three box and sphere, unusual transforms retain full path',()=>{
 const box=new T.Box3(),expected=new T.Box3(),a=new T.Vector3(),b=new T.Vector3(),object=new T.Object3D();
 let state=123,reads=0;
 const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
 const apply=T.Vector3.prototype.applyMatrix4;
 try{
  for(let i=0;i<2400;i++){
   const p=[random()*40-20,random()*40-20,random()*40-20],q=p.map(x=>x+random()*20);
   const source=new T.Box3(new T.Vector3(...p),new T.Vector3(...q));
   object.position.set(random()*400-200,random()*40-20,random()*400-200);
   object.scale.set(random()*10-5,random()*10-5,random()*10-5);
   object.rotation.set(0,i%8===0?random()*6:0,0);object.updateMatrix();
   const matrix=object.matrix.clone();
   if(i%13===0)matrix.elements[3]=.0001;
   if(i%17===0)matrix.elements[4]=.2;
   const oracle=expected.copy(source).applyMatrix4(matrix);
   reads=0;T.Vector3.prototype.applyMatrix4=function(m){reads++;return apply.call(this,m);};
   const actual=staticInstanceBounds(box,source,matrix,a,b);
   T.Vector3.prototype.applyMatrix4=apply;
   assert(actual.equals(oracle));
   assert(actual.getBoundingSphere(new T.Sphere()).equals(oracle.getBoundingSphere(new T.Sphere())));
   assert.equal(reads,(i%8===0||i%13===0||i%17===0)?8:2);
  }
  const empty=new T.Box3();
  assert(staticInstanceBounds(box,empty,new T.Matrix4(),a,b).isEmpty());
 }finally{T.Vector3.prototype.applyMatrix4=apply;}
});
