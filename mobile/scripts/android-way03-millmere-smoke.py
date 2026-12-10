#!/usr/bin/env python3
"""Earned Android WAY03 and Millmere continuation.

Runs the unchanged WAY01/Latchford/WAY02/Kitchen driver, then appends two
separate 300-second scopes. No save injection, seed/obstacle reads, hidden
arrival command, old-PID fallback or restart of a lost journey is permitted.
Full Expedition/Classic and source/package/signing gates remain separate.
"""
from __future__ import annotations

import copy
import hashlib
from functools import lru_cache
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import sys
import subprocess
import time


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(filename))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


world = load("madger_way03_original_world", "android-world-journey-smoke.py")
native = world.native
RIVER_SECONDS = 300
MILLMERE_SECONDS = 300
PREFIX_SECONDS = 2100  # Original world 1200 + existing Kitchen 900, unchanged.
RIVER_MARKER = "MADGER_OFFLINE_RIVER_FRAME "
SETTLEMENT_MARKER = "MADGER_OFFLINE_SETTLEMENT_FRAME "
RIVER_FIELDS = ("mode", "tick", "distance", "x", "vx", "speed", "heading", "hull",
    "berthTicks", "rendered", "frameAt", "drawCalls", "triangles", "sessionId",
    "runId", "revision", "cargo", "contactCooldown", "used", "routeId", "courseId",
    "active", "renderedFrames", "input")
RIVER_SAVED = ("runId", "mode", "revision", "tick", "distance", "x", "vx", "speed",
    "heading", "hull", "contactCooldown", "berthTicks", "cargo", "used", "routeId", "courseId")
MILLMERE_FIELDS = ("sessionId", "mode", "place", "space", "room", "floor", "active",
    "position", "velocity", "input", "distance", "stage", "station", "renderedFrames",
    "frameMs", "drawCalls", "triangles", "upperWallsHidden", "upperWallsTotal")
MILLMERE_SAVED = ("position", "stage", "space", "room", "floor")
RIVER_CHECKS = frozenset({"earned_departure", "physical_helm", "cold_mid_voyage",
    "actual_docking", "cold_docked_confirmation", "earned_arrival_once"})
MILLMERE_CHECKS = frozenset({"earned_records_entry", "two_public_rooms",
    "cold_notices_recovery", "completed_visit", "exact_reentry", "economy_unchanged"})
ERROR_LABELS = ("Voyage save needs attention", "River graphics unavailable",
    "Voyage save interrupted", "The exact voyage save is not confirmed",
    "Records House save needs attention", "Millmere graphics unavailable",
    "The exact Records House save is not confirmed", "Save interrupted.",
    "Save not confirmed.", "Graphics interrupted; voyage paused.")
ROOMS = frozenset({"Passage/stairs", "Public reading"})


def finite(value):
    return type(value) in (int, float) and math.isfinite(value)


class FirstDrawPending(AssertionError):
    def __init__(self, state):
        super().__init__("Only the first completed draw is available")
        self.state = copy.deepcopy(state)
        self.observation = None


def common_frame(proof, now, fields, session=None):
    if not isinstance(proof, dict):
        raise AssertionError("Post-draw proof is not an object")
    current, rendered = proof.get("current"), proof.get("rendered")
    if not isinstance(current, dict) or not isinstance(rendered, dict):
        raise AssertionError("Missing current/rendered snapshots")
    at, observed = rendered.get("at"), proof.get("observedAt")
    if not all(finite(v) and v > 0 for v in (at, observed, now)):
        raise AssertionError("Invalid native clock")
    if at > observed or observed > now:
        raise AssertionError("Future native draw or receipt")
    if now - at > 2000 or now - observed > 2000:
        raise AssertionError("Native draw is stale (>2 seconds)")
    if any(k not in current or k not in rendered or current[k] != rendered[k] for k in fields):
        raise AssertionError("Current state differs from the completed draw")
    if current.get("active") is not True:
        raise AssertionError("Inactive native surface")
    if session is not None and current["sessionId"] != session:
        raise AssertionError("Renderer session changed during input")
    if (type(current["renderedFrames"]) is not int or current["renderedFrames"] < 1
            or any(type(current[k]) is not int or current[k] <= 0 for k in ("drawCalls", "triangles"))):
        raise AssertionError("Missing completed geometry")
    if (not isinstance(current["input"], list) or len(current["input"]) != 2
            or any(not finite(v) or abs(v) > 1.000001 for v in current["input"])):
        raise AssertionError("Invalid observed physical input")
    return copy.deepcopy(current)


def validate_river(proof, now, session=None, run_id=None):
    s = common_frame(proof, now, RIVER_FIELDS, session)
    if (not isinstance(s["sessionId"], str) or not re.fullmatch(r"way03-[a-z0-9]+-[a-z0-9]+", s["sessionId"])
            or not isinstance(s["runId"], str) or not re.fullmatch(r"expedition-\d+-\d+", s["runId"])
            or run_id is not None and s["runId"] != run_id):
        raise AssertionError("River identity changed or is invalid")
    if s["routeId"] != "WAY-03" or s["courseId"] != "way03-upstream-river" or type(s["revision"]) is not int or s["revision"] != 1:
        raise AssertionError("Wrong directional river course")
    for key in ("tick", "hull", "contactCooldown", "berthTicks", "cargo", "rendered"):
        if type(s[key]) is not int or s[key] < 0:
            raise AssertionError("Invalid integer river state: " + key)
    if s["rendered"] != s["renderedFrames"] or not finite(s["frameAt"]) or s["frameAt"] < 0:
        raise AssertionError("Invalid completed river frame")
    if any(not finite(s[k]) for k in ("distance", "x", "vx", "speed", "heading")):
        raise AssertionError("Nonfinite river physics")
    if (s["mode"] not in ("paused", "running", "docked", "lost") or not 0 <= s["distance"] <= 720
            or not 0 <= s["speed"] <= 10.5 or abs(s["vx"]) > 6.2 or abs(s["heading"]) > .48
            or s["hull"] > 3 or s["contactCooldown"] > 120 or s["berthTicks"] > min(240, s["tick"])):
        raise AssertionError("River physics outside authored bounds")
    centre, _, half_width = channel(s["distance"])
    if abs(s["x"] - centre) > half_width - .55 + 1e-8:
        raise AssertionError("Rendered boat is beyond its channel")
    ids = s["used"]
    if (not isinstance(ids, list) or any(type(i) is not int or not 30000 <= i <= 30033 for i in ids)
            or len(set(ids)) != len(ids) or sum(i % 2 for i in ids) != s["cargo"]):
        raise AssertionError("Invalid saved river contact/cargo identities")
    if s["mode"] == "docked":
        if (not 710 <= s["distance"] <= 718 or abs(s["x"] - 2.4) > .55
                or s["speed"] != 0 or s["vx"] != 0 or abs(s["heading"]) > .18
                or s["hull"] <= 0 or s["berthTicks"] != 240):
            raise AssertionError("Distance alone cannot prove a docked arrival")
    elif s["mode"] == "lost":
        if s["berthTicks"] != 0 or not (s["hull"] == 0 or s["distance"] == 720):
            raise AssertionError("Invalid terminal river loss")
    elif s["hull"] <= 0 or s["distance"] >= 720 or s["berthTicks"] == 240:
        raise AssertionError("Invalid nonterminal river state")
    if s["renderedFrames"] == 1:
        raise FirstDrawPending(s)
    return s


@lru_cache(maxsize=1)
def millmere_geometry():
    # Execute the frozen production geometry once, before physical movement.
    # This is a static measured floor plan, not game/profile/seed inspection.
    base = Path(__file__).resolve().parents[1] / "public" / "blackroot"
    script = """import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const base=process.argv[1],m=await import(pathToFileURL(path.join(base,'millmere-layout.mjs')).href);
const layout=m.createMillmereLayout(JSON.parse(fs.readFileSync(path.join(base,'canon/millmere-3.0.json'),'utf8')));
process.stdout.write(JSON.stringify({radius:m.MILLMERE_RADIUS,floor:m.MILLMERE_FLOOR,
 solids:[...layout.wallSegments,...layout.closedDoors].map(s=>s.box)}));"""
    result = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", script, str(base)],
        text=True, encoding="utf-8", timeout=20))
    if (result.get("floor") != 1.2 or result.get("radius") != .37 or not result.get("solids")
            or any(len(box) != 4 or not all(finite(v) for v in box) or box[2] <= 0 or box[3] <= 0
                   for box in result["solids"])):
        raise AssertionError("Invalid actual production Millmere collision geometry")
    result["source_sha256"] = {name: hashlib.sha256((base / name).read_bytes()).hexdigest()
        for name in ("millmere-layout.mjs", "latchford-layout.mjs", "reedbank-layout.mjs", "canon/millmere-3.0.json")}
    return result


def measured_millmere_pose(position):
    x, n, h = position
    geometry = millmere_geometry()
    radius = geometry["radius"]
    if h != geometry["floor"] or abs(x) > 12 - radius or abs(n) > 9 - radius or room_at(position) not in ROOMS:
        return False
    for cx, cn, width, depth in geometry["solids"]:
        lo_x, hi_x, lo_n, hi_n = cx - width / 2, cx + width / 2, cn - depth / 2, cn + depth / 2
        if lo_x <= x <= hi_x and lo_n <= n <= hi_n:
            return False
        closest_x, closest_n = max(lo_x, min(hi_x, x)), max(lo_n, min(hi_n, n))
        if math.hypot(x - closest_x, n - closest_n) < radius - 1e-8:
            return False
    return True


def room_at(position):
    x, n, h = position
    if h != 1.2:
        return None
    if -2 <= x < 2 and -9 <= n < 9:
        return "Passage/stairs"
    if -12 <= x < -2 and -9 <= n < -1:
        return "Public reading"
    return None


def validate_millmere(proof, now, session=None):
    s = common_frame(proof, now, MILLMERE_FIELDS, session)
    if (not isinstance(s["sessionId"], str) or not re.fullmatch(r"millmere-records-[a-z0-9]+-[a-z0-9]+", s["sessionId"])
            or s["mode"] != "settlement" or s["place"] != "millmere" or s["space"] != "records"
            or type(s["floor"]) is not int or s["floor"] != 0):
        raise AssertionError("Wrong Millmere renderer or floor")
    for key, length in (("position", 3), ("velocity", 2)):
        if not isinstance(s[key], list) or len(s[key]) != length or not all(finite(v) for v in s[key]):
            raise AssertionError("Invalid Millmere " + key)
    if s["room"] not in ROOMS or room_at(s["position"]) != s["room"] or not measured_millmere_pose(s["position"]):
        raise AssertionError("Millmere pose is outside the two measured public rooms")
    if type(s["stage"]) is not int or s["stage"] not in range(3):
        raise AssertionError("Invalid public visit stage")
    if (s["station"] not in (None, "public-records", "departure")
            or any(not finite(s[k]) or s[k] < 0 for k in ("distance", "frameMs"))
            or type(s["upperWallsTotal"]) is not int or s["upperWallsTotal"] != 14
            or type(s["upperWallsHidden"]) is not int or not 0 <= s["upperWallsHidden"] <= 14):
        raise AssertionError("Invalid Millmere authored rendering proof")
    if s["renderedFrames"] == 1:
        raise FirstDrawPending(s)
    return s


def latest_proof(raw, pids, marker):
    lines = raw.splitlines() if raw.endswith("\n") else raw.splitlines()[:-1]
    for line in reversed(lines):
        m = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
        if not m or m[1] not in pids:
            continue
        if re.search(r"^ERROR:|MADGER_RENDER_START_ERROR|MADGER_RENDER_FRAME_ERROR", m[2]):
            raise AssertionError("Current native renderer reported an error: " + m[2])
        offset = m[2].find(marker)
        if offset >= 0:
            try:
                proof = json.JSONDecoder().raw_decode(m[2][offset + len(marker):])[0]
            except ValueError as error:
                raise AssertionError("Malformed latest native frame") from error
            return m[1], proof
    return None


def channel(distance):
    """Public arcade channel geometry; no seed or concealed obstacle read."""
    t = max(0, min(720, distance))
    taper = max(0, min(1, (710 - t) / 65))
    return math.sin(t / 61) * 1.5 * taper, math.sin(t / 31) * .85 * taper, 4.7 + math.cos(t / 47) * .65


def helm_command(s):
    centre, cross, _ = channel(s["distance"])
    target = 2.4 if s["distance"] > 670 else centre
    stable = s["distance"] >= 710 and abs(s["x"] - 2.4) < .35 and abs(s["vx"]) < .2
    steer = 0 if stable else max(-1, min(1, (target - s["x"]) * .7 - s["vx"] * .35 - cross * .22))
    throttle = 1 if s["distance"] < 680 else .35 if s["distance"] < 707 else .18 if s["distance"] < 712 else -1
    return steer, throttle


def helm_point(bounds, steer, throttle):
    x1, y1, x2, y2 = bounds
    if x2 <= x1 or y2 <= y1 or any(not finite(v) or abs(v) > 1 for v in (steer, throttle)):
        raise AssertionError("Invalid visible helm target")
    axis = lambda v: 0 if v == 0 else math.copysign(.08 + .92 * abs(v), v)
    x = x1 + (x2 - x1) * (.5 + .5 * axis(steer))
    y = y1 + (y2 - y1) * (.5 - .5 * axis(throttle))
    return [round(max(x1 + 1, min(x2 - 1, x))), round(max(y1 + 1, min(y2 - 1, y)))]


def validate_helm_acquisitions(report, command_count):
    """Check capture-only DOWNs separately from actual target MOVE commands.
    The caller must authenticate report samples against the retained native log.
    """
    def require(condition, message):
        if not condition:
            raise AssertionError("Native helm acquisition: " + message)
    inputs = report.get("inputs", [])
    acquisitions = report.get("river", {}).get("helm_acquisitions", [])
    require(isinstance(inputs, list) and isinstance(acquisitions, list) and len(acquisitions) == 2,
            "initial and cold-recovery captures are required")
    downs = [i for i, item in enumerate(inputs) if item.get("scope") == "river" and item.get("kind") == "touch:down"]
    moves = [item for item in inputs if item.get("scope") == "river" and item.get("kind") == "touch:move"]
    require(type(command_count) is int and command_count == len(moves),
            "capture-only DOWN must not inflate target commands")
    captured, identities = [], []
    for item in acquisitions:
        indices, bounds = item.get("input_indices"), item.get("bounds")
        require(isinstance(indices, list) and len(indices) == 2 and all(type(i) is int for i in indices)
                and 0 <= indices[0] < len(inputs) and indices[1] == indices[0] + 1 and indices[1] < len(inputs),
                "missing adjacent DOWN/MOVE input records")
        require(isinstance(bounds, list) and len(bounds) == 4 and all(finite(v) for v in bounds)
                and bounds[0] < bounds[2] and bounds[1] < bounds[3], "invalid visible bounds")
        before, receipt = item["before"], item["receipt"]
        # read() refreshes android_now_high even when the exact completed frame
        # is unchanged. Match its canonical proof, then validate its own clock.
        def retained(sample):
            return any(all(sample[key] == saved.get(key) for key in ("kind", "pid", "proof"))
                       for saved in report.get("samples", []))
        require(retained(before) and retained(receipt)
                and before["kind"] == receipt["kind"] == "river" and before["pid"] == receipt["pid"],
                "acquisition must use authenticated same-PID samples")
        old = validate_river(before["proof"], before["android_now_high"])
        state = validate_river(receipt["proof"], receipt["android_now_high"], old["sessionId"], old["runId"])
        boundary = item.get("move_boundary_android")
        require(old["mode"] == state["mode"] == "running" and old["input"] == [0, 0]
                and state["renderedFrames"] > old["renderedFrames"] and finite(boundary)
                and 0 < before["proof"]["rendered"]["at"] <= boundary < receipt["proof"]["rendered"]["at"]
                and state["input"][1] > .8, "missing fresh post-MOVE positive held power")
        centre, target = helm_point(bounds, 0, 0), helm_point(bounds, *helm_command(old))
        down, move = (inputs[i] for i in indices)
        require(down.get("kind") == "touch:down" and move.get("kind") == "touch:move"
                and down.get("scope") == move.get("scope") == "river"
                and down.get("point") == centre and move.get("point") == target,
                "expected neutral-centre capture then the computed target")
        began, elapsed = item.get("started_elapsed_s"), item.get("duration_s")
        require(finite(began) and began >= 0 and finite(elapsed) and 0 < elapsed < 2
                and item.get("limit_s") == 2 and finite(down.get("elapsed_s")) and finite(move.get("elapsed_s"))
                and began <= down["elapsed_s"] <= move["elapsed_s"] <= began + elapsed,
                "DOWN, MOVE and receipt must fit the original two-second interval")
        captured.append(indices[0])
        identities.append((receipt["pid"], state["sessionId"], state["runId"]))
    require(captured == downs and len(set(captured)) == 2, "unexpected or duplicated helm acquisition")
    require(identities[0][0] != identities[1][0] and identities[0][1] != identities[1][1]
            and identities[0][2] == identities[1][2], "cold reacquisition must use the same run in its new PID/scene")
    return len(moves)


def require_cold(before, after, old_pids, new_pids, fields):
    if not new_pids or set(old_pids).intersection(new_pids) or before["sessionId"] == after["sessionId"]:
        raise AssertionError("Cold recovery needs a new app PID and renderer")
    if any(before[key] != after[key] for key in fields):
        raise AssertionError("Cold recovery changed exact saved progression")


def prefix_digest(report):
    keys = ("scope", "checks", "journey_attempts", "journey_run_id", "journey_victory",
            "settlement_rooms", "way02", "reedbank_kitchen", "apk_sha256", "package", "serial")
    return hashlib.sha256(json.dumps({k: report.get(k) for k in keys},
        sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def require_prefix(host, elapsed):
    r, kitchen = host.report, host.report.get("reedbank_kitchen", {})
    if not finite(elapsed) or not 0 <= elapsed <= PREFIX_SECONDS:
        raise AssertionError("The unchanged original world/Kitchen allowance was exceeded")
    if (r.get("status") not in ("running", "passed") or r.get("errors") != [] or r.get("scope") != world.SCOPE
            or world.REQUIRED_CHECKS - set(r.get("checks", []))
            or world.WAY02_CHECKS - set(r.get("way02", {}).get("checks", []))
            or kitchen.get("status") != "passed" or world.reedbank.CHECKS - set(kitchen.get("checks", []))
            or kitchen.get("apk_sha256") != r.get("apk_sha256")
            or not 0 <= kitchen.get("prefix_elapsed_s", -1) <= 1200
            or not 0 <= kitchen.get("duration_s", -1) <= 900
            or not host.way02_enabled or not host.reedbank_enabled):
        raise AssertionError("River requires the entire unchanged earned native prefix")
    if (r.get("journey_attempts") != 1 or r["way02"].get("attempts") != 1
            or set(r.get("settlement_rooms", [])) != world.ROOMS
            or r.get("journey_victory", {}).get("phase") != "won"
            or r["journey_victory"].get("run_id") != r.get("journey_run_id")):
        raise AssertionError("The prefix lacks its actual one-attempt route victories")
    victory = r["way02"].get("victory", {})
    world.require_way02_victory(victory, r["way02"].get("run_id"), victory.get("proof", {}).get("observedAt"))
    if (not host.current_pids or not host.clock_calibration or host.log is None or host.log.poll() is not None
            or not re.fullmatch(r"[0-9a-f]{64}", r.get("apk_sha256", ""))
            or r.get("package") != native.PACKAGE or not r.get("serial")
            or "river_millmere" in r):
        raise AssertionError("River must use the same identified APK and live native observer once")
    baseline = kitchen.get("journals", {}).get("reedbank-11-reentered-journal")
    world.reedbank.require_inventory(baseline, baseline, 0)
    return copy.deepcopy(baseline)


class Continuation:
    def __init__(self, host):
        started = time.monotonic()
        baseline = require_prefix(host, started - host.started)
        self.initialize(host, started, baseline, host.report, started - host.started)

    def initialize(self, host, started, baseline, prefix_report, prefix_elapsed):
        """Shared observations; callers must establish their distinct prefix provenance."""
        self.host = host
        self.started = started
        self.baseline = copy.deepcopy(baseline)
        self.prefix_report = prefix_report
        self.prior = prefix_digest(prefix_report)
        self.deadline = self.started + RIVER_SECONDS
        self.kind = "river"
        self.last = {}
        self.run_id = None
        self.report = {"status": "running", "scope": "earned-way03-millmere",
            "apk_sha256": host.report["apk_sha256"], "package": native.PACKAGE,
            "serial": host.report["serial"], "prefix_elapsed_s": prefix_elapsed,
            "prefix_limit_s": PREFIX_SECONDS, "original_prefix_sha256": self.prior,
            "river": {"status": "running", "limit_s": RIVER_SECONDS, "checks": [], "attempts": 0, "helm_receipts": {}},
            "millmere": {"status": "pending", "limit_s": MILLMERE_SECONDS, "checks": []},
            "inputs": [], "validation_candidates": [], "samples": [], "frames": {},
            "ui_captures": {}, "journals": {}, "atlas": [], "waypoints": [],
            "entry_readiness": [], "rooms": [],
            "limits": ["Same identified APK, same native observer and physically earned original prefix",
                "Rendered progression and visible journal/atlas; no private profile or seed access",
                "Host emulator only; not physical-phone or sustained GPU-performance acceptance"]}
        host.report["river_millmere"] = self.report

    def remaining(self, maximum=None, deadline=None, operation="local operation"):
        now = time.monotonic()
        if now >= self.deadline:
            raise AssertionError(self.kind + " exceeded its separate 300-second allowance")
        if deadline is not None and now >= deadline:
            raise AssertionError(self.kind + " local deadline expired: " + operation)
        left = min(self.deadline, self.deadline if deadline is None else deadline) - now
        return left if maximum is None else min(maximum, left)

    def foreground(self):
        self.remaining()
        self.host.foreground()
        self.remaining()

    def tree(self):
        self.remaining()
        result = self.host.tree()
        if any(error.lower() in label.lower() for error in ERROR_LABELS for label in result[2]):
            raise AssertionError("Visible new-world save/render error")
        self.remaining()
        return result

    def control(self, label, timeout=20, clickable=False, *, enabled=True):
        if type(enabled) is not bool or not enabled and clickable:
            raise ValueError("Disabled-state lookup is for display presence only")
        deadline = time.monotonic() + self.remaining(timeout)
        operation = f"native control {label!r} (local limit {timeout:g}s)"
        while time.monotonic() < deadline:
            _, nodes, _ = self.tree()
            viewport = self.host.timed("new-world-window", self.host.device.window_size)
            found = self.host.label_node(nodes, label, enabled=enabled, clickable=clickable)
            if found:
                bounds, node = found
                enabled_state = node.get("enabled") != "false" if enabled else node.get("enabled") == "false"
                if (node.get("visible-to-user") != "false" and enabled_state
                        and node.get("package") == native.PACKAGE
                        and 0 <= bounds[0] < bounds[2] <= viewport[0]
                        and 0 <= bounds[1] < bounds[3] <= viewport[1]):
                    self.remaining(deadline=deadline, operation=operation)
                    return bounds
            time.sleep(min(.08, self.remaining(deadline=deadline, operation=operation)))
        raise AssertionError("Visible native control not ready: " + label)

    def tap(self, label, timeout=20):
        bounds = self.control(label, timeout, clickable=True)
        self.foreground()
        point = [(bounds[0] + bounds[2]) // 2, (bounds[1] + bounds[3]) // 2]
        self.host.timed("new-world-tap:" + label, lambda: self.host.device.click(*point))
        self.report["inputs"].append({"kind": "tap", "label": label, "bounds": bounds,
            "point": point, "elapsed_s": time.monotonic() - self.started})
        self.remaining()

    def touch(self, action, point):
        self.remaining()
        self.host.timed(self.kind + "-touch:" + action,
            lambda: getattr(self.host.device.touch, action)(round(point[0]), round(point[1])))
        self.report["inputs"].append({"kind": "touch:" + action, "point": list(point),
            "scope": self.kind, "elapsed_s": time.monotonic() - self.started})
        self.remaining()

    def read(self, session=None, excluded=None):
        self.remaining()
        if not self.host.current_pids or not self.host.clock_calibration or self.host.log.poll() is not None:
            raise AssertionError("Lost current-PID native observer")
        path = native.OUT / "logcat.txt"
        with path.open("rb") as stream:
            stream.seek(0, 2)
            stream.seek(max(0, stream.tell() - 262144))
            raw = stream.read().decode("utf-8", errors="replace")
        marker = RIVER_MARKER if self.kind == "river" else SETTLEMENT_MARKER
        parsed = latest_proof(raw, self.host.current_pids, marker)
        if parsed is None:
            return None
        pid, proof = parsed
        if excluded is not None and isinstance(proof, dict) and proof.get("current", {}).get("sessionId") == excluded:
            return None
        now = self.host.android_upper()
        candidate = {"kind": self.kind, "pid": pid, "proof": copy.deepcopy(proof), "android_now_high": now}
        self.report["validation_candidates"].append(candidate)
        if len(self.report["validation_candidates"]) > 24:
            del self.report["validation_candidates"][0]
        try:
            state = (validate_river(proof, now, session, self.run_id) if self.kind == "river"
                     else validate_millmere(proof, now, session))
        except FirstDrawPending as pending:
            pending.observation = candidate
            raise
        previous = self.last.get(self.kind)
        if previous and previous["pid"] == pid and previous["proof"]["current"]["sessionId"] == state["sessionId"]:
            old, old_at = previous["proof"]["current"], previous["proof"]["rendered"]["at"]
            frame, at = state["renderedFrames"], proof["rendered"]["at"]
            if frame < old["renderedFrames"] or at < old_at:
                raise AssertionError("Completed native draw moved backwards")
            if frame == old["renderedFrames"] and (state != old or at != old_at):
                raise AssertionError("Repeated native draw changed contents")
            if frame > old["renderedFrames"] and at <= old_at:
                raise AssertionError("A new native draw needs a newer timestamp")
        self.last[self.kind] = candidate
        if not previous or (pid, state["sessionId"], state["renderedFrames"]) != (
                previous["pid"], previous["proof"]["current"]["sessionId"], previous["proof"]["current"]["renderedFrames"]):
            self.report["samples"].append(candidate)
        if self.kind == "millmere" and state["room"] not in self.report["rooms"]:
            self.report["rooms"].append(state["room"])
        return state

    def wait(self, predicate, description, timeout=20, session=None, excluded=None, initial=False):
        deadline = time.monotonic() + self.remaining(timeout)
        pids = frozenset(self.host.current_pids)
        expected, pending, last = session, None, None
        if initial and session is not None:
            raise AssertionError("First-draw grace is limited to a new scene")
        while time.monotonic() < deadline:
            if pids != frozenset(self.host.current_pids):
                raise AssertionError("PID changed inside a native observation")
            try:
                last = self.read(expected, excluded)
            except FirstDrawPending as error:
                if not initial:
                    raise
                if pending is None:
                    pending = copy.deepcopy(error.observation)
                    expected = error.state["sessionId"]
                elif error.observation["pid"] != pending["pid"] or error.observation["proof"] != pending["proof"]:
                    raise AssertionError("First native draw changed while pending")
                last = None
            if last is not None and predicate(last):
                self.remaining(deadline=deadline)
                if pending:
                    ready = self.last[self.kind]
                    if ready["pid"] != pending["pid"] or ready["proof"]["rendered"]["at"] <= pending["proof"]["rendered"]["at"]:
                        raise AssertionError("Entry did not advance its same-PID completed draw")
                    self.report["entry_readiness"].append({"description": description, "pending": pending, "ready": copy.deepcopy(ready)})
                return last
            time.sleep(min(.04, self.remaining(deadline=deadline)))
        raise AssertionError("Native observation did not show " + description + "; last=" + str(last))

    def stable(self, session, fields, description, timeout=8):
        first, previous, count = None, None, 0
        deadline = time.monotonic() + self.remaining(timeout)
        while time.monotonic() < deadline:
            state = self.read(session)
            if state is not None:
                receipt = self.last[self.kind]
                if previous and state["renderedFrames"] == previous["proof"]["current"]["renderedFrames"]:
                    time.sleep(min(.04, self.remaining(deadline=deadline)))
                    continue
                previous = copy.deepcopy(receipt)
                stopped = not any(state["input"]) and (state["mode"] != "running" if self.kind == "river"
                          else math.hypot(*state["velocity"]) <= 1e-9)
                if not stopped:
                    first, count = None, 0
                elif first is None or any(state[k] != first["proof"]["current"][k] for k in fields):
                    first, count = copy.deepcopy(receipt), 1
                else:
                    count += 1
                if first and count >= 3 and receipt["proof"]["rendered"]["at"] - first["proof"]["rendered"]["at"] >= 250:
                    self.report.setdefault("stationary", []).append({"description": description,
                        "first": first, "last": copy.deepcopy(receipt), "draw_count": count})
                    return copy.deepcopy(state)
            time.sleep(min(.04, self.remaining(deadline=deadline)))
        raise AssertionError("No exact stationary native proof: " + description)

    def capture(self, name, state, *, scene=True):
        if scene:
            if self.kind == "millmere":
                self.control("360 degree movement joystick")
                self.control("LEAVE RECORDS HOUSE", clickable=True)
            else:
                if state["mode"] != "paused" or any(state["input"]):
                    raise AssertionError("River scene capture requires a paused, released helm")
                self.control("Proportional river helm", enabled=False)
                self.control("Resume voyage", clickable=True)
            boundary = self.host.android_upper()
            state = self.wait(lambda s: s["renderedFrames"] > state["renderedFrames"]
                and self.last[self.kind]["proof"]["rendered"]["at"] > boundary,
                "actual post-overlay draw", session=state["sessionId"])
            if self.kind == "river" and (state["mode"] != "paused" or any(state["input"])):
                raise AssertionError("River scene changed from paused, released display before capture")
        before = copy.deepcopy(self.last[self.kind])
        image = self.host.capture(name)
        if scene:
            self.host.rendered(name, image)
        after = self.read(state["sessionId"])
        fields = RIVER_SAVED if self.kind == "river" else MILLMERE_SAVED
        if after is None or any(after[k] != state[k] for k in fields):
            raise AssertionError("Native state changed during capture")
        target = "frames" if scene else "ui_captures"
        self.report[target][name] = {"before": before, "after": copy.deepcopy(self.last[self.kind])}
        return after

    def checked(self, check, **evidence):
        expected = RIVER_CHECKS if self.kind == "river" else MILLMERE_CHECKS
        checks = self.report[self.kind]["checks"]
        if check not in expected or check in checks:
            raise AssertionError("Unknown or duplicate new-world gate")
        self.remaining()
        checks.append(check)
        self.host.mark(self.kind + ": " + check, **evidence)

    def journal(self, name):
        self.tap("Open discovery journal")
        deadline = time.monotonic() + self.remaining(20)
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            values = {tuple(map(int, m.groups())) for label in labels
                      if (m := re.fullmatch(r"(\d+) discoveries · (\d+) banked relics · (\d+) coins", label))}
            if len(values) == 1:
                d, g, c = next(iter(values))
                result = {"discoveries": d, "gems": g, "coins": c}
                world.reedbank.require_inventory(self.baseline, result, 0)
                self.report["journals"][name] = result
                self.host.capture(name)
                self.host.scroll_to_label("Back to the expedition")
                self.tap("Back to the expedition")
                return result
            time.sleep(min(.08, self.remaining(deadline=deadline)))
        raise AssertionError("New-world journal is not unambiguous")

    def atlas(self, name, *, open_map, millmere, close=True):
        if open_map:
            self.tap("Explore the world map")
        place, locations, routes, days = ("Millmere", 4, 3, 7) if millmere else ("Reedbank", 3, 2, 5)
        labels = [f"You are in {place}. Complete a travel board to reach the next location. A failed journey leaves you at its departure point.",
                  f"{locations}/15 LOCATIONS", f"{routes}/16 ROUTES", f"{days} GAME DAYS", f"Departures from {place}"]
        for label in labels:
            self.remaining()
            self.host.scroll_to_label(label)
            self.remaining()
        self.host.capture(name)
        self.report["atlas"].append({"name": name, "asserted_visible_labels": labels})
        if close:
            self.host.scroll_to_label("Close world map", direction="up")
            self.tap("Close world map")

    def acquire_helm(self, bounds, state):
        # Native diagnostic 3afccf7c: an edge DOWN produced brake input;
        # neutral centre DOWN followed by a captured MOVE produced real power.
        # The caller owns release before DOWN, including uncertain dispatch errors.
        before = copy.deepcopy(self.last["river"])
        if before["proof"]["current"] != state or state["input"] != [0, 0]:
            raise AssertionError("Helm acquisition baseline is not the current neutral native receipt")
        centre, point = helm_point(bounds, 0, 0), helm_point(bounds, *helm_command(state))
        index = len(self.report["inputs"])
        began = time.monotonic()
        deadline = began + 2
        self.remaining(deadline=deadline, operation="physical helm acquisition")
        self.touch("down", centre)
        self.remaining(deadline=deadline, operation="physical helm acquisition")
        self.touch("move", point)
        move_boundary = self.host.android_upper()
        self.remaining(deadline=deadline, operation="physical helm acquisition")
        after = self.wait(lambda s: s["renderedFrames"] > state["renderedFrames"] and s["input"][1] > .8
            and self.last["river"]["proof"]["rendered"]["at"] > move_boundary,
            "actual held native throttle", timeout=self.remaining(deadline=deadline,
                operation="physical helm acquisition"), session=state["sessionId"])
        finished = time.monotonic()
        self.remaining(deadline=deadline, operation="physical helm acquisition")
        self.report["river"].setdefault("helm_acquisitions", []).append({
            "input_indices": [index, index + 1], "bounds": list(bounds),
            "move_boundary_android": move_boundary,
            "started_elapsed_s": began - self.started, "duration_s": finished - began, "limit_s": 2,
            "before": before, "receipt": copy.deepcopy(self.last["river"])})
        return after

    def cold_river(self, state, name):
        before = self.stable(state["sessionId"], RIVER_SAVED, "before direct river cold stop")
        old = set(self.host.current_pids)
        self.host.launch(cold=True)
        after = self.wait(lambda s: s["mode"] == before["mode"], "same pending river after cold launch",
                          timeout=self.remaining(90), excluded=before["sessionId"], initial=True)
        require_cold(before, after, old, self.host.current_pids, RIVER_SAVED)
        self.capture(name, after, scene=after["mode"] == "paused")
        self.report["river"].setdefault("cold_recoveries", []).append({"before": before, "after": after,
            "previous_pids": sorted(old), "current_pids": sorted(self.host.current_pids),
            "handoff": "direct force-stop from paused or terminal scene; no map, save/exit or checkpoint injection"})
        return after

    def resume_river(self, before):
        self.tap("Resume voyage")
        state = self.wait(lambda s: s["mode"] == "running" and s["tick"] > before["tick"],
            "same river running after real resume", session=before["sessionId"])
        if state["runId"] != before["runId"]:
            raise AssertionError("Resume changed river identity")
        return state

    def begin_river(self):
        self.atlas("river-00-earned-reedbank", open_map=True, millmere=False, close=False)
        self.host.scroll_to_label("Travel to Millmere")
        self.report["river"]["attempts"] = 1
        self.tap("Travel to Millmere")
        first = self.wait(lambda s: s["mode"] == "paused", "earned paused river intent",
                          timeout=90, initial=True)
        if first["tick"] != 0 or first["distance"] != 0 or first["hull"] != 3:
            raise AssertionError("River did not start from a fresh earned departure")
        self.run_id = first["runId"]
        return first

    def run_river(self):
        first = self.begin_river()
        self.capture("river-01-departure", first)
        self.checked("earned_departure", frame=first)
        state = self.resume_river(first)
        bounds = self.control("Proportional river helm")
        centre = helm_point(bounds, 0, 0)
        self.foreground()
        helm_boundary = self.host.android_upper()
        held, recovered, commands = False, False, 0
        try:
            while self.remaining() > 0:
                current = self.read(state["sessionId"])
                if current is None:
                    time.sleep(.04)
                    continue
                state = current
                if self.last["river"]["proof"]["rendered"]["at"] > helm_boundary:
                    steer_seen, power_seen = state["input"]
                    for key, qualifies in (("port", steer_seen < -.05), ("starboard", steer_seen > .05),
                            ("power", power_seen > .8), ("partial_power", .05 < power_seen < .7),
                            ("brake", power_seen < -.8)):
                        if qualifies:
                            self.report["river"]["helm_receipts"].setdefault(key, copy.deepcopy(self.last["river"]))
                if state["mode"] == "lost":
                    raise AssertionError("The one actual river attempt was lost")
                if state["mode"] == "docked":
                    break
                if state["mode"] != "running":
                    raise AssertionError("River unexpectedly paused during physical helm control")
                if not recovered and state["distance"] >= 240:
                    if held:
                        self.touch("up", centre)
                        held = False
                    self.tap("Pause voyage")
                    paused = self.wait(lambda s: s["mode"] == "paused" and not any(s["input"]),
                        "one physical mid-river pause", session=state["sessionId"])
                    if not 240 <= paused["distance"] < 520:
                        raise AssertionError("Cold river recovery missed its midcourse interval")
                    self.capture("river-02-paused", paused)
                    state = self.cold_river(paused, "river-03-cold-restored")
                    self.checked("cold_mid_voyage", **self.report["river"]["cold_recoveries"][-1])
                    state = self.resume_river(state)
                    bounds = self.control("Proportional river helm")
                    centre = helm_point(bounds, 0, 0)
                    self.foreground()
                    recovered = True
                if held:
                    self.touch("move", helm_point(bounds, *helm_command(state)))
                else:
                    # Own cleanup before dispatch: DOWN may reach Android before
                    # a transport or post-dispatch deadline error is reported.
                    held = True
                    state = self.acquire_helm(bounds, state)
                commands += 1  # One computed target; neutral capture is not a command.
                time.sleep(min(.06, self.remaining()))
        finally:
            if held:
                # Release remains a cleanup obligation even if the scope expired.
                self.host.timed("river-touch:cleanup-up", lambda: self.host.device.touch.up(*centre))
        if not recovered or commands < 100 or state["mode"] != "docked":
            raise AssertionError("Incomplete physical single-attempt river voyage")
        terminal = self.stable(state["sessionId"], RIVER_SAVED, "confirmed docked physics")
        self.control("Confirm Millmere arrival", clickable=True)
        self.capture("river-04-docked", terminal, scene=False)
        if set(self.report["river"]["helm_receipts"]) != {"port", "starboard", "power", "partial_power", "brake"}:
            raise AssertionError("Native helm lacks actual signed steering, full/partial power or brake receipts")
        validate_helm_acquisitions(self.report, commands)
        self.checked("physical_helm", commands=commands, receipts=self.report["river"]["helm_receipts"])
        self.checked("actual_docking", terminal=terminal, dwell_ticks=240)
        terminal = self.cold_river(terminal, "river-05-cold-docked")
        self.control("Confirm Millmere arrival", clickable=True)
        self.checked("cold_docked_confirmation", frame=terminal)
        self.tap("Confirm Millmere arrival")
        self.atlas("river-06-earned-millmere", open_map=False, millmere=True)
        self.journal("river-07-earned-journal")
        old = set(self.host.current_pids)
        self.host.launch(cold=True)
        self.control(native.ENTRY, timeout=90, clickable=True)
        if not self.host.current_pids or old.intersection(self.host.current_pids):
            raise AssertionError("Earned arrival recovery reused its old PID")
        self.atlas("river-08-cold-arrival", open_map=True, millmere=True)
        self.journal("river-09-cold-arrival-journal")
        self.checked("earned_arrival_once", previous_pids=sorted(old),
                     current_pids=sorted(self.host.current_pids))
        if RIVER_CHECKS - set(self.report["river"]["checks"]):
            raise AssertionError("Missing river checks")
        self.report["river"].update(status="passed", duration_s=time.monotonic() - self.started)


    def enter_millmere(self, name):
        outgoing = self.last.get("millmere", {}).get("proof", {}).get("current", {}).get("sessionId")
        self.tap("Enter Millmere Records House", timeout=90)
        state = self.wait(lambda s: True, "earned Records House entry", timeout=90,
                          excluded=outgoing, initial=True)
        return self.capture(name, state)

    def walk(self, target, room):
        state = self.wait(lambda s: not any(s["input"]) and math.hypot(*s["velocity"]) < .08,
                          "Millmere movement starts at rest")
        session, pids = state["sessionId"], frozenset(self.host.current_pids)
        bounds = self.control("360 degree movement joystick")
        cx, cy = (bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2
        radius = min(bounds[2] - bounds[0], bounds[3] - bounds[1]) * 48 / 130
        started = time.monotonic()
        deadline = started + self.remaining(30)
        record = {"target": list(target), "room": room, "before": state, "status": "running", "commands": 0}
        self.report["waypoints"].append(record)
        held, reached = False, False
        self.foreground()
        try:
            while time.monotonic() < deadline:
                if pids != frozenset(self.host.current_pids):
                    raise AssertionError("PID changed during physical Millmere movement")
                current = self.read(session)
                if current is None:
                    time.sleep(.04)
                    continue
                state = current
                dx, dn = target[0] - state["position"][0], target[1] - state["position"][1]
                distance, speed = math.hypot(dx, dn), math.hypot(*state["velocity"])
                if distance < .10 and speed < .20:
                    reached = True
                    break
                gain = max(1, distance * .7)
                ix, yn = dx * .7 / gain, dn * .7 / gain
                point = [round(cx + radius * ix), round(cy - radius * yn)]
                self.touch("move" if held else "down", point)
                held = True
                record["commands"] += 1
                if record["commands"] == 1:
                    previous = state["renderedFrames"]
                    self.wait(lambda s: s["renderedFrames"] > previous
                        and math.hypot(*s["input"]) > .01,
                        "actual new Millmere joystick deflection", timeout=2, session=session)
                time.sleep(min(.06, self.remaining(deadline=deadline)))
        finally:
            if held:
                self.host.timed("millmere-touch:cleanup-up", lambda: self.host.device.touch.up(round(cx), round(cy)))
        if not reached:
            raise AssertionError("Native joystick did not reach the measured waypoint " + str(target))
        state = self.stable(session, MILLMERE_SAVED, "rest at measured waypoint")
        if state["room"] != room or math.dist(state["position"][:2], target) >= .12:
            raise AssertionError("Released native waypoint is outside the requested room/target")
        if state["distance"] <= record["before"]["distance"] and math.dist(record["before"]["position"][:2], target) > .10:
            raise AssertionError("Millmere waypoint lacks real continuous movement")
        record.update(status="passed", after=state, duration_s=time.monotonic() - started)
        return state

    def run_millmere(self):
        self.kind = "millmere"
        began = time.monotonic()
        self.deadline = began + MILLMERE_SECONDS
        self.report["millmere"].update(status="running", started_after_river_s=began - self.started, measured_geometry=millmere_geometry())
        first = self.enter_millmere("millmere-01-entry")
        if first["position"] != [0, -7, 1.2] or first["stage"] != 0 or first["room"] != "Passage/stairs":
            raise AssertionError("First earned Millmere entry differs from measured public staging")
        self.checked("earned_records_entry", frame=first)
        self.walk([0, -5], "Passage/stairs")
        self.walk([-4, -5], "Public reading")
        before = self.walk([-8, -6], "Public reading")
        if before["station"] != "public-records":
            raise AssertionError("Public notices interaction requires physical proximity")
        self.tap("Interact with Public canal notices")
        stage1 = self.wait(lambda s: s["stage"] == 1 and s["renderedFrames"] > before["renderedFrames"],
            "actual notice interaction", session=before["sessionId"])
        if stage1["position"] != before["position"]:
            raise AssertionError("Stationary notice interaction changed character position")
        self.capture("millmere-02-notices", stage1)
        saved = self.stable(stage1["sessionId"], MILLMERE_SAVED, "before direct stage1 cold stop")
        old = set(self.host.current_pids)
        self.host.launch(cold=True)
        self.control(native.ENTRY, timeout=90, clickable=True)
        after = self.enter_millmere("millmere-03-cold-notices")
        require_cold(saved, after, old, self.host.current_pids, MILLMERE_SAVED)
        self.report["millmere"]["cold_recovery"] = {"before": saved, "after": after,
            "previous_pids": sorted(old), "current_pids": sorted(self.host.current_pids),
            "handoff": "force-stop directly at saved public notices; no leave/map/save navigation"}
        self.checked("cold_notices_recovery", **self.report["millmere"]["cold_recovery"])
        self.walk([-4, -5], "Public reading")
        self.walk([0, -5], "Passage/stairs")
        at_exit = self.walk([0, -7], "Passage/stairs")
        if set(self.report["rooms"]) != ROOMS or at_exit["station"] != "departure":
            raise AssertionError("Measured public visit or exit proximity is incomplete")
        self.checked("two_public_rooms", rooms=self.report["rooms"], door=[-2, -5, 1.2], width_m=1.2)
        self.tap("Interact with Records House exit")
        self.atlas("millmere-04-completed-atlas", open_map=False, millmere=True)
        self.journal("millmere-05-completed-journal")
        complete = self.enter_millmere("millmere-06-completed-reentry")
        if complete["stage"] != 2 or complete["position"] != at_exit["position"]:
            raise AssertionError("Physical Records House exit did not durably complete the task")
        self.checked("completed_visit", before=at_exit, after=complete)
        saved = self.stable(complete["sessionId"], MILLMERE_SAVED, "before completed cold reentry")
        old = set(self.host.current_pids)
        self.host.launch(cold=True)
        self.control(native.ENTRY, timeout=90, clickable=True)
        after = self.enter_millmere("millmere-07-cold-completed")
        require_cold(saved, after, old, self.host.current_pids, MILLMERE_SAVED)
        self.checked("exact_reentry", before=saved, after=after,
                     previous_pids=sorted(old), current_pids=sorted(self.host.current_pids))
        self.tap("LEAVE RECORDS HOUSE")
        self.control(native.ENTRY, timeout=90, clickable=True)
        self.journal("millmere-08-final-journal")
        self.atlas("millmere-09-final-atlas", open_map=True, millmere=True)
        self.checked("economy_unchanged", journals=self.report["journals"])
        if MILLMERE_CHECKS - set(self.report["millmere"]["checks"]):
            raise AssertionError("Missing Millmere checks")
        self.remaining()
        self.report["millmere"].update(status="passed", duration_s=time.monotonic() - began)

    def run(self):
        try:
            self.run_river()
            self.run_millmere()
            if prefix_digest(self.prefix_report) != self.prior:
                raise AssertionError("New continuation altered original world/Kitchen evidence")
            self.report.update(status="passed", duration_s=time.monotonic() - self.started)
        except BaseException as error:
            self.report[self.kind].update(status="failed", error=f"{type(error).__name__}: {error}")
            self.report.update(status="failed", duration_s=time.monotonic() - self.started)
            raise


class RiverWorldSmoke(world.WorldJourneySmoke):
    def __init__(self):
        super().__init__()
        if not self.way02_enabled or not self.reedbank_enabled:
            raise ValueError("The earned WAY03 driver requires MADGER_ANDROID_WAY02=1 and MADGER_ANDROID_REEDBANK=1")

    def run(self):
        super().run()
        Continuation(self).run()

    def validate_scope(self, authored):
        super().validate_scope(authored)
        extra = self.report.get("river_millmere", {})
        if (extra.get("status") != "passed" or extra.get("apk_sha256") != self.report.get("apk_sha256")
                or extra.get("river", {}).get("attempts") != 1
                or any(extra.get(kind, {}).get("status") != "passed"
                       or not finite(extra.get(kind, {}).get("duration_s"))
                       or not 0 < extra[kind]["duration_s"] <= budget
                       for kind, budget in (("river", RIVER_SECONDS), ("millmere", MILLMERE_SECONDS)))
                or RIVER_CHECKS - set(extra.get("river", {}).get("checks", []))
                or MILLMERE_CHECKS - set(extra.get("millmere", {}).get("checks", []))):
            self.report["errors"].append("Incomplete same-APK earned WAY03/Millmere native acceptance")


if __name__ == "__main__":
    sys.exit(native.main(RiverWorldSmoke))
