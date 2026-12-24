import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createSettlementGuideMarker,terraceObjectiveFor} from '../public/blackroot/hub-layout.mjs';

// Run the production HUD builder and distance rule with an event target.
// Browser layout checks remain in openways-hub-browser-smoke.
const source=readFileSync(new URL('../public/blackroot/hub-scene.mjs',import.meta.url),'utf8');
const extract=(start,end)=>{
 const a=source.indexOf(start),b=source.indexOf(end,a);
 assert(a>=0&&b>a,start);return source.slice(a,b);
};
class Node extends EventTarget{
 children=[];dataset={};style={};textContent='';
 constructor(tag,doc){super();this.tag=tag;this.ownerDocument=doc;}
 setAttribute(k,v){this[k]=v;}
 append(...nodes){for(const n of nodes){this.children.push(n);n.parentElement=this;}}
}
function fixture(stage=0,task=0){
 const document={createElement:tag=>new Node(tag,document)},root=document.createElement('div');
 const build=new Function('document','terraceObjectiveFor',
  extract('const ASSET=','export async function loadBurrowMaterialMaps(')+
  extract('const objectives=','export async function mountBurrowHub(')+'return createBurrowQuestHud;')(document,terraceObjectiveFor);
 const state={distance:34};let blocked=false;
 const hud=build(root,stage,task,state,(node,type,fn)=>node.addEventListener(type,fn),()=>blocked);
 const tick=new Function('state','msg',extract('const opacity=state.distance>=msg.dismissAt','updateHud(now,sensed'));
 const note=hud.msg.parentElement,dismiss=note.children.find(n=>n['aria-label']==='Dismiss message');
 return {...hud,dismiss,note,state,root,tick:()=>tick(state,hud.msg),block:v=>{blocked=v;}};
}
test('all supply and provision stages retain the visible objective, optional job, map and touch controls',()=>{
 for(let main=0;main<4;main++)for(let optional=0;optional<4;optional++){
  const h=fixture(main,optional);
  assert.equal(h.quest.textContent,['Meet the market steward','Take the requisition to the workshop','Deliver the receipt to Records House','Reach the East Gate for a journey'][main]);
  assert.equal(h.location['aria-label'],'Burrow objective guidance');
  assert.equal(h.errand['aria-label'],'Optional quest');
  assert.equal(h.errand.dataset.stage,String(optional));
  assert.equal(h.errand.textContent,terraceObjectiveFor(optional).text);
  assert.equal(h.minimap['aria-label'],'Burrow local minimap');
  assert.deepEqual([h.minimap.width,h.minimap.height],[260,200]);
  for(const [button,name] of [[h.mapButton,'DISTRICT MAP'],[h.cinematicButton,'MARKET FILM'],[h.dismiss,'Dismiss message']]){
   assert.equal(button['aria-label'],name);assert.equal(button.type,'button');
   assert.match(button.style.cssText,/min-height:46px/);assert.match(button.style.cssText,/pointer-events:auto/);
   assert.equal(button.dispatchEvent(new Event('contextmenu',{cancelable:true})),false);
  }
 }
});
test('walking strip follows the real joystick projection for eight bearings, sprint, arrival and lost routes',()=>{
 const h=fixture(),cue=h.title.children.find(n=>n['aria-label']==='Burrow walking guidance');
 const project=createSettlementGuideMarker(h.root,h.guideStatus);
 for(const [x,n,arrow] of [[0,1,'↑'],[1,1,'↗'],[1,0,'→'],[1,-1,'↘'],[0,-1,'↓'],[-1,-1,'↙'],[-1,0,'←'],[-1,1,'↖']]){
  const sample={base:'Main objective',pose:[0,0,0],ready:false,route:{points:[[0,0,0],[x*6,n*6,0]]}};
  for(const sprint of [true,false]){
   project(sample,{x:0,z:1},{x:0,z:0},0,sprint);
   assert.equal(cue.textContent[0],arrow);assert.equal(cue.textContent.includes('Ease'),sprint);
   assert.equal(cue['aria-description'],h.guideStatus.textContent);
   assert.match(cue['aria-description'],/^Main objective · Stick: /);
  }
 }
 project({base:'Main objective',ready:true,route:null},null,null,0);
 assert.equal(cue.textContent,'Main objective · Interact now');
 project({base:'',ready:false,route:null},null,null,0);
 assert.equal(cue.textContent,'');assert.equal(cue['aria-description'],'');
});
test('dismissing a reply respects control locks, restores the same message and does not change quest state',()=>{
 const h=fixture(1,2),message='BUNDLE COLLECTED. Bring the terrace provisions to the Care House.';
 assert.equal(h.msg.role,'status');assert.equal(h.msg['aria-atomic'],'true');
 h.tick();assert.equal(h.note.hidden,false);
 h.block(true);h.dismiss.dispatchEvent(new Event('click'));h.tick();assert.equal(h.note.hidden,false);
 h.block(false);h.dismiss.dispatchEvent(new Event('click'));h.tick();assert.equal(h.note.hidden,true);
 assert.equal(h.state.distance,34);assert.equal(h.errand.dataset.stage,'2');
 for(let i=0;i<2;i++){
  h.msg.textContent=message;h.msg.dismissAt=h.state.distance+6;h.tick();
  assert.equal(h.note.hidden,false);assert.equal(h.msg.textContent,message);
  h.state.distance+=5.99;h.tick();assert.equal(h.note.hidden,false);
  h.state.distance=h.msg.dismissAt;h.tick();assert.equal(h.note.hidden,true);
 }
});
