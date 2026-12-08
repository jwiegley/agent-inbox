# gateway/tests/test_steward_lines.py
"""The decision-89 signal (phase 2D, Task 5; contracts C8.11's "The decision-89 signal"; G-21): for each steward that
has read S1, each line that the gateway first read in an open, fresh record is a row of `steward_lines` that holds no
text; a page of the line adds its dedupe key, at most 8; a line with no page 600 s after its first read, once a pass
begun since has read the steward's location cleanly, its record still read open, is missed, and stays so; a line whose
record closes before it is paged or judged is counted no more; and `agent-inbox report`, and nothing else, gives the
counts."""
import hashlib
import json
import logging

import pytest

from agent_inbox import stewardlines
from agent_inbox.cli import main
from agent_inbox.engine import Engine
from agent_inbox.health import Health, measurements
from agent_inbox.readers.scanstate import Page, PassResult, StateView
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.stewardlines import FRESH_S, KEYS_MOST, MISSED_AFTER_S, observe, report
from agent_inbox.store import get_item, head_seq, txn
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, NIX, make_ctx, record_file, run

# Test helpers
from tests.test_question_records import EXAMPLE, steward_dir, TOPIC

T0 = CTX_NOW
LINE = EXAMPLE["line"]                                   # "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?"
STILL = LINE.replace("Q nix-4:", "Q nix-4 still open 4h:")
WHERE = "local/conductor-nix-steward"
CLOSED = {"state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}}

def scene(tmp_path, *, version=3, age_s=0, state="open"):
    """A context, and on it `steward`, a copy of the fixture steward: its topic begun at TOPIC, its steward-state.json's
    `text_version` and its CLAUDE.md's `Text version:` line at `version`, and its record nix-4, open or closed, written
    `age_s` before T0; `reader`, the reader of that copy; and `passed`, the set the engine would keep for `observe`."""
    ctx = make_ctx(tmp_path / "state")
    ctx.steward = steward_dir(tmp_path)
    (ctx.steward / "steward-state.json").write_text(json.dumps({"next_q": 6, "text_version": version, "topic_since": TOPIC}) + "\n")
    (ctx.steward / "CLAUDE.md").write_text(f"# Steward\n\nText version: {version}\n")
    record_file(ctx.steward, {**EXAMPLE, **(CLOSED if state == "closed" else {})}, age_s=age_s, now=T0)
    ctx.reader, ctx.passed = StewardReader(tmp_path), set()
    return ctx

def a_pass(now, pages=(), *, pass_started=None, clean=True, where=WHERE, kind="question", monitored=True):
    """The scanner's state holding a pass begun at `pass_started`, `now - 30` unless given, that holds `pages`, each
    `(detail, key)`, of `kind` at `where`. With `clean` false the pass has an error at the steward's own location; with
    `monitored` false it did not monitor that location at all, its `session_ids` naming another."""
    started = now - 30 if pass_started is None else pass_started
    made = tuple(Page(key, "page:" + key[:32], where, "hera", kind, detail, NIX, None, None) for detail, key in pages)
    p = PassResult(started, started + 20, made, frozenset(), frozenset() if clean else frozenset({WHERE}),
                   frozenset(), {WHERE if monitored else WHERE + "-2": NIX})
    return StateView(1, p, {}, {})

def tick(ctx, now, pages=(), *, stewards=None, **how):
    """`observe` over a snapshot at `now`: the steward's files as they stand, or `stewards`, and the pass of `a_pass`."""
    read = ctx.reader.scan() if stewards is None else stewards
    observe(ctx.db, FakeSources(now=now, stewards=read, state=a_pass(now, pages, **how)).snapshot_now(), ctx.passed)

NONE = {"stewards": 0, "lines": 0, "missed": 0, "paged_twice": 0, "undecided": 0}

def rows(ctx):
    return ctx.db.execute("SELECT * FROM steward_lines ORDER BY first_read").fetchall()

def report_out(ctx, capsys, *more):
    """`agent-inbox report --days 3650`, as tests/test_health.py's `test_report_command` runs it: its stdout. The days
    are more than the machine's clock can be off by, so that the clock decides nothing."""
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "report", "--days", "3650", *more]) == 0
    return capsys.readouterr().out

def events(caplog):
    return [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]


def test_the_numbers_are_the_contracts():
    assert (FRESH_S, MISSED_AFTER_S, KEYS_MOST) == (120.0, 600.0, 8)

def test_a_line_first_read_fresh_and_open_gets_a_row_that_holds_no_text(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    assert [(r["steward"], r["q"], r["line_sha256"], r["first_read"], r["keys"], r["missed"]) for r in rows(ctx)] == [
        ("nix-steward", "nix-4", hashlib.sha256(LINE.encode()).hexdigest(), T0, "[]", 0)]
    assert "pin nixpkgs" not in json.dumps([dict(r) for r in rows(ctx)])

@pytest.mark.parametrize("over", [dict(state="closed"), dict(age_s=121), dict(version=1), dict(version=2)])
def test_a_line_first_met_closed_late_or_before_s1_gets_no_row_ever(tmp_path, over):
    ctx = scene(tmp_path, **over); tick(ctx, T0); tick(ctx, T0 + 700)
    assert rows(ctx) == []

@pytest.mark.parametrize("text", ["# Steward\n\nText version: 2\n", "# Steward\n\nText version: 1\n"])
def test_a_steward_whose_own_text_is_before_s1_gets_no_row_whatever_its_state_says(tmp_path, text):
    ctx = scene(tmp_path)
    (ctx.steward / "CLAUDE.md").write_text(text)                                 # steward-state.json says 3
    tick(ctx, T0)
    assert rows(ctx) == []

@pytest.mark.parametrize("text", ["2", "3", None], ids=["its-text-at-2", "its-text-at-3", "its-text-unread"])
def test_a_steward_at_version_2_keeps_no_records_and_a_stray_file_of_its_is_never_counted(tmp_path, capsys, text):
    # CC-165: version 2 is agent-mail's host-routing revision, whose steward writes no question record. A record file
    # in its `questions/`, open, fresh and valid, is no line of a steward that has read S1: no row, no steward in the
    # report, and no miss when 600 s pass with no page of it.
    ctx = scene(tmp_path, version=2)
    if text is None:
        (ctx.steward / "CLAUDE.md").unlink()                                     # steward-state.json decides, and says 2
    else:
        (ctx.steward / "CLAUDE.md").write_text(f"# Steward\n\nText version: {text}\n")
    read = ctx.reader.scan()["nix-steward"]
    assert read.state.text_version == 2 and read.records["nix-4"].open           # the stray file is there, and read
    tick(ctx, T0); tick(ctx, T0 + 60, [(LINE, "k1")]); tick(ctx, T0 + 700)
    assert rows(ctx) == [] and report(ctx.db, 0) == NONE
    assert json.loads(report_out(ctx, capsys, "--json"))["steward_lines"] == NONE

def test_a_line_first_met_late_gets_no_row_when_its_file_is_rewritten(tmp_path):
    ctx = scene(tmp_path, age_s=121); tick(ctx, T0)                          # met in an older file: paged before the gateway looked
    record_file(ctx.steward, {**EXAMPLE, "blocks": ["hera-rollout"]}, now=T0 + 60)   # the same line, its file fresh again
    tick(ctx, T0 + 60); tick(ctx, T0 + 700)
    assert rows(ctx) == []                                                   # never counted, so never judged missed (C8.11)
    ctx.passed.clear()                                                       # a new process remembers nothing of it
    record_file(ctx.steward, {**EXAMPLE, "blocks": []}, now=T0 + 800); tick(ctx, T0 + 800)
    assert len(rows(ctx)) == 1                                               # the residue after a restart, which Decisions names

def test_what_is_passed_over_is_remembered_by_ids_and_hash_alone(tmp_path):
    ctx = scene(tmp_path, state="closed"); tick(ctx, T0)
    assert ctx.passed == {("nix-steward", "nix-4", hashlib.sha256(LINE.encode()).hexdigest())}

def test_a_file_120_s_old_still_counts(tmp_path):
    ctx = scene(tmp_path, age_s=120); tick(ctx, T0)
    assert report(ctx.db, 0)["lines"] == 1

def test_a_line_with_a_row_keeps_it_when_its_file_ages(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 300)                                                      # its file 300 s old by now, its record open
    assert [(r["first_read"], r["missed"]) for r in rows(ctx)] == [(T0, 0)] and ctx.passed == set()

def test_a_line_answered_before_it_was_paged_or_judged_is_counted_no_more(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    assert report(ctx.db, 0)["undecided"] == 1
    record_file(ctx.steward, {**EXAMPLE, **CLOSED}, now=T0 + 20)             # John answered it in the app, the pane never paged
    tick(ctx, T0 + 20)
    assert rows(ctx) == [] and report(ctx.db, 0) == NONE                     # never the scanner's miss (C8.11; M1)
    assert ctx.passed == {("nix-steward", "nix-4", hashlib.sha256(LINE.encode()).hexdigest())}
    tick(ctx, T0 + 60); tick(ctx, T0 + 700)                                  # clean passes since, and no page in them
    assert rows(ctx) == [] and report(ctx.db, 0) == NONE
    ctx.passed.clear(); tick(ctx, T0 + 760)                                  # nor after a restart: it is met closed
    assert rows(ctx) == []

def test_a_line_answered_between_a_clean_pass_and_its_600_s_is_counted_no_more(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0); tick(ctx, T0 + 300)                # a clean pass begun since, its 600 s not yet over
    record_file(ctx.steward, {**EXAMPLE, **CLOSED}, now=T0 + 400); tick(ctx, T0 + 400); tick(ctx, T0 + 600)
    assert rows(ctx) == [] and report(ctx.db, 0) == NONE

def test_a_line_paged_or_judged_missed_keeps_its_row_when_its_record_closes(tmp_path):
    ctx = scene(tmp_path / "paged"); tick(ctx, T0, pages=[(LINE, "k1")])
    record_file(ctx.steward, {**EXAMPLE, **CLOSED}, now=T0 + 60); tick(ctx, T0 + 60); tick(ctx, T0 + 700)
    assert [(r["first_read"], json.loads(r["keys"]), r["missed"]) for r in rows(ctx)] == [(T0, ["k1"], 0)]
    ctx = scene(tmp_path / "missed"); tick(ctx, T0); tick(ctx, T0 + 600)
    record_file(ctx.steward, {**EXAMPLE, **CLOSED}, now=T0 + 660); tick(ctx, T0 + 660); tick(ctx, T0 + 700)
    assert [(r["first_read"], r["keys"], r["missed"]) for r in rows(ctx)] == [(T0, "[]", 1)] and ctx.passed == set()
    ctx = scene(tmp_path / "both"); tick(ctx, T0)                            # its first page in the tick that reads it closed
    record_file(ctx.steward, {**EXAMPLE, **CLOSED}, now=T0 + 60); tick(ctx, T0 + 60, pages=[(LINE, "k1")])
    assert [(json.loads(r["keys"]), r["missed"]) for r in rows(ctx)] == [(["k1"], 0)]

def test_a_line_is_judged_missed_only_in_a_tick_that_reads_its_record_open(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 600, stewards={})                                         # the steward's files not read in this tick
    assert report(ctx.db, 0)["undecided"] == 1
    kept = (ctx.steward / "questions" / "nix-4.json").read_bytes()
    (ctx.steward / "questions" / "nix-4.json").unlink(); tick(ctx, T0 + 605)  # its record not among them: no evidence
    assert report(ctx.db, 0)["undecided"] == 1 and len(rows(ctx)) == 1       # neither missed nor answered
    (ctx.steward / "questions" / "nix-4.json").write_bytes(kept); tick(ctx, T0 + 610)
    assert report(ctx.db, 0) == {"stewards": 1, "lines": 1, "missed": 1, "paged_twice": 0, "undecided": 0}

def test_closing_the_record_of_another_question_or_steward_drops_nothing(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    record_file(ctx.steward, {**EXAMPLE, "q": "nix-5", "line": LINE.replace("nix-4", "nix-5"), **CLOSED}, now=T0 + 20)
    tick(ctx, T0 + 20)
    assert [r["q"] for r in rows(ctx)] == ["nix-4"] and report(ctx.db, 0)["undecided"] == 1

def test_a_page_of_the_line_is_found_by_its_text_stripped_and_trimmed(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 60, pages=[("  \x1b[1m" + LINE + "\x1b[0m \n", "k1")])
    assert report(ctx.db, 0) == {"stewards": 1, "lines": 1, "missed": 0, "paged_twice": 0, "undecided": 0}

def test_a_page_in_the_pass_of_the_first_read_is_the_lines_page(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0, pages=[(LINE, "k1")])
    assert [(r["first_read"], json.loads(r["keys"])) for r in rows(ctx)] == [(T0, ["k1"])]

def test_a_page_from_another_session_or_of_another_kind_is_no_page_of_the_line(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 60, pages=[(LINE, "k1")], where="local/ares-pipeline")     # another session printed the same text
    tick(ctx, T0 + 61, pages=[(LINE, "k2")], kind="error")                    # at the steward's location, and no question
    tick(ctx, T0 + 62, pages=[("Q nix-4: something else: A x, B y?", "k3"), (LINE + " ", "k4")])   # other words; its own, trimmed
    assert json.loads(rows(ctx)[0]["keys"]) == ["k4"]

def test_missed_needs_600_s_and_a_clean_pass_begun_after_the_first_read(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    tick(ctx, T0 + 599); assert report(ctx.db, 0)["undecided"] == 1
    tick(ctx, T0 + 600, pass_started=T0 - 5); assert report(ctx.db, 0)["undecided"] == 1        # the pass began before the read
    tick(ctx, T0 + 600, pass_started=T0); assert report(ctx.db, 0)["undecided"] == 1            # and one begun at it, not after
    tick(ctx, T0 + 600, clean=False); assert report(ctx.db, 0)["undecided"] == 1               # the location not read cleanly
    tick(ctx, T0 + 600, monitored=False); assert report(ctx.db, 0)["undecided"] == 1           # nor monitored at all by the pass
    tick(ctx, T0 + 600); assert report(ctx.db, 0) == {"stewards": 1, "lines": 1, "missed": 1, "paged_twice": 0, "undecided": 0}
    tick(ctx, T0 + 660, pages=[(LINE, "k1")]); assert report(ctx.db, 0)["missed"] == 1          # judged missed, it stays so (ruling 12)

def test_no_line_is_judged_while_the_snapshot_holds_no_pass(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    observe(ctx.db, FakeSources(now=T0 + 700, stewards=ctx.reader.scan(), state=None).snapshot_now(), ctx.passed)
    observe(ctx.db, FakeSources(now=T0 + 700, stewards=ctx.reader.scan(), state=StateView(1, None, {}, {})).snapshot_now(),
            ctx.passed)
    assert report(ctx.db, 0)["undecided"] == 1

def test_a_line_paged_is_never_missed(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0); tick(ctx, T0 + 60, pages=[(LINE, "k1")])
    tick(ctx, T0 + 700)                                                      # a clean pass since, and no page in it
    tick(ctx, T0 + 760, pages=[(LINE, "k1")])                                # the same key again adds nothing
    assert [(json.loads(r["keys"]), r["missed"]) for r in rows(ctx)] == [(["k1"], 0)]
    ctx = scene(tmp_path / "late"); tick(ctx, T0)
    tick(ctx, T0 + 700, pages=[(LINE, "k1")])                                # its first page, in the pass that would judge it
    assert [(json.loads(r["keys"]), r["missed"]) for r in rows(ctx)] == [(["k1"], 0)]

def test_two_dedupe_keys_are_paged_twice_and_at_most_eight_are_kept(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    for n in range(10):
        tick(ctx, T0 + 60 + n, pages=[(LINE, f"k{n}")])
    assert report(ctx.db, 0)["paged_twice"] == 1
    assert json.loads(rows(ctx)[0]["keys"]) == [f"k{n}" for n in range(8)]

def test_two_keys_in_one_pass_are_paged_twice(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0, pages=[(LINE, "k1"), (LINE, "k2"), (LINE, "k1")])
    assert json.loads(rows(ctx)[0]["keys"]) == ["k1", "k2"] and report(ctx.db, 0)["paged_twice"] == 1

def test_the_4_hour_line_is_a_line_of_its_own(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0)
    record_file(ctx.steward, {**EXAMPLE, "line": STILL}, now=T0 + 14400); tick(ctx, T0 + 14400)   # rewritten in its 4-hour form
    assert [(r["line_sha256"], r["first_read"]) for r in rows(ctx)] == [
        (hashlib.sha256(LINE.encode()).hexdigest(), T0), (hashlib.sha256(STILL.encode()).hexdigest(), T0 + 14400)]

def test_a_line_that_utf_8_cannot_carry_is_hashed_all_the_same(tmp_path):
    ctx = scene(tmp_path)
    odd = LINE.replace("pin nixpkgs", "pin \ud800 nixpkgs")                  # a lone surrogate, which JSON's \ud800 gives
    record_file(ctx.steward, {**EXAMPLE, "line": odd, "ask": "pin \ud800 nixpkgs to 24.11"}, now=T0)
    tick(ctx, T0, pages=[(odd, "k1")])
    assert [(r["q"], json.loads(r["keys"])) for r in rows(ctx)] == [("nix-4", ["k1"])]

def test_a_tick_that_changes_nothing_writes_nothing_and_takes_no_write_lock(tmp_path):
    ctx = scene(tmp_path); tick(ctx, T0, pages=[(LINE, "k1")])
    ran = []
    ctx.db.set_trace_callback(ran.append)
    try:
        tick(ctx, T0 + 5, pages=[(LINE, "k1")]); tick(ctx, T0 + 700)
    finally:
        ctx.db.set_trace_callback(None)
    assert ran and all(statement.startswith("SELECT ") for statement in ran)   # no BEGIN, no INSERT, no UPDATE
    tick(ctx, T0 + 701, pages=[(LINE, "k2")])                                  # and a change is one transaction
    assert json.loads(rows(ctx)[0]["keys"]) == ["k1", "k2"] and not ctx.db.in_transaction

def test_it_changes_no_item_raises_no_notice_and_appends_no_event(tmp_path):
    ctx = scene(tmp_path); head = head_seq(ctx.db)
    tick(ctx, T0); tick(ctx, T0 + 600)
    assert head_seq(ctx.db) == head and "steward_lines" not in Health(ctx).snapshot(T0 + 600)

def test_the_report_counts_each_kind_of_row_and_the_distinct_stewards(tmp_path):
    ctx = make_ctx(tmp_path)
    kept = [("nix-steward", "nix-1", "a" * 64, T0, "[]", 0),                  # undecided
            ("nix-steward", "nix-2", "b" * 64, T0, "[]", 1),                  # missed
            ("nix-steward", "nix-3", "c" * 64, T0, '["k1"]', 0),              # paged once
            ("ares-steward", "ares-1", "d" * 64, T0, '["k1", "k2"]', 0),      # paged twice
            ("ares-steward", "ares-2", "e" * 64, T0, '["k1", "k2", "k3"]', 1),   # judged missed, then paged under three keys
            ("clio-steward", "clio-1", "f" * 64, T0 - 1, "[]", 0)]            # first read before `since`
    with txn(ctx.db):
        ctx.db.executemany("INSERT INTO steward_lines VALUES (?, ?, ?, ?, ?, ?)", kept)
    assert report(ctx.db, T0) == {"stewards": 2, "lines": 5, "missed": 2, "paged_twice": 2, "undecided": 1}
    assert report(ctx.db, T0 + 1) == {"stewards": 0, "lines": 0, "missed": 0, "paged_twice": 0, "undecided": 0}

def test_the_report_counts_the_lines_first_read_in_its_days_and_prints_c8_11s_line(tmp_path, capsys):
    ctx = scene(tmp_path); tick(ctx, T0); tick(ctx, T0 + 600)                # one line, judged missed
    counts = {"stewards": 1, "lines": 1, "missed": 1, "paged_twice": 0, "undecided": 0}
    assert measurements(ctx.db, ctx.cfg.tz, T0 + 700, 1)["steward_lines"] == counts
    assert measurements(ctx.db, ctx.cfg.tz, T0 + 3 * 86400, 1)["steward_lines"]["lines"] == 0    # first read before its days
    assert json.loads(report_out(ctx, capsys, "--json"))["steward_lines"] == counts
    assert report_out(ctx, capsys).splitlines()[-1] == "Steward lines: 1 from 1 stewards · missed 1 · paged twice 0 · undecided 0"


# The engine's part: `observe` once a tick, after the pages are registered, over the set it keeps while it lives.

def engine_tick(engine, ctx, now, pages=()):
    """One tick of `engine` over the steward's files as they stand and a new pass at `now` that holds `pages`."""
    engine.sources = FakeSources(now=now, stewards=ctx.reader.scan(), state=a_pass(now, pages), state_changed=True)
    return run(engine.tick())

def test_the_engine_observes_each_tick_and_keeps_what_was_passed_over(tmp_path):
    ctx = scene(tmp_path, age_s=121)
    engine = Engine(ctx, FakeSources(now=T0, stewards={}))
    assert engine._lines_passed == set()
    engine_tick(engine, ctx, T0)
    assert rows(ctx) == [] and len(engine._lines_passed) == 1                 # met late: passed over, by this engine
    record_file(ctx.steward, {**EXAMPLE, "blocks": []}, now=T0 + 5)           # the same line, its file fresh again
    engine_tick(engine, ctx, T0 + 5, pages=[(LINE, "k0")])
    assert rows(ctx) == []                                                   # the engine kept it from tick to tick
    record_file(ctx.steward, {**EXAMPLE, "line": STILL}, now=T0 + 10)         # its 4-hour line, written as the gateway watches
    engine_tick(engine, ctx, T0 + 10, pages=[(STILL, "k1")])
    assert [(r["line_sha256"], r["first_read"], json.loads(r["keys"])) for r in rows(ctx)] == [
        (hashlib.sha256(STILL.encode()).hexdigest(), T0 + 10, ["k1"])]
    assert get_item(ctx.db, "page:k1") is None                               # the page is its steward's question, as before

def test_a_failure_of_the_signal_is_logged_as_shape_failed_and_stops_no_tick(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = scene(tmp_path)
    def broken(db, snap, passed):
        raise RuntimeError(LINE)
    monkeypatch.setattr(stewardlines, "observe", broken)
    engine = Engine(ctx, FakeSources(now=T0, stewards={}))
    engine_tick(engine, ctx, T0)
    assert [{k: v for k, v in e.items() if k != "at"} for e in events(caplog) if e.get("item") == "steward_lines"] == [
        {"event": "shape.failed", "item": "steward_lines", "error": "runtimeerror"}]
    assert "pin nixpkgs" not in caplog.text
    assert get_item(ctx.db, "stq:nix-steward:nix-4") is not None             # the rest of the tick went on
