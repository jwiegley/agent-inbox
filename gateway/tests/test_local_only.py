"""The director's notice of a Pi session's goal draft that it could not verify is no item of the Inbox (John's
J148 of 2026-12-04, of "Confirm Goal Draft: local interaction required; the complete pending draft and live
controls could not be verified for Discord Q&A": "It presents *nothing* useful to me, and I don't ever want to see
entries like this. They just force me to mark them read so they disappear from the inbox. They have no utility
whatsoever."). The scanner pages it as a question of the session's, with no question id, and the engine folded it
into the session's chat as any prose question; it asks nothing that can be answered here. So the engine passes such
a page over, as it passes a stall over (J92): no message, no chat, no page, no number. And a chat that a gateway
before this rule left standing on one leaves as asking nothing, and does not come back. It is known by the
director's fixed words at the end of its text, and by nothing else."""
import dataclasses
import json
import logging

import pytest

from agent_inbox import currency, engine
from agent_inbox.api.reads import current_counts
from agent_inbox.currency import asks
from agent_inbox.readers.scanstate import Page
from agent_inbox.shape.pages import LOCAL_ONLY, local_only, local_only_page
from agent_inbox.store import get_item
from tests.helpers import open_ids
from tests.test_engine_register import DEV_PROSE, PROSE_ASK, PROSE_PAGE, PROSE_SESSION, ProseFleet, agent_messages

WORDS = ": local interaction required; the complete pending draft and live controls could not be verified"
DRAFT = "Confirm Goal Draft" + WORDS + " for Discord Q&A."
DRAFT_PAGE = {"where": "local/dev-prose", "question": DRAFT, "status": "waiting"}
CHAT = f"chat:{PROSE_SESSION}"


# The words.

@pytest.mark.parametrize("text", [
    DRAFT,
    DRAFT + "\n", DRAFT + "  \n\n",                                  # white space after them is no text
    "Confirm Sisyphus Goal Draft" + WORDS + " for Discord Q&A.",    # whatever stands before them
    "A longer question, of two sentences. Shall this goal be made?" + WORDS + " for Discord Q&A.",
    "Line one\nline two" + WORDS + " for Discord Q&A.",
    "Confirm Goal Draft" + WORDS.replace(" the complete", "\nthe complete") + " for\nDiscord Q&A.",   # wrapped
    "Confirm Goal Draft" + WORDS + " for Discord Q&A",              # with no full stop
    "Confirm Goal Draft" + WORDS + ".",                             # naming no place
    "Confirm Goal Draft" + WORDS,
    "Confirm Goal Draft" + WORDS + " for another channel.",
    "Confirm: local interaction required; as the last notice said" + WORDS + " for Discord Q&A.",   # the last of them
])
def test_a_text_that_ends_with_the_directors_words_is_the_notice(text):
    assert local_only(text)


@pytest.mark.parametrize("text", [
    None, "", "Confirm Goal Draft",
    "How would you weigh append speed against durability here, and why?",
    DRAFT + "\n\nShall I go on?",                                    # the words, and then a question after them
    DRAFT + " Answer in the session.",
    "Confirm Goal Draft: local interaction required",               # a part of them
    "Confirm Goal Draft" + WORDS.replace("could not", "could"),
    "Confirm Goal Draft" + WORDS.upper(),
    "Confirm Goal Draft" + WORDS + " for " + "a" * 80 + ".",        # more after `for` than a place's name
    "Confirm Goal Draft" + WORDS + " for Discord Q&A.\nfor now.",
    WORDS.removeprefix(": ") + " for Discord Q&A.",                 # with nothing asked before them
    WORDS + " for Discord Q&A.", "  " + WORDS + " for Discord Q&A.",
])
def test_no_other_text_is(text):
    assert not local_only(text)


def test_the_words_are_the_directors_own_as_the_page_has_them():
    assert LOCAL_ONLY == WORDS
    page = (__import__("pathlib").Path(__file__).parents[2] / "web/src/core/stream/model.ts").read_text()
    assert f'LOCAL_ONLY = "{WORDS}"' in page                         # the page's rule reads the same words


def test_only_a_question_page_is_the_notice_and_its_text_is_read_as_it_is_served():
    fleet_page = Page(key="0" * 64, item_id="page:" + "0" * 32, where="local/dev-prose", host="hera", kind="question",
                      detail=DRAFT, session_id=PROSE_SESSION, question_id=None, discussion_id=None)
    assert local_only_page(fleet_page)
    assert local_only_page(dataclasses.replace(fleet_page, detail="\x1b[1m" + DRAFT + "\x1b[0m"))   # as it is served
    for kind in ("error", "steward", "held", "stall"):               # the scanner's own lines are not read for it
        assert not local_only_page(dataclasses.replace(fleet_page, kind=kind))
    assert not local_only_page(dataclasses.replace(fleet_page, detail=DRAFT + " And more."))


# A page of it.

def nothing_of_it(fleet):
    db = fleet.ctx.db
    assert open_ids(fleet.ctx) == [] and db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM events WHERE type IN ('item', 'message')").fetchone()[0] == 0
    counts = current_counts(fleet.ctx)
    assert (counts["unread"], counts["blocking"], counts["badge"]) == (0, 0, 0)


@pytest.mark.parametrize("sessions,where", [
    (None, "local/dev-prose"),                                       # a session that the catalog lists
    ({}, "local/dev-prose"),                                         # one that only the scanner's record names
    ({}, "local/nobody-knows"),                                      # one that nothing names
    ({PROSE_SESSION: dataclasses.replace(DEV_PROSE, substate="interactive-menu")}, "local/dev-prose"),
], ids=["listed", "the scanner's alone", "no session", "in a menu"])
def test_a_page_of_the_notice_makes_no_item_no_message_and_no_number(tmp_path, sessions, where):
    fleet = ProseFleet(tmp_path, sessions=sessions)
    fleet.tick([{**DRAFT_PAGE, "where": where}])
    nothing_of_it(fleet)
    fleet.tick([{**DRAFT_PAGE, "where": where}])                     # paged again at the next pass, and after a restart
    fleet.restart()
    fleet.tick([{**DRAFT_PAGE, "where": where}])
    nothing_of_it(fleet)


def test_it_is_logged_once_a_page_by_the_pages_id_and_no_word_of_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = ProseFleet(tmp_path)
    fleet.tick([DRAFT_PAGE])
    fleet.tick([DRAFT_PAGE])
    fleet.tick([DRAFT_PAGE], new_pass=False)
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    (line,) = [one for one in lines if one["event"] == "page.local_only"]
    assert {key: value for key, value in line.items() if key != "at"} == {
        "event": "page.local_only", "item": line["item"]} and line["item"].startswith("page:")
    assert "Goal" not in caplog.text and "verified" not in caplog.text
    fleet.tick([])                                                   # gone from the pass, and paged anew later:
    fleet.tick([DRAFT_PAGE])                                         # said once more
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert len([one for one in lines if one["event"] == "page.local_only"]) == 2


def test_a_real_question_of_the_same_pass_is_still_its_sessions_chat(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE, {**DRAFT_PAGE, "where": "andoria-08/glm-5.2"}])
    assert open_ids(fleet.ctx) == [CHAT]
    chat = get_item(fleet.ctx.db, CHAT)
    assert (chat["ask"], chat["stream"]) == (PROSE_ASK, "rest") and len(agent_messages(fleet.ctx, CHAT)) == 1


def test_a_chat_that_stands_on_a_real_question_is_left_as_it_is_by_the_notice(tmp_path):
    fleet = ProseFleet(tmp_path)
    fleet.tick([PROSE_PAGE])
    before = get_item(fleet.ctx.db, CHAT)
    fleet.tick([PROSE_PAGE, DRAFT_PAGE])
    fleet.tick([PROSE_PAGE, DRAFT_PAGE])
    after = get_item(fleet.ctx.db, CHAT)
    assert (after["ask"], after["stream"], after["rev"]) == (PROSE_ASK, "rest", before["rev"])
    assert len(agent_messages(fleet.ctx, CHAT)) == 1


# What a gateway before this rule left standing.

ASKED_FIRST = "Shall this goal be made?\n\nConfirm Goal Draft" + WORDS + " for Discord Q&A."


def standing(tmp_path, monkeypatch, text=DRAFT):
    """A chat that stands in the stream on the notice `text`, as a gateway that had no such rule folded it."""
    fleet = ProseFleet(tmp_path)
    # The judgment that let it in: on hera the model read such a turn as asking, a request for a go-ahead. Here the
    # fixed rule's reading of a closed ask stands in for that, through the whole test.
    monkeypatch.setattr(currency, "closed_clause", lambda said: "page_go_ahead")
    with monkeypatch.context() as patch:
        patch.setattr(engine, "local_only_page", lambda page: False)
        patch.setattr(currency, "local_only", lambda said: False)
        fleet.tick([{**DRAFT_PAGE, "question": text}])
    chat = get_item(fleet.ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["native"]["kind"]) == ("open", "rest", "question")
    assert text in agent_messages(fleet.ctx, CHAT)[0]["text"] and current_counts(fleet.ctx)["unread"] == 1
    return fleet


def test_a_chat_whose_ask_is_the_question_before_the_words_leaves_too_by_its_message(tmp_path, monkeypatch):
    fleet = standing(tmp_path, monkeypatch, ASKED_FIRST)
    assert get_item(fleet.ctx.db, CHAT)["ask"] == "Shall this goal be made?"   # the ask holds none of the words
    fleet.tick([{**DRAFT_PAGE, "question": ASKED_FIRST}])
    chat = get_item(fleet.ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]["code"]) == ("resolved_elsewhere", None, "nothing_asked")


def test_a_chat_left_standing_on_the_notice_leaves_as_asking_nothing_and_stays_out(tmp_path, monkeypatch):
    fleet = standing(tmp_path, monkeypatch)
    fleet.tick([DRAFT_PAGE])                                         # the pass still pages it
    chat = get_item(fleet.ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]["code"]) == ("resolved_elsewhere", None, "nothing_asked")
    counts = current_counts(fleet.ctx)
    assert (counts["unread"], counts["badge"]) == (0, 0)
    for _ in range(3):
        fleet.tick([DRAFT_PAGE])
    fleet.restart()
    fleet.tick([DRAFT_PAGE])
    again = get_item(fleet.ctx.db, CHAT)
    assert (again["state"], again["stream"], again["rev"]) == ("resolved_elsewhere", None, chat["rev"])
    assert len(agent_messages(fleet.ctx, CHAT)) == 1                 # and no second message of it


def test_such_a_chat_comes_back_for_a_real_question_of_its_session(tmp_path, monkeypatch):
    fleet = standing(tmp_path, monkeypatch)
    fleet.tick([DRAFT_PAGE])
    assert get_item(fleet.ctx.db, CHAT)["stream"] is None
    fleet.tick([DRAFT_PAGE, PROSE_PAGE])
    chat = get_item(fleet.ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["ask"]) == ("open", "rest", PROSE_ASK)


# The asking rule (C1.8's rule 11), by the words and not by the source.

def test_a_turn_that_ends_with_the_words_asks_nothing_whatever_else_the_rule_would_say(tmp_path, monkeypatch):
    fleet = standing(tmp_path, monkeypatch)
    chat = get_item(fleet.ctx.db, CHAT)
    monkeypatch.setattr(currency, "words_clause", lambda said: "open_question")  # and an open question besides
    assert asks(fleet.ctx, chat) is False                            # the store's newest agent message
    assert asks(fleet.ctx, chat, DRAFT, "prose:" + "0" * 64) is False
    assert asks(fleet.ctx, chat, "Shall I go on?", "prose:" + "0" * 64) is True
    for source in ("discussion", "conductor", "scanner"):            # whatever the chat's source
        assert asks(fleet.ctx, {**chat, "source": source}) is False
    # An item that the rule does not judge is not read at all: a card, a notice, a declared chat.
    assert asks(fleet.ctx, {**chat, "chat": None}) is True and asks(fleet.ctx, {**chat, "shape": "declared"}) is True
