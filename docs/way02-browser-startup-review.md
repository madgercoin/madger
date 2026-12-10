# Observed WAY-02 departure transition

The first source3909 full browser attempt completed the original WAY-01 and all
four measured Latchford acceptance checks. WAY-01 took 91.9534602 seconds. The
overall attempt stopped after 316.531 seconds at the first WAY-02 observation,
before any causeway steering. It is a failed extended attempt, not a WAY-02 pass.

The original report is retained under
`C:\madger-qa\openways-20261209\way02-3909a48-browser-ecfd104-host\gameplay\report.json`,
SHA-256 `cf5a90a6193db4a708eced27e8b5905408a521ad5678e17ac37885caaf136cb6`.
Game source is `3909a48ce9225fc5b8614f03ac519dab46d9f661`; the independently
verified, source-identical export was exercised by QA commit
`ecfd104de5795c49b5df64b14921556ba120783e`.

The retained failure observation binds the fresh run and supported causeway
descriptor to a completed running draw at 106287.69999998808 ms. The visible
observer still reports `countdown` at 106290.39999999106 ms. The original failure
image shows the rendered causeway and approved hero with **GO! FOLLOW THE GOLD**
still visible. The strict phase-equality assertion correctly refuses that
transition as input-ready.

The startup predicate previously waited only for the running draw. It now also
waits for the visible countdown to disappear and for the supported revision.
Its existing 30-second startup limit remains inside the original 180-second
total journey deadline. The subsequent full same-run observation, exact board
binding, two-second freshness and real-input response assertions are unchanged.
There is no additional travel attempt, checkpoint injection or game-state edit.

`scripts/fixtures/way02-departure-ui-race.json` retains the original report hash,
source identities, failure and reduced last observation. The focused regression
reproduced the original readiness predicate returning true while the actual GO
banner remained. The corrected predicate returns false for that state and for
unsupported, paused, lost or missing draws. All 15 browser-continuation contracts
pass. A new complete real-input attempt is required before claiming the
correction or causeway accepted at runtime.
