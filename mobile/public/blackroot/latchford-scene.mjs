/* Latchford: exact EXT-03 footprints and a continuously walkable MOD-12
 * Accord refuge. Movable furnishings and civic ground treatment are visual
 * interpretation; canon/latchford-3.0.json identifies the measured source.
 * The existing authored Madger rig and Burrow scene remain independent and unchanged. */
import * as T from './vendor/build/three.module.js';
import { RGBELoader } from './vendor/examples/jsm/loaders/RGBELoader.js';
import { MadgerHero } from './madger-hero.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';
import { createTextureLifetime,loadAll,createSettlementMeshLifetime,createSettlementSurfaceLifetime,releaseSettlementAudio } from './settlement-texture-lifetime.mjs';
import { hubFrameSeconds,createSettlementCameraDamping,createSettlementHudCadence,createSettlementControlSync,hubRenderDensity,hubRenderPressure,settlementHeadingChanged,drawSettlementHeading,createSettlementFrameGuard,createSettlementFrameLoop,bindSettlementPointer,bindSettlementWheel,createSettlementGuideCache,createSettlementStationCache,settlementCameraInput,createSettlementKeyboardState,createSettlementStageUpdater,createSettlementGuideMarker,SETTLEMENT_GUIDE_RADIUS } from './hub-layout.mjs';
import {createSettlementPositionCheckpoint} from './hub-layout.mjs';
import { createLatchfordLayout,LATCHFORD_STATIONS,latchfordPosition,latchfordObjective,latchfordRoadPieces,stepLatchford,createLatchfordObjectiveGuide,LATCHFORD_GUIDE_INTERMEDIATE_GAIN } from './latchford-layout.mjs';
const ASSET='/blackroot/assets/',GOLD='#ffd37f',CREAM='#f9ecd3',MINT='#b3d9d5';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export { createTextureLifetime,loadAll };
const el=(tag,style='',text)=>{const e=document.createElement(tag);e.style.cssText=style;if(text)e.textContent=text;return e;};
function button(label,style=''){
 const e=el('button','font:800 13px system-ui;color:'+CREAM+';background:linear-gradient(#416274,#203641);border:1px solid #a1b4b2;border-bottom:3px solid #0b1c23;border-radius:12px;min-height:45px;padding:9px 10px;touch-action:none;-webkit-user-select:none;user-select:none;cursor:pointer;pointer-events:auto;'+style,label);e.type='button';return e;
}
export async function loadLatchfordMaterialMaps(loader,name,resources,aniso){
 const textures=await loadAll(['diff','nor_gl','rough'].map(key=>loader.loadAsync(ASSET+name+'/'+name+'_'+key+'_1k.jpg').then(t=>{resources.add(t);t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=aniso;if(key==='diff')t.colorSpace=T.SRGBColorSpace;return t;})));
 return {map:textures[0],normalMap:textures[1],roughnessMap:textures[2]};
}
export const LATCHFORD_STATIC_CULL_MARGIN=.5;
const STATIC_CULL_BLOCK=32,ALL_STATIC_PLANES=63;
// Original-order blocks enclose the same expanded per-instance spheres.
// They are rebuilt only with the world matrix, never as the camera moves.
function classifyStaticBlock(bounds,b,planes){
 const lx=bounds[b],ly=bounds[b+1],lz=bounds[b+2],hx=bounds[b+3],hy=bounds[b+4],hz=bounds[b+5],minR=bounds[b+6],maxR=bounds[b+7];
 if(!Number.isFinite(lx+ly+lz+hx+hy+hz+minR+maxR))return ALL_STATIC_PLANES;
 let mask=0;
 for(let i=0;i<planes.length;i++){
  const plane=planes[i];
  const {x,y,z}=plane.normal,c=plane.constant;
  const hi=x*(x>=0?hx:lx)+y*(y>=0?hy:ly)+z*(z>=0?hz:lz)+c;
  const lo=x*(x>=0?lx:hx)+y*(y>=0?ly:hy)+z*(z>=0?lz:hz)+c;
  // Fall back at numerical boundaries or nonfinite arithmetic. The original
  // sphere-plane predicate decides every ambiguous instance individually.
  const epsilon=1e-9*(1+Math.abs(c)+Math.abs(x)*Math.max(Math.abs(lx),Math.abs(hx))+Math.abs(y)*Math.max(Math.abs(ly),Math.abs(hy))+Math.abs(z)*Math.max(Math.abs(lz),Math.abs(hz))+maxR);
  if(!Number.isFinite(hi+lo+epsilon))return ALL_STATIC_PLANES;
  if(hi+maxR < -epsilon)return -1;
  if(lo+minR <= epsilon)mask|=1<<i;
 }
 return mask;
}
/** These opaque town instances never move independently. Keep every original
 * matrix/color and the full aggregate bounds; only compact the submitted slots.
 * A sphere enclosing the transformed geometry box, plus an outward half-metre,
 * rejects no intersecting geometry, including at near/far and side planes. */
// A diagonal affine transform has its extrema at the two opposite box
// corners, even with mirrored scales. Rotated, sheared, projective and
// unusual bounds retain Three's full eight-corner path.
export function staticInstanceBounds(box,source,matrix,a,b){
 const e=matrix.elements;
 box.copy(source);
 if(box.isEmpty()||!Number.isFinite(source.min.x+source.min.y+source.min.z+source.max.x+source.max.y+source.max.z)||
  e[1]!==0||e[2]!==0||e[3]!==0||e[4]!==0||e[6]!==0||e[7]!==0||e[8]!==0||e[9]!==0||e[11]!==0||e[15]!==1||
  !Number.isFinite(e[0]+e[5]+e[10]+e[12]+e[13]+e[14]))return box.applyMatrix4(matrix);
 a.copy(source.min).applyMatrix4(matrix);b.copy(source.max).applyMatrix4(matrix);
 return box.setFromPoints([a,b]);
}

export function createLatchfordStaticCulling(meshes){
 const entries=meshes.map(mesh=>{
  if(mesh.geometry.boundingBox===null)mesh.geometry.computeBoundingBox();
  if(mesh.boundingSphere===null)mesh.computeBoundingSphere();
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.instanceColor?.setUsage(T.DynamicDrawUsage);
  const count=mesh.count,slots=new Uint32Array(count);for(let i=0;i<count;i++)slots[i]=i;
  return {mesh,count,slots,matrices:mesh.instanceMatrix.array.slice(),colors:mesh.instanceColor?.array.slice(),bounds:new Float64Array(count*4),blocks:new Float64Array(count>=STATIC_CULL_BLOCK?Math.ceil(count/STATIC_CULL_BLOCK)*8:0),world:new T.Matrix4(),valid:false};
 });
 const projection=new T.Matrix4(),previous=new T.Matrix4(),matrix=new T.Matrix4(),worldMatrix=new T.Matrix4(),box=new T.Box3(),sphere=new T.Sphere(),cornerA=new T.Vector3(),cornerB=new T.Vector3(),frustum=new T.Frustum();let ready=false,dead=false,coordinates,reversed;
 const copySlot=(entry,slot,original)=>{
  const {mesh,matrices,colors}=entry;for(let j=0;j<16;j++)mesh.instanceMatrix.array[slot*16+j]=matrices[original*16+j];
  if(colors)for(let j=0;j<3;j++)mesh.instanceColor.array[slot*3+j]=colors[original*3+j];entry.slots[slot]=original;
 };
 // Only these opaque static batches own their slot arrays. Retain the union
 // of pending writes until Three consumes it, including multiple updates or a
 // restore before the next draw. One contiguous range bounds GL call overhead.
 const queueRange=(attribute,first,last,stride)=>{
  let start=first*stride,end=(last+1)*stride;
  for(const range of attribute.updateRanges){start=Math.min(start,range.start);end=Math.max(end,range.start+range.count);}
  attribute.clearUpdateRanges();attribute.addUpdateRange(start,end-start);attribute.needsUpdate=true;
 };
 const upload=(entry,first,last)=>{queueRange(entry.mesh.instanceMatrix,first,last,16);if(entry.colors)queueRange(entry.mesh.instanceColor,first,last,3);};
 const restore=()=>{
  if(dead)return false;let changed=false;for(const entry of entries){let first=entry.count,last=-1;for(let i=0;i<entry.count;i++)if(entry.slots[i]!==i){copySlot(entry,i,i);first=Math.min(first,i);last=i;}
   const copied=last>=first;if(copied)upload(entry,first,last);changed=changed||copied||entry.mesh.count!==entry.count;entry.mesh.count=entry.count;
  }ready=false;return changed;
 };
 return {
  update(camera){
   if(dead)return false;camera.updateWorldMatrix(true,false);projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
   // Invalid camera data must fail open, never discard authored geometry.
   if(!projection.elements.every(Number.isFinite))return restore();
   const viewChanged=!ready||!previous.equals(projection)||coordinates!==camera.coordinateSystem||reversed!==camera.reversedDepth;
   if(viewChanged){frustum.setFromProjectionMatrix(projection,camera.coordinateSystem,camera.reversedDepth);previous.copy(projection);coordinates=camera.coordinateSystem;reversed=camera.reversedDepth;ready=true;}
   let changed=false;for(const entry of entries){const {mesh,bounds,blocks}=entry;mesh.updateWorldMatrix(true,false);const worldChanged=!entry.valid||!entry.world.equals(mesh.matrixWorld);
    if(worldChanged){
     for(let i=0;i<entry.count;i++){matrix.fromArray(entry.matrices,i*16);worldMatrix.multiplyMatrices(mesh.matrixWorld,matrix);staticInstanceBounds(box,mesh.geometry.boundingBox,worldMatrix,cornerA,cornerB).getBoundingSphere(sphere);const b=i*4;bounds[b]=sphere.center.x;bounds[b+1]=sphere.center.y;bounds[b+2]=sphere.center.z;bounds[b+3]=sphere.radius+LATCHFORD_STATIC_CULL_MARGIN;}
     for(let b=0;b<blocks.length;b+=8){
      const start=b/8*STATIC_CULL_BLOCK,end=Math.min(start+STATIC_CULL_BLOCK,entry.count);
      let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity,minR=Infinity,maxR=0;
      for(let i=start;i<end;i++){
       const k=i*4,x=bounds[k],y=bounds[k+1],z=bounds[k+2],r=bounds[k+3];
       lx=Math.min(lx,x);ly=Math.min(ly,y);lz=Math.min(lz,z);hx=Math.max(hx,x);hy=Math.max(hy,y);hz=Math.max(hz,z);minR=Math.min(minR,r);maxR=Math.max(maxR,r);
      }
      blocks.set([lx,ly,lz,hx,hy,hz,minR,maxR],b);
     }
     entry.world.copy(mesh.matrixWorld);entry.valid=true;
    }
    if(!viewChanged&&!worldChanged)continue;let count=0,first=entry.count,last=-1;
    const stride=blocks.length?STATIC_CULL_BLOCK:Math.max(1,entry.count);
    for(let start=0;start<entry.count;start+=stride){
     // A block entirely inside a plane need not test that plane for
     // each sphere. Keep the original predicate for every unresolved plane.
     const mask=blocks.length?classifyStaticBlock(blocks,start/STATIC_CULL_BLOCK*8,frustum.planes):ALL_STATIC_PLANES;
     if(mask===-1)continue;
     for(let i=start,end=Math.min(start+stride,entry.count);i<end;i++){
      const b=i*4;let visible=true;
      for(let bits=mask;bits;bits&=bits-1){const plane=frustum.planes[31-Math.clz32(bits&-bits)],n=plane.normal;if(n.x*bounds[b]+n.y*bounds[b+1]+n.z*bounds[b+2]+plane.constant < -bounds[b+3]){visible=false;break;}}
      if(visible){if(entry.slots[count]!==i){copySlot(entry,count,i);first=Math.min(first,count);last=count;}count++;}
     }
    }
    const copied=last>=first;if(copied)upload(entry,first,last);changed=changed||copied||mesh.count!==count;mesh.count=count;
   }return changed;
  },
  restore,
  // Scene disposal still owns the original meshes, geometry and materials.
  dispose(){if(dead)return;dead=true;entries.length=0;},
 };
}
/** Reveal only upper walls between the current camera and Madger's body.
 * Bounds come from the same measured segments as the unchanged render meshes.
 * Three body-height sight segments and a small lateral silhouette margin avoid
 * hiding the head while leaving the feet behind a wall. Far/side walls retain
 * their volume; no ray continues beyond the player into the rest of the house. */
export function createLatchfordCutaway(layout,upper,roof){
 if(upper.length!==layout.wallSegments.length)throw Error('Latchford cutaway wall ownership mismatch.');
 const walls=layout.wallSegments.map((wall,i)=>{
  const [x,n,w,d]=wall.box,pad=.6;
  return {mesh:upper[i],axis:wall.orientation==='V'?0:2,plane:wall.orientation==='V'?x:-n,bounds:[x-w/2-pad,.72,-n-d/2-pad,x+w/2+pad,wall.height,-n+d/2+pad]};
 });
 const doors=layout.doors.filter(door=>door.building===layout.accord.id);
 const eye=[0,0,0],body=[0,0,0],bodyHeights=[.85,1.5,2.15];let ready=false;
 const intersects=bounds=>{
  let lo=0,hi=1;
  for(let axis=0;axis<3;axis++){
   const delta=body[axis]-eye[axis];
   if(Math.abs(delta)<1e-9){if(eye[axis]<bounds[axis]||eye[axis]>bounds[axis+3])return false;continue;}
   let a=(bounds[axis]-eye[axis])/delta,b=(bounds[axis+3]-eye[axis])/delta;
   if(a>b){const swap=a;a=b;b=swap;}lo=Math.max(lo,a);hi=Math.min(hi,b);if(lo>hi)return false;
  }
  return hi>=0&&lo<1-1e-7;
 };
 const approach=state=>{
  if(layout.spaceAt(state.x,state.n)==='accord')return 1;
  let reveal=0;
  for(const door of doors){
   const [x,n]=door.center_m,vertical=door.side==='W'||door.side==='E';
   const offset=Math.abs(vertical?state.n-n:state.x-x);
   const outward=door.side==='S'?n-state.n:door.side==='N'?state.n-n:door.side==='W'?x-state.x:state.x-x;
   if(outward<0||outward>=2)continue;
   reveal=Math.max(reveal,(1-outward/2)*clamp((door.width_m/2+.6-offset)/.6,0,1));
  }
  return reveal;
 };
 return {
  update(camera,state,seconds){
   const p=camera?.position;
   if(!p||![p.x,p.y,p.z,state?.x,state?.n,seconds].every(Number.isFinite)||seconds<0)return false;
   eye[0]=p.x;eye[1]=p.y;eye[2]=p.z;body[0]=state.x;body[2]=-state.n;
   // Initialize before the first draw, including cold interior reentry. Later
   // zero-time/lifecycle frames retain the last opacity instead of snapping.
   const alpha=ready?1-Math.exp(-Math.min(seconds,.1)*8):1,reveal=approach(state);ready=true;
   const roofOpacity=roof.material.opacity+(1-reveal-roof.material.opacity)*alpha;
   roof.material.opacity=roofOpacity;roof.visible=roofOpacity>=.005;roof.material.depthWrite=roofOpacity>=.995;
   for(const {mesh,axis,plane,bounds} of walls){
    // Silhouette padding must not pull a far wall across the finite endpoint
    // when Madger stands near it. The measured plane must face the camera.
    const cameraSide=(plane-body[axis])*(eye[axis]-body[axis])>1e-7;
    let blocked=false;if(reveal>0&&cameraSide)for(const height of bodyHeights){body[1]=height;if(intersects(bounds)){blocked=true;break;}}
    const target=1-(blocked?.9*reveal:0);mesh.material.opacity+=(target-mesh.material.opacity)*alpha;
    // Keep the existing transparent shader throughout the transition. Restoring
    // depth writes at opacity one preserves the far walls without recompiling.
    mesh.material.depthWrite=mesh.material.opacity>=.995;
   }
   return true;
  },
 };
}
function boxGeometry(w,h,d){
 const g=new T.BoxGeometry(w,h,d),uv=g.attributes.uv,s=[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
 for(let i=0;i<uv.count;i++){const [a,b]=s[Math.floor(i/4)];uv.setXY(i,uv.getX(i)*a/3,uv.getY(i)*b/3);}return g;
}
function box(parent,m,x,y,n,w,h,d){const o=new T.Mesh(boxGeometry(w,h,d),m);o.position.set(x,y,-n);parent.add(o);return o;}
function batch(parent,geometry,material,records){
 if(!records.length){geometry.dispose();return null;}const mesh=new T.InstancedMesh(geometry,material,records.length),o=new T.Object3D();
 for(let i=0;i<records.length;i++){const r=records[i];o.position.set(r.x,r.h,-r.n);o.scale.set(r.w,r.height,r.d);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);if(r.color)mesh.setColorAt(i,new T.Color(r.color));}
 mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();parent.add(mesh);return mesh;
}
function roofGeometry(){
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute([-.5,0,-.5,.5,0,-.5,-.5,0,.5,.5,0,.5,0,1,-.5,0,1,.5],3));g.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,0,1,1,1,.5,0,.5,1],2));g.setIndex([0,4,5,0,5,2,4,1,3,4,3,5,0,1,4,2,5,3]);g.computeVertexNormals();return g;
}
function labelSprite(parent,text,x,h,n,textures,scale=5){
 const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;const g=canvas.getContext('2d');
 g.fillStyle='#102630ee';g.fillRect(0,0,512,96);g.strokeStyle='#d6be7c';g.lineWidth=5;g.strokeRect(3,3,506,90);g.fillStyle=CREAM;g.font='bold 29px system-ui';g.textAlign='center';g.textBaseline='middle';g.fillText(text,256,48,484);
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;textures.add(map);const sprite=new T.Sprite(new T.SpriteMaterial({map,depthTest:true}));sprite.position.set(x,h,-n);sprite.scale.set(scale,scale*96/512,1);sprite.userData.labelWidth=scale;parent.add(sprite);return sprite;
}
function buildSettlement(scene,layout,m,textures){
 const [minX,minN,maxX,maxN]=layout.bounds,g=new T.PlaneGeometry(maxX-minX,maxN-minN,40,32);g.rotateX(-Math.PI/2);const uv=g.attributes.uv;
 for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*(maxX-minX)/7,uv.getY(i)*(maxN-minN)/7);
 const ground=new T.Mesh(g,m.ground);ground.position.y=-.025;scene.add(ground);
 const roads=latchfordRoadPieces(layout);batch(scene,new T.BoxGeometry(1,1,1),m.paving,roads.map(({box:[x,n,w,d]})=>({x,n,w,d,h:.005,height:.03})));
 const exteriors=new Map(layout.source.module_exteriors.map(module=>[module.id,module]));
 const bodies=[],roofs=[],windows=[],beams=[],panels=[],sills=[];
 for(const b of layout.buildings){
  const [x,n]=b.center_m,w=b.width_m,d=b.depth_m,module=exteriors.get(b.module),height=module.front_elevation.wall_height_m,rise=module.front_elevation.ridge_height_m-height;
  if(b.id!==layout.accord.id){bodies.push({x,n,w,d,h:height/2,height,color:b.name?'#e6d9b9':'#cfcdba'});roofs.push({x,n,w:w+.45,d:d+.45,h:height,height:rise});}
  for(const xx of [x-w/2+.13,x+w/2-.13])for(const nn of [n-d/2+.13,n+d/2-.13])beams.push({x:xx,n:nn,w:.28,d:.28,h:height/2,height});
  // Window bay spacing and timber treatment are visual interpretation of the
  // supplied elevation counts; no decorative window opens a collision wall.
  if(b.id!==layout.accord.id)for(let level=0;level<b.levels;level++)for(let k=0;k<module.front_elevation.window_bays;k++){
   const xx=x-w/2+(k+.5)*w/module.front_elevation.window_bays;
   for(const side of [-1,1]){windows.push({x:xx,n:n+side*(d/2+.018),w:1.2,d:.035,h:level*module.floor_height_m+1.9,height:1.1});sills.push({x:xx,n:n+side*(d/2+.07),w:1.45,d:.19,h:level*module.floor_height_m+1.3,height:.12});}
  }
 }
 for(const door of layout.doors){
  if(door.building===layout.accord.id)continue;const [x,n]=door.center_m,vertical=door.side==='W'||door.side==='E';
  panels.push({x:x+(door.side==='W'?-.022:door.side==='E'?.022:0),n:n+(door.side==='S'?-.022:door.side==='N'?.022:0),w:vertical?.05:door.width_m,d:vertical?door.width_m:.05,h:1.1,height:2.2});
 }
 batch(scene,new T.BoxGeometry(1,1,1),m.plaster,bodies);batch(scene,roofGeometry(),m.roof,roofs);batch(scene,new T.BoxGeometry(1,1,1),m.wood,[...beams,...sills]);batch(scene,new T.BoxGeometry(1,1,1),m.window,windows);batch(scene,new T.BoxGeometry(1,1,1),m.door,panels);
 const [cx,cn]=layout.accord.center_m,upper=[];
 box(scene,m.floor,cx,.015,cn,layout.accord.width_m,.03,layout.accord.depth_m);
 for(const wall of layout.wallSegments){const [x,n,w,d]=wall.box;box(scene,m.plaster,x,.36,n,w,.72,d);const mat=m.plaster.clone();mat.transparent=true;upper.push(box(scene,mat,x,(wall.height+.72)/2,n,w,wall.height-.72,d));}
 const roofMaterial=m.roof.clone();roofMaterial.transparent=true;const accordRoof=new T.Mesh(roofGeometry(),roofMaterial);accordRoof.position.set(cx,layout.accord.floor_height_m,-cn);accordRoof.scale.set(layout.accord.width_m+.45,layout.accord.front_elevation.ridge_height_m-layout.accord.floor_height_m,layout.accord.depth_m+.45);scene.add(accordRoof);
 // Twenty-four low refuge sleeping mats fit within the two measured shelters.
 // They are movable furnishings, not new walls or permanently assigned beds.
 const mats=[];for(const side of [-1,1])for(let row=0;row<4;row++)for(let col=0;col<3;col++)mats.push({x:cx+side*(4.5+col*1.8),n:-6.5+row*2.1,w:1.15,d:1.8,h:.045,height:.045,color:(row+col)%2?'#668a91':'#b4a078'});
 batch(scene,new T.BoxGeometry(1,1,1),m.cloth,mats);
 // Wall-side storage and a shallow wash tray stay outside doorway clearance.
 for(const furnishing of layout.furnishings){const [x,n,w,d]=furnishing.box;box(scene,m[furnishing.material],x,furnishing.height/2,n,w,furnishing.height,d);if(furnishing.id==='wash-tray')box(scene,m.water,x,furnishing.height+.005,n,w-.3,.035,d-.35);}
 const markers=[];for(const station of LATCHFORD_STATIONS){
  const [x,n]=station.at,ring=new T.Mesh(new T.TorusGeometry(.55,.035,8,32),m.marker.clone());ring.rotation.x=Math.PI/2;ring.position.set(x,.07,-n);scene.add(ring);
  const notice=new T.Mesh(new T.OctahedronGeometry(.19),m.marker.clone());notice.position.set(x,2.25,-n);scene.add(notice);markers.push({id:station.id,ring,notice});
 }
 const signs=[];for(const b of layout.source.settlement.signature_buildings){
  const [x,n]=b.center_m,accord=b.id===layout.accord.id,scale=accord?7:8;
  // The billboard's upper edge tilts toward the front gable when looking down.
  // Keep the arrival name ahead of the actual roof overhang at every pitch,
  // reserving its uncapped vertical half-height without disabling depth tests.
  const clearance=accord?(accordRoof.scale.z-b.depth_m)/2+scale*96/512/2+.05:.14;
  signs.push(labelSprite(scene,b.name,x,3,n-b.depth_m/2-clearance,textures,scale));
 }
 return {upper,accordRoof,markers,signs,roads,staticCulling:createLatchfordStaticCulling(scene.children.filter(o=>o.isInstancedMesh))};
}
function drawMap(canvas,state,stage,layout,roads,guide){
 const g=canvas.getContext('2d');if(!g)return;const w=canvas.width,h=canvas.height,inside=layout.spaceAt(state.x,state.n)==='accord',local=inside||Math.hypot(state.x+120,state.n)<20,extent=inside?23:local?46:Math.max(180,Math.min(1650,Math.hypot(state.x+120,state.n)*2.3+180)),k=Math.min((w-16)/extent,(h-16)/(extent*.76)),cx=local?-120:state.x,cn=local?0:state.n,p=(x,n)=>[w/2+(x-cx)*k,h/2-(n-cn)*k];
 g.fillStyle='#122f3a';g.fillRect(0,0,w,h);g.strokeStyle='#86a0a0';g.lineWidth=1;
 if(local){g.fillStyle='#766f55';g.fillRect(...p(-130,8),20*k,16*k);g.fillStyle='#c6c8b8';for(const wall of layout.wallSegments){const [x,n,bw,bd]=wall.box;g.fillRect(...p(x-bw/2,n+bd/2),Math.max(1,bw*k),Math.max(1,bd*k));}g.fillStyle='#a48b66';for(const {box:[x,n,bw,bd]} of layout.furnishings)g.fillRect(...p(x-bw/2,n+bd/2),bw*k,bd*k);}
 else {g.fillStyle='#8c8c75';for(const {box:[x,n,bw,bd]} of roads)g.fillRect(...p(x-bw/2,n+bd/2),bw*k,bd*k);g.fillStyle='#cad0bd';for(const b of layout.buildings){const [x,n]=b.center_m;g.fillRect(...p(x-b.width_m/2,n+b.depth_m/2),b.width_m*k,b.depth_m*k);}}
 for(const s of LATCHFORD_STATIONS){const q=p(...s.at);if(q[0]<0||q[0]>w||q[1]<0||q[1]>h)continue;g.fillStyle=s.id===latchfordObjective(stage).station?GOLD:'#7faaa3';g.beginPath();g.arc(...q,s.id===latchfordObjective(stage).station?4:2,0,Math.PI*2);g.fill();}
 if(guide){g.strokeStyle=GOLD;g.lineWidth=3;g.lineJoin='round';g.beginPath();guide.points.forEach(([x,n],i)=>i?g.lineTo(...p(x,n)):g.moveTo(...p(x,n)));g.stroke();g.lineWidth=1;}
 const here=p(state.x,state.n);g.fillStyle=CREAM;g.beginPath();g.arc(...here,4,0,Math.PI*2);g.fill();g.strokeStyle='#0d2027';g.stroke();drawSettlementHeading(g,here,state.heading);g.fillStyle=CREAM;g.font='bold 14px system-ui';g.fillText('N ↑',6,16);g.font='11px system-ui';g.fillText(inside?'ACCORD / GROUND FLOOR':'CIVIC / '+Math.round(extent)+' m',6,h-7);
}
export async function mountLatchford(host,options,signal){
 if(signal.aborted)throw Error('Latchford loading cancelled');
 const response=await fetch('/blackroot/canon/latchford-3.0.json',{signal});if(!response.ok)throw Error('The bundled Latchford plan is unavailable.');const layout=createLatchfordLayout(await response.json()),objectiveGuide=createSettlementGuideCache(createLatchfordObjectiveGuide(layout));
 const senseStation=createSettlementStationCache(layout.nearestStation);if(signal.aborted)throw Error('Latchford loading cancelled');
 const scene=new T.Scene();scene.background=new T.Color('#b4c6d0');scene.fog=new T.FogExp2('#b4c6d0',.0032);
 const renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
 const root=el('div','position:absolute;inset:0;overflow:hidden;background:#18323b;touch-action:none;font-family:system-ui;color:'+CREAM);
 const state=layout.spawnAt(options.progress?.position),camera=new T.PerspectiveCamera(58,1,.08,650),textures=createTextureLifetime(),meshResources=createSettlementMeshLifetime(textures),keys=createSettlementKeyboardState();let hero=null,staticCulling=null,dead=false,frameLoop=null,pageHidden=false,resize=null;
 const sessionId='latchford-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_SETTLEMENT_FRAME',(marker,body)=>console.info(marker,body));
 let stage=options.progress?.stage??0,active=false,orbit=0,pitch=5.2,zoom=10.4,joy={x:0,n:0},dragX=0,dragY=0,sprint=false,last=0,saveAt=0,lastRoom=layout.roomAt(state.x,state.n),lastMap=null,timing=[],density=1.5,rendered=0,lastInteract=-100,lastStep=0;
 const audio={step:null,pickup:null,ambience:null};
 const setupAudio=()=>{if(options.sound){audio.step=new Audio(ASSET+'audio/step.wav');audio.step.volume=.23;audio.pickup=new Audio(ASSET+'audio/pickup.wav');audio.pickup.volume=.33;audio.ambience=new Audio(ASSET+'audio/ambience.wav');audio.ambience.volume=.12;audio.ambience.loop=true;}};
 const play=a=>{if(a)try{a.currentTime=0;void a.play().catch(()=>{});}catch{}};
 const wake=()=>{if(audio.ambience?.paused)void audio.ambience.play().catch(()=>{});};
 const checkpointPosition=createSettlementPositionCheckpoint(latchfordPosition(state),options.onPosition,0.06,2);
 const save=(force=false)=>{checkpointPosition(latchfordPosition(state),force);};
 const lifetime=createSettlementSurfaceLifetime({
  retire:()=>{dead=true;active=false;},checkpoint:()=>save(true),
  beforeListeners:[()=>frameLoop?.dispose(),()=>resize?.disconnect()],
  afterListeners:[
   ()=>releaseSettlementAudio(audio),
   ()=>{const owned=hero;hero=null;owned?.dispose();},
   ()=>{const owned=staticCulling;staticCulling=null;owned?.dispose();},
   ()=>meshResources.add(scene),()=>meshResources.dispose(),
   ()=>renderer.dispose(),()=>renderer.forceContextLoss(),()=>root.remove(),
   ()=>{if(window.madgerSettlementDiagnostics?.sessionId===sessionId)delete window.madgerSettlementDiagnostics;}
  ]
 });
 const {listen,dispose}=lifetime;
 try{
  listen(signal,'abort',()=>dispose(),{once:true});
  if(signal.aborted)throw Error('Latchford loading cancelled');
  renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';renderer.domElement.setAttribute('aria-label','3D Latchford settlement');root.append(renderer.domElement);host.append(root);
  setupAudio();
  const hemi=new T.HemisphereLight('#dfedf5','#65705c',2.1),sun=new T.DirectionalLight('#ffe5b8',3.1);sun.position.set(-120,160,60);scene.add(hemi,sun);
  const loader=new T.TextureLoader(),aniso=Math.min(8,renderer.capabilities.getMaxAnisotropy()),[ground,stone,wood]=await loadAll(['forest_ground_04','aerial_grass_rock','bark_brown_02'].map(n=>loadLatchfordMaterialMaps(loader,n,textures,aniso)));if(dead){textures.dispose();throw Error('Latchford loading cancelled');}
  const std=p=>{const material=new T.MeshStandardMaterial(p);meshResources.addMaterial(material);return material;},m={ground:std({...ground,color:'#bec2a9',roughness:1,normalScale:new T.Vector2(.55,.55)}),paving:std({...stone,color:'#c0c1b1',roughness:.95,normalScale:new T.Vector2(.3,.3)}),stone:std({...stone,color:'#b7c1c1',roughness:.92}),plaster:std({...stone,color:'#e4dcc0',roughness:.94,normalScale:new T.Vector2(.13,.13)}),wood:std({...wood,color:'#776653',roughness:.88}),floor:std({...wood,color:'#aa9981',roughness:.94}),roof:std({...wood,color:'#526d86',roughness:.85,side:T.DoubleSide}),door:std({...wood,color:'#506169',roughness:.9}),window:std({color:'#344855',emissive:'#d8b77b',emissiveIntensity:.25,roughness:.45}),cloth:std({color:'#ddd5bf',roughness:1}),water:std({color:'#74a9b1',roughness:.2,metalness:.25}),marker:std({color:GOLD,emissive:'#cfa24b',emissiveIntensity:.5,roughness:.4})};
  const town=buildSettlement(scene,layout,m,textures),cutaway=createLatchfordCutaway(layout,town.upper,town.accordRoof);staticCulling=town.staticCulling;
  try{const hdr=await new RGBELoader().loadAsync(ASSET+'sunrise.hdr');if(dead){hdr.dispose();throw Error('Latchford loading cancelled');}hdr.mapping=T.EquirectangularReflectionMapping;scene.environment=hdr;scene.environmentIntensity=.55;textures.add(hdr);}catch(e){if(dead)throw e;console.warn('MADGER_LATCHFORD_HDR_FALLBACK',String(e));}
  hero=new MadgerHero(scene,()=>0,null,()=>0);
  const top=el('div','position:absolute;top:12px;left:12px;right:12px;display:flex;flex-direction:column;gap:8px;pointer-events:none;'),header=el('div','display:flex;align-items:flex-start;gap:8px;'),title=el('div','flex:1;min-width:0;padding:10px;border:1px solid #829b9c;border-radius:11px;background:#142e39ed;box-shadow:0 3px 14px #0005;');
  const quest=el('div','font-size:13px;line-height:1.35;font-weight:800;margin-top:4px;',latchfordObjective(stage).text);quest.setAttribute('aria-label','Latchford arrival objective');quest.dataset.stage=String(stage);
  const location=el('div','font-size:11px;color:'+MINT+';margin-top:5px;','Accord courtyard'),progress=el('div','font-size:10px;color:'+GOLD+';margin-top:4px;');location.setAttribute('aria-label','Latchford walking guidance');title.append(el('div','font-size:10px;font-weight:900;letter-spacing:1.6px;color:'+GOLD,'MADGER / LATCHFORD'),quest,location,progress);
  const minimap=el('canvas','width:122px;height:110px;flex:none;border:1px solid #829b9c;border-radius:9px;box-shadow:0 3px 12px #0005;');minimap.width=244;minimap.height=220;minimap.setAttribute('aria-label','Latchford local minimap');header.append(title,minimap);top.append(header);
  const initialRoom=layout.roomAt(state.x,state.n),initialGuidance=initialRoom||stage>0
   ? (initialRoom?'Welcome back. Accord · '+initialRoom+'. ':'Welcome back to Latchford. ')+latchfordObjective(stage).text+'. '+(stage===4?'Gold marks registered departures.':'Gold marks your next notice.')
   : 'Welcome to Latchford. Enter the south door of the Accord Convoy House. Gold marks an optional arrival round. Walk, sprint and orbit as in the Burrow.';
  const msg=el('div','padding:9px 11px;border-radius:11px;background:#122d39eb;border:1px solid #789797;font-size:12px;line-height:1.4;',initialGuidance);msg.setAttribute('role','status');top.append(msg);root.append(top);
  const joystick=el('div','position:absolute;left:16px;bottom:25px;width:126px;height:126px;border-radius:50%;border:2px solid #d4bc7b99;background:#102a369e;box-shadow:inset 0 0 20px #0009;touch-action:none;pointer-events:auto;');joystick.setAttribute('aria-label','360 degree movement joystick');joystick.setAttribute('role','group');const knob=el('div','position:absolute;left:40px;top:40px;width:42px;height:42px;border-radius:50%;background:linear-gradient(#c2d2c1,#617f85);border:2px solid #e4d9a2;box-shadow:0 4px 10px #0008;pointer-events:none;');joystick.append(knob);root.append(joystick);
  let guidance=null;const projectGuide=createSettlementGuideMarker(joystick,location,LATCHFORD_GUIDE_INTERMEDIATE_GAIN);
  const updateGuideProjection=()=>projectGuide(guidance,camera.position,look,orbit,sprint||keys.has('shift'));
  const actions=el('div','position:absolute;right:14px;bottom:25px;display:flex;flex-direction:column;gap:8px;width:145px;pointer-events:none;'),interact=button('INTERACT','min-height:55px;background:linear-gradient(#ffe3a0,#c7953e);color:#16291d;'),run=button('SPRINT'),exit=button('LEAVE LATCHFORD');interact.disabled=true;run.setAttribute('aria-pressed','false');actions.append(interact,run,exit);root.append(actions);for(const action of [interact,run,exit])listen(action,'contextmenu',e=>e.preventDefault());
  root.append(el('div','position:absolute;bottom:5px;left:12px;right:12px;text-align:center;font-size:10px;color:#d5e1dd;pointer-events:none;',window.matchMedia('(pointer:coarse)').matches?'Stick to move · Drag to look · Pinch to zoom':'WASD / arrows · E interact · Shift sprint'));
  // Objective, counter, distance and map must describe the same stage even
  // between the regular movement HUD refreshes after a contextual action.
  const refreshHud=station=>{
   const room=layout.roomAt(state.x,state.n),inside=!!room,objective=latchfordObjective(stage),pose=latchfordPosition(state),guide=objectiveGuide(pose,stage).route;
   if(quest.textContent!==objective.text)quest.textContent=objective.text;if(quest.dataset.stage!==String(stage))quest.dataset.stage=String(stage);
   const where=(room?'Accord · '+room:'Latchford civic ground')+' · '+(stage===4?'Free exploration · departures available':guide?Math.ceil(guide.distance)+' m walking to task':'Find a clear path to Accord');
   guidance={route:guide,pose,ready:Boolean(guide&&station?.id===guide.station),base:where};updateGuideProjection();
   const counter=stage===4?'ARRIVAL ROUND COMPLETE':'ARRIVAL ROUND '+stage+' / 4';if(progress.textContent!==counter)progress.textContent=counter;
   syncControls(station);const label=station?'Interact with '+station.name:'Interact with a nearby notice';if(interact.getAttribute('aria-label')!==label)interact.setAttribute('aria-label',label);const opacity=station?'1':'0.45';if(interact.style.opacity!==opacity)interact.style.opacity=opacity;const action=station?'READ / USE':'INTERACT';if(interact.textContent!==action)interact.textContent=action;
   if(!lastMap||lastMap.stage!==stage||lastMap.room!==room||lastMap.w!==minimap.width||lastMap.h!==minimap.height||settlementHeadingChanged(lastMap.heading,state.heading)||Math.hypot(state.x-lastMap.x,state.n-lastMap.n)>(inside?.035:.3)){drawMap(minimap,state,stage,layout,town.roads,guide);lastMap={stage,room,x:state.x,n:state.n,heading:state.heading,w:minimap.width,h:minimap.height};}
  };
  const updateHud=createSettlementHudCadence(refreshHud,updateGuideProjection);
  const doInteract=()=>{try{if(pointerBlocked())return;const station=layout.nearestStation(state);if(!station||!active||state.clock-lastInteract<.25)return;lastInteract=state.clock;const reply=options.onInteract(station.id,latchfordPosition(state));if(!reply)return;stage=reply.stage??stage;updateHud(performance.now(),senseStation(state,stage),true);msg.textContent=reply.message;play(audio.pickup);if(reply.open){save();options.onExit(reply.open);}}catch(error){frameGuard.fail(error);}};
  const updateJoy=e=>{const r=joystick.getBoundingClientRect(),dx=(e.clientX-r.left-r.width/2)/SETTLEMENT_GUIDE_RADIUS,dy=(e.clientY-r.top-r.height/2)/SETTLEMENT_GUIDE_RADIUS,mag=Math.max(1,Math.hypot(dx,dy));joy={x:dx/mag,n:-dy/mag};knob.style.transform='translate('+joy.x*42+'px,'+(-joy.n*42)+'px)';};
  const pointerBlocked=()=>dead||!active||document.hidden||Boolean(options.isSaveBlocked?.());
  const syncControls=createSettlementControlSync(interact,run,exit,pointerBlocked);
  const clearJoy=bindSettlementPointer(listen,joystick,{blocked:pointerBlocked,start:e=>{updateJoy(e);wake();},move:updateJoy,end:()=>{joy={x:0,n:0};knob.style.transform='';}});
  const endDrag=bindSettlementPointer(listen,renderer.domElement,{blocked:pointerBlocked,start:e=>{dragX=e.clientX;dragY=e.clientY;wake();},move:e=>{orbit-=(e.clientX-dragX)*.007;pitch=clamp(pitch+(e.clientY-dragY)*.025,3.2,10);dragX=e.clientX;dragY=e.clientY;},pinch:(()=>{let baseline=zoom;return (factor,begin)=>{if(begin)baseline=zoom;zoom=clamp(baseline*factor,7.5,18);};})()});
  bindSettlementWheel(listen,renderer.domElement,{blocked:()=>pointerBlocked()||endDrag.isPinching(),adjust:delta=>{zoom=clamp(zoom+delta,7.5,18);}});
  listen(window,'keydown',e=>keys.press(e,pointerBlocked,doInteract,wake));listen(window,'keyup',e=>keys.release(e),true);listen(window,'focusin',e=>keys.focus(e),true);listen(interact,'click',doInteract);listen(run,'click',()=>{if(pointerBlocked())return;sprint=!sprint;run.setAttribute('aria-pressed',String(sprint));run.textContent=sprint?'WALK':'SPRINT';wake();});listen(exit,'click',()=>{if(pointerBlocked())return;save();options.onExit('close');});
  // Assets can finish after a native suspend/resume or visibility change.
  active=!document.hidden&&window.__madgerNativeActive!==false;
  const setActive=value=>{if(dead||active===value)return;active=value;last=0;timing=[];state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();syncControls();frameLoop?.setActive(active);if(!active){save(true);audio.ambience?.pause();}};let nativeActive=window.__madgerNativeActive!==false,focused=true;
  // Independent lifecycle gates: duplicate foreground hints must neither
  // restart suspended movement nor discard held input in a live frame.
  const syncActivity=()=>setActive(nativeActive&&focused&&!pageHidden&&!document.hidden);
  // Lifecycle event callbacks share the same fail-closed recovery as a draw.
  const guardedActivity=()=>frameGuard.wrap(syncActivity)();
  listen(window,'blur',()=>{focused=false;guardedActivity();});listen(window,'focus',()=>{focused=true;guardedActivity();});listen(document,'visibilitychange',guardedActivity);listen(window,'madger-native-lifecycle',e=>{nativeActive=Boolean(e.detail?.active);guardedActivity();});listen(window,'pagehide',()=>{pageHidden=true;guardedActivity();});listen(window,'pageshow',()=>{pageHidden=false;guardedActivity();});
  const frameGuard=createSettlementFrameGuard({isDead:()=>dead,pause:()=>{active=false;},checkpoint:()=>save(true),onError:message=>options.onError('Latchford graphics interrupted. '+message),dispose});
  lifetime.setEventErrorHandler(frameGuard.fail);
  listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();frameGuard.fail('WebGL context lost.');});
  const viewSize=new T.Vector2(),size=()=>{if(dead)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));renderer.getSize(viewSize);if(viewSize.x!==w||viewSize.y!==h||renderer.getPixelRatio()!==ratio)renderer.setDrawingBufferSize(w,h,ratio);if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}};resize=new ResizeObserver(frameGuard.wrap(size));resize.observe(host);size();
  const cameraDamping=createSettlementCameraDamping();
 const look=new T.Vector3(state.x,1.3,-state.n),desired=new T.Vector3(),target=new T.Vector3(),signView=new T.Vector3();camera.position.set(state.x,pitch,-state.n+zoom);updateHud(performance.now(),senseStation(state,stage),true);
  const updateObjectiveMarkers=createSettlementStageUpdater(stage=>{const selected=latchfordObjective(stage).station;for(const marker of town.markers){const chosen=marker.id===selected;marker.ring.material.color.set(chosen?GOLD:'#7ba5aa');marker.notice.material.color.set(chosen?GOLD:'#7ba5aa');marker.notice.scale.setScalar(chosen?1.15:.72);}});
  const tick=frameGuard.wrap(now=>{
   if(dead||!active)return;if(document.hidden){syncActivity();return;}const raw=last?now-last:0,dt=hubFrameSeconds(raw);last=now;if(options.isSaveBlocked?.()){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();last=0;syncControls();return;}if(raw>1500){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();}
   const pressure=hubRenderPressure(timing,raw);if(pressure!==null){const next=hubRenderDensity(density,pressure,renderer.getPixelRatio());if(next!==density){density=next;size();}}
   const ix=joy.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),yn=joy.n+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),before=state.distance;
   if(dt>0)stepLatchford(state,settlementCameraInput(ix,yn,sprint||keys.has('shift'),camera.position,look,orbit),dt,layout);
   const moving=state.distance-before>.0008,velocity=Math.hypot(state.vx,state.vn),room=layout.roomAt(state.x,state.n),inside=!!room;
   hero.update({id:'latchford',board:'overgrown',route:'main',mode:moving?'running':'ready',distance:state.distance,x:0,vx:0,y:0,speed:velocity,slide:0,slideAge:0,time:state.clock,hubGaitDelta:dt,hubGaitSpeed:dt>0?Math.max(0,state.distance-before)/dt:0},state.clock,options.calm,true);hero.root.position.set(state.x,-.125,-state.n);hero.root.rotation.y=state.heading;hero.shadow.position.set(state.x,.025,-state.n);
   const f=cameraDamping(dt);
   updateObjectiveMarkers(stage);if(!options.calm){const spin=state.clock*.8,height=2.25+.09*Math.sin(state.clock*2);for(const marker of town.markers){marker.notice.rotation.y=spin;marker.notice.position.y=height;}}
   for(const sign of town.signs)sign.visible=!inside;
   const arm=inside?Math.min(zoom,6.2):zoom,height=inside?Math.max(4.2,Math.min(pitch,6)):pitch;desired.set(state.x+Math.sin(orbit)*arm,height,-state.n+Math.cos(orbit)*arm);target.set(state.x+state.vx*.15,1.3,-state.n-state.vn*.15);camera.position.lerp(desired,f);look.lerp(target,f);camera.lookAt(look);
   cutaway.update(camera,state,dt);
   // Keep the existing world labels readable without letting a close arrival
   // sign cover the whole narrow viewport and mask the doorway below it.
   camera.updateMatrixWorld();for(const sign of town.signs){if(!sign.visible)continue;signView.copy(sign.position).applyMatrix4(camera.matrixWorldInverse);const depth=Math.max(0,-signView.z),width=Math.min(sign.userData.labelWidth,2*depth*Math.tan(camera.fov*Math.PI/360)*camera.aspect*.6);sign.scale.set(width,width*96/512,1);}
   if(moving&&state.distance-lastStep>1.4){lastStep=state.distance;play(audio.step);}staticCulling.update(camera);renderer.render(scene,camera);rendered++;const renderedAt=Date.now();
   const station=senseStation(state,stage);updateHud(now,station);syncControls(station);
   const snapshot={sessionId,mode:'settlement',place:'latchford',space:inside?'accord':'civic',room,floor:0,active:active&&!document.hidden&&window.__madgerNativeActive!==false,position:latchfordPosition(state),velocity:[state.vx,state.vn],input:[ix,yn],distance:state.distance,stage,station:station?.id??null,renderedFrames:rendered,frameMs:raw,footprints:layout.buildings.length,measuredDoors:layout.doors.length,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
   window.madgerSettlementDiagnostics={...snapshot,heading:state.heading,frameAt:performance.now(),simulationSeconds:dt,pixelRatio:renderer.getPixelRatio()};
   if(window.MadgerNative)nativeReceipt(now,renderedAt,Date.now(),snapshot,moving||Math.hypot(ix,yn)>.01);
   if(room!==lastRoom){lastRoom=room;save(true);}if(now-saveAt>8000){saveAt=now;save();}
  });
  frameLoop=createSettlementFrameLoop(tick,requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window),frameGuard.fail);frameLoop.setActive(active);return {dispose:()=>dispose(true),snapshot:()=>latchfordPosition(state)};
 }catch(e){try{dispose();}catch{/* Preserve the original mount failure. */}throw e;}
}
window.madgerMountLatchford=mountLatchford;
