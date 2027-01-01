import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gabledRoofPlan,roofTileTexture,cottageWindowTexture,burrowJoineryTexture,burrowLimePlasterTexture,raisedDeckPlan,retainingWallTexture,sculptCliffGeometry,createBurrowTerrainField,burrowTerrainHeightSampler,levelRoadRibbon,levelRoadCaps,buildingShellPlan,hearthShellPlan} from '../public/blackroot/burrow-architecture.mjs';
import {CANON,PUBLIC_COURTS,waterAt,groundAt} from '../public/blackroot/hub-layout.mjs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {mergeGeometries} from '../public/blackroot/vendor/examples/jsm/utils/BufferGeometryUtils.js';
test('roof has unchanged shell bounds, hard face seams, two material batches and outward triangles',()=>{
 for(const [w,d,r] of [[20,13,2.3],[24,19,2.5],[8,5,2.4]]){
  const p=gabledRoofPlan(w,d,r),v=Array.from({length:p.positions.length/3},(_,i)=>p.positions.slice(i*3,i*3+3));
  assert.equal(v.length,14);assert.equal(p.uv.length,28);assert.equal(p.indices.length,18);
  assert.deepEqual(p.groups,[{start:0,count:12,materialIndex:0},{start:12,count:6,materialIndex:1}]);
  for(const [axis,min,max] of [[0,-w/2,w/2],[1,0,r],[2,-d/2,d/2]]){
   assert.equal(Math.min(...v.map(q=>q[axis])),min);assert.equal(Math.max(...v.map(q=>q[axis])),max);
  }
  for(let i=0;i<18;i+=3){
   const [a,b,c]=p.indices.slice(i,i+3).map(k=>v[k]),u=b.map((x,j)=>x-a[j]),z=c.map((x,j)=>x-a[j]);
   const n=[u[1]*z[2]-u[2]*z[1],u[2]*z[0]-u[0]*z[2],u[0]*z[1]-u[1]*z[0]];
   if(i<12)assert(n[1]>0);else if(i===12)assert(n[2]<0);else assert(n[2]>0);
  }
  assert.equal(p.uv[2],d/3);assert.equal(p.uv[5],Math.hypot(w/2,r)/3);
 }
 for(const dims of [[0,1,1],[1,NaN,1],[1,1,-1]])assert.throws(()=>gabledRoofPlan(...dims),RangeError);
});
test('original repeat tile has independent colour and relief, opaque texels, stagger and visible depth',()=>{
 const {size,albedo,relief}=roofTileTexture();assert.equal(size,256);assert.equal(albedo.length,size*size*4);assert.equal(relief.length,albedo.length);
 assert.deepEqual(roofTileTexture().albedo,albedo);assert.notDeepEqual(albedo,relief);
 const at=(x,y)=>relief[(y*size+x)*4];
 assert(at(16,16)>at(0,16)+50);assert(at(0,48)>at(16,48)+50);
 for(let i=0;i<albedo.length;i+=4){
  assert.equal(albedo[i+3],255);assert.equal(relief[i+3],255);assert(albedo[i]>=albedo[i+1]&&albedo[i+1]>=albedo[i+2]);
  assert.equal(relief[i],relief[i+1]);assert.equal(relief[i],relief[i+2]);
 }
});
test('raised deck exactly matches measured strip, has outward faces and only adds geometry below the walk surface',()=>{
 const geometries=[];
 for(const [i,r] of CANON.routes.entries()){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b];if(Math.max(a[2],b[2])<=1)continue;
  const offset=.045+i*.0004,depth=.42,p=raisedDeckPlan(a,b,r.width,offset,depth);
  assert.equal(p.positions.length,60);assert.equal(p.indices.length,30);assert.equal(p.uv.length,40);
  const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn),x=-dn/len*r.width/2,z=-dx/len*r.width/2;
  const top=[[a[0]+x,a[2]+offset,-a[1]+z],[a[0]-x,a[2]+offset,-a[1]-z],[b[0]+x,b[2]+offset,-b[1]+z],[b[0]-x,b[2]+offset,-b[1]-z]];
  const points=Array.from({length:20},(_,j)=>p.positions.slice(j*3,j*3+3));
  for(const point of points)assert(top.some(t=>point[0]===t[0]&&point[2]===t[2]&&(point[1]===t[1]||point[1]===t[1]-depth)));
  for(const t of top)assert(points.some(p=>p.every((v,j)=>v===t[j])));
  const outward=[[x,0,z],[-x,0,-z],[-dx,0,dn],[dx,0,-dn],[0,-1,0]];
  for(let k=0;k<30;k+=3){const [A,B,C]=p.indices.slice(k,k+3).map(j=>new T.Vector3(...points[j]));const normal=B.sub(A).cross(C.sub(A));assert(normal.dot(new T.Vector3(...outward[Math.floor(k/6)]))>0,r.a+' '+k);}
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p.positions,3));g.setAttribute('uv',new T.Float32BufferAttribute(p.uv,2));g.setIndex(p.indices);g.computeVertexNormals();geometries.push(g);
 }
 assert.equal(geometries.length,13);const merged=mergeGeometries(geometries,false);assert.equal(merged.index.count,390);assert(merged.attributes.normal.array.every(Number.isFinite));for(const g of geometries)g.dispose();merged.dispose();
});
test('invalid deck dimensions are rejected',()=>{
 for(const args of [[[0,0,0],[0,0,4],4],[[0,0,0],[1,0,4],0],[[0,0,0],[1,0,4],4,.045,-1],[[0,NaN,0],[1,0,4],4]])assert.throws(()=>raisedDeckPlan(...args),RangeError);
});
test('retaining masonry has independent detailed relief, varied blocks, moss and bounded repeat seams',()=>{
 const a=retainingWallTexture();assert.deepEqual(a,retainingWallTexture());
 const {size,albedo,relief}=a;assert.equal(size,512);
 assert.equal(albedo.length,size*size*4);assert.equal(relief.length,albedo.length);assert.notDeepEqual(albedo,relief);
 let low=0,high=0,green=0,sx=0,sy=0,cx=0,cy=0;const tones=new Set();
 for(let i=0;i<relief.length;i+=4){
  assert.equal(albedo[i+3],255);assert.equal(relief[i+3],255);
  assert.equal(relief[i],relief[i+1]);assert.equal(relief[i],relief[i+2]);
  low+=relief[i]<60;high+=relief[i]>165;green+=albedo[i+1]>albedo[i]+4;tones.add(albedo[i]);
 }
 for(let i=0;i<size;i++){
  const p=i*size*4,q=p+(size-1)*4,r=i*4,s=r+(size-1)*size*4;
  sx+=Math.abs(relief[p]-relief[q]);sy+=Math.abs(relief[r]-relief[s]);
  for(let j=0;j<3;j++){cx+=Math.abs(albedo[p+j]-albedo[q+j]);cy+=Math.abs(albedo[r+j]-albedo[s+j]);}
 }
 assert(low>30000&&high>150000&&green>5000&&tones.size>100);
 assert(sx/size<20&&sy/size<20);assert(cx/(size*3)<12&&cy/(size*3)<12);
});

test('sculpted cliff variants preserve triangle cost and original envelope with continuous outward normals',()=>{
 const original=new T.IcosahedronGeometry(1,2),originalCount=original.attributes.position.count,variants=[];
 for(let variant=0;variant<3;variant++){
  const g=sculptCliffGeometry(original.clone(),variant),p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color,seen=new Map(),radii=[];
  assert.equal(p.count,originalCount);assert.equal(n.count,p.count);assert.equal(c.count,p.count);assert.deepEqual(g.attributes.uv.array,original.attributes.uv.array);
  for(let i=0;i<p.count;i++){
   const q=new T.Vector3().fromBufferAttribute(p,i),normal=new T.Vector3().fromBufferAttribute(n,i),r=q.length();radii.push(r);
   assert(r>=.78999&&r<=1.000001);assert(Math.abs(normal.length()-1)<1e-6);assert(q.dot(normal)>0);
   for(let j=0;j<3;j++)assert(c.array[i*3+j]>=.5&&c.array[i*3+j]<=1);
   const key=q.toArray().map(x=>Math.round(x*1e6)).join(',');const old=seen.get(key);if(old)assert(normal.distanceTo(old)<1e-5);else seen.set(key,normal);
  }
  assert(Math.max(...radii)-Math.min(...radii)>.12);assert(g.boundingBox.min.y<-.89);assert.equal(g.boundingSphere.radius,1.000001);assert.equal(g.boundingSphere.center.length(),0);
  assert.deepEqual(sculptCliffGeometry(original.clone(),variant).attributes.position.array,p.array);
  variants.push(g);
 }
 for(let i=1;i<variants.length;i++)assert.notDeepEqual(variants[i].attributes.position.array,variants[0].attributes.position.array);
 assert.throws(()=>sculptCliffGeometry(original.clone(),3),RangeError);
 console.log('Cliff topology',originalCount/3,'triangles/instance; three variants, bounded unit envelope');
});

test('terrain relief is bounded and protects measured water, courts and routes',()=>{
 const field=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 const original=(x,n)=>{const r=waterAt(x,n),t=Math.max(0,Math.min(1,(r.d-2.1)/3)),b=t*t*(3-2*t);return (r.h-.65)*(1-b)+(-.26+.16*Math.sin(x*.05)*Math.cos(n*.055))*b;};
 let max=0,changed=0;
 for(let x=-300;x<=300;x+=3)for(let n=-220;n<=220;n+=3){const s=field(x,n),h=original(x,n),d=s.height-h;assert(d>=-1e-10&&d<=5.000001);assert(s.soil>=0&&s.soil<=1&&s.damp>=0&&s.damp<=1);if(waterAt(x,n).d<=30)assert.equal(s.height,h);max=Math.max(max,d);changed+=d>.1;}
 assert(max>3&&changed>1000);
 for(const r of CANON.routes){const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);for(let t=0;t<=1.00001;t+=.05)for(const offset of [-r.width/2-17,0,r.width/2+17]){const x=a[0]+dx*t-dn/len*offset,n=a[1]+dn*t+dx/len*offset;assert.equal(field(x,n).height,original(x,n));}}
 for(const q of [...PUBLIC_COURTS,...CANON.landmarks.map(l=>({x:l.at[0],n:l.at[1],w:l.size[0],d:l.size[1]}))])for(const x of [q.x-q.w/2-10,q.x,q.x+q.w/2+10])for(const n of [q.n-q.d/2-10,q.n,q.n+q.d/2+10])assert.equal(field(x,n).height,original(x,n));
 console.log({maxRelief:max,changedGridSamples:changed});
});
test('tree grounding matches the actual render triangles, including both diagonals and edge vertices',()=>{
 const g=new T.PlaneGeometry(600,440,200,146);g.rotateX(-Math.PI/2);
 const p=g.attributes.position,field=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 for(let i=0;i<p.count;i++)p.setY(i,field(p.getX(i),-p.getZ(i)).height);
 g.computeVertexNormals();assert(g.attributes.normal.array.every(Number.isFinite));assert.equal(g.index.count/3,58400);
 const ground=new T.Mesh(g,new T.MeshBasicMaterial()),height=burrowTerrainHeightSampler(g),ray=new T.Raycaster();
 for(let i=0;i<60;i++){
  const x=-299.7+((i*.61803398875)%1)*599.4,n=-219.5+((i*.41421356237)%1)*439;
  ray.set(new T.Vector3(x,30,-n),new T.Vector3(0,-1,0));const hit=ray.intersectObject(ground,false)[0];assert(hit);assert(Math.abs(hit.point.y-height(x,n))<1e-5);
 }
 for(const [x,n] of [[-300,220],[300,-220],[-300,-220],[300,220]])assert(Number.isFinite(height(x,n)));
 assert.equal(height(301,0),null);assert.equal(height(NaN,0),null);
 g.dispose();ground.material.dispose();
});

test('ribbon lies in measured capsule; no degenerate or inward triangles; continuous world UV',()=>{
 for(const angle of [0,.3,1.57,2.2,3.14,4.7,5.9])for(const width of [3,4,4.5])for(const capA of [false,true])for(const capB of [false,true]){
  const a=[-14,9,6],b=[a[0]+17*Math.cos(angle),a[1]+17*Math.sin(angle),6],p=levelRoadRibbon(a,b,width,.052,capA,capB),vertices=Array.from({length:p.positions.length/3},(_,i)=>p.positions.slice(i*3,i*3+3));
  assert.equal(p.indices.length/3,2+8*Number(capA)+8*Number(capB));assert.equal(p.uv.length,vertices.length*2);
  const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(const [i,[x,y,z]] of vertices.entries()){
   const t=((x-a[0])*dx+(-z-a[1])*dn)/len**2,clamp=Math.max(0,Math.min(1,t));
   assert(Math.hypot(x-a[0]-dx*clamp,-z-a[1]-dn*clamp)<=width/2+1e-9);assert.equal(y,6.052);assert.deepEqual(p.uv.slice(i*2,i*2+2),[x/4,-z/4]);
   if(!capA)assert(t>=-1e-9);if(!capB)assert(t<=1+1e-9);
  }
  for(let i=0;i<p.indices.length;i+=3){const [u,v,w]=p.indices.slice(i,i+3).map(j=>vertices[j]);const ny=(v[2]-u[2])*(w[0]-u[0])-(v[0]-u[0])*(w[2]-u[2]);assert(ny>0,`triangle ${i/3}, angle ${angle}, normal ${ny}`);}
 }
});
test('invalid level road input fails closed',()=>{for(const args of [[[0,0,0],[0,0,0],4],[[0,0,0],[1,0,1],4],[[0,0,0],[1,0,0],0],[[0,0,0],[Infinity,0,0],4]])assert.throws(()=>levelRoadRibbon(...args),RangeError);});
test('all canonical level paths preserve crossing decks, bank clearance and gate envelope',()=>{
 let rounded=0,rectangular=0;
 for(const r of CANON.routes){const a=CANON.nodes[r.a],b=CANON.nodes[r.b],flags=levelRoadCaps(a,b,r.width,CANON.crossings,waterAt);
  if(!flags){rectangular++;continue;}
  rounded++;const p=levelRoadRibbon(a,b,r.width,.045,...flags);
  for(let i=4;i<p.positions.length/3;i++){const x=p.positions[3*i],n=-p.positions[3*i+2];assert(waterAt(x,n).d>3.19);assert(x<=292.7);}
 }
 assert(rounded>20&&rectangular>10);
 for(const [a,b] of [['bridge_w','bridge_e'],['south_cross_w','south_cross_e'],['garden_lower','garden_cross'],['garden_cross','garden_base'],['garden_entry','garden_mid']])assert.equal(levelRoadCaps(CANON.nodes[a],CANON.nodes[b],4,CANON.crossings,waterAt),null);
});

 // Exercise the actual mounted geometry functions with the shipped Three
 // module. No WebGL/device performance or visual acceptance is implied.
const roadSource=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
const roadStart=roadSource.indexOf('function strip(');
const courtStart=roadSource.indexOf('export function courtPavingGeometry(',roadStart);
const roadGeometryStart=roadSource.indexOf('function roadGeometry(',courtStart);
const roadEnd=roadSource.indexOf('function waterMesh(',roadGeometryStart);
assert(roadStart>=0&&courtStart>roadStart&&roadGeometryStart>courtStart&&roadEnd>roadGeometryStart,'Mounted road geometry boundary changed');
// The exported court mesh between these helpers is covered by the actual
// module import in test-market-display.mjs. Keep the road fixture limited
// to the original production helpers, not an ES-module declaration.
const roadHelpers=roadSource.slice(roadStart,courtStart)+roadSource.slice(roadGeometryStart,roadEnd);
const {strip,roadGeometry,pavingWorldUV}=new Function('T','CANON','waterAt','levelRoadRibbon','levelRoadCaps',roadHelpers+'return {strip,roadGeometry,pavingWorldUV};')(T,CANON,waterAt,levelRoadRibbon,levelRoadCaps);
test('actual Three road geometry renders outward, projected UVs and all rounded ends raycast; bridge and slope positions preserved',()=>{
 const mat=new T.MeshStandardMaterial();let caps=0,bridge=0,preserved=0;
 try{for(const [i,r] of CANON.routes.entries()){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b],offset=.045+i*.0004,wood=r.a==='bridge_w'&&r.b==='bridge_e',flags=wood?null:levelRoadCaps(a,b,r.width,CANON.crossings,waterAt);
  const old=strip(a,b,r.width,offset),g=roadGeometry(a,b,r.width,offset,wood);const p=g.attributes.position,uv=g.attributes.uv,n=g.attributes.normal;
  try{
   assert([...p.array,...n.array,...uv.array].every(Number.isFinite));assert(n.array.every((v,i)=>i%3!==1||v>0));
   if(!flags){assert.deepEqual(p.array,old.attributes.position.array);assert.deepEqual(g.index.array,old.index.array);preserved++;}
   if(wood){assert.deepEqual(uv.array,old.attributes.uv.array);bridge++;}else for(let i=0;i<p.count;i++){assert(Math.abs(uv.getX(i)-p.getX(i)/4)<1e-5);assert(Math.abs(uv.getY(i)+p.getZ(i)/4)<1e-5);}
   if(flags){const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);const mesh=new T.Mesh(g,mat);mesh.updateMatrixWorld();for(let k=0;k<2;k++)if(flags[k]){
    const c=k?b:a,sign=k?1:-1,x=c[0]+sign*dx/len*r.width*.43,north=c[1]+sign*dn/len*r.width*.43;
    const ray=new T.Raycaster(new T.Vector3(x,c[2]+offset+5,-north),new T.Vector3(0,-1,0));assert(ray.intersectObject(mesh).length>0,r.a+'-'+r.b+' end '+k);caps++;
   }}
  }finally{g.dispose();old.dispose();}
 }}finally{mat.dispose();}
 assert.equal(caps,52);assert.equal(preserved,17);assert.equal(bridge,1);
});
test('actual plaza planar UV is in world coordinates and agrees with the road lattice',()=>{
 for(const c of PUBLIC_COURTS){const g=new T.PlaneGeometry(c.w,c.d);g.rotateX(-Math.PI/2);pavingWorldUV(g,c.x,c.n);const p=g.attributes.position,uv=g.attributes.uv;for(let i=0;i<p.count;i++){assert.equal(uv.getX(i),(p.getX(i)+c.x)/4);assert.equal(uv.getY(i),(-p.getZ(i)+c.n)/4);}g.dispose();}
});


test('mounted opaque shells leave the measured public approaches clear',()=>{
 // Exercise the actual mounted shell loop; the stand-ins only record geometry arguments.
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('// The 16 fixed footprints'),end=source.indexOf('// The ordinary daytime gate',start);
 assert(start>=0&&end>start);
 const mount=new Function('CANON','scene','m','posts','windows','box','roof','buildingShellPlan',source.slice(start,end));
 const ids=['BRW-07','BRW-10','BRW-11'];
 let samples=0,minimum=Infinity;
 // Exact planar distance between a finite route segment and an axis-aligned solid.
 function separation(a,b,solid){
  const {x,n,w,d}=solid,L=x-w/2,R=x+w/2,B=n-d/2,T=n+d/2,dx=b[0]-a[0],dn=b[1]-a[1];
  let lo=0,hi=1;
  for(const [p,q,min,max] of [[a[0],dx,L,R],[a[1],dn,B,T]]){
   if(Math.abs(q)<1e-9){if(p<min||p>max){lo=2;break;}}
   else{const u=(min-p)/q,v=(max-p)/q;lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));}
  }
  if(lo<=hi)return 0;
  const point=p=>Math.hypot(Math.max(L-p[0],0,p[0]-R),Math.max(B-p[1],0,p[1]-T));
  const corner=(u,v)=>{const t=Math.max(0,Math.min(1,((u-a[0])*dx+(v-a[1])*dn)/(dx*dx+dn*dn||1)));return Math.hypot(u-a[0]-t*dx,v-a[1]-t*dn);};
  return Math.min(point(a),point(b),corner(L,B),corner(L,T),corner(R,B),corner(R,T));
 }
 for(const id of ids){
  const l=CANON.landmarks.find(l=>l.id===id),[x,n,h]=l.at,[w,d]=l.size;
  const boxes=[],roofs=[],posts=[],windows=[];
  mount({landmarks:[l]},null,new Proxy({}, {get:(_,key)=>key}),posts,windows,
   (_,mat,x,y,z,w,h,d)=>boxes.push({mat,x,y,n:-z,w,h,d}),
   (_,m,x,y,z,w,d,r)=>roofs.push({x,n:-z,w,d,y,r}),buildingShellPlan);
  for(const a of [...posts,...windows])boxes.push({x:a.p[0],y:a.p[1],n:-a.p[2],w:a.s[0],h:a.s[1],d:a.s[2]});
  assert.equal(roofs.length,1);assert(boxes.length>=3);
  for(const b of [...boxes,...roofs]){
   assert(Math.abs(b.x-x)+b.w/2<=w/2+1e-8&&Math.abs(b.n-n)+b.d/2<=d/2+1e-8,id+' leaves surveyed footprint');
  }
  for(const b of boxes){
   if(b.y-b.h/2>h+2.6||b.y+b.h/2<h)continue;
   for(const r of CANON.routes){
    const a=CANON.nodes[r.a],z=CANON.nodes[r.b];
    if(Math.min(a[2],z[2])>h+2.6||Math.max(a[2],z[2])<h-1)continue;
    const gap=separation(a,z,b)-r.width/2;
    minimum=Math.min(minimum,gap);
    assert(gap>=.37,id+' solid clips '+r.a+'→'+r.b+' by '+gap+' m');
   }
   for(let px=b.x-b.w/2-.37;px<=b.x+b.w/2+.37+1e-8;px+=.2)
    for(let pn=b.n-b.d/2-.37;pn<=b.n+b.d/2+.37+1e-8;pn+=.2){
     samples++;
     assert.equal(groundAt(px,pn,h,0),null,id+' opaque shell on measured public floor '+[px,pn,h]);
    }
  }
  if(id==='BRW-11'){
   const door=boxes.find(b=>b.mat==='wood');
   assert(door&&door.n>roofs[0].n,'Care House door faces its surveyed public approach');
  }
 }
 assert(samples>90000);assert(minimum>=.37);
 console.log('Burrow shell clearance:',JSON.stringify({samples,minimum}));
});

test('retaining masonry load optimization preserves exact approved maps and independent buffers',()=>{
 const digest=t=>createHash('sha256').update(t.albedo).update(t.relief).digest('hex');
 const expected='e279dc346e50e1601d1e061f0dd5b779da5ae5d38dc6c6d2e1ea3d074ed0c733';
 const first=retainingWallTexture(),second=retainingWallTexture();
 assert.equal(first.size,512);assert.equal(digest(first),expected);assert.equal(digest(second),expected);
 assert.notEqual(first.albedo.buffer,second.albedo.buffer);assert.notEqual(first.relief.buffer,second.relief.buffer);
 first.albedo.fill(0);first.relief.fill(0);assert.equal(digest(second),expected);assert.equal(digest(retainingWallTexture()),expected);
});

// Independent exhaustive reference: retain the original unpruned clearance computation.
function unprunedTerrainField(canon,courts,waterAt){
 const routes=canon.routes.map(r=>{
  const a=canon.nodes[r.a],b=canon.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1];
  return {a,dx,dn,len2:dx*dx+dn*dn,width:r.width};
 });
 const footprints=[...canon.landmarks.map(l=>({x:l.at[0],n:l.at[1],w:l.size[0],d:l.size[1]})),...courts];
 const clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
 return (x,n)=>{
  const river=waterAt(x,n),bank=smooth((river.d-2.1)/3),base=(river.h-.65)*(1-bank)+(-.26+.16*Math.sin(x*.05)*Math.cos(n*.055))*bank;
  let clearance=river.d-8;
  for(const r of routes){
   const t=clamp(((x-r.a[0])*r.dx+(n-r.a[1])*r.dn)/(r.len2||1));
   clearance=Math.min(clearance,Math.hypot(x-r.a[0]-r.dx*t,n-r.a[1]-r.dn*t)-r.width/2);
  }
  for(const b of footprints)clearance=Math.min(clearance,Math.hypot(Math.max(0,Math.abs(x-b.x)-b.w/2),Math.max(0,Math.abs(n-b.n)-b.d/2)));
  // The 22m untouched buffer exceeds the maximum 17m orbit and the
  // 4.3m grid-cell diagonal, so raised scenery cannot cut through public decks.
  const envelope=smooth((clearance-22)/24);
  const broad=.5+.5*Math.sin(.029*x+.018*n+.7)*Math.cos(.022*n-.014*x);
  const detail=.5+.5*Math.sin(.11*x+.036*n)*Math.cos(.083*n-.029*x);
  const height=base+envelope*(4.2*broad*broad+.8*detail);
  const damp=1-smooth((river.d-3)/24),soil=.5+.5*Math.sin(.043*x-.071*n+1.6*Math.sin(.022*n));
  return {height,damp,soil,relief:envelope};
 };
}


test('terrain broadphase preserves every grid point and saturation boundary exactly',()=>{
 const old=unprunedTerrainField(CANON,PUBLIC_COURTS,waterAt),next=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 const check=(x,n)=>assert.deepEqual(next(x,n),old(x,n),`${x}, ${n}`);
 for(let j=0;j<=146;j++)for(let i=0;i<=200;i++)check(-300+600*i/200,220-440*j/146);
 for(const r of CANON.routes){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(const t of [-.2,0,.25,.5,.75,1,1.2])for(const sign of [-1,1])for(const d of [0,22-1e-7,22,22+1e-7,34,46-1e-7,46,46+1e-7,80]){
   const h=sign*(r.width/2+d);check(a[0]+t*dx-h*dn/len,a[1]+t*dn+h*dx/len);
  }
 }
 let seed=20261226;const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
 for(let i=0;i<20000;i++)check((random()-.5)*1000,(random()-.5)*800);
});

test('roof phase cache preserves every Build 52 authored texture byte and independent output buffers',()=>{
 const digest=b=>createHash('sha256').update(b).digest('hex');
 const a=roofTileTexture(),b=roofTileTexture();
 assert.equal(digest(a.albedo),'be7a18c9e803a80a087402fb28569fc8d728f093c40a79db3a6bdbd50239b3e3');
 assert.equal(digest(a.relief),'53a6fb5fad76007f68512978cbc388dff29b2f2d52c57d09918bc532f1760dd1');
 a.albedo.fill(0);a.relief.fill(0);
 assert.equal(digest(b.albedo),'be7a18c9e803a80a087402fb28569fc8d728f093c40a79db3a6bdbd50239b3e3');
 assert.equal(digest(b.relief),'53a6fb5fad76007f68512978cbc388dff29b2f2d52c57d09918bc532f1760dd1');
});


test('cottage windows have six distinct panes, non-emissive timber and independent bounded maps',()=>{
 const first=cottageWindowTexture(),second=cottageWindowTexture();
 assert.equal(first.size,128);assert.equal(first.albedo.length,128*128*4);
 assert.deepEqual(first,second);assert.notEqual(first.albedo,second.albedo);assert.notEqual(first.emission,second.emission);
 const sample=(data,u,v)=>{const i=(Math.floor(v*128)*128+Math.floor(u*128))*4;return Array.from(data.subarray(i,i+4));};
 for(const [u,v] of [[.02,.5],[.98,.5],[.5,.2],[.25,.35],[.75,.65],[.25,.05],[.75,.95]])assert.deepEqual(sample(first.emission,u,v),[0,0,0,255]);
 const panes=[];
 for(const u of [.26,.74])for(const v of [.23,.5,.78]){
  const p=sample(first.emission,u,v);assert(p[0]>20&&p[0]<200);panes.push(sample(first.albedo,u,v).join(','));
 }
 assert(new Set(panes).size>=5);
 let lit=0;for(let i=0;i<first.albedo.length;i+=4){
  assert.equal(first.albedo[i+3],255);assert.equal(first.emission[i+3],255);
  assert.equal(first.emission[i],first.emission[i+1]);assert.equal(first.emission[i],first.emission[i+2]);
  if(first.emission[i])lit++;
 }
 assert(lit>8000&&lit<12000);
 first.albedo.fill(0);first.emission.fill(0);assert.deepEqual(cottageWindowTexture(),second);
});
test('cottage window maps use existing texture ownership and preserve the measured instanced window box',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert(source.includes('windowColor=pavingMap(windows.albedo,true,windows.size)'));
 assert(source.includes('windowEmission=pavingMap(windows.emission,false,windows.size)'));
 assert(source.includes('windowColor.wrapS=windowColor.wrapT=windowEmission.wrapS=windowEmission.wrapT=T.ClampToEdgeWrapping'));
 assert(source.includes('map:windowColor,emissive:')&&source.includes('emissiveMap:windowEmission'));
 assert(source.includes('batch(scene,new T.BoxGeometry(1,1,1),m.window,windows)'));
 assert(source.includes('textures.add(t);return t;'));
});


test('sawn joinery is deterministic, directionally grained and bounded, with independent relief',()=>{
 const a=burrowJoineryTexture(),b=burrowJoineryTexture();
 assert.equal(a.size,256);assert.equal(a.albedo.length,256*256*4);
 assert.deepEqual(a,b);assert.notEqual(a.albedo,b.albedo);assert.notEqual(a.relief,b.relief);
 let across=0,along=0,min=255,max=0,edgeAcross=0,edgeAlong=0;
 const read=(x,y)=>a.albedo[(y*256+x)*4];
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){
  const i=(y*256+x)*4,value=read(x,y);min=Math.min(min,value);max=Math.max(max,value);
  assert.equal(a.albedo[i+3],255);assert.equal(a.relief[i+3],255);
  assert.equal(a.relief[i],a.relief[i+1]);assert.equal(a.relief[i],a.relief[i+2]);
  across+=Math.abs(value-read((x+1)%256,y));along+=Math.abs(value-read(x,(y+1)%256));
  if(x===255)edgeAcross+=Math.abs(value-read(0,y));
  if(y===255)edgeAlong+=Math.abs(value-read(x,0));
 }
 assert(max-min>45);assert(across>along*2,'grain must run longitudinally');
 assert(edgeAcross/256<across/65536*3);assert(edgeAlong/256<along/65536*3);
 a.albedo.fill(0);a.relief.fill(0);assert.deepEqual(burrowJoineryTexture(),b);
});
test('Burrow uses owned sawn wood maps for joinery and retains bark for fallback trees',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert(source.includes('joineryColor=pavingMap(joinery.albedo,true,joinery.size)'));
 assert(source.includes('joineryRelief=pavingMap(joinery.relief,false,joinery.size)'));
 assert(source.includes('wood:std({map:joineryColor,bumpMap:joineryRelief'));
 assert(source.includes('bark:std({...wood'));
 assert(source.includes('m.bark,town.trees.map'));
 assert(source.includes('const counterMaterial=m.wood.clone()'));
});

test('lime plaster has bounded periodic mineral colour and independent shallow relief',()=>{
 const a=burrowLimePlasterTexture(),b=burrowLimePlasterTexture();
 assert.equal(a.size,128);assert.equal(a.albedo.length,128*128*4);assert.equal(a.relief.length,a.albedo.length);
 assert.deepEqual(a,b);assert.notEqual(a.albedo.buffer,b.albedo.buffer);assert.notEqual(a.relief.buffer,b.relief.buffer);
 let low=255,high=0,loH=255,hiH=0,dx=0,dy=0,edgeX=0,edgeY=0;
 const at=(x,y)=>a.albedo[(y*128+x)*4];
 for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const i=(y*128+x)*4,v=at(x,y),h=a.relief[i];
  low=Math.min(low,v);high=Math.max(high,v);loH=Math.min(loH,h);hiH=Math.max(hiH,h);
  assert.equal(a.albedo[i+3],255);assert.equal(a.relief[i+3],255);
  assert.equal(h,a.relief[i+1]);assert.equal(h,a.relief[i+2]);
  assert(v>=a.albedo[i+1]&&a.albedo[i+1]>=a.albedo[i+2]);
  const sx=Math.abs(v-at((x+1)%128,y)),sy=Math.abs(v-at(x,(y+1)%128));
  dx+=sx;dy+=sy;if(x===127)edgeX+=sx;if(y===127)edgeY+=sy;
 }
 assert(low>180&&high<250&&high-low>=15);
 assert(loH>105&&hiH<190&&hiH-loH>=20);
 assert(edgeX/128<3*dx/16384&&edgeY/128<3*dy/16384);
 a.albedo.fill(0);a.relief.fill(0);assert.deepEqual(burrowLimePlasterTexture(),b);
});
test('plaster uses the existing owned map pair without replacing shared stone surfaces',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 assert(source.includes('plasterColor=pavingMap(plaster.albedo,true,plaster.size)'));
 assert(source.includes('plasterRelief=pavingMap(plaster.relief,false,plaster.size)'));
 assert(source.includes('plaster:std({map:plasterColor,bumpMap:plasterRelief,bumpScale:.018'));
 assert(source.includes("stone:std({...stone,color:'#b4b5ad'"));
 assert(source.includes('textures.add(t);return t;'));
});

test('cottage foundations and gate cheeks use owned masonry without changing their measured box dimensions',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('// The 16 fixed footprints'),end=source.indexOf('// The ordinary daytime gate',start);
 assert(start>=0&&end>start);
 const boxes=[],posts=[],windows=[],roofs=[],m=new Proxy({}, {get:(_,key)=>key});
 const mount=new Function('CANON','scene','m','posts','windows','box','roof','buildingShellPlan','hearthShellPlan',source.slice(start,end));
 mount({landmarks:CANON.landmarks.filter(l=>l.id!=='BRW-04')},null,m,posts,windows,(_,mat,...args)=>boxes.push({mat,args}),(_,m,...args)=>roofs.push(args),buildingShellPlan,hearthShellPlan);
 const hearth=CANON.landmarks.find(l=>l.id==='BRW-03');
 const expected=hearthShellPlan(hearth).map(({x,n,h,width,depth})=>[x,h/2,-n,width,h,depth]);
 for(const l of CANON.landmarks){
  if(['BRW-01','BRW-02','BRW-03','BRW-04','BRW-08','BRW-12','BRW-13','BRW-14','BRW-15'].includes(l.id))continue;
  const {x,n,width,depth}=buildingShellPlan(l);expected.push([x,l.at[2]+.58,-n,width,1.16,depth]);
 }
 assert.equal(expected.length,12);assert.equal(boxes.length,33);assert.equal(roofs.length,13);
 assert.equal(posts.length,74);assert.equal(windows.length,42);
 assert.deepEqual(boxes.filter(b=>b.mat==='retaining').map(b=>b.args),expected);
 assert.equal(boxes.filter(b=>b.mat==='plaster').length,12);
 assert(source.includes('for(const n of [-9,9])box(scene,m.retaining,282,3,-n,24,6,.65)'));
 assert(source.includes('box(scene,m.stone,282,6.4,0,24,.75,18.7)'));
 assert(source.includes('wallColor.repeat.set(.5,.5);wallRelief.repeat.set(.5,.5)'));
 assert(source.includes('retaining:std({map:wallColor,bumpMap:wallRelief'));
});

// Independent pre-cache oracle from b70f0d22; preserve operation order and both map bytes.
function originalJoineryTexture(){
 const size=256,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length),tau=2*Math.PI;
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const wrap=v=>v-Math.floor(v+.5);
 const knots=[[.23,.31,.066,.13],[.71,.78,.052,.11],[.92,.14,.039,.09]];
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;
  let bend=.010*Math.sin(tau*(2*v+u))+.006*Math.sin(tau*(5*v-2*u)),knot=0;
  for(const [cx,cy,rx,ry] of knots){
   const dx=wrap(u-cx)/rx,dy=wrap(v-cy)/ry,r2=dx*dx+dy*dy;
   if(r2<9){const w=Math.exp(-r2*1.25);bend+=.026*dx*w;knot+=w*(.64+.36*Math.cos(9*Math.sqrt(r2)));}
  }
  const phase=u+bend,grain=Math.sin(tau*29*phase),fine=Math.sin(tau*(71*phase+Math.sin(tau*3*v)*.12));
  const stripe=Math.sin(tau*(7*u+.22*Math.sin(tau*v)));
  const split=Math.max(0,grain-.87)*Math.max(0,Math.sin(tau*(3*v+2*u)))*30;
  const weather=5*Math.sin(tau*(2*u+3*v))+4*Math.cos(tau*(5*u-v));
  const value=163+9*grain+4*fine+8*stripe+weather-36*knot-split;
  const height=151+8*grain+5*fine-37*knot-split;
  const i=(y*size+x)*4;
  albedo[i]=clamp(value);albedo[i+1]=clamp(value*.70+7);albedo[i+2]=clamp(value*.45+10);albedo[i+3]=255;
  relief[i]=relief[i+1]=relief[i+2]=clamp(height);relief[i+3]=255;
 }
 return {size,albedo,relief};
}

test('joinery axis caching preserves every approved albedo and relief byte',()=>{
 const original=originalJoineryTexture(),actual=burrowJoineryTexture();
 assert.equal(actual.size,original.size);assert.deepEqual(actual.albedo,original.albedo);assert.deepEqual(actual.relief,original.relief);
});


// Independent Build 64 oracle: preserve the original window colour and emission bytes.
function originalCottageWindowTexture(){
 const size=128,albedo=new Uint8Array(size*size*4),emission=new Uint8Array(albedo.length);
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const hash=(x,y)=>{let h=Math.imul(x+31,374761393)^Math.imul(y+17,668265263);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;};
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size;
  const edge=Math.min(u,1-u,v,1-v),bar=Math.min(Math.abs(u-.5),Math.abs(v-.35),Math.abs(v-.65));
  const frame=edge<.095||v<.125,lead=!frame&&bar<.019;
  const grain=(hash(x,y)-.5)*6,wood=Math.sin(95*u+2*Math.sin(13*v))*4+Math.sin(37*u+7*v)*3;
  let rgb,glow=0;
  if(frame){
   const bevel=edge<.022?-.22:edge<.046?.18:edge>.073?-.14:0;
   const k=1+bevel;rgb=[(99+wood+grain)*k,(66+wood*.7+grain)*k,(37+wood*.45+grain)*k];
  }else if(lead){
   const highlight=bar<.007?9:0;rgb=[49+highlight+grain,47+highlight+grain,39+highlight+grain];
  }else{
   const col=u<.5?0:1,row=v<.35?0:v<.65?1:2;
   const variation=(hash(col+9,row+13)-.5)*19;
   const cloud=9*Math.sin(u*13+v*17)+6*Math.cos(u*21-v*8)+grain;
   const reflection=Math.max(0,1-Math.abs(u-.22-.36*v)/.095)*15;
   const inset=Math.min(1,Math.min(edge-.095,bar-.019)/.022);
   const k=.72+.28*Math.max(0,inset);
   rgb=[(92+variation+cloud+reflection+19*(1-v))*k,(100+variation+cloud+reflection)*k,(82+variation+cloud*.8+reflection)*k];
   glow=clamp((76+variation+cloud+38*(1-v))*k);
  }
  const i=(y*size+x)*4;albedo.set([...rgb.map(clamp),255],i);
  emission.set([glow,glow,glow,255],i);
 }
 return {size,albedo,emission};
}

test('window allocation reduction preserves both original authored maps byte for byte',()=>{
 const expected=originalCottageWindowTexture(),actual=cottageWindowTexture();
 assert.equal(actual.size,expected.size);assert.deepEqual(actual.albedo,expected.albedo);assert.deepEqual(actual.emission,expected.emission);
});


// Exact pre-index terrain field retained as an independent oracle.
// Check all four scalar channels, not just height or a visual approximation.
function preIndexTerrainField(canon,courts,waterAt){
 const routes=canon.routes.map(r=>{
  const a=canon.nodes[r.a],b=canon.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1];
  const reach=46+r.width/2+1e-7;
  return {a,dx,dn,len2:dx*dx+dn*dn,width:r.width,minX:Math.min(a[0],b[0])-reach,maxX:Math.max(a[0],b[0])+reach,minN:Math.min(a[1],b[1])-reach,maxN:Math.max(a[1],b[1])+reach};
 });
 const footprints=[...canon.landmarks.map(l=>({x:l.at[0],n:l.at[1],w:l.size[0],d:l.size[1]})),...courts];
 const clamp=v=>Math.max(0,Math.min(1,v)),smooth=v=>{v=clamp(v);return v*v*(3-2*v);};
 return (x,n)=>{
  const river=waterAt(x,n),bank=smooth((river.d-2.1)/3),base=(river.h-.65)*(1-bank)+(-.26+.16*Math.sin(x*.05)*Math.cos(n*.055))*bank;
  let clearance=river.d-8;
  // Relief is exactly zero at clearance <=22 and saturated at >=46.
  // Reject only routes whose entire expanded bounding box misses the point;
  // the precise projection stays unchanged for all potentially relevant routes.
  for(const r of routes){
   if(clearance<=22)break;
   if(x<r.minX||x>r.maxX||n<r.minN||n>r.maxN)continue;
   const t=clamp(((x-r.a[0])*r.dx+(n-r.a[1])*r.dn)/(r.len2||1));
   clearance=Math.min(clearance,Math.hypot(x-r.a[0]-r.dx*t,n-r.a[1]-r.dn*t)-r.width/2);
  }
  for(const b of footprints){
   if(clearance<=22)break;
   const dx=Math.max(0,Math.abs(x-b.x)-b.w/2),dn=Math.max(0,Math.abs(n-b.n)-b.d/2);
   if(dx>46||dn>46)continue;
   clearance=Math.min(clearance,Math.hypot(dx,dn));
  }
  // The 22m untouched buffer exceeds the maximum 17m orbit and the
  // 4.3m grid-cell diagonal, so raised scenery cannot cut through public decks.
  const envelope=smooth((clearance-22)/24);
  const broad=.5+.5*Math.sin(.029*x+.018*n+.7)*Math.cos(.022*n-.014*x);
  const detail=.5+.5*Math.sin(.11*x+.036*n)*Math.cos(.083*n-.029*x);
  const height=base+envelope*(4.2*broad*broad+.8*detail);
  const damp=1-smooth((river.d-3)/24),soil=.5+.5*Math.sin(.043*x-.071*n+1.6*Math.sin(.022*n));
  return {height,damp,soil,relief:envelope};
 };
}


test('terrain route indexing and protected relief skip preserve surveyed samples and unusual input exactly',()=>{
 const before=preIndexTerrainField(CANON,PUBLIC_COURTS,waterAt),after=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 const samples=[];
 for(let j=0;j<=146;j++)for(let i=0;i<=200;i++)samples.push([Math.fround(-300+i*3),Math.fround(220-j*440/146)]);
 for(let i=-8;i<=8;i++)for(let j=-6;j<=6;j++)for(const dx of [-1e-9,0,1e-9])for(const dn of [-1e-9,0,1e-9])samples.push([i*48+dx,j*48+dn]);
 for(const r of CANON.routes){
  const a=CANON.nodes[r.a],b=CANON.nodes[r.b],dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
  for(let k=0;k<=20;k++)for(const t of [-46,-22,0,22,46])for(const eps of [-1e-8,0,1e-8]){
   const offset=t+(t<0?-1:1)*r.width/2+eps;
   samples.push([a[0]+dx*k/20-dn/len*offset,a[1]+dn*k/20+dx/len*offset]);
  }
 }
 assert.equal(samples.length,45081);
 let protectedCount=0;
 for(const [x,n] of samples){const old=before(x,n),next=after(x,n);assert.deepEqual(next,old);protectedCount+=next.relief===0;}
 assert.equal(protectedCount,29496);
 for(const point of [[NaN,0],[0,Infinity],[-Infinity,0],[10000000,-10000000]])assert.deepEqual(after(...point),before(...point));
 const custom={nodes:{a:[-2000,0,0],b:[2000,0,0]},routes:[{a:'a',b:'b',width:4}],landmarks:[]};
 const river=()=>({d:200,h:0}),fallback=preIndexTerrainField(custom,[],river),actual=createBurrowTerrainField(custom,[],river);
 for(const point of [[-2000,23],[0,0],[2001,48],[3000,23]])assert.deepEqual(actual(...point),fallback(...point));
});


test('terrain optimization preserves actual Three mesh buffers and grounded scenery heights',()=>{
 // Use the same PlaneGeometry resolution and color pipeline as the mounted
 // Burrow. Exact comparison also covers normals generated from the heights.
 const build=field=>{
  const g=new T.PlaneGeometry(600,440,200,146);g.rotateX(-Math.PI/2);
  const p=g.attributes.position,uv=g.attributes.uv,colors=new Float32Array(p.count*3),c=new T.Color();
  const grass=new T.Color('#879575'),loam=new T.Color('#c0aa86'),wet=new T.Color('#596f56'),ridge=new T.Color('#8b9372');
  for(let i=0;i<p.count;i++){
   const x=p.getX(i),n=-p.getZ(i),sample=field(x,n);
   p.setY(i,sample.height);uv.setXY(i,(x+300)/6,(n+220)/6);
   c.copy(grass).lerp(loam,sample.soil*.65).lerp(wet,sample.damp*.58).lerp(ridge,sample.relief*.25);
   colors.set([c.r,c.g,c.b],i*3);
  }
  g.setAttribute('color',new T.BufferAttribute(colors,3));g.computeVertexNormals();return g;
 };
 const a=build(preIndexTerrainField(CANON,PUBLIC_COURTS,waterAt)),b=build(createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt));
 try{
  let bytes=0;
  assert.equal(a.attributes.position.count,29547);assert.equal(a.index.count/3,58400);
  for(const k of Object.keys(a.attributes)){assert.deepEqual(b.attributes[k].array,a.attributes[k].array);bytes+=a.attributes[k].array.byteLength;}
  assert.deepEqual(b.index.array,a.index.array);bytes+=a.index.array.byteLength;assert.equal(bytes,1650468);
  const prior=burrowTerrainHeightSampler(a),next=burrowTerrainHeightSampler(b);
  for(let i=0;i<10000;i++){
   const x=-300+600*((i*.61803398875)%1),n=-220+440*((i*.41421356237)%1);
   assert.equal(next(x,n),prior(x,n));
  }
 }finally{a.dispose();b.dispose();}
});


test('all thirteen mounted roofs retain their surveyed envelope with disjoint timbered gable faces',()=>{
 const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
 const start=source.indexOf('// The 16 fixed footprints'),end=source.indexOf('// The ordinary daytime gate',start);
 const mount=new Function('CANON','scene','m','posts','windows','box','roof','buildingShellPlan','hearthShellPlan',source.slice(start,end));
 const roofs=[],m=new Proxy({}, {get:(_,key)=>key});
 mount({landmarks:CANON.landmarks.filter(l=>l.id!=='BRW-04')},null,m,[],[],()=>{},(_,m,...args)=>roofs.push(args),buildingShellPlan,hearthShellPlan);
 assert.equal(roofs.length,13);
 const area=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const scene=new T.Scene(),materials={roof:new T.MeshStandardMaterial(),plaster:new T.MeshStandardMaterial(),wood:new T.MeshStandardMaterial()};
 const roofStart=source.indexOf('function roof('),roofEnd=source.indexOf('function batch(',roofStart);
 const createRoof=new Function('T','gabledRoofPlan',source.slice(roofStart,roofEnd)+'return roof;')(T,gabledRoofPlan);
 let samples=0;
 try{
 for(const [x,y,z,w,d,rise] of roofs){
  const plain=gabledRoofPlan(w,d,rise),p=gabledRoofPlan(w,d,rise,true);
  assert.deepEqual(p.positions.slice(0,24),plain.positions.slice(0,24));
  assert.deepEqual(p.uv.slice(0,16),plain.uv.slice(0,16));assert.deepEqual(p.indices.slice(0,12),plain.indices.slice(0,12));
  assert.deepEqual(p.groups,[{start:0,count:12,materialIndex:0},{start:12,count:36,materialIndex:1},{start:48,count:78,materialIndex:2}]);
  assert.equal(p.indices.length/3,42);assert(p.uv.every(Number.isFinite));
  const vertices=Array.from({length:p.positions.length/3},(_,i)=>p.positions.slice(i*3,i*3+3));
  for(const [axis,min,max] of [[0,-w/2,w/2],[1,0,rise],[2,-d/2,d/2]]){
   assert.equal(Math.min(...vertices.map(v=>v[axis])),min);assert.equal(Math.max(...vertices.map(v=>v[axis])),max);
  }
  for(const sign of [-1,1]){
   const triangles=[];let sum=0,timberArea=0;
   for(let i=12;i<p.indices.length;i+=3){
    const points=p.indices.slice(i,i+3).map(k=>vertices[k]);
    if(points[0][2]!==sign*d/2)continue;
    assert(points.every(v=>v[2]===sign*d/2&&Math.abs(v[0])<=w/2*(1-v[1]/rise)+1e-9));
    const signed=area(...points);assert(sign*signed>1e-8);sum+=Math.abs(signed)/2;
    if(i>=48)timberArea+=Math.abs(signed)/2;
    triangles.push(points);
   }
   assert.equal(triangles.length,19);
   assert(Math.abs(sum-w*rise/2)<1e-8);
   assert(timberArea/sum>.1&&timberArea/sum<.55);
   // Independent point coverage: every interior sample lies in a face;
   // no sample belongs to the strict interior of two faces.
   for(let row=1;row<32;row++)for(let col=1;col<48;col++){
    const y=rise*(row+.173)/32,half=w/2*(1-y/rise),x=half*(2*(col+.317)/48-1);
    let covered=0,strict=0;
    for(const tri of triangles){
     const edges=tri.map((a,i)=>sign*area(a,tri[(i+1)%3],[x,y]));
     if(edges.every(v=>v>=-1e-9))covered++;
     if(edges.every(v=>v>1e-9))strict++;
    }
    assert(covered>=1&&strict<=1);samples++;
   }
  }
  // Execute the actual scene roof constructor with the shipped Three classes.
  const mesh=createRoof(scene,materials,x,y,z,w,d,rise),g=mesh.geometry;
  assert.deepEqual(mesh.position.toArray(),[x,y,z]);assert(mesh.castShadow&&mesh.receiveShadow);
  assert.equal(mesh.material[0],materials.roof);assert.equal(mesh.material[1],materials.plaster);assert.equal(mesh.material[2],materials.wood);
  assert.deepEqual(g.groups,p.groups);assert.equal(g.index.count,126);
  const old=new T.BufferGeometry();
  try{
   old.setAttribute('position',new T.Float32BufferAttribute(plain.positions,3));old.setIndex(plain.indices);old.computeBoundingBox();old.computeBoundingSphere();old.computeVertexNormals();
   g.computeBoundingBox();assert(g.boundingBox.equals(old.boundingBox));assert(g.boundingSphere.equals(old.boundingSphere));
   assert.deepEqual(g.attributes.normal.array.slice(0,24),old.attributes.normal.array.slice(0,24));
   const pos=g.attributes.position,normal=g.attributes.normal;
   for(let i=8;i<pos.count;i++){assert(Math.abs(normal.getZ(i)-Math.sign(pos.getZ(i)))<1e-6);assert(Math.abs(normal.getX(i))+Math.abs(normal.getY(i))<1e-6);}
  }finally{old.dispose();}
 }
 assert.equal(samples,37882);assert.equal(scene.children.length,13);
 }finally{scene.traverse(o=>o.geometry?.dispose());Object.values(materials).forEach(mat=>mat.dispose());}
 assert(source.includes('gabledRoofPlan(w,d,rise,true)'));
 assert(source.includes('new T.Mesh(g,[m.roof,m.plaster,m.wood])'));
});

test('landmark relief index preserves footprint boundaries, live courts and unusual inputs',()=>{
 const before=preIndexTerrainField(CANON,PUBLIC_COURTS,waterAt),after=createBurrowTerrainField(CANON,PUBLIC_COURTS,waterAt);
 for(const l of CANON.landmarks)for(const dx of [-1e-8,0,1e-8])for(const dn of [-1e-8,0,1e-8])
  for(const sideX of [-1,1])for(const sideN of [-1,1]){
   const x=l.at[0]+sideX*(l.size[0]/2+46)+dx,n=l.at[1]+sideN*(l.size[1]/2+46)+dn;
   assert.deepEqual(after(x,n),before(x,n));
  }
 // Court references are deliberately live, unlike landmark snapshots.
 // The indexed case must not make a mutable court's old bounds authoritative.
 for(const landmarks of [[{at:[12,0,0],size:[4,8]}],[{at:[2000,0,0],size:[20,20]},{at:[0,0,0],size:[-1,8]}]]){
  const canon={nodes:{},routes:[],landmarks},court={x:2000,n:0,w:2,d:2},river=()=>({d:200,h:0});
  const a=preIndexTerrainField(canon,[court],river),b=createBurrowTerrainField(canon,[court],river);
  for(const x of [0,48,2000,2047])assert.deepEqual(b(x,0),a(x,0));
  court.x=0;court.w=100;
  for(const x of [0,48,2000,2047])assert.deepEqual(b(x,0),a(x,0));
  for(const [x,n] of [[NaN,0],[0,Infinity],[-Infinity,0],['3','4'],[null,0]])assert.deepEqual(b(x,n),a(x,n));
 }
});

test('landmark relief indexing removes at least 60 percent of footprint loop visits on the authored terrain grid',()=>{
 const original=readFileSync(new URL('../public/blackroot/burrow-architecture.mjs',import.meta.url),'utf8');
 const start=original.indexOf('export function createBurrowTerrainField'),end=original.indexOf('// Sample the actual PlaneGeometry',start);
 assert.ok(start>=0&&end>start);
 const source=original.slice(start,end).replace('export function','function');
 const loop='  for(let i=0;i<localLandmarks.length+liveCourts.length;i++){';
 assert.equal(source.split(loop).length,2);
 let priorVisits=0,visits=0;
 const reference=preIndexTerrainField.toString(),oldLoop='  for(const b of footprints){';
 assert.equal(reference.split(oldLoop).length,2);
 const oldFactory=new Function('visit',reference.replace(oldLoop,oldLoop+'\n   visit();')+';return preIndexTerrainField;')(()=>priorVisits++);
 const newFactory=new Function('visit',source.replace(loop,loop+'\n   visit();')+';return createBurrowTerrainField;')(()=>visits++);
 const before=oldFactory(CANON,PUBLIC_COURTS,waterAt),after=newFactory(CANON,PUBLIC_COURTS,waterAt);
 for(let j=0;j<=146;j++)for(let i=0;i<=200;i++){
  const x=Math.fround(-300+i*3),n=Math.fround(220-j*440/146);
  assert.deepEqual(after(x,n),before(x,n));
 }
 assert.ok(visits<priorVisits*.4,`expected 60 percent fewer footprint visits: ${visits}/${priorVisits}`);
});

// Independent pre-row-cache oracle from 0b5f6674. Preserve both authored maps.
function originalLimePlasterTexture(){
 const size=128,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length);
 const clamp=v=>Math.max(0,Math.min(255,Math.round(v)));
 const hash=(x,y,seed)=>{
  let h=Math.imul(x+19,374761393)^Math.imul(y+37,668265263)^Math.imul(seed,1274126177);
  h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;
 };
 const field=(cols,rows,seed)=>{
  const grid=Float64Array.from({length:cols*rows},(_,i)=>hash(i%cols,Math.floor(i/cols),seed));
  const axis=(count,i)=>{
   const p=(i+.5)*count/size,k=Math.floor(p),f=p-k;
   return [k,(k+1)%count,f*f*(3-2*f)];
  };
  const xs=Array.from({length:size},(_,i)=>axis(cols,i)),ys=Array.from({length:size},(_,i)=>axis(rows,i));
  return (x,y)=>{
   const [a,b,u]=xs[x],[c,d,v]=ys[y];
   const left=grid[c*cols+a]+(grid[c*cols+b]-grid[c*cols+a])*u;
   const right=grid[d*cols+a]+(grid[d*cols+b]-grid[d*cols+a])*u;
   return left+(right-left)*v;
  };
 };
 const clouds=field(4,4,31),trowel=field(8,16,73),grit=field(32,32,91);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const cloud=clouds(x,y),sweep=trowel(x,y),grain=grit(x,y),dust=hash(x,y,107);
  const stain=Math.max(0,.42-cloud)*24,pores=Math.max(0,.20-grain)*45;
  const value=220+(cloud-.5)*24+(sweep-.5)*9+(dust-.5)*5-stain-pores*.42;
  const height=154+(sweep-.5)*24+(grain-.5)*17+(dust-.5)*4-pores;
  const i=(y*size+x)*4;
  albedo[i]=clamp(value);albedo[i+1]=clamp(value*.966-3);albedo[i+2]=clamp(value*.88-5);albedo[i+3]=255;
  relief[i]=relief[i+1]=relief[i+2]=clamp(height);relief[i+3]=255;
 }
 return {size,albedo,relief};
}

test('lime plaster row reuse preserves every authored byte and independent ownership',()=>{
 const expected=originalLimePlasterTexture(),actual=burrowLimePlasterTexture();
 assert.equal(actual.size,expected.size);
 assert.deepEqual(actual.albedo,expected.albedo);assert.deepEqual(actual.relief,expected.relief);
 actual.albedo.fill(0);actual.relief.fill(0);
 const next=burrowLimePlasterTexture();
 assert.deepEqual(next.albedo,expected.albedo);assert.deepEqual(next.relief,expected.relief);
});
