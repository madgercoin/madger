# CI247 native failure review

The two native failures reproduce two distinct observed classes from CI246. SwiftShader lost the host QEMU process to **SIGSEGV** after the market/cold-relaunch boundary. Lavapipe completed that hub check, then the original Overgrown run correctly entered its protective pause after a **533 ms** running gap; its separate Classic test subsequently rejected an over-age live hierarchy observation. Neither failure licenses relaxed gameplay, freshness or release gates.

## Source and evidence identity

[Mobile CI247](https://github.com/madgercoin/madger/actions/runs/48254753057) checked out merge `926f9ef3e7ae254d5795d8c893e0a5b640971b51`, comprising draft head `ddc2fb73b03b7c67b00e2a39f0e8774ecb0a42c9`. Both native reports identify APK SHA-256 `9ad6f9abe75320f3cbb7ec768bcc08ec6f30d1eac14aa349086d78d2bd4ed392`. Original ZIPs, member manifests, normalized job logs, screenshots, reports and supervisor records remain unchanged. This review independently rechecked each original archive hash and the selected evidence-member hashes recorded in [the exact review](../reports/game-expedition/2026-12-09-ci247-native-review.json); root previously verified every member's CRC/path/hash.

| Backend/job | Original archive | Verified contents |
| --- | --- | --- |
| Lavapipe / 148142343933 | 6,732,410 bytes; SHA `5672c6121954e83ff2c07edc672e4ed7f3a0b87ed421eab12a71ec53efca02b8` | 47 members in `lavapipe/verified` |
| SwiftShader / 148142344002 | 1,667,944 bytes; SHA `e06345ac415d663033b8d049e852c0c475fa84822fe4c77358752a04bf488fac` | 27 members in `swiftshader/verified` |

## SwiftShader: actual host QEMU SIGSEGV

The original full suite ran 126.216 seconds and accepted direct lobby entry. The retained hub screenshots show entry and accepted market progress. It then performed the existing cold launch: app PID 2367 was stopped at **08:07:51.539 UTC**, and PID 3111 started at **08:07:51.688**. The traceback is specifically `hub_prelude -> launch(cold=True) -> wait_label(ENTRY)`. No completed current-PID road frame or restored-hub acceptance was retained after this relaunch. The last hierarchy call took **29.99211 seconds**, ending in `RemoteDisconnected`; logcat stops at 08:07:55.665 and its collector exits 255.

The independently supervised, observed QEMU child **PID 3205** exited with **returnCode -11 / signal 11** at **08:08:25.875514 UTC**. The supervisor received **no signal**. This is a real host process crash, not an inferred meaning of Android's connection error. The action's later `adb emu kill` at **08:08:36.3036318** failed with connection refused, approximately 10.428 seconds after QEMU had already died. Classic then failed its initial connection to the offline device and accepted no gameplay. The SDK launcher was restored afterward.

The runtime was emulator **37.3.10.0, build 16970787**, gfxstream, `vulkan_mode_selected:swiftshader gles_mode_selected:swiftshader`, Vulkan SwiftShader Device (Subzero) 1.3.0 and GLES Google SwiftShader 4.0.0.1. The original launcher hash remains `5c48296df39c35bad694a361312e3c9915e47d4061eed475b061c98625599173`.

There is **no retained host stack/minidump**: filtered kernel output is empty and the crash database inventory contains only the 40-byte `settings.dat`. The last pre-exit periodic host sample, 08:08:24, records QEMU RSS **4,206,508 KiB**, MemAvailable **10,864,824 KiB**, MemFree **242,452 KiB** and SwapFree **3,145,644 KiB**. These distinguish low free memory from available/reclaimable memory; they do not identify a crashing function or conclusively exclude all memory-related causes. The post-cleanup memory summary must not be used as the pre-crash pressure measurement.

Evidence: `swiftshader/verified/{failure.txt,report.json,logcat.txt,suite-report.json}`, `host-diagnostics/emulator-child-3204.json`, `live-resource-samples.txt` and the original job log.

## Lavapipe: real protective pause, then independent stale Classic observation

The full suite ran **152.657 seconds** and completed direct lobby plus real hub movement, market acceptance and cold reentry (app PIDs 2423 then 2966). Its initial Overgrown motion window began with a fresh running proof at **44 m**. The end gate rejected a fresh same-run proof at **76 m**, with both current state and the completed draw marked `paused`; its age upper bound was **311.57 ms**, well within the unchanged 2-second freshness gate.

The current-PID log records a **533 ms running frame gap** at **08:08:13.797 UTC**, immediately followed by the paused draw. This crosses the existing 400 ms protective threshold in `core.ts::advance`. The opening warm-up exception is limited to distance below 53 m, so it does not apply at 76 m. No gameplay damage or progress may be silently simulated across this gap, and the acceptance script correctly failed instead of resuming it.

At the offending original forest/main frame, telemetry records **363,915 submitted triangles**, **50 draw calls**, 25 ms preceding draw work, 14.5 ms scan CPU, 4.5 ms WebGL submission, resolution scale **0.5184** (0.72 base × 0.72 pressure), no dynamic shadows, and `transitBoard:null` / `causeway:null`. A nearby HWUI entry reports 950 ms total with **534.506643 ms** between `IssueDrawCommandsStart` and `SwapBuffers`. This correlation does not establish a GPU execution time, a single blocking function, or causality from the scene inventory. Earlier countdown gaps were 733 and 450 ms; they already precede the motion-window captures.

The last ADB motion screenshot took **958.31 ms**, and the pause occurred during this sampling interval. This supports reviewing observer cost alongside the rendering path, but it does not prove that removing a screenshot or hierarchy query would fix the underlying stall. The original full gate still requires actual sustained running proof.

### Screenshot timing limit

I inspected the raw `failure.png`: it shows the preceding **72/1080 m running HUD**, score 250, ordinary controls and the pause icon. It does **not** show a pause panel. The later `failure.xml` has **76 m**, `Resume expedition`, `TAKE A BREATH` and the safe-run recovery text. The independent same-PID post-draw record also proves the 76 m pause. These non-simultaneous observations must remain distinct; the PNG is not visual proof of the later pause.

### Classic remained alive but could not meet its observation deadline

Classic then passed direct/explicit entry, lobby, both steering buttons, pause/resume and background auto-pause before failing its fresh foreground-kill prerequisite. Its single combined timer/Pause hierarchy snapshot ran from host monotonic **382.179929637** to **387.936915550**: **5.756985913 seconds**, versus the unchanged **2-second** total observation-through-kill limit. It returned timer `50s` and Pause present, but **force-stop was never requested** because the observation was already stale.

The driver read back zero idle and selector waits, and already used one active-root, measured-depth hierarchy without changing compression. The record does not separate server wait, hierarchy traversal/serialization, transport and local parse costs. The preceding reference PNG is explicitly outside the freshness window and cannot substitute for a current observation.

QEMU **PID 3268** remained alive through these test failures. The action requested `adb emu kill` at **08:09:04.9511052 UTC**, received an ordinary shutdown acknowledgement, and QEMU exited **0** at **08:09:06.267230**. No supervisor signal was received. This is cleanup after test failure, not a host crash.

This backend selected Vulkan **Lavapipe / llvmpipe (LLVM 21.1.8, 256 bits)**, but its GLES adapter was **ANGLE over SwiftShader Device (Subzero), SwiftShader driver 5.0.0**. It must not be described as an entirely Mesa rendering stack. Emulator version and original launcher hash match the SwiftShader job.

Evidence: `lavapipe/verified/{report.json,logcat.txt,failure.png,failure.xml,suite-report.json}`, `legacy-burrow/foreground-kill-observation.json`, `host-diagnostics/emulator-child-3267.json` and the original job log.

## Comparison with CI246

| Observation | CI246 | CI247 |
| --- | --- | --- |
| SwiftShader host exit | QEMU signal11; initial `prepare()->wait_label(ENTRY)` before any required step | QEMU signal11 after lobby/market and a new app PID, waiting for cold-recreated entry |
| Lavapipe accepted hub scope | Market plus cold reentry | Market plus cold reentry |
| Original road protective pause | 533 ms gap at 58 m | 533 ms gap at 76 m |
| Nearby HWUI issue-draw-to-swap interval | 532.331946 ms | 534.506643 ms |
| Classic fresh snapshot | 2.460062695 s, rejected | 5.756985913 s, rejected |
| Lavapipe QEMU termination | Exit0 after explicit cleanup | Exit0 after explicit cleanup |

The differing SwiftShader failure boundary does not isolate a particular app operation. Both runs fail before any new world/Kitchen continuation. The CI246 source report and its exact hash are retained in the linked exact review.

## Justified next action

1. Preserve these original failures and all 400 ms protective-pause / 2-second current-observation gates. Neither a blind rerun nor automatic resume resolves the observed issue.
2. A further SwiftShader investigation needs a bounded, source-matched host diagnostic that obtains useful crash attribution, or a separately justified one-variable graphics comparison. The present records prove a QEMU SIGSEGV but cannot support a particular product-code or Vulkan fix.
3. The original forest is the measured performance boundary. The scratch outer-fern candidate is eligible for a controlled same-source/backend visual and timing comparison; its CPU geometry reductions are not a demonstrated speedup or established CI-stall remedy.
4. The smallest useful Classic instrumentation is separate elapsed spans inside its existing hierarchy acquisition and local validation, optionally bounded transport-attempt attribution, with the absolute 2-second gate unchanged. Existing evidence does not justify an idle-wait tweak, retry, or tolerance increase.

No new jobs, reruns, Windows/browser/emulator/GPU actions, builds, or tracked source changes occurred in this review. Neither Linux native suite passed, and no world/Kitchen acceptance or physical-device release is claimed.

## Subsequent Windows attempt: first Kitchen draw rejected during cold entry

A separate, single Windows host-GPU Android-emulator attempt used the same exact `9ad6f9ab…4ed392` APK and frozen `ddc2fb73` native QA. The completed controller is still **failed**: its full/Classic child exited zero after 197.719 seconds, and its world/WAY02/Kitchen child exited one after 1151.937 seconds. The original world and WAY02 checks reached the parent's required final handoff at **947.797 seconds** from world launch and **1145.516 seconds** from aggregate launch, within the unchanged 1200/1500-second prefix limits. The later Kitchen portion failed after 203.328 seconds. Original source, archive and APK hashes remained unchanged, and the report's crash filter returned no matching fatal lines.

The failure traceback is `cold_carry → enter → wait_frame → read_frame → validate_kitchen_frame`. Actual movement had reached the Common room, accepted the optional carry task, collected the empty basket at stage 2, observed exact rest, and stopped the app directly inside the room. The first new-process observation then met every source, room, geometry and carry field but had only one completed draw:

| Original observation | First draw | Next retained draw |
| --- | --- | --- |
| Device log receipt | `02:36:20.622` | `02:36:20.832` |
| App PID | `10544` | `10544` |
| Scene session | `reedbank-kitchen-mxfvj4c6-zw9ndu73` | Same |
| Completed-draw timestamp | `1796805380619` | `1796805380817` |
| `renderedFrames` | 1 | 7 |
| Position | `[-124.11612973579244, -4.116023289249387, 2.4]` | Exactly equal |
| Objective / carried object | Stage 2 / `empty` | Exactly equal |
| Footprints / measured doors | 1 / 8 | 1 / 8 |
| Draw calls / triangles | 35 / 53,998 | 34 / 53,986 |

The draw timestamps differ by **198 ms**; the log receipts differ by **210 ms**. The original `failure.png` shows the ordinary **Entering Reedbank Kitchen** overlay. The old observer immediately rejected `renderedFrames=1` before its existing 90-second initial-scene wait could observe the next draw. The later valid state supports this narrow readiness diagnosis; it does **not** turn the failed attempt into completed cold-recovery or Kitchen acceptance.

The QA correction distinguishes this fully validated first completed draw as pending **only inside the initial entry wait**. Normal live observations still reject it. Stale, future, mismatched current/drawn state, invalid geometry, invalid stage/carry, changed PID/session, reversed draw time and changed first-draw contents remain fatal. The first candidate binds the new PID and scene; acceptance still requires a newer valid draw, followed by the unchanged visible-overlay/control and post-overlay screenshot gates. No additional tap, restart, gameplay input, relaxed freshness, changed physics or altered save behavior is introduced. The existing entry and overall scope deadlines are not reset.

The focused test embeds the two exact original proof objects and reproduces the old failure before the correction. Its negative cases retain the strict 2-second freshness and current-PID requirements, reject foreign PIDs and prevent an ongoing scene from opting into initial-draw waiting. These are local observer contracts; the corrected driver remains **runtime pending**.

Original evidence is preserved in `MADGER-CI247-first-native-Kitchen-failure.zip` (7,005,811 bytes; SHA-256 `7fecabe76e24349a2783fadf8f76d5137aa349dffa25c444e3c33c7c8aa7b6b4`): 110 members, 109 manifest hashes, complete original JSON/log/XML and 13 selected existing PNGs. Transfer independently verified every chunk, the whole archive, CRC and member hashes. The original world report SHA is `158b5ed1f59fb3d47f46b08d70824ac768c633fcf73b3145e58bb52a8cb0a81b`; its logcat SHA is `0e807bac967809cda4f18714c2dd7f7df9224076a7c5f50d54f3df3a34d64425`. No runtime was repeated for this correction or evidence packaging.
