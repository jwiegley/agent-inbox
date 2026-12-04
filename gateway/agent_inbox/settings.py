"""The gateway's own settings: what John sets once, for every device (the contracts' C3.9).

There is one, Auto-approve (C8.22; John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve' which, when
checked, will cause all questions that simply ask for Approval to be automatically approved without presenting them
to me"). It is the gateway's and no device's: one value, kept in the store's `meta` under AUTO_APPROVE, so that it
holds across restarts and every device reads the same, and off until a device sets it. What reads it
(`executors.ownsubmit`) reads the store at each asking and keeps no copy, so a change holds from the write on.

The value is `{"enabled", "changed_at", "changed_by"}`: whether it is on, when it was last set (C0.3) and the id of
the device that set it, both null while it was never set. A value in the store that is not of this form reads as
off, never as on: nothing is approved on the strength of a value that no call wrote. Each set is one record of the
audit, SET_OP, which names the device, the write's id and the value set, in the transaction that writes the value."""
import json
import sqlite3

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.store import meta_get, meta_set, txn

AUTO_APPROVE = "auto_approve"  # meta's key, and the setting's name on the wire (C3.9, C10.1)
SET_OP = "auto-approve-set"  # the audit's record of the setting set, on or off, and of a set refused
_KEYS = ("enabled", "changed_at", "changed_by")


def _never_set() -> dict:
    return {"enabled": False, "changed_at": None, "changed_by": None}


def auto_approve(db: sqlite3.Connection) -> dict:
    """The setting as the store holds it now, in C3.9's shape; off, as never set, where the store holds none or
    holds a value out of that shape."""
    kept = meta_get(db, AUTO_APPROVE)
    if kept is None:
        return _never_set()
    try:
        value = json.loads(kept)
    except ValueError:
        return _never_set()
    if not isinstance(value, dict) or tuple(sorted(value)) != tuple(sorted(_KEYS)):
        return _never_set()
    if type(value["enabled"]) is not bool or not all(
            one is None or isinstance(one, str) for one in (value["changed_at"], value["changed_by"])):
        return _never_set()
    return {key: value[key] for key in _KEYS}


def auto_approve_on(db: sqlite3.Connection) -> bool:
    """Whether Auto-approve is on now, by the store."""
    return auto_approve(db)["enabled"] is True


def set_auto_approve(db: sqlite3.Connection, enabled: bool, device_id: str, now: float, *,
                     request_sig: dict | None = None) -> dict:
    """Set Auto-approve on or off in `device_id`'s name at `now`, and return the setting as it then stands. The
    value and its record are written in one transaction; `request_sig` is the signed request's
    (`api.writes.signed_write`), whose device and write id the record then names. A value that is no boolean is a
    TypeError, and nothing is written."""
    if type(enabled) is not bool:
        raise TypeError("Auto-approve is set on or off, by a boolean")
    value = {"enabled": enabled, "changed_at": ts(now), "changed_by": device_id}
    with txn(db):
        meta_set(db, AUTO_APPROVE, json.dumps(value, separators=(",", ":")))
        append_audit(db, audit_body(SET_OP, now, request_sig=request_sig, device_id=device_id, verdict="accepted",
                                    enabled=enabled), now)
    return value
