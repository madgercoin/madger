/* Renderer fixtures, separate from the ordinary-input app acceptance test. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),os=require('node:os'),ts=require('typescript');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),dist=path.join(root,'dist'),out=path.join(root,'expedition-evidence','overgrown-routes');fs.mkdirSync(out,{recursive:true});
const worldPresets=JSON.parse(fs.readFileSync(path.join(root,'public','blackroot','world-presets.json'),'utf8'));
const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'overgrown-render-'));
for(const name of ['companions','core','canal-road-course','transit-boards'])fs.writeFileSync(path.join(temporary,name+'.js'),ts.transpileModule(fs.readFileSync(path.join(root,'src/game/expedition',name+'.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const G=require(path.join(temporary,'core.js'));
const types={'.mjs':'application/javascript','.js':'application/javascript','.html':'text/html','.jpg':'image/jpeg','.png':'image/png','.gltf':'model/gltf+json'};
const server=http.createServer((req,res)=>{
 if(req.url==='/fixture'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<body style="margin:0;background:#101d1d"><canvas width="430" height="920" style="display:block;width:430px;height:920px"></canvas><script type="module">import "/blackroot/renderer.mjs";window.rendererLoaded=true;</script>');return;}
 const file=path.resolve(dist,'.'+decodeURIComponent(req.url.split('?')[0]));if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||(process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined)});
 const page=await browser.newPage({viewport:{width:430,height:920}}),errors=[],failed=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('/favicon.ico'))failed.push(r.url())});
 try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/fixture');await page.waitForFunction(()=>window.rendererLoaded);
  await page.evaluate(async()=>{window.fixtureScene=await window.madgerOvergrownScene(document.querySelector('canvas').getContext('webgl2'));});
  const fixtures=[];
  for(const major of G.MAJOR_FORKS){
   const s=G.freshOvergrownExpedition(19,'render-'+major.id);s.mode='fork';s.distance=140;s.forkStage=1;G.chooseFork(s,major.id,[]);s.distance=230;s.mode='paused';fixtures.push(structuredClone(s));
   for(const sub of G.SUB_FORKS[major.id]){const child=structuredClone(s);child.route='main';child.mode='fork';child.distance=455;child.forkStage=2;child.keys=1;G.chooseFork(child,sub.id,[]);child.distance=680;child.mode='paused';fixtures.push(child);}
  }
  for(const meta of G.CHAMBERS){
   const s=G.freshOvergrownExpedition(19,'interior-'+meta.id);
   const major=meta.route==='root-arch'?'rootway':meta.route==='gearworks'?'ridge':'deep';
   Object.assign(s,{mode:'running',forkStage:2,majorPath:major,subPath:meta.route,route:meta.route,routeStart:455,routeEnd:900,routeSide:G.SUB_FORKS[major].find(o=>o.id===meta.route).side,distance:meta.d-.7,x:meta.lane*G.LANE_WIDTH,lane:meta.lane});
   if(meta.action==='burrow')G.burrow(s,[]);else{
    // The chamber now requires actual recent jump input, not injected altitude.
    s.distance=meta.d-3.5;G.jump(s,[]);
    for(let i=0;i<60&&s.distance<meta.d-.7;i++)G.fixedStep(s,[],[]);
    assert(G.actionSatisfied(s,'jump'),'Fixture must earn the jump approach');
   }
   const course=G.buildOvergrownCourse(s.seed);for(let i=0;i<8&&s.mode==='running';i++)G.fixedStep(s,course,[]);
   assert.equal(s.mode,'chamber');fixtures.push(s);
  }
  // The current branch graph covers twelve routes. Include the launch approach
  // and two grandfathered shortcuts so ALL persistent route IDs get a live PBR
  // render check; do not edit the course graph or any save schema.
  for(const route of ['main','hollow','grotto']){
   const s=G.freshOvergrownExpedition(19,'render-'+route);
   Object.assign(s,{route,mode:'paused',distance:route==='main'?86:680,
     routeStart:route==='main'?0:455,routeEnd:900,routeSide:0,
     majorPath:route==='main'?null:'deep',subPath:route==='main'?null:route});
   fixtures.push(s);
  }
  const covered=new Set(fixtures.filter(s=>s.mode!=='chamber').map(s=>s.route));
  assert.deepEqual([...covered].sort(),Object.keys(worldPresets.routes).sort(),
   'Every authored and legacy saved route must have its own rendered fixture');
  assert.equal(fixtures.length,covered.size+G.CHAMBERS.length,
   'No route may silently replace a secret chamber or duplicate another test');
  const results=[],fixtureFailures=[];
  for(const run of fixtures){
   // Fork commitment preserves entrance world position. A distant checkpoint
   // must start on its lane, not carry an unsimulated entrance offset into a bank.
   if(run.mode!=='chamber')Object.assign(run,{x:0,y:0,vx:0,vy:0,lane:0,groundHeight:0,slide:0,slideAge:0});
   const fixtureName=run.chamber||run.route;
   try{
   const data=await page.evaluate(async({run,course})=>{
    window.fixtureScene.setCourse(course);window.fixtureScene.draw(run,12,false);
    await new Promise(requestAnimationFrame);window.fixtureScene.draw(run,12.016,false);
    const gl=document.querySelector('canvas').getContext('webgl2');
    const canvas=document.querySelector('canvas'),viewport=canvas.getBoundingClientRect();
    const display={width:viewport.width,height:viewport.height,bufferWidth:gl.drawingBufferWidth,bufferHeight:gl.drawingBufferHeight};
    const material=window.fixtureScene.renderer.terrain.material;
    const terrainPbr=Boolean(material.isMeshStandardMaterial&&material.map&&material.normalMap&&material.roughnessMap);
    let corridor=null;
    if(run.mode!=='chamber'){
      const T=await import('/blackroot/vendor/build/three.module.js');
      const renderer=window.fixtureScene.renderer,hero=window.madgerHeroDiagnostics.position;
      const candidates=[['ground-terrain',renderer.terrain],['distant-banks',renderer.backdrop.hills],
        ['cavern-vault',renderer.cavernVault.mesh],...renderer.scanBatches.map(b=>['scan:'+b.id,b.mesh])];
      const labels=new Map(candidates.map(([label,mesh])=>[mesh,label]));
      const terrain=candidates.map(([,mesh])=>mesh).filter(m=>m?.visible&&(!m.isInstancedMesh||m.count>0));
      const hits=[],rays=[];
      for(const [dx,dy]of [[0,.65],[-.3,1.5],[.3,1.5]]){
        const target=new T.Vector3(hero[0]+dx,hero[1]+dy,hero[2]);
        const direction=target.clone().sub(renderer.camera.position),distance=direction.length();
        const ray=new T.Raycaster(renderer.camera.position,direction.normalize(),.05,distance-.1);
        const hit=ray.intersectObjects(terrain,false)[0];
        const obstruction=hit?{name:labels.get(hit.object),objectName:hit.object.name,uuid:hit.object.uuid,
          type:hit.object.type,instanceId:hit.instanceId??null,faceIndex:hit.faceIndex,
          distance:hit.distance,point:hit.point.toArray()}:null;
        hits.push(obstruction);rays.push({target:target.toArray(),distance,hit:obstruction});
      }
      corridor={clear:hits.filter(x=>x===null).length,camera:renderer.camera.position.toArray(),hero,rays,hits};
    }
    return {corridor,route:run.chamber||run.route,stats:window.fixtureScene.stats,hero:window.madgerHeroDiagnostics,terrainPbr,display,glError:gl.getError()};
   },{run,course:G.buildOvergrownCourse(run.seed)});
   console.log('MADGER_HERO_FIXTURE',JSON.stringify({route:data.route,instances:data.stats.instances,meshCount:data.stats.madgerMeshCount,heroTriangles:data.stats.madgerTriangles,renderedTriangles:data.stats.triangles,drawCalls:data.stats.drawCalls,rig:data.stats.madgerRig,glError:data.glError}));
   // Preserve evidence before ANY route assertion, including failed corridors.
   await page.screenshot({path:path.join(out,fixtureName+'.png')});
   results.push(data);
   fs.writeFileSync(path.join(out,'renderer-routes-partial.json'),JSON.stringify({results,fixtureFailures},null,2));
   try{
   assert.equal(data.glError,0,run.route);assert(data.stats.assetsReady);
   if(data.corridor)assert.equal(data.corridor.clear,3,'Terrain/scenery occludes the hero on '+run.route+': '+JSON.stringify(data.corridor));
   assert.equal(data.display.width,430,'Route screenshot must occupy full 430px mobile width');
   assert.equal(data.display.height,920,'Route screenshot must occupy full 920px mobile height');
   assert(data.display.bufferWidth>=200&&data.display.bufferHeight>=420,
     'Canvas backing pixels must not shrink over repeated frames: '+run.route);
   assert(data.stats.triangles>10000&&data.stats.drawCalls>10,'No playable 3D scenery: '+run.route);
   // The grandfathered shortcuts contain scenery but deliberately have no
   // modern course-prop batches. Their PBR geometry is checked separately.
   if(!['hollow','grotto'].includes(run.route))assert(data.stats.instances>30,'Missing authored running props: '+run.route);
   assert.equal(data.terrainPbr,true,'Terrain missing diffuse, normal or roughness PBR channels: '+run.route);
   assert.equal(data.stats.madgerRig,'authored-3d','Legacy generic character appeared');
   assert(data.stats.madgerTriangles>=20000&&data.stats.madgerTriangles<=55000,'Authored hero geometry missing or outside its mobile budget');
   assert(data.hero?.renderMeshCount>=15&&data.hero?.renderMeshCount<=30,'Batched articulated hero was not rendered');
   assert(data.hero?.faceTechnique==='modeled-3d'&&data.hero?.faceProjection===false&&data.hero?.continuousSpineBlaze&&data.hero?.patternedTail,'Required MADGER identity marks missing');
   if(run.mode==='chamber'){
     assert.equal(data.stats.cavernVaultTriangles,0,'Cavern ceiling obstructed a secret room');
     assert.equal(data.stats.cavernFormationInstances,0,'Geological objects intruded into secret room');
   }else if(worldPresets.routes[run.route][0]==='cavern'){
     assert(data.stats.cavernVaultTriangles>4000,'Playable underground vault not rendered');
     assert(data.stats.cavernFormationInstances>=12,'Cave lacks PBR geological detail: '+run.route);
     assert(data.stats.cavernFormationTriangles<=17000,'Cave exceeds mobile geological mesh budget: '+run.route);
     if(['crystal-vein','ancient-vault','grotto'].includes(run.route))
       assert(data.stats.cavernMineralInstances>0,'Distinct mineral formation missing: '+run.route);
   }else{
     assert.equal(data.stats.cavernFormationInstances,0,'Underground formations leaked outdoors');
   }
   if(run.mode!=='chamber'&&worldPresets.routes[run.route][0]==='ruins')
     assert(data.stats.ruinRubbleStones>=4,'PBR collapsed masonry is missing on '+run.route);
   else assert.equal(data.stats.ruinRubbleStones,0,'Surface rubble intruded into another biome');
   assert.equal(data.stats.route,run.route,'Live renderer route differs from selected route');
   assert.equal(data.stats.biome,worldPresets.routes[run.route][0],'Wrong environment biome: '+run.route);
   assert.equal(data.stats.terrainProfileLoaded,true,'Authored terrain profile was not loaded: '+run.route);
   assert.equal(data.stats.terrainMaterial,data.stats.biome,'PBR ground texture does not match biome');
   if(run.mode!=='chamber')assert.equal(data.stats.atmosphereProfileLoaded,true,'No route-specific lighting profile: '+run.route);
   assert.equal(data.stats.sunbeamPrimitives,0,'Unrealistic solid light cone returned: '+run.route);
    // Only outdoor scenes stream the new layered PBR backdrop. Indoor
    // chamber/underground routes must never render the sky or distant banks.
    const outdoor=run.mode!=='chamber'&&['forest','ruins'].includes(data.stats.biome);
    assert.equal(data.stats.skyVisible,outdoor,'Sky leaked into wrong biome: '+run.route);
    if(outdoor)assert(data.stats.backgroundLandforms>=4&&data.stats.backgroundLandforms<=20,
      'Seamless PBR far banks absent or over budget: '+run.route);
    else assert.equal(data.stats.backgroundLandforms,0,'Distant hills leaked into underground: '+run.route);
   }catch(error){fixtureFailures.push({route:fixtureName,error:error.message,corridor:data.corridor});}
   }catch(error){
     fixtureFailures.push({route:fixtureName,error:error.stack||String(error)});
     await page.screenshot({path:path.join(out,fixtureName+'-failed.png')}).catch(()=>{});
   }
   fs.writeFileSync(path.join(out,'renderer-routes-partial.json'),JSON.stringify({results,fixtureFailures},null,2));
  }
  // Prove that the existing mobile fallback actually reduces rendered geometry,
  // not merely canvas resolution. This is a browser LOD comparison, not phone FPS.
  // Compile and draw the actual active shield in both upright and burrowing
  // poses. A no-shield fixture cannot catch effect-specific GLSL failures.
  const shieldChecks=[];
  for(const burrowing of [false,true]){
   const run=G.freshOvergrownExpedition(19,'shield-visual');
   Object.assign(run,{mode:'paused',distance:98,time:9,shields:1,slide:burrowing?.4:0,slideAge:burrowing?.4:0});
   const check=await page.evaluate(({run,course})=>{
    const scene=window.fixtureScene;scene.setCourse(course);scene.draw(run,20,true);
    const batch=scene.renderer.batches.get('shield:shield');
    const gl=document.querySelector('canvas').getContext('webgl2');
    return {glError:gl.getError(),count:batch?.count,transparent:batch?.mesh.material.transparent,depthWrite:batch?.mesh.material.depthWrite};
   },{run,course:G.buildOvergrownCourse(run.seed)});
   assert.equal(check.glError,0);assert.equal(check.count,1);assert.equal(check.transparent,true);assert.equal(check.depthWrite,false);
   assert.deepEqual(errors,[],'Active shield shader must compile without errors');
   const name=burrowing?'shield-burrowing':'shield-upright';
   await page.screenshot({path:path.join(out,name+'.png')});shieldChecks.push({name,...check});
  }
  const lod=await page.evaluate(({run,course})=>{
    const scene=window.fixtureScene,renderer=scene.renderer;
    scene.setCourse(course);
    const original={budget:renderer.budget,quality:renderer.quality,sceneryQuality:renderer.sceneryQuality};
    renderer.budget={scenery:2,scale:1,fastFrames:0};
    renderer.quality=1;renderer.sceneryQuality=1;
    scene.draw(run,20,false);const full=renderer.stats.triangles;
    // Pixel scale and scenery density are intentionally independent. Feed
    // controlled slow-frame samples through the real renderer adaptation path,
    // rather than assigning the obsolete resolution-only quality shortcut.
    // Freeze the visual clock and course position to isolate geometry budget.
    const adapting={...run,mode:'running'};
    for(let i=0;i<2;i++){
      renderer.renderedFrames=Math.max(4,renderer.renderedFrames);
      renderer.frameSamples=[70,70,70];renderer.previousFrame=performance.now();renderer.previousFrameMode='running';
      scene.draw(adapting,20,false);
    }
    const reduced=renderer.stats.triangles;
    const sceneryBudget=renderer.budget.scenery,resolutionScale=renderer.quality;
    Object.assign(renderer,original);renderer.frameSamples=[];
    return {full,reduced,sceneryBudget,resolutionScale};
  },{run:fixtures[0],course:G.buildOvergrownCourse(fixtures[0].seed)});
  assert.equal(lod.sceneryBudget,0,'Sustained slow frames must reduce distant scenery first');
  assert.equal(lod.resolutionScale,1,'Initial scenery fallback must preserve pixel clarity');
  assert(lod.full>0&&lod.reduced<lod.full*.95,'Adaptive 3D detail did not lower geometry: '+JSON.stringify(lod));
  // Exercise real 3D foliage instance transforms at two visual times. Route,
  // collision and checkpoint state are never changed by the renderer.
  const foliageMotion=await page.evaluate(({run,course})=>{
    const scene=window.fixtureScene,copy=structuredClone(run);
    copy.mode='paused';copy.time=1;scene.setCourse(course);
    scene.draw(copy,31,false);
    const grass=scene.renderer.scanBatches.find(item=>item.id==='grass_medium_02')?.mesh;
    if(!grass?.count)return {count:0,changed:false};
    const before=Array.from(grass.instanceMatrix.array.slice(0,16));
    copy.time=3;scene.draw(copy,33,false);
    const after=Array.from(grass.instanceMatrix.array.slice(0,16));
    return {count:grass.count,changed:before.some((v,i)=>v!==after[i])};
  },{run:fixtures[0],course:G.buildOvergrownCourse(fixtures[0].seed)});
  assert(foliageMotion.count>0&&foliageMotion.changed,
    'PBR instanced understory must animate subtly without new geometry');
  const timing=await page.evaluate(async()=>{const s=window.fixtureScene,r=s.renderer.run,gaps=[];r.mode='paused';r.chamber=undefined;r.route='ancient-vault';r.routeSide=1;r.distance=680;let previous=performance.now();for(let i=0;i<55;i++){await new Promise(requestAnimationFrame);const now=performance.now();if(i>4)gaps.push(now-previous);previous=now;r.distance+=.16;s.draw(r,15+i/60,false);}const sorted=gaps.sort((a,b)=>a-b);return {mean:gaps.reduce((a,b)=>a+b,0)/gaps.length,p95:sorted[Math.floor(sorted.length*.95)],triangles:s.stats.triangles,drawCalls:s.stats.drawCalls};});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  const report={date:new Date().toISOString(),scope:'Actual exported renderer with deterministic route fixtures, separate from real-control gameplay tests',results,timing,lod,foliageMotion,shieldChecks,errors,failed,fixtureFailures};
  fs.writeFileSync(path.join(out,'renderer-routes.json'),JSON.stringify(report,null,2));assert.deepEqual(fixtureFailures,[],'Route visual checks failed; all screenshots and renderer-routes.json preserved');console.log('ALL_ROUTES_RENDER_PASS',JSON.stringify({routes:results.length,timing,lod,foliageMotion}));
 }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));fs.rmSync(temporary,{recursive:true,force:true});}
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;});
