# WAY-02: versioned high-route challenge

This slice gives **outward Latchford → Reedbank** travel its own river causeway board. It does not reinterpret an existing checkpoint, add a Reedbank interior, or place Floodglass Ford on the regional centreline. Source3909 has passed the recorded real-input browser and exact-APK Android emulator scopes; the [runtime review](way02-runtime-review.md) binds the actual source, installer, recovery, reward and graphics evidence. Earlier WAY-01/Latchford reports still apply only to their recorded sources. Physical-device and Linux software-renderer acceptance, and a clear close-range gap screenshot, remain outstanding.

## Canon and implementation boundary

The committed subset is `mobile/public/blackroot/canon/way02-3.4.json` (SHA-256 `b9f2e70cb1bbf1f2bb59577141e7aa53dedbf98b5763a455395f2ff2b313f15a`). Its route and destination records were compared for exact equality with the recovered originals, independently of the renderer.

| Authoritative source | Exact edition and source bytes | Used here |
| --- | --- | --- |
| [Journeys_Bible.json](https://drive.google.com/file/d/1PgC9UW2S1K1OZGgmPUs2ck1Jh-tWm1Ca/view) | 3.4.0; SHA-256 `565e5bffc7b258485280742ef522e9720c697d9187759830faca4f8da4825bde` | WAY-02 route card: EXT-03 → EXT-01, 48 km, three outward planning days, raised river causeway, separate lower branch. |
| [World_Atlas.json](https://drive.google.com/file/d/1-AR-dHfsWF3Gsa6nuMiOC4C_XksIIpqQ/view) | 3.0.0; SHA-256 `7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64` | Reedbank's raised river houses, terracotta roofs, timber structures and flood stairs; high-bank refuge and flood-risk context. |

The regional connection is not a surveyed track. The 1,080 game metres, curve, road width, stone banks, water level, staged cargo and distant house placements are gameplay and visual interpretation. They add no registered road, named building, local endpoint coordinate, measured interior, or new NPC claim. The view changes from the departure approach through the raised causeway to distant high-bank houses. The listed 48 km and three planning days remain separate from the arcade distance on screen.

The lower river branch may close independently of the high route. This board does not invent a current closure decision. SITE-01 Floodglass Ford remains absent and separate, with no invented local duration. The existing reverse prototype retains its previous course and the atlas's warning that the inherited outward schedule is only a planning reference.

## Course and durable identity

`mobile/src/game/expedition/transit-boards.ts` owns the supported descriptor:

```json
{"id":"way02-raised-causeway","revision":1}
```

Only a new outward WAY-02 departure selects it. The descriptor is stored in both the run checkpoint and its matching journey in the existing single save transaction. Recovery requires a matching run ID, supported descriptor, route and direction. A missing, null, unsupported, one-sided or cross-bound descriptor rejects the inconsistent pair rather than silently treating the run as a free Overgrown expedition. New tagged records also require the supported underlying engine board/revision and main-only state at departure, checkpoint, recovery and banking boundaries.

Untagged records continue through their original course generator and recorded revision. Eight byte hashes captured from clean `71a7a1d2ea1f60d242f6e1bcbea95056c0bae170` cover revisions 1 and 2 at four seeds. The internal Overgrown branch named `causeway` remains unrelated to this regional route. Historical untagged WAY-02 journeys can finish their original course; they are not upgraded in place.

The new deterministic course uses the existing physical crate, mud and gap rules. Every static obstacle row leaves a visible open lane. Jump-earned fragments for the existing allies and an optional burst cache retain the existing action checks, permanent unlock requirements, charge, arrival, duration and assistance rules. No free ally unlock, monster mesh, old underground fork or chamber is added to this high route. The unchanged collision simulation can complete the board with ordinary steering; that unit result is not a browser-input or device playthrough.

Arrival still requires the matching finished victory. It advances Latchford → Reedbank once, adds the inherited three days, and preserves the saved Latchford room, position and optional errand. Loss retains the origin and uses the original reward/banking behavior. A failed write remains visible and can be retried without duplicate arrival or reward.

## Physical presentation and resource bounds

`causeway-environment.mjs` renders the river, textured pavement, stone banks, watermark posts, reeds and distant staged houses. The exact shared gap footprints cut the road mesh, so a displayed hole has no painted solid pavement over it. Obstacles, the existing authored Madger rig and companions remain on the same running surface. The new rig adapter changes only the surface-height input; authored anatomy and animation are unchanged.

The environment reuses a fixed 16,000-vertex pavement allocation and bounded instanced batches. It updates road geometry at six-metre view anchors; lower scenery quality reduces decorative reeds, never the road, gap geometry or hazard readability. New materials are included in the existing loading prewarm. Disposal releases the environment's own materials, meshes and geometry once while leaving shared texture ownership with the renderer.

The new route hides unrelated forest, cave and ruin scenery. Untagged rendering follows the original path. The native primitive fallback uses the same pavement cutouts, although the Android hosted game continues to require its authored renderer under the existing integrity gates. These are source and geometry properties; shader compilation, actual appearance, input timing, memory and frame behavior require runtime evidence.

## Completed local verification

| Check | Result and scope |
| --- | --- |
| `node --test scripts/test-way02-transit.cjs scripts/test-causeway-environment.mjs` | 23 passed: exact source subset, historical byte identity, 100 deterministic seeds, 20 simulation victories, atomic recovery and banking negatives, gap collision/mesh alignment, original ally behavior, actual Three.js geometry/resource ownership, outward roof normals and renderer selection. No GPU context or real browser input. |
| `npm run test:expedition` | 230 passed and two existing opt-in tests skipped, then all three original minimum-scenery cases passed. Includes unchanged original route/physics, settlement, bridge provenance and rendering contracts. |
| `npm run test:release-gates` | 40 passed, including native host fallback refusal, durable exit and render initialization. |
| `npm run test:companions` | 30 passed. |
| `npm run typecheck` | Passed. |
| `npm run lint` | No errors; the existing `contextGeneration.current` effect-cleanup warning remains. |
| `git diff --check` | Passed. |

The generated character bridge and `CHARACTER_PROVENANCE.json` include the new module and match their source hashes. Explicit test transpilation lists include the module because the existing scene and profile now import it. They retain their original assertions.

## Required runtime acceptance

Use a profile that has actually earned Latchford arrival. From its actual atlas, press **Travel to Reedbank** and verify a fresh run ID, the visible **MADGER / WAY-02 HIGH ROUTE** heading and the supported descriptor in fresh, read-only post-draw observations. Play through visible hazards with real inputs. Pause and directly reload during the causeway, proving the same run/board/revision and preserved checkpoint before continuing. Complete an actual victory, then verify Reedbank, five accumulated game days, two completed routes and three visited places, with no duplicate banking after reload.

The optional acceptance drivers first complete the original actual WAY-01 victory and full measured Latchford round. They then make one outward WAY-02 attempt; its 180-second wall-clock victory deadline includes the intentional pause and direct reload. A loss, unexpected pause, changed run, stale observation, incomplete checkpoint or missed deadline fails that attempt without restarting it. From `mobile`, use new evidence directories for each actual run:

```sh
MADGER_WAY02_CONTINUE=1 \
  MADGER_JOURNEY_EVIDENCE_DIR=/absolute/path/to/new-browser-way02-evidence \
  node scripts/world-journey-browser-smoke.cjs

MADGER_ANDROID_WAY02=1 MADGER_ANDROID_RESET=1 \
  MADGER_ANDROID_APK=/absolute/path/to/source-matched-preview.apk \
  MADGER_ANDROID_EVIDENCE_DIR=/absolute/path/to/new-native-way02-evidence \
  python scripts/android-world-journey-smoke.py
```

The native command uses a dedicated test emulator and the existing `MADGER_ANDROID_SERIAL` selection when more than one device is connected. Its original WAY-01/Latchford scope remains the default when the optional flag is absent; the separate full Expedition/Deep and Classic suites remain required. The browser flag automatically includes Latchford exploration, rather than starting from a fabricated destination. Contract passes alone do not establish browser or Android completion; the separate source3909 runtime review records the completed real-input executions. The existing CI world jobs now explicitly require both linked journeys.

Native route selection targets the actual **Travel to Reedbank** accessibility button and captures its visible card. The retained source8285 evidence member `native-world/latchford-07-departures.xml` exposes the same map component's **Travel to The Burrow** as an `android.widget.Button` leaf with no child nodes. It does not establish that the Reedbank card's nested distance text is a separately selectable native node. The driver therefore verifies the exact **Latchford → Reedbank · 48 km / 3 planning days** subtitle after physical departure, in addition to the supported board descriptor and final atlas totals. The original XML is retained in the source8285 evidence archive; no first-run Reedbank XML or successful new-route runtime is claimed from it.

For this supported tag only, `renderSnapshot` now copies `transitProgress`: exact current distance, lateral/vertical position and run time, current earned coins/relics/fragments, health/reserves/shields/keys and used-item IDs. The array is bounded to 256 with a separate full `usedCount`; acceptance rejects any mismatch or overflow. Arrays, fragment totals and the board descriptor are detached from gameplay. There is no seed, course, future hazard or writable command in this observation. It is published through the existing completed-draw path; the browser publication additionally carries a monotonic frame timestamp and counter. Hazard decisions still use the ordinary visible warning and HUD. Checkpoint details support recovery and banking assertions only.

The paused road deliberately retains its image. Its recovery gate therefore requires the new pause transition draw, a fresh matching heartbeat and visible completed save, followed by unchanged exact state in the new app process/document. It does not demand repeated paused draws. Android also retains its original app-PID filtering, two-second observation freshness, crash/source checks, physical steering and genuine jump acknowledgements. The extension requires its own tagged authored PBR causeway proof and bracketed running captures of the departure, river section and high-bank approach; earlier WAY-01 or Deep rendering cannot satisfy that new requirement. The visible journal checks the exact earned coin/relic delta and unchanged banked totals after cold return; route/day/location totals must also remain unchanged.

Keep the departure, real gap geometry, river section and high-bank approach as distinct visual checks on the narrow viewport. The source3909 preview has completed the documented input, recovery, victory and integrity scopes with its own browser and Android evidence. The retained running images do not clearly resolve an individual pavement hole; close-range gap visualization and broader performance/device acceptance remain open. The earlier WAY-01/Latchford pass cannot substitute for new source-bound checks.
