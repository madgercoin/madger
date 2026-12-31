/* Overgrown Burrow: physically lit presentation of the existing deterministic game.
 * All scanned assets and the pinned Three renderer are served from this deployment.
 */
import * as T from './vendor/build/three.module.js';
import { GLTFLoader } from './vendor/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from './vendor/examples/jsm/loaders/RGBELoader.js';
import { legacyCharacters } from './characters.mjs?v=way04-canal-road-20261210-1';
import { mergeGeometries } from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import { adaptSceneBudget, sceneBufferSize, isActiveSceneTimingSample, hasSevereScenePressure, updateDetailTier, adaptMobileSceneBudget, readMobileSceneBudget, rememberMobileSceneBudget } from './quality.mjs';
import { terrainBiome, terrainProfile, sceneryProfile, atmosphereProfile, foliageSway, visibleRoads, nearestRoad, roadSurfaceHeight } from './terrain.mjs';
import { MadgerHero } from './madger-hero.mjs';
import { CavernVault } from './cavern-vault.mjs';
import { RuinLandmarks } from './ruin-landmarks.mjs';
import { LivingBackdrop, canopyFade, canopyWind } from './living-backdrop.mjs';
import { CausewayEnvironment, causewayFloor } from './causeway-environment.mjs';
import { CanalRoadEnvironment, canalRoadFloor } from './canal-road-environment.mjs';

const ASSETS = '/blackroot/assets/';
export async function loadForestPack(fetchPack=fetch,urlApi=URL){
 let response;
 for(let attempt=0;attempt<3;attempt++){
  response=await fetchPack('/blackroot/forest.pack?v=madger-hero-cavern-20261020-1');
  if(response.ok)break;
  if(![429,502,503,504].includes(response.status)||attempt===2)throw Error('Forest asset download: '+response.status);
  await new Promise(resolve=>setTimeout(resolve,Math.min(5000,Number(response.headers.get('Retry-After'))*1000||1000*(attempt+1))));
 }
 const buffer=await response.arrayBuffer();
 if(buffer.byteLength<6||buffer.byteLength>48*1024*1024)throw Error('Forest asset pack size is invalid');
 const header=new DataView(buffer).getUint32(0,true);
 if(header<2||header>1000000||header+4>buffer.byteLength)throw Error('Forest asset index is invalid');
 const entries=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,header))),urls=new Map();
 const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gltf:'model/gltf+json',glb:'model/gltf-binary',bin:'application/octet-stream',hdr:'application/octet-stream'};
 // Apply the existing pack-audit bounds before allocating any object URLs.
 // Reject ambiguous paths and incomplete or overlapping byte ranges atomically.
 if(!Array.isArray(entries)||entries.length<20||entries.length>=500)throw Error('Forest asset inventory is invalid');
 const seen=new Set();let cursor=0;
 for(const entry of entries){
  if(!entry||typeof entry.path!=='string'||entry.path.includes('..')||entry.path.includes('\\')||
    !entry.path.split('/').every(part=>part&&part!=='.'&&part!=='..')||seen.has(entry.path)||
    !Number.isSafeInteger(entry.offset)||entry.offset!==cursor||!Number.isSafeInteger(entry.length)||
    entry.length<=0||entry.length>16*1024*1024||4+header+cursor+entry.length>buffer.byteLength)
   throw Error('Forest asset entry is invalid');
  seen.add(entry.path);cursor+=entry.length;
 }
 if(4+header+cursor!==buffer.byteLength)throw Error('Forest asset payload is invalid');
 try{
  for(const entry of entries){
   const blob=new Blob([new Uint8Array(buffer,4+header+entry.offset,entry.length)],{type:types[entry.path.split('.').pop()]||'application/octet-stream'});
   urls.set(ASSETS+entry.path,urlApi.createObjectURL(blob));
  }
  return urls;
 }catch(error){
  // A platform allocation failure must not orphan the successful prefix,
  // and a cleanup failure must not replace the original startup error.
  for(const url of urls.values())try{urlApi.revokeObjectURL(url);}catch{}
  throw error;
 }
}
const hash = n => { const x = Math.sin(n * 127.13 + 91.7) * 43758.5453; return x - Math.floor(x); };
const curve = d => Math.sin(d / 76) * .8 + Math.sin(d / 185) * 1.1;
const smooth = v => { const x = Math.max(0, Math.min(1, v)); return x*x*(3-2*x); };
function road(s, d) {
  if(s.board==='overgrown')return bridge.pathOffset(s.route,d);
  if(s.route==='main') return 0;
  return (s.routeSide || 0)*8.5*smooth((d-s.routeStart)/24)*smooth((s.routeEnd-d)/24);
}
function matrix(x=0,y=0,z=0,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0,target=new T.Matrix4()) {
  const a=Math.cos(rx),b=Math.sin(rx),c=Math.cos(ry),d=Math.sin(ry),e=Math.cos(rz),f=Math.sin(rz);
  // Matrix4.set takes row-major arguments, preserving the previous exact
  // column-major transform without allocating an intermediate array.
  return target.set((c*e+d*b*f)*sx,(-c*f+d*b*e)*sy,d*a*sz,x,
    a*f*sx,a*e*sy,-b*sz,y,(-d*e+c*b*f)*sx,(d*f+c*b*e)*sy,c*a*sz,z,0,0,0,1);
}
const writeMatrix=matrix;
// The streamed ground uses an indexed Float32 plane. Accumulate its normals
// directly into the existing attribute, retaining Three r180's triangle order,
// Float32 rounding at every addition and normalization formula. No LOD or
// terrain/collision changes. Unusual geometry or overridden methods keep the
// original Three path (including error propagation).
export function rebuildTerrainNormals(geometry){
  const position=geometry.attributes.position,normal=geometry.attributes.normal,index=geometry.index;
  if(geometry.type!=='PlaneGeometry'||geometry.computeVertexNormals!==T.BufferGeometry.prototype.computeVertexNormals||
    !position||!normal||!index||position.itemSize!==3||normal.itemSize!==3||index.itemSize!==1||
    position.normalized||normal.normalized||index.normalized||
    position.isInterleavedBufferAttribute||normal.isInterleavedBufferAttribute||index.isInterleavedBufferAttribute||
    !(position.array instanceof Float32Array)||!(normal.array instanceof Float32Array)||
    !(index.array instanceof Uint16Array||index.array instanceof Uint32Array)||
    normal.count!==position.count||index.count%3!==0||
    position.count*3!==position.array.length||normal.count*3!==normal.array.length||index.count!==index.array.length)
    return geometry.computeVertexNormals();
  const p=position.array,n=normal.array,indices=index.array;
  n.fill(0);
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    // Preserve Three's read-before-write behavior on degenerate/repeated
    // indices and its behavior for invalid geometry via the generic fallback.
    if(a===b||a===c||b===c||a>=p.length||b>=p.length||c>=p.length)
      return geometry.computeVertexNormals();
    const cx=p[c]-p[b],cy=p[c+1]-p[b+1],cz=p[c+2]-p[b+2];
    const ax=p[a]-p[b],ay=p[a+1]-p[b+1],az=p[a+2]-p[b+2];
    const x=cy*az-cz*ay,y=cz*ax-cx*az,z=cx*ay-cy*ax;
    n[a]+=x;n[a+1]+=y;n[a+2]+=z;
    n[b]+=x;n[b+1]+=y;n[b+2]+=z;
    n[c]+=x;n[c+1]+=y;n[c+2]+=z;
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2],scale=1/(Math.sqrt(x*x+y*y+z*z)||1);
    n[i]=x*scale;n[i+1]=y*scale;n[i+2]=z*scale;
  }
  normal.needsUpdate=true;
}
/** Cluster dense scans at centimetre-scale in their normalized local space.
 * Retain authored UVs and normal maps; avoid drawing 100k triangles per stump.
 */
function clusterScan(source,cell,preserveSeams=false) {
  const positions=source.attributes.position,normals=source.attributes.normal,uvs=source.attributes.uv;
  const cells=new Map(),remap=[],p=[],n=[],uv=[];
  for(let i=0;i<positions.count;i++){
    let key=Math.round(positions.getX(i)/cell)+','+Math.round(positions.getY(i)/cell)+','+Math.round(positions.getZ(i)/cell);
    // Adaptive solid-scan LOD must not weld opposing surfaces or UV islands.
    if(preserveSeams)key+=':'+Math.round(normals.getX(i)*2)+','+Math.round(normals.getY(i)*2)+','+Math.round(normals.getZ(i)*2)+':'+Math.round((uvs?.getX(i)||0)*6)+','+Math.round((uvs?.getY(i)||0)*6);
    // Cell IDs are always nonnegative integers, so undefined is an unambiguous miss.
    let id=cells.get(key);
    if(id===undefined){id=p.length/3;cells.set(key,id);p.push(positions.getX(i),positions.getY(i),positions.getZ(i));n.push(normals.getX(i),normals.getY(i),normals.getZ(i));uv.push(uvs?.getX(i)||0,uvs?.getY(i)||0);}
    remap[i]=id;
  }
  const indices=[],index=source.index,count=index?index.count:positions.count;
  for(let i=0;i<count;i+=3){const a=remap[index?index.getX(i):i],b=remap[index?index.getX(i+1):i+1],c=remap[index?index.getX(i+2):i+2];if(a!==b&&a!==c&&b!==c)indices.push(a,b,c);}
  const result=new T.BufferGeometry();result.setAttribute('position',new T.Float32BufferAttribute(p,3));result.setAttribute('normal',new T.Float32BufferAttribute(n,3));result.setAttribute('uv',new T.Float32BufferAttribute(uv,2));result.setIndex(indices);source.dispose();return result;
}
// Preserve the original mesh and its material. Only opaque, static scanned
// solids are eligible; foliage cards, character rigs and authored landmarks
// retain their exact geometry. Build both buffers before the player can run.
function compactSolidScan(id,geometry,material){
  if(!['root_cluster_01','rock_face_02','rock_moss_set_01','dead_tree_trunk','island_tree_02'].includes(id)
    ||Array.isArray(material)||material.transparent||material.alphaTest>0
    ||geometry.groups.length||geometry.drawRange.start!==0||geometry.drawRange.count!==Infinity
    ||Object.keys(geometry.attributes).some(key=>!['position','normal','uv'].includes(key))
    ||!geometry.attributes.normal||!geometry.attributes.uv
    ||Object.keys(geometry.morphAttributes).length)return null;
  const triangleCount=g=>(g.index?.count??g.attributes.position.count)/3;
  const original=triangleCount(geometry);
  if(original<6000)return null;
  const compact=clusterScan(geometry.clone(),id==='root_cluster_01'?.065:id==='island_tree_02'?.12:.085,true);
  const reduced=triangleCount(compact);
  if(reduced<original*.15||reduced>original*.8){compact.dispose();return null;}
  return compact;
}
let bridge;
// Offset the lens for the ready screen's bottom controls. Reframe only
// the portrait lobby, independent of adaptive resolution and device DPR.
// Returning to play must restore the exact full projection before culling.
export function frameExpeditionLobby(camera,ready,w,h,cssHeight){
 if(!ready||w>=h||!(cssHeight>0)){
  if(camera.view?.enabled)camera.clearViewOffset();
  return;
 }
 const lift=Math.max(.105,Math.min(.30,452/cssHeight-.375));
 const dx=-.068*w,dy=lift*h,v=camera.view;
 if(v?.enabled&&v.fullWidth===w&&v.fullHeight===h&&v.offsetX===dx&&v.offsetY===dy)return;
 camera.setViewOffset(w,h,dx,dy,w,h);
}
export class ForestRenderer {
  constructor(gl) {
    this.gl=gl;this.authoredWorld=true; this.scene=new T.Scene(); this.scene.background=new T.Color('#7b9387');
    this.scene.fog=new T.FogExp2('#7b9387',.017);
    // Keep distant landmark crests in the camera frustum; atmospheric fog
    // still separates depth layers without a hard 145m landscape cut-off.
    this.camera=new T.PerspectiveCamera(60,1,.1,176);
    this.gpu=new T.WebGLRenderer({canvas:gl.canvas,context:gl,antialias:false,alpha:false});
    this.gpu.setPixelRatio(1); this.gpu.toneMapping=T.ACESFilmicToneMapping;
    this.gpu.toneMappingExposure=1.22; this.gpu.outputColorSpace=T.SRGBColorSpace;
    this.gpu.shadowMap.enabled=true; this.gpu.shadowMap.type=T.PCFShadowMap;
    this.hemi=new T.HemisphereLight('#c8e2e5','#343d22',2);this.scene.add(this.hemi);
    this.sun=new T.DirectionalLight('#ffe1a3',3.2);
    this.sun.position.set(-12,19,8); this.sun.castShadow=true;
    // On narrow/mobile viewports, keep physically based material/light response
    // without high-cost shadow passes or mid-run shader recompilation.
    // Wide screens can use dynamic shadows when performance permits.
    this.mobileViewport=typeof window!=='undefined' && window.matchMedia?.('(max-width: 600px)').matches;
    this.sun.shadow.mapSize.set(this.mobileViewport?512:768,this.mobileViewport?512:768);
    Object.assign(this.sun.shadow.camera,{left:-18,right:18,top:30,bottom:-22,near:1,far:85});
    this.sun.shadow.bias=-.0005;this.sun.shadow.normalBias=.035;
    this.scene.add(this.sun,this.sun.target);
    this.fill=new T.PointLight('#ffb257',13,15,2);this.fill.position.set(0,3,1);this.scene.add(this.fill);
    this.batches=new Map();this.geometries=new Map();this.materials=new Map();this.scanBatches=[];
    this.scanFrustum=new T.Frustum();this.scanViewProjection=new T.Matrix4();
    this.scanInstanceMatrix=new T.Matrix4();this.scanWorldSphere=new T.Sphere();
    this.travel={value:0};this.temp=new T.Matrix4();this.tint=new T.Color();this.stats={};
    this.run=null;this.dead=false;this.textures=[];this.quality=1;this.budget={scenery:this.mobileViewport?1:2,scale:1,fastFrames:0};this.sceneryQuality=this.mobileViewport?.7:1;
    if(this.mobileViewport){
      try{
        const remembered=readMobileSceneBudget(window.localStorage);
        if(remembered){this.budget=remembered;this.quality=remembered.scale;this.sceneryQuality=[.44,.70,1][remembered.scenery];}
      }catch{/* Rendering is independent of storage availability. */}
    }
    // Mobile viewport retains native-resolution UI and near-native 3D detail.
    // Avoid late shader recompiles from realtime shadow restoration on phones.
    this.maxSceneScale=1;
    this.frameSamples=[];this.stableFrames=0;this.renderedFrames=0;this.detailTier={high:false,fast:0,slow:0};this.lookState=null;this.lightState=null;
    // Narrow/mobile screens keep PBR directional, IBL, normal and roughness
    // lighting but never switch on an extra dynamic-shadow shader mid-run.
    // Turning shadows on after a few fast seconds caused 905ms route-entry
    // submission spikes in the actual mobile-viewport cave-choice test.
    this.sun.castShadow=!this.mobileViewport&&this.quality>=.95;
  }
  async init() {
    const worldRequest=fetch('/blackroot/world-presets.json?v=grounded-scenery-20261020-1',{cache:'force-cache'}).then(async response=>{
      if(!response.ok)throw Error('World presets: HTTP '+response.status);
      const presets=await response.json();
      if(presets?.schemaVersion!==1||!presets.routes||!presets.terrainProfiles)throw Error('Invalid world presets');
      return presets;
    }).catch(error=>{console.warn('MADGER_WORLD_PRESETS_FALLBACK',String(error));return null;});
    this.assetUrls=await loadForestPack();
    this.worldPresets=await worldRequest;
    const manager=new T.LoadingManager();manager.setURLModifier(url=>this.assetUrls.get(new URL(url,location.href).pathname)||url);
    const loader=new T.TextureLoader(manager);
    const materialSet=async (folder,name,scale)=> {
      const files=['diff','nor_gl','rough'];
      const textures=await Promise.all(files.map(key=>loader.loadAsync(ASSETS+folder+'/'+name+'_'+key+'_1k.jpg')));
      textures.forEach((t,i)=>{t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=Math.min(this.mobileViewport?6:(i===2?8:16),this.gpu.capabilities.getMaxAnisotropy());if(i===0)t.colorSpace=T.SRGBColorSpace;this.textures.push(t);});
      return {map:textures[0],normalMap:textures[1],roughnessMap:textures[2],normalScale:new T.Vector2(scale,scale)};
    };
    [this.ground,this.stone,this.bark]=await Promise.all([
      materialSet('forest_ground_04','forest_ground_04',.87),
      materialSet('aerial_grass_rock','aerial_grass_rock',.96),
      materialSet('bark_brown_02','bark_brown_02',.80),
    ]);
    const hdr=await new RGBELoader(manager).loadAsync(ASSETS+'sunrise.hdr');
    const pmrem=new T.PMREMGenerator(this.gpu);this.environment=pmrem.fromEquirectangular(hdr);
    this.scene.environment=this.environment.texture;this.scene.environmentIntensity=.32;hdr.dispose();pmrem.dispose();
    const gltf=new GLTFLoader(manager);
    const models=await Promise.all(['fern_02','rock_face_02','dead_tree_trunk','rock_moss_set_01','island_tree_02','root_cluster_01','grass_medium_02'].map(async id=>({id,model:(await gltf.loadAsync(['island_tree_02','root_cluster_01','grass_medium_02'].includes(id)?ASSETS+id+'/'+id+'_mobile.glb':ASSETS+id+'/'+id+'.gltf')).scene})));
    for(const {id,model} of models) {
      model.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(model),size=bounds.getSize(new T.Vector3()),centre=bounds.getCenter(new T.Vector3());
      const longest=Math.max(size.x,size.y,size.z);
      // Logs and rock faces are far wider than tall; height-based normalization
      // produced a canyon-sized backdrop and obscured the playable forest.
      const unit=['dead_tree_trunk','rock_face_02','rock_moss_set_01','root_cluster_01'].includes(id)?longest:size.y;
      const normalizer=new T.Matrix4().makeScale(1/unit,1/unit,1/unit);
      normalizer.multiply(new T.Matrix4().makeTranslation(-centre.x,-bounds.min.y,-centre.z));
      let rockVariant=0;
      // Material primitives of an asset share placements. Merge only identical
      // source materials after the existing transform and shader policies.
      // Keep transparent, multi-material and grouped geometry draws separate.
      const materialGroups=new Map();
      const prepareMaterial=source=>{
        const material=id==='fern_02'?new T.MeshLambertMaterial({map:source.map,color:'#a6b987',side:T.DoubleSide}):source.clone();
        const foliageCutout=['island_tree_02','grass_medium_02'].includes(id)&&material.transparent;
        if(foliageCutout){material.alphaTest=.16;material.transparent=false;material.depthWrite=true;material.alphaToCoverage=true;}
        material.envMapIntensity=.4;material.side=['fern_02','island_tree_02','grass_medium_02'].includes(id)?T.DoubleSide:T.FrontSide;
        return {material,foliageCutout};
      };
      model.traverse(node=>{if(!node.isMesh)return;
        if(id==='rock_moss_set_01'&&rockVariant++>=2)return;
        let geometry=node.geometry.clone();geometry.applyMatrix4(node.matrixWorld);geometry.applyMatrix4(normalizer);
        const materialArray=Array.isArray(node.material);
        // Preserve explicit material groups if a future asset supplies them.
        if(!materialArray&&!geometry.groups.length&&!['fern_02','island_tree_02','root_cluster_01','grass_medium_02'].includes(id))geometry=clusterScan(geometry,id==='dead_tree_trunk'?.025:id==='rock_face_02'?.045:.04);
        const convertsToOpaque=['fern_02','island_tree_02','grass_medium_02'].includes(id);
        const groupable=!materialArray&&!geometry.groups.length&&(!node.material.transparent||convertsToOpaque);
        const materialKey=groupable?node.material:node;
        let group=materialGroups.get(materialKey);
        if(!group){
          const prepared=(materialArray?node.material:[node.material]).map(prepareMaterial);
          group={material:materialArray?prepared.map(p=>p.material):prepared[0].material,
            foliageCutout:prepared.some(p=>p.foliageCutout),geometries:[]};
          materialGroups.set(materialKey,group);
        }
        group.geometries.push(geometry);
      });
      for(const {material,foliageCutout,geometries} of materialGroups.values()){
        let combined=geometries;
        if(geometries.length>1&&!Array.isArray(material)&&!material.transparent
          &&geometries.every(g=>!g.groups.length&&g.drawRange.start===0&&g.drawRange.count===Infinity)){
          const merged=mergeGeometries(geometries,false);
          // Incompatible attributes retain the original independent draws.
          if(merged){combined=[merged];geometries.forEach(geometry=>geometry.dispose());}
        }
        for(const geometry of combined){
          const mesh=new T.InstancedMesh(geometry,material,['fern_02','grass_medium_02'].includes(id)?96:32);mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
          mesh.castShadow=id==='island_tree_02'&&!foliageCutout;mesh.receiveShadow=true;mesh.frustumCulled=false;mesh.count=0;
          geometry.computeBoundingSphere();
          this.scene.add(mesh);this.scanBatches.push({id,mesh,fullGeometry:geometry,
            compactGeometry:compactSolidScan(id,geometry,material),
            sourceMeshCount:combined.length===1?geometries.length:1});
        }
      }
    }
    // Project unchanged, approved MADGER facial pixels onto the 3D head.
    // The original mascot image is included in the same prepacked asset request.
    this.buildLandscape();
    this.causeway=new CausewayEnvironment(this.scene,this.stone,this.bark,bridge.causewaySurfaceRects);
    this.canalRoad=new CanalRoadEnvironment(this.scene,this.stone,this.bark,bridge.planCanalRoadVisuals,bridge.canalRoadPalette);
    // Compile river, pavement and destination materials during loading, before
    // a timed journey can encounter their first shader/texture upload.
    this.causeway.update({distance:1000,time:0},[],1);this.causeway.root.visible=true;
    this.canalRoad.update({distance:150,seed:0,transitBoard:{id:'way04-canal-service-road',revision:1}},1);this.canalRoad.root.visible=true;
    // Gameplay masonry uses a *different* triplanar stone shader from terrain
    // and the architectural meshes. Prepare the real instanced stone variants
    // before players branch into Ruined Watchridge, not on its first running
    // frame. No route, checkpoint, physics or earned inventory is modified.
    const stoneWarmColor=[.56,.55,.53,-8];
    for(const shape of ['rock','box','cylinder','cone'])
      this.add(shape,matrix(0,0,-3,.3,.3,.3).elements,stoneWarmColor);
    for(const batch of this.batches.values()){
      batch.mesh.count=batch.count;
      batch.mesh.instanceMatrix.needsUpdate=true;
      if(batch.mesh.instanceColor)batch.mesh.instanceColor.needsUpdate=true;
    }
    // Warm hidden cave geometry, ruin masonry and every imported scenic mesh
    // BEFORE the run. New rock-face shaders/textures otherwise first upload
    // inside Ruined Watchridge, risking a 400ms safety pause on slower GPUs.
    // Keep the protective safety pause and deterministic physics unchanged.
    const vault=this.cavernVault.mesh,wasVisible=vault.visible;
    const formations=[this.cavernVault.formations.stone,this.cavernVault.formations.quartz,
      this.backdrop.hills,...this.ruins.meshes,...this.scanBatches.map(batch=>batch.mesh)];
    const oldFormationStates=formations.map(mesh=>({mesh,visible:mesh.visible,count:mesh.count}));
    vault.visible=true;
    for(const mesh of formations){
      mesh.visible=true;mesh.count=1;
      // A tiny *camera-visible* triangle is necessary for the GPU to sample
      // the material. Placing this at y=-1000 skipped fragment processing and
      // deferred texture/shader work until the first interactive route frame.
      mesh.setMatrixAt(0,new T.Matrix4().makeScale(.018,.018,.018).setPosition(0,0,-3));
      mesh.instanceMatrix.needsUpdate=true;
    }
    try {
      this.gpu.compile(this.scene,this.camera);
      // Warm the PBR shader, colour/normal/roughness samplers, and VAOs during
      // the loading phase; wait for completion *before* enabling gameplay.
      this.gpu.render(this.scene,this.camera);
      // Pre-upload the compact VAOs too, rather than compiling/uploading them
      // during a live frame on an already overloaded GPU.
      const compactBatches=this.scanBatches.filter(batch=>batch.compactGeometry);
      if(compactBatches.length){
        try{
          for(const batch of compactBatches)batch.mesh.geometry=batch.compactGeometry;
          this.gpu.render(this.scene,this.camera);
        }finally{
          for(const batch of compactBatches)batch.mesh.geometry=batch.fullGeometry;
        }
      }
      this.gl.finish?.();
    }
    catch(error) { console.warn('MADGER_CAVERN_PREWARM_FAILED',String(error)); }
    finally {
      this.causeway.root.visible=false;this.canalRoad.root.visible=false;
      vault.visible=wasVisible;
      for(const {mesh,visible,count} of oldFormationStates){mesh.visible=visible;mesh.count=count;}
      for(const batch of this.batches.values()){batch.mesh.count=0;batch.count=0;}
    }
    this.stats.assetsReady=true;
    return this;
  }
  buildLandscape() {
    const ground=new T.PlaneGeometry(100,205,56,96);ground.rotateX(-Math.PI/2);
    ground.setAttribute('color',new T.BufferAttribute(new Float32Array(ground.attributes.position.count*3),3));
    this.trailTint=new T.Color('#B3A68F');this.mossTint=new T.Color('#526747');this.soilTint=new T.Color();
    this.terrain=new T.Mesh(ground,new T.MeshStandardMaterial({...this.ground,vertexColors:true,color:'#E8DFCD',roughness:1}));
    this.terrain.receiveShadow=true;this.terrain.frustumCulled=false;this.scene.add(this.terrain);
    const tubes=[];
    const limb=(points,r)=>tubes.push(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),9,r,7,false));
    limb([[0,0,0],[.2,2,0],[-.1,5,.3],[.65,8,.1]],.32);
    for(let j=0;j<5;j++) {const a=j/5*Math.PI*2;
      limb([[Math.cos(a)*1.8,-.1,Math.sin(a)*1.8],[Math.cos(a)*.6,.3,Math.sin(a)*.6],[0,1.4,0]],.13);
      limb([[0,4.7,0],[Math.cos(a)*1.2,6.5,Math.sin(a)*1.2],[Math.cos(a)*3,7.7,Math.sin(a)*3]],.13);
    }
    this.treeGeometry=mergeGeometries(tubes);tubes.forEach(g=>g.dispose());
    this.trees=new T.InstancedMesh(this.treeGeometry,new T.MeshStandardMaterial({...this.bark,color:'#ada48c',roughness:.95}),28);
    // Retain this fallback mesh resource for compatibility, but keep the old
    // naked geometric tree skeletons invisible in the rich PBR routes.
    this.trees.count=0;this.trees.castShadow=false;this.trees.receiveShadow=true;
    this.trees.frustumCulled=false;this.scene.add(this.trees);
    const shaftMaterial=new T.MeshBasicMaterial({color:'#ffdda1',transparent:true,opacity:.035,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending});
    this.shafts=new T.InstancedMesh(new T.ConeGeometry(1,13,12,1,true),shaftMaterial,4);this.shafts.frustumCulled=false;this.scene.add(this.shafts);
    this.cavernVault=new CavernVault(this.scene,this.stone);
    this.ruins=new RuinLandmarks(this.scene,this.stone);
    // Instanced PBR far banks and gently moving layered sky are visual only.
    // Created during loading, not when the player encounters a new route.
    this.backdrop=new LivingBackdrop(this.scene,this.stone);
  }
  category(shape,c) {
    if(shape==='halo'||shape==='shadow'||shape==='shield')return shape;
    if(c[3]===-1)return 'ground';if(c[3]===-8)return 'stone';if(c[3]===-7)return 'bark';
    if(c[3]===-2)return 'water';if(c[3]===-5)return 'tail';if(c[3]===-4)return 'fur';
    if(c[3]>.1)return c[3]>.8?'glow':'luminous';
    // Existing tree and ruin pieces predate the authored material tags.
    if(c[3]===0&&c[0]>c[1]*1.5&&c[1]>c[2]*1.4&&c[0]<.4)return 'bark';
    return 'plain';
  }
  material(category) {
    if(this.materials.has(category))return this.materials.get(category);
    let m;
    if(category==='shield'){
      m=new T.MeshStandardMaterial({color:'#70e4d7',emissive:'#307b73',emissiveIntensity:.4,roughness:.2,transparent:true,depthWrite:false,opacity:.18,side:T.FrontSide});
      m.onBeforeCompile=shader=>{
        shader.vertexShader='varying vec3 vShieldNormal;varying vec3 vShieldView;\n'+shader.vertexShader;
        shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvShieldNormal=normalize(transformedNormal);vShieldView=normalize(-mvPosition.xyz);');
        shader.fragmentShader='varying vec3 vShieldNormal;varying vec3 vShieldView;\n'+shader.fragmentShader;
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>','diffuseColor.a=.025+.28*pow(1.-abs(dot(normalize(vShieldNormal),normalize(vShieldView))),2.5);\n#include <opaque_fragment>');
      };
    }else if(category==='halo'||category==='shadow') {
      const n=32,data=new Uint8Array(n*n*4);
      for(let y=0;y<n;y++)for(let x=0;x<n;x++){const i=(y*n+x)*4,a=Math.max(0,1-((x+ .5)/n*2-1)**2-((y+.5)/n*2-1)**2);data[i]=data[i+1]=data[i+2]=255;data[i+3]=Math.round(a*a*110);}
      const map=new T.DataTexture(data,n,n);map.needsUpdate=true;this.textures.push(map);
      m=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:category==='halo'?.52:.7,blending:category==='halo'?T.AdditiveBlending:T.NormalBlending,side:T.DoubleSide});
    } else {
      const maps=this[category]||{};
      m=new T.MeshStandardMaterial({color:0xffffff,roughness:category==='water'?.15:category==='fur'||category==='tail'?.95:.82,metalness:category==='water'?.35:0,...maps});
      if(category==='glow'||category==='luminous'){m.emissive.set('#d6b47b');m.emissiveIntensity=category==='glow'?1.3:.35;}
      if(['ground','stone','bark'].includes(category)) {
        m.onBeforeCompile=shader=>{
          shader.uniforms.uTravel=this.travel;shader.vertexShader='uniform float uTravel;\n'+shader.vertexShader;
          shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`#include <uv_vertex>
            vec4 materialPoint=vec4(position,1.0);
            #ifdef USE_INSTANCING
              materialPoint=instanceMatrix*materialPoint;
            #endif
            materialPoint=modelMatrix*materialPoint;
            materialPoint.x+=sin(uTravel/76.)*.8+sin(uTravel/185.)*1.1;
            materialPoint.z=uTravel-materialPoint.z;
            vec3 materialNormal=normal;
            #ifdef USE_INSTANCING
              materialNormal=mat3(instanceMatrix)*materialNormal;
            #endif
            materialNormal=abs(normalize(mat3(modelMatrix)*materialNormal));
            vec2 projectedUv=materialNormal.y>=max(materialNormal.x,materialNormal.z)?materialPoint.xz:(materialNormal.x>materialNormal.z?materialPoint.zy:materialPoint.xy);
            vec2 surfaceUv=${category==='bark'?'vec2(materialPoint.x+materialPoint.z,materialPoint.y)*.42':'projectedUv*.27'};
            vMapUv=surfaceUv;vNormalMapUv=surfaceUv;vRoughnessMapUv=surfaceUv;
          `);
        };
        m.customProgramCacheKey=()=>category;
      }
      if(category==='tail') {
        m.onBeforeCompile=shader=>{
          shader.vertexShader='varying vec3 vFurLocal;\n'+shader.vertexShader;
          shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFurLocal=position;');
          shader.fragmentShader='varying vec3 vFurLocal;\n'+shader.fragmentShader;
          shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
            float t=clamp(vFurLocal.z/1.26,0.0,1.0);
            float centre=.14*sin(t*3.14159265)+.26*t*t;
            float dorsal=smoothstep(-.03,.10,vFurLocal.y-centre);
            float chevron=sin(vFurLocal.z*18.0+abs(vFurLocal.x)*7.5);
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.72,.43,.16),smoothstep(.17,.35,chevron)*.91*dorsal);
          `);
        };
      }
    }
    this.materials.set(category,m);return m;
  }
  geometry(shape) {
    if(this.geometries.has(shape))return this.geometries.get(shape);
    const raw=bridge.geometry(shape),p=[],n=[],uv=[];
    for(let i=0;i<raw.length;i+=6){p.push(raw[i],raw[i+1],raw[i+2]);n.push(raw[i+3],raw[i+4],raw[i+5]);
      uv.push((shape==='halo'?raw[i]:raw[i])*.5+.5,(shape==='halo'?raw[i+1]:raw[i+2])*.5+.5);}
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('normal',new T.Float32BufferAttribute(n,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.computeBoundingSphere();
    this.geometries.set(shape,g);return g;
  }
  reset(){for(const b of this.batches.values())b.count=0;this.stats.instances=0;}
  add(shape,values,c) {
    const category=this.category(shape,c),key=shape+':'+category;
    // The PBR terrain and scanned foliage now replace repeated straight
    // walkway tiles, flat fake leaves and faceted synthetic green shrubs.
    // Collision logic is renderer-independent and remains unchanged.
    if(this.run?.board==='overgrown'){
      if(shape==='box'&&c[3]===-1)return;
      if(shape==='leaf'&&c[3]===0)return;
      if(shape==='rock'&&c[3]===0&&c[1]>c[0]*1.27&&c[1]>c[2]*1.09)return;
      if(shape==='rock'&&c[3]===-8&&['main','rootway','mosswalk','root-arch','log-crossing'].includes(this.run.route))return; // Forest rocks are scanned meshes, not large procedural cliff slabs.
    }
    let b=this.batches.get(key);
    if(!b){const mesh=new T.InstancedMesh(this.geometry(shape),this.material(category),64);mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;mesh.castShadow=!['halo','shadow','leaf','shield'].includes(shape);mesh.receiveShadow=!['halo','shadow','shield'].includes(shape);this.scene.add(mesh);b={mesh,count:0,capacity:64};this.batches.set(key,b);}
    if(b.count>=4096)return;
    if(b.count>=b.capacity){
      const old=b.mesh,capacity=Math.min(4096,b.capacity*2),mesh=new T.InstancedMesh(old.geometry,old.material,capacity);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      mesh.setColorAt(0,this.tint);if(old.instanceColor)mesh.instanceColor.array.set(old.instanceColor.array);
      mesh.frustumCulled=false;mesh.castShadow=old.castShadow;mesh.receiveShadow=old.receiveShadow;
      this.scene.remove(old);old.dispose();this.scene.add(mesh);b.mesh=mesh;b.capacity=capacity;
    }
    this.temp.fromArray(values);b.mesh.setMatrixAt(b.count,this.temp);
    // Scanned diffuse maps already contain surface color. Tint lightly to retain route identity.
    this.tint.setRGB(...(['ground','stone','bark'].includes(category)?[.86,.91,.84]:c.slice(0,3)));
    b.mesh.setColorAt(b.count,this.tint);b.count++;
  }
  shape(shape,c,x,y,z,sx=1,sy=1,sz=1,rx=0,ry=0,rz=0,parent){const m=matrix(x,y,z,sx,sy,sz,rx,ry,rz,this.shapeMatrix??=new T.Matrix4());if(parent)m.premultiply(this.temp.fromArray(parent));this.add(shape,m.elements,c);}
  updateTail(time,bank){const g=this.geometry('tail'),raw=bridge.tailGeometry(time,bank),p=g.attributes.position,n=g.attributes.normal;
    for(let i=0,j=0;i<raw.length;i+=6,j+=3){p.array[j]=raw[i];p.array[j+1]=raw[i+1];p.array[j+2]=raw[i+2];n.array[j]=raw[i+3];n.array[j+1]=raw[i+4];n.array[j+2]=raw[i+5];}p.needsUpdate=n.needsUpdate=true;}
  scans(travel) {
    const s=this.run;if(!s)return;
    const causeway=s.transitBoard?.id==='way02-raised-causeway'&&s.transitBoard.revision===1;
    const canalRoad=s.transitBoard?.id==='way04-canal-service-road'&&s.transitBoard.revision===1;
    if(s.transitBoard!==undefined){
      const board=s.transitBoard,keys=board&&typeof board==='object'&&!Array.isArray(board)?Object.keys(board):[];
      if((!causeway&&!canalRoad)||keys.length!==2||!keys.includes('id')||!keys.includes('revision'))throw Error('Unsupported transit environment.');
      if((causeway&&!this.causeway)||(canalRoad&&!this.canalRoad))throw Error('The transit environment is not ready.');
    }
    if(this.causeway)this.causeway.root.visible=causeway;
    if(this.canalRoad)this.canalRoad.root.visible=canalRoad;
    if(causeway||canalRoad){
      // Keep the old forest and its twelve fork surfaces intact but hidden on
      // this independently versioned, main-only regional transit challenge.
      this.terrain.visible=false;this.trees.count=0;this.shafts.count=0;
      for(const {mesh} of this.scanBatches)mesh.count=0;
      this.cavernVault.update(s,travel,road,curve);this.ruins.update(s,travel,road,curve,()=>0,s.time||0,this.sceneryQuality);
      this.backdrop.update({biome:'ruins',travel,time:s.time||0,quality:this.sceneryQuality,chamber:false,centre:d=>curve(d)-curve(travel),landforms:false});
      // The board owns its environment, even with an injected sky adapter.
      this.backdrop.hills.count=0;this.backdrop.stats.landforms=0;
      if(causeway)this.causeway.update(s,this.course||[],this.sceneryQuality);
      else this.canalRoad.update(s,this.sceneryQuality);
      const sky=canalRoad?'#c7d2c0':'#b6cdd0';
      this.scene.fog.color.set(sky);this.scene.background.set(sky);this.scene.fog.density=.0085;
      this.hemi.intensity=2.15;this.sun.intensity=3.0;this.scene.environmentIntensity=.42;this.gpu.toneMappingExposure=1.12;
      this.sun.position.set(-14,22,12);this.sun.target.position.set(0,0,-18);this.fill.position.set(0,3,-3);this.fill.color.set('#f0c98c');this.fill.intensity=8;
      Object.assign(this.stats,{biome:canalRoad?'service-road':'river',route:s.route,terrainMaterial:canalRoad?'canal-earth-gravel':'causeway-stone',terrainProfileLoaded:false,sceneryProfileLoaded:false,atmosphereProfileLoaded:false,groundedSceneryInstances:0,transitBoard:{...s.transitBoard},causeway:causeway?this.causeway.stats:null,canalRoad:canalRoad?this.canalRoad.stats:null});
      return;
    }
    this.stats.transitBoard=null;this.stats.causeway=null;this.stats.canalRoad=null;
    const biome=terrainBiome(this.worldPresets,s.route);
    let anchored=0;
    const roadRows=new Map(),scanWorldRows=new Map(),surfaceProfiles=new Map(),bankCandidates=new Map(),scanCurve=curve(travel);
    const roadsAt=d=>{
      if(!roadRows.has(d)){
        const rowCurve=curve(d);
        roadRows.set(d,visibleRoads(s,d,bridge.pathOffset,bridge.pathHeight,bridge.pathWidth).map(r=>({...r,centre:r.centre+rowCurve-scanCurve})));
      }
      return roadRows.get(d);
    };
    // Keep the same floating-point operation order as the local road rows.
    // A world-space descriptor is shared by all scan anchors
    // on that row, instead of allocating a new road object for each anchor.
    const worldRoadsAt=d=>{
      if(!scanWorldRows.has(d))scanWorldRows.set(d,roadsAt(d).map(r=>({...r,centre:r.centre+scanCurve})));
      return scanWorldRows.get(d);
    };
    const bankX=(x,d,margin=.4)=>{
      const roads=roadsAt(d),clear=candidate=>roads.every(r=>Math.abs(candidate-r.centre)>=r.halfWidth+margin-.001);
      if(clear(x))return x;
      // The clear edge candidates depend only on row and clearance, not on
      // the asset's requested x. Cache them for this draw and keep first-edge
      // tie ordering (the old stable sort), without sorting per placement.
      let byMargin=bankCandidates.get(d);
      if(!byMargin){byMargin=new Map();bankCandidates.set(d,byMargin);}
      if(!byMargin.has(margin))byMargin.set(margin,roads.flatMap(r=>[r.centre-r.halfWidth-margin,r.centre+r.halfWidth+margin]).filter(clear));
      let best=x,bestDistance=Infinity;
      for(const candidate of byMargin.get(margin)){
        const distance=Math.abs(candidate-x);
        if(distance<bestDistance){best=candidate;bestDistance=distance;}
      }
      return best;
    };
    // All scan anchors on a route use the same sanitized profile during a
    // draw. Cache locally so a new frame still sees changed authoring data.
    const surface=(x,d)=>{
      anchored++;const roads=roadsAt(d),near=nearestRoad(roads,x);
      if(!surfaceProfiles.has(near.route))surfaceProfiles.set(near.route,terrainProfile(this.worldPresets,near.route));
      return roadSurfaceHeight(surfaceProfiles.get(near.route),worldRoadsAt(d)[roads.indexOf(near)],x+scanCurve,d);
    };
    const underground=biome==='cavern',ruins=biome==='ruins';
    const breezeTime=Number.isFinite(s.time)?s.time:0;
    this.stats.biome=biome;this.stats.route=s.route;
    this.stats.terrainProfileLoaded=Boolean(this.worldPresets?.terrainProfiles?.[s.route]);
    this.stats.sceneryProfileLoaded=Boolean(this.worldPresets?.sceneryProfiles?.[s.route]);
    if(this.terrainBiome!==biome){
      const material=this.terrain.material,source=biome==='forest'?this.ground:this.stone;
      material.map=source.map;material.normalMap=source.normalMap;material.roughnessMap=source.roughnessMap;
      // Both biomes always supply the same three PBR texture channels.
      // Switching image samplers does not change shader defines; invalidating
      // the material here caused unnecessary route-entry shader re-compiles.
      material.normalScale.copy(source.normalScale);this.terrainBiome=biome;
    }
    this.stats.terrainMaterial=this.terrainBiome;
    this.terrain.visible=s.mode!=='chamber';
    this.cavernVault.update(s,travel,road,curve);
    this.ruins.update(s,travel,road,curve,surface,s.time||0,this.sceneryQuality);
    // Absolute-world-distance bank placement avoids cyclic tiling and scenery
    // snaps when the runner approaches a fork or moves into the next area.
    this.backdrop.update({biome,travel,time:breezeTime,quality:this.sceneryQuality,
      chamber:s.mode==='chamber',centre:d=>{const roads=roadsAt(d);return roads[Math.floor(roads.length/2)].centre;},
      banks:d=>{const roads=roadsAt(d);return [Math.min(...roads.map(r=>r.centre-r.halfWidth)),Math.max(...roads.map(r=>r.centre+r.halfWidth))];}});
    if(s.mode==='chamber'){
      for(const {mesh} of this.scanBatches)mesh.count=0;this.trees.count=0;this.shafts.count=0;
      const x=s.x+road(s,travel),accent=s.chamber==='guardian-nest'?'#ffd8a0':s.chamber==='moonwell'?'#b8a7ff':'#79d9e6';
      this.scene.fog.color.set('#16252a');this.scene.fog.density=.033;this.scene.background.set('#16252a');this.sun.intensity=.3;this.hemi.intensity=1.05;
      this.fill.position.set(x,2.8,-4);this.fill.color.set(accent);this.fill.intensity=65;this.scene.environmentIntensity=.25;return;
    }
    // Fully authored route atmosphere costs no geometry or extra draw calls.
    // Keep all route/physics data immutable; renderer state alone is adjusted.
    const atmosphere=atmosphereProfile(this.worldPresets,s.route);
    this.hemi.intensity=atmosphere.hemisphere;
    this.scene.fog.density=atmosphere.fogDensity;
    this.gpu.toneMappingExposure=atmosphere.exposure;
    this.stats.atmosphereProfileLoaded=Boolean(this.worldPresets?.atmosphereProfiles?.[s.route]);
    // InstancedMesh.setMatrixAt copies immediately. Reuse a renderer-owned
    // transform, separate from primitive/parent and culling transforms.
    const scanMatrix=this.scanPlacementMatrix??=new T.Matrix4();
    const matrix=(x,y,z,sx,sy,sz,rx,ry,rz)=>writeMatrix(x,y,z,sx,sy,sz,rx,ry,rz,scanMatrix);
    const start=Math.floor(travel/12)*12;
    // Bank routing and bounded authoring profiles are identical for every
    // scan material in this frame. Reuse only until the next draw; never
    // carry a route selection, world preset or wind state across frames.
    const bankRows=new Map(),bankProfiles=new Map();
    const describeBank=bank=>{
      let profile=bankProfiles.get(bank.route);
      if(!profile){profile={scenery:sceneryProfile(this.worldPresets,bank.route),biome:terrainBiome(this.worldPresets,bank.route)};bankProfiles.set(bank.route,profile);}
      return {bank,...profile};
    };
    const bankAt=(d,side)=>{
      let row=bankRows.get(d);
      if(!row){const roads=roadsAt(d);row=[describeBank(roads[0]),describeBank(roads[roads.length-1])];bankRows.set(d,row);}
      return row[side<0?0:1];
    };
    // A scanned asset's material meshes share placement. Reuse only within
    // this frame, so route, wind, terrain and quality changes remain immediate.
    const placements=new Map();
    for(const {id,mesh,sourceMeshCount=1} of this.scanBatches){let count=0;
      const reused=placements.get(id);
      if(reused){
        count=reused.mesh.count;
        mesh.instanceMatrix.array.set(reused.mesh.instanceMatrix.array.subarray(0,count*16));
        mesh.count=count;anchored+=reused.anchored*sourceMeshCount;
        mesh.instanceMatrix.clearUpdateRanges();
        if(count){mesh.instanceMatrix.addUpdateRange(0,count*16);mesh.instanceMatrix.needsUpdate=true;}
        continue;
      }
      const anchoredBefore=anchored;
      for(let i=-2;i<=(this.budget.scenery===0?5:8);i++)for(const side of [-1,1]){
        const d=start+i*12,z=travel-d,n=Math.floor(d/12);
        if(z>24)continue;
        // A bank belongs to an absolute course segment, never the current
        // selection. Crossing a fork cannot relocate or recolor its trees.
        const {bank,scenery,biome:bankBiome}=bankAt(d,side);
        const underground=bankBiome==='cavern',ruins=bankBiome==='ruins';
        const bankCentre=bank.centre,r=hash(n*19+side+scenery.seed*7);
        // Keep alternate trails unobscured. Scans belong to a bank, never the
        // centre of an unselected but visible branch.
        // At the minimum scenery budget, preserve the nearest visible root group.
        // Root locations use n % 3; if the first candidate is too close and
        // hidden by the z > -8 guard, i=4 supplies the next valid location.
        // The extra two root instances share the existing instanced draw,
        // with no change to routes, collisions, rewards or gameplay timing.
        if(this.budget.scenery===0&&i>3&&
          (['fern_02','grass_medium_02'].includes(id)||(id==='root_cluster_01'&&i>4)))continue;
        if(id==='grass_medium_02'){
          if(underground&&n%2===0)continue;
          for(let j=0;j<(ruins||this.sceneryQuality<.5?1:3);j++){
            if(this.sceneryQuality<1&&j===2)continue;
            const lateral=3.95+r*1.3+j*.52,scale=(.34+.18*hash(n*13+side*3+j))*scenery.understory;
            const x=bankX(bankCentre+side*lateral,d,.4);
            mesh.setMatrixAt(count++,matrix(x,surface(x,d+j*2.1)+.07,z-j*2.1,scale,scale,scale,0,r*6.28+j*.8,
              ruins||underground?0:foliageSway(breezeTime,d+j*2.1,side+j*4)));
          }
          continue;
        }
        if(id==='root_cluster_01'){
          if(n%(ruins?6:3)!==0)continue;
          const lateral=5.0+r*1.6,scale=(1.25+r*.55)*scenery.rootScale;
          const x=bankX(bankCentre+side*lateral,d,.4);
          mesh.setMatrixAt(count++,matrix(x,surface(x,d)-.06,z,scale,scale,scale,0,r*6.28,side*.13));
          continue;
        }
        if(id==='island_tree_02'){
          // Absolute-world seed selects each tree, not its sliding view slot:
          // a full scanned canopy never pops in/out when a 12m cell advances.
          const ahead=d-travel,chosenSide=n%3===0?1:-1;
          const nearRuin=ruins&&n%3===0&&side===(n%2===0?1:-1);
          const forestTree=!ruins&&!underground&&side===chosenSide
            &&(n%2===0||n%5===0)&&(this.sceneryQuality>=.58||ahead<=48);
          if(underground||(!nearRuin&&!forestTree))continue;
          // The shipped scanned canopy has 68k triangles per tree before
          // compaction. Native QA still stalled at the raster rescue floor.
          // Fade only distant decorative forest trees under mobile pressure;
          // leave the near canopy, ruin landmarks and background hills intact.
          const pressure=this.budget.pressureScale??1;
          const far=pressure<1?36+12*(pressure-.72)/.28:96;
          const relief=pressure<1?Math.max(0,Math.min(1,(far-ahead)/12)):1;
          const envelope=canopyFade(ahead)*relief*relief*(3-2*relief);
          if(!ruins&&envelope<.03)continue;
          const spread=6.6+r*1.9,scale=(6.5+r*2.2)*scenery.treeScale
            *(ruins?1:envelope);
          const x=bankX(bankCentre+side*spread,d,2.7);
          mesh.setMatrixAt(count++,matrix(x,surface(x,d)-.02,z,scale,scale,scale,
            canopyWind(breezeTime,d,r*6.28)*.5,r*6.28,side*.035+canopyWind(breezeTime,d,side)));
          continue;
        }
        if(id==='fern_02'&&underground)continue;if(id==='dead_tree_trunk'&&(underground||n%3!==0))continue;
        if(id==='rock_face_02'&&!underground&&!ruins)continue; // Scanned masonry belongs to ruins and caverns.
        // PBR ruin arches are the landmarks; distant scanned rock wall duplicates
        // are expensive and visually obscure them. Retain foreground moss and
        // rock silhouettes but reduce the GPU upload/draw burden before stalls.
        if(id==='rock_face_02'&&ruins&&n%4!==0)continue;
        if(id==='rock_moss_set_01'&&(ruins?n%4!==1:n%2===0))continue;
        if(id==='fern_02'&&ruins&&n%2===0)continue;
        // Tall scanned stumps and boulders sit on the outer banks, not over
        // the gameplay sightline or the three flat collision lanes.
        const bankOffset=id==='rock_face_02'?(ruins?12:9)
          :id==='dead_tree_trunk'?8.4+r*1.4
          :id==='rock_moss_set_01'?6.7+r*1.7:5.4+r*1.8;
        const x=bankX(bankCentre+side*bankOffset,d,id==='fern_02'?.6:id==='rock_face_02'?3:1.2);
        const height=id==='fern_02'?1.1+r*.9:id==='dead_tree_trunk'?7+r*3:id==='rock_face_02'?(underground?7:4)+r*3:1.4+r*1.4;
        mesh.setMatrixAt(count++,matrix(x,surface(x,d)-.04,z,height,height,height,0,r*6.28,
          id==='fern_02'&&!ruins?foliageSway(breezeTime,d,side):0));
        // CavernVault owns the connected cave roof. Never rotate detached
        // scan cliffs into a floating slab above an alternate outdoor route.
        if(id==='fern_02'&&!underground){
          // Layer scanned fronds on the ground, not suspended above the player.
          const cx=bankCentre+side*(4.0+r),scale=(.7+r*.85)*scenery.understory;
          for(let j=0;j<(ruins||this.sceneryQuality<.5?1:3);j++){const spread=.65*j,sz=z-j*2.3,plantX=bankX(cx+side*spread,d+j*2.3,.5);
            const flowerScale=scale*(1-j*.13);
            mesh.setMatrixAt(count++,matrix(plantX,surface(plantX,d+j*2.3)+.07,sz,flowerScale,flowerScale,flowerScale,0,r*6.28+j,
              ruins?0:foliageSway(breezeTime,d+j*2.3,side+j)));}
        }
      }
      mesh.count=count;
      mesh.instanceMatrix.clearUpdateRanges();
      if(count){mesh.instanceMatrix.addUpdateRange(0,count*16);mesh.instanceMatrix.needsUpdate=true;}
      const rawAnchored=anchored-anchoredBefore;
      anchored+=rawAnchored*(sourceMeshCount-1);
      // Cache raw placements: material groups can represent different counts
      // of source meshes. Keep the diagnostic weighted once, not recursively.
      placements.set(id,{mesh,anchored:rawAnchored});
    }
    // Do not draw the former stiff, leafless tube-tree silhouettes. Scanned,
    // fully textured 3D canopies above now supply the distant living forest,
    // wind response and stable world-distance transitions at lower draw cost.
    this.trees.count=0;
    // Original source-mesh placement metric, preserved after batching.
    this.stats.groundedSceneryInstances=anchored;
    // Align streaming to the actual mesh row spacing. Existing world vertices
    // retain exactly the same coordinates instead of being resculpted every 1.8m.
    const terrainAnchor=Math.floor(travel/(205/96))*(205/96);
    const terrainFamily=s.route==='hollow'||s.route==='grotto'?s.route:s.majorPath||visibleRoads(s,455)[0].route;
    if(this.terrainRoute!==terrainFamily||this.terrainD!==terrainAnchor){
    this.terrainD=undefined;
    const routeStyles=new Map(),travelCurve=curve(travel);
    const styleFor=route=>{
      if(!routeStyles.has(route)){
        const biome=terrainBiome(this.worldPresets,route);
        routeStyles.set(route,{profile:terrainProfile(this.worldPresets,route),
          trail:new T.Color(biome==='cavern'?'#80746D':biome==='ruins'?'#A19782':'#B5A184'),
          moss:new T.Color(biome==='cavern'?'#52605D':biome==='ruins'?'#6A7967':'#4C6648')});
      }
      return routeStyles.get(route);
    };
    const vertices=this.terrain.geometry.attributes.position,uv=this.terrain.geometry.attributes.uv,tint=this.terrain.geometry.attributes.color;

    // The owned plane uses ordinary Float32 attributes. Preserve the exact
    // accessor path for normalized, interleaved, custom or overridden attributes.
    const plain=(a,size,methods)=>a instanceof T.BufferAttribute&&
      a.array instanceof Float32Array&&!a.normalized&&a.itemSize===size&&
      a.count*size===a.array.length&&methods.every(key=>a[key]===T.BufferAttribute.prototype[key]);
    const direct=plain(vertices,3,['getX','getZ','setY'])&&plain(uv,2,['setXY'])&&
      plain(tint,3,['setXYZ'])&&vertices.count===uv.count&&vertices.count===tint.count;
    const positions=vertices.array,uvs=uv.array,colors=tint.array;
    // PlaneGeometry vertices are ordered along each longitudinal row. Resolve
    // road descriptors and the active gap list once when its exact distance
    // changes, rather than performing four map lookups per vertex. Preserve
    // the original floating-point operation order and nearest-road tie rule.
    let rowDistance=null,paths,rowGaps,previousRoad=null,style;
    for(let i=0;i<vertices.count;i++){
      const p=i*3,u=i*2,x=direct?positions[p]:vertices.getX(i),z=(direct?positions[p+2]:vertices.getZ(i))-84,d=terrainAnchor-z;
      if(d!==rowDistance){
        rowDistance=d;paths=roadsAt(d).map(r=>({...r,centre:r.centre+travelCurve}));
        rowGaps=(this.gaps||[]).filter(o=>Math.abs(o.d-d)<2.8);previousRoad=null;
      }
      const near=nearestRoad(paths,x),centre=near.centre,lateral=Math.abs(x-centre);
      if(near!==previousRoad){style=styleFor(near.route);previousRoad=near;}
      const shoulder=Math.max(0,lateral-near.halfWidth);
      let inGap=false;
      for(const o of rowGaps)if(o.route===near.route&&Math.abs(x-centre-o.lane*2.15)<1.55){inGap=true;break;}
      // Authored profiles shape each route while preserving the three flat
      // gameplay lanes and original collision gap depth.
      const height=roadSurfaceHeight(style.profile,near,x,d,Boolean(inGap));
      if(direct){positions[p+1]=height;uvs[u]=x*.18;uvs[u+1]=d*.18;}
      else{vertices.setY(i,height);uv.setXY(i,x*.18,d*.18);}
      this.soilTint.copy(style.trail).lerp(style.moss,smooth(shoulder/1.7));
      this.soilTint.multiplyScalar(.94+.055*Math.sin(d*.63+x*.55)+.035*Math.cos(x*.36-d*.29));
      if(direct){colors[p]=this.soilTint.r;colors[p+1]=this.soilTint.g;colors[p+2]=this.soilTint.b;}
      else tint.setXYZ(i,this.soilTint.r,this.soilTint.g,this.soilTint.b);
    }
    vertices.needsUpdate=uv.needsUpdate=tint.needsUpdate=true;rebuildTerrainNormals(this.terrain.geometry);
    this.terrainRoute=terrainFamily;this.terrainD=terrainAnchor;
    }
    this.terrain.position.set(-curve(travel),0,travel-terrainAnchor-84);
    // Previous opaque cone beams appeared as giant solid spikes in screenshots.
    // Remove those unrealistic primitives; retain actual directional/IBL PBR light.
    this.shafts.count=0;
    const biomeSettings=this.worldPresets?.biomes?.[biome];
    const fog=biomeSettings?.fog||(underground?'#1e343a':ruins?'#73837d':'#7b9387');
    this.scene.fog.color.set(fog);this.scene.background.set(fog);
    this.sun.intensity=Number.isFinite(biomeSettings?.sun)?biomeSettings.sun:(underground?.65:3.2);
    this.scene.environmentIntensity=atmosphere.environment;
    const x=road(s,travel);this.sun.position.set(x-12,19,8);this.sun.target.position.set(x,0,-18);
    this.fill.position.set(x,2.8,-3);this.fill.color.set(atmosphere.fillColor);this.fill.intensity=atmosphere.fill;
  }
  render(eye,target,time,zone,travel=0) {
    if(this.dead)return;
    const now=performance.now();
    // Software graphics and older phones may miss the 400ms frame safety gate.
    // Include lobby/countdown frames so adaptation acts before a run begins.
    // Ignore background-tab gaps and initial shader warmup, not persistent
    // 500-1000ms frames (the old <350ms filter never adapted to those).
    const elapsed=now-(this.previousFrame??now);
    const visible=typeof document==='undefined'||document.visibilityState==='visible';
    // A deliberately sparse, obscured atlas draw is not measured GPU load.
    // Exclude the transition out too; every later active interval still counts.
    const timingVisible=visible&&!this.atlasIdle&&!this.previousAtlasIdle;
    if(isActiveSceneTimingSample(this.previousFrameMode,elapsed,timingVisible,this.renderedFrames)){
      this.frameSamples.push(elapsed);
      if(this.frameSamples.length>=3||hasSevereScenePressure(this.frameSamples)){
        const previous=this.budget;
        this.budget=this.mobileViewport?adaptMobileSceneBudget(previous,this.frameSamples):adaptSceneBudget(previous,this.frameSamples);
        this.quality=this.budget.scale;
        this.sceneryQuality=[.44,.70,1][this.budget.scenery];
        if(previous.scale!==this.quality||previous.scenery!==this.budget.scenery||(previous.pressureScale??1)!==(this.budget.pressureScale??1)){
          // Shadow shader defines remain fixed after loading. Distant scene
          // density is the first lever; resolution is only the last lever.
          if(this.mobileViewport&&typeof window!=='undefined'){
            try{rememberMobileSceneBudget(window.localStorage,this.budget);}catch{/* Storage may be unavailable. */}
          }
          console.info('MADGER_FOREST_QUALITY',JSON.stringify({
            resolutionScale:this.quality*(this.budget.pressureScale??1),baseResolutionScale:this.quality,pressureScale:this.budget.pressureScale??1,sceneryBudget:this.budget.scenery,
            recentFrameMs:this.frameSamples.map(v=>Math.round(v))
          }));
        }
        this.frameSamples=hasSevereScenePressure(this.frameSamples)?this.frameSamples.slice(-1):[];
      }
    }
    this.detailTier=updateDetailTier(this.detailTier,elapsed,this.previousFrameMode,timingVisible,this.quality,this.budget.scenery);
    this.previousFrame=now;this.previousFrameMode=this.run?.mode;this.previousAtlasIdle=Boolean(this.atlasIdle);this.renderedFrames++;
    // UI remains at native resolution; lower only the 3D buffer on slow devices.
    const buffer=sceneBufferSize(this.gl.canvas.clientWidth||this.gl.drawingBufferWidth,this.gl.canvas.clientHeight||this.gl.drawingBufferHeight,typeof window!=='undefined'?window.devicePixelRatio:1,this.quality,this.detailTier.high,this.budget.pressureScale??1);const w=buffer.width,h=buffer.height;
    if(this.width!==w||this.height!==h){this.width=w;this.height=h;this.gpu.setSize(w,h,false);this.camera.aspect=w/h;this.camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.max(Math.tan(33*Math.PI/180),Math.tan(17*Math.PI/180)/(w/h))));this.camera.updateProjectionMatrix();}
    frameExpeditionLobby(this.camera,this.run?.mode==='ready',w,h,this.gl.canvas.clientHeight||h);
    this.travel.value=travel;this.camera.position.fromArray(eye);
    // Look down the physically selected road, with a bounded, damped aim.
    const run=this.run,active=run&&['running','countdown'].includes(run.mode),dt=Math.min(.08,Math.max(0,elapsed/1000));
    const desired=[target[0]+(active?T.MathUtils.clamp((road(run,travel+14)-road(run,travel))*.55,-5,5):0),target[1],target[2]];
    if(!active||!this.lookState||this.lookState.id!==run.id)this.lookState={id:run?.id,value:desired};
    else{const a=1-Math.exp(-dt*5);this.lookState.value.forEach((v,i)=>this.lookState.value[i]=v+(desired[i]-v)*a);}
    this.camera.lookAt(new T.Vector3().fromArray(this.lookState.value));
    // The lowest existing scenery tier reached the pixel floor while still
    // drawing over half a million triangles on Android. Reduce solid scan
    // vertex cost without changing placement, PBR materials or game timing.
    let compactScans=0;
    for(const batch of this.scanBatches){
      if(!batch.compactGeometry)continue;
      const geometry=this.budget.scenery===0?batch.compactGeometry:batch.fullGeometry;
      if(batch.mesh.geometry!==geometry)batch.mesh.geometry=geometry;
      if(geometry===batch.compactGeometry)compactScans++;
    }
    this.stats.compactScanBatches=compactScans;
    const sceneryStart=performance.now();this.scans(travel);this.cullOffscreenScans();
    // Blend light and fog as the terrain changes, without extra render passes.
    const lights=[this.hemi.intensity,this.sun.intensity,this.fill.intensity,this.scene.environmentIntensity,this.scene.fog.density,this.gpu.toneMappingExposure];
    if(!active||!this.lightState||this.lightState.id!==run.id)this.lightState={id:run?.id,values:lights,fog:this.scene.fog.color.clone(),fill:this.fill.color.clone()};
    else{const a=1-Math.exp(-dt*2.8);this.lightState.values.forEach((v,i)=>this.lightState.values[i]=v+(lights[i]-v)*a);this.lightState.fog.lerp(this.scene.fog.color,a);this.lightState.fill.lerp(this.fill.color,a);}
    [this.hemi.intensity,this.sun.intensity,this.fill.intensity,this.scene.environmentIntensity,this.scene.fog.density,this.gpu.toneMappingExposure]=this.lightState.values;
    this.scene.fog.color.copy(this.lightState.fog);this.scene.background.copy(this.lightState.fog);this.fill.color.copy(this.lightState.fill);
    this.stats.highDetail=this.detailTier.high;
    this.stats.scanCpuMs=Math.round((performance.now()-sceneryStart)*10)/10;
    this.stats.culledPrimitiveInstances=0;this.stats.culledPrimitiveTriangles=0;
    for(const [key,batch] of this.batches){
      const {mesh}=batch,count=this.cullPrimitiveBatch(key,batch),removed=batch.count-count;
      batch.count=mesh.count=count;
      this.stats.culledPrimitiveInstances+=removed;
      this.stats.culledPrimitiveTriangles+=removed*(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
      if(count){mesh.instanceMatrix.clearUpdateRanges();mesh.instanceMatrix.addUpdateRange(0,count*16);mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor){mesh.instanceColor.clearUpdateRanges();mesh.instanceColor.addUpdateRange(0,count*3);mesh.instanceColor.needsUpdate=true;}}
      this.stats.instances+=count;
    }
    const submitStart=performance.now();this.gpu.render(this.scene,this.camera);
    const submittedAt=performance.now();this.stats.webglSubmitMs=Math.round((submittedAt-submitStart)*10)/10;
    this.stats.resolutionScale=this.quality*(this.budget.pressureScale??1);this.stats.baseResolutionScale=this.quality;this.stats.pressureScale=this.budget.pressureScale??1;this.stats.dynamicShadows=this.sun.castShadow;this.stats.drawCalls=this.gpu.info.render.calls;this.stats.triangles=this.gpu.info.render.triangles;
    const instancesFor=id=>Math.max(0,...this.scanBatches.filter(b=>b.id===id).map(b=>b.mesh.count));
    this.stats.photoscannedTrees=instancesFor('island_tree_02');
    this.stats.photoscannedRoots=instancesFor('root_cluster_01');
    this.stats.photoscannedGrasses=instancesFor('grass_medium_02');
    this.stats.terrainVertices=this.run?.transitBoard?.id==='way04-canal-service-road'?this.canalRoad.roadGeometry.drawRange.count:this.run?.transitBoard?.id==='way02-raised-causeway'?this.causeway.roadGeometry.drawRange.count:this.terrain.geometry.attributes.position.count;
    this.stats.cavernVaultTriangles=this.cavernVault.mesh.visible?this.cavernVault.triangles:0;
    this.stats.cavernFormationInstances=this.cavernVault.mesh.visible?this.cavernVault.formations.stoneCount:0;
    this.stats.cavernMineralInstances=this.cavernVault.mesh.visible?this.cavernVault.formations.quartzCount:0;
    this.stats.cavernFormationTriangles=this.cavernVault.mesh.visible?this.cavernVault.formations.maxTriangles:0;
    this.stats.ruinArchStones=this.ruins.stats.archStones;
    this.stats.ruinPierBlocks=this.ruins.stats.pierBlocks;
    this.stats.ruinRubbleStones=this.ruins.stats.rubbleStones;
    this.stats.ruinTowerCourses=this.ruins.stats.towerCourses;
    this.stats.ruinGears=this.ruins.stats.rotatingGears;
    this.stats.sunbeamPrimitives=this.shafts.count;
    this.stats.backgroundLandforms=this.backdrop.stats.landforms;
    this.stats.animatedSky=this.backdrop.stats.skyAnimated;
    this.stats.skyVisible=this.backdrop.stats.skyVisible;
    if(typeof window!=='undefined')window.madgerForestDiagnostics={submittedAt,runId:this.run?.id??null,transitBoard:this.stats.transitBoard,causeway:this.stats.causeway,canalRoad:this.stats.canalRoad,compactScanBatches:this.stats.compactScanBatches,culledScanInstances:this.stats.culledScanInstances,culledScanTriangles:this.stats.culledScanTriangles,culledPrimitiveInstances:this.stats.culledPrimitiveInstances,culledPrimitiveTriangles:this.stats.culledPrimitiveTriangles,photoscannedTrees:this.stats.photoscannedTrees,photoscannedRoots:this.stats.photoscannedRoots,photoscannedGrasses:this.stats.photoscannedGrasses,terrainVertices:this.stats.terrainVertices,drawCalls:this.stats.drawCalls,triangles:this.stats.triangles,scanCpuMs:this.stats.scanCpuMs,webglSubmitMs:this.stats.webglSubmitMs,resolutionScale:this.stats.resolutionScale,baseResolutionScale:this.quality,pressureScale:this.stats.pressureScale,sceneryBudget:this.budget.scenery,bufferWidth:this.width,bufferHeight:this.height,dynamicShadows:this.stats.dynamicShadows,route:this.stats.route,biome:this.stats.biome,terrainProfileLoaded:this.stats.terrainProfileLoaded,sceneryProfileLoaded:this.stats.sceneryProfileLoaded,atmosphereProfileLoaded:this.stats.atmosphereProfileLoaded,sunbeamPrimitives:this.shafts.count,backgroundLandforms:this.stats.backgroundLandforms,animatedSky:this.stats.animatedSky,skyVisible:this.stats.skyVisible,groundedSceneryInstances:this.stats.groundedSceneryInstances,terrainMaterial:this.stats.terrainMaterial,cavernVaultTriangles:this.stats.cavernVaultTriangles,cavernFormationInstances:this.stats.cavernFormationInstances,cavernMineralInstances:this.stats.cavernMineralInstances,cavernFormationTriangles:this.stats.cavernFormationTriangles,ruinArchStones:this.stats.ruinArchStones,ruinPierBlocks:this.stats.ruinPierBlocks,ruinRubbleStones:this.stats.ruinRubbleStones,ruinTowerCourses:this.stats.ruinTowerCourses,ruinGears:this.stats.ruinGears,madgerRig:this.stats.madgerRig,madgerMeshCount:this.stats.madgerMeshCount};
    if(!this.logged){this.logged=true;console.info('MADGER_FOREST_RENDER',JSON.stringify(this.stats));}
  }
  cullPrimitiveBatch(key,batch){
    // The authored PBR renderer previously uploaded every gameplay primitive,
    // even behind the camera. Scene.draw rebuilds these batches each frame.
    // Keep shadow casters, transparent effects and mutable tail geometry intact.
    const {mesh,count}=batch;
    if(!count||key.startsWith('tail:')||Array.isArray(mesh.material)||mesh.material.transparent||
      (this.sun.castShadow&&mesh.castShadow))return count;
    const geometry=mesh.geometry;
    if(!geometry.boundingBox)geometry.computeBoundingBox();
    const local=geometry.boundingBox;
    if(!local||local.isEmpty()||!local.min.toArray().every(Number.isFinite)||!local.max.toArray().every(Number.isFinite))return count;
    const matrices=mesh.instanceMatrix.array,colors=mesh.instanceColor?.array;
    if(colors&&mesh.instanceColor.itemSize!==3)return count;
    const model=this.primitiveCullMatrix??=new T.Matrix4(),box=this.primitiveCullBox??=new T.Box3();
    mesh.updateWorldMatrix(true,false);
    // Direct scene children already store world-space instance transforms.
    // Check the current world matrix, including every ancestor, each draw.
    // Nonidentity parents retain the original multiplication and fail-open path.
    const identityWorld=mesh.matrixWorld.elements.every((value,i)=>value===(i%5===0?1:0));
    let kept=0;
    for(let i=0;i<count;i++){
      // For the usual identity-world batch, inspect the existing Float32
      // record in place. Copy only when a parent actually transforms it.
      const offset=identityWorld?i*16:0;
      if(!identityWorld)model.fromArray(matrices,i*16).premultiply(mesh.matrixWorld);
      const e=identityWorld?matrices:model.elements;
      // Fail open on projective or malformed transforms. The world AABB
      // encloses all eight transformed corners, including mirrored/sheared models.
      const xx=e[offset],yx=e[offset+1],zx=e[offset+2],
        xy=e[offset+4],yy=e[offset+5],zy=e[offset+6],
        xz=e[offset+8],yz=e[offset+9],zz=e[offset+10],
        tx=e[offset+12],ty=e[offset+13],tz=e[offset+14];
      if(e[offset+3]===0&&e[offset+7]===0&&e[offset+11]===0&&e[offset+15]===1&&
        Number.isFinite(xx)&&Number.isFinite(yx)&&Number.isFinite(zx)&&
        Number.isFinite(xy)&&Number.isFinite(yy)&&Number.isFinite(zy)&&
        Number.isFinite(xz)&&Number.isFinite(yz)&&Number.isFinite(zz)&&
        Number.isFinite(tx)&&Number.isFinite(ty)&&Number.isFinite(tz)){
        // For an affine transform, each world-axis extremum selects one
        // corner independently. Preserve Vector3.applyMatrix4's addition
        // order and the existing margin; avoid transforming all eight corners.
        const lo=local.min,hi=local.max;
        box.min.set(
          xx*(xx>=0?lo.x:hi.x)+xy*(xy>=0?lo.y:hi.y)+xz*(xz>=0?lo.z:hi.z)+tx,
          yx*(yx>=0?lo.x:hi.x)+yy*(yy>=0?lo.y:hi.y)+yz*(yz>=0?lo.z:hi.z)+ty,
          zx*(zx>=0?lo.x:hi.x)+zy*(zy>=0?lo.y:hi.y)+zz*(zz>=0?lo.z:hi.z)+tz);
        box.max.set(
          xx*(xx>=0?hi.x:lo.x)+xy*(xy>=0?hi.y:lo.y)+xz*(xz>=0?hi.z:lo.z)+tx,
          yx*(yx>=0?hi.x:lo.x)+yy*(yy>=0?hi.y:lo.y)+yz*(yz>=0?hi.z:lo.z)+ty,
          zx*(zx>=0?hi.x:lo.x)+zy*(zy>=0?hi.y:lo.y)+zz*(zz>=0?hi.z:lo.z)+tz);
        // Unusual overflow retains Three's original corner path.
        if(!Number.isFinite(box.min.x)||!Number.isFinite(box.min.y)||!Number.isFinite(box.min.z)||
          !Number.isFinite(box.max.x)||!Number.isFinite(box.max.y)||!Number.isFinite(box.max.z)){
          if(identityWorld)model.fromArray(matrices,i*16);
          box.copy(local).applyMatrix4(model);
        }
        box.expandByScalar(.35);
        if(!this.scanFrustum.intersectsBox(box))continue;
      }
      if(kept!==i){matrices.copyWithin(kept*16,i*16,(i+1)*16);if(colors)colors.copyWithin(kept*3,i*3,(i+1)*3);}
      kept++;
    }
    return kept;
  }
  cullOffscreenScans(){
    // Instanced scans disable whole-mesh frustum culling. Cull each invisible
    // instance at every quality tier, before an overloaded device has to adapt.
    // Full-resolution bounds cover both LODs; the world-space margin preserves
    // edge silhouettes, and shadow casters remain even outside the camera.
    let culled=0,triangles=0;
    this.camera.updateMatrixWorld();
    this.scanViewProjection.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse);
    this.scanFrustum.setFromProjectionMatrix(this.scanViewProjection);
    for(const {mesh,fullGeometry} of this.scanBatches){
      if((this.sun.castShadow&&mesh.castShadow)||!mesh.count||!fullGeometry.boundingSphere)continue;
      const previous=mesh.count;let kept=0;
      const source=fullGeometry.boundingSphere,sphere=this.scanWorldSphere,records=mesh.instanceMatrix.array;
      // Authored scans store Float32 world-space instance transforms. Read the
      // existing record directly, retaining Three's sphere transform arithmetic.
      // Custom accessors and other storage keep the original Matrix4 path.
      const direct=records instanceof Float32Array&&mesh.getMatrixAt===T.InstancedMesh.prototype.getMatrixAt&&
        mesh.setMatrixAt===T.InstancedMesh.prototype.setMatrixAt&&previous*16<=records.length;
      const {x,y,z}=source.center,radius=source.radius;
      for(let i=0;i<previous;i++){
        if(direct){
          const o=i*16,xx=records[o],yx=records[o+1],zx=records[o+2],
            xy=records[o+4],yy=records[o+5],zy=records[o+6],
            xz=records[o+8],yz=records[o+9],zz=records[o+10];
          const w=1/(records[o+3]*x+records[o+7]*y+records[o+11]*z+records[o+15]);
          sphere.center.set((xx*x+xy*y+xz*z+records[o+12])*w,
            (yx*x+yy*y+yz*z+records[o+13])*w,(zx*x+zy*y+zz*z+records[o+14])*w);
          sphere.radius=radius*Math.sqrt(Math.max(xx*xx+yx*yx+zx*zx,xy*xy+yy*yy+zy*zy,xz*xz+yz*yz+zz*zz));
        }else{
          mesh.getMatrixAt(i,this.scanInstanceMatrix);
          sphere.copy(source).applyMatrix4(this.scanInstanceMatrix);
        }
        sphere.radius+=.35;
        if(!this.scanFrustum.intersectsSphere(sphere))continue;
        if(kept!==i){
          if(direct)records.copyWithin(kept*16,i*16,(i+1)*16);
          else mesh.setMatrixAt(kept,this.scanInstanceMatrix);
        }
        kept++;
      }
      if(kept===previous)continue;
      const removed=previous-kept;culled+=removed;
      triangles+=removed*(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
      mesh.count=kept;mesh.instanceMatrix.clearUpdateRanges();
      if(kept){mesh.instanceMatrix.addUpdateRange(0,kept*16);mesh.instanceMatrix.needsUpdate=true;}
    }
    this.stats.culledScanInstances=culled;this.stats.culledScanTriangles=triangles;
  }
  dispose(){if(this.dead)return;this.dead=true;this.causeway?.dispose();this.canalRoad?.dispose();this.cavernVault?.dispose();this.ruins?.dispose();this.backdrop?.dispose();for(const b of this.batches.values())b.mesh.dispose();for(const {mesh,fullGeometry,compactGeometry} of this.scanBatches){fullGeometry.dispose();compactGeometry?.dispose();for(const value of Object.values(mesh.material))if(value?.isTexture)value.dispose();mesh.material.dispose();mesh.dispose();}for(const object of [this.terrain,this.trees,this.shafts]){object?.geometry.dispose();object?.material.dispose();}for(const g of this.geometries.values())g.dispose();for(const m of this.materials.values())m.dispose();for(const t of this.textures)t.dispose();for(const url of this.assetUrls?.values()||[])URL.revokeObjectURL(url);this.environment?.dispose();this.gpu.dispose();}
}
bridge=legacyCharacters(ForestRenderer);
window.madgerOvergrownScene=async gl=> {
  const scene=new bridge.Scene(gl);
  try{await scene.renderer.init();}catch(e){scene.dispose();throw e;}
  // The original renderer had only primitive spheres for the playable badger.
  // Replace ONLY the visible Overgrown hero, not deterministic movement,
  // companion logic, saved records, UI controls or legacy fallback gameplay.
  const hero=new MadgerHero(scene.renderer.scene,road,null,(s,d)=>s.transitBoard?.id==='way04-canal-service-road'?canalRoadFloor(d)+.33:s.transitBoard?.id==='way02-raised-causeway'?causewayFloor(d)+.33:bridge.pathHeight(s.route,d));
  const previousMadger=scene.madger.bind(scene);
  scene.madger=(s,time,calm)=>{
    if(s?.board!=='overgrown')return previousMadger(s,time,calm);
    hero.update(s,time,calm);
    if(s.slide>0&&typeof scene.burrowTrail==='function')
      scene.burrowTrail(s,Math.min(1,(s.slide||0)/.83),calm);
    if(s.shields>0)scene.shield(s,time,calm);
    if(s.magnet>0)scene.shape('ring',[.55,.42,.91,.28],s.x+road(s,s.distance),
      Math.sin(s.distance/34)*.12+bridge.pathHeight(s.route,s.distance)+.11,0,1.15,1,1.15,0,time*.35,0);
    scene.renderer.stats.madgerRig='authored-3d';
    scene.renderer.stats.madgerMeshCount=hero.meshCount;
    scene.renderer.stats.madgerTriangles=Math.round(hero.triangles);
    if(typeof window!=='undefined')window.madgerHeroDiagnostics=hero.lastPose;
  };
  const draw=scene.draw.bind(scene);
  scene.setAtlasIdle=idle=>{scene.renderer.atlasIdle=Boolean(idle);};
  scene.draw=(s,time,calm)=>{scene.renderer.run=s;draw(s,time,calm);};
  const setCourse=scene.setCourse.bind(scene);
  scene.setCourse=course=>{
    const renderer=scene.renderer;
    // The mesh cache also depends on gap topology, not merely travel and
    // branch family. Snapshot the fields the terrain actually reads so a
    // new course or a reused, edited course cannot retain the previous cuts.
    const gaps=course.filter(i=>i.kind==='gap').map(({route,d,lane})=>({route,d,lane}));
    const previous=renderer.gaps;
    if(!previous||previous.length!==gaps.length||gaps.some((g,i)=>g.route!==previous[i].route||g.d!==previous[i].d||g.lane!==previous[i].lane))renderer.terrainD=undefined;
    renderer.course=course;renderer.gaps=gaps;setCourse(course);
  };
  const previousDispose=scene.dispose.bind(scene);
  scene.dispose=()=>{hero.dispose();previousDispose();};
  return scene;
};
