import * as T from './vendor/build/three.module.js';

// Local staging only, not a surveyed regional route, additional settlements
// or new planning days. Bible 3.4 p.11 specifies two water stops, salt grass,
// animal rest and a storm reserve. The decision core remains the sole owner
// of the caravan's supplies, outcomes and progression.
const X=16,Z=24,ROW=33,R=.38;
const kinds=Object.freeze(['manifest','approach','harness','water-1','plateau','shelter','water-2','final-leg','inspection']);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function random(seed){let s=seed>>>0;return()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
export function createCaravanStagePlan(seed,stage){
 if(!Number.isSafeInteger(seed)||seed<0||seed>0xffffffff||!Number.isSafeInteger(stage)||stage<0||stage>=kinds.length)return null;
 const rnd=random(seed^Math.imul(stage+1,0x9e3779b9)),phase=rnd()*Math.PI*2;
 const trail=z=>1.7*Math.sin(z*.075+phase)+.65*Math.sin(z*.19+phase*.5);
 const relief=stage===4?2.1:stage===2?1.5:.85;
 const field=(x,z)=>{
  const d=clamp((Math.abs(x-trail(z))-2.5)/7,0,1);
  return .18*Math.sin(z*.13+phase)+d*d*relief*(.48+.28*Math.sin(x*.31+z*.12+phase)+.20*Math.cos(z*.37-x*.16+phase));
 };
 const heights=new Float32Array(ROW*49);
 for(let z=-Z;z<=Z;z++)for(let x=-X;x<=X;x++)heights[(z+Z)*ROW+x+X]=field(x,z);
 // Interpolate the actual indexed triangles (not a second terrain model).
 const height=(x,z)=>{
  if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>X||Math.abs(z)>Z)return null;
  const ix=Math.min(31,Math.floor(x+X)),iz=Math.min(47,Math.floor(z+Z));
  const u=x+X-ix,v=z+Z-iz,i=iz*ROW+ix,a=heights[i],b=heights[i+1],c=heights[i+ROW],d=heights[i+ROW+1];
  return u+v<=1?a+(b-a)*u+(c-a)*v:d+(c-d)*(1-u)+(b-d)*(1-v);
 };
 const solids=[],grass=[];
 const add=(type,x,z,r)=>solids.push(Object.freeze({type,x,z,y:height(x,z),r}));
 let landmark=null;
 if(stage===3||stage===6){
  const z=-10,x=trail(z)+(stage===6?-5.3:5.3);
  add('well',x,z,1.1);landmark=Object.freeze({type:'well',x,z});
 }else if(stage===5){
  const z=-10,x=trail(z)+5.4;
  landmark=Object.freeze({type:'temporary-shelter',x,z});
  for(const dx of [-1.55,1.55])for(const dz of [-1.65,1.65])add('post',x+dx,z+dz,.16);
 }
 const spawn=Object.freeze({x:trail(15),z:15}),focus=Object.freeze({x:trail(-10),z:-10});
 for(let i=0;i<34;i++){
  const z=-21+rnd()*42,x=(rnd()<.5?-1:1)*(6+rnd()*8),r=.4+rnd()*.65;
  if(Math.abs(x-trail(z))<3.3+r||(landmark&&Math.hypot(x-landmark.x,z-landmark.z)<4+r)||
   solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+r+.35))continue;
  add('rock',x,z,r);
 }
 for(let i=0;i<420;i++){
  const x=-15+rnd()*30,z=-23+rnd()*46;
  if(Math.abs(x-trail(z))<2.65||solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+.3)||
   (landmark?.type==='temporary-shelter'&&Math.abs(x-landmark.x)<2&&Math.abs(z-landmark.z)<2))continue;
  grass.push(Object.freeze({x,z,y:height(x,z),yaw:rnd()*Math.PI*2,scale:.45+rnd()*.65,shade:.68+rnd()*.32}));
 }
 const canStand=(x,z)=>Number.isFinite(x)&&Number.isFinite(z)&&Math.abs(x)<=X-R&&Math.abs(z)<=Z-R&&
  !solids.some(s=>Math.hypot(x-s.x,z-s.z)<s.r+R);
 return Object.freeze({seed,stage,kind:kinds[stage],trail,height,canStand,spawn,focus,landmark,solids:Object.freeze(solids),grass:Object.freeze(grass)});
}

// Swept walking primitive for the future real input host. Analog magnitude
// is preserved and terrain is free-roam; no path snap or progress mutation.
export function stepCaravanStage(plan,pos,axisX,axisZ,seconds){
 if(!plan||!pos||!plan.canStand(pos.x,pos.z)||!Number.isFinite(axisX)||!Number.isFinite(axisZ)||
  !Number.isFinite(seconds)||seconds<0)return null;
 let {x,z}=pos;const len=Math.hypot(axisX,axisZ);if(!Number.isFinite(len))return null;
 const scale=4*Math.min(seconds,.1)/Math.max(1,len),dx=axisX*scale,dz=axisZ*scale;
 const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.1)),sx=dx/n,sz=dz/n;
 const legal=(a,b)=>plan.canStand(a,b)&&Math.abs(plan.height(a,b)-plan.height(x,z))<=.7*Math.hypot(a-x,b-z)+1e-6;
 for(let i=0;i<n;i++){
  if(legal(x+sx,z+sz)){x+=sx;z+=sz;}
  else if(Math.abs(sx)>=Math.abs(sz)){if(legal(x+sx,z))x+=sx;if(legal(x,z+sz))z+=sz;}
  else{if(legal(x,z+sz))z+=sz;if(legal(x+sx,z))x+=sx;}
 }
 return Object.freeze({x,z,y:plan.height(x,z)});
}
export function caravanGroundGeometry(plan){
 const p=[],colors=[],indices=[],road=new T.Color('#A58D68'),bank=new T.Color('#77784D'),stone=new T.Color('#8A8170');
 for(let z=-Z;z<=Z;z++)for(let x=-X;x<=X;x++){
  const y=plan.height(x,z);p.push(x,y,z);
  const c=road.clone().lerp(bank,clamp((Math.abs(x-plan.trail(z))-1.6)/2.7,0,1)).lerp(stone,clamp(y*.18,0,.5));
  c.multiplyScalar(.91+.06*Math.sin(x*2.21+z*1.79)+.035*Math.cos(x*4.13-z*2.32));colors.push(c.r,c.g,c.b);
 }
 for(let z=0;z<48;z++)for(let x=0;x<32;x++){
  const a=z*ROW+x,b=a+1,c=a+ROW,d=c+1;indices.push(a,c,b,b,c,d);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.setIndex(indices);
 g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();return g;
}
function saltGrassGeometry(){
 const p=[],i=[];
 for(let blade=0;blade<5;blade++){
  const a=blade*Math.PI*2/5,dx=Math.cos(a),dz=Math.sin(a),sx=-dz,sz=dx,h=.36+blade*.045,o=p.length/3;
  p.push(-sx*.03,0,-sz*.03,sx*.03,0,sz*.03,dx*.12-sx*.018,h*.6,dz*.12-sz*.018,
   dx*.12+sx*.018,h*.6,dz*.12+sz*.018,dx*.24,h,dz*.24);
  i.push(o,o+1,o+2,o+1,o+3,o+2,o+2,o+3,o+4);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setIndex(i);g.computeVertexNormals();return g;
}

// Real Three scene resources, no actor substitute and no WebGL context
// created here. An eventual host owns the camera, renderer and actual input.
export class CaravanStageScene{
 constructor(parent,plan){
  if(!parent?.isObject3D||!plan)throw Error('Invalid caravan stage');
  this.root=new T.Group();this.root.name='WAY08_STAGE_'+plan.kind;this.dead=false;
  this.geometries=new Set();this.materials=new Set();this.instances=new Set();
  const own=g=>{this.geometries.add(g);return g;};
  const mat=(color,extra={})=>{const m=new T.MeshStandardMaterial({color,roughness:.88,...extra});this.materials.add(m);return m;};
  const mesh=(name,g,m,x,y,z)=>{const a=new T.Mesh(g,m);a.name=name;a.position.set(x,y,z);this.root.add(a);return a;};
  try{
   parent.add(this.root);
   this.ground=mesh('walkable-terrain',own(caravanGroundGeometry(plan)),mat('#FFFFFF',{vertexColors:true}),0,0,0);
   const stone=mat('#847A68'),timber=mat('#62472F'),grass=mat('#9C9F62',{side:T.DoubleSide});
   const dummy=new T.Object3D(),color=new T.Color();
   const batch=(name,g,m,items,pose)=>{
    const b=new T.InstancedMesh(g,m,items.length);b.name=name;this.instances.add(b);this.root.add(b);
    items.forEach((s,i)=>{pose(s,i);dummy.updateMatrix();b.setMatrixAt(i,dummy.matrix);b.setColorAt(i,color);});
    b.instanceMatrix.needsUpdate=true;if(b.instanceColor)b.instanceColor.needsUpdate=true;b.computeBoundingSphere();return b;
   };
   batch('solid-rocks',own(new T.IcosahedronGeometry(1,1)),stone,plan.solids.filter(s=>s.type==='rock'),(s,i)=>{
    dummy.position.set(s.x,s.y+s.r*.32,s.z);dummy.rotation.set(0,i*2.4,0);dummy.scale.set(s.r,s.r*.77,s.r);
    color.setScalar(.78+.17*Math.sin(i*2.7)**2);
   });
   batch('salt-grass',own(saltGrassGeometry()),grass,plan.grass,s=>{
    dummy.position.set(s.x,s.y,s.z);dummy.rotation.set(0,s.yaw,0);dummy.scale.setScalar(s.scale);color.setScalar(s.shade);
   });
   const well=plan.solids.find(s=>s.type==='well');
   if(well){
    // Annular masonry and recessed water; visual water never grants a refill.
    const ring=mesh('well-stone-rim',own(new T.TorusGeometry(.87,.23,8,24)),stone,well.x,well.y+.58,well.z);
    ring.rotation.x=Math.PI/2;
    mesh('well-base',own(new T.CylinderGeometry(1.05,1.1,.52,24)),stone,well.x,well.y+.26,well.z);
    const water=mesh('well-water',own(new T.CircleGeometry(.65,24)),mat('#345B5F',{roughness:.28}),well.x,well.y+.525,well.z);
    water.rotation.x=-Math.PI/2;
   }
   if(plan.landmark?.type==='temporary-shelter'){
    const l=plan.landmark,roofY=plan.height(l.x,l.z)+2.55,pole=own(new T.CylinderGeometry(.12,.16,1,8));
    for(const s of plan.solids.filter(s=>s.type==='post')){
     const h=roofY-s.y,post=mesh('shelter-post',pole,timber,s.x,s.y+h/2,s.z);post.scale.y=h;
    }
    const g=own(new T.BufferGeometry());
    g.setAttribute('position',new T.Float32BufferAttribute([
     -1.9,0,-2.05,0,.62,-2.05,1.9,0,-2.05,-1.9,0,2.05,0,.62,2.05,1.9,0,2.05
    ],3));g.setIndex([0,3,1,1,3,4,1,4,2,2,4,5]);g.computeVertexNormals();
    mesh('temporary-canvas',g,mat('#C4AC80',{side:T.DoubleSide}),l.x,roofY,l.z);
   }
  }catch(e){this.dispose();throw e;}
 }
 dispose(){
  if(this.dead)return;this.dead=true;this.root.removeFromParent();
  for(const b of this.instances)b.dispose();for(const g of this.geometries)g.dispose();for(const m of this.materials)m.dispose();
  this.root.clear();this.instances.clear();this.geometries.clear();this.materials.clear();
 }
}

/** Session-local locomotion for a single encounter stage. The scene host
 * supplies normalized input and camera yaw (+Z forward at yaw 0). Only
 * actual swept motion contributes to speed/heading; no save or board
 * operation is performed here. Dispose with the owning stage/context.
 */
export class CaravanStageWalker {
 #plan; #position; #vx=0; #vz=0; #heading=0; #speed=0; #dead=false;
 constructor(plan){
  if(!plan||!plan.spawn||!plan.canStand(plan.spawn.x,plan.spawn.z))throw Error('Invalid caravan walker stage');
  this.#plan=plan;this.#position=Object.freeze({...plan.spawn,y:plan.height(plan.spawn.x,plan.spawn.z)});
 }
 snapshot(){
  return Object.freeze({...this.#position,heading:this.#heading,speed:this.#speed});
 }
 // Immediate stop on pause, focus loss or pointer cancellation. Ordinary
 // neutral analog input uses acceleration-limited deceleration instead.
 stop(){
  this.#vx=0;this.#vz=0;this.#speed=0;
  return this.snapshot();
 }
 dispose(){this.stop();this.#dead=true;}
 advance(axisX,axisZ,cameraYaw,seconds){
  if(this.#dead||![axisX,axisZ,cameraYaw,seconds].every(Number.isFinite)||seconds<0)return null;
  const length=Math.hypot(axisX,axisZ);if(!Number.isFinite(length))return null;
  const elapsed=Math.min(seconds,.1);
  if(elapsed===0)return this.snapshot();
  const norm=Math.max(1,length),c=Math.cos(cameraYaw),s=Math.sin(cameraYaw);
  const tx=4*(axisX/norm*c+axisZ/norm*s),tz=4*(axisZ/norm*c-axisX/norm*s);
  const n=Math.ceil(elapsed*120),dt=elapsed/n;
  let travelled=0;
  for(let i=0;i<n;i++){
   const dx=tx-this.#vx,dz=tz-this.#vz,delta=Math.hypot(dx,dz);
   const limit=(length===0?16:12)*dt;
   const f=delta===0?0:Math.min(1,limit/delta);
   this.#vx+=dx*f;this.#vz+=dz*f;
   const before=this.#position,next=stepCaravanStage(this.#plan,before,this.#vx/4,this.#vz/4,dt);
   // Use achieved, rather than requested, velocity after swept collision.
   if(!next){this.stop();return null;}
   const mx=next.x-before.x,mz=next.z-before.z,moved=Math.hypot(mx,mz);
   this.#position=next;this.#vx=mx/dt;this.#vz=mz/dt;travelled+=moved;
   if(moved>1e-7){
    const target=Math.atan2(mx,mz),angle=target-this.#heading;
    const shortest=Math.atan2(Math.sin(angle),Math.cos(angle));
    this.#heading+=clamp(shortest,-8*dt,8*dt);
    this.#heading=Math.atan2(Math.sin(this.#heading),Math.cos(this.#heading));
   }
  }
  this.#speed=travelled/elapsed;
  return this.snapshot();
 }
}
