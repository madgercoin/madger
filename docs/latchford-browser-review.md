# Latchford browser acceptance review

**PASS for the recorded game export and QA revision below.** One fresh browser attempt completed a real WAY-01 journey, explored all five measured Accord rooms, finished the optional arrival round, and retained exact saved positions through direct page reload and atlas reentry. This is desktop browser evidence; Android and physical-device acceptance remain separate.

## Source and retained evidence

| Item | Recorded value |
| --- | --- |
| Game export source, verified by the run controller before execution | `4d63b335065cdb5e5208edd5450c84f17cecbae0` |
| QA checkout recorded by the driver | `d3eead39cef8499b04f44dacd5b2607713b48be7` |
| Authored source fingerprint | `dbb104be61fa4251ae561854a904ca7077c6f97a503b1fc96899f0d3ab06af50` |
| Exported `expedition.html` SHA-256 | `20e93ffbc5036f62066fa3ec3451f3e26eaeba37088750b628d8d76be61c9a89` |
| Evidence directory | `C:\madger-qa\openways-20261209\latchford-browser-reviewed` |
| Original evidence | `report.json`, `arrival.json`, screenshots `01-burrow.png` through `15-latchford-atlas-reentry.png` |
| Run timestamps | `2026-12-09T03:44:58.002Z` to `2026-12-09T03:50:53.027Z` |
| Browser / automation | Chrome `159.0.8154.58` / Playwright `1.64.1` |
| Actual graphics device | ANGLE, AMD Radeon(TM) Graphics, Direct3D11 |
| Viewport / observed drawing pixel ratio | 430 × 920 / 1 |

The driver records its checkout and exported HTML digest. The controller's separate export verification establishes the game-source boundary; the HTML digest alone is not a complete export manifest. The QA commit adds observation of existing scene diagnostics and does not change the exported game. The supporting records are:

- `C:\madger-qa\openways-20261209\reviewed-4d63b33-export-verification.json` — Windows export preflight.
- `C:\madger-qa\openways-20261209\reviewed-4d63b33-offline-export.log` — offline export log.
- `C:\madger-qa\openways-20261209\reviewed-d3eead3-input-contracts.log` — 121 input contracts.
- `C:\madger-qa\openways-20261209\reviewed-d3eead3-expo-check.log` — successful online Expo check.
- `/workspace/scratch/043d7d27b480/native-analysis/security-integration-4d63b33-npm10/source-provenance-verification.json` — cross-check against the recorded Git source.

The Git cross-check records **209 authored inputs**, all matching committed blobs, with no mismatches and a clean integration checkout.

## Completed gameplay checks

The complete attempt lasted **355.025 seconds**. Its single WAY-01 journey won at **1,080 m after 92.094 seconds**, using visible road cues and real controls. The report retains successful run ID `expedition-1796787984513-2425021690` and its unique saved result.

- Physical joystick movement reached the Burrow East Gate and opened the existing departure map. Successful transit, saved Latchford arrival and a real atlas reload all passed.
- All **15 settlement waypoints** passed. The character used the measured south entry, all four internal doorways, and the north exit; room visits include Passage, Shelter west, Shelter east, Dry store and Guide/wash.
- Contextual notices advanced stages 0 → 1 → 2 → 3 → 4. Coins changed from **14 to 24** once, remained 24 on the repeated completion interaction, and retained the original journey result.
- A direct full-page reload at stage 2 created a new scene and retained the complete local save. Both rendered positions were exactly `[-125.93117723954619,-3.056900171179792,0]` in Shelter west.
- Registered departures opened the existing Latchford atlas. Reentry created another scene at exactly `[-119.94631042549896,5.129546392466542,0]`, retaining stage 4 and the earned reward.

The final save contains both visited locations, WAY-01 completion, two planning days, all five room visits, and no active journey or checkpoint. Browser errors, failed asset requests and protective frame-stall warnings were empty. The helper used read-only diagnostics and profile observations; it did not seed storage, teleport the character, inspect hidden course rows or replace the game's clock.

The first failed attempt remains separately preserved in `latchford-browser`. Its strict stage-2 reload check caught a 2.7 mm difference between an interaction saved during the braking tail and the later saved pose. The corrected acceptance waits for fresh, exactly stationary observations before interaction; movement physics and exact equality were preserved.

## Captured visual review

All ten Latchford screenshots, `06` through `15`, were inspected.

- The arrival name sign now occupies about **258 pixels**, leaving the entrance view visible within the 430-pixel viewport. Its existing world size is bounded by the camera projection, without moving the building, doors or camera.
- The west-shelter screenshot consistently displays the Guide/wash objective, **2 / 4**, and **14 m**. The stage-3 and completed objective displays also agree with their counters and distances.
- The controls and full authored hero are visible in the captured room and exterior views. No wall or furnishing clipping was observed in those images; the captures do not prove every intermediate camera frame.
- Screenshots `08-latchford-restored-inside.png` and `15-latchford-atlas-reentry.png` expose one remaining wording issue in this tested export: the generic welcome still instructs an already-restored interior character to enter the south door.

## Observed draw telemetry

| Session | Accepted observations | First-to-last timestamp span | Raw frame interval min / mean / max | Draw calls | Triangles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Arrival through stage 2 | 1,956 | 32.6163 s | 15.1 / 16.68369 / 18.3 ms | 50–71 | 97,702–98,936 |
| Reload through completion and departures | 8,130 | 135.621 s | 15.9 / 16.68370 / 17.5 ms | 44–67 | 97,134–98,830 |
| Brief atlas reentry | 9 | 0.1315 s | 16.6 / 16.66667 / 16.8 ms | 48 | 97,678 |

These are continuously sampled, foreground post-draw scene diagnostics, separately tagged by renderer session. Across **10,095 accepted observations**, all three sessions reported zero excluded observations and zero unobserved renderer-frame-number gaps. The bounded buffers retain **1,209 raw samples**; per-session summaries cover all accepted observations. The combined weighted mean raw frame interval is **16.683685 ms**.

Timestamp spans can include excluded intervals and are not active-render durations or FPS denominators. Frame-number gaps would indicate unobserved snapshots, not prove dropped GPU frames. The nine-observation reentry is too brief for a performance conclusion. These measurements do not establish Android or physical-device performance.

## Follow-up outside this runtime result

The accompanying initial-guidance wording correction derives the greeting from the room at the actual restored position and the existing objective stage. The fresh courtyard welcome remains unchanged. It changes neither controls nor progression. `node --check mobile/public/blackroot/latchford-scene.mjs` and independent source/report review passed; these are not new gameplay execution results.

**The revised resumed guidance is runtime pending.** It postdates the game export above and must not inherit this browser PASS. The next source-matched APK's reload/reentry checks will cover its visible wording; this copy-only correction does not justify an extra complete browser journey by itself.
