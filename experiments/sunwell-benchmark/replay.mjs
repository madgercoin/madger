import * as T from '../../mobile/public/blackroot/vendor/build/three.module.js';
const output=document.querySelector('output'),button=document.querySelector('button');
const scene=new T.Scene(),camera=new T.PerspectiveCamera(48,.5,.1,360);
const renderer=new T.WebGLRenderer({antialias:false,alpha:false});
renderer.setPixelRatio(1);
const data=await fetch('sunwell.json').then(r=>{
  if(!r.ok)throw Error('Generate sunwell.json using export.mjs first');
  return r.json();
});
if(data.version!==1) throw Error('Unsupported scene schema');
renderer.setSize(data.width,data.height,false);
camera.aspect=data.width/data.height;
renderer.setClearColor(0x8faeb1);
document.body.appendChild(renderer.domElement);
const geometries=data.meshes.map(m=>{
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(m.positions,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(m.normals,3));
  g.setIndex(m.indices);
  return g;
});
const materials=new Map();
for(const o of data.objects){
  const k=o.color+o.doubleSided;
  if(!materials.has(k))materials.set(k,new T.MeshStandardMaterial({
    color:o.color, roughness:.9, side:o.doubleSided?T.DoubleSide:T.FrontSide
  }));
  const obj=new T.Mesh(geometries[o.id],materials.get(k));
  obj.position.fromArray(o.p); obj.scale.fromArray(o.s); obj.updateMatrix(); obj.matrixAutoUpdate=false;
  scene.add(obj);
}
const sun=new T.DirectionalLight(0xffe3ba,2.65);
sun.position.set(-120,150,65);
scene.add(new T.AmbientLight(0xdce9f1,.85),sun);
function draw(p){
  camera.position.fromArray(p.eye);camera.lookAt(...p.target);
  camera.fov=p.fov;camera.updateProjectionMatrix();renderer.render(scene,camera);
}
draw(data.poses[0]);
output.value='Ready';
button.disabled=false;
button.onclick=()=>{
  button.disabled=true;
  output.value='Replaying camera…';
  const intervals=[],timestamps=[];
  let frame=-data.warmup,invalid=false;
  const interrupt=()=>{invalid=true;};
  document.addEventListener('visibilitychange',interrupt);
  function tick(t){
    if(invalid||document.hidden||renderer.getContext().isContextLost()){
      output.value='Interrupted. Reload for a fresh run.';
      document.removeEventListener('visibilitychange',interrupt); return;
    }
    if(frame>=0) timestamps.push(t);
    if(frame===data.poses.length){
      document.removeEventListener('visibilitychange',interrupt);
      for(let i=1;i<timestamps.length;i++)intervals.push(timestamps[i]-timestamps[i-1]);
      intervals.sort((a,b)=>a-b);
      const percentile=q=>intervals[Math.ceil(q*intervals.length)-1];
      const result={engine:'Three.js r'+T.REVISION,fingerprint:data.fingerprint,
        width:renderer.domElement.width,height:renderer.domElement.height,samples:intervals.length,
        medianMs:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99),
        fps:1000*intervals.length/(timestamps.at(-1)-timestamps[0])};
      console.log('SUNWELL_RESULT',JSON.stringify(result));output.value=JSON.stringify(result,null,2);
      button.disabled=false;return;
    }
    draw(data.poses[frame<0?frame+data.warmup:frame]);
    frame++;requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
};
