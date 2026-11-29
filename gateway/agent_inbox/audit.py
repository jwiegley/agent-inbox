"""The audit (design §12.9): an append-only table of what the gateway was asked and what it did, each record a link
in a hash chain (C4.5), so that a rewrite shows as a break and not as an extension. A record's body stays on hera;
a device gets the record's summary in each sync (C2.4) and recomputes the links from the last hash it verified, and
holds each id that a summary names in its own name, an answer's, a message's or another signed write's, to the journal
of what it signed.

A body holds ids, codes, hashes and whole signature headers, never item, chat or pane text. Prune deletes records
after a year and keeps the last one of the run it cut as the chain's base (C2.4's `audit.base`). The numbering and
the links go on from the base, so a prune that empties the audit never starts the chain again. The records that prune
keeps whatever their age (`store.KEPT_AUDIT_OPS`: each active device's newest `pair-confirm` and the newest approval
of each build an active device runs) stay below the base, out of the links: the record each links from is gone, so a
device never verifies them again. Prune names each it leaves there, by its seq and its digest, in `meta.audit_kept`
beside the base, and the verify requires the records below the base to be exactly those, each whole but unlinked, so
that a record written there since, or one of them rewritten or deleted, is a break, as it would be in the chain.
"""
import json
import re
import sqlite3
from dataclasses import dataclass

from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.clock import parse_ts, ts
from agent_inbox.store import AUDIT_ID_COLUMNS, audit_kept, audit_record_whole, left_by_prune, meta_get, txn

ZERO_HASH = "0" * 64  # C4.5's hash_0, 32 zero bytes, in hex
APPROVAL_OPS = frozenset({"router-approve", "build-approve"})
CALLING = "calling"  # the status of the record each call of R1 or R2 writes before it begins (§12.9; `last_call`)
# What a body keeps of a request from the app (§12.9): the key id that signed it, and its `Signature`,
# `Signature-Input` and `Content-Digest` headers whole, as received.
SIG_FIELDS = ("keyid", "signature", "signature_input", "content_digest")
# What a body keeps beside them of a signed write that is no answer and no message (C3.1): the device that signed it
# and the id of the device's making that the write names, its `write_id`. They travel with the request's signature
# (`api.writes.signed_write`), so that every record made of that request names both, whichever module writes it: a
# hold's own, a subscription's, an approval's.
WRITE_FIELDS = ("device_id", "write_id")
_SHA256_HEX = re.compile(r"[0-9a-f]{64}")
_ID_COLUMNS = ", ".join(AUDIT_ID_COLUMNS)  # the ids' columns as a statement lists them, in a summary's order


def chain_link(prev_hex: str, body_sha256_hex: str) -> str:
    """C4.5's link: the SHA-256 of the previous record's hash followed by this record's body digest, over their raw
    32 bytes each, in lowercase hex. Anything but two SHA-256 values in lowercase hex is a ValueError."""
    if not (_SHA256_HEX.fullmatch(prev_hex) and _SHA256_HEX.fullmatch(body_sha256_hex)):
        raise ValueError("a link joins two SHA-256 values in lowercase hex")
    return sha256_hex(bytes.fromhex(prev_hex) + bytes.fromhex(body_sha256_hex))


def audit_body(op: str, now: float, *, request_sig: dict | None = None, **fields: object) -> dict:
    """A record's body: what happened, when, and `fields`, which are ids, codes, hashes and whole signature headers,
    never item, chat or pane text (§12.9). For a roster call or another write from the app, `request_sig` is the
    request's own (`api.app.request_sig`), whose SIG_FIELDS the body keeps beside the fields, so that the request can
    be verified again off hera (§12.9, SEC-8; the coordinator's ruling on Task 12); one that lacks any of them is a
    KeyError. Where the signature carries the WRITE_FIELDS, a signed write's that names an id of its own
    (`api.writes.signed_write`), the body keeps those too, over a field of the same name. The record's seq joins the
    body when it is appended."""
    signed = {} if request_sig is None else {name: request_sig[name] for name in SIG_FIELDS}
    named = {} if request_sig is None else {name: request_sig[name] for name in WRITE_FIELDS if name in request_sig}
    return {"op": op, "at": ts(now), **fields, **named, **signed}


def append_audit(db: sqlite3.Connection, body: dict, now: float) -> tuple[int, str]:
    """Append `body` as the next record and return its seq and hash. The seq follows the newest record's, or the
    base's while the audit holds none above it, and the record links from that one's hash. What is hashed is the
    canonical JSON (C5.2) of the body with its `seq` added, and that text is the record's body; the `op`,
    `device_id`, `answer_id`, `message_id` and `write_id` columns are copied from it and `at` is the time of the
    append. The
    newest record is read and the new one written in one transaction, so two writers never link from the same
    record: the caller's, when it has one open, so that the change the record tells of commits with it or not at
    all (§12.9), and else one of its own. An op that is not text, an id that is neither text nor absent, or a
    float anywhere in the body (C0.3) is a TypeError, and nothing is appended."""
    op, ids = body.get("op"), [body.get(name) for name in AUDIT_ID_COLUMNS]
    if not isinstance(op, str) or not all(value is None or isinstance(value, str) for value in ids):
        raise TypeError("an audit body's op is text, and its device_id, answer_id, message_id and write_id text or "
                        "absent")
    with txn(db):
        newest, prev = _newest(db, _base(db))
        seq = newest + 1
        text = canonical_json({**body, "seq": seq})
        digest = sha256_hex(text)
        link = chain_link(prev, digest)
        db.execute(f"INSERT INTO audit (seq, at, op, {_ID_COLUMNS}, body, body_sha256, hash) "
                   f"VALUES (?, ?, ?, {', '.join('?' * len(ids))}, ?, ?, ?)",
                   (seq, ts(now), op, *ids, text.decode("utf-8"), digest, link))
    return seq, link


def verify_chain(db: sqlite3.Connection, *, through: int | None = None) -> tuple[bool, int | None, int]:
    """Check every record, and return whether all hold, the seq of the first that does not, and how many records
    there are. A record above the base holds when its seq follows the one before it, its body hashes to its
    `body_sha256`, its columns say what its body says, and its `hash` is C4.5's link from the hash before it. The first
    of them follows the base: `meta.audit_base_seq` and `meta.audit_base_hash`, or 0 and 64 zeros before any prune. A
    record at or below the base holds when prune left it there (`store.left_by_prune`): `meta.audit_kept` names it
    by its seq and its `body_sha256` (`store.audit_kept`), it is of a kind that prune keeps whatever its age
    (`store.KEPT_AUDIT_OPS`), and it is whole, its body hashing to its digest and its columns saying what its body
    says; its link is not checked, since the record it links from is gone. A record that `meta.audit_kept` names at or
    below the base and the audit no longer holds is a break too, at its seq, though it is not counted. With `through`,
    a seq, only the chain's run from the base up to it is checked and counted, as a prune checks the run it is about
    to cut (`store._prune_audit`), the records below the base being prune's to deal with by their names."""
    broken, count = None, 0
    with txn(db):  # one snapshot: a prune between the reads of the base and of the records would look like a break
        base_seq, prev = _base(db)
        named = {} if through is not None else {seq: digest for seq, digest in audit_kept(db).items()
                                                if seq <= base_seq}
        prev_seq = base_seq
        run = "" if through is None else "WHERE seq > :base AND seq <= :through "
        for row in db.execute(f"SELECT seq, op, {_ID_COLUMNS}, CAST(body AS BLOB) AS body, "
                              f"body_sha256, hash FROM audit {run}ORDER BY seq",
                              {"base": base_seq, "through": through}):
            count += 1
            if row["seq"] <= base_seq:
                holds = left_by_prune(row, named)
                named.pop(row["seq"], None)
            else:
                holds = _holds(row, prev_seq + 1, prev)
                prev_seq, prev = row["seq"], row["hash"]
            if broken is None and not holds:
                broken = row["seq"]
    gone = min(named, default=None)  # the first record that prune left below the base and that is gone since
    if gone is not None and (broken is None or gone < broken):
        broken = gone
    return broken is None, broken, count


def audit_summaries(db: sqlite3.Connection, after: int, limit: int = 1000) -> dict:
    """C2.4's `audit`: the summaries of the records after seq `after` and above the base, oldest first and at most
    `limit` of them (C2.4: 1,000), the head, whether more follow, and the base. A device whose checkpoint is below the
    base verifies from the base (C2.4), so a record that prune keeps below it is never served. A summary carries the
    record's hashes and ids, the device and the answer, the message or the write it names, never its body (C4.5). The
    head never goes below the base. It opens no transaction, so a caller can read it in its own."""
    base = _base(db)
    rows = db.execute(f"SELECT seq, body_sha256, hash, op, {_ID_COLUMNS} FROM audit "
                      "WHERE seq > ? ORDER BY seq LIMIT ?", (max(after, base[0]), limit + 1)).fetchall()
    return {"records": [dict(row) for row in rows[:limit]], "head": _newest(db, base)[0],
            "more": len(rows) > limit, "base": {"seq": base[0], "hash": base[1]}}


def write_named(db: sqlite3.Connection, device_id: str, write_id: str) -> bool:
    """Whether a record names `write_id` as a write's id in `device_id`'s name (C3.1, "The write's id"): any record,
    whatever its op and its verdict, the write's own, its hold's or a refusal's, so that an id is spent by the first
    record made of it and `api.writes.signed_write` refuses a write under it. An id is its device's: the same id in
    another device's record spends nothing here. It reads the audit by the index of its `write_id` column
    (`audit_write`), and goes back as far as the audit does, which prune cuts after a year. An id that a record
    names as an answer's or a message's is none of these: those are bound in `answers` (CC-18), and the device holds
    a record to the kind its journal signed the id as (C2.4)."""
    return db.execute("SELECT 1 FROM audit WHERE write_id = ? AND device_id = ? LIMIT 1",
                      (write_id, device_id)).fetchone() is not None


@dataclass(frozen=True)
class Call:
    """The newest call of R1 or R2 that the audit records for an answer or a message (§12.9): when it began, the time
    of its `calling` record, and its outcome's record, the first record of the call's op for the answer or the message
    after that one, or None while none follows it: the call in flight, or cut off before it was heard."""
    began_at: float
    outcome: dict | None


def last_call(db: sqlite3.Connection, op: str, device_id: str | None, *, answer_id: str | None = None,
              message_id: str | None = None) -> Call | None:
    """The newest call of `op`, `router-call` or `discussion-call`, for `device_id`'s answer `answer_id`, or its
    message `message_id`, by the records' columns and their seq: each call writes its `calling` record (CALLING) in a
    transaction of its own before it begins, and its outcome's record once it is heard, the executor's own or, for a
    call that a stop cut off before it was heard, the one with the reason `cut_off` that a settle makes
    (`executors.router.settle_cut_off`, `executors.discussion.settle_cut_off`) while the newest `calling` record has
    no outcome after it. So a call that never began has no `calling` record, a stop during a wait between calls finds
    the newest `calling` record's outcome after it, and a stop during a call finds none (the coordinator's ruling on
    Task 40c). None when no `calling` record names the answer or the message, or neither id is given. It reads the
    audit by its op's index."""
    column, value = ("answer_id", answer_id) if answer_id is not None else ("message_id", message_id)
    if value is None:
        return None
    call = None
    for row in db.execute(f"SELECT at, body FROM audit WHERE op = ? AND {column} = ? AND device_id IS ? ORDER BY seq",
                          (op, value, device_id)):
        body = json.loads(row["body"])
        if body.get("status") == CALLING:
            call = Call(parse_ts(row["at"]), None)
        elif call is not None and call.outcome is None:
            call = Call(call.began_at, body)
    return call


def approvals(db: sqlite3.Connection, op: str) -> list[dict]:
    """The bodies of the records of one kind of approval, `router-approve` or `build-approve`, oldest first, each
    with its seq, those that prune keeps below the base whatever their age included. The record of a request for one
    that was refused, under the same op with the verdict `refused` (`api.router`), is no approval and is left out. Any
    other op is a ValueError."""
    if op not in APPROVAL_OPS:
        raise ValueError(f"an approval's op is router-approve or build-approve, not {op!r}")
    bodies = [json.loads(row["body"]) for row in db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]
    return [body for body in bodies if body.get("verdict") != "refused"]


def _base(db: sqlite3.Connection) -> tuple[int, str]:
    """The seq and hash the chain goes on from (C2.4's `audit.base`): the last record of the run that prune cut from
    the chain, deleted, or left below the base when it is of a kind prune keeps (`store.KEPT_AUDIT_OPS`), or 0 and
    C4.5's hash_0 before any prune."""
    seq, value = meta_get(db, "audit_base_seq"), meta_get(db, "audit_base_hash")
    return 0 if seq is None else int(seq), ZERO_HASH if value is None else value


def _newest(db: sqlite3.Connection, base: tuple[int, str]) -> tuple[int, str]:
    """The seq and hash of the newest record, or the base's while the audit holds none above it."""
    row = db.execute("SELECT seq, hash FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    return (row["seq"], row["hash"]) if row is not None and row["seq"] > base[0] else base


def _holds(row: sqlite3.Row, seq: int, prev: str) -> bool:
    """Whether `row` is the record appended as `seq` after the one whose hash is `prev`: whole
    (`store.audit_record_whole`), and linked from `prev`."""
    if row["seq"] != seq or not _SHA256_HEX.fullmatch(prev) or not audit_record_whole(row):
        return False
    return chain_link(prev, row["body_sha256"]) == row["hash"]
