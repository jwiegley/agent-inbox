"""A flag on a session (John's J272 of 2026-12-23, CC-248; J274 and J275 of 2026-12-24, CC-261): "flagged as needing
interaction at the terminal, no buttons pressed in the UI should send anything unless I specifically ask to chat with
the [session]"; "a flagged session become unflagged once there is new output from it or I send it input from a chat
session."

**Kept**: one entry a session in meta's `store.SESSION_FLAGS`, `{at, by, host, from}`: `at` the moment from which it
stands (the time that he gave the press, so that a message of his still in its hold then does not clear it), `by` the
device, `host` the session's host, and `from` the moment from which the agent's output counts: the flag's setting,
as its Undo ends, where the session was at rest then (a dialog or a question that waits on him is rest), else None until a look sees the running
turn over (`due`), so that what a turn running as he pressed still says clears nothing. An entry of an earlier
gateway, which has no `from`, is as one pressed while running. No text. A gateway rolled back passes over the key.

**While it stands** every item of the session in the stream is stamped `asker.flagged` by the store
(`store.put_item`), and so is no row, is counted nowhere and notifies nobody (`lifecycle.unlisted`); its cards on a
phone are taken away as an item's that left (`notify.policy.closed`). Nothing of it is closed: each keeps its state,
its answer and its whole life. No answer of the app's goes there (`api.writes.bind_write`, `redelivery.redeliver`:
`needs_pane`); Auto-approve takes nothing and the gateway submits no review there (`executors.ownsubmit.approving`,
`take`); no `/goal-resume` of the gateway's (`executors.goalresume`) and no Enter
into Pi's idle dialog (`executors.idlewait`) is sent there. His chat is the one way in.

**Setting and clearing** (`flag`, `unflag`) put the session's items in the stream again, so that their stamp is
written and every page hears it at once, but for one that the gateway then answers by itself (`_restamp`); what waits
for its notification waits with the flag (`notify.policy.fall_due`) and has its 20 s anew as it goes.

**It clears by itself** (`due`, each tick of the engine), whatever set the session going:

- `app`: a message or a Send again of his in the session's chat, given after `at`, past its hold and not undone,
  whatever came of it (`_from_the_app`);
- `output`: new output of the agent's (`_spoke`): the newest message of the agent's in the session's record, as the
  reader read it (`readers.pinative.Reading.agent_at`), newer than `from`; any assistant's message, a tool call alone
  too, but not an empty one that ended in an error or was broken off, and a reading read from the screen keeps the
  record's (`readers.pinative.carried`). A `!` or a local command of his is none. For a session whose record is not
  read (Codex, or one of which the reader holds no reading, or one that could not be read and holds no message), the
  listing: at work once after `from`.

"At work" (`_at_work`) is the gateway's own Busy (`shape.fleet.busy`) or `starting`, and not where the reading waits
on him (`pending`) or says that the record's newest turn has ended (`Reading.rests`), whatever the listing says. Where
the record says that a turn began after the press (`Reading.begun_at`: a prompt of the user's, a question's result,
pi-goal-x's continuation) before any look saw the rest, `from` is that beginning. A question read from the screen whose
line the transcript does not hold yet counts as output once it came after `from`; in the listing's stead, a background
agent is no work.

An entry of a session that the listings lack goes as rule 9 judges it gone (`currency.Currency._session_gone`).
"""
import json
from collections.abc import Callable

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.store import put_item, session_flags, set_session_flags, txn

CLEARED_OP = "session-flag-cleared"  # the audit's record of a flag that cleared by itself, with why
# A: the ops of his chat, and the states of one that he took back or that never left its hold
_HIS_OPS = ("message", "resend")
_NOT_PAST = ("in_hold", "held", "cancelled", "dropped")
_READ = ("pi", "claude")  # the tools whose records the reader reads for the agent's output


def flagged_at(db, session_id: object) -> float | None:
    """The moment from which the session's flag stands; None for a session with none."""
    entry = session_flags(db).get(session_id) if isinstance(session_id, str) else None
    at = None if entry is None else entry.get("at")
    return float(at) if isinstance(at, (int, float)) and not isinstance(at, bool) else None


def flag(ctx: Context, session_id: str, *, at: float, by: str | None, host: str | None, now: float) -> float:
    """Flag the session from `at`, in one transaction: its entry, which takes the place of one that stood, its output
    counted from `now`, as its hold's Undo ends, where the listing has the session at rest (a turn that ended inside the
    Undo ends under the flag), else from the first look that sees its turn over,
    the gateway's own `/goal-resume` there dropped, and its items in the stream stamped. The moment returned is
    `at`."""
    from agent_inbox.executors import goalresume  # which imports the executors that import this module
    db = ctx.db
    session = None if ctx.catalog is None else ctx.catalog.session(session_id)
    native = {} if ctx.pinative is None else ctx.pinative.readings()
    rest = session is not None and not _at_work(session, native)
    with txn(db):
        flags = session_flags(db)
        flags[session_id] = {"at": at, "by": by, "host": host, "from": now if rest else None}
        set_session_flags(db, flags)
        goalresume.drop(db, session_id)
        _restamp(ctx, session_id, now)
    return at


def unflag(ctx: Context, session_id: str, now: float) -> bool:
    """Take the session's flag off, in one transaction, its items in the stream put again unstamped: whether one
    stood."""
    db = ctx.db
    with txn(db):
        flags = session_flags(db)
        if flags.pop(session_id, None) is None:
            return False
        set_session_flags(db, flags)
        _restamp(ctx, session_id, now)
        # what still waits for its notification (`notify.policy.fall_due` passes over it under the flag): 20 s anew
        db.execute("UPDATE ha_arrivals SET seen_at = ? WHERE state = 'waiting' AND item_id IN "
                   "(SELECT id FROM items WHERE session_id = ?)", (now, session_id))
    return True


def _restamp(ctx: Context, session_id: str, now: float) -> None:
    """Every item of the session in the stream put again, in the caller's transaction, so that the store stamps it as
    the flags now stand (`store.put_item`). As the flag goes, one that the gateway answers by itself, a form's review
    or a question that Auto-approve takes, is taken in that same write, as in the engine's (`executors.ownsubmit`), so
    that it is not in its run, unstamped, until the next tick (CC-269)."""
    from agent_inbox.executors import ownsubmit  # which imports the executors that import this module
    for row in ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NOT NULL ORDER BY seq",
                              (session_id,)).fetchall():
        item = json.loads(row["data"])
        own = ownsubmit.take(ctx, item, now)
        written = put_item(ctx.db, item if own is None else own, now, ctx.tag_key)
        if own is not None:
            ownsubmit.dispatch(ctx, written)


def due(ctx: Context, native: dict, sessions: dict, now: float, gone: Callable[[str, object], bool]) -> None:
    """Each tick (`engine._tick`), after its rules of withdrawal: each flag judged by `app` and `output` (the module's
    rules), `from` kept at the first look that sees the session at rest where it ran at the press. `native` is the
    tick's own readings, those that the withdrawal judged the session's questions by, and never a newer look at the
    reader: the output that clears a flag may come with his answer at the terminal, and the question that he answered
    has then left before the flag goes, so that `_restamp` does not take it (CC-269). The flag of a session that the
    listings lack goes once `gone`, given its id and host, says that it is gone: rule 9's judgment
    (`currency.Currency._session_gone`), the one that the session's items have."""
    for session_id, entry in session_flags(ctx.db).items():
        at = entry.get("at")
        if not isinstance(at, (int, float)) or isinstance(at, bool):
            clear(ctx, session_id, "malformed", now)
            continue
        session = sessions.get(session_id)
        if session is None:
            if gone(session_id, entry.get("host")):
                clear(ctx, session_id, "unlisted", now)
            continue
        if _from_the_app(ctx.db, session_id, at):
            clear(ctx, session_id, "app", now)
            continue
        since = entry.get("from")
        since = since if isinstance(since, (int, float)) and not isinstance(since, bool) else None
        begun = getattr(_reading(session, native), "begun_at", None)
        if begun is not None and begun > at and (since is None or begun < since):
            # the record says a turn began after the press, before any look that saw the rest: its output counts
            since = _kept_from(ctx, session_id, at, begun)
        elif since is None and not _at_work(session, native):  # the turn that ran as he pressed is over
            since = _kept_from(ctx, session_id, at, now)
        if since is not None and _spoke(session, native, since):
            clear(ctx, session_id, "output", now)


def _kept_from(ctx: Context, session_id: str, at: float, now: float) -> float:
    """`from` kept as `now` on the session's entry, where the entry is still the flag of `at`; `now` returned."""
    with txn(ctx.db):
        flags = session_flags(ctx.db)
        if flags.get(session_id, {}).get("at") == at:
            flags[session_id] = {**flags[session_id], "from": now}
            set_session_flags(ctx.db, flags)
    return now


def _spoke(session, native: dict, since: float) -> bool:
    """Whether the agent of `session` has said something since `since`: by the newest message of the agent's in its
    record as the reader last read it, for a tool whose record it reads; else, and for a session of such a tool of
    which the reader holds no reading (its record not found, or listed with no path) or one that could not be read
    and holds no message of the agent's, by the listing, at work now (`_at_work`)."""
    reading = _reading(session, native) if session.tool in _READ else None
    if reading is None or (reading.state == "unknown" and reading.agent_at is None):
        # in the listing's stead a background agent is no work: one failed read must not clear a flag
        return _at_work(session, native) and session.substate != "background-work"
    asked = reading.asked if reading.state == "pending" else None
    if getattr(asked, "screen", False) is True and (getattr(asked, "asked_at", None) or 0) > since:
        return True  # a question read from the screen, whose line the transcript does not hold yet (CC-178)
    return reading.agent_at is not None and reading.agent_at > since


def _reading(session, native: dict):
    """The reading of `session` in `native`, the reader's readings; None for none."""
    found = native.get(session.id)
    return None if found is None else found[0]


def _at_work(session, native: dict) -> bool:
    """Whether `session`'s turn runs: the gateway's own Busy (`shape.fleet.busy`: a turn in the pane, a background
    workflow, agent or tool, but not a shell, a monitor or a watcher at its prompt) or `starting`, and not where its
    reading waits on him (`pending`) or says that its record's newest turn has ended (`rests`), whatever the listing,
    which may be a remote's of up to a minute ago, says."""
    from agent_inbox.shape.fleet import busy
    if not (busy(session) or session.status == "starting"):
        return False
    reading = _reading(session, native)
    return reading is None or not (reading.state == "pending" or getattr(reading, "rests", False))


def clear(ctx: Context, session_id: str, why: str, now: float) -> None:
    """The flag gone by itself, for `why`, and its record."""
    with txn(ctx.db):
        if unflag(ctx, session_id, now):
            append_audit(ctx.db, audit_body(CLEARED_OP, now, session_id=session_id, reason=why), now)
    log_event("flags.cleared", session=session_id, why=why)
    if ctx.fleet is not None:
        ctx.fleet.refresh(now)
    ctx.bus.notify()


def _from_the_app(db, session_id: str, at: float) -> bool:
    """A: whether a message or a Send again of his in the session's chat was given after `at`, past its hold and not
    undone, whatever came of it: one that failed is a row, and his act all the same."""
    rows = db.execute(
        "SELECT a.created_at, a.state, json_extract(a.payload, '$.given_at') AS given FROM answers AS a "
        "JOIN items AS i ON i.id = a.target WHERE i.session_id = ? AND a.device_id != ? "
        "AND a.op IN (SELECT value FROM json_each(?)) AND a.created_at >= ?",
        (session_id, GATEWAY_DEVICE, json.dumps(_HIS_OPS), at - 3600)).fetchall()
    from agent_inbox.clock import is_timestamp, parse_ts
    return any((parse_ts(row["given"]) if is_timestamp(row["given"]) else row["created_at"]) > at
               and row["state"] not in _NOT_PAST for row in rows)
