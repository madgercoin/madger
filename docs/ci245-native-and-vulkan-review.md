# CI245 native failures and the frozen Vulkan diagnostic

The Linux SwiftShader runs establish an unsolicited QEMU SIGSEGV at the Burrow cold-recreation boundary. The subsequent controlled Vulkan-disabled arm also SIGSEGVed. **No native acceptance or verified workaround resulted.** Lavapipe's CI245 failures concern rendering and observation freshness while QEMU remains alive.

All times below are UTC on 2026-12-09. Original artifacts remain unmodified; the retained development evidence includes complete job logs, reports and per-file hashes. No credentials, process-memory dumps or raw crash payloads are included here.

## Source and artifact binding

| Execution | Game source / packaged merge | Verified Git tree | Recorded APK SHA-256 |
| --- | --- | --- | --- |
| [Mobile CI245, run 48230757187](https://github.com/madgercoin/madger/actions/runs/48230757187), attempt 1 | `03d2d3c36bd63c54909703ec45b2b863e7550f8a` / `0e4a3570a05fd6ddb0bd319ff741c1574c307a14` | Both `e0251d1af7de52071b9b0edb5c70a2a978e5e354` | `260de52553a2df742c6c9bd71a11c2051b74c3e1336ef07096b0baf272c64d69` |
| [Frozen diagnostic run 140, run 48234874587](https://github.com/madgercoin/madger/actions/runs/48234874587), attempt 1 | `309557393112a39392b030d46b8a8b2829f9aea5` / `d9bac149315f622c8b459f4a67cafe3690874473` | Both `9e643542d6b0e8047d815256415da955860214d8` | `c0ebf0c23f2d046334f25b962a8c08e3577c754bc702d26d6362d28653e001a8` |

The pairs' tree identities were independently checked. CI245's checkout appears in both actual job logs and its APK hash in both native reports. Run 140's controller came from `03d2d3c…`, but it deliberately executed the older frozen CI244 source/APK; it did not test later WAY-02 development.

Run 140 additionally passed the original source, signer, ABI and offline-resource verification before input: signer SHA-256 `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`, 176 offline files, prepared fingerprint `8d23e6f05e2eb4c0e51b154f326f0c6dbed03cfc442f7cfb20e9b88840a0b7d8`. Its verification records the exact two-field Expo prebuild transformation and restoration of the original source. See the [bounded diagnostic design](ci244-vulkan-diagnostic.md).

| Downloaded evidence | Bytes / members | Verified archive SHA-256 |
| --- | ---: | --- |
| [CI245 SwiftShader artifact 16252045135](https://github.com/madgercoin/madger/actions/runs/48230757187/artifacts/16252045135) | 1,648,047 / 27 | `a19e7c3c056b5992f6cddaca2908b48d306a3bbd4f1c46524e6eecea2f85e66c` |
| [CI245 Lavapipe artifact 16251061477](https://github.com/madgercoin/madger/actions/runs/48230757187/artifacts/16251061477) | 3,773,979 / 35 | `e631adb651eb4fc879b4b5f68114fd5f6155aae5aa0bb4c70ea78ed540426bfd` |
| [Run 140 diagnostic artifact 16252417865](https://github.com/madgercoin/madger/actions/runs/48234874587/artifacts/16252417865) | 1,815,662 / 40 | `879bb2ebd42de6749aea5dfe306a84317d83131103c9e2d2ba02285da8f753c5` |

Archive size/SHA-256 and every member CRC passed before extraction. Retained development evidence includes `native-analysis/ci245/native-review.md` and `native-review-summary.json`, plus `native-analysis/diag140/review.md` and `review-summary.json`.

## CI245: two distinct failure classes

[SwiftShader job 148060899791](https://github.com/madgercoin/madger/actions/runs/48230757187/job/148060899791) failed the original full Expedition scope after **147.727s**. PID 2398 rendered the lobby, entered the Burrow, moved to the market and accepted stage 1. The original market screenshot visibly confirms the workshop requisition objective. One physical LEAVE HUB input returned to the lobby.

The mandatory force-stop occurred at **05:05:48.826**. New PID 3168 started at **05:05:49.308** and loaded WebView at **05:05:50.188**, but produced no retained post-draw proof. Supervised QEMU PID 3005 terminated with **returnCode −11 / signal 11 at 05:06:33.450499**, with no received termination signal and complete stream drain. The first cleanup `adb emu kill` was at 05:06:43.988667, **10.538s later**. The final hierarchy call took 39.307s and reported device offline; the following Classic suite could not connect. This is an observed host crash before cleanup, not an inference from the ADB error.

[Lavapipe job 148060899763](https://github.com/madgercoin/madger/actions/runs/48230757187/job/148060899763) failed after **44.492s** with PID 2365: its required newer Burrow draw after loading-overlay dismissal was stale by the original two-second rule. Same-PID logs retain raw frame durations up to 2950ms and a 4722.24ms hierarchy query. The later failure screenshot shows a loaded Burrow; it cannot retroactively validate the failed live observation. Classic then rejected a **4.425843691s** foreground snapshot before its intended force-stop. Its two-second freshness limit remained intact.

Lavapipe QEMU PID 3272 exited normally at 05:05:53.120191, after cleanup began at 05:05:50.958486. Actual startup selects Lavapipe Vulkan and ANGLE/SwiftShader GLES, so its matrix label does not describe a completely separate pure-Lavapipe stack. Neither backend reached the required Deep proof. Empty retained app-fatal/kernel collections and a crash database containing only a 40-byte settings file provide no causal native stack. Periodic host memory samples showed ample available memory; they do not rule out every unrecorded limit or event.

## Run 140: the controlled hypothesis did not produce a remedy

[Job 148067357566](https://github.com/madgercoin/madger/actions/runs/48234874587/job/148067357566) completed every preflight, comparison and cleanup step. Both arms used the same installed **37.3.10.0/build 16970787**, API 35 default x86_64 image revision 2, WebView **124.0.6367.219**, guest fingerprint, display override 480×960/density 160 and isolated test dependencies. Inventory covers 399 emulator files and 25 image files. Prepared AVD configurations are identical; the treatment AVD was pristine before launch.

The control used `-no-window -gpu swiftshader -no-snapshot -noaudio -no-boot-anim`. Only the treatment added `-feature -Vulkan`; startup explicitly confirmed disabled Vulkan while retaining the same SwiftShader GLES. Treatment started only after the supervised control satisfied the original market/cold-recreation SIGSEGV predicate and cleanup finished.

| Observed result | Control | Vulkan disabled |
| --- | --- | --- |
| Frozen driver duration | 134.812s | 35.109s |
| App PIDs | 2320 → 3089 | 2356 |
| Furthest proved boundary | Market acceptance, leave, new-PID cold recreation | Initial app/WebView startup; no authored-PBR proof |
| QEMU exit | −11 / signal 11 at 05:21:35.740827 | −11 / signal 11 at 05:22:44.155769 |
| Exit precedes cleanup by | 0.189244s | 0.140310s |
| Cleanup / original launcher restoration | No errors / confirmed | No errors / confirmed |

The green workflow means **diagnostic collection completed**. Both native drivers failed, the standard acceptance job was skipped for this explicit manual mode, and `nativeAcceptance`/`physicalDeviceAcceptance` are false. One observation per arm without native stacks cannot establish that the crashes have the same internal cause, or that Vulkan disabling caused the earlier treatment failure. The result does not support adopting Vulkan-off as a fix.

## Primary-source comparison and remaining limits

The [37.3.10 release notes](https://developer.android.com/studio/releases/emulator) include a generic SIGSEGV fix and other startup/platform fixes, but do not identify this API 35/WebView 124 cold-recreation boundary. The [official troubleshooting page](https://developer.android.com/studio/run/emulator-troubleshooting) discusses Vulkan disabling for Chrome rendering compatibility; that is not a confirmed remedy for this failure, and the actual paired treatment failed.

Two upstream reports are relevant leads with explicit limits:

- [Google issue 583903265](https://issuetracker.google.com/issues/583903265), visible in the indexed [official open-issue list](https://issuetracker.google.com/issues?q=status%3Aopen+componentid%3A192727&s=created_time%3Adesc), describes Linux headless WebView/software SIGSEGV on 37.2.x. Direct retrieval requires sign-in; no exact API/WebView/build match or maintainer remedy was obtained.
- [Google gfxstream issue 255](https://github.com/google/gfxstream/issues/255) reports the exact 37.3.10/build 16970787 with a host RenderThread stack, but initially uses API 37 native Vulkan. A [December 8 reporter comment](https://github.com/google/gfxstream/issues/255#issuecomment-7525016843) also observes a SIGSEGV with SwiftShader and Vulkan disabled on Linux without a host GPU, using API 36 Play Store and ARM translation. These are reporter observations, not a confirmed match to MADGER's API 35/WebView 124 path or an accepted upstream fix. Its suggested backend workaround was not adopted.

A host native stack/minidump or a suitably bounded upstream reproduction remains the discriminating evidence. No further run, upgrade, backend change or gate relaxation follows from this review. Keep the original source/signature, cold-recovery, two-second observation, Deep-render and software-backend acceptance requirements. These results establish neither sustained physical-device performance nor a physical-device release.
