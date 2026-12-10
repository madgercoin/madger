# WAY04 canal road: isolated source integration

## Scope and lineage

This checkpoint selects the reviewed WAY04 course for new outward Latchford-to-Millmere departures and mounts its road in both renderer paths. It is a separate development branch; it is not in delivered build38, has not been exported or packaged, and has no browser or native acceptance result.

The checkout starts at frozen product source **4ce90ab744b453ea837f8ae494beee24346462ad**. The approved course foundation **19cc2d82a20378c6cf98af3cd7e39fe6974d2032** and visual planner **ced0b14adf6a4828b71ecfa272d3e2c09f739f2d** were cherry-picked without conflicts. Their historical review records remain in way04-canal-course.md and way04-road-visual-plan.md. Original worktrees, delivered source/APK, and retained native evidence are preserved.

## Regional facts and arcade interpretation

The course metadata retains the reviewed WORLD_ROUTES/WAY-04 row in mobile/src/game/expedition/profile.ts at e9c880b309a0dee8600614a7154e53618c360597: road, Latchford to Millmere, 44 km, three outward planning days.

The parent reviewer also read MADGER_Journeys_and_Waycraft.pdf, World Bible 3.4 dated 21 October 2026 (491,002 bytes; file identifier libfile_177a4e82b8c881918a6140e584307997). The page 7 excerpt confirms those values and describes awkward repair pieces, one established staffed overnight yard, a separate second overnight arrangement for a three-day passage, and registration of the chosen next leg at the yard. A temporary inspected camp is a possibility, not a second named permanent settlement or a mandatory lodging plot. WAY03 transfer remains a separate decision and timing. The page 3 excerpt says schematic endpoint lines do not imply intermediate junctions. The implementer used those actually read excerpts; this does not claim an independent complete-PDF review.

The 1,080 game-distance units, four course sections, gravel/earth palette and roadside markers remain authored arcade staging. They do not locate the yard or a camp, measure a canal crossing, create a building/access point or simulate lodging. The recovery stretch stays continuous play. Three regional days are added only by the existing successful-arrival transaction, not by crossing its section boundaries. Reverse timing and route authorization remain unchanged.

## Versioned departure, saving and arrival

The exact new selector is WAY-04 / Latchford / Millmere with descriptor **way04-canal-service-road, revision 1**. Unsupported descriptors, directions and revisions cannot select this course. New outward departures carry the descriptor in both the run checkpoint and regional journey, written together through the existing whole-profile store.

The existing paired admission, run-ID, journey-route and completed-ID rules now apply to this independently supported board. A narrow additional admission check rejects invalid WAY04 seeds before the old uint32 normalization could alias their identity. It does not alter historical untagged or WAY02 seed handling.

Old untagged WAY04 revision-1/revision-2 saves retain their original Overgrown items and fork state. Reverse Millmere-to-Latchford departures remain untagged prototypes with their existing timing disclaimer. WAY02 and its internal Overgrown causeway names remain distinct. New tagged runs cannot strip or swap their board halfway through a journey.

A matching win banks earned rewards once, arrives at Millmere and adds the existing three outward days. Defeat clears travel without arrival or a day advance. Failed writes remain visibly pending/error states and retry through the existing store. Arriving by WAY04 does not complete WAY02 or WAY03 and does not grant the Millmere Records House entry, which still requires its existing river eligibility. No profile schema version, route register, access selector or native-save protocol was changed.

## Renderer and player guidance

Both renderer paths consume the same versioned visual planner and physical gap cutter. The authored scene uses one reused road buffer, with separate gravel/earth draw groups, bounded instanced off-road verges and markers, and optional verge stones. The fallback draws the same clipped road rectangles and required markers. The hole bed is over two units below the road; no top surface fills a physical gap.

Planning is cached on a six-unit viewport anchor, seed and detail tier over a 120-unit view. The authored road reserves 4,096 vertices; off-road batches reserve 44 verges, 24 markers and 24 optional stones. The 120-unit view spans at most two material sections. Reduced detail changes only optional verge stones; it preserves the road surface, gaps and required markers. Full-scene construction owns geometries/materials and disposes them once, leaving borrowed textures to their existing owner.

The renderer selects WAY02 and WAY04 explicitly, uses the canal road height for the authored hero, and leaves original Overgrown regions intact. The generated character bridge now contains the planner and course modules. It was regenerated only through the existing compiler prefix ending at the characters/provenance writes; unrelated asset copy/optimization and export steps were not run. The new environment is a mandatory offline resource and its fixture is updated.

The HUD, result label, section hints and map explain the canal road, 44 km / three planning days, recovery stretch and Millmere arrival. Existing touch controls and accessibility identities remain intact. Safe render observations expose only current/earned state, with the existing one-second paused-draw bound; no seed or future-course observer was added.

## Actual CPU verification

The focused suite passed **66/66 tests**, with zero failures, cancellations or skips, in **2.422 seconds**. It covers:

- Determinism, descriptor/seed boundaries, safe gold routes and optional jump/burrow detours in both real-physics layouts.
- Atomic immutable departure pairs, delayed writes, failed-write retry, damaged-pair rejection and exact resumed used-item/course identity.
- Old untagged/reverse compatibility, matching arrival, defeat, one-time banking and unchanged Records House exclusion.
- Actual Three.js geometry buffers, physical gap cuts, full/reduced parity, cache reuse, hero grounding, explicit environment switching and owned-resource lifetimes.
- Existing WAY02 contracts and actual exporter CLI fixtures, including stale-runtime rejection.

The full mobile TypeScript check exited **0** in **2.156 seconds**. It used the existing locked dependency tree through a temporary node_modules junction to C:/madger-dev/river-millmere-integration-20261210/mobile/node_modules. All non-root lock package entries matched exactly; no install, dependency or lock change occurred.

The first focused run had 65 passes and one test-fixture failure: a JSON clone dropped existing undefined own keys in the nonmutation comparison. The test now uses structuredClone; no production behavior changed for that correction. Its failed log is preserved. The host also could not print Unicode checkmarks to its cp1252 console after the complete log had been written; subsequent reporting uses escaped JSON. This did not interrupt or hide the completed test result.

Evidence is retained at C:/madger-qa/openways-20261210/way04-integration-review. The final source receipt lists exact changed files, hashes, syntax/diff checks and these logs. This is focused verification plus full typecheck; it is not a claim that a new full release suite, web export, browser or native run passed.

Reproduce from mobile with the existing exact dependencies:

    node --test scripts/test-canal-road-course.cjs scripts/test-canal-road-visual-plan.cjs scripts/test-way04-transit.cjs scripts/test-canal-road-environment.mjs scripts/test-way02-transit.cjs scripts/test-causeway-environment.mjs scripts/test-offline-revision.mjs
    node node_modules/typescript/bin/tsc --noEmit

The four WAY04 suites are wired into test:expedition. Existing small test/browser fixture loaders explicitly list the new course module, and scene loaders also list the visual planner; those one-line dependency edits do not run a browser or change a runtime test sequence.

## Remaining acceptance

Independent source review is required before integrating this branch into a release source. Actual renderer compilation, camera/road readability, touch steering and optional detours, paused/cold recovery, arrival/bank-once behavior, resource measurements and the Records House gate need bounded browser/native acceptance. A later playable release also needs its normal complete source/export/build gates and source-matched APK. No current build or device result is borrowed to claim these new WAY04 scopes passed.

## Follow-up: reject unsupported revisions before cache reuse

Independent review found that the fallback renderer could reuse an already cached revision-one plan when a malformed revision-two descriptor kept the same seed, viewport anchor and detail tier. A focused regression first reproduced that missing rejection on the unchanged integration source. The fallback now rejects the unsupported revision before it can reuse or draw any cached surface. The generated bridge and its source provenance were regenerated with the existing compiler. All eight environment contracts and the full TypeScript check passed after the guard; valid course geometry, saving and progression are unchanged. The original source checkpoint and its complete validation evidence remain preserved. This follow-up has no browser, native or APK acceptance claim.
