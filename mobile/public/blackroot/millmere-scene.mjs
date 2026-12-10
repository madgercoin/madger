/** Measured ground-floor geometry for the bounded Millmere public interior.
 * Materials and marker styling are game art, not surveyed furnishing data.
 * The renderer owns no gameplay state and must not grant access or arrivals. */
import * as T from './vendor/build/three.module.js';
import {mergeGeometries} from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import {MILLMERE_FLOOR as F,MILLMERE_ROOMS,MILLMERE_STATIONS} from './millmere-layout.mjs';
// A finite camera-to-body sight segment, padded only sideways. The wall's
// measured plane must be on the camera side of Madger. Far walls stay opaque.
export function millmereUpperOccludes(wall,camera,state,bodyHeights=[.85,1.5,2.15]){
 const p=camera?.position,[x,n,w,d]=wall.box,axis=wall.orientation==='V'?0:2;
 if(!p||![p.x,p.y,p.z,state?.x,state?.n].every(Number.isFinite))return false;
 const eye=[p.x,p.y,p.z],body=[state.x,F,-state.n],plane=axis===0?x:-n;
 if((plane-body[axis])*(eye[axis]-body[axis])<=1e-7)return false;
 const pad=.45,b=[x-w/2-pad,F+.72,-n-d/2-pad,x+w/2+pad,F+wall.height,-n+d/2+pad];
 for(const h of bodyHeights){
  body[1]=F+h;let lo=0,hi=1;
  for(let i=0;i<3;i++){
   const delta=body[i]-eye[i];
   if(Math.abs(delta)<1e-9){if(eye[i]<b[i]||eye[i]>b[i+3]){lo=2;break;}continue;}
   let a=(b[i]-eye[i])/delta,c=(b[i+3]-eye[i])/delta;
   if(a>c)[a,c]=[c,a];lo=Math.max(lo,a);hi=Math.min(hi,c);if(lo>hi)break;
  }
  if(lo<=hi&&hi>=0&&lo<1-1e-7)return true;
 }
 return false;
}
export function createMillmereUpper(root,layout,material,bodyHeights){
 const walls=layout.wallSegments,mesh=new T.InstancedMesh(new T.BoxGeometry(1,1,1),material,walls.length);
 mesh.name='millmere-upper-walls';mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);mesh.frustumCulled=false;
 const matrices=walls.map(({box:[x,n,w,d],height})=>new T.Matrix4().makeScale(w,height-.72,d).setPosition(x,F+(height+.72)/2,-n));
 let visible=walls.map((_,i)=>i);
 for(let i=0;i<matrices.length;i++)mesh.setMatrixAt(i,matrices[i]);mesh.instanceMatrix.needsUpdate=true;root.add(mesh);
 return {mesh,update(camera,state){
  const next=[];for(let i=0;i<walls.length;i++)if(!millmereUpperOccludes(walls[i],camera,state,bodyHeights))next.push(i);
  if(next.length!==visible.length||next.some((v,i)=>v!==visible[i])){
   for(let i=0;i<next.length;i++)mesh.setMatrixAt(i,matrices[next[i]]);
   mesh.count=next.length;mesh.instanceMatrix.needsUpdate=true;visible=next;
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
