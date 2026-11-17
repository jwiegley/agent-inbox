"""Pairing and the roster (C6, design §13.3; CC-29 to CC-31, CC-79): the one-time code and its link, the comparison
code, the devices and their keys, and the key that a request's key id names.

`agent-inbox pair`, after hera's factor, issues a code (`issue_pair_code`). A device posts its two new keys with it
(`begin_pairing`) and stays `pending` until the terminal confirms the comparison code, after the factor again
(`confirm_pairing`), and, when another device was active, until that one approves it with its roster key
(`approve_device`). A rekey (C6.4) registers a new roster key, which waits in its code's row of `pair_codes` until
the terminal confirms it the same way; meanwhile the device stays active and signs as before, but makes no roster
call (`rekey_pending`; the coordinator's ruling on Task 10, which amends S110-8). A pending device, or a pending
rekey, is dropped 10 minutes after its POST (`expire_pending`), a dropped rekey leaving its device as it was. A
revoked device stays in the roster (`revoke_device`). No key is ever enrolled twice, whatever became of its device
(`key_reused`).

In `loopback` mode (C0.7) a code's link is the web link, one for each origin a pairing may name (`pair_urls`), and the
name the terminal gave the device is kept with the code (`issue_pair_code`). A `web` pairing's comparison code is
version 2's, over the code, the key and the page's origin (`comparison_code_v2`; CC-79).

A browser pairs as a device of platform `web` (C6.2, CC-79), which a gateway in `loopback` mode takes and no other,
as it takes no other platform. It posts one key, its `sig` key, held as a non-extractable WebCrypto key, and names the
origin its page came by; it has no roster key, so its row holds `NO_ROSTER_KEY`, its `<device>.roster` names no key
(`lookup_key`) and no roster call is open to it; its name is the one kept with the code; and it awaits the terminal
alone, whatever the roster holds, is approved by no device and approves none (C6.4). Its build is its bundle's id
(`build_report`; CC-80).

Each change to a device is one `roster` event (C2.1) and one audit record (`pair-begin`, `pair-confirm`,
`device-approve` or `device-revoke`), both written in the transaction that makes the change, so a change is never
committed without its record (§12.9). A rekey's POST and its drop 10 minutes later change the device's C6.5
`rekey_pending` alone, and each is a `roster` event too, written in the transaction that makes it, so that the app's
rekey flow sees it turn (M2 and M47 of the whole-branch review, ruled by the coordinator): the Device is built in one
place, `device_json`, for the events, the roster, sync and the approve and revoke responses alike. The record of a
roster call's change, any but the terminal's `pair-confirm`, names its verdict, `accepted`, as the record of a refusal
of the call names `refused` under the same op (`api.roster`); and the record of a change that a device's request made
keeps the request's signature. Nothing here logs, and a pairing code is kept only as its SHA-256 (design §12.9).
"""
import hashlib
import json
import re
import sqlite3
import urllib.parse
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox import ids
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.builds import recount_refreshes
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import is_timestamp, ts
from agent_inbox.config import Config
from agent_inbox.sanitize import sanitize
from agent_inbox.sigs import point_from_b64url
from agent_inbox.store import append_event, txn
from agent_inbox.vocab import GatewayError

if TYPE_CHECKING:  # health reads the roster here, so its Notices is imported for the annotation alone
    from agent_inbox.health import Notices

PAIR_CODE_TTL_S = 300  # C6.1: a code is valid 5 minutes
PENDING_TTL_S = 600  # C6.3: a pending device is dropped 10 minutes after its POST
PLATFORMS = ("ios", "ipados", "macos", "simulator", "web")  # C6.2; `web` in `loopback` mode alone (C4.6)
KEY_STORAGES = ("secure-enclave", "software", "webcrypto")  # C6.5; `webcrypto` is a `web` device's, and no other's
# C6.2, C4.4: what guards the roster key; `none` is a `web` device's, which has no roster key, and no other's
ROSTER_GUARDS = ("biometry", "companion", "user-presence", "none")
NO_ROSTER_KEY = b""  # what a `web` device's row holds as its roster key, the column being NOT NULL: it names no key
COMPARISON_TEXT = "agent-inbox pair v1"  # the first line of C6.3's input
COMPARISON_TEXT_V2 = "agent-inbox pair v2"  # the first line of C6.3's input for a `web` pairing (CC-79)
_DEVICE_KEY = re.compile(r"([0-9a-f]{12})\.(sig|roster)")  # C0.5's key id of a device's key
_BUNDLE_ID = re.compile(r"[0-9a-f]{64}")  # C0.7: the id of a bundle of the web client, a `web` device's build (C9.4)


@dataclass(frozen=True)
class PairTicket:
    """A code as `issue_pair_code` made it, for `agent-inbox pair` to show: the code, its link (C6.1), every link
    there is for it (`pair_urls`), of which `url` is the first, when it expires and the device a rekey code is for."""
    code: str
    url: str
    urls: tuple[str, ...]
    expires_at: float
    rekey: str | None


@dataclass(frozen=True)
class KeyRef:
    """The key a key id names (C0.5, C4.4). A device's `sig` or `roster` key comes with the device's state and what
    it awaits. The new `sig` key that a `pair:` key id spells is no device's yet: its `device_id` and `state` are
    None."""
    device_id: str | None
    kind: str  # "sig", "roster" or "pair"
    point: bytes  # the key's 65-byte uncompressed point
    state: str | None  # "pending", "active" or "revoked"
    awaiting: list[str]


def pair_url(cfg: Config, code: str, pin: str, exp: int) -> str:
    """C6.1's link: its fields in C6.1's order, each value percent-encoded where a URL needs it (a gateway name with
    a space or an `&`), the `:` of an address and port kept."""
    query = urllib.parse.urlencode(
        [("v", 1), ("env", cfg.env), ("gw", cfg.name), ("code", code), ("lan", f"{cfg.lan}:{cfg.port}"),
         ("wg", f"{cfg.wg}:{cfg.port}"), ("pin", pin), ("exp", exp)], safe=":", quote_via=urllib.parse.quote)
    return f"agentinbox://pair?{query}"


def pair_urls(cfg: Config, code: str, pin: str | None, exp: int) -> tuple[str, ...]:
    """Every link for `code` (C6.1). In `addresses` mode the native link alone (`pair_url`). In `loopback` mode the
    web link, `<origin>/pair#<code>`, for each origin a pairing may name, in `cfg.origins`' order, `cfg.origin`'s
    first: the code is in the fragment, which reaches no server and no log, and the link has no `pin`, `env`, `gw` or
    `exp`."""
    if cfg.listen != "loopback":
        return (pair_url(cfg, code, pin, exp),)
    return tuple(f"{origin}/pair#{code}" for origin in cfg.origins)


def issue_pair_code(db: sqlite3.Connection, cfg: Config, pin: str | None, now: float, rekey: str | None = None,
                    name: str | None = None) -> PairTicket:
    """A new one-time code, valid 5 minutes from `now`, for a pairing, or for a rekey of the device `rekey`. Only
    the code's SHA-256 is stored. The native link's `exp` is the expiry's whole second, so the device never takes the
    code to live longer than the gateway does. `pin` is None in `loopback` mode, where there is none. `name`, what the
    terminal named the device, is kept in the code's row as given, null without one."""
    code = ids.new_token()
    expires_at = now + PAIR_CODE_TTL_S
    db.execute("INSERT INTO pair_codes (code_sha256, expires_at, rekey, name) VALUES (?, ?, ?, ?)",
               (sha256_hex(code.encode("ascii")), expires_at, rekey, name))
    urls = pair_urls(cfg, code, pin, int(expires_at))
    return PairTicket(code=code, url=urls[0], urls=urls, expires_at=expires_at, rekey=rekey)


def comparison_code(code: str, sig_key: str, roster_key: str, pin: str) -> str:
    """C6.3's six digits: the first 8 bytes of the SHA-256 of the five lines, as a big-endian integer, modulo
    1,000,000, with leading zeros."""
    digest = hashlib.sha256("\n".join((COMPARISON_TEXT, code, sig_key, roster_key, pin)).encode("utf-8")).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 1_000_000:06d}"


def comparison_code_v2(code: str, sig_key: str, origin: str) -> str:
    """C6.3's six digits for a `web` pairing, which has no roster key and no pin: by `comparison_code`'s own
    arithmetic over the four lines, the last the origin the page says it came by, each string exactly as given, so
    that a page served under another name shows another code."""
    digest = hashlib.sha256("\n".join((COMPARISON_TEXT_V2, code, sig_key, origin)).encode("utf-8")).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 1_000_000:06d}"


def begin_pairing(db: sqlite3.Connection, cfg: Config, body: dict, keyid: str, pin: str | None, now: float, *,
                  request_sig: dict | None = None) -> dict:
    """`POST /v1/pair` (C6.2), signed under `keyid`, which the caller has verified: C6.2's 202 body. The record of
    the change names its verdict, `accepted`, and keeps `request_sig`, the request's signature (`audit_body`).

    A body out of C6.2's shape is `malformed`; a missing key reads as null and an unknown one is left out (CC-3).
    Then, in this order, the first failure is the refusal:
    - the code: one issued, unused and unexpired, whose rekey is the body's `rekey` (a rekey code names the device,
      any other code names none); else `pair_code_invalid`, the one code for all of these;
    - in production, `key_storage` `software` (`software_key_refused`), then `platform` `simulator`
      (`simulator_refused`), C4.6;
    - both keys points on P-256 (`malformed_key`);
    - the signer: `pair:<sig_key>` for a pairing, and for a rekey `<device>.sig` with `sig_key` the device's
      enrolled key; else `signature_invalid`. A rekey's device must be active, and is refused as a request it signed
      would be: `unknown_key`, `device_pending` or `device_revoked`;
    - no key enrolled before, revoked and dropped devices' included, and not one key in both roles; for a rekey only
      the roster key must be new; else `key_reused`.

    A new device takes a new id and is `pending`, awaiting `["terminal"]`, or `["terminal", "device"]` while an
    active device that holds a roster key exists (`_an_active_device`). Its name is kept as `sanitize` leaves it.
    A rekey changes no device: the device stays
    `active` and goes on signing with its sig key, and the new roster key waits in the code's row, in place of any
    earlier rekey of the device still waiting, until the terminal confirms it (`confirm_pairing`) or 10 minutes
    after this POST (`expire_pending`); the coordinator's ruling on Task 10. Its `roster` event carries the device
    with `rekey_pending` true. Its 202 body says what awaits the
    terminal: the rekey, `pending` and awaiting `["terminal"]`. The code is marked used, with the device's id and
    the comparison code. The body's `roster_guard` is kept with the new device, or for a rekey with its roster key
    in the code's row, which the terminal's confirmation gives the device with the key (C6.2, C6.5).

    A `web` body (`_pairing_fields`), which a gateway in `loopback` mode takes and no other, goes by the same order
    with these differences: its code must also keep a name in its row, the terminal's, else `pair_code_invalid`;
    production's two refusals are not asked of it, its key storage being `webcrypto` and its platform `web` (C4.6); it
    has the one key, `sig_key`, which alone must be a point, sign the request as `pair:<sig_key>` and never have been
    enrolled, and which alone joins `enrolled_keys`. The new device takes the code's name, holds `NO_ROSTER_KEY` as
    its roster key, and awaits `["terminal"]` whatever the roster holds (C6.4); its comparison code is version 2's,
    over the body's `code`, `sig_key` and `origin`, and `pin`, None in `loopback` mode, is not read; its `pair-begin`
    record has `roster_key_sha256` null. The 202 body is the same."""
    name, platform, key_storage, roster_guard, build = _pairing_fields(body, cfg)
    web = platform == "web"
    with txn(db):
        code_sha256, rekey, kept = _usable_code(db, body.get("code"), body.get("rekey"), now, named=web)
        if web:
            name = kept  # the terminal's name for the device, which the code's row keeps
        if cfg.env != "dev" and key_storage == "software":
            raise GatewayError("software_key_refused")
        if cfg.env != "dev" and platform == "simulator":
            raise GatewayError("simulator_refused")
        sig = point_from_b64url(body.get("sig_key"))
        roster_key = NO_ROSTER_KEY if web else point_from_b64url(body.get("roster_key"))
        if rekey is None:
            signed_with_sig_key = keyid == "pair:" + body["sig_key"]
        else:
            signed_with_sig_key = keyid == f"{rekey}.sig" and _active_device(db, rekey)["sig_key"] == sig
        if not signed_with_sig_key:
            raise GatewayError("signature_invalid")
        new_keys = (sig,) if web else (roster_key,) if rekey is not None else (sig, roster_key)
        if sig == roster_key or any(_enrolled(db, key) for key in new_keys):
            raise GatewayError("key_reused")
        if web:
            shown = comparison_code_v2(body["code"], body["sig_key"], body["origin"])
        else:
            shown = comparison_code(body["code"], body["sig_key"], body["roster_key"], pin)
        if rekey is None:
            device_id = ids.new_device_id()
            awaiting = ["terminal", "device"] if not web and _an_active_device(db) else ["terminal"]
            db.execute("INSERT INTO devices (device_id, name, platform, key_storage, state, awaiting, sig_key, "
                       "roster_key, comparison_code, created_at, build, roster_guard) "
                       "VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)",
                       (device_id, name, platform, key_storage, json.dumps(awaiting), sig, roster_key, shown, now,
                        None if build is None else json.dumps(build), roster_guard))
        else:  # the device is left as it is; a rekey of it posted earlier and still waiting gives way to this one
            device_id, awaiting = rekey, ["terminal"]
            db.execute("DELETE FROM pair_codes WHERE rekey = ? AND roster_key IS NOT NULL", (device_id,))
        db.executemany("INSERT INTO enrolled_keys (key_sha256, device_id) VALUES (?, ?)",
                       [(sha256_hex(key), device_id) for key in new_keys])
        waits = rekey is not None  # a rekey's roster key and its guard wait in the code's row for the terminal
        db.execute("UPDATE pair_codes SET used_at = ?, device_id = ?, comparison_code = ?, roster_key = ?, "
                   "roster_guard = ? WHERE code_sha256 = ?",
                   (now, device_id, shown, roster_key if waits else None, roster_guard if waits else None,
                    code_sha256))
        _announce(db, device_id, now)  # for a rekey, its device's rekey_pending, now true
        append_audit(db, audit_body("pair-begin", now, request_sig=request_sig, device_id=device_id, keyid=keyid,
                                    rekey=rekey, platform=platform, key_storage=key_storage, roster_guard=roster_guard,
                                    sig_key_sha256=sha256_hex(sig),
                                    roster_key_sha256=None if web else sha256_hex(roster_key),
                                    verdict="accepted"), now)
    return {"device_id": device_id, "state": "pending", "awaiting": awaiting, "comparison_code": shown,
            "gateway": cfg.name, "env": cfg.env}


def confirm_pairing(db: sqlite3.Connection, device_id: str, now: float) -> dict:
    """The terminal's confirmation of the comparison code, which `agent-inbox pair` makes only after hera's factor
    (CC-31), and the device as it then is (C6.5). An active device whose rekey waits takes the rekey's roster key in
    place of its own, with the guard the rekey declared (null, from a store before version 6, read as `biometry`), the
    rekey's row is cleared, and nothing else of the device changes; the record names the key and its guard (the
    coordinator's ruling on Task 10). A pending device that awaits nothing else is `active` from `now`, approved
    by the terminal; one that awaits an enrolled device too stays `pending`, awaiting `["device"]` (C6.4). Any other
    device, an unknown one included, is `not_pending`."""
    with txn(db):
        row, waiting = _device_row(db, device_id), _pending_rekey(db, device_id)
        if row is not None and row["state"] == "active" and waiting is not None:
            guard = waiting["roster_guard"] or "biometry"
            db.execute("UPDATE devices SET roster_key = ?, roster_guard = ? WHERE device_id = ?",
                       (waiting["roster_key"], guard, device_id))
            db.execute("DELETE FROM pair_codes WHERE code_sha256 = ?", (waiting["code_sha256"],))
            named = {"roster_key_sha256": sha256_hex(waiting["roster_key"]), "roster_guard": guard}
        else:
            awaiting = [] if row is None else json.loads(row["awaiting"])
            if row is None or row["state"] != "pending" or "terminal" not in awaiting:
                raise GatewayError("not_pending")
            rest = [party for party in awaiting if party != "terminal"]
            if rest:
                db.execute("UPDATE devices SET awaiting = ? WHERE device_id = ?", (json.dumps(rest), device_id))
            else:
                _activate(db, device_id, "terminal", now)
            named = {}
        device = _announce(db, device_id, now)
        append_audit(db, audit_body("pair-confirm", now, device_id=device_id, by="terminal", state=device["state"],
                                    **named), now)
    return device


def approve_device(db: sqlite3.Connection, device_id: str, by_device: str, now: float, *,
                   request_sig: dict | None = None) -> dict:
    """An enrolled device's approval of a second device with its roster key (C6.4, C3.6), and the device as it then
    is: `active` from `now`, approved by `device:<by_device>`. The approver must be active, and is refused as a
    request it signed would be (`unknown_key`, `device_pending`, `device_revoked`, and `roster_required` while its
    rekey waits); so a device never approves itself. The device must be pending and await only this approval, the
    terminal having confirmed it first (C6.4), else `not_pending`. The record names its verdict, `accepted`, and
    keeps `request_sig`, the request's signature (`audit_body`)."""
    with txn(db):
        _roster_signer(db, by_device)
        row = _device_row(db, device_id)
        if row is None or row["state"] != "pending" or json.loads(row["awaiting"]) != ["device"]:
            raise GatewayError("not_pending")
        _activate(db, device_id, f"device:{by_device}", now)
        device = _announce(db, device_id, now)
        append_audit(db, audit_body("device-approve", now, request_sig=request_sig, device_id=device_id,
                                    by=f"device:{by_device}", verdict="accepted"), now)
    return device


def revoke_device(db: sqlite3.Connection, device_id: str, by: str, now: float, *,
                  request_sig: dict | None = None, notices: Notices | None = None,
                  ha_iphone: str | None = None) -> dict:
    """Revoke a device from `now` (C3.6, design §13.8), and return it as it then is. `by` is `terminal`, which
    revokes any device, or `device:<id>`, an active device revoking another one: itself is `self_revoke`, and one
    not active, or whose rekey waits, is refused as a request it signed would be. A pending device may be revoked.
    An unknown device is `not_found`. A device revoked already is returned as it is, and nothing is written. Any
    other `by` is a ValueError. The record names its verdict, `accepted`, and keeps `request_sig`, the signature of
    a device's request (`audit_body`). With `notices`, the context's (`health.Notices`), the refresh notice is
    recomputed in the revocation's transaction, so that the device's failure no longer counts from it
    (`builds.recount_refreshes`; the coordinator's ruling on Task 37, in 40c); the terminal, which runs in a process
    of its own with no context, gives none, and the gateway recomputes it at its next read of the results.

    The device's push subscription, with its queue and its cards, goes in the transaction that revokes it, whatever
    device is revoked and whoever revokes it: one `push-unsubscribe` record with the `why` `revoked`, after the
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
    revoker = None if by == "terminal" else by.removeprefix("device:")
    if revoker is not None and not (by.startswith("device:") and ids.DEVICE_ID.fullmatch(revoker)):
        raise ValueError(f"a revocation is by the terminal or by device:<id>, not {by!r}")
    if revoker == device_id:
        raise GatewayError("self_revoke")
    unsubscribed: list[dict[str, str]] = []
    with txn(db):
        if revoker is not None:
            _roster_signer(db, revoker)
        row = _device_row(db, device_id)
        if row is None:
            raise GatewayError("not_found")
        if row["state"] == "revoked":
            return device_json(db, row)
        was_the_phone = device_id == phone_id(db, ha_iphone)  # read while the device is still what it was
        db.execute("UPDATE devices SET state = 'revoked', awaiting = '[]', revoked_at = ? WHERE device_id = ?",
                   (now, device_id))
        device = _announce(db, device_id, now)
        append_audit(db, audit_body("device-revoke", now, request_sig=request_sig, device_id=device_id, by=by,
                                    verdict="accepted"), now)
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
        if notices is not None:
            recount_refreshes(db, notices, now)
    push.log_removed(unsubscribed)  # the transaction has committed: the line of a removal that stands
    return device


def expire_pending(db: sqlite3.Connection, now: float) -> int:
    """Drop what the terminal has not confirmed within 10 minutes of its POST (C6.3), and return how many went:
    every pending device, and every pending rekey, whose device stays as it was, active with its old roster key (the
    coordinator's ruling on Task 10), and is announced, its `rekey_pending` false again. The keys they posted stay
    enrolled, so they never return (CC-31)."""
    with txn(db):
        devices = db.execute("DELETE FROM devices WHERE state = 'pending' AND created_at < ?",
                             (now - PENDING_TTL_S,)).rowcount
        dropped = [row["rekey"] for row in db.execute("DELETE FROM pair_codes WHERE roster_key IS NOT NULL "
                                                      "AND used_at < ? RETURNING rekey", (now - PENDING_TTL_S,))]
        for device_id in dropped:
            if _device_row(db, device_id) is not None:
                _announce(db, device_id, now)
    return devices + len(dropped)


def rekey_pending(db: sqlite3.Connection, device_id: str) -> bool:
    """Whether the device has posted a new roster key that the terminal has yet to confirm (C6.4). While it has, its
    roster calls are refused `roster_required`: its old roster key died with the enrolment of its guard that the rekey
    replaces, Face ID's, or a Mac's Touch ID's, Apple Watch approval's or login password's (C4.4; the coordinator's
    ruling on Task 10)."""
    return _pending_rekey(db, device_id) is not None


def lookup_key(db: sqlite3.Connection, keyid: str) -> KeyRef | None:
    """The key `keyid` names, or None when it names no device's key: an unknown device's, or `<device>.roster` of a
    device whose roster key is `NO_ROSTER_KEY`, a `web` device, which has none (C4.4). A `pair:` key id is the point
    it spells, and one that spells no point on P-256 is `malformed_key`, as its key in the body would be (C6.2)."""
    if keyid.startswith("pair:"):
        return KeyRef(device_id=None, kind="pair", point=point_from_b64url(keyid.removeprefix("pair:")), state=None,
                      awaiting=[])
    match = _DEVICE_KEY.fullmatch(keyid)
    row = None if match is None else _device_row(db, match[1])
    if row is None or (match[2] == "roster" and row["roster_key"] == NO_ROSTER_KEY):
        return None
    return KeyRef(device_id=row["device_id"], kind=match[2], point=row[f"{match[2]}_key"], state=row["state"],
                  awaiting=json.loads(row["awaiting"]))


def device_json(db: sqlite3.Connection, row: sqlite3.Row) -> dict:
    """A row of `devices` as C6.5's Device, every key in C6.5's order, `roster_guard` null (a device stored before
    version 6) read as `biometry`, `roster_key_sha256` null for a device whose roster key is `NO_ROSTER_KEY`, a `web`
    device, whose guard reads `none`, and `rekey_pending` last: whether a rekey of the device waits for the terminal
    (`rekey_pending`). The one form of the Device, which every roster event, the roster and the approve and revoke
    responses carry."""
    return {"device_id": row["device_id"], "name": row["name"], "platform": row["platform"],
            "key_storage": row["key_storage"], "roster_guard": row["roster_guard"] or "biometry",
            "state": row["state"], "awaiting": json.loads(row["awaiting"]),
            "paired_at": None if row["paired_at"] is None else ts(row["paired_at"]),
            "revoked_at": None if row["revoked_at"] is None else ts(row["revoked_at"]),
            "approved_by": row["approved_by"], "sig_key_sha256": sha256_hex(row["sig_key"]),
            "roster_key_sha256": None if row["roster_key"] == NO_ROSTER_KEY else sha256_hex(row["roster_key"]),
            "build": None if row["build"] is None else json.loads(row["build"]),
            "rekey_pending": rekey_pending(db, row["device_id"])}


def roster(db: sqlite3.Connection) -> list[dict]:
    """Every device, revoked ones included, as C6.5's Devices, in the order of their first requests to pair."""
    return [device_json(db, row) for row in db.execute("SELECT * FROM devices ORDER BY rowid").fetchall()]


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
    device became active, at the terminal's confirmation or an enrolled device's approval (C6.4, C6.5), read to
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
    """The device that `code` paired or rekeyed and the comparison code that the terminal shows for it, or None
    while the code is unused, and once its rekey is confirmed, dropped or overtaken: what `agent-inbox pair` waits
    for."""
    row = db.execute("SELECT device_id, p.comparison_code FROM pair_codes AS p JOIN devices USING (device_id) "
                     "WHERE code_sha256 = ?", (sha256_hex(code.encode("ascii")),)).fetchone()
    return None if row is None else (row["device_id"], row["comparison_code"])


def awaiting_terminal(db: sqlite3.Connection, device_id: str) -> tuple[str, str, str, str | None]:
    """The device the terminal is to confirm (C6.3): its name, its platform, the guard of the roster key the
    confirmation gives it, and, for a rekey, the guard of the roster key it replaces (C4.4); a guard stored as null reads
    as `biometry`."""
    row, waiting = _device_row(db, device_id), _pending_rekey(db, device_id)
    if row["state"] == "active" and waiting is not None:
        return row["name"], row["platform"], waiting["roster_guard"] or "biometry", row["roster_guard"] or "biometry"
    return row["name"], row["platform"], row["roster_guard"] or "biometry", None


def _pairing_fields(body: object, cfg: Config) -> tuple[str | None, str, str, str, dict | None]:
    """The name (sanitized), platform, key storage, roster guard and build of C6.2's body, or `malformed`: a body
    that is not an object, a name that is not text or keeps nothing visible once sanitized, or a platform, a key
    storage or a roster guard outside its list (C0.2). A roster guard missing or null reads as `biometry` (C6.2).

    The platform `web` is taken in `loopback` mode alone and every other in `addresses` mode alone (C4.6), by
    `cfg`'s `listen`. A `web` body carries `key_storage` `webcrypto`, `roster_guard` `none` in so many words, `name`,
    `roster_key` and `rekey` null, and `origin`, a text that is one of `cfg.origins` exactly as written; its build is
    read as a `web` device's (`build_report`), and its name here is None, the device taking the one kept with its
    code. A body of any other platform carries neither `webcrypto` nor the guard `none`, and its `origin` is a key
    not known, left out (CC-3). Anything else is `malformed`."""
    if not isinstance(body, dict):
        raise GatewayError("malformed")
    name, platform, key_storage = body.get("name"), body.get("platform"), body.get("key_storage")
    roster_guard = body.get("roster_guard")
    if platform == "web":
        origin = body.get("origin")
        if (cfg.listen != "loopback" or key_storage != "webcrypto" or roster_guard != "none" or name is not None
                or body.get("roster_key") is not None or body.get("rekey") is not None
                or not isinstance(origin, str) or origin not in cfg.origins):
            raise GatewayError("malformed")
        return None, platform, key_storage, roster_guard, build_report(body.get("build"), web=True)
    roster_guard = "biometry" if roster_guard is None else roster_guard
    name = sanitize(name) if isinstance(name, str) else ""
    if (not name.strip() or platform not in PLATFORMS or key_storage not in KEY_STORAGES
            or roster_guard not in ROSTER_GUARDS or cfg.listen != "addresses" or key_storage == "webcrypto"
            or roster_guard == "none"):
        raise GatewayError("malformed")
    return name, platform, key_storage, roster_guard, build_report(body.get("build"))


def build_report(build: object, *, web: bool = False) -> dict | None:
    """C6.5's `build` from the body's: null, or its commit (40 hex, or `dev`) and its profile's expiry (a
    timestamp, or null) and nothing else. Anything else is `malformed`. The sync reads the build that its query
    reports (C2.4) through this too.

    With `web`, a `web` device's (C9.4, CC-80): null, or its commit, its bundle's id, 64 lowercase hex, with a
    profile's expiry of null, a browser having no profile, and nothing else. Without it 64 hex is no commit, so the
    bundle's id is no native device's build, as a commit or `dev` is no `web` device's."""
    if build is None:
        return None
    if not isinstance(build, dict):
        raise GatewayError("malformed")
    commit, expires = build.get("commit"), build.get("profile_expires_at")
    if web:
        if not (isinstance(commit, str) and _BUNDLE_ID.fullmatch(commit)) or expires is not None:
            raise GatewayError("malformed")
        return {"commit": commit, "profile_expires_at": None}
    if not (commit == "dev" or isinstance(commit, str) and ids.COMMIT.fullmatch(commit)):
        raise GatewayError("malformed")
    if expires is not None and not is_timestamp(expires):
        raise GatewayError("malformed")
    return {"commit": commit, "profile_expires_at": expires}


def _usable_code(db: sqlite3.Connection, code: object, rekey: object, now: float, *,
                 named: bool = False) -> tuple[str, str | None, str | None]:
    """The SHA-256 of `code` and the device it rekeys, when it was issued, is unused and unexpired (it is valid
    through its last second), and is for the call: for a rekey of `rekey`, or for a pairing when `rekey` is None.
    With `named`, a `web` pairing's, the code must also keep a name in its row, the terminal's for the device
    (`issue_pair_code`), of which something visible is left once sanitized; that name, as `sanitize` leaves it, is
    the third value, None without `named`. Anything else is `pair_code_invalid`."""
    if not isinstance(code, str) or ids.NONCE.fullmatch(code) is None:  # a code has a nonce's shape (C0.5, C6.1)
        raise GatewayError("pair_code_invalid")
    code_sha256 = sha256_hex(code.encode("ascii"))
    row = db.execute("SELECT expires_at, rekey, used_at, name FROM pair_codes WHERE code_sha256 = ?",
                     (code_sha256,)).fetchone()
    if row is None or row["used_at"] is not None or now > row["expires_at"] or row["rekey"] != rekey:
        raise GatewayError("pair_code_invalid")
    name = sanitize(row["name"] or "") if named else None
    if named and not name.strip():
        raise GatewayError("pair_code_invalid")
    return code_sha256, row["rekey"], name


def _device_row(db: sqlite3.Connection, device_id: str) -> sqlite3.Row | None:
    return db.execute("SELECT * FROM devices WHERE device_id = ?", (device_id,)).fetchone()


def _active_device(db: sqlite3.Connection, device_id: str) -> sqlite3.Row:
    """The row of an active device, or the refusal that a request signed by the device would get (C4.3, C4.4):
    `unknown_key`, `device_pending` with what it awaits, or `device_revoked`."""
    row = _device_row(db, device_id)
    if row is None:
        raise GatewayError("unknown_key")
    if row["state"] == "pending":
        raise GatewayError("device_pending", awaiting=json.loads(row["awaiting"]))
    if row["state"] == "revoked":
        raise GatewayError("device_revoked")
    return row


def _roster_signer(db: sqlite3.Connection, device_id: str) -> sqlite3.Row:
    """The row of a device that may sign a roster call (C4.4): an active one whose rekey is not waiting. Any other
    is refused as a request it signed would be: as `_active_device` refuses it, or `roster_required` while its
    rekey waits."""
    row = _active_device(db, device_id)
    if rekey_pending(db, device_id):
        raise GatewayError("roster_required")
    return row


def _pending_rekey(db: sqlite3.Connection, device_id: str) -> sqlite3.Row | None:
    """The `pair_codes` row of the device's rekey that waits for the terminal, with its new roster key and that key's
    guard, or None. A device has one at most, since a later rekey takes the place of an earlier one."""
    return db.execute("SELECT code_sha256, roster_key, roster_guard FROM pair_codes "
                      "WHERE rekey = ? AND roster_key IS NOT NULL", (device_id,)).fetchone()


def _an_active_device(db: sqlite3.Connection) -> bool:
    """Whether the roster holds an active device that can approve another (C6.4): one that holds a roster key. A
    web device holds none (`NO_ROSTER_KEY`) and approves nothing, so a store that holds only such devices beside
    the new one, as one that served the web mode before, makes a native pairing await the terminal alone."""
    return db.execute("SELECT 1 FROM devices WHERE state = 'active' AND roster_key != ? LIMIT 1",
                      (NO_ROSTER_KEY,)).fetchone() is not None


def _enrolled(db: sqlite3.Connection, point: bytes) -> bool:
    """Whether the key was ever enrolled, with any device, in either role."""
    return db.execute("SELECT 1 FROM enrolled_keys WHERE key_sha256 = ?", (sha256_hex(point),)).fetchone() is not None


def _activate(db: sqlite3.Connection, device_id: str, approved_by: str, now: float) -> None:
    db.execute("UPDATE devices SET state = 'active', awaiting = '[]', approved_by = ?, paired_at = ? "
               "WHERE device_id = ?", (approved_by, now, device_id))


def _announce(db: sqlite3.Connection, device_id: str, now: float) -> dict:
    """Append the `roster` event that carries the device as it now is (C2.1), and return the device."""
    device = device_json(db, _device_row(db, device_id))
    append_event(db, "roster", device_id, device, now)
    return device
