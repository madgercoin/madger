/** WAY03 outward river prototype, deterministic renderer-independent game staging.
 * Regional distance is not a measured channel. No profile/arrival integration yet. */
export const WAY03_RIVER = Object.freeze({
  id: 'way03-upstream-river', revision: 1, routeId: 'WAY-03',
  from: 'reedbank', to: 'millmere', regionalKm: 58, outwardPlanningDays: 2,
  length: 720, step: 1 / 120, berthX: 2.4, berthStart: 710, berthEnd: 718,
  dwellTicks: 240,
} as const);
export type RiverMode = 'running' | 'paused' | 'docked' | 'lost';
export type RiverInput = Readonly<{ steer: number; throttle: number }>;
export type RiverState = {
  revision: 1; seed: number; mode: RiverMode; tick: number; distance: number;
  x: number; vx: number; speed: number; heading: number; hull: number;
  contactCooldown: number; berthTicks: number; used: number[]; cargo: number;
};
export type RiverObstacle = Readonly<{ id: number; d: number; x: number; radius: number; kind: 'driftwood' | 'cargo' }>;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const W = WAY03_RIVER;
const MAX_SPEED = 10.5, CURRENT_BASE = 1.15, CURRENT_AMPLITUDE = .4;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
export function riverChannel(d: number) {
  // Coordinates are an arcade course, not local shoreline or surveyed berth data.
  const t = clamp(d, 0, W.length);
  const taper = clamp((W.berthStart - t) / 65, 0, 1);
  return {
    centre: Math.sin(t / 61) * 1.5 * taper,
    halfWidth: 4.7 + Math.cos(t / 47) * .65,
    current: (CURRENT_BASE + CURRENT_AMPLITUDE * Math.sin(t / 39)) * taper,
    crossCurrent: Math.sin(t / 31) * .85 * taper,
  };
}
export function freshRiver(seed: number): RiverState {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw Error('Invalid river seed');
  return { revision: 1, seed, mode: 'running', tick: 0, distance: 0, x: 0, vx: 0,
    speed: 0, heading: 0, hull: 3, contactCooldown: 0, berthTicks: 0, used: [], cargo: 0 };
}
export function riverObstacles(seed: number): RiverObstacle[] {
  freshRiver(seed);
  let n = seed >>> 0;
  const rand = () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  const items: RiverObstacle[] = [];
  for (let d = 65, i = 0; d <= 640; d += 34, i++) {
    const c = riverChannel(d);
    const side = rand() < .5 ? -1 : 1;
    items.push({ id: 30000 + i * 2, d, x: c.centre + side * (1.6 + rand() * 1.2),
      radius: .7, kind: 'driftwood' });
    items.push({ id: 30001 + i * 2, d: d + 8, x: riverChannel(d + 8).centre - side * 1.5,
      radius: .55, kind: 'cargo' });
  }
  return items;
}
// Keep the advisory broad phase tied to the same longitudinal excursion as
// the rendered and colliding driftwood. It is not a collision predicate.
const RIVER_DRIFT_LONGITUDINAL = .45;
/** Conservative forward-range filter; exact moving pose still decides visibility. */
export function riverObstacleMayBeAhead(item: RiverObstacle, distance: number, maxAhead: number): boolean {
  const excursion = item.kind === 'driftwood' ? RIVER_DRIFT_LONGITUDINAL : 0;
  return item.d + excursion - distance > 0 && item.d - excursion - distance <= maxAhead;
}
/** Shared pose for eventual renderer and collision, deterministic across reload. */
export function riverObstaclePose(item: RiverObstacle, tick: number) {
  const phase = item.id * .73 + tick * W.step * .9;
  return { x: item.x + (item.kind === 'driftwood' ? Math.sin(phase) * .22 : 0),
    d: item.d + (item.kind === 'driftwood' ? Math.cos(phase) * RIVER_DRIFT_LONGITUDINAL : 0) };
}
/** Read-only explanation of the exact physical berth predicate. Keep the
 * thresholds shared by the simulation and its player-facing guidance. */
export function riverBerthReadiness(s: RiverState) {
  if (!(s.distance >= W.berthStart)) return 'approach';
  if (!(s.distance <= W.berthEnd)) return 'overshot';
  if (!(s.speed <= .65)) return 'speed';
  if (!(Math.abs(s.x - W.berthX) <= .55)) return 'lateral';
  if (!(Math.abs(s.vx) <= .35)) return 'drift';
  if (!(Math.abs(s.heading) <= .18)) return 'heading';
  return 'ready';
}
function atBerth(s: RiverState) {
  return riverBerthReadiness(s) === 'ready';
}
export function stepRiver(s: RiverState, input: RiverInput, course: readonly RiverObstacle[]): void {
  if (s.mode !== 'running') return;
  const dt = W.step;
  const steer = finite(input.steer) ? clamp(input.steer, -1, 1) : 0;
  const throttle = finite(input.throttle) ? clamp(input.throttle, -1, 1) : 0;
  const c = riverChannel(s.distance);
  s.tick++;
  s.contactCooldown = Math.max(0, s.contactCooldown - 1);
  // Low throttle is a positive braking command, rather than road-runner autopilot.
  const target = throttle > 0 ? throttle * MAX_SPEED : 0;
  const accel = throttle < 0 ? 5.8 : 2.4;
  s.speed += clamp(target - s.speed, -accel * dt, accel * dt);
  s.heading += (steer * .48 - s.heading) * Math.min(1, dt * 3.5);
  const lateral = Math.sin(s.heading) * (s.speed + .8) + c.crossCurrent;
  s.vx += (lateral - s.vx) * Math.min(1, dt * 2.7);
  const prevD = s.distance, prevX = s.x;
  // Signed downstream drift when power is insufficient. Never credit distance from time alone.
  s.distance = clamp(s.distance + (s.speed * Math.cos(s.heading) - c.current) * dt, 0, W.length);
  s.x += s.vx * dt;
  const next = riverChannel(s.distance);
  const bank = next.halfWidth - .55;
  if (Math.abs(s.x - next.centre) > bank) {
    s.x = next.centre + clamp(s.x - next.centre, -bank, bank);
    s.vx = 0; s.speed *= .75;
    if (!s.contactCooldown) { s.hull--; s.contactCooldown = 120; }
  }
  // Swept segment contact, not a frame-rate-dependent point sample.
  for (const item of course) {
    if (Math.abs(item.d - s.distance) > 2 || s.used.includes(item.id)) continue;
    const oldPose = riverObstaclePose(item, s.tick - 1), pose = riverObstaclePose(item, s.tick);
    const rx = prevX - oldPose.x, rd = prevD - oldPose.d;
    const dx = (s.x - pose.x) - rx, dd = (s.distance - pose.d) - rd;
    const len2 = dx * dx + dd * dd;
    const t = len2 ? clamp(-(rx * dx + rd * dd) / len2, 0, 1) : 0;
    if (Math.hypot(rx + t * dx, rd + t * dd) > item.radius + .45) continue;
    if (item.kind === 'cargo') { s.used.push(item.id); s.cargo++; }
    else if (!s.contactCooldown) { s.used.push(item.id); s.hull--; s.speed *= .55; s.contactCooldown = 120; }
  }
  if (s.hull <= 0) { s.hull = 0; s.mode = 'lost'; s.berthTicks = 0; return; }
  // Reaching the end alone does not earn arrival. Missing the berth ends the attempt.
  if (s.distance >= W.length) { s.mode = 'lost'; s.berthTicks = 0; return; }
  s.berthTicks = atBerth(s) && throttle <= 0 && Math.abs(steer) <= .1 ? s.berthTicks + 1 : 0;
  if (s.berthTicks >= W.dwellTicks) { s.mode = 'docked'; s.speed = 0; s.vx = 0; }
}
export function pauseRiver(s: RiverState) {
  if (s.mode === 'running') s.mode = 'paused';
}
export function resumeRiver(s: RiverState) {
  if (s.mode === 'paused') s.mode = 'running';
}
/** A standalone checkpoint parser; world transaction binding is a separate integration gate. */
export function restoreRiver(raw: unknown): RiverState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as RiverState;
  if (s.revision !== 1 || !Number.isSafeInteger(s.seed) || s.seed < 0 || s.seed > 0xffffffff
    || !['running', 'paused', 'docked', 'lost'].includes(s.mode)
    || !Number.isSafeInteger(s.tick) || s.tick < 0
    || !Number.isSafeInteger(s.hull) || s.hull < 0 || s.hull > 3
    || !Number.isSafeInteger(s.contactCooldown) || s.contactCooldown < 0 || s.contactCooldown > 120
    || !Number.isSafeInteger(s.berthTicks) || s.berthTicks < 0 || s.berthTicks > W.dwellTicks || s.berthTicks > s.tick
    || ![s.distance, s.x, s.vx, s.speed, s.heading].every(finite)
    || s.distance < 0 || s.distance > W.length || s.speed < 0 || s.speed > MAX_SPEED
    || Math.abs(s.heading) > .48 || Math.abs(s.vx) > 6.2
    || !Array.isArray(s.used) || new Set(s.used).size !== s.used.length
    || !Number.isSafeInteger(s.cargo) || s.cargo < 0) return null;
  const c = riverChannel(s.distance);
  if (Math.abs(s.x - c.centre) > c.halfWidth - .55 + 1e-8) return null;
  const course = new Map(riverObstacles(s.seed).map(i => [i.id, i]));
  // Array.some skips holes, which would become null when the saved record is serialized.
  for (const id of s.used) if (!course.has(id)) return null;
  if (s.used.filter(id => course.get(id)?.kind === 'cargo').length !== s.cargo) return null;
  if (s.mode === 'docked' ? !atBerth(s) || s.berthTicks !== W.dwellTicks || s.speed !== 0 || s.vx !== 0
    : s.berthTicks === W.dwellTicks || (s.berthTicks > 0 && !atBerth(s))) return null;
  if (s.mode === 'lost' ? s.berthTicks !== 0 || (s.hull !== 0 && s.distance !== W.length) : s.hull === 0 || s.distance >= W.length) return null;
  return { revision: 1, seed: s.seed, mode: s.mode === 'running' ? 'paused' : s.mode, tick: s.tick,
    distance: s.distance, x: s.x, vx: s.vx, speed: s.speed, heading: s.heading, hull: s.hull,
    contactCooldown: s.contactCooldown, berthTicks: s.berthTicks, used: [...s.used], cargo: s.cargo };
}

/** Necessary transition bounds for two structurally restored checkpoints.
 * Not a replay or anti-cheat proof. Distance includes legitimate downstream
 * drift; a resumed voyage may have an arbitrarily long sampling interval. */
export function riverCheckpointReachable(before: RiverState, next: RiverState): boolean {
  const elapsed = next.tick - before.tick;
  if (elapsed < 0) return false;
  const distance = next.distance - before.distance;
  // Per-step rounding tolerance for accumulated floating-point positions.
  const epsilon = elapsed * 1e-9;
  if (distance > elapsed * W.step * MAX_SPEED + epsilon ||
      distance < -elapsed * W.step * (CURRENT_BASE + CURRENT_AMPLITUDE) - epsilon ||
      next.berthTicks - before.berthTicks > elapsed) return false;
  // Every newly consumed non-cargo obstacle costs one hull point. Banks can
  // cause extra damage, so equality would reject legitimate voyages.
  const newDriftwood = next.used.length - before.used.length - (next.cargo - before.cargo);
  return newDriftwood <= before.hull - next.hull;
}
