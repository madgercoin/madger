import * as T from './vendor/build/three.module.js';
import {MadgerHero} from './madger-hero.mjs';

// All dimensions below are game staging. The physics adapter is the sole
// authority for collision geometry, moving hazards and the earned berth.
export class RiverScene {
 constructor(scene, physics, seed) {
  this.scene=scene; this.physics=physics; this.W=physics.WAY03_RIVER;
  this.course=physics.riverObstacles(seed); this.seed=seed;
  this.root=new T.Group();this.root.name='WAY03_STAGED_RIVER';scene.add(this.root);
  this.geometries=new Set();this.materials=new Set();this.dead=false;
  const mat=(color,roughness=.85,metalness=0)=>{const m=new T.MeshStandardMaterial({color,roughness,metalness});this.materials.add(m);return m;};
  const mesh=(parent,name,g,m)=>{this.geometries.add(g);const a=new T.Mesh(g,m);a.name=name;parent.add(a);return a;};
  const box=new T.BoxGeometry(1,1,1),pole=new T.CylinderGeometry(.065,.09,1,8);
  const wood=mat('#805738'),deck=mat('#b99160'),edge=mat('#352b20'),earth=mat('#756b48'),grass=mat('#6f8548');
  const water=mat('#397d85',.28,.23);this.waterTime={value:0};
  water.onBeforeCompile=s=>{s.uniforms.uRiverTime=this.waterTime;s.vertexShader='uniform float uRiverTime;\n'+s.vertexShader;s.vertexShader=s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.y+=.035*sin(position.x*1.6+position.z*.65+uRiverTime*1.8);');};
  water.customProgramCacheKey=()=> 'madger-way03-water-v1';
  const makeStrip=(name,material,edges)=>{
   const p=[],uv=[],idx=[];
   for(let d=0;d<=this.W.length;d++){
    const c=physics.riverChannel(d),e=edges(c,d);
    for(const [x,y] of e){p.push(x,y,-d);uv.push(x*.18,d*.18);}
    if(d){const a=2*d-2;idx.push(a,a+1,a+2,a+1,a+3,a+2);}
   }
   const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
   return mesh(this.root,name,g,material);
  };
  this.channel=makeStrip('WATER_ACTUAL_CHANNEL',water,c=>[[c.centre-c.halfWidth,0],[c.centre+c.halfWidth,0]]);
  for(const side of [-1,1]){
   const border=(c,n,y)=>[c.centre+side*(c.halfWidth+n),y];
   const pair=(a,b)=>side===1?[a,b]:[b,a];
   makeStrip('RIVER_BANK_SLOPE_'+side,earth,c=>pair(border(c,0,-.04),border(c,1.6,.85)));
   makeStrip('RIVER_BANK_MEADOW_'+side,grass,c=>pair(border(c,1.6,.85),border(c,17,.85)));
  }
  const addBox=(parent,name,m,x,y,z,sx,sy,sz)=>{const a=mesh(parent,name,box,m);a.position.set(x,y,z);a.scale.set(sx,sy,sz);return a;};
  const markerMats=[mat('#b76436'),mat('#e5d49b')];
  // Fixed, readable channel markers remain visible even at minimum detail.
  for(const side of [-1,1]){
   const posts=new T.InstancedMesh(pole,wood,Math.floor(this.W.length/12));this.geometries.add(pole);posts.name='CHANNEL_POSTS_'+side;this.root.add(posts);
   const caps=new T.InstancedMesh(box,markerMats[side===-1?0:1],posts.count);this.geometries.add(box);caps.name='CHANNEL_MARKS_'+side;this.root.add(caps);
   const o=new T.Object3D();let i=0;
   for(let d=12;d<this.W.length;d+=12){
    const c=physics.riverChannel(d),x=c.centre+side*c.halfWidth;
    o.position.set(x,.55,-d);o.scale.set(1,1.2,1);o.updateMatrix();posts.setMatrixAt(i,o.matrix);
    o.position.y=1.18;o.scale.set(.22,.22,.22);o.updateMatrix();caps.setMatrixAt(i++,o.matrix);
   }
   posts.count=caps.count=i;posts.instanceMatrix.needsUpdate=caps.instanceMatrix.needsUpdate=true;
  }
  // Mooring target is a water-level marker, not solid geometry in the lane.
  const berthLength=this.W.berthEnd-this.W.berthStart,berthD=(this.W.berthStart+this.W.berthEnd)/2;
  this.berth=new T.Group();this.berth.name='EARNED_BERTH_MARKER';this.root.add(this.berth);this.berth.position.set(this.W.berthX,.065,-berthD);
  const gold=mat('#e7bd67');
  for(const side of [-1,1])addBox(this.berth,'BERTH_EDGE',gold,side*.55,0,0,.065,.035,berthLength);
  for(const side of [-1,1])addBox(this.berth,'BERTH_END',gold,0,0,side*berthLength/2,1.1,.035,.065);
  const bankX=physics.riverChannel(berthD).centre+physics.riverChannel(berthD).halfWidth;
  addBox(this.root,'MILLMERE_STAGED_WHARF',deck,bankX+1.3,.65,-berthD,2.5,.25,berthLength+3);
  for(const d of [this.W.berthStart,this.W.berthEnd])addBox(this.root,'MOORING_PILE',wood,bankX+.08,.45,-d,.3,1.5,.3);
  // Boat footprint is intentionally modest; the physics collision radius is
  // unchanged. Use the existing character rig rather than a substitute model.
  this.vessel=new T.Group();this.vessel.name='MADGER_RIVER_VESSEL';this.root.add(this.vessel);
  const outline=new T.Shape();outline.moveTo(0,1.05);outline.lineTo(.46,.45);outline.lineTo(.46,-.68);outline.lineTo(-.46,-.68);outline.lineTo(-.46,.45);outline.closePath();
  const hullGeometry=new T.ExtrudeGeometry(outline,{depth:.28,bevelEnabled:true,bevelSize:.055,bevelThickness:.045,bevelSegments:1,steps:1});
  hullGeometry.rotateX(-Math.PI/2);
  mesh(this.vessel,'TIMBER_HULL',hullGeometry,wood);
  addBox(this.vessel,'DECK',deck,0,.30,.08,.83,.07,1.34);
  for(const x of [-.42,.42])addBox(this.vessel,'GUNWALE',edge,x,.39,.08,.09,.12,1.42);
  this.pilot=new T.Group();this.pilot.position.set(0,.34,.18);this.pilot.scale.setScalar(.53);this.vessel.add(this.pilot);
  this.hero=new MadgerHero(this.pilot,()=>0,null,()=>.33);
  this.hero.update({board:'overgrown',mode:'paused',route:'main',distance:0,x:0,y:0},0,true);
  this.hero.shadow.visible=false;
  this.hazards=new Map();
  const logGeometry=new T.CylinderGeometry(.32,.38,1.4,10);logGeometry.rotateZ(Math.PI/2);
  const cargoMat=mat('#d2aa52');
  for(const item of this.course){
   const a=mesh(this.root,item.kind==='driftwood'?'FLOATING_DRIFTWOOD':'RECOVERABLE_CARGO',item.kind==='driftwood'?logGeometry:box,item.kind==='driftwood'?wood:cargoMat);
   if(item.kind==='cargo')a.scale.set(.66,.48,.66);
   this.hazards.set(item.id,a);
  }
  this.camera=new T.PerspectiveCamera(54,1,.1,160);
  this.update(physics.freshRiver(seed));
 }
 update(state,aspect=1){
  if(this.dead)throw Error('River scene disposed');
  if(state.seed!==this.seed||state.revision!==this.W.revision)throw Error('River scene identity mismatch');
  this.waterTime.value=state.tick*this.W.step;
  this.vessel.position.set(state.x,.035*Math.sin(this.waterTime.value*2.4),-state.distance);
  this.vessel.rotation.set(0,-state.heading,0);
  const used=new Set(state.used);
  for(const item of this.course){const a=this.hazards.get(item.id),p=this.physics.riverObstaclePose(item,state.tick);
   a.visible=!used.has(item.id);a.position.set(p.x,item.kind==='cargo'?.24:.16,-p.d);
  }
  // A fixed offset follows continuous physics, including backwards current.
  // It snaps to the same pose on cold restore instead of interpolating from spawn.
  this.camera.aspect=Math.max(.2,Math.min(4,aspect));this.camera.updateProjectionMatrix();
  this.camera.position.set(state.x*.55,6.8,-state.distance+9.8);
  this.camera.lookAt(state.x*.35,.15,-state.distance-9);
 }
 dispose(){
  if(this.dead)return;this.dead=true;this.hero.dispose();
  this.scene.remove(this.root);for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();
  this.hazards.clear();
 }
}
