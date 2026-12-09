# Latchford static-instance culling review

## Observed problem and unchanged baseline

[Mobile CI245](https://github.com/madgercoin/madger/actions/runs/48230757187) retained an actual Latchford browser failure on ANGLE/Vulkan SwiftShader at 430 × 920. Its 164 consecutive settlement observations averaged **157.311 ms** in the reported raw callback interval (`frameMs`); 163 observations were already at the existing minimum pixel ratio of 0.55. The player reached the Accord Passage, but the original first-waypoint deadline expired. This establishes slow rendering during that interval and a separate input-convergence failure; it does not isolate the CPU, WebGL submission or GPU presentation cost.

The retained report is `native-analysis/ci245/world/files/report.json`, SHA-256 `1911ebef26b727e0a7daf04c8a8678aa7339418cc61f2b70dcc2e6a2ac638dcb`. The independent inventory and review are `native-analysis/ci245/latchford-workload-review.{md,json,mjs}` in the development evidence workspace.

The immutable runtime comparison baseline remains game source **3909a48ce9225fc5b8614f03ac519dab46d9f661**. Its `latchford-scene.mjs` SHA-256 is `27abdb83e17dc2c1b7d0c2abf50effbb5521a72582f222d8ff80ae589d1c74dc`. Later QA-only changes are separate from that exported game source.

## Bounded implementation

Only the seven existing opaque static instance batches participate. The culler retains all **3,504 original transforms** and every per-instance color, and leaves the original geometry, materials and complete aggregate bounds intact. Each original instance gets a sphere enclosing its transformed geometry bounding box, enlarged outward by **0.5 m**. An instance is omitted only when that complete conservative bound lies outside a current camera frustum plane. This is camera clipping, with no occlusion rejection or distance-based content reduction.

The current camera world/view/projection state is updated before the actual scene draw. Changed views compact visible instances in their original order, always copying from retained originals. A changed parent/world transform refreshes the corresponding bounds. Rotation or reentry can therefore expose every original instance again. An unchanged selection causes no additional instance-buffer upload. Invalid projection data restores all instances rather than discarding geometry. The culler owns only CPU copies; the existing scene teardown still owns all GPU mesh, geometry, material and texture disposal.

The existing hero and shadow, camera settings, resolution adaptation, ground mesh, all Accord walls, animated notices, signs, furniture, collisions and recovery behavior are unchanged. In particular, the 14 opaque lower-wall meshes and 14 independently sorted translucent upper-wall meshes remain separate. No wall merge is included.

## Reproduced geometry inventory

These are counts from actual production Three geometry and the unchanged camera poses, **without a WebGL context**. They are not measured frame-time improvements or a visual acceptance result.

| Existing static batch | Original instances | Courtyard submitted | Doorway submitted |
| --- | ---: | ---: | ---: |
| Paving | 16 | 2 | 2 |
| Building shells | 48 | 2 | 2 |
| Roofs | 48 | 2 | 1 |
| Timbers and sills | 1,734 | 24 | 0 |
| Windows | 1,538 | 20 | 0 |
| Closed door panels | 96 | 4 | 0 |
| Refuge mats | 24 | 12 | 2 |

| Actual source pose | Original scene triangles | Culled scene triangles | Original → culled draw calls |
| --- | ---: | ---: | ---: |
| Courtyard, local `[-120, -11, 0]` | 98,936 | 57,956 | 71 → 71 |
| Accord doorway, local `[-120, -5.44, 0]` | 98,402 | 56,720 | 67 → 64 |

The original hero plus shadow remains **52,682 triangles** at both poses. The static source contains 41,760 triangles across all original instances; none of those source instances is deleted. This implementation's candidate counts differ slightly from the initial review's estimate because its sphere encloses the transformed geometry box directly, rather than enlarging the geometry's sphere by the maximum matrix scale. Both methods are conservative; the implemented bounds are tighter for long, thin instances such as pavement.

## Completed contract verification

`node --test scripts/test-latchford-static-culling.mjs` passes **10/10** focused contracts. The tests pin every original batch's geometry/index/matrix/color bytes recorded before this change, reproduce both unchanged baseline workloads, and verify conservative six-plane and near-plane behavior, offscreen-to-visible restoration, unchanged-view upload avoidance, parent-transform updates, invalid-camera recovery and disposal ownership. An independent geometry-plane oracle checks the actual source vertices across 32 camera/viewport poses and rejects any omitted potentially intersecting instance.

The original texture lifetime suite passes **4/4**. After adding the culling contracts to `test:expedition`, the integrated command passed 263 contracts with the same two existing opt-in skips, followed by all three selected minimum-scenery contracts. Scene syntax and whitespace checks pass. Independent source review also compared the complete source3909 builder body and found it byte-identical after excluding the new returned culler.

The layout and canonical source bytes remain pinned:

| Source | SHA-256 |
| --- | --- |
| `latchford-layout.mjs` | `b18020744ab472e0ebfadb18e4c2c3270200157ebc313c482cd43f0b8ba43c92` |
| `canon/latchford-3.0.json` | `5231e758f6fc3fd4975a90c3a35c1491ee55c6b5409b83ebf85b8e332b6eaed5` |

All 49 measured building footprints, 98 recorded exterior doors and the original Accord collision plan remain unchanged.

## Completed single-backend runtime comparison

One Windows Chrome/SwiftShader attempt completed at **2026-12-09 06:26:35.643557 UTC**, after 353.172 seconds, with child exit zero. The original real-input Burrow departure, single WAY-01 victory and earned Latchford arrival/reload gates passed before the comparison. All six bounded capture windows and the later movement/recovery checks passed. The original reports retain their capture status and `visualReviewStatus: PENDING`; the independent review and adoption decision below are separate from those immutable reports.

The diagnostic served only the candidate `latchford-scene.mjs` at its original URL over the immutable source3909 export. Every other byte remained the baseline. Eight server receipts and actual browser-received responses matched the selected baseline/candidate hashes. All 212 prepared source inputs and all 178 export files matched before and after. This was an isolated renderer overlay experiment, not a candidate Android build.

All arms used a fresh document and scene, 430 × 920 CSS pixels at DPR1, and the same recorded renderer: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`. Four seconds of warmup preceded each fixed six-second window. Courtyard arms used exact saved position `[-120, -11, 0]`; doorway arms used the physically reached and saved Passage position `[-120, -5.528832232044394, 0]`. Camera defaults and warmup were unchanged; exact camera-matrix equality was not independently exported.

| Pose / arm in execution order | Observed draws | Actual pixel ratio | Mean raw callback interval (ms) | Mean completed-draw interval (ms) | Submitted triangles / draw calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Courtyard baseline | 148 | 0.55 | 40.695 | 40.682 | 98,936 / 71 |
| Courtyard candidate | 187 | 0.72 | 32.118 | 32.126 | 57,956 / 71 |
| Courtyard repeated baseline | 147 | 0.55 | 40.631 | 40.729 | 98,936 / 71 |
| Passage baseline | 137 | 0.55 | 43.840 | 43.857 | 98,402 / 67 |
| Passage candidate | 191 | 0.60 | 31.271 | 31.324 | 56,720 / 64 |
| Passage repeated baseline | 139 | 0.55 | 43.090 | 43.078 | 98,402 / 67 |

All **949** accepted draw observations were contiguous, with no excluded, stale, unfocused, moved, overflowed or unobserved-number samples. Actual first-to-last observation spans were about 5.94–5.98 seconds inside the fixed windows. Endpoint coverage remained fresh, about 31–43ms. Original raw samples, percentile summaries and late endpoint diagnostics are retained; no long interval was removed.

The candidate retained **higher adaptive resolution and shorter observed intervals** in this particular run. Baseline repeats were close to their initial baseline means, but candidate and baseline quality populations **never overlap**. These data do not establish a controlled same-resolution percentage speedup. They also do not measure GPU duration, presentation rate, sustained FPS, Linux performance or phone performance. Source triangle reductions explain the reduced submission workload; they do not separately isolate CPU culling cost, shader work or browser scheduling.

### Real movement, camera and persistence

Three actual walks retained 74 trusted joystick pulses. Eight physical camera drags captured the four quarter-turn views for each doorway variant. The candidate crossed the measured south door out and back, saved through the actual Arrival desk interaction, and restored exact position `[-120, -5.5268759330125645, 0]` in a fresh document/scene. The earned WAY-01 result, two planning days, fifteen coins and one result copy remained unchanged. This diagnostic advanced only arrival stage0→1; it did not repeat the complete arrival quest or WAY-02.

Independent review inspected all sixteen culling views: six measurement screenshots, eight orbit screenshots, the outside-door view and the restored Passage. No candidate-specific missing mesh, doorway/partition/mat change or hero regression was found in those captured views. The narrower submission is accepted for the next source/build iteration, supported by the conservative geometry contracts, actual adaptive outcome and real movement/recovery checks. Still images cannot rule out every transient camera transition or establish pixel equality across different resolutions and animation times.

The six arm poses and both saved-interaction equalities are independently recomputable from retained raw records. The pinned harness also asserted exact final fresh-document restoration before PASS, but did not serialize that final restored draw object separately; that last equality is a checked harness result, not an additional independently recomputable raw-draw pair. No visual defect is inferred from the inline image display: an apparent missing button label was rechecked in the byte-identical PNG and retracted.

### Capture integrity and observer correction

Before this first runtime attempt, a focused regression reproduced an observer defect that could accept several early frames followed by a frozen remainder. The corrected observer checks freshness, focus, activity and exact pose before repeated-frame deduplication, and verifies freshness through the fixed endpoint. A late newly fresh callback cannot hide an overdue last accepted draw. All ten observer contracts passed after three failing-first regressions; the fixed six-second window and existing two-second freshness requirement were preserved.

| Immutable evidence | SHA-256 |
| --- | --- |
| Candidate scene | `7ad3c64bc2b3c10ef9b71f5c3c11f928340772dfed48e6b1f3dc8cce23b205fa` |
| Complete original gameplay/capture report | `5ad483e4ec863df6e5691a8423d6e58fe4e0ab519dda7c591a4adcd0181d8f46` |
| Experiment/module-receipt report | `80d519fe016bfc1cfe06451f987915a228b10c12d872ec356b18cb2c03060caa` |
| Completed controller | `8e7cffbe9630dd1609c87bbe61e3fc4d6a1b8d353f0ddff18e8737b957506df5` |
| Corrected observer helper | `142f5ac67ae11bd0440f1fbbdedf75c5851f6965cb3c4a591cad655c58c9d8e0` |
| Owned-process supervisor | `2d7fe0ba1a48aef7d2dcdae10efb5f6b327cdbd70d9f666d60a72c780aedb2ea` |
| Complete evidence archive, 7,796,164 bytes | `5d50084da568b4cac3d7bcd348b8f54f84122ed42df504bdb14ce77940defeac` |

The archive retains 45 unique members, 44 manifest-listed length/hashes and all 21 original PNGs. The exact signed source3909 installer and its [completed browser/native evidence](way02-runtime-review.md) remain separate: **this culling module is not in that delivered APK**. Any installer containing this change requires a new source fingerprint, build verification and actual native acceptance. The current Linux native failures and physical-device/world-completion gates remain open.
