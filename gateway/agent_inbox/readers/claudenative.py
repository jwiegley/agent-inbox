"""Claude Code's own record of a question that is open (the contracts' C8.14): the `AskUserQuestion` call of a
Claude session that no result answers yet, read from the session's transcript and never from its screen.

The transcript is the file that agent-deck's listing names as the session's `transcript_path`, a `.jsonl` whose name
is the Claude session's id. Its lines are JSON objects. Only a line whose `type` is `assistant` or `user`, and whose
`isSidechain` is not true, is a line of the session's own conversation; every other line is the program's own
(`last-prompt`, `custom-title`, `mode`, `permission-mode`, `system`, `api-request-blob` and the rest), added again at
every turn, and an `api-request-*` line carries COPIES of calls and of results, which are never taken for the real
ones: only a line's own `type` says what it is.

An `assistant` line holds one content block of a model's message, and the lines of one message share its
`message.id`: a turn. A question is a block `{"type": "tool_use", "id", "name": "AskUserQuestion", "input":
{"questions": [...]}}`. It is answered, or dismissed, when a later `user` line holds a `tool_result` block whose
`tool_use_id` is the call's id. Results of the turn's other calls are appended while the question is still open,
and other lines stand between a call and its result, so ids are matched and "the newest message" is never the test.

`judge` reads the lines of a transcript's tail and gives one of three readings, as the Pi reader's does
(`readers.pinative.Reading`): `pending`, with the call; `none`; `unknown`, the read proved nothing, on which nothing
is opened and nothing is closed. What it rests on: the model writes no further message until every call of its last
one has its result, so a call can be open only in the session's newest turn; and the lines of one turn stand
together, no other turn's line among them. What it holds to:

- **Pending** is claimed only for a call whose line the tail holds, of the newest turn, that no result in the tail
  names, where every line after it was read.
- **None** is claimed only where the tail shows the whole of the newest turn, or that it asked for no tool. It
  shows the whole of a turn that begins in it: one whose first line there stands after a line of another turn's.
  A message that the model ended by itself (`stop_reason` `end_turn`) called no tool. And a whole file hides
  nothing.
- **Unknown** is everything else: a tail that does not show where the newest turn began (the call's line may
  stand just before it, its siblings' results being all that the tail holds), and a line of the conversation that
  could not be read, until a turn begins after a later line of another turn's, or a message ends by itself: it may
  have been the call's result, or a call of the turn that follows it.

A prompt of John's proves nothing either way and is not read: it does not end a question, which a result or the
model's next message ends, and it does not show where a turn begins.

**Which lines are read.** A line of the conversation holds `"type": "assistant"` or `"type": "user"` as text,
whatever the space about the colon, and a line that says the session went on in another file holds
`"continuedInSessionId"`. A line with none of the three (SPOKEN) can be neither, whatever else it is, and is passed
over unparsed: the program's own lines are most of a transcript's bytes, and the largest. A line with one of them is
parsed, and only its own `type` says what it is.

`read_local` reads a session of this host from the file system, with the care that the Pi reader takes: the path
must be one of Claude's own tree (`path_ok`), the file a regular file of this user's and no symbolic link, opened
without following a link and without blocking, and the opened file the one that was listed. A path that names
another session's file than the one the listing says the session now has, after `/clear`, `/branch` or a forked
resume, is stale and is never read (`stale`).

**A session listed with no path, or a stale one, is found by its name** (`find_transcript`). agent-deck lists some
sessions with their Claude session's id and no `transcript_path`, and their files are there all the same:
`<Claude session id>.jsonl`, directly inside a directory of `projects/` under a root, or under one of a root's own
directories, a profile's (`<root>/projects/*/` and `<root>/*/projects/*/`). The file is taken where exactly one file
has that name there; none, and more than one distinct file, prove nothing. No symbolic link is followed on the
way, a root that is one among them, and no more than PROFILES_MOST entries of a root and PROJECTS_MOST project
directories in all are looked at. A session on another host is read by the Pi reader's one command a
host (`readers.pinative`), which takes a path for each Claude session; `remote_path_ok` says which paths may be
given to it, and its script refuses every other whatever it is given.
"""
import dataclasses
import hashlib
import json
import os
import re
import stat
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.readers.pinative import NONE, Reading, _entry_of, _text, opened, tail_lines, unknown

if TYPE_CHECKING:
    from agent_inbox.config import Config

ASK_TOOL = "AskUserQuestion"
# The most of a transcript's end that is looked through, here and on a remote: lines of 950 kB are ordinary, so
# this holds four of the largest seen.
TAIL_BYTES = 4 * 1024 * 1024
LINE_MOST = TAIL_BYTES  # a line longer than this is not parsed: what it holds is not known
# Of the lines of the conversation in a remote transcript's tail, the most that its host sends: the last of them.
REMOTE_SENT_BYTES = 1024 * 1024
# What one Claude session may add to a remote command's output at the most: those lines as JSON strings, each byte
# at most two (a quote or a backslash escaped) and each line three more. The command's sessions are chosen so that
# their sum stays under its bound (`readers.pinative.REMOTE_OUTPUT_MOST`).
REMOTE_SESSION_BYTES = 2 * REMOTE_SENT_BYTES + 64 * 1024
# What a line of the conversation, or one that says the session left the file, holds as text (the module's "Which
# lines are read"). The remote script's `grep` says the same in its own dialect (`readers.pinative.REMOTE_SCRIPT`).
SPOKEN = r'"type"\s*:\s*"(?:assistant|user)"|"continuedInSessionId"'
_SPOKEN = {bytes: re.compile(SPOKEN.encode()), str: re.compile(SPOKEN)}
PATH_MOST = 1024  # the longest path that is read, or given to a remote shell
PROFILES_MOST = 256  # the entries of a root that are looked at for a profile's directory
PROJECTS_MOST = 4096  # the project directories, of every root and profile together, in which a name is looked for
# Claude's own two trees under a home, in which alone a transcript is read (the reconnaissance's S).
CLAUDE_ROOTS = (Path.home() / ".config" / "claude", Path.home() / ".claude")
_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_NAME = re.compile(_UUID + r"\.jsonl")
_ID = re.compile(_UUID)  # a Claude session's id: nothing else is made part of a path, or given to a remote shell
# A path that may be given to a remote shell: absolute; each part of letters, digits and `. _ @ + -` alone, so that
# it holds no space, no quote, no `$`, no backquote, no glob's character, no `;`, `|`, `&`, `<` or `>`, no
# backslash, no colon (the command's own separator) and nothing beyond ASCII; a part `.config/claude` or `.claude`
# in it; and its name a Claude session's id and `.jsonl`. No part is `.` or `..` (checked beside it).
_REMOTE_PATH = re.compile(r"/(?:[A-Za-z0-9._@+-]+/)*?(?:\.config/claude|\.claude)/(?:[A-Za-z0-9._@+-]+/)*" + _UUID
                          + r"\.jsonl")


@dataclass(frozen=True)
class Question:
    """One question of a call, its words as the session wrote them, not yet sanitized: its text, its `header`, its
    options in order, each its label and its description or None, and whether it takes several (`multiSelect`).
    Its options' previews are kept beside them (`previews`). An option with no label is not kept, only that
    there is one (`unlisted`): its dialog is not the list that the item's options are (C8.16)."""
    question: str
    header: str | None
    options: tuple[tuple[str, str | None], ...]
    multiple: bool
    # Each option's `preview`, in the options' order, None for one with none; () where no option has one. A
    # question with previews has another dialog, which draws the pointed option's beside the list (C8.16).
    previews: tuple[str | None, ...] = ()
    unlisted: bool = False  # whether its input holds an option that is not listed here, one in no form of its own


JOIN = ", "  # between the labels of the options chosen, in the answer of a question that takes several
QUOTE = '"'  # about a label there that holds a comma or a double quote, each of its own behind a backslash


def joinable(label: str) -> bool:
    """Whether it is known how the answer of a question that takes several options writes `label` (`joined`):
    not a label that holds a backslash, a line's end or another character below a space, or white space at an
    end. A label that holds a comma or a double quote was captured written as its JSON string; what Claude Code
    makes of those others was never captured (2026-12-09), and a question with one stays the terminal's."""
    return label == label.strip() and not any(one == "\\" or one < " " for one in label)


def joined(labels) -> str:
    """The answer that a question which takes several options is given by the options of `labels`, in their
    order, as the dialog's review shows it and as the call's result holds it (three captures of Claude Code
    2.1.336): the labels joined by JOIN; a label that holds a comma or a double quote between double quotes,
    each double quote of its own behind a backslash, which is the label's JSON string (seen: `Beta ledger, "Gamma
    index, of the fixture"` and `"Alpha \\"quoted\\" notes", "Beta, with a comma and \\"quotes\\""`); any other
    bare. Of labels that are `joinable`."""
    return JOIN.join(QUOTE + label.replace(QUOTE, "\\" + QUOTE) + QUOTE if "," in label or QUOTE in label else label
                     for label in labels)


SCREEN_MARK = "#"  # between a script's call id and the number of its dialog, in the id of a call read from a screen
REPL_TOOL = "REPL"  # the tool by which a Code Mode session runs a script
REPL_ASK = "tools.AskUserQuestion("  # what a script that asks holds
CODE_MOST = 64 * 1024  # the most characters of a script that is kept: a longer one is no dispatch that is read
# The head of the id of a call read from a screen under a scanner's card of a menu, where the transcript holds no
# line of the call yet (CC-178): after it the card's row in the router's store, SCREEN_MARK, and a digest of the
# dialog's words (`menu_call`). No call of Claude's has an id that begins so.
MENU_CALL = "menu-"
_MENU_CARD = re.compile(re.escape(MENU_CALL) + r"([0-9a-f]{1,64})" + re.escape(SCREEN_MARK) + r"[0-9a-f]{12}")


@dataclass(frozen=True)
class Dispatch:
    """A Code Mode session's script that asks (C8.20): the `REPL` call whose code calls `tools.AskUserQuestion`,
    dispatched to run beside the conversation, in a turn that has not ended. The transcript holds no
    `AskUserQuestion` line for its dialog until the dialog is answered. `call_id` is the `REPL` call's id,
    `asked_at` the time of its line, `code` the script, and `answered` the answers that the transcript has gained
    since, a virtual `AskUserQuestion` result each: the dialog that may be open now is the one after them."""
    call_id: str
    asked_at: float | None
    code: str
    answered: int


@dataclass(frozen=True)
class Asked:
    """One open `AskUserQuestion` call: its id, the time of its line where that can be read, and its questions,
    one to four as the tool takes them; none where its input is out of its form, which still says that a question
    is open."""
    call_id: str
    asked_at: float | None
    questions: tuple[Question, ...]
    # Whether the question was read from the terminal's screen, a Code Mode session's (C8.20): its words are then
    # what the dialog drew, and its `call_id` the script's call with the dialog's number in it, `<id>#<n>`.
    screen: bool = False


def menu_call(card: str | None, question: Question) -> str:
    """The id that `question`, a dialog's question as a screen drew it (`executors.claudebox.asked_on`), goes by
    where it was read under the scanner's card whose row in the router's store is `card` (CC-178): the card,
    and a digest of the dialog's words. It is the same for the same card and the same words, whichever gateway
    reads them and however often, and another for another card, or for a dialog that differs in a word of its
    question, its header, a label or a description."""
    words = json.dumps([question.question, question.header, question.options], ensure_ascii=True)
    return f"{MENU_CALL}{card}{SCREEN_MARK}{hashlib.sha256(words.encode()).hexdigest()[:12]}"


def menu_card(call_id: object) -> str | None:
    """The card under which the call `call_id` was read from a screen (`menu_call`); None for any other call's id."""
    found = _MENU_CARD.fullmatch(call_id) if isinstance(call_id, str) else None
    return None if found is None else found[1]


LIMIT_ERROR = "rate_limit"  # the `error` of the record that Claude Code writes for a request refused at the usage limit


@dataclass(frozen=True)
class Limit:
    """A session at its usage limit, as its transcript says it (C8.24): the newest record of the conversation is
    the program's own notice of the limit, an assistant's line that it flags `isApiErrorMessage` with the `error`
    LIMIT_ERROR, and nothing of the conversation follows it. `record_id` is the line's `uuid`, `at` its time where
    that can be read, and `said` its one text, the notice's own words, None where it has no one text. It says
    only that the session stopped there: whether the menu that asks what to do stands open is the screen's to
    say (`readers.pinative.PiNative._limit_screened`)."""
    record_id: str
    at: float | None
    said: str | None


LIMIT_CALL = "limit-"  # the head of the id that the menu's question goes by, before its notice's `uuid`


@dataclass(frozen=True)
class LimitAsked:
    """The rate-limit options menu, open on the screen of a session whose transcript says that it is at its limit
    (C8.24): `call_id`, LIMIT_CALL and the notice's `uuid`, the id that its item is made of; `asked_at`, the
    notice's time; `said`, the notice's own words, the record's; and what the screen drew, `title`, the menu's
    title, `rows`, its rows' labels in their order, and `pointer`, the number of the row that the pointer stood
    on, from which a row can or cannot be come to (`shape.limitmenu.reaches`). The rows are Claude Code's own
    words, made when the menu opened; none is the session's."""
    call_id: str
    asked_at: float | None
    said: str | None
    title: str
    rows: tuple[str, ...]
    pointer: int


def _limit_of(entry: dict) -> Limit | None:
    """The limit that `entry`, an assistant's line of the conversation, is the notice of; None for any other line,
    and for one with no `uuid` to know it by."""
    if entry.get("isApiErrorMessage") is not True or entry.get("error") != LIMIT_ERROR:
        return None
    record_id = entry.get("uuid")
    if not isinstance(record_id, str) or not record_id:
        return None
    message = entry.get("message")
    content = message.get("content") if isinstance(message, dict) else None
    texts = [block.get("text") for block in content if isinstance(block, dict)] if isinstance(content, list) else []
    said = texts[0].strip() if len(texts) == 1 and isinstance(texts[0], str) and texts[0].strip() else None
    at = entry.get("timestamp")
    return Limit(record_id, zoned_seconds(at) if isinstance(at, str) else None, said)


def roots_of(cfg: "Config") -> tuple[Path, ...]:
    """Where the gateway of `cfg` reads transcripts: Claude's own two trees in production (CLAUDE_ROOTS); in
    development one directory of the development fleet's under the state directory, so that no gateway but
    production's reads a real session's transcript."""
    return CLAUDE_ROOTS if cfg.env == "prod" else (cfg.state_dir / "fleet" / "claude",)


# The reading of a transcript's lines.

INTERRUPTED = "[Request interrupted"  # the line that Claude Code writes as the user's when he breaks a turn off


def judge(lines: list[bytes] | list[str], *, whole: bool) -> Reading:
    """`_judge`'s reading of a transcript's lines, with what a flag asks of them (J275, CC-261), read from the newest
    line back until all three are known:

    - the time of the agent's newest message (`Reading.agent_at`): an assistant's line of no sidechain that says
      something, a text or a call, and is no notice of an API error, the newest such line that has a time;
    - whether the newest turn is over (`Reading.rests`): the newest assistant's line ended it by itself, `end_turn`,
      or he broke it off (`[Request interrupted by user]`), and no prompt of the user's came after;
    - the time of the newest line that begins a turn (`Reading.begun_at`): a prompt of the user's, whoever typed it,
      or the result of an `AskUserQuestion` call (its `toolUseResult` holds the answers); a local command's line, a
      note of the program's, another tool's result and the line of a turn broken off are none.

    A local command of his writes no assistant's line."""
    agent_at, rests, begun_at, after = None, None, None, "none"  # after: what stands after the newest assistant line
    for line in reversed(lines):
        if agent_at is not None and rests is not None and begun_at is not None:
            break
        raw = line if isinstance(line, bytes) else line.encode()
        if b'"assistant"' not in raw and b'"user"' not in raw:
            continue
        entry = _entry_of(line, LINE_MOST)
        message = None if entry is None else entry.get("message")
        if entry is None or entry.get("isSidechain") is True or not isinstance(message, dict):
            continue
        content = message.get("content")
        if entry.get("type") == "user":
            kind = _user_kind(entry, content)
            if kind in ("prompt", "answer") and begun_at is None:
                begun_at = zoned_seconds(entry.get("timestamp"))
            if rests is None and after == "none" and kind in ("prompt", "broken"):
                after = kind
            continue
        if entry.get("type") != "assistant" or entry.get("isApiErrorMessage") is True:
            continue
        if rests is None:
            rests = after == "broken" or (after == "none" and message.get("stop_reason") == "end_turn")
        if agent_at is None and isinstance(content, list) and any(isinstance(block, dict) and (
                block.get("type") == "tool_use" or (block.get("type") == "text" and str(block.get("text") or "").strip()))
                for block in content):
            agent_at = zoned_seconds(entry.get("timestamp"))
    return dataclasses.replace(_judge(lines, whole=whole), agent_at=agent_at, rests=bool(rests), begun_at=begun_at)


def _user_kind(entry: dict, content: object) -> str | None:
    """What a `user` line is to a flag: `prompt`, a line of the user's that begins a turn; `answer`, the result of
    an `AskUserQuestion` call; `broken`, the line of a turn he broke off; None for the program's own, a local
    command's, a compaction's summary (`isCompactSummary`, which Claude Code writes under the user's name, mid-turn
    too; CC-263) and another tool's result."""
    if entry.get("isCompactSummary") is True:
        return None
    if isinstance(content, list) and any(isinstance(block, dict) and block.get("type") == "tool_result"
                                         for block in content):
        result = entry.get("toolUseResult")
        return "answer" if isinstance(result, dict) and "answers" in result else None
    if _programs(entry, content):
        return None
    text = content if isinstance(content, str) else next(
        (block.get("text") for block in content if isinstance(block, dict) and block.get("type") == "text"), None) \
        if isinstance(content, list) else None
    if not isinstance(text, str):
        return None
    return "broken" if text.lstrip().startswith(INTERRUPTED) else "prompt"


def _judge(lines: list[bytes] | list[str], *, whole: bool) -> Reading:
    """The reading of a transcript's lines, oldest first; `whole` says that they are all of the file's, and not
    only its tail's (the module's three rules).

    Read in order, with what stands so far: the turn that is the newest, by its `message.id`; the questions of it;
    the ids that results name; whether the tail shows the whole of that turn; and whether a line since could not
    be read.

    - A line that holds none of SPOKEN is the program's own and changes nothing, and so does a sidechain's, and
      every other line that is a JSON object and neither an `assistant` nor a `user` line.
    - An `assistant` line of a `message.id` other than the newest turn's begins a turn: the questions of every
      turn before it are over. The tail shows the whole of it where an assistant's line of another turn stands
      before it in the tail, or the file is whole. A question of its content is kept. A line whose message ended
      by itself (`stop_reason` `end_turn`) says that its turn called no tool: nothing is open, whatever stood
      before.
    - A `user` line's `tool_result` blocks name the calls that they answer or dismiss. Nothing else of it is read:
      a result begins no turn (where tools run as their calls stream, one may stand before a later call of its
      own turn), and neither does a prompt.
    - A line that says the session continued in another file (`continuedInSessionId`) ends everything: the file is
      one that nobody writes any more.
    - A line that holds one of SPOKEN and is too long to parse, is no JSON object, or is an `assistant` or `user`
      line out of its form, could have been a call or its result: nothing is known from it on until a turn
      begins after a later assistant's line of another turn, or a message ends by itself.

    `unknown` where a line could not be read so; else `pending` with the first question of the newest turn that no
    result names; else `none` where the file was left, or the tail shows the whole of the newest turn; else
    `unknown`. But a `none` whose newest turn ended by itself, `end_turn`, with no line of the user's after it, no
    script that asks and no limit, whose text (its text blocks, in order) tells the user the words to send, is
    `pending` with those replies (`suggested.Suggested`, named by the turn's `message.id`; CC-234, John's J265).

    And the usage limit (C8.24): an assistant's line that is the program's notice of the limit (`_limit_of`) ends
    its turn by itself, as a message that ended by itself does, whether or not it carries a `message.id`, and is
    kept as the reading's `limit` for as long as nothing of the conversation follows it: an assistant's or a
    user's line that is no sidechain's ends it, and so does a line that says the session went on in another
    file. NOTHING ELSE DOES (CC-156): every other record is the program's own, whatever its type, one that this
    build has never seen among them, and so is a line that holds none of SPOKEN, read or not. Claude Code
    writes its bookkeeping after a turn's end, a notice's too, and a list of the types that may stand there was
    wrong as soon as a session had a title, a frame or a bridge: the menu's item was then never made. A line
    that could be the conversation's and cannot be read leaves the reading `unknown`, with no limit, as it does
    any reading. The notice ends a script that asked, too: no dispatch stands beside a limit. A session of
    another host sends only the lines of the conversation, and is read by the same rule. That the menu stands
    open is the screen's to say (`readers.pinative.PiNative._limit_screened`), which is the second witness."""
    turn: str | None = None  # the newest turn's `message.id`
    asked: dict[str, Asked] = {}
    results: set[str] = set()
    shown = whole  # whether the tail shows the whole of the newest turn, or that it called no tool
    seen = False  # whether an assistant's line was read in the tail so far
    doubt = False
    since_bad = 0  # the assistant's lines read since the line that could not be
    left = False
    script: list | None = None  # the newest script that asks: [call id, time, code, dispatched, answers since]
    limit: Limit | None = None  # the limit's notice that nothing of the conversation has followed
    said: list[str] = []  # the text blocks of the newest turn
    said_at: float | None = None  # the time of its first line
    ended = False  # whether it ended by itself, `end_turn`, and no line of the user's followed it
    for line in lines:
        if len(line) <= LINE_MOST and _SPOKEN[bytes if isinstance(line, bytes) else str].search(line) is None:
            continue  # the program's own: it ends nothing, a limit's notice among what it does not end
        entry = _entry_of(line, LINE_MOST)
        if entry is None:
            doubt, since_bad = True, 0
            continue
        kind = entry.get("type")
        if kind not in ("assistant", "user"):
            if isinstance(entry.get("continuedInSessionId"), str):
                left, asked, doubt, limit = True, {}, False, None
            continue
        if entry.get("isSidechain") is True:
            continue
        limit = _limit_of(entry) if kind == "assistant" else None
        message = entry.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if limit is not None:  # the notice began a turn of its own, and ended it: nothing is open
            turn, asked, shown, left, doubt, script = None, {}, True, False, False, None
            seen, said, ended = True, [], False
            continue
        if kind == "user":
            # the user's, a prompt or a result: the newest turn is no longer the conversation's end; but not a line
            # that the program wrote under the user's name, a local command's or a note of its own (CC-234)
            ended = ended and _programs(entry, content)
            if isinstance(content, list):
                named = [block["tool_use_id"] for block in content if isinstance(block, dict)
                         and block.get("type") == "tool_result" and isinstance(block.get("tool_use_id"), str)]
                results.update(named)
                script = _script_after(script, entry, named)
            elif not isinstance(content, str):
                doubt, since_bad = True, 0
            else:
                script = None  # a prompt: the turn of the script that asked is over
            continue
        turn_id = message.get("id") if isinstance(message, dict) else None
        if not (isinstance(turn_id, str) and turn_id) or not isinstance(content, list):
            doubt, since_bad = True, 0
            continue
        if turn_id != turn:
            if since_bad:
                doubt = False  # the line that could not be read stands before a line of an earlier turn
            turn, asked, shown, left = turn_id, {}, whole or seen, False
            at = entry.get("timestamp")
            said, said_at, ended = [], zoned_seconds(at) if isinstance(at, str) else None, False
        seen = True
        since_bad += 1
        asked.update(_asked(entry, content))
        script = _script_of(entry, content) or script
        said += [block["text"] for block in content if isinstance(block, dict) and block.get("type") == "text"
                 and isinstance(block.get("text"), str)]
        if message.get("stop_reason") == "end_turn":
            shown, doubt, script, ended = True, False, None, True
    dispatch = Dispatch(script[0], script[1], script[2], script[4]) if script is not None and script[3] \
        and not left else None
    if doubt:
        return Reading("unknown", None, "bad-line", dispatch)
    live = [one for call_id, one in asked.items() if call_id not in results]
    if live:
        return Reading("pending", live[0])
    reading = NONE if left or shown else unknown("no-turn-start")
    if dispatch is None and limit is None:
        replies = suggested.suggestion(turn, said_at, "\n\n".join(said), "claude") \
            if ended and not left and not asked else None
        return reading if replies is None else Reading("pending", replies)
    return Reading(reading.state, None, reading.cause, dispatch, limit)


def _programs(entry: dict, content: object) -> bool:
    """Whether a `user` line is the program's own under the user's name, no prompt of his: `isMeta`, or the text of a
    local command (`<command-name>`, `<local-command-...>`)."""
    if entry.get("isMeta") is True:
        return True
    text = content if isinstance(content, str) else next(
        (block.get("text") for block in content if isinstance(block, dict) and block.get("type") == "text"), None) \
        if isinstance(content, list) else None
    return isinstance(text, str) and text.lstrip().startswith(("<command-name>", "<local-command-"))


def _script_of(entry: dict, content: list) -> list | None:
    """The script that asks which an assistant's line calls, as `judge` keeps one: a `REPL` call whose code calls
    `tools.AskUserQuestion`, not yet known to be dispatched; None where the line calls none. A virtual line calls
    none: it is the transcript's own record of an answer."""
    if entry.get("isVirtual") is True:
        return None
    at = entry.get("timestamp")
    for block in content:
        given = block.get("input") if isinstance(block, dict) and block.get("type") == "tool_use" \
            and block.get("name") == REPL_TOOL and isinstance(block.get("id"), str) and block["id"] else None
        code = given.get("code") if isinstance(given, dict) else None
        if isinstance(code, str) and REPL_ASK in code and len(code) <= CODE_MOST:
            return [block["id"], zoned_seconds(at) if isinstance(at, str) else None, code, False, 0]
    return None


def _script_after(script: list | None, entry: dict, named: list[str]) -> list | None:
    """`script`, the script that asks as `judge` keeps it, after a `user` line that names the results `named`:
    dispatched, where the line is the result of its call and says `asyncDispatched`; over, None, where that
    result says anything else, the script having run and returned; and with one more answer where the line is
    the virtual result of an `AskUserQuestion` call, which the transcript gains when a dialog is answered."""
    if script is None:
        return None
    result = entry.get("toolUseResult")
    if script[0] in named:
        ran_beside = isinstance(result, dict) and result.get("asyncDispatched") is True
        return [*script[:3], True, script[4]] if ran_beside else None
    if script[3] and entry.get("isVirtual") is True and isinstance(result, dict) \
            and isinstance(result.get("answers"), dict):
        return [*script[:4], script[4] + 1]
    return script


def _asked(entry: dict, content: list) -> dict[str, Asked]:
    """The `AskUserQuestion` calls of an assistant's line, by their ids, in order."""
    at = entry.get("timestamp")
    asked_at = zoned_seconds(at) if isinstance(at, str) else None
    found = {}
    for block in content:
        if (isinstance(block, dict) and block.get("type") == "tool_use" and block.get("name") == ASK_TOOL
                and isinstance(block.get("id"), str) and block["id"]):
            found.setdefault(block["id"], Asked(block["id"], asked_at, _questions(block.get("input"))))
    return found


def _questions(given: object) -> tuple[Question, ...]:
    """The questions of a call's input: each with its `question`, its `header`, its `options` and `multiSelect`,
    which is false where it is absent, and its options' previews. One with no text is left out, as is an input in
    any other form."""
    questions = given.get("questions") if isinstance(given, dict) else None
    found = []
    for one in questions if isinstance(questions, list) else ():
        if isinstance(one, dict) and _text(one.get("question")) is not None:
            given, options = one.get("options"), _options(one.get("options"))
            found.append(Question(
                one["question"], _text(one.get("header")), options, one.get("multiSelect") is True,
                previews=_previews(given),
                unlisted=(len(given) if isinstance(given, list) else 0 if given is None else 1) != len(options)))
    return tuple(found)


def _previews(given: object) -> tuple[str | None, ...]:
    """The previews of a question's options, index for index with those that `_options` keeps: each one's
    `preview` where it is text that says something, else None; () where none of them has one."""
    found = []
    for one in given if isinstance(given, list) else ():
        if isinstance(one, str) and one.strip():
            found.append(None)
        elif isinstance(one, dict) and _text(one.get("label")) is not None:
            found.append(_text(one.get("preview")))
    return tuple(found) if any(preview is not None for preview in found) else ()


def _options(value: object) -> tuple[tuple[str, str | None], ...]:
    """A question's options, each `{"label", "description"}`, or a plain label; one in any other form, or with no
    label, is left out."""
    found = []
    for one in value if isinstance(value, list) else ():
        if isinstance(one, str) and one.strip():
            found.append((one, None))
        elif isinstance(one, dict) and _text(one.get("label")) is not None:
            found.append((one["label"], _text(one.get("description"))))
    return tuple(found)


# The path that a listing gives.

def _parts_ok(path: str) -> bool:
    return len(path) <= PATH_MOST and not any(part in (".", "..", "") for part in path.split("/")[1:])


def remote_locator(path: object, claude_id: object) -> str | Reading:
    """What names the transcript of a session of another host to that host's command: the listing's `path` where
    it may be given to a shell and is not stale; else `@` and the Claude session's id, by which the far script
    looks for the file (`find_transcript`'s search, there), where the listing gives one in its form. Or the
    `unknown` reading that says why the session is not named at all: `path-refused` for a path that is the
    session's own and may not be given to a shell, `no-path` for no path, or a stale one, and no id to look by."""
    usable = isinstance(path, str) and bool(path)
    named = isinstance(claude_id, str) and _ID.fullmatch(claude_id) is not None
    if usable and not stale(path, claude_id if isinstance(claude_id, str) else None):
        return path if remote_path_ok(path) else unknown("path-refused")
    return f"@{claude_id}" if named else unknown("no-path")


def remote_locator_ok(locator: object) -> bool:
    """Whether `locator` is one that a command line is made of: a path that may be given to a shell
    (`remote_path_ok`), or `@` and a Claude session's id."""
    if isinstance(locator, str) and locator.startswith("@"):
        return _ID.fullmatch(locator[1:]) is not None
    return remote_path_ok(locator)


def remote_path_ok(path: object) -> bool:
    """Whether `path`, a remote listing's `transcript_path`, may be given to that host's shell (_REMOTE_PATH): an
    absolute path of safe characters alone, with a part `.config/claude` or `.claude`, no part `.` or `..`, none
    empty, its name a Claude session's id and `.jsonl`, PATH_MOST characters at most. Whose home it is under the
    gateway cannot know: the far script holds it to its own."""
    return isinstance(path, str) and _REMOTE_PATH.fullmatch(path) is not None and _parts_ok(path)


def path_ok(path: object, roots: Sequence[Path]) -> bool:
    """Whether `path` is one that this host reads: absolute, under one of `roots` as it is written, with no part
    `.` or `..` and none empty, and its name a Claude session's id and `.jsonl`."""
    if not isinstance(path, str) or not path.startswith("/") or not _parts_ok(path):
        return False
    return _NAME.fullmatch(path.rpartition("/")[2]) is not None and any(
        path.startswith(str(root).rstrip("/") + "/") for root in roots)


def stale(path: str, claude_id: str | None) -> bool:
    """Whether `path` names another session's file than the one that the listing says the session now has: its
    name is not `claude_id` and `.jsonl`. After `/clear`, `/branch` or a forked resume the session writes a new
    file under a new id; a listing that names the new id beside the old path names a file that nobody writes any
    more: it is never read, and the session's file is looked for by its name. A listing that names no id says
    nothing of it."""
    return bool(claude_id) and path.rpartition("/")[2] != f"{claude_id}.jsonl"


# A session of this host.

def _listed(path: object, roots: Sequence[Path]) -> tuple[Path, os.stat_result] | Reading:
    """The transcript at `path` with its status as listed, or the `unknown` reading that says why it is not read:
    `no-path` for no path at all, `path-refused` for one outside Claude's tree or out of its form, `no-file` where
    there is none, `file-not-owned` for what is no regular file of this user's, a symbolic link among them."""
    if not isinstance(path, str) or not path:
        return unknown("no-path")
    if not path_ok(path, roots):
        return unknown("path-refused")
    try:
        listed = os.lstat(path)
    except FileNotFoundError:
        return unknown("no-file")
    except OSError:
        return unknown("file-unreadable")
    if not stat.S_ISREG(listed.st_mode) or listed.st_uid != os.getuid():
        return unknown("file-not-owned")
    return Path(path), listed


def _own_directory(path: Path) -> bool:
    """Whether `path` is a directory of this user's and no symbolic link."""
    try:
        listed = os.lstat(path)
    except OSError:
        return False
    return stat.S_ISDIR(listed.st_mode) and listed.st_uid == os.getuid()


def find_transcript(roots: Sequence[Path], claude_id: object) -> tuple[Path, os.stat_result] | Reading:
    """The transcript of the Claude session `claude_id`, found by its name (the module's "found by its name"),
    with its status as listed; or the `unknown` reading that says why none is taken: `no-path` for an id that is no
    Claude session's, which is made part of no path; `no-file` where no file has the name; `several-files` where
    more than one distinct file has it, two names of one file being one; `too-many-directories` where the bounds
    were met before every directory was looked at, so that one file found is not known to be the only one; and
    `directory-unreadable`. A directory that is a symbolic link or not this user's is passed over, and so is a file
    that is a link, no regular file, or not this user's."""
    if not isinstance(claude_id, str) or _ID.fullmatch(claude_id) is None:
        return unknown("no-path")
    name, found, looked = f"{claude_id}.jsonl", {}, 0
    for root in roots:
        if not _own_directory(root):
            continue
        bases = [root]
        try:
            with os.scandir(root) as entries:
                for examined, entry in enumerate(entries, 1):
                    if examined > PROFILES_MOST:
                        return unknown("too-many-directories")
                    if entry.name != "projects" and not entry.name.startswith(".") and not entry.is_symlink():
                        bases.append(Path(entry.path))
            for base in bases:
                projects = base / "projects"
                if not (_own_directory(base) and _own_directory(projects)):
                    continue
                with os.scandir(projects) as entries:
                    for entry in entries:
                        looked += 1
                        if looked > PROJECTS_MOST:
                            return unknown("too-many-directories")
                        project = Path(entry.path)
                        if entry.is_symlink() or not _own_directory(project):
                            continue
                        try:
                            listed = os.lstat(project / name)
                        except OSError:
                            continue
                        if stat.S_ISREG(listed.st_mode) and listed.st_uid == os.getuid():
                            found[(listed.st_dev, listed.st_ino)] = (project / name, listed)
        except OSError:
            return unknown("directory-unreadable")
    if len(found) != 1:
        return unknown("several-files" if found else "no-file")
    return next(iter(found.values()))


def _resolved(path: object, roots: Sequence[Path], claude_id: object) -> tuple[Path, os.stat_result] | Reading:
    """The transcript of a session whose listing gives `path` and the Claude session `claude_id`, with its status
    as listed: the file at the path, where the listing gives one that is not stale (`_listed`); else the file
    found by the session's name (`find_transcript`), where the listing names a Claude session; else `no-path`."""
    given = isinstance(path, str) and bool(path)
    named = isinstance(claude_id, str) and bool(claude_id)
    if given and not stale(path, claude_id if named else None):
        return _listed(path, roots)
    return find_transcript(roots, claude_id) if named else unknown("no-path")


def read_file(path: Path, listed: os.stat_result) -> Reading:
    """The reading of the transcript at `path`, which `listed` is the status of: opened without following a link
    and without blocking, read only where the file opened is the one listed, a regular file of this user's, and
    judged by its last TAIL_BYTES."""
    tail = _tail(path, listed)
    return tail if isinstance(tail, Reading) else judge(tail[0], whole=tail[1])


def _tail(path: Path, listed: os.stat_result) -> tuple[list[bytes], bool] | Reading:
    """The complete lines of the last TAIL_BYTES of the transcript at `path`, and whether they are the whole of
    the file; or the `unknown` reading that says why it was not read (`read_file`, `opened`)."""
    got = opened(path, listed)
    if isinstance(got, Reading):
        return got
    try:
        with got[0] as file:
            start = max(0, got[1].st_size - TAIL_BYTES)
            file.seek(start)
            data = file.read(TAIL_BYTES)
    except OSError:
        return unknown("file-unreadable")
    return tail_lines(data, whole=start == 0), start == 0


def read_record(path: object, roots: Sequence[Path], claude_id: object) -> tuple[Reading, list[bytes]]:
    """`read_local`'s reading of the session's transcript, read now, and the lines of the tail that it was judged
    by, in which the result of a call is looked for (`result_of`): whatever the reading, `unknown` among them,
    since a result that names a call says what it says whether or not the tail shows where its turn began; no
    lines where no file was read. For the executor that answers the session's dialog (C8.16), which reads afresh
    and keeps nothing."""
    found = _resolved(path, roots, claude_id)
    if isinstance(found, Reading):
        return found, []
    tail = _tail(found[0], found[1])
    if isinstance(tail, Reading):
        return tail, []
    return judge(tail[0], whole=tail[1]), tail[0]


def result_of(lines: Sequence[bytes] | Sequence[str], call_id: str) -> dict | None:
    """What the transcript says came of the call `call_id`: the newest `user` line among `lines`, no sidechain's,
    with a `tool_result` block that names it, as Claude Code writes one for `AskUserQuestion`: `answers`, the
    line's own `toolUseResult.answers`, each question's text with the answer given to it, None where the line
    has none in that form, as for a dialog that was dismissed; and `error`, whether the block says `is_error`.
    None where no result names the call."""
    found = None
    for line in lines:
        if len(line) <= LINE_MOST and _SPOKEN[bytes if isinstance(line, bytes) else str].search(line) is None:
            continue
        entry = _entry_of(line, LINE_MOST)
        if entry is None or entry.get("type") != "user" or entry.get("isSidechain") is True:
            continue
        message = entry.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        block = next((block for block in content if isinstance(block, dict) and block.get("type") == "tool_result"
                      and block.get("tool_use_id") == call_id), None) if isinstance(content, list) else None
        if block is None:
            continue
        found = _came_of(entry, block)
    return found


def _came_of(entry: dict, block: dict) -> dict:
    """What the `user` line `entry` says came of the call that its `tool_result` block `block` names (`result_of`)."""
    result = entry.get("toolUseResult")
    answers = result.get("answers") if isinstance(result, dict) else None
    if not (isinstance(answers, dict) and all(isinstance(key, str) and isinstance(value, str)
                                              for key, value in answers.items())):
        answers = None
    return {"answers": answers, "error": block.get("is_error") is True}


def asks_of(lines: Sequence[bytes] | Sequence[str]) -> dict[str, tuple[Asked, dict | None]]:
    """Every `AskUserQuestion` call that `lines` hold, no sidechain's, by its id and in the lines' order: the call
    as its line has it (`_asked`), and what came of it as `result_of` says it, the newest result that names it,
    None for a call that none names. For the answer to a dialog whose call had no line when its item was made
    (CC-178): which calls the transcript had answered before a key was sent, and which it gained after."""
    found: dict[str, tuple[Asked, dict | None]] = {}
    for line in lines:
        if len(line) <= LINE_MOST and _SPOKEN[bytes if isinstance(line, bytes) else str].search(line) is None:
            continue
        entry = _entry_of(line, LINE_MOST)
        if entry is None or entry.get("isSidechain") is True:
            continue
        message = entry.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, list):
            continue
        if entry.get("type") == "assistant":
            for call_id, asked in _asked(entry, content).items():
                found.setdefault(call_id, (asked, None))
        elif entry.get("type") == "user":
            for block in content:
                call_id = block.get("tool_use_id") if isinstance(block, dict) \
                    and block.get("type") == "tool_result" else None
                if isinstance(call_id, str) and call_id in found:
                    found[call_id] = (found[call_id][0], _came_of(entry, block))
    return found


# What a script's string writes for white space, and for nothing at all: a line's end, a carriage return and a tab as
# their escapes, and a line that the string continues on the next. They are taken out of the script as white space is.
_WRITTEN_SPACE = re.compile(r"\\(?:[nrt]|\r?\n)")
_SPACE = re.compile(r"\s+")


def _held(text: str) -> str:
    """`text` with all its white space taken out (as `executors.pibox.squeezed` takes it out of a screen's words)."""
    return _SPACE.sub("", text)


def witnessed(code: str, question: Question) -> bool:
    """Whether the script `code` holds the words of `question`, a question read from a screen (C8.20): its
    question, its header and each option's label, each compared with all white space taken out on both sides, a
    quote that the script escapes read as the quote, and a line's end or a tab that the script writes as an
    escape taken out as the white space it is. A screen gives a question's words with a space wherever a line of
    the dialog ended, a paragraph's break among them, and the script holds the break itself: so every character
    that is no white space is held, in its order and with nothing between, and where the spaces stand is not.
    The script is not parsed: this is a second witness of words that a terminal drew, and no reading of them.

    What it takes that a verbatim comparison would not: words that differ from the script's by white space alone
    (`Go on` for a script's `Goon`), and words that the script has on either side of a line's end with no other
    character between them."""
    plain = _held(_WRITTEN_SPACE.sub("", code.replace("\\'", "'").replace('\\"', '"')))
    words = (question.question, question.header, *(label for label, _ in question.options))
    return bool(question.options) and all(isinstance(word, str) and _held(word) and _held(word) in plain
                                          for word in words)


def virtual_answers(lines: Sequence[bytes] | Sequence[str], call_id: str) -> list[dict]:
    """The answers that the transcript has gained since the script's call `call_id`, a `REPL` call that asks
    (C8.20), oldest first: the `toolUseResult` of each virtual `user` line after that call's line which holds
    `questions` and `answers` in their form, as Claude Code writes one when a dialog of the script's is answered."""
    found, after = [], False
    for line in lines:
        if len(line) <= LINE_MOST and _SPOKEN[bytes if isinstance(line, bytes) else str].search(line) is None:
            continue
        entry = _entry_of(line, LINE_MOST)
        if entry is None or entry.get("isSidechain") is True:
            continue
        message = entry.get("message")
        content = message.get("content") if isinstance(message, dict) else None
        if entry.get("type") == "assistant" and isinstance(content, list) and any(
                isinstance(block, dict) and block.get("type") == "tool_use" and block.get("id") == call_id
                for block in content):
            found, after = [], True
        result = entry.get("toolUseResult")
        if after and entry.get("type") == "user" and entry.get("isVirtual") is True and isinstance(result, dict) \
                and isinstance(result.get("answers"), dict) and isinstance(result.get("questions"), list):
            found.append(result)
    return found


def read_local(path: object, roots: Sequence[Path], claude_id: object) -> tuple[Reading, tuple | None]:
    """The reading of the session of this host whose listing gives `path` as its transcript and `claude_id` as its
    Claude session (`_resolved`), and the identity of the file that was read, its device, its inode, its size and
    its modification time, None where none was."""
    found = _resolved(path, roots, claude_id)
    if isinstance(found, Reading):
        return found, None
    listed = found[1]
    return read_file(found[0], listed), (listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns)


def file_identity(path: object, roots: Sequence[Path], claude_id: object = None) -> tuple | None:
    """The identity that `read_local` gives of the session's transcript as it now stands; None where it has
    none."""
    found = _resolved(path, roots, claude_id)
    if isinstance(found, Reading):
        return None
    listed = found[1]
    return listed.st_dev, listed.st_ino, listed.st_size, listed.st_mtime_ns
