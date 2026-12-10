"""No-device contracts for retained-save observation and held-state diagnostics."""
import copy
import importlib.util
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


diagnostic = load("helm_diagnostic_contracts", "android-river-helm-diagnostic.py")
fixtures = load("helm_diagnostic_fixtures", "test_android_way03_millmere_smoke.py")
qa = diagnostic.qa


def state(**updates):
    values = dict(mode="paused", tick=402, distance=0, x=0, vx=0, speed=0, heading=0,
                  cargo=0, used=[], contactCooldown=0, sessionId="way03-new-scene")
    values.update(updates)
    return fixtures.river(**values)["current"]


def observation(value, at=2000, pid="43"):
    return {"kind": "river", "pid": pid, "proof": fixtures.proof(value, at=at), "android_now_high": at+10}


def expected():
    before = state(tick=0)
    return {key: before[key] for key in qa.RIVER_SAVED}


class ObservedInitialState(unittest.TestCase):
    def test_unknown_persisted_tick_is_observed_and_not_invented(self):
        for tick in (0, 322, 402, 1500):
            value = state(tick=tick)
            diagnostic.require_observed_start(value, observation(value), expected(), {"42"}, {"way03-old-scene"}, {"43"}, 1500)
        self.assertEqual(set(diagnostic.KNOWN_FIELDS), set(qa.RIVER_SAVED)-{"tick"})

    def test_every_known_saved_field_remains_exact(self):
        for field in diagnostic.KNOWN_FIELDS:
            value = state()
            original = value[field]
            value[field] = original + [30001] if isinstance(original, list) else original+"x" if isinstance(original, str) else original+1
            with self.subTest(field=field), self.assertRaises(AssertionError):
                diagnostic.require_observed_start(value, observation(value), expected(), {"42"}, {"way03-old-scene"}, {"43"}, 1500)

    def test_new_pid_session_clock_and_zero_input_are_required(self):
        for change in ("pid", "session", "input", "old-time", "stale", "unbound"):
            value = state()
            item = observation(value)
            boundary = 1500
            if change == "pid": item["pid"] = "42"
            elif change == "session": value["sessionId"] = "way03-old-scene"; item = observation(value)
            elif change == "input": value["input"] = [0, -1]; item = observation(value)
            elif change == "old-time": boundary = 2000
            elif change == "stale": item["android_now_high"] = 5001
            else: value["tick"] += 1
            with self.subTest(change=change), self.assertRaises(AssertionError):
                diagnostic.require_observed_start(value, item, expected(), {"42"}, {"way03-old-scene"}, {"43"}, boundary)


class HeldCaptureEvidence(unittest.TestCase):
    def pair(self):
        first = state(mode="running", input=[0, .97], tick=500, speed=3, distance=2)
        after = {**copy.deepcopy(first), "tick": 630, "speed": 5, "distance": 8,
                 "renderedFrames": first["renderedFrames"]+20, "rendered": first["rendered"]+20}
        return observation(first), observation(after, at=2500)

    def test_physics_advancement_is_allowed_with_same_real_held_input(self):
        first, after = self.pair()
        diagnostic.require_held_bracket(first, after, [0, .97], 2400)

    def test_swapped_pid_session_run_input_and_late_or_repeated_draw_are_rejected(self):
        for change in ("pid", "sessionId", "runId", "input", "time", "renderedFrames", "mode"):
            before, after = self.pair()
            if change == "pid": after["pid"] = "44"
            elif change == "time": after["proof"]["rendered"]["at"] = 2200
            else:
                new = "way03-other" if change == "sessionId" else "expedition-other" if change == "runId" else [0, -1] if change == "input" else 320 if change == "renderedFrames" else "paused"
                fixtures.mutate_both(after["proof"], change, new)
            with self.subTest(change=change), self.assertRaises(AssertionError):
                diagnostic.require_held_bracket(before, after, [0, .97], 2400)

    def test_actual_held_xml_requires_same_visible_enabled_helm_bounds(self):
        xml = '<hierarchy><node text="" content-desc="Proportional river helm" package="'+diagnostic.native.PACKAGE+'" enabled="true" visible-to-user="true" bounds="[8,768][472,870]"/></hierarchy>'
        self.assertEqual(diagnostic.visible_helm_xml(xml, True)["bounds"], diagnostic.OLD_BOUNDS)
        for bad in (xml.replace('enabled="true"', 'enabled="false"'),
                    xml.replace('[8,768]', '[8,767]'), xml.replace('visible-to-user="true"', 'visible-to-user="false"'),
                    xml.replace(diagnostic.native.PACKAGE, 'other.package'), xml.replace('</hierarchy>', xml[11:])):
            with self.assertRaises((AssertionError, diagnostic.ET.ParseError)):
                diagnostic.visible_helm_xml(bad, True)

    def test_power_gate_failure_captures_held_state_before_unconditional_release(self):
        host = types.SimpleNamespace(started=diagnostic.time.monotonic(), report={}, mark=Mock(),
                                     device=types.SimpleNamespace(touch=types.SimpleNamespace(up=Mock())))
        events = []
        host.timed = lambda name, call: (events.append(name), call())[1]
        run = diagnostic.Diagnostic(host)
        paused = state()
        running = state(mode="running", tick=450, input=[0, -1])
        neutral = state(mode="running", tick=470, input=[0, 0])
        run.capture = Mock(return_value=paused)
        run.resume_river = Mock(return_value=running)
        run.control = Mock(return_value=tuple(diagnostic.OLD_BOUNDS))
        run.foreground = Mock()
        run.touch = Mock()
        host.android_upper = Mock(return_value=2000)
        run.last = {"river": observation(running)}
        run.fresh_after = Mock(side_effect=[running, running, neutral])
        def release(centre, session):
            run.pointer_held = False
            return neutral
        run.release = Mock(side_effect=release)
        run.wait = Mock(side_effect=AssertionError("unchanged 2-second throttle gate failed"))
        run.read = Mock(return_value=running)
        run.held_capture = Mock(side_effect=lambda name, value, expected_input: (events.append(name), value)[1])
        with self.assertRaisesRegex(AssertionError, "2-second throttle"):
            run.experiment(paused)
        self.assertEqual(events[-2:], ["diagnostic-held-failure", "diagnostic-cleanup-touch:up"])
        host.device.touch.up.assert_called_once_with(240, 819)
        self.assertTrue(run.report["cleanup_release"]["completed"])

    def test_successful_up_followed_by_observer_failure_is_no_longer_held(self):
        host = types.SimpleNamespace(started=diagnostic.time.monotonic(), report={},
            device=types.SimpleNamespace(touch=types.SimpleNamespace(up=Mock())), android_upper=Mock(return_value=2000))
        host.timed = lambda name, call: call()
        run = diagnostic.Diagnostic(host)
        run.pointer_held = True
        run.fresh_after = Mock(side_effect=AssertionError("neutral observation failed after UP"))
        with self.assertRaisesRegex(AssertionError, "after UP"):
            run.release([240, 819], "way03-new-scene")
        self.assertFalse(run.pointer_held)
        self.assertEqual(run.report["inputs"][0]["kind"], "touch:up")
        host.device.touch.up.assert_called_once_with(240, 819)

    def test_stale_observer_retains_labelled_raw_held_image_without_pass_claim(self):
        host = types.SimpleNamespace(started=diagnostic.time.monotonic(), report={})
        run = diagnostic.Diagnostic(host)
        run.read = Mock(side_effect=AssertionError("stale native receipt"))
        with tempfile.TemporaryDirectory() as folder, patch.object(diagnostic.native, "OUT", Path(folder)):
            def capture(name):
                (Path(folder)/(name+".png")).write_bytes(b"raw captured image fixture")
                (Path(folder)/(name+".xml")).write_text("<hierarchy/>", encoding="utf-8")
            host.capture = Mock(side_effect=capture)
            run.fail_held_capture("diagnostic-held-failure", "way03-new-scene")
            host.capture.assert_called_once_with("diagnostic-held-failure-unvalidated")
            self.assertIn("no pass claim", run.report["unvalidated_held_failure_image"]["meaning"])
            self.assertEqual(run.report["status"], "running")
            self.assertEqual(run.report["held_captures"], {})

    def test_diagnostic_local_clock_does_not_borrow_setup_or_accept_late_gate(self):
        host = types.SimpleNamespace(started=10, report={})
        run = diagnostic.Diagnostic(host)
        with patch.object(diagnostic.time, "monotonic", return_value=130):
            with self.assertRaises(AssertionError): run.remaining()
        run.phase, run.started, run.deadline = "diagnostic", 20, 110
        with patch.object(diagnostic.time, "monotonic", return_value=25):
            with self.assertRaises(AssertionError): run.remaining(deadline=24, operation="2-second gate")
        with patch.object(diagnostic.time, "monotonic", return_value=110):
            with self.assertRaises(AssertionError): run.remaining()


class DiagnosticOnlyFinish(unittest.TestCase):
    def test_river_only_completed_log_is_valid_but_no_voyage_acceptance_is_claimed(self):
        host = diagnostic.DiagnosticSmoke()
        host.pids = {"42"}
        host.validate_scope = Mock()
        with tempfile.TemporaryDirectory() as folder, patch.object(diagnostic.native, "OUT", Path(folder)):
            (Path(folder)/"logcat.txt").write_text(fixtures.line(fixtures.river())*2, encoding="utf-8")
            host.finish()
            self.assertEqual(host.report["status"], "passed")
            self.assertEqual(host.report["scope"], diagnostic.SCOPE)
            self.assertEqual(host.report["native_surface_log_receipts"], {"river": 2})
            self.assertNotIn("river_millmere", host.report)

    def test_finish_keeps_original_failure_crash_and_malformed_receipt_errors(self):
        host = diagnostic.DiagnosticSmoke()
        host.pids = {"42"}
        host.validate_scope = Mock()
        host.report["errors"] = ["original gate failure"]
        with tempfile.TemporaryDirectory() as folder, patch.object(diagnostic.native, "OUT", Path(folder)):
            lines = fixtures.line([]) + fixtures.line(fixtures.river()).rstrip("\n") + "\n12-10 10:20:30.999 42 99 E ReactNativeJS: actual error\n"
            (Path(folder)/"logcat.txt").write_text(lines, encoding="utf-8")
            host.finish()
            self.assertEqual(host.report["status"], "failed")
            self.assertEqual(host.report["errors"][0], "original gate failure")
            self.assertTrue(any("Malformed actual river" in item for item in host.report["errors"]))
            self.assertTrue(host.report["crash_lines"])


if __name__ == "__main__":
    unittest.main()
