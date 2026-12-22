const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const root=path.join(__dirname,'..'),legacy='madger-expedition-3d-v1';
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function loadProtocol(globals={}){
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'src/game/expedition/native-save-protocol.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,setTimeout,clearTimeout,...globals});return exports;
}
const protocol=loadProtocol(),key=protocol.NATIVE_SAVE_KEY,sessionKey=protocol.NATIVE_SESSION_KEY;
const payload=coins=>JSON.stringify({version:1,coins});
const envelope=(generation,value,lineage='lineage-one')=>protocol.encodeEnvelope({version:1,lineage,generation,payload:value});
function fixture(options={}){
 const timers=new Map(),native=options.native??new Map(),local=options.local??new Map(),requests=[],writes=[],observations=[];let receive,timerId=0;
 const api=loadProtocol({setTimeout:(callback,ms)=>{assert.equal(ms,10_000);timers.set(++timerId,callback);return timerId;},clearTimeout:id=>timers.delete(id)});
 const initial={ [legacy]:native.get(legacy)??null,[key]:native.get(key)??null,[sessionKey]:options.session??'host-one'};
 const storage={getItem:async k=>native.get(k)??null,setItem:async(k,v)=>{if(options.write)await options.write(k,v);writes.push([k,v]);native.set(k,v);}};
 const client=api.createNativeSaveClient({legacyKey:legacy,initial:()=>initial,
  local:{getItem:k=>local.get(k)??null,setItem:(k,v)=>{if(options.mirrorError)throw Error('local quota');local.set(k,v);}},
  post:message=>requests.push(api.parseSaveRequest(message)),listen:callback=>{receive=callback;},observe:(request,mirrored)=>{options.observe?.(request,mirrored);observations.push(api.nativeSaveObservation(request,1234,mirrored));}});
 return {api,client,native,local,requests,writes,observations,timers,
  timeout(){assert.equal(timers.size,1);[...timers.values()][0]();},
  ack(index,changes={}){receive({...api.saveAcknowledgement(requests[index],true),...changes});},
  async commit(index,deliver=true){let ok=true;try{await api.commitNativeSave(storage,requests[index]);}catch{ok=false;}if(deliver)receive(api.saveAcknowledgement(requests[index],ok));return ok;},
 };
}

test('legacy-only migration keeps local-first compatibility and both raw originals',async()=>{
 for(const [a,b,wanted] of [[payload(1),payload(2),payload(2)],[payload(1),'{bad',payload(1)],['{bad',payload(2),payload(2)],[payload(1),null,payload(1)]]){
  const native=new Map([[legacy,a]]),local=new Map(b===null?[]:[[legacy,b]]),f=fixture({native,local});
  let ready=false;const read=f.client.getItem().then(value=>{ready=true;return value;});await turn();
  assert.equal(ready,false);assert.equal(f.local.has(key),false);assert.equal(f.requests[0].operation,'restore');
  await f.commit(0);assert.equal(await read,wanted);assert.equal(native.get(legacy),a);assert.equal(local.get(legacy),b??undefined);
  assert.equal(protocol.parseEnvelope(native.get(key)).payload,wanted);
 }
});
test('invalid legacy-only records are retained and never replaced by defaults',async()=>{
 const native=new Map([[legacy,'{broken']]),local=new Map([[legacy,'{"version":2}']]),f=fixture({native,local});
 await assert.rejects(f.client.getItem(),/No supported legacy/);assert.equal(f.requests.length,0);assert.equal(f.writes.length,0);
 assert.equal(native.get(legacy),'{broken');assert.equal(local.get(legacy),'{"version":2}');
});
test('new envelope conflicts and malformed metadata fail closed before any write',async()=>{
 const a=envelope(2,payload(2));
 for(const b of [envelope(2,payload(3)),envelope(3,payload(3),'other-lineage'),'{bad',JSON.stringify({version:1,lineage:'lineage-one',generation:NaN,payload:payload(2)})]){
  const native=new Map([[key,a]]),local=new Map([[key,b]]),f=fixture({native,local});
  await assert.rejects(f.client.getItem());assert.equal(f.requests.length,0);assert.equal(native.get(key),a);assert.equal(local.get(key),b);
 }
});
test('higher native generation beats stale local and legacy records only after exact ACK',async()=>{
 const current=envelope(4,payload(4)),native=new Map([[key,current],[legacy,payload(99)]]),local=new Map([[key,envelope(2,payload(2))],[legacy,payload(100)]]),f=fixture({native,local});
 let ready=false;const read=f.client.getItem().then(value=>{ready=true;return value;});await turn();assert.equal(ready,false);
 assert.equal(f.requests[0].envelope,current);await f.commit(0);assert.equal(await read,payload(4));assert.equal(f.writes.length,0);
 assert.equal(local.get(key),current);assert.equal(local.get(legacy),payload(100));assert.equal(native.get(legacy),payload(99));
});
test('higher valid local generation repairs native before the game can read it',async()=>{
 const a=envelope(2,payload(2)),b=envelope(4,payload(4)),native=new Map([[key,a]]),local=new Map([[key,b]]),f=fixture({native,local});
 const read=f.client.getItem();await turn();assert.equal(f.requests[0].expected,a);assert.equal(native.get(key),a);
 await f.commit(0);assert.equal(await read,payload(4));assert.equal(native.get(key),b);assert.equal(f.writes.length,1);
});
test('delayed native write does not mirror, emit success, or resolve the caller early',async()=>{
 let release;const f=fixture({write:()=>new Promise(resolve=>{release=resolve;})});await f.client.getItem();
 let done=false;const save=f.client.setItem(payload(1)).then(()=>{done=true;});await turn();
 const committing=f.commit(0);await turn();assert.equal(done,false);assert.equal(f.observations.length,0);assert.equal(f.local.has(key),false);
 release();await committing;await save;assert.equal(done,true);assert.equal(f.observations.length,1);assert.equal(f.observations[0].mirrored,true);
});
test('client serializes later payloads behind the exact active acknowledgement',async()=>{
 const f=fixture();await f.client.getItem();const a=f.client.setItem(payload(1)),b=f.client.setItem(payload(2));await turn();
 assert.equal(f.requests.length,1);await f.commit(0);await a;await turn();assert.equal(f.requests.length,2);
 assert.equal(f.requests[1].expected,f.requests[0].envelope);assert.equal(protocol.parseEnvelope(f.requests[1].envelope).generation,2);
 await f.commit(1);await b;assert.equal(protocol.parseEnvelope(f.native.get(key)).payload,payload(2));
});
test('write failure leaves local data and generation unchanged, then exact retry can recover',async()=>{
 let failing=true;const f=fixture({write:async()=>{if(failing)throw Error('disk failed');}});await f.client.getItem();
 const first=assert.rejects(f.client.setItem(payload(1)),/could not commit/);await turn();assert.equal(await f.commit(0),false);await first;
 assert.equal(f.local.has(key),false);assert.equal(f.observations.length,0);failing=false;
 const retry=f.client.setItem(payload(1));await turn();assert.equal(f.requests[1].envelope,f.requests[0].envelope);
 await f.commit(1);await retry;assert.equal(f.requests.length,2);assert.equal(protocol.parseEnvelope(f.native.get(key)).generation,1);
});
test('lost ACK for committed A is idempotently reconciled before newer in-memory B',async()=>{
 let release,calls=0;const f=fixture({write:async()=>{if(++calls===1)await new Promise(resolve=>{release=resolve;});}});await f.client.getItem();const failed=assert.rejects(f.client.setItem(payload(1)),/timed out/);await turn();
 const oldCommit=f.commit(0,false);await turn();f.timeout();await failed;assert.equal(f.local.has(key),false);assert.equal(f.observations.length,0);
 let done=false;const newer=f.client.setItem(payload(2)).then(()=>{done=true;});await turn();assert.equal(f.requests.length,2);
 assert.equal(f.requests[1].envelope,f.requests[0].envelope);assert.notEqual(f.requests[1].requestId,f.requests[0].requestId);
 release();await oldCommit;f.ack(0);await turn();assert.equal(f.requests.length,2);assert.equal(done,false,'late A ACK cannot settle the reconciliation request');
 await f.commit(1);await turn();assert.equal(f.requests.length,3);assert.equal(protocol.parseEnvelope(f.requests[2].envelope).payload,payload(2));
 assert.equal(protocol.parseEnvelope(f.requests[2].envelope).generation,2);f.ack(1);await turn();assert.equal(done,false);
 await f.commit(2);await newer;assert.equal(protocol.parseEnvelope(f.native.get(key)).payload,payload(2));assert.equal(f.writes.length,2,'exact A retransmission is not written twice');
});
test('same-client reads reconcile an uncertain commit instead of returning an older value',async()=>{
 const f=fixture();await f.client.getItem();const failed=assert.rejects(f.client.setItem(payload(7)),/timed out/);await turn();await f.commit(0,false);f.timeout();await failed;
 let done=false;const read=f.client.getItem().then(value=>{done=true;return value;});await turn();assert.equal(done,false);assert.equal(f.requests[1].envelope,f.requests[0].envelope);
 await f.commit(1);assert.equal(await read,payload(7));assert.equal(f.writes.length,1);
});
test('wrong payload, cross-session, stale and duplicate ACKs cannot settle another request',async()=>{
 const f=fixture();await f.client.getItem();let done=false;const first=f.client.setItem(payload(1)).then(()=>{done=true;});await turn();
 for(const change of [{sessionId:'other-session'},{requestId:'other-request'},{envelope:envelope(1,payload(9))},{version:2},{ok:'true'}])f.ack(0,change);
 await turn();assert.equal(done,false);await f.commit(0);await first;
 done=false;const second=f.client.setItem(payload(2)).then(()=>{done=true;});await turn();f.ack(0);await turn();assert.equal(done,false);await f.commit(1);await second;
});
test('same-host page reload receives a new client session and rejects replayed ACK props',async()=>{
 const native=new Map([[key,envelope(1,payload(1))]]),a=fixture({native}),first=a.client.getItem();await turn();await a.commit(0);await first;
 const b=fixture({native});let done=false;const read=b.client.getItem().then(value=>{done=true;return value;});await turn();
 assert.notEqual(a.requests[0].sessionId,b.requests[0].sessionId);b.ack(0,{sessionId:a.requests[0].sessionId,requestId:a.requests[0].requestId});await turn();assert.equal(done,false);
 await b.commit(0);assert.equal(await read,payload(1));
});
test('optional local mirror failure preserves authoritative native save and exact ACK evidence',async()=>{
 const old=envelope(1,payload(1)),native=new Map([[key,old]]),local=new Map([[key,old]]),f=fixture({native,local,mirrorError:true});
 const read=f.client.getItem();await turn();await f.commit(0);await read;
 const saved=f.client.setItem(payload(2));await turn();await f.commit(1);await saved;
 assert.equal(local.get(key),old);assert.equal(await f.client.getItem(),payload(2));assert.equal(f.observations[1].mirrored,false);
 const cold=fixture({native,local});const restored=cold.client.getItem();await turn();await cold.commit(0);assert.equal(await restored,payload(2));
});
test('native CAS rejects same-generation replacement, stale prior, and wrong lineage',async()=>{
 const current=envelope(3,payload(3)),native=new Map([[key,current]]),writes=[];
 const storage={getItem:async k=>native.get(k)??null,setItem:async(k,v)=>{writes.push(v);native.set(k,v);}};
 for(const [expected,next] of [[current,envelope(3,payload(4))],[envelope(2,payload(2)),envelope(4,payload(4))],[current,envelope(4,payload(4),'different')]]){
  await assert.rejects(protocol.commitNativeSave(storage,{operation:'write',expected,envelope:next}));
 }
 assert.equal(writes.length,0);assert.equal(native.get(key),current);
});
test('profile and entire escaped-message limits reject oversized saves before dispatch',async()=>{
 const f=fixture();await f.client.getItem();await assert.rejects(f.client.setItem(JSON.stringify({version:1,note:'x'.repeat(protocol.NATIVE_PROFILE_LIMIT)})),/oversized/);assert.equal(f.requests.length,0);
 const request={type:'save-profile',version:1,hostSessionId:'host',sessionId:'page',requestId:'request',operation:'write',expected:null,envelope:envelope(1,payload(1))};
 assert.throws(()=>protocol.parseSaveRequest(JSON.stringify({...request,oversize:'x'.repeat(protocol.NATIVE_MESSAGE_LIMIT)})),/transfer limit/);
 const escaped=JSON.stringify({version:1,note:'\\'.repeat(131055)});assert(escaped.length<=protocol.NATIVE_PROFILE_LIMIT);
 const accepted=f.client.setItem(escaped);await turn();await f.commit(0);await accepted;const original=f.native.get(key);
 await assert.rejects(f.client.setItem(escaped),/transfer limit/);assert.equal(f.requests.length,1,'actual escaped prior-plus-next request rejects before dispatch');assert.equal(f.native.get(key),original);
});
test('public native ACK receipt copies exact river state without seed or profile data',()=>{
 const state={revision:1,seed:987,mode:'paused',tick:328,distance:0,x:0,vx:0,speed:0,heading:0,hull:3,contactCooldown:0,berthTicks:0,cargo:0,used:[]};
 const profile={version:1,coins:52,privateNote:'not logged',riverJourney:{runId:'earned-run',routeId:'WAY-03',courseId:'way03-upstream-river',state}};
 const request={sessionId:'current-page',requestId:'request-4',operation:'write',envelope:envelope(4,JSON.stringify(profile))};
 const observed=protocol.nativeSaveObservation(request,12345,true);
 assert.equal(observed.river.tick,328);assert.equal(observed.generation,4);assert.equal(observed.at,12345);
 for(const forbidden of ['seed','coins','privateNote','payload','envelope'])assert.equal(JSON.stringify(observed).includes('"'+forbidden+'"'),false);
 observed.river.used.push(30001);assert.deepEqual(state.used,[]);
});

test('diagnostic failure after legacy migration cannot block loading or repeat the restore',async()=>{
 const native=new Map([[legacy,payload(7)]]);let attempts=0;
 const f=fixture({native,observe:()=>{attempts++;throw Error('diagnostic failed');}});
 const read=f.client.getItem();read.catch(()=>{});await turn();assert.equal(f.requests[0].operation,'restore');
 assert.equal(await f.commit(0),true);assert.equal(await read,payload(7));
 assert.equal(await f.client.getItem(),payload(7));assert.equal(f.requests.length,1);assert.equal(f.writes.length,1);
 assert.equal(f.local.get(key),native.get(key));assert.equal(attempts,1);assert.equal(f.observations.length,0);
});
test('diagnostic failure after exact ACK preserves queued write ordering and caller success',async()=>{
 let attempts=0;const f=fixture({observe:()=>{if(++attempts===1)throw Error('diagnostic failed');}});await f.client.getItem();
 const a=f.client.setItem(payload(1)),b=f.client.setItem(payload(2));a.catch(()=>{});b.catch(()=>{});await turn();
 assert.equal(f.requests.length,1);assert.equal(await f.commit(0),true);await a;await turn();
 assert.equal(f.requests.length,2);assert.equal(f.requests[1].expected,f.requests[0].envelope);
 assert.equal(protocol.parseEnvelope(f.requests[1].envelope).generation,2);assert.equal(await f.commit(1),true);await b;
 assert.equal(await f.client.getItem(),payload(2));assert.equal(f.writes.length,2);assert.equal(f.timers.size,0);
 assert.equal(attempts,2);assert.equal(f.observations.length,1);assert.equal(f.observations[0].generation,2);
});
test('lost ACK still requires exact reconciliation when the diagnostic subsequently throws',async()=>{
 const f=fixture({observe:()=>{throw Error('diagnostic failed');}});await f.client.getItem();
 const failed=assert.rejects(f.client.setItem(payload(8)),/timed out/);await turn();assert.equal(await f.commit(0,false),true);
 f.timeout();await failed;assert.equal(f.local.has(key),false);
 const retry=f.client.setItem(payload(8));retry.catch(()=>{});await turn();assert.equal(f.requests[1].envelope,f.requests[0].envelope);
 assert.notEqual(f.requests[1].requestId,f.requests[0].requestId);assert.equal(await f.commit(1),true);await retry;
 assert.equal(f.requests.length,2);assert.equal(f.writes.length,1);assert.equal(await f.client.getItem(),payload(8));
 assert.equal(protocol.parseEnvelope(f.native.get(key)).generation,1);
});
test('mirror and diagnostic failures together do not invalidate a committed save or cold restore',async()=>{
 const old=envelope(1,payload(1)),native=new Map([[key,old]]),local=new Map([[key,old]]),flags=[];
 const f=fixture({native,local,mirrorError:true,observe:(_request,mirrored)=>{flags.push(mirrored);throw Error('diagnostic failed');}});
 const read=f.client.getItem();read.catch(()=>{});await turn();assert.equal(await f.commit(0),true);assert.equal(await read,payload(1));
 const save=f.client.setItem(payload(2));save.catch(()=>{});await turn();assert.equal(await f.commit(1),true);await save;
 assert.equal(local.get(key),old);assert.deepEqual(flags,[false,false]);assert.equal(f.writes.length,1);assert.equal(f.observations.length,0);
 const cold=fixture({native,local});const restored=cold.client.getItem();await turn();assert.equal(await cold.commit(0),true);
 assert.equal(await restored,payload(2));assert.equal(cold.writes.length,0);assert.equal(cold.observations[0].generation,2);
});

/** Storage-selection contract; exact native ACK handling is tested above. */
function hostedStorageFixture(search='',hasWindow=true){
 const calls=[],nativeCalls=[],window={location:{search},addEventListener(){}},client={
  getItem:async()=>{nativeCalls.push('get');return payload(17);},
  setItem:async value=>{nativeCalls.push(['set',value]);}
 };
 const exports={};
 const storage={getItem:async key=>{calls.push(['get',key]);return payload(2);},setItem:async(key,value)=>{calls.push(['set',key,value]);}};
 const modules={'@react-native-async-storage/async-storage':{__esModule:true,default:storage},'./profile':{EXPEDITION_KEY:legacy},'./native-save-protocol':{
  createNativeSaveClient:()=>client,nativeSaveObservation:()=>({}),NATIVE_SAVE_EVENT:'ack'
 }};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'src/game/expedition/native-host.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,require:name=>{assert(modules[name]);return modules[name];},...(hasWindow?{window}:{}),URLSearchParams,localStorage:{},console});
 const bridge={getInitialStorage:()=> '{}',postMessage(){}};
 const connect=()=>{window.MadgerNative=bridge;};
 return {storage:exports.expeditionStorage,window,calls,nativeCalls,connect};
}
test('Android hosted startup without a bridge never reads or writes browser progress',async()=>{
 for(const search of ['?nativeHost=1','?other=1&nativeHost=1']){
  const f=hostedStorageFixture(search);
  await assert.rejects(f.storage.getItem(legacy),/bridge is unavailable/);
  await assert.rejects(f.storage.setItem(legacy,payload(8)),/bridge is unavailable/);
  assert.equal(f.calls.length,0);assert.equal(f.nativeCalls.length,0);
  f.connect();assert.equal(await f.storage.getItem(legacy),payload(17));
  await f.storage.setItem(legacy,payload(18));assert.deepEqual(f.nativeCalls,['get',['set',payload(18)]]);
  assert.equal(f.calls.length,0);
 }
});
test('native lifecycle markers and incomplete bridges cannot authorize local fallback',async()=>{
 for(const active of [true,false]){
  const f=hostedStorageFixture();f.window.__madgerNativeActive=active;
  await assert.rejects(f.storage.getItem(legacy),/bridge is unavailable/);
  await assert.rejects(f.storage.setItem(legacy,payload(3)),/bridge is unavailable/);assert.equal(f.calls.length,0);
 }
 for(const bridge of [{},{getInitialStorage(){return '{}';}},{postMessage(){}}]){
  const f=hostedStorageFixture();f.window.MadgerNative=bridge;
  await assert.rejects(f.storage.getItem(legacy),/bridge is unavailable/);
  await assert.rejects(f.storage.setItem(legacy,payload(3)),/bridge is unavailable/);assert.equal(f.calls.length,0);
 }
});
test('hosted ownership survives a missing bridge and query change until bridge restoration',async()=>{
 const f=hostedStorageFixture('?nativeHost=1');f.connect();
 assert.equal(await f.storage.getItem(legacy),payload(17));
 delete f.window.MadgerNative;f.window.location.search='';
 await assert.rejects(f.storage.getItem(legacy),/bridge is unavailable/);
 await assert.rejects(f.storage.setItem(legacy,payload(9)),/bridge is unavailable/);
 assert.equal(f.calls.length,0);assert.deepEqual(f.nativeCalls,['get']);
 f.connect();await f.storage.setItem(legacy,payload(10));assert.deepEqual(f.nativeCalls,['get',['set',payload(10)]]);
});
test('ordinary browser and non-window storage retain their existing paths',async()=>{
 for(const f of [hostedStorageFixture(),hostedStorageFixture('?nativeHost=0'),hostedStorageFixture('',false)]){
  assert.equal(await f.storage.getItem(legacy),payload(2));await f.storage.setItem(legacy,payload(3));
  assert.deepEqual(f.calls,[['get',legacy],['set',legacy,payload(3)]]);assert.equal(f.nativeCalls.length,0);
 }
 const f=hostedStorageFixture('?nativeHost=1');
 assert.equal(await f.storage.getItem('unrelated'),payload(2));await f.storage.setItem('unrelated',payload(3));
 assert.deepEqual(f.calls,[['get','unrelated'],['set','unrelated',payload(3)]]);
});

/** Actual ACK client and CAS, with controlled WebView bridge lifetimes. */
function bridgeLifetimeFixture(){
 const native=new Map(),local=new Map(),requests=[],writes=[],fallback=[],reads=[],timers=new Map();let receive,timerId=0;
 const api=loadProtocol({setTimeout:(callback,ms)=>{assert.equal(ms,10_000);timers.set(++timerId,callback);return timerId;},clearTimeout:id=>timers.delete(id)});
 const bridgeFor=session=>({getInitialStorage(){reads.push(session);return JSON.stringify({[sessionKey]:session,[key]:native.get(key)??null,[legacy]:null});},
  postMessage(message){requests.push({session,request:api.parseSaveRequest(message)});}});
 const original=bridgeFor('original-host'),replacement=bridgeFor('replacement-host');
 const window={location:{search:'?nativeHost=1'},MadgerNative:original,addEventListener(event,callback){assert.equal(event,api.NATIVE_SAVE_EVENT);assert.equal(receive,undefined);receive=callback;}};
 const localStorage={getItem:k=>local.get(k)??null,setItem:(k,v)=>local.set(k,v)};
 const storage={getItem:async k=>native.get(k)??null,setItem:async(k,v)=>{writes.push(v);native.set(k,v);}};
 const modules={'@react-native-async-storage/async-storage':{default:{getItem:async k=>{fallback.push(k);return null;},setItem:async k=>{fallback.push(k);}}},'./profile':{EXPEDITION_KEY:legacy},'./native-save-protocol':api};
 const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'src/game/expedition/native-host.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,require:name=>{assert(modules[name]);return modules[name];},window,URLSearchParams,localStorage,console:{info(){}}});
 return {storage:exports.expeditionStorage,window,original,replacement,requests,writes,fallback,reads,timers,local,native,
  async commit(index){const {session,request}=requests[index];assert.equal(session,request.hostSessionId);await api.commitNativeSave(storage,request);receive({detail:api.saveAcknowledgement(request,true)});}};
}
test('a detached bridge cannot service a cold read queued before its removal',async()=>{
 const f=bridgeLifetimeFixture(),read=f.storage.getItem(legacy);delete f.window.MadgerNative;
 await assert.rejects(read,/bridge is unavailable/);assert.deepEqual(f.reads,[]);assert.deepEqual(f.requests,[]);assert.deepEqual(f.fallback,[]);
 f.window.MadgerNative=f.original;assert.equal(await f.storage.getItem(legacy),null);assert.deepEqual(f.reads,['original-host']);
});
test('replacement bridge cannot inherit an established native save client',async()=>{
 const f=bridgeLifetimeFixture();assert.equal(await f.storage.getItem(legacy),null);
 const save=f.storage.setItem(legacy,payload(7));await turn();await f.commit(0);await save;
 f.window.MadgerNative=f.replacement;await assert.rejects(f.storage.getItem(legacy),/bridge is unavailable/);
 await assert.rejects(f.storage.setItem(legacy,payload(8)),/bridge is unavailable/);
 assert.equal(f.requests.length,1);assert.equal(f.writes.length,1);assert.deepEqual(f.reads,['original-host']);assert.deepEqual(f.fallback,[]);
 f.window.MadgerNative=f.original;assert.equal(await f.storage.getItem(legacy),payload(7));
});
test('queued saves cannot dispatch to a detached host after the preceding exact ACK',async()=>{
 const f=bridgeLifetimeFixture();await f.storage.getItem(legacy);
 const a=f.storage.setItem(legacy,payload(7)),b=f.storage.setItem(legacy,payload(8));
 const outcome=b.then(()=>null,error=>error);await turn();assert.equal(f.requests.length,1);
 f.window.MadgerNative=f.replacement;await f.commit(0);await a;await turn();
 assert.equal(f.requests.length,1,'queued B must not call either bridge');assert.match((await outcome).message,/could not be sent/);
 assert.equal(f.timers.size,0);assert.equal(f.writes.length,1);assert.equal(f.local.get(key),f.native.get(key));assert.deepEqual(f.fallback,[]);
 f.window.MadgerNative=f.original;const retry=f.storage.setItem(legacy,payload(8));await turn();
 assert.equal(f.requests.length,2);const request=f.requests[1].request;assert.equal(request.expected,f.requests[0].request.envelope);
 assert.equal(protocol.parseEnvelope(request.envelope).generation,2);assert.equal(protocol.parseEnvelope(request.envelope).payload,payload(8));
 await f.commit(1);await retry;assert.equal(f.writes.length,2);assert.equal(await f.storage.getItem(legacy),payload(8));assert.equal(f.timers.size,0);
});

test('a warm empty read cannot authorize a new profile after host detachment',async()=>{
 const f=bridgeLifetimeFixture();assert.equal(await f.storage.getItem(legacy),null);
 const read=f.storage.getItem(legacy);delete f.window.MadgerNative;
 await assert.rejects(read,/bridge is unavailable/);assert.deepEqual(f.requests,[]);assert.deepEqual(f.writes,[]);assert.deepEqual(f.fallback,[]);
 f.window.MadgerNative=f.original;assert.equal(await f.storage.getItem(legacy),null);assert.deepEqual(f.reads,['original-host']);
});
test('queued warm reads cannot publish an old host profile after an exact save ACK',async()=>{
 for(const replace of [false,true]){
  const f=bridgeLifetimeFixture();await f.storage.getItem(legacy);
  const save=f.storage.setItem(legacy,payload(7));await turn();
  const read=f.storage.getItem(legacy),outcome=assert.rejects(read,/bridge is unavailable/);outcome.catch(()=>{});
  if(replace)f.window.MadgerNative=f.replacement;else delete f.window.MadgerNative;
  await f.commit(0);await save;await outcome;
  assert.equal(f.requests.length,1);assert.equal(f.writes.length,1);assert.equal(f.local.get(key),f.native.get(key));assert.deepEqual(f.fallback,[]);assert.equal(f.timers.size,0);
  f.window.MadgerNative=f.original;assert.equal(await f.storage.getItem(legacy),payload(7));assert.equal(f.requests.length,1);
 }
});
test('a cold restore ACK preserves the record but cannot publish it to a detached host',async()=>{
 const f=bridgeLifetimeFixture(),record=envelope(3,payload(9));f.native.set(key,record);
 const read=f.storage.getItem(legacy),outcome=assert.rejects(read,/bridge is unavailable/);outcome.catch(()=>{});await turn();
 assert.equal(f.requests.length,1);assert.equal(f.requests[0].request.operation,'restore');
 f.window.MadgerNative=f.replacement;await f.commit(0);await outcome;
 assert.equal(f.native.get(key),record);assert.equal(f.local.get(key),record);assert.deepEqual(f.writes,[]);assert.deepEqual(f.fallback,[]);assert.equal(f.timers.size,0);
 f.window.MadgerNative=f.original;assert.equal(await f.storage.getItem(legacy),payload(9));assert.equal(f.requests.length,1);
});
test('warm reads behind an exact ACK still deliver acknowledged progress to the current host',async()=>{
 const f=bridgeLifetimeFixture();await f.storage.getItem(legacy);
 const save=f.storage.setItem(legacy,payload(8)),read=f.storage.getItem(legacy);let delivered=false;
 read.then(()=>{delivered=true;});await turn();assert.equal(delivered,false);assert.equal(f.requests.length,1);
 await f.commit(0);await save;assert.equal(await read,payload(8));assert.equal(f.writes.length,1);assert.deepEqual(f.fallback,[]);assert.equal(f.timers.size,0);
});
