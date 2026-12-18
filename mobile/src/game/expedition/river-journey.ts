import { WAY03_RIVER, freshRiver, restoreRiver, riverCheckpointReachable, type RiverState } from './river';
import type { ExpeditionProfile, WorldProgress } from './profile';

const W = WAY03_RIVER;
/** Candidate profile envelope. The public route stays unavailable until this is
 * wired into the serialized store, actual app and native acceptance. */
export type RiverJourney = {
  version: 1; routeId: typeof W.routeId; courseId: typeof W.id;
  from: typeof W.from; to: typeof W.to; runId: string; state: RiverState;
};
export type RiverArrivalReport = {
  direction: 'reedbank-to-millmere'; waterMark: { datum: 'staged-channel'; surfaceY: 0 };
  passengers: ['MADGER']; berth: { courseId: typeof W.id; x: number; distance: number; dwellTicks: number };
};
export type RiverArrival = {runId:string; report:RiverArrivalReport};
export type RiverSettlement = { profile: ExpeditionProfile; report: RiverArrivalReport | null; outcome: 'docked' | 'lost' };
const validId = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 100;
/** Kitchen participation is optional. Actual prior arrival and an idle road
 * checkpoint are required; a map selection or receipt cannot change location. */
export function riverWorldEligible(w:WorldProgress|undefined): w is WorldProgress {
  return Boolean(w && w.at===W.from && w.visited.includes(W.from) &&
    w.completed.includes('WAY-02') && !w.journey);
}
function eligible(profile: ExpeditionProfile): profile is ExpeditionProfile & {world: WorldProgress} {
  return riverWorldEligible(profile.world) && !profile.checkpoint;
}
export function beginRiverJourney(profile: ExpeditionProfile, runId: string, seed: number): RiverJourney | null {
  if (profile.riverJourney || !eligible(profile) || !validId(runId) || profile.completedIds.includes(runId) ||
      !Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  const state=freshRiver(seed);state.mode='paused';
  return {version:1,routeId:W.routeId,courseId:W.id,from:W.from,to:W.to,runId,state};
}
/** A cold-loaded journey must satisfy the same necessary bounds as a live
 * checkpoint from departure. The structural physics parser also serves
 * isolated scenes, so keep the journey-specific origin constraint here. */
function restoreJourneyState(raw: unknown): RiverState | null {
  const state=restoreRiver(raw);
  if (!state) return null;
  const origin=freshRiver(state.seed);origin.mode='paused';
  if (!riverCheckpointReachable(origin,state)) return null;
  if (state.tick===0 && JSON.stringify(state)!==JSON.stringify(origin)) return null;
  return state;
}
/** Structural local-save validation, not a cryptographic anti-cheat claim.
 * Running saves always restore paused; route and course cannot be substituted. */
export function restoreRiverJourney(profile: ExpeditionProfile, raw: unknown): RiverJourney | null {
  if (!eligible(profile) || !raw || typeof raw!=='object' || Array.isArray(raw)) return null;
  const j=raw as Partial<RiverJourney>;
  if (j.version!==1 || j.routeId!==W.routeId || j.courseId!==W.id ||
      j.from!==W.from || j.to!==W.to || !validId(j.runId) ||
      profile.completedIds.includes(j.runId)) return null;
  const state=restoreJourneyState(j.state);
  if (!state) return null;
  return {version:1,routeId:W.routeId,courseId:W.id,from:W.from,to:W.to,runId:j.runId,state};
}
/** Accept only a forward checkpoint from the already-bound voyage. Signed
 * downstream drift is legal. Damage and collected objects cannot disappear.
 * Persist this whole record atomically with the profile, never as a receipt. */
export function checkpointRiverJourney(profile: ExpeditionProfile, current: RiverJourney, runId: string, raw: unknown): RiverJourney | null {
  const prior=restoreRiverJourney(profile,current), next=restoreJourneyState(raw);
  if (!prior || !next || prior.runId!==runId || next.seed!==prior.state.seed ||
      next.tick<prior.state.tick || next.hull>prior.state.hull ||
      prior.state.used.some(id=>!next.used.includes(id))) return null;
  const before=prior.state;
  if (!riverCheckpointReachable(before,next)) return null;
  if (next.tick===before.tick || before.mode==='docked' || before.mode==='lost') {
    // Same-tick pause/terminal cleanup must not rewrite any physical state.
    if (JSON.stringify(next)!==JSON.stringify(before)) return null;
  }
  return {...prior,state:next};
}
/** Retained informational report only; never authorizes a journey or an arrival. */
export function normalizeRiverArrival(profile:ExpeditionProfile,raw:unknown):RiverArrival|null {
  if(!profile.world?.completed.includes(W.routeId)||!profile.world.visited.includes(W.to)||!raw||typeof raw!=='object')return null;
  const a=raw as Partial<RiverArrival>,r=a.report,b=r?.berth;
  if(!validId(a.runId)||r?.direction!=='reedbank-to-millmere'||r.waterMark?.datum!=='staged-channel'||r.waterMark.surfaceY!==0||
    !Array.isArray(r.passengers)||r.passengers.length!==1||r.passengers[0]!=='MADGER'||b?.courseId!==W.id||
    !Number.isFinite(b.x)||Math.abs(b.x-W.berthX)>.55||!Number.isFinite(b.distance)||b.distance<W.berthStart||
    b.distance>W.berthEnd||b.dwellTicks!==W.dwellTicks)return null;
  return {runId:a.runId,report:{direction:r.direction,waterMark:{datum:'staged-channel',surfaceY:0},
    passengers:['MADGER'],berth:{courseId:W.id,x:b.x,distance:b.distance,dwellTicks:W.dwellTicks}}};
}
/** Single candidate transaction for a saved terminal voyage. A lost voyage
 * remains at Reedbank; a docked voyage earns the existing route days exactly
 * once. No new score, cargo currency, companion unlock or story event is assumed. */
export function settleRiverJourney(profile: ExpeditionProfile, raw: unknown, runId: string): RiverSettlement | null {
  const j=restoreRiverJourney(profile,raw);
  if (profile.riverJourney && JSON.stringify(j)!==JSON.stringify(restoreRiverJourney(profile,profile.riverJourney))) return null;
  if (!j || j.runId!==runId || !eligible(profile) || (j.state.mode!=='docked' && j.state.mode!=='lost')) return null;
  const w=profile.world, s=j.state;
  const world:WorldProgress=s.mode==='docked'?{...w,at:W.to,visited:[...new Set([...w.visited,W.to])],
    completed:[...new Set([...w.completed,W.routeId])],gameDays:Math.min(1000000,w.gameDays+W.outwardPlanningDays)}:w;
  const report:RiverArrivalReport|null=s.mode==='docked'?{direction:'reedbank-to-millmere',
    waterMark:{datum:'staged-channel',surfaceY:0},passengers:['MADGER'],
    berth:{courseId:W.id,x:s.x,distance:s.distance,dwellTicks:s.berthTicks}}:null;
  return {profile:{...profile,world,completedIds:[...profile.completedIds,runId].slice(-512)},report,outcome:s.mode==='docked'?'docked':'lost'};
}
