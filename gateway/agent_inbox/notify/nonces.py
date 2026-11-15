"""The nonces of a notification's buttons (C7.5; CC-34, CC-36, CC-61): 128 random bits each, one for each `answer`,
`reply`, `read` and `done` button of a notify body, issued when the body is composed and never earlier. The store
keeps a nonce's SHA-256 and what the nonce stands for, in `ha_nonces`, and never the nonce: `issue` returns it to the
composer, which puts it in the body, and that is its only copy. A nonce works once, for its own tag and choice,
within 24 hours, and is void once its item closes or changes, another body goes out under its tag, or the iPhone is
revoked. This module logs nothing, and a refusal it raises names no nonce.
"""
import hashlib
import sqlite3

from agent_inbox.ids import new_token
from agent_inbox.store import HA_NONCES_KEPT_S, txn
from agent_inbox.vocab import GatewayError

TTL_S = 86400.0  # C7.5: a nonce expires 24 hours after it was issued
KEPT_S = HA_NONCES_KEPT_S  # C7.5: 2,592,000 s, the 30 days after its expiry for which the store's prune keeps its row


def hash_of(nonce: str) -> str:
    """What the store and the audit keep of a nonce: the SHA-256, as 64 lowercase hex, of its 22 characters."""
    return hashlib.sha256(nonce.encode("utf-8")).hexdigest()


def issue(db: sqlite3.Connection, item: dict, choice: str, kind: str, *, auth: bool, destructive: bool,
          now: float) -> str:
    """A new nonce for one button of a body composed for `item`, a stored item: `choice` is what the button stands
    for, an option's key, `reply`, `read` or `done`, and `kind` the button's kind. Its row is stored `unused`, in the
    caller's transaction when there is one, under the nonce's hash, with the item's id, tag and `display_digest` as
    the body shows it, and `auth` and `destructive` as the button has them, issued at `now` and expiring `TTL_S`
    later. The nonce is returned and kept nowhere."""
    nonce = new_token()
    db.execute("INSERT INTO ha_nonces (hash, item_id, tag, choice, kind, auth, destructive, display_digest, "
               "issued_at, expires_at, state) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unused')",
               (hash_of(nonce), item["id"], item["tag"], choice, kind, int(auth), int(destructive),
                item["display_digest"], now, now + TTL_S))
    return nonce


def consume(db: sqlite3.Connection, nonce: str, tag: str, choice: str, now: float) -> sqlite3.Row:
    """Use `nonce` for `choice` under `tag`, and return its row as consumed, `used`. C7.5's one conditional update
    changes the row only when it is the nonce's own tag and choice, still `unused` and not yet expired at `now`, so
    that of two taps of one button one alone is taken. When it changes none, the row is left as it was and read only
    to name the refusal, each a GatewayError with `notified` true beside it (C7.3's H5): `nonce_invalid` for a nonce
    the store has no row of, one offered under another tag or for another choice, and a void one; `nonce_used` for
    one used before; and `nonce_expired` for an unused one at or past its expiry.

    The update is committed in a transaction of its own before this returns, so that the nonce is spent whatever
    follows (C7.3): a later refusal's rollback cannot give it back. A call inside a caller's transaction, which `txn`
    would join and whose rollback would do that, is a RuntimeError, and changes nothing."""
    if db.in_transaction:
        raise RuntimeError("a nonce is consumed in a transaction of its own, outside any other")
    digest = hash_of(nonce)
    with txn(db):
        consumed = db.execute("UPDATE ha_nonces SET state = 'used' WHERE hash = ? AND tag = ? AND choice = ? "
                              "AND state = 'unused' AND expires_at > ? RETURNING *",
                              (digest, tag, choice, now)).fetchall()
        if consumed:
            return consumed[0]
        row = db.execute("SELECT * FROM ha_nonces WHERE hash = ?", (digest,)).fetchone()
    if row is None or (row["tag"], row["choice"]) != (tag, choice) or row["state"] == "void":
        code = "nonce_invalid"
    elif row["state"] == "used":
        code = "nonce_used"
    else:
        code = "nonce_expired"
    raise GatewayError(code, extra={"notified": True})


def void_item(db: sqlite3.Connection, item_id: str) -> int:
    """Make every unused nonce of the item `void`, as when it closes or its digest changes (C7.5), in the caller's
    transaction, and return how many there were. A used one stays used."""
    return db.execute("UPDATE ha_nonces SET state = 'void' WHERE item_id = ? AND state = 'unused'", (item_id,)).rowcount


def void_tag(db: sqlite3.Connection, tag: str) -> int:
    """Make every unused nonce issued under `tag` `void`, as when another body is composed for it (C7.5), in the
    caller's transaction, and return how many there were."""
    return db.execute("UPDATE ha_nonces SET state = 'void' WHERE tag = ? AND state = 'unused'", (tag,)).rowcount


def void_all(db: sqlite3.Connection) -> int:
    """Make every unused nonce `void`, as when the iPhone is revoked (C7.5, C7.7), in the caller's transaction, and
    return how many there were."""
    return db.execute("UPDATE ha_nonces SET state = 'void' WHERE state = 'unused'").rowcount
