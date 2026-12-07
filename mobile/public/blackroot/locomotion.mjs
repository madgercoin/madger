/** Presentation only: actual travelled world X plus a short path-tangent
 * lookahead. Never move the collision body. Frame-rate independent damping. */
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const finite=(v,f=0)=>Number.isFinite(v)?v:f;
export function locomotionPose(previous,run,time,pathX){
 const d=finite(run.distance),x=finite(run.x)+finite(pathX(run,d)),t=finite(time);
 const moving=run.mode==='running'&&d>0,speed=Math.max(1,finite(run.speed,10));
 const reset=!previous||previous.id!==run.id||d<previous.distance||t<previous.time;
 const dt=reset?0:clamp(t-previous.time,0,.08),dd=reset?0:d-previous.distance;
 const slope=(finite(pathX(run,d+3))-finite(pathX(run,d)))/3;
 const actual=dd>.025&&dd<8?clamp((x-previous.x)/dd,-1,1):finite(run.vx)/speed+slope;
 const target=moving?clamp(-Math.atan(actual*.80+slope*.20),-.42,.42):0;
 const yaw=reset?target:previous.yaw+(target-previous.yaw)*(1-Math.exp(-dt*10));
 const targetLean=moving?clamp(yaw*.36,-.11,.11):0;
 const lean=reset?targetLean:previous.lean+(targetLean-previous.lean)*(1-Math.exp(-dt*7));
 return {id:run.id,distance:d,x,time:t,yaw,lean};
}
