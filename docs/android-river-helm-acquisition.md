# Android river helm acquisition (QA only)

This isolated change follows the actual diagnostic configuration
3afccf7ce2ac5ec5bbc867680aa1e111db286575a9584ea908fb2dcd5051f543.
On the retained build37 save, a DOWN near the upper edge produced negative
input. A neutral-centre DOWN followed by MOVE to the same endpoint produced
positive native power (0.978687). The diagnostic later failed its exact cold
checkpoint comparison. It did not establish river or Millmere acceptance.

The shared physical river driver now acquires the helm at its visible centre
and moves the captured pointer to the unchanged computed endpoint. It does
this at initial acquisition and again after the genuine mid-voyage cold
recovery. The original two-second limit starts before DOWN and includes MOVE
and the fresh same-session native receipt with power strictly above 0.8.
The existing outer release obligation owns the pointer before dispatch so a
transport, deadline or observation failure still releases it.

Every physical DOWN and MOVE remains in the input history. Each acquisition
records its two adjacent input indices, actual bounds, host start/duration,
a neutral validated baseline, and the fresh receipt strictly after the Android
MOVE boundary. A neutral DOWN is not
counted as a steering target. The pure validator checks the two acquisitions
separately and counts target MOVEs; an external report validator must still
authenticate all referenced samples against the retained actual native log.
The next controller must call this helper instead of the earlier down-plus-
move count. Frozen controllers, configurations and failed reports remain
unchanged.

Course steering, signed receipt thresholds, 300-second scope budgets, exact
cold-state comparisons, docking dwell, earned arrival, and Millmere gates
are unchanged. This QA correction does not change game source, correct or
reclassify the failed cold persistence result, or authorize another runtime.
