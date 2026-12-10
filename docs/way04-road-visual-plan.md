# WAY04 road visual plan (unmounted)

Historical foundation record: the status and test result below describe its original isolated commit. The later source-only integration and additional read canonical excerpts are documented in [way04-integration.md](way04-integration.md); neither checkpoint is in delivered build38.

Independent local increment above 19cc2d82a20378c6cf98af3cd7e39fe6974d2032.
The parent course is still under independent review. This change does not
modify it, select a departure, grant arrival, change saves, or mount a scene.
It is excluded from the frozen build38 application.

The pure planner uses the existing WAY02 gap footprint cutter for the
WAY04 arcade obstacle layout, with exact 0.82 lane half-width and 1.55
longitudinal half-length matching the shared collision rule. It clips the
road to the course and each of the four authored section boundaries.
Provisional compacted gravel and packed-earth materials and section palette
are visual design choices, not geographic or architectural claims.

Full and reduced detail produce identical road surfaces, with roadside
posts and staging markers preserved. Only optional verge stones are removed
in reduced detail. Props are globally anchored on a 12-unit grid, outside
the playable road. Adjacent half-open viewports do not duplicate or omit
prop centres. The viewport is capped at 120 game units.

Do not call this generator per animation frame: a future renderer should
cache course/view chunks and batch or instance the resulting geometry.
Actual draw count, native WebView integration, camera readability, shadows,
terrain continuity, resource lifetime and device performance are untested.
The plan introduces no physical canal crossing or named overnight site.
Full Journeys Bible review remains outstanding.

Verification: 19/19 focused Node contracts passed (13 existing physics,
6 new visual-plan contracts), 946.7905 ms total. Strict standalone
TypeScript check exited successfully. Existing build38 dependency tree was
used read-only; no installs or lock changes. No renderer, native emulator,
APK, CI or publication operations were launched.

From mobile, using an existing matching dependency tree:
    node --test scripts/test-canal-road-visual-plan.cjs scripts/test-canal-road-course.cjs
    node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --skipLibCheck src/game/expedition/canal-road-visual-plan.ts

Next gate: independent review of the parent course and this plan, then
explicit versioned departure/profile integration, scene mounting and
real-input acceptance. No playable-route or release claim is made.
