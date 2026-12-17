'use strict';
// Controlled hook lifecycle regression, not a mounted game or storage test.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const file=path.join(__dirname,'../src/game/expedition/use-settlement-exit.ts');
const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(){
 const slots=[],effects=[],listeners=new Map(),requests=[],exits=[];let cursor=0;
 const changed=(a,b)=>!a||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
 const react={
  useRef(value){const i=cursor++;return slots[i]??(slots[i]={current:value});},
  useState(value){const i=cursor++;if(!slots[i])slots[i]={value};return [slots[i].value,v=>{slots[i].value=v;}];},
  useCallback(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps))slots[i]={fn,deps};return slots[i].fn;},
  useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const previous=slots[i];const slot={fn,deps,cleanup:null};slots[i]=slot;effects.push({previous,slot});}},
 };
 const window={addEventListener(name,fn){assert(!listeners.has(name));listeners.set(name,fn);},removeEventListener(name,fn){assert.equal(listeners.get(name),fn);listeners.delete(name);}};
 const confirmSettlementExit=(store,place,position)=>new Promise((resolve,reject)=>requests.push({store,place,position,resolve,reject}));
 const exports={};vm.runInNewContext(code,{exports,window,require:name=>name==='react'?react:name==='./settlement-boundary'?{confirmSettlementExit}:assert.fail(name)});
 const store=()=>({getSnapshot:()=>({error:null})});
 const render=(owner,place,callback)=>{cursor=0;const value=exports.useSettlementExit(owner,place,callback);const batch=effects.splice(0);for(const {previous} of batch)previous?.cleanup?.();for(const {slot} of batch)slot.cleanup=slot.fn();return value;};
 const replay=()=>{const active=slots.filter(s=>s?.cleanup);for(const s of active)s.cleanup();for(const s of active)s.cleanup=s.fn();};
 const unmount=()=>{for(const s of slots)s?.cleanup?.();};
 return {store,render,replay,unmount,requests,exits,listeners};
}
for(const place of ['burrow','latchford','reedbank','millmere'])test(place+' replacement store owns its own departure even while the old receipt drains',async()=>{
 const h=harness(),old=h.store(),next=h.store(),oldCallback=v=>h.exits.push('old:'+v),newCallback=v=>h.exits.push('new:'+v);
 let a=h.render(old,place,oldCallback);a.surface.current={snapshot:()=>[1,2,3]};
 const first=a.requestExit('map');assert.equal(a.locked.current,true);assert.equal(h.requests.length,1);
 let b=h.render(next,place,newCallback);b.surface.current={snapshot:()=>[4,5,6]};
 assert.equal(a.blocked(),true,'retired callbacks must be blocked');assert.equal(await a.requestExit('close'),false);
 assert.equal(b.locked.current,false,'replacement is not owned by an obsolete lock');
 const second=b.requestExit('close');assert.equal(h.requests.length,2);assert.equal(h.requests[1].store,next);
 assert.deepEqual(h.requests[1].position,[4,5,6]);h.requests[0].resolve(true);
 assert.equal(await first,false);assert.deepEqual(h.exits,[]);assert.equal(b.locked.current,true);
 h.requests[1].resolve(true);assert.equal(await second,true);assert.deepEqual(h.exits,['new:close']);assert.equal(b.locked.current,true);
 h.unmount();assert.equal(h.listeners.size,0);
});
test('obsolete failure cannot unlock or show an error in a replacement settlement',async()=>{
 const h=harness(),store=h.store(),callback=v=>h.exits.push(v);
 const a=h.render(store,'burrow',callback),first=a.requestExit('map');
 const b=h.render(store,'latchford',callback),second=b.requestExit('close');
 assert.equal(h.requests.length,2);h.requests[0].reject(Error('old disk failure'));assert.equal(await first,false);
 const pending=h.render(store,'latchford',callback);assert.equal(pending.pending,true);assert.equal(pending.boundaryError,false);assert.equal(b.locked.current,true);
 h.requests[1].resolve(true);assert.equal(await second,true);assert.deepEqual(h.exits,['close']);h.unmount();
});
test('effect cleanup/replay retires pending navigation even with unchanged store and place',async()=>{
 const h=harness(),store=h.store(),callback=v=>h.exits.push(v);
 const a=h.render(store,'millmere',callback),first=a.requestExit('map');h.replay();
 assert.equal(a.locked.current,false);const second=a.requestExit('close');assert.equal(h.requests.length,2);
 h.requests[0].resolve(true);assert.equal(await first,false);assert.equal(a.locked.current,true);assert.deepEqual(h.exits,[]);
 h.requests[1].resolve(true);assert.equal(await second,true);assert.deepEqual(h.exits,['close']);h.unmount();
});
test('same owner uses latest callback, exact pose and ordinary failure recovery',async()=>{
 const h=harness(),store=h.store(),old=v=>h.exits.push('old:'+v),latest=v=>h.exits.push('latest:'+v);
 const a=h.render(store,'reedbank',old);a.surface.current={snapshot:()=>[7,8,9]};
 const fail=a.requestExit('map');assert.equal(await a.requestExit('close'),false);assert.equal(h.requests.length,1);
 h.requests[0].resolve(false);assert.equal(await fail,false);
 let b=h.render(store,'reedbank',latest);assert.equal(b.boundaryError,true);assert.equal(b.pending,false);assert.equal(b.blocked(),true);b.dismiss();
 b=h.render(store,'reedbank',latest);assert.equal(b.blocked(),false);assert.equal(b.boundaryError,false);
 const done=b.requestExit('map');assert.deepEqual(h.requests[1].position,[7,8,9]);h.requests[1].resolve(true);
 assert.equal(await done,true);assert.deepEqual(h.exits,['latest:map']);h.unmount();assert.equal(h.listeners.size,0);
});
test('unmount blocks delayed success and leaves no native-back listener',async()=>{
 const h=harness(),store=h.store(),callback=v=>h.exits.push(v);
 const a=h.render(store,'burrow',callback),first=a.requestExit('close');h.unmount();
 assert.equal(h.listeners.size,0);assert.equal(a.blocked(),true);h.requests[0].resolve(true);assert.equal(await first,false);assert.deepEqual(h.exits,[]);
});
test('native Back is owned by the active effect and cannot replay a retired listener',async()=>{
 const h=harness(),store=h.store(),callback=v=>h.exits.push(v);
 const a=h.render(store,'millmere',callback),oldBack=h.listeners.get('madger-native-back');
 h.replay();oldBack();assert.equal(h.requests.length,0);
 h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);assert.equal(a.locked.current,true);
 h.requests[0].resolve(true);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(h.exits,['close']);h.unmount();
});

// Controlled mount/disposal ownership tests; no graphics or storage claims.
const mountFile=path.join(__dirname,'../src/game/expedition/settlement-mount.ts');
const mountCode=ts.transpileModule(fs.readFileSync(mountFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mountExports={};vm.runInNewContext(mountCode,{exports:mountExports,AbortController});
const {createSettlementMount}=mountExports;
test('late scene disposal cannot write a position or replace the active surface',()=>{
 const surface={current:null},old=createSettlementMount(surface);old.dispose();
 const current=createSettlementMount(surface),next={snapshot:()=>[4,5,6],dispose(){}};assert(current.attach(next));
 let disposed=0;const late={snapshot:()=>[1,2,3],dispose(){disposed++;assert(!old.canSavePosition());assert(!old.live());}};
 assert.equal(old.attach(late),false);assert.equal(disposed,1);assert.equal(surface.current,next);assert(old.signal.aborted);assert(current.live());
});
test('installed scene preserves its final checkpoint but cannot interact or depart during cleanup',()=>{
 const surface={current:null},owner=createSettlementMount(surface);let writes=0;
 const s={snapshot:()=>[1,2,3],dispose(){assert(!owner.live());assert(owner.canSavePosition());assert(!owner.signal.aborted);writes++;owner.dispose();}};
 assert(owner.attach(s));assert(owner.live());assert(owner.canSavePosition());owner.dispose();owner.dispose();
 assert.equal(writes,1);assert.equal(surface.current,null);assert(owner.signal.aborted);assert(!owner.canSavePosition());assert(!owner.live());
});
test('throwing disposal still aborts callbacks and clears only the owned surface',()=>{
 const surface={current:null},owner=createSettlementMount(surface),error=Error('graphics disposal failed');
 owner.attach({snapshot:()=>[1,2,3],dispose(){throw error;}});
 assert.throws(()=>owner.dispose(),e=>e===error);assert(owner.signal.aborted);assert.equal(surface.current,null);assert(!owner.live());assert(!owner.canSavePosition());
});
test('an obsolete installed scene cannot clear or save over a replacement surface',()=>{
 const surface={current:null},old=createSettlementMount(surface);let retired=0;
 const installed={snapshot:()=>[1,2,3],dispose(){retired++;assert(!old.canSavePosition());assert(!old.live());}};assert(old.attach(installed));assert.equal(surface.current,installed);assert(old.live());
 const current=createSettlementMount(surface);const next={snapshot:()=>[4,5,6],dispose(){}};assert(current.attach(next));assert(!old.live());assert(!old.canSavePosition());old.dispose();
 assert.equal(retired,1);assert.equal(surface.current,next);assert(current.canSavePosition());assert(old.signal.aborted);
});
test('retiring a pending mount neither clears another owner nor admits late callbacks',()=>{
 const surface={current:null},old=createSettlementMount(surface),current=createSettlementMount(surface);const next={snapshot:()=>[4,5,6],dispose(){}};
 current.attach(next);assert(!old.live());assert(!old.canSavePosition());old.dispose();assert.equal(surface.current,next);assert(!old.live());assert(!old.canSavePosition());assert(current.live());
});
