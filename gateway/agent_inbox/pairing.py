"""Pairing and the roster (C6, design §13.3; CC-29 to CC-31, CC-79): the one-time code and its link, the comparison
code, the devices and their keys, and the key that a request's key id names.

`agent-inbox pair`, after hera's factor, issues a code under the name the terminal gave the device
(`issue_pair_code`), and prints its link, `<origin>/pair#<code>`, one for each origin a pairing may name (`pair_urls`).
A browser posts its new key with the code (`begin_pairing`) and stays `pending` until the terminal confirms the
comparison code, after the factor again (`confirm_pairing`). A pending device is dropped 10 minutes after its POST
(`expire_pending`). A revoked device stays in the roster (`revoke_device`), and only the terminal revokes one. No key
is ever enrolled twice, whatever became of its device (`key_reused`).

A browser pairs as a device of platform `web` (C6.2, CC-79), and the gateway takes no other platform. It posts one
key, its `sig` key, held as a non-extractable WebCrypto key, and names the origin its page came by; it has no roster
key, so its row holds `NO_ROSTER_KEY`; its name is the one kept with the code; and it awaits the terminal alone
(C6.4). Its comparison code is over the code, the key and the page's origin (`comparison_code_v2`; CC-79), and its
build is its bundle's id (`build_report`; CC-80).

Each change to a device is one `roster` event (C2.1) and one audit record (`pair-begin`, `pair-confirm` or
`device-revoke`), both written in the transaction that makes the change, so a change is never committed without its
record (§12.9). The Device is built in one place, `device_json`, for the events, the roster and sync alike. The record
of a pairing's POST names its verdict, `accepted`, as the record of a refusal of the call names `refused` under the
same op (`api.roster`), and keeps the request's signature. Nothing here logs, and a pairing code is kept only as its
SHA-256 (design §12.9).

The store may hold devices of the retired native app, of other platforms and with a roster key: `device_json` shows
each as its row has it, and a key id `<device>.roster` names no key (`lookup_key`).
"""
import hashlib
import json
import re
import sqlite3
from dataclasses import dataclass

from agent_inbox import ids
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import ts
from agent_inbox.config import Config
from agent_inbox.sanitize import sanitize
from agent_inbox.sigs import point_from_b64url
from agent_inbox.store import append_event, txn
from agent_inbox.vocab import GatewayError

PAIR_CODE_TTL_S = 300  # C6.1: a code is valid 5 minutes
PENDING_TTL_S = 600  # C6.3: a pending device is dropped 10 minutes after its POST
NO_ROSTER_KEY = b""  # what a `web` device's row holds as its roster key, the column being NOT NULL: it names no key
COMPARISON_TEXT_V2 = "agent-inbox pair v2"  # the first line of C6.3's input (CC-79)
_DEVICE_KEY = re.compile(r"([0-9a-f]{12})\.sig")  # C0.5's key id of a device's key
_BUNDLE_ID = re.compile(r"[0-9a-f]{64}")  # C0.7: the id of a bundle of the web client, a `web` device's build (C9.4)


@dataclass(frozen=True)
class PairTicket:
    """A code as `issue_pair_code` made it, for `agent-inbox pair` to show: the code, every link there is for it
    (`pair_urls`), and when it expires."""
    code: str
    urls: tuple[str, ...]
    expires_at: float


@dataclass(frozen=True)
class KeyRef:
    """The key a key id names (C0.5, C4.4). A device's `sig` key comes with the device's state and what it awaits.
    The new `sig` key that a `pair:` key id spells is no device's yet: its `device_id` and `state` are None."""
    device_id: str | None
    kind: str  # "sig" or "pair"
    point: bytes  # the key's 65-byte uncompressed point
    state: str | None  # "pending", "active" or "revoked"
    awaiting: list[str]


def pair_urls(cfg: Config, code: str) -> tuple[str, ...]:
    """Every link for `code` (C6.1): the web link, `<origin>/pair#<code>`, for each origin a pairing may name, in
    `cfg.origins`' order, `cfg.origin`'s first. The code is in the fragment, which reaches no server and no log."""
    return tuple(f"{origin}/pair#{code}" for origin in cfg.origins)


def issue_pair_code(db: sqlite3.Connection, cfg: Config, now: float, name: str | None = None) -> PairTicket:
    """A new one-time code, valid 5 minutes from `now`, for a pairing. Only the code's SHA-256 is stored. `name`,
    what the terminal named the device, is kept in the code's row as given, null without one."""
    code = ids.new_token()
    expires_at = now + PAIR_CODE_TTL_S
    db.execute("INSERT INTO pair_codes (code_sha256, expires_at, name) VALUES (?, ?, ?)",
               (sha256_hex(code.encode("ascii")), expires_at, name))
    return PairTicket(code=code, urls=pair_urls(cfg, code), expires_at=expires_at)


def comparison_code_v2(code: str, sig_key: str, origin: str) -> str:
    """C6.3's six digits: the first 8 bytes of the SHA-256 of the four lines, as a big-endian integer, modulo
    1,000,000, with leading zeros. The last line is the origin the page says it came by, and each string goes exactly
    as given, so that a page served under another name shows another code."""
    digest = hashlib.sha256("\n".join((COMPARISON_TEXT_V2, code, sig_key, origin)).encode("utf-8")).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 1_000_000:06d}"


def begin_pairing(db: sqlite3.Connection, cfg: Config, body: dict, keyid: str, now: float, *,
                  request_sig: dict | None = None) -> dict:
    """`POST /v1/pair` (C6.2), signed under `keyid`, which the caller has verified: C6.2's 202 body. The record of
    the change names its verdict, `accepted`, and keeps `request_sig`, the request's signature (`audit_body`).

    A body out of C6.2's shape is `malformed` (`_web_build`); a missing key reads as null and an unknown one is
    left out (CC-3). Then, in this order, the first failure is the refusal:
    - the code: one issued, unused and unexpired, that keeps a name in its row, the terminal's; else
      `pair_code_invalid`, the one code for all of these;
    - `sig_key` a point on P-256 (`malformed_key`);
    - the signer: `pair:<sig_key>`; else `signature_invalid`;
    - the key never enrolled before, revoked and dropped devices' included; else `key_reused`.

    The new device takes a new id and the code's name, holds `NO_ROSTER_KEY` as its roster key, and is `pending`,
    awaiting `["terminal"]` (C6.4). Its comparison code is over the body's `code`, `sig_key` and `origin`. The code is
    marked used, with the device's id and the comparison code. Its `pair-begin` record has `roster_key_sha256` and
    `rekey` null."""
    build = _web_build(body, cfg)
    with txn(db):
        code_sha256, name = _usable_code(db, body.get("code"), now)
        sig = point_from_b64url(body.get("sig_key"))
        if keyid != "pair:" + body["sig_key"]:
            raise GatewayError("signature_invalid")
        if _enrolled(db, sig):
            raise GatewayError("key_reused")
        shown = comparison_code_v2(body["code"], body["sig_key"], body["origin"])
        device_id, awaiting = ids.new_device_id(), ["terminal"]
        db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, "
                   "roster_key, comparison_code, created_at, build, roster_guard) "
                   "VALUES (?, ?, 'web', 'webcrypto', 'pending', ?, ?, ?, ?, ?, ?, 'none')",
                   (device_id, name, json.dumps(awaiting), sig, NO_ROSTER_KEY, shown, now,
                    None if build is None else json.dumps(build)))
        db.execute("INSERT INTO enrolled_keys (key_sha256, device_id) VALUES (?, ?)", (sha256_hex(sig), device_id))
        db.execute("UPDATE pair_codes SET used_at = ?, device_id = ?, comparison_code = ? WHERE code_sha256 = ?",
                   (now, device_id, shown, code_sha256))
        _announce(db, device_id, now)
        append_audit(db, audit_body("pair-begin", now, request_sig=request_sig, device_id=device_id, keyid=keyid,
                                    rekey=None, platform="web", key_storage="webcrypto", roster_guard="none",
                                    sig_key_sha256=sha256_hex(sig), roster_key_sha256=None, verdict="accepted"), now)
    return {"device_id": device_id, "state": "pending", "awaiting": awaiting, "comparison_code": shown,
            "gateway": cfg.name, "env": cfg.env}


def confirm_pairing(db: sqlite3.Connection, device_id: str, now: float) -> dict:
    """The terminal's confirmation of the comparison code, which `agent-inbox pair` makes only after hera's factor
    (CC-31), and the device as it then is (C6.5): a pending device that awaits the terminal alone is `active` from
    `now`, approved by the terminal. Any other device, an unknown one included, is `not_pending`."""
    with txn(db):
        row = _device_row(db, device_id)
        if row is None or row["state"] != "pending" or json.loads(row["awaiting"]) != ["terminal"]:
            raise GatewayError("not_pending")
        db.execute("UPDATE devices SET state = 'active', awaiting = '[]', approved_by = 'terminal', paired_at = ? "
                   "WHERE device_id = ?", (now, device_id))
        device = _announce(db, device_id, now)
        append_audit(db, audit_body("pair-confirm", now, device_id=device_id, by="terminal", state=device["state"]),
                     now)
    return device


def revoke_device(db: sqlite3.Connection, device_id: str, now: float, *, ha_iphone: str | None = None) -> dict:
    """Revoke a device from `now`, as the terminal does (C3.6, design §13.8), and return it as it then is. A pending
    device may be revoked. An unknown device is `not_found`. A device revoked already is returned as it is, and
    nothing is written. The record names who revoked it, `terminal`, and its verdict, `accepted`.

    The device's push subscription, with its queue and its cards, goes in the transaction that revokes it, whatever
    device is revoked: one `push-unsubscribe` record with the `why` `revoked`, after the
    revocation's own (`push.unsubscribe`; C3.6, C7.10), and nothing where the device has no subscription. The
    removal's log line, `push.unsubscribed`, is written once the revocation has committed (`push.log_removed`): a
    revocation that a later step fails leaves the subscription as it stood, and no line.

    `ha_iphone` is gateway.toml's key of that name as it is written (C7.6), which names the notifier's iPhone by
    its device id or by its pairing's name; None with no configuration for the notifier. When the device revoked
    is the one it names (`phone_id`, read in the revoking transaction before the device's state changes: the id
    the key holds, or under a name the device that is the phone then), the revoking transaction also voids every
    unused nonce of a notification's buttons (`nonces.void_all`; C7.5, C7.7) and drops what the notifier's queue
    holds, each row one `ha-notify` record with the result `dropped` (`sender.drop_queue`; C7.9): Home Assistant's
    path is off from then (`Notifier.ha_on`), and nothing is sent through it to a phone that has been revoked; the
    notifier itself stays on, by push alone, while a device holds a push subscription (C7.10). No other device's
    revocation touches either, and nothing of them is logged: under a name that is every device but the newest
    active device of the name, and so the older of two that both carry it, which `agent-inbox pair` offers to
    revoke once the newer is paired.

    Under a name the queue goes by what the revocation leaves, since the same name is the same phone (I-1 of the
    review of the phone by its name). Where an older active device of the name is left, it is the phone from then
    and Home Assistant reaches it as before: the nonces are voided, the revoked pairing's being every card's, and
    the queue is kept as it stands, each row composed again at its attempt, as at a move by a pairing; the notifier
    gives the cards their buttons again (`policy.turn_on`). Where none is left, the queue is dropped as a turning
    on drops it (`policy.drop_unposted`), which keeps what a card that stands is owed: a withdrawal that was queued
    and never made has its close given back, and a card left with no button is remembered, so that the turning on
    which finds a phone of the name again makes the one and posts the other. Under a device's id the queue is
    dropped as it stood, as before a key could hold a name."""
    unsubscribed: list[dict[str, str]] = []
    with txn(db):
        row = _device_row(db, device_id)
        if row is None:
            raise GatewayError("not_found")
        if row["state"] == "revoked":
            return device_json(row)
        was_the_phone = device_id == phone_id(db, ha_iphone)  # read while the device is still what it was
        db.execute("UPDATE devices SET state = 'revoked', awaiting = '[]', revoked_at = ? WHERE device_id = ?",
                   (now, device_id))
        device = _announce(db, device_id, now)
        append_audit(db, audit_body("device-revoke", now, device_id=device_id, by="terminal", verdict="accepted"),
                     now)
        # imported here, as the notifier's two below are: the notifier's modules import the health, which imports
        # this module
        from agent_inbox.notify import push
        push.unsubscribe(db, device_id, "revoked", now, removed=unsubscribed)
        if was_the_phone:
            from agent_inbox.notify import nonces, policy, sender
            nonces.void_all(db)
            if ids.DEVICE_ID.fullmatch(ha_iphone):
                sender.drop_queue(db, now)
            elif phone(db, ha_iphone) is None:  # under a name: only where no phone is left to send the queue to
                policy.drop_unposted(db, now)
    push.log_removed(unsubscribed)  # the transaction has committed: the line of a removal that stands
    return device


def expire_pending(db: sqlite3.Connection, now: float) -> int:
    """Drop every pending device that the terminal has not confirmed within 10 minutes of its POST (C6.3), and return
    how many went. The keys they posted stay enrolled, so they never return (CC-31)."""
    with txn(db):
        return db.execute("DELETE FROM devices WHERE state = 'pending' AND created_at < ?",
                          (now - PENDING_TTL_S,)).rowcount


def lookup_key(db: sqlite3.Connection, keyid: str) -> KeyRef | None:
    """The key `keyid` names, or None when it names no device's key: an unknown device's, or any id but a device's
    `<device>.sig`, a `<device>.roster` among them (C4.4). A `pair:` key id is the point
    it spells, and one that spells no point on P-256 is `malformed_key`, as its key in the body would be (C6.2)."""
    if keyid.startswith("pair:"):
        return KeyRef(device_id=None, kind="pair", point=point_from_b64url(keyid.removeprefix("pair:")), state=None,
                      awaiting=[])
    match = _DEVICE_KEY.fullmatch(keyid)
    row = None if match is None else _device_row(db, match[1])
    if row is None:
        return None
    return KeyRef(device_id=row["device_id"], kind="sig", point=row["sig_key"], state=row["state"],
                  awaiting=json.loads(row["awaiting"]))


def device_json(row: sqlite3.Row) -> dict:
    """A row of `devices` as C6.5's Device, every key in C6.5's order, `roster_guard` null (a device stored before
    version 6) read as `biometry`, `roster_key_sha256` null for a device whose roster key is `NO_ROSTER_KEY`, a `web`
    device, whose guard reads `none`, and `rekey_pending` last, which is false. The one form of the Device, which
    every roster event, the roster and sync carry."""
    return {"device_id": row["device_id"], "name": row["name"], "platform": row["platform"],
            "key_storage": row["key_storage"], "roster_guard": row["roster_guard"] or "biometry",
            "state": row["state"], "awaiting": json.loads(row["awaiting"]),
            "paired_at": None if row["paired_at"] is None else ts(row["paired_at"]),
            "revoked_at": None if row["revoked_at"] is None else ts(row["revoked_at"]),
            "approved_by": row["approved_by"], "sig_key_sha256": sha256_hex(row["sig_key"]),
            "roster_key_sha256": None if row["roster_key"] == NO_ROSTER_KEY else sha256_hex(row["roster_key"]),
            "build": None if row["build"] is None else json.loads(row["build"]),
            "rekey_pending": False}


def roster(db: sqlite3.Connection) -> list[dict]:
    """Every device, revoked ones included, as C6.5's Devices, in the order of their first requests to pair."""
    return [device_json(row) for row in db.execute("SELECT * FROM devices ORDER BY rowid").fetchall()]


def phones(db: sqlite3.Connection, key: str | None) -> list[dict]:
    """The active devices that gateway.toml's `ha_iphone`, `key`, names (C7.6, C7.7; John's decision of
    2026-11-17), each as the roster's entry (C6.5), in the roster's order; none with no key, which is no
    configuration of Home Assistant's. A key in a device id's form (C0.5) names that device, and the list is that
    one while it is `active`. Any other key is a pairing's name, compared exactly with a device's name as the
    roster keeps it, which is as `agent-inbox pair --name` stored it (`sanitize.pairing_name`): every active device
    of that name, whatever its platform (CC-86).

    This is the one place where the key is read against the roster, at each call and never kept, since a pairing or
    a revocation at the terminal is another process's: the notifier, the intake's device check, health and the
    terminal all ask it (`phone`, `phone_id`), so that they cannot disagree on which device is the phone."""
    if key is None:
        return []
    by_id = ids.DEVICE_ID.fullmatch(key) is not None
    return [device for device in roster(db)
            if device["state"] == "active" and (device["device_id"] if by_id else device["name"]) == key]


def newest(named: list[dict]) -> dict | None:
    """Of the roster's entries `named`, the one paired most recently, None of none: by `paired_at`, the time the
    device became active, at the terminal's confirmation (C6.4, C6.5), read to
    the second; and where two are equal to the second, the one whose device id is the greater, so that the choice
    is the same at every reading."""
    return max(named, key=lambda device: ((device["paired_at"] or "")[:19], device["device_id"]), default=None)


def phone(db: sqlite3.Connection, key: str | None) -> dict | None:
    """The device that is the phone now (C7.7), as the roster's entry: of the active devices that `key` names
    (`phones`), the one paired most recently (`newest`). Under a device's id that is the device itself while it is
    active. Under a pairing's name more than one active device may carry the name, as from the moment the phone's
    browser is paired again until the older entry is revoked, or for good where it never is: the newest pairing
    is the phone, being the one the phone's browser now holds, and Home Assistant's path stays on (John's decision
    of 2026-11-17, as he changed it that day). None where the key names no active device."""
    return newest(phones(db, key))


def phone_id(db: sqlite3.Connection, key: str | None) -> str | None:
    """The id of the device that `key` names, for what is kept by a device's id, the audit's `iphone` and the
    rate's buckets (C7.7), and for the revocation's test (`revoke_device`): `key` itself where it is a device id,
    whatever that device's state, as before a key could be a name; under a pairing's name the id of the device
    that is the phone now (`phone`), None where there is none; and None with no key."""
    if key is None or ids.DEVICE_ID.fullmatch(key):
        return key
    named = phone(db, key)
    return None if named is None else named["device_id"]


def code_used_by(db: sqlite3.Connection, code: str) -> tuple[str, str] | None:
    """The device that `code` paired and the comparison code that the terminal shows for it, or None while the code
    is unused: what `agent-inbox pair` waits for."""
    row = db.execute("SELECT device_id, p.comparison_code FROM pair_codes AS p JOIN devices USING (device_id) "
                     "WHERE code_sha256 = ?", (sha256_hex(code.encode("ascii")),)).fetchone()
    return None if row is None else (row["device_id"], row["comparison_code"])


def awaiting_terminal(db: sqlite3.Connection, device_id: str) -> str:
    """The name of the device that the terminal is to confirm (C6.3)."""
    return _device_row(db, device_id)["name"]


def _web_build(body: object, cfg: Config) -> dict | None:
    """The build of C6.2's body, once the body is held to its shape, or `malformed`: an object whose `platform` is
    `web`, the one platform there is, whose `key_storage` is `webcrypto` and whose `roster_guard` is `none` in so
    many words, whose `name`, `roster_key` and `rekey` are null, and whose `origin` is a text that is one of
    `cfg.origins` exactly as written (C0.2, C4.6). Its build is read by `build_report`. The device's name is no part
    of the body: it takes the one kept with its code."""
    if not isinstance(body, dict):
        raise GatewayError("malformed")
    origin = body.get("origin")
    if (body.get("platform") != "web" or body.get("key_storage") != "webcrypto" or body.get("roster_guard") != "none"
            or body.get("name") is not None or body.get("roster_key") is not None or body.get("rekey") is not None
            or not isinstance(origin, str) or origin not in cfg.origins):
        raise GatewayError("malformed")
    return build_report(body.get("build"))


def build_report(build: object) -> dict | None:
    """C6.5's `build` from the body's (C9.4, CC-80): null, or its commit, its bundle's id, 64 lowercase hex, with a
    profile's expiry of null, a browser having no profile, and nothing else. Anything else is `malformed`. The sync
    reads the build that its query reports (C2.4) through this too."""
    if build is None:
        return None
    if not isinstance(build, dict):
        raise GatewayError("malformed")
    commit, expires = build.get("commit"), build.get("profile_expires_at")
    if not (isinstance(commit, str) and _BUNDLE_ID.fullmatch(commit)) or expires is not None:
        raise GatewayError("malformed")
    return {"commit": commit, "profile_expires_at": None}


def _usable_code(db: sqlite3.Connection, code: object, now: float) -> tuple[str, str]:
    """The SHA-256 of `code` and the name its row keeps, when it was issued for a pairing, is unused and unexpired (it
    is valid through its last second), and keeps a name, the terminal's for the device (`issue_pair_code`), of which
    something visible is left once sanitized: that name as `sanitize` leaves it. Anything else is
    `pair_code_invalid`."""
    if not isinstance(code, str) or ids.NONCE.fullmatch(code) is None:  # a code has a nonce's shape (C0.5, C6.1)
        raise GatewayError("pair_code_invalid")
    code_sha256 = sha256_hex(code.encode("ascii"))
    row = db.execute("SELECT expires_at, rekey, used_at, name FROM pair_codes WHERE code_sha256 = ?",
                     (code_sha256,)).fetchone()
    if row is None or row["used_at"] is not None or now > row["expires_at"] or row["rekey"] is not None:
        raise GatewayError("pair_code_invalid")
    name = sanitize(row["name"] or "")
    if not name.strip():
        raise GatewayError("pair_code_invalid")
    return code_sha256, name


def _device_row(db: sqlite3.Connection, device_id: str) -> sqlite3.Row | None:
    return db.execute("SELECT * FROM devices WHERE device_id = ?", (device_id,)).fetchone()


def _enrolled(db: sqlite3.Connection, point: bytes) -> bool:
    """Whether the key was ever enrolled, with any device, in either role."""
    return db.execute("SELECT 1 FROM enrolled_keys WHERE key_sha256 = ?", (sha256_hex(point),)).fetchone() is not None


def _announce(db: sqlite3.Connection, device_id: str, now: float) -> dict:
    """Append the `roster` event that carries the device as it now is (C2.1), and return the device."""
    device = device_json(_device_row(db, device_id))
    append_event(db, "roster", device_id, device, now)
    return device
