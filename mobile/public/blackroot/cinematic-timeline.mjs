// Engine-neutral presentation only. No gameplay, quest, save or inventory mutation.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=t=>{t=clamp(t,0,1);return t*t*t*(t*(6*t-15)+10);};
const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
const freezePose=p=>Object.freeze({eye:Object.freeze([...p.eye]),target:Object.freeze([...p.target]),fov:p.fov});
function validPose(p){return p&&Array.isArray(p.eye)&&Array.isArray(p.target)&&p.eye.length===3&&p.target.length===3&&[...p.eye,...p.target,p.fov].every(Number.isFinite)&&p.fov>=25&&p.fov<=85&&Math.hypot(...p.eye.map((x,i)=>x-p.target[i]))>.5;}
export function createCinematicTimeline(shots){
 if(!Array.isArray(shots)||!shots.length)throw Error('Missing cinematic shots');
 let duration=0;
 const authored=shots.map(s=>{
  if(!Number.isFinite(s.seconds)||s.seconds<1||s.seconds>60||!validPose(s.from)||!validPose(s.to))throw Error('Invalid cinematic shot');
  const start=duration;duration+=s.seconds;
  return Object.freeze({start,end:duration,from:freezePose(s.from),to:freezePose(s.to)});
 });
 const sample=seconds=>{
  if(!Number.isFinite(seconds))throw Error('Invalid time');
  const t=clamp(seconds,0,duration),shot=authored.find(s=>t<s.end)||authored.at(-1);
  const phase=ease((t-shot.start)/(shot.end-shot.start));
  const local=t-shot.start,remaining=shot.end-t;
  return {eye:mix(shot.from.eye,shot.to.eye,phase),target:mix(shot.from.target,shot.to.target,phase),
   fov:shot.from.fov+(shot.to.fov-shot.from.fov)*phase,
   blackout:clamp(1-Math.min(local,remaining)/.45,0,1),done:t===duration};
 };
 return Object.freeze({duration,sample});
}
// These are the existing Sunwell Market coordinates, not a new story event.
// Coordinate values here use renderer axes: east/up/-north.
export const sunwellEstablishing=createCinematicTimeline([
 {seconds:5,from:{eye:[-36,28,37],target:[0,1,0],fov:48},to:{eye:[-18,18,30],target:[0,1,0],fov:43}},
 {seconds:4,from:{eye:[12,11,19],target:[0,1,0],fov:42},to:{eye:[6,7,13],target:[0,1.4,0],fov:38}},
 {seconds:4,from:{eye:[7,6,-16],target:[-6,1,-23],fov:44},to:{eye:[-2,5,-17],target:[-6,1,-23],fov:40}}
]);
export function createCinematicPlayback(timeline){
 let elapsed=0,status='idle';
 return Object.freeze({
  start(){if(status==='playing')return false;elapsed=0;status='playing';return true;},
  advance(dt){if(status!=='playing'||!Number.isFinite(dt)||dt<0||dt>.25)return null;elapsed=Math.min(timeline.duration,elapsed+dt);const frame=timeline.sample(elapsed);if(frame.done)status='complete';return frame;},
  skip(){if(status!=='playing')return false;status='skipped';return true;},
  get status(){return status;},get elapsed(){return elapsed;},
 });
}
