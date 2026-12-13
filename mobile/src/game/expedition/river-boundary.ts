import { restoreRiver, type RiverState } from './river';
import type { createExpeditionStore } from './profile';

type Store = Pick<ReturnType<typeof createExpeditionStore>, 'getSnapshot' | 'saveRiverCheckpoint' | 'finishRiver' | 'flush' | 'retry'>;

/** The mounted voyage owns a boundary for its lifetime. A failed terminal
 * write may remove the in-memory intent before becoming durable; only an
 * exact terminal state previously verified by this boundary can be retried. */
export function createRiverBoundary(store: Store, runId: string) {
  let terminalAttempt: RiverState | null = null;
  const same = (a: unknown,b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return async (state: RiverState, settle: boolean, retryTerminalWrite = false): Promise<boolean> => {
    const expected = restoreRiver(state);
    if (!expected || state.mode === 'running') return false;
    const terminal = expected.mode === 'docked' || expected.mode === 'lost';
    if (settle && !terminal) return false;
    const matchesSettlement = (current: ReturnType<Store['getSnapshot']>) =>
      current.ready && !current.saving && terminal && same(terminalAttempt, expected) &&
      !current.profile.riverJourney && current.profile.completedIds.includes(runId) &&
      (expected.mode === 'docked'
        ? current.profile.world?.at === 'millmere' && current.profile.riverArrival?.runId === runId &&
          current.profile.riverArrival.report.berth.x === expected.x &&
          current.profile.riverArrival.report.berth.distance === expected.distance &&
          current.profile.riverArrival.report.berth.dwellTicks === expected.berthTicks
        : current.profile.world?.at === 'reedbank');
    await store.flush();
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
      if (!written || !current.ready || current.saving || current.error ||
          current.profile.riverJourney?.runId !== runId ||
          !same(current.profile.riverJourney.state, expected)) return false;
      if (!settle) return true;
      terminalAttempt = expected;
      const finished = await store.finishRiver(runId);
      await store.flush();
      current = store.getSnapshot();
      if (!finished) return false;
    }
    return !current.error && matchesSettlement(current);
  };
}
