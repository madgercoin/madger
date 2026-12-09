# Latchford arrival and Accord refuge

This development slice continues the existing Open Ways campaign. It does not move the Burrow, replace its surface scene, change its East Gate authorization, add regional connections, or redesign Madger or the earned companions. A won matching journey to Latchford records the arrival using the existing serialized profile transaction. Failure stays at the origin. Once no journey is active, **Enter Latchford** opens a continuously walkable settlement and the single-floor Accord Convoy House.

## Source and interpretation

The bundled subset is `mobile/public/blackroot/canon/latchford-3.0.json`. Its reviewed SHA-256 is `5231e758f6fc3fd4975a90c3a35c1491ee55c6b5409b83ebf85b8e332b6eaed5`. The source fixture test deliberately pins its complete bytes so a geometry or narrative change needs another explicit source review.

| Original editable source | Edition | SHA-256 | Drive source ID |
| --- | --- | --- | --- |
| Blueprint_Data.json | 3.0.0 | `fba915b1c13a56caee9b065779ce8446797eb5b8648a18248e6895c08b4c6df8` | `1f2Q6WXIjO61rf3t2T6MyDF0ovmvgtXiy` |
| World_Atlas.json | 3.0.0 | `7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64` | `1-AR-dHfsWF3Gsa6nuMiOC4C_XksIIpqQ` |
| Living_Places.json | 3.1.0 | `d75c96d682b335211209c231557d8c681ae61551672acd57afb075d0aa13d627` | `1fSqli41UyYUeIKje68ipIFA3jFU0v7YP` |
| Journeys_Bible.json | Route and handoff reference | `565e5bffc7b258485280742ef522e9720c697d9187759830faca4f8da4825bde` | `1PgC9UW2S1K1OZGgmPUs2ck1Jh-tWm1Ca` |

The EXT-03 community record, complete settlement, 49 building instances, 98 exterior door records, full Accord plan and nine selected module exterior field sets match the recovered originals. The measured modules provide actual wall and ridge heights, including MOD-11's 6 m wall elevation. Local coordinates are east/north/up metres; `h=0` is Latchford's datum, 12 m above the Sunwell. Buildings and player use that same local datum.

The source records **three wagon approaches: west, east and south**. The six district access polylines are local lanes, and the Six Roads Inn name does not create six incoming roads. No source currently maps WAY-01 to an exact local arrival coordinate. The spawn `[-120,-11,0]` is therefore disclosed gameplay staging outside the measured south entrance, not an asserted surveyed route endpoint.

The supplied lane centre lines intersect the B01 and B02 footprints. The game keeps both exact sources without treating this overlap as permission to cut a side doorway or route through a building. Displayed lane strips are clipped at every solid footprint. Free movement between the existing civic/Accord court buildings uses a flat local-datum surface treatment. That ground treatment is an implementation interpretation: it does not establish a new measured court outline, named lane, tunnel, hidden hatch or indoor road.

Movable sleeping mats, storage, wash tray, notice markers, window bay spacing, signs and the optional arrival round are game presentation. The Accord name label sits forward of the unchanged roof overhang by its maximum billboard vertical half-height, keeping its 3 m elevation, depth testing and viewport width cap. They do not shift any source wall, doorway, floor or staircase. This scene has no invented story NPC likenesses. The existing authored Madger rig supplies walking and turning animation.

## Measured interior and public access

| Accord feature | Exact local specification |
| --- | --- |
| Footprint | Centre `[-120,0,0]`, 20 × 16 m, one floor |
| Wall / storey | 0.25 m walls, 3.2 m wall height |
| South entry | `[-120,-8,0]`, 2.4 m clear allocation |
| North exit | `[-120,8,0]`, 1.8 m clear allocation |
| Passage | 4 × 16 m, x from -122 to -118 |
| Shelter west / east | Each 8 × 10 m, south portion |
| Dry store / Guide-wash | Each 8 × 6 m, north portion |
| Internal doors | 1.2 m at `[-122,-3]`, `[-118,-3]`, `[-122,5]`, `[-118,5]` |

All five Accord rooms connect through their actual doors. The source describes refuge, supplies and guidance; it does not make Dry store or Guide/wash staff-only. The Six Roads Inn and North Relay Rooms remain closed exterior shells in this slice. The Inn's private sleeping quarters are not authorized by meal access, and no interior is created for them.

The independent movement adapter uses bounded swept substeps, continuous acceleration, sliding collision and the existing walk/sprint speeds. It rejects wrong local elevations and cannot penetrate closed footprints. The camera eases closer indoors. The roof fades within 2 m of either measured entrance and while inside. Only upper walls that obstruct the current camera-to-character view fade; far and side walls retain their full height and opacity. Each surface eases independently as the camera orbits, enters or exits. First-draw cold reentry initializes the correct visibility; later zero-time frames retain their previous opacity. The measured wall geometry, texture coordinates, doorway openings, collision and player position remain unchanged. One renderer and one authored character instance are alive at a time, with adaptive drawing density and lifecycle input clearing.

## Optional arrival round and persistence

The optional round uses movable public notices within the measured rooms:

1. Check in at the Arrival desk in the Passage.
2. Read the Traveler list in Shelter west. Passenger and goods records remain separate.
3. Collect the Route briefing in Guide/wash, reached through its north internal door. Its warning distinguishes the lower Reedbank river branch from the separately assessed high route.
4. Return to the Arrival desk. The transaction records completion and grants 10 gameplay coins once.

These coins are the game's existing earned currency. The round grants no new road or gate authority. Registered departures in the north Passage open the existing world atlas. The full 16-route register and the five current playable road connections retain their established endpoints, travel modes and planning days.

`world.settlements.latchford` holds position, derived civic/Accord space, floor zero, objective stage, notice visits and room visits. Old profiles remain compatible; a repeated arrival preserves previous progress and location. Save writes share the existing queue and recovery mechanism. If a write fails, the latest transaction remains in memory, movement pauses behind a retry control, and the same transaction can be saved without paying the reward twice. Reentry also normalizes impossible positions against the same closed footprint and wall boxes used by the scene.

## Verification and remaining runtime acceptance

`node --test mobile/scripts/test-latchford-settlement.cjs` covers the source-byte contract, exact source IDs/dimensions/doors, profile-to-scene collision agreement, all-room continuous movement, both exterior doors, private-building and side-wall rejection, slow-frame swept movement, clipped district lanes, matching won arrivals, mid-quest reload, one-time reward, wrong-room/elevation/proximity rejection, profile isolation, malformed saves and failed-write retry. Existing Burrow and Expedition tests remain required. `node --test mobile/scripts/test-latchford-cutaway.mjs` separately checks camera/body occlusion against actual production geometry, near/far wall separation, both measured door approaches, camera orbits, smooth transitions, lifecycle timing, arrival-label depth clearance at frontal camera pitch extremes and unchanged scene resources. These source tests do not replace visual browser/native acceptance of the new presentation.

The [camera and sign review](latchford-cutaway-review.md) records the immutable visual comparisons, original report hashes, corrected roof overlap and fixture scope limits.

Unit input simulation is not browser or emulator gameplay evidence. The real-input acceptance must first win WAY-01 through its visible controls, then use **Enter Latchford**, walk through the south doorway, complete the notices, reload mid-quest and reenter, verify the one-time reward, leave through the north doorway, open the existing departures map and restore saved state. No saved-state seeding or hidden route-state injection can stand in for this journey. The new `madgerSettlementDiagnostics` / `MADGER_OFFLINE_SETTLEMENT_FRAME` observation is read-only post-draw telemetry tagged with place, room, floor and scene session. Existing Burrow and Expedition observers are unchanged.

An APK predating these files does not validate this slice. It requires a new source-matched installer and completed browser/native testing. A successful emulator result alone is not a physical-device or production-release claim.
