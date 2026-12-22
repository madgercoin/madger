'use strict';
// Fresh exported-app touch UI only. No native bridge, seeded profile or travel grant.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process');
const {chromium}=require('playwright');
const {assertRouteChoice,assertNoRouteChoice,exerciseRouteChoice}=require('./atlas-route-choice-browser.cjs');
const mobile=path.resolve(__dirname,'..'),dist=path.join(mobile,'.offline-game'),out=process.env.MADGER_ATLAS_EVIDENCE_DIR;
assert(out,'MADGER_ATLAS_EVIDENCE_DIR is required');fs.mkdirSync(out,{recursive:false});
const key='madger-expedition-3d-v1',sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const report={status:'FAIL',scope:'Fresh exported browser atlas touch interaction; not Android or full journey acceptance',checks:[],errors:[]};
const record=()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));
const types={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.woff2':'font/woff2','.wav':'audio/wav','.mp3':'audio/mpeg'};
const server=http.createServer((req,res)=>{try{
 const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
 let f=path.resolve(dist,'.'+(p==='/'?'/index.html':p));if(!f.startsWith(dist+path.sep)){res.writeHead(403);return res.end();}
 if(!path.extname(f))f+='.html';if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end();}
 res.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(res);
}catch{res.writeHead(400);res.end();}});
(async()=>{let browser,started=false;
 try{
  report.sourceRevision=cp.execFileSync('git',['rev-parse','HEAD'],{cwd:mobile,encoding:'utf8'}).trim();
  if(process.env.MADGER_EXPECTED_SOURCE_REVISION)assert.equal(report.sourceRevision,process.env.MADGER_EXPECTED_SOURCE_REVISION);
  report.verification=cp.execFileSync(process.execPath,[path.join(mobile,'scripts/prepare-offline-game.mjs'),'--verify'],{cwd:mobile,encoding:'utf8'}).trim();
  const manifest=fs.readFileSync(path.join(dist,'offline-manifest.json'));report.manifestSha256=sha(manifest);report.sourceFingerprint=JSON.parse(manifest).sourceFingerprint;
  await new Promise(r=>server.listen(0,'127.0.0.1',r));started=true;const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined)});
  report.browser={version:browser.version(),playwright:require('playwright/package.json').version};
  for(const viewport of [{width:480,height:960},{width:320,height:740}]){
   const context=await browser.newContext({viewport,deviceScaleFactor:1,isMobile:true,hasTouch:true});
   const page=await context.newPage(),result={viewport,status:'FAIL',inputs:[]};report.checks.push(result);record();
   page.setDefaultTimeout(20000);
   page.on('pageerror',e=>report.errors.push(String(e)));
   page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))report.errors.push(r.status()+' '+r.url());});
   page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text());});
   const button=name=>page.getByRole('button',{name,exact:true});
   const tap=async name=>{await button(name).scrollIntoViewIfNeeded();await button(name).tap();result.inputs.push({type:'touch',label:name});};
   const profile=()=>page.evaluate(k=>localStorage.getItem(k),key);
   const layout=async selection=>{
    const value=await button('Close world map').evaluate(close=>{
     const panel=close.parentElement?.parentElement;
     if(!panel?.querySelector('[aria-label="Select Millmere"]'))throw Error('Source-observed atlas panel is missing');
     const nodes=[panel,...panel.querySelectorAll('*')].filter(n=>{const s=getComputedStyle(n);return n.clientWidth>0&&n.getClientRects().length>0&&s.position!=='absolute'&&s.transform==='none';});
     return {documentWidth:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth,panelWidth:panel.clientWidth,panelScrollWidth:panel.scrollWidth,inspectedNodes:nodes.length,
      internalOverflow:nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>({tag:n.tagName,label:(n.getAttribute('aria-label')||n.textContent||'').slice(0,90),width:n.clientWidth,scrollWidth:n.scrollWidth}))};
    });
    result.layouts??=[];result.layouts.push({selection,...value});
    assert(value.documentWidth<=value.viewport+1&&value.panelScrollWidth<=value.panelWidth+1,'Atlas must fit the viewport and its internal panel');
    assert.deepEqual(value.internalOverflow,[],'Atlas normal-flow content must not be horizontally clipped or scrollable');
   };
   try{
    await page.goto(base+'/expedition');await button('Start expedition').waitFor({timeout:90000});
    const before=await profile();assert.equal(before,null,'A fresh context must have no seeded profile');
    await tap('Explore the world map');
    const chips=page.getByRole('button',{name:/^Select /});assert.equal(await chips.count(),15);
    result.targets=await chips.evaluateAll(nodes=>nodes.map(n=>({name:n.getAttribute('aria-label'),width:n.getBoundingClientRect().width,height:n.getBoundingClientRect().height})));
    assert(result.targets.every(t=>t.width>=44&&t.height>=44),'Location legend targets must be at least44 by44 CSS pixels');
    await tap('Select Millmere');
    await page.getByText('Route plan · Millmere',{exact:true}).waitFor();
    assert.equal(await button('Select Millmere').getAttribute('aria-pressed'),'true');
    await page.getByText('5 estimated game days · 78 km · 2 legs',{exact:true}).waitFor();
    await page.getByText('1. The Burrow → Latchford · WAY-01 · 2 planning days',{exact:true}).waitFor();
    await page.getByText('2. Latchford → Millmere · WAY-04 · 3 planning days',{exact:true}).waitFor();
    await page.getByText('Reach Millmere by river to unlock the Records House visit.',{exact:true}).waitFor();
    await page.getByText('Records House · outward river itinerary',{exact:true}).waitFor();
    await page.getByText('7 estimated game days · 140 km · 3 legs',{exact:true}).waitFor();
    await page.getByText('River leg 1. The Burrow → Latchford · WAY-01 · 2 planning days',{exact:true}).waitFor();
    await page.getByText('River leg 2. Latchford → Reedbank · WAY-02 · 3 planning days',{exact:true}).waitFor();
    await page.getByText('River leg 3. Reedbank → Millmere · WAY-03 · 2 planning days',{exact:true}).waitFor();
    assert.equal(await button('Travel to Latchford').getAttribute('aria-disabled'),'true','Planning must not bypass the East Gate');
    await page.getByText('Route plan · Millmere',{exact:true}).scrollIntoViewIfNeeded();
    await layout('Millmere');
    await tap('Show local atlas detail');
    assert.equal(await button('Show local atlas detail').getAttribute('aria-pressed'),'true');
    assert.equal(await page.getByText('Centred on Millmere',{exact:true}).count(),1);
    const selectedPin=await button('Millmere').boundingBox(),mapBounds=await page.getByTestId('atlas-schematic').boundingBox();
    assert(selectedPin&&mapBounds,'Selected location must remain visible at detail zoom');
    assert(Math.abs(selectedPin.x+selectedPin.width/2-(mapBounds.x+mapBounds.width/2))<=2,'Detail must centre the selected pin horizontally');
    assert(Math.abs(selectedPin.y+selectedPin.height/2-(mapBounds.y+mapBounds.height/2))<=2,'Detail must centre the selected pin vertically');
    await layout('Millmere local detail');
    await page.getByTestId('atlas-schematic').screenshot({path:path.join(out,'atlas-'+viewport.width+'-detail.png')});
    assert.equal(await profile(),before,'Detail zoom must not mutate progression');
    await tap('Show regional atlas');
    assert.equal(await button('Show regional atlas').getAttribute('aria-pressed'),'true');
    await layout('Regional overview restored');
    await page.getByText('Records House · outward river itinerary',{exact:true}).scrollIntoViewIfNeeded();
    await layout('Millmere river itinerary');
    await page.screenshot({path:path.join(out,'atlas-'+viewport.width+'-millmere-river.png')});
    await page.getByText('Route plan · Millmere',{exact:true}).scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(out,'atlas-'+viewport.width+'-millmere.png')});
    result.routeChoices=await exerciseRouteChoice({page,tap,profile,before,layout,capture:async label=>{
     await page.screenshot({path:path.join(out,'atlas-'+viewport.width+'-'+label+'.png')});
     await page.getByTestId('atlas-schematic').screenshot({path:path.join(out,'atlas-'+viewport.width+'-'+label+'-map.png')});
    }});
    await tap('Select Lumen Tide');
    assert.equal(await button('Select Lumen Tide').getAttribute('aria-pressed'),'true');
    assert.equal(await button('Select Millmere').getAttribute('aria-pressed'),'false');
    assert.equal(await page.getByText('Records House · outward river itinerary',{exact:true}).count(),0);
    await page.getByText('No playable route to this destination is available yet.',{exact:true}).waitFor();
    await assertNoRouteChoice(page);
    assert.equal(await button('Travel to Latchford').count(),1,'An unreachable selection must retain the current departure list');
    assert.equal(await button('Travel to Latchford').getAttribute('aria-disabled'),'true');
    await page.getByText('Route plan · Lumen Tide',{exact:true}).scrollIntoViewIfNeeded();
    await layout('Lumen Tide');
    await page.screenshot({path:path.join(out,'atlas-'+viewport.width+'-unavailable.png')});
    assert.equal(await profile(),before,'Planning changed persistent progression');
    await tap('Select Millmere');result.afterDestinationReset=await assertRouteChoice(page,'shortest');
    await tap('Follow outward river itinerary');await assertRouteChoice(page,'river');
    await tap('Close world map');await button('Start expedition').waitFor();
    await tap('Explore the world map');await tap('Select Millmere');result.afterReopen=await assertRouteChoice(page,'shortest');
    await tap('Follow outward river itinerary');await assertRouteChoice(page,'river');
    await tap('Close world map');await button('Start expedition').waitFor();
    await page.reload();await button('Start expedition').waitFor({timeout:90000});assert.equal(await profile(),before);
    await tap('Explore the world map');await tap('Select Millmere');
    assert.equal(await button('Select Millmere').getAttribute('aria-pressed'),'true');
    await page.getByText('5 estimated game days · 78 km · 2 legs',{exact:true}).waitFor();
    assert.equal(await button('Travel to Latchford').getAttribute('aria-disabled'),'true');
    await page.getByText('7 estimated game days · 140 km · 3 legs',{exact:true}).waitFor();
    result.afterReload=await assertRouteChoice(page,'shortest');
    assert.equal(await profile(),before);result.status='PASS';record();
   }finally{record();await context.close();}
  }
  assert.deepEqual(report.errors,[]);report.status='PASS';record();console.log(JSON.stringify({status:report.status,checks:report.checks.length,sourceRevision:report.sourceRevision}));
 }catch(error){report.failure=String(error.stack||error);record();console.error(report.failure);process.exitCode=1;}
 finally{await browser?.close();if(started)await new Promise(r=>server.close(r));}
})();
