#!/usr/bin/env python3
"""Retain the emulator child's real exit result without changing its launch.

Linux CI diagnostic only. No arguments, environment values or crash memory are
recorded. The original launcher stays beside its wrapper, with verified bytes.
An observed /proc executable is required before calling the child QEMU.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile
import threading

INSTALLATION = "emulator-supervisor-installation.json"
BACKUP = "emulator.madger-diagnostic-original"
MAX_LINES, MAX_LINE_CHARS = 128, 768
INTERESTING = re.compile(r"(?:Android emulator version|[Gg]raphics backend|[Gg]raphics [Aa][Pp][Ii]|[Gg][Ll][Ee][Ss]|[Oo]pen[Gg][Ll]|[Vv]ulkan|[Ss]wift[Ss]hader|[Ll]avapipe|[Gg][Pp][Uu] emulation|[Ss]egmentation fault|[Ff][Aa][Tt][Aa][Ll]|invalid command-line parameter)")
LOG_PREFIX = re.compile(r"^\s*(?:(?:INFO|WARNING|WARN|ERROR|FATAL|VERBOSE|DEBUG)\s*(?:\||:)|(?:Android emulator version|emulator:|libEGL|libGLES|Segmentation fault))")
SENSITIVE = re.compile(r"\b(?:token|password|secret|authorization|credential|environment|argv|api[-_ ]?key|access[-_ ]?key)\b", re.I)


def utc():
    return datetime.now(timezone.utc).isoformat()


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def atomic_json(path, data):
    target = Path(path)
    descriptor, name = tempfile.mkstemp(prefix=target.name + ".", suffix=".tmp", dir=target.parent)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            stream.write(json.dumps(data, indent=2) + "\n")
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)


def diagnostic_line(raw):
    line = raw.decode("utf-8", errors="replace")
    line = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", line)
    line = "".join(c for c in line if c == "\t" or ord(c) >= 32)
    if LOG_PREFIX.search(line) and "invalid command-line parameter" in line:
        return "ERROR | invalid command-line parameter (argument details omitted)"
    if re.match(r"^\s*FATAL\s*(?:\||:)", line):
        return "FATAL | emulator diagnostic (details omitted)"
    if not LOG_PREFIX.search(line) or not INTERESTING.search(line) or SENSITIVE.search(line):
        return None
    return line[:MAX_LINE_CHARS]


def observed_executable(pid):
    try:
        return Path(os.readlink(f"/proc/{pid}/exe")).name
    except OSError:
        return None


def supervise(real, launcher, arguments, out):
    """Return the child's status; inherited environment and argv are untouched."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    report = {"status": "running", "startedUtc": utc(), "supervisorPid": os.getpid(),
              "launcherSha256": digest(real), "argv0Preserved": True,
              "argumentsForwarded": True, "environmentForwarded": True,
              "qemuProcessObserved": False, "receivedSignals": [], "diagnosticLines": [],
              "interpretation": "A missing completion is incomplete supervision; an exit is not a cause diagnosis."}
    lock = threading.RLock()
    report_path = out / f"emulator-child-{os.getpid()}.json"

    def save():
        with lock:
            atomic_json(report_path, report)

    save()
    try:
        child = subprocess.Popen([str(launcher), *arguments], executable=str(real),
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except OSError as error:
        report.update(status="launch-failed", errorType=type(error).__name__, completedUtc=utc())
        save()
        raise
    report["childPid"] = child.pid
    save()
    done = threading.Event()

    def relay(number, _frame):
        # No file I/O or nested lock acquisition inside a signal handler.
        # The normal child completion records this signal; abrupt loss leaves
        # an explicitly incomplete running record, never a fabricated exit.
        report["receivedSignals"].append(number)
        try:
            child.send_signal(number)
        except ProcessLookupError:
            pass

    handlers = {number: signal.getsignal(number) for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP)}
    for number in handlers:
        signal.signal(number, relay)

    def observe():
        while not done.is_set():
            name = observed_executable(child.pid)
            if name and re.fullmatch(r"qemu-system-[A-Za-z0-9_-]+", name):
                with lock:
                    report.update(qemuProcessObserved=True, qemuExecutableName=name, qemuObservedUtc=utc())
                    save()
                return
            done.wait(.1)

    def retain(raw, stream_name):
        line = diagnostic_line(raw)
        if line is not None:
            with lock:
                if len(report["diagnosticLines"]) < MAX_LINES:
                    report["diagnosticLines"].append({"stream": stream_name, "line": line})
                    save()

    def copy_stream(source, target, name):
        pending = b""
        try:
            while chunk := source.read1(4096):
                try:
                    target.write(chunk)
                    target.flush()
                except (BrokenPipeError, OSError):
                    # Keep draining the child even if Actions closes its pipe.
                    with lock:
                        report[name + "ForwardingInterrupted"] = True
                pending += chunk
                while b"\n" in pending:
                    line, pending = pending.split(b"\n", 1)
                    retain(line, name)
                if len(pending) > 8192:
                    retain(pending[:8192], name)
                    pending = b""
            if pending:
                retain(pending, name)
        finally:
            source.close()

    threads = [threading.Thread(target=observe, daemon=True),
               threading.Thread(target=copy_stream, args=(child.stdout, sys.stdout.buffer, "stdout"), daemon=True),
               threading.Thread(target=copy_stream, args=(child.stderr, sys.stderr.buffer, "stderr"), daemon=True)]
    for thread in threads:
        thread.start()
    try:
        code = child.wait()
        done.set()
        for thread in threads:
            thread.join(timeout=5)
        report.update(status="completed", returnCode=code, signal=-code if code < 0 else None,
                      completedUtc=utc(), streamDrainComplete=not any(t.is_alive() for t in threads[1:]))
        save()
        return code if code >= 0 else 128 - code
    finally:
        done.set()
        for number, handler in handlers.items():
            signal.signal(number, handler)


def install(sdk, out):
    if sys.platform != "linux":
        raise RuntimeError("Emulator supervision is a Linux CI diagnostic")
    sdk, out = Path(sdk).resolve(), Path(out).resolve()
    launcher, real = sdk / "emulator/emulator", sdk / "emulator" / BACKUP
    if launcher.is_symlink() or not launcher.is_file() or real.exists():
        raise ValueError("Expected an untouched SDK emulator launcher")
    out.mkdir(parents=True, exist_ok=True)
    metadata = out / INSTALLATION
    if metadata.exists():
        raise ValueError("A supervisor installation is already recorded")
    mode = stat.S_IMODE(launcher.stat().st_mode)
    if not mode & stat.S_IXUSR:
        raise ValueError("SDK emulator launcher is not executable")
    command = [sys.executable, str(Path(__file__).resolve()), "launch", "--real", str(real),
               "--launcher", str(launcher), "--out", str(out), "--"]
    wrapper = "#!/usr/bin/env python3\nimport os, sys\nos.execv(" + repr(sys.executable) + ", " + repr(command) + " + sys.argv[1:])\n"
    record = {"status": "installing", "installedUtc": utc(), "launcher": str(launcher),
              "originalSha256": digest(launcher), "wrapperSha256": hashlib.sha256(wrapper.encode()).hexdigest(),
              "originalMode": mode}
    atomic_json(metadata, record)
    os.replace(launcher, real)
    try:
        launcher.write_text(wrapper, encoding="utf-8")
        launcher.chmod(mode)
        record["status"] = "installed"
        atomic_json(metadata, record)
    except BaseException:
        os.replace(real, launcher)
        record["status"] = "rolled-back"
        atomic_json(metadata, record)
        raise
    return record


def restore(sdk, out, if_installed=False):
    launcher = Path(sdk).resolve() / "emulator/emulator"
    real = launcher.with_name(BACKUP)
    metadata = Path(out) / INSTALLATION
    if not metadata.exists():
        if if_installed and not real.exists():
            return {"status": "not-installed"}
        raise ValueError("Missing supervisor installation record")
    record = json.loads(metadata.read_text(encoding="utf-8"))
    if record["launcher"] != str(launcher):
        raise ValueError("Installation belongs to a different SDK")
    if record["status"] in ("restored", "rolled-back"):
        if (real.exists() or launcher.is_symlink() or not launcher.is_file()
                or digest(launcher) != record["originalSha256"]
                or stat.S_IMODE(launcher.stat().st_mode) != record["originalMode"]):
            raise ValueError("Restored launcher changed")
        return record
    if launcher.is_symlink() or real.is_symlink() or digest(launcher) != record["wrapperSha256"]:
        raise ValueError("Refusing to overwrite an unexpectedly changed launcher")
    if digest(real) != record["originalSha256"]:
        raise ValueError("Preserved launcher integrity failed")
    os.replace(real, launcher)
    if digest(launcher) != record["originalSha256"] or stat.S_IMODE(launcher.stat().st_mode) != record["originalMode"]:
        raise ValueError("Restored launcher verification failed")
    record.update(status="restored", restoredUtc=utc())
    atomic_json(metadata, record)
    return record


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("install", "restore", "launch"))
    parser.add_argument("--sdk")
    parser.add_argument("--out", required=True)
    parser.add_argument("--real")
    parser.add_argument("--launcher")
    parser.add_argument("--if-installed", action="store_true")
    options, arguments = parser.parse_known_args()
    if options.operation in ("install", "restore"):
        if not options.sdk or arguments:
            parser.error("An SDK path and no extra arguments are required")
        result = install(options.sdk, options.out) if options.operation == "install" else restore(options.sdk, options.out, options.if_installed)
        print(json.dumps({"status": result["status"]}))
        return 0
    if not options.real or not options.launcher or arguments[:1] != ["--"]:
        parser.error("Launch requires the original executable, launcher path and argument separator")
    arguments = arguments[1:]
    if "-avd" not in arguments and not any(arg.startswith("@") for arg in arguments):
        # SDK metadata invocations keep their original process behavior.
        os.execv(options.real, [options.launcher, *arguments])
    return supervise(options.real, options.launcher, arguments, options.out)


if __name__ == "__main__":
    raise SystemExit(main())
