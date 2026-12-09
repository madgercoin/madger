"""Acceptance scopes cannot borrow Deep proof or bypass native safety checks."""

import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import xml.etree.ElementTree as ET


spec = importlib.util.spec_from_file_location(
    "madger_openways_test", Path(__file__).with_name("android-openways-smoke.py"))
openways = importlib.util.module_from_spec(spec)
spec.loader.exec_module(openways)
native = openways.native


class ScopeTests(unittest.TestCase):
    def finish(self, smoke, *, route="main", distance=4, crash=False, pid="42", missing=False):
        with tempfile.TemporaryDirectory() as folder, patch.object(native, "OUT", Path(folder)):
            smoke.pids = {"42"}
            if not missing:
                proof = {"renderer": "pbr", "madgerRig": "authored-3d", "route": route, "distance": distance}
                text = f"12-09 05:00:00.000 {pid} 8 I MadgerOfflineGame: MADGER_OFFLINE_RENDER " + json.dumps(proof) + "\n"
                if crash:
                    text += "12-09 05:00:00.001 42 8 E AndroidRuntime: FATAL EXCEPTION: main\n"
                (Path(folder) / "logcat.txt").write_text(text)
            with patch("builtins.print"):
                smoke.finish()
            return json.loads((Path(folder) / "report.json").read_text())

    def complete_openways(self):
        smoke = openways.OpenWaysSmoke()
        smoke.report["checks"] = sorted(openways.REQUIRED_CHECKS)
        return smoke

    def test_original_suite_keeps_deep_requirement_by_default(self):
        report = self.finish(native.Smoke())
        self.assertEqual(report["scope"], "expedition-full")
        self.assertEqual(report["status"], "failed")
        self.assertIn("Missing authored PBR Deep render proof near the reference scene", report["errors"])
        for distance in (349, 381):
            with self.subTest(distance=distance):
                self.assertEqual(self.finish(native.Smoke(), route="deep", distance=distance)["status"], "failed")
        self.assertEqual(self.finish(native.Smoke(), route="deep", distance=353)["status"], "passed")

    def test_supplemental_result_names_its_scope_and_never_claims_deep(self):
        report = self.finish(self.complete_openways())
        self.assertEqual(report["status"], "passed")
        self.assertEqual(report["scope"], "openways-settlement-transit")
        self.assertIn("Full Expedition route, Deep reference and Classic-game suites", report["excluded_scope"])
        self.assertTrue(all(proof["route"] == "main" for proof in report["authored_pbr_render_metrics"]))

    def test_partial_quest_cannot_pass_with_an_unrelated_deep_draw(self):
        smoke = self.complete_openways()
        smoke.report["checks"].remove("transit_cold_restore")
        report = self.finish(smoke, route="deep", distance=353)
        self.assertEqual(report["status"], "failed")
        self.assertTrue(any("transit_cold_restore" in error for error in report["errors"]))

    def test_supplemental_still_rejects_application_crashes(self):
        report = self.finish(self.complete_openways(), crash=True)
        self.assertEqual(report["status"], "failed")
        self.assertTrue(report["crash_lines"])

    def test_supplemental_still_requires_current_app_pbr_evidence(self):
        report = self.finish(self.complete_openways(), pid="99")
        self.assertEqual(report["status"], "failed")
        self.assertIn("Missing app-scoped MadgerOfflineGame authored-3d PBR render proof", report["errors"])

    def test_missing_logcat_never_produces_a_passing_scope(self):
        for smoke in (native.Smoke(), self.complete_openways()):
            with self.subTest(scope=smoke.report["scope"]):
                report = self.finish(smoke, missing=True)
                self.assertEqual(report["status"], "failed")
                self.assertTrue(any("Logcat capture is missing" in error for error in report["errors"]))


class HubProofTests(unittest.TestCase):
    def proof(self):
        state = {"sessionId": "hub-test-session", "mode": "hub", "active": True,
                 "position": [0, 135, 12], "velocity": [0, 0], "input": [0, 0],
                 "distance": 240, "stage": 1, "terraceErrand": 2, "station": "garden",
                 "renderedFrames": 3, "frameMs": 17, "landmarks": 16, "bridges": 3,
                 "scanMeshes": 2, "drawCalls": 10, "triangles": 1000}
        return {"observedAt": 1000, "current": dict(state), "rendered": {"at": 999, **state}}

    def test_carried_bundle_must_match_an_actual_fresh_draw(self):
        proof = self.proof()
        self.assertEqual(openways.OpenWaysSmoke.validate_hub_frame(proof, 1001)["terraceErrand"], 2)
        proof["rendered"]["terraceErrand"] = 1
        with self.assertRaisesRegex(AssertionError, "actually rendered"):
            openways.OpenWaysSmoke.validate_hub_frame(proof, 1001)

    def test_old_or_invalid_errand_telemetry_fails_supplemental_scope(self):
        for value in (None, True, "2", -1, 4):
            proof = self.proof()
            proof["current"]["terraceErrand"] = value
            proof["rendered"]["terraceErrand"] = value
            with self.subTest(value=value), self.assertRaisesRegex(AssertionError, "valid terrace"):
                openways.OpenWaysSmoke.validate_hub_frame(proof, 1001)
        with self.assertRaisesRegex(AssertionError, "stale"):
            openways.OpenWaysSmoke.validate_hub_frame(self.proof(), 3001)

    def test_cold_bundle_recovery_requires_new_process_and_unchanged_quest(self):
        smoke = openways.OpenWaysSmoke()
        before = self.proof()["current"]
        smoke.current_pids = {"42"}
        smoke.leave_hub = Mock()
        smoke.wait_label = Mock()
        smoke.launch = Mock()
        smoke.enter_hub = Mock(return_value={**before, "sessionId": "hub-new-session"})
        with self.assertRaisesRegex(AssertionError, "new app process"):
            smoke.cold_hub(before, 0, "restored")
        smoke.launch.side_effect = lambda **_: setattr(smoke, "current_pids", {"43"})
        smoke.enter_hub.return_value = {**before, "sessionId": "hub-new-session", "terraceErrand": 0}
        with self.assertRaisesRegex(AssertionError, "changed quest"):
            smoke.cold_hub(before, 0, "restored")

    def test_repeated_interaction_requires_visible_reply_and_a_newer_draw(self):
        smoke = openways.OpenWaysSmoke()
        old = {**self.proof()["current"], "terraceErrand": 3}
        new = {**old, "renderedFrames": old["renderedFrames"] + 1}
        smoke.tap = Mock()
        smoke.tree = Mock(side_effect=[("", [], ["TERRACE PROVISIONS COMPLETE."]),
                                       ("", [], ["Your terrace delivery is recorded."])])
        smoke.clock_calibration = {"android_ms": 1000, "host_mid_s": 10, "rtt_ms": 2}
        observations = []

        def observe(predicate, *_, **__):
            if not observations:
                observations.append(old)
                return old
            smoke.last_hub_observation = {"proof": {"rendered": {"at": 1002}}}
            self.assertFalse(predicate(old), "Old stage-3 frame cannot acknowledge a repeated interaction")
            self.assertTrue(predicate(new))
            return new

        smoke.wait_hub_frame = observe
        with patch.object(openways.time, "monotonic", return_value=10), patch.object(openways.time, "sleep"):
            result = smoke.interact("Care House", 1, 3, "Your terrace delivery is recorded.", old["sessionId"])
        self.assertEqual(result, new)
        smoke.tap.assert_called_once_with("Interact with Care House")
        self.assertEqual(smoke.tree.call_count, 2)


class MapScrollTests(unittest.TestCase):
    def node(self, **attributes):
        return ET.Element("node", attributes)

    def test_map_swipe_uses_observed_native_bounds_then_returns_observed_control(self):
        smoke = openways.OpenWaysSmoke()
        smoke.device = Mock()
        smoke.device.window_size.return_value = (480, 960)
        smoke.device.app_current.return_value = {"package": native.PACKAGE}
        container = self.node(scrollable="true", bounds="[20,100][460,900]", **{"class": "android.view.View"})
        offscreen = self.node(text="Travel to Latchford", enabled="false", bounds="[40,980][440,1120]")
        visible = self.node(text="Travel to Latchford", enabled="false", bounds="[40,500][440,640]")
        smoke.tree = Mock(side_effect=[("", [container, offscreen], []), ("", [container, visible], [])])
        with patch.object(openways.time, "sleep"):
            _, found = smoke.scroll_to_label("Travel to Latchford")
        self.assertIs(found, visible)
        self.assertEqual(found.get("enabled"), "false", "Finding a disabled route does not activate it")
        smoke.device.swipe.assert_called_once_with(240, 756, 240, 276, duration=.3)
        smoke.device.click.assert_not_called()
        self.assertEqual(smoke.report["map_scrolls"][0]["bounds"], [20, 100, 460, 900])

    def test_map_scroll_rejects_unobserved_viewport_or_background_app(self):
        smoke = openways.OpenWaysSmoke()
        smoke.device = Mock()
        smoke.device.window_size.return_value = (480, 960)
        smoke.device.app_current.return_value = {"package": native.PACKAGE}
        smoke.tree = Mock(return_value=("", [], []))
        with self.assertRaisesRegex(AssertionError, "No observed native scroll container"):
            smoke.scroll_to_label("Travel to Latchford")
        smoke.device.app_current.return_value = {"package": "launcher"}
        with self.assertRaisesRegex(AssertionError, "foreground"):
            smoke.scroll_to_label("Travel to Latchford")
        smoke.device.swipe.assert_not_called()

    def test_negative_coordinates_remain_offscreen_and_are_not_mirrored(self):
        smoke = openways.OpenWaysSmoke()
        smoke.device = Mock()
        smoke.device.window_size.return_value = (480, 960)
        smoke.device.app_current.return_value = {"package": native.PACKAGE}
        container = self.node(scrollable="true", bounds="[20,100][460,900]")
        negative = self.node(text="Close world map", bounds="[40,-50][440,90]")
        visible = self.node(text="Close world map", bounds="[40,120][440,260]")
        self.assertEqual(smoke.bounds(negative), (40, -50, 440, 90))
        self.assertIsNone(smoke.bounds(self.node(bounds="junk[40,50][440,90]")))
        smoke.tree = Mock(side_effect=[("", [container, negative], []), ("", [container, visible], [])])
        with patch.object(openways.time, "sleep"):
            _, found = smoke.scroll_to_label("Close world map", direction="up")
        self.assertIs(found, visible)
        smoke.device.swipe.assert_called_once_with(240, 276, 240, 756, duration=.3)

    def test_visible_target_still_requires_game_foreground(self):
        smoke = openways.OpenWaysSmoke()
        smoke.device = Mock()
        smoke.device.window_size.return_value = (480, 960)
        smoke.device.app_current.return_value = {"package": "launcher"}
        target = self.node(text="Travel to Latchford", bounds="[40,500][440,640]")
        smoke.tree = Mock(return_value=("", [target], []))
        with self.assertRaisesRegex(AssertionError, "foreground"):
            smoke.scroll_to_label("Travel to Latchford")


if __name__ == "__main__":
    unittest.main()
