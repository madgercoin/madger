# Bounded CI244 Vulkan diagnostic

This is a manual diagnostic of the existing CI244 Android preview. It does not
replace either required native backend, change the app, rebuild an installer,
publish an APK, or establish physical-device acceptance.

## Why the comparison is narrowly scoped

[CI244 SwiftShader](https://github.com/madgercoin/madger/actions/runs/48219037556/job/148023956296)
recorded an unsolicited QEMU return code −11 / signal 11 after market acceptance
and cold app recreation. Earlier Vulkan-disabled runs used emulator 37.2.13;
[QA103 attempt 2](https://github.com/madgercoin/madger/actions/runs/42439118126/job/128605132151)
and [QA104](https://github.com/madgercoin/madger/actions/runs/42439809808/job/128606411897)
used the same APK and driver, with Vulkan disabled and enabled respectively.
Both went offline, without the newer exit supervision. Those results do not
establish that either feature setting fixed the failure.

[Android troubleshooting](https://developer.android.com/studio/run/emulator-troubleshooting)
documents the flag for certain Chrome rendering problems on API 30+. It does not
identify the current WebView cold-recreation SIGSEGV as a matched defect or fix.

## Frozen inputs and verification

| Input | Exact identity |
| --- | --- |
| Build run / artifact | `48219037556` / `16246226522` |
| Source head | `309557393112a39392b030d46b8a8b2829f9aea5` |
| Embedded merge revision | `d9bac149315f622c8b459f4a67cafe3690874473` |
| Identical source tree | `9e643542d6b0e8047d815256415da955860214d8` |
| APK SHA-256 | `c0ebf0c23f2d046334f25b962a8c08e3577c754bc702d26d6362d28653e001a8` |
| Signer SHA-256 | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| Offline manifest SHA-256 | `6e99728632127e35729c0d5a6ca5749e3975eee7a0a67f04aec6c077b43dd34e` |
| Prepared source fingerprint | `8d23e6f05e2eb4c0e51b154f326f0c6dbed03cfc442f7cfb20e9b88840a0b7d8` |
| Emulator | `37.3.10.0`, build `16970787`, pinned actual launcher SHA-256 |
| Image / provider | API 35, default x86_64; `com.android.webview` `124.0.6367.219` |
| Display | Pixel 6 profile; 480×960, density 160; two CPU cores |

The job checks out the frozen source separately. It uses the original APK source,
signature and permission verifier, checks the actual certificate against the
reviewed signer, checks both native ABIs, and verifies all 176 offline files.

CI244's Expo prebuild changed only `package.json` scripts `android` and `ios` to
`expo run:android` and `expo run:ios`. That exact transformation changes the raw
source fingerprint `1c63d6c4ec52f9067fd59c013db21015f49d3f83e671c15408d5bc875d77dd02`
to the APK's prepared fingerprint above. Both complete package byte hashes are
pinned. The original offline verifier runs with that exact prepared package,
then a `finally` block restores the raw source. This is not general normalization
or permission to accept another source difference. No npm install or game build
is performed in the frozen checkout. The workflow explicitly provisions Node 22
for that original fingerprint verifier and records its resolved version.

## Control and conditional treatment

The pinned emulator action runs once, installing the SDK and booting the control
with its normal flags. Its prelaunch hook also creates a second pristine AVD,
compares all hardware/image configuration except the two AVD name fields, and
records the installed emulator and image file hashes plus SDK metadata. The
entire newly created treatment AVD inventory is recorded and must be unchanged
before its first launch; a previous boot or altered initial state is rejected.

The frozen original Expedition driver runs once. The helper sends no game
inputs itself and does not inject state. Its control can qualify only when:

- the actual supervisor observed QEMU and completed with return −11 / signal 11,
  no externally relayed signals and fully drained diagnostic streams;
- the exit belongs to the current driver's execution interval;
- the original failed report identifies the exact APK and application;
- actual market acceptance and the physical LEAVE HUB input occurred, followed
  by a new app PID, without a completed hub-reentry result.

If these conditions do not hold, the result is **inconclusive**, the treatment is
not launched, and the job exits nonzero. An offline device or an intentionally
terminated emulator cannot substitute for the observed SIGSEGV.

After a qualifying control, the original launcher is restored and the complete
SDK/image inventory is checked for change. The helper boots the untouched second
AVD from that same installation, adding only `-feature -Vulkan`. The actual
startup must report Vulkan disabled and the same real SwiftShader GLES renderer.
The guest fingerprint, WebView and display must match the control before the
frozen driver receives input. There is one treatment and no retry.

Each driver has a 600-second outer diagnostic budget; all of its existing frame,
freshness, quest, cold-reentry, Deep and performance assertions remain unchanged.
The treatment boot has a 180-second budget. A timed-out driver and its owned
logcat process group are stopped; that arm cannot count as passed. The workflow
has a 40-minute overall bound and serializes diagnostic jobs.
An ADB shutdown failure does not skip termination of the owned treatment
launcher, exit observation, or guarded launcher restoration. Each cleanup phase
retains its own error; incomplete cleanup prevents another arm.

## Invocation and existing workflow availability

The existing workflow ID is `388938036`, path
`.github/workflows/expedition-preview-qa.yml`. It is registered and active but its
file is absent from current `main`; do not assume a default-branch UI button.
The same ID has actual development-branch `workflow_dispatch` history, including
[run 39244522835](https://github.com/madgercoin/madger/actions/runs/39244522835).
[GitHub's event documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)
describes API/CLI branch dispatch for a workflow that has already run.

After this reviewed implementation exists on the development branch and the
current head/run inventory confirms no duplicate active or queued work, the
existing API/CLI entry point is:

```sh
gh workflow run 388938036 --repo madgercoin/madger \
  --ref feat/open-ways-fluid-travel-20261207 \
  -f mode=ci244-vulkan-diagnostic
```

This document does not dispatch it. The helper refuses other repositories,
branches, implicit modes and rerun attempts. The default `standard` mode and
all pull-request events retain the existing selected-APK job and flags. No
main-branch change, merge or new default-only workflow is needed.
On an explicit diagnostic dispatch, the skipped standard job receives a
diagnostic-only name so its skipped check cannot replace the usual acceptance
check context. Normal invocations retain the original name.

## Evidence and interpretation

The diagnostic artifact contains separate source/APK verification, source and
controller hashes, SDK/image inventories, AVD configuration, actual guest and
WebView identity, Python dependency versions, original native reports, screenshots,
logcat, and each supervisor's exit record before intentional cleanup. It does
not contain an installer or raw emulator startup/crash-memory dumps.

A completed diagnostic can still contain two failed native arms. Its summary
always sets native and physical-device acceptance to false. If the disabled arm
passes the entire frozen Expedition driver and the supervised QEMU is still
observed running at handoff, that is evidence for this exact
diagnostic configuration only: the legacy and world-journey suites are not part
of this experiment, and the normal required Linux gates remain outstanding.
A driver pass followed by an emulator exit before intentional cleanup is
reported separately and cannot count as a successful treatment. A stale running
record without a current matching QEMU executable is inconclusive.

Local preparation checks replayed the actual CI244 supervisor boundary, checked
all 176 real APK resources and both ABIs, and passed the original source verifier
with the exact documented prebuild transformation. Focused contracts exercise
unrelated/intentional/stale exits, source/SDK drift, fresh AVDs, cleanup, timeout,
one-arm limits and fail-closed manual mode. These checks do not establish that
the diagnostic has run on an emulator.
