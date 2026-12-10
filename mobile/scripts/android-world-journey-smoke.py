#!/usr/bin/env python3
"""One real Android WAY-01 victory and a physical Latchford arrival round.

Use a dedicated emulator and the original MADGER_ANDROID_* options:
  MADGER_ANDROID_APK=/path/preview.apk MADGER_ANDROID_RESET=1 \
    python scripts/android-world-journey-smoke.py
Set MADGER_ANDROID_WAY02=1 to extend the earned Latchford result through one
actual WAY-02 attempt, direct paused cold recovery and Reedbank arrival.
MADGER_ANDROID_REEDBANK=1 additionally requires WAY-02 and appends the measured
Kitchen carry/recovery scope after the unchanged original world gates.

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
from types import SimpleNamespace


spec = importlib.util.spec_from_file_location(
    "madger_world_openways", Path(__file__).with_name("android-openways-smoke.py"))
openways = importlib.util.module_from_spec(spec)
spec.loader.exec_module(openways)
native = openways.native
native.OUT = Path(os.environ.get("MADGER_ANDROID_EVIDENCE_DIR", str(
    native.ROOT / "expedition-evidence" / "android-world-journey" / native.STAMP)))
reedbank_spec = importlib.util.spec_from_file_location(
    "madger_reedbank_kitchen", Path(__file__).with_name("android-reedbank-kitchen-smoke.py"))
reedbank = importlib.util.module_from_spec(reedbank_spec)
reedbank_spec.loader.exec_module(reedbank)

SCOPE = "world-journey-latchford-arrival"
ROOMS = frozenset({"Passage", "Shelter west", "Shelter east", "Dry store", "Guide/wash"})
REQUIRED_CHECKS = frozenset({
    "physical_gate_departure", "single_journey_victory", "cold_arrival_restore",
    "measured_south_entry", "cold_stage2_restore", "five_measured_rooms",
    "north_door_exit", "arrival_reward_once", "atlas_exact_reentry",
})
WAY02_BOARD = {"id": "way02-raised-causeway", "revision": 1}
WAY02_CHECKS = frozenset({"earned_latchford_departure", "way02_cold_recovery",
    "way02_rendered_sections", "way02_single_victory", "reedbank_arrival", "reedbank_bank_once"})
WAY02_PROGRESS_FIELDS = frozenset({"distance", "x", "y", "time", "coins", "gems",
    "hp", "lives", "shields", "keys", "usedCount", "used", "heroShards"})
SETTLEMENT_MARKER = "MADGER_OFFLINE_SETTLEMENT_FRAME "
SETTLEMENT_ERRORS = ("Settlement save interrupted", "Latchford graphics unavailable",
                     "The Latchford graphics context was interrupted")


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def way02_opt_in(value):
    if value not in (None, "", "0", "1"):
        raise ValueError("MADGER_ANDROID_WAY02 must be 0 or 1")
    return value == "1"


def supported_way02_board(board):
    return (isinstance(board, dict) and set(board) == {"id", "revision"}
            and type(board["revision"]) is int and board == WAY02_BOARD)


def way02_progress(proof):
    """Validate detached current-earned evidence; never inspect the course."""
    if not isinstance(proof, dict):
        raise AssertionError("WAY-02 recovery lacks its rendered proof")
    current, rendered = proof.get("current"), proof.get("rendered")
    if not isinstance(current, dict) or not isinstance(rendered, dict):
        raise AssertionError("WAY-02 recovery lacks current/rendered snapshots")
    for state in (current, rendered):
        board = state.get("transitBoard")
        if not supported_way02_board(board):
            raise AssertionError("WAY-02 requires its supported rendered board/revision")
    progress = current.get("transitProgress")
    if (not isinstance(progress, dict) or set(progress) != WAY02_PROGRESS_FIELDS
            or rendered.get("transitProgress") != progress):
        raise AssertionError("WAY-02 earned progress differs from its completed draw")
    for key, low, high in (("distance", 0, 1080), ("x", -2.19, 2.19),
                           ("y", 0, 4), ("time", 0, 2000)):
        if not finite(progress[key]) or not low <= progress[key] <= high:
            raise AssertionError("Invalid current WAY-02 " + key)
    if current.get("distance_m") != math.floor(progress["distance"]):
        raise AssertionError("WAY-02 exact position disagrees with the rendered HUD")
    for key, maximum in (("coins", 5000), ("gems", 1000), ("hp", 3),
                         ("lives", 2), ("shields", 2), ("keys", 2), ("usedCount", 256)):
        if type(progress[key]) is not int or not 0 <= progress[key] <= maximum:
            raise AssertionError("Invalid or truncated current WAY-02 " + key)
    used = progress["used"]
    if (not isinstance(used, list) or len(used) != progress["usedCount"]
            or any(type(item) is not int or not 0 <= item <= 2**53 - 1 for item in used)
            or len(set(used)) != len(used)):
        raise AssertionError("WAY-02 used-item observation is incomplete or invalid")
    shards = progress["heroShards"]
    if (not isinstance(shards, dict) or set(shards) != {"snow", "gorilla", "bot"}
            or any(type(value) is not int or not 0 <= value <= 100 for value in shards.values())):
        raise AssertionError("Invalid current WAY-02 earned fragments")
    return copy.deepcopy(progress)


def require_way02_observation(observation, run_id, phases, android_now_high):
    require_journey_observation(observation, run_id, phases)
    if not finite(android_now_high) or android_now_high <= 0:
        raise AssertionError("Invalid WAY-02 observation clock")
    proof = observation.get("proof")
    hud = native.Smoke.validate_frame(proof, android_now_high, android_now_high)
    if (proof["current"]["runId"] != run_id or proof["current"]["mode"] != observation["phase"]
            or hud != observation["hud"] or hud["route"] != "main"):
        raise AssertionError("WAY-02 identity/HUD differs from its actual main-route draw")
    return way02_progress(proof)


def require_way02_recovery(before, after, previous_pids, current_pids):
    if (not previous_pids or not current_pids or set(previous_pids).intersection(current_pids)):
        raise AssertionError("WAY-02 cold recovery requires a new app PID")
    if (before.get("phase") != "paused" or after.get("phase") != "paused"
            or not before.get("run_id") or before["run_id"] != after.get("run_id")):
        raise AssertionError("WAY-02 cold recovery changed its paused run identity")
    # Revalidate retained structure at its original receipt time; the caller
    # separately checks each live observation against its then-current clock.
    for observation in (before, after):
        require_way02_observation(observation, before["run_id"], {"paused"},
                                  observation.get("proof", {}).get("observedAt"))
    if (before.get("hud") != after.get("hud")
            or way02_progress(before["proof"]) != way02_progress(after["proof"])):
        raise AssertionError("WAY-02 cold recovery changed exact position, time or earned state")


def require_way02_victory(observation, run_id, android_now_high):
    progress = require_way02_observation(observation, run_id, {"won"}, android_now_high)
    if progress["distance"] != 1080 or observation["hud"]["distance_m"] != 1080:
        raise AssertionError("WAY-02 victory did not reach its actual 1080m finish")
    return progress


def require_way02_budget(deadline, now):
    if not finite(deadline) or not finite(now) or now < 0 or now >= deadline:
        raise AssertionError("The single actual WAY-02 journey exceeded its 180-second wall-clock victory deadline")


def require_way02_bank(before, earned, after, restored=None):
    for observed in (before, after, *(() if restored is None else (restored,))):
        if (not isinstance(observed, dict) or set(observed) != {"discoveries", "gems", "coins"}
                or any(type(value) is not int or value < 0 for value in observed.values())):
            raise AssertionError("Invalid visible journal inventory")
    if (after["coins"] != before["coins"] + earned["coins"]
            or after["gems"] != before["gems"] + earned["gems"]):
        raise AssertionError("WAY-02 victory did not bank exactly its actually earned coins/relics once")
    if restored is not None and restored != after:
        raise AssertionError("Cold Reedbank return changed or duplicated the banked journal inventory")


class SettlementFirstDrawPending(AssertionError):
    """A fully validated first completed draw is not yet live-frame acceptance."""

    def __init__(self, state):
        super().__init__("Settlement entry has only its first completed draw")
        self.state = copy.deepcopy(state)
        self.observation = None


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
    if (current["stage"] not in range(5) or current["renderedFrames"] < 1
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
    # The first draw remains invalid for normal observations. Classify it only
    # after every other strict invariant has been checked.
    if current["renderedFrames"] == 1:
        raise SettlementFirstDrawPending(current)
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
        self.way02_enabled = way02_opt_in(os.environ.get("MADGER_ANDROID_WAY02"))
        self.reedbank_enabled = reedbank.kitchen_opt_in(os.environ.get("MADGER_ANDROID_REEDBANK"))
        if self.reedbank_enabled and not self.way02_enabled:
            raise ValueError("Reedbank Kitchen acceptance requires MADGER_ANDROID_WAY02=1")
        self.last_settlement_observation = None
        self.report.update(scope=SCOPE, checks=[], journey_attempts=1, settlement_rooms=[],
            excluded_scope=["Full Expedition/Deep reference and Classic-game suites remain separate required scopes",
                            "Physical-phone release and sustained-session performance acceptance"])
        if self.way02_enabled:
            self.report["way02"] = {"scope": "optional-earned-latchford-way02-reedbank",
                "checks": [], "attempts": 0, "board": dict(WAY02_BOARD),
                "victory_deadline_s": 180, "deadline_includes_cold_recovery": True}

    @staticmethod
    def validate_frame(proof, android_now_low, android_now_high):
        hud = native.Smoke.validate_frame(proof, android_now_low, android_now_high)
        if any(key in proof[part] for part in ("current", "rendered")
               for key in ("transitBoard", "transitProgress")):
            way02_progress(proof)
        return hud

    def mark(self, name, **details):
        # The shared responder was originally introduced for the Deep scope.
        super().mark("Visible journey road response" if name == "Deep visible road response" else name, **details)

    def checked(self, key, message, **evidence):
        if key not in REQUIRED_CHECKS:
            raise AssertionError("Unknown world journey acceptance check: " + key)
        self.report["checks"].append(key)
        self.mark(message, **evidence)

    def checked_way02(self, key, message, **evidence):
        if not self.way02_enabled or key not in WAY02_CHECKS:
            raise AssertionError("Unknown or unrequested WAY-02 acceptance check")
        self.report["way02"]["checks"].append(key)
        self.mark(message, **evidence)

    def validate_scope(self, authored):
        missing = REQUIRED_CHECKS - set(self.report["checks"])
        if self.report["scope"] != SCOPE or missing:
            self.report["errors"].append("Incomplete world journey acceptance: " + ", ".join(sorted(missing)))
        if set(self.report["settlement_rooms"]) != ROOMS:
            self.report["errors"].append("Not all five measured Accord rooms were physically observed")
        if self.report.get("journey_attempts") != 1:
            self.report["errors"].append("Destination acceptance requires exactly one actual journey attempt")
        if self.way02_enabled:
            extra = self.report["way02"]
            missing_way02 = WAY02_CHECKS - set(extra["checks"])
            if missing_way02 or extra["attempts"] != 1:
                self.report["errors"].append("Incomplete single-attempt WAY-02 acceptance: " + ", ".join(sorted(missing_way02)))
            if not any(supported_way02_board(proof.get("transitBoard")) and proof.get("route") == "main"
                       and proof.get("terrainMaterial") == "causeway-stone"
                       and finite(proof.get("distance")) and 180 <= proof["distance"] <= 880
                       for proof in authored):
                self.report["errors"].append("Missing tagged authored PBR proof on the actual WAY-02 causeway")
        if self.reedbank_enabled:
            kitchen = self.report.get("reedbank_kitchen", {})
            if (kitchen.get("status") != "passed" or kitchen.get("scope") != reedbank.SCOPE
                    or reedbank.CHECKS - set(kitchen.get("checks", []))
                    or kitchen.get("apk_sha256") != self.report.get("apk_sha256")):
                self.report["errors"].append("Incomplete same-APK Reedbank Kitchen acceptance")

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
        # Keep the exact candidate and clock even if an unrelated guard raises.
        # This diagnostic receipt does not constitute accepted scene evidence.
        self.report["settlement_validation_observation"] = {
            "pid": pid, "proof": copy.deepcopy(proof), "android_now_high": now}
        try:
            state = validate_settlement_frame(proof, now, session)
        except SettlementFirstDrawPending as pending:
            pending.observation = {"pid": pid, "proof": copy.deepcopy(proof),
                                   "age_upper_ms": now - proof["observedAt"]}
            raise
        self.last_settlement_observation = {"pid": pid, "proof": copy.deepcopy(proof), "age_upper_ms": now - proof["observedAt"]}
        if state["room"] is not None and state["room"] not in self.report["settlement_rooms"]:
            self.report["settlement_rooms"].append(state["room"])
        return state

    def wait_settlement(self, predicate, description, timeout=20, session=None, excluded_session=None,
                        *, initial_entry=False):
        if initial_entry and session is not None:
            raise AssertionError("First-draw waiting is limited to a new Latchford entry")
        deadline = time.monotonic() + timeout
        last, entry = None, None
        pids = frozenset(self.current_pids) if initial_entry else None
        expected_session = session
        while time.monotonic() < deadline:
            if initial_entry and frozenset(self.current_pids) != pids:
                raise AssertionError("Current app PID set changed during Latchford entry")
            try:
                last = self.read_settlement_frame(expected_session, excluded_session if entry is None else None)
            except SettlementFirstDrawPending as pending:
                if not initial_entry:
                    raise
                observation = pending.observation
                if entry is None:
                    expected_session = pending.state["sessionId"]
                    entry = {"description": description, "pending": copy.deepcopy(observation)}
                    self.report.setdefault("settlement_entry_readiness", []).append(entry)
                elif (observation["pid"] != entry["pending"]["pid"]
                        or observation["proof"]["rendered"] != entry["pending"]["proof"]["rendered"]
                        or observation["proof"]["current"] != entry["pending"]["proof"]["current"]):
                    raise AssertionError("Latchford first completed draw changed while entry was pending")
                last = None
            if initial_entry and frozenset(self.current_pids) != pids:
                raise AssertionError("Current app PID set changed during Latchford entry")
            if last is not None and predicate(last):
                if initial_entry and time.monotonic() >= deadline:
                    break
                if entry is not None:
                    if (self.last_settlement_observation["pid"] != entry["pending"]["pid"]
                            or self.last_settlement_observation["proof"]["rendered"]["at"]
                            <= entry["pending"]["proof"]["rendered"]["at"]):
                        raise AssertionError("Latchford entry lacks a newer draw from its same app PID")
                    entry["ready"] = copy.deepcopy(self.last_settlement_observation)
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
        frame = self.wait_settlement(lambda state: True, "initial Latchford frame", timeout=90,
                                     excluded_session=outgoing, initial_entry=True)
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

    def banked_inventory(self, name):
        """Read the player's actual journal; no storage or profile API access."""
        self.tap("Open discovery journal")
        self.wait_label("The world remembers.", timeout=20)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            values = {tuple(map(int, match.groups())) for label in labels
                      if (match := re.fullmatch(r"(\d+) discoveries · (\d+) banked relics · (\d+) coins", label))}
            if len(values) == 1:
                discoveries, gems, coins = next(iter(values))
                observed = {"discoveries": discoveries, "gems": gems, "coins": coins}
                self.report["way02"].setdefault("banked_journals", {})[name] = observed
                self.capture(name)
                self.scroll_to_label("Back to the expedition")
                self.tap("Back to the expedition")
                return observed
            time.sleep(.12)
        raise AssertionError("Actual journal did not show one unambiguous banked inventory")

    def way02_atlas(self, name, *, destination=False, close=True):
        place, locations, routes, days = ("Reedbank", 3, 2, 5) if destination else ("Latchford", 2, 1, 2)
        self.tap("Explore the world map")
        for label in (f"You are in {place}. Complete a travel board to reach the next location. A failed journey leaves you at its departure point.",
                      f"{locations}/15 LOCATIONS", f"{routes}/16 ROUTES", f"{days} GAME DAYS", f"Departures from {place}"):
            self.scroll_to_label(label)
        if destination:
            self.scroll_to_label("Road · 48 km · 3 planning days · Travelled")
        self.capture(name)
        if close:
            self.scroll_to_label("Close world map", direction="up")
            self.tap("Close world map")

    def way02_observation(self, run_id, phases):
        self.hud()
        require_way02_observation(self.last_observation, run_id, phases, self.android_upper())
        return copy.deepcopy(self.last_observation)

    def way02_running_image(self, name, run_id, deadline):
        require_way02_budget(deadline, time.monotonic())
        before = self.way02_observation(run_id, {"running"})
        if before["hud"]["action"] != "running" or self.visible_road_cue(before.get("hint")) is not None:
            raise AssertionError("WAY-02 screenshot handoff requires a grounded interval without a visible road warning")
        image = self.capture_running_window(name, [name], [.2], targeted=True)[0]
        window = self.report["motion_windows"][name]
        for observed in (window["before"], window["after"]):
            require_way02_observation(observed, run_id, {"running"}, observed["proof"]["observedAt"])
        self.rendered(name, image)
        require_way02_budget(deadline, time.monotonic())
        self.report["way02"].setdefault("rendered_sections", []).append(name)

    def way02_paused(self, name, run_id, boundary, deadline, *, cold=False):
        require_way02_budget(deadline, time.monotonic())
        if cold:
            self.wait_startup_frame("paused")
        else:
            def paused(_):
                require_way02_observation(self.last_observation, run_id, {"running", "paused"}, self.android_upper())
                return self.last_observation["phase"] == "paused"
            self.wait_hud(paused, "one actual WAY-02 pause input", timeout=8)
        before = self.way02_observation(run_id, {"paused"})
        if before["proof"]["rendered"]["at"] <= boundary:
            raise AssertionError("WAY-02 pause/restore lacks a new post-input draw")
        # The road intentionally holds its paused image. Preserve the original
        # live-heartbeat, visible-save and .8s unchanged-HUD check, then compare
        # the complete earned snapshot as well; repeated paused draws are not required.
        self.paused_state(name, cold_startup=cold)
        after = self.way02_observation(run_id, {"paused"})
        if before["hud"] != after["hud"] or way02_progress(before["proof"]) != way02_progress(after["proof"]):
            raise AssertionError("WAY-02 exact position or earned state changed while visibly paused")
        require_way02_budget(deadline, time.monotonic())
        self.report["way02"].setdefault("paused_observations", {})[name] = {"before": before, "after": after}
        return after

    def way02_cold_recovery(self, run_id, deadline):
        approach = self.way02_observation(run_id, {"running"})
        progress = way02_progress(approach["proof"])
        if (not 240 <= approach["hud"]["distance_m"] < 520 or approach["hud"]["action"] != "running"
                or progress["y"] != 0 or self.visible_road_cue(approach.get("hint")) is not None):
            raise AssertionError("WAY-02 cold checkpoint requires a safe visible midcourse handoff")
        if not progress["used"] or progress["coins"] + progress["gems"] + sum(progress["heroShards"].values()) <= 0:
            raise AssertionError("WAY-02 cold recovery must preserve something actually earned through play")
        began = time.monotonic()
        self.foreground()
        boundary = self.android_upper()
        self.tap("Pause expedition")
        before = self.way02_paused("way02-04-paused-causeway", run_id, boundary, deadline)
        previous_pids, cold_boundary = set(self.current_pids), self.android_upper()
        self.launch(cold=True)
        after = self.way02_paused("way02-05-cold-restored", run_id, cold_boundary, deadline, cold=True)
        require_way02_recovery(before, after, previous_pids, self.current_pids)
        if time.monotonic() - began >= 150:
            raise AssertionError("Direct WAY-02 cold recovery exceeded its 150-second bound")
        evidence = {"before": before, "after": after, "previous_pids": sorted(previous_pids),
                    "current_pids": sorted(self.current_pids), "duration_s": time.monotonic() - began,
                    "handoff": "one physical pause then direct force-stop; no leave, restart, map or checkpoint mutation"}
        self.report["way02"]["cold_recovery"] = evidence
        self.road_samples, self.road_cue_samples = [], []
        resumed_id, _ = self.resume_observed_run()
        if resumed_id != run_id:
            raise AssertionError("WAY-02 resume changed the recovered run")
        evidence["resumed"] = self.way02_observation(run_id, {"running"})
        require_way02_budget(deadline, time.monotonic())
        self.checked_way02("way02_cold_recovery", "New app PID restores the same paused WAY-02 identity, exact pose/time and earned inventory before physical resume", **evidence)

    def way02_input_ready(self, run_id, startup_deadline, deadline, expected_pids):
        """Observe coherent native UI and running draw without sending input.

        The source3909 browser report caught GO! FOLLOW THE GOLD after the
        actual running draw. That banner lasts 1800ms. Native tree() also owns
        the real control bounds; both observations must qualify before LEFT.
        This consumes the original departure window, never a new timeout.
        """
        if not expected_pids or frozenset(self.current_pids) != expected_pids:
            raise AssertionError("WAY-02 app PID changed during departure readiness")
        record = {"current_pids": sorted(expected_pids), "startup_deadline_host_s": startup_deadline,
                  "started_host_s": time.monotonic(), "samples": []}
        self.report["way02"]["input_readiness"] = record
        width, height = self.timed("way02-readiness-window", self.device.window_size)
        if not all(finite(value) and value > 0 for value in (width, height)):
            raise AssertionError("WAY-02 readiness needs an actual native viewport")
        while time.monotonic() < startup_deadline:
            require_way02_budget(deadline, time.monotonic())
            if frozenset(self.current_pids) != expected_pids:
                raise AssertionError("WAY-02 app PID changed during departure readiness")
            before = self.way02_observation(run_id, {"running"})
            if self.timed("way02-readiness-foreground", self.device.app_current).get("package") != native.PACKAGE:
                raise AssertionError("WAY-02 departure controls are not in the foreground game")
            _, nodes, labels = self.tree()
            ui_phase = self.last_observation["phase"]
            if frozenset(self.current_pids) != expected_pids:
                raise AssertionError("WAY-02 app PID changed during departure readiness")
            after = self.way02_observation(run_id, {"running"})
            if frozenset(self.current_pids) != expected_pids:
                raise AssertionError("WAY-02 app PID changed during departure readiness")
            require_way02_budget(deadline, time.monotonic())
            if time.monotonic() >= startup_deadline:
                break
            if ui_phase == "paused":
                raise AssertionError("WAY-02 departure UI unexpectedly paused")
            countdown = sorted({label for label in labels if "FOLLOW THE GOLD" in label})
            found = self.label_node(nodes, "LEFT", clickable=True)
            visible = False
            if found:
                bounds, node = found
                visible = (node.get("enabled") == "true" and node.get("visible-to-user") == "true"
                           and 0 <= bounds[0] < bounds[2] <= width and 0 <= bounds[1] < bounds[3] <= height)
            sample = {"ui_phase": ui_phase, "countdown_text": countdown, "left_visible_enabled": visible,
                      "left_bounds": list(found[0]) if found else None,
                      "frame_at": after["proof"]["rendered"]["at"], "observed_at": after["proof"]["observedAt"]}
            record["samples"].append(sample)
            if (not countdown and ui_phase == "running" and visible
                    and self.control_bounds.get("LEFT") == found[0]):
                ready_at = time.monotonic()
                require_way02_budget(deadline, ready_at)
                if ready_at >= startup_deadline:
                    break
                record.update(before=before, after=after, ready_host_s=ready_at)
                self.control_run_id = run_id
                return after
            time.sleep(min(.06, max(0, startup_deadline - time.monotonic())))
        raise AssertionError("WAY-02 enabled visible LEFT and countdown dismissal did not qualify within the original 30-second departure window")

    def play_way02(self, previous_run_id, began, deadline):
        startup_deadline = min(began + 30, deadline)
        expected_pids = frozenset(self.current_pids)
        def remaining_startup():
            require_way02_budget(deadline, time.monotonic())
            remaining = startup_deadline - time.monotonic()
            if remaining <= 0:
                raise AssertionError("WAY-02 departure exceeded its original 30-second startup window")
            return remaining
        self.wait_label("MADGER / WAY-02 HIGH ROUTE", timeout=remaining_startup())
        self.wait_label("Latchford → Reedbank · 48 km / 3 planning days", timeout=remaining_startup())
        candidate_run = None
        def departure(_):
            nonlocal candidate_run
            if not expected_pids or frozenset(self.current_pids) != expected_pids:
                raise AssertionError("WAY-02 app PID changed during departure")
            observed = self.last_observation
            if observed.get("run_id") == previous_run_id:
                if observed.get("phase") != "ready":
                    raise AssertionError("WAY-02 departure reused an existing active run")
                return False
            run_id = observed.get("run_id")
            if not run_id or run_id == self.report["journey_run_id"] or candidate_run not in (None, run_id):
                raise AssertionError("WAY-02 departure did not establish one fresh run identity")
            require_way02_observation(observed, run_id, {"countdown", "running"}, self.android_upper())
            candidate_run = run_id
            return observed["phase"] == "running"
        initial = self.wait_hud(departure, "one new supported WAY-02 departure", timeout=remaining_startup())
        run_id = candidate_run
        if initial["lane"] != 0:
            raise AssertionError("WAY-02 departure did not use its normal initial lane")
        require_way02_budget(deadline, time.monotonic())
        extra = self.report["way02"]
        extra.update(run_id=run_id, departure=copy.deepcopy(self.last_observation))
        self.way02_input_ready(run_id, startup_deadline, deadline, expected_pids)
        self.road_samples, self.road_cue_samples = [], []
        self.tap("LEFT")
        def steered(state):
            require_way02_observation(self.last_observation, run_id, {"running"}, self.android_upper())
            return state["lane"] == -1
        self.wait_hud(steered, "one actual WAY-02 lateral input", timeout=2)
        extra["steer"] = copy.deepcopy(self.last_observation)
        self.way02_running_image("way02-02-departure", run_id, deadline)
        last_logged, captured_causeway, captured_approach = -math.inf, False, False
        while time.monotonic() < deadline:
            observed = self.way02_observation(run_id, {"running", "won"})
            require_way02_budget(deadline, time.monotonic())
            if time.monotonic() - last_logged >= .5:
                extra.setdefault("observations", []).append(observed)
                last_logged = time.monotonic()
            if observed["phase"] == "won":
                victory = require_way02_victory(observed, run_id, self.android_upper())
                if "way02_cold_recovery" not in extra["checks"] or not captured_causeway or not captured_approach:
                    raise AssertionError("WAY-02 victory lacks its mandatory recovery or rendered sections")
                if not any(response.get("run_id") == run_id for response in self.report.get("visible_road_responses", [])):
                    raise AssertionError("WAY-02 victory lacks its own real visible-hazard response")
                extra.update(victory=observed, duration_s=time.monotonic() - began)
                self.wait_label("Expedition complete.", timeout=15)
                self.wait_label("Run another expedition", timeout=15, clickable=True)
                self.wait_label("REEDBANK REACHED", timeout=15)
                self.capture("way02-07-actual-victory")
                self.checked_way02("way02_rendered_sections", "Actual same-run authored views cover departure, river causeway and high-bank approach")
                self.checked_way02("way02_single_victory", "One actual WAY-02 attempt reaches the 1080m finish within 180 wall-clock seconds including direct cold recovery", run_id=run_id, duration_s=extra["duration_s"])
                return victory
            distance = observed["hud"]["distance_m"]
            quiet = observed["hud"]["action"] == "running" and self.visible_road_cue(observed.get("hint")) is None
            if "way02_cold_recovery" not in extra["checks"] and distance >= 520:
                raise AssertionError("WAY-02 did not reach its bounded safe midcourse cold checkpoint")
            if quiet and 240 <= distance < 520 and not captured_causeway:
                self.way02_running_image("way02-03-river-causeway", run_id, deadline)
                captured_causeway = True
                continue
            if (quiet and 240 <= distance < 520 and "way02_cold_recovery" not in extra["checks"]
                    and way02_progress(observed["proof"])["y"] == 0):
                self.way02_cold_recovery(run_id, deadline)
                continue
            if quiet and 900 <= distance < 1050 and not captured_approach:
                self.way02_running_image("way02-06-high-bank-approach", run_id, deadline)
                captured_approach = True
                continue
            if not self.respond_to_visible_road_cue(observed):
                time.sleep(.04)
        raise AssertionError("The single actual WAY-02 journey did not win within 180 wall-clock seconds")

    def continue_way02(self):
        extra = self.report.get("way02")
        if (not self.way02_enabled or not extra or extra["attempts"] != 0
                or REQUIRED_CHECKS - set(self.report["checks"]) or set(self.report["settlement_rooms"]) != ROOMS
                or self.report.get("journey_victory", {}).get("phase") != "won"
                or self.report["journey_victory"].get("run_id") != self.report.get("journey_run_id")):
            raise AssertionError("WAY-02 continuation requires all actual earned WAY-01/Latchford gates and no earlier WAY-02 attempt")
        coins = self.coin_balance(self.report["arrival_coin_baseline"] + 10)
        before_bank = self.banked_inventory("way02-00-earned-journal")
        if before_bank["coins"] != coins:
            raise AssertionError("Earned Latchford journal and lobby currency disagree")
        self.way02_atlas("way02-01-earned-atlas", close=False)
        # Labelled map Pressables are native accessibility button leaves. Use
        # their actual action name; the required post-departure subtitle below
        # independently verifies 48 km / 3 planning days as visible text.
        self.scroll_to_label("Travel to Reedbank")
        self.wait_label("Travel to Reedbank", timeout=20, clickable=True)
        self.capture("way02-01-departure-card")
        self.hud()
        if self.last_observation.get("phase") != "ready" or not self.last_observation.get("run_id"):
            raise AssertionError("Earned Latchford departure is not an observed ready run")
        previous_run_id = self.last_observation["run_id"]
        extra["attempts"] = 1
        began = time.monotonic()
        self.tap("Travel to Reedbank")
        self.checked_way02("earned_latchford_departure", "Actual earned Latchford atlas dispatches outward WAY-02 with its canonical 48km/three-day schedule", banked_before=before_bank)
        earned = self.play_way02(previous_run_id, began, began + 180)
        after_bank = self.banked_inventory("way02-08-won-journal")
        require_way02_bank(before_bank, earned, after_bank)
        self.way02_atlas("way02-09-reedbank-atlas", destination=True)
        self.checked_way02("reedbank_arrival", "Real WAY-02 victory reaches Reedbank: three visited locations, two completed routes and five game days")
        old_pids = set(self.current_pids)
        self.launch(cold=True)
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        if not self.current_pids or self.current_pids.intersection(old_pids):
            raise AssertionError("Completed WAY-02 verification did not use a new app PID")
        self.coin_balance(after_bank["coins"])
        restored_bank = self.banked_inventory("way02-10-cold-won-journal")
        require_way02_bank(before_bank, earned, after_bank, restored_bank)
        self.way02_atlas("way02-11-cold-reedbank-atlas", destination=True)
        self.checked_way02("reedbank_bank_once", "A new app process retains Reedbank and exactly the same banked coins, relics and discovery totals without starting another run",
            before=before_bank, earned=earned, banked=after_bank, restored=restored_bank,
            previous_pids=sorted(old_pids), current_pids=sorted(self.current_pids))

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
        if self.way02_enabled:
            self.continue_way02()
        if self.reedbank_enabled:
            # A curated read-only adapter also works when this driver is loaded
            # by path; it never assumes a dynamic import registered sys.modules.
            world_api = SimpleNamespace(SCOPE=SCOPE, ROOMS=ROOMS, REQUIRED_CHECKS=REQUIRED_CHECKS,
                WAY02_CHECKS=WAY02_CHECKS, require_way02_victory=require_way02_victory,
                latest_settlement_proof=latest_settlement_proof, settlement_pulse=settlement_pulse,
                acknowledges_settlement_input=acknowledges_settlement_input)
            reedbank.continue_reedbank_kitchen(self, native=native, world_api=world_api)


if __name__ == "__main__":
    sys.exit(native.main(WorldJourneySmoke))
