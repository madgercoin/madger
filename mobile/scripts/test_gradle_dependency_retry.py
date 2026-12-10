"""Regression coverage for CI's real dependency failure and fail-fast boundaries."""
import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import sys
import unittest

spec = importlib.util.spec_from_file_location(
    "gradle_retry", Path(__file__).with_name("run-gradle-with-retry.py"))
retry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(retry)

# Failure reason from Mobile CI run 47971967746, job 147161506348.
PORTAL_FAILURE = """
* What went wrong:
Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', version: '1.0.0'] was not found in any of the following sources:
- Gradle Core Plugins (plugin is not in 'org.gradle' namespace)
- Included Builds (No included builds contain this plugin)
- Plugin Repositories (could not resolve plugin artifact 'org.gradle.toolchains.foojay-resolver-convention:org.gradle.toolchains.foojay-resolver-convention.gradle.plugin:1.0.0')
  Searched in the following repositories:
    MavenRepo
    Google
    Gradle Central Plugin Repository
* Try:
> Run with --stacktrace option to get the stack trace.
"""
COMPILER_FAILURE = """
* What went wrong:
Execution failed for task ':madger-offline-game:compileReleaseKotlin'.
> Compilation error. See log for more details
* Try:
> Run with --info or --debug option to get more log output.
"""


class DependencyRetryTests(unittest.TestCase):
    def test_real_process_preserves_output_and_failure_exit_status(self):
        with tempfile.TemporaryDirectory() as directory, contextlib.redirect_stdout(io.StringIO()):
            log = Path(directory) / "process.log"
            code = retry.stream_command([sys.executable, "-c",
                "import sys; print('stdout marker'); print('stderr marker', file=sys.stderr); sys.exit(23)"], log)
            self.assertEqual(code, 23)
            output = log.read_text(encoding="utf-8")
            self.assertIn("stdout marker", output)
            self.assertIn("stderr marker", output)

    def test_observed_published_plugin_failure_is_retryable(self):
        self.assertTrue(retry.retryable_resolution_failure(PORTAL_FAILURE))

    def test_unknown_plugin_versions_fail_immediately(self):
        self.assertFalse(retry.retryable_resolution_failure(
            PORTAL_FAILURE.replace("1.0.0", "99.0.0")))
        self.assertFalse(retry.retryable_resolution_failure(
            PORTAL_FAILURE.replace(retry.FOOJAY, "com.example.missing")))

    def test_remote_transient_errors_but_not_404_are_retryable(self):
        for message in ("Received status code 429 from server", "HTTP 503", "Read timed out"):
            log = "* What went wrong:\nCould not GET 'https://repo.maven.apache.org/pom'. " + message
            self.assertTrue(retry.retryable_resolution_failure(log), message)
        self.assertFalse(retry.retryable_resolution_failure(
            "* What went wrong:\nCould not GET 'https://repo.maven.apache.org/pom'. "
            "Received status code 404 from server: Not Found"))

    def test_compiler_tests_signing_and_unrelated_log_lines_fail_closed(self):
        for reason in (COMPILER_FAILURE,
                       "* What went wrong:\nExecution failed for task ':test'. There were failing tests.",
                       "* What went wrong:\nKeystore password was incorrect.",
                       "Downloading artifacts\n" + COMPILER_FAILURE,
                       PORTAL_FAILURE + COMPILER_FAILURE,
                       "* What went wrong:\nSyntaxError in source\n" + PORTAL_FAILURE):
            self.assertFalse(retry.retryable_resolution_failure(reason), reason)

    def exercise(self, outcomes):
        calls, waits = [], []
        with tempfile.TemporaryDirectory() as directory:
            def execute(command, log_path):
                calls.append(command)
                code, output = outcomes[min(len(calls) - 1, len(outcomes) - 1)]
                log_path.write_text(output, encoding="utf-8")
                return code
            with contextlib.redirect_stdout(io.StringIO()):
                code = retry.run_build(["./gradlew", "assembleRelease"], "apk",
                                       Path(directory), execute, waits.append)
            logs = [file.read_text(encoding="utf-8") for file in sorted(Path(directory).glob("*.log"))]
        return code, calls, waits, logs

    def test_retry_is_bounded_and_retains_each_failure(self):
        code, calls, waits, logs = self.exercise([(7, PORTAL_FAILURE)])
        self.assertEqual(code, 7)
        self.assertEqual(len(calls), 3)
        self.assertEqual(waits, [5, 10])
        self.assertNotIn("--refresh-dependencies", calls[0])
        self.assertTrue(all("--refresh-dependencies" in call for call in calls[1:]))
        self.assertTrue(all("--stacktrace" in call and "--info" in call for call in calls))
        self.assertEqual(logs, [PORTAL_FAILURE] * 3)

    def test_compiler_failure_after_retry_stops_immediately(self):
        code, calls, waits, logs = self.exercise([(1, PORTAL_FAILURE), (9, COMPILER_FAILURE)])
        self.assertEqual((code, len(calls), waits), (9, 2, [5]))
        self.assertEqual(logs, [PORTAL_FAILURE, COMPILER_FAILURE])

    def test_success_ends_retries_and_initial_compiler_failure_is_not_repeated(self):
        self.assertEqual(self.exercise([(1, PORTAL_FAILURE), (0, "BUILD SUCCESSFUL")])[:1], (0,))
        code, calls, waits, _ = self.exercise([(3, COMPILER_FAILURE)])
        self.assertEqual((code, len(calls), waits), (3, 1, []))


if __name__ == "__main__":
    unittest.main(verbosity=2)
