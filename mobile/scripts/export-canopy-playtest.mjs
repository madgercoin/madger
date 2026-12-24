// Build the pocket edition from the live 3D modules and the same board logic as Expo.
// Node 22.13 or newer. No external assets, no login and no shared profile.
import {stripTypeScriptTypes} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const script=name=>read('../src/game/expedition/'+name);
function source(file,begin,end){
 const code=script(file),lo=code.indexOf(begin),hi=end?code.indexOf(end,lo):code.length;
 if(lo<0||hi<=lo)throw Error('Missing offline source in '+file);
 return stripTypeScriptTypes(code.slice(lo,hi).replace(/^export /gm,''));
}
const render=source('atlas-relief.ts','type Ink =','// A physical map tack');
const crew=source('crownrest.tsx','type Job =','const gold=');
const trials=source('field-trials.tsx',"type Site=","const pale=");
const engine=['vendor/build/three.core.js','vendor/build/three.module.js','vendor/examples/jsm/utils/BufferGeometryUtils.js',
 'locomotion.mjs','madger-hero.mjs','root-ravine.mjs','guided-crossing.mjs'].map(name=>[name,read('../public/blackroot/'+name)]);
const lib=read('export-crossing-practice.mjs');
const loader=lib.slice(lib.indexOf('async function loadCourse()'),lib.indexOf('function leave()')).replaceAll('\\\\','\\');
if(!loader.includes('await import('))throw Error('Missing module loader');
const ui=read('canopy/play.js');
const program=[render,crew,trials,loader,ui].join('\n');
new Function(program); // reject syntax drift before distributing the file
const html=read('canopy/index.html').replace('/*SKIN*/',()=>read('canopy/skin.css'))
 .replace('<!--LICENCE-->',()=>'<!-- Three.js and BufferGeometryUtils\n'+read('../public/blackroot/vendor/LICENSE')+'\n-->')
 .replace('/*DATA*/',()=>JSON.stringify(engine).replaceAll('<','\\u003c'))
 .replace('/*PROGRAM*/',()=>program.replaceAll('</script','<\\/script'));
writeFileSync(resolve(process.argv[2]||'MADGER-Canopy-Trails.html'),html);
