import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/blackroot/vendor/build/three.module.js';
import {CavernVault} from '../public/blackroot/cavern-vault.mjs';

const materials=()=>({
 map:new T.Texture(),normalMap:new T.Texture(),
 roughnessMap:new T.Texture(),normalScale:new T.Vector2(.7,.7)
});
const run=(route,mode='paused')=>({
 board:'overgrown',route,mode,distance:350,
 routeStart:140,routeEnd:450,routeSide:1
});
test('real volumetric cave vault spans the course without entering playable lanes',()=>{
 const scene=new T.Scene(),vault=new CavernVault(scene,materials());
 try{
  const s=run('deep'),snapshot=structuredClone(s);
  vault.update(s,350,()=>0,()=>0);
  assert.deepEqual(s,snapshot,'visual-only geometry may not alter game state');
  assert(vault.mesh.visible && vault.triangles>=4000);
  const positions=vault.mesh.geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    for(const coordinate of [positions.getX(i),positions.getY(i),positions.getZ(i)])
      assert(Number.isFinite(coordinate));
  }
  const radial=vault.radial;
  const first=positions;
  const left=first.getX(0),right=first.getX(radial),crown=first.getY(radial/2);
  assert(left<-7.5 && right>7.5 && crown>7,'tunnel must cover the entire running corridor');
  const before=positions.getY(radial/2);
  vault.update(s,366,()=>0,()=>0);
  assert.notEqual(positions.getY(radial/2),before,'rock strata must update as the camera moves');
  assert.equal(positions.getZ(0),23,'local near vault end retains its original anchor');
  const nearEnd=positions.getZ(0)+vault.mesh.position.z;
  assert(nearEnd>=23 && nearEnd<25.52,'near vault end remains behind the camera');
 }finally{vault.dispose();}
});
test('cavern hides outside underground routes and inside secret chambers',()=>{
 const scene=new T.Scene(),vault=new CavernVault(scene,materials());
 try{
  for(const route of ['main','rootway','ridge','gearworks']){
    vault.update(run(route),300,()=>0,()=>0);assert.equal(vault.mesh.visible,false,route);
  }
  vault.update(run('mudslide'),510,()=>0,()=>0);
  assert(vault.mesh.visible);
  vault.update(run('mudslide','chamber'),510,()=>0,()=>0);
  assert(!vault.mesh.visible);
 }finally{vault.dispose();}
});

test('cavern rows and formations remain world anchored between and across rebuilds',()=>{
 const scene=new T.Scene(),vault=new CavernVault(scene,materials());
 const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1;
 const offset=(_s,d)=>Math.sin(d/39)*2;
 const s={...run('crystal-vein'),id:'first',seed:7},snapshot=structuredClone(s);
 const start=130*2.52+23;
 const p=vault.mesh.geometry.attributes.position,uv=vault.mesh.geometry.attributes.uv,
   color=vault.mesh.geometry.attributes.color;
 const rowWidth=vault.radial+1;
 const worldVertex=(i,travel)=>new T.Vector3().fromBufferAttribute(p,i).add(vault.mesh.position).add(new T.Vector3(curve(travel),0,-travel));
 const near=(a,b)=>assert(Math.abs(a-b)<.00003,`${a} != ${b}`);
 try{
  const a=start+.2,b=start+1.9,c=start+2.7;
  vault.update(s,a,offset,curve);
  const initial=p.array.slice(),initialUV=uv.array.slice(),initialColor=color.array.slice(),version=p.version;
  const v=worldVertex(rowWidth*5+12,a);
  const stone=vault.formations.stone,quartz=vault.formations.quartz;
  const matrix=stone.instanceMatrix.array.slice(),matrixVersion=stone.instanceMatrix.version;
  const worldInstances=(mesh,travel)=>Array.from({length:mesh.count},(_,i)=>{
   const m=new T.Matrix4();mesh.getMatrixAt(i,m);
   return new T.Vector3().setFromMatrixPosition(m).add(mesh.position).add(new T.Vector3(curve(travel),0,-travel));
  });
  const initialInstances=[stone,quartz].map(mesh=>worldInstances(mesh,a));
  assert(stone.count>0);assert(quartz.count>0);
  vault.update(s,b,offset,curve);
  assert.equal(p.version,version);assert.deepEqual(p.array,initial);
  assert.equal(stone.instanceMatrix.version,matrixVersion);assert.deepEqual(stone.instanceMatrix.array,matrix);
  assert.deepEqual(stone.position,vault.mesh.position);assert.deepEqual(quartz.position,vault.mesh.position);
  const w=worldVertex(rowWidth*5+12,b);near(v.x,w.x);near(v.y,w.y);near(v.z,w.z);
  vault.update(s,c,offset,curve);
  assert(p.version>version);
  for(const [index,mesh] of [stone,quartz].entries()){
   const current=worldInstances(mesh,c);
   const shared=initialInstances[index].filter(v=>current.some(w=>v.distanceTo(w)<.00003));
   // Only the window edges may add/remove formations; the shared interior
   // cannot slide or change position when the vault advances a world row.
   assert(shared.length>=initialInstances[index].length-4);
  }
  for(let j=1;j<=vault.longitudinal;j++)for(let i=0;i<rowWidth;i++){
   const old=(j*rowWidth+i),now=((j-1)*rowWidth+i);
   near(initial[old*3]+curve(start),p.getX(now)+curve(start+2.52));
   near(initial[old*3+1],p.getY(now));
   near(initial[old*3+2]-start,p.getZ(now)-(start+2.52));
   assert.equal(initialUV[old*2+1],uv.getY(now));
   assert.equal(initialColor[old*3],color.getX(now));
   assert.equal(initialColor[old*3+1],color.getY(now));
   assert.equal(initialColor[old*3+2],color.getZ(now));
  }
  assert.deepEqual(s,snapshot);
  const lastVersion=p.version;
  vault.update({...s,mode:'chamber'},c,offset,curve);assert(!vault.mesh.visible);
  vault.update(s,c,offset,curve);assert(vault.mesh.visible);assert(p.version>lastVersion);
  const nextVersion=p.version;
  vault.update({...s,id:'second'},c,offset,curve);assert(p.version>nextVersion);
 }finally{vault.dispose();}
});

test('all six cavern routes retain world positions across 30 successive row boundaries, no run mutation',()=>{
 const scene=new T.Scene(),vault=new CavernVault(scene,materials());
 const curve=d=>Math.sin(d/76)*.8+Math.sin(d/185)*1.1,offset=(_s,d)=>Math.sin(d/39)*2;
 const p=vault.mesh.geometry.attributes.position,uv=vault.mesh.geometry.attributes.uv,col=vault.mesh.geometry.attributes.color,w=vault.radial+1;
 let checks=0;
 try{
  for(const route of ['deep','mudslide','crystal-vein','ancient-vault','hollow','grotto']){
   const s={...run(route,'running'),id:route,seed:7},snap=structuredClone(s);
   for(let r=100;r<130;r++){
    const a=r*2.52+23+.2,b=r*2.52+23+1.9,c=(r+1)*2.52+23+.2;
    vault.update(s,a,offset,curve);
    const pa=p.array.slice(),ca=col.array.slice(),ua=uv.array.slice(),ver=p.version,ax=vault.mesh.position.x+curve(a),az=vault.mesh.position.z-a;
    vault.update(s,b,offset,curve);
    assert.equal(p.version,ver);assert.deepEqual(p.array,pa);
    assert.deepEqual(vault.formations.stone.position,vault.mesh.position);
    assert.deepEqual(vault.formations.quartz.position,vault.mesh.position);
    vault.update(s,c,offset,curve);
    const cx=vault.mesh.position.x+curve(c),cz=vault.mesh.position.z-c;
    for(let j=1;j<=vault.longitudinal;j++)for(let i=0;i<w;i++){
     const old=j*w+i,now=(j-1)*w+i;
     assert(Math.abs(pa[old*3]+ax-p.getX(now)-cx)<.00004);
     assert.equal(pa[old*3+1],p.getY(now));
     assert(Math.abs(pa[old*3+2]+az-p.getZ(now)-cz)<.00004);
     assert.equal(ua[old*2+1],uv.getY(now));assert.equal(ca[old*3],col.getX(now));checks++;
    }
   }
   assert.deepEqual(s,snap);
  }
  assert.equal(checks,413280);
 }finally{vault.dispose();}
});
