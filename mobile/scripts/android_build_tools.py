"""Resolve the selected SDK inspection tools without a command shell.

Windows build-tools ship apksigner.bat, which delegates to lib/apksigner.jar.
Invoke that same JAR with java.exe so APK paths remain literal arguments, even
when they contain characters that cmd.exe would otherwise interpret.
"""

from __future__ import annotations

import os
from pathlib import Path
import shutil


def _required_file(path, description):
    path = Path(path).resolve()
    if not path.is_file():
        raise FileNotFoundError(f"{description} is missing: {path}")
    return path


def sdk_tool_command(build_tools, tool, *arguments, platform=None, environ=None):
    """Return argv for aapt/apksigner from this exact build-tools directory.

    An explicit but invalid JAVA_HOME fails rather than silently selecting a
    different Java installation. No build-tools version or batch-file fallback
    is selected when a required tool is absent.
    """
    if tool not in ("aapt", "apksigner"):
        raise ValueError("Unsupported APK inspection tool: " + str(tool))
    platform = os.name if platform is None else platform
    environ = os.environ if environ is None else environ
    root = Path(build_tools).resolve()
    if platform == "posix":
        command = [str(_required_file(root / tool, "Android SDK " + tool))]
    elif platform == "nt":
        if tool == "aapt":
            command = [str(_required_file(root / "aapt.exe", "Android SDK aapt.exe"))]
        else:
            jar = _required_file(root / "lib" / "apksigner.jar", "Android SDK apksigner.jar")
            java_home = environ.get("JAVA_HOME")
            if java_home:
                java = _required_file(Path(java_home) / "bin" / "java.exe", "JAVA_HOME java.exe")
            else:
                found = shutil.which("java.exe", path=environ.get("PATH", ""))
                if not found:
                    raise FileNotFoundError("APK signature verification requires JAVA_HOME or java.exe on PATH")
                java = _required_file(found, "PATH java.exe")
                if java.suffix.lower() != ".exe":
                    raise ValueError("APK signature verification requires java.exe, not a shell wrapper")
            # Preserve the official apksigner.bat launcher's default heap/stack.
            command = [str(java), "-Xmx1024M", "-Xss1m", "-jar", str(jar)]
    else:
        raise ValueError("Unsupported host platform for Android SDK tools: " + str(platform))
    return command + [str(argument) for argument in arguments]
