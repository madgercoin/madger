/** Surveyed Millmere exterior geometry, not a walkability or connection grant.
 * All coordinates are metres in EXT-04's local datum. The source does not
 * specify canal widths, crossing structures or connectors to elevated doors. */
const BLUEPRINT='fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8';
const vector=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const positive=n=>Number.isFinite(n)&&n>0;
const requireThat=(condition,reason)=>{if(!condition)throw Error('Millmere survey: '+reason);};
const immutable=v=>Object.freeze(v);
function footprint(b){
 const [x,n,h]=b.center_m;
 return immutable({id:b.id,name:b.name??b.id,center:immutable([x,n,h]),
  rect:immutable([x-b.width_m/2,n-b.depth_m/2,x+b.width_m/2,n+b.depth_m/2]),levels:b.levels});
}
/** Clip a segment to a closed rectangle. Tangent contacts count as conflicts. */
function clip(a,b,rect){
 let lo=0,hi=1;
 for(let axis=0;axis<2;axis++){
  const d=b[axis]-a[axis],min=rect[axis],max=rect[axis+2];
  if(d===0){if(a[axis]<min||a[axis]>max)return null;continue;}
  const t1=(min-a[axis])/d,t2=(max-a[axis])/d;
  lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));
  if(lo>hi)return null;
 }
 return [lo,hi];
}
export function createMillmereSurvey(source){
 const s=source?.settlement;
 requireThat(source?.schema===1&&source.id==='millmere-records'&&source.source?.blueprint?.sha256===BLUEPRINT&&s?.id==='EXT-04','source identity');
 requireThat(same(s.bounds_m,[-760,-540,760,500])&&s.districts?.length===6&&s.routes?.length===6&&source.buildings?.length===59&&source.doors?.length===118,'survey inventory');
 const bounds=immutable([...s.bounds_m]), ids=new Set();
 const buildings=source.buildings.map(b=>{
  requireThat(typeof b.id==='string'&&b.id.startsWith('EXT-04-')&&!ids.has(b.id)&&b.settlement==='EXT-04'&&vector(b.center_m,3)&&b.rotation_deg===0&&positive(b.width_m)&&positive(b.depth_m)&&Number.isInteger(b.levels)&&b.levels>0,'building geometry');
  ids.add(b.id);const f=footprint(b);
  requireThat(f.rect[0]>=bounds[0]&&f.rect[1]>=bounds[1]&&f.rect[2]<=bounds[2]&&f.rect[3]<=bounds[3],'building bounds');
  return f;
 });
 const byId=new Map(buildings.map(b=>[b.id,b])),doorIds=new Set(),doorSides=new Set();
 const doors=source.doors.map(d=>{
  const b=byId.get(d.building),sideKey=d.building+':'+d.side;
  requireThat(b&&typeof d.id==='string'&&!doorIds.has(d.id)&&!doorSides.has(sideKey)&&['S','N'].includes(d.side)&&vector(d.center_m,3)&&positive(d.width_m),'door inventory');
  const [x,n,h]=d.center_m;
  requireThat(n===b.rect[d.side==='S'?1:3]&&h===b.center[2]&&x-d.width_m/2>=b.rect[0]&&x+d.width_m/2<=b.rect[2],'door must sit on measured facade');
  doorIds.add(d.id);doorSides.add(sideKey);
  return immutable({id:d.id,building:d.building,side:d.side,center:immutable([...d.center_m]),width:d.width_m,connection:'unverified'});
 });
 const districts=s.districts.map((d,i)=>{
  requireThat(d.id==='EXT-04-D0'+(i+1)&&vector(d.center_m,3)&&vector(d.size_m,2)&&d.size_m.every(positive),'district geometry');
  return immutable({id:d.id,name:d.name,center:immutable([...d.center_m]),size:immutable([...d.size_m])});
 });
 const routes=s.routes.map((r,i)=>{
  requireThat(r.id===districts[i].id+'-ACCESS'&&r.width_m===6&&r.points_m?.length===3&&r.points_m.every(p=>vector(p,3)&&p[0]>=bounds[0]&&p[0]<=bounds[2]&&p[1]>=bounds[1]&&p[1]<=bounds[3]),'route geometry');
  requireThat(same(r.points_m[0],districts[i].center)&&same(r.points_m.at(-1),[0,0,0]),'route anchors');
  const segments=[],conflicts=[];
  for(let k=1;k<r.points_m.length;k++){
   const a=r.points_m[k-1],b=r.points_m[k];
   if(same(a,b))continue; // source includes repeated civic anchor
   requireThat(a[2]===b[2]&&(a[0]===b[0]||a[1]===b[1]),'unsupported route grade or alignment');
   const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
   const index=k-1;
   segments.push(immutable({index,from:immutable([...a]),to:immutable([...b]),length}));
   for(const f of buildings){
    // Axis-aligned conservative corridor including square end caps.
    const w=r.width_m/2;
    const expanded=f.rect.map((v,i)=>v+(i<2?-w:w));
    const hit=clip(a,b,expanded);
    if(hit)conflicts.push(immutable({segment:index,building:f.id,fromM:hit[0]*length,toM:hit[1]*length,centerline:clip(a,b,f.rect)!==null}));
   }
  }
  return immutable({id:r.id,width:r.width_m,segments:immutable(segments),conflicts:immutable(conflicts),length:segments.reduce((n,s)=>n+s.length,0),traversal:'unverified'});
 });
 requireThat(s.environment==='Main canal follows y=-520; secondary channels follow x=+-630 outside housing districts.','canal reference');
 const canalReferences=immutable([
  immutable({axis:'northing',coordinate:-520,width:null,extent:null}),
  immutable({axis:'easting',coordinate:-630,width:null,extent:null}),
  immutable({axis:'easting',coordinate:630,width:null,extent:null})
 ]);
 return immutable({bounds,buildings:immutable(buildings),doors:immutable(doors),districts:immutable(districts),routes:immutable(routes),canalReferences,walkability:'unverified'});
}
