import { restoreRiver, type RiverState } from './river';
import { settleRiverJourney } from './river-journey';
import type { createExpeditionStore, ExpeditionProfile } from './profile';

type Store = Pick<ReturnType<typeof createExpeditionStore>, 'getSnapshot' | 'saveRiverCheckpoint' | 'finishRiver' | 'flush' | 'retry'>;

/** A running voyage may continue while periodic writes drain, but a paused
 * voyage must own its exact durable checkpoint before propulsion can resume.
 * Cold-loaded normalized checkpoints satisfy this gate without a rewrite. */
export function riverInputBlocked(saved: ReturnType<Store['getSnapshot']>, runId: string, state: RiverState): boolean {
  const journey = saved.profile.riverJourney;
  if (!saved.ready || saved.error || saved.profile.checkpoint || saved.profile.world?.journey ||
      !journey || journey.runId !== runId || journey.state.seed !== state.seed) return true;
  if (state.mode === 'running') {
    // A running surface may be ahead of a periodic save, never behind it.
    // A terminal checkpoint or a different same-tick pose retires that surface.
    const checkpoint = journey.state;
    return checkpoint.mode !== 'paused' || checkpoint.tick > state.tick ||
      (checkpoint.tick === state.tick && JSON.stringify(checkpoint) !== JSON.stringify({...state, mode: 'paused'}));
  }
  return state.mode !== 'paused' || saved.saving ||
    JSON.stringify(journey.state) !== JSON.stringify(state);
}

/** Recovery is confirmed only by the exact normalized checkpoint, after the
 * queue has drained. A successful older write is not a receipt for a newer
 * profile, and a cleared error alone must not release the recovery controls. */
export function riverCheckpointConfirmed(saved: ReturnType<Store['getSnapshot']>, runId: string, state: RiverState): boolean {
  const expected = restoreRiver(state), journey = saved.profile.riverJourney;
  return Boolean(expected && saved.ready && !saved.saving && !saved.error &&
    !saved.profile.checkpoint && !saved.profile.world?.journey &&
    journey?.runId === runId && JSON.stringify(journey.state) === JSON.stringify(expected));
}

/** A drained, unconfirmed stationary checkpoint needs explicit recovery even
 * when a retired graphics callback can no longer report its rejected write.
 * An absent terminal journey may instead belong to the terminal receipt path. */
export function riverCheckpointRecoveryNeeded(saved: ReturnType<Store['getSnapshot']>, runId: string, state: RiverState): boolean {
  if (saved.saving || state.mode === 'running') return false;
  if ((state.mode === 'docked' || state.mode === 'lost') && !saved.profile.riverJourney) return false;
  return !riverCheckpointConfirmed(saved,runId,state);
}

/** The mounted voyage owns a boundary for its lifetime. A failed terminal
 * write may remove the in-memory intent before becoming durable; only an
 * exact terminal state previously verified by this boundary can be retried. */
export function createRiverBoundary(store: Store, runId: string) {
  // Capture the transaction-owned fields before the store begins settlement.
  // Preferences may change independently; they are not an arrival receipt.
  const progress = (p: ExpeditionProfile) => JSON.stringify({
    world: p.world, completedIds: p.completedIds, checkpoint: p.checkpoint,
    riverArrival: p.riverArrival,
  });
  let terminalAttempt: { state: RiverState; progress: string } | null = null;
  const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return async (state: RiverState, settle: boolean, retryTerminalWrite = false, isCurrent: () => boolean = () => true): Promise<boolean> => {
    // Retired owners may drain a submitted write, but cannot start another
    // checkpoint, settlement, or terminal retry after an awaited receipt.
    if (!isCurrent()) return false;
    const expected = restoreRiver(state);
    if (!expected || state.mode === 'running') return false;
    const terminal = expected.mode === 'docked' || expected.mode === 'lost';
    if (settle && !terminal) return false;
    const matchesSettlement = (current: ReturnType<Store['getSnapshot']>) =>
      isCurrent() && current.ready && !current.saving && terminal && terminalAttempt !== null &&
      same(terminalAttempt.state, expected) && !current.profile.riverJourney &&
      progress(current.profile) === terminalAttempt.progress;
    await store.flush();
    if (!isCurrent()) return false;
    let current = store.getSnapshot();
    // An explicit Retry after a terminal write failure must rewrite the
    // already-settled profile, not attempt to checkpoint a removed journey.
    // Never settle or retry an unrelated profile from this recovery path.
    if (retryTerminalWrite) {
      if (!settle || !matchesSettlement(current)) return false;
      if (current.error) {
        await store.retry();
        await store.flush();
        current = store.getSnapshot();
      }
      return !current.error && matchesSettlement(current);
    }
    if (!current.ready || current.saving || current.error) return false;
    if (current.profile.riverJourney?.runId === runId) {
      // Even a matching in-memory checkpoint is not a durable ACK. The store
      // coalesces identical exact payloads; a cold load has no cached receipt.
      const written = await store.saveRiverCheckpoint(runId, expected);
      await store.flush();
      current = store.getSnapshot();
      if (!isCurrent() || !written || !current.ready || current.saving || current.error ||
          current.profile.riverJourney?.runId !== runId ||
          !same(current.profile.riverJourney.state, expected)) return false;
      if (!settle) return true;
      const result = settleRiverJourney(current.profile, current.profile.riverJourney, runId);
      if (!result) return false;
      terminalAttempt = { state: expected, progress: progress({
        ...result.profile,
        ...(result.report ? { riverArrival: { runId, report: result.report } } : {}),
      }) };
      const finished = await store.finishRiver(runId);
      await store.flush();
      current = store.getSnapshot();
      if (!finished) return false;
    }
    return !current.error && matchesSettlement(current);
  };
}
