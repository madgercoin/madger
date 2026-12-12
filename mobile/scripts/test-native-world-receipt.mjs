import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createNativeWorldReceipt} from '../public/blackroot/native-world-receipt.mjs';

const fixture=()=>{const logs=[];return {logs,send:createNativeWorldReceipt('MADGER_OFFLINE_RIVER_FRAME',(marker,body)=>logs.push({marker,...JSON.parse(body)}))};};
const frame=(n,active=true)=>Object.freeze({sessionId:'river-test',active,renderedFrames:n,position:Object.freeze([1,2]),input:Object.freeze([.3,.4])});
test('first actual active draw is emitted immediately and preserves distinct draw and observation times',()=>{
 const {logs,send}=fixture(),s=frame(1),before=JSON.stringify(s);
 assert.equal(send(0,10000,10040,s,false),true);
 assert.deepEqual(logs,[{marker:'MADGER_OFFLINE_RIVER_FRAME',observedAt:10040,rendered:{...s,at:10000},current:s}]);
 assert.equal(JSON.stringify(s),before);
});
test('moving and stationary receipts use existing 120ms and 500ms cadence without refreshing stale draw time',()=>{
 const {logs,send}=fixture();
 assert(send(10,10000,10001,frame(1),true));
 assert(!send(129,10119,10120,frame(2),true));
 assert(send(130,10120,10125,frame(3),true));
 assert(!send(629,10619,10620,frame(4),false));
 assert(send(630,10620,10623,frame(5),false));
 assert.deepEqual(logs.map(l=>[l.rendered.renderedFrames,l.rendered.at]),[[1,10000],[3,10120],[5,10620]]);
});
test('background, invalid clocks, replay and duplicate frame numbers cannot publish',()=>{
 const {logs,send}=fixture();
 assert(!send(0,100,100,frame(1,false),true));
 assert(!send(NaN,100,100,frame(1),true));
 assert(!send(0,101,100,frame(1),true));
 assert(!send(0,100,100,frame(0),true));
 assert(send(10,100,100,frame(2),true));
 assert(!send(600,600,600,frame(2),true));
 assert(!send(700,700,700,frame(1),true));
 assert(!send(9,800,800,frame(3),true));
 assert(send(710,900,910,frame(3),true));
 assert.equal(logs.length,2);
});
test('both new surfaces call native receipt only after completed actual render and package the helper',()=>{
 const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
 const river=source('public/blackroot/river-voyage.mjs'),mill=source('public/blackroot/millmere-visit.mjs');
 assert.match(river,/renderer\.render\(scene,river\.camera\);if\(dead\)return;\s*rendered\+\+;const renderedAt=Date\.now\(\);frameAt=performance\.now\(\);\s*observeDraw\(s,renderedAt,appliedInput\)/);
 assert.match(river,/if\(window\.MadgerNative\)nativeReceipt\(frameAt,renderedAt,Date\.now\(\)/);
 assert.match(mill,/renderer\.render\(scene,camera\);frames\+\+;const renderedAt=Date\.now\(\)/);
 assert(mill.indexOf('renderer.render(scene,camera)')<mill.indexOf('if(window.MadgerNative)nativeReceipt'));
 assert.match(source('scripts/prepare-offline-game.mjs'),/'blackroot\/native-world-receipt\.mjs'/);
 assert.match(source('src/game/expedition/river-voyage.tsx'),/runId:journey\.runId,onCheckpoint:save/);
 assert.match(river,/runId:options\.runId,revision:s\.revision,cargo:s\.cargo,contactCooldown:s\.contactCooldown,used:\[\.\.\.s\.used\]/);
});

test('a diagnostic sink failure does not interrupt a completed draw or fabricate a receipt',()=>{
 const logs=[];let attempts=0;
 const send=createNativeWorldReceipt('MADGER_OFFLINE_RIVER_FRAME',(marker,body)=>{
  if(++attempts===1)throw Error('diagnostic sink unavailable');
  logs.push({marker,...JSON.parse(body)});
 });
 assert.equal(send(10,10000,10001,frame(1),true),false);
 assert.equal(logs.length,0);
 assert.equal(send(130,10000,10130,frame(1),true),false,'never retry a previous draw');
 assert.equal(send(129,10119,10120,frame(2),true),false,'failed attempts retain the cadence');
 assert.equal(send(130,10120,10125,frame(3),true),true);
 assert.equal(attempts,2);
 assert.deepEqual(logs.map(l=>[l.rendered.renderedFrames,l.rendered.at,l.observedAt]),[[3,10120,10125]]);
});
test('persistent diagnostic failure is bounded for stationary and moving completed draws',()=>{
 let attempts=0;
 const send=createNativeWorldReceipt('MADGER_OFFLINE_SETTLEMENT_FRAME',()=>{attempts++;throw Error('sink unavailable');});
 for(let i=0;i<1000;i++)assert.equal(send(i,10000+i,10001+i,frame(i+1),false),false);
 assert.equal(attempts,2);
 for(let i=1000;i<2000;i++)assert.equal(send(i,10000+i,10001+i,frame(i+1),true),false);
 assert.equal(attempts,11);
});
test('an unencodable diagnostic snapshot emits nothing and does not prevent a later real receipt',()=>{
 const {logs,send}=fixture(),bad={...frame(1)};bad.circular=bad;
 assert.equal(send(0,10000,10000,bad,true),false);
 assert.equal(logs.length,0);
 assert.equal(send(119,10119,10119,frame(2),true),false);
 assert.equal(send(120,10120,10121,frame(3),true),true);
 assert.equal(logs.length,1);assert.equal(logs[0].rendered.renderedFrames,3);
});
