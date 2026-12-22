"""A Codex session's own record of a question that is open (the contracts' C8.27): the `request_user_input` call of
a Codex session that no output answers yet, read from the session's rollout and never from its screen. Everything
here was read from a real Codex CLI 0.172.0 in a tmux pane of its own under a scripted provider, with no model
(`tests/fixtures/codex_question.json`), and from the structure alone of one real session's record.

**The record** is a rollout, `<Codex home>/sessions/<year>/<month>/<day>/rollout-<local time>-<thread id>.jsonl`.
Its lines are JSON objects, `{"timestamp", "ordinal", "type", "payload"}`; the first is the `session_meta`. What
is read of them:

- a turn's bounds: `event_msg` lines whose `payload.type` is `task_started`, `task_complete` or `turn_aborted`;
- a call: a `response_item` whose `payload.type` is `function_call` (`name`, `arguments`, a JSON text, `call_id`),
  `custom_tool_call` (`name`, `input`, `call_id`) or `local_shell_call` (`action`, `call_id`, and no name; captured,
  `local_shell` of the approvals' fixture), written when the model has made it and before it runs;
- its output: a `response_item` of `function_call_output` or `custom_tool_call_output` with the call's `call_id`;
- a turn's directory: the `cwd` of a line whose own `type` is `turn_context`, which Codex writes once in a turn,
  after the turn's beginning (CC-174). A call's `workdir` is taken under it, and a patch's files under that.

Every other line is the program's own, the megabyte ones among them (`compacted`, `world_state`), and is passed
over unparsed: a line is parsed only where it holds one of those eight words as a `"type"` (SPOKEN), and then
only its own `type` and its payload's say what it is. Words of the session's own that spell such a line stand in
a JSON text, their quotes escaped, and are no such line.

**The reading** (`Turn`, `judge`) is one of three, as the Pi reader's is (`readers.pinative.Reading`). What it
rests on: a call is open only in the newest turn, since a turn that ended, or was interrupted, and a turn that
began after it leave nothing of the earlier one open, whatever the record goes on holding.

- **Pending**: a `request_user_input` call of the newest turn with no output. The tool stops its session in a
  dialog until the user answers or interrupts, and writes its output then; where the session's mode does not
  have the tool, the output follows the call at once. Its questions are the call's own (`CodexAsked`).
- **Pending** too, where no call of the newest turn is open and that turn completed, `task_complete`, with a last
  message of the agent's (`last_agent_message`) that tells the user the words to send (`suggested`; CC-234, John's
  J265): those replies (`suggested.Suggested`), named by the turn's own `turn_id`.
- **None**: no such call. The calls of the newest turn that have no output are carried all the same
  (`Reading.waiting`): a command that runs is one, and so is a call that Codex asks an approval for, which the
  record does not tell apart. Nothing of John's is typed into a session that shows any
  (`executors.conductor._mid_call`), since a dialog takes a typed character for its answer.
- **Unknown**: the lines read do not show where the newest turn began (TURN_UNREAD), or a line of the
  conversation among them could not be read, or was a call under the id of a call that waits, so that two calls
  would count as one (LINE_UNREAD), until a turn begins after it.

**How far it is read.** Never a fixed tail: a turn of a real record was 7.9 MB long, and a call may stand at its
beginning. The first read of a record looks back from its end for the line at which the newest turn began, in
spans that grow to FIRST_MOST, and reads from there; a record that holds no such line within FIRST_MOST of its
end reads `unknown`, never `none`, and is read on from its end, so that the next turn's beginning is seen. After
the first read only what is new is read (`CodexRecords.read`), the open calls kept between reads by the file's
identity and the place read to; another file, a shorter one, and more new bytes than FIRST_MOST are read as a
first.

**Which file is the record** (`CodexRecords.find`). The session's own Codex holds its rollout open for as long as
it runs, so the record is the file that the process named PROGRAM under the session's pane holds open
(`readers.piheld.look`, by tmux, `ps` and `lsof`: no key, no pane's text, no argument list), whatever the
catalog names. Of several rollouts held open, the one that the catalog's `codex_session_id` names. Where the look
gives no rollout, the name settles it only to exactly one file: the one file of the Codex homes (`roots_of`)
whose name ends with the catalog's id. No file of that name is `unknown`, `no-file`; several are `unknown`,
`held-several`; and a file that is taken must be a regular file of this user's, no symbolic link, whose first
line is a `session_meta` (`held-link`, `held-not-regular`, `held-not-owned`, `held-no-header`,
`held-unreadable`). There is never a guess. Health says each `held-` cause as `record_elsewhere`, and `no-file`
as `no_record` once a listing has shown the session at work (`readers.pinative.PiNative.unread_sessions`): a
Codex that has not had its first turn has no rollout yet.

A session of another host is not read: this reader has no command there (C8.27).
"""
import asyncio
import json
import os
import re
import stat
import threading
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.logrule import log_event
from agent_inbox.readers import piheld
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.claudenative import _UUID, Question
from agent_inbox.readers.pinative import HELD, NONE, Reading, _entry_of, _text, opened, unknown
from agent_inbox.readers.scanstate import HERA

if TYPE_CHECKING:
    from agent_inbox.config import Config
    from agent_inbox.context import Context
    from agent_inbox.readers.pinative import PiNative

TOOL = "codex"  # the catalog's word for a Codex session
PROGRAM = "codex"  # and the name of Codex's own process
ASK_TOOL = "request_user_input"
ASK_CALL = "codex-ask:"  # the head of the id that the question's item goes by, before the call's own
EXEC_TOOL = "exec_command"  # the tool that runs a command, and applies a patch: the one whose call Codex asks about
APPROVAL_CALL = "codex-approval:"  # the head of the id that an approval's item goes by (`readers.codexscreen`)
CODEX_ROOTS = (Path.home() / ".codex", Path.home() / ".config" / "codex")  # the Codex homes of this host
SESSIONS = "sessions"  # the directory of a Codex home that holds its rollouts, by year, month and day
# How far back from a record's end its first read looks for the beginning of the newest turn. Four times the
# longest turn of the one real record measured on 2026-12-06 (7,895,181 bytes, of 2,406 turns; one more was over
# 4 MiB and 68 over 1 MiB), so none of them is past it.
FIRST_MOST = 32 * 1024 * 1024
FIRST_SPAN = 256 * 1024  # the first span of that look, each next one four times as long
LINE_MOST = 4 * 1024 * 1024  # a line longer than this is not parsed: what it holds is not known
HEADER_MOST = 1024 * 1024  # the most of a file's first line that is read
DAYS_MOST = 4096  # the day's directories, of every home together, in which a name is looked for
TURN_UNREAD, LINE_UNREAD = "turn-unread", "line-unread"
NO_FILE = "no-file"  # no record anywhere: Health's `no_record` (`readers.pinative.unread_cause`)
# A call's type, and where its input stands
_CALLS = {"function_call": "arguments", "custom_tool_call": "input", "local_shell_call": "action"}
_OUTPUTS = ("function_call_output", "custom_tool_call_output")
_BOUNDS = ("task_started", "task_complete", "turn_aborted")
SPOKEN = re.compile(rb'"type"\s*:\s*"(?:' + "|".join((*_CALLS, *_OUTPUTS, *_BOUNDS)).encode() + rb')"')
# What the head of a line of the program's own says it is: such a line, too long to parse, is none of the eight
_OWN = re.compile(rb'"type"\s*:\s*"(?:compacted|world_state|session_meta|turn_context|token_usage_record|'
                  rb'retained_context)"')
_OWN_HEAD = 256
_CONTEXT = re.compile(rb'"type"\s*:\s*"turn_context"')  # the line that names a turn's directory
# A message of the user's as Codex writes one typed at its composer: besides its `response_item`, an `event_msg`
# `item_completed` whose item is a `UserMessage` (the captures of 0.172.0; 0.179.0 alike), which holds his words
# and no context of the program's (`executors.suggestedsend`; CC-234)
SAID = re.compile(rb'"type"\s*:\s*"UserMessage"')
_ID = re.compile(_UUID)  # a Codex thread's id: nothing else is made part of a name that is looked for
ROLLOUT = re.compile(r"rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(" + _UUID + r")\.jsonl")


@dataclass(frozen=True)
class CodexAsked:
    """One open `request_user_input` call: its id under ASK_CALL, the time of its line where that can be read,
    its questions as the call wrote them (`readers.claudenative.Question`, none of which takes several
    options), and each question's own `id`, by which the call's output names its answer. No questions and no
    ids where the call's arguments are out of their form, which still says that a question is open."""
    call_id: str
    asked_at: float | None
    questions: tuple[Question, ...]
    ids: tuple[str, ...]


@dataclass(frozen=True)
class CodexApproval:
    """One call that Codex asks an approval for, in its dialog (`readers.codexscreen`; C8.28): its id under
    APPROVAL_CALL; the time of its line; the dialog's `kind`, `command` or `edits`; the call's own command,
    `cmd`, as the record holds it, which for `edits` applies a patch; that patch's files, as its own lines name
    them; the reason that the call gave, None for none; and the environment's word, which is the screen's
    alone, None where the dialog names none. And where it acts (CC-174): for a command the `directory` that it
    runs in, by the record alone, since its dialog draws none, None where the record names none; for a patch
    its `destinations`, each file's whole path as the dialog draws it, in the files' order
    (`executors.codexbox.destination`)."""
    call_id: str
    asked_at: float | None
    kind: str
    cmd: str
    files: tuple[str, ...]
    reason: str | None
    environment: str | None
    directory: str | None = None
    destinations: tuple[str, ...] = ()


def roots_of(cfg: "Config") -> tuple[Path, ...]:
    """Where the gateway of `cfg` looks for a rollout by its name: the Codex homes of this host in production
    (CODEX_ROOTS); in development one directory of the development fleet's under the state directory, so that
    no gateway but production's reads a real session's record."""
    return CODEX_ROOTS if cfg.env == "prod" else (cfg.state_dir / "fleet" / "codex",)


# The reading of a record's lines.

def _questions(arguments: object) -> tuple[tuple[Question, ...], tuple[str, ...]]:
    """The questions of a `request_user_input` call and their ids, from its `arguments`, a JSON text; none of
    either where anything of them is out of its form."""
    try:
        given = json.loads(arguments).get("questions") if isinstance(arguments, str) else None
    except (ValueError, AttributeError, RecursionError):
        given = None
    if not isinstance(given, list) or not given:
        return (), ()
    questions, ids = [], []
    for one in given:
        options = one.get("options") if isinstance(one, dict) else None
        if not isinstance(options, list) or _text(one.get("id")) is None or _text(one.get("question")) is None:
            return (), ()
        titled = []
        for option in options:
            if not isinstance(option, dict) or _text(option.get("label")) is None:
                return (), ()
            titled.append((option["label"], _text(option.get("description"))))
        questions.append(Question(one["question"], _text(one.get("header")), tuple(titled), False))
        ids.append(one["id"])
    return tuple(questions), tuple(ids)


@dataclass
class Turn:
    """What a record's lines, told in their order (`tell`), say of its newest turn: whether they show where it
    began, or that one ended (`began`); its calls with no output yet, by id, each its tool's name, its input
    and the time of its line (`calls`); and whether a line of the conversation among them could not be read
    since (`unread`); and the turn's directory, where a line of it names one (`where`)."""
    began: bool = False
    unread: bool = False
    where: str | None = None
    calls: dict[str, tuple[object, object, float | None]] = field(default_factory=dict)
    # the newest turn's end, where it completed: its `turn_id`, its last message of the agent's and its line's time
    ended: tuple[object, object, float | None] | None = None

    def tell(self, line: bytes) -> None:
        """Take one line of the record. A line that holds none of SPOKEN's words is passed over unparsed."""
        if _CONTEXT.search(line) is not None:
            entry = _entry_of(line, LINE_MOST)
            if entry is None or entry.get("type") == "turn_context":
                payload = None if entry is None else entry.get("payload")
                cwd = payload.get("cwd") if isinstance(payload, dict) else None
                # A line of it that cannot be read names no directory, and says no more than that
                self.where = cwd if isinstance(cwd, str) and cwd.startswith("/") else None
        if SPOKEN.search(line) is None:
            return
        entry = _entry_of(line, LINE_MOST)
        if entry is None:
            if len(line) > LINE_MOST and _OWN.search(line[:_OWN_HEAD]) is not None:
                return  # a long line of the program's own, which holds copies of calls and is none
            self.unread = True
            return
        kind, payload = entry.get("type"), entry.get("payload")
        inner = payload.get("type") if isinstance(payload, dict) else None
        if kind == "event_msg" and inner in _BOUNDS:
            self.began, self.unread, self.calls, self.where = True, False, {}, None
            at = entry.get("timestamp")
            self.ended = (payload.get("turn_id"), payload.get("last_agent_message"),
                          zoned_seconds(at) if isinstance(at, str) else None) if inner == "task_complete" else None
        elif kind == "response_item" and isinstance(payload, dict) and isinstance(payload.get("call_id"), str) \
                and payload["call_id"]:
            if inner in _CALLS and payload["call_id"] in self.calls:
                self.unread = True  # two calls under one id: which of them waits is not known
            elif inner in _CALLS:
                at = entry.get("timestamp")
                self.calls[payload["call_id"]] = (payload.get("name"), payload.get(_CALLS[inner]),
                                                  zoned_seconds(at) if isinstance(at, str) else None)
            elif inner in _OUTPUTS:
                self.calls.pop(payload["call_id"], None)

    def reading(self) -> Reading:
        """The reading of the lines told so far (the module's docstring)."""
        if not self.began:
            return unknown(TURN_UNREAD)
        if self.unread:
            return unknown(LINE_UNREAD)
        for call_id, (name, arguments, at) in self.calls.items():
            if name == ASK_TOOL:
                return Reading("pending", CodexAsked(ASK_CALL + call_id, at, *_questions(arguments)))
        if not self.calls:
            replies = None if self.ended is None else suggested.suggestion(
                self.ended[0], self.ended[2], self.ended[1], TOOL)
            return NONE if replies is None else Reading("pending", replies)
        times = [at for _, _, at in self.calls.values() if at is not None]
        return Reading("none", waiting=tuple((call_id, name, _input(arguments))
                                             for call_id, (name, arguments, _) in self.calls.items()),
                       waiting_at=min(times) if times else None, where=self.where)


def _input(arguments: object) -> object:
    """A call's input as it is carried: a function call's arguments as the object that their JSON text is,
    where it is one, and anything else as it stands."""
    if isinstance(arguments, str):
        try:
            parsed = json.loads(arguments)
        except (ValueError, RecursionError):
            return arguments
        return parsed if isinstance(parsed, dict) else arguments
    return arguments


def judge(lines: Sequence[bytes], *, whole: bool) -> Reading:
    """The reading of `lines`, a record's lines in their order from some place to its end; `whole` says that
    they begin where the record does, which hides nothing."""
    turn = Turn(began=whole)
    for line in lines:
        turn.tell(line)
    return turn.reading()


def mid_call(reading: Reading) -> bool:
    """Whether `reading`, a Codex session's record read afresh, shows the session in the middle of a call: a call
    of its newest turn has no output, a question of its own among them; or its record was read and does not
    show what its newest turn holds (TURN_UNREAD, LINE_UNREAD), behind which a call may wait. A dialog of
    Codex's takes a typed character for its answer, so nothing of John's is typed into such a session
    (`executors.conductor`). A session with no record yet, and one whose record cannot be found or taken, show
    no call: a session that has said nothing takes its first message. A turn that completed with a message that
    suggests replies is pending with no call (`suggested`; CC-234): the session is at its prompt, and takes one."""
    pending = reading.state == "pending" and not isinstance(reading.asked, suggested.Suggested)
    return bool(reading.waiting) or pending \
        or (reading.state == "unknown" and reading.cause in (TURN_UNREAD, LINE_UNREAD))


def result_of(lines: Sequence[bytes], call_id: str) -> str | None:
    """The output of the call `call_id`, by the record's own id of it, as the newest of `lines` that is one
    says it: its text, and the empty text for an output that is none; None where no line is that call's
    output."""
    for line in reversed(lines):
        if SPOKEN.search(line) is None:
            continue
        entry = _entry_of(line, LINE_MOST)
        payload = entry.get("payload") if entry is not None else None
        if entry is not None and entry.get("type") == "response_item" and isinstance(payload, dict) \
                and payload.get("type") in _OUTPUTS and payload.get("call_id") == call_id:
            return payload["output"] if isinstance(payload.get("output"), str) else ""
    return None


def answers_of(output: str | None) -> dict[str, tuple[str, ...]] | None:
    """What the output of a `request_user_input` call says was answered, by question id: `{"answers": {<id>:
    {"answers": [<label>, ...]}}}` as the dialog's own result has it; None for any other output, as the one of
    a question that was interrupted."""
    try:
        answers = json.loads(output).get("answers") if isinstance(output, str) else None
    except (ValueError, AttributeError, RecursionError):
        return None
    if not isinstance(answers, dict):
        return None
    said = {}
    for key, one in answers.items():
        given = one.get("answers") if isinstance(one, dict) else None
        if not isinstance(given, list) or not all(isinstance(label, str) for label in given):
            return None
        said[key] = tuple(given)
    return said


# The file.

def _began(line: bytes) -> bool:
    entry = _entry_of(line, LINE_MOST)
    payload = entry.get("payload") if entry is not None else None
    return (entry is not None and entry.get("type") == "event_msg" and isinstance(payload, dict)
            and payload.get("type") == "task_started")


def _start(file, size: int) -> int | None:
    """Where the newest turn of the record begins: the place of the newest whole line that is a `task_started`
    event, looked for back from the record's end `size` in spans that grow to FIRST_MOST. 0 for a record no
    longer than FIRST_MOST that holds none: all of it is read. None where FIRST_MOST of its end hold none."""
    low, span = max(0, size - FIRST_MOST), FIRST_SPAN
    while True:
        begin = max(low, size - span)
        file.seek(begin)
        data = file.read(size - begin)
        at = len(data)
        while True:
            at = data.rfind(b"task_started", 0, at)
            if at < 0:
                break
            head = data.rfind(b"\n", 0, at) + 1
            tail = data.find(b"\n", at)
            if tail >= 0 and _began(data[head:tail]):  # a line that this span cuts is no JSON: a longer one has it
                return begin + head
        if begin == 0:
            return 0
        if begin == low:
            return None
        span *= 4


def _from(file, place: int, size: int) -> tuple[list[bytes], int]:
    """The whole lines of the record between `place` and its end `size`, and the place after the last of them:
    a last line that no line feed ends is still being written, and is left for the next read."""
    file.seek(place)
    data = file.read(size - place)
    end = data.rfind(b"\n") + 1
    return [line for line in data[:end].split(b"\n") if line.strip()], place + end


def read_record(path: Path, listed: os.stat_result) -> tuple[Reading, list[bytes]]:
    """The reading of the record at `path`, which `listed` is the status of, read now from where its newest
    turn began (`_start`), and the lines that it was judged by which may be a call's or its output's, in which
    the output of a call is looked for (`result_of`), or a message of the user's (SAID); no lines where nothing
    was read. For the executors that answer the session, which read afresh and keep nothing."""
    found = opened(path, listed)
    if isinstance(found, Reading):
        return found, []
    file = found[0]
    try:
        with file:
            size = os.fstat(file.fileno()).st_size
            start = _start(file, size)
            if start is None:
                return unknown(TURN_UNREAD), []
            lines, _ = _from(file, start, size)
    except OSError:
        return unknown("file-unreadable"), []
    return judge(lines, whole=start == 0), [line for line in lines if SPOKEN.search(line) or SAID.search(line)]


def _headed(path: Path, listed: os.stat_result) -> str | None:
    """Why the file at `path` is no rollout that is read, as the end of a `held-` cause; None where it is one:
    a regular file of this user's, no symbolic link, whose first line is a `session_meta`."""
    if stat.S_ISLNK(listed.st_mode):
        return "link"
    if not stat.S_ISREG(listed.st_mode):
        return "not-regular"
    if listed.st_uid != os.getuid():
        return "not-owned"
    found = opened(path, listed)
    if isinstance(found, Reading):
        return "unreadable"
    file = found[0]
    try:
        with file:
            first = file.readline(HEADER_MOST)
    except OSError:
        return "unreadable"
    entry = _entry_of(first, HEADER_MOST) if first.endswith(b"\n") else None
    return None if entry is not None and entry.get("type") == "session_meta" else "no-header"


def named(roots: Sequence[Path], codex_id: str) -> list[Path]:
    """The rollouts of the thread `codex_id` under the Codex homes `roots`, by their names alone: each file of a
    day's directory, `<home>/sessions/<year>/<month>/<day>`, whose name is a rollout's and ends with that id.
    No symbolic link is followed on the way, and no more than DAYS_MOST day's directories are looked at."""
    found, days = [], 0

    def under(directory: Path) -> list[os.DirEntry]:
        try:
            with os.scandir(directory) as entries:
                return sorted((one for one in entries if one.is_dir(follow_symlinks=False)),
                              key=lambda one: one.name, reverse=True)
        except OSError:
            return []
    for root in roots:
        for year in under(root / SESSIONS):
            for month in under(Path(year.path)):
                for day in under(Path(month.path)):
                    days += 1
                    if days > DAYS_MOST:
                        return found
                    try:
                        with os.scandir(day.path) as entries:
                            found += [Path(one.path) for one in entries
                                      if one.name.endswith(f"-{codex_id}.jsonl") and ROLLOUT.fullmatch(one.name)]
                    except OSError:
                        continue
    return found


def _lstat(name: str | Path) -> os.stat_result | None:
    try:
        return os.lstat(name)
    except OSError:
        return None


class CodexRecords:
    """Where each Codex session of this host keeps its record, and what it says (the module's docstring):
    `look` looks at the sessions' own processes, `find` chooses the file, `read` reads it on from where it was
    last read, and `record_now` reads it afresh for the gateway's own answer. One of these is the reader's
    (`readers.pinative.PiNative`), which gives it its round (`round`)."""

    def __init__(self, roots: Sequence[Path] = CODEX_ROOTS) -> None:
        self._roots = tuple(roots)
        # By session id: its Codex process's pid and the `.jsonl` names that it holds open, by the last look
        self._looked: dict[str, tuple[str, tuple[str, ...]]] = {}
        # By session id: the identity of the file last read, the place read to, and its newest turn
        self._kept: dict[str, tuple[tuple[int, int], int, Turn]] = {}
        # By session id: the identity of the file whose first line was last seen to be a rollout's
        self._header: dict[str, tuple[int, int]] = {}
        self._said: dict[str, str] = {}  # by session id: the code of what `find` last chose, for the log
        self._failed: str | None = None  # which command of the last look that ran one failed
        self._reading = threading.Lock()  # one read of a record at a time: a round's, or a timer's
        # By session id: the calls of EXEC_TOOL that its record last showed with no output, and the timer after
        # which they are read again (`readers.codexscreen`)
        self._asking: dict[str, tuple[str, ...]] = {}
        self._soon: dict[str, asyncio.Task] = {}

    async def look(self, ctx: "Context", sessions: Sequence[Session]) -> None:
        """Look at `sessions`, Codex sessions of this host (`readers.piheld.look`, for the process named
        PROGRAM), and keep what the look says of each of them: nothing, for a session that it gave no reading
        of. The log has a line when a command of the look's begins to fail, and one when they run again."""
        looked = await piheld.look(ctx, sessions, PROGRAM)
        found, failed = ({}, self._failed) if looked is None else looked
        if failed != self._failed:
            log_event("codexnative.look_back") if failed is None else log_event("codexnative.look_failed", code=failed)
            self._failed = failed
        for session in sessions:
            if session.id in found:
                self._looked[session.id] = found[session.id]
            else:
                self._looked.pop(session.id, None)

    def find(self, session: Session) -> tuple[Path, os.stat_result] | Reading:
        """The file of the session's record with its status as listed, or the `unknown` reading that says why
        there is none: the choice of the module's docstring, by the last look."""
        codex_id = session.codex_session_id
        codex_id = codex_id if isinstance(codex_id, str) and _ID.fullmatch(codex_id) else None
        held = [name for name in self._looked.get(session.id, ("", ()))[1]
                if ROLLOUT.fullmatch(name.rsplit("/", 1)[-1]) and _lstat(name) is not None]
        if len(held) > 1:
            mine = [name for name in held if codex_id is not None and name.endswith(f"-{codex_id}.jsonl")]
            if len(mine) != 1:
                return self._say(session.id, unknown(HELD + "several"))
            held = mine
        if not held:
            if codex_id is None:
                return self._say(session.id, unknown(NO_FILE))
            held = [str(path) for path in named(self._roots, codex_id)]
            if len(held) != 1:
                return self._say(session.id, unknown(HELD + "several" if held else NO_FILE))
        path, listed = Path(held[0]), _lstat(held[0])
        if listed is None:
            return self._say(session.id, unknown(HELD + "unreadable"))
        identity = (listed.st_dev, listed.st_ino)
        if self._header.get(session.id) != identity:
            why = _headed(path, listed)
            if why is not None:
                self._header.pop(session.id, None)
                return self._say(session.id, unknown(HELD + why))
            self._header[session.id] = identity
        return self._say(session.id, (path, listed))

    def _say(self, session_id: str, found):
        """`found`, with one line of the log where what is chosen for the session is of another kind than
        before: its cause, or `read`; never a path."""
        code = found.cause if isinstance(found, Reading) else "read"
        if self._said.get(session_id) != code:
            self._said[session_id] = code
            log_event("codexnative.record", session=session_id, code=code)
        return found

    def source(self, session_id: str, found: tuple[Path, os.stat_result]) -> tuple:
        """Which process and which file the choice `found` of `find` was: the pid of the session's Codex by the
        last look, None where the look gave none, and the file's name."""
        return self._looked.get(session_id, (None, ()))[0], str(found[0])

    def read(self, session: Session) -> Reading:
        """The reading of the session's record now, read on from where the last read of the same file ended
        (the module's "How far it is read")."""
        with self._reading:
            return self._read(session)

    def _read(self, session: Session) -> Reading:
        found = self.find(session)
        if isinstance(found, Reading):
            self._kept.pop(session.id, None)
            return found
        path, listed = found
        opening = opened(path, listed)
        if isinstance(opening, Reading):
            self._kept.pop(session.id, None)
            return opening
        file = opening[0]
        try:
            with file:
                size = os.fstat(file.fileno()).st_size
                identity = (listed.st_dev, listed.st_ino)
                kept = self._kept.get(session.id)
                if kept is None or kept[0] != identity or not 0 <= size - kept[1] <= FIRST_MOST:
                    start = _start(file, size)
                    turn = Turn(began=start == 0)
                    if start is None:  # read on from the end, so that the next turn's beginning is seen
                        start = _from(file, max(0, size - FIRST_SPAN), size)[1]
                else:
                    _, start, turn = kept
                lines, place = _from(file, start, size)
                for line in lines:
                    turn.tell(line)
                self._kept[session.id] = (identity, place, turn)
        except OSError:
            self._kept.pop(session.id, None)
            return unknown("file-unreadable")
        return turn.reading()

    async def round(self, reader: "PiNative", sessions: Sequence[Session]) -> None:
        """The reader's round for the Codex sessions among `sessions`, those of this host: one look for them
        all, then each one's record read in a thread, and its reading kept as the reader keeps a Pi session's,
        with the clock's time at which its read began. A reading that shows a command's call waiting is given
        to the screen's part (`readers.codexscreen.screened`), which may look at the session's pane."""
        from agent_inbox.readers import codexscreen  # which imports this module
        mine = [session for session in sessions if session.tool == TOOL and session.host == HERA]
        if not mine:
            return
        await self.look(reader._ctx, mine)
        for session in mine:
            at = reader._ctx.clock.now()
            try:
                reading = await asyncio.to_thread(self.read, session)
            except Exception as error:  # one session that cannot be read is not the others'
                log_event("codexnative.read_failed", session=session.id, error=type(error).__name__.lower())
                reading = unknown("read-failed")
            reader._readings[session.id], reader._at[session.id] = await codexscreen.screened(
                self, reader, session, reading), at

    async def record_now(self, ctx: "Context", session: Session,
                         seen: dict | None = None) -> tuple[Reading, list[bytes]]:
        """The session's record read now, for the gateway's own answer (`executors.native.read_now`): after a
        look of its own, the file that `find` chooses, read afresh (`read_record`). `seen` is the memory of one
        answer, by session id, of which process and which file its first read was of (`source`): a later read
        of the same answer that is of another, the session's Codex restarted or its record another file, is
        `unknown`, `record-moved`, with no lines, and no key follows it."""
        await self.look(ctx, [session])
        found = await asyncio.to_thread(self.find, session)
        if isinstance(found, Reading):
            return found, []
        source = self.source(session.id, found)
        if seen is not None and seen.setdefault(session.id, source) != source:
            return unknown("record-moved"), []
        return await asyncio.to_thread(read_record, *found)

    def forget(self, listed: set[str]) -> None:
        """Drop what is kept of every session that is none of `listed`."""
        for kept in (self._looked, self._kept, self._header, self._said, self._asking, self._soon):
            for gone in kept.keys() - listed:
                del kept[gone]

    def stop(self) -> None:
        """End every timer of the screen's part, at the reader's own end."""
        for timer in self._soon.values():
            timer.cancel()
        self._soon.clear()
