"""A browser's push subscription, as the store keeps it for its device (C7.5, C7.10; CC-89; the design of
2026-11-16, 10.2 and 10.3).

Three tables keep what a push device has for itself. `push_subscriptions` holds one row for each device whose browser
has subscribed: the push service's address for that browser, the browser's two keys, when it subscribed, when the
service last accepted a message for it, its `state` (`ok`, `failing` or `expired`) and its own outage. `push_queue`
holds the messages still owed to the device, and `push_cards` what stands under each tag on it. The rows of the last
two belong to the subscription they were made for: a subscription that is replaced or removed takes them with it, in
the transaction that changes it, since nothing is owed to, and nothing stands on, a browser that is no longer
subscribed as it was.

The endpoint is a bearer address: whoever holds it can send that browser a push. It is kept in
`push_subscriptions.endpoint` and it leaves this module only in a call to its own host. What this module says of it,
in an audit record, a log line and C7.10's `subscription`, is its host and its SHA-256, the lowercase hex of the
SHA-256 of the UTF-8 of the whole address, and nothing else; the browser's two keys are said nowhere. A log line is
given the hash declared as one (`logrule.Sha256`), so that it holds the hash itself, the text by which a record and a
response name the same subscription; the host it holds as the logging rule writes any word.

A subscription stands under the VAPID key that its browser subscribed under: a push service takes a message for it
only from that key. The public key that the store's subscriptions stand under is kept in `meta`, under KEY_KEY, and a
start under another key removes them all (`adopt_key`).
"""
import hashlib
import re
import sqlite3

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.logrule import Sha256, log_event
from agent_inbox.notify.pushcall import Endpoint
from agent_inbox.store import meta_get, meta_set, txn

# Why a subscription was removed, a `push-unsubscribe` record's `why`: its `device` asked; another took its place,
# `replaced`; its device was `revoked`; the VAPID `key` it was made under is the gateway's no more; or its push
# service said that it is gone, `expired`.
WHYS = ("device", "replaced", "revoked", "key", "expired")

# The key of `meta` that holds the VAPID public key which the subscriptions stand under, as `Vapid.public_b64` gives
# it: the 87 characters of base64url that a browser reads as `vapid_public_key` and subscribes under (C7.10).
KEY_KEY = "push_vapid_public"

# The host of an address that a row holds: what stands between the scheme's `//` and the first `/` or `:` after it.
# A row's address was in its form when it was taken (`pushcall.parse_endpoint`), so this reads it and judges nothing.
_HOST = re.compile(r"https?://(?P<host>[^/:]+)")


def _host_of(address: str) -> str:
    """The host of a stored `address`; the empty text for one that this module's pattern does not read, which no row
    that `subscribe` wrote holds."""
    found = _HOST.match(address)
    return "" if found is None else found["host"]


def _sha256_of(address: str) -> str:
    """The SHA-256 of a stored `address`: the lowercase hex of the SHA-256 of its UTF-8, whole."""
    return hashlib.sha256(address.encode("utf-8")).hexdigest()


def _record(db: sqlite3.Connection, op: str, now: float, request_sig: dict | None, **fields: str) -> None:
    """Append the audit record of `op`, `push-subscribe` or `push-unsubscribe`, with `fields`: the device's id, the
    host and the SHA-256 of the address, and a removal's `why`. It joins the caller's transaction."""
    append_audit(db, audit_body(op, now, request_sig=request_sig, **fields), now)


def _log(event: str, fields: dict[str, str]) -> None:
    """Write the log line of a record, `push.subscribed` or `push.unsubscribed`, with the record's own `fields` and no
    other. The hash is declared to the logging rule as a hash of this module's making, so the line holds it as the
    record does and not a hash of it; the host is held to that rule as any word is, so one that is no code, as the
    development fleet's 127.0.0.1, is written by its length and SHA-256."""
    log_event(event, **{**fields, "endpoint_sha256": Sha256(fields["endpoint_sha256"])})


def subscription(db: sqlite3.Connection, device_id: str) -> sqlite3.Row | None:
    """The device's row of `push_subscriptions`, whole, or None where its browser has not subscribed. The row holds
    the endpoint: a caller says of it only what `state_json` does."""
    return db.execute("SELECT * FROM push_subscriptions WHERE device_id = ?", (device_id,)).fetchone()


def subscribe(db: sqlite3.Connection, device_id: str, endpoint: Endpoint, p256dh: bytes, auth: bytes, now: float, *,
              request_sig: dict | None = None) -> bool:
    """Make the device's subscription, or replace it, and say whether anything changed. A call that names the
    endpoint and the two keys that the row holds, while the row's `state` is not `expired`, changes nothing, records
    nothing and is False: a page puts its subscription again at each open. Any other is one transaction: the
    device's rows of `push_queue` and `push_cards` are deleted, being the earlier subscription's; where a row stood, a
    `push-unsubscribe` record with the `why` `replaced` names that row's host and hash; the row is written new, with
    `created_at` `now`, `last_ok_at` null, `state` `ok` and no outage; and a `push-subscribe` record names the new
    one's. Each record is also a log line, `push.unsubscribed` or `push.subscribed`, with the record's own fields and
    no other. The caller has held `endpoint` to its form and its host to the list, and the keys to theirs."""
    held = subscription(db, device_id)
    if (held is not None and held["state"] != "expired" and held["endpoint"] == endpoint.url
            and bytes(held["p256dh"]) == p256dh and bytes(held["auth"]) == auth):
        return False
    was = None if held is None else {"device_id": device_id, "host": _host_of(held["endpoint"]),
                                     "endpoint_sha256": _sha256_of(held["endpoint"]), "why": "replaced"}
    new = {"device_id": device_id, "host": endpoint.host, "endpoint_sha256": endpoint.sha256}
    with txn(db):
        db.execute("DELETE FROM push_queue WHERE device_id = ?", (device_id,))
        db.execute("DELETE FROM push_cards WHERE device_id = ?", (device_id,))
        if was is not None:
            _record(db, "push-unsubscribe", now, request_sig, **was)
        db.execute("INSERT OR REPLACE INTO push_subscriptions (device_id, endpoint, p256dh, auth, created_at, "
                   "last_ok_at, state, outage_open, failed_at, ended_at) VALUES (?, ?, ?, ?, ?, NULL, 'ok', 0, NULL, "
                   "NULL)", (device_id, endpoint.url, p256dh, auth, now))
        _record(db, "push-subscribe", now, request_sig, **new)
    if was is not None:
        _log("push.unsubscribed", was)
    _log("push.subscribed", new)
    return True


def unsubscribe(db: sqlite3.Connection, device_id: str, why: str, now: float, *,
                request_sig: dict | None = None) -> bool:
    """Remove the device's subscription, and say whether it had one: its rows of `push_subscriptions`, `push_queue`
    and `push_cards` deleted in one transaction, with one `push-unsubscribe` record that names the host and the hash
    of the address it held and `why`, and the log line `push.unsubscribed` with the record's own fields and no
    other. False, with nothing written, where the device has no subscription. `why` is one of WHYS, and any other is
    a ValueError, whether there is a subscription or not."""
    if why not in WHYS:
        raise ValueError(f"why a subscription is removed is one of {', '.join(WHYS)}")
    held = subscription(db, device_id)
    if held is None:
        return False
    was = {"device_id": device_id, "host": _host_of(held["endpoint"]),
           "endpoint_sha256": _sha256_of(held["endpoint"]), "why": why}
    with txn(db):
        for table in ("push_subscriptions", "push_queue", "push_cards"):
            db.execute(f"DELETE FROM {table} WHERE device_id = ?", (device_id,))
        _record(db, "push-unsubscribe", now, request_sig, **was)
    _log("push.unsubscribed", was)
    return True


def adopt_key(db: sqlite3.Connection, public_b64: str, now: float) -> int:
    """Keep `public_b64`, the gateway's VAPID public key, as the key that the subscriptions stand under
    (`meta`, KEY_KEY), and return how many subscriptions that removed. Where `meta` holds another key, every
    subscription was made under a key that is the gateway's no more, and no push service would take a message for
    one: each is removed, whatever its `state`, as `unsubscribe` removes it with the `why` `key`, the oldest first,
    in the one transaction that writes the new key, so that the key is kept and they are gone together or not at
    all. Where `meta` holds no key, the key is written and nothing is removed, 0; where it holds this one, nothing
    is written, 0."""
    with txn(db):
        held = meta_get(db, KEY_KEY)
        if held == public_b64:
            return 0
        made_under_another = [] if held is None else [row["device_id"] for row in db.execute(
            "SELECT device_id FROM push_subscriptions ORDER BY created_at, device_id").fetchall()]
        for device_id in made_under_another:
            unsubscribe(db, device_id, "key", now)
        meta_set(db, KEY_KEY, public_b64)
    return len(made_under_another)


def state_json(db: sqlite3.Connection, device_id: str) -> dict | None:
    """C7.10's `subscription` for the device: `host` and `endpoint_sha256`, what may be said of its endpoint;
    `created_at` and `last_ok_at`, C0.3's timestamps, the second null until a push service has accepted a message
    for it; and `state`. None where the device has no subscription. Neither the endpoint nor a key is in it."""
    held = subscription(db, device_id)
    if held is None:
        return None
    return {"host": _host_of(held["endpoint"]), "endpoint_sha256": _sha256_of(held["endpoint"]),
            "created_at": ts(held["created_at"]),
            "last_ok_at": None if held["last_ok_at"] is None else ts(held["last_ok_at"]), "state": held["state"]}


def holders(db: sqlite3.Connection) -> list[str]:
    """The devices that hold a subscription whose `state` is not `expired`, the oldest subscription first, and by
    the device's id where two were made at one time."""
    rows = db.execute("SELECT device_id FROM push_subscriptions WHERE state != 'expired' "
                      "ORDER BY created_at, device_id")
    return [row["device_id"] for row in rows]
