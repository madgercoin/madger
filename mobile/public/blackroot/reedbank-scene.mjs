/* Reedbank Kitchen: measured EXT-01-B01 ground floor at +2.4 m. Interior
 * arrival, access scope and optional carry work are explicitly game staging.
 * Shapes fit the original furnishing envelopes; the dormant flood board stays
 * covered. The existing authored Madger rig and every older scene are unchanged. */
import * as T from './vendor/build/three.module.js';
import { RGBELoader } from './vendor/examples/jsm/loaders/RGBELoader.js';
import { mergeGeometries } from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
import { MadgerHero } from './madger-hero.mjs';
import {createNativeWorldReceipt} from './native-world-receipt.mjs';
import { hubFrameSeconds,createSettlementCameraDamping,createSettlementHudCadence,createSettlementControlSync,hubRenderDensity,hubRenderPressure,settlementHeadingChanged,drawSettlementHeading,createSettlementFrameGuard,createSettlementFrameLoop,bindSettlementPointer,bindSettlementWheel,createSettlementGuideCache,createSettlementStationCache,settlementCameraInput,createSettlementKeyboardState,createSettlementStageUpdater,createSettlementGuideMarker,SETTLEMENT_GUIDE_RADIUS } from './hub-layout.mjs';
import {createSettlementPositionCheckpoint} from './hub-layout.mjs';
import { loadLatchfordMaterialMaps as materialMaps } from './latchford-scene.mjs';
import {createTextureLifetime,loadAll,createSettlementMeshLifetime,createSettlementSurfaceLifetime,releaseSettlementAudio} from './settlement-texture-lifetime.mjs';
import { createReedbankLayout,REEDBANK_FLOOR,REEDBANK_ROOMS,REEDBANK_STATIONS,reedbankCarry,reedbankPosition,reedbankObjective,stepReedbank,createReedbankObjectiveGuide,REEDBANK_GUIDE_INTERMEDIATE_GAIN } from './reedbank-layout.mjs';
const ASSET='/blackroot/assets/',GOLD='#ffd37f',CREAM='#f9ecd3',MINT='#b3d9d5',F=REEDBANK_FLOOR;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const el=(tag,style='',text)=>{const e=document.createElement(tag);e.style.cssText=style;if(text)e.textContent=text;return e;};
function button(label,style=''){
 const e=el('button','font:800 13px system-ui;color:'+CREAM+';background:linear-gradient(#416274,#203641);border:1px solid #a1b4b2;border-bottom:3px solid #0b1c23;border-radius:12px;min-height:45px;padding:9px 10px;touch-action:none;-webkit-user-select:none;user-select:none;cursor:pointer;pointer-events:auto;'+style,label);e.type='button';return e;
}
function boxGeometry(w,h,d){
 const g=new T.BoxGeometry(w,h,d),uv=g.attributes.uv,s=[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]];
 for(let i=0;i<uv.count;i++){const [a,b]=s[Math.floor(i/4)];uv.setXY(i,uv.getX(i)*a/2,uv.getY(i)*b/2);}return g;
}
function mesh(parent,geometry,material,x,y,z){const o=new T.Mesh(geometry,material);o.position.set(x,y,z);parent.add(o);return o;}
function box(parent,m,x,y,n,w,h,d){return mesh(parent,boxGeometry(w,h,d),m,x,y,-n);}
/** Preserve exact rigid transforms, UVs and materials while reducing the new
 * interior's small-part submissions. Hidden originals remain scene-owned for
 * source-bound inspection and final disposal; the movable basket stays separate. */
export function batchReedbankRigidParts(group){
 group.updateMatrixWorld(true);const inverse=group.matrixWorld.clone().invert(),groups=new Map();
 for(const child of [...group.children]){
  if(!child.isMesh||!child.visible||child.userData.rigidBatch)continue;
  let geometry=child.geometry.clone().applyMatrix4(inverse.clone().multiply(child.matrixWorld));
  if(geometry.index){const indexed=geometry;geometry=indexed.toNonIndexed();indexed.dispose();}
  const list=groups.get(child.material)??[];list.push(geometry);groups.set(child.material,list);child.visible=false;child.userData.batchedSource=true;
 }
 for(const [material,parts] of groups){const combined=mergeGeometries(parts,false);parts.forEach(g=>g.dispose());if(!combined)throw Error('Reedbank rigid geometry could not combine.');const object=mesh(group,combined,material,0,0,0);object.name=group.name+'-rigid-batch';object.userData.rigidBatch=true;}
}
/** The source defines placement envelopes, not detailed meshes. These authored
 * meshes remain inside them and expose the same solid hulls to the walker. */
export function buildReedbankKitchen(scene,layout,m){
 const upper=[],props=new Map(),markers=[];
 for(const room of layout.rooms){
  const available=REEDBANK_ROOMS.includes(room.name);
  box(scene,available?m.floor:m.closedFloor,room.x+room.w/2,F-.075,room.n+room.d/2,room.w,.15,room.d);
 }
 for(const wall of layout.wallSegments){
  const [x,n,w,d]=wall.box;box(scene,m.plaster,x,F+.36,n,w,.72,d);
  upper.push(box(scene,m.cutaway,x,F+(wall.height+.72)/2,n,w,wall.height-.72,d));
 }
 // Closed leaves occupy measured openings. Their rendered width is never
 // mistaken for a permission to enter occupied guest or unfinished spaces.
 for(const door of layout.closedDoors){const [x,n,w,d]=door.box;const panel=box(scene,m.door,x,F+1.1,n,w,2.2,d);panel.name='closed-'+door.id;}
 for(const door of layout.plan.floors[0].internal_doors){
  const x=-132+door.center_m[0],n=-10+door.center_m[1];
  upper.push(box(scene,m.cutaway,x,F+2.75,n,.25,.9,door.width_m));
 }
 for(const prop of layout.furnishings){
  const [x,n,h]=prop.world_center_m,[, ,w,d]=prop.box,ph=prop.height_m,g=new T.Group();g.name=prop.id;g.position.set(x,h,-n);g.userData.sourceCenter=[...prop.world_center_m];g.userData.placementEnvelope=[prop.width_m,prop.depth_m,ph];scene.add(g);props.set(prop.id,g);
  const part=(mat,px,py,pn,pw,hh,pd)=>box(g,mat,px,py,pn,pw,hh,pd);
  if(prop.id.endsWith('-P04')){
   const bottom=-ph/2,top=bottom+.43;
   part(m.basket,0,bottom+.025,0,w,.05,d);
   for(const sign of [-1,1]){part(m.basket,sign*(w/2-.025),(bottom+top)/2,0,.05,top-bottom,d);part(m.basket,0,(bottom+top)/2,sign*(d/2-.025),w,top-bottom,.05);}
   // Thin inset weave strips read as a basket, not an unmeasured new container.
   for(let row=1;row<5;row++)for(const sign of [-1,1])part(m.weave,0,bottom+row*.075,sign*(d/2-.006),w-.025,.018,.012);
   const handle=mesh(g,new T.TorusGeometry(.225,.018,6,16,Math.PI),m.weave,0,top+.07,0);handle.rotation.z=0;
  }else if(prop.id.endsWith('-P03')){
   // Normal-day storage: no exposed flood line and no enacted Watermark Night.
   part(m.cover,0,0,0,w,ph,d);
  }else if(prop.id.endsWith('-P06')){
   part(m.wood,0,0,0,w,ph,d);for(const sign of [-1,1])part(m.door,sign*w/4,0,-d/2+.015,w/2-.035,ph-.08,.03);
  }else if(prop.id.endsWith('-P02')){
   const stand=.55;part(m.wood,0,-ph/2+stand/2,0,w,stand,d);
   mesh(g,new T.CylinderGeometry(.28,.17,.18,16,1,true),m.clay,0,-ph/2+stand+.09,0);
   const rim=mesh(g,new T.TorusGeometry(.28,.024,6,16),m.clay,0,-ph/2+stand+.18,0);rim.rotation.x=Math.PI/2;
   for(const [px,pn] of [[-.1,0],[.1,.03],[0,-.1]])mesh(g,new T.CylinderGeometry(.055,.055,.018,12),m.token,px,-ph/2+stand+.1,-pn);
  }else{
   const top=.12,cart=prop.id.endsWith('-P07'),covered=prop.id.endsWith('-P08');
   part(covered?m.cover:m.wood,0,ph/2-top/2,0,w,top,d);
   for(const sx of [-1,1])for(const sn of [-1,1])part(m.wood,sx*(w/2-.12),-top/2,sn*(d/2-.12),.16,ph-top,.16);
   if(cart){part(m.wood,0,-ph/2+.2,0,w-.08,.08,d-.08);for(const sx of [-1,1])for(const sn of [-1,1]){const wheel=mesh(g,new T.CylinderGeometry(.09,.09,.08,12),m.iron,sx*(w/2-.1),-ph/2+.09,-sn*(d/2-.1));wheel.rotation.z=Math.PI/2;}}
  }batchReedbankRigidParts(g);
 }
 batchReedbankRigidParts(scene);
 for(const station of REEDBANK_STATIONS){
  const prop=layout.furnishings.find(p=>p.id===station.prop),height=F+(prop?.height_m??0)+.48;
  const ring=new T.Mesh(new T.TorusGeometry(.4,.025,6,24),m.marker.clone());ring.rotation.x=Math.PI/2;ring.position.set(station.at[0],F+.025,-station.at[1]);scene.add(ring);
  const notice=new T.Mesh(new T.OctahedronGeometry(.15),m.marker.clone());notice.position.set(station.at[0],height,-station.at[1]);scene.add(notice);markers.push({id:station.id,ring,notice,height});
 }
 // One movable object represents P04 in both states; there is no duplicate
 // home basket or invisible home collider while it is carried.
 return {upper,props,markers,basket:props.get('INT-EXT-01-B01-P04')};
}
export function updateReedbankBasket(kitchen,state,stage){
 const carry=reedbankCarry(stage),basket=kitchen.basket,home=basket.userData.sourceCenter;
 if(carry){basket.position.set(state.x-Math.sin(state.heading)*.22,F+.87,-state.n-Math.cos(state.heading)*.22);basket.rotation.y=state.heading;}
 else{basket.position.set(home[0],home[2],-home[1]);basket.rotation.y=0;}
 basket.userData.carrying=carry;
}
/**
 * The entry camera is outside the kitchen. Its sightline to the face clears
 * the closed south door but its sightline to the paws passes through it.
 * Work in measured world coordinates, from the *current* player towards the
 * damped eye. All these blockers stand on the floor. Testing the lower ray
 * up to the blocker's top therefore also covers the higher body rays.
 *
 * The horizontal silhouette contracts towards the eye. Intersect the finite
 * swept interval with both axes, excluding objects entirely behind the player.
 * A narrow exit margin prevents flicker when a jamb grazes a shoulder.
 */
function reedbankForeground(part,x,z,dx,dy,dz){
 const {min,max}=part.bounds;
 // Use the furthest projected corner, not the nearest point. A door
 // parallel to the view may still cover one shoulder beside a jamb.
 const nearX=dx>0?max.x:min.x,nearZ=dz>0?max.z:min.z;
 if((nearX-x)*dx+(nearZ-z)*dz<=0)return false;
 const pad=part.faded ? .085 : 0;
 let lo=0,hi=Math.min(1,(max.y-F+pad)/dy);
 for(let axis=0;axis<2;axis++){
  const center=axis?z:x,delta=axis?dz:dx,r=.69+pad;
  const left=(axis?min.z:min.x)-center-r;
  const right=(axis?max.z:max.x)-center+r;
  // At t, the interval is center + t*delta ± (1-t)*r.
  const a=delta-r,b=delta+r;
  if(a>0)lo=Math.max(lo,left/a);else if(a<0)hi=Math.min(hi,left/a);else if(left>0)return false;
  if(b>0)hi=Math.min(hi,right/b);else if(b<0)lo=Math.max(lo,right/b);else if(right<0)return false;
  if(lo>hi)return false;
 }
 return true;
}

/** Partition only the two merged opaque architectural batches. Each source
 * range is drawn once, either normally or with the existing upper-wall
 * cutaway. Positions, normals and UVs remain immutable. The tiny index lists
 * stay allocated across frames and upload only when the partition changes.
 * The scene still owns all render resources and all original hidden meshes.
 */
export function createReedbankCutaway(scene,kitchen,m,ownMaterial){
 scene.updateMatrixWorld(true);
 // Retain the original surface maps, tint, roughness and side while fading.
 // Register every shared variant immediately, even if it is never displayed.
 // A doorway must not turn into plaster and a basket must not lose its weave.
 const ghosts=new Map();
 const ghostFor=material=>{
  if(!ghosts.has(material)){
   const ghost=material.clone();ghost.name=material.name+'-cutaway';
   ghost.transparent=true;ghost.opacity=Math.min(material.opacity,m.cutaway.opacity);ghost.depthWrite=false;
   ownMaterial(ghost);ghosts.set(material,ghost);
  }
  return ghosts.get(material);
 };
 const entry=object=>({bounds:new T.Box3().setFromObject(object,true),faded:false});
 const architecture=[m.door,m.plaster].map(material=>{
  const mesh=scene.children.find(o=>o.userData.rigidBatch&&o.material===material);
  const sources=scene.children.filter(o=>o.userData.batchedSource&&o.material===material);
  let start=0;
  const ranges=sources.map(o=>{
   const count=o.geometry.index?.count??o.geometry.attributes.position.count;
   const part={...entry(o),start,count};start+=count;return part;
  });
  if(!mesh||!start||start>65535||mesh.geometry.index||mesh.geometry.attributes.position.count!==start)throw Error('Reedbank cutaway source mismatch.');
  const g=mesh.geometry;
  const index=new T.BufferAttribute(new Uint16Array(start),1).setUsage(T.DynamicDrawUsage);
  for(let i=0;i<start;i++)index.array[i]=i;
  g.setIndex(index);g.addGroup(0,start,0);g.addGroup(start,0,1);
  mesh.material=[material,ghostFor(material)];
  return {index,groups:g.groups,ranges};
 });
 // Furniture already has separate rigid batches per furnishing. Retain all
 // parts and the original material for each. The basket moves with Madger
 // during a carry, so its home footprint must not influence those frames.
 const props=Array.from(kitchen.props.values(),object=>({
  ...entry(object),object,parts:object.children.filter(o=>o.userData.rigidBatch).map(mesh=>({mesh,material:mesh.material,ghost:ghostFor(mesh.material)}))
 }));
 function update(camera,state){
  const eye=camera?.position,x=state?.x,z=-state?.n;
  if(!eye||!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(eye.x)||!Number.isFinite(eye.y)||!Number.isFinite(eye.z)||eye.y<=F)return false;
  const dx=eye.x-x,dy=eye.y-F,dz=eye.z-z;
  let changed=false;
  for(const {index,groups,ranges} of architecture){
   let dirty=false;
   for(const part of ranges){
    const faded=reedbankForeground(part,x,z,dx,dy,dz);
    if(faded!==part.faded){part.faded=faded;dirty=true;}
   }
   if(!dirty)continue;
   let front=0,back=index.count;
   for(const part of ranges){
    if(part.faded)back-=part.count;
    const at=part.faded?back:front;
    for(let i=0;i<part.count;i++)index.array[at+i]=part.start+i;
    if(!part.faded)front+=part.count;
   }
   groups[0].count=front;groups[1].start=front;groups[1].count=index.count-front;
   index.needsUpdate=true;changed=true;
  }
  for(const prop of props){
   const faded=!prop.object.userData.carrying&&reedbankForeground(prop,x,z,dx,dy,dz);
   if(faded===prop.faded)continue;
   prop.faded=faded;changed=true;
   for(const {mesh,material,ghost} of prop.parts)mesh.material=faded?ghost:material;
  }
  return changed;
 }
 return update;
}
/** Cutaway setup has already captured the source bounds and index ranges.
 * Retire only invisible rigid-batch inputs from the live scene graph; they
 * remain owned until teardown, while the visible batches and moving basket
 * retain their original geometry, materials and transforms. Three updates
 * world matrices even for invisible children, so removing these redundant
 * nodes eliminates their recurring traversal without changing a draw. */
export function retireReedbankBatchSources(scene,own){
 const retired=[];
 scene.traverse(o=>{if(o.isMesh&&o.visible===false&&o.userData.batchedSource===true)retired.push(o);});
 for(const object of retired){own(object);object.removeFromParent();}
 return retired.length;
}
/** Bake local transforms only after the measured cutaway has captured its
 * bounds and redundant source parts have been retired. The kitchen root
 * never moves. Keeping its local matrix fixed avoids forcing every descendant
 * to rebuild its world matrix each frame. The basket group, animated notice
 * markers, hero and any subsequently mounted objects retain live transforms;
 * rigid basket children still inherit their moving parent's world matrix. */
export function prepareReedbankStaticTransforms(scene,kitchen){
 scene.updateMatrixWorld(true);
 scene.matrixAutoUpdate=false;
 for(const object of scene.children){
  if(object.userData.rigidBatch===true)object.matrixAutoUpdate=false;
 }
 for(const object of kitchen.props.values()){
  if(object!==kitchen.basket)object.matrixAutoUpdate=false;
  for(const part of object.children)if(part.userData.rigidBatch===true)part.matrixAutoUpdate=false;
 }
 for(const {ring} of kitchen.markers)ring.matrixAutoUpdate=false;
}
/** The measured floor plan is static except for the basket while carried.
 * Retain one opaque, same-resolution backing canvas per mounted Kitchen.
 * The live route, actor and heading are still drawn on every map refresh. */
export function createReedbankMapPainter(layout,makeCanvas=()=>document.createElement('canvas')){
 let base=null,baseContext=null,cachedCarry=null;
 return (canvas,state,stage,guide)=>{
  const g=canvas.getContext('2d');if(!g)return;const w=canvas.width,h=canvas.height,k=Math.min((w-20)/24,(h-30)/20),p=(x,n)=>[w/2+(x+120)*k,h/2-n*k],carried=Boolean(reedbankCarry(stage));
  if(!base){base=makeCanvas();baseContext=base.getContext('2d');}
  if(!baseContext||base.width!==w||base.height!==h||cachedCarry!==carried){
   if(baseContext){base.width=w;base.height=h;}
   const background=baseContext||g;
   background.fillStyle='#102c38';background.fillRect(0,0,w,h);
   for(const room of layout.rooms){background.fillStyle=REEDBANK_ROOMS.includes(room.name)?'#b7a17b':'#3d4a4c';background.fillRect(...p(room.x,room.n+room.d),room.w*k,room.d*k);}
   background.fillStyle='#e4dfc8';for(const {box:[x,n,bw,bd]} of layout.wallSegments)background.fillRect(...p(x-bw/2,n+bd/2),Math.max(1,bw*k),Math.max(1,bd*k));
   background.fillStyle='#557b80';for(const {box:[x,n,bw,bd]} of layout.closedDoors)background.fillRect(...p(x-bw/2,n+bd/2),Math.max(2,bw*k),Math.max(2,bd*k));
   background.fillStyle='#68523e';for(const prop of layout.furnishings){if(prop.id.endsWith('-P04')&&carried)continue;const [x,n,bw,bd]=prop.box;background.fillRect(...p(x-bw/2,n+bd/2),Math.max(1,bw*k),Math.max(1,bd*k));}
   cachedCarry=carried;
  }
  if(baseContext)g.drawImage(base,0,0);
  if(guide){g.strokeStyle=GOLD;g.lineWidth=3;g.lineJoin='round';g.beginPath();guide.points.forEach(([x,n],i)=>i?g.lineTo(...p(x,n)):g.moveTo(...p(x,n)));g.stroke();g.lineWidth=1;g.fillStyle=GOLD;g.beginPath();g.arc(...p(...guide.points.at(-1)),7,0,Math.PI*2);g.fill();}g.fillStyle=CREAM;g.beginPath();g.arc(...p(state.x,state.n),4,0,Math.PI*2);g.fill();g.strokeStyle='#102c38';g.stroke();drawSettlementHeading(g,p(state.x,state.n),state.heading);g.fillStyle=CREAM;g.font='bold 13px system-ui';g.fillText('N ↑',5,14);g.font='11px system-ui';g.fillText('GROUND FLOOR · +2.4 m',5,h-6);
 };
}
export async function mountReedbank(host,options,signal){
 if(signal.aborted)throw Error('Reedbank loading cancelled');
 const response=await fetch('/blackroot/canon/reedbank-kitchen-3.1.json',{signal});if(!response.ok)throw Error('The bundled Reedbank Kitchen plan is unavailable.');const layout=createReedbankLayout(await response.json());if(signal.aborted)throw Error('Reedbank loading cancelled');
 layout.setStage(options.progress?.stage??0);const objectiveGuide=createSettlementGuideCache(createReedbankObjectiveGuide(layout));
 const senseStation=createSettlementStationCache(layout.nearestStation);
 const scene=new T.Scene();scene.background=new T.Color('#b4c6d0');scene.fog=new T.FogExp2('#b4c6d0',.005);
 let renderer=null,root=null;
 const state=layout.spawnAt(options.progress?.position),camera=new T.PerspectiveCamera(58,1,.08,80),textures=createTextureLifetime(),meshResources=createSettlementMeshLifetime(textures),keys=createSettlementKeyboardState();let hero=null,dead=false,frameLoop=null,pageHidden=false,resize=null;
 const sessionId='reedbank-kitchen-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
 const nativeReceipt=createNativeWorldReceipt('MADGER_OFFLINE_SETTLEMENT_FRAME',(marker,body)=>console.info(marker,body));
 let stage=options.progress?.stage??0,active=false,orbit=0,pitch=5.2,zoom=6.2,joy={x:0,n:0},dragX=0,dragY=0,sprint=false,last=0,saveAt=0,lastRoom=layout.roomAt(state.x,state.n),lastMap=null,timing=[],density=1.5,rendered=0,lastInteract=-100,lastStep=0;
 const audio={step:null,pickup:null,ambience:null};
 const play=a=>{if(a)try{a.currentTime=0;void a.play().catch(()=>{});}catch{}};
 const wake=()=>{if(audio.ambience?.paused)void audio.ambience.play().catch(()=>{});};
 const checkpointPosition=createSettlementPositionCheckpoint(reedbankPosition(state),options.onPosition,0.06,2);
 const save=(force=false)=>{checkpointPosition(reedbankPosition(state),force);};
 const lifetime=createSettlementSurfaceLifetime({
  retire:()=>{dead=true;active=false;},checkpoint:()=>save(true),
  beforeListeners:[()=>frameLoop?.dispose(),()=>resize?.disconnect()],
  afterListeners:[
   ()=>releaseSettlementAudio(audio),
   ()=>{const owned=hero;hero=null;owned?.dispose();},
   ()=>meshResources.add(scene),()=>meshResources.dispose(),
   ()=>renderer?.dispose(),()=>renderer?.forceContextLoss(),()=>root?.remove(),
   ()=>{if(window.madgerSettlementDiagnostics?.sessionId===sessionId)delete window.madgerSettlementDiagnostics;}
  ]
 });
 const {listen,dispose}=lifetime;
 try{
  listen(signal,'abort',()=>dispose(),{once:true});
  if(signal.aborted)throw Error('Reedbank loading cancelled');
  renderer=new T.WebGLRenderer({antialias:false,alpha:false,powerPreference:'high-performance'});renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
  root=el('div','position:absolute;inset:0;overflow:hidden;background:#18323b;touch-action:none;font-family:system-ui;color:'+CREAM);renderer.domElement.style.cssText='position:absolute;inset:0;width:100%;height:100%;touch-action:none;';renderer.domElement.setAttribute('aria-label','3D Reedbank Kitchen');root.append(renderer.domElement);host.append(root);
  if(options.sound){audio.step=new Audio(ASSET+'audio/step.wav');audio.step.volume=.23;audio.pickup=new Audio(ASSET+'audio/pickup.wav');audio.pickup.volume=.33;audio.ambience=new Audio(ASSET+'audio/ambience.wav');audio.ambience.volume=.12;audio.ambience.loop=true;}
  const hemi=new T.HemisphereLight('#d3e6ef','#79644c',2),sun=new T.DirectionalLight('#ffe1a7',2.6);sun.position.set(-110,70,40);scene.add(hemi,sun);
  for(const [x,n] of [[-129,-8],[-111,-4]]){const warm=new T.PointLight('#ffca83',8,8,2);warm.position.set(x,F+2.8,-n);scene.add(warm);}
  const loader=new T.TextureLoader(),aniso=Math.min(8,renderer.capabilities.getMaxAnisotropy()),[stone,wood]=await loadAll(['aerial_grass_rock','bark_brown_02'].map(n=>materialMaps(loader,n,textures,aniso)));if(dead){textures.dispose();throw Error('Reedbank loading cancelled');}
  const std=p=>{const material=new T.MeshStandardMaterial(p);meshResources.addMaterial(material);return material;},m={plaster:std({...stone,color:'#eee4cd',roughness:.95,normalScale:new T.Vector2(.1,.1)}),cutaway:std({...stone,color:'#e9dfc6',roughness:.95,normalScale:new T.Vector2(.1,.1),transparent:true,opacity:.12,depthWrite:false}),wood:std({...wood,color:'#79634a',roughness:.9}),floor:std({...wood,color:'#b4a07e',roughness:.95,normalScale:new T.Vector2(.25,.25)}),closedFloor:std({color:'#47545a',roughness:1}),door:std({...wood,color:'#4c6870',roughness:.9}),cover:std({color:'#b7b7a0',roughness:1}),basket:std({...wood,color:'#b89564',roughness:.95}),weave:std({color:'#685237',roughness:1}),clay:std({color:'#b3753b',roughness:.8,side:T.DoubleSide}),token:std({color:'#a9362d',roughness:.75}),iron:std({color:'#3b4444',roughness:.7,metalness:.25}),marker:std({color:GOLD,emissive:'#cfa24b',emissiveIntensity:.45,roughness:.4})};
  const kitchen=buildReedbankKitchen(scene,layout,m);
  const updateCutaway=createReedbankCutaway(scene,kitchen,m,meshResources.addMaterial);
  retireReedbankBatchSources(scene,meshResources.add);
  prepareReedbankStaticTransforms(scene,kitchen);
  try{const hdr=await new RGBELoader().loadAsync(ASSET+'sunrise.hdr');if(dead){hdr.dispose();throw Error('Reedbank loading cancelled');}hdr.mapping=T.EquirectangularReflectionMapping;scene.environment=hdr;scene.environmentIntensity=.35;textures.add(hdr);}catch(e){if(dead)throw e;console.warn('MADGER_REEDBANK_HDR_FALLBACK',String(e));}
  hero=new MadgerHero(scene,()=>0,null,()=>0);
  const top=el('div','position:absolute;top:12px;left:12px;right:12px;display:flex;flex-direction:column;gap:8px;pointer-events:none;'),header=el('div','display:flex;align-items:flex-start;gap:8px;'),title=el('div','flex:1;min-width:0;padding:10px;border:1px solid #829b9c;border-radius:11px;background:#142e39ed;box-shadow:0 3px 14px #0005;');
  const quest=el('div','font-size:13px;line-height:1.35;font-weight:800;margin-top:4px;',reedbankObjective(stage).text);quest.setAttribute('aria-label','Reedbank carry objective');quest.dataset.stage=String(stage);
  const location=el('div','font-size:11px;color:'+MINT+';margin-top:5px;','Passage/stairs · +2.4 m'),progress=el('div','font-size:10px;color:'+GOLD+';margin-top:4px;');location.setAttribute('aria-label','Reedbank walking guidance');title.append(el('div','font-size:10px;font-weight:900;letter-spacing:1.6px;color:'+GOLD,'MADGER / REEDBANK KITCHEN'),quest,location,progress);
  const minimap=el('canvas','width:122px;height:110px;flex:none;border:1px solid #829b9c;border-radius:9px;box-shadow:0 3px 12px #0005;');minimap.width=244;minimap.height=220;minimap.setAttribute('aria-label','Reedbank Kitchen ground-floor minimap');header.append(title,minimap);top.append(header);
  const drawMap=createReedbankMapPainter(layout);
  const initialRoom=layout.roomAt(state.x,state.n),initialGuidance=(stage>0?'Welcome back. ':'Reedbank reached. ')+initialRoom+' · raised ground floor +2.4 m. '+reedbankObjective(stage).text+'. This visit begins inside; guest rooms, the upper floor and exterior access are outside this scene.';
  const msg=el('div','padding:9px 11px;border-radius:11px;background:#122d39eb;border:1px solid #789797;font-size:12px;line-height:1.4;',initialGuidance);msg.setAttribute('role','status');top.append(msg);root.append(top);
  const joystick=el('div','position:absolute;left:16px;bottom:25px;width:126px;height:126px;border-radius:50%;border:2px solid #d4bc7b99;background:#102a369e;box-shadow:inset 0 0 20px #0009;touch-action:none;pointer-events:auto;');joystick.setAttribute('aria-label','360 degree movement joystick');joystick.setAttribute('role','group');const knob=el('div','position:absolute;left:40px;top:40px;width:42px;height:42px;border-radius:50%;background:linear-gradient(#c2d2c1,#617f85);border:2px solid #e4d9a2;box-shadow:0 4px 10px #0008;pointer-events:none;');joystick.append(knob);root.append(joystick);
  let guidance=null;const projectGuide=createSettlementGuideMarker(joystick,location,REEDBANK_GUIDE_INTERMEDIATE_GAIN);
  const updateGuideProjection=()=>projectGuide(guidance,camera.position,look,orbit,sprint||keys.has('shift'));
  const actions=el('div','position:absolute;right:14px;bottom:25px;display:flex;flex-direction:column;gap:8px;width:145px;pointer-events:none;'),interact=button('INTERACT','min-height:55px;background:linear-gradient(#ffe3a0,#c7953e);color:#16291d;'),run=button('SPRINT'),exit=button('LEAVE KITCHEN');interact.disabled=true;run.setAttribute('aria-pressed','false');actions.append(interact,run,exit);root.append(actions);for(const action of [interact,run,exit])listen(action,'contextmenu',e=>e.preventDefault());
  root.append(el('div','position:absolute;bottom:5px;left:12px;right:12px;text-align:center;font-size:10px;color:#d5e1dd;pointer-events:none;',window.matchMedia('(pointer:coarse)').matches?'Stick to move · Drag to look · Pinch to zoom':'WASD / arrows · E interact · Shift sprint'));
  // Objective, counter, distance and map must describe the same stage even
  // between the regular movement HUD refreshes after a contextual action.
  const refreshHud=station=>{
   const room=layout.roomAt(state.x,state.n),objective=reedbankObjective(stage),pose=reedbankPosition(state),guide=objectiveGuide(pose,stage).route;
   if(quest.textContent!==objective.text)quest.textContent=objective.text;if(quest.dataset.stage!==String(stage))quest.dataset.stage=String(stage);
   const where=room+' · +2.4 m · '+(stage===5?'Free exploration':guide?Math.ceil(guide.distance)+' m walking to task':'Find a clear public path');
   guidance={route:guide,pose,ready:Boolean(guide&&station?.id===guide.station&&guide.points.length===1),base:where};updateGuideProjection();
   const carry=reedbankCarry(stage),counter=(stage===5?'KITCHEN CARRY COMPLETE':'OPTIONAL CARRY '+stage+' / 5')+(carry?' · BASKET '+(carry==='prepared'?'PREPARED':'IN HAND'):'');if(progress.textContent!==counter)progress.textContent=counter;
   syncControls(station);const label=station?'Interact with '+station.name:'Interact with a nearby furnishing';if(interact.getAttribute('aria-label')!==label)interact.setAttribute('aria-label',label);const opacity=station?'1':'0.45';if(interact.style.opacity!==opacity)interact.style.opacity=opacity;const action=station?.id==='basket'&&(stage===1||stage===3)?(stage===1?'PICK UP':'RETURN BASKET'):station?'READ / USE':'INTERACT';if(interact.textContent!==action)interact.textContent=action;
   if(!lastMap||lastMap.stage!==stage||lastMap.room!==room||lastMap.w!==minimap.width||lastMap.h!==minimap.height||settlementHeadingChanged(lastMap.heading,state.heading)||Math.hypot(state.x-lastMap.x,state.n-lastMap.n)>.035){drawMap(minimap,state,stage,guide);lastMap={stage,room,x:state.x,n:state.n,heading:state.heading,w:minimap.width,h:minimap.height};}
  };
  const updateHud=createSettlementHudCadence(refreshHud,updateGuideProjection);
  const doInteract=()=>{try{if(pointerBlocked())return;const station=layout.nearestStation(state);if(!station||!active||state.clock-lastInteract<.25)return;lastInteract=state.clock;const reply=options.onInteract(station.id,reedbankPosition(state));if(!reply)return;stage=reply.stage??stage;layout.setStage(stage);updateHud(performance.now(),senseStation(state,layout.getStage()),true);msg.textContent=reply.message;play(audio.pickup);if(reply.open){save(true);options.onExit(reply.open);}}catch(error){frameGuard.fail(error);}};
  const updateJoy=e=>{const r=joystick.getBoundingClientRect(),dx=(e.clientX-r.left-r.width/2)/SETTLEMENT_GUIDE_RADIUS,dy=(e.clientY-r.top-r.height/2)/SETTLEMENT_GUIDE_RADIUS,mag=Math.max(1,Math.hypot(dx,dy));joy={x:dx/mag,n:-dy/mag};knob.style.transform='translate('+joy.x*42+'px,'+(-joy.n*42)+'px)';};
  const pointerBlocked=()=>dead||!active||document.hidden||Boolean(options.isSaveBlocked?.());
  const syncControls=createSettlementControlSync(interact,run,exit,pointerBlocked);
  const clearJoy=bindSettlementPointer(listen,joystick,{blocked:pointerBlocked,start:e=>{updateJoy(e);wake();},move:updateJoy,end:()=>{joy={x:0,n:0};knob.style.transform='';}});
  const endDrag=bindSettlementPointer(listen,renderer.domElement,{blocked:pointerBlocked,start:e=>{dragX=e.clientX;dragY=e.clientY;wake();},move:e=>{orbit-=(e.clientX-dragX)*.007;pitch=clamp(pitch+(e.clientY-dragY)*.025,4.2,7.5);dragX=e.clientX;dragY=e.clientY;},pinch:(()=>{let baseline=zoom;return (factor,begin)=>{if(begin)baseline=zoom;zoom=clamp(baseline*factor,5.2,9);};})()});
  bindSettlementWheel(listen,renderer.domElement,{blocked:()=>pointerBlocked()||endDrag.isPinching(),adjust:delta=>{zoom=clamp(zoom+delta,5.2,9);}});
  listen(window,'keydown',e=>keys.press(e,pointerBlocked,doInteract,wake));listen(window,'keyup',e=>keys.release(e),true);listen(window,'focusin',e=>keys.focus(e),true);listen(interact,'click',doInteract);listen(run,'click',()=>{if(pointerBlocked())return;sprint=!sprint;run.setAttribute('aria-pressed',String(sprint));run.textContent=sprint?'WALK':'SPRINT';wake();});listen(exit,'click',()=>{if(pointerBlocked())return;save(true);options.onExit('close');});
  // Assets can finish after a native suspend/resume or visibility change.
  active=!document.hidden&&window.__madgerNativeActive!==false;
  const setActive=value=>{if(dead||active===value)return;active=value;last=0;timing=[];state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();syncControls();frameLoop?.setActive(active);if(!active){save(true);audio.ambience?.pause();}};let nativeActive=window.__madgerNativeActive!==false,focused=true;
  // Independent lifecycle gates: duplicate foreground hints must neither
  // restart suspended movement nor discard held input in a live frame.
  const syncActivity=()=>setActive(nativeActive&&focused&&!pageHidden&&!document.hidden);
  // Lifecycle event callbacks share the same fail-closed recovery as a draw.
  const guardedActivity=()=>frameGuard.wrap(syncActivity)();
  listen(window,'blur',()=>{focused=false;guardedActivity();});listen(window,'focus',()=>{focused=true;guardedActivity();});listen(document,'visibilitychange',guardedActivity);listen(window,'madger-native-lifecycle',e=>{nativeActive=Boolean(e.detail?.active);guardedActivity();});listen(window,'pagehide',()=>{pageHidden=true;guardedActivity();});listen(window,'pageshow',()=>{pageHidden=false;guardedActivity();});
  const frameGuard=createSettlementFrameGuard({isDead:()=>dead,pause:()=>{active=false;},checkpoint:()=>save(true),onError:message=>options.onError('Reedbank graphics interrupted. '+message),dispose});
  lifetime.setEventErrorHandler(frameGuard.fail);
  listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();frameGuard.fail('WebGL context lost.');});
  const viewSize=new T.Vector2(),size=()=>{if(dead)return;const w=Math.max(2,host.clientWidth),h=Math.max(2,host.clientHeight),ratio=Math.min(window.devicePixelRatio||1,density,Math.sqrt(1450000/(w*h)));renderer.getSize(viewSize);if(viewSize.x!==w||viewSize.y!==h||renderer.getPixelRatio()!==ratio)renderer.setDrawingBufferSize(w,h,ratio);if(camera.aspect!==w/h){camera.aspect=w/h;camera.updateProjectionMatrix();}};resize=new ResizeObserver(frameGuard.wrap(size));resize.observe(host);size();
  const cameraDamping=createSettlementCameraDamping();
 const look=new T.Vector3(state.x,F+1.3,-state.n),desired=new T.Vector3(),target=new T.Vector3();camera.position.set(state.x,F+pitch,-state.n+zoom);updateHud(performance.now(),senseStation(state,layout.getStage()),true);
  const updateObjectiveMarkers=createSettlementStageUpdater(stage=>{const selected=stage<5?reedbankObjective(stage).station:null;for(const marker of kitchen.markers){const chosen=marker.id===selected;marker.ring.material.color.set(chosen?GOLD:'#7ba5aa');marker.notice.material.color.set(chosen?GOLD:'#7ba5aa');marker.notice.scale.setScalar(chosen?1.15:.72);}});
  const tick=frameGuard.wrap(now=>{
   if(dead||!active)return;if(document.hidden){syncActivity();return;}const raw=last?now-last:0,dt=hubFrameSeconds(raw);last=now;if(options.isSaveBlocked?.()){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();last=0;syncControls();return;}if(raw>1500){state.vx=0;state.vn=0;keys.clear();clearJoy();endDrag();}
   const pressure=hubRenderPressure(timing,raw);if(pressure!==null){const next=hubRenderDensity(density,pressure,renderer.getPixelRatio());if(next!==density){density=next;size();}}
   const ix=joy.x+(keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0),yn=joy.n+(keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0),before=state.distance;
   if(dt>0)stepReedbank(state,settlementCameraInput(ix,yn,sprint||keys.has('shift'),camera.position,look,orbit),dt,layout);
   const moving=state.distance-before>.0008,velocity=Math.hypot(state.vx,state.vn),room=layout.roomAt(state.x,state.n);
   hero.update({id:'reedbank',board:'overgrown',route:'main',mode:moving?'running':'ready',distance:state.distance,x:0,vx:0,y:0,speed:velocity,slide:0,slideAge:0,time:state.clock,hubGaitDelta:dt,hubGaitSpeed:dt>0?Math.max(0,state.distance-before)/dt:0},state.clock,options.calm,true);hero.root.position.set(state.x,F-.125,-state.n);hero.root.rotation.y=state.heading;hero.shadow.position.set(state.x,F+.025,-state.n);
   updateReedbankBasket(kitchen,state,stage);
   updateObjectiveMarkers(stage);if(!options.calm){const spin=state.clock*.8,bob=.07*Math.sin(state.clock*2);for(const marker of kitchen.markers){marker.notice.rotation.y=spin;marker.notice.position.y=marker.height+bob;}}
   const f=cameraDamping(dt);desired.set(state.x+Math.sin(orbit)*zoom,F+pitch,-state.n+Math.cos(orbit)*zoom);target.set(state.x+state.vx*.12,F+1.3,-state.n-state.vn*.12);camera.position.lerp(desired,f);look.lerp(target,f);camera.lookAt(look);
   updateCutaway(camera,state);
   if(moving&&state.distance-lastStep>1.4){lastStep=state.distance;play(audio.step);}renderer.render(scene,camera);rendered++;const renderedAt=Date.now();
   const station=senseStation(state,layout.getStage());updateHud(now,station);syncControls(station);
   const snapshot={sessionId,mode:'settlement',place:'reedbank',space:'kitchen',room,floor:0,active:active&&!document.hidden&&window.__madgerNativeActive!==false,position:reedbankPosition(state),velocity:[state.vx,state.vn],input:[ix,yn],distance:state.distance,stage,carrying:reedbankCarry(stage),station:station?.id??null,renderedFrames:rendered,frameMs:raw,footprints:1,measuredDoors:8,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles};
   window.madgerSettlementDiagnostics={...snapshot,heading:state.heading,frameAt:performance.now(),simulationSeconds:dt,pixelRatio:renderer.getPixelRatio()};
   if(window.MadgerNative)nativeReceipt(now,renderedAt,Date.now(),snapshot,moving||Math.hypot(ix,yn)>.01);
   if(room!==lastRoom){lastRoom=room;save(true);}if(now-saveAt>8000){saveAt=now;save();}
  });
  frameLoop=createSettlementFrameLoop(tick,requestAnimationFrame.bind(window),cancelAnimationFrame.bind(window),frameGuard.fail);frameLoop.setActive(active);return {dispose:()=>dispose(true),snapshot:()=>reedbankPosition(state)};
 }catch(e){try{dispose();}catch{/* Preserve the original startup failure. */}throw e;}
}
window.madgerMountReedbank=mountReedbank;
