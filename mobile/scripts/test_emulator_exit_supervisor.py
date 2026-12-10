import importlib.util
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).with_name("emulator-exit-supervisor.py")
spec = importlib.util.spec_from_file_location("emulator_supervisor", SCRIPT)
supervisor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(supervisor)


@unittest.skipUnless(sys.platform == "linux", "Linux /proc and POSIX process supervision")
class EmulatorExitSupervisorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.compiled = tempfile.TemporaryDirectory(prefix="madger-supervisor-child-")
        source = Path(cls.compiled.name) / "child.c"
        source.write_text(r'''
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <signal.h>
#include <unistd.h>
int main(int argc, char **argv) {
  const char *next=getenv("MADGER_SUPERVISOR_TEST_EXEC");
  if(next) { char *destination=strdup(next); unsetenv("MADGER_SUPERVISOR_TEST_EXEC"); usleep(150000); execv(destination,argv); return 97; }
  for (int i=0;i<argc;i++) printf("arg%d=%s\n", i, argv[i]);
  const char *value=getenv("MADGER_SUPERVISOR_TEST_VALUE");
  printf("test-value=%s\n",value?value:"");
  fprintf(stderr,"INFO | Graphics backend: test-gles\n");
  printf("INFO | Vulkan token=private-test-sentinel\n");
  fflush(stdout); fflush(stderr);
  const char *wait=getenv("MADGER_SUPERVISOR_TEST_WAIT");
  usleep(wait?atoi(wait)*1000:250000);
  const char *mode=getenv("MADGER_SUPERVISOR_TEST_MODE");
  if(mode && strcmp(mode,"signal")==0) raise(SIGTERM);
  const char *code=getenv("MADGER_SUPERVISOR_TEST_EXIT");
  return code?atoi(code):0;
}
''', encoding="utf-8")
        compiler = shutil.which("cc")
        if not compiler:
            raise RuntimeError("The Linux supervisor contracts require the runner's C compiler")
        cls.child = Path(cls.compiled.name) / "child"
        subprocess.run([compiler, str(source), "-o", str(cls.child)], check=True, capture_output=True)

    @classmethod
    def tearDownClass(cls):
        cls.compiled.cleanup()

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="madger-supervisor-test-")
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.out = self.root / "diagnostics"
        self.out.mkdir()
        self.sdk = self.root / "SDK with spaces"
        self.launcher = self.sdk / "emulator/emulator"
        self.launcher.parent.mkdir(parents=True)
        shutil.copy2(self.child, self.launcher)
        self.environment = dict(os.environ, MADGER_SUPERVISOR_TEST_VALUE="spaces $() ; ' UTF-8 ü")

    def command(self, real=None, arguments=None):
        return [sys.executable, str(SCRIPT), "launch", "--real", str(real or self.child),
                "--launcher", str(self.launcher), "--out", str(self.out), "--",
                *(arguments or ["-avd", "test AVD", "-gpu", "swiftshader"])]

    def run_child(self, **environment):
        return subprocess.run(self.command(), env={**self.environment, **environment},
                              capture_output=True, text=True, timeout=10)

    def report(self):
        files = list(self.out.glob("emulator-child-*.json"))
        self.assertEqual(len(files), 1)
        return json.loads(files[0].read_text(encoding="utf-8"))

    def test_preserves_actual_argv0_arguments_environment_and_both_streams(self):
        result = self.run_child()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout, "arg0=" + str(self.launcher) +
                         "\narg1=-avd\narg2=test AVD\narg3=-gpu\narg4=swiftshader\n" +
                         "test-value=spaces $() ; ' UTF-8 ü\nINFO | Vulkan token=private-test-sentinel\n")
        self.assertEqual(result.stderr, "INFO | Graphics backend: test-gles\n")
        report = self.report()
        self.assertEqual(report["returnCode"], 0)
        self.assertTrue(report["streamDrainComplete"])
        self.assertFalse(report["qemuProcessObserved"])
        self.assertEqual(report["diagnosticLines"], [{"stream": "stderr", "line": "INFO | Graphics backend: test-gles"}])
        text = json.dumps(report)
        self.assertNotIn("private-test-sentinel", text)
        self.assertNotIn("spaces $()", text)
        self.assertNotIn("test AVD", text)

    def test_nonzero_child_exit_is_preserved(self):
        result = self.run_child(MADGER_SUPERVISOR_TEST_EXIT="23")
        self.assertEqual(result.returncode, 23)
        self.assertEqual(self.report()["returnCode"], 23)
        self.assertIsNone(self.report()["signal"])

    def test_actual_signal_is_reported_without_claiming_a_cause(self):
        result = self.run_child(MADGER_SUPERVISOR_TEST_MODE="signal")
        self.assertEqual(result.returncode, 128 + signal.SIGTERM)
        self.assertEqual(self.report()["returnCode"], -signal.SIGTERM)
        self.assertEqual(self.report()["signal"], signal.SIGTERM)
        self.assertEqual(self.report()["receivedSignals"], [])

    def test_observed_proc_identity_is_required_for_qemu_attribution(self):
        real = self.root / "qemu-system-test"
        shutil.copy2(self.child, real)
        result = subprocess.run(self.command(real), env=self.environment, capture_output=True, timeout=10)
        self.assertEqual(result.returncode, 0)
        self.assertTrue(self.report()["qemuProcessObserved"])
        self.assertEqual(self.report()["qemuExecutableName"], "qemu-system-test")

    def test_launcher_exec_transition_to_qemu_keeps_the_supervised_pid(self):
        qemu = self.root / "qemu-system-test"
        shutil.copy2(self.child, qemu)
        result = self.run_child(MADGER_SUPERVISOR_TEST_EXEC=str(qemu))
        self.assertEqual(result.returncode, 0)
        self.assertTrue(result.stdout.startswith("arg0=" + str(self.launcher) + "\n"))
        self.assertTrue(self.report()["qemuProcessObserved"])
        self.assertEqual(self.report()["qemuExecutableName"], "qemu-system-test")

    def test_abrupt_supervisor_loss_leaves_an_incomplete_record(self):
        process = subprocess.Popen(self.command(), env={**self.environment, "MADGER_SUPERVISOR_TEST_WAIT": "10000"},
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        child_pid = None
        try:
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                files = list(self.out.glob("emulator-child-*.json"))
                if files:
                    data = json.loads(files[0].read_text())
                    if data.get("diagnosticLines"):
                        child_pid = data["childPid"]
                        break
                time.sleep(.02)
            self.assertIsNotNone(child_pid)
            process.kill()
            process.wait(timeout=5)
            os.kill(child_pid, signal.SIGTERM)
            process.communicate(timeout=5)
            self.assertEqual(self.report()["status"], "running")
            self.assertNotIn("returnCode", self.report())
        finally:
            if process.poll() is None:
                process.kill()
            if child_pid:
                try:
                    os.kill(child_pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
            process.communicate(timeout=5)

    def test_supervisor_termination_is_forwarded_and_disclosed(self):
        child = subprocess.Popen(self.command(), env={**self.environment, "MADGER_SUPERVISOR_TEST_WAIT": "10000"},
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                files = list(self.out.glob("emulator-child-*.json"))
                if files and json.loads(files[0].read_text()).get("diagnosticLines"):
                    break
                time.sleep(.02)
            else:
                self.fail("Supervisor never started its child")
            child.terminate()
            child.communicate(timeout=5)
            self.assertEqual(child.returncode, 128 + signal.SIGTERM)
            self.assertEqual(self.report()["receivedSignals"], [signal.SIGTERM])
            self.assertEqual(self.report()["signal"], signal.SIGTERM)
        finally:
            if child.poll() is None:
                child.kill()
                child.communicate(timeout=5)

    def test_metadata_invocation_executes_without_claiming_emulator_supervision(self):
        result = subprocess.run(self.command(arguments=["-version"]), env=self.environment,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0)
        self.assertIn("arg0=" + str(self.launcher) + "\narg1=-version\n", result.stdout)
        self.assertEqual(list(self.out.glob("emulator-child-*.json")), [])

    def test_install_launch_restore_preserves_original_binary_and_mode(self):
        before = self.launcher.read_bytes(), self.launcher.stat().st_mode
        record = supervisor.install(self.sdk, self.out)
        self.assertEqual(record["status"], "installed")
        self.assertEqual(self.launcher.with_name(supervisor.BACKUP).read_bytes(), before[0])
        result = subprocess.run([str(self.launcher), "-avd", "test AVD", "-gpu", "swiftshader"],
                                env=self.environment, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(result.stdout.startswith("arg0=" + str(self.launcher) + "\n"))
        self.assertEqual(self.report()["status"], "completed")
        self.assertEqual(supervisor.restore(self.sdk, self.out)["status"], "restored")
        self.assertEqual((self.launcher.read_bytes(), self.launcher.stat().st_mode), before)
        self.assertFalse(self.launcher.with_name(supervisor.BACKUP).exists())
        self.assertEqual(supervisor.restore(self.sdk, self.out)["status"], "restored")

    def test_changed_wrapper_cannot_be_overwritten(self):
        supervisor.install(self.sdk, self.out)
        self.launcher.write_text("unexpected change", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "unexpectedly changed"):
            supervisor.restore(self.sdk, self.out)
        self.assertEqual(self.launcher.read_text(), "unexpected change")

    def test_changed_preserved_binary_cannot_be_restored(self):
        supervisor.install(self.sdk, self.out)
        real = self.launcher.with_name(supervisor.BACKUP)
        real.write_bytes(real.read_bytes() + b"changed")
        with self.assertRaisesRegex(ValueError, "integrity failed"):
            supervisor.restore(self.sdk, self.out)

    def test_idempotent_restore_still_rejects_changed_mode_or_symlink(self):
        supervisor.install(self.sdk, self.out)
        supervisor.restore(self.sdk, self.out)
        self.launcher.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "Restored launcher changed"):
            supervisor.restore(self.sdk, self.out)
        self.launcher.unlink()
        self.launcher.symlink_to(self.child)
        with self.assertRaisesRegex(ValueError, "Restored launcher changed"):
            supervisor.restore(self.sdk, self.out)

    def test_atomic_report_writes_do_not_share_a_temporary_path_on_reentry(self):
        report = self.out / "reentrant.json"
        replace = os.replace
        nested = False
        def interrupt_write(source, destination):
            nonlocal nested
            if not nested:
                nested = True
                supervisor.atomic_json(report, {"nested": True})
            return replace(source, destination)
        with patch.object(supervisor.os, "replace", interrupt_write):
            supervisor.atomic_json(report, {"complete": True})
        self.assertEqual(json.loads(report.read_text()), {"complete": True})
        self.assertEqual(list(self.out.glob("*.tmp")), [])

    def test_refuses_duplicate_installation_symlink_or_wrong_sdk(self):
        supervisor.install(self.sdk, self.out)
        with self.assertRaisesRegex(ValueError, "untouched"):
            supervisor.install(self.sdk, self.out)
        with self.assertRaisesRegex(ValueError, "different SDK"):
            supervisor.restore(self.root / "elsewhere", self.out)
        supervisor.restore(self.sdk, self.out)
        self.launcher.unlink()
        self.launcher.symlink_to(self.child)
        with self.assertRaisesRegex(ValueError, "untouched"):
            supervisor.install(self.sdk, self.root / "second-output")

    def test_missing_installation_can_only_skip_when_explicit(self):
        with self.assertRaisesRegex(ValueError, "Missing"):
            supervisor.restore(self.sdk, self.out)
        self.assertEqual(supervisor.restore(self.sdk, self.out, True), {"status": "not-installed"})

    def test_install_rolls_back_if_wrapper_write_fails(self):
        before = self.launcher.read_bytes()
        original = Path.write_text
        def fail_launcher(path, *args, **kwargs):
            if path == self.launcher:
                raise OSError("controlled write failure")
            return original(path, *args, **kwargs)
        with patch.object(Path, "write_text", fail_launcher):
            with self.assertRaisesRegex(OSError, "controlled write failure"):
                supervisor.install(self.sdk, self.out)
        self.assertEqual(self.launcher.read_bytes(), before)
        self.assertFalse(self.launcher.with_name(supervisor.BACKUP).exists())
        self.assertEqual(supervisor.restore(self.sdk, self.out)["status"], "rolled-back")

    def test_log_retention_is_allowlisted_redacted_and_bounded(self):
        self.assertIsNone(supervisor.diagnostic_line(b"unrelated output"))
        self.assertIsNone(supervisor.diagnostic_line(b"arg4=swiftshader"))
        self.assertIsNone(supervisor.diagnostic_line(b"INFO | Vulkan PASSWORD=private"))
        self.assertIsNone(supervisor.diagnostic_line(b"ERROR | GLES authorization: private"))
        self.assertIsNone(supervisor.diagnostic_line(b"INFO | Vulkan api-key=private"))
        self.assertEqual(supervisor.diagnostic_line(b"ERROR | invalid command-line parameter: --api-key=controlled-argument-sentinel"),
                         "ERROR | invalid command-line parameter (argument details omitted)")
        self.assertEqual(supervisor.diagnostic_line(b"FATAL | command --name=controlled-argument-sentinel"),
                         "FATAL | emulator diagnostic (details omitted)")
        self.assertEqual(supervisor.diagnostic_line(b"\x1b[31mINFO | Graphics backend: test\x1b[0m"), "INFO | Graphics backend: test")
        self.assertEqual(len(supervisor.diagnostic_line(b"INFO | Vulkan " + b"x" * 5000)), supervisor.MAX_LINE_CHARS)


if __name__ == "__main__":
    unittest.main()
