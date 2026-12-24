import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as T from '../public/blackroot/vendor/build/three.module.js';
globalThis.window??={};
const {ForestRenderer}=await import('../public/blackroot/renderer.mjs');
const source=readFileSync(new URL('../public/blackroot/renderer.mjs',import.meta.url),'utf8');
const presets=JSON.parse(readFileSync(new URL('../public/blackroot/world-presets.json',import.meta.url),'utf8'));
// Exercise the actual course-owner wrapper and production terrain construction.
function terrainCourseFixture(){
 const renderer=Object.create(ForestRenderer.prototype),scene=new T.Scene();
 const ground=new T.PlaneGeometry(100,205,56,96);ground.rotateX(-Math.PI/2);
 ground.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(ground.attributes.position.count*3),3));
 const material=new T.MeshStandardMaterial();
 const terrain=new T.Mesh(ground,material),noUpdate={update(){}};
 const light=()=>({intensity:0,position:new T.Vector3(),target:{position:new T.Vector3()},color:new T.Color()});
 scene.fog=new T.FogExp2();scene.background=new T.Color();
 Object.assign(renderer,{scene,terrain,ground:{normalScale:new T.Vector2()},stone:{normalScale:new T.Vector2()},soilTint:new T.Color(),worldPresets:presets,stats:{},budget:{scenery:0},sceneryQuality:.44,scanBatches:[],trees:{count:0},shafts:{count:0},cavernVault:noUpdate,ruins:noUpdate,backdrop:noUpdate,hemi:light(),sun:light(),fill:light(),gpu:{toneMappingExposure:1}});
 const owner={renderer,setCourse(course){this.forwarded=course;}};
 const start=source.indexOf('  const setCourse=scene.setCourse.bind(scene);'),end=source.indexOf('  const previousDispose=',start);
 assert.ok(start>=0&&end>start);
 new Function('scene',source.slice(start,end))(owner);
 const draw=(route='main',travel=64,majorPath)=>{renderer.run={route,majorPath,mode:'running',time:1};renderer.scans(travel);return ground.attributes.position.array.slice();};
 return {renderer,owner,draw,version:()=>ground.attributes.position.version,dispose(){ground.dispose();material.dispose();}};
}
test('same-anchor course replacement regenerates the exact gap geometry and does not redraw identical gap topology',()=>{
 const a=terrainCourseFixture(),fresh=terrainCourseFixture();
 try{
  const first=[];a.owner.setCourse(first);const before=a.draw(),version=a.version();
  const next=[{kind:'gap',route:'main',d:70,lane:0}];
  a.owner.setCourse(next);const after=a.draw();fresh.owner.setCourse(next);
  assert.ok(after.some((v,i)=>v!==before[i]),'new course must cut its gap even at an unchanged terrain anchor');
  assert.deepEqual(after,fresh.draw(),'reused renderer must equal a fresh scene');
  assert.equal(a.owner.forwarded,next);assert.equal(a.renderer.course,next);
  assert.ok(a.version()>version);const current=a.version();
  const identical=[{kind:'gap',route:'main',d:70,lane:0},{kind:'coin',route:'main',d:74,lane:1}];
  a.owner.setCourse(identical);
  assert.deepEqual(a.draw(),after);assert.equal(a.version(),current,'non-geometric course changes must not upload terrain');
  // Callers may reuse course objects; the retained topology must be a snapshot.
  identical[0].d=78;a.owner.setCourse(identical);const moved=a.draw();fresh.owner.setCourse(identical);
  assert.notDeepEqual(moved,after);assert.deepEqual(moved,fresh.draw());
  a.owner.setCourse([]);assert.deepEqual(a.draw(),before,'removed gap must restore the previous surface');
 }finally{a.dispose();fresh.dispose();}
});
test('same-anchor recovered minor route without majorPath refreshes the matching road family',()=>{
 const a=terrainCourseFixture(),fresh=terrainCourseFixture();
 try{
  a.owner.setCourse([]);fresh.owner.setCourse([]);
  const root=a.draw('mosswalk',480),deep=a.draw('crystal-vein',480);
  assert.ok(root.some((v,i)=>v!==deep[i]),'inferred family must invalidate stale rootway geometry');
  assert.deepEqual(deep,fresh.draw('crystal-vein',480));
  const version=a.version();assert.deepEqual(a.draw('ancient-vault',480),deep);assert.equal(a.version(),version);
  const legacy=a.draw('hollow',480);assert.notDeepEqual(legacy,deep);assert.deepEqual(legacy,fresh.draw('hollow',480));
 }finally{a.dispose();fresh.dispose();}
});
