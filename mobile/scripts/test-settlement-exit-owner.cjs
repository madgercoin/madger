'use strict';
// Controlled hook lifecycle regression, not a mounted game or storage test.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const file=path.join(__dirname,'../src/game/expedition/use-settlement-exit.ts');
const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness(boundary){
 const slots=[],effects=[],listeners=new Map(),requests=[],exits=[];let cursor=0;
 const changed=(a,b)=>!a||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
 const react={
  useRef(value){const i=cursor++;return slots[i]??(slots[i]={current:value});},
  useState(value){const i=cursor++;if(!slots[i])slots[i]={value};return [slots[i].value,v=>{slots[i].value=v;}];},
  useCallback(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps))slots[i]={fn,deps};return slots[i].fn;},
  useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const previous=slots[i];const slot={fn,deps,cleanup:null};slots[i]=slot;effects.push({previous,slot});}},
 };
 const window={addEventListener(name,fn){assert(!listeners.has(name));listeners.set(name,fn);},removeEventListener(name,fn){assert.equal(listeners.get(name),fn);listeners.delete(name);}};
 const confirmSettlementExit=boundary??((store,place,position)=>new Promise((resolve,reject)=>requests.push({store,place,position,resolve,reject})));
 const exports={};vm.runInNewContext(code,{exports,window,require:name=>name==='react'?react:name==='./settlement-boundary'?{confirmSettlementExit}:assert.fail(name)});
 const store=()=>({getSnapshot:()=>({error:null})});
 const render=(owner,place,callback)=>{cursor=0;const value=exports.useSettlementExit(owner,place,callback);const batch=effects.splice(0);for(const {previous} of batch)previous?.cleanup?.();for(const {slot} of batch)slot.cleanup=slot.fn();return value;};
 const replay=()=>{const active=slots.filter(s=>s?.cleanup);for(const s of active)s.cleanup();for(const s of active)s.cleanup=s.fn();};
 const unmount=()=>{for(const s of slots)s?.cleanup?.();};
 return {store,render,replay,unmount,requests,exits,listeners};
}
for(const place of ['burrow','latchford','reedbank','millmere'])test(place+' replacement store owns its own departure even while the old receipt drains',async()=>{
 const h=harness(),old=h.store(),next=h.store(),oldCallback=v=>{h.exits.push('old:'+v);return true;},newCallback=v=>{h.exits.push('new:'+v);return true;};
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
 const h=harness(),store=h.store(),callback=v=>{h.exits.push(v);return true;};
 const a=h.render(store,'burrow',callback),first=a.requestExit('map');
 const b=h.render(store,'latchford',callback),second=b.requestExit('close');
 assert.equal(h.requests.length,2);h.requests[0].reject(Error('old disk failure'));assert.equal(await first,false);
 const pending=h.render(store,'latchford',callback);assert.equal(pending.pending,true);assert.equal(pending.boundaryError,false);assert.equal(b.locked.current,true);
 h.requests[1].resolve(true);assert.equal(await second,true);assert.deepEqual(h.exits,['close']);h.unmount();
});
test('effect cleanup/replay retires pending navigation even with unchanged store and place',async()=>{
 const h=harness(),store=h.store(),callback=v=>{h.exits.push(v);return true;};
 const a=h.render(store,'millmere',callback),first=a.requestExit('map');h.replay();
 assert.equal(a.locked.current,false);const second=a.requestExit('close');assert.equal(h.requests.length,2);
 h.requests[0].resolve(true);assert.equal(await first,false);assert.equal(a.locked.current,true);assert.deepEqual(h.exits,[]);
 h.requests[1].resolve(true);assert.equal(await second,true);assert.deepEqual(h.exits,['close']);h.unmount();
});
test('same owner uses latest callback, exact pose and ordinary failure recovery',async()=>{
 const h=harness(),store=h.store(),old=v=>{h.exits.push('old:'+v);return true;},latest=v=>{h.exits.push('latest:'+v);return true;};
 const a=h.render(store,'reedbank',old);a.surface.current={snapshot:()=>[7,8,9]};
 const fail=a.requestExit('map');assert.equal(await a.requestExit('close'),false);assert.equal(h.requests.length,1);
 h.requests[0].resolve(false);assert.equal(await fail,false);
 let b=h.render(store,'reedbank',latest);assert.equal(b.boundaryError,true);assert.equal(b.pending,false);assert.equal(b.blocked(),true);b.dismiss();
 b=h.render(store,'reedbank',latest);assert.equal(b.blocked(),false);assert.equal(b.boundaryError,false);
 const done=b.requestExit('map');assert.deepEqual(h.requests[1].position,[7,8,9]);h.requests[1].resolve(true);
 assert.equal(await done,true);assert.deepEqual(h.exits,['latest:map']);h.unmount();assert.equal(h.listeners.size,0);
});
test('unmount blocks delayed success and leaves no native-back listener',async()=>{
 const h=harness(),store=h.store(),callback=v=>{h.exits.push(v);return true;};
 const a=h.render(store,'burrow',callback),first=a.requestExit('close');h.unmount();
 assert.equal(h.listeners.size,0);assert.equal(a.blocked(),true);h.requests[0].resolve(true);assert.equal(await first,false);assert.deepEqual(h.exits,[]);
});
test('native Back is owned by the active effect and cannot replay a retired listener',async()=>{
 const h=harness(),store=h.store(),callback=v=>{h.exits.push(v);return true;};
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

// The Millmere recovery button shares the exact departure owner and lock.
function retryStore(){
 const state={ready:true,error:'disk interrupted',saving:false},retries=[],flushes=[];
 return {state,retries,flushes,getSnapshot:()=>state,retry:()=>new Promise((resolve,reject)=>retries.push({resolve,reject})),flush:()=>new Promise(resolve=>flushes.push(resolve))};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('replacement settlement retains its departure lock when an obsolete retry finishes',async()=>{
 const h=harness(),old=retryStore(),next=retryStore(),cb=v=>{h.exits.push(v);return true;};
 const a=h.render(old,'millmere',cb),first=a.retrySave();assert(a.locked.current);assert.equal(await a.requestExit('close'),false);
 const b=h.render(next,'millmere',cb);next.state.error=null;const departure=b.requestExit('close');assert(b.locked.current);assert.equal(h.requests.length,1);
 old.state.error=null;old.retries[0].resolve();await tick();assert.equal(old.flushes.length,1);old.flushes[0]();assert.equal(await first,false);
 assert(b.locked.current);assert.equal(await b.requestExit('close'),false);h.requests[0].resolve(true);assert.equal(await departure,true);assert.deepEqual(h.exits,['close']);h.unmount();
});
test('same-store effect replay cannot clear a replacement retry or its failed receipt',async()=>{
 const h=harness(),store=retryStore(),cb=v=>{h.exits.push(v);return true;},a=h.render(store,'millmere',cb),first=a.retrySave();h.replay();
 const second=a.retrySave();assert.equal(store.retries.length,2);store.retries[0].resolve();await tick();store.flushes[0]();assert.equal(await first,false);
 assert(a.locked.current);assert.equal(h.render(store,'millmere',cb).retrying,true);store.retries[1].reject(Error('disk failure'));assert.equal(await second,false);
 const b=h.render(store,'millmere',cb);assert(!b.locked.current);assert(b.boundaryError);assert(!b.retrying);h.unmount();
});
test('recovery waits for the actual durable flush, blocks duplicate retry and clears failure only on success',async()=>{
 const h=harness(),store=retryStore(),cb=v=>{h.exits.push(v);return true;},a=h.render(store,'millmere',cb),first=a.retrySave();
 assert.equal(await a.retrySave(),false);assert.equal(store.retries.length,1);store.state.error=null;store.retries[0].resolve();await tick();
 assert(a.locked.current);assert.equal(await a.requestExit('map'),false);assert.equal(h.render(store,'millmere',cb).retrying,true);store.flushes[0]();assert.equal(await first,true);
 const b=h.render(store,'millmere',cb);assert(!b.locked.current);assert(!b.boundaryError);assert(!b.retrying);assert(!b.blocked());h.unmount();
});
for(const issue of ['error','saving','not-ready'])test('retry does not accept an unresolved '+issue+' snapshot',async()=>{
 const h=harness(),store=retryStore(),cb=()=>assert.fail('unexpected navigation'),a=h.render(store,'millmere',cb),first=a.retrySave();
 store.state.error=issue==='error'?'still failing':null;store.state.saving=issue==='saving';store.state.ready=issue!=='not-ready';store.retries[0].resolve();await tick();store.flushes[0]();assert.equal(await first,false);
 const b=h.render(store,'millmere',cb);assert(b.boundaryError);assert(!b.retrying);assert(b.blocked());h.unmount();
});
test('unmounted recovery drains without admitting another retry',async()=>{
 const h=harness(),store=retryStore(),a=h.render(store,'millmere',()=>assert.fail('unexpected navigation')),first=a.retrySave();h.unmount();
 assert.equal(await a.retrySave(),false);store.state.error=null;store.retries[0].resolve();await tick();store.flushes[0]();assert.equal(await first,false);assert.equal(h.listeners.size,0);assert(a.blocked());
});

// Exercise actual settlement button wiring and Native Back listeners.
function recordsHarness(place='millmere'){
 const variants={millmere:['millmere-records.tsx','MillmereRecords','madgerMountMillmere'],burrow:['burrow-hub.tsx','BurrowHub','madgerMountBurrowHub'],latchford:['latchford-settlement.tsx','LatchfordSettlement','madgerMountLatchford'],reedbank:['reedbank-kitchen.tsx','ReedbankKitchen','madgerMountReedbank']};
 const [componentPath,componentName,mountName]=variants[place];
 const slots=[],effects=[],listeners=new Map(),departures=[],exits=[];let cursor=0;
 const changed=(a,b)=>!a||a.length!==b.length||a.some((v,i)=>!Object.is(v,b[i]));
 const react={
  useRef(value){const i=cursor++;return slots[i]??(slots[i]={current:value});},
  useState(value){const i=cursor++;if(!slots[i])slots[i]={value:typeof value==='function'?value():value};return [slots[i].value,v=>{slots[i].value=typeof v==='function'?v(slots[i].value):v;}];},
  useCallback(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps))slots[i]={fn,deps};return slots[i].fn;},
  useEffect(fn,deps){const i=cursor++;if(changed(slots[i]?.deps,deps)){const previous=slots[i],slot={deps,fn,cleanup:null};slots[i]=slot;effects.push({previous,slot});}},
 };
 const window={[mountName]:()=>Promise.reject(Error('graphics intentionally not mounted')),addEventListener(name,fn){assert(!listeners.has(name));listeners.set(name,fn);},removeEventListener(name,fn){assert.equal(listeners.get(name),fn);listeners.delete(name);}};
 const hook={};vm.runInNewContext(code,{exports:hook,window,require:name=>name==='react'?react:name==='./settlement-boundary'?{confirmSettlementExit:(store,place,position)=>new Promise(resolve=>departures.push({store,place,position,resolve}))}:assert.fail(name)});
 const componentCode=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',componentPath),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const component={},jsx=(type,props)=>({type,props});
 vm.runInNewContext(componentCode,{exports:component,window,require:name=>{
  if(name==='react')return react;if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
  if(name==='react-native')return {View:'View',Text:'Text',Pressable:'Pressable',Platform:{OS:'web'},StyleSheet:{create:x=>x,absoluteFill:{}}};
  if(name==='./profile')return {};if(name==='./use-settlement-exit')return hook;
  if(name==='./settlement-mount')return {createSettlementMount:()=>({live:()=>false,dispose(){}})};
  return assert.fail(name);
 }});
 const render=store=>{cursor=0;const node=component[componentName]({store,progress:{},calm:true,onExit:v=>{exits.push(v);return true;},saveError:store.state.error,onRetrySave:()=>{void store.retry();}});const batch=effects.splice(0);for(const {previous} of batch)previous?.cleanup?.();for(const {slot} of batch)slot.cleanup=slot.fn();return node;};
 function button(node,label){if(Array.isArray(node)){for(const child of node){const match=button(child,label);if(match)return match;}}else if(node&&typeof node==='object'){if(node.type==='Pressable'&&node.props.children?.props?.children===label)return node.props;return button(node.props?.children,label);}return null;}
 return {render,button,departures,exits,back:()=>listeners.get('madger-native-back')(),unmount:()=>{for(const s of slots)s?.cleanup?.();}};
}
test('real Millmere retry button cannot release a newer Native Back departure',async()=>{
 const h=recordsHarness(),old=retryStore(),next=retryStore();let button=h.button(h.render(old),'Retry settlement save');assert(button&&!button.disabled);button.onPress();assert.equal(old.retries.length,1);
 next.state.error=null;h.render(next);h.back();assert.equal(h.departures.length,1);assert.equal(h.departures[0].store,next);
 old.state.error=null;old.retries[0].resolve();await tick();old.flushes[0]();await tick();
 h.back();assert.equal(h.departures.length,1,'retired retry must not release the newer Native Back lock');h.departures[0].resolve(true);await tick();assert.deepEqual(h.exits,['close']);h.unmount();
});


for(const place of ['burrow','latchford','reedbank'])test('real '+place+' retry button owns departure through the durable flush',async()=>{
 const h=recordsHarness(place),store=retryStore();
 const button=h.button(h.render(store),'Retry settlement save');assert(button&&!button.disabled);
 // Two presses can arrive before React commits the disabled button.
 button.onPress();button.onPress();assert.equal(store.retries.length,1);
 store.state.error=null;
 let pending=h.button(h.render(store),'Retry settlement save');
 assert(pending&&pending.disabled,'recovery overlay must remain until durable confirmation');
 h.back();assert.equal(h.departures.length,0);
 store.retries[0].resolve();await tick();assert.equal(store.flushes.length,1);
 pending=h.button(h.render(store),'Retry settlement save');assert(pending&&pending.disabled);
 h.back();assert.equal(h.departures.length,0);
 store.flushes[0]();await tick();
 assert.equal(h.button(h.render(store),'Retry settlement save'),null);
 h.back();assert.equal(h.departures.length,1);assert.equal(h.departures[0].store,store);
 h.departures[0].resolve(true);await tick();assert.deepEqual(h.exits,['close']);h.unmount();
});

// Exercise the real boundary and hook together with controlled flush receipts.
// Geometry and storage are fixtures; the ownership and await ordering are real.
const boundaryFile=path.join(__dirname,'../src/game/expedition/settlement-boundary.ts');
const boundaryCode=ts.transpileModule(fs.readFileSync(boundaryFile,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const boundaryExports={};vm.runInNewContext(boundaryCode,{exports:boundaryExports,require:name=>{
 assert.equal(name,'./profile');return {normalizeHub:x=>x,millmereEligible:()=>true,millmerePositionAllowed:()=>true};
}});
function boundaryStore(place){
 const local={position:[1,2,3]},state={ready:true,saving:false,error:null,profile:{world:{at:place,hub:local,settlements:{[place]:local}}}},flushes=[],writes=[];
 const save=position=>{writes.push(Array.from(position));local.position=Array.from(position);return Promise.resolve(true);};
 return {state,local,writes,flushes,getSnapshot:()=>state,flush:()=>new Promise(resolve=>flushes.push(resolve)),saveHubPosition:save,saveLatchfordPosition:save,saveReedbankPosition:save,saveMillmerePosition:save};
}
for(const place of ['burrow','latchford','reedbank','millmere']){
 test(place+' retired exit cannot submit a new pose write after its initial flush',async()=>{
  const h=harness(boundaryExports.confirmSettlementExit),store=boundaryStore(place),a=h.render(store,place,v=>{h.exits.push(v);return true;});
  a.surface.current={snapshot:()=>[1,2,3]};const old=a.requestExit('map');assert.equal(store.flushes.length,1);
  h.replay();a.surface.current={snapshot:()=>[4,5,6]};store.local.position=[4,5,6];
  store.flushes[0]();await tick();assert.deepEqual(store.writes,[],'retired boundary submitted a stale pose');assert.equal(await old,false);assert.deepEqual(store.local.position,[4,5,6]);assert.deepEqual(h.exits,[]);
  const next=a.requestExit('close');store.flushes[1]();await tick();assert.deepEqual(store.writes,[[4,5,6]]);store.flushes[2]();assert.equal(await next,true);assert.deepEqual(h.exits,['close']);h.unmount();
 });
 test(place+' already submitted pose drains after retirement without navigating',async()=>{
  const h=harness(boundaryExports.confirmSettlementExit),store=boundaryStore(place),a=h.render(store,place,v=>{h.exits.push(v);return true;});
  a.surface.current={snapshot:()=>[1,2,3]};const old=a.requestExit('map');store.flushes[0]();await tick();assert.deepEqual(store.writes,[[1,2,3]]);assert.equal(store.flushes.length,2);
  h.replay();store.flushes[1]();assert.equal(await old,false);assert.deepEqual(store.writes,[[1,2,3]]);assert.deepEqual(h.exits,[]);assert.equal(a.locked.current,false);h.unmount();
 });
}

 // A cleared error string is not a durable receipt: a newer queued write or
 // interrupted flush can leave recovery incomplete. Native Back and stale
 // dismissal callbacks must not bypass the recovery owner.
 for(const place of ['burrow','latchford','reedbank','millmere'])for(const issue of ['saving','not-ready','rejected'])test(place+' retains recovery after '+issue+' with a cleared store error',async()=>{
  const h=harness(),store=retryStore(),cb=v=>{h.exits.push(v);return true;};
  let a=h.render(store,place,cb);const first=a.retrySave();store.state.error=null;store.retries[0].resolve();await tick();
  store.state.saving=issue==='saving';store.state.ready=issue!=='not-ready';
  if(issue==='rejected'){// The adapter rejects its flush after clearing the displayed error.
   // retryStore's ordinary flush only resolves; use the pending callback below.
   store.flushes[0](Promise.reject(Error('flush interrupted')));
  }else store.flushes[0]();
  assert.equal(await first,false);a=h.render(store,place,cb);assert(a.boundaryError&&a.blocked());
  a.dismiss();h.listeners.get('madger-native-back')();assert.equal(h.requests.length,0);
  a=h.render(store,place,cb);assert(a.recoveryRequired&&a.blocked());
  store.state.saving=false;store.state.ready=true;
  const second=a.retrySave();store.retries[1].resolve();await tick();store.flushes[1]();assert.equal(await second,true);
  a=h.render(store,place,cb);assert(!a.recoveryRequired&&!a.blocked());h.listeners.get('madger-native-back')();assert.equal(h.requests.length,1);
  h.requests[0].resolve(true);await tick();assert.deepEqual(h.exits,['close']);h.unmount();
 });
 for(const place of ['burrow','latchford','reedbank','millmere'])test('real '+place+' recovery controls remain available after an unconfirmed retry',async()=>{
  const h=recordsHarness(place),store=retryStore();
  h.button(h.render(store),'Retry settlement save').onPress();
  store.state.error=null;store.retries[0].resolve();await tick();store.state.saving=true;store.flushes[0]();await tick();
  const node=h.render(store),retry=h.button(node,'Retry settlement save');
  assert(retry&&!retry.disabled,'unconfirmed recovery needs an enabled retry button');
  assert.equal(h.button(node,'Continue exploring'),null);h.back();assert.equal(h.departures.length,0);
  const exit=h.button(node,place==='millmere'?'Save and return to Expedition':'Return to Expedition');if(exit)assert(exit.disabled);
  store.state.saving=false;retry.onPress();store.retries[1].resolve();await tick();store.flushes[1]();await tick();
  assert.equal(h.button(h.render(store),'Retry settlement save'),null);h.back();assert.equal(h.departures.length,1);h.departures[0].resolve(true);await tick();assert.deepEqual(h.exits,['close']);h.unmount();
 });

// A confirmed write is necessary but not sufficient: the parent must accept
// the same opening before the child reports navigation or retains its lock.
for(const place of ['burrow','latchford','reedbank','millmere'])test(place+' rejected parent handoff remains recoverable after confirmed save',async()=>{
 const h=harness(),store=h.store();let accepts=false,attempts=0;
 const cb=mode=>{attempts++;if(!accepts)return false;h.exits.push(mode);return true;};
 let a=h.render(store,place,cb),first=a.requestExit('map');h.requests[0].resolve(true);
 assert.equal(await first,false);a=h.render(store,place,cb);assert(!a.locked.current);assert(!a.pending);assert(a.boundaryError);assert(a.blocked());assert.equal(attempts,1);assert.deepEqual(h.exits,[]);
 a.dismiss();a=h.render(store,place,cb);assert(!a.blocked());accepts=true;
 const second=a.requestExit('close');h.requests[1].resolve(true);assert.equal(await second,true);assert.equal(attempts,2);assert.deepEqual(h.exits,['close']);h.unmount();
});
