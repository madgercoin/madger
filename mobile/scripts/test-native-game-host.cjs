const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),path=require('node:path');
const root=path.join(__dirname,'..');
function load(file,deps,globals={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:n=>{if(!(n in deps))throw Error(n);return deps[n]},...globals});return exports;}
const key='madger-expedition-3d-v1';
const protocol=load('src/game/expedition/native-save-protocol.ts',{}, {setTimeout,clearTimeout});
function bridge(initial,existing){
 const values=new Map(existing?[[key,existing]]:[]),native=new Map(initial===null?[]:[[key,initial]]),messages=[],callbacks={},observations=[];
 const localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const storage={getItem:async k=>localStorage.getItem(k),setItem:async(k,v)=>localStorage.setItem(k,v)};
 const nativeStorage={getItem:async k=>native.get(k)??null,setItem:async(k,v)=>native.set(k,v)};
 const api=load('src/game/expedition/native-host.ts',{'@react-native-async-storage/async-storage':{__esModule:true,default:storage},'./profile':{EXPEDITION_KEY:key},'./native-save-protocol':protocol},
  {localStorage,console:{info:(...args)=>observations.push(args)},window:{addEventListener:(name,callback)=>{callbacks[name]=callback;},MadgerNative:{
   getInitialStorage:()=>JSON.stringify({[key]:initial,[protocol.NATIVE_SAVE_KEY]:null,[protocol.NATIVE_SESSION_KEY]:'test-native-host'}),
   postMessage:message=>{const request=protocol.parseSaveRequest(message);messages.push(request);void protocol.commitNativeSave(nativeStorage,request).then(()=>callbacks[protocol.NATIVE_SAVE_EVENT]({detail:protocol.saveAcknowledgement(request,true)}));}
  }}});
 return {api,values,native,messages,observations};
}
test('primary cold route and Play 3D route open Expedition',()=>{for(const file of ['index','expedition-entry']){const Redirect=()=>{};const route=load(`src/app/(tabs)/${file}.tsx`,{'expo-router':{Redirect},'react/jsx-runtime':{jsx:(type,props)=>({type,props})}}).default();assert.equal(route.type,Redirect);assert.equal(route.props.href,'/expedition');}});
test('first native launch imports checkpoint without erasing other records',async()=>{const value=JSON.stringify({version:1,checkpoint:{distance:186}}),b=bridge(value);b.values.set('legacy','unchanged');b.api.installNativeGameStorage();assert.equal(await b.api.expeditionStorage.getItem(key),value);assert.equal(b.values.get('legacy'),'unchanged');});
test('legacy local-first compatibility preserves both original records',async()=>{const b=bridge('{"version":1,"old":true}','{"version":1,"new":true}');b.api.installNativeGameStorage();assert.equal(await b.api.expeditionStorage.getItem(key),'{"version":1,"new":true}');assert.equal(b.values.get(key),'{"version":1,"new":true}');assert.equal(b.native.get(key),'{"version":1,"old":true}');});
test('acknowledged native writes affect only the dedicated Expedition envelope',async()=>{const b=bridge(null);await b.api.expeditionStorage.setItem(key,'{"version":1}');await b.api.expeditionStorage.setItem('legacy','kept');assert.equal(b.messages.length,1);assert.equal(b.messages[0].type,'save-profile');assert.equal(protocol.parseEnvelope(b.native.get(protocol.NATIVE_SAVE_KEY)).payload,'{"version":1}');assert.equal(b.native.has(key),false);assert.equal(b.values.get('legacy'),'kept');assert.equal(b.observations[0][0],'MADGER_NATIVE_SAVE_ACK');});
test('malformed import fails store initialization without overwriting existing records',async()=>{const b=bridge('{broken');b.api.installNativeGameStorage();await assert.rejects(b.api.expeditionStorage.getItem(key));assert.equal(b.values.has(key),false);assert.equal(b.native.get(key),'{broken');});
test('browser-only storage keeps its original adapter without native migration',async()=>{const values=new Map([[key,'legacy-browser']]),storage={getItem:async k=>values.get(k)??null,setItem:async(k,v)=>values.set(k,v)};const api=load('src/game/expedition/native-host.ts',{'@react-native-async-storage/async-storage':{__esModule:true,default:storage},'./profile':{EXPEDITION_KEY:key},'./native-save-protocol':protocol},{window:{location:{search:''}},URLSearchParams});assert.equal(await api.expeditionStorage.getItem(key),'legacy-browser');await api.expeditionStorage.setItem(key,'browser-write');assert.equal(values.get(key),'browser-write');assert.equal(values.size,1);});
test('native host refuses primitive fallback when authored module fails',async()=>{let fallback=0;const api=load('src/game/expedition/web-renderer.ts',{'./scene':{ExpeditionScene:class {constructor(){fallback++}}},'./native-host':{nativeGameHost:()=>({})}},{window:{},console,document:{createElement:()=>({remove(){}}),head:{appendChild:s=>s.onerror()}}});await assert.rejects(api.createWebExpeditionScene({}),/No simplified scene/);assert.equal(fallback,0);});
test('render observer only snapshots actual state and never mutates gameplay',()=>{
 const {renderSnapshot}=load('src/game/expedition/render-observation.ts',{});
 const state=Object.freeze({id:'actual-run',mode:'running',distance:353.8,lane:1,y:0,slide:.5,route:'deep',score:2825});
 const before=JSON.stringify(state),a=renderSnapshot(state);
 assert.deepEqual(JSON.parse(JSON.stringify(a)),{runId:'actual-run',mode:'running',distance_m:353,lane:1,action:'burrowing',route:'deep',score:2825});
 assert.equal(renderSnapshot(state,'LOW ROOT CANOPY · BURROW · 20m').hint,'LOW ROOT CANOPY · BURROW · 20m');
 assert.equal(renderSnapshot({...state,lastJumpAt:4.2}).jumpAt,4.2);
 assert.equal(JSON.stringify(state),before);
 assert.equal(renderSnapshot({...state,y:.3}).action,'jumping');
 assert.equal(renderSnapshot({...state,slide:0}).action,'running');
 assert.equal(renderSnapshot({...state,mode:'paused'}).mode,'paused');
});

test('tagged transit recovery evidence copies only current position and earned inventory',()=>{
 const {renderSnapshot}=load('src/game/expedition/render-observation.ts',{});
 const state=Object.freeze({id:'earned-way02',mode:'paused',distance:312.125,lane:-1,x:-2.15,y:0,time:26.75,slide:0,route:'main',score:640,
  transitBoard:Object.freeze({id:'way02-raised-causeway',revision:1}),coins:12,gems:2,hp:3,lives:0,shields:1,keys:0,
  used:Object.freeze([20003,20010]),heroShards:Object.freeze({snow:1,gorilla:0,bot:0}),seed:123,course:[{d:1000,kind:'gap'}]});
 const original=JSON.stringify(state),observed=renderSnapshot(state,'Visible warning'),progress=observed.transitProgress;
 assert.deepEqual(JSON.parse(JSON.stringify(progress)),{distance:312.125,x:-2.15,y:0,time:26.75,coins:12,gems:2,hp:3,lives:0,shields:1,keys:0,
  usedCount:2,used:[20003,20010],heroShards:{snow:1,gorilla:0,bot:0}});
 assert.notEqual(progress.used,state.used);assert.notEqual(progress.heroShards,state.heroShards);
 progress.used.push(29999);progress.heroShards.snow=99;observed.transitBoard.revision=9;
 assert.equal(JSON.stringify(state),original,'diagnostic edits cannot mutate gameplay or its checkpoint');
 assert.equal('seed' in observed,false);assert.equal('course' in observed,false);
 assert.equal(Object.values(progress).some(value=>typeof value==='function'),false);
 for(const transitBoard of [undefined,{id:'other-board',revision:1},{id:'way02-raised-causeway',revision:2}])
  assert.equal('transitProgress' in renderSnapshot({...state,transitBoard}),false,'only the supported tagged board exposes recovery detail');
});

test('transit inventory observation is bounded and reports overflow without changing state',()=>{
 const {renderSnapshot}=load('src/game/expedition/render-observation.ts',{}),used=Array.from({length:300},(_,i)=>20000+i);
 const state={id:'bounded',mode:'paused',distance:300,lane:0,x:0,y:0,time:25,slide:0,route:'main',score:10,
  transitBoard:{id:'way02-raised-causeway',revision:1},coins:0,gems:0,hp:3,lives:0,shields:0,keys:0,used,heroShards:{snow:0,gorilla:0,bot:0}};
 const {transitProgress}=renderSnapshot(state);
 assert.equal(transitProgress.used.length,256);assert.equal(transitProgress.usedCount,300);
 assert.equal(state.used.length,300);assert.deepEqual(Array.from(transitProgress.used),used.slice(0,256));
});

// Exercise the Android wrapper's actual handlers with a minimal hook host. This
// checks save/exit ordering and recovery UI, not Android rendering or GPU health.
const turn = () => new Promise(resolve => setImmediate(resolve));
function mountAndroid(storage,versioned=false) {
 const adapter=versioned?storage:{...storage,getItem:async k=>k===protocol.NATIVE_SAVE_KEY?null:storage.getItem(k)};
 const slots=[], effects=[], exits=[], callbacks={}; let cursor=0, mounted=false, afterUnmountUpdates=0;
 const react={
  useCallback:callback=>callback,
  useState(initial){const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>{if(!mounted)afterUnmountUpdates++;slots[index]=typeof value==='function'?value(slots[index]):value;}];},
  useRef(initial){const index=cursor++;if(!(index in slots))slots[index]={current:initial};return slots[index];},
  useEffect(effect){const index=cursor++;if(!(index in slots)){slots[index]=true;effects.push(effect);}},
 };
 const jsx=(type,props)=>({type,props});
 const Screen=load('src/app/expedition.android.tsx',{
  react,'react/jsx-runtime':{jsx,jsxs:jsx},
  'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:v=>v},
   AppState:{currentState:'active',addEventListener:(name,callback)=>{callbacks.appState=callback;return{remove(){delete callbacks.appState;}};}},
   BackHandler:{addEventListener:(name,callback)=>{callbacks.back=callback;return{remove(){delete callbacks.back;}};}},
  },
  'expo-modules-core':{requireNativeViewManager:()=> 'OfflineGame'},
  '@react-native-async-storage/async-storage':{__esModule:true,default:adapter},
  'expo-router':{useRouter:()=>({replace:route=>exits.push(route)})},
  'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
  '@/game/expedition/profile':{EXPEDITION_KEY:key},
  '@/game/expedition/native-save-protocol':protocol,
 }).default;
 const render=()=>{cursor=0;return Screen();};
 function find(node,predicate){if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children].flat()){const match=find(child,predicate);if(match)return match;}return null;}
 mounted=true;render();const cleanups=effects.map(effect=>effect());
 return {render,exits,callbacks,
  game:()=>find(render(),node=>node.type==='OfflineGame'),
  button:label=>find(render(),node=>node.props?.accessibilityLabel===label),
  text:()=>JSON.stringify(render()),
  unmount:()=>{cleanups.forEach(cleanup=>cleanup?.());mounted=false;},
  afterUnmountUpdates:()=>afterUnmountUpdates,
 };
}
const saveEvent=value=>({nativeEvent:{message:JSON.stringify({type:'storage',key,value})}});
const exitEvent={nativeEvent:{message:'{"type":"exit"}'}};

test('Android read failure can retry in place without writing or clearing any save',async()=>{
 const value='{"version":1,"coins":23}',writes=[];let reads=0;
 const app=mountAndroid({getItem:async()=>{if(++reads===1)throw Error('temporarily unavailable');return value;},setItem:async(...args)=>writes.push(args)});
 await turn();assert.equal(app.game(),null);assert.match(app.text(),/no records have been changed/);
 app.button('Retry offline Expedition').props.onPress();await turn();
 assert.equal(JSON.parse(app.game().props.initialStorage)[key],value);
 assert.deepEqual(writes,[]);assert.equal(reads,2);app.unmount();
});

test('Android backup recovery waits queued saves and retries the newest value only',async()=>{
 let value='{"version":1,"coins":3}',releaseSecond;const writes=[];
 const app=mountAndroid({getItem:async()=>value,setItem:async(k,v)=>{
  writes.push(v);if(writes.length===1)throw Error('disk unavailable');
  if(writes.length===2)await new Promise(resolve=>{releaseSecond=resolve;});value=v;
 }});
 await turn();const onMessage=app.game().props.onMessage;
 const old='{"version":1,"coins":4}',latest='{"version":1,"coins":5}';
 onMessage(saveEvent(old));onMessage(saveEvent(latest));onMessage(exitEvent);await turn();
 assert.equal(app.game(),null);assert.deepEqual(app.exits,[]);assert.deepEqual(writes,[old,latest]);
 const retry=app.button('Retry offline Expedition').props.onPress;retry();retry();await turn();
 assert.deepEqual(writes,[old,latest],'retry must wait for the existing write and ignore repeated taps');
 assert.equal(app.button('Retry offline Expedition').props.disabled,true);
 releaseSecond();await turn();
 assert.deepEqual(writes,[old,latest,latest]);assert.equal(JSON.parse(app.game().props.initialStorage)[key],latest);
 app.game().props.onMessage(exitEvent);await turn();assert.deepEqual(app.exits,['/legacy']);app.unmount();
});

test('Android normal exit waits for its native backup to become durable',async()=>{
 let release;const app=mountAndroid({getItem:async()=>null,setItem:()=>new Promise(resolve=>{release=resolve;})});
 await turn();const onMessage=app.game().props.onMessage;onMessage(saveEvent('{"version":1}'));onMessage(exitEvent);await turn();
 assert.deepEqual(app.exits,[]);release();await turn();assert.deepEqual(app.exits,['/legacy']);app.unmount();
});

test('Android failed retry remains actionable and does not mount the game',async()=>{
 const app=mountAndroid({getItem:async()=>null,setItem:async()=>{throw Error('still unavailable');}});
 await turn();app.game().props.onMessage(saveEvent('{"version":1}'));await turn();
 app.button('Retry offline Expedition').props.onPress();await turn();
 assert.equal(app.game(),null);assert.equal(app.button('Retry offline Expedition').props.disabled,false);
 assert.match(app.text(),/native backup could not be updated/);assert.deepEqual(app.exits,[]);app.unmount();
});

test('Android malformed bridge save retains prior backup and blocks automatic exit',async()=>{
 const writes=[],value='{"version":1,"coins":8}';
 const app=mountAndroid({getItem:async()=>value,setItem:async(k,v)=>writes.push(v)});
 await turn();const onMessage=app.game().props.onMessage;
 onMessage(saveEvent('{broken'));onMessage(exitEvent);await turn();assert.deepEqual(writes,[]);assert.deepEqual(app.exits,[]);
 app.button('Retry offline Expedition').props.onPress();await turn();assert.equal(JSON.parse(app.game().props.initialStorage)[key],value);app.unmount();
});

test('Android graphics restart reopens the same save without clearing game data',async()=>{
 const value='{"version":1,"checkpoint":{"distance":355}}',writes=[];
 const app=mountAndroid({getItem:async()=>value,setItem:async(k,v)=>writes.push(v)});
 await turn();app.game().props.onError({nativeEvent:{message:'The 3D graphics process stopped.'}});
 assert.equal(app.game(),null);app.button('Retry offline Expedition').props.onPress();await turn();
 assert.equal(JSON.parse(app.game().props.initialStorage)[key],value);assert.deepEqual(writes,[]);app.unmount();
});

test('Android pending callbacks cannot navigate or update an unmounted screen',async()=>{
 let release;const app=mountAndroid({getItem:async()=>null,setItem:()=>new Promise((resolve,reject)=>{release=reject;})});
 await turn();const onMessage=app.game().props.onMessage;onMessage(saveEvent('{"version":1}'));onMessage(exitEvent);await turn();
 app.unmount();release(Error('unmounted failure'));await turn();
 assert.deepEqual(app.exits,[]);assert.equal(app.afterUnmountUpdates(),0);
 assert.equal(app.callbacks.appState,undefined);assert.equal(app.callbacks.back,undefined);
});


test('entrance evidence uses a bounded denser cadence without mutating play',()=>{
 const {renderObservationInterval}=load('src/game/expedition/render-observation.ts',{});
 const state=Object.freeze({board:'overgrown',mode:'running',distance:134});
 const before=JSON.stringify(state);
 assert.equal(renderObservationInterval(state),80);
 assert.equal(JSON.stringify(state),before);
 for(const distance of [120,130,134,136.9,140.9,435,450,455.9])assert.equal(renderObservationInterval({...state,distance}),80);
 for(const distance of [0,119.9,141,434.9,456,700,1080])assert.equal(renderObservationInterval({...state,distance}),500);
 for(const mode of ['ready','countdown','paused','fork','chamber','upgrade','won','lost'])assert.equal(renderObservationInterval({...state,mode}),500);
 assert.equal(renderObservationInterval({...state,board:'classic'}),500);
});

test('entrance evidence no longer skips the recorded 131m to 137m sample gap',()=>{
 const {renderObservationInterval}=load('src/game/expedition/render-observation.ts',{});
 // The Nov 11 native run published 131m and then 137m 607ms later.
 // Reproduce that healthy-render/sparse-heartbeat case without claiming phone QA.
 const frames=[{at:0,distance:131},{at:100,distance:132},{at:200,distance:133},
   {at:300,distance:134},{at:400,distance:135},{at:490,distance:136},{at:607,distance:137}];
 const publish=interval=>{let last=0;return frames.filter((frame,index)=>{
  if(index===0||frame.at-last>=interval({board:'overgrown',mode:'running',distance:frame.distance})){
   last=frame.at;return true;
  }return false;
 }).map(frame=>frame.distance);};
 // 500ms can miss the trigger for different frame/phase alignment.
 assert.deepEqual(publish(()=>500),[131,137]);
 assert.equal(publish(()=>500).some(d=>d>=134&&d<137),false);
 assert.ok(publish(renderObservationInterval).some(d=>d>=134&&d<137));
});

test('ordinary rendered frame rates retain entrance samples across heartbeat phase offsets',()=>{
 const {renderObservationInterval}=load('src/game/expedition/render-observation.ts',{});
 for(const hz of [10,15,20,30,60])for(let phase=0;phase<500;phase+=10){
  let last=-phase,seen=false;
  for(let at=0;at<2500;at+=1000/hz){
   const distance=120+at/1000*10.3;
   if(at-last>=renderObservationInterval({board:'overgrown',mode:'running',distance})){
    last=at;if(Math.floor(distance)>=134&&Math.floor(distance)<137)seen=true;
   }
  }
  assert.ok(seen,`No entrance sample at ${hz}Hz / ${phase}ms phase`);
 }
 const source=fs.readFileSync(path.join(root,'src/app/expedition.tsx'),'utf8');
 // Cadence now also reads the last completed draw's hint for close Deep
 // barricades. Retain the actual draw-before-observation and native-only
 // requirements; reject a missing draw, synthetic hint, or pre-draw read.
 assert.match(source,/timestamp-lastObservation\.current>=renderObservationInterval\(s,renderedSnapshot\.current\.hint\)/);
 const drawAt=source.indexOf('sceneRef.current.draw(s,visualTime.current,calm)');
 const snapshotAt=source.indexOf('renderedSnapshot.current={at:Date.now(),...renderSnapshot(s,nearbyHint(s,courseRef.current))}');
 const observationAt=source.indexOf('>=renderObservationInterval(s,renderedSnapshot.current.hint)');
 assert.ok(drawAt>=0&&snapshotAt>drawAt&&observationAt>snapshotAt,'The cadence must read a completed draw, not a synthetic or pre-draw hint');
 assert.match(source,/if\(nativeGameHost\(\)&&renderedSnapshot\.current\)/);
});

test('paused WAY02 refreshes actual pixels on a bounded cadence, not the stale observer clock',()=>{
 const {pausedCausewayDrawDue}=load('src/game/expedition/render-observation.ts',{});
 const state=Object.freeze({mode:'paused',transitBoard:Object.freeze({id:'way02-raised-causeway',revision:1})});
 const completed=2289.6,readAt=4534.7,roundTrip=8.0227;
 assert(readAt-completed+roundTrip>2000,'retained CI250 failure');
 assert.equal(pausedCausewayDrawDue(state,completed,completed+999),false);
 assert.equal(pausedCausewayDrawDue(state,completed,completed+1000),true);
 assert.equal(pausedCausewayDrawDue(state,completed,readAt),true);
 for(const bad of [{...state,mode:'running'},{...state,mode:'fork'},{...state,transitBoard:undefined},{...state,transitBoard:{...state.transitBoard,revision:2}}])assert.equal(pausedCausewayDrawDue(bad,completed,readAt),false);
 for(const time of [NaN,Infinity,-1])assert.equal(pausedCausewayDrawDue(state,completed,time),false);
 // Illustrate healthy RAF completions, not a runtime GPU guarantee.
 let last=completed,draws=0;
 for(let now=2300;now<=readAt;now+=16){if(pausedCausewayDrawDue(state,last,now)){last=now+100;draws++;}}
 assert(draws>0&&draws<=2);assert(readAt-last+roundTrip<=2000);
 const source=fs.readFileSync(path.join(root,'src/app/expedition.tsx'),'utf8');
 assert.match(source,/if\(foreground.current&&focused.current\)/);
 assert.match(source,/pausedCausewayDrawDue\(s,previous.at,performance.now\(\)\)/);
 assert(source.indexOf('sceneRef.current.draw(s,visualTime.current,calm)')<source.indexOf('const completedAt=performance.now()'));
 assert.match(source,/frameAt:completedAt,renderedFrames:\+\+renderedFrames.current/);
 assert.match(source,/lastDrawn.current=\{id:s.id,mode:s.mode,calm,at:completedAt\}/);
});

function nativeRequest(app,value,expected=null,generation=1,lineage='test-lineage'){
 const initial=JSON.parse(app.game().props.initialStorage);
 return {type:'save-profile',version:1,hostSessionId:initial[protocol.NATIVE_SESSION_KEY],sessionId:'test-page',requestId:'test-request-'+generation,
  operation:'write',expected,envelope:protocol.encodeEnvelope({version:1,lineage,generation,payload:value})};
}
const requestEvent=request=>({nativeEvent:{message:JSON.stringify(request)}});
test('Android positive ACK waits the exact native commit and a negative ACK leaves game mounted',async()=>{
 const values=new Map();let release,fail=false;
 const app=mountAndroid({getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{if(fail)throw Error('disk');await new Promise(resolve=>{release=resolve;});values.set(k,v);}},true);
 await turn();const request=nativeRequest(app,'{"version":1,"coins":8}');app.game().props.onMessage(requestEvent(request));await turn();
 assert.equal(app.game().props.saveAcknowledgement,'');assert.equal(values.has(protocol.NATIVE_SAVE_KEY),false);
 release();await turn();assert.deepEqual(JSON.parse(app.game().props.saveAcknowledgement),JSON.parse(JSON.stringify(protocol.saveAcknowledgement(request,true))));
 fail=true;const next=nativeRequest(app,'{"version":1,"coins":9}',request.envelope,2);app.game().props.onMessage(requestEvent(next));await turn();
 assert(app.game(),'negative acknowledgement must reach the still-mounted game');assert.equal(JSON.parse(app.game().props.saveAcknowledgement).ok,false);
 assert.equal(values.get(protocol.NATIVE_SAVE_KEY),request.envelope);app.game().props.onMessage(exitEvent);await turn();assert.deepEqual(app.exits,[]);app.unmount();
});
test('Android rejects old host-session requests without writing or replaying ACK state',async()=>{
 const values=new Map(),writes=[];const app=mountAndroid({getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{writes.push(v);values.set(k,v);}},true);
 await turn();const old=nativeRequest(app,'{"version":1}');app.game().props.onError({nativeEvent:{message:'graphics restart'}});
 app.button('Retry offline Expedition').props.onPress();await turn();assert.notEqual(JSON.parse(app.game().props.initialStorage)[protocol.NATIVE_SESSION_KEY],old.hostSessionId);
 app.game().props.onMessage(requestEvent(old));await turn();assert.deepEqual(writes,[]);assert.equal(app.game().props.saveAcknowledgement,'');app.unmount();
});

// A shared module with two component instances exercises the real module-level
// queue, including unmount while a native write is still pending.
function sharedAndroid(storage){
 let current;const instances=[];
 const react={useCallback:callback=>callback,useRef(initial){const s=current,i=s.cursor++;if(!(i in s.slots))s.slots[i]={current:initial};return s.slots[i];},
  useState(initial){const s=current,i=s.cursor++;if(!(i in s.slots))s.slots[i]=typeof initial==='function'?initial():initial;return[s.slots[i],value=>{if(!s.mounted)s.late++;s.slots[i]=typeof value==='function'?value(s.slots[i]):value;}];},
  useEffect(effect){const s=current,i=s.cursor++;if(!(i in s.slots)){s.slots[i]=true;s.effects.push(effect);}}};
 const jsx=(type,props)=>({type,props});
 const Screen=load('src/app/expedition.android.tsx',{react,'react/jsx-runtime':{jsx,jsxs:jsx},
  'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:v=>v},AppState:{currentState:'active',addEventListener:()=>({remove(){}})},BackHandler:{addEventListener:()=>({remove(){}})}},
  'expo-modules-core':{requireNativeViewManager:()=> 'OfflineGame'},'@react-native-async-storage/async-storage':{__esModule:true,default:storage},
  'expo-router':{useRouter:()=>{const s=current;return{replace:route=>s.exits.push(route)};}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
  '@/game/expedition/profile':{EXPEDITION_KEY:key},'@/game/expedition/native-save-protocol':protocol}).default;
 function find(node,predicate){if(!node||typeof node!=='object')return null;if(predicate(node))return node;for(const child of [node.props?.children].flat()){const match=find(child,predicate);if(match)return match;}return null;}
 return {instances,mount(){const s={slots:[],effects:[],cursor:0,mounted:true,late:0,exits:[]};instances.push(s);
  const render=()=>{current=s;s.cursor=0;return Screen();};render();const cleanups=s.effects.map(effect=>effect());
  return {state:s,game:()=>find(render(),node=>node.type==='OfflineGame'),button:label=>find(render(),node=>node.props?.accessibilityLabel===label),unmount(){cleanups.forEach(fn=>fn?.());s.mounted=false;}};
 }};
}
test('new Android host waits an old unmounted host native commit before reading initial data',async()=>{
 const values=new Map();let release;const module=sharedAndroid({getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{await new Promise(resolve=>{release=resolve;});values.set(k,v);}});
 const first=module.mount();await turn();const request=nativeRequest(first,'{"version":1,"coins":328}');first.game().props.onMessage(requestEvent(request));await turn();first.unmount();
 const next=module.mount();await turn();assert.equal(next.game(),null,'new host must remain in opening state while old commit is pending');
 release();await turn();assert.equal(JSON.parse(next.game().props.initialStorage)[protocol.NATIVE_SAVE_KEY],request.envelope);
 assert.equal(next.game().props.saveAcknowledgement,'');assert.equal(first.state.late,0);assert.deepEqual(first.state.exits,[]);next.unmount();
});
test('legacy backup retry also stays serialized across wrapper remounts',async()=>{
 const values=new Map([[key,'{"version":1,"coins":1}']]);let attempts=0,release;
 const module=sharedAndroid({getItem:async k=>values.get(k)??null,setItem:async(k,v)=>{if(++attempts===1)throw Error('first failure');await new Promise(resolve=>{release=resolve;});values.set(k,v);}});
 const first=module.mount();await turn();first.game().props.onMessage(saveEvent('{"version":1,"coins":2}'));await turn();
 first.button('Retry offline Expedition').props.onPress();await turn();first.unmount();const next=module.mount();await turn();assert.equal(next.game(),null);
 release();await turn();assert.equal(JSON.parse(next.game().props.initialStorage)[key],'{"version":1,"coins":2}');assert.equal(first.state.late,0);next.unmount();
});
test('native view ACK wiring is fixed data-only, size bounded, queued before load and disposed safely',()=>{
 const file=fs.readFileSync(path.join(root,'modules/madger-offline-game/android/src/main/java/expo/modules/madgeroffline/MadgerOfflineGameView.kt'),'utf8');
 assert.match(file,/fun setSaveAcknowledgement\(value: String\)/);assert.match(file,/require\(value.length <= 2 \* 1024 \* 1024\)/);
 assert.match(file,/if \(!loaded \|\| disposed\) return/);assert.match(file,/saveAcknowledgements.addLast\(value\)/);assert.match(file,/JSONObject.quote\(saveAcknowledgements.removeFirst\(\)\)/);
 assert.match(file,/new CustomEvent\('madger-native-save-ack',\{detail:JSON.parse\(\$value\)\}\)/);assert.match(file,/onPageStarted[^\n]+loaded = false/);
 assert.match(file,/loaded = true\s+deliverSaveAcknowledgements\(\)/);assert.match(file,/disposed = true\s+saveAcknowledgements.clear\(\)/);
 assert.doesNotMatch(file,/setWebContentsDebuggingEnabled|fun evaluate|Prop\("script"/);
});

function mountRiverStatus(){
 const physics=load('src/game/expedition/river.ts',{});
 const journey=load('src/game/expedition/river-journey.ts',{'./river':physics});
 const boundary=load('src/game/expedition/river-boundary.ts',{'./river':physics,'./river-journey':journey});
 let state=physics.restoreRiver(physics.freshRiver(29));
 let snapshot={ready:true,saving:false,error:null,profile:{riverJourney:{runId:'actual-run',state:{...state}}}},options,release;
 const slots=[],effects=[];let cursor=0,mounted=true,late=0;
 const react={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],value=>{if(!mounted)late++;slots[i]=typeof value==='function'?value(slots[i]):value;}];},
  useRef(initial){const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i];},useEffect(effect){const i=cursor++;if(!(i in slots)){slots[i]=true;effects.push(effect);}},useSyncExternalStore:()=>snapshot};
 const store={getSnapshot:()=>snapshot,subscribe:()=>()=>{},flush:async()=>{},saveRiverCheckpoint:async(runId,value)=>{snapshot={...snapshot,saving:true,profile:{riverJourney:{runId,state:physics.restoreRiver(value)}}};return new Promise(resolve=>{release=written=>{snapshot={...snapshot,saving:false};resolve(written);};});}};
 const jsx=(type,props)=>({type,props});
 const River=load('src/game/expedition/river-voyage.tsx',{react,'react/jsx-runtime':{jsx,jsxs:jsx},'react-native':{View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:v=>v,absoluteFill:{}}},
  './river':physics,'./river-session':{RiverSession:class{get mode(){return state.mode;}snapshot(){return {...state};}pause(){state={...state,mode:'paused'};}}},'./river-boundary':boundary},
  {AbortController,document:{getElementById:()=>({})},window:{madgerMountRiverVoyage:(host,opts)=>{options=opts;return{dispose(){}};},addEventListener(){},removeEventListener(){}}}).RiverVoyage;
 const render=()=>{cursor=0;return River({journey:{runId:'actual-run',state},store,calm:false,saveError:snapshot.error,onExit:async()=>false,onSettled(){}});};
 render();const cleanups=effects.map(effect=>effect());
 return{text:()=>JSON.stringify(render()),pause(tick){state={...state,tick};options.onCheckpoint({...state});},runningCheckpoint(tick){state={...state,mode:'running',tick};options.onCheckpoint({...state});},mode:()=>state.mode,blocked:()=>options.isSaveBlocked(),complete:written=>release(written),unmount(){cleanups.forEach(fn=>fn?.());mounted=false;},late:()=>late};
}
test('normal Pause shows Saving until exact completion, then Saved without internal IDs',async()=>{
 const river=mountRiverStatus();await turn();river.pause(328);assert.match(river.text(),/Saving voyage/);assert.doesNotMatch(river.text(),/Voyage saved/);
 river.complete(true);await turn();assert.match(river.text(),/Voyage saved/);assert.doesNotMatch(river.text(),/actual-run|seed|requestId|lineage/);river.unmount();
});
test('rejected Pause save is never presented as Saved and late disposed callback cannot update UI',async()=>{
 const river=mountRiverStatus();await turn();river.pause(328);river.complete(false);await turn();assert.match(river.text(),/exact voyage save is not confirmed/);assert.match(river.text(),/Retry voyage save/);assert.doesNotMatch(river.text(),/Voyage saved/);river.unmount();
 const stale=mountRiverStatus();await turn();stale.pause(328);stale.unmount();stale.complete(false);await turn();assert.equal(stale.late(),0);
});

test('rejected periodic checkpoint pauses actual running session and blocks further helm input',async()=>{
 const river=mountRiverStatus();await turn();river.runningCheckpoint(328);assert.equal(river.mode(),'running');assert.equal(river.blocked(),false);
 river.complete(false);await turn();assert.equal(river.mode(),'paused');assert.equal(river.blocked(),true);assert.match(river.text(),/exact voyage save is not confirmed/);assert.doesNotMatch(river.text(),/Voyage saved/);river.unmount();
});
