"""The fixture steward's answers (Task 11; the coordinator's ruling 9 of phase 2): what the development fleet's steward,
`conductor-dev-steward`, replies to a message, in steward/CLAUDE.md's grammar, and what it writes to its files, as
`fleet._steward_files` laid them out, so that the gateway's steward reader and receipt parser read it as a real one.
Its one question is dev-1, whose options are A, `pin 24.11`, and B, `follow unstable`. Its decision of dev-1 takes the
number after the highest that DECISIONS.md holds, which the fleet writes with two decisions already in it, and dev-1 is
decided once a line of that file names it as its question. It has read S1 (contracts C8.11): the fleet writes dev-1's
record, `questions/dev-1.json`, and the steward rewrites it closed in the call that appends dev-1's line, a letter's or
a drop's. It uses the standard library alone."""
import json
import os
import re
import time
from pathlib import Path

from agent_inbox.devfleet.talkback import replace_text

Q_ID = "dev-1"
ITEM = "dev-pin"
OPTIONS = {"A": "pin 24.11", "B": "follow unstable"}
DROP_DEFAULT = "hold"  # what applies when dev-1 is dropped: the text of a drop's line (steward/CLAUDE.md section 10)
JOHN = "John, in my session (pane, Discord or app, not distinguishable)"  # the relay label of an answer John gave
NOTED_CHARS = 60

# Each read case-insensitively against the whole text, its white space around it aside. A letter may be followed by a
# condition, after any character that is neither a letter nor a digit.
_LETTER = re.compile(rf"{Q_ID}\s+([ab])(?:[^a-z0-9].*)?", re.IGNORECASE | re.DOTALL)
_MORE = re.compile(rf"{Q_ID}\s+more", re.IGNORECASE)
_DROP = re.compile(rf"{Q_ID}\s+drop", re.IGNORECASE)
_DIGEST = re.compile("digest", re.IGNORECASE)
_NUMBER = re.compile(r"^D-([0-9]+) ", re.MULTILINE)  # a decision's line in DECISIONS.md, by its number
# dev-1's own line there: `D-<n> <UTC> dev-1 ...`, the question its third word (steward/CLAUDE.md section 11)
_DECIDED = re.compile(rf"^D-([0-9]+) \S+ {Q_ID} ", re.MULTILINE)
_WAITING = re.compile(r"\bwaiting-john=[0-9]+")


def respond(steward_dir: Path, text: str, now: float) -> str:
    """The steward's reply to `text` at `now`, with what the reply says it did written to its files in `steward_dir`:
    a letter of dev-1 applied once, and closed with nothing applied once a line of DECISIONS.md names dev-1 as its
    question, by that line's number; `more`, `digest` and anything else answered and nothing written; `drop` the
    question's row removed, and, while no line has decided dev-1, the drop's own line appended, its letter `drop` and
    its text the default that applies, with the record closed by it."""
    said = text.strip()
    decided = _DECIDED.search((steward_dir / "DECISIONS.md").read_text(encoding="utf-8"))
    if m := _LETTER.fullmatch(said):
        if decided:
            return f"closed {Q_ID} D-{decided[1]}, nothing applied"
        return _apply(steward_dir, m[1].upper(), now)
    if _MORE.fullmatch(said):
        return f"{Q_ID}: pinning 24.11 freezes the fixture lock; following unstable moves it weekly."
    if _DIGEST.fullmatch(said):
        return f"Digest: one item, {ITEM}, " + (f"is settled by D-{decided[1]}." if decided else f"waits on {Q_ID}.")
    if _DROP.fullmatch(said):
        if not decided:
            _decide(steward_dir, _stamp(now), "drop", DROP_DEFAULT, how="drop", letter=None)
        _rewrite_ledger(steward_dir, item_state=None)
        return f"dropped {Q_ID}: {ITEM} follows its default."
    return f"Noted: {said[:NOTED_CHARS]}."


def _stamp(now: float) -> str:
    """A steward's stamp of `now`, `date -u +%Y%m%dT%H%M%SZ`."""
    return time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))


def _decide(steward_dir: Path, stamp: str, word: str, text: str, *, how: str, letter: str | None) -> None:
    """dev-1 decided at `stamp`: its line appended to DECISIONS.md, `D-<n> <stamp> dev-1 <word> <text>` by John,
    numbered after the highest `D-<n>` the file holds (D-1 over a file that holds none), and in the same call its
    record closed by that line, `how` and `letter` as C8.11 gives a record's `closed`, where there is a record to
    close (`_close_record`)."""
    decisions = steward_dir / "DECISIONS.md"
    n = max((int(number) for number in _NUMBER.findall(decisions.read_text(encoding="utf-8"))), default=0) + 1
    with decisions.open("a", encoding="utf-8") as f:
        f.write(f"D-{n} {stamp} {Q_ID} {word} {text} | by: {JOHN} | post: - | mail: -\n")
    _close_record(steward_dir, {"at": stamp, "how": how, "letter": letter, "decision": f"D-{n}"})


def _close_record(steward_dir: Path, closed: dict) -> None:
    """dev-1's record rewritten with `state` `closed` and `closed`, every other key as it stands: written whole to
    `questions/.dev-1.json.tmp` and renamed into place, as a steward writes one (C8.11), so that a reader never meets
    half of it. A steward's files with no record, as a fleet written before the steward read S1 left them, gain
    none; and a record that cannot be read as a JSON object, one broken by hand (it cannot be opened, is not UTF-8,
    is no JSON, or is JSON and no object), is left as it stands, so that the decision's line is never left without
    the ledger and STATUS that follow it. A record that is an object is closed whatever its fields say."""
    path = steward_dir / "questions" / f"{Q_ID}.json"
    try:
        record = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):  # no file, or one not to be read; ValueError: not UTF-8, or no JSON
        return
    if not isinstance(record, dict):
        return
    temp = path.with_name(f".{path.name}.tmp")
    temp.write_text(json.dumps({**record, "state": "closed", "closed": closed}) + "\n", encoding="utf-8")
    temp.chmod(0o600)
    os.replace(temp, path)


def _apply(steward_dir: Path, letter: str, now: float) -> str:
    """The letter applied: its line appended to DECISIONS.md and the record closed by it (`_decide`), the question's
    row removed and the item active, and STATUS restamped with nothing waiting on John."""
    stamp = _stamp(now)
    _decide(steward_dir, stamp, letter, OPTIONS[letter], how="john", letter=letter)
    _rewrite_ledger(steward_dir, item_state="active")
    status = steward_dir / "STATUS"
    first, _, rest = status.read_text(encoding="utf-8").partition("\n")
    _, _, fields = first.partition(" ")
    replace_text(status, f"{stamp} {_WAITING.sub('waiting-john=0', fields)}\n{rest}")
    return f"applied {Q_ID} {letter} at {time.strftime('%H:%M', time.gmtime(now))}Z"


def _rewrite_ledger(steward_dir: Path, *, item_state: str | None) -> None:
    """LEDGER.md without dev-1's Questions row, and with dev-pin's Items row in `item_state` when one is given."""
    ledger = steward_dir / "LEDGER.md"
    lines = []
    for line in ledger.read_text(encoding="utf-8").splitlines(keepends=True):
        cells = line.split("|")
        if len(cells) > 2 and cells[1].strip() == Q_ID:
            continue
        if item_state is not None and len(cells) > 7 and cells[1].strip() == ITEM:
            cells[6] = f" {item_state} "  # the Items table's `state`, its sixth column
            line = "|".join(cells)
        lines.append(line)
    replace_text(ledger, "".join(lines))
