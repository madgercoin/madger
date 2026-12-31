const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..','public','blackroot');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'FOREST_ASSETS_PROVENANCE.json'),'utf8'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function glb(bytes){
 assert.equal(bytes.toString('ascii',0,4),'glTF','must be an actual game-ready binary glTF mesh');
 assert.equal(bytes.readUInt32LE(8),bytes.length);
 const end=20+bytes.readUInt32LE(12);
 const data=JSON.parse(bytes.subarray(20,end).toString('utf8'));
 return {materials:data.materials||[],triangles:data.meshes.flatMap(m=>m.primitives).reduce((n,p)=>n+data.accessors[p.indices].count/3,0)};
}
test('every forest scan is CC0, reduced in size and verifies against the shipped source',()=>{
 assert.equal(manifest.schema,1);assert.equal(manifest.assets.length,3);
 const budgets={island_tree_02:90000,root_cluster_01:20000,grass_medium_02:7000};
 for(const item of manifest.assets){
  assert.equal(item.license,'CC0-1.0');assert.equal(item.source,'Poly Haven');
  assert.equal(item.homepage,'https://polyhaven.com/a/'+item.id);
  assert(item.originalSourceHashes?.length>0);
  const file=path.join(root,item.optimizedFile),bytes=fs.readFileSync(file),mesh=glb(bytes);
  assert.equal(bytes.length,item.optimizedBytes,item.id);
  assert.equal(sha(bytes),item.sha256,item.id+' SHA mismatch');
  assert.equal(mesh.triangles,item.triangles,item.id+' triangle budget changed');
  assert(mesh.triangles>1000&&mesh.triangles<budgets[item.id],item.id+' exceeds mobile LOD budget');
  assert(bytes.length<item.originalSourceBytes,item.id+' not actually reduced');
  assert(mesh.materials.length>=1,item.id+' has no materials');
 }
});
test('forest pack contains identical binary LOD trees, roots and grasses with no source mesh duplicates',()=>{
 const pack=fs.readFileSync(path.join(root,'forest.pack')),header=pack.readUInt32LE(0);
 assert(header>0&&header<1000000);
 const entries=JSON.parse(pack.subarray(4,4+header).toString('utf8'));
 for(const item of manifest.assets){
  const entry=entries.find(e=>e.path===item.optimizedFile.replace(/^assets\//,''));
  assert(entry,item.id+' missing from playable forest pack');
  assert.equal(entry.length,item.optimizedBytes);
  const bytes=pack.subarray(4+header+entry.offset,4+header+entry.offset+entry.length);
  assert.equal(sha(bytes),item.sha256,item.id+' packed bytes changed');
  assert(!entries.some(e=>e.path.startsWith(item.id+'/')&&e.path.endsWith('.bin')),'raw scanner meshes must not ship');
 }
 assert(pack.length<30*1024*1024,'Web foliage package grew beyond agreed mobile download cap');
});


// CPU-only audit of the authored PBR primitive path, using shipped Three and
// the actual generated game geometry. No WebGL or Android FPS claim.
test('PBR primitive clipping preserves every visible transform and colour',async()=>{
 const {pathToFileURL}=require('node:url');
 const T=await import(pathToFileURL(path.join(root,'vendor/build/three.module.js')).href);
 const oldWindow=globalThis.window;globalThis.window={};
 let ForestRenderer,frameExpeditionLobby;
 try{({ForestRenderer,frameExpeditionLobby}=await import(pathToFileURL(path.join(root,'renderer.mjs')).href));}
 finally{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}
 const charSource=fs.readFileSync(path.join(root,'characters.mjs'),'utf8');
 const anchor='fresh:require("core").freshExpedition,';
 assert(charSource.includes(anchor));
 // Expose the real seeded course to this fixture only. No production hook.
 const {legacyCharacters}=await import('data:text/javascript;base64,'+Buffer.from(charSource.replace(anchor,anchor+'freshOvergrown:require("core").freshOvergrownExpedition,course:require("core").buildOvergrownCourse,')).toString('base64'));
 let tested=0,excluded=0,triangles=0,frames=0;
 const bytes=array=>Buffer.from(array.buffer,array.byteOffset,array.byteLength);
 const clip=new T.Matrix4();
 function audit(renderer,key,batch){
  const {mesh,count}=batch,matrices=mesh.instanceMatrix.array,colors=mesh.instanceColor?.array;
  const original=new Float32Array(matrices.subarray(0,count*16)),tints=colors&&new Float32Array(colors.subarray(0,count*3));
  const result=renderer.cullPrimitiveBatch(key,batch);
  let cursor=0;
  const g=mesh.geometry;
  if(!g.boundingBox)g.computeBoundingBox();
  mesh.updateWorldMatrix(true,false);
  const {min,max}=g.boundingBox;
  for(let i=0;i<count;i++){
   const record=original.subarray(i*16,(i+1)*16),candidate=matrices.subarray(cursor*16,(cursor+1)*16);
   if(cursor<result&&bytes(record).equals(bytes(candidate))&&(!colors||bytes(tints.subarray(i*3,(i+1)*3)).equals(bytes(colors.subarray(cursor*3,(cursor+1)*3))))){cursor++;continue;}
   assert(!mesh.material.transparent&&!(renderer.sun.castShadow&&mesh.castShadow)&&!key.startsWith('tail:'),'protected batch culled');
   const vp=new T.Matrix4().multiplyMatrices(clip,mesh.matrixWorld).multiply(new T.Matrix4().fromArray(record));
   const corners=[];
   for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z])corners.push(new T.Vector4(x,y,z,1).applyMatrix4(vp));
   assert(["x","y","z"].some(axis=>[1,-1].some(sign=>corners.every(p=>p.w+sign*p[axis]<0))),'excluded primitive intersects clip volume');
  }
  assert.equal(cursor,result,'survivor order/colour/matrix changed');
  tested+=count;excluded+=count-result;triangles+=(count-result)*(g.index?.count??g.attributes.position.count)/3;
  return result;
 }
 class CpuRenderer{
  constructor(){
   const r=Object.assign(Object.create(ForestRenderer.prototype),{scene:new T.Scene(),batches:new Map(),geometries:new Map(),materials:new Map(),textures:[],temp:new T.Matrix4(),tint:new T.Color(),stats:{},scanFrustum:new T.Frustum(),sun:{castShadow:false},authoredWorld:true,worldReady:true,sceneryBudget:0,travel:{value:0}});
   r.render=(eye,target)=>{
    const camera=new T.PerspectiveCamera(T.MathUtils.radToDeg(2*Math.atan(Math.max(Math.tan(33*Math.PI/180),Math.tan(17*Math.PI/180)/(r.aspect)))),r.aspect,.1,176);
    frameExpeditionLobby(camera,r.run.mode==='ready',r.aspect*960,960,960);
    camera.position.fromArray(eye);camera.lookAt(new T.Vector3().fromArray(target));camera.updateMatrixWorld(true);
    clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);r.scanFrustum.setFromProjectionMatrix(clip);
    for(const [key,batch] of r.batches)audit(r,key,batch);
    frames++;
   };
   return r;
  }
 }
 const bridge=legacyCharacters(CpuRenderer);
 for(const aspect of [.5,2])for(const [route,major,distance] of [['main',undefined,0],['main',undefined,99],['rootway','rootway',180],['mosswalk','rootway',538],['ridge','ridge',360],['deep','deep',380],['crystal-vein','deep',700],['causeway','ridge',820]]){
  const scene=new bridge.Scene({}),run=bridge.freshOvergrown(1369200837,'cpu-fixture');
  Object.assign(run,{mode:distance?'running':'ready',distance,route,majorPath:major,time:distance/10});
  scene.setCourse(bridge.course(run.seed,2));scene.renderer.run=run;scene.renderer.aspect=aspect;
  // The authored hero has a separate rig; the real production wrapper omits legacy hero primitives.
  scene.madger=()=>{};
  const before=JSON.stringify(run);scene.draw(run,run.time,true);assert.equal(JSON.stringify(run),before);
  for(const {mesh} of scene.renderer.batches.values())mesh.dispose();
  for(const geometry of scene.renderer.geometries.values())geometry.dispose();
  for(const material of scene.renderer.materials.values())material.dispose();
  for(const texture of scene.renderer.textures)texture.dispose();
 }
 assert.equal(frames,16);assert(excluded>0&&tested>excluded&&triangles>0);
 console.log(JSON.stringify({frames,primitiveInstances:tested,excluded,trianglesExcluded:triangles}));
 // Real generated box geometry and an explicit camera: edge, mirror/shear,
 // malformed and transparent/shadow/tail cases must fail open when needed.
 const r=new CpuRenderer(),g=r.geometry('box'),mesh=new T.InstancedMesh(g,new T.MeshBasicMaterial(),6);
 r.scene.add(mesh);mesh.castShadow=true;
 const camera=new T.PerspectiveCamera(66,1,.1,176);camera.updateMatrixWorld(true);
 clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);r.scanFrustum.setFromProjectionMatrix(clip);
 const matrices=[new T.Matrix4().makeTranslation(0,0,-6),new T.Matrix4().makeTranslation(30,0,-6),new T.Matrix4().makeTranslation(0,0,6),new T.Matrix4().makeScale(-30,1,1).setPosition(10,0,-6),new T.Matrix4().makeTranslation(0,0,-6),new T.Matrix4().makeTranslation(50,0,-6)];
 matrices[4].elements[4]=3;matrices[5].elements[3]=.1;
 const refill=()=>{matrices.forEach((m,i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,new T.Color(i/6,1-i/6,.2));});};
 const batch={mesh,count:6};refill();assert.equal(r.cullPrimitiveBatch('box:plain',batch),4);
 refill();r.sun.castShadow=true;assert.equal(r.cullPrimitiveBatch('box:plain',batch),6);
 r.sun.castShadow=false;mesh.material.transparent=true;assert.equal(r.cullPrimitiveBatch('box:plain',batch),6);
 mesh.material.transparent=false;assert.equal(r.cullPrimitiveBatch('tail:tail',batch),6);
 // A translated parent brings the previously offscreen primitive into view.
 refill();mesh.position.x=-30;const one={mesh,count:1};mesh.setMatrixAt(0,matrices[1]);assert.equal(r.cullPrimitiveBatch('box:plain',one),1);
 // Identity-world batches avoid redundant matrix multiplications. A changed
 // ancestor must invalidate the shortcut immediately, even on a reused mesh.
 const parent=new T.Group();r.scene.add(parent);parent.add(mesh);mesh.position.x=0;
 const scratch=new T.Matrix4();let multiplied=0,copied=0;
 scratch.fromArray=function(...args){copied++;return T.Matrix4.prototype.fromArray.apply(this,args);};
 scratch.premultiply=function(m){multiplied++;return T.Matrix4.prototype.premultiply.call(this,m);};
 r.primitiveCullMatrix=scratch;
 for(const [shift,expected,calls] of [[0,4,0],[-30,2,6],[0,4,0]]){
  parent.position.x=shift;refill();multiplied=0;copied=0;
  // Compare to the independent eight-corner clip-volume oracle already
  // used above, rather than accepting a change to the survivor stream.
  const kept=audit(r,'box:plain',batch);
  assert.equal(kept,expected);
  assert.equal(multiplied,calls);
  assert.equal(copied,calls,'identity-world finite records need no matrix copy');
 }
 mesh.dispose();mesh.material.dispose();g.dispose();
});


// Real shipped Three sphere transforms are the independent reference. Keep
// mirrored/sheared/projective placement, update ranges and survivor bits.
test('PBR scanned scenery culling reads original records without matrix copies',async()=>{
 const {pathToFileURL}=require('node:url');
 const T=await import(pathToFileURL(path.join(root,'vendor/build/three.module.js')).href);
 const oldWindow=globalThis.window;globalThis.window={};
 let ForestRenderer;
 try{({ForestRenderer}=await import(pathToFileURL(path.join(root,'renderer.mjs')).href));}
 finally{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;}

 const geometry=new T.BoxGeometry(2,3,4);geometry.translate(.3,-.4,.8);geometry.computeBoundingSphere();
 const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial(),512);
 const camera=new T.PerspectiveCamera(66,1,.1,176),m=new T.Matrix4(),oracle=new T.Sphere();
 const renderer=Object.assign(Object.create(ForestRenderer.prototype),{camera,scanViewProjection:new T.Matrix4(),scanFrustum:new T.Frustum(),scanInstanceMatrix:new T.Matrix4(),scanWorldSphere:new T.Sphere(),scanBatches:[{mesh,fullGeometry:geometry}],sun:{castShadow:false},stats:{}});
 for(let i=0;i<512;i++){
  m.makeScale(Math.sin(i)*2,1+i%3,.8).setPosition(Math.sin(i*1.01)*70,Math.cos(i)*5,-1-i%140);
  m.elements[4]=Math.sin(i*.01);if(i%47===0)m.elements[3]=.0002;
  mesh.setMatrixAt(i,m);
 }
 const original=mesh.instanceMatrix.array.slice(),bits=a=>new Uint32Array(a.buffer,a.byteOffset,a.length);
 const refills=()=>{mesh.count=512;mesh.instanceMatrix.array.set(original);mesh.instanceMatrix.clearUpdateRanges();};
 let copies=0,removed=0;
 const scratch=renderer.scanInstanceMatrix,read=scratch.fromArray;
 scratch.fromArray=function(...args){copies++;return read.apply(this,args);};
 for(let frame=0;frame<45;frame++){
  camera.position.set(Math.sin(frame)*20,2+frame%4,5);camera.lookAt(new T.Vector3(0,0,-30));camera.updateMatrixWorld();
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const survivors=[];
  for(let i=0;i<512;i++){
   m.fromArray(original,i*16);oracle.copy(geometry.boundingSphere).applyMatrix4(m);oracle.radius+=.35;
   if(frustum.intersectsSphere(oracle))survivors.push(...original.subarray(i*16,(i+1)*16));
  }
  const count=survivors.length/16;removed+=512-count;
  for(const fallback of [false,true]){
   refills();copies=0;
   if(fallback)mesh.getMatrixAt=function(...args){return T.InstancedMesh.prototype.getMatrixAt.apply(this,args);};
   else delete mesh.getMatrixAt;
   renderer.cullOffscreenScans();
   assert.equal(mesh.count,count);
   assert.deepEqual(bits(mesh.instanceMatrix.array.subarray(0,count*16)),bits(Float32Array.from(survivors)));
   assert.equal(renderer.stats.culledScanInstances,512-count);
   assert.equal(renderer.stats.culledScanTriangles,(512-count)*geometry.index.count/3);
   assert.deepEqual(mesh.instanceMatrix.updateRanges,count&&count<512?[{start:0,count:count*16}]:[]);
   assert.equal(copies,fallback?512:0,'ordinary scans must not copy matrix records');
  }
 }
 assert(removed>0);
 refills();mesh.castShadow=true;renderer.sun.castShadow=true;copies=0;
 renderer.cullOffscreenScans();assert.equal(mesh.count,512);assert.equal(copies,0);assert.equal(renderer.stats.culledScanInstances,0);
 mesh.dispose();mesh.material.dispose();geometry.dispose();

});
