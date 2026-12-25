# MADGER Android playthrough and launch coverage

This inventory extends source revision `c5b8cd9d6010124ee1918bf4054c7be45ab62444`. It supplements [the mobile release checklist](../RELEASE_CHECKLIST.md). Update it when the playable register or controls change. All checks below await evidence on the candidate under review.

## What a player can reach

| Surface | Implemented scope | Outstanding work |
| --- | --- | --- |
| Expedition | The default launcher starts a 1,080 m Overgrown course. Three major choices each lead to three subroutes. Three chambers have their own decisions. | Play all nine paths with earned entry, rendering and checkpoint proof. The older three-zone course is also used by old saves. Do not count it as another launch button. |
| Classic games | Burrow Run and the seeded Daily run share the 60-second game, with separate records. | Exercise both from the Android host, including transitions from a saved Expedition. |
| Characters | Madger is player-controlled. Snow White, Gorilla White and MADGER Bot are summoned companions. | Review appearances and timing against the approved character references in actual motion. Confirm the UI explains recruitment, energy and effect expiry. |
| Local exploration | The Burrow, Latchford and its Accord Convoy House, Reedbank Kitchen, and Millmere Records House have entry screens. | Reedbank and Millmere currently expose specific interiors. Stonewake and Willowmere now offer optional local puzzles in the atlas after earned arrival. They still need explorable settlement scenes. |
| Atlas | 15 recorded places, including the local-only Bellwater Narrows. The five roads, a conditional outward river voyage and a separately guided crossing connect seven places in the web game and offline Android host. | The nine later connections below have no playable departure. Avoid implying all locations are explorable or all connections can be completed. |

Check [the route register](../src/game/expedition/profile.ts), [the course selector](../src/game/expedition/transit-boards.ts), [the river eligibility rules](../src/game/expedition/river-journey.ts), and [the lobby and journey owner](../src/app/expedition.tsx) together. Android runs the offline web game inside [the native host](../src/app/expedition.android.tsx). A web-only entry condition in the inner game is therefore insufficient to decide Android availability.

## Route-by-route tests

Use an isolated profile. Establish progress through gameplay. Verify the starting location, selected direction, actual course, one recorded arrival, saved days and available return after each leg. A loss must leave the player at the departure point. Opening or zooming the map must never spend days or advance a quest.

| Way | Outward leg | Candidate check |
| --- | --- | --- |
| 01 | Burrow → Latchford | Lobby atlas plans. Walk to the East Gate for actual departure. Check arrival and Accord Convoy House access. |
| 02 | Latchford → Reedbank | Use the custom raised causeway. Verify gaps, safe lanes, cold resume and the Kitchen visit. |
| 03 | Reedbank → Millmere | Earn the causeway first. Dock to unlock the Records House. Check the berth after restart. Do not offer a reverse river trip. |
| 04 | Latchford → Millmere | Use the custom canal road. Road-only arrival must not grant the river receipt. |
| 05 | Burrow → Stonewake | Verify the shared Expedition course and road return. Check Cairn Crossing, falling stones, undo and all three boards. |
| 06 | Latchford → Willowmere | Verify the shared Expedition course and road return. Check the three Lantern Grove puzzles and the 3D Walking Root Crossing practice. On Android test rotation of the camera at bends, gusts, anchor retry, brace, all eight seals and Back to map. Practice must never issue an arrival. |
| 07 | Willowmere ↔ Crownrest | Enter through the lodge after earning WAY-06. Verify spring and wet trips, fresh inspections, both approaches, early exit, retry and explicit confirmation. Complete all six Bridge Crew work orders after arrival. |

The current road returns use the shared course and provisional day estimates. Only outward 02 and 04 select versioned road-specific courses. The similarly named Broken Causeway fork inside Overgrown is a different route.

The full-world request still requires gameplay for the following connections. Keep travel unavailable until each has its intended traversal, encounter and recovery logic, accessible arrival and verified route-specific rules. Preserve the World Bible constraints in [the public continuity reference](WORLD_CONTINUITY.md).

- 08–09, Millmere → Ossara → Nacre Quay. Two caravan legs with staging and transfer.
- 10–11, Nacre Quay or Ossara → Aurel Quay. Scheduled sky services.
- 12, Stonewake → Hushvale. Mountain route and winter closure.
- 13–14, Stonewake → Cinder Cuts → Kettle Crown. Conditional road access and detours.
- 15–16, Stonewake → Lumen Tide → Bellwater Narrows. Descent then local boat. Keep the local destination off the regional coordinate grid.

## Canopy playtest

The guided trip covers the measured crossing as the playable segment of a 100 km itinerary. The choice between spring and a wet detour changes conditions and adds two days to the six-day plan. Return duration is a separate gameplay estimate. Only confirming a finished course writes the destination and days. A cancelled, interrupted or failed crossing leaves the departure location intact. There is no mid-course save. Check retry after a failed final write, and restart the app before declaring the first arrival verified. An earned arrival opens local rope work orders. These boards do not open an uninspected span. A complete navigable town remains outstanding.

From mobile, run `npm run test:canopy` and `npm run export:canopy` with Node 22.13 or newer. Open the resulting `MADGER-Canopy-Trails.html` in a WebGL 2 browser. It offers both directions of the crossing and direct practice for the twelve local boards. Its journal and best scores are independent of the Android profile. The offline module and UI callback checks cover game logic only. Test the downloaded file on a physical device as well.

## Candidate playthrough

For every run record the source revision, build and package, APK SHA-256, OS, model, renderer and outcome. Keep visual comparisons at the same pose, zoom and viewport. Mark a seeded visual capture separately from a real-input playthrough.

- [ ] Start offline. Navigate every visible lobby action, the workshop, hero unlocks, discovery journal, audio and reduced effects, pause, recovery, results and replay. Check Android Back, large text, the smallest supported viewport and repeated taps while saving.
- [ ] Take Mossbound Rootway to Mossy Walk, Root Arch Hollow and Fallen Log Crossing. Enter Guardian Nest from the left lane by burrowing at the root clue.
- [ ] Take Ruined Watchridge to Broken Causeway, Watchtower Climb and Chamber of Gears. Jump from the right lane into Capacitor Sanctum.
- [ ] Take Deep Burrow to Mudslide Channel, Crystal Vein and Ancient Vault. Burrow from the centre lane into Buried Moonwell. Pause, force-stop and recover a live Deep run after the first fork.
- [ ] At each chamber test the supplies and fragment choices on separate runs. Reopen after interruption. Verify the chosen reward is granted once.
- [ ] Earn each companion and activate at full charge. Observe attack, defensive catch and electronic disable in separate runs. Verify depletion, expiry, cooldown, pause and return. Recover a prior unlock without charging the player again.
- [ ] Earn and spend coins on Guardian Armor, Relic Magnet and Treasure Fortune. Confirm persisted costs and effects. Simulate a failed save and test retry without a second debit.
- [ ] Exercise the district map, waypoint placement and cancellation, the film, a close-wall camera orbit, the market quest and the Care House delivery. Check that the player can exit and re-enter each location. Capture the Sunwell, Garden Terraces, and one transit route in motion with frame timing.
- [ ] Complete Classic and Daily runs separately. Verify replay, interrupted-run recovery, separate high scores, reward history, settings and achievements after restart. Use disposable data for reset tests.

## Build evidence

1. From `mobile/` run `npm ci`, `npm run release:check` and `npx expo-doctor`. Verify the offline export and check the packaged installer against its matching manifest.
2. Check [Mobile CI](../../.github/workflows/mobile-ci.yml) for the candidate revision. Keep browser route rendering, real-input settlement travel, save recovery and both Android runtime results separate from APK compilation. [Build 40](https://github.com/madgercoin/madger/actions/runs/51248283630) failed three browser jobs and both Android runtime jobs. Retest the changed code before closing those issues.
3. Complete physical Android acceptance in the linked checklist and the playthrough above. Record defects and repeat affected scenarios. Only attest physical testing after doing it. Run `npm run release:distribution:android` for the signed release candidate. Preserve the distinction between the development-key preview and a production-signed app.


## December 24 Build 43 delivery audit

[Mobile CI 51496315227](https://github.com/madgercoin/madger/actions/runs/51496315227) belongs to draft PR #152 head `42950dde41e7fbf0a9d9edbfc3f47ad42ba2cbbc`. The actual CI checkout and builder receipt identify the PR merge revision `465a66d2202d47321178bdf4967a56d2c1d11c3b`, not the head alone. The previously delivered Library APK and install ZIP were independently read and compared to [builder job 159145565977](https://github.com/madgercoin/madger/actions/runs/51496315227/job/159145565977). Do not rebuild, re-sign or redistribute this existing delivery.

| Identity | Verified |
| --- | --- |
| Package / version / code | `com.madgercoin.preview` / 1.5.5 / 43 (binary Android manifest) |
| APK bytes / SHA-256 | 141376558 / `4fe0185ab5773d2b12fe9b47d5ea0834a275d62ff171269281404d1f211f0788` |
| Install ZIP bytes / SHA-256 | 141376932 / `1499102b333d99ea1f7ed2a23a898127fe1a195c37aa7a8b6a73db19d4a03fa9`; exact embedded APK hash matched |
| Development signer SHA-256 | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| Offline manifest SHA-256 | `ffe5c1f945e2c6c7dda33a2b72d7c68bdb3c61f872c67bb20f2e78f606b9bb6d`; all 203 declared file sizes and hashes matched |

A separate local binary inspection verified the APK Signature Scheme v2 RSA/SHA-256 signature against its embedded certificate and recomputed its signed content digest across 137 chunks. This is independent archive/signature integrity, not installation, a production signing key, or device acceptance. Keep the CI artifact ZIP digest distinct from the APK digest.

Actual artifact review:
- Validation, packaging, basic game/score browser playthrough and Overgrown routes passed. Settlement browser was cancelled; publish was skipped.
- [Linked journey job](https://github.com/madgercoin/madger/actions/runs/51496315227/job/159145566028), artifact 17732981909: earned WAY-01 and WAY-02, saved Reedbank at five planning days, restored the kitchen carry and awarded its ten coins. The final saved-atlas return observation exceeded the existing 2,000 ms limit. Do not mark the whole requested scope passed.
- [SwiftShader](https://github.com/madgercoin/madger/actions/runs/51496315227/job/159153135740), artifact 17733208020: supervised QEMU exited with SIGSEGV (return -11) at 03:23:35 UTC. Sampled host available memory never fell below 10.47 GiB. Neither this nor the empty retained kernel event log rules out all memory problems; the crash cause is unresolved.
- [Lavapipe](https://github.com/madgercoin/madger/actions/runs/51496315227/job/159153135785), artifact 17732122913: hub frame and foreground snapshots failed freshness assertions. QEMU exited normally (return 0) at 03:21:48 UTC after the failed suite; do not conflate this with the SwiftShader host crash.

Route register confirmed at successor `d5c72e357e3de5490da6ed3c5ce7dbc4120beb16`: 16 canonical route IDs, seven implemented route IDs connecting seven places (five road, one conditional outward river, one guided crossing), nine route IDs still without playable departure. A route ID is not a count of directional course variants or fully explorable towns. Only the two outward versioned road-specific boards select their custom courses.

The later isolated Reedbank camera cutaway now retains original door and furnishing PBR maps, tint, roughness and other material properties; transparent variants are registered with the existing scene resource owner before first use. Six focused Node tests passed, including 24,192 geometry sightlines, unchanged collision, triangle/index partition, carry restoration and material ownership. The two changed source/test blobs exactly matched the committed files. Tests used the prior CI-exported unchanged Three/hero/Reedbank geometry assets and do not establish full successor export or rendered visual acceptance. Local Chromium started but blocked navigation to the local fixture by administrator policy; Desktop Commander was offline. No browser pass or new Android build is claimed. Keep the successor branch isolated until its own source, export and runtime gates are verified; do not repeat the unchanged Build 43 failure or relax any deadline.


## Post-Build 43 integrated preview candidate (Build 44, not yet built)

The successor branch `fix/reedbank-interior-visibility-20261224` is a fast-forward descendant of the frozen Build 43 head. It includes the separately reviewed Reedbank camera cutaway, conservative static terrain/geometry culling, camera broadphase, water projection pruning, market display changes, measured custom waypoint routing and the new district map frame-coalescing and release-coordinate corrections. It also retains the targeted linked-journey browser receipt and input trace changes. No dependency resolution, Expo fixture, security patch, or workflow change is included in this delta.

At `56205978ecc5eb595e3c2a703620a93ccfb812d7`, 27 district-map contracts passed (4,744 assertions) in an isolated JavaScript harness using the actual fetched modules and recording DOM/canvas fixture; the two final-contact tests failed on `365f2c4ed70e8183fe65612629bb852d4b45a813` and passed after the correction. A separate simulation using the existing HUD cadence, measured navigation and movement functions completed all 80 directed station-to-main-objective walking/sprinting approaches. Neither test is trusted browser input, a device rendering capture or a sustained frame-rate measurement.

Reserve Android code 44 for this genuinely changed candidate, retaining version 1.5.5. Run the existing Mobile CI on a new stacked **draft** PR targeting #152's unchanged development head, so source validation/export precedes packaging. Do not merge or publish. Check branch/run identity and avoid duplicate active runs. Validate source, offline manifest, package signature and version, real browser world travel, settlement routes and both Android runtime scopes independently. No old APK is rebuilt or re-uploaded, no deadline is weakened, and the build must not be delivered or marked tested before its own evidence is inspected.


## Build 44 result and next integrated preview (December 24 UTC)

[Mobile CI 51626164744](https://github.com/madgercoin/madger/actions/runs/51626164744) completed on draft #153 head `8e4d5014c6773f2593dd45a0de73f5044c39ea35`. Exact builder checkout `3aa1465e6cbf604fedb06d8e2bfbeb218bac157a`. Previously delivered private preview: com.madgercoin.preview, version 1.5.5 code 44, 141384970 bytes, APK SHA-256 `f70c7a1367eb0b8e980f594580b072047d8e3cfbb68a27debe9fecaa0dcc9fc9`. Install ZIP SHA-256 `1f19875379e81ae31f311f391b214afba491b98785f7dfd6f24fb5f3e61c35c5`. Retain immutable APK and evidence; do not rebuild code 44.

- Validate, packaging, game/score, Overgrown and settlement browser jobs passed. Linked journey job 159576123315 failed the existing 2000 ms observation limit; Lavapipe job 159583379551 failed initial running window (paused at 64 m) and stale foreground snapshot; SwiftShader job 159583379564 lost emulator transport and render proof. Publish skipped. The archived Build44 native hub movement/market acceptance/cold reentry passed, not complete native acceptance.
- The post-44 successor contains the same-document Reedbank observer rotation, measured joined water race, course-gap/cache invalidation, inferred-route-family recovery, and renderer allocation reductions. The observer correction targets the observed timeout without changing deadlines. The renderer changes address redundant work in a candidate with a recorded severe frame interval; no causal claim about emulator failure or measured FPS.
- Independent integration preflight on `72dd8949e1a3d9b26be1b2861d6230096d417f44`: reconstructed the three changed runtime modules from exact signed Build44 bytes and reviewed patches. Git blob identities matched remote renderer `35f3bc7001a04e31265f585db39e3b6a8276868c`, hub scene `8207cbe02d85018e7ba4ccaa20ed2e873184bfa0`, water `4ba0d63a2416ed9102df6343e6bbe1474e5d3601`; unchanged hub layout, terrain and character modules also matched. Node 22 actual Three geometry preflight: all 3 independent integration tests passed (63 frame-buffer comparisons against Build44, changed/recovered course geometry, and 53,290 measured water coverage samples plus actual mounted ground mesh). Not a GPU draw, browser-input pass, full source suite or Android performance result. Chromium rejected local navigation (ERR_BLOCKED_BY_ADMINISTRATOR); Desktop Commander offline; no ADB on local host.
- The successor is seven commits ahead of #153 before reserving code 45 in `40e611244de6aae0f4bc6abf8bb95493b08b153d`. No workflow, lock, dependency, SDK or security changes in that delta; package.json only adds the actual new renderer fixture to the existing test command. Keep #149–#153 and Build44 frozen. Run a single new stacked draft CI for code 45 after checking exact head and no active duplicate. Existing validation/export gates precede packaging; neither CI dispatch nor packaging is an acceptance result. Inspect actual source, package/signature/hash, linked reentry, settlement, and native jobs independently before delivering a new signed private preview. No production merge, public publication or weakened checks.


## December 25 — integrated post-45 validation candidate

Build 45 remains an immutable private preview. [Mobile CI 51686796407](https://github.com/madgercoin/madger/actions/runs/51686796407) passed validation, APK assembly, settlement/browser, game/score and Overgrown browser jobs. Actual linked-journey log failed the existing 2000 ms observer deadline before earned WAY01 departure; SwiftShader lost transport and required render proof; Lavapipe failed the initial motion window (paused at 76 m) and then the separate legacy foreground freshness assertion. Neither native failure is accepted. No causal assertion about emulator failure, no weakened deadline, and no repeated build of 45.

The verified fast-forward successor `8d3ff33f238a76493f14e0c957c6b4ccf3865336` integrates the post-45 Sunwell market joinery, hierarchical settlement culling, river vegetation and distant landscape treatment, pre-atlas observer installation, terrain fast paths, and sky/backdrop changes. Exactly nine source commits ahead of #154; the range does not change dependency resolution, Expo/security patches, workflow configuration or the route unlock register.

Current focused verification: used the pinned Three modules and unchanged renderer dependencies from the verified Build45 offline payload; reconstructed the exact parent backdrop and candidate modules, matched source blob identities, and ran all ten backdrop tests (original seven plus three red-to-green additions, with only import paths adjusted for local checkout). Across 624 controlled scene frames and 1,578 visible hill instances the uploaded Float32 sky colors, hill matrices/colors, position, count and diagnostics matched the immediately preceding source. The two custom transit dispatches passed four checks with both the adapter contract and actual LivingBackdrop; hidden hill buffer versions remain unchanged. These are scene-data contracts, not GPU captures, measured FPS, full validation or browser/native acceptance.

Reserve code 46 solely for this changed candidate. The existing Mobile CI must pass full source/export validation before it can assemble the private preview, then exercise both native renderers and real-input browser scopes. Reviewed all 19 current workflow trigger blocks: the stacked draft against #154 triggers Mobile CI on the mobile-only delta; its publication job is push-only. Do not modify SDK locks, repeat old failures, merge, publish, upload to Play or claim acceptance on packaging alone. Inspect exact build identity and actual logs; any later delivered installer must be matched to its own signed bytes and recorded limitations.


## December 25 — Build 47 evidence and Build 48 candidate

Build 47 is an already delivered private development preview. Keep its signed bytes and the stacked draft #156 unchanged. [Mobile CI 51793275837](https://github.com/madgercoin/madger/actions/runs/51793275837) used head `09674fef93dd86883203d06b87ab734c09276f8f` and exact checkout `a849fb85870e857caffaf4ead9464b64423a9e93`. The retained APK is com.madgercoin.preview, 1.5.5/code 47, 141394898 bytes, SHA-256 `8835c6ad493876afc538c14d8d34a0360aa536c7a739d841c8dadf3a7a1e15e5`; the install ZIP matches its APK. Previous independent v2 signature and 203/203 embedded file checks passed. Do not redistribute or rebuild code 47.

- Validation, packaging, game/score, all Overgrown browser routes and settlement/restore transit passed. The linked browser scope earned WAY-01 and the five-room Latchford quest, then recovered the same earned WAY-02 checkpoint at 384.81189024531466 m. It did not finish WAY-02. The original trusted Resume click occurred at browser time 6117.1 ms; the first running draw retained the paused HUD, and subsequent observed HUD mutations consistently followed their matching draw by about 90 ms. At the original 2 s gate the response was rejected; no arrival or reward is claimed.
- Lavapipe actual hub movement, market acceptance and cold reentry passed. Expedition safety-paused at 82 m (417 ms interval, 42 ms draw CPU, 274320 triangles, 0.5184 raster scale); no Deep proof. Classic foreground observation was stale before cold recovery. SwiftShader disconnected, missing authored rendering evidence. No physical device acceptance or proven cause of the emulator failure.
- The two reviewed post-47 runtime changes are `95d356fc23e2811156fa8dacc02abe4135032cbd` (WAY-02 adaptive scenery upload; 3258 comparative geometry checks, 2172 quality transitions; requested transition uploads reduced 95.1%, not measured FPS) and `e4176219f80788008b1553fcee07b4fb1730f758` (terrain row rebuild fast path and incomplete-anchor invalidation; 690 exact geometry comparisons, 660 paired CPU samples: median 7.423 to 6.463 ms; injected normal failure and exact recovery). Preserve the independently reviewed unchanged evidence. These optimizations do not establish device timing acceptance.
- Source `2309bb4857a25fae4792929d2a6e5d0bff006091` schedules only linked-road Resume observer reads inside the next real browser animation callback. This avoids repeatedly sampling in the known deferred-HUD gap while retaining the same trusted input, full state/context, actual post-HUD draw ordering and 2 s deadlines. The source function passed immediate/queued/unchanged-draw/error contracts. A local real Chromium in-memory trusted-click and canvas/HUD mutation fixture passed with a read-only fixture observer; navigation to the repository's isolated test origin is blocked by administrator policy on this host. The full repository Chromium observer fixture and actual gameplay are still pending. Do not interpret this as a verified WAY-02 fix on the game or a native performance result.

Reserve Android code 48 for the new integrated candidate only. Its mobile-only delta does not change dependency pins/lock, SDK fixture guards, security patches, workflows, canon, or release checks. Inspect source/export, actual linked journey and both native jobs, package signature/hash and manifest before deciding delivery. Keep all previous drafts frozen. One new stacked draft PR targets the exact unchanged #156 development branch; only Mobile CI matches its changes and its public-preview job is push-only. Do not publish, merge, upload to Play or rerun the unchanged failed Build 47. The launch scope remains unfinished, including nine unimplemented route IDs, full explorable settlements, visual overhaul and physical device acceptance.
