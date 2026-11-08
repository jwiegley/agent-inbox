"""Canonical JSON (C5.2), and the SHA-256 in hex that the display digest (C5.1) and the audit bodies (C4.5) take
over it."""
import hashlib
import json


def _refuse_floats(value: object) -> None:
    # C0.3: no floating-point number appears anywhere on the wire, the digest included, so one here is a bug in
    # the caller. An integral 1.0 is a float too. The check descends into objects, arrays and tuples.
    if isinstance(value, float):
        raise TypeError(f"canonical JSON has no floating-point numbers: {value!r}")
    if isinstance(value, dict):
        for member in value.values():
            _refuse_floats(member)
    elif isinstance(value, (list, tuple)):
        for member in value:
            _refuse_floats(member)


def canonical_json(doc: object) -> bytes:
    """The bytes of `doc` as C5.2 writes them: members sorted by key, no whitespace, and strings escaped only where
    C5.2 requires it, everything else literal in UTF-8. A float is a TypeError; text that is not valid Unicode (a
    lone surrogate) is a UnicodeEncodeError."""
    _refuse_floats(doc)
    return json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
