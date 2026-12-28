'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
// Exercise the actual production collision prefix (including its early skips),
// not an independently implemented candidate. Stop before lateral collision.
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/game/expedition/core.ts'),'utf8');
const ast=ts.createSourceFile('core.ts',source,ts.ScriptTarget.Latest,true);
const names=['STEP','LANE_WIDTH','HAZARDS','clamp','smooth','hazardWorldDistance','hazardPose','collisionWindow'];
const declarations=ast.statements.filter(n=>names.includes(n.name?.text)||n.declarationList?.declarations.some(d=>names.includes(d.name?.text)));
const fixed=ast.statements.find(n=>n.name?.text==='fixedStep');
const loops=fixed.body.statements.filter(n=>ts.isForStatement(n)&&n.condition?.getText(ast)==='index<course.length');
assert.equal(loops.length,1,'expected production indexed course loop');
const loop=loops[0];
assert(ts.isBlock(loop.statement));
const cursorStart=fixed.body.statements.findIndex(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)==='lower'));
const loopIndex=fixed.body.statements.indexOf(loop);
assert(cursorStart>=0&&loopIndex===cursorStart+2&&ts.isIfStatement(fixed.body.statements[cursorStart+1]),'expected production cursor prelude');
const prelude=fixed.body.statements.slice(cursorStart,loopIndex).map(n=>n.getText(ast)).join('\n');
const header=loop.getText(ast).slice(0,loop.statement.getStart(ast)-loop.getStart(ast));
assert.equal(loop.statement.statements[0].getText(ast),'const item=course[index];','expected indexed production item');
const statements=loop.statement.statements;
const end=statements.findIndex(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(ast)==='dx'));
assert(end>0,'expected production lateral collision boundary');
const prefix=statements.slice(0,end).map(n=>n.getText(ast)).join('\n');
const harness=`export function probe(s,course,oldDistance,events,contacts,used,collisionCursor){${prelude}\n${header}{${prefix}\ncontacts.push([item.id,pose]);}}`;
const exportsObject={};let trigCalls=0;
const math=Object.create(Math);math.sin=(...args)=>{trigCalls++;return Math.sin(...args);};
function event(s,events,kind,text,value){events.push([kind,text,value]);}
vm.runInNewContext(ts.transpileModule(declarations.map(n=>n.getText(ast)).join('\n')+'\n'+harness,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:exportsObject,Math:math,event});
const {STEP,LANE_WIDTH,HAZARDS,hazardPose,probe}=exportsObject;
const item=(id,kind,d,lane=0,route='main',phase=.7)=>({id,kind,d,lane,route,phase});
function reference(s,course,oldDistance,events,contacts,used){
 for(const item of course){
  if(item.d>s.distance+5)break;
  if(item.kind==='bonus-ledge')continue;
  if(item.d<oldDistance-4||used.has(item.id)||item.route!==s.route)continue;
  const pose=hazardPose(item,s.time,s.distance),halfLength=item.kind==='gap'?1.55:item.kind==='chamber-door'?1.35:item.kind==='mud'?1.25:.62;
  const previousPose=hazardPose(item,s.time-STEP,oldDistance);
  if(pose.ahead < -halfLength && previousPose.ahead >= -halfLength){
   if(HAZARDS.has(item.kind)&&item.kind!=='mud'&&Math.abs(pose.x-s.x)>1.05&&Math.abs(pose.x-s.x)<1.65){s.score+=75;s.nearMisses++;event(s,events,'near','CLOSE CALL +75',75);}
   used.add(item.id);continue;
  }
  const withinLongitudinal=pose.ahead<=halfLength&&previousPose.ahead>=-halfLength;
  if(!withinLongitudinal)continue;
  contacts.push([item.id,pose]);
 }
}
function run(fn,course,oldDistance,distance,x,time,spent=[],cursor){
 const s={route:'main',distance,x,time,score:0,nearMisses:0};
 const events=[],contacts=[],used=new Set(spent);
 trigCalls=0;fn(s,course,oldDistance,events,contacts,used,cursor);
 return {output:JSON.stringify({s,events,contacts,used:[...used]}),trig:trigCalls};
}
test('swept collision keeps exact contact and near-miss behavior across moving traps and thresholds',()=>{
 let cases=0;
 for(const kind of [...HAZARDS,'coin','gem','burrow','workshop','chamber-door','bonus-ledge'])
 for(const delta of [-4,-1.550001,-1.55,-1.35,-1.25,-.620001,-.62,-.525423729,0,.525423729,.62,.620001,1.25,1.35,1.55,1.550001,4.9,5.1])
 for(const step of [0,.08,.12,.2])for(const lane of [-1,0,1])for(const x of [lane*LANE_WIDTH,lane*LANE_WIDTH+1.3])for(const time of [0,1.1,7.3]){
  const course=[item(1,kind,200+delta,lane)];
  assert.equal(run(probe,course,200-step,200,x,time).output,run(reference,course,200-step,200,x,time).output);cases++;
 }
 assert(cases>15000);
});
test('spent IDs, route filtering, exact first-break semantics, duplicate positions and terrace exclusions are retained',()=>{
 const course=[item(1,'saw',199.35),item(2,'drone',199.35,1),item(3,'boulder',200),item(4,'coin',200,0,'deep'),item(5,'bonus-ledge',200),item(6,'steam',201),item(7,'roots',205.1),item(8,'coin',200)];
 for(const spent of [[],[1,3],[2,6]])for(const distance of [199.4,200,200.2,202]){
  assert.equal(run(probe,course,distance-.12,distance,1.3,2.5,spent).output,run(reference,course,distance-.12,distance,1.3,2.5,spent).output);
 }
});
test('moving traps outside swept contact need no pose trigonometry; contact needs only the current pose',()=>{
 const course=Array.from({length:90},(_,i)=>item(i,['saw','drone','boulder'][i%3],202+i*.03));
 course.unshift(item(100,'boulder',200),item(101,'drone',200),item(102,'saw',200));
 const before=run(reference,course,199.9,200,0,2),after=run(probe,course,199.9,200,0,2);
 assert.equal(after.output,before.output);assert.equal(after.trig,5);assert(before.trig>200);
 console.log(`Swept contact fixture: ${before.trig} -> ${after.trig} sine calls, identical contacts and near-miss events`);
});

test('the extracted indexed prefix preserves early breaks when reusing and resetting a frame cursor',()=>{
 const prefix=Array.from({length:80},(_,i)=>item(1000+i,'coin',i*10));
 const overlap=[item(1,'saw',800),item(2,'drone',800,1),item(3,'bonus-ledge',801),item(4,'coin',801)];
 for(const course of [[...prefix,...overlap,item(5,'gem',810)],[...prefix,item(5,'gem',810),...overlap]]){
  const cursor={index:0,lower:-Infinity,upper:-Infinity};
  for(const distance of [798.5,799,800,802,806,799,800]){
   const args=[course,distance-.12,distance,1.3,2.5,[2]];
   assert.equal(run(probe,...args,cursor).output,run(reference,...args).output);
  }
  assert(cursor.index>0,'cursor must actually retire an already passed prefix');
 }
});
