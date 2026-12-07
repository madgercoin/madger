# Open Ways: playable travel prototype (2026-12-07)

This stacked draft extends the current 1.5.1 Expedition source, without merging into the Play Store release candidate. World Bible 3.4 Journeys & Waycraft pp. 4–19 governs all 16 route IDs, endpoints, travel modes, distances and planning days. The three corrected values (15, 6, 4 days) are retained. Regional anchors derive from the established atlas projection; Bellwater Narrows is a local passage from Lumen Tide. The map does not survey physical roads or establish new canon intersections.

## Prototype
- Open Ways atlas and five playable road links. Seeded existing Expedition boards are transit challenges; they do not yet reconstruct the surveyed geography, settlements or route-specific ecology. Symmetric returns use prototype game days, not an asserted canon timetable.
- Travel intent and run checkpoint are persisted atomically through the existing save key. Winning advances the current location; defeat does not teleport. Existing rewards, discoveries and earned companion roles remain intact.
- Live horizontal drags instead of release-only steering, existing physical movement and collision retained. Authored hero uses actual displacement and route tangent for smoothed yaw, head and tail follow-through, and blended aerial pose. Camera and lighting ease along the selected route.
- Increased normal-map definition and high-end texture filtering; bounded higher-resolution buffer requires sustained fast lobby frames and drops on pressure. No new post-processing passes or shadow shader variants.

## Release acceptance
Run all existing tests, typechecking, native WebView and browser playthrough, actual phone screenshot review, 20-minute sustained graphics/audio test, journey save/recovery and world map accessibility. New prototype is not an APK, production AAB, approval or verified visual upgrade. Never relax the 400 ms protective pause or reuse older APKs.

## Next increment
Recreate the freely navigable Burrow hub against World Bible 2.1 geometry, including the east public gate. Build unique approaches and playable interiors for Latchford and Stonewake, route-specific monsters and wildlife, civilian allies, enemy factions, rescue encounters and optional exploration. Do not invent intermediate canonical roads from schematic connections. Snow White remains a non-speaking dog in story canon; existing offensive gameplay role, Gorilla White defensive role and Madger Bot electronic support are retained. Implement remaining modes against route constraints and measured habitat blueprints.


## Burrow surface simulation
The public-circulation hub uses the Bible source coordinates and BP-00/BP-17–20 crossing and threshold constraints. All 16 landmarks remain fixed; three crossings only. Private relay, spring inspection and reserved doors are not public walkways. A local supply quest is a game prototype, not a newly dated episode: the player accepts the requisition at the market, carries it to the workshop and files the receipt at Records House. Reward and visited stations are serialized with the existing game profile. Continuous movement and collision tests are included. Building interiors, underground districts and full story scenes require later authored assets.
