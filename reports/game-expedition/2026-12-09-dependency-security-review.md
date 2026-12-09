# Dependency security review — Expo SDK 57

## Reviewed source and change

Prepared from local head `2742dfc30ccf8ac64e11a4b3eebbb7e644ef09c0` after checking live draft PR #149 at `309557393112a39392b030d46b8a8b2829f9aea5` and actual Actions results: SDK refresh #37 succeeded, Mobile CI #244 remained active with its journey failure retained, and preview QA #138 failed its selected-APK verification. No workflow was retried or dispatched for this dependency work.

The update adds five version-scoped overrides and the actual npm-generated lock. Direct dependency/devDependency pins, existing uuid/Zod/CLI overrides, postinstall commands and all guarded patch files remain unchanged.

| Scope | Previous affected copies | Pinned result |
|---|---|---|
| `cross-spawn@^7` | 7.0.6 | 7.1.1 |
| `glob@^14` | nested 14.0.4 | 14.0.8, using the existing root copy |
| `minimatch@>=10 <12` | root 10.2.6 and nested 11.0.5 | 11.0.10 |
| `terser@^5` | 5.51.2 | 5.51.3 |
| `ws@^7` | 7.5.13 | 7.5.14; Expo's 8.23.1 remains unchanged |

Unrelated minimatch 3.1.5 copies are preserved.

## Upstream verification

Each exact published registry tarball was downloaded without installation, verified against its SHA512 `dist.integrity`, and its relevant source changes reviewed against installed source. These are the tarball SHA256 values; exact integrity strings are also recorded in the lock.

| Package | Verified tarball SHA256 |
|---|---|
| cross-spawn 7.1.1 | `362828f7bf26b4140738209c146c9ba65aa9e1ffa9005a289ac9e24b26fc7c05` |
| glob 14.0.8 | `454afc0c4525db26828d975fc58b88617627899e534ab1ccc1f016ebd2e79e3f` |
| minimatch 11.0.10 | `d40cebf4cdc8685dc7d4dad80e9da37e37d40a182d23232a9468062a46304258` |
| terser 5.51.3 | `bf500ca484fcb552b4d46dab9a8a7f473559ff7a486389a4889e4d12f47e1373` |
| ws 7.5.14 | `64e7e02ddd98d39a90ced6c9301a4b580102ee1849512fa6cf16c8a5506884bf` |

The source changes address the following upstream findings:

- cross-spawn: Windows batch escaping ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)), quadratic escaping ([GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh)), and the quoted-command/PATHEXT follow-up ([GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f)). The last finding requires 7.1.1; stopping at 7.1.0 would be incomplete.
- glob: the ignore brace-expansion cap ([GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c)) and cwd brace escaping ([GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)). Both fixes are present in 14.0.8.
- minimatch: optimization amplification ([GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249)), merge cost ([GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw)), literal escaping ([GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)), and cache bounds ([GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75)).
- ws: [GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), through the [verified 7.x backport](https://github.com/websockets/ws/commit/718c33c8e1ca09a01403eaddea9119b02a63ccfe). Pending automatic Pongs default to a limit of 60; completed writes decrement the count and excess terminates the connection. Server defaults were checked too.
- terser: [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44), through the [5.x fix](https://github.com/terser/terser/commit/bab93bde6e2156cdd2fdd27eadc4dffd7362dee3). Input-map source content now requires explicit `includeSources`.

These are build/development-tooling exposures. Current app source does not import Node ws; inspected offline outputs contain no source maps or sourceMappingURL. That limits the observed APK exposure but is not a claim that arbitrary future builds or map publication are safe.

## Compatibility and actual lock delta

Four updated families stay inside every existing parent range. Minimatch is an explicit major-range exception for `@expo/fingerprint@0.20.17` (`^10.2.6`) and `@typescript-eslint/typescript-estree@8.68.0` (`^10.2.2`). Their actual consumer modules were loaded with both versions and compared across 371 tracked/synthetic paths: default ignore rules, negation, directories, hidden files, braces, extglobs, Windows-style paths and default-project allowlists. **7,078 comparisons/assertions passed with zero mismatches.** This is focused compatibility evidence; ordinary fingerprint/lint/export/build gates still apply. The candidate's Node requirement `20 || >=22` includes CI Node 22.

Resolution used a locally unpacked official **npm 10.9.9**, matching `packageManager`, with `install --package-lock-only --ignore-scripts --no-audit --no-fund`. The npm tool tarball's SHA512 integrity was checked; its SHA256 is `c80bd097147cce32e31010b791bab8c71a26a5e10668210ec9d2e7f4c7cea2a1`. System npm and settings were unchanged.

The resolver changed exactly four root package entries: cross-spawn, minimatch, terser and ws. It removed only three redundant nested entries: `@expo/config/node_modules/glob`, `@expo/config/node_modules/minimatch`, and `glob/node_modules/minimatch`. No new package names or unrelated lock changes occurred. Root glob 14.0.8 and the candidate minimatch dependency closure were already present.

- Previous lock SHA256: `00ba05de4953df42e0dc407e4028139226e737ee5e4892ffda35b8a8737acbb8`.
- Resolved lock SHA256: `8df46a3d24ab01e39f44dcfd863da0452c3ff3b6671da0b9193368dfe00331e4`.
- Resolved package.json SHA256: `0c57adb4815fc4750b57872dd9d4916cec03d84a1c0829f787b44946ba81842a`.

## Guards, validation and remaining audit metadata

A fresh isolated `npm ci --no-audit --no-fund` with npm 10.9.9 succeeded and executed the existing guarded postinstall scripts. Both security suites passed **15/15**, exit 0, on Linux Node 24.22.3. All **22 selected installed-source/patch hash checks passed**, and `npm ls cross-spawn glob minimatch terser ws --json` exited 0 with empty stderr. The lock remained byte-identical after installation.

The initial audit contained 15 vulnerable package entries (six leaf packages, 13 advisories). The fresh audit contains **three high-severity metadata entries only: decode-uri-component, query-string and expo-router; zero moderate or critical entries**. Its exit code remains 1. Audit suppression or a zero-advisory result is not claimed.

Those three entries all arise from the declared decoder 0.2.2 version. The installed file is the existing CommonJS-compatible 0.5.1 backport, SHA256 `62fb0bb0341a0a76776143ecbb9861bea1e4eacdcec79f2bd471f93d91d15ce7`. Its entire scanner/replacement core was independently byte-compared to [upstream fad01d65](https://github.com/SamVerschueren/decode-uri-component/blob/fad01d65b93bd3f2f0dc32dfd8d57a38b57bc608/index.js), covering both [GHSA-vcc3-ghjq-m6fr](https://github.com/advisories/GHSA-vcc3-ghjq-m6fr) and [GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f). Its original CommonJS/plus wrapper and fail-closed guards remain.

CLI 57.0.35 retains all source/version/hash guards, collection caps (2 environments, 64 parameters, 128 commands, 1,024 outputs), pre-parse UTF-8 1 MiB limit and accumulated-output cap. SDK37 (run 48219037435, artifact 16244257595) had an empty lock delta and byte-identical SDK35 CLI fixtures; its success did not remediate these transitive dependencies.

Audit evidence SHA256:

- Before: `19451b8b5e5b7e95540ddc22d78d6c85b06d42c68f2fab0f8e96248020b7740e`.
- After: `5037d568f30b3144347038cc074746f006d4536b521b0b382c2c99a64956e0e6`.

Full source export, build, fingerprint/signing and actual browser/native gameplay gates remain required for the next APK. This dependency review is not an APK or physical-device release result.

