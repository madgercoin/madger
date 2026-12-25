/* Streamed, GPU-instanced PBR backdrop for the existing MADGER 3D world.
 * Noninteractive: never reads/writes gameplay, collisions, routes or saves.
 * Stable absolute-distance placement and soft edges prevent scenery popping.
 * One outdoor sky draw + one mapped far-bank draw, with a mobile LOD cap.
 */
import * as T from './vendor/build/three.module.js';

const SKY=Object.freeze({
  forest:{zenith:'#29506a',middle:'#86afb6',horizon:'#d9d4b2',cloud:'#e4e9d6'},
  ruins:{zenith:'#354d63',middle:'#a3ac9d',horizon:'#dfcaab',cloud:'#d8ddcc'},
});
const clamp=v=>Math.max(0,Math.min(1,v));
const smooth=v=>{const x=clamp(v);return x*x*(3-2*x);};
const hash=n=>{const v=Math.sin(n*127.13+37.7)*43758.5453;return v-Math.floor(v);};
export const BACKDROP_INSTANCE_LIMIT=20;
export function bankVisibility(distance,far=149) {
  if(!Number.isFinite(distance)||distance<=-24||distance>=far)return 0;
  return smooth((far-distance)/24);
}
export function canopyFade(ahead) {
  if(!Number.isFinite(ahead))return 0;
  // Fade new trees only at the far horizon. Close trees keep their full
  // physical size until they are safely behind the camera, never shrink away.
  return ahead<=-24?0:smooth((96-ahead)/16);
}
export function canopyWind(time,distance,phase=0) {
  if(![time,distance,phase].every(Number.isFinite))return 0;
  return .028*Math.sin(time*.79+distance*.083+phase)
    +.010*Math.sin(time*1.61+distance*.027+phase*.7);
}
// A single UV'd sloped terrain shell: no blocky stack silhouettes, collision
// surfaces or physics proxies. Artfully irregular, deterministic and bounded.
function hillGeometry() {
  // More sampled crest and erosion normals retain a readable near/mid/far silhouette.
  // Still a single bounded instanced PBR draw and outside all gameplay lanes.
  const g=new T.PlaneGeometry(2,2,30,18);
  g.rotateX(-Math.PI/2);
  const p=g.attributes.position,uv=g.attributes.uv;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i);
    const shoulder=Math.pow(Math.max(0,1-Math.abs(x)),.62);
    // Uneven eroded crests instead of a repeated triangular mound silhouette.
    const ridge=.46+.20*Math.sin(x*7.7+z*1.2)+.11*Math.sin(x*16.9-z*2.1)
      +.075*Math.cos(x*25.1+z*6.1);
    const erosion=.04*Math.sin(x*15.4+z*12.2)*Math.cos(z*9.1-x*7.7);
    const y=Math.max(0,shoulder*(ridge+erosion));
    p.setY(i,y);uv.setXY(i,(x+1)*2.3,(z+1)*2.3);
  }
  p.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();
  // Slope-driven exposed rock and vegetated shoulders share the existing
  // indexed PBR draw. No new material groups or silhouette/collision changes.
  const normal=g.attributes.normal,colors=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
    const exposed=smooth((.82-normal.getY(i))*2.6)*smooth(y*5);
    const weather=.5+.5*Math.sin(x*13.1+z*9.7)*Math.cos(z*6.2-x*5.4);
    const moss=.86+.13*weather,rock=.93+.07*weather;
    colors[i*3]=moss+(rock+.025-moss)*exposed;
    colors[i*3+1]=moss+.035+(rock-.035-moss-.035)*exposed;
    colors[i*3+2]=moss-.035+(rock-.025-moss+.035)*exposed;
  }
  g.setAttribute('color',new T.BufferAttribute(colors,3));return g;
}
export class LivingBackdrop {
  constructor(scene,stonePbr) {
    this.scene=scene;
    this.skyGeometry=new T.SphereGeometry(138,48,18);
    this.skyGeometry.setAttribute('color',new T.Float32BufferAttribute(
      new Float32Array(this.skyGeometry.attributes.position.count*3),3));
    this.sky=new T.Mesh(this.skyGeometry,new T.MeshBasicMaterial({
      vertexColors:true,side:T.BackSide,depthTest:false,depthWrite:false,fog:false
    }));
    this.sky.name='LIVING_WORLD_LAYERED_SKY';this.sky.renderOrder=-200;
    scene.add(this.sky);
    this.hills=new T.InstancedMesh(hillGeometry(),new T.MeshStandardMaterial({
      ...stonePbr,color:'#adb4a1',vertexColors:true,roughness:.97,metalness:0,envMapIntensity:.3
    }),BACKDROP_INSTANCE_LIMIT);
    this.hills.name='LIVING_WORLD_PBR_HILLS';
    this.hills.count=0;this.hills.frustumCulled=false;
    this.hills.castShadow=false;this.hills.receiveShadow=false;
    this.hills.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.matrix=new T.Matrix4();this.position=new T.Vector3();
    this.rotation=new T.Quaternion();this.scale=new T.Vector3();
    this.euler=new T.Euler();this.scratchColor=new T.Color();
    this.high=new T.Color();this.mid=new T.Color();
    this.low=new T.Color();this.cloud=new T.Color();
    this.skyBiome=null;this.lastSkyTime=-Infinity;
    // A fixed sphere never changes direction or elevation. Cache the static
    // cloud coordinates and per-palette gradient weights once, in doubles to
    // preserve the exact previous Float32 upload at every animation sample.
    const p=this.skyGeometry.attributes.position;
    this.skySamples=new Float64Array(p.count*6);
    for(let i=0;i<p.count;i++){
      const elevation=clamp((p.getY(i)/138+.07)*1.7),k=i*6;
      this.skySamples[k]=Math.atan2(p.getZ(i),p.getX(i));
      this.skySamples[k+1]=elevation;
      this.skySamples[k+2]=smooth(elevation*1.7);
      this.skySamples[k+3]=smooth((elevation-.38)*1.36);
      this.skySamples[k+4]=smooth((elevation-.16)*5)*smooth((.82-elevation)*4);
      this.skySamples[k+5]=Math.sin(elevation*15)*.8;
    }
    this.skyBase=new Float64Array(p.count*3);this.skyPalette=null;
    this.hills.setColorAt(0,new T.Color('#ffffff')); // shader variant prewarm
    scene.add(this.hills);
    this.stats={landforms:0,skyAnimated:false,skyVisible:false,skyColorUpdates:0};
    this.update({biome:'forest',travel:0,time:0,centre:()=>0,quality:1});
  }
  colorSky(biome,time) {
    const palette=SKY[biome]||SKY.forest;
    this.high.set(palette.zenith);this.mid.set(palette.middle);
    this.low.set(palette.horizon);this.cloud.set(palette.cloud);
    const c=this.skyGeometry.attributes.color,samples=this.skySamples,base=this.skyBase;
    if(this.skyPalette!==palette){
      for(let i=0;i<c.count;i++){
        const k=i*6,j=i*3;
        this.scratchColor.copy(this.low).lerp(this.mid,samples[k+2]);
        this.scratchColor.lerp(this.high,samples[k+3]);
        base[j]=this.scratchColor.r;base[j+1]=this.scratchColor.g;base[j+2]=this.scratchColor.b;
      }
      this.skyPalette=palette;
    }
    const drift=time*.032,finiteTime=Number.isFinite(time);
    for(let i=0;i<c.count;i++){
      const k=i*6,j=i*3,direction=samples[k],elevation=samples[k+1],cloudBand=samples[k+4];
      this.scratchColor.setRGB(base[j],base[j+1],base[j+2]);
      // Wispy cloud banks move slowly, coherently, without new textures,
      // per-pixel noise shaders or costly transparent planes over the phone.
      // Vertices outside the cloud band have exactly zero cloud opacity.
      // Preserve malformed-time behavior for direct diagnostic calls.
      if(cloudBand!==0||!finiteTime){
        const wave=Math.sin(direction*10.0+drift+samples[k+5])
          *Math.sin(direction*4.4-time*.017+elevation*19);
        const opacity=cloudBand*smooth((wave+.3)*1.7)*.29;
        this.scratchColor.lerp(this.cloud,opacity);
      }
      c.setXYZ(i,this.scratchColor.r,this.scratchColor.g,this.scratchColor.b);
    }
    c.needsUpdate=true;this.stats.skyColorUpdates++;
  }
  update({biome='forest',travel=0,time=0,centre=()=>0,banks=null,quality=1,chamber=false,landforms=true}={}) {
    const outdoor=!chamber&&(biome==='forest'||biome==='ruins');
    this.sky.visible=outdoor;this.hills.visible=outdoor&&landforms;
    this.stats.skyVisible=outdoor;
    if(!outdoor){this.hills.count=0;this.stats.landforms=0;
      this.stats.skyAnimated=false;return;}
    const clock=Number.isFinite(time)?time:0,d=Number.isFinite(travel)?travel:0;
    this.sky.position.set(centre(d),1,0);
    if(this.skyBiome!==biome||Math.abs(clock-this.lastSkyTime)>.17){
      this.colorSky(biome,clock);this.skyBiome=biome;this.lastSkyTime=clock;
    }
    this.stats.skyAnimated=Number.isFinite(clock)&&clock!==0;
    // The custom regional boards supply their own banks. They retain the sky
    // but never generate or upload the hidden default hill instances.
    if(!landforms){this.hills.count=0;this.stats.landforms=0;return;}
    const end=quality<.65?109:149;
    const start=Math.floor((d-24)/24),stop=Math.ceil((d+end+24)/24);
    let count=0;
    for(let n=start;n<=stop&&count<BACKDROP_INSTANCE_LIMIT;n++){
      const position=n*24,forward=position-d,fade=bankVisibility(forward,end);
      if(fade<.035)continue;
      const boundary=banks?.(position),center=boundary?0:centre(position);
      for(const side of [-1,1]){
        const seed=n*71+side*17+(biome==='ruins'?89:13);
        const r=hash(seed),r2=hash(seed+11);
        const width=8.5+r*3.4,height=7.1+r2*4.4,depth=14+r2*4;
        // At least nine metres from the playable centerline even after yaw.
        const x=boundary?boundary[side<0?0:1]+side*(19+r*3.1):center+side*(22+r*3.1);
        this.position.set(x,-.45,d-position);
        this.euler.set(0,(r-.5)*.15,0);
        this.rotation.setFromEuler(this.euler);
        this.scale.set(width*fade,height*fade,depth*fade);
        this.matrix.compose(this.position,this.rotation,this.scale);
        this.hills.setMatrixAt(count,this.matrix);
        this.scratchColor.set(biome==='ruins'?'#a5a392':'#779187');
        this.scratchColor.multiplyScalar(.86+r*.19);
        this.hills.setColorAt(count,this.scratchColor);
        count++;
        if(count>=BACKDROP_INSTANCE_LIMIT)break;
      }
    }
    this.hills.count=count;
    this.hills.instanceMatrix.needsUpdate=true;
    this.hills.instanceColor.needsUpdate=true;
    this.stats.landforms=count;
  }
  dispose() {
    for(const mesh of [this.sky,this.hills]){
      this.scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();
      mesh.dispose?.();
    }
  }
}
