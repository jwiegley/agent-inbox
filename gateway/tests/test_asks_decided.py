"""Which clause of rule 11 decided (C1.8; the coordinator's ruling of 2026-12-04, after the reading of J137): each
decision of whether a chat asks John something is logged once, `asks.decided`, by the item's id and a code from a
fixed list, and by nothing else, so that the rows he dismisses can be counted by clause without a word of any
session being read."""
import dataclasses
import json
import logging

import pytest

from agent_inbox import currency
from agent_inbox.asksrule import closed_ask, closed_clause, needs_words, words_clause
from agent_inbox.currency import CLAUSES, asks, asks_by
from agent_inbox.logrule import safe_value
from agent_inbox.shape.pages import LOCAL_ONLY
from tests.test_currency import ARES, BOUND, GONE, SESSIONS, answered, chat_of, modelled
from tests.helpers import make_ctx

OPEN = "The lanes are merged. Where should the fixture store keep its write-ahead log?"
REPORT = "The lanes are merged, and the suite passes."
YES_NO = "The lanes are merged. Shall the gateway keep the old index?"
GO_AHEAD = "The lanes are merged. Shall I proceed?"
SIGN_OFF = "The lanes are merged. What would you like me to do next?"
PICK = "Two stores would do. Which would you prefer, SQLite or Postgres?"
HEADED = "# Result\n\nThe lanes are merged.\n\nWhere should the log go?"
BOXED = "Which path should the fixture store keep?\nOptions: 1. The buffered one; 2. The synchronous one"
BOX_NOTE = "Pick a store.\n(pi-ask-user's box: answer in the session.)"
LOCAL = "Confirm the goal draft?" + LOCAL_ONLY + " for Discord Q&A."


@pytest.mark.parametrize("turn, words, closed", [
    (OPEN, "open_question", None), (REPORT, "no_question", None), (None, "no_question", None),
    (YES_NO, "closed_question", "page_yes_no"), (GO_AHEAD, "closed_question", "page_go_ahead"),
    ("All is merged. How shall I proceed?", "go_ahead", "page_go_ahead"), (SIGN_OFF, "sign_off", None),
    (PICK, "pick", "page_pick"), (HEADED, "report", None), (BOXED, "no_question", "page_box"),   # the box's own
    ("Where should the log go?\nOptions: 1. Here; 2. There", "no_question", "page_box"),        # lines end it
    (BOX_NOTE, "no_question", "page_box_note")])
def test_the_fixed_rule_names_the_clause_by_which_it_read_a_turn(turn, words, closed):
    assert (words_clause(turn), closed_clause(turn)) == (words, closed)
    assert needs_words(turn) is (words == "open_question") and closed_ask(turn) is (closed is not None)


def his_message(ctx, chat_id):
    """A message of John's in the chat, sent by the direct route as `s-1`, whose reply is `reply:send:s-1`."""
    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, op, prompt, state) "
                   "VALUES ('s-1', ?, ?, 'm-1', 'message', 'x', 'replied')", (chat_id.removeprefix("chat:"), chat_id))


def page_of(ctx, session, **more):
    chat = chat_of(ctx, session, ask=None, **more)
    chat["native"]["kind"] = "question"                              # the scanner's page, folded in
    return chat


def test_each_way_of_the_rule_has_its_code(tmp_path):
    ctx = make_ctx(tmp_path)
    direct = chat_of(ctx, ARES, paged=False, ask=None)
    assert asks_by(ctx, direct, REPORT) == (True, "not_judged")
    bound = chat_of(ctx, BOUND, ask=None)
    assert asks_by(ctx, bound, LOCAL) == (False, "local_only")
    his_message(ctx, bound["id"])
    assert asks_by(ctx, bound, REPORT, "reply:send:s-1") == (True, "reply_to_john")
    assert asks_by(ctx, bound, OPEN) == (True, "open_question")
    for turn, code in ((REPORT, "no_question"), (SIGN_OFF, "sign_off"), (HEADED, "report")):
        assert asks_by(ctx, bound, turn) == (False, code), turn
    page = page_of(ctx, GONE)
    for turn, code in ((YES_NO, "page_yes_no"), (GO_AHEAD, "page_go_ahead"), (PICK, "page_pick"),
                       (BOXED, "page_box")):
        assert asks_by(ctx, page, turn) == (True, code), turn
    assert asks_by(ctx, page, BOX_NOTE) == (False, "page_box_note")  # only the session's terminal answers it (J123)
    assert asks_by(ctx, page, OPEN) == (True, "open_question")       # a page's open question: the fixed rule's
    assert asks_by(ctx, page, SIGN_OFF) == (False, "sign_off")


def test_the_models_reading_has_its_three_codes_and_a_turn_it_is_not_given_keeps_the_fixed_rules(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: {OPEN: 0.1, REPORT: 0.95, SIGN_OFF: None}[turn], held=True)
    chat = chat_of(ctx, BOUND, ask=None)
    listed = {BOUND: dataclasses.replace(SESSIONS[ARES], id=BOUND)}
    for turn in (OPEN, REPORT, SIGN_OFF):
        assert asks_by(ctx, chat, turn, sessions=listed) == (None, "model_pending")
    answered(ctx, model)
    assert asks_by(ctx, chat, OPEN, sessions=listed) == (False, "model_no")
    assert asks_by(ctx, chat, REPORT, sessions=listed) == (True, "model_yes")
    assert asks_by(ctx, chat, SIGN_OFF, sessions=listed) == (False, "sign_off")     # its call failed: the fixed rule
    assert asks_by(ctx, chat, OPEN, sessions={}) == (True, "open_question")         # a session not listed
    assert asks_by(ctx, {**chat, "positron": True}, OPEN, sessions=listed) == (True, "open_question")
    long = "The lanes are merged. " * 500 + "Where should the log go?"
    assert asks_by(ctx, chat, long, sessions=listed) == (False, "report")           # too long to send


def decided(caplog):
    events = [json.loads(record.getMessage()) for record in caplog.records]
    return [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "asks.decided"]


def test_a_decision_is_logged_once_by_the_items_id_and_its_code_alone_and_again_when_it_changes(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    bound, page = chat_of(ctx, BOUND, ask=None), page_of(ctx, GONE)
    assert asks(ctx, bound, OPEN) is True and asks(ctx, bound, OPEN) is True
    assert decided(caplog) == [{"event": "asks.decided", "item": bound["id"], "clause": "open_question"}]
    assert asks(ctx, page, YES_NO) is True and asks(ctx, bound, OPEN) is True
    assert asks(ctx, bound, REPORT) is False                         # its next turn only reports
    assert asks(ctx, bound, OPEN) is True                            # and the one after asks again
    assert decided(caplog)[1:] == [{"event": "asks.decided", "item": page["id"], "clause": "page_yes_no"},
                                   {"event": "asks.decided", "item": bound["id"], "clause": "no_question"},
                                   {"event": "asks.decided", "item": bound["id"], "clause": "open_question"}]
    for word in ("lanes", "merged", "fixture", "Shall"):             # no word of a turn, nor its length
        assert word not in "\n".join(record.getMessage() for record in caplog.records)
    assert all(set(line) == {"event", "item", "clause"} for line in decided(caplog))


def test_every_code_is_of_the_fixed_list_and_may_be_logged_as_it_stands():
    assert CLAUSES == ("not_judged", "local_only", "reply_to_john", "page_box_note", "page_box", "page_go_ahead",
                       "page_pick", "page_yes_no", "open_question", "no_question", "closed_question", "sign_off",
                       "go_ahead", "pick", "report", "model_yes", "model_no", "model_pending")
    assert all(safe_value(code) for code in CLAUSES) and len(set(CLAUSES)) == len(CLAUSES)


def test_the_decisions_remembered_are_bounded_the_oldest_forgotten_first(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    monkeypatch.setattr(currency, "DECIDED_MOST", 1)
    ctx = make_ctx(tmp_path)
    bound, page = chat_of(ctx, BOUND, ask=None), page_of(ctx, GONE)
    asks(ctx, bound, OPEN)
    asks(ctx, page, YES_NO)                                          # the first is forgotten for the second
    asks(ctx, page, YES_NO)
    asks(ctx, bound, OPEN)
    assert [line["item"] for line in decided(caplog)] == [bound["id"], page["id"], bound["id"]]
