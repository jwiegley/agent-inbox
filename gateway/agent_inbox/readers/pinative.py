"""Pi's own record of a question that is open (the contracts' C8.13): the pending `ask_user` call of a Pi session,
read from the session's file and never from its screen.

An agent-deck Pi session keeps its files in `~/.config/pi/agent-deck/<agent-deck session id>/` on its own host, each
`<timestamp>_<pi session uuid>.jsonl`: a header line, `{"type": "session", ...}`, and then one entry a line (Pi's
session format). While pi-ask-user's box is open, the newest `message` entry is the assistant's, its `stopReason`
`toolUse`, and its `content` holds a `toolCall` named `ask_user` that no `toolResult` entry answers yet; when John
answers or cancels, a `toolResult` entry whose `toolCallId` is that call's follows. So the file says exactly whether a
question is open, and what it asks, with no reading of a pane.

`judge` reads the lines of a file's tail and gives one of three readings: `pending`, with the call; `none`, no call
is pending; `unknown`, the read proved nothing. Nothing is opened and nothing is closed on `unknown`, so every doubt
ends there: a tail that shows no assistant's or user's message, a line that is no JSON or longer than LINE_MOST with
nothing decisive after it, a directory or a file that is a symbolic link or not this user's, a file with no header.

**A long line, and a question further back than the tail** (CC-157). A line longer than LINE_MOST is a doubt
only where it may be the conversation's: one whose first bytes say that it is a `message` is parsed, up to
MESSAGE_MOST, and one of any other type, a compaction's summary or a provider's stored response, changes nothing
(`_message`, `_apart`). And lines that do not show the message whose results they hold (`Reading.short`), no
assistant's or user's message at all or a turn's end over results with no calls, are read again from further
back, the tail doubled up to STEP_MOST: here at the same read (`_read`), and on another host at its next
round, by a longer tail that its one command is asked for (`PiNative._note_short`). What stays `unknown`
after that is Health's to say, as before.

**A request that stands** (CC-281; `readers.standing`) is read with all that was written since: while a reading shows
one, each later read begins at the place of the file where that one began, and not a tail behind the end
(`Reading.start`, `PiNative._note_start`), at most STEP_MOST behind it, and on another host START_FAR_MOST. A longer
tail would not do: it may show an older hold behind the same words, which is another request, with another id.

`read_local` reads a session of this host from the file system, with the care that the director's own reader takes
of that directory (`director/thread_transcript.py`): the directory owned and no symbolic link, at most FILES_MOST
entries looked at, regular files of this user's only, opened without following a link and without blocking, and the
opened file the one that was listed. It looks under Pi's two places, as that reader does (PI_ROOTS), and reads the
header's line and the last TAIL_BYTES of the newest file of both, the newest by its modification time and then by
its name; more of it only by the two paragraphs above.

A session on another host is read through ssh to the destination that agent-deck's own `remote list` names for that
host, the one its listing of the host goes to: one command a host a round (`remote_argv`, `REMOTE_SCRIPT`), a POSIX
shell script given on the command's standard input, which reads each listed Pi session's tail there and prints one
JSON document, and writes nothing. A timeout, another exit, and a document that is no JSON or out of its form each
prove nothing of that host's sessions (`remote_readings`). The ssh is the system's own on macOS (`ssh_program`). A host
whose command keeps failing is named by `PiNative.failing`, which Health makes one notice of, and the log has a
line when that begins and when it ends, none a round.

`PiNative` is the background reader: hera's Pi sessions every LOCAL_PERIOD_S and each remote's every REMOTE_PERIOD_S,
a remote whose Pi record is seen to change sooner for a while (`PiNative.refresh_early`; CC-151),
never awaited in the engine's tick, which takes the last readings as they stand, each with the time of its read
(`PiNative.readings`). A file that has not changed since its last read, by its identity and its size, is not read
again, here or on a remote: its reading stands, as of the newer time.

**A record that is not in Pi's directory** (CC-134). A Pi that a recovery harness starts keeps its session file
where the harness says, and the directory of the session's id then holds none, or an old copy. For a session of
this host the reader therefore asks which file the session's own Pi process holds open, once a round, and reads
that file where it is another than the directory's (`readers.piheld`, which says the whole of it): `read_local`,
`read_record` and `file_identity` take the choice of the file as `find`, which is `newest_file` for a reader
that was given no such look. A session of another host is looked at by that host's own one command, which is
given the session's tmux name and makes the same choice there (CC-141; REMOTE_SCRIPT, `HeldRecords.far`).

**A goal draft's dialog** (C8.23). A Pi session's pending `propose_goal_draft` call, pi-goal-x's, is read from the
same file by the same `judge`, with the kind of its draft by the record's own entry of it. But the record cannot
say that the dialog is on the screen, whole: the tool answers some calls at once with no dialog, and a dialog
can stand cut off by its pane. So for such a call alone the reader also looks at the session's pane, once a
round, by one command that sends no key, and publishes the call as pending only where the screen shows the
dialog whole enough to answer (`PiNative._goal_screened`, `executors.goalbox`).

**Claude sessions too.** The same reader, in the same rounds and by the same one command a host, reads each listed
Claude session's transcript for an open `AskUserQuestion` call (C8.14). What a transcript is and how it is judged is
`readers.claudenative`'s; what is here of it is the remote command's part (`REMOTE_SCRIPT`'s Claude branch,
`remote_argv`'s paths, `_claude_part`) and the choice of what one command has room for (`PiNative._chosen`).
"""
import asyncio
import hashlib
import json
import os
import re
import stat
import sys
import sqlite3
import dataclasses
from collections import deque
from collections.abc import Awaitable, Callable, Iterable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, BinaryIO

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.ids import SESSION_ID, TMUX_NAME, TMUX_SOCKET
from agent_inbox.logrule import log_event
from agent_inbox.readers import goalstate, goaltasks, wardenheld
from agent_inbox.readers.catalog import LOCAL_PERIOD_S, REMOTE_TIMEOUT_S, Session, _every
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.scanstate import HERA
from agent_inbox.readers.standing import Request, Requests
from agent_inbox.shape.fleet import busy, halted
from agent_inbox.store import meta_get, meta_set, txn

if TYPE_CHECKING:  # the context's own module needs nothing of this one
    from agent_inbox.config import Config
    from agent_inbox.context import Context
    from agent_inbox.readers import claudegoal  # which imports this module
    from agent_inbox.readers.codexnative import CodexRecords  # which imports this module
    from agent_inbox.readers.piheld import HeldRecords  # which imports this module

# Each session's directory is under one of these, by agent-deck's id: the two places that the director's own reader
# looks in (`thread_transcript.py`), and no other.
PI_ROOTS = (Path.home() / ".config" / "pi" / "agent-deck", Path.home() / ".pi" / "agent-deck")
ASK_TOOL = "ask_user"  # pi-ask-user's tool
GOAL_TOOL = "propose_goal_draft"  # pi-goal-x's tool, whose dialog confirms a goal draft (C8.23)
GOAL_ENTRY = "pi-goal-draft"  # the `customType` of the entry that pi-goal-x writes of a draft, begun and ended
GOAL_ENTRY_VERSION = 1  # the entry's own `version` as it was captured: another is another form, and is not read
# The cause of an `unknown` reading whose lines hold a pending call of that tool and no entry of any draft, a
# tail's: the draft began further back than was read, so whether its dialog stands is not known (CC-144)
DRAFT_UNREAD = "draft-unread"
# The cause of an `unknown` reading that waits for an opening of Pi's question bridge: a route reserved for one
# (`questionbridge.observe`), and the first sight of an `ask_user` call that has none yet (`PiNative._held_once`)
AWAITING_BROKER = "awaiting-broker"
_DRAFTS = re.compile(rb'"customType"\s*:\s*"pi-goal-draft"', re.ASCII)  # a line that names that entry as its own member
_DRAFTS_TEXT = re.compile(_DRAFTS.pattern.decode("ascii"), re.ASCII)  # and a line of a remote's, which is text
GOAL_MODES = ("goal", "tweak", "sisyphus")  # a draft's `mode` there: a new goal, a change to one, a sisyphus goal
GOAL_TASKS_MOST = 99  # the tasks of a draft that are kept
TAIL_BYTES = 256 * 1024  # the most of a file's end that is read
LINE_MOST = 128 * 1024  # a line longer than this is not parsed: what it holds is not known
# But a `message` is (CC-157): a line longer than LINE_MOST whose first bytes say that it is one, as Pi writes an
# entry's `type` first, is parsed where it is no longer than this. An assistant's message of several thinking
# blocks is longer than LINE_MOST, and it is the one that holds the question or the call (hera, 2026-12-06: 151
# of them in ten records, the longest 2.1 MiB). A long line of any other type is none of the conversation's.
MESSAGE_MOST = 4 * 1024 * 1024
# And where the lines read do not show the message whose results they hold (`Reading.short`), the record is read
# again from further back: its tail doubled, until they do or it is this long (`_read`; on another host at the
# next round, `PiNative._read_remote`).
STEP_MOST = 8 * 1024 * 1024
# How far behind the end of another host's file a read may begin while a request stands (`Reading.start`): half of
# STEP_MOST, since one command has room for two that far then beside a host's ordinary ones, and for one alone with
# the whole of it (REMOTE_OUTPUT_MOST), and it may be sent each EARLY_PERIOD_S. REMOTE_SCRIPT holds the number.
START_FAR_MOST = 4 * 1024 * 1024
_TYPED = r'\s*\{\s*"type"\s*:\s*"([A-Za-z0-9_-]{1,64})"'  # a line's own `type`, where it is its first member
_TYPED_BYTES, _TYPED_TEXT = re.compile(_TYPED.encode(), re.ASCII), re.compile(_TYPED, re.ASCII)
HEADER_MOST = 64 * 1024  # the most of a file's first line that is read
# A record's goal is looked for further back than its tail, at a first read (`goal_lines`; C8.26): through the
# file's last GOAL_BYTES, for the last GOAL_LINES lines that may tell of one, which are taken where they are no
# more than GOAL_MOST bytes together, their line feeds counted. REMOTE_SCRIPT holds the same three numbers.
GOAL_BYTES = 8 * 1024 * 1024
GOAL_LINES = 8
GOAL_MOST = 512 * 1024
DRAFT_LINES = 4  # and the most lines of that look that name a goal draft's entry, taken where LINE_MOST holds them
FILES_MOST = 1024  # the entries of a session's directory that are looked at
REMOTE_PERIOD_S = 30.0  # a remote's sessions are read this often: one ssh command a host
# And sooner while one of its Pi records is seen to change (`PiNative.refresh_early`; CC-151): its Pi sessions
# are read again EARLY_PERIOD_S after each read, for EARLY_FOR_S after the last change that a read saw. The
# reader's loop looks every EARLY_TICK_S for a host whose early read is due. The gateway's own Enter into one of
# its Pi sessions begins them as a change seen does (`PiNative.expect`; CC-155).
EARLY_PERIOD_S = 10.0
EARLY_FOR_S = 60.0
EARLY_TICK_S = 0.5
# A far session's pane is looked at for where its question's box stands no more often than this (CC-168): the
# look is one more ssh command, and the question may stand for hours. This host's are looked at every round.
FAR_LOOK_EVERY_S = 120.0
# C8.13: a remote whose command has failed for this long is unread: Health raises its notice (`pi-unread-<host>`), and
# no card or page of its sessions waits for a reading that will not come (`piasks.NativeAsks._awaits_reading`)
UNREAD_AFTER_S = 300.0
# The most bytes that are taken of what one remote command prints: past it the command is killed, and the round
# has failed. A session's part is its tail and its first line as JSON strings, which is their bytes and some more for
# each quote, backslash and line: at the most twice their bytes, by which a command's sessions are chosen so that
# what they print stays under this (REMOTE_PI_BYTES, `readers.claudenative.REMOTE_SESSION_BYTES`).
REMOTE_OUTPUT_MOST = 24 * 1024 * 1024
REMOTE_SESSIONS_MOST = 32  # the Pi sessions of one host that one command reads; the rest are read at the next round
SSH_OPTIONS = ("-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10")
# A destination as `agent-deck remote list` names one, `host` or `user@host`: nothing that ssh could take for an option
DESTINATION = re.compile(r"(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}@)?[A-Za-z0-9][A-Za-z0-9_.-]{0,252}")
_ENDS = ("assistant", "user")  # the roles whose message says what the session did last


@dataclass(frozen=True)
class Asked:
    """One pending `ask_user` call, its words as the session wrote them, not yet sanitized. `options` are a single
    question's, each its title and its description or None, in the box's own order, so that an option's place here
    is its number there; `batch` is the questions of a call that asks several together (pi-ask-user's
    `questions`), each a question, its context and its options; `multiple` says that a single question takes
    several choices (`allowMultiple`)."""
    call_id: str
    asked_at: float | None  # the entry's own time, Unix seconds; None where it gives none that can be read
    question: str | None
    context: str | None
    options: tuple[tuple[str, str | None], ...]
    batch: tuple[tuple[str, str | None, tuple[tuple[str, str | None], ...]], ...] = ()
    multiple: bool = False
    overlay: bool = False  # the call asks for its box as an overlay (`displayMode`), which the gateway does not read
    # For each question of `batch`, in its order, whether it takes several choices (its own `allowMultiple`).
    batch_multiple: tuple[bool, ...] = ()
    # Whether the box has the row of a typed answer, `Type something.`: unless the call says `allowFreeform` false.
    freeform: bool = True
    # For each question of `batch`, in its order, whether its page has that row: unless the entry itself says
    # `allowFreeform` false (pi-ask-user's `normalizeBatch`: `entry.allowFreeform ?? true`).
    batch_freeform: tuple[bool, ...] = ()
    # Not the record's: where the reader's look at the pane saw the box of this question at its editor of a typed
    # answer, `empty` or `words` by what the editor holds; None where it saw the list, or nothing that says
    # (`PiNative._ask_screened`; CC-168).
    editor: str | None = None
    direct: dict | None = None
    terminal_only: bool = False


@dataclass(frozen=True)
class GoalAsked:
    """One pending `propose_goal_draft` call (C8.23), its words as the session wrote them, not yet sanitized.
    `mode` is the draft's kind by the record's own entry of it (GOAL_MODES), never by the call; `objective`,
    `tasks`, each its id or None and its title, the budget and `auto_continue` are the call's arguments as the
    tool takes them: `budget` is a count of tokens or None, and `budget_given` says whether the call named one at
    all, since a tweak that names none keeps its goal's. `plain` is false for a draft whose own words could pass
    for a line of its result (`goal_result_of`). `auditor` is not the record's: the screen says it at each
    reading (`PiNative`), None where it says nothing. `whole` is false where a task that the call names is not among
    `tasks`, and `audited` is what the draft's own entry said of the auditor as the call was made, with which the
    dialog opens, None where it said nothing (CC-260)."""
    call_id: str
    asked_at: float | None
    mode: str
    objective: str
    tasks: tuple[tuple[str | None, str], ...] = ()
    budget: int | None = None
    budget_given: bool = False
    auto_continue: bool = True
    plain: bool = True
    auditor: bool | None = None
    whole: bool = True
    audited: bool | None = dataclasses.field(default=None, compare=False)


@dataclass(frozen=True)
class Draft:
    """An open goal draft as its entry in the record names it: its mode, its beginning and, for a tweak, the goal
    that it changes, by which one is told from another; and whether its auditor is on, which a dialog may change."""
    mode: str
    started: str
    target: str | None
    audited: bool | None = dataclasses.field(default=None, compare=False)


@dataclass(frozen=True)
class Reading:
    """What one read of a session's file says: `pending` with the call, `none`, or `unknown` with why. `dispatch`
    is a Claude transcript's alone: the script of a Code Mode session that asks, where one stands unfinished
    (`readers.claudenative.Dispatch`; C8.20), whatever the state, which is of the transcript's own calls."""
    state: str
    asked: Asked | None = None
    cause: str | None = None
    dispatch: object | None = None
    # A Claude transcript's alone: the notice of the usage limit that is the newest record of its conversation
    # (`readers.claudenative.Limit`; C8.24), whatever the state, which is of the transcript's own calls.
    limit: object | None = None
    # A Pi record's alone, with the state `none` and with `unknown` by DRAFT_UNREAD: the calls of its newest
    # assistant's message that have no result yet, each its id, its tool and its arguments, and the time of that
    # message (`readers.wardenheld.Turn.waiting`). A command that runs is one, and so is a call that pi-warden
    # holds in its dialog, which only the screen tells apart (`readers.wardenscreen`, for the state `none`); and
    # so is a goal draft's call whose draft was not read, behind which a dialog may stand. Nothing of John's is
    # typed into a session that shows any (`executors.conductor._mid_call`). A pending question carries none:
    # its call is its own, and the state says it. They are no part of what a reading is compared by: a record
    # with a call at work reads `none` as it always did.
    opening: dict | None = dataclasses.field(default=None, compare=False)
    opening_call: tuple | None = dataclasses.field(default=None, compare=False)
    enrollment: dict | None = dataclasses.field(default=None, compare=False)
    assistant_id: str | None = dataclasses.field(default=None, compare=False)
    waiting: tuple = dataclasses.field(default=(), compare=False)
    waiting_at: float | None = dataclasses.field(default=None, compare=False)
    # A Pi record's alone, whatever the state: the state of the session's goal as its record's entries last say
    # it (`readers.goalstate`), None where they say none. No part of what a reading is compared by.
    goal: "goalstate.Goal | None" = dataclasses.field(default=None, compare=False)
    # And what its lines told of the goal, None where they told nothing of one (`readers.goalstate.Told`): a
    # tail that says nothing is no record that says that there is none, so the reader keeps what stood
    # (`PiNative._note_goal`). No part of what a reading is compared by either.
    told: "goalstate.Told | None" = dataclasses.field(default=None, compare=False)
    # A Pi record's alone, and only of one that shows a `set_goal_tasks` call with no result: the goal's own tasks
    # as its entries last say them, rendered as that call's review shows them, None where they leave nothing
    # known (`readers.goaltasks`; CC-176). They only predict the review, which the screen then bears out or not
    # (`readers.goaldialogs`). No part of what a reading is compared by.
    tasks: "goaltasks.GoalTasks | None" = dataclasses.field(default=None, compare=False)
    # A Pi record's alone: the lines read are not the whole file's and do not show the message whose results
    # they hold (`_judged`): no assistant's or user's message at all, which reads `unknown`, or a turn's end
    # over results with no calls before them, which reads `none` and may hide a call that pi-warden held. A
    # longer tail would say more (`_read`, STEP_MOST). No part of what a reading is compared by.
    short: bool = dataclasses.field(default=False, compare=False)
    # A Codex record's alone: the directory of its newest turn, as that turn's own line of the record names it
    # (`readers.codexnative.Turn.where`), None where the lines read hold none. No part of what a reading is
    # compared by.
    where: str | None = dataclasses.field(default=None, compare=False)
    # A Pi record's alone (`_Last`): whether a goal draft is open, a tweak of a goal among them, by the newest entry of
    # one that the lines tell of (GOAL_ENTRY); None where they tell of none, when the last that the reader saw stands
    # (`PiNative.drafting`; CC-247). No part of what a reading is compared by.
    drafting: bool | None = dataclasses.field(default=None, compare=False)
    # A Pi record's alone (`_Last`), for the step that resumes a goal after a reply (`executors.goalresume`): the
    # text of the newest message of the user's among the lines read, None where they hold none; the time of the
    # newest message of all where it is the assistant's that ended its turn by itself (`stop`), and no goal went on
    # after it, else None; and the id of the newest continuation event of pi-goal-x's (`readers.goalstate.EVENT`),
    # the one proof that a `/goal-resume` was taken. No part of what a reading is compared by.
    said: str | None = dataclasses.field(default=None, compare=False)
    ended: float | None = dataclasses.field(default=None, compare=False)
    event: str | None = dataclasses.field(default=None, compare=False)
    # When that message of the user's and that event were written, by the record's own times (CC-247).
    said_at: float | None = dataclasses.field(default=None, compare=False)
    event_at: float | None = dataclasses.field(default=None, compare=False)
    # And for a `/goal-resume` of John's own there: the id of that message of the user's; and the time of the newest
    # message where the turn is over with no such end, pi-goal-x's `update_goal` having left the goal paused or
    # blocked, the user having broken it off, or an error or its length, None for any other.
    said_id: str | None = dataclasses.field(default=None, compare=False)
    stopped: float | None = dataclasses.field(default=None, compare=False)
    # And whether the newest message is of a turn that the user broke off.
    aborted: bool = dataclasses.field(default=False, compare=False)
    # And whether pi-warden held a call of the newest step (`readers.wardenheld`), of which the agent has said nothing
    # yet: words of the user's that came now would pass for the answer to its question (`conductor._own_way`; CC-235).
    holding: bool = dataclasses.field(default=False, compare=False)
    # A Pi record's and a Claude transcript's: the time of the newest message of the agent's among the lines read, a
    # tool call alone among them but not an empty one that ended in an error or was broken off; None where they hold
    # none. What clears a flag (`flags._spoke`; J275, CC-261). No part of what a reading is compared by.
    agent_at: float | None = dataclasses.field(default=None, compare=False)
    # And whether the newest turn among them has ended: a Pi record's newest message the agent's that ended its turn
    # (`ended`), a Claude transcript's newest turn that ended by itself with no prompt after it. A session whose
    # turn has ended is at rest for a flag whatever its listing says (`flags._at_work`). Not compared either.
    rests: bool = dataclasses.field(default=False, compare=False)
    # And the time of the newest line that begins a turn (`flags.due`, while no look has seen the session at rest): a
    # prompt of the user's, whoever typed it, the result of a question's call (Pi's `ask_user`, a Claude
    # `AskUserQuestion`), and pi-goal-x's continuation event; not Claude's `[Request interrupted by user]`. Not
    # compared either.
    begun_at: float | None = dataclasses.field(default=None, compare=False)
    # A Pi record's alone (CC-274): the request that the agent made of the user and that stands still while a turn that
    # began by itself runs (`readers.standing`), the state `none`, or another question of the session's pending; None
    # for none, and where it is what is pending itself.
    standing: object | None = dataclasses.field(default=None, compare=False)
    # And of a reading that is pending with such a request, whether the newest turn that ended is another's than the one
    # which made it: the record's newest words are none of its.
    stood: bool = dataclasses.field(default=False, compare=False)
    # A Pi record's: what the user answered in the newest box of `ask_user` that he answered, by its result's text; None
    # for none among the lines read.
    boxed: str | None = dataclasses.field(default=None, compare=False)
    # A Pi record's: the place of the file, in bytes, at which the lines read begin; None where none were read. A
    # reading that shows a request is followed by reads from there on (`PiNative._note_start`; CC-281).
    start: int | None = dataclasses.field(default=None, compare=False)

    def went_on_from(self, since: float) -> bool:
        """Whether the record shows that the session went on by itself from the question that it asked at `since`, in its
        own words, which only a message of the user's answers (CC-256): no such message is newer; or the lines read hold
        none at all, and the goal went on since. False where that is not known; but a message of his too long to be read
        (LINE_MOST) is not seen here."""
        if self.said_at is None:
            return self.event_at is not None and self.event_at >= since
        return self.said_id is not None and self.said_at <= since


NONE = Reading("none")


def unknown(cause: str) -> Reading:
    return Reading("unknown", None, cause)


# C10.1's three words for why a Pi session is unread (`PiNative.unread_sessions`), by the reader's own cause: its
# record is not where Pi's roots hold one; its host's command gave nothing; and every other, a record that was
# found and proved nothing among them.
_NO_RECORD_CAUSES = ("no-directory", "no-file")
_HOST_CAUSES = ("remote-failed", "remote-timeout", "no-destination")
# And a fourth (CC-134): the session's own Pi holds open a record that is not its directory's and that the gateway
# cannot take, by a cause that begins so (`readers.piheld`).
HELD = "held-"
RECORD_ELSEWHERE = "record_elsewhere"
# The causes of an `unknown` reading that are a screen's, the record itself having been read (C8.20, C8.23): a
# session so read is none of Health's sessions whose record cannot be read. So too a call held for Pi's question
# bridge, AWAITING_BROKER, whose record was read (CC-237).
_SCREEN_CAUSES = ("screen-unread", "screen-unfit", "screen-unwitnessed", "screen-once", AWAITING_BROKER)
# C10.1, C8.23: a Pi session whose record shows a goal draft pending and whose dialog no look has read for this
# long is one of Health's unread sessions, under a cause of its own: it waits for John, and no item says so.
DIALOG_UNREAD_AFTER_S = 60.0
DIALOG_UNREAD = "dialog_unread"
# C1.8's rule 9: how long the reader goes on asking a host's tmux server about a session that a listing lacks and
# whose pane is still there. Past it the session is left to rule 9's own bound, which has judged it by then.
PANE_ASKED_FOR_S = 300.0
ENDED_MOST = 500  # the sessions whose pane was proved gone that are kept, the oldest dropped first
_NO_DIALOG = "no-dialog"  # the log's cause of a look that read the pane and found no goal dialog in it at all


# The Pi sessions that a listing has shown at work, kept in the store (`remembered`, `remember_in`) so that a
# restart does not forget them: meta's key, and the most ids kept, the oldest dropped first.
WORKED = "pi_worked"
WORKED_MOST = 2000


def remembered(db: sqlite3.Connection) -> tuple[str, ...]:
    """The ids of the Pi sessions that the store says were seen at work, oldest first; none where it holds no
    such value or one that is no list of texts."""
    try:
        kept = json.loads(meta_get(db, WORKED) or "[]")
    except ValueError:
        return ()
    return tuple(kept) if isinstance(kept, list) and all(isinstance(one, str) for one in kept) else ()


def remember_in(db: sqlite3.Connection) -> Callable[[tuple[str, ...]], None]:
    """What keeps in `db` the ids that the reader tells it (`PiNative`'s `remember`): ids, and no word of a
    session."""
    def remember(worked: tuple[str, ...]) -> None:
        with txn(db):
            meta_set(db, WORKED, json.dumps(list(worked), separators=(",", ":")))
    return remember


# Where the reads of the Pi sessions whose record shows a request begin (`PiNative._note_start`; CC-281), kept in the
# store so that a restart, whose first read is a tail, does not close the item of a request that lies before it, his
# answer waiting maybe: meta's key, and the most sessions kept, the oldest dropped first.
STARTS = "pi_starts"
STARTS_MOST = 500


def remembered_starts(db: sqlite3.Connection) -> dict[str, tuple]:
    """By session id, what `PiNative._note_start` kept, as the store has it; nothing where that is out of its form."""
    try:
        return {session_id: (tuple(file) if isinstance(file, list) else file, int(size), int(start))
                for session_id, (file, size, start) in json.loads(meta_get(db, STARTS) or "{}").items()}
    except (AttributeError, TypeError, ValueError):
        return {}


def remember_starts_in(db: sqlite3.Connection) -> Callable[[dict[str, tuple]], None]:
    """What keeps in `db` the starts that the reader tells it (`PiNative`'s `remember_starts`): files and places."""
    def remember(starts: dict[str, tuple]) -> None:
        with txn(db):
            meta_set(db, STARTS, json.dumps(starts, separators=(",", ":")))
    return remember


def begun(since: tuple | None, file: object, size: int, most: int) -> int | None:
    """The place at which a read of `file`, `size` bytes long, begins by `since`, what `PiNative._note_start` kept of
    the session; None, for the tail, where that is of another file or of a longer one, or lies more than `most` back."""
    if since is None or since[0] != file or not max(since[1:]) <= size <= since[2] + most:
        return None
    return since[2]


def unread_cause(cause: str | None) -> str:
    """C10.1's word for the cause of an `unknown` reading of a Pi session: `no_record`, `host_unread`,
    `record_elsewhere` or `unreadable`, the last for every cause that is none of the others, one that a later
    reader gives too."""
    if cause in _NO_RECORD_CAUSES:
        return "no_record"
    if cause is not None and cause.startswith(HELD):
        return RECORD_ELSEWHERE
    return "host_unread" if cause in _HOST_CAUSES else "unreadable"


def roots_of(cfg: "Config") -> tuple[Path, ...]:
    """Where the gateway of `cfg` finds the Pi sessions' directories: Pi's own two in production (PI_ROOTS); in
    development one directory of the development fleet's under the state directory, so that no gateway but
    production's reads a real session's file."""
    return PI_ROOTS if cfg.env == "prod" else (cfg.state_dir / "fleet" / "pi" / "agent-deck",)


def ssh_program(platform: str) -> str:
    """The ssh that reads a remote's files, on `platform` (`sys.platform`): on macOS the system's own, by its
    path, and never one found on PATH, since Local Network privacy there refuses fresh LAN dials from a Nix-built
    ssh in a launchd agent's lineage, and Apple's own is exempt (the director's monitor_sessions.py has the same
    line for the same reason); elsewhere the one on PATH."""
    return "/usr/bin/ssh" if platform == "darwin" else "ssh"


SSH = ssh_program(sys.platform)


def call_key(session_id: str, call_id: str) -> str:
    """The key of one `ask_user` call of one session, 64 lowercase hex: the SHA-256 of the two, by which its item is
    named (`page:` and its first 32 hex, C0.5) and known again."""
    return hashlib.sha256(f"pi-ask-user\0{session_id}\0{call_id}".encode("utf-8", "surrogatepass")).hexdigest()


def tail_lines(data: bytes, *, whole: bool) -> list[bytes]:
    """The complete lines of `data`, a file's end: without its first line unless `whole` says that `data` begins
    where the file does, since that line is cut at an unknown place; and without a last line that no line feed ends,
    which is still being written. Blank lines are left out."""
    lines = data.split(b"\n")
    lines.pop()  # what follows the last line feed: nothing, or a line not yet whole
    if not whole and lines:
        lines.pop(0)
    return [line for line in lines if line.strip()]


def goal_lines(lines: Iterable[bytes]) -> list[bytes]:
    """The lines of `lines`, a record's in its order, that are taken from further back than its tail. For the
    session's goal: the last GOAL_LINES that may tell of one (`readers.goalstate.may_tell`), and none of them
    where they are more than GOAL_MOST together, since the older ones in their place would say what is no longer
    so. And after them, for a pending `propose_goal_draft` call (C8.23): the last DRAFT_LINES lines that name a
    draft's entry as their own member, `pi-goal-draft`, of which the newest that lies before the tail says
    whether a draft was open when the call was made, and of which kind (`judge`); none of them where they are
    more than LINE_MOST together, their line feeds counted, for the same reason."""
    taken, drafts = deque(maxlen=GOAL_LINES), deque(maxlen=DRAFT_LINES)
    for line in lines:
        if goalstate.may_tell(line):
            taken.append(line)
        elif _DRAFTS.search(line):
            drafts.append(line)
    found = list(taken) if sum(len(line) + 1 for line in taken) <= GOAL_MOST else []
    return [*found, *drafts] if sum(len(line) + 1 for line in drafts) <= LINE_MOST else found


def judge(lines: list[bytes] | list[str], *, whole: bool, earlier: Sequence[bytes] | Sequence[str] = (),
          said: Sequence[bytes] | Sequence[str] = ()) -> Reading:
    """`_judged`'s reading of a session file's lines, with what they say of the session's goal
    (`readers.goalstate`; `Reading.goal`, `Reading.told`), which is read of every line, whatever the reading.
    `earlier` are lines of the record from further back than `lines` (`goal_lines`), of which two things alone
    are taken, before the lines' own: the goal, and the newest entry of a goal draft that is none of `lines`,
    which says whether a `propose_goal_draft` call of `lines` was made with a draft open (`_judged`). Of the
    goal, the tail's own lines among them say again what they say there; of a draft they are left to their
    place in the tail, since an entry written after a call is not the one the call was made under.

    And where the reading shows a `set_goal_tasks` call with no result, what the same lines say of the goal's
    own tasks (`readers.goaltasks`; `Reading.tasks`), the earlier ones before the lines' own, as for the goal;
    and before those `said`, the one line from further back that is taken for the tasks alone
    (`readers.goaltasks.newest`), of which the goal's state is told nothing."""
    goal, own = goalstate.Tracker(), goaltasks.OwnTasks()
    for line in said:
        _tell((own,), line, _entry(line))
    draft, drafted, within = None, False, set(lines) if earlier else ()
    for line in earlier:
        entry = _entry(line)
        _tell((goal, own), line, entry)
        if entry is not None and entry.get("type") == "custom" and entry.get("customType") == GOAL_ENTRY \
                and line not in within:
            draft, drafted = _draft(entry.get("data")), True
    last = _Last(draft is not None if drafted else None)
    requests = Requests()
    reading = _judged(lines, whole, (goal, own, last), requests, draft, drafted)
    if reading.state != "unknown" and requests.request is not None:
        if reading.state == "none" and not reading.waiting and last.over:
            reading = Reading("pending", requests.request, stood=not requests.newest)
        else:
            # It is read, so no step further back is wanted: one may show an older hold in its place (CC-281)
            reading = dataclasses.replace(reading, standing=requests.request, short=False)
    if (reading.state == "pending" or reading.waiting) and any(
            "agent-inbox." in line if isinstance(line, str) else b"agent-inbox." in line for line in lines):
        from agent_inbox import questionbridge
        reading = questionbridge.markers(reading, lines)
    if isinstance(reading.asked, suggested.Suggested) and reading.opening is not None:
        reading = dataclasses.replace(reading, state="none", asked=None)  # a bridge's opening stands: no poll
    if _reviews(reading):
        reading = dataclasses.replace(reading, tasks=own.tasks())
    reading = dataclasses.replace(reading, drafting=last.drafting)
    told = goal.told()
    reading = dataclasses.replace(reading, said=last.said, ended=last.ended, event=last.event,
                                  said_id=last.said_id, said_at=last.said_at, event_at=last.event_at,
                                  stopped=last.stopped, aborted=last.aborted, holding=last.holding,
                                  agent_at=last.agent_at, rests=last.rests, begun_at=last.begun_at, boxed=last.boxed)
    return reading if told is None else dataclasses.replace(reading, goal=told.goal, told=told)


# A `custom_message` that begins no turn: pi-goal-x's word of a goal's audit. Every other one that comes while the
# session is at its prompt begins one, as 7,210 of 7,211 did in the records of a week (CC-274): a goal's continuation,
# agent-mail's, a background command's end, a subagent's.
AUDIT_EVENT = "pi-goal-audit-event"
TASKS_SET = "Task list set and confirmed"  # what pi-goal-x's `set_goal_tasks` answers once its list was confirmed


class _Last:
    """What a record's lines say last of its conversation and its goal's going on (`Reading.said`, `Reading.ended`,
    `Reading.event`), told each line's object as the goal's trackers are (`_tell`): a line that could not be read
    leaves nothing of the conversation known. `drafting` is what is known of a goal draft before the first line."""

    def __init__(self, drafting: bool | None = None) -> None:
        self.drafting = drafting
        self.said: str | None = None
        self.ended: float | None = None
        self.event: str | None = None
        self.said_id: str | None = None
        self.said_at: float | None = None
        self.event_at: float | None = None
        self.stopped: float | None = None
        self.agent_at: float | None = None
        self.begun_at: float | None = None
        self.rests = self.over = False
        self.boxed: str | None = None
        self.aborted = self.holding = False

    def note(self, entry: dict | None) -> None:
        message = entry.get("message") if entry is not None and entry.get("type") == "message" else None
        if entry is None:
            self.said = self.said_id = self.ended = self.stopped = None
            self.aborted = self.over = False
        elif isinstance(message, dict) and message.get("role") in ("user", "assistant", "toolResult"):
            end = message.get("stopReason") if message.get("role") == "assistant" else None
            at = zoned_seconds(entry.get("timestamp")) or 0.0  # no time: long ago
            self.ended, self.aborted = at if end == "stop" else None, end == "aborted"
            if message["role"] == "assistant" and (end not in ("error", "aborted") or _said(message.get("content"))):
                self.agent_at = at
            self.holding = message["role"] == "toolResult" and (
                self.holding or wardenheld.HEAD.match(wardenheld._text(message.get("content"))) is not None)
            goal = (message["details"].get("goal") if isinstance(message.get("details"), dict) else None) or {}
            over = end in ("aborted", "error", "length") or (
                message.get("toolName") == "update_goal" and isinstance(goal, dict)
                and goal.get("status") in suggested.RESUMABLE)
            self.stopped = at if over else None
            self.rests = message["role"] == "assistant" and (end == "stop" or over)  # its turn over, at an end
            if message["role"] == "user" or (message["role"] == "toolResult" and message.get("toolName") == "ask_user"):
                self.begun_at = at
            if message.get("toolName") == goaltasks.TASKS_TOOL and isinstance(goal, dict) \
                    and goal.get("status") in suggested.RESUMABLE \
                    and (wardenheld._text(message.get("content")) or "").startswith(TASKS_SET):
                self.ended = at  # confirmed on a goal that is not at work, it ends the turn with no word after it
            # At its prompt until something new comes; not after an error, from which Pi may be trying again
            self.over = self.ended is not None or (self.stopped is not None and end != "error")
            if message.get("toolName") == "ask_user" and (message.get("details") or {}).get("cancelled") is False:
                self.boxed = wardenheld._text(message.get("content"))
            if message.get("role") == "user":
                self.said, self.said_id = wardenheld._text(message.get("content")), entry.get("id")
                self.said_at = at
        elif entry.get("type") == "custom_message" and entry.get("customType") != AUDIT_EVENT:
            at, event = zoned_seconds(entry.get("timestamp")), entry.get("customType") == goalstate.EVENT
            if event and isinstance(entry.get("id"), str):
                self.event, self.event_at = entry["id"], at
            stands = event and (entry.get("details") or {}).get("status") in suggested.RESUMABLE  # sets nothing going
            if not stands and (event or self.rests or self.over):  # (a turn that runs takes any other as its own)
                self.ended = self.stopped = None
                self.rests, self.over, self.begun_at = False, False, at or self.begun_at
        elif entry.get("type") == "custom" and entry.get("customType") == GOAL_ENTRY:
            self.drafting = _draft(entry.get("data")) is not None


def carried(shown: "Reading", record: "Reading") -> "Reading":
    """`shown`, a reading made for what a look at the pane found in place of `record`, the record's own, with the
    record's word for a flag kept on it: the time of the agent's newest message and whether its turn has ended
    (`Reading.agent_at`, `Reading.rests`, `Reading.begun_at`; CC-261), and the request that stands (`Reading.standing`).
    Else the very question that should clear a flag stays hidden while its dialog stands. `shown` itself where it says
    the same, or is `record`."""
    said = (record.agent_at, record.rests, record.begun_at, record.standing)
    if shown is record or (shown.agent_at, shown.rests, shown.begun_at, shown.standing) == said:
        return shown
    return dataclasses.replace(shown, agent_at=record.agent_at, rests=record.rests, begun_at=record.begun_at,
                               standing=record.standing)


def _said(content: object) -> bool:
    """Whether an agent's message says anything: a block of text that is not blank, or a tool call."""
    return isinstance(content, list) and any(
        isinstance(block, dict) and (block.get("type") == "toolCall"
                                     or (block.get("type") == "text" and str(block.get("text") or "").strip()))
        for block in content)


def _reviews(reading: Reading) -> bool:
    """Whether `reading` shows a `set_goal_tasks` call with no result, whose dialog reviews a task list."""
    return any(tool == goaltasks.TASKS_TOOL for _, tool, _ in reading.waiting)


def _tell(told: tuple, line: bytes | str, entry: dict | None) -> None:
    """Tell each of `told`, the goal's state and its tasks (`readers.goalstate.Tracker`,
    `readers.goaltasks.OwnTasks`), the line `line` of a record, whose object is `entry`: a line that could not be
    read is told only where it names a word of a goal's as its own member (`readers.goalstate.may_tell`), since
    it may then have been the goal's newest; any other, one too long to be parsed among them, is none of a
    goal's."""
    if entry is not None or goalstate.may_tell(line):
        for one in told:
            one.note(entry)


def _judged(lines: list[bytes] | list[str], whole: bool, told: tuple, requests: Requests,
            draft: Draft | None = None, drafted: bool = False) -> Reading:
    """The reading of a session file's lines, oldest first; `whole` says that they are all of the file's entries,
    and not only its tail's. Each of `told` is told each line's object (`_tell`). `draft` is the newest entry of
    a goal draft from before the lines, as `_draft` reads it, and `drafted` whether there was one.

    Only `message` entries decide. An assistant's message replaces what is pending with the `ask_user` calls of its
    content, where its `stopReason` is `toolUse`, and with nothing otherwise, since a call of a turn that stopped,
    failed or was aborted is not run. A user's message ends whatever was pending: the session went on. A
    `toolResult` message ends the call that its `toolCallId` names, answered or cancelled. Every other entry, the
    header, a `custom` and a `custom_message` among them, and every other role change nothing.

    A `propose_goal_draft` call is pending as an `ask_user` call is (C8.23), but only as the call of a draft that
    the record says is open: pi-goal-x writes a `custom` entry of each draft when it begins, and the same entry
    again with `clearedAt` when it ends (`_draft`). The call is taken with the kind of the draft that was open
    when it was made, and stands only while the newest such entry is that draft's still, by its mode and its
    beginning, and not cleared. A call with no open draft before it, a draft's entry out of its form, and a call
    whose arguments the tool itself would refuse open no dialog, and are no call here at all.

    But a draft may begin long before its call, a tweak's interview between them, and a tail holds only a
    record's last bytes (CC-144). So where the lines are not the whole file and hold no entry of any draft
    before the call, nor did `draft` come with them, a pending call of the tool is the call of a draft that was
    not read: whether its dialog stands is not known, and the reading is `unknown` by DRAFT_UNREAD, never
    `none`; unless an entry after the call says that the draft is over. The record is then looked through
    further back for that entry (`read_file`; on another host at the next round).

    The state is known once an assistant's or a user's message has been read, or from the start where the lines are
    the whole file. A line that is no JSON object, a `message` entry with no message, and a line too long to be
    read that may be the conversation's (a `message` longer than MESSAGE_MOST, a goal draft's entry, and any
    longer than LINE_MOST whose first bytes do not say its type) hold something unknown, which may have been a
    question or its answer: after such a line the state is unknown again until the next assistant's or user's
    message. A long line of any other type is passed over (`_apart`; CC-157). The reading is `unknown` where the state is; else `pending`
    with the first call of the newest assistant's message that is not answered, where no earlier call of that
    message waits for its result; else `none`. Pi runs a message's calls one after another, so only the first
    call that waits can have begun, and stand in a dialog or a box: a call behind it is no question yet, and the
    reading is made as where none is pending, with that first call alone waiting (CC-237).

    And where no call is pending, `judge` makes the reading `pending` with what the agent last asked the user to type,
    where that stands still and the session is at its prompt (`readers.standing`, told each message here as `requests`;
    CC-274): a call that pi-warden held, or the replies that the agent's words suggest (CC-234). No dialog is open for
    either, and the answer is the user's next message. While a turn that began by itself runs, the reading is `none` as
    any session's at work, and carries the request (`Reading.standing`). A reading of `none` carries the calls of the
    newest assistant's message that have no result yet (`Reading.waiting`), for the reader that looks at the pane for
    pi-warden's dialog."""
    pending: dict[str, Asked | GoalAsked] = {}
    turn = wardenheld.Turn()  # what the entries say of the calls at work
    known, cause = whole, "no-message"
    drafts: dict[str, Draft] = {}  # by the id of a pending goal call: the draft that was open when it was made
    undrafted: set[str] = set()  # the ids of the pending goal calls that were made with no entry of a draft read
    for line in lines:
        entry = _message(line)
        _tell(told, line, entry)
        if entry is None:
            if _apart(line):  # a long line that is no message and no draft's entry: none of the conversation's
                continue
            known, cause = False, "bad-line"
            turn.reset()
            requests.reset()
            continue
        if entry.get("type") == "custom" and entry.get("customType") == GOAL_ENTRY:
            draft, drafted = _draft(entry.get("data")), True
            if draft is None:
                undrafted.clear()  # the draft is over, whichever it was; an open one may be the call's own, again
        if entry.get("type") == "custom_message" and entry.get("customType") == goalstate.EVENT \
                and (entry.get("details") or {}).get("status") == "active":
            requests.goes_on()
        if entry.get("type") != "message":
            continue
        message = entry.get("message")
        if not isinstance(message, dict):
            known, cause = False, "bad-line"
            turn.reset()
            requests.reset()
            continue
        turn.note(entry, message)
        requests.note(entry, message)
        role = message.get("role")
        if role in _ENDS:
            known = True
            pending = _asked(entry, message, draft) if role == "assistant" else {}
            drafts = {call_id: draft for call_id, asked in pending.items() if isinstance(asked, GoalAsked)}
            # The calls that a draft would make pending, were one open: a user's message has none, and those of
            # `ask_user` among them are pending already, which is looked at first
            undrafted = set() if drafted or whole else set(_asked(entry, message, _ANY_DRAFT))
        elif role == "toolResult":
            pending.pop(message.get("toolCallId"), None)
            undrafted.discard(message.get("toolCallId"))
    if not known:
        # Lines that show no assistant's or user's message at all, which a whole file's never are: a longer
        # tail may show one (`Reading.short`)
        return Reading("unknown", None, cause, short=cause == "no-message")
    # A goal call stands only while its own draft is the newest and open still
    pending = {call_id: asked for call_id, asked in pending.items() if drafts.get(call_id, draft) == draft}
    waiting = turn.waiting()
    if pending:
        first = next(iter(pending.values()))
        if first.call_id not in [call_id for call_id, _, _ in waiting[1:]]:
            return Reading("pending", first)
        waiting = waiting[:1]  # it waits behind an earlier call of its message: its tool has not begun
    if undrafted.difference(pending):  # with its calls: no question is read, and a dialog may stand all the same
        return Reading("unknown", None, DRAFT_UNREAD, waiting=waiting, waiting_at=turn.called_at())
    if waiting:
        return Reading("none", waiting=waiting, waiting_at=turn.called_at())
    # A turn's end over results whose calls these lines do not hold: one of them may be a held call's
    return Reading("none", short=True) if not whole and turn.orphaned() else NONE


_ANY_DRAFT = Draft("goal", "", None)  # a draft that stands for one not read, to ask which calls would open a dialog


def _draft(data: object) -> Draft | None:
    """The open draft that the `data` of a `pi-goal-draft` entry names; None for one that is cleared, and for one
    out of the form that was captured: another `version`, a `mode` that is none of GOAL_MODES, no `startedAt`, a
    tweak that names no goal."""
    if not isinstance(data, dict) or data.get("version") != GOAL_ENTRY_VERSION or isinstance(data["version"], bool):
        return None
    mode, started, target = data.get("mode"), data.get("startedAt"), data.get("targetGoalId")
    if mode not in GOAL_MODES or not isinstance(mode, str) or _text(started) is None or "clearedAt" in data:
        return None
    if mode == "tweak" and _text(target) is None:
        return None
    audited = data.get("auditorEnabled")
    return Draft(mode, started, target if mode == "tweak" else None, audited if isinstance(audited, bool) else None)


def _entry(line: bytes | str) -> dict | None:
    """The JSON object that `line` is; None for a line too long to be parsed, or that is none."""
    return _entry_of(line, LINE_MOST)


def _typed(line: bytes | str) -> str | None:
    """The `type` that `line` names as its first member, as Pi writes every entry, read from its first bytes
    without parsing it; None where it begins otherwise."""
    found = (_TYPED_BYTES if isinstance(line, bytes) else _TYPED_TEXT).match(line)
    if found is None:
        return None
    return found[1].decode("ascii") if isinstance(line, bytes) else found[1]


def _message(line: bytes | str) -> dict | None:
    """`_entry`, but for a line longer than LINE_MOST whose first bytes say that it is a `message`: the JSON
    object that it is, where it is no longer than MESSAGE_MOST (CC-157)."""
    if len(line) <= LINE_MOST:
        return _entry(line)
    return _entry_of(line, MESSAGE_MOST) if _typed(line) == "message" else None


def _apart(line: bytes | str) -> bool:
    """Whether `line`, one that was not read, is none of the conversation's by its own word (CC-157): longer
    than LINE_MOST, its first bytes naming a `type` that is not `message`, and no entry of a goal draft's,
    which says whether a `propose_goal_draft` call opened a dialog. A compaction's summary and a provider's
    stored response are such lines, and the commonest long ones. A long line that begins otherwise, and every
    short line that cannot be read, may have been a question or its answer."""
    if len(line) <= LINE_MOST or _typed(line) in (None, "message"):
        return False
    return (_DRAFTS if isinstance(line, bytes) else _DRAFTS_TEXT).search(line) is None


def _entry_of(line: bytes | str, most: int) -> dict | None:
    """The JSON object that `line` is; None for a line longer than `most`, which is not parsed, and for one that
    is none. The Claude reader's lines have a bound of their own (`readers.claudenative`)."""
    if len(line) > most:
        return None
    try:
        entry = json.loads(line)
    except (ValueError, RecursionError):
        return None
    return entry if isinstance(entry, dict) else None


def _asked(entry: dict, message: dict, draft: Draft | None = None) -> dict[str, Asked | GoalAsked]:
    """The `ask_user` calls of an assistant's message whose turn ended to use its tools, by their ids, in order;
    and among them its `propose_goal_draft` calls, each as the call of `draft`, the goal draft that the record
    says is open, where there is one and the call is one that opens a dialog (`_goal_call`)."""
    content = message.get("content")
    if message.get("stopReason") != "toolUse" or not isinstance(content, list):
        return {}
    at = entry.get("timestamp")
    asked_at = zoned_seconds(at) if isinstance(at, str) else None
    found = {}
    for block in content:
        if not (isinstance(block, dict) and block.get("type") == "toolCall" and isinstance(block.get("id"), str)
                and block["id"]):
            continue
        if block.get("name") == ASK_TOOL:
            found.setdefault(block["id"], _call(block["id"], asked_at, block.get("arguments")))
        elif block.get("name") == GOAL_TOOL and draft is not None and block["id"] not in found:
            goal = _goal_call(block["id"], asked_at, draft, block.get("arguments"))
            if goal is not None:
                found[block["id"]] = goal
    return found


def _goal_call(call_id: str, asked_at: float | None, draft: Draft, arguments: object) -> GoalAsked | None:
    """The call as its arguments give it (pi-goal-x's `propose_goal_draft`): `objective`, the whole goal;
    `tasks`, each an object with a `title` and, where it is text, an `id`, GOAL_TASKS_MOST of them at most;
    `token_budget`, a whole number above zero, anything else reading as none; and `auto_continue`, on unless it
    is false, as the tool reads it. None for a call with no objective, which the tool refuses before any dialog.
    `block_completion` is not read. `plain` is false where any text among the arguments, at any depth, holds
    the words that end a result's summary (`_SUMMARY_END`)."""
    args = arguments if isinstance(arguments, dict) else {}
    objective = _text(args.get("objective"))
    if objective is None:
        return None
    tasks, given = [], args.get("tasks") if isinstance(args.get("tasks"), list) else ()
    for one in given:
        title = _text(one.get("title")) if isinstance(one, dict) else None
        if title is not None and len(tasks) < GOAL_TASKS_MOST:
            tasks.append((_text(one.get("id")), title.strip()))
    budget = args.get("token_budget")
    return GoalAsked(call_id, asked_at, draft.mode, objective.strip(), tuple(tasks),
                     budget if type(budget) is int and budget > 0 else None, "token_budget" in args,
                     args.get("auto_continue") is not False, plain=not _holds(args, _SUMMARY_END),
                     whole=len(tasks) == len(given), audited=draft.audited)


def _holds(value: object, words: str) -> bool:
    """Whether any text in `value`, a call's arguments, holds `words`: its strings, and those of its lists and
    objects, their keys among them, at any depth."""
    if isinstance(value, str):
        return words in value
    if isinstance(value, dict):
        return any(_holds(key, words) or _holds(one, words) for key, one in value.items())
    return isinstance(value, list) and any(_holds(one, words) for one in value)


def _call(call_id: str, asked_at: float | None, arguments: object) -> Asked:
    """The call as its arguments give it (pi-ask-user's `AskParams`): `question`, `context`, `options`,
    `allowMultiple`, which says whether a choice of one option answers it, and `displayMode`, read only for
    whether the call itself asks for an overlay; and for a batch `questions`, each with the first three. An
    argument of another type than its own reads as absent; and `allowFreeform`, which gives the box the row of a
    typed answer unless it is false (C8.19). The others are not read: `allowComment`, which adds a row to the box
    that the gateway never chooses, and `singleSelectLayout`, `contextExpanded`, `overlayToggleKey`, `commentToggleKey` and `timeout`,
    which say how it is drawn and how long it waits: what the box shows is read from the terminal before a key is
    sent (`executors.native`)."""
    args = arguments if isinstance(arguments, dict) else {}
    entries = [asked for asked in args.get("questions") or () if isinstance(asked, dict)
               and _text(asked.get("question")) is not None] if isinstance(args.get("questions"), list) else []
    batch = tuple((asked["question"], _text(asked.get("context")), _options(asked.get("options")))
                  for asked in entries)
    return Asked(call_id, asked_at, _text(args.get("question")), _text(args.get("context")),
                 _options(args.get("options")), batch, args.get("allowMultiple") is True,
                 args.get("displayMode") == "overlay",
                 batch_multiple=tuple(asked.get("allowMultiple") is True for asked in entries),
                 freeform=args.get("allowFreeform") is not False,
                 batch_freeform=tuple(asked.get("allowFreeform") is not False for asked in entries))


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


_TITLE_KEYS = ("title", "label", "text", "value", "name", "option")  # pi-ask-user's OPTION_TITLE_KEYS, in its order


def _options(value: object) -> tuple[tuple[str, str | None], ...]:
    """A question's options as pi-ask-user itself takes them (its `coerceOption`), so that the options here are the
    rows of its box, in its order: a string, a whole number or a boolean is its own text; an object's title is the
    first of `_TITLE_KEYS` that is a string with something in it, and its description its `description` where
    that is one too. Each title is trimmed, as the box shows it. One in any other form is left out, as the box
    leaves it out; a number that is no whole one is left out here, its text being JavaScript's to say."""
    found = []
    for one in value if isinstance(value, list) else ():
        if isinstance(one, bool):
            found.append(("true" if one else "false", None))
        elif isinstance(one, int):
            found.append((str(one), None))
        elif isinstance(one, str) and one.strip():
            found.append((one.strip(), None))
        elif isinstance(one, dict):
            title = next((one[key] for key in _TITLE_KEYS if isinstance(one.get(key), str) and one[key].strip()), None)
            if title is not None:
                found.append((title.strip(), _text(one.get("description"))))
    return tuple(found)


def result_of(lines: Sequence[bytes] | Sequence[str], call_id: str) -> dict | None:
    """What the session's file says came of the call `call_id`: the newest `toolResult` message among `lines` whose
    `toolCallId` it is, as pi-ask-user writes one (its `execute`): `text`, its content's text, `User answered:
    <the answer>` or `User cancelled the question`; and from its `details`, where they are in their form:
    `cancelled`; `kind`, the response's, `selection` or `freeform`; `selections`, the titles chosen; and `comment`.
    Each is None where the result does not give it in its form. None where no result names the call."""
    message = _result_message(lines, call_id)
    if message is None:
        return None
    content, details = message.get("content"), message.get("details")
    text = content if isinstance(content, str) else "".join(
        block["text"] for block in content if isinstance(block, dict) and isinstance(block.get("text"), str)
    ) if isinstance(content, list) else ""
    details = details if isinstance(details, dict) else {}
    response = details.get("response") if isinstance(details.get("response"), dict) else {}
    return {"text": text, "selections": _selections(response),
            "comment": response.get("comment") if isinstance(response.get("comment"), str) else None,
            "cancelled": details.get("cancelled") if isinstance(details.get("cancelled"), bool) else None,
            "kind": response.get("kind") if isinstance(response.get("kind"), str) else None}


# What came of a goal draft's dialog (C8.23), as pi-goal-x's `propose_goal_draft` writes it. A result that the
# dialog's choice made begins with a summary of the proposal, which ends in these two lines, one after the other,
# the second beginning with _SUMMARY_END; then a blank line; then one fixed line, by which the result is read.
_CONTINUATION = "Automatic continuation: "
_SUMMARY_END = "Independent auditor: "
_SWITCH = ("enabled", "disabled")
GOAL_CREATED, GOAL_TWEAKED, GOAL_CONTINUED, GOAL_CANCELLED = "created", "tweaked", "continued", "cancelled"
GOAL_UNKNOWN = "unknown"
# The fixed line after the summary, whole, and what it says came of the call.
_GOAL_LINES = {
    "\u2713 Goal created and focused.": GOAL_CREATED,
    "Goal tweak confirmed and applied.": GOAL_TWEAKED,
    "Goal draft refinement requested. The goal was not changed; ask what the user wants revised before proposing "
    "again.": GOAL_CONTINUED,
}
# A cancelled draft's line goes on to name pi-goal-x's commands, which a setting renames: it is read by its head.
_GOAL_CANCELLED_HEAD = "Draft cancelled; no goal was created."
# A Confirm that pi-goal-x then refused: the result has no summary and BEGINS with one of these, by which its
# class is known; nothing was created or changed.
GOAL_NOT_DONE = {
    "Goal tweak was not applied:": "tweak_not_applied",
    "The goal changed while drafting": "goal_changed",
    "Goal draft confirmation failed:": "dialog_failed",
}


def goal_result_of(lines: Sequence[bytes] | Sequence[str], call_id: str, *, plain: bool = True) -> str | None:
    """What the session's file says came of the `propose_goal_draft` call `call_id` (C8.23), by the text of the
    newest `toolResult` message that names it; None where none does. Its `isError` is never read: pi-goal-x
    writes it false whatever came of the call.

    - A text that BEGINS with a head of GOAL_NOT_DONE: that head's class, a Confirm that was refused.
    - Else the one line after the summary's end, the first place where a line of `Automatic continuation:` is
      followed by a line of `Independent auditor:`, each saying `enabled` or `disabled`, and then by a blank
      line: GOAL_CREATED, GOAL_TWEAKED, GOAL_CONTINUED or GOAL_CANCELLED, by the line (`_GOAL_LINES`,
      `_GOAL_CANCELLED_HEAD`). The text's start and its end are not looked at for it: the summary holds the
      draft's own words, and a goal's report repeats them after the line.
    - GOAL_UNKNOWN for anything else; and, with `plain` false, for every result that is read by the summary:
      a draft whose own words hold `Independent auditor: ` could end a summary of its own making before the
      real one (`GoalAsked.plain`)."""
    message = _result_message(lines, call_id)
    if message is None:
        return None
    content = message.get("content")
    text = content if isinstance(content, str) else "".join(
        block["text"] for block in content if isinstance(block, dict) and isinstance(block.get("text"), str)
    ) if isinstance(content, list) else ""
    for head, why in GOAL_NOT_DONE.items():
        if text.startswith(head):
            return why
    if not plain:
        return GOAL_UNKNOWN
    said = text.split("\n")
    for at in range(1, len(said) - 2):
        if said[at - 1] in [_CONTINUATION + word for word in _SWITCH] \
                and said[at] in [_SUMMARY_END + word for word in _SWITCH]:
            if said[at + 1] != "":
                return GOAL_UNKNOWN
            line = said[at + 2]
            return GOAL_CANCELLED if line.startswith(_GOAL_CANCELLED_HEAD) else _GOAL_LINES.get(line, GOAL_UNKNOWN)
    return GOAL_UNKNOWN


def _result_message(lines: Sequence[bytes] | Sequence[str], call_id: str) -> dict | None:
    """Never credit an older result to a reopened call with the same provider id."""
    for line in reversed(lines):
        entry = _entry(line)
        message = entry.get("message") if entry is not None and entry.get("type") == "message" else None
        if not isinstance(message, dict):
            continue
        if message.get("role") == "toolResult" and message.get("toolCallId") == call_id:
            return message
        content = message.get("content")
        if message.get("role") == "assistant" and isinstance(content, list) and any(
                isinstance(b, dict) and b.get("type") == "toolCall" and b.get("id") == call_id for b in content):
            return None
    return None


def _selections(response: dict) -> tuple[str, ...] | None:
    """The titles that a response names as chosen (`selections`); None where it gives none in their form."""
    selections = response.get("selections")
    return tuple(selections) if isinstance(selections, list) and all(
        isinstance(one, str) for one in selections) else None


def batch_result_of(lines: Sequence[bytes] | Sequence[str], call_id: str) -> dict | None:
    """What the session's file says came of the call `call_id`, a call of several questions (`result_of`), as
    pi-ask-user writes a batch's result (its `runBatch`: `details` `{kind: "batch", questions, answers,
    cancelled}`): `cancelled`, and `answers`, for each entry of `details.answers`, a question each in the
    questions' order, the titles chosen, where the entry is `answered` by a `selection` and nothing else, and
    None in its place for any other: skipped, typed, or chosen with a comment; and `typed`, for each entry the
    words of an answer typed, where the entry is `answered` by a response of the kind `freeform` and nothing else
    (its `createFreeformResponse`: `{kind: "freeform", text}`), None in its place for any other. Both are None
    where the result is no batch's or gives its answers in no form. None where no result names the call."""
    message = _result_message(lines, call_id)
    if message is None:
        return None
    details = message.get("details") if isinstance(message.get("details"), dict) else {}
    given = details.get("answers") if details.get("kind") == "batch" else None
    answers = typed = None
    if isinstance(given, list):
        answers = tuple(_batch_answer(one) for one in given)
        typed = tuple(_batch_typed(one) for one in given)
    return {"answers": answers, "typed": typed,
            "cancelled": details.get("cancelled") if isinstance(details.get("cancelled"), bool) else None}


def _batch_answer(entry: object) -> tuple[str, ...] | None:
    response = entry.get("response") if isinstance(entry, dict) and entry.get("status") == "answered" else None
    if not isinstance(response, dict) or response.get("kind") != "selection" or "comment" in response:
        return None
    return _selections(response)


def _batch_typed(entry: object) -> str | None:
    response = entry.get("response") if isinstance(entry, dict) and entry.get("status") == "answered" else None
    if not isinstance(response, dict) or response.get("kind") != "freeform" or "comment" in response \
            or "selections" in response or not isinstance(response.get("text"), str):
        return None
    return response["text"]


# A session of this host.

def _newest_in(directory: Path) -> tuple[Path, os.stat_result] | Reading:
    """The newest session file of `directory`, with its status as listed. The directory is held to what the
    director's reader holds it to (`thread_transcript.py`): this user's own, and no symbolic link; and here a
    directory besides. Its mode is not checked, there or here: whatever its mode, nothing in it is read but a
    regular file of this user's own, opened without following a link, and no other user can make such a file.
    The file is the regular file of this user's named
    `*.jsonl`, no symbolic link, with the latest modification time, and of two at one time the one whose name sorts
    last, since a name begins with its timestamp. An `unknown` reading where the directory is missing
    (`no-directory`), where it holds no such file (`no-file`), and where it proves nothing at all: it is a symbolic
    link, is not this user's or is no directory, or holds more than FILES_MOST entries."""
    try:
        listed = os.lstat(directory)
    except FileNotFoundError:
        return unknown("no-directory")
    except OSError:
        return unknown("directory-unreadable")
    if not stat.S_ISDIR(listed.st_mode) or listed.st_uid != os.getuid():
        return unknown("directory-not-owned")
    best = None
    try:
        with os.scandir(directory) as entries:
            for examined, entry in enumerate(entries, 1):
                if examined > FILES_MOST:
                    return unknown("directory-too-large")
                if not entry.name.endswith(".jsonl") or entry.is_symlink():
                    continue
                info = entry.stat(follow_symlinks=False)
                if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
                    continue
                if best is None or (info.st_mtime_ns, entry.name) > (best[1].st_mtime_ns, best[0].name):
                    best = (Path(entry.path), info)
    except OSError:
        return unknown("directory-unreadable")
    return unknown("no-file") if best is None else best


def newest_file(roots: Sequence[Path], session_id: str) -> tuple[Path, os.stat_result] | Reading:
    """The newest session file of the session `session_id`, among those of its directory under each of `roots`
    (`_newest_in`), by its modification time and then its name: the newest file of all of them wins. A root that
    has no directory for the session, or one with no session file, gives none. But a directory that proves
    nothing, a symbolic link, one not this user's, one too large or one that cannot be read, makes the whole
    answer that `unknown` reading, whatever another root holds, as the director's reader holds the whole
    discovery then. With no file at all: `no-file` where a directory was found, else `no-directory`."""
    best, found_directory = None, False
    for root in roots:
        found = _newest_in(root / session_id)
        if isinstance(found, Reading):
            if found.cause not in ("no-directory", "no-file"):
                return found
            found_directory = found_directory or found.cause == "no-file"
            continue
        found_directory = True
        if best is None or (found[1].st_mtime_ns, found[0].name) > (best[1].st_mtime_ns, best[0].name):
            best = found
    if best is None:
        return unknown("no-file" if found_directory else "no-directory")
    return best


def read_file(path: Path, listed: os.stat_result, *, earlier: bool = False, far: bool = True,
              since: tuple | None = None) -> Reading:
    """The reading of the session file at `path`, which `listed` is the status of (`_tail`): its last TAIL_BYTES,
    judged. `earlier` asks for the goal to be looked for further back as well, which a first read of a record
    does (`goal_lines`). `far` is `_read`'s: whether a tail that is short is stepped back from; and `since` is its
    too."""
    return _read(path, listed, earlier, far, since)[0]


def _read(path: Path, listed: os.stat_result, earlier: bool = False, far: bool = True,
          since: tuple | None = None) -> tuple[Reading, list[bytes]]:
    """`read_file`'s reading, and the lines of the tail that it was made of, none where the file was not read.
    A tail that holds a pending `propose_goal_draft` call and no entry of its draft (DRAFT_UNREAD) is read once
    more with the look further back, whoever asked: a question may stand there. So is a tail that shows a
    `set_goal_tasks` call with no result and says nothing of the goal's own tasks (`Reading.tasks`; CC-176):
    the word of them often lies before the tail, and the review is one question only where it was read.

    **The step back** (CC-157). A tail whose lines do not show the message whose results they hold
    (`Reading.short`) is read again twice as long, and again, until its lines show it, they are the whole
    file's, or the tail is STEP_MOST: so a question behind its siblings' results, a call at work behind what
    was written since, and a held call behind its turn's other results are read. An ordinary read takes its one
    tail and no byte more; one that steps back reads 524,288 bytes, then 1, 2, 4 and 8 MiB, 16,252,928 bytes at
    the most beyond its tail, and what it then reads stands, `unknown` among it. `far` false asks for the tail
    alone: for a reader that has stepped back through this file as it stands already.

    **The start kept** (CC-281). Where the last reading of this same file showed a request that stands, `since` says
    where it began (`PiNative._note_start`), and the first tail taken is all from there on (`begun`)."""
    reading, lines = unknown(DRAFT_UNREAD), []
    kept = begun(since, (listed.st_dev, listed.st_ino), listed.st_size, STEP_MOST)
    first = TAIL_BYTES if kept is None else max(TAIL_BYTES, listed.st_size - kept)
    for back in (_Far(),) if earlier else (None, _Far()):
        if reading.cause != DRAFT_UNREAD and not (_reviews(reading) and reading.tasks is None):
            break
        most = first
        while True:
            found = _tail(path, listed, back if most == first else None, most, kept if most == first else None)
            if isinstance(found, Reading):
                return found, []
            said = getattr(back, "said", ())
            reading, lines = judge(found[0], whole=found[1], earlier=back or (), said=said), found[0]
            reading = dataclasses.replace(reading, start=found[2])
            if not (far and reading.short) or most >= STEP_MOST:
                break
            most = min(2 * most, STEP_MOST)
    return reading, lines


class _Far(list):
    """The lines that one read takes from further back than its tail (`_tail`): as a list, those for the
    session's goal and a goal draft (`goal_lines`); and `said`, the one line more that is taken for the goal's
    own tasks alone (`readers.goaltasks.newest`), none until a read has looked."""
    said: tuple = ()


def opened(path: Path, listed: os.stat_result) -> tuple[BinaryIO, os.stat_result] | Reading:
    """The file at `path`, which `listed` is the status of, opened for reading without following a link and
    without blocking, and its status as opened; or the `unknown` reading that says why it is not read: only the
    file that was listed is, a regular file of this user's. Whoever gets the file closes it."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except OSError:
        return unknown("file-unreadable")
    try:
        # Checked on the descriptor itself, before any file object is made of it: `os.fdopen` refuses a directory
        # and leaves the descriptor open, so a file swapped for one after it was listed would leak it.
        status = os.fstat(fd)
        same = (stat.S_ISREG(status.st_mode) and status.st_uid == os.getuid()
                and (status.st_dev, status.st_ino) == (listed.st_dev, listed.st_ino))
        file = os.fdopen(fd, "rb") if same else None
    except BaseException as error:
        os.close(fd)
        if isinstance(error, OSError):
            return unknown("file-unreadable")
        raise
    if file is None:
        os.close(fd)
        return unknown("file-changed")
    return file, status


def _tail(path: Path, listed: os.stat_result, back: list[bytes] | None = None,
          most: int = TAIL_BYTES, kept: int | None = None) -> tuple[list[bytes], bool, int] | Reading:
    """The complete lines of the last `most` bytes, TAIL_BYTES unless the caller steps back (`_read`), or of all from
    the place `kept` on where one is given, of the session file at `path`, which `listed` is the status of,
    whether they are the whole file's, and the place where they begin; or the `unknown` reading that says why it was
    not read. The file is opened without following a link and without blocking, and read only where the file opened
    is the one listed, a regular file of this user's (`opened`). Its first line must be Pi's header, an
    object whose `type` is `session`.

    A caller that gives a list as `back` is given in it the lines of the file's last GOAL_BYTES that are taken
    for the session's goal (`goal_lines`), the tail's own among them: read of the same open file, and no
    further than the size it had when it was opened. The first line there is dropped, as the far side's command
    drops it: the header, or a line cut at an unknown place. And with them, where the list is a `_Far`, the one
    line of those same bytes that is taken for the goal's own tasks alone, as its `said`."""
    found = opened(path, listed)
    if isinstance(found, Reading):
        return found
    file, status = found
    try:
        with file:
            head = file.readline(HEADER_MOST + 1)
            if not _is_header(head):
                return unknown("no-header")
            start = max(0, status.st_size - most) if kept is None else kept
            file.seek(start)
            data = file.read(status.st_size - start)
            if back is not None:
                begin = max(0, status.st_size - GOAL_BYTES)
                file.seek(begin)
                far = tail_lines(file.read(status.st_size - begin), whole=False)
                back.extend(goal_lines(far))
                if isinstance(back, _Far):
                    back.said = tuple(goaltasks.newest(far))
    except OSError:
        return unknown("file-unreadable")
    return tail_lines(data, whole=start == 0), start == 0, start


def _is_header(line: bytes | str) -> bool:
    """Whether `line` is a Pi session file's first line, whole: an object whose `type` is `session`."""
    if len(line) > HEADER_MOST or not line.endswith("\n" if isinstance(line, str) else b"\n"):
        return False
    entry = _entry(line)
    return entry is not None and entry.get("type") == "session"


def read_local(roots: Sequence[Path], session_id: str, find: Callable = newest_file, *,
               earlier: bool = False, far: bool = True, since: tuple | None = None) -> tuple[Reading, tuple | None]:
    """The reading of the session `session_id` of this host, whose directory is under one of `roots` or under
    several, and the identity of the file that was read, its device, its inode, its size and its modification
    time, None where none was. `find` chooses the file, as `newest_file` does: the newest of the session's
    directory, or, for a reader that looks at the session's own Pi process, the file that it holds open
    (`readers.piheld.HeldRecords.find`). `earlier` is `read_file`'s: the goal looked for further back too; and
    `far` is its too: false for the tail alone, with no step back from a tail that is short; and `since`, where the
    read begins while a request stands."""
    if not SESSION_ID.fullmatch(session_id):
        return unknown("not-a-session-id"), None
    found = find(roots, session_id)
    if isinstance(found, Reading):
        return found, None
    path, listed = found
    return (read_file(path, listed, earlier=earlier, far=far, since=since),
            (listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns))


def read_record(roots: Sequence[Path], session_id: str, find: Callable = newest_file,
                since: tuple | None = None) -> tuple[Reading, list[bytes]]:
    """The session `session_id` of this host read now, and never from what the background reader keeps: its
    reading, as `read_local` gives it, of the file that `find` chooses, and the lines of its file's tail that the
    reading was made of, in which the result of a call is looked for (`result_of`); no lines where the file was
    not read. For the gateway's own answer (`executors.native`), which reads before it types and after. `since` is
    `_read`'s, by which it reads what the background reader read."""
    if not SESSION_ID.fullmatch(session_id):
        return unknown("not-a-session-id"), []
    found = find(roots, session_id)
    if isinstance(found, Reading):
        return found, []
    return _read(*found, since=since)


def file_identity(roots: Sequence[Path], session_id: str, find: Callable = newest_file) -> tuple | None:
    """The identity that `read_local` gives of the session's file as it now stands, the one that `find` chooses;
    None where it has none."""
    found = find(roots, session_id) if SESSION_ID.fullmatch(session_id) else None
    if found is None or isinstance(found, Reading):
        return None
    listed = found[1]
    return listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns


# A session of another host.

# The one command that reads a host's Pi sessions (C8.13). It is given on standard input to `sh -s`, so that no shell
# of the far side reads a word of it as its own, and takes one argument a session: `<session id>` or
# `<session id>:<size>`, the size of the file as it was last read. It looks for the session's directory under Pi's
# two places, `~/.config/pi/agent-deck` and `~/.pi/agent-deck`, and takes the newest session file of both. For each
# session it prints, in one JSON object by session id: `{"state": "missing"}` for no directory in either place, or
# for one that is a symbolic link, is not this user's or holds too many entries, whatever the other place holds;
# `{"state": "empty"}` for no session file; `{"state": "unchanged", ...}` where the newest file still has the size
# given; else
# `{"state": "read", "size", "file", "head", "tail"}`, the file's name, its first line and the lines of its last
# 262144 bytes, each a JSON string, each list ended by an empty string. A tail that does not begin the file loses
# its first line, which is cut. It reads and prints, and writes nothing.
#
# Where no size is given, a file not read before, and the file is longer than its tail, the part has `"goal"`
# besides (C8.26, CC-143; `goal_lines`): of the file's last 8388608 bytes, its first line there dropped as cut, the
# last 8 lines that name one of pi-goal-x's tools as their `toolName` or one of its three entries as their
# `customType` (`readers.goalstate.may_tell`, by the same pattern), and none where they are more than 524288
# bytes together. The tail's own lines may be among them. And after them the last 4 lines that name a goal
# draft's entry as their `customType`, `pi-goal-draft` (C8.23, CC-144), where they are no more than 131072 bytes
# together: the newest of them before the tail says whether a pending `propose_goal_draft` call of the tail was
# made with a draft open, and of which kind.
#
# A size followed by `~<bytes>`, the size empty for a file to read in full, as `<session id>:~524288`, asks for
# a tail of that many bytes in place of 262144 (CC-157; `Reading.short`): a whole number above 262144 and no
# more than 8388608, of seven digits at the most, and anything else there is the tail as ever. The part then
# says `"tailed"`, that number, by which the gateway knows how much of the file its lines are.
#
# `~+<from>` in the same place, as `<session id>:123~+5678`, asks for the file from that place on (CC-281;
# `Reading.start`), where that is more than 262144 bytes and no more than 4194304: `"tailed"` is then how many. For a
# place nearer the end or further from it, or one that is no whole number of fifteen digits at the most, the tail
# is as ever, with no `"tailed"`.
#
# `+<from>` in the size's place, for a session of either tool, as `<session id>:+123` and
# `<session id>:+123:<path>`, asks for the record from that place on in place of its tail (CC-158;
# `readers.forward`): the part is `{"file", "state": "from", "size", "next", "lines"}`, the lines that are whole
# between the place and the file's size as it then is, 4194304 bytes of them at the most, every line of them
# whatever it holds, and `next` the place after the last of them. `+` alone is the file's end, with no line. A
# place that is no whole number of fifteen digits at the most is `{"state": "refused"}`. A piece of that many
# bytes that holds no line's end is passed over whole. The file is chosen as for a tail, the look among it.
#
# An argument `<session id>:<size>:=<tmux session>`, the size empty for a file not read before, asks for the look
# besides (CC-141; `readers.piheld`, which says the rule): which record the session's own Pi process holds open
# on that host. The script holds the name to its form whatever it is given, and looks once for all its arguments,
# by tmux (the pid of the active pane of each session's current window) and `ps` (pids and program names, no
# argument list), and then for each session by the names of the files that its one Pi process holds open under
# a numbered descriptor: `/proc/<pid>/fd` where the host has one, Linux, and else `lsof`, macOS. The Pi is the
# process named `pi` in the tree of the pane's process, that process among them, with none of that name above it:
# exactly one, in a tree of 64 processes at the most that are not under it, which bounds a listing that loops
# too. The session's part then says what
# the look found, `"look"`: `none`, no reading by this way (no tmux, no one active pane, no one Pi, a command
# that failed, or a name that is no file to be found again); `empty`, a Pi that holds no `.jsonl`; `dir`, it
# holds its directory's newest file, among whatever else; and with each of these the part is the directory's,
# as without the look. `held`: it holds one `.jsonl`, another than its directory's newest, and the part is OF
# THAT FILE, `file` its whole name, read as the directory's would be; unless it is a symbolic link, no regular
# file or not this user's, for which the part is `{"state": "held-link"}`, `held-not-regular` or
# `held-not-owned`. `several`: more than one, none of them its directory's: `{"state": "held-several"}`. Beside
# `look` stand `"pid"`, the Pi's, wherever one Pi was found, and for `held` and `several` `"beside"`, the name of
# the directory's newest file where it has one. A directory that proves nothing is `missing` as before, with no
# look at all. And `"idle"` (C8.17, CC-266) is the last line of the Pi's pane that begins `Session idle for `, as
# pi-idle-check's dialog does, or none, as where no one Pi was found; it is not there where a look failed. The look sends no key and gives no other text of a pane.
#
# An argument `<session id>:<size>:<path>`, the size empty for a file not read before, is a Claude session's (C8.14):
# `<path>` is its transcript, or `@<Claude session id>` for a session whose listing gives no path of its own. For
# an id, which must be one in its form (else `refused`), the script looks for `<id>.jsonl` directly inside each
# directory of `projects/` under each of Claude's two roots and under each root's own directories, a profile's,
# following no symbolic link, a root that is one among them, and passing over what is not this user's; at most 256
# entries of a root and 4096 project directories in all. Exactly one file of that name is the transcript, two
# names of one file being one; none is `{"state": "missing"}`; more than one, or the bounds met, `{"state":
# "unsure"}`. For a path: The script reads it only where it is under this user's own `~/.config/claude` or
# `~/.claude`, holds no character but letters, digits and `. _ / @ + -`, no part `.` or `..` and none empty, and its
# name is a Claude session's id and `.jsonl`: for anything else, whatever it is given, `{"state": "refused"}`. For
# a path that is a symbolic link, no regular file or not this user's, `{"state": "missing"}`; `unchanged` as above;
# else `{"state": "read", "size", "cut", "file", "tail"}`. It looks through the file's last 4194304 bytes as they
# stood when it took the size, without the first line where they do not begin the file, and keeps only the lines
# that can be lines of the conversation: those that hold `"type": "assistant"` or `"type": "user"`, whatever the
# space about the colon, or `"continuedInSessionId"` (`readers.claudenative.SPOKEN`). No other line can be one, so
# the program's own lines, which are most of a transcript's bytes, stay where they are. The tail is those lines
# where they are 1048576 bytes at most, `cut` 0; else the last 1048576 bytes of them without the first line, which
# is cut, `cut` 1. The bytes are the same at both of its passes, the file only growing.
REMOTE_SCRIPT = r"""LC_ALL=C; export LC_ALL
quote() { tr -d '\000-\011\013-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/.*/"&",/'; }
window() {
  tail -c +"$from" "$path" | head -c "$((size - from + 1))" | if [ "$from" -gt 1 ]; then sed 1d; else cat; fi |
    grep -a -E '"type"[[:space:]]*:[[:space:]]*"(assistant|user)"|"continuedInSessionId"'
}
tools='create_goal|get_goal|goal_questionnaire|propose_goal_draft|set_goal_tasks|update_goal|update_goal_task'
tells="\"toolName\"[[:space:]]*:[[:space:]]*\"($tools)\"|\"customType\"[[:space:]]*:[[:space:]]*\"pi-goal-(event|focus|live-tails)\""
goal() { tail -c 8388608 "$newest" | sed 1d | grep -a -E "$tells" | tail -n 8; }
draft() {
  tail -c 8388608 "$newest" | sed 1d | grep -a -E '"customType"[[:space:]]*:[[:space:]]*"pi-goal-draft"' | tail -n 4
}
piece() { tail -c +"$((from + 1))" "$path" | head -c "$n"; }
forward() {
  case "$from" in *[!0-9]*) printf '""],"state":"refused"}'; return ;; esac
  if [ "${#from}" -gt 15 ]; then printf '""],"state":"refused"}'; return; fi
  if [ -z "$from" ]; then from=$size; fi
  n=0
  if [ "$from" -lt "$size" ]; then n=$((size - from)); fi
  if [ "$n" -gt 4194304 ]; then n=4194304; fi
  whole=$n
  if [ "$n" -gt 0 ] && [ "$(piece | tail -c 1 | wc -l | tr -d ' ')" != 1 ]; then
    whole=$((n - $(piece | tail -n 1 | wc -c | tr -d ' ')))
    if [ "$whole" = 0 ] && [ "$n" = 4194304 ]; then whole=$n; fi
  fi
  printf '""],"state":"from","size":%s,"next":%s,"lines":[' "$size" "$((from + whole))"
  if [ "$whole" -gt 0 ]; then piece | head -c "$whole" | quote; fi
  printf '""]%s}' "$more"
}
h='[0-9a-f]'; h4="$h$h$h$h"; h8="$h4$h4"; h12="$h8$h4"
tab=$(printf '\t')
looked=''; lsock=''
look() {
  if [ -n "$looked" ] && [ "$lsock" = "$1" ]; then return; fi
  looked=0; lsock=$1
  t=$(command -v tmux 2>/dev/null) || t=''
  if [ -z "$t" ]; then
    for c in /run/current-system/sw/bin/tmux "$HOME/.nix-profile/bin/tmux" /opt/homebrew/bin/tmux \
        /usr/local/bin/tmux /usr/bin/tmux; do
      if [ -x "$c" ]; then t=$c; break; fi
    done
  fi
  if [ -z "$t" ]; then return; fi
  if [ -z "$1" ]; then
    panes=$("$t" -u list-panes -a -F "#{session_name}$tab#{window_active}#{pane_active}$tab#{pane_pid}" \
      2>/dev/null) || return
  else
    panes=$("$t" -L "$1" -u list-panes -a -F "#{session_name}$tab#{window_active}#{pane_active}$tab#{pane_pid}" \
      2>/dev/null) || return
  fi
  procs=$(ps -A -o pid=,ppid=,comm= 2>/dev/null) || return
  looked=1
}
pane_of() {
  pane=''; pn=0
  while IFS= read -r line; do
    case "$line" in "$1$tab"11"$tab"*)
      pane=${line#"$1$tab"11"$tab"}; pn=$((pn + 1)) ;;
    esac
  done <<AGENT_INBOX_PANES
$panes
AGENT_INBOX_PANES
  if [ "$pn" != 1 ]; then pane=''; fi
}
pi_under() {
  pi=''; found=0; todo=$1; steps=0
  while [ -n "$todo" ]; do
    steps=$((steps + 1))
    if [ "$steps" -gt 64 ]; then found=0; break; fi
    p=${todo%% *}
    case "$todo" in *' '*) todo=${todo#* } ;; *) todo='' ;; esac
    case "$p" in ''|*[!0-9]*) continue ;; esac
    comm=$(printf '%s\n' "$procs" | sed -n "s/^ *$p  *[0-9][0-9]*  *//p" | sed -e 1q -e 's/ *$//')
    if [ -z "$comm" ]; then continue; fi
    if [ "${comm##*/}" = pi ]; then found=$((found + 1)); pi=$p; continue; fi
    kids=$(printf '%s\n' "$procs" | sed -n "s/^ *\([0-9][0-9]*\)  *$p  *[^ ].*/\1/p" | tr '\n' ' ')
    todo="$todo${todo:+ }$kids"
  done
  if [ "$found" != 1 ]; then pi=''; fi
}
fds_of() {
  for f in /proc/"$1"/fd/*; do
    case "${f##*/}" in ''|*[!0-9]*) continue ;; esac
    n=$(readlink "$f" 2>/dev/null) || continue
    printf '%s\n' "$n"
  done
}
held_of() {
  held=''; heldok=1
  if [ -d "/proc/$1/fd" ]; then
    held=$(fds_of "$1" | grep '\.jsonl$' | sort -u)
  else
    l=$(command -v lsof 2>/dev/null) || l=/usr/sbin/lsof
    out=$("$l" -a -p "$1" -Ffn 2>/dev/null) || { heldok=0; return; }
    held=$(printf '%s\n' "$out" | sed -n '/^f[0-9][0-9]*$/{n;s/^n//p;}' | grep '\.jsonl$' | sort -u)
  fi
}
screen_of() {
  if [ -z "$2" ]; then "$t" -u capture-pane -p -t "=$1:" 2>/dev/null
  else "$t" -L "$2" -u capture-pane -p -t "=$1:" 2>/dev/null; fi
}
printf '{'
sep=''
for arg in "$@"; do
  sid=${arg%%:*}
  printf '%s"%s":' "$sep" "$sid"
  sep=','
  name=''; sock=''
  case "$arg" in *:*:=*)
    name=${arg##*:=}
    arg=${arg%:=*}
    case "$name" in */*)
      sock=${name#*/}; name=${name%%/*}
      case "$sock" in ''|-*|.*|*[!A-Za-z0-9_.-]*) name='' ;; esac
      if [ "${#sock}" -gt 64 ]; then name=''; fi ;;
    esac
    case "$name" in ''|-*|.*|*[!A-Za-z0-9_.+@-]*) name='' ;; esac
    if [ "${#name}" -gt 128 ]; then name=''; fi ;;
  esac
  case "$arg" in *:*:*)
    rest=${arg#*:}
    known=${rest%%:*}
    path=${rest#*:}
    case "$path" in @*)
      id=${path#@}
      case "$id" in $h8-$h4-$h4-$h4-$h12) ;; *) printf '{"state":"refused"}'; continue ;; esac
      path=''; n=0; unsure=0
      for root in "$HOME/.config/claude" "$HOME/.claude"; do
        if [ -L "$root" ] || [ ! -d "$root" ] || [ ! -O "$root" ]; then continue; fi
        m=0
        for base in "$root" "$root"/*; do
          m=$((m + 1))
          if [ "$m" -gt 257 ]; then unsure=1; break 2; fi
          p="$base/projects"
          if [ -L "$base" ] || [ ! -d "$base" ] || [ ! -O "$base" ]; then continue; fi
          if [ -L "$p" ] || [ ! -d "$p" ] || [ ! -O "$p" ]; then continue; fi
          for d in "$p"/*; do
            n=$((n + 1))
            if [ "$n" -gt 4096 ]; then unsure=1; break 3; fi
            f="$d/$id.jsonl"
            if [ -L "$d" ] || [ ! -d "$d" ] || [ ! -O "$d" ]; then continue; fi
            if [ -L "$f" ] || [ ! -f "$f" ] || [ ! -O "$f" ]; then continue; fi
            if [ -z "$path" ]; then path=$f; elif ! [ "$path" -ef "$f" ]; then unsure=1; fi
          done
        done
      done
      if [ "$unsure" = 1 ]; then printf '{"state":"unsure"}'; continue; fi
      if [ -z "$path" ]; then printf '{"state":"missing"}'; continue; fi ;;
    *)
      ok=1
      case "$path" in "$HOME"/.config/claude/*|"$HOME"/.claude/*) ;; *) ok=0 ;; esac
      case "$path" in *[!A-Za-z0-9._/@+-]*|*/../*|*/./*|*//*) ok=0 ;; esac
      case "${path##*/}" in $h8-$h4-$h4-$h4-$h12.jsonl) ;; *) ok=0 ;; esac
      if [ "$ok" = 0 ]; then printf '{"state":"refused"}'; continue; fi
      if [ -L "$path" ] || [ ! -f "$path" ] || [ ! -O "$path" ]; then printf '{"state":"missing"}'; continue; fi ;;
    esac
    size=$(wc -c < "$path" | tr -d ' ')
    printf '{"file":['
    printf '%s\n' "${path##*/}" | quote
    case "$known" in +*) from=${known#+}; more=''; forward; continue ;; esac
    if [ "$size" = "$known" ]; then printf '""],"state":"unchanged","size":%s}' "$size"; continue; fi
    if [ "$size" -gt 4194304 ]; then from=$((size - 4194303)); else from=1; fi
    if [ "$(window | wc -c | tr -d ' ')" -gt 1048576 ]; then cut=1; else cut=0; fi
    printf '""],"state":"read","size":%s,"cut":%s,"tail":[' "$size" "$cut"
    if [ "$cut" = 1 ]; then window | tail -c 1048576 | sed 1d | quote; else window | quote; fi
    printf '""]}'
    continue ;;
  esac
  case "$arg" in *:*) known=${arg#*:} ;; *) known='' ;; esac
  want=262144; asked=''; fwd=0; start=''
  case "$known" in +*) fwd=1; from=${known#+}; known='' ;; esac
  case "$known" in *~*)
    w=${known#*~}; known=${known%%~*}
    case "$w" in +*) start=${w#+}; w='' ;; esac
    case "$start" in *[!0-9]*) start='' ;; esac
    if [ "${#start}" -gt 15 ]; then start=''; fi
    case "$w" in ''|*[!0-9]*) ;; *)
      if [ "${#w}" -le 7 ] && [ "$w" -gt 262144 ] && [ "$w" -le 8388608 ]; then want=$w; asked=$w; fi ;;
    esac ;;
  esac
  newest=''
  n=0
  seen=0
  bad=0
  for root in "$HOME/.config/pi/agent-deck" "$HOME/.pi/agent-deck"; do
    d="$root/$sid"
    if [ -L "$d" ]; then bad=1; break; fi
    if [ ! -e "$d" ]; then continue; fi
    if [ ! -d "$d" ] || [ ! -O "$d" ]; then bad=1; break; fi
    seen=1
    for f in "$d"/*.jsonl; do
      n=$((n + 1))
      if [ "$n" -gt 1024 ]; then bad=1; break; fi
      if [ -L "$f" ] || [ ! -f "$f" ] || [ ! -O "$f" ]; then continue; fi
      if [ -z "$newest" ] || ! [ "$newest" -nt "$f" ]; then newest="$f"; fi
    done
    if [ "$bad" = 1 ]; then break; fi
  done
  if [ "$bad" = 1 ]; then printf '{"state":"missing"}'; continue; fi
  more=''; lk=''; shown=${newest##*/}
  if [ -n "$name" ]; then
    look "$sock"
    lk=none; pi=''
    if [ "$looked" = 1 ]; then
      pane_of "$name"
      if [ -n "$pane" ]; then pi_under "$pane"; fi
      if [ -n "$pi" ]; then
        held_of "$pi"
        if [ "$heldok" = 1 ]; then
          hn=0; same=0; gone=0; hfile=''
          while IFS= read -r one; do
            if [ -z "$one" ]; then continue; fi
            hn=$((hn + 1)); hfile=$one
            if [ ! -e "$one" ] && [ ! -L "$one" ]; then gone=1; fi
            if [ -n "$newest" ] && [ "$one" -ef "$newest" ]; then same=1; fi
          done <<AGENT_INBOX_HELD
$held
AGENT_INBOX_HELD
          if [ "$gone" = 1 ]; then lk=none
          elif [ "$hn" = 0 ]; then lk=empty
          elif [ "$same" = 1 ]; then lk=dir
          elif [ "$hn" = 1 ]; then lk=held
          else lk=several; fi
        fi
      fi
    fi
    more=$(printf ',"look":"%s"' "$lk")
    scr=''; seen_scr=$looked
    if [ -n "$pi" ]; then
      more=$(printf '%s,"pid":"%s"' "$more" "$pi")
      scr=$(screen_of "$name" "$sock") || seen_scr=0
    fi
    if [ "$seen_scr" = 1 ]; then
      more=$(printf '%s,"idle":[' "$more"
        printf '%s\n' "$scr" | grep -a '^Session idle for ' | tail -n 1 | quote; printf '""]')
    fi
  fi
  if [ "$lk" = held ] || [ "$lk" = several ]; then
    if [ -n "$newest" ]; then
      more=$(printf '%s,"beside":[' "$more"; printf '%s\n' "${newest##*/}" | quote; printf '""]')
    fi
    if [ "$lk" = several ]; then printf '{"state":"held-several"%s}' "$more"; continue; fi
    st=''
    if [ -L "$hfile" ]; then st=held-link
    elif [ ! -f "$hfile" ]; then st=held-not-regular
    elif [ ! -O "$hfile" ]; then st=held-not-owned; fi
    if [ -n "$st" ]; then printf '{"state":"%s"%s}' "$st" "$more"; continue; fi
    newest=$hfile; shown=$hfile
  else
    if [ "$seen" = 0 ]; then printf '{"state":"missing"%s}' "$more"; continue; fi
    if [ -z "$newest" ]; then printf '{"state":"empty"%s}' "$more"; continue; fi
  fi
  size=$(wc -c < "$newest" | tr -d ' ')
  printf '{"file":['
  printf '%s\n' "$shown" | quote
  if [ "$fwd" = 1 ]; then path=$newest; forward; continue; fi
  if [ "$size" = "$known" ]; then printf '""],"state":"unchanged","size":%s%s}' "$size" "$more"; continue; fi
  if [ -n "$start" ]; then
    n=$((size - start))
    if [ "$n" -gt 262144 ] && [ "$n" -le 4194304 ]; then want=$n; asked=$n; fi
  fi
  printf '""],"state":"read","size":%s,"head":[' "$size"
  head -c 65536 "$newest" | head -n 1 | quote
  printf '""],"tail":['
  if [ "$size" -gt "$want" ]; then
    tail -c +"$((size - want + 1))" "$newest" | head -c "$want" | sed 1d | quote
  else quote < "$newest"; fi
  printf '""]'
  if [ -n "$asked" ]; then printf ',"tailed":%s' "$asked"; fi
  if [ -z "$known" ] && [ "$size" -gt 262144 ]; then
    printf ',"goal":['
    if [ "$(goal | wc -c | tr -d ' ')" -le 524288 ]; then goal | quote; fi
    if [ "$(draft | wc -c | tr -d ' ')" -le 131072 ]; then draft | quote; fi
    printf '""]'
  fi
  printf '%s}' "$more"
done
printf '}\n'
"""


# A session's tmux name as the far side is given it: the name, and after a `/`, which neither holds, the name of
# its server's socket where that is not the default one (`tmux_word`; CC-182).
_TMUX_WORD = re.compile(f"{TMUX_NAME.pattern}(?:/{TMUX_SOCKET.pattern})?")


def tmux_word(session: Session) -> str | None:
    """What names `session`'s pane to the far side's look (REMOTE_SCRIPT; `remote_argv`'s `names`): its tmux
    session's name, with `/` and the name of its tmux server's socket where the catalog gives one (CC-182); None
    for a session with no name."""
    name = session.tmux_session
    if not isinstance(name, str):
        return None
    return name if session.tmux_socket is None else f"{name}/{session.tmux_socket}"


def remote_argv(destination: str, wanted: dict[str, int | None],
                claude: dict[str, tuple[int | None, str]] | None = None,
                names: dict[str, object] | None = None, *, tails: dict[str, object] | None = None,
                starts: dict[str, object] | None = None, froms: dict[str, object] | None = None) -> list[str] | None:
    """The command that reads, on the host that ssh reaches as `destination`, the Pi sessions `wanted`, each
    session id with the size of its file as last read, or None for one to read in full; and the Claude sessions
    `claude`, each with that size and what names its transcript, its path or `@` and its Claude session's id. None
    for a destination, a session id or a locator out of its form (`readers.claudenative.remote_locator_ok`), which
    no command line is made of. `names` gives the tmux session's name of each Pi session that the far side is
    to look at besides (CC-141; REMOTE_SCRIPT, `readers.piheld`), as `tmux_word` writes it, with the socket of
    its tmux server after a `/` where that is not the default one (CC-182): a session with none, or with one out
    of the form that tmux may be given (`ids.TMUX_NAME`, `ids.TMUX_SOCKET`), is asked about without the look. `tails` gives, for a Pi
    session whose last tail was short (`Reading.short`; CC-157), how long a tail the far side is to send in its
    place, a whole number of bytes above TAIL_BYTES and no more than STEP_MOST, written after the size as
    `~<bytes>`; anything else there asks for the tail as ever. `starts` gives, for one with no such tail, the place
    from which its record is sent while a request stands (`Reading.start`; CC-281), written `~+<from>`. `froms` asks,
    for a session of either tool, for its record from a place on in place of its tail (CC-158; `readers.forward`):
    the place, a whole number of bytes that is not negative, written in the size's place as `+<from>`, or None for
    where the record ends now, `+` alone; a place in any other form is no command at all."""
    from agent_inbox.readers.claudenative import remote_locator_ok  # which imports this module
    claude = claude or {}
    if not DESTINATION.fullmatch(destination) or not all(
            SESSION_ID.fullmatch(session_id) for session_id in (*wanted, *claude)):
        return None
    if not all(remote_locator_ok(locator) for _, locator in claude.values()):
        return None
    names = {session_id: name for session_id, name in (names or {}).items()
             if isinstance(name, str) and _TMUX_WORD.fullmatch(name)}
    froms = froms or {}
    if not all(place is None or (type(place) is int and place >= 0) for place in froms.values()):
        return None
    words = []
    for session_id, size in wanted.items():
        known, tail = "" if size is None else str(size), (tails or {}).get(session_id)
        start = (starts or {}).get(session_id)
        if session_id in froms:
            known = "+" if froms[session_id] is None else f"+{froms[session_id]}"
        elif type(tail) is int and TAIL_BYTES < tail <= STEP_MOST:
            known += f"~{tail}"
        elif type(start) is int and start >= 0:
            known += f"~+{start}"
        words.append(f"{session_id}:{known}:={names[session_id]}" if session_id in names
                     else f"{session_id}:{known}" if known else session_id)
    for session_id, (size, path) in claude.items():
        known = "" if size is None else str(size)
        if session_id in froms:
            known = "+" if froms[session_id] is None else f"+{froms[session_id]}"
        words.append(f"{session_id}:{known}:{path}")
    return [SSH, *SSH_OPTIONS, destination, "sh", "-s", "--", *words]


def remote_readings(result: RunResult, wanted: dict[str, int | None], kept: dict[str, tuple[str, int, Reading]],
                    claude: dict[str, tuple[int | None, str]] | None = None, since: dict[str, tuple] | None = None
                    ) -> dict[str, tuple[str | None, int | None, Reading]]:
    """What the command's `result` says of each session of `wanted`, Pi's, and of `claude`, Claude's: the name and
    the size of the file read, and its reading. `kept` is what the last read of each session gave, by which an
    `unchanged` answer is read: it stands only where the file's name and size are those kept, and proves nothing
    otherwise. `since` is, for each session that was named by its start (`remote_argv`), what `PiNative._note_start`
    kept of it. A command that timed out or did not exit 0, a document that is no JSON object, and a session's part
    that is out of its form each give `unknown`, with no file, so that the next round reads in full."""
    data = result.data if result.code == 0 and not result.timed_out and isinstance(result.data, dict) else None
    cause = "remote-timeout" if result.timed_out else "remote-failed" if data is None else None
    found: dict[str, tuple[str | None, int | None, Reading]] = {}
    for session_id in (*wanted, *(claude or {})):
        part = None if data is None else data.get(session_id)
        if not isinstance(part, dict):
            found[session_id] = (None, None, unknown(cause or "remote-form"))
        else:
            found[session_id] = _part(part, kept.get(session_id), (since or {}).get(session_id)) \
                if session_id in wanted else _claude_part(part, kept.get(session_id))
    return found


def remote_record(result: RunResult, session_id: str, since: tuple | None = None) -> tuple[Reading, list[str]]:
    """`read_record` for a Pi session of another host, from the `result` of a command that named it with no size
    (`remote_argv`), so that its file was read in full: the reading and the lines of the tail; no lines where the
    command failed or the session's part is out of its form. `since` is `_part`'s."""
    reading = remote_readings(result, {session_id: None}, {}, since={session_id: since})[session_id][2]
    part = result.data.get(session_id) if isinstance(result.data, dict) else None
    tail = _strings(part.get("tail")) if isinstance(part, dict) else None
    return (reading, []) if reading.state == "unknown" or tail is None else (reading, tail)


def remote_claude_record(result: RunResult, session_id: str, locator: str) -> tuple[Reading, list[str]]:
    """`readers.claudenative.read_record` for a Claude session of another host, from the `result` of a command
    that named it by `locator` with no size (`remote_argv`), so that its transcript was read anew: the reading,
    and the lines of the conversation that the far side sent, whatever the reading; no lines where the command
    failed or the session's part is out of its form."""
    reading = remote_readings(result, {}, {}, {session_id: (None, locator)})[session_id][2]
    part = result.data.get(session_id) if isinstance(result.data, dict) and result.code == 0 \
        and not result.timed_out else None
    tail = _strings(part.get("tail")) if isinstance(part, dict) and part.get("state") == "read" else None
    return reading, ([] if tail is None else tail)


def _named(part: dict, kept: tuple[str, int, Reading] | None
           ) -> tuple[str, int] | tuple[str | None, int | None, Reading]:
    """The name and the size of the file that a session's `part` is of; or what the part gives outright: nothing,
    where they are out of their form, and the reading kept, where the part says that the file is unchanged and it
    is the file kept."""
    name, size = _strings(part.get("file")), part.get("size")
    if name is None or len(name) != 1 or not isinstance(size, int) or isinstance(size, bool) or size < 0:
        return None, None, unknown("remote-form")
    if part.get("state") == "unchanged":
        if kept is not None and kept[:2] == (name[0], size):
            return name[0], size, kept[2]
        return None, None, unknown("remote-form")
    return name[0], size


# What the far side's look could not take of the files that a session's Pi holds open there (CC-141; REMOTE_SCRIPT):
# each is the reading's cause as it is the part's state.
_HELD_STATES = (HELD + "several", HELD + "link", HELD + "not-regular", HELD + "not-owned")


MOVED = "record-moved"  # the cause of a reading of another file than the one that was to be read


def _part(part: dict, kept: tuple[str, int, Reading] | None,
          since: tuple | None = None) -> tuple[str | None, int | None, Reading]:
    """A Pi session's part of the document: the name and the size of the file, and its reading. Lines that begin where
    `since` says (`remote_readings`), but of another file than its or of one that is shorter now, which the far side
    cannot tell, prove nothing: the next round reads that file by its tail."""
    state = part.get("state")
    if state in ("missing", "empty"):
        return None, None, unknown("no-directory" if state == "missing" else "no-file")
    if state in _HELD_STATES:
        return None, None, unknown(state)
    named = _named(part, kept)
    if len(named) == 3:
        return named
    name, size = named
    head, tail = _strings(part.get("head")), _strings(part.get("tail"))
    if state != "read" or head is None or tail is None:
        return None, None, unknown("remote-form")
    if len(head) != 1 or not _is_header(head[0] + "\n"):
        return name, size, unknown("no-header")
    # The tail is as long as the far side says it took, where it was asked for a longer one (CC-157)
    tailed = part.get("tailed")
    tailed = tailed if type(tailed) is int and TAIL_BYTES < tailed <= STEP_MOST else TAIL_BYTES
    if since is not None and tailed > TAIL_BYTES and begun(since, name, size, STEP_MOST) is None:
        return name, size, unknown(MOVED)
    # With the far side's look further back for the goal, at a first read (REMOTE_SCRIPT)
    reading = judge(tail, whole=size <= tailed, earlier=_strings(part.get("goal")) or ())
    return name, size, dataclasses.replace(reading, start=max(0, size - tailed))


def _claude_part(part: dict, kept: tuple[str, int, Reading] | None) -> tuple[str | None, int | None, Reading]:
    """A Claude session's part of the document (C8.14): `refused`, a path or an id that the far script would not
    take; `missing`, no regular file of that user's there, or none of that name; `unsure`, more than one file of
    the name, or too many directories to look through; else its transcript's lines of the conversation, judged as a
    local transcript's are: all of them where the file is no longer than the far side looks through and it cut
    none, and else a tail."""
    from agent_inbox.readers import claudenative  # which imports this module
    state = part.get("state")
    causes = {"refused": "path-refused", "missing": "no-file", "unsure": "several-files"}
    if state in causes:
        return None, None, unknown(causes[state])
    named = _named(part, kept)
    if len(named) == 3:
        return named
    name, size = named
    tail, cut = _strings(part.get("tail")), part.get("cut")
    if state != "read" or tail is None or cut not in (0, 1) or isinstance(cut, bool):
        return None, None, unknown("remote-form")
    return name, size, claudenative.judge(tail, whole=size <= claudenative.TAIL_BYTES and cut == 0)


def _strings(value: object) -> list[str] | None:
    """The lines of one of the script's lists, without the empty string that ends it and any blank one; None for
    what is no list of strings ended so."""
    if not isinstance(value, list) or not value or value[-1] != "" or not all(isinstance(s, str) for s in value):
        return None
    return [line for line in value[:-1] if line.strip()]


IDLE_LOOK_S = 30.0  # how often hera's Pi panes are looked at for pi-idle-check's dialog (CC-266), as a remote's round
TOOLS = ("pi", "claude")  # the tools whose sessions keep a record of their own of an open question
# What one Pi session may add to a remote command's output at the most: its file's first line and its tail, as JSON
# strings (each byte at most two), and the rest of its part.
REMOTE_PI_BYTES = 2 * (TAIL_BYTES + HEADER_MOST) + 64 * 1024
# And what its lines from further back may add besides, at a first read alone (`goal_lines`): as JSON strings too.
REMOTE_GOAL_BYTES = 2 * (GOAL_MOST + LINE_MOST) + 1024


class PiNative:
    """The readings of the listed Pi and Claude sessions, kept fresh in the background. `readings` gives the last
    reading of each session that the catalog lists with one of TOOLS, not archived and not halted, on a host whose
    last listing was got, and the clock's time at which that read began: what the file held then, or later. A
    session with none yet has no entry, which says nothing, as `unknown` does. A Pi session's reading is of its
    newest session file (this module); a Claude session's is of the transcript that its listing names
    (`readers.claudenative`, C8.14). The class keeps the name it had while it read Pi's alone."""

    def __init__(self, ctx: "Context", *, roots: Sequence[Path] = PI_ROOTS,
                 claude_roots: Sequence[Path] | None = None, remote: bool = True,
                 run: Callable[..., Awaitable[RunResult]] | None = None, worked: Iterable[object] = (),
                 remember: Callable[[tuple[str, ...]], None] | None = None,
                 held: "HeldRecords | None" = None, codex: "CodexRecords | None" = None,
                 starts: dict[str, tuple] | None = None,
                 remember_starts: Callable[[dict[str, tuple]], None] | None = None) -> None:
        """`roots` hold the Pi sessions' directories of this host, and `claude_roots` the trees in which alone a
        Claude session's transcript is read here, Claude's own two where none are given; `remote` says whether
        the remotes are read at all; `run` is the runner of the remote command, the context's own, as it stands at
        each call, where none is given. `worked` are the Pi sessions that a listing showed at work before this
        start, by id, and `remember` is told them all, oldest first, each time one more is seen so
        (`_note_worked`): the gateway keeps them in its store (`remembered`, `remember_in`). `held` is the look
        at this host's Pi processes by which a record outside Pi's directory is found (`readers.piheld`,
        CC-134): with none, a session's record is its directory's newest file and no command of this host is
        run for it. `codex` reads the Codex sessions of this host (`readers.codexnative`, C8.27): with none, no
        Codex session is read. `starts` are the starts that the gateway kept before this one (`remembered_starts`),
        and `remember_starts` is told them all each time that one changes (`_note_start`)."""
        from agent_inbox.readers.claudenative import CLAUDE_ROOTS  # which imports this module
        self._ctx, self._roots, self._remote, self._run = ctx, tuple(roots), remote, run
        self._held = held
        self._codex = codex
        self._claude_roots = tuple(CLAUDE_ROOTS if claude_roots is None else claude_roots)
        self._readings: dict[str, Reading] = {}
        self._at: dict[str, float] = {}  # by session id: when the read that its reading stands by began
        self._local: dict[str, tuple] = {}  # by session id: the identity of the file last read
        self._far: dict[str, tuple[str, int, Reading]] = {}  # by session id: the file last read, its size, its reading
        self._failing: dict[str, float] = {}  # by remote: when the run of failed rounds that it is in began
        # By Pi session id: when the run of `unknown` readings that it is in began, and its host (`_note_unread`)
        self._unread: dict[str, tuple[float, str]] = {}
        # The Pi sessions that a listing has shown at work, by id, the oldest first (`_note_worked`)
        self._worked: dict[str, None] = dict.fromkeys(
            one for one in worked if isinstance(one, str) and SESSION_ID.fullmatch(one))
        self._remember = remember
        # By session id, for a Code Mode session whose script asks (C8.20): its transcript's own reading, which
        # the screen's is published in place of; and the dialog that the last look showed, with the script's call
        # and the answers it had gained, by which the next look is held to the same.
        self._scripted: dict[str, Reading] = {}
        self._screens: dict[str, tuple] = {}
        # By Pi session id, while its pending goal draft is no question (C8.23): the call and why, which the log
        # says once (`_goal_screened`); and the call, when the run of looks that did not read its dialog began,
        # and the session's host, for Health (`unread_sessions`).
        self._goal_unseen: dict[str, tuple[str, str]] = {}
        # Rule 9's second proof (`_prove_ended`). By session id: the tmux session's name and the host of each
        # session read; when a session among them was first missed from a got listing; and the sessions whose
        # pane was proved gone, with when.
        self._panes: dict[str, tuple[str, str, str | None]] = {}  # its tmux name, its host, its server's socket
        self._missed: dict[str, float] = {}
        self._ended: dict[str, float] = {}
        self._goal_unread: dict[str, tuple[str, float, str]] = {}
        # By Pi session id: the calls that its record last showed with no result (`readers.wardenscreen`)
        self._warden_waiting: dict[str, tuple[str, ...]] = {}
        # By Pi session id: the call whose box a look last found, when, and where it stood (`_ask_screened`)
        self._ask_looked: dict[str, tuple[str, float, str | None]] = {}
        # By Pi session id of a host that takes bridge questions: the `ask_user` call whose first sight with no
        # opening was held for one read (`_held_once`; CC-230)
        self._unopened: dict[str, str] = {}
        # By Pi session id: what the owner of its bridged question last described, and whether the last try gave
        # nothing (`questionbridge.observe`; CC-242)
        self._described: dict[str, tuple[str, dict, bool]] = {}
        # By Pi session id of this host: the timer after which those calls are read again (`wardenscreen.SOON_S`)
        self._warden_soon: dict[str, asyncio.Task] = {}
        # By Pi session id: the state of its goal as its record last said it (`readers.goalstate`; C3.7)
        self._goals: dict[str, goalstate.Goal] = {}
        # By Pi session id: which file that state was read of, on hera its device and inode and on another host
        # its name, so that what stood ends when another file becomes the session's record
        self._goal_file: dict[str, object] = {}
        self._drafting: dict[str, bool] = {}  # by Pi session id: `Reading.drafting`, as that file last told it
        # And of each of hera's Claude sessions, by session id: the Claude session that its listing named when
        # its transcript was read for its own goal, and what that read left (`readers.claudegoal.Kept`; CC-154)
        self._claude_goals: dict[str, tuple[object, "claudegoal.Kept"]] = {}
        # The step back (CC-157; `Reading.short`). By the id of a Pi session of hera's: the identity of its
        # record as it stood when a step back through it left its lines short still, so that it is not stepped
        # through again while it is as it was. By the id of one of another host's: how long a tail its next
        # round asks for, and the file's name and size at which that climb met STEP_MOST and found nothing.
        self._stepped: dict[str, tuple] = {}
        self._far_tail: dict[str, int] = {}
        self._far_spent: dict[str, tuple] = {}
        # By the id of a Pi session whose record shows a request that stands: what its next reads begin by
        # (`_note_start`; CC-281)
        self._starts: dict[str, tuple] = dict(starts or {})
        self._remember_starts = remember_starts
        # By remote host: when its next early read is due, on the context's monotonic clock (`refresh_early`),
        # and until when its reads go on being early, EARLY_FOR_S after the last change of a Pi record there
        self._early: dict[str, float] = {}
        # By Pi session id: the first line of the idle dialog that stands in its pane, since when its time
        # counts, and when it was first seen (`_note_idle`); and when hera's panes are looked at for one next, on the context's monotonic clock
        self._idle: dict[str, tuple[str, float, float]] = {}
        self._idle_due = 0.0
        self._early_until: dict[str, float] = {}
        self._in_round: set[str] = set()  # the remote hosts whose command is out now: none is begun beside it
        # The remote Pi sessions whose record first showed calls with no result at their last read: their
        # second reading, by which the pane is looked at, is the next read's whether or not the record changed
        self._second: set[str] = set()

    def idles(self) -> dict[str, tuple[str, float, float]]:
        """The Pi sessions in whose pane pi-idle-check's dialog was last seen, each with the dialog's first line, since
        when its five minutes count (`idle_since`), and when it was first seen (C8.17; CC-266)."""
        return dict(self._idle)

    def idle_since(self, session_id: str, at: float) -> None:
        """Count the dialog of the session, if one is noted, from `at`: it was tried then (`executors.idlewait`)."""
        if session_id in self._idle:
            line, _, first = self._idle[session_id]
            self._idle[session_id] = (line, at, first)

    def _note_idle(self, session_id: str, line: str | None) -> None:
        """A look that was got shows the dialog whose first line is `line` in the session's pane, or None: the same
        line is the same dialog, whose line does not change while it stands, and keeps its time; another is a new one."""
        if line is None:
            self._idle.pop(session_id, None)
        elif self._idle.get(session_id, (None,))[0] != line:
            now = self._ctx.clock.now()
            self._idle[session_id] = (line, now, now)

    async def _look_for_idle(self, sessions: Sequence[Session]) -> None:
        """Look, every IDLE_LOOK_S, at the pane of each of hera's Pi sessions `sessions` whose one live Pi the round
        found (`piheld.HeldRecords.alive`), for that dialog, of which the record says nothing. A look that failed, at
        the processes or at the pane, and one of a pane in a mode of tmux's own, say nothing; and in a pane with no
        such Pi no dialog stands."""
        from agent_inbox.executors import native, pibox  # which import this module
        if self._held is None or self._ctx.clock.monotonic() < self._idle_due:
            return
        self._idle_due = self._ctx.clock.monotonic() + IDLE_LOOK_S
        for session in sessions:
            try:
                alive = self._held.alive(session.id)
                line, why = None, "no_box" if alive is not None else "unknown"
                if alive and session.tmux_session is not None:
                    screen = await native.Terminal(self._ctx, session, None, quiet=True).look()
                    line, why = native.box_on(screen, pibox.idle_line)
                if why in (None, "no_box"):
                    self._note_idle(session.id, line)
            except Exception as error:  # one pane that cannot be looked at is not the others'
                log_event("pinative.idle_failed", session=session.id, error=type(error).__name__.lower())

    def readings(self) -> dict[str, tuple[Reading, float]]:
        return {session_id: (reading, self._at[session_id]) for session_id, reading in self._readings.items()}

    def _keep(self, session_id: str, reading: Reading) -> None:
        """Keep `reading` as what the session `session_id` was last read to say; and where it is a question that
        the reading before it was not, a first question or another one, wake the engine (CC-155), whose tick
        makes the question's item: the item then waits for no tick. A question that stands as it was read
        wakes nothing, and neither does a reading that is none. An engine that cannot be woken costs the
        reading nothing: its next tick comes in its own time."""
        before = self._readings.get(session_id)
        self._readings[session_id] = reading
        if reading.state != "pending" or (before is not None and before.state == "pending"
                                          and before.asked == reading.asked):
            return
        try:
            engine = getattr(self._ctx, "engine", None)  # a reader made by itself has a context with none
            if engine is not None:
                engine.wake()
        except Exception as error:
            log_event("pinative.wake_failed", session=session_id, error=type(error).__name__.lower())

    def expect(self, session: Session) -> None:
        """Take the gateway's word that it has just sent John's Enter into the pane of `session`, at the end of
        an answer of his or a message (`executors.native.Terminal.enter`; CC-155): where it is a remote's Pi
        session, its host's early reads begin (`refresh_early`; CC-151) as at a change seen of a record there,
        the first EARLY_PERIOD_S from now unless one is due sooner. What the session does next, a question
        among it, is then read as a host's at work is, where a host none of whose records had changed waited
        for its round. A session of this host has its own round, and a Claude session no early read."""
        if session.host == HERA or session.tool != "pi":
            return
        now = self._ctx.clock.monotonic()
        self._early_until[session.host] = now + EARLY_FOR_S
        self._early[session.host] = min(self._early.get(session.host, now + EARLY_PERIOD_S), now + EARLY_PERIOD_S)

    def goals(self) -> dict[str, "goalstate.Goal"]:
        """The state of each Pi session's goal, by session id, as its record last said it: the newest word that
        any read of the session has given, kept through the reads that tell nothing of a goal, which a tail that
        holds no entry of it does, and a record that could not be read. No entry for a session whose record
        says that it has none, or of which nothing was witnessed since this process began. And with them the
        state of the own goal of each of hera's Claude sessions, as its transcript's entries last said it
        (`_read_claude_goals`; CC-154), under the same rule: no entry for a session that has none."""
        claude = {session_id: kept.goal for session_id, (_, kept) in self._claude_goals.items()
                  if kept.goal is not None}
        return {**self._goals, **claude}

    def drafting(self, session_id: str) -> bool | None:
        """Whether a goal draft of the Pi session's is open, a tweak of its goal among them, by the newest entry of
        one that any read of its record told of (`Reading.drafting`); None where none did."""
        return self._drafting.get(session_id)

    def _note_goal(self, session_id: str, reading: Reading, file: object | None) -> None:
        """Keep what stands of the goal of the session `session_id` after `reading`, a read of its record
        (`readers.goalstate.kept`): what stood where its lines told nothing, and nothing where they say none.
        `file` names the file that was read, None where none was. What stood was another file's word where that
        is not the file read before, Pi's `/new` or a resume of another session, and ends there: a new record
        says nothing of a goal by itself. So too whether a draft of one is open (`drafting`)."""
        if file is not None:
            if self._goal_file.get(session_id, file) != file:
                self._goals.pop(session_id, None)
                self._drafting.pop(session_id, None)
            self._goal_file[session_id] = file
        if reading.drafting is not None:
            self._drafting[session_id] = reading.drafting
        stands = goalstate.kept(self._goals.get(session_id), reading.told)
        if stands is None:
            self._goals.pop(session_id, None)
        else:
            self._goals[session_id] = stands

    def _note_start(self, session_id: str, file: object, size: int | None, reading: Reading) -> None:
        """After `reading`, a read of the session's record, the file `file` of `size` bytes: where it shows a request
        that stands (`readers.standing`), pending or not, keep that file, that size and where the read began, from
        which each later read then goes on, the gateway's own answer's among them; else forget them. A reading of
        `unknown` says nothing of a request, and changes nothing, but one that was of another file. `_forget` keeps
        them, as a host out of reach ends no request."""
        if reading.state == "unknown" and reading.cause != MOVED:
            return
        before, now = self._starts.pop(session_id, None), None
        if reading.start is not None and (reading.standing is not None or isinstance(reading.asked, Request)):
            now = self._starts[session_id] = (file, size, reading.start)
            for gone in list(self._starts)[:max(0, len(self._starts) - STARTS_MOST)]:
                del self._starts[gone]
        same = before == now or (before is not None and now is not None and (before[0], before[2]) == (now[0], now[2]))
        if self._remember_starts is not None and not same:  # (a size alone is not told: a file is no shorter than that)
            try:
                self._remember_starts(dict(self._starts))
            except Exception as error:  # kept in memory all the same
                log_event("pinative.remember_failed", error=type(error).__name__.lower())

    @property
    def roots(self) -> tuple[Path, ...]:
        """Where this host's Pi sessions' directories are: for whoever reads one session's record afresh
        (`read_record`), as the gateway's own answer does before it types and after (`executors.native`)."""
        return self._roots

    @property
    def codex(self) -> "CodexRecords | None":
        """What reads this host's Codex sessions' records (`readers.codexnative`); None where nothing does."""
        return self._codex

    @property
    def held(self) -> "HeldRecords | None":
        """The look by which this reader finds a record outside Pi's directory; None where it has none."""
        return self._held

    async def record_now(self, session: Session, seen: dict | None = None,
                         destination: str | None = None, *, require_held: bool = False) -> tuple[Reading, list]:
        """The Pi session `session` read now, for the gateway's own answer (`executors.native.read_now`):
        `read_record` of the file that this reader would read, after a look of its own at the session's Pi
        process where the reader has one (`readers.piheld`). A session of another host, which ssh reaches as
        `destination`, is read by the reader's own command there, asked for the look (`_far_now`).

        `seen` is the memory of one answer, by session id, of which Pi process and which file its first read was
        of where that was the file held open (`HeldRecords.source`), and None where it was the directory's. A
        later read of the same answer that is of another process or another file, the session's Pi restarted or
        its record moved between the reading and a key, is `unknown`, `record-moved`, with no lines: no key
        follows it. A session whose record is its directory's at both reads is read as ever, and a read that
        finds no file at all is `unknown` by its own cause, and is no read to remember. While a request stands, the
        read begins where the reader's own do (`_note_start`), so that it shows the request that the item shows."""
        since = self._starts.get(session.id)
        if destination is not None:
            return await self._far_now(session, seen, destination, require_held=require_held)
        if self._held is None:
            if require_held:
                return unknown("held-unseen"), []
            return await asyncio.to_thread(read_record, self._roots, session.id, newest_file, since)
        if not SESSION_ID.fullmatch(session.id):
            return unknown("not-a-session-id"), []
        await self._held.look(self._ctx, [session])
        found = await asyncio.to_thread(self._held.find, self._roots, session.id)
        if isinstance(found, Reading):
            return found, []
        source = (self._held.held_source if require_held else self._held.source)(session.id, found)
        if require_held and not source:
            return unknown("held-unseen"), []
        if seen is not None and seen.setdefault(session.id, source) != source:
            return unknown(MOVED), []
        return await asyncio.to_thread(read_record, self._roots, session.id, lambda roots, session_id: found, since)

    async def record_file(self, session: Session) -> tuple[Path, os.stat_result] | Reading:
        """The file that `record_now` would read of `session`, a Pi session of this host, with its status as
        listed, after a look of its own where the reader has one; or the `unknown` reading that says why there
        is none. For whoever reads the record otherwise than by its tail (`readers.forward`)."""
        if not SESSION_ID.fullmatch(session.id):
            return unknown("not-a-session-id")
        if self._held is None:
            return await asyncio.to_thread(newest_file, self._roots, session.id)
        await self._held.look(self._ctx, [session])
        return await asyncio.to_thread(self._held.find, self._roots, session.id)

    async def _far_now(self, session: Session, seen: dict | None, destination: str, *,
                       require_held: bool = False) -> tuple[Reading, list[str]]:
        """`record_now` for a session of another host: its record read in full by the reader's one command
        there, which is asked for the look where the reader has one, and judged as a round judges it, a
        contradicted copy never read (`HeldRecords.far`). What `seen` remembers of it is the Pi process's pid
        and the file's whole name there (`HeldRecords.far_source`)."""
        looked = () if self._held is None else ({session.id: tmux_word(session)},)
        since = self._starts.get(session.id)
        argv = remote_argv(destination, {session.id: None}, None, *looked,
                           starts=None if since is None else {session.id: since[2]})
        if argv is None:
            return unknown("no-destination"), []
        result = await self._ctx.run(argv, stdin=REMOTE_SCRIPT, timeout=REMOTE_TIMEOUT_S,
                                     max_stdout=REMOTE_OUTPUT_MOST)
        reading, tail = await asyncio.to_thread(remote_record, result, session.id, since)
        if require_held and reading.cause in ("remote-timeout", "remote-failed"):
            return reading, []
        if self._held is None or not isinstance(result.data, dict):
            return (unknown("held-unseen"), []) if require_held else (reading, tail)
        part = result.data.get(session.id)
        reading = self._held.far(session.id, part, (None, None, reading))[2]
        if reading.state == "unknown":
            return reading, []
        source = self._held.far_source(session.id, part, require_held=require_held)
        if require_held and not source:
            return unknown("held-unseen"), []
        if seen is not None and seen.setdefault(session.id, source) != source:
            return unknown(MOVED), []
        return reading, tail

    @property
    def claude_roots(self) -> tuple[Path, ...]:
        """The trees in which alone a Claude session's transcript of this host is read: for whoever reads one
        session's transcript afresh (`readers.claudenative.read_record`; `executors.native`)."""
        return self._claude_roots

    def _listed(self) -> dict[str, list[Session]]:
        """The sessions to read, by host: those the catalog lists with one of TOOLS, not archived and not halted,
        on a host whose last listing was got."""
        catalog = self._ctx.catalog
        if catalog is None:
            return {}
        hosts = catalog.hosts()
        found: dict[str, list[Session]] = {}
        for session in catalog.sessions().values():
            state = hosts.get(session.host)
            read = session.tool in TOOLS or (session.tool == "codex" and session.host == HERA
                                             and self._codex is not None)  # a Codex session of this host (C8.27)
            if read and not session.archived and not halted(session) and state is not None and state.reachable:
                found.setdefault(session.host, []).append(session)
        return found

    def _forget(self, listed: dict[str, list[Session]]) -> None:
        """Drop what is kept of every session that is no longer one to read."""
        named = {session.id for sessions in listed.values() for session in sessions}
        for kept in (self._readings, self._at, self._local, self._far, self._scripted, self._screens,
                     self._unread, self._goal_unseen, self._goal_unread, self._warden_waiting, self._warden_soon,
                     self._ask_looked, self._unopened, self._described,
                     self._idle, self._goals, self._goal_file, self._drafting, self._stepped, self._far_tail, self._far_spent,
                     self._claude_goals):
            for gone in kept.keys() - named:
                del kept[gone]
        self._second &= named
        if self._held is not None:
            self._held.forget(named)
        if self._codex is not None:
            self._codex.forget(named)

    async def refresh_local(self) -> None:
        """Read hera's sessions, each in a thread, off the event loop; a file that is the one last read, by its
        identity, is not read again while its last reading was not `unknown`. A Claude session's file is the one
        last read only while its listing names the same Claude session too, by which a path is told stale."""
        from agent_inbox.readers import claudenative  # which imports this module
        listed = self._listed()
        self._forget(listed)
        self._note_worked()
        await self._prove_ended(HERA, listed.get(HERA, []))
        chosen: tuple = ()
        if self._held is not None:  # which file each Pi session's own process holds open (CC-134): one look a round
            await self._held.look(self._ctx, [session for session in listed.get(HERA, []) if session.tool == "pi"])
            chosen = (self._held.find,)
        if self._codex is not None:  # the Codex sessions' own records, each read on from where it was last read
            await self._codex.round(self, listed.get(HERA, []))
        for session in listed.get(HERA, []):
            if session.tool == "codex":
                continue
            at = self._ctx.clock.now()
            if session.tool == "claude":
                path, listed_as = session.transcript_path, (session.claude_session_id,)
                identify = (claudenative.file_identity, path, self._claude_roots, session.claude_session_id)
                read = (claudenative.read_local, path, self._claude_roots, session.claude_session_id)
            else:
                listed_as = ()
                identify = (file_identity, self._roots, session.id, *chosen)
                read = (read_local, self._roots, session.id, *chosen)
            try:
                identity = await asyncio.to_thread(*identify)
                identity = None if identity is None else identity + listed_as
                before = self._scripted.get(session.id) or self._readings.get(session.id)
                if identity is not None and self._local.get(session.id) == identity and before is not None \
                        and before.state != "unknown":
                    self._at[session.id] = at
                    # The file as it was: the screen is looked at again
                    if session.id in self._scripted or before.opening or before.enrollment:
                        self._keep(session.id, await self._screened(session, before))
                    continue
                # A Pi record that no read has given a reading of yet, this file's, or that is more than a tail
                # longer than it was read, or shorter, so that words of it lie where no tail read them: its goal
                # from further back too
                last = self._local.get(session.id, ())
                first = session.tool != "claude" and identity is not None and (
                    before is None or before.state == "unknown" or last[:2] != identity[:2]
                    or not 0 <= identity[2] - last[2] <= TAIL_BYTES)
                more = {"earlier": True} if first else {}
                if session.tool != "claude":  # no step back through a record that one has gone through as it is
                    more["far"] = identity is None or self._stepped.get(session.id) != identity
                    if session.id in self._starts:  # a request stands: on from where it was read (CC-281)
                        more["since"] = self._starts[session.id]
                reading, identity = await asyncio.to_thread(*read, **more)
                identity = None if identity is None else identity + listed_as
                if reading.short and identity is not None:
                    self._stepped[session.id] = identity
                else:
                    self._stepped.pop(session.id, None)
            except Exception as error:  # one session that cannot be read is not the others'
                log_event("pinative.read_failed", session=session.id, error=type(error).__name__.lower())
                reading, identity = unknown("read-failed"), None
            self._note_goal(session.id, reading, None if identity is None else identity[:2])
            if session.tool == "pi" and identity is not None:
                self._note_start(session.id, identity[:2], identity[2], reading)
            self._keep(session.id, await self._screened(session, reading))
            self._at[session.id] = at
            if identity is None:
                self._local.pop(session.id, None)
            else:
                self._local[session.id] = identity
        await self._look_for_idle([session for session in listed.get(HERA, []) if session.tool == "pi"])
        self._note_unread(listed.get(HERA, []))
        await self._read_claude_goals(listed.get(HERA, []))
        if getattr(self._ctx, "question_hosts", ()) and self._ctx.clock.now() >= getattr(self, "_direct_due", 0):
            from agent_inbox.executors import direct
            self._direct_due = self._ctx.clock.now() + 30
            await direct.reconcile(self._ctx)

    def _note_worked(self) -> None:
        """Note which Pi sessions the catalog shows at work now, a turn running (`shape.fleet.busy`): that is the
        one proof a listing gives that a session has had a turn, and so ought to have a record. A session at its
        prompt proves none, whatever its status: one that has never had a turn reads `waiting` too, and `idle`
        once it was looked at. A turn shorter than a listing's period may go unseen, and its session is then
        noted at its next. WORKED_MOST ids are kept at the most, the oldest dropped; `remember` is told when
        one is new."""
        catalog = self._ctx.catalog
        if catalog is None:
            return
        new = [session.id for session in catalog.sessions().values()
               if session.tool in ("pi", "codex") and session.id not in self._worked and busy(session)]
        if not new:
            return
        self._worked.update(dict.fromkeys(new))
        for gone in list(self._worked)[:max(0, len(self._worked) - WORKED_MOST)]:
            del self._worked[gone]
        if self._remember is not None:
            try:
                self._remember(tuple(self._worked))
            except Exception as error:  # kept in memory all the same; the next that is new tells them all again
                log_event("pinative.remember_failed", error=type(error).__name__.lower())

    async def _read_claude_goals(self, sessions: list[Session]) -> None:
        """Read what stands of the own goal of each Claude session of `sessions`, this host's
        (`readers.claudegoal`; CC-154), each in a thread, after the round's readings are kept: a transcript's
        first read looks through the whole file, which no question waits for. What the last read left is given
        to the next, which then takes only what is new, and nothing of a file as it was; it is forgotten when
        the listing names another Claude session, whose transcript is another file, at once and whether or not
        that file is there yet. A read that fails leaves what stood, and the log names the session and the
        error's kind, never a word of either."""
        from agent_inbox.readers import claudegoal  # which imports this module
        for session in sessions:
            if session.tool != "claude":
                continue
            named, before = self._claude_goals.get(session.id, (None, None))
            if before is not None and named != session.claude_session_id:
                before = None
                del self._claude_goals[session.id]
            try:
                kept = await asyncio.to_thread(claudegoal.read_local, session.transcript_path, self._claude_roots,
                                               session.claude_session_id, before)
            except Exception as error:
                log_event("pinative.claude_goal_failed", session=session.id, error=type(error).__name__.lower())
                continue
            if kept is not None:
                self._claude_goals[session.id] = (session.claude_session_id, kept)

    def _note_unread(self, sessions: list[Session]) -> None:
        """Note, after a round that read `sessions`, which of its Pi sessions the reader proves nothing of: one
        whose reading is `unknown` is in a run that began at the read which first gave it so, and one whose
        reading proves something, or that has none, is in no run."""
        for session in sessions:
            if session.tool not in ("pi", "codex"):
                continue
            reading = self._readings.get(session.id)
            if reading is not None and reading.state == "unknown" and reading.cause not in _SCREEN_CAUSES:
                self._unread.setdefault(session.id, (self._at[session.id], session.host))
            else:
                self._unread.pop(session.id, None)

    def unread_sessions(self, now: float) -> list[dict]:
        """The listed Pi sessions whose own record the reader cannot read, as C10.1's `unread_sessions` has them
        but for the form of the time: each one of which every reading has been `unknown` for UNREAD_AFTER_S at
        `now`, as `{"session_id", "host", "cause", "since"}`, the cause by its newest reading (`unread_cause`) and
        `since` the clock's time of the read that began the run; the longest unread first, and then by id. A
        session whose question stands in a record that the reader does not find is one of these, which is why
        Health says them (John's report of 2026-12-03: a recovered session's box stood unseen for six hours).

        But one with no record at all (`no_record`) is said so only where a listing has shown it at work
        (`_note_worked`): a Pi session that has not had its first turn has no record either, there is nothing
        to do about it, and John is shown nothing that he can do nothing about (J99, J123; the coordinator's
        ruling of 2026-12-04). The other causes need no such sight, `record_elsewhere` among them: a session of
        this host whose own Pi holds open a record that the reader cannot take (`readers.piheld`, CC-134). A
        Claude session is none of these: its transcript is named by its listing (C8.14).

        And one more, whose record WAS read (C8.23; the coordinator's ruling of 2026-12-04): a Pi session whose
        record shows a goal draft pending while every look at its pane for DIALOG_UNREAD_AFTER_S has shown a
        dialog that is not whole or could not be had, `dialog_unread`, `since` the first such look. No item is
        made of such a dialog, so without this the session would wait with nothing anywhere to say so. It is
        out at the first look that reads the dialog, at one that reads the pane and finds no dialog in it, when
        the call has its result, and when another call takes its place, which begins its own count. A pane with
        no dialog never counts: the call may wait behind another tool, the session at work."""
        unread = []
        for session_id, (since, host) in self._unread.items():
            reading = self._readings.get(session_id)
            if reading is None or reading.state != "unknown" or now - since < UNREAD_AFTER_S:
                continue
            cause = unread_cause(reading.cause)
            if cause == "no_record" and session_id not in self._worked:
                continue
            unread.append({"session_id": session_id, "host": host, "cause": cause, "since": since})
        # And each whose record was read, and shows a goal draft pending in a dialog that no look has read for
        # DIALOG_UNREAD_AFTER_S (`_goal_screened`): DIALOG_UNREAD, since the first look that did not read it.
        unread += [{"session_id": session_id, "host": host, "cause": DIALOG_UNREAD, "since": since}
                   for session_id, (_, since, host) in self._goal_unread.items()
                   if now - since >= DIALOG_UNREAD_AFTER_S]
        return sorted(unread, key=lambda one: (one["since"], one["session_id"]))

    def ended(self) -> dict[str, float]:
        """The sessions that ended with their pane, each with the clock's time at which that was proved
        (`_prove_ended`): a session that the reader was reading, that a got listing of its host lacks, and of
        which that host's tmux server, when asked, named no session. It is the second proof of rule 9 for the
        item of a session's own call (C1.8), which then waits out no two minutes. A session that is listed again
        is one of these no more."""
        return dict(self._ended)

    async def _prove_ended(self, host: str, sessions: list[Session]) -> None:
        """Note the panes of `sessions`, the sessions of `host` that this round reads, and ask that host's tmux
        server about each session that was read at an earlier round and is among them no more, where the host's
        last listing was got: one command a host a round, which names no session's words and sends no key
        (`executors.native.session_names`), and only while there is such a session. A server that answers and
        names neither the session's own tmux name nor any name that ends in its id's first part, as agent-deck
        names a session however it is retitled, proves the pane gone: the session is ended (`ended`). A server
        that does not answer, a command that fails and a host with no destination prove nothing, and the next
        round asks again, for PANE_ASKED_FOR_S from the first round that missed the session."""
        from agent_inbox.executors import native  # which imports this module
        at = self._ctx.clock.now()
        named = {session.id for session in sessions}
        for session in sessions:
            self._ended.pop(session.id, None)
            self._missed.pop(session.id, None)
            if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session):
                self._panes[session.id] = (session.tmux_session, host, session.tmux_socket)
        catalog = self._ctx.catalog
        state = None if catalog is None else catalog.hosts().get(host)
        if state is None or not state.reachable:
            return  # its listing was not got: that says nothing of any session
        missing = [session_id for session_id, (_, where, _) in self._panes.items()
                   if where == host and session_id not in named]
        for session_id in missing:
            if at - self._missed.setdefault(session_id, at) >= PANE_ASKED_FOR_S:
                del self._panes[session_id], self._missed[session_id]
        missing = [session_id for session_id in missing if session_id in self._panes]
        if not missing:
            return
        destination = None
        if host != HERA:
            destination = catalog.destination(host)
            if destination is None:
                return
        # Each tmux server that a missing session was on is asked for its own sessions' names (CC-182): a session
        # is looked for on the server that held it, and one that does not answer proves nothing of its sessions
        listed: dict[str | None, list[str] | None] = {}
        for socket in dict.fromkeys(self._panes[session_id][2] for session_id in missing):
            own = next(self._panes[one][0] for one in missing if self._panes[one][2] == socket)
            try:
                listed[socket] = await native.session_names(self._ctx, own, destination, socket)
            except Exception as error:
                log_event("pinative.names_failed", host=host, error=type(error).__name__.lower())
                listed[socket] = None
        for session_id in missing:
            names = listed[self._panes[session_id][2]]
            if names is None:
                continue
            own, suffix = self._panes[session_id][0], "_" + session_id.split("-")[0]
            if own in names or any(name.endswith(suffix) for name in names):
                continue
            del self._panes[session_id], self._missed[session_id]
            self._ended[session_id] = at
            log_event("pinative.pane_gone", session=session_id, host=host)
        for gone in list(self._ended)[:max(0, len(self._ended) - ENDED_MOST)]:
            del self._ended[gone]

    def failing(self) -> dict[str, float]:
        """The remotes whose command is failing, each with the clock's time of the first round of that run of
        failures: the command timed out, did not exit 0, printed no JSON object, could not be started, or could not
        be made for want of a destination. A round that is got ends the run, and so does the host's having no
        session left that a command could read, or no listing got, which is the catalog's own to say. Health makes
        its notice of it, one episode a host (`health.Health._pi_unread`; C11.8's `pi-unread-<host>`)."""
        return dict(self._failing)

    async def refresh_remotes(self) -> None:
        """Read each remote's sessions, Pi's and Claude's, one command a host, the hosts together. A host with no
        destination that agent-deck names, and one whose command cannot be made, is not read, and its sessions'
        readings are `unknown`."""
        listed = self._listed()
        self._forget(listed)
        self._note_worked()
        if not self._remote:
            return
        hosts = [host for host in listed if host != HERA]
        for gone in self._failing.keys() - set(hosts):
            del self._failing[gone]  # nothing of it is owed a read now
        # A remote whose last session a listing lacks is among `listed` no more: its panes are asked about too
        asked = {where for _, where, _ in self._panes.values() if where != HERA} | set(hosts)
        await asyncio.gather(*(self._prove_ended(host, listed.get(host, [])) for host in sorted(asked)))
        await asyncio.gather(*(self._refresh_remote(host, listed[host]) for host in hosts))
        for host in hosts:
            self._note_unread(listed[host])

    async def refresh_early(self) -> list[str]:
        """Read again, before its round, each remote host whose early read is due (CC-151), the hosts together;
        and return which were read.

        A host's Pi record that shows a call which pi-warden holds, in its dialog or with none, waited for its
        host's next round to be read, REMOTE_PERIOD_S at the worst, and a dialog for the round after that
        (`readers.wardenscreen`'s two readings). A session that comes to such a call is one at work, whose
        record changes; so a host is read early only while a read of it has seen a Pi record change: its next
        read comes EARLY_PERIOD_S after each read, until EARLY_FOR_S have passed since the last change. And a
        record that first shows calls with no result is read again after `wardenscreen.SOON_S`, the second
        reading that a look at its pane needs. A host none of whose records changes gets nothing new, but for
        the while that follows the gateway's own Enter into one of its Pi sessions (`expect`; CC-155).

        An early read is the host's own one command (`_refresh_remote`), naming its Pi sessions that were read
        before (`_early_sessions`), each with the size kept of its record: a record as it was costs its
        "unchanged" answer, and is left as it was read, with no look at any pane; a record that changed is read
        as its round reads it. A round that fails begins no early read."""
        if not self._remote or not self._early:
            return []
        now, listed = self._ctx.clock.monotonic(), self._listed()
        for gone in self._early.keys() - (listed.keys() - {HERA}):
            del self._early[gone]
            self._early_until.pop(gone, None)
        due = sorted(host for host, at in self._early.items() if at <= now and host not in self._in_round)
        for host in due:
            del self._early[host]
        await asyncio.gather(*(self._refresh_remote(host, self._early_sessions(listed[host]), early=True)
                               for host in due))
        return due

    def _early_sessions(self, sessions: list[Session]) -> list[Session]:
        """The sessions of `sessions`, a remote host's, that an early read names: its Pi sessions whose record
        a round has read, so that the command names each by the size kept of it. A Claude session, and a
        session not read yet, are their host's round's."""
        return [session for session in sessions if session.tool == "pi" and session.id in self._far]

    def _note_early(self, host: str, changed: bool, soon: bool, failed: bool) -> None:
        """After a read of `host`, say when its next early read is due, if any (`refresh_early`): `changed`,
        the read saw a Pi record there change; `soon`, it saw calls with no result for the first time;
        `failed`, the command failed."""
        now = self._ctx.clock.monotonic()
        if failed:
            self._early.pop(host, None)
            self._early_until.pop(host, None)
            return
        if changed or soon:
            self._early_until[host] = now + EARLY_FOR_S
        if soon:
            from agent_inbox.readers import wardenscreen  # which imports this module
            self._early[host] = now + wardenscreen.SOON_S
        elif now + EARLY_PERIOD_S < self._early_until.get(host, now):
            self._early[host] = now + EARLY_PERIOD_S
        else:
            self._early.pop(host, None)
            self._early_until.pop(host, None)

    def _note_round(self, host: str, at: float, failure: dict | None) -> None:
        """Note that the round of `host` begun at `at` failed, with `failure` what the log says of it, or was got,
        None. The log has one line when a run of failures begins and one when it ends, and none for a round
        between: the Health page says the rest, once a host."""
        if failure is None:
            if self._failing.pop(host, None) is not None:
                log_event("pinative.remote_back", host=host)
        elif host not in self._failing:
            self._failing[host] = at
            log_event("pinative.remote_failed", host=host, **failure)

    def _locator(self, session: Session) -> str | Reading | None:
        """What names a Claude session of a remote to its host's command (`readers.claudenative.remote_locator`):
        its transcript's path, or `@` and its Claude session's id where the listing gives no path that is its
        own; or the `unknown` reading that says why it is not named at all. None for a Pi session."""
        from agent_inbox.readers import claudenative  # which imports this module
        if session.tool != "claude":
            return None
        return claudenative.remote_locator(session.transcript_path, session.claude_session_id)

    def _chosen(self, sessions: list[Session]) -> list[Session]:
        """The sessions of `sessions` that one command reads: the longest unread first, one never read before
        any, so that a host of more than a command has room for has each read in its turn; REMOTE_SESSIONS_MOST Pi
        sessions at most; and no more of both tools than the command's output bound has room for, by what each may
        add to it at the most, a Pi session's first read more than its later ones.

        One read from a start (`_note_start`) counts as what its record held from there at its last read, and a tail
        for what was written since: it is START_FAR_MOST at the most, but so many bytes for each would leave room for
        two such sessions, and none for the rest of their host. More may have been written, so after a command that
        failed, for all that it printed maybe, it counts as START_FAR_MOST till it is read again."""
        from agent_inbox.readers.claudenative import REMOTE_SESSION_BYTES  # which imports this module
        chosen, room, pi = [], REMOTE_OUTPUT_MOST, 0

        def tail(session_id: str) -> int:
            if session_id in self._far_tail or session_id not in self._starts:
                return self._far_tail.get(session_id, TAIL_BYTES)
            _, size, start = self._starts[session_id]
            last = self._readings.get(session_id)
            failed = last is not None and last.cause in ("remote-timeout", "remote-failed")
            return START_FAR_MOST if failed else min(START_FAR_MOST, max(size - start, TAIL_BYTES) + TAIL_BYTES)
        for session in sorted(sessions, key=lambda session: (self._at.get(session.id, float("-inf")), session.id)):
            # A Pi session whose size the command will not name is read as a first: with its look further back
            cost = REMOTE_SESSION_BYTES if session.tool == "claude" else (
                REMOTE_PI_BYTES + (0 if session.id in self._far else REMOTE_GOAL_BYTES)
                + 2 * (tail(session.id) - TAIL_BYTES))  # a longer tail, as JSON strings
            if cost > room or (session.tool != "claude" and pi == REMOTE_SESSIONS_MOST):
                break
            chosen.append(session)
            room -= cost
            pi += session.tool != "claude"
        return chosen

    async def _refresh_remote(self, host: str, sessions: list[Session], *, early: bool = False) -> None:
        """One read of `host`'s `sessions` by its one command. `early` says that it is no round of the host's
        but a read before its round (`refresh_early`): a record that the far side says is unchanged is then left
        as it was read, its pane not looked at, unless it is due its second reading (`_second`). A host whose
        command is out is not read beside it: an early read is then not made, and a round waits for it."""
        while host in self._in_round:
            if early:
                return
            await asyncio.sleep(EARLY_TICK_S / 10)
        self._in_round.add(host)
        try:
            await self._read_remote(host, sessions, early)
        finally:
            self._in_round.discard(host)

    async def _read_remote(self, host: str, sessions: list[Session], early: bool) -> None:
        at = self._ctx.clock.now()
        sendable, locators = [], {}
        for session in sessions:
            locator = self._locator(session)
            if isinstance(locator, Reading):
                self._keep(session.id, locator)
                self._at[session.id] = at
                self._far.pop(session.id, None)
            else:
                sendable.append(session)
                locators[session.id] = locator
        if not sendable:
            self._failing.pop(host, None)  # nothing of it is owed a read now
            return
        chosen = self._chosen(sendable)
        known = {session.id: (self._far[session.id][1] if session.id in self._far else None) for session in chosen}
        wanted = {session.id: known[session.id] for session in chosen if session.tool != "claude"}
        claude = {session.id: (known[session.id], locators[session.id]) for session in chosen
                  if session.tool == "claude"}
        destination = self._ctx.catalog.destination(host)
        # Which record each Pi session's own process holds open there (CC-141): asked of the same one command
        looked = () if self._held is None else ({session.id: tmux_word(session) for session in chosen},)
        # A Pi session whose last tail was short is asked for a longer one, and read in full (CC-157)
        tails = {session_id: self._far_tail[session_id] for session_id in wanted if session_id in self._far_tail}
        # And one whose record shows a request is read on from where it was read (CC-281)
        since = {session_id: self._starts[session_id] for session_id in wanted
                 if session_id in self._starts and session_id not in tails}
        argv = None if destination is None else remote_argv(
            destination, wanted, claude, *looked, tails=tails, starts={one: kept[2] for one, kept in since.items()})
        try:
            if argv is None:
                found = {session_id: (None, None, unknown("no-destination")) for session_id in known}
                failure = {"code": None, "timed_out": False, "error": "no-destination"}
            else:
                runner = self._ctx.run if self._run is None else self._run
                result = await runner(argv, stdin=REMOTE_SCRIPT, timeout=REMOTE_TIMEOUT_S,
                                      max_stdout=REMOTE_OUTPUT_MOST)
                # Megabytes of tails: split, parsed and judged in a thread, as a local file is read in one
                found = await asyncio.to_thread(remote_readings, result, wanted, dict(self._far), claude, since)
                got = result.code == 0 and not result.timed_out and isinstance(result.data, dict)
                for session_id in wanted if got and looked else ():  # (also of a record that is as it was)
                    part = result.data.get(session_id)
                    line = _strings(part.get("idle")) if isinstance(part, dict) else None
                    if line is not None:  # (else its look failed there, and says nothing)
                        self._note_idle(session_id, line[0].rstrip() if line else None)
                if got and self._held is not None:
                    found.update({session_id: self._held.far(session_id, result.data.get(session_id),
                                                             found[session_id]) for session_id in wanted})
                failure = None if got else {"code": result.code, "timed_out": result.timed_out, "error": None}
        except Exception as error:
            failure = {"code": None, "timed_out": False, "error": type(error).__name__.lower()}
            found = {session_id: (None, None, unknown("remote-failed")) for session_id in known}
        self._note_round(host, at, failure)
        listed = {session.id: session for session in sessions}
        changed = soon = False
        for session_id, (name, size, reading) in found.items():
            # A Pi record that the far side found as it was kept, and one that it read anew (`_named`)
            kept = self._far.get(session_id) if session_id in wanted else None
            same = kept is not None and (name, size) == kept[:2]
            changed = changed or (kept is not None and name is not None and not same)
            if early and same and session_id not in self._second:
                self._at[session_id] = at  # read, and as it was: what was made of it stands, with no look
                continue
            self._second.discard(session_id)
            waited = self._warden_waiting.get(session_id)
            self._note_goal(session_id, reading, name)
            if session_id in wanted:
                self._note_start(session_id, name, size, reading)
            shown = reading if session_id not in listed else await self._screened(listed[session_id], reading)
            self._keep(session_id, shown)
            self._at[session_id] = at
            if session_id in wanted and self._warden_waiting.get(session_id) not in (None, waited):
                self._second.add(session_id)  # calls first seen waiting: read again soon (`refresh_early`)
                soon = True
            # A Pi record that is another file than was read, or more than a tail longer, or shorter: words of
            # it lie where no tail read them, so no size is kept of it and the next round reads it as a first,
            # with the far side's look further back (REMOTE_SCRIPT)
            last = self._far.get(session_id) if session_id in wanted else None
            apart = last is not None and (name != last[0] or not 0 <= size - last[1] <= TAIL_BYTES)
            if name is None or size is None or reading.state == "unknown" or apart:
                self._far.pop(session_id, None)
            else:
                self._far[session_id] = (name, size, reading)
            if session_id in wanted:
                self._note_short(session_id, name, size, reading, tails.get(session_id, TAIL_BYTES))
        self._note_early(host, changed, soon, failure is not None)

    def _note_short(self, session_id: str, name: str | None, size: int | None, reading: Reading, tailed: int) -> None:
        """After a read of a remote Pi session's record, the file `name` of `size` bytes, by a tail of `tailed`
        bytes: say how long a tail its next round asks for (CC-157). Lines that are short (`Reading.short`), of a
        file longer than its tail, ask for twice the tail, STEP_MOST at the most, and the record is then read
        in full at that round, no size kept of it; one tail a round, so that a command's output stays within
        what `_chosen` counted. A tail of STEP_MOST that is short still ends the climb, and the file as it
        then stood is not climbed again: its plain tail is read as ever. Anything else ends it too."""
        short = reading.short and name is not None and size is not None  # short lines are never a whole file's
        if short and tailed < STEP_MOST and self._far_spent.get(session_id) != (name, size):
            self._far_tail[session_id] = 2 * tailed  # STEP_MOST is TAIL_BYTES doubled five times
            self._far.pop(session_id, None)
            return
        self._far_tail.pop(session_id, None)
        if short:  # the bound met, now or at an earlier round of this file as it stands
            self._far_spent[session_id] = (name, size)
        elif not short and name is not None:  # read, and its lines not short: whatever was spent is over
            self._far_spent.pop(session_id, None)

    # A Code Mode session's question, read from its terminal's screen (C8.20).

    async def _screened(self, session: Session, reading: Reading) -> Reading:
        """`_screened_by_kind`'s reading, with what `reading`, the record's own, says for a flag (`carried`)."""
        return carried(await self._screened_by_kind(session, reading), reading)

    async def _screened_by_kind(self, session: Session, reading: Reading) -> Reading:
        """The reading to keep for `session` in place of `reading`, its transcript's own: `reading` itself, but
        for a Claude session whose transcript shows a script that asks, unfinished, and no call of its own
        pending (`readers.claudenative.Dispatch`). Its dialog's `AskUserQuestion` line is written only after
        the answer, so the pane is looked at, once a round, by one command that sends no key
        (`executors.native.Terminal.look`):

        - no dialog there: `none`;
        - a look that failed, a pane in a mode of tmux's own, a tmux name out of its form: `unknown`,
          `screen-unread`;
        - a dialog that is none of one question with a typed answer's row that holds nothing, tabs among them:
          `unknown`, `screen-unfit`, and the question is left to the scanner's page;
        - a dialog whose question, header or a label the script's code does not hold, white space apart
          (`readers.claudenative.witnessed`): `unknown`, `screen-unwitnessed`;
        - a dialog seen so for the first time, or another than the last look showed: `unknown`, `screen-once`;
        - the same dialog as the look before, under the same script and count of answers: `pending`, with the
          question as the screen draws it (`executors.claudebox.asked_on`), marked as read from the screen, its
          call's id the script's call and the dialog's number in it.

        `unknown` opens nothing and closes nothing.

        And for a Pi session whose record shows an `ask_user` call of one question pending whose box has the row
        of a typed answer: what `_ask_screened` gives, the same reading with where its box stands (CC-168).

        And for a Pi session whose record shows a goal draft's call pending (C8.23): what `_goal_screened` gives;
        and for one whose record shows a call with no result yet, which pi-warden may hold in its dialog: what
        `readers.wardenscreen.screened` gives.

        And for a Pi session whose record shows an opening of Pi's question bridge, or its enrollment: what
        `questionbridge.observe` gives. That reading is the record's own word, and no look's: what a look kept of
        the record as it stood before the opening (`_scripted`: a call at work, `wardenscreen`; the call before
        its opening was written, `_ask_screened`; a goal draft, `_goal_screened`) is the record no more, and is
        let go, and so is pi-warden's timer, which would keep such a reading once its look ends, as every other
        reading of the session takes its place (`wardenscreen.screened`). A round that finds the file as it was
        then screens the bridge's reading again, and never that older one, which shows no call pending, or the
        call by its own id and not the bridge's, and so would close the question's item as answered at the
        terminal while it waits there (CC-230).

        And an `ask_user` call with no opening, on a host that takes bridge questions, is held (`_held_once`):
        `unknown`, `awaiting-broker`, at its first sight; and so is a goal draft at the first look that reads its
        dialog whole. Where the record's tail holds the bridge's enrollment, as in a session's first turns, the
        bridge's branch reads such an `ask_user` call: `questionbridge.route` counts each read of a call with no
        opening, and fixes the call to the terminal at the second. Its first sight is the route's own reserved
        read. A call behind an earlier call of its own message reads `none` (`_judged`), and none of these reads
        it."""
        from agent_inbox.readers import claudenative, wardenscreen  # which import this module
        if session.tool == "pi" and (reading.opening or reading.enrollment) and isinstance(reading.asked, Asked):
            from agent_inbox import questionbridge
            self._scripted.pop(session.id, None)
            self._warden_soon.pop(session.id, None)
            ok, destination = self._pane(session)
            return await questionbridge.observe(self._ctx, session, reading, ok, destination, self._described)
        if session.tool == "pi":  # a call with no result yet may be one that pi-warden holds in its dialog
            held = await wardenscreen.screened(self, session, reading)
            if held is not None:
                return held
        if session.tool == "pi" and reading.state == "pending" and isinstance(reading.asked, GoalAsked):
            return await self._goal_screened(session, reading)
        if session.tool == "pi" and reading.state == "pending" and isinstance(reading.asked, Asked):
            if self._held_once(session, reading):
                return unknown(AWAITING_BROKER)
            return await self._ask_screened(session, reading)
        self._ask_looked.pop(session.id, None)
        dispatch = reading.dispatch if session.tool == "claude" else None
        if reading.limit is not None:  # a Claude session at its usage limit, by its transcript's own word (C8.24):
            # the notice ended its turn, so no call and no script's question stands beside it (`claudenative.judge`)
            return await self._limit_screened(session, reading)
        self._goal_unseen.pop(session.id, None)
        self._goal_unread.pop(session.id, None)
        if dispatch is None or reading.state == "pending":
            self._scripted.pop(session.id, None)
            self._screens.pop(session.id, None)
            return reading
        self._scripted[session.id] = reading
        try:
            question, said = await self._on_screen(session, dispatch)
        except Exception as error:
            log_event("pinative.look_failed", session=session.id, error=type(error).__name__.lower())
            question, said = None, unknown("screen-unread")
        if question is None:
            self._screens.pop(session.id, None)
            return said
        seen = (dispatch.call_id, dispatch.answered, question)
        if self._screens.get(session.id) != seen:
            self._screens[session.id] = seen
            return unknown("screen-once")
        asked = claudenative.Asked(f"{dispatch.call_id}{claudenative.SCREEN_MARK}{dispatch.answered + 1}",
                                   dispatch.asked_at, (question,), screen=True)
        return Reading("pending", asked)

    # The first sight of a call that Pi's question bridge may yet open (CC-230).

    def _held_once(self, session: Session, reading: Reading) -> bool:
        """Whether `reading`, which shows a call of `session` pending with no opening of Pi's question bridge, an
        `ask_user` call or a goal draft whose dialog a look read whole (`_goal_screened`), is held for this read
        (CC-230; the bridge's plan, "ambiguous enrollment on an opted-in host fails closed"), on a host that takes
        bridge questions (`Context.question_hosts`). The bridge writes its opening just after the call's tool
        begins, and a read between the two would show the call as no bridge's: its own item made, then closed as
        answered at the terminal once the opening is read, and the call's route fixed by that item to the
        terminal (`questionbridge.route`, legacy). So the reading kept now is `unknown`, which opens nothing and
        closes nothing, at the call's first sight, which is noted: the next read shows the opening, and the
        bridge's item comes; or it shows the call as it was, and the call's own item comes, a read later than it
        did (on another host, at its host's next round: an early read that finds the record unchanged keeps what
        was made of it, `_read_remote`). A call behind an earlier call of its own message is no pending call here
        at all (`_judged`).

        What a look was kept against (`_scripted`) is let go with it, since a round that finds the file as it was
        screens that before the reading kept here (`refresh_local`), and would not read the call again while the
        file stands as it is.

        An `ask_user` call whose record's tail holds the bridge's enrollment is read by the bridge's branch of
        `_screened`, and not here: the call's route holds its first sight (`questionbridge.route`, reserved). A
        goal draft is held here either way: its reading is the bridge's only once its opening stands."""
        if session.host not in getattr(self._ctx, "question_hosts", ()):
            return False
        if self._unopened.get(session.id) == reading.asked.call_id:
            return False
        self._unopened[session.id] = reading.asked.call_id
        self._scripted.pop(session.id, None)
        return True

    # A question's box at its editor of a typed answer (CC-168): the record says that the call is pending and
    # nothing of where its box stands.

    async def _ask_screened(self, session: Session, reading: Reading) -> Reading:
        """The reading to keep for `session`, a Pi session whose record shows the `ask_user` call of `reading`
        pending: the same reading, the record's own, and, where the call is of one question whose box has the row
        of a typed answer, with where a look at the pane saw that box stand (`Asked.editor`): `empty` or `words`
        where it shows this question's editor of a typed answer, by what it holds (`executors.native.pi_editor`),
        and None for anything else, a look that failed among them.

        At its editor a box shows no list: no option can be chosen there, and Escape, which brings the list
        back, is never the gateway's to send (C8.19). The record cannot say it, so the pane is looked at by one
        command that sends no key (`executors.native.Terminal.look`): every round for a session of this host,
        the record being as it was or not; for a session of another host, where the look is one more ssh
        command, no more often than FAR_LOOK_EVERY_S while the same call stands, what the last look said kept
        between, a look that failed or read nothing among them. This host's look is not logged (`quiet`): it is
        made every round for as long as a question stands. No look is made for a call with no options, whose
        form is Pi's own input (CC-166), a call of several questions or of several choices, one that allows no
        typed answer, an overlay, or a session whose terminal the gateway cannot name: none of them has an editor
        that the gateway reads.

        The look changes nothing but that one mark. It opens no item and closes none: the record alone says
        that the call is pending."""
        from agent_inbox.executors import native  # which imports this module
        self._goal_unseen.pop(session.id, None)
        self._goal_unread.pop(session.id, None)
        self._screens.pop(session.id, None)
        asked = reading.asked
        if not (asked.options and len(asked.options) >= 2 and asked.freeform and asked.question
                and not (asked.batch or asked.multiple or asked.overlay)) \
                or not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
            self._scripted.pop(session.id, None)
            self._ask_looked.pop(session.id, None)
            return reading
        self._scripted[session.id] = reading  # the record as it is: its pane is looked at again at the next round
        destination, now = None, self._ctx.clock.now()
        if session.host != HERA:
            destination = self._ctx.catalog.destination(session.host)
            if destination is None or DESTINATION.fullmatch(destination) is None:
                return reading
            last = self._ask_looked.get(session.id)
            if last is not None and last[0] == asked.call_id and now - last[1] < FAR_LOOK_EVERY_S:
                return reading if last[2] is None else dataclasses.replace(
                    reading, asked=dataclasses.replace(asked, editor=last[2]))
        try:  # the look and its reading both: an error of either is this session's alone, and ends no round
            screen = await native.Terminal(self._ctx, session, destination, quiet=True).look()
            held = native.pi_editor(screen, asked)  # None of a look that failed and of a pane scrolled back too
        except Exception as error:
            log_event("pinative.look_failed", session=session.id, error=type(error).__name__.lower())
            held = None
        mark = None if held is None else "words" if held else "empty"
        # Kept whatever it saw, a look that failed or a pane scrolled back among them: a far pane is not looked at
        # again within FAR_LOOK_EVERY_S for want of having seen anything
        self._ask_looked[session.id] = (asked.call_id, now, mark)
        return reading if mark is None else dataclasses.replace(reading, asked=dataclasses.replace(asked, editor=mark))

    # A goal draft's dialog (C8.23): the record says that the call is pending, and the screen that it can be answered.

    async def _goal_screened(self, session: Session, reading: Reading) -> Reading:
        """The reading to keep for `session`, a Pi session whose record shows the goal draft's call of `reading`
        pending. The pane is looked at, once a round, by one command that sends no key
        (`executors.native.Terminal.look`), and read as pi-goal-x draws its dialog (`executors.goalbox.read`):

        - the dialog whole, its header the one of the record's kind of draft, a sisyphus draft's own or the
          plain one: `pending`, the call with the auditor's state as the screen's line says it; but on a host that
          takes questions of Pi's question bridge, whose opening of the draft may yet come, `unknown`,
          `awaiting-broker`, at the call's first such look (`_held_once`; CC-230);
        - no dialog there at all, as where the tool answers the call at once or another tool still runs before
          it: `none`;
        - a dialog that is not whole, its rows cut off by a short pane, its line of keys cut by a narrow one or
          naming other keys, other labels, another layout; or a header that is not the record's kind:
          `unknown`, `screen-unfit`;
        - a look that failed, a pane in a mode of tmux's own, no terminal that the gateway may look at:
          `unknown`, `screen-unread`.

        Only the first is a question: nothing is shown that cannot be answered (J99), and the next round looks
        again. The log has one line when a call's dialog is first not seen so, with the session's id and the
        cause and no word of the draft, and none for a round after it while the cause is the same. And it is
        not silent: a call makes its session one of Health's unread sessions (`unread_sessions`) once
        DIALOG_UNREAD_AFTER_S have passed since the first of a run of looks that each showed a dialog not whole
        or could not be had. A look that read the pane and found no dialog in it at all is none of those and
        ends such a run: the call may wait behind another tool of the same message, and the session is then
        at work, not waiting on John (the coordinator's ruling of 2026-12-04)."""
        self._scripted[session.id] = reading
        asked = reading.asked
        try:
            found, cause = await self._goal_on_screen(session, asked)
        except Exception as error:
            log_event("pinative.look_failed", session=session.id, error=type(error).__name__.lower())
            found, cause = unknown("screen-unread"), "look-failed"
        if cause is None:
            self._goal_unseen.pop(session.id, None)
            self._goal_unread.pop(session.id, None)
            # Its dialog read whole before the bridge's opening came: held as a question's call is (CC-230)
            if self._held_once(session, reading):
                return unknown(AWAITING_BROKER)
            return found
        if self._goal_unseen.get(session.id) != (asked.call_id, cause):
            self._goal_unseen[session.id] = (asked.call_id, cause)
            log_event("pinative.goal_unseen", session=session.id, cause=cause)
        if cause == _NO_DIALOG:  # the pane was read and holds no dialog: nothing waits on him there
            self._goal_unread.pop(session.id, None)
        elif self._goal_unread.get(session.id, ("",))[0] != asked.call_id:  # this call's first look of the kind
            self._goal_unread[session.id] = (asked.call_id, self._ctx.clock.now(), session.host)
        return found

    # The rate-limit options menu (C8.24): the transcript says that the session is at its limit, the screen that
    # the menu stands open and can be answered.

    async def _limit_screened(self, session: Session, reading: Reading) -> Reading:
        """The reading to keep for `session`, a Claude session whose transcript's newest record of the
        conversation is the notice of its usage limit (`reading.limit`; `readers.claudenative.Limit`). No pane is
        looked at on no such word of the record. Under it the pane is looked at, once a round, by one command
        that sends no key (`executors.native.Terminal.look`), and read as Claude Code draws its rate-limit
        options menu (`executors.limitbox.read`):

        - the menu whole, under its own title: `pending`, the question with its rows as the screen drew them
          (`readers.claudenative.LimitAsked`);
        - no menu there at all, as after John chose at the terminal: the transcript's own reading;
        - a menu that is not whole, or a dialog of the same frame under another title: `unknown`,
          `screen-unfit`;
        - a look that failed, a pane in a mode of tmux's own, no terminal that the gateway may look at:
          `unknown`, `screen-unread`.

        Only the first is a question (J99). The log has one line when a limit's menu is first not seen so, with
        the session's id and the cause, and the session is one of Health's unread sessions once
        DIALOG_UNREAD_AFTER_S have passed since the first of a run of looks that each showed a menu not whole or
        could not be had, as for a goal draft's dialog (`_goal_screened`); a look that read the pane and found no
        menu ends such a run."""
        from agent_inbox.readers import claudenative  # which imports this module
        self._scripted[session.id] = reading
        limit = reading.limit
        call_id = claudenative.LIMIT_CALL + limit.record_id
        try:
            found, cause = await self._limit_on_screen(session, reading, call_id)
        except Exception as error:
            log_event("pinative.look_failed", session=session.id, error=type(error).__name__.lower())
            found, cause = dataclasses.replace(unknown("screen-unread"), limit=limit), "look-failed"
        if cause is None:
            self._goal_unseen.pop(session.id, None)
            self._goal_unread.pop(session.id, None)
            return found
        if self._goal_unseen.get(session.id) != (call_id, cause):
            self._goal_unseen[session.id] = (call_id, cause)
            if cause != _NO_DIALOG:
                log_event("pinative.limit_unseen", session=session.id, cause=cause)
        if cause == _NO_DIALOG:  # the pane was read and holds no menu: nothing waits on him there
            self._goal_unread.pop(session.id, None)
        elif self._goal_unread.get(session.id, ("",))[0] != call_id:  # this limit's first look of the kind
            self._goal_unread[session.id] = (call_id, self._ctx.clock.now(), session.host)
        return found

    def _pane(self, session: Session) -> tuple[bool, str | None]:
        """Whether the gateway may look at the pane of `session`, and the destination that it is looked at
        through, None for a session of this host: its tmux session must bear a name that may be given to tmux
        (TMUX_NAME), and a session of another host must have a destination in its form (DESTINATION)."""
        if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
            return False, None
        if session.host == HERA:
            return True, None
        destination = self._ctx.catalog.destination(session.host)
        if destination is None or DESTINATION.fullmatch(destination) is None:
            return False, None
        return True, destination

    async def _limit_on_screen(self, session: Session, reading: Reading, call_id: str) -> tuple[Reading, str | None]:
        """The reading that the session's pane gives now of the limit that `reading` witnesses
        (`_limit_screened`), and why it is no question, as the log says it, None where it is one."""
        from agent_inbox.executors import limitbox, native  # which import this module
        from agent_inbox.readers import claudenative
        limit = reading.limit
        unread = dataclasses.replace(unknown("screen-unread"), limit=limit)
        seen, destination = self._pane(session)
        if not seen:
            return unread, "no_terminal"
        screen = await native.Terminal(self._ctx, session, destination).look()
        why = native.unseen(screen)
        if why is not None:
            return unread, why
        box = limitbox.read(screen[1:])
        if box is None:
            return dataclasses.replace(reading, dispatch=None), _NO_DIALOG
        if isinstance(box, str) or box.title != limitbox.TITLE:
            return dataclasses.replace(unknown("screen-unfit"), limit=limit), box if isinstance(box, str) else "title"
        asked = claudenative.LimitAsked(call_id, limit.at, limit.said, box.title, box.rows, box.pointer)
        return Reading("pending", asked, None, None, limit), None

    async def _goal_on_screen(self, session: Session, asked: GoalAsked) -> tuple[Reading, str | None]:
        """The reading that the session's pane gives of the pending goal draft `asked` now (`_goal_screened`),
        and why it is no question, as the log says it, None where it is one."""
        from agent_inbox.executors import goalbox, native  # which import this module
        seen, destination = self._pane(session)
        if not seen:
            return unknown("screen-unread"), "no_terminal"
        screen = await native.Terminal(self._ctx, session, destination).look()
        why = native.unseen(screen)
        if why is not None:
            return unknown("screen-unread"), why
        box = goalbox.read(screen[1:])
        if box is None:
            return NONE, _NO_DIALOG
        if isinstance(box, str):
            return unknown("screen-unfit"), box
        if box.kind != goalbox.kind_of(asked.mode):
            return unknown("screen-unfit"), "kind"
        return Reading("pending", dataclasses.replace(asked, auditor=box.auditor)), None

    async def _on_screen(self, session: Session, dispatch: object) -> tuple[object | None, Reading]:
        """The question that the session's pane shows now, read as Claude Code draws the dialog of one question
        and witnessed by the script's code; or None with the reading that says why there is none (`_screened`)."""
        from agent_inbox.executors import claudebox  # which imports this module
        from agent_inbox.readers import claudenative
        box, said = await self._claude_dialog(session)
        if box is None:
            return None, said
        question = claudebox.asked_on(box)
        if not claudenative.witnessed(dispatch.code, question):
            return None, unknown("screen-unwitnessed")
        return question, NONE

    async def _claude_dialog(self, session: Session) -> tuple[object | None, Reading]:
        """The dialog of one question that the Claude session's pane shows now, as Claude Code draws it
        (`executors.claudebox.read_box`), one whose words can be read as a question (`claudebox.asked_on`) and
        whose pointer is on one row; or None with the reading that says why there is none: `none` for a pane
        with no dialog, `screen-unread` for a look that could not be had, and `screen-unfit` for a dialog that
        is none of one question with a typed answer's row that holds nothing (`_screened`). One command that
        sends no key."""
        from agent_inbox.executors import claudebox, native  # which import this module
        seen, destination = self._pane(session)
        if not seen:
            return None, unknown("screen-unread")
        screen = await native.Terminal(self._ctx, session, destination).look()
        box, why = native.box_on(screen, claudebox.read_box)
        if box is None and why != "no_box":
            return None, unknown("screen-unread")
        if box is None:
            tabs = claudebox.read_tabs([line.rstrip() for line in screen[1:]])
            return None, NONE if tabs is None else unknown("screen-unfit")
        if claudebox.asked_on(box) is None or box.highlighted() is None:
            return None, unknown("screen-unfit")
        return box, NONE

    async def run(self, stop: asyncio.Event) -> None:
        """Read until `stop` is set, or this is cancelled: hera's sessions every LOCAL_PERIOD_S, the catalog's own
        pace for hera, and the remotes' every REMOTE_PERIOD_S. A round that fails is logged, and the next reads
        again."""
        rounds = (("local", self.refresh_local, LOCAL_PERIOD_S), ("remotes", self.refresh_remotes, REMOTE_PERIOD_S),
                  ("early", self.refresh_early, EARLY_TICK_S))
        def while_open(refresh: Callable[[], Awaitable[object]]) -> Callable[[], Awaitable[None]]:
            async def guarded() -> None:
                effect = self._ctx.drain.admit()
                if effect is not None:
                    with effect.track():
                        await refresh()
            return guarded

        tasks = [asyncio.create_task(_every(source, while_open(refresh), period, "pinative.round_failed"))
                 for source, refresh, period in rounds]
        try:
            await stop.wait()
        finally:
            from agent_inbox.readers import wardenscreen  # which imports this module
            wardenscreen.stop(self)
            if self._codex is not None:
                self._codex.stop()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
