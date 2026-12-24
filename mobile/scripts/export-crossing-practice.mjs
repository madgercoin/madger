// Produce a network-free single-file playtest of the in-game exercise. No
// world-map receipts, player accounts or storage can enter this harness.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const root=new URL('../public/blackroot/',import.meta.url);
const load=p=>readFileSync(new URL(p,root),'utf8');
const modules=['vendor/build/three.core.js','vendor/build/three.module.js','vendor/examples/jsm/utils/BufferGeometryUtils.js',
 'locomotion.mjs','madger-hero.mjs','root-ravine.mjs','guided-crossing.mjs'].map(path=>[path,load(path)]);
const target=resolve(process.argv[2]||'MADGER-Walking-Root-Crossing.html');
const data=JSON.stringify(modules).replaceAll('<','\\u003c');
writeFileSync(target,`<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Madger · Walking Root Crossing</title>
<style>
*{box-sizing:border-box}body{background:#0d2824;color:#fff2d3;font:16px/1.45 system-ui;margin:0}
main,#menu{position:fixed;inset:0}#menu{overflow:auto;display:grid;align-items:center;background:radial-gradient(ellipse at 70% 0%,#457669,#102f27 60%,#0b1f20);padding:26px}
section{margin:auto;max-width:430px;border-block:1px solid #eac37266;padding-block:28px}
h1{font:700 clamp(38px,7vw,58px)/1.05 Georgia,serif;margin:14px 0 24px}
small{font-weight:800;letter-spacing:.18em;color:#ffda89}p{color:#d4eadf}
button{cursor:pointer}#go{padding:16px;width:100%;font:800 17px system-ui;color:#15342c;border:1px solid #ffe6b3;border-bottom:4px solid #9c733e;border-radius:14px;background:linear-gradient(#ffe9aa,#e9b154)}
label{display:flex;align-items:center;gap:8px;margin:15px 0}input{width:20px;height:20px;accent-color:#ffdc8f}
[hidden]{display:none!important}
</style></head>
<body><main id="game" hidden></main><div id="menu">
<section><small>MADGER &nbsp; / &nbsp; WILLOWMERE</small><h1>Walking Root<br>Crossing</h1>
<p>Guide Madger across the ravine. Read the guide’s briefing, steer toward eight gold seals and brace through the gusts.</p>
<p>Hold Left or Right to steer. On a keyboard, use the arrow keys and hold Space to brace.</p>
<label><input type="checkbox" id="calm"> Reduced motion</label>
<button id="go">Start 3D practice</button>
<p id="notice" role="status">Offline playtest · No save or account required</p>
<noscript>Open the downloaded file in a browser with JavaScript and WebGL 2 enabled.</noscript>
</section></div>
<!-- Three.js and BufferGeometryUtils
${load('vendor/LICENSE')}
-->
<script type="application/json" id="code">${data}</script>
<script>
const go=document.getElementById('go'),calm=document.getElementById('calm'),menu=document.getElementById('menu'),notice=document.getElementById('notice'),game=document.getElementById('game');
calm.checked=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let module,cleanup;
async function loadCourse(){
 const urls=new Map(),root='https://module.invalid/';
 try{
  for(const [name,body] of JSON.parse(document.getElementById('code').textContent)){
   const compiled=body.replace(/(from\\s+['"])(\\.{1,2}\\/[^'"]+)(['"])/g,(_,pre,spec,post)=>{
    const dependency=new URL(spec,root+name).href;
    if(!urls.has(dependency))throw Error('Module missing '+dependency);
    return pre+urls.get(dependency)+post;
   });
   urls.set(root+name,URL.createObjectURL(new Blob([compiled],{type:'text/javascript'})));
  }
  return await import(urls.get(root+'guided-crossing.mjs'));
 }finally{for(const address of urls.values())URL.revokeObjectURL(address);}
}
function leave(){
 cleanup?.();cleanup=null;game.hidden=true;menu.hidden=false;go.disabled=false;
 notice.textContent='Practice ended. You can try again at any time.';go.focus();
}
go.onclick=async()=>{
 if(go.disabled)return;go.disabled=true;notice.textContent='Preparing the canopy…';
 try{
  module??=await loadCourse();menu.hidden=true;game.hidden=false;
  cleanup=module.mountCrossing(game,0,calm.checked,leave,message=>{leave();notice.textContent=message;});
 }catch(e){leave();notice.textContent='Could not start 3D. Open the downloaded HTML in a browser with WebGL 2 enabled.';console.error(e);}
};
</script></body></html>`);
