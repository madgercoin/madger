# Atlas itinerary planning (isolated, not in build 37)

Based on e9c880b309a0dee8600614a7154e53618c360597. The selected atlas
destination now displays the shortest supported itinerary by estimated
game days, then distance, then leg count. These are registered route
planning allowances, not real-time travel durations. Prototype road
return days are explicitly marked; the outward-only river never supplies
reverse travel. Unfinished destinations have no invented itinerary.

The pure planner uses the existing departure selector at each hypothetical
stop. Its state includes the two existing WAY-02/Reedbank proof facts that
control outward WAY-03 eligibility. It does not modify the profile, start a
journey, grant the East Gate authorization or open a settlement. A road
arrival at Millmere still does not unlock the earned-river Records House
visit. An active road journey blocks planning. The displayed estimates are
conditional on successful completion and actual departure eligibility at
each stop; the original departure controls and authorization remain intact.

Focused verification: 15 Node tests passed (five new planner contracts and
ten existing river-journey contracts). The graph contract exercises all 15
origins × 15 destinations × two river-support states and checks every
returned leg against the actual selector. Strict standalone TypeScript
check of the pure planner and dependency graph and TSX transpilation
passed; the first CLI invocation reported TS5112 because TypeScript 6
requires --ignoreConfig for explicit file lists. No product threshold
changed. The new tests are wired into test:expedition without modifying
dependency pins or lockfiles.

No app export, browser or Android gameplay, full mobile typecheck,
independent review or release acceptance performed in this isolated
increment. The frozen build37 source, emulator evidence and active root
continuation are untouched. Integration requires renewed browser/native
atlas interaction checks and an updated exact-source APK, not a claim that
this is already present in build37.
