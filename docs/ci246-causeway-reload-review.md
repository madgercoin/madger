# CI246 causeway reload observation

[Mobile CI246](https://github.com/madgercoin/madger/actions/runs/48245788116), [world-browser job148104888299](https://github.com/madgercoin/madger/actions/runs/48245788116/job/148104888299), tested head `7035286f27e66917f4cd411e8553e80ffa490261` through merge `a5ad4e93e6dc717f6bc6f3d4dc5a480699f91d82`. Its original result remains **failed**. The correction below has focused contract evidence; a corrected real-input run is still required.

## Completed gates and exact failure

WAY-01 won once in 91.646846865 seconds. The full Latchford scope passed: five measured rooms, both exterior doors, exact stage2 cold restoration, the ten-coin quest reward once, and exact atlas reentry. Its retained movement records include 188 trusted physical joystick pulses across 15 waypoints. The former first-waypoint undertravel failure did not recur in this attempt.

WAY-02 then recorded one LEFT and three confirmed BARRICADE jumps. Its planned pause at distance383.5200018267857 had score1150, fourteen earned coins, health3 and 34 used IDs. The accepted pause draw was 91.861592ms old including observation transport. A subsequent new document produced a same-run paused PBR draw, frame1/context1, at document time2290.6ms.

The test sampled that restored draw at document time4567.1ms, with 2.346387ms transport. Its age was **2278.846387ms**, exceeding the unchanged **2000ms** rule. `validateWay02Observation` stopped at `Actual completed draw is stale`, before the after-reload full checkpoint and exact progress proof could be retained. The brief failed observation is not reconstructed into an unobserved successful restore.

The original paused and failure PNGs both show383m,1150score, three hearts and the saved-recovery dialog. Console errors, bad requests and stall warnings are empty. These facts establish the observed state and failed timing boundary, not complete recovery acceptance.

## Correction and verification

The production runner deliberately draws unchanged paused geometry once. The previous test waited for network idle, the visible safe dialog and that paused draw, then installed two read-only observers before sampling it. The retained evidence does not partition the delay among these operations, so network idle alone is not identified as the measured cause.

The corrected test reloads to **DOMContentLoaded**, installs the existing journey/performance observers immediately, and then waits for the same visible safe dialog and same-run paused PBR predicate before taking the validated observation. This removes avoidable waiting and observer setup after the one-shot paused draw. It changes no production rendering, checkpoint, position, inventory, input, camera or clock.

The original 90-second startup waits, two-second actual-draw/transport limits, single-attempt 180-second journey deadline, full opaque checkpoint digest and exact rendered-state comparisons remain unchanged. No new draw is forced and no diagnostic timestamp is refreshed.

Two focused contracts execute the actual production QA reload block using a one-shot paused frame and a synthetic unrelated network tail. Only the fixture's draw/sampling/RPC times are actual CI evidence; DOM/dialog scheduling in the contract is explicitly synthetic. The original sequence failed with the same stale-draw error. After the correction, all17 WAY-02 browser contracts pass, including rejection when the completed frame really becomes stale. Existing cold-document, board identity, full checkpoint, earned-only inventory and once-only banking assertions still run.

## Immutable evidence

| Retained evidence | Identity |
| --- | --- |
| [Original artifact16257555936](https://github.com/madgercoin/madger/actions/runs/48245788116/artifacts/16257555936) | 5,553,202 bytes;21 members; SHA256 `18e5bd94e79955ca28af4ac194190a60c4edce533855f057df35cd9da56520c3` |
| Original report | SHA256 `bef269f87c60ddb8a60f5fabb57c428f082fd05007129620f2bc73e4a40fb062` |
| Original job log | SHA256 `82d0f5cf78d9b84a815851d1856cd259562f1df3a0f8ec4bbba4c962113b7460` |
| Exact retained timing fixture | `mobile/scripts/fixtures/ci246-way02-paused-reload.json` |

All original ZIP members and CRCs passed verification. The complete originals, review, failing-first log and corrected contract log remain in the development evidence under `native-analysis/ci246/world-browser`.

The actual graphics string identifies SwiftShader. The separate `software:false` report field is the explicit launch-option toggle, not proof of a hardware GPU. The397 pre-reload causeway snapshots retained396 observed completed-draw intervals, mean87.869697ms, range81.3–105.2ms, at ratio.5184. They are callback/submission observations, not GPU completion, presented FPS or phone benchmarks. The restored document has no accepted running metrics because the attempt ended while paused. Its live-river PNG does not clearly resolve an individual pavement hole.

The original failed CI attempt, earlier Windows browser pass and separately tested source3909 Android preview remain distinct. This QA correction neither changes those results nor establishes acceptance for a newer APK.
