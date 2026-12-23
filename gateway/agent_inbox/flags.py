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

**It clears by itself** (`due`, each tick of the engine) when HE moved the session on after `at`, as soon as one of
these is seen, and never by the agent, a goal going on by itself, a doorbell, a task's notice, a schedule, another
session's line, a steward or Auto-approve; in doubt it clears, since a flag that goes too early is seen and set again
with one press, while one that stays too long hides a question in silence:

- A. an answer, a message, a Send again or a chat of his from the app into the session (`_from_the_app`): any
  device's but the gateway's own, given after `at`, past its hold, and not one that came to nothing nor Stay blocked;
- B. a message that he typed at its terminal (`_typed`): the session's record read forward from `place`
  (`readers.forward`), so that no line is lost behind a long turn, each line whose prompt is his (`his_prompt`);
- C. a dialog answered there (`_answered_there`): an item of the session that stood as a dialog on its screen
  (`stood_as_a_dialog`) closed since `at` as it left the screen, `answered_in_pane` or `question_gone`; a question in
  prose, a chat, a steward's, a message's suggested replies and a hold of pi-warden's are none (B judges those);
- D. a goal resumed there (`_resumed`): paused or blocked at the press, going on since, and no `/goal-resume` of the
  gateway's sent there since `at`.

An entry of a session that its host's listing, got, lists no more goes. A record that cannot be read forward (Codex,
or a session whose record the reader has not found) leaves A, C, D and his own hand.
"""
import asyncio
import json
import re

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
_STOPPED = ("paused", "blocked", "budget_limited")  # D: a goal stopped, at the press
SENT_WITHIN_S = 600.0  # B: a line that the gateway typed there this long before is its own, not his
# B: the heads of what a program types into a session (agent-deck's own, agent-mail's ring, a teammate's)
_HEADS = ("[agent-deck from:", "[agent-deck msg]", "[INBOX", "[HEARTBEAT]", "[ORDER ",
          "agent-mail: peer mail is waiting", "<teammate-message", "<task-notification>", "<command-name>",
          "<local-command-", "[Request interrupted", "<system-reminder>")
_PASTED = re.compile(r"\A\s*<pasted_content[^>]*>\s*")
_LOOP = "Automated recurring loop turn"  # pi-loop's own words, at the end of the turn it types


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
    return True


def _restamp(ctx: Context, session_id: str, now: float) -> None:
    """Every item of the session in the stream put again, in the caller's transaction, so that the store stamps it as
    the flags now stand (`store.put_item`)."""
    for row in ctx.db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NOT NULL ORDER BY seq",
                              (session_id,)).fetchall():
        put_item(ctx.db, json.loads(row["data"]), now, ctx.tag_key)


def due(ctx: Context, native: dict, sessions: dict, now: float) -> list[asyncio.Task]:
    """Each tick (`engine._tick`): each flag judged by A, C and D at once, and by B through a read of its record
    forward, a task of its own for a session whose record the reader has read further since `place`. The flags of
    sessions that a listing got lists no more go. The tasks begun are returned."""
    tasks = []
    for session_id, entry in session_flags(ctx.db).items():
        at = entry.get("at")
        if not isinstance(at, (int, float)) or isinstance(at, bool):
            clear(ctx, session_id, "malformed", now)
            continue
        session = sessions.get(session_id)
        if session is None:
            if ctx.catalog is not None and not _away(ctx, entry.get("host")):
                clear(ctx, session_id, "unlisted", now)
            continue
        why = (_from_the_app(ctx.db, session_id, at) or _answered_there(ctx.db, session_id, at)
               or _resumed(ctx, session_id, entry, at))
        if why is not None:
            clear(ctx, session_id, why, now)
            continue
        if session_id not in _TASKS and _further(ctx, session_id, entry.get("place")):
            task = _TASKS[session_id] = ctx.drain.carry(_typed(ctx, session, entry))
            task.add_done_callback(lambda _done, one=session_id: _TASKS.pop(one, None))
            tasks.append(task)
    return tasks


def clear(ctx: Context, session_id: str, why: str, now: float) -> None:
    """The flag gone by itself, for `why`, and its record."""
    with txn(ctx.db):
        if unflag(ctx, session_id, now):
            append_audit(ctx.db, audit_body(CLEARED_OP, now, session_id=session_id, reason=why), now)
    log_event("flags.cleared", session=session_id, why=why)
    if ctx.fleet is not None:
        ctx.fleet.refresh(now)
    ctx.bus.notify()


def _away(ctx: Context, host: object) -> bool:
    """Whether `host`'s listing says nothing of a session that it lacks: none was got yet, or the last failed."""
    state = ctx.catalog.hosts().get(host)
    return state is None or not state.reachable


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


def _answered_there(db, session_id: str, at: float) -> str | None:
    """C: "dialog" where an item of the session that stood as a dialog on its screen (`stood_as_a_dialog`) closed
    since `at` as it left the screen, answered there or found gone (_LEFT_THE_SCREEN)."""
    for row in db.execute("SELECT data FROM items WHERE session_id = ? AND stream IS NULL AND closed_at >= ? "
                          "AND json_extract(data, '$.reason.code') IN (SELECT value FROM json_each(?))",
                          (session_id, at, json.dumps(_LEFT_THE_SCREEN))):
        if stood_as_a_dialog(json.loads(row["data"])):
            return "dialog"
    return None


def _resumed(ctx: Context, session_id: str, entry: dict, at: float) -> str | None:
    """D: "goal" where the session's goal was stopped at the press and goes on now, in a state begun after `at`,
    and no `/goal-resume` of the gateway's went there since `at`."""
    from agent_inbox.suggested import RESUME
    reader = ctx.pinative
    goal = None if reader is None or not hasattr(reader, "goals") else reader.goals().get(session_id)
    if entry.get("goal") not in _STOPPED or goal is None or goal.state not in _GOING:
        return None
    if goal.since is not None and goal.since < at:
        return None
    if ctx.db.execute("SELECT 1 FROM conductor_sends WHERE session_id = ? AND device_id = ? AND prompt = ? "
                      "AND created_at >= ? LIMIT 1", (session_id, GATEWAY_DEVICE, RESUME, at)).fetchone():
        return None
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
    """B, by a task: the session's record read forward from the kept place; where a line is his prompt, the flag
    clears; else the place after what was read is kept. A record that is another file now is read from its
    beginning, and a kept place that is none from where the record ends now."""
    from agent_inbox.readers import forward
    session_id, kept = session.id, entry.get("place")
    try:
        chunk = await forward.read(ctx, session, kept if isinstance(kept, dict) else None)
        if chunk is None and isinstance(kept, dict):  # another file: from its beginning
            end = await forward.read(ctx, session, None)
            chunk = None if end is None else await forward.read(ctx, session, {"file": end.file, "at": 0})
        if chunk is None:
            return
        sent = [row["prompt"] for row in ctx.db.execute(
            "SELECT prompt FROM conductor_sends WHERE session_id = ? AND created_at >= ? ORDER BY created_at",
            (session_id, entry["at"] - SENT_WITHIN_S))]
        if any(his_prompt(session.tool, line, entry["at"], sent) for line in chunk.lines):
            clear(ctx, session_id, "typed", ctx.clock.now())
            return
        with txn(ctx.db):
            flags = session_flags(ctx.db)
            if session_id in flags and flags[session_id].get("at") == entry["at"]:
                flags[session_id] = {**flags[session_id], "place": forward.place(chunk)}
                set_session_flags(ctx.db, flags)
    except Exception as error:  # a read that fails is the next tick's
        log_event("flags.read_failed", session=session_id, error=type(error).__name__.lower())


def his_prompt(tool: str | None, line: object, at: float, sent: list[str]) -> bool:
    """Whether `line`, one of a session's record, is a prompt of his given after `at` (B): by the tool's own word of
    whose a line is (`_pi`, `_claude`), and then by its words, which are no program's (`_his_words`). A line that the
    gateway typed there is matched by `sent`, its texts, each taken once."""
    try:
        entry = json.loads(line)
    except (ValueError, TypeError, RecursionError):
        return False
    if not isinstance(entry, dict):
        return False
    found = _pi(entry) if tool == "pi" else _claude(entry) if tool == "claude" else None
    if found is None:
        return False
    text, when = found
    if when is not None and when < at:
        return False
    return _his_words(text, sent)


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
    summary and no tool's result, whose `origin.kind` is `human` and whose `promptSource`, where it has one, is
    `typed`; or an `attachment` of the type `queued_command`, a line typed in mid-turn, with `humanTurn` true and
    `commandMode` `prompt`. A Claude Code that marks whose a line is (`_marks`) writes those marks on his lines and
    none on another's, a teammate's, an agent's message or a line of the team's inbox, so a line of its with no mark
    is no prompt of his (seen on 2.1.354's own record, 2026-12-23: 30 such lines in its last 40 MB, none his). A
    line of an older version, which writes no marks, is judged by its words alone (`_his_words`)."""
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
    if marks and not isinstance(origin, dict):
        return None
    if "promptSource" in entry and entry.get("promptSource") != "typed":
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


def _his_words(text: str, sent: list[str]) -> bool:
    """Whether `text` is his, by its words: a leading `<pasted_content>` taken off, none of the heads of what a
    program types (_HEADS), not pi-loop's turn, and not a text that the gateway typed there (`sent`, each taken
    once). An empty text is none."""
    words = _PASTED.sub("", text).strip()
    if not words or words.startswith(_HEADS) or _LOOP in words[-200:]:
        return False
    for number, one in enumerate(sent):
        if one.strip() and words.startswith(one.strip()):
            del sent[number]
            return False
    return True
