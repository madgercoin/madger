// Exercise the exact single-file build without networking or a GPU. This checks
// board controls, storage and the course simulation. It is not native acceptance.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
if(!vm.SourceTextModule){
 execFileSync(process.execPath,['--experimental-vm-modules',__filename],{stdio:'inherit'});
}else{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'canopy-')),artifact=path.join(folder,'trails.html');
 let html;
 try{
  execFileSync(process.execPath,[path.join(__dirname,'export-canopy-playtest.mjs'),artifact]);
  html=fs.readFileSync(artifact,'utf8');
 }finally{fs.rmSync(folder,{recursive:true,force:true});}
 const code=html.split('<script>')[1].split('</script>')[0],embedded=html.split('id="code">')[1].split('</script>')[0];
 assert.equal(JSON.parse(embedded).length,7);
 const cache=new Map(),stash=new Map();
 function harness(denied=false){
  class Element {
   constructor(type){this.type=type;this.children=[];this.dataset={};this.isConnected=true;this.attributes={};}
   setAttribute(n,v){this.attributes[n]=v;}
   append(x){this.children.push(x);}
   replaceChildren(){this.children=[];}
   getContext(){return null;}
  }
  const els={},document={hidden:false,createElement:type=>new Element(type),getElementById:id=>els[id]??=Object.assign(new Element(id),{textContent:id==='code'?embedded:''})};
  const window={matchMedia:()=>({matches:false})},localStorage={getItem:key=>stash.get(key),setItem:(k,v)=>{if(denied)throw Error('Storage denied');stash.set(k,v);}};
  const context=vm.createContext({console,URL,Blob,AbortController,EventTarget,TextEncoder,TextDecoder,performance,document,window,localStorage});
  const link=async url=>{
   assert(url.startsWith('blob:nodedata:'),'The game must not fetch external modules');
   if(!cache.has(url))cache.set(url,new vm.SourceTextModule(await (await fetch(url)).text(),{identifier:url,context}));
   return cache.get(url);
  };
  const run=q=>vm.runInContext(q,context);
  const app=new vm.Script(code+';globalThis.startEngine=()=>loadCourse();',{importModuleDynamically:async url=>{
   const m=await link(url);await m.link(link);await m.evaluate();return m;
  }});
  app.runInContext(context);
  const find=(el,fn)=>fn(el)?el:el.children.map(c=>find(c,fn)).find(Boolean);
  const button=txt=>find(els.view,e=>e.type==='button'&&e.textContent===txt);
  return {run,els,context,button};
 }
 (async()=>{
  const {run,els,context,button}=harness();
  const engine=await context.startEngine();
  assert.equal(cache.size,7);
  for(const dir of ['out','back'])for(const condition of ['spring','wet']){
   const s=engine.startPassage(0,dir,condition);engine.inspect(s,'south');
   for(let i=0;i<6000&&s.phase!=='complete';i++)engine.stepExercise(s,{brace:s.phase==='cross'&&engine.windAt(s.clock)!=='clear'},1/60);
   assert.equal(s.phase,'complete');
  }
  els.arcade.onclick();
  for(let g=0;g<3;g++)for(let i=0;i<(g===2?6:3);i++){
   run('openBoard('+g+','+i+')');
   if(g===2){
    for(let j=0;j<18&&!run('match(activeBoard.b,activeBoard.state.current.amounts)');j++){
     button('Hint').onclick();
     const reel=run('letter(activeBoard.state.hint[1])');
     button(reel).onclick();
    }
   }else{
    const solution=g===1?[[12],[6,13,17],[1,9,10,17,23]][i]:run('('+function solve(turn){
     if(turn.won)return [];
     for(let j=0;j<25;j++){
      const next=playTrial(turn,j);if(next===turn)continue;
      const steps=solve(next);if(steps)return [j,...steps];
     }
     return null;
    }.toString()+')(activeBoard.state)');
    for(const j of solution){
     const grid=els.view.children.find(c=>c.className==='grid');
     assert.equal(grid.children[j].disabled,false);grid.children[j].onclick();
    }
   }
   assert(run('book.best["'+g+'-'+i+'"]>0'));
   button('Undo').onclick();button('Restart').onclick();button('All boards').onclick();
  }
  assert.equal(harness().run('Object.keys(book.best).length'),12);
  assert.equal(harness(true).run('durable'),false);
  els.route.onclick();
  run('component={mountCrossing(game,day,calm,close,error,options){globalThis.finish=options.onFinish;globalThis.abortTrip=close;return ()=>{};}}');
  await button('Cross to Crownrest  →').onclick();run('abortTrip()');
  assert.equal(run('book.days'),0);
  for(const dir of ['out','back']){
   if(dir==='back')button('Wet detour · 8 days').onclick();
   await button('Cross to '+(dir==='out'?'Crownrest':'Willowmere')+'  →').onclick();
   run('finish({direction:"'+dir+'",day:book.days,condition:weather,span:"south",seals:6,elapsed:50})');
  }
  assert.equal(run('book.days'),14);assert.equal(harness().run('book.at'),1);assert.equal(harness().run('book.seals'),12);
  console.log('Canopy export passed: seven offline modules, four course simulations, twelve board wins via UI callbacks, undo/restart, storage denial, cancellation and round-trip journal.');
 })().catch(e=>{console.error(e);process.exitCode=1;});
}
