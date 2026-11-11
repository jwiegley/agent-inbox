"""The refresh script, for hera (design §14.3; contracts C9).

First its rules: refusal (never as root, never over SSH), the C0.3 clocks, the six-day floor,
which devices are due, the C9.3 cause of a failure and the scrubbing of its detail, and the
atomic, 0600 writing of the files the script owns. Then the run: the approved commit, taken from
git objects, built with the pinned Xcode once per device, checked, installed and confirmed, and a
C9.3 result written for every pass. Nothing runs on import.
"""
import argparse
import contextlib
import fcntl
import io
import json
import os
import plistlib
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import uuid
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.parsers.expat import ExpatError

PROFILE_FLOOR = timedelta(days=6)
DUE_WITHIN = timedelta(days=4)
DETAIL_LIMIT = 2000
DETAIL_LINES = 40
BUILD_TIMEOUT_S = 3600
COMMAND_TIMEOUT_S = 120  # xcodebuild -version, git and security
DEVICECTL_GRACE_S = 60  # beyond devicectl's own --timeout
REAP_TIMEOUT_S = 5  # for a killed tool's last output
MAX_PASSES = 3
TRIGGERS = ("device", "approval", "manual")

CAUSES = ("session_expired", "device_unpaired", "tunnel_failed", "keychain_locked", "build_failed",
          "ppq_unavailable", "profile_too_short", "not_on_wifi", "xcode_mismatch", "install_failed", "other")

# Starting values: a string first met on a real run is added here with its fixture. Each is a regular expression,
# searched in the lowercased output.
CAUSE_PATTERNS = (
    ("session_expired", ("your session has expired", "please log in", "no account for team", "unable to log in")),
    ("keychain_locked", ("errsecinternalcomponent", "user interaction is not allowed")),
    ("tunnel_failed", ("tunnel connection failed",)),
    ("device_unpaired", ("not paired", "pairing record", "must be paired")),
    ("ppq_unavailable", (r"\bppq\b", "unable to verify app")),
)
# Read from devicectl's output only: a build's log names the app's own Pairing sources, and hashes that hold "ppq".
_DEVICECTL_CAUSES = ("device_unpaired", "tunnel_failed", "ppq_unavailable")

_STEP_CAUSES = {"build": "build_failed", "install": "install_failed"}

_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")
_DEVICE_ID = re.compile(r"[0-9a-f]{12}")
_COMMIT = re.compile(r"[0-9a-f]{40}")
_TEAM_ID = re.compile(r"[A-Z0-9]{10}")
# Hex and dashes, as Xcode prints a UDID: nothing that could add a key to -destination's list.
_UDID = re.compile(r"[0-9A-Fa-f]+(?:-[0-9A-Fa-f]+)*")
_XCODE_VERSION = re.compile(r"^Xcode (\S+)$", re.MULTILINE)
_XCODE_BUILD = re.compile(r"^Build version (\S+)$", re.MULTILINE)
# What reading a plist that some tool wrote can raise.
_PLIST_ERRORS = (ValueError, KeyError, TypeError, AttributeError, ExpatError)

# Applied in this order, so that a PEM block and an address are masked whole before the
# 40-character rule could mask only their longer pieces.
_MASKS = (
    # A block cut off before its END line is masked to the end of the text.
    (re.compile(r"-----BEGIN [^\n]*?-----.*?(?:-----END [^\n]*?-----|\Z)", re.DOTALL), "<pem>"),
    # The lookbehind starts a match only at the head of a run, which keeps a long run linear.
    (re.compile(r"(?<![\w.%+-])[\w.%+-]+@[\w-]+(?:\.[\w-]+)+"), "<email>"),
    (re.compile(r"(?:password|passwd|token|secret|api_key|apikey)[\"']?[ \t]*[=:][ \t]*(?:\"[^\"\n]*\"|'[^'\n]*'|\S+)",
                re.IGNORECASE), "<key>=<redacted>"),
    (re.compile(r"[A-Za-z0-9+/=_-]{40,}"), "<redacted>"),
)


def refuse_reason(env: Mapping[str, str], euid: int) -> str | None:
    """Why the script must not run here: never as root, never over SSH (§14.3)."""
    if euid == 0:
        return "root"
    if any(env.get(name) for name in ("SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY")):
        return "ssh"
    return None


def stamp(when: datetime) -> str:
    """A C0.3 timestamp: UTC, three fractional digits (truncated) and Z."""
    if when.utcoffset() is None:
        raise ValueError("a timestamp needs an aware datetime")
    utc = when.astimezone(timezone.utc).replace(tzinfo=None)
    return utc.isoformat(timespec="milliseconds") + "Z"


def parse_stamp(text: str) -> datetime:
    """A C0.3 timestamp as an aware UTC datetime; any other form is a ValueError."""
    if not _STAMP.fullmatch(text):
        raise ValueError(f"not a C0.3 timestamp: {text!r}")
    return datetime.fromisoformat(text)


def profile_expiry(plist_xml: bytes) -> datetime:
    """A provisioning profile's ExpirationDate (§14.3 step 2) as an aware UTC datetime.

    plistlib gives a naive datetime in UTC; read as hera's local time it would move the six-day
    floor by hera's offset (Review Focus 2).
    """
    return plistlib.loads(plist_xml)["ExpirationDate"].replace(tzinfo=timezone.utc)


def long_enough(expires: datetime, now: datetime) -> bool:
    """Whether a build's profile has the six days left that an install needs (§14.3 step 2)."""
    return expires - now >= PROFILE_FLOOR


def due(record: dict | None, approved_commit: str, now: datetime) -> bool:
    """Whether a device needs a refresh: nothing installed, another commit, or 4 days or less left."""
    return (record is None or record["commit"] != approved_commit
            or parse_stamp(record["expires_at"]) - now <= DUE_WITHIN)


def classify(output: str, step: str) -> str:
    """The C9.3 cause of a failed `build`, or of a failed `install` (any devicectl call), read from its output."""
    fallback = _STEP_CAUSES[step]
    lowered = output.lower()
    for cause, needles in CAUSE_PATTERNS:
        if step == "build" and cause in _DEVICECTL_CAUSES:
            continue
        if any(re.search(needle, lowered) for needle in needles):
            return cause
    return fallback


def scrub(text: str, limit: int = DETAIL_LIMIT) -> str:
    """A failure's C9.3 detail: secrets masked, then the last 40 lines and `limit` characters."""
    for pattern, mask in _MASKS:
        text = pattern.sub(mask, text)
    tail = "\n".join(text.strip().splitlines()[-DETAIL_LINES:])
    return tail[max(len(tail) - limit, 0):].strip()


def write_json_atomic(path: Path, doc: dict) -> None:
    """Write doc as JSON to path: a 0600 temporary file beside it, synced, then renamed over it (C9)."""
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            os.fchmod(handle.fileno(), 0o600)
            json.dump(doc, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


def run_status(devices: list[dict]) -> str:
    """A run's C9.3 status from its devices' statuses."""
    statuses = {device["status"] for device in devices}
    if "failed" not in statuses:
        return "ok"
    return "partial" if "installed" in statuses else "failed"


def _read_json(path: Path) -> object:
    """path's JSON, or None when it is missing, unreadable or not JSON."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _is_text(value: object, pattern: re.Pattern[str] | None = None) -> bool:
    return isinstance(value, str) and value != "" and (pattern is None or pattern.fullmatch(value) is not None)


def read_devices(path: Path) -> dict | None:
    """refresh/devices.json (C9.2 and its team_id), or None when it is unreadable, not JSON or malformed."""
    doc = _read_json(path)
    if not (isinstance(doc, dict) and _is_text(doc.get("team_id"), _TEAM_ID) and isinstance(doc.get("devices"), list)):
        return None
    for device in doc["devices"]:
        if not (isinstance(device, dict) and _is_text(device.get("device_id"), _DEVICE_ID)
                and _is_text(device.get("name")) and _is_text(device.get("udid"), _UDID)):
            return None
    return doc


def read_approved(path: Path) -> str | None:
    """The commit builds/approved.json names (C9.1), or None."""
    doc = _read_json(path)
    commit = doc.get("commit") if isinstance(doc, dict) else None
    return commit if _is_text(commit, _COMMIT) else None


def read_request(path: Path) -> dict | None:
    """refresh/request.json (C9.2) when it is valid, else None; a missing device_id means every device (CC-3)."""
    doc = _read_json(path)
    if (isinstance(doc, dict) and _is_text(doc.get("request_id"), _UUID) and doc.get("trigger") in TRIGGERS
            and (doc.get("device_id") is None or _is_text(doc["device_id"], _DEVICE_ID))):
        return doc
    return None


def _is_install_record(record: object) -> bool:
    if not (isinstance(record, dict) and _is_text(record.get("commit")) and isinstance(record.get("expires_at"), str)):
        return False
    try:
        parse_stamp(record["expires_at"])
    except ValueError:
        return False
    return True


def read_installs(path: Path) -> dict:
    """The script's own refresh/installs.json, empty when missing; a record without a commit and a C0.3 expiry
    is left out."""
    doc = _read_json(path)
    doc = doc if isinstance(doc, dict) else {}
    last = doc.get("last_request_id")
    records = doc.get("devices") if isinstance(doc.get("devices"), dict) else {}
    return {"v": 1, "last_request_id": last if _is_text(last, _UUID) else None,
            "devices": {device_id: record for device_id, record in records.items() if _is_install_record(record)}}


def _read_plist(path: Path) -> dict:
    """A plist file as a dict, or {} when it is missing or unreadable."""
    try:
        doc = plistlib.loads(path.read_bytes())
    except (OSError, *_PLIST_ERRORS):
        return {}
    return doc if isinstance(doc, dict) else {}


def _lists(apps_json: Path, built: dict) -> bool:
    """Whether devicectl's `info apps` output lists the built bundle identifier at the built version."""
    try:
        apps = _read_json(apps_json)["result"]["apps"]
    except (TypeError, KeyError):
        return False
    return all(built.values()) and isinstance(apps, list) and any(
        isinstance(app, dict) and (app.get("bundleIdentifier"), app.get("bundleVersion"))
        == (built["bundleIdentifier"], built["bundleVersion"]) for app in apps)


def _decode(output: bytes | None) -> str:
    return output.decode("utf-8", "replace") if output else ""


def timed_out(limit: int) -> str:
    return f"timed out after {limit} s"


def _kill(process: subprocess.Popen) -> None:
    """Kill a tool's whole process group, then the tool itself, so that Popen's exit never waits on a live tool."""
    with contextlib.suppress(ProcessLookupError):
        os.killpg(process.pid, signal.SIGKILL)
    process.kill()


def _run(argv: list[str], timeout: int, env: Mapping[str, str] | None = None,
         stderr: int = subprocess.STDOUT) -> tuple[int | None, bytes, bytes]:
    """Run argv, never through a shell, in a session of its own: its exit status (None when it ran past timeout, its
    whole process group then killed), its stdout, and its stderr (empty when stderr joins stdout). An interrupt kills
    the group as well, since a tool in a session of its own outlives the script otherwise."""
    with subprocess.Popen(argv, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=stderr,
                          start_new_session=True) as process:
        try:
            out, err = process.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            _kill(process)
            try:
                out, err = process.communicate(timeout=REAP_TIMEOUT_S)
            except subprocess.TimeoutExpired as again:  # a process outside the group still holds the pipe
                out, err = again.output, again.stderr
            return None, out or b"", err or b""
        except BaseException:  # Ctrl-C, or the SIGTERM or SIGHUP that main raises
            _kill(process)
            raise
    return process.returncode, out or b"", err or b""


def run_command(argv: list[str], timeout: int, env: Mapping[str, str] | None = None) -> tuple[int | None, str]:
    """Run argv as _run does: its exit status (None when it timed out) and its output, stderr with stdout."""
    code, output, _ = _run(argv, timeout, env=env)
    return code, _decode(output)


def device_entry(device: dict, status: str, expires_at: str | None, cause: str | None = None,
                 detail: str | None = None) -> dict:
    """A C9.3 device entry, its keys in the contract's order."""
    return {"device_id": device["device_id"], "name": device["name"], "udid": device["udid"], "status": status,
            "expires_at": expires_at, "cause": cause, "detail": detail}


class Pass:
    """One pass of a run (the run's step 3): the devices in scope refreshed, and one C9.3 result."""

    def __init__(self, refresh: "Refresh", request: dict | None, installs: dict):
        self.refresh = refresh
        self.request = request
        self.installs = installs
        self.held = installs["devices"]
        self.started = datetime.now(timezone.utc)
        self.run_id = str(uuid.uuid4())
        self.work = refresh.refresh_dir / "work" / self.run_id
        # Without an approved commit no installed commit is the approved one, so every device is due
        # and fails `other` at the commit check.
        self.commit = read_approved(refresh.args.state_dir / "builds" / "approved.json")
        self.requested = {device["device_id"] for device in refresh.devices
                          if request is not None and request.get("device_id") in (None, device["device_id"])}
        self.scope = [device for device in refresh.devices if device["device_id"] in self.requested
                      or due(self.held.get(device["device_id"]), self.commit, self.started)]
        self.xcode = {"developer_dir": refresh.args.developer_dir, "version": None, "build": None}
        self.entries: dict[str, dict] = {}
        self.records: dict[str, dict] = {}

    def run(self) -> int:
        """Refresh the devices in scope, then write and report; 1 after an unexpected error, else 0."""
        code = 0
        try:
            if self.scope:
                self.refresh_scope()
        except Exception as error:  # unexpected: every device it left undecided fails `other`
            self.fail([device for device in self.scope if device["device_id"] not in self.entries], "other",
                      f"unexpected error: {type(error).__name__}: {error}")
            code = 1
        finally:
            shutil.rmtree(self.work, ignore_errors=True)
        self.write_and_report()
        return code

    def held_expiry(self, device: dict) -> str | None:
        """The expiry installs.json holds for a device, which C9.3 gives every entry not installed now."""
        record = self.held.get(device["device_id"])
        return record["expires_at"] if record else None

    def fail(self, devices: list[dict], cause: str, output: str, status: str = "failed") -> None:
        # Without the work directory's prefix, a source path is short enough to keep its name through scrub().
        detail = scrub(output.replace(f"{self.work}/", "")) or None
        for device in devices:
            self.entries[device["device_id"]] = device_entry(device, status, self.held_expiry(device), cause, detail)

    def refresh_scope(self) -> None:
        problem = self.check_xcode()
        if problem is not None:
            self.fail(self.scope, "xcode_mismatch", problem)
            return
        self.work.mkdir(mode=0o700)
        problem = self.check_commit() or self.extract(self.work / "src")
        if problem is not None:
            self.fail(self.scope, "other", problem)
            return
        for device in self.scope:
            self.refresh_device(device)

    def check_xcode(self) -> str | None:
        """The pin (§14.3): None when the Developer directory exists and holds the pinned Xcode, else why not."""
        args = self.refresh.args
        if not Path(args.developer_dir).is_dir():
            return f"{args.developer_dir} is not a directory"
        code, output = run_command(["xcodebuild", "-version"], COMMAND_TIMEOUT_S, env=self.refresh.xcode_env)
        if code is None:
            return f"xcodebuild -version {timed_out(COMMAND_TIMEOUT_S)}"
        version, build = _XCODE_VERSION.search(output), _XCODE_BUILD.search(output)
        self.xcode.update(version=version[1] if version else None, build=build[1] if build else None)
        if code == 0 and (self.xcode["version"], self.xcode["build"]) == (args.xcode_version, args.xcode_build):
            return None
        return f"{output}\nnot the pinned Xcode {args.xcode_version} ({args.xcode_build})"

    def check_commit(self) -> str | None:
        """None when the approved commit is in the repository's objects, else why not."""
        if self.commit is None:
            return "builds/approved.json names no approved commit"
        code, output = run_command(["git", "-C", str(self.refresh.args.repo), "cat-file", "-e",
                                    f"{self.commit}^{{commit}}"], COMMAND_TIMEOUT_S)
        if code is None:
            return f"git cat-file {timed_out(COMMAND_TIMEOUT_S)}"
        return None if code == 0 else output or "the approved commit is not in the repository"

    def extract(self, src: Path) -> str | None:
        """The approved commit's tree from git objects, never a working tree, into src; None, else why not."""
        code, archive, errors = _run(["git", "-C", str(self.refresh.args.repo), "archive", "--format=tar", self.commit],
                                     COMMAND_TIMEOUT_S, stderr=subprocess.PIPE)
        if code is None:
            return f"git archive {timed_out(COMMAND_TIMEOUT_S)}"
        if code != 0:
            return _decode(errors) or "git archive failed"
        src.mkdir(mode=0o700)
        try:
            with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
                tar.extractall(src, filter="data")
        except tarfile.TarError as error:
            return f"the approved commit's archive did not extract: {error}"
        return None

    def devicectl(self, *words: str) -> tuple[int | None, str]:
        """`xcrun devicectl device <words>`, given its own --timeout and DEVICECTL_GRACE_S more: its exit status and
        output, or None and the time it ran out of."""
        limit = int(words[words.index("--timeout") + 1]) + DEVICECTL_GRACE_S
        code, output = run_command(["xcrun", "devicectl", "device", *words], limit, env=self.refresh.xcode_env)
        return code, timed_out(limit) if code is None else output

    def refresh_device(self, device: dict) -> None:
        """One device (§14.3 steps 1 to 3): it answers, one build for it, the build checked, installed and confirmed."""
        args, udid, device_id = self.refresh.args, device["udid"], device["device_id"]
        work = self.work / device_id
        work.mkdir(mode=0o700)
        code, output = self.devicectl("info", "details", "--device", udid, "--timeout", "30",
                                      "--json-output", str(work / "details.json"))
        if code != 0:
            # A device that must be paired again, or whose tunnel failed, says so here; only John can act on it.
            cause = "not_on_wifi" if code is None else classify(output, "install")
            if cause in ("device_unpaired", "tunnel_failed"):
                self.fail([device], cause, output)
            else:
                self.fail([device], "not_on_wifi", output, "failed" if device_id in self.requested else "skipped")
            return
        derived = work / "DerivedData"
        code, output = run_command(
            ["xcodebuild", "-project", str(self.work / "src" / args.project), "-scheme", args.scheme,
             "-configuration", "Release", "-destination", f"platform=iOS,id={udid}", "-derivedDataPath", str(derived),
             "-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration", "-disableAutomaticPackageResolution",
             f"DEVELOPMENT_TEAM={self.refresh.team_id}", f"AI_BUILD_COMMIT={self.commit}",
             f"CURRENT_PROJECT_VERSION={int(self.started.timestamp())}", "build"],
            BUILD_TIMEOUT_S, env=self.refresh.xcode_env)
        if code != 0:
            self.fail([device], classify(output, "build"), timed_out(BUILD_TIMEOUT_S) if code is None else output)
            return
        apps = list((derived / "Build" / "Products" / "Release-iphoneos").glob("*.app"))
        if len(apps) != 1:
            self.fail([device], "build_failed", f"the build made {len(apps)} apps under Release-iphoneos, not one")
            return
        app, info = apps[0], _read_plist(apps[0] / "Info.plist")
        if info.get("AIBuildCommit") != self.commit:
            self.fail([device], "build_failed", f"the built app's AIBuildCommit is {info.get('AIBuildCommit')!r}, "
                                                "not the approved commit")
            return
        code, profile, errors = _run(["security", "cms", "-D", "-i", str(app / "embedded.mobileprovision")],
                                     COMMAND_TIMEOUT_S, stderr=subprocess.PIPE)
        try:
            expires = profile_expiry(profile) if code == 0 else None
        except _PLIST_ERRORS:
            expires = None
        if expires is None:  # security's own messages only: the decoded profile never enters a detail
            self.fail([device], "build_failed", "the built app's profile has no readable ExpirationDate\n"
                      + (f"security cms {timed_out(COMMAND_TIMEOUT_S)}" if code is None else _decode(errors)))
            return
        if not long_enough(expires, datetime.now(timezone.utc)):
            self.fail([device], "profile_too_short",
                      f"the build's profile expires {stamp(expires)}, under the six-day floor")
            return
        code, output = self.devicectl("install", "app", "--device", udid, "--timeout", "600", str(app))
        if code != 0:
            self.fail([device], "install_failed" if code is None else classify(output, "install"), output)
            return
        code, output = self.devicectl("info", "apps", "--device", udid, "--timeout", "120",
                                      "--json-output", str(work / "apps.json"))
        built = {"bundleIdentifier": info.get("CFBundleIdentifier"), "bundleVersion": info.get("CFBundleVersion")}
        if code != 0 or not _lists(work / "apps.json", built):
            self.fail([device], "install_failed", output if code != 0 else
                      f"the device does not list {built['bundleIdentifier']} at version {built['bundleVersion']}")
            return
        expires_at = stamp(expires)
        self.records[device_id] = {"commit": self.commit, "expires_at": expires_at,
                                   "installed_at": stamp(datetime.now(timezone.utc)), "run_id": self.run_id}
        self.entries[device_id] = device_entry(device, "installed", expires_at)

    def write_and_report(self) -> None:
        """The result, then installs.json; on stdout one line per device and the result's path (the run's step 4)."""
        devices = [self.entries.get(device["device_id"])
                   or device_entry(device, "skipped", self.held_expiry(device), None, "not due")
                   for device in self.refresh.devices]
        result = {"v": 1, "run_id": self.run_id, "request_id": self.request["request_id"] if self.request else None,
                  "trigger": self.request["trigger"] if self.request else "nightly", "started_at": stamp(self.started),
                  "finished_at": stamp(datetime.now(timezone.utc)), "commit": self.commit, "xcode": self.xcode,
                  "status": run_status(devices), "devices": devices}
        path = self.refresh.refresh_dir / "results" / f"{self.run_id}.json"
        write_json_atomic(path, result)
        self.held.update(self.records)
        if self.request is not None:
            self.installs["last_request_id"] = self.request["request_id"]
        write_json_atomic(self.refresh.refresh_dir / "installs.json", self.installs)
        for entry in devices:
            print(entry["name"], entry["status"], entry["cause"] or "-")
        print(path)


class Refresh:
    """One run under refresh/run.lock (the run's step 2): up to MAX_PASSES passes."""

    def __init__(self, args: argparse.Namespace, setup: dict):
        self.args = args
        self.team_id = setup["team_id"]
        self.devices = setup["devices"]
        self.refresh_dir = args.state_dir / "refresh"
        # The pinned Xcode, for xcodebuild and xcrun only (§14.3).
        self.xcode_env = {**os.environ, "DEVELOPER_DIR": args.developer_dir}

    def pending_request(self, installs: dict) -> dict | None:
        """request.json's request when it is valid and not the one installs.json says was taken last."""
        request = read_request(self.refresh_dir / "request.json")
        return request if request is not None and request["request_id"] != installs["last_request_id"] else None

    def run(self) -> int:
        """The first pass always; another only for a request that arrived during the last (Review Focus 3)."""
        for number in range(MAX_PASSES):
            installs = read_installs(self.refresh_dir / "installs.json")
            request = self.pending_request(installs)
            if number > 0 and request is None:
                break
            if Pass(self, request, installs).run() != 0:
                return 1
        return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="agent_inbox_refresh",
        description="Build the approved commit of the agent inbox app with the pinned Xcode and install it on "
                    "John's paired devices (design §14.3; contracts C9).")
    parser.add_argument("--repo", required=True, type=Path,
                        help="the agent-inbox repository holding the approved commit")
    parser.add_argument("--state-dir", required=True, type=Path, help="the gateway's state directory")
    parser.add_argument("--developer-dir", required=True, help="the pinned Xcode's Developer directory")
    parser.add_argument("--xcode-version", required=True,
                        help="the pinned Xcode's version, as xcodebuild -version prints it")
    parser.add_argument("--xcode-build", required=True,
                        help="the pinned Xcode's build, as xcodebuild -version prints it")
    parser.add_argument("--project", default="app/AgentInbox.xcodeproj",
                        help="the Xcode project, within the repository")
    parser.add_argument("--scheme", default="AgentInbox", help="the scheme to build")
    return parser


def _raise_exit(signum: int, frame: object) -> None:
    raise SystemExit(128 + signum)


def main(argv: list[str] | None = None) -> int:
    """One refresh run: 0 after a run, 2 when refused, 1 after an unexpected error (design §14.3)."""
    args = build_parser().parse_args(argv)
    reason = refuse_reason(os.environ, os.geteuid())
    if reason is not None:
        print(f"agent_inbox_refresh: refused ({reason}): "
              "run it from John's GUI login session, never as root or over SSH", file=sys.stderr)
        return 2
    # SIGTERM (a bootout or a logout) and SIGHUP (a closed Terminal) unwind the run as SystemExit does: _run kills the
    # running tool's group, and then the pass removes its work directory.
    previous = {signum: signal.signal(signum, _raise_exit) for signum in (signal.SIGTERM, signal.SIGHUP)}
    try:
        return locked_run(args)
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)


def locked_run(args: argparse.Namespace) -> int:
    """The run's steps after the refusal: the directories, the lock, devices.json, then the passes."""
    refresh_dir = args.state_dir / "refresh"
    for directory in (refresh_dir, refresh_dir / "results", refresh_dir / "work"):
        directory.mkdir(mode=0o700, exist_ok=True)
    lock = os.open(refresh_dir / "run.lock", os.O_RDWR | os.O_CREAT, 0o600)  # not inherited by the tools (PEP 446)
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("another refresh is running", file=sys.stderr)
            return 0
        devices_file = refresh_dir / "devices.json"
        setup = read_devices(devices_file)
        if setup is None:
            print(f"agent_inbox_refresh: refused: {devices_file} is not a readable devices file", file=sys.stderr)
            return 2
        for leftover in (refresh_dir / "work").iterdir():  # what a run killed during a pass left behind
            if leftover.is_dir() and not leftover.is_symlink():
                shutil.rmtree(leftover, ignore_errors=True)
            else:
                leftover.unlink(missing_ok=True)
        return Refresh(args, setup).run()
    finally:
        os.close(lock)


if __name__ == "__main__":
    sys.exit(main())
