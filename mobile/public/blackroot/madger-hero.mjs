/* MADGER articulated game mesh. Reference authority is the user-supplied
 * MADGER_Approved_Likeness.png. This is a modeled candidate, not an approved
 * production likeness. Identity acceptance requires actual rendered review.
 * No portrait, pose-card crop, billboard or generated substitute is rendered.
 */
import * as T from './vendor/build/three.module.js';
import { locomotionPose } from './locomotion.mjs';
import {mergeGeometries} from './vendor/examples/jsm/utils/BufferGeometryUtils.js';
const BLACK='#101110',TAN='#e8bc84',PALE='#f3d8ad';
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
const hash=n=>{const v=Math.sin(n*127.1+7.3)*43758.5453;return v-Math.floor(v);};
const dark=new T.Color(BLACK),tan=new T.Color(TAN);

// Short, offset strands, not the previous full-surface diagonal corduroy bands.
function furTexture(){
 const size=256,pixels=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const row=Math.floor(y/12),col=Math.floor((x+row*2.3)/5);
  const u=((x+row*2.3)%5+5)%5,v=y%12;
  const strand=Math.max(0,1-Math.abs(u-2.1-.3*Math.sin(v*.3))/1.3)*Math.sin(v/12*Math.PI);
  const tone=196+strand*36+(hash(col*91+row*17)-.5)*24+(hash(x+y*size)-.5)*13;
  const i=(x+y*size)*4;pixels[i]=pixels[i+1]=pixels[i+2]=tone;pixels[i+3]=255;
 }
 const map=new T.DataTexture(pixels,size,size,T.RGBAFormat);
 map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;
 map.anisotropy=4;map.needsUpdate=true;return map;
}

/** Coat marks are part of the volumetric skin and fur, not floating plates. */
export function creamCoatAt(x,y,z,zone){
 const a=Math.abs(x),jag=.012*Math.sin(y*93)+.007*Math.sin(y*159);
 if(zone==='head'){
  if(y>.38&&a<.12+jag)return true;
  if(z>=.015)return a<.066+.055*clamp((y+.5)/1)+jag;
  const crown=y>-.105&&a<.034+.125*clamp((y+.105)/.6)+jag;
  const brow=a>.10&&a<.54&&y>.035&&Math.abs(y-(.265-.86*Math.abs(a-.29)))<.043+jag*.4;
  const cheek=y<-.105&&a>.12&&z<.07;
  return crown||brow||cheek||y<-.32;
 }
 if(zone==='body'){
  if(z>.02)return y>-.50&&a<.063+jag;
  return z<-.10&&a<.33&&Math.abs(y-(.16+.65*a))<.024+jag*.35;
 }
 return zone==='cream';
}

function mesh(parent,name,geometry,material){
 let object;
 try{
  object=new T.Mesh(geometry,material);object.name=name;
  object.castShadow=true;object.receiveShadow=true;parent.add(object);return object;
 }catch(error){
  // If insertion failed before ownership reached the rig, retire the orphan.
  // An inserted object is instead owned by the constructor's rollback.
  if(object?.parent!==parent){try{geometry.dispose();}catch{}}
  throw error;
 }
}
function sphere(parent,name,at,scale,material,seg=28,rings=18){
 const object=mesh(parent,name,new T.SphereGeometry(1,seg,rings),material);
 object.position.set(...at);object.scale.set(...scale);return object;
}

// Skin plus thousands of very short directional fur wedges share one material
// batch. The tapered tips break the silhouette without alpha planes/overdraw.
function coat(parent,name,at,radii,material,zone='dark',density=450,shape=null){
 const segments=density>=1500?36:density>=800?32:density>=400?26:20;
 const rings=density>=1500?24:density>=800?22:density>=400?18:14;
 const base=new T.SphereGeometry(1,segments,rings),position=base.attributes.position;
 const colors=[],coatLocal=[];
 const region={dark:0,head:1,body:2,cream:3}[zone]??0;
 const sample=(n)=>{
  let x=n.x*radii[0],y=n.y*radii[1],z=n.z*radii[2];
  if(shape==='head'){
   const cheek=1+.12*Math.exp(-(((y+.14)/.22)**2))*(z<.05?1:.3);
   x*=cheek;z+=.025*Math.max(0,-n.y);
  }
  const color=creamCoatAt(x,y,z,zone)?tan:dark;
  return {point:new T.Vector3(x+at[0],y+at[1],z+at[2]),local:[x,y,z],color};
 };
 for(let i=0;i<position.count;i++){
  const q=sample(new T.Vector3().fromBufferAttribute(position,i));
  position.setXYZ(i,...q.point.toArray());colors.push(q.color.r,q.color.g,q.color.b);coatLocal.push(...q.local);
 }
 base.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 base.setAttribute('coatLocal',new T.Float32BufferAttribute(coatLocal,3));
 base.setAttribute('coatRegion',new T.Float32BufferAttribute(new Array(position.count).fill(region),1));
 base.computeVertexNormals();
 mesh(parent,name,base,material);
 const p=[],n=[],uv=[],c=[],local=[];
 for(let i=0;i<density;i++){
  const y=1-2*(i+.5)/density,a=i*2.39996323,r=Math.sqrt(1-y*y);
  const normal=new T.Vector3(Math.cos(a)*r,y,Math.sin(a)*r);
  const q=sample(normal),unit=new T.Vector3(normal.x/radii[0],normal.y/radii[1],normal.z/radii[2]).normalize();
  const down=new T.Vector3(.10*Math.sin(i*2.7),-1,.10).addScaledVector(unit,unit.y).normalize();
  const across=new T.Vector3().crossVectors(unit,down).normalize();
  const length=.026+.017*hash(i*19),width=.005+.004*hash(i*31),point=q.point;
  const left=point.clone().addScaledVector(across,-width).addScaledVector(unit,.003);
  const right=point.clone().addScaledVector(across,width).addScaledVector(unit,.003);
  const ridge=point.clone().addScaledVector(down,length*.45).addScaledVector(unit,.006);
  const tip=point.clone().addScaledVector(down,length).addScaledVector(unit,.006);
  for(const triangle of [[left,right,ridge],[left,ridge,tip],[ridge,right,tip]]){
   for(const v of [triangle[0],triangle[2],triangle[1]]){p.push(v.x,v.y,v.z);n.push(unit.x,unit.y,unit.z);uv.push(.5+v.x*2,v.y*2);c.push(q.color.r,q.color.g,q.color.b);local.push(...q.local);}
  }
 }
 const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(p,3));
 geometry.setAttribute('normal',new T.Float32BufferAttribute(n,3));geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 geometry.setAttribute('color',new T.Float32BufferAttribute(c,3));
 geometry.setAttribute('coatLocal',new T.Float32BufferAttribute(local,3));
 geometry.setAttribute('coatRegion',new T.Float32BufferAttribute(new Array(p.length/3).fill(region),1));
 mesh(parent,name+'-directional-fur',geometry,material);
}
// Markings are evaluated on the actual curved skin, instead of interpolating
// tan vertex colors across large triangles into disconnected cream blocks.
function coatMaterial(fur){
 const material=new T.MeshStandardMaterial({map:fur,bumpMap:fur,bumpScale:.012,roughness:.96,side:T.DoubleSide});
 material.onBeforeCompile=shader=>{
  shader.vertexShader='attribute vec3 coatLocal; attribute float coatRegion; varying vec3 vCoatLocal; varying float vCoatRegion;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvCoatLocal=coatLocal;vCoatRegion=coatRegion;');
  shader.fragmentShader='varying vec3 vCoatLocal; varying float vCoatRegion;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float x=vCoatLocal.x,y=vCoatLocal.y,z=vCoatLocal.z,a=abs(x);
   float jag=.006*sin(y*93.0)+.003*sin(y*159.0);
   float aa=max(fwidth(a)+fwidth(y),.0015),mark=-1.0;
   if(vCoatRegion>2.5){mark=1.0;}
   else if(vCoatRegion>1.5){
    if(z>.02)mark=min(y+.50,.063+jag-a);
    else if(z<-.10)mark=min(.33-a,.024+jag*.35-abs(y-(.16+.65*a)));
   }else if(vCoatRegion>.5){
    if(z>=.015)mark=.066+.055*clamp(y+.5,0.0,1.0)+jag-a;
    else{
     float crown=min(y+.105,.034+.125*clamp((y+.105)/.6,0.0,1.0)+jag-a);
     float cheek=min(-.105-y,a-.12);
     mark=max(max(crown,cheek),-.32-y);
    }
    mark=max(mark,min(y-.38,.12+jag-a));
   }
   float cream=smoothstep(-aa,aa,mark);
   diffuseColor.rgb*=mix(vec3(${dark.r},${dark.g},${dark.b}),vec3(${tan.r},${tan.g},${tan.b}),cream);
  `);
 };
 material.customProgramCacheKey=()=> 'madger-continuous-coat-v1';return material;
}

function tube(parent,name,points,radius,material,radial=8){
 return mesh(parent,name,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),18,radius,radial,false),material);
}
function claw(parent,name,at,width=.028,length=.13){
 const g=new T.ConeGeometry(width,length,9),p=g.attributes.position;
 for(let i=0;i<p.count;i++){const t=(p.getY(i)+length*.5)/length;p.setZ(i,p.getZ(i)-t*t*.025);}
 g.computeVertexNormals();const object=mesh(parent,name,g,parent.userData.clawMaterial);
 object.position.set(...at);object.rotation.x=-2.1;return object;
}
function armGeometry(side){
 // Spend four of the old 24 tube segments on a rounded shoulder and two
 // closed ends. Both caps stay in the original 960-triangle arm batch.
 const sides=20,rings=20,p=[],uv=[],indices=[];
 function ring(x,y,z,r,t){
  const start=p.length/3;
  for(let k=0;k<=sides;k++){
   const a=k/sides*Math.PI*2;p.push(x+Math.cos(a)*r,y,z+Math.sin(a)*r);uv.push(k/sides,t);
  }
  return start;
 }
 function join(upper,lower){
  for(let k=0;k<sides;k++){
   const a=upper+k,b=lower+k;indices.push(a,a+1,b,a+1,b+1,b);
  }
 }
 let wrist;
 for(let j=0;j<=rings;j++){
  const t=j/rings,r=(.145+.043*Math.sin(t*Math.PI))*(.75+.25*Math.sin(Math.PI*clamp(t,.02,.98)));
  const x=side*(.085*Math.sin(t*Math.PI*.7)),y=-t*.67,z=-.04-.09*t*t;
  const current=ring(x,y,z,r,t);
  if(j)join(wrist,current);
  wrist=current;
 }
 let top=0;
 for(let j=1;j<=3;j++){
  const a=j*Math.PI/8,h=Math.sin(a);
  const upper=ring(-side*.04*h,.108*h,-.04,p[0]*Math.cos(a),-.16*h);
  join(upper,top);top=upper;
 }
 const pole=p.length/3;
 p.push(-side*.04,.108,-.04,side*.085*Math.sin(Math.PI*.7),-.67,-.13);uv.push(.5,-.16,.5,1.04);
 for(let k=0;k<sides;k++)indices.push(pole,top+k+1,top+k,pole+1,wrist+k,wrist+k+1);
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;
}
function tailGeometry(){
 const rings=80,sides=36,p=[],uv=[],indices=[];
 for(let j=0;j<=rings;j++){
  const t=j/rings,bulb=Math.pow(Math.max(.0001,Math.sin(Math.PI*t)),.72);
  for(let i=0;i<=sides;i++){
   const a=i/sides*Math.PI*2,edge=1+.025*Math.sin(j*3.1+i*2.1);
   p.push(Math.cos(a)*(.008+.33*bulb)*edge,.03+t*.73, .03+t*.77+Math.sin(a)*(.015+.21*bulb)*edge);
   uv.push(i/sides,t);
   if(j<rings&&i<sides){const k=j*(sides+1)+i;indices.push(k,k+sides+1,k+1,k+1,k+sides+1,k+sides+2);}
  }
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();return g;
}
function tailMaterial(fur){
 const material=new T.MeshStandardMaterial({color:'#ffffff',roughness:.97,bumpMap:fur,bumpScale:.018,side:T.DoubleSide});
 material.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 vTailPattern;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvTailPattern=uv;');
  shader.fragmentShader='varying vec2 vTailPattern;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   float lateral=cos(vTailPattern.x*6.2831853);
   float zig=abs(fract(lateral*3.2+vTailPattern.y*.7)-.5)*.13;
   float band=vTailPattern.y*3.45-abs(lateral)*.86+zig;
   float edge=fract(band);
   float aa=max(fwidth(band),.003);
   float cream=smoothstep(.06-aa,.06+aa,edge)*(1.0-smoothstep(.51-aa,.51+aa,edge));
   diffuseColor.rgb*=mix(vec3(.006,.0065,.006),vec3(.806,.503,.238),cream);
  `);
 };
 material.customProgramCacheKey=()=> 'madger-tail-sharp-chevron-v2';return material;
}

export function sampleFootGait(distance,phase=0){
 const period=2.8,stance=.32,p=((distance/period+phase)%1+1)%1,reach=period*stance*.5;
 if(p<stance)return {z:-reach+p*period,lift:0,contact:true};
 const swing=(p-stance)/(1-stance);return {z:reach-2*reach*smooth(swing),lift:.18*Math.sin(swing*Math.PI),contact:false};
}
// Settlement-only blend from actual distance travelled, not commanded input.
// Transit poses keep their existing deterministic gait and contact semantics.
export function settlementGaitBlend(previous,speed,dt){
 const weight=Number.isFinite(previous)?clamp(previous):0;
 if(!Number.isFinite(dt)||dt<=0)return weight;
 const target=smooth((Number.isFinite(speed)?Math.max(0,speed):0)/.9);
 const next=target+(weight-target)*Math.exp(-Math.min(dt,.25)*(target>weight?14:18));
 return Math.abs(next-target)<.001?target:next;
}
// The merged rig previously expanded every indexed source into independent
// triangle corners. Restore exact sharing before blink morphs are built.
// Compare raw float bits for EVERY attribute, including coat shader data:
// no tolerance welding, normal averaging, UV seam loss or triangle reordering.
function indexRigidCorners(geometry){
 const attributes=Object.entries(geometry.attributes);
 const count=geometry.attributes.position.count;
 if(geometry.index||geometry.groups.length||geometry.drawRange.start!==0||geometry.drawRange.count!==Infinity||
    Object.keys(geometry.morphAttributes).length||attributes.some(([,a])=>a.isInterleavedBufferAttribute||a.isInstancedBufferAttribute||
      !(a.array instanceof Float32Array)||a.normalized||a.count!==count))return;
 const streams=attributes.map(([name,a])=>({name,a,bits:new Uint32Array(a.array.buffer,a.array.byteOffset,a.array.length)}));
 // Numeric open addressing avoids allocating a decimal string for every
 // corner. A hash only selects the starting slot: all raw bits must match
 // before sharing, including signed zero, NaN payloads and UV/coat seams.
 if(!count||count>0x10000000)return;
 let capacity=1;while(capacity<count*2)capacity*=2;
 const slots=new Uint32Array(capacity),mask=capacity-1;
 const first=[],indices=new Uint32Array(count);
 let stride=0;for(const {a} of streams)stride+=a.itemSize*4;
 for(let i=0;i<count;i++){
  let h=2166136261;
  for(const {a,bits} of streams){
   const offset=i*a.itemSize;
   for(let c=0;c<a.itemSize;c++)h=Math.imul(h^bits[offset+c],16777619);
  }
  h=Math.imul(h^(h>>>16),0x85ebca6b);h=Math.imul(h^(h>>>13),0xc2b2ae35);
  let slot=(h^(h>>>16))&mask;
  while(slots[slot]){
   const source=first[slots[slot]-1];let equal=true;
   for(const {a,bits} of streams){
    const left=i*a.itemSize,right=source*a.itemSize;
    for(let c=0;c<a.itemSize;c++)if(bits[left+c]!==bits[right+c]){equal=false;break;}
    if(!equal)break;
   }
   if(equal)break;
   slot=(slot+1)&mask;
  }
  if(!slots[slot]){first.push(i);slots[slot]=first.length;}
  indices[i]=slots[slot]-1;
 }
 const Index=first.length<=65535?Uint16Array:Uint32Array;
 if(first.length*stride+count*Index.BYTES_PER_ELEMENT>=count*stride)return;
 // Preserve exact bit patterns and the original attribute metadata. Stage all
 // replacement arrays before publishing them to the not-yet-attached mesh.
 const compact=streams.map(({name,a,bits})=>{
  const array=new Float32Array(first.length*a.itemSize),out=new Uint32Array(array.buffer);
  for(let i=0;i<first.length;i++)for(let c=0;c<a.itemSize;c++)out[i*a.itemSize+c]=bits[first[i]*a.itemSize+c];
  const attribute=new T.BufferAttribute(array,a.itemSize,a.normalized).setUsage(a.usage);
  attribute.name=a.name;attribute.gpuType=a.gpuType;
  return [name,attribute];
 });
 const index=new T.BufferAttribute(new Index(indices),1);
 for(const [name,a] of compact)geometry.setAttribute(name,a);
 geometry.setIndex(index);
}
export function batchRigidParts(group){
 group.updateMatrixWorld(true);const inverse=group.matrixWorld.clone().invert(),byMaterial=new Map();
 const temporary=new Set(),combinedGeometries=new Set(),batches=[],sources=[];
 let failed=false,failure;
 const attempt=operation=>{try{operation();}catch(error){if(!failed){failed=true;failure=error;}}};
 // Keep the original meshes visible until every batch has been attached and
 // its staging geometry retired. Ownership is explicit even if add throws
 // after inserting a child or a disposal listener interrupts cleanup.
 attempt(()=>{
  for(const child of group.children){
   if(!child.isMesh||!child.visible||child.userData.rigidBatch)continue;
   let geometry=child.geometry.clone();temporary.add(geometry);
   geometry.applyMatrix4(inverse.clone().multiply(child.matrixWorld));
   if(geometry.index){geometry=geometry.toNonIndexed();temporary.add(geometry);}
   const list=byMaterial.get(child.material)||[];list.push(geometry);byMaterial.set(child.material,list);
   sources.push(child);
  }
  for(const [material,parts] of byMaterial){
   const combined=mergeGeometries(parts,false);
   if(!combined)throw new Error('Incompatible rigid hero geometry');
   combinedGeometries.add(combined);
   indexRigidCorners(combined);
   const object=new T.Mesh(combined,material);batches.push(object);
   object.name=group.name+'-rigid-batch';object.castShadow=true;object.receiveShadow=true;object.userData.rigidBatch=true;
   group.add(object);
  }
 });
 for(const g of temporary)attempt(()=>g.dispose());
 if(failed){
  for(const object of batches)attempt(()=>group.remove(object));
  for(const g of combinedGeometries)attempt(()=>g.dispose());
  throw failure;
 }
 for(const child of sources){child.visible=false;child.userData.batchedSource=true;}
}

// Keep the eyelid motion inside the three existing eye material batches.
// All coordinates are in head space after the rigid merge. The fang also
// uses enamel, but sits below the eyes and must never move with them.
function blinkTargets(head,mats){
 const targets=[];
 for(const mesh of head.children){
  if(!mesh.userData.rigidBatch||![mats.eyeWhite,mats.iris,mats.pupil].includes(mesh.material))continue;
  const closed=mesh.geometry.attributes.position.clone();
  for(let i=0;i<closed.count;i++){
   if(closed.getY(i)<-.21)continue;
   const x=closed.getX(i);
   closed.setXYZ(i,x,-.038+.084*(Math.abs(x)-.22),-.314);
  }
  closed.name='blink';
  mesh.geometry.morphAttributes.position=[closed];
  mesh.updateMorphTargets();targets.push(mesh);
 }
 return targets;
}

export class MadgerHero {
 constructor(scene,pathX,_unusedApprovedPortrait=null,pathHeight=()=>0){
  this.scene=scene;this.pathX=pathX;this.pathHeight=pathHeight;
  this.mats={};
  try{
  const fur=this.fur=furTexture();
  this.mats.fur=new T.MeshStandardMaterial({color:'#242421',map:fur,bumpMap:fur,bumpScale:.018,roughness:.94});
  this.mats.coat=coatMaterial(fur);
  this.mats.cream=new T.MeshStandardMaterial({color:TAN,map:fur,bumpMap:fur,bumpScale:.012,roughness:.95});
  this.mats.pale=new T.MeshStandardMaterial({color:PALE,roughness:.6});
  this.mats.black=new T.MeshStandardMaterial({color:BLACK,roughness:.74});
  this.mats.eyeWhite=new T.MeshPhysicalMaterial({color:'#fff8e9',roughness:.21,clearcoat:.35});
  this.mats.iris=new T.MeshPhysicalMaterial({color:'#c88a25',roughness:.24,clearcoat:.65});
  this.mats.pupil=new T.MeshPhysicalMaterial({color:'#070a08',roughness:.15,clearcoat:1});
  this.mats.nose=new T.MeshPhysicalMaterial({color:'#0b0e0c',roughness:.22,clearcoat:.8});
  this.mats.tail=tailMaterial(fur);
  this.root=new T.Group();this.root.name='MADGER_AUTHORED_3D_RIG';
  this.root.userData.reference='MADGER_Approved_Likeness.png';this.root.userData.visualApproval='pending';
  this.body=new T.Group();this.body.name='compact-furred-body';this.root.add(this.body);
  coat(this.body,'continuous-spine-and-chest-coat',[0,-.02,.015],[.43,.57,.35],this.mats.coat,'body',1100);
  this.head=new T.Group();this.head.name='modeled-badger-face';this.head.position.set(0,.79,-.055);this.body.add(this.head);
  coat(this.head,'sculpted-cranium-and-crown',[0,0,0],[.59,.50,.39],this.mats.coat,'head',1600,'head');
  // Exactly two ears; each has a black back, warm fur rim and recessed cavity.
  for(const side of [-1,1]){
   const name=side<0?'left':'right';
   coat(this.head,name+'-ear-rim',[side*.49,.355,.015],[.16,.178,.10],this.mats.coat,'cream',180);
   const cavity=sphere(this.head,name+'-ear-cavity',[side*.49,.354,-.071],[.111,.132,.044],this.mats.black,24,16);cavity.rotation.z=-side*.14;
   // Broad angled cheek ruff provides the characteristic pointed side profile.
   coat(this.head,name+'-cheek-ruff',[side*.39,-.19,-.25],[.225,.135,.13],this.mats.coat,'cream',450);
   for(let j=0;j<3;j++){
    const tuft=mesh(this.head,name+'-cheek-point-'+j,new T.ConeGeometry(.048,.125,5),this.mats.cream);
    tuft.position.set(side*(.575+j*.017),-.12-j*.065,-.23+j*.021);
    tuft.rotation.z=-side*(Math.PI*.53+j*.12);tuft.rotation.x=.15;
   }
   const eye=sphere(this.head,name+'-eye-mask',[side*.252,.008,-.365],[.205,.178,.095],this.mats.black,30,22);
   eye.rotation.z=-side*.18;
   const white=sphere(this.head,name+'-sclera',[side*.247,-.014,-.432],[.159,.134,.061],this.mats.eyeWhite,32,22);
   white.rotation.z=-side*.21;
   sphere(this.head,name+'-amber-iris',[side*.225,-.028,-.488],[.100,.105,.038],this.mats.iris,30,20);
   sphere(this.head,name+'-pupil',[side*.221,-.024,-.521],[.062,.076,.023],this.mats.pupil,24,18);
   sphere(this.head,name+'-catchlight',[side*.221-.027,.017,-.542],[.021,.023,.012],this.mats.eyeWhite,14,10);
   // Upper lids make the eyes intent rather than circular surprised buttons.
   tube(this.head,name+'-upper-lid',[[side*.10,.045,-.444],[side*.20,.092,-.473],[side*.32,.124,-.440],[side*.408,.09,-.366]],.027,this.mats.black);
   tube(this.head,name+'-raised-cream-brow',[[side*.094,.092,-.385],[side*.22,.167,-.410],[side*.34,.205,-.36],[side*.47,.16,-.265]],.033,this.mats.cream);
  }
  coat(this.head,'projecting-short-muzzle',[0,-.255,-.455],[.285,.105,.205],this.mats.coat,'cream',550);
  sphere(this.head,'lower-lip',[0,-.331,-.513],[.217,.044,.124],this.mats.cream,28,16);
  tube(this.head,'confident-smile',[[-.20,-.291,-.579],[-.12,-.322,-.611],[0,-.329,-.623],[.12,-.318,-.611],[.20,-.282,-.579]],.006,this.mats.black);
  const nose=sphere(this.head,'projecting-triangular-nose',[0,-.188,-.671],[.115,.075,.083],this.mats.nose,32,22);
  const np=nose.geometry.attributes.position;
  for(let i=0;i<np.count;i++)np.setX(i,np.getX(i)*(.65+.35*(np.getY(i)+1)*.5));nose.geometry.computeVertexNormals();
  tube(this.head,'nose-to-smile',[[0,-.25,-.681],[0,-.286,-.651],[0,-.321,-.624]],.005,this.mats.black);
  // Pose card, front smirk. The nose faces -Z, so the viewer's right is
  // local -X. Seat a single small fang in the smile, tapering to the lower
  // lip. Keep it in head space so the muzzle occludes it as the hero turns.
  const fang=mesh(this.head,'smirk-fang',new T.LatheGeometry([
   new T.Vector2(0,-.049),new T.Vector2(.005,-.045),
   new T.Vector2(.016,-.017),new T.Vector2(.017,0),
   new T.Vector2(.010,.005),new T.Vector2(0,.006)
  ],12),this.mats.eyeWhite);
  fang.scale.z=.67;fang.position.set(-.153,-.310,-.605);
  fang.rotation.z=-.09;
  this.arms=[];this.legs=[];this.knees=[];this.feet=[];this.clawCount={hands:[5,5],feet:[5,5]};
  for(const side of [-1,1]){
   const arm=new T.Group();arm.name=(side<0?'left':'right')+'-continuous-arm';arm.position.set(side*.385,.34,-.015);this.body.add(arm);
   mesh(arm,'continuous-shoulder-to-wrist',armGeometry(side),this.mats.fur);
   coat(arm,'furred-paw',[side*.07,-.617,-.13],[.175,.14,.155],this.mats.coat,'dark',180);
   arm.userData.clawMaterial=this.mats.pale;
   for(let i=0;i<5;i++)claw(arm,'hand-claw-'+i,[side*.07+(i-2)*.062,-.659,-.254],.026,.12);
   this.arms.push(arm);
   const leg=new T.Group();leg.name=(side<0?'left':'right')+'-leg';leg.position.set(side*.275,-.33,.045);this.body.add(leg);
   coat(leg,'furred-thigh',[0,-.15,0],[.206,.254,.197],this.mats.coat,'dark',270);
   const knee=new T.Group();knee.name='articulated-knee';knee.position.y=-.34;leg.add(knee);
   coat(knee,'furred-shin',[0,-.16,0],[.176,.238,.167],this.mats.coat,'dark',220);
   const foot=new T.Group();foot.name='planted-five-claw-foot';foot.position.y=-.34;knee.add(foot);
   coat(foot,'broad-badger-paw',[0,0,-.105],[.223,.125,.272],this.mats.coat,'dark',190);
   foot.userData.clawMaterial=this.mats.pale;
   for(let i=0;i<5;i++)claw(foot,'foot-claw-'+i,[(i-2)*.080,.007,-.337],.028,.135);
   this.knees.push(knee);this.feet.push(foot);this.legs.push(leg);
  }
  this.tail=new T.Group();this.tail.name='bushy-chevron-tail';this.tail.position.set(0,-.43,.28);this.body.add(this.tail);
  mesh(this.tail,'3d-chevron-tail-mesh',tailGeometry(),this.mats.tail);
  for(const group of [this.head,...this.arms,...this.feet,...this.knees,...this.legs,this.tail,this.body])batchRigidParts(group);
  this.eyes=blinkTargets(this.head,this.mats);
  this.meshCount=0;this.renderMeshCount=0;this.triangles=0;
  this.root.traverse(o=>{if(o.isMesh){this.meshCount++;if(o.visible){this.renderMeshCount++;this.triangles+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3;}}});
  this.shadowGeometry=new T.CircleGeometry(.72,32);
  this.shadowMaterial=new T.MeshBasicMaterial({color:BLACK,transparent:true,opacity:.25,depthWrite:false,side:T.DoubleSide});
  this.shadow=new T.Mesh(this.shadowGeometry,this.shadowMaterial);
  this.shadow.name='ground-contact-shadow';this.shadow.rotation.x=-Math.PI/2;
  // Publish the completed rig and its shadow together, never a partial hero.
  scene.add(this.root);scene.add(this.shadow);
  }catch(error){
   try{this.dispose();}catch{}
   throw error;
  }
 }

  update(run,time,calm=false,deferWorldMatrices=false) {
    const active=run?.board==='overgrown';
    this.root.visible=active;this.shadow.visible=active;
    if(!active)return;
    const t=Number.isFinite(time)?time:0;
    const distance=Number.isFinite(run.distance)?run.distance:0;
    const laneX=Number.isFinite(run.x)?run.x:0;
    const bx=laneX+this.pathX(run,distance);
    const floor=this.pathHeight(run,distance)-.33;
    const y=Math.max(0,Number.isFinite(run.y)?run.y:0);
    const support=Math.max(0,run.groundHeight||0),airHeight=Math.max(0,y-support);
    const finished=['won','lost'].includes(run.mode);
    if(finished&&this.finishedAt===undefined)this.finishedAt=t;
    if(!finished)this.finishedAt=undefined;
    const emergence=finished?1-smooth((t-this.finishedAt)/.24):1;
    const burrow=run.slide>0?smooth((run.slideAge||0)/.10)*smooth(run.slide/.16)*(1-smooth(airHeight/.18))*emergence:0;
    const walking=run.mode==='running'&&distance>0;
    const lobby=run.mode==='ready';
    const settlement=(run.id==='hub'||run.id==='latchford'||run.id==='reedbank'||run.id==='millmere')&&Number.isFinite(run.hubGaitDelta);
    if(settlement)this.hubGaitWeight=settlementGaitBlend(this.hubGaitWeight,run.hubGaitSpeed,run.hubGaitDelta);
    else this.hubGaitWeight=undefined;
    const weight=settlement?this.hubGaitWeight:Number(walking);
    const idleWeight=settlement?1-weight:Number(lobby);
    const stride=distance/2.8*Math.PI*2;
    const grounded=airHeight<.04;
    const bob=grounded&&!burrow?.025*Math.sin(stride*2)*weight:0;
    this.root.position.set(bx,floor+y-burrow*2.15,0);
    this.motion=locomotionPose(this.motion,run,t,this.pathX);
    const turn=this.motion.yaw,lean=this.motion.lean;
    this.root.rotation.y=lobby?Math.PI+(calm?0:.09*Math.sin(t*.65)):turn;
    this.root.rotation.z=0;
    this.body.position.y=.94+bob;
    this.body.rotation.x=burrow*(-.47)+(!burrow?.045*weight:0);
    this.body.scale.set(1,1-.17*burrow,1+.06*burrow);
    // A quiet inhale lifts the shoulders before the chin. Leave the feet,
    // root and gait untouched while the player pauses to look around.
    const resting=calm||!grounded||burrow?0:idleWeight;
    const breath=resting*Math.sin(t*1.82);
    const look=resting*Math.sin(t*.64)*smooth((Math.sin(t*1.28-.9)+.2)*1.4);
    this.head.position.y=.79+.012*breath;
    this.head.rotation.x=-.16*burrow+.018*resting*Math.sin(t*1.82-.4)-.025*(1-idleWeight);
    this.head.rotation.y=(!lobby&&run.mode==='chamber'?.13*Math.sin(t):turn*.22*weight);
    this.head.rotation.y+=.13*look;
    this.head.rotation.z=!burrow?lean*.65*weight+.04*look:0;
    // Fast close and slower release. A fixed irregular cadence keeps a
    // paused frame stable and avoids mutating gameplay or its random seed.
    const phase=t%10.8;
    const blinkAge=phase>=9.27?phase-9.27:phase>=5.13?phase-5.13:phase-1.85;
    const blink=calm||burrow||finished?0:smooth(blinkAge/.076)*smooth((.19-blinkAge)/.094);
    for(const eye of this.eyes)eye.morphTargetInfluences[0]=blink;
    this.tail.rotation.x=-.05+.09*Math.sin(stride)*(.2+(!calm?.8*weight:0))-.18*burrow;
    this.tail.rotation.y=-.58-turn*.56+(calm?0:.07*Math.sin(t*2.3));
    this.tail.rotation.z=.32+.05*(Math.sin(stride)*weight+(calm?0:Math.sin(t*1.9))*(1-weight));
    const contacts=[];
    for(let i=0;i<2;i++){
      const gait=sampleFootGait(distance,i*.5),phase=stride+i*Math.PI;
      const air=smooth(airHeight/.26);
      const lift=gait.lift*weight*(1-air)+.17*air;
      const z=gait.z*weight*(1-air)+(i===0?-.20:.16)*air;
      // Two-bone IK: each planted paw remains horizontal at the trail surface,
      // rather than orbiting the hip with a rigid pendulum leg.
      const targetY=.125+lift-(this.body.position.y-.33);
      const d=clamp(Math.hypot(targetY,z),.08,.675),bend=Math.acos(clamp(d/.68,-1,1));
      const hip=Math.atan2(-z,-targetY)+bend;
      this.legs[i].rotation.x=hip-this.body.rotation.x;
      this.knees[i].rotation.x=-2*bend;
      this.feet[i].rotation.x=-(hip-2*bend);
      this.arms[i].position.y=.34+.009*breath;
      this.arms[i].rotation.x=-.50*Math.sin(phase)*(1-burrow)*weight-.08*(1-weight);
      this.arms[i].rotation.x+=burrow*(-.8+.28*Math.sin(t*17+i*Math.PI));
      this.arms[i].rotation.z=(i===0?1:-1)*(.08*burrow-.018*breath)+lean*(1-burrow)*weight;
      contacts.push(walking&&weight===1&&grounded&&gait.contact&&!burrow);
    }
    const hurt=run.lastHurt!==undefined&&run.time!==undefined
      &&run.time-run.lastHurt>=0&&run.time-run.lastHurt<.34;
    this.mats.fur.emissive.set(hurt?'#802c27':'#000000');
    this.mats.fur.emissiveIntensity=hurt?.42:0;
    this.shadow.position.set(bx,floor+support+.018,0);
    const shadowScale=clamp(1-airHeight*.15,.55,1)*(1-burrow*.3);
    this.shadow.scale.set(shadowScale,shadowScale,1);
    this.shadow.material.opacity=.25*(1-.8*burrow);
    // Settlement renderers set the final world-space root after posing. They
    // can defer the hierarchy update to the renderer's scene update, before
    // culling and drawing. All other callers retain eager world matrices.
    if(!deferWorldMatrices)this.root.updateMatrixWorld(true);
    this.lastPose={route:run.route,phase:run.mode,
      burrowing:burrow>.05,jumping:airHeight>.08,position:[bx,this.root.position.y,0],
      triangleCount:Math.round(this.triangles),meshCount:this.meshCount,
      rearCreamBlaze:true,
      continuousSpineBlaze:true,
      footContacts:contacts,renderMeshCount:this.renderMeshCount,heading:turn,lean,
      patternedTail:this.root.getObjectByName('3d-chevron-tail-mesh')!==undefined,
      faceTechnique:'modeled-3d',faceProjection:false,likenessStatus:'pending-visual-review',
      eyes:'amber',clawsPerPaw:5};
  }

  dispose() {
    if(this.disposed)return;
    this.disposed=true;
    const geometries=new Set(),materials=new Set(),textures=new Set(this.fur?[this.fur]:[]);
    for(const m of Object.values(this.mats)){
      materials.add(m);
      if(m.map)textures.add(m.map);
      if(m.bumpMap)textures.add(m.bumpMap);
      if(m.alphaMap)textures.add(m.alphaMap);
    }
    this.root?.traverse(o=>{if(o.isMesh){geometries.add(o.geometry);materials.add(o.material);}});
    if(this.shadowGeometry)geometries.add(this.shadowGeometry);
    if(this.shadowMaterial)materials.add(this.shadowMaterial);
    if(this.shadow){geometries.add(this.shadow.geometry);materials.add(this.shadow.material);}
    // Shared fur resources and rigid-part batches belong to this hero.
    // Detach each node independently and attempt every owned disposal even
    // if a listener throws. Preserve the first failure for surface recovery.
    let failed=false,failure;
    const attempt=operation=>{try{operation();}catch(error){if(!failed){failed=true;failure=error;}}};
    if(this.root)attempt(()=>this.scene.remove(this.root));
    if(this.shadow)attempt(()=>this.scene.remove(this.shadow));
    for(const g of geometries)attempt(()=>g.dispose());
    for(const m of materials)attempt(()=>m.dispose());
    for(const t of textures)attempt(()=>t.dispose());
    if(failed)throw failure;
  }
}
