# CI247 causeway resume observation

## Actual failing run

[Mobile CI247](https://github.com/madgercoin/madger/actions/runs/48254753057),
world-browser job148134745069, ran head
`ddc2fb73b03b7c67b00e2a39f0e8774ecb0a42c9`, synthetic merge
`926f9ef3e7ae254d5795d8c893e0a5b640971b51`. The original Latchford scope and
exact paused WAY-02 cold recovery passed. The first resumed running observation
then failed `Visible running HUD is stale (>2 seconds)`. Kitchen was not reached.

The original artifact16259979156 is5,848,525bytes, SHA256
`288d3a7ee17b75d82fbeccc63df4531a96dace9577672052280f8df66cfc9f79`.
All22 members and CRCs were independently verified. Original reportSHA256:
`a1a75fecf39c10beca241a4535722084399e6099fed5f8497423948eac000d9c`.

The validated restored observation was at3504.3000000000466ms in its new browser
document. Its sole completed paused draw was at1849.6999999999534ms; including
the4.349224999954458ms observation round trip, that actual draw was1658.949225ms
old and passed the unchanged2s gate. Its visible362m HUD had last changed at
211.09999999997672ms, version1. That age is legitimate while intentionally paused.

After one Resume click, the last retained running brief was at
3736.9000000000233ms, with completed draw3 at3680.8000000000466ms. Its visible
distance was still362m. The original brief omitted `hudAt` and `hudVersion`, so
the final raw HUD timestamp is unknown; it is not reconstructed. The actual
validator assertion establishes that it was stale. The later failure screenshot
shows366m and three hearts; it demonstrates later progress, not freshness of the
earlier failed observation. No recorded runtime error, failed asset request or
protective-stall warning accompanied this failure.

The browser was Chromium156.0.8078.4/Playwright1.64.1 at430×920. Actual diagnostics
identified ANGLE SwiftShader Vulkan. The report's `software:false` is the launch
request flag, not evidence of a hardware graphics backend. The failed driver
lasted512.54810999s; this is not a performance acceptance result.

## Narrow QA correction

The old phase helper immediately validated the first running draw. A resumed
draw may precede the next integer-metre HUD mutation. The corrected resume
handoff installs a read-only capture-phase click observer before the same single
visible Resume control click. It requires exactly one trusted receipt bound to
the already validated paused document, run and renderer context.

Pending observations cannot authorize gameplay input or success. Acceptance
requires a HUD version advance with its genuine timestamp after that receipt,
followed by a newer completed draw in the same run/document/context. The complete
existing observation validator still checks all rendering, source-board, saved
binding, geometry, focus and freshness conditions. No timestamp is reset, state
written, synthetic input receipt generated or replacement paused frame forced.

All post-click observations, receipt reads and successful cleanup share the
existing2s response deadline. The observed browser-time click→response interval,
RPC round trip and host handling must also fit2s. Post-await checks reject late
results. The original180s total journey, exact cold-checkpoint proof, hazard
policy, performance evidence, once-only banking and original scopes remain.

Listener removal and remote-handle release are attempted independently. A
failure preserves the original error and both cleanup errors. If the cleanup
budget has expired, only a bounded1ms handle-release attempt remains; final
deadline checks prevent it from extending acceptance. The concise failure
observations now retain HUD/draw timestamps and versions instead of dropping
the diagnostic fields needed to interpret this incident.

## Verification and limits

The fixture in `mobile/scripts/fixtures/ci247-way02-resume-hud.json` retains the
actual original observation and brief without adding absent final timing data.
The regression executes the production resume statement sequence against that
paused baseline plus explicitly synthetic later scheduling samples. Before the
fix it failed with the exact CI assertion. These synthetic samples are contract
fixtures, not reconstructed or newly completed gameplay.

All24 WAY-02 contracts and all163 combined visible-input/Latchford/WAY-02/Kitchen
driver contracts pass. Negative cases cover unchanged/pre-click HUD, draw before
HUD, missing/newer frames, untrusted/missing/duplicate receipts, wrong target,
run/document/context/binding, loss/focus changes, invalid clocks, stale transport,
late receipt/sample/cleanup, and independent cleanup failure. The read-only
listener's target, capture phase, copied primitives, bounded retention and exact
idempotent removal were independently reviewed and exercised.

This commit changes only QA and its evidence. Corrected real browser gameplay
remains a separate required execution against the verified CI247 export; the
contract pass does not establish it. The CI247 Android build and later Windows
native acceptance are distinct from this browser regression and from the failed
Linux native jobs. No physical-phone result is claimed.
