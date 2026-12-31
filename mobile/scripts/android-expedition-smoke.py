#!/usr/bin/env python3
"""Exercise the installed Android Expedition through its real UI.

Dependencies: Python 3.10+, adb, uiautomator2, Pillow.
Run: MADGER_ANDROID_APK=/path/preview.apk python scripts/android-expedition-smoke.py

Environment:
  MADGER_ANDROID_PACKAGE       com.madgercoin.expedition.preview
  MADGER_ANDROID_APK           <mobile>/madger-expedition-preview.apk
  MADGER_ANDROID_SERIAL        adb serial; ANDROID_SERIAL is also supported
  MADGER_ANDROID_SKIP_INSTALL  1 to exercise an already installed APK
  MADGER_ANDROID_RESET         1 to clear this test app before starting
  MADGER_ANDROID_EVIDENCE_DIR  output directory (PNG, XML, logcat, JSON)

Use a dedicated emulator/test profile. Data is preserved by default; a previous
unfinished run requires an explicit reset for the fresh-run part of this test.
No deep links, debug globals, storage edits, or engine/state injection are used.
"""

from __future__ import annotations

import hashlib
import io
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import traceback
import xml.etree.ElementTree as ET
from datetime import datetime, timezone


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = os.environ.get("MADGER_ANDROID_PACKAGE", "com.madgercoin.expedition.preview")
APK = Path(os.environ.get("MADGER_ANDROID_APK", str(ROOT / "madger-expedition-preview.apk")))
STAMP = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
OUT = Path(os.environ.get("MADGER_ANDROID_EVIDENCE_DIR", str(ROOT / "expedition-evidence" / "android-smoke" / STAMP)))
ENTRY = "Start expedition"
HUD = re.compile(r"Expedition distance (\d+) meters; lane (-?\d); (jumping|burrowing|running); route (main|hollow|grotto|rootway|ridge|deep|mosswalk|root-arch|log-crossing|causeway|watchtower|gearworks|mudslide|crystal-vein|ancient-vault)$")
SCORE = re.compile(r"Current expedition score (\d+)")
ERROR_LABELS = (
    "The 3D view did not start.", "The 3D view needs a restart.",
    "Saved expedition could not be loaded.", "Progress is in memory only.",
    "Your saved Expedition could not be loaded", "native backup could not be updated",
    "The offline game sent an invalid local save", "The 3D graphics process stopped",
    "Unable to load script", "Uncaught Error", "keeps stopping",
)


def jump_command_diagnostics(lines, pids):
    """Post-run diagnostic only; never satisfies input or rendered-frame proof."""
    records = []
    # Android WebView ConsoleMessage reports console.log as LOG, not INFO.
    # Retain INFO compatibility and accept only exact native-host markers.
    markers = ("INFO: MADGER_OFFLINE_JUMP_COMMAND ", "LOG: MADGER_OFFLINE_JUMP_COMMAND ")
    for number, line in enumerate(lines, 1):
        parsed = re.fullmatch(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
        if not parsed or parsed[1] not in pids:
            continue
        marker = next((candidate for candidate in markers if parsed[2].startswith(candidate)), None)
        if marker is None:
            continue
        try:
            proof = json.loads(parsed[2][len(marker):])
        except ValueError:
            continue  # Raw lines remain in logcat.txt.
        if not isinstance(proof, dict):
            continue
        received = proof.get("receivedAt")
        if (type(received) not in (int, float) or not (0 < received <= 9007199254740991)
                or not isinstance(proof.get("runId"), str) or not proof["runId"]
                or type(proof.get("takeoff")) is not bool or "veto" not in proof
                or (proof["veto"] is not None and not isinstance(proof["veto"], str))
                or not isinstance(proof.get("before"), dict) or not isinstance(proof.get("after"), dict)):
            continue
        records.append({"pid": parsed[1], "line": number, "receipt": proof})
    return records


def deep_static_jump_input_budget(responses, observation, input_s, speed, *, contact_length_m=3.1):
    """Use recent same-run rendered jump confirmation as a bounded latency estimate."""
    at = observation['proof']['rendered']['at']
    state = observation['hud']
    samples = []
    for response in reversed(responses):
        if (response.get('outcome') != 'confirmed' or response.get('control') != 'JUMP'
                or response.get('run_id') != observation['run_id']
                or response.get('route') != state['route'] or response.get('lane') != state['lane']):
            continue
        before, after = response.get('before'), response.get('after')
        if not isinstance(before, dict) or not isinstance(after, dict):
            continue
        if (before.get('run_id') != observation['run_id'] or after.get('run_id') != observation['run_id']
                or before.get('phase') != 'running' or after.get('phase') != 'running'
                or before['hud']['route'] != state['route'] or after['hud']['route'] != state['route']
                or before['hud']['lane'] != state['lane'] or after['hud']['lane'] != state['lane']
                or after['hud']['action'] != 'jumping'
                or after['proof']['current']['jumpAt'] <= before['proof']['current']['jumpAt']):
            continue
        start, end = before['proof']['rendered']['at'], after['proof']['rendered']['at']
        if not (start < end < at and at - end <= 30000):
            continue
        delay = (end - start) / 1000 - response['frame_age_s']
        if math.isfinite(delay) and delay >= 0:
            samples.append(delay)
        if len(samples) == 3:
            break
    if len(samples) < 2 or not math.isfinite(speed) or speed <= 0:
        return input_s, samples
    # Post-draw confirmation includes rendering delay, not just transport.
    # Bound the earlier dispatch by the remaining physical clear window if
    # actual transport matches the original click estimate. Preserve the
    # original .22s target, no collision or acceptance change.
    clearance_margin = max(0, 75 / 120 - contact_length_m / speed - .22)
    estimated = sorted(samples)[len(samples) // 2]
    return min(max(input_s, estimated), input_s + clearance_margin), samples


def deep_gap_input_budget(responses, observation, input_s, speed):
    return deep_static_jump_input_budget(responses, observation, input_s, speed)


class Smoke:
    def __init__(self):
        self.serial = os.environ.get("MADGER_ANDROID_SERIAL") or os.environ.get("ANDROID_SERIAL")
        self.device = None
        self.log = None
        self.log_file = None
        self.pids: set[str] = set()
        self.started = time.monotonic()
        self.last_observation = None
        self.control_bounds = {}
        self.control_run_id = None
        self.current_pids = set()
        self.clock_calibration = None
        self.road_samples = []
        self.road_cue_samples = []
        self.road_responses = []
        self.report = {"status": "running", "scope": "expedition-full", "package": PACKAGE, "started_utc": STAMP,
                       "steps": [], "states": {}, "frames": {}, "errors": [], "automation_calls": []}

    def timed(self, name, call):
        started = time.monotonic()
        try:
            return call()
        finally:
            self.report["automation_calls"].append({"name": name,
                "start_s": round(started - self.started, 3),
                "duration_ms": round((time.monotonic() - started) * 1000, 2)})

    def observation(self, nodes, labels):
        match = next((HUD.search(value) for value in labels if HUD.search(value)), None)
        score = next((SCORE.search(value) for value in labels if SCORE.search(value)), None)
        hud = None if not match or not score else {"distance_m": int(match[1]), "lane": int(match[2]),
            "action": match[3], "route": match[4], "score": int(score[1])}
        phase = "paused" if "Your run is safe." in labels else "countdown" if "FOLLOW THE GOLD" in labels else "running" if self.label_node(nodes, "Pause expedition", clickable=True) else "other"
        return {"phase": phase, "hud": hud, "elapsed_s": round(time.monotonic() - self.started, 3)}

    def adb(self, *args, timeout=40, check=True, result_record=None):
        command = [os.environ.get("ADB", "adb")]
        if self.serial:
            command += ["-s", self.serial]
        result = subprocess.run(command + list(args), capture_output=True, text=True,
                                encoding="utf-8", errors="replace", timeout=timeout)
        if result_record is not None:
            result_record["exit_code"] = result.returncode
        if check and result.returncode:
            raise AssertionError(f"adb {' '.join(args[:4])} failed: {result.stderr or result.stdout}")
        return result.stdout.strip()

    def mark(self, name, **details):
        self.report["steps"].append({"name": name, "elapsed_s": round(time.monotonic() - self.started, 3), **details})
        print(name, flush=True)

    def tree(self):
        # Long scans may add load; RPC duration alone does not prove a frame stall.
        # Required accessible labels and bounds are still checked by every caller.
        # Keep Android's normal tree: flattening accessibility descendants adds
        # synchronous work while the 3D view is rendering on software GPUs.
        xml = self.timed("hierarchy", lambda: self.device.dump_hierarchy(compressed=False))
        nodes = list(ET.fromstring(xml).iter("node"))
        labels = [node.get(key, "") for node in nodes for key in ("text", "content-desc")]
        self.last_observation = self.observation(nodes, labels)
        controls = {label: self.label_node(nodes, label, clickable=True)
                    for label in ("LEFT", "RIGHT", "JUMP", "BURROW", "Pause expedition")}
        if all(controls.values()) and self.last_observation["phase"] == "running":
            self.control_bounds = {label: value[0] for label, value in controls.items()}
            self.control_run_id = None
        else:
            self.control_bounds = {}
            self.control_run_id = None
        for bad in ERROR_LABELS:
            if any(bad.lower() in value.lower() for value in labels):
                raise AssertionError(f"App displayed an error: {bad}")
        return xml, nodes, labels

    @staticmethod
    def bounds(node):
        rectangle = re.fullmatch(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", node.get("bounds", ""))
        if not rectangle:
            return None
        x1, y1, x2, y2 = map(int, rectangle.groups())
        return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None

    def label_node(self, nodes, label, enabled=True, clickable=False):
        matches = []
        for node in nodes:
            if label not in (node.get("text"), node.get("content-desc")):
                continue
            if enabled and node.get("enabled") == "false":
                continue
            if clickable and node.get("clickable") != "true":
                continue
            bounds = self.bounds(node)
            if bounds:
                matches.append((bounds, node))
        # Resume exists as both a small HUD icon and a full modal button.
        return max(matches, key=lambda pair: (pair[0][2] - pair[0][0]) * (pair[0][3] - pair[0][1]), default=None)

    def dismiss_quickstep_anr(self, nodes):
        """Dismiss only an Android-owned Quickstep launcher ANR, never a game ANR.

        Cold software emulators can show this system dialog over a healthy
        running app. A missing/mismatched Close app control remains a failure.
        """
        launcher_anr = any(
            node.get("text") == "Quickstep isn't responding"
            and node.get("package") == "android"
            and node.get("resource-id") == "android:id/alertTitle"
            for node in nodes
        )
        if not launcher_anr:
            return False
        if len(self.report.get("system_dialog_dismissals", [])) >= 2:
            raise AssertionError("Repeated Quickstep launcher ANRs; emulator is unstable")
        close = next((
            node for node in nodes
            if node.get("text") == "Close app"
            and node.get("package") == "android"
            and node.get("resource-id") == "android:id/aerr_close"
            and node.get("clickable") == "true"
            and node.get("enabled") == "true"
        ), None)
        bounds = self.bounds(close) if close is not None else None
        if not bounds:
            raise AssertionError("Quickstep ANR was visible without a safe system Close app action")
        x1, y1, x2, y2 = bounds
        self.timed("dismiss:android-quickstep-anr",
                   lambda: self.device.click((x1 + x2) // 2, (y1 + y2) // 2))
        self.report.setdefault("system_dialog_dismissals", []).append({
            "dialog": "Quickstep isn't responding", "action": "Close app",
            "elapsed_s": round(time.monotonic() - self.started, 3),
        })
        print("[emulator] Dismissed Android Quickstep launcher ANR", flush=True)
        return True

    def wait_label(self, label, timeout=20, enabled=True, clickable=False):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            _, nodes, _ = self.tree()
            if self.dismiss_quickstep_anr(nodes):
                continue
            found = self.label_node(nodes, label, enabled, clickable)
            if found:
                return found
            time.sleep(.12)
        raise AssertionError(f"Visible {'enabled ' if enabled else ''}UI label not found: {label}")

    def calibrate_android_clock(self):
        samples = []
        for _ in range(3):
            before = time.monotonic()
            raw = self.adb("shell", "date", "+%s%3N")
            after = time.monotonic()
            if not re.fullmatch(r"\d{13}", raw):
                raise AssertionError(f"Android millisecond clock unavailable: {raw!r}")
            samples.append({"android_ms": int(raw), "host_mid_s": (before + after) / 2,
                            "rtt_ms": (after - before) * 1000})
        best = min(samples, key=lambda sample: sample["rtt_ms"])
        if best["rtt_ms"] > 400:
            raise AssertionError(f"Android clock calibration RTT too uncertain: {best}")
        self.clock_calibration = best
        self.report.setdefault("android_clock_calibrations", []).append({"selected": best, "samples": samples})

    @staticmethod
    def validate_frame(proof, android_now_low, android_now_high):
        """Validate observed post-draw evidence; never repair or synthesize it."""
        fields = ("runId", "mode", "distance_m", "lane", "action", "route", "score")
        if not isinstance(proof, dict):
            raise AssertionError("Frame proof is not an object")
        observed = proof.get("observedAt")
        rendered, current = proof.get("rendered"), proof.get("current")
        if not isinstance(rendered, dict) or not isinstance(current, dict):
            raise AssertionError("Frame proof lacks current/rendered objects")
        at = rendered.get("at")
        for value in (observed, at):
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not (0 < value < float('inf')):
                raise AssertionError("Frame timestamp is invalid")
        if observed > android_now_high or at > observed:
            raise AssertionError("Frame proof has a future timestamp")
        # Upper clock bound includes calibration RTT uncertainty; never accept
        # an observation whose true age could exceed two seconds.
        if android_now_high - observed > 2000:
            raise AssertionError("Foreground frame heartbeat is stale (>2 seconds)")
        if any(key not in rendered or key not in current or rendered[key] != current[key] for key in fields):
            raise AssertionError("Current state differs from the actually rendered frame")
        # Optional for older fixtures. This is the same generated player-facing
        # cue, not proof of the exact React text painted at that instant.
        if "hint" in rendered or "hint" in current:
            if (not isinstance(current.get("hint"), str)
                    or len(current["hint"]) > 240
                    or rendered.get("hint") != current["hint"]):
                raise AssertionError("Visible hint differs from the actually rendered frame")
        if "jumpAt" in rendered or "jumpAt" in current:
            values = (rendered.get("jumpAt"), current.get("jumpAt"))
            if (any(isinstance(value, bool) or not isinstance(value, (int, float))
                    or not (-float('inf') < value < float('inf')) for value in values)
                    or values[0] != values[1]):
                raise AssertionError("Genuine jump time differs from the actually rendered frame")
        if current["mode"] != "paused" and android_now_high - at > 2000:
            raise AssertionError("Rendered live frame is stale (>2 seconds)")
        if not isinstance(current["runId"], str) or not current["runId"]:
            raise AssertionError("Frame lacks run identity")
        if current["mode"] not in ("ready", "countdown", "running", "paused", "fork", "chamber", "upgrade", "won", "lost"):
            raise AssertionError("Unknown frame mode")
        for key in ("distance_m", "score", "lane"):
            if type(current[key]) is not int:
                raise AssertionError(f"Invalid frame integer {key}")
        if current["distance_m"] < 0 or current["score"] < 0 or current["lane"] not in (-1, 0, 1):
            raise AssertionError("Frame HUD values outside valid bounds")
        hud_label = f'Expedition distance {current["distance_m"]} meters; lane {current["lane"]}; {current["action"]}; route {current["route"]}'
        if not HUD.fullmatch(hud_label):
            raise AssertionError("Invalid frame action/route")
        return {key: current[key] for key in ("distance_m", "lane", "action", "route", "score")}

    def read_frame(self):
        if not self.clock_calibration:
            raise AssertionError("Android clock was not calibrated")
        if self.log and self.log.poll() is not None:
            raise AssertionError("Logcat collector stopped; live frame observation unavailable")
        path = OUT / "logcat.txt"
        if not path.exists():
            return None
        with path.open("rb") as stream:
            stream.seek(0, 2)
            size = stream.tell()
            stream.seek(max(0, size - 262144))
            raw = stream.read().decode("utf-8", errors="replace")
        # Ignore the last incomplete write, never interpret partial JSON.
        lines = raw.splitlines() if raw.endswith("\n") else raw.splitlines()[:-1]
        latest = None
        for line in reversed(lines):
            parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
            if not parsed or parsed[1] not in self.current_pids:
                continue
            if re.search(r"^ERROR:|MADGER_RENDER_START_ERROR|MADGER_RENDER_FRAME_ERROR", parsed[2]):
                raise AssertionError("Offline renderer reported an error: " + parsed[2])
            marker = parsed[2].find("MADGER_OFFLINE_FRAME ")
            if marker < 0:
                continue
            try:
                latest = json.JSONDecoder().raw_decode(parsed[2][marker + len("MADGER_OFFLINE_FRAME "):])[0]
            except ValueError as error:
                raise AssertionError("Malformed latest frame telemetry") from error
            # Newest complete proof only; never fall back past a rejected frame.
            break
        if latest is None:
            return None
        calibration = self.clock_calibration
        now = calibration["android_ms"] + (time.monotonic() - calibration["host_mid_s"]) * 1000
        uncertainty = calibration["rtt_ms"] / 2
        state = self.validate_frame(latest, now - uncertainty, now + uncertainty)
        self.last_observation = {"phase": latest["current"]["mode"], "hud": state,
            "run_id": latest["current"]["runId"], "elapsed_s": round(time.monotonic() - self.started, 3),
            "source": "app-PID scoped native post-draw log telemetry (not accessibility HUD)",
            "hint": latest["current"].get("hint"),
            "proof": latest, "age_upper_ms": round(now + uncertainty - latest["observedAt"], 3)}
        return state

    @staticmethod
    def validate_hub_frame(proof, android_now_high, expected_session=None):
        """Accept only a fresh, foreground, actually drawn settlement snapshot."""
        if not isinstance(proof, dict):
            raise AssertionError("Hub frame proof is not an object")
        rendered, current = proof.get("rendered"), proof.get("current")
        if not isinstance(rendered, dict) or not isinstance(current, dict):
            raise AssertionError("Hub frame lacks current/rendered snapshots")
        observed, at = proof.get("observedAt"), rendered.get("at")
        finite = lambda value: not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)
        if not all(finite(value) and value > 0 for value in (observed, at)):
            raise AssertionError("Hub frame timestamp is invalid")
        if observed > android_now_high or at > observed:
            raise AssertionError("Hub frame has a future timestamp")
        if android_now_high - observed > 2000 or android_now_high - at > 2000:
            raise AssertionError("Hub frame is stale (>2 seconds)")
        fields = ("sessionId", "mode", "active", "position", "velocity", "input", "distance",
                  "stage", "station", "renderedFrames", "frameMs", "landmarks", "bridges",
                  "scanMeshes", "drawCalls", "triangles")
        if any(key not in current or key not in rendered or rendered[key] != current[key] for key in fields):
            raise AssertionError("Hub current state differs from the rendered frame")
        session = current["sessionId"]
        if not isinstance(session, str) or not re.fullmatch(r"hub-[a-z0-9]+-[a-z0-9]+", session):
            raise AssertionError("Hub session identity is invalid")
        if expected_session is not None and session != expected_session:
            raise AssertionError("Hub session changed during input")
        if current["mode"] != "hub" or current["active"] is not True:
            raise AssertionError("Hub frame is not foreground active")
        for field, length in (("position", 3), ("velocity", 2), ("input", 2)):
            values = current[field]
            if not isinstance(values, list) or len(values) != length or not all(finite(value) for value in values):
                raise AssertionError("Hub " + field + " is invalid")
        if not finite(current["distance"]) or current["distance"] < 0:
            raise AssertionError("Hub distance is invalid")
        if not finite(current["frameMs"]) or current["frameMs"] < 0:
            raise AssertionError("Hub frame duration is invalid")
        for field in ("stage", "renderedFrames", "landmarks", "bridges", "scanMeshes", "drawCalls", "triangles"):
            if type(current[field]) is not int:
                raise AssertionError("Hub " + field + " must be an integer")
        if current["stage"] not in range(4) or current["renderedFrames"] < 1:
            raise AssertionError("Hub stage/frame is invalid")
        if current["landmarks"] != 16 or current["bridges"] != 3 or any(current[key] <= 0 for key in ("scanMeshes", "drawCalls", "triangles")):
            raise AssertionError("Hub authored geometry proof is missing")
        if current["station"] is not None and not isinstance(current["station"], str):
            raise AssertionError("Hub station is invalid")
        return dict(current)

    def read_hub_frame(self, expected_session=None):
        if not self.clock_calibration or not self.current_pids:
            raise AssertionError("Hub observation requires current app PID and calibrated clock")
        if self.log and self.log.poll() is not None:
            raise AssertionError("Logcat collector stopped; hub observation unavailable")
        path = OUT / "logcat.txt"
        if not path.exists():
            return None
        with path.open("rb") as stream:
            stream.seek(0, 2)
            stream.seek(max(0, stream.tell() - 262144))
            raw = stream.read().decode("utf-8", errors="replace")
        lines = raw.splitlines() if raw.endswith("\n") else raw.splitlines()[:-1]
        for line in reversed(lines):
            parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
            if not parsed or parsed[1] not in self.current_pids:
                continue
            if re.search(r"^ERROR:|MADGER_RENDER_START_ERROR|MADGER_RENDER_FRAME_ERROR", parsed[2]):
                raise AssertionError("Offline hub renderer reported an error: " + parsed[2])
            marker = parsed[2].find("MADGER_OFFLINE_HUB_FRAME ")
            if marker < 0:
                continue
            try:
                proof = json.JSONDecoder().raw_decode(parsed[2][marker + len("MADGER_OFFLINE_HUB_FRAME "):])[0]
            except ValueError as error:
                raise AssertionError("Malformed latest hub telemetry") from error
            calibration = self.clock_calibration
            upper = calibration["android_ms"] + (time.monotonic() - calibration["host_mid_s"]) * 1000 + calibration["rtt_ms"] / 2
            state = self.validate_hub_frame(proof, upper, expected_session)
            self.last_hub_observation = {"proof": proof, "pid": parsed[1], "age_upper_ms": upper - proof["observedAt"]}
            return state
        return None

    def wait_hub_frame(self, predicate, description, timeout=20, expected_session=None):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            last = self.read_hub_frame(expected_session)
            if last is not None and predicate(last):
                return last
            time.sleep(.06)
        raise AssertionError("Fresh native hub frame did not show " + description + "; last=" + str(last))

    def walk_hub(self, target, session):
        stopped = lambda state: max(map(abs, state["input"])) < .02 and math.hypot(*state["velocity"]) < .12
        initial = self.wait_hub_frame(stopped, "movement start at rest", expected_session=session)
        bounds, _ = self.wait_label("360 degree movement joystick", timeout=15)
        x1, y1, x2, y2 = bounds
        cx, cy = round((x1 + x2) / 2), round((y1 + y2) / 2)
        # Observed outer bounds: 126 CSS pixels plus two 2px borders.
        # The authored full-strength displacement is 48 CSS pixels.
        radius = min(x2 - x1, y2 - y1) * 48 / 130
        distance = math.hypot(target[0] - initial["position"][0], target[1] - initial["position"][1])
        deadline = time.monotonic() + max(30, 12 + distance)
        # Anticipate delayed frames plus authored release damping. Each
        # pulse learns the actual displacement per unit of stick input.
        learned_gain = 0
        observed, held, moved, approached = initial, False, False, False
        def touch(action, x, y):
            return self.timed("hub-touch:" + action, lambda: getattr(self.device.touch, action)(round(x), round(y)))
        try:
            while time.monotonic() < deadline:
                # No correction starts until the previous input has visibly
                # released and velocity has decayed on a newer rendered frame.
                observed = self.wait_hub_frame(stopped, "rest before joystick pulse",
                    max(.01, deadline - time.monotonic()), session)
                dx, dn = target[0] - observed["position"][0], target[1] - observed["position"][1]
                remaining = math.hypot(dx, dn)
                approached = approached or remaining < .65
                if approached and remaining < 1.5:
                    if not moved or observed["distance"] <= initial["distance"]:
                        raise AssertionError("Hub target lacks observed physical movement")
                    self.report.setdefault("hub_waypoints", []).append({"target": target, "before": initial, "after": observed})
                    return observed
                if self.timed("hub-foreground", self.device.app_current).get("package") != PACKAGE:
                    raise AssertionError("Hub joystick input requires the game in the foreground")
                hold_ms = max(120, min(600, 500 * remaining / 7.2))
                base_gain = 7.2 * (hold_ms / 1000 + max(.15, 3 * min(.25, observed["frameMs"] / 1000)) + 1 / 13)
                gain = max(base_gain, learned_gain)
                strength = min(1, max(.025, .65 * remaining / gain))
                command = [strength * dx / remaining, strength * dn / remaining]
                frame, before = observed["renderedFrames"], observed
                # Down directly at the observed offset avoids an extra RPC
                # while holding the stick. Every pulse gets a physical release.
                held = True
                pulse_started = time.monotonic()
                touch("down", cx + radius * command[0], cy - radius * command[1])
                observed = self.wait_hub_frame(
                    lambda state: state["renderedFrames"] > frame
                    and math.hypot(*state["input"]) > max(.01, strength * .5)
                    and all(abs(value - wanted) < .055 for value, wanted in zip(state["input"], command)),
                    "physical joystick pulse", min(2, max(.01, deadline - time.monotonic())), session)
                moved = True
                approached = approached or math.hypot(target[0] - observed["position"][0], target[1] - observed["position"][1]) < .65
                if not approached:
                    time.sleep(max(0, min(hold_ms / 1000 - (time.monotonic() - pulse_started), deadline - time.monotonic())))
                touch("up", cx, cy)
                held = False
                actual_hold_ms = (time.monotonic() - pulse_started) * 1000
                input_frame = observed
                observed = self.wait_hub_frame(
                    lambda state: state["renderedFrames"] > input_frame["renderedFrames"] and stopped(state),
                    "joystick release and braking", max(.01, deadline - time.monotonic()), session)
                travelled = observed["distance"] - before["distance"]
                if travelled < 0:
                    raise AssertionError("Hub movement distance went backwards")
                learned_gain = max(base_gain, 1.25 * travelled / strength, .8 * learned_gain)
                self.report.setdefault("hub_pulses", []).append({"target": target, "command": command,
                    "input": input_frame, "stopped": observed, "next_gain": learned_gain,
                    "planned_hold_ms": hold_ms, "actual_hold_ms": actual_hold_ms, "travelled": travelled})
            raise AssertionError("Physical Android joystick did not reach " + str(target))
        finally:
            if held:
                touch("up", cx, cy)

    def capture_visible_hub(self, name, session, timeout=90):
        """Require the loading layer to leave before accepting a hub image."""
        deadline = time.monotonic() + timeout
        loading_labels = ("Entering the Burrow", "Entering the Burrow.",
                          "Preparing the measured settlement, textures and character rig.",
                          "Return to Expedition")
        while time.monotonic() < deadline:
            before = self.read_hub_frame(session)
            _, nodes, labels = self.tree()
            ready = (not any(label in loading_labels for label in labels)
                     and self.label_node(nodes, "360 degree movement joystick")
                     and self.label_node(nodes, "LEAVE HUB", clickable=True))
            if ready and before is not None:
                # The captured loading PNG previously had a ready XML taken
                # afterwards. Inspect UI first, then require a draw produced
                # after that inspection, with the existing 2s freshness gate.
                calibration = self.clock_calibration
                not_before = (calibration["android_ms"]
                    + (time.monotonic() - calibration["host_mid_s"]) * 1000
                    + calibration["rtt_ms"] / 2)
                visible = self.wait_hub_frame(
                    lambda state: state["renderedFrames"] > before["renderedFrames"]
                    and self.last_hub_observation["proof"]["rendered"]["at"] > not_before,
                    "visible hub after loading overlay dismissal",
                    max(.01, deadline - time.monotonic()), session)
                self.report.setdefault("hub_visible_frames", {})[name] = {
                    "not_before_android_ms": not_before,
                    "proof": self.last_hub_observation["proof"]}
                self.rendered(name, self.capture(name))
                return visible
            time.sleep(.12)
        raise AssertionError("Hub loading overlay did not dismiss with visible controls")

    def hub_prelude(self):
        """Market acceptance/reentry only; full delivery and transit are separate."""
        self.report["hub_scope"] = "Real joystick movement, market quest acceptance, cold reentry; not full delivery quest or world-map transit."
        self.tap("Enter the 3D Burrow", timeout=90)
        self.wait_label("360 degree movement joystick", timeout=90)
        initial = self.wait_hub_frame(lambda state: state["renderedFrames"] >= 2, "initial hub", timeout=90)
        if initial["stage"] != 0 or math.hypot(initial["position"][0], initial["position"][1] + 9) >= .5:
            raise AssertionError("Hub prelude requires the fresh test profile at the canonical spawn")
        session = initial["sessionId"]
        self.capture_visible_hub("hub-01-entered", session)
        self.walk_hub([10, -9], session)
        market = self.walk_hub([10, 0], session)
        if market["distance"] - initial["distance"] <= 8:
            raise AssertionError("Hub joystick did not produce continuous movement")
        self.tap("Interact with Sunwell Market")
        accepted = self.wait_hub_frame(lambda state: state["stage"] == 1, "market requisition", expected_session=session)
        _, _, labels = self.tree()
        if not any(label.startswith("SUPPLY RUN: Take the repair requisition") for label in labels):
            raise AssertionError("Market acceptance lacks its visible quest message")
        self.capture("hub-02-market-accepted")
        self.tap("LEAVE HUB")
        self.wait_label(ENTRY, timeout=90, clickable=True)
        previous_pids = set(self.current_pids)
        self.launch(cold=True)
        self.wait_label(ENTRY, timeout=90, clickable=True)
        if not self.current_pids or self.current_pids.intersection(previous_pids):
            raise AssertionError("Hub cold reentry did not establish a new application PID")
        self.tap("Enter the 3D Burrow", timeout=90)
        self.wait_label("360 degree movement joystick", timeout=90)
        restored = self.wait_hub_frame(lambda state: state["renderedFrames"] >= 2, "cold hub reentry", timeout=90)
        if restored["sessionId"] == session:
            raise AssertionError("Cold hub reentry reused the old scene session")
        if restored["stage"] != 1 or math.dist(restored["position"], accepted["position"]) > .35:
            raise AssertionError("Hub quest/position changed across cold reentry")
        self.capture_visible_hub("hub-03-cold-restored", restored["sessionId"])
        self.report["hub_reentry"] = {"accepted": accepted, "restored": restored,
            "previous_pids": sorted(previous_pids), "current_pids": sorted(self.current_pids)}
        self.tap("LEAVE HUB")
        self.wait_label(ENTRY, timeout=90, clickable=True)
        self.mark("Native hub movement, market quest acceptance and cold reentry verified")

    def tap(self, label, timeout=20):
        if label in ("LEFT", "RIGHT", "JUMP", "BURROW", "Pause expedition"):
            self.hud()
            self.require_running_observation(self.last_observation, "Cached-control input")
            run_id = self.last_observation["run_id"]
            if not self.control_bounds or self.control_run_id not in (None, run_id):
                # Refresh only after a layout/run transition. Geometry comes
                # from actual visible Android XML, never guessed coordinates.
                self.tree()
                self.hud()
                self.require_running_observation(self.last_observation, "Control layout refresh")
            if label not in self.control_bounds:
                raise AssertionError(f"Visible gameplay control missing: {label}")
            self.control_run_id = self.last_observation["run_id"]
            x1, y1, x2, y2 = self.control_bounds[label]
            # Keep the measured click series for road/tunnel timing, but use
            # a single direct OS tap instead of a UIAutomator RPC that waits
            # for accessibility acknowledgment. Post-draw action proof remains
            # mandatory; command completion alone establishes no activation.
            point = [(x1+x2)//2, (y1+y2)//2]
            command = ["shell", "input", "touchscreen", "tap", str(point[0]), str(point[1])]
            record = {"label": label, "transport": "adb input touchscreen tap",
                      "bounds": [x1, y1, x2, y2], "point": point, "attempt": 1,
                      "run_id": self.control_run_id, "before": self.last_observation,
                      "command": command, "timeout_s": 2, "exit_code": None,
                      "outcome": "invoking"}
            self.report.setdefault("gameplay_inputs", []).append(record)
            try:
                self.timed("click:" + label,
                           lambda: self.adb(*command, timeout=2, result_record=record))
                record["outcome"] = "completed"
            except Exception as error:
                record.update(outcome="failed", error_type=type(error).__name__)
                raise
            return
        bounds, _ = self.wait_label(label, timeout, clickable=True)
        x1, y1, x2, y2 = bounds
        if label in ("LEAVE HUB", "Enter the 3D Burrow"):
            # One OS touchscreen tap at the same observed bounds. Keep the
            # destination assertion; injection completion is not activation proof.
            # UIAutomator2's click discards its injection result and its RPC
            # client may reconnect/reissue. This path never retries a gesture.
            point = [(x1+x2)//2, (y1+y2)//2]
            command = ["shell", "input", "touchscreen", "tap", str(point[0]), str(point[1])]
            record = {
                "label": label, "transport": "adb input touchscreen tap",
                "bounds": list(bounds), "point": point, "attempt": 1,
                "command": command, "timeout_s": 10, "exit_code": None,
                "started_s": time.monotonic() - self.started, "outcome": "invoking",
                "interpretation": "Command completion is not proof of visible activation."}
            self.report.setdefault("navigation_inputs", []).append(record)
            try:
                self.timed("adb-tap:" + label,
                           lambda: self.adb(*command, timeout=10, result_record=record))
                record["outcome"] = "completed"
            except Exception as error:
                record.update(outcome="failed", error_type=type(error).__name__)
                raise
            finally:
                record["finished_s"] = time.monotonic() - self.started
        else:
            self.timed("click:" + label, lambda: self.device.click((x1+x2)//2, (y1+y2)//2))

    def hud(self):
        state = self.read_frame()
        if state is None:
            self.last_observation = {"phase": "unobserved", "hud": None,
                "source": "no fresh native post-draw telemetry"}
        return state

    def wait_hud(self, predicate, description, timeout=8):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            last = self.hud()
            if last and predicate(last):
                return last
            time.sleep(.06)
        raise AssertionError(f"Observed post-draw frame did not show {description}; last state: {last}; observation: {self.last_observation}")

    def wait_startup_frame(self, expected_phase, timeout=45):
        """Allow bounded renderer initialization, never stale/live-state grace.

        The renderer's own startup guard is 45 s. No gameplay is resumed here;
        once a proof exists, read_frame applies the same two-second freshness,
        exact current/rendered identity and future-timestamp checks as always.
        """
        deadline = time.monotonic() + timeout
        self.report.setdefault("startup_frame_waits", []).append({
            "expected_phase": expected_phase, "timeout_s": timeout,
            "started_s": round(time.monotonic() - self.started, 3)})
        record = self.report["startup_frame_waits"][-1]
        while time.monotonic() < deadline:
            state = self.hud()
            if state is not None and self.last_observation["phase"] == expected_phase:
                record["completed_s"] = round(time.monotonic() - self.started, 3)
                record["observation"] = self.last_observation
                return state
            time.sleep(.06)
        raise AssertionError(f"Renderer startup produced no valid {expected_phase} frame within {timeout}s")

    def capture(self, name, require_running=False):
        if require_running:
            return self.capture_running_window(name, [name], [.55])[0]
        image = self.timed("screenshot:uiautomator:" + name, self.device.screenshot).convert("RGB")
        image.save(OUT / f"{name}.png")
        xml, _, _ = self.tree()
        (OUT / f"{name}.xml").write_text(xml, encoding="utf-8")
        return image

    def capture_adb_png(self, name):
        command = [os.environ.get("ADB", "adb"), "-s", self.serial, "exec-out", "screencap", "-p"]
        result = self.timed("screenshot:adb:" + name, lambda: subprocess.run(command, capture_output=True, check=True, timeout=30))
        return result.stdout

    def capture_adb(self, name):
        from PIL import Image
        png = self.capture_adb_png(name)
        (OUT / f"{name}.png").write_bytes(png)
        return Image.open(io.BytesIO(png)).convert("RGB")

    @staticmethod
    def require_running_observation(observation, context):
        hud = observation.get("hud") if observation else None
        if not observation or observation.get("phase") != "running" or not hud or any(
                key not in hud for key in ("distance_m", "lane", "action", "route", "score")):
            raise AssertionError(f"{context} must show a running phase and complete HUD; observed {observation}")

    def motion_window_observation(self, not_before_host, context, expected_run_id=None, record=None):
        """Require a live post-draw frame produced after the endpoint boundary."""
        calibration = self.clock_calibration
        if not calibration:
            raise AssertionError("Motion observation requires a calibrated Android clock")
        # Use the upper clock bound so uncertainty cannot label an earlier
        # rendered frame as proof of a later screenshot endpoint.
        not_before_android = (calibration["android_ms"]
            + (not_before_host - calibration["host_mid_s"]) * 1000
            + calibration["rtt_ms"] / 2)
        deadline = time.monotonic() + 2
        record = {} if record is None else record
        record.update(context=context, not_before_android_ms=not_before_android,
                      deadline_host_s=deadline, attempts=0, outcome="pending")
        while True:
            record["attempts"] += 1
            # A failed read must not relabel the previous observation as current.
            record["last_observation"] = None
            try:
                self.hud()  # Retains the existing two-second freshness and PID checks.
            except Exception as error:
                record.update(outcome="hud-read-failed", error=str(error))
                raise
            observation = self.last_observation
            observed_host = time.monotonic()
            record.update(last_observation=observation, observed_host_s=observed_host)
            try:
                self.require_running_observation(observation, context)
                run_id = observation.get("run_id")
                if not run_id:
                    raise AssertionError(f"{context} lacks a proven run identity")
                if expected_run_id is not None and run_id != expected_run_id:
                    raise AssertionError(f"{context} crossed a run identity change")
                # A fresh frame returned by a blocked RPC is not proof that the
                # endpoint was observed within its existing two-second budget.
                if observed_host >= deadline:
                    raise AssertionError(f"{context} lacks a post-boundary frame within 2 seconds")
                if observation["proof"]["rendered"]["at"] >= not_before_android:
                    record["outcome"] = "accepted"
                    return observation
            except Exception as error:
                record.update(outcome="rejected", error=str(error))
                raise
            time.sleep(.06)

    def capture_running_window(self, name, frame_names, quiet_waits, targeted=False, decode=True):
        """Bracket untouched gameplay with explicit phase/HUD observations.

        No UI input, hierarchy scans, or PNG decoding occur between endpoints.
        Paused runs cannot resume themselves, so either non-running endpoint
        rejects the entire window. A later phase never labels an earlier PNG.
        Raw ADB captures may still add graphics load; they are not free probes.
        A caller preparing a live checkpoint may defer PNG decoding, but the
        original capture bytes, endpoint checks and pixel review remain mandatory.
        """
        from PIL import Image
        if not frame_names or len(frame_names) != len(quiet_waits):
            raise ValueError("Each motion frame requires an explicit preceding quiet wait")
        window = {"frames": list(frame_names), "quiet_waits_s": list(quiet_waits),
                  "capture_method": "adb exec-out screencap -p", "phase_and_progress_passed": False}
        self.report.setdefault("motion_windows", {})[name] = window
        if not targeted:
            # Validate visible controls once before sampling. The cached bounds
            # remain valid while this same running layout/run stays active.
            xml, _, _ = self.tree()
            (OUT / f"{name}-before.xml").write_text(xml, encoding="utf-8")
        # Use the same strict post-draw observer at both endpoints. A full
        # hierarchy traversal after screenshots can contend with gameplay.
        window["start_endpoint"] = {}
        window["before"] = self.motion_window_observation(time.monotonic(), f"Motion window {name} start",
                                                           record=window["start_endpoint"])
        (OUT / f"{name}-before.json").write_text(json.dumps(window["before"], indent=2), encoding="utf-8")
        raw_frames = []
        window["sampling_start_s"] = round(time.monotonic() - self.started, 3)
        try:
            for frame_name, delay in zip(frame_names, quiet_waits):
                if delay:
                    time.sleep(delay)
                raw_frames.append((frame_name, self.capture_adb_png(frame_name)))
            capture_end = time.monotonic()
            window["sampling_end_s"] = round(capture_end - self.started, 3)
            window["end_endpoint"] = {}
            window["after"] = self.motion_window_observation(capture_end,
                f"Motion window {name} end", expected_run_id=window["before"]["run_id"],
                record=window["end_endpoint"])
            (OUT / f"{name}-after.json").write_text(json.dumps(window["after"], indent=2), encoding="utf-8")
        finally:
            # Preserve raw evidence even if the final observation or capture fails.
            # Encoding/decoding and image analysis stay outside the sampled window.
            for frame_name, png in raw_frames:
                (OUT / f"{frame_name}.png").write_bytes(png)
        self.require_running_observation(window["after"], f"Motion window {name} end")
        if window["after"].get("run_id") != window["before"]["run_id"]:
            raise AssertionError(f"Motion window {name} crossed a run identity change")
        progress = window["after"]["hud"]["distance_m"] - window["before"]["hud"]["distance_m"]
        window["distance_delta_m"] = progress
        if progress <= 0:
            raise AssertionError(f"Motion window {name} did not advance distance: {window['before']} -> {window['after']}")
        window["phase_and_progress_passed"] = True
        if not decode:
            return [png for _, png in raw_frames]
        return [Image.open(io.BytesIO(png)).convert("RGB") for _, png in raw_frames]

    def startup_diagnostic(self, original_error):
        """One visible resume for evidence only. The caller always rethrows failure."""
        from PIL import ImageChops, ImageStat
        diagnostic = {"original_failure": str(original_error), "resume_attempts": 0,
            "affects_acceptance": False, "quiet_before_resume_s": 3, "quiet_after_resume_s": 4}
        self.report["startup_diagnostic"] = diagnostic
        self.capture("startup-failure")
        diagnostic["initial"] = self.last_observation
        time.sleep(3)
        _, nodes, _ = self.tree()
        diagnostic["before_resume"] = self.last_observation
        found = self.label_node(nodes, "Resume expedition", clickable=True)
        if self.last_observation["phase"] != "paused" or not found:
            diagnostic["outcome"] = "No visible paused Resume button; no diagnostic input performed"
            return
        (x1, y1, x2, y2), _ = found
        diagnostic["resume_attempts"] = 1
        self.timed("click:diagnostic Resume expedition", lambda: self.device.click((x1 + x2) // 2, (y1 + y2) // 2))
        diagnostic["quiet_start_s"] = round(time.monotonic() - self.started, 3)
        time.sleep(4)  # No hierarchy, screenshots, shell calls, or input during this interval.
        diagnostic["quiet_end_s"] = round(time.monotonic() - self.started, 3)
        first = self.capture_adb("startup-quiet-a")
        time.sleep(.55)
        second = self.capture_adb("startup-quiet-b")
        xml, _, _ = self.tree()
        (OUT / "startup-after-quiet.xml").write_text(xml, encoding="utf-8")
        diagnostic["after_capture"] = self.last_observation
        before, after = diagnostic["before_resume"]["hud"], self.last_observation["hud"]
        diagnostic["distance_delta_m"] = after["distance_m"] - before["distance_m"] if before and after else None
        diagnostic["raw_frame_difference"] = round(sum(ImageStat.Stat(ImageChops.difference(self.game_crop(first), self.game_crop(second))).mean) / 3, 3)
        diagnostic["outcome"] = "Paused again at observation after one resume and a quiet interval" if self.last_observation["phase"] == "paused" else "Observed " + self.last_observation["phase"] + " after one resume and a quiet interval"
        diagnostic["interpretation_limit"] = "Raw captures can add load and their phase is not bracketed; these frames never satisfy the motion gate. RPC durations do not prove RAF blocking. Original failure is preserved."

    @staticmethod
    def game_crop(image):
        width, height = image.size
        # Excludes the HUD, most transient banners, Android bars, and controls.
        return image.crop((int(width * .10), int(height * .46), int(width * .90), int(height * .78))).resize((240, 160))

    def rendered(self, name, image):
        from PIL import ImageStat
        crop = self.game_crop(image)
        variation = max(ImageStat.Stat(crop).stddev)
        colors = len(set(tuple(channel // 16 for channel in pixel) for pixel in crop.getdata()))
        self.report["frames"][name] = {"rgb_stddev_max": round(variation, 3), "quantized_colors": colors,
                                        "image": f"{name}.png", "roi": [.10, .46, .90, .78]}
        if variation < 4 or colors < 18:
            raise AssertionError(f"Game field appears blank/flat in {name}: stddev={variation:.2f}, colors={colors}")

    def launch(self, cold=False):
        self.control_bounds = {}
        self.control_run_id = None
        if cold:
            self.adb("shell", "am", "force-stop", PACKAGE)
        self.adb("shell", "am", "start", "-W", "-n", self.component)
        self.current_pids = set(self.adb("shell", "pidof", PACKAGE, check=False).split())
        self.pids.update(self.current_pids)
        self.calibrate_android_clock()

    def paused_state(self, name, cold_startup=False):
        self.wait_label("Your run is safe.")
        self.wait_label("Recovery point saved on this device.", timeout=15)
        before = (self.wait_startup_frame("paused") if cold_startup else
                  self.wait_hud(lambda _: self.last_observation["phase"] == "paused", "paused run"))
        time.sleep(.8)
        after = self.hud()
        if before != after:
            raise AssertionError(f"Run changed while paused: {before} -> {after}")
        self.report["states"][name] = after
        self.capture(name)
        return after

    def prepare(self):
        """Install/connect and observe the real cold-launch lobby for each suite."""
        import uiautomator2 as u2
        if not self.serial:
            available = [line.split()[0] for line in self.adb("devices").splitlines()[1:] if line.endswith("\tdevice")]
            if len(available) != 1:
                raise AssertionError(f"Expected one adb device; set MADGER_ANDROID_SERIAL. Found: {available}")
            self.serial = available[0]
        self.report["serial"] = self.serial
        self.report["android_version"] = self.adb("shell", "getprop", "ro.build.version.release")
        self.report["display_size"] = self.adb("shell", "wm", "size")
        self.report["display_density"] = self.adb("shell", "wm", "density")
        if os.environ.get("MADGER_ANDROID_SKIP_INSTALL") != "1":
            if not APK.is_file():
                raise AssertionError(f"APK not found: {APK}. Set MADGER_ANDROID_APK or MADGER_ANDROID_SKIP_INSTALL=1.")
            self.report["apk"] = str(APK.resolve())
            checksum = hashlib.sha256()
            with APK.open("rb") as stream:
                for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                    checksum.update(chunk)
            self.report["apk_sha256"] = checksum.hexdigest()
            result = self.adb("install", "-r", str(APK), timeout=180)
            if "Success" not in result:
                raise AssertionError(f"APK installation was not successful: {result}")
        if os.environ.get("MADGER_ANDROID_RESET") == "1":
            if "Success" not in self.adb("shell", "pm", "clear", PACKAGE):
                raise AssertionError("Explicit test-data reset failed")
        resolved = self.adb("shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN", "-c", "android.intent.category.LAUNCHER", PACKAGE)
        self.component = next((line.strip() for line in reversed(resolved.splitlines()) if line.startswith(PACKAGE + "/")), None)
        if not self.component:
            raise AssertionError(f"No launcher activity for {PACKAGE}: {resolved}")
        self.device = u2.connect(self.serial)
        self.device.jsonrpc.setConfigurator({"waitForIdleTimeout": 0, "waitForSelectorTimeout": 0})
        self.log_file = (OUT / "logcat.txt").open("w", encoding="utf-8")
        self.log = subprocess.Popen([os.environ.get("ADB", "adb"), "-s", self.serial, "logcat", "-v", "threadtime", "-T", "1"], stdout=self.log_file, stderr=subprocess.STDOUT)
        self.launch(cold=True)
        self.wait_label(ENTRY, timeout=60)
        self.capture("01-home")
        _, _, launch_labels = self.tree()
        if "Play Burrow Run" in launch_labels or "Keep digging." in launch_labels:
            raise AssertionError("Cold launch exposed the archived Home instead of the 3D Expedition")
        self.wait_label("Classic games", clickable=True)
        self.mark("Cold launch opens the 3D Expedition lobby directly")
        self.capture("02-expedition-ready")

    def run(self):
        from PIL import ImageChops, ImageStat
        self.prepare()
        self.hub_prelude()
        self.tap("Start expedition")
        try:
            initial = self.wait_hud(lambda state: self.last_observation["phase"] == "running" and state["distance_m"] >= 2, "running distance after countdown", timeout=12)
        except Exception as original_error:
            try:
                self.startup_diagnostic(original_error)
            except Exception as diagnostic_error:
                self.report.setdefault("startup_diagnostic", {})["diagnostic_error"] = str(diagnostic_error)
            raise
        frame_names = ["03-running-a", "04-running-b", "04-sustained-motion-1", "04-sustained-motion-2"]
        motion_frames = self.capture_running_window("initial-running", frame_names, [0, .55, .4, .4])
        for name, image in zip(frame_names, motion_frames):
            self.rendered(name, image)
        first, second = motion_frames[:2]
        movement = sum(ImageStat.Stat(ImageChops.difference(self.game_crop(first), self.game_crop(second))).mean) / 3
        self.report["frames"]["motion_mean_difference"] = round(movement, 3)
        if movement < .8:
            # Diagnose slow GPU presentation or screenshot-layer caching without
            # accepting a failed motion check or changing the expected threshold.
            samples = []
            previous = second
            for index in range(3):
                time.sleep(1)
                name = f"motion-diagnostic-{index + 1}"
                direct = self.capture_adb(name + "-adb")
                automation = self.capture(name + "-automation")
                samples.append({"elapsed_s": round(time.monotonic() - self.started, 3),
                    "hud": self.hud(),
                    "adb_motion_from_previous": round(sum(ImageStat.Stat(ImageChops.difference(self.game_crop(previous), self.game_crop(direct))).mean) / 3, 3),
                    "capture_method_difference": round(sum(ImageStat.Stat(ImageChops.difference(self.game_crop(direct), self.game_crop(automation))).mean) / 3, 3),
                    "adb_image": name + "-adb.png", "automation_image": name + "-automation.png"})
                previous = direct
            self.report["motion_diagnostics"] = samples
            raise AssertionError(f"3D game field did not visibly animate: mean pixel change={movement:.3f}")
        self.report["sustained_motion_differences"] = [round(movement, 3)]
        for index, next_frame in enumerate(motion_frames[2:]):
            difference = sum(ImageStat.Stat(ImageChops.difference(self.game_crop(second), self.game_crop(next_frame))).mean) / 3
            self.report["sustained_motion_differences"].append(round(difference, 3))
            if difference < .8:
                raise AssertionError(f"3D presentation stopped during sustained motion: mean pixel change={difference:.3f}")
            second = next_frame
        self.mark("3D game field renders nonblank geometry and animates", initial_state=initial)

        self.tap("LEFT")
        approach = self.wait_hud(lambda state: state["lane"] == -1, "live left approach")
        if approach["route"] != "main" or approach["distance_m"] >= 140:
            raise AssertionError(f"Rootway steering was not observed before the junction: {approach}")
        selected = self.wait_hud(lambda state: state['route'] == 'rootway', 'live Rootway branch', timeout=30)
        if selected["distance_m"] <= approach["distance_m"]:
            raise AssertionError("Live route selection did not preserve forward progress")
        self.mark("Live steering selects Rootway before the junction without a fork menu")
        # The fork recenters the runner. Exercise both directions on this route.
        self.tap("LEFT")
        self.wait_hud(lambda state: state["lane"] == -1, "left lane")
        self.tap("RIGHT")
        self.wait_hud(lambda state: state["lane"] == 0, "return to center lane")
        self.tap("JUMP")
        self.wait_hud(lambda state: state["action"] == "jumping", "jump response", timeout=2)
        self.wait_hud(lambda state: state["action"] == "running", "landing")
        self.tap("BURROW")
        self.wait_hud(lambda state: state["action"] == "burrowing", "burrow response", timeout=2)
        _, _, labels = self.tree()
        charge = next((label for label in labels if re.fullmatch(r"Activate burst, \d+ percent charged", label)), None)
        if not charge:
            raise AssertionError("Burst control and its charge announcement are absent")
        self.report["burst_scope"] = "Control and charge label checked; burst activation is not exercised by this short route."
        self.mark("Left, right, jump, and burrow respond in observed post-draw state", burst_control=charge)

        self.tap("Pause expedition")
        paused = self.paused_state("05-manual-pause")
        self.mark("Manual pause freezes distance, score, lane, and action")
        # Collect the real-input Deep scene, then clear its visible hazards.
        # Background/cold recovery remains mandatory against the same later
        # paused Deep checkpoint, rather than the reference image's distance.
        paused = self.deep_reference_run()
        run_id, _ = self.resume_observed_run()
        self.device.press("home")
        time.sleep(1.2)
        self.launch()
        background = self.paused_state("06-background-return")
        self.mark("Backgrounding saves and returns to a paused run")

        self.launch(cold=True)
        # Expedition is the launcher; saved runs must restore without old Home.
        restored = self.paused_state("07-cold-restored", cold_startup=True)
        if background != restored:
            raise AssertionError(f"Cold checkpoint changed: before={background}, restored={restored}")
        self.mark("Force-stop and cold launch restore the same saved run", restored_state=restored)
        restored_run_id, _ = self.resume_observed_run()
        if restored_run_id != run_id:
            raise AssertionError("Cold lifecycle recovery changed the observed run identity")
        image = self.capture("08-restored-running", require_running=True)
        self.rendered("08-restored-running", image)
        self.tap("Pause expedition")
        self.paused_state("09-final-paused")
        self.mark("Restored run resumes with a nonblank 3D view")

    @staticmethod
    def visible_road_cue(hint):
        """Parse only player-visible road warnings, never hints about secrets."""
        actions = {
            "LOW ROOT CANOPY": "BURROW", "LOW FLYING DRONE": "BURROW",
            "BROKEN TRAIL": "JUMP", "DEEP MUD": "JUMP",
            "ROLLING BOULDER": "JUMP OR BURST", "SPINNING SAW": "JUMP OR BURST",
            "STEAM VENT": "JUMP OR BURST", "BARRICADE": "JUMP OR BURST",
        }
        if not isinstance(hint, str):
            raise AssertionError("Visible road cue is missing")
        parts = hint.split(" · ")
        if not parts or parts[0] not in actions:
            return None
        # Match the browser driver's canonical open-lane suffix exactly.
        # Lane advice is descriptive, not a separate control command.
        valid_advisory = len(parts) == 4 and re.fullmatch(
            r"(?:LEFT|CENTRE|RIGHT|LEFT/CENTRE|LEFT/RIGHT|CENTRE/RIGHT) OPEN", parts[3])
        if ((len(parts) != 3 and not valid_advisory) or parts[1] != actions[parts[0]]
                or not re.fullmatch(r"[1-9][0-9]?m", parts[2])):
            raise AssertionError("Malformed visible road warning: " + hint)
        metres = int(parts[2][:-1])
        if metres > 32:
            raise AssertionError("Road warning exceeds visible approach range: " + hint)
        return {"name": parts[0], "control": "BURROW" if parts[1] == "BURROW" else "JUMP",
                "remaining_m": metres, "visible_text": hint}

    def observed_road_speed(self, observation):
        """Estimate pace only from already validated, genuinely rendered progress."""
        sample = (observation["proof"]["rendered"]["at"], observation["hud"]["distance_m"])
        if not self.road_samples or sample[0] > self.road_samples[-1][0]:
            self.road_samples.append(sample)
        self.road_samples = [old for old in self.road_samples if sample[0] - old[0] <= 1400]
        candidates = [(sample[1] - old[1]) * 1000 / (sample[0] - old[0])
                      for old in self.road_samples
                      if 350 <= sample[0] - old[0] <= 1400 and sample[1] - old[1] >= 3]
        return sorted(candidates)[len(candidates) // 2] if candidates else None

    def observed_cue_closing_speed(self, observation, cue):
        # Moving rockfalls approach faster than the runner. Measure the visible
        # countdown itself when enough matching observations are available.
        at = observation["proof"]["rendered"]["at"]
        row = observation["hud"]["distance_m"] + cue["remaining_m"]
        identity = (observation["run_id"], observation["hud"]["route"], observation["hud"]["lane"], cue["name"])
        sample = (at, cue["remaining_m"], row, identity)
        if not self.road_cue_samples or at > self.road_cue_samples[-1][0]:
            self.road_cue_samples.append(sample)
        self.road_cue_samples = [old for old in self.road_cue_samples if at - old[0] <= 1400]
        rates = [(old[1] - cue["remaining_m"]) * 1000 / (at - old[0])
                 for old in self.road_cue_samples if old[3] == identity
                 and abs(old[2] - row) <= 8 and 350 <= at - old[0] <= 1400
                 and old[1] - cue["remaining_m"] >= 3]
        return sorted(rates)[len(rates) // 2] if rates else None

    @staticmethod
    def observed_jump_time(observation):
        value = observation.get("proof", {}).get("current", {}).get("jumpAt")
        if (isinstance(value, bool) or not isinstance(value, (int, float))
                or not (-float('inf') < value < float('inf'))):
            raise AssertionError("Road JUMP requires genuine jump-event evidence")
        return value

    @staticmethod
    def confirmed_road_response(before, after, control):
        if (not after or after.get("phase") != "running"
                or after.get("run_id") != before.get("run_id")):
            return False
        expected = "burrowing" if control == "BURROW" else "jumping"
        if control == "JUMP":
            # Hurt recoil also raises y. Only a new real jump event can satisfy
            # the input check; no bounce or older jump can substitute for it.
            advanced = Smoke.observed_jump_time(after) > Smoke.observed_jump_time(before)
            return advanced and after.get("hud", {}).get("action") == expected
        return after.get("hud", {}).get("action") == expected

    def respond_to_visible_road_cue(self, observation):
        self.require_running_observation(observation, "Visible road response")
        speed = self.observed_road_speed(observation)
        cue = self.visible_road_cue(observation.get("hint"))
        if cue is None:
            return False
        closing_speed = self.observed_cue_closing_speed(observation, cue)
        speed = closing_speed or speed
        if speed is None:
            return False
        state = observation["hud"]
        row_estimate = state["distance_m"] + cue["remaining_m"]
        if any(response["run_id"] == observation["run_id"]
               and response["route"] == state["route"]
               and response["lane"] == state["lane"]
               and response["name"] == cue["name"]
               and abs(response["row_estimate_m"] - row_estimate) <= 4
               for response in self.road_responses):
            return False
        # HUD distances are rounded, and log receipt is later than the frame.
        # Recheck each heartbeat instead of sleeping to a hidden course row.
        frame_age_s = max(0, (observation["age_upper_ms"]
                             - self.clock_calibration["rtt_ms"] / 2) / 1000)
        clicks = [call["duration_ms"] / 1000 for call in self.report["automation_calls"]
                  if call["name"].startswith("click:")][-3:]
        input_s = sorted(clicks)[len(clicks) // 2] if clicks else .1
        click_input_s = input_s
        gap_delivery_samples = []
        barricade_delivery_samples = []
        lead_s = (.3 if cue["control"] == "BURROW" else .4) + input_s
        remaining_m = cue["remaining_m"] - .5 - speed * frame_age_s
        # Build49 observed a genuine jump before a fatal barricade. The
        # 120 Hz physics clear window at y > .66 is only 11..75 ticks.
        # For this static hazard, plan against its near contact edge, not
        # its centre; target a later jump while preserving real proof.
        # The denser post-draw warning heartbeat permits rechecking.
        if cue["name"] == "BARRICADE":
            remaining_m -= .62
            if state["route"] == "deep":
                # Build70 artifact 18341838070: a real takeoff at 326.627m
                # followed a 323m/5m cue; the 328m post-draw frame already
                # reset jumpAt. Earlier confirmed jumps measured .201/.283s
                # delivery-to-draw delay versus the .094s click estimate.
                # Use that bounded same-run estimate for the 1.24m contact
                # interval. This is a controller timing hypothesis only.
                input_s, barricade_delivery_samples = deep_static_jump_input_budget(
                    self.road_responses, observation, input_s, speed, contact_length_m=1.24)
            lead_s = .22 + input_s
        elif cue["name"] == "ROLLING BOULDER" and state["route"] == "deep":
            # Build69 took off at 348.7368m and lost at 354m, despite a
            # confirmed jump. Boulder clearance requires y > 1.08 throughout
            # the moving .62m half-length contact interval (ticks 19..67
            # of a grounded 120Hz jump). Use the measured countdown pace
            # against the near edge rather than the generic centre lead.
            # .28s is a timing hypothesis, not a successful native replay.
            remaining_m -= .62
            lead_s = .28 + input_s
        elif cue["name"] == "BROKEN TRAIL" and state["route"] == "deep":
            # Build50's 288m/14m warning was answered, then a real jump was
            # observed at 297m and the run lost at 302m. The core checks
            # clearance throughout a 3.1m gap, not just at its centre.
            # Aim .22s before the near contact edge; the denser completed
            # draw heartbeat allows another observation rather than guessing
            # the missing frame. This is a controller hypothesis, not a
            # collision change or evidence of successful native traversal.
            remaining_m -= 1.55
            input_s, gap_delivery_samples = deep_gap_input_budget(
                self.road_responses, observation, input_s, speed)
            lead_s = .22 + input_s
        if remaining_m > speed * lead_s or state["action"] != "running":
            return False
        if remaining_m <= .5:
            raise AssertionError("Visible road warning arrived too late for a verified response: " + cue["visible_text"])
        if cue["control"] == "JUMP":
            self.observed_jump_time(observation)  # Fail closed before sending input.
        response = {**cue, "run_id": observation["run_id"], "route": state["route"], "lane": state["lane"],
                    "row_estimate_m": row_estimate, "observed_speed_mps": round(speed, 3),
                    "pace_source": "visible warning countdown" if closing_speed else "rendered distance",
                    "estimated_remaining_m": round(remaining_m, 3),
                    "frame_age_s": round(frame_age_s, 3), "input_budget_s": round(input_s, 3),
                    "click_input_budget_s": round(click_input_s, 3),
                    "gap_delivery_samples_s": [round(sample, 3) for sample in gap_delivery_samples],
                    "barricade_delivery_samples_s": [round(sample, 3) for sample in barricade_delivery_samples],
                    "before": observation}
        self.road_responses.append(response)
        self.report.setdefault("visible_road_attempts", []).append(response)
        response["outcome"] = "invoking"
        try:
            self.tap(cue["control"])
            expected = "burrowing" if cue["control"] == "BURROW" else "jumping"
            self.wait_hud(lambda _: self.confirmed_road_response(observation, self.last_observation, cue["control"]),
                          "real " + expected + " response to the visible road warning", timeout=2)
        except Exception as error:
            response.update(outcome="failed", error_type=type(error).__name__,
                            last_observation=self.last_observation)
            raise
        response["outcome"] = "confirmed"
        response["after"] = self.last_observation
        self.report.setdefault("visible_road_responses", []).append(response)
        self.mark("Deep visible road response", warning=cue["visible_text"], control=cue["control"],
                  observed_speed_mps=round(speed, 3))
        return True

    def resume_observed_run(self):
        """Confirm an intentional resume before judging later lifecycle pauses.

        Android may return the prior pause dialog immediately after the tap.
        Only fresh, matching current/rendered proof can establish resumed
        gameplay; neither another tap nor a relaxed freshness limit is used.
        """
        before = self.hud()
        observation = self.last_observation
        if not before or observation["phase"] != "paused":
            raise AssertionError("Intentional resume requires an observed paused run")
        run_id = observation["run_id"]
        saw_running = False

        def progressed(state):
            nonlocal saw_running
            current = self.last_observation
            if current["run_id"] != run_id:
                raise AssertionError("Resume changed the observed run identity")
            if current["phase"] == "paused":
                if saw_running:
                    raise AssertionError("Resumed run paused again before verified progress")
                return False
            self.require_running_observation(current, "Intentional resume")
            saw_running = True
            return state["distance_m"] > before["distance_m"]

        self.tap("Resume expedition")
        state = self.wait_hud(progressed, "same-run progress after Resume expedition")
        self.report.setdefault("resume_observations", []).append({
            "before": observation, "after": self.last_observation})
        return run_id, state

    def confirm_no_unexpected_pause(self, run_id):
        """Disambiguate transition-stale XML without resuming a stopped run."""
        state = self.hud()
        current = self.last_observation
        if not state or current.get("run_id") != run_id:
            raise AssertionError("Cannot verify prior run after a visible pause label")
        if current["phase"] == "paused":
            raise AssertionError("Prior run unexpectedly paused while waiting for its normal result")
        self.report.setdefault("stale_pause_labels", []).append(current)

    def wait_prior_run_result(self, prior_run_id):
        """Poll draw proof while moving; inspect XML only for stopped UI choices."""
        finish_deadline = time.monotonic() + 150
        while time.monotonic() < finish_deadline:
            state = self.hud()  # Retains PID, freshness and current/rendered checks.
            current = self.last_observation
            if not state or current.get("run_id") != prior_run_id:
                raise AssertionError("Cannot verify prior run while waiting for its normal result")
            phase = current["phase"]
            if phase == "paused":
                raise AssertionError("Prior run unexpectedly paused while waiting for its normal result")
            if phase in ("running", "countdown"):
                # Repeated accessibility dumps contend with Android rendering.
                # Do not make the test itself stall an otherwise moving scene.
                time.sleep(.12)
                continue
            if phase not in ("fork", "chamber", "upgrade", "won", "lost"):
                raise AssertionError("Unexpected prior-run phase: " + phase)
            _, nodes, labels = self.tree()
            if phase in ("won", "lost") and self.label_node(nodes, "Run another expedition", clickable=True):
                return
            choices = ["Take survival supplies",
                       "Reinforced shield. Two blocked hits and longer protection. Gaps still require a jump."]
            choices += [label for label in labels if label.startswith("Choose ") and " risk, " in label]
            if phase in ("fork", "chamber", "upgrade"):
                for label in choices:
                    if self.label_node(nodes, label, clickable=True):
                        self.tap(label)
                        self.mark("Finish prior run through visible choice", choice=label)
                        break
            # Never silently resume an unexpected lifecycle pause.
            if "Your run is safe." in labels:
                self.confirm_no_unexpected_pause(prior_run_id)
            time.sleep(.12)
        raise AssertionError("Prior Rootway run did not reach a replayable result within 150 seconds")

    @staticmethod
    def tunnel_dispatch_projection(observation, speed, input_s):
        """Choose input timing only; rendered burrow and Deep remain mandatory."""
        state = observation["hud"]
        if (observation["phase"] != "running" or state["route"] != "main"
                or state["lane"] != 1 or state["action"] != "running"
                or not 110 <= state["distance_m"] < 137):
            return None
        frame_age_s = max(0, observation["age_upper_ms"] / 1000)
        projected_m = state["distance_m"] + speed * (frame_age_s + input_s)
        # Target a point shortly before the fork, allowing for transport
        # delay. A late estimate cannot justify a post-entrance input.
        if not 136 <= projected_m < 139:
            return None
        return {"observed_speed_mps": round(speed, 3),
                "frame_age_s": round(frame_age_s, 3),
                "input_budget_s": round(input_s, 3),
                "projected_completion_m": round(projected_m, 3)}

    def enter_deep_route(self):
        """Steer toward the low opening, then burrow through it in live play.

        Steering alone must not reach Deep. Timing comes from fresh rendered
        HUD observations, never the course seed or a modified checkpoint.
        """
        self.wait_hud(lambda state: state["route"] == "main" and 110 <= state["distance_m"] < 134,
                      "approach to the low root opening", timeout=60)
        self.require_running_observation(self.last_observation, "Tunnel approach")
        run_id = self.last_observation["run_id"]
        self.tap("RIGHT")
        # The 0.83 s burrow must still be active at 140 m. A fixed 134–137 m
        # observed window ignores delivery latency: CI #228 saw 135 m in
        # telemetry, then crossed 140 m during the input round trip.
        # Estimate a dispatch point from this run's rendered pace and recent
        # actual native click durations. Neither estimate is acceptance proof.
        self.road_samples = []
        timing = {}
        def ready_to_burrow(state):
            observation = self.last_observation
            self.require_running_observation(observation, "Tunnel entry")
            if observation["run_id"] != run_id:
                raise AssertionError("Run changed while approaching the low opening")
            speed = self.observed_road_speed(observation)
            clicks = [call["duration_ms"] / 1000 for call in self.report["automation_calls"]
                      if call["name"].startswith("click:")][-3:]
            if speed is None or not clicks:
                return False
            input_s = sorted(clicks)[len(clicks) // 2]
            prediction = self.tunnel_dispatch_projection(observation, speed, input_s)
            if prediction is None:
                return False
            timing.update(prediction)
            timing["before"] = observation
            return True
        self.wait_hud(ready_to_burrow, "latency-adjusted right-lane burrow approach", timeout=15)
        self.report["tunnel_input_timing"] = timing
        self.tap("BURROW")
        self.wait_hud(lambda state: self.last_observation["run_id"] == run_id
                      and state["route"] == "main" and state["distance_m"] < 140
                      and state["action"] == "burrowing",
                      "deliberate burrow before the low entrance", timeout=2)
        timing["after"] = self.last_observation
        selected = self.wait_hud(lambda state: state["route"] == "deep",
                                 "Deep reached with RIGHT and BURROW inputs", timeout=5)
        self.require_running_observation(self.last_observation, "Reached Deep")
        if self.last_observation["run_id"] != run_id:
            raise AssertionError("Run changed instead of reaching Deep through the tunnel")
        return selected

    def deep_reference_run(self):
        """Reach the user's Deep scene with real controls and observed rendered state.

        Finish Rootway normally and replay. Respond only to the genuine visible
        road-hazard cues mirrored in fresh post-draw proof. No course schedule,
        seed access, secret lookup, storage edit or gameplay-state injection.
        """
        prior_run_id, _ = self.resume_observed_run()
        self.wait_prior_run_result(prior_run_id)
        self.capture("10-rootway-result")
        self.tap("Run another expedition")
        self.wait_hud(lambda state: self.last_observation["phase"] == "running" and state["distance_m"] >= 2, "replayed game starts", timeout=12)
        self.tree()
        selected = self.enter_deep_route()
        self.report["states"]["deep-selected"] = selected
        # The fork recenters naturally. Follow only the visible hazard in this
        # actual lane; random seed, secret positions and course rows are unknown.
        self.road_samples = []
        self.road_cue_samples = []
        self.road_responses = []
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            self.hud()
            observation = self.last_observation
            self.require_running_observation(observation, "Deep approach")
            state = observation["hud"]
            if state["route"] != "deep":
                raise AssertionError(f"Left Deep before reference capture: {state}")
            if not isinstance(observation.get("hint"), str):
                raise AssertionError("Deep progression requires the real visible road cue in post-draw proof")
            if state["distance_m"] >= 353:
                break
            self.respond_to_visible_road_cue(observation)
            time.sleep(.06)
        else:
            raise AssertionError("Deep did not reach the reference distance through real gameplay")
        frames = self.capture_running_window("deep-reference", ["12-deep-reference-353m"], [0], targeted=True, decode=False)
        window = self.report["motion_windows"]["deep-reference"]
        return self.complete_deep_reference(frames, window)

    def complete_deep_reference(self, frames, window):
        """Keep live hazard handling ahead of CPU-heavy pixel review.

        CI Build 40 observed a lost Deep run at 379m after the reference
        capture. Do not spend the live approach decoding and quantizing its
        pixels. Still require the same running window, exact reference bounds,
        later live checkpoint and nonblank image before accepting this scope.
        """
        if window.get("phase_and_progress_passed") is not True or len(frames) != 1:
            raise AssertionError("Deep reference requires the verified running capture")
        for endpoint in ("before", "after"):
            state = window[endpoint]["hud"]
            if state["route"] != "deep" or not 353 <= state["distance_m"] <= 380:
                raise AssertionError(f"Deep screenshot not near the user's 353 m scene: {state}")
        self.prepare_lifecycle_checkpoint(window["after"]["run_id"])
        self.tap("Pause expedition")
        paused = self.paused_state("13-deep-reference-paused")
        # Only the pixel review needs Pillow. The earlier bounds and live
        # checkpoint checks must run even on the pre-emulator Python host.
        from PIL import Image
        self.rendered("12-deep-reference-353m", Image.open(io.BytesIO(frames[0])).convert("RGB"))
        self.mark("Real-input Deep reference captured; visible hazards cleared before the later lifecycle checkpoint",
                  reference_window=window, lifecycle_checkpoint=paused)
        return paused

    def prepare_lifecycle_checkpoint(self, run_id):
        """Keep playing visible hazards before pausing for lifecycle recovery.

        CI #242 resumed five metres before a visible broken trail and lost the
        run before Android Home was delivered. The reference image still uses
        its original distance bounds; this later checkpoint may be farther on.
        No course rows, seed or hidden hazard schedule are read here.
        """
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline:
            self.hud()
            observation = self.last_observation
            self.require_running_observation(observation, "Lifecycle checkpoint approach")
            state = observation["hud"]
            if observation["run_id"] != run_id or state["route"] != "deep":
                raise AssertionError("Lifecycle checkpoint approach changed run or left Deep")
            cue = self.visible_road_cue(observation.get("hint"))
            if cue is None and state["action"] == "running":
                self.report["lifecycle_handoff"] = observation
                return
            self.respond_to_visible_road_cue(observation)
            time.sleep(.06)
        raise AssertionError("Visible hazards did not clear for a lifecycle checkpoint within 8 seconds")

    def validate_scope(self, authored):
        """The original Expedition suite always requires the actual Deep draw."""
        if not any(proof.get("route") == "deep" and isinstance(proof.get("distance"), (int, float))
                   and 350 <= proof["distance"] <= 380 for proof in authored):
            self.report["errors"].append("Missing authored PBR Deep render proof near the reference scene")

    def finish(self):
        if self.log:
            premature_exit = self.log.poll()
            if premature_exit is not None:
                self.report["errors"].append(f"Logcat collector exited before validation completed: {premature_exit}")
            self.log.terminate()
            try:
                self.log.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.log.kill()
                self.log.wait(timeout=5)
        if self.log_file:
            self.log_file.close()
        log_path = OUT / "logcat.txt"
        if log_path.exists():
            lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
            metrics = []
            for line in lines:
                marker = line.find("MADGER_EXPEDITION_RENDER ")
                if marker >= 0:
                    try:
                        metrics.append(json.JSONDecoder().raw_decode(line[marker + len("MADGER_EXPEDITION_RENDER "):])[0])
                    except ValueError:
                        pass  # The complete unmodified line remains in logcat.txt.
            self.report["render_metrics"] = metrics
            self.report["jump_command_diagnostics"] = jump_command_diagnostics(lines, self.pids)
            # Nonblank animation is insufficient: prove actual authored PBR draws
            # from the app-scoped offline Android host, not another log source.
            authored = []
            for line in lines:
                parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+I\s+MadgerOfflineGame\s*:\s*(.*)", line)
                if not parsed or parsed[1] not in self.pids:
                    continue
                marker = parsed[2].find("MADGER_OFFLINE_RENDER ")
                if marker < 0:
                    continue
                try:
                    proof = json.JSONDecoder().raw_decode(parsed[2][marker + len("MADGER_OFFLINE_RENDER "):])[0]
                except ValueError:
                    continue
                if isinstance(proof, dict) and proof.get("renderer") == "pbr" and proof.get("madgerRig") == "authored-3d":
                    authored.append(proof)
            self.report["authored_pbr_render_metrics"] = authored
            if not authored:
                self.report["errors"].append("Missing app-scoped MadgerOfflineGame authored-3d PBR render proof")
            self.validate_scope(authored)
            if not lines:
                self.report["errors"].append("Logcat capture is empty; native/JavaScript crash checks lack evidence")
            for line in lines:
                process = re.search(r"Process: " + re.escape(PACKAGE) + r", PID: (\d+)", line)
                if process:
                    self.pids.add(process[1])
            crashes = []
            for line in lines:
                # ActivityManager reports ANRs from its own PID, not the app's.
                if re.search(r"\bANR in " + re.escape(PACKAGE) + r"(?=\s|[:(]|$)", line):
                    crashes.append(line)
                    continue
                parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+([VDIWEF])\s+([^:]+):\s*(.*)", line)
                if not parsed or parsed[1] not in self.pids:
                    continue
                level, tag, message = parsed[2], parsed[3].strip(), parsed[4]
                if (tag == "ReactNativeJS" and level in ("E", "F")) or (tag == "MadgerOfflineGame" and re.match(r"ERROR:|.*MADGER_RENDER_FRAME_ERROR", message)) or re.search(r"FATAL EXCEPTION|Fatal signal|JavascriptException|Unhandled JS Exception", message, re.I):
                    crashes.append(line)
            self.report["application_pids"] = sorted(self.pids)
            self.report["performance_lines"] = [line for line in lines if re.search(r"EGL_emulation.*app_time_stats|Choreographer.*Skipped|EXGL.*EGL error|EGL_BAD_MATCH|MADGER_EXPEDITION_FRAME_STALL", line)][-160:]
            if not self.pids:
                self.report["errors"].append("No application PID was observed for scoped native/JavaScript crash checks")
            self.report["crash_lines"] = crashes[:100]
            if crashes:
                self.report["errors"].append("Native/JavaScript error or app ANR lines detected in logcat")
        else:
            self.report["errors"].append("Logcat capture is missing; native/JavaScript crash checks lack evidence")
        self.report["status"] = "failed" if self.report["errors"] else "passed"
        self.report["duration_s"] = round(time.monotonic() - self.started, 3)
        self.report["completed_utc"] = datetime.now(timezone.utc).isoformat()
        (OUT / "report.json").write_text(json.dumps(self.report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({"status": self.report["status"], "report": str(OUT / "report.json"), "errors": self.report["errors"]}), flush=True)


def self_test_frame_observer():
    """Offline contract tests; these never substitute for Android/pixel QA."""
    import copy
    import tempfile
    from unittest.mock import patch
    snapshot = {"runId": "test-run", "mode": "running", "distance_m": 353,
                "lane": 1, "action": "burrowing", "route": "deep", "score": 2825}
    proof = {"observedAt": 100000, "rendered": {"at": 99950, **snapshot}, "current": snapshot}
    Smoke.validate_frame(proof, 100000, 100050)
    checks = 1
    def rejects(candidate):
        nonlocal checks
        try:
            Smoke.validate_frame(candidate, 100000, 100050)
        except AssertionError:
            checks += 1
            return
        raise AssertionError(f"Invalid frame accepted: {candidate}")
    for kind in ("stale-heartbeat", "stale-render", "future-heartbeat", "future-render", "mismatch", "missing", "nan"):
        bad = copy.deepcopy(proof)
        if kind == "stale-heartbeat": bad["observedAt"] = 97000; bad["rendered"]["at"] = 96950
        if kind == "stale-render": bad["rendered"]["at"] = 97000
        if kind == "future-heartbeat": bad["observedAt"] = 100100
        if kind == "future-render": bad["rendered"]["at"] = 100010
        if kind == "mismatch": bad["current"]["distance_m"] += 1
        if kind == "missing": del bad["rendered"]["action"]
        if kind == "nan": bad["observedAt"] = float('nan')
        rejects(bad)
    paused = copy.deepcopy(proof)
    paused["current"]["mode"] = paused["rendered"]["mode"] = "paused"
    paused["rendered"]["at"] = 1
    Smoke.validate_frame(paused, 100000, 100050); checks += 1
    paused["current"]["score"] += 1
    rejects(paused)
    # Parse real threadtime-shaped records; only exact current PID/tag counts.
    global OUT
    previous_out = OUT
    try:
        with tempfile.TemporaryDirectory() as directory:
            OUT = Path(directory)
            smoke = Smoke()
            smoke.current_pids = {"123"}
            smoke.clock_calibration = {"android_ms": 100000, "host_mid_s": 10, "rtt_ms": 100}
            for pid, tag, present in (("123", "MadgerOfflineGame", True), ("999", "MadgerOfflineGame", False), ("123", "ReactNativeJS", False)):
                (OUT / "logcat.txt").write_text(f"11-02 05:00:00.001 {pid} 456 I {tag}: INFO: MADGER_OFFLINE_FRAME " + json.dumps(proof) + "\n")
                with patch.object(time, "monotonic", return_value=10):
                    state = smoke.read_frame()
                assert (state is not None) == present, (pid, tag)
                checks += 1
            assert "UiSelector" not in (smoke.last_observation or {}).get("source", "")
    finally:
        OUT = previous_out
    smoke = Smoke()
    sequence = iter((None, "running", "paused"))
    def startup_observation():
        phase = next(sequence)
        smoke.last_observation = {"phase": phase, "hud": snapshot}
        return None if phase is None else snapshot
    with patch.object(smoke, "hud", side_effect=startup_observation), patch.object(time, "sleep"):
        assert smoke.wait_startup_frame("paused") == snapshot
        assert smoke.last_observation["phase"] == "paused"
    checks += 1
    smoke = Smoke()
    with patch.object(smoke, "hud", side_effect=AssertionError("stale")):
        try:
            smoke.wait_startup_frame("paused")
        except AssertionError as error:
            assert str(error) == "stale"
        else:
            raise AssertionError("Startup wait swallowed freshness failure")
    checks += 1
    smoke = Smoke()
    with patch.object(time, "monotonic", side_effect=(0, 0, 46)):
        try:
            smoke.wait_startup_frame("paused")
        except AssertionError as error:
            assert "within 45s" in str(error)
        else:
            raise AssertionError("Startup wait exceeded its bound")
    checks += 1
    # The road driver consumes the same generated player-facing cue mirrored
    # in strict post-draw proof. These fixtures test policy, never native success.
    cue_proof = copy.deepcopy(proof)
    cue_proof["current"]["hint"] = cue_proof["rendered"]["hint"] = "BROKEN TRAIL · JUMP · 12m"
    Smoke.validate_frame(cue_proof, 100000, 100050); checks += 1
    bad = copy.deepcopy(cue_proof); bad["rendered"]["hint"] = "LOW ROOT CANOPY · BURROW · 12m"; rejects(bad)
    bad = copy.deepcopy(cue_proof); del bad["rendered"]["hint"]; rejects(bad)
    bad = copy.deepcopy(cue_proof); bad["rendered"]["hint"] = bad["current"]["hint"] = 12; rejects(bad)
    visible_actions = {
        "LOW ROOT CANOPY": "BURROW", "LOW FLYING DRONE": "BURROW",
        "BROKEN TRAIL": "JUMP", "DEEP MUD": "JUMP",
        "ROLLING BOULDER": "JUMP OR BURST", "SPINNING SAW": "JUMP OR BURST",
        "STEAM VENT": "JUMP OR BURST", "BARRICADE": "JUMP OR BURST",
    }
    for name, action in visible_actions.items():
        cue = Smoke.visible_road_cue(f"{name} · {action} · 12m")
        assert cue["control"] == ("BURROW" if action == "BURROW" else "JUMP")
        assert cue["remaining_m"] == 12; checks += 1
    for hint in ("FRESH CLAW MARKS UNDER THE BANK", "A SEALED CACHE HUMS WITH BURST ENERGY",
                 "RAISED TREASURE 12m · LEFT + JUMP · CENTRE ROAD IS SAFE",
                 "LIVE FORK 12m · STEER LEFT / MIDDLE / RIGHT", ""):
        assert Smoke.visible_road_cue(hint) is None; checks += 1
    for hint in (None, "LOW ROOT CANOPY · JUMP · 12m", "BROKEN TRAIL · JUMP · 0m",
                 "BROKEN TRAIL · JUMP · 33m", "BROKEN TRAIL · JUMP · 1.5m"):
        try:
            Smoke.visible_road_cue(hint)
        except AssertionError:
            checks += 1
        else:
            raise AssertionError("Invalid warning accepted: " + str(hint))
    def road_observation(hint, distance=198):
        return {"phase": "running", "run_id": "real-observed-run", "hint": hint,
                "hud": {"distance_m": distance, "lane": 0, "action": "running", "route": "deep", "score": 100},
                "age_upper_ms": 100, "proof": {"rendered": {"at": 100000, "jumpAt": -100},
                                                 "current": {"jumpAt": -100}}}
    # Build58's gap failure followed a 509.91ms cached click. Exercise
    # direct OS transport with the same observed bounds and reject failure
    # without retrying or fabricating rendered action proof.
    for label in ("LEFT", "RIGHT", "JUMP", "BURROW", "Pause expedition"):
        smoke = Smoke()
        smoke.control_bounds = {label: (10, 20, 30, 40)}
        smoke.last_observation = road_observation("BROKEN TRAIL · JUMP · 6m")
        with patch.object(smoke, "hud"), patch.object(smoke, "adb", return_value="") as adb:
            smoke.tap(label)
            record = smoke.report["gameplay_inputs"][0]
            adb.assert_called_once_with("shell", "input", "touchscreen", "tap", "20", "30",
                                        timeout=2, result_record=record)
            assert record["outcome"] == "completed" and record["attempt"] == 1
            assert record["run_id"] == "real-observed-run"
            assert smoke.report["automation_calls"][0]["name"] == "click:" + label
            checks += 1
    smoke = Smoke()
    smoke.control_bounds = {"JUMP": (10, 20, 30, 40)}
    smoke.last_observation = road_observation("BROKEN TRAIL · JUMP · 6m")
    with patch.object(smoke, "hud"), patch.object(smoke, "adb", side_effect=TimeoutError("input")) as adb:
        try:
            smoke.tap("JUMP")
        except TimeoutError:
            adb.assert_called_once()
            assert smoke.report["gameplay_inputs"][0]["outcome"] == "failed"
            checks += 1
        else:
            raise AssertionError("Failed OS tap was accepted")
    for paused in (False, True):
        smoke = Smoke()
        smoke.control_bounds = {"BURROW": (10, 20, 30, 40)}
        smoke.last_observation = road_observation("BROKEN TRAIL · JUMP · 6m")
        if paused:
            smoke.last_observation["phase"] = "paused"
        with patch.object(smoke, "hud"), patch.object(smoke, "adb") as adb:
            try:
                smoke.tap("JUMP")
            except AssertionError:
                adb.assert_not_called()
                checks += 1
            else:
                raise AssertionError("Invalid gameplay tap dispatched")
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 0}
    smoke.road_samples = [(99000, 186), (99500, 192)]
    observation = road_observation("BROKEN TRAIL · JUMP · 6m")
    with patch.object(smoke, "tap"), patch.object(smoke, "wait_hud", side_effect=AssertionError("no jump proof")):
        try:
            smoke.respond_to_visible_road_cue(observation)
        except AssertionError:
            attempt = smoke.report["visible_road_attempts"][0]
            assert attempt["outcome"] == "failed" and attempt["before"] == observation
            assert not smoke.report.get("visible_road_responses")
            checks += 1
        else:
            raise AssertionError("Unconfirmed road input was accepted")
    # Both authored road boards can append a visible lane advisory.
    for name, action in visible_actions.items():
        for lanes in ("LEFT", "CENTRE", "RIGHT", "LEFT/CENTRE", "LEFT/RIGHT", "CENTRE/RIGHT"):
            for metres in (1, 12, 32):
                hint = f"{name} · {action} · {metres}m · {lanes} OPEN"
                assert Smoke.visible_road_cue(hint) == {"name": name,
                    "control": "BURROW" if action == "BURROW" else "JUMP",
                    "remaining_m": metres, "visible_text": hint}
                checks += 1
    for lanes in ("", "OPEN", "LEFT OPEN ", "LEFT/LEFT OPEN", "RIGHT/LEFT OPEN",
                  "LEFT/CENTRE/RIGHT OPEN", "UP OPEN", "LEFT + JUMP", "LEFT OPEN · RIGHT OPEN"):
        try:
            Smoke.visible_road_cue("BROKEN TRAIL · JUMP · 12m · " + lanes)
        except AssertionError:
            checks += 1
        else:
            raise AssertionError("Malformed advisory accepted")
    for prefix in ("BROKEN TRAIL · BURROW · 12m", "BROKEN TRAIL · JUMP · 0m", "BROKEN TRAIL · JUMP · 33m"):
        try:
            Smoke.visible_road_cue(prefix + " · LEFT OPEN")
        except AssertionError:
            checks += 1
        else:
            raise AssertionError("Invalid warning accepted")
    for hint in ("HIGH ROUTE · LEFT OPEN · 12m", "CANAL ROAD · LEFT/RIGHT OPEN · 12m",
                 "OPTIONAL SNOW WHITE FRAGMENT · LEFT + JUMP · 12m"):
        assert Smoke.visible_road_cue(hint) is None; checks += 1
    for control, hint in (("JUMP", "BROKEN TRAIL · JUMP · 6m · LEFT/RIGHT OPEN"),
                          ("BURROW", "LOW ROOT CANOPY · BURROW · 5m · LEFT OPEN")):
        smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 0}
        smoke.road_samples = [(99000, 186), (99500, 192)]
        observation = road_observation(hint)
        with patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
            assert smoke.respond_to_visible_road_cue(observation)
            tap.assert_called_once_with(control); wait.assert_called_once()
            assert not smoke.respond_to_visible_road_cue(observation)
            tap.assert_called_once(); checks += 2
    # A different lane's warning is not evidence of this lane's closing speed
    # or of an already completed response, even at the same apparent row.
    moving = Smoke()
    earlier = road_observation("ROLLING BOULDER · JUMP OR BURST · 22m", 186)
    earlier["proof"]["rendered"]["at"] = 99000
    later = road_observation("ROLLING BOULDER · JUMP OR BURST · 8m", 198)
    later["hud"]["lane"] = 1
    assert moving.observed_cue_closing_speed(earlier, moving.visible_road_cue(earlier["hint"])) is None
    assert moving.observed_cue_closing_speed(later, moving.visible_road_cue(later["hint"])) is None
    same = copy.deepcopy(later)
    same["proof"]["rendered"]["at"] = 100500
    same["hud"]["distance_m"] = 204
    same["hint"] = "ROLLING BOULDER · JUMP OR BURST · 2m"
    assert moving.observed_cue_closing_speed(same, moving.visible_road_cue(same["hint"])) == 12
    checks += 3
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 0}
    smoke.road_samples = [(99000, 186), (99500, 192)]
    observation = road_observation("BROKEN TRAIL · JUMP · 6m")
    other = copy.deepcopy(observation); other["hud"]["lane"] = 1
    with patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
        assert smoke.respond_to_visible_road_cue(observation)
        assert not smoke.respond_to_visible_road_cue(observation)
        assert smoke.respond_to_visible_road_cue(other)
        assert not smoke.respond_to_visible_road_cue(other)
        assert tap.call_count == wait.call_count == 2
    assert [response["lane"] for response in smoke.road_responses] == [0, 1]
    checks += 6
    # Replay the actual Build49 316m warning and recorded latency inputs.
    # It must wait for a nearer fresh observation, not send an early jump.
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 18.41929199997594}
    smoke.report["automation_calls"] = [
        {"name": "click:BURROW", "duration_ms": 541.82},
        {"name": "click:JUMP", "duration_ms": 515.85},
        {"name": "click:JUMP", "duration_ms": 344.35}]
    early = road_observation("BARRICADE · JUMP OR BURST · 12m", 316)
    early["age_upper_ms"] = 136.617
    nearer = road_observation("BARRICADE · JUMP OR BURST · 8m", 320)
    nearer["age_upper_ms"] = 136.617
    with patch.object(smoke, "observed_road_speed", return_value=11.236), patch.object(smoke, "observed_cue_closing_speed", return_value=11.236), patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
        assert not smoke.respond_to_visible_road_cue(early)
        tap.assert_not_called()
        assert smoke.respond_to_visible_road_cue(nearer)
        assert not smoke.respond_to_visible_road_cue(nearer)
        tap.assert_called_once_with("JUMP"); wait.assert_called_once()
        checks += 3
    # Build69 Lavapipe artifact 18330322524: exact 346m/10m warning,
    # click median, calibration and age; confirmed real takeoff followed
    # by loss at 354m. A later observation is hypothetical, not a replay
    # of the jump-affected 350m draw. No outcome or proof is substituted.
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 25.072137999984534}
    smoke.report["automation_calls"] = [
        {"name": "click:BURROW", "duration_ms": 143.69},
        {"name": "click:JUMP", "duration_ms": 152.98},
        {"name": "click:JUMP", "duration_ms": 136.96}]
    early = road_observation("ROLLING BOULDER · JUMP OR BURST · 10m", 346)
    early["proof"]["rendered"]["at"] = 1798721250107
    early["age_upper_ms"] = 213.411
    nearer = road_observation("ROLLING BOULDER · JUMP OR BURST · 7m", 349)
    nearer["proof"]["rendered"]["at"] = 1798721250407
    nearer["age_upper_ms"] = 140
    with patch.object(smoke, "observed_road_speed", return_value=10.96), patch.object(smoke, "observed_cue_closing_speed", return_value=13.055), patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
        assert not smoke.respond_to_visible_road_cue(early)
        tap.assert_not_called()
        assert smoke.respond_to_visible_road_cue(nearer)
        assert not smoke.respond_to_visible_road_cue(nearer)
        tap.assert_called_once_with("JUMP"); wait.assert_called_once()
        checks += 3
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 25.072137999984534}
    late = road_observation("ROLLING BOULDER · JUMP OR BURST · 1m", 354)
    late["age_upper_ms"] = 140
    with patch.object(smoke, "observed_road_speed", return_value=10.96), patch.object(smoke, "observed_cue_closing_speed", return_value=13.055), patch.object(smoke, "tap") as tap:
        try:
            smoke.respond_to_visible_road_cue(late)
        except AssertionError as error:
            assert "too late" in str(error)
            tap.assert_not_called()
            checks += 1
        else:
            raise AssertionError("Late boulder input accepted")
    # Replay the exact Build50 Deep gap warning and its measured latency
    # inputs; the old centre estimate sent JUMP on this frame. The candidate
    # waits for a nearer observation (the second sample below is synthetic).
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 24.550819999944906}
    smoke.report["automation_calls"] = [
        {"name": "click:JUMP", "duration_ms": 439.94},
        {"name": "click:BURROW", "duration_ms": 403.21},
        {"name": "click:BURROW", "duration_ms": 481.06}]
    early = road_observation("BROKEN TRAIL · JUMP · 14m", 288)
    early["age_upper_ms"] = 383.698
    nearer = road_observation("BROKEN TRAIL · JUMP · 10m", 292)
    nearer["age_upper_ms"] = 100
    with patch.object(smoke, "observed_road_speed", return_value=11.236), patch.object(smoke, "observed_cue_closing_speed", return_value=11.236), patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
        assert not smoke.respond_to_visible_road_cue(early)
        tap.assert_not_called()
        assert smoke.respond_to_visible_road_cue(nearer)
        assert not smoke.respond_to_visible_road_cue(nearer)
        tap.assert_called_once_with("JUMP"); wait.assert_called_once()
        checks += 3
    # Build67 exact archived successful jumps before the 375m gap failure.
    # The reported click median (.117s) understated delivery-to-draw delay.
    # The hypothetical 373m decision below is not a recorded runner poll.
    earlier_jumps = []
    for distance, arrived, start, end, jump_at, age in (
            (162, 166, 1798653163467, 1798653163838, 16.39999999999971, .142),
            (188, 191, 1798653165934, 1798653166300, 18.84999999999957, .196),
            (294, 300, 1798653175978, 1798653176517, 29.066666666665657, .234),
            (320, 323, 1798653178328, 1798653178755, 31.266666666665532, .172)):
        before = road_observation("BROKEN TRAIL · JUMP · 8m", distance)
        before["proof"]["rendered"]["at"] = start
        after = copy.deepcopy(before)
        after["hud"].update(distance_m=arrived, action="jumping")
        after["proof"]["rendered"].update(at=end, jumpAt=jump_at)
        after["proof"]["current"]["jumpAt"] = jump_at
        earlier_jumps.append({"control": "JUMP", "outcome": "confirmed",
            "run_id": before["run_id"], "route": "deep", "lane": 0,
            "before": before, "after": after, "frame_age_s": age})
    failed = road_observation("BROKEN TRAIL · JUMP · 6m", 375)
    failed["proof"]["rendered"]["at"] = 1798653183388
    budget, samples = deep_gap_input_budget(earlier_jumps, failed, .117, 11.25)
    assert len(samples) == 3 and all(math.isclose(a, b) for a, b in zip(samples, (.255, .305, .17)))
    assert math.isclose(budget, .24644444444444447)
    hypothetical = 8 - .5 - 1.55 - 11.25 * .121
    assert 11.25 * (.22 + .117) < hypothetical <= 11.25 * (.22 + budget)
    checks += 3
    for bad in ("foreign", "lane", "phase", "notconfirmed", "old", "jump", "future", "burrow", "missing"):
        rejected = copy.deepcopy(earlier_jumps)
        for record in rejected:
            if bad == "foreign": record["run_id"] = "other"
            if bad == "lane": record["after"]["hud"]["lane"] = 1
            if bad == "phase": record["after"]["phase"] = "paused"
            if bad == "notconfirmed": record["outcome"] = "failed"
            if bad == "old":
                record["before"]["proof"]["rendered"]["at"] -= 100000
                record["after"]["proof"]["rendered"]["at"] -= 100000
            if bad == "jump": record["after"]["proof"]["current"]["jumpAt"] = -100
            if bad == "future": record["after"]["proof"]["rendered"]["at"] = 1798653183389
            if bad == "burrow": record["control"] = "BURROW"
            if bad == "missing": record["after"] = None
        assert deep_gap_input_budget(rejected, failed, .117, 11.25) == (.117, [])
        checks += 1
    assert deep_gap_input_budget([], failed, .117, 11.25) == (.117, [])
    assert deep_gap_input_budget(earlier_jumps, failed, .117, 0)[0] == .117
    checks += 2
    # Build70: two genuine earlier rendered jump responses and a later
    # failed barricade. Raw frame 321m/7m exists in the exact archive.
    # Its prospective poll age/rate below are hypothetical (323m values);
    # this tests earlier dispatch policy, never real input or clearance.
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 24.01726199997256}
    smoke.report["automation_calls"] = [
        {"name": "click:BURROW", "duration_ms": 94.14},
        {"name": "click:BURROW", "duration_ms": 53.0},
        {"name": "click:JUMP", "duration_ms": 95.41}]
    for name, distance, arrived, start, end, jump_at, age in (
            ("BROKEN TRAIL", 188, 193, 1798732987721, 1798732988206, 19.07499999999956, .284),
            ("ROLLING BOULDER", 268, 273, 1798732995326, 1798732995830, 26.59999999999913, .221)):
        prior = road_observation(name + (" · JUMP · 8m" if name == "BROKEN TRAIL" else " · JUMP OR BURST · 8m"), distance)
        prior["proof"]["rendered"]["at"] = start
        after = copy.deepcopy(prior)
        after["hud"].update(distance_m=arrived, action="jumping")
        after["proof"]["rendered"].update(at=end, jumpAt=jump_at)
        after["proof"]["current"]["jumpAt"] = jump_at
        smoke.road_responses.append({"name": name, "row_estimate_m": distance + 8,
            "control": "JUMP", "outcome": "confirmed", "run_id": prior["run_id"],
            "route": "deep", "lane": 0, "before": prior, "after": after, "frame_age_s": age})
    earlier = road_observation("BARRICADE · JUMP OR BURST · 7m", 321)
    earlier["proof"]["rendered"]["at"] = 1798733000246
    earlier["age_upper_ms"] = 148.368
    speed = 11.13
    budget, samples = deep_static_jump_input_budget(smoke.road_responses, earlier, .09414, speed, contact_length_m=1.24)
    assert len(samples) == 2 and all(math.isclose(a, b) for a, b in zip(samples, (.283, .201)))
    assert math.isclose(budget, .283)
    assert .22 + budget - .09414 + 1.24 / speed <= 75 / 120
    remaining = 7 - .5 - .62 - speed * (148.368 - 24.01726199997256 / 2) / 1000
    assert speed * (.22 + .09414) < remaining <= speed * (.22 + budget)
    with patch.object(smoke, "observed_road_speed", return_value=speed), patch.object(smoke, "observed_cue_closing_speed", return_value=speed), patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
        assert smoke.respond_to_visible_road_cue(earlier)
        assert not smoke.respond_to_visible_road_cue(earlier)
        tap.assert_called_once_with("JUMP"); wait.assert_called_once()
        assert smoke.report["visible_road_attempts"][0]["barricade_delivery_samples_s"] == [.283, .201]
    checks += 9
    # CI #228's delayed input reached the junction before burrowing. Test
    # dispatch timing separately from the unchanged real gameplay proof.
    tunnel = road_observation("BROKEN STONE RISES AHEAD", 129)
    tunnel["hud"].update(route="main", lane=1)
    tunnel["age_upper_ms"] = 200
    assert Smoke.tunnel_dispatch_projection(tunnel, 10, .587) is not None; checks += 1
    tunnel["hud"]["distance_m"] = 135
    assert Smoke.tunnel_dispatch_projection(tunnel, 10, .587) is None; checks += 1
    tunnel["age_upper_ms"] = 30
    assert Smoke.tunnel_dispatch_projection(tunnel, 10, .1) is not None; checks += 1
    for field, value in (("lane", 0), ("route", "rootway"), ("action", "jumping"), ("distance_m", 140)):
        wrong = copy.deepcopy(tunnel); wrong["hud"][field] = value
        assert Smoke.tunnel_dispatch_projection(wrong, 10, .1) is None; checks += 1
    wrong = copy.deepcopy(tunnel); wrong["phase"] = "paused"
    assert Smoke.tunnel_dispatch_projection(wrong, 10, .1) is None; checks += 1
    for control, hint in (("JUMP", "BROKEN TRAIL · JUMP · 6m"),
                          ("BURROW", "LOW ROOT CANOPY · BURROW · 5m")):
        smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 0}
        smoke.road_samples = [(99000, 186), (99500, 192)]
        observation = road_observation(hint)
        with patch.object(smoke, "tap") as tap, patch.object(smoke, "wait_hud") as wait:
            assert smoke.respond_to_visible_road_cue(observation)
            tap.assert_called_once_with(control); wait.assert_called_once()
            assert not smoke.respond_to_visible_road_cue(observation)
            tap.assert_called_once(); checks += 2
    smoke = Smoke(); smoke.clock_calibration = {"rtt_ms": 0}
    smoke.road_samples = [(99000, 186), (99500, 192)]
    with patch.object(smoke, "tap") as tap:
        assert not smoke.respond_to_visible_road_cue(road_observation("BROKEN TRAIL · JUMP · 20m"))
        assert not smoke.respond_to_visible_road_cue(road_observation("FRESH CLAW MARKS UNDER THE BANK"))
        tap.assert_not_called(); checks += 2
    moving = Smoke()
    earlier = road_observation("ROLLING BOULDER · JUMP OR BURST · 22m", 186)
    earlier["proof"]["rendered"]["at"] = 99000
    later = road_observation("ROLLING BOULDER · JUMP OR BURST · 8m", 198)
    assert moving.observed_cue_closing_speed(earlier, moving.visible_road_cue(earlier["hint"])) is None
    assert moving.observed_cue_closing_speed(later, moving.visible_road_cue(later["hint"])) == 14
    checks += 2
    observation = road_observation("BROKEN TRAIL · JUMP · 6m"); observation["phase"] = "paused"
    try:
        smoke.respond_to_visible_road_cue(observation)
    except AssertionError:
        checks += 1
    else:
        raise AssertionError("Road driver silently resumed a paused game")
    with patch.object(smoke, "tap", side_effect=AssertionError("stale input proof")):
        try:
            smoke.respond_to_visible_road_cue(road_observation("BROKEN TRAIL · JUMP · 6m"))
        except AssertionError as error:
            assert str(error) == "stale input proof"; checks += 1
        else:
            raise AssertionError("Road driver swallowed native input failure")
    jump_proof = copy.deepcopy(proof)
    jump_proof["current"]["jumpAt"] = jump_proof["rendered"]["jumpAt"] = -100
    Smoke.validate_frame(jump_proof, 100000, 100050); checks += 1
    for bad_value in (None, True, float('nan'), float('inf'), "10"):
        bad = copy.deepcopy(jump_proof)
        bad["current"]["jumpAt"] = bad["rendered"]["jumpAt"] = bad_value
        rejects(bad)
    bad = copy.deepcopy(jump_proof); bad["current"]["jumpAt"] = 10; rejects(bad)
    bad = copy.deepcopy(jump_proof); del bad["rendered"]["jumpAt"]; rejects(bad)
    before = road_observation("BROKEN TRAIL · JUMP · 6m")
    bounce = copy.deepcopy(before); bounce["hud"]["action"] = "jumping"
    assert not Smoke.confirmed_road_response(before, bounce, "JUMP"); checks += 1
    actual_jump = copy.deepcopy(bounce); actual_jump["proof"]["current"]["jumpAt"] = 20
    assert Smoke.confirmed_road_response(before, actual_jump, "JUMP"); checks += 1
    actual_jump["run_id"] = "different-run"
    assert not Smoke.confirmed_road_response(before, actual_jump, "JUMP"); checks += 1
    for record in (before, bounce):
        missing = copy.deepcopy(record); del missing["proof"]["current"]["jumpAt"]
        try:
            Smoke.confirmed_road_response(missing if record is before else before,
                                          missing if record is bounce else bounce, "JUMP")
        except AssertionError:
            checks += 1
        else:
            raise AssertionError("Road jump accepted missing jump-event evidence")

    # Motion-window endpoints use strict native telemetry. The initial window
    # still validates real visible control bounds before captures; it must not
    # traverse the accessibility hierarchy after captures during live play.
    import types
    decoded = []
    def decode_test_png(stream):
        decoded.append(stream.read())
        return types.SimpleNamespace(convert=lambda _: "decoded-test-frame")
    fake_pil = types.SimpleNamespace(Image=types.SimpleNamespace(open=decode_test_png))
    previous_out = OUT
    try:
        with tempfile.TemporaryDirectory() as directory, patch.dict(sys.modules, {"PIL": fake_pil}), patch.object(time, "sleep"), patch.object(time, "monotonic", return_value=0):
            OUT = Path(directory)
            for case in ("valid", "targeted", "targeted-raw", "paused-before", "paused-after",
                         "changed-run", "missing-run", "no-progress", "stale-after"):
                smoke = Smoke()
                events = []
                decoded.clear()
                smoke.clock_calibration = {"android_ms": 100000, "host_mid_s": 0, "rtt_ms": 0}
                before = {"phase": "running", "run_id": "observed-run",
                          "proof": {"rendered": {"at": 100000}},
                          "hud": {"distance_m": 2, "lane": 0, "action": "running", "route": "main", "score": 0}}
                after = copy.deepcopy(before)
                after["hud"]["distance_m"] = 8
                if case == "paused-before": before["phase"] = "paused"
                if case == "paused-after": after["phase"] = "paused"
                if case == "changed-run": after["run_id"] = "new-run"
                if case == "missing-run": del before["run_id"]
                if case == "no-progress": after["hud"]["distance_m"] = 2
                observations = iter((before, after))
                def observe():
                    events.append("hud")
                    if case == "stale-after" and events.count("hud") == 2:
                        raise AssertionError("stale native frame")
                    smoke.last_observation = next(observations)
                    return smoke.last_observation["hud"]
                def visible_controls():
                    events.append("tree")
                    smoke.control_bounds = {"LEFT": (10, 20, 30, 40)}
                    return "<hierarchy/>", [], []
                def raw_capture(name):
                    events.append("capture:" + name)
                    return b"unit-test PNG bytes"
                with patch.object(smoke, "hud", side_effect=observe), patch.object(smoke, "tree", side_effect=visible_controls), patch.object(smoke, "capture_adb_png", side_effect=raw_capture), patch.object(smoke, "tap", side_effect=AssertionError("No input allowed in a motion window")):
                    try:
                        images = smoke.capture_running_window(case, [case + "-a", case + "-b"], [0, .1], targeted=case.startswith("targeted"), decode=case != "targeted-raw")
                    except AssertionError as error:
                        assert case not in ("valid", "targeted", "targeted-raw"), (case, error)
                        if case == "stale-after": assert str(error) == "stale native frame"
                        failed_window = smoke.report["motion_windows"][case]
                        assert not failed_window["phase_and_progress_passed"]
                        if case == "paused-before":
                            assert failed_window["start_endpoint"]["outcome"] == "rejected"
                        if case == "paused-after":
                            assert failed_window["end_endpoint"]["last_observation"]["phase"] == "paused"
                            assert failed_window["end_endpoint"]["outcome"] == "rejected"
                        if case == "stale-after":
                            assert failed_window["end_endpoint"]["last_observation"] is None
                            assert failed_window["end_endpoint"]["outcome"] == "hud-read-failed"
                    else:
                        assert case in ("valid", "targeted", "targeted-raw"), case
                        if case == "targeted-raw":
                            assert images == [b"unit-test PNG bytes"] * 2 and not decoded
                        else:
                            assert images == ["decoded-test-frame", "decoded-test-frame"] and len(decoded) == 2
                        assert smoke.report["motion_windows"][case]["distance_delta_m"] == 6
                        assert (OUT / (case + "-after.json")).exists()
                    if "capture:" + case + "-a" in events:
                        assert "tree" not in events[events.index("capture:" + case + "-a"):]
                    assert not (OUT / (case + "-after.xml")).exists()
                    if case == "valid":
                        assert events == ["tree", "hud", "capture:valid-a", "capture:valid-b", "hud"]
                        assert smoke.control_bounds == {"LEFT": (10, 20, 30, 40)}
                    if case.startswith("targeted"): assert "tree" not in events
                    checks += 1
    finally:
        OUT = previous_out


    # Exact production handoff: no reference pixel work before a confirmed
    # pause, no successful scope on loss/invalid reference/blank image.
    for case in ("valid", "unverified", "wrong-route", "outside", "lost", "blank"):
        smoke = Smoke()
        events = []
        before = {"phase": "running", "run_id": "same-run", "hud": {"route": "deep", "distance_m": 353}}
        after = copy.deepcopy(before)
        after["hud"]["distance_m"] = 360
        window = {"before": before, "after": after, "phase_and_progress_passed": True}
        if case == "unverified": window["phase_and_progress_passed"] = False
        if case == "wrong-route": after["hud"]["route"] = "ridge"
        if case == "outside": after["hud"]["distance_m"] = 381
        def prepare(run_id):
            assert run_id == "same-run"
            events.append("live-checkpoint")
            if case == "lost": raise AssertionError("run lost")
        def pause(label):
            assert label == "Pause expedition"
            events.append("pause-input")
        def paused(name):
            assert name == "13-deep-reference-paused"
            events.append("paused-proof")
            return {"distance_m": 365}
        def decode(stream):
            assert events == ["live-checkpoint", "pause-input", "paused-proof"]
            assert stream.read() == b"reference PNG"
            events.append("decode")
            return types.SimpleNamespace(convert=lambda _: "reference")
        def review(name, image):
            assert name == "12-deep-reference-353m" and image == "reference"
            events.append("pixel-review")
            if case == "blank": raise AssertionError("blank reference")
        fake = types.SimpleNamespace(Image=types.SimpleNamespace(open=decode))
        with patch.dict(sys.modules, {"PIL": fake}), patch.object(smoke, "prepare_lifecycle_checkpoint", side_effect=prepare), patch.object(smoke, "tap", side_effect=pause), patch.object(smoke, "paused_state", side_effect=paused), patch.object(smoke, "rendered", side_effect=review), patch.object(smoke, "mark", side_effect=lambda *a, **kw: events.append("accepted")):
            try:
                result = smoke.complete_deep_reference([b"reference PNG"], window)
            except AssertionError:
                assert case != "valid"
                assert "accepted" not in events
                if case in ("unverified", "wrong-route", "outside"): assert not events
                if case == "lost": assert events == ["live-checkpoint"]
                if case == "blank": assert events[-1] == "pixel-review"
            else:
                assert case == "valid"
                assert result == {"distance_m": 365}
                assert events == ["live-checkpoint", "pause-input", "paused-proof", "decode", "pixel-review", "accepted"]
            checks += 1

    # A fresh, progressed same-run proof can still predate the last capture.
    # Never accept it merely because it is younger than the freshness limit.
    for case in ("old-endpoint", "delayed-paused", "delayed-running", "clock-uncertainty", "late-fresh"):
        smoke = Smoke()
        smoke.clock_calibration = {"android_ms": 100000, "host_mid_s": 10, "rtt_ms": 10}
        endpoint = {"phase": "running", "run_id": "same-run",
                    "hud": {"distance_m": 8, "lane": 0, "action": "running", "route": "main", "score": 0},
                    "proof": {"rendered": {"at": 100000}}}
        later = copy.deepcopy(endpoint)
        later["proof"]["rendered"]["at"] = 100200
        if case == "delayed-paused": later["phase"] = "paused"
        if case == "clock-uncertainty": endpoint["proof"]["rendered"]["at"] = 100102
        if case == "late-fresh": endpoint["proof"]["rendered"]["at"] = 100200
        sequence = iter((endpoint, later))
        def endpoint_hud():
            smoke.last_observation = next(sequence)
            return smoke.last_observation["hud"]
        # Host boundary 10.1 maps conservatively to Android time 100105.
        clock = (10, 12.1) if case in ("old-endpoint", "clock-uncertainty", "late-fresh") else (10, 10.1, 10.2)
        with patch.object(smoke, "hud", side_effect=endpoint_hud), patch.object(time, "monotonic", side_effect=clock), patch.object(time, "sleep"):
            try:
                observed = smoke.motion_window_observation(10.1, "test endpoint", expected_run_id="same-run")
            except AssertionError as error:
                assert case != "delayed-running", error
                assert "running phase" in str(error) if case == "delayed-paused" else "within 2 seconds" in str(error)
            else:
                assert case == "delayed-running", case
                assert observed["proof"]["rendered"]["at"] == 100200
            checks += 1

    # Keep command receipts separate from accepted gameplay proof.
    receipt = {"receivedAt": 100000, "runId": "run-a", "veto": None, "takeoff": False,
               "before": {"jumpAt": -100}, "after": {"jumpAt": -100}}
    def log(payload, pid="123", tag="MadgerOfflineGame", level="I", prefix="INFO: "):
        return f"11-02 05:00:00.001 {pid} 456 {level} {tag}: {prefix}MADGER_OFFLINE_JUMP_COMMAND " + json.dumps(payload)
    lines = [log(receipt), log(receipt, pid="999"), log(receipt, tag="ReactNativeJS"),
             log(receipt, level="W"), log(receipt, prefix="unrelated INFO: "), log(receipt)[:-1],
             log([]), log({**receipt, "receivedAt": True}), log({**receipt, "receivedAt": float('nan')}),
             log({**receipt, "takeoff": 1}), log({**receipt, "runId": ""}),
             log({**receipt, "after": None}), log({k: v for k, v in receipt.items() if k != "veto"}),
             log({**receipt, "veto": "no-frame"}, pid="456")]
    assert jump_command_diagnostics(lines, {"123", "456"}) == [
        {"pid": "123", "line": 1, "receipt": receipt},
        {"pid": "456", "line": len(lines), "receipt": {**receipt, "veto": "no-frame"}}]
    assert jump_command_diagnostics(lines, set()) == []
    assert jump_command_diagnostics([], {"123"}) == []
    checks += 3

    # Exact Build67 Lavapipe logcat receipt (CI 52803045458, artifact
    # 18263869231): command took off, but following frame reset jumpAt.
    # A diagnostic receipt alone still cannot pass the rendered-response gate.
    actual = '12-30 17:53:04.002  2905  2905 I MadgerOfflineGame: LOG: MADGER_OFFLINE_JUMP_COMMAND {"receivedAt":1798653183859,"runId":"expedition-1798653144108-2944935786","veto":null,"takeoff":true,"before":{"mode":"running","time":36.424999999998576,"distance":379.2787588689179,"lane":0,"y":0,"vy":0,"groundHeight":0,"slide":0,"jumpAt":-100,"jumpBuffer":0},"after":{"mode":"running","time":36.424999999998576,"distance":379.2787588689179,"lane":0,"y":0.025,"vy":8.7,"groundHeight":0,"slide":0,"jumpAt":36.424999999998576,"jumpBuffer":0}}'
    expected = json.loads(actual.split("MADGER_OFFLINE_JUMP_COMMAND ", 1)[1])
    assert jump_command_diagnostics([actual], {"2905"}) == [
        {"pid": "2905", "line": 1, "receipt": expected}]
    assert jump_command_diagnostics([actual], {"123"}) == []
    assert jump_command_diagnostics([
        actual.replace("LOG: ", "unrelated LOG: ", 1),
        actual.replace(" I MadgerOfflineGame", " W MadgerOfflineGame"),
        actual.replace(" I MadgerOfflineGame", " I ReactNativeJS"),
        actual[:-1]], {"2905"}) == []
    checks += 3

    print(f"{checks} post-draw observer contract tests passed (not native acceptance)")
    return 0


def main(smoke_type=Smoke):
    OUT.mkdir(parents=True, exist_ok=True)
    smoke = smoke_type()
    try:
        smoke.run()
    except Exception as error:
        smoke.report["errors"].append(f"{type(error).__name__}: {error}")
        (OUT / "failure.txt").write_text(traceback.format_exc(), encoding="utf-8")
        if smoke.device:
            try:
                smoke.capture("failure")
            except Exception:
                pass
    finally:
        smoke.finish()
    return 0 if smoke.report["status"] == "passed" else 1


if __name__ == "__main__":
    sys.exit(self_test_frame_observer() if "--self-test-frame-observer" in sys.argv else main())
