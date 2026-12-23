"""A paused goal resumed after its reply (CC-234; John's J264 of 2026-12-22: "submitting that text should also, as a
second message afterward, send the text `/goal-resume` as a second follow-up submission"): pi-goal-x's command, sent
into a Pi session once the turn of the reply has ended.

**Why after that turn.** pi-warden judges a held call that is tried again by the user's newest prompt, which must be
the reply when the agent tries the call in the reply's own turn. `/goal-resume <reply>` in one line was measured on a
real Pi with a slow `input` hook, as John's sessions have one: the goal's own turn came first in 26 runs of 26.

**Kept** (`keep`): one entry a session in meta's GOAL_RESUMES, `{item, session, after, at, tries, typed_at}`,
`typed_at` the time of its last try, and nothing else, so that a gateway rolled back ignores it: after a reply of a
message's poll that went or is uncertain (`executors.suggestedsend`), and after an Approve or his own words of a call
that pi-warden held, which the record showed (`executors.wardensteer`), where the record said, as it was typed, that
the session's goal was paused or blocked. A later one of the same session takes the entry's place, its text `after`.

**At once** (CC-235; `keep`'s `early`): where the record has shown the reply, `/goal-resume` goes into its turn, which
is at work, by Pi's own editor (`conductor._into_editor`), under the session's lock with the look again: the goal
still paused or blocked, the reply the user's newest message, and its turn not ended. pi-goal-x then goes on by
itself as that turn ends. It was measured to work each time and to leave the turn whole; nothing is judged of it, and
the entry stays as it is, so that what follows makes up for one that did not go.

**At each tick** (`due`), by what the reader keeps of the session, in this order (`judged`): its goal neither
paused nor blocked, the entry goes and nothing is typed (he or the agent resumed it); the session halted or no
longer listed, it goes; a question stands, the turn has not ended (the newest message the assistant's, ended `stop`;
one that ended in `error` or `length` is none, as Pi tries again by itself), it ended under SETTLE_S ago, or the
record does not show `after` yet: not now; the newest message of the user's not `after`: he took over, it goes. A
message is `after` where it begins with it, both stripped, since an extension may add to a typed line. Else
`/goal-resume` is sent by the direct route, op SEND_OP, as a command, the same look again under the session's lock,
and known by a new continuation event of the goal's in the record within CONFIRM_S (`resumed`). Not known, it goes
again AGAIN_S after the last, TRIES times in all: on a goal that runs the command only prints a notice. A try that
the look under the lock or the route refused typed nothing and is not counted; the next waits AGAIN_S all the same.

Measured on a real Pi (1.10.0, pi-goal-x 0.37.1 and 0.39.4, pi-warden): a `/goal-resume` typed from just before the
turn's last answer is recorded until a slow `agent_end` hook has run is taken, said and lost, 36 runs of 36, hence
SETTLE_S, and Pi at work by its editor refuses one while the record says that the turn is over; only the continuation
event proves one, not the goal's file nor the screen; and a second one set the goal going in each of those runs, where
an unneeded one did no harm.

**Over**: TRIES sends, or LAST_S since the entry was kept. The item's reason is then `not_done`, its line
`vocab.RESUME_NOT_DONE`'s, with its one notification on each carrier: Home Assistant's line, and for web push,
whose card the item's close stamped, that stamp taken off so that its close is dealt with again (`not_done`).
Success says nothing anywhere (J261).

**Limits**, known and left: `/goal-resume` goes even where the agent ends the reply's turn with a question in its
own prose, since J264 asks for it at once after the reply; and with two open goals and none focused it opens
pi-goal-x's chooser, which stays.
"""
import asyncio
import json

from agent_inbox.context import Context
from agent_inbox.executors import conductor
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.scanstate import HERA
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape import escapes
from agent_inbox.shape.fleet import halted
from agent_inbox.store import get_item, meta_get, meta_set, put_item, txn
from agent_inbox.suggested import RESUMABLE, RESUME, SEND_OP
from agent_inbox.vocab import RESUME_NOT_DONE

GOAL_RESUMES = "goal_resumes"  # meta's key: the entries, one a session at the most
TRIES = 3
SETTLE_S = 10.0  # how long after the turn's last answer, by its own time in the record, the command may go
CONFIRM_S = 30.0  # how long the record is read for the goal's continuation after a send
AGAIN_S = 30.0  # and how long after a try the next may go
EVERY_S = 1.0
LAST_S = 6 * 3600.0  # how long an entry is kept at the most
GOES, WAITS = "goes", "waits"
_TASKS: dict[str, asyncio.Task] = {}


def kept_goals(ctx: Context) -> dict:
    """The goals that the reader keeps, by session id (`readers.pinative.PiNative.goals`); none without that reader."""
    return ctx.pinative.goals() if hasattr(ctx.pinative, "goals") else {}


def goal_of(ctx: Context, session: Session, reading: pinative.Reading) -> object:
    """The session's goal: as its record read now tells it, else as the reader keeps it."""
    return reading.goal if reading.told is not None else kept_goals(ctx).get(session.id)


def delivered(said: str | None, text: str) -> bool:
    """Whether `said`, a message of the user's in the record, is `text` as delivered: it begins with it, both
    stripped (Pi trims the outer spaces of a line, and pi-dynamic-workflows adds to one that names a workflow)."""
    return said is not None and conductor.same_words(said, text, "pi")


def keep(ctx: Context, item_id: str, session: Session, after: str, goal: object, now: float, *, early: bool) -> None:
    """The entry of a Pi session whose goal `goal` was paused or blocked when `after` was typed for the item
    `item_id`, in place of any of the session's (the module's "Kept"); nothing for any other. With `early`, where the
    record has shown `after`, `/goal-resume` goes at once (the module's "At once")."""
    if session.tool != "pi" or getattr(goal, "state", None) not in RESUMABLE:
        return
    entry = {"item": item_id, "session": session.id, "after": after, "at": now, "tries": 0, "typed_at": None}
    with txn(ctx.db):
        _write(ctx.db, [*(one for one in _kept(ctx.db) if one["session"] != session.id), entry])
    if early and session.id not in _TASKS:
        _begin(ctx, entry, early=True)


def _kept(db) -> list[dict]:
    try:
        kept = json.loads(meta_get(db, GOAL_RESUMES) or "[]")
    except ValueError:
        return []
    return [one for one in kept if isinstance(one, dict) and isinstance(one.get("session"), str)
            and isinstance(one.get("after"), str)] if isinstance(kept, list) else []


def _write(db, kept: list[dict]) -> None:
    meta_set(db, GOAL_RESUMES, json.dumps(kept, separators=(",", ":")))


def _changed(db, entry: dict, **changes: object) -> None:
    """The entry `entry` changed by `changes`, or gone where there are none, in a transaction of its own; nothing
    where a later one took its place meanwhile."""
    same = (entry["session"], entry["item"], entry["at"])
    with txn(db):
        _write(db, [one if (one["session"], one.get("item"), one.get("at")) != same else {**one, **changes}
                    for one in _kept(db) if changes or (one["session"], one.get("item"), one.get("at")) != same])


def judged(entry: dict, session: Session | None, reading: pinative.Reading | None, goal: object,
           now: float, *, early: bool = False) -> str | None:
    """GOES, WAITS, or None where `/goal-resume` may go now (the module's "At each tick"), or, `early`, into the
    reply's own turn while that is at work (its "At once")."""
    if getattr(goal, "state", None) not in RESUMABLE or session is None or halted(session):
        return GOES
    if reading is None or reading.state != "none" or reading.opening is not None or reading.said is None \
            or (reading.ended is not None if early else reading.ended is None or now - reading.ended < SETTLE_S):
        return WAITS
    return None if delivered(reading.said, entry["after"]) else GOES


def due(ctx: Context, native: dict, sessions: dict, now: float) -> list[asyncio.Task]:
    """Each tick (`engine._tick`): each entry judged by the reader's reading of its session (`judged`), dropped,
    ended as over, left, or tried by a task of its own (`_try`). The tasks begun are returned."""
    tasks = []
    goals = kept_goals(ctx)
    for entry in _kept(ctx.db):
        session_id = entry["session"]
        if session_id in _TASKS:
            continue
        why = judged(entry, sessions.get(session_id), native.get(session_id, (None, 0.0))[0], goals.get(session_id),
                     now)
        if why == GOES:
            _changed(ctx.db, entry)
        elif now - entry["at"] >= LAST_S or (entry["tries"] >= TRIES and now - entry["typed_at"] >= AGAIN_S):
            _changed(ctx.db, entry)
            not_done(ctx, entry["item"], "tries" if entry["tries"] >= TRIES else "expired", now)
        elif why is None and (entry["typed_at"] is None or now - entry["typed_at"] >= AGAIN_S):
            tasks.append(_begin(ctx, entry))
    return tasks


def _begin(ctx: Context, entry: dict, *, early: bool = False) -> asyncio.Task:
    task = _TASKS[entry["session"]] = ctx.drain.carry(_try(ctx, entry, early))
    task.add_done_callback(lambda _done: _TASKS.pop(entry["session"], None))
    return task


async def _try(ctx: Context, entry: dict, early: bool) -> None:
    """One send of the entry's `/goal-resume`, with the look again under the session's lock (`judged`), and its
    proof (`resumed`); of an `early` one nothing more is asked, and it is not counted."""
    try:
        session = None if ctx.catalog is None else ctx.catalog.session(entry["session"])
        if session is None:
            return
        destination, since = _destination(ctx, session), []

        async def before(current: Session) -> str | None:
            reading, _ = await read_now(ctx, current, destination)
            if judged(entry, current, reading, goal_of(ctx, current, reading), ctx.clock.now(),
                      early=early) is not None:
                return "changed"
            since.append(reading.event)
            return None

        sent = await conductor.send(ctx, session, RESUME, chat_id=f"chat:{session.id}", op=SEND_OP,
                                    item_id=entry["item"], device_id=GATEWAY_DEVICE, before=before)
        if early:
            return
        if sent["state"] == "refused" or not since:  # nothing typed: not counted
            _changed(ctx.db, entry, typed_at=ctx.clock.now())
            return
        _changed(ctx.db, entry, tries=entry["tries"] + 1, typed_at=ctx.clock.now())
        if await resumed(ctx, session, destination, since[0]):
            _changed(ctx.db, entry)  # known: nothing more, and nothing said
    except Exception as error:
        log_event("goalresume.failed", session=entry["session"], error=type(error).__name__.lower())


async def resumed(ctx: Context, session: Session, destination: str | None, since: str | None) -> bool:
    """Whether the session's record shows a continuation event of its goal (`Reading.event`) other than `since`, the
    newest before the send, within CONFIRM_S, read every EVERY_S: how `/goal-resume`, which writes no prompt, is
    known to have been taken. For the poll's reply that is the command alone too (`executors.suggestedsend`)."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    while True:
        reading, _ = await read_now(ctx, session, destination)
        if reading.event is not None and reading.event != since:
            return True
        if loop.time() - began >= CONFIRM_S:
            return False
        await asyncio.sleep(EVERY_S)


async def read_now(ctx: Context, session: Session, destination: str | None):
    from agent_inbox.executors.native import read_now as read  # the executor of a session's own question
    return await read(ctx, session, destination)


def _destination(ctx: Context, session: Session) -> str | None:
    """Where ssh reaches a session of another host, None for hera's (`executors.native._terminal`'s rule)."""
    if session.host == HERA:
        return None
    destination = ctx.catalog.destination(session.host)
    return destination if destination is not None and pinative.DESTINATION.fullmatch(destination) else None


def not_done(ctx: Context, item_id: str, why: str, now: float) -> None:
    """The answered item `item_id` closed again `not_done`, its line RESUME_NOT_DONE's `why`, and its one notification
    on each carrier (the module's "Over")."""
    with txn(ctx.db):
        stored = get_item(ctx.db, item_id)
        if stored is None or stored["stream"] is not None:
            return
        reach = escapes.reach(ctx.db, ctx.catalog, stored["asker"]["session_id"])
        item = put_item(ctx.db, close(stored, stored["state"], "not_done", now, ctx.cfg.tz, reach=reach,
                                      reason=RESUME_NOT_DONE[why]), now, ctx.tag_key)
        ctx.db.execute("UPDATE push_cards SET closed_at = NULL WHERE item_id = ?", (item_id,))
        if ctx.notifier is not None and ctx.notifier.ha_on():
            ctx.notifier.send_line(item["tag"], "withdrawn", now)
    log_event("goalresume.not_done", item=item_id, why=why)
    ctx.bus.notify()
