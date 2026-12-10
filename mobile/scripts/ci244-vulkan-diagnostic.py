#!/usr/bin/env python3
"""One manual, frozen CI244 Vulkan comparison; never a release acceptance gate.

The existing emulator action installs the SDK and boots the control once. Only
an independently supervised SIGSEGV at the original cold-recreation boundary
permits one fresh-AVD treatment, using that same installation and native driver.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
from importlib.metadata import version as package_version
import json
import os
from pathlib import Path
import re
from runpy import run_path
import signal
import shutil
import subprocess
import sys
import time
import zipfile

SOURCE_HEAD = "309557393112a39392b030d46b8a8b2829f9aea5"
SOURCE_MERGE = "d9bac149315f622c8b459f4a67cafe3690874473"
SOURCE_TREE = "9e643542d6b0e8047d815256415da955860214d8"
APK_SHA = "c0ebf0c23f2d046334f25b962a8c08e3577c754bc702d26d6362d28653e001a8"
SIGNER_SHA = "fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c"
OFFLINE_SHA = "6e99728632127e35729c0d5a6ca5749e3975eee7a0a67f04aec6c077b43dd34e"
SOURCE_FINGERPRINT = "8d23e6f05e2eb4c0e51b154f326f0c6dbed03cfc442f7cfb20e9b88840a0b7d8"
RAW_SOURCE_FINGERPRINT = "1c63d6c4ec52f9067fd59c013db21015f49d3f83e671c15408d5bc875d77dd02"
RAW_PACKAGE_SHA = "6ce85b44fbc3bb8c8c5894d55e44b5beb3f55afc2f86f38937cc013745b727dc"
PREBUILD_PACKAGE_SHA = "277ddcf2c6d30c536ddb0b888f50bdc322f835d6c2145b60bcf9d4fd556c36d6"
LAUNCHER_SHA = "5c48296df39c35bad694a361312e3c9915e47d4061eed475b061c98625599173"
PACKAGE = "com.madgercoin.preview"
IMAGE = "system-images;android-35;default;x86_64"
CONTROL_AVD = "madger-ci244-control"
TREATMENT_AVD = "madger-ci244-vulkan-off"
SERIAL = "emulator-5554"
OPTIONS = ["-no-window", "-gpu", "swiftshader", "-no-snapshot", "-noaudio", "-no-boot-anim"]
DRIVER_TIMEOUT = 600
MANIFEST = {"githubRunId": 48219037556, "githubArtifactId": 16246226522,
            "sha256": APK_SHA, "package": PACKAGE, "version": "1.5.1", "buildNumber": 36,
            "sourceRevision": SOURCE_MERGE, "sourceHeadRevision": SOURCE_HEAD}


def utc():
    return datetime.now(timezone.utc).isoformat()


def sha(path):
    result = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(value, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def command(arguments, *, cwd=None, env=None, timeout=90, check=True, input_text=None):
    return subprocess.run([str(value) for value in arguments], cwd=cwd, env=env,
                          input=input_text, text=True, capture_output=True,
                          timeout=timeout, check=check)


def require_manual_context(environ=None):
    env = os.environ if environ is None else environ
    if (env.get("GITHUB_EVENT_NAME") != "workflow_dispatch"
            or env.get("MADGER_CI244_DIAGNOSTIC") != "ci244-vulkan-diagnostic"
            or env.get("GITHUB_REPOSITORY") != "madgercoin/madger"
            or env.get("GITHUB_REF") != "refs/heads/feat/open-ways-fluid-travel-20261207"
            or env.get("GITHUB_RUN_ATTEMPT") != "1"):
        raise ValueError("Requires an explicit first-attempt manual diagnostic on the draft development branch")


def frozen_source(source):
    source = Path(source).resolve()
    head = command(["git", "rev-parse", "HEAD"], cwd=source).stdout.strip()
    tree = command(["git", "rev-parse", "HEAD^{tree}"], cwd=source).stdout.strip()
    if head != SOURCE_HEAD or tree != SOURCE_TREE:
        raise ValueError("Diagnostic source checkout is not the frozen CI244 head/tree")
    command(["git", "diff", "--exit-code", SOURCE_HEAD, "--", ".",
             ":(exclude)mobile/expedition-preview-build.json"], cwd=source)
    scripts = source / "mobile/scripts"
    names = ("android-expedition-smoke.py", "verify-expedition-apk.py",
             "android_build_tools.py", "package-android-preview.py",
             "prepare-offline-game.mjs", "verify-native-gl-abis.py", "emulator-exit-supervisor.py")
    return {"head": head, "tree": tree, "packagedMerge": SOURCE_MERGE,
            "harnessFiles": {name: sha(scripts / name) for name in names}}


def verified_prebuild_package(raw):
    """Only CI244's two already verified Expo prebuild script rewrites."""
    if hashlib.sha256(raw).hexdigest() != RAW_PACKAGE_SHA:
        raise ValueError("Raw package is not the exact reviewed CI244 source")
    value = json.loads(raw)
    if value["scripts"]["android"] != "expo start --android" or value["scripts"]["ios"] != "expo start --ios":
        raise ValueError("Unexpected prebuild script inputs")
    value["scripts"]["android"] = "expo run:android"
    value["scripts"]["ios"] = "expo run:ios"
    prepared = (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode()
    if hashlib.sha256(prepared).hexdigest() != PREBUILD_PACKAGE_SHA:
        raise ValueError("Prepared package differs from the exact reviewed CI244 build transform")
    return prepared


def verify_offline_source(source, evidence):
    path = Path(source) / "mobile/package.json"
    original = path.read_bytes()
    prepared = verified_prebuild_package(original)
    # Expo prebuild rewrote only these two launch scripts before producing the
    # CI244 export. Restore the raw source even if the original verifier fails.
    try:
        path.write_bytes(prepared)
        result = command(["node", Path(source) / "mobile/scripts/prepare-offline-game.mjs", "--verify"],
                         cwd=source, check=False)
        (Path(evidence) / "offline-source-verification.log").write_text(result.stdout + result.stderr, encoding="utf-8")
        if result.returncode:
            raise ValueError("Original offline verifier rejected the exact CI244 prebuild source")
    finally:
        path.write_bytes(original)
    return {"rawSourceFingerprint": RAW_SOURCE_FINGERPRINT, "preparedSourceFingerprint": SOURCE_FINGERPRINT,
            "rawPackageSha256": RAW_PACKAGE_SHA, "preparedPackageSha256": PREBUILD_PACKAGE_SHA,
            "onlyChangedFields": {"scripts.android": "expo run:android", "scripts.ios": "expo run:ios"},
            "rawSourceRestored": sha(path) == RAW_PACKAGE_SHA}


def verify(source, artifact, out):
    require_manual_context()
    source, artifact, out = Path(source).resolve(), Path(artifact).resolve(), Path(out).resolve()
    if (out / "verification.json").exists():
        raise ValueError("Refusing to reuse a prior diagnostic verification")
    provenance = frozen_source(source)
    out.mkdir(parents=True, exist_ok=True)
    apk = artifact / "android/app/build/outputs/apk/release/app-release.apk"
    if sha(apk) != APK_SHA or apk.stat().st_size != 140946008:
        raise ValueError("Artifact APK differs from the reviewed CI244 bytes")
    build = read_json(artifact / "android-delivery/build-verification.json")
    if (build.get("apkSha256") != APK_SHA or build.get("sourceRevision") != SOURCE_MERGE
            or build.get("signerSha256") != SIGNER_SHA
            or build.get("offlineAssets", {}).get("manifestSha256") != OFFLINE_SHA):
        raise ValueError("Build artifact identity differs from the reviewed CI244 evidence")
    # Only this isolated frozen checkout receives a diagnostic selection file.
    write_json(source / "mobile/expedition-preview-build.json", MANIFEST)
    inspected = out / "apk-verification"
    inspected.mkdir()
    # The evidence artifact must not republish an installer from a diagnostic.
    target = out.parent / "ci244-verified.apk"
    if target.exists():
        raise ValueError("Refusing to overwrite an earlier diagnostic APK")
    env = dict(os.environ, MADGER_ANDROID_APK=str(target),
               MADGER_ANDROID_EVIDENCE_DIR=str(inspected),
               MADGER_SOURCE_ARTIFACT_DIR=str(artifact), GITHUB_ENV=str(out / "verified.env"))
    result = command([sys.executable, source / "mobile/scripts/verify-expedition-apk.py"],
                     cwd=source, env=env, timeout=180, check=False)
    (inspected / "verification.log").write_text(result.stdout + result.stderr, encoding="utf-8")
    if result.returncode or read_json(inspected / "apk-verification.json").get("status") != "passed":
        raise ValueError("Original APK source/signature/permission verification failed")
    cert = re.search(r"Signer #1 certificate SHA-256 digest: ([0-9a-fA-F]{64})",
                     (inspected / "apksigner.txt").read_text(encoding="utf-8"))
    if not cert or cert[1].lower() != SIGNER_SHA:
        raise ValueError("Actual verified signer differs from the CI244 signer")
    package_verifier = run_path(str(source / "mobile/scripts/package-android-preview.py"))
    offline = source / "mobile/.offline-game"
    if offline.exists():
        raise ValueError("Frozen checkout already contains an offline export")
    with zipfile.ZipFile(target) as archive:
        manifest = archive.read("assets/expedition/offline-manifest.json")
        if hashlib.sha256(manifest).hexdigest() != OFFLINE_SHA:
            raise ValueError("APK offline manifest differs from the reviewed source export")
        report = package_verifier["verify_offline_assets"](archive, manifest)
        if report["sourceFingerprint"] != SOURCE_FINGERPRINT or report["fileCount"] != 176:
            raise ValueError("CI244 offline source identity differs")
        # The existing verifier rejects duplicate/traversing inventory names.
        for name in ["offline-manifest.json", *(item["path"] for item in json.loads(manifest)["files"])]:
            destination = offline / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.open("assets/expedition/" + name) as src, destination.open("wb") as dst:
                shutil.copyfileobj(src, dst)
    prebuild = verify_offline_source(source, inspected)
    node_version = command(["node", "--version"]).stdout.strip()
    if not re.fullmatch(r"v22\.\d+\.\d+", node_version):
        raise ValueError("The diagnostic offline verifier requires its explicit Node22 toolchain")
    frozen_source(source)
    abi = command([sys.executable, source / "mobile/scripts/verify-native-gl-abis.py", target], cwd=source)
    (inspected / "native-abi-verification.log").write_text(abi.stdout + abi.stderr, encoding="utf-8")
    provenance.update(status="passed", verifiedUtc=utc(), apk=str(target), apkSha256=sha(target),
                      signerSha256=cert[1].lower(), offlineAssets=report,
                      verifiedPrebuildTransformation=prebuild,
                      offlineVerifierNodeVersion=node_version,
                      diagnosticControllerSha256=sha(__file__), diagnosticRevision=os.environ.get("GITHUB_SHA"),
                      physicalDeviceTest=False, nativeAcceptance=False)
    write_json(out / "verification.json", provenance)
    return provenance


def verified_context(source, out):
    proof = read_json(Path(out) / "verification.json")
    current = frozen_source(source)
    if (proof.get("status") != "passed" or proof.get("apkSha256") != APK_SHA
            or proof.get("signerSha256") != SIGNER_SHA
            or proof.get("offlineAssets", {}).get("manifestSha256") != OFFLINE_SHA
            or any(proof.get(key) != current[key] for key in current)
            or sha(proof["apk"]) != APK_SHA):
        raise ValueError("Frozen source or verified APK changed before input")
    return proof


def inventory(root):
    root = Path(root).resolve()
    result = {}
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root).as_posix()
        if path.is_symlink():
            if not path.resolve().is_relative_to(root):
                raise ValueError("SDK symlink escapes its reviewed installation")
            result[name] = {"symlink": os.readlink(path)}
        elif path.is_file():
            result[name] = {"bytes": path.stat().st_size, "sha256": sha(path)}
    if not result:
        raise ValueError("Missing installed SDK files")
    return result


def sdk_identity(sdk):
    sdk = Path(sdk)
    if sha(sdk / "emulator/emulator") != LAUNCHER_SHA:
        raise ValueError("Emulator launcher differs from actual CI244 build16970787")
    props = (sdk / "emulator/source.properties").read_text(encoding="utf-8")
    if not re.search(r"^Pkg\.Revision\s*=\s*37\.3\.10\s*$", props, re.M):
        raise ValueError("Emulator package revision is not 37.3.10")
    image = sdk / "system-images/android-35/default/x86_64"
    for directory in (sdk / "emulator", image):
        for name in ("source.properties", "package.xml"):
            if not (directory / name).is_file():
                raise ValueError("Required SDK package metadata is absent")
    return {"emulator": inventory(sdk / "emulator"), "image": inventory(image),
            "emulatorProperties": props,
            "imageProperties": (image / "source.properties").read_text(encoding="utf-8"),
            "imagePackage": IMAGE, "emulatorBuild": 16970787}


def avd_config(path):
    values = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    if not values:
        raise ValueError("Missing AVD configuration")
    return values


def equivalent_avds(control, treatment):
    # avdmanager necessarily assigns distinct names to two pristine AVDs.
    ignored = {"AvdId", "avd.ini.displayname"}
    a = {key: value for key, value in control.items() if key not in ignored}
    b = {key: value for key, value in treatment.items() if key not in ignored}
    if a != b or a.get("hw.cpu.ncore") != "2":
        raise ValueError("Fresh treatment AVD hardware/image differs from control")
    return a


def supervisor(source):
    return run_path(str(Path(source) / "mobile/scripts/emulator-exit-supervisor.py"))


def prelaunch(source, sdk, avd_home, out):
    require_manual_context()
    source, sdk, avd_home, out = map(Path, (source, sdk, avd_home, out))
    verified_context(source, out)
    if (out / "prelaunch.json").exists():
        raise ValueError("This diagnostic has already prepared its control")
    baseline = sdk_identity(sdk)
    control_path = avd_home / (CONTROL_AVD + ".avd/config.ini")
    control = avd_config(control_path)
    treatment_path = avd_home / (TREATMENT_AVD + ".avd")
    if treatment_path.exists() or (avd_home / (TREATMENT_AVD + ".ini")).exists():
        raise ValueError("Treatment AVD must be newly created, never reused")
    result = command([sdk / "cmdline-tools/latest/bin/avdmanager", "create", "avd",
                      "--name", TREATMENT_AVD, "--package", IMAGE, "--device", "pixel_6"],
                     input_text="no\n", timeout=90)
    (out / "fresh-avd-creation.log").write_text(result.stdout + result.stderr, encoding="utf-8")
    with (treatment_path / "config.ini").open("a", encoding="utf-8") as stream:
        stream.write("\nhw.cpu.ncore=2\n")
    treatment = avd_config(treatment_path / "config.ini")
    equivalent_avds(control, treatment)
    write_json(out / "prelaunch.json", {"status": "prepared", "preparedUtc": utc(),
               "sdk": baseline, "controlConfig": control, "treatmentConfig": treatment,
               "treatmentPristineFiles": inventory(treatment_path),
               "controlOptions": OPTIONS, "treatmentOnlyExtra": ["-feature", "-Vulkan"],
               "scope": "Diagnostic only; no legacy, world-journey or physical-device acceptance"})
    supervisor(source)["install"](sdk, out / "control/host-diagnostics")


def child_report(directory):
    files = list(Path(directory).glob("emulator-child-*.json"))
    if len(files) != 1:
        raise ValueError("Expected exactly one supervised emulator launch for this arm")
    return read_json(files[0])


def graphics_proof(report, *, vulkan_off):
    lines = [item.get("line", "") for item in report.get("diagnosticLines", [])]
    if (not report.get("qemuProcessObserved") or report.get("launcherSha256") != LAUNCHER_SHA
            or not any("Android emulator version 37.3.10.0 (build_id 16970787)" in line for line in lines)
            or not any("Graphics Adapter Android Emulator OpenGL ES Translator (Google SwiftShader)" in line for line in lines)):
        raise ValueError("Actual emulator/GLES startup does not match CI244")
    disabled = any("Feature 'Vulkan'" in line and "overridden to 'disabled'" in line for line in lines)
    selected = any("Selecting Vulkan device: SwiftShader Device" in line for line in lines)
    if (vulkan_off and (not disabled or selected)) or (not vulkan_off and (disabled or not selected)):
        raise ValueError("Actual Vulkan feature state does not match this diagnostic arm")
    return {"vulkanFeatureDisabled": disabled, "vulkanDeviceSelected": selected,
            "gles": "Google SwiftShader", "emulator": "37.3.10.0 build16970787"}


def adb(sdk, *arguments, check=True, timeout=20):
    return command([Path(sdk) / "platform-tools/adb", "-s", SERIAL, *arguments],
                   check=check, timeout=timeout)


def configure_guest(sdk, *, after_runner=False):
    # Match the pinned action's control boot configuration on the second AVD.
    if not after_runner:
        adb(sdk, "shell", "input", "keyevent", "82")
        for setting in ("window_animation_scale", "transition_animation_scale", "animator_duration_scale"):
            adb(sdk, "shell", "settings", "put", "global", setting, "0.0")
    adb(sdk, "shell", "wm", "size", "480x960")
    adb(sdk, "shell", "wm", "density", "160")


def guest_identity(sdk):
    names = ("ro.build.fingerprint", "ro.build.version.release", "ro.build.version.sdk",
             "ro.product.cpu.abi", "ro.product.model", "ro.hardware")
    properties = {name: adb(sdk, "shell", "getprop", name).stdout.strip() for name in names}
    provider = adb(sdk, "shell", "dumpsys", "webviewupdate").stdout
    match = re.search(r"Current WebView package \(name, version\):\s*\(([^,\s]+),\s*([^\s)]+)\)", provider)
    if (properties["ro.build.version.sdk"] != "35" or properties["ro.product.cpu.abi"] != "x86_64"
            or not properties["ro.build.fingerprint"] or not match
            or match.groups() != ("com.android.webview", "124.0.6367.219")):
        raise ValueError("Actual guest/WebView differs from retained CI244 identity")
    return {"properties": properties, "webview": {"package": match[1], "version": match[2]},
            "displaySize": adb(sdk, "shell", "wm", "size").stdout.strip(),
            "displayDensity": adb(sdk, "shell", "wm", "density").stdout.strip()}


def parse_time(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def control_reproduced(exit_proof, native, arm):
    """Fail closed on unrelated, intentional, boot-time or stale host exits."""
    if (exit_proof.get("status") != "completed" or not exit_proof.get("qemuProcessObserved")
            or exit_proof.get("returnCode") != -11 or exit_proof.get("signal") != 11
            or exit_proof.get("receivedSignals") != [] or not exit_proof.get("streamDrainComplete")):
        return False, "Control did not produce a complete unsolicited supervised QEMU SIGSEGV"
    try:
        graphics_proof(exit_proof, vulkan_off=False)
        if not (parse_time(exit_proof["startedUtc"]) <= parse_time(arm["startedUtc"])
                < parse_time(exit_proof["completedUtc"]) <= parse_time(arm["observedExitUtc"])):
            return False, "Control exit does not belong to this native execution interval"
    except (KeyError, TypeError, ValueError):
        return False, "Control exit identity or timestamps are incomplete"
    calls = [item.get("name") for item in native.get("automation_calls", [])]
    pids = native.get("application_pids", [])
    if (arm.get("driverReturnCode") != 1 or native.get("status") != "failed"
            or native.get("apk_sha256") != APK_SHA or native.get("package") != PACKAGE
            or native.get("hub_reentry") or len(set(pids)) < 2
            or not all(isinstance(pid, str) and pid.isdecimal() for pid in pids)
            or "screenshot:uiautomator:hub-02-market-accepted" not in calls
            or "adb-tap:LEAVE HUB" not in calls):
        return False, "Control did not reach the original market/cold-recreation failure boundary"
    return True, "Unsolicited SIGSEGV reproduced after market acceptance and cold new-PID recreation"


def wait_child(directory, seconds=5):
    deadline = time.monotonic() + seconds
    while True:
        report = child_report(directory)
        if report.get("status") == "completed" or time.monotonic() >= deadline:
            return report
        time.sleep(.1)


def run_driver(source, sdk, out, name, expected_guest=None):
    arm_dir = Path(out) / name
    proof = verified_context(source, out)
    graphics = graphics_proof(child_report(arm_dir / "host-diagnostics"), vulkan_off=name != "control")
    configure_guest(sdk, after_runner=name == "control")
    guest = guest_identity(sdk)
    write_json(arm_dir / "guest-identity.json", guest)
    if expected_guest is not None and guest != expected_guest:
        raise ValueError("Treatment guest/WebView/display differs from control")
    if (arm_dir / "native").exists() or (arm_dir / "arm.json").exists():
        raise ValueError("Refusing to reuse an earlier native arm report")
    arm = {"status": "running", "startedUtc": utc(), "name": name,
           "apkSha256": APK_SHA, "guest": guest, "graphics": graphics,
           "pythonDependencies": {name: package_version(name) for name in ("uiautomator2", "pillow", "adbutils")},
           "driverTimeoutSeconds": DRIVER_TIMEOUT, "nativeAcceptance": False}
    write_json(arm_dir / "arm.json", arm)
    env = dict(os.environ, MADGER_ANDROID_APK=proof["apk"], MADGER_ANDROID_PACKAGE=PACKAGE,
               MADGER_ANDROID_EVIDENCE_DIR=str(arm_dir / "native"), MADGER_ANDROID_RESET="1",
               MADGER_ANDROID_SERIAL=SERIAL, ANDROID_SERIAL=SERIAL, MADGER_ANDROID_SKIP_INSTALL="0",
               ADB=str(Path(sdk) / "platform-tools/adb"))
    with (arm_dir / "driver.log").open("w", encoding="utf-8") as output:
        process = subprocess.Popen([sys.executable, str(Path(source) / "mobile/scripts/android-expedition-smoke.py")],
                                   cwd=Path(source) / "mobile", env=env, stdout=output,
                                   stderr=subprocess.STDOUT, start_new_session=True)
        try:
            arm["driverReturnCode"] = process.wait(timeout=DRIVER_TIMEOUT)
        except subprocess.TimeoutExpired:
            arm.update(driverReturnCode=None, diagnosticTimeout=True)
            # The isolated driver also owns its adb logcat subprocess. Stop its
            # process group on a diagnostic timeout so it cannot observe the
            # second arm or keep writing into the first arm's evidence.
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait(timeout=5)
    arm["driverCompletedUtc"] = utc()
    exit_proof = wait_child(arm_dir / "host-diagnostics")
    arm.update(status="observed", observedExitUtc=utc(), exitBeforeCleanup=exit_proof)
    child_pid = exit_proof.get("childPid")
    executable = (supervisor(source)["observed_executable"](child_pid)
                  if isinstance(child_pid, int) and child_pid > 0 else None)
    arm["qemuAtHandoff"] = {
        "observedUtc": utc(), "childPid": child_pid, "observedExecutableName": executable,
        "running": (exit_proof.get("status") == "running" and exit_proof.get("qemuProcessObserved") is True
                    and exit_proof.get("receivedSignals") == []
                    and exit_proof.get("returnCode") is None and exit_proof.get("signal") is None
                    and exit_proof.get("completedUtc") is None and executable is not None
                    and executable == exit_proof.get("qemuExecutableName")),
    }
    report_path = arm_dir / "native/report.json"
    native = read_json(report_path) if report_path.is_file() else {}
    arm["nativeStatus"] = native.get("status", "missing")
    write_json(arm_dir / "arm.json", arm)
    return arm, native


def cleanup_arm(source, sdk, out, name, process=None):
    directory = Path(out) / name / "host-diagnostics"
    record = {"startedUtc": utc(), "intentionalShutdown": True, "errors": []}
    try:
        result = adb(sdk, "emu", "kill", check=False, timeout=10)
        record["adbReturnCode"] = result.returncode
    except Exception as error:
        record["errors"].append("ADB shutdown: " + type(error).__name__ + ": " + str(error))
    # A failed console command must not skip cleanup of the launcher we own.
    # Each phase records its own outcome and proceeds to the remaining phases.
    if process is not None:
        try:
            try:
                record["launcherReturnCode"] = process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                # This process was launched by this helper. Never kill unrelated
                # system emulators or accept this intentional signal as evidence.
                record["forcedOwnedLauncherTermination"] = True
                process.terminate()
                try:
                    record["launcherReturnCode"] = process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    record["forcedOwnedLauncherKill"] = True
                    process.kill()
                    record["launcherReturnCode"] = process.wait(timeout=5)
        except Exception as error:
            record["errors"].append("Owned launcher shutdown: " + type(error).__name__ + ": " + str(error))
    try:
        record["exitAfterCleanup"] = wait_child(directory, seconds=10)
        if record["exitAfterCleanup"].get("status") != "completed":
            record["errors"].append("Emulator exit supervision remains incomplete after cleanup")
    except Exception as error:
        record["errors"].append("Exit supervision: " + type(error).__name__ + ": " + str(error))
    finally:
        try:
            supervisor(source)["restore"](sdk, directory, if_installed=True)
        except Exception as error:
            record["errors"].append("Launcher restore: " + type(error).__name__ + ": " + str(error))
        record["completedUtc"] = utc()
        write_json(directory / "cleanup.json", record)
    return record


def boot_treatment(source, sdk, avd_home, out, baseline):
    if sdk_identity(sdk) != baseline["sdk"]:
        raise ValueError("SDK/image bytes changed between arms")
    path = Path(avd_home) / (TREATMENT_AVD + ".avd")
    if inventory(path) != baseline["treatmentPristineFiles"]:
        raise ValueError("Treatment AVD changed after its fresh creation")
    config = avd_config(path / "config.ini")
    if config != baseline["treatmentConfig"]:
        raise ValueError("Pristine treatment configuration changed")
    equivalent_avds(baseline["controlConfig"], config)
    directory = Path(out) / "vulkan-off/host-diagnostics"
    supervisor(source)["install"](sdk, directory)
    # The existing supervisor retains only selected non-secret startup lines.
    # Raw emulator stdout can contain boot identities and is not an artifact.
    process = subprocess.Popen([str(Path(sdk) / "emulator/emulator"), "-port", "5554", "-avd", TREATMENT_AVD,
                                *OPTIONS, "-feature", "-Vulkan"],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    write_json(Path(out) / "vulkan-off/launch.json", {"startedUtc": utc(), "ownedLauncherPid": process.pid,
               "avd": TREATMENT_AVD, "options": [*OPTIONS, "-feature", "-Vulkan"]})
    deadline = time.monotonic() + 180
    try:
        while time.monotonic() < deadline:
            if process.poll() is not None:
                raise RuntimeError("Treatment emulator exited before boot")
            result = adb(sdk, "shell", "getprop", "sys.boot_completed", check=False, timeout=10)
            if result.returncode == 0 and result.stdout.strip() == "1":
                return process
            time.sleep(2)
        raise TimeoutError("Treatment emulator did not boot within the diagnostic budget")
    except BaseException:
        cleanup_arm(source, sdk, out, "vulkan-off", process)
        raise


def run_comparison(source, sdk, avd_home, out):
    require_manual_context()
    source, sdk, avd_home, out = map(Path, (source, sdk, avd_home, out))
    baseline = read_json(out / "prelaunch.json")
    if baseline.get("status") != "prepared" or (out / "comparison.json").exists():
        raise ValueError("Refusing to repeat a diagnostic control or treatment")
    summary = {"status": "running", "startedUtc": utc(), "nativeAcceptance": False,
               "physicalDeviceAcceptance": False, "sourceHead": SOURCE_HEAD, "apkSha256": APK_SHA,
               "scope": "Frozen Expedition driver only; normal full native acceptance remains required",
               "treatmentStarted": False}
    write_json(out / "comparison.json", summary)
    try:
        try:
            control, native = run_driver(source, sdk, out, "control")
            eligible, reason = control_reproduced(control["exitBeforeCleanup"], native, control)
            summary.update(controlReproduced=eligible, controlReason=reason)
            write_json(out / "comparison.json", summary)
        finally:
            cleaned = cleanup_arm(source, sdk, out, "control")
        if cleaned["errors"]:
            raise RuntimeError("Control cleanup is incomplete; treatment prohibited")
        if not eligible:
            summary.update(status="inconclusive", conclusion="Control did not reproduce the original supervised failure; treatment not started")
            return 2
        process = boot_treatment(source, sdk, avd_home, out, baseline)
        summary["treatmentStarted"] = True
        write_json(out / "comparison.json", summary)
        try:
            treatment, treatment_native = run_driver(source, sdk, out, "vulkan-off", control["guest"])
            summary.update(status="diagnostic-complete", treatmentNativeStatus=treatment["nativeStatus"],
                           treatmentDriverReturnCode=treatment["driverReturnCode"],
                           treatmentExitBeforeCleanup=treatment["exitBeforeCleanup"],
                           treatmentQemuAtHandoff=treatment.get("qemuAtHandoff"))
            if (treatment["driverReturnCode"] == 0 and treatment_native.get("status") == "passed"
                    and treatment_native.get("apk_sha256") == APK_SHA
                    and treatment_native.get("package") == PACKAGE):
                if treatment.get("qemuAtHandoff", {}).get("running") is True:
                    summary["conclusion"] = "Frozen Expedition passed with Vulkan disabled and QEMU remained running at handoff; diagnostic evidence only, not full native acceptance"
                elif treatment["exitBeforeCleanup"].get("status") == "completed":
                    summary["conclusion"] = "Frozen driver passed, but the supervised emulator exited before intentional cleanup; no successful treatment or fix established"
                else:
                    summary["conclusion"] = "Frozen driver passed, but QEMU liveness at handoff was not verified; diagnostic outcome is inconclusive"
            else:
                summary["conclusion"] = "Vulkan-disabled arm did not pass the unchanged frozen Expedition driver; no acceptance or fix established"
        finally:
            cleaned = cleanup_arm(source, sdk, out, "vulkan-off", process)
        if cleaned["errors"]:
            raise RuntimeError("Treatment cleanup is incomplete; see retained diagnostic evidence")
        return 0
    except Exception as error:
        summary.update(status="incomplete", errorType=type(error).__name__, error=str(error),
                       treatmentStarted=(out / "vulkan-off/launch.json").exists())
        raise
    finally:
        summary["completedUtc"] = utc()
        write_json(out / "comparison.json", summary)


def finalize(source, sdk, out):
    """Always restore an installed wrapper, including failed action startup."""
    out = Path(out)
    for name in ("vulkan-off", "control"):
        directory = out / name / "host-diagnostics"
        metadata = directory / "emulator-supervisor-installation.json"
        if metadata.exists() and read_json(metadata).get("status") == "installed":
            supervisor(source)["restore"](sdk, directory, if_installed=True)
    path = out / "comparison.json"
    if not path.exists():
        write_json(path, {"status": "incomplete", "nativeAcceptance": False,
                         "conclusion": "Diagnostic did not reach the comparison controller",
                         "completedUtc": utc()})
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        value = read_json(path)
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a", encoding="utf-8") as stream:
            stream.write("## CI244 Vulkan diagnostic — not native release acceptance\n\n")
            stream.write("Status: **" + value["status"] + "**.\n\n" + value.get("conclusion", "See retained diagnostic reports.") + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("context", "verify", "prelaunch", "run", "finalize"))
    parser.add_argument("--source")
    parser.add_argument("--artifact")
    parser.add_argument("--sdk", default=os.environ.get("ANDROID_HOME"))
    parser.add_argument("--avd-home", default=os.environ.get("ANDROID_AVD_HOME"))
    parser.add_argument("--out")
    args = parser.parse_args()
    if args.operation == "context":
        require_manual_context()
        return 0
    if not args.source or not args.out:
        parser.error("Source and evidence paths are required")
    if args.operation == "verify":
        if not args.artifact:
            parser.error("Artifact path is required")
        verify(args.source, args.artifact, args.out)
    elif args.operation == "finalize":
        finalize(args.source, args.sdk, args.out)
    else:
        if not args.sdk or not args.avd_home:
            parser.error("Installed SDK and AVD paths are required")
        if args.operation == "prelaunch":
            prelaunch(args.source, args.sdk, args.avd_home, args.out)
        else:
            return run_comparison(args.source, args.sdk, args.avd_home, args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
