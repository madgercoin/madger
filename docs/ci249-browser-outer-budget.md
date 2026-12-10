# CI249 linked-world browser outer budget review

Source: 25d2d6b6444ef4b2104a5336ecd68ab92aba6f47; [CI249](https://github.com/madgercoin/madger/actions/runs/48433064049), [linked-world job](https://github.com/madgercoin/madger/actions/runs/48433064049/job/148766251041), [retained artifact](https://github.com/madgercoin/madger/actions/runs/48433064049/artifacts/16349861639).

The independently retrieved artifact report.json is 3,903,130 bytes, SHA-256 9836b4c31f75d6adb472520c97fcb917c94884cc5f5ae7bb07b1ff4a8d232abf. It records synthetic checkout 29c0a1aa760674ccf5dc4abe5bf89159fdec6d52 and the HTML digest dbbfb9d615669e62fed9f8d778a16820e1f985cd05a9715679e7a3a06ea75d07; this is not a full export provenance check. The original artifact remains unchanged.

| Original UTC milestone | Timestamp |
|---|---|
| Runner first log | Dec 9 23:46:03.926 |
| Browser report started | 23:46:50.405 |
| Latchford scope started | 23:50:46.095 |
| Latchford PASS | 23:55:02.631 |
| WAY02 PASS | 23:56:58.330 |
| Kitchen scope started | 23:56:58.347 |
| Cancellation logged | Dec 10 00:01:15.926 |
| Cleanup last log | 00:01:18.538 |

Report status remains FAIL without a completedAt; Latchford and WAY02 are PASS. Kitchen retains 31-kitchen-one-earned-reward.png and stage 5, with 38 to 48 coins, two checks and one reentry; final atlas/reentry and aggregate completion were not recorded. Root errors, badRequests and stallWarnings are empty. No gameplay assertion was retained. The timing strongly supports exhaustion of the outer job allowance, but the cancellation actor was not identified.

Measured setup 46.479 s + browser prefix to Kitchen 607.942 s + unchanged full Kitchen allowance 360 s + observed post-cancellation cleanup 2.612 s = 1,017.033 s (16 min 57.033 s). The prior 900 s cap cannot accommodate that observed prefix plus the permitted Kitchen scope. A bounded 1,200 s (20 min) outer job allows 182.967 s reserve for variable startup, completion and artifact handling, rather than an unbounded timeout. This is a measured planning budget, not a guarantee for every runner. The 180 s WAY01 and WAY02 journey caps, six-minute Kitchen cap, all freshness/input/geometry/save checks, one required invocation, fail-fast native scripts, publication dependencies and artifact retention remain unchanged. The two actual journey durations were 91.788 and 101.821 s; this calculation does not relax either limit.

All six workflow contract tests passed under Ubuntu WSL, including native inert-shell failure-propagation subcases and the new browser internal-deadline contract. No browser or emulator gameplay was rerun and the failed original is not relabelled.

CI249 APK job subsequently passed, artifact 16350530491 (315,448,779 archive bytes, advertised SHA-256 723d0fc29d850e358e355e861b61b4bd23535c355773db32ad410d274d4081ee); not independently downloaded or accepted here. Both Linux native jobs failed: lavapipe stale foreground heartbeat (>2 s), SwiftShader offline device and missing authored PBR proof. QA144 failed during exact APK source inspection before emulator input. Those failures remain open. No APK selection, dependencies, security fixtures, product code, or production publishing changes are included.
