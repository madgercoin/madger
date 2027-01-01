#!/usr/bin/env python3
"""Bounded retries for known remote Gradle resolution failures, with full logs.

Compiler, test, signing and unknown failures keep their original exit status.
No repositories, dependency versions, checksums or verification gates change.
"""
import argparse
from pathlib import Path
import re
import subprocess
import sys
import time

MAX_ATTEMPTS = 3
FOOJAY = "org.gradle.toolchains.foojay-resolver-convention"


def retryable_resolution_failure(output):
    # Inspect Gradle's failure reason, not unrelated download lines or stack frames.
    reasons = re.findall(r"\* What went wrong:\s*(.*?)(?=\n\* |\Z)", output, re.S)
    if len(reasons) != 1:
        return False
    reason = reasons[0]
    if re.search(r"Compilation (?:error|failed)|SyntaxError|TransformError|"
                 r"unresolved reference|cannot find symbol|incompatible types",
                 reason, re.I):
        return False
    # This exact published plugin failed once between successful builds using
    # the same lock. Do not retry arbitrary missing plugins or version typos.
    published_plugin = (
        "Plugin [id: '" + FOOJAY + "', version: '1.0.0'] was not found" in reason
        and "could not resolve plugin artifact '" + FOOJAY + ":" in reason
        and "Gradle Central Plugin Repository" in reason
    )
    # CI 53145591792 received nine 429s for this exact marker in 31s.
    # Stop rather than forcing more downloads. Match the same failed coordinate
    # and a real resource diagnostic before the terminal reason, not any 429.
    marker_url = (
        "https://repo.maven.apache.org/maven2/" + FOOJAY.replace(".", "/")
        + "/" + FOOJAY + ".gradle.plugin/1.0.0/"
        + FOOJAY + ".gradle.plugin-1.0.0.pom"
    )
    if published_plugin and re.search(
        r"^Failed to get resource: GET\. \[HTTP HTTP/1\.1 429 Too Many Requests: "
        + re.escape(marker_url) + r"\)\]$",
        output.split("* What went wrong:", 1)[0], re.M,
    ):
        return False
    remote_lookup = re.search(r"Could not (?:GET|HEAD|resolve|download)\b", reason)
    transient_transport = re.search(
        r"(?:status code|HTTP)\s*(?:429|5\d\d)\b|timed? out|"
        r"Connection (?:reset|refused)|Temporary failure in name resolution|"
        r"UnknownHostException|Remote host terminated the handshake",
        reason, re.I,
    )
    return bool(published_plugin or (remote_lookup and transient_transport))


def stream_command(command, log_path):
    with log_path.open("w", encoding="utf-8") as log:
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              text=True, encoding="utf-8", errors="replace", bufsize=1) as process:
            for line in process.stdout:
                sys.stdout.write(line)
                sys.stdout.flush()
                log.write(line)
            return process.wait()


def run_build(command, label, log_dir, execute=stream_command, wait=time.sleep):
    log_dir.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, MAX_ATTEMPTS + 1):
        args = [*command, "--console=plain", "--stacktrace", "--info"]
        if attempt > 1:
            args.append("--refresh-dependencies")
        log_path = log_dir / f"{label}-attempt-{attempt}.log"
        print(f"Gradle {label}: attempt {attempt}/{MAX_ATTEMPTS}; log {log_path}", flush=True)
        code = execute(args, log_path)
        if code == 0:
            return 0
        output = log_path.read_text(encoding="utf-8", errors="replace")
        if attempt == MAX_ATTEMPTS or not retryable_resolution_failure(output):
            print(f"Gradle failed with exit {code}; no further retry.", flush=True)
            return code if code > 0 else 128 - code
        delay = attempt * 5
        print(f"Remote dependency resolution failed; retrying in {delay}s with refreshed metadata.",
              flush=True)
        wait(delay)
    raise AssertionError("Unreachable retry state")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--label", required=True)
    parser.add_argument("--log-dir", type=Path, default=Path("android-build-logs"))
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if not re.fullmatch(r"[a-z0-9-]+", args.label) or not command:
        parser.error("Use a lowercase label and a Gradle command after --")
    return run_build(command, args.label, args.log_dir)


if __name__ == "__main__":
    sys.exit(main())
