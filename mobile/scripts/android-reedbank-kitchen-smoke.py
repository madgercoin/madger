#!/usr/bin/env python3
"""Additive real-input Kitchen acceptance on an already-earned native runner.

The owning world driver may call continue_reedbank_kitchen(smoke, native=...,
world_api=...) only after its original WAY-01, Latchford and WAY-02 scopes.
This module never creates a device, installs/resets an APK, writes game state,
starts another journey, changes the existing runner or owns its log collector.
The original world prefix must finish inside 1200 seconds. Kitchen work has a
separate 900-second bound; an outer controller must preserve its original
full/Classic/world prefix gates before allowing this additional scope.
"""

from __future__ import annotations

import copy
import hashlib
import json
import math
from pathlib import Path
import re
import time


SCOPE = "earned-reedbank-kitchen-carry"
KITCHEN_SECONDS = 900
WORLD_PREFIX_SECONDS = 1200
TARGET_TOLERANCE = .035
ROOMS = frozenset({"Common room", "Kitchen", "Passage/stairs"})
CHECKS = frozenset({"earned_reedbank_entry", "three_public_rooms", "cold_empty_basket_restore",
                    "four_carried_door_crossings", "carry_complete", "reward_once", "atlas_exact_reentry"})
ERROR_LABELS = ("Settlement save interrupted", "Reedbank graphics unavailable",
                "The Reedbank graphics context was interrupted")
LOADING_LABELS = frozenset({"Entering Reedbank Kitchen", "Return to Expedition",
    "Preparing the measured raised ground floor. This visit begins inside the Kitchen building."})
STABLE_FIELDS = ("position", "space", "room", "floor", "stage", "carrying")


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


def kitchen_opt_in(value):
    if value not in (None, "", "0", "1"):
        raise ValueError("MADGER_ANDROID_REEDBANK must be 0 or 1")
    return value == "1"


def carrying(stage):
    return "empty" if stage == 2 else "prepared" if stage == 3 else None


def measured_room(position):
    x, n, _ = position
    if -122 <= x < -118 and -10 <= n < 10:
        return "Passage/stairs"
    if -10 <= n < -2:
        if -132 <= x < -122:
            return "Common room"
        if -118 <= x < -108:
            return "Kitchen"
    return None


class KitchenFirstDrawPending(AssertionError):
    """A valid first completed draw still fails normal live-frame acceptance."""

    def __init__(self, state):
        super().__init__("Kitchen entry has only its first completed draw")
        self.state = copy.deepcopy(state)
        self.observation = None


def validate_kitchen_frame(proof, android_now_high, expected_session=None):
    """Strict post-draw evidence, including the carried-object state."""
    if not isinstance(proof, dict):
        raise AssertionError("Kitchen proof is not an object")
    rendered, state = proof.get("rendered"), proof.get("current")
    if not isinstance(rendered, dict) or not isinstance(state, dict):
        raise AssertionError("Kitchen proof lacks current/rendered snapshots")
    observed, at = proof.get("observedAt"), rendered.get("at")
    if not all(finite(value) and value > 0 for value in (observed, at, android_now_high)):
        raise AssertionError("Invalid Kitchen observation clock")
    if at > observed or observed > android_now_high:
        raise AssertionError("Kitchen frame has a future timestamp")
    if android_now_high - observed > 2000 or android_now_high - at > 2000:
        raise AssertionError("Kitchen frame is stale (>2 seconds)")
    fields = ("sessionId", "mode", "place", "space", "room", "floor", "active", "position",
              "velocity", "input", "distance", "stage", "carrying", "station", "renderedFrames",
              "frameMs", "footprints", "measuredDoors", "drawCalls", "triangles")
    if any(key not in state or key not in rendered or state[key] != rendered[key] for key in fields):
        raise AssertionError("Kitchen state differs from its actually rendered frame")
    session = state["sessionId"]
    if not isinstance(session, str) or not re.fullmatch(r"reedbank-kitchen-[a-z0-9]+-[a-z0-9]+", session):
        raise AssertionError("Invalid Reedbank Kitchen scene identity")
    if expected_session is not None and session != expected_session:
        raise AssertionError("Kitchen scene changed during input")
    if (state["mode"] != "settlement" or state["place"] != "reedbank" or state["space"] != "kitchen"
            or state["active"] is not True):
        raise AssertionError("Kitchen proof is not an active Reedbank interior")
    for key, length in (("position", 3), ("velocity", 2), ("input", 2)):
        value = state[key]
        if not isinstance(value, list) or len(value) != length or not all(finite(item) for item in value):
            raise AssertionError("Invalid Kitchen " + key)
    for key in ("floor", "stage", "renderedFrames", "footprints", "measuredDoors", "drawCalls", "triangles"):
        if type(state[key]) is not int:
            raise AssertionError("Kitchen " + key + " must be an integer")
    if (state["floor"] != 0 or state["position"][2] != 2.4 or state["room"] not in ROOMS
            or measured_room(state["position"]) != state["room"]):
        raise AssertionError("Kitchen proof is outside its measured available +2.4 m ground floor")
    if state["stage"] not in range(6) or state["carrying"] != carrying(state["stage"]):
        raise AssertionError("Kitchen stage and carried basket disagree")
    if (state["renderedFrames"] < 1 or state["footprints"] != 1 or state["measuredDoors"] != 8
            or state["drawCalls"] <= 0 or state["triangles"] <= 0):
        raise AssertionError("Kitchen lacks its authored geometry or completed draw")
    if any(not finite(state[key]) or state[key] < 0 for key in ("distance", "frameMs")):
        raise AssertionError("Invalid Kitchen motion timing")
    if state["station"] not in (None, "serving", "basket", "wash", "token", "departures"):
        raise AssertionError("Unknown Kitchen furnishing")
    # Every other invariant, including freshness and current/drawn equality,
    # must pass before entry may classify this one completed draw as pending.
    # Normal observations still reject it; only the existing entry wait catches
    # this specific exception, without accepting pixels or sending more input.
    if state["renderedFrames"] == 1:
        raise KitchenFirstDrawPending(state)
    return copy.deepcopy(state)


def prior_world_digest(report):
    # Prior acceptance evidence must not be silently rewritten by this scope.
    selected = {key: report.get(key) for key in ("scope", "checks", "journey_attempts", "journey_run_id",
                "journey_victory", "settlement_rooms", "way02", "apk_sha256", "package", "serial")}
    return hashlib.sha256(json.dumps(selected, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def require_prerequisites(smoke, native, world_api, prefix_elapsed_s):
    report, extra = smoke.report, smoke.report.get("way02")
    if (not finite(prefix_elapsed_s) or not 0 <= prefix_elapsed_s <= WORLD_PREFIX_SECONDS):
        raise AssertionError("Original world prefix exceeded its unchanged 1200-second bound")
    if (report.get("status") not in ("running", "passed") or report.get("errors") != []
            or report.get("scope") != world_api.SCOPE
            or world_api.REQUIRED_CHECKS - set(report.get("checks", []))
            or set(report.get("settlement_rooms", [])) != world_api.ROOMS
            or report.get("journey_attempts") != 1):
        raise AssertionError("Kitchen requires every actual original WAY-01/Latchford acceptance gate")
    victory = report.get("journey_victory", {})
    if (not report.get("journey_run_id") or victory.get("phase") != "won"
            or victory.get("run_id") != report["journey_run_id"]):
        raise AssertionError("Kitchen lacks its actual earned WAY-01 victory")
    if (not smoke.way02_enabled or not isinstance(extra, dict) or extra.get("attempts") != 1
            or world_api.WAY02_CHECKS - set(extra.get("checks", []))
            or not extra.get("run_id") or extra["run_id"] == report["journey_run_id"]):
        raise AssertionError("Kitchen requires every actual single-attempt WAY-02 acceptance gate")
    second = extra.get("victory", {})
    world_api.require_way02_victory(second, extra["run_id"], second.get("proof", {}).get("observedAt"))
    journals = extra.get("banked_journals", {})
    if (journals.get("way02-08-won-journal") is None
            or journals.get("way02-10-cold-won-journal") != journals["way02-08-won-journal"]):
        raise AssertionError("Kitchen requires the actually banked and cold-restored Reedbank journal")
    if (not smoke.current_pids or not smoke.clock_calibration or smoke.log is None or smoke.log.poll() is not None
            or report.get("package") != native.PACKAGE or not report.get("serial")
            or not isinstance(report.get("apk_sha256"), str)
            or not re.fullmatch(r"[0-9a-f]{64}", report["apk_sha256"])):
        raise AssertionError("Kitchen must reuse the same identified APK, current app and live observer")
    if "reedbank_kitchen" in report:
        raise AssertionError("Kitchen acceptance cannot be retried or appended twice")
    return copy.deepcopy(journals["way02-10-cold-won-journal"])


def require_inventory(before, after, reward):
    for item in (before, after):
        if (not isinstance(item, dict) or set(item) != {"discoveries", "gems", "coins"}
                or any(type(value) is not int or value < 0 for value in item.values())):
            raise AssertionError("Kitchen lacks an unambiguous visible journal inventory")
    if (after["coins"] != before["coins"] + reward or after["gems"] != before["gems"]
            or after["discoveries"] != before["discoveries"]):
        raise AssertionError("Kitchen changed currency/discoveries beyond its one observed reward")


def require_reentry(before, after, previous_pids, current_pids, *, cold=False):
    if after["sessionId"] == before["sessionId"]:
        raise AssertionError("Kitchen reentry reused the previous scene")
    if cold and (not previous_pids or not current_pids or set(previous_pids).intersection(current_pids)):
        raise AssertionError("Kitchen cold recovery requires a new app PID")
    if any(before[key] != after[key] for key in STABLE_FIELDS):
        raise AssertionError("Kitchen reentry changed exact saved pose, stage or carried basket")


class StationaryKitchenObserver:
    def __init__(self, session, pids):
        if not pids:
            raise AssertionError("Kitchen rest requires a current app PID")
        self.session, self.pids = session, frozenset(pids)
        self.previous, self.first, self.count = None, None, 0

    def observe(self, observation, now):
        if not isinstance(observation, dict) or observation.get("pid") not in self.pids:
            raise AssertionError("Kitchen rest proof is not from the current app PID")
        state = validate_kitchen_frame(observation.get("proof"), now, self.session)
        at = observation["proof"]["rendered"]["at"]
        if self.previous:
            prior = self.previous["proof"]["current"]
            prior_at = self.previous["proof"]["rendered"]["at"]
            if observation["pid"] != self.previous["pid"]:
                raise AssertionError("Kitchen app PID changed during rest")
            if state["renderedFrames"] < prior["renderedFrames"] or at < prior_at:
                raise AssertionError("Kitchen stationary draws moved backwards")
            if state["renderedFrames"] == prior["renderedFrames"]:
                if state != prior or at != prior_at:
                    raise AssertionError("Repeated Kitchen draw changed its contents")
                return None
            if at <= prior_at:
                raise AssertionError("A new Kitchen draw needs a later timestamp")
        self.previous = copy.deepcopy(observation)
        if any(state["input"]) or math.hypot(*state["velocity"]) > 1e-9:
            self.first, self.count = None, 0
            return None
        if self.first is None or any(state[key] != self.first["proof"]["current"][key] for key in STABLE_FIELDS):
            self.first, self.count = self.previous, 1
        else:
            self.count += 1
        span = at - self.first["proof"]["rendered"]["at"]
        if self.count >= 3 and span >= 250:
            return {"first": self.first, "last": self.previous, "draw_count": self.count, "span_ms": span}
        return None


def require_carried_crossing(before, after, door_x, from_room, to_room, stage):
    if (stage not in (2, 3) or before["stage"] != stage or after["stage"] != stage
            or before["carrying"] != carrying(stage) or after["carrying"] != carrying(stage)
            or before["room"] != from_room or after["room"] != to_room
            or before["sessionId"] != after["sessionId"]
            or (before["position"][0] - door_x) * (after["position"][0] - door_x) >= 0
            or any(abs(state["position"][1] + 6) >= TARGET_TOLERANCE for state in (before, after))
            or after["distance"] <= before["distance"]):
        raise AssertionError("Physical carried crossing did not traverse the measured 1.2 m doorway")


class KitchenContinuation:
    def __init__(self, smoke, native, world_api):
        self.host, self.native, self.api = smoke, native, world_api
        self.started = time.monotonic()
        self.baseline = require_prerequisites(smoke, native, world_api, self.started - smoke.started)
        self.prior_digest = prior_world_digest(smoke.report)
        self.deadline = self.started + KITCHEN_SECONDS
        self.last = None
        self.report = {"scope": SCOPE, "status": "running", "checks": [], "rooms": [], "waypoints": [],
            "input_events": [], "interactions": [], "stationary": [], "door_crossings": [], "frames": {},
            "journals": {}, "atlas": [], "render_samples": [], "discarded_render_samples": 0,
            "entry_readiness": [],
            "apk_sha256": smoke.report["apk_sha256"], "package": native.PACKAGE, "serial": smoke.report["serial"],
            "prefix_elapsed_s": self.started - smoke.started, "prefix_limit_s": WORLD_PREFIX_SECONDS,
            "scope_limit_s": KITCHEN_SECONDS, "original_world_evidence_sha256": self.prior_digest,
            "limits": ["Same installed APK and original current-PID collector; no independent physical-device claim",
                "Rendered pose/stage/carry and visible journal/atlas only; no hidden full-profile equality proof",
                "Observed draw workload/timing samples are not GPU timer queries or sustained performance acceptance"]}
        smoke.report["reedbank_kitchen"] = self.report

    def remaining(self, limit=None, deadline=None):
        left = min(self.deadline, deadline if deadline is not None else self.deadline) - time.monotonic()
        if left <= 0:
            raise AssertionError("Kitchen exceeded its separately bounded acceptance deadline")
        return left if limit is None else min(left, limit)

    def tree(self):
        self.remaining()
        result = self.host.tree()
        if any(error.lower() in label.lower() for error in ERROR_LABELS for label in result[2]):
            raise AssertionError("A visible Reedbank save or graphics error appeared")
        self.remaining()
        return result

    def foreground(self):
        self.remaining()
        self.host.foreground()
        self.remaining()

    def visible_control(self, nodes, label, viewport, *, clickable=False):
        item = self.host.label_node(nodes, label, clickable=clickable)
        if not item:
            return None
        bounds, node = item
        width, height = viewport
        if (node.get("visible-to-user") == "false" or node.get("enabled") == "false"
                or not (0 <= bounds[0] < bounds[2] <= width and 0 <= bounds[1] < bounds[3] <= height)):
            return None
        return bounds

    def tap(self, label, timeout=20):
        deadline = time.monotonic() + self.remaining(timeout)
        while time.monotonic() < deadline:
            _, nodes, _ = self.tree()
            viewport = self.host.timed("kitchen-window", self.host.device.window_size)
            bounds = self.visible_control(nodes, label, viewport, clickable=True)
            if bounds:
                self.foreground()
                self.remaining(deadline=deadline)
                x, y = (bounds[0] + bounds[2]) // 2, (bounds[1] + bounds[3]) // 2
                self.host.timed("kitchen-tap:" + label, lambda: self.host.device.click(x, y))
                self.report["input_events"].append({"kind": "tap", "label": label, "point": [x, y],
                    "bounds": bounds, "elapsed_s": time.monotonic() - self.started})
                self.remaining(deadline=deadline)
                return
            time.sleep(min(.12, self.remaining(deadline=deadline)))
        raise AssertionError("Visible enabled Kitchen control did not appear: " + label)

    def read_frame(self, session=None, excluded_session=None):
        self.remaining()
        if not self.host.current_pids or not self.host.clock_calibration:
            raise AssertionError("Kitchen observation lost its current app PID or clock")
        if self.host.log is None or self.host.log.poll() is not None:
            raise AssertionError("Kitchen observation lost the original logcat collector")
        path = Path(self.native.OUT) / "logcat.txt"
        if not path.exists():
            return None
        with path.open("rb") as stream:
            stream.seek(0, 2)
            stream.seek(max(0, stream.tell() - 262144))
            result = self.api.latest_settlement_proof(stream.read().decode("utf-8", errors="replace"), self.host.current_pids)
        if result is None:
            return None
        pid, proof = result
        if (excluded_session is not None and isinstance(proof, dict) and isinstance(proof.get("current"), dict)
                and proof["current"].get("sessionId") == excluded_session):
            return None  # Only a specifically known outgoing scene, never a stale new frame.
        now = self.host.android_upper()
        try:
            state = validate_kitchen_frame(proof, now, session)
        except KitchenFirstDrawPending as pending:
            pending.observation = {"pid": pid, "proof": copy.deepcopy(proof), "age_upper_ms": now - proof["rendered"]["at"]}
            raise
        previous = self.last
        self.last = {"pid": pid, "proof": copy.deepcopy(proof), "age_upper_ms": now - proof["rendered"]["at"]}
        if state["room"] not in self.report["rooms"]:
            self.report["rooms"].append(state["room"])
        if not previous or (pid, state["sessionId"], state["renderedFrames"]) != (
                previous["pid"], previous["proof"]["current"]["sessionId"], previous["proof"]["current"]["renderedFrames"]):
            samples = self.report["render_samples"]
            samples.append({"pid": pid, **{key: state[key] for key in ("sessionId", "renderedFrames", "frameMs", "drawCalls", "triangles")},
                            "renderedAt": proof["rendered"]["at"]})
            if len(samples) > 2000:
                del samples[0]
                self.report["discarded_render_samples"] += 1
        return state

    def wait_frame(self, predicate, description, timeout=20, session=None, excluded_session=None, *, initial_entry=False):
        if initial_entry and session is not None:
            raise AssertionError("First-draw waiting is limited to a new Kitchen entry")
        deadline = time.monotonic() + self.remaining(timeout)
        last, entry = None, None
        pids = frozenset(self.host.current_pids)
        expected_session = session
        while time.monotonic() < deadline:
            if initial_entry and frozenset(self.host.current_pids) != pids:
                raise AssertionError("Current app PID set changed during Kitchen entry")
            try:
                last = self.read_frame(expected_session, excluded_session)
            except KitchenFirstDrawPending as pending:
                if not initial_entry:
                    raise
                observation = pending.observation
                if entry is None:
                    expected_session = pending.state["sessionId"]
                    entry = {"description": description, "pending": copy.deepcopy(observation)}
                    self.report["entry_readiness"].append(entry)
                elif (observation["pid"] != entry["pending"]["pid"]
                        or observation["proof"]["rendered"] != entry["pending"]["proof"]["rendered"]
                        or observation["proof"]["current"] != entry["pending"]["proof"]["current"]):
                    raise AssertionError("Kitchen first completed draw changed while entry was pending")
                last = None
            if last is not None and predicate(last):
                self.remaining(deadline=deadline)
                if entry is not None:
                    if (self.last["pid"] != entry["pending"]["pid"]
                            or self.last["proof"]["rendered"]["at"] <= entry["pending"]["proof"]["rendered"]["at"]):
                        raise AssertionError("Kitchen entry lacks a newer draw from its same app PID")
                    entry["ready"] = copy.deepcopy(self.last)
                return last
            time.sleep(min(.06, self.remaining(deadline=deadline)))
        raise AssertionError("Fresh Kitchen frame did not show " + description + "; last=" + str(last))

    def stationary(self, session, description, timeout=8):
        self.foreground()
        deadline = time.monotonic() + self.remaining(timeout)
        pids = frozenset(self.host.current_pids)
        observer = StationaryKitchenObserver(session, pids)
        while time.monotonic() < deadline:
            if frozenset(self.host.current_pids) != pids:
                raise AssertionError("Current app PID set changed during Kitchen rest")
            state = self.read_frame(session)
            if state is not None:
                result = observer.observe(self.last, self.host.android_upper())
                if result:
                    self.remaining(deadline=deadline)
                    self.report["stationary"].append({"description": description, **result})
                    return copy.deepcopy(result["last"]["proof"]["current"])
            time.sleep(min(.06, self.remaining(deadline=deadline)))
        raise AssertionError("Kitchen did not reach exact rendered rest: " + description)

    def visible(self, name, session, timeout=90):
        deadline = time.monotonic() + self.remaining(timeout)
        while time.monotonic() < deadline:
            before = self.read_frame(session)
            _, nodes, labels = self.tree()
            viewport = self.host.timed("kitchen-visible-window", self.host.device.window_size)
            if (before is not None and not LOADING_LABELS.intersection(labels)
                    and self.visible_control(nodes, "LEAVE KITCHEN", viewport, clickable=True)
                    and self.visible_control(nodes, "360 degree movement joystick", viewport)):
                self.foreground()
                boundary = self.host.android_upper()
                self.wait_frame(lambda state: state["renderedFrames"] > before["renderedFrames"]
                    and self.last["proof"]["rendered"]["at"] > boundary,
                    "post-overlay Kitchen draw", self.remaining(deadline=deadline), session)
                captured_before = copy.deepcopy(self.last)
                self.host.rendered(name, self.host.capture(name))
                after = self.read_frame(session)
                if after is None or any(after[key] != captured_before["proof"]["current"][key] for key in STABLE_FIELDS):
                    raise AssertionError("Kitchen changed pose/objective during its actual screenshot")
                self.remaining(deadline=deadline)
                self.report["frames"][name] = {"before": captured_before, "after": copy.deepcopy(self.last)}
                return after
            time.sleep(min(.12, self.remaining(deadline=deadline)))
        raise AssertionError("Kitchen loading overlay did not dismiss with visible controls")

    def enter(self, name):
        outgoing = (self.last or self.host.last_settlement_observation or {}).get("proof", {}).get("current", {}).get("sessionId")
        self.tap("Enter Reedbank Kitchen", timeout=self.remaining(90))
        frame = self.wait_frame(lambda state: True, "initial earned Kitchen scene", timeout=90,
                                excluded_session=outgoing, initial_entry=True)
        if frame["sessionId"] == outgoing:
            raise AssertionError("Kitchen entry reused its outgoing renderer")
        return self.visible(name, frame["sessionId"])

    def walk(self, target, session, room):
        stopped = lambda state: not any(state["input"]) and math.hypot(*state["velocity"]) < .08
        initial = self.wait_frame(stopped, "movement start at rest", session=session)
        deadline = time.monotonic() + self.remaining(max(45, 15 + math.dist(initial["position"][:2], target) * 2))
        _, nodes, _ = self.tree()
        viewport = self.host.timed("kitchen-joystick-window", self.host.device.window_size)
        bounds = self.visible_control(nodes, "360 degree movement joystick", viewport)
        if not bounds:
            raise AssertionError("Kitchen joystick is not visible inside the viewport")
        pids = frozenset(self.host.current_pids)
        waypoint = {"target": target, "room": room, "before": initial, "pulses": [], "status": "FAIL"}
        self.report["waypoints"].append(waypoint)
        centre = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]
        learned, held = 0, False

        def touch(action, point):
            self.host.timed("kitchen-touch:" + action, lambda: getattr(self.host.device.touch, action)(round(point[0]), round(point[1])))

        try:
            while time.monotonic() < deadline:
                if frozenset(self.host.current_pids) != pids:
                    raise AssertionError("Kitchen PID changed during physical movement")
                before = self.wait_frame(stopped, "physical pulse at rest", self.remaining(deadline=deadline), session)
                delta = [target[i] - before["position"][i] for i in (0, 1)]
                distance = math.hypot(*delta)
                if distance < TARGET_TOLERANCE:
                    if before["room"] != room or (math.dist(initial["position"][:2], target) >= TARGET_TOLERANCE
                            and before["distance"] <= initial["distance"]):
                        raise AssertionError("Kitchen waypoint lacks actual movement into its measured room")
                    waypoint.update(after=before, status="PASS")
                    return before
                self.foreground()
                plan = self.api.settlement_pulse(distance, before["frameMs"], learned, bounds, delta)
                pulse = {"before": before, **plan}
                waypoint["pulses"].append(pulse)
                began = time.monotonic()
                held = True
                touch("down", plan["point"])
                active = self.wait_frame(lambda state: self.api.acknowledges_settlement_input(before, state, plan["input"]),
                    "actual Kitchen joystick deflection", self.remaining(2, deadline), session)
                time.sleep(max(0, min(plan["hold_ms"] / 1000 - (time.monotonic() - began), self.remaining(deadline=deadline))))
                touch("up", centre)
                held = False
                after = self.wait_frame(lambda state: state["renderedFrames"] > active["renderedFrames"] and stopped(state),
                    "physical release and braking", self.remaining(deadline=deadline), session)
                moved = after["distance"] - before["distance"]
                if moved < 0:
                    raise AssertionError("Kitchen continuous movement distance went backwards")
                learned = max(plan["base_gain"], 1.25 * moved / math.hypot(*active["input"]), .8 * learned)
                pulse.update(active=active, after=after, travel=moved, learned_gain=learned,
                             duration_ms=(time.monotonic() - began) * 1000)
            raise AssertionError("Physical Kitchen joystick did not reach the narrow measured target " + str(target))
        finally:
            if held:
                touch("up", centre)

    def interact(self, station, label, stage, reply, session):
        before = self.stationary(session, "before " + label)
        if before["station"] != station:
            raise AssertionError("Kitchen interaction is not near its actual furnishing")
        self.tap("Interact with " + label)
        deadline = time.monotonic() + self.remaining(20)
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            if any(value.startswith(reply) for value in labels):
                boundary = self.host.android_upper()
                after = self.wait_frame(lambda state: state["stage"] == stage
                    and state["carrying"] == carrying(stage) and state["renderedFrames"] > before["renderedFrames"]
                    and self.last["proof"]["rendered"]["at"] > boundary,
                    "post-input Kitchen objective/dialogue", self.remaining(deadline=deadline), session)
                if after["position"] != before["position"] or any(after["input"]) or math.hypot(*after["velocity"]) > 1e-9:
                    raise AssertionError("Kitchen pickup/use moved the resting character")
                self.report["interactions"].append({"station": station, "label": label, "reply": reply,
                    "before": before, "after": after, "proof": copy.deepcopy(self.last)})
                return after
            time.sleep(min(.12, self.remaining(deadline=deadline)))
        raise AssertionError("One actual Kitchen interaction lacks its visible reply: " + reply)

    def journal(self, name):
        self.tap("Open discovery journal")
        self.host.wait_label("The world remembers.", timeout=self.remaining(20))
        deadline = time.monotonic() + self.remaining(20)
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            values = {tuple(map(int, match.groups())) for label in labels
                if (match := re.fullmatch(r"(\d+) discoveries · (\d+) banked relics · (\d+) coins", label))}
            if len(values) == 1:
                discoveries, gems, coins = next(iter(values))
                result = {"discoveries": discoveries, "gems": gems, "coins": coins}
                self.report["journals"][name] = result
                self.host.capture(name)
                self.host.scroll_to_label("Back to the expedition")
                self.tap("Back to the expedition")
                self.remaining()
                return result
            time.sleep(min(.12, self.remaining(deadline=deadline)))
        raise AssertionError("Kitchen journal inventory was not visibly unambiguous")

    def atlas(self, name, *, open_map):
        if open_map:
            self.tap("Explore the world map")
        labels = ("You are in Reedbank. Complete a travel board to reach the next location. A failed journey leaves you at its departure point.",
                  "3/15 LOCATIONS", "2/16 ROUTES", "5 GAME DAYS", "Departures from Reedbank",
                  "Road · 48 km · 3 planning days · Travelled")
        for label in labels:
            self.remaining()
            self.host.scroll_to_label(label)
            self.remaining()
        self.host.capture(name)
        self.report["atlas"].append({"name": name, "asserted_visible_labels": list(labels)})
        self.host.scroll_to_label("Close world map", direction="up")
        self.tap("Close world map")

    def leave(self):
        self.tap("LEAVE KITCHEN")
        self.host.wait_label(self.native.ENTRY, timeout=self.remaining(90), clickable=True)

    def cold_carry(self, before):
        resting = self.stationary(before["sessionId"], "before direct mid-carry force-stop")
        if any(resting[key] != before[key] for key in STABLE_FIELDS) or resting["stage"] != 2 or resting["carrying"] != "empty":
            raise AssertionError("Kitchen changed its exact mid-carry checkpoint before force-stop")
        previous = set(self.host.current_pids)
        self.remaining()
        # This must be the first navigation/lifecycle action after exact rest.
        # No LEAVE KITCHEN, atlas or journal UI may save on our behalf here.
        self.host.launch(cold=True)
        self.host.wait_label(self.native.ENTRY, timeout=self.remaining(90), clickable=True)
        self.host.coin_balance(self.baseline["coins"])
        restored = self.enter("reedbank-04-cold-basket")
        require_reentry(resting, restored, previous, self.host.current_pids, cold=True)
        self.report["cold_recovery"] = {"before": resting, "after": restored,
            "previous_pids": sorted(previous), "current_pids": sorted(self.host.current_pids),
            "handoff": "force-stop directly after stationary rendered stage2 pickup; no ordinary exit/save navigation"}
        return restored

    def checked(self, key, **evidence):
        if key not in CHECKS or key in self.report["checks"]:
            raise AssertionError("Unknown or duplicate Kitchen acceptance check")
        self.remaining()
        self.report["checks"].append(key)
        self.host.mark("Reedbank Kitchen: " + key, **evidence)

    def cross(self, before, target, session, door_x, from_room, to_room, stage):
        after = self.walk(target, session, to_room)
        require_carried_crossing(before, after, door_x, from_room, to_room, stage)
        self.report["door_crossings"].append({"door_center": [door_x, -6, 2.4], "width_m": 1.2,
            "carried_radius_m": .52, "before": before, "after": after})
        return after

    def run(self):
        before_journal = self.journal("reedbank-00-earned-journal")
        require_inventory(self.baseline, before_journal, 0)
        self.atlas("reedbank-00-earned-atlas", open_map=True)
        state = self.enter("reedbank-01-entry")
        if state["stage"] != 0 or state["carrying"] is not None or state["position"] != [-120, -8, 2.4]:
            raise AssertionError("First earned Kitchen entry did not use its disclosed interior staging")
        self.checked("earned_reedbank_entry", frame=state)
        session = state["sessionId"]
        self.walk([-120, -6], session, "Passage/stairs")
        self.walk([-124, -6], session, "Common room")
        self.walk([-129.95, -6.9], session, "Common room")
        self.interact("serving", "Long serving table", 1, "OPTIONAL KITCHEN CARRY.", session)
        self.walk([-126, -6], session, "Common room")
        self.walk([-124.1, -4.1], session, "Common room")
        pickup = self.interact("basket", "Repaired river basket", 2, "BASKET COLLECTED.", session)
        self.visible("reedbank-03-collected-basket", session)
        state = self.cold_carry(pickup)
        self.checked("cold_empty_basket_restore", **self.report["cold_recovery"])
        session = state["sessionId"]
        before = self.walk([-124, -6], session, "Common room")
        before = self.cross(before, [-120, -6], session, -122, "Common room", "Passage/stairs", 2)
        self.cross(before, [-116, -6], session, -118, "Passage/stairs", "Kitchen", 2)
        self.walk([-110.05, -5], session, "Kitchen")
        self.interact("wash", "Covered wash bench", 3, "BASKET PREPARED.", session)
        self.visible("reedbank-05-prepared-in-kitchen", session)
        before = self.walk([-116, -6], session, "Kitchen")
        before = self.cross(before, [-120, -6], session, -118, "Kitchen", "Passage/stairs", 3)
        self.cross(before, [-124, -6], session, -122, "Passage/stairs", "Common room", 3)
        self.checked("four_carried_door_crossings", crossings=len(self.report["door_crossings"]))
        self.walk([-124.1, -4.1], session, "Common room")
        self.interact("basket", "Repaired river basket", 4, "BASKET RETURNED.", session)
        self.walk([-126, -6], session, "Common room")
        self.walk([-129.95, -6.9], session, "Common room")
        self.interact("serving", "Long serving table", 5, "KITCHEN CARRY COMPLETE.", session)
        self.interact("serving", "Long serving table", 5, "Your kitchen carry is already recorded.", session)
        self.visible("reedbank-06-complete", session)
        self.checked("carry_complete", stages=[item["after"]["stage"] for item in self.report["interactions"]])
        self.leave()
        earned = self.journal("reedbank-07-complete-journal")
        require_inventory(self.baseline, earned, 10)
        state = self.enter("reedbank-08-complete-reentry")
        if state["stage"] != 5 or state["carrying"] is not None:
            raise AssertionError("Completed Kitchen carry did not persist")
        session = state["sessionId"]
        self.interact("serving", "Long serving table", 5, "Your kitchen carry is already recorded.", session)
        self.walk([-124, -6], session, "Common room")
        self.walk([-120, -6], session, "Passage/stairs")
        self.walk([-120, -8], session, "Passage/stairs")
        before_atlas = self.stationary(session, "before Reedbank departures")
        if before_atlas["station"] != "departures":
            raise AssertionError("Kitchen departures require actual furnishing proximity")
        pids = set(self.host.current_pids)
        self.tap("Interact with Reedbank departures")
        self.atlas("reedbank-09-departures", open_map=False)
        restored = self.enter("reedbank-10-atlas-reentry")
        require_reentry(before_atlas, restored, pids, self.host.current_pids)
        if self.host.current_pids != pids:
            raise AssertionError("Ordinary Kitchen atlas reentry unexpectedly changed the app PID")
        self.report["atlas_reentry"] = {"before": before_atlas, "after": restored, "pids": sorted(pids)}
        self.checked("atlas_exact_reentry", **self.report["atlas_reentry"])
        self.leave()
        after = self.journal("reedbank-11-reentered-journal")
        require_inventory(earned, after, 0)
        self.checked("reward_once", before=self.baseline, earned=earned, reentered=after)
        if set(self.report["rooms"]) != ROOMS:
            raise AssertionError("Kitchen did not physically reach all three public rooms")
        self.checked("three_public_rooms", rooms=self.report["rooms"])
        if CHECKS - set(self.report["checks"]) or prior_world_digest(self.host.report) != self.prior_digest:
            raise AssertionError("Kitchen acceptance is incomplete or altered prior world evidence")
        self.remaining()
        self.report.update(status="passed", duration_s=round(time.monotonic() - self.started, 3))
        return self.report


def continue_reedbank_kitchen(smoke, *, native, world_api):
    """Append one separately bounded scope using the caller's existing runner."""
    continuation = KitchenContinuation(smoke, native, world_api)
    try:
        return continuation.run()
    except BaseException as error:
        continuation.report.update(status="failed", error=f"{type(error).__name__}: {error}",
                                   duration_s=round(time.monotonic() - continuation.started, 3))
        raise


if __name__ == "__main__":
    raise SystemExit("Kitchen is an additive earned-state scope. Invoke it from the already-validated live world runner; no standalone reset or replay is permitted.")
