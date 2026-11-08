"""The logging rule (design §12.9, SEC-11): one handler, one JSON object a line, and field values that are
ids, codes, counts or hashes. Nothing a session or a device said is logged, only its length and SHA-256."""
import hashlib
import json
import logging
import logging.handlers
import re
import time
from pathlib import Path

from agent_inbox import ids
from agent_inbox.clock import ts

LOGGER = "agent_inbox"
MAX_BYTES = 10 * 1024 * 1024
BACKUPS = 5

_CODE = re.compile(r"[a-z][a-z0-9_.-]{0,39}")
# C0.5 names twelve identifiers and each may be logged but the nonce: "Nonces never appear in a log" (C7.5),
# and a pairing code (C6.1) has a nonce's shape.
_LOGGABLE = (_CODE, *(pattern for pattern in ids.PATTERNS if pattern is not ids.NONCE))


def safe_value(value: object) -> bool:
    """True for a value that may be logged as it stands."""
    if value is None or isinstance(value, (bool, int)):
        return True
    return isinstance(value, str) and any(pattern.fullmatch(value) for pattern in _LOGGABLE)


def _clean(value: object) -> object:
    if safe_value(value):
        return value
    if isinstance(value, (bytes, bytearray)):
        data, length = bytes(value), len(value)
    else:
        text = value if isinstance(value, str) else str(value)
        data, length = text.encode("utf-8", "surrogatepass"), len(text)
    return {"len": length, "sha256": hashlib.sha256(data).hexdigest()}


def log_event(event: str, **fields: object) -> None:
    record = {"at": ts(time.time()), "event": _clean(event)}
    for name, value in fields.items():
        record.setdefault(name, _clean(value))  # a field never takes the place of the time or the event
    logging.getLogger(LOGGER).info(json.dumps(record, separators=(",", ":")))


def setup_logging(path: Path) -> None:
    """Make `path` the one place `log_event` writes. Calling it again moves the log there."""
    handler = logging.handlers.RotatingFileHandler(path, maxBytes=MAX_BYTES, backupCount=BACKUPS, encoding="utf-8")
    logger = logging.getLogger(LOGGER)
    for old in list(logger.handlers):
        logger.removeHandler(old)
        old.close()
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    logging.getLogger("aiohttp.access").disabled = True
