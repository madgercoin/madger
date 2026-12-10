# Native Expedition save acknowledgement — 10 December 2026

## Observed problem

Build 37's separately labelled river helm diagnostic paused at tick 328 and directly cold-restored the same run at tick 0. All other exposed saved river fields matched. The diagnostic remains failed; its immutable report is `river-helm-diagnostic-attempt1/native/diagnostic/report.json` (SHA256 `cefec20b026574613247bcc37046416e20590bbf249fabcc3c184fbc22b89284`). This source correction does not change that result or the delivered build 37 APK.

The previous web adapter completed after the WebView localStorage promise and sent the native backup without waiting for acknowledgement. Startup preferred an existing local legacy key. This did not expose an exact native completion boundary or establish order between differing copies. The retained evidence does not independently prove which storage layer produced the old tick.

## Correction

The native path now stores a canonical whole-profile envelope under `madger-expedition-native-commit-v1`. Its lineage and safe-integer generation establish order without comparing river ticks, currency, or wall time. Migration preserves both existing raw `madger-expedition-3d-v1` legacy records.

Legacy-only initialization retains local-first compatibility when that record is supported, otherwise uses the supported native record. This is not a recency claim. Unsupported originals remain untouched. Malformed versioned records, different lineages, or equal-generation different payloads fail closed. A higher valid local envelope is repaired to native before initialization completes; a higher native envelope supersedes its stale local mirror.

One client request at a time passes an exact expected prior envelope and candidate to the serialized native queue. The queue survives screen remounts, and initial reads wait it. Android acknowledges after AsyncStorage completes, or when the exact candidate is already committed. An exact idempotent retransmission reconciles a lost acknowledgement before a later in-memory payload obtains the next generation. Late, duplicate, wrong-payload, old-host, and other-page acknowledgements cannot complete a successor. A timeout rejects after 10 seconds without advancing client state.

The native view returns a fixed JSON event and retains early responses until document load. No debugger switch, arbitrary evaluation property, general storage bridge, dependency, package identity, or signer change is introduced. Both sides enforce the existing 2 MiB encoded-message ceiling; profile strings are capped at 256 KiB, and oversized fully escaped requests reject before dispatch.

The local mirror updates only after native acknowledgement. If mirroring fails, native remains authoritative and the observation records `mirrored: false`. Browser-only storage retains its original adapter. The existing browser receipt fixture explicitly mocks the new bridge with the production protocol; its in-memory ACKs never constitute Android durability evidence.

## Player state and evidence

Normal river Pause shows Saving while writes remain pending and Saved only when the queue has completed, no save error is present, and the saved snapshot exactly equals the paused session. A rejected checkpoint pauses a running session, blocks helm input, and exposes an exact-save retry. Disposed callbacks cannot update the old view.

`MADGER_NATIVE_SAVE_ACK` exposes request/page session, lineage, generation, operation, acknowledgement time, mirror result, and bounded public river fields from the exact accepted payload. It omits seed and whole profile. It is completion evidence, not a rendering heartbeat or mutation API. Native acceptance must still authenticate the current PID, actual rendered frame freshness, input provenance, and exact cold state.

## Verification

The selected native-host/protocol and river suites passed **57 tests**, with no failures, cancellations, skips, or pending tests. Coverage includes delayed/rejected writes, a native commit completing after timeout followed by exact reconciliation and a newer payload, stale ACKs, ordering/conflicts, legacy preservation, mirror failure, remounts including legacy retries, fully escaped message limits, truthful Pause feedback, rejected running checkpoints, and tick 328 returning through a new client despite stale local data.

Full mobile typecheck, targeted ESLint, and diff check passed. The isolated locked install changed no dependency metadata. Evidence is under `C:\madger-qa\openways-20261210\native-save-ack-cpu`; final gate receipt SHA256 `49b6964c98f5f014a81d7a3de8173a8a4be7c509b538001e92292a636cb0835c`, test log SHA256 `e9982f1066a73cb6e37679bbf2f14777fc1e6f9ec3b2fec2935e3caca366e873`.

The final standalone command explicitly names all three test files; it also passes 57 tests. Its log SHA256 is 562fbc41080f3cce551c9096cf9eeb28ff9de915a59e3e4a632ec3df77b3380f and receipt SHA256 is 6ac64f3ad77460652f037de85db84ace25674b530b71006a66fb1976e6fe16ab. The browser fixture passes Node syntax checking; no browser was launched. Integration registers the standalone protocol test in the standard release gate.

This correction has independent source review and CPU evidence. Android compilation, a new APK, and actual native cold-restart acceptance remain required before claiming verification on Android.
