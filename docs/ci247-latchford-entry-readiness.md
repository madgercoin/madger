# CI247 Latchford native entry readiness

## Original evidence and actual result

The frozen Windows native attempt3 used the original [Mobile CI247 artifact](https://github.com/madgercoin/madger/actions/runs/48254753057), authored head `ddc2fb73b03b7c67b00e2a39f0e8774ecb0a42c9`, embedded merge `926f9ef3e7ae254d5795d8c893e0a5b640971b51`, and QA `87a41ec1648b9ba437e0f6faa79c7917cf47a907`. The APK SHA-256 is `9ad6f9abe75320f3cbb7ec768bcc08ec6f30d1eac14aa349086d78d2bd4ed392`.

That attempt **failed** on December 9, 2026 at 23:20:59 UTC. Full Expedition and Classic passed in 173.437 seconds. The separate world child failed after 720.094 seconds; it was not a deadline timeout. One actual WAY01 victory took 93.641 seconds. The world chain then verified cold arrival, the measured south entrance, exact stage-2 restoration in a new app PID and renderer, all five Accord rooms and the north exterior exit.

Arrival completion and the repeated already-recorded interaction were observed, but the subsequent settlement reentry failed before the aggregate reward-once check and atlas reentry. WAY02 and Kitchen were not reached. The failed run remains failed; a source correction or fixture replay does not provide new runtime acceptance.

The original traceback identifies `run` calling `enter_settlement`, then its bounded `wait_settlement`, `read_settlement_frame`, and `validate_settlement_frame`. The validator rejected the first completed draw of the new settlement renderer because its count was one. The next retained draw arrived 53 ms later with count five.

| Retained observation | First new-session draw | Next retained draw |
| --- | --- | --- |
| Timestamp | 1796858457843 | 1796858457896 |
| App PID | 9423 | 9423 |
| Scene session | `latchford-mxgr4qxc-0jx0eqn8` | Same |
| Completed draws | 1 | 5 |
| Objective / room | Stage 4 / Passage | Same |
| Position | `[-119.9447481334992, -5.1232641423348575, 0]` | Exact match |
| Footprints / exterior doors | 49 / 98 | Same |
| Draw calls / triangles | 65 / 56,756 | 64 / 56,744 |

Both snapshots have zero input and velocity, positive submitted geometry, and matching current/rendered state. An independent replay of the frozen original validator rejects the first snapshot solely on its minimum-frame predicate and accepts the next. The rejected live upper-clock receipt was not separately retained because the original code assigned its observation only after validation. The fixture preserves the actual log records and their provenance; structural replays align the clock to each receipt and separately test freshness failures.

The original failure archive is `CI247-native-attempt3-original-failure-evidence.zip`, 18,269,699 bytes, SHA-256 `5c5b92e7a96bec8bc94ab85f03f0aac69ad4af9a8d629ff1a83a5ec1c209e76d`. Its 121 members preserve 113 original files and separate derived notes. Original report SHA-256: `2c62a489b6c4cd73b6e546d08b56805d74be7da5277efeedf86d023d56269257`. Controller report SHA-256: `17c14a7a2e3946deb6552ae9e663dde7cc497ca76a7677bea7c5d9e73887bfdc`. All authored inputs, the artifact and exact APK remained unchanged. No application crash markers were recorded.

## Narrow QA correction

The core correction was independently preserved as `4f486f9b614a3b6aea605bed5bd6d590cd688a2e`, directly on QA `87a41ec`. This follow-up keeps that reviewed entry classifier and wait implementation unchanged. It adds diagnostic receipts, defensive copies of accepted observations, and supplemental contracts.

`validate_settlement_frame` still rejects a one-frame observation during ordinary live validation. After every other existing validation has passed, it classifies that specific condition as `SettlementFirstDrawPending`, an `AssertionError` subclass. Zero, negative, noninteger or boolean counters; invalid geometry, stage, room or position; current/drawn disagreement; stale/future timestamps; and wrong scene identity remain failures.

Only the explicit new-settlement entry wait catches that classified condition. It pins the observed PID and new scene session, preserves the pending raw receipt, and waits within the existing 90-second entry deadline. Acceptance still requires a later valid completed draw with count at least two and a newer render timestamp from that same PID/session. A changed current PID set, a changed first draw, or any other validation failure stops the test. The ordinary movement and stationary observers keep their strict behavior.

The reader now retains each selected raw candidate and its actual upper-clock value before validation, so a future assertion has its direct receipt in the original report. This diagnostic field is not accepted gameplay evidence. Outgoing-scene exclusion applies only until the new pending scene is pinned. The existing visible loading-overlay check, later visible post-overlay draw, actual input, exact saves/reentry, reward, route, freshness and controller deadlines remain intact. No app, renderer, dependency, APK or gameplay input changes are included.

## Verification and remaining acceptance

The test fixture in `mobile/scripts/fixtures/latchford-ci247-first-entry-draw.json` contains the original first and fifth completed draw records. The unchanged original production reader/entry path reproduced the exact assertion before the correction. The preserved core has seven focused contracts; eleven supplemental contracts exercise that real record pair plus invalid geometry, stale/future or mismatched snapshots, changed/foreign PID and scene, unchanged default rejection, nonadvancing timestamps, retained rejected receipts and upper clocks, and the existing deadline. They also reject a known outgoing record after the new session is pinned and ensure returned live state cannot mutate recorded evidence. The new entry succeeds with one entry tap and still reaches the original visible-scene capture.

The combined native world, Kitchen and foreground-observation contract suite passes 192 tests. These are source/contract results. Windows native attempt4 was independently frozen on exact core `4f486f9`, with original CI247 product and APK identities, and launched once at 23:45:06 UTC. It does not include this diagnostic follow-up. Its result must be assessed from its own complete retained reports; these source contracts provide no native acceptance claim. Physical-phone testing and the separate Linux software-graphics gates remain distinct.
