/* CPU equivalence for terrain-row caching. Does not establish native FPS or pixel QA. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const root=path.join(__dirname,'../public/blackroot');
const source=fs.readFileSync(process.env.MADGER_RENDERER_SOURCE||path.join(root,'renderer.mjs'),'utf8');
// Frozen pre-cache loop from commit 004fc8c5b2867c7101d787a2063455815806d985.
// Independent reference prevents the candidate implementation redefining its oracle.
const referenceBody="    const gapRows=new Map();\n    const vertices=this.terrain.geometry.attributes.position,uv=this.terrain.geometry.attributes.uv,tint=this.terrain.geometry.attributes.color;\n\n    for(let i=0;i<vertices.count;i++){\n      const x=vertices.getX(i),z=vertices.getZ(i)-84,d=terrainAnchor-z;\n      const paths=roadsAt(d).map(r=>({...r,centre:r.centre+curve(travel)})),near=nearestRoad(paths,x),centre=near.centre,lateral=Math.abs(x-centre);\n      const localBiome=terrainBiome(this.worldPresets,near.route);\n      this.trailTint.set(localBiome==='cavern'?'#80746D':localBiome==='ruins'?'#A19782':'#B5A184');\n      this.mossTint.set(localBiome==='cavern'?'#52605D':localBiome==='ruins'?'#6A7967':'#4C6648');\n      const shoulder=Math.max(0,lateral-near.halfWidth);\n      if(!gapRows.has(d))gapRows.set(d,(this.gaps||[]).filter(o=>Math.abs(o.d-d)<2.8));\n      const inGap=gapRows.get(d).some(o=>o.route===near.route&&Math.abs(x-centre-o.lane*2.15)<1.55);\n      // Authored profiles shape each route while preserving the three flat\n      // gameplay lanes and original collision gap depth.\n      vertices.setY(i,roadSurfaceHeight(terrainProfile(this.worldPresets,near.route),near,x,d,Boolean(inGap)));\n      uv.setXY(i,x*.18,d*.18);\n      this.soilTint.copy(this.trailTint).lerp(this.mossTint,smooth(shoulder/1.7));\n      this.soilTint.multiplyScalar(.94+.055*Math.sin(d*.63+x*.55)+.035*Math.cos(x*.36-d*.29));\n      tint.setXYZ(i,this.soilTint.r,this.soilTint.g,this.soilTint.b);\n    }\n";
const start=source.indexOf('    const routeStyles=new Map()'),end=source.indexOf('    vertices.needsUpdate=uv.needsUpdate=tint.needsUpdate=true;',start);
assert(start>=0&&end>start,'Terrain update block exists');
const parameters=['travel','terrainAnchor','roadsAt','curve','nearestRoad','terrainBiome','terrainProfile','roadSurfaceHeight','smooth','T'];
const reference=new Function(...parameters,referenceBody),candidate=new Function(...parameters,source.slice(start,end));
const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
const smooth=v=>{const x=Math.max(0,Math.min(1,v));return x*x*(3-2*x)};
test('terrain row cache preserves exact Three geometry and colors across routes and changing presets',async()=>{
 const T=await import(pathToFileURL(process.env.MADGER_THREE_CORE_SOURCE||path.join(root,'vendor/build/three.core.js')).href);
 const normalStart=source.indexOf('export function rebuildTerrainNormals('),normalEnd=source.indexOf('/** Cluster dense scans',normalStart);
 assert(normalStart>=0&&normalEnd>normalStart);
 const rebuildTerrainNormals=new Function('T',source.slice(normalStart,normalEnd).replace('export function','function')+'\nreturn rebuildTerrainNormals;')(T);
 const terrain=await import(pathToFileURL(path.join(root,'terrain.mjs')).href);
 const {legacyCharacters}=await import(pathToFileURL(path.join(root,'characters.mjs')).href);
 const bridge=legacyCharacters(class {});
 const originalPresets=JSON.parse(fs.readFileSync(path.join(root,'world-presets.json'),'utf8'));
 const families={rootway:['rootway','mosswalk','root-arch','log-crossing'],ridge:['ridge','causeway','watchtower','gearworks'],deep:['deep','mudslide','crystal-vein','ancient-vault']};
 const distances=[0,53,63,82,119,134,139,139.9,140,140.1,150,218,449.9,450,454.9,455,455.1,479,480,680,899.9,900,1079];
 let cases=0,beforeRoads=0,afterRoads=0,beforeProfiles=0,afterProfiles=0;
 function fixture(){
  const geometry=new T.PlaneGeometry(100,205,56,96);geometry.rotateX(-Math.PI/2);
  geometry.setAttribute('color',new T.BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3));
  return {terrain:{geometry},trailTint:new T.Color(),mossTint:new T.Color(),soilTint:new T.Color(),worldPresets:structuredClone(originalPresets),gaps:[]};
 }
 function execute(fn,target,run,travel){
  const rowCache=new Map(),counts={roads:0,profiles:0};
  const roadsAt=d=>{counts.roads++;if(!rowCache.has(d))rowCache.set(d,terrain.visibleRoads(run,d,bridge.pathOffset,bridge.pathHeight,bridge.pathWidth).map(r=>({...r,centre:r.centre+curve(d)-curve(travel)})));return rowCache.get(d)};
  fn.call(target,travel,Math.floor(travel/(205/96))*(205/96),roadsAt,curve,terrain.nearestRoad,terrain.terrainBiome,
   (...args)=>{counts.profiles++;return terrain.terrainProfile(...args)},terrain.roadSurfaceHeight,smooth,T);
  if(fn===candidate)rebuildTerrainNormals(target.terrain.geometry);
  else target.terrain.geometry.computeVertexNormals();
  return counts;
 }
 function compare(a,b,run,travel){
  const unchanged=JSON.stringify(run),left=execute(reference,a,run,travel),right=execute(candidate,b,run,travel);
  for(const key of ['position','normal','uv','color'])assert.deepEqual(b.terrain.geometry.attributes[key].array,a.terrain.geometry.attributes[key].array,key+' '+run.route+' '+travel);
  assert.equal(JSON.stringify(run),unchanged);
  assert.equal(left.roads,5529);assert.equal(right.roads,97);
  assert.equal(left.profiles,5529);assert(right.profiles>=1&&right.profiles<=7);
  assert.deepEqual(b.soilTint,a.soilTint);
  beforeRoads+=left.roads;afterRoads+=right.roads;beforeProfiles+=left.profiles;afterProfiles+=right.profiles;cases++;
 }
 for(const route of Object.keys(originalPresets.routes))for(const travel of distances){
  const majorPath=Object.keys(families).find(f=>families[f].includes(route))||'deep';
  const run={route,majorPath},a=fixture(),b=fixture();
  const gaps=Object.keys(originalPresets.routes).flatMap(route=>[-1,0,1].map(lane=>({route,lane,d:Math.floor(travel)+4})));
  a.gaps=structuredClone(gaps);b.gaps=structuredClone(gaps);compare(a,b,run,travel);
  // Reuse both renderers after replacing/mutating authoring inputs: caches
  // belong to one rebuild and may not retain a previous route or preset.
  for(const target of [a,b]){
   for(const [name,p] of Object.entries(target.worldPresets.terrainProfiles))target.worldPresets.terrainProfiles[name]={...p,bank:2.7,ripple:.23,frequency:.41,strata:.86};
   target.worldPresets.routes={...target.worldPresets.routes,rootway:['cavern'],ridge:['forest'],deep:['ruins']};
   target.gaps=[];
  }
  compare(a,b,{route:route==='hollow'?'grotto':route,majorPath:'ridge'},travel+2.2);
  a.terrain.geometry.dispose();b.terrain.geometry.dispose();
 }
 // An overridden accessor is observable behavior, not a raw-array fast
 // path. The existing independent oracle still decides every attribute.
 const fallbackA=fixture(),fallbackB=fixture(),fallbackUV=fallbackB.terrain.geometry.attributes.uv;
 const setXY=fallbackUV.setXY;let fallbackCalls=0;
 fallbackUV.setXY=function(...args){fallbackCalls++;return setXY.apply(this,args);};
 compare(fallbackA,fallbackB,{route:'main',majorPath:'rootway'},60);
 assert.equal(fallbackCalls,5529,'overridden setter must be called for every vertex');
 fallbackA.terrain.geometry.dispose();fallbackB.terrain.geometry.dispose();
 assert(afterRoads*57===beforeRoads);assert(afterProfiles<beforeProfiles/100);
 console.log(JSON.stringify({terrainCacheEquivalence:{cases,vertices:5529,rows:97,beforeRoads,afterRoads,beforeProfiles,afterProfiles,exactAttributes:['position','normal','uv','color'],nativeFrameRateClaim:false}}));
});

test('failed terrain normal rebuild cannot retain a previously successful anchor',async()=>{
 const T=await import(pathToFileURL(path.join(root,'vendor/build/three.core.js')).href);
 const originalWindow=globalThis.window;
 globalThis.window={};
 let geometry,material;
 try{
  const {ForestRenderer}=await import(pathToFileURL(process.env.MADGER_RENDERER_SOURCE||path.join(root,'renderer.mjs')).href);
  geometry=new T.PlaneGeometry(100,205,56,96);geometry.rotateX(-Math.PI/2);
  geometry.setAttribute('color',new T.BufferAttribute(new Float32Array(geometry.attributes.position.count*3),3));
  material=new T.MeshStandardMaterial();const mesh=new T.Mesh(geometry,material),scene=new T.Scene();
  scene.fog=new T.FogExp2();scene.background=new T.Color();
  const fixture={run:{board:'overgrown',route:'main',majorPath:'rootway',mode:'running',time:0},stats:{},terrain:mesh,soilTint:new T.Color(),worldPresets:{},gaps:[],ground:{normalScale:new T.Vector2(1,1)},stone:{normalScale:new T.Vector2(1,1)},trees:{count:0},shafts:{count:0},scanBatches:[],cavernVault:{update(){}},ruins:{update(){}},backdrop:{update(){}},scene,hemi:{},sun:new T.DirectionalLight(),fill:new T.PointLight(),gpu:{},budget:{scenery:0},sceneryQuality:.44};
  const scan=ForestRenderer.prototype.scans,capture=()=>Object.fromEntries(['position','normal','uv','color'].map(k=>[k,geometry.attributes[k].array.slice()]));
  scan.call(fixture,82);const before=capture(),prior=fixture.terrainD,normal=geometry.computeVertexNormals;
  const fail=new Error('injected normals failure');geometry.computeVertexNormals=()=>{throw fail;};
  try{assert.throws(()=>scan.call(fixture,119),e=>e===fail);}finally{geometry.computeVertexNormals=normal;}
  assert.equal(fixture.terrainD,undefined);assert.notDeepEqual(capture().position,before.position);
  scan.call(fixture,82);assert.equal(fixture.terrainD,prior);assert.deepEqual(capture(),before);
 }finally{geometry?.dispose();material?.dispose();if(originalWindow===undefined)delete globalThis.window;else globalThis.window=originalWindow;}
});

// Fast-path parity includes degenerate topology and the original fallback.
test('terrain normals preserve Float32 bits, dirty version and generic fallback',async()=>{
 const T=await import(pathToFileURL(process.env.MADGER_THREE_CORE_SOURCE||path.join(root,'vendor/build/three.core.js')).href);
 const a=source.indexOf('export function rebuildTerrainNormals('),b=source.indexOf('/** Cluster dense scans',a);
 assert(a>=0&&b>a);
 const rebuild=new Function('T',source.slice(a,b).replace('export function','function')+'\nreturn rebuildTerrainNormals;')(T);
 const geometry=new T.PlaneGeometry(100,205,56,96);geometry.rotateX(-Math.PI/2);
 const p=geometry.attributes.position;
 for(let i=0;i<p.count;i++)p.setY(i,Math.sin(p.getX(i)*.31)*Math.cos(p.getZ(i)*.19));
 const compare=()=>{
  geometry.computeVertexNormals();
  const expected=new Uint32Array(geometry.attributes.normal.array.buffer).slice(),version=geometry.attributes.normal.version;
  rebuild(geometry);
  assert.deepEqual(new Uint32Array(geometry.attributes.normal.array.buffer),expected);
  assert.equal(geometry.attributes.normal.version,version+1);
 };
 compare();
 geometry.index.array[1]=geometry.index.array[0];compare();
 const original=geometry.computeVertexNormals;let called=0;
 geometry.computeVertexNormals=function(){called++;return original.call(this);};
 rebuild(geometry);assert.equal(called,1);geometry.dispose();
});

// Dense-scan setup optimization: exact CPU geometry, not a device load or FPS measurement.
test('scan clustering preserves topology, seam keys, vertex attributes and source disposal',async()=>{
 const T=await import(pathToFileURL(process.env.MADGER_THREE_CORE_SOURCE||path.join(root,'vendor/build/three.core.js')).href);

 // Independent original clustering implementation frozen from Build 57 c46695c.
 const reference=new Function('T',"function clusterScan(source,cell,preserveSeams=false) {\n  const positions=source.attributes.position,normals=source.attributes.normal,uvs=source.attributes.uv;\n  const cells=new Map(),remap=[],p=[],n=[],uv=[];\n  for(let i=0;i<positions.count;i++){\n    let key=[positions.getX(i),positions.getY(i),positions.getZ(i)].map(v=>Math.round(v/cell)).join(',');\n    // Adaptive solid-scan LOD must not weld opposing surfaces or UV islands.\n    if(preserveSeams)key+=':'+[\n      normals.getX(i),normals.getY(i),normals.getZ(i)\n    ].map(v=>Math.round(v*2)).join(',')+':'+[\n      uvs?.getX(i)||0,uvs?.getY(i)||0\n    ].map(v=>Math.round(v*6)).join(',');\n    if(!cells.has(key)){cells.set(key,p.length/3);p.push(positions.getX(i),positions.getY(i),positions.getZ(i));n.push(normals.getX(i),normals.getY(i),normals.getZ(i));uv.push(uvs?.getX(i)||0,uvs?.getY(i)||0);}\n    remap[i]=cells.get(key);\n  }\n  const indices=[],index=source.index,count=index?index.count:positions.count;\n  for(let i=0;i<count;i+=3){const a=remap[index?index.getX(i):i],b=remap[index?index.getX(i+1):i+1],c=remap[index?index.getX(i+2):i+2];if(a!==b&&a!==c&&b!==c)indices.push(a,b,c);}\n  const result=new T.BufferGeometry();result.setAttribute('position',new T.Float32BufferAttribute(p,3));result.setAttribute('normal',new T.Float32BufferAttribute(n,3));result.setAttribute('uv',new T.Float32BufferAttribute(uv,2));result.setIndex(indices);source.dispose();return result;\n}\nreturn clusterScan;")(T);
 const start=source.indexOf('function clusterScan('),end=source.indexOf('// Preserve the original mesh',start);
 assert(start>=0&&end>start);
 const candidate=new Function('T',source.slice(start,end)+'return clusterScan;')(T);
 const fixtures=[new T.SphereGeometry(1,160,96),new T.PlaneGeometry(4,4,128,96),new T.BoxGeometry(2,2,2,36,36,36)];
 fixtures.push(fixtures[0].toNonIndexed());
 const noUV=fixtures[1].clone();noUV.deleteAttribute('uv');fixtures.push(noUV);
 const normalized=fixtures[2].clone();
 normalized.setAttribute('normal',new T.BufferAttribute(Int16Array.from(normalized.attributes.normal.array,v=>Math.round(v*32767)),3,true));
 fixtures.push(normalized);
 const interleaved=fixtures[1].clone(),positions=interleaved.attributes.position.array,packed=new Float32Array(positions.length/3*4);
 for(let i=0;i<positions.length/3;i++)packed.set(positions.subarray(i*3,i*3+3),i*4);
 interleaved.setAttribute('position',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(packed,4),3,0));fixtures.push(interleaved);
 let cases=0,components=0;
 for(const geometry of fixtures)for(const cell of [.025,.065,.085,.12])for(const seams of [false,true]){
  const a=geometry.clone(),b=geometry.clone();let disposedA=0,disposedB=0;
  a.addEventListener('dispose',()=>disposedA++);b.addEventListener('dispose',()=>disposedB++);
  const expected=reference(a,cell,seams),actual=candidate(b,cell,seams);
  assert.equal(disposedA,1);assert.equal(disposedB,1);
  for(const key of ['position','normal','uv']){
   assert.deepEqual(actual.attributes[key].array,expected.attributes[key].array,key);
   components+=expected.attributes[key].array.length;
  }
  assert.deepEqual(actual.index.array,expected.index.array,'triangle indices');
  components+=expected.index.array.length;cases++;
  expected.dispose();actual.dispose();
 }
 fixtures.forEach(g=>g.dispose());
 assert.equal(cases,56);assert.equal(components,3948948);

});

// PBR primitive culling keeps exact affine bounds and fail-open paths.
test('PBR primitive culling preserves expanded world bounds and instance bytes',async()=>{
 const T=await import(pathToFileURL(process.env.MADGER_THREE_CORE_SOURCE||path.join(root,'vendor/build/three.core.js')).href);

 const make=method=>new Function('T','return ({'+method+'}).cullPrimitiveBatch;')(T);
 const original=make("  cullPrimitiveBatch(key,batch){\n    // The authored PBR renderer previously uploaded every gameplay primitive,\n    // even behind the camera. Scene.draw rebuilds these batches each frame.\n    // Keep shadow casters, transparent effects and mutable tail geometry intact.\n    const {mesh,count}=batch;\n    if(!count||key.startsWith('tail:')||Array.isArray(mesh.material)||mesh.material.transparent||\n      (this.sun.castShadow&&mesh.castShadow))return count;\n    const geometry=mesh.geometry;\n    if(!geometry.boundingBox)geometry.computeBoundingBox();\n    const local=geometry.boundingBox;\n    if(!local||local.isEmpty()||!local.min.toArray().every(Number.isFinite)||!local.max.toArray().every(Number.isFinite))return count;\n    const matrices=mesh.instanceMatrix.array,colors=mesh.instanceColor?.array;\n    if(colors&&mesh.instanceColor.itemSize!==3)return count;\n    const model=this.primitiveCullMatrix??=new T.Matrix4(),box=this.primitiveCullBox??=new T.Box3();\n    mesh.updateWorldMatrix(true,false);\n    let kept=0;\n    for(let i=0;i<count;i++){\n      model.fromArray(matrices,i*16).premultiply(mesh.matrixWorld);\n      const e=model.elements;\n      // Fail open on projective or malformed transforms. The world AABB\n      // encloses all eight transformed corners, including mirrored/sheared models.\n      if(e[3]===0&&e[7]===0&&e[11]===0&&e[15]===1&&e.every(Number.isFinite)){\n        box.copy(local).applyMatrix4(model).expandByScalar(.35);\n        if(!this.scanFrustum.intersectsBox(box))continue;\n      }\n      if(kept!==i){matrices.copyWithin(kept*16,i*16,(i+1)*16);if(colors)colors.copyWithin(kept*3,i*3,(i+1)*3);}\n      kept++;\n    }\n    return kept;\n  }\n");
 const start=source.indexOf('  cullPrimitiveBatch(key,batch){'),end=source.indexOf('  cullOffscreenScans(){',start);
 assert(start>=0&&end>start);
 const optimized=make(source.slice(start,end));
 let seed=96318;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const geometry=new T.BoxGeometry(2,3,4);geometry.translate(.37,-.8,1.21);
 const material=new T.MeshStandardMaterial();
 const count=512,matrices=new Float32Array(count*16),colors=new Float32Array(count*3);
 for(let i=0;i<count;i++){
  const e=new T.Matrix4().elements;
  for(const k of [0,1,2,4,5,6,8,9,10])e[k]=(random()-.5)*6;
  if(i%11===0)e[0]=e[1]=e[2]=0;
  e[12]=(random()-.5)*210;e[13]=(random()-.5)*60;e[14]=12-random()*230;
  if(i===1)e[3]=.1;
  if(i===2)e[12]=Infinity;
  if(i===3)e[5]=NaN;
  if(i===4){e[0]=-0;e[5]=0;e[10]=0;e[12]=0;e[13]=0;e[14]=-5;}
  matrices.set(e,i*16);colors.set([random(),random(),random()],i*3);
 }
 const camera=new T.PerspectiveCamera(66,1,.1,180),frustum=new T.Frustum(),vp=new T.Matrix4();
 let cases=0,compared=0,kept=0;
 const setup=(flags,parentAngle,trace=true)=>{
  const mesh=new T.InstancedMesh(geometry,material,count);
  mesh.instanceMatrix.array.set(matrices);mesh.instanceColor=new T.InstancedBufferAttribute(colors.slice(),3);
  mesh.castShadow=flags==='shadow';mesh.material=flags==='multiple'?[material]:flags==='transparent'?{transparent:true}:material;
  if(flags==='no-color')mesh.instanceColor=null;
  const parent=new T.Object3D();parent.add(mesh);
  parent.rotation.set(.21,parentAngle,.09);parent.scale.set(-1.1,.8,1.6);parent.position.set(2,1,-4);
  const observed=[];
  const state={sun:{castShadow:true},scanFrustum:{intersectsBox(box){if(trace)observed.push([...box.min.toArray(),...box.max.toArray()]);return frustum.intersectsBox(box);}}};
  return {mesh,state,observed,batch:{mesh,count}};
 };
 try{
  for(const [aspect,angle] of [[.45,0],[1,.4],[1.8,-.7],[.8,1.1],[1.2,-1.2]]){
   camera.aspect=aspect;camera.updateProjectionMatrix();camera.position.set(angle*4,3,8);camera.lookAt(0,1,-18);camera.updateMatrixWorld();
   frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   for(const flag of ['ordinary','shadow','multiple','transparent','no-color','tail']){
    const a=setup(flag,angle),b=setup(flag,angle),key=flag==='tail'?'tail:animated':'solid';
    const n=original.call(a.state,key,a.batch),m=optimized.call(b.state,key,b.batch);
    assert.equal(n,m);assert.deepEqual(a.observed,b.observed,'exact expanded world bounds');
    assert.deepEqual(a.mesh.instanceMatrix.array,b.mesh.instanceMatrix.array,'full instance transforms and order');
    assert.deepEqual(a.mesh.instanceColor?.array,b.mesh.instanceColor?.array,'full instance colors');
    if(['ordinary','no-color'].includes(flag)){assert(n>0&&n<count);assert(a.observed.length>0);}
    else{assert.equal(n,count);assert.equal(a.observed.length,0);}
    cases++;compared+=a.observed.length*6;kept+=n;
    a.mesh.dispose();b.mesh.dispose();
   }
  }
 }finally{geometry.dispose();material.dispose();}
 assert.equal(cases,30);assert(compared>29000);assert(kept>0);
 console.log('Exact PBR primitive culling: '+cases+' batches, '+compared+' expanded bound components, '+kept+' retained instances.');

});
