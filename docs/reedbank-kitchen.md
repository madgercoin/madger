# Reedbank Kitchen: bounded playable ground floor

This increment adds a persistent Kitchen visit after a genuinely completed journey to Reedbank. It begins explicitly **inside EXT-01-B01 at the measured +2.4 m ground-floor datum**. The available rooms are Common room, Kitchen and Passage/stairs. The visit includes an optional physical basket-carry errand, a one-time ten-coin gameplay reward, position and carrying-state recovery, and a return to registered departures.

This is an interior slice. It does not provide a traversable Reedbank exterior, an exterior staircase, the occupied guest rooms, Wash/store, or upper-floor exploration. Their source records remain intact. Kitchen availability is an authored volunteer-access choice; the source does not assign a blanket public/staff permission flag to every room. Food access is independent of the optional work.

## Verified source and coordinate authority

The additive Living Places geometry for `INT-EXT-01-B01` is exactly equal to the Blueprint signature plan. The bundled subset preserves the complete original two-floor plan, both exterior door records, the entire 24-prop landmark and the World Atlas community record. The implementation uses only the eight props placed in Common room and Kitchen.

| Original file | Edition | Exact record | SHA-256 |
| --- | --- | --- | --- |
| [Blueprint_Data.json](https://drive.google.com/file/d/1f2Q6WXIjO61rf3t2T6MyDF0ovmvgtXiy/view) | 3.0.0 | `/signature_building_plans/0`, `/door_instances/100–101` | `fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8` |
| [Living_Places.json](https://drive.google.com/file/d/1fSqli41UyYUeIKje68ipIFA3jFU0v7YP/view) | 3.1.0 | `/landmarks/0`, `INT-EXT-01-B01` | `d75c96d682b335211209c231557d8c681ae61551672acd57afb075d0aa13d627` |
| [World_Atlas.json](https://drive.google.com/file/d/1-AR-dHfsWF3Gsa6nuMiOC4C_XksIIpqQ/view) | 3.0.0 | `/communities/1`, `EXT-01` | `7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64` |

The recovered originals are retained in the session's `canonical-source-review` evidence directory; `reedbank-kitchen-source-review.json` records the independent source comparison. The committed subset is `mobile/public/blackroot/canon/reedbank-kitchen-3.1.json`, SHA-256 `0446ca3e754d191d9141981375ec818f9e34eea493d8625939b2871dac4f6244`.

The building is 24 × 20 m, centered at `[-120, 0, 2.4]` in Reedbank-local metres, with 0.25 m wall allocations. Its local southwest origin is `[-132, -10, 2.4]`. The community's regional datum is separate; it must not be added to only the rendered building or removed from the player's saved feet position.

| Available room | World east range | World north range | Feet height |
| --- | --- | --- | --- |
| Common room | −132 to −122 m | −10 to −2 m | +2.4 m |
| Kitchen | −118 to −108 m | −10 to −2 m | +2.4 m |
| Passage/stairs | −122 to −118 m | −10 to +10 m | +2.4 m |

The available internal openings remain centered at `[-122, -6, 2.4]` and `[-118, -6, 2.4]`, each 1.2 m wide. The four other internal doors retain their original positions and receive closed leaves for this slice. The south 2.4 m and north 1.8 m external openings likewise retain their exact geometry and remain closed; the Exit control is an explicit scene transition. Door-leaf height, cutaway presentation, furnishing mesh detail, task indicators and camera are visual interpretation.

Blueprint settlement access lanes are at local z = 0 and describe stairs/lifts where grade changes. Neither the recovered JSON nor Blueprint Atlas pages 30–32 supplies an exterior stair/landing profile connecting those lanes to this +2.4 m floor. No surveyed connector has been inferred, and no floor has been flattened to make one.

## Physical optional carry work

The activity uses existing source furnishings. It does not add an NPC, voice, character history, monster, new route or dated story event.

| Stage | Visible objective | Portable basket state |
| --- | --- | --- |
| 0 | Offer a hand at the long serving table, P01 | Home |
| 1 | Collect the repaired river basket, P04 | Home |
| 2 | Carry it through Passage to the covered wash bench, P08 | Empty basket carried |
| 3 | Return the prepared basket to its Common room place | Prepared basket carried |
| 4 | Report back at P01 | Home |
| 5 | Errand complete; explore or view departures | Home; reward already recorded |

P04's source dimensions are explicitly a **placement envelope**, 1.6 × 0.8 × 0.8 m, centered at `[-123.35, -2.95, 2.8]`. Its z coordinate is the prop center, not the floor. The interpreted compact woven mesh occupies a 0.56 × 0.40 m horizontal hull inside that envelope. When carried, the same mesh moves with the existing authored Madger rig; there is no duplicate home basket. The ordinary player clearance is 0.37 m and becomes 0.52 m while carrying, enclosing the actual carried mesh at every tested heading. The original 1.2 m openings remain traversable through ordinary continuous inputs.

The task and carried pose are game staging. The first action does not move the basket; pickup is a separate physical interaction. The empty/prepared state derives from the persisted phase, avoiding a second independent item flag. Picking up is refused when the larger carried clearance would intersect a wall or furnishing. Returning is refused if the actor occupies the restored basket hull. Neither case snaps or relocates the player. The one-time ten-coin reward is granted only after the basket has returned and the serving-table report is made.

The Red-token bowl remains an independent contextual interaction: a paid bowl requires no explanation and does not require this errand. P03, the removable flood board, stays covered and stored on an ordinary day; the source brings it out only for Watermark Night. This slice enacts no Watermark Night event. There is no water or river channel in Common room. Existing cooking/preparation remains in the separate Kitchen.

## Save, scene and renderer boundaries

`world.settlements.reedbank` is additive to the existing profile. Normalization independently retains Burrow and Latchford progress and leaves the existing tagged WAY-02 course/checkpoint validation intact. Only a matching actual journey victory initializes the Reedbank arrival. The interior errand does not alter route completion, five accumulated game days, companion unlocks, the Burrow departure gate or WAY-03 availability.

The host disposes the prior Expedition scene before mounting the Kitchen. It reuses the existing texture lifetime owner, real joystick/keyboard controls, bounded locomotion adapter and adaptive drawing-buffer policy without modifying the Burrow or Latchford scene. Material and geometry ownership includes hidden source meshes and the merged rigid meshes. Small static parts in this new renderer are grouped by their existing material; transforms, normals and UVs are retained. The movable basket stays in its own group. This is not an additional change to Latchford's rendering.

Page hide, lifecycle suspension, explicit exit and scene disposal request the latest physical position even when residual movement is smaller than the periodic autosave threshold. The serialized profile store keeps failed writes in memory, blocks further quest actions, and retries without duplicating the reward. A saved position must pass the same floor, wall, closed-door, furniture and current carried-clearance checks as the rendered walker.

Read-only settlement diagnostics are published after an actual draw. They identify the new session, `place: reedbank`, `space: kitchen`, floor 0, exact position, current carry phase, carried state, observed draw counter, current input and velocity. `frameMs` is the raw requestAnimationFrame callback interval, not GPU execution time or a count of dropped frames. Native structured logs use the existing settlement observation channel with the new place identity.

## Local verification and remaining runtime gate

Local source and contract verification, before any new export/build:

- TypeScript `tsc --noEmit`: passed.
- `node --test scripts/test-reedbank-kitchen.cjs`: 11 contracts passed. These cover exact source identities, 135,876 cross-runtime position samples over four carried phases, continuous doorway traversal, a mid-carry JSON/store reconstruction, restored basket collision, one-time reward, unavailable rooms/floors, malformed saves, and failed-write recovery.
- `node --test scripts/test-reedbank-scene.mjs`: 6 contracts passed. The actual production builder is imported without creating a browser or WebGL context. Every furnishing stays inside its source envelope, the carried mesh fits its collision radius at 24 tested headings, closed leaves retain their recorded widths, rigid batches preserve triangle/normal/UV data, and the scene handoff/save/post-draw boundary is checked.
- The unchanged Latchford settlement and WAY-02 transit suites pass with the new profile integration: 40 total contracts including the 11 new profile/layout cases. The shared texture-lifetime suite adds 4 passing abort/failure ownership cases.
- The complete integrated Expedition command passes 280 contracts and the three selected minimum-scenery contracts, with the same two existing opt-in skips. TypeScript passes; lint reports no errors and the unchanged Expedition context-generation cleanup warning.
- The Android packaging gate now requires all three Kitchen public resources. All 14 offline-resource contracts pass. Before registration, the new cases correctly exposed six failures: each of the three missing or empty files could otherwise pass a self-consistent manifest. Exact same-size tampering still fails the existing source-export hash comparison.

The production builder's **interior-only source inventory** is 29 visible mesh submissions and 3,360 triangles, excluding the Madger rig and any actual GPU execution. These numbers are not a performance measurement.

## Required browser and native input scopes

The existing world browser driver now accepts `MADGER_REEDBANK_KITCHEN=1` only as an extension of the actual WAY-01, complete Latchford and WAY-02 flow. Its additive helper requires the observed same-source victories and hazard-input receipts before entering the Kitchen. It verifies loading-overlay dismissal before a fresh post-dismissal draw, then uses trusted pointer input for the entire errand. The direct stage-2 reload compares the complete durable profile bytes and the new document/renderer against the exact resting carried-basket pose. The helper has one six-minute scope; the existing two-second draw checks and original journey limits remain.

The native continuation uses the original world runner, identified APK, current app PID and existing logcat collector. `MADGER_ANDROID_REEDBANK=1` requires the explicit WAY-02 scope and its completed nine original world and six causeway checks. The original world prefix must complete within 1,200 seconds before Kitchen input; the additional Kitchen scope is separately bounded at 900 seconds. Native assertions require four physical carried-door crossings, a direct stage-2 force-stop into a new app PID, exact rendered position/stage/carry, visible inventory banking and exact atlas reentry. Native UI observations do not establish equality of the entire hidden profile.

The existing normal and selected-APK jobs require the new flags and contract files. Their 15-, 30- and 35-minute job limits, original full/Classic ordering, software-GPU matrix, source checks and publication dependencies are unchanged. Node 22 is explicitly available before the native contracts that exercise the real production geometry.

The browser helper passes 17 contracts; the native helper passes 24, including actual parent-driver opt-in, mandatory same-APK completion and ordering rejection. Five workflow contracts prove effective command environments and failure propagation using inert recording stubs. These are not actual gameplay results. The physical-input models use the unchanged production walker, floor, furniture, carry stages and pixel-quantized transport. The entire 18-waypoint browser itinerary passes at the previously observed 83–105 ms CI cadences, and a separate 160 ms model also passes. An unobserved 250 ms model with an extra held frame exposes an alignment limit and remains an explicit rejected counterexample; no doorway tolerance or runtime gate was relaxed to conceal it.

**Runtime acceptance is pending.** No new Reedbank Kitchen browser gameplay, Android emulator run, physical-device test or APK is claimed by these contracts. The next isolated acceptance must first earn Reedbank through the unchanged Burrow → WAY-01 → Latchford → WAY-02 flow, enter through the visible Kitchen control, physically traverse both narrow doors while carrying, complete all stages, verify the +10 reward once, and recreate the page/process mid-carry with exact saved position and a new scene identity. It must also return to the atlas and reenter without moving the saved actor, inspect the basket/hero/camera and all controls at the narrow viewport, retain actual foreground drawing samples, and verify the original journey totals and prior settlement saves remain unchanged. The immutable CI246/source703 APK remains a separate artifact and contains none of this later interior work.
