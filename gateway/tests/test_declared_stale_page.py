# gateway/tests/test_declared_stale_page.py
"""A page that the scanner made before a declared question ended is that question's still (contracts C8.12, "One
wait, one row"; CC-215). The scanner's pass is older than the gateway's tick: its `state.json` is read again whenever
the file is written, and a pass begun while a declared question stood can reach a tick after that question ended,
the session having asked again, moved on or been answered. Such a pass saw the question while it stood and says
nothing of what the session asks now, so its page of that question makes no message, no chat row and no `page:` item.
Found 2026-12-18 in the development fleet (`web/e2e/still.spec.ts`, the row of what was at the list's end): the tick
that accepted a session's second declaration superseded its first poll and, from the pass that still paged the first
question, folded that question into the session's chat, which then stood in the stream beside the second poll."""
import pytest

from agent_inbox.declared import standing
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import HostState
from agent_inbox.sources import Output
from agent_inbox.store import get_item, newest_message, put_item
from tests.helpers import CTX_NOW, open_ids

# Test helpers
from tests.test_declared_accept import (ARES, ARGV, ASK, BODY, SESSIONS, TRON, accepted_ask, declare, message_count,
                                        page_pass, said, scene, tick_at, verdict_of)
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_cards import at_its_prompt
from tests.test_declared_chat import CANARY, CHAT, SAID, accepted_chat

WHERE = "local/ares-pipeline"                                    # ARES's location, as the scanner names it
POLL = ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"]      # the session's next question, with options
WORDS = ["--ask", "Second?"]                                     # and with none: its chat's
GONE = dict(outcome="pending")                                   # a `question` read that shows the session at work
OTHER = "And which branch takes the tag?"                         # a question that no declaration asked


def paged(ctx, engine, sources, question):
    """The scanner's pass begun at CTX_NOW + 6, which pages `question` at ARES's location, read by a tick at
    CTX_NOW + 7; from here on every tick reads that pass again, as one does whenever `state.json` is written. The
    page's key."""
    at_its_prompt(sources)
    sources.outputs[ARES] = Output("unchanged", version="v1")    # the response that asked stands
    page_pass(sources, where=WHERE, question=question, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    return sources.state.pass_result.pages[0].key


def answered(ctx, made, at):
    """The poll of `made` closed at `at` by its own answer's check, `refused` with its question gone, as C8.12's
    `changed` row leaves it (`executors.declared._moved`): out of the stream, its reason stamped `at`. Its
    declaration is not ended by this: the tick's evidence ends it."""
    item = close(get_item(ctx.db, "ask:" + made["id"]), "refused", "refused", at, "America/Los_Angeles")
    return put_item(ctx.db, {**item, "stream": None}, at, ctx.tag_key)


def asks_again(ctx, engine, sources, spool, argv, *, tick=True):
    """The session declares `argv` at CTX_NOW + 20 and asks it at CTX_NOW + 24; with `tick`, a tick at CTX_NOW + 25
    accepts it. The record."""
    made = declare(spool.path, argv, now=CTX_NOW + 20)
    said(sources, "So.\n\nSecond?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    if tick:
        tick_at(ctx, engine, sources, CTX_NOW + 25)
    return made


def test_the_page_of_a_poll_that_the_session_asked_again_over_makes_no_chat_row(tmp_path):
    # The development fleet's sequence: one tick accepts the second declaration, supersedes the first poll, and
    # reads the pass that still pages the first question.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    key = paged(ctx, engine, sources, ASK)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] == key      # the first poll took its page
    second = asks_again(ctx, engine, sources, spool, POLL)
    first = get_item(ctx.db, "ask:" + made["id"])
    assert (first["state"], first["reason"]["code"]) == ("resolved_elsewhere", "superseded")
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    assert get_item(ctx.db, CHAT) is None and message_count(ctx, CHAT, "agent") == 0  # no message of the old question
    assert open_ids(ctx) == ["ask:" + second["id"]]                                   # one wait, one row
    sources.outputs[ARES] = Output("unchanged", version="v2")
    tick_at(ctx, engine, sources, CTX_NOW + 30)                                       # and at every later read of that pass
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == ["ask:" + second["id"]]


def test_a_pass_begun_before_the_poll_ended_and_first_read_after_it_makes_no_chat_row(tmp_path):
    # The first poll never took the page: the pass that pages its question began while it stood, and the tick that
    # reads the pass first is the one that supersedes the poll.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    second = asks_again(ctx, engine, sources, spool, POLL, tick=False)
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == ["ask:" + second["id"]]
    assert get_item(ctx.db, sources.state.pass_result.pages[0].item_id) is None       # and no `page:` item


def test_a_pass_begun_after_the_poll_ended_that_pages_its_words_is_a_new_asking(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    second = asks_again(ctx, engine, sources, spool, POLL)
    sources.outputs[ARES] = Output("unchanged", version="v2")
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 26); tick_at(ctx, engine, sources, CTX_NOW + 27)
    source_key, message = newest_message(ctx.db, CHAT, "agent")                       # the scanner saw it after the end:
    assert (message["format"], message["ask"]) == ("pane", ASK)                       # any prose question's, folded
    assert source_key == "prose:" + sources.state.pass_result.pages[0].key
    assert sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + second["id"]])


def test_a_pass_begun_at_the_instant_the_poll_ended_is_not_before_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    asks_again(ctx, engine, sources, spool, POLL)
    sources.outputs[ARES] = Output("unchanged", version="v2")
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 25); tick_at(ctx, engine, sources, CTX_NOW + 27)
    assert message_count(ctx, CHAT, "agent") == 1


def test_the_page_of_a_poll_whose_session_moved_on_makes_no_chat_row_until_a_later_pass_pages_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    sources.outputs[ARES] = Output("read", "Something later.", "v9", CTX_NOW + 30)
    sources.transcripts[ARES] = dict(GONE); tick_at(ctx, engine, sources, CTX_NOW + 31)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "resolved_in_session")
    tick_at(ctx, engine, sources, CTX_NOW + 36)                                       # the pass of CTX_NOW + 6, read again
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == []
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 40); tick_at(ctx, engine, sources, CTX_NOW + 41)
    assert message_count(ctx, CHAT, "agent") == 1 and open_ids(ctx) == [CHAT]        # asked anew, in prose: its chat's


def test_the_page_of_another_question_is_folded_though_a_poll_of_the_session_has_just_ended(tmp_path):
    # Only the ended question's own page is passed over, known by its letters as while it stood.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    second = asks_again(ctx, engine, sources, spool, POLL, tick=False)
    page_pass(sources, where=WHERE, question=OTHER, at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25                    # ended after that pass began
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["format"], message["ask"]) == ("pane", OTHER) and message_count(ctx, CHAT, "agent") == 1
    assert sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + second["id"]])


def test_a_page_of_the_ended_polls_words_after_its_question_had_left_the_pane_is_a_new_asking(tmp_path):
    # The window is the same as while the poll stood: a clean pass with no question there, begun after the
    # response that asked, shows that the question left the pane, and a page after it is asked anew.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    sources.outputs[ARES] = Output("unchanged", version="v1")
    page_pass(sources, where=WHERE, question=None, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    asks_again(ctx, engine, sources, spool, POLL, tick=False)
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25 and message_count(ctx, CHAT, "agent") == 1


def test_the_page_of_a_poll_that_its_own_answer_closed_makes_no_chat_row_before_its_declaration_is_ended(tmp_path):
    # An item that its own answer's check closed, `refused` with its question gone (C8.12's `changed` row), waits
    # no longer, and its declaration is ended by the tick's evidence, which comes after the tick's pages: the pass
    # that pages its question is read first.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    answered(ctx, made, CTX_NOW + 8)
    assert verdict_of(ctx, made["id"])["ended_at"] is None
    tick_at(ctx, engine, sources, CTX_NOW + 9)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 9                     # ended by this tick, after its pages
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == []
    tick_at(ctx, engine, sources, CTX_NOW + 14)                                       # and the same pass read again
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == []


def test_another_sessions_declared_question_takes_no_page_of_this_session(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, tmux_session=SESSIONS[TRON].tmux_session, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4, session=TRON); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, "ask:" + made["id"])["asker"]["session_id"] == TRON
    at_its_prompt(sources)
    again = declare(spool.path, POLL, tmux_session=SESSIONS[TRON].tmux_session, now=CTX_NOW + 20)
    said(sources, "So.\n\nSecond?", at=CTX_NOW + 24, version="v2", request="r2", message="m2", session=TRON)
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25 and verdict_of(ctx, again["id"])["ended_at"] is None
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["ask"] == ASK


def test_the_page_of_a_poll_that_the_session_asked_again_over_in_words_leaves_the_declared_chat_as_it_is(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    second = asks_again(ctx, engine, sources, spool, WORDS)
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (source_key, message["ask"]) == ("declared:" + second["id"], "Second?") and message_count(ctx, CHAT, "agent") == 1
    sources.outputs[ARES] = Output("unchanged", version="v2")
    tick_at(ctx, engine, sources, CTX_NOW + 30)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["ask"], message_count(ctx, CHAT, "agent")) == ("declared", "Second?", 1)
    assert standing(ctx.db, CHAT)["id"] == second["id"] and open_ids(ctx) == [CHAT]   # what was declared stands


@pytest.mark.parametrize("taken", [True, False])
def test_the_page_of_a_declared_chats_question_that_the_session_asked_again_over_adds_no_message(tmp_path, taken):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    if taken:
        key = paged(ctx, engine, sources, CANARY[1])
        assert get_item(ctx.db, CHAT)["native"]["dedupe_key"] == key                  # the declared message took its page
    else:
        at_its_prompt(sources)
        page_pass(sources, where=WHERE, question=CANARY[1], at=CTX_NOW + 23)          # begun while the first stood
    second = asks_again(ctx, engine, sources, spool, WORDS)
    sources.outputs[ARES] = Output("unchanged", version="v2")
    tick_at(ctx, engine, sources, CTX_NOW + 30)
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (source_key, message["ask"]) == ("declared:" + second["id"], "Second?")
    assert message_count(ctx, CHAT, "agent") == 2                                     # the two declared messages, and no page's
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["ask"]) == ("declared", "Second?") and standing(ctx.db, CHAT)["id"] == second["id"]
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25 and open_ids(ctx) == [CHAT]


def test_a_pass_begun_at_the_instant_the_declared_chats_question_ended_is_not_before_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    second = asks_again(ctx, engine, sources, spool, WORDS)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25 and message_count(ctx, CHAT, "agent") == 2
    sources.outputs[ARES] = Output("unchanged", version="v2")
    page_pass(sources, where=WHERE, question=CANARY[1], at=CTX_NOW + 25); tick_at(ctx, engine, sources, CTX_NOW + 27)
    source_key, message = newest_message(ctx.db, CHAT, "agent")                       # a new sight of the pane: folded
    assert (message["format"], message["ask"]) == ("pane", CANARY[1]) and message_count(ctx, CHAT, "agent") == 3
    assert second["id"] != made["id"]


# The session worked before it asked: a clean pass at its place from before the declaration closes no window.

def test_a_poll_whose_place_was_clean_before_it_was_asked_still_passes_over_its_stale_page(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where=WHERE, question=None, at=CTX_NOW + 1); tick_at(ctx, engine, sources, CTX_NOW + 2)
    made = declare(spool.path, ARGV, now=CTX_NOW + 2)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)    # asked after that clean pass
    second = asks_again(ctx, engine, sources, spool, POLL, tick=False)
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == ["ask:" + second["id"]]


def test_a_declared_chat_whose_place_was_clean_before_it_was_asked_still_passes_over_its_stale_page(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where=WHERE, question=None, at=CTX_NOW + 1); tick_at(ctx, engine, sources, CTX_NOW + 2)
    made = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW + 2)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    second = asks_again(ctx, engine, sources, spool, WORDS, tick=False)
    page_pass(sources, where=WHERE, question=CANARY[1], at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (source_key, message["ask"]) == ("declared:" + second["id"], "Second?")
    assert message_count(ctx, CHAT, "agent") == 2 and standing(ctx.db, CHAT)["id"] == second["id"]


def test_a_declared_chats_window_is_closed_by_a_clean_pass_after_its_message(tmp_path):
    # As for a poll: the question left the pane while it stood, so the same words paged later are asked anew,
    # though the pass that pages them began before the declaration ended.
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    sources.outputs[ARES] = Output("unchanged", version="v1")
    page_pass(sources, where=WHERE, question=None, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    asks_again(ctx, engine, sources, spool, WORDS, tick=False)
    page_pass(sources, where=WHERE, question=CANARY[1], at=CTX_NOW + 23); tick_at(ctx, engine, sources, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["format"], message["ask"]) == ("pane", CANARY[1]) and message_count(ctx, CHAT, "agent") == 3


# The pass's own times: its start, and that to the scanner's whole second.

def test_a_pass_that_straddles_the_end_is_read_by_its_start(tmp_path):
    # Begun a second before the end and completed at it (`page_pass` completes a pass a second after it began).
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    second = asks_again(ctx, engine, sources, spool, POLL)
    sources.outputs[ARES] = Output("unchanged", version="v2")
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 24); tick_at(ctx, engine, sources, CTX_NOW + 27)
    assert (sources.state.pass_result.started_at, sources.state.pass_result.completed_at) == (CTX_NOW + 24, CTX_NOW + 25)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25
    assert get_item(ctx.db, CHAT) is None and open_ids(ctx) == ["ask:" + second["id"]]


def test_a_pass_begun_in_the_second_in_which_the_poll_ended_reads_as_begun_before_the_end(tmp_path):
    # The scanner writes a pass's start to the whole second and the gateway ends a declaration at its own tick's
    # time: a pass begun 0.4 s after the end reads as begun 0.5 s before it, and its page waits one pass. No
    # second of grace is given beyond that: a pass of the next second is after the end.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    asks_again(ctx, engine, sources, spool, POLL, tick=False); tick_at(ctx, engine, sources, CTX_NOW + 25.5)
    assert verdict_of(ctx, made["id"])["ended_at"] == CTX_NOW + 25.5
    sources.outputs[ARES] = Output("unchanged", version="v2")
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 25.9); tick_at(ctx, engine, sources, CTX_NOW + 27)
    assert sources.state.pass_result.started_at == CTX_NOW + 25 and message_count(ctx, CHAT, "agent") == 0
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 26.2); tick_at(ctx, engine, sources, CTX_NOW + 28)
    assert sources.state.pass_result.started_at == CTX_NOW + 26 and message_count(ctx, CHAT, "agent") == 1


# A poll that its own answer closed, while the evidence that ends its declaration does not come.

HERA_DOWN = {"hera": HostState(False, CTX_NOW, CTX_NOW)}         # hera's last listing failed: no declaration is judged


def test_while_heras_listing_fails_an_answered_polls_words_are_passed_over_only_by_a_pass_begun_before_its_answer(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)                                 # the pass of CTX_NOW + 6
    answered(ctx, made, CTX_NOW + 8)
    sources.hosts = dict(HERA_DOWN)
    tick_at(ctx, engine, sources, CTX_NOW + 9)                       # no evidence is judged: the declaration stands on
    assert verdict_of(ctx, made["id"])["ended_at"] is None and get_item(ctx.db, CHAT) is None
    tick_at(ctx, engine, sources, CTX_NOW + 60)                      # the pass from before the answer, however late
    assert verdict_of(ctx, made["id"])["ended_at"] is None and get_item(ctx.db, CHAT) is None
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 100); tick_at(ctx, engine, sources, CTX_NOW + 101)
    assert verdict_of(ctx, made["id"])["ended_at"] is None           # still not ended, and the new pass is folded:
    assert message_count(ctx, CHAT, "agent") == 1 and open_ids(ctx) == [CHAT]     # asked anew, after the answer


def test_a_pass_begun_at_the_instant_the_poll_stopped_waiting_is_not_before_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    answered(ctx, made, CTX_NOW + 8)
    sources.hosts = dict(HERA_DOWN)
    page_pass(sources, where=WHERE, question=ASK, at=CTX_NOW + 8); tick_at(ctx, engine, sources, CTX_NOW + 9)
    assert verdict_of(ctx, made["id"])["ended_at"] is None and message_count(ctx, CHAT, "agent") == 1


def test_a_poll_out_of_its_run_with_no_reason_has_no_time_at_which_it_stopped_and_takes_no_page(tmp_path):
    # No close of the gateway's leaves an item so; a row written so by hand proves nothing, and its page is folded.
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    paged(ctx, engine, sources, ASK)
    item = get_item(ctx.db, "ask:" + made["id"])
    put_item(ctx.db, {**item, "state": "answered", "stream": None}, CTX_NOW + 8, ctx.tag_key)
    sources.hosts = dict(HERA_DOWN)
    tick_at(ctx, engine, sources, CTX_NOW + 9)
    assert verdict_of(ctx, made["id"])["ended_at"] is None and message_count(ctx, CHAT, "agent") == 1
