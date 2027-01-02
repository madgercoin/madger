/* MADGER: The Burrow. Public-circulation prototype, built on the measured
 * World Bible layout and existing authored character/material assets. No
 * external resources. Building interiors and story NPC likenesses are pending.
 */
import * as T from './vendor/build/three.module.js';
import { mergeGeometries } from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from './vendor/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from './vendor/examples/jsm/loaders/RGBELoader.js';
import { MadgerHero } from './madger-hero.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';
import { createTextureLifetime,loadAll,createSettlementMeshLifetime,createSettlementSurfaceLifetime,releaseSettlementAudio } from './settlement-texture-lifetime.mjs';
import {createCinematicPlayback,sunwellEstablishing} from './cinematic-timeline.mjs';
import {marketDisplayPlan,marketCanopyPlan,marketCanvasWeave,marketPavingTexture,gardenPlantingPlan,residentDisplayAnchor,residentPresentationYaw,contactShadowPlan,createContactShadowWriter} from './market-display.mjs';
import {gabledRoofPlan,roofTileTexture,cottageWindowTexture,burrowJoineryTexture,burrowLimePlasterTexture,raisedDeckPlan,retainingWallTexture,sculptCliffGeometry,createBurrowTerrainField,burrowTerrainHeightSampler,levelRoadRibbon,levelRoadCaps,buildingShellPlan,hearthShellPlan} from './burrow-architecture.mjs';
import {waterSurfaceUV,waterPhase,waterOffsets,waterRippleTexture,sunwellMasonryProfiles,waterRaceShadingPlan} from './burrow-water.mjs';
import {mountDistrictMap} from './burrow-district-map.mjs';
import { hubObjectiveRoutes,createHubWaypointTracker,selectBurrowStickGuide } from './hub-navigation.mjs';
import { CANON,DAY_GATE,STATIONS,PUBLIC_COURTS,STALLS,spawnAt,stepHub,pos,groundAt,waterAt,nearestStation,objectiveFor,terraceObjectiveFor,clamp,hubFrameSeconds,createSettlementCameraDamping,createSettlementHudCadence,createSettlementControlSync,hubRenderDensity,hubRenderPressure,hubShadowBudget,hubCameraClearance,createHubCameraBroadphase,settlementHeadingChanged,drawSettlementHeading,createSettlementFrameGuard,createSettlementFrameLoop,bindSettlementPointer,bindSettlementWheel,settlementCameraInput,createSettlementKeyboardState,burrowGuideSample,createSettlementGuideMarker } from './hub-layout.mjs';
import {createSettlementPositionCheckpoint,BURROW_GUIDE_INTERMEDIATE_GAIN} from './hub-layout.mjs';
import {createLatchfordStaticCulling} from './latchford-scene.mjs';

// The terrain is one indexed draw. Consecutive strips retain the original
// triangle order, UVs, normals, colours and height field. A strip can leave
// the submitted prefix only if its full bounds miss one frustum plane.
function createGroundCulling(mesh){
 const g=mesh.geometry,index=g.index,positions=g.attributes.position;
 const stride=20*6; // 20 neighbouring grid cells, 40 triangles
 const original=index.array.slice(),length=Math.ceil(original.length/stride);
 const strips=[],slots=new Uint32Array(length),vertex=new T.Vector3();
 // Indexed neighbouring triangles repeat the same vertices. A per-strip
 // stamp visits each position only once, preserving the exact bounds and
 // original ordered indices. No changes to the frustum or terrain surface.
 const seen=new Uint32Array(positions.count);
 for(let i=0;i<length;i++){
  const source=original.subarray(i*stride,(i+1)*stride),box=new T.Box3(),stamp=i+1;
  for(const id of source){
   if(seen[id]===stamp)continue;
   seen[id]=stamp;box.expandByPoint(vertex.fromBufferAttribute(positions,id));
  }
  strips.push({source,box:box.expandByScalar(.5)});slots[i]=i;
 }
 // Spatial bins collect nearby strips across rows. Test their union once
 // before scanning the original index order. Rejecting a bin cannot reject
 // a visible strip. Surviving strips test only unresolved bin planes.
 const bins=new Map();
 for(const strip of strips){
  const {min,max}=strip.box,key=Math.floor((min.x+max.x)/120)+','+Math.floor((min.z+max.z)/120);
  let bin=bins.get(key);
  if(!bin){bin={box:new T.Box3(),mask:63};bins.set(key,bin);}
  bin.box.union(strip.box);strip.bin=bin;
 }
 const blocks=[...bins.values()];
 index.setUsage(T.DynamicDrawUsage);
 const local=new T.Matrix4(),previous=new T.Matrix4(),frustum=new T.Frustum(),corner=new T.Vector3();
 // A bin wholly on the visible side of a plane proves the same for every
 // strip it encloses. Keep only unresolved planes for the exact strip test.
 // Use the same support point and distance arithmetic as Three's box test.
 function supportDistance(box,plane,positive){
  const {min,max}=box,n=plane.normal;
  corner.set((n.x>0)===positive?max.x:min.x,(n.y>0)===positive?max.y:min.y,(n.z>0)===positive?max.z:min.z);
  return plane.distanceToPoint(corner);
 }
 function binMask(box){
  let mask=0;
  for(let i=0;i<6;i++){
   const plane=frustum.planes[i];
   const upper=supportDistance(box,plane,true);
   if(upper<0)return -1;
   const lower=supportDistance(box,plane,false);
   if(!Number.isFinite(upper)||!Number.isFinite(lower)||lower<0)mask|=1<<i;
  }
  return mask;
 }
 function stripVisible(strip){
  let mask=strip.bin.mask;
  if(mask===-1)return false;
  while(mask){
   const bit=mask&-mask,i=31-Math.clz32(bit);
   if(supportDistance(strip.box,frustum.planes[i],true)<0)return false;
   mask^=bit;
  }
  return true;
 }
 let ready=false,system,reversed;
 function submit(all){
  let count=0,slot=0,start=original.length,end=0;
  if(!all)for(const block of blocks)block.mask=binMask(block.box);
  for(let i=0;i<length;i++){
   const strip=strips[i];
   if(!all&&!stripVisible(strip))continue;
   if(slots[slot]!==i){
    slots[slot]=i;index.array.set(strip.source,count);
    start=Math.min(start,count);end=count+strip.source.length;
   }
   slot++;count+=strip.source.length;
  }
  // Also cover changes queued since a previous update whose draw was
  // skipped. Do not touch any buffer for an unchanged selection.
  if(end>start){
   for(const r of index.updateRanges){start=Math.min(start,r.start);end=Math.max(end,r.start+r.count);}
   index.clearUpdateRanges();index.addUpdateRange(start,end-start);index.needsUpdate=true;
  }
  const limit=count===original.length?Infinity:count;
  const changed=g.drawRange.count!==limit||end>start;
  if(changed)g.setDrawRange(0,limit);
  return changed;
 }
 return {
  update(camera,projection){
   mesh.updateWorldMatrix(true,false);
   local.multiplyMatrices(projection,mesh.matrixWorld);
   if(!local.elements.every(Number.isFinite)||!local.determinant()){ready=false;return submit(true);}
   if(ready&&local.equals(previous)&&system===camera.coordinateSystem&&reversed===camera.reversedDepth)return false;
   previous.copy(local);system=camera.coordinateSystem;reversed=camera.reversedDepth;ready=true;
   frustum.setFromProjectionMatrix(local,system,reversed);
   return submit(false);
  },
  restore(){ready=false;return submit(true);},
 };
}

// Capture static opaque scenery only, before adding the player, guide and
// waypoint. Shadow casters must remain complete for their separate camera.
// Camera clipping is shared by normal, reduced-cost and cinematic frames.
export {buildGround,buildTown};
// Instancing is a draw optimization, not permission for the camera to pass
// through solid architecture. Snapshot each opted-in static instance before
// culling can compact its slots. Never use the aggregate batch AABB: that
// would make the open space between stall posts an invisible camera wall.
export function townInstanceCameraSolids(meshes){
 const solids=[],instance=new T.Matrix4(),world=new T.Matrix4(),bounds=new T.Box3();
 for(const mesh of meshes){
  if(!mesh.isInstancedMesh||mesh.userData.cameraSolidInstances!==true)continue;
  if(mesh.geometry.boundingBox===null)mesh.geometry.computeBoundingBox();
  mesh.updateWorldMatrix(true,false);
  for(let i=0;i<mesh.count;i++){
   mesh.getMatrixAt(i,instance);world.multiplyMatrices(mesh.matrixWorld,instance);
   bounds.copy(mesh.geometry.boundingBox).applyMatrix4(world);
   const min=bounds.min.toArray(),max=bounds.max.toArray();
   if([...min,...max].every(Number.isFinite))solids.push({min,max});
  }
 }
 return solids;
}
/** Bake only the authored, stationary scenery collected before the resident
 * and hero rigs are mounted. Water animation changes texture offsets, not
 * mesh transforms; instance culling changes instance slots, not object poses.
 * The fixed settlement root no longer forces every child to rebuild its
 * world transform. Lights, residents, contact patches and guide markers
 * retain normal live transforms, including during cinematics. */
export function prepareBurrowStaticTransforms(scene,scenery){
 scene.updateMatrixWorld(true);
 scene.matrixAutoUpdate=false;
 for(const object of scenery)if(object.parent===scene&&object.isMesh)object.matrixAutoUpdate=false;
}
export function createBurrowCulling(scene,m){
 const instances=createLatchfordStaticCulling(scene.children.filter(o=>
  o.isInstancedMesh&&o.count>1&&!o.castShadow&&!Array.isArray(o.material)&&!o.material.transparent));
 const mesh=scene.children.find(o=>o.isMesh&&o.material===m.ground);
 const terrain=mesh?.geometry.index&&!mesh.castShadow?createGroundCulling(mesh):null;
 const projection=new T.Matrix4();let dead=false;
 function restore(){
  if(dead)return false;
  const changed=instances.restore();
  return Boolean(terrain?.restore()||changed);
 }
 return {
  update(camera){
   if(dead)return false;
   camera.updateWorldMatrix(true,false);
   projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
   if(!projection.elements.every(Number.isFinite)||!projection.determinant())return restore();
   const changed=instances.update(camera);
   return Boolean(terrain?.update(camera,projection)||changed);
  },
  restore,
  dispose(){if(dead)return;dead=true;instances.dispose();},
 };
}
const ASSET='/blackroot/assets/',GOLD='#ffd37f',CREAM='#f9ecd3',MINT='#9ad7bc',BLUE='#91cffa';
const hash=n=>{const v=Math.sin(n*127.1+9.32)*43758.5453;return v-Math.floor(v);};
const el=(tag,style='',text)=>{const e=document.createElement(tag);e.style.cssText=style;if(text)e.textContent=text;return e;};
function button(label,style=''){
 const e=el('button','font:800 13px system-ui;color:'+CREAM+';background:linear-gradient(#345b4a,#142f26);border:1px solid #a39c73;border-bottom:3px solid #071b15;border-radius:12px;min-height:46px;padding:9px 13px;touch-action:none;-webkit-user-select:none;user-select:none;cursor:pointer;pointer-events:auto;'+style,label);e.type='button';return e;
}
export async function loadBurrowMaterialMaps(loader,name,resources,aniso){
 const [map,normalMap,roughnessMap]=await loadAll(['diff','nor_gl','rough'].map(key=>loader.loadAsync(ASSET+name+'/'+name+'_'+key+'_1k.jpg').then(t=>{
  t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=aniso;resources.add(t);if(key==='diff')t.colorSpace=T.SRGBColorSpace;return t;
 })));
 return {map,normalMap,roughnessMap,normalScale:new T.Vector2(.83,.83)};
}
// Keep the original scan's resources even when a source mesh is not instanced.
 // Shared geometry, material and texture identities are released once, including
 // a scan that resolves after an aborted mount has already closed ownership.
export const createBurrowMeshLifetime=createSettlementMeshLifetime;
function strip(a,b,width,offset=.045){
 const len=Math.hypot(b[0]-a[0],b[1]-a[1])||1,dx=-(b[1]-a[1])/len*width/2,dn=(b[0]-a[0])/len*width/2;
 const p=[a[0]+dx,a[2]+offset,-a[1]-dn,a[0]-dx,a[2]+offset,-a[1]+dn,b[0]+dx,b[2]+offset,-b[1]-dn,b[0]-dx,b[2]+offset,-b[1]+dn];
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute([0,0,width/4,0,0,len/4,width/4,len/4],2));g.setIndex([0,2,1,1,2,3]);g.computeVertexNormals();
 if(g.attributes.normal.getY(0)<0){g.setIndex([0,1,2,1,3,2]);g.computeVertexNormals();}return g;
}
// Shared world-space paving projection, including plaza and crossing
// geometry. Wood grain and animated water keep their separate mappings.
function pavingWorldUV(g,x=0,n=0){
 const p=g.attributes.position,uv=g.attributes.uv;
 for(let i=0;i<p.count;i++)uv.setXY(i,(p.getX(i)+x)/4,(-p.getZ(i)+n)/4);
 uv.needsUpdate=true;return g;
}
// Broad, static mineral wear breaks the repeating eight-metre tile without
// changing its UVs or the surveyed floor. Fade to the original stone at
// court boundaries and along the road ribbons, so shared surfaces meet cleanly.
export function courtPavingGeometry(c){
 const g=new T.PlaneGeometry(c.w,c.d,Math.ceil(c.w/5),Math.ceil(c.d/5));
 g.rotateX(-Math.PI/2);pavingWorldUV(g,c.x,c.n);
 const p=g.attributes.position,colors=new Float32Array(p.count*3);
 const smooth=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v);};
 for(let i=0;i<p.count;i++){
  const lx=p.getX(i),ln=-p.getZ(i),x=c.x+lx,n=c.n+ln;
  let clearance=Infinity;
  for(const r of CANON.routes){
   const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len2=dx*dx+dn*dn;
   const t=len2?Math.max(0,Math.min(1,((x-a[0])*dx+(n-a[1])*dn)/len2)):0;
   clearance=Math.min(clearance,Math.hypot(x-a[0]-t*dx,n-a[1]-t*dn)-r.width/2);
  }
  const edge=Math.min(c.w/2-Math.abs(lx),c.d/2-Math.abs(ln));
  const fade=smooth(edge/8)*smooth(clearance/7);
  const mineral=.5+.25*Math.sin(x*.093+n*.137)+.25*Math.cos(x*.173-n*.071);
  const damp=.5+.5*Math.cos(x*.12+n*.064+Math.sin(n*.091));
  colors.set([1-fade*(.08+.17*mineral),1-fade*(.07+.18*mineral+.025*damp),1-fade*(.09+.16*mineral+.045*damp)],i*3);
 }
 g.setAttribute('color',new T.BufferAttribute(colors,3));return g;
}
function roadGeometry(a,b,width,offset,wood){
 const caps=wood?null:levelRoadCaps(a,b,width,CANON.crossings,waterAt);
 if(caps){
  const p=levelRoadRibbon(a,b,width,offset,...caps),g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p.positions,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(p.uv,2));
  g.setIndex(p.indices);g.computeVertexNormals();return g;
 }
 const g=strip(a,b,width,offset);
 return wood?g:pavingWorldUV(g);
}
function waterMesh(g,m,x=0,y=0,z=0){
 const p=g.attributes.position,uv=g.attributes.uv;
 for(let i=0;i<p.count;i++)uv.setXY(i,...waterSurfaceUV(p.getX(i)+x,p.getZ(i)+z));
 uv.needsUpdate=true;
 const mesh=new T.Mesh(g,m);mesh.position.set(x,y,z);mesh.receiveShadow=true;return mesh;
}
function waterDisc(scene,m,y,r){
 const g=new T.CircleGeometry(r,48);g.rotateX(-Math.PI/2);
 // The fountain retains its original material tint with the shared vertex-colour water material.
 g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(1),3));
 scene.add(waterMesh(g,m,0,y,0));
}
function sunwellMasonry(scene,m,profile){
 const segments=64,g=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),segments);
 const uv=g.attributes.uv,arc=[0];
 for(let j=1;j<profile.length;j++)arc.push(arc[j-1]+Math.hypot(profile[j][0]-profile[j-1][0],profile[j][1]-profile[j-1][1]));
 const repeat=Math.max(1,Math.round(Math.PI*2*Math.max(...profile.map(p=>p[0]))/4));
 for(let i=0;i<=segments;i++)for(let j=0;j<profile.length;j++)uv.setXY(i*profile.length+j,i/segments*repeat,arc[j]/4);
 const mesh=new T.Mesh(g,m);mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);
}
// The counter is a solid collision-matched cabinet, not an accessible void.
// Recessed individual boards, stiles, a plinth and a cap share one instanced
// mesh and the original wood PBR maps. All detail stays inside the old box.
export function marketCounterGeometry(w,d){
 if(!Number.isFinite(w)||!Number.isFinite(d)||w<1||d<1)throw RangeError('Invalid market counter');
 const parts=[];
 const part=(x,y,z,sx,sy,sz,tone)=>{
  const g=boxGeometry(sx,sy,sz),rgb=new Float32Array(g.attributes.position.count*3).fill(tone);
  g.translate(x,y,z);g.setAttribute('color',new T.BufferAttribute(rgb,3));parts.push(g);
 };
 part(0,.55,0,w-.16,.88,d-.16,.66); // backing behind shallow board seams
 part(0,.055,0,w,.11,d,.76);
 part(0,1.045,0,w,.11,d,1);
 const boardRun=(span,other,axis)=>{
  const count=Math.ceil((span-.18)/.48),width=(span-.18)/count;
  for(const sign of [-1,1]){
   for(let i=0;i<count;i++){
    const u=-span/2+.09+(i+.5)*width,v=sign*(other/2-.055),tone=.76+.18*hash(i*17+axis*29+sign*11);
    if(axis===0)part(u,.55,v,width-.016,.88,.07,tone);
    else part(v,.55,u,.07,.88,width-.016,tone);
   }
   for(const edge of [-1,1]){
    const u=edge*(span/2-.09),v=sign*(other/2-.04);
    if(axis===0)part(u,.55,v,.14,.88,.08,.91);
    else part(v,.55,u,.08,.88,.14,.91);
   }
  }
 };
 boardRun(w,d,0);boardRun(d,w,1);
 const g=mergeGeometries(parts,false);parts.forEach(p=>p.dispose());g.computeBoundingBox();g.computeBoundingSphere();return g;
}
// A shallow lobed fruit retains the previous unit radius and uses the same
// segment budget. The colour variation is multiplied by each produce tint.
export function marketFruitGeometry(){
 const g=new T.SphereGeometry(1,12,8),p=g.attributes.position,c=[];
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),angle=Math.atan2(z,x),r=Math.hypot(x,z);
  const lobes=.94+.06*Math.cos(angle*5)*r;
  p.setXYZ(i,x*lobes,y*(.93+.035*Math.cos(angle*5)*r),z*lobes);
  const v=.83+.12*(y+1)/2+.04*Math.cos(angle*3)*r;c.push(v,v,v*.97);
 }
 g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return g;
}
// Hand-thrown storage vessels: the profile doubles back down the inside of
// the mouth, so the rim and dark interior are geometry, not a painted lid.
export function marketPotteryGeometry(){
 const profile=[[0,-.5],[.46,-.5],[.54,-.44],[.74,-.36],[.91,-.18],[.95,.02],[.84,.22],[.57,.34],[.50,.40],[.58,.45],[.58,.5],[.43,.5],[.40,.43],[.43,.34],[.65,.19],[.76,.02],[.71,-.16],[.52,-.32],[0,-.39]];
 const segments=16,g=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),segments),c=[];
 for(let i=0;i<=segments;i++)for(let j=0;j<profile.length;j++){
  const [r,y]=profile[j],inner=j>=11,band=y>-.28&&y<-.13?.84:1;
  const v=(inner?.43+.10*(y+.5):.84+.12*hash(j*19))*band;
  c.push(v,v*.96,v*.91);
 }
 g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.computeBoundingBox();g.computeBoundingSphere();return g;
}
function boxGeometry(w,h,d){
 const g=new T.BoxGeometry(w,h,d),uv=g.attributes.uv,s=[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
 for(let i=0;i<uv.count;i++){const [a,b]=s[Math.floor(i/4)];uv.setXY(i,uv.getX(i)*a/3,uv.getY(i)*b/3);}return g;
}
function box(parent,m,x,y,z,w,h,d,rotation=0){
 const mesh=new T.Mesh(boxGeometry(w,h,d),m);mesh.position.set(x,y,z);mesh.rotation.y=rotation;mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function cylinder(parent,m,x,y,z,r1,r2,h,seg=24){
 const mesh=new T.Mesh(new T.CylinderGeometry(r1,r2,h,seg),m);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function roof(parent,m,x,y,z,w,d,rise){
 const plan=gabledRoofPlan(w,d,rise,true),g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(plan.positions,3));
 g.setAttribute('uv',new T.Float32BufferAttribute(plan.uv,2));g.setIndex(plan.indices);
 for(const group of plan.groups)g.addGroup(group.start,group.count,group.materialIndex);
 g.computeVertexNormals();g.computeBoundingSphere();
 const mesh=new T.Mesh(g,[m.roof,m.plaster,m.wood]);mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function batch(parent,g,m,records){
 if(!records.length){g.dispose();return;}
 const mesh=new T.InstancedMesh(g,m,records.length),o=new T.Object3D();
 records.forEach((r,i)=>{o.position.set(...r.p);o.scale.set(...r.s);o.rotation.set(...(r.rot||[0,0,0]));o.updateMatrix();mesh.setMatrixAt(i,o.matrix);if(r.c)mesh.setColorAt(i,new T.Color(r.c));});
 mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function buildGround(scene,m){
 // Continuous landscape with the canonical open water race recessed below
 // the paths. Strip meshes reproduce the registered widths and elevations.
 const g=new T.PlaneGeometry(600,440,200,146);g.rotateX(-Math.PI/2);
 const p=g.attributes.position,uv=g.attributes.uv,colors=new Float32Array(p.count*3),c=new T.Color();
 const field=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt),grass=new T.Color('#879575'),loam=new T.Color('#c0aa86'),wet=new T.Color('#596f56'),ridge=new T.Color('#8b9372');
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),n=-p.getZ(i),sample=field(x,n);
  p.setY(i,sample.height);
  uv.setXY(i,(x+300)/6,(n+220)/6);
  c.copy(grass).lerp(loam,sample.soil*.65).lerp(wet,sample.damp*.58).lerp(ridge,sample.relief*.25);
  colors.set([c.r,c.g,c.b],i*3);
 }
 g.setAttribute('color',new T.BufferAttribute(colors,3));g.computeVertexNormals();const terrainMesh=new T.Mesh(g,m.ground);terrainMesh.receiveShadow=true;scene.add(terrainMesh);
 const supports=[],rails=[],posts=[],deckEdges=[],pierCaps=[];
 // Keep the original surveyed ribbons and ordered depth offsets. Join only
 // contiguous, same-material runs, with a small cap so distant roads still
 // leave the frustum in bounded groups. These are receivers, never casters.
 const roadParts=[];let roadMaterial=null;
 const flushRoads=()=>{
  if(!roadParts.length)return;
  const joined=roadParts.length===1?roadParts[0]:mergeGeometries(roadParts,false);
  if(roadParts.length>1)roadParts.forEach(part=>part.dispose());
  const road=new T.Mesh(joined,roadMaterial);road.name='Burrow surveyed road ribbons';
  road.receiveShadow=true;scene.add(road);roadParts.length=0;
 };
 CANON.routes.forEach((r,i)=>{
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b],wood=r.a==='bridge_w'&&r.b==='bridge_e',material=wood?m.wood:m.paving;
  if(roadMaterial!==material||roadParts.length===8)flushRoads();
  roadMaterial=material;roadParts.push(roadGeometry(a,b,r.width,.045+i*.0004,wood));
  if(a[2]>1||b[2]>1){
   const plan=raisedDeckPlan(a,b,r.width,.045+i*.0004),edge=new T.BufferGeometry();
   edge.setAttribute('position',new T.Float32BufferAttribute(plan.positions,3));edge.setAttribute('uv',new T.Float32BufferAttribute(plan.uv,2));edge.setIndex(plan.indices);edge.computeVertexNormals();deckEdges.push(edge);
   const len=Math.hypot(b[0]-a[0],b[1]-a[1]);
   for(let d=4;d<len;d+=8){
    const t=d/len,h=a[2]+t*(b[2]-a[2]),x=a[0]+t*(b[0]-a[0]),z=-a[1]-t*(b[1]-a[1]);
    // Existing pier spacing retained. Shorter piers near ground need no cap.
    const underside=h+.045+i*.0004-.42;
    if(underside>.4){const cap=.28,shaft=underside-cap;supports.push({p:[x,shaft/2,z],s:[.8,shaft,.8]});pierCaps.push({p:[x,underside-cap/2,z],s:[1.55,cap,1.55]});}
   }
  }
 });
 flushRoads();
 for(const c of PUBLIC_COURTS){const plaza=new T.Mesh(courtPavingGeometry(c),m.courtPaving);plaza.name='Burrow weathered court paving';plaza.position.set(c.x,c.h+.065,-c.n);plaza.receiveShadow=true;scene.add(plaza);}
 const race=waterRaceShadingPlan(CANON.water),raceGeometry=new T.BufferGeometry();
 raceGeometry.setAttribute('position',new T.Float32BufferAttribute(race.positions,3));
 raceGeometry.setAttribute('uv',new T.Float32BufferAttribute(race.uv,2));
 raceGeometry.setAttribute('color',new T.Float32BufferAttribute(race.color,3));
 raceGeometry.setIndex(race.indices);raceGeometry.computeVertexNormals();
 scene.add(waterMesh(raceGeometry,m.water));
 for(const c of CANON.crossings){
  const [x,n,h]=c.at,ns=c.id==='BRW-C02',a=ns?[x,n-c.span/2,h]:[x-c.span/2,n,h],b=ns?[x,n+c.span/2,h]:[x+c.span/2,n,h];
  const wood=c.id==='BRW-C01',deck=strip(a,b,c.width,.09);scene.add(new T.Mesh(wood?deck:pavingWorldUV(deck),wood?m.wood:m.paving));
  for(const side of [-1,1]){
   for(let q=-c.span/2;q<=c.span/2;q+=2)posts.push({p:[ns?x+side*c.width/2:x+q,h+.58,-(ns?n+q:n+side*c.width/2)],s:[.15,1.16,.15]});
   rails.push({p:[ns?x+side*c.width/2:x,h+1.03,-(ns?n:n+side*c.width/2)],s:ns?[.14,.16,c.span]:[c.span,.16,.14]});
  }
 }
 if(deckEdges.length){const edges=mergeGeometries(deckEdges,false);deckEdges.forEach(g=>g.dispose());const deck=new T.Mesh(edges,m.retaining);deck.receiveShadow=true;scene.add(deck);}
 batch(scene,new T.BoxGeometry(1,1,1),m.stone,supports);batch(scene,new T.BoxGeometry(1,1,1),m.retaining,pierCaps);batch(scene,new T.BoxGeometry(1,1,1),m.wood,[...posts,...rails]);
 return burrowTerrainHeightSampler(g);
}
// Curved tapered foliage blade: center ridge and lifted tip, not a sphere.
// Shared by all instanced leaves; the surface uses two sculpted quads per row.
function gardenLeafGeometry(){
 const g=new T.BufferGeometry(),p=[],uv=[],shade=[],idx=[],widths=[.02,.65,.97,.57,.012];
 for(let i=0;i<5;i++){
  const t=i/4,x=t*2-1,dome=Math.sin(t*Math.PI),y=.56*dome-.13*t*t;
  for(const side of [-1,0,1]){
   const w=widths[i],vein=side===0?.10*dome:0;
   p.push(x,y+vein+side*.14*t*dome,side*w+.16*dome);
   uv.push(t,(side+1)/2);
   const light=.54+.45*t+vein*1.9;
   shade.push(light*(.94+.13*t),light,light*.91);
  }
 }
 for(let i=0;i<4;i++)for(let j=0;j<2;j++){const a=i*3+j;idx.push(a,a+1,a+3,a+1,a+4,a+3);}
 g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(shade,3));g.setIndex(idx);g.computeVertexNormals();
 // Reserve the full bend envelope before static culling captures bounds.
 g.computeBoundingBox();g.boundingBox.min.y-=.15;g.boundingBox.max.y+=.15;
 g.boundingBox.min.z-=.26;g.boundingBox.max.z+=.26;
 g.boundingSphere=g.boundingBox.getBoundingSphere(new T.Sphere());
 g.attributes.position.setUsage(T.DynamicDrawUsage);g.attributes.normal.setUsage(T.DynamicDrawUsage);
 return g;
}
// Two low-amplitude waves flex the blade without detaching its root.
// The entire first row stays fixed. Bounds above include every phase.
function gardenLeafPose(base,out,seconds,phase){
 const lift=.10*Math.sin(seconds*1.37+phase)+.035*Math.sin(seconds*2.63+phase*.7);
 const sway=.19*Math.sin(seconds*1.06+phase+.8)+.05*Math.sin(seconds*2.17-phase*.4);
 for(let i=0;i<base.length;i+=3){
  const t=(base[i]+1)*.5,w=t*t;
  out[i]=base[i];out[i+1]=base[i+1]+w*lift;out[i+2]=base[i+2]+w*sway;
 }
}
// Animate six shared crop geometries, not 3,872 individual transforms.
// The existing lifecycle, save and map gates suspend this presentation clock.
function createGardenWind(meshes,deferUntilDraw=false){
 const entries=meshes.map((mesh,i)=>({mesh,g:mesh.geometry,base:mesh.geometry.attributes.position.array.slice(),phase:i*1.173,applied:0}));
 let clock=0,sample=0;
 const flush=()=>{
  let changed=false;
  for(const entry of entries){
   const {mesh,g,base,phase}=entry;
   // Only the final-camera static culler may prove an empty receiver batch.
   // Future shadow casters and non-instanced fixtures must stay current.
   if(entry.applied===sample||(deferUntilDraw&&mesh.isInstancedMesh&&mesh.count===0&&!mesh.castShadow))continue;
   gardenLeafPose(base,g.attributes.position.array,sample/20,phase);
   g.attributes.position.needsUpdate=true;g.computeVertexNormals();
   entry.applied=sample;changed=true;
  }
  return changed;
 };
 const advance=(dt,calm=false)=>{
  if(calm||!Number.isFinite(dt)||dt<=0||entries.length===0)return false;
  clock+=Math.min(dt,.1);
  const next=Math.floor(clock*20+1e-9);
  if(next===sample)return false;
  sample=next;
  if(!deferUntilDraw)flush();
  return true;
 };
 advance.flush=flush;
 return advance;
}
// One shared draw per terrace. World-scale soil grain and planted depressions
// replace the stretched box tops. Vertex shading preserves root contact on
// devices where the directional shadow pass is disabled.
function gardenBedGeometry(block){
 const g=new T.BufferGeometry(),p=[],uv=[],shade=[],idx=[];
 for(const bed of block.beds)for(const {a,b,z,roots} of bed.parts){
  const stations=[[a,0,z],[a+.24,.5,z]];
  for(const [x,base] of roots){
   stations.push([x-.29,.68,base],[x,1,base],[x+.29,.68,base]);
  }
  stations.push([b-.24,.5,z],[b,0,z]);
  let prev=null;
  for(const [x,weight,base] of stations){
   const first=p.length/3;
   for(const delta of [-1.4,-1,base-z,1,1.4]){
    const edge=Math.abs(delta),centre=edge<.5;
    const h=weight===0||edge>1.1?.004:centre?.175:.115;
    const v=centre?1-.48*weight*weight:edge>1.1?.58:.90;
    p.push(x-block.x,h,z+delta+block.n);uv.push(x/2.8,-(z+delta)/2.8);shade.push(v,v,v);
   }
   if(prev!==null)for(let i=0;i<4;i++)idx.push(prev+i,prev+i+1,first+i,first+i,prev+i+1,first+i+1);
   prev=first;
  }
 }
 g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setAttribute('color',new T.Float32BufferAttribute(shade,3));g.setIndex(idx);g.computeVertexNormals();return g;
}
// The same vertex-colour materials also draw unshaded surfaces. Supply
// neutral multipliers explicitly instead of relying on GL attribute state.
function gardenNeutralGeometry(g){
 g.setAttribute('color',new T.BufferAttribute(new Float32Array(g.attributes.position.count*3).fill(1),3));
 return g;
}
// Small bracket-mounted flower boxes on the outside of the stair fascias,
// climbing vines on the three inward retaining walls. All detail is static,
// with one bounded crop batch per height and no new camera/collision solids.
function terraceEdges(scene,m){
 const {sin,cos,PI}=Math;
 const tones=[0x356843,0x438348,0x87a842,0x60983e,0x265a40];
 const flowers=[0xe97253,0xffcc59,0xce91d7,0xffefd2,0x80aad9];
 const cedar=0x985b34,oak=0x653b23,rail=0xbc8450,strap=0x495543,brass=0xf5be63;
 const color=new T.Color();
 for(const [level,boxes,trellises] of [
  [6,[-106.85,109.45,-113.2,116.4,-119.9,122.3],[108.4,119.9]],
  [12,[124.95,-127.8,129.8,-131.3,132.35,137.6,-139.25,142.1],[128.5,141.5]],
  [18,[-145.65,148.2,-150.45,153.7,-156.1,158.45,-160.65],[149.5,155.2,159.7]]
 ]){
  const positions=[],colors=[],indices=[];
  const vertex=(x,y,n,c,gain=1)=>{
   color.set(c);colors.push(color.r*gain,color.g*gain,color.b*gain);
   // Press the wall foliage into the existing 22 cm camera setback.
   // Leave its north/south spread and the freestanding boxes unchanged.
   if(Math.abs(x)>3.2)x=Math.sign(x)*(4+(Math.abs(x)-4)*.28);
   positions.push(x,y,-n);return positions.length/3-1;
  };
  function block(x,y,n,w,h,d,c,slope=0){
   // Separate corners per face keep the cut timber edges crisp.
   for(const side of [-1,1])for(let axis=0;axis<3;axis++){
    const i=positions.length/3;
    for(const [a,b] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
     const dx=axis===0?side:axis===1?b:a,dy=axis===1?side:axis===2?b:a,dn=axis===2?side:axis===0?b:a;
     vertex(x+dx*w/2,y+dy*h/2+slope*dn*d/2,n+dn*d/2,c,axis===1?(side>0?1.08:.48):(.78+dy*.11));
    }
    if(side>0)indices.push(i,i+2,i+1,i,i+3,i+2);
    else indices.push(i,i+1,i+2,i,i+2,i+3);
   }
  }
  // Folded leaves, individual petals and heart-shaped ivy use one five-vertex
  // pattern. Bright folded ridges and shaded roots read even without shadows.
  function blade(x,y,n,a,length,width,lift,c){
   const u=cos(a),v=sin(a);
   const tip=vertex(x+length*u,y+lift,n+length*v,c,1.08);
   const root=vertex(x,y,n,c,.49);
   const dx=x+u*length*.46,dn=n+v*length*.46,h=y+lift*.55;
   const left=vertex(dx-v*width,h+width*.27,dn+u*width,c,.82);
   const right=vertex(dx+v*width,h+width*.18,dn-u*width,c,.77);
   const vein=vertex(dx,h+width*.89,dn,c,1.27);
   indices.push(root,vein,left,left,vein,tip,root,right,vein,vein,right,tip);
  }
  function flower(x,y,n,s,c,phase){
   for(let j=0;j<5;j++)blade(x,y,n,phase+j*PI*.4,s,s*.49,s*.29,c);
   block(x,y+s*.19,n,s*.43,s*.38,s*.43,brass);
  }
  // Sloping cedar rails join the boxes to the stone fascia. Interrupt
  // both edges at the public junction and the resident's standing place.
  const stretches=level===6?[[106,123]]:level===12?[[123,131.65],[138.4,143]]:[[143,161.5]];
  for(const [a,b] of stretches)for(const sign of [-1,1]){
   const x=sign*1.635,mid=(a+b)/2,y=6+.2*(mid-105);
   block(x,y+.256,mid,.144,.093,b-a,rail,.2);
   block(x,y-.11,mid,.175,.114,b-a,oak,.2);
   const count=Math.ceil((b-a)/2.6);
   for(let k=0;k<count;k++){
    const n=a+(k+.5)*(b-a)/count,h=6+(n-105)*.2;
    block(x,h+.055,n,.21,.61,.137,cedar);
    block(x,h+.342,n,.241,.064,.18,strap);
    block(x-.109*sign,h+.168,n,.026,.071,.072,brass);
   }
  }
  // Every bracket meets the outside face at x=±1.5 below the paving.
  // End boxes leave the two diagonal cart approaches and gardener free.
  for(const mark of boxes){
   const side=Math.sign(mark),n=Math.abs(mark),x=side*2.015;
   const y=6+(n-105)*.2;
   const kind=Math.floor(n)%flowers.length;
   block(x,y+.085,n,.69,.43,1.6,cedar);
   block(x,y+.308,n,.67,.04,1.55,0x463322);
   for(const end of [-1,1]){
    const at=n+end*.58;
    block(side*1.94,y-.17,at,.88,.095,.14,oak);
    block(x,y+.09,at,.717,.48,.093,strap);
    block(side*1.646,y+.14,at,.033,.067,.061,brass);
    block(x+side*end*.35,y+.334,n,.076,.11,1.68,rail);
    block(x,y+.334,n+end*.802,.65,.11,.081,rail);
    block(x,y+.06,n+end*.804,.675,.042,.023,oak);
    for(const dx of [-.24,.24])block(x+dx,y+.18,n+end*.814,.048,.053,.03,brass);
   }
   block(side*1.664,y+.046,n,.02,.031,1.60,oak);
   if(kind%2===0){
    const px=x+.125*side;
    block(px,y+.391,n-.797,.037,.032,.21,tones[0]);
    block(px,y+.213,n-.89,.038,.379,.041,tones[0]);
    for(let j=0;j<6;j++)blade(px,y+.39-j*.072,n-.89,j%2?-.63:-2.5,.178,.083,-.14,tones[j%5]);
   }
   for(let k=0;k<5;k++){
    const a=n*3.04+k*2.39,px=x+.09*cos(a),pn=n+.286*(k-2);
    const height=.23+.28*(.5+.5*sin(a*1.4));
    for(let j=0;j<7;j++){
     const theta=a+j*2.4;
     blade(px,y+.32,pn,theta,.24+.051*sin(theta),.115,.14+.105*cos(theta+.4),tones[(k+j)%5]);
    }
    if(k%2===0){
     block(px,y+.32+height/2,pn,.028,height,.028,tones[0]);
     flower(px,y+.32+height,pn,.156+.029*cos(a),flowers[k===2?(kind+2)%5:kind],a);
    }
   }
  }
  // The inner stone faces are at x=±4. Tuck the vine heads just inside
  // their caps. The deep green runners break up the repeated masonry.
  for(const side of [-1,1])for(const center of trellises){
   const n=center+side*.16;
   for(const d of [-1.08,0,1.08])block(side*3.964,level-1.08,n+d,.095,2.11,.09,oak);
   for(const d of [.27,1.08,1.9])block(side*3.904,level-d,n,.072,.072,2.46,rail);
   for(let j=0;j<5;j++){
    const phase=n*.77+j*2.34;
    const len=1.23+1.24*(.5+.5*sin(phase)),pn=n+(j-2)*.515;
    block(side*3.955,level+.026,pn,.33,.062,.053,tones[0]);
    block(side*3.814,level+.042-len/2,pn,.041,len,.054,tones[1]);
    for(let k=0;k<9;k++){
     const h=level+.046-len*k/9,wave=phase+k*2.4;
     const angle=(side===1?PI:0)+(k%2?1:-1)*(.94+.18*cos(wave));
     blade(side*3.81,h,pn,angle,.37+.09*cos(wave),.171,.12*sin(wave)-.17,tones[(j+k)%5]);
    }
    if(j%2===1)flower(side*3.803,level+.046-len*.22,pn,.19,flowers[Math.floor(n+j)%5],phase);
   }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);g.computeVertexNormals();
  const mesh=batch(scene,g,m.crop,[{p:[0,0,0],s:[1,1,1]}]);
  mesh.name='Terrace edge planting '+level;
 }
}
// The surveyed landmark footprint includes its public approach, not just
// the building shell. Keep opaque walls within the footprint and away from
// the measured walk/cart lanes. These are presentation-only massing fits;
// the registered anchors, route graph, collision rules and quests are unchanged.
function buildTown(scene,m,terrainHeight){
 const posts=[],windows=[],lights=[],plants=[],cliffs=[[],[],[]],trees=[];
 const {size,data}=marketCanvasWeave(),canvasWeave=new T.DataTexture(data,size,size,T.RGBAFormat);
 canvasWeave.wrapS=canvasWeave.wrapT=T.RepeatWrapping;canvasWeave.colorSpace=T.SRGBColorSpace;
 canvasWeave.magFilter=T.LinearFilter;canvasWeave.minFilter=T.LinearMipmapLinearFilter;canvasWeave.generateMipmaps=true;canvasWeave.needsUpdate=true;
 const canopyGeometries=new Map(),counterGroups=new Map(),counterGeometries=new Map();
 const sunwell=sunwellMasonryProfiles();
 sunwellMasonry(scene,m.paving,sunwell.basin);waterDisc(scene,m.water,.7675,3.42);
 sunwellMasonry(scene,m.paving,sunwell.pedestal);waterDisc(scene,m.water,2.13,.80);
 STALLS.forEach(([x,n,w,d],i)=>{
  const counterKey=w+':'+d+':'+Math.sign(x)+':'+Math.sign(n);
  if(!counterGroups.has(counterKey))counterGroups.set(counterKey,{w,d,records:[]});
  counterGroups.get(counterKey).records.push({p:[x,0,-n],s:[1,1,1]});
  for(const sx of [-1,1])for(const sz of [-1,1])posts.push({p:[x+sx*(w/2-.25),1.85,-n+sz*(d/2-.25)],s:[.16,3.7,.16]});
  const mat=m.cloth.clone();mat.color.set(['#b97951','#4a836c','#c9ad66','#6f8e9d'][i%4]);
  mat.map=canvasWeave;mat.vertexColors=true;mat.side=T.DoubleSide;mat.roughness=.94;
  const variant=i%4,key=w+':'+d+':'+variant;
  if(!canopyGeometries.has(key)){
   const plan=marketCanopyPlan(w,d,variant),g=new T.BufferGeometry();
   g.setAttribute('position',new T.Float32BufferAttribute(plan.positions,3));
   g.setAttribute('uv',new T.Float32BufferAttribute(plan.uv,2));
   g.setAttribute('color',new T.Float32BufferAttribute(plan.shade,3));
   g.setIndex(plan.indices);g.computeVertexNormals();g.computeBoundingSphere();canopyGeometries.set(key,g);
  }
  // Crossbars remain within the counter's existing collision footprint.
  for(const side of [-1,1])posts.push({p:[x,3.67,-n+side*(d/2-.25)],s:[w-.34,.15,.15]});
  const canopy=new T.Mesh(canopyGeometries.get(key),mat);canopy.position.set(x,0,-n);
  canopy.castShadow=true;canopy.receiveShadow=true;scene.add(canopy);

 });
 const counterMaterial=m.wood.clone();counterMaterial.vertexColors=true;
 for(const {w,d,records} of counterGroups.values()){
  const key=w+':'+d;
  if(!counterGeometries.has(key))counterGeometries.set(key,marketCounterGeometry(w,d));
  const counter=batch(scene,counterGeometries.get(key),counterMaterial,records);
  counter.name='Sunwell market joined timber counters';counter.castShadow=true;counter.userData.cameraSolidInstances=true;
 }
 // Instanced merchandise on existing counter tops: four batches, no new
 // navigation obstacles. White base materials retain individual instance colors.
 const goods=marketDisplayPlan(),finish=new T.MeshStandardMaterial({color:0xffffff,roughness:.82}),fruitFinish=new T.MeshStandardMaterial({color:0xffffff,roughness:.62,vertexColors:true}),potteryFinish=new T.MeshStandardMaterial({color:0xffffff,roughness:.88,vertexColors:true});
 batch(scene,new T.BoxGeometry(1,1,1),finish,goods.boxes);
 batch(scene,marketFruitGeometry(),fruitFinish,goods.produce).name='Sunwell sculpted fruit';
 batch(scene,marketPotteryGeometry(),potteryFinish,goods.pots).name='Sunwell hollow pottery';
 batch(scene,new T.CylinderGeometry(.6,1,1,6),finish,goods.leaves);
 // Dressed masonry shares the owned six-metre retaining texture pair;
 // the same measured box UVs retain metric scale, with no added surfaces.
 // The 16 fixed footprints are retained; non-public building shells are
 // provisional massing. Public approaches are open, not invented doors.
 for(const l of CANON.landmarks){
  let [x,n,h]=l.at;const [w,d]=l.size;
  if(['BRW-01','BRW-12','BRW-13','BRW-14','BRW-15'].includes(l.id))continue;
  if(l.id==='BRW-04'){
   // Six independently culled crop blocks share the existing terrace envelope.
   // Mixed planting and flowering rows are decorative, never new quest objects.
   for(const block of gardenPlantingPlan(x,n)){
    const {x:xx,n:nn,level,coping,stems,leaves,flowers}=block;
    const wall=box(scene,[m.retaining,m.retaining,m.gardenSoil,m.stone,m.retaining,m.retaining],xx,level/2,-nn,70,level,17);
    gardenNeutralGeometry(wall.geometry);
    batch(scene,gardenBedGeometry(block),m.gardenSoil,[{p:[xx,level,-nn],s:[1,1,1]}]);
    batch(scene,boxGeometry(1,1,1),m.paving,coping.flatMap(r=>r.stones));
    batch(scene,new T.CylinderGeometry(1,1,1,5),m.stem,stems);
    const crop=batch(scene,gardenLeafGeometry(),m.crop,leaves);
    if(crop)crop.userData.gardenWind=true;
    batch(scene,gardenNeutralGeometry(new T.IcosahedronGeometry(1,0)),m.crop,flowers);
   }
   continue;
  }
  if(l.id==='BRW-03'){
   for(const {x:bx,n:bn,h:bh,width,depth} of hearthShellPlan(l)){box(scene,m.retaining,bx,bh/2,-bn,width,bh,depth);box(scene,m.plaster,bx,bh+3,-bn,width-2,6,depth-2);roof(scene,m,bx,bh+6,-bn,width,depth,2.3);}continue;
  }
  if(l.id==='BRW-08'){for(const side of [-1,1])box(scene,m.wood,x-6,1.1,-(n+side*(d/2-2)),w*.65,2.2,.24);continue;}
  const shell=buildingShellPlan(l);x=shell.x;n=shell.n;
  const {width,depth}=shell,height=l.id==='BRW-06'?9:6.3;
  if(l.id==='BRW-02'){for(const sx of [-1,1])for(const sz of [-1,1])posts.push({p:[x+sx*(width/2-1),h+height/2,-n+sz*(depth/2-1)],s:[.55,height,.55]});roof(scene,m,x,h+height,-n,width+2,depth+2,2.4);continue;}
  box(scene,m.retaining,x,h+.58,-n,width,1.16,depth);box(scene,m.plaster,x,h+height/2+.4,-n,width,height,depth);roof(scene,m,x,h+height+.5,-n,width+1.5,depth+1.8,2.5);
  for(const side of [-1,1]){
   for(let i=0;i<4;i++){const xx=x-width*.38+i*width*.25;posts.push({p:[xx,h+height/2+.4,-n+side*(depth/2+.06)],s:[.26,height,.18]});if(i!==1)windows.push({p:[xx+.75,h+3.25,-n+side*(depth/2+.12)],s:[1.35,1.6,.08]});}
   posts.push({p:[x,h+4.65,-n+side*(depth/2+.10)],s:[width,.24,.22]});
  }
  if(['BRW-07','BRW-10'].includes(l.id))box(scene,m.wood,x+width/2+.12,h+1.2,-n,.18,2.4,2.1);
  else if(l.id==='BRW-11')box(scene,m.wood,x,h+1.2,-n-depth/2-.12,2.1,2.4,.18);
  else box(scene,m.wood,x,h+1.2,-n+depth/2+.12,2.1,2.4,.18);
 }
 // The ordinary daytime gate is open. The public journey is still a
 // deliberate interaction at x=288. No collision or save boundary moves.
 for(const n of [-9,9])box(scene,m.retaining,282,3,-n,24,6,.65);
 box(scene,m.stone,282,6.4,0,24,.75,18.7);
 terraceEdges(scene,m);
 for(const part of DAY_GATE)box(scene,m[part.material],...part.at,...part.size);
 // Extend the paving beyond the hinge as scenery only.
 box(scene,m.paving,294,0,0,12,.08,6);
 for(const r of CANON.routes){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(let d=9;d<len-7;d+=25){const t=d/len,x=a[0]+t*dx-dn/len*(r.width/2+.5),n=a[1]+t*dn+dx/len*(r.width/2+.5),h=a[2]+t*(b[2]-a[2]);if(groundAt(x,n,h,.1)!==null||waterAt(x,n).d<4)continue;posts.push({p:[x,h+1.45,-n],s:[.15,2.9,.15]});lights.push({p:[x,h+2.8,-n],s:[.31,.38,.31]});}
 }
 const timber=batch(scene,new T.BoxGeometry(1,1,1),m.wood,posts);timber.name='Burrow solid timber supports';timber.userData.cameraSolidInstances=true;batch(scene,new T.BoxGeometry(1,1,1),m.window,windows);batch(scene,new T.SphereGeometry(1,12,8),m.lantern,lights);batch(scene,new T.IcosahedronGeometry(1,2),m.foliage,plants);
 for(let i=0;i<100;i++){const a=i/100*Math.PI*2,j=hash(i),x=Math.cos(a)*(292-j*9),n=Math.sin(a)*(212-j*9),h=40+j*14;
  // Keep decorative rock out of the vestibule and its line of sight.
  if(x>265&&Math.abs(n)<24)continue;
  cliffs[Math.floor(i*3/100)].push({p:[x,h*.46,-n],s:[13+j*9,h*.58,11+j*7],rot:[j*.12,a,j*.18],c:['#b9b09a','#9eaa96','#8f9d8b'][i%3]});}
 // Three contiguous sectors preserve all placements while allowing independent frustum culling.
 cliffs.forEach((sector,i)=>batch(scene,sculptCliffGeometry(new T.IcosahedronGeometry(1,2),i),m.cliff,sector));
 for(let i=0;i<260&&trees.length<24;i++){
  const x=(hash(i*3+1)-.5)*510,n=(hash(i*3+2)-.5)*360;
  if(x*x/65000+n*n/29000>1||Math.hypot(x,n)<48||waterAt(x,n).d<9||groundAt(x,n,0,0)!==null)continue;
  if(CANON.landmarks.some(l=>Math.abs(x-l.at[0])<l.size[0]/2+7&&Math.abs(n-l.at[1])<l.size[1]/2+7))continue;
  trees.push({p:[x,terrainHeight(x,n)-.03,-n],angle:hash(i+29)*6.28,height:9+hash(i+51)*8});
 }
 return {trees};
}
function scannedTrees(scene,asset,placements){
 asset.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(asset),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3()),base=new T.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z),o=new T.Object3D();
 // A single whole-settlement bounding sphere submitted all scanned trees
 // whenever any one tree was visible. Spatial batches share the original
 // geometry/material, but give Three independently cullable world bounds.
 const tiles=new Map();
 for(const p of placements){const key=Math.floor(p.p[0]/48)+','+Math.floor(p.p[2]/48);if(!tiles.has(key))tiles.set(key,[]);tiles.get(key).push(p);}
 let count=0;
 asset.traverse(node=>{if(!node.isMesh||node.isSkinnedMesh)return;
  // The shared island-tree scan stores its leaf masks as double-sided BLEND.
  // Match the expedition renderer's reviewed cutout treatment: retain every
  // leaf and its texture while avoiding two blended passes and hidden overdraw.
  for(const material of Array.isArray(node.material)?node.material:[node.material]){
   if(material.transparent){material.alphaTest=.16;material.transparent=false;material.depthWrite=true;material.alphaToCoverage=true;material.needsUpdate=true;}
  }
  for(const group of tiles.values()){
   const mesh=new T.InstancedMesh(node.geometry,node.material,group.length);
   group.forEach((p,i)=>{o.position.set(...p.p);o.rotation.set(0,p.angle,0);o.scale.setScalar(p.height/Math.max(.01,size.y));o.updateMatrix();mesh.setMatrixAt(i,new T.Matrix4().multiplyMatrices(o.matrix,base).multiply(node.matrixWorld));});
   mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();scene.add(mesh);count++;
  }
 });return count;
}
// Keep character contact readable even after the expensive sun-shadow pass
// retires. The resident patches share one geometry; the hero owns one bounded
// dynamic buffer and only resamples after an actual pose change.
// A low-frequency ambient contact patch grounds each canopy/counter on the
// actual Sunwell paving even when adaptive lighting retires its shadow map.
// This is ambient occlusion, not a directional shadow or a walkable surface.
// The existing resident batch owns these triangles: no extra draw or texture.
export function marketAmbientContactPlan(stalls=STALLS){
 const positions=[],colors=[],court=PUBLIC_COURTS.find(c=>c.id==='BRW-01');
 if(!court)return {positions,colors};
 const rgb=[.028,.040,.032],lift=.007;
 for(const [x,n,w,d] of stalls){
  if(![x,n,w,d].every(Number.isFinite)||w<=0||d<=0)continue;
  const hx=w/2,hn=d/2,outer=.9,ex=hx+outer,en=hn+outer;
  // The entire patch must lie on this single measured court. A circumscribed
  // radius conservatively excludes any water race or fountain intersection.
  const radius=Math.hypot(ex,en);
  if(Math.abs(x-court.x)+ex>court.w/2||Math.abs(n-court.n)+en>court.d/2||waterAt(x,n).d<=radius+3||Math.hypot(x,n)<=radius+4)continue;
  const y=court.h+.065+lift;
  const ring=(a,b,opacity)=>{
   const cut=Math.min(.36,a/2,b/2);
   return [[-a+cut,-b],[a-cut,-b],[a,-b+cut],[a,b-cut],[a-cut,b],[-a+cut,b],[-a,b-cut],[-a,-b+cut]].map(([dx,dn])=>[x+dx,y,-(n+dn),opacity]);
  };
  const inner=ring(hx*.72,hn*.68,.28),edge=ring(hx,hn,.18),fade=ring(ex,en,0);
  const triangle=(a,b,c)=>{for(const v of [a,b,c]){positions.push(v[0],v[1],v[2]);colors.push(...rgb,v[3]);}};
  const center=[x,y,-n,.31];
  for(let i=0;i<8;i++){
   const j=(i+1)%8;
   triangle(center,inner[i],inner[j]);
   for(const [a,b] of [[inner,edge],[edge,fade]]){triangle(a[i],b[i],b[j]);triangle(a[i],b[j],a[j]);}
  }
 }
 return {positions,colors};
}
function createContactShading(scene,state,npcs,material){
 const meshFor=(plan,dynamic=false)=>{
  const g=new T.BufferGeometry(),p=new T.Float32BufferAttribute(plan.positions,3),c=new T.Float32BufferAttribute(plan.colors,4);
  if(dynamic){p.setUsage(T.DynamicDrawUsage);c.setUsage(T.DynamicDrawUsage);}
  g.setAttribute('position',p);g.setAttribute('color',c);
  const mesh=new T.Mesh(g,material);mesh.frustumCulled=!dynamic;scene.add(mesh);return mesh;
 };
 const residents=marketAmbientContactPlan();
 for(const npc of npcs){const p=contactShadowPlan(...npc.anchor.at,.58);residents.positions.push(...p.positions);residents.colors.push(...p.colors);}
 if(residents.positions.length)meshFor(residents);
 const player=meshFor(contactShadowPlan(state.x,state.n,state.h),true),g=player.geometry;
 const writePlayerContact=createContactShadowWriter(g.attributes.position.array,g.attributes.color.array);
 let x=state.x,n=state.n,h=state.h;
 return (s,realShadows)=>{
  const opacity=realShadows?.42:1;
  if(material.opacity!==opacity)material.opacity=opacity;
  if(s.x===x&&s.n===n&&s.h===h)return;
  writePlayerContact(s.x,s.n,s.h);
  g.attributes.position.needsUpdate=true;g.attributes.color.needsUpdate=true;
  x=s.x;n=s.n;h=s.h;
 };
}
// Original woodland workwear. Each outfit shares its owner’s four pivots.
// Four independently articulated, vertex-coloured meshes retain the original
// sculpted parts and palette without a separate draw for every fabric/fur colour.
function resident(scene,station,index,m){
 const group=new T.Group(),anchor=residentDisplayAnchor(station),[x,n,h]=anchor.at;
 group.position.set(x,h,-n);group.rotation.y=anchor.yaw;scene.add(group);
 const material=new T.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.88});
 // Distinct silhouettes and waist details communicate the job even in profile.
 const id=station.id,bookish=id==='records'||id==='makers',work=id==='workshop'||id==='training';
 const colors=['#1e6761','#9b5233','#45557b','#644130','#76618a','#a07439','#407743','#376985','#853f34','#325e61','#35464e'];
 const fabric=colors[index%colors.length],trim='#e7bc78',fur=['#ae7349','#796050','#b79c81','#8a6245'][index%4],cream='#f4dbac',leather='#573722',dark='#24191b',eyes='#fff3d2',brass='#db9f40';
 const sash=work?leather:id==='care'?'#d8e5cc':id==='garden'?'#b46034':id==='tables'?'#eadcbe':bookish?'#93463f':'#cd883e';
 const joint=(name,p)=>{const j=new T.Group();j.name=name;j.position.set(...p);group.add(j);return j;};
 const body=joint('resident-body',[0,0,0]),head=joint('resident-head',[0,1.42,0]),leftArm=joint('resident-left-arm',[-.32,1.25,0]),arm=joint('resident-right-arm',[.32,1.25,0]);
 const parts=new Map([body,head,leftArm,arm].map(j=>[j,[]]));let target=body;
 const collect=(color,geom,p,scale=[1,1,1],rot=[0,0,0])=>{
  const o=new T.Object3D();o.position.set(...p).sub(target.position);o.scale.set(...scale);o.rotation.set(...rot);o.updateMatrix();geom.applyMatrix4(o.matrix);
  const c=new T.Color(color),values=new Float32Array(geom.attributes.position.count*3);
  // Small baked undercuts keep overlapping layers readable in the fallback tier.
  for(let i=0;i<values.length;i+=3){
   const light=.86+.14*geom.attributes.normal.getY(i/3);
   values[i]=c.r*light;values[i+1]=c.g*light;values[i+2]=c.b*light;
  }
  geom.setAttribute('color',new T.BufferAttribute(values,3));parts.get(target).push(geom);
 };
 const ball=(mat,p,sz,rot)=>collect(mat,new T.SphereGeometry(1,12,8),p,sz,rot);
 const taper=(mat,p,r1,r2,height,rot)=>collect(mat,new T.CylinderGeometry(r1,r2,height,12),p,[1,1,1],rot);
 const cube=(mat,p,sz,rot)=>collect(mat,new T.BoxGeometry(1,1,1),p,sz,rot);
 // Shaped elliptical garment panels and rounded hat crowns replace the
 // featureless round torso/cap pair. Retain their 168 triangles apiece.
 const tailored=(color,profile,p,scale,rot)=>{
  const shape=new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),14);
  collect(color,shape,p,scale,rot);
 };
 const shoulder=work?.365:bookish?.292:.328;
 tailored(fabric,[[.26,.75],[.284,.89],[.30,1.03],[shoulder,1.23],[shoulder*.96,1.29],[.205,1.365],[.145,1.38]],[0,0,0],[1,1,.78]);
 taper(fabric,[0,.68,0],.28,.348,.28);
 taper(leather,[0,.82,0],.304,.32,.11);cube(brass,[0,.82,.315],[.125,.08,.04]);
 taper(cream,[0,1.39,0],.18,.22,.14);
 collect(sash,new T.TorusGeometry(.205,.05,5,12),[0,1.338,0],[1.17,.98,.91],[Math.PI/2-.19,0,0]);
 for(const side of [-1,1]){
  ball(fabric,[side*.15,.52,0],[.13,.24,.13]);taper(leather,[side*.15,.24,0],.115,.12,.34);
  ball(leather,[side*.15,.10,.07],[.14,.115,.22]);cube(dark,[side*.15,.04,.07],[.26,.07,.38]);
 }
 const utility=id==='store'||id==='arrival'||id==='tables';
 if(utility)cube(trim,[0,.856,.393],[.024,.035,.013]);
 else cube(leather,[0,1.10,work?.27:.244],[.058,.56,.035],[.085,0,-.58]);
 cube(trim,[-.16,.95,.233],[.13,.15,.036]);cube(leather,[-.16,.95,.26],[.107,.12,.025]);
 if(id==='garden'){cube(sash,[0,.928,.331],[.33,.56,.034],[.21,0,0]);cube(trim,[0,.67,.397],[.34,.036,.033]);}
 // The other half of the former collar budget is spent on wearable props.
 // Every option is 120 triangles and belongs to the existing head or body.
 if(bookish||id==='workshop'){
  target=head;
  const goggles=id==='workshop',height=goggles?1.797:1.668;
  for(const side of [-1,1])
   collect(goggles?leather:brass,new T.TorusGeometry(.078,goggles?.021:.011,3,10),[side*.091,height,goggles?.21:.239],[1,1,1],[0,side*.16,0]);
 }else if(id==='garden'||id==='care'){
  target=head;
  // Layered blossom at the side of the hat, with a contrasting heart.
  for(let i=0;i<5;i++){
   const a=i*2*Math.PI/5;
   collect(i===0?brass:id==='garden'?'#ffe7a1':'#ab6657',new T.SphereGeometry(1,6,3),
    [.198+(i?Math.cos(a)*.049:0),1.846+(i?Math.sin(a)*.05:0),i?.187:.21],[.049,.046,.026],[0,.38,0]);
  }
 }else if(utility){
  // Broad fitted apron or travel bag, lip, straps, clasp and corner studs.
  const kitchen=id==='tables',canvas=kitchen?sash:leather;
  cube(canvas,[0,.845,.319],[.37,kitchen?.56:.285,.06]);
  cube(trim,[0,.74,.355],[.36,.025,.015]);
  cube(kitchen?'#bd8e55':canvas,[0,.94,.364],[.36,.111,.023]);
  cube(brass,[0,.90,.38],[.045,.056,.015]);
  for(const side of [-1,1]){
   cube(canvas,[side*.121,1.139,.252],[.041,.37,.036],[.19,0,-side*.3]);
   cube(trim,[side*.17,.83,.351],[.022,.20,.021]);
   cube(brass,[side*.14,.954,.385],[.026,.026,.012]);
  }
 }else{
  // Contrast piping on a shoulder mantle with a hammered metal clasp.
  for(const side of [-1,1]){
   cube(sash,[side*.135,1.195,.238],[.306,.116,.043],[0,side*.32,side*.38]);
   cube(trim,[side*.134,1.144,.26],[.276,.022,.015],[0,side*.32,side*.38]);
  }
  collect(brass,new T.CylinderGeometry(.067,.07,.039,9),[0,1.14,.282],[1,1,1],[Math.PI/2,0,0]);
  collect(fabric,new T.CylinderGeometry(.041,.044,.04,9),[0,1.14,.297],[1,1,1],[Math.PI/2,0,0]);
 }
 // A neck pivot turns the ears, muzzle, eyes and hat as one coherent head.
 target=head;
 for(const side of [-1,1]){
  ball(fur,[side*.19,1.78,-.015],[.11,.16,.085],[0,0,-side*.26]);ball(cream,[side*.19,1.80,.035],[.055,.095,.035],[0,0,-side*.26]);
 }
 ball(fur,[0,1.60,0],[work?.29:.27,.28,.23]);ball(cream,[0,1.51,.19],[.184,.114,.124]);
 ball(dark,[0,1.57,.29],[.065,.047,.04]);
 for(const side of [-1,1]){
  ball(dark,[side*.107,1.67,.196],[.063,.048,.03]);ball(eyes,[side*.107,1.67,.217],[.042,.032,.014]);
  ball(dark,[side*.102,1.667,.229],[.022,.028,.009]);ball(eyes,[side*.095,1.678,.235],[.008,.008,.005]);
  ball(work?dark:cream,[side*.11,1.739,.191],[.073,.019,.032],[0,0,side*(work?.23:-.13)]);
 }
 // Smile follows the rounded muzzle.
 const smile=new T.SphereGeometry(1,12,8),lip=smile.attributes.position;
 for(let i=0;i<lip.count;i++)lip.setY(i,lip.getY(i)+1.85*lip.getX(i)**2);
 collect(dark,smile,[0,1.47,.304],[.062,.009,.008],[0,0,.08]);ball(fur,[0,1.82,-.025],[.16,.045,.15]);
 if(id==='garden'){
  tailored('#d9ae62',[[.218,-.008],[.298,-.04],[.395,-.052],[.414,-.032],[.30,-.012],[.224,.015],[.20,.032]],[0,1.865,0],[1,1,1],[.055,0,-.055]);
  taper(trim,[0,1.913,0],.153,.22,.119);taper(leather,[0,1.885,0],.22,.234,.048);
 }else{
  const chef=id==='tables',guard=id==='gate',hat=chef?'#f6ebd5':id==='care'?cream:fabric;
  const shape=chef?[[.18,0],[.22,.028],[.305,.083],[.315,.142],[.271,.19],[.188,.214],[0,.22]]:
   guard?[[.25,0],[.31,.01],[.274,.04],[.257,.082],[.20,.151],[.12,.195],[0,.212]]:
   [[.226,0],[.239,.037],[.28,.066],[.295,.094],[.25,.15],[.175,.184],[0,.197]];
  tailored(hat,shape,[0,1.757,-.025],[1,1,.9],[.075,0,chef||guard?0:.16]);
  cube(guard?brass:trim,[0,1.782,.196],[guard?.23:.133,.037,.039],[0,0,chef||guard?0:.16]);
 }
 target=leftArm;
 ball(fabric,[-.33,1.19,0],[.115,.17,.115]);taper(fabric,[-.34,.98,.025],.10,.08,.29,[.12,0,-.09]);ball(fur,[-.34,.81,.05],[.09,.10,.08]);
 target=arm;
 collect(fabric,new T.LatheGeometry([[.085,.94],[.113,1.155],[.115,1.25],[.079,1.30],[0,1.334]].map(([r,y])=>new T.Vector2(r,y)),6),[.327,0,0]);taper(trim,[.32,.94,0],.09,.09,.055);
 ball(fur,[.32,.85,.02],[.088,.088,.088]);
 for(const [pivot,geoms] of parts){
  const g=mergeGeometries(geoms,false);geoms.forEach(g=>g.dispose());
  const mesh=new T.Mesh(g,material);mesh.castShadow=true;mesh.receiveShadow=true;pivot.add(mesh);
 }
 const marker=new T.Mesh(new T.OctahedronGeometry(.17,0),m.lantern);marker.position.y=2.25;group.add(marker);
 return {arm,leftArm,head,marker,index,group,anchor,work:residentWorkStyle(id),attention:null};
}
// Presentation-only work cycles. The existing four mesh pivots and measured
// standing anchors are retained; this is not an interaction or quest action.
// rate, left/right reach, outward spread, downward glance and alternating phase.
function residentWorkStyle(id){
 switch(id){
  case 'market':return [.82,-.105,-.145,.043,.025,1.2];
  case 'workshop':return [1.48,-.142,-.196,.025,.053,2.4];
  case 'records':return [.70,-.158,-.073,.018,.071,.65];
  case 'training':return [1.08,-.178,-.173,.071,.019,2.8];
  case 'care':return [.76,-.120,-.112,.059,.032,1.0];
  case 'tables':return [1.22,-.147,-.174,.036,.045,2.1];
  case 'garden':return [.90,-.094,-.198,.023,.079,1.5];
  case 'store':return [.96,-.154,-.123,.039,.040,2.6];
  case 'makers':return [.62,-.173,-.091,.022,.063,1.8];
  case 'arrival':return [.86,-.085,-.158,.058,.022,.95];
  case 'gate':return [.54,-.061,-.084,.013,.015,2.2];
  default:return [.80,-.08,-.11,.025,.025,1.3];
 }
}
// Smooth local head tracking and independent resting arm motions. No root
// translation, interaction target, collision or game-state mutation.
function updateResidentRig(npc,player,dt,calm=false,clock=player.clock,trackPlayer=true){
 if(calm||!(dt>0)||!Number.isFinite(dt)||!Number.isFinite(clock))return;
 // Establishing shots retain the resident's authored facing, not the remote hero's gaze.
 const subject=trackPlayer?player:{x:npc.anchor.at[0],n:npc.anchor.at[1],h:npc.anchor.at[2]};
 npc.group.rotation.y=residentPresentationYaw(npc.anchor,npc.group.rotation.y,subject,dt);
 const dx=player.x-npc.anchor.at[0],dn=player.n-npc.anchor.at[1],d=Math.hypot(dx,dn);
 const near=trackPlayer&&d>.65&&d<9&&Math.abs(player.h-npc.anchor.at[2])<.8;
 const delta=Math.atan2(dx,-dn)-npc.group.rotation.y;
 const aim=near?Math.max(-.35,Math.min(.35,Math.atan2(Math.sin(delta),Math.cos(delta)))):0;
 const t=clock,phase=npc.index*1.73,step=Math.min(dt,.1),blend=1-Math.exp(-step*6);
 const ease=(rotation,axis,target)=>{rotation[axis]+=(target-rotation[axis])*blend;};
 // Attention crossfades away from the work loop instead of snapping to a
 // conversation pose. Cinematic shots never track the distant player.
 const targetAttention=near?1:0;
 if(npc.attention===null)npc.attention=targetAttention;
 else npc.attention+=(targetAttention-npc.attention)*(1-Math.exp(-step*4));
 const workWeight=1-npc.attention;
 let headX=.035*Math.sin(t*1.65+phase),headZ=.025*Math.sin(t*.82+phase),
  rightX=.085*Math.sin(t*1.3+phase),leftX=.065*Math.sin(t*1.13+phase+2.1),
  rightZ=.018*Math.sin(t*1.05+phase),leftZ=.018*Math.sin(t*.91+phase+1.5);
 if(workWeight>0){
  const [rate,leftReach,rightReach,spread,nod,alternate]=npc.work;
  const wave=t*rate+phase;
  // Raised cosine squared: relaxed intervals between gestures, no discontinuity
  // at a cycle boundary. Both sides are deliberately out of phase.
  const right=(.5+.5*Math.cos(wave))**2,left=(.5+.5*Math.cos(wave+alternate))**2;
  headX+=workWeight*(headX*-.55+nod*(right+left)*.5);
  headZ+=workWeight*(headZ*-.55+.020*(left-right));
  rightX+=workWeight*(rightX*-.55+rightReach*right);
  leftX+=workWeight*(leftX*-.55+leftReach*left);
  rightZ+=workWeight*(rightZ*-.55+spread*right);
  leftZ+=workWeight*(leftZ*-.55-spread*left);
 }
 ease(npc.head.rotation,'y',aim);ease(npc.head.rotation,'x',headX);
 ease(npc.head.rotation,'z',headZ);
 ease(npc.arm.rotation,'x',rightX);
 ease(npc.leftArm.rotation,'x',leftX);
 ease(npc.arm.rotation,'z',rightZ);
 ease(npc.leftArm.rotation,'z',leftZ);
 npc.marker.position.y=2.25+.12*Math.sin(t*2+npc.index);npc.marker.rotation.y=t*.9;
}
function drawMap(canvas,state,stage,terraceErrand,route,optionalRoute){
 const g=canvas.getContext('2d');if(!g)return;const w=canvas.width,h=canvas.height,k=Math.min((w-18)/600,(h-12)/440),p=(x,n)=>[w/2+x*k,h/2-n*k];
 g.fillStyle='#102b26';g.fillRect(0,0,w,h);g.strokeStyle='#436b5c';g.beginPath();g.ellipse(w/2,h/2,300*k,220*k,0,0,Math.PI*2);g.stroke();
 g.strokeStyle='#477fa0';g.lineWidth=2;g.beginPath();CANON.water.forEach(([x,n],i)=>{if(i)g.lineTo(...p(x,n));else g.moveTo(...p(x,n));});g.stroke();
 g.strokeStyle='#b69b62';g.lineWidth=1;for(const r of CANON.routes){const a=CANON.nodes[r.a],b=CANON.nodes[r.b];g.beginPath();g.moveTo(...p(a[0],a[1]));g.lineTo(...p(b[0],b[1]));g.stroke();}
 // A wider dashed blue advisory path remains distinguishable where it shares
 // a public approach with the solid gold main-objective route drawn above it.
 if(optionalRoute?.points.length>1){g.save();g.setLineDash([5,4]);g.strokeStyle=BLUE;g.lineWidth=4.5;g.beginPath();optionalRoute.points.forEach(([x,n],i)=>{if(i)g.lineTo(...p(x,n));else g.moveTo(...p(x,n));});g.stroke();g.restore();}
 if(route?.points.length>1){g.strokeStyle=GOLD;g.lineWidth=2.5;g.beginPath();route.points.forEach(([x,n],i)=>{if(i)g.lineTo(...p(x,n));else g.moveTo(...p(x,n));});g.stroke();}
 for(const st of STATIONS){g.fillStyle=st.id===objectiveFor(stage)?GOLD:MINT;g.beginPath();g.arc(...p(st.at[0],st.at[1]),st.id===objectiveFor(stage)?4:2,0,Math.PI*2);g.fill();}
 const optional=STATIONS.find(st=>st.id===terraceObjectiveFor(terraceErrand).station);
 if(optional){g.strokeStyle=BLUE;g.lineWidth=2;g.beginPath();g.arc(...p(optional.at[0],optional.at[1]),6,0,Math.PI*2);g.stroke();}
 g.fillStyle='#fff3c3';g.strokeStyle='#14291d';g.beginPath();g.arc(...p(state.x,state.n),5,0,Math.PI*2);g.fill();g.stroke();drawSettlementHeading(g,p(state.x,state.n),state.heading);g.fillStyle=CREAM;g.font='bold 15px system-ui';g.fillText('N ↑',5,17);
}
function refreshHubHud(view,state,stage,lastMap,terraceErrand=0,st=nearestStation(state)){
 const {interact,location,minimap,errand}=view;
 const disabled=!st,opacity=st?'1':'0.45',label=st?'TALK / USE':'INTERACT';
 const aria=st?'Interact with '+st.name:'Interact with nearby resident';
 if(interact.disabled!==disabled)interact.disabled=disabled;
 if(interact.style.opacity!==opacity)interact.style.opacity=opacity;
 if(interact.textContent!==label)interact.textContent=label;
 if(interact.getAttribute('aria-label')!==aria)interact.setAttribute('aria-label',aria);
 // Keep the last *drawn* position, not the last sample: slow movement must
 // accumulate until it crosses half a backing-store pixel. Quest changes
 // and canvas resizing always invalidate the map.
 const w=minimap.width,h=minimap.height,k=Math.min((w-18)/600,(h-12)/440);
 // Near an intermediate turn, refresh before the half-pixel redraw threshold.
 // Otherwise a held stick can keep pointing beyond a corner on the old sample.
 // No additional per-frame pathfinding: this remains inside the HUD cadence.
 const moved=lastMap?Math.hypot(state.x-lastMap.x,state.n-lastMap.n):Infinity;
 const next=lastMap?.route?.points?.length>2?lastMap.route.points[1]:null;
 const nearTurn=next&&moved>=.25&&Math.hypot(state.x-next[0],state.n-next[1])<=2.5;
 if(!lastMap||lastMap.stage!==stage||lastMap.terraceErrand!==terraceErrand||lastMap.w!==w||lastMap.h!==h||Math.abs(state.h-lastMap.height)>=.25||moved*k>=.5||nearTurn){
  const optionalStation=terraceObjectiveFor(terraceErrand).station;
  const [route,optionalRoute=null]=hubObjectiveRoutes(state,optionalStation?[objectiveFor(stage),optionalStation]:[objectiveFor(stage)]);
  drawMap(minimap,state,stage,terraceErrand,route,optionalRoute);
  lastMap={x:state.x,n:state.n,height:state.h,heading:state.heading,stage,terraceErrand,w,h,route,optionalRoute};
  location.dataset.objective=objectiveFor(stage);
 }else if(settlementHeadingChanged(lastMap.heading,state.heading)){
  // Heading alone never invalidates or advances the last route-origin sample.
  drawMap(minimap,state,stage,terraceErrand,lastMap.route,lastMap.optionalRoute);
  lastMap={...lastMap,heading:state.heading};
 }
 const place=(st?st.name:'Public walk')+(lastMap.route?' · '+Math.round(lastMap.route.distance)+' m walk to objective':' · Objective route unavailable');
 if(location.textContent!==place)location.textContent=place;
 const optional=terraceObjectiveFor(terraceErrand);
 const optionalText=optional.text+(optional.station?(lastMap.optionalRoute?' · '+Math.round(lastMap.optionalRoute.distance)+' m walk':' · Route unavailable'):'');
 if(errand.textContent!==optionalText)errand.textContent=optionalText;
 return lastMap;
}
const objectives=['Meet the market steward','Take the requisition to the workshop','Deliver the receipt to Records House','Reach the East Gate for a journey'];
// Keep the full camera-relative instruction for assistive reading while the
// visible strip answers two questions at a glance: which way, and how far.
function walkingCue(node){
 const arrows={'forward':'↑','forward-right':'↗','right':'→','back-right':'↘','back':'↓','back-left':'↙','left':'←','forward-left':'↖'};
 let full='';
 return {
  get textContent(){return full;},
  set textContent(value){
   full=value;
   const match=/^(Main objective|Custom waypoint) · Stick: ([a-z-]+) · (Ease stick to (?:gold|cyan) marker|(?:Gold|Cyan) stick marker)$/.exec(value);
   const custom=match?.[1]==='Custom waypoint';
   node.dataset.guideKind=custom?'custom':'objective';
   node.textContent=match&&arrows[match[2]]?arrows[match[2]]+(custom?'  Pin: ':'  ')+(match[3].startsWith('Ease')?'Ease stick ':'Push stick ')+match[2]:value;
   node.setAttribute('aria-description',value);
   node.title=value;
  }
 };
}
function createBurrowQuestHud(root,stage,terraceErrand,state,listen,blocked){
 const top=el('div','position:absolute;top:max(8px,env(safe-area-inset-top));left:max(8px,env(safe-area-inset-left));right:max(8px,env(safe-area-inset-right));pointer-events:none;');
 top.className='burrow-tracker';
 // The narrow layout keeps the two map buttons at least 46px wide. Large
 // viewports leave the centre clear and pin the minimap to the right edge.
 const rules=el('style','',`
 .burrow-tracker .bt-row{display:flex;align-items:flex-start;justify-content:space-between;gap:7px}
 .burrow-tracker .bt-log{flex:1;min-width:0;max-width:338px;border:1px solid #dfc183ab;border-radius:14px;background:linear-gradient(115deg,#0e352cf7,#08251ff2);box-shadow:0 3px 12px #00191254;overflow:hidden;overflow-wrap:anywhere;font-size:12px;line-height:1.27}
 .burrow-tracker .bt-cue:not(:empty){background:linear-gradient(100deg,#ffe4a2,#f2bf62);color:#173a2a;font-size:12px;font-weight:800;line-height:1.22;padding:5px 10px;font-variant-numeric:tabular-nums}
 .burrow-tracker .bt-cue[data-guide-kind="custom"]{background:linear-gradient(100deg,#a5fcff,#60d1de);color:#103739}
 .burrow-tracker .bt-task{margin:6px 10px 0;font-size:14px;font-weight:800;line-height:1.2;color:#fff4d8}
 .burrow-tracker .bt-place{margin:3px 10px 6px;color:#b8e3cd;font-size:11.5px;font-variant-numeric:tabular-nums}
 .burrow-tracker .bt-side{padding:5px 10px 6px;color:#a9dfff;border-top:1px dashed #93cce76b;background:#20596845;font-weight:600;font-size:11.5px}
 .burrow-tracker .bt-side[data-stage="3"]{color:#bee6c4}
 .burrow-tracker .bt-map{display:flex;flex-direction:column;gap:4px;width:clamp(96px,23vw,112px)}
 .burrow-tracker .bt-map canvas{width:100%;height:auto;box-sizing:border-box;border:1px solid #ccb780;border-radius:12px;box-shadow:0 2px 8px #021d1859}
 .burrow-tracker .bt-note:not([hidden]){display:flex;align-items:center;gap:6px;margin-top:6px;max-width:452px;border-radius:11px;border:1px solid #ffe0a4;border-left:4px solid #e5ae50;background:linear-gradient(110deg,#fff4d7f7,#f7dfb5f5);color:#173c2e;box-shadow:0 3px 9px #05170f3b}
 .burrow-tracker .bt-copy{flex:1;min-width:0;padding:6px 0 6px 10px;line-height:1.32;font-size:13px;font-weight:550;overflow-wrap:anywhere}
 .burrow-tracker button:focus-visible{outline:3px solid #fff7d9;outline-offset:2px}
 .burrow-tracker button:active{filter:brightness(.86)}
 @media(max-width:365px){
  .burrow-tracker .bt-task,.burrow-tracker .bt-place{margin-inline:7px}
  .burrow-tracker .bt-cue:not(:empty),.burrow-tracker .bt-side{padding-inline:7px}
 }
 @media(max-height:500px) and (min-width:570px){
  .burrow-tracker{display:flex;gap:8px;align-items:flex-start}
  .burrow-tracker .bt-row{flex:1.3;min-width:0}
  .burrow-tracker .bt-note:not([hidden]){flex:1;min-width:0;margin:0}
  .burrow-tracker .bt-copy{font-size:12px;line-height:1.25}
 }`);
 const header=el('div'),title=el('div');header.className='bt-row';title.className='bt-log';
 const cue=el('div'),guideStatus=walkingCue(cue);cue.className='bt-cue';cue.setAttribute('aria-label','Burrow walking guidance');
 const quest=el('div','',objectives[stage]),location=el('div','','Public surface');
 quest.className='bt-task';location.className='bt-place';location.setAttribute('aria-label','Burrow objective guidance');
 const errand=el('div','',terraceObjectiveFor(terraceErrand).text);errand.className='bt-side';
 errand.setAttribute('aria-label','Optional quest');errand.dataset.stage=String(terraceErrand);
 title.append(cue,quest,location,errand);
 const minimap=el('canvas'),mapColumn=el('div'),mapActions=el('div','display:flex;gap:4px;');
 minimap.width=260;minimap.height=200;minimap.setAttribute('aria-label','Burrow local minimap');mapColumn.className='bt-map';
 const small='flex:1;min-width:46px;min-height:46px;padding:4px;font-size:11px;border-radius:10px;';
 const mapButton=button('MAP',small),cinematicButton=button('FILM',small);
 mapButton.setAttribute('aria-label','DISTRICT MAP');cinematicButton.setAttribute('aria-label','MARKET FILM');
 mapActions.append(mapButton,cinematicButton);mapColumn.append(minimap,mapActions);
 header.append(title,mapColumn);
 const note=el('div');note.className='bt-note';
 const msg=el('div','','Move the stick to the gold dot. Blue marks optional work. Drag to look around.');
 msg.className='bt-copy';msg.setAttribute('role','status');msg.setAttribute('aria-atomic','true');msg.dismissAt=state.distance+4;
 const dismiss=button('×','flex:none;width:46px;min-height:46px;padding:0;border:none;border-radius:10px;background:transparent;color:#28543d;font-size:23px;');
 dismiss.setAttribute('aria-label','Dismiss message');
 for(const key of [mapButton,cinematicButton,dismiss])listen(key,'contextmenu',e=>e.preventDefault());
 // A dismissal only changes the display threshold. A repeated reply restores
 // the same live region and automatically spends another six metres on screen.
 listen(dismiss,'click',()=>{if(!blocked())msg.dismissAt=state.distance;});
 note.append(msg,dismiss);top.append(rules,header,note);root.append(top);
 return {top,title,quest,location,errand,guideStatus,minimap,mapButton,cinematicButton,msg};
}
export async function mountBurrowHub(host,options,signal){
 if(signal.aborted)throw Error('Hub loading cancelled');
 const scene=new T.Scene();scene.background=new T.Color('#8faeb1');scene.fog=new T.FogExp2('#8faeb1',.0065);
 const renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;
 const root=el('div','position:absolute;inset:0;overflow:hidden;background:#18342b;touch-action:none;font-family:system-ui;color:'+CREAM);
 const textures=createTextureLifetime(),meshResources=createBurrowMeshLifetime(textures),keys=createSettlementKeyboardState();let hero=null,frameLoop=null,pageHidden=false,resize=null,shadowLight=null,staticCulling=null;
 const state=spawnAt(options.progress?.position),camera=new T.PerspectiveCamera(58,1,.1,360);
 const nativeHubSession='hub-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_HUB_FRAME',(marker,body)=>console.info(marker,body));
 let stage=options.progress?.stage??0,terraceErrand=options.progress?.terraceErrand??0,active=false,orbit=0,pitch=4.7,zoom=10.4,joy={x:0,n:0},dragX=0,dragY=0,sprint=false,last=0,saveAt=0,timing=[],density=1.5,lastStep=0,lastInteract=-100;
 const audio={step:null,pickup:null,ambience:null};
 const play=a=>{if(a)try{a.currentTime=0;void a.play().catch(()=>{});}catch{}};
 const wake=()=>{if(audio.ambience?.paused)void audio.ambience.play().catch(()=>{});};
 const checkpointPosition=createSettlementPositionCheckpoint(pos(state),options.onPosition,0.25,3);
 const save=(force=false)=>{checkpointPosition(pos(state),force);};
 const lifetime=createSettlementSurfaceLifetime({
  retire:()=>{active=false;},checkpoint:()=>save(true),
  beforeListeners:[()=>frameLoop?.dispose(),()=>resize?.disconnect()],
  afterListeners:[
   ()=>releaseSettlementAudio(audio),()=>staticCulling?.dispose(),
   ()=>{const owned=hero;hero=null;owned?.dispose();},
   ()=>meshResources.add(scene),()=>meshResources.dispose(),
   ()=>shadowLight?.shadow.dispose(),()=>renderer.dispose(),()=>renderer.forceContextLoss(),()=>root.remove(),
   ()=>{if(window.madgerHubDiagnostics?.sessionId===nativeHubSession)delete window.madgerHubDiagnostics;}
  ]
 });
 const {listen,dispose}=lifetime;
 try{
 listen(signal,'abort',()=>dispose(),{once:true});
 if(signal.aborted)throw Error('Hub loading cancelled');
 renderer.domElement.style.cssText='position:absolute;width:100%;height:100%;inset:0;touch-action:none;';renderer.domElement.setAttribute('aria-label','3D Burrow settlement');root.append(renderer.domElement);host.append(root);
 if(options.sound){audio.step=new Audio(ASSET+'audio/step.wav');audio.step.volume=.26;audio.pickup=new Audio(ASSET+'audio/pickup.wav');audio.pickup.volume=.36;audio.ambience=new Audio(ASSET+'audio/ambience.wav');audio.ambience.volume=.15;audio.ambience.loop=true;}
 const hemi=new T.HemisphereLight('#dce9f1','#4d604a',1.55),sun=new T.DirectionalLight('#ffe3ba',2.65);sun.position.set(-120,150,65);scene.add(hemi,sun,sun.target);
 // One tightly bounded shadow camera; keep distant instanced scenery and the
 // terrain out of its caster pass. Renderer promotion follows measured headroom.
 shadowLight=sun;
 renderer.shadowMap.type=T.PCFSoftShadowMap;
 renderer.shadowMap.enabled=false;
 sun.castShadow=false;
 sun.shadow.mapSize.set(1024,1024);
 const bounds=sun.shadow.camera;
 bounds.left=-28;bounds.right=28;bounds.top=28;bounds.bottom=-28;bounds.near=1;bounds.far=280;bounds.updateProjectionMatrix();
 sun.shadow.bias=-.00025;sun.shadow.normalBias=.045;
 let shadowBudget={enabled:false,fast:0,slow:0,retired:Boolean(options.calm)};
 const updateShadowCamera=(focusX=state.x,focusY=state.h,focusZ=-state.n)=>{
  if(!shadowBudget.enabled)return;
  // Snap the light's centre to its texel grid to reduce crawling shadow edges.
  const step=56/1024,x=Math.round(focusX/step)*step,z=Math.round(focusZ/step)*step;
  sun.position.set(x-120,focusY+150,z+65);sun.target.position.set(x,focusY,z);
 };
 const loader=new T.TextureLoader(),aniso=Math.min(8,renderer.capabilities.getMaxAnisotropy());
 const [ground,stone,wood]=await loadAll(['forest_ground_04','aerial_grass_rock','bark_brown_02'].map(n=>loadBurrowMaterialMaps(loader,n,textures,aniso)));
 if(lifetime.closed){textures.dispose();throw Error('Hub loading cancelled');}
 const paving=marketPavingTexture();
 const pavingMap=(data,color,size=paving.size)=>{const t=new T.DataTexture(data,size,size,T.RGBAFormat);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=aniso;if(color)t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;textures.add(t);return t;};
 const pavingColor=pavingMap(paving.albedo,true),pavingRelief=pavingMap(paving.relief,false);
 pavingColor.repeat.set(.5,.5);pavingRelief.repeat.set(.5,.5);
 // Dedicated irregular masonry: independent 6 m albedo and relief repeats.
 const joinery=burrowJoineryTexture(),joineryColor=pavingMap(joinery.albedo,true,joinery.size),joineryRelief=pavingMap(joinery.relief,false,joinery.size);
 const plaster=burrowLimePlasterTexture(),plasterColor=pavingMap(plaster.albedo,true,plaster.size),plasterRelief=pavingMap(plaster.relief,false,plaster.size);
 const walls=retainingWallTexture(),wallColor=pavingMap(walls.albedo,true,walls.size),wallRelief=pavingMap(walls.relief,false,walls.size);
 wallColor.repeat.set(.5,.5);wallRelief.repeat.set(.5,.5);
 // Both small window maps share the existing mount texture owner.
 const windows=cottageWindowTexture(),windowColor=pavingMap(windows.albedo,true,windows.size),windowEmission=pavingMap(windows.emission,false,windows.size);
 windowColor.wrapS=windowColor.wrapT=windowEmission.wrapS=windowEmission.wrapT=T.ClampToEdgeWrapping;
 const tiles=roofTileTexture();
 const tileMap=(data,srgb)=>{const t=new T.DataTexture(data,tiles.size,tiles.size,T.RGBAFormat);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=aniso;if(srgb)t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;textures.add(t);return t;};
 const tileColor=tileMap(tiles.albedo,true),tileRelief=tileMap(tiles.relief,false);
 const ripples=waterRippleTexture();
 const rippleMap=(data,srgb)=>{const t=new T.DataTexture(data,ripples.size,ripples.size,T.RGBAFormat);t.wrapS=t.wrapT=T.RepeatWrapping;t.magFilter=T.LinearFilter;t.minFilter=T.LinearMipmapLinearFilter;t.generateMipmaps=true;if(srgb)t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;textures.add(t);return t;};
 const waterNormal=rippleMap(ripples.normal,false),waterColor=rippleMap(ripples.color,true);
 let ripplePhase=0;
 const animateWater=dt=>{
  ripplePhase=waterPhase(ripplePhase,dt,Boolean(options.calm));
  const offsets=waterOffsets(ripplePhase);
  waterNormal.offset.set(...offsets.normal);waterColor.offset.set(...offsets.color);
 };
 const std=p=>new T.MeshStandardMaterial(p),m={
  ground:std({...ground,vertexColors:true,roughness:1,color:'#acb79a'}),paving:std({map:pavingColor,bumpMap:pavingRelief,bumpScale:.055,color:'#ffffff',roughness:.92}),courtPaving:std({map:pavingColor,bumpMap:pavingRelief,bumpScale:.055,color:'#ffffff',roughness:.92,vertexColors:true}),
  stone:std({...stone,color:'#b4b5ad',roughness:.91}),cliff:std({...stone,color:'#a9ada2',roughness:1,vertexColors:true}),wood:std({map:joineryColor,bumpMap:joineryRelief,bumpScale:.035,color:'#ffffff',roughness:.88}),bark:std({...wood,color:'#a77b4e',roughness:.94}),
  plaster:std({map:plasterColor,bumpMap:plasterRelief,bumpScale:.018,color:'#ffffff',roughness:.96}),roof:std({map:tileColor,bumpMap:tileRelief,bumpScale:.075,color:'#ffffff',roughness:.88,side:T.DoubleSide}),
  retaining:std({map:wallColor,bumpMap:wallRelief,bumpScale:.09,color:'#e5dfd0',roughness:1}),gardenSoil:std({...ground,color:'#937862',roughness:1,vertexColors:true}),stem:std({color:'#48663a',roughness:1}),crop:std({color:'#ffffff',roughness:.89,side:T.DoubleSide,vertexColors:true}),cloth:std({color:'#cb9c60',roughness:1}),foliage:std({color:'#719568',roughness:.96}),window:std({color:'#ffffff',map:windowColor,emissive:'#d09a49',emissiveMap:windowEmission,emissiveIntensity:.32,roughness:.56}),
  lantern:std({color:'#ffc870',emissive:'#ffb04c',emissiveIntensity:1.5,roughness:.48}),water:std({color:'#2e6873',vertexColors:true,map:waterColor,normalMap:waterNormal,normalScale:new T.Vector2(.85,.85),roughness:.20,metalness:0,side:T.DoubleSide,envMapIntensity:1.1}),metal:std({color:'#5a574b',metalness:.65,roughness:.45}),citizen:std({color:'#b9a28b',roughness:.92})
 };
 Object.values(m).forEach(meshResources.addMaterial);
 const terrainHeight=buildGround(scene,m);const townStart=scene.children.length,town=buildTown(scene,m,terrainHeight);
 const animateGarden=createGardenWind(scene.children.filter(o=>o.userData.gardenWind===true),true);
 const staticScenery=scene.children.filter(o=>o.isMesh);
 // Bound the camera against actual static solid architecture, not the map's
 // larger schematic footprints, nor batched foliage/props. No per-frame mesh
 // raycast, geometry mutation or allocation of GPU resources.
 scene.updateMatrixWorld(true);
 const cameraSolids=scene.children.slice(townStart).filter(o=>o.isMesh&&!o.isInstancedMesh&&o.material!==m.water&&o.geometry?.type!=='TorusGeometry').map(o=>{
  const b=new T.Box3().setFromObject(o);return {min:b.min.toArray(),max:b.max.toArray()};
 }).filter(b=>[...b.min,...b.max].every(Number.isFinite));
 cameraSolids.push(...townInstanceCameraSolids(scene.children.slice(townStart)));
 const cameraCandidates=createHubCameraBroadphase(cameraSolids,{reuseCandidates:true});
 const npcs=STATIONS.map((st,i)=>resident(scene,st,i,m));
 // Presentation time remains continuous across films without advancing the game clock.
 let residentClock=state.clock;
 const animateResidents=(dt,trackPlayer=true)=>{
  if(options.calm||!(dt>0))return;
  residentClock+=dt;
  for(const n of npcs)updateResidentRig(n,state,dt,false,residentClock,trackPlayer);
 };
 let scanMeshes=0;const treeStart=scene.children.length;
 try{
  const gltf=await new GLTFLoader().loadAsync(ASSET+'island_tree_02/island_tree_02_mobile.glb');
  meshResources.add(gltf.scene);
  if(lifetime.closed)throw Error('Hub loading cancelled');
  scanMeshes=scannedTrees(scene,gltf.scene,town.trees);
 }catch(e){
  if(lifetime.closed)throw e;console.warn('MADGER_HUB_SCAN_FALLBACK',String(e));
  batch(scene,new T.CylinderGeometry(1,1,1,10),m.bark,town.trees.map(t=>({p:[t.p[0],t.p[1]+t.height*.32,t.p[2]],s:[.55,t.height*.64,.55]})));
  batch(scene,new T.IcosahedronGeometry(1,2),m.foliage,town.trees.map(t=>({p:[t.p[0],t.p[1]+t.height*.76,t.p[2]],s:[t.height*.25,t.height*.31,t.height*.24]})));
 }
 try{const hdr=await new RGBELoader().loadAsync(ASSET+'sunrise.hdr');if(lifetime.closed){hdr.dispose();throw Error('Hub loading cancelled');}hdr.mapping=T.EquirectangularReflectionMapping;scene.environment=hdr;scene.environmentIntensity=.62;textures.add(hdr);}catch(e){if(lifetime.closed)throw e;console.warn('MADGER_HUB_HDR_FALLBACK',String(e));}
 staticScenery.push(...scene.children.slice(treeStart).filter(o=>o.isMesh));
 prepareBurrowStaticTransforms(scene,staticScenery);
 staticCulling=createBurrowCulling(scene,m);
 // Use the final camera for both walking and cinematic frames, before Three builds its draw list.
 // Three invokes this before projectObject and buffer uploads. Catch up a
 // newly visible terrace to the same absolute wind sample before its first draw.
 scene.onBeforeRender=(_renderer,_scene,camera)=>{staticCulling.update(camera);animateGarden.flush();};
 hero=new MadgerHero(scene,()=>0,null,()=>0);
 hero.shadow.visible=false;
 const contactMaterial=new T.MeshBasicMaterial({color:0xffffff,vertexColors:true,transparent:true,depthWrite:false,toneMapped:false});meshResources.addMaterial(contactMaterial);
 const updateContacts=createContactShading(scene,state,npcs,contactMaterial);
 hero.root.traverse(object=>{
  if(object.isMesh&&object.material&&!Array.isArray(object.material)&&!object.material.transparent){
   object.castShadow=true;object.receiveShadow=true;
  }
 });
 const {top,title,quest,location,errand,guideStatus,minimap,mapButton,cinematicButton,msg}=
  createBurrowQuestHud(root,stage,terraceErrand,state,listen,()=>pointerBlocked());
 const joystick=el('div','position:absolute;left:16px;bottom:25px;width:126px;height:126px;border-radius:50%;border:2px solid #d4bc7b99;background:#0c221f9e;box-shadow:inset 0 0 20px #0009;touch-action:none;pointer-events:auto;');joystick.setAttribute('aria-label','360 degree movement joystick');joystick.setAttribute('role','group');
 const knob=el('div','position:absolute;left:40px;top:40px;width:42px;height:42px;border-radius:50%;background:linear-gradient(#b9cb9d,#607a57);border:2px solid #e4d9a2;box-shadow:0 4px 10px #0008;pointer-events:none;');joystick.append(knob);root.append(joystick);
 const projectGuide=createSettlementGuideMarker(joystick,guideStatus,BURROW_GUIDE_INTERMEDIATE_GAIN);
 const actions=el('div','position:absolute;right:14px;bottom:25px;display:flex;flex-direction:column;align-items:stretch;gap:8px;width:132px;pointer-events:none;');
 const interact=button('INTERACT','min-height:57px;background:linear-gradient(#ffe3a0,#c7953e);color:#16291d;');interact.disabled=true;interact.setAttribute('aria-label','Interact with nearby resident');
 const run=button('SPRINT'),exit=button('LEAVE HUB');run.setAttribute('aria-pressed','false');actions.append(interact,run,exit);root.append(actions);
 // Delayed Android touches can become text selection or a context menu.
 // Preserve semantic buttons and cancel the context menu on these controls.
 for(const action of [interact,run,exit])listen(action,'contextmenu',e=>e.preventDefault());
 const keyboardHint=el('div','position:absolute;bottom:5px;left:12px;right:12px;text-align:center;font-size:10px;color:#d4e3ce;pointer-events:none;',window.matchMedia('(pointer:coarse)').matches?'Stick to move · Drag to look · Pinch to zoom':'WASD / arrows · E interact · Shift sprint');root.append(keyboardHint);
 const doInteract=()=>{try{if(pointerBlocked())return;const st=nearestStation(state);if(!st||!active||state.clock-lastInteract<.25)return;lastInteract=state.clock;const reply=options.onInteract(st.id,pos(state));if(!reply)return;stage=reply.stage??stage;terraceErrand=reply.terraceErrand??terraceErrand;msg.textContent=reply.message;msg.dismissAt=state.distance+6;quest.textContent=objectives[stage]??objectives[3];errand.textContent=terraceObjectiveFor(terraceErrand).text;errand.dataset.stage=String(terraceErrand);play(audio.pickup);if(reply.open){save();options.onExit(reply.open);}}catch(error){frameGuard.fail(error);}};
 const updateJoy=e=>{const r=joystick.getBoundingClientRect(),dx=(e.clientX-r.left-r.width/2)/48,dy=(e.clientY-r.top-r.height/2)/48,mag=Math.max(1,Math.hypot(dx,dy));joy={x:dx/mag,n:-dy/mag};knob.style.transform='translate('+joy.x*42+'px,'+(-joy.n*42)+'px)';};
 const cinematic=createCinematicPlayback(sunwellEstablishing);let cameraBeforeFilm=null;
 const pointerBlocked=()=>lifetime.closed||!active||document.hidden||cinematic.status==='playing'||districtMap.isOpen()||Boolean(options.isSaveBlocked?.());
 let cancelInteractTap=()=>{},cancelExitTap=()=>{};
 const updateButtons=createSettlementControlSync(interact,run,exit,pointerBlocked);
 const syncControls=station=>{updateButtons(station);if(interact.disabled)cancelInteractTap();if(exit.disabled)cancelExitTap();};
 const clearJoy=bindSettlementPointer(listen,joystick,{blocked:pointerBlocked,start:e=>{updateJoy(e);wake();},move:updateJoy,end:()=>{joy={x:0,n:0};knob.style.transform='';}});
 const endDrag=bindSettlementPointer(listen,renderer.domElement,{blocked:pointerBlocked,start:e=>{dragX=e.clientX;dragY=e.clientY;wake();},move:e=>{orbit-=(e.clientX-dragX)*.007;pitch=clamp(pitch+(e.clientY-dragY)*.025,2.8,9);dragX=e.clientX;dragY=e.clientY;},pinch:(()=>{let baseline=zoom;return (factor,begin)=>{if(begin)baseline=zoom;zoom=clamp(baseline*factor,7.5,17);};})()});
 bindSettlementWheel(listen,renderer.domElement,{blocked:()=>pointerBlocked()||endDrag.isPinching(),adjust:delta=>{zoom=clamp(zoom+delta,7.5,17);}});
 const pinStatus=el('div','font-size:12px;color:'+GOLD+';margin:0 10px;line-height:1.65;');title.append(pinStatus);
 const waypointMarker=new T.Group();
 const waypointRing=new T.Mesh(new T.TorusGeometry(.55,.075,8,32),new T.MeshBasicMaterial({color:0xffd36a}));waypointRing.rotation.x=-Math.PI/2;
 const waypointBeam=new T.Mesh(new T.CylinderGeometry(.045,.045,3,8),new T.MeshBasicMaterial({color:0xffd36a,transparent:true,opacity:.7}));waypointBeam.position.y=1.5;
 waypointMarker.add(waypointRing,waypointBeam);waypointMarker.visible=false;scene.add(waypointMarker);
 const waypointTurn=new T.Mesh(new T.TorusGeometry(.38,.055,6,24),new T.MeshBasicMaterial({color:0x8ff8ff}));
 waypointTurn.rotation.x=-Math.PI/2;waypointTurn.visible=false;scene.add(waypointTurn);
 const trackWaypoint=createHubWaypointTracker();
 pinStatus.setAttribute('aria-label','Custom waypoint walking guidance');

 const districtMap=mountDistrictMap(root,()=>state,()=>{keys.clear();clearJoy();endDrag();state.vx=0;state.vn=0;last=0;syncControls();},()=>{keys.clear();mapButton.focus();syncControls();},listen);
 listen(mapButton,'click',()=>{if(!pointerBlocked())districtMap.open();});

 listen(window,'keydown',e=>keys.press(e,pointerBlocked,doInteract,wake));listen(window,'keyup',e=>keys.release(e),true);listen(window,'focusin',e=>keys.focus(e),true);
 listen(run,'click',()=>{if(pointerBlocked())return;sprint=!sprint;run.setAttribute('aria-pressed',String(sprint));run.textContent=sprint?'WALK':'SPRINT';wake();});
 // A stalled Android WebView can focus an action without delivering click.
 // Own only a stationary trusted touch, and suppress its compatibility click.
 // The same semantic callbacks remain available to mouse, keyboard and AT.
 const leaveHub=()=>{if(pointerBlocked())return;save();options.onExit('close');};
 const bindActionTap=(control,activate,identity=()=>null)=>{
  let touch=null,owned=false;
  const blocked=()=>pointerBlocked()||control.disabled;
  const within=(start,t)=>t?.identifier===start.id&&Math.hypot(t.clientX-start.x,t.clientY-start.y)<=10;
  const cancel=()=>{touch=null;};
  listen(control,'touchstart',e=>{
   if(!e.isTrusted)return;
   cancel();owned=false;
   if(e.defaultPrevented||!e.cancelable||blocked())return;
   e.preventDefault();if(!e.defaultPrevented)return;
   owned=true;
   if(e.touches.length!==1||e.changedTouches.length!==1)return;
   const t=e.changedTouches[0];touch={id:t.identifier,x:t.clientX,y:t.clientY,identity:identity()};
  },{passive:false});
  listen(control,'touchmove',e=>{
   if(e.isTrusted&&touch&&(e.touches.length!==1||!within(touch,e.touches[0])||blocked()||touch.identity!==identity()))cancel();
  },{passive:true});
  listen(control,'touchcancel',e=>{if(e.isTrusted)cancel();});
  listen(control,'touchend',e=>{
   if(!e.isTrusted||!touch)return;
   const start=touch;cancel();
   if(e.defaultPrevented||e.touches.length||e.changedTouches.length!==1||blocked()||start.identity!==identity())return;
   const t=e.changedTouches[0],r=control.getBoundingClientRect();
   if(!within(start,t)||t.clientX<r.left||t.clientX>=r.left+r.width||t.clientY<r.top||t.clientY>=r.top+r.height)return;
   activate();
  });
  listen(control,'click',e=>{
   if(e.defaultPrevented||e.button>0||pointerBlocked())return;
   if(owned&&(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents&&e.detail>0))return;
   activate();
  });
  return cancel;
 };
 cancelInteractTap=bindActionTap(interact,doInteract,()=>JSON.stringify([nearestStation(state)?.id??null,stage,terraceErrand]));
 cancelExitTap=bindActionTap(exit,leaveHub);
 // Assets can finish after a native suspend/resume or visibility change.
 active=!document.hidden&&window.__madgerNativeActive!==false;syncControls();
 const setActive=value=>{if(lifetime.closed||active===value)return;active=value;last=0;timing=[];state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();syncControls();frameLoop?.setActive(active);if(!active){save(true);audio.ambience?.pause();}};
 let nativeActive=window.__madgerNativeActive!==false,focused=true;
  // Independent lifecycle gates: duplicate foreground hints must neither
  // restart suspended movement nor discard held input in a live frame.
  const syncActivity=()=>setActive(nativeActive&&focused&&!pageHidden&&!document.hidden);
  // Lifecycle event callbacks share the same fail-closed recovery as a draw.
  const guardedActivity=()=>frameGuard.wrap(syncActivity)();
  listen(window,'blur',()=>{focused=false;guardedActivity();});listen(window,'focus',()=>{focused=true;guardedActivity();});listen(document,'visibilitychange',guardedActivity);listen(window,'madger-native-lifecycle',e=>{nativeActive=Boolean(e.detail?.active);guardedActivity();});listen(window,'pagehide',()=>{pageHidden=true;guardedActivity();});listen(window,'pageshow',()=>{pageHidden=false;guardedActivity();});
 const frameGuard=createSettlementFrameGuard({isDead:()=>lifetime.closed,pause:()=>{active=false;},checkpoint:()=>save(true),onError:message=>options.onError('Burrow graphics interrupted. '+message),dispose});
  lifetime.setEventErrorHandler(frameGuard.fail);
 listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();frameGuard.fail('WebGL context lost.');});
 const viewSize=new T.Vector2();
 const size=()=>{if(lifetime.closed)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));
  renderer.getSize(viewSize);
  // Do not reallocate the canvas when a density change is hidden by the device
  // cap. setDrawingBufferSize updates size and ratio together, not twice.
  if(viewSize.x!==w||viewSize.y!==h||renderer.getPixelRatio()!==ratio)renderer.setDrawingBufferSize(w,h,ratio);
  if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}districtMap.render();
 };
 resize=new ResizeObserver(frameGuard.wrap(size));resize.observe(host);size();
 const cameraDamping=createSettlementCameraDamping();
 const look=new T.Vector3(state.x,state.h+1.45,-state.n),desired=new T.Vector3(),target=new T.Vector3();camera.position.set(state.x,state.h+pitch,-state.n+zoom);
 let lastHeading=state.heading,rendered=0,lastMap=null;
 const hud={interact,location,minimap,errand};
 const updateHud=createSettlementHudCadence(st=>{lastMap=refreshHubHud(hud,state,stage,lastMap,terraceErrand,st);},()=>{});

 // Optional authoring preview; no automatic story unlock, quest or save changes.
 const film=el('div','position:absolute;inset:0;z-index:40;display:none;pointer-events:none;');
 film.setAttribute('role','dialog');film.setAttribute('aria-label','Sunwell Market cinematic preview');
 const fade=el('div','position:absolute;inset:0;background:black;opacity:1;pointer-events:none;');
 const filmTop=el('div','position:absolute;inset:0 0 auto;height:9%;background:#080b0b;');
 const filmBottom=el('div','position:absolute;inset:auto 0 0;height:12%;background:#080b0b;');
 const filmTitle=el('div','position:absolute;left:14px;top:12px;font-size:13px;letter-spacing:2px;color:#e6d9b9;','SUNWELL MARKET');
 const skipFilm=button('SKIP','position:absolute;right:12px;bottom:12px;pointer-events:auto;');
 film.append(fade,filmTop,filmBottom,filmTitle,skipFilm);root.append(film);
 const gameHud=[top,joystick,actions,keyboardHint];
 const finishFilm=()=>{
  if(!cameraBeforeFilm)return;
  cinematic.skip();camera.position.copy(cameraBeforeFilm.eye);look.copy(cameraBeforeFilm.look);camera.fov=cameraBeforeFilm.fov;camera.updateProjectionMatrix();camera.lookAt(look);
   npcs.forEach((n,i)=>{n.marker.visible=cameraBeforeFilm.markerVisibility[i];});cameraBeforeFilm=null;last=0;timing.length=0;
  film.style.display='none';for(const h of gameHud)h.style.visibility='';
  keys.clear();clearJoy();endDrag();state.vx=0;state.vn=0;syncControls();cinematicButton.focus();
 };
 listen(cinematicButton,'click',()=>{
  if(pointerBlocked()||!cinematic.start())return;
  cameraBeforeFilm={eye:camera.position.clone(),look:look.clone(),fov:camera.fov,markerVisibility:npcs.map(n=>n.marker.visible)};
   for(const n of npcs)n.marker.visible=false;
   last=0;timing.length=0;
  keys.clear();clearJoy();endDrag();state.vx=0;state.vn=0;syncControls();for(const h of gameHud)h.style.visibility='hidden';
  fade.style.opacity='1';film.style.display='block';skipFilm.focus();
 });
 // Playback completion is internal; user skip must respect the same live
 // lifecycle and save gates as locomotion. An interrupted film retains its
 // camera and playback position until the host becomes active again.
 const requestFilmSkip=e=>{
  if(lifetime.closed||!active||document.hidden||window.__madgerNativeActive===false||options.isSaveBlocked?.()||cinematic.status!=='playing'||e.defaultPrevented||e.button>0)return false;
  finishFilm();return true;
 };
 listen(skipFilm,'click',requestFilmSkip);
 listen(skipFilm,'keydown',e=>{if(e.key==='Escape'&&requestFilmSkip(e))e.preventDefault();});
 const tick=frameGuard.wrap(now=>{
  if(lifetime.closed||!active)return;if(document.hidden){syncActivity();return;}const raw=last?now-last:0,dt=hubFrameSeconds(raw);last=now;
  if(options.isSaveBlocked?.()){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();last=0;syncControls();return;}
  // The district map is fully opaque and freezes locomotion. Keep the existing
  // save retry cadence, but do not submit hidden 3D frames or count overlay
  // time towards gameplay simulation, renderer adaptation or native receipts.
  if(districtMap.isOpen()){
   last=0;timing.length=0;
   if(now-saveAt>10000){saveAt=now;save();}
   return;
  }
  if(raw>1500){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();}
  const pressure=hubRenderPressure(timing,raw);
  const shadowPressure=shadowBudget.enabled&&raw>95?raw:pressure;
  if(shadowPressure!==null&&(shadowBudget.enabled||(!districtMap.isOpen()&&cinematic.status!=='playing'))){
   const nextShadow=hubShadowBudget(shadowBudget,shadowPressure,Boolean(options.calm));
   if(nextShadow.enabled!==shadowBudget.enabled){
    renderer.shadowMap.enabled=nextShadow.enabled;sun.castShadow=nextShadow.enabled;
   }
   shadowBudget=nextShadow;
  }
  if(pressure!==null){
   const next=hubRenderDensity(density,pressure,renderer.getPixelRatio());
   if(next!==density){density=next;size();}
  }
  if(cinematic.status==='playing'){
   const shot=cinematic.advance(dt);if(shot){
    camera.position.set(...shot.eye);camera.fov=shot.fov;camera.updateProjectionMatrix();camera.lookAt(...shot.target);fade.style.opacity=String(shot.blackout);
    waypointMarker.visible=false;waypointTurn.visible=false;animateResidents(dt,false);updateContacts(state,shadowBudget.enabled);animateWater(dt);animateGarden(dt,Boolean(options.calm));updateShadowCamera(...shot.target);renderer.render(scene,camera);
    if(shot.done)finishFilm();
   }
   return; // A cinematic frame is not evidence of real gameplay input.
  }
  const ix=joy.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),yn=joy.n+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),before=state.distance;
  if(dt>0&&!districtMap.isOpen())stepHub(state,settlementCameraInput(ix,yn,sprint||keys.has('shift'),camera.position,look,orbit),dt);
  const moving=state.distance-before>.0008,velocity=Math.hypot(state.vx,state.vn);
  hero.update({id:'hub',board:'overgrown',route:'main',mode:moving?'running':'ready',distance:state.distance,x:0,vx:0,y:0,speed:velocity,slide:0,slideAge:0,time:state.clock,hubGaitDelta:dt,hubGaitSpeed:dt>0?Math.max(0,state.distance-before)/dt:0},state.clock,options.calm,true);
  hero.root.position.set(state.x,state.h-.125,-state.n);hero.root.rotation.y=state.heading;hero.shadow.position.set(state.x,state.h+.025,-state.n);hero.shadow.visible=false;updateContacts(state,shadowBudget.enabled);
  const yawRate=dt>0?Math.atan2(Math.sin(state.heading-lastHeading),Math.cos(state.heading-lastHeading))/dt:0;lastHeading=state.heading;
  if(!options.calm){hero.head.rotation.z=clamp(yawRate*.017,-.10,.10);hero.tail.rotation.y=-.58-clamp(yawRate*.035,-.25,.25)+Math.sin(state.clock*2.1)*.055;animateResidents(dt);}
  if(moving&&state.distance-lastStep>1.4){lastStep=state.distance;play(audio.step);}
  const f=cameraDamping(dt);desired.set(state.x+Math.sin(orbit)*zoom,state.h+pitch,-state.n+Math.cos(orbit)*zoom);target.set(state.x+state.vx*.25,state.h+1.45,-state.n-state.vn*.25);camera.position.lerp(desired,f);look.lerp(target,f);
  // Shorten immediately when a wall enters the sightline; outward recovery
  // uses the existing damped camera, rather than jumping to the full radius.
  const cameraTarget=look.toArray(),cameraEye=camera.position.toArray();
  const clearance=hubCameraClearance(cameraTarget,cameraEye,cameraCandidates(cameraTarget,cameraEye));
  if(clearance.fraction<1)camera.position.lerp(look,1-clearance.fraction);
  camera.lookAt(look);
  const pin=districtMap.getWaypoint(),pinGuide=trackWaypoint(state,pin,now);
  waypointMarker.visible=Boolean(pin);if(pin)waypointMarker.position.set(pin[0],pin[2]+.12,-pin[1]);
  waypointTurn.visible=Boolean(pinGuide?.next);if(pinGuide?.next){const [x,n,h]=pinGuide.next;waypointTurn.position.set(x,h+.13,-n);}
  animateWater(dt);animateGarden(dt,Boolean(options.calm));updateShadowCamera();renderer.render(scene,camera);rendered++;const renderedAt=Date.now();
  const sensed=nearestStation(state)??null;
  const opacity=state.distance>=msg.dismissAt?'0':'1';
  if(msg.style.opacity!==opacity){
   msg.style.opacity=opacity;
   if(msg.parentElement)msg.parentElement.hidden=opacity==='0';
  }
  updateHud(now,sensed,lastMap?.stage!==stage||lastMap?.terraceErrand!==terraceErrand);syncControls(sensed);
  const pinText=pin?pinGuide?.text??'Custom pin · Route unavailable':'';
  if(pinStatus.textContent!==pinText)pinStatus.textContent=pinText;

  const station=sensed?.id??null;
  // Reproject the retained measured route after each completed camera draw.
  // No extra route search, movement input or interaction is generated here.
  projectGuide(selectBurrowStickGuide(burrowGuideSample(lastMap,stage,station),pinGuide,state),camera.position,look,orbit,sprint||keys.has('shift'));
  // Read-only post-render evidence is current on every frame, independently of the slower HUD refresh.
  const snapshot={sessionId:nativeHubSession,mode:'hub',active:active&&!document.hidden&&window.__madgerNativeActive!==false,position:pos(state),velocity:[state.vx,state.vn],input:[ix,yn],distance:state.distance,stage,terraceErrand,station,renderedFrames:rendered,frameMs:raw,landmarks:CANON.landmarks.length,bridges:CANON.crossings.length,scanMeshes,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
  window.madgerHubDiagnostics={...snapshot,heading:state.heading,frameAt:performance.now(),simulationSeconds:dt,pixelRatio:renderer.getPixelRatio(),localSunShadows:shadowBudget.enabled,shadowFallbackRetired:shadowBudget.retired,cameraClearance:clearance.fraction,cameraTargetOverlap:clearance.inside,waterPhase:ripplePhase};
  // Emit only completed, active draws; diagnostic sink failure must not end gameplay.
  if(window.MadgerNative)nativeReceipt(now,renderedAt,Date.now(),snapshot,moving||Math.hypot(ix,yn)>.01);
  if(now-saveAt>10000){saveAt=now;save();}
 });
 frameLoop=createSettlementFrameLoop(tick,requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window),frameGuard.fail);frameLoop.setActive(active);return {dispose:()=>dispose(true),snapshot:()=>pos(state)};
 }catch(e){try{dispose();}catch{/* Preserve the original mount failure. */}throw e;}
}
window.madgerMountBurrowHub=mountBurrowHub;

