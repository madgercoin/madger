#!/usr/bin/env python3
"""One diagnostic of real Android helm acquisition; no voyage acceptance claim."""
from __future__ import annotations

import copy
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timezone

spec = importlib.util.spec_from_file_location("helm_diagnostic_retained", Path(__file__).with_name("android-retained-way03-smoke.py"))
retained = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retained)
qa, native = retained.qa, retained.native
require, sha, read = retained.require, retained.sha, retained.read
SCOPE = "river-helm-input-diagnostic-only"
SETUP_SECONDS, DIAGNOSTIC_SECONDS = 120, 90
KNOWN_FIELDS = tuple(key for key in qa.RIVER_SAVED if key != "tick")
OLD_BOUNDS = [8, 768, 472, 870]
OLD_ENDPOINT = [240, 769]
CHECKS = {"observed_same_run", "edge_hold_captured", "neutral_release", "centre_capture_power",
          "paused_checkpoint", "direct_cold_checkpoint"}


def verify_inventory(items, root):
    require(items and len({item["path"] for item in items}) == len(items), "Missing/duplicate diagnostic history inventory")
    for item in items:
        path = Path(item["path"])
        require(path.is_relative_to(root) and path.is_file() and not path.is_symlink()
                and path.stat().st_size == item["bytes"] and sha(path) == item["sha256"],
                "Prior failed continuation evidence changed: " + str(path))


def load_diagnostic_history(config):
    require(sha(config["diagnosticAudit"]) == config["diagnosticAuditSha256"], "Fresh stopped-data audit changed")
    audit = read(config["diagnosticAudit"])
    root = Path(config["previousContinuationRoot"])
    verify_inventory(audit["priorContinuationEvidenceInventory"], root)
    previous = read(root / "native/continuation/report.json")
    aggregate = read(root / "native/controller-report.json")
    lifecycle = read(root / "emulator-lifecycle/lifecycle-report.json")
    require(previous["scope"] == retained.SCOPE and previous["status"] == aggregate["status"] == lifecycle["status"] == "failed"
            and previous["crash_lines"] == [] and previous["source_revision"] == retained.SOURCE
            and previous["apk_sha256"] == config["apkSha256"] == retained.APK_SHA
            and previous["qa_revision"] == "826d1987fd33e69a105316e43413fb19d3cd6f07",
            "Previous control failure/source identity changed")
    extra = previous["river_millmere"]
    require(extra["river"]["checks"] == ["earned_departure"] and extra["river"]["new_departures"] == 0
            and extra["status"] == extra["river"]["status"] == "failed" and extra["millmere"]["status"] == "pending"
            and len(extra["inputs"]) == 2 and extra["inputs"][0]["label"] == "Resume voyage"
            and extra["inputs"][1]["kind"] == "touch:down" and extra["inputs"][1]["point"] == OLD_ENDPOINT
            and any("actual held native throttle" in value for value in previous["errors"]),
            "Previous failure no longer describes the observed edge-down throttle mismatch")
    require(lifecycle["cleanup"]["complete"] and lifecycle["cleanup"]["errors"] == []
            and lifecycle["finalIntegrityErrors"] == [], "Previous owned runtime was not cleanly stopped")
    require(config["previousConfigurationSha256"] == "ae8c444f6bc097f4c03e720ac0e88ae3c8c7609393c4815ac89e6b14ddfeafb0"
            and sha(root / "native-configuration.json") == config["previousConfigurationSha256"],
            "Previous failed selection changed")
    return audit, previous


def require_observed_start(state, observation, expected, old_pids, old_sessions, current_pids, boundary):
    require(qa.validate_river(observation["proof"], observation["android_now_high"]) == state,
            "Observed startup is not its actual completed draw")
    require(set(expected) == set(qa.RIVER_SAVED) and all(state[key] == expected[key] for key in KNOWN_FIELDS),
            "Saved run or known zero-progress physics/cargo differs")
    require(current_pids and not set(current_pids).intersection(old_pids) and observation["pid"] in current_pids
            and state["sessionId"] not in old_sessions and state["input"] == [0, 0]
            and observation["proof"]["rendered"]["at"] > boundary and observation["proof"]["observedAt"] > boundary,
            "Startup lacks a new PID/renderer and fresh released paused state")
    # tick is observed here. Neither the old departure tick nor last logged tick
    # is asserted to have been the final persisted value at emulator shutdown.


def require_held_bracket(before, after, expected_input, boundary):
    left = qa.validate_river(before["proof"], before["android_now_high"])
    right = qa.validate_river(after["proof"], after["android_now_high"])
    require(before["pid"] == after["pid"] and left["sessionId"] == right["sessionId"]
            and left["runId"] == right["runId"] and left["mode"] == right["mode"] == "running"
            and left["input"] == right["input"] == expected_input
            and right["tick"] >= left["tick"] and right["renderedFrames"] > left["renderedFrames"]
            and before["proof"]["rendered"]["at"] < after["proof"]["rendered"]["at"]
            and after["proof"]["rendered"]["at"] > boundary,
            "Held image bracket lost its actual PID/session/input or advancing completed draw")


def visible_helm_xml(xml, enabled):
    nodes = [node.attrib for node in ET.fromstring(xml).iter("node")]
    matches = [(native.Smoke.bounds(node), node) for node in nodes
               if "Proportional river helm" in (node.get("text"), node.get("content-desc"))
               and native.Smoke.bounds(node)]
    require(len(matches) == 1, "Held XML lacks one unambiguous real labelled helm")
    bounds, node = matches[0]
    require(list(bounds) == OLD_BOUNDS and node.get("package") == native.PACKAGE
            and node.get("visible-to-user") != "false" and (node.get("enabled") != "false") == enabled,
            "Actual helm XML bounds/visibility/eligibility changed")
    return {"bounds": list(bounds), "attributes": copy.deepcopy(node)}


class Diagnostic(qa.Continuation):
    def __init__(self, host):
        self.host = host
        self.started = host.started
        self.deadline = host.started + SETUP_SECONDS
        self.phase, self.kind = "setup", "river"
        self.last, self.run_id = {}, None
        self.pointer_held = False
        self.report = {"scope": SCOPE, "status": "running", "checks": [], "inputs": [], "samples": [],
            "validation_candidates": [], "entry_readiness": [], "frames": {}, "ui_captures": {},
            "held_captures": {}, "attempts": 1, "new_departures": 0,
            "limits": {"setup_s": SETUP_SECONDS, "diagnostic_s": DIAGNOSTIC_SECONDS, "power_gate_s": 2,
                       "local_control_s": 20, "draw_freshness_ms": 2000},
            "interpretation": "Diagnostic only. No river completion, Millmere entry or whole-chain acceptance is claimed."}
        host.report["helm_diagnostic"] = self.report

    def remaining(self, maximum=None, deadline=None, operation="local operation"):
        now = time.monotonic()
        require(now < self.deadline, self.phase + " exceeded its separate diagnostic allowance")
        require(deadline is None or now < deadline, self.phase + " local deadline expired: " + operation)
        left = min(self.deadline, self.deadline if deadline is None else deadline) - now
        return left if maximum is None else min(maximum, left)

    def check(self, name, **evidence):
        require(name in CHECKS and name not in self.report["checks"], "Unknown/duplicate diagnostic gate")
        self.remaining()
        self.report["checks"].append(name)
        self.host.mark("river helm diagnostic: " + name, **evidence)

    def observe_start(self):
        history = self.host.audit["riverFailureBoundary"]
        old = self.host.previous["river_millmere"]["retained_restore"]
        old_pids = set(self.host.previous["application_pids"]) | {history["initialReceiptPid"]}
        old_sessions = {old["after"]["sessionId"], history["originalSessionId"]}
        require(self.report["inputs"] == [], "Initial observed save must precede all diagnostic input")
        state = self.wait(lambda value: value["mode"] == "paused", "actual retained paused river",
                          timeout=20, initial=True)
        observed = copy.deepcopy(self.last["river"])
        require_observed_start(state, observed, history["expectedSavedFields"], old_pids, old_sessions,
                               self.host.current_pids, self.host.restore_boundary_android)
        self.run_id = state["runId"]
        self.report["initial_restore"] = {"state": copy.deepcopy(state), "observation": observed,
            "old_pids": sorted(old_pids), "old_sessions": sorted(old_sessions),
            "current_pids": sorted(self.host.current_pids), "launch_boundary_android": self.host.restore_boundary_android,
            "compared_saved_fields": list(KNOWN_FIELDS), "input_count": 0, "observed_persisted_tick": state["tick"],
            "tick_semantics": "Freshly observed persisted tick; no equality claim to prior tick0 or final log tick322"}
        self.check("observed_same_run", state=state)
        return state

    def fresh_after(self, boundary, session, predicate=lambda state: True, description="fresh held input", timeout=2):
        return self.wait(lambda state: self.last["river"]["proof"]["rendered"]["at"] > boundary and predicate(state),
                         description, timeout=timeout, session=session)

    def held_capture(self, name, state, expected_input):
        self.remaining()
        before = copy.deepcopy(self.last["river"])
        require(state == before["proof"]["current"] and state["mode"] == "running"
                and state["input"] == expected_input, "Held capture did not start with the actual held input")
        image = self.host.capture(name)
        require(image.size == (480, 960), "Held PNG viewport changed")
        self.remaining()
        xml = (native.OUT / (name + ".xml")).read_text(encoding="utf-8")
        ui = visible_helm_xml(xml, True)
        self.host.rendered(name, image)
        boundary = self.host.android_upper()
        after = self.fresh_after(boundary, state["sessionId"],
            lambda value: value["mode"] == "running" and value["input"] == expected_input,
            "same held input after PNG/XML", timeout=2)
        record = {"before": before, "after": copy.deepcopy(self.last["river"]), "expected_input": list(expected_input),
            "post_capture_android_boundary": boundary, "helm": ui, "viewport": [480, 960],
            "png_sha256": sha(native.OUT / (name + ".png")), "xml_sha256": sha(native.OUT / (name + ".xml")),
            "witness": "Original held PNG shows independently derived stick knob; button colour is not a target proof",
            "physics_semantics": "Tick and pose may advance while held; PID/session/run and held input stay bound"}
        require_held_bracket(record["before"], record["after"], expected_input, boundary)
        self.report["held_captures"][name] = record
        return after

    def release(self, centre, session):
        self.remaining()
        self.host.timed("river-touch:up", lambda: self.host.device.touch.up(*centre))
        # A successful UP dispatch ends the held interval even if observation
        # subsequently fails. Do not label an image after release as held.
        self.pointer_held = False
        self.report["inputs"].append({"kind": "touch:up", "point": list(centre),
            "scope": self.kind, "elapsed_s": time.monotonic() - self.started})
        self.remaining()
        boundary = self.host.android_upper()
        return self.fresh_after(boundary, session, lambda state: state["input"] == [0, 0],
                                "released native input", timeout=2)

    def fail_held_capture(self, name, session):
        """Preserve useful held evidence without replacing the original gate error."""
        try:
            self.remaining()
            state = self.read(session)
            if state is not None and state["mode"] == "running":
                self.held_capture(name, state, state["input"])
        except BaseException as error:
            self.report.setdefault("secondary_capture_errors", []).append(type(error).__name__ + ": " + str(error))
            try:
                self.remaining()
                raw_name = name + "-unvalidated"
                self.host.capture(raw_name)
                self.remaining()
                self.report["unvalidated_held_failure_image"] = {"name": raw_name,
                    "png_sha256": sha(native.OUT / (raw_name + ".png")),
                    "xml_sha256": sha(native.OUT / (raw_name + ".xml")),
                    "meaning": "Captured before release; no fresh native bracket and no pass claim"}
            except BaseException as fallback_error:
                self.report.setdefault("secondary_capture_errors", []).append(
                    "raw held fallback: " + type(fallback_error).__name__ + ": " + str(fallback_error))

    def experiment(self, initial):
        self.phase = "diagnostic"
        self.started = time.monotonic()
        self.deadline = self.started + DIAGNOSTIC_SECONDS
        self.report["diagnostic_started_s"] = self.started - self.host.started
        self.host.mark("river helm diagnostic: scope started")
        state = self.capture("diagnostic-00-restored", initial)
        state = self.resume_river(state)
        bounds = self.control("Proportional river helm")
        require(list(bounds) == OLD_BOUNDS and qa.helm_point(bounds, 0, 1) == OLD_ENDPOINT,
                "Diagnostic must use the same actual helm bounds and requested positive endpoint")
        centre, endpoint = qa.helm_point(bounds, 0, 0), qa.helm_point(bounds, 0, 1)
        self.report["geometry"] = {"helm_bounds": list(bounds), "centre": centre, "endpoint": endpoint,
            "mapping": "Unchanged original helm_point; no sign flip, scale or viewport change"}
        self.foreground()
        try:
            self.pointer_held = True
            self.touch("down", endpoint)
            boundary = self.host.android_upper()
            edge = self.fresh_after(boundary, state["sessionId"], lambda value: value["mode"] == "running")
            # Two real draws after dispatch give the held-state witness time to
            # settle, without imposing the suspected brake outcome on the data.
            at = self.last["river"]["proof"]["rendered"]["at"]
            edge = self.fresh_after(at + 80, state["sessionId"], lambda value: value["mode"] == "running")
            edge = self.held_capture("diagnostic-01-edge-held", edge, edge["input"])
            self.report["edge_result"] = {"input": copy.deepcopy(edge["input"]), "observation": copy.deepcopy(self.last["river"])}
            self.check("edge_hold_captured", input=edge["input"])
            state = self.release(centre, state["sessionId"])
            self.report["edge_released"] = copy.deepcopy(self.last["river"])
            self.check("neutral_release", state=state)
            require(self.control("Proportional river helm") == bounds, "Helm bounds moved between gestures")
            self.pointer_held = True
            self.touch("down", centre)
            centre_boundary = self.host.android_upper()
            state = self.fresh_after(centre_boundary, state["sessionId"],
                                    lambda value: value["mode"] == "running" and value["input"] == [0, 0],
                                    "neutral centre acquisition", timeout=2)
            self.report["centre_acquired"] = copy.deepcopy(self.last["river"])
            gate_started = time.monotonic()
            move_boundary = self.host.android_upper()
            self.touch("move", endpoint)
            # The entire move dispatch plus observed >0.8 receipt must fit 2s.
            power = self.wait(lambda value: value["mode"] == "running" and value["input"][1] > .8
                    and self.last["river"]["proof"]["rendered"]["at"] > move_boundary,
                "actual centre-captured native throttle >0.8", timeout=max(.001, 2 - (time.monotonic() - gate_started)),
                session=state["sessionId"])
            gate_elapsed = time.monotonic() - gate_started
            require(gate_elapsed <= 2, "Centre-captured positive throttle arrived after unchanged 2-second gate")
            self.report["power_gate"] = {"limit_s": 2, "elapsed_s": gate_elapsed, "minimum_exclusive": .8,
                "android_boundary": move_boundary, "observation": copy.deepcopy(self.last["river"])}
            power = self.held_capture("diagnostic-02-centre-move-held", power, power["input"])
            self.check("centre_capture_power", input=power["input"], gate_seconds=gate_elapsed)
            state = self.release(centre, state["sessionId"])
            self.report["centre_released"] = copy.deepcopy(self.last["river"])
        except BaseException:
            if self.pointer_held:
                self.fail_held_capture("diagnostic-held-failure", state["sessionId"])
            raise
        finally:
            if self.pointer_held:
                # Release remains unconditional even if the diagnostic clock or
                # observer fails; never perform another gameplay gesture here.
                try:
                    self.host.timed("diagnostic-cleanup-touch:up", lambda: self.host.device.touch.up(*centre))
                    self.report["cleanup_release"] = {"point": centre, "completed": True}
                except BaseException as error:
                    self.report["cleanup_release"] = {"point": centre, "completed": False, "error": str(error)}
        self.tap("Pause voyage")
        paused = self.wait(lambda value: value["mode"] == "paused" and value["input"] == [0, 0],
                           "normal user-paused actual checkpoint", session=state["sessionId"])
        paused = self.stable(paused["sessionId"], qa.RIVER_SAVED, "new actual paused checkpoint")
        paused = self.capture("diagnostic-03-paused", paused)
        self.check("paused_checkpoint", state=paused)
        old_pids = set(self.host.current_pids)
        before = copy.deepcopy(self.last["river"])
        cold_boundary = self.host.android_upper()
        self.host.launch(cold=True)
        restored = self.wait(lambda value: value["mode"] == "paused", "exact new diagnostic checkpoint after direct cold launch",
                             timeout=20, excluded=paused["sessionId"], initial=True)
        qa.require_cold(paused, restored, old_pids, self.host.current_pids, qa.RIVER_SAVED)
        require(self.last["river"]["proof"]["rendered"]["at"] > cold_boundary and restored["input"] == [0, 0],
                "New checkpoint recovery lacks a released post-cold completed draw")
        restored = self.capture("diagnostic-04-cold-checkpoint", restored)
        self.report["checkpoint"] = {"before": before, "after": copy.deepcopy(self.last["river"]),
            "previous_pids": sorted(old_pids), "current_pids": sorted(self.host.current_pids),
            "launch_boundary_android": cold_boundary, "saved_fields": list(qa.RIVER_SAVED),
            "handoff": "Normal Pause, actual stable checkpoint, direct force-stop/relaunch; no import/reset/departure"}
        self.check("direct_cold_checkpoint", state=restored)
        self.report.update(status="passed", duration_s=time.monotonic() - self.started)
        self.host.mark("river helm diagnostic: exact paused checkpoint restored")

    def run(self):
        try:
            initial = self.observe_start()
            self.experiment(initial)
        except BaseException:
            self.report["status"] = "failed"
            if self.phase == "diagnostic":
                self.report["duration_s"] = time.monotonic() - self.started
            raise


class DiagnosticSmoke(retained.RetainedSmoke):
    def __init__(self):
        super().__init__()
        self.report["scope"] = SCOPE

    def prepare(self):
        super().prepare()
        self.diagnostic_audit, self.previous = load_diagnostic_history(self.config)
        self.report.update(diagnostic_audit_sha256=self.config["diagnosticAuditSha256"],
            previous_continuation_status="failed", original_aggregate_status="failed",
            acceptance_claim="None; diagnostic only, previous acceptance/failures retained unchanged")
        self.restore_boundary_android = self.android_upper()

    def run(self):
        self.prepare()
        require(time.monotonic() < self.started + SETUP_SECONDS, "Diagnostic setup exceeded120s")
        self.launch(cold=True)
        require(self.current_pids and self.clock_calibration and self.log.poll() is None,
                "Diagnostic startup lacks a live current-PID observer")
        Diagnostic(self).run()

    def validate_scope(self, authored):
        data = self.report.get("helm_diagnostic", {})
        if (self.report["scope"] != SCOPE or data.get("scope") != SCOPE or data.get("status") != "passed"
                or set(data.get("checks", [])) != CHECKS or len(data.get("checks", [])) != len(CHECKS)
                or data.get("attempts") != 1 or data.get("new_departures") != 0
                or not qa.finite(data.get("duration_s")) or not 0 < data["duration_s"] <= DIAGNOSTIC_SECONDS
                or "river_millmere" in self.report):
            self.report["errors"].append("Incomplete separately labelled helm diagnostic; no voyage acceptance")

    def finish(self):
        """River-only diagnostic receipts; original acceptance finish remains untouched."""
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
        path = native.OUT / "logcat.txt"
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines(keepends=True) if path.exists() else []
        if not lines:
            self.report["errors"].append("Logcat capture is missing/empty; native crash and draw checks lack evidence")
        counts = {"river": 0}
        for line in lines:
            for kind, marker in (("river", qa.RIVER_MARKER),):
                if marker not in line:
                    continue
                try:
                    parsed = qa.latest_proof(line, self.pids, marker)
                    if parsed:
                        require(isinstance(parsed[1], dict) and isinstance(parsed[1].get("current"), dict),
                                "Native surface receipt/current state is not an object")
                        counts[kind] += 1
                except (AssertionError, ValueError, TypeError) as error:
                    self.report["errors"].append(f"Malformed actual {kind} log receipt: {error}")
        self.report["native_surface_log_receipts"] = counts
        if any(count <= 1 for count in counts.values()):
            self.report["errors"].append("Missing current-PID river diagnostic completed-render receipts")
        self.validate_scope([])
        # Preserve the original finish's native, ReactNativeJS, renderer and ANR checks.
        for line in lines:
            process = re.search(r"Process: " + re.escape(native.PACKAGE) + r", PID: (\d+)", line)
            if process:
                self.pids.add(process[1])
        crashes = []
        for line in lines:
            if re.search(r"\bANR in " + re.escape(native.PACKAGE) + r"(?=\s|[:(]|$)", line):
                crashes.append(line)
                continue
            parsed = re.match(r"\d\d-\d\d\s+[\d:.]+\s+(\d+)\s+\d+\s+([VDIWEF])\s+([^:]+):\s*(.*)", line)
            if not parsed or parsed[1] not in self.pids:
                continue
            level, tag, message = parsed[2], parsed[3].strip(), parsed[4]
            if ((tag == "ReactNativeJS" and level in ("E", "F"))
                    or (tag == "MadgerOfflineGame" and re.match(r"ERROR:|.*MADGER_RENDER_FRAME_ERROR", message))
                    or re.search(r"FATAL EXCEPTION|Fatal signal|JavascriptException|Unhandled JS Exception", message, re.I)):
                crashes.append(line)
        self.report["application_pids"] = sorted(self.pids)
        self.report["performance_lines"] = [line for line in lines if re.search(
            r"EGL_emulation.*app_time_stats|Choreographer.*Skipped|EXGL.*EGL error|EGL_BAD_MATCH|MADGER_EXPEDITION_FRAME_STALL", line)][-160:]
        if not self.pids:
            self.report["errors"].append("No application PID was observed for scoped native/JavaScript crash checks")
        self.report["crash_lines"] = crashes[:100]
        if crashes:
            self.report["errors"].append("Native/JavaScript error or app ANR lines detected in logcat")
        self.report["status"] = "failed" if self.report["errors"] else "passed"
        self.report["duration_s"] = round(time.monotonic() - self.started, 3)
        self.report["completed_utc"] = datetime.now(timezone.utc).isoformat()
        (native.OUT / "report.json").write_text(json.dumps(self.report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps({"status": self.report["status"], "report": str(native.OUT / "report.json"),
                          "scope": SCOPE, "errors": self.report["errors"]}), flush=True)


if __name__ == "__main__":
    sys.exit(native.main(DiagnosticSmoke))
