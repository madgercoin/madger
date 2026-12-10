/* Spend the GPU budget on readable near-field pixels first. Reduce distant
 * dressing before lowering clarity; UI, collision geometry and physics never
 * participate in quality adaptation. */
export const MIN_SCENE_SCALE = .72;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
// Attribute the render interval to the frame that was submitted, not to the
// game mode after the safety gate has already paused it. A paused-to-running
// interval measures the user's idle wait, not GPU pressure.
export function isActiveSceneTimingSample(previousMode,elapsed,visible,renderedFrames){
 return ['ready','countdown','running'].includes(previousMode)&&visible
   &&(previousMode==='running'||renderedFrames>3)&&Number.isFinite(elapsed)&&elapsed>0&&elapsed<1800;
}

// Two consecutive intervals beyond the gameplay safety gate are sustained
// severe pressure. Keep the latest real sample after responding so another
// severe frame can continue recovery without three more pause/resume cycles.
export function hasSevereScenePressure(samples){
 return Array.isArray(samples)&&samples.length>=2
   &&samples.slice(-2).every(n=>Number.isFinite(n)&&n>400&&n<1800);
}
function framePressure(samples){
 if(!Array.isArray(samples))return null;
 const valid=samples.filter(n=>Number.isFinite(n)&&n>0&&n<1800).sort((a,b)=>a-b);
 return valid.length>=3?valid[Math.floor((valid.length-1)*.75)]
   :hasSevereScenePressure(samples)?Math.min(...valid):null;
}
export function adjustedSceneScale(scale,samples){
 if(!Number.isFinite(scale)||scale<MIN_SCENE_SCALE||scale>1)return scale;
 const ms=framePressure(samples);
 if(ms>95)return Math.max(MIN_SCENE_SCALE,Math.round(scale*.88*100)/100);
 if(ms>48)return Math.min(scale,Math.max(.82,Math.round(scale*.94*100)/100));
 return scale;
}
export function adaptSceneBudget(state,samples){
 const ms=framePressure(samples);
 if(ms===null)return state;
 const next={...state};
 if(ms>42){
   next.fastFrames=0;
   if(next.scenery>0)next.scenery--;
   else next.scale=adjustedSceneScale(next.scale,samples);
 }else if(ms<23){
   next.fastFrames=(next.fastFrames||0)+samples.length;
   if(next.fastFrames>=150){
     next.fastFrames=0;
     if(next.scale<1)next.scale=Math.min(1,Math.round((next.scale+.04)*100)/100);
     else if(next.scenery<2)next.scenery++;
   }
 }else next.fastFrames=0;
 return next;
}
// Last-resort mobile raster budget, separate from ordinary quality. The
// observed Android run still stalled after the normal .72 floor and two
// compact scan batches were active. Require two further pressure groups
// at that floor; never promote an isolated slow frame into a rescue tier.
export const MIN_MOBILE_PRESSURE_SCALE = .72;
export function adaptMobileSceneBudget(state,samples){
 const ms=framePressure(samples);
 if(ms===null)return state;
 const pressureScale=state.pressureScale??1;
 if(state.scenery!==0||state.scale!==MIN_SCENE_SCALE)
   return {...adaptSceneBudget(state,samples),pressureScale:1,pressureGroups:0,pressureFast:0};
 let next={...state,pressureScale,pressureGroups:state.pressureGroups??0,pressureFast:state.pressureFast??0};
 if(ms>95){
   next.fastFrames=0;next.pressureFast=0;next.pressureGroups++;
   if(next.pressureGroups>=2){
     next.pressureScale=Math.max(MIN_MOBILE_PRESSURE_SCALE,Math.round(pressureScale*.84*100)/100);
     next.pressureGroups=0;
   }
 }else{
   next.pressureGroups=0;
   if(pressureScale<1){
     // Recover raster pixels before letting the ordinary tier restore
     // additional scenery or scale. Do not raise both in one frame.
     next.fastFrames=0;
     next.pressureFast=ms<23?next.pressureFast+samples.length:0;
     if(next.pressureFast>=150){
       next.pressureScale=Math.min(1,Math.round((pressureScale+.04)*100)/100);
       next.pressureFast=0;
     }
   }else next={...adaptSceneBudget(next,samples),pressureFast:0};
 }
 return next;
}
/** Promote only a sustained fast lobby. Reduce on real pressure, including
 * during travel; no first-time high-resolution allocation at a route fork. */
export function updateDetailTier(state,ms,mode,visible,scale,scenery){
 const next={...state};
 if(!visible||!Number.isFinite(ms)||ms<=0||ms>=1800)return next;
 if(ms>40||scale<1||scenery<2){next.fast=0;next.slow=(next.slow||0)+1;if(next.slow>=2||scale<1||scenery<2)next.high=false;}
 else{next.slow=0;if(mode==='ready'&&ms<19&&scale===1&&scenery===2){next.fast=(next.fast||0)+1;if(next.fast>=180)next.high=true;}else if(!next.high)next.fast=0;}
 return next;
}
export function sceneBufferSize(width,height,deviceRatio=1,scale=1,highDetail=false,pressureScale=1){
 const w=Math.max(2,Number.isFinite(width)?width:2),h=Math.max(2,Number.isFinite(height)?height:2);
 // High-density phones get more than one physical pixel per CSS pixel, while
 // a hard fill cap prevents 3x/4x screens from silently quadrupling PBR cost.
 const ratio=clamp(Number.isFinite(deviceRatio)?deviceRatio:1,1,highDetail?2:1.5);
 const density=Math.min(ratio,Math.sqrt((highDetail?1600000:1050000)/(w*h)))*clamp(scale,MIN_SCENE_SCALE,1)*clamp(Number.isFinite(pressureScale)?pressureScale:1,MIN_MOBILE_PRESSURE_SCALE,1);
 return {width:Math.max(2,Math.round(w*density)),height:Math.max(2,Math.round(h*density))};
}

 // Device-local rendering preference only: never save run state, identities,
 // or pressure counters. A cold launch should not discard measured GPU limits.
const MOBILE_BUDGET_KEY='madger.mobile-scene-budget.v1';
const MOBILE_BUDGET_TTL=24*60*60*1000;
function validMobileBudget(v){
 return v&&Number.isInteger(v.scenery)&&v.scenery>=0&&v.scenery<=2
   &&Number.isFinite(v.scale)&&v.scale>=MIN_SCENE_SCALE&&v.scale<=1
   &&Number.isFinite(v.pressureScale)&&v.pressureScale>=MIN_MOBILE_PRESSURE_SCALE&&v.pressureScale<=1
   &&(v.pressureScale===1||(v.scenery===0&&v.scale===MIN_SCENE_SCALE));
}
export function readMobileSceneBudget(storage,now=Date.now()){
 try{
   const raw=storage?.getItem(MOBILE_BUDGET_KEY);
   if(!raw||raw.length>512)return null;
   const v=JSON.parse(raw);
   if(!validMobileBudget(v)||!Number.isFinite(v.at)||v.at>now||now-v.at>MOBILE_BUDGET_TTL)return null;
   return {scenery:v.scenery,scale:v.scale,pressureScale:v.pressureScale,fastFrames:0,pressureFast:0,pressureGroups:0};
 }catch{return null;}
}
export function rememberMobileSceneBudget(storage,budget,now=Date.now()){
 try{
   const v={scenery:budget.scenery,scale:budget.scale,pressureScale:budget.pressureScale??1,at:now};
   if(validMobileBudget(v)&&Number.isFinite(now))storage?.setItem(MOBILE_BUDGET_KEY,JSON.stringify(v));
 }catch{/* Storage denial or quota must never interrupt gameplay. */}
}
