"""The decision-89 signal (design §16.3; contracts C8.11; G-21): where a steward's question line, which stays the page
(decision 89), was never paged, or was paged twice, counted as evidence for John and nothing more.

For each steward that has read S1 (`readers.stewards.read_s1`), each line that the gateway first read in an open
record of the steward's current topic whose file was then at most FRESH_S old is a row of the store's `steward_lines`:
the steward, the q-id, the SHA-256 of the line, when it was first read, the dedupe keys of its pages, KEYS_MOST at
most, and whether it was judged missed. A question's first line and its 4-hour line are a line each. A line first met
in a closed record, in an older file, or before its steward had read S1 gets no row and is never counted: the gateway
was not watching when it was printed. The table holds no text, and nothing is logged: a failure of `observe` is the
engine's to log, as a shaping's is.

A page of the line is a page of kind `question` from the steward's own conductor session whose detail, its escape
sequences removed and its ends trimmed, is the line. The line is missed when it has no page MISSED_AFTER_S after its
first read and a pass begun after that read has read the steward's location cleanly; it is paged twice when its pages
have two keys or more; until either it is undecided. A line judged missed stays so, whatever is paged later (the
coordinator's ruling 12 accepts one false `missed`).

`report` gives the counts to `agent-inbox report` (`health.measurements`), which is the only place they are shown: the
signal raises no notice, changes no item, appends no event and is in no health snapshot."""
import hashlib
import json
import sqlite3

from agent_inbox.readers.scanstate import PassResult, location_clean
from agent_inbox.readers.stewards import read_s1
from agent_inbox.sanitize import strip_ansi
from agent_inbox.sources import Snapshot
from agent_inbox.store import txn

MISSED_AFTER_S = 600.0  # no page this long after the line was first read: missed
FRESH_S = 120.0  # a line counts only when its file's stamp is at most this old at its first read
KEYS_MOST = 8  # the dedupe keys kept of one line's pages
_PANE = "local/conductor-"  # before a steward's name: the location of its own conductor session
_Line = tuple[str, str, str]  # a line as its row is keyed: (steward, q, line_sha256)


def _sha256(line: str) -> str:
    """The SHA-256 of `line` in UTF-8, in hex. A lone surrogate, which a JSON escape can give a record's line and a
    page's detail alike, is encoded as it stands (`surrogatepass`), so that no line fails the tick's whole reading."""
    return hashlib.sha256(line.encode("utf-8", "surrogatepass")).hexdigest()


def observe(db: sqlite3.Connection, snap: Snapshot, passed: set[_Line]) -> None:
    """One tick's reading of `snap`, in three steps, written in one transaction and only when something changed.

    First the lines: each record of each steward whose line has no row, and is not in `passed`, gets a row first read
    at `snap.now` when the record is open, its file at most FRESH_S old and its steward has read S1; and is otherwise
    added to `passed`, the caller's, which holds ids and hashes alone and lasts as long as its process: such a line
    gets no row while that lives, though its file is written again with the same line (C8.11). Then, while the snapshot
    holds a pass, its pages (`_paged`), and the lines that it shows missed (`_missed`)."""
    new: list[_Line] = []
    for files in snap.stewards.values():
        for record in files.records.values():
            line = (files.name, record.q, _sha256(record.line))
            if line in passed or _stored(db, line):
                continue
            if record.open and snap.now - record.mtime <= FRESH_S and read_s1(files.state):
                new.append(line)
            else:
                passed.add(line)
    p = None if snap.state is None else snap.state.pass_result
    paged = {} if p is None else _paged(db, p, new)
    missed = [] if p is None else _missed(db, snap.now, p, paged)
    if not (new or paged or missed):
        return
    with txn(db):
        db.executemany("INSERT INTO steward_lines (steward, q, line_sha256, first_read, keys, missed) "
                       "VALUES (?, ?, ?, ?, '[]', 0)", [(*line, snap.now) for line in new])
        db.executemany("UPDATE steward_lines SET keys = ? WHERE steward = ? AND q = ? AND line_sha256 = ?",
                       [(json.dumps(keys), *line) for line, keys in paged.items()])
        db.executemany("UPDATE steward_lines SET missed = 1 WHERE steward = ? AND q = ? AND line_sha256 = ?", missed)


def _stored(db: sqlite3.Connection, line: _Line) -> bool:
    """Whether the store holds the line's row."""
    return db.execute("SELECT 1 FROM steward_lines WHERE steward = ? AND q = ? AND line_sha256 = ?",
                      line).fetchone() is not None


def _paged(db: sqlite3.Connection, p: PassResult, new: list[_Line]) -> dict[_Line, list[str]]:
    """The lines that the pass `p` pages under a key they do not hold yet, each with its keys as they are to stand: a
    page of kind `question` at `local/conductor-<steward>` whose detail, `strip_ansi` applied and its ends trimmed,
    hashes to a line of that steward, stored or among `new`, this tick's, adds its key where it is not there and fewer
    than KEYS_MOST are."""
    paged: dict[_Line, list[str]] = {}
    for page in p.pages:
        if page.kind != "question" or not page.where.startswith(_PANE):
            continue
        steward, digest = page.where.removeprefix(_PANE), _sha256(strip_ansi(page.detail).strip())
        held = {(steward, row["q"], digest): json.loads(row["keys"]) for row in db.execute(
            "SELECT q, keys FROM steward_lines WHERE steward = ? AND line_sha256 = ?", (steward, digest))}
        held.update({line: [] for line in new if (line[0], line[2]) == (steward, digest)})
        for line, keys in held.items():
            keys = paged.get(line, keys)
            if page.key not in keys and len(keys) < KEYS_MOST:
                paged[line] = [*keys, page.key]
    return paged


def _missed(db: sqlite3.Connection, now: float, p: PassResult, paged: dict[_Line, list[str]]) -> list[_Line]:
    """The lines to judge missed at `now`: each row with no key, none from this pass (`paged`) either, and not yet
    judged, whose first read is MISSED_AFTER_S or more ago and before the pass `p` began, and whose steward's location
    that pass read cleanly (`scanstate.location_clean`)."""
    missed = []
    for row in db.execute("SELECT steward, q, line_sha256, first_read FROM steward_lines "
                          "WHERE keys = '[]' AND missed = 0"):
        line = (row["steward"], row["q"], row["line_sha256"])
        if (now - row["first_read"] >= MISSED_AFTER_S and p.started_at > row["first_read"] and line not in paged
                and location_clean(p, _PANE + row["steward"])):
            missed.append(line)
    return missed


def report(db: sqlite3.Connection, since: float) -> dict:
    """The counts of the lines first read at or after `since`, C8.11's `steward_lines` section: `stewards`, the
    distinct stewards among them; `lines`, all of them; `missed`, those judged so; `paged_twice`, those with two keys
    or more; `undecided`, those with no key and not judged missed. Read from the store alone: a row is written only
    for a steward that had read S1 when its line was first read."""
    row = db.execute(
        "SELECT COUNT(DISTINCT steward) AS stewards, COUNT(*) AS lines, COALESCE(SUM(missed != 0), 0) AS missed, "
        "COALESCE(SUM(json_array_length(keys) >= 2), 0) AS paged_twice, "
        "COALESCE(SUM(keys = '[]' AND missed = 0), 0) AS undecided FROM steward_lines WHERE first_read >= ?",
        (since,)).fetchone()
    return {name: row[name] for name in ("stewards", "lines", "missed", "paged_twice", "undecided")}
