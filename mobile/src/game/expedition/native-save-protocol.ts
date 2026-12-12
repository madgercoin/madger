/** A single Expedition record, with explicit native commit order. Legacy keys
 * remain untouched; neither game ticks nor wall clocks establish save recency. */
export const NATIVE_SAVE_KEY = 'madger-expedition-native-commit-v1';
export const NATIVE_SESSION_KEY = 'madger-expedition-native-session-v1';
export const NATIVE_SAVE_EVENT = 'madger-native-save-ack';
export const NATIVE_MESSAGE_LIMIT = 2 * 1024 * 1024;
export const NATIVE_PROFILE_LIMIT = 256 * 1024;
export const NATIVE_ACK_TIMEOUT_MS = 10_000;
export type SaveEnvelope = { version: 1; lineage: string; generation: number; payload: string };
export type SaveRequest = { type: 'save-profile'; version: 1; hostSessionId: string; sessionId: string; requestId: string;
  operation: 'write' | 'restore'; expected: string | null; envelope: string };
export type SaveAck = { version: 1; sessionId: string; requestId: string; envelope: string; ok: boolean };
type Storage = { getItem: (key: string) => Promise<string | null>; setItem: (key: string, value: string) => Promise<void> };
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const saveIdentity = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
export function profilePayload(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > NATIVE_PROFILE_LIMIT) return false;
  try { const record: unknown = JSON.parse(value); return object(record) && record.version === 1; } catch { return false; }
}
export function encodeEnvelope(value: SaveEnvelope): string {
  return JSON.stringify({ version: 1, lineage: value.lineage, generation: value.generation, payload: value.payload });
}
export function parseEnvelope(text: string): SaveEnvelope {
  if (typeof text !== 'string' || text.length > NATIVE_MESSAGE_LIMIT) throw Error('Invalid committed save');
  const value: unknown = JSON.parse(text);
  if (!object(value) || value.version !== 1 || !saveIdentity(value.lineage) ||
      !Number.isSafeInteger(value.generation) || (value.generation as number) < 1 || !profilePayload(value.payload)) {
    throw Error('Invalid committed save');
  }
  const envelope = value as SaveEnvelope;
  if (encodeEnvelope(envelope) !== text) throw Error('Noncanonical committed save');
  return envelope;
}
export function chooseEnvelope(native: string | null, local: string | null): string | null {
  const a = native === null ? null : parseEnvelope(native), b = local === null ? null : parseEnvelope(local);
  if (!a) return local;
  if (!b) return native;
  if (a.lineage !== b.lineage || (a.generation === b.generation && native !== local)) {
    throw Error('Conflicting committed saves; both records are retained');
  }
  return a.generation >= b.generation ? native : local;
}
export function chooseLegacy(native: string | null, local: string | null): string | null {
  // Compatibility policy only: a legacy local record is not asserted newer.
  if (profilePayload(local)) return local;
  if (profilePayload(native)) return native;
  if (native !== null || local !== null) throw Error('No supported legacy save; existing records are retained');
  return null;
}
export function parseSaveRequest(text: string): SaveRequest {
  if (text.length > NATIVE_MESSAGE_LIMIT) throw Error('Native save message exceeds the transfer limit');
  const value: unknown = JSON.parse(text);
  if (!object(value) || value.type !== 'save-profile' || value.version !== 1 || !saveIdentity(value.hostSessionId) || !saveIdentity(value.sessionId) ||
      !saveIdentity(value.requestId) || !['write', 'restore'].includes(value.operation as string) ||
      (value.expected !== null && typeof value.expected !== 'string') || typeof value.envelope !== 'string') {
    throw Error('Invalid native save request');
  }
  parseEnvelope(value.envelope);
  if (value.expected !== null) parseEnvelope(value.expected as string);
  return value as SaveRequest;
}
export function saveAcknowledgement(request: SaveRequest, ok: boolean): SaveAck {
  return { version: 1, sessionId: request.sessionId, requestId: request.requestId, envelope: request.envelope, ok };
}
/** Call only inside the host's existing serialized queue. The exact already
 * committed candidate is idempotent, including a write whose ACK was lost. */
export async function commitNativeSave(storage: Storage, request: SaveRequest): Promise<void> {
  const next = parseEnvelope(request.envelope), current = await storage.getItem(NATIVE_SAVE_KEY);
  if (current !== null) parseEnvelope(current);
  if (current === request.envelope) return;
  if (current !== request.expected) throw Error('Native save changed before commit');
  const previous = current === null ? null : parseEnvelope(current);
  if (previous ? (previous.lineage !== next.lineage || next.generation <= previous.generation ||
      (request.operation === 'write' && next.generation !== previous.generation + 1)) :
      (request.operation === 'write' && next.generation !== 1)) throw Error('Invalid native save generation');
  await storage.setItem(NATIVE_SAVE_KEY, request.envelope);
}

type Transaction = Pick<SaveRequest, 'operation' | 'expected' | 'envelope'>;
type ClientOptions = {
  legacyKey: string;
  initial: () => Record<string, unknown>;
  local: { getItem: (key: string) => string | null; setItem: (key: string, value: string) => void };
  post: (message: string) => void;
  listen: (receive: (ack: unknown) => void) => void;
  observe: (request: SaveRequest, mirrored: boolean) => void;
};
/** One active request. A timeout retains its exact candidate for reconciliation
 * before any newer in-memory payload can acquire the following generation. */
export function createNativeSaveClient(options: ClientOptions) {
  const pageId = `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let hostSessionId = '', sessionId = '', counter = 0, loaded = false, committed: string | null = null;
  let uncertain: Transaction | null = null, queue = Promise.resolve();
  let active: { request: SaveRequest; resolve: () => void; reject: (error: Error) => void } | null = null;
  options.listen(ack => {
    if (!active || !object(ack)) return;
    const { request } = active;
    if (ack.version !== 1 || ack.sessionId !== request.sessionId || ack.requestId !== request.requestId ||
        ack.envelope !== request.envelope || typeof ack.ok !== 'boolean') return;
    if (ack.ok) active.resolve(); else active.reject(Error('Android could not commit this exact save. Retry saving.'));
  });
  const transmit = async (transaction: Transaction) => {
    const request: SaveRequest = { type: 'save-profile', version: 1, hostSessionId, sessionId, requestId: `${sessionId}_${++counter}`, ...transaction };
    const message = JSON.stringify(request);
    parseSaveRequest(message); // Checks the entire encoded request, not just its profile.
    uncertain = transaction;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        if (active?.request !== request) return;
        clearTimeout(timer); active = null;
        if (error) reject(error); else resolve();
      };
      const timer = setTimeout(() => finish(Error('Android save confirmation timed out. Retry saving.')), NATIVE_ACK_TIMEOUT_MS);
      active = { request, resolve: () => finish(), reject: finish };
      try { options.post(message); } catch { finish(Error('Android save could not be sent. Retry saving.')); }
    });
    committed = transaction.envelope; uncertain = null;
    // Local storage is a mirror, never the acknowledgement of native durability.
    let mirrored = true;
    try { options.local.setItem(NATIVE_SAVE_KEY, committed); } catch { mirrored = false; }
    // Diagnostic logging is not part of the acknowledged commit. A missing
    // receipt remains missing for QA; it must not turn a durable save into a failure.
    try { options.observe(request, mirrored); } catch { /* best-effort evidence only */ }
  };
  const initialize = async () => {
    if (loaded) return;
    if (uncertain) { await transmit(uncertain); loaded = true; return; }
    const initial = options.initial();
    if (!saveIdentity(initial[NATIVE_SESSION_KEY])) throw Error('Native save session is unavailable');
    hostSessionId = initial[NATIVE_SESSION_KEY]; sessionId = `${hostSessionId}_${pageId}`;
    const read = (key: string) => {
      const value = initial[key];
      if (value !== null && typeof value !== 'string') throw Error('Invalid native storage transfer');
      return value;
    };
    const native = read(NATIVE_SAVE_KEY), local = options.local.getItem(NATIVE_SAVE_KEY);
    let chosen = chooseEnvelope(native, local);
    if (chosen === null) {
      const payload = chooseLegacy(read(options.legacyKey), options.local.getItem(options.legacyKey));
      if (payload !== null) chosen = encodeEnvelope({ version: 1, lineage: sessionId, generation: 1, payload });
    }
    if (chosen !== null) await transmit({ operation: 'restore', expected: native, envelope: chosen });
    loaded = true;
  };
  const serial = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  };
  return {
    getItem: () => serial(async () => {
      await initialize(); if (uncertain) await transmit(uncertain);
      return committed === null ? null : parseEnvelope(committed).payload;
    }),
    setItem: (payload: string) => serial(async () => {
      if (!profilePayload(payload)) throw Error('Unsupported or oversized Expedition save');
      await initialize();
      if (uncertain) {
        await transmit(uncertain);
        if (parseEnvelope(committed!).payload === payload) return;
      }
      const previous = committed === null ? null : parseEnvelope(committed);
      const next: SaveEnvelope = { version: 1, lineage: previous?.lineage ?? sessionId, generation: (previous?.generation ?? 0) + 1, payload };
      const envelope = encodeEnvelope(next); parseEnvelope(envelope);
      await transmit({ operation: 'write', expected: committed, envelope });
    }),
  };
}

/** Public, bounded evidence of the exact ACKed payload. No seed, whole profile,
 * storage key, write capability, or private inventory is exposed in logcat. */
export function nativeSaveObservation(request: SaveRequest, at: number, mirrored: boolean) {
  const envelope = parseEnvelope(request.envelope), profile = JSON.parse(envelope.payload);
  const journey = profile.riverJourney, state = journey?.state;
  let river: Record<string, unknown> | null = null;
  const fields = ['revision', 'tick', 'distance', 'x', 'vx', 'speed', 'heading', 'hull', 'contactCooldown', 'berthTicks', 'cargo'] as const;
  if (object(journey) && typeof journey.runId === 'string' && journey.runId.length <= 100 &&
      journey.routeId === 'WAY-03' && journey.courseId === 'way03-upstream-river' && object(state) &&
      ['running', 'paused', 'docked', 'lost'].includes(state.mode as string) && fields.every(key => Number.isFinite(state[key])) &&
      Array.isArray(state.used) && state.used.length <= 256 && state.used.every(Number.isSafeInteger)) {
    river = { runId: journey.runId, routeId: journey.routeId, courseId: journey.courseId, mode: state.mode };
    for (const key of fields) river[key] = state[key];
    river.used = [...state.used];
  }
  return { version: 1, sessionId: request.sessionId, requestId: request.requestId, lineage: envelope.lineage,
    generation: envelope.generation, operation: request.operation, at, mirrored, river };
}
