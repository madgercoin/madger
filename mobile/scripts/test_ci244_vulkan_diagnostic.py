"""Failure-path contracts for the one-off CI244 diagnostic, not native acceptance."""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import Mock, patch

SPEC = importlib.util.spec_from_file_location("ci244_diagnostic", Path(__file__).with_name("ci244-vulkan-diagnostic.py"))
DIAG = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(DIAG)


class VulkanDiagnosticContracts(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.out = self.root / "evidence"
        self.out.mkdir()

    def context(self):
        return {"GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REPOSITORY": "madgercoin/madger",
                "GITHUB_REF": "refs/heads/feat/open-ways-fluid-travel-20261207",
                "GITHUB_RUN_ATTEMPT": "1", "MADGER_CI244_DIAGNOSTIC": "ci244-vulkan-diagnostic"}

    def exit_proof(self, off=False):
        # CI244's actual supervisor shape; selected timestamp and backend lines
        # retain the boundary that older offline-only reports could not prove.
        lines = ["INFO | Android emulator version 37.3.10.0 (build_id 16970787) (CL:N/A)",
                 "INFO | Graphics Adapter Android Emulator OpenGL ES Translator (Google SwiftShader)"]
        lines.append("INFO | Feature 'Vulkan' (21) is overridden to 'disabled'" if off else
                     "INFO | Selecting Vulkan device: SwiftShader Device (Subzero), Version: 1.3.0")
        return {"status": "completed", "qemuProcessObserved": True, "launcherSha256": DIAG.LAUNCHER_SHA,
                "returnCode": -11, "signal": 11, "receivedSignals": [], "streamDrainComplete": True,
                "startedUtc": "2026-12-09T03:35:43.813798+00:00",
                "completedUtc": "2026-12-09T03:39:02.761285+00:00",
                "diagnosticLines": [{"line": line} for line in lines]}

    def native_report(self):
        return {"status": "failed", "apk_sha256": DIAG.APK_SHA, "package": DIAG.PACKAGE,
                "application_pids": ["2389", "3221"], "automation_calls": [
                    {"name": "screenshot:uiautomator:hub-02-market-accepted"},
                    {"name": "adb-tap:LEAVE HUB"}]}

    def arm(self):
        return {"startedUtc": "2026-12-09T03:36:27+00:00", "observedExitUtc": "2026-12-09T03:39:13+00:00",
                "driverReturnCode": 1, "exitBeforeCleanup": self.exit_proof(), "guest": {"identity": "same"}}

    def baseline(self):
        value = {"status": "prepared", "sdk": {"immutable": "original"},
                 "controlConfig": {"hw.cpu.ncore": "2"}, "treatmentConfig": {"hw.cpu.ncore": "2"}}
        DIAG.write_json(self.out / "prelaunch.json", value)
        return value

    def test_only_explicit_first_manual_development_attempt_is_allowed(self):
        DIAG.require_manual_context(self.context())
        for key, value in (("GITHUB_EVENT_NAME", "pull_request"), ("GITHUB_RUN_ATTEMPT", "2"),
                           ("MADGER_CI244_DIAGNOSTIC", "standard"), ("GITHUB_REF", "refs/heads/main"),
                           ("GITHUB_REPOSITORY", "someone/fork")):
            with self.subTest(key=key):
                env = self.context()
                env[key] = value
                with self.assertRaisesRegex(ValueError, "explicit first-attempt"):
                    DIAG.require_manual_context(env)

    def test_actual_ci244_boundary_can_qualify(self):
        eligible, _ = DIAG.control_reproduced(self.exit_proof(), self.native_report(), self.arm())
        self.assertTrue(eligible)

    def test_offline_code_or_intentional_signal_never_qualifies(self):
        for updates in ({"returnCode": 139}, {"returnCode": 0, "signal": None},
                        {"receivedSignals": [15]}, {"status": "running"},
                        {"qemuProcessObserved": False}, {"streamDrainComplete": False},
                        {"signal": 9}, {"launcherSha256": "a" * 64}):
            with self.subTest(updates=updates):
                proof = {**self.exit_proof(), **updates}
                self.assertFalse(DIAG.control_reproduced(proof, self.native_report(), self.arm())[0])

    def test_boot_time_previous_run_or_post_observation_exit_never_qualifies(self):
        for completed in ("2026-12-09T03:36:00+00:00", "2026-12-09T03:40:00+00:00", "invalid"):
            with self.subTest(completed=completed):
                proof = {**self.exit_proof(), "completedUtc": completed}
                self.assertFalse(DIAG.control_reproduced(proof, self.native_report(), self.arm())[0])

    def test_unrelated_failure_or_success_does_not_enable_treatment(self):
        cases = ({"status": "passed"}, {"application_pids": ["2389"]},
                 {"application_pids": ["2389", "2389"]}, {"application_pids": ["2389", "bad"]},
                 {"apk_sha256": "b" * 64}, {"package": "other.app"},
                 {"hub_reentry": {"restored": True}}, {"automation_calls": []})
        for updates in cases:
            with self.subTest(updates=updates):
                self.assertFalse(DIAG.control_reproduced(self.exit_proof(),
                    {**self.native_report(), **updates}, self.arm())[0])
        self.assertFalse(DIAG.control_reproduced(self.exit_proof(), self.native_report(),
            {**self.arm(), "driverReturnCode": None})[0])

    def test_actual_feature_and_gles_records_are_required_for_each_arm(self):
        DIAG.graphics_proof(self.exit_proof(), vulkan_off=False)
        DIAG.graphics_proof(self.exit_proof(off=True), vulkan_off=True)
        with self.assertRaisesRegex(ValueError, "Vulkan feature"):
            DIAG.graphics_proof(self.exit_proof(), vulkan_off=True)
        with self.assertRaisesRegex(ValueError, "Vulkan feature"):
            DIAG.graphics_proof(self.exit_proof(off=True), vulkan_off=False)
        proof = self.exit_proof(off=True)
        proof["diagnosticLines"].append({"line": "INFO | Selecting Vulkan device: SwiftShader Device"})
        with self.assertRaisesRegex(ValueError, "Vulkan feature"):
            DIAG.graphics_proof(proof, vulkan_off=True)

    def test_only_avd_names_may_differ(self):
        a = {"AvdId": "control", "avd.ini.displayname": "control", "hw.cpu.ncore": "2",
             "hw.ramSize": "2048", "image.sysdir.1": "system-images/android-35/default/x86_64/"}
        b = {**a, "AvdId": "treatment", "avd.ini.displayname": "treatment"}
        DIAG.equivalent_avds(a, b)
        for key, value in (("hw.ramSize", "4096"), ("hw.cpu.ncore", "4"),
                           ("image.sysdir.1", "other-image"), ("hw.gpu.mode", "host")):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, "hardware/image differs"):
                DIAG.equivalent_avds(a, {**b, key: value})

    def test_changed_sdk_blocks_before_any_treatment_launch_or_install(self):
        baseline = self.baseline()
        with patch.object(DIAG, "sdk_identity", return_value={"immutable": "changed"}), \
                patch.object(DIAG, "supervisor") as supervise, patch.object(DIAG.subprocess, "Popen") as popen:
            with self.assertRaisesRegex(ValueError, "SDK/image bytes changed"):
                DIAG.boot_treatment(self.root, self.root, self.root, self.out, baseline)
            supervise.assert_not_called()
            popen.assert_not_called()

    def test_already_booted_treatment_is_rejected_without_reusing_data(self):
        baseline = self.baseline()
        avd = self.root / (DIAG.TREATMENT_AVD + ".avd")
        avd.mkdir()
        (avd / "config.ini").write_text("hw.cpu.ncore=2\n")
        baseline["treatmentPristineFiles"] = DIAG.inventory(avd)
        (avd / "hardware-qemu.ini").write_text("old state")
        with patch.object(DIAG, "sdk_identity", return_value=baseline["sdk"]), \
                patch.object(DIAG.subprocess, "Popen") as popen:
            with self.assertRaisesRegex(ValueError, "changed after its fresh creation"):
                DIAG.boot_treatment(self.root, self.root, self.root, self.out, baseline)
            popen.assert_not_called()

    def test_no_treatment_when_control_does_not_reproduce(self):
        self.baseline()
        events = []
        with patch.object(DIAG, "require_manual_context"), \
                patch.object(DIAG, "run_driver", side_effect=lambda *a: (self.arm(), {"status": "passed"})), \
                patch.object(DIAG, "cleanup_arm", side_effect=lambda *a: events.append("cleanup:" + a[3]) or {"errors": []}), \
                patch.object(DIAG, "boot_treatment") as boot:
            self.assertEqual(DIAG.run_comparison(self.root, self.root, self.root, self.out), 2)
        self.assertEqual(events, ["cleanup:control"])
        boot.assert_not_called()
        report = DIAG.read_json(self.out / "comparison.json")
        self.assertEqual(report["status"], "inconclusive")
        self.assertFalse(report["treatmentStarted"])
        self.assertFalse(report["nativeAcceptance"])

    def test_one_treatment_after_control_restore_and_never_a_retry(self):
        self.baseline()
        events = []
        treatment = {"nativeStatus": "failed", "driverReturnCode": 1, "exitBeforeCleanup": self.exit_proof(True)}
        def driver(*args):
            events.append("driver:" + args[3])
            if args[3] == "control":
                return self.arm(), self.native_report()
            self.assertEqual(args[4], self.arm()["guest"])
            return treatment, self.native_report()
        def boot(*args):
            self.assertEqual(events[-1], "cleanup:control")
            events.append("boot:treatment")
            return object()
        with patch.object(DIAG, "require_manual_context"), patch.object(DIAG, "run_driver", side_effect=driver), \
                patch.object(DIAG, "cleanup_arm", side_effect=lambda *a: events.append("cleanup:" + a[3]) or {"errors": []}), \
                patch.object(DIAG, "boot_treatment", side_effect=boot) as launch:
            self.assertEqual(DIAG.run_comparison(self.root, self.root, self.root, self.out), 0)
            launch.assert_called_once()
            with self.assertRaisesRegex(ValueError, "Refusing to repeat"):
                DIAG.run_comparison(self.root, self.root, self.root, self.out)
        self.assertEqual(events, ["driver:control", "cleanup:control", "boot:treatment",
                                  "driver:vulkan-off", "cleanup:vulkan-off"])
        report = DIAG.read_json(self.out / "comparison.json")
        self.assertFalse(report["nativeAcceptance"])
        self.assertIn("did not pass", report["conclusion"])

    def test_incomplete_control_cleanup_blocks_treatment(self):
        self.baseline()
        with patch.object(DIAG, "require_manual_context"), \
                patch.object(DIAG, "run_driver", return_value=(self.arm(), self.native_report())), \
                patch.object(DIAG, "cleanup_arm", return_value={"errors": ["restore failed"]}), \
                patch.object(DIAG, "boot_treatment") as boot:
            with self.assertRaisesRegex(RuntimeError, "Control cleanup is incomplete"):
                DIAG.run_comparison(self.root, self.root, self.root, self.out)
        boot.assert_not_called()

    def test_driver_pass_is_not_a_positive_treatment_when_emulator_exits(self):
        self.baseline()
        for state, running, expected in (("completed", False, "exited before intentional cleanup"),
                                         ("running", False, "liveness at handoff was not verified"),
                                         ("running", True, "QEMU remained running at handoff")):
            with self.subTest(state=state, running=running):
                (self.out / "comparison.json").unlink(missing_ok=True)
                treatment = {"nativeStatus": "passed", "driverReturnCode": 0,
                             "exitBeforeCleanup": {**self.exit_proof(True), "status": state},
                             "qemuAtHandoff": {"running": running}}
                passed = {**self.native_report(), "status": "passed"}
                with patch.object(DIAG, "require_manual_context"), \
                        patch.object(DIAG, "run_driver", side_effect=[(self.arm(), self.native_report()), (treatment, passed)]), \
                        patch.object(DIAG, "cleanup_arm", return_value={"errors": []}), \
                        patch.object(DIAG, "boot_treatment", return_value=object()):
                    self.assertEqual(DIAG.run_comparison(self.root, self.root, self.root, self.out), 0)
                report = DIAG.read_json(self.out / "comparison.json")
                self.assertIn(expected, report["conclusion"])
                self.assertEqual(report["treatmentExitBeforeCleanup"], treatment["exitBeforeCleanup"])
                self.assertFalse(report["nativeAcceptance"])

    def test_original_input_guard_error_is_not_hidden_by_cleanup_evidence(self):
        self.baseline()
        original = ValueError("original fresh-frame guard failure")
        with patch.object(DIAG, "require_manual_context"), patch.object(DIAG, "run_driver", side_effect=original), \
                patch.object(DIAG, "cleanup_arm", return_value={"errors": ["secondary cleanup error"]}):
            with self.assertRaises(ValueError) as caught:
                DIAG.run_comparison(self.root, self.root, self.root, self.out)
        self.assertIs(caught.exception, original)
        self.assertEqual(DIAG.read_json(self.out / "comparison.json")["error"], str(original))

    def test_cleanup_records_failure_and_still_restores_original_launcher(self):
        restore = Mock()
        with patch.object(DIAG, "adb", side_effect=subprocess.TimeoutExpired("adb", 10)), \
                patch.object(DIAG, "supervisor", return_value={"restore": restore}):
            result = DIAG.cleanup_arm(self.root, self.root, self.out, "control")
        self.assertTrue(result["errors"])
        restore.assert_called_once()
        self.assertTrue(DIAG.read_json(self.out / "control/host-diagnostics/cleanup.json")["intentionalShutdown"])

    def test_adb_timeout_still_stops_owned_launcher_and_retains_exit(self):
        restore = Mock()
        process = Mock()
        process.wait.side_effect = [subprocess.TimeoutExpired("owned launcher", 15),
                                    subprocess.TimeoutExpired("owned launcher", 5), -9]
        exit_proof = {**self.exit_proof(True), "returnCode": -9, "signal": 9, "receivedSignals": [15]}
        with patch.object(DIAG, "adb", side_effect=subprocess.TimeoutExpired("adb", 10)), \
                patch.object(DIAG, "wait_child", return_value=exit_proof), \
                patch.object(DIAG, "supervisor", return_value={"restore": restore}):
            result = DIAG.cleanup_arm(self.root, self.root, self.out, "vulkan-off", process)
        self.assertEqual(process.wait.call_count, 3)
        process.terminate.assert_called_once()
        process.kill.assert_called_once()
        restore.assert_called_once()
        self.assertEqual(result["launcherReturnCode"], -9)
        self.assertEqual(result["exitAfterCleanup"], exit_proof)
        self.assertTrue(result["forcedOwnedLauncherTermination"])
        self.assertTrue(result["forcedOwnedLauncherKill"])
        self.assertIn("ADB shutdown: TimeoutExpired", result["errors"][0])

    def test_cleanup_keeps_all_phase_errors_and_still_observes_exit(self):
        restore = Mock(side_effect=ValueError("restore mismatch"))
        process = Mock()
        process.wait.side_effect = OSError("owned process wait failed")
        with patch.object(DIAG, "adb", side_effect=subprocess.TimeoutExpired("adb", 10)), \
                patch.object(DIAG, "wait_child", return_value=self.exit_proof(True)) as observe, \
                patch.object(DIAG, "supervisor", return_value={"restore": restore}):
            result = DIAG.cleanup_arm(self.root, self.root, self.out, "vulkan-off", process)
        observe.assert_called_once()
        self.assertEqual(len(result["errors"]), 3)
        self.assertIn("ADB shutdown:", result["errors"][0])
        self.assertIn("Owned launcher shutdown:", result["errors"][1])
        self.assertIn("Launcher restore:", result["errors"][2])
        self.assertEqual(result["exitAfterCleanup"], self.exit_proof(True))

    def test_ambiguous_supervisor_records_are_not_selected_arbitrarily(self):
        for name in ("emulator-child-1.json", "emulator-child-2.json"):
            DIAG.write_json(self.out / name, self.exit_proof())
        with self.assertRaisesRegex(ValueError, "exactly one"):
            DIAG.child_report(self.out)

    def test_sdk_inventory_detects_mutation_and_rejects_external_symlinks(self):
        sdk = self.root / "sdk"
        sdk.mkdir()
        resource = sdk / "system.img"
        resource.write_bytes(b"reviewed image")
        before = DIAG.inventory(sdk)
        resource.write_bytes(b"different image")
        self.assertNotEqual(before, DIAG.inventory(sdk))
        outside = self.root / "outside"
        outside.write_text("unrelated")
        (sdk / "link").symlink_to(outside)
        with self.assertRaisesRegex(ValueError, "escapes"):
            DIAG.inventory(sdk)

    def test_source_or_apk_drift_is_rejected_before_runtime(self):
        proof = {"status": "passed", "apkSha256": DIAG.APK_SHA, "signerSha256": DIAG.SIGNER_SHA,
                 "offlineAssets": {"manifestSha256": DIAG.OFFLINE_SHA}, "head": DIAG.SOURCE_HEAD,
                 "tree": DIAG.SOURCE_TREE, "packagedMerge": DIAG.SOURCE_MERGE, "harnessFiles": {"driver": "a"},
                 "apk": str(self.root / "reviewed.apk")}
        DIAG.write_json(self.out / "verification.json", proof)
        current = {key: proof[key] for key in ("head", "tree", "packagedMerge", "harnessFiles")}
        for changed_source, changed_apk in ((True, False), (False, True)):
            changed = copy.deepcopy(current)
            if changed_source:
                changed["harnessFiles"]["driver"] = "changed"
            with patch.object(DIAG, "frozen_source", return_value=changed), \
                    patch.object(DIAG, "sha", return_value="other" if changed_apk else DIAG.APK_SHA):
                with self.assertRaisesRegex(ValueError, "changed before input"):
                    DIAG.verified_context(self.root, self.out)

    def test_unreviewed_package_cannot_receive_generic_prebuild_normalization(self):
        with self.assertRaisesRegex(ValueError, "exact reviewed CI244 source"):
            DIAG.verified_prebuild_package(b'{"scripts":{"android":"expo start --android","ios":"expo start --ios"}}')

    def test_failed_original_offline_verifier_restores_raw_source(self):
        package = self.root / "mobile/package.json"
        package.parent.mkdir()
        original = b"unchanged original source"
        package.write_bytes(original)
        def rejected(*args, **kwargs):
            self.assertEqual(package.read_bytes(), b"exact reviewed temporary build form")
            return subprocess.CompletedProcess(args, 1, "", "source fingerprint mismatch")
        with patch.object(DIAG, "verified_prebuild_package", return_value=b"exact reviewed temporary build form"), \
                patch.object(DIAG, "command", side_effect=rejected):
            with self.assertRaisesRegex(ValueError, "Original offline verifier rejected"):
                DIAG.verify_offline_source(self.root, self.out)
        self.assertEqual(package.read_bytes(), original)

    def test_diagnostic_timeout_stops_the_owned_driver_and_its_logcat_group(self):
        (self.out / "control").mkdir()
        process = Mock(pid=789)
        process.wait.side_effect = [subprocess.TimeoutExpired("driver", DIAG.DRIVER_TIMEOUT), -15]
        with patch.object(DIAG, "verified_context", return_value={"apk": "verified.apk"}), \
                patch.object(DIAG, "child_report", return_value=self.exit_proof()), \
                patch.object(DIAG, "configure_guest"), patch.object(DIAG, "guest_identity", return_value={"same": "guest"}), \
                patch.object(DIAG, "package_version", return_value="test-version"), \
                patch.object(DIAG.subprocess, "Popen", return_value=process) as popen, \
                patch.object(DIAG.os, "killpg") as kill, \
                patch.object(DIAG, "wait_child", return_value={"status": "running"}):
            arm, report = DIAG.run_driver(self.root, self.root, self.out, "control")
        kill.assert_called_once_with(789, DIAG.signal.SIGTERM)
        self.assertTrue(popen.call_args.kwargs["start_new_session"])
        env = popen.call_args.kwargs["env"]
        self.assertEqual(env["MADGER_ANDROID_SERIAL"], "emulator-5554")
        self.assertEqual(env["MADGER_ANDROID_SKIP_INSTALL"], "0")
        self.assertEqual(env["MADGER_ANDROID_RESET"], "1")
        self.assertTrue(arm["diagnosticTimeout"])
        self.assertIsNone(arm["driverReturnCode"])
        self.assertEqual(report, {})

    def test_webview_drift_is_rejected_before_driver_start(self):
        guest = {"properties": {"ro.build.fingerprint": "different"}}
        arm_path = self.out / "vulkan-off"
        arm_path.mkdir()
        with patch.object(DIAG, "verified_context", return_value={"apk": "fixture.apk"}), \
                patch.object(DIAG, "child_report", return_value=self.exit_proof(True)), \
                patch.object(DIAG, "configure_guest"), patch.object(DIAG, "guest_identity", return_value=guest), \
                patch.object(DIAG.subprocess, "Popen") as process:
            with self.assertRaisesRegex(ValueError, "guest/WebView/display differs"):
                DIAG.run_driver(self.root, self.root, self.out, "vulkan-off", {"identity": "original"})
        process.assert_not_called()

    def test_handoff_requires_current_observed_qemu_not_a_stale_running_report(self):
        name = "qemu-system-x86_64"
        for state, executable, expected in (("running", name, True), ("running", None, False),
                                             ("completed", name, False)):
            with self.subTest(state=state, executable=executable):
                out = self.out / (state + "-" + str(executable))
                (out / "vulkan-off").mkdir(parents=True)
                proof = {**self.exit_proof(True), "childPid": 456, "qemuExecutableName": name}
                if state == "running":
                    proof["status"] = state
                    for key in ("completedUtc", "returnCode", "signal"):
                        proof.pop(key)
                process = Mock()
                process.wait.return_value = 0
                observe = Mock(return_value=executable)
                with patch.object(DIAG, "verified_context", return_value={"apk": "verified.apk"}), \
                        patch.object(DIAG, "child_report", return_value=proof), \
                        patch.object(DIAG, "configure_guest"), patch.object(DIAG, "guest_identity", return_value={}), \
                        patch.object(DIAG, "package_version", return_value="test-version"), \
                        patch.object(DIAG.subprocess, "Popen", return_value=process), \
                        patch.object(DIAG, "wait_child", return_value=proof), \
                        patch.object(DIAG, "supervisor", return_value={"observed_executable": observe}):
                    arm, _ = DIAG.run_driver(self.root, self.root, out, "vulkan-off")
                observe.assert_called_once_with(456)
                self.assertEqual(arm["qemuAtHandoff"]["running"], expected)

    def test_finalizer_marks_prelaunch_failure_incomplete_not_accepted(self):
        with patch.dict(DIAG.os.environ, {}, clear=True):
            DIAG.finalize(self.root, self.root, self.out)
        report = DIAG.read_json(self.out / "comparison.json")
        self.assertEqual(report["status"], "incomplete")
        self.assertFalse(report["nativeAcceptance"])


if __name__ == "__main__":
    unittest.main()
