# gateway/tests/test_declared_pages.py
"""One wait in one row (phase 2D, Task 8; contracts C8.12, "One wait, one row"; G-20, the scanner's sight): while a
session has an `ask:` item whose declaration stands, open or marked read, or its chat carries a declaration, the
scanner's page of the same question makes nothing more; a page of another question is any prose question's."""

import pytest

from agent_inbox.declared import end
from agent_inbox.engine import merge
from agent_inbox.lifecycle import close, mark_read
from agent_inbox.shape.pages import shape_page
from agent_inbox.sources import Output
from agent_inbox.store import get_item, newest_message, put_item, set_return_at, txn
from tests.helpers import CTX_NOW, open_ids

# Test helpers
from tests.test_declared_accept import (ARES, ARGV, ASK, BODY, accepted_ask, declare, message_count, page_pass, said, scene, tick_at, verdict_of)
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_chat import AT_PROMPT, CANARY, CHAT, NEXT, accepted_chat


def at_its_prompt(sources):
    """ARES at its prompt from here on: the fixture's sits in a menu, where a page is a menu's `page:` item (§4.3 row
    13), and a prose question is paged from a session at its prompt (CC-9; `tests.test_declared_chat.AT_PROMPT`)."""
    sources.sessions = dict(AT_PROMPT)



def test_a_prose_page_under_an_ask_item_makes_no_message_and_no_page_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # Task 7a's item, open
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["native"]["kind"], item["native"]["location"], len(item["native"]["dedupe_key"])) == ("question", "local/ares-pipeline", 64)
    assert open_ids(ctx) == [item["id"]] and get_item(ctx.db, CHAT) is None
    assert item["native"]["dedupe_key"] == sources.state.pass_result.pages[0].key

def test_rule_3_never_closes_an_ask_item_whose_page_left(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["kind"] == "question"   # the page joined it, so rule 3 has a location to read
    sources.outputs[ARES] = Output("unchanged", version="v1")                # the response stands
    page_pass(sources, where="local/ares-pipeline", question=None, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["state"] == "open"          # it leaves by C8.12's evidence alone (Task 9)

def test_a_prose_page_under_a_declared_chat_is_the_declared_messages_own(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "markdown"   # no second message
    assert (chat["native"]["location"], chat["native"]["dedupe_key"]) == ("local/ares-pipeline", sources.state.pass_result.pages[0].key)
    assert open_ids(ctx) == [CHAT] and chat["shape"] == "declared"

def test_a_chat_whose_newest_message_is_that_questions_page_leaves_when_the_ask_item_is_accepted(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 5); tick_at(ctx, engine, sources, CTX_NOW + 6)
    assert get_item(ctx.db, CHAT)["state"] == "open"                         # the page came first, folded into the chat (CC-9)
    sources.state_changed = False
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_any_other_newest_message_leaves_the_chat_as_it_is(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    page_pass(sources, where="local/ares-pipeline", question="An earlier question?", at=CTX_NOW - 9)
    tick_at(ctx, engine, sources, CTX_NOW - 8)                               # folded before the response that asks
    sources.state_changed = False
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, CHAT)["state"] == "open" and get_item(ctx.db, "ask:" + made["id"])["state"] == "open"


# Beyond the brief's tests: the rules of its Step 3 that those leave unpinned.

def test_a_page_already_taken_is_written_once(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    rev = get_item(ctx.db, "ask:" + made["id"])["rev"]
    sources.outputs[ARES] = Output("unchanged", version="v1")
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["rev"] == rev and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_page_item_stored_for_the_question_before_closes_superseded_under_the_ask_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6)
    page = sources.state.pass_result.pages[0]                                # its `page:` item, as a store from before CC-9 holds one
    put_item(ctx.db, merge(None, shape_page(page, session=None, positron_hosts=(), first_seen=CTX_NOW + 5)), CTX_NOW + 5, ctx.tag_key)
    assert sorted(open_ids(ctx)) == sorted(["ask:" + made["id"], page.item_id])
    tick_at(ctx, engine, sources, CTX_NOW + 7)
    stored = get_item(ctx.db, page.item_id)                                  # as a fold closes one: one wait, one row
    assert (stored["state"], stored["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_page_under_a_declared_chat_put_down_brings_nothing_back(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    chat = get_item(ctx.db, CHAT)
    put_item(ctx.db, {**chat, "state": "done_for_now", "stream": None, "chat": {**chat["chat"], "parked": True}}, CTX_NOW + 6, ctx.tag_key)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    chat = get_item(ctx.db, CHAT)                                            # the page is the declared message's own: no new message, no return
    assert (chat["state"], chat["native"]["kind"], message_count(ctx, CHAT, "agent")) == ("done_for_now", "question", 1)

def test_a_page_of_another_question_under_a_declared_chat_is_a_message_of_its_own(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)                                                   # the session's next question, paged before its response is read
    page_pass(sources, where="local/ares-pipeline", question=NEXT, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert message_count(ctx, CHAT, "agent") == 2 and (message["format"], message["ask"]) == ("pane", NEXT)
    assert source_key == "prose:" + sources.state.pass_result.pages[0].key and get_item(ctx.db, CHAT)["ask"] == NEXT

def test_an_ask_item_marked_read_still_takes_its_page(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # Mark read holds as for any poll (F2 of the review):
    at_its_prompt(sources)                                                   # put away, its declaration stands, and so does its one row
    item = get_item(ctx.db, "ask:" + made["id"])
    read, at = mark_read(item, CTX_NOW + 6, "America/Los_Angeles", noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    sources.outputs[ARES] = Output("unchanged", version="v1")
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    page = sources.state.pass_result.pages[0]
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["state"], item["native"]["dedupe_key"], item["native"]["kind"]) == ("marked_read", page.key, "question")
    assert open_ids(ctx) == [] and get_item(ctx.db, CHAT) is None and get_item(ctx.db, page.item_id) is None   # nothing comes back
    sources.state_changed = False
    tick_at(ctx, engine, sources, at)                                        # at its return it is back, and there is one row
    assert open_ids(ctx) == ["ask:" + made["id"]] and verdict_of(ctx, made["id"])["ended_at"] is None

def test_a_page_of_another_question_under_an_open_ask_item_is_the_chats_message(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # the parked finding of Task 8: the session's next question,
    at_its_prompt(sources)                                                   # paged before the response that asks it is read
    sources.outputs[ARES] = Output("failed")                                 # a read that proves nothing: the item stays
    page_pass(sources, where="local/ares-pipeline", question=NEXT, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["state"], item["native"]["dedupe_key"]) == ("open", None)   # not its question's page: it takes nothing of it
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["format"], message["ask"]) == ("pane", NEXT) and source_key == "prose:" + sources.state.pass_result.pages[0].key
    assert sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + made["id"]])      # shown, as any prose question's is

def test_a_page_after_the_question_left_the_pane_is_not_the_ask_items(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    sources.outputs[ARES] = Output("failed")
    page_pass(sources, where="local/ares-pipeline", question=None, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] is None     # a clean pass since: the same words, asked anew
    assert message_count(ctx, CHAT, "agent") == 1 and sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + made["id"]])

@pytest.mark.parametrize("state", ["uncertain", "marked_read"])
def test_an_ask_item_whose_declaration_has_ended_takes_no_page(tmp_path, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    item = get_item(ctx.db, "ask:" + made["id"])                             # its label perhaps typed, or put away and its session moved on:
    put_item(ctx.db, close(item, state, state, CTX_NOW + 6, "America/Los_Angeles"), CTX_NOW + 6, ctx.tag_key)
    with txn(ctx.db):
        end(ctx.db, made["id"], CTX_NOW + 6)                                 # the tick's evidence has ended its declaration
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] is None     # the scanner's sight is its own again
    assert message_count(ctx, CHAT, "agent") == 1
    assert get_item(ctx.db, "ask:" + made["id"])["state"] == state

def test_an_ask_item_whose_answer_is_on_its_way_still_takes_its_page(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    item = get_item(ctx.db, "ask:" + made["id"])
    put_item(ctx.db, {**item, "state": "sending", "stream": None}, CTX_NOW + 6, ctx.tag_key)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] == sources.state.pass_result.pages[0].key
    assert get_item(ctx.db, CHAT) is None
