/** WAY-08 playable decision-core foundation.
 * World Bible 3.4, Journeys & Waycraft p.11 (21 October 2026).
 * The board's supply units, encounter order, and choices are authored game
 * mechanics, not species rations, surveyed stops, or established story events.
 * No world/profile dependency: completion is an informational result only.
 * WAY-08 remains locked until its scene, owner and arrival gates are integrated.
 */
export const WAY08_CARAVAN=Object.freeze({routeId:'WAY-08',revision:1,from:'millmere',to:'ossara',km:200,days:12,capacity:18,containers:3,containerCapacity:3});
const W=WAY08_CARAVAN;
const stages=[
 ['Departure manifest','Confirm passengers, supplies, accessible containers and the next confirmed water source.',[
  ['balanced','Balanced manifest · water 8 / feed 6 / cargo 4'],['cargo-heavy','Freight manifest · water 6 / feed 6 / cargo 6'],['water-heavy','Water reserve · water 9 / feed 5 / cargo 4']]],
 ['Loaded approach','Keep the caravan rested or spend more water to conserve feed.',[
  ['steady','Steady pace · 2 water / 1 feed'],['press','Press on · 3 water / +2 fatigue']]],
 ['Harness inspection','The packbeast balks. Check the harness before judging the shortcut.',[
  ['inspect','Check harness · 1 water'],['inspect-rest','Check harness and rest · 1 water / 1 feed'],['force-shortcut','Force the shortcut']]],
 ['First confirmed water stop','Measure the available refill before loading it. The same three containers remain aboard.',[
  ['measure-full','Measure and refill as much as the load permits'],['measure-rest','Measure, refill and rest · 1 feed']]],
 ['Exposed plateau','Balance feed, water and accumulated fatigue.',[
  ['steady','Steady pace · 2 water / 1 feed'],['press','Press on · 3 water / +2 fatigue']]],
 ['Storm reserve','The twelve-day itinerary already includes a storm reserve.',[
  ['shelter','Use the reserved shelter/rest block · 1 water / 1 feed'],['press-storm','Ignore the reserve and continue']]],
 ['Second confirmed water stop','Measure the refill; do not count a promised well as water.',[
  ['measure-full','Measure and refill as much as the load permits'],['measure-rest','Measure, refill and rest · 1 feed']]],
 ['Final loaded leg','Keep cargo and animals safe for the arrival inspection.',[
  ['steady','Steady pace · 2 water / 1 feed'],['press','Press on · 3 water / +2 fatigue']]],
 ['Arrival inspection','Reconcile the original manifest, rest and both measured water stops.',[
  ['reconcile','Rest and reconcile manifest · 1 feed']]],
];
const total=s=>s.water.reduce((a,b)=>a+b,0);
const load=s=>total(s)+s.feed+s.cargo;
const seedOK=v=>Number.isSafeInteger(v)&&v>=0&&v<=0xffffffff;
const exactKeys=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function startState(seed){return {seed,step:0,status:'active',water:[0,0,0],feed:0,cargo:0,manifest:null,fatigue:0,inspected:false,reserveUsed:false,stops:[],reason:null};}
function lose(s,reason){s.status='lost';s.reason=reason;}
function consume(s,water,feed,fatigue){
 if(total(s)<water||s.feed<feed){lose(s,'Insufficient supplies');return false;}
 // Always consume from the first accessible container. Containers do not
 // disappear, even when empty. No unmeasured water can enter the inventory.
 for(let i=0;i<s.water.length&&water>0;i++){const taken=Math.min(water,s.water[i]);s.water[i]-=taken;water-=taken;}
 s.feed-=feed;s.fatigue=Math.max(0,s.fatigue+fatigue);
 if(s.fatigue>4){lose(s,'Animal rest required');return false;}
 return true;
}
function addWater(s,amount){
 let remaining=Math.min(amount,W.capacity-load(s)),added=0;
 for(let i=0;i<s.water.length&&remaining>0;i++){const n=Math.min(remaining,W.containerCapacity-s.water[i]);s.water[i]+=n;remaining-=n;added+=n;}
 return added;
}
function measuredSupply(seed,stop){
 // Deterministic board scenario: 3–5 game units, not a real well yield.
 return 3+((Math.imul(seed^((stop+1)*0x9e3779b9),1664525)>>>0)%3);
}
function apply(s,action){
 if(s.status!=='active')return false;
 if(action==='cancel'){s.status='cancelled';return true;}
 if(!stages[s.step]?.[2].some(([id])=>id===action))return false;
 switch(s.step){
  case 0:{
   const [water,feed,cargo]=action==='balanced'?[8,6,4]:action==='cargo-heavy'?[6,6,6]:[9,5,4];
   s.feed=feed;s.cargo=cargo;addWater(s,water);
   s.manifest={passengers:['MADGER'],containers:W.containers,cargo,feed,water};
   break;
  }
  case 1:case 4:case 7:
   if(action==='steady')consume(s,2,1,-1);else consume(s,3,0,2);
   break;
  case 2:
   if(action==='force-shortcut'){lose(s,'Uninspected harness and terrain');break;}
   if(consume(s,1,action==='inspect-rest'?1:0,action==='inspect-rest'?-2:0))s.inspected=true;
   break;
  case 3:case 6:{
   if(action==='measure-rest'&&!consume(s,0,1,-2))break;
   const stop=s.stops.length,available=measuredSupply(s.seed,stop),before=total(s),added=addWater(s,available);
   s.stops.push({stop:stop+1,measured:available,added,before,after:total(s),containers:W.containers});
   break;
  }
  case 5:
   if(action==='press-storm'){lose(s,'Storm reserve ignored');break;}
   if(consume(s,1,1,-2))s.reserveUsed=true;
   break;
  case 8:
   if(!s.inspected||!s.reserveUsed||s.stops.length!==2||s.cargo!==s.manifest?.cargo){lose(s,'Incomplete manifest or itinerary');break;}
   if(consume(s,0,1,-4))s.status='complete';
   break;
  default:return false;
 }
 if(s.status==='active'||s.status==='complete')s.step++;
 return true;
}
/** Save only versioned action history; replay derives the manifest, supplies,
 * and terminal result. A changed course or terminal suffix fails closed.
 * This is local consistency validation, not cryptographic anti-cheat. */
export function newCaravanCheckpoint(seed){
 if(!seedOK(seed))return null;
 return {revision:W.revision,routeId:W.routeId,from:W.from,to:W.to,seed,actions:[]};
}
export function inspectCaravan(raw){
 if(!exactKeys(raw,['revision','routeId','from','to','seed','actions'])||
 raw.revision!==W.revision||raw.routeId!==W.routeId||raw.from!==W.from||raw.to!==W.to||
 !seedOK(raw.seed)||!Array.isArray(raw.actions)||raw.actions.length>stages.length)return null;
 const s=startState(raw.seed);
 for(const a of raw.actions)if(typeof a!=='string'||!apply(s,a))return null;
 const checkpoint={revision:W.revision,routeId:W.routeId,from:W.from,to:W.to,seed:s.seed,actions:[...raw.actions]};
 const stage=s.status==='active'?stages[s.step]:null;
 return {checkpoint,status:s.status,step:s.step,water:[...s.water],waterTotal:total(s),feed:s.feed,cargo:s.cargo,
  load:load(s),capacity:W.capacity,fatigue:s.fatigue,manifest:s.manifest,inspected:s.inspected,
  reserveUsed:s.reserveUsed,stops:s.stops,reason:s.reason,
  stage:stage?{title:stage[0],description:stage[1],choices:[...stage[2],['cancel','Cancel journey']].map(([id,label])=>({id,label}))}:null,
  result:s.status==='complete'?{routeId:W.routeId,from:W.from,to:W.to,regionalKm:W.km,planningDays:W.days,
   manifest:s.manifest,measuredStops:s.stops,remaining:{water:[...s.water],feed:s.feed,cargo:s.cargo}}:null};
}
export function chooseCaravan(raw,action){
 const current=inspectCaravan(raw);
 if(!current||current.status!=='active'||!current.stage.choices.some(c=>c.id===action))return null;
 return inspectCaravan({...current.checkpoint,actions:[...current.checkpoint.actions,action]});
}
