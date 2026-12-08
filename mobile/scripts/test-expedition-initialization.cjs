/** Exercise the screen's actual initialization across HUD rerenders and recovery. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/expedition.tsx'),'utf8');
const parsed=ts.createSourceFile('expedition.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const screen=parsed.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='ExpeditionScreen');
assert(screen,'Expected the real Expedition screen');
const declares=(node,name)=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(declaration=>declaration.name.getText(parsed)===name);
const start=screen.body.statements.findIndex(node=>declares(node,'runRef'));
const end=screen.body.statements.findIndex(node=>declares(node,'booted'));
assert(start>=0&&end>start,'Expected the screen simulation initialization region');
const initialization=screen.body.statements.slice(start,end);
const code='exports.initialize=()=>{\n'+initialization.map(node=>node.getText(parsed)).join('\n')+'\nreturn {runRef,courseRef,clockRef};};';
function mount(){
 const slots=[],calls={run:[],course:[],clock:0};let cursor=0;
 const exports={};
 vm.runInNewContext(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
  exports,
  useRef(initial){const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];},
  freshOvergrownExpedition(seed,id){calls.run.push([seed,id]);return {seed,id,mode:'ready'};},
  buildOvergrownCourse(seed){calls.course.push(seed);return [{seed}];},
  createClock(){calls.clock++;return {accumulator:0};},
 });
 return {calls,render(){cursor=0;return exports.initialize();}};
}
test('HUD rerenders construct the lobby once and preserve mutable recovery refs',()=>{
 const app=mount(),first=app.render();
 assert.deepEqual(app.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
 assert.equal(first.runRef.current.seed,4242);assert.equal(first.runRef.current.id,'lobby');
 const restored={seed:19,id:'restored-run',mode:'paused'},course=[{seed:19}],clock={accumulator:.125};
 first.runRef.current=restored;first.courseRef.current=course;first.clockRef.current=clock;
 for(let i=0;i<100;i++){
  const next=app.render();
  assert.equal(next.runRef,first.runRef);assert.equal(next.courseRef,first.courseRef);assert.equal(next.clockRef,first.clockRef);
  assert.equal(next.runRef.current,restored);assert.equal(next.courseRef.current,course);assert.equal(next.clockRef.current,clock);
 }
 assert.deepEqual(app.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
 const independent=mount(),second=independent.render();
 assert.notEqual(second.runRef,first.runRef);assert.notEqual(second.courseRef.current,first.courseRef.current);
 assert.equal(second.runRef.current.id,'lobby');
 assert.deepEqual(independent.calls,{run:[[4242,'lobby']],course:[4242],clock:1});
});
