"""No-device contracts for captured Android helm input and its bounded evidence."""
import copy
import importlib.util
import io
from pathlib import Path
import types
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location("helm_existing_fixtures", Path(__file__).with_name("test_android_way03_millmere_smoke.py"))
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
qa = fixtures.qa
BOUNDS = [8, 768, 472, 870]


class Harness:
    def __init__(self, delays=(.05, .05, .05), failure=None):
        self.now, self.calls, self.reads = 0, [], 0
        self.delays, self.failure, self.states = delays, failure, []
        self.c = c = object.__new__(qa.Continuation)
        c.kind, c.started, c.deadline = "river", 0, 300
        c.report = {"inputs": [], "samples": [], "river": {"helm_receipts": {}}, "entry_readiness": []}
        c.host = types.SimpleNamespace(current_pids={"42"}, android_upper=lambda: int(1000 + self.now * 1000),
            timed=lambda name, action: action(), device=types.SimpleNamespace(touch=types.SimpleNamespace(
                down=lambda *p: self.dispatch("down", p), move=lambda *p: self.dispatch("move", p),
                up=lambda *p: self.dispatch("up", p))))
        self.before = fixtures.river(mode="running", distance=0, tick=1, x=0, vx=0, speed=0,
                                     cargo=0, used=[])["current"]
        self.publish(self.before)
        c.read = self.read

    def clock(self):
        return self.now

    def sleep(self, duration):
        self.now += duration

    def dispatch(self, action, point):
        self.calls.append((action, list(point)))
        self.now += self.delays[0 if action == "down" else 1] if action != "up" else 0
        if self.failure == action:
            raise RuntimeError("injected " + action + " failure")

    def publish(self, state):
        state["rendered"] = state["renderedFrames"]
        item = {"kind": "river", "pid": next(iter(self.c.host.current_pids)),
            "proof": fixtures.proof(state, int(1000 + self.now * 1000)),
            "android_now_high": int(1000 + self.now * 1000) + 2}
        self.c.last = {"river": item}
        self.c.report["samples"].append(copy.deepcopy(item))
        return state

    def read(self, session=None, excluded=None):
        self.reads += 1
        self.now += self.delays[2]
        value = self.states.pop(0) if self.states else {
            **self.before, "renderedFrames": self.before["renderedFrames"] + self.reads,
            "input": [0, .978687]}
        if isinstance(value, Exception):
            raise value
        self.publish(value)
        return qa.validate_river(self.c.last["river"]["proof"],
            self.c.last["river"]["android_now_high"], session, self.before["runId"])

    def run_setup(self):
        c = self.c
        c.begin_river = Mock(return_value={**self.before, "mode": "paused"})
        c.capture, c.checked, c.foreground, c.tap = Mock(), Mock(), Mock(), Mock()
        c.resume_river = Mock(return_value=self.before)
        c.control = Mock(return_value=BOUNDS)
        self.states = [self.before]

    def acquire(self, bounds=BOUNDS):
        with patch.object(qa.time, "monotonic", self.clock), patch.object(qa.time, "sleep", self.sleep):
            return self.c.acquire_helm(bounds, self.before)


class AcquisitionContracts(unittest.TestCase):
    def test_centre_capture_then_target_retains_real_inputs_and_receipt(self):
        h = Harness()
        state = h.acquire()
        self.assertEqual(h.calls, [("down", [240, 819]), ("move", [240, 769])])
        self.assertGreater(state["input"][1], .8)
        record = h.c.report["river"]["helm_acquisitions"][0]
        self.assertEqual(record["input_indices"], [0, 1])
        self.assertAlmostEqual(record["duration_s"], .15)
        self.assertEqual(record["before"]["proof"]["current"], h.before)
        self.assertEqual(record["receipt"], h.c.last["river"])

    def test_both_dispatches_consume_the_same_two_second_interval(self):
        self.assertAlmostEqual(Harness(delays=(.7, .7, .5)).acquire()["input"][1], .978687)
        for delays, expected_calls, expected_reads in (
                ((2, .05, .05), ["down"], 0),
                ((1.1, 1, .05), ["down", "move"], 0),
                ((.4, .4, 1.2), ["down", "move"], 1)):
            h = Harness(delays=delays)
            with self.subTest(delays=delays), self.assertRaises(AssertionError):
                h.acquire()
            self.assertEqual([kind for kind, _ in h.calls], expected_calls)
            self.assertEqual(h.reads, expected_reads)
            self.assertNotIn("helm_acquisitions", h.c.report["river"])

    def test_scope_deadline_is_not_extended_by_acquisition(self):
        h = Harness(delays=(.4, .4, .4))
        h.c.deadline = 1
        with self.assertRaisesRegex(AssertionError, "separate 300-second"):
            h.acquire()
        self.assertEqual(h.c.deadline, 1)
        self.assertNotIn("helm_acquisitions", h.c.report["river"])

    def test_zero_brake_boundary_power_and_old_frame_cannot_qualify(self):
        for update in ({"input": [0, 0]}, {"input": [0, -1]}, {"input": [0, .8]},
                       {"renderedFrames": 320, "input": [0, 1]}):
            h = Harness()
            h.states = [{**h.before, "renderedFrames": 321, **update}] * 100
            with self.subTest(update=update), self.assertRaises(AssertionError):
                h.acquire()
            self.assertEqual(len(h.calls), 2)  # No retry or extra control input.
            self.assertNotIn("helm_acquisitions", h.c.report["river"])

    def test_repeated_real_read_binds_canonical_proof_and_current_freshness(self):
        h = Harness()
        h.c.last = {}
        h.c.report["samples"] = []
        h.c.report["validation_candidates"] = []
        h.c.run_id = h.before["runId"]
        h.c.host.clock_calibration = True
        h.c.host.log = Mock()
        h.c.host.log.poll.return_value = None
        raw = fixtures.line(fixtures.proof(h.before)).encode()
        with patch.object(qa.time, "monotonic", h.clock), patch.object(qa.Path, "open", lambda *a, **k: io.BytesIO(raw)):
            h.now = .002
            qa.Continuation.read(h.c, h.before["sessionId"])
            h.now = .102
            h.before = qa.Continuation.read(h.c, h.before["sessionId"])
        self.assertEqual(len(h.c.report["samples"]), 1)
        canonical, repeated = h.c.report["samples"][0], copy.deepcopy(h.c.last["river"])
        self.assertNotEqual(canonical["android_now_high"], repeated["android_now_high"])
        self.assertEqual(canonical["proof"], repeated["proof"])
        h.acquire()
        report = completed_acquisitions(h)
        self.assertEqual(qa.validate_helm_acquisitions(report, 100), 100)
        report["river"]["helm_acquisitions"][0]["before"]["android_now_high"] = 4000
        with self.assertRaisesRegex(AssertionError, "stale"):
            qa.validate_helm_acquisitions(report, 100)

    def test_non_neutral_baseline_cannot_dispatch(self):
        h = Harness()
        h.before = {**h.before, "input": [0, 1]}
        h.publish(h.before)
        with self.assertRaisesRegex(AssertionError, "neutral"):
            h.acquire()
        self.assertEqual(h.calls, [])

    def test_positive_draw_at_move_boundary_cannot_qualify(self):
        h = Harness()
        after = {**h.before, "renderedFrames": 321, "input": [0, 1]}
        def old_positive(*args):
            h.c.last = {"river": {"proof": fixtures.proof(after, 1100)}}
            return after
        h.c.read = old_positive
        with self.assertRaises(AssertionError):
            h.acquire()
        self.assertEqual(len(h.calls), 2)
        self.assertNotIn("helm_acquisitions", h.c.report["river"])

    def test_outer_release_owns_down_move_and_observer_failures(self):
        for failure in ("down", "move", "read"):
            h = Harness(failure=None if failure == "read" else failure)
            h.run_setup()
            if failure == "read":
                h.states.append(RuntimeError("injected read failure"))
            with patch.object(qa.time, "monotonic", h.clock), patch.object(qa.time, "sleep", h.sleep):
                with self.subTest(failure=failure), self.assertRaisesRegex(RuntimeError, "injected"):
                    h.c.run_river()
            self.assertEqual(h.calls[-1], ("up", [240, 819]))
            self.assertEqual(sum(kind == "up" for kind, _ in h.calls), 1)
            self.assertNotIn("helm_acquisitions", h.c.report["river"])

    def test_post_dispatch_scope_expiry_still_releases(self):
        h = Harness(delays=(300, 0, 0))
        h.run_setup()
        with patch.object(qa.time, "monotonic", h.clock), patch.object(qa.time, "sleep", h.sleep):
            with self.assertRaisesRegex(AssertionError, "separate 300-second"):
                h.c.run_river()
        self.assertEqual(h.calls, [("down", [240, 819]), ("up", [240, 819])])

    def test_real_cold_branch_reacquires_at_its_new_visible_centre(self):
        h = Harness()
        h.run_setup()
        cold_bounds = [20, 720, 460, 820]
        h.c.control.side_effect = [BOUNDS, cold_bounds]
        mid = {**h.before, "distance": 250, "tick": 5000, "renderedFrames": 500, "input": [0, 1]}
        paused = {**mid, "mode": "paused", "input": [0, 0], "renderedFrames": 501}
        cold = {**paused, "sessionId": "way03-cold-scene", "renderedFrames": 30}
        resumed = {**cold, "mode": "running", "tick": 5001}
        h.c.resume_river.side_effect = [h.before, resumed]
        def restore(state, name):
            h.c.host.current_pids = {"99"}
            h.before = resumed
            h.c.report["river"]["cold_recoveries"] = [{"before": state, "after": cold}]
            h.publish(resumed)
            return cold
        h.c.cold_river = restore
        h.states = [h.before, {**h.before, "renderedFrames": 321, "input": [0, .978687]},
                    mid, paused, {**resumed, "renderedFrames": 31, "input": [0, .978687]},
                    RuntimeError("stop after the tested cold acquisition")]
        with patch.object(qa.time, "monotonic", h.clock), patch.object(qa.time, "sleep", h.sleep):
            with self.assertRaisesRegex(RuntimeError, "stop after"):
                h.c.run_river()
        self.assertEqual([point for kind, point in h.calls if kind == "down"], [[240, 819], [240, 770]])
        self.assertEqual(h.calls[-1], ("up", [240, 770]))
        self.assertEqual(len(h.c.report["river"]["helm_acquisitions"]), 2)
        self.assertEqual(qa.validate_helm_acquisitions(h.c.report, 2), 2)


def completed_acquisitions(h=None):
    if h is None:
        h = Harness()
        h.acquire()
    h.now = 10
    h.c.host.current_pids = {"99"}
    h.before = {**h.before, "sessionId": "way03-cold-scene", "distance": 250, "tick": 5000}
    h.publish(h.before)
    h.acquire()
    for i in range(98):
        h.c.report["inputs"].append({"kind": "touch:move", "scope": "river",
                                    "point": [240, 769], "elapsed_s": 11 + i})
    return copy.deepcopy(h.c.report)


class AcquisitionEvidenceContracts(unittest.TestCase):
    def test_neutral_downs_are_separate_from_exact_target_count(self):
        report = completed_acquisitions()
        self.assertEqual(qa.validate_helm_acquisitions(report, 100), 100)
        with self.assertRaisesRegex(AssertionError, "inflate"):
            qa.validate_helm_acquisitions(report, 102)

    def test_missing_duplicate_or_extra_capture_cannot_pass(self):
        for fault in ("missing", "duplicate", "extra", "nonadjacent"):
            report = completed_acquisitions()
            records = report["river"]["helm_acquisitions"]
            if fault == "missing":
                records.pop()
            elif fault == "duplicate":
                records[1] = copy.deepcopy(records[0])
            elif fault == "extra":
                report["inputs"].append(copy.deepcopy(report["inputs"][0]))
            else:
                records[0]["input_indices"][1] = 3
            with self.subTest(fault=fault), self.assertRaises(AssertionError):
                qa.validate_helm_acquisitions(report, 100)

    def test_edge_down_wrong_move_and_extended_or_unbound_clock_fail(self):
        for fault in ("edge", "move", "duration", "limit", "start", "bounds", "dispatch"):
            report = completed_acquisitions()
            record = report["river"]["helm_acquisitions"][0]
            if fault == "edge":
                report["inputs"][0]["point"] = [240, 769]
            elif fault == "move":
                report["inputs"][1]["point"] = [240, 819]
            elif fault == "duration":
                record["duration_s"] = 2
            elif fault == "limit":
                record["limit_s"] = 3
            elif fault == "start":
                record["started_elapsed_s"] = 1
            elif fault == "bounds":
                record["bounds"] = [8, 768, 8, 870]
            else:
                record["move_boundary_android"] = record["receipt"]["proof"]["rendered"]["at"]
            with self.subTest(fault=fault), self.assertRaises(AssertionError):
                qa.validate_helm_acquisitions(report, 100)

    def test_receipt_requires_logged_sample_membership_and_strict_positive_power(self):
        for fault in ("unlisted", "power", "pid"):
            report = completed_acquisitions()
            receipt = report["river"]["helm_acquisitions"][0]["receipt"]
            index = report["samples"].index(receipt)
            if fault == "unlisted":
                report["samples"].pop(index)
            elif fault == "power":
                fixtures.mutate_both(receipt["proof"], "input", [0, .8])
                report["samples"][index] = copy.deepcopy(receipt)
            else:
                receipt["pid"] = "wrong"
                report["samples"][index] = copy.deepcopy(receipt)
            with self.subTest(fault=fault), self.assertRaises(AssertionError):
                qa.validate_helm_acquisitions(report, 100)


if __name__ == "__main__":
    unittest.main()
