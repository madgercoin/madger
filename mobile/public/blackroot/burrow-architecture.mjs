// Original tile roof surface. Four independently indexed faces preserve
// hard ridge/gable edges, outward winding and world-scale material density.
// The measured shell extents, height and existing collision stay unchanged.
export function gabledRoofPlan(w,d,rise){
 if(![w,d,rise].every(n=>Number.isFinite(n)&&n>0))throw RangeError('Invalid roof dimensions');
 const a=[-w/2,0,-d/2],b=[w/2,0,-d/2],c=[-w/2,0,d/2],e=[w/2,0,d/2],f=[0,rise,-d/2],g=[0,rise,d/2];
 const slope=Math.hypot(w/2,rise),positions=[],uv=[],indices=[],groups=[];
 const face=(points,coords,tri,materialIndex)=>{
  const base=positions.length/3,start=indices.length;
  points.forEach((v,i)=>{positions.push(...v);uv.push(...coords[i]);});
  indices.push(...tri.map(i=>i+base));const previous=groups.at(-1);if(previous?.materialIndex===materialIndex)previous.count+=tri.length;else groups.push({start,count:tri.length,materialIndex});
 };
 const u=d/3,v=slope/3;
 face([a,c,g,f],[[0,0],[u,0],[u,v],[0,v]],[0,1,2,0,2,3],0);
 face([b,f,g,e],[[0,0],[0,v],[u,v],[u,0]],[0,1,2,0,2,3],0);
 const end=[[0,0],[w/6,rise/3],[w/3,0]];
 face([a,f,b],end,[0,1,2],1);
 face([c,e,g],[end[0],end[2],end[1]],[0,1,2],1);
 return {positions,uv,indices,groups};
}

// Periodic overlapping clay courses, staggered joints, weathered fired
// colour and relief. Shared small texture, no new assets or geometry cost.
export function roofTileTexture(){
 const size=256,albedo=new Uint8Array(size*size*4),relief=new Uint8Array(albedo.length);
 const wrap=(x,m)=>((x%m)+m)%m;
 const hash=(x,y)=>{let n=Math.imul(x+17,374761393)^Math.imul(y+31,668265263);n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;};
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x+.5)/size,v=(y+.5)/size,py=v*8,row=Math.floor(py),fy=wrap(py,1);
  const px=u*8+(row%2)*.5,col=Math.floor(px),fx=wrap(px,1),tile=hash(wrap(col,8),wrap(row,8));
  const seam=clamp(Math.min(fx,1-fx)/.05,0,1);
  const nose=clamp(fy/.065,0,1),lap=clamp((1-fy)/.035,0,1);
  const crown=Math.sin(Math.PI*fx)**.7,grain=(hash(x,y)-.5)*12;
  const weather=4*Math.sin(2*Math.PI*(u*3+v*2));
  const shade=.54+.46*seam*nose*lap;
  const base=(118+35*tile+16*crown+weather+grain)*shade;
  const h=Math.round(25+seam*nose*lap*(70+85*crown+42*(1-fy)));
  const i=(y*size+x)*4;
  albedo.set([Math.round(base),Math.round(base*.58),Math.round(base*.41),255],i);
  relief.set([h,h,h,255],i);
 }
 return {size,albedo,relief};
}
// Render-only masonry deck under a measured raised public path. The top
// remains the existing walkable strip; no new collider or route is created.
// Hard face normals and metric UVs prevent the edge from reading as paper.
export function raisedDeckPlan(a,b,width,offset=.045,depth=.42){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==3||b.length!==3||![...a,...b,width,offset,depth].every(Number.isFinite)||width<=0||depth<=0)throw RangeError('Invalid raised deck');
 const dx=b[0]-a[0],dn=b[1]-a[1],len=Math.hypot(dx,dn);
 if(len<=0)throw RangeError('Degenerate raised deck');
 const x=-dn/len*width/2,z=-dx/len*width/2;
 const al=[a[0]+x,a[2]+offset,-a[1]+z],ar=[a[0]-x,a[2]+offset,-a[1]-z],bl=[b[0]+x,b[2]+offset,-b[1]+z],br=[b[0]-x,b[2]+offset,-b[1]-z];
 const down=p=>[p[0],p[1]-depth,p[2]],A=down(al),B=down(ar),C=down(bl),D=down(br);
 const positions=[],uv=[],indices=[];
 const face=(p,u,v)=>{const i=positions.length/3;positions.push(...p.flat());uv.push(0,0,u/3,0,u/3,v/3,0,v/3);indices.push(i,i+2,i+1,i,i+3,i+2);};
 const slope=Math.hypot(len,b[2]-a[2]);
 face([A,C,bl,al],slope,depth); // left
 face([D,B,ar,br],slope,depth); // right
 face([B,A,al,ar],width,depth); // start cap
 face([C,D,br,bl],width,depth); // end cap
 face([A,B,D,C],width,slope); // underside
 return {positions,uv,indices};
}
