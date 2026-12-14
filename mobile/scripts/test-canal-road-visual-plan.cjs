'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),ts=require('typescript');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'madger-way04-visual-'));
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
for(const name of ['companions','core','canal-road-course','transit-boards','canal-road-visual-plan']){
 const source=fs.readFileSync(path.join(__dirname,'../src/game/expedition',name+'.ts'),'utf8');
 fs.writeFileSync(path.join(dir,name+'.js'),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
}
const V=require(path.join(dir,'canal-road-visual-plan.js')),C=require(path.join(dir,'canal-road-course.js')),B=require(path.join(dir,'transit-boards.js')),G=require(path.join(dir,'core.js'));
const board={id:'way04-canal-service-road',revision:1},plan=(seed,a,b,detail)=>V.planCanalRoadVisuals(seed,board,a,b,detail);
const covers=(r,x,d)=>x>r.minX&&x<r.maxX&&d>r.from&&d<r.to;
const intersects=(a,b)=>Math.min(a.maxX,b.maxX)-Math.max(a.minX,b.minX)>1e-8&&Math.min(a.to,b.to)-Math.max(a.from,b.from)>1e-8;
const seeds=[0,1,0x80000000,0xffffffff];
test('strict view and board bounds, course clipping and no phantom geometry',()=>{
 for(const [a,b] of [[0,121],[5,5],[5,4],[NaN,0],[0,Infinity]])assert.throws(()=>plan(0,a,b));
 assert.throws(()=>plan(0,0,10,'unknown'));
 assert.throws(()=>V.planCanalRoadVisuals(0,{...board,revision:2},0,10));
 assert.throws(()=>plan(-1,0,10));
 assert.deepEqual(plan(0,-20,-1),{surface:[],details:[]});
 assert.deepEqual(plan(0,1080,1100),{surface:[],details:[]});
 assert(plan(0,-20,20).surface.every(r=>r.from>=0&&r.to<=20));
 assert(plan(0,1060,1110).surface.every(r=>r.from>=1060&&r.to<=1080));
});
test('exact hole area and continuous safe lane, even after partial clipping',()=>{
 for(const seed of seeds){
  const course=C.buildCanalRoadCourse(seed,board);
  for(const gap of course.filter(i=>i.kind==='gap')){
   const x=gap.lane*G.LANE_WIDTH,l=B.CAUSEWAY_GAP_HALF_LENGTH,w=B.CAUSEWAY_GAP_HALF_WIDTH;
   for(const [a,b] of [[gap.d-11,gap.d+11],[gap.d-.4,gap.d+.8]]){
    const {surface}=plan(seed,a,b);
    assert(!surface.some(r=>intersects(r,{minX:x-w,maxX:x+w,from:gap.d-l,to:gap.d+l})));
    const area=surface.reduce((s,r)=>s+(r.maxX-r.minX)*(r.to-r.from),0);
    const expected=2*B.CAUSEWAY_ROAD_HALF_WIDTH*(b-a)-2*w*(Math.min(b,gap.d+l)-Math.max(a,gap.d-l));
    assert(Math.abs(area-expected)<1e-7);
    for(const lane of [-1,0,1].filter(n=>n!==gap.lane))
     assert(surface.some(r=>covers(r,lane*G.LANE_WIDTH+.01,gap.d+.13)));
   }
  }
 }
});
test('full road sections are clipped, non-overlapping and styled by section',()=>{
 for(const seed of seeds)for(let a=0;a<G.TRACK_LENGTH;a+=113){
  const b=Math.min(a+113,G.TRACK_LENGTH),{surface}=plan(seed,a,b);
  assert(surface.length>0&&surface.length<500);
  for(const [i,r] of surface.entries()){
   const s=C.CANAL_ROAD_SECTIONS.find(s=>s.id===r.section);
   assert(r.from>=a&&r.to<=b&&r.from>=s.start&&r.to<=s.end&&r.to>r.from&&r.maxX>r.minX);
   assert.equal(r.material,['departure','arrival'].includes(s.id)?'compacted-gravel':'packed-earth');
   assert(!surface.slice(i+1).some(other=>intersects(r,other)));
  }
 }
});
test('reduced detail preserves all road surfaces and roadside markers',()=>{
 for(const seed of seeds)for(const a of [0,172,578,760,960]){
  const full=plan(seed,a,a+120),reduced=plan(seed,a,a+120,'reduced');
  assert.deepEqual(full.surface,reduced.surface);
  assert.deepEqual(full.details.filter(d=>d.kind!=='verge-stone'),reduced.details);
  assert(full.details.length>reduced.details.length);
  assert(full.details.every(d=>Math.abs(d.x)-d.width/2>B.CAUSEWAY_ROAD_HALF_WIDTH));
  assert(full.details.length<=44);
 }
});
test('globally anchored props do not pop or duplicate when viewport moves',()=>{
 const ordered=ds=>ds.slice().sort((a,b)=>a.id.localeCompare(b.id));
 for(const a of [0,13.5,172,588,600,764,960]){
  const mid=a+39.5,b=a+119;
  const whole=plan(0,a,b).details;
  const combined=[...plan(0,a,mid).details,...plan(0,mid,b).details];
  assert.deepEqual(ordered(whole),ordered(combined));
  assert.equal(new Set(whole.map(x=>x.id)).size,whole.length);
  assert(whole.every(d=>d.distance>=a&&d.distance<b));
  for(const d of whole.filter(x=>x.kind!=='verge-stone'))
   assert.equal(d.kind==='staging-marker',C.canalRoadSection(d.distance).id==='staging');
 }
});
test('deterministic independent outputs and immutable section palette',()=>{
 const a=plan(17,240,350),b=plan(17,240,350);
 assert.deepEqual(a,b);a.surface[0].from=-1;a.details[0].x=0;
 assert.notDeepEqual(a,b);assert.deepEqual(plan(17,240,350),b);
 assert(Object.isFrozen(V.CANAL_ROAD_PALETTE));
 assert(Object.values(V.CANAL_ROAD_PALETTE).every(Object.isFrozen));
});

test('successive WAY04 windows reuse only the validated physical gaps and never cache caller geometry',()=>{
 const build=C.buildCanalRoadCourse;let builds=0;
 C.buildCanalRoadCourse=(...args)=>{builds++;return build(...args);};
 try{
  const seed=0x6d092f15;
  for(let a=-18;a<=1062;a+=6){
   const full=plan(seed,a,a+120,'full'),reduced=plan(seed,a,a+120,'reduced');
   assert.deepEqual(full.surface,reduced.surface);
   assert.deepEqual(full.details.filter(d=>d.kind!=='verge-stone'),reduced.details);
  }
  assert.equal(builds,1,'one course build per retained seed, not one per moving viewport');
  for(const bad of [{...board,revision:2},{...board,extra:1},{id:'way02-raised-causeway',revision:1},null])
   assert.throws(()=>V.planCanalRoadVisuals(seed,bad,240,350),/Unsupported canal road course/);
  for(const invalid of [-1,NaN,Infinity,2**32,1.5])
   assert.throws(()=>plan(invalid,240,350),/Unsupported canal road course/);
  const expected=plan(seed,240,350),changed=plan(seed,240,350);
  changed.surface[0].from=-100;changed.details[0].x=100;
  assert.deepEqual(plan(seed,240,350),expected);
  assert.equal(builds,1,'invalid requests and mutated output must not evict or poison valid geometry');
  plan(seed+1,240,350);assert.equal(builds,2);
  assert.deepEqual(plan(seed,240,350),expected);assert.equal(builds,3,'cache retains at most one seed');
 }finally{C.buildCanalRoadCourse=build;}
});
