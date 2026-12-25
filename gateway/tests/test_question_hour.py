"""A question that the agent asks by a call, `ask_user` or `AskUserQuestion` or pi-warden's dialog, is its answer to
the message that it took (CC-265): while it stands, the hour of that message's reply does not run out, so that the
chat makes no second row beside the question's (C1.8); and the hour begins anew once it is gone. The engine, the reader
and the records are the gateway's own; the pane is `tests.pipanes`."""
import pytest

from agent_inbox.engine import Engine
from agent_inbox.lifecycle import close
from agent_inbox.readers import pinative
from agent_inbox.store import open_items, put_item, txn
from tests.fakes import FakeSources
from tests.helpers import run
from tests.test_claudenative import ask as claude_ask
from tests.test_claudenative import asst, prompt
from tests.test_claudenative import result as answered
from tests.test_claudenative import text as said_block
from tests.test_into_work import (FIRST, REPORT, TAKEN, WORDS, Work, at_rest, goes_on, no_waits,  # noqa: F401
                                  put_away, queued)
from tests.test_own_way import UNVERIFIED, typing
from tests.test_pinative import ask, entry, result, user
from tests.test_warden_reading import call, calls, held, ran, says
from tests.wardenboxes import dialog, screen

NO_REPLY = ("held_no_reply", "Held: no reply yet; check the session")
QUESTION = entry({"role": "assistant", "content": [ask("q1")], "stopReason": "toolUse"})  # a call, and no words


def engined(work):
    """`work` with the gateway's own engine and reader."""
    ctx = work.ctx
    ctx.pinative = pinative.PiNative(ctx, roots=ctx.pinative.roots, claude_roots=ctx.pinative.claude_roots)
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions=ctx.catalog.listed, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return work


def rounds(work, *seconds, read=True):
    """After each of `seconds`, one round of the reader and of the engine."""
    for one in seconds:
        work.ctx.clock.advance(one)
        work.listed_at = work.ctx.sources.now = work.ctx.clock.now() - 0.5
        work.ctx.sources.hosts = work.ctx.catalog.hosts()
        if read:
            run(work.ctx.pinative.refresh_local())
        run(work.ctx.engine.tick())


def rows(work):
    """The kinds of the session's rows in the list, its question's and its chat's (a listing that says `waiting` may
    make one of its own)."""
    kinds = [item["id"].partition(":")[0] for item in open_items(work.ctx.db) if item["stream"]]
    return sorted(kind for kind in kinds if kind in ("page", "chat"))


def taken(tmp_path, way):
    """A session that took his message, whose chat then left the list (C1.8's rule 10), and asks a question next."""
    more = []
    if way == "into its work":
        work = queued(tmp_path)
        more = [ran("c1"), user(WORDS), QUESTION]
    elif way == "claude":
        work = Work(tmp_path, status="waiting", working=False, tool="claude")
        typing(work.ctx, work.record, UNVERIFIED, prompt(WORDS))
        assert work.john()[0] == "sent"
        more = [prompt(WORDS), asst(claude_ask(), stop="tool_use")]
    else:
        work = at_rest(tmp_path)
        more = [QUESTION if way == "at rest" else calls(call("c1", command="git clean -fdx"))]
    engined(work)
    work.gain(*more)
    if way == "warden's dialog":
        work.pane.dialog = screen(dialog(body=("git clean -fdx",)))
    put_away(work, "resolved_elsewhere", "moved_on")
    rounds(work, 5, 5)
    assert (rows(work), work.said(), work.chat()[1]) == (["page"], ("sent", TAKEN), False)
    return work


def goes(work, way):
    """The question is answered, and the turn goes on without a word."""
    work.pane.dialog = None
    work.gain({"into its work": result("q1"), "at rest": result("q1"), "claude": answered()}.get(way) or ran("c1"))


WAYS = ["into its work", "at rest", "claude", "warden's dialog"]


@pytest.mark.parametrize("way", WAYS)
def test_the_hour_waits_for_the_question_and_begins_anew_once_it_is_gone(tmp_path, way):
    work = taken(tmp_path, way)
    rounds(work, *[600] * 14)
    assert (rows(work), work.said(), work.chat()[1]) == (["page"], ("sent", TAKEN), False)
    goes(work, way)
    rounds(work, 5, 5, *[590] * 5)
    assert work.said() == ("sent", TAKEN) and work.chat()[1] is False
    rounds(work, 700, 5)
    assert work.said() == NO_REPLY and rows(work) == ["chat"]


@pytest.mark.parametrize("way", WAYS)
def test_the_words_after_his_answer_come_to_the_chat(tmp_path, way):
    work = taken(tmp_path, way)
    rounds(work, *[600] * 14)
    goes(work, way)
    work.gain(asst(said_block(REPORT), "msg_9", stop="end_turn") if way == "claude" else says(REPORT))
    rounds(work, 5, 5)
    assert work.said() == ("replied", None) and work.agent() == [REPORT] and "chat" in rows(work)


@pytest.mark.parametrize("since", ["the gateway was away", "he put the question down"])
def test_a_question_stands_by_its_item_before_the_reader_has_read_and_by_the_reader_without_its_item(tmp_path, since):
    work = taken(tmp_path, "at rest")
    if since == "he put the question down":
        (item,) = [one for one in open_items(work.ctx.db) if one["id"].startswith("page:")]
        with txn(work.ctx.db):
            put_item(work.ctx.db, close(item, "done_for_now", "done_for_now", work.ctx.clock.now(), work.ctx.cfg.tz),
                     work.ctx.clock.now(), work.ctx.tag_key)
        rounds(work, *[600] * 14)
        assert rows(work) == []
    else:
        work.restarted()
        engined(work)
        rounds(work, 8 * 3600, read=False)
        assert work.ctx.pinative.readings() == {} and rows(work) == ["page"]
    assert work.said() == ("sent", TAKEN) and work.chat()[1] is False


def test_a_message_that_the_session_has_not_taken_keeps_its_hour(tmp_path):
    work = Work(tmp_path, status="waiting", working=False)
    typing(work.ctx, work.record, UNVERIFIED, user(WORDS))
    assert work.john()[0] == "sent"
    engined(work)
    work.gain(QUESTION)                                              # and the record never shows his words
    rounds(work, 5, 5, 1800)
    assert work.said()[0] == "sent" and "page" in rows(work)
    rounds(work, 1900)
    assert work.said()[0].startswith("held")


def test_the_question_of_another_session_holds_no_hour(tmp_path):
    work = taken(tmp_path, "at rest")
    (item,) = [one for one in open_items(work.ctx.db) if one["id"].startswith("page:")]
    goes(work, "at rest")
    rounds(work, 5, 5)
    with txn(work.ctx.db):
        put_item(work.ctx.db, {**item, "id": item["id"] + "-other",
                               "asker": {**item["asker"], "session_id": "another"}}, work.ctx.clock.now(),
                 work.ctx.tag_key)
    for _ in range(8):                                               # the replies alone: the engine would close it
        work.tick(500)
    assert "page" in rows(work) and work.said() == NO_REPLY


def test_a_question_that_stands_overnight_loses_no_end_of_a_turn_that_had_its_first_answer(tmp_path):
    work = queued(tmp_path)
    engined(work)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    rounds(work, 5)
    assert work.agent() == [FIRST]
    work.gain(ran("c2"), QUESTION)
    rounds(work, *[600] * 48)
    work.gain(result("q1"), says(REPORT))
    rounds(work, 5, 5)
    assert work.agent() == [FIRST, REPORT] and work.said() == ("replied", None)


def test_a_call_that_pi_warden_held_ends_the_wait_by_the_agents_own_question(tmp_path):
    work = at_rest(tmp_path)
    engined(work)
    work.gain(calls(call("c7")), held("c7"), says())
    rounds(work, 5, 5)
    assert work.said() == ("replied", None) and rows(work) == ["page"] and work.chat()[1] is False
