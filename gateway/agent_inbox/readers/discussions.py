"""The discussion store, `director/direct-threads.sqlite3` (design §12.2 item 1; contracts C8.3 and C8.4), read and
never written. Its reads are the router reader's (`routerstore.read_ro`): read-only, retried on a lock, and a store
that cannot be read raises `routerstore.RouterUnavailable`. R2 adds four columns to `turns` by migration (C8.4); a
store that lacks one reads it as None. A discussion's later messages and the messages shown after its holds, the rows
of `surface_messages` and `shown_messages`, are read with the receipts of their Discord posts (C8.3, "Later messages
and messages shown after a hold"); a store that lacks one of those tables, as one made before AR1, holds no row of it.
A receipt counts for a discussion only in the channel where the discussion now stands, its thread once it has one:
the director moves a discussion out of the main channel and posts its output again in the thread, under receipts
whose key ends `:destination:<channel>`, and counts a question by its post there alone (C8.3, "A discussion moved
to a thread"; the conductor's 6f71f03).
A turn's, a discussion's or a row's text is kept as the director wrote it; whoever serves it sanitizes it first (§12.2
item 2)."""
import re
import sqlite3
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.readers.routerstore import json_object, read_ro

ACTIVE = ("new", "opening", "active")  # C8.3: a discussion in any other state is inactive
R2_COLUMNS = ("wait", "wait_at", "sent_at", "hold")  # C8.4

# A discussion and the native request that asked it; request_owners is keyed by discussion, so each comes once.
_DISCUSSIONS = ("SELECT d.id, d.location, d.identity, d.context, d.state, d.thread, d.created, o.request "
                "FROM discussions d LEFT JOIN request_owners o ON o.discussion = d.id ORDER BY d.created, d.id")
# C8.3's two tables of rows, each with the kind its rows are and its receipts' keys begin with.
_ROW_TABLES = (("later", "surface_messages"), ("shown", "shown_messages"))
# The receipts that are read of `posts`, one for each part of a post, these rows and these columns and nothing else of
# the table (C8.3): those of a row's Discord post, keyed `<kind>:<discussion>:<digest>:<n>`, by which the row is
# posted; and, for their channel alone, those of a discussion's opening, `opening:<discussion>:<n>` in a thread and
# `surface:<discussion>:<n>` in the main channel, and of a turn's outcome, `outcome:<event>:<n>`
# (`Discussion.elsewhere`, `Discussion.moving`). GLOB compares case as it stands.
_RECEIPTS = ("SELECT key, channel, state, message FROM posts WHERE key GLOB 'later:*' OR key GLOB 'shown:*' "
             "OR key GLOB 'opening:*' OR key GLOB 'surface:*' OR key GLOB 'outcome:*'")
# What the director adds to the key of a post that it makes again in another channel, with that channel after it
# (`direct_threads.post` at 6f71f03): the receipt of the first channel keeps the key as it was.
_DESTINATION = ":destination:"
_MESSAGE_ID = re.compile(r"[0-9]+")  # a Discord message id


@dataclass(frozen=True)
class Row:
    """A message of a session's that is no turn's reply and reaches Discord by a post of the director's own (C8.3)."""
    kind: str  # `later`, a row of `surface_messages`, or `shown`, one of `shown_messages`
    discussion: str
    digest: str  # 16 hex
    request: str  # the native request the message stands under
    context: str  # the message's words
    created: float  # Unix seconds: when the director made the row
    # Discord holds every part of its post where its discussion now stands, its thread once it has one: it has a
    # receipt there, and each one there is `done` with a message id
    posted: bool


@dataclass(frozen=True)
class Discussion:
    id: str  # 24 hex
    location: str  # local/<title> or <remote>/<title>
    identity: dict  # the session the discussion is bound to
    context: str  # the question it began with
    state: str  # new, opening or active (ACTIVE); any other state is inactive
    thread: str | None  # its Discord thread
    created: float  # Unix seconds
    request: str | None  # the native request that asked it, from `request_owners`
    rows: tuple[Row, ...] = ()  # its later and shown messages, oldest first by (created, kind, digest)
    # The director's names (C8.4) of its opening, `opening:<id>`, and of its turns' answers, `answer:<event>`, that
    # do not stand in its thread, where alone the director counts them (C8.3, "A discussion moved to a thread"):
    # posted in another channel, or in the thread with a part that Discord does not hold yet; none while it has no
    # thread
    elsewhere: frozenset[str] = frozenset()
    # It is `new` and its opening has a receipt of the main channel's, `surface:<id>:<n>`: a main-channel discussion
    # that the director is moving to a thread, `new` only until the thread's creation is claimed (C8.3)
    moving: bool = False


@dataclass(frozen=True)
class Turn:
    event: str  # a Discord message id (all digits), or R2's `app:...` event id
    discussion: str
    body: str
    state: str  # C8.3's seven
    created: float  # Unix seconds
    result: str | None  # the matched reply for ready and done; the hold's reason for held
    wait: str | None  # R2: why a received turn waits (queue-prior, queue-source, queue-editor)
    wait_at: float | None  # R2: the worker's last tick that recorded `wait`
    sent_at: float | None  # R2: when the send returned
    hold: str | None  # R2: with state held, not-sent, uncertain or no-reply
    request: str | None  # the request its send made, from `turn_requests`


def _turns(db: sqlite3.Connection) -> str:
    """The query for turns with their requests (turn_requests is keyed by event, so each turn comes once), naming
    each of R2's columns the store has and NULL for each it lacks."""
    present = {name for _, name, *_ in db.execute("PRAGMA table_info(turns)")}
    r2 = ", ".join(f"t.{name}" if name in present else f"NULL AS {name}" for name in R2_COLUMNS)
    return (f"SELECT t.event, t.discussion, t.body, t.state, t.created, t.result, {r2}, r.request "
            "FROM turns t LEFT JOIN turn_requests r ON r.event = t.event")


def _discussion(record: tuple, rows: tuple[Row, ...], elsewhere: frozenset[str], published: bool) -> Discussion:
    """The discussion of `record`, a row of `_DISCUSSIONS`; `published` says that its opening has a receipt of the
    main channel's, by which one that is `new` is one being moved (`Discussion.moving`)."""
    discussion_id, location, identity, context, state, thread, created, request = record
    return Discussion(discussion_id, location, json_object(identity), context, state, thread, float(created), request,
                      rows, elsewhere, state == "new" and published)


def _turn(record: tuple) -> Turn:
    event, discussion, body, state, created, result, wait, wait_at, sent_at, hold, request = record
    return Turn(event, discussion, body, state, float(created), result, wait,
                None if wait_at is None else float(wait_at), None if sent_at is None else float(sent_at), hold, request)


def _receipts(db: sqlite3.Connection, present: set[str]) -> dict[str, list[tuple[object, bool]]]:
    """The receipts of `_RECEIPTS`, by the post each is of: for each part, the channel it was posted to and whether
    Discord holds it, `done` with a message id of digits alone. A post's name is its receipt's key without the last
    `:<n>`, the part's number, and without the `:destination:<channel>` after it, which the director gives the key
    of a post that it makes again in another channel (C8.3), so that the receipts of both channels stand under the
    one name, each with its own channel. A store that lacks `posts` holds no receipt."""
    found: dict[str, list[tuple[object, bool]]] = {}
    if "posts" in present:
        for key, channel, state, message in db.execute(_RECEIPTS):
            held = state == "done" and isinstance(message, str) and _MESSAGE_ID.fullmatch(message) is not None
            found.setdefault(key.partition(_DESTINATION)[0].rpartition(":")[0], []).append((channel, held))
    return found


def _here(parts: list[tuple[object, bool]], thread: str | None) -> list[tuple[object, bool]]:
    """Those of a post's receipts `parts` that are of the channel where its discussion now stands (C8.3): the ones
    posted to its `thread`, where it has one; every one where it has none, since such a discussion has posted
    nowhere but the main channel, whose id the gateway does not read."""
    return parts if thread is None else [part for part in parts if part[0] == thread]


def _rows(db: sqlite3.Connection, present: set[str], receipts: dict[str, list[tuple[object, bool]]],
          threads: dict[str, str | None]) -> dict[str, tuple[Row, ...]]:
    """Each discussion's rows of C8.3's two tables, oldest first by `(created, kind, digest)`, each with whether
    Discord holds its post where its discussion now stands: it has a receipt there, and every receipt of it there,
    the rows of `posts` under the row's name `<kind>:<discussion>:<digest>` (`_receipts`) in that channel (`_here`),
    is `done` with a message id of digits alone. `threads` gives each discussion's thread. A store that lacks one of
    the two tables holds no row of it, and one that lacks `posts` no receipt."""
    found: dict[str, list[Row]] = {}
    for kind, table in _ROW_TABLES:
        if table not in present:
            continue
        for discussion, digest, request, context, created in db.execute(
                f"SELECT discussion, digest, request, context, created FROM {table}"):
            parts = _here(receipts.get(f"{kind}:{discussion}:{digest}", []), threads.get(discussion))
            found.setdefault(discussion, []).append(
                Row(kind, discussion, digest, request, context, float(created),
                    bool(parts) and all(held for _, held in parts)))
    return {discussion: tuple(sorted(rows, key=lambda row: (row.created, row.kind, row.digest)))
            for discussion, rows in found.items()}


def _elsewhere(discussion: str, thread: str | None, events: list[str],
               receipts: dict[str, list[tuple[object, bool]]], written: dict[str, object]) -> frozenset[str]:
    """`Discussion.elsewhere` of the discussion `discussion`, whose turns' events are `events`: the director's name
    of its opening, and of each of those turns' answers, that does not stand in its `thread` as the director counts
    a post there (C8.3; `question_posts` at 6f71f03): by its receipts in the thread, at least one, each `done` with
    a message id. The opening does not where it has a receipt, a thread's or the main channel's, and Discord does
    not hold every part of its post in the thread: none of it is there, or a part of it there is still on its way,
    as when `publish` failed after the thread was made. An answer does not where its outcome has a receipt and
    stands so; and, having none at all, as the answer to a reply from the inbox in the main channel, for which
    nothing is posted (C8.4), where the director's own record of where the turn was written, `reply_locations`
    (`written`), names another channel. A discussion without a thread stands where all of its posts are, and has
    none."""
    if thread is None:
        return frozenset()

    def away(parts: list[tuple[object, bool]]) -> bool:
        here = _here(parts, thread)
        return bool(parts) and not (here and all(held for _, held in here))

    found = set()
    if away(receipts.get(f"opening:{discussion}", []) + receipts.get(f"surface:{discussion}", [])):
        found.add(f"opening:{discussion}")
    for event in events:
        parts = receipts.get(f"outcome:{event}", [])
        if away(parts) or (not parts and written.get(event, thread) != thread):
            found.add(f"answer:{event}")
    return frozenset(found)


def read_discussions(path: Path) -> tuple[list[Discussion], list[Turn]]:
    """Every discussion, with its rows, and every turn of the store at `path`, each once and oldest first, read in one
    transaction so that all of it agrees."""
    def read(db: sqlite3.Connection) -> tuple[list[Discussion], list[Turn]]:
        present = {name for name, in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        records = db.execute(_DISCUSSIONS).fetchall()
        turns = [_turn(record) for record in db.execute(_turns(db) + " ORDER BY t.created, t.event")]
        receipts = _receipts(db, present)
        # where the director says each turn was written, kept when it moves a discussion (6f71f03)
        written = dict(db.execute("SELECT event, channel FROM reply_locations")) if "reply_locations" in present else {}
        threads = {record[0]: record[5] for record in records}
        rows = _rows(db, present, receipts, threads)
        events: dict[str, list[str]] = {}
        for turn in turns:
            events.setdefault(turn.discussion, []).append(turn.event)
        return [_discussion(record, rows.get(record[0], ()),
                            _elsewhere(record[0], record[5], events.get(record[0], []), receipts, written),
                            bool(receipts.get(f"surface:{record[0]}")))
                for record in records], turns
    return read_ro(path, read)


def find_turn(path: Path, event: str) -> Turn | None:
    """The turn whose event is `event`, or None when the store holds none. C8.4 settles a submit whose outcome is
    unknown by it, so a store that cannot be read raises rather than answer None."""
    def read(db: sqlite3.Connection) -> Turn | None:
        record = db.execute(_turns(db) + " WHERE t.event = ?", (event,)).fetchone()
        return None if record is None else _turn(record)
    return read_ro(path, read)
