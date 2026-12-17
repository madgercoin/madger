/** Measured ground-floor geometry for the bounded Millmere public interior.
 * Materials and marker styling are game art, not surveyed furnishing data.
 * The renderer owns no gameplay state and must not grant access or arrivals. */
import * as T from './vendor/build/three.module.js';
import {mergeGeometries} from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import {MILLMERE_FLOOR as F,MILLMERE_ROOMS,MILLMERE_STATIONS} from './millmere-layout.mjs';
// A finite camera-to-body sight segment, padded only sideways. The wall's
// measured plane must be on the camera side of Madger. Far walls stay opaque.
const BODY_HEIGHTS=Object.freeze([.85,1.5,2.15]);
function prepareUpperWall(wall){
 const [x,n,w,d]=wall.box,axis=wall.orientation==='V'?0:2,pad=.45;
 return {axis,plane:axis===0?x:-n,bounds:[x-w/2-pad,F+.72,-n-d/2-pad,x+w/2+pad,F+wall.height,-n+d/2+pad]};
}
function readSight(camera,state,eye,body){
 const p=camera?.position;
 if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.z)||!Number.isFinite(state?.x)||!Number.isFinite(state?.n))return false;
 eye[0]=p.x;eye[1]=p.y;eye[2]=p.z;body[0]=state.x;body[2]=-state.n;
 return true;
}
function upperOccludes({axis,plane,bounds:b},eye,body,bodyHeights){
 if((plane-body[axis])*(eye[axis]-body[axis])<=1e-7)return false;
 // Every sampled body height shares the same horizontal ray. Clip it
 // once against the measured footprint, then test the vertical intervals.
 // No quantisation, cached visibility or change to the physical hulls.
 let horizontalLo=0,horizontalHi=1;
 for(let i=0;i<3;i+=2){
  const delta=body[i]-eye[i];
  if(Math.abs(delta)<1e-9){if(eye[i]<b[i]||eye[i]>b[i+3])return false;continue;}
  let a=(b[i]-eye[i])/delta,c=(b[i+3]-eye[i])/delta;
  if(a>c){const swap=a;a=c;c=swap;}
  horizontalLo=Math.max(horizontalLo,a);horizontalHi=Math.min(horizontalHi,c);
  if(horizontalLo>horizontalHi)return false;
 }
 for(const h of bodyHeights){
  body[1]=F+h;let lo=horizontalLo,hi=horizontalHi;
  const delta=body[1]-eye[1];
  if(Math.abs(delta)<1e-9){if(eye[1]<b[1]||eye[1]>b[4])continue;}
  else{
   let a=(b[1]-eye[1])/delta,c=(b[4]-eye[1])/delta;
   if(a>c){const swap=a;a=c;c=swap;}
   lo=Math.max(lo,a);hi=Math.min(hi,c);
  }
  if(lo<=hi&&hi>=0&&lo<1-1e-7)return true;
 }
 return false;
}
export function millmereUpperOccludes(wall,camera,state,bodyHeights=BODY_HEIGHTS){
 const eye=[0,0,0],body=[0,F,0];
 return readSight(camera,state,eye,body)&&upperOccludes(prepareUpperWall(wall),eye,body,bodyHeights);
}
/** Fixed measured geometry, owned by one mounted wall or door batch.
 * Reuse bounds and scratch vectors, but reclassify every actual camera/body
 * pose. No cached visibility, quantisation, collision or access changes. */
export function createMillmereVisibility(walls,bodyHeights=BODY_HEIGHTS){
 const prepared=walls.map(prepareUpperWall),eye=[0,0,0],body=[0,F,0];
 return (camera,state,visible)=>{
  const valid=readSight(camera,state,eye,body);visible.length=0;
  for(let i=0;i<prepared.length;i++)if(!valid||!upperOccludes(prepared[i],eye,body,bodyHeights))visible.push(i);
  return visible;
 };
}
export function createMillmereUpper(root,layout,material,bodyHeights){
 const walls=layout.wallSegments,mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),material,walls.length);
 mesh.name='millmere-upper-walls';mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
 const matrices=walls.map(({box:[x,n,w,d],height})=>new T.Matrix4().makeScale(w,height-.72,d).setPosition(x,F+(height+.72)/2,-n));
 const classify=createMillmereVisibility(walls,bodyHeights);
 let visible=walls.map((_,i)=>i),next=[];
 for(let i=0;i<matrices.length;i++)mesh.setMatrixAt(i,matrices[i]);mesh.instanceMatrix.needsUpdate=true;root.add(mesh);
 return {mesh,update(camera,state){
  classify(camera,state,next);
  if(next.length!==visible.length||next.some((v,i)=>v!==visible[i])){
   for(let i=0;i<next.length;i++)mesh.setMatrixAt(i,matrices[next[i]]);
   mesh.count=next.length;mesh.instanceMatrix.needsUpdate=true;const previous=visible;visible=next;next=previous;
  }
  return {hidden:walls.length-visible.length,total:walls.length};
 }};
}
export function buildMillmereRecords(scene,layout,m){
 const root=new T.Group();root.name='millmere-records';scene.add(root);
 const parts=new Map(),panels=[],markers=[];
 const add=(key,x,n,y,w,d,h)=>{
  const g=new T.BoxGeometry(w,h,d);
  g.translate(x,y,-n);
  if(!parts.has(key))parts.set(key,[]);
  parts.get(key).push(g);
 };
 for(const room of layout.rooms)add(MILLMERE_ROOMS.includes(room.name)?'floor':'closedFloor',room.x+room.w/2,room.n+room.d/2,F-.075,room.w,room.d,.15);
 for(const wall of layout.wallSegments){
  const [x,n,w,d]=wall.box;
  add('brick',x,n,F+.36,w,d,.72);
 }
 for(const door of layout.closedDoors){
  const [x,n,w,d]=door.box;
  const panel=new T.Mesh(new T.BoxGeometry(w,.72,d),m.door);
  panel.name='closed-'+door.id;panel.position.set(x,F+.36,-n);root.add(panel);panels.push(panel);
 }
 // Door lintels remain a separate measured-width visual element.
 for(const door of layout.plan.floors[0].internal_doors)add('brick',door.center_m[0]-12,door.center_m[1]-9,F+2.75,.25,door.width_m,.9);
 for(const [key,geometries] of parts){
  const combined=mergeGeometries(geometries,false);geometries.forEach(g=>g.dispose());
  if(!combined)throw Error('Millmere geometry merge failed');
  const mesh=new T.Mesh(combined,m[key]);mesh.name='millmere-'+key;root.add(mesh);
 }
 for(const station of MILLMERE_STATIONS){
  const ring=new T.Mesh(new T.TorusGeometry(.42,.025,6,24),m.marker);
  ring.name='station-'+station.id;ring.rotation.x=Math.PI/2;ring.position.set(station.at[0],F+.025,-station.at[1]);root.add(ring);markers.push(ring);
 }
 const upper=createMillmereUpper(root,layout,m.cutaway);
 // The opaque lower door remains visible and solid; only the upper visual
 // panel yields when it hides the body or feet from the actual camera.
 const upperDoors=createMillmereUpper(root,{wallSegments:layout.closedDoors.map(door=>({...door,height:2.2,orientation:door.box[2]<door.box[3]?'V':'H'}))},m.door,[.3,.85,1.5,2.15]);
 upperDoors.mesh.name='millmere-upper-doors';
 return {root,panels,markers,upper,upperDoors};
}
