# CI245 Latchford input review

The [actual world-browser job](https://github.com/madgercoin/madger/actions/runs/48230757187/job/148054925536) on source `03d2d3c36bd63c54909703ec45b2b863e7550f8a` completed WAY-01 and restored the saved Latchford arrival. It then failed the first measured settlement waypoint. The original result remains failed; no job was rerun.

## Observed failure

The first waypoint was the clear south-door approach from `[-120, -11, 0]` to `[-120, -5.2, 0]`. Eleven completed physical pointer pulses moved the character to `[-120, -5.442558462687658, 0]`. The final attempted pulse exhausted the existing 20-second waypoint budget while waiting for the released, settled observation. The reported timeout was 317 ms at `latchford-arrival-browser.cjs`'s release observation. The screenshot shows the character inside the Passage; no wall-crossing, lost quest or altered checkpoint was demonstrated.

Artifact `16250336235` is 1,733,347 bytes, SHA-256 `a8854ad28b02312c8ecac5a73aea8412f29ea4bfc74f806acf0df15ace80de01`. Its pointer receipts record trusted down/up events and increasing per-pulse observation overhead. The renderer was ANGLE/SwiftShader. All 164 consecutive retained settlement observations were accepted as fresh; their frame intervals averaged 157.311 ms, with a 116.7 ms minimum and 366.6 ms maximum. Resolution was already reduced to 0.55 for almost all samples. These are software-renderer observations, not physical-phone performance.

## Controller correction

The Latchford helper imposed a 45% travel target on top of the shared controller's conservative gain estimate. It now retains the existing Burrow controller's 65% target while still permitting very small analogue inputs for measured 1.2-metre doors. The original game physics, collision geometry, 10-centimetre waypoint precision, 20-second deadline, released-velocity threshold, exact stationary-save checks and two-second observation freshness gate are unchanged.

`scripts/fixtures/ci245-latchford-input-cadence.json` retains the eleven complete measured pointer spans, released-observation costs and frame intervals. The incomplete final pulse is excluded. A failing-first regression uses the actual production layout and locomotion with this recorded cadence; when more pulses are needed, it retains the last complete measured cadence explicitly.

In that counterfactual controller model, the old target remains 22.009 cm short after 19.633 seconds and twelve pulses. The corrected target reaches 9.623 cm from the waypoint after 16.123 seconds and ten pulses, at rest and inside the actual Passage. This model establishes the specific controller inefficiency; it does not replace a real browser run or prove a GPU optimization.

All sixteen Latchford observation/controller contracts and the three unchanged Burrow controller contracts passed in independent review. The next fresh real-input playthrough must still complete the original journey, measured room/quest scope and exact recovery checks. The slow software-renderer workload is tracked separately; this correction does not label it smooth or fast.
