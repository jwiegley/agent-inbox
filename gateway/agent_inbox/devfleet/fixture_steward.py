"""The fixture steward's answers (Task 11; the coordinator's ruling 9 of phase 2): what the development fleet's steward,
`conductor-dev-steward`, replies to a message, in steward/CLAUDE.md's grammar, and what it writes to its files, as
`fleet._steward_files` laid them out, so that the gateway's steward reader and receipt parser read it as a real one.
Its question is one, asked under an id at a time: dev-1, which the fleet's files ask, and then, each time `ask` has it
ask again (`dev-fleet ask`; C4.6), dev-<n>, n one more than the highest it has asked. Whatever the id, its options are
A, `pin 24.11`, and B, `follow unstable`. A question's decision takes the number after the highest that DECISIONS.md
holds, which the fleet writes with two decisions already in it, and the question is decided once a line of that file
names it as its question. It has read S1 (contracts C8.11): each question has its record, `questions/<q>.json`
(`record`), dev-1's written by the fleet and any later one by `ask`, and the steward rewrites a question's record
closed in the call that appends that question's line, a letter's or a drop's. Which question is open it reads from
its records (`open_question`), and from the constant Q_ID only where it has no record at all. It uses the standard
library alone."""
import json
import os
import re
import time
from pathlib import Path

from agent_inbox.devfleet.talkback import replace_text

Q_PREFIX = "dev-"  # its questions' ids are this and a number, from 1 (TOPIC.md's `Question prefix: dev`)
Q_ID = f"{Q_PREFIX}1"  # the question that the fleet's files ask
ITEM = "dev-pin"
ASK = "pin the fixture fleet's nixpkgs"  # what it asks, under every id: the line's text, the row's summary
OPTIONS = {"A": "pin 24.11", "B": "follow unstable"}
CONSEQUENCES = {"A": "the fixture lock stays on 24.11", "B": "the fixture lock moves every week"}
ASKED_BY = "dev-worker"  # the member who asked: the record's `asked_by`, the row's `from`
CHANNEL = "dev-fleet"  # its topic's channel
DROP_DEFAULT = "hold"  # what applies when a question is dropped: a drop's line's text (steward/CLAUDE.md section 10)
JOHN = "John, in my session (pane, Discord or app, not distinguishable)"  # the relay label of an answer John gave
NOTED_CHARS = 60

# Each read case-insensitively against the whole text, its white space around it aside: a question's id and then a
# word. A letter may be followed by a condition, after any character that is neither a letter nor a digit.
_Q = rf"({re.escape(Q_PREFIX)}[1-9][0-9]*)"
_LETTER = re.compile(rf"{_Q}\s+([ab])(?:[^a-z0-9].*)?", re.IGNORECASE | re.DOTALL)
_MORE = re.compile(rf"{_Q}\s+more", re.IGNORECASE)
_DROP = re.compile(rf"{_Q}\s+drop", re.IGNORECASE)
_DIGEST = re.compile("digest", re.IGNORECASE)
_NUMBER = re.compile(r"^D-([0-9]+) ", re.MULTILINE)  # a decision's line in DECISIONS.md, by its number
_RECORD = re.compile(rf"{re.escape(Q_PREFIX)}([1-9][0-9]*)\.json")  # a record's name, by its question's number
_WAITING = re.compile(r"\bwaiting-john=[0-9]+")


class StillOpen(Exception):
    """`ask` while a question of the steward's is open: nothing was asked, and nothing written."""


def line(q: str) -> str:
    """The line that the steward's turn ends with while it asks `q` (steward/CLAUDE.md section 9), which is the
    record's `line`: for dev-1, the pane's own (`panes.STEWARD_LINE`)."""
    return f"Q {q}: {ASK}: " + ", ".join(f"{letter} {text}" for letter, text in OPTIONS.items()) + "?"


def record(q: str, opened: str, steward: str) -> dict:
    """The record of the question `q` (C8.11; C4.6's "A record."), as the steward whose session's title is `steward`
    writes it when it asks at the stamp `opened`: its line, a consequence for each option, A recommended, dev-pin the
    item it blocks, no default, and open. Every question's record has this form, whatever its id."""
    return {"v": 1, "q": q, "steward": steward, "channel": CHANNEL, "opened": opened, "line": line(q), "ask": ASK,
            "options": [{"letter": letter, "text": text, "consequence": CONSEQUENCES[letter]}
                        for letter, text in OPTIONS.items()],
            "recommended": "A", "default": None, "blocks": [ITEM], "protected": False, "time_sensitive": False,
            "asked_by": ASKED_BY, "refs": [], "state": "open", "closed": None}


def open_question(steward_dir: Path) -> str | None:
    """The id of the steward's open question, None when none is open: the last it asked (`_last_asked`), while no line
    of DECISIONS.md names it as its question and its record does not read closed. A record that cannot be read as a
    JSON object, none at all or one broken by hand, closes nothing: such a question is open until a line decides it,
    as dev-1 was before the steward kept a record."""
    q = _last_asked(steward_dir)
    if _decision(steward_dir, q) is not None:
        return None
    kept = _read_record(steward_dir, q)
    return q if kept is None or kept.get("state") == "open" else None


def ask(steward_dir: Path, now: float) -> str:
    """The steward asks its question again at `now`, under the next id, which is returned: `dev-<n>`, n one more
    than the highest it has asked (`_asked`). Its files are then those of a steward that asks it: the question's
    record, opened now, made first, so that the gateway never reads the row without it; in LEDGER.md its Questions
    row at John's rung and dev-pin's Items row waiting on John and on it; STATUS restamped with one waiting on John;
    and steward-state.json's `next_q` the number after it, every other key kept, where the file holds a JSON object.
    The response that asks it is the session's to say (`fleet.ask`). StillOpen, with nothing written, while a
    question of the steward's is open (`open_question`): it is never replaced, and its id never given as a new one."""
    if open_question(steward_dir) is not None:
        raise StillOpen
    n = max(_asked(steward_dir)) + 1
    q, stamp = f"{Q_PREFIX}{n}", _stamp(now)
    ledger = steward_dir / "LEDGER.md"
    asked = _asked_ledger(ledger.read_text(encoding="utf-8"), q, time.strftime("%H:%MZ", time.gmtime(now)))
    questions = steward_dir / "questions"
    questions.mkdir(mode=0o700, exist_ok=True)
    replace_text(questions / f"{q}.json", json.dumps(record(q, stamp, f"conductor-{steward_dir.name}")) + "\n")
    replace_text(ledger, asked)
    _restamp(steward_dir, stamp, waiting=1)
    state = steward_dir / "steward-state.json"
    try:
        held = json.loads(state.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        held = None
    if isinstance(held, dict):
        replace_text(state, json.dumps({**held, "next_q": n + 1}) + "\n")
    return q


def respond(steward_dir: Path, text: str, now: float) -> str:
    """The steward's reply to `text` at `now`, with what the reply says it did written to its files in `steward_dir`:
    a letter of its open question applied once, and of a question that a line of DECISIONS.md names as its question
    closed with nothing applied, by that line's number; `more`, of a question it has asked, and `digest`, of the last
    it asked, answered and nothing written; `drop`, of a question it has asked, the question's row removed, and, while
    no line has decided the question, the drop's own line appended, its letter `drop` and its text the default that
    applies, with the record closed by it; and anything else noted and nothing written, a word of a question it never
    asked among it."""
    said = text.strip()
    if m := _LETTER.fullmatch(said):
        q = m[1].lower()
        decided = _decision(steward_dir, q)
        if decided is not None:
            return f"closed {q} D-{decided}, nothing applied"
        if q == open_question(steward_dir):
            return _apply(steward_dir, q, m[2].upper(), now)
    elif (m := _MORE.fullmatch(said)) and _has_asked(steward_dir, m[1].lower()):
        return f"{m[1].lower()}: pinning 24.11 freezes the fixture lock; following unstable moves it weekly."
    elif _DIGEST.fullmatch(said):
        q = _last_asked(steward_dir)
        decided = _decision(steward_dir, q)
        return f"Digest: one item, {ITEM}, " + (f"waits on {q}." if decided is None else f"is settled by D-{decided}.")
    elif (m := _DROP.fullmatch(said)) and _has_asked(steward_dir, m[1].lower()):
        q = m[1].lower()
        if _decision(steward_dir, q) is None:
            _decide(steward_dir, q, _stamp(now), "drop", DROP_DEFAULT, how="drop", letter=None)
        _rewrite_ledger(steward_dir, q, item_state=None)
        return f"dropped {q}: {ITEM} follows its default."
    return f"Noted: {said[:NOTED_CHARS]}."


def _asked(steward_dir: Path) -> set[int]:
    """The numbers of the questions that the steward has asked: Q_ID's, which the fleet's files ask whether or not
    its record stands, and that of each record in `questions/`, by the record's name, whatever the file holds."""
    try:
        names = [entry.name for entry in (steward_dir / "questions").iterdir()]
    except OSError:
        names = []
    return {int(Q_ID.removeprefix(Q_PREFIX)), *(int(m[1]) for name in names if (m := _RECORD.fullmatch(name)))}


def _has_asked(steward_dir: Path, q: str) -> bool:
    return int(q.removeprefix(Q_PREFIX)) in _asked(steward_dir)


def _last_asked(steward_dir: Path) -> str:
    """The id of the question that the steward asked last, the highest of `_asked`: the one that can be open."""
    return f"{Q_PREFIX}{max(_asked(steward_dir))}"


def _decision(steward_dir: Path, q: str) -> str | None:
    """The number of the line of DECISIONS.md that decided `q`, None while none has: `q`'s own line there, `D-<n>
    <UTC> <q> ...`, the question its third word (steward/CLAUDE.md section 11). A line that only speaks of `q`, its
    question another's or none, decides nothing."""
    decided = re.search(rf"^D-([0-9]+) \S+ {re.escape(q)} ", (steward_dir / "DECISIONS.md").read_text(encoding="utf-8"),
                        re.MULTILINE)
    return None if decided is None else decided[1]


def _read_record(steward_dir: Path, q: str) -> dict | None:
    """`q`'s record as it stands, None for one that cannot be read as a JSON object: it cannot be opened, is not
    UTF-8, is no JSON, or is JSON and no object."""
    try:
        kept = json.loads((steward_dir / "questions" / f"{q}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):  # no file, or one not to be read; ValueError: not UTF-8, or no JSON
        return None
    return kept if isinstance(kept, dict) else None


def _stamp(now: float) -> str:
    """A steward's stamp of `now`, `date -u +%Y%m%dT%H%M%SZ`."""
    return time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))


def _decide(steward_dir: Path, q: str, stamp: str, word: str, text: str, *, how: str, letter: str | None) -> None:
    """`q` decided at `stamp`: its line appended to DECISIONS.md, `D-<n> <stamp> <q> <word> <text>` by John, numbered
    after the highest `D-<n>` the file holds (D-1 over a file that holds none), and in the same call its record
    closed by that line, `how` and `letter` as C8.11 gives a record's `closed`, where there is a record to close
    (`_close_record`)."""
    decisions = steward_dir / "DECISIONS.md"
    n = max((int(number) for number in _NUMBER.findall(decisions.read_text(encoding="utf-8"))), default=0) + 1
    with decisions.open("a", encoding="utf-8") as f:
        f.write(f"D-{n} {stamp} {q} {word} {text} | by: {JOHN} | post: - | mail: -\n")
    _close_record(steward_dir, q, {"at": stamp, "how": how, "letter": letter, "decision": f"D-{n}"})


def _close_record(steward_dir: Path, q: str, closed: dict) -> None:
    """`q`'s record rewritten with `state` `closed` and `closed`, every other key as it stands: written whole to
    `questions/.<q>.json.tmp` and renamed into place, as a steward writes one (C8.11), so that a reader never meets
    half of it. A steward's files with no record, as a fleet written before the steward read S1 left them, gain
    none; and a record that cannot be read as a JSON object, one broken by hand (`_read_record`), is left as it
    stands, so that the decision's line is never left without the ledger and STATUS that follow it. A record that is
    an object is closed whatever its fields say."""
    kept = _read_record(steward_dir, q)
    if kept is None:
        return
    path = steward_dir / "questions" / f"{q}.json"
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_text(json.dumps({**kept, "state": "closed", "closed": closed}) + "\n", encoding="utf-8")
    temp.chmod(0o600)
    os.replace(temp, path)


def _apply(steward_dir: Path, q: str, letter: str, now: float) -> str:
    """The letter applied to `q`: its line appended to DECISIONS.md and the record closed by it (`_decide`), the
    question's row removed and the item active, and STATUS restamped with nothing waiting on John."""
    stamp = _stamp(now)
    _decide(steward_dir, q, stamp, letter, OPTIONS[letter], how="john", letter=letter)
    _rewrite_ledger(steward_dir, q, item_state="active")
    _restamp(steward_dir, stamp, waiting=0)
    return f"applied {q} {letter} at {time.strftime('%H:%M', time.gmtime(now))}Z"


def _restamp(steward_dir: Path, stamp: str, *, waiting: int) -> None:
    """STATUS with its first line stamped `stamp` and `waiting` waiting on John, every other field and line kept."""
    status = steward_dir / "STATUS"
    first, _, rest = status.read_text(encoding="utf-8").partition("\n")
    _, _, fields = first.partition(" ")
    replace_text(status, f"{stamp} {_WAITING.sub(f'waiting-john={waiting}', fields)}\n{rest}")


def _rewrite_ledger(steward_dir: Path, q: str, *, item_state: str | None) -> None:
    """LEDGER.md without `q`'s Questions row, and with dev-pin's Items row in `item_state` when one is given."""
    ledger = steward_dir / "LEDGER.md"
    lines = []
    for row in ledger.read_text(encoding="utf-8").splitlines(keepends=True):
        cells = row.split("|")
        if len(cells) > 2 and cells[1].strip() == q:
            continue
        if item_state is not None and len(cells) > 7 and cells[1].strip() == ITEM:
            cells[6] = f" {item_state} "  # the Items table's `state`, its sixth column
            row = "|".join(cells)
        lines.append(row)
    replace_text(ledger, "".join(lines))


def _asked_ledger(ledger: str, q: str, hhmm: str) -> str:
    """The text of LEDGER.md, `ledger`, once the steward asks `q` at `hhmm`: `q`'s row the last of the Questions
    table, asked by dev-worker, not protected, at John's rung, with no default, as dev-1's was written; and dev-pin's
    Items row `waiting-john`, waiting on John and on `q`. A ledger with no Questions table gains no row."""
    lines = ledger.splitlines(keepends=True)
    for n, row in enumerate(lines):
        cells = row.split("|")
        if len(cells) > 10 and cells[1].strip() == ITEM:
            cells[6], cells[9] = " waiting-john ", f" John, {q} "  # the Items table's `state` and `waiting on`
            lines[n] = "|".join(cells)
    try:
        after = lines.index("## Questions\n") + 1
    except ValueError:
        return "".join(lines)
    while after < len(lines) and lines[after].startswith("|"):
        after += 1
    lines.insert(after, f"| {q} | {ASKED_BY} | no | {hhmm} | john | - | {ASK} | - |\n")
    return "".join(lines)
