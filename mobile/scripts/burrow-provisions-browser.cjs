'use strict';
/** Optional real-input terrace provisions acceptance. The measured public
 * waypoints are those exercised by test-burrow-hub; only physical joystick
 * and visible buttons cause movement or quest changes. Evidence is read-only. */
const assert=require('node:assert/strict'),{performance}=require('node:perf_hooks');
const {observeWithDeadline}=require('./observer-deadline.cjs');
const CARE=[[-5,-58],[-86,-56]],HOME=[[-5,-58],[0,-9]];
const GARDEN=[...HOME,[-10,-9],[-10,10],[0,10],[0,55],[0,62],[0,80],[0,105],[0,135]];
const RETURN=[[0,105],[0,80],[0,62],[0,55],[0,10],[-10,10],[-10,-9],[0,-9],...CARE];
const labels=['Optional work: visit the Care House','Terrace provisions: collect the garden bundle (+12 m)','Terrace provisions: return the bundle to the Care House','Terrace provisions complete · 12 coins earned'];
function readProvisionsPage(){
 const raw=localStorage.getItem('madger-expedition-3d-v1'),p=raw===null?null:JSON.parse(raw),w=p?.world,e=document.querySelector('[aria-label="Optional quest"]');
 return {at:performance.now(),documentAt:performance.timeOrigin,draw:window.madgerHubDiagnostics??null,focused:document.hasFocus(),hidden:document.hidden,
  hud:e?{stage:e.dataset.stage,text:e.textContent}:null,hasSavedProfile:raw!==null,coins:p?.coins,hub:w?.hub??null,
  world:w?{at:w.at,visited:w.visited,completed:w.completed,gameDays:w.gameDays,journey:w.journey}:null,checkpointId:p?.checkpoint?.id??null,hasRiverJourney:Boolean(p?.riverJourney)};
}
function validateProvisionsSave(s,stage,coins,visited){
 // A fresh browser may not have written its first profile yet. The caller
 // independently requires the visible lobby COINS 0 before entering; no
 // absent record can attest an earned quest stage or a nonzero balance.
 if(stage===0&&!s?.world){
  assert(coins===0&&s?.checkpointId===null&&s.hasRiverJourney===false&&s.hub===null,'Invalid untouched profile');
  assert(s.hasSavedProfile===false?s.coins===undefined:s.hasSavedProfile===true&&s.coins===0,'Unexpected initial saved balance');
  return;
 }
 assert(s?.world?.at==='burrow'&&s.world.journey===null&&s.checkpointId===null&&s.hasRiverJourney===false,'Provisions must remain local to the Burrow');
 assert.deepEqual(s.world.visited,['burrow']);assert.deepEqual(s.world.completed,[]);assert.equal(s.world.gameDays,0);
 assert.equal(s.coins,coins,'Unexpected or duplicate optional reward');
 if(stage===0&&!s.hub)return;
 const h=s.hub;assert(h&&h.stage===0&&h.terraceErrand===stage,'Independent main/optional quest state changed');
 assert(Array.isArray(h.position)&&h.position.length===3&&h.position.every(Number.isFinite),'Missing saved pose');
 assert(Array.isArray(h.visited)&&visited.every(id=>h.visited.includes(id)),'Missing earned station visit');
}
function validateProvisionsDraw(s,stage,sessionId,station=null){
 const d=s?.draw;assert(d?.mode==='hub'&&d.active&&s.focused&&!s.hidden,'Active foreground Burrow required');
 assert(typeof d.sessionId==='string'&&d.sessionId&&(!sessionId||d.sessionId===sessionId),'Wrong rendering session');
 assert([s.at,s.roundTripMs,d.frameAt,s.documentAt].every(Number.isFinite)&&s.documentAt>0&&s.roundTripMs>=0&&s.at>=d.frameAt&&s.at-d.frameAt+s.roundTripMs<=2000,'Stale Burrow draw');
 assert(Number.isSafeInteger(d.renderedFrames)&&d.renderedFrames>=2&&d.drawCalls>0&&d.triangles>0,'Missing completed draw');
 assert(d.stage===0&&d.terraceErrand===stage,'Wrong rendered quest stage');
 assert(Array.isArray(d.position)&&d.position.length===3&&d.position.every(Number.isFinite),'Missing rendered pose');
 assert(s.hud?.stage===String(stage),'Wrong visible optional stage');
 if(stage<3)assert(s.hud.text.startsWith(labels[stage]+' · ')&&/ · \d+ m walk$/.test(s.hud.text),'Missing optional walking guidance');
 else assert.equal(s.hud.text,labels[3],'Completed guidance was not cleared');
 if(station){assert.equal(d.station,station);assert.equal(d.position[2],station==='garden'?12:0,'Wrong station elevation');}
 return d;
}
function validateProvisionsReentry(before,exited,after,coins){
 validateProvisionsSave(exited,2,coins,['care','garden']);validateProvisionsSave(after,2,coins,['care','garden']);
 const a=validateProvisionsDraw(before,2,null,'garden'),b=validateProvisionsDraw(after,2,null,'garden');
 assert(after.documentAt>before.documentAt,'Cold reload did not create a new document');
 assert.notEqual(b.sessionId,a.sessionId,'Cold reload reused the renderer');
 assert.deepEqual(exited.hub.position,a.position,'Exit did not durably save the resting garden pose');
 assert.deepEqual(after.hub,exited.hub,'Cold reload changed carried/local progress');
 assert.deepEqual(b.position,exited.hub.position,'Cold reload moved the character');
}
async function verifyBurrowProvisions({page,report,record,click,shot,walk,assertHealthy}){
 const result=report.provisions={status:'FAIL',scope:'Physical Care House–Garden Terraces–Care House errand, direct cold reload while carrying, once-only reward',attempts:1,interactions:[],startedAt:new Date().toISOString()};record();
 const read=async()=>{const began=performance.now(),value=await observeWithDeadline(()=>page.evaluate(readProvisionsPage));assertHealthy();return {...value,roundTripMs:performance.now()-began};};
 const waitDraw=async(stage)=>{await page.waitForFunction(stage=>{
  const d=window.madgerHubDiagnostics,e=document.querySelector('[aria-label="Optional quest"]');
  return d?.renderedFrames>=2&&d.terraceErrand===stage&&d.velocity?.every(v=>v===0)&&d.input?.every(v=>v===0)&&e?.dataset.stage===String(stage)&&(stage===3?!/m walk/.test(e.textContent):/ · \d+ m walk$/.test(e.textContent));
 },stage,{timeout:10000});return read();};
 const walkAll=async targets=>{for(const target of targets)await walk(target);};
 let sessionId=null,coins;
 const interact=async(station,previous,stage,balance,visited,message)=>{
  const id=station==='Care House'?'care':'garden',before=await waitDraw(previous);
  validateProvisionsDraw(before,previous,sessionId,id);
  const entry={station,expectedStage:stage,before};result.interactions.push(entry);record();
  await click('Interact with '+station);
  await page.getByRole('status').filter({hasText:message}).waitFor({timeout:10000});
  await page.waitForFunction(({stage,balance})=>{const p=JSON.parse(localStorage.getItem('madger-expedition-3d-v1')||'null');return p?.world?.hub?.terraceErrand===stage&&p.coins===balance;},{stage,balance},{timeout:10000});
  const after=await waitDraw(stage);validateProvisionsDraw(after,stage,sessionId,id);validateProvisionsSave(after,stage,balance,visited);
  entry.after=after;record();return after;
 };
 try{
  const initial=await waitDraw(0);coins=0;
  sessionId=validateProvisionsDraw(initial,0,null).sessionId;validateProvisionsSave(initial,0,coins,[]);result.initial=initial;record();
  await click('SPRINT');await walkAll(CARE);await interact('Care House',0,1,coins,['care'],'TERRACE PROVISIONS:');
  await walkAll(GARDEN);const before=await interact('Garden Terraces',1,2,coins,['care','garden'],'BUNDLE COLLECTED.');
  await shot('01a-provisions-garden');result.coldReload={status:'FAIL',before};record();
  await click('LEAVE HUB');await page.getByRole('button',{name:'Enter the 3D Burrow',exact:true}).waitFor({timeout:90000});
  const exited=await read();validateProvisionsSave(exited,2,coins,['care','garden']);result.coldReload.exited=exited;record();
  await page.reload({waitUntil:'networkidle',timeout:90000});await click('Enter the 3D Burrow',90000);
  const after=await waitDraw(2);validateProvisionsReentry(before,exited,after,coins);sessionId=after.draw.sessionId;result.coldReload.after=after;result.coldReload.status='PASS';record();
  await shot('01b-provisions-cold-garden');await click('SPRINT');await walkAll(RETURN);
  const completed=await interact('Care House',2,3,coins+12,['care','garden'],'TERRACE PROVISIONS COMPLETE.');
  // Observe real simulation frames past the existing debounce. Never set clocks.
  await page.waitForFunction(({frames,at})=>{const d=window.madgerHubDiagnostics;return d?.renderedFrames>=frames+4&&d.frameAt>=at+500;},{frames:completed.draw.renderedFrames,at:completed.draw.frameAt},{timeout:10000});
  await interact('Care House',3,3,coins+12,['care','garden'],'Your terrace delivery is recorded.');
  await shot('01c-provisions-complete');await walkAll(HOME);
  const final=await waitDraw(3);validateProvisionsDraw(final,3,sessionId);validateProvisionsSave(final,3,coins+12,['care','garden']);
  assert(Math.hypot(final.draw.position[0],final.draw.position[1]+9)<1.5,'Could not return to the original departure approach');
  report.activeTarget=null;result.final=final;result.status='PASS';result.completedAt=new Date().toISOString();record();return result;
 }catch(error){result.failure=String(error.stack||error);record();throw error;}
}
module.exports={validateProvisionsSave,validateProvisionsDraw,validateProvisionsReentry,verifyBurrowProvisions};
