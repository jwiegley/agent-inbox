"""A paused goal resumed after its reply (CC-234; John's J264 of 2026-12-22: "submitting that text should also, as a
second message afterward, send the text `/goal-resume` as a second follow-up submission"): pi-goal-x's command, sent
into a Pi session once the turn of the reply has ended. And after every other answer of his since CC-247 (his J271 of
2026-12-23: "If I ever answer a question in a session, and after answering the question, the goal was paused before and
still is paused after in that turn, then automatically send the goal resume statement").

**Which answers** (CC-247): each to a question of a Pi session that is given in the Inbox, by him or by Auto-approve,
and that the record then shows, where the goal was paused or blocked as it went (`resumable`):

- to a call of the session's own, whatever its kind and however it is carried, a skip and his own words among them
  (`executors.native._write`, which sees every one, told what the answer's first read of the record said: `seen`,
  `answered`), and one that the question bridge's record proves late (`executors.direct.reconcile`);
- a reply of a message's poll, or his own words there (`executors.suggestedsend`), and any answer to a call that
  pi-warden held, a Decline too (`executors.wardensteer`), each a message of the user's;
- the label of a poll that the session declared, and his own words in the session's chat, a message, where the chat
  asks him something, its turn his, and stood in the Inbox, or where such a poll, a hold or a message's poll stood
  there in its place (`executors.conductor._asked`).

Not one given at the terminal, where he is; not Stay blocked, which answers nothing; not words of his in the chat that
end with a question mark, with which he asks back; and not one to a draft or a questionnaire of pi-goal-x's own, nor
any while a draft or a tweak of a goal is open (`readers.pinative.PiNative.drafting`), since a `/goal-resume` then
throws the open revision away and the old goal goes on.

**Why after that turn.** pi-warden judges a held call that is tried again by the user's newest prompt, which must be
the reply when the agent tries the call in the reply's own turn. `/goal-resume <reply>` in one line was measured on a
real Pi with a slow `input` hook, as John's sessions have one: the goal's own turn came first in 26 runs of 26.

**Kept** (`keep`): one entry a session in meta's GOAL_RESUMES, `{item, session, host, after, at, tries, typed_at,
seen, event, goal, message, kept}`, `event` the goal's newest continuation event and `goal` the time at which its state
had begun, both as `after` was typed, `typed_at` the time of its last try, `seen` the time at which the record was first
seen to show `after`, `message` his message where `after` is his words in the chat, and `kept` the start of its six
hours, and nothing else, so that a gateway rolled back ignores it. It is kept as soon as a reply of a
message's poll was typed (`executors.suggestedsend`), or once the record showed an Approve or his own words of a call
that pi-warden held, or any other of the answers above, where the record said, as it went, that the session's goal was
paused or blocked. A later one of the same session takes the entry's place. Stay blocked, Mark read and Not a question
on a poll of the session, and any other message of his that is typed into it, drop it (`drop`); and so does his flag
on the session (`flags.flag`; CC-248). While the flag stands an entry of the session, one kept by his answer under it
among them, is neither judged nor tried (`due`); his answer from the Inbox clears the flag, and the entry goes on then
as any other. But words of his that Pi queued in that turn (CC-235) take the place of `after`, not yet seen, `queued`
true, and the entry, which is one of his words in the chat from there on, waits for their turn (`follow`), which may
begin long after that one's end, a slow hook or a compaction between them. So does an entry of his own that he pressed
while a turn ran, for words that he sends after that turn's end.

**At each tick** (`due`), by what the reader keeps of the session, in this order: a session listed as halted or
archived, or missing from a listing of its host that was got, the entry goes; one not read since this process began,
or since the typing, or whose host is not listed yet or is away, says nothing of its goal: not now (`_away`,
`judged`); its goal neither paused nor blocked, the entry goes and nothing is typed (he or the agent resumed it). So
does one whose goal went on since and was stopped anew, as a newer continuation event says. (That its state began
later says nothing here: a paused goal's own tools, `set_goal_tasks` among them, move its `updatedAt`.) Once `after`
was seen, another newest message of the user's is his taking over, and a turn that he broke off is his too: the entry
goes, in mid-turn as well. The goal's own `update_goal` ends nothing here: pi-goal-x refuses it for a goal that is not
active, and the turn goes on. A question that stands, a turn not ended (the newest message the assistant's, ended
`stop`, or a task list that he confirmed, with which pi-goal-x ends the turn; one that ended in `error` or `length` is
none, as Pi tries again by itself), one that ended under SETTLE_S ago, and `after` not yet seen: not now. A turn that
wrote more than the reader's tail shows no message of the user's: once seen, that says nothing. A message is `after`
where it begins with it, both stripped, since an extension may add to a typed line. The answer to a call is no message:
its entry has an empty `after`, whose turn is the one that runs, for which any end after it will do, but his breaking
it off since; and it keeps `wrote`, the user's newest message as the answer went, since a newer one is his taking over
here too, that of a tweak of the goal begun at the terminal among them. An entry that holds no message or no event,
none having lain in the lines read then, may see an old one in a longer read (CC-157): only one written since `at` is
new to it (`_newer`). A poll that the session declared (`_polled`) is a question that stands, though the record says
nothing of it; and after an answer to a call or his words in the chat, so is a question that came since and stands in
the chat's row, or that may come with the reply to those words, while that is not in the chat (`_asks_again`), but for
one whether to resume, to which J271 is the answer. Else `/goal-resume` is sent by the direct route, op SEND_OP, as a
command, the same look again under the session's lock, and known by a new continuation event of the goal's in the record
within CONFIRM_S (`resumed`). The route types nothing behind a line that he has half written in the editor, nor into a
dialog that stands in its place (`conductor._own_way`). Not known, it goes again AGAIN_S after the last, TRIES times in
all: on a goal that runs the command only prints a notice. A try that the look under the lock or the route refused typed
nothing and is not counted; the next waits AGAIN_S all the same.

Measured on a real Pi (1.10.0, pi-goal-x 0.37.1 and 0.39.4, pi-warden): a `/goal-resume` typed from just before the
turn's last answer is recorded until a slow `agent_end` hook has run is taken, said and lost, 36 runs of 36, hence
SETTLE_S; only the continuation event proves one, not the goal's file nor the screen; and a second one set the goal
going in each of those runs, where an unneeded one did no harm.

**Over**: TRIES sends and a reading of the session made since the last, or LAST_S since the entry was `kept`. The item's
reason is then `not_done`, its line `vocab.RESUME_NOT_DONE`'s, or for his words in a chat the line under them says so
(`conductor.not_resumed`), with its one notification on each carrier: Home
Assistant's line, and for web push, whose card the item's close stamped, that stamp taken off so that its close is
dealt with again (`not_done`). LAST_S begins again, though, while a question of the session's stands, which waits for
him, and while nothing is known of the session, its host away or its record unread. Success says nothing anywhere
(J261).

**Held for background jobs** (CC-282): since 2026-12-29 pi-goal-x's `/goal-resume` sets the goal active but writes no
event while the session's background jobs run, and goes on by itself as they end. So after the first try, while the
session is listed `running` though its turn is over (`holds`), nothing more is sent and nothing is said; the event then
ends the entry, and where the jobs end with none, the tries go on.

**His own** (`typed`): a message of John's that is `/goal-resume` and nothing else, sent through the Inbox into a Pi
session whose goal the record says is paused or blocked, makes the session's entry too, its typing the first try
(`conductor._own_way`). In place of `item` and `after` it keeps `since`, the newest continuation event before the
typing, `said`, the id of the user's newest message then, `goal`, the time at which the goal's state had begun, and
`message`. A newer event, a newer message of the user's or a state that began later, which tells of a goal that went
on where both of the others lie before the reader's tail, drops it. A message that only suggests or asks for a reply
holds it back no more than it held his own; and the turn may be over by the goal's own call or broken off as well as
by `stop` or in an error or at its length. His message reads `sent` meanwhile and after; over, it says why, as one
that did not go (`conductor.not_resumed`).

Pressed while a turn runs, it types nothing (CC-235): the entry is one as after a reply, with no `item` and an empty
`after`, for the end of whatever turn runs. Any end will do, as for one that was typed, but his breaking it off since.

**Words from a box** (`say`; CC-274, John's J281). A box of `ask_user` may tell him to type words in the chat, which none
of its options can send; its item offers them, `Send: <words>` (`questionbridge.chat_words`). A tap answers the box, so
that the agent ends its turn, and once the record has proved that, the words are the session's entry, `words`, with
`before`, the user's newest message then. They are typed once, at the prompt of the first turn that ends, whoever began
it, SAY_S after its end, and never into a turn that runs, where pi-warden may not count them. The record that shows them
makes the entry the one of any reply, and `/goal-resume` follows where the goal was paused or blocked. The entry goes in
silence where he writes something else, answers another box, which may say no, breaks the turn off or flags the session;
and with `RESUME_NOT_DONE`'s `words` on the box's item after SAY_FOR_S, or where they were typed and are not in the
record a minute later.

**Limits**, known and left: `/goal-resume` goes even where the agent ends the turn with a question in its own prose,
after a suggested reply, an approval or a label, since J264 asks for it at once, and after any other answer where that
question comes into the Inbox only later, by the scanner's pass; and with two open goals and none focused it opens
pi-goal-x's chooser, which stays. A goal that pi-goal-x paused by itself, after a provider's error, a spent allowance or
a wait's deadline, reads `active` in the record until the next request to the model: a `/goal-resume` of John's makes no
entry then, and it is not lost either, since that pause comes after every `agent_end` hook. So does one that he paused
by `/goal-pause` at the terminal: his answer in the chat to a question from before that resumes nothing. His
`/goal-pause` from the Inbox between an answer through the question bridge and its late proof does not keep that proof
from resuming the goal: there is no entry yet to drop, and a command writes nothing in the record. A goal that went on
after a reply and was stopped anew, all of it more than the reader's tail ago and between two of its rounds, is resumed
once more; and so is one whose user wrote something else there while its host was away, those words before the tail too;
and one that he resumed at the terminal in the very turn that an entry waits for, and that the agent stopped again in
that turn, of which the record says nothing (CC-235).
"""
import asyncio
import json
import re

from agent_inbox import questionbridge
from agent_inbox.clock import zoned_seconds
from agent_inbox.context import Context
from agent_inbox.executors import conductor
from agent_inbox.lifecycle import close
from agent_inbox.logrule import log_event
from agent_inbox.readers import goalstate, pinative, wardenheld
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.scanstate import HERA
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape import escapes, goalask, selectdialog, suggestedask, wardenhold
from agent_inbox.shape.fleet import halted
from agent_inbox.store import IN_FLIGHT_STATES, get_item, meta_get, meta_set, put_item, session_flags, txn
from agent_inbox.suggested import RESUMABLE, RESUME, SEND_OP
from agent_inbox.vocab import REASONS, RESUME_NOT_DONE, line

GOAL_RESUMES = "goal_resumes"  # meta's key: the entries, one a session at the most
TRIES = 3
SETTLE_S = 10.0  # how long after the turn's last answer, by its own time in the record, the command may go
CONFIRM_S = 30.0  # how long the record is read for the goal's continuation after a send
AGAIN_S = 30.0  # and how long after a try the next may go
EVERY_S = 1.0
LAST_S = 6 * 3600.0  # how long an entry is kept at the most
SAY_S = 2.0  # how long after a turn's end words from a box may go: a goal's checkpoint comes within half a second
SAY_FOR_S = 600.0  # and how long they are kept
_TO_RESUME = re.compile(r"\bresume\b", re.I)  # a question whether to resume, `/goal-resume` in it as well
GOES, WAITS = "goes", "waits"
_TASKS: dict[str, asyncio.Task] = {}


def kept_goals(ctx: Context) -> dict:
    """The goals that the reader keeps, by session id (`readers.pinative.PiNative.goals`); none without that reader."""
    return ctx.pinative.goals() if hasattr(ctx.pinative, "goals") else {}


def goal_of(ctx: Context, session: Session, reading: pinative.Reading) -> object:
    """The session's goal: what the reader keeps of it, as its record read now tells it further."""
    return goalstate.kept(kept_goals(ctx).get(session.id), reading.told)


def resumable(ctx: Context, session: Session, reading: pinative.Reading) -> goalstate.Goal | None:
    """The session's goal (`goal_of`) for the entry of an answer that goes now (`keep`, which takes one that is paused
    or blocked): None while a draft or a tweak of a goal is open, by `reading`, the record read now, or as the reader
    last saw it, since a `/goal-resume` would throw its revision away."""
    kept = getattr(ctx.pinative, "drafting", None)
    drafting = reading.drafting if reading.drafting is not None or kept is None else kept(session.id)
    return None if drafting else goal_of(ctx, session, reading)


def seen(ctx: Context, session: Session, reading: pinative.Reading) -> dict | None:
    """What `answered` is told of a call's answer that goes now, `reading` its first read of the record: the goal's
    state and since when, its newest continuation event, the user's newest message and the time, as plain JSON, which
    the question bridge's executor keeps for a late proof; None where there is none (`resumable`)."""
    goal = resumable(ctx, session, reading)
    return None if goal is None else {"state": goal.state, "since": goal.since, "event": reading.event,
                                      "wrote": reading.said_id, "at": ctx.clock.now()}


def answered(ctx: Context, item: dict, session: Session, was: dict | None, answer: dict | None = None) -> None:
    """An answer to a call of the session's own, his or Auto-approve's, had its effect (`executors.native._write`): the
    entry for the end of the call's turn, `was` what the record said as the answer went (`seen`). Nothing after an
    answer to a draft or a questionnaire of pi-goal-x's own, by the bridge, in its dialog or under a script's call (a
    draft's own dialog stands only while the record says that the draft is open, `resumable`); nor after one whose
    executor keeps an entry itself, or none (`executors.wardensteer`, `executors.suggestedsend`). But an `answer` that is
    a tap on words for the chat makes the entry of those (`say`), whatever the goal; and any other answer there while
    such an entry waits, which may be to go no further, ends it."""
    direct, choice = item.get("direct"), (answer or {}).get("choice")
    words = questionbridge.words_of(direct, choice) if direct and choice is not None else None
    if words is not None:
        read = ctx.pinative.readings().get(session.id) if was is None else None  # (no goal: nothing was kept of it)
        before = was["wrote"] if was is not None else None if read is None else read[0].said_id
        return say(ctx, item["id"], session, words, before, answer.get("given_at"))
    waits = next((one for one in _kept(ctx.db) if one["session"] == session.id and one.get("words")), None)
    if waits is not None:
        if waits["item"] == item["id"]:
            return
        _changed(ctx.db, waits)
    owner = ((item.get("direct") or {}).get("spec") or {}).get("owner")
    if was is None or owner in ("propose_goal_draft", "goal_questionnaire") or goalask.is_quest(item) \
            or item["risk"]["rule"] == selectdialog.GOAL_RULE or wardenhold.is_hold(item) \
            or suggestedask.is_suggested(item):
        return
    if any(one["session"] == session.id and one.get("queued") and one["seen"] is None for one in _kept(ctx.db)):
        return  # words of his that Pi has queued still come after this answer, and the entry waits for theirs (CC-235)
    keep(ctx, item["id"], session, "", goalstate.Goal(was["state"], was["since"]), was["event"], was["at"])
    for entry in _kept(ctx.db):
        if (entry["session"], entry["item"]) == (session.id, item["id"]):
            _changed(ctx.db, entry, wrote=was["wrote"])


def say(ctx: Context, item_id: str, session: Session, words: str, before: str | None, given_at: object) -> None:
    """The entry of `words` that he had sent into the chat from the box of the item `item_id` (the module's "Words from
    a box"): `before` is the id of the user's newest message as he did, at `given_at`."""
    now = ctx.clock.now()
    given = zoned_seconds(given_at) if isinstance(given_at, str) else None
    _put(ctx.db, session.id, {"item": item_id, "session": session.id, "host": session.host, "after": "", "words": words,
                              "before": before, "at": now, "tries": 0, "typed_at": None, "seen": None, "event": None,
                              "goal": None, "message": None, "kept": now if given is None else min(now, given)})


def saying(db, session_id: object) -> str | None:
    """The words that the session's entry is to send, or has just sent, from a box; None for none."""
    return next((entry["words"] for entry in _kept(db) if entry["session"] == session_id and entry.get("words")), None)


def _to_say(entry: dict, session: Session, read: tuple[pinative.Reading | None, float], now: float) -> str | None:
    """`judged` of an entry of words from a box: GOES where he wrote something else, answered a later box, broke the
    turn off or the session is over; None at the prompt, once SAY_S have passed since the turn's end."""
    reading, at = read
    if halted(session) or session.archived:
        return GOES
    if reading is None or reading.state == "unknown" or at < entry["at"]:
        return WAITS
    if _newer(entry, entry["before"], reading.said_id, reading.said_at) \
            or (reading.boxed is not None and questionbridge.TELLS not in reading.boxed) \
            or (reading.aborted and (reading.stopped or 0.0) > entry["at"]):
        return GOES
    over = reading.stopped if reading.ended is None else reading.ended
    boxed = reading.state == "pending" and not isinstance(reading.asked, conductor.AT_PROMPT)
    if boxed or reading.opening is not None or reading.waiting or reading.standing is not None or over is None \
            or now - over < SAY_S:
        return WAITS
    return None


def _said(ctx: Context, entry: dict, reading: pinative.Reading | None, at: float) -> bool:
    """Whether the words of `entry`, typed, are in the session's record: the entry is then the one of any reply, for the
    goal that was paused or blocked as they went, or gone where none was."""
    if not entry["tries"] or reading is None or at < entry["typed_at"] or reading.said_id == entry["before"] \
            or not delivered(reading.said, entry["words"]):
        return False
    if entry["goal"] is None:
        _changed(ctx.db, entry)
    else:
        _changed(ctx.db, entry, after=entry["words"], words=None, seen=at, tries=0, typed_at=None, kept=at,
                 goal=entry["goal"][0])
    return True


def delivered(said: str | None, text: str) -> bool:
    """Whether `said`, a message of the user's in the record, is `text` as delivered: it begins with it, both
    stripped (Pi trims the outer spaces of a line, and pi-dynamic-workflows adds to one that names a workflow), or it
    is what a Pi session makes of it besides (`conductor.same_words`)."""
    return said is not None and (said.strip().startswith(text.strip()) or conductor.same_words(said, text, "pi"))


def taken(lines: list, before: str | None, text: str) -> bool | None:
    """Whether a Pi session's record, `lines` its lines in order, shows `text` as a message of the user's after the one
    of the id `before`, the newest before the send, whatever else came between (CC-274): True where one after it begins
    with it (`delivered`); False where another came and none does; None while none has come, and where the lines do not
    hold `before`, so that an older one may be seen for new. How a reply and an answer to a hold are known."""
    said, found = [], False
    for line in lines:
        entry = pinative._entry(line)
        message = entry.get("message") if entry is not None and entry.get("type") == "message" else None
        if not isinstance(message, dict) or message.get("role") != "user":
            continue
        if before is not None and entry.get("id") == before:
            said, found = [], True
        else:
            said.append(wardenheld._text(message.get("content")))
    if any(delivered(one, text) for one in said):
        return True
    return False if found and said else None


def keep(ctx: Context, item_id: str | None, session: Session, after: str, goal: object, event: str | None,
         now: float, *, known: bool = False, message: tuple[str, str, str] | None = None) -> None:
    """The entry of a Pi session whose goal `goal` was paused or blocked, its newest continuation event `event`, when
    `after` was typed for the item `item_id`, in place of any of the session's (the module's "Kept"); nothing for any
    other. `known`: the record has shown `after` already. `message` is that of a press of his own (`typed`)."""
    if session.tool == "pi" and getattr(goal, "state", None) in RESUMABLE:
        _put(ctx.db, session.id, {"item": item_id, "session": session.id, "host": session.host, "after": after,
                                  "at": now, "tries": 0, "typed_at": None, "seen": now if known else None,
                                  "event": event, "goal": goal.since, "message": message, "kept": ctx.clock.now()})


def shown(ctx: Context, item_id: str, session: Session, now: float) -> None:
    """The reply of the session's entry for `item_id` is in its record, as its executor has just read."""
    for entry in _kept(ctx.db):
        if (entry["session"], entry["item"]) == (session.id, item_id):
            _changed(ctx.db, entry, seen=now)


def follow(db, session_id: str, words: str, now: float, message: tuple[str, str, str] | None = None) -> None:
    """The session's entry waits from now on for the turn of `words`, which he added while it waited for another. It is
    one after his words in the chat then, his `message` there; but one that he pressed himself keeps the press's."""
    for entry in _kept(db):
        if entry["session"] == session_id:
            mine = {} if entry["item"] is None else {"item": message[0], "message": message}
            _changed(db, entry, after=words, seen=None, at=now, kept=now, queued=True, **mine)


def typed(ctx: Context, session: Session, reading: pinative.Reading, now: float, *,
          message: tuple[str, str, str] | None = None, waits: bool = False) -> bool:
    """The entry of a `/goal-resume` that John himself has just had typed into `session`, its first try (the module's
    "His own"), and whether there is one: `reading` is the record read before the typing, whose goal must be paused
    or blocked. `message` is his message as `conductor.not_resumed` names it, None for a press that names none. Where
    it `waits`, nothing was typed: he pressed it while a turn runs."""
    goal = goal_of(ctx, session, reading)
    if session.tool != "pi" or getattr(goal, "state", None) not in RESUMABLE:
        return False
    if waits:
        keep(ctx, None, session, "", goal, reading.event, now, message=message)
        return True
    _put(ctx.db, session.id, {"item": None, "session": session.id, "host": session.host, "at": now, "tries": 1,
                              "typed_at": now, "since": reading.event, "said": reading.said_id, "goal": goal.since,
                              "message": message, "kept": now})
    return True


def drop(db, session_id: str | None, words: str | None = None, now: float = 0.0) -> None:
    """The session's entry gone, by an act of John's there (the module's "Kept"); but one of his own that he pressed
    while a turn ran waits for the turn of his `words`, which came after that (`follow`)."""
    if words is not None and any(entry["session"] == session_id and "after" in entry and entry["item"] is None
                                 for entry in _kept(db)):
        return follow(db, session_id, words, now)
    _put(db, session_id, None)


def resuming(db) -> set[str]:
    """The sessions whose goal is to go on by an entry that stands, his own or one after an answer of his: the fleet
    shows such a goal as at work, and no Resume (CC-283). Not one that only has words still to be said there."""
    return {entry["session"] for entry in _kept(db) if not entry.get("words")}


def on_its_way(db, session_id: object) -> bool:
    """Whether an entry of the session stands: `/goal-resume` is to go there by itself, or has just gone."""
    return any(entry["session"] == session_id for entry in _kept(db))


def _put(db, session_id: str | None, entry: dict | None) -> None:
    with txn(db):
        kept = _kept(db)
        others = [one for one in kept if one["session"] != session_id]
        if entry is not None or others != kept:
            _write(db, others if entry is None else [*others, entry])


def _kept(db) -> list[dict]:
    try:
        kept = json.loads(meta_get(db, GOAL_RESUMES) or "[]")
    except ValueError:
        return []
    return [one for one in kept if isinstance(one, dict) and isinstance(one.get("session"), str)
            and (isinstance(one.get("after"), str) or "since" in one)] if isinstance(kept, list) else []


def _write(db, kept: list[dict]) -> None:
    meta_set(db, GOAL_RESUMES, json.dumps(kept, separators=(",", ":")))


def _same(one: dict, entry: dict) -> bool:
    return (one["session"], one.get("item"), one.get("at")) == (entry["session"], entry["item"], entry["at"])


def _stands(db, entry: dict) -> bool:
    """Whether `entry` is kept still, neither dropped nor replaced."""
    return any(_same(one, entry) for one in _kept(db))


def _changed(db, entry: dict, **changes: object) -> None:
    """The entry `entry` changed by `changes`, or gone where there are none, in a transaction of its own; nothing
    where a later one took its place meanwhile."""
    with txn(db):
        _write(db, [{**one, **changes} if _same(one, entry) else one
                    for one in _kept(db) if changes or not _same(one, entry)])


def _polled(db, session_id: str) -> bool:
    """Whether a poll that the session declared (`agent_inbox.declared`) stands, or has his answer on its way: a
    question of which its record says nothing."""
    return db.execute("SELECT 1 FROM items WHERE session_id = ? AND id >= 'ask:' AND id < 'ask;' AND "
                      "(stream IS NOT NULL OR state IN (SELECT value FROM json_each(?))) LIMIT 1",
                      (session_id, json.dumps(IN_FLIGHT_STATES))).fetchone() is not None


def _asks_again(db, entry: dict) -> bool:
    """Whether the session's chat asks him something that came after the answer which `entry` follows, an answer to a
    call or his words in that chat: its row stands in the Inbox with the question, or the reply to those words, which
    may ask one, is not in the chat yet. The goal does not go on over it, and his answer there makes an entry of its
    own. Not where it asks whether to resume, to which J271 is the answer; and never after a reply that the agent asked
    for, an approval or a label, whose goal goes on at once (J264)."""
    chat_id, message = f"chat:{entry['session']}", entry.get("message")
    if "wrote" not in entry and entry["item"] != chat_id:
        return False
    if message is not None and db.execute("SELECT 1 FROM conductor_sends WHERE device_id = ? AND message_id = ? AND "
                                          f"(state = 'sent' OR (state = 'replied' AND {conductor._MARKED_LATE})) "
                                          "LIMIT 1", message[1:]).fetchone() is not None:
        return True  # (one that is `replied` and marked so is read on for its turn's last words; CC-235)
    chat = get_item(db, chat_id)
    if chat is None or chat["stream"] is None or chat["ask"] is None:
        return False
    return (zoned_seconds(chat["since"]) or 0.0) >= entry["at"] and _TO_RESUME.search(chat["ask"]) is None


def _away(ctx: Context, host: str | None) -> bool:
    """Whether `host`'s listing says nothing of a session that it lacks: none was got yet, or the last failed."""
    state = ctx.catalog.hosts().get(host)
    return state is None or not state.reachable


def _newer(entry: dict, kept: str | None, newest: str | None, when: float | None) -> bool:
    """Whether `newest`, the user's newest message or the goal's newest continuation event by a reading, written at
    `when`, came after the one that `entry` keeps, `kept`. Where it keeps none, none lay in the lines read then, and a
    longer read may show an older one (CC-157): only one written since the entry's time counts."""
    return newest not in (None, kept) and (kept is not None or (when or 0.0) >= entry["at"])


def judged(entry: dict, session: Session, read: tuple[pinative.Reading | None, float], goal: object,
           now: float) -> str | None:
    """GOES, WAITS, or None where `/goal-resume` may go now (the module's "At each tick"). `read` is a reading of the
    session and its time, and `goal` its goal by it."""
    reading, at = read
    if halted(session) or session.archived:
        return GOES
    if reading is None or reading.state == "unknown" or at < entry["at"]:
        return WAITS  # not read yet, or its host away, or read before the typing: nothing is known
    if getattr(goal, "state", None) not in RESUMABLE:
        return GOES
    if "since" in entry and (goal.since or 0.0) > (entry["goal"] or entry["at"]):
        return GOES  # it went on, before the reader's tail, and was stopped anew
    if "wrote" in entry and not entry["after"] and _newer(entry, entry["wrote"], reading.said_id, reading.said_at):
        return GOES  # an answer to a call has no words to wait for: he wrote something since, a tweak of the goal, say
    if "since" in entry:  # his own
        if _newer(entry, entry["since"], reading.event, reading.event_at) \
                or _newer(entry, entry["said"], reading.said_id, reading.said_at):
            return GOES  # proved, or he wrote something else
        after = True
    else:
        after, seen = not entry["after"] or delivered(reading.said, entry["after"]), entry.get("seen")
        if seen is not None and at < seen:
            return WAITS  # read before the reply was
        if _newer(entry, entry["event"], reading.event, reading.event_at):
            return GOES  # it went on since, and was stopped anew
        broken = reading.aborted and (seen is not None or (reading.stopped or 0.0) > entry["at"])
        if broken or (seen is not None and reading.said is not None and not after):
            return GOES  # he broke the turn off, or wrote something else
        after = after or (reading.said is None and seen is not None)
        # (a turn that ends by asking for the very command that is to go holds nothing back; CC-244)
        asks = reading.state != "none" and getattr(reading.asked, "replies", None) != (RESUME,)
        if asks or (reading.said is None and not after):
            return WAITS
    # Any end will do for one of his own; a box of the session's own is a call with no result, under which none is
    over = reading.stopped if reading.ended is None and entry["item"] is None else reading.ended
    if reading.opening is not None or reading.waiting or over is None or now - over < SETTLE_S:
        return WAITS
    return None if after else WAITS if entry.get("queued") else GOES  # (words that were queued are still to come)


def due(ctx: Context, native: dict, sessions: dict, now: float) -> list[asyncio.Task]:
    """Each tick (`engine._tick`): each entry judged by the reader's reading of its session (`judged`), dropped,
    ended as over, left, or tried by a task of its own (`_try`). The tasks begun are returned."""
    tasks = []
    flagged = session_flags(ctx.db)
    for entry in _kept(ctx.db):
        session_id = entry["session"]
        if session_id in _TASKS or session_id in flagged:  # a flagged session's is neither judged nor ended (CC-248)
            continue
        session, (reading, at) = sessions.get(session_id), native.get(session_id, (None, 0.0))
        if entry.get("after") and entry.get("seen") is None and reading is not None and at >= entry["at"] \
                and delivered(reading.said, entry["after"]):
            _changed(ctx.db, entry, seen=at)
            entry = {**entry, "seen": at}
        if entry.get("words"):
            if _said(ctx, entry, reading, at):
                continue
            why = _to_say(entry, session, (reading, at), now) if session is not None else \
                WAITS if _away(ctx, entry["host"]) else GOES
            if entry["tries"]:  # typed, and not in the record: never twice
                over = now - entry["typed_at"] >= CONFIRM_S * 2
            else:
                over = now - entry["kept"] >= SAY_FOR_S
            if why == GOES or over:
                _changed(ctx.db, entry)
                if over:
                    not_done(ctx, entry["item"], "words", now)
            elif why is None and not entry["tries"] and (entry["typed_at"] is None
                                                         or now - entry["typed_at"] >= AGAIN_S):
                tasks.append(_begin(ctx, entry))
            continue
        goal = None if session is None or reading is None else goal_of(ctx, session, reading)
        if session is None:
            why = WAITS if _away(ctx, entry["host"]) else GOES
        else:
            why = judged(entry, session, (reading, at), goal, now)
        polled = why is None and (_polled(ctx.db, session_id) or _asks_again(ctx.db, entry))
        held = why is None and entry["tries"] > 0 and holds(session)
        why = WAITS if polled or held else why
        known = reading is not None and reading.state != "unknown"
        old = now - entry.get("kept", entry["at"]) >= LAST_S
        if old and why == WAITS and (not known or reading.state == "pending" or polled or held):
            _changed(ctx.db, entry, kept=now)  # a question of his stands, or nothing is known of the session: it waits
        elif why == GOES:
            _changed(ctx.db, entry)
        elif old or (not held and entry["tries"] >= TRIES and now - entry["typed_at"] >= AGAIN_S
                     and known and at > entry["typed_at"]):
            _changed(ctx.db, entry)
            why = "tries" if entry["tries"] >= TRIES else "expired"
            if entry.get("message") is not None:
                conductor.not_resumed(ctx, *entry["message"], line(REASONS["not_done"][0], ctx.cfg.tz,
                                                                   reason=RESUME_NOT_DONE[why]), now)
            elif entry["item"] is not None:
                not_done(ctx, entry["item"], why, now)
        elif why is None and entry["tries"] < TRIES and (entry["typed_at"] is None
                                                         or now - entry["typed_at"] >= AGAIN_S):
            tasks.append(_begin(ctx, entry))
    return tasks


def _begin(ctx: Context, entry: dict) -> asyncio.Task:
    session_id = entry["session"]
    task = _TASKS[session_id] = ctx.drain.carry(_try(ctx, entry))
    task.add_done_callback(lambda _done: _TASKS.pop(session_id, None))
    return task


async def _try(ctx: Context, entry: dict) -> None:
    """One send of the entry's `/goal-resume`, with the look again under the session's lock (`judged`), and its
    proof (`resumed`); or of its words from a box (`_to_say`), whose proof the ticks look for (`_said`)."""
    words = entry.get("words")
    try:
        session = None if ctx.catalog is None else ctx.catalog.session(entry["session"])
        if session is None:
            return
        destination, since = _destination(ctx, session), []

        async def before(current: Session) -> str | None:
            reading, _ = await read_now(ctx, current, destination)
            now = ctx.clock.now()
            if words:
                if _to_say(entry, current, (reading, now), now) is not None:
                    return "changed"
                goal = resumable(ctx, current, reading)
                since.append(reading.event)
                _changed(ctx.db, entry, tries=1, typed_at=now, event=reading.event,
                         goal=[goal.since] if getattr(goal, "state", None) in RESUMABLE else None)
                return None
            if judged(entry, current, (reading, now), goal_of(ctx, current, reading), now) is not None \
                    or _polled(ctx.db, current.id) or _asks_again(ctx.db, entry):
                return "changed"
            since.append(reading.event)
            _changed(ctx.db, entry, tries=entry["tries"] + 1, typed_at=now)  # so that a restart now finds it counted
            return None

        sent = await conductor.send(ctx, session, words or RESUME, chat_id=f"chat:{session.id}", op=SEND_OP,
                                    item_id=entry["item"], device_id=GATEWAY_DEVICE, before=before,
                                    wanted=lambda db: _stands(db, entry))  # he may drop it until it is typed
        if sent["state"] == "refused" or not since:  # nothing typed: not counted
            _changed(ctx.db, entry, tries=entry["tries"], typed_at=ctx.clock.now())
            return
        _changed(ctx.db, entry, typed_at=ctx.clock.now())
        if words:
            return
        if await resumed(ctx, session, destination, since[0]):
            _changed(ctx.db, entry)  # known: nothing more, and nothing said
    except Exception as error:
        log_event("goalresume.failed", session=entry["session"], error=type(error).__name__.lower())


def holds(session: Session | None) -> bool:
    """Whether `session`, whose turn is over by its record, is listed `running`: background jobs of its own run, and
    pi-goal-x holds an active goal until they have ended, with no continuation event till then (CC-282)."""
    return session is not None and session.status == "running"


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
        reach = escapes.reach(ctx.catalog, stored["asker"]["session_id"])
        item = put_item(ctx.db, close(stored, stored["state"], "not_done", now, ctx.cfg.tz, reach=reach,
                                      reason=RESUME_NOT_DONE[why]), now, ctx.tag_key)
        ctx.db.execute("UPDATE push_cards SET closed_at = NULL WHERE item_id = ?", (item_id,))
        if ctx.notifier is not None and ctx.notifier.ha_on():
            ctx.notifier.send_line(item["tag"], "withdrawn", now)
    log_event("goalresume.not_done", item=item_id, why=why)
    ctx.bus.notify()
