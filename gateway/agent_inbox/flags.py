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
written and every page hears it at once; what waits for its notification waits with the flag
(`notify.policy.fall_due`) and has its 20 s anew as it goes.

**It clears by itself** (`due`, each tick of the engine) when HE moved the session on after `at`, as soon as one of
these is seen, and never by the agent, a goal going on by itself, a doorbell, a task's notice, a schedule, another
session's line, a steward or Auto-approve; in doubt it clears, since a flag that goes too early is seen and set again
with one press, while one that stays too long hides a question in silence:

- A. an answer, a message, a Send again or a chat of his from the app into the session (`_from_the_app`): any
  device's but the gateway's own, given after `at`, past its hold, and not one that came to nothing nor Stay blocked;
- B. an act of his at its terminal (`_typed`): the session's record read forward from `place` (`readers.forward`),
  so that no line is lost behind a long turn, or from its beginning by the lines' own times where no place was kept,
  each line that is his (`his_prompt`);
- C. a dialog answered there (`_answered_there`): an item of the session that stood as a dialog on its screen
  (`stood_as_a_dialog`) closed since `at` as it left the screen, `answered_in_pane` or `question_gone`; a question in
  prose, a chat, a steward's, a message's suggested replies and a hold of pi-warden's are none (B judges those), but
  in a session whose record B cannot read (Codex) a chat is;
- D. a goal resumed there (`_resumed`): going on now in a state begun after `at`, and not going at the press or seen
  still since (`_stopped_since`), and no `/goal-resume` of the gateway's sent there since `at`.

An entry of a session that the listings lack goes as rule 9 judges it gone (`currency.Currency._session_gone`). A
record that cannot be read forward (Codex, or a session whose record the reader has not found) leaves A, C, D and his
own hand.
"""
import asyncio
import json
import math
import re
from collections.abc import Callable

from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.store import put_item, session_flags, set_session_flags, txn

CLEARED_OP = "session-flag-cleared"  # the audit's record of a flag that cleared by itself, with why
_TASKS: dict[str, asyncio.Task] = {}  # by session id: its forward read under way
# A's answers: the ops of his that move a session on, and the states of one that came to nothing or is on its way
_HIS_OPS = ("answer", "reply", "message", "resend", "chat")
_NOTHING = ("cancelled", "dropped", "refused", "undelivered", "held_unsent", "session_stopped")
_ON_ITS_WAY = ("in_hold", "held", "sending", "retrying")
_GOING = ("active",)  # D: a goal going on
_STOPPED = ("paused", "blocked", "budget_limited")  # D: a goal seen stopped, at the press or since
LATE_REPLY_S = 86400.0  # B: no send older than this at the press is looked at
SENT_WITHIN_S = 600.0  # B: a line written up to this long after the gateway typed its text there is its own
# B: the heads of what a program types into a session (agent-deck's own, agent-mail's ring, a teammate's)
_HEADS = ("[agent-deck from:", "[agent-deck msg]", "[INBOX", "[HEARTBEAT]", "[ORDER ",
          "agent-mail: peer mail is waiting", "<teammate-message", "<task-notification>", "<command-name>",
          "<local-command-", "[Request interrupted", "<system-reminder>")
_PASTED = re.compile(r"\A\s*<pasted_content[^>]*>\s*")
_LOOP = "Automated recurring loop turn"  # pi-loop's own words, in the turn that it types where it adds them
_LOOPS: dict[str, tuple[str, ...]] = {}  # B: by session id, the prompts of pi-loop's tasks there, as last seen
_OUTPUT = ("<bash-", "<local-command-")  # B: what a `!` command or a local command of his gave, in a Claude record


def flagged_at(db, session_id: object) -> float | None:
    """The moment from which the session's flag stands; None for a session with none."""
    entry = session_flags(db).get(session_id) if isinstance(session_id, str) else None
    at = None if entry is None else entry.get("at")
    return float(at) if isinstance(at, (int, float)) and not isinstance(at, bool) else None


def flag(ctx: Context, session_id: str, *, at: float, by: str | None, host: str | None, now: float) -> float:
    """Flag the session from `at`, in one transaction: its entry, which takes the place of one that stood, with where
    the reader last read its record and its goal's state, the gateway's own `/goal-resume` there dropped, and its
    items in the stream stamped. The moment returned is `at`."""
    from agent_inbox.executors import goalresume  # which imports the executors that import this module
    db, reader = ctx.db, ctx.pinative
    goals = reader.goals() if reader is not None and hasattr(reader, "goals") else {}
    place, goal = place_of(ctx, session_id), getattr(goals.get(session_id), "state", None)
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
        # what still waits for its notification (`notify.policy.fall_due` passes over it under the flag): 20 s anew
        db.execute("UPDATE ha_arrivals SET seen_at = ? WHERE state = 'waiting' AND item_id IN "
                   "(SELECT id FROM items WHERE session_id = ?)", (now, session_id))
    _LOOPS.pop(session_id, None)
    return True


def _restamp(ctx: Context, session_id: str, now: float) -> None:
    """Every item of the session in the stream put again, in the caller's transaction, so that the store stamps it as
    the flags now stand (`store.put_item`)."""
    for row in ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NOT NULL ORDER BY seq",
                              (session_id,)).fetchall():
        put_item(ctx.db, json.loads(row["data"]), now, ctx.tag_key)


def due(ctx: Context, native: dict, sessions: dict, now: float,
        gone: Callable[[str, object], bool]) -> list[asyncio.Task]:
    """Each tick (`engine._tick`): each flag judged by A, C and D at once, and by B through a read of its record
    forward, a task of its own for a session whose record the reader has read further since `place`. The flag of a
    session that the listings lack goes once `gone`, given its id and host, says that it is gone: rule 9's judgment
    (`currency.Currency._session_gone`), the one that the session's items have. The tasks begun are returned."""
    tasks = []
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
        entry = _stopped_since(ctx, session_id, entry)
        why = (_from_the_app(ctx.db, session_id, at)
               or _answered_there(ctx.db, session_id, at, chats=session.tool not in ("pi", "claude"))
               or _resumed(ctx, session_id, entry, at))
        if why is not None:
            goal = _goal(ctx, session_id) if why == "goal" else None
            clear(ctx, session_id, why, now, said_at=None if goal is None else goal.since)
            continue
        if session_id not in _TASKS and _further(ctx, session_id, entry.get("place")):
            task = _TASKS[session_id] = ctx.drain.carry(_typed(ctx, session, entry))
            task.add_done_callback(lambda _done, one=session_id: _TASKS.pop(one, None))
            tasks.append(task)
    return tasks


def clear(ctx: Context, session_id: str, why: str, now: float, *, said_at: float | None = None) -> None:
    """The flag gone by itself, for `why`, and its record; with `said_at`, the time of his line or of his goal's going
    on, what that answered closes with it (`_answered_by_him`)."""
    with txn(ctx.db):
        _answered_by_him(ctx, session_id, said_at, now)
        if unflag(ctx, session_id, now):
            append_audit(ctx.db, audit_body(CLEARED_OP, now, session_id=session_id, reason=why), now)
    log_event("flags.cleared", session=session_id, why=why)
    if ctx.fleet is not None:
        ctx.fleet.refresh(now)
    ctx.bus.notify()


def _answered_by_him(ctx: Context, session_id: str, said_at: float | None, now: float) -> None:
    """What his line at the terminal, or his goal going on, answered and only the scanner's next clean pass would
    close (C1.8's rule 3), closed now as `answered_in_pane`, in the caller's transaction: else what he flagged comes
    back as a row, though he has dealt with it, until that pass. That is the session's chat and a question in prose of
    the scanner's (a card or a page of one, by its `native.location`; no dialog, no notice), whose newest word of the
    agent's (a chat's `last_agent_at`, else its `since`) is older than `said_at`. A chat that stands for a message of
    his that did not go stays (`currency.stands_undelivered`). What the agent asked after is a row as usual."""
    from agent_inbox.clock import parse_ts
    from agent_inbox.currency import stands_undelivered
    from agent_inbox.lifecycle import close
    from agent_inbox.store import open_items
    if said_at is None:
        return
    for item in open_items(ctx.db):
        if item["asker"]["session_id"] != session_id or item["state"] != "open" or item["stream"] is None:
            continue
        chat = item["id"].startswith("chat:")
        if not chat and (item["kind"] == "notice" or stood_as_a_dialog(item)
                         or (item.get("native") or {}).get("location") is None):
            continue
        said = item["chat"].get("last_agent_at") if chat else item["since"]
        if said is None or parse_ts(said) >= said_at or (chat and stands_undelivered(ctx.db, item)):
            continue
        put_item(ctx.db, close(item, "resolved_elsewhere", "answered_in_pane", now, ctx.cfg.tz), now, ctx.tag_key)


def _from_the_app(db, session_id: str, at: float) -> str | None:
    """A: "app" where a write of his of the app into the session was given after `at` and had its effect."""
    rows = db.execute(
        "SELECT a.created_at, a.state, json_extract(a.payload, '$.given_at') AS given, "
        "json_extract(a.receipt, '$.code') AS code FROM answers AS a JOIN items AS i ON i.id = a.target "
        "WHERE i.session_id = ? AND a.device_id != ? AND a.op IN (SELECT value FROM json_each(?)) "
        "AND a.created_at >= ?", (session_id, GATEWAY_DEVICE, json.dumps(_HIS_OPS), at - 3600)).fetchall()
    from agent_inbox.clock import is_timestamp, parse_ts
    for row in rows:
        given = parse_ts(row["given"]) if is_timestamp(row["given"]) else row["created_at"]
        if given > at and row["state"] not in _NOTHING and row["state"] not in _ON_ITS_WAY and row["code"] != "stayed":
            return "app"
    return None


# C: the sources of a question that stands as a dialog on its session's screen (C1.3): a menu, a session's own call
# among them, a permission dialog, a review and a goal draft. A question in prose, a chat, a steward's, a declared
# question and a notice are none; and the closes of such a dialog that its leaving the screen makes, answered there or
# found gone by a pass that read its place clean (C1.8's rules 3 and 13).
_DIALOG_SOURCES = ("menu", "permission", "review", "goal-draft")
_LEFT_THE_SCREEN = ("answered_in_pane", "question_gone")


def stood_as_a_dialog(item: dict) -> bool:
    """Whether `item` is a question that stood as a dialog on its session's screen, which only an act at the
    terminal takes away: an item of a dialog's source (_DIALOG_SOURCES), and not one of the two items of a session's
    own call that the shaper makes of no dialog at all, whose answer is a message: a message's suggested replies and a
    hold of pi-warden's."""
    from agent_inbox.shape.suggestedask import is_suggested
    from agent_inbox.shape.wardenhold import is_hold
    return item["source"] in _DIALOG_SOURCES and not is_suggested(item) and not is_hold(item)


def _answered_there(db, session_id: str, at: float, *, chats: bool) -> str | None:
    """C: "dialog" where an item of the session that stood as a dialog on its screen (`stood_as_a_dialog`) closed
    since `at` as it left the screen, answered there or found gone (_LEFT_THE_SCREEN); and, with `chats`, for a
    session whose record B cannot read for his words (a Codex session's), a chat that closed so too."""
    for row in db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NULL AND closed_at >= ? "
                          "AND json_extract(data, '$.reason.code') IN (SELECT value FROM json_each(?))",
                          (session_id, at, json.dumps(_LEFT_THE_SCREEN))):
        item = json.loads(row["data"])
        if stood_as_a_dialog(item) or (chats and item["id"].startswith("chat:")):
            return "dialog"
    return None


def _goal(ctx: Context, session_id: str):
    """The session's goal as the reader last read it; None for none, or no reader of goals."""
    reader = ctx.pinative
    return None if reader is None or not hasattr(reader, "goals") else reader.goals().get(session_id)


def _stopped_since(ctx: Context, session_id: str, entry: dict) -> dict:
    """D's "before": the flag's entry with the newest state in which the reader has seen the goal stand still since
    the press kept on it, so that a goal that stopped only under the flag is judged as one stopped at the press. The
    entry as it now stands."""
    goal = _goal(ctx, session_id)
    if goal is None or goal.state in _GOING or goal.state == entry.get("goal"):
        return entry
    with txn(ctx.db):
        kept = session_flags(ctx.db)
        if session_id in kept:
            entry = kept[session_id] = {**kept[session_id], "goal": goal.state}
            set_session_flags(ctx.db, kept)
    return entry


def _resumed(ctx: Context, session_id: str, entry: dict, at: float) -> str | None:
    """D: "goal" where the session's goal goes on now, in a state begun after `at`, and was not going at the press
    (none, complete, or not read then: `goal` None or not in _GOING) or was seen not going since (`_stopped_since`);
    where it was not seen stopped, its state's time must be known; and no `/goal-resume` of the gateway's went there
    since `at`, whoever's it was."""
    from agent_inbox.suggested import RESUME
    goal, before = _goal(ctx, session_id), entry.get("goal")
    if goal is None or goal.state not in _GOING or before in _GOING:
        return None
    if goal.since is None and before not in _STOPPED:
        return None
    if goal.since is not None and goal.since < at:
        return None
    if ctx.db.execute("SELECT 1 FROM conductor_sends WHERE session_id = ? AND prompt = ? AND created_at >= ? LIMIT 1",
                      (session_id, RESUME, at)).fetchone():
        return None  # the gateway typed it: its own, or his from the app, which A judges by when he gave it
    return "goal"


def place_of(ctx: Context, session_id: str) -> dict | None:
    """Where the reader last read the session's record up to, in `readers.forward`'s form; None for none."""
    reader = ctx.pinative
    found = getattr(reader, "record_place", None)
    return found(session_id) if callable(found) else None


def _further(ctx: Context, session_id: str, kept: object) -> bool:
    """Whether the record is to be read forward now: the reader has read it further than `kept`, or of another
    file, or none was kept."""
    now = place_of(ctx, session_id)
    if not isinstance(kept, dict):
        return now is not None
    return now is not None and (now.get("file") != kept.get("file") or now.get("at", 0) > kept.get("at", 0))


async def _typed(ctx: Context, session, entry: dict) -> None:
    """B, by a task: the session's record read forward from the kept place; where a line is his act, the flag
    clears; else the place after what was read is kept. A record that is another file now, and one of which no place
    was kept at the press (its host away, the session stopped), is read from its beginning, by the lines' own times:
    a line with none counts there for nothing."""
    from agent_inbox.readers import forward
    session_id, kept = session.id, entry.get("place")
    try:
        chunk = await forward.read(ctx, session, kept) if isinstance(kept, dict) else None
        timed = chunk is None
        if chunk is None:  # from its beginning
            end = await forward.read(ctx, session, None)
            chunk = None if end is None else await forward.read(ctx, session, {"file": end.file, "at": 0})
        if chunk is None:
            return
        sent = _sent(ctx.db, session_id, entry["at"])
        pi = session.tool == "pi"
        loops, ours = (_loops(session_id, chunk.lines), _ours(ctx.db, session_id)) if pi else ((), ())
        his = [line for line in chunk.lines
               if his_prompt(session.tool, line, entry["at"], sent, loops, timed=timed, ours=ours)]
        if his:
            if flagged_at(ctx.db, session_id) == entry["at"]:  # not a flag set again while the record was read
                said = [at for line in his if (at := _said_at(session.tool, line)) is not None]
                clear(ctx, session_id, "typed", ctx.clock.now(), said_at=said[-1] if said else None)
            return
        with txn(ctx.db):
            flags = session_flags(ctx.db)
            if session_id in flags and flags[session_id].get("at") == entry["at"]:
                flags[session_id] = {**flags[session_id], "place": forward.place(chunk)}
                set_session_flags(ctx.db, flags)
    except Exception as error:  # a read that fails is the next tick's
        log_event("flags.read_failed", session=session_id, error=type(error).__name__.lower())


def _sent(db, session_id: str, at: float) -> list[tuple]:
    """The gateway's sends that a line written after `at` may be of, each `(time, text)`; and of his words that went
    into a Pi session's work, which Pi writes once it takes them, hours later maybe (CC-235), the time too until which
    they may be written: any while Pi has them queued, else SENT_WITHIN_S after they were taken."""
    from agent_inbox.executors import conductor
    out = []
    for row in db.execute("SELECT created_at, prompt, state, baseline FROM conductor_sends WHERE session_id = ? AND "
                          "created_at >= ? ORDER BY created_at", (session_id, at - LATE_REPLY_S)):
        state = conductor._state_of(row)
        if conductor._INTO in state and row["state"] != "held":
            waits = row["state"] == "sent" and conductor._waits(state)
            out.append((row["created_at"], row["prompt"],
                        math.inf if waits else state[conductor._INTO] + SENT_WITHIN_S))
        elif row["created_at"] >= at - SENT_WITHIN_S:
            out.append((row["created_at"], row["prompt"]))
    return out


def his_prompt(tool: str | None, line: object, at: float, sent: list[tuple], loops: tuple = (), *,
               timed: bool = False, ours: object = ()) -> bool:
    """Whether `line`, one of a session's record, is an act of his after `at` (B): a question of pi-ask-user's that
    he answered in its dialog (`_answered_in_its_pane`), and not one of `ours`; or a prompt of his, by the tool's own word of whose a line
    is (`_pi`, `_claude`), the output of a `!` command or a local command of his among them (_OUTPUT), and then by
    its words, which are no program's: not a turn of pi-loop's (`loops`, the prompts of its tasks) nor
    `_his_words`'. A line that the gateway typed there is matched by `sent`, its sends' times and texts, each taken
    once. With `timed`, a line with no time of its own is none."""
    try:
        entry = json.loads(line)
    except (ValueError, TypeError, RecursionError):
        return False
    if not isinstance(entry, dict):
        return False
    if tool == "pi" and _answered_in_its_pane(entry, at):
        return entry["message"].get("toolCallId") not in ours
    found = _pi(entry) if tool == "pi" else _claude(entry) if tool == "claude" else None
    if found is None:
        return False
    text, when = found
    if (when is None and timed) or (when is not None and when < at):
        return False
    if tool == "claude" and entry.get("turnOrigin") == "human" and text.lstrip().startswith(_OUTPUT):
        return True
    if any(text.strip().startswith(one) for one in loops):
        return False
    return _his_words(text, sent, when)


def _said_at(tool: str | None, line: object) -> float | None:
    """When a line that is his act (`his_prompt`) was written, by its own time; None where it has none, and for what a
    command of his gave (_OUTPUT), which is no word to the agent and answers nothing."""
    entry = json.loads(line)
    message = entry.get("message") if isinstance(entry.get("message"), dict) else {}
    if tool == "pi" and message.get("role") == "toolResult":
        stamp = message.get("timestamp")
        return stamp / 1000 if isinstance(stamp, (int, float)) and not isinstance(stamp, bool) else _when(entry)
    found = _pi(entry) if tool == "pi" else _claude(entry)
    if found is None or (tool == "claude" and found[0].lstrip().startswith(_OUTPUT)):
        return None
    return found[1]


def _loops(session_id: str, lines: list) -> tuple[str, ...]:
    """The prompts of pi-loop's tasks in the session, by the newest of its own entries `loop-task` among `lines`
    (`data.tasks[].spec.prompt`), which it writes as it types a turn; where `lines` hold none, the last seen."""
    for line in reversed(lines):
        if b"loop-task" not in (line if isinstance(line, bytes) else str(line).encode())[:400]:
            continue
        try:
            entry = json.loads(line)
            if entry.get("customType") == "loop-task":
                _LOOPS[session_id] = tuple(prompt for task in entry["data"]["tasks"]
                                           if (prompt := task["spec"].get("prompt", "").strip()))
                break
        except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
            continue
    return _LOOPS.get(session_id, ())


def _ours(db, session_id: str) -> set:
    """The calls of the session's questions that the app answered, whatever its answer's time: the gateway types
    such an answer into pi-ask-user's dialog where its bridge is off, and the result then carries no `inbox`. An
    answer that came to nothing typed nothing."""
    return {row[0] for row in db.execute(
        "SELECT json_extract(i.data, '$.native.tool_use_id') FROM answers AS a JOIN items AS i ON i.id = a.target "
        "WHERE i.session_id = ? AND a.state NOT IN (SELECT value FROM json_each(?))",
        (session_id, json.dumps(_NOTHING))) if row[0] is not None}


def _answered_in_its_pane(entry: dict, at: float) -> bool:
    """Whether a Pi record's line is the result of a question of pi-ask-user's answered after `at` in its dialog at
    the terminal: not cancelled, as one whose own time ran out is, nor answered through its bridge, from the app,
    whose result carries `inbox`. So a dialog that he answers before any round of the reader saw it counts too."""
    message = entry.get("message")
    if entry.get("type") != "message" or not isinstance(message, dict) or message.get("role") != "toolResult" \
            or message.get("toolName") != "ask_user":
        return False
    details, stamp = message.get("details"), message.get("timestamp")
    when = stamp / 1000 if isinstance(stamp, (int, float)) and not isinstance(stamp, bool) else _when(entry)
    return (isinstance(details, dict) and details.get("cancelled") is False and details.get("inbox") is None
            and when is not None and when >= at)


def _pi(entry: dict) -> tuple[str, float | None] | None:
    """A Pi record's prompt of the user's, its text and its time: a `message` entry of the role `user`. What
    programs send comes as `custom_message`, never so; his quick replies and the prompts that his `/goal` commands
    make are his too."""
    message = entry.get("message")
    if entry.get("type") != "message" or not isinstance(message, dict) or message.get("role") != "user":
        return None
    stamp = message.get("timestamp")
    when = stamp / 1000 if isinstance(stamp, (int, float)) and not isinstance(stamp, bool) else _when(entry)
    return _text(message.get("content")), when


def _claude(entry: dict) -> tuple[str, float | None] | None:
    """A Claude transcript's prompt of his, its text and its time: a `user` line of no sidechain, no meta, no
    summary and no tool's result, whose `origin.kind` or `turnOrigin` is `human`, whatever its `promptSource` (typed,
    queued, a suggestion accepted); or an `attachment` of the type `queued_command`, a line typed in mid-turn, with
    `humanTurn` true and `commandMode` `prompt`. A Claude Code that marks whose a line is (`_marks`) writes those
    marks on his lines and none on another's, a teammate's, an agent's message or a line of the team's inbox, so a
    line of its with no mark is no prompt of his (seen on 2.1.354's own record, 2026-12-23: 30 such lines in its
    last 40 MB, none his). A line of an older version, which writes no marks, is his where its `promptSource`, if
    any, is `typed`, and then by its words alone (`_his_words`)."""
    if entry.get("isSidechain") is True or entry.get("isMeta") is True or entry.get("isCompactSummary") is True:
        return None
    marks = _marks(entry.get("version"))
    if entry.get("type") == "attachment":
        queued = entry.get("attachment")
        if not isinstance(queued, dict) or queued.get("type") != "queued_command" or queued.get("humanTurn") is False \
                or queued.get("commandMode", "prompt") != "prompt" or not isinstance(queued.get("prompt"), str) \
                or (marks and queued.get("humanTurn") is not True):
            return None
        return queued["prompt"], _when(entry)
    message = entry.get("message")
    if entry.get("type") != "user" or not isinstance(message, dict):
        return None
    content = message.get("content")
    if isinstance(content, list) and any(isinstance(one, dict) and one.get("type") == "tool_result" for one in content):
        return None
    origin = entry.get("origin")
    if isinstance(origin, dict) and origin.get("kind") != "human":
        return None
    if isinstance(origin, dict) or entry.get("turnOrigin") == "human":
        return _text(content), _when(entry)
    if marks or ("promptSource" in entry and entry.get("promptSource") != "typed"):
        return None
    return _text(content), _when(entry)


# The first Claude Code that marks whose a line of its transcript is (`origin`, `promptSource`, a queued line's
# `humanTurn`): agent-deck's fixtures of 2.1.280 have them.
MARKS_SINCE = (2, 1, 280)


def _marks(version: object) -> bool:
    """Whether a transcript line of the Claude Code `version` marks whose it is (MARKS_SINCE); false for a line with
    no version in a form that can be read."""
    found = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", version) if isinstance(version, str) else None
    return found is not None and tuple(int(part) for part in found.groups()) >= MARKS_SINCE


def _text(content: object) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(one["text"] for one in content if isinstance(one, dict) and isinstance(one.get("text"), str))
    return ""


def _when(entry: dict) -> float | None:
    from agent_inbox.clock import zoned_seconds
    return zoned_seconds(entry.get("timestamp"))


def _his_words(text: str, sent: list[tuple], when: float | None) -> bool:
    """Whether `text`, of a line of the time `when`, is his, by its words: a leading `<pasted_content>` taken off,
    none of the heads of what a program types (_HEADS), no turn of pi-loop's with its own words (_LOOP, wherever
    they stand), and not a text that the gateway typed there near that time (`sent`: from 5 s before its send to
    SENT_WITHIN_S after, or to the time that it gives, each taken once), as a Pi session writes it at the least
    (`conductor.same_words`). An empty text is none."""
    from agent_inbox.executors.conductor import same_words
    words = _PASTED.sub("", text).strip()
    if not words or words.startswith(_HEADS) or _LOOP in words:
        return False
    for number, (given, one, *until) in enumerate(sent):
        near = when is None or given - 5 <= when <= (until[0] if until else given + SENT_WITHIN_S)
        if near and one.strip() and (words.startswith(one.strip()) or same_words(words, one, "pi")):
            del sent[number]
            return False
    return True
