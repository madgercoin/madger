"""Adversarial contracts for the supplemental real Android destination scope."""

import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch


spec = importlib.util.spec_from_file_location(
    "madger_world_journey_tests", Path(__file__).with_name("android-world-journey-smoke.py"))
journey = importlib.util.module_from_spec(spec)
spec.loader.exec_module(journey)
native = journey.native


def proof():
    state = {"sessionId": "latchford-test-scene", "mode": "settlement", "place": "latchford",
             "space": "accord", "room": "Shelter west", "floor": 0, "active": True,
             "position": [-126, -3, 0], "velocity": [0, 0], "input": [0, 0],
             "distance": 16, "stage": 2, "station": "list", "renderedFrames": 24,
             "frameMs": 17, "footprints": 49, "measuredDoors": 98, "drawCalls": 55,
             "triangles": 240000}
    return {"observedAt": 1000, "rendered": {"at": 999, **copy.deepcopy(state)}, "current": state}


def line(value, pid="42", marker=journey.SETTLEMENT_MARKER):
    return f"12-09 05:00:00.000 {pid} 8 I MadgerOfflineGame: {marker}{json.dumps(value)}\n"


def stationary_observation(frame=24, at=1000, pid="42", **updates):
    value = proof()
    value["current"].update(renderedFrames=frame, **updates)
    value["rendered"] = {"at": at, **copy.deepcopy(value["current"])}
    value["observedAt"] = at + 1
    return {"pid": pid, "proof": value, "age_upper_ms": 1}


class StationarySettlementTests(unittest.TestCase):
    def observer(self, pids=frozenset({"42"})):
        return journey.StationarySettlementObserver("latchford-test-scene", pids)

    def sample(self, observer, frame, at, **updates):
        return observer.observe(stationary_observation(frame, at, **updates), at + 2)

    def test_rest_needs_three_distinct_fresh_draws_and_250ms_of_exact_pose(self):
        observer = self.observer()
        self.assertIsNone(self.sample(observer, 24, 1000))
        self.assertIsNone(self.sample(observer, 25, 1100))
        self.assertIsNone(self.sample(observer, 26, 1249))
        result = self.sample(observer, 27, 1250)
        self.assertEqual((result["draw_count"], result["span_ms"]), (4, 250))
        self.assertEqual(result["first"]["proof"]["current"]["position"],
                         result["last"]["proof"]["current"]["position"])

    def test_duplicate_frames_do_not_count_and_changed_duplicates_fail(self):
        observer = self.observer()
        initial = stationary_observation()
        self.assertIsNone(observer.observe(initial, 1002))
        self.assertIsNone(observer.observe(initial, 1252))
        self.assertIsNone(self.sample(observer, 25, 1250))
        self.assertEqual(self.sample(observer, 26, 1260)["draw_count"], 3)
        for override in ({"position": [-126.000000000001, -3, 0]}, {"velocity": [1e-12, 0]}):
            observer = self.observer()
            self.sample(observer, 24, 1000)
            with self.subTest(override=override), self.assertRaisesRegex(AssertionError, "repeated draw"):
                self.sample(observer, 24, 1000, **override)

    def test_reversed_counters_or_reused_timestamps_cannot_attest_rest(self):
        for frame, at in ((23, 1100), (25, 999), (25, 1000)):
            observer = self.observer()
            self.sample(observer, 24, 1000)
            with self.subTest(frame=frame, at=at), self.assertRaises(AssertionError):
                self.sample(observer, frame, at)

    def test_nonstationary_input_velocity_or_tiny_pose_drift_resets_the_window(self):
        for override in ({"input": [1e-12, 0]}, {"velocity": [2e-9, 0]},
                         {"position": [-126.000000000001, -3, 0]}, {"stage": 3}):
            observer = self.observer()
            self.sample(observer, 24, 1000)
            self.sample(observer, 25, 1125)
            self.assertIsNone(self.sample(observer, 26, 1250, **override))
            self.assertIsNone(self.sample(observer, 27, 1375))
            self.assertIsNone(self.sample(observer, 28, 1500))
            self.assertEqual(self.sample(observer, 29, 1625)["draw_count"], 3)

    def test_invalid_stale_foreign_pid_or_scene_proofs_fail_closed(self):
        for override, now in (({}, 3002), ({"pid": "99"}, 1002),
                              ({"sessionId": "latchford-other-scene"}, 1002),
                              ({"active": False}, 1002)):
            with self.subTest(override=override), self.assertRaises(AssertionError):
                self.observer().observe(stationary_observation(**override), now)
        candidate = stationary_observation()
        candidate["proof"]["rendered"]["position"][0] += .001
        with self.assertRaisesRegex(AssertionError, "actually rendered"):
            self.observer().observe(candidate, 1002)
        with self.assertRaisesRegex(AssertionError, "current app PID"):
            self.observer(set())
        observer = self.observer({"42", "43"})
        self.sample(observer, 24, 1000)
        with self.assertRaisesRegex(AssertionError, "PID changed"):
            self.sample(observer, 25, 1125, pid="43")

    def test_retained_proof_is_not_changed_by_later_caller_mutation(self):
        observer = self.observer()
        initial = stationary_observation()
        observer.observe(initial, 1002)
        initial["proof"]["current"]["position"][0] = -120
        self.assertIsNone(self.sample(observer, 25, 1125))
        result = self.sample(observer, 26, 1250)
        self.assertEqual(result["first"]["proof"]["current"]["position"], [-126, -3, 0])

    def test_runtime_wait_is_bounded_without_input_or_a_fabricated_rest_pose(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"42"}
        smoke.foreground, smoke.read_settlement_frame = Mock(), Mock(return_value=None)
        smoke.tap, smoke.launch = Mock(), Mock()
        with patch.object(journey.time, "monotonic", side_effect=[0, 0, 1, 8]), \
                patch.object(journey.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "exactly stationary"):
                smoke.stationary_settlement("latchford-test-scene", "cold stop")
        self.assertEqual(smoke.read_settlement_frame.call_count, 2)
        smoke.tap.assert_not_called()
        smoke.launch.assert_not_called()
        self.assertNotIn("settlement_stationary_observations", smoke.report)

    def test_runtime_wait_retains_actual_pid_scoped_proofs_and_propagates_staleness(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"42"}
        smoke.foreground = Mock()
        samples = iter(stationary_observation(frame, at) for frame, at in ((24, 1000), (25, 1125), (26, 1250)))
        def read(session):
            self.assertEqual(session, "latchford-test-scene")
            smoke.last_settlement_observation = next(samples)
            return smoke.last_settlement_observation["proof"]["current"]
        smoke.read_settlement_frame = read
        smoke.android_upper = lambda: smoke.last_settlement_observation["proof"]["observedAt"] + 1
        with patch.object(journey.time, "sleep"):
            rest = smoke.stationary_settlement("latchford-test-scene", "interaction")
        evidence = smoke.report["settlement_stationary_observations"][0]
        self.assertEqual((rest["renderedFrames"], evidence["draw_count"], evidence["span_ms"]), (26, 3, 250))
        self.assertEqual(evidence["first"]["pid"], "42")
        smoke.read_settlement_frame = Mock(side_effect=AssertionError("Settlement frame is stale"))
        with self.assertRaisesRegex(AssertionError, "stale"):
            smoke.stationary_settlement("latchford-test-scene", "another interaction")
        self.assertEqual(smoke.read_settlement_frame.call_count, 1)

    def test_valid_rest_finishing_after_the_deadline_cannot_be_accepted(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"42"}
        smoke.foreground = Mock()
        samples = iter(stationary_observation(frame, at) for frame, at in ((24, 1000), (25, 1125), (26, 1250)))
        def read(_):
            smoke.last_settlement_observation = next(samples)
            return smoke.last_settlement_observation["proof"]["current"]
        smoke.read_settlement_frame = read
        smoke.android_upper = lambda: smoke.last_settlement_observation["proof"]["observedAt"] + 1
        with patch.object(journey.time, "monotonic", side_effect=[0, 0, .1, .2, 8]), \
                patch.object(journey.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "bounded deadline"):
                smoke.stationary_settlement("latchford-test-scene", "late observation")
        self.assertNotIn("settlement_stationary_observations", smoke.report)

    def test_current_pid_set_change_cannot_extend_the_same_stationary_observation(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"42"}
        smoke.foreground = Mock()
        def changed(_):
            smoke.current_pids = {"43"}
            return None
        smoke.read_settlement_frame = Mock(side_effect=changed)
        with patch.object(journey.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "PID set changed"):
                smoke.stationary_settlement("latchford-test-scene", "changed app")
        self.assertEqual(smoke.read_settlement_frame.call_count, 1)


class SettlementProofTests(unittest.TestCase):
    def test_real_post_draw_shape_accepts_only_its_expected_scene(self):
        accepted = journey.validate_settlement_frame(proof(), 1001, "latchford-test-scene")
        self.assertEqual(accepted["room"], "Shelter west")
        with self.assertRaisesRegex(AssertionError, "scene changed"):
            journey.validate_settlement_frame(proof(), 1001, "latchford-old-scene")

    def test_freshness_uses_upper_clock_bound_and_each_actual_draw(self):
        for observed, rendered, now in ((1000, 999, 3000), (3000, 999, 3001),
                                         (1002, 999, 1001), (1000, 1001, 1001),
                                         (True, 999, 1001), (1000, float("nan"), 1001),
                                         (1000, 999, float("inf"))):
            candidate = proof()
            candidate["observedAt"], candidate["rendered"]["at"] = observed, rendered
            with self.subTest(observed=observed, rendered=rendered, now=now), self.assertRaises(AssertionError):
                journey.validate_settlement_frame(candidate, now)

    def test_every_observed_field_must_match_the_completed_draw(self):
        for key in proof()["current"]:
            candidate = proof()
            del candidate["rendered"][key]
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, "actually rendered"):
                journey.validate_settlement_frame(candidate, 1001)
        candidate = proof()
        candidate["rendered"]["stage"] = 1
        with self.assertRaisesRegex(AssertionError, "actually rendered"):
            journey.validate_settlement_frame(candidate, 1001)

    def test_wrong_location_geometry_pose_and_objective_are_rejected(self):
        overrides = ({"mode": "hub"}, {"place": "burrow"}, {"active": False},
            {"sessionId": "hub-test-scene"}, {"floor": True}, {"floor": 1},
            {"position": [-126, -3, 12]}, {"position": [811, -3, 0]},
            {"position": [-126, 641, 0]}, {"velocity": [float("inf"), 0]},
            {"input": [False, 0]}, {"distance": -1}, {"frameMs": -1},
            {"renderedFrames": 1}, {"drawCalls": 0}, {"triangles": 0},
            {"footprints": 48}, {"measuredDoors": 97}, {"stage": 5},
            {"stage": True}, {"space": "burrow"}, {"space": "civic"},
            {"room": "Invented room"}, {"station": "teleport"})
        for override in overrides:
            candidate = proof()
            candidate["current"].update(override)
            candidate["rendered"].update(override)
            with self.subTest(override=override), self.assertRaises(AssertionError):
                journey.validate_settlement_frame(candidate, 1001)

    def test_newest_complete_current_pid_frame_is_required(self):
        old, new = proof(), proof()
        new["current"]["renderedFrames"] = new["rendered"]["renderedFrames"] = 25
        text = line(old) + line(new, pid="99") + line(new)
        self.assertEqual(journey.latest_settlement_proof(text, {"42"}), ("42", new))
        self.assertEqual(journey.latest_settlement_proof(line(old) + line(new, "99"), {"42"}), ("42", old))
        self.assertIsNone(journey.latest_settlement_proof(text, {"100"}))
        self.assertIsNone(journey.latest_settlement_proof(line(old, marker="MADGER_OFFLINE_HUB_FRAME "), {"42"}))

    def test_incomplete_write_is_ignored_but_complete_bad_newest_never_falls_back(self):
        partial = "12-09 05:00:00.001 42 8 I MadgerOfflineGame: " + journey.SETTLEMENT_MARKER + "{"
        self.assertEqual(journey.latest_settlement_proof(line(proof()) + partial, {"42"}), ("42", proof()))
        with self.assertRaisesRegex(AssertionError, "Malformed latest"):
            journey.latest_settlement_proof(line(proof()) + partial + "\n", {"42"})
        bad = proof()
        bad["current"]["stage"] = 4
        _, actual = journey.latest_settlement_proof(line(proof()) + line(bad), {"42"})
        with self.assertRaisesRegex(AssertionError, "actually rendered"):
            journey.validate_settlement_frame(actual, 1001)

    def test_current_native_renderer_error_is_not_hidden_by_an_older_good_frame(self):
        error = "12-09 05:00:00.001 42 8 I MadgerOfflineGame: ERROR: settlement stopped\n"
        with self.assertRaisesRegex(AssertionError, "renderer reported"):
            journey.latest_settlement_proof(line(proof()) + error, {"42"})
        self.assertEqual(journey.latest_settlement_proof(line(proof()) + error.replace(" 42 ", " 99 "), {"42"}), ("42", proof()))

    def test_reader_requires_current_process_and_live_log_collection(self):
        smoke = journey.WorldJourneySmoke()
        with self.assertRaisesRegex(AssertionError, "current app PID"):
            smoke.read_settlement_frame()
        smoke.current_pids = {"42"}
        smoke.clock_calibration = {"android_ms": 1000, "host_mid_s": 10, "rtt_ms": 2}
        smoke.log = Mock()
        smoke.log.poll.return_value = 255
        with self.assertRaisesRegex(AssertionError, "Logcat collector stopped"):
            smoke.read_settlement_frame()

    def test_reader_cannot_select_an_old_pid_or_older_valid_frame(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"43"}
        smoke.clock_calibration = {"android_ms": 1000, "host_mid_s": 10, "rtt_ms": 2}
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)), patch.object(journey.time, "monotonic", return_value=10):
            path = Path(folder) / "logcat.txt"
            path.write_text(line(proof(), "42"))
            self.assertIsNone(smoke.read_settlement_frame())
            path.write_text(line(proof(), "43"))
            self.assertEqual(smoke.read_settlement_frame()["room"], "Shelter west")
            self.assertEqual(smoke.last_settlement_observation["pid"], "43")
            invalid = proof()
            invalid["current"]["stage"] = 3
            path.write_text(line(proof(), "43") + line(invalid, "43"))
            with self.assertRaisesRegex(AssertionError, "actually rendered"):
                smoke.read_settlement_frame()

    def test_entry_excludes_only_the_known_outgoing_scene_without_accepting_stale_new_draws(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"42"}
        smoke.clock_calibration = {"android_ms": 5000, "host_mid_s": 10, "rtt_ms": 2}
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)), patch.object(journey.time, "monotonic", return_value=10):
            path = Path(folder) / "logcat.txt"
            path.write_text(line(proof()))
            self.assertIsNone(smoke.read_settlement_frame(excluded_session="latchford-test-scene"))
            with self.assertRaisesRegex(AssertionError, "stale"):
                smoke.read_settlement_frame()
            new = proof()
            new["current"]["sessionId"] = new["rendered"]["sessionId"] = "latchford-new-scene"
            path.write_text(line(proof()) + line(new))
            with self.assertRaisesRegex(AssertionError, "stale"):
                smoke.read_settlement_frame(excluded_session="latchford-test-scene")


class PhysicalControlTests(unittest.TestCase):
    def test_loading_layer_cannot_be_captured_as_visible_playable_town(self):
        smoke = journey.WorldJourneySmoke()
        before = proof()["current"]
        after = {**before, "renderedFrames": 25}
        smoke.read_settlement_frame = Mock(return_value=before)
        smoke.tree = Mock(side_effect=[("", ["node"], ["Entering Latchford", "LEAVE LATCHFORD"]),
                                       ("", ["node"], ["LEAVE LATCHFORD", "360 degree movement joystick"])])
        smoke.label_node = Mock(return_value=([10, 20, 100, 110], {}))
        smoke.foreground = Mock()
        smoke.android_upper = Mock(return_value=1001)
        smoke.capture, smoke.rendered = Mock(), Mock()

        def observe(predicate, *_, **__):
            self.assertEqual(smoke.tree.call_count, 2)
            smoke.last_settlement_observation = {"proof": {"rendered": {"at": 1002}}}
            self.assertFalse(predicate(before))
            self.assertTrue(predicate(after))
            return after

        smoke.wait_settlement = observe
        with patch.object(journey.time, "sleep"):
            self.assertEqual(smoke.visible_settlement("town-visible", before["sessionId"]), after)
        smoke.capture.assert_called_once_with("town-visible")
        smoke.foreground.assert_called_once()

    def test_fine_pulses_preserve_physical_pixel_direction_and_bounded_hold(self):
        for bounds in ([16, 765, 146, 895], [17, 766, 148, 897], [18, 800, 161, 943]):
            for delta in ([.015, 0], [0, -.015], [-.03, .04], [6, 0], [0, 20]):
                remaining = journey.math.hypot(*delta)
                pulse = journey.settlement_pulse(remaining, 16, 0, bounds, delta)
                self.assertTrue(all(type(v) is int for v in pulse["point"]))
                self.assertGreater(journey.math.hypot(*pulse["input"]), 0)
                self.assertLessEqual(journey.math.hypot(*pulse["input"]), 1)
                self.assertGreater(sum(a * b for a, b in zip(delta, pulse["input"])), 0)
                self.assertGreaterEqual(pulse["hold_ms"], 120)
                self.assertLessEqual(pulse["hold_ms"], 600)
                slower = journey.settlement_pulse(remaining, 250, pulse["gain"] * 2, bounds, delta)
                self.assertGreaterEqual(slower["gain"], pulse["gain"])

    def test_pulse_planner_rejects_zero_distance_and_invalid_viewport(self):
        for remaining, frame, bounds in ((0, 16, [0, 0, 130, 130]), (-1, 16, [0, 0, 130, 130]),
                                         (1, -1, [0, 0, 130, 130]), (1, 16, [20, 0, 10, 130])):
            with self.subTest(remaining=remaining, frame=frame, bounds=bounds), self.assertRaises(ValueError):
                journey.settlement_pulse(remaining, frame, 0, bounds, [remaining, 0])

    def test_acknowledgement_rejects_previous_draw_wrong_scene_and_opposite_input(self):
        before = proof()["current"]
        after = {**before, "renderedFrames": 25, "input": [.02, 0]}
        self.assertTrue(journey.acknowledges_settlement_input(before, after, [.02, 0]))
        for override in ({"renderedFrames": 24}, {"sessionId": "latchford-other-scene"},
                         {"input": [0, 0]}, {"input": [-.002, 0]}, {"input": [0, .02]},
                         {"input": [.003, 0]}, {"input": [.4, 0]}):
            with self.subTest(override=override):
                self.assertFalse(journey.acknowledges_settlement_input(before, {**after, **override}, [.02, 0]))

    def test_repeated_quest_interaction_requires_new_post_reply_draw_and_one_input(self):
        smoke = journey.WorldJourneySmoke()
        before = {**proof()["current"], "stage": 4}
        after = {**before, "renderedFrames": 25}
        smoke.clock_calibration = {"android_ms": 1000, "host_mid_s": 10, "rtt_ms": 2}
        smoke.foreground, smoke.tap = Mock(), Mock()
        smoke.stationary_settlement = Mock(return_value=before)
        smoke.tree = Mock(side_effect=[("", [], ["ARRIVAL RECORDED."]),
                                       ("", [], ["Your arrival round is already recorded."])])
        def observe(predicate, *_, **__):
            smoke.last_settlement_observation = {"proof": {"rendered": {"at": 1002}}}
            self.assertFalse(predicate(before))
            self.assertTrue(predicate(after))
            smoke.last_settlement_observation["proof"]["rendered"]["at"] = 1000
            self.assertFalse(predicate(after), "A newer counter still needs a draw after the observed UI reply")
            return after

        smoke.wait_settlement = observe
        with patch.object(journey.time, "monotonic", return_value=10), patch.object(journey.time, "sleep"):
            actual = smoke.settlement_interact("Arrival desk", 4, "Your arrival round is already recorded.", before["sessionId"])
        self.assertEqual(actual, after)
        smoke.tap.assert_called_once_with("Interact with Arrival desk")
        self.assertEqual(smoke.tree.call_count, 2)
        smoke.stationary_settlement.assert_called_once_with(before["sessionId"], "before interaction with Arrival desk")

    def test_interaction_cannot_accept_position_drift_or_restarted_motion_after_rest(self):
        for override in ({"position": [-126.000000000001, -3, 0]},
                         {"input": [1e-12, 0]}, {"velocity": [2e-9, 0]}):
            smoke = journey.WorldJourneySmoke()
            before = {**proof()["current"], "stage": 4}
            after = {**before, "renderedFrames": 25, **override}
            smoke.stationary_settlement = Mock(return_value=before)
            smoke.foreground, smoke.tap = Mock(), Mock()
            smoke.tree = Mock(return_value=("", [], ["Your arrival round is already recorded."]))
            smoke.android_upper = Mock(return_value=1001)
            def observed(predicate, *args):
                smoke.last_settlement_observation = {"proof": {"rendered": {"at": 1002}}}
                self.assertTrue(predicate(after))
                return after
            smoke.wait_settlement = observed
            with self.subTest(override=override), self.assertRaisesRegex(AssertionError, "moved during"):
                smoke.settlement_interact("Arrival desk", 4, "Your arrival round is already recorded.", before["sessionId"])
            smoke.tap.assert_called_once_with("Interact with Arrival desk")
            self.assertNotIn("settlement_interactions", smoke.report)

    def test_departure_observes_rest_before_one_real_input_and_keeps_the_visible_atlas_gate(self):
        smoke = journey.WorldJourneySmoke()
        before = proof()["current"]
        calls = []
        smoke.stationary_settlement = Mock(side_effect=lambda *args: (calls.append("rest"), before)[1])
        smoke.foreground = Mock(side_effect=lambda: calls.append("foreground"))
        smoke.tap = Mock(side_effect=lambda label: calls.append(("input", label)))
        smoke.assert_latchford_atlas = Mock(side_effect=lambda *args, **kwargs: calls.append("observed atlas"))
        self.assertEqual(smoke.settlement_departures(before["sessionId"]), before)
        self.assertEqual(calls, ["rest", "foreground", ("input", "Interact with Registered departures"), "observed atlas"])
        smoke.tap.assert_called_once_with("Interact with Registered departures")
        smoke.assert_latchford_atlas.assert_called_once_with("latchford-07-departures", open_map=False)

    def test_missing_stationary_departure_proof_cannot_send_any_map_input(self):
        smoke = journey.WorldJourneySmoke()
        smoke.stationary_settlement = Mock(side_effect=AssertionError("No stationary proof"))
        smoke.tap, smoke.assert_latchford_atlas = Mock(), Mock()
        with self.assertRaisesRegex(AssertionError, "stationary"):
            smoke.settlement_departures("latchford-test-scene")
        smoke.tap.assert_not_called()
        smoke.assert_latchford_atlas.assert_not_called()


class JourneyIdentityTests(unittest.TestCase):
    def observation(self, **override):
        return {"run_id": "actual-way01", "phase": "running", "hud": {"distance_m": 50}, **override}

    def test_single_attempt_does_not_accept_loss_pause_unobserved_or_different_run(self):
        allowed = {"running", "chamber", "upgrade", "fork", "won"}
        for phase in allowed:
            journey.require_journey_observation(self.observation(phase=phase), "actual-way01", allowed)
        for candidate in (None, self.observation(run_id="another-run"), self.observation(hud=None),
                          *[self.observation(phase=phase) for phase in ("lost", "paused", "ready", "countdown", "unobserved")]):
            with self.subTest(candidate=candidate), self.assertRaises(AssertionError):
                journey.require_journey_observation(candidate, "actual-way01", allowed)

    def test_exact_room_recovery_needs_new_scene_and_new_process_for_cold_launch(self):
        before = proof()["current"]
        after = {**before, "sessionId": "latchford-new-scene"}
        journey.require_reentry(before, after, {"42"}, {"43"}, cold=True)
        journey.require_reentry(before, after, {"42"}, {"42"}, cold=False)
        for override in ({"sessionId": before["sessionId"]}, {"stage": 0}, {"space": "civic"},
                         {"room": "Passage"}, {"floor": 1}, {"position": [-125.8, -3, 0]},
                         {"position": [-126.000000000001, -3, 0]}):
            with self.subTest(override=override), self.assertRaises(AssertionError):
                journey.require_reentry(before, {**after, **override}, {"42"}, {"43"}, cold=True)
        for current_pids in (set(), {"42"}, {"42", "43"}):
            with self.subTest(current_pids=current_pids), self.assertRaisesRegex(AssertionError, "new app PID"):
                journey.require_reentry(before, after, {"42"}, current_pids, cold=True)

    def test_inside_room_cold_recovery_never_uses_an_ordinary_leave_save_path(self):
        smoke = journey.WorldJourneySmoke()
        before = proof()["current"]
        after = {**before, "sessionId": "latchford-new-scene"}
        smoke.current_pids = {"42"}
        calls = []
        smoke.stationary_settlement = Mock(side_effect=lambda *args:
                                            (calls.append("observed-rest"), before)[1])
        smoke.leave_settlement = Mock(side_effect=AssertionError("An ordinary leave would mask cold recovery"))
        smoke.tap = Mock(side_effect=AssertionError("No UI exit may precede the direct cold stop"))

        def launch(**kwargs):
            self.assertEqual(kwargs, {"cold": True})
            calls.append("cold-launch")
            smoke.current_pids = {"43"}

        smoke.launch = launch
        smoke.wait_label = Mock(side_effect=lambda *args, **kwargs: calls.append("ready-lobby"))
        smoke.coin_balance = Mock(side_effect=lambda expected: calls.append(("coins", expected)))
        smoke.enter_settlement = Mock(side_effect=lambda name: (calls.append(("reenter", name)), after)[1])
        self.assertEqual(smoke.cold_settlement(before, 41, "restored-inside"), after)
        self.assertEqual(calls, ["observed-rest", "cold-launch", "ready-lobby", ("coins", 41), ("reenter", "restored-inside")])
        smoke.leave_settlement.assert_not_called()
        self.assertEqual(smoke.report["settlement_cold_recoveries"][0]["previous_pids"], ["42"])

    def test_actual_ci244_reentry_deltas_cannot_pass_as_exact_coordinates(self):
        for before_position, restored_position in (
                ([-125.92341422958692, -3.0532059241144407, 0],
                 [-125.92341418367606, -3.0532059241144407, 0]),
                ([-119.9515655468742, 5.119059642423513, 0],
                 [-119.9515655468742, 5.12430680236778, 0])):
            before = {**proof()["current"], "position": before_position}
            after = {**before, "sessionId": "latchford-new-scene", "position": restored_position}
            self.assertLess(journey.math.dist(before_position, restored_position), .06)
            with self.assertRaisesRegex(AssertionError, "exact position"):
                journey.require_reentry(before, after, {"42"}, {"43"}, cold=True)

    def test_cold_stop_cannot_follow_missing_rest_or_an_unexplained_pose_change(self):
        before = proof()["current"]
        for result in (AssertionError("No stationary proof"),
                       {**before, "position": [-126.000000000001, -3, 0]}):
            smoke = journey.WorldJourneySmoke()
            smoke.launch, smoke.leave_settlement = Mock(), Mock()
            smoke.stationary_settlement = (Mock(side_effect=result) if isinstance(result, Exception)
                                           else Mock(return_value=result))
            with self.subTest(result=result), self.assertRaises(AssertionError):
                smoke.cold_settlement(before, 41, "inside")
            smoke.launch.assert_not_called()
            smoke.leave_settlement.assert_not_called()


class IndependentScopeTests(unittest.TestCase):
    def complete(self):
        smoke = journey.WorldJourneySmoke()
        smoke.report["checks"] = sorted(journey.REQUIRED_CHECKS)
        smoke.report["settlement_rooms"] = sorted(journey.ROOMS)
        return smoke

    def finish(self, smoke, *, crash=False, log_pid="42", route="main", distance=12):
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)):
            smoke.pids = {"42"}
            render = {"renderer": "pbr", "madgerRig": "authored-3d", "route": route, "distance": distance}
            text = line(render, log_pid, "MADGER_OFFLINE_RENDER ")
            if crash:
                text += "12-09 05:00:00.001 42 8 E AndroidRuntime: FATAL EXCEPTION: main\n"
            (Path(folder) / "logcat.txt").write_text(text)
            with patch("builtins.print"):
                smoke.finish()
            return json.loads((Path(folder) / "report.json").read_text())

    def test_destination_scope_is_explicit_and_does_not_borrow_deep_proof(self):
        report = self.finish(self.complete())
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["scope"], journey.SCOPE)
        self.assertTrue(any("Full Expedition/Deep" in excluded for excluded in report["excluded_scope"]))
        self.assertEqual(self.finish(native.Smoke())["status"], "failed")
        self.assertEqual(self.finish(native.Smoke(), route="deep", distance=353)["status"], "passed")

    def test_every_destination_gate_is_mandatory_even_if_a_deep_draw_exists(self):
        for check in journey.REQUIRED_CHECKS:
            smoke = self.complete()
            smoke.report["checks"].remove(check)
            with self.subTest(check=check):
                report = self.finish(smoke, route="deep", distance=353)
                self.assertEqual(report["status"], "failed")
                self.assertTrue(any(check in error for error in report["errors"]))

    def test_missing_room_or_repeat_attempt_cannot_pass(self):
        for field, value in (("settlement_rooms", ["Passage"]), ("journey_attempts", 2)):
            smoke = self.complete()
            smoke.report[field] = value
            with self.subTest(field=field):
                self.assertEqual(self.finish(smoke)["status"], "failed")

    def test_common_crash_and_current_application_pbr_gates_are_retained(self):
        self.assertEqual(self.finish(self.complete(), crash=True)["status"], "failed")
        self.assertEqual(self.finish(self.complete(), log_pid="99")["status"], "failed")


if __name__ == "__main__":
    unittest.main()
