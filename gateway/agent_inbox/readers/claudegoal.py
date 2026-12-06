"""The state of a Claude Code session's own goal, its `/goal`, read from the session's transcript (CC-154; C8.26),
so that a Claude session's row of the Fleet carries `goal` as a Pi session's does (`readers.goalstate`).

**What says the state.** Claude Code leaves one durable word of a goal: a line of the transcript whose `type` is
`attachment` and whose `attachment.type` is `goal_status`. Beside its `type` the attachment's own members tell its
forms apart, as a reading of Claude Code 2.1.336 and of real transcripts' structure established them (the
coordinator's, 2026-12-06):

- the **active marker**, `condition`, `met: false`, `sentinel: true`: a goal was set, or stands after a
  compaction, since the marker is written again after each `compact_boundary`;
- one evaluation **not yet met**, `condition`, `met: false`, `reason`: the goal stands;
- **achieved**, `condition`, `met: true`, `reason`, `iterations`, `durationMs`, `tokens`, and no `sentinel`;
- **cleared**, `condition`, `met: true`, `sentinel: true`: there is no goal now, which is how a fork's copied
  entries are rewritten too;
- **failed**, judged impossible: `condition`, `met: false`, `failed: true`, `reason` and the three counts.

The last two of the five that are not the marker's, not yet met and failed, are known from the program's text
alone: no transcript read held one.

**The newest entry decides**, which is Claude Code's own rule for whether a goal is active: the last
`goal_status` entry of the transcript, active unless it is met or failed, or stale, its `remoteSourced` true, and
its `condition` a text that is not empty. So the states served are `active` for the marker and for an evaluation
not yet met, `complete` for achieved, `failed` for failed, and none, null on the wire, for cleared, for a stale
entry, for an entry out of these forms, and for a transcript that holds no entry. An entry whose `met` is no
boolean, or whose `condition` is no text or an empty one, is out of these forms: nothing is guessed of it.
Paused and retrying are in the program's memory alone and are never read or guessed; its "Goal check-in" is a
prompt and no state.

**Since.** For `complete` and `failed`, the time of the entry that says so. For `active`, the time of the first
marker of the goal that stands: the entries before the newest, for as long as each is one of the same goal that
is not met and not failed, are the same goal's, a marker written again after a compaction and an evaluation
among them; an entry of another kind, or of another condition, ends the run. Two entries are of the same goal
while their `condition` is the same text, which is compared here by its SHA-256 and by nothing else.

**No tail is trusted.** The newest entry can lie hundreds of megabytes back, so a transcript's first read looks
through the whole file, backwards from its end, a CHUNK at a time, for the lines that name the entry as a
member of their own JSON (`_NAMED`; inside a text every quote is escaped, so a line that only quotes one is
none), and parses those lines alone. It ends at the entry that decides, which for an active goal is the one
before its first marker, or the file's beginning. After that a read takes only what is new, from where the read
before it ended (`Kept.end`), and what stood stands through every read that finds nothing new of a goal. A
transcript that is another file than the one read before, or shorter than what was read of it, is read as a
first: what stood was the other file's word. Only whole lines are read; a line longer than LINE_MOST is no
entry, since an entry is its condition and a reason.

**What is kept, and what is not.** `Kept` holds the file's identity, how far it was read, the state and its
time (`readers.goalstate.Goal`, with no wait: Claude Code has none), and the SHA-256 of the standing goal's
condition. The condition's text and the reason's are the session's words: they are parsed with their line and
dropped with it, never kept, served or logged, and no line of the log names anything of an entry."""
import dataclasses
import hashlib
import json
import os
import re
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import BinaryIO

from agent_inbox.clock import carried, parse_ts
from agent_inbox.readers import claudenative, goalstate
from agent_inbox.readers.pinative import Reading

ENTRY = "goal_status"
ACTIVE, COMPLETE, FAILED = "active", "complete", "failed"  # C8.26's words; `failed` is Claude Code's alone
CHUNK = 4 * 1024 * 1024  # how much of a transcript is read at a time
LINE_MOST = 1024 * 1024  # a longer line is no entry of a goal's, and is not parsed
_WORD = ENTRY.encode()
_NAMED = re.compile(rb'"type"\s*:\s*"goal_status"')  # the entry named as a member of the line's own JSON
_LAST_LINE = 64 * 1024  # how much is read at a time to find where the file's last whole line ends


@dataclasses.dataclass(frozen=True)
class Kept:
    """What a read of a session's transcript leaves to the next one: `file`, the device and inode of the file
    read; `size`, its size then; `end`, where its last whole line ended, from which the next read goes on;
    `goal`, the state of the session's goal and its time, None for none; and `mark`, the SHA-256 of the
    condition of a goal that stands active, by which its next entry is told to be the same goal's or another's.
    No word of the session's is in it."""
    file: tuple[int, int]
    size: int
    end: int
    goal: goalstate.Goal | None
    mark: bytes | None = None


def read_local(path: object, roots: Sequence[Path], claude_id: object, before: Kept | None) -> Kept | None:
    """What stands of the goal of the session of this host whose listing gives `path` as its transcript and
    `claude_id` as its Claude session, found and opened as its question's reader finds and opens it
    (`claudenative._resolved`, `claudenative.opened`: under Claude's own roots, this user's regular file, no
    link followed); `before` is what the last read of the session left, None for none. A transcript that is
    the file last read, and of the size it then had, is not opened: `before` stands. So it does where no
    transcript is found or it cannot be read now: nothing new is known."""
    found = claudenative._resolved(path, roots, claude_id)
    if isinstance(found, Reading):
        return before
    listed = found[1]
    identity = (listed.st_dev, listed.st_ino)
    if before is not None and before.file == identity and before.size == listed.st_size:
        return before
    opened = claudenative.opened(found[0], listed)
    if isinstance(opened, Reading):
        return before
    try:
        with opened[0] as file:
            return read(file, identity, before)
    except OSError:
        return before


def read(file: BinaryIO, identity: tuple[int, int], before: Kept | None) -> Kept:
    """Read the goal of the session whose transcript `file` is, opened for reading as bytes, of the device and
    inode `identity`; `before` is what the last read of the session's transcript left, None for none. A first
    read of this file looks through the whole of it, backwards; a later one takes what is new (the module's
    "No tail is trusted")."""
    size = os.fstat(file.fileno()).st_size
    end = _whole(file, size)
    if before is None or before.file != identity or before.end > end:
        goal, mark = _first(file, end)
    elif before.end == end:
        return dataclasses.replace(before, size=size)
    else:
        goal, mark = _more(file, before, end)
    return Kept(identity, size, end, goal, mark)


def _whole(file: BinaryIO, size: int) -> int:
    """Where the last whole line of the file's first `size` bytes ends: just past its last line feed, 0 where
    it has none. What lies after it is a line still being written, which the next read takes."""
    at = size
    while at > 0:
        start = max(0, at - _LAST_LINE)
        file.seek(start)
        found = file.read(at - start).rfind(b"\n")
        if found >= 0:
            return start + found + 1
        at = start
    return 0


def _time(value: object) -> float | None:
    """The time that an entry gives as a text of C0.3's form, where C0.3 can carry it; else none."""
    try:
        return carried(parse_ts(value)) if isinstance(value, str) else None
    except (ValueError, OverflowError):
        return None


def _word(line: bytes) -> tuple[str | None, float | None, bytes | None] | None:
    """What `line`, one that names the entry (`_NAMED`), says of the goal: its state, ACTIVE, COMPLETE, FAILED
    or None for no goal; the entry's time, where it has one that can be carried; and for ACTIVE the SHA-256 of
    its condition. None for a line that is no `goal_status` entry of the transcript's own, which says nothing.
    A line that cannot be parsed may have been one, and says that nothing is known: no goal."""
    try:
        entry = json.loads(line)
    except ValueError:
        return None, None, None
    attachment = entry.get("attachment") if isinstance(entry, dict) else None
    if not isinstance(attachment, dict) or entry.get("type") != "attachment" or attachment.get("type") != ENTRY:
        return None
    at = _time(entry.get("timestamp"))
    condition, met = attachment.get("condition"), attachment.get("met")
    if not isinstance(condition, str) or not condition or not isinstance(met, bool):
        return None, at, None  # out of the forms that are known: nothing is guessed of it
    if met:
        return (None if attachment.get("sentinel") is True else COMPLETE), at, None
    if attachment.get("failed") is True:
        return FAILED, at, None
    if attachment.get("remoteSourced") is True:
        return None, at, None  # stale, by Claude Code's own rule
    return ACTIVE, at, hashlib.sha256(condition.encode("utf-8", "surrogatepass")).digest()


def _after(goal: goalstate.Goal | None, mark: bytes | None,
           word: tuple[str | None, float | None, bytes | None]) -> tuple[goalstate.Goal | None, bytes | None]:
    """What stands after the entry `word`, where `goal` and `mark` stood before it: an entry of the goal that
    stands active leaves it with the time it began."""
    state, at, named = word
    if state is None:
        return None, None
    if state == ACTIVE and goal is not None and goal.state == ACTIVE and mark == named:
        return goal, mark
    return goalstate.Goal(state, at), named


def _first(file: BinaryIO, end: int) -> tuple[goalstate.Goal | None, bytes | None]:
    """The goal that the file's first `end` bytes leave, and its mark, by a look backwards from there: the
    newest entry decides, and for a goal that stands active the entries before it say when it began."""
    words = (word for word in map(_word, _named_back(file, end)) if word is not None)
    newest = next(words, None)
    if newest is None or newest[0] is None:
        return None, None
    state, since, mark = newest
    if state != ACTIVE:
        return goalstate.Goal(state, since), None
    for earlier, at, named in words:
        if earlier != ACTIVE or named != mark:
            break
        since = at
    return goalstate.Goal(ACTIVE, since), mark


def _named_back(file: BinaryIO, end: int) -> Iterator[bytes]:
    """The lines of the file's first `end` bytes that name the entry (`_NAMED`), the newest first, read a CHUNK
    at a time from the end; a line longer than LINE_MOST is none of them, and none of it is kept."""
    at, rest, long = end, b"", False  # `rest`: the end of a line whose beginning lies before what was read
    while at > 0:
        start = max(0, at - CHUNK)
        file.seek(start)
        data = file.read(at - start)
        at = start
        first = data.find(b"\n")
        if first < 0 and start > 0:  # all of it lies within one line
            rest = b"" if long else data + rest
            if len(rest) > LINE_MOST:
                rest, long = b"", True
            continue
        head = first + 1 if start > 0 else 0  # where the first line that begins here begins
        if long:  # what follows the last line feed here is the beginning of a line too long to be one
            block = data[head:data.rfind(b"\n") + 1]
        else:
            block = data[head:] + rest
        rest, long = data[:head], False
        if len(rest) > LINE_MOST:
            rest, long = b"", True
        if _WORD in block:
            for line in reversed(block.split(b"\n")):
                if len(line) <= LINE_MOST and _NAMED.search(line):
                    yield line


def _more(file: BinaryIO, before: Kept, end: int) -> tuple[goalstate.Goal | None, bytes | None]:
    """The goal that stands, and its mark, after the lines of the file between where `before` ended and `end`,
    each entry among them taken in its order."""
    goal, mark = before.goal, before.mark
    file.seek(before.end)
    left, rest, long = end - before.end, b"", False
    while left > 0:
        data = file.read(min(CHUNK, left))
        if not data:
            break
        left -= len(data)
        lines = (rest + data).split(b"\n")
        rest = lines.pop()
        if long and len(lines) > 0:  # the first of them is the end of a line too long to be one
            lines, long = lines[1:], False
        if long or len(rest) > LINE_MOST:
            rest, long = b"", True
        for line in lines:
            if len(line) <= LINE_MOST and _WORD in line and _NAMED.search(line):
                word = _word(line)
                if word is not None:
                    goal, mark = _after(goal, mark, word)
    return goal, mark
