"""A page of the scanner's that ends in a yes or no is a question of John's to answer, and the chat that a
discussion binds is where it reaches him (C1.8's rule 11; J93). Its chat is shown by the page that was folded into
it, and that fold is kept when the chat is shaped again from its discussions, for as long as the page's message is
the chat's newest: in the live store of 2026-12-02 to 12-04, four of eight such chats lost the fold at a shaping
with no newer message, and one of them left the Inbox as `Nothing asked`, its page still standing, with nothing to
bring it back (the coordinator's ruling of 2026-12-04). The fold is let go when a newer agent message stands, when
he replies, and when the page is withdrawn."""
import dataclasses
import logging

import pytest

from agent_inbox.clock import ts
from agent_inbox.copycaps import Capabilities
from agent_inbox.engine import _fold_kept
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_message
from agent_inbox.store import events_after, get_item, put_message
from tests import test_currency as C
from tests import test_engine_register as R
from tests.helpers import make_ctx, set_capabilities
from tests.test_chats_ask import CHAT, REPORTS, YES_NO, lifecycle, line

EVERY = pytest.mark.parametrize("handover", [False, True], ids=["as-shaped", "handover"])
WORK = pytest.mark.parametrize("positron", [False, True], ids=["own", "positron"])


class Shaped(R.ProseFleet):
    """`ProseFleet` whose session a discussion binds, the discussion's own turn asking nothing, with the rows and
    the turns that a case gives it, the approved copy carrying the marker `handover` or not, and its session
    Positron's work or John's own. `moved` gives the session's row another substate; either that or a row's or a
    turn's change shapes the chat again from its discussions (`Engine._register_chat`)."""

    def __init__(self, tmp_path, *, handover, positron=False):
        self.session = dataclasses.replace(R.DEV_PROSE, group="Positron/builds") if positron else R.DEV_PROSE
        self.rows = [dataclasses.replace(C.DISCUSSION, location="local/dev-prose",
                                         identity={"session": R.PROSE_SESSION}, context=REPORTS)]
        self.turns = [C.turn("1001", R.T0 - 600, "native:r0", result="Append speed is measured, and noted.")]
        super().__init__(tmp_path, sessions={R.PROSE_SESSION: self.session})
        if handover:
            set_capabilities(self.ctx, Capabilities(r1=True, r2=True, handover=True))

    def sources(self, questions):
        sources = super().sources(questions)
        sources.discussion_rows = (list(self.rows), list(self.turns))
        return sources

    def moved(self, n):
        self.sessions = {R.PROSE_SESSION: dataclasses.replace(
            self.session, substate=("thinking", "idle-at-empty-prompt")[n % 2])}


def fold(ctx):
    native = get_item(ctx.db, CHAT)["native"]
    return native["kind"], native["dedupe_key"]


def chat_events(ctx, after=0):
    """The chat's item events after `after`, each as its stream and its reason's code."""
    return [(event["data"]["stream"], (event["data"]["reason"] or {}).get("code"))
            for event in events_after(ctx.db, after, 5000)
            if event["type"] == "item" and event["data"]["id"] == CHAT]


def listed(tmp_path, **more):
    """A discussion's chat that asks nothing, and then the page of a yes or no of its session: shown, the page
    folded in. With it the page's key."""
    fleet = Shaped(tmp_path, **more)
    fleet.tick([])
    assert lifecycle(fleet.ctx)[1] is None and get_item(fleet.ctx.db, CHAT)["source"] == "discussion"
    fleet.tick([YES_NO])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    kind, key = fold(fleet.ctx)
    assert kind == "question" and key
    return fleet, key


@EVERY
@WORK
def test_the_page_of_a_yes_or_no_stays_listed_however_often_its_chat_is_shaped_again(tmp_path, caplog, handover,
                                                                                    positron):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet, key = listed(tmp_path, handover=handover, positron=positron)
    assert get_item(fleet.ctx.db, CHAT)["positron"] is positron
    head = R.head_seq(fleet.ctx.db)
    for n in range(6):
        fleet.tick([YES_NO])                                         # a pass that pages it still
        fleet.moved(n)                                               # the session's row moves
        fleet.tick([YES_NO], new_pass=False)
        assert (lifecycle(fleet.ctx), fold(fleet.ctx)) == (("open", "rest", None), ("question", key)), n
        fleet.turns = [dataclasses.replace(fleet.turns[0], wait_at=float(n))]   # and a turn's row changes
        fleet.tick([YES_NO], new_pass=False)
        assert (lifecycle(fleet.ctx), fold(fleet.ctx)) == (("open", "rest", None), ("question", key)), n
    assert all(event == ("rest", None) for event in chat_events(fleet.ctx, head))   # it never left
    assert len([text for text in R.agent_messages(fleet.ctx, CHAT) if text["text"] == YES_NO["question"]]) == 1
    logged = "\\n".join(record.getMessage() for record in caplog.records)
    for word in ("buffered", "synchronous", "Shall", "suite"):       # and no word of it is in the log
        assert word not in logged


@EVERY
def test_his_reply_lets_the_fold_go(tmp_path, handover):
    fleet, _ = listed(tmp_path, handover=handover)
    fleet.moved(0)
    fleet.tick([YES_NO], new_pass=False)
    assert fold(fleet.ctx)[0] == "question"
    at = fleet.now + 40
    fleet.turns = [fleet.turns[0], C.turn("1002", at, "native:r2", state="received")]   # he answers it in the chat
    fleet.tick([YES_NO], new_pass=False)
    assert fold(fleet.ctx) == (None, None)
    assert lifecycle(fleet.ctx) == ("open", "rest", None)            # shown while his message is on its way
    fleet.turns = [fleet.turns[0], C.turn("1002", at, "native:r2", result="Noted. It is done.")]
    fleet.tick([YES_NO], new_pass=False)                             # and gone with a reply that asks nothing
    assert (lifecycle(fleet.ctx), fold(fleet.ctx)) == (("resolved_elsewhere", None, "nothing_asked"), (None, None))


@EVERY
def test_a_newer_agent_message_that_asks_nothing_lets_the_fold_go_and_takes_the_chat_out(tmp_path, handover):
    fleet, _ = listed(tmp_path, handover=handover)
    fleet.rows = [*fleet.rows, dataclasses.replace(fleet.rows[0], id="9a8b7c6d5e4f3a2b1c0d9e90", request="native:r9",
                                                   context="All of it is merged now.", created=fleet.now + 30)]
    fleet.tick([YES_NO], new_pass=False)
    assert fold(fleet.ctx) == (None, None)
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")


@EVERY
def test_the_page_withdrawn_takes_the_chat_out_as_answered_at_the_terminal_and_the_fold_goes_after_it(tmp_path,
                                                                                                    handover):
    fleet, key = listed(tmp_path, handover=handover)
    fleet.moved(0)                                                   # shaped again first: rule 3 still has its fold
    fleet.tick([YES_NO], new_pass=False)
    fleet.tick([])                                                   # a pass that reads the place and finds no question
    fleet.tick([])                                                   # and the second in a row (rule 3)
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert fold(fleet.ctx) == ("question", key)                      # as the withdrawal left it
    fleet.moved(1)
    fleet.tick([], new_pass=False)
    assert fold(fleet.ctx) == (None, None)                           # and the next shaping lets it go
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "answered_in_pane")


@EVERY
def test_a_page_that_asks_nothing_brings_no_chat_in_by_this_door(tmp_path, handover):
    fleet = Shaped(tmp_path, handover=handover)
    fleet.tick([])
    out = lifecycle(fleet.ctx)
    assert out[1] is None
    for n in range(4):
        fleet.tick([line(n)])
        fleet.moved(n)
        fleet.tick([line(n)], new_pass=False)
        fleet.turns = [dataclasses.replace(fleet.turns[0], wait_at=float(n))]
        fleet.tick([line(n)], new_pass=False)
        assert lifecycle(fleet.ctx) == out, n
    assert C.stream_events(fleet.ctx) == []


@EVERY
def test_the_fold_of_a_reply_that_the_scanner_paged_is_kept_too_and_rule_3_holds_for_it(tmp_path, handover):
    fleet, _ = listed(tmp_path, handover=handover)
    R.johns_answer_sent(fleet, {"outcome": "completed", "content": R.REPLY_TEXT})
    fleet.tick([YES_NO], new_pass=False)                             # the direct route's reply is matched
    assert fold(fleet.ctx)[0] is None                                # a reply clears the fold's kind, on purpose
    fleet.moved(1)
    fleet.tick([YES_NO], new_pass=False)
    assert fold(fleet.ctx)[0] is None                                # and no shaping gives it back
    fleet.tick([R.REPLY_PAGE])                                       # and the scanner pages what it asks
    key = R.prose_page_of(fleet, R.REPLY_PAGE).key
    assert fold(fleet.ctx) == ("question", key) and lifecycle(fleet.ctx) == ("open", "rest", None)
    fleet.moved(0)
    fleet.tick([R.REPLY_PAGE], new_pass=False)
    assert fold(fleet.ctx) == ("question", key)                      # kept: the reply is the chat's newest still
    fleet.tick([])
    fleet.tick([])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "answered_in_pane")


# The rule itself, on a stored chat and the messages that the store and a shaping hold.

HERE = f"chat:{C.BOUND}"
PAGED = R.T0 + 100


def folded(ctx, *, key="k1", **native):
    """The stored chat of a discussion with a page folded in under `key`, at a place of its own, and that chat as
    its shaper makes it again: no fold, the discussion's own place."""
    stored = C.chat_of(ctx, C.BOUND, ask=None)
    stored["native"].update({"kind": "question", "dedupe_key": key, "location": "local/there", **native})
    shaped = C.chat_of(ctx, C.BOUND, ask=None)
    shaped["native"].update(location="local/here")
    return stored, shaped


def message(ctx, source_key, at, sender="agent"):
    made = blank_message(HERE, None, sender, ts(at))
    made.update(text="A line of the session's.")
    return put_message(ctx.db, made, at, source_key, False)


def shaped_at(at, sender="agent"):
    return [("disc:made", {**blank_message(HERE, None, sender, ts(at)), "text": "A turn."})]


def kept(native):
    return native["location"], native["kind"], native["dedupe_key"]


@pytest.mark.parametrize("source_key", ["prose:k1", "prose:k1:2", "reply:send:s-1"])
def test_the_fold_is_kept_while_the_pages_message_is_the_chats_newest(tmp_path, source_key):
    ctx = make_ctx(tmp_path)
    stored, shaped = folded(ctx)
    message(ctx, "disc:older", PAGED - 50)
    message(ctx, source_key, PAGED)
    message(ctx, "turn:app:d:m0", PAGED - 20, "john")                # what he said before it
    out = _fold_kept(ctx.db, stored, shaped, shaped_at(PAGED - 50) + shaped_at(PAGED))
    assert kept(out["native"]) == ("local/there", "question", "k1")
    assert kept(shaped["native"]) == ("local/here", None, None)     # a copy: what it was given is as it was
    assert {k: v for k, v in out.items() if k != "native"} == {k: v for k, v in shaped.items() if k != "native"}


@pytest.mark.parametrize("source_key", ["prose:k10", "prose:k2", "disc:newer", "later:r:1"])
def test_another_message_as_the_chats_newest_lets_it_go(tmp_path, source_key):
    ctx = make_ctx(tmp_path)
    stored, shaped = folded(ctx)
    message(ctx, "prose:k1", PAGED)
    message(ctx, source_key, PAGED + 5)
    assert _fold_kept(ctx.db, stored, shaped, []) is shaped


def test_a_message_of_his_after_the_page_lets_it_go_from_the_store_or_from_the_shaping(tmp_path):
    ctx = make_ctx(tmp_path)
    stored, shaped = folded(ctx)
    message(ctx, "prose:k1", PAGED)
    assert _fold_kept(ctx.db, stored, shaped, shaped_at(PAGED + 5, "john")) is shaped
    assert _fold_kept(ctx.db, stored, shaped, shaped_at(PAGED + 5)) is shaped          # or an agent's, yet to be stored
    assert kept(_fold_kept(ctx.db, stored, shaped, [])["native"])[1] == "question"
    message(ctx, "turn:app:d:m1", PAGED + 5, "john")                 # his reply by the direct route
    assert _fold_kept(ctx.db, stored, shaped, []) is shaped


def test_nothing_is_kept_of_a_chat_that_holds_no_fold_or_whose_page_was_withdrawn(tmp_path):
    ctx = make_ctx(tmp_path)
    stored, shaped = folded(ctx)
    assert _fold_kept(ctx.db, stored, shaped, []) is shaped          # no message at all
    message(ctx, "prose:k1", PAGED)
    assert _fold_kept(ctx.db, None, shaped, []) is shaped
    assert _fold_kept(ctx.db, {**stored, "native": {**stored["native"], "kind": None}}, shaped, []) is shaped
    assert _fold_kept(ctx.db, {**stored, "native": {**stored["native"], "dedupe_key": None}}, shaped, []) is shaped
    gone = close(stored, "resolved_elsewhere", "answered_in_pane", PAGED + 60, R.PROSE_TZ)
    assert _fold_kept(ctx.db, gone, shaped, []) is shaped            # rule 3 took it: the question left the pane
    put_down = close(stored, "resolved_elsewhere", "nothing_asked", PAGED + 60, R.PROSE_TZ)
    assert kept(_fold_kept(ctx.db, put_down, shaped, [])["native"])[1] == "question"   # any other leaving keeps it
    message(ctx, "reply:send:s-1", PAGED + 90)                       # nor a kind with no key, whatever is newest
    assert _fold_kept(ctx.db, {**stored, "native": {**stored["native"], "dedupe_key": None}}, shaped, []) is shaped
    taken = {**shaped, "native": {**shaped["native"], "kind": "question", "dedupe_key": "k9"}}
    assert _fold_kept(ctx.db, stored, taken, []) is taken            # a shaping that says a kind itself has its own
