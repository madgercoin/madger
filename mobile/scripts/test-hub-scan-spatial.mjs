import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
const source=fs.readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
const begin=source.indexOf('function scannedTrees('),end=source.indexOf('export function marketAmbientContactPlan(',begin);
assert(begin>=0&&end>begin);
const scannedTrees=new Function('T',source.slice(begin,end)+'\nreturn scannedTrees;')(T);
test('hub scans use shared full-resolution assets with independently cullable spatial bounds',()=>{
 const asset=new T.Group(),tree=new T.Mesh(new T.BoxGeometry(2,8,2),new T.MeshStandardMaterial());tree.position.y=4;asset.add(tree);
 const placements=[{p:[0,0,-12],angle:.3,height:12},{p:[9,0,-25],angle:1.1,height:8},{p:[140,0,15],angle:2.3,height:10},{p:[-125,0,20],angle:.5,height:13}];
 const scene=new T.Scene();assert.equal(scannedTrees(scene,asset,placements),3);
 const rows=scene.children.flatMap(mesh=>Array.from({length:mesh.count},(_,i)=>{const mat=new T.Matrix4();mesh.getMatrixAt(i,mat);return mat.toArray().join(',');})).sort();
 const bounds=new T.Box3().setFromObject(asset),size=bounds.getSize(new T.Vector3()),center=bounds.getCenter(new T.Vector3()),base=new T.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z),o=new T.Object3D();
 const expected=placements.map(p=>{o.position.set(...p.p);o.rotation.set(0,p.angle,0);o.scale.setScalar(p.height/size.y);o.updateMatrix();return Array.from(new Float32Array(new T.Matrix4().multiplyMatrices(o.matrix,base).multiply(tree.matrixWorld).elements)).join(',');}).sort();
 assert.deepEqual(rows,expected);
 for(const mesh of scene.children){assert.equal(mesh.geometry,tree.geometry);assert.equal(mesh.material,tree.material);assert.equal(mesh.frustumCulled,true);}
 const camera=new T.PerspectiveCamera(58,1,.1,360);camera.lookAt(0,0,-1);camera.updateMatrixWorld();scene.updateMatrixWorld();
 const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
 assert.equal(scene.children.filter(mesh=>frustum.intersectsObject(mesh)).reduce((n,mesh)=>n+mesh.count,0),2);
});


test('scanned leaves retain their full geometry and textures with depth-tested cutout rendering',()=>{
 const asset=new T.Group(),leafTexture=new T.Texture(),barkTexture=new T.Texture();
 const leaves=new T.MeshStandardMaterial({map:leafTexture,transparent:true,side:T.DoubleSide,depthWrite:false});
 const bark=new T.MeshStandardMaterial({map:barkTexture,side:T.DoubleSide});
 const foliage=new T.Mesh(new T.PlaneGeometry(4,8),leaves),trunk=new T.Mesh(new T.BoxGeometry(1,8,1),bark);
 foliage.position.y=trunk.position.y=4;asset.add(foliage,trunk);
 const scene=new T.Scene(),placements=[{p:[0,0,-12],angle:.3,height:12},{p:[140,0,15],angle:2.3,height:10}];
 assert.equal(scannedTrees(scene,asset,placements),4);
 assert.equal(leaves.alphaTest,.16);assert.equal(leaves.transparent,false);
 assert.equal(leaves.depthWrite,true);assert.equal(leaves.alphaToCoverage,true);
 assert.equal(leaves.side,T.DoubleSide);assert.equal(leaves.map,leafTexture);assert.equal(leaves.opacity,1);
 assert.equal(bark.alphaTest,0);assert.equal(bark.transparent,false);assert.equal(bark.map,barkTexture);
 for(const original of [foliage,trunk]){
  const batches=scene.children.filter(mesh=>mesh.geometry===original.geometry);
  assert.equal(batches.length,2);assert.equal(batches.reduce((count,mesh)=>count+mesh.count,0),placements.length);
  for(const mesh of batches)assert.equal(mesh.material,original.material);
 }
});
