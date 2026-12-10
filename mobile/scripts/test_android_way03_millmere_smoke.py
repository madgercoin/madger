"""Adversarial no-device contracts for earned WAY03/Millmere native evidence."""
import ast
import copy
import importlib.util
from pathlib import Path
import types
import unittest
import xml.etree.ElementTree as ET
from unittest.mock import Mock, patch


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


qa = load("way03_native_contracts", "android-way03-millmere-smoke.py")
old = load("way03_original_prefix_fixtures", "test_android_reedbank_kitchen_smoke.py")


def proof(state, at=1000):
    return {"observedAt": at + 1, "rendered": {**copy.deepcopy(state), "at": at}, "current": copy.deepcopy(state)}


def river(**updates):
    state = {"mode": "paused", "tick": 5100, "distance": 300, "x": 0, "vx": .1,
        "speed": 8, "heading": .02, "hull": 3, "berthTicks": 0, "rendered": 320,
        "frameAt": 50000, "drawCalls": 75, "triangles": 64000,
        "sessionId": "way03-test-scene", "runId": "expedition-100000-29",
        "revision": 1, "cargo": 1, "contactCooldown": 0, "used": [30001],
        "routeId": "WAY-03", "courseId": "way03-upstream-river", "active": True,
        "renderedFrames": 320, "input": [0, 0]}
    state.update(updates)
    return proof(state)


def millmere(**updates):
    state = {"sessionId": "millmere-records-test-scene", "mode": "settlement",
        "place": "millmere", "space": "records", "room": "Public reading", "floor": 0,
        "active": True, "position": [-8, -6, 1.2], "velocity": [0, 0], "input": [0, 0],
        "distance": 9, "stage": 1, "station": "public-records", "renderedFrames": 300,
        "frameMs": 16.7, "drawCalls": 82, "triangles": 65000,
        "upperWallsHidden": 2, "upperWallsTotal": 14}
    state.update(updates)
    return proof(state)


def mutate_both(item, key, value):
    item["current"][key] = copy.deepcopy(value)
    item["rendered"][key] = copy.deepcopy(value)


def host():
    h = old.earned_host()
    h.reedbank_enabled = True
    h.report["reedbank_kitchen"] = {"status": "passed", "checks": sorted(qa.world.reedbank.CHECKS),
        "apk_sha256": h.report["apk_sha256"], "prefix_elapsed_s": 900, "duration_s": 650,
        "journals": {"reedbank-11-reentered-journal": {"discoveries": 3, "gems": 13, "coins": 60}}}
    return h


def line(item, pid="42", marker=qa.RIVER_MARKER):
    import json
    return "12-10 10:20:30.456 " + pid + " 99 I MadgerOfflineGame: " + marker + json.dumps(item) + "\n"


class RenderedNativeEvidence(unittest.TestCase):
    def test_exact_river_and_records_frames(self):
        self.assertEqual(qa.validate_river(river(), 1100)["tick"], 5100)
        self.assertEqual(qa.validate_millmere(millmere(), 1100)["stage"], 1)

    def test_stale_future_and_invalid_clocks(self):
        for factory, validate in ((river, qa.validate_river), (millmere, qa.validate_millmere)):
            for value in (0, True, float("nan"), float("inf")):
                with self.subTest(value=value, surface=factory.__name__), self.assertRaises(AssertionError):
                    validate(factory(), value)
            for change in ({"observedAt": 5000}, {"observedAt": 999}):
                p = factory()
                p.update(change)
                with self.subTest(change=change), self.assertRaises(AssertionError):
                    validate(p, 1100)
            with self.assertRaisesRegex(AssertionError, "stale"):
                validate(factory(), 3001)

    def test_completed_draw_can_not_be_replaced_by_new_observer_clock(self):
        p = river()
        p["observedAt"] = 3400
        with self.assertRaisesRegex(AssertionError, "stale"):
            qa.validate_river(p, 3500)

    def test_every_required_current_field_must_match_actual_draw(self):
        for field in qa.RIVER_FIELDS:
            p = river()
            del p["rendered"][field]
            with self.subTest(field=field), self.assertRaises(AssertionError):
                qa.validate_river(p, 1100)
        for field in qa.MILLMERE_FIELDS:
            p = millmere()
            del p["rendered"][field]
            with self.subTest(field=field), self.assertRaises(AssertionError):
                qa.validate_millmere(p, 1100)
        p = river()
        p["current"]["tick"] += 1
        with self.assertRaisesRegex(AssertionError, "differs"):
            qa.validate_river(p, 1100)

    def test_no_inactive_scene_or_zero_geometry(self):
        for factory, validate in ((river, qa.validate_river), (millmere, qa.validate_millmere)):
            for key, value in (("active", False), ("active", 1), ("drawCalls", 0),
                               ("triangles", 0), ("renderedFrames", 0), ("input", [2, 0])):
                p = factory()
                mutate_both(p, key, value)
                with self.subTest(key=key, surface=factory.__name__), self.assertRaises(AssertionError):
                    validate(p, 1100)

    def test_first_draw_wait_classification_occurs_after_all_strict_checks(self):
        for factory, validate in ((river, qa.validate_river), (millmere, qa.validate_millmere)):
            p = factory(renderedFrames=1)
            if factory is river:
                mutate_both(p, "rendered", 1)
            with self.assertRaises(qa.FirstDrawPending):
                validate(p, 1100)
            p["observedAt"] = 5000
            with self.assertRaises(AssertionError) as raised:
                validate(p, 1100)
            self.assertNotIsInstance(raised.exception, qa.FirstDrawPending)

    def test_river_run_and_session_are_bound(self):
        p = river()
        for arguments in ({"session": "way03-other-scene"}, {"run_id": "expedition-100001-29"}):
            with self.subTest(arguments=arguments), self.assertRaises(AssertionError):
                qa.validate_river(p, 1100, **arguments)
        for key, value in (("routeId", "WAY-02"), ("courseId", "reverse-river"),
                           ("revision", 2), ("runId", ""), ("sessionId", "millmere-records-test-scene")):
            p = river()
            mutate_both(p, key, value)
            with self.subTest(key=key), self.assertRaises(AssertionError):
                qa.validate_river(p, 1100)

    def test_exact_berth_dwell_is_required_for_terminal_arrival(self):
        p = river(mode="docked", distance=714, x=2.4, speed=0, vx=0, heading=0, berthTicks=240)
        self.assertEqual(qa.validate_river(p, 1100)["mode"], "docked")
        for key, value in (("berthTicks", 239), ("distance", 720), ("x", 0),
                           ("vx", .01), ("speed", .01), ("heading", .2), ("hull", 0)):
            bad = copy.deepcopy(p)
            mutate_both(bad, key, value)
            with self.subTest(key=key), self.assertRaises(AssertionError):
                qa.validate_river(bad, 1100)

    def test_river_saved_contacts_and_cargo_remain_consistent(self):
        for changes in ({"used": [30001, 30001], "cargo": 2}, {"used": [29999]},
                        {"cargo": 0}, {"used": [30035]}, {"contactCooldown": 121},
                        {"tick": -1}, {"hull": 4}, {"x": 100}, {"speed": 11}, {"heading": 1}):
            with self.subTest(changes=changes), self.assertRaises(AssertionError):
                qa.validate_river(river(**changes), 1100)

    def test_records_cannot_use_wrong_floor_private_room_or_reedbank(self):
        for changes in ({"position": [-8, -6, 0]}, {"position": [8, -6, 1.2], "room": "Dispatch"},
                        {"position": [-8, 6, 1.2], "room": "Archive A"}, {"place": "reedbank"},
                        {"space": "kitchen"}, {"stage": 3}, {"upperWallsTotal": 13},
                        {"upperWallsHidden": 15}, {"station": "serving"}, {"floor": True}):
            with self.subTest(changes=changes), self.assertRaises(AssertionError):
                qa.validate_millmere(millmere(**changes), 1100)

    def test_actual_production_walls_closed_doors_and_body_clearance(self):
        for position in ([-2, -7, 1.2], [0, -8.9, 1.2], [-1.9, -7, 1.2], [-8, -1.1, 1.2]):
            with self.subTest(position=position), self.assertRaises(AssertionError):
                qa.validate_millmere(millmere(position=list(position), room=qa.room_at(position)), 1100)
        for position in ([0, -7, 1.2], [-8, -6, 1.2], [-2, -5, 1.2]):
            self.assertTrue(qa.measured_millmere_pose(position))
        self.assertTrue(qa.millmere_geometry()["source_sha256"])

    def test_current_pid_complete_log_lines_only(self):
        p = river()
        self.assertIsNone(qa.latest_proof(line(p, "old"), {"42"}, qa.RIVER_MARKER))
        self.assertIsNone(qa.latest_proof(line(p).rstrip("\n"), {"42"}, qa.RIVER_MARKER))
        self.assertEqual(qa.latest_proof(line(p, "old") + line(p), {"42"}, qa.RIVER_MARKER), ("42", p))

    def test_malformed_latest_current_pid_proof_cannot_fall_back(self):
        raw = line(river()) + "12-10 10:20:31.000 42 99 I MadgerOfflineGame: " + qa.RIVER_MARKER + "{bad}\n"
        with self.assertRaisesRegex(AssertionError, "Malformed latest"):
            qa.latest_proof(raw, {"42"}, qa.RIVER_MARKER)

    def test_new_render_error_is_not_hidden_by_previous_good_proof(self):
        raw = line(river()) + "12-10 10:20:31.000 42 99 I MadgerOfflineGame: MADGER_RENDER_FRAME_ERROR failed\n"
        with self.assertRaisesRegex(AssertionError, "renderer reported"):
            qa.latest_proof(raw, {"42"}, qa.RIVER_MARKER)

    def test_cold_river_preserves_every_durable_field(self):
        before = river()["current"]
        after = copy.deepcopy(before)
        after["sessionId"] = "way03-new-renderer"
        qa.require_cold(before, after, {"42"}, {"99"}, qa.RIVER_SAVED)
        for key in qa.RIVER_SAVED:
            bad = copy.deepcopy(after)
            bad[key] = [] if key == "used" else "changed"
            with self.subTest(key=key), self.assertRaises(AssertionError):
                qa.require_cold(before, bad, {"42"}, {"99"}, qa.RIVER_SAVED)
        with self.assertRaises(AssertionError):
            qa.require_cold(before, after, {"42"}, {"42"}, qa.RIVER_SAVED)
        with self.assertRaises(AssertionError):
            qa.require_cold(before, before, {"42"}, {"99"}, qa.RIVER_SAVED)

    def test_records_cold_position_stage_and_floor_are_exact(self):
        before = millmere()["current"]
        after = copy.deepcopy(before)
        after["sessionId"] = "millmere-records-new-renderer"
        qa.require_cold(before, after, {"42"}, {"99"}, qa.MILLMERE_SAVED)
        for key in qa.MILLMERE_SAVED:
            bad = copy.deepcopy(after)
            bad[key] = "changed"
            with self.subTest(key=key), self.assertRaises(AssertionError):
                qa.require_cold(before, bad, {"42"}, {"99"}, qa.MILLMERE_SAVED)


class EarnedPrefixAndControls(unittest.TestCase):
    def test_entire_prefix_is_required_and_not_mutated(self):
        h = host()
        before = copy.deepcopy(h.report)
        result = qa.require_prefix(h, 1550)
        self.assertEqual(result, {"discoveries": 3, "gems": 13, "coins": 60})
        self.assertEqual(h.report, before)

    def test_old_prefix_budgets_cannot_be_borrowed_from_new_scopes(self):
        for elapsed in (-1, 2100.001, float("nan")):
            with self.subTest(elapsed=elapsed), self.assertRaises(AssertionError):
                qa.require_prefix(host(), elapsed)
        for key, value in (("prefix_elapsed_s", 1200.001), ("duration_s", 900.001)):
            h = host()
            h.report["reedbank_kitchen"][key] = value
            with self.assertRaises(AssertionError):
                qa.require_prefix(h, 2000)
        self.assertEqual(qa.RIVER_SECONDS, 300)
        self.assertEqual(qa.MILLMERE_SECONDS, 300)

    def test_every_original_world_causeway_and_kitchen_check_is_required(self):
        for location in ("checks", "way02", "reedbank_kitchen"):
            h = host()
            if location == "checks":
                h.report["checks"].pop()
            else:
                h.report[location]["checks"].pop()
            with self.subTest(location=location), self.assertRaises(AssertionError):
                qa.require_prefix(h, 1550)

    def test_same_apk_and_single_attempt_observer_required(self):
        for change in ("apk", "repeat", "lost-log", "pids", "attempt", "world-status"):
            h = host()
            if change == "apk":
                h.report["reedbank_kitchen"]["apk_sha256"] = "b" * 64
            elif change == "repeat":
                h.report["river_millmere"] = {}
            elif change == "lost-log":
                h.log.poll.return_value = 1
            elif change == "pids":
                h.current_pids = set()
            elif change == "attempt":
                h.report["way02"]["attempts"] = 2
            else:
                h.report["status"] = "failed"
            with self.subTest(change=change), self.assertRaises(AssertionError):
                qa.require_prefix(h, 1550)

    def test_scope_deadline_is_exact_and_never_resets_on_observation(self):
        h = host()
        with patch.object(qa.time, "monotonic", return_value=1550):
            c = qa.Continuation(h)
        self.assertEqual(c.deadline, 1850)
        with patch.object(qa.time, "monotonic", return_value=1849.5):
            self.assertEqual(c.remaining(5), .5)
        with patch.object(qa.time, "monotonic", return_value=1850):
            with self.assertRaises(AssertionError):
                c.remaining(5)
        self.assertEqual(c.deadline, 1850)

    def test_original_prefix_evidence_digest_catches_mutation(self):
        h = host()
        before = qa.prefix_digest(h.report)
        h.report["reedbank_kitchen"]["duration_s"] += 1
        self.assertNotEqual(qa.prefix_digest(h.report), before)

    def test_native_helm_maps_deadzone_without_exceeding_visible_pad(self):
        bounds = [10, 700, 470, 800]
        self.assertEqual(qa.helm_point(bounds, 0, 0), [240, 750])
        for steer in (-1, -.2, 0, .2, 1):
            for throttle in (-1, -.2, 0, .2, 1):
                x, y = qa.helm_point(bounds, steer, throttle)
                self.assertTrue(10 < x < 470 and 700 < y < 800)
        for bad in (float("nan"), 2):
            with self.assertRaises(AssertionError):
                qa.helm_point(bounds, bad, 0)

    def test_public_channel_controller_brakes_and_centres_at_berth(self):
        steer, throttle = qa.helm_command({"distance": 300, "x": 0, "vx": 0})
        self.assertTrue(-1 <= steer <= 1)
        self.assertEqual(throttle, 1)
        self.assertEqual(qa.helm_command({"distance": 713, "x": 2.4, "vx": 0}), (0, -1))
        self.assertGreater(qa.helm_command({"distance": 705, "x": 0, "vx": 0})[0], 0)

    def test_new_driver_runs_original_prefix_before_optional_continuation(self):
        events = []
        fake = object.__new__(qa.RiverWorldSmoke)
        with patch.object(qa.world.WorldJourneySmoke, "run", lambda self: events.append("original")):
            with patch.object(qa, "Continuation") as continuation:
                continuation.return_value.run.side_effect = lambda: events.append("new")
                fake.run()
        self.assertEqual(events, ["original", "new"])

    def test_new_scope_does_not_replace_original_finish_validation(self):
        fake = object.__new__(qa.RiverWorldSmoke)
        fake.report = {"errors": [], "apk_sha256": "a" * 64}
        with patch.object(qa.world.WorldJourneySmoke, "validate_scope") as original:
            fake.validate_scope([])
        original.assert_called_once_with([])
        self.assertIn("Incomplete same-APK", fake.report["errors"][0])

    def test_scope_children_must_have_passed_inside_their_own_budgets(self):
        valid = {"status": "passed", "apk_sha256": "a" * 64,
            "river": {"status": "passed", "duration_s": 200, "attempts": 1, "checks": sorted(qa.RIVER_CHECKS)},
            "millmere": {"status": "passed", "duration_s": 150, "checks": sorted(qa.MILLMERE_CHECKS)}}
        for kind in ("river", "millmere"):
            for field, value in (("status", "running"), ("status", "failed"), ("duration_s", 0),
                                 ("duration_s", -1), ("duration_s", 300.001), ("duration_s", float("nan")), ("duration_s", "missing")):
                fake = object.__new__(qa.RiverWorldSmoke)
                fake.report = {"errors": [], "apk_sha256": "a" * 64, "river_millmere": copy.deepcopy(valid)}
                if value == "missing":
                    del fake.report["river_millmere"][kind][field]
                else:
                    fake.report["river_millmere"][kind][field] = value
                with patch.object(qa.world.WorldJourneySmoke, "validate_scope"):
                    fake.validate_scope([])
                with self.subTest(kind=kind, field=field, value=value):
                    self.assertTrue(fake.report["errors"])
        fake = object.__new__(qa.RiverWorldSmoke)
        fake.report = {"errors": [], "apk_sha256": "a" * 64, "river_millmere": valid}
        with patch.object(qa.world.WorldJourneySmoke, "validate_scope"):
            fake.validate_scope([])
        self.assertEqual(fake.report["errors"], [])

    def test_no_new_device_install_seed_or_state_mutation_api(self):
        source = Path(qa.__file__).read_text()
        tree = ast.parse(source)
        calls = {node.func.attr for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)}
        self.assertFalse(calls.intersection({"evaluate", "addInitScript", "write_text", "write_bytes", "setItem",
                                           "departRiver", "finishRiverJourney", "connect"}))
        self.assertNotIn("riverObstacles", source)
        self.assertNotIn("localStorage", source)


class PausedDisplayContracts(unittest.TestCase):
    def controller(self, *, enabled="false", label="Proportional river helm", **attributes):
        c = object.__new__(qa.Continuation)
        c.kind, c.deadline, c.started = "river", 300, 0
        c.report = {"frames": {}, "ui_captures": {}, "inputs": []}
        c.host = qa.native.Smoke()
        c.host.device = Mock()
        c.host.device.window_size.return_value = (480, 960)
        node = ET.Element("node", {"text": label, "enabled": enabled, "clickable": "true",
            "visible-to-user": "true", "package": qa.native.PACKAGE, "bounds": "[8,768][472,870]", **attributes})
        c.tree = Mock(return_value=("", [node], [label]))
        self.now = 0
        return c

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds

    def test_paused_helm_display_accepts_exact_disabled_visible_node(self):
        c = self.controller()
        with patch.object(qa.time, "monotonic", self.clock), patch.object(qa.time, "sleep", self.sleep):
            self.assertEqual(c.control("Proportional river helm", enabled=False), (8, 768, 472, 870))
        c.host.device.click.assert_not_called()

    def test_disabled_helm_and_arrival_are_never_input_eligible(self):
        for label in ("Proportional river helm", "Resume voyage", "Confirm Millmere arrival"):
            c = self.controller(label=label)
            with patch.object(qa.time, "monotonic", self.clock), patch.object(qa.time, "sleep", self.sleep):
                with self.subTest(label=label), self.assertRaisesRegex(AssertionError, "local deadline|control not ready"):
                    c.tap(label)
            c.host.device.click.assert_not_called()
            self.assertEqual(c.report["inputs"], [])
            self.assertLessEqual(self.now, 20.000001)

    def test_display_lookup_still_requires_disabled_package_viewport_and_visibility(self):
        for attributes in ({"enabled": "true"}, {"package": "other.app"},
                           {"visible-to-user": "false"}, {"bounds": "[8,768][472,970]"}):
            c = self.controller(**attributes)
            with patch.object(qa.time, "monotonic", self.clock), patch.object(qa.time, "sleep", self.sleep):
                with self.subTest(attributes=attributes), self.assertRaises(AssertionError):
                    c.control("Proportional river helm", enabled=False)
        c = self.controller()
        with self.assertRaises(ValueError):
            c.control("Proportional river helm", clickable=True, enabled=False)

    def test_capture_separates_paused_display_enabled_resume_and_terminal_ui(self):
        for terminal in (False, True):
            c = self.controller()
            state = river(mode="docked" if terminal else "paused")["current"]
            c.last = {"river": {"proof": proof(state)}}
            c.control = Mock()
            c.host.android_upper = Mock(return_value=1000)
            c.host.capture = Mock(return_value="actual image")
            c.host.rendered = Mock()
            c.wait = Mock(return_value=state)
            c.read = Mock(return_value=state)
            c.capture("scene", state, scene=not terminal)
            if terminal:
                c.control.assert_not_called()
                c.host.rendered.assert_not_called()
                self.assertIn("scene", c.report["ui_captures"])
            else:
                self.assertEqual(c.control.call_args_list, [unittest.mock.call("Proportional river helm", enabled=False),
                    unittest.mock.call("Resume voyage", clickable=True)])
                c.host.rendered.assert_called_once()
                self.assertIn("scene", c.report["frames"])

    def test_paused_capture_rejects_running_or_held_input(self):
        for change in ({"mode": "running"}, {"input": [.1, 0]}):
            c = self.controller()
            c.control = Mock()
            with self.subTest(change=change), self.assertRaisesRegex(AssertionError, "paused, released"):
                c.capture("invalid", river(**change)["current"])
            c.control.assert_not_called()

    def test_local_timeout_diagnostic_does_not_claim_scope_expiry(self):
        c = self.controller()
        with patch.object(qa.time, "monotonic", return_value=20):
            with self.assertRaisesRegex(AssertionError, "local deadline expired: helm display"):
                c.remaining(deadline=20, operation="helm display")
        with patch.object(qa.time, "monotonic", return_value=300):
            with self.assertRaisesRegex(AssertionError, "separate 300-second"):
                c.remaining(deadline=20, operation="helm display")
        self.assertEqual(c.deadline, 300)


if __name__ == "__main__":
    unittest.main()
