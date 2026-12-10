"""No-device adversarial contracts for same-earned-save continuity and reporting."""
import ast
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest.mock import Mock, patch


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


retained = load("retained_way03_contracts", "android-retained-way03-smoke.py")
fixtures = load("retained_way03_fixtures", "test_android_way03_millmere_smoke.py")
qa = retained.qa


def start():
    return fixtures.river(tick=0, distance=0, x=0, vx=0, speed=0, heading=0,
                          cargo=0, used=[], contactCooldown=0)["current"]


def fresh():
    before = start()
    after = {**copy.deepcopy(before), "sessionId": "way03-new-scene"}
    observation = {"kind": "river", "pid": "43", "proof": fixtures.proof(after, at=2000), "android_now_high": 2010}
    return before, after, observation


def history():
    host = fixtures.host()
    host.report["reedbank_kitchen"]["original_world_evidence_sha256"] = qa.world.reedbank.prior_world_digest(host.report)
    with patch.object(qa.time, "monotonic", return_value=1550):
        continuation = qa.Continuation(host)
    prior, extra = host.report, continuation.report
    prior.update(status="failed", errors=[retained.ORIGINAL_ERROR, "Incomplete same-APK earned WAY03/Millmere native acceptance"], crash_lines=[])
    prior["apk_sha256"] = prior["reedbank_kitchen"]["apk_sha256"] = retained.APK_SHA
    extra.update(status="failed", atlas=[{"name": "river-00-earned-reedbank"}],
        samples=[{"pid": "42", "proof": fixtures.proof(start()), "android_now_high": 1100}],
        inputs=[{"kind": "tap", "label": "Explore the world map"}, {"kind": "tap", "label": "Travel to Millmere"}])
    extra["river"].update(status="failed", attempts=1)
    prior["reedbank_kitchen"]["original_world_evidence_sha256"] = qa.world.reedbank.prior_world_digest(prior)
    extra["original_prefix_sha256"] = qa.prefix_digest(prior)
    audit = {"riverFailureBoundary": {"originalErrors": copy.deepcopy(prior["errors"]),
        "expectedSavedFields": {key: start()[key] for key in qa.RIVER_SAVED}, "initialReceiptPid": "42",
        "originalSessionId": start()["sessionId"], "originalPhysicalInputs": copy.deepcopy(extra["inputs"]),
        "retainedAtlas": copy.deepcopy(extra["atlas"])},
        "acceptedSubscopes": {"originalWorld": {"semanticPrefixSha256": qa.world.reedbank.prior_world_digest(prior)},
            "kitchen": {"semanticWorldKitchenSha256": qa.prefix_digest(prior)}}}
    return prior, audit


class SameEarnedSaveContracts(unittest.TestCase):
    def test_exact_fresh_state_requires_new_pid_and_renderer(self):
        before, after, observation = fresh()
        retained.require_retained_frame(before, after, {"42"}, {"43"}, observation, 1500)
        for old, new, state in [({"43"}, {"43"}, after), ({"42"}, set(), after),
                                ({"42"}, {"43"}, {**after, "sessionId": before["sessionId"]})]:
            with self.subTest(old=old, new=new), self.assertRaises(AssertionError):
                retained.require_retained_frame(before, state, old, new, observation, 1500)

    def test_every_exposed_saved_field_is_compared_before_resume(self):
        for field in qa.RIVER_SAVED:
            before, after, observation = fresh()
            value = after[field]
            after[field] = value + [30001] if isinstance(value, list) else value + "x" if isinstance(value, str) else value + 1
            observation["proof"] = fixtures.proof(after, at=2000)
            with self.subTest(field=field), self.assertRaises(AssertionError):
                retained.require_retained_frame(before, after, {"42"}, {"43"}, observation, 1500)

    def test_old_clock_unbound_state_held_input_and_wrong_pid_are_rejected(self):
        for change in ("old-clock", "state", "input", "pid", "stale", "first-draw"):
            before, after, observation = fresh()
            boundary = 1500
            if change == "old-clock":
                boundary = 2000
            elif change == "state":
                after["renderedFrames"] += 1
            elif change == "input":
                after["input"] = [0, .5]
                observation["proof"] = fixtures.proof(after, at=2000)
            elif change == "pid":
                observation["pid"] = "42"
            elif change == "stale":
                observation["android_now_high"] = 5001
            else:
                after["rendered"] = after["renderedFrames"] = 1
                observation["proof"] = fixtures.proof(after, at=2000)
            with self.subTest(change=change), self.assertRaises(AssertionError):
                retained.require_retained_frame(before, after, {"42"}, {"43"}, observation, boundary)

    def test_original_failed_report_is_validated_without_clearing_its_failure(self):
        prior, audit = history()
        before = copy.deepcopy(prior)
        retained.validate_historical_boundary(prior, audit)
        self.assertEqual(prior, before)
        self.assertEqual(prior["status"], "failed")
        self.assertEqual(prior["river_millmere"]["river"]["checks"], [])

    def test_rewritten_failure_incomplete_prefix_and_prior_resume_are_rejected(self):
        for change in ("status", "errors", "crash", "gate", "duration", "resume", "digest", "saved"):
            prior, audit = history()
            if change == "status": prior["status"] = "passed"
            elif change == "errors": prior["errors"] = []
            elif change == "crash": prior["crash_lines"] = ["FATAL EXCEPTION"]
            elif change == "gate": prior["checks"].pop()
            elif change == "duration": prior["reedbank_kitchen"]["duration_s"] = 901
            elif change == "resume": prior["river_millmere"]["inputs"].append({"kind": "tap", "label": "Resume voyage"})
            elif change == "digest": prior["river_millmere"]["original_prefix_sha256"] = "0" * 64
            else: prior["river_millmere"]["samples"][0]["proof"]["current"]["hull"] = 2
            with self.subTest(change=change), self.assertRaises(AssertionError):
                retained.validate_historical_boundary(prior, audit)

    def test_reuses_world_ui_helpers_without_reporting_a_new_prefix(self):
        host = retained.RetainedSmoke()
        for name in ("android_upper", "foreground", "scroll_to_label"):
            self.assertTrue(callable(getattr(host, name)))
        self.assertEqual(host.report["scope"], retained.SCOPE)
        self.assertNotIn("journey_attempts", host.report)
        self.assertNotIn("reedbank_kitchen", host.report)

    def test_install_reset_are_rejected_before_connection(self):
        fake = types.SimpleNamespace(connect=Mock())
        for skip, reset in (("0", "0"), ("1", "1"), ("", "")):
            with patch.dict("sys.modules", {"uiautomator2": fake}), patch.dict(retained.os.environ,
                    {"MADGER_ANDROID_SKIP_INSTALL": skip, "MADGER_ANDROID_RESET": reset}):
                with self.subTest(skip=skip, reset=reset), self.assertRaisesRegex(AssertionError, "forbids install or reset"):
                    retained.RetainedSmoke().prepare()
        fake.connect.assert_not_called()

    def test_actual_android_tilde_path_is_package_matched_monolithic_and_safe(self):
        package = "com.madgercoin.preview"
        actual = "/data/app/~~uov9iZh4Hr8vr0mMv07rQA==/com.madgercoin.preview-uaZILWJLpb8F3GUeKkor8g==/base.apk"
        self.assertEqual(retained.installed_apk_path("package:" + actual, package), actual)
        for output in ("package:" + actual.replace(package, "other.package"),
                       "package:" + actual + "\npackage:" + actual.replace("base.apk", "split.apk"),
                       "package:" + actual.replace("base.apk", "../base.apk"),
                       "package:" + actual + "; id", "missing package"):
            with self.subTest(output=output), self.assertRaises(AssertionError):
                retained.installed_apk_path(output, package)

    def test_retained_run_never_calls_original_prefix_run_or_prepare(self):
        host = retained.RetainedSmoke()
        host.prepare = Mock()
        host.launch = Mock()
        host.current_pids, host.clock_calibration, host.log = {"43"}, {"valid": True}, Mock()
        host.log.poll.return_value = None
        with patch.object(qa.world.WorldJourneySmoke, "run", side_effect=AssertionError("prefix replay forbidden")), \
             patch.object(native := retained.native.Smoke, "prepare", side_effect=AssertionError("fresh install forbidden")), \
             patch.object(retained, "RetainedContinuation") as continuation:
            host.run()
        continuation.return_value.run.assert_called_once()
        host.launch.assert_called_once_with(cold=True)

    def test_no_private_profile_seed_or_install_mutation_api(self):
        source = Path(retained.__file__).read_text(encoding="utf-8")
        tree = ast.parse(source)
        for node in ast.walk(tree):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                self.assertNotIn(node.func.attr, {"evaluate", "addInitScript", "setItem", "departRiver", "finishRiverJourney"})
                if node.func.attr == "adb":
                    values = [arg.value for arg in node.args if isinstance(arg, ast.Constant)]
                    self.assertNotIn("install", values)
                    self.assertNotIn("clear", values)
                    self.assertNotIn("run-as", values)
        self.assertNotIn("localStorage", source)
        self.assertNotIn("riverObstacles", source)

    def test_finish_uses_actual_new_surface_markers_and_preserves_crash_failure(self):
        for crash in (False, True):
            host = retained.RetainedSmoke()
            host.pids = {"42"}
            host.validate_scope = Mock()
            lines = [fixtures.line(fixtures.river()), fixtures.line(fixtures.river()),
                     fixtures.line(fixtures.millmere(), marker=qa.SETTLEMENT_MARKER),
                     fixtures.line(fixtures.millmere(), marker=qa.SETTLEMENT_MARKER)]
            if crash:
                lines.append("12-10 10:20:30.999 42 99 E ReactNativeJS: actual error\n")
            with tempfile.TemporaryDirectory() as folder, patch.object(retained.native, "OUT", Path(folder)):
                (Path(folder) / "logcat.txt").write_text("".join(lines), encoding="utf-8")
                host.finish()
                self.assertEqual(host.report["status"], "failed" if crash else "passed")
                self.assertEqual(host.report["native_surface_log_receipts"], {"river": 2, "millmere": 2})
                self.assertNotIn("authored_pbr_render_metrics", host.report)

    def test_finish_retains_malformed_object_errors_and_does_not_accept_partial_line(self):
        for payload in (None, [], {"current": []}):
            host = retained.RetainedSmoke()
            host.pids = {"42"}
            host.validate_scope = Mock()
            host.report["errors"] = ["original failed operation"]
            lines = fixtures.line(payload, marker=qa.SETTLEMENT_MARKER) + fixtures.line(fixtures.river()).rstrip("\n")
            with tempfile.TemporaryDirectory() as folder, patch.object(retained.native, "OUT", Path(folder)):
                (Path(folder) / "logcat.txt").write_text(lines, encoding="utf-8")
                host.finish()
                self.assertEqual(host.report["status"], "failed")
                self.assertEqual(host.report["errors"][0], "original failed operation")
                self.assertTrue(any("Malformed actual millmere" in error for error in host.report["errors"]))
                self.assertEqual(host.report["native_surface_log_receipts"], {"river": 0, "millmere": 0})
                self.assertTrue((Path(folder) / "report.json").is_file())


if __name__ == "__main__":
    unittest.main()
