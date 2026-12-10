# Millmere exterior survey foundation (isolated)

Based on exact reviewed e9c880b309a0dee8600614a7154e53618c360597. The existing
source subset retains SHA-256 81bdba2be3b308fa9f20e2531c891530ebd7572b9b02a86f244ca9966a76f432.
This module derives immutable survey-space geometry for a future exterior
overview and collision design: 59 building footprints, 118 facade door
positions, six districts, six public lane alignments, and the three canal
coordinate references. It does not alter the mounted Records House.

The surveyed 6 m lane centerlines terminate at the civic anchor (0,0,0).
The Records House occupies x=-12..12, y=-9..9 at +1.2 m. All six route
alignments overlap its footprint in plan. The two western lane alignments
also overlap Varr Workshop; the two eastern lanes overlap Wheelstill Market.
Ten segment/building overlaps are reported, including conservative
half-width corridor end caps. This is a horizontal geometric audit, not
evidence of physically blocked grade-separated access. The source notes
stairs/lifts where grade changes but supplies no connector geometry.
The two central alignments have repeated civic-anchor points, which are
retained in the source but not converted into zero-length segments.

The main and secondary canals have coordinate references but no reviewed
widths, extents, crossing structures or berth/door transitions. The module
therefore explicitly reports traversal, door connections and walkability
as unverified. No invented detours, bridges, access permissions or route
unlocks are introduced. The conservative axis-aligned corridor is a
survey diagnostic, not a final character collision mesh.

Eight focused Node tests passed, including exact bytes, measured
inventory, all ten overlaps, tangent-only corridor contact, malformed
source rejection and immutable output. No GPU, app export, full build,
emulator or Actions rerun was started. This is an isolated implementation
for later independent review and integration, not a playable new area
or a new installer. Add the module to the required packaging inventory
and run real-input exterior tests only when a reviewed scene is mounted.
