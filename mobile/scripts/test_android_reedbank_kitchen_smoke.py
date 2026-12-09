"""No-device adversarial contracts for the additive earned Kitchen scope."""

import ast
import copy
import importlib.util
import json
from pathlib import Path
import queue
import subprocess
import tempfile
import threading
import types
import unittest
from unittest.mock import Mock, patch


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


kitchen = load("madger_kitchen_contract", "android-reedbank-kitchen-smoke.py")
world = load("madger_kitchen_world_contract", "android-world-journey-smoke.py")


def frame(*, number=24, at=1000, pid="42", stage=2, position=None, session="reedbank-kitchen-test-scene", **updates):
    position = position or [-124.1, -4.1, 2.4]
    state = {"sessionId": session, "mode": "settlement", "place": "reedbank", "space": "kitchen",
             "room": kitchen.measured_room(position), "floor": 0, "active": True, "position": position,
             "velocity": [0, 0], "input": [0, 0], "distance": 16.0, "stage": stage,
             "carrying": kitchen.carrying(stage), "station": "basket", "renderedFrames": number,
             "frameMs": 16.7, "footprints": 1, "measuredDoors": 8, "drawCalls": 53, "triangles": 65000}
    state.update(updates)
    proof = {"observedAt": at + 1, "rendered": {"at": at, **copy.deepcopy(state)}, "current": state}
    return {"pid": pid, "proof": proof}


def second_victory():
    progress = {"distance": 1080, "x": -2.15, "y": 0, "time": 95,
                "coins": 26, "gems": 2, "hp": 3, "lives": 0, "shields": 0, "keys": 0,
                "usedCount": 2, "used": [20000, 20001], "heroShards": {"snow": 0, "gorilla": 0, "bot": 0}}
    state = {"runId": "actual-way02", "mode": "won", "distance_m": 1080, "lane": -1,
             "action": "running", "route": "main", "score": 1000, "jumpAt": 90,
             "hint": "REEDBANK", "transitBoard": dict(world.WAY02_BOARD), "transitProgress": progress}
    return {"phase": "won", "run_id": "actual-way02",
            "hud": {key: state[key] for key in ("distance_m", "lane", "action", "route", "score")},
            "proof": {"observedAt": 1001, "rendered": {"at": 1000, **copy.deepcopy(state)}, "current": state}}


def earned_host():
    report = {"status": "running", "scope": world.SCOPE, "errors": [], "checks": sorted(world.REQUIRED_CHECKS),
              "settlement_rooms": sorted(world.ROOMS), "journey_attempts": 1, "journey_run_id": "actual-way01",
              "journey_victory": {"phase": "won", "run_id": "actual-way01"},
              "package": world.native.PACKAGE, "serial": "synthetic-emulator", "apk_sha256": "a" * 64,
              "way02": {"attempts": 1, "run_id": "actual-way02", "board": dict(world.WAY02_BOARD),
                         "checks": sorted(world.WAY02_CHECKS), "victory": second_victory(),
                         "banked_journals": {name: {"discoveries": 3, "gems": 13, "coins": 50}
                            for name in ("way02-08-won-journal", "way02-10-cold-won-journal")}}}
    host = types.SimpleNamespace(report=report, way02_enabled=True, current_pids={"42"},
        clock_calibration={"synthetic": True}, started=0, log=Mock(), last_settlement_observation=None)
    host.log.poll.return_value = None
    return host


def continuation():
    host = earned_host()
    with patch.object(kitchen.time, "monotonic", return_value=100):
        runner = kitchen.KitchenContinuation(host, world.native, world)
    runner.deadline = float("inf")
    return runner


class KitchenObservationContracts(unittest.TestCase):
    def test_exact_source_datum_and_current_postdraw_carry_validate(self):
        for stage in range(6):
            observation = frame(stage=stage)
            state = kitchen.validate_kitchen_frame(observation["proof"], 1002)
            self.assertEqual(state["position"][2], 2.4)
            self.assertEqual(state["carrying"], kitchen.carrying(stage))
            state["position"][0] = 0
            self.assertEqual(observation["proof"]["current"]["position"][0], -124.1)

    def test_old_place_room_floor_or_unsupported_scene_is_rejected(self):
        for update in ({"place": "latchford"}, {"space": "accord"}, {"floor": 1},
                       {"position": [-124.1, -4.1, 0]}, {"room": "Guest room"}, {"room": "Kitchen"},
                       {"sessionId": "reedbank-anything"}, {"footprints": 49}, {"measuredDoors": 98},
                       {"active": False}, {"renderedFrames": 1}, {"triangles": 0}, {"stage": True}):
            with self.subTest(update=update), self.assertRaises(AssertionError):
                kitchen.validate_kitchen_frame(frame(**update)["proof"], 1002)

    def test_stale_future_missing_and_different_rendered_carry_fail(self):
        proof = frame()["proof"]
        for mutation in (lambda p: p["rendered"].update(carrying=None),
                         lambda p: p["current"].pop("carrying"),
                         lambda p: p["rendered"].update(at=1),
                         lambda p: p.update(observedAt=3000),
                         lambda p: p["current"].update(stage=float("nan"))):
            item = copy.deepcopy(proof)
            mutation(item)
            with self.assertRaises(AssertionError):
                kitchen.validate_kitchen_frame(item, 2002)
        with self.assertRaisesRegex(AssertionError, "stale"):
            kitchen.validate_kitchen_frame(proof, 3001)
        with self.assertRaisesRegex(AssertionError, "changed"):
            kitchen.validate_kitchen_frame(proof, 1002, "reedbank-kitchen-other-scene")

    def test_stationary_requires_three_distinct_exact_draws_and250ms(self):
        observer = kitchen.StationaryKitchenObserver("reedbank-kitchen-test-scene", {"42"})
        first = frame()
        self.assertIsNone(observer.observe(first, 1002))
        self.assertIsNone(observer.observe(first, 1100))
        self.assertIsNone(observer.observe(frame(number=25, at=1125), 1127))
        result = observer.observe(frame(number=26, at=1251), 1253)
        self.assertEqual(result["draw_count"], 3)
        self.assertEqual(result["span_ms"], 251)

    def test_duplicate_draw_never_hides_staleness_or_changed_contents(self):
        observer = kitchen.StationaryKitchenObserver("reedbank-kitchen-test-scene", {"42"})
        observer.observe(frame(), 1002)
        with self.assertRaisesRegex(AssertionError, "stale"):
            observer.observe(frame(), 3001)
        with self.assertRaisesRegex(AssertionError, "changed its contents"):
            observer.observe(frame(distance=16.00001), 1002)

    def test_tiny_motion_or_carry_change_restarts_exact_rest(self):
        for update in ({"velocity": [1e-8, 0]}, {"input": [0, .00001]},
                       {"position": [-124.1000001, -4.1, 2.4]}, {"stage": 3}):
            with self.subTest(update=update):
                observer = kitchen.StationaryKitchenObserver("reedbank-kitchen-test-scene", {"42"})
                observer.observe(frame(), 1002)
                observer.observe(frame(number=25, at=1125), 1127)
                self.assertIsNone(observer.observe(frame(number=26, at=1251, **update), 1253))

    def test_foreign_pid_and_backwards_draws_fail(self):
        observer = kitchen.StationaryKitchenObserver("reedbank-kitchen-test-scene", {"42"})
        observer.observe(frame(), 1002)
        for item in (frame(pid="43"), frame(number=23, at=1010), frame(number=25, at=1000)):
            with self.subTest(item=item), self.assertRaises(AssertionError):
                observer.observe(item, 1020)

    def test_current_pid_log_lookup_rejects_latest_bad_new_scene_instead_of_fallback(self):
        runner = continuation()
        runner.host.android_upper = lambda: 1002
        with tempfile.TemporaryDirectory() as directory:
            runner.native = types.SimpleNamespace(OUT=directory)
            path = Path(directory) / "logcat.txt"
            def line(item):
                return f'12-09 00:00:00.000 {item["pid"]} 1 I MadgerOfflineGame: {world.SETTLEMENT_MARKER}{json.dumps(item["proof"])}\n'
            path.write_text(line(frame()) + line(frame(pid="999", stage=5)), encoding="utf8")
            self.assertEqual(runner.read_frame()["stage"], 2)
            path.write_text(line(frame()) + '12-09 00:00:00.001 42 1 I MadgerOfflineGame: ' + world.SETTLEMENT_MARKER + '{bad}\n', encoding="utf8")
            with self.assertRaisesRegex(AssertionError, "Malformed latest"):
                runner.read_frame()

    def test_only_exact_outgoing_session_is_ignored_during_entry(self):
        runner = continuation()
        runner.host.android_upper = lambda: 5000
        with tempfile.TemporaryDirectory() as directory:
            runner.native = types.SimpleNamespace(OUT=directory)
            path = Path(directory) / "logcat.txt"
            item = frame()
            path.write_text(f'12-09 00:00:00.000 42 1 I MadgerOfflineGame: {world.SETTLEMENT_MARKER}{json.dumps(item["proof"])}\n', encoding="utf8")
            self.assertIsNone(runner.read_frame(excluded_session="reedbank-kitchen-test-scene"))
            with self.assertRaisesRegex(AssertionError, "stale"):
                runner.read_frame(excluded_session="reedbank-kitchen-older-scene")


class KitchenScopeAndLifecycleContracts(unittest.TestCase):
    def test_earned_prerequisite_accepts_all_original_checks_and_live_identity(self):
        result = kitchen.require_prerequisites(earned_host(), world.native, world, 1200)
        self.assertEqual(result, {"discoveries": 3, "gems": 13, "coins": 50})

    def test_missing_prior_gate_wrong_victory_or_stopped_observer_blocks_before_input(self):
        mutations = [lambda h: h.report["checks"].pop(), lambda h: h.report["settlement_rooms"].pop(),
            lambda h: h.report["way02"]["checks"].pop(), lambda h: h.report["way02"].update(attempts=2),
            lambda h: h.report["journey_victory"].update(run_id="another"),
            lambda h: h.report["way02"]["victory"].update(phase="running"),
            lambda h: h.report["way02"]["banked_journals"]["way02-10-cold-won-journal"].update(coins=51),
            lambda h: h.report["errors"].append("earlier actual failure"),
            lambda h: h.report.update(apk_sha256="unknown"), lambda h: h.current_pids.clear(),
            lambda h: h.log.poll.configure_mock(return_value=0), lambda h: h.report.update(reedbank_kitchen={})]
        for mutation in mutations:
            host = earned_host()
            mutation(host)
            with self.subTest(mutation=mutation), self.assertRaises(AssertionError):
                kitchen.require_prerequisites(host, world.native, world, 1199)

    def test_existing_prefix_and_new_scope_bounds_are_separate(self):
        with self.assertRaisesRegex(AssertionError, "unchanged 1200"):
            kitchen.require_prerequisites(earned_host(), world.native, world, 1200.001)
        runner = continuation()
        runner.deadline = 1000
        with patch.object(kitchen.time, "monotonic", return_value=999):
            self.assertEqual(runner.remaining(20), 1)
        with patch.object(kitchen.time, "monotonic", return_value=1000), self.assertRaisesRegex(AssertionError, "bounded"):
            runner.remaining()

    def test_prior_world_evidence_digest_excludes_only_new_scope(self):
        host = earned_host()
        before = kitchen.prior_world_digest(host.report)
        host.report["reedbank_kitchen"] = {"status": "running"}
        self.assertEqual(kitchen.prior_world_digest(host.report), before)
        host.report["way02"]["victory"]["proof"]["current"]["transitProgress"]["coins"] += 1
        self.assertNotEqual(kitchen.prior_world_digest(host.report), before)

    def test_inventory_is_exact_plus10_once_with_unchanged_relics_and_discoveries(self):
        before = {"coins": 50, "gems": 13, "discoveries": 3}
        after = {**before, "coins": 60}
        kitchen.require_inventory(before, after, 10)
        kitchen.require_inventory(after, after, 0)
        for bad in ({**after, "coins": 70}, {**after, "gems": 12}, {**after, "discoveries": 4}):
            with self.subTest(bad=bad), self.assertRaises(AssertionError):
                kitchen.require_inventory(before, bad, 10)

    def test_midcarry_force_stop_has_no_leave_map_or_journal_navigation(self):
        runner = continuation()
        before = frame()["proof"]["current"]
        after = frame(session="reedbank-kitchen-cold-scene")["proof"]["current"]
        events = []
        runner.stationary = Mock(side_effect=lambda *args: events.append("rest") or before)
        def launch(*, cold):
            self.assertTrue(cold)
            events.append("force-stop/start")
            runner.host.current_pids = {"43"}
        runner.host.launch = Mock(side_effect=launch)
        runner.host.wait_label = Mock(side_effect=lambda *a, **k: events.append("lobby"))
        runner.host.coin_balance = Mock(side_effect=lambda amount: events.append("coins"))
        runner.enter = Mock(side_effect=lambda name: events.append("entry") or after)
        runner.tap = runner.leave = runner.atlas = runner.journal = Mock(side_effect=AssertionError("ordinary navigation before cold stop"))
        self.assertEqual(runner.cold_carry(before), after)
        self.assertEqual(events, ["rest", "force-stop/start", "lobby", "coins", "entry"])
        runner.host.launch.assert_called_once_with(cold=True)
        self.assertEqual(runner.report["cold_recovery"]["previous_pids"], ["42"])
        self.assertEqual(runner.report["cold_recovery"]["current_pids"], ["43"])

    def test_cold_or_atlas_reentry_rejects_one_bit_pose_stage_carry_or_scene_changes(self):
        before = frame()["proof"]["current"]
        after = frame(session="reedbank-kitchen-cold-scene")["proof"]["current"]
        kitchen.require_reentry(before, after, {"42"}, {"43"}, cold=True)
        for update in ({"position": [-124.10000001, -4.1, 2.4]}, {"stage": 3},
                       {"carrying": None}, {"sessionId": before["sessionId"]}):
            with self.subTest(update=update), self.assertRaises(AssertionError):
                kitchen.require_reentry(before, {**after, **update}, {"42"}, {"43"}, cold=True)
        with self.assertRaisesRegex(AssertionError, "new app PID"):
            kitchen.require_reentry(before, after, {"42"}, {"42"}, cold=True)

    def test_four_carried_door_crossings_require_both_sides_and_clearance(self):
        for a, b, door, stage in ((-124, -120, -122, 2), (-120, -116, -118, 2),
                                  (-116, -120, -118, 3), (-120, -124, -122, 3)):
            before = frame(stage=stage, position=[a, -6, 2.4])["proof"]["current"]
            after = frame(stage=stage, position=[b, -6, 2.4], distance=20)["proof"]["current"]
            kitchen.require_carried_crossing(before, after, door, before["room"], after["room"], stage)
            for bad in ({**after, "distance": before["distance"]}, {**after, "carrying": None},
                        {**after, "position": [b, -5.96, 2.4]}, {**after, "position": before["position"]}):
                with self.assertRaises(AssertionError):
                    kitchen.require_carried_crossing(before, bad, door, before["room"], after["room"], stage)

    def test_invisible_disabled_or_clipped_controls_do_not_qualify(self):
        runner = continuation()
        for bounds, props, expected in (((10, 20, 100, 150), {}, True),
            ((-2, 20, 100, 150), {}, False), ((10, 20, 500, 150), {}, False),
            ((10, 20, 100, 150), {"visible-to-user": "false"}, False),
            ((10, 20, 100, 150), {"enabled": "false"}, False)):
            runner.host.label_node = Mock(return_value=(bounds, props))
            self.assertEqual(bool(runner.visible_control([], "button", (480, 960))), expected)

    def test_failed_input_acknowledgement_always_releases_held_joystick(self):
        runner = continuation()
        state = frame(position=[-124, -6, 2.4])["proof"]["current"]
        runner.wait_frame = Mock(side_effect=[state, state, AssertionError("no acknowledged real input")])
        runner.tree = Mock(return_value=("", [], []))
        runner.foreground = Mock()
        runner.host.timed = lambda name, action: action()
        runner.host.device = Mock()
        runner.host.device.window_size.return_value = (480, 960)
        runner.visible_control = Mock(return_value=(16, 805, 146, 935))
        with self.assertRaisesRegex(AssertionError, "acknowledged"):
            runner.walk([-120, -6], state["sessionId"], "Passage/stairs")
        runner.host.device.touch.down.assert_called_once()
        runner.host.device.touch.up.assert_called_once_with(81, 870)

    def test_loading_overlay_cannot_label_underlying_ready_pixels_playable(self):
        runner = continuation()
        state = frame()["proof"]["current"]
        clock = [100.0]
        runner.read_frame = Mock(return_value=state)
        runner.tree = Mock(return_value=("", [], ["Entering Reedbank Kitchen", "Return to Expedition"]))
        runner.host.timed = lambda name, action: action()
        runner.host.device = Mock()
        runner.host.device.window_size.return_value = (480, 960)
        runner.visible_control = Mock(return_value=(16, 805, 146, 935))
        runner.host.rendered = Mock()
        runner.host.capture = Mock()
        with patch.object(kitchen.time, "monotonic", side_effect=lambda: clock[0]), \
                patch.object(kitchen.time, "sleep", side_effect=lambda duration: clock.__setitem__(0, clock[0] + duration)), \
                self.assertRaises(AssertionError):
            runner.visible("no-capture", state["sessionId"], timeout=.3)
        runner.host.rendered.assert_not_called()
        runner.host.capture.assert_not_called()
        self.assertGreaterEqual(runner.tree.call_count, 2)
        self.assertIn("Entering Reedbank Kitchen", kitchen.LOADING_LABELS)
        self.assertIn("Return to Expedition", kitchen.LOADING_LABELS)


class ParentIntegrationContracts(unittest.TestCase):
    def test_actual_parent_constructor_keeps_default_scope_and_requires_way02_for_kitchen(self):
        with patch.dict(world.os.environ, {"MADGER_ANDROID_WAY02": "0", "MADGER_ANDROID_REEDBANK": "0"}):
            smoke = world.WorldJourneySmoke()
        self.assertFalse(smoke.way02_enabled)
        self.assertFalse(smoke.reedbank_enabled)
        self.assertNotIn("reedbank_kitchen", smoke.report)
        with patch.dict(world.os.environ, {"MADGER_ANDROID_WAY02": "0", "MADGER_ANDROID_REEDBANK": "1"}), \
                self.assertRaisesRegex(ValueError, "requires MADGER_ANDROID_WAY02"):
            world.WorldJourneySmoke()
        with patch.dict(world.os.environ, {"MADGER_ANDROID_WAY02": "1", "MADGER_ANDROID_REEDBANK": "yes"}), \
                self.assertRaisesRegex(ValueError, "must be 0 or 1"):
            world.WorldJourneySmoke()

    def test_actual_parent_validation_requires_every_same_apk_kitchen_gate(self):
        with patch.dict(world.os.environ, {"MADGER_ANDROID_WAY02": "1", "MADGER_ANDROID_REEDBANK": "1"}):
            smoke = world.WorldJourneySmoke()
        baseline = earned_host().report
        baseline["reedbank_kitchen"] = {"status": "passed", "scope": kitchen.SCOPE,
            "checks": sorted(kitchen.CHECKS), "apk_sha256": baseline["apk_sha256"]}
        authored = [{"transitBoard": dict(world.WAY02_BOARD), "route": "main",
                     "terrainMaterial": "causeway-stone", "distance": 300}]
        smoke.report = copy.deepcopy(baseline)
        smoke.validate_scope(authored)
        self.assertEqual(smoke.report["errors"], [])
        for mutate in (lambda r: r.pop("reedbank_kitchen"),
                       lambda r: r["reedbank_kitchen"].update(status="running"),
                       lambda r: r["reedbank_kitchen"]["checks"].pop(),
                       lambda r: r["reedbank_kitchen"].update(apk_sha256="b" * 64),
                       lambda r: r["reedbank_kitchen"].update(scope="another-scope")):
            smoke.report = copy.deepcopy(baseline)
            mutate(smoke.report)
            smoke.validate_scope(authored)
            self.assertIn("Incomplete same-APK Reedbank Kitchen acceptance", smoke.report["errors"])

    def test_actual_parent_tail_never_calls_kitchen_before_or_after_failed_way02(self):
        source = Path(__file__).with_name("android-world-journey-smoke.py")
        tree = ast.parse(source.read_text(encoding="utf8"))
        parent = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "WorldJourneySmoke")
        run = next(n for n in parent.body if isinstance(n, ast.FunctionDef) and n.name == "run")
        # Execute the actual two additive tail blocks; the preceding live
        # journey is represented by the same method boundary, never simulated
        # as a successful device playthrough by this contract.
        tail = ast.FunctionDef(name="tail", args=ast.arguments(posonlyargs=[], args=[ast.arg(arg="self")],
            vararg=None, kwonlyargs=[], kw_defaults=[], kwarg=None, defaults=[]),
            body=run.body[-2:], decorator_list=[])
        extracted = ast.fix_missing_locations(ast.Module(body=[tail], type_ignores=[]))
        calls = []
        host = earned_host()
        host.reedbank_enabled = True
        host.continue_way02 = Mock(side_effect=lambda: calls.append("way02"))
        def kitchen_call(actual, *, native, world_api):
            self.assertIs(actual, host)
            self.assertIs(native, world.native)
            self.assertIs(world_api.settlement_pulse, world.settlement_pulse)
            self.assertIs(world_api.latest_settlement_proof, world.latest_settlement_proof)
            self.assertEqual(world_api.REQUIRED_CHECKS, world.REQUIRED_CHECKS)
            self.assertEqual(world_api.WAY02_CHECKS, world.WAY02_CHECKS)
            calls.append("kitchen")
        namespace = {**world.__dict__, "reedbank": types.SimpleNamespace(continue_reedbank_kitchen=kitchen_call)}
        exec(compile(extracted, str(source) + "[actual additive tail]", "exec"), namespace)
        namespace["tail"](host)
        self.assertEqual(calls, ["way02", "kitchen"])
        calls.clear()
        host.continue_way02.side_effect = RuntimeError("actual prior scope failed")
        with self.assertRaisesRegex(RuntimeError, "prior scope failed"):
            namespace["tail"](host)
        self.assertEqual(calls, [])
        host.way02_enabled = host.reedbank_enabled = False
        namespace["tail"](host)
        self.assertEqual(calls, [])


class NativePixelCadenceContracts(unittest.TestCase):
    def test_quantized_physical_pulses_cross_both_actual_doors_in_both_directions(self):
        """Real production geometry/physics, synthetic input timing; no gameplay.

        The 62/78/63/62 ms down and47/78/78/46 ms up timings are retained
        original source3909 host observations (world/report.json SHA256
        ad1fb72df051dfc37f6522e977452d386cd1b9b9c42d1a540a58714f0ba27a45).
        120 ms is the actual moving telemetry interval. The150 ms frame case
        is an explicit slower synthetic cadence, not an observed Kitchen run.
        """
        mobile = Path(__file__).resolve().parents[1]
        program = r'''
import fs from 'node:fs';import readline from 'node:readline';
import {createReedbankLayout,stepReedbank} from './public/blackroot/reedbank-layout.mjs';
import {hubFrameSeconds} from './public/blackroot/hub-layout.mjs';
const layout=createReedbankLayout(JSON.parse(fs.readFileSync('./public/blackroot/canon/reedbank-kitchen-3.1.json')));
let state;
function advance(seconds,input,frameMs){let left=seconds;while(left>1e-9){const dt=Math.min(left,frameMs/1000);stepReedbank(state,input,hubFrameSeconds(dt*1000),layout);left-=dt;}}
for await(const raw of readline.createInterface({input:process.stdin})){
 const value=JSON.parse(raw);layout.setStage(value.stage);
 if(value.reset)state=layout.spawnAt(value.reset);
 let elapsed=0;
 if(value.input){advance(value.hold,value.input,value.frameMs);elapsed=value.hold;
  while(Math.hypot(state.vx,state.vn)>=.08&&elapsed<5){advance(value.frameMs/1000,{x:0,n:0},value.frameMs);elapsed+=value.frameMs/1000;}}
 process.stdout.write(JSON.stringify({...state,elapsed,allowed:layout.groundAt(state.x,state.n,state.h)!==null})+'\n');
}
'''
        child = subprocess.Popen(["node", "--input-type=module", "-e", program], cwd=mobile,
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        replies = queue.Queue()
        def collect():
            for line in child.stdout:
                replies.put(line)
            replies.put(None)
        reader = threading.Thread(target=collect, daemon=True)
        reader.start()
        def command(value):
            child.stdin.write(json.dumps(value) + "\n")
            child.stdin.flush()
            try:
                output = replies.get(timeout=3)
            except queue.Empty:
                child.kill()
                child.wait(timeout=5)
                self.fail("Production physics contract did not respond within three seconds")
            if not output:
                self.fail("Production physics fixture exited: " + child.stderr.read())
            return json.loads(output)
        try:
            for cadence in (16.7, 150):
                state = command({"stage": 2, "reset": [-124, -6.019, 2.4]})
                self.assertTrue(state["allowed"])
                for target, stage in (([-120, -6], 2), ([-116, -6], 2), ([-120, -6], 3), ([-124, -6], 3)):
                    elapsed, learned, pulse_count = 0, 0, 0
                    start = copy.deepcopy(state)
                    while (remaining := math_distance([state["x"], state["n"]], target)) >= kitchen.TARGET_TOLERANCE and elapsed < 45:
                        delta = [target[0] - state["x"], target[1] - state["n"]]
                        plan = world.settlement_pulse(remaining, cadence, learned, (16, 805, 146, 935), delta)
                        self.assertEqual(plan["point"], list(map(round, plan["point"])))
                        self.assertGreater(sum(abs(v) for v in plan["input"]), 0)
                        down = (62, 78, 63, 62)[pulse_count % 4] / 1000
                        up = (47, 78, 78, 46)[pulse_count % 4] / 1000
                        hold = max(plan["hold_ms"] / 1000, down + max(.12, cadence / 1000)) + up
                        before = state
                        state = command({"stage": stage, "input": {"x": plan["input"][0], "n": plan["input"][1]},
                                         "hold": hold, "frameMs": cadence})
                        self.assertTrue(state["allowed"], "Carried body intersected actual geometry")
                        moved = state["distance"] - before["distance"]
                        learned = max(plan["base_gain"], 1.25 * moved / math_distance(plan["input"], [0, 0]), .8 * learned)
                        elapsed += state["elapsed"] + down + up
                        pulse_count += 1
                    self.assertLess(remaining, kitchen.TARGET_TOLERANCE, (cadence, target, state, pulse_count))
                    self.assertLess(elapsed, 45)
                    self.assertGreater(state["distance"], start["distance"])
                    self.assertEqual(kitchen.measured_room([state["x"], state["n"], 2.4]), kitchen.measured_room([*target, 2.4]))
        finally:
            child.stdin.close()
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=5)
            reader.join(timeout=2)
            child.stdout.close()
            child.stderr.close()


def math_distance(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b)) ** .5


if __name__ == "__main__":
    unittest.main()
