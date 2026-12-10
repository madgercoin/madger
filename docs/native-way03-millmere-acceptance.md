# Earned WAY03 and Millmere Android continuation

This driver appends real Android controls to the existing full world helper. It
does not replace the full Expedition or Classic suite, the original world and
Kitchen checks, source validation, APK signing, or build-integrity checks.

## Scope and limits

Invoke `scripts/android-way03-millmere-smoke.py` with the original
`MADGER_ANDROID_*` identity/evidence options and both
`MADGER_ANDROID_WAY02=1` and `MADGER_ANDROID_REEDBANK=1`. The existing helper
installs one identified APK and physically earns the Burrow, WAY01, Latchford,
WAY02 and Kitchen progression before this continuation may start.

The original world prefix remains 1,200 seconds and Kitchen remains 900 seconds.
The new river scope has 300 seconds, including its pause, both cold recoveries,
docking, explicit arrival confirmation and atlas/journal checks. The new Millmere
scope has its own 300 seconds. An outer controller must retain its original
full/Classic and aggregate-prefix deadlines before granting these additive
budgets. Neither a scope failure nor a lost voyage is retried.

## Evidence and input

The driver observes the exact APK's existing logcat collector and current app
PIDs. Every required current/rendered field must match. Both the completed draw
and observer receipt retain the existing two-second freshness ceiling. A first
completed draw is pending only during a new scene entry, after all other
invariants pass; the same PID/session must produce a newer draw before input.

The river driver sends actual native touchscreen coordinates inside the visible
proportional helm. Its guidance uses only the public staged channel geometry and
actual rendered boat state, with no seed or concealed-obstacle reads. Retained
native receipts must demonstrate both steering directions, full and partial
power, and negative braking. A direct midcourse pause/force-stop must preserve
the exact run identity, physics, cargo, contact cooldown and used object IDs in a
new PID and renderer. A docked result needs the actual 240-tick dwell, berth
position, heading and stopped physics; reaching the course end cannot pass.
The docked terminal is cold-restored before the actual confirmation control.
Visible atlas and journal checks verify the earned Millmere destination,
four locations, three routes, seven days and unchanged banked inventory after
another cold launch.

Millmere movement crosses the measured public doorway, reaches public notices,
cold-restores exact stage 1 and position, returns to the exit and verifies stage 2
after ordinary and cold reentry. Position validation loads the frozen production
layout once and checks its real wall segments, closed doors and body clearance,
in addition to the two public rooms and +1.2 m floor. No return river or private
room is assumed available.

Original prefix evidence is hashed before and after the continuation. Scene
captures retain their render proofs; UI captures, journals and atlas assertions
are recorded separately. The driver does not claim that an entire scrolled atlas
is visible simultaneously in its final PNG. Native inspection observes rendered
progression and visible inventory; it does not claim equality of hidden full
profiles or re-read earlier settlement states after leaving them.

## Packaging

The packager explicitly requires nonempty river, Millmere, canonical and native
receipt resources, including the reviewed Millmere art module. A manifest that
consistently omits one of those files must still fail packaging. The existing
exact manifest, inventory, size, SHA-256, ABI, package and embedded-source checks
remain unchanged.

## Verification

The initial 28 native adversarial contracts pass. They cover future/stale draws,
mismatched current state, malformed or old-PID log records, exact cold state,
real docking conditions, actual measured wall/body collisions, unchanged prefix
limits, same APK and no seeded/hidden mutation API. The 17 packaging contracts
pass; the missing/empty new-world regressions first failed on all 18 omission or
empty-file subcases against the original resource set, then passed after adding
the explicit mandatory entries.

Required root npm ci/build/check/validate, production-only audit and diff checks
passed. Independent review corrected measured-body clearance, actual helm input
evidence, final child scope-duration checks and border-aware joystick calibration.
The production-only audit is clean; installation retains the existing dev-tree
audit warnings. No emulator run or APK acceptance is claimed by this document.
