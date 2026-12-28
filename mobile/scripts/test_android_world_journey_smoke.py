"""Adversarial contracts for the supplemental real Android destination scope."""

import copy
from contextlib import contextmanager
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


def road_observation(phase="running", *, run_id="actual-way02", at=1000, distance=300.125):
    progress = {"distance": distance, "x": -2.15, "y": 0, "time": 28.125,
                "coins": 14, "gems": 2, "hp": 3, "lives": 0, "shields": 1, "keys": 0,
                "usedCount": 2, "used": [20003, 20010], "heroShards": {"snow": 1, "gorilla": 0, "bot": 0}}
    current = {"runId": run_id, "mode": phase, "distance_m": int(distance), "lane": -1,
               "action": "running", "route": "main", "score": 750, "jumpAt": 26,
               "hint": "HIGH ROUTE · FOLLOW THE OPEN LANE · GOLD GLINTS REWARD A JUMP",
               "transitBoard": dict(journey.WAY02_BOARD), "transitProgress": progress}
    value = {"observedAt": at, "rendered": {"at": at - 1, **copy.deepcopy(current)}, "current": current}
    hud = {key: current[key] for key in ("distance_m", "lane", "action", "route", "score")}
    return {"phase": phase, "run_id": run_id, "hud": hud, "proof": value,
            "hint": current["hint"], "age_upper_ms": 1}


class Way02NativeReadinessTests(unittest.TestCase):
    def fixture(self, labels=None):
        # This is the retained browser/UI transition, projected into the native
        # observer shape for a contract. It is not a claimed Android capture.
        race = json.loads(Path(__file__).with_name("fixtures").joinpath("way02-departure-ui-race.json").read_text())
        self.assertEqual(race["lastObservation"]["mode"], "countdown")
        self.assertEqual(race["lastObservation"]["draw"]["mode"], "running")
        with patch.dict(journey.os.environ, {"MADGER_ANDROID_WAY02": "1"}):
            smoke = journey.WorldJourneySmoke()
        clock, present, clicks = [0.0], [False], []
        samples = iter(labels if labels is not None else [race["visibleCountdownText"], None])
        run_id = race["lastObservation"]["runId"]
        epoch = race["lastObservation"]["documentAt"] + race["lastObservation"]["at"]
        smoke.current_pids = {"42"}
        smoke.report["journey_run_id"] = "earned-way01"
        smoke.android_upper = lambda: epoch + clock[0] * 1000 + 1
        smoke.device = Mock()
        smoke.device.window_size.return_value = (480, 960)
        smoke.device.app_current.return_value = {"package": native.PACKAGE}
        def hierarchy(**kwargs):
            self.assertEqual(kwargs, {"compressed": False})
            label = next(samples)
            clock[0] += .1
            present[0] = label is not None
            nodes = [f'<node text="{label}" class="android.widget.TextView" bounds="[40,250][440,290]" />'] if label else []
            for i, control in enumerate(("LEFT", "RIGHT", "JUMP", "BURROW", "Pause expedition")):
                nodes.append(f'<node text="{control}" class="android.widget.Button" enabled="true" visible-to-user="true" clickable="true" bounds="[{10+i*80},800][{80+i*80},880]" />')
            return '<hierarchy>' + ''.join(nodes) + '</hierarchy>'
        smoke.device.dump_hierarchy.side_effect = hierarchy
        # Running input now owns a single direct OS tap. This readiness
        # fixture must stop at that transport boundary, not invoke a real adb
        # executable during the pre-SDK, pre-emulator contract stage.
        smoke.device.click.side_effect = AssertionError("WAY-02 running input must use the single direct OS tap")
        def inject(*args, timeout=40, check=True, result_record=None):
            self.assertEqual(args, ("shell", "input", "touchscreen", "tap", "45", "840"))
            self.assertEqual(timeout, 2)
            self.assertTrue(check)
            self.assertEqual(result_record["before"]["hud"]["lane"], 0)
            self.assertEqual(result_record["outcome"], "invoking")
            clicks.append({"point": [45, 840], "banner_present": present[0]})
            result_record["exit_code"] = 0
            return ""
        smoke.adb = Mock(side_effect=inject)
        def hud():
            state = road_observation(run_id=run_id, distance=0, at=epoch + clock[0] * 1000)
            lane = -1 if clicks else 0
            for part in ("current", "rendered"):
                state["proof"][part].update(lane=lane, score=0, hint=race["lastObservation"]["hint"])
                state["proof"][part]["transitProgress"].update(x=0, time=0, coins=0, gems=0, shields=0,
                    usedCount=0, used=[], heroShards={"snow": 0, "gorilla": 0, "bot": 0})
            state["hud"].update(lane=lane, score=0)
            state["hint"] = race["lastObservation"]["hint"]
            smoke.last_observation = state
            return state["hud"]
        smoke.hud = hud
        smoke.wait_label = Mock()
        smoke.way02_running_image = Mock(side_effect=RuntimeError("fixture stop after verified steering"))
        smoke.launch, smoke.resume_observed_run = Mock(), Mock()
        return smoke, clock, clicks, run_id, epoch

    def test_actual_go_banner_running_draw_race_does_not_send_the_first_control_early(self):
        smoke, clock, clicks, _, _ = self.fixture()
        smoke.wait_hud = Mock(wraps=smoke.wait_hud)
        with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]), \
                patch.object(journey.time, "sleep", side_effect=lambda duration: clock.__setitem__(0, clock[0] + duration)):
            with self.assertRaisesRegex(RuntimeError, "fixture stop after verified steering"):
                smoke.play_way02("idle-latchford", 0, 180)
        self.assertEqual(clicks, [{"point": [45, 840], "banner_present": False}],
                         "A running draw alone must not bypass the visible GO/countdown readiness gate")
        smoke.adb.assert_called_once()
        smoke.device.click.assert_not_called()
        record, = smoke.report["gameplay_inputs"]
        self.assertEqual(record["exit_code"], 0)
        self.assertEqual(record["outcome"], "completed")
        self.assertEqual(record["timeout_s"], 2)
        self.assertEqual(record["attempt"], 1)
        self.assertEqual(smoke.device.dump_hierarchy.call_count, 2)
        self.assertEqual(smoke.wait_hud.call_args_list[-1].kwargs["timeout"], 2,
                         "Visible readiness cannot extend the physical steering acknowledgement")
        smoke.launch.assert_not_called()
        smoke.resume_observed_run.assert_not_called()

    def observe(self, smoke, clock, run_id, startup=30, total=180):
        with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]), \
                patch.object(journey.time, "sleep", side_effect=lambda duration: clock.__setitem__(0, clock[0] + duration)):
            return smoke.way02_input_ready(run_id, startup, total, frozenset({"42"}))

    def test_actual_countdown_caption_also_waits_for_visible_enabled_controls_without_input(self):
        smoke, clock, clicks, run_id, _ = self.fixture(["FOLLOW THE GOLD", None])
        observed = self.observe(smoke, clock, run_id)
        self.assertEqual(observed["phase"], "running")
        self.assertEqual(smoke.report["way02"]["input_readiness"]["samples"][0]["ui_phase"], "countdown")
        self.assertEqual(smoke.control_run_id, run_id)
        self.assertEqual(clicks, [], "Readiness itself must not send a control")
        smoke.adb.assert_not_called()
        smoke.device.click.assert_not_called()

    def test_countdown_that_never_disappears_exhausts_the_same_startup_window_without_retry(self):
        smoke, clock, clicks, run_id, _ = self.fixture(["GO! FOLLOW THE GOLD"] * 250)
        with self.assertRaisesRegex(AssertionError, "original 30-second departure window"):
            self.observe(smoke, clock, run_id)
        self.assertGreaterEqual(clock[0], 30)
        self.assertLess(clock[0], 30.2)
        self.assertNotIn("ready_host_s", smoke.report["way02"]["input_readiness"])
        self.assertEqual(clicks, [])
        smoke.adb.assert_not_called()
        smoke.device.click.assert_not_called()
        smoke.launch.assert_not_called()
        smoke.resume_observed_run.assert_not_called()

    def test_disabled_hidden_or_clipped_left_is_not_an_input_ready_control(self):
        for attribute in (('enabled="true"', 'enabled="false"'),
                          ('visible-to-user="true"', 'visible-to-user="false"'),
                          ('bounds="[10,800][80,880]"', 'bounds="[-10,800][80,880]"')):
            smoke, clock, clicks, run_id, _ = self.fixture([None] * 20)
            original = smoke.device.dump_hierarchy.side_effect
            smoke.device.dump_hierarchy.side_effect = lambda **kwargs: original(**kwargs).replace(*attribute, 1)
            with self.subTest(attribute=attribute), self.assertRaisesRegex(AssertionError, "departure window"):
                self.observe(smoke, clock, run_id, startup=1)
            self.assertEqual(clicks, [])

    def test_lost_paused_wrong_run_or_stale_proof_is_rejected_without_waiting_for_recovery(self):
        for change in ("lost", "paused", "wrong-run", "stale"):
            smoke, clock, clicks, run_id, _ = self.fixture([None])
            original = smoke.hud
            def hud():
                value = original()
                observed = smoke.last_observation
                if change in ("lost", "paused"):
                    observed["phase"] = change
                    for part in ("current", "rendered"):
                        observed["proof"][part]["mode"] = change
                elif change == "wrong-run":
                    observed["run_id"] = "replacement"
                    for part in ("current", "rendered"):
                        observed["proof"][part]["runId"] = "replacement"
                else:
                    observed["proof"]["observedAt"] -= 2001
                    observed["proof"]["rendered"]["at"] -= 2001
                return value
            smoke.hud = hud
            with self.subTest(change=change), self.assertRaises(AssertionError):
                self.observe(smoke, clock, run_id)
            smoke.device.dump_hierarchy.assert_not_called()
            self.assertEqual(clicks, [])
            smoke.launch.assert_not_called()
            smoke.resume_observed_run.assert_not_called()

    def test_new_pid_or_background_application_cannot_supply_departure_readiness(self):
        for change in ("before", "during-ui", "after-draw", "background"):
            smoke, clock, clicks, run_id, _ = self.fixture([None])
            if change == "before":
                smoke.current_pids = {"43"}
            elif change == "during-ui":
                original = smoke.device.dump_hierarchy.side_effect
                def tree(**kwargs):
                    xml = original(**kwargs)
                    smoke.current_pids = {"43"}
                    return xml
                smoke.device.dump_hierarchy.side_effect = tree
            elif change == "after-draw":
                original = smoke.way02_observation
                count = [0]
                def frame(*args):
                    value = original(*args)
                    count[0] += 1
                    if count[0] == 2:
                        smoke.current_pids = {"43"}
                    return value
                smoke.way02_observation = frame
            else:
                smoke.device.app_current.return_value = {"package": "other.app"}
            with self.subTest(change=change), self.assertRaises(AssertionError):
                self.observe(smoke, clock, run_id)
            self.assertEqual(clicks, [])

    def test_good_control_observed_after_startup_or_total_deadline_is_never_accepted(self):
        for startup, total, elapsed in ((30, 180, 29.95), (180, 180, 179.95)):
            smoke, clock, clicks, run_id, _ = self.fixture([None])
            clock[0] = elapsed
            with self.subTest(startup=startup, total=total), self.assertRaises(AssertionError):
                self.observe(smoke, clock, run_id, startup, total)
            self.assertEqual(clicks, [])
            self.assertNotIn("ready_host_s", smoke.report["way02"]["input_readiness"])

    def test_header_and_draw_queries_consume_the_same_30_second_departure_budget(self):
        smoke, clock, clicks, _, _ = self.fixture([None])
        def header(*args, **kwargs):
            self.assertLessEqual(kwargs["timeout"], 30)
            clock[0] += 15
        smoke.wait_label = Mock(side_effect=header)
        with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]):
            with self.assertRaisesRegex(AssertionError, "original 30-second startup window"):
                smoke.play_way02("idle-latchford", 0, 180)
        self.assertEqual(smoke.wait_label.call_count, 2)
        self.assertEqual(smoke.wait_label.call_args_list[1].kwargs["timeout"], 15)
        smoke.device.dump_hierarchy.assert_not_called()
        self.assertEqual(clicks, [])


class Way02ProofTests(unittest.TestCase):
    def test_continuation_is_explicit_and_unknown_flag_values_do_not_silently_enable_or_skip(self):
        for value in (None, "", "0"):
            self.assertFalse(journey.way02_opt_in(value))
        self.assertTrue(journey.way02_opt_in("1"))
        for value in (True, 1, "true", "yes", "01", " 1", "2"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                journey.way02_opt_in(value)

    def test_supported_frame_returns_detached_earned_state_without_changing_legacy_shape(self):
        observed = road_observation()
        result = journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)
        result["used"].append(29999)
        result["heroShards"]["snow"] = 99
        self.assertEqual(observed["proof"]["current"]["transitProgress"]["used"], [20003, 20010])
        self.assertEqual(observed["proof"]["current"]["transitProgress"]["heroShards"]["snow"], 1)
        for part in ("current", "rendered"):
            del observed["proof"][part]["transitBoard"]
            del observed["proof"][part]["transitProgress"]
        self.assertEqual(journey.WorldJourneySmoke.validate_frame(observed["proof"], 1000, 1001), observed["hud"])
        with self.assertRaisesRegex(AssertionError, "supported rendered board"):
            journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)

    def test_either_descriptor_side_and_every_earned_field_must_match_the_actual_draw(self):
        for part in ("current", "rendered"):
            for descriptor in (None, {}, {"id": "other", "revision": 1},
                    {"id": "way02-raised-causeway", "revision": True},
                    {"id": "way02-raised-causeway", "revision": 2},
                    {**journey.WAY02_BOARD, "seed": 123}):
                observed = road_observation()
                observed["proof"][part]["transitBoard"] = descriptor
                with self.subTest(part=part, descriptor=descriptor), self.assertRaises(AssertionError):
                    journey.WorldJourneySmoke.validate_frame(observed["proof"], 1000, 1001)
        for field in journey.WAY02_PROGRESS_FIELDS:
            observed = road_observation()
            del observed["proof"]["rendered"]["transitProgress"][field]
            with self.subTest(field=field), self.assertRaisesRegex(AssertionError, "completed draw"):
                journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)

    def test_incomplete_overflow_duplicate_or_invalid_inventory_never_counts_as_exact_recovery(self):
        overrides = ({"usedCount": 257, "used": list(range(256))}, {"usedCount": 3},
            {"used": [20003, 20003]}, {"used": [True, 20010]}, {"used": [-1, 20010]},
            {"used": [2**53, 20010]}, {"usedCount": True}, {"used": "20003,20010"},
            {"coins": True}, {"coins": 5001}, {"gems": -1}, {"hp": 4}, {"lives": 3},
            {"shields": 3}, {"keys": 3}, {"heroShards": {"snow": 1}},
            {"heroShards": {"snow": 101, "gorilla": 0, "bot": 0}},
            {"heroShards": {"snow": True, "gorilla": 0, "bot": 0}})
        for override in overrides:
            observed = road_observation()
            for part in ("current", "rendered"):
                observed["proof"][part]["transitProgress"].update(copy.deepcopy(override))
            with self.subTest(override=override), self.assertRaises(AssertionError):
                journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)

    def test_nonfinite_out_of_bounds_or_hud_inconsistent_position_is_rejected(self):
        for key, value in (("distance", 301), ("distance", float("nan")), ("distance", 1081),
                           ("x", 2.2), ("x", float("inf")), ("y", -.01), ("y", 5),
                           ("time", False), ("time", 2001), ("time", -1)):
            observed = road_observation()
            for part in ("current", "rendered"):
                observed["proof"][part]["transitProgress"][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(AssertionError):
                journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)

    def test_same_run_main_route_and_original_two_second_clock_guards_are_mandatory(self):
        for candidate, now in ((road_observation(run_id="another-run"), 1001),
                (road_observation("lost"), 1001), (road_observation("paused"), 1001),
                (road_observation("fork"), 1001), (road_observation(), 3001),
                (road_observation(), 999), (road_observation(), float("nan"))):
            with self.subTest(candidate=candidate, now=now), self.assertRaises(AssertionError):
                journey.require_way02_observation(candidate, "actual-way02", {"running", "won"}, now)
        for key, value in (("route", "deep"), ("runId", "another-run"), ("mode", "paused")):
            observed = road_observation()
            for part in ("current", "rendered"):
                observed["proof"][part][key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                journey.require_way02_observation(observed, "actual-way02", {"running"}, 1001)

    def test_paused_immutable_draw_still_needs_fresh_heartbeat_and_exact_current_values(self):
        observed = road_observation("paused", at=5000)
        observed["proof"]["rendered"]["at"] = 999
        journey.require_way02_observation(observed, "actual-way02", {"paused"}, 5001)
        with self.assertRaisesRegex(AssertionError, "heartbeat is stale"):
            journey.require_way02_observation(observed, "actual-way02", {"paused"}, 7001)
        observed["proof"]["current"]["transitProgress"]["x"] += 1e-12
        with self.assertRaisesRegex(AssertionError, "completed draw"):
            journey.require_way02_observation(observed, "actual-way02", {"paused"}, 5001)

    def test_reader_uses_only_latest_current_pid_tagged_proof_and_never_falls_back(self):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {"43"}
        smoke.clock_calibration = {"android_ms": 1000, "host_mid_s": 10, "rtt_ms": 2}
        good = road_observation()["proof"]
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)), patch.object(journey.time, "monotonic", return_value=10):
            path = Path(folder) / "logcat.txt"
            path.write_text(line(good, "42", "MADGER_OFFLINE_FRAME "))
            self.assertIsNone(smoke.read_frame())
            path.write_text(line(good, "43", "MADGER_OFFLINE_FRAME "))
            self.assertEqual(smoke.read_frame()["distance_m"], 300)
            bad = copy.deepcopy(good)
            bad["current"]["transitBoard"]["revision"] = 2
            path.write_text(line(good, "43", "MADGER_OFFLINE_FRAME ") + line(bad, "43", "MADGER_OFFLINE_FRAME "))
            with self.assertRaisesRegex(AssertionError, "supported rendered board"):
                smoke.read_frame()

    def test_direct_cold_recovery_requires_new_pid_and_exact_pose_time_and_earned_state(self):
        before, after = road_observation("paused"), road_observation("paused", at=5000)
        journey.require_way02_recovery(before, after, {"42"}, {"43"})
        for key, value in (("x", -2.150000000001), ("distance", 300.125000000001),
                           ("time", 28.125000000001), ("coins", 15), ("hp", 2),
                           ("used", [20003, 20011]), ("heroShards", {"snow": 2, "gorilla": 0, "bot": 0})):
            candidate = copy.deepcopy(after)
            for part in ("current", "rendered"):
                candidate["proof"][part]["transitProgress"][key] = value
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, "exact position"):
                journey.require_way02_recovery(before, candidate, {"42"}, {"43"})
        for old, new in ((set(), {"43"}), ({"42"}, set()), ({"42"}, {"42", "43"})):
            with self.subTest(old=old, new=new), self.assertRaisesRegex(AssertionError, "new app PID"):
                journey.require_way02_recovery(before, after, old, new)
        for candidate in (road_observation("running"), road_observation("paused", run_id="another-run")):
            with self.assertRaisesRegex(AssertionError, "paused run identity"):
                journey.require_way02_recovery(before, candidate, {"42"}, {"43"})

    def test_actual_victory_cannot_be_replaced_by_distance_alone_or_a_different_board(self):
        won = road_observation("won", distance=1080)
        self.assertEqual(journey.require_way02_victory(won, "actual-way02", 1001)["distance"], 1080)
        for phase, distance in (("running", 1080), ("lost", 1080), ("paused", 1080), ("won", 1079.99)):
            with self.subTest(phase=phase, distance=distance), self.assertRaises(AssertionError):
                journey.require_way02_victory(road_observation(phase, distance=distance), "actual-way02", 1001)
        won["proof"]["current"]["transitBoard"]["revision"] = 2
        with self.assertRaises(AssertionError):
            journey.require_way02_victory(won, "actual-way02", 1001)

    def test_wall_clock_deadline_has_no_reload_subtraction_or_late_success_grace(self):
        journey.require_way02_budget(180, 179.999)
        for now in (180, 181, float("inf"), float("nan"), -1, True):
            with self.subTest(now=now), self.assertRaisesRegex(AssertionError, "wall-clock victory deadline"):
                journey.require_way02_budget(180, now)


class Way02PhysicalFlowTests(unittest.TestCase):
    def enabled(self):
        with patch.dict(journey.os.environ, {"MADGER_ANDROID_WAY02": "1"}):
            smoke = journey.WorldJourneySmoke()
        smoke.mark = Mock()
        smoke.current_pids = {"42"}
        smoke.android_upper = Mock(return_value=1001)
        return smoke

    def test_extension_never_dispatches_before_all_original_gates_or_repeats_an_attempt(self):
        for missing in journey.REQUIRED_CHECKS:
            smoke = self.enabled()
            smoke.report.update(checks=sorted(journey.REQUIRED_CHECKS - {missing}),
                settlement_rooms=sorted(journey.ROOMS), journey_run_id="actual-way01",
                journey_victory={"phase": "won", "run_id": "actual-way01"})
            smoke.tap, smoke.launch, smoke.coin_balance = Mock(), Mock(), Mock()
            with self.subTest(missing=missing), self.assertRaisesRegex(AssertionError, "all actual earned"):
                smoke.continue_way02()
            smoke.tap.assert_not_called()
            smoke.launch.assert_not_called()
            smoke.coin_balance.assert_not_called()
        smoke.report["checks"] = sorted(journey.REQUIRED_CHECKS)
        smoke.report["way02"]["attempts"] = 1
        with self.assertRaisesRegex(AssertionError, "no earlier WAY-02 attempt"):
            smoke.continue_way02()
        smoke.tap.assert_not_called()

    def test_map_departure_uses_the_labelled_button_without_requiring_hidden_child_text(self):
        # The retained source8285 map XML exposes a Travel Pressable as an
        # android.widget.Button leaf, with no descendant route-card text.
        smoke = self.enabled()
        smoke.report.update(checks=sorted(journey.REQUIRED_CHECKS), settlement_rooms=sorted(journey.ROOMS),
            journey_run_id="actual-way01", journey_victory={"phase": "won", "run_id": "actual-way01"},
            arrival_coin_baseline=40)
        smoke.coin_balance = Mock(return_value=50)
        smoke.banked_inventory = Mock(return_value={"discoveries": 1, "coins": 50, "gems": 4})
        smoke.way02_atlas, smoke.capture, smoke.tap = Mock(), Mock(), Mock()
        accessible_labels = {"Travel to Reedbank"}
        def observed_target(label, *args, **kwargs):
            if label not in accessible_labels:
                raise AssertionError("The labelled native button has no separately exposed child: " + label)
            return [30, 400, 450, 600], {"text": label, "class": "android.widget.Button", "clickable": "true"}
        smoke.scroll_to_label, smoke.wait_label = Mock(side_effect=observed_target), Mock(side_effect=observed_target)
        def ready():
            smoke.last_observation = {"phase": "ready", "run_id": "idle-latchford"}
            return {}
        smoke.hud = ready
        smoke.play_way02 = Mock(side_effect=RuntimeError("Stop fixture after its one physical departure"))
        with self.assertRaisesRegex(RuntimeError, "one physical departure"):
            smoke.continue_way02()
        smoke.scroll_to_label.assert_called_once_with("Travel to Reedbank")
        smoke.wait_label.assert_called_once_with("Travel to Reedbank", timeout=20, clickable=True)
        smoke.tap.assert_called_once_with("Travel to Reedbank")
        smoke.capture.assert_called_once_with("way02-01-departure-card")
        self.assertEqual(smoke.report["way02"]["attempts"], 1)
        self.assertNotIn("way02_single_victory", smoke.report["way02"]["checks"])

    def test_pause_proof_requires_new_transition_draw_then_original_visible_save_and_stable_state(self):
        smoke = self.enabled()
        before = road_observation("paused")
        after = road_observation("paused", at=2500)
        after["proof"]["rendered"]["at"] = 999
        smoke.wait_hud = Mock()
        smoke.way02_observation = Mock(side_effect=[before, after])
        smoke.paused_state, smoke.tap, smoke.launch = Mock(), Mock(), Mock()
        with patch.object(journey.time, "monotonic", return_value=0):
            self.assertEqual(smoke.way02_paused("pause", "actual-way02", 998, 180), after)
        smoke.paused_state.assert_called_once_with("pause", cold_startup=False)
        smoke.tap.assert_not_called()
        smoke.launch.assert_not_called()
        self.assertEqual(smoke.report["way02"]["paused_observations"]["pause"]["before"], before)
        smoke.paused_state.reset_mock()
        smoke.way02_observation = Mock(return_value=before)
        with patch.object(journey.time, "monotonic", return_value=0):
            with self.assertRaisesRegex(AssertionError, "new post-input draw"):
                smoke.way02_paused("old", "actual-way02", 999, 180)
        smoke.paused_state.assert_not_called()

    def test_same_paused_hud_cannot_mask_changed_earned_inventory_or_expired_deadline(self):
        for late, change in ((False, True), (True, False)):
            smoke = self.enabled()
            before, after = road_observation("paused"), road_observation("paused")
            if change:
                for part in ("current", "rendered"):
                    after["proof"][part]["transitProgress"]["coins"] += 1
            clock = [0]
            smoke.wait_hud = Mock()
            smoke.way02_observation = Mock(side_effect=[before, after])
            smoke.paused_state = Mock(side_effect=lambda *args, **kwargs: clock.__setitem__(0, 180 if late else 1))
            with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]):
                with self.subTest(late=late, change=change), self.assertRaises(AssertionError):
                    smoke.way02_paused("pause", "actual-way02", 998, 180)
            self.assertNotIn("paused_observations", smoke.report["way02"])

    def test_direct_cold_handoff_uses_one_pause_one_force_stop_and_no_navigation_or_fallback(self):
        smoke = self.enabled()
        approach, before = road_observation(), road_observation("paused")
        after = road_observation("paused", at=5000)
        resumed = road_observation(distance=301.5, at=5100)
        smoke.way02_observation = Mock(side_effect=[approach, resumed])
        events = []
        smoke.foreground = Mock(side_effect=lambda: events.append("foreground"))
        smoke.tap = Mock(side_effect=lambda label: events.append(("input", label)))
        smoke.way02_paused = Mock(side_effect=[before, after])
        def launch(**kwargs):
            self.assertEqual(kwargs, {"cold": True})
            events.append("force-stop-and-launch")
            smoke.current_pids = {"43"}
        smoke.launch = Mock(side_effect=launch)
        smoke.resume_observed_run = Mock(side_effect=lambda: (events.append("one physical resume"), ("actual-way02", resumed["hud"]))[1])
        smoke.road_samples, smoke.road_cue_samples = [(999, 200)], [(999, 10, 210, "old")]
        with patch.object(journey.time, "monotonic", return_value=0):
            smoke.way02_cold_recovery("actual-way02", 180)
        self.assertEqual(events, ["foreground", ("input", "Pause expedition"), "force-stop-and-launch", "one physical resume"])
        smoke.tap.assert_called_once_with("Pause expedition")
        smoke.launch.assert_called_once_with(cold=True)
        self.assertEqual(smoke.road_samples, [])
        self.assertEqual(smoke.road_cue_samples, [])
        self.assertIn("way02_cold_recovery", smoke.report["way02"]["checks"])
        self.assertEqual(smoke.report["way02"]["cold_recovery"]["current_pids"], ["43"])

    def test_failed_pause_or_cold_launch_propagates_without_retry_resume_or_new_journey(self):
        for failed in ("pause", "cold"):
            smoke = self.enabled()
            smoke.way02_observation = Mock(return_value=road_observation())
            smoke.foreground, smoke.tap, smoke.resume_observed_run = Mock(), Mock(), Mock()
            smoke.way02_paused = (Mock(side_effect=AssertionError("pause input not acknowledged")) if failed == "pause"
                                   else Mock(return_value=road_observation("paused")))
            smoke.launch = Mock(side_effect=RuntimeError("cold transport failed"))
            with patch.object(journey.time, "monotonic", return_value=0):
                with self.subTest(failed=failed), self.assertRaises((AssertionError, RuntimeError)):
                    smoke.way02_cold_recovery("actual-way02", 180)
            smoke.tap.assert_called_once_with("Pause expedition")
            self.assertEqual(smoke.launch.call_count, 0 if failed == "pause" else 1)
            smoke.resume_observed_run.assert_not_called()
            self.assertNotIn("way02_cold_recovery", smoke.report["way02"]["checks"])

    def test_warning_airborne_pose_or_missing_earned_items_cannot_be_used_for_cold_handoff(self):
        for change in ("warning", "airborne", "early", "late", "empty"):
            smoke = self.enabled()
            observed = road_observation(distance=200 if change == "early" else 520 if change == "late" else 300)
            if change == "warning":
                observed["hint"] = "BROKEN TRAIL · JUMP · 5m"
            if change in ("airborne", "empty"):
                for part in ("current", "rendered"):
                    progress = observed["proof"][part]["transitProgress"]
                    if change == "airborne":
                        progress["y"] = .05
                    else:
                        progress.update(coins=0, gems=0, usedCount=0, used=[], heroShards={"snow": 0, "gorilla": 0, "bot": 0})
            smoke.way02_observation = Mock(return_value=observed)
            smoke.tap, smoke.launch = Mock(), Mock()
            with self.subTest(change=change), self.assertRaises(AssertionError):
                smoke.way02_cold_recovery("actual-way02", 180)
            smoke.tap.assert_not_called()
            smoke.launch.assert_not_called()

    def prepare_play(self):
        smoke = self.enabled()
        smoke.report["journey_run_id"] = "actual-way01"
        smoke.wait_label, smoke.tap, smoke.way02_running_image = Mock(), Mock(), Mock()
        smoke.way02_input_ready = Mock()
        def wait_hud(predicate, *_args, **_kwargs):
            observed = road_observation(distance=5)
            if smoke.tap.call_count == 0:
                observed["hud"]["lane"] = 0
                observed["proof"]["current"]["lane"] = observed["proof"]["rendered"]["lane"] = 0
            smoke.last_observation = observed
            self.assertTrue(predicate(observed["hud"]))
            return observed["hud"]
        smoke.wait_hud = wait_hud
        return smoke

    def test_one_attempt_loss_is_terminal_and_never_receives_resume_or_restart_input(self):
        smoke = self.prepare_play()
        def loss():
            smoke.last_observation = road_observation("lost", distance=300)
            return smoke.last_observation["hud"]
        smoke.hud = loss
        smoke.launch, smoke.resume_observed_run = Mock(), Mock()
        began = journey.time.monotonic()
        with self.assertRaisesRegex(AssertionError, "ended or safety-paused"):
            smoke.play_way02("ready-run", began, began + 180)
        smoke.tap.assert_called_once_with("LEFT")
        smoke.launch.assert_not_called()
        smoke.resume_observed_run.assert_not_called()
        self.assertEqual([call.args[0] for call in smoke.wait_label.call_args_list[:2]],
                         ["MADGER / WAY-02 HIGH ROUTE", "Latchford → Reedbank · 48 km / 3 planning days"])
        self.assertTrue(all(0 < call.kwargs["timeout"] <= 30 for call in smoke.wait_label.call_args_list[:2]))
        self.assertNotIn("victory", smoke.report["way02"])

    def test_won_frame_received_after_the_deadline_cannot_pass_even_if_its_timestamp_is_fresh(self):
        smoke = self.prepare_play()
        clock = [0]
        def won(_run_id, _phases):
            clock[0] = 180
            return road_observation("won", distance=1080)
        smoke.way02_observation = Mock(side_effect=won)
        with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]):
            with self.assertRaisesRegex(AssertionError, "wall-clock victory deadline"):
                smoke.play_way02("ready-run", 0, 180)
        self.assertNotIn("victory", smoke.report["way02"])

    def test_ui_banking_requires_exact_earned_delta_and_unchanged_cold_journal(self):
        before = {"discoveries": 1, "gems": 4, "coins": 50}
        earned = road_observation()["proof"]["current"]["transitProgress"]
        after = {"discoveries": 1, "gems": 6, "coins": 64}
        journey.require_way02_bank(before, earned, after, dict(after))
        for field, value in (("coins", 63), ("coins", 78), ("gems", 5), ("gems", 8)):
            with self.subTest(field=field, value=value), self.assertRaisesRegex(AssertionError, "bank exactly"):
                journey.require_way02_bank(before, earned, {**after, field: value})
        for field in after:
            with self.subTest(field=field), self.assertRaisesRegex(AssertionError, "changed or duplicated"):
                journey.require_way02_bank(before, earned, after, {**after, field: after[field] + 1})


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



class SettlementEntryReadinessTests(unittest.TestCase):
    def exercise(self, mutate=None, *, initial_entry=True, later=True, pid_change=False):
        fixture = json.loads(Path(__file__).with_name("fixtures").joinpath(
            "latchford-ci247-first-entry-draw.json").read_text(encoding="utf-8"))
        first, second = [json.loads(raw.split(journey.SETTLEMENT_MARKER, 1)[1])
                         for raw in fixture["lines"]]
        if mutate:
            mutate(first, second)
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = {fixture["pid"]}
        smoke.clock_calibration = {"android_ms": first["observedAt"]+1, "host_mid_s": 0, "rtt_ms": 0}
        smoke.last_settlement_observation = {"pid": "9423", "proof": proof()}
        clock = [0.0]
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)):
            path = Path(folder) / "logcat.txt"
            path.write_text(line(first, fixture["pid"]), encoding="utf-8")
            def sleep(duration):
                self.assertEqual(smoke.last_settlement_observation["proof"], proof())
                clock[0] += duration
                if clock[0] >= .06:
                    if pid_change:
                        smoke.current_pids = {"100"}
                    elif later:
                        path.write_text(line(second, fixture["pid"]), encoding="utf-8")
            with patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]), \
                    patch.object(journey.time, "sleep", side_effect=sleep):
                result = smoke.wait_settlement(lambda state: True, "initial Latchford frame",
                    timeout=.2, excluded_session="latchford-test-scene", **(
                        {"initial_entry": True} if initial_entry else {}))
            return smoke, result, first, second

    def test_actual_one_draw_then_five_requires_newer_valid_same_pid_frame(self):
        smoke, state, first, second = self.exercise()
        self.assertEqual(state, second["current"])
        self.assertEqual(smoke.last_settlement_observation["proof"], second)
        entry, = smoke.report["settlement_entry_readiness"]
        self.assertEqual(entry["pending"]["proof"], first)
        self.assertEqual(entry["ready"]["proof"], second)

    def test_nonentry_still_rejects_first_completed_draw(self):
        with self.assertRaises(AssertionError):
            self.exercise(initial_entry=False)

    def test_entry_timeout_does_not_accept_first_draw(self):
        with self.assertRaisesRegex(AssertionError, "Fresh settlement frame"):
            self.exercise(later=False)

    def test_entry_rejects_pid_replacement(self):
        with self.assertRaisesRegex(AssertionError, "PID set changed"):
            self.exercise(pid_change=True)

    def test_entry_rejects_invalid_first_draw_even_when_frame_count_is_one(self):
        for key, value in (("stage", 5), ("footprints", 48), ("drawCalls", 0),
                           ("room", "Invented"), ("station", "teleport"), ("frameMs", -1)):
            def corrupt(first, second):
                first["current"][key] = first["rendered"][key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                self.exercise(corrupt)

    def test_stale_first_or_second_draw_and_changed_repeat_are_rejected(self):
        def stale_first(first, second):
            first["rendered"]["at"] -= 2001
        with self.assertRaisesRegex(AssertionError, "stale"):
            self.exercise(stale_first)
        def stale_second(first, second):
            second["rendered"]["at"] -= 2001
        with self.assertRaisesRegex(AssertionError, "stale"):
            self.exercise(stale_second)
        def changed_repeat(first, second):
            second["current"]["renderedFrames"] = second["rendered"]["renderedFrames"] = 1
        with self.assertRaisesRegex(AssertionError, "first completed draw changed"):
            self.exercise(changed_repeat)

    def test_entry_rejects_wrong_new_session_or_non_newer_draw(self):
        for key, value in (("sessionId", "latchford-other-scene"),):
            def corrupt(first, second):
                second["current"][key] = second["rendered"][key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                self.exercise(corrupt)
        def same_timestamp(first, second):
            second["rendered"]["at"] = first["rendered"]["at"]
        with self.assertRaises(AssertionError):
            self.exercise(same_timestamp)

class SettlementEntryReceiptTests(unittest.TestCase):
    @staticmethod
    def actual():
        fixture = Path(__file__).with_name("fixtures") / "latchford-ci247-first-entry-draw.json"
        records = json.loads(fixture.read_text(encoding="utf-8"))["lines"]
        return [json.loads(item.split(journey.SETTLEMENT_MARKER, 1)[1]) for item in records]

    @contextmanager
    def replay(self, first, second=None, *, offset=0, pids=("9423",), second_pid="9423"):
        smoke = journey.WorldJourneySmoke()
        smoke.current_pids = set(pids)
        smoke.clock_calibration = {"android_ms": first["observedAt"] + offset, "host_mid_s": 0, "rtt_ms": 0}
        clock, emitted = [0.0], [False]
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "logcat.txt"
            path.write_text(line(first, "9423"), encoding="utf-8")
            def sleep(duration):
                clock[0] += duration
                if second is not None and not emitted[0]:
                    with path.open("a", encoding="utf-8") as stream:
                        stream.write(line(second, second_pid))
                    emitted[0] = True
            with patch.object(native, "OUT", Path(folder)), patch.object(journey.time, "monotonic", side_effect=lambda: clock[0]), patch.object(journey.time, "sleep", side_effect=sleep):
                yield smoke, clock, path

    def test_actual_entry_waits_for_the_retained_later_completed_draw_without_repeating_input(self):
        first, second = self.actual()
        with self.replay(first, second) as (smoke, clock, _):
            smoke.tap, smoke.wait_label = Mock(), Mock()
            smoke.visible_settlement = Mock(side_effect=lambda name, session: smoke.last_settlement_observation["proof"]["current"])
            result = smoke.enter_settlement("retained-native-reentry")
            self.assertEqual(result, second["current"])
            self.assertGreater(clock[0], 0)
            smoke.tap.assert_called_once_with("Enter Latchford", timeout=90)
            smoke.visible_settlement.assert_called_once_with("retained-native-reentry", second["current"]["sessionId"])
            record, = smoke.report["settlement_entry_readiness"]
            self.assertEqual(record["pending"]["proof"], first)
            self.assertEqual(record["ready"]["proof"], second)
            self.assertEqual(record["pending"]["pid"], record["ready"]["pid"])

    def test_normal_validator_and_live_wait_still_reject_the_first_completed_draw(self):
        first, second = self.actual()
        with self.assertRaises(journey.SettlementFirstDrawPending):
            journey.validate_settlement_frame(first, first["observedAt"])
        self.assertEqual(journey.validate_settlement_frame(second, second["observedAt"]), second["current"])
        with self.replay(first) as (smoke, _, _), self.assertRaises(journey.SettlementFirstDrawPending):
            smoke.wait_settlement(lambda state: True, "ordinary live observation", timeout=.2)
        self.assertEqual(smoke.report["settlement_validation_observation"]["proof"], first)
        self.assertIsNone(smoke.last_settlement_observation)

    def test_every_other_first_draw_guard_fails_before_pending_classification(self):
        first, _ = self.actual()
        cases = [("renderedFrames", 0), ("renderedFrames", True), ("renderedFrames", -1),
                 ("stage", 5), ("stage", False), ("footprints", 48), ("measuredDoors", 97),
                 ("drawCalls", 0), ("triangles", 0), ("floor", 1), ("position", [-120, -5, 1]),
                 ("room", "Private room"), ("station", "unknown"), ("space", "unknown"),
                 ("active", False), ("frameMs", -1), ("distance", -1)]
        for field, value in cases:
            with self.subTest(field=field, value=value):
                bad = copy.deepcopy(first)
                bad["current"][field] = bad["rendered"][field] = value
                with self.replay(bad) as (smoke, _, _), self.assertRaises(AssertionError) as error:
                    smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)
                self.assertNotIsInstance(error.exception, journey.SettlementFirstDrawPending)
                self.assertEqual(smoke.report["settlement_validation_observation"]["proof"], bad)
                self.assertFalse(smoke.report.get("settlement_entry_readiness"))

    def test_stale_future_and_mismatched_first_draws_never_gain_entry_grace(self):
        first, _ = self.actual()
        variants = [(copy.deepcopy(first), 2001), (copy.deepcopy(first), -1)]
        mismatch = copy.deepcopy(first)
        mismatch["current"]["stage"] = 3
        variants.append((mismatch, 0))
        for candidate, offset in variants:
            with self.subTest(offset=offset), self.replay(candidate, offset=offset) as (smoke, _, _), self.assertRaises(AssertionError) as error:
                smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)
            self.assertNotIsInstance(error.exception, journey.SettlementFirstDrawPending)
            self.assertEqual(smoke.report["settlement_validation_observation"]["proof"], candidate)
            self.assertEqual(smoke.report["settlement_validation_observation"]["android_now_high"], candidate["observedAt"] + offset)

    def test_pending_entry_requires_same_scene_and_same_observed_pid(self):
        first, second = self.actual()
        changed = copy.deepcopy(second)
        changed["current"]["sessionId"] = changed["rendered"]["sessionId"] = "latchford-another-scene"
        with self.replay(first, changed) as (smoke, _, _), self.assertRaisesRegex(AssertionError, "scene changed"):
            smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)
        with self.replay(first, second, pids=("9423", "9999"), second_pid="9999") as (smoke, _, _), self.assertRaisesRegex(AssertionError, "same app PID"):
            smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)


    def test_foreign_process_record_cannot_replace_the_pending_current_process(self):
        first, second = self.actual()
        with self.replay(first, second, second_pid="9999") as (smoke, _, _), self.assertRaisesRegex(AssertionError, "Fresh settlement frame"):
            smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)
        self.assertNotIn("ready", smoke.report["settlement_entry_readiness"][0])

    def test_bad_later_geometry_and_nonadvancing_draw_timestamp_are_terminal(self):
        first, second = self.actual()
        geometry = copy.deepcopy(second)
        geometry["current"]["measuredDoors"] = geometry["rendered"]["measuredDoors"] = 97
        repeated_at = copy.deepcopy(second)
        repeated_at["rendered"]["at"] = first["rendered"]["at"]
        for candidate in (geometry, repeated_at):
            with self.replay(first, candidate) as (smoke, _, _), self.assertRaises(AssertionError):
                smoke.wait_settlement(lambda state: True, "new scene", timeout=.2, initial_entry=True)
            self.assertNotIn("ready", smoke.report["settlement_entry_readiness"][0])



    def test_valid_draw_returning_after_the_entry_deadline_is_not_accepted(self):
        first, second = self.actual()
        with self.replay(first, second) as (smoke, clock, _):
            read = smoke.read_settlement_frame
            def late(*args):
                state = read(*args)
                if state is not None:
                    clock[0] = 90.001
                return state
            smoke.read_settlement_frame = late
            with self.assertRaisesRegex(AssertionError, "Fresh settlement frame"):
                smoke.wait_settlement(lambda state: True, "new scene", timeout=90, initial_entry=True)
            self.assertNotIn("ready", smoke.report["settlement_entry_readiness"][0])

    def test_entry_mode_cannot_be_used_for_an_existing_session(self):
        first, _ = self.actual()
        with self.replay(first) as (smoke, _, _), self.assertRaisesRegex(AssertionError, "new Latchford entry"):
            smoke.wait_settlement(lambda state: True, "live movement", session=first["current"]["sessionId"], initial_entry=True)


    def test_known_outgoing_record_is_not_ignored_after_new_session_is_pinned(self):
        first, second = self.actual()
        outgoing = "latchford-test-scene"
        second["current"]["sessionId"] = second["rendered"]["sessionId"] = outgoing
        with self.replay(first, second) as (smoke, _, _), self.assertRaisesRegex(AssertionError, "scene changed"):
            smoke.wait_settlement(lambda state: True, "new scene", timeout=.2,
                                  excluded_session=outgoing, initial_entry=True)
        self.assertEqual(smoke.report["settlement_validation_observation"]["proof"], second)
        self.assertNotIn("ready", smoke.report["settlement_entry_readiness"][0])

    def test_raw_and_accepted_receipts_are_detached_from_returned_live_state(self):
        _, second = self.actual()
        with self.replay(second) as (smoke, _, _):
            state = smoke.read_settlement_frame()
            state["position"][0] += 1
            self.assertEqual(smoke.last_settlement_observation["proof"], second)
            self.assertEqual(smoke.report["settlement_validation_observation"]["proof"], second)
            self.assertEqual(smoke.report["settlement_validation_observation"]["android_now_high"], second["observedAt"])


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

    def finish(self, smoke, *, crash=False, log_pid="42", route="main", distance=12, render_extra=None):
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)):
            smoke.pids = {"42"}
            render = {"renderer": "pbr", "madgerRig": "authored-3d", "route": route, "distance": distance}
            render.update(render_extra or {})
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

    def optional_complete(self):
        with patch.dict(journey.os.environ, {"MADGER_ANDROID_WAY02": "1"}):
            smoke = self.complete()
        smoke.report["way02"].update(checks=sorted(journey.WAY02_CHECKS), attempts=1)
        return smoke

    def test_opted_in_scope_requires_its_own_tagged_causeway_draw_not_a_way01_or_deep_proof(self):
        extra = {"transitBoard": dict(journey.WAY02_BOARD), "terrainMaterial": "causeway-stone"}
        self.assertEqual(self.finish(self.optional_complete(), distance=300, render_extra=extra)["status"], "passed")
        for override in ({}, {"transitBoard": dict(journey.WAY02_BOARD)},
                         {"transitBoard": {"id": "way02-raised-causeway", "revision": True}, "terrainMaterial": "causeway-stone"},
                         {**extra, "route": "deep"}, {**extra, "distance": 179}, {**extra, "distance": 881},
                         {**extra, "terrainMaterial": "forest"}):
            with self.subTest(override=override):
                report = self.finish(self.optional_complete(), distance=353, render_extra=override)
                self.assertEqual(report["status"], "failed")
                self.assertTrue(any("tagged authored PBR" in error for error in report["errors"]))

    def test_every_original_and_optional_gate_remains_required_without_repeat_attempts(self):
        extra = {"transitBoard": dict(journey.WAY02_BOARD), "terrainMaterial": "causeway-stone"}
        for field, value in (("checks", sorted(journey.WAY02_CHECKS - {check})) for check in journey.WAY02_CHECKS):
            smoke = self.optional_complete()
            smoke.report["way02"][field] = value
            self.assertEqual(self.finish(smoke, distance=300, render_extra=extra)["status"], "failed")
        for attempts in (0, 2):
            smoke = self.optional_complete()
            smoke.report["way02"]["attempts"] = attempts
            self.assertEqual(self.finish(smoke, distance=300, render_extra=extra)["status"], "failed")
        for original in journey.REQUIRED_CHECKS:
            smoke = self.optional_complete()
            smoke.report["checks"].remove(original)
            report = self.finish(smoke, distance=300, render_extra=extra)
            self.assertEqual(report["status"], "failed")
            self.assertTrue(any(original in error for error in report["errors"]))

    def test_optional_success_cannot_hide_an_app_crash_foreign_pid_or_missing_measured_room(self):
        extra = {"transitBoard": dict(journey.WAY02_BOARD), "terrainMaterial": "causeway-stone"}
        self.assertEqual(self.finish(self.optional_complete(), distance=300, render_extra=extra, crash=True)["status"], "failed")
        self.assertEqual(self.finish(self.optional_complete(), distance=300, render_extra=extra, log_pid="99")["status"], "failed")
        smoke = self.optional_complete()
        smoke.report["settlement_rooms"] = ["Passage"]
        self.assertEqual(self.finish(smoke, distance=300, render_extra=extra)["status"], "failed")

    def test_default_scope_does_not_claim_or_require_the_optional_route(self):
        with patch.dict(journey.os.environ, {"MADGER_ANDROID_WAY02": "0"}):
            smoke = self.complete()
        self.assertFalse(smoke.way02_enabled)
        self.assertNotIn("way02", smoke.report)
        with self.assertRaisesRegex(AssertionError, "unrequested"):
            smoke.checked_way02("reedbank_arrival", "No opt-in")
        self.assertEqual(self.finish(smoke)["status"], "passed")


if __name__ == "__main__":
    unittest.main()
