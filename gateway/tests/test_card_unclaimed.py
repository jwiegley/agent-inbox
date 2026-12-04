"""Why no call's own item claims a router card that is shown (C8.13, "One row, not two"; the coordinator's ruling of
2026-12-04): a card that comes into the stream for a session's box is one that John can often meet only at the
terminal, and nothing recorded why the session's own record did not give the row. Each such card is logged once at
its registration, `card.unclaimed`, with the item's id and a code of a fixed list and nothing else."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.logrule import safe_value
from agent_inbox.piasks import CARD_WHY
from agent_inbox.readers.pinative import NONE, unknown
from agent_inbox.readers.routerstore import RouterRow
from tests.helpers import router_row, run
from tests.test_piasks import ASKED, PI, SID, T0, engine_of, kept, listing, pending, state_of, tick

BOX = {"body": "", "question": "Which store?", "options": {"1": "SQLite", "2": "Postgres"}, "selected": 1, "tool": "pi",
       "fingerprint": "c" * 64}                                      # a Pi box as the scanner reads one
CARD = "qna:00000000cccc"
ROW = RouterRow(**router_row(id="00000000cccc", location="local/pi-work", identity={"session": SID, "tool": "pi"},
                             created=T0 + 1, snapshot=BOX))


def why(caplog):
    events = [json.loads(record.getMessage()) for record in caplog.records]
    return [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "card.unclaimed"]


def said(code):
    return [{"event": "card.unclaimed", "item": CARD, "why": code}]


@pytest.fixture
def logged(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    return caplog


def test_a_card_shown_on_a_reading_of_none_says_so_once_and_with_nothing_else(tmp_path, logged):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0 + 5, NONE, router_rows=[ROW])
    assert state_of(ctx, CARD)[:2] == ("open", "blocking")
    assert why(logged) == said("none")
    tick(ctx, engine, T0 + 10, NONE, router_rows=[ROW])
    tick(ctx, engine, T0 + 15, pending(), router_rows=[ROW])
    assert why(logged) == said("none")                               # once, at its registration
    text = "\\n".join(record.getMessage() for record in logged.records)
    for word in ("Which store", "SQLite", "Postgres", "pi-work"):    # no word of the box, nor its session's title
        assert word not in text


@pytest.mark.parametrize("reading, code", [
    (unknown("remote-failed"), "unknown.remote-failed"), (unknown("no-file"), "unknown.no-file"),
    (unknown("Not a code!"), "unknown.other"), (dataclasses.replace(unknown("x"), cause=None), "unknown"),
    (None, "no_reading")])
def test_a_card_shown_with_nothing_proved_of_its_session_names_the_readers_cause(tmp_path, logged, reading, code):
    # (the waits that settle a card before it is shown are none in this module: `conftest.settled_at_once`)
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0 + 5, reading, router_rows=[ROW])
    assert state_of(ctx, CARD)[:2] == ("open", "blocking") and why(logged) == said(code)


def test_a_session_that_no_reader_reads_says_so(tmp_path, logged):
    for name, sessions in (("codex", {SID: dataclasses.replace(PI, tool="codex")}), ("unlisted", {})):
        ctx, engine = engine_of(tmp_path / name)
        logged.clear()
        tick(ctx, engine, T0 + 5, NONE, sessions=sessions, router_rows=[ROW])
        assert state_of(ctx, CARD)[:2] == ("open", "blocking") and why(logged) == said("not_read"), name
    ctx, engine = engine_of(tmp_path / "no-reader")
    ctx.pinative = None                                              # a gateway with no reader at all
    ctx.clock.t = T0 + 5
    engine.sources = listing(T0 + 5, router_rows=[ROW])
    logged.clear()
    run(engine.tick())
    assert state_of(ctx, CARD)[:2] == ("open", "blocking") and why(logged) == said("not_read")


def test_a_card_that_is_the_row_before_a_pending_calls_item_says_so_and_one_that_a_call_claims_says_nothing(
        tmp_path, logged):
    ctx, engine = engine_of(tmp_path / "row")
    tick(ctx, engine, T0, kept())                                    # a call that the inbox does not answer
    tick(ctx, engine, T0 + 5, kept(), router_rows=[ROW])             # and a card that a tap does: the card is the row
    assert state_of(ctx, CARD)[:2] == ("open", "blocking") and why(logged) == said("pending_card_is_row")
    logged.clear()
    ctx, engine = engine_of(tmp_path / "claimed")
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 5, pending(), router_rows=[ROW])          # the call's item is the row: never in the stream
    assert state_of(ctx, CARD)[2] == "superseded" and why(logged) == []


def test_a_reading_older_than_the_card_and_a_call_that_is_over_have_codes_of_their_own(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, NONE)
    snap = listing(T0 + 60, router_rows=[ROW]).snapshot_now()
    card = {"id": CARD, "asker": {"session_id": SID}, "state": "open", "stream": "blocking"}
    since = T0 + 30                                                  # when the router made the card's row

    def with_reading(reading, at):
        engine._native = {} if reading is None else {SID: (reading, at)}
        engine._shaped_calls = None
        return engine._unclaimed(card, PI, since, snap)
    assert with_reading(NONE, T0 + 20) == "none_old" and with_reading(NONE, since) == "none_old"
    assert with_reading(NONE, T0 + 31) == "none"
    assert with_reading(pending(), T0 + 20) == "pending_old" and with_reading(pending(), since) == "pending_old"
    engine._over = lambda item_id: True                              # its session was seen halted since
    assert with_reading(pending(), T0 + 31) == "pending_over"
    engine._over = lambda item_id: False
    engine._calls_shaped = lambda snap: {}                           # a call that could not be shaped
    assert with_reading(pending(), T0 + 31) == "pending_unshaped"
    assert with_reading(None, 0.0) == "no_reading"
    assert engine._unclaimed(card, None, since, snap) == "not_read"


def test_the_codes_are_a_fixed_list_and_each_may_be_logged_as_it_stands():
    assert CARD_WHY == ("not_read", "no_reading", "none", "none_old", "unknown", "unknown.<cause>", "unknown.other",
                        "pending_old", "pending_over", "pending_unshaped", "pending_card_is_row")
    assert all(safe_value(code) for code in CARD_WHY if "<" not in code)
    assert safe_value("unknown.too-many-directories") and len("unknown.too-many-directories") <= 40
