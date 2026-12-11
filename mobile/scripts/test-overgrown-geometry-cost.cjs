'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const source=fs.readFileSync(require('node:path').join(__dirname,'../src/game/expedition/core.ts'),'utf8');
const ast=ts.createSourceFile('core.ts',source,ts.ScriptTarget.Latest,true);
const names=['LANE_WIDTH','clamp','smooth','MAJOR_FORKS','SUB_FORKS','OVERGROWN_ROUTES','PATH_GEOMETRY','overgrownPathOffset','overgrownPathWidth','overgrownPathHeight'];
const declarations=ast.statements.filter(n=>names.includes(n.name?.text)||n.declarationList?.declarations.some(d=>names.includes(d.name?.text)));
const exportsObject={},context=vm.createContext({exports:exportsObject});
vm.runInContext(`var scans=0;for(const name of ['flat','find','includes']){const original=Array.prototype[name];Array.prototype[name]=function(...args){scans++;return original.apply(this,args);}}const originalValues=Object.values;Object.values=function(...args){scans++;return originalValues.apply(this,args);};`,context);
vm.runInContext(ts.transpileModule(declarations.map(n=>n.getText(ast)).join('\n'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,context);
const {LANE_WIDTH,smooth,MAJOR_FORKS,SUB_FORKS,OVERGROWN_ROUTES,overgrownPathOffset,overgrownPathWidth,overgrownPathHeight}=exportsObject;
function reference(route,d){
 const option=[...MAJOR_FORKS,...Object.values(SUB_FORKS).flat()].find(o=>o.id===route);
 const major=['rootway','ridge','deep'].includes(route),start=major?140:455,end=major?450:900;
 const upper=['ridge','root-arch','watchtower','crystal-vein'].includes(route),lower=['rootway','mosswalk','causeway','mudslide'].includes(route),tunnel=['deep','log-crossing','gearworks','ancient-vault'].includes(route);
 const entry=smooth((d-start)/24);
 const offset=option?option.side*(LANE_WIDTH+(8.5-LANE_WIDTH)*entry)*smooth((end-d)/24):0;
 const width=!OVERGROWN_ROUTES.includes(route)?1:lower?1.5-.5*entry:1/3+2/3*entry;
 const height=d<start||d>=end||(!upper&&!lower&&!tunnel)?0:(upper?.65+1.25*entry:lower?-.30-.55*entry:-.45*entry)*smooth((end-d)/28);
 return [offset,width,height];
}
const actual=(route,d)=>[overgrownPathOffset(route,d),overgrownPathWidth(route,d),overgrownPathHeight(route,d)];
const routes=['main','hollow','grotto',...OVERGROWN_ROUTES,'unknown','__proto__'];
test('every canonical fork retains exact world geometry across the full course and boundaries',()=>{
 let count=0;
 for(const route of routes){
  for(let d=-20;d<=1100;d+=.125){assert.deepEqual(actual(route,d),reference(route,d));count++;}
  for(const edge of [140,164,422,426,450,455,479,872,876,900])for(const epsilon of [-1e-9,0,1e-9]){assert.deepEqual(actual(route,edge+epsilon),reference(route,edge+epsilon));count++;}
  for(const d of [NaN,Infinity,-Infinity])assert.deepEqual(actual(route,d),reference(route,d));
 }
 assert(count>150000);console.log(`${count} exact route/distance geometry cases`);
});
test('repeated terrain and physics samples do not enumerate or scan fork arrays',()=>{
 vm.runInContext('scans=0',context);
 let count=0;
 for(const route of routes)for(let d=0;d<1080;d+=.5){actual(route,d);count++;}
 const scans=vm.runInContext('scans',context);
 console.log(`${count} sample triples, ${scans} array scans/enumerations`);
 assert.equal(scans,0);
});
