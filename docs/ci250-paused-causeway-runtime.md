# CI250 focused real-renderer paused WAY02 acceptance

The original CI250 linked-world failure and its evidence remain unchanged (run 48451584449, job 148830352399). This separate test is intentionally scoped to the new paused-render correction rather than repeating the previous successful gameplay scopes.

On December 10, 2026, the existing verified offline Expo export of local head 86604ef8ea5b3c009839c24c6b31c73c2caa0093 was tested with scripts/way02-paused-browser.cjs. All 188 exported files were verified; source fingerprint bdaf880a4329236303d2636ae83fdc3d3a45a56609be90e899e497d404692e2b, manifest SHA-256 5635e94db7020378a9b5d70547e907882edfad51e1ce65cb08e85ab0f60d260d. The fixture is explicitly a normalized seeded midcourse WAY02 paused checkpoint, not a previously earned checkpoint; it is installed once before initial navigation and never injected during play. The existing validateWay02Observation applies its original 2000 ms freshness gate, board identity, exact progress and actual geometry checks to each sample. The page is sampled for 5.4 seconds, then actually reloaded and sampled again. No simulated clock or renderer substitution.

| Scope | Samples | Observed completed redraws | Maximum age including transport |
| --- | ---: | ---: | ---: |
| First paused document | 51 | 5 | 1010.378 ms |
| Cold paused document | 51 | 5 | 993.090 ms |

The two documents retain exactly the same rendered transit progress and raw durable profile SHA-256 f1b560e7e967d19d650a0c29c5f5ffd0650f69137707ff60194e722584cb2084. Each hold leaves the stored bytes unchanged; no browser errors, failed requests or protective stall logs were recorded. Report SHA-256 c4de8f7d7685a5dec3401cbd49a231e2a7a630c337af2c3de401b67002f66acd, original two PNGs and report retained at C:/madger-qa/openways-20261209/way02-paused-freshness-attempt1. Exit 0. This is actual browser-render evidence for the isolated failure mode, not unseeded real-input transit completion, native acceptance, a GPU benchmark or a replacement for CI250. No internal time limit changed. Run with a new MADGER_WAY02_PAUSED_EVIDENCE_DIR after npm run export:offline; optional MADGER_SOFTWARE_GL=1 selects the existing software browser mode.

The prior CI249 outer budget review and exact report were rechecked; the documented 1017.033-second planning minimum exceeds the former 900-second outer cap. The already-integrated 1200-second budget is retained; no further timeout or workflow change.

No dependencies, security protections, application code, original evidence, APK selection or production settings changed. Independent integrated review and source-matched Android acceptance remain outstanding.
