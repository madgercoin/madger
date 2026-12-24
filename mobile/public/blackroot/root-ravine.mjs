/**
 * Walking Root Crossing • Canopy Guide
 * Static art only. Distances are metres, coordinates here are [east, height,
 * north]. The vertex writer converts to Three's negative-Z north. The caller
 * owns the scene, lighting, traversal rules and all resource disposal.
 */
export function buildRavine(T,scene){
 const group=new T.Group();group.name='Walking Root Crossing';scene.add(group);
 let seed=0x7e418a2b;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const mix=(a,b,t)=>a+(b-a)*t,span=(a,b)=>mix(a,b,rand()),pick=a=>a[Math.floor(rand()*a.length)];
 const {sin,cos,PI,hypot}=Math,tau=2*PI;
 const plus=(a,b,t=1)=>[a[0]+t*b[0],a[1]+t*b[1],a[2]+t*b[2]];
 const delta=(a,b)=>plus(a,b,-1);
 const unit=a=>{const k=1/(hypot(...a)||1);return [a[0]*k,a[1]*k,a[2]*k];};
 const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
 const cache=new Map(),shade=h=>{if(!cache.has(h))cache.set(h,new T.Color(h));return cache.get(h);};
 const route=[[-80,0],[-20,0],[-20,-30],[10,-30],[45,-30],[80,0]];
 const segments=[...route.slice(1).map((p,i)=>[route[i],p]),[[-20,0],[-20,38.4]],[[-20,38.4],[-10,38.4]]]
  .map(([[x,n],[a,b]])=>[x,n,a-x,b-n,1/((a-x)**2+(b-n)**2)]);
 // Distance to the road segments, with the two collinear pairs merged.
 // This also runs for every ground texel, so keep the hot loop allocation-free.
 function clearance(x,n){
  const dx=x+20,dz=n+30,t=Math.min(1,Math.max(0,((x-45)*35+dz*30)/2125));
  const ex=x-45-35*t,ez=dz-30*t;
  const west=Math.max(0,dx),vertical=Math.max(0,-dz,n-38.4);
  const south=Math.max(0,-dx,x-45),hut=Math.max(0,-dx,x+10);
  return Math.sqrt(Math.min(west*west+n*n,dx*dx+vertical*vertical,south*south+dz*dz,
   ex*ex+ez*ez,hut*hut+(n-38.4)**2));
 }
 const land=(x,n)=>x>=-80&&x<=80&&Math.abs(n)<=60&&(x<=10||x<=20&&n>=30||x>=45);
 const avoid=(x,n)=>hypot(x,n-38.4)<8||hypot(x-7.5,n+32.5)<1.9||hypot(x-48.5,n+32.5)<1.9;
 // Indexed geometry is merged by material and region. Keep separable banks,
 // bridge meshes and woodland sectors for distance and frustum culling.
 const batches=new Map();
 const solid=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
 const light=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
 let batch;
 function select(name,material=solid){
  if(!batches.has(name))batches.set(name,{p:[],c:[],uv:[],idx:[],material});
  batch=batches.get(name);
 }
 function point([x,y,n],hex,gain=1){
  const col=shade(hex),k=batch.p.length/3;
  batch.p.push(x,y,-n);batch.c.push(col.r*gain,col.g*gain,col.b*gain);return k;
 }
 function tri(a,b,c){batch.idx.push(a,c,b);}
 function quad(a,b,c,d){tri(a,b,c);tri(a,c,d);}
 function panel(a,b,c,d,color,lum=1){
  quad(point(a,color,lum*.84),point(b,color,lum*.84),point(c,color,lum),point(d,color,lum));
 }
 function join(lo,hi,sides){
  for(let j=0;j<sides;j++){const k=(j+1)%sides;quad(lo+j,lo+k,hi+k,hi+j);}
 }
 // Parallel transport avoids visible flips on twisting roots and curved stays.
 function tube(path,radii,col,sides=6,flute=.09,caps=false){
  let prev,radial;
  for(let i=0;i<path.length;i++){
   const dir=unit(delta(path[Math.min(i+1,path.length-1)],path[Math.max(0,i-1)]));
   const tangent=unit(cross(dir,radial||(Math.abs(dir[1])>.82?[1,0,0]:[0,1,0])));
   radial=unit(cross(tangent,dir));
   const r=Array.isArray(radii)?radii[i]:radii,first=batch.p.length/3;
   for(let j=0;j<sides;j++){
    const a=j*tau/sides,grain=sin(j*4.47+i*.33),dist=r*(1+flute*grain);
    const p=plus(plus(path[i],radial,cos(a)*dist),tangent,sin(a)*dist);
    point(p,col,(.84+.15*grain)*(.96+.20*(p[1]-path[i][1])/(r||1)));
   }
   if(i)join(prev,first,sides);
   if(caps&&(i===0||i===path.length-1)){
    const k=point(path[i],col,1.1);
    for(let j=0;j<sides;j++){
     const a=first+j,b=first+(j+1)%sides;
     if(i)tri(k,a,b);else tri(k,b,a);
    }
   }
   prev=first;
  }
 }
 const beam=(a,b,r,c,sides=5)=>tube([a,b],r,c,sides,.035,true);
 // Faceted moss, foliage, stones and luminous glass. Shade from cool
 // undersides into sunlit tips rather than repeating a single solid tint.
 function crown([x,y,n],rx,h,rn,col,sides=6){
  const phase=rand()*tau,base=point([x,y-h,n],col,.36);
  const lo=base+1,hi=lo+sides;
  for(let j=0;j<2;j++)for(let k=0;k<sides;k++){
   const a=phase+(k+j*.28)*tau/sides,r=(j?.83:.94)*span(.85,1.13);
   point([x+rx*r*cos(a),y+h*((j?.46:-.34)+span(-.13,.13)),n+rn*r*sin(a)],col,(j?1.05:.60)*span(.84,1.15));
  }
  const top=point([x+rx*.08,y+h,n-rn*.07],col,1.28);
  for(let k=0;k<sides;k++){
   const l=(k+1)%sides;
   tri(base,lo+k,lo+l);quad(lo+k,hi+k,hi+l,lo+l);tri(top,hi+l,hi+k);
  }
 }
 function leaf([x,y,n],a,len,w,lift,col){
  const dx=cos(a),dn=sin(a),h=y+lift*.67+len*.16;
  const mid=[x+dx*len*.53,h,n+dn*len*.53];
  const root=point([x,y,n],col,.46),ridge=point(mid,col,1.15);
  const left=point(plus(mid,[-dn,-.44,dx],w),col,.81),right=point(plus(mid,[dn,-.58,-dx],w),col,.91);
  const tip=point([x+dx*len,y+lift,n+dn*len],col,1.3);
  tri(root,left,ridge);tri(left,tip,ridge);tri(root,ridge,right);tri(ridge,tip,right);
 }
 // Ground colour is sampled in world coordinates so the trail and patches
 // of shade continue across the exact rectangular collision boundaries.
 function texture(size,pixels){
  const map=new T.DataTexture(pixels,size,size,T.RGBAFormat);
  map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;map.generateMipmaps=true;
  map.wrapS=map.wrapT=T.RepeatWrapping;map.colorSpace=T.SRGBColorSpace;map.needsUpdate=true;return map;
 }
 const size=512,pixels=new Uint8Array(size*size*4);
 for(let v=0;v<size;v++)for(let u=0;u<size;u++){
  const x=160*(u+.5)/size-80,n=120*(v+.5)/size-60,k=(u+v*size)*4;
  const mottling=sin(.58*x+.5*sin(n))*cos(.76*n)+.44*sin(2.1*n+.86*x)+.25*sin(4*x-2*n);
  const gap=x>=-10&&x<=0?Math.abs(n-38.4):Infinity;
  const d=Math.min(clearance(x,n),gap)+.14*mottling+span(-.085,.085);
  const path=Math.max(0,Math.min(1,2.7-1.26*d)),sun=.92+.11*sin(.27*x+.08*n)*cos(.43*n);
  const grain=span(-11,11)+9*mottling;
  const tread=10*cos(4*d)*Math.max(0,1-d/2.5);
  const t=(x*x+(n-38.4)**2)<65?.93:path;
  pixels[k]=Math.max(0,mix(79,181+tread,t)*sun+grain);
  pixels[k+1]=Math.max(0,mix(116,143+tread,t)*sun+grain);
  pixels[k+2]=Math.max(0,mix(59,94+tread,t)*sun+grain*.79);
  pixels[k+3]=255;
 }
 const ground=new T.MeshLambertMaterial({vertexColors:true,map:texture(size,pixels)});
 ground.map.wrapS=ground.map.wrapT=T.ClampToEdgeWrapping;
 function platform(name,x0,x1,n0,n1,y,col=0xffffff,mat=ground){
  select(name,mat);
  for(const [x,n] of [[x0,n0],[x0,n1],[x1,n1],[x1,n0]]){
   point([x,y,n],col);batch.uv.push((x+80)/160,(n+60)/120);
  }
  quad(0,1,2,3);
 }
 platform('West ridge',-80,10,-60,60,0);
 platform('West spur',10,20,30,60,0);
 platform('East shelf',45,80,-60,60,0);
 platform('Rescue ledge',15,41,-52,-42,-8,0xe2d69a);
 platform('Chasm floor',-80,80,-60,60,-18,0x173f42,solid);
 const rock=[0x41514c,0x43544d,0x556259,0x536057,0x5f6050];
 const moss=[0x7e9a47,0x779944,0x477f45,0x9aa841,0x488754];
 const bark=[0x78492f,0x90593a,0x603f2e,0x664430,0x854e31];
 const gold=0xd3a05a,ember=0xffd38a;
 function cliff(a,b,h){
  const count=Math.ceil(hypot(b[0]-a[0],b[1]-a[1])/3);
  const at=(t,y)=>[mix(a[0],b[0],t/count),y,mix(a[1],b[1],t/count)];
  panel(at(0,-18),at(count,-18),at(count,h),at(0,h),0x36413b);
  for(let j=0;j<count;j++){
   const [x,,n]=at(j+.5,h),r=span(1.35,2.15),y=h-span(.45,1.52);
   tube([[x+span(-.5,.5),-18,n],[x,-12,n],[x+.3,-6+h*.58,n-.3],[x,y,n]],
    [r*1.3,r,r*.84,r*.74],pick(rock),7,.22,true);
   crown([x,y,n],r*.78,.4,r*.8,pick(moss));
   if(h===0&&j%2===0){
    const tip=span(2,6),sx=x+span(-.4,.4);
    tube([[x,-.12,n],[sx,y-.7,n],[x+.22,-tip,n+.5]],[.15,.10,.019],0x544429,4);
    for(let k=0;k<6;k++)leaf([mix(sx,x+.22,k/6),mix(y-.7,-tip,k/6),n+.5*k/6],2.4*k,.52,.17,-.36,pick(moss));
   }
  }
 }
 select('Ravine banks');
 cliff([10,-60],[10,30],0);cliff([10,30],[20,30],0);cliff([20,30],[20,60],0);cliff([45,-60],[45,60],0);
 select('Rescue ledge basalt');
 cliff([15,-52],[41,-52],-8);cliff([41,-52],[41,-42],-8);cliff([41,-42],[15,-42],-8);cliff([15,-42],[15,-52],-8);
 for(const [x,n] of [[-80,-60],[-80,60],[80,-60],[80,60]]){
  const end=x<0?(n<0?10:20):45;
  panel([x,-18,n],[end,-18,n],[end,0,n],[x,0,n],0x314139);
 }
 for(const x of [-80,80])panel([x,-18,-60],[x,-18,60],[x,0,60],[x,0,-60],0x314139);
 // The mist lives below the walk deck. A continuous density texture keeps
 // its edges away from the rescue platform and the open approach.
 const haze=new Uint8Array(128*128*4);
 for(let j=0;j<128;j++)for(let i=0;i<128;i++){
  const k=(i+j*128)*4,x=tau*i/128,z=tau*j/128;
  haze[k]=119;haze[k+1]=193;haze[k+2]=181;
  haze[k+3]=Math.floor(138+56*cos(2*x+sin(3*z))+25*sin(4*z+x)+17*cos(6*x+7*z));
 }
 const mist=new T.MeshBasicMaterial({map:texture(128,haze),vertexColors:true,transparent:true,opacity:.51,depthWrite:false,side:T.DoubleSide,forceSinglePass:true});
 for(let i=0;i<3;i++){
  select('Hollow mist '+i,mist);const y=-15+3*i;
  for(const [x,n] of [[7,-60],[7,60],[48,60],[48,-60]]){
   point([x,y,n],0xffffff);batch.uv.push(x/36+i*.34,n/43+i*.64);
  }
  quad(0,1,2,3);
 }
 function lamp(x,y,n,r=.24){
  const old=batch;
  beam([x,y-r*1.36,n],[x,y-r,n],r*.94,0x674a37,6);
  tube([[x,y+r,n],[x,y+1.52*r,n],[x,y+1.94*r,n]],[1.33*r,.68*r,.23*r],0x805335,6,0,true);
  for(let k=0;k<4;k++){
   const dx=r*.79*cos(k*PI/2),dn=r*.79*sin(k*PI/2);
   tube([[x+dx,y-r,n+dn],[x+dx,y+r,n+dn]],r*.08,0x4f4635,4);
  }
  select('Amber windows and wick light',light);
  tube([[x,y-r,n],[x,y,n],[x,y+r,n]],[r*.78,r*.94,r*.78],ember,8,0);
  batch=old;
 }
 // The forked wood runs below a continuous walking surface. Its root ribs
 // and two side stays never cross the central two metres on the open span.
 for(const n of [-30,-10,10]){
  const open=n===-30;
  select(open?'South crossing • braided deck':'Closed roots '+n);
  const wood=open?[0xa56539,0xba8049,0x8f562c,0xab703b]:[0x624a34,0x714936,0x79583b];
  panel([10,-.073,n-1.97],[10,-.073,n+1.97],[45,-.073,n+1.97],[45,-.073,n-1.97],0x593c26);
  for(let k=0;k<8;k++){
   const pts=[],r=[];
   for(let j=0;j<=27;j++){
    const t=j/27,u=k+.5,w=(k===0||k===7)?0:.048*sin(t*14+k*.94);
    pts.push([10+35*t,-.263+.017*cos(21*t+k*1.7),n-2+.5*u+w]);r.push(k===0||k===7?.25:.269);
   }
   tube(pts,r,wood[k%4],8,.03);
  }
  for(let k=0;k<6;k++){
   const pts=[],rad=[];
   for(let j=0;j<=24;j++){
    const t=j/24,theta=t*tau*1.26+k*tau/6;
    pts.push([10+t*35,-1.16-(open?.46:1.12)*sin(PI*t)+.27*sin(theta),n+1.27*cos(theta)]);
    rad.push(.46+.09*sin(13*t+k)+.27*Math.abs(2*t-1)**6);
   }
   tube(pts,rad,pick(bark),7,.11,true);
  }
  for(let i=0;i<24;i++){
   const x=10.4+i*1.47;
   const pts=[];
   for(let j=0;j<=8;j++)pts.push([x+.11*sin(j*1.83+i),-.021+.012*sin(j+i*4),n-1.96+.49*j]);
   tube(pts,i%4===0?.05:.029,i%4===0?0xa17a48:0x795138,4,.12);
  }
  for(const side of [-1,1]){
   const edge=n+side*1.81;
   const rail=[];
   for(let i=0;i<=40;i++){
    const t=i/40,arch=Math.abs(cos(t*PI*5));
    rail.push([10+35*t,.74+.39*arch*arch,edge+side*.043*sin(t*28)]);
   }
   tube(rail,.081,open?0x916134:0x624737,6,.13);
   for(let i=0;i<=5;i++){
    const x=10+i*7,high=(i===0||i===5),y=high?1.69:1.22;
    tube([[x,-.84,edge-side*.19],[x+.17,.29,edge],[x,y,edge]],[.225,.15,.11],0x654532,7,.16,true);
    for(const dy of [-.12,0,.12])beam([x+.024,1+dy,edge],[x+.024,1.078+dy,edge],.161,open?gold:0xb34c37,6);
    if(open&&high)lamp(x,y+.25,edge,.215);
    if(!high&&open)lamp(x,y+.14,edge,.123);
    if(i<5){
     const a=i*8,b=(i+1)*8;
     tube([rail[a],[x+2,.31,edge],[x+3.5,.17,edge],[x+5,.31,edge],rail[b]],.043,open?0xb8975c:0x996342,4);
     for(let j=1;j<4;j++){
      const px=x+1.75*j,base=[px,.04,edge],top=rail[a+j*2];
      tube([base,top],.039,0x775134,4);
      for(let l=0;l<4;l++)leaf([px,span(.12,.5),edge],l*2.4+.33*i,.38,.095,span(-.1,.27),pick(moss));
     }
    }
   }
   for(let j=0;j<15;j++){
    const x=10.6+j*2.35,ht=span(.72,4.5);
    tube([[x,-.01,edge],[x+.2,-.5,edge+.19*side],[x-.23,-ht*.67,edge+.24*side],[x,-ht,edge+.2*side]],
     [.11,.134,.059,.014],pick(moss),4,.05);
    for(let k=0;k<6;k++)leaf([x+.11*cos(k*.95),-.11-ht*k*.14,edge+side*.18],k*2.4,.44,.124,-.28,pick(moss));
   }
  }
  if(!open)for(const x of [10.35,44.65]){
   for(const sign of [-1,1]){
    beam([x,.17,n+sign*1.68],[x,1.35,n-sign*1.68],.116,0x8f553b,6);
    for(const j of [.17,.5,.83]){
     const at=t=>[x,mix(.17,1.35,t),n+sign*1.68*(1-2*t)];
     beam(at(j-.041),at(j+.041),.131,0xdd5c40,6);
    }
   }
   crown([x,.775,n],.24,.23,.26,gold,6);
  }
 }
 select('Guide anchors');
 for(const x of [7.5,48.5]){
  const n=-32.5;
  tube([[x,-.053,n],[x,.12,n],[x,.49,n]],[.54,.5,.31],0x526056,8,.04,true);
  beam([x,.39,n],[x,.5,n],.385,0xb08648,8);
  lamp(x,.79,n,.21);
 }
 // Timber guide house. Its entrance faces the path from the west.
 select('Guide house');
 const hn=38.4,oak=0x694330,cream=0xc69861;
 function box(x,y,n,w,h,d,col){
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
  const p=(i,dy)=>[x+corners[i%4][0]*w/2,y+dy,n+corners[i%4][1]*d/2];
  for(let i=0;i<4;i++)panel(p(i,0),p(i+1,0),p(i+1,h),p(i,h),col);
  panel(p(0,h),p(3,h),p(2,h),p(1,h),col);
 }
 box(0,-.08,hn,9,.57,8.4,0x5b594c);
 for(let j=0;j<10;j++)box(0,.49+j*.35,hn,8.64,.342,8,pick([0xad7145,0xb17b50,0xb68255]));
 for(const sx of [-1,1]){
  const x=4.35*sx;
  tri(point([x,3.89,hn-4],cream),point([x,3.89,hn+4],cream),point([x,6.77,hn],cream));
  for(const s of [-1,1]){
   beam([x,.25,hn+s*4],[x,4.05,hn+s*4],.24,oak,8);
   beam([x,.25,hn+s*1.48],[x,4.05,hn+s*1.48],.176,oak,8);
   beam([x,3.82,hn+s*4.8],[x,6.9,hn],.186,oak,7);
   beam([x,2.8,hn+s*4],[x,3.96,hn+s*2.88],.126,oak);
  }
  beam([x,3.94,hn-4.12],[x,3.94,hn+4.12],.21,oak,8);
  beam([x,3.94,hn],[x,6.9,hn],.17,oak);
  for(let j=0;j<10;j++){
   const at=(t,dx,h=0)=>[dx,6.88-3.15*t+.57*Math.sin(t*PI)*-.55+h,hn+sx*4.97*t];
   for(let i=0;i<13;i++){
    const a=j/10,b=a+span(.106,.122),u=-5.16+i*.797,v=u+.798;
    const tint=pick([0x366762,0x456f63,0x356258,0x395f54,0x597760]);
    panel(at(a,u),at(a,v),at(b,v,.061),at(b,u,.061),tint);
    panel(at(b,u,-.08),at(b,v,-.08),at(b,v,.061),at(b,u,.061),0x28483c);
   }
  }
  beam([-5.28,3.64,hn+sx*4.93],[5.28,3.64,hn+sx*4.93],.18,oak,7);
 }
 beam([-5.27,6.86,hn],[5.27,6.86,hn],.24,0x693f29,8);
 for(const side of [-1,1]){
  const n=hn+side*2.72;
  box(-4.37,1.24,n,.17,1.7,1.6,oak);
  select('Amber windows and wick light',light);box(-4.47,1.35,n,.04,1.47,1.37,ember);
  select('Guide house');
  for(let j=-1;j<=1;j++){
   box(-4.53,1.26,n+j*.70,.12,1.60,.081,oak);
   box(-4.53,1.32+.72*(j+1),n,.12,.087,1.45,oak);
  }
  box(-4.56,1.16,n,.38,.14,1.85,oak);lamp(-4.71,2.64,hn+side*1.38,.215);
 }
 for(let i=0;i<9;i++)box(-4.4,.4,hn+(i-4)*.251,.2,2.73,.246,i%2?0x624532:0x725038);
 for(let i=0;i<3;i++)box(-4.58,.57+i*1.17,hn,.16,.18,2.51,oak);
 for(let i=0;i<3;i++)box(-5.5-i*.39,0,hn,1.87,.45-.145*i,3.2+i*.22,0x876446);
 crown([-4.72,1.57,hn+.79],.12,.12,.12,0xe9bb62);
 box(1.86,4,hn+1.85,1.07,3.31,.94,0x655b4d);box(1.86,7.31,hn+1.85,1.34,.32,1.23,0x544a40);
 const treeGreens=[0x346349,0x427b51,0x4e8055,0x356c58,0x6a9046,0x477947,0x65954d];
 // Multi-tier crowns, fluted trunks and uneven spreading buttresses. Keep
 // the entire large canopy away from the camera corridor, even on bends.
 const trees=[];
 function giant(x,n,h,phase,ancient){
  const r=h*.059,color=pick(bark),canopy=pick(treeGreens),lean=span(-1.22,1.22);
  const axis=t=>[x+r*.37*sin(t*8+phase)+t*lean,h*t,n+r*.47*cos(t*7.4+phase)];
  const trunk=[0,.08,.28,.49,.62,.82,1].map(axis);
  tube(trunk,[1.67,1.16,.79,.67,.55,.33,.07].map(v=>r*v),color,10,.185);
  for(let i=0;i<6;i++){
   const a=phase+i*2.39996,dx=cos(a),dn=sin(a);
   const toe=span(2.65,4.2)*r;
   tube([axis(.16),[x+dx*r,h*.077,n+dn*r],[x+dx*toe*.6,.34,n+dn*toe*.6],[x+dx*toe,-.12,n+dn*toe]],
    [r*.58,r*.53,r*.34,.08],color,5,.08);
   if(i%2===0)crown([x+dx*toe*.54,.37,n+dn*toe*.54],r*.85,r*.36,r*.7,pick(moss),5);
  }
  const vines=[];
  for(let j=0;j<=15;j++){
   const f=j/15,a=phase+f*7.3,t=.07+.58*f;
   vines.push(plus(axis(t),[cos(a),0,sin(a)],r*(1.18-.62*f)));
  }
  tube(vines,.079*r,0x587537,4,.11);
  for(let j=0;j<15;j+=2)leaf(vines[j],phase+j*.48,.75,.22,.19,pick(moss));
  for(let j=0;j<4;j++){
   const a=phase+j*2.39,dx=cos(a),dn=sin(a),t=.45+.096*j,d=r*span(3.7,5.15);
   const heel=plus(axis(t),[dx,.23,dn],d*.6);
   const top=plus(axis(t+.14),[dx,.18,dn],d);
   tube([axis(t-.061),heel,top],[.39*r,.24*r,.084*r],color,5,.15);
   const rad=r*span(2.95,4.35);
   crown(top,rad,rad*.66,rad*.94,canopy,8);
   crown(plus(top,[.69*dx,.16,.77*dn],rad),rad*.63,rad*.39,rad*.55,pick(treeGreens),6);
   if(ancient&&j<2){
    for(let k=0;k<3;k++){
     const head=plus(heel,[dx,.4,dn],.55*k),drop=span(2,5.2);
     const end=plus(head,[.35,-drop,.11]);
     tube([head,plus(head,[-.16,-.43*drop,.26]),end],[.087,.05,.012],0x527044,4);
     for(let l=0;l<7;l++)leaf(plus(end,[-.31,drop,-.1],l/7),a+l*2.42,.46,.165,-.19,pick(moss));
    }
   }
  }
  crown(axis(.98),r*4.3,3.3*r,r*4.2,pick(treeGreens),9);
  crown(plus(axis(1),[r,1.85*r,r]),3.75*r,2*r,3.1*r,pick(treeGreens),7);
 }
 for(let trial=0;trial<950&&trees.length<75;trial++){
  const x=span(-78,78),n=span(-57,57);
  if(!land(x,n)||!land(x-3.2,n)||!land(x+3.2,n)||!land(x,n-3.2)||avoid(x,n))continue;
  if(clearance(x,n)<10.6||hypot(x,n-38.4)<10.8||trees.some(([a,b])=>hypot(x-a,n-b)<9.6))continue;
  if(Math.abs(Math.abs(n)-10)<5&&x>-2&&x<57)continue;
  trees.push([x,n]);select('High canopy '+Math.floor((x+80)/35)+'/'+Math.floor((n+60)/40));
  giant(x,n,span(12,22),rand()*tau,trees.length%3===0);
 }
 function bloom(x,y,n,tone,s){
  const top=[x+s*.12,y+s,n];
  tube([[x,y,n],top],[s*.049,s*.029],0x49703c,3);
  for(let i=0;i<5;i++)leaf(top,i*tau/5+.07*x,.27*s,.128*s,.068*s,tone);
  crown([top[0],top[1]+.056*s,n],s*.107,s*.101,s*.11,0xfab94b,4);
 }
 const petals=[0xf8ca5f,0xe88278,0xebae67,0xa991d8,0xffedbe,0x9bc9ec];
 function bush(x,n,r,flower){
  const root=[x,-.02,n],tint=pick(moss);
  for(let i=0;i<3;i++){
   const a=i*2.399+x,h=r*span(.5,1),o=[x+r*.52*cos(a),h,n+r*.52*sin(a)];
   tube([root,[x,.44*h,n],o],[.103*r,.083*r,.032*r],pick(bark),4);
   crown(o,r*.68,r*.49,r*.67,tint,5);
   if(flower)bloom(o[0],o[1]+.34*r,o[2],flower,r*.35);
  }
 }
 function fern(x,n,s){
  const base=[x,.019,n],phase=rand()*tau;
  for(let k=0;k<10;k++){
   const a=phase+k*2.4,t=k/10;
   leaf(base,a,s*(1.12-.7*t),s*span(.11,.27),s*(.12+.65*t),pick(moss));
  }
 }
 function grass(x,n,h){
  for(let k=0;k<4;k++){
   const a=k*2.4+x,dx=.21*cos(a),dn=.21*sin(a),c=pick(moss);
   tri(point([x+dx*.36,-.006,n+dn*.36],c,.6),point([x+dx*.36-dn*.44,-.006,n+dn*.36+dx*.44],c,.56),point([x+dx,h*span(.61,1.28),n+dn],c,1.29));
  }
 }
 function lowSector(x,n){select('Groundcover '+Math.floor((x+80)/45)+'/'+Math.floor((n+60)/45));}
 for(let i=0;i<625;i++){
  const x=span(-79,79),n=span(-59,59);
  if(!land(x,n)||avoid(x,n)||clearance(x,n)<3.5||!land(x+1.15,n)||!land(x-1.15,n))continue;
  lowSector(x,n);
  if(i%4===0)bush(x,n,span(.57,1.39),i%8===0?pick(petals):0);
  else if(i%4===1){
   const r=span(.58,1.36);
   crown([x,.14,n],r,r*.81,r*.92,pick(rock),7);
   crown([x+.06,r*.62,n],r*.77,r*.33,r*.71,pick(moss),6);
  }else fern(x,n,span(.39,1.15));
 }
 // A more detailed foreground ribbon flanks both paths without placing
 // plants in their walkable centres. Occasional flat stone flags hint at
 // the old guide road underneath the leaf litter.
 for(const [a,b,u,v] of segments){
  const len=hypot(u,v);
  for(let l=.49;l<len;l+=1.02){
   const px=a+u*l/len,pn=b+v*l/len;
   if(!land(px,pn))continue;
   lowSector(px,pn);
   if(rand()<.44&&land(px+1,pn)&&land(px-1,pn)){
    const w=span(.19,.44);
    crown([px+span(-.79,.79),.001,pn+span(-.66,.66)],w,.027,w*.8,pick([0xac865b,0xcaab7d,0xbe9d72]),5);
   }
   for(const side of [-1,1]){
    const d=side*span(1.78,2.97),x=px+v*d/len,n=pn-u*d/len;
    if(!land(x,n)||clearance(x,n)<1.72||avoid(x,n)||!land(x+.5,n)||!land(x-.5,n))continue;
    grass(x,n,span(.17,.42));
    const k=rand();
    if(k<.23)fern(x,n,span(.43,.74));
    else if(k<.4){
     const color=pick(petals);
     for(let j=0;j<2;j++)bloom(x+.23*cos(j*PI),0,n+.12*j,color,span(.29,.57));
    }else if(k<.6)crown([x,.03,n],.31,.17,.24,pick(rock),5);
   }
  }
 }
 // Irregular ledges and hanging leaves soften the hard boundary of the
 // collision shelf. Keep the bridge approaches and rescue area unobstructed.
 select('Hanging gardens');
 for(const [x,sign,lo,hi] of [[10,1,-59,29],[20,1,32,59],[45,-1,-59,59]]){
  for(let n=lo;n<hi;n+=span(3.1,5.3)){
   if([-30,-10,10].some(k=>Math.abs(n-k)<3.2))continue;
   const r=span(.78,1.72),h=-span(1.2,6),a=x+sign*.94;
   crown([a,h,n],span(1.3,1.95),1.14,r*1.72,pick(rock),6);
   crown([a+.27*sign,h+.68,n],1.53,.59,r*1.31,pick(moss),6);
   const edge=x+sign*span(.76,1.44);
   crown([edge,-.49,n],1.14,.5,r+.32,pick(moss),6);
   const tip=span(1.94,4.52);
   tube([[edge,-.39,n],[edge+1.03*sign,-.74,n],[edge+1.09*sign,-tip,n+.47]],[.19,.11,.026],0x587238,4);
   for(let k=0;k<8;k++)leaf([edge+1.08*sign,mix(-.76,-tip,k/8),n+.47*k/8],k*2.4,.72,.26,-.45,pick(moss));
  }
 }
 // Distant canopy is a vertical silhouette beyond the walk limits. It has
 // no horizontal surface across the ravine, including at its far ends.
 for(const side of [-1,1])for(const east of [false,true]){
  select('Forest skyline '+(east?'east':'north')+' '+side);
  const limit=east?76:98,edge=side*(east?97:75);
  const at=(d,y,offset=0)=>east?[edge+offset,y,d]:[d,y,edge+offset];
  let prev=at(-limit,6);
  for(let i=0;i<27;i++){
   const d=mix(-limit,limit,i/27),next=mix(-limit,limit,(i+1)/27);
   const z=7+sin(.063*next+side)*2.38+span(-1.5,1.5);
   panel(at(d,-19),at(next,-19),at(next,z),prev,0x396450);prev=at(next,z);
   const x=mix(d,next,rand()),y=span(10,22),o=span(-3,3);
   tube([at(x,-4,o),at(x+.44,y,o)],[1.02,.48],0x3c5345,4);
   crown(at(x,y,o),6.75,span(4.4,7.1),6.19,pick(treeGreens),6);
   crown(at(next,z,o-side*3),6.07,3.83,5.98,pick(treeGreens),5);
  }
 }
 // Local planting and timber details at the guide house.
 select('Guide house');
 for(const side of [-1,1]){
  const n=hn+side*4.07;
  for(const x of [-2,2]){
   box(x,1.31,n,1.92,1.68,.19,oak);
   select('Amber windows and wick light',light);
   box(x,1.43,n+side*.11,1.62,1.41,.07,ember);select('Guide house');
   box(x,1.37,n+side*.18,.13,1.52,.11,oak);
   box(x,2.09,n+side*.18,1.72,.11,.11,oak);
   box(x,1.25,n+side*.18,2.12,.15,.32,oak);
   bush(x,.77*side+n,.73,pick(petals));
  }
  beam([0,.41,n],[0,3.98,n],.16,oak,6);
  fern(-5.28,hn+side*2.68,1.02);
  fern(-4.93,hn+side*3.79,.98);
  bush(-5.58,hn+side*4.52,.93,pick(petals));
 }
 // Amber seed motes hang low under the crowns and over the mist. They are
 // single tiny triangles sharing one emissive batch, not individual lights.
 select('Drifting pollen',light);
 for(let i=0;i<440;i++){
  const x=span(-76,77),n=span(-57,57),y=land(x,n)?span(.38,6.2):span(-8.7,2.6),s=span(.011,.04);
  tri(point([x-s,y,n],ember),point([x+s,y,n+.012],ember),point([x,y+2*s,n+.017],0xffe8aa));
 }
 for(const [name,b] of batches){
  if(!b.idx.length)continue;
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(b.p,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(b.c,3));
  if(b.uv.length)geo.setAttribute('uv',new T.Float32BufferAttribute(b.uv,2));
  geo.setIndex(b.idx);geo.computeVertexNormals();geo.computeBoundingSphere();
  const mesh=new T.Mesh(geo,b.material);mesh.name=name;
  mesh.receiveShadow=b.material===ground||b.material===solid;
  mesh.castShadow=b.material===solid&&!name.startsWith('Groundcover')&&!name.startsWith('Forest skyline');
  group.add(mesh);
 }
 return group;
}
