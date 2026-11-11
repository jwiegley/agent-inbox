"""Fake `xcodebuild`, `xcrun` and `security` for the refresh run's tests (design §14.3; contracts C9).

`install` writes the three tools into a directory that a test puts first on `PATH`. Each logs its
call as a JSON line and does what the behaviour file says; none of them reaches Xcode, a device or
a keychain.
"""
import sys
from pathlib import Path

TOOLS = ("xcodebuild", "xcrun", "security")

DEFAULTS = {"xcode": ["27.2", "27B52"], "online": [], "build_output": "** BUILD SUCCEEDED **", "build_rc": 0,
            "embed_commit": True, "profile_seconds": 604800, "install_output": "", "install_rc": 0,
            "confirm": "built", "request_during_build": None, "state_dir": None, "details_output": None}

# The body every tool shares, after the lines that name TOOL, BEHAVIOUR_FILE, CALLS_FILE and DEFAULTS.
_BODY = r'''
import hashlib
import json
import os
import plistlib
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ARGV = sys.argv[1:]
BEHAVIOUR = {**DEFAULTS, **json.loads(Path(BEHAVIOUR_FILE).read_text())}


def after(flag):
    return ARGV[ARGV.index(flag) + 1]


def logged():
    return [json.loads(line) for line in Path(CALLS_FILE).read_text().splitlines()]


def log_call():
    record = {"tool": TOOL, "argv": ARGV, "developer_dir": os.environ.get("DEVELOPER_DIR")}
    if TOOL == "xcodebuild" and "build" in ARGV:
        project = Path(after("-project")) / "project.pbxproj"
        record["project_sha256"] = hashlib.sha256(project.read_bytes()).hexdigest() if project.is_file() else None
    with open(CALLS_FILE, "a", encoding="utf-8") as calls:
        calls.write(json.dumps(record) + "\n")


def say(text, stream=sys.stdout):
    if text:
        print(text, file=stream)


def build_output():
    # "{src}" stands for the extracted tree, <work>/src, as a compiler's paths name it.
    return BEHAVIOUR["build_output"].replace("{src}", str(Path(after("-project")).parents[1]))


def xcodebuild():
    if ARGV == ["-version"]:
        version, build = BEHAVIOUR["xcode"]
        say(f"Xcode {version}\nBuild version {build}")
        return 0
    if "build" not in ARGV:
        say(f"fake xcodebuild: unexpected arguments {ARGV}", sys.stderr)
        return 64
    first = sum(1 for call in logged() if call["tool"] == "xcodebuild" and "build" in call["argv"]) == 1
    if first and BEHAVIOUR["request_during_build"] is not None:
        request = Path(BEHAVIOUR["state_dir"]) / "refresh" / "request.json"
        request.write_text(json.dumps(BEHAVIOUR["request_during_build"]))
    if BEHAVIOUR["build_rc"] != 0:
        say(build_output())
        return BEHAVIOUR["build_rc"]
    settings = dict(re.fullmatch(r"([A-Z_][A-Z0-9_]*)=(.*)", word).groups()
                    for word in ARGV if re.fullmatch(r"[A-Z_][A-Z0-9_]*=.*", word))
    app = Path(after("-derivedDataPath")) / "Build" / "Products" / "Release-iphoneos" / "AgentInbox.app"
    app.mkdir(parents=True, exist_ok=True)
    info = {"CFBundleIdentifier": "com.newartisans.agentinbox", "CFBundleVersion": settings["CURRENT_PROJECT_VERSION"],
            "AIBuildCommit": settings["AI_BUILD_COMMIT"] if BEHAVIOUR["embed_commit"] else "dev"}
    (app / "Info.plist").write_bytes(plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
    (app / "embedded.mobileprovision").write_text("FAKE-PROFILE\n")
    say(build_output())
    return 0


def installed_apps(udid):
    installs = [call["argv"] for call in logged()
                if call["tool"] == "xcrun" and call["argv"][:4] == ["devicectl", "device", "install", "app"]
                and call["argv"][call["argv"].index("--device") + 1] == udid]
    info_file = Path(installs[-1][-1]) / "Info.plist" if installs else None
    if info_file is None or not info_file.is_file():
        return []
    info = plistlib.loads(info_file.read_bytes())
    version = info["CFBundleVersion"]
    if BEHAVIOUR["confirm"] == "stale":
        version = str(int(version) - 1)
    return [{"bundleIdentifier": info["CFBundleIdentifier"], "bundleVersion": version}]


def xcrun():
    command = ARGV[:4]
    if command == ["devicectl", "device", "info", "details"]:
        udid = after("--device")
        if udid not in BEHAVIOUR["online"]:
            say(BEHAVIOUR["details_output"] or f"ERROR: The device {udid} did not answer.", sys.stderr)
            return 1
        details = {"result": {"deviceProperties": {"developerModeStatus": "enabled"}}}
        Path(after("--json-output")).write_text(json.dumps(details))
        return 0
    if command == ["devicectl", "device", "install", "app"]:
        say(BEHAVIOUR["install_output"])
        return BEHAVIOUR["install_rc"]
    if command == ["devicectl", "device", "info", "apps"]:
        Path(after("--json-output")).write_text(json.dumps({"result": {"apps": installed_apps(after("--device"))}}))
        return 0
    say(f"fake xcrun: unexpected arguments {ARGV}", sys.stderr)
    return 64


def security():
    if ARGV[:3] != ["cms", "-D", "-i"] or len(ARGV) != 4:
        say(f"fake security: unexpected arguments {ARGV}", sys.stderr)
        return 64
    if not Path(ARGV[3]).is_file():
        say(f"security: failed to open file {ARGV[3]}", sys.stderr)
        return 1
    # The fake's own clock, in UTC: never a naive local now (Review Focus 2).
    expires = datetime.now(timezone.utc) + timedelta(seconds=BEHAVIOUR["profile_seconds"])
    sys.stdout.buffer.write(plistlib.dumps({"ExpirationDate": expires}, aware_datetime=True))
    return 0


log_call()
sys.exit({"xcodebuild": xcodebuild, "xcrun": xcrun, "security": security}[TOOL]())
'''


def install(bin_dir: Path, behaviour: Path, calls: Path) -> None:
    """Write executable fakes of the three tools into bin_dir, reading behaviour and logging to calls."""
    bin_dir.mkdir(parents=True, exist_ok=True)
    for tool in TOOLS:
        program = bin_dir / tool
        program.write_text(f"#!{sys.executable} -I\n"
                           f"TOOL, BEHAVIOUR_FILE, CALLS_FILE = {tool!r}, {str(behaviour)!r}, {str(calls)!r}\n"
                           f"DEFAULTS = {DEFAULTS!r}\n"
                           + _BODY, encoding="utf-8")
        program.chmod(0o755)
