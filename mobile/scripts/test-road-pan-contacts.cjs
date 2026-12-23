'use strict';
// Controlled PanResponder callback contracts, not integrated device or browser gestures.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(path.join(__dirname,'../src/app/expedition.tsx'),'utf8');
const start=source.indexOf('function createRoadPan('),end=source.indexOf('\n// Called only by a validated departure input',start);
assert(start>=0&&end>start,'road gesture production block missing');
const code=ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const cases=[
 ['single right drag',[['grant',0,0,1],['move',38,2,1],['move',78,2,1],['release',78,2,0]],['right','right']],
 ['single left drag and reversal',[['grant',0,0,1],['move',-80,1,1],['move',-39,1,1],['release',-39,1,0]],['left','left','right']],
 ['single upward swipe',[['grant',0,0,1],['move',0,-40,1],['release',0,-40,0]],['jump']],
 ['single downward swipe',[['grant',0,0,1],['move',2,40,1],['release',2,40,0]],['burrow']],
 ['short horizontal release',[['grant',0,0,1],['move',25,0,1],['release',25,0,0]],['right']],
 ['short tap',[['grant',0,0,1],['release',2,2,0]],[]],
 ['two contacts at grant',[['grant',0,0,2],['move',80,0,2],['move',80,0,1],['release',80,0,0]],[]],
 ['touch array detects stale grant count',[['grant',0,0,0,2],['move',0,-90,1],['release',0,-90,0]],[]],
 ['second contact begins and ends before next move',[['grant',0,0,1],['start',0,0,2],['move',0,-90,1],['release',0,-90,0]],[]],
 ['second contact first detected in motion',[['grant',0,0,1],['move',80,0,2],['move',80,0,1],['release',80,0,0]],[]],
 ['touch array detects stale move count',[['grant',0,0,1],['move',-80,0,1,2],['release',-80,0,0]],[]],
 ['extra finger after earned lane change',[['grant',0,0,1],['move',40,0,1],['start',40,0,2],['move',80,0,2],['release',80,0,0]],['right']],
 ['second finger invalidates release only',[['grant',0,0,1],['start',0,0,2],['release',0,80,0]],[]],
 ['nonfinite move invalidates gesture',[['grant',0,0,1],['move',Infinity,0,1],['release',90,0,0]],[]],
 ['NaN after horizontal motion cannot trap the JS thread',[['grant',0,0,1],['move',40,0,1],['move',NaN,0,1],['release',90,0,0]],['right']],
 ['nonfinite release cannot jump',[['grant',0,0,1],['release',0,-Infinity,0]],[]],
 ['new gesture after mixed contact',[['grant',0,0,2],['move',80,0,2],['release',80,0,0],['grant',0,0,1],['release',0,-50,0]],['jump']],
 ['new gesture after termination',[['grant',0,0,1],['start',0,0,2],['terminate',0,0,0],['grant',0,0,1],['release',0,50,0]],['burrow']],
 ['mouse/trackpad count zero remains compatible',[['grant',0,0,0],['move',40,0,0],['release',40,0,0]],['right']],
];
for(const [name,steps,want] of cases)test(name,()=>{
 const calls=[];
 vm.runInNewContext(code+`
 const controller=createRoadPan();controller.bind(command);const pan=controller.responder;
 for(const [kind,dx,dy,count,n=count] of steps){
  const cb=pan['onPanResponder'+kind[0].toUpperCase()+kind.slice(1)];
  cb?.({nativeEvent:{touches:Array(n).fill({})}},{dx,dy,numberActiveTouches:count});
 }
 `,{steps,PanResponder:{create:x=>x},command:x=>calls.push(x)},{timeout:1000});
 assert.deepEqual(calls,want);
});

test('retired and replaced input subscriptions cannot dispatch a queued release',()=>{
 const calls=[];
 vm.runInNewContext(code+String.raw`
 const controller=createRoadPan(),pan=controller.responder;
 const touch=(kind,dx,dy)=>pan['onPanResponder'+kind]({nativeEvent:{touches:[]}},{dx,dy,numberActiveTouches:1});
 const retire=controller.bind(action=>calls.push('old:'+action));
 touch('Grant',0,0);touch('Move',0,-40);const dispose=controller.bind(action=>calls.push('new:'+action));retire();
 touch('Release',0,-40);
 touch('Grant',0,0);touch('Release',0,-40);
 dispose();touch('Grant',0,0);touch('Release',0,40);
 `,{PanResponder:{create:x=>x},calls});
 assert.deepEqual(calls,['new:jump']);
});
