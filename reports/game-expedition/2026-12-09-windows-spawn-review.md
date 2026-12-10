# Verified Windows batch-resolution correction

The complete Windows release check at source `71a7a1d2ea1f60d242f6e1bcbea95056c0bae170` passed its game contracts and TypeScript checks, then failed in Expo lint. Its `npx` child looked for `npm-prefix.js` and `npx-cli.js` under the game checkout instead of the installed npm directory. The original failed attempt remains at `C:\madger-qa\openways-20261209\reviewed-71a7a1d-build\release-check.log`; no native project or APK was produced by that attempt.

## Matched upstream fix

The maintainer's [7.1.2 release](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.2) documents precisely this Windows regression: quoted batch commands found through `PATH` received the current directory in `%~dp0`. The fix invokes the resolved batch-file path. The reviewed npm release identifies commit `9bfd202a902078177b7e80d5eed4514ee6efc2d0`.

| Verified item | Value |
| --- | --- |
| Official tarball | `https://registry.npmjs.org/cross-spawn/-/cross-spawn-7.1.2.tgz` |
| Tarball bytes / SHA-256 | 8,790 / `0410553aef3843250cad63603c4d808217ac1ed9f16381879b8617696f64c101` |
| npm SHA-512 integrity | `sha512-8BPK2r+sKWC8sDinRwLwrFMq2lXTBBwzYYEB9LiCznfMurOi4FOvQflq3XOLGG+HPdMSVpe+k/s96+AtDEOgPg==` |
| `lib/parse.js` Git blob | `7e1d3131054a0922e66b599f0442c60cd18e1084` |
| `lib/parse.js` SHA-256 | `4cc73d1db3c3141d7df45e8141743079878216bdc9e3efbf4bc1b793acc32b1d` |
| Resulting lock SHA-256 | `47e9b16437298c7ecd73c33730425994f7cc9de9b51d897419dc76e243b589d2` |

The tarball's SHA-512 and SHA-1 match npm metadata. Its modified parser matches the exact [upstream Git blob](https://github.com/moxystudio/node-cross-spawn/blob/9bfd202a902078177b7e80d5eed4514ee6efc2d0/lib/parse.js). Every other runtime JavaScript file is byte-identical to the already reviewed 7.1.1 release. In particular, command/argument escaping, newline rejection, percent-expansion protection, batch-file detection and disabled delayed expansion remain intact. The Expo validation and URI-decoder patches are unchanged.

## Actual reproduction and bounded change

On the same connected Windows machine, with the same working directory, Node executable, npm 10.9.9 installation and `npx --version` arguments:

- The installed **7.1.1** exited **1**, reproducing both missing-module paths.
- The independently extracted and verified **7.1.2** exited **0**, printing **10.9.9** with empty stderr.

Both arms used unmodified official npm launchers in a task-local directory. No machine PATH, credentials, execution policy or global npm installation changed. The reproduction is retained at `C:\madger-qa\openways-20261209\cross-spawn-7.1.2-windows\reproduction.json`.

The exact npm 10.9.9 resolver changes **one package-lock entry**: `node_modules/cross-spawn` from 7.1.1 to 7.1.2, with its corresponding resolved URL and integrity. Every other package entry, dependency constraint and Node engine remains unchanged. The direct override is pinned to 7.1.2; this does not adopt the incompatible cross-spawn 8 API.

This controlled reproduction verifies the observed batch-path correction. A fresh install, complete release check, native build and source-matched gameplay are still required for the subsequent installer. The earlier failed release check is retained as a failure and is not relabeled as successful.
