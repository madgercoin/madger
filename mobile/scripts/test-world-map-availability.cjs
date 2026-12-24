'use strict';
// Controlled component/input-contract tests, not a React DOM or device run.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
const compile=file=>ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/game/expedition',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const reliefCode=compile('atlas-relief.ts');
const trialCode=compile('field-trials.tsx'),mapCode=compile('world-map.tsx'),planCode=compile('atlas-plan.ts');
// Small representative graph. The existing atlas-plan suite checks the full production register.
const PLACES=Object.fromEntries(['burrow','latchford','reedbank','millmere'].map((id,i)=>[id,{name:id[0].toUpperCase()+id.slice(1),x:i*12,y:i*20}]));
const WORLD_ROUTES=[['WAY-01','burrow','latchford',34,2,true],['WAY-02','latchford','reedbank',48,3,true],['WAY-03','reedbank','millmere',58,2,false],['WAY-04','latchford','millmere',44,3,true]].map(([id,from,to,km,days,playable])=>({id,from,to,km,days,playable,mode:playable?'Road':'River',brief:id}));
const destination=(at,r)=>at===r.from?r.to:at===r.to?r.from:null;
const availableMapJourneys=(w,supported)=>WORLD_ROUTES.filter(r=>r.playable?destination(w.at,r)!==null:supported&&w.at===r.from&&w.visited.includes('reedbank')&&w.completed.includes('WAY-02')&&!w.journey);
const profile={PLACES,WORLD_ROUTES,destination,availableMapJourneys};
const world=(at='latchford')=>({version:1,at,visited:['burrow','latchford',...(at==='reedbank'?['reedbank']:[])],completed:['WAY-01',...(at==='reedbank'?['WAY-02']:[])],gameDays:2,journey:null});
function harness(withTrials=false,registry=null,browser=null){
 const slots=new Map(),departures=[],plans=[],intents=[];let forgotten=0;let current,cursor;
 const react={useCallback(fn){return fn;},useEffect(fn){if(browser&&!browser.cleanup)browser.cleanup=fn();},useState(initial){const state=slots.get(current),i=cursor++;if(!Object.hasOwn(state,i))state[i]=initial;return[state[i],value=>{state[i]=value;}];},useRef(initial){const state=slots.get(current),i=cursor++;if(!Object.hasOwn(state,i))state[i]={current:initial};return state[i];}};
 // React coerces numeric element keys to strings; preserve real JSX key semantics in the harness.
 const jsx=(type,props,key)=>({type,props,key:key===undefined?undefined:String(key)});
 const mapProfile=registry??(withTrials?{...profile,PLACES:{...PLACES,stonewake:{name:'Stonewake',x:-36,y:55},willowmere:{name:'Willowmere',x:40,y:65}}}:profile);
 const plan={};vm.runInNewContext(planCode,{exports:plan,require:name=>name==='./profile'?mapProfile:assert.fail(name)});
 const planner=Object.fromEntries(Object.entries(plan).map(([name,fn])=>[name,(...args)=>{plans.push(name);return fn(...args);} ]));
 const modules={'react':react,'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'Fragment'},'react-native':{Platform:{OS:'web'},Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',View:'View',StyleSheet:{absoluteFill:{},create:s=>s}},'expo-linear-gradient':{LinearGradient:'Gradient'},'@expo/vector-icons':{MaterialCommunityIcons:'Icon'},'./profile':mapProfile,'./atlas-plan':planner};
 const relief={};vm.runInNewContext(reliefCode,{exports:relief});modules['./atlas-relief']=relief;
 modules['./crownrest']={CrownrestActivity:()=>jsx('Text',{children:'Crownrest local activity'})};
 const trial={};vm.runInNewContext(trialCode,{exports:trial,require:name=>modules[name]??assert.fail(name)});
 modules['./field-trials']=trial;
 const exports={};vm.runInNewContext(mapCode,{exports,window:browser?.window,document:browser?.document,require:name=>modules[name]??assert.fail(name)});
 function expand(node){if(Array.isArray(node))return node.map(expand);if(!node||typeof node!=='object')return node;if(typeof node.type==='function'){current=node.type;cursor=0;if(!slots.has(current))slots.set(current,[]);return expand(node.type(node.props));}return {...node,props:{...node.props,children:expand(node.props?.children)}};}
 const defaults={world:world(),disabled:false,gateRequired:false,riverSupported:true,recordsHouseStatus:'needs-river',onClose:()=>{},onDepart:(id,intent)=>{departures.push(id);intents.push(intent);},onForgetIntent:()=>{forgotten++;}};
 const render=(patch={})=>expand(jsx(exports.WorldMap,{...defaults,...patch}));
 const nodes=(node,predicate)=>{if(Array.isArray(node))return node.flatMap(n=>nodes(n,predicate));if(!node||typeof node!=='object')return [];return [...(predicate(node)?[node]:[]),...nodes(node.props?.children,predicate)];};
 const button=(tree,label)=>{const result=nodes(tree,n=>n.type==='Pressable'&&n.props.accessibilityLabel===label);assert.equal(result.length,1,label);return result[0];};
 const text=node=>Array.isArray(node)?node.map(text).join(' '):node&&typeof node==='object'?text(node.props?.children):typeof node==='string'||typeof node==='number'?String(node):'';
 const select=(tree,label)=>button(tree,'Select '+label).props.onPress();
 const layout=tree=>nodes(tree,n=>typeof n.props?.onLayout==='function')[0].props.onLayout({nativeEvent:{layout:{width:320}}});
 return {trial,render,button,text,select,layout,nodes,departures,plans,intents,get forgotten(){return forgotten;}};
}
test('selecting Millmere highlights the exact first leg, never auto-departs or substitutes the outward river itinerary',()=>{
 const h=harness();h.select(h.render(),'Millmere');let t=h.render();const road=h.button(t,'Travel to Millmere'),reed=h.button(t,'Travel to Reedbank');
 assert.match(h.text(road),/FIRST LEG OF SELECTED ROUTE/);assert.doesNotMatch(h.text(reed),/FIRST LEG/);assert.match(h.text(t),/Records House · outward river itinerary/);assert.deepEqual(h.departures,[]);
 road.props.onPress();assert.deepEqual(h.departures,['WAY-04']);h.select(t,'Reedbank');t=h.render();assert.match(h.text(h.button(t,'Travel to Reedbank')),/FIRST LEG/);assert.doesNotMatch(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);
});
test('active non-road checkpoint blocks both itinerary calculation and all departure callbacks, then restores planning on recovery',()=>{
 const h=harness();h.select(h.render(),'Millmere');h.plans.length=0;const t=h.render({recordsHouseStatus:'journey-active'});
 assert.deepEqual(h.plans,[]);assert.match(h.text(t),/Finish or recover your active journey before planning the next one/);assert.doesNotMatch(h.text(t),/estimated game days/);
 for(const b of h.nodes(t,n=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Travel to '))){assert.equal(b.props.disabled,true);assert.equal(b.props.accessibilityState.disabled,true);b.props.onPress();}
 assert.deepEqual(h.departures,[]);const recovered=h.render();assert.match(h.text(h.button(recovered,'Travel to Millmere')),/FIRST LEG/);assert.equal(h.button(recovered,'Travel to Millmere').props.disabled,false);
});
test('active road intent also blocks planning and departures if presentation status lags',()=>{
 const h=harness();h.select(h.render(),'Millmere');h.plans.length=0;const t=h.render({world:{...world(),journey:{runId:'r',routeId:'WAY-04',from:'latchford',to:'millmere'}}});
 assert.deepEqual(h.plans,[]);assert.match(h.text(t),/Finish or recover your active journey before planning a Records House visit/);const b=h.button(t,'Travel to Millmere');assert.equal(b.props.disabled,true);b.props.onPress();assert.deepEqual(h.departures,[]);
});
test('gate and save locks allow hypothetical planning but never forward a departure callback',()=>{
 const h=harness(),w=world('burrow');h.select(h.render({world:w}),'Millmere');for(const patch of [{gateRequired:true},{disabled:true}]){const t=h.render({world:w,...patch});const b=h.button(t,'Travel to Latchford');assert.match(h.text(b),/FIRST LEG/);assert.equal(b.props.disabled,true);b.props.onPress();}assert.deepEqual(h.departures,[]);
});
test('supported outward river appears as a playable connection and exact recommended first leg; unsupported river stays dim',()=>{
 const h=harness(),w=world('reedbank');h.select(h.render({world:w}),'Millmere');h.layout(h.render({world:w}));let t=h.render({world:w});const line=tree=>h.nodes(tree,n=>n.type==='View'&&n.key==='WAY-03'&&n.props.pointerEvents==='none')[0];
 assert.equal(line(t).props.style.opacity,1);const b=h.button(t,'Travel to Millmere');assert.match(h.text(b),/FIRST LEG/);b.props.onPress();assert.deepEqual(h.departures,['WAY-03']);
 t=h.render({world:w,riverSupported:false});assert.equal(line(t).props.style.opacity,.46);assert.match(h.text(h.button(t,'Travel to Latchford')),/FIRST LEG/);assert.equal(h.nodes(t,n=>n.props?.accessibilityLabel==='Travel to Millmere').length,0);
});
test('selected destination stays a planning choice after location changes; reaching it clears the first-leg recommendation',()=>{
 const h=harness();h.select(h.render(),'Millmere');const t=h.render({world:{...world('millmere'),visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5}});assert.doesNotMatch(h.text(t),/FIRST LEG/);assert.deepEqual(h.departures,[]);
});
test('explicit Records House itinerary switches next-leg guidance and highlights the chosen path without travel',()=>{
 const h=harness();h.select(h.render(),'Millmere');h.layout(h.render());let t=h.render();
 const stroke=(tree,id)=>h.nodes(tree,n=>n.type==='View'&&n.key==='plan-'+id&&n.props.pointerEvents==='none')[0];
 assert.equal(stroke(t,'WAY-04').props.style.backgroundColor,'#FFD078');assert.equal(stroke(t,'WAY-02'),undefined);
 const choose=h.button(t,'Follow outward river itinerary');assert.equal(choose.props.accessibilityState.selected,false);assert.equal(choose.props.style[0].minHeight,44);choose.props.onPress();t=h.render();
 assert.equal(h.button(t,'Follow outward river itinerary').props.accessibilityState.selected,true);
 assert.match(h.text(h.button(t,'Travel to Reedbank')),/FIRST LEG/);assert.doesNotMatch(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);
 assert.equal(stroke(t,'WAY-02').props.style.backgroundColor,'#FFD078');assert.equal(stroke(t,'WAY-03').props.style.backgroundColor,'#F9EED6');assert.equal(stroke(t,'WAY-04'),undefined);assert.deepEqual(h.departures,[]);
 h.button(t,'Follow shortest route').props.onPress();t=h.render();assert.match(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);assert.equal(stroke(t,'WAY-04').props.style.backgroundColor,'#FFD078');assert.deepEqual(h.departures,[]);
});
test('a road arrival at Millmere can choose a fresh outward itinerary, never reverse WAY-03',()=>{
 const h=harness(),w={...world('millmere'),visited:['burrow','latchford','millmere'],completed:['WAY-01','WAY-04'],gameDays:5};let t=h.render({world:w});
 assert.doesNotMatch(h.text(t),/FIRST LEG/);h.button(t,'Follow outward river itinerary').props.onPress();t=h.render({world:w});
 assert.match(h.text(h.button(t,'Travel to Latchford')),/FIRST LEG/);assert.equal(h.nodes(t,n=>n.props?.accessibilityLabel==='Travel to Reedbank').length,0);assert.match(h.text(t),/River leg\s+1\s*\.\s+Millmere\s+→\s+Latchford\s+·\s+WAY-04\s+·\s+3\s+prototype return days/);assert.deepEqual(h.departures,[]);
});
test('river itinerary guidance obeys active journey, gate, save and earned-access boundaries',()=>{
 const h=harness();h.select(h.render(),'Millmere');h.layout(h.render());h.button(h.render(),'Follow outward river itinerary').props.onPress();
 for(const patch of [{disabled:true},{gateRequired:true}]){const t=h.render(patch);const b=h.button(t,'Travel to Reedbank');assert.match(h.text(b),/FIRST LEG/);assert.equal(b.props.disabled,true);b.props.onPress();}
 h.plans.length=0;let t=h.render({recordsHouseStatus:'journey-active'});assert.deepEqual(h.plans,[]);assert.equal(h.nodes(t,n=>n.key?.startsWith('plan-')).length,0);assert.equal(h.nodes(t,n=>n.props?.accessibilityLabel==='Follow outward river itinerary').length,0);assert.doesNotMatch(h.text(t),/FIRST LEG/);
 t=h.render({riverSupported:false});assert.doesNotMatch(h.text(t),/FIRST LEG OF SELECTED ROUTE/);assert.match(h.text(t),/Your selected outward river itinerary is unavailable/);assert.equal(h.nodes(t,n=>n.key?.startsWith('plan-')).length,0);
 t=h.render({recordsHouseStatus:'earned-away'});assert.match(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);assert.equal(h.nodes(t,n=>n.props?.accessibilityLabel==='Follow outward river itinerary').length,0);assert.equal(h.nodes(t,n=>n.key==='plan-WAY-03').length,0);
 assert.deepEqual(h.departures,[]);
});
test('choosing a different destination clears the optional river preference',()=>{
 const h=harness();h.select(h.render(),'Millmere');h.button(h.render(),'Follow outward river itinerary').props.onPress();h.select(h.render(),'Burrow');h.select(h.render(),'Millmere');const t=h.render();assert.match(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);assert.equal(h.button(t,'Follow shortest route').props.accessibilityState.selected,true);assert.deepEqual(h.departures,[]);
});

test('taking the selected first leg carries only navigation intent to the next settlement',()=>{
 const first=harness();first.select(first.render(),'Millmere');let t=first.render();first.button(t,'Follow outward river itinerary').props.onPress();t=first.render();
 first.button(t,'Travel to Reedbank').props.onPress();assert.equal(first.intents[0].target,'millmere');assert.equal(first.intents[0].outwardRiver,true);
 const second=harness();t=second.render({world:world('reedbank'),carriedIntent:first.intents[0]});
 assert.match(second.text(t),/Continuing your itinerary/);assert.match(second.text(second.button(t,'Travel to Millmere')),/FIRST LEG/);
 assert.deepEqual(second.departures,[]);second.button(t,'Travel to Millmere').props.onPress();assert.equal(second.intents[0].target,'millmere');assert.equal(second.intents[0].outwardRiver,true);
});
test('a different departure never carries a misleading itinerary; clear and new destination remove the session preference',()=>{
 const intent={target:'millmere',outwardRiver:true},h=harness();let t=h.render({carriedIntent:intent});
 h.button(t,'Travel to Millmere').props.onPress();assert.equal(h.intents[0],null);
 h.button(t,'Clear carried itinerary').props.onPress();t=h.render({carriedIntent:intent});assert.equal(h.forgotten,1);
 assert.doesNotMatch(h.text(t),/Continuing your itinerary|FIRST LEG OF SELECTED ROUTE/);
 const next=harness();t=next.render({carriedIntent:intent});next.select(t,'Burrow');t=next.render({carriedIntent:intent});assert.equal(next.forgotten,1);assert.doesNotMatch(next.text(t),/Continuing your itinerary/);
});
test('a carried plan cannot depart when actual progress is not ready',()=>{
 const h=harness();const t=h.render({carriedIntent:{target:'millmere',outwardRiver:true},recordsHouseStatus:'journey-active'});
 for(const b of h.nodes(t,n=>n.type==='Pressable'&&n.props.accessibilityLabel?.startsWith('Travel to ')))b.props.onPress();
 assert.deepEqual(h.departures,[]);assert.deepEqual(h.intents,[]);
});


test('unavailable carried outward itinerary stays explicit until the player changes it or support returns',()=>{
 const intent={target:'millmere',outwardRiver:true},h=harness(),w=world('reedbank');
 let t=h.render({world:w,carriedIntent:intent,riverSupported:false});h.layout(t);t=h.render({world:w,carriedIntent:intent,riverSupported:false});
 assert.match(h.text(t),/Your selected outward river itinerary is unavailable/);
 assert.doesNotMatch(h.text(t),/FIRST LEG OF SELECTED ROUTE/);assert.equal(h.nodes(t,n=>n.key?.startsWith('plan-')).length,0);
 h.button(t,'Travel to Latchford').props.onPress();assert.equal(h.intents[0],null);assert.equal(h.forgotten,0);
 t=h.render({world:w,carriedIntent:intent});assert.match(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);
 h.button(t,'Travel to Millmere').props.onPress();assert.equal(h.intents[1].outwardRiver,true);
 t=h.render({world:w,carriedIntent:intent,riverSupported:false});h.button(t,'Follow shortest route').props.onPress();
 t=h.render({world:w,carriedIntent:intent,riverSupported:false});assert.equal(h.forgotten,1);assert.doesNotMatch(h.text(t),/Your selected outward river itinerary is unavailable|Continuing your itinerary/);
 assert.match(h.text(h.button(t,'Travel to Latchford')),/FIRST LEG/);h.button(t,'Travel to Latchford').props.onPress();assert.equal(h.intents[2].outwardRiver,false);
});

test('queued atlas inputs cannot depart using an obsolete selection, even before the next render',()=>{
 const intent={target:'millmere',outwardRiver:true},h=harness();
 let t=h.render({carriedIntent:intent});const stale=h.button(t,'Travel to Reedbank');
 h.select(t,'Burrow');stale.props.onPress();assert.deepEqual(h.departures,[]);
 h.select(t,'Millmere');t=h.render({carriedIntent:intent});
 assert.match(h.text(h.button(t,'Travel to Millmere')),/FIRST LEG/);
 assert.equal(h.button(t,'Follow shortest route').props.accessibilityState.selected,true);
 stale.props.onPress();assert.deepEqual(h.departures,[]);
 h.button(t,'Travel to Millmere').props.onPress();assert.equal(h.intents.length,1);assert.equal(h.intents[0].outwardRiver,false);
});
test('stale river selection cannot attach to a different destination and clear invalidates old travel input',()=>{
 const h=harness();h.select(h.render(),'Millmere');let t=h.render();
 const follow=h.button(t,'Follow outward river itinerary');h.select(t,'Burrow');follow.props.onPress();t=h.render();
 assert.match(h.text(h.button(t,'Travel to Burrow')),/FIRST LEG/);
 h.select(t,'Millmere');t=h.render();assert.equal(h.button(t,'Follow shortest route').props.accessibilityState.selected,true);
 const carried=harness();t=carried.render({carriedIntent:{target:'millmere',outwardRiver:true}});
 const stale=carried.button(t,'Travel to Reedbank');carried.button(t,'Clear carried itinerary').props.onPress();stale.props.onPress();
 assert.deepEqual(carried.departures,[]);assert.equal(carried.forgotten,1);
 t=carried.render();assert.doesNotMatch(carried.text(t),/Continuing your itinerary|FIRST LEG OF SELECTED ROUTE/);
 carried.button(t,'Travel to Millmere').props.onPress();assert.equal(carried.intents[0],null);
});

test('local atlas detail centres the selected surveyed location without departure or progress mutation',()=>{
 const h=harness(),w=world(),initial=JSON.stringify(w);
 h.select(h.render({world:w}),'Millmere');
 h.layout(h.render({world:w}));
 let tree=h.render({world:w});
 const pin=tree=>h.nodes(tree,n=>n.type==='Pressable'&&n.key==='millmere'&&n.props.accessibilityLabel==='Millmere')[0];
 const before=pin(tree).props.style[1];
 assert.equal(before.width,24);
 h.button(tree,'Show local atlas detail').props.onPress();
 tree=h.render({world:w});
 assert.equal(h.button(tree,'Show local atlas detail').props.accessibilityState.selected,true);
 assert.match(h.text(tree),/Centred on Millmere/);
 const zoomed=pin(tree).props.style[1];
 assert.equal(zoomed.width,36);
 assert.equal(zoomed.left,160-18);
 assert.equal(zoomed.top,175-18);
 assert.equal(pin(tree).props.hitSlop,4);
 assert.match(h.text(h.button(tree,'Travel to Millmere')),/FIRST LEG OF SELECTED ROUTE/);
 h.button(tree,'Show regional atlas').props.onPress();
 tree=h.render({world:w});
 assert.equal(h.button(tree,'Show regional atlas').props.accessibilityState.selected,true);
 assert.equal(pin(tree).props.style[1].width,24);
 assert.equal(JSON.stringify(w),initial);
 assert.deepEqual(h.departures,[]);
});
test('all local puzzles can be solved at par and stop accepting moves after completion',()=>{
 const {trials,beginTrial,playTrial}=harness().trial;
 const solutions=[
  [5,10,11,12,17,22,23,24,19,14,9,4],
  [11,16,21,20,15,10,5,0,1,2,3,4,9,14,19,24,23,22],
  [15,10,5,0,1,2,7,12,17,22,23,24,19,14,9,4],
  [12],[6,13,17],[1,9,10,17,23],
 ];
 const boards=Object.values(trials).flat();
 assert.equal(boards.length,solutions.length);
 boards.forEach((b,k)=>{
  assert.equal(b.ground.length,25);
  let t=beginTrial(b);
  assert.equal(b.par,solutions[k].length);
  for(const i of [-1,25,Infinity,NaN,1.2,b.ground.indexOf('#')])assert.equal(playTrial(t,i),t);
  for(const i of solutions[k]){
   assert.equal(t.won,false);
   const before=JSON.stringify(t),n=playTrial(t,i);
   assert.notEqual(n,t);assert.equal(JSON.stringify(t),before);t=n;
  }
  assert.equal(t.won,true,b.name);
  assert.equal(playTrial(t,12),t);
 });
 const start=beginTrial(trials.stonewake[0]);
 assert.equal(playTrial(start,6),start);
 const first=playTrial(start,5);
 assert.equal(playTrial(first,0),first);
 assert.equal(playTrial(first,4),first);
 const near=Object.assign({},first,{at:9});
 assert.equal(playTrial(near,4),near);
 const edge=beginTrial(trials.willowmere[2]);
 assert.equal(playTrial(edge,9).cells[10],edge.cells[10]);
});
test('local play needs earned arrival and never issues a departure or changes a save',()=>{
 for(const [site,route,title,first] of [['stonewake','WAY-05','Cairn Crossing',5],['willowmere','WAY-06','Lantern Grove',12]]){
  const h=harness(true),w={...world(site),visited:['burrow','latchford',site],completed:['WAY-01',route]};
  const snapshot=JSON.stringify(w);
  for(const patch of [{disabled:true},{gateRequired:true},{recordsHouseStatus:'journey-active'},{world:{...w,journey:{routeId:route}}},{world:{...w,visited:[]}},{world:{...w,completed:[]}}]){
   assert.ok(!h.text(h.render({world:w,...patch})).includes(title));
  }
  const view=()=>h.render({world:w});
  h.button(view(),'Play '+title).props.onPress();
  const tiles=()=>h.nodes(view(),n=>n.type==='Pressable'&&n.props.accessibilityLabel?.includes(', row '));
  assert.equal(tiles().length,25);
  assert.equal(tiles()[first].props.disabled,false);tiles()[first].props.onPress();
  if(site==='stonewake'){
   assert.equal(tiles()[0].props.disabled,true);
   h.button(view(),'Undo').props.onPress();assert.match(tiles()[0].props.accessibilityLabel,/Madger/);
  }else{
   h.button(view(),'Next puzzle').props.onPress();assert.match(h.text(view()),/two boughs/);
  }
  h.button(view(),'Restart').props.onPress();
  h.button(view(),'Leave puzzle').props.onPress();
  assert.equal(tiles().length,0);
  assert.deepEqual(h.departures,[]);
  assert.equal(JSON.stringify(w),snapshot);
 }
});

test('guide practice requires earned Willowmere and cancels to the same map without travel',()=>{
 const h=harness(true),world0={...world('willowmere'),visited:['burrow','latchford','willowmere'],completed:['WAY-01','WAY-06']};
 const snapshot=JSON.stringify(world0),view=(extra={})=>h.render({world:world0,...extra});
 for(const patch of [{disabled:true},{gateRequired:true},{recordsHouseStatus:'journey-active'},{world:{...world0,completed:['WAY-01']}}]){
  assert.doesNotMatch(h.text(view(patch)),/Start crossing practice/);
 }
 h.button(view(),'Start crossing practice').props.onPress();
 const loaded=view();assert.equal(h.nodes(loaded,n=>n.props.nativeID==='madger-crossing').length,1);
 h.nodes(loaded,n=>n.type==='Pressable'&&h.text(n)==='Return to the atlas')[0].props.onPress();
 assert.match(h.text(view()),/Start crossing practice/);
 assert.equal(snapshot,JSON.stringify(world0));assert.deepEqual(h.departures,[]);
});

test('second-road arrivals show both playable and complete regional totals expected by the browser',()=>{
 const bible=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/world-bible.json'),'utf8'));
 const routes=bible.routes.map(r=>({...r,playable:['WAY-01','WAY-02','WAY-04','WAY-05','WAY-06'].includes(r.id)}));
 const h=harness(false,{...profile,PLACES:bible.communities,WORLD_ROUTES:routes,guidedDeparture:()=>null});
 const copy=n=>Array.isArray(n)?n.map(copy).join(''):n&&typeof n==='object'?copy(n.props?.children):typeof n==='number'||typeof n==='string'?String(n):'';
 for(const [at,leg] of [['reedbank','WAY-02'],['millmere','WAY-04']]){
  const w={...world(at),visited:['burrow','latchford',at],completed:['WAY-01',leg],gameDays:5};
  const text=h.nodes(h.render({world:w,onGuidedArrival:async()=>false}),n=>n.type==='Text').map(copy);
  for(const label of ['3/7 PLACES VISITED','2/7 WAYS TRAVELLED','5 GAME DAYS','The full register covers 15 places and 16 connections. Only playable journeys count toward exploration.']){
   assert(text.includes(label),label);
   for(const file of ['way02-journey-browser.cjs','reedbank-kitchen-browser.cjs']){
    const src=fs.readFileSync(path.join(__dirname,file),'utf8');
    assert(src.includes("'"+label+"'"),file+' misses '+label);
   }
  }
  const roadOnly=h.nodes(h.render({world:w,riverSupported:false}),n=>n.type==='Text').map(copy);
  assert(roadOnly.includes('2/5 WAYS TRAVELLED'));
 }
});

test('native Back retires late crossing loads, owns a single exit and allows recovery after a failed draw',async()=>{
 for(const scenario of ['loading','playing','error']){
  let back=null,mounts=0,releases=0,fail,stops=0;
  const host={};
  const browser={window:{
   addEventListener(name,fn,capture){assert.equal(name,'madger-native-back');assert.equal(capture,true);back=fn;},
   removeEventListener(name,fn,capture){assert.equal(name,'madger-native-back');assert.equal(capture,true);assert.equal(fn,back);back=null;},
   madgerMountCrossing(target,day,calm,close,onError){
    assert.equal(target,host);assert.equal(day,2);assert.equal(calm,false);
    mounts++;fail=onError;return ()=>{releases++;};
   }
  },document:{getElementById:id=>id==='madger-crossing'?host:null}};
  const h=harness(true,null,browser);
  const w={...world('willowmere'),visited:['burrow','latchford','willowmere'],completed:['WAY-01','WAY-06']};
  const view=()=>h.render({world:w}),event={stopImmediatePropagation(){stops++;}};
  h.button(view(),'Start crossing practice').props.onPress();view();
  if(scenario==='loading')back(event);
  await new Promise(resolve=>setImmediate(resolve));
  if(scenario==='error'){
   fail('3D practice interrupted');
   assert.match(h.text(view()),/3D practice interrupted/);
   assert.match(h.text(view()),/Return to the atlas/);
  }
  if(scenario!=='loading')back(event);
  assert.equal(stops,1);assert.equal(mounts,scenario==='loading'?0:1);
  assert.equal(releases,mounts);
  assert.match(h.text(view()),/Start crossing practice/);
  assert.deepEqual(h.departures,[]);
  browser.cleanup();assert.equal(back,null);assert.equal(releases,mounts);
 }
});

test('atlas leaders keep all fourteen surveyed points accurate and leave disjoint phone targets',()=>{
 const relief={};vm.runInNewContext(reliefCode,{exports:relief});
 const bible=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/world-bible.json'),'utf8'));
 const points=Object.entries(bible.communities).filter(([,p])=>p.x!==null&&p.y!==null);
 assert.equal(points.length,14);
 for(const width of [250,287,320,362,400,610,900])for(const [primary] of points){
  const s=Math.min((width-50)/435,300/450);
  const anchors=points.map(([id,p])=>({id,x:width/2+(p.x-27.5)*s,y:175-(p.y-45)*s}));
  const pins=relief.spreadPins(anchors,width,350,24,primary);
  assert.equal(pins.length,14);
  for(const p of pins){
   const surveyed=anchors.find(a=>a.id===p.id);
   assert.equal(p.sx,surveyed.x);assert.equal(p.sy,surveyed.y);
   if(primary===p.id){assert.equal(p.x,p.sx);assert.equal(p.y,p.sy);}
   assert(p.x>=12&&p.x<=width-12&&p.y>=12&&p.y<=338);
   for(const other of pins)if(other!==p)assert(Math.hypot(p.x-other.x,p.y-other.y)>=31,primary+' '+width+' '+p.id+' '+other.id);
  }
 }
});

function canopyRegistry(){
 const b=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/world-bible.json'),'utf8'));
 const routes=b.routes.map(r=>({...r,playable:['WAY-01','WAY-02','WAY-04','WAY-05','WAY-06'].includes(r.id)}));
 return {...profile,PLACES:b.communities,WORLD_ROUTES:routes,routeById:id=>routes.find(r=>r.id===id),
  availableMapJourneys:(w,supported)=>routes.filter(r=>r.playable?destination(w.at,r)!==null:supported&&r.id==='WAY-03'&&w.at===r.from&&w.completed.includes('WAY-02')),
  guidedDeparture:w=>w.at==='willowmere'&&w.completed.includes('WAY-06')?'out':w.at==='crownrest'&&w.completed.includes('WAY-07')?'back':null};
}
const canopyWorld=back=>({...world(back?'crownrest':'willowmere'),visited:['burrow','latchford','willowmere',...(back?['crownrest']:[])],
 completed:['WAY-01','WAY-06',...(back?['WAY-07']:[])],gameDays:back?13:7});
test('a plan through Willowmere never offers a generic road to Crownrest or skips the lodge',()=>{
 const registry=canopyRegistry(),h=harness(true,registry);
 const onGuidedArrival=async()=>assert.fail('a map selection cannot deliver a travel result');
 const start={world:world(),onGuidedArrival};h.select(h.render(start),'Crownrest');
 let view=h.render(start);
 assert.match(h.text(view),/182\s+km/);
 assert.match(h.text(h.button(view,'Travel to Willowmere')),/FIRST LEG OF SELECTED ROUTE/);
 assert.equal(h.nodes(view,n=>n.props.accessibilityLabel==='Travel to Crownrest').length,0);
 assert.equal(h.nodes(h.render({world:canopyWorld(false)}),n=>n.props.accessibilityLabel==='Travel to Crownrest').length,0);
 for(const blocked of [{disabled:true},{gateRequired:true},{recordsHouseStatus:'journey-active'},{world:{...canopyWorld(false),completed:[]}}]){
  view=h.render({world:canopyWorld(false),onGuidedArrival,...blocked});
  assert.equal(h.nodes(view,n=>n.props.accessibilityLabel==='Travel to Crownrest').length,0);
 }
 assert.deepEqual(h.departures,[]);
});
test('guided arrival is one-shot in both directions, validates season, retains navigation intent and cancels cleanly',async()=>{
 for(const back of [false,true])for(const scenario of ['wet','spring','cancel','mismatch','save-error']){
  const received=[];let delivery,stopCount=0,closeCrossing;
  const env={window:{addEventListener(){},removeEventListener(){},
   madgerMountCrossing(host,day,calm,close,fail,trip){closeCrossing=close;delivery=trip;return ()=>stopCount++;}},
   document:{getElementById:()=>({}),hidden:false}};
  const h=harness(true,canopyRegistry(),env),world=canopyWorld(back);
  const patch={world,onGuidedArrival:async(result,intent)=>{received.push([result,intent]);return scenario!=='save-error';}};
  const target=back?'Latchford':'Crownrest',label=back?'Travel to Willowmere':'Travel to Crownrest';
  const view=()=>h.render(patch);h.select(view(),target);
  assert.equal(h.text(view()).includes('Crownrest local activity'),back);
  if(scenario==='wet')h.nodes(view(),n=>n.type==='Pressable'&&h.text(n)==='Wet detour · 8 days')[0].props.onPress();
  h.button(view(),label).props.onPress();view();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(delivery.direction,back?'back':'out');assert.equal(delivery.condition,scenario==='wet'?'wet':'spring');
  const result={day:world.gameDays,direction:delivery.direction,condition:delivery.condition,span:'south',seals:7,retries:0,elapsed:50};
  if(scenario==='cancel')closeCrossing();
  if(scenario==='mismatch')result.condition='wet';
  delivery.onFinish(result);delivery.onFinish(result);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(stopCount,1);assert.equal(received.length,scenario==='cancel'||scenario==='mismatch'?0:1);
  if(received.length)assert.equal(received[0][1].target,target.toLowerCase());
  if(scenario==='save-error'||scenario==='mismatch')assert.match(h.text(view()),/Arrival could not be confirmed/);
  assert.deepEqual(h.departures,[]);env.cleanup();
 }
});
