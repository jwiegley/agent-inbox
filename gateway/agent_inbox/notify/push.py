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

The push sender (`PushSender`) is the carrier that these rows are kept for (10.3, "What each carrier keeps for
itself"). Each device that holds a subscription has a queue of its own, its rows of `push_queue`, which says what to
send and holds none of it: a payload is made at each attempt (`PushSender.payload`), its title and its body the
composer's, the words that Home Assistant's notification of the same item has, so that the unfit line and a Positron
item's `Positron item` are the composer's own; and no nonce is ever issued for it, a push having no button. A
payload is encrypted to its device and posted to that device's endpoint, one at a time in the order wanted, and each
that the push service accepts is written at once, in one transaction (`PushSender._accepted`).

A device has a summary of its own (10.3, item 2), under the summary's one tag. An item that joins the summary by the
policy's decision takes a row `summarized` on each device (`PushSender.join`), and a device's summary counts the
items that its own such rows name and that are still in the unread stream, whatever Home Assistant's counts. Its row
under the summary's tag says when the device last accepted one, by which its level and the hour of the mode
`health_only` are kept for that device alone; the summaries that the hour holds back are owed under OWED_KEY
(`PushSender.queue_owed`). A device's summary is never cleared, since a clear would be a push that shows nothing: one
whose items are all gone stands as it was until John clears it.

A device deals with an item's close itself (10.3, item 4; C7.9, "Withdrawal"), once, by its own row of `push_cards`
under the item's tag, whatever Home Assistant does with its own card: the row's `closed_at` is stamped, and where the
close says that an act of John's did not go through (`policy.failed`), a device whose own card stands there is sent the
line that says how the item closed, a `replacement` (`PushSender.withdraw`). Every other close is sent nothing (John's
J261 of 2026-12-21; CC-232): every push is a notification that the browser shows, and Apple's web push shows each one, a
passive line too, as a new banner; he wants none for an outcome that went well. No device is ever sent a clear either,
which would be a push that shows nothing. The device takes such a close's card away itself: each push names in its
`stale` the tags of that device's own cards that stand for items which closed with no line to say so, the newest closes
first (`PushSender.payload`), and the service worker closes those of them that it still shows (web/src/sw/push.ts);
a page of the app that runs closes the card of each item that it sees close so, by the same judgment
(web/src/core/notifyHere.ts; CC-232's second round). A device that only joined its summary, or that subscribed after
the card went, is sent nothing and is named nothing.

What a push service answers decides what becomes of a row (10.2, "Answers"; C7.10). 201 alone is an acceptance. A
404 or a 410 says that the subscription is gone: it reads `expired`, and its queue and its cards go with it
(`PushSender._ended`). Anything else, no answer at all among it, is an attempt not accepted: its row keeps its place
and is tried again after C7.9's waits, which are Home Assistant's sender's own constants, a 429's `Retry-After` kept
where it is longer, and nothing behind it in that device's queue goes meanwhile (`PushSender._refused`). A log line
of any of them names the device and, of the endpoint, its host at most; no line holds the address, the token or a
word of the payload, and an error is named by its class alone.

A device has an outage of its own (10.2, "Outage"; 10.3), kept in its row of `push_subscriptions`, by the rule that
Home Assistant's has (C7.9): it opens when the row whose turn it is has gone unaccepted through 120 s, the device's
queued first cards of blocking items then joining its summary, and it ends with the device's first acceptance or
with its queue left empty (`PushSender._watch`). A start opens none. The notice `push-down` is open while every
device that holds a subscription is in its outage (`PushSender.check_down`), which is when the push carrier's
health reads `down` (`PushSender.health`); both read the store alone, so that every instance agrees.
"""
import hashlib
import json
import re
import sqlite3
from collections.abc import Awaitable, Callable, Mapping
from typing import TYPE_CHECKING

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.health import Notices
from agent_inbox.lifecycle import FLAGGED_SQL, UNLISTED_SQL, inbox_badge
from agent_inbox.logrule import ServiceWord, Sha256, log_event
from agent_inbox.model import summary_tag
from agent_inbox.notify import policy, pushcall, webpush
from agent_inbox.notify.compose import compose_item, compose_replacement, compose_summary, encode
from agent_inbox.notify.pushcall import Answer, Endpoint
from agent_inbox.notify.sender import DAY_KEY, DOWN_AFTER_S, RETRY_S, RETRY_THEN_S, _utc_day
from agent_inbox.notify.webpush import Vapid
from agent_inbox.store import item_by_tag, meta_get, meta_set, notification, open_items, set_notified, txn
from agent_inbox.vocab import NOTIFICATION, REPLACEMENTS, GatewayError

if TYPE_CHECKING:  # the context names the notifier, so its module is imported only for the annotations
    from agent_inbox.context import Context

# Why a subscription was removed, a `push-unsubscribe` record's `why`: its `device` asked; another took its place,
# `replaced`; its device was `revoked`; the VAPID `key` it was made under is the gateway's no more; or its push
# service said that it is gone, `expired`.
WHYS = ("device", "replaced", "revoked", "key", "expired")

# The key of `meta` that holds the VAPID public key which the subscriptions stand under, as `Vapid.public_b64` gives
# it: the 87 characters of base64url that a browser reads as `vapid_public_key` and subscribes under (C7.10).
KEY_KEY = "push_vapid_public"

# The most that a payload is, in bytes as it is posted (`compose.encode`): the bound that the webhook's body has
# (C7.2; `compose.POST_MAX`), under which one `aes128gcm` record holds it with room to spare (`webpush.PLAINTEXT_MOST`).
PAYLOAD_MAX = 3000
# The key of `meta` that holds the number of the policy's latest decision that reached a push device
# (`next_decision`); absent until there is one.
DECISION_KEY = "notify_decision"
# The most tags that a payload's `stale` names (J261; C7.10): the device's newest closes whose cards stand, of which
# those that failed are not named, their lines standing (`PushSender._stale`). A tag is 18 bytes of the payload and
# 19 after the first, so the 64 take at most 1,215 of its 3,000, and fewer where its body leaves less room.
STALE_MOST = 64
# The key of `meta` that holds the summaries owed to devices (C7.8), a JSON object `{"<device>": <the moment of the
# first join for which no summary was queued>}`: a device is of it from a join that the mode `health_only` queued no
# summary for until a summary is queued for it or its 3,600 s end (`PushSender.queue_owed`). Absent while none is owed.
OWED_KEY = "push_summary_owed"

_WHATS = ("item", "replacement", "summary", "test")  # C7.5: what a row of a device's queue is to send; never a clear
_CARD_STANDS = ("sent", "replaced")  # a `push_cards` row's `result` while a card of the device's own stands under it
# The `line` of the one replacement a push device is queued: the line of an item's close that failed (C11.5; J261),
# which takes nothing, `policy.failed_line` reading it at each attempt (`PushSender._line`): the item's reason, or the
# receipt of his answer that the close left unsent.
_WITHDRAWN = {"code": "withdrawn", "args": {}}
_NO_NONCE = "0" * 22  # what stands where Home Assistant's body has a nonce: a push has no button, and so none
_DOWN = "push-down"  # C11.8: the check whose episode is every push device in its outage at once (C7.10)
# What came of an attempt that an error of its own ended, in the making of its message or in the call: no answer,
# with the cause `error`, as Home Assistant's sender says of its own (C7.9).
_ERROR = Answer(None, "error")

# The one call of the sender, `pushcall.send` or what stands in for it: an endpoint, the encrypted message and its
# headers, to what came of the call.
Post = Callable[[Endpoint, bytes, Mapping[str, str]], Awaitable[Answer]]

# The host of an address that a row holds: what stands between the scheme's `//` and the first `/` or `:` after it.
# A row's address was in its form when it was taken (`pushcall.parse_endpoint`), so this reads it and judges nothing.
_HOST = re.compile(r"https?://(?P<host>[^/:]+)")


def _host_of(address: str) -> str:
    """The host of a stored `address`; the empty text for one that this module's pattern does not read, which no row
    that `subscribe` wrote holds."""
    found = _HOST.match(address)
    return "" if found is None else found["host"]


def _host_in_form(address: str, env: str) -> str:
    """The host that may be said of a stored `address` which the gateway may not call (`pushcall.usable`): its host
    where the address is in its form, the host alone then being off the list; and the empty text where it is out of
    form, no part of such an address being known to be a host and not, as a user before one is, a secret of it."""
    try:
        return pushcall.parse_endpoint(address, env).host
    except GatewayError:
        return ""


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
    """Make the device's subscription, or replace it, and say whether anything changed, all of it in one
    transaction, which holds the store's write lock from its first read (`store.txn`).

    A subscription is an active device's and no other's (S3 of the whole-branch review; the design of 2026-11-16,
    10.2 and 6.3). The device's state is read first, in that transaction and not as the request's authentication
    found it, since a revocation at the terminal, on a connection of its own, may have committed since: a device
    that the roster does not hold is `unknown_key`, one that is pending `device_pending` and one that is revoked
    `device_revoked`, each the refusal that its request would have met (`api.app`), with nothing written, recorded
    or logged.

    Then a call that names the endpoint and the two keys that the row holds, while the row's `state` is not
    `expired`, changes nothing, records nothing and is False: a page puts its subscription again at each open. Any
    other: the device's rows of `push_queue` and `push_cards` are deleted, being the earlier subscription's; where a
    row stood, a `push-unsubscribe` record with the `why` `replaced` names that row's host and hash; the row is
    written new, with `created_at` `now`, `last_ok_at` null, `state` `ok` and no outage; and a `push-subscribe`
    record names the new one's. Each record is also a log line, `push.unsubscribed` or `push.subscribed`, with the
    record's own fields and no other, written once the transaction has ended. The caller has held `endpoint` to its
    form and its host to the list, and the keys to theirs."""
    new = {"device_id": device_id, "host": endpoint.host, "endpoint_sha256": endpoint.sha256}
    with txn(db):
        # read here and not through `pairing`, which imports this module inside its own functions
        device = db.execute("SELECT state, awaiting FROM devices WHERE device_id = ?", (device_id,)).fetchone()
        if device is None:
            raise GatewayError("unknown_key")
        if device["state"] == "pending":
            raise GatewayError("device_pending", awaiting=json.loads(device["awaiting"]))
        if device["state"] != "active":
            raise GatewayError("device_revoked")
        held = subscription(db, device_id)
        if (held is not None and held["state"] != "expired" and held["endpoint"] == endpoint.url
                and bytes(held["p256dh"]) == p256dh and bytes(held["auth"]) == auth):
            return False
        was = None if held is None else {"device_id": device_id, "host": _host_of(held["endpoint"]),
                                         "endpoint_sha256": _sha256_of(held["endpoint"]), "why": "replaced"}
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
                request_sig: dict | None = None, removed: list[dict[str, str]] | None = None) -> bool:
    """Remove the device's subscription, and say whether it had one: its rows of `push_subscriptions`, `push_queue`
    and `push_cards` deleted in one transaction, with one `push-unsubscribe` record that names the host and the hash
    of the address it held and `why`. False, with nothing written, where the device has no subscription. `why` is
    one of WHYS, and any other is a ValueError, whether there is a subscription or not.

    The log line `push.unsubscribed`, with the record's own fields and no other, is the record's twin, and is
    written only for a removal that is committed (the coordinator's ruling on Task 14's parked finding). Called
    alone, this call's transaction is the whole of it, and the line is written once it has ended. A caller that
    removes inside a transaction of its own, which this one then only joins (`store.txn`), gives `removed`, a
    list: the line's fields are appended to it and no line is written here, and the caller writes them once its
    own transaction has committed (`log_removed`), so that a removal which a later step of that transaction rolls
    back leaves no line, as it leaves no record."""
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
    if removed is None:
        _log("push.unsubscribed", was)
    else:
        removed.append(was)
    return True


def log_removed(removed: list[dict[str, str]]) -> None:
    """Write the line `push.unsubscribed` of each removal that `removed` holds, in their order: what a caller that
    removed inside a transaction of its own (`unsubscribe`'s `removed`) does once that transaction has committed."""
    for was in removed:
        _log("push.unsubscribed", was)


def adopt_key(db: sqlite3.Connection, public_b64: str, now: float) -> int:
    """Keep `public_b64`, the gateway's VAPID public key, as the key that the subscriptions stand under
    (`meta`, KEY_KEY), and return how many subscriptions that removed. Where `meta` holds another key, every
    subscription was made under a key that is the gateway's no more, and no push service would take a message for
    one: each is removed, whatever its `state`, as `unsubscribe` removes it with the `why` `key`, the oldest first,
    in the one transaction that writes the new key, so that the key is kept and they are gone together or not at
    all; their log lines are written once that transaction has committed, and none where it did not
    (`log_removed`). Where `meta` holds no key, the key is written and nothing is removed, 0; where it holds this
    one, nothing is written, 0."""
    removed: list[dict[str, str]] = []
    with txn(db):
        held = meta_get(db, KEY_KEY)
        if held == public_b64:
            return 0
        made_under_another = [] if held is None else [row["device_id"] for row in db.execute(
            "SELECT device_id FROM push_subscriptions ORDER BY created_at, device_id").fetchall()]
        for device_id in made_under_another:
            unsubscribe(db, device_id, "key", now, removed=removed)
        meta_set(db, KEY_KEY, public_b64)
    log_removed(removed)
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


# The devices that are sent to: those whose subscription has not expired and whose roster state is `active`
# (`holders`). A fragment of SQL that follows `FROM push_subscriptions`.
_HELD_BY_ACTIVE = ("JOIN devices ON devices.device_id = push_subscriptions.device_id "
                   "WHERE push_subscriptions.state != 'expired' AND devices.state = 'active'")


def holders(db: sqlite3.Connection) -> list[str]:
    """The push devices: the active devices of the roster that hold a subscription whose `state` is not `expired`,
    the oldest subscription first, and by the device's id where two were made at one time. A row that stands for a
    device which is not active, however it came to (S3 of the whole-branch review), is no holder's: nothing is
    posted to it, health does not count it, and `push-down` does not wait on it (`PushSender._down_since`), since
    no one can use a revoked device (the design of 2026-11-16, 6.3). That is all that is said of it: a card, a
    re-page and a join queue it nothing, the dispatcher asking for the holders, but the close that failed of an item
    whose card stands on it still queues it a line (`PushSender.withdraw`), which the pump never takes up."""
    rows = db.execute(f"SELECT push_subscriptions.device_id FROM push_subscriptions {_HELD_BY_ACTIVE} "
                      "ORDER BY push_subscriptions.created_at, push_subscriptions.device_id")
    return [row["device_id"] for row in rows]


def next_decision(db: sqlite3.Connection) -> int:
    """The number of the policy's next decision, in the caller's transaction: one more than the last, which `meta`
    keeps under DECISION_KEY, and 1 at first. The rows of `push_queue` that one decision makes share it, so that the
    decision is counted toward the day once, at the first of them that is accepted (C7.8)."""
    with txn(db):
        number = int(meta_get(db, DECISION_KEY) or 0) + 1
        meta_set(db, DECISION_KEY, str(number))
    return number


def _no_nonce(*button: object) -> str:
    """The composer's `issue` and its `later` for a push: a placeholder of a nonce's length, whatever the button, and
    nothing stored, so that no nonce is ever issued for a body that only lends a payload its title and its words."""
    return _NO_NONCE


def _count_one(db: sqlite3.Connection, now: float) -> None:
    """In the caller's transaction: the day's count (C7.8) grows by one for the UTC day of `now`, in the key and the
    form in which Home Assistant's sender keeps it (`sender.DAY_KEY`), so that the mode reads one count whichever
    carrier counted."""
    day, kept = _utc_day(now), meta_get(db, DAY_KEY)
    held = {} if kept is None else json.loads(kept)
    meta_set(db, DAY_KEY, json.dumps({"day": day, "n": (held["n"] if held.get("day") == day else 0) + 1}))


class PushSender:
    """The push carrier of one notifier: a queue for each device that holds a subscription, and the one place that
    posts them. `vapid` is the gateway's VAPID key, which signs each call's token; `post` the one call, which gives
    the encrypted message to an endpoint and returns what came of it, `pushcall.send` unless another is given. It
    is a plain attribute, which a caller may replace."""

    def __init__(self, ctx: Context, vapid: Vapid, post: Post | None = None) -> None:
        self.ctx = ctx
        self.vapid = vapid
        self.post = pushcall.send if post is None else post

    def devices(self) -> list[str]:
        """The push devices: the active devices that hold a subscription which has not expired, the oldest
        subscription first (`holders`)."""
        return holders(self.ctx.db)

    def on(self) -> bool:
        """Whether the push carrier is on: whether any active device holds a subscription that has not expired
        (`devices`)."""
        return bool(self.devices())

    # The queues (C7.5's `push_queue`).

    def enqueue(self, device_id: str, tag: str, what: str, now: float, *, level: str | None = None,
                line: dict | None = None, decision: int = 0, counts: bool = False) -> None:
        """Queue one message for the device under `tag`, wanted at `now`, in the caller's transaction: `what` is
        `item`, with the `level` of its place, `replacement`, with `line` the code of its line and what that line
        takes, `summary` or `test`; anything else, a `clear` among them, is a ValueError, since a clear would be a
        push that shows nothing. `decision` is the number of the decision that wants it (`next_decision`), and
        `counts` whether its acceptance is to count toward the day.

        A device's queue keeps one card a tag, as Home Assistant's does (`Sender.enqueue`): an `item` row takes the
        place of a queued `item` row of its tag and device, which keeps its place in the order, its run of failures
        and the decision that made it, and takes the new level; and a `replacement` removes one, unposted, since
        the line is all that is wanted of the tag now. And it keeps one line a tag: a `replacement` leaves a queued
        `replacement` of its tag and device as it is, with its place, its attempts and its decision, since every
        line that a device is sent says the one thing, how its item closed, read at the attempt (`_line`; M10 of
        the whole-branch review). At most one `summary` row and one `test` row stand for a device: a second leaves
        the first as it is. Nothing is queued for a device that holds no subscription, or whose subscription has
        expired."""
        if what not in _WHATS:
            raise ValueError(f"a row of a push queue is an item, a replacement, a summary or a test, not {what!r}")
        db = self.ctx.db
        line_text = None if line is None else json.dumps(line, separators=(",", ":"))
        with txn(db):
            held = subscription(db, device_id)
            if held is None or held["state"] == "expired":
                return
            if what == "replacement":
                db.execute("DELETE FROM push_queue WHERE device_id = ? AND tag = ? AND what = 'item'",
                           (device_id, tag))
                if db.execute("SELECT 1 FROM push_queue WHERE device_id = ? AND tag = ? AND what = 'replacement'",
                              (device_id, tag)).fetchone() is not None:
                    return
            elif what == "item":
                if db.execute("UPDATE push_queue SET level = ?, line = ? WHERE device_id = ? AND tag = ? AND "
                              "what = 'item'", (level, line_text, device_id, tag)).rowcount:
                    return
            elif db.execute("SELECT 1 FROM push_queue WHERE device_id = ? AND what = ?",
                            (device_id, what)).fetchone() is not None:
                return
            db.execute("INSERT INTO push_queue (device_id, tag, what, level, line, wanted_at, attempts, next_at, "
                       "decision, counts) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
                       (device_id, tag, what, level, line_text, now, now, decision, int(counts)))

    def queued(self, device_id: str | None = None, what: str | None = None) -> list[sqlite3.Row]:
        """The queues' rows, those of the device and those that are `what` where either is given, oldest first."""
        return self.ctx.db.execute(
            "SELECT * FROM push_queue WHERE (:device IS NULL OR device_id = :device) AND (:what IS NULL OR "
            "what = :what) ORDER BY id", {"device": device_id, "what": what}).fetchall()

    def turned_on(self, now: float) -> None:
        """The notifier turns on at `now` (`policy.turn_on`; C7.8), in that turning on's transaction, after Home
        Assistant's queue is dropped: every row of every device's queue is deleted, unsent, so that nothing wanted
        before the turning on is sent after it, and the summaries that the devices were owed are forgotten
        (OWED_KEY). The devices' rows of `push_cards` stay: a card that stands on a device is withdrawn when its
        item closes (`withdraw`).

        And no close is lost with the queue (the coordinator's ruling on Task 22's parked finding): a `replacement`
        that is dropped here is a withdrawal that was never made, so the `closed_at` of its device's row under its
        tag is set null first, and the first withdrawal after the turning on, that step's own, takes the close
        again and queues the line anew where the close still failed, as the drop of Home Assistant's queue gives a
        close back (`policy.drop_unposted`). A row whose line was accepted keeps its stamp. No record is written, as
        none is for a message that was sent."""
        db = self.ctx.db
        with txn(db):
            db.execute("UPDATE push_cards SET closed_at = NULL WHERE closed_at IS NOT NULL AND EXISTS (SELECT 1 "
                       "FROM push_queue WHERE push_queue.device_id = push_cards.device_id "
                       "AND push_queue.tag = push_cards.tag AND push_queue.what = 'replacement')")
            db.execute("DELETE FROM push_queue")
            db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))

    # What the policy's decisions ask of a device (C7.8, "The carriers").

    def carded(self, device_id: str, tag: str) -> bool:
        """Whether a card of the device's own stands under `tag`: its row of `push_cards` there reads `sent` or
        `replaced`. A device that only joined its summary, whose row reads `summarized`, and one that has no row,
        having subscribed after the card went, has none: a re-page follows a device's own card and no other's."""
        stands = self._stands(device_id, tag)
        return stands is not None and stands["result"] in _CARD_STANDS

    def join(self, device_id: str, item: dict, now: float, *, decision: int, counts: bool) -> None:
        """`item` joins the device's summary at `now` (C7.8; 10.3, item 2), in the caller's transaction. A device
        whose own card stands under the item's tag (`carded`) is left exactly as it is, nothing written and nothing
        queued: its row keeps its card, by which the card is withdrawn when the item closes (`withdraw`), and the
        item joins no summary of that device's (M7 of the whole-branch review), as an item whose card is on the
        phone cannot join Home Assistant's at an outage's opening (`policy.join_queued`). For any other, the device's
        row of `push_cards` under the item's tag is written `summarized`: `item_id` the item's, no level, `first_at`
        the moment it joined, `last_at` null, `count` 0 and `closed_at` null, whatever the row held. And the device's
        summary is queued, a `summary` row under the summary's tag (`model.summary_tag`) with `decision` and
        `counts` as `enqueue` takes them, so that it is sent for this join; but in the mode `health_only`
        (`Dispatcher.mode`, the day's) while the device accepted a summary under 3,600 s ago nothing is queued, and
        one is owed from the first such join (OWED_KEY, `queue_owed`). A summary queued is the one that was owed:
        the device is owed none from then. Nothing is written for a device that holds no subscription, or whose
        subscription has expired."""
        db = self.ctx.db
        with txn(db):
            held = subscription(db, device_id)
            if held is None or held["state"] == "expired" or self.carded(device_id, item["tag"]):
                return
            db.execute("INSERT OR REPLACE INTO push_cards (device_id, tag, item_id, level, first_at, last_at, count, "
                       "result, closed_at) VALUES (?, ?, ?, NULL, ?, NULL, 0, 'summarized', NULL)",
                       (device_id, item["tag"], item["id"], now))
            owed, age = self._owed(), self._summary_age(device_id, now)
            if (self.ctx.notifier.sender.mode(now) == "health_only" and age is not None
                    and age < policy.HEALTH_ONLY_GAP_S):
                if device_id not in owed:
                    self._keep_owed({**owed, device_id: now})
            else:
                self.enqueue(device_id, summary_tag(self.ctx.tag_key), "summary", now, decision=decision,
                             counts=counts)
                if device_id in owed:
                    self._keep_owed({device: since for device, since in owed.items() if device != device_id})

    def queue_owed(self, now: float) -> None:
        """Each step, after what falls due: each device that is owed a summary (`join`) and whose 3,600 s since it
        last accepted one have ended at `now` is owed none any longer, and its summary is queued if an item that
        joined it meanwhile is still in the unread stream (C7.8), as Home Assistant's is
        (`policy.queue_owed_summary`). A device that has no row under the summary's tag any more, its subscription
        having been replaced or removed with its cards, is owed none either, and has no such item. What one step
        queues so shares one decision number (`next_decision`), taken only where a device is queued for, and its
        first acceptance counts toward the day only while Home Assistant is not on, as a close's does (`withdraw`):
        with push alone the joins that the summary stands for were counted nowhere, and Home Assistant's own owed
        summary counts as the body it is (M11 of the whole-branch review). Nothing is written while none is owed or
        no device's time has come."""
        owed = self._owed()
        ended = [device_id for device_id in owed
                 if (age := self._summary_age(device_id, now)) is None or age >= policy.HEALTH_ONLY_GAP_S]
        if not ended:
            return
        with txn(self.ctx.db):
            due = [device_id for device_id in ended
                   if any(row["joined_at"] >= owed[device_id] for row in self._joined(device_id))]
            decision, counted = next_decision(self.ctx.db) if due else 0, not self.ctx.notifier.ha_on()
            for device_id in due:
                self.enqueue(device_id, summary_tag(self.ctx.tag_key), "summary", now, decision=decision,
                             counts=counted)
            self._keep_owed({device: since for device, since in owed.items() if device not in ended})

    def _owed(self) -> dict[str, float]:
        """`meta.push_summary_owed` (OWED_KEY): each device that is owed a summary, with the moment of the first
        join for which none was queued; none while the key is absent."""
        kept = meta_get(self.ctx.db, OWED_KEY)
        return {} if kept is None else json.loads(kept)

    def _keep_owed(self, owed: dict[str, float]) -> None:
        """In the caller's transaction: `owed` is what `meta.push_summary_owed` holds, the devices in the order of
        their ids, and the key is absent while it names none."""
        if owed:
            meta_set(self.ctx.db, OWED_KEY, json.dumps(owed, sort_keys=True))
        else:
            self.ctx.db.execute("DELETE FROM meta WHERE key = ?", (OWED_KEY,))

    def _joined(self, device_id: str) -> list[sqlite3.Row]:
        """The items that joined the device's summary and are still in the unread stream, those that its own
        `summarized` rows name, each as its `host`, whether it is Positron's (`positron`) and the moment it joined
        (`joined_at`): for the device what `policy.summarized` is for Home Assistant, and like it without what a
        conductor or a steward asks or says."""
        return self.ctx.db.execute(
            "SELECT items.host, items.positron, push_cards.first_at AS joined_at FROM push_cards "
            "JOIN items ON items.id = push_cards.item_id WHERE push_cards.device_id = ? "
            f"AND push_cards.result = 'summarized' AND items.stream IS NOT NULL AND NOT {UNLISTED_SQL}",
            (device_id,)).fetchall()

    def _summary_age(self, device_id: str, now: float) -> float | None:
        """How long ago, at `now`, the device accepted its latest summary, by its row of `push_cards` under the
        summary's tag; None while it never has."""
        stands = self._stands(device_id, summary_tag(self.ctx.tag_key))
        return None if stands is None or stands["last_at"] is None else now - stands["last_at"]

    # A close (C7.9, "Withdrawal").

    def withdraw(self, now: float) -> None:
        """Each step, after Home Assistant's withdrawal (`policy.withdraw`): each device deals with a close itself,
        by its own rows of `push_cards` (10.3, item 4).

        First, each row that holds a `closed_at` while its item is back in the unread stream has it set null, so
        that the item's next close is dealt with as its first was, as `policy.note_returns` does for Home
        Assistant. Then each row that names an item which has closed (`policy.closed`) and has no `closed_at` is
        dealt with once, in one transaction for the item: its `closed_at` is `now`; and where the close says that an
        act of John's did not go through (`policy.failed`) and the row's `result` is `sent` or `replaced`, a card of
        the device's own standing under the tag, a `replacement` is queued for that device whose line is
        `withdrawn`, the line that says how the item closed, read at each attempt (`_line`), which removes a card
        still queued for the tag (`enqueue`). Every other close is stamped and sent nothing (John's J261 of
        2026-12-21): an answer from any device or at the terminal, an item resolved elsewhere, a chat that asks
        nothing (C1.8's rule 11), and every close that is no failure. Its card stands until the device takes it away
        at its next push, which names the tag in its `stale` (`payload`). A row that reads `summarized` is stamped
        and sent nothing; and a device that has no row, having subscribed after the card went, is not looked at: a
        line goes only where that device was sent the card. No clear is ever queued, since a clear would be a push
        that shows nothing: a line stands on the device until John clears it.

        What one close queues for the devices shares one decision number (`next_decision`), taken only where a
        device's own card stands, and its first acceptance counts toward the day only while Home Assistant is not
        on (`Notifier.ha_on`), whose own count the day's otherwise is (C7.8). A device that still has the line of an
        earlier close of the item queued, unaccepted, keeps that row and takes no second (`enqueue`). Items are
        taken in the order of their last change. The summary's own row names no item and is never stamped. Nothing
        is written while no row is back and no close waits."""
        db = self.ctx.db
        back = ("closed_at IS NOT NULL AND item_id IN (SELECT id FROM items WHERE stream IS NOT NULL "
                f"AND NOT {FLAGGED_SQL})")  # a flagged session's item reads as gone (`policy.closed`; CC-248)
        if db.execute(f"SELECT 1 FROM push_cards WHERE {back}").fetchone() is not None:
            with txn(db):
                db.execute(f"UPDATE push_cards SET closed_at = NULL WHERE {back}")
        rows = db.execute("SELECT push_cards.device_id, push_cards.tag, push_cards.result, items.data "
                          "FROM push_cards JOIN items ON items.id = push_cards.item_id "
                          f"WHERE (items.stream IS NULL OR {FLAGGED_SQL}) AND push_cards.closed_at IS NULL "
                          "ORDER BY items.seq, push_cards.device_id").fetchall()
        ended: dict[str, list[sqlite3.Row]] = {}
        said = set()
        for row in rows:
            item = json.loads(row["data"])
            if policy.closed(item):
                ended.setdefault(item["id"], []).append(row)
                if policy.failed(item):
                    said.add(item["id"])
        for item_id, its in ended.items():
            shown = [row for row in its if row["result"] in _CARD_STANDS and item_id in said]
            with txn(db):
                db.execute("UPDATE push_cards SET closed_at = ? WHERE item_id = ? AND closed_at IS NULL",
                           (now, item_id))
                if shown:
                    decision, counted = next_decision(db), not self.ctx.notifier.ha_on()
                    for row in shown:
                        self.enqueue(row["device_id"], row["tag"], "replacement", now, line=_WITHDRAWN,
                                     decision=decision, counts=counted)

    # The payload (C7.10).

    def payload(self, row: sqlite3.Row, now: float) -> dict | None:
        """The payload of `row`, a row of a device's queue, for one attempt at `now`, or None for a row that is no
        longer wanted, which the pump then drops unposted. Its ten keys, in this order: `v`, 1; `kind`, what the
        row is; `tag`, the row's; `title` and `body`, the composer's (`_said`); `level`; `path`, the page that a
        tap opens, `/item/<tag>` or `/stream`; `badge`, the number that a paired page's title carries, as the store
        has it at the attempt (`_badge`); `at`, the attempt's time; and `stale`, the tags of the device's own cards
        that stand for items which closed with no line to say so, the newest close first (`_stale`), which the
        service worker takes away (John's J261 of 2026-12-21; CC-232), a list that may be empty. It holds no button,
        no nonce, no item id and no link but `path`.

        A payload of more than PAYLOAD_MAX bytes as it is posted (`compose.encode`) keeps its title and takes the
        line that says so for its body: a replacement `Not sent`, any other the composer's unfit line. The
        composer holds a title and a body to the webhook's own 3,000 bytes, in a body that holds more beside them
        than a payload does, so none passes while the two bounds agree; the rule is here so that no row can hold
        its queue for good. That is judged with `stale` empty, and `stale` then takes as many of its tags as the
        room left holds, so that what is taken away never takes the place of what is shown."""
        said = self._said(row, now)
        if said is None:
            return None
        title, body, level, path = said
        made = {"v": 1, "kind": row["what"], "tag": row["tag"], "title": title, "body": body, "level": level,
                "path": path, "badge": self._badge(), "at": ts(now), "stale": []}
        if len(encode(made)) > PAYLOAD_MAX:
            made["body"] = REPLACEMENTS["not_sent"] if row["what"] == "replacement" else NOTIFICATION["unfit"][0]
        for tag in self._stale(row["device_id"], row["tag"]):
            made["stale"].append(tag)
            if len(encode(made)) > PAYLOAD_MAX:
                made["stale"].pop()
                break
        return made

    def _stale(self, device_id: str, tag: str) -> list[str]:
        """The tags that the device's payload under `tag` names in its `stale` (J261; C7.10), the newest close first:
        of the device's STALE_MOST newest closes whose cards stand, its rows of `push_cards` stamped with a
        `closed_at` (`withdraw`) that read `sent` or `replaced`, those whose items are closed (`policy.closed`) and did
        not fail (`policy.failed`). A close that failed is not named, since its line stands on the device for John to
        read; nor is an item out of the stream that is no close, as one whose answer is on its way, stamped before it
        came back and went out again between two steps; a row whose item came back into the stream has had its stamp
        taken off; and `tag` is never named, so that a push never names the card that it shows itself. Of those
        closes' items only what the two judgments read is read, their state, run, reason and answer's receipt and
        `by`, and the store's flag of the session (CC-248), whatever the 30 days of closed items hold."""
        rows = self.ctx.db.execute(
            "SELECT newest.tag, items.stream, items.state, json_extract(items.data, '$.reason') AS reason, "
            "json_extract(items.data, '$.answer.receipt') AS receipt, json_extract(items.data, '$.answer.by') AS by, "
            "json_extract(items.data, '$.asker.flagged') AS flagged "
            "FROM (SELECT tag, item_id, closed_at FROM push_cards WHERE device_id = ? AND tag != ? "
            "AND closed_at IS NOT NULL AND result IN (?, ?) ORDER BY closed_at DESC, tag LIMIT ?) AS newest "
            "JOIN items ON items.id = newest.item_id ORDER BY newest.closed_at DESC, newest.tag",
            (device_id, tag, *_CARD_STANDS, STALE_MOST)).fetchall()
        closes = [(row["tag"], {"stream": row["stream"], "state": row["state"],
                                "asker": {"flagged": bool(row["flagged"])},
                                "reason": None if row["reason"] is None else json.loads(row["reason"]),
                                "answer": None if row["receipt"] is None else {"receipt": json.loads(row["receipt"]),
                                                                               "by": row["by"]}})
                  for row in rows]
        return [stale for stale, close in closes if policy.closed(close) and not policy.failed(close)]

    def _said(self, row: sqlite3.Row, now: float) -> tuple[str, str, str | None, str] | None:
        """What `row`'s payload says at `now`, its title, its body, its level and its path, or None for a row that
        is no longer wanted. An `item` row's is its item's card (`_card`) and a `replacement` row's the line of its
        item's close (`_line`). A `test` row's is the title `Agent inbox` over the line that says notifications are
        on for the browser, `active`, and its tap opens the stream. A `summary` row's is the device's own summary
        as it stands at `now` (`_summary`)."""
        if row["what"] == "item":
            return self._card(row)
        if row["what"] == "replacement":
            return self._line(row)
        if row["what"] == "test":
            return NOTIFICATION["summary_title"][0], NOTIFICATION["push_test"][0], "active", "/stream"
        return self._summary(row, now)

    def _card(self, row: sqlite3.Row) -> tuple[str, str, str | None, str] | None:
        """What the `item` row `row` says: the title and the body that the composer makes of its item for Home
        Assistant at the row's level (`compose.compose_item`), the item read from the store by its tag as it now
        stands, with the links of the configuration's `origin`, so that the measure which gives an item the unfit
        line is the one Home Assistant's body is held to; and the item's page as its path. A Positron item's is an
        empty title and `Positron item` (C1.6), and so is the notice of an unreachable host whose name is withheld
        (`policy.withholds_host`), as in `Notifier._compose`. None for an item that is gone or has left the unread
        stream, or that a conductor or a steward asks or says (`policy.card_item`). No nonce is issued: the composer
        is given a placeholder for each (`_no_nonce`)."""
        ctx = self.ctx
        item = policy.card_item(ctx.db, row["tag"])
        if item is None:
            return None
        if policy.withholds_host(ctx, item):  # a Positron host's notice goes as a Positron item does
            item = {**item, "positron": True}
        made = compose_item(item, level=row["level"], key=ctx.tag_key, tz=ctx.cfg.tz, issue=_no_nonce,
                            later=_no_nonce, origin=ctx.cfg.origin)
        return made["title"], made["body"], row["level"], "/item/" + row["tag"]

    def _line(self, row: sqlite3.Row) -> tuple[str, str, str | None, str] | None:
        """What the `replacement` row `row` says: the composer's replacement for the item of its tag
        (`compose.compose_replacement`), read from the store as it now stands, in the stream or out of it, with
        the line of the way its close failed (`policy.failed_line`: its reason's, or the receipt of his answer that
        the close left unsent): the item's title, empty for a Positron item, whose line is the reason's Positron form;
        `passive`; and the item's page as its path. That
        is the one line a push device is ever sent, whatever the row's `line` names. None where the store no
        longer holds the item; where no body was ever accepted under the device's row of the tag, so that there is
        nothing for the line to take the place of; and where the item's close did not fail, or it is closed no more
        (`policy.failed`): one that came back into the stream while its withdrawal waited, and one that, back and
        closed again meanwhile, closed in a way that is no failure, which no notification says (J261)."""
        ctx, tag = self.ctx, row["tag"]
        item, stands = item_by_tag(ctx.db, tag), self._stands(row["device_id"], tag)
        if item is None or stands is None or not stands["count"] or not policy.failed(item):
            return None
        text = policy.failed_line(item, ctx.cfg.tz, origin=ctx.cfg.origin)
        made = compose_replacement(item, text, key=ctx.tag_key, origin=ctx.cfg.origin)
        return made["title"], made["body"], made["level"], "/item/" + tag

    def _summary(self, row: sqlite3.Row, now: float) -> tuple[str, str, str | None, str] | None:
        """What the `summary` row `row` says at `now`: the composer's summary (`compose.compose_summary`) of the
        device's own count, the items that its own `summarized` rows name and that are still in the unread stream
        (`_joined`), with the title `Agent inbox`; the host named only when all of them are on one host and none
        of them is Positron's, whose own card withholds it (C1.6), as in `policy.summary`; `passive` while the
        device accepted its own summary under 180 s ago and `active` otherwise; and the stream as its path. None
        when it counts none, so that there is nothing to say."""
        ctx = self.ctx
        joined = self._joined(row["device_id"])
        if not joined:
            return None
        hosts = {item["host"] for item in joined}
        host = next(iter(hosts)) if len(hosts) == 1 and not any(item["positron"] for item in joined) else None
        age = self._summary_age(row["device_id"], now)
        quiet = age is not None and age < policy.SUMMARY_GAP_S
        made = compose_summary(ctx.tag_key, n=len(joined), host=host, level="passive" if quiet else "active",
                               origin=ctx.cfg.origin)
        return made["title"], made["body"], made["level"], "/stream"

    def _badge(self) -> int:
        """J242's count as the store has it now: the number that a paired page's title and its tab's icon carry, the
        rows that the Inbox lists with those gathered under an unreachable host's row (`lifecycle.inbox_badge`, which
        says what of a page it cannot know). The service worker sets the app badge to it (web/src/sw/push.ts), the
        Dock's or a home screen's, while no page runs, and a page that runs sets that badge to its title's own number
        (web/src/ui/App.tsx), so that both say what the title says (John's J250 of 2026-12-20: "it wasn't showing me
        a badge"; CC-224). Until CC-224 it was C2.6's `badge`, the blocking and time-sensitive rows on reachable hosts
        alone, which left out every chat and nearly every notice."""
        return inbox_badge(open_items(self.ctx.db))

    # Sending.

    async def pump(self, now: float) -> int:
        """Send what is due at `now`, and return how many messages the push services accepted: each device's queue
        in turn, the oldest subscription's first, and within a device one row at a time, the oldest while its
        `next_at` has come (`_turn`). A row that is no longer wanted is dropped unposted and the next tried; an
        accepted message is written and the next tried; anything else ends that device's round, since a device's
        messages go in order, and the next device's round follows, one device's failure being none of another's.
        Whatever a device's round did, an attempt due or not, its outage is then looked at (`_watch`).

        A device's round also ends, after an acceptance, once this pump has spent `pushcall.SEND_TIMEOUT_S` of the
        clock, one call's own bound (M22 of the whole-branch review): the rows behind it stay due as they are and
        go at the next step. So a push service that accepts, slowly, holds a step for no more than a call a device
        beyond that bound, as one that does not answer is bound by the waits, and the policy's decisions and Home
        Assistant's queue wait no longer on it. The bound is asked only after a device's own attempt, so that
        every device has its turn in every step, whatever the devices before it took. And it counts from the
        moment this pump began, `started`, not from the step's own `now`, which is read before Home Assistant's
        pump runs (`Dispatcher.pump`): what Home Assistant's posts took of the step is none of the push devices'
        time, one carrier's slowness holding the other no more this way than that.

        What an attempt came to is stamped with the clock's time when it ended, not the step's (`_moment`): a call
        may take its 10 s and several go in one round, so that C7.9's waits run from the moment the attempt before
        ended, as Home Assistant's do."""
        accepted, started = 0, self._moment(now)
        for device_id in self.devices():
            while (row := self._head(device_id)) is not None and row["next_at"] <= now:
                taken = await self._turn(row, now)
                if taken is None:
                    continue
                if not taken:
                    break
                accepted += 1
                if self._moment(now) - started >= pushcall.SEND_TIMEOUT_S:
                    break
            self._watch(device_id, self._moment(now))
        return accepted

    def at_start(self, now: float) -> None:
        """What a start does with the queues it finds (C7.9, "The push carrier"): every row of every device's queue
        falls due at `now`, whatever its last attempt left it. That is all: a start opens no outage of a device's,
        raises no notice, and drops and joins nothing."""
        with txn(self.ctx.db):
            self.ctx.db.execute("UPDATE push_queue SET next_at = ?", (now,))

    # A device's outage and `push-down` (C7.9, "The push carrier"; C7.10).

    def out(self, device_id: str, now: float) -> bool:
        """Whether the device is in its outage at `now`, or within 180 s of its end (`policy.RETURN_S`), its
        return. False for a device that holds no subscription."""
        held = subscription(self.ctx.db, device_id)
        if held is None:
            return False
        return bool(held["outage_open"]) or (held["ended_at"] is not None
                                             and now - held["ended_at"] < policy.RETURN_S)

    def check_down(self, now: float) -> None:
        """Bring the `push-down` notice up to its condition at `now` (C7.10): open, its `{time}` the latest
        `failed_at` among them, while there is at least one push device (`devices`) and every one is in its
        outage (`_down_since`); and cleared, `Running again`, otherwise, as by the first message that a push
        service accepts. Called at every step, it writes nothing while nothing changes, and it reads the store
        alone."""
        since, notices = self._down_since(), Notices(self.ctx)
        if since is None:
            notices.clear(_DOWN, now)
        else:
            notices.open(_DOWN, now, time=ts(since))

    def health(self) -> dict:
        """C10.1's `notifier.push`: `{"state", "devices"}`, `devices` the number of push devices, the active devices
        that hold a subscription which has not expired (`devices`), and `state` `off` with none, `down` while
        `push-down`'s condition holds (`_down_since`), and `ok` otherwise. It reads the store alone, and says
        nothing of any device."""
        devices, since = len(self.devices()), self._down_since()
        return {"state": "off" if not devices else "ok" if since is None else "down", "devices": devices}

    def _down_since(self) -> float | None:
        """`push-down`'s time: the latest `failed_at` among the push devices, the active devices that hold a
        subscription which has not expired (`holders`), while there is at least one and the outage of every one of
        them is open; None otherwise. An open outage has its `failed_at`: `_watch` alone opens one."""
        rows = self.ctx.db.execute("SELECT push_subscriptions.outage_open, push_subscriptions.failed_at "
                                   f"FROM push_subscriptions {_HELD_BY_ACTIVE}").fetchall()
        if not rows or not all(row["outage_open"] for row in rows):
            return None
        return max(row["failed_at"] for row in rows)

    def _watch(self, device_id: str, now: float) -> None:
        """The device's outage at `now`, kept in its row of `push_subscriptions`, by Home Assistant's rule over the
        device's own rows (C7.9; `Sender._watch`). It opens, once, when the row whose turn it is has gone unaccepted
        through 120 s since the first failure of its run: `outage_open` 1, `failed_at` that failure and `state`
        `failing`, and in the same transaction the device's queued first cards of blocking items join its summary
        (`_join_queued`). And an open one ends when the device's queue is left empty, the rows that failed having
        been dropped unposted, so that no message is unaccepted any more (`_end_outage`); its end by an acceptance
        is `_accepted`'s. Nothing is looked at for a device whose subscription has expired or is gone."""
        db = self.ctx.db
        held, head = subscription(db, device_id), self._head(device_id)
        if held is None or held["state"] == "expired":
            return
        if head is None:
            if held["outage_open"]:
                with txn(db):
                    self._end_outage(device_id, now)
            return
        if held["outage_open"] or head["first_failed_at"] is None or now - head["first_failed_at"] < DOWN_AFTER_S:
            return
        with txn(db):
            db.execute("UPDATE push_subscriptions SET outage_open = 1, failed_at = ?, state = 'failing' "
                       "WHERE device_id = ?", (head["first_failed_at"], device_id))
            self._join_queued(device_id, now)

    def _join_queued(self, device_id: str, now: float) -> None:
        """An outage of the device's opens at `now`, in the transaction that opens it (C7.9, "The push carrier"):
        its queued first cards of blocking items are dropped unposted, and their items, those still in the unread
        stream, join the device's summary (`join`), whose own row is then what its queue tries again. The rows
        dropped are the `item` rows whose level is not `time-sensitive` and under whose tag the device has had no
        body accepted: a time-sensitive card, a replacement and the card of an item whose own card stands on the
        device, a re-page's, stay queued as they are, as Home Assistant's do (`policy.join_queued`). A join carries
        the decision of the card it stands for, and counts where that card was to: the decision still counts
        toward the day once, at the first acceptance of any of its rows (C7.8)."""
        db = self.ctx.db
        for row in self.queued(device_id, "item"):
            stands = self._stands(device_id, row["tag"])
            if row["level"] == "time-sensitive" or (stands is not None and stands["count"] > 0):
                continue
            db.execute("DELETE FROM push_queue WHERE id = ?", (row["id"],))
            stored = policy.card_item(db, row["tag"])
            if stored is not None:
                self.join(device_id, stored, now, decision=row["decision"], counts=bool(row["counts"]))

    def _end_outage(self, device_id: str, now: float) -> None:
        """In the caller's transaction: the device's open outage ends at `now`, `outage_open` 0, `failed_at` null,
        `ended_at` `now` and `state` `ok`, from which its return's 180 s run (`out`). Nothing is written while
        none is open, and an expired subscription, which has none, is left as it is."""
        self.ctx.db.execute("UPDATE push_subscriptions SET outage_open = 0, failed_at = NULL, ended_at = ?, "
                            "state = 'ok' WHERE device_id = ? AND outage_open = 1", (now, device_id))

    def _head(self, device_id: str) -> sqlite3.Row | None:
        """The oldest row of the device's queue, the one whose turn it is."""
        return self.ctx.db.execute("SELECT * FROM push_queue WHERE device_id = ? ORDER BY id LIMIT 1",
                                   (device_id,)).fetchone()

    def _stands(self, device_id: str, tag: str) -> sqlite3.Row | None:
        """The device's row of `push_cards` under `tag`, what stands there on it, or None."""
        return self.ctx.db.execute("SELECT * FROM push_cards WHERE device_id = ? AND tag = ?",
                                   (device_id, tag)).fetchone()

    def _moment(self, now: float) -> float:
        """The time of what has just happened in a pump begun at `now`: the clock's, which a call that took its time
        has moved on, and never earlier than the step's own (`Sender._moment`)."""
        return max(now, self.ctx.clock.now())

    async def _turn(self, row: sqlite3.Row, now: float) -> bool | None:
        """The turn of `row`, the head of its device's queue, in a pump at `now`, and what it came to: None where
        the row was no longer wanted and was dropped unposted (`payload`), so that the next row's turn follows;
        True where the push service accepted its message, which is then written (`_taken`); and False for
        everything that ends the device's round (C7.10, "Answers"):

        - the stored endpoint is one that the gateway may not call any more (`pushcall.usable`, asked at every
          turn, before anything is made or sent): the subscription ends as by a 410 (`_ended`), and the log line
          `push.endpoint_refused` names the device alone, nothing of an address that no rule passes being said;
        - a 404 or a 410: the subscription is gone (`_ended`), with one log line `push.expired`, the device, the
          host and the status;
        - any other answer, and no answer: the row keeps its place for its next attempt (`_refused`);
        - an error of the attempt's own, in the making of the payload, of the message or of its headers or in the
          call: an attempt not accepted, with the cause `error`. So is an acceptance that the store did not take:
          the message is posted again after the wait, and its tag has it replace the card that it made.

        Nothing but a cancellation leaves an attempt uncounted. The subscription is read at the turn: a row waits
        only for a device that holds one, since whatever removes a subscription removes its queue with it."""
        db, device_id = self.ctx.db, row["device_id"]
        held = subscription(db, device_id)
        try:
            endpoint = pushcall.usable(held["endpoint"], self.ctx.cfg.env)
        except GatewayError:
            if self._ended(held, self._moment(now), _host_in_form(held["endpoint"], self.ctx.cfg.env)):
                log_event("push.endpoint_refused", device_id=device_id)
            return False
        try:
            payload = self.payload(row, now)
            answer = None if payload is None else await self._attempt(row, held, endpoint, payload, now)
            if answer is not None and answer.accepted:
                self._taken(row, held, self._moment(now), payload["level"])
                return True
        except Exception as error:
            self._refused(row, endpoint.host, self._moment(now), _ERROR, error)
            return False
        if answer is None:
            with txn(db):
                db.execute("DELETE FROM push_queue WHERE id = ?", (row["id"],))
            return None
        if not answer.gone:
            self._refused(row, endpoint.host, self._moment(now), answer)
        elif self._ended(held, self._moment(now), endpoint.host):
            log_event("push.expired", device_id=device_id, host=endpoint.host, status=answer.status)
        return False

    async def _attempt(self, row: sqlite3.Row, held: sqlite3.Row, endpoint: Endpoint, payload: dict,
                       now: float) -> Answer:
        """One attempt of `row` at `now`, and what came of it: `payload`, as it is posted, encrypted to the keys of
        `held`, the device's subscription (`webpush.encrypt`); the call's headers, its `Topic` the row's tag and
        its `Urgency` `low` for a `passive` payload and `high` for any other (`pushcall.headers_for`); and the one
        call to `endpoint`, the subscription's address as `_turn` held it to its form and its host, with no
        transaction open."""
        body = webpush.encrypt(encode(payload), bytes(held["p256dh"]), bytes(held["auth"]))
        headers = pushcall.headers_for(self.vapid, endpoint, topic=row["tag"],
                                       urgency="low" if payload["level"] == "passive" else "high", now=now)
        return await self.post(endpoint, body, headers)

    def _refused(self, row: sqlite3.Row, host: str, now: float, answer: Answer,
                 error: Exception | None = None) -> None:
        """`row`'s message was not accepted at `now`: `answer` is what the push service said, or why it said
        nothing, the cause `error` where `error`, an error of the attempt's own, ended it. The row keeps its place,
        with one attempt more and the first failure of its run kept, and its next attempt comes after the next of
        C7.9's waits, 5, 10, 20 and 40 s and then 60 s by the attempts made, or after a 429's `Retry-After` where
        that is longer (`Answer.retry_after_s`, 0 for every other answer). The log line `push.post_failed` says the
        device, `host`, the host of its endpoint, what the row was, and the status, or for want of one the cause,
        with the error's class where there is one, and nothing else: no address, no token and no word of the
        message. Beside a status it says `reason` too, only where the push service's answer gave its reason word
        (`Answer.reason`; CC-201), which is declared to the logging rule as such a word (`logrule.ServiceWord`) and
        is all of the answer's body that is ever said; the store keeps none of it. The audit says nothing of an
        attempt that failed."""
        wait = RETRY_S[row["attempts"]] if row["attempts"] < len(RETRY_S) else RETRY_THEN_S
        with txn(self.ctx.db):
            self.ctx.db.execute("UPDATE push_queue SET attempts = attempts + 1, next_at = ?, "
                                "first_failed_at = COALESCE(first_failed_at, ?) WHERE id = ?",
                                (now + max(wait, answer.retry_after_s), now, row["id"]))
        said: dict[str, object] = {"cause": answer.cause} if answer.status is None else {"status": answer.status}
        if answer.reason is not None:
            said["reason"] = ServiceWord(answer.reason)
        if error is not None:
            said["error"] = type(error).__name__.lower()
        log_event("push.post_failed", device_id=row["device_id"], host=host, what=row["what"], **said)

    def _ended(self, held: sqlite3.Row, now: float, host: str) -> bool:
        """The subscription `held` is no more at `now`, its push service having said so, a 404 or a 410, or its
        address being one that the gateway may not call (C7.10, "Answers"); whether this ended it. In one
        transaction: its row stays and reads `expired`, with no outage open, so that the device reads that state
        (`state_json`) and nothing more is queued for it (`enqueue`, `devices`); the device's rows of `push_queue`
        and `push_cards` are deleted; and one `push-unsubscribe` record with the `why` `expired` names `host`, the
        host of its address, and the address's hash. Nothing is written, and it is False, where the device's row
        no longer holds the address that was called, another subscription having taken its place meanwhile, or
        reads `expired` already."""
        db, device_id = self.ctx.db, held["device_id"]
        with txn(db):
            if not db.execute("UPDATE push_subscriptions SET state = 'expired', outage_open = 0, failed_at = NULL "
                              "WHERE device_id = ? AND endpoint = ? AND state != 'expired'",
                              (device_id, held["endpoint"])).rowcount:
                return False
            db.execute("DELETE FROM push_queue WHERE device_id = ?", (device_id,))
            db.execute("DELETE FROM push_cards WHERE device_id = ?", (device_id,))
            _record(db, "push-unsubscribe", now, None, device_id=device_id, host=host,
                    endpoint_sha256=_sha256_of(held["endpoint"]), why="expired")
        return True

    def _taken(self, row: sqlite3.Row, held: sqlite3.Row, now: float, level: str | None) -> None:
        """The push service took `row`'s message at `now`, by a call to the subscription `held`, the device's as it
        stood before the call. In one transaction, the acceptance's own: where the device still holds that
        subscription, its row naming the address that was called and not `expired`, the test that `_ended` makes,
        the acceptance is written (`_accepted`); and where it does not, the subscription having been removed,
        replaced or revoked while the call was away, nothing is written but the row's leaving the queue, which the
        removal has emptied already (M9 of the whole-branch review): no card's row, no `pushed`, no count toward
        the day and no `last_ok_at`, since what a removal deletes in its one transaction is not written back after
        it for a subscription that stands no more (the design of 2026-11-16, 10.3)."""
        db = self.ctx.db
        with txn(db):
            if db.execute("SELECT 1 FROM push_subscriptions WHERE device_id = ? AND endpoint = ? "
                          "AND state != 'expired'", (held["device_id"], held["endpoint"])).fetchone() is None:
                db.execute("DELETE FROM push_queue WHERE id = ?", (row["id"],))
                return
            self._accepted(row, now, level)

    def _accepted(self, row: sqlite3.Row, now: float, level: str | None = None) -> None:
        """The device's push service took `row`'s message at `now`, shown at `level`, which a summary's row does not
        hold, its level being judged at the attempt, and the device still holds the subscription that was called
        (`_taken`, whose transaction this joins). In one transaction:

        - the row leaves the queue;
        - the device's row of `push_cards` under the tag says what stands on it. A card, an `item` row's message:
          `sent`, at the row's level, with one more in `count`, `last_at` `now`, and `first_at` kept where a body
          was accepted under it before and `now` otherwise, as for a row that only joined the device's summary. A
          `replacement`: `replaced`, with `last_at` and `count` likewise. A `summary`: the device's row under the
          summary's tag, which names no item, `sent` at `level`, with one more in `count`, `last_at` `now` and
          `first_at` the first such acceptance's; nothing ever clears it. A `test` leaves no row;
        - for a card, where the tag has no `notifications` row, that row is made (C7.5): `pushed`, with the card's
          level, no button, a `count` of 0 and both times `now`, so that the item's `notified` says that it was
          notified while Home Assistant, which reads such a row as it reads none, has accepted nothing. A row that
          exists is left exactly as it is: it is Home Assistant's own state too;
        - where the row is to count, the day's count grows by one (`_count_one`) and no other queued row of its
          decision counts any more, whichever device it waits for, so that a decision counts once (C7.8);
        - and the subscription's `last_ok_at` is `now`, and an open outage of the device's ends (`_end_outage`):
          its first acceptance is its return.

        Then the bus is told. A message accepted after its row was dropped, as by a replacement queued in mid-post,
        is written all the same: it is on the device. A card whose item the store no longer holds leaves no row."""
        db, device_id, tag = self.ctx.db, row["device_id"], row["tag"]
        with txn(db):
            db.execute("DELETE FROM push_queue WHERE id = ?", (row["id"],))
            item = item_by_tag(db, tag) if row["what"] == "item" else None
            if item is not None:
                db.execute("INSERT INTO push_cards (device_id, tag, item_id, level, first_at, last_at, count, "
                           "result, closed_at) VALUES (?, ?, ?, ?, ?, ?, 1, 'sent', NULL) ON CONFLICT (device_id, tag) "
                           "DO UPDATE SET level = excluded.level, last_at = excluded.last_at, count = count + 1, "
                           "result = 'sent', first_at = CASE WHEN count > 0 THEN first_at ELSE excluded.first_at END",
                           (device_id, tag, item["id"], row["level"], now, now))
                if notification(db, tag) is None:
                    set_notified(db, tag, item["id"], now, self.ctx.tag_key, level=row["level"], first_at=now,
                                 last_at=now, result="pushed")
            elif row["what"] == "replacement":
                db.execute("UPDATE push_cards SET result = 'replaced', last_at = ?, count = count + 1 "
                           "WHERE device_id = ? AND tag = ?", (now, device_id, tag))
            elif row["what"] == "summary":
                db.execute("INSERT INTO push_cards (device_id, tag, item_id, level, first_at, last_at, count, "
                           "result, closed_at) VALUES (?, ?, NULL, ?, ?, ?, 1, 'sent', NULL) ON CONFLICT (device_id, "
                           "tag) DO UPDATE SET level = excluded.level, last_at = excluded.last_at, count = count + 1",
                           (device_id, tag, level, now, now))
            if row["counts"]:
                _count_one(db, now)
                db.execute("UPDATE push_queue SET counts = 0 WHERE decision = ?", (row["decision"],))
            db.execute("UPDATE push_subscriptions SET last_ok_at = ? WHERE device_id = ?", (now, device_id))
            self._end_outage(device_id, now)
        self.ctx.bus.notify()
