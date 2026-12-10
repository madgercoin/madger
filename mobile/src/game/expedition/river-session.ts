import { WAY03_RIVER, freshRiver, pauseRiver, restoreRiver, resumeRiver, riverObstacles, stepRiver, type RiverInput, type RiverState } from './river';

export const RIVER_STALL_MS = 400;
export type RiverPauseReason = 'ready' | 'user' | 'background' | 'graphics' | 'save' | 'stall' | null;

/** Shared fixed-step lifecycle. No route or persistent reward can be changed here. */
export class RiverSession {
  private state: RiverState;
  private readonly course;
  private remainder = 0;
  private last: number | null = null;
  private active = true;
  private reason: RiverPauseReason = 'ready';
  constructor(seed: number, checkpoint?: unknown) {
    const s = checkpoint === undefined ? freshRiver(seed) : restoreRiver(checkpoint);
    if (!s || s.seed !== seed) throw Error('River checkpoint identity mismatch');
    this.state = s;
    this.course = riverObstacles(seed);
    pauseRiver(s);
    if (s.mode !== 'paused') this.reason = null; else if (checkpoint !== undefined) this.reason = 'user';
  }
  snapshot(): RiverState { return { ...this.state, used: [...this.state.used] }; }
  get pauseReason() { return this.reason; }
  get mode() { return this.state.mode; }
  pause(reason: Exclude<RiverPauseReason,null> = 'user') {
    if (this.state.mode === 'running') {
      pauseRiver(this.state);
      this.reason = reason;
    }
    this.remainder = 0; this.last = null;
  }
  resume() {
    if (!this.active || this.state.mode !== 'paused') return false;
    resumeRiver(this.state); this.reason = null;
    this.remainder = 0; this.last = null;
    return true;
  }
  setActive(value: boolean) {
    this.active = value;
    if (!value) this.pause('background');
  }
  /** Frame time never earns distance by itself. Reject stalls before integrating
   * any elapsed time rather than silently dropping dangerous gameplay steps. */
  advance(now: number, input: RiverInput) {
    if (!this.active || this.state.mode !== 'running') return 0;
    if (!Number.isFinite(now) || now < 0) { this.pause('stall'); return 0; }
    const previous = this.last; this.last = now;
    if (previous === null) return 0;
    const elapsed = now - previous;
    if (elapsed < 0 || elapsed > RIVER_STALL_MS) { this.pause('stall'); return 0; }
    this.remainder += elapsed / 1000;
    let steps = 0;
    while (this.remainder + 1e-12 >= WAY03_RIVER.step && this.state.mode === 'running') {
      stepRiver(this.state, input, this.course);
      this.remainder = Math.max(0, this.remainder - WAY03_RIVER.step); steps++;
    }
    if (this.state.mode !== 'running') { this.remainder = 0; this.last = null; }
    return steps;
  }
}
