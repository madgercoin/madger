'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
// Compile the actual production declarations, with isolated counters rather than
// timing assertions that vary with the host. No parallel copy of the candidate.
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/game/expedition/core.ts'),'utf8');
const ast=ts.createSourceFile('core.ts',source,ts.ScriptTarget.Latest,true);
const names=['LANE_WIDTH','HAZARDS','clamp','smooth','hazardWorldDistance','hazardPose','upcomingChallenge'];
const declarations=ast.statements.filter(n=>names.includes(n.name?.text)||n.declarationList?.declarations.some(d=>names.includes(d.name?.text)));
const exportsObject={};let trigCalls=0;
const math=Object.create(Math);math.sin=(...args)=>{trigCalls++;return Math.sin(...args);};
vm.runInNewContext(ts.transpileModule(declarations.map(n=>n.getText(ast)).join('\n'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject,Math:math});
const {HAZARDS,LANE_WIDTH,hazardPose,upcomingChallenge}=exportsObject;
function reference(s,course){
 let item,ahead=32;
 for(const candidate of course){
  if(candidate.route!==s.route||!HAZARDS.has(candidate.kind)||s.used.includes(candidate.id)||Math.abs(candidate.lane*LANE_WIDTH-s.x)>=1.25)continue;
  const distance=hazardPose(candidate,s.time,s.distance).ahead;
  if(distance>0&&distance<ahead){item=candidate;ahead=distance;}
 }
 return item?{distance:ahead,kind:item.kind,action:item.kind==='roots'||item.kind==='drone'?'burrow':item.kind==='gap'||item.kind==='mud'?'jump':'jump-or-burst'}:null;
}
const state=(distance=200,x=0,used=[])=>({route:'main',distance,x,used,time:3.2});
const item=(id,kind,d,lane=0,route='main',phase=.7)=>({id,kind,d,lane,route,phase});
const plain=x=>x&&JSON.stringify(x);

test('warning agrees exactly with full collision pose at range and landing-lane boundaries',()=>{
 const kinds=[...HAZARDS,'coin'];let cases=0;
 for(const kind of kinds)for(const delta of [-32,-8,-.00001,0,.00001,10,22,32/1.18-1e-9,32/1.18,32/1.18+1e-9,31.999999,32,40])for(const lane of [-1,0,1])for(const x of [lane*LANE_WIDTH-1.25,lane*LANE_WIDTH-1.249999,lane*LANE_WIDTH,lane*LANE_WIDTH+1.25]){
  const s=state(200,x),course=[item(1,kind,200+delta,lane)];
  assert.equal(plain(upcomingChallenge(s,course)),plain(reference(s,course)));cases++;
 }
 assert(cases>1000);
});
test('mixed unsorted courses preserve tie order, spent hazards, route and warning action',()=>{
 const course=[item(0,'roots',210),item(1,'gap',210),item(2,'drone',203,0,'deep'),item(3,'saw',204),item(4,'boulder',205),item(5,'coin',201)];
 for(const used of [[],[3],[3,4],[0,3,4],[0,1,3,4]])for(const distance of [180,200,203,209,210,242]){
  const s=state(distance,0,used);assert.equal(plain(upcomingChallenge(s,course)),plain(reference(s,course)));assert.equal(plain(upcomingChallenge(s,[...course].reverse())),plain(reference(s,[...course].reverse())));
 }
});
test('far-away moving hazards never need trigonometry or spent-item lookups to produce a warning',()=>{
 const course=Array.from({length:600},(_,i)=>item(i,['saw','drone','boulder'][i%3],400+i,0));course.push(item(600,'boulder',210));
 let includes=0;const used=[];used.includes=function(id){includes++;return Array.prototype.includes.call(this,id);};
 const s=state(200,0,used);trigCalls=0;const expected=reference(s,course);const baseline={trig:trigCalls,includes};trigCalls=0;includes=0;
 assert.equal(plain(upcomingChallenge(s,course)),plain(expected));assert.equal(trigCalls,0);assert.equal(includes,1);assert(baseline.trig>600);assert.equal(baseline.includes,601);
 console.log(`Warning fixture: ${baseline.trig} -> ${trigCalls} sine calls, ${baseline.includes} -> ${includes} spent-item lookups`);
});
test('physical rockfall longitudinal centre retains the exact original displacement formula',()=>{
 for(const lane of [-1,0,1])for(const delta of [-100,-8,-.1,0,.1,10,32,80])for(const time of [0,1.2,25]){
  const b=item(1,'boulder',500+delta,lane),d=500;
  const oldD=b.d+.18*Math.max(-8,Math.min(32,b.d-d));
  const actual=hazardPose(b,time,d);assert.equal(actual.d,oldD);assert.equal(actual.ahead,oldD-d);
 }
});
