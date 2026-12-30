import test from 'node:test';
import assert from 'node:assert/strict';
import {WAY08_CARAVAN,newCaravanCheckpoint,inspectCaravan,chooseCaravan} from '../src/game/expedition/caravan-board.mjs';

test('WAY08 board uses the canonical outward itinerary and no profile writes',()=>{
 assert.deepEqual([WAY08_CARAVAN.routeId,WAY08_CARAVAN.from,WAY08_CARAVAN.to,WAY08_CARAVAN.km,WAY08_CARAVAN.days],['WAY-08','millmere','ossara',200,12]);
 let x=inspectCaravan(newCaravanCheckpoint(17));
 const choices=['balanced','steady','inspect-rest','measure-full','steady','shelter','measure-full','steady','reconcile'];
 for(const c of choices){assert.equal(x.result,null);const old=JSON.stringify(x.checkpoint);const next=chooseCaravan(x.checkpoint,c);assert.equal(JSON.stringify(x.checkpoint),old);assert(next);x=next;assert.deepEqual(inspectCaravan(x.checkpoint),x);}
 assert.equal(x.status,'complete');assert.equal(x.result.planningDays,12);
 assert.equal(x.stops.length,2);assert.equal(x.cargo,x.manifest.cargo);
 assert.equal(x.reserveUsed,true);assert.equal(x.inspected,true);assert.equal(x.water.length,3);
 assert.equal(chooseCaravan(x.checkpoint,'reconcile'),null);
 assert.equal(inspectCaravan({...x.checkpoint,actions:[...x.checkpoint.actions,'reconcile']}),null);
});
test('invalid checkpoint, direction, revision, seed and out-of-order actions fail closed',()=>{
 const c=newCaravanCheckpoint(1);
 for(const bad of [null,{}, {...c,revision:2},{...c,routeId:'WAY-09'},{...c,from:'ossara',to:'millmere'},{...c,seed:-1},{...c,seed:2**32},{...c,actions:['shelter']},{...c,actions:Array(10).fill('cancel')},{...c,water:[3,3,3]}])assert.equal(inspectCaravan(bad),null);
 for(const seed of [null,NaN,-1,1.5,2**32,'1'])assert.equal(newCaravanCheckpoint(seed),null);
 assert.equal(chooseCaravan(c,'shelter'),null);
 const cancelled=chooseCaravan(c,'cancel');assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.result,null);
 assert.equal(chooseCaravan(cancelled.checkpoint,'balanced'),null);
});
test('unsafe shortcuts and storms do not issue a completion report',()=>{
 const go=(actions)=>inspectCaravan({...newCaravanCheckpoint(10),actions});
 const shortcut=go(['balanced','steady','force-shortcut']);
 assert.equal(shortcut.status,'lost');assert.equal(shortcut.result,null);
 const storm=go(['balanced','steady','inspect','measure-full','steady','press-storm']);
 assert.equal(storm.status,'lost');assert.equal(storm.result,null);
});
test('exhaustive choice tree retains physical supply limits, measured refills, cancellation and replay',()=>{
 let completed=0,lost=0,cancelled=0,visited=0;
 for(const seed of [0,1,2,3,17,0xffffffff]){
  const walk=x=>{
   visited++;
   assert(x.load>=0&&x.load<=x.capacity);assert.equal(x.water.length,3);
   assert(x.water.every(n=>Number.isInteger(n)&&n>=0&&n<=3));assert(x.feed>=0&&x.cargo>=0);
   assert.equal(x.load,x.waterTotal+x.feed+x.cargo);assert.deepEqual(inspectCaravan(x.checkpoint),x);
   for(const s of x.stops){assert(s.measured>=3&&s.measured<=5);assert(s.added>=0&&s.added<=s.measured);assert.equal(s.after-s.before,s.added);assert.equal(s.containers,3);}
   if(x.status==='complete'){completed++;assert.equal(x.result.planningDays,12);assert.equal(x.step,9);assert.equal(x.stops.length,2);assert(x.inspected&&x.reserveUsed);assert.equal(x.cargo,x.manifest.cargo);return;}
   assert.equal(x.result,null);
   if(x.status==='lost'){lost++;return;}if(x.status==='cancelled'){cancelled++;return;}
   for(const choice of x.stage.choices){const next=chooseCaravan(x.checkpoint,choice.id);assert(next);walk(next);}
  };
  walk(inspectCaravan(newCaravanCheckpoint(seed)));
 }
 assert(completed>0&&lost>0&&cancelled>0&&visited>1000);
});
