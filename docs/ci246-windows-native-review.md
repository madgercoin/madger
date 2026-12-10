# CI246 exact APK: completed Windows native acceptance

The original [CI246 APK artifact](https://github.com/madgercoin/madger/actions/runs/48245788116/artifacts/16257696460) passed one complete Windows host-GPU Android-emulator attempt. The reviewed controller completed at **2026-12-09 07:50:01.314765 UTC**, with both children exiting zero and all four required scopes passing. This subsequent result does not change the original [Linux failures](ci246-native-review.md), their logs or the CI publication outcome.

## Exact artifact and source

| Identity | Verified value |
| --- | --- |
| PR head and native QA | `7035286f27e66917f4cd411e8553e80ffa490261` |
| Embedded GitHub PR merge | `a5ad4e93e6dc717f6bc6f3d4dc5a480699f91d82` |
| Base | `a2dfe909c755f71d9b689775ffcf87a023419e11` |
| Source inventory | 212 authored inputs, unchanged before and after execution; wider mobile product trees equal |
| Raw / documented prebuild fingerprint | `7c80bc5a1deb997edbd923a7bdacc7447b20503ffd9b50d3e468c92ad2639a10` / `615ae5405a96f154f97e8ee7871fdaaba04a64a44a4767d6975207f6de132e9f` |
| APK | 140,968,668 bytes; SHA-256 `96ee80b9487ccb8d4817ce1ebf9267801293d6f0cf10645efb5010746913f7b4` |
| Original outer artifact | 315,356,920 bytes; SHA-256 `fe18fc2c206f1feb3a7a6c82925cd5a4324735ec980635c1589ec9844ce01eac` |
| Package/version | `com.madgercoin.preview`, 1.5.1 / build 36 |
| Existing signer | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| Packaged resources | All 178 offline files verified; both arm64-v8a and x86_64 native libraries inspected |
| Offline manifest | SHA-256 `15ccae85f3cb8863ffb263fcc0a75fb215aeb383b68c03ac8784a7d2b524b3eb` |

The original GitHub build report still says `runtimeQA: pending`; it is preserved byte-for-byte. The later native reports establish this separate acceptance result. The signed APK was downloaded, inspected and installed unchanged, without rebuilding or resigning it.

## Actual input and recovery

| Scope | Original observed result |
| --- | --- |
| Full Expedition/Deep | Passed in 150.969 s; wrapper 151.047 s. Includes physical Burrow movement and market acceptance, hub cold reentry, controls, motion, actual Deep reference, pause/background and new-process recovery. |
| Classic | All 11 original checks passed in 44.953 s, including steering, foreground checkpoint recovery, repeated restarts and persistent score banking. |
| Original world plus WAY02 | Passed in 945.234 s; child wrapper 945.454 s. Original nine world checks and six WAY02 checks are complete. |
| WAY01 | One actual victory in 93.484 s, followed by cold Latchford arrival recovery and the required route/day totals. |
| Measured Latchford | All five Accord rooms and both exterior doorways were reached through physical movement. The optional arrival round paid exactly ten coins once. |
| Exact interior recovery | Stage 2 in Shelter west survived app PID 15941 → 17684 and a new renderer with exact position `[-125.91571151689415, -3.048455576423607, 0]`, room, floor and quest stage unchanged. |
| Exact atlas reentry | Completed stage 4 returned to `[-119.94452849815927, 5.124817228893695, 0]` exactly, with a new renderer. Eight bounded stationary proof windows preceded relevant save/exit actions. |
| WAY02 | One actual 1080 m victory in 104.344 s, including a 7.656 s direct paused cold recovery, within the unchanged 180 s wall-clock limit. |
| Causeway recovery | PID 17684 → 24467 retained the same tagged run, exact observed distance `328.1689149533617`, x/y/time, seven coins, health and all 30 used-item IDs before real resume. |
| Arrival and banking | Reedbank was reached with three visited locations, two completed routes and five game days. The actual 28 coins and two relics changed the journal from 23/12 to 51/14; a further new app process retained 51/14 without another run. |

The causeway driver recorded nine actual visible-hazard responses: five barricades, three mud obstacles and one broken trail. Twenty-two authored causeway PBR samples span 50–1050 m. The native checkpoint comparison covers the detached current-earned/position/time observation; it is not a digest of the complete hidden saved checkpoint.

Native departure readiness retains the original visible, enabled, onscreen LEFT control and fresh same-PID/run post-draw observations. Its four saved hierarchy samples separately show three GO hints followed by an empty countdown-text list. That incidental observation is not a different assertion or a weakened freshness condition. No gameplay retry, fallback, state injection or deadline extension occurred. The controller's 1141.531 s aggregate remains below its 1500 s bound.

## Visual and performance limits

Seventeen selected original screenshots preserve Burrow entry/market/cold reentry, Classic foreground/recovered state, Deep rendering, Latchford courtyard/rooms/cold restore/quest/atlas, and causeway recovery/victory/Reedbank arrival. Reviewed views show the approved hero, visible controls and the expected measured spaces; individual images do not prove every intervening frame, all camera angles or the visibility of a particular road gap.

Sparse Latchford post-draw logs contain 351, 1376, 149 and four samples in four distinct renderer sessions, separated by actual app PID. Observed draw calls range from 42–74 and triangle counts from 55,464–58,852. Startup raw callback `frameMs` values of 616.68, 533.4 and 566.712 ms remain in the evidence. These observations establish neither sustained 60 FPS nor GPU presentation timing, and are not a controlled native percentage-speedup comparison.

The environment was Windows, Android emulator 37.2.12.0 / build 16428233, API 35, the existing AVD at 480×960/density 160, and explicit host GPU. No physical phone was tested. Linux software-renderer acceptance remains open. The later Reedbank Kitchen interior is absent from this exact source703 APK.

## Preserved preflight failures and evidence

Two earlier controller preflights failed before any ADB/device method, installation or gameplay. The first misclassified the actual Windows virtual-environment Python redirector parent as another task. A source-reviewed correction permits only the actual direct parent with the exact configured executable and four matching invocation arguments. The second rejected valid case-distinct compiled APK resource names. The reviewed correction preserves case-fold safety for outer artifacts materialized on Windows while inspecting the intact Android APK case-sensitively; exact duplicates, unsafe paths, symlinks, encryption, CRC, signature and source checks remain mandatory. Neither failure was relabeled as a gameplay result.

The delivered `MADGER-CI246-culling-native-test-evidence.zip` contains 122 members, including 121 manifest-hashed files and 17 original PNGs. It is **9,176,831 bytes**, SHA-256 **`b6508704004f7bab433f2b2ce47683bec79e31acf0a0b7371c0edc8a4188e8c7`**. All 141 transport chunks, complete ZIP CRC, member hashes and original report/controller hash comparisons were independently verified. Original files remained unchanged throughout copying and transfer.

| Original report | SHA-256 |
| --- | --- |
| Full suite | `515708e4c51f52ebf697be4b05d018ad87cb4f2d461de25e695c55add50af0f5` |
| Expedition | `d2c51d5ae5d1bed1c2678ee2318d97adf5e03f1706d1191317f5406bfada02c8` |
| Classic | `17f4aa1d3e0a30c02ef3d51fb9d924e6e61294dcc158b600c5e006b9145e68d7` |
| World/WAY02 | `41e7db3cd4fe3af8236f7d95fc857e0421830c064eb84ec93424044e6c058d7c` |

The full and world reports contain no recorded application errors or crash-pattern matches. This is a source-bound emulator-tested preview, not a completed-world or physical-device release declaration.
