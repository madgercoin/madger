/** Measured ground-floor geometry for the bounded Millmere public interior.
 * Materials and marker styling are game art, not surveyed furnishing data.
 * The renderer owns no gameplay state and must not grant access or arrivals. */
import * as T from './vendor/build/three.module.js';
import {mergeGeometries} from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import {MILLMERE_FLOOR as F,MILLMERE_ROOMS,MILLMERE_STATIONS} from './millmere-layout.mjs';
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
  add('cutaway',x,n,F+(wall.height+.72)/2,w,d,wall.height-.72);
 }
 for(const door of layout.closedDoors){
  const [x,n,w,d]=door.box;
  const panel=new T.Mesh(new T.BoxGeometry(w,2.2,d),m.door);
  panel.name='closed-'+door.id;panel.position.set(x,F+1.1,-n);root.add(panel);panels.push(panel);
 }
 for(const door of layout.plan.floors[0].internal_doors)add('cutaway',door.center_m[0]-12,door.center_m[1]-9,F+2.75,.25,door.width_m,.9);
 for(const [key,geometries] of parts){
  const combined=mergeGeometries(geometries,false);geometries.forEach(g=>g.dispose());
  if(!combined)throw Error('Millmere geometry merge failed');
  const mesh=new T.Mesh(combined,m[key]);mesh.name='millmere-'+key;root.add(mesh);
 }
 for(const station of MILLMERE_STATIONS){
  const ring=new T.Mesh(new T.TorusGeometry(.42,.025,6,24),m.marker);
  ring.name='station-'+station.id;ring.rotation.x=Math.PI/2;ring.position.set(station.at[0],F+.025,-station.at[1]);root.add(ring);markers.push(ring);
 }
 return {root,panels,markers};
}
