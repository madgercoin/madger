"""Keep real WAY-02 acceptance required in the existing CI jobs, without a GPU.

The shell probes execute only temporary recording stubs. They prove effective
per-command environment and failure propagation, never gameplay or APK quality.
"""
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import textwrap
import unittest


ROOT = Path(__file__).resolve().parents[2]
MOBILE = (ROOT / ".github/workflows/mobile-ci.yml").read_text()
EXACT = (ROOT / ".github/workflows/expedition-preview-qa.yml").read_text()
FULL = "android-preview-suite.py"
WORLD = "android-world-journey-smoke.py"


def job(source, name):
    match = re.search(r"^  " + re.escape(name) + r":\n(.*?)(?=^  [\w-]+:|\Z)", source, re.M | re.S)
    if not match:
        raise AssertionError("Required job missing: " + name)
    return match[0]


def step_with(source, marker):
    steps = re.split(r"(?=^      - )", source, flags=re.M)
    matches = [step for step in steps if marker in step]
    if len(matches) != 1:
        raise AssertionError("Expected one required invocation: " + marker)
    return matches[0]


def require_browser_flag(source):
    step = step_with(job(source, "world-journey-browser"), "run: node scripts/world-journey-browser-smoke.cjs")
    if re.search(r"^        (?:if|continue-on-error):", step, re.M):
        raise AssertionError("World browser acceptance must remain required")
    for flag in ("MADGER_WAY02_CONTINUE", "MADGER_LATCHFORD_EXPLORE", "MADGER_REEDBANK_KITCHEN"):
        if not re.search(r"^          " + flag + r": ['\"]1['\"]$", step, re.M):
            raise AssertionError("Missing effective required scope: " + flag)
    return step


def native_commands(source, name):
    body = job(source, name)
    action = step_with(body, "uses: reactivecircus/android-emulator-runner@")
    if re.search(r"^        (?:if|continue-on-error):", action, re.M):
        raise AssertionError("Native acceptance must remain required")
    # Mobile CI keeps both drivers in the existing monitored, fail-fast shell.
    # Selected-APK QA uses separate action script lines (each fresh shell).
    if name == "android-runtime":
        line = next(line.strip() for line in action.splitlines() if line.strip().startswith("bash -c "))
        argv = shlex.split(line)
        if argv[:2] != ["bash", "-c"] or len(argv) != 3 or not argv[2].startswith("set -eu;"):
            raise AssertionError("Native suite lost its fail-fast shell")
        commands = argv[2].split(" EXIT; ", 1)[1].split("; ")
    else:
        commands = [line.strip() for line in action.splitlines() if FULL in line or WORLD in line]
    if len(commands) != 2 or not commands[0].endswith(FULL) or not commands[1].endswith(WORLD):
        raise AssertionError("Require one original full/Classic suite, then one world suite")
    return commands


def probe_commands(commands, fail_scope=""):
    """Run only these extracted environment assignments with inert driver stubs."""
    with tempfile.TemporaryDirectory() as temporary:
        root = Path(temporary)
        events = root / "invocations.jsonl"
        stub = textwrap.dedent("""\
            import json, os, sys
            from pathlib import Path
            scope = 'world' if Path(__file__).name == 'android-world-journey-smoke.py' else 'full'
            event = dict(scope=scope, way02=os.environ.get('MADGER_ANDROID_WAY02'),
                         reedbank=os.environ.get('MADGER_ANDROID_REEDBANK'),
                         reset=os.environ.get('MADGER_ANDROID_RESET'), apk=os.environ.get('MADGER_ANDROID_APK'),
                         evidence=os.environ.get('MADGER_ANDROID_EVIDENCE_DIR'))
            with open(os.environ['PROBE_EVENTS'], 'a') as stream: stream.write(json.dumps(event)+'\\n')
            if scope == os.environ.get('PROBE_FAIL_SCOPE'): sys.exit(23)
            if scope == 'world' and event['way02'] != '1': sys.exit(24)
            if scope == 'world' and event['reedbank'] != '1': sys.exit(25)
        """)
        for folder in (root / "scripts", root / "mobile/scripts"):
            folder.mkdir(parents=True)
            for name in (FULL, WORLD):
                (folder / name).write_text(stub)
        prepared = [command.replace('/tmp/madger-android-qa/bin/python', shlex.quote(sys.executable))
                    .replace('"$RUNNER_TEMP/expedition-qa-venv/bin/python"', shlex.quote(sys.executable))
                    for command in commands]
        env = {**os.environ, "PROBE_EVENTS": str(events), "PROBE_FAIL_SCOPE": fail_scope,
               "MADGER_ANDROID_APK": str(root / "verified.apk"), "MADGER_ANDROID_RESET": "1",
               "MADGER_ANDROID_EVIDENCE_DIR": str(root / "evidence")}
        env.pop("MADGER_ANDROID_WAY02", None)
        env.pop("MADGER_ANDROID_REEDBANK", None)
        # The emulator action aborts after a failed script line; set -e models
        # that same behavior for its two independent selected-APK commands.
        result = subprocess.run(["bash", "-ec", "\n".join(prepared)], cwd=root, env=env,
                                capture_output=True, text=True, timeout=10)
        observed = [json.loads(line) for line in events.read_text().splitlines()] if events.exists() else []
        return result, observed


class WorldWorkflowContracts(unittest.TestCase):
    def test_browser_requires_full_latchford_and_way02_once(self):
        require_browser_flag(MOBILE)
        browser = job(MOBILE, "world-journey-browser")
        self.assertEqual(browser.count("run: node scripts/world-journey-browser-smoke.cjs"), 1)
        contracts = step_with(browser, "scripts/test-visible-road-input.cjs")
        self.assertIn("scripts/test-latchford-arrival-browser.cjs", contracts)
        self.assertIn("scripts/test-way02-browser-continuation.cjs", contracts)
        self.assertIn("scripts/test-reedbank-browser-inputs.cjs", contracts)

    def test_browser_scope_cannot_be_missing_disabled_or_optional(self):
        for flag in ("MADGER_WAY02_CONTINUE", "MADGER_LATCHFORD_EXPLORE", "MADGER_REEDBANK_KITCHEN"):
            for value in ("0", "true", ""):
                changed = MOBILE.replace(flag + ": '1'", flag + ": '" + value + "'")
                with self.subTest(flag=flag, value=value), self.assertRaises(AssertionError):
                    require_browser_flag(changed)
        changed = MOBILE.replace("        run: node scripts/world-journey-browser-smoke.cjs",
                                 "        continue-on-error: true\n        run: node scripts/world-journey-browser-smoke.cjs")
        with self.assertRaises(AssertionError):
            require_browser_flag(changed)

    def test_native_flag_reaches_world_only_with_same_apk_and_fresh_save(self):
        for source, name in ((MOBILE, "android-runtime"), (EXACT, "exact-apk-smoke")):
            with self.subTest(job=name):
                result, calls = probe_commands(native_commands(source, name))
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual([call["scope"] for call in calls], ["full", "world"])
                self.assertIsNone(calls[0]["way02"])
                self.assertIsNone(calls[0]["reedbank"])
                self.assertEqual(calls[1]["way02"], "1")
                self.assertEqual(calls[1]["reedbank"], "1")
                self.assertEqual(calls[1]["reset"], "1")
                self.assertEqual(calls[0]["apk"], calls[1]["apk"])
                self.assertEqual(calls[1]["evidence"], calls[0]["evidence"] + "/world-journey")

    def test_native_missing_flag_and_either_suite_failure_cannot_pass(self):
        for source, name in ((MOBILE, "android-runtime"), (EXACT, "exact-apk-smoke")):
            commands = native_commands(source, name)
            for fail_scope, expected in (("full", ["full"]), ("world", ["full", "world"])):
                with self.subTest(job=name, failure=fail_scope):
                    result, calls = probe_commands(commands, fail_scope)
                    self.assertEqual(result.returncode, 23, result.stderr)
                    self.assertEqual([call["scope"] for call in calls], expected)
            with self.subTest(job=name, failure="removed scope"):
                result, _ = probe_commands([command.replace("MADGER_ANDROID_WAY02=1 ", "") for command in commands])
                self.assertEqual(result.returncode, 24, result.stderr)
            with self.subTest(job=name, failure="removed Kitchen scope"):
                result, _ = probe_commands([command.replace("MADGER_ANDROID_REEDBANK=1 ", "") for command in commands])
                self.assertEqual(result.returncode, 25, result.stderr)

    def test_outer_browser_allowance_does_not_expand_internal_gameplay_deadlines(self):
        scripts = ROOT / "mobile/scripts"
        way01 = (scripts / "world-journey-browser-smoke.cjs").read_text()
        way02 = (scripts / "way02-journey-browser.cjs").read_text()
        kitchen = (scripts / "reedbank-kitchen-browser.cjs").read_text()
        self.assertIn("journeyDeadline=journeyBegan+180000", way01)
        self.assertIn("journeyDeadline=journeyBegan+180000", way02)
        self.assertIn("SCOPE_MS=360000", kitchen)
        self.assertIn("deadline=began+SCOPE_MS", kitchen)
        require_browser_flag(MOBILE)

    def test_existing_deadlines_required_jobs_artifacts_and_source_gates_remain(self):
        for source, name, minutes in ((MOBILE, "world-journey-browser", 20),
                                      (MOBILE, "android-runtime", 30), (EXACT, "exact-apk-smoke", 35)):
            body = job(source, name)
            self.assertIn("    timeout-minutes: " + str(minutes) + "\n", body)
            upload = step_with(body, "uses: actions/upload-artifact@v4") if name != "exact-apk-smoke" else step_with(body, "name: Upload APK verification and native test evidence")
            self.assertIn("if: always()", upload)
        publish = job(MOBILE, "publish-preview")
        self.assertRegex(publish, r"needs: \[[^\]\n]*android-runtime[^\]\n]*world-journey-browser[^\]\n]*\]")
        runtime = job(MOBILE, "android-runtime")
        self.assertIn("test_android_reedbank_kitchen_smoke.py", runtime)
        self.assertLess(runtime.index("uses: actions/setup-node@v4"), runtime.index("test_android_reedbank_kitchen_smoke.py"))
        self.assertIn("node-version: 22", runtime)
        self.assertIn("gpu: [lavapipe, swiftshader]", runtime)
        self.assertIn("fail-fast: false", runtime)
        self.assertIn("needs: android-preview", runtime)
        selected = job(EXACT, "exact-apk-smoke")
        self.assertIn("test_android_reedbank_kitchen_smoke.py", selected)
        self.assertLess(selected.index("uses: actions/setup-node@v4"), selected.index("test_android_reedbank_kitchen_smoke.py"))
        self.assertIn("node-version: 22", selected)
        self.assertLess(selected.index("run: python3 mobile/scripts/verify-expedition-apk.py\n"), selected.index("uses: reactivecircus/android-emulator-runner@"))
        diagnostic = job(EXACT, "ci244-vulkan-diagnostic")
        self.assertNotIn("MADGER_ANDROID_WAY02", diagnostic)
        self.assertNotIn(WORLD, diagnostic)


if __name__ == "__main__":
    unittest.main()
