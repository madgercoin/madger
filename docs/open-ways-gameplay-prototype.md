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
Extend the implemented freely navigable Burrow surface hub with measured building interiors and underground districts, retaining World Bible 2.1 geometry and the east public gate. Build unique approaches and playable interiors for Latchford and Stonewake, route-specific monsters and wildlife, civilian allies, enemy factions, rescue encounters and optional exploration. Do not invent intermediate canonical roads from schematic connections. Snow White remains a non-speaking dog in story canon; existing offensive gameplay role, Gorilla White defensive role and Madger Bot electronic support are retained. Implement remaining modes against route constraints and measured habitat blueprints.


## Burrow surface simulation
The public-circulation hub uses the Bible source coordinates and BP-00/BP-17–20 crossing and threshold constraints. All 16 landmarks remain fixed; three crossings only. Private relay, spring inspection and reserved doors are not public walkways. A local supply quest is a game prototype, not a newly dated episode: the player accepts the requisition at the market, carries it to the workshop and files the receipt at Records House. Reward and visited stations are serialized with the existing game profile. Continuous movement and collision tests are included. Building interiors, underground districts and full story scenes require later authored assets.


## Rendering and verification update (2026-12-07)

The Burrow's full 22-waypoint physical-input playthrough completed on the connected development computer with both hardware and software graphics. It accepted the market requisition, reached the workshop and Records House, retained position and quest progress after reload, opened travel at the East Gate and restored a saved Latchford transit without claiming arrival. This is browser evidence, not Android or physical-phone acceptance.

The settlement now uses the existing expedition cutout foliage treatment, retaining original scan geometry and maps while removing duplicate blended leaf passes. Transit scans receive conservative per-instance visibility checks at all quality settings, including startup. Four frozen real-WebGL comparisons retained identical pixels while reducing submitted triangles by 13.9-18.0% at starting/full settings; minimum rescue quality was unchanged. The previous Android 533 ms frame stall remains an open verification item, and its 400 ms protective pause is unchanged.

The input test observes fresh post-render position, input and velocity, releases through actual pointer events and waits for braking. It retains the original deadlines and 1.5 m final stopping bound. Failure reports preserve the active target and latest observation. Set MADGER_SOFTWARE_GL=1 to repeat it using software graphics; MADGER_HUB_EVIDENCE_DIR can preserve a separate run's screenshots and report.

Windows checkouts retain LF bytes for the seven provenance-hashed TypeScript inputs. The Android build retries only the verified published-plugin resolution failure and explicit transient dependency transport errors, at most three attempts; every log is retained and all other build/release failures remain fatal.
