# WAY-02 browser and exact-APK gameplay evidence

The source3909 raised-causeway slice passed real-input browser and Android emulator gameplay. The installer is `MADGER-1.5.1-build36-reedbank-causeway-preview.apk`. This is an iterative development preview: the remaining world, physical-device testing and Linux software-renderer acceptance are unfinished.

All execution timestamps in the retained reports are UTC on 2026-12-09. Original reports, screenshots and logs remain unchanged, including the first failed browser attempt and the build reports' earlier `runtimeQA: pending` fields. The subsequent native reports establish their own completed results.

## Exact identities and build integrity

| Item | Verified identity |
| --- | --- |
| Authored game and embedded APK source | `3909a48ce9225fc5b8614f03ac519dab46d9f661` |
| Successful browser QA | `486b66b60d775677955ff50701e844610d8f39c3` |
| Native QA | `9d9452ed95b38817a3c35d214034e8e1a7a51ceb` |
| Package / version | `com.madgercoin.preview`, 1.5.1 / build36 |
| APK bytes / SHA-256 | 140,969,624 / `b69c6634833c6927d277e4ae2977ac56dff2eb0c1c69af29c9b0f5b6cee170a2` |
| Existing preview signer | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| Raw authored-input fingerprint | `aa87553bf8b088df51496c979612efefacab18a9c169a960b17829e3b2481fd1` |
| Prepared offline fingerprint | `768e16722d2f0bff2a039a498cf6b419675cc97db50fd88a7b393f10e3a59448` |
| Packaged offline manifest | 178 resources; SHA-256 `6ef3e3ef36d1df4b446cd537d664b4697dda248574740007c3df9f2ceb53b97b` |

All 212 authored inputs matched the reviewed source before and after export, preparation, build and native execution. The only documented prebuild transformation is Expo's android/ios package-script rewrite. Later QA commits contain no authored-game differences from source3909. The locked install and complete release check were retained and hash-bound to the Android build controller.

Package, version, signature, permissions, arm64-v8a/x86_64 native GL libraries, archive CRCs and embedded source passed inspection. The delivered file was transferred as exact signed bytes using matching original compressed regions and literal changed bytes; it was never rebuilt or resigned during transfer. Its complete SHA-256 and all 1,818 ZIP member CRCs matched the original tested APK.

## Completed real-input scopes

| Execution | Actual result |
| --- | --- |
| Full browser chain | Passed in 412.5746568 seconds; controller 412.89 seconds. Chrome159.0.8154.58 / Playwright1.64.1, 430×920, recorded AMD/Direct3D11 ANGLE host renderer. |
| Browser WAY-01 | One actual victory in 91.9319857 seconds, earning Latchford through the measured Burrow East Gate. |
| Browser Latchford | Both exterior entrances and all five rooms traversed through physical input; exact stage2 full-page recovery, ten-coin reward once, exact completed-quest atlas reentry. |
| Browser WAY-02 | One actual victory in 98.0069303 seconds, including direct full-document recovery and persistent Reedbank arrival. |
| Native full Expedition | Passed in 145.438 seconds; wrapper 145.531 seconds. Burrow movement/market acceptance, cold reentry, controls, pause, Deep rendering/hazards and recovery retained. |
| Native Classic | Original required suite passed; wrapper 41.859 seconds. |
| Native world chain | All nine original world checks plus six WAY-02 checks passed in 929.203 seconds; wrapper 929.375 seconds. |
| Native WAY-01 | One actual victory in 93.531 seconds, followed by persisted destination and route/day totals. |
| Native Latchford | All five rooms, both exterior entrances, ten-coin quest reward once, exact stage2 cold restoration and exact completed-quest atlas reentry. |
| Native WAY-02 | One actual 1,080m victory in 105.110 seconds, including a 6.843-second direct cold recovery. |

The dedicated native target was the API35 Windows Android emulator37.2.12/build16428233, using its host graphics backend and a 480×960/density160 display. The complete controller finished at **05:55:33.985197 UTC** after **1,117.079 seconds**. Both supervised children exited zero; all post-run source/APK checks passed. Browser and native runs recorded no application errors or crash matches; the browser also retained no bad requests or stall warnings.

### Browser recovery and input

The complete saved paused-checkpoint digest remained `bf520d4f4552e6da936d656ca3dfbec0ac628d9a5bc511bf10b9359d7e13b716` across a new document. Its actually rendered current position, time, used-item list and earned inventory matched the saved state exactly.

Fourteen retained route controls have trusted input receipts and newer same-run HUD/draw acknowledgements: one LEFT and thirteen JUMPs, covering five barricade, five deep-mud and three broken-trail warnings. The run earned sixteen coins and two gems. Arrival, atlas and a later reload agreed exactly: Reedbank, three visited locations, two completed routes, five planning days, one result for the actual run and no active journey/checkpoint. Latchford's completed quest and reward remained intact.

The first ecfd104 browser attempt remains **failed**. It passed WAY-01 and Latchford, then stopped before WAY-02 steering because its actual running draw preceded disappearance of the existing GO banner. Original report SHA-256: `cf5a90a6193db4a708eced27e8b5905408a521ad5678e17ac37885caaf136cb6`. The [reviewed correction](way02-browser-startup-review.md) waits for coherent departure within the original thirty-second startup limit; the two-second freshness and 180-second journey limits remain unchanged. Successful report SHA-256: `0cc5e6af9857a28f35d4afaf7f086066765d8465bb219b9128d2a8b97684f773`.

### Native recovery and input

Latchford's stage2 recovery changed PID1189→3605 and created a new scene while preserving `[-125.92991662407897, -3.055357807653301, 0]` exactly. Atlas reentry created another scene at exact saved position `[-119.94889000814044, 5.12533067919821, 0]`. These are exact equalities, distinct from earlier tolerance-based preview evidence.

Causeway recovery changed PID3605→10548. Both observations retained the same supported board/revision and run, distance262.6115692469837, lateral position−2.1499999999999972, height0, time26.558333333332467, four earned coins, zero gems, health3, all twenty used IDs and unchanged companion fragments. This native observation proves detached current progress; it does not expose or hash the full hidden seed/course checkpoint. Physical resume produced newer actual running observations.

The readiness record contains five fresh same-PID/run observation brackets and an enabled onscreen LEFT control at the final sample. Four earlier accessibility samples contained GO text. The assertion is control readiness with fresh authored draws; absent accessibility text alone is not independent visual proof about every banner pixel.

Ten recorded visible-hazard responses cover five barricades, four deep-mud warnings and one broken trail, in addition to separate LEFT, pause and resume inputs. Victory earned twenty-six coins and two gems. The journal changed from 24 coins / 11 gems to 50 / 13 and remained exactly 50 / 13 after another cold launch, with unchanged discovery and world totals.

## Graphics observations and limits

The browser's two document sessions retained 1,927 and 3,596 foreground completed-draw observations. Mean observed intervals were 16.68323ms and 16.68339ms, at resolution scale1. These are observation/submission intervals, not GPU presentation or sustained FPS measurements. Each session retains at most600 raw snapshots, complete summaries and excluded-observation counts.

Native causeway evidence retains twenty-two PID/run-bound PBR samples: 41–50 draw calls, 63,024–73,192 triangles, scan CPU0–0.5ms and WebGL submission0.4–1.8ms, all at scale1. These are sampled CPU/submission figures. Latchford's 1,910 deduplicated sampled draws across four scenes include an original 533.3ms startup interval in the first scene. No sustained-session, low-end-phone or GPU-completion claim follows.

Actual running PNGs show the approved Madger, readable controls, river, causeway, cargo, mud and raised houses. The native262m cold-restored image shows saved recovery and the resume modal. Reedbank's actual atlas shows WAY-01 and WAY-02 travelled and WAY-03 in development. Neither reviewed river/approach image clearly resolves an individual pavement hole. Real broken-trail input and hole/collision geometry contracts remain separate from a clear close-range gap screenshot, which is still outstanding.

The separate static-culling candidate is **not in this APK**. Its [bounded browser comparison](latchford-culling-review.md) records a higher-resolution adaptive outcome, actual camera/door/reload checks and the limits of comparing different pixel ratios. [CI245 and the controlled Vulkan comparison](ci245-native-and-vulkan-review.md) remain separate Linux failures; the Windows host-GPU pass does not replace those required gates. No physical phone was tested.

## Portable evidence integrity

| Archive | Complete size / SHA-256 | Original evidence |
| --- | --- | --- |
| `MADGER-source3909-WAY02-browser-evidence.zip` | 8,138,932 bytes / `18feb4fcf87fe5aca0a11168fd7a52d0d8eaf6747718a50ba9a50b94132b71d7` | 46 members,45 manifest-listed hashes,25 PNGs; separate failed and successful attempts. |
| `MADGER-source3909-WAY02-native-test-evidence.zip` | 5,935,107 bytes / `3e29a5ed45faf6bc39dc150bdca6cc0b1b25aca69301a7739ba8113ee718f03c` | 98 members,97 manifest-listed hashes,11 PNGs; full/Classic/world reports, XML, source/build/inspection records and logs. |

Archive CRCs, unique member inventories, every listed length/hash and original-report equality passed after transfer. Each manifest is itself bound by the outer archive hash. Original native report SHA-256 values:

- Controller: `b89f8a8bef8f3103f1b560e0048481c26fb5b212c140f30162d40e968d39c024`.
- Full Expedition: `b231973d210199dff51a50d056b85e33c572ebaccd983d5a60d664dc301905f9`.
- World chain: `ad1fb72df051dfc37f6522e977452d386cd1b9b9c42d1a540a58714f0ba27a45`.

The [source review](way02-causeway.md) records canonical and compatibility boundaries. Reedbank's interior, remaining transit boards/settlements and broader device/performance verification remain development work. The draft has not been merged or published to production.
