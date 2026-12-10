# WAY-04 canal service road: isolated course foundation

Historical foundation record: the status and test result below describe its original isolated commit. The later source-only integration and additional read canonical excerpts are documented in [way04-integration.md](way04-integration.md); neither checkpoint is in delivered build38.

## Status and source

**Unmounted candidate. Not in build 37 or any APK.** This change adds a pure course generator, its focused CPU contracts and this review record. It does not change a departure, profile, save admission, renderer, travel transaction, reward banking or access grant. The existing WAY-04 connection continues to use its existing generic course.

The verified regional source is commit **e9c880b309a0dee8600614a7154e53618c360597**, file **mobile/src/game/expedition/profile.ts**, **WORLD_ROUTES / WAY-04**:

| Field | Reviewed value |
| --- | --- |
| From | Latchford |
| To | Millmere |
| Mode | Road |
| Regional distance | 44 km |
| Outward planning duration | 3 game days |
| Route brief | Canal service road and overnight staging. |

The full Journeys Bible was not available to this task and was not revalidated. This foundation introduces no surveyed road geometry, named overnight stop, approved building connection or new access point. The 1,080 game-distance units are an arcade course, not a conversion of 44 regional kilometres. The staging section remains continuous play; it does not advance the world clock or perform an overnight transaction.

## Recovered draft and corrections

The scheduled draft was recovered from an untracked file above the same e9 source. Its original 4,621 bytes are preserved unchanged at:

    C:\madger-qa\openways-20261210\way04-canal-course-review\original-canal-road-course.ts

Original SHA-256:

    abf1cd2b163ee86a0c3253c6643c3c6ac8b3cc3cebf2f26c1da48cb093560d84

The recovered implementation needed these narrow corrections:

- Accept only unsigned 32-bit integer seeds. The shared random generator and fresh run normalize seeds to uint32; larger accepted integers would silently alias a different serialized seed identity.
- Preserve the centre lane as positive zero when mirroring, so a JSON round trip does not change its numeric representation.
- Move the optional tech-cell to the opposite lane from the next required guide coins. Its distance and action remain unchanged.
- Correct the normal obstacle-row spacing comment to 52-62 units, separate from the larger staging break.
- Pin the reviewed route record in metadata and constrain the private hazard-row type to the static palette the course actually uses.

## Authored course contract

The independent descriptor is **way04-canal-service-road / revision 1**. Parsing requires exactly its own id and revision fields and rejects extra keys, inherited descriptors and unsupported revisions. This descriptor is deliberately not added to the production TransitBoard type or its selectors.

The course has 120 stable item IDs in a separate namespace starting at 24000. A seed chooses one of two mirrored lane layouts and deterministic cosmetic phases. Both layouts use the same distances and item identities. The generator returns independent mutable item objects for the existing physics interface.

| Section | Game distance | Role |
| --- | --- | --- |
| Departure | 0-180 | Initial gold trail and two separated obstacle rows |
| Service road | 180-590 | Alternating open lanes with gold guidance |
| Staging approach | 590-770 | Hazard-free recovery interval with heart, shield and relic |
| Millmere approach | 770-1080 | Final open-lane rows and finish rewards |

There are 15 static obstacle rows. Each retains a gold-marked open lane; crates, mud, roots and gaps occur only in the other lanes. No fork entrances, chambers, companion joins, roads or doors are created. Optional Snow, Guardian and Bot fragments plus a treasure cache lie between obstacle rows and away from the next required guide lane. Jump pickups retain an explicit height requirement; burrow pickups require the existing burrow action.

The generator itself does not award or bank anything. Tests use the existing core collision and reward functions. Future production integration must choose and validate the appropriate admitted run state before these items can become playable.

## Verification

The focused Node suite passed **13/13 contracts** in **901.6912 ms** with the existing locked dependency tree. A standalone strict TypeScript check of the new module and its imported type graph exited 0 in 0.421 seconds. No package installation or dependency/lock change was made.

The contracts cover:

- Exact reviewed metadata and descriptor/uint32 rejection boundaries.
- Eight representative seeds, deterministic regeneration, independent outputs, stable sorting and IDs distinct from existing course namespaces.
- Both mirrored layouts, frozen section boundaries and a free gold lane at every obstacle row.
- Actual shared fixed-step physics for complete gold-following runs in both layouts, with zero damage and no hidden forks or required action.
- The staging heart/shield interval without a stop or world-time skip.
- A paused JSON physics snapshot with identical course IDs, used-item state, resumed final state and event sequence.
- Correct versus missing/wrong jump or burrow action, exactly one reward, and no duplicate award after a snapshot inside the pickup window.
- Every optional detour followed by a successful rejoin and full-course finish in both layouts, using actual steering/action physics with zero damage.
- Continued rejection by production departure/checkpoint selectors; the existing untagged generator remains unchanged.

The physics fixtures are explicitly isolated. They do not create an admitted WAY-04 save, bypass a profile gate, prove native durability or represent a rendered player session. Optional-reward fixtures initialize the existing Overgrown reward state and exclude unrelated fork discovery only within the test.

Reproduce from the mobile directory with an existing matching dependency tree:

    node --test scripts/test-canal-road-course.cjs
    node node_modules/typescript/bin/tsc --ignoreConfig --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --skipLibCheck src/game/expedition/canal-road-course.ts

When using the already verified dependency tree from another checkout, set NODE_PATH for the CJS test and use that tree's TypeScript binary. No install is required.

Evidence is retained in C:\madger-qa\openways-20261210\way04-canal-course-review. The first 12-contract run passed. The first added full-course detour fixture omitted the existing hero reward initialization and failed its award assertion; it was corrected to use freshOvergrownExpedition. The failed log is preserved. No course gate was weakened to pass it.

## Remaining integration gates

This source checkpoint is suitable for independent review, not release acceptance. Mounting it requires a separately reviewed versioned board selection, atomic route/run/profile binding and backward-compatible checkpoint admission. Its rendered road surface must agree with the authored gaps and hazards. Player guidance, touch input, optional detours, recovery and correct Millmere arrival need actual UI/native validation, followed by a source-matched APK. None of those gates was run or claimed here.
