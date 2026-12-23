"""A flag on a session (John's J272 of 2026-12-23, CC-248): "I don't want to see any notifications about it again in
Agent Inbox until I have dealt with it at the computer. [...] The only way that the flag clears is if the session
advances forward because of my interactions with it back at home."

**Kept**: one entry a session in meta's `store.SESSION_FLAGS`, `{at, by, host, place, goal}`: `at` the moment from
which it stands (the time that he gave the press, so that an answer of his still in its hold then does not clear it),
`by` the device, `host` the session's host, `place` where the session's record was read up to at the press
(`readers.forward`'s form), and `goal` the session's goal's state then. No text. A gateway rolled back passes over
the key.

**While it stands** every item of the session in the stream is stamped `asker.flagged` by the store
(`store.put_item`), and so is no row, is counted nowhere and notifies nobody (`lifecycle.unlisted`); its cards on a
phone are taken away as an item's that left (`notify.policy.closed`). Nothing of it is closed: each keeps its state,
its answer and its whole life. Auto-approve takes nothing there and the gateway submits no review there
(`executors.ownsubmit.approving`, `take`); no `/goal-resume` of the gateway's is sent there (`executors.goalresume`).

**Setting and clearing** (`flag`, `unflag`) put the session's items in the stream again, so that their stamp is
written and every page hears it at once.
"""
import json

from agent_inbox.context import Context
from agent_inbox.store import put_item, session_flags, set_session_flags, txn


def flagged_at(db, session_id: object) -> float | None:
    """The moment from which the session's flag stands; None for a session with none."""
    entry = session_flags(db).get(session_id) if isinstance(session_id, str) else None
    at = None if entry is None else entry.get("at")
    return float(at) if isinstance(at, (int, float)) and not isinstance(at, bool) else None


def flag(ctx: Context, session_id: str, *, at: float, by: str | None, host: str | None, now: float,
         place: dict | None = None, goal: str | None = None) -> float:
    """Flag the session from `at`, in one transaction: its entry, which takes the place of one that stood, the
    gateway's own `/goal-resume` there dropped, and its items in the stream stamped. The moment returned is `at`."""
    from agent_inbox.executors import goalresume  # which imports the executors that import this module
    db = ctx.db
    with txn(db):
        flags = session_flags(db)
        flags[session_id] = {"at": at, "by": by, "host": host, "place": place, "goal": goal}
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
    return True


def _restamp(ctx: Context, session_id: str, now: float) -> None:
    """Every item of the session in the stream put again, in the caller's transaction, so that the store stamps it as
    the flags now stand (`store.put_item`)."""
    for row in ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NOT NULL ORDER BY seq",
                              (session_id,)).fetchall():
        put_item(ctx.db, json.loads(row["data"]), now, ctx.tag_key)
