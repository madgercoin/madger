// From the repository, run node experiments/sunwell-benchmark/export.mjs
import * as T from '../../mobile/public/blackroot/vendor/build/three.module.js';
import {STALLS, PUBLIC_COURTS} from '../../mobile/public/blackroot/hub-layout.mjs';
import {marketCanopyPlan, marketDisplayPlan} from '../../mobile/public/blackroot/market-display.mjs';
import {sunwellMasonryProfiles} from '../../mobile/public/blackroot/burrow-water.mjs';
import {sunwellEstablishing} from '../../mobile/public/blackroot/cinematic-timeline.mjs';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export function exportScene(width=540,height=1080) {
  if(![width,height].every(v=>Number.isSafeInteger(v)&&v>=240&&v<=8192)) throw Error('Invalid framebuffer dimensions');
  const meshes=[],objects=[],poses=[];
  const mesh=(g)=>{
    const p=g.attributes.position;
    if(!g.attributes.normal) g.computeVertexNormals();
    meshes.push({positions:Array.from(p.array),normals:Array.from(g.attributes.normal.array),
      indices:g.index?Array.from(g.index.array):Array.from({length:p.count},(_,i)=>i)});
    g.dispose();
    return meshes.length-1;
  };
  function add(id,p,color,s=[1,1,1],doubleSided=false) {
    objects.push({id,p,s,color,doubleSided});
  }
  const block=mesh(new T.BoxGeometry());
  const court=PUBLIC_COURTS.find(c=>c.id==='BRW-01');
  add(mesh(new T.PlaneGeometry(court.w,court.d).rotateX(-Math.PI/2)),
    [court.x,court.h+.065,-court.n],'#b0a48e');
  const profiles=sunwellMasonryProfiles();
  for(const profile of [profiles.basin,profiles.pedestal])
    add(mesh(new T.LatheGeometry(profile.map(v=>new T.Vector2(...v)),64)),[0,0,0],'#c5b390');
  for(const [y,r] of [[.7675,3.42],[2.13,.80]])
    add(mesh(new T.CircleGeometry(r,48).rotateX(-Math.PI/2)),[0,y,0],'#33888c');
  const canopies=new Map(),wood='#875534';
  STALLS.forEach(([x,n,w,d],i)=>{
    add(block,[x,.55,-n],wood,[w,1.1,d]);
    for(const side of [-1,1]){
      for(const other of [-1,1])
        add(block,[x+other*(w/2-.25),1.85,-n+side*(d/2-.25)],wood,[.16,3.7,.16]);
      add(block,[x,3.67,-n+side*(d/2-.25)],wood,[w-.34,.15,.15]);
    }
    const key=[w,d].join(',');
    if(!canopies.has(key)){
      const plan=marketCanopyPlan(w,d),g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(plan.positions,3));
      g.setIndex(plan.indices);
      canopies.set(key,mesh(g));
    }
    add(canopies.get(key),[x,0,-n],['#b97951','#4a836c','#c9ad66','#6f8e9d'][i%4],[1,1,1],true);
  });
  const goods=marketDisplayPlan();
  for(const [id,items] of [[block,goods.boxes],[mesh(new T.SphereGeometry(1,12,8)),goods.produce],
    [mesh(new T.CylinderGeometry(.8,1,1,12)),goods.pots],[mesh(new T.CylinderGeometry(.6,1,1,6)),goods.leaves]])
    for(const {p,c,s} of items) add(id,p,c,s);
  // One camera pose per rendered frame so both renderers submit identical samples.
  for(let i=0;i<sunwellEstablishing.duration*30;i++){
    const {eye,target,fov}=sunwellEstablishing.sample(i/30);
    poses.push({eye,target,fov});
  }
  const data={version:1,width,height,warmup:60,meshes,objects,poses};
  const fingerprint=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return {...data,fingerprint};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const args=process.argv.slice(2);
  if(args.length!==0&&args.length!==2) throw Error('Specify width and height together');
  const data=exportScene(...args.map(Number));
  writeFileSync(new URL('sunwell.json',import.meta.url),JSON.stringify(data));
  console.log(data.fingerprint, data.objects.length,'objects',data.poses.length,'poses');
}
