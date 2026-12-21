"""The gateway's own settings: what John sets once, for every device (the contracts' C3.9).

There are two. Auto-approve (C8.22; John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve' which, when
checked, will cause all questions that simply ask for Approval to be automatically approved without presenting them
to me"). And its second box, "Auto-allow even for risky operations" (John's J247 of 2026-12-20; CC-222): while it is on
as well, Auto-approve takes a protected question too, by the same predicate. Each is the gateway's and no device's:
one value, kept in the store's `meta` under its name (AUTO_APPROVE, AUTO_APPROVE_PROTECTED), so that it holds across
restarts and every device reads the same, and off until a device sets it. What reads them (`executors.ownsubmit`)
reads the store at each asking and keeps no copy, so a change holds from the write on.

The value of each is `{"enabled", "changed_at", "changed_by"}`: whether it is on, when it was last set (C0.3) and the
id of the device that set it, both null while it was never set. A value in the store that is not of the form that a
call writes reads as off, never as on: nothing is approved on the strength of a value that no call wrote. So an
`enabled` counts only beside a time of C0.3's and the id of a device, or the gateway's own word
(`receipts.GATEWAY_DEVICE`), and any other value of either setting, `enabled` with a null, a number or a word of
another kind beside it among them, reads as never set (CC-222's second round). Each set is one record of the
audit, the setting's own op (SET_OP, PROTECTED_SET_OP), which names the device, the write's id and the value set, in
the transaction that writes the value.

The second box is in force only while Auto-approve is on (`auto_approve_protected_on`): set on while Auto-approve is
off, it is kept as set and takes nothing until Auto-approve is on too; and turning Auto-approve off turns nothing of
it, so that turning Auto-approve on again brings back what John had chosen."""
import json
import sqlite3

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import is_timestamp, ts
from agent_inbox.ids import DEVICE_ID
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.store import meta_get, meta_set, txn

AUTO_APPROVE = "auto_approve"  # meta's key, and the setting's name on the wire (C3.9, C10.1)
SET_OP = "auto-approve-set"  # the audit's record of the setting set, on or off, and of a set refused
# J247's box, "Auto-allow even for risky operations" (CC-222): meta's key and its name on the wire, and its record
AUTO_APPROVE_PROTECTED = "auto_approve_protected"
PROTECTED_SET_OP = "auto-approve-protected-set"
_KEYS = ("enabled", "changed_at", "changed_by")


def _never_set() -> dict:
    return {"enabled": False, "changed_at": None, "changed_by": None}


def _setting(db: sqlite3.Connection, key: str) -> dict:
    """The setting `key` as the store holds it now, in C3.9's shape; off, as never set, where the store holds none
    or holds a value out of the form that a call writes (`_set`): `enabled` a boolean beside a time of C0.3's and the
    id of a device, or the gateway's own word."""
    kept = meta_get(db, key)
    if kept is None:
        return _never_set()
    try:
        value = json.loads(kept)
    except ValueError:
        return _never_set()
    if not isinstance(value, dict) or tuple(sorted(value)) != tuple(sorted(_KEYS)):
        return _never_set()
    by = value["changed_by"]
    if type(value["enabled"]) is not bool or not is_timestamp(value["changed_at"]) or not isinstance(by, str) or not (
            DEVICE_ID.fullmatch(by) or by == GATEWAY_DEVICE):
        return _never_set()
    return {key: value[key] for key in _KEYS}


def auto_approve(db: sqlite3.Connection) -> dict:
    """Auto-approve as the store holds it now, in C3.9's shape (`_setting`)."""
    return _setting(db, AUTO_APPROVE)


def auto_approve_protected(db: sqlite3.Connection) -> dict:
    """Auto-approve's second box as the store holds it now, in C3.9's shape (`_setting`): as it was set, whether or
    not Auto-approve is on."""
    return _setting(db, AUTO_APPROVE_PROTECTED)


def every(db: sqlite3.Connection) -> dict:
    """Every setting as the store holds it now, by its name on the wire: the body of `GET /v1/settings` (C3.9)."""
    return {AUTO_APPROVE: auto_approve(db), AUTO_APPROVE_PROTECTED: auto_approve_protected(db)}


def auto_approve_on(db: sqlite3.Connection) -> bool:
    """Whether Auto-approve is on now, by the store."""
    return auto_approve(db)["enabled"] is True


def auto_approve_protected_on(db: sqlite3.Connection) -> bool:
    """Whether Auto-approve takes protected questions now, by the store: its second box on, and Auto-approve itself
    on, since the box is in force only while Auto-approve is (J247)."""
    return auto_approve_on(db) and auto_approve_protected(db)["enabled"] is True


def _set(db: sqlite3.Connection, key: str, op: str, enabled: bool, device_id: str, now: float,
         request_sig: dict | None) -> dict:
    """The setting `key` set on or off in `device_id`'s name at `now`, its value and its record `op` written in one
    transaction; the setting as it then stands. A value that is no boolean is a TypeError, and nothing is written."""
    if type(enabled) is not bool:
        raise TypeError("a setting is set on or off, by a boolean")
    value = {"enabled": enabled, "changed_at": ts(now), "changed_by": device_id}
    with txn(db):
        meta_set(db, key, json.dumps(value, separators=(",", ":")))
        append_audit(db, audit_body(op, now, request_sig=request_sig, device_id=device_id, verdict="accepted",
                                    enabled=enabled), now)
    return value


def set_auto_approve(db: sqlite3.Connection, enabled: bool, device_id: str, now: float, *,
                     request_sig: dict | None = None) -> dict:
    """Set Auto-approve on or off in `device_id`'s name at `now`, and return the setting as it then stands. The
    value and its record are written in one transaction; `request_sig` is the signed request's
    (`api.writes.signed_write`), whose device and write id the record then names. A value that is no boolean is a
    TypeError, and nothing is written."""
    return _set(db, AUTO_APPROVE, SET_OP, enabled, device_id, now, request_sig)


def set_auto_approve_protected(db: sqlite3.Connection, enabled: bool, device_id: str, now: float, *,
                               request_sig: dict | None = None) -> dict:
    """Set Auto-approve's second box on or off, as `set_auto_approve` sets Auto-approve, under its own record
    (PROTECTED_SET_OP). It is set as asked whether or not Auto-approve is on: off always goes through, and on takes
    nothing until Auto-approve is on too (`auto_approve_protected_on`)."""
    return _set(db, AUTO_APPROVE_PROTECTED, PROTECTED_SET_OP, enabled, device_id, now, request_sig)
