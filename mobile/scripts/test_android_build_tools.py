"""Exercise host SDK resolution and retain real APK inspection failure gates."""

import functools
import importlib.util
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock


HERE = Path(__file__).resolve().parent


def load_script(name, filename):
    spec = importlib.util.spec_from_file_location(name, HERE / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


sdk = load_script("madger_sdk_test", "android_build_tools.py")
verify = load_script("madger_verify_test", "verify-expedition-apk.py")


class AndroidSdkFixture(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.tools = self.root / "SDK tools & %literal%" / "build-tools" / "36.0.0"
        self.java_home = self.root / "Java tools & %literal%"
        self.apk = self.root / "MADGER preview & %literal% (36).apk"
        self.env = {"JAVA_HOME": str(self.java_home), "PATH": "unused"}

    def file(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"SDK test fixture")
        return str(path.resolve())

    def windows_tools(self):
        self.file(self.tools / "aapt.exe")
        self.file(self.tools / "apksigner.bat")
        self.file(self.tools / "lib" / "apksigner.jar")
        self.file(self.java_home / "bin" / "java.exe")

    def command(self, tool, *arguments, **options):
        return sdk.sdk_tool_command(self.tools, tool, *arguments, **options)


class AndroidBuildToolsTests(AndroidSdkFixture):
    def test_posix_uses_only_selected_extensionless_tools(self):
        for name in ("aapt", "apksigner"):
            expected = self.file(self.tools / name)
            self.file(self.tools / (name + ".exe"))
            with self.subTest(tool=name):
                self.assertEqual(self.command(name, "verify", self.apk, platform="posix"),
                                 [expected, "verify", str(self.apk)])

    def test_windows_uses_aapt_executable_and_sdk_signer_jar(self):
        self.windows_tools()
        self.assertEqual(self.command("aapt", "dump", "badging", self.apk, platform="nt", environ=self.env),
                         [str(self.tools / "aapt.exe"), "dump", "badging", str(self.apk)])
        self.assertEqual(self.command("apksigner", "verify", "--verbose", "--print-certs", self.apk,
                                      platform="nt", environ=self.env),
                         [str(self.java_home / "bin" / "java.exe"), "-Xmx1024M", "-Xss1m", "-jar",
                          str(self.tools / "lib" / "apksigner.jar"), "verify", "--verbose", "--print-certs",
                          str(self.apk)])

    def test_windows_java_path_is_used_when_java_home_is_unset(self):
        self.windows_tools()
        java = self.file(self.root / "path Java" / "java.exe")
        with mock.patch.object(sdk.shutil, "which", return_value=java) as which:
            command = self.command("apksigner", "verify", self.apk, platform="nt", environ={"PATH": "explicit-path"})
        which.assert_called_once_with("java.exe", path="explicit-path")
        self.assertEqual(command[0], java)
        self.assertEqual(command[-1], str(self.apk))

    def test_invalid_java_home_does_not_fall_back_to_path(self):
        self.windows_tools()
        (self.java_home / "bin" / "java.exe").unlink()
        with mock.patch.object(sdk.shutil, "which") as which:
            with self.assertRaisesRegex(FileNotFoundError, "JAVA_HOME java.exe"):
                self.command("apksigner", platform="nt", environ=self.env)
        which.assert_not_called()

    def test_missing_java_has_an_actionable_error(self):
        self.windows_tools()
        with mock.patch.object(sdk.shutil, "which", return_value=None):
            with self.assertRaisesRegex(FileNotFoundError, "requires JAVA_HOME or java.exe"):
                self.command("apksigner", platform="nt", environ={})

    def test_missing_sdk_tool_does_not_select_a_batch_file_or_other_version(self):
        self.windows_tools()
        (self.tools / "lib" / "apksigner.jar").unlink()
        self.file(self.tools.parent / "37.0.0" / "lib" / "apksigner.jar")
        with self.assertRaisesRegex(FileNotFoundError, "apksigner.jar"):
            self.command("apksigner", platform="nt", environ=self.env)
        (self.tools / "aapt.exe").unlink()
        self.file(self.tools / "aapt.bat")
        with self.assertRaisesRegex(FileNotFoundError, "aapt.exe"):
            self.command("aapt", platform="nt", environ=self.env)
        with self.assertRaisesRegex(FileNotFoundError, "Android SDK apksigner"):
            self.command("apksigner", platform="posix")

    def test_directory_or_shell_wrapper_is_not_an_executable(self):
        self.windows_tools()
        (self.java_home / "bin" / "java.exe").unlink()
        (self.java_home / "bin" / "java.exe").mkdir()
        with self.assertRaisesRegex(FileNotFoundError, "JAVA_HOME java.exe"):
            self.command("apksigner", platform="nt", environ=self.env)
        batch = self.file(self.root / "java.bat")
        with mock.patch.object(sdk.shutil, "which", return_value=batch):
            with self.assertRaisesRegex(ValueError, "not a shell wrapper"):
                self.command("apksigner", platform="nt", environ={})

    def test_unknown_tool_and_host_are_rejected(self):
        for name in ("../apksigner", "cmd.exe", "aapt & echo injected"):
            with self.subTest(tool=name), self.assertRaisesRegex(ValueError, "Unsupported APK inspection tool"):
                self.command(name, platform="nt", environ=self.env)
        with self.assertRaisesRegex(ValueError, "Unsupported host platform"):
            self.command("aapt", platform="unknown")

    def test_inspection_scripts_load_without_scripts_on_python_path(self):
        script = (
            "import importlib.util,sys; "
            "s=importlib.util.spec_from_file_location('isolated',sys.argv[1]); "
            "m=importlib.util.module_from_spec(s); s.loader.exec_module(m); "
            "assert callable(m.sdk_tool_command)"
        )
        for name in ("verify-expedition-apk.py", "package-android-preview.py"):
            with self.subTest(script=name):
                subprocess.run([sys.executable, "-I", "-c", script, str(HERE / name)],
                               cwd=self.root, check=True, capture_output=True, text=True, timeout=10)


class ApkInspectionTests(AndroidSdkFixture):
    def setUp(self):
        super().setUp()
        self.windows_tools()
        self.expected = {"package": "com.madgercoin.preview", "version": "1.5.1", "buildNumber": 36}
        self.evidence = self.root / "evidence"
        self.evidence.mkdir()
        self.patcher = mock.patch.object(verify, "sdk_tool_command", functools.partial(
            sdk.sdk_tool_command, platform="nt", environ=self.env))
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def outputs(self, *, signature_status=0, package="com.madgercoin.preview", permission="android.permission.INTERNET"):
        return [subprocess.CompletedProcess([], signature_status, "Verifies\n", "bad signature" if signature_status else ""),
                subprocess.CompletedProcess([], 0, f"package: name='{package}' versionCode='36' versionName='1.5.1'\n", ""),
                subprocess.CompletedProcess([], 0, f"uses-permission: name='{permission}'\n", "")]

    def inspect(self, outputs):
        with mock.patch.object(verify.subprocess, "run", side_effect=outputs) as run:
            result = verify.inspect_apk(self.apk, self.tools, self.evidence, self.expected)
        return result, run

    def test_windows_inspection_preserves_signature_metadata_and_permission_commands(self):
        result, run = self.inspect(self.outputs())
        self.assertTrue(result["signatureVerified"])
        self.assertEqual(result["permissions"], ["android.permission.INTERNET"])
        self.assertEqual(run.call_count, 3)
        for call in run.call_args_list:
            self.assertIsInstance(call.args[0], list)
            self.assertEqual(call.args[0][-1], str(self.apk))
            self.assertFalse(call.kwargs.get("shell", False))
            self.assertEqual(call.kwargs["timeout"], 90)
        self.assertEqual(run.call_args_list[0].args[0][-4:], ["verify", "--verbose", "--print-certs", str(self.apk)])
        self.assertEqual(run.call_args_list[1].args[0][1:3], ["dump", "badging"])
        self.assertEqual(run.call_args_list[2].args[0][1:3], ["dump", "permissions"])

    def test_signer_failure_is_retained_in_evidence_and_stops_inspection(self):
        with mock.patch.object(verify.subprocess, "run", side_effect=self.outputs(signature_status=1)) as run:
            with self.assertRaisesRegex(RuntimeError, "apksigner.txt"):
                verify.inspect_apk(self.apk, self.tools, self.evidence, self.expected)
        self.assertEqual(run.call_count, 1)
        self.assertIn("bad signature", (self.evidence / "apksigner.txt").read_text())

    def test_identity_mismatch_remains_a_failure(self):
        with self.assertRaisesRegex(ValueError, "APK package does not match"):
            self.inspect(self.outputs(package="com.unexpected.app"))

    def test_forbidden_permission_remains_a_failure(self):
        with self.assertRaisesRegex(ValueError, "forbidden permissions"):
            self.inspect(self.outputs(permission="android.permission.RECORD_AUDIO"))


if __name__ == "__main__":
    unittest.main()
