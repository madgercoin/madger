'use strict';
const $=id=>document.getElementById(id),home=$('home'),view=$('view'),calm=$('calm'),game=$('game');
const slots=['route','arcade','journal'],groups=['stonewake','willowmere','crownrest'];
const groupsTitle=['Cairn Crossing','Lantern Grove','Bridge Crew'],areas=['Stonewake','Willowmere','Crownrest'];
const listAt=i=>i===2?crewBoards:trials[groups[i]];
const newBook=()=>({at:1,days:0,visits:0,seals:0,best:{},records:{}});
const key='madger-canopy-field-edition-v1';
let book=newBook(),weather='spring',section='route',activeBoard=null,component=null,clean=null,seq=0;
calm.checked=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
try{
 const src=JSON.parse(localStorage.getItem(key));
 if(src&&[1,2].includes(src.at)&&[src.visits,src.days,src.seals].every(safeInt)&&src.at===1+src.visits%2&&src.seals<=8*src.visits&&src.days>=src.visits*6&&src.days<=src.visits*8){
  for(const id of ['at','days','visits','seals'])book[id]=src[id];
  for(const name of ['best','records'])for(const [k,n] of Object.entries(src[name]||{}))if(Number.isFinite(n)&&n>0&&n<=1000000&&/^(?:[0-2]-[0-5]|[12]-(?:spring|wet))$/.test(k))book[name][k]=n;
  if(typeof src.calm==='boolean')calm.checked=src.calm;
 }
}catch{}
let durable=false;
function save(){
 try{localStorage.setItem(key,JSON.stringify({...book,calm:calm.checked}));durable=true;}catch{durable=false;}
}
calm.onchange=save;
function tag(parent,type,cls,txt){
 const el=document.createElement(type);if(cls)el.className=cls;
 if(txt!==undefined)el.textContent=txt;parent.append(el);return el;
}
function btn(parent,txt,fn,cls,selected){
 const el=tag(parent,'button',cls,txt);el.type='button';el.onclick=fn;
 if(selected!==undefined)el.setAttribute('aria-pressed',String(selected));return el;
}
function page(id){
 section=id;activeBoard=null;view.replaceChildren();$('status').textContent='';
 $('days').textContent='DAY '+book.days+'   ·   '+Object.keys(book.best).length+'/12';
 for(const name of slots)$(name).setAttribute('aria-pressed',String(name===id));
}
function notice(msg){$('status').textContent=msg;}
function tripMap(host){
 const c=tag(host,'canvas');c.setAttribute('aria-label','Willowmere and Crownrest, 100 kilometres apart by guided passage');
 c.setAttribute('role','img');
 const paint=()=>{
  if(!c.isConnected)return;
  const w=c.clientWidth||360,h=c.clientHeight||210,ratio=Math.min(2,window.devicePixelRatio||1),s=Math.min(w/185,h/126);
  if(c.width===Math.round(w*ratio)&&c.height===Math.round(h*ratio)&&c.dataset.painted)return;
  c.width=Math.round(w*ratio);c.height=Math.round(h*ratio);c.dataset.painted='y';
  const ctx=c.getContext('2d');if(!ctx)return;
  ctx.scale(ratio,ratio);drawAtlasRelief(ctx,{width:w,height:h,scale:s,cx:70,cy:100});
  const p=[[w/2-30*s,h/2+35*s],[w/2+30*s,h/2-35*s]];
  ctx.lineCap='round';
  for(const [color,size] of [['#0c2826',6],['#ffd583',2.4]]){
   ctx.strokeStyle=color;ctx.lineWidth=size;ctx.setLineDash(size<4?[5,5]:[]);
   ctx.beginPath();ctx.moveTo(...p[0]);ctx.bezierCurveTo(w*.56,h*.72,w*.37,h*.27,...p[1]);ctx.stroke();
  }
  ctx.setLineDash([]);
  p.forEach(([x,y],i)=>{
   const here=book.at===i+1,fill=here?'#ffda8e':'#e6ead1';
   for(const [r,t] of [[13,'#132f28'],[11,fill],[8,'#122c24'],[here?5:2,fill]]){
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=t;ctx.fill();
   }
   const tx=i?x-17:x+17;ctx.font='700 14px system-ui,sans-serif';ctx.textAlign=i?'right':'left';
   ctx.lineWidth=4;ctx.strokeStyle='#0d261f';ctx.fillStyle=fill;ctx.lineJoin='round';
   const name=areas[i+1];ctx.strokeText(name,tx,y+4);ctx.fillText(name,tx,y+4);
   if(here){ctx.font='bold 10px system-ui,sans-serif';ctx.strokeText('YOU ARE HERE',tx,y+19);ctx.fillText('YOU ARE HERE',tx,y+19);}
  });
 };
 paint();if(typeof ResizeObserver!=='undefined'){const watcher=new ResizeObserver(()=>{if(c.isConnected)paint();else watcher.disconnect();});watcher.observe(c);}
}
function lodge(){
 page('route');
 const plate=tag(view,'div','plate');tripMap(plate);
 const text=tag(plate,'div','caption');tag(text,'div','eyebrow','WAY-07   /   Guided forest   ·   100 km');
 tag(text,'h1','','Canopy Trails');
 tag(text,'p','',book.at===1?'Follow the guide through Walking Root Crossing. Reach the east ridge and check in at Crownrest.':'The bridge crew is setting up its reels. Try a work order here or inspect the way back to Willowmere.');
 if(book.at===2)btn(view,'Play Bridge Crew  →',()=>openBoard(2,0),'mainAction');
 const strip=tag(view,'div','row');
 for(const v of ['spring','wet'])btn(strip,v==='spring'?'Spring · 6 days':'Wet detour · 8 days',()=>{weather=v;lodge();},'',v===weather);
 const go=btn(view,'Cross to '+areas[3-book.at]+'  →',()=>travel(go),'mainAction');
 const hint=tag(view,'div','band');tag(hint,'b','','Guide’s note');
 tag(hint,'p','','Inspect the south span. Steer toward gold seals and hold Brace as the wind rises. Release when the air clears. Confirm your arrival on the far side.');
 tag(hint,'small','','Touch controls   /   Arrow keys + Space');
}
async function travel(button){
 if(button.disabled||clean)return;
 button.disabled=true;notice('Preparing the trail…');
 const n=++seq,dir=book.at===1?'out':'back',condition=weather,day=book.days;
 function leave(msg){
  if(seq!==n)return;
  seq++;const stop=clean;clean=null;
  try{stop?.();}finally{game.replaceChildren();game.hidden=true;home.hidden=false;lodge();notice(msg||'You stayed at '+areas[book.at]+'. No days spent.');}
 }
 try{
  component??=await loadCourse();
  if(n!==seq||section!=='route'||!button.isConnected||document.hidden){leave();return;}
  game.hidden=false;home.hidden=true;
  const stop=component.mountCrossing(game,day,calm.checked,()=>leave(),msg=>leave(msg),{
   direction:dir,condition,onFinish:r=>{
    if(n!==seq||document.hidden||r.direction!==dir||r.condition!==condition||r.day!==day||r.span!=='south')return;
    const record=book.at+'-'+condition;
    book.records[record]=Math.min(book.records[record]||Infinity,r.elapsed);
    book.at=3-book.at;book.days+=condition==='wet'?8:6;book.visits++;book.seals+=r.seals;save();
    leave('Arrived at '+areas[book.at]+'  ·  '+r.seals+'/8 seals  ·  '+r.elapsed.toFixed(1)+' seconds  ·  '+r.retries+' retries.');
   }
  });
  if(seq===n)clean=stop;else stop();
 }catch(e){leave('The 3D route needs a browser with WebGL 2. Field games also work without 3D.');console.error(e);}
}
function list(){
 page('arcade');tag(view,'div','eyebrow','12 boards  /  Free play');tag(view,'h1','','Field games');
 tag(view,'p','','Pick any board. Free play leaves the journey and calendar unchanged.');
 for(const [g,name] of groupsTitle.entries()){
  const panel=tag(view,'div','band');tag(panel,'div','eyebrow',areas[g]);tag(panel,'h2','',name);
  const choices=tag(panel,'div','list');
  listAt(g).forEach((b,i)=>{
   const best=book.best[g+'-'+i],button=btn(choices,(best?'✓  ':'')+(i+1)+'. '+(b.name||b.title),()=>openBoard(g,i));
   tag(button,'span','tiny','Target '+b.par+' moves'+(best?'   ·   Best '+best:''));
  });
 }
}
function openBoard(g,i){
 const b=listAt(g)[i];activeBoard={g,i,b,stack:[],state:g===2?startCrew(i):beginTrial(b)};board();
}
function board(){
 const {g,i,b,stack,state:t}=activeBoard,crew=g===2,stone=g===0,k=g+'-'+i;
 const moves=crew?t.current.moves:stack.length,won=crew?match(b,t.current.amounts):t.won;
 const prior=book.best[k];
 if(won&&(!prior||moves<prior)){book.best[k]=moves;save();}
 view.replaceChildren();notice('');$('days').textContent='DAY '+book.days+'   ·   '+Object.keys(book.best).length+'/12';
 const row=tag(view,'div','flex');tag(row,'div','eyebrow',groupsTitle[g]+'   /   '+(i+1));btn(row,'All boards',list);
 tag(view,'h2','',b.name||b.title);
 const instructions=crew?b.order+' Tap a loaded reel, then a destination. The rope moves until one is empty or the other is full.'+(b.beside?' Adjacent reels only.':''):stone?'Move the dot one stone at a time. Stones crumble behind you. Gather the diamonds, then reach the flag.':'Light every lantern. A tap switches that lantern and its four nearest neighbours.';
 tag(view,'p','',instructions);
 const metrics=tag(view,'div','flex');tag(metrics,'b',won?'won':'',won?'Complete in '+moves+' moves':'Moves  '+moves);tag(metrics,'span','','Target '+b.par+(book.best[k]?'   ·   Best '+book.best[k]:''));
 if(crew){
  const reels=tag(view,'div','reels');
  b.sizes.forEach((size,j)=>{
   const amount=t.current.amounts[j],reel=btn(reels,letter(j),()=>{activeBoard.state=crewAction(t,{kind:'reel',slot:j});board();},amount===b.goal[j]?'correct':'',t.selected===j);
   reel.disabled=won;reel.setAttribute('aria-label','Reel '+letter(j)+', '+amount+' of '+size+', target '+b.goal[j]);
   const shaft=tag(reel,'div','spindle');
   for(let n=0;n<amount;n++)tag(shaft,'div','coil');
   tag(reel,'span','',amount+' / '+size);tag(reel,'span','tiny','Goal '+b.goal[j]);
  });
  const cue=won?b.signed:t.hint?'Move '+letter(t.hint[0])+' → '+letter(t.hint[1]):t.selected===null?'Select a reel to begin.':'Move from '+letter(t.selected)+' to '+b.sizes.map((_,j)=>lineCount(b,t.current.amounts,t.selected,j)>0?letter(j):'').filter(Boolean).join(' or ');
  tag(view,'p',won?'won':'',cue);
 }else{
  const grid=tag(view,'div','grid');let available=0;
  for(let j=0;j<25;j++){
   const v=t.cells[j],next=playTrial(t,j),open=next!==t;
   if(open)available++;
   const txt=stone?({S:'●',F:'⚑','*':'◆','.':'·',x:'⋯','#':'▲'})[v]:v==='#'?'▲':v==='*'?'✦':'○';
   const color=v==='#'||v==='x'?'dark':stone?(v==='*'?'gem':'trail'):v==='*'?'glow':'';
   const tile=btn(grid,txt,()=>{if(!open)return;stack.push(t);activeBoard.state=next;board();},color+(open&&stone?' path':''));
   tile.disabled=!open;
   tile.setAttribute('aria-label','Row '+(Math.floor(j/5)+1)+' column '+(j%5+1)+', '+(stone?({S:'player',F:'finish','*':'diamond','.':'stone',x:'fallen','#':'rock'})[v]:v==='*'?'lit lantern':v==='#'?'tree':'unlit lantern'));
  }
  if(!available&&!won)notice('No steps left. Undo a move to find another way.');
 }
 const actions=tag(view,'div','row');
 btn(actions,'Undo',()=>{if(crew)activeBoard.state=crewAction(t,{kind:'undo'});else if(stack.length)activeBoard.state=stack.pop();board();}).disabled=!moves;
 if(crew&&!won)btn(actions,'Hint',()=>{activeBoard.state=crewAction(t,{kind:'hint'});board();});
 btn(actions,'Restart',()=>openBoard(g,i));
 if(won)btn(view,i+1<listAt(g).length?'Next board  →':'Choose another game',()=>i+1<listAt(g).length?openBoard(g,i+1):list(),'mainAction');
}
function journal(){
 page('journal');tag(view,'div','eyebrow','Trail record');tag(view,'h1','','Your journal');
 const box=tag(view,'div','band');tag(box,'h2','',areas[book.at]);
 tag(box,'p','',book.visits+' trips   ·   '+book.seals+' seals   ·   '+Object.keys(book.best).length+' boards complete');
 for(const from of [1,2])for(const condition of ['spring','wet']){
  const best=book.records[from+'-'+condition];const r=tag(box,'div','flex');
  tag(r,'span','','To '+areas[3-from]+'   ·   '+condition);tag(r,'b','',best?best.toFixed(1)+' s':'—');
 }
 tag(view,'p','',durable?'Progress is stored in this browser for this file. This playtest has its own save, separate from the Android app.':'This browser is not saving between sessions. Play remains available while the file is open.');
 btn(view,'Return to the trail',lodge,'mainAction');
}
$('route').onclick=lodge;$('arcade').onclick=list;$('journal').onclick=journal;
save();lodge();
