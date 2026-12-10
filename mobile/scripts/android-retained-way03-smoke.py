#!/usr/bin/env python3
"""Continue the actual earned pending river save; never represent a fresh whole-chain pass.

The original failed aggregate and its accepted prefix remain immutable historical
evidence. This host never installs, resets, imports or reads a private profile.
"""
from __future__ import annotations

import copy
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from datetime import datetime, timezone

import importlib.util

spec = importlib.util.spec_from_file_location("retained_way03_shared", Path(__file__).with_name("android-way03-millmere-smoke.py"))
qa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qa)
native = qa.native
SOURCE = "e9c880b309a0dee8600614a7154e53618c360597"
APK_SHA = "be75b50a7e03c64691c9aa225cd89dcc241402c183055b905610cc02b5c9a76b"
AUDIT_SHA = "a61a4d543f3b69f2081b2e698e015c7553653231c51b3ff80c28b185c7b0bc5b"
SCOPE = "retained-earned-way03-millmere-continuation"
EXTRA_SCOPE = "retained-earned-way03-millmere"
ORIGINAL_ERROR = "AssertionError: river exceeded its separate 300-second allowance"


def require(ok, message):
    if not ok:
        raise AssertionError(message)


def sha(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def semantic(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


def validate_historical_boundary(prior, audit):
    """Reject an altered failed attempt without rewriting its status/errors."""
    boundary = audit["riverFailureBoundary"]
    extra, kitchen = prior["river_millmere"], prior["reedbank_kitchen"]
    require(prior["status"] == "failed" and prior["errors"] == boundary["originalErrors"]
            == [ORIGINAL_ERROR, "Incomplete same-APK earned WAY03/Millmere native acceptance"]
            and prior["crash_lines"] == [], "Original failed native result changed or has another failure")
    require(prior["scope"] == qa.world.SCOPE and set(prior["checks"]) == qa.world.REQUIRED_CHECKS
            and set(prior["way02"]["checks"]) == qa.world.WAY02_CHECKS
            and set(prior["settlement_rooms"]) == qa.world.ROOMS
            and prior["journey_attempts"] == prior["way02"]["attempts"] == 1,
            "Historical original world gates are incomplete")
    require(kitchen["status"] == "passed" and set(kitchen["checks"]) == qa.world.reedbank.CHECKS
            and kitchen["apk_sha256"] == prior["apk_sha256"] == APK_SHA
            and qa.finite(kitchen["prefix_elapsed_s"]) and 0 < kitchen["prefix_elapsed_s"] <= 1200
            and qa.finite(kitchen["duration_s"]) and 0 < kitchen["duration_s"] <= 900,
            "Historical Kitchen gates or original timing changed")
    require(extra["status"] == extra["river"]["status"] == "failed"
            and extra["millmere"]["status"] == "pending" and extra["river"]["checks"] == []
            and extra["river"]["attempts"] == 1 and extra["river"]["helm_receipts"] == {}
            and extra["frames"] == {} and extra["ui_captures"] == {}
            and extra["inputs"] == boundary["originalPhysicalInputs"]
            and [(item["kind"], item.get("label")) for item in extra["inputs"]]
            == [("tap", "Explore the world map"), ("tap", "Travel to Millmere")],
            "Historical failure must precede every Resume/helm input and passed river gate")
    require(extra["prefix_limit_s"] == 2100 and 0 < extra["prefix_elapsed_s"] <= 2100
            and qa.prefix_digest(prior) == extra["original_prefix_sha256"]
            == audit["acceptedSubscopes"]["kitchen"]["semanticWorldKitchenSha256"]
            and qa.world.reedbank.prior_world_digest(prior) == kitchen["original_world_evidence_sha256"]
            == audit["acceptedSubscopes"]["originalWorld"]["semanticPrefixSha256"],
            "Historical original-world/Kitchen semantic digest changed")
    expected = boundary["expectedSavedFields"]
    require(set(expected) == set(qa.RIVER_SAVED) and expected["mode"] == "paused"
            and expected["tick"] == expected["distance"] == 0 and expected["hull"] == 3,
            "Historical saved state is not the actual untouched departure")
    require(extra["atlas"] == boundary["retainedAtlas"] and len(extra["atlas"]) == 1,
            "Historical earned Reedbank atlas differs")
    for observation in extra["samples"]:
        state = qa.validate_river(observation["proof"], observation["android_now_high"])
        require(observation["pid"] == boundary["initialReceiptPid"]
                and state["sessionId"] == boundary["originalSessionId"]
                and all(state[key] == value for key, value in expected.items())
                and state["input"] == [0, 0], "Historical saved state differs from its actual native samples")
    require(extra["samples"], "Historical departure has no actual completed-draw sample")
    baseline = kitchen["journals"]["reedbank-11-reentered-journal"]
    qa.world.reedbank.require_inventory(baseline, baseline, 0)
    return copy.deepcopy(baseline)


def load_history(config, *, verify_inventory=True):
    audit_path = Path(config["retainedAudit"])
    require(config["retainedAuditSha256"] == AUDIT_SHA and sha(audit_path) == AUDIT_SHA,
            "Independent earned-save audit changed")
    audit = read(audit_path)
    require(audit["schema"] == "madger-earned-save-readonly-audit-v1"
            and audit["selection"]["sourceRevision"] == config["sourceRevision"] == SOURCE
            and audit["selection"]["apkSha256"] == config["apkSha256"] == APK_SHA
            and audit["selection"]["package"] == config["package"] == "com.madgercoin.preview"
            and audit["originalAggregateStatus"] == audit["originalWorldStatus"] == audit["originalLifecycleStatus"] == "failed",
            "Retained selection/status differs from original failed attempt")
    inventory = audit["immutableEvidenceInventory"]
    require(len(inventory) == 178 and len({item["path"] for item in inventory}) == 178,
            "Original evidence inventory is incomplete or duplicated")
    root = Path(audit["originalEvidenceRoot"])
    if verify_inventory:
        for item in inventory:
            path = Path(item["path"])
            require(path.is_relative_to(root) and path.is_file() and not path.is_symlink()
                    and path.stat().st_size == item["bytes"] and sha(path) == item["sha256"],
                    "Original evidence changed: " + str(path))
    prior = read(root / "native/world/report.json")
    baseline = validate_historical_boundary(prior, audit)
    suite = read(root / "native/full/suite-report.json")
    full = read(root / "native/full/report.json")
    classic = read(root / "native/full/legacy-burrow/report.json")
    require(suite["status"] == full["status"] == "passed"
            and full["errors"] == [] and full["crash_lines"] == []
            and classic["package"] == config["package"] and len(classic["checks"]) == 11
            and classic["checks"] == audit["acceptedSubscopes"]["fullAndClassic"]["classicChecks"]
            and len(suite["suites"]) == 2 and all(item["exit_code"] == 0 and not item["timed_out"]
                and qa.finite(item["duration_s"]) and 0 < item["duration_s"] <= 600 for item in suite["suites"]),
            "Retained Full/Classic acceptance is incomplete or exceeded original limits")
    aggregate = read(root / "native/controller-report.json")
    lifecycle = read(root / "emulator-lifecycle/lifecycle-report.json")
    require(aggregate["status"] == lifecycle["status"] == "failed"
            and lifecycle["cleanup"]["complete"] and lifecycle["cleanup"]["errors"] == []
            and lifecycle["finalIntegrityErrors"] == [], "Original failure/owned cleanup provenance changed")
    world_steps = [x for x in aggregate["steps"] if x["name"] == "world-way02-kitchen"]
    require(len(world_steps) == 1 and len(world_steps[0]["phaseHandoffs"]) == 2,
            "Original native handoff inventory differs")
    old_world, old_kitchen = world_steps[0]["phaseHandoffs"]
    require(old_world == audit["acceptedSubscopes"]["originalWorld"]["parentHandoff"]
            and old_kitchen == audit["acceptedSubscopes"]["kitchen"]["parentHandoff"]
            and old_world["worldLaunchToReceiptSeconds"] <= 1200
            and old_world["aggregateLaunchToReceiptSeconds"] <= 1500
            and old_kitchen["parentMonotonic"] - old_world["parentMonotonic"] <= 900
            and old_world["parentMonotonic"] <= old_world["phaseDeadlineMonotonic"]
            and old_kitchen["parentMonotonic"] <= old_kitchen["phaseDeadlineMonotonic"],
            "Retained original1200/1500 or Kitchen900 parent bound failed")
    return audit, prior, baseline


def require_retained_frame(before, after, old_pids, new_pids, observation, boundary):
    require(qa.validate_river(observation["proof"], observation["android_now_high"]) == after,
            "Retained state differs from its actual fresh completed draw")
    qa.require_cold(before, after, old_pids, new_pids, qa.RIVER_SAVED)
    require(after["mode"] == "paused" and after["tick"] == after["distance"] == 0
            and after["input"] == [0, 0] and observation["pid"] in new_pids
            and observation["proof"]["rendered"]["at"] > boundary
            and observation["proof"]["observedAt"] > boundary,
            "Retained startup is not a fresh post-launch untouched paused departure")


def installed_apk_path(output, package):
    paths = [line[8:] for line in output.splitlines() if line.startswith("package:")]
    pattern = r"/data/app/(?:~~[A-Za-z0-9_+=-]+/)?" + re.escape(package) + r"-[A-Za-z0-9_+=-]+/base\.apk"
    require(len(paths) == 1 and re.fullmatch(pattern, paths[0]),
            "Installed package must be one actual package-matched base APK")
    return paths[0]


class RetainedContinuation(qa.Continuation):
    def __init__(self, host):
        self.audit = host.audit
        self.before = copy.deepcopy(self.audit["riverFailureBoundary"]["lastLogReceipt"]["current"])
        self.initialize(host, host.scope_started, host.baseline, host.prior,
                        host.prior["river_millmere"]["prefix_elapsed_s"])
        self.report["scope"] = EXTRA_SCOPE
        self.report["prefix_elapsed_semantics"] = "Historical accepted prefix, not elapsed time in this continuation"
        self.report["historical_departure"] = {
            "audit_sha256": AUDIT_SHA, "original_aggregate_status": "failed", "original_river_checks": [],
            "original_world_report": str(Path(self.audit["originalEvidenceRoot"]) / "native/world/report.json"),
            "atlas": copy.deepcopy(host.prior["river_millmere"]["atlas"]),
            "inputs": copy.deepcopy(host.prior["river_millmere"]["inputs"])}
        self.report["limits"][0] = "Same installed APK and actual earned AVD save; original accepted scopes are historical, not rerun"

    def begin_river(self):
        boundary = self.audit["riverFailureBoundary"]
        require(self.report["inputs"] == [], "Retained restoration must precede every input")
        first = self.wait(lambda state: state["mode"] == "paused", "same actual earned pending river after boot",
                          timeout=90, excluded=boundary["originalSessionId"], initial=True)
        observation = copy.deepcopy(self.last["river"])
        require_retained_frame(self.before, first, {boundary["initialReceiptPid"]}, self.host.current_pids,
                               observation, self.host.restore_boundary_android)
        require(all(first[key] == value for key, value in boundary["expectedSavedFields"].items()),
                "Retained river checkpoint differs from every exposed saved field")
        self.run_id = first["runId"]
        self.report["river"]["attempts"] = 1
        self.report["river"]["new_departures"] = 0
        self.report["retained_restore"] = {"before": self.before, "after": copy.deepcopy(first),
            "historical_pid": boundary["initialReceiptPid"], "current_pids": sorted(self.host.current_pids),
            "launch_boundary_android": self.host.restore_boundary_android, "fresh_observation": observation,
            "input_count_before_validation": len(self.report["inputs"]), "saved_fields": list(qa.RIVER_SAVED),
            "meaning": "Directly compared exposed run/physics/cargo/cooldown fields; other private profile continuity follows from untouched same AVD bytes, not an independent full-profile/seed comparison"}
        self.host.mark("retained river: exact saved departure restored", observation=observation,
                       original_pid=boundary["initialReceiptPid"], original_session=boundary["originalSessionId"])
        return first


class RetainedSmoke(qa.world.WorldJourneySmoke):
    def __init__(self):
        # Reuse unchanged world UI helpers, but create only this run's base report.
        native.Smoke.__init__(self)
        self.report["scope"] = SCOPE

    def prepare(self):
        import uiautomator2 as u2
        require(os.environ.get("MADGER_ANDROID_SKIP_INSTALL") == "1"
                and os.environ.get("MADGER_ANDROID_RESET") == "0", "Retained host forbids install or reset")
        path = Path(os.environ["MADGER_RETAINED_CONFIGURATION"])
        require(sha(path) == os.environ["MADGER_RETAINED_CONFIG_SHA256"], "Retained configuration changed")
        self.config = read(path)
        require(native.PACKAGE == self.config["package"] and self.serial == self.config["serial"],
                "Retained native observer selection differs")
        self.audit, self.prior, self.baseline = load_history(self.config)
        self.report.update(serial=self.serial, apk_sha256=APK_SHA, apk=str(native.APK),
            source_revision=SOURCE, qa_revision=self.config["qaRevision"],
            retained_audit_sha256=AUDIT_SHA, original_aggregate_status="failed",
            original_world_report_sha256=sha(Path(self.audit["originalEvidenceRoot"]) / "native/world/report.json"),
            inherited_accepted_scopes={"Full": "accepted in original attempt", "Classic": "accepted in original attempt",
                "WAY01/Latchford/WAY02": "accepted in original attempt", "Kitchen": "accepted in original attempt"})
        require(native.APK.is_file() and native.APK.stat().st_size == self.config["apkBytes"]
                and sha(native.APK) == APK_SHA, "Exact selected APK changed")
        installed = self.adb("shell", "pm", "path", native.PACKAGE)
        installed_path = installed_apk_path(installed, native.PACKAGE)
        digest = self.adb("shell", "sha256sum", installed_path, timeout=40)
        match = re.fullmatch(r"([0-9a-f]{64})\s+" + re.escape(installed_path), digest)
        require(match is not None and match[1] == APK_SHA, "Actually installed APK bytes differ")
        (native.OUT / "installed-apk-path.txt").write_text(installed + "\n", encoding="utf-8")
        (native.OUT / "installed-apk-sha256.txt").write_text(digest + "\n", encoding="utf-8")
        self.report["installed_apk"] = {"path": installed_path, "sha256": match[1],
            "signer_sha256": self.config["signerSha256"], "signature_binding": "Byte equality to independently verified signed APK",
            "installed_by_this_host": False, "reset_by_this_host": False}
        self.report["android_version"] = self.adb("shell", "getprop", "ro.build.version.release")
        self.report["display_size"] = self.adb("shell", "wm", "size")
        self.report["display_density"] = self.adb("shell", "wm", "density")
        resolved = self.adb("shell", "cmd", "package", "resolve-activity", "--brief", "-a", "android.intent.action.MAIN",
                            "-c", "android.intent.category.LAUNCHER", native.PACKAGE)
        self.component = next((line.strip() for line in reversed(resolved.splitlines())
                               if line.startswith(native.PACKAGE + "/")), None)
        require(self.component, "Retained installed package has no launcher activity")
        self.device = u2.connect(self.serial)
        self.device.jsonrpc.setConfigurator({"waitForIdleTimeout": 0, "waitForSelectorTimeout": 0})
        self.log_file = (native.OUT / "logcat.txt").open("x", encoding="utf-8")
        self.log = subprocess.Popen([os.environ.get("ADB", "adb"), "-s", self.serial, "logcat", "-v", "threadtime", "-T", "1"],
                                    stdout=self.log_file, stderr=subprocess.STDOUT)
        self.calibrate_android_clock()
        self.restore_boundary_android = self.android_upper()

    def run(self):
        self.prepare()
        self.scope_started = time.monotonic()
        self.mark("retained river: scope started")
        self.launch(cold=True)
        require(self.current_pids and self.clock_calibration and self.log.poll() is None,
                "Retained startup lacks a live current-PID observer")
        RetainedContinuation(self).run()

    def validate_scope(self, authored):
        extra = self.report.get("river_millmere", {})
        restore = extra.get("retained_restore", {})
        if (self.report["scope"] != SCOPE or extra.get("scope") != EXTRA_SCOPE
                or extra.get("status") != "passed" or extra.get("apk_sha256") != APK_SHA
                or extra.get("river", {}).get("attempts") != 1 or extra.get("river", {}).get("new_departures") != 0
                or restore.get("input_count_before_validation") != 0
                or not restore.get("fresh_observation")
                or any(extra.get(kind, {}).get("status") != "passed"
                       or not qa.finite(extra.get(kind, {}).get("duration_s"))
                       or not 0 < extra[kind]["duration_s"] <= 300
                       or set(extra[kind].get("checks", [])) != checks
                       for kind, checks in (("river", qa.RIVER_CHECKS), ("millmere", qa.MILLMERE_CHECKS)))):
            self.report["errors"].append("Incomplete separately reported retained-save river/Millmere acceptance")

    def finish(self):
        """Own native surfaces; keep the original Full/Classic finish untouched."""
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
        counts = {"river": 0, "millmere": 0}
        for line in lines:
            for kind, marker in (("river", qa.RIVER_MARKER), ("millmere", qa.SETTLEMENT_MARKER)):
                if marker not in line:
                    continue
                try:
                    parsed = qa.latest_proof(line, self.pids, marker)
                    if parsed:
                        require(isinstance(parsed[1], dict) and isinstance(parsed[1].get("current"), dict),
                                "Native surface receipt/current state is not an object")
                        if kind == "river" or parsed[1]["current"].get("place") == "millmere":
                            counts[kind] += 1
                except (AssertionError, ValueError, TypeError) as error:
                    self.report["errors"].append(f"Malformed actual {kind} log receipt: {error}")
        self.report["native_surface_log_receipts"] = counts
        if any(count <= 1 for count in counts.values()):
            self.report["errors"].append("Missing current-PID river/Millmere native completed-render receipts")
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
    sys.exit(native.main(RetainedSmoke))
