import type { Expedition } from './core';
// Grounded terrace elevation is not a jump. Share this physical pose label with the HUD.
export const renderAction=(s:Pick<Expedition,'y'|'slide'|'groundHeight'>)=>s.y-(s.groundHeight??0)>.1?'jumping':s.slide>0?'burrowing':'running';
/** Compute the existing heartbeat identity without copying progress or scanning course hints. */
export function renderObservationKey(s:Pick<Expedition,'id'|'mode'|'lane'|'y'|'slide'|'groundHeight'>) {
  return s.id+':'+s.mode+':'+s.lane+':'+renderAction(s);
}
/** Read-only render diagnostics: no setters, commands, checkpoint imports or test hooks. */
export function renderSnapshot(s: Expedition, hint?: string) {
  // Recovery evidence only: copy already-current/earned values, never a seed,
  // course or future hazard. A count exposes overflow rather than disguising
  // truncation as a complete used-item inventory.
  const transitProgress=(s.transitBoard?.id==='way02-raised-causeway'||s.transitBoard?.id==='way04-canal-service-road')&&s.transitBoard.revision===1?{
    distance:s.distance,x:s.x,y:s.y,time:s.time,coins:s.coins,gems:s.gems,
    hp:s.hp,lives:s.lives,shields:s.shields,keys:s.keys,
    usedCount:s.used.length,used:s.used.slice(0,256),
    heroShards:{snow:s.heroShards?.snow??0,gorilla:s.heroShards?.gorilla??0,bot:s.heroShards?.bot??0},
  }:undefined;
  return {runId:s.id,mode:s.mode,distance_m:Math.floor(s.distance),lane:s.lane,
    action:renderAction(s),route:s.route,score:s.score,...(s.transitBoard?{transitBoard:{...s.transitBoard}}:{}),...(transitProgress?{transitProgress}:{}),...(s.lastJumpAt===undefined?{}:{jumpAt:s.lastJumpAt}),...(hint===undefined?{}:{hint})};
}
export type RenderedSnapshot = ReturnType<typeof renderSnapshot> & {at:number};

/** Keep live entrance input visible to external observers without changing play.
 * The usual 500ms heartbeat can skip a three-metre input approach entirely.
 * Only the two short fork approaches need denser, still post-draw evidence.
 * This schedules diagnostics only: it never advances, pauses or steers a run.
 */
export function renderObservationInterval(s: Pick<Expedition,'board'|'mode'|'distance'>) {
  const nearEntrance=(s.distance>=120&&s.distance<141)||(s.distance>=435&&s.distance<456);
  return s.board==='overgrown'&&s.mode==='running'&&nearEntrance?80:500;
}

/** A paused versioned road still presents a live physical viewport. Refresh the actual
 * draw at most once per second of completed-frame age; do not advance physics,
 * mint a heartbeat as a draw, or wake an inactive renderer. The original
 * exported name is retained for existing native observation callers. */
export function pausedCausewayDrawDue(s: Pick<Expedition,'mode'|'transitBoard'>, completedAt:number, now:number) {
  return s.mode==='paused'&&(s.transitBoard?.id==='way02-raised-causeway'||s.transitBoard?.id==='way04-canal-service-road')&&s.transitBoard.revision===1&&
    Number.isFinite(completedAt)&&Number.isFinite(now)&&now-completedAt>=1000;
}
