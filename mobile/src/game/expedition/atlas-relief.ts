// Illustrated underlay only. It owns no pins, route geometry, travel state or hit regions.
// Coordinates use the same north-up projection as the atlas. The artwork between pins
// is interpretive, never used to infer a path, height, distance or access condition.
type Ink = CanvasRenderingContext2D;
type Point = [number,number];
type Viewport = {width:number;height:number;scale:number;cx:number;cy:number};
export function drawAtlasRelief(g:Ink, view:Viewport){
 const {width:w,height:h,cx,cy,scale:s}=view;
 if(![w,h,s,cx,cy].every(Number.isFinite)||s<=0||w<1||h<1)return;
 const zoom=s>1;
 let seed=31942;
 const roll=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const X=(v:number)=>w/2+(v-cx)*s, Y=(v:number)=>h/2+(cy-v)*s;
 const inside=(x:number,y:number,r:number)=>x>-r&&x<w+r&&y>-r&&y<h+r;
 const blend=(x:number,y:number,r:number,c:string,d:string)=>{
  const p=g.createRadialGradient(x,y,0,x,y,r);p.addColorStop(0,c);p.addColorStop(1,d);return p;
 };
 const fill=(c:string|CanvasGradient,...points:Point[])=>{
  g.beginPath();g.moveTo(...points[0]);for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
  g.closePath();g.fillStyle=c;g.fill();
 };
 const arc=(x:number,y:number,r:number,c:string)=>{
  g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=c;g.fill();
 };
 const stroke=(c:string,size:number,...points:Point[])=>{
  g.beginPath();g.moveTo(...points[0]);for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
  g.lineWidth=size;g.strokeStyle=c;g.stroke();
 };
 g.save();
 g.lineJoin='round';g.lineCap='round';
 g.fillStyle='#13353b';g.fillRect(0,0,w,h);
 // Folds of forest, snow country, amber highlands and the low blue delta.
 const wash:[number,number,number,string][]=[
  [-142,113,290,'#455957'],[-104,-47,142,'#96533a'],[-170,-18,98,'#633f36'],
  [5,65,183,'#42735b'],[77,169,135,'#21694d'],[58,86,111,'#4b7856'],
  [164,23,123,'#9d824e'],[223,30,110,'#ab7254'],[2,-4,83,'#7a824e'],
  [-44,211,155,'#8c9da4'],[202,160,116,'#58577a'],[118,-168,215,'#13506a'],
  [16,-82,85,'#226262'],[46,-34,45,'#507961']
 ];
 for(const [x,y,r,c] of wash){
  g.fillStyle=blend(X(x),Y(y),r*s,c,c+'00');g.fillRect(0,0,w,h);
 }
 // Nested irregular rings suggest relief without asserting survey contours.
 for(let i=0;i<54;i++){
  const mx=-305+roll()*656,my=-251+roll()*612,r=15+roll()*50,phase=roll()*6.28;
  const x=X(mx),y=Y(my);
  if(!inside(x,y,1.4*r*s))continue;
  for(let j=0;j<4;j++){
   g.beginPath();
   for(let k=0;k<=42;k++){
    const a=k/42*Math.PI*2,rad=(r-j*r*.138)*s*(1+.17*Math.sin(a*3+phase)+.091*Math.cos(7*a+phase*2)+.04*Math.sin(13*a+phase));
    const tx=x+Math.cos(a)*rad,ty=y+Math.sin(a)*rad*.69;
    if(k===0)g.moveTo(tx,ty);else g.lineTo(tx,ty);
   }
   g.closePath();g.strokeStyle='#fbefc11c';g.lineWidth=zoom?.78:.52;g.stroke();
   if(!j){g.fillStyle=i%2?'#f6be6a08':'#03161414';g.fill();}
  }
 }
 // Hand-cut ridge silhouettes with southwest scree and snow caps.
 const mountain=(mx:number,my:number,size:number,ice:boolean)=>{
  const x=X(mx),y=Y(my),r=s*size;
  if(!inside(x,y,r*1.45))return;
  g.save();g.translate(x,y);g.scale(r,r);
  const tip:Point=[-.14,-1],tint=ice?'#869e9c':'#ba8154';
  fill('#061b2580',[-1.05,.09],tip,[1.17,.05],[.56,.28],[-.51,.2]);
  fill(ice?'#2b4651':'#492f31',[-1,0],[-.59,-.4],[-.42,-.47],tip,[.17,-.68],[.3,-.63],[.58,-.26],[.96,0],[.36,-.055],[.06,.05],[-.34,-.07]);
  fill(tint,[-1,0],[-.59,-.4],[-.42,-.47],tip,[-.085,-.69],[-.21,-.47],[-.11,-.32],[-.28,-.33],[-.49,-.06],[-.43,-.24],[-.68,-.085]);
  fill(ice?'#dde5c9':'#eebb72',tip,[-.42,-.47],[-.32,-.55],[-.29,-.48],[-.16,-.65],[-.1,-.58],[.015,-.73],[.16,-.63]);
  fill('#10283777',tip,[.19,-.5],[.12,-.53],[.45,-.17],[.18,-.3],[-.11,-.56]);
  stroke('#f3dda372',.025,[-.95,.08],[-.71,-.035],[-.45,-.05]);
  for(let i=0;i<4;i++)stroke('#11202388',.022,[-.47+i*.073,-.25-i*.05],[-.63+i*.073,-.1-i*.038]);
  g.restore();
 };
 const ridges:[number,number,number,number,number,boolean][]=[
  [-176,201,-64,260,11,true],[-80,223,-121,105,9,true],[-54,234,-32,105,9,true],
  [-25,313,96,246,12,true],[-212,-15,-120,-22,9,false],[-144,-29,-68,-106,9,false],
  [128,15,223,72,8,false],[159,-20,203,-86,8,false],[-87,86,-34,62,6,true]
 ];
 const peaks:[number,number,number,boolean][]=[];
 for(const [a,b,c,d,count,ice] of ridges)for(let i=0;i<count;i++){
  const f=i/(count-1);peaks.push([a+(c-a)*f+roll()*17-8,b+(d-b)*f+roll()*19-9,11+roll()*21,ice]);
 }
 peaks.sort((a,b)=>b[1]-a[1]);for(const p of peaks)mountain(...p);
 // Reedbank and Millmere. Decorative water ink, never the voyage hit target.
 for(const [color,size] of [['#082932aa',10],['#51897c',7],['#1d5064',5.6],['#91ccbd',1]] as const){
  g.beginPath();g.moveTo(X(5),Y(-45));g.bezierCurveTo(X(19),Y(-68),X(35),Y(-27),X(54),Y(-36));
  g.lineWidth=Math.max(.45,size*s);g.strokeStyle=color;g.stroke();
 }
 // Draw trees in depth order. Keep all RNG consumption independent of clipping
 // so panning retains exactly the same trunks, brush and peaks.
 const trees:[number,number,number,number][]=[];
 for(const [a,b,r,count] of [[65,114,89,350],[92,170,67,139],[30,31,62,98],[-37,0,53,110],[-93,134,52,93],[59,-60,37,51],[-6,87,48,115]]){
  for(let i=0;i<count;i++){
   const t=roll()*6.2832,rad=r*Math.sqrt(roll());
   trees.push([a+Math.cos(t)*rad,b+Math.sin(t)*rad,3+roll()*7,roll()]);
  }
 }
 trees.sort((a,b)=>b[1]-a[1]);
 for(const [a,b,z,k] of trees){
  const x=X(a),y=Y(b),r=s*z;
  if(!inside(x,y,r))continue;
  const c=k<.38?'#89a457':k<.72?'#6b986a':'#b3b464';
  if(k<.55){
   fill('#0e3831',[x,y-r],[x+r*.42,y],[x-r*.46,y]);
   fill(c,[x,y-r],[x-r*.39,y-r*.16],[x-r*.11,y-r*.35],[x+r*.05,y-r*.19]);
   if(zoom)stroke('#213628',1,[x,y-r*.14],[x,y+r*.16]);
  }else{
   arc(x,y-r*.27,r*.51,'#163f30');arc(x-r*.1,y-r*.46,r*.41,c);
   arc(x+r*.06,y-r*.35,r*.32,'#3a6741');
  }
 }
 for(let i=0;i<265;i++){
  const xx=-272+roll()*616,yy=-274+roll()*217,x=X(xx),y=Y(yy),r=(3+roll()*10)*s;
  if((yy<-99||xx>75&&yy<-64)&&inside(x,y,r))stroke('#bfe0cc46',.7,[x,y],[x+r*.19,y-1],[x+r*.42,y],[x+r*.81,y-.55],[x+r,y]);
 }
 // Brass compass and an engraved inner edge. Cardinal label and scale remain live.
 g.fillStyle=blend(w*.5,h*.45,Math.max(w,h)*.68,'#05202618','#07131cea');g.fillRect(0,0,w,h);
 const ax=w-33,ay=h-34;
 arc(ax,ay,19,'#0a251fb0');g.strokeStyle='#d9bc787a';g.lineWidth=1;g.stroke();
 for(let i=0;i<8;i++){
  g.save();g.translate(ax,ay);g.rotate(i*Math.PI/4);const length=i%2?10:22;
  fill(i%2?'#a28757':'#e5ca83',[0,-length],[0,0],[-3.2,-3]);
  fill('#786542',[0,-length],[0,0],[3.2,-3]);g.restore();
 }
 arc(ax,ay,2.3,'#f9e4a8');g.strokeStyle='#dbbd804a';g.lineWidth=.85;g.strokeRect(5,5,w-10,h-10);
 g.restore();
}

// A physical map tack may sit on a leader. The location itself never moves.
// Stable priority prevents pins from jumping while a player previews itineraries.
export function spreadPins<T extends string>(points:ReadonlyArray<{id:T;x:number;y:number}>,w:number,h:number,size:number,primary:T){
 const result:{id:T;x:number;y:number;sx:number;sy:number}[]=[];
 const gap=size+(size>30?9:7),edge=size/2+3;
 for(const {id,x:sx,y:sy} of [...points].sort((a,b)=>Number(b.id===primary)-Number(a.id===primary))){
  const clear=(x:number,y:number)=>result.every(p=>Math.hypot(x-p.x,y-p.y)>=gap);
  let x=sx,y=sy;
  if(!clear(x,y)){
   // Prefer a short tie pointing away from the cluster, then widen the search.
   const near=result.filter(p=>Math.hypot(p.x-x,p.y-y)<gap);
   const a=Math.atan2(near.reduce((v,p)=>v+y-p.y,0),near.reduce((v,p)=>v+x-p.x,0));
   outer:for(let r=4;r<=gap*3;r+=2)for(let i=0;i<24;i++){
    const angle=a+(i%2?1:-1)*Math.ceil(i/2)*Math.PI/12;
    const tx=x+r*Math.cos(angle),ty=y+r*Math.sin(angle);
    if(tx<edge||tx>w-edge||ty<edge||ty>h-edge||!clear(tx,ty))continue;
    x=tx;y=ty;break outer;
   }
  }
  result.push({id,sx,sy,x,y});
 }
 return result;
}
