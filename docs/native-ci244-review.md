# CI244 native runtime and entry-input review

**Both Linux native jobs failed. SwiftShader terminated with SIGSEGV; Lavapipe stayed alive and failed navigation and observation checks.** These outcomes do not establish an application renderer defect or a proven input-library cause.

## Tested source and retained evidence

[Mobile CI244](https://github.com/madgercoin/madger/actions/runs/48219037556) tested branch commit `309557393112a39392b030d46b8a8b2829f9aea5` through merge commit `d9bac149315f622c8b459f4a67cafe3690874473`. GitHub reports the same tree, `9e643542d6b0e8047d815256415da955860214d8`, for both. Both native reports identify APK SHA-256 `c0ebf0c23f2d046334f25b962a8c08e3577c754bc702d26d6362d28653e001a8`.

The runtime was emulator **37.3.10.0 / build16970787**, API35 x86_64, with a 480×960 display override and density160. The APK build succeeded; required native failures correctly prevented publication. Native WAY01/Latchford acceptance did not run after the preceding suite failed.

| Evidence | GitHub identity | Verified artifact ZIP SHA-256 |
| --- | --- | --- |
| SwiftShader | [job148023956296](https://github.com/madgercoin/madger/actions/runs/48219037556/job/148023956296), artifact16246590555 | `b71e07430f402a1220e86e33bba9afb4c469dc860b33e64bb96cc248a7b99589` |
| Lavapipe | [job148023956382](https://github.com/madgercoin/madger/actions/runs/48219037556/job/148023956382), artifact16245123910 | `aa298bc45c61a059648803e4a8bec2ff6c228b42edb01807befd2266e0f66c94` |

Full reports, screenshots, logs and supervisor records remain in those QA artifacts, outside Git. Times below are UTC from CI.

## What actually failed

**SwiftShader:** `emulator-child-2996.json` observed the actual QEMU executable and records return code **−11 / signal11** at **03:39:02.761**, no forwarded supervisor signals, and complete output drainage. Action cleanup attempted `adb emu kill` only at03:39:13, when the console was already unavailable. This establishes emulator-process signal termination before cleanup.

Real hub movement and Sunwell Market quest acceptance occurred first. The test then left the hub and cold-restarted the application: PID2389 was replaced by PID3221 at03:38:14.391. Guest logcat stopped at03:38:18.803; the test lost transport while waiting for the new lobby. No application fatal exception or crash stack identifies the responsible function. An earlier invalid-color-buffer message is insufficient attribution: Lavapipe also emitted that message and later exited normally. Neither job reached the mandatory Deep PBR proof.

**Lavapipe:** one UIAutomator entry click returned after **1,481.23ms**. The enabled, visible button stayed at bounds `[22,589][458,634]`, changing only from unfocused to focused. The ordinary lobby remained visible for the unchanged **90-second** joystick deadline; no hub frame appeared. Activation was not observed, but the artifacts cannot distinguish gesture delivery from an application readiness-guard race.

The independent legacy scope passed launch, steering, pause/resume and background pause. Its current timer/Pause hierarchy query then took **3.659516220 seconds**, correctly failing the **2-second** foreground freshness limit before force-stop. Recovery was not tested from that stale observation. QEMU exited **0** at03:39:18.109 after intentional teardown; this was not another emulator crash.

## Narrow QA correction and verified upstream basis

Only **Enter the 3D Burrow** joins the existing **LEAVE HUB** OS touchscreen path. One newly observed button rectangle supplies the midpoint for one serial-scoped `adb shell input touchscreen tap`, bounded by a10-second process timeout. Evidence records arguments, bounds, attempt1, start/finish times and actual exit code; a timeout leaves the exit unknown. Errors propagate without replay, fallback or backoff. Other menu and gameplay controls retain their transport.

This removes a delivery-observation limitation verified in the exact upstream release sources:

- [UIAutomator2 3.7.0 `Device.click`](https://github.com/openatx/uiautomator2/blob/39742b7b63f9bc33f875ccca6db125299a183af2/uiautomator2/__init__.py) discards the RPC result. Its [RPC client](https://github.com/openatx/uiautomator2/blob/39742b7b63f9bc33f875ccca6db125299a183af2/uiautomator2/core.py) can reconnect and reissue a request after specified transport errors.
- That release's [asset recipe](https://github.com/openatx/uiautomator2/blob/39742b7b63f9bc33f875ccca6db125299a183af2/uiautomator2/assets/sync.sh) pins u2.jar0.4.0. Its [click implementation](https://github.com/openatx/android-uiautomator-server-jar/blob/d0449b9da4b32ad28bee0d3c3f561c49010acf35/app/src/main/java/com/wetest/uia2/stub/AutomatorServiceImpl.java) ignores the touch-down result and returns the touch-up result. CI did not retain those booleans or separately attest the installed JAR bytes.
- [AOSP Android15 `InputShellCommand`](https://github.com/aosp-mirror/platform_frameworks_base/blob/4e43ad12e1b211f15152e9c5b16b0fe88e6b93f3/services/core/java/com/android/server/input/InputShellCommand.java) injects a touchscreen DOWN/UP pair through InputManager. Command completion is still **not activation proof**.

The original90-second visible joystick checks, current-PID post-draw proof, two-second freshness, quest, cold-reentry, Deep PBR and legacy recovery gates remain mandatory. Source inspection does not prove either upstream limitation caused CI244.

**Validation:** 66 foreground,81 original frame-observer,14 OpenWays and22 native world-journey contracts passed. New cases cover one observed-bounds command, actual nonzero exit, timeout without retry, missing bounds, and successful injection followed by failed activation. Independent source/test review found no blocker. Runtime validation of this transport change remains pending; neither the SwiftShader crash nor the separate stale legacy query is claimed fixed.

## Subsequent Windows host-GPU evidence and exact-position limit

The same CI244 APK later passed the independent Windows emulator full Expedition and Classic suites, followed by the native WAY01/Latchford scope in **748.813 seconds**. Its single journey won at 1,080 m in **93.562 seconds**. All five measured rooms, stage 2 cold recovery, the once-only 10-coin reward and atlas return passed; reported errors and application-crash matches were empty. Evidence remains under `C:\madger-qa\openways-20261209\ci244-native-full` and `ci244-native-world`. The controller records source 3095573, merge d9bac149 and unchanged 3095573 Python test bytes in the preserved d3eead3 checkout. This does not clear the failed Linux gates or establish physical-phone acceptance.

The original native reentry gate allowed a position difference below **6 cm**, despite its “exact” label. Actual cold reentry differed by approximately 0.0000000459 m; atlas reentry differed by **0.00524716 m**. Its pre-exit sample still had velocity 0.0735234 m/s. Preserve that original PASS as restoration within its existing tolerance, not exact equality.

The subsequent QA correction observes zero input, residual speed at most 1e−9 m/s and exactly unchanged position/objective across at least three distinct fresh draws spanning 250 ms. It uses the same current app PID and scene, an eight-second deadline, and the original two-second freshness checks before interaction, direct cold stop and map departure. Reentry now requires strict coordinate equality. Physics, save behavior and real inputs remain unchanged. All 37 native world contracts, 66 foreground contracts, 14 OpenWays contracts and 81 original frame-observer contracts pass. This stronger exact-position acceptance is **runtime pending** and cannot inherit the earlier PASS.
