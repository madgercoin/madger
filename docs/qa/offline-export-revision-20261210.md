# Offline export runtime revision binding - 10 December 2026

## Observed failure

The export selected at 5d02b5a76e5763a4bb40c1781b616fd145a580ec still contained the prior cb81776dcca4845ba5df8075f39e1596d5afc734 in Expo Constants' embedded public configuration. The selected environment value was explicitly 5d02. The authored source fingerprint and version1 file manifest both verified because the intervening source changes were outside the authored input set and the cached generated entry remained byte-identical.

Retained raw manifest SHA-256: 6c6c8ad94e8585763e7a6db263df5a61cea76950b00e50ad49be9d684c9b920f.
Retained actual entry SHA-256: 33e0088992608d2d02672663a1ba7de05892b985036ba68e39271df58a859b98.

The installed Expo web path uses expo-constants/ExponentConstants.web.js and babel-preset-expo's inline-manifest transform. The latter reads the resolved public app config and embeds a JSON string. The existing exporter did not clear Metro's transform cache or check that embedded configuration.

## Narrow correction

The existing prepare-offline-game.mjs interface is retained:

- Resolve a full selected revision from MADGER_BUILD_REVISION or Git HEAD. When both are available, they must agree. Ordinary checkout exports need no explicit environment value.
- Pass the selected revision into the Expo child process, discard inherited APP_MANIFEST overrides, and use the CLI's supported --clear flag.
- Before writing a manifest and whenever verifying or copying an export, parse the actual JSON-object literals emitted by the pinned Expo web transform. Every matching app slug/runtime config must carry the selected extra.buildRevision.
- Require a matching configuration. A revision token elsewhere, an unrelated app config, a missing revision or a mixture of current and stale configurations cannot pass.
- Print the explicit MADGER_BUILD_REVISION value, Git HEAD and selected revision so the export log records the actual selection.

Generated JavaScript is never evaluated by this verifier. It reads the JSON-encoded public config format emitted by the pinned toolchain; an unsupported future format fails closed.

The manifest remains version1 with its existing sourceFingerprint/files schema. Inventory, byte/hash, mandatory-resource, source-link and destination restrictions are unchanged. The documented Expo prebuild change from start to run commands in package.json still changes the authored fingerprint and requires regeneration. No app.config mutation, dependency change or package identity change was introduced.

## Focused verification

Six builtin-only contracts passed in 2.1709 seconds and are wired into test:release-gates. They invoke the real exporter script with an isolated fake Expo CLI and real temporary Git fixtures. They cover cache-clear/revision propagation, inherited override removal, immutable verify mode, unchanged source fingerprints after a QA-only Git change, stale-result rejection before manifest creation, failed verify/destination copy, explicit mismatch before invoking Expo, and raw-to-prepared package regeneration/copy with all file hashes intact.

A separate read-only check parsed the retained actual 2,236,270-byte web entry. It found one real matching Expo config, accepted its observed cb817 revision and rejected the selected 5d02 revision. The bundle was not executed.

Evidence directory:

    C:\madger-qa\openways-20261210\offline-revision-export-review

No actual Expo export, browser, emulator, native build or APK was run for this isolated patch. Root must integrate the reviewed change, select the final source revision, perform the fresh actual export and browser check, and bind the resulting new manifest before the next APK build.
