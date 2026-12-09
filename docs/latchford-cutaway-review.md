# Latchford cutaway and entrance-sign review

## Change and source identity

Camera commit `e4ffb53ffa3db81424eb337ed4e8b2222931c5c0` replaces the global upper-wall fade with camera-to-character occlusion against the unchanged measured wall boxes. Far and side walls remain opaque, obstructing surfaces ease independently, and cold reentry initializes their visibility. The roof deliberately retains its broader entrance/interior reveal policy.

The camera-side plane guard preserves the opposite wall at the retained west-room position `[-129.45,-3,0]`, despite character-silhouette padding. Its regression uses the production cutaway and measured geometry.

Commit `f5e613d2825086dd6576c072b1d406dbf9535ed0` moves only the decorative Accord label forward of the existing roof overhang. Its 3 m elevation, depth testing and width cap remain. The original A/B exposed the backing beneath the restored opaque roof; the final regression reproduces that overlap and verifies clearance.

No measured wall, doorway, floor, collision, source record, character geometry, UV, lighting pass or static-culling policy changed. Ten focused cutaway tests pass, including 324 ray/triangle sign-clearance samples. Existing Latchford movement/profile and scene-resource tests also passed.

## Original cutaway A/B

One bounded host-Chrome capture compared frozen `87a41ec1648b9ba437e0f6faa79c7917cf47a907` with `e4ffb53`. All eight original PNGs were inspected: courtyard, Dry store from two headings, and near-west-wall pose. It completed in 13.219 seconds, exit zero, with no reported JavaScript/request errors or remaining graphics processes.

Interior comparisons visibly retain room depth and have identical draw-call/triangle counts. Restoring the existing exterior roof adds two submitted calls and twelve triangles in the courtyard fixture. No new geometry was added. The courtyard sign defect was corrected in the follow-up commit.

Evidence: `C:\madger-qa\openways-20261209\cutaway-e4ffb53-visual\output`.

## Final sign A/B

One bounded capture compared immutable `e4ffb53` with `f5e613d` at default, lowest and highest frontal courtyard pitch and doorway approach. It ran December 9, 2026, 23:25:41?23:25:53 UTC in 13.264 seconds, exit zero. All 83 frozen inputs were verified, with no reported runtime/request errors and no competing or remaining graphics processes.

All eight original images were inspected. The corrected sign's full backing, border and title clear the roof in these fixtures. Madger and the measured doorway remain visible.

| Fixed scene pose | Calls before = after | Triangles before = after |
| --- | ---: | ---: |
| Courtyard, default pitch | 73 | 58,172 |
| Courtyard, lowest pitch | 73 | 58,316 |
| Courtyard, highest pitch | 70 | 57,940 |
| Doorway approach | 73 | 58,112 |

Chrome 159.0.8154.58 used the Windows AMD D3D11 host renderer. PNG/device viewport is 480 ? 960; the minimal fixture reports a 981 ? 1961 CSS layout viewport because it omits the full application's viewport metadata. This is comparative 3D sign-clearance evidence, not full mobile UI sizing, earned gameplay, native acceptance, animation quality or sustained FPS.

Evidence: `C:\madger-qa\openways-20261209\cutaway-f5e613d-sign-visual\output`. Its parent retains frozen source inputs, hash inventory, capture script and hard-bounded supervisor.

## Original report identities
- Cutaway A/B `report.json`: 10,292 bytes; SHA-256 `ee0a3ffce9ac0b0bad8ce4c71cdd4f00701bdf1c8876a3e122bf8a3d3ad21fcb`.
- Cutaway A/B `controller.json`: 205 bytes; SHA-256 `b681ffd9bc79d69de37787e3cca6ff304be38b2c3650fe61ebf818d4bd3be905`.
- Sign A/B `report.json`: 10,373 bytes; SHA-256 `188f40793f613f7535eb32510454016346f6fd2f17524c49637738325783e6bd`.
- Sign A/B `controller.json`: 204 bytes; SHA-256 `feab0a5903f95808b49b16b1bb20c34eebedbc148897d145309dbb82e71b255b`.

## Remaining acceptance

These presentation changes are newer than the delivered CI246 installer and frozen CI247 Kitchen APK. Neither older APK can establish native acceptance of this presentation. Source-matched browser/native travel and physical-device/performance work remain separate release gates. PR149 remains a development draft.
