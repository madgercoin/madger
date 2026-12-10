# WAY03 river source checkpoint

Reedbank to Millmere is the next distinct river route in the existing Open Ways register. This checkpoint preserves the exact route card and both community records before a playable river mode is implemented. It does not enable WAY03 or change existing journey, Kitchen, profile, save or reward behavior.

## Retrieved authority

The original Drive files were retrieved on 2026-12-09 and their complete raw bytes independently hashed. Both hashes match the previously recorded project authority; their Drive modification dates remain in October 2026.

| Original source | Edition | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| [Journeys_Bible.json](https://drive.google.com/file/d/1PgC9UW2S1K1OZGgmPUs2ck1Jh-tWm1Ca/view) | 3.4.0 | 55,052 | `565e5bffc7b258485280742ef522e9720c697d9187759830faca4f8da4825bde` |
| [World_Atlas.json](https://drive.google.com/file/d/1-AR-dHfsWF3Gsa6nuMiOC4C_XksIIpqQ/view) | 3.0.0 | 217,709 | `7350200ca9a5874dca3d77e6608f8ab36cd0233ba888b5cb70ba3f6125950e64` |

The bundled `mobile/public/blackroot/canon/way03-3.4.json` retains the exact WAY03 card, the two exact Atlas community records, the coordinate/travel convention, and the Journey Bible's general rules. Each community is also exactly equal to the independently retained copy in the Journey Bible. The subset creates no new geography or named place.

## Constraints for implementation

- **Route and direction:** WAY03, Reedbank/EXT-01 to Millmere/EXT-04, river, 58 km, two scheduled planning days. The two days already include upstream/current and docking allowance. Do not add that allowance again. Reverse passage needs a fresh current and berth assessment; the outward schedule is not automatically a return timetable.
- **Arrival:** A boat report records direction, water mark, passengers and berth. A receipt or relay message must not mark the player or vessel as physically arrived. A future game board needs its own earned arrival and recovery behavior.
- **Geometry:** The regional endpoints are Reedbank `[5, -45]` km and Millmere `[54, -36]` km, with local civic datums of 4 m and 8 m respectively. The map connection is schematic, not a surveyed channel or dock layout. Do not derive a physical shoreline, stair, berth or building footprint by interpolating these anchors.
- **Distinct modes:** WAY02 remains the raised road causeway. A river mode must be visibly and mechanically distinct, with current, approach and docking represented without repurposing the road challenge or inventing instantaneous travel.
- **Settlement character:** Reedbank has raised river houses, timber wharves and flood stairs; low wharves close in floodwater and boats follow marked channels. Millmere has working canals, painted mill wheels, brick workshops and planted bridges. Wheel pits and locked sluice works are industrial hazards, not secret monster entrances.
- **Story scope:** The sealed-receipt-before-boat example is an optional story idea, not an adopted episode or dated event. Preserve the established calendar and character/technology limits.

## Existing implementation and next acceptance

At this checkpoint `mobile/src/game/expedition/profile.ts` still records WAY03 as `playable: false`. The new reference is not imported by a renderer and changes no route availability. The existing saved-course identities and prior arrivals remain unchanged.

Before enabling the route, recover or reconcile the isolated river working copy mentioned in earlier project history. It was not found in the currently inspected Windows worktrees or available scratch locations; that does not establish that it never existed elsewhere. Preserve any recovered code instead of overwriting it.

A subsequent implementation must separate authored game staging from measured canon, preserve direction and actual arrival, support continuous steering/current/docking, and recover the same vessel/journey state after interruption. It must earn access through the current journey graph, retain the original profile and safeguards, and pass real-input browser and source-matched Android checks. The full physical-phone and sustained-session requirements remain separate.

## Validation

The checkpoint generator parsed both complete originals, checked their recorded byte counts and SHA-256 values, compared the selected route and both community records for exact equality, and confirmed the route card's endpoints, mode, length, outward duration and current/docking condition. These checks validate the source records. They do not constitute real-input gameplay or Android acceptance.
