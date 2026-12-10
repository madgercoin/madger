# December 9 continuation: CI248 and reviewed entry timing

## Exact source and outcome

[Mobile CI248](https://github.com/madgercoin/madger/actions/runs/48427254619) ran head `87a41ec1648b9ba437e0f6faa79c7917cf47a907`, with reported merged checkout `a334b108d03cfb286e440f161c5229861dbc5fde`. Source validation, general gameplay/score checks, all Overgrown routes and chambers, settlement/terrace quest checks, and APK compilation passed. The full linked-world browser test and both Linux native backends failed. The original failures remain unchanged. No failed-job rerun or manual dispatch was made.

## Linked-world browser

Original artifact `16347075993`: 5,542,866 bytes; SHA-256 `3c47b39a452386d9cfaf368d30bcd008a73b82c9fa6980df020dc7a6ca7d1842`. Original report SHA-256 `171d565c3f3967d58a73a8db409a627ee1f3d825d4add4c363f9288735626767`.

WAY01 and the complete five-room Latchford scope passed. WAY02 failed after a paused full-page reload, before recording an accepted restored observation. Its new-document production draw timestamp is 2991.6 ms, while the sample is 5850 ms with a 15.972 ms round trip: the actual draw age plus transport is 2874.372 ms, exceeding the unchanged 2000 ms bound.

Exact-source inspection confirms that `expedition.tsx` assigns the production timestamp after synchronous scene.draw returns. The separate observer's 5836 ms timestamp records when it noticed a new graphics object, not when production completed the draw. Substituting it would falsely refresh an older snapshot. The retained artifact does not explain the 2844.4 ms publication-to-observation gap or establish shader compilation/GPU timing. The paused performance observer has zero accepted samples; no timestamp or freshness correction is justified from this record.

## Linux native outcomes

| Backend | Original artifact and identity | Recorded result |
| --- | --- | --- |
| SwiftShader | `16346174561`; 26,871 bytes; SHA-256 `1a538b1a5bd7ea622fdee6b525ccf6ece2fe0fb3cc16613a77b0cddc6842b41f` | QEMU exited -11/SIGSEGV at 23:32:11.351 UTC during initial UI preparation; Expedition lost its connection and Classic found the emulator offline. |
| Lavapipe | `16346314626`; 7,198,836 bytes; SHA-256 `fa5bd5547a0dfabb2d5ad8668183e8b5bf3521379af7b338bb3b661c2d9e5431` | Hub movement, market and cold reentry passed. Expedition reached a 417 ms protective pause at 75 m and failed the expected lane response. Classic passed; QEMU later shut down normally, exit zero, at 23:34:13.231 UTC. |

Both native reports record APK SHA-256 `ca20e56706fcb316d61fb70e1b8391bd0ee6b737b74d15a6facd9e5b339f9c89`. These two runtime ZIPs do not independently attest an embedded-source commit; pipeline provenance is separate. SwiftShader's abnormal process exit is distinct from cleanup, but its underlying cause is undetermined. Lavapipe's 417 ms frame interval and 25 ms draw measurement are distinct scopes. Neither failure justifies a dependency change, disabled safety pause or weakened release gate.

## Separately reproduced Windows entry-observation correction

The original CI247 APK, SHA-256 `9ad6f9abe75320f3cbb7ec768bcc08ec6f30d1eac14aa349086d78d2bd4ed392`, has separate Windows browser/native records. Its full browser chain through the new Kitchen passed with QA87a in 571.203 seconds. Native attempt3 passed Expedition/Classic and most Latchford checks, but failed during completed-quest reentry before WAY02 or Kitchen.

Exact replay of the native validator reproduces that error from a fully valid first draw (`renderedFrames=1`). The next retained draw, 53 ms later, has five frames and passes all original guards with the same PID, scene, saved position, stage and geometry. The first rejected observation was not separately assigned before validation raised; this conclusion rests on the preserved traceback, exact source reproduction and matching log records.

Preserved core correction `4f486f9b614a3b6aea605bed5bd6d590cd688a2e` classifies a first draw only after all other validation passes. Only explicit bounded new-scene entry may wait for it. Normal observations still reject a single frame. Pending PID/session and rendered state remain fixed; readiness requires a newer valid draw with at least two frames, followed by the existing post-overlay visible draw. Freshness, geometry, original deadline and all gameplay assertions remain.

The correction was independently reviewed and its combined world/Kitchen suite passed 109 tests. A new frozen exact-APK runtime remains a separate acceptance result. The newer camera presentation is not contained in CI247's APK.

## Dependency evidence

SDK41 passed with all five preparation outputs byte-identical to SDK40, all 879 lock records and 37 direct resolutions unchanged, and identical version/hash-guarded Expo patch fixtures. No dependency edit was warranted. Selected-APK QA143 separately failed after an unsolicited Linux QEMU SIGSEGV; it is not a successful native result.

These findings preserve the distinction between source checks, browser input, Windows host-GPU Android acceptance, Linux software rendering and physical-device testing. The draft remains unmerged and production publication remains gated.
