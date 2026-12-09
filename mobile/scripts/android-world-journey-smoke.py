#!/usr/bin/env python3
"""One real Android WAY-01 victory and a physical Latchford arrival round.

Use a dedicated emulator and the original MADGER_ANDROID_* options:
  MADGER_ANDROID_APK=/path/preview.apk MADGER_ANDROID_RESET=1 \
    python scripts/android-world-journey-smoke.py

This supplemental scope never substitutes for the full Expedition/Deep and
Classic suites. It observes app-PID-scoped post-draw telemetry and visible UI;
all actions are physical input. There are no profile writes, course/seed reads,
teleports, artificial time, retries of lost journeys, or rendering gate changes.
"""

from __future__ import annotations

import importlib.util
import copy
import json
import math
import os
from pathlib import Path
import re
import sys
import time


spec = importlib.util.spec_from_file_location(
    "madger_world_openways", Path(__file__).with_name("android-openways-smoke.py"))
openways = importlib.util.module_from_spec(spec)
spec.loader.exec_module(openways)
native = openways.native
native.OUT = Path(os.environ.get("MADGER_ANDROID_EVIDENCE_DIR", str(
    native.ROOT / "expedition-evidence" / "android-world-journey" / native.STAMP)))

SCOPE = "world-journey-latchford-arrival"
ROOMS = frozenset({"Passage", "Shelter west", "Shelter east", "Dry store", "Guide/wash"})
REQUIRED_CHECKS = frozenset({
    "physical_gate_departure", "single_journey_victory", "cold_arrival_restore",
    "measured_south_entry", "cold_stage2_restore", "five_measured_rooms",
    "north_door_exit", "arrival_reward_once", "atlas_exact_reentry",
})
SETTLEMENT_MARKER = "MADGER_OFFLINE_SETTLEMENT_FRAME "
SETTLEMENT_ERRORS = ("Settlement save interrupted", "Latchford graphics unavailable",
                     "The Latchford graphics context was interrupted")


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def validate_settlement_frame(proof, android_now_high, expected_session=None):
    """Reject a stale/different scene rather than falling back to an older draw."""
    if not isinstance(proof, dict):
        raise AssertionError("Settlement proof is not an object")
    rendered, current = proof.get("rendered"), proof.get("current")
    if not isinstance(rendered, dict) or not isinstance(current, dict):
        raise AssertionError("Settlement proof lacks current/rendered snapshots")
    observed, at = proof.get("observedAt"), rendered.get("at")
    if not all(finite(value) and value > 0 for value in (observed, at, android_now_high)):
        raise AssertionError("Invalid settlement observation clock")
    if observed > android_now_high or at > observed:
        raise AssertionError("Settlement frame has a future timestamp")
    if android_now_high - observed > 2000 or android_now_high - at > 2000:
        raise AssertionError("Settlement frame is stale (>2 seconds)")
    fields = ("sessionId", "mode", "place", "space", "room", "floor", "active",
              "position", "velocity", "input", "distance", "stage", "station",
              "renderedFrames", "frameMs", "footprints", "measuredDoors", "drawCalls", "triangles")
    if any(key not in current or key not in rendered or rendered[key] != current[key] for key in fields):
        raise AssertionError("Settlement state differs from its actually rendered frame")
    session = current["sessionId"]
    if not isinstance(session, str) or not re.fullmatch(r"latchford-[a-z0-9]+-[a-z0-9]+", session):
        raise AssertionError("Invalid Latchford scene identity")
    if expected_session is not None and session != expected_session:
        raise AssertionError("Settlement scene changed during input")
    if current["place"] != "latchford" or current["mode"] != "settlement" or current["active"] is not True:
        raise AssertionError("Settlement draw is not an active Latchford scene")
    for key, length in (("position", 3), ("velocity", 2), ("input", 2)):
        values = current[key]
        if not isinstance(values, list) or len(values) != length or not all(finite(v) for v in values):
            raise AssertionError("Invalid settlement " + key)
    for key in ("floor", "stage", "renderedFrames", "footprints", "measuredDoors", "drawCalls", "triangles"):
        if type(current[key]) is not int:
            raise AssertionError("Settlement " + key + " must be an integer")
    if (current["floor"] != 0 or current["position"][2] != 0
            or abs(current["position"][0]) > 810 or abs(current["position"][1]) > 640):
        raise AssertionError("Settlement position is outside its measured ground floor")
    if (current["stage"] not in range(5) or current["renderedFrames"] < 2
            or current["footprints"] != 49 or current["measuredDoors"] != 98
            or current["drawCalls"] <= 0 or current["triangles"] <= 0):
        raise AssertionError("Settlement objective or authored geometry proof is invalid")
    if any(not finite(current[key]) or current[key] < 0 for key in ("distance", "frameMs")):
        raise AssertionError("Invalid settlement motion timing")
    if current["space"] not in ("civic", "accord"):
        raise AssertionError("Unknown settlement space")
    if (current["space"] == "accord" and current["room"] not in ROOMS
            or current["space"] == "civic" and current["room"] is not None):
        raise AssertionError("Settlement room and space disagree")
    if current["station"] not in (None, "arrival", "list", "guide", "dispatch"):
        raise AssertionError("Unknown settlement station")
    return dict(current)


def latest_settlement_proof(raw, current_pids):
    """Only complete log lines from the current native host process qualify."""
    lines = raw.splitlines() if raw.endswith("\n") else raw.splitlines()[:-1]
    for line in reversed(lines):
        parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
        if not parsed or parsed[1] not in current_pids:
            continue
        if re.search(r"^ERROR:|MADGER_RENDER_START_ERROR|MADGER_RENDER_FRAME_ERROR", parsed[2]):
            raise AssertionError("Offline renderer reported an error: " + parsed[2])
        marker = parsed[2].find(SETTLEMENT_MARKER)
        if marker < 0:
            continue
        try:
            proof = json.JSONDecoder().raw_decode(parsed[2][marker + len(SETTLEMENT_MARKER):])[0]
        except ValueError as error:
            raise AssertionError("Malformed latest settlement telemetry") from error
        return parsed[1], proof
    return None


def require_journey_observation(observation, run_id, phases):
    if not observation or observation.get("run_id") != run_id:
        raise AssertionError("The single journey changed run identity")
    if observation.get("phase") not in phases:
        raise AssertionError("Journey ended or safety-paused before the expected result: " + str(observation.get("phase")))
    if not observation.get("hud"):
        raise AssertionError("Journey observation lacks its rendered HUD")


def require_reentry(before, after, previous_pids, current_pids, cold=False):
    if after["sessionId"] == before["sessionId"]:
        raise AssertionError("Settlement reentry reused the old scene")
    if cold and (not current_pids or set(current_pids).intersection(previous_pids)):
        raise AssertionError("Cold settlement reentry requires a new app PID")
    if (after["stage"] != before["stage"] or after["space"] != before["space"]
            or after["room"] != before["room"] or after["floor"] != before["floor"]
            or after["position"] != before["position"]):
        raise AssertionError("Settlement reentry changed the saved objective, room or exact position")


class StationarySettlementObserver:
    """Observe actual rest across distinct draws, never alter motion or saves."""
    def __init__(self, session, current_pids):
        if not current_pids:
            raise AssertionError("Stationary observation requires a current app PID")
        self.session, self.current_pids = session, frozenset(current_pids)
        self.previous, self.first, self.draw_count = None, None, 0

    def observe(self, observation, android_now_high):
        if not isinstance(observation, dict) or observation.get("pid") not in self.current_pids:
            raise AssertionError("Stationary observation is not from the current app PID")
        proof = observation.get("proof")
        state = validate_settlement_frame(proof, android_now_high, self.session)
        at = proof["rendered"]["at"]
        if self.previous is not None:
            prior = self.previous["proof"]["current"]
            prior_at = self.previous["proof"]["rendered"]["at"]
            if observation["pid"] != self.previous["pid"]:
                raise AssertionError("App PID changed during stationary observation")
            if state["renderedFrames"] < prior["renderedFrames"] or at < prior_at:
                raise AssertionError("Stationary observation moved backwards")
            if state["renderedFrames"] == prior["renderedFrames"]:
                if state != prior or at != prior_at:
                    raise AssertionError("A repeated draw changed its rendered contents")
                return None
            if at <= prior_at:
                raise AssertionError("A distinct draw needs a later rendered timestamp")
        self.previous = copy.deepcopy(observation)
        if any(value != 0 for value in state["input"]) or math.hypot(*state["velocity"]) > 1e-9:
            self.first, self.draw_count = None, 0
            return None
        stable_fields = ("position", "space", "room", "floor", "stage")
        if self.first is None or any(state[key] != self.first["proof"]["current"][key]
                                     for key in stable_fields):
            self.first, self.draw_count = self.previous, 1
        else:
            self.draw_count += 1
        span = at - self.first["proof"]["rendered"]["at"]
        if self.draw_count >= 3 and span >= 250:
            return {"first": self.first, "last": self.previous,
                    "draw_count": self.draw_count, "span_ms": span}
        return None


def settlement_pulse(remaining, frame_ms, learned_gain, bounds, delta):
    """Account for physical-pixel quantization at narrow measured doorways."""
    if not finite(remaining) or remaining <= 0 or not finite(frame_ms) or frame_ms < 0:
        raise ValueError("A positive measured approach and frame duration are required")
    x1, y1, x2, y2 = bounds
    if x2 <= x1 or y2 <= y1:
        raise ValueError("Joystick bounds are invalid")
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    radius = min(x2 - x1, y2 - y1) * 48 / 130
    hold_ms = max(120, min(600, 500 * remaining / 7.2))
    base_gain = 7.2 * (hold_ms / 1000 + max(.15, 3 * min(.25, frame_ms / 1000)) + 1 / 13)
    gain = max(base_gain, learned_gain)
    strength = min(1, max(.003, .45 * remaining / gain))
    x, y = round(cx + radius * strength * delta[0] / remaining), round(cy - radius * strength * delta[1] / remaining)
    if x == cx and y == cy:
        if abs(delta[0]) >= abs(delta[1]):
            x += 1 if delta[0] > 0 else -1
        else:
            y -= 1 if delta[1] > 0 else -1
    dx, dn = (x - cx) / radius, -(y - cy) / radius
    scale = max(1, math.hypot(dx, dn))
    return {"point": [x, y], "centre": [cx, cy], "input": [dx / scale, dn / scale],
            "hold_ms": hold_ms, "gain": gain, "base_gain": base_gain}


def acknowledges_settlement_input(before, after, requested):
    """A different direction or a pre-input draw cannot acknowledge a pulse."""
    actual = after["input"]
    wanted_size, actual_size = math.hypot(*requested), math.hypot(*actual)
    return (after["sessionId"] == before["sessionId"]
            and after["renderedFrames"] > before["renderedFrames"]
            and wanted_size > 0 and actual_size > max(.001, .4 * wanted_size)
            and sum(a * b for a, b in zip(actual, requested)) >= .8 * wanted_size * actual_size
            and all(abs(a - b) < .025 for a, b in zip(actual, requested)))


class WorldJourneySmoke(openways.OpenWaysSmoke):
    def __init__(self):
        super().__init__()
        self.last_settlement_observation = None
        self.report.update(scope=SCOPE, checks=[], journey_attempts=1, settlement_rooms=[],
            excluded_scope=["Full Expedition/Deep reference and Classic-game suites remain separate required scopes",
                            "Physical-phone release and sustained-session performance acceptance"])

    def mark(self, name, **details):
        # The shared responder was originally introduced for the Deep scope.
        super().mark("Visible journey road response" if name == "Deep visible road response" else name, **details)

    def checked(self, key, message, **evidence):
        if key not in REQUIRED_CHECKS:
            raise AssertionError("Unknown world journey acceptance check: " + key)
        self.report["checks"].append(key)
        self.mark(message, **evidence)

    def validate_scope(self, authored):
        missing = REQUIRED_CHECKS - set(self.report["checks"])
        if self.report["scope"] != SCOPE or missing:
            self.report["errors"].append("Incomplete world journey acceptance: " + ", ".join(sorted(missing)))
        if set(self.report["settlement_rooms"]) != ROOMS:
            self.report["errors"].append("Not all five measured Accord rooms were physically observed")
        if self.report.get("journey_attempts") != 1:
            self.report["errors"].append("Destination acceptance requires exactly one actual journey attempt")

    def tree(self):
        xml, nodes, labels = super().tree()
        if any(error.lower() in value.lower() for error in SETTLEMENT_ERRORS for value in labels):
            raise AssertionError("A visible Latchford save or graphics recovery error appeared")
        return xml, nodes, labels

    def android_upper(self):
        c = self.clock_calibration
        if not c:
            raise AssertionError("Settlement observation requires a calibrated Android clock")
        return c["android_ms"] + (time.monotonic() - c["host_mid_s"]) * 1000 + c["rtt_ms"] / 2

    def foreground(self):
        if self.timed("settlement-foreground", self.device.app_current).get("package") != native.PACKAGE:
            raise AssertionError("Physical settlement input requires the foreground game")

    def read_settlement_frame(self, session=None, excluded_session=None):
        if not self.current_pids or not self.clock_calibration:
            raise AssertionError("Settlement observation requires current app PID and calibrated clock")
        if self.log and self.log.poll() is not None:
            raise AssertionError("Logcat collector stopped; settlement observation unavailable")
        path = native.OUT / "logcat.txt"
        if not path.exists():
            return None
        with path.open("rb") as stream:
            stream.seek(0, 2)
            stream.seek(max(0, stream.tell() - 262144))
            parsed = latest_settlement_proof(stream.read().decode("utf-8", errors="replace"), self.current_pids)
        if parsed is None:
            return None
        pid, proof = parsed
        # A UI reentry can mount its controls before its first RAF. Ignore only
        # the explicitly known outgoing scene during bounded initialization;
        # no old frame is accepted and a bad new scene never gets grace.
        if (excluded_session is not None and isinstance(proof, dict)
                and isinstance(proof.get("current"), dict)
                and proof["current"].get("sessionId") == excluded_session):
            return None
        now = self.android_upper()
        state = validate_settlement_frame(proof, now, session)
        self.last_settlement_observation = {"pid": pid, "proof": proof, "age_upper_ms": now - proof["observedAt"]}
        if state["room"] is not None and state["room"] not in self.report["settlement_rooms"]:
            self.report["settlement_rooms"].append(state["room"])
        return state

    def wait_settlement(self, predicate, description, timeout=20, session=None, excluded_session=None):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            last = self.read_settlement_frame(session, excluded_session)
            if last is not None and predicate(last):
                return last
            time.sleep(.06)
        raise AssertionError("Fresh settlement frame did not show " + description + "; last=" + str(last))

    def stationary_settlement(self, session, description, timeout=8):
        """Read until braking truly settles; keep every existing freshness gate."""
        deadline = time.monotonic() + timeout
        self.foreground()
        pids = frozenset(self.current_pids)
        observer = StationarySettlementObserver(session, pids)
        while time.monotonic() < deadline:
            if frozenset(self.current_pids) != pids:
                raise AssertionError("Current app PID set changed while observing rest")
            state = self.read_settlement_frame(session)
            if state is not None:
                rest = observer.observe(self.last_settlement_observation, self.android_upper())
                if rest is not None:
                    if time.monotonic() >= deadline:
                        raise AssertionError("Stationary proof completed after its bounded deadline")
                    self.report.setdefault("settlement_stationary_observations", []).append(
                        {"description": description, **rest})
                    return copy.deepcopy(rest["last"]["proof"]["current"])
            time.sleep(.06)
        raise AssertionError("Settlement did not reach an exactly stationary rendered pose: " + description)

    def visible_settlement(self, name, session, timeout=90):
        deadline = time.monotonic() + timeout
        loading = {"Entering Latchford", "Preparing the civic settlement and the Accord Convoy House.",
                   "Return to Expedition"}
        while time.monotonic() < deadline:
            before = self.read_settlement_frame(session)
            _, nodes, labels = self.tree()
            ready = (before is not None and not loading.intersection(labels)
                     and self.label_node(nodes, "LEAVE LATCHFORD", clickable=True)
                     and self.label_node(nodes, "360 degree movement joystick"))
            if ready:
                self.foreground()
                boundary = self.android_upper()
                state = self.wait_settlement(lambda value: value["renderedFrames"] > before["renderedFrames"]
                    and self.last_settlement_observation["proof"]["rendered"]["at"] > boundary,
                    "draw after loading overlay dismissal and visible native controls",
                    max(.01, deadline - time.monotonic()), session)
                self.report.setdefault("settlement_visible_frames", {})[name] = self.last_settlement_observation
                self.rendered(name, self.capture(name))
                return state
            time.sleep(.12)
        raise AssertionError("Latchford loading overlay did not dismiss with visible native controls")

    def enter_settlement(self, name):
        outgoing = (self.last_settlement_observation or {}).get("proof", {}).get("current", {}).get("sessionId")
        self.tap("Enter Latchford", timeout=90)
        self.wait_label("360 degree movement joystick", timeout=90)
        frame = self.wait_settlement(lambda state: True, "initial Latchford frame", timeout=90, excluded_session=outgoing)
        return self.visible_settlement(name, frame["sessionId"])

    def walk_settlement(self, target, session, *, room=None, space=None):
        stopped = lambda value: max(map(abs, value["input"])) < .01 and math.hypot(*value["velocity"]) < .08
        initial = self.wait_settlement(stopped, "movement start at rest", session=session)
        bounds, _ = self.wait_label("360 degree movement joystick", timeout=15)
        width, height = self.timed("settlement-window-size", self.device.window_size)
        if not (0 <= bounds[0] < bounds[2] <= width and 0 <= bounds[1] < bounds[3] <= height):
            raise AssertionError("Settlement joystick is clipped outside the observed viewport")
        span = math.dist(initial["position"][:2], target)
        deadline = time.monotonic() + max(45, 15 + span * 2)
        before, learned, held = initial, 0, False
        waypoint = {"target": target, "before": initial, "pulses": [], "status": "FAIL"}
        self.report.setdefault("settlement_waypoints", []).append(waypoint)
        centre = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
        touch = lambda action, point: self.timed("settlement-touch:" + action,
            lambda: getattr(self.device.touch, action)(round(point[0]), round(point[1])))
        try:
            while time.monotonic() < deadline:
                before = self.wait_settlement(stopped, "rest before physical pulse",
                    max(.01, deadline - time.monotonic()), session)
                delta = [target[i] - before["position"][i] for i in (0, 1)]
                remaining = math.hypot(*delta)
                if remaining < .10:
                    if room is not None and before["room"] != room or space is not None and before["space"] != space:
                        raise AssertionError("Physical waypoint reached an unexpected measured room")
                    if span >= .10 and before["distance"] <= initial["distance"]:
                        raise AssertionError("Settlement target lacks actual continuous movement")
                    waypoint.update(after=before, status="PASS")
                    return before
                self.foreground()
                plan = settlement_pulse(remaining, before["frameMs"], learned, bounds, delta)
                pulse = {"before": before, **plan}
                waypoint["pulses"].append(pulse)
                began = time.monotonic()
                held = True
                touch("down", plan["point"])
                active = self.wait_settlement(lambda value: acknowledges_settlement_input(before, value, plan["input"]),
                    "actual joystick deflection", min(2, max(.01, deadline - time.monotonic())), session)
                time.sleep(max(0, min(plan["hold_ms"] / 1000 - (time.monotonic() - began), deadline - time.monotonic())))
                touch("up", centre)
                held = False
                after = self.wait_settlement(lambda value: value["renderedFrames"] > active["renderedFrames"] and stopped(value),
                    "physical release and braking", max(.01, deadline - time.monotonic()), session)
                travel = after["distance"] - before["distance"]
                if travel < 0:
                    raise AssertionError("Settlement movement distance went backwards")
                strength = math.hypot(*active["input"])
                learned = max(plan["base_gain"], 1.25 * travel / strength, .8 * learned)
                pulse.update(active=active, after=after, travel=travel, learned_gain=learned,
                    duration_ms=(time.monotonic() - began) * 1000)
            raise AssertionError("Physical joystick did not align with the measured doorway " + str(target))
        finally:
            if held:
                touch("up", centre)

    def settlement_interact(self, label, stage, reply, session):
        before = self.stationary_settlement(session, "before interaction with " + label)
        self.foreground()
        self.tap("Interact with " + label)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            if any(value.startswith(reply) for value in labels):
                boundary = self.android_upper()
                after = self.wait_settlement(lambda value: value["stage"] == stage
                    and value["renderedFrames"] > before["renderedFrames"]
                    and self.last_settlement_observation["proof"]["rendered"]["at"] > boundary,
                    "post-input objective and visible dialogue", max(.01, deadline - time.monotonic()), session)
                if (after["position"] != before["position"] or any(value != 0 for value in after["input"])
                        or math.hypot(*after["velocity"]) > 1e-9):
                    raise AssertionError("Stationary character moved during the physical interaction")
                self.report.setdefault("settlement_interactions", []).append({"label": label, "reply": reply,
                    "before": before, "after": after, "proof": self.last_settlement_observation})
                return after
            time.sleep(.12)
        raise AssertionError("One physical interaction lacks its visible reply: " + reply)

    def coin_balance(self, expected=None):
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            coins = {int(match[1]) for value in labels if (match := re.fullmatch(r"COINS (\d+)", value))}
            if len(coins) == 1:
                value = next(iter(coins))
                if expected is not None and value != expected:
                    raise AssertionError(f"Earned currency changed unexpectedly: expected {expected}, observed {value}")
                return value
            time.sleep(.12)
        raise AssertionError("Native lobby did not show one unambiguous earned coin balance")

    def leave_settlement(self, coins):
        self.foreground()
        self.tap("LEAVE LATCHFORD")
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        return self.coin_balance(coins)

    def cold_settlement(self, before, coins, name):
        """Force-stop while still inside the room; do not save via an exit UI."""
        resting = self.stationary_settlement(before["sessionId"], "before direct inside-room cold stop")
        if any(resting[key] != before[key] for key in ("position", "stage", "space", "room", "floor")):
            raise AssertionError("The observed resting objective or pose changed before cold stop")
        before = resting
        previous_pids = set(self.current_pids)
        self.launch(cold=True)
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        self.coin_balance(coins)
        restored = self.enter_settlement(name)
        require_reentry(before, restored, previous_pids, self.current_pids, cold=True)
        self.report.setdefault("settlement_cold_recoveries", []).append({
            "before": before, "after": restored, "coins": coins,
            "previous_pids": sorted(previous_pids), "current_pids": sorted(self.current_pids),
            "handoff": "force-stop directly from the rendered inside-room scene; no leave/save navigation"})
        return restored

    def settlement_departures(self, session):
        before = self.stationary_settlement(session, "before registered departures")
        self.foreground()
        self.tap("Interact with Registered departures")
        self.assert_latchford_atlas("latchford-07-departures", open_map=False)
        return before

    def assert_latchford_atlas(self, name, open_map=True):
        if open_map:
            self.tap("Explore the world map")
        for label in ("You are in Latchford. Complete a travel board to reach the next location. A failed journey leaves you at its departure point.",
                      "2/15 LOCATIONS", "1/16 ROUTES", "2 GAME DAYS", "Departures from Latchford"):
            self.scroll_to_label(label, max_scrolls=12)
        self.capture(name)
        self.scroll_to_label("Close world map", direction="up")
        self.tap("Close world map")

    def play_single_journey(self):
        self.wait_label("The Burrow → Latchford", timeout=30)
        initial = self.wait_hud(lambda _: self.last_observation["phase"] == "running", "actual WAY-01 departure", timeout=30)
        run_id = self.last_observation["run_id"]
        if not run_id or initial["lane"] != 0:
            raise AssertionError("The actual journey did not begin at its normal lane")
        self.report["journey_run_id"] = run_id
        self.report["journey_departure"] = self.last_observation
        self.tap("LEFT")
        self.wait_hud(lambda state: self.last_observation.get("run_id") == run_id
            and self.last_observation["phase"] == "running" and state["lane"] == -1,
            "one actual lateral steering input", timeout=2)
        self.report["journey_steer"] = self.last_observation
        began, deadline, last_logged = time.monotonic(), time.monotonic() + 180, -math.inf
        allowed = {"running", "chamber", "upgrade", "fork", "won"}
        while time.monotonic() < deadline:
            self.hud()
            observation = self.last_observation
            require_journey_observation(observation, run_id, allowed)
            if time.monotonic() - last_logged >= .5:
                self.report.setdefault("journey_observations", []).append(observation)
                last_logged = time.monotonic()
            phase = observation["phase"]
            if phase == "won":
                if not self.report.get("visible_road_responses"):
                    raise AssertionError("Journey victory did not exercise any observed hazard response")
                self.report["journey_victory"] = observation
                self.report["journey_duration_s"] = time.monotonic() - began
                self.wait_label("Expedition complete.", timeout=15)
                self.wait_label("Run another expedition", timeout=15, clickable=True)
                self.capture("journey-03-actual-victory")
                return run_id
            if phase == "running":
                if not self.respond_to_visible_road_cue(observation):
                    time.sleep(.04)
                continue
            _, nodes, labels = self.tree()
            if phase == "chamber":
                label = "Take survival supplies"
            elif phase == "upgrade":
                label = "Reinforced shield. Two blocked hits and longer protection. Gaps still require a jump."
            else:
                choices = sorted({value for value in labels if re.match(r"^Choose .+, (low|medium|high) risk, ", value)
                    and self.label_node(nodes, value, clickable=True)}, key=lambda value:
                    ("low", "medium", "high").index(re.search(r", (low|medium|high) risk, ", value)[1]))
                if not choices:
                    raise AssertionError("No actual earned fork choice is visible")
                label = choices[0]
            choice = {"before": observation, "label": label}
            self.report.setdefault("journey_choices", []).append(choice)
            self.tap(label)
            self.wait_hud(lambda _: self.last_observation.get("run_id") == run_id
                and self.last_observation.get("phase") != phase, "one earned choice response", timeout=2)
            require_journey_observation(self.last_observation, run_id, allowed)
            choice["after"] = self.last_observation
        raise AssertionError("The single actual WAY-01 journey did not win within 180 seconds")

    def run(self):
        self.prepare()
        self.coin_balance(0)
        hub = self.enter_hub("journey-01-burrow")
        if hub["stage"] != 0 or hub["terraceErrand"] != 0 or math.dist(hub["position"], [0, -9, 0]) >= .5:
            raise AssertionError("Destination acceptance requires a fresh dedicated test profile")
        self.tap("SPRINT")
        gate = self.walk_all([[10, -9], [10, 0], [45, 0], [132, 0], [164, 0],
                              [176, 0], [225, 0], [270, 0], [288, 0]], hub["sessionId"])
        if gate["station"] != "gate":
            raise AssertionError("Departure did not physically reach East Gate")
        self.tap("Interact with East Gate")
        self.wait_label("Choose your next journey.", timeout=90)
        self.scroll_to_label("Travel to Latchford")
        self.capture("journey-02-east-gate")
        self.tap("Travel to Latchford")
        self.checked("physical_gate_departure", "Physical East Gate input starts the canonical WAY-01 challenge", gate=gate)
        run_id = self.play_single_journey()
        self.assert_latchford_atlas("journey-04-arrival-atlas")
        self.checked("single_journey_victory", "One actual same-run victory reaches Latchford with one completed route and two planning days", run_id=run_id)
        old_pids = set(self.current_pids)
        self.launch(cold=True)
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        self.wait_label("Enter Latchford", timeout=90, clickable=True)
        if not self.current_pids or self.current_pids.intersection(old_pids):
            raise AssertionError("Arrival recovery did not start a new app process")
        coins = self.coin_balance()
        self.report["arrival_coin_baseline"] = coins
        self.assert_latchford_atlas("journey-05-cold-arrival-atlas")
        self.checked("cold_arrival_restore", "New app process retains the actual destination and route/day totals", previous_pids=sorted(old_pids), current_pids=sorted(self.current_pids))

        state = self.enter_settlement("latchford-01-courtyard")
        if state["stage"] != 0 or math.dist(state["position"], [-120, -11, 0]) >= .06 or state["space"] != "civic":
            raise AssertionError("First Latchford entry did not use the disclosed courtyard staging point")
        session = state["sessionId"]
        self.walk_settlement([-120, -5.2], session, room="Passage", space="accord")
        self.settlement_interact("Arrival desk", 1, "ARRIVAL ROUND:", session)
        self.checked("measured_south_entry", "Physical movement crosses the measured south doorway and accepts the optional arrival round")
        self.walk_settlement([-120, -3], session, room="Passage")
        self.walk_settlement([-126, -3], session, room="Shelter west")
        self.settlement_interact("Traveler list", 2, "TRAVELER LIST CHECKED.", session)
        before = self.visible_settlement("latchford-02-west-list", session)
        restored = self.cold_settlement(before, coins, "latchford-03-cold-inside")
        self.checked("cold_stage2_restore", "Direct inside-room cold stop restores stage 2 and exact position in a new app PID and renderer",
            **self.report["settlement_cold_recoveries"][-1])
        session = restored["sessionId"]
        for target, room in (([-120, -3], "Passage"), ([-114, -3], "Shelter east"),
                             ([-120, -3], "Passage"), ([-120, 5], "Passage"),
                             ([-126, 5], "Dry store"), ([-120, 5], "Passage"), ([-114, 5], "Guide/wash")):
            self.walk_settlement(target, session, room=room)
            if room in ("Shelter east", "Dry store", "Guide/wash"):
                self.visible_settlement("latchford-room-" + room.lower().replace("/", "-").replace(" ", "-"), session)
        self.settlement_interact("Route briefing", 3, "ROAD BRIEFING COLLECTED.", session)
        if set(self.report["settlement_rooms"]) != ROOMS:
            raise AssertionError("Not all five measured rooms were actually visited")
        self.checked("five_measured_rooms", "All five Accord rooms are reached through physical movement and actual door openings")
        self.walk_settlement([-120, 5], session, room="Passage")
        self.walk_settlement([-120, 11], session, space="civic")
        self.visible_settlement("latchford-04-north-exit", session)
        self.checked("north_door_exit", "Physical movement crosses the distinct measured north exit")
        self.walk_settlement([-120, 5], session, room="Passage")
        self.walk_settlement([-120, -5.2], session, room="Passage")
        self.settlement_interact("Arrival desk", 4, "ARRIVAL RECORDED.", session)
        self.settlement_interact("Arrival desk", 4, "Your arrival round is already recorded.", session)
        self.visible_settlement("latchford-05-arrival-complete", session)
        self.leave_settlement(coins + 10)
        restored = self.enter_settlement("latchford-06-completed-reentry")
        if restored["stage"] != 4:
            raise AssertionError("Completed arrival objective did not persist")
        session = restored["sessionId"]
        self.settlement_interact("Arrival desk", 4, "Your arrival round is already recorded.", session)
        self.checked("arrival_reward_once", "Arrival round earns exactly 10 coins once; completion persists across native scene reentry")
        self.walk_settlement([-120, 5.2], session, room="Passage")
        before_atlas = self.settlement_departures(session)
        reentered = self.enter_settlement("latchford-08-atlas-reentry")
        require_reentry(before_atlas, reentered, self.current_pids, self.current_pids)
        self.leave_settlement(coins + 10)
        self.checked("atlas_exact_reentry", "Existing registered-departure atlas returns to the exact saved room position with unchanged completion and reward", before=before_atlas, after=reentered)


if __name__ == "__main__":
    sys.exit(native.main(WorldJourneySmoke))
