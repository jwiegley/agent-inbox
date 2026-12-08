"""The topic stewards' files (design §12.3, §12.4 B; contracts C8.5), read and never written: each steward's are in
`<conductor>/<name>/`, its name ending in `-steward`.

Their forms are steward/CLAUDE.md's: STATUS, the one line a steward rewrites at the end of every turn (section 12);
LEDGER.md, whose Items and Questions tables are read (section 11); DECISIONS.md, one line for each decision, kept from
topic to topic (section 11); steward-state.json, of whose keys the gateway reads `text_version`, `closed`,
`topic_since` and `paused`, the stamp of a pause (section 11, C8.5 and its S4); TOPIC.md, whose heading names the
channel, with the text under its `## Purpose` and the rows of its `## Members` table (section 3); the question line a
turn ends with (section 9); the receipt a steward prints once it has applied an answer, or S2's line for an answer
to a question already closed (section 10, C8.5); and the question records under `questions/`, one `<q-id>.json` for
each question a steward that has read S1 carries to John (section 9, C8.11), which `readers.questionrecords` validates
and parses. DIGEST.md is read by no scan: `read_digest` reads it, bounded, when it is asked for (C3.7, C8.5).

What a steward wrote is kept as written; whoever serves it sanitizes it first (§12.2 item 2). Reading never withdraws
anything (§4.8): a LEDGER.md that is missing, cannot be read or is out of its template's form (`parse_ledger`) is no
ledger, never an empty one, and every other file that is missing or cannot be read reads as empty. A question record
that is missing or malformed is no record, and no last good one stands in for it (C8.11)."""
import codecs
import json
import os
import re
import stat
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any

from agent_inbox import ids
from agent_inbox.clock import carried, zoned_seconds
from agent_inbox.logrule import log_event

if TYPE_CHECKING:  # the records' module reads this one, so it is imported here only for the annotations
    from agent_inbox.readers.questionrecords import Record

# A steward's stamp, `date -u +%Y%m%dT%H%M%SZ`, which the director's scanner also takes with six digits of fraction.
_STAMP = re.compile(r"([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})(?:\.([0-9]{6}))?Z")


def _stamp_seconds(text: str) -> float | None:
    """Unix seconds for a text in the stamp's form, whatever its year; None for anything else, a date or time that
    does not exist included."""
    m = _STAMP.fullmatch(text)
    if m is None:
        return None
    try:
        return datetime(*(int(part or 0) for part in m.groups()), tzinfo=UTC).timestamp()
    except ValueError:
        return None


def _stamp_time(text: str) -> float | None:
    """Unix seconds for a steward's stamp; None for anything else (`_stamp_seconds`), and for one that C0.3 cannot
    carry (`clock.carried`): a stamp before 1970 or past 9998 is no stamp."""
    return carried(_stamp_seconds(text))


@dataclass(frozen=True)
class StewardStatus:
    stamp: float  # Unix seconds: when the steward wrote the line, at the end of a turn
    tick: int  # the cadence, in minutes, of the tick it armed
    open: int
    active: int
    waiting_john: int
    last_post: float | None  # the newest post on its channel that it knows of; None when the line gives no stamp
    doorbell: str  # `ok` or `missing`, as written


_COUNT = re.compile(r"[0-9]{1,6}")  # a STATUS count, as the scanner bounds it
_COUNTS = ("tick", "open", "active", "waiting-john")


def parse_status(text: str) -> StewardStatus | None:
    """STATUS's line, `<UTC> tick=<min> open=<n> active=<n> waiting-john=<n> last-post=<UTC> doorbell=<ok|missing>`,
    read as the director's scanner reads it: the file's first line, its first word the stamp and the others `key=value`
    in any order, words of other keys passed over. None for a line out of that form: a first word that is no stamp, a
    count that is not 1 to 6 digits, a tick of 0 (a steward's tick is always armed), or a key missing or `doorbell`
    empty. `last_post` is None when its value is no stamp."""
    words = text.partition("\n")[0].split()
    if not words:
        return None
    fields = dict(word.split("=", 1) for word in words[1:] if "=" in word)
    counts = [fields.get(key, "") for key in _COUNTS]
    stamp = _stamp_time(words[0])
    if (stamp is None or not all(_COUNT.fullmatch(count) for count in counts) or int(counts[0]) == 0
            or "last-post" not in fields or not fields.get("doorbell")):
        return None
    tick, opened, active, waiting = (int(count) for count in counts)
    return StewardStatus(stamp, tick, opened, active, waiting, _stamp_time(fields["last-post"]), fields["doorbell"])


def stale(status: StewardStatus | None, now: float) -> bool:
    """Whether STATUS's line is more than two of its ticks old at `now` (C3.7); False with no status."""
    return status is not None and now - status.stamp > 2 * status.tick * 60


@dataclass(frozen=True)
class ItemRow:
    slug: str
    owner: str
    state: str  # one of the seven: unclaimed, active, blocked, waiting-john, done, dropped, orphaned
    cells: tuple[str, ...]  # the whole row, in its header's order, these three among them


@dataclass(frozen=True)
class QuestionRow:
    q: str  # the q-id, `nix-4`
    frm: str  # the `from` cell: who asked
    protected: str  # as written: `yes`, `no`, or anything else, which the shaper takes for unparsed
    since: str  # `HH:MMZ`, as written
    rung: str  # `posted`, `routed` or `john`
    default_by: str  # the `default by` cell, as written (parse_default_by)
    summary: str
    refs: str


@dataclass(frozen=True)
class Ledger:
    items: tuple[ItemRow, ...]
    questions: tuple[QuestionRow, ...]


_ITEM_COLUMNS = ("slug", "owner", "state")
_QUESTION_COLUMNS = ("q", "from", "protected", "since", "rung", "default by", "summary", "refs")  # QuestionRow's order
_SEPARATOR = re.compile(r":?-+:?")  # a cell of the row under a table's header


def _words(text: str) -> str:
    """`text` as a heading or a header cell is compared: its runs of white space one space, its ends trimmed, its case
    folded."""
    return " ".join(text.split()).casefold()


def _cells(line: str) -> tuple[str, ...]:
    """The cells of a table row: the line split on its bars, the outer two dropped, each cell trimmed."""
    return tuple(cell.strip() for cell in line.strip().removeprefix("|").removesuffix("|").split("|"))


def _table(lines: list[str], heading: str, columns: tuple[str, ...], *,
           exact: bool) -> tuple[dict[str, int], list[tuple[str, ...]], int]:
    """The table under the one `heading` of `lines`: where its header puts each of `columns`, its rows, each as its
    cells, and the index in `lines` of the heading that ends its section (`len(lines)` when none does). The table is
    the run of lines under the heading that start with a bar, the first of them its header; a separator row is passed
    over, and so is a row whose cell count is not its header's, unless `exact`. A ValueError when the heading is missing
    or given twice, when no table stands under it, when the header lacks one of `columns`, when a line that starts with
    a bar stands under the heading after the table has ended (a blank line inside it, or a second table), and with
    `exact` for a row of another width: a ledger caught half written, or out of its template, is no ledger, since a row
    it lost would read as a question gone."""
    starts = [n for n, line in enumerate(lines) if _words(line) == heading]
    if len(starts) != 1:
        raise ValueError(f"LEDGER.md gives the heading {heading} {len(starts)} times")
    end = next((n for n in range(starts[0] + 1, len(lines)) if lines[n].lstrip().startswith("#")), len(lines))
    section = [line.strip() for line in lines[starts[0] + 1:end]]
    rows = [n for n, line in enumerate(section) if line.startswith("|")]
    if not rows:
        raise ValueError(f"LEDGER.md has no table under {heading}")
    if rows[-1] - rows[0] + 1 != len(rows):
        raise ValueError(f"LEDGER.md's table under {heading} is broken")
    header, *body = (_cells(section[n]) for n in rows)
    names = [_words(cell) for cell in header]
    where = {name: names.index(name) for name in columns}  # a column the header lacks: list.index's ValueError
    kept = []
    for row in body:
        if all(_SEPARATOR.fullmatch(cell) for cell in row):
            continue
        if len(row) == len(header):
            kept.append(row)
        elif exact:
            raise ValueError(f"LEDGER.md has a row under {heading} of {len(row)} cells, not its header's {len(header)}")
    return where, kept, end


def parse_ledger(text: str) -> Ledger:
    """LEDGER.md's Items and Questions tables (steward/CLAUDE.md section 11), each cell as written, each column found by
    its header in any case. A ValueError when either table cannot be found (`_table`), for a Questions row whose cell
    count is not its header's, and when the template's `## Workers` heading does not follow the Questions table: the
    reader then gives no ledger, never an empty one, so that neither a malformed row nor a read cut inside the table
    withdraws a live question (§4.8). An Items row of another width only feeds the counts, and is passed over."""
    lines = text.splitlines()
    where, rows, _ = _table(lines, "## items", _ITEM_COLUMNS, exact=False)
    items = tuple(ItemRow(row[where["slug"]], row[where["owner"]], row[where["state"]], row) for row in rows)
    where, rows, end = _table(lines, "## questions", _QUESTION_COLUMNS, exact=True)
    if not any(_words(line) == "## workers" for line in lines[end:]):
        raise ValueError("LEDGER.md has no ## Workers heading after its Questions table")
    return Ledger(items, tuple(QuestionRow(*(row[where[name]] for name in _QUESTION_COLUMNS)) for row in rows))


@dataclass(frozen=True)
class Decision:
    n: int  # its D-n
    at: float  # Unix seconds, the line's stamp
    q_id: str | None  # None for `-`: a decision that answers no question, such as a worker's
    letter: str | None  # the option's letter, `drop`, or None for `-`
    option: str  # the option's text; "" when the line gives none
    who: str  # the `by:` field, as written
    who_kind: str  # `john`, `default`, `worker` or `other`
    post: str  # the DECISION post's id; `-` for none
    mail: str  # the mail's id; `-` for none


_DECISION = re.compile(r"(?P<head>D-[0-9]{1,9} .*?) \| by: (?P<who>.*) \| post: (?P<post>\S*) \| mail: (?P<mail>\S*)")
# John's relay label since S3, the one before it (C8.5) and that one's short form, each with its time after it or not.
_JOHN = re.compile(r"John, in my session \((?:pane, Discord or app, not distinguishable|pane or Discord, not "
                   r"distinguishable|pane or Discord)\)(?:[ ,].*)?")
_DEFAULT = re.compile(r"steward default(?:[ ,(].*)?")
_WORKER = re.compile(r"[^\s,]+, asserted(?:[ ,(].*)?")


def _who_kind(who: str) -> str:
    for kind, label in (("john", _JOHN), ("default", _DEFAULT), ("worker", _WORKER)):
        if label.fullmatch(who):
            return kind
    return "other"


def parse_decisions(text: str) -> list[Decision]:
    """DECISIONS.md's lines, `D-<n> <UTC> <q-id> <letter> <option text> | by: <who> | post: <id> | mail: <id>`
    (steward/CLAUDE.md section 11), in the file's order; a line out of that form, or whose stamp is no time, is passed
    over. `who_kind` is `john` for either of John's relay labels (C8.5), whatever follows it; `default` for `steward
    default`; `worker` for `<worker>, asserted`; `other` for anything else."""
    found = []
    for line in text.splitlines():
        m = _DECISION.fullmatch(line.strip())
        if m is None:
            continue
        head = m["head"].split(None, 4)
        at = _stamp_time(head[1]) if len(head) >= 4 else None
        if at is None:
            continue
        q_id, letter = (None if word == "-" else word for word in head[2:4])
        who = m["who"].strip()
        found.append(Decision(int(head[0][2:]), at, q_id, letter, head[4] if len(head) == 5 else "", who,
                              _who_kind(who), m["post"], m["mail"]))
    return found


@dataclass(frozen=True)
class StewardState:
    text_version: int | None  # the version of the steward text it read (C8.5), as steward-state.json gives it
    closed: bool  # the file holds `closed`: the topic is closed
    topic_since: float | None = None  # when the topic began, Unix seconds; None when the file gives no time
    text_ok: bool = True  # False when the steward's own CLAUDE.md is readable and has no `Text version:` line of 1+
    paused_since: float | None = None  # `paused`, S4's stamp of the pause, Unix seconds; None for no key or no time
    # The number on the steward's own `Text version:` line (C8.5), 0 for a text that can be read and has no such line;
    # None when its CLAUDE.md cannot be read, which leaves steward-state.json to decide.
    text_line: int | None = None


_DIGITS = re.compile(r"[0-9]+")
_NO_STATE = StewardState(None, False)


def _since(value: object) -> float | None:
    """Unix seconds for `topic_since` as steward-signals reads it, and for S4's `paused` (C8.5): a steward's stamp, or
    an ISO 8601 time that names its zone (`clock.zoned_seconds`); None for anything else, a time that C0.3 cannot
    carry among them."""
    if not isinstance(value, str):
        return None
    when = _stamp_time(value)
    return zoned_seconds(value) if when is None else when


def _state(text: str) -> StewardState:
    """`parse_state`'s reading, raising for a file that holds no JSON object: a ValueError, or a RecursionError for one
    nested deeper than the decoder's stack."""
    raw = json.loads(text)
    if not isinstance(raw, dict):
        raise ValueError("steward-state.json holds no JSON object")
    version = raw.get("text_version")
    if isinstance(version, str):
        version = int(version) if _DIGITS.fullmatch(version) else None
    elif isinstance(version, bool) or not isinstance(version, int):
        version = None
    return StewardState(version, "closed" in raw, _since(raw.get("topic_since")),
                        paused_since=_since(raw.get("paused")))


def parse_state(text: str) -> StewardState:
    """steward-state.json (steward/CLAUDE.md section 11): `text_version` as an integer, from a JSON integer or a string
    of ASCII digits, else None; `closed` when the key is there, whatever it holds; `topic_since` and `paused`, each in
    Unix seconds when it holds a time (`_since`). A file that holds no JSON object reads as a state with none of them,
    which is not ready."""
    try:
        return _state(text)
    except (ValueError, RecursionError):
        return _NO_STATE


def ready(state: StewardState) -> bool:
    """Whether the steward takes answers from the app (C8.5): a `text_version` of 1 or more, its own text carrying its
    version line (`text_ok`), and no `closed`."""
    return state.text_version is not None and state.text_version >= 1 and state.text_ok and not state.closed


# The version of the steward's text that brings S1, the question records, with S4 (C8.11, "The text version"; CC-165).
# Version 2 is agent-mail's host-routing revision, which brings neither: a steward at 2 writes no record.
S1_TEXT_VERSION = 3


def read_s1(state: StewardState) -> bool:
    """Whether the steward has read S1, the text's version 3 (C8.11, "The text version"): a `text_version` of 3 or
    more, and on its own text a `Text version:` line of 3 or more, by C8.5's mechanism, so that a text that cannot be
    read (`text_line` None) leaves steward-state.json to decide. A steward at version 2, the host-routing revision of
    the text, has not read it and keeps no record, whatever lies in its `questions/`. The decision-89 signal counts a
    steward's lines only from version 3 on (`agent_inbox.stewardlines`); answers need version 1 alone (`ready`), and a
    closed topic is no part of it."""
    return (state.text_version is not None and state.text_version >= S1_TEXT_VERSION
            and (state.text_line is None or state.text_line >= S1_TEXT_VERSION))


@dataclass(frozen=True)
class QLine:
    q_id: str
    text: str
    options: tuple[tuple[str, str], ...]  # (letter, words), from A on
    still_open: bool  # the line's 4-hour form, `still open 4h`


_Q_LINE = re.compile(r"Q (?P<q>[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5})(?P<still> still open 4h)?: (?P<text>.+): "
                     r"(?P<opts>A .+)\?")
_NEXT_OPTION = re.compile(r", (?=[B-D] )")


def parse_q_line(line: str) -> QLine | None:
    """The question line a steward's turn ends with (steward/CLAUDE.md section 9), `Q <q-id>: <text>: A <x>, B <y>?`, or
    its 4-hour form `Q <q-id> still open 4h: ...`, the white space around the line aside. The text is greedy, so the
    last `: A ` starts the options, which split at each `, ` before `B `, `C ` or `D `. None for any other line, and for
    one whose letters do not run from A in order or one of whose options has no words."""
    m = _Q_LINE.fullmatch(line.strip())
    if m is None:
        return None
    options = tuple((part[0], part[2:].strip()) for part in _NEXT_OPTION.split(m["opts"]))
    if [letter for letter, _ in options] != list("ABCD"[:len(options)]) or not all(words for _, words in options):
        return None
    return QLine(m["q"], m["text"], options, m["still"] is not None)


_FULL = re.compile(r"[0-9]{8}T[0-9]{6}Z")
_ISO_MINUTE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2})Z")
_HHMM = re.compile(r"([0-9]{2}):([0-9]{2})Z")


def _deadline(word: str, ref: float) -> float | None:
    """The time `word` names when it is a stamp a `default by` cell may hold, else None: `YYYYMMDDTHHMMSSZ` and
    `YYYY-MM-DDTHH:MMZ` are their own times, when C0.3 can carry them (`clock.carried`), and `HH:MMZ` is the first UTC
    instant with that time at or after `ref`."""
    try:
        if _FULL.fullmatch(word):
            return _stamp_time(word)
        if m := _ISO_MINUTE.fullmatch(word):
            return carried(datetime(*(int(part) for part in m.groups()), tzinfo=UTC).timestamp())
        if m := _HHMM.fullmatch(word):
            start = datetime.fromtimestamp(ref, UTC)
            at = datetime.combine(start.date(), time(int(m[1]), int(m[2])), UTC)
            return (at if at >= start else at + timedelta(days=1)).timestamp()
    except ValueError:  # a date or a time that does not exist
        return None
    return None


def parse_default_by(cell: str, ref: float) -> tuple[str | None, str | None, float | None]:
    """A Questions row's `default by` cell: (the default's words, the stamp as written, the deadline). The stamp is the
    cell's first word that is one (`_deadline`, `HH:MMZ` counted from `ref`, the item's `since`); the words are the
    others, less a `by` just before the stamp, or None when none is left. A cell with no stamp is its words alone, and
    `-`, which a steward writes for nothing, is (None, None, None)."""
    words = cell.split()
    if words in ([], ["-"]):
        return None, None, None
    for n, word in enumerate(words):
        deadline = _deadline(word, ref)
        if deadline is not None:
            before = words[:n - 1] if n and words[n - 1] == "by" else words[:n]
            return " ".join(before + words[n + 1:]) or None, word, deadline
    return " ".join(words), None, None


_APPLIED = re.compile(r"applied ([a-z0-9-]+-[0-9]+) ([A-Z]|drop) at ([0-2][0-9]:[0-5][0-9])Z")
_CLOSED = re.compile(r"closed ([a-z0-9-]+-[0-9]+) (D-[0-9]+), nothing applied")


def parse_receipt(text: str) -> tuple[str, str, str | None, str | None] | None:
    """The steward's receipt in its reply (C8.5), on whichever line it stands, the white space around that line aside:
    `("applied", q_id, letter, "HH:MM")` for `applied <q-id> <letter> at <HH:MM>Z`, or `("closed", q_id, None, "D-<n>")`
    for S2's `closed <q-id> D-<n>, nothing applied`; the first line that is either, or None. A steward with another
    question open ends its turn with that question's line, so the reply as a whole is never the receipt."""
    for line in text.splitlines():
        line = line.strip()
        if m := _APPLIED.fullmatch(line):
            return "applied", m[1], m[2], m[3]
        if m := _CLOSED.fullmatch(line):
            return "closed", m[1], None, m[2]
    return None


# TOPIC.md's heading, `# +<channel>`: an agent-mail name, at most 64 characters, with no `--` and no `-` last.
_HEADING = re.compile(r"# \+([a-z0-9](?:[a-z0-9.]|-(?!-)){0,63})")
_VERSION_LINE = re.compile(r"Text version: ([0-9]{1,9})")


@dataclass(frozen=True)
class Member:
    name: str  # an agent-mail name
    host: str
    harness: str


_MEMBER_COLUMNS = ("name", "host", "harness")  # Member's order


def parse_topic(text: str) -> tuple[str | None, str | None, tuple[Member, ...]]:
    """TOPIC.md (steward/CLAUDE.md section 3), as (channel, purpose, members). The channel is the one its first line
    names, `# +nix-config`, or None when it names none. The purpose is the text under its one `## Purpose` heading up
    to the next line that starts a heading, as `_table` ends a section, its lines as written and the blank ones at
    either end removed; None when the heading is missing or given twice, or when nothing but blank lines stands under
    it. The members are the rows of the one table under `## Members`, by its header's `name`, `host` and `harness`,
    each cell as written and a row of another width passed over; () when `_table` finds no such table."""
    m = _HEADING.fullmatch(text.partition("\n")[0].strip())
    channel = m[1] if m and not m[1].endswith("-") else None
    lines = text.splitlines()
    purpose = None
    starts = [n for n, line in enumerate(lines) if _words(line) == "## purpose"]
    if len(starts) == 1:
        end = next((n for n in range(starts[0] + 1, len(lines)) if lines[n].lstrip().startswith("#")), len(lines))
        under = lines[starts[0] + 1:end]
        while under and not under[0].strip():
            del under[0]
        while under and not under[-1].strip():
            del under[-1]
        purpose = "\n".join(under) or None
    try:
        where, rows, _ = _table(lines, "## members", _MEMBER_COLUMNS, exact=False)
    except ValueError:  # no one heading, no table under it, a header without the three columns, or a broken table
        return channel, purpose, ()
    return channel, purpose, tuple(Member(*(row[where[name]] for name in _MEMBER_COLUMNS)) for row in rows)


def _text_version(text: str) -> int | None:
    """The number on the steward text's first `Text version:` line, a line that holds nothing else, as steward-signals
    pins it; None when it has none."""
    for line in text.splitlines():
        if m := _VERSION_LINE.fullmatch(line):
            return int(m[1])
    return None


@dataclass(frozen=True)
class StewardFiles:
    name: str  # the directory's name, `nix-steward`
    dir: Path
    channel: str | None  # TOPIC.md's heading while the topic is open; None while it is closed, or with no heading
    status: StewardStatus | None
    status_mtime: float | None  # STATUS's mtime, Unix seconds; None when there was no regular file to read
    ledger: Ledger | None  # None when LEDGER.md is missing, cannot be read or is out of form; never an empty Ledger
    decisions: tuple[Decision, ...]  # the topic's own: those stamped at or after its topic_since
    # text_ok False when the steward's own text has no version line of 1 or more; text_line that line's number
    state: StewardState
    purpose: str | None = None  # TOPIC.md's purpose as written, kept while the topic is closed; None when it has none
    members: tuple[Member, ...] = ()  # TOPIC.md's Members rows as written, kept while the topic is closed
    # the valid question records of the current topic, open and closed, by q-id in their files' name order (C8.11)
    records: dict[str, Record] = field(default_factory=dict)


_NO_TOPIC: tuple[None, None, tuple[Member, ...]] = (None, None, ())  # a TOPIC.md that is missing or cannot be read
_UNREAD = object()  # what StewardReader._read gives for a file it could not read, decode or parse
_Stamps = dict[Path, tuple[tuple[int, int], Any]]  # each file's stamp and the parse it gave
_RECORD_SUFFIX = ".json"  # a question record's name is its q-id and this
_NOT_REGULAR = -1  # in a stamp, the size of a record's path that holds no regular file: no file's own


def _read_regular(path: Path, known: tuple[int, int] | None,
                  most: int | None = None) -> tuple[tuple[int, int], bytes | None]:
    """The stamp of the regular file at `path`, its `(st_mtime_ns, st_size)` taken from the handle before the read, and
    its bytes, or None for them when the stamp is `known`. With `most`, the read stops one byte past it: a file of more
    than `most` bytes gives its first `most + 1`, which is how its reader knows it for a longer one. An OSError when
    there is no file to open and for one that is not a regular file: a FIFO is opened without waiting for a writer and
    never read, so a stray one cannot hold up a scan."""
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise OSError(f"{path.name} is not a regular file")
        stamp = (info.st_mtime_ns, info.st_size)
        if stamp == known:
            return stamp, None
        chunks, left = [], None if most is None else most + 1
        while chunk := os.read(fd, 1 << 16 if left is None else min(1 << 16, left)):
            chunks.append(chunk)
            if left is not None:
                left -= len(chunk)
        return stamp, b"".join(chunks)
    finally:
        os.close(fd)


DIGEST_READ_MOST = 1 << 20  # the bytes of DIGEST.md one read takes; whoever serves it cuts it to its own cap (CC-24)


@dataclass(frozen=True)
class Digest:
    text: str  # as written; whoever serves it sanitizes and cuts it
    mtime: float  # DIGEST.md's mtime, Unix seconds
    whole: bool  # False when the file is longer than DIGEST_READ_MOST bytes, and `text` only its start


def read_digest(steward_dir: Path) -> Digest | None:
    """The DIGEST.md of the steward whose directory is `steward_dir`, read now and never by a scan (C3.7): its first
    DIGEST_READ_MOST bytes at most, opened as `_read_regular` opens every file, so that a FIFO is never waited on. Where
    the file is longer, the one to three bytes at the read's end that begin a character the bound cut are left out, so
    that a long digest in any script is read. None when there is no regular file to read, and when its bytes are not
    UTF-8 anywhere else: a character cut short by the end of a file within the bound is no text."""
    try:
        stamp, data = _read_regular(steward_dir / "DIGEST.md", None, most=DIGEST_READ_MOST)
    except OSError:
        return None
    if data is None:  # never: with no known stamp to match, the bytes are always read
        return None
    whole = len(data) <= DIGEST_READ_MOST
    try:  # told that more follows, the decoder keeps back a character unfinished at the end, and raises for no other
        text = codecs.getincrementaldecoder("utf-8")().decode(data[:DIGEST_READ_MOST], final=whole)
    except UnicodeDecodeError:
        return None
    return Digest(text, stamp[0] / 1_000_000_000, whole)


class StewardReader:
    """The stewards under `conductor_dir`, each a directory named `*-steward`, read by `scan`. A file is read again only
    when its stamp, `(st_mtime_ns, st_size)`, moves; a file that could not be read, decoded or parsed records no stamp,
    so the next scan reads it again, but for a question record, whose failure is what its stamp keeps, so that a
    malformed record is read and logged once for each stamp (`_record`). A scan reads, never waits, and keeps the
    stamps it finds in a dict of its own, which becomes the cache once it ends, so that scans that overlap, as from an
    executor's threads, each leave a cache of their own reads whole."""

    def __init__(self, conductor_dir: Path) -> None:
        self._dir = conductor_dir
        self._names: list[str] = []  # the stewards of the last listing that worked
        self._cache: _Stamps = {}  # what the last scan to end read

    def scan(self) -> dict[str, StewardFiles]:
        """Every steward's files, by its directory's name, in name order. When the conductor directory cannot be listed,
        the stewards of the last listing are read again, as their files allow, so that a failed listing withdraws no
        steward; a reader that has never listed one has none."""
        try:
            with os.scandir(self._dir) as entries:
                self._names = sorted(entry.name for entry in entries
                                     if entry.name.endswith("-steward") and entry.is_dir())
        except OSError:
            pass
        names = self._names
        kept: _Stamps = {}  # this scan's stamps, the cache once it ends
        found = {name: self._steward(self._dir / name, kept) for name in names}
        self._cache = kept
        return found

    def _read(self, path: Path, parse: Callable[[str], Any], kept: _Stamps, *,
              keep_last_good: bool = False) -> tuple[float | None, Any]:
        """(the file's mtime, `parse` of its text), the last parse standing while the file's stamp has not moved, and
        the stamp and the parse it gives recorded in `kept`, this scan's. (None, _UNREAD) when there is no regular file
        to open and read. For one whose text could not be decoded or parsed, its mtime and _UNREAD, or with
        `keep_last_good` its last good parse when there is one (C8.5)."""
        known = self._cache.get(path)
        try:
            stamp, data = _read_regular(path, known[0] if known else None)
        except OSError:
            return None, _UNREAD
        mtime = stamp[0] / 1_000_000_000
        if data is None:
            kept[path] = known
            return mtime, known[1]
        try:
            value = parse(data.decode("utf-8"))
        except (ValueError, RecursionError):  # bytes that are no text, or a file out of its form
            if keep_last_good and known is not None:
                kept[path] = known
                return mtime, known[1]
            return mtime, _UNREAD
        kept[path] = (stamp, value)
        return mtime, value

    def _steward(self, path: Path, kept: _Stamps) -> StewardFiles:
        """One steward's files, read into `kept`, this scan's stamps. TOPIC.md is read once, for its channel, its
        purpose and its members (`parse_topic`): one that cannot be read or decoded gives none of them, and a closed
        topic keeps its purpose and its members and has no channel. The state is steward-state.json's, its last good
        read kept through a read that does not parse (C8.5); its `text_ok` is False when the steward's own CLAUDE.md,
        read through its link, has no `Text version:` line of 1 or more, since that steward reads a text without S2 and
        S3, while its `text_version` stays as steward-state.json gives it; a CLAUDE.md that cannot be read leaves the
        state to decide. Its `text_line` is the number on that line, by which `read_s1` knows a text with S1 (3 or
        more): 0 for a text that has none, and None for one that cannot be read. DECISIONS.md is kept from topic to
        topic while q-ids start again at 1, so the lines stamped before `topic_since` are another topic's and are left
        out, as the question records opened before it are (`_records`)."""
        status_mtime, status = self._read(path / "STATUS", parse_status, kept)
        _, topic = self._read(path / "TOPIC.md", parse_topic, kept)
        _, ledger = self._read(path / "LEDGER.md", parse_ledger, kept)
        _, decisions = self._read(path / "DECISIONS.md", lambda text: tuple(parse_decisions(text)), kept)
        _, state = self._read(path / "steward-state.json", _state, kept, keep_last_good=True)
        _, version = self._read(path / "CLAUDE.md", _text_version, kept)
        if state is _UNREAD:
            state = _NO_STATE
        if version is not _UNREAD:  # a text that was read: its line's number, 0 for a text with none
            state = replace(state, text_ok=(version or 0) >= 1, text_line=version or 0)
        if decisions is _UNREAD:
            decisions = ()
        elif state.topic_since is not None:
            decisions = tuple(decision for decision in decisions if decision.at >= state.topic_since)
        channel, purpose, members = _NO_TOPIC if topic is _UNREAD else topic
        return StewardFiles(path.name, path, None if state.closed else channel,
                            None if status is _UNREAD else status, status_mtime,
                            None if ledger is _UNREAD else ledger, decisions, state, purpose, members,
                            self._records(path, kept, state.topic_since))

    def _records(self, path: Path, kept: _Stamps, topic_since: float | None) -> dict[str, Record]:
        """The valid question records of the current topic of the steward at `path`, open and closed, by q-id (C8.11),
        read into `kept`. Of `questions/` the names that are a q-id and `.json` are read, in name order and
        MAX_FILES of them at most; every other name is passed over, the temporary ones among them, and a directory
        that is missing or cannot be listed holds none. A record is the current topic's only while `topic_since` is a
        time and its `opened` is at or after it, as a line of DECISIONS.md is (C8.5): q-ids start again at 1 with each
        topic. A file that is malformed, or another topic's, is no record."""
        from agent_inbox.readers.questionrecords import MAX_FILES, Record  # its module reads this one: it comes in here
        try:
            names = os.listdir(path / "questions")
        except OSError:
            return {}
        names = sorted(name for name in names if name.endswith(_RECORD_SUFFIX)
                       and ids.QID.fullmatch(name.removesuffix(_RECORD_SUFFIX)))
        found = {}
        for name in names[:MAX_FILES]:
            q_id = name.removesuffix(_RECORD_SUFFIX)
            record = self._record(path / "questions" / name, path.name, q_id, kept)
            if isinstance(record, Record) and topic_since is not None and record.opened >= topic_since:
                found[q_id] = record
        return found

    def _record(self, path: Path, steward: str, q_id: str, kept: _Stamps) -> Record | str | None:
        """The question record at `path`, the file of question `q_id` in the directory of the steward `steward`: its
        Record, or the name of its first failure (`questionrecords.failure`), or None for a file that is gone or that
        could not be opened and read, which records no stamp and is read again by the next scan. Either of the first
        two stands while the file's stamp has not moved, and is kept for that stamp in `kept`, this scan's. A file
        whose stamp is new and that fails is logged once, `steward.record_malformed`, by the steward, the q-id that
        its name gives and the failure's name, one of a fixed list: nothing the file says is logged (C8.11). A path
        that holds no regular file, a directory or a FIFO, fails as `file`, as a file of more than MAX_BYTES bytes
        does; its stamp is its mtime with _NOT_REGULAR for a size."""
        from agent_inbox.readers.questionrecords import MAX_BYTES, failure, parse  # its module reads this one
        known = self._cache.get(path)
        try:
            stamp, data = _read_regular(path, known[0] if known else None, most=MAX_BYTES)
        except OSError:
            try:
                info = os.stat(path)
            except OSError:
                return None
            if stat.S_ISREG(info.st_mode):  # a regular file that could not be opened or read, or one just put there
                return None
            stamp, data = (info.st_mtime_ns, _NOT_REGULAR), None
            if known is None or known[0] != stamp:
                known = (stamp, "file")
                log_event("steward.record_malformed", steward=steward, q=q_id, field="file")
        if data is None:
            kept[path] = known
            return known[1]
        title = "conductor-" + steward  # the steward's session title, which its records name (C8.11)
        failed = failure(data, q_id, title)
        if failed is not None:
            log_event("steward.record_malformed", steward=steward, q=q_id, field=failed)
        kept[path] = (stamp, failed or parse(data, q_id, title, stamp[0] / 1_000_000_000))
        return kept[path][1]
