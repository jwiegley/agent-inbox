# gateway/tests/test_declarations_read.py
"""A declared question's record as the gateway reads it (phase 2D, Task 6; contracts C8.12; G-20, what is read): the
record validated field by field, the first failure named from a fixed list; the director's word for word, held to a
table of vectors; hera's spool, listed by name alone and read 64 files a tick in name order; and the store's row for
each record judged, which holds no text for a dropped one and is pruned 30 days after its verdict."""
import json
import logging
import os
from pathlib import Path

import pytest

from agent_inbox.clock import parse_ts, ts
from agent_inbox.declared import AHEAD_S, WAIT_S, drop, judged, sweep
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_item
from agent_inbox.readers.declarations import (FAILURES, FILES_A_TICK, KEYS, MAX_BYTES, Declaration, Spool, failure,
                                              from_json, parse, spool_dir)
from agent_inbox.shape.declared import holds_ask, norm_declared, prose_text
from agent_inbox.store import prune, put_item, txn
from tests.helpers import ARES, CTX_NOW, contract_blocks, declare, make_ctx

# Test helpers
EXAMPLE = json.loads(contract_blocks("8.12")[0])          # the declaration 3f2b8c1d-...; [1] is the item's example
ID = EXAMPLE["id"]
IDS = [f"{n:08x}-0000-4000-8000-000000000000" for n in range(1, 71)]      # seventy lowercase UUID v4s, in name order

def raw(record=EXAMPLE, **over):
    return (json.dumps({**record, **over}, ensure_ascii=False) + "\n").encode()

def labels(first, second):
    """The example's two options under these labels."""
    return [{**EXAMPLE["options"][0], "label": first}, {**EXAMPLE["options"][1], "label": second}]

def at_time(seconds):
    """C0.3's timestamp of `seconds` (`clock.ts`), for a record's `at`."""
    return ts(seconds)

def record_at(record_id, seconds, **over):
    """A valid record's bytes under `record_id`, made at `seconds`, with no deadline and no default."""
    return raw(id=record_id, at=at_time(seconds), deadline=None, default=None, **over)

def declared_ctx(tmp_path):
    """A context and a spool under `tmp_path`, made: `sweep` takes the spool it is given."""
    spool = Spool(tmp_path / "spool")
    spool.path.mkdir()
    return make_ctx(tmp_path / "state"), spool

def put(spool, record_id, data):
    (spool.path / f"{record_id}.json").write_bytes(data)

def row_of(ctx, record_id):
    return ctx.db.execute("SELECT * FROM declarations WHERE id = ?", (record_id,)).fetchone()

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]


def test_the_contracts_example_and_the_tools_own_record_are_valid(tmp_path):
    assert failure(raw(), ID) is None
    d = parse(raw(), ID)
    assert (d.ask, d.options, d.recommended, d.blocking, d.default, d.protected) == (
        "Push the ingest fix to origin/main now?", (("A", "Push now", "CI starts"), ("B", "Hold", "nothing changes")), "A", True, "B", True)
    assert d.deadline - d.at == 7200 and d.stated() == ("options", "recommended", "blocking", "deadline", "default", "protected")
    made = declare(tmp_path / "spool", ["--ask", "Ship it?"])                 # by tools/inbox-declare's own two functions
    assert failure((tmp_path / "spool" / (made["id"] + ".json")).read_bytes(), made["id"]) is None

def test_the_table_names_the_thirteen_keys_in_order():
    assert tuple(EXAMPLE) == KEYS and len(KEYS) == 13          # the contracts' example writes its keys in the table's order
    assert FAILURES == ("file", "json", "keys") + KEYS and MAX_BYTES == 8192 and FILES_A_TICK == 64

@pytest.mark.parametrize("what, data, expect", [
    ("over 8 KiB", raw(ask="x" * 500) + b" " * 8192, "file"), ("not UTF-8", b"\xff" + raw(), "file"),
    ("an empty file", b"", "json"), ("an array", b"[]\n", "json"), ("two values", raw() + raw(), "json"),
    ("no final line feed", raw()[:-1], "json"), ("two final line feeds", raw() + b"\n", "json"),
    ("a key missing", raw({k: v for k, v in EXAMPLE.items() if k != "risky"}), "keys"), ("a key more", raw(note="x"), "keys"),
    ("a key twice", raw().replace(b'{"v": 1,', b'{"v": 2, "v": 1,', 1), "keys"),
    ("v as true", raw(v=True), "v"), ("v as 2", raw(v=2), "v"),
    ("an id that is not the file's", raw(id="3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a15"), "id"), ("an upper-case id", raw(id=ID.upper()), "id"),
    ("at with no zone", raw(at="2026-11-12T22:20:05.412"), "at"), ("at that names no real time", raw(at="2026-13-40T22:20:05.412Z"), "at"),
    ("an empty session name", raw(tmux_session=""), "tmux_session"), ("a session name of 129", raw(tmux_session="x" * 129), "tmux_session"),
    ("a session name with a control", raw(tmux_session="a\x07b"), "tmux_session"),
    ("an ask of 501", raw(ask="x" * 501), "ask"), ("an ask of white space", raw(ask="   "), "ask"), ("an ask of two lines", raw(ask="a\nb"), "ask"),
    ("an ask the sanitizer changes", raw(ask="Use \u202egnp.exe now?"), "ask"),
    ("one option", raw(options=EXAMPLE["options"][:1], recommended=None, default=None), "options"),
    ("five options", raw(options=[{"letter": c, "label": c * 2, "consequence": None} for c in "ABCDE"]), "options"),
    ("letters out of order", raw(options=[{**EXAMPLE["options"][0], "letter": "B"}, EXAMPLE["options"][1]]), "options"),
    ("a label of 81", raw(options=labels("x" * 81, "Hold")), "options"), ("a label with a bar", raw(options=labels("Push|now", "Hold")), "options"),
    ("a label that begins with a slash", raw(options=labels("  /compact", "Hold")), "options"),
    ("a label that begins with a bang", raw(options=labels("!rm", "Hold")), "options"),
    ("a label of white space alone", raw(options=labels("   ", "Hold")), "options"),                           # ruling 14
    ("two labels equal once trimmed and squeezed", raw(options=labels("Push  now ", " Push now")), "options"),  # ruling 14
    ("a label the sanitizer changes", raw(options=labels("Push\u200b now", "Hold")), "options"),
    ("a consequence of 201", raw(options=[{**EXAMPLE["options"][0], "consequence": "x" * 201}, EXAMPLE["options"][1]]), "options"),
    ("a fourth key in an option", raw(options=[{**EXAMPLE["options"][0], "note": 1}, EXAMPLE["options"][1]]), "options"),
    ("an option's key twice", raw().replace(b'{"letter": "A",', b'{"letter": "B", "letter": "A",', 1), "options"),
    ("a recommendation outside the letters", raw(recommended="C"), "recommended"), ("blocking as a word", raw(blocking="yes"), "blocking"),
    ("a deadline before at", raw(deadline="2026-11-12T22:20:05.411Z"), "deadline"), ("a deadline 7 days and 1 ms on", raw(deadline="2026-11-19T22:20:05.413Z"), "deadline"),
    ("a default with no deadline", raw(deadline=None), "default"), ("a default outside the letters", raw(default="C"), "default"),
    ("protected as 1", raw(protected=1), "protected"), ("risky as null", raw(risky=None), "risky"), ("risky as 1", raw(risky=1), "risky"), ("time_sensitive as a word", raw(time_sensitive="no"), "time_sensitive")])
def test_the_first_field_that_fails_is_named(what, data, expect):
    assert failure(data, ID) == expect, what

def test_a_deadline_exactly_7_days_on_and_a_record_with_no_options_are_valid():
    assert failure(raw(deadline="2026-11-19T22:20:05.412Z"), ID) is None
    assert failure(raw(options=[], recommended=None, default=None), ID) is None

@pytest.mark.parametrize("text, expect", [
    ("Push the **ingest** fix to `origin/main` now?", "Push the ingest fix to origin/main now?"),
    ("See [the plan](https://example.org/p) first", "See the plan first"), ("[t](u) and [v](w)", "t and v"),
    ("a\n\n  b\tc ", "a b c"), ("__init__ stays", "init stays"), ("*one* _two_", "*one* _two_"),
    ("[a]b](x)", "[a]b](x)"), ("[text](two words)", "[text](two words)"), ("[multi\nline](u)", "[multi line](u)"),
    ("[a](b))", "a)"), ("****", ""),
    ("_**_", "__"), ("*`*", "**")])       # one pass: what removing a mark leaves beside it is not removed again
def test_prose_text_is_c8_12s_three_steps(text, expect):
    assert prose_text(text) == expect

def test_word_for_word_folds_nothing_else():
    said = "The fix passes.\n\n**Push the ingest fix** to [origin/main](https://x.example/y) now?"
    assert holds_ask("Push the ingest fix to origin/main now?", said)
    assert not holds_ask("push the ingest fix to origin/main now?", said)      # case
    assert not holds_ask("Push the *ingest* fix to origin/main now?", said)    # a single asterisk is not folded
    assert not holds_ask("Push the ingest fix to origin/main now!", said)      # punctuation
    assert not holds_ask("**", said) and not holds_ask("` `", said)            # an ask that leaves nothing appears nowhere

def test_the_spool_lists_by_name_alone_in_name_order_and_a_missing_or_absent_one_is_empty(tmp_path):
    assert Spool(tmp_path / "none").names() == []
    assert (Spool(None).names(), Spool(None).read(ID), Spool(None).remove(ID)) == ([], None, None)   # no path: no file system
    ctx, spool = declared_ctx(tmp_path)
    for record_id in (IDS[2], IDS[0], IDS[1]):
        put(spool, record_id, record_at(record_id, CTX_NOW))
    (spool.path / f"{IDS[3]}.json").mkdir()                              # a directory under a record's name
    # hera's file systems fold case: the upper-case name is of an id that is none of the others
    for name in (f".{IDS[4]}.json.tmp", "notes.json", "ABCDEF01-0000-4000-8000-000000000000.json", f"{IDS[6]}.json.bak",
                 f"{IDS[7][:-1]}.json"):
        (spool.path / name).write_bytes(b"x")
    assert spool.names() == IDS[:4]                                      # by name alone: the directory is listed
    assert spool.read(IDS[3]) is None and spool.read(IDS[0]) == record_at(IDS[0], CTX_NOW)
    assert [d.id for d in sweep(ctx, spool, CTX_NOW)] == IDS[:3]
    row = row_of(ctx, IDS[3])
    assert (row["verdict"], row["reason"]) == ("dropped", "malformed")   # `file`: judged, though it cannot be removed
    sweep(ctx, spool, CTX_NOW + 5)                                       # and passed over from then on
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1 and (spool.path / f"{IDS[3]}.json").is_dir()

def test_a_spool_that_cannot_be_listed_is_logged_once_and_listed_again(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    place = tmp_path / "spool"
    place.write_text("a file where the directory should be")
    spool = Spool(place)
    assert spool.names() == [] and spool.names() == []
    assert [e["event"] for e in events(caplog)] == ["declare.spool_unreadable"] and set(events(caplog)[0]) == {"at", "event"}
    place.unlink(); place.mkdir(); put(spool, IDS[0], record_at(IDS[0], CTX_NOW))
    assert spool.names() == [IDS[0]]
    (place / f"{IDS[0]}.json").unlink(); place.rmdir(); place.write_text("again")
    assert spool.names() == [] and [e["event"] for e in events(caplog)] == ["declare.spool_unreadable"] * 2   # once more, after a listing that worked

def test_sweep_drops_a_malformed_record_by_its_field_and_keeps_no_text(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, spool = declared_ctx(tmp_path)
    put(spool, ID, raw(ask="SECRET-ASK\nline two"))
    assert sweep(ctx, spool, CTX_NOW) == []
    row = row_of(ctx, ID)
    assert (row["verdict"], row["reason"], row["record"], row["item_id"], row["judged_at"]) == ("dropped", "malformed", None, None, CTX_NOW)
    assert not (spool.path / f"{ID}.json").exists()
    assert [(e["event"], e["id"], e["reason"], e["field"]) for e in events(caplog)] == [("declare.dropped", ID, "malformed", "ask")]
    assert "SECRET-ASK" not in caplog.text and "agentdeck_ares" not in caplog.text and "SECRET-ASK" not in json.dumps(dict(row))

@pytest.mark.parametrize("offset, waits", [(0, True), (-600, True), (-600.5, False), (60, True), (60.5, False)])
def test_a_record_out_of_its_time_is_expired_whenever_it_is_read(tmp_path, offset, waits):
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW + offset))
    assert [d.id for d in sweep(ctx, spool, CTX_NOW)] == ([IDS[0]] if waits else [])
    assert (spool.path / f"{IDS[0]}.json").exists() is waits             # a waiting record is still its file
    if not waits:
        assert (row_of(ctx, IDS[0])["verdict"], row_of(ctx, IDS[0])["reason"]) == ("dropped", "expired")

def test_at_most_64_files_are_read_in_a_tick_in_name_order(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    for record_id in reversed(IDS):                                      # seventy records, written in no order
        put(spool, record_id, raw(id=record_id, v=2))                    # each malformed, so that each one read is judged
    assert sweep(ctx, spool, CTX_NOW) == []
    assert [row["id"] for row in ctx.db.execute("SELECT id FROM declarations ORDER BY id")] == IDS[:64]
    assert sorted(path.stem for path in spool.path.glob("*.json")) == IDS[64:]    # six files untouched until the next tick
    sweep(ctx, spool, CTX_NOW + 5)
    assert list(spool.path.glob("*.json")) == []

def test_a_judged_id_is_passed_over_though_its_file_stays_or_returns(tmp_path, monkeypatch):
    ctx, spool = declared_ctx(tmp_path)
    monkeypatch.setattr(Spool, "remove", lambda self, record_id: None)        # the file cannot be removed
    put(spool, ID, raw(v=2))
    sweep(ctx, spool, CTX_NOW); sweep(ctx, spool, CTX_NOW + 5)
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1
    put(spool, ID, record_at(ID, CTX_NOW + 8))                                 # written again under the same id, valid and in its time
    reads, read = [], Spool.read
    monkeypatch.setattr(Spool, "read", lambda self, record_id: reads.append(record_id) or read(self, record_id))
    assert sweep(ctx, spool, CTX_NOW + 10) == [] and judged(ctx.db, ID)       # neither waiting again (F5 of the review)
    assert reads == [] and row_of(ctx, ID)["reason"] == "malformed"            # nor read: its verdict stands

def test_judged_files_that_stay_take_none_of_a_ticks_64(tmp_path, monkeypatch):
    ctx, spool = declared_ctx(tmp_path)
    monkeypatch.setattr(Spool, "remove", lambda self, record_id: None)        # no file can be removed
    for record_id in IDS[:FILES_A_TICK]:
        put(spool, record_id, raw(id=record_id, v=2))                          # sixty-four malformed records, each judged at once
    assert sweep(ctx, spool, CTX_NOW) == [] and ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == FILES_A_TICK
    put(spool, IDS[FILES_A_TICK], record_at(IDS[FILES_A_TICK], CTX_NOW + 3))   # a valid one after them in name order
    assert [d.id for d in sweep(ctx, spool, CTX_NOW + 5)] == [IDS[FILES_A_TICK]]   # is read at the next tick: the judged cost nothing

def test_sweep_returns_the_waiting_records_by_at_then_id(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    for record_id, offset in ((IDS[0], 3), (IDS[1], 1), (IDS[2], 1), (IDS[3], 0)):
        put(spool, record_id, record_at(record_id, CTX_NOW + offset))
    assert [d.id for d in sweep(ctx, spool, CTX_NOW + 5)] == [IDS[3], IDS[1], IDS[2], IDS[0]]

def test_a_dropped_rows_30_days_and_an_accepted_rows_closed_item(tmp_path):
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], raw(id=IDS[0], v=2)); sweep(ctx, spool, CTX_NOW)       # dropped at CTX_NOW
    # the plan's item had no `since`, which the store's column refuses: it takes the time it is stored at
    item = put_item(ctx.db, {**blank_item("ask:" + IDS[1], "poll", "declared"), "since": ts(CTX_NOW), "stream": "rest"},
                    CTX_NOW, ctx.tag_key)
    with txn(ctx.db):                                                         # an accepted record's row, as Task 7a writes one
        ctx.db.execute("INSERT INTO declarations (id, session_id, at, verdict, item_id, judged_at, record) "
                       "VALUES (?, ?, ?, 'item', ?, ?, ?)", (IDS[1], ARES, CTX_NOW, item["id"], CTX_NOW, json.dumps(EXAMPLE)))
    month = 30 * 86400
    prune(ctx.db, CTX_NOW + month - 1); assert row_of(ctx, IDS[0]) is not None
    prune(ctx.db, CTX_NOW + month + 1); assert row_of(ctx, IDS[0]) is None and row_of(ctx, IDS[1]) is not None   # its item is still open
    put_item(ctx.db, close(item, "resolved_elsewhere", "session_ended", CTX_NOW + month + 2, ctx.cfg.tz), CTX_NOW + month + 2, ctx.tag_key)
    prune(ctx.db, CTX_NOW + month + 3); assert row_of(ctx, IDS[1]) is None


# What the plan's tests leave unsaid of the same interfaces, added in the build.

def test_a_declaration_is_its_record_and_the_record_it_writes_is_the_contracts_own():
    d = parse(raw(), ID)
    assert isinstance(d, Declaration) and (d.id, d.tmux_session, d.risky, d.time_sensitive) == (
        ID, "agentdeck_ares-pipeline_0a1b2c3d", False, False)
    assert d.at == parse_ts(EXAMPLE["at"]) and d.deadline == parse_ts(EXAMPLE["deadline"])
    assert d.as_json() == EXAMPLE and tuple(d.as_json()) == KEYS          # as C8.12 writes it, key for key in its order
    assert from_json(d.as_json()) == d                                   # and the store's copy reads back as it was
    bare = parse(raw(options=[], recommended=None, blocking=False, deadline=None, default=None, protected=False,
                     risky=True, time_sensitive=True), ID)
    assert (bare.options, bare.deadline, bare.stated()) == ((), None, ("risky", "time_sensitive"))
    assert from_json(bare.as_json()) == bare

@pytest.mark.parametrize("data, field", [(raw(v=2), "v"), (b"", "json"), (raw(ask="a\nb"), "ask")])
def test_parse_refuses_what_failure_names_by_that_name(data, field):
    with pytest.raises(ValueError) as refused:
        parse(data, ID)
    assert refused.value.args == (field,)

@pytest.mark.parametrize("what, data, expect", [
    ("exactly 8 KiB", raw(ask="x" * 500)[:-1] + b" " * (8192 - len(raw(ask="x" * 500))) + b"\n", None),
    ("one byte over", raw(ask="x" * 500)[:-1] + b" " * (8193 - len(raw(ask="x" * 500))) + b"\n", "file"),
    ("nested past the parser", b"[" * 4000 + b"]" * 4000 + b"\n", "json"),
    ("a number alone", b"1\n", "json"), ("a line feed alone", b"\n", "json"),
    ("a key twice inside a value", raw().replace(b'"recommended": "A"', b'"recommended": {"a": 1, "a": 2}', 1), "recommended"),
    ("v as 1.0", raw().replace(b'"v": 1,', b'"v": 1.0,', 1), "v"),
    ("at as a number", raw(at=1794522005), "at"), ("at with two fractional digits", raw(at="2026-11-12T22:20:05.41Z"), "at"),
    ("a session name of two lines", raw(tmux_session="a\u2028b"), "tmux_session"), ("a session name as a number", raw(tmux_session=7), "tmux_session"),
    ("an empty ask", raw(ask=""), "ask"), ("an ask with a tab", raw(ask="a\tb"), "ask"),
    ("an ask with a lone surrogate", raw().replace(b'"ask": "Push', b'"ask": "\\ud800Push', 1), "ask"),
    ("an ask that holds a credential", raw(ask="Use password=hunter2-is-my-secret-word now?"), "ask"),
    ("options as an object", raw(options={}), "options"), ("an option that is no object", raw(options=["A", "B"]), "options"),
    ("an empty label", raw(options=labels("", "Hold")), "options"), ("a label of two lines", raw(options=labels("Push\nnow", "Hold")), "options"),
    ("a label as a number", raw(options=labels(1, "Hold")), "options"),
    ("an empty consequence", raw(options=[{**EXAMPLE["options"][0], "consequence": ""}, EXAMPLE["options"][1]]), "options"),
    ("a consequence of two lines", raw(options=[{**EXAMPLE["options"][0], "consequence": "a\nb"}, EXAMPLE["options"][1]]), "options"),
    ("a lower-case letter", raw(options=[{**EXAMPLE["options"][0], "letter": "a"}, EXAMPLE["options"][1]]), "options"),
    ("a recommendation with no options", raw(options=[], default=None), "recommended"),
    ("a recommendation as a number", raw(recommended=1), "recommended"),
    ("blocking as 1", raw(blocking=1), "blocking"),
    ("a deadline equal to at", raw(deadline=EXAMPLE["at"]), "deadline"), ("a deadline with no zone", raw(deadline="2026-11-13T00:20:05.412"), "deadline"),
    ("a deadline as a number", raw(deadline=7200), "deadline"),
    ("a default with no options", raw(options=[], recommended=None), "default"), ("a default as a number", raw(default=2), "default"),
    ("time_sensitive as 0", raw(time_sensitive=0), "time_sensitive")])
def test_the_bounds_at_their_edges(what, data, expect):
    assert failure(data, ID) == expect, what

def test_an_id_is_a_lowercase_uuid_v4_whatever_the_file_is_named():
    assert failure(raw(id="notes"), "notes") == "id"                     # the file's, and still no id
    assert failure(raw(id=ID.upper()), ID.upper()) == "id" and failure(raw(id=IDS[0]), IDS[0]) is None

def test_the_bounds_at_their_most_are_valid():
    most = [{"letter": c, "label": c * 80, "consequence": "y" * 200} for c in "ABCD"]
    assert failure(raw(tmux_session="x" * 128, ask="x" * 500, options=most, recommended="D", default="D"), ID) is None
    assert failure(raw(options=[{"letter": c, "label": c, "consequence": None} for c in "ABC"]), ID) is None
    assert failure(raw(deadline="2026-11-12T22:20:05.413Z", ask="  an ask keeps its ends  "), ID) is None   # 1 ms on
    assert failure(raw().replace(b"\n", b" \n"), ID) is None            # white space of JSON's own around the object

def test_norm_declared_is_c8_2s_normalization():
    assert norm_declared("  Push \n now (Recommended) ") == "Push now" and norm_declared("Hold") == "Hold"
    assert norm_declared("Push (Recommended) (Recommended)") == "Push (Recommended)"      # one, and no prefix clause

def test_the_spool_is_the_environments_own(tmp_path):
    assert spool_dir(make_ctx(tmp_path / "dev", "dev").cfg) == tmp_path / "dev" / "declarations"
    # the production spool is only named here, never listed, read or written
    assert spool_dir(make_ctx(tmp_path / "prod").cfg) == Path.home() / ".local/state/agent-inbox/declarations"

def test_the_spool_reads_a_regular_file_alone_and_no_more_than_one_byte_past_the_bound(tmp_path):
    spool = Spool(tmp_path)
    put(spool, IDS[0], b"x" * (MAX_BYTES + 100))
    assert spool.read(IDS[0]) == b"x" * (MAX_BYTES + 1)                   # enough to know it for a longer one
    put(spool, IDS[1], raw(id=IDS[1]))
    (tmp_path / f"{IDS[2]}.json").symlink_to(tmp_path / f"{IDS[1]}.json")     # a link to a good record
    os.mkfifo(tmp_path / f"{IDS[3]}.json")                                # never waited on: no writer ever comes
    assert spool.names() == IDS[:4] and spool.read(IDS[1]) == raw(id=IDS[1])
    assert spool.read(IDS[2]) is None and spool.read(IDS[3]) is None and spool.read(IDS[4]) is None
    for record_id in IDS[:5]:
        spool.remove(record_id)                                          # the link itself, never what it names; one not there passed over
    assert spool.names() == []

def test_drop_keeps_the_records_time_and_its_session_and_logs_no_field_but_a_malformed_ones(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW - 30))
    drop(ctx, spool, IDS[0], "unbound", CTX_NOW, session_id=ARES)        # a record that waited, as Task 7a drops one
    drop(ctx, spool, IDS[1], "not_asked", CTX_NOW + 1)                   # one whose file is gone: its time is the drop's
    assert [tuple(row) for row in ctx.db.execute("SELECT id, session_id, at, verdict, reason, item_id, judged_at, "
                                                 "record, capped FROM declarations ORDER BY id")] == [
        (IDS[0], ARES, CTX_NOW - 30, "dropped", "unbound", None, CTX_NOW, None, 0),
        (IDS[1], None, CTX_NOW + 1, "dropped", "not_asked", None, CTX_NOW + 1, None, 0)]
    assert spool.names() == [] and judged(ctx.db, IDS[0]) and not judged(ctx.db, IDS[2])
    assert [{k: v for k, v in e.items() if k != "at"} for e in events(caplog)] == [
        {"event": "declare.dropped", "id": IDS[0], "reason": "unbound"},
        {"event": "declare.dropped", "id": IDS[1], "reason": "not_asked"}]
    assert ARES not in caplog.text and "agentdeck_ares" not in caplog.text
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW))
    drop(ctx, spool, IDS[0], "expired", CTX_NOW + 9)                     # judged once: the first verdict stands
    assert row_of(ctx, IDS[0])["reason"] == "unbound" and spool.names() == [] and len(events(caplog)) == 2

@pytest.mark.parametrize("reason, field", [("Push now", None), ("malformed", "note"), ("malformed", None), ("expired", "at")])
def test_drop_writes_no_reason_and_no_field_outside_the_fixed_lists(tmp_path, reason, field):
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW))
    with pytest.raises(ValueError):
        drop(ctx, spool, IDS[0], reason, CTX_NOW, field=field)
    assert row_of(ctx, IDS[0]) is None and spool.names() == [IDS[0]]

def test_the_times_a_record_waits_are_the_contracts(tmp_path):
    assert (AHEAD_S, WAIT_S) == (60.0, 600.0)
    ctx, spool = declared_ctx(tmp_path)
    put(spool, IDS[0], record_at(IDS[0], CTX_NOW - 700))
    assert sweep(ctx, spool, CTX_NOW) == []
    assert row_of(ctx, IDS[0])["at"] == CTX_NOW - 700                    # an expired record's row keeps the record's time
    assert sweep(ctx, Spool(None), CTX_NOW) == []                        # a spool of no path has nothing to sweep
