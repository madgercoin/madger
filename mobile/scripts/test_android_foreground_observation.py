"""Regression tests for native HUD freshness: no stale recovery proofs."""
from pathlib import Path
import importlib.util
import sys
import time
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).parent))
from android_foreground_observation import sample_live_pair, sample_live_pair_with_retry, sample_live_snapshot


class ForegroundObservationTests(unittest.TestCase):
    def test_snapshot_retains_both_values_and_start_time(self):
        journal = {}
        result = sample_live_snapshot(lambda: {'timer': '47s', 'pause': True}, journal=journal)
        self.assertEqual((result['timer'], result['pause']), ('47s', True))
        self.assertEqual(result['started'], journal['started'])
        self.assertEqual(len(journal['queries']), 1)

    def test_stale_snapshot_fails_closed(self):
        ticks = iter([1.0, 3.01])
        with self.assertRaisesRegex(AssertionError, 'became stale'):
            sample_live_snapshot(lambda: {'timer': '47s', 'pause': True}, clock=lambda: next(ticks))

    def test_snapshot_observation_failure_is_preserved(self):
        journal = {}
        def missing():
            raise AssertionError('Live Pause control missing')
        with self.assertRaisesRegex(AssertionError, 'Live Pause control missing'):
            sample_live_snapshot(missing, journal=journal)
        self.assertIn('error', journal['queries'][0])

    def test_two_required_live_values_are_recorded(self):
        journal = {}
        result = sample_live_pair(
            lambda: (time.sleep(.02), "47s")[1],
            lambda: (time.sleep(.03), True)[1],
            journal=journal,
        )
        self.assertEqual(result["timer"], "47s")
        self.assertIs(result["pause"], True)
        self.assertEqual(len(result["queries"]), 2)
        self.assertEqual(journal["started"], result["started"])
        self.assertEqual(journal["queries"], result["queries"])
        for item in result["queries"]:
            self.assertLessEqual(result["started"], item["started"])
            self.assertLessEqual(item["started"], item["finished"])
            self.assertLessEqual(item["finished"] - result["started"], 2.0)

    def test_stale_live_values_fail_closed(self):
        journal = {}
        with self.assertRaisesRegex(AssertionError, "Foreground observation became stale"):
            sample_live_pair(
                lambda: (time.sleep(.060), "47s")[1],
                lambda: True,
                max_age_seconds=.005,
                journal=journal,
            )
        self.assertEqual(len(journal["queries"]), 2)
        self.assertGreater(journal["queries"][0]["finished"] - journal["started"], .005)

    def test_missing_control_result_is_not_skipped(self):
        self.assertIs(sample_live_pair(lambda: "47s", lambda: False)["pause"], False)

    def test_rpc_error_fails_and_is_logged(self):
        journal = {}

        def rpc_error():
            raise RuntimeError("accessibility unavailable")

        with self.assertRaisesRegex(AssertionError, "accessibility unavailable"):
            sample_live_pair(lambda: "47s", rpc_error, journal=journal)
        self.assertIn("error", journal["queries"][1])

    def test_a_stale_attempt_is_discarded_before_fresh_retry(self):
        attempts = [0]
        journal = {}

        def read_timer():
            attempts[0] += 1
            if attempts[0] == 1:
                time.sleep(.35)
            return "39s"

        result = sample_live_pair_with_retry(
            read_timer, lambda: True,
            max_age_seconds=.30, max_attempts=2, journal=journal,
        )
        self.assertEqual(attempts[0], 2)
        self.assertEqual(result["timer"], "39s")
        self.assertEqual(result["pause"], True)
        self.assertEqual(journal["attempts"][0]["status"], "rejected")
        self.assertEqual(journal["attempts"][1]["status"], "fresh")
        self.assertEqual(result["started"], journal["attempts"][1]["started"])
        self.assertLess(result["queries"][0]["finished"] - result["started"], .30)

    def test_non_stale_rpc_failure_is_not_retried(self):
        calls = [0]
        journal = {}

        def bad_timer():
            calls[0] += 1
            raise RuntimeError("accessibility unavailable")

        with self.assertRaisesRegex(AssertionError, "accessibility unavailable"):
            sample_live_pair_with_retry(
                bad_timer, lambda: True, max_attempts=3, journal=journal)
        self.assertEqual(calls[0], 1)
        self.assertEqual(len(journal["attempts"]), 1)
        self.assertEqual(journal["attempts"][0]["status"], "rejected")

    def test_main_script_keeps_two_second_kill_freshness(self):
        main = Path(__file__).with_name("android-preview-smoke.py").read_text()
        self.assertIn("'max_age_seconds': 2.0", main)
        self.assertIn("observation['force_stop_completed'] - started", main)
        self.assertIn("delay <= observation['max_age_seconds']", main)
        self.assertIn("assert active is True", main)


class ExpeditionResumeObservationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "expedition_resume_harness", Path(__file__).with_name("android-expedition-smoke.py"))
        cls.harness = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.harness)

    def smoke(self, frames):
        smoke = self.harness.Smoke()
        sequence = iter(frames)
        smoke.clicks = []
        smoke.tap = smoke.clicks.append
        def hud():
            frame = next(sequence)
            if isinstance(frame, Exception):
                raise frame
            phase, distance, run_id = frame
            state = {"distance_m": distance, "lane": 0, "action": "running",
                     "route": "rootway", "score": 350}
            smoke.last_observation = {"phase": phase, "hud": state, "run_id": run_id}
            return state
        smoke.hud = hud
        return smoke

    def test_resume_waits_for_same_run_progress_after_transitional_pause(self):
        smoke = self.smoke([("paused", 233, "one"), ("paused", 233, "one"),
                            ("running", 233, "one"), ("running", 237, "one")])
        with patch.object(self.harness.time, "sleep"):
            run_id, state = smoke.resume_observed_run()
        self.assertEqual((run_id, state["distance_m"]), ("one", 237))
        self.assertEqual(smoke.clicks, ["Resume expedition"])
        self.assertEqual(len(smoke.report["resume_observations"]), 1)

    def test_resume_rejects_new_run(self):
        smoke = self.smoke([("paused", 233, "one"), ("running", 237, "two")])
        with self.assertRaisesRegex(AssertionError, "run identity"):
            smoke.resume_observed_run()

    def test_lost_distance_progress_cannot_satisfy_resume_before_home(self):
        smoke = self.smoke([("paused", 376, "one"), ("lost", 379, "one")])
        with self.assertRaisesRegex(AssertionError, "running phase"):
            smoke.resume_observed_run()
        self.assertEqual(smoke.clicks, ["Resume expedition"])

    def test_resume_rejects_genuine_repause_without_second_tap(self):
        smoke = self.smoke([("paused", 233, "one"), ("running", 233, "one"),
                            ("paused", 233, "one")])
        with patch.object(self.harness.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "paused again"):
                smoke.resume_observed_run()
        self.assertEqual(smoke.clicks, ["Resume expedition"])

    def test_resume_keeps_bounded_default_wait(self):
        smoke = self.smoke([("paused", 233, "one"), ("paused", 233, "one")])
        with patch.object(self.harness.time, "monotonic", side_effect=[0, 1, 9]), \
                patch.object(self.harness.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "same-run progress"):
                smoke.resume_observed_run()

    def test_stale_live_proof_is_not_caught_or_retried(self):
        smoke = self.smoke([("paused", 233, "one"), AssertionError("Foreground frame heartbeat is stale (>2 seconds)")])
        with self.assertRaisesRegex(AssertionError, "heartbeat is stale"):
            smoke.resume_observed_run()

    def test_stale_pause_label_accepts_only_fresh_same_run_nonpaused_proof(self):
        smoke = self.smoke([("running", 237, "one")])
        smoke.confirm_no_unexpected_pause("one")
        self.assertEqual(smoke.clicks, [])
        self.assertEqual(len(smoke.report["stale_pause_labels"]), 1)
        for frame, message in [(("paused", 233, "one"), "unexpectedly paused"),
                               (("running", 237, "two"), "Cannot verify")]:
            smoke = self.smoke([frame])
            with self.assertRaisesRegex(AssertionError, message):
                smoke.confirm_no_unexpected_pause("one")
            self.assertEqual(smoke.clicks, [])

    def prior_smoke(self, frames, labels=("Run another expedition",)):
        smoke = self.smoke(frames)
        smoke.tree = Mock(return_value=(None, list(labels), list(labels)))
        smoke.label_node = lambda nodes, label, clickable=False: label in nodes
        smoke.mark = Mock()
        return smoke

    def test_prior_running_and_countdown_never_scan_accessibility(self):
        smoke = self.prior_smoke([("running", 237, "one"),
                                  ("countdown", 237, "one"),
                                  ("running", 260, "one"), ("lost", 290, "one")])
        phases = []
        smoke.tree.side_effect = lambda: (phases.append(smoke.last_observation["phase"]),
                                           ["Run another expedition"], ["Run another expedition"])
        with patch.object(self.harness.time, "sleep"):
            smoke.wait_prior_run_result("one")
        self.assertEqual(phases, ["lost"])
        self.assertEqual(smoke.clicks, [])

    def test_prior_result_requires_terminal_proof_and_visible_replay(self):
        smoke = self.prior_smoke([("running", 237, "one"), ("won", 1000, "one"),
                                  ("won", 1000, "one")])
        smoke.tree.side_effect = [(None, [], []),
                                  (None, ["Run another expedition"], ["Run another expedition"])]
        with patch.object(self.harness.time, "sleep"):
            smoke.wait_prior_run_result("one")
        self.assertEqual(smoke.tree.call_count, 2)
        self.assertEqual(smoke.clicks, [])

    def test_prior_modal_retains_real_visible_choice_input(self):
        for phase, label in [("chamber", "Take survival supplies"),
                ("upgrade", "Reinforced shield. Two blocked hits and longer protection. Gaps still require a jump."),
                ("fork", "Choose Rootway, low risk, supplies")]:
            with self.subTest(phase=phase):
                smoke = self.prior_smoke([(phase, 300, "one"), ("running", 301, "one"),
                                          ("lost", 330, "one")])
                smoke.tree.side_effect = [(None, [label], [label]),
                                          (None, ["Run another expedition"], ["Run another expedition"])]
                with patch.object(self.harness.time, "sleep"):
                    smoke.wait_prior_run_result("one")
                self.assertEqual(smoke.clicks, [label])
                self.assertEqual(smoke.tree.call_count, 2)

    def test_prior_loop_rejects_pause_changed_identity_and_unknown_phase_before_xml(self):
        for frame, message in [(("paused", 273, "one"), "unexpectedly paused"),
                (("running", 273, "two"), "Cannot verify prior run"),
                (("won", 1000, "two"), "Cannot verify prior run"),
                (("ready", 0, "one"), "Unexpected prior-run phase")]:
            with self.subTest(frame=frame):
                smoke = self.prior_smoke([frame])
                with self.assertRaisesRegex(AssertionError, message):
                    smoke.wait_prior_run_result("one")
                smoke.tree.assert_not_called()
                self.assertEqual(smoke.clicks, [])

    def test_prior_loop_propagates_invalid_or_stale_frame_without_xml(self):
        for message in ["Foreground frame heartbeat is stale (>2 seconds)",
                        "Current state differs from the actually rendered frame"]:
            smoke = self.prior_smoke([AssertionError(message)])
            with self.assertRaises(AssertionError) as caught:
                smoke.wait_prior_run_result("one")
            self.assertEqual(str(caught.exception), message)
            smoke.tree.assert_not_called()
            self.assertEqual(smoke.clicks, [])
        smoke = self.prior_smoke([])
        smoke.hud = lambda: None
        smoke.last_observation = {"phase": "unobserved", "hud": None}
        with self.assertRaisesRegex(AssertionError, "Cannot verify prior run"):
            smoke.wait_prior_run_result("one")
        smoke.tree.assert_not_called()

    def test_prior_loop_keeps_150_second_deadline(self):
        smoke = self.prior_smoke([("running", 237, "one")])
        with patch.object(self.harness.time, "monotonic", side_effect=[10, 10, 160]), \
                patch.object(self.harness.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "within 150 seconds"):
                smoke.wait_prior_run_result("one")
        smoke.tree.assert_not_called()
        self.assertEqual(smoke.clicks, [])


class ExpeditionActionEntranceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "expedition_action_harness", Path(__file__).with_name("android-expedition-smoke.py"))
        cls.harness = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.harness)

    def smoke(self, frames, record_clicks=True):
        smoke = self.harness.Smoke()
        smoke.clicks = []
        smoke.waits = []
        def tap(label):
            smoke.clicks.append(label)
            if record_clicks:
                smoke.report["automation_calls"].append({"name": "click:" + label, "duration_ms": 600})
        smoke.tap = tap
        observations = iter(frames)
        def wait(predicate, description, timeout=8):
            smoke.waits.append(timeout)
            for observation in observations:
                smoke.last_observation = observation
                if predicate(observation["hud"]):
                    return observation["hud"]
            raise AssertionError("Missing observed " + description)
        smoke.wait_hud = wait
        return smoke

    def frame(self, d, lane=1, action="running", route="main", mode="running", run_id="one", at=None):
        return {"hud": {"distance_m": d, "lane": lane, "action": action, "route": route, "score": 350},
                "phase": mode, "run_id": run_id, "age_upper_ms": 100,
                "proof": {"rendered": {"at": d * 100 if at is None else at}}}

    def approach(self):
        return [self.frame(120, 0), self.frame(125), self.frame(130)]

    def test_low_route_needs_observed_burrow_before_route_change(self):
        smoke = self.smoke(self.approach() + [self.frame(137, action="burrowing"), self.frame(141, route="deep")])
        selected = smoke.enter_deep_route()
        self.assertEqual(selected["route"], "deep")
        self.assertEqual(smoke.clicks, ["RIGHT", "BURROW"])
        self.assertEqual(smoke.waits, [60, 15, 2, 5])
        timing = smoke.report["tunnel_input_timing"]
        self.assertEqual(timing["observed_speed_mps"], 10)
        self.assertEqual(timing["projected_completion_m"], 137)
        self.assertEqual(timing["after"]["hud"]["action"], "burrowing")

    def test_steering_without_burrowing_cannot_pass(self):
        smoke = self.smoke(self.approach() + [self.frame(137), self.frame(141, route="deep")])
        with self.assertRaisesRegex(AssertionError, "deliberate burrow"):
            smoke.enter_deep_route()

    def test_missed_input_window_is_not_retried_or_accepted(self):
        for late_distance in (137, 138, 140):
            smoke = self.smoke([self.frame(120), self.frame(125), self.frame(late_distance)])
            with self.assertRaisesRegex(AssertionError, "latency-adjusted right-lane burrow approach"):
                smoke.enter_deep_route()
            self.assertEqual(smoke.clicks, ["RIGHT"])

    def test_missing_click_receipt_or_speed_cannot_dispatch(self):
        cases = [self.smoke(self.approach(), record_clicks=False),
                 self.smoke([self.frame(120), self.frame(130), self.frame(130)])]
        for smoke in cases:
            with self.assertRaisesRegex(AssertionError, "latency-adjusted right-lane burrow approach"):
                smoke.enter_deep_route()
            self.assertEqual(smoke.clicks, ["RIGHT"])

    def test_pause_or_changed_run_does_not_get_resumed(self):
        for mode, run_id in [("paused", "one"), ("running", "other")]:
            smoke = self.smoke([self.frame(120), self.frame(125), self.frame(130, mode=mode, run_id=run_id)])
            with self.assertRaises(AssertionError):
                smoke.enter_deep_route()
            self.assertEqual(smoke.clicks, ["RIGHT"])

    def test_wrong_route_cannot_be_called_success(self):
        smoke = self.smoke(self.approach() + [self.frame(137, action="burrowing"), self.frame(141, route="rootway")])
        with self.assertRaisesRegex(AssertionError, "Deep reached"):
            smoke.enter_deep_route()

    def test_late_or_foreign_burrow_cannot_be_called_success(self):
        for frame in [self.frame(140, action="burrowing"), self.frame(137, action="burrowing", run_id="other")]:
            smoke = self.smoke(self.approach() + [frame, self.frame(141, route="deep")])
            with self.assertRaisesRegex(AssertionError, "deliberate burrow"):
                smoke.enter_deep_route()

    def test_deep_from_different_run_cannot_be_called_success(self):
        smoke = self.smoke(self.approach() + [self.frame(137, action="burrowing"), self.frame(141, route="deep", run_id="other")])
        with self.assertRaisesRegex(AssertionError, "Run changed instead of reaching Deep"):
            smoke.enter_deep_route()


class NativeHubObservationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "native_hub_harness", Path(__file__).with_name("android-expedition-smoke.py"))
        cls.harness = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.harness)

    def proof(self, **updates):
        import copy
        state = {"sessionId": "hub-abc-123", "mode": "hub", "active": True,
                 "position": [0, -9, 0], "velocity": [0, 0], "input": [0, 0],
                 "distance": 0, "stage": 0, "station": None, "renderedFrames": 2, "frameMs": 200,
                 "landmarks": 16, "bridges": 3, "scanMeshes": 2,
                 "drawCalls": 20, "triangles": 1000}
        state.update(updates)
        return {"observedAt": 100000, "rendered": {"at": 99950, **copy.deepcopy(state)},
                "current": copy.deepcopy(state)}

    def validate(self, proof, session=None):
        return self.harness.Smoke.validate_hub_frame(proof, 100100, session)

    def test_valid_hub_requires_fresh_draw_and_authored_geometry(self):
        proof = self.proof()
        self.assertEqual(self.validate(proof, "hub-abc-123"), proof["current"])

    def test_hub_rejects_stale_future_and_nonfinite_timestamps(self):
        for observed, rendered, message in [
                (98099, 98099, "stale"), (100000, 98099, "stale"),
                (100101, 100000, "future"), (100000, 100001, "future"),
                (float("nan"), 99950, "invalid"), (100000, float("inf"), "invalid"),
                (True, 99950, "invalid")]:
            with self.subTest(observed=observed, rendered=rendered):
                proof = self.proof()
                proof["observedAt"], proof["rendered"]["at"] = observed, rendered
                with self.assertRaisesRegex(AssertionError, message):
                    self.validate(proof)

    def test_hub_rejects_other_session_background_and_draw_mismatch(self):
        with self.assertRaisesRegex(AssertionError, "session changed"):
            self.validate(self.proof(), "hub-other-456")
        for update, message in [
                ({"sessionId": "not-a-hub"}, "identity"),
                ({"active": False}, "foreground"), ({"mode": "ready"}, "foreground"),
                ({"position": [0, float("nan"), 0]}, "differs|invalid"),
                ({"input": [True, 0]}, "invalid"), ({"velocity": [0]}, "invalid"),
                ({"stage": 1.0}, "integer"), ({"renderedFrames": 0}, "stage/frame"),
                ({"scanMeshes": 0}, "geometry"), ({"drawCalls": 0}, "geometry"),
                ({"triangles": 0}, "geometry"), ({"landmarks": 15}, "geometry"),
                ({"bridges": 4}, "geometry")]:
            with self.subTest(update=update):
                with self.assertRaisesRegex(AssertionError, message):
                    self.validate(self.proof(**update))
        proof = self.proof()
        proof["current"]["position"][0] = 1
        with self.assertRaisesRegex(AssertionError, "differs"):
            self.validate(proof)

    def line(self, proof, pid="123", complete=True):
        import json
        return ("12-08 12:00:00.000 " + pid + " 7 I MadgerOfflineGame: INFO: "
                + "MADGER_OFFLINE_HUB_FRAME " + json.dumps(proof) + ("\n" if complete else ""))

    def read(self, lines, session=None):
        import tempfile
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)
            (path / "logcat.txt").write_text(lines, encoding="utf-8")
            smoke = self.harness.Smoke()
            smoke.current_pids = {"123"}
            smoke.clock_calibration = {"android_ms": 100100, "host_mid_s": 10, "rtt_ms": 0}
            with patch.object(self.harness, "OUT", path), \
                    patch.object(self.harness.time, "monotonic", return_value=10):
                result = smoke.read_hub_frame(session)
            return result, smoke

    def test_hub_log_requires_current_app_pid_and_completed_record(self):
        old = self.proof()
        wrong_pid = self.proof(stage=3, sessionId="hub-other-456")
        result, smoke = self.read(self.line(old) + self.line(wrong_pid, pid="999")
                                  + self.line(wrong_pid, complete=False), "hub-abc-123")
        self.assertEqual(result, old["current"])
        self.assertEqual(smoke.last_hub_observation["pid"], "123")
        self.assertIsNone(self.read(self.line(wrong_pid, pid="999"))[0])

    def test_hub_log_never_falls_back_past_rejected_latest_proof(self):
        good = self.line(self.proof())
        malformed = "12-08 12:00:00.000 123 7 I MadgerOfflineGame: INFO: MADGER_OFFLINE_HUB_FRAME {bad}\n"
        with self.assertRaisesRegex(AssertionError, "Malformed latest"):
            self.read(good + malformed)
        stale = self.proof()
        stale["observedAt"] = stale["rendered"]["at"] = 97000
        with self.assertRaisesRegex(AssertionError, "stale"):
            self.read(good + self.line(stale))
        with self.assertRaisesRegex(AssertionError, "session changed"):
            self.read(good + self.line(self.proof(sessionId="hub-other-456")), "hub-abc-123")

    def test_hub_wait_propagates_invalid_frame_without_retry(self):
        smoke = self.harness.Smoke()
        smoke.read_hub_frame = Mock(side_effect=AssertionError("Hub frame is stale"))
        with self.assertRaisesRegex(AssertionError, "stale"):
            smoke.wait_hub_frame(lambda _: True, "frame")
        self.assertEqual(smoke.read_hub_frame.call_count, 1)

    def controller(self, input_positions, stopped_positions):
        smoke = self.harness.Smoke()
        smoke.device = Mock()
        smoke.device.app_current.return_value = {"package": self.harness.PACKAGE}
        smoke.wait_label = Mock(return_value=((16, 25, 146, 155), None))
        state = self.proof()["current"]
        pulse_inputs, pulse_stops = iter(input_positions), iter(stopped_positions)
        events, pointer = [], {"held": False, "xy": (81, 90)}
        def down(x, y):
            self.assertFalse(pointer["held"], "new pulse before physical release")
            pointer.update(held=True, xy=(x, y))
            events.append(("down", x, y))
        def up(x, y):
            pointer["held"] = False
            events.append(("up", x, y))
        smoke.device.touch.down.side_effect = down
        smoke.device.touch.up.side_effect = up
        def wait(predicate, description, timeout=20, expected_session=None):
            nonlocal state
            self.assertEqual(expected_session, "hub-abc-123")
            if description == "physical joystick pulse":
                self.assertTrue(pointer["held"])
                x, n = next(pulse_inputs)
                command = [(pointer["xy"][0] - 81) / 48, -(pointer["xy"][1] - 90) / 48]
                state = {**state, "position": [x, n, 0], "input": command,
                         "velocity": command, "renderedFrames": state["renderedFrames"] + 1,
                         "distance": state["distance"] + abs(x - state["position"][0]) + abs(n - state["position"][1])}
            elif description == "joystick release and braking":
                self.assertFalse(pointer["held"], "observation began before physical release")
                x, n = next(pulse_stops)
                state = {**state, "position": [x, n, 0], "input": [0, 0],
                         "velocity": [0, 0], "renderedFrames": state["renderedFrames"] + 1,
                         "distance": state["distance"] + abs(x - state["position"][0]) + abs(n - state["position"][1])}
            else:
                self.assertFalse(pointer["held"], "correction used a held stick")
            self.assertTrue(predicate(state), description)
            return state
        smoke.wait_hub_frame = Mock(side_effect=wait)
        smoke.hub_test_events = events
        return smoke

    def test_hub_controller_uses_physical_offset_and_new_stop_before_correction(self):
        # The first pulse approaches then overshoots. A second physical pulse
        # must point back only after observing the previous pulse at rest.
        smoke = self.controller([(9.5, -9), (10.6, -9)], [(12, -9), (10.5, -9)])
        with patch.object(self.harness.time, "sleep"):
            result = smoke.walk_hub([10, -9], "hub-abc-123")
        self.assertEqual(result["position"], [10.5, -9, 0])
        self.assertEqual([event[0] for event in smoke.hub_test_events], ["down", "up", "down", "up"])
        self.assertGreater(smoke.hub_test_events[0][1], 81)
        self.assertLess(smoke.hub_test_events[2][1], 81)
        smoke.device.touch.move.assert_not_called()
        self.assertEqual(len(smoke.report["hub_pulses"]), 2)
        for pulse in smoke.report["hub_pulses"]:
            self.assertGreaterEqual(pulse["planned_hold_ms"], 120)
            self.assertLessEqual(pulse["planned_hold_ms"], 600)
            self.assertGreater(pulse["stopped"]["renderedFrames"], pulse["input"]["renderedFrames"])
            self.assertEqual(pulse["stopped"]["input"], [0, 0])
        self.assertEqual(len(smoke.report["hub_waypoints"]), 1)

    def test_hub_controller_releases_even_when_down_rpc_or_observation_fails(self):
        for failure in ("down", "frame"):
            with self.subTest(failure=failure):
                smoke = self.controller([], [])
                if failure == "down":
                    smoke.device.touch.down.side_effect = RuntimeError("down delivery failed")
                else:
                    original = smoke.wait_hub_frame.side_effect
                    def wait(predicate, description, timeout=20, expected_session=None):
                        if description == "physical joystick pulse":
                            raise AssertionError("Hub frame is stale")
                        return original(predicate, description, timeout, expected_session)
                    smoke.wait_hub_frame.side_effect = wait
                with self.assertRaisesRegex((AssertionError, RuntimeError), "failed|stale"):
                    smoke.walk_hub([10, -9], "hub-abc-123")
                smoke.device.touch.up.assert_called_once()
                self.assertNotIn("hub_waypoints", smoke.report)

    def test_hub_controller_rejects_background_before_any_input(self):
        smoke = self.controller([], [])
        smoke.device.app_current.return_value = {"package": "com.android.launcher"}
        with self.assertRaisesRegex(AssertionError, "foreground"):
            smoke.walk_hub([10, -9], "hub-abc-123")
        smoke.device.touch.down.assert_not_called()
        smoke.device.touch.up.assert_not_called()

    def test_hub_controller_cannot_claim_motion_from_a_stationary_target(self):
        smoke = self.controller([], [])
        with self.assertRaisesRegex(AssertionError, "physical movement"):
            smoke.walk_hub([0, -9], "hub-abc-123")
        smoke.device.touch.down.assert_not_called()
        self.assertNotIn("hub_waypoints", smoke.report)

    def hub_tree_fixture(self, loading=False, controls=True):
        import xml.etree.ElementTree as ET
        # Run 47984220986 captured these loading strings in hub-01-entered.png.
        # Its XML was queried later and already exposed these ready controls;
        # include both to reproduce a rendered scene still covered by the UI.
        xml = '<hierarchy>'
        if loading:
            xml += ('<node text="Entering the Burrow" bounds="[118,415][362,440]" enabled="true"/>'
                    '<node text="Preparing the measured settlement, textures and character rig." bounds="[52,457][428,494]" enabled="true"/>'
                    '<node text="Return to Expedition" bounds="[162,510][318,554]" enabled="true" clickable="true"/>')
        if controls:
            xml += ('<node text="360 degree movement joystick" bounds="[16,757][146,887]" enabled="true"/>'
                    '<node text="LEAVE HUB" bounds="[334,841][466,887]" enabled="true" clickable="true"/>')
        xml += '</hierarchy>'
        nodes = list(ET.fromstring(xml).iter("node"))
        return xml, nodes, [node.get(key, "") for node in nodes for key in ("text", "content-desc")]

    def visible_hub_smoke(self):
        smoke = self.harness.Smoke()
        smoke.clock_calibration = {"android_ms": 100000, "host_mid_s": 10, "rtt_ms": 2}
        smoke.read_hub_frame = Mock(return_value=self.proof()["current"])
        smoke.capture = Mock(return_value=object())
        smoke.rendered = Mock()
        return smoke

    def test_hub_image_waits_for_overlay_dismissal_and_draw_after_ui_query(self):
        smoke = self.visible_hub_smoke()
        smoke.tree = Mock(side_effect=[self.hub_tree_fixture(loading=True), self.hub_tree_fixture()])
        def wait(predicate, description, timeout=20, expected_session=None):
            self.assertEqual(smoke.tree.call_count, 2)
            self.assertEqual(expected_session, "hub-abc-123")
            smoke.capture.assert_not_called()
            # A fresh newer frame from before the UI query cannot prove that
            # the loader had left the image. Clock uncertainty is included.
            proof = self.proof(renderedFrames=3)
            smoke.last_hub_observation = {"proof": proof}
            self.assertFalse(predicate(proof["current"]))
            proof = self.proof(renderedFrames=4)
            proof["observedAt"] = proof["rendered"]["at"] = 100002
            smoke.last_hub_observation = {"proof": proof}
            self.assertTrue(predicate(proof["current"]))
            return proof["current"]
        smoke.wait_hub_frame = Mock(side_effect=wait)
        with patch.object(self.harness.time, "monotonic", return_value=10), \
                patch.object(self.harness.time, "sleep"):
            result = smoke.capture_visible_hub("hub-01-entered", "hub-abc-123")
        self.assertEqual(result["renderedFrames"], 4)
        self.assertEqual(smoke.tree.call_count, 2)
        smoke.capture.assert_called_once_with("hub-01-entered")
        smoke.rendered.assert_called_once()
        self.assertEqual(smoke.report["hub_visible_frames"]["hub-01-entered"]["not_before_android_ms"], 100001)

    def test_nonblank_loading_overlay_never_reaches_image_acceptance(self):
        # Actual failing screenshot metrics were stddev49.416/colors184,
        # comfortably above the generic nonblank thresholds of4/colors18.
        for fixture in (self.hub_tree_fixture(loading=True), self.hub_tree_fixture(controls=False)):
            with self.subTest(labels=fixture[2]):
                smoke = self.visible_hub_smoke()
                smoke.tree = Mock(return_value=fixture)
                smoke.wait_hub_frame = Mock()
                with patch.object(self.harness.time, "monotonic", side_effect=[0, 1, 91]), \
                        patch.object(self.harness.time, "sleep"):
                    with self.assertRaisesRegex(AssertionError, "loading overlay"):
                        smoke.capture_visible_hub("hub-01-entered", "hub-abc-123")
                smoke.capture.assert_not_called()
                smoke.rendered.assert_not_called()
                smoke.wait_hub_frame.assert_not_called()

    def test_hub_image_does_not_retry_or_capture_after_stale_proof(self):
        smoke = self.visible_hub_smoke()
        smoke.read_hub_frame.side_effect = AssertionError("Hub frame is stale (>2 seconds)")
        smoke.tree = Mock(return_value=self.hub_tree_fixture())
        with self.assertRaisesRegex(AssertionError, "stale"):
            smoke.capture_visible_hub("hub-01-entered", "hub-abc-123")
        self.assertEqual(smoke.read_hub_frame.call_count, 1)
        smoke.capture.assert_not_called()
        smoke.rendered.assert_not_called()

    def prelude(self, same_pid=False, **restored_updates):
        smoke = self.harness.Smoke()
        initial = self.proof()["current"]
        market = self.proof(position=[10, 0, 0], distance=19)["current"]
        accepted = self.proof(position=[10, 0, 0], distance=19, stage=1)["current"]
        restored = self.proof(position=[10, 0, 0], stage=1, sessionId="hub-new-456")["current"]
        restored.update(restored_updates)
        frames = iter([initial, accepted, restored])
        def wait(predicate, description, timeout=20, expected_session=None):
            frame = next(frames)
            self.assertTrue(predicate(frame), description)
            if expected_session:
                self.assertEqual(frame["sessionId"], expected_session)
            return frame
        smoke.wait_hub_frame = wait
        smoke.walk_hub = Mock(side_effect=[market, market])
        smoke.tap = Mock()
        smoke.wait_label = Mock()
        smoke.capture = Mock(return_value=object())
        smoke.rendered = Mock()
        smoke.capture_visible_hub = Mock()
        smoke.tree = Mock(return_value=("", [], ["SUPPLY RUN: Take the repair requisition to the workshop."]))
        smoke.mark = Mock()
        smoke.current_pids = {"123"}
        def launch(cold=False):
            self.assertTrue(cold)
            smoke.current_pids = {"123" if same_pid else "456"}
        smoke.launch = Mock(side_effect=launch)
        return smoke

    def test_hub_prelude_requires_real_walk_acceptance_and_cold_reentry(self):
        smoke = self.prelude()
        smoke.hub_prelude()
        self.assertEqual(smoke.walk_hub.call_args_list[0].args, ([10, -9], "hub-abc-123"))
        self.assertEqual(smoke.walk_hub.call_args_list[1].args, ([10, 0], "hub-abc-123"))
        self.assertEqual([call.args[0] for call in smoke.tap.call_args_list],
                         ["Enter the 3D Burrow", "Interact with Sunwell Market", "LEAVE HUB",
                          "Enter the 3D Burrow", "LEAVE HUB"])
        smoke.launch.assert_called_once_with(cold=True)
        self.assertEqual([call.args for call in smoke.capture_visible_hub.call_args_list],
                         [("hub-01-entered", "hub-abc-123"), ("hub-03-cold-restored", "hub-new-456")])
        self.assertEqual(smoke.report["hub_reentry"]["restored"]["stage"], 1)
        self.assertIn("not full delivery", smoke.report["hub_scope"])

    def test_hub_prelude_rejects_old_pid_session_and_changed_persistence(self):
        for options, message in [
                ({"same_pid": True}, "new application PID"),
                ({"sessionId": "hub-abc-123"}, "old scene session"),
                ({"stage": 0}, "quest/position"),
                ({"position": [10.36, 0, 0]}, "quest/position")]:
            with self.subTest(options=options):
                smoke = self.prelude(**options)
                with self.assertRaisesRegex(AssertionError, message):
                    smoke.hub_prelude()
                smoke.mark.assert_not_called()


class NavigationTapTransportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "navigation_tap_harness", Path(__file__).with_name("android-expedition-smoke.py"))
        cls.harness = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.harness)

    def smoke(self):
        smoke = self.harness.Smoke()
        smoke.device = Mock()
        smoke.adb = Mock(return_value="")
        smoke.wait_label = Mock(return_value=((334, 841, 466, 887), None))
        return smoke

    def test_hub_exit_injects_one_bounded_os_tap_at_observed_bounds(self):
        smoke = self.smoke()
        smoke.tap("LEAVE HUB")
        smoke.wait_label.assert_called_once_with("LEAVE HUB", 20, clickable=True)
        record = smoke.report["navigation_inputs"][0]
        smoke.adb.assert_called_once_with("shell", "input", "touchscreen", "tap", "400", "864",
                                          timeout=10, result_record=record)
        smoke.device.click.assert_not_called()
        self.assertEqual(smoke.report["navigation_inputs"][0]["point"], [400, 864])
        self.assertEqual(smoke.report["automation_calls"][0]["name"], "adb-tap:LEAVE HUB")

    def test_hub_exit_injection_failure_propagates_without_retry_or_fallback(self):
        smoke = self.smoke()
        smoke.adb.side_effect = AssertionError("input failed")
        with self.assertRaisesRegex(AssertionError, "input failed"):
            smoke.tap("LEAVE HUB")
        self.assertEqual(smoke.adb.call_count, 1)
        smoke.device.click.assert_not_called()

    def test_hub_exit_requires_observed_bounds_before_any_input(self):
        smoke = self.smoke()
        smoke.wait_label.side_effect = AssertionError("visible enabled label missing")
        with self.assertRaisesRegex(AssertionError, "visible enabled label missing"):
            smoke.tap("LEAVE HUB")
        smoke.adb.assert_not_called()
        smoke.device.click.assert_not_called()

    def entry_smoke(self):
        smoke = self.smoke()
        smoke.serial = "emulator-5554"
        smoke.adb = self.harness.Smoke.adb.__get__(smoke)
        # Actual CI244 observed entry bounds, distinct from the hub-exit bounds.
        smoke.wait_label.return_value = ((22, 589, 458, 634), None)
        return smoke

    def test_hub_entry_issues_one_os_touch_at_current_observed_bounds_and_records_exit(self):
        smoke = self.entry_smoke()
        smoke.control_bounds = {"Enter the 3D Burrow": (1, 2, 3, 4)}
        completed = self.harness.subprocess.CompletedProcess([], 0, "", "")
        with patch.dict(self.harness.os.environ, {"ADB": "adb-test"}), \
                patch.object(self.harness.subprocess, "run", return_value=completed) as process:
            smoke.tap("Enter the 3D Burrow", timeout=90)
        smoke.wait_label.assert_called_once_with("Enter the 3D Burrow", 90, clickable=True)
        process.assert_called_once_with(
            ["adb-test", "-s", "emulator-5554", "shell", "input", "touchscreen", "tap", "240", "611"],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=10)
        smoke.device.click.assert_not_called()
        smoke.device.jsonrpc.click.assert_not_called()
        self.assertEqual(len(smoke.report["navigation_inputs"]), 1)
        record = smoke.report["navigation_inputs"][0]
        self.assertEqual(record["bounds"], [22, 589, 458, 634])
        self.assertEqual(record["point"], [240, 611])
        self.assertEqual(record["command"], ["shell", "input", "touchscreen", "tap", "240", "611"])
        self.assertEqual((record["attempt"], record["exit_code"], record["outcome"]), (1, 0, "completed"))
        self.assertGreaterEqual(record["started_s"], 0)
        self.assertGreaterEqual(record["finished_s"], record["started_s"])
        self.assertIn("not proof", record["interpretation"])
        self.assertEqual(smoke.report["steps"], [])

    def test_hub_entry_records_nonzero_process_exit_and_fails_without_replay(self):
        smoke = self.entry_smoke()
        completed = self.harness.subprocess.CompletedProcess([], 19, "", "input rejected")
        with patch.object(self.harness.subprocess, "run", return_value=completed) as process:
            with self.assertRaisesRegex(AssertionError, "input rejected"):
                smoke.tap("Enter the 3D Burrow", timeout=90)
        self.assertEqual(process.call_count, 1)
        smoke.device.click.assert_not_called()
        record = smoke.report["navigation_inputs"][0]
        self.assertEqual((record["exit_code"], record["outcome"], record["error_type"]),
                         (19, "failed", "AssertionError"))
        self.assertGreaterEqual(record["finished_s"], record["started_s"])

    def test_hub_entry_timeout_retains_unknown_exit_and_never_retries_or_falls_back(self):
        smoke = self.entry_smoke()
        timeout = self.harness.subprocess.TimeoutExpired("adb", 10)
        with patch.object(self.harness.subprocess, "run", side_effect=timeout) as process:
            with self.assertRaises(self.harness.subprocess.TimeoutExpired):
                smoke.tap("Enter the 3D Burrow", timeout=90)
        self.assertEqual(process.call_count, 1)
        smoke.device.click.assert_not_called()
        smoke.device.jsonrpc.click.assert_not_called()
        record = smoke.report["navigation_inputs"][0]
        self.assertEqual((record["exit_code"], record["outcome"], record["error_type"]),
                         (None, "failed", "TimeoutExpired"))
        self.assertGreaterEqual(record["finished_s"], record["started_s"])

    def test_hub_entry_requires_new_visible_enabled_bounds_before_any_os_input(self):
        smoke = self.entry_smoke()
        smoke.wait_label.side_effect = AssertionError("visible enabled label missing")
        with patch.object(self.harness.subprocess, "run") as process:
            with self.assertRaisesRegex(AssertionError, "visible enabled label missing"):
                smoke.tap("Enter the 3D Burrow", timeout=90)
        process.assert_not_called()
        smoke.device.click.assert_not_called()
        self.assertNotIn("navigation_inputs", smoke.report)

    def test_successful_entry_command_cannot_replace_the_original_activation_deadline(self):
        smoke = self.entry_smoke()
        smoke.wait_label.side_effect = [((22, 589, 458, 634), None),
                                       AssertionError("joystick did not appear")]
        smoke.wait_hub_frame = Mock()
        completed = self.harness.subprocess.CompletedProcess([], 0, "", "")
        with patch.object(self.harness.subprocess, "run", return_value=completed) as process:
            with self.assertRaisesRegex(AssertionError, "joystick did not appear"):
                smoke.hub_prelude()
        self.assertEqual(process.call_count, 1)
        self.assertEqual(smoke.wait_label.call_args_list[0].args, ("Enter the 3D Burrow", 90))
        self.assertEqual(smoke.wait_label.call_args_list[1].args, ("360 degree movement joystick",))
        self.assertEqual(smoke.wait_label.call_args_list[1].kwargs, {"timeout": 90})
        smoke.wait_hub_frame.assert_not_called()
        smoke.device.click.assert_not_called()
        self.assertEqual(smoke.report["steps"], [])
        self.assertEqual(smoke.report["navigation_inputs"][0]["exit_code"], 0)

    def test_other_menu_labels_retain_the_existing_transport(self):
        smoke = self.smoke()
        smoke.tap("Start expedition")
        smoke.device.click.assert_called_once_with(400, 864)
        smoke.adb.assert_not_called()

    def gameplay_smoke(self, label):
        smoke = self.smoke()
        smoke.serial = "emulator-5554"
        smoke.adb = self.harness.Smoke.adb.__get__(smoke)
        smoke.hud = Mock()
        smoke.tree = Mock()
        smoke.last_observation = {"phase": "running", "run_id": "current-run",
                                  "hud": {"distance_m": 374, "lane": 0, "action": "running",
                                          "route": "deep", "score": 3100}}
        smoke.control_bounds = {label: (10, 20, 30, 40)}
        smoke.control_run_id = "current-run"
        return smoke

    def test_running_controls_retain_observation_guard_and_use_one_os_tap(self):
        for label in ("LEFT", "RIGHT", "JUMP", "BURROW", "Pause expedition"):
            with self.subTest(label=label):
                smoke = self.gameplay_smoke(label)
                guard = smoke.require_running_observation
                completed = self.harness.subprocess.CompletedProcess([], 0, "", "")
                with patch.object(smoke, "require_running_observation", wraps=guard) as observed, \
                        patch.dict(self.harness.os.environ, {"ADB": "adb-test"}), \
                        patch.object(self.harness.subprocess, "run", return_value=completed) as process:
                    smoke.tap(label)
                observed.assert_called_once_with(smoke.last_observation, "Cached-control input")
                smoke.hud.assert_called_once_with()
                process.assert_called_once_with(
                    ["adb-test", "-s", "emulator-5554", "shell", "input", "touchscreen", "tap", "20", "30"],
                    capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=2)
                record, = smoke.report["gameplay_inputs"]
                self.assertEqual((record["label"], record["run_id"], record["bounds"], record["point"],
                                  record["attempt"], record["exit_code"], record["outcome"]),
                                 (label, "current-run", [10, 20, 30, 40], [20, 30], 1, 0, "completed"))
                self.assertEqual(record["before"], smoke.last_observation)
                self.assertEqual(smoke.report["automation_calls"][0]["name"], "click:" + label)
                self.assertNotIn("visible_road_responses", smoke.report)
                smoke.device.click.assert_not_called()
                smoke.tree.assert_not_called()
                smoke.wait_label.assert_not_called()

    def test_running_tap_failure_is_recorded_without_retry_or_fallback(self):
        failures = [(self.harness.subprocess.CompletedProcess([], 19, "", "input rejected"), None, 19, AssertionError),
                    (None, self.harness.subprocess.TimeoutExpired("adb", 2), None, self.harness.subprocess.TimeoutExpired)]
        for result, error, exit_code, error_type in failures:
            with self.subTest(error_type=error_type):
                smoke = self.gameplay_smoke("JUMP")
                with patch.object(self.harness.subprocess, "run", return_value=result, side_effect=error) as process:
                    with self.assertRaises(error_type):
                        smoke.tap("JUMP")
                self.assertEqual(process.call_count, 1)
                record, = smoke.report["gameplay_inputs"]
                self.assertEqual((record["attempt"], record["exit_code"], record["outcome"], record["error_type"]),
                                 (1, exit_code, "failed", error_type.__name__))
                self.assertEqual(smoke.report["automation_calls"][0]["name"], "click:JUMP")
                self.assertNotIn("visible_road_responses", smoke.report)
                smoke.device.click.assert_not_called()
                smoke.wait_label.assert_not_called()

    def test_running_tap_rejects_missing_control_or_nonrunning_frame_before_input(self):
        for invalid in ("missing-control", "paused", "incomplete-hud"):
            with self.subTest(invalid=invalid):
                smoke = self.gameplay_smoke("JUMP")
                if invalid == "missing-control":
                    smoke.control_bounds = {"BURROW": (10, 20, 30, 40)}
                elif invalid == "paused":
                    smoke.last_observation["phase"] = "paused"
                else:
                    del smoke.last_observation["hud"]["score"]
                with patch.object(self.harness.subprocess, "run") as process:
                    with self.assertRaises(AssertionError):
                        smoke.tap("JUMP")
                process.assert_not_called()
                smoke.device.click.assert_not_called()
                smoke.wait_label.assert_not_called()
                self.assertNotIn("gameplay_inputs", smoke.report)

    def test_running_tap_refreshes_old_run_bounds_and_rechecks_live_phase(self):
        for refreshed_phase in ("running", "paused"):
            with self.subTest(refreshed_phase=refreshed_phase):
                smoke = self.gameplay_smoke("JUMP")
                smoke.control_run_id = "old-run"
                def refresh():
                    smoke.control_bounds = {"JUMP": (100, 200, 160, 260)}
                    smoke.last_observation["phase"] = refreshed_phase
                smoke.tree.side_effect = refresh
                completed = self.harness.subprocess.CompletedProcess([], 0, "", "")
                with patch.dict(self.harness.os.environ, {"ADB": "adb-test"}), \
                        patch.object(self.harness.subprocess, "run", return_value=completed) as process:
                    if refreshed_phase == "running":
                        smoke.tap("JUMP")
                        process.assert_called_once_with(
                            ["adb-test", "-s", "emulator-5554", "shell", "input", "touchscreen", "tap", "130", "230"],
                            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=2)
                        self.assertEqual(smoke.report["gameplay_inputs"][0]["run_id"], "current-run")
                    else:
                        with self.assertRaisesRegex(AssertionError, "Control layout refresh"):
                            smoke.tap("JUMP")
                        process.assert_not_called()
                        self.assertNotIn("gameplay_inputs", smoke.report)
                smoke.tree.assert_called_once_with()
                self.assertEqual(smoke.hud.call_count, 2)
                smoke.device.click.assert_not_called()
                smoke.wait_label.assert_not_called()

    def legacy_function(self, name):
        # Exercise the real function without starting a device during import.
        import ast
        import json
        import re
        tree = ast.parse(Path(__file__).with_name("android-preview-smoke.py").read_text())
        function = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name)
        node = {"bounds": "[415,63][462,110]"}
        namespace = {"json": json, "re": re, "print": Mock(), "wait_for": Mock(return_value=node),
                     "click_node": Mock(), "adb": Mock(), "subprocess": Mock()}
        exec(compile(ast.Module(body=[function], type_ignores=[]), "android-preview-smoke.py", "exec"), namespace)
        return namespace

    def test_classic_entry_uses_one_bounded_os_tap_at_observed_bounds(self):
        ns = self.legacy_function("tap")
        ns["tap"]("Classic games")
        ns["wait_for"].assert_called_once_with("Classic games")
        ns["adb"].assert_called_once_with("shell", "input", "touchscreen", "tap", "438", "86", timeout=10)
        ns["click_node"].assert_not_called()

    def test_classic_entry_failure_has_no_retry_or_fallback(self):
        ns = self.legacy_function("tap")
        ns["adb"].side_effect = AssertionError("input failed")
        with self.assertRaisesRegex(AssertionError, "input failed"):
            ns["tap"]("Classic games")
        self.assertEqual(ns["adb"].call_count, 1)
        ns["click_node"].assert_not_called()

    def test_classic_entry_rejects_invalid_bounds_before_input(self):
        for bounds in ("", "[0,0][0,10]", "[-4,10][20,40]"):
            ns = self.legacy_function("tap")
            ns["wait_for"].return_value = {"bounds": bounds}
            with self.subTest(bounds=bounds), self.assertRaisesRegex(AssertionError, "not visible"):
                ns["tap"]("Classic games")
            ns["adb"].assert_not_called()
            ns["click_node"].assert_not_called()

    def test_other_legacy_actions_retain_the_existing_transport(self):
        ns = self.legacy_function("tap")
        ns["tap"]("Keep digging")
        ns["click_node"].assert_called_once_with(ns["wait_for"].return_value)
        ns["adb"].assert_not_called()

    def test_legacy_adb_preserves_default_and_accepts_bounded_menu_timeout(self):
        ns = self.legacy_function("adb")
        ns["adb"]("devices")
        ns["subprocess"].check_output.assert_called_once_with(["adb", "devices"], timeout=30)
        ns["subprocess"].reset_mock()
        ns["adb"]("shell", "input", "touchscreen", "tap", "438", "86", timeout=10)
        ns["subprocess"].check_output.assert_called_once_with(
            ["adb", "shell", "input", "touchscreen", "tap", "438", "86"], timeout=10)


class LifecycleCheckpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "expedition_lifecycle_harness", Path(__file__).with_name("android-expedition-smoke.py"))
        cls.harness = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.harness)

    def frame(self, *, hint="BROKEN TRAIL · JUMP · 13m", action="running",
              phase="running", run_id="deep-run", route="deep", distance=368):
        return {"phase": phase, "run_id": run_id, "hint": hint,
                "hud": {"distance_m": distance, "lane": 0, "action": action, "route": route, "score": 2350}}

    def smoke(self, frames):
        smoke = self.harness.Smoke()
        iterator = iter(frames)
        def hud():
            value = next(iterator)
            if isinstance(value, Exception):
                raise value
            smoke.last_observation = value
            return value["hud"]
        smoke.hud = hud
        smoke.respond_to_visible_road_cue = Mock()
        smoke.tree = Mock()
        smoke.tap = Mock()
        return smoke

    def test_handoff_keeps_playing_visible_hazards_until_running_and_clear(self):
        frames = [self.frame(), self.frame(hint="BROKEN TRAIL · JUMP · 7m", distance=374),
                  self.frame(hint="LOOK FOR GLEAMS ABOVE THE TRAIL AND CLAW MARKS BELOW", action="jumping", distance=383),
                  self.frame(hint="LOOK FOR GLEAMS ABOVE THE TRAIL AND CLAW MARKS BELOW", distance=388)]
        smoke = self.smoke(frames)
        with patch.object(self.harness.time, "sleep"):
            smoke.prepare_lifecycle_checkpoint("deep-run")
        self.assertEqual(smoke.report["lifecycle_handoff"], frames[-1])
        self.assertEqual([call.args[0] for call in smoke.respond_to_visible_road_cue.call_args_list], frames[:-1])
        smoke.tree.assert_not_called()
        smoke.tap.assert_not_called()

    def test_lost_paused_changed_identity_or_changed_route_cannot_handoff(self):
        for frame in (self.frame(phase="lost"), self.frame(phase="paused"),
                      self.frame(run_id="another-run"), self.frame(route="ridge")):
            with self.subTest(frame=frame):
                smoke = self.smoke([frame])
                with self.assertRaises(AssertionError):
                    smoke.prepare_lifecycle_checkpoint("deep-run")
                smoke.respond_to_visible_road_cue.assert_not_called()
                self.assertNotIn("lifecycle_handoff", smoke.report)

    def test_stale_proof_and_unconfirmed_jump_fail_without_retry(self):
        smoke = self.smoke([AssertionError("Foreground frame heartbeat is stale (>2 seconds)")])
        with self.assertRaisesRegex(AssertionError, "heartbeat is stale"):
            smoke.prepare_lifecycle_checkpoint("deep-run")
        smoke.respond_to_visible_road_cue.assert_not_called()
        smoke = self.smoke([self.frame()])
        smoke.respond_to_visible_road_cue.side_effect = AssertionError("No genuine jump event")
        with self.assertRaisesRegex(AssertionError, "genuine jump"):
            smoke.prepare_lifecycle_checkpoint("deep-run")
        self.assertEqual(smoke.respond_to_visible_road_cue.call_count, 1)
        self.assertNotIn("lifecycle_handoff", smoke.report)

    def test_handoff_has_an_eight_second_bound_without_relaxing_observations(self):
        smoke = self.smoke([self.frame()])
        with patch.object(self.harness.time, "monotonic", side_effect=[0, 0, 8.001]), \
                patch.object(self.harness.time, "sleep"):
            with self.assertRaisesRegex(AssertionError, "within 8 seconds"):
                smoke.prepare_lifecycle_checkpoint("deep-run")
        self.assertNotIn("lifecycle_handoff", smoke.report)

    def test_reference_requires_explicit_progress_proof_before_decode(self):
        smoke = self.smoke([self.frame(distance=353)])
        smoke.prepare_lifecycle_checkpoint = Mock()
        for evidence in ({}, {"phase_and_progress_passed": False}, {"phase_and_progress_passed": "yes"}):
            with self.subTest(evidence=evidence), patch.dict(sys.modules, {"PIL": None}):
                with self.assertRaisesRegex(AssertionError, "verified running capture"):
                    smoke.complete_deep_reference([b"unused"], evidence)
        smoke.prepare_lifecycle_checkpoint.assert_not_called()

    def test_lifecycle_checkpoint_cannot_bypass_reference_capture_bounds(self):
        for invalid in (self.frame(distance=352), self.frame(distance=381), self.frame(route="ridge", distance=360)):
            smoke = self.smoke([self.frame(distance=353)])
            smoke.resume_observed_run = Mock(return_value=("prior-run", {}))
            smoke.wait_prior_run_result = Mock()
            smoke.capture = Mock()
            smoke.wait_hud = Mock(return_value={"distance_m": 2})
            smoke.enter_deep_route = Mock(return_value={"route": "deep"})
            smoke.capture_running_window = Mock(return_value=[object()])
            smoke.prepare_lifecycle_checkpoint = Mock()
            smoke.report["motion_windows"] = {"deep-reference": {"before": self.frame(distance=353), "after": invalid, "phase_and_progress_passed": True}}
            with self.subTest(invalid=invalid), self.assertRaisesRegex(AssertionError, "Deep screenshot not near"):
                smoke.deep_reference_run()
            smoke.prepare_lifecycle_checkpoint.assert_not_called()


# Extract the real Classic observer without importing its device-driving module.
import ast
import json
import re
import tempfile
from types import SimpleNamespace
import xml.etree.ElementTree as ET

_CLASSIC_SCRIPTS = Path(__file__).parent
_CLASSIC_PACKAGE = 'com.madgercoin.preview'


def _classic_function_node(path, name):
    return next(node for node in ast.parse(path.read_text()).body
                if isinstance(node, ast.FunctionDef) and node.name == name)


def _classic_tree(*, paused=False, include_pause=True):
    root = ET.Element('hierarchy')
    labels = [('android.widget.TextView', '56s' if paused else '50s', '')]
    if paused:
        labels.extend([('android.widget.Button', '', 'Resume run'),
                       ('android.widget.Button', '', 'Back to the run')])
    elif include_pause:
        labels.append(('android.widget.Button', '', 'Pause run'))
    for cls, text, label in labels:
        ET.SubElement(root, 'node', {'class': cls, 'text': text, 'content-desc': label,
            'package': _CLASSIC_PACKAGE, 'enabled': 'true', 'visible-to-user': 'true',
            'bounds': '[10,10][30,30]'})
    return root


class ClassicObservationPhaseTests(unittest.TestCase):
    def run_observation(self, rpc_delay=.3, parse_delay=.01, kill_delay=.1,
                        rpc_error=None, include_pause=True):
        clock = [100.0]
        public_calls = []
        adb_calls = []
        def now():
            return clock[0]
        def configure():
            clock[0] += .02
            return {'waitForIdleTimeout': 0, 'waitForSelectorTimeout': 0}
        def dump_hierarchy(**kwargs):
            public_calls.append(kwargs)
            clock[0] += rpc_delay
            if rpc_error:
                raise rpc_error
            return ET.tostring(_classic_tree(include_pause=include_pause), encoding='unicode')
        def parse(xml):
            clock[0] += parse_delay
            return ET.fromstring(xml)
        def adb(*args):
            adb_calls.append(args)
            if args == ('exec-out', 'screencap', '-p'):
                clock[0] += .1
                return b'\x89PNG\r\n\x1a\nsynthetic-test-only'
            self.assertEqual(args, ('shell', 'am', 'force-stop', _CLASSIC_PACKAGE))
            clock[0] += kill_delay
            return b''
        with tempfile.TemporaryDirectory(prefix='classic-observation-unit-') as temporary:
            namespace = {'time': SimpleNamespace(monotonic=now), 'json': json, 're': re,
                'ET': SimpleNamespace(fromstring=parse), 'PACKAGE': _CLASSIC_PACKAGE,
                'OUT': Path(temporary), 'last_root': _classic_tree(paused=True), 'adb': adb,
                'device': SimpleNamespace(dump_hierarchy=dump_hierarchy,
                    jsonrpc=SimpleNamespace(getConfigurator=configure))}
            original_sampler = _classic_function_node(_CLASSIC_SCRIPTS / 'android_foreground_observation.py', 'sample_live_snapshot')
            production_observer = _classic_function_node(_CLASSIC_SCRIPTS / 'android-preview-smoke.py', 'kill_observed_foreground_run')
            module = ast.Module(body=[original_sampler, production_observer], type_ignores=[])
            exec(compile(module, '<actual sampler plus production observer>', 'exec'), namespace)
            error = None
            try:
                result = namespace['kill_observed_foreground_run']()
            except Exception as exc:
                error = exc
                result = None
            evidence = json.loads((Path(temporary) / 'foreground-kill-observation.json').read_text())
        return result, error, evidence, public_calls, adb_calls

    def test_original_public_call_and_full_freshness_window_remain(self):
        result, error, evidence, calls, adb = self.run_observation()
        self.assertIsNone(error)
        self.assertEqual(result[0], 50)
        self.assertAlmostEqual(result[1], .41)
        self.assertEqual(calls, [{'compressed': False, 'max_depth': 1, 'root_in_active': True}])
        phases = evidence['inner_phases']
        self.assertEqual([p['phase'] for p in phases],
            ['public_hierarchy_call', 'xml_parse', 'hud_semantic_validation'])
        self.assertAlmostEqual(phases[0]['finished'] - phases[0]['started'], .3)
        self.assertAlmostEqual(phases[1]['finished'] - phases[1]['started'], .01)
        self.assertEqual(evidence['started'], phases[0]['started'])
        self.assertEqual(evidence['max_age_seconds'], 2.0)
        self.assertEqual(len(adb), 2)

    def test_retained_5757ms_query_still_fails_before_force_stop(self):
        _, error, evidence, calls, adb = self.run_observation(rpc_delay=5.756985913)
        self.assertIn('became stale during snapshot', str(error))
        self.assertNotIn('force_stop_requested', evidence)
        self.assertAlmostEqual(evidence['inner_phases'][0]['finished'] - evidence['inner_phases'][0]['started'], 5.756985913)
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(adb), 1)

    def test_slow_local_parse_cannot_receive_a_fresh_clock_reset(self):
        _, error, evidence, calls, adb = self.run_observation(rpc_delay=.1, parse_delay=2.01)
        self.assertIn('became stale during snapshot', str(error))
        self.assertAlmostEqual(evidence['inner_phases'][1]['finished'] - evidence['inner_phases'][1]['started'], 2.01)
        self.assertNotIn('force_stop_requested', evidence)
        self.assertEqual(len(calls), 1)

    def test_rpc_exception_keeps_same_failure_without_an_added_retry(self):
        _, error, evidence, calls, adb = self.run_observation(rpc_error=RuntimeError('synthetic RPC failure'))
        self.assertIn('synthetic RPC failure', str(error))
        self.assertEqual(evidence['inner_phases'][0]['error_type'], 'RuntimeError')
        self.assertEqual(len(evidence['inner_phases']), 1)
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(adb), 1)

    def test_visible_control_validation_is_unchanged_and_timed(self):
        _, error, evidence, calls, adb = self.run_observation(include_pause=False)
        self.assertIn('Live Pause control missing', str(error))
        self.assertEqual(evidence['inner_phases'][2]['phase'], 'hud_semantic_validation')
        self.assertEqual(evidence['inner_phases'][2]['error_type'], 'AssertionError')
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(adb), 1)

    def test_late_force_stop_still_fails_the_original_total_deadline(self):
        _, error, evidence, calls, adb = self.run_observation(rpc_delay=.4, parse_delay=.1, kill_delay=1.6)
        self.assertIn('stale when process kill completed', str(error))
        self.assertAlmostEqual(evidence['observation_delay_seconds'], 2.1)
        self.assertEqual(evidence['max_age_seconds'], 2.0)
        self.assertEqual(len(calls), 1)



if __name__ == "__main__":
    unittest.main()
