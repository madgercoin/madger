'use strict';
// Assertions for the fresh exported atlas at the Burrow. No fixture import or progress mutation.
const assert=require('node:assert/strict');
const choices=['Follow shortest route','Follow outward river itinerary'];
const expected={shortest:[['WAY-01',5,'rgb(255, 208, 120)'],['WAY-04',3,'rgb(249, 238, 214)']],river:[['WAY-01',5,'rgb(255, 208, 120)'],['WAY-02',3,'rgb(249, 238, 214)'],['WAY-03',3,'rgb(249, 238, 214)']]};
const strokes=page=>page.locator('[data-testid^="atlas-plan-"]');
async function assertRouteChoice(page,mode){
 const button=name=>page.getByRole('button',{name,exact:true});
 await page.getByText(new RegExp('^Selected itinerary: '+(mode==='river'?'Records House':'shortest route'))).waitFor();
 const controls=[];
 for(const [i,name] of choices.entries()){
  const b=button(name);assert.equal(await b.getAttribute('aria-pressed'),String(i===(mode==='river'?1:0)),name+' selected state');
  const bounds=await b.boundingBox();assert(bounds&&bounds.width>=44&&bounds.height>=44,name+' must be at least 44 by 44 CSS pixels');
  controls.push({name,width:bounds.width,height:bounds.height});
 }
 const lines=await strokes(page).evaluateAll(nodes=>nodes.map(n=>{const s=getComputedStyle(n);return {id:n.getAttribute('data-testid').slice('atlas-plan-'.length),height:parseFloat(s.height),width:parseFloat(s.width),color:s.backgroundColor,pointerEvents:s.pointerEvents};}));
 assert.deepEqual(lines.map(l=>[l.id,l.height,l.color]).sort(),expected[mode].map(l=>[...l]).sort(),'exact selected route strokes, first-leg thickness and colors');
 assert(lines.every(l=>Number.isFinite(l.width)&&l.width>0&&l.pointerEvents==='none'),'route strokes must be visible and non-interactive');
 const departure=button('Travel to Latchford');assert.equal(await departure.getAttribute('aria-disabled'),'true','route choice must not bypass the East Gate');
 await departure.getByText('FIRST LEG OF SELECTED ROUTE',{exact:true}).waitFor();
 return {mode,controls,lines};
}
async function assertNoRouteChoice(page){
 for(const name of choices)assert.equal(await page.getByRole('button',{name,exact:true}).count(),0,name+' should not survive a different destination');
 assert.equal(await strokes(page).count(),0,'unreachable destination must not retain itinerary strokes');
}
async function exerciseRouteChoice({page,tap,profile,before,layout,capture}){
 const checks=[];
 for(const mode of ['shortest','river','shortest','river']){
  if(checks.length)await tap(choices[mode==='river'?1:0]);
  checks.push(await assertRouteChoice(page,mode));
  assert.equal(await profile(),before,'choosing an itinerary changed persistent progression');
  if(checks.length===2){await layout('Millmere selected river itinerary');await capture('selected-river');}
  if(checks.length===3){await layout('Millmere selected shortest itinerary');await capture('selected-shortest');}
 }
 return checks;
}
module.exports={assertRouteChoice,assertNoRouteChoice,exerciseRouteChoice};
