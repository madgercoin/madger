# Source-matched CI247 preview selection

[Selected-APK QA142](https://github.com/madgercoin/madger/actions/runs/48254753137)
failed before emulator input. Its original inspection log rejected the old
`5b4abbd5218ebfa0aac1265e63a9ba7b3572891f` authored-mobile source with the existing
Git diff check. The old installer did not contain the new Kitchen. No source
gate was changed or failing job rerun.

The selection now names the independently verified original
[CI247 Android artifact16261590829](https://github.com/madgercoin/madger/actions/runs/48254753057/artifacts/16261590829).
It was selected only after validation job148133587906 and Android build
job148134745114 completed successfully. The exact original archive was downloaded
once on the Windows test host; its complete size/hash, archive entries and CRCs
were verified before inspecting the intact APK. Inspection did not rebuild,
repackage or resign it.

| Identity | Verified value |
| --- | --- |
| Run / attempt | 48254753057 / 1 |
| Head | `ddc2fb73b03b7c67b00e2a39f0e8774ecb0a42c9` |
| Embedded merge | `926f9ef3e7ae254d5795d8c893e0a5b640971b51` |
| Base | `a2dfe909c755f71d9b689775ffcf87a023419e11` |
| Artifact bytes / SHA256 | 315,441,593 / `2737c3a85afa77c3e9941ed6b322515bfb23c1c2b852ad08ab7643300c95eaec` |
| APK bytes / SHA256 | 140,997,130 / `9ad6f9abe75320f3cbb7ec768bcc08ec6f30d1eac14aa349086d78d2bd4ed392` |
| Package / version | `com.madgercoin.preview` / 1.5.1 / build36 |
| Existing signer SHA256 | `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c` |
| Authored / public inputs | 216 / 82; all packaged public bytes matched immutable head Git blobs |
| Raw source fingerprint | `414f3567c9448b4d84ea7c327f927265275223b2213f4102471c4be194ff2737` |
| Prepared source fingerprint | `b58a1363d37ed62d93cbf64a21b077382a279188977d5426925b083145ae0502` |
| Actual offline files / manifest SHA256 | 181 / `bc70e2e17a6033a4011a707668cb1ba0fe4d06f896b9ab7856b03522abee1d31` |

Both arm64-v8a and x86_64 contain the required GL, Expo core and React Native
libraries. Package/version, the existing signer and the expected six permissions
passed independent Android-tool inspection. The three new Kitchen resources are
present and byte-identical to their source. The read-only intake's16-member
review ZIP and all15 member hashes were checked independently by two reviewers.

The original build report still says `runtimeQA: pending` and
`physicalPhoneTest: not performed`. Selecting a source-matched artifact does not
assert runtime acceptance. CI247's world browser and both Linux native backends
failed; publication was skipped. Separate corrected browser and Windows emulator
results must identify their own source, artifact and actual completed scopes.

The selection change preserves the exact authored-mobile Git comparison,
embedded revision, complete APK SHA256, package/version, signing, permissions,
offline inventory and original required gameplay gates. QA-only changes do not
change packaged game input; a later product change must select its own matching
verified artifact. This does not merge the draft PR or publish production.
