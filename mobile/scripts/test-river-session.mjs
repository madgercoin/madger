import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),dir=mkdtempSync(join(tmpdir(),'madger-river-session-'));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
for(const f of ['river','river-session'])writeFileSync(join(dir,f+'.js'),ts.transpileModule(readFileSync(new URL('../src/game/expedition/'+f+'.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
const {RiverSession}=require(join(dir,'river-session.js'));
const power={steer:0,throttle:1};
test('session starts paused and only actual active elapsed time integrates at 120 Hz',()=>{
 const a=new RiverSession(5);assert.equal(a.mode,'paused');assert.equal(a.advance(1000,power),0);assert(a.resume());assert.equal(a.advance(2000,power),0);
 assert.equal(a.advance(2250,power),30);assert.equal(a.snapshot().tick,30);assert(a.snapshot().speed>0);
 const b=new RiverSession(5);b.resume();b.advance(0,power);for(let i=1;i<=25;i++)b.advance(i*10,power);assert.deepEqual(a.snapshot(),b.snapshot());
});
test('background and graphics stalls pause without integrating unseen time; manual resume required',()=>{
 const a=new RiverSession(5);a.resume();a.advance(100,power);a.advance(350,power);const before=a.snapshot();
 assert.equal(a.advance(751,power),0);assert.equal(a.pauseReason,'stall');assert.deepEqual(a.snapshot(),{...before,mode:'paused'});
 a.setActive(false);assert.equal(a.resume(),false);a.setActive(true);assert.equal(a.mode,'paused');assert(a.resume());assert.equal(a.advance(10000,power),0);a.advance(10100,power);assert.equal(a.snapshot().tick,before.tick+12);
 a.setActive(false);assert.equal(a.mode,'paused');assert.equal(a.pauseReason,'background');
});
test('checkpoint restoration rejects mismatched identity and snapshots are detached',()=>{
 const a=new RiverSession(9);a.resume();a.advance(0,power);a.advance(300,power);a.pause();const state=a.snapshot(),b=new RiverSession(9,state);assert.deepEqual(b.snapshot(),state);assert.equal(b.pauseReason,'user');
 assert.throws(()=>new RiverSession(10,state),/identity/);assert.throws(()=>new RiverSession(9,{...state,revision:99}),/identity/);
 state.used.push(99);state.x=99;assert.notEqual(a.snapshot().x,99);assert.equal(a.snapshot().used.length,0);
});
test('terminal state never advances or restarts from saved state',()=>{
 const W=require(join(dir,'river.js'));const state=W.freshRiver(2);Object.assign(state,{distance:715,x:W.WAY03_RIVER.berthX});for(let i=0;i<240;i++)W.stepRiver(state,{steer:0,throttle:0},[]);
 const a=new RiverSession(2,state);assert.equal(a.mode,'docked');assert.equal(a.resume(),false);assert.equal(a.advance(500,power),0);assert.deepEqual(a.snapshot(),state);
});
