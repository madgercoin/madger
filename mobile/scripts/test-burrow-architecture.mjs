import test from 'node:test';
import assert from 'node:assert/strict';
import {gabledRoofPlan,roofTileTexture,raisedDeckPlan,retainingWallTexture,sculptCliffGeometry} from '../public/blackroot/burrow-architecture.mjs';
import {CANON} from '../public/blackroot/hub-layout.mjs';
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
