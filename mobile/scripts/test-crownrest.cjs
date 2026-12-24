'use strict';
// Component contract and exhaustive small-board checks. No device or save API.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const filename=path.join(__dirname,'../src/game/expedition/crownrest.tsx');
const source=fs.readFileSync(filename,'utf8');
const ts=require('typescript');
const code=ts.transpileModule(source,{fileName:filename,compilerOptions:{
 target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX
}}).outputText;

function fixture(calm=false){
 const api={},slots=[];let cursor=0;
 const jsx=(type,props,key)=>({type,props,key});
 const libs={
  react:{useState:init=>{
   const i=cursor++;
   if(!(i in slots))slots[i]=init;
   return [slots[i],update=>{slots[i]=typeof update==='function'?update(slots[i]):update;}];
  }},
  'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},
  'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:x=>x,absoluteFill:{}}},
  'expo-linear-gradient':{LinearGradient:'Gradient'},'@expo/vector-icons':{MaterialCommunityIcons:'Icon'}
 };
 // No storage, navigation, timers, journey, award or profile dependency.
 vm.runInNewContext(code,{exports:api,require:name=>libs[name]??assert.fail('Unexpected dependency '+name)});
 function visit(tree,buttons,words){
  if(Array.isArray(tree)){tree.forEach(n=>visit(n,buttons,words));return;}
  if(typeof tree==='string'||typeof tree==='number'){words.push(String(tree));return;}
  if(!tree||typeof tree!=='object')return;
  if(typeof tree.type==='function'){visit(tree.type(tree.props),buttons,words);return;}
  if(tree.type==='Pressable'){
   assert.equal(tree.props.accessibilityRole,'button');
   assert(tree.props.accessibilityLabel);
   buttons.push(tree.props);
  }
  visit(tree.props.children,buttons,words);if(tree.type==='Text')words.push(' ');
 }
 const render=()=>{
  cursor=0;const buttons=[],words=[];
  visit(api.CrownrestActivity({calm}),buttons,words);
  return {buttons,text:words.join('')};
 };
 const button=label=>{
  const matches=render().buttons.filter(b=>typeof label==='string'?b.accessibilityLabel===label:label.test(b.accessibilityLabel));
  assert.equal(matches.length,1,'Expected one button for '+label);return matches[0];
 };
 const tap=label=>{const b=button(label);assert(!b.disabled,'disabled '+label);b.onPress();};
 return {api,render,button,tap};
}

// Independent legal-transfer oracle. Breadth-first distances supply par
// without consulting the in-game hint solver.
function oracle(job){
 const start=job.sizes.map((n,i)=>i===0?n:0),all=[{values:start,path:[]}],seen=new Set([start.join()]);let solution;
 for(let i=0;i<all.length;i++){
  const {values,path}=all[i];
  if(values.join()===job.goal.join()){solution=path;continue;}
  for(let a=0;a<values.length;a++)for(let b=0;b<values.length;b++){
   if(a===b||job.beside&&Math.abs(a-b)>1)continue;
   const out=Array.from(values);let n=0;
   while(out[a]>0&&out[b]<job.sizes[b]){out[a]--;out[b]++;n++;}
   if(!n||seen.has(out.join()))continue;
   seen.add(out.join());all.push({values:out,path:[...path,[a,b]]});
  }
 }
 return {solution,all};
}
const reel=(api,state,slot)=>api.crewAction(state,{kind:'reel',slot});
const move=(api,state,[a,b])=>reel(api,reel(api,state,a),b);
const act=(api,state,kind)=>api.crewAction(state,{kind});

test('authored work orders have exact, reachable minimum move counts and reversible wins',()=>{
 const api=fixture().api,boards=api.crewBoards;
 assert(boards.length>=3);
 assert.equal(new Set(boards.map(b=>b.title)).size,boards.length);
 for(const [job,board] of boards.entries()){
  const {solution}=oracle(board);
  assert(solution,board.title);assert.equal(solution.length,board.par,board.title);
  const start=api.startCrew(job);let s=start;
  for(const pair of solution){
   const before=JSON.stringify(s),next=move(api,s,pair);
   assert.equal(JSON.stringify(s),before);
   assert.equal(next.current.moves,s.current.moves+1);
   assert.equal(next.selected,null);assert.equal(next.hint,null);
   assert.equal(act(api,next,'undo').current,s.current);s=next;
  }
  assert.deepEqual(s.current.amounts,board.goal);
  assert.equal(act(api,s,'hint'),s);
  for(let i=0;i<board.sizes.length;i++)assert.equal(reel(api,s,i),s);
  assert.deepEqual(act(api,s,'restart'),start);
  for(let i=solution.length;i>0;i--)s=act(api,s,'undo');
  assert.deepEqual(s,start);assert.equal(act(api,s,'undo'),s);
 }
});

test('every reachable unfinished arrangement can be solved by hints without creating rope or bypassing closure rules',()=>{
 const api=fixture().api;
 let count=0;
 for(const [job,board] of api.crewBoards.entries()){
  const {all}=oracle(board);
  for(const {values,path} of all){
   let s=path.reduce((state,pair)=>move(api,state,pair),api.startCrew(job));
   assert.equal(s.current.amounts.join(),values.join());
   let guard=all.length;
   while(s.current.amounts.join()!==board.goal.join()){
    assert(guard-->0,board.title+' hint loop');
    const hint=act(api,s,'hint');
    assert(hint.hint,board.title+' unreachable state '+s.current.amounts);
    const [a,b]=hint.hint;
    assert.equal(hint.current,s.current);assert.equal(hint.selected,a);
    if(board.beside)assert.equal(Math.abs(a-b),1);
    const next=reel(api,hint,b);
    const newAmounts=next.current.amounts;
    assert.equal(newAmounts.reduce((x,y)=>x+y,0),board.sizes[0]);
    assert(newAmounts.every((n,i)=>n>=0&&n<=board.sizes[i]));
    assert(newAmounts[a]===0||newAmounts[b]===board.sizes[b]);
    assert.equal(next.current.moves,s.current.moves+1);
    assert.equal(act(api,next,'undo').current,s.current);s=next;
   }
   count++;
  }
 }
 console.log(count,'reachable workbench arrangements checked');
});

test('invalid source, skip, full receiver and cancellation never consume a turn',()=>{
 const api=fixture().api;
 for(const n of [-1,NaN,0.2,api.crewBoards.length])assert.throws(()=>api.startCrew(n),/Unknown work order/);
 for(const [job,board] of api.crewBoards.entries()){
  const s=api.startCrew(job),picked=reel(api,s,0);
  for(const n of [1,-1,NaN,Infinity,.5,board.sizes.length])assert.equal(reel(api,s,n),s);
  assert.deepEqual(reel(api,picked,0),s);
  if(board.beside)assert.equal(reel(api,picked,2),picked);
  const sent=reel(api,picked,1);
  assert.equal(sent.current.amounts[1],board.sizes[1]);
  assert.equal(api.lineCount(board,sent.current.amounts,0,1),0);
 }
});

test('real button callbacks support all orders, retry, hints and replay with either motion setting',()=>{
 for(const calm of [false,true]){
  const {api,button,tap,render}=fixture(calm);
  tap('Play Bridge Crew');assert(button('Undo').disabled);
  tap('Hint');assert.match(render().text,/Hint · Send 3 from A to B/);
  const stale=button(/^Reel B,/);
  assert.match(stale.accessibilityLabel,/receive 3 to reach 3/);
  assert.equal(stale.accessibilityHint,'Transfer from A');
  tap('Restart');stale.onPress();
  assert(button('Undo').disabled);
  assert(!button(/^Reel A,/).accessibilityState.selected);
  for(const [i,board] of api.crewBoards.entries()){
   assert(render().text.includes(board.title));
   const {solution}=oracle(board);
   for(const [a,b] of solution){
    const src=new RegExp('^Reel '+'ABCD'[a]+','),dest=new RegExp('^Reel '+'ABCD'[b]+',');
    tap(src);assert.equal(button(src).accessibilityState.selected,true);
    assert.match(button(dest).accessibilityLabel,/receive [1-9] to reach [1-9]/);
    tap(dest);
   }
   assert(render().text.includes(board.signed));assert.match(render().text,/Perfect par!/);
   assert.match(render().text,/closure stays in place/);
   tap('Undo');assert(!render().text.includes(board.signed));
   tap('Hint');tap(new RegExp('^Reel '+'ABCD'[solution.at(-1)[1]]+','));
   tap(i===api.crewBoards.length-1?'Play again':'Next order');
  }
  tap('Work orders');
  for(const board of api.crewBoards)assert.match(render().text,new RegExp('Best '+board.par+'(?![0-9])'));
  tap('Play Rescue shelf');assert.match(render().text,/Neighboring reels only/);
  tap('Leave board');assert.match(render().text,/Play Bridge Crew/);
  assert(!fixture(calm).render().text.includes('Best '));
 }
});
