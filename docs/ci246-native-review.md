# CI246 Linux native failure review

[Mobile CI246](https://github.com/madgercoin/madger/actions/runs/48245788116) is the completed original run. These results remain separate from any later Windows emulator attempt.

Both native jobs failed on the same APK `96ee80b9487ccb8d4817ce1ebf9267801293d6f0cf10645efb5010746913f7b4`, head `7035286f27e66917f4cd411e8553e80ffa490261`, embedded merge `a5ad4e93e6dc717f6bc6f3d4dc5a480699f91d82`. Original archives, logs, report bytes, supervisor records and complete member hash manifests are retained alongside this review.

## SwiftShader: initial startup QEMU SIGSEGV

Job [148111527604](https://github.com/madgercoin/madger/actions/runs/48245788116/job/148111527604) used emulator 37.3.10.0 build 16970787. Supervised QEMU PID 3222 exited with returnCode -11 / signal11 at 07:01:35.462745 UTC, without a signal received by its supervisor. The later action cleanup began at 07:01:45.929933 UTC. App PID 2407 was in the original `prepare()->wait_label(ENTRY)` startup path. No required full-suite step, PBR proof, hub proof or screenshot completed. The last hierarchy query lasted 26.1566 s and ended with device offline; subsequent Classic failed to connect to that dead emulator.

This is earlier than the previous cold-reentry failure boundary. The retained record proves the host QEMU crash, not a particular WebView operation or graphics function. Kernel diagnostics are empty and the crash-database inventory contains only settings.dat; there is no retained host stack/minidump.

Archive 16257567023: 27,261 bytes, 19 members, SHA-256 `7b8edd9e7953f464ad002b9083eb80f263403cafd7ea938579864bda82ba5791`; ZIP CRC and all member hashes verified.

## Lavapipe: protective pause and a separate stale Classic snapshot

Job [148111527585](https://github.com/madgercoin/madger/actions/runs/48245788116/job/148111527585) completed initial lobby and the original Burrow movement/market/cold-reentry check with app PIDs 2353 then 2910. In the original Overgrown run, a 533 ms running gap at 58 m triggered the unchanged 400 ms protective pause. The full-suite motion-window end then correctly rejected the paused phase. The nearby HWUI record has an 831 ms duration and 532.331946 ms IssueDrawCommandsStart→SwapBuffers interval, while game diagnostics report 13 ms draw work, 7.7 ms scan CPU and 2.1 ms WebGL submission. These are correlated measurements, not proof of which component caused the stall.

Countdown gaps of 483/417/483 ms preceded the later 4.777 s hierarchy query; the running pause coincided with an ADB screenshot interval. The evidence does not establish that removing a query or screenshot fixes the underlying rendering pressure. This run had no tagged causeway/Latchford frame at the failure boundary.

Classic subsequently failed its separate live foreground snapshot: timer 52 s and Pause were read, but the query took 2.460062695 s against the unchanged 2 s freshness limit. Force-stop was not reached. Its earlier reference PNG shows Classic live at 53 s; that older image cannot satisfy the failed later observation. QEMU PID 3218 remained alive and exited 0 at 07:04:03.106607 UTC after explicit `adb emu kill` at 07:04:01.439304 UTC.

Archive 16258466033: 6,115,405 bytes, 47 members, SHA-256 `04171674f21d1f85cfe517c9ca3d03d2efef4366730623aa7312d08e7faab6ab`; ZIP CRC and all member hashes verified.

## Scope

No native world continuation followed the failed full/Classic gate. No rerun, dispatch, source/QA/settings edit or Windows/emulator/GPU action was performed. There is no justification here to relax the protective pause or observation freshness, and no Linux or physical-device acceptance claim. See [the exact review records](../reports/game-expedition/2026-12-09-ci246-native-review.json) for exact source identifiers, original report hashes, current-PID records, graphics identities and bounded timing evidence.
