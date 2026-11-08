"""The refresh script's rules, for hera (design §14.3; contracts C9).

Refusal (never as root, never over SSH), the C0.3 clocks, the six-day floor, which devices are
due, the C9.3 cause of a failure and the scrubbing of its detail, and the atomic, 0600 writing of
the files the script owns. Nothing runs on import.
"""
import json
import os
import plistlib
import re
import tempfile
from collections.abc import Mapping
from datetime import datetime, timedelta, timezone
from pathlib import Path

PROFILE_FLOOR = timedelta(days=6)
DUE_WITHIN = timedelta(days=4)
DETAIL_LIMIT = 2000
DETAIL_LINES = 40

CAUSES = ("session_expired", "device_unpaired", "tunnel_failed", "keychain_locked", "build_failed",
          "ppq_unavailable", "profile_too_short", "not_on_wifi", "xcode_mismatch", "install_failed", "other")

# Starting values: a string first met on a real run is added here with its fixture.
CAUSE_PATTERNS = (
    ("session_expired", ("your session has expired", "please log in", "no account for team", "unable to log in")),
    ("keychain_locked", ("errsecinternalcomponent", "user interaction is not allowed")),
    ("tunnel_failed", ("tunnel connection failed",)),
    ("device_unpaired", ("not paired", "pairing")),
    ("ppq_unavailable", ("ppq", "unable to verify app")),
)

_STEP_CAUSES = {"build": "build_failed", "install": "install_failed"}

_STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z")

# Applied in this order, so that a PEM block and an address are masked whole before the
# 40-character rule could mask only their longer pieces.
_MASKS = (
    # A block cut off before its END line is masked to the end of the text.
    (re.compile(r"-----BEGIN [^\n]*?-----.*?(?:-----END [^\n]*?-----|\Z)", re.DOTALL), "<pem>"),
    # The lookbehind starts a match only at the head of a run, which keeps a long run linear.
    (re.compile(r"(?<![\w.%+-])[\w.%+-]+@[\w-]+(?:\.[\w-]+)+"), "<email>"),
    (re.compile(r"(?:password|passwd|token|secret|api_key|apikey)[ \t]*[=:][ \t]*(?:\"[^\"\n]*\"|'[^'\n]*'|\S+)",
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
    """The C9.3 cause of a failed `build` or `install` step, read from its output."""
    fallback = _STEP_CAUSES[step]
    lowered = output.lower()
    for cause, needles in CAUSE_PATTERNS:
        if any(needle in lowered for needle in needles):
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
