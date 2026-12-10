#!/usr/bin/env python3
"""Supplemental Android settlement/quest/transit acceptance through real input.

Uses the installed APK and the original Expedition driver's current-process,
fresh post-draw observations. This is a separate acceptance scope: it does not
claim the full Expedition/Deep or Classic-game suites. Use a dedicated emulator
with the same MADGER_ANDROID_* variables as android-expedition-smoke.py.
"""

from __future__ import annotations

import importlib.util
import math
import os
from pathlib import Path
import sys
import time


spec = importlib.util.spec_from_file_location(
    "madger_android_expedition", Path(__file__).with_name("android-expedition-smoke.py"))
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
native.OUT = Path(os.environ.get("MADGER_ANDROID_EVIDENCE_DIR", str(
    native.ROOT / "expedition-evidence" / "android-openways" / native.STAMP)))

SCOPE = "openways-settlement-transit"
REQUIRED_CHECKS = frozenset({
    "atlas_gate_lock", "market_request", "terrace_pickup", "cold_bundle_restore",
    "terrace_reward_once", "cold_completion_restore", "main_supply_complete",
    "physical_gate_departure", "transit_cold_restore", "transit_resume",
})


class OpenWaysSmoke(native.Smoke):
    def __init__(self):
        super().__init__()
        self.report.update(scope=SCOPE, checks=[], excluded_scope=[
            "Full Expedition route, Deep reference and Classic-game suites",
            "Arrival at Latchford, physical-phone acceptance and sustained-session acceptance",
        ])

    @staticmethod
    def validate_hub_frame(proof, android_now_high, expected_session=None):
        state = native.Smoke.validate_hub_frame(proof, android_now_high, expected_session)
        errand = state.get("terraceErrand")
        if type(errand) is not int or errand not in range(4):
            raise AssertionError("Supplemental hub proof lacks a valid terrace errand stage")
        if proof["rendered"].get("terraceErrand") != errand:
            raise AssertionError("Terrace errand differs from the actually rendered hub frame")
        return state

    def validate_scope(self, authored):
        # Common finish() still requires app-scoped authored PBR draws, live
        # logcat and absence of native/JS crashes. No Deep result is fabricated.
        missing = REQUIRED_CHECKS - set(self.report["checks"])
        if self.report["scope"] != SCOPE or missing:
            self.report["errors"].append("Incomplete Open Ways acceptance scope: " + ", ".join(sorted(missing)))

    def checked(self, key, message, **evidence):
        if key not in REQUIRED_CHECKS:
            raise AssertionError("Unknown Open Ways acceptance check: " + key)
        self.report["checks"].append(key)
        self.mark(message, **evidence)

    def enter_hub(self, image_name):
        self.tap("Enter the 3D Burrow", timeout=90)
        self.wait_label("360 degree movement joystick", timeout=90)
        frame = self.wait_hub_frame(lambda state: state["renderedFrames"] >= 2,
                                    "visible settlement", timeout=90)
        return self.capture_visible_hub(image_name, frame["sessionId"])

    def walk_all(self, targets, session):
        state = None
        for target in targets:
            state = self.walk_hub(target, session)
        return state

    def interact(self, name, stage, errand, message, session):
        before = self.wait_hub_frame(lambda state: True, "interaction start", expected_session=session)
        self.tap("Interact with " + name)
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            _, _, labels = self.tree()
            if any(label.startswith(message) for label in labels):
                calibration = self.clock_calibration
                not_before = (calibration["android_ms"]
                    + (time.monotonic() - calibration["host_mid_s"]) * 1000
                    + calibration["rtt_ms"] / 2)
                # A repeated interaction can keep the same quest stage. Require
                # its visible reply, then a draw after that UI observation.
                return self.wait_hub_frame(
                    lambda state: state["stage"] == stage and state["terraceErrand"] == errand
                    and state["renderedFrames"] > before["renderedFrames"]
                    and self.last_hub_observation["proof"]["rendered"]["at"] > not_before,
                    message, max(.01, deadline - time.monotonic()), session)
            time.sleep(.12)
        raise AssertionError("Interaction lacks visible dialogue: " + message)

    def leave_hub(self, coins):
        self.tap("LEAVE HUB")
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        self.wait_label("COINS " + str(coins), timeout=15)

    def cold_hub(self, before, coins, image_name):
        self.leave_hub(coins)
        previous_pids = set(self.current_pids)
        self.launch(cold=True)
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        self.wait_label("COINS " + str(coins), timeout=15)
        if not self.current_pids or self.current_pids.intersection(previous_pids):
            raise AssertionError("Cold settlement recovery did not start a new app process")
        restored = self.enter_hub(image_name)
        if restored["sessionId"] == before["sessionId"]:
            raise AssertionError("Cold settlement recovery reused the old scene session")
        if (restored["stage"] != before["stage"] or restored["terraceErrand"] != before["terraceErrand"]
                or math.dist(restored["position"], before["position"]) > .35):
            raise AssertionError("Cold recovery changed quest state or settlement position")
        self.report.setdefault("settlement_recoveries", []).append({
            "before": before, "after": restored, "coins": coins,
            "previous_pids": sorted(previous_pids), "current_pids": sorted(self.current_pids)})
        return restored

    def scroll_to_label(self, label, direction="down", max_scrolls=12):
        """Physically scroll the observed native viewport; never DOM activation."""
        if direction not in ("down", "up"):
            raise ValueError("Unsupported scroll direction")
        width, height = self.timed("window-size", self.device.window_size)
        for attempt in range(max_scrolls + 1):
            _, nodes, labels = self.tree()
            if self.dismiss_quickstep_anr(nodes):
                continue
            if self.timed("map-foreground", self.device.app_current).get("package") != native.PACKAGE:
                raise AssertionError("Map scrolling requires the game in the foreground")
            found = self.label_node(nodes, label, enabled=False)
            if found and found[1].get("visible-to-user") != "false":
                x1, y1, x2, y2 = found[0]
                if 0 <= x1 < x2 <= width and 0 <= y1 < y2 <= height:
                    return found
            if attempt == max_scrolls:
                break
            containers = [(self.bounds(node), node) for node in nodes
                          if node.get("scrollable") == "true" and node.get("visible-to-user") != "false"]
            containers = [(bounds, node) for bounds, node in containers if bounds
                          and min(bounds[3], height) - max(bounds[1], 0) > 120
                          and min(bounds[2], width) - max(bounds[0], 0) > 120]
            if not containers:
                raise AssertionError("No observed native scroll container for map label: " + label)
            bounds, node = max(containers, key=lambda item:
                               (item[0][2] - item[0][0]) * (item[0][3] - item[0][1]))
            left, top, right, bottom = max(0, bounds[0]), max(0, bounds[1]), min(width, bounds[2]), min(height, bounds[3])
            x = round((left + right) / 2)
            upper, lower = round(top + (bottom - top) * .22), round(top + (bottom - top) * .82)
            start, end = (lower, upper) if direction == "down" else (upper, lower)
            self.report.setdefault("map_scrolls", []).append({
                "target": label, "direction": direction, "bounds": list(bounds),
                "class": node.get("class"), "from": [x, start], "to": [x, end],
                "visible_labels": [value for value in labels if value][:50]})
            self.timed("map-swipe:" + direction,
                       lambda: self.device.swipe(x, start, x, end, duration=.3))
            time.sleep(.2)
        raise AssertionError("Visible map label not reached by physical scrolling: " + label)

    def run(self):
        from PIL import ImageChops, ImageStat
        self.prepare()
        self.wait_label("COINS 0")
        self.tap("Explore the world map")
        self.wait_label("Choose your next journey.")
        _, locked = self.scroll_to_label("Travel to Latchford")
        if locked.get("enabled") != "false":
            raise AssertionError("Lobby atlas allowed travel without physical East Gate interaction")
        self.capture("openways-01-atlas-locked")
        self.scroll_to_label("Close world map", direction="up")
        self.tap("Close world map")
        self.wait_label(native.ENTRY, timeout=90, clickable=True)
        self.checked("atlas_gate_lock", "Lobby atlas preserves the physical East Gate departure requirement")

        frame = self.enter_hub("openways-02-hub")
        if (frame["stage"] != 0 or frame["terraceErrand"] != 0
                or math.dist(frame["position"], [0, -9, 0]) >= .5):
            raise AssertionError("Open Ways acceptance requires a fresh dedicated test profile")
        session = frame["sessionId"]
        self.walk_all([[10, -9], [10, 0]], session)
        self.interact("Sunwell Market", 1, 0, "SUPPLY RUN: Take the repair requisition", session)
        self.checked("market_request", "Real joystick movement accepts the main market supply quest")
        self.tap("SPRINT")
        self.wait_label("WALK", clickable=True)
        self.walk_all([[10, -9], [0, -9], [-5, -58], [-86, -56]], session)
        self.interact("Care House", 1, 1, "TERRACE PROVISIONS:", session)
        self.capture_visible_hub("openways-03-care-request", session)
        self.walk_all([[-5, -58], [0, -9], [-10, -9], [-10, 10], [0, 10],
                       [0, 55], [0, 62], [0, 80], [0, 105], [0, 135]], session)
        carrying = self.interact("Garden Terraces", 1, 2, "BUNDLE COLLECTED.", session)
        if abs(carrying["position"][2] - 12) >= .4:
            raise AssertionError("Garden pickup did not occur on the 12 m public terrace")
        self.capture_visible_hub("openways-04-terrace-bundle", session)
        self.checked("terrace_pickup", "North footbridge and elevated public paths lead to the actual terrace bundle")
        frame = self.cold_hub(carrying, 0, "openways-05-cold-bundle")
        self.checked("cold_bundle_restore", "Carried bundle and terrace position survive a new app process and scene")
        session = frame["sessionId"]
        self.tap("SPRINT")
        self.walk_all([[0, 105], [0, 80], [0, 62], [0, 55], [0, 10], [-10, 10],
                       [-10, -9], [0, -9], [-5, -58], [-86, -56]], session)
        self.interact("Care House", 1, 3, "TERRACE PROVISIONS COMPLETE.", session)
        self.capture_visible_hub("openways-06-delivered", session)
        time.sleep(.5)
        completed = self.interact("Care House", 1, 3, "Your terrace delivery is recorded.", session)
        frame = self.cold_hub(completed, 12, "openways-07-cold-completion")
        self.checked("terrace_reward_once", "Repeated delivery interaction retains exactly 12 earned coins")
        self.checked("cold_completion_restore", "Completed optional quest and earned reward survive cold recovery")

        session = frame["sessionId"]
        self.tap("SPRINT")
        self.walk_all([[-5, -58], [0, -9], [-10, -9], [-10, 0], [-39, 0], [-120, 0], [-163, 18]], session)
        self.interact("Gorilla White’s Workshop", 2, 3, "Repair supplies checked", session)
        self.walk_all([[-120, 0], [-10, 0], [-10, -9], [10, -9], [10, 0], [45, 0], [62, 28]], session)
        self.interact("Records House", 3, 3, "SUPPLY RUN COMPLETE. Earned 18 gameplay coins", session)
        self.capture_visible_hub("openways-08-main-delivery", session)
        self.leave_hub(30)
        frame = self.enter_hub("openways-09-both-quests")
        if frame["stage"] != 3 or frame["terraceErrand"] != 3:
            raise AssertionError("Quest progress changed after the combined 30-coin reward")
        self.checked("main_supply_complete", "Market, workshop and Records House quest retains its independent 18-coin reward")
        session = frame["sessionId"]
        self.tap("SPRINT")
        gate = self.walk_all([[45, 0], [132, 0], [164, 0], [176, 0], [225, 0], [270, 0], [288, 0]], session)
        if gate["station"] != "gate":
            raise AssertionError("Departure was not reached through the actual East Gate approach")
        self.tap("Interact with East Gate")
        self.wait_label("Choose your next journey.", timeout=90)
        self.scroll_to_label("Travel to Latchford")
        self.wait_label("Travel to Latchford", timeout=90, clickable=True)
        self.capture("openways-10-gate-departure")
        self.tap("Travel to Latchford")
        self.wait_label("The Burrow → Latchford", timeout=30)
        initial = self.wait_hud(lambda state: self.last_observation["phase"] == "running"
                                and state["distance_m"] >= 2, "running Latchford transit", timeout=15)
        images = self.capture_running_window("openways-transit", ["openways-11-transit-a", "openways-12-transit-b"], [0, .4])
        for name, image in zip(("openways-11-transit-a", "openways-12-transit-b"), images):
            self.rendered(name, image)
        motion = sum(ImageStat.Stat(ImageChops.difference(self.game_crop(images[0]), self.game_crop(images[1]))).mean) / 3
        if motion < .8:
            raise AssertionError("Transit field did not visibly animate: " + str(motion))
        self.checked("physical_gate_departure", "Physical East Gate map starts the visible Latchford transit board",
                     gate=gate, initial=initial, motion_mean_difference=motion)
        self.tap("Pause expedition")
        paused = self.paused_state("openways-13-transit-paused")
        self.hud()
        run_id = self.last_observation["run_id"]
        previous_pids = set(self.current_pids)
        self.launch(cold=True)
        restored = self.paused_state("openways-14-cold-transit", cold_startup=True)
        self.wait_label("The Burrow → Latchford")
        self.hud()
        if (paused != restored or self.last_observation["run_id"] != run_id
                or not self.current_pids or self.current_pids.intersection(previous_pids)):
            raise AssertionError("Cold transit recovery changed checkpoint, journey identity or app process")
        self.checked("transit_cold_restore", "A new app process restores the same paused Latchford journey",
                     paused=paused, restored=restored, run_id=run_id,
                     previous_pids=sorted(previous_pids), current_pids=sorted(self.current_pids))
        self.tap("Resume expedition")
        self.wait_hud(lambda state: state["distance_m"] > restored["distance_m"]
                      and self.last_observation["phase"] == "running", "progress after cold transit recovery")
        if self.last_observation["run_id"] != run_id:
            raise AssertionError("Transit resume changed the checkpoint run identity")
        self.rendered("openways-15-resumed-transit", self.capture("openways-15-resumed-transit", require_running=True))
        self.tap("Pause expedition")
        self.paused_state("openways-16-final-paused")
        self.checked("transit_resume", "Recovered transit resumes with actual motion and remains safely paused at test end")


if __name__ == "__main__":
    sys.exit(native.main(OpenWaysSmoke))
