"""A session's own question whose answer was not delivered comes back while its record still holds the call
pending (the contracts' C8.21 as CC-167 amends it; John's J189): the question open again in its run, with the line
of the answer that was not delivered; never for a call that has a result; and no notice shown only to be taken
away. The sessions are scripted ones, a Claude session's dialog (`tests.test_claude_answer`) and a Pi session's
input form (`tests.test_typed_ask`); the tries are driven by the test's clock."""
import json

import pytest

from agent_inbox import redelivery
from agent_inbox.readers import claudenative
from agent_inbox.readers.pinative import judge, unknown
from agent_inbox.redelivery import DELAYS_S, NOTICE_AFTER_S, WINDOW_S, read_waits
from agent_inbox.store import get_item, open_items
from tests import test_typed_ask as form
from tests.helpers import CTX_NOW, run
from tests.test_claude_answer import ID, made, state
from tests.test_claudenative import SID, lines
from tests.test_native_answer import answer, receipt
from tests.test_pinative import lines as pi_lines
from tests.test_redelivery import SCROLLED, act, audit, notices, turn, wait
from tests.test_typed_answer import reply

LINE = f"Not delivered: {SCROLLED}"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    from agent_inbox.executors import native
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def read(ctx, pane, *, proves=True):
    """The reader's reading of the session as its transcript now stands, or one that proves nothing; and a tick."""
    reading = claudenative.judge(lines(*pane.entries), whole=True) if proves else unknown("unread")
    ctx.pinative.now = {SID: (reading, CTX_NOW)}
    run(ctx.engine.tick())


def ended(tmp_path, monkeypatch, *, read_before=True):
    """A question whose answer's tries ended at once, the pane scrolled: `(ctx, pane)`. With `read_before` false
    the reader holds no reading of the session when they end."""
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"scrolled"}))
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    if not read_before:
        ctx.pinative.now = {}
    answer(ctx, item, "2")
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset())
    assert state(ctx) == ("undelivered", None, "not_delivered")
    return ctx, pane


def test_a_question_whose_answer_was_not_delivered_comes_back_while_its_record_holds_the_call(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    assert notices(ctx) == [] and wait(ctx)["notice"] is None        # its notice waits for the question itself
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None)
    item = get_item(ctx.db, ID)
    assert item["answer"]["choice"] == "2" and item["answer"]["hold_id"] is None
    assert item["answer"]["receipt"] == receipt(ctx) == {**receipt(ctx), "state": "undelivered", "code": "scrolled",
                                                         "text": LINE}
    assert [(one["key"], one["enabled"]) for one in item["options"]] == [("1", True), ("2", True), ("3", True)]
    assert item["escapes"]["reply"]["enabled"] is True               # its own escapes, as its call shapes them
    assert wait(ctx) is None and notices(ctx) == []
    assert [(one["target"], one["reason"], one["answer_id"]) for one in audit(ctx, "answer-returned")] == [
        (ID, "scrolled", ctx.answer_id)]
    assert turn(ctx, NOTICE_AFTER_S + 3600) == [] and notices(ctx) == [] and state(ctx)[0] == "open"
    read(ctx, pane)                                                  # and it stays, a tick after
    assert state(ctx) == ("open", "blocking", None) and len(audit(ctx, "answer-returned")) == 1


def test_it_is_answered_again_as_any_question_and_the_new_answers_line_takes_the_old_ones_place(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    read(ctx, pane)
    pane.mode = "0"
    status, _ = answer(ctx, get_item(ctx.db, ID), "3", again=False)
    assert status == 202 and pane.keys == ["Down", "Down", "Enter"]
    assert state(ctx)[0] == "answered" and receipt(ctx)["state"] == "recorded"


def test_it_comes_back_after_the_ten_minutes_of_tries_and_not_while_they_last(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.mode = "1"
    answer(ctx, item, "2")
    read(ctx, pane)
    assert state(ctx) == ("delivering", None, None)                  # his answer is on its way: not to be given again
    while state(ctx)[0] == "delivering":
        read(ctx, pane)
        assert state(ctx)[0] == "delivering"
        turn(ctx, wait(ctx)["next_at"] - ctx.clock.now())
    assert state(ctx) == ("undelivered", None, "not_delivered") and notices(ctx) == []
    assert ctx.clock.now() - CTX_NOW > WINDOW_S - 60 and pane.keys == []
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None) and get_item(ctx.db, ID)["answer"]["receipt"]["text"] == LINE
    assert wait(ctx) is None and notices(ctx) == []


def test_it_does_not_come_back_for_a_call_that_has_a_result(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    pane.mode = "0"
    pane.choose(1)                                                   # answered at the terminal meanwhile
    read(ctx, pane)
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert audit(ctx, "answer-returned") == []
    assert turn(ctx, NOTICE_AFTER_S) == [] and wait(ctx) is None and notices(ctx) == []
    read(ctx, pane)
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_reading_that_proves_nothing_brings_nothing_back(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    read(ctx, pane, proves=False)
    assert state(ctx) == ("undelivered", None, "not_delivered") and audit(ctx, "answer-returned") == []
    ctx.pinative.now = {}
    run(ctx.engine.tick())
    assert state(ctx) == ("undelivered", None, "not_delivered")


def test_a_question_that_does_not_come_back_has_its_notice_after_a_quarter_of_a_minute(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    assert wait(ctx)["notice_at"] == ctx.clock.now() + NOTICE_AFTER_S == ctx.clock.now() + 15
    assert turn(ctx, NOTICE_AFTER_S - 1) == [] and notices(ctx) == []
    assert turn(ctx, 1) == []
    [notice] = notices(ctx)
    assert notice["ask"] == f"Your answer 2 to claude-work was not delivered: {SCROLLED}"
    assert (notice["notice_action"], notice["about"]) == ("undelivered", {"item_id": ID, "key": "2"})
    assert wait(ctx)["notice"] == notice["id"] and wait(ctx)["notice_at"] is None
    assert turn(ctx, 3600) == [] and len(notices(ctx)) == 1          # once


def test_a_question_that_comes_back_before_its_notice_is_due_never_has_one(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch, read_before=False)      # the reader read nothing when the tries ended
    read(ctx, pane)                                                  # and reads the call pending a tick later
    assert state(ctx) == ("open", "blocking", None) and notices(ctx) == []
    assert turn(ctx, NOTICE_AFTER_S) == [] and notices(ctx) == []    # no row shown only to be taken away
    assert ctx.db.execute("SELECT COUNT(*) FROM items WHERE id LIKE 'pipe:not-delivered:%'").fetchone()[0] == 0


@pytest.mark.parametrize("marked_read", [False, True])
def test_a_question_that_comes_back_under_its_notice_takes_the_notice_away(tmp_path, monkeypatch, marked_read):
    ctx, pane = ended(tmp_path, monkeypatch, read_before=False)      # as one that a gateway before this left so
    turn(ctx, NOTICE_AFTER_S)
    [notice] = notices(ctx)
    if marked_read:
        from agent_inbox.lifecycle import mark_read
        from agent_inbox.store import put_item
        out, _ = mark_read(notice, ctx.clock.now(), ctx.cfg.tz, noise=False)
        put_item(ctx.db, out, ctx.clock.now(), ctx.tag_key)
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None) and wait(ctx) is None and notices(ctx) == []
    assert get_item(ctx.db, notice["id"])["state"] == ("marked_read" if marked_read else "cleared")
    assert act(ctx, notice["id"], "redeliver")[1]["error"]["code"] == "item_changed"
    assert state(ctx) == ("open", "blocking", None)


def test_the_notices_own_acts_still_work_while_it_stands(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch, read_before=False)
    turn(ctx, NOTICE_AFTER_S)
    [notice] = notices(ctx)
    assert act(ctx, notice["id"], "reanswer") == (200, {"item_id": ID, "state": "open"})
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None) and audit(ctx, "answer-returned") == []


def test_it_comes_back_with_the_escapes_that_its_call_shapes_now_and_not_those_it_was_kept_with(tmp_path, monkeypatch):
    from agent_inbox.store import put_item
    ctx, pane = ended(tmp_path, monkeypatch)
    kept = get_item(ctx.db, ID)
    off = {"enabled": False, "via": None, "reason": "A typed answer: answer at the terminal"}
    put_item(ctx.db, {**kept, "escapes": {**kept["escapes"], "reply": off}}, ctx.clock.now(), ctx.tag_key)
    read(ctx, pane)
    assert state(ctx) == ("open", "blocking", None) and get_item(ctx.db, ID)["escapes"]["reply"]["enabled"] is True


def test_the_notice_waits_for_a_sessions_own_call_and_for_no_other_item(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert redelivery.own_call(item) is True
    assert redelivery.own_call({**item, "id": "qna:" + item["id"][5:]}) is False          # a router card
    assert redelivery.own_call({**item, "native": {**item["native"], "tool_use_id": None}}) is False


def test_the_notice_of_an_item_that_is_no_sessions_own_call_is_raised_at_once_as_ever(tmp_path, monkeypatch):
    from agent_inbox.store import txn
    monkeypatch.setattr(redelivery, "NOT_DELIVERED_FINAL", frozenset({"scrolled"}))
    ctx, pane, item = made(tmp_path)
    card = {**item, "id": "qna:" + item["id"][5:], "state": "sending",
            "answer": {"choice": 2, "text": None, "hold_id": None, "due_at": None}}
    with txn(ctx.db):                                                # a router card, whose answer the router writes
        redelivery.keep(ctx, card, {"device_id": ctx.device, "answer_id": "a" * 26}, "scrolled", ctx.clock.now())
    [notice] = notices(ctx)                                          # nothing gives a card back: its notice at once
    kept = read_waits(ctx.db)[card["id"]]
    assert kept["notice"] == notice["id"] and kept["notice_at"] is None and notice["about"]["item_id"] == card["id"]


def test_the_notice_waits_whatever_the_reader_reads_when_the_tries_end(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch, read_before=False)      # no reading at all when they end
    assert notices(ctx) == [] and wait(ctx)["notice"] is None
    assert wait(ctx)["notice_at"] == ctx.clock.now() + NOTICE_AFTER_S
    assert turn(ctx, NOTICE_AFTER_S - 1) == [] and notices(ctx) == []
    assert turn(ctx, 1) == [] and len(notices(ctx)) == 1             # the question did not come back: its notice


def test_the_late_notice_is_raised_once_whoever_asks_for_it(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    turn(ctx, NOTICE_AFTER_S)
    [notice] = notices(ctx)
    redelivery._notice_late(ctx, ID, get_item(ctx.db, ID), ctx.clock.now())
    assert [one["id"] for one in notices(ctx)] == [notice["id"]] and wait(ctx)["notice"] == notice["id"]
    redelivery._notice_late(ctx, "page:none", get_item(ctx.db, ID), ctx.clock.now())
    assert len(notices(ctx)) == 1


def test_no_record_holds_a_word_of_the_question_or_the_answer(tmp_path, monkeypatch):
    ctx, pane = ended(tmp_path, monkeypatch)
    read(ctx, pane)
    [record] = audit(ctx, "answer-returned")
    assert set(record) == {"op", "at", "seq", "target", "device_id", "answer_id", "reason"}
    assert "store" not in json.dumps(record).lower()


# A Pi session's question with no options (CC-166), whose typed answer did not match.

def test_a_pi_question_with_no_options_comes_back_with_the_line_of_the_words_that_were_not_entered(tmp_path):
    ctx, pane = form.made(tmp_path)
    pane.mangle = lambda text: text[:7]
    assert reply(ctx, form.TEXT, form.ID)[0] == 202
    assert form.state(ctx) == ("undelivered", None, "not_delivered") and pane.text == ""
    assert [one for one in open_items(ctx.db) if one["id"].startswith("pipe:")] == []
    pane.mangle = None
    ctx.pinative.now = {form.SID: (judge(pi_lines(*pane.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    item = get_item(ctx.db, form.ID)
    assert (item["state"], item["stream"], item["options"]) == ("open", "blocking", [])
    assert item["escapes"]["reply"] == form.ONLY_TEXT
    assert item["answer"]["receipt"]["text"] == "Not delivered: the typed text did not match; nothing was entered"
    assert read_waits(ctx.db) == {}
    assert reply(ctx, form.TEXT, form.ID)[0] == 202                  # and his words again, which land this time
    assert receipt(ctx)["state"] == "recorded" and form.state(ctx)[0] == "answered"


def test_the_delays_of_the_tries_are_as_they_were():
    assert DELAYS_S == (5.0, 15.0, 30.0) and WINDOW_S == 600.0 and NOTICE_AFTER_S == 15.0


# The development fleet's word for a Reply (C4.6; the coordinator's word of 2026-12-08): `dev-fleet set <title>
# undelivered=<cause>` keeps his typed reply from its executor as it keeps a tap's answer, so that a browser case
# can see a reply that was not delivered and the question back with his words. Production reads nothing of it.

def typed_made(tmp_path):
    from tests.test_typed_answer import made as claude_typed
    return claude_typed(tmp_path)


def test_the_fleets_word_ends_a_fixture_sessions_reply_at_once_and_the_question_comes_back_with_his_words(tmp_path):
    from tests.test_redelivery import fleet_says
    ctx, pane = typed_made(tmp_path)
    fleet_says(ctx, {"claude-work": "at_terminal"})
    assert reply(ctx, "Teal, of course")[0] == 202
    assert pane.keys == [] and pane.calls == []                      # the executor was not called: nothing looked
    assert state(ctx) == ("undelivered", None, "not_delivered")
    assert receipt(ctx) == {**receipt(ctx), "state": "undelivered", "code": "at_terminal",
                            "text": "Not delivered: answer at the terminal"}
    read(ctx, pane)                                                  # the reader's next round and a tick (CC-167)
    back = get_item(ctx.db, ID)
    assert (back["state"], back["stream"]) == ("open", "blocking") and notices(ctx) == []
    assert back["answer"]["receipt"]["text"] == "Not delivered: answer at the terminal"
    assert back["answer"]["text"] == "Teal, of course"               # his words, for the page to give back
    assert back["escapes"]["reply"]["enabled"] is True
    fleet_says(ctx, {})                                              # the word taken back: his reply is typed
    ctx.clock.advance(120)
    assert reply(ctx, "Teal, of course")[0] == 202
    assert ("type", "Teal, of course") in pane.keys and receipt(ctx)["state"] == "recorded"


def test_a_cause_that_waiting_mends_keeps_the_reply_and_tries_it_again(tmp_path):
    from tests.test_redelivery import fleet_says
    ctx, pane = typed_made(tmp_path)
    fleet_says(ctx, {"claude-work": "box_open"})
    assert reply(ctx, "Teal, of course")[0] == 202
    assert state(ctx) == ("delivering", None, None) and pane.keys == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("retrying", "box_open")
    assert wait(ctx)["op"] == "reply" and wait(ctx)["next_at"] == ctx.clock.now() + DELAYS_S[0]
    assert turn(ctx, DELAYS_S[0]) == [ID] and pane.keys == [] and wait(ctx)["tries"] == 2
    fleet_says(ctx, {})
    assert turn(ctx, DELAYS_S[1]) == [ID]
    assert ("type", "Teal, of course") in pane.keys and receipt(ctx)["state"] == "recorded"


def test_production_types_the_reply_whatever_a_fleet_file_under_its_state_says(tmp_path):
    from tests.test_redelivery import fleet_says
    ctx, pane = typed_made(tmp_path)
    assert ctx.cfg.env == "prod"
    fleet_says(ctx, {"claude-work": "at_terminal"}, development=False)
    assert reply(ctx, "Teal, of course")[0] == 202
    assert ("type", "Teal, of course") in pane.keys and receipt(ctx)["state"] == "recorded"
