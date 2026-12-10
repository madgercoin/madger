# WAY-02 observer timeout telemetry

CI251 (`48591057199`, job `149312614480`) failed before the Travel to
Reedbank input. The retained WAY-02 baseline and screenshot 16 exist, while
`departureInput`, a new run ID and all WAY-02 observations are absent. The
source ordering places the failed two-second operation at journey observer
installation. This is distinct from the earlier returned-but-stale paused
causeway draw. The retained evidence does not establish the underlying cause.

This QA-only change adds bounded host telemetry to WAY-02 journey and
performance observer install, read and disposal calls. Each record labels the
operation and retains its original timeout, monotonic host start and elapsed
time, and outcome. If the existing timer actually fires, its observed elapsed
time and lateness relative to that timeout are recorded separately. A late
browser result cannot replace the timeout outcome. Original thrown objects,
the timeout error text, and the maximum 2,000 ms guard remain authoritative.

The report retains the most recent 128 operations and 32 existing Playwright
page lifecycle events, with discarded counts. Main-frame navigation, document
load, page crash and page close events are observed without requesting a CDP
session, executing extra page queries or capturing URLs. These are observed
page events, not proof of an execution-context transition. Telemetry uses
existing report writes; it does not add a synchronous file write to every
observer read. Its own listener or timing-sink failures cannot replace an
acceptance result or the original transport failure.

No browser inputs, draw freshness rules, startup/recovery budgets, application
code, APK bytes or source selection change. There are no retries. This change
does not fix or reclassify the unknown runtime cause, and it does not supply
native or browser acceptance for the frozen build-37 APK.

The focused mocked contracts in `test-visible-road-input.cjs` exercise the
actual deadline helper with controlled host time, unchanged timeout/error
behavior, bounded retention, listener cleanup, and the actual WAY-02 caller's
pre-departure failure path. They require no browser, emulator, build or
dependency installation:

```text
node --test scripts/test-visible-road-input.cjs scripts/test-way02-browser-continuation.cjs
```

Further cause attribution may still need browser-side entry/exit timing or a
protocol trace. This patch deliberately records only lightweight host timing
and already emitted page lifecycle events.
