/** Physical-input driver only: account for event latency and observe rest between pulses. */
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function planPulse(distance,frameMs,sprint,learnedGain=0){
 const speed=sprint?14:7.2,holdMs=clamp(500*distance/speed,120,600);
 const frameSeconds=clamp(Number.isFinite(frameMs)?frameMs/1000:.2,1/120,.25);
 const baseGain=speed*(holdMs/1000+Math.max(.15,3*frameSeconds)+1/13);
 const gain=Math.max(baseGain,learnedGain);
 return {holdMs,baseGain,gain,strength:clamp(.65*distance/gain,.025,1)};
}
function observePulse(plan,travel){
 return Math.max(plan.baseGain,1.25*Math.max(0,travel)/plan.strength,.8*plan.gain);
}
module.exports={planPulse,observePulse};
