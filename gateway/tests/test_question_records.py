# gateway/tests/test_question_records.py
"""The steward's question record (phase 2D, Task 3; contracts C8.11; G-19, the reader): `questions/<q-id>.json` is
validated field by field, as the steward helper's own self-test reads it (`tests/data/steward_record_vectors.json`,
its vectors carried over as data), and read with the steward's other files: at most 64 files whose names are a q-id
and `.json`, each when its stamp moves, a malformed one logged once for each stamp by the name of its first failing
field and nothing else, and the valid records of the current topic handed on by q-id."""
import copy
import json
import logging
import os
import shutil
from pathlib import Path
from typing import NamedTuple

from agent_inbox.readers.questionrecords import FAILURES, KEYS, MAX_BYTES, MAX_FILES, failure, parse
from agent_inbox.readers.stewards import StewardReader
from tests.helpers import CTX_NOW, contract_blocks, record_file
from tests.test_vocab import contract_table, quoted

# Test helpers
VECTORS = json.loads((Path(__file__).parent / "data" / "steward_record_vectors.json").read_text(encoding="utf-8"))
EXAMPLE = json.loads(contract_blocks("8.11")[0])        # the record nix-4, of conductor-nix-steward
TOPIC = "20261112T220000Z"                              # before the example's `opened`, 20261112T221100Z

def steward_dir(tmp_path, topic_since=TOPIC):
    """A copy of the fixture steward at `tmp_path / "nix-steward"`, its steward-state.json given `topic_since`, or
    none for None; `StewardReader(tmp_path)` then reads it as `nix-steward`."""
    steward = tmp_path / "nix-steward"
    shutil.copytree(Path(__file__).parent / "fixtures" / "conductor" / "nix-steward", steward)
    state = {"next_q": 6, "text_version": 1} | ({} if topic_since is None else {"topic_since": topic_since})
    (steward / "steward-state.json").write_text(json.dumps(state) + "\n")
    return steward

def numbered(n):
    """The example as question nix-<n>'s record."""
    return {**EXAMPLE, "q": f"nix-{n}", "line": EXAMPLE["line"].replace("nix-4", f"nix-{n}")}

def set_in(record, path, value):
    """A deep copy of `record` with `value` at `path`, a list of keys and indexes; `{"drop": true}` removes the key."""
    record = copy.deepcopy(record)
    at = record
    for step in path[:-1]:
        at = at[step]
    if value == {"drop": True}:
        del at[path[-1]]
    else:
        at[path[-1]] = value
    return record

class Case(NamedTuple):
    what: str
    raw: bytes
    q: str
    steward: str
    expect: str | None

def cases(vectors):
    """Each vector as `(what, raw, q, steward, expect)`, `q` and `steward` the vector's own or the file's. An `edited`
    or `gateway` entry with `edits`: `json.dumps` of `good` after each `[path, value]` by `set_in`, as bytes. `twice`:
    that record's bytes given twice. `bytes`: the text as UTF-8. A `raw` entry, from `json.dumps(good)`: `replace`
    (its one replacement), `repeat` (`[text, n]`, the text n times and nothing of the record), `prefix` (hex bytes put
    before it), `cut` (its first n bytes), `literal` (the text itself, as bytes), and with none of the five the
    record's bytes as they stand, under the entry's own `q` or `steward`."""
    good = json.dumps(vectors["good"]).encode()
    found = []
    for entry in vectors["edited"] + vectors["gateway"] + vectors["raw"]:
        record = vectors["good"]
        for path, value in entry.get("edits", []):
            record = set_in(record, path, value)
        raw = json.dumps(record).encode() * (2 if entry.get("twice") else 1)
        if "bytes" in entry:
            raw = entry["bytes"].encode()
        elif "replace" in entry:
            old, new = (text.encode() for text in entry["replace"])
            assert good.count(old) >= 1
            raw = good.replace(old, new, 1)
        elif "repeat" in entry:
            raw = entry["repeat"][0].encode() * entry["repeat"][1]
        elif "prefix" in entry:
            raw = bytes.fromhex(entry["prefix"]) + good
        elif "cut" in entry:
            raw = good[:entry["cut"]]
        elif "literal" in entry:
            raw = entry["literal"].encode()
        found.append(Case(entry["what"], raw, entry.get("q", vectors["q"]), entry.get("steward", vectors["steward"]),
                          entry["expect"]))
    return found

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]

def malformed(caplog):
    return [(e["steward"], e["q"], e["field"]) for e in events(caplog) if e["event"] == "steward.record_malformed"]


def test_every_vector_of_the_stewards_helper_reads_the_same():
    # The helper's own vectors as counted in Step 1, and the gateway's: its three, and four edges that no vector of
    # the helper's held (M21 of phase 2D's review): a slug of 65 characters and of 64, `protected` as 1, a ref of 128.
    assert (len(VECTORS["edited"]), len(VECTORS["raw"]), len(VECTORS["gateway"])) == (74, 11, 7)
    assert len(cases(VECTORS)) == 92
    for vector in cases(VECTORS):                 # each as (what, raw bytes, q, steward title, expect)
        assert failure(vector.raw, vector.q, vector.steward) == vector.expect, vector.what

def test_the_names_a_failure_can_have_are_the_contracts_fixed_list():
    assert FAILURES == ("file", "json", "keys") + KEYS and len(KEYS) == 17 and MAX_BYTES == 16384 and MAX_FILES == 64
    rows = contract_table("8.11")[:17]            # C8.11 has two tables: the first, Key | Type | Bounds, is seventeen rows
    assert rows[16][0] == "`closed`" and tuple(quoted(row[0])[0] for row in rows) == KEYS

def test_the_contracts_example_is_a_valid_open_record():
    raw = contract_blocks("8.11")[0].encode()
    record = parse(raw, "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
    assert failure(raw, "nix-4", "conductor-nix-steward") is None
    assert (record.q, record.qline.text, record.qline.options) == ("nix-4", "pin nixpkgs to 24.11", (("A", "pin"), ("B", "follow unstable")))
    assert (record.line, record.qline.q_id, record.qline.still_open, record.mtime) == (EXAMPLE["line"], "nix-4", False, CTX_NOW)
    assert record.consequences == ("hosts rebuild once and stay on 24.11", "a rebuild each week on every host")
    assert (record.recommended, record.default_kind, record.blocks, record.protected, record.time_sensitive, record.open) == ("A", "hold", 2, False, False, True)
    assert (record.opened, record.default_at) == (1794521460.0, 1794589200.0)    # 20261112T221100Z and 20261113T170000Z

def test_parse_gives_every_valid_vector_its_record_and_raises_the_failures_name_for_the_others():
    for vector in cases(VECTORS):
        if vector.expect is None:
            record = parse(vector.raw, vector.q, vector.steward, mtime=CTX_NOW)
            said = json.loads(vector.raw)
            assert (record.q, record.line, record.open) == (said["q"], said["line"], said["state"] == "open"), vector.what
            assert (record.default_kind is None, record.default_at is None) == (said["default"] is None,) * 2, vector.what
            assert len(record.consequences) == len(record.qline.options) == len(said["options"]), vector.what
        else:
            try:
                parse(vector.raw, vector.q, vector.steward, mtime=CTX_NOW)
            except ValueError as error:
                assert error.args == (vector.expect,), vector.what
            else:
                raise AssertionError(f"parse took {vector.what}")

def test_a_line_is_matched_whole_and_a_deadline_that_c0_3_cannot_carry_is_valid_and_gives_no_time():
    for line in (" " + EXAMPLE["line"], EXAMPLE["line"] + " "):   # the pane's own parse takes the white space off first
        assert failure(json.dumps({**EXAMPLE, "line": line}).encode(), "nix-4", "conductor-nix-steward") == "line"
    leap = {**EXAMPLE, "opened": "20261112T221160Z"}             # a second of 60 names no real time
    assert failure(json.dumps(leap).encode(), "nix-4", "conductor-nix-steward") == "opened"
    late = {**EXAMPLE, "default": {**EXAMPLE["default"], "at": "99991231T235959Z"}}
    record = parse(json.dumps(late).encode(), "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
    assert (record.default_kind, record.default_at) == ("hold", None)

def test_nothing_raises_for_any_bytes():
    for raw in (b"", b"\xff", b"[" * 16384, b"{" * 9, b"null", b"1e999", b'{"v": NaN}', b"\x00" * 10):
        assert failure(raw, "nix-4", "conductor-nix-steward") in FAILURES

def test_the_reader_reads_the_records_of_the_current_topic(tmp_path):
    steward = steward_dir(tmp_path)
    record_file(steward, EXAMPLE)                                                # opened 20261112T221100Z
    record_file(steward, {**numbered(5), "opened": "20261112T215959Z"})
    closed = {**numbered(6), "state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}}
    record_file(steward, closed)
    record_file(steward, {**numbered(7), "opened": TOPIC})                       # opened at the topic's own instant: at or after it
    files = StewardReader(tmp_path).scan()["nix-steward"]
    assert list(files.records) == ["nix-4", "nix-6", "nix-7"]                    # nix-5 was opened before the topic began (ruling 7)
    assert (files.records["nix-4"].open, files.records["nix-6"].open) == (True, False)
    assert files.records["nix-4"].mtime == CTX_NOW                               # the file's stamp, as record_file set it

def test_no_topic_since_reads_no_record(tmp_path):
    steward = steward_dir(tmp_path, topic_since=None)
    record_file(steward, EXAMPLE)
    assert StewardReader(tmp_path).scan()["nix-steward"].records == {}

def test_other_names_are_passed_over_and_at_most_64_files_are_read(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    (steward / "questions").mkdir()
    # hera's file systems fold case: the odd names use ids that the loop below never writes
    for name in (".nix-99.json.tmp", "nix-99.json.bak", "NIX-99.json", "notes.txt", "nix-0.json"):
        (steward / "questions" / name).write_bytes(b"not a record")
    for n in range(1, 71):
        record_file(steward, numbered(n))
    records = StewardReader(tmp_path).scan()["nix-steward"].records
    assert len(records) == 64 and set(records) == set(sorted(f"nix-{n}" for n in range(1, 71))[:64])   # in name order
    assert malformed(caplog) == []                                               # a name passed over is not read, so not logged

def test_a_file_that_is_no_regular_file_or_over_16_kib_is_malformed_file(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    (steward / "questions" / "nix-1.json").mkdir(parents=True)                   # a directory
    os.mkfifo(steward / "questions" / "nix-2.json")                              # a FIFO: opened without waiting, never read
    (steward / "questions" / "nix-3.json").write_bytes(json.dumps(numbered(3)).encode() + b" " * 16384)   # over 16 KiB
    record_file(steward, EXAMPLE)
    reader = StewardReader(tmp_path)
    assert list(reader.scan()["nix-steward"].records) == ["nix-4"]
    assert malformed(caplog) == [("nix-steward", f"nix-{n}", "file") for n in (1, 2, 3)]
    assert list(reader.scan()["nix-steward"].records) == ["nix-4"]
    assert len(malformed(caplog)) == 3                                           # none of the three logged again unchanged
    (steward / "questions" / "nix-2.json").unlink()                              # the FIFO gives way to a record
    record_file(steward, numbered(2))
    assert list(reader.scan()["nix-steward"].records) == ["nix-2", "nix-4"] and len(malformed(caplog)) == 3

def test_a_malformed_record_is_logged_once_for_each_stamp_and_names_no_value(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward = steward_dir(tmp_path)
    path = record_file(steward, {**EXAMPLE, "time_sensitive": "SECRET-WORD", "zebra_key": 1})
    reader = StewardReader(tmp_path)
    reader.scan(); reader.scan()
    assert malformed(caplog) == [("nix-steward", "nix-4", "keys")]                # once for the stamp, the first field that failed
    assert "SECRET-WORD" not in caplog.text and "zebra_key" not in caplog.text and "pin nixpkgs" not in caplog.text
    os.utime(path, (CTX_NOW + 5, CTX_NOW + 5)); reader.scan()
    assert malformed(caplog) == [("nix-steward", "nix-4", "keys")] * 2            # a new stamp, logged again

def test_a_record_that_turns_malformed_leaves_no_record(tmp_path):
    steward = steward_dir(tmp_path)
    record_file(steward, EXAMPLE)
    reader = StewardReader(tmp_path)
    assert list(reader.scan()["nix-steward"].records) == ["nix-4"]
    record_file(steward, {**EXAMPLE, "ask": EXAMPLE["ask"] + " "}, age_s=-5)      # rewritten bad, under a new stamp
    assert reader.scan()["nix-steward"].records == {}                            # no last good record is kept

def test_a_missing_questions_directory_is_no_record_and_no_log(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    steward_dir(tmp_path)
    assert StewardReader(tmp_path).scan()["nix-steward"].records == {} and malformed(caplog) == []
