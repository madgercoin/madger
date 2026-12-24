import test from 'node:test';
import assert from 'node:assert/strict';
import {exportScene} from './export.mjs';
import {STALLS,PUBLIC_COURTS} from '../../mobile/public/blackroot/hub-layout.mjs';
import {sunwellEstablishing} from '../../mobile/public/blackroot/cinematic-timeline.mjs';
import * as T from '../../mobile/public/blackroot/vendor/build/three.module.js';
const data=exportScene();

test('export is reproducible and bench primitives are safe for both clients',()=>{
  assert.equal(data.fingerprint,exportScene().fingerprint);
  assert.equal(data.meshes.length,10);
  for(const g of data.meshes){
    const n=g.positions.length/3;
    assert(Number.isInteger(n)&&n>0&&n<65535);
    assert.equal(g.normals.length,n*3);
    assert(g.normals.every(Number.isFinite)&&g.positions.every(Number.isFinite));
    assert.equal(g.indices.length%3,0);
    assert(g.indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<n));
  }
  for(const o of data.objects){
    assert(o.p.length===3&&o.p.every(Number.isFinite));
    assert(o.s.length===3&&o.s.every(s=>Number.isFinite(s)&&s>0));
    assert(/^#[0-9a-f]{6}$/i.test(o.color));
    assert(data.meshes[o.id]);
  }
});
test('measured market and stalls retain coordinates and camera track',()=>{
  assert.equal(data.objects.length,405);
  assert.equal(data.objects.filter(o=>o.doubleSided).length,STALLS.length);
  const court=PUBLIC_COURTS.find(c=>c.id==='BRW-01');
  const corners=data.meshes[data.objects[0].id].positions;
  assert.equal(Math.max(...corners.map(Math.abs)),court.w/2);
  for(const [x,n,w,d] of STALLS){
    assert(data.objects.some(o=>o.id===0&&o.p[0]===x&&o.p[2]===-n&&o.s[0]===w&&o.s[2]===d));
  }
  assert.equal(data.poses.length,390);
  for(const [i,p] of data.poses.entries()){
    const {eye,target,fov}=sunwellEstablishing.sample(i/30);
    assert.deepEqual(p,{eye,target,fov});
  }
});
test('camera handedness preserves screen position of the east stalls and courtyard',()=>{
  const reflect=v=>new T.Vector3(v[0],v[1],-v[2]);
  const aspect=data.width/data.height,view=new T.PerspectiveCamera(45,aspect,.1,360);
  for(const p of data.poses){
    const fwd=reflect(p.target).sub(reflect(p.eye)).normalize();
    const right=new T.Vector3(0,1,0).cross(fwd).normalize();
    const up=fwd.clone().cross(right);
    view.position.fromArray(p.eye);view.lookAt(...p.target);view.fov=p.fov;
    view.updateProjectionMatrix();view.updateMatrixWorld();
    for(const point of [[0,0,0],[19,1,-25],[28,1,20]]){
      const v=reflect(point).sub(reflect(p.eye)),z=v.dot(fwd);
      if(z<=.1)continue;
      const half=z*Math.tan(p.fov*Math.PI/360);
      const projected=new T.Vector3(...point).project(view);
      assert(Math.abs(projected.x-v.dot(right)/(half*aspect))<1e-8);
      assert(Math.abs(projected.y-v.dot(up)/half)<1e-8);
    }
  }
});

test('alternate viewport gets a distinct fingerprint and invalid dimensions are rejected',()=>{
  const handset=exportScene(1080,2340);
  assert.notEqual(handset.fingerprint,data.fingerprint);
  assert.equal(handset.width,1080); assert.equal(handset.height,2340);
  assert.throws(()=>exportScene(-1,200));
});
