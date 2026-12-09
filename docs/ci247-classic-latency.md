# Classic live hierarchy latency: source-backed follow-up

## What the failed run actually proves

CI247 Lavapipe's Classic foreground observation took **5.756985913 seconds** and correctly failed the unchanged two-second observation-through-force-stop deadline. A more specific boundary is available in its original `legacy-burrow/logcat.txt`:

| Android log time (UTC) | Same server PID 3319 / thread 3459 |
| --- | --- |
| 08:08:57.772 | Receives `dumpWindowHierarchy(false,18,true)` |
| 08:08:57.777 | Two `QueryController: Could not detect idle state` warnings |
| 08:08:58.119 | Dumper visits hidden layout children |
| 08:08:59.334 | Dumper visits another hidden child |
| 08:09:03.008 | Dumper visits four bottom-control children |
| 08:09:03.456 | Dumper still visits the navigation-bar-background child |

There is exactly **one** matching active-root/depth18 request in the retained Classic log, and the same handler remains active across at least **5.684 seconds**. This moves the investigation beyond a generic Python-call timeout: substantial elapsed work lies inside one Android server hierarchy operation. The log does not give a full per-node or Binder breakdown, and it does not establish that all of that time is CPU traversal. No second request or server restart is recorded for this observation.

The existing paused reference contains 154 nodes (maximum XML depth22); the timer and controls are at depth18. That earlier reference is not the current observation or an exact count of nodes traversed during the failing call.

## Exact pinned call path

Both workflows explicitly install `uiautomator2==3.7.0`. The retained primary source is commit `39742b7b63f9bc33f875ccca6db125299a183af2`; its asset sync script identifies jar0.4.0 at reviewed server commit `d0449b9da4b32ad28bee0d3c3f561c49010acf35`.

1. MADGER's `kill_observed_foreground_run` calls the existing `sample_live_snapshot`. This starts the absolute age clock before invoking `live_snapshot`, then rejects a stale result before force-stop.
2. `live_snapshot` calls public `device.dump_hierarchy(compressed=False,max_depth=hud_depth,root_in_active=True)`, parses the returned XML, and validates package, timer uniqueness, Pause presence, enabled/visible state and bounds.
3. The pinned public method invokes `_do_dump_hierarchy`. Its `HierarchyEmptyError` decorator permits three attempts with one-second retry delay. The lower public `jsonrpc_call` may also stop/start the UIAutomation server and reissue after HTTP/connection errors. These are real library behaviors, **not evidence that either occurred in CI247**.
4. The jar handler reapplies compression through `InstrumentShellWrapper`, then invokes its own `AccessibilityNodeInfoDumper`.
5. The dumper waits for idle through the configured timeout, obtains the active root, and recursively visits/serializes nodes.

Directly calling `device.jsonrpc.dumpWindowHierarchy` would bypass only the empty-hierarchy retry layer: the lower auto-restart retry remains. Bypassing that lower layer would be a behavioral tool change and is not proposed here. Removing retries would not explain away the observed single-handler traversal.

## Two source findings that refine the diagnosis

### The observed idle warnings do not represent a five-second idle wait

The report read back `waitForIdleTimeout=0` and `waitForSelectorTimeout=0`. `UiDevice.waitForIdle` delegates to `QueryController`, which passes the configured global timeout to Android's `UiAutomation.waitForIdle` and logs this warning after a timeout exception. Android15 checks the exhausted global timeout before waiting. The two warnings occurred only five milliseconds after this handler started; the dumper kept visiting nodes for more than five seconds afterward. An idle-timeout increase or decrease is therefore not a supported remedy for this recorded delay.

### Unchanged compression still clears the accessibility cache

The pinned jar's `AutomatorServiceImpl.dumpWindowHierarchy` unconditionally calls `setCompressedLayoutHierarchy`. Its `InstrumentShellWrapper` obtains service info, reapplies the flag and always calls `UiAutomation.setServiceInfo`, without a no-op equality guard. The Android15 implementation clears the accessibility cache in `setServiceInfo`.

Consequently, the current QA comment that retaining the same compression avoids the service refresh is too strong. Keeping that value preserves the tree semantics, but the pinned server still reapplies service info. This establishes a cache-clearing mechanism; it does not isolate the cost of obtaining nodes, interprocess work, XML serialization or scheduling in this run.

The dumper also calls recursive `childNafCheck` before its XML `maxDepth` cutoff. Thus maxDepth is not a strict bound on every possible server traversal. The earlier paused XML had no empty clickable node, so there is no evidence here that this extra recursion dominated the failed observation. No jar patch or accessibility-setting change is proposed.

## Adopted observation-only implementation

`mobile/scripts/android-preview-smoke.py` adopts the independently reviewed observation-only candidate, SHA-256 `82b1cedb5392844c3117e7cae669a204cc2f9ae54ceb830581d66e9dda4eb477`. The original failed logs and source analysis remain unchanged.

The diff adds three monotonic inner spans to the existing observation journal:

- `public_hierarchy_call`: the unchanged public call, including any library retry/restart time. It is explicitly not labelled transport or server time.
- `xml_parse`: only the current returned XML parse.
- `hud_semantic_validation`: the unchanged package/timer/Pause/visibility/bounds validation.

Each span retains start/finish and exception type, and rethrows the original error. The original `sample_live_snapshot` still owns the one absolute start timestamp; all spans count against the original two seconds, as does completed force-stop. No clock reset, deadline extension, retry, fallback, extra UI query, server restart, library wrapper replacement or settings mutation is added. The compression/depth comments are corrected to match the verified source.

The existing server log supplies the separate handler/request evidence. Future analysis can count exact matching server requests and distinguish repeated dispatches from one long traversal without adding an RPC inside the freshness window. This instrumentation is useful whether the next run passes or fails; it is not represented as a demonstrated latency fix.

Six focused contracts in `test_android_foreground_observation.py` exercise the AST-extracted production function plus the unchanged production `sample_live_snapshot`. They use synthetic clocks/XML and an inert public-device adapter; they do not import the driver or access a device. The cases preserve successful validation, rejection of the recorded5.756985913-second delay, rejection of a slow local parse, original RPC exceptions without an added retry, missing Pause rejection, and rejection of a late completed force-stop. No freshness or gameplay acceptance was inferred from these contracts.

## Retained primary-source identity

All reviewed files are pinned to official upstream commits and independently verified against their Git blob IDs as well as SHA-256. [The retained source-analysis report](../reports/game-expedition/2026-12-09-ci247-classic-latency.json) contains URLs, hashes, exact CI timestamps and the original evidence hash. Earlier retained Python core/init and jar handler files were rehashed against their original catalog before use. The report preserves its original proposal-time status rather than relabeling it as runtime evidence.

| File | SHA-256 |
| --- | --- |
| Jar AccessibilityNodeInfoDumper | `dbe62992014cfd2a2c83c524f9b3b30feedfc7d025255c19b7bbe5bc74588171` |
| Jar InstrumentShellWrapper | `1f61cc7d975420fc3f334774ab52980cbab17d764849fe8d1e7fbef6e18d99d0` |
| Jar QueryController | `83592bcf443b4507dbc69ee03c7c7f8bddd53813d674e900b802117a81c1dbd7` |
| Jar UiDevice | `53a8d5e9b5c53b44cb3fb17d5cfecb79e69dc9eab4444ebda2341b218e05e546` |
| Android15 UiAutomation | `e407ac1fe4d3e5a21e3dbb7fd9fb36b9c17b77ff58a6261a69537570e2f06836` |
| Python3.7.0 base.py | `ffdeff02f186ed8b8999e4c79f835ef001506ca2de30790112702ce8e482ccfb` |

Primary repositories: [uiautomator2 at39742b7](https://github.com/openatx/uiautomator2/tree/39742b7b63f9bc33f875ccca6db125299a183af2), [Android server jar atd0449b9](https://github.com/openatx/android-uiautomator-server-jar/tree/d0449b9da4b32ad28bee0d3c3f561c49010acf35), and [Android15 UiAutomation](https://github.com/aosp-mirror/platform_frameworks_base/blob/android-15.0.0_r1/core/java/android/app/UiAutomation.java).

This change adds journal timing and corrects source comments only. No device, library, setting, native process or CI run was changed to verify it. It does not establish a latency improvement; that remains subject to an actual source-matched run with all original gates.
