"""A Pi session's pending `ask_user` call as an item (the contracts' C8.13): a `poll` in the blocking run that only
the pane can answer, for exactly as long as the call is pending, and never beside the director's card for the same
box."""
import dataclasses
import json
import types
from functools import partial
from pathlib import Path

import pytest

from agent_inbox.clock import ts
from agent_inbox.currency import GONE_AFTER_S, asks, judged_for_asking
from agent_inbox.engine import Engine
from agent_inbox.lifecycle import close, counts, reopen
from agent_inbox.model import snapshot
from agent_inbox.notify import policy
from agent_inbox.piasks import is_native
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.pinative import NONE, Asked, Reading, call_key, unknown
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.shape.piask import OPTIONS_MOST, native_id, shape_pi_ask
from agent_inbox.store import get_item, open_items, put_item
from agent_inbox.vocab import ANSWER_IN_PANE
from agent_inbox.withdrawal import asks as holds_place
from tests.fakes import FakeSources
from tests.helpers import ha_ctx, ha_step, make_ctx, run, session_item

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
BASE = parse_session(json.loads((FIX / "catalog_list.json").read_text())[0], "hera", None)
SID = "1a2b3c4d-1794000600"
PI = dataclasses.replace(BASE, id=SID, tool="pi", title="pi-work", group="Personal", status="waiting")
WORK = dataclasses.replace(PI, group="Positron/builds")
SINCE = "2026-11-07T22:08:10.000Z"
ASKED = Asked("call_1", T0 - 30, "Which store?", "Two would do.", (("SQLite", "One file."), ("Postgres", None)))
ID = native_id(SID, "call_1")
AFTER = GONE_AFTER_S + 5


# The item's shape.

def shaped(session=PI, asked=ASKED, **more):
    return shape_pi_ask(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def test_a_pending_call_is_a_poll_in_the_blocking_run_that_only_the_pane_can_answer():
    item = shaped()
    assert item["id"] == ID == "page:" + call_key(SID, "call_1")[:32]
    assert (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["asker"] == {"session_id": SID, "title": "pi-work", "tool": "pi", "host": "hera", "group": "Personal",
                             "conductor": None, "steward": None, "topic": None}
    assert (item["ask"], item["context"], item["context_format"]) == ("Which store?", "Two would do.", "markdown")
    assert item["options"] == [
        {"key": "1", "label": "SQLite", "description": "One file.", "recommended": False, "enabled": False,
         "disabled_reason": ANSWER_IN_PANE},
        {"key": "2", "label": "Postgres", "description": None, "recommended": False, "enabled": False,
         "disabled_reason": ANSWER_IN_PANE}]
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE == "Answer in the pane"
    assert item["escapes"]["reply"]["enabled"] is False and item["escapes"]["chat"]["enabled"] is False
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None,
                              "tool_use_id": "call_1", "steward": None, "q_id": None, "discussion_ids": [],
                              "request_id": None, "dedupe_key": None, "location": None, "kind": "question"}
    assert item["since"] == ts(T0 - 30) and item["positron"] is False and item["chat"] is None
    assert item["risk"]["level"] == "routine" and item["command"] is None
    assert is_native(item) and holds_place(item)  # it asks its session's question: no missed menu beside it


def test_the_items_id_is_stable_for_the_call_and_another_call_or_session_has_another():
    assert shaped()["id"] == shaped(asked=dataclasses.replace(ASKED, question="Reworded?"))["id"]
    other = dataclasses.replace(PI, id="2b3c4d5e-1794000700")
    assert len({ID, shaped(asked=dataclasses.replace(ASKED, call_id="call_2"))["id"], shaped(other)["id"]}) == 3


def test_every_text_of_the_call_is_sanitized_as_every_other_text_is():
    asked = Asked("call\x1b[31m_1\x00", None, "Which\x1b[0m store?\r\nNow\x07?", "token ghp_" + "a" * 36,
                  (("SQ\x00Lite", "One\u202e file."),))
    item = shaped(asked=asked)
    assert item["ask"] == "Which store?\nNow?"
    assert "ghp_" + "a" * 36 not in item["context"] and item["context"].startswith("token ")
    assert item["options"][0]["label"] == "SQLite" and item["options"][0]["description"] == "One file."
    assert item["native"]["tool_use_id"] == "call_1"
    assert item["since"] == ts(T0)  # with no time of its own, when it was first seen


def test_a_call_with_no_question_of_its_own_still_says_that_one_is_open_and_one_from_ahead_begins_now():
    item = shaped(asked=Asked("c", T0 + 3600, None, None, ()))
    assert (item["ask"], item["context"], item["context_format"], item["options"]) == (
        "A question is open in the pane", None, None, [])
    assert item["since"] == ts(T0)  # a far clock ahead of hera's never puts the item in the future


def test_a_call_that_asks_several_questions_shows_the_first_as_its_ask_and_all_of_them_as_its_context():
    batch = (("Which store?", "Two would do.", (("SQLite", "One file."), ("Postgres", None))),
             ("Ship today?", None, ()))
    item = shaped(asked=Asked("c", None, None, None, (), batch))
    assert item["ask"] == "Which store?" and item["options"] == [] and item["context_format"] == "markdown"
    listed = "1. Which store?\n\n   Two would do.\n\n   - SQLite: One file.\n   - Postgres\n\n2. Ship today?"
    assert item["context"] == listed
    # A question given beside them is their heading, as pi-ask-user shows it, and its options are not shown as theirs.
    headed = shaped(asked=Asked("c", None, "Before the release:", "Three things.", (("ignored", None),), batch))
    assert headed["ask"] == "Before the release:" and headed["options"] == []
    assert headed["context"] == "Three things.\n\n" + listed


def test_no_more_options_are_shown_than_an_option_key_can_number():
    many = tuple((f"Option {n}", None) for n in range(OPTIONS_MOST + 5))
    options = shaped(asked=dataclasses.replace(ASKED, options=many))["options"]
    assert len(options) == OPTIONS_MOST == 99 and options[-1]["key"] == "99"


def test_a_positron_sessions_words_are_withheld_wherever_the_item_is_pushed(tmp_path):
    assert shaped(WORK)["positron"] is True
    assert shaped(dataclasses.replace(PI, group=None))["positron"] is True  # no group: it cannot be told
    assert shaped(positron_hosts=("hera",))["positron"] is True
    ctx = make_ctx(tmp_path)
    stored = put_item(ctx.db, {**shaped(WORK), "stream": "blocking"}, T0, ctx.tag_key)
    pushed = snapshot(stored)
    assert pushed["withheld"] is True and pushed["asker"]["title"] is None
    assert (pushed["ask"], pushed["context"], pushed["options"]) == (None, None, None)
    assert pushed["id"] == ID and pushed["kind"] == "poll" and pushed["marks"]["needs_pane"] == ANSWER_IN_PANE


# Registration and withdrawal.

class Readings:
    """What the engine takes of the background reader: its last readings, each with the time of its read."""

    def __init__(self):
        self.now = {}

    def readings(self):
        return dict(self.now)


def listing(at, sessions=None, *, reachable=True, **more):
    sessions = {SID: PI} if sessions is None else sessions
    state = {"hera": HostState(reachable, 0.0, at if reachable else T0)}
    return FakeSources(now=at, sessions=sessions, hosts=state, stewards={}, **more)


def engine_of(tmp_path):
    ctx = make_ctx(tmp_path)
    ctx.pinative = Readings()
    return ctx, Engine(ctx, listing(T0))


def tick(ctx, engine, at, reading=None, *, read_at=None, **more):
    """One tick at `at`, the reader's last reading of the session `reading`, taken at `read_at` (at the tick's own
    time unless given); None for no reading at all."""
    ctx.clock.t = at
    ctx.pinative.now = {} if reading is None else {SID: (reading, at if read_at is None else read_at)}
    engine.sources = listing(at, **more)
    run(engine.tick())


def pending(asked=ASKED):
    return Reading("pending", asked)


def state_of(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return None if item is None else (item["state"], item["stream"], (item["reason"] or {}).get("code"))


def card(ctx, item_id="qna:00000000aaaa", session=SID, **more):
    return session_item(ctx, item_id, "poll", "menu", session, SINCE, stream="blocking", **more)


def close_card(ctx, at, item_id="qna:00000000aaaa"):
    answered = close(get_item(ctx.db, item_id), "answered", "answered", at, ctx.cfg.tz, key="1", secs=3)
    put_item(ctx.db, answered, at, ctx.tag_key)


def test_a_pending_call_becomes_one_item_in_the_blocking_run_and_one_of_the_questions(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    item = get_item(ctx.db, ID)
    assert item["ask"] == "Which store?" and len(item["options"]) == 2 and item["seq"] > 0
    got = counts(open_items(ctx.db), set())
    assert (got["questions"], got["chats"], got["notices"], got["blocking"], got["unread"]) == (1, 0, 0, 1, 1)
    rev = item["rev"]
    tick(ctx, engine, T0 + 5, pending())
    assert get_item(ctx.db, ID)["rev"] == rev and len(open_items(ctx.db)) == 1  # the same call writes nothing more


@pytest.mark.parametrize("reading", [None, unknown("remote-timeout"), NONE])
def test_a_read_that_proves_nothing_and_one_that_finds_no_call_open_nothing(tmp_path, reading):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, reading)
    assert open_items(ctx.db) == []


@pytest.mark.parametrize("reading", [None, unknown("remote-timeout"), unknown("bad-line")])
def test_a_read_that_proves_nothing_closes_nothing(tmp_path, reading):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    for dt in (5, 60, 3600):
        tick(ctx, engine, T0 + dt, reading)
    assert state_of(ctx) == ("open", "blocking", None)


def test_the_calls_result_closes_its_item_as_answered_in_the_pane(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    told = []
    engine.listeners.append(lambda item_id, winner: told.append((item_id, winner)))
    tick(ctx, engine, T0 + 5, NONE)
    assert state_of(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Answered in the pane"
    assert told == [(ID, {"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(T0 + 5)})]
    tick(ctx, engine, T0 + 10, NONE)
    tick(ctx, engine, T0 + 15, None)
    assert state_of(ctx)[2] == "answered_in_pane" and open_items(ctx.db) == []


def test_the_session_going_on_to_another_call_closes_the_first_and_opens_the_second(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    second = dataclasses.replace(ASKED, call_id="call_2", question="And then?")
    tick(ctx, engine, T0 + 5, pending(second))
    assert state_of(ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert state_of(ctx, native_id(SID, "call_2")) == ("open", "blocking", None)
    assert [item["ask"] for item in open_items(ctx.db)] == ["And then?"]


def test_an_item_that_was_answered_in_the_pane_never_comes_back_for_the_same_call(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 5, NONE)
    tick(ctx, engine, T0 + 10, pending())  # a reading that could only be a mistaken one
    assert state_of(ctx)[2] == "answered_in_pane"


def test_a_session_that_is_gone_takes_its_item_with_it_and_brings_it_back_while_the_call_still_stands(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    for dt in (5, 15, AFTER + 5):  # the reader reads no session that is not listed: it says nothing
        tick(ctx, engine, T0 + dt, None, sessions={})
    assert state_of(ctx) == ("resolved_elsewhere", None, "session_ended")
    tick(ctx, engine, T0 + AFTER + 10, None)  # listed again, but nothing read of it yet
    assert state_of(ctx)[2] == "session_ended"
    tick(ctx, engine, T0 + AFTER + 15, pending())
    assert state_of(ctx) == ("open", "blocking", None)

    ctx, engine = engine_of(tmp_path / "answered")
    tick(ctx, engine, T0, pending())
    for dt in (5, 15, AFTER + 5):
        tick(ctx, engine, T0 + dt, None, sessions={})
    tick(ctx, engine, T0 + AFTER + 10, NONE)  # back, and the call answered meanwhile
    assert state_of(ctx)[2] == "session_ended" and open_items(ctx.db) == []


def test_a_reading_of_a_session_that_the_catalog_lacks_opens_nothing(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending(), sessions={})
    assert open_items(ctx.db) == []


def test_a_reader_that_fails_or_is_not_there_stops_no_tick(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    ctx.pinative = types.SimpleNamespace(readings=lambda: 1 / 0)
    engine.sources = listing(T0 + 5)
    run(engine.tick())
    ctx.pinative = None
    engine.sources = listing(T0 + 10)
    run(engine.tick())
    assert state_of(ctx) == ("open", "blocking", None)


# One row, not two.

def test_while_the_directors_card_stands_the_call_has_no_item_and_takes_one_when_the_card_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 5, pending())
    assert state_of(ctx) is None and [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    close_card(ctx, T0 + 7)
    # A reading taken before the card was seen gone may be of the box that the card's own answer has since closed.
    tick(ctx, engine, T0 + 10, pending(), read_at=T0 + 6)
    assert state_of(ctx) is None
    tick(ctx, engine, T0 + 15, pending(), read_at=T0 + 6)
    assert state_of(ctx) is None
    tick(ctx, engine, T0 + 20, pending(), read_at=T0 + 12)  # read after it: the call is still pending
    assert state_of(ctx) == ("open", "blocking", None)


def test_a_card_answered_from_the_app_leaves_no_twin_behind_it(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    tick(ctx, engine, T0, pending())
    close_card(ctx, T0 + 2)
    tick(ctx, engine, T0 + 5, pending(), read_at=T0 + 1)  # the reader has not read since
    tick(ctx, engine, T0 + 10, NONE)                       # and then reads the call's result
    tick(ctx, engine, T0 + 15, NONE)
    assert state_of(ctx) is None and open_items(ctx.db) == []


def test_a_card_that_arrives_after_the_calls_item_takes_its_place_and_gives_it_back_when_it_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    card(ctx)
    tick(ctx, engine, T0 + 5, pending())
    assert state_of(ctx) == ("resolved_elsewhere", None, "superseded")
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    tick(ctx, engine, T0 + 10, pending())
    assert state_of(ctx)[2] == "superseded"
    close_card(ctx, T0 + 12)
    tick(ctx, engine, T0 + 15, pending(), read_at=T0 + 11)
    assert state_of(ctx)[2] == "superseded"  # not on a reading older than the card's leaving
    tick(ctx, engine, T0 + 20, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    back = get_item(ctx.db, ID)
    assert back["reason"] is None and back["escapes"] == shaped()["escapes"] and back["since"] == ts(T0 - 30)


def test_a_card_of_another_session_or_one_that_is_closed_is_no_twin(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx, session="2b3c4d5e-1794000700")
    session_item(ctx, "qna:00000000bbbb", "poll", "menu", SID, SINCE, state="answered")
    tick(ctx, engine, T0, pending(), sessions={SID: PI, "2b3c4d5e-1794000700": dataclasses.replace(
        PI, id="2b3c4d5e-1794000700")})
    assert state_of(ctx) == ("open", "blocking", None)


def test_a_card_whose_answer_is_on_its_way_is_still_the_boxs_card(tmp_path):
    ctx, engine = engine_of(tmp_path)
    item = card(ctx)
    put_item(ctx.db, {**item, "state": "sending", "stream": None}, T0, ctx.tag_key)
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) is None


def test_the_scanners_page_of_the_same_box_gives_way_to_the_calls_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    page = "page:" + "1" * 32
    session_item(ctx, page, "poll", "menu", SID, SINCE, stream="blocking", native_kind="question")
    stall = "page:" + "2" * 32
    session_item(ctx, stall, "notice", "page", SID, SINCE, stream="rest", native_kind="stall")
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, page) == ("resolved_elsewhere", None, "superseded")
    assert state_of(ctx, stall) == ("open", "rest", None)  # a notice of the session's asks nothing, and stays


def test_a_missed_menu_of_the_session_leaves_once_the_calls_item_asks_its_question(tmp_path):
    ctx, engine = engine_of(tmp_path)
    session_item(ctx, f"menu:{SID}", "poll", "menu", SID, SINCE, stream="blocking")
    tick(ctx, engine, T0, pending())
    assert state_of(ctx, f"menu:{SID}") == ("resolved_elsewhere", None, "question_gone")
    assert state_of(ctx) == ("open", "blocking", None)


# The other rules.

def test_the_rules_of_currency_take_it_for_a_question_and_never_judge_what_it_asks(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending(Asked("c", None, None, None, ())))  # even one with no words of its own
    item = get_item(ctx.db, native_id(SID, "c"))
    assert judged_for_asking(item) is False and asks(ctx, item) is True
    for dt in (60, 3600, 2 * 86400):  # nor does it expire, as a notice does
        tick(ctx, engine, T0 + dt, pending(Asked("c", None, None, None, ())))
    assert state_of(ctx, native_id(SID, "c")) == ("open", "blocking", None)


def test_withdrawals_own_rule_of_the_scanners_pages_never_takes_it(tmp_path):
    raw = json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"]
    clean = {**raw, "timestamp": "2026-11-07T14:21:00", "completed_at": "2026-11-07T14:21:30", "questions": [],
             "errors": []}  # a clean pass, begun after the item, that lists no question anywhere
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 90, pending(), state=StateView(2, parse_pass(clean, "America/Los_Angeles"), {}, {}),
         state_changed=True)
    assert state_of(ctx) == ("open", "blocking", None)


def test_an_item_marked_read_stays_so_and_returns_only_while_the_call_is_still_pending(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    item = get_item(ctx.db, ID)
    read = put_item(ctx.db, close(item, "marked_read", "marked_read", T0 + 1, ctx.cfg.tz), T0 + 1, ctx.tag_key)
    tick(ctx, engine, T0 + 5, pending())
    assert state_of(ctx)[0] == "marked_read"
    snap = types.SimpleNamespace(now=T0 + 5)
    engine._native = {SID: (pending(), T0 + 5)}
    assert engine._held_open(read, snap) is True
    engine._native = {SID: (pending(dataclasses.replace(ASKED, call_id="call_2")), T0 + 5)}
    assert engine._held_open(read, snap) is False
    engine._native = {SID: (NONE, T0 + 5)}
    assert engine._held_open(read, snap) is False
    engine._native = {SID: (unknown("remote-failed"), T0 + 5)}
    assert engine._held_open(read, snap) is None
    engine._native = {}
    assert engine._held_open(read, snap) is None


# Notifications.

def test_it_notifies_as_a_blocking_question_once_with_no_answer_button_and_its_card_goes_when_it_closes(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = put_item(ctx.db, {**shaped(), "stream": "blocking"}, ctx.clock.now(), ctx.tag_key)
    assert policy.level_of(item) == "blocking"
    step(); step(19)
    assert posts == []  # its 20 s
    step(1)
    assert len(posts) == 1 and posts[0]["tag"] == item["tag"] and posts[0]["level"] == "active"
    assert [button["kind"] for button in posts[0]["buttons"]] == ["later", "open"]  # no answer from a card
    assert posts[0]["body"].startswith("Which store?\n1 SQLite")
    # The director's card takes its place: the call's own card is withdrawn.
    closed = put_item(ctx.db, close(get_item(ctx.db, ID), "resolved_elsewhere", "superseded", ctx.clock.now(),
                                    ctx.cfg.tz), ctx.clock.now(), ctx.tag_key)
    step(5)
    assert [post["op"] for post in posts] == ["notify", "notify", "clear"]  # its line, and then the card is cleared
    assert all(post["tag"] == item["tag"] for post in posts)
    said = len(posts)
    # And gives it back: an item notifies once, so nothing more is sent for it.
    put_item(ctx.db, reopen(closed), ctx.clock.now(), ctx.tag_key)
    step(5); step(60); step(3600)
    assert len(posts) == said


def test_a_call_that_the_directors_card_takes_within_its_20_s_is_never_notified(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    step = partial(ha_step, ctx)
    item = put_item(ctx.db, {**shaped(), "stream": "blocking"}, ctx.clock.now(), ctx.tag_key)
    step(); step(10)
    put_item(ctx.db, close(item, "resolved_elsewhere", "superseded", ctx.clock.now(), ctx.cfg.tz), ctx.clock.now(),
             ctx.tag_key)
    step(15); step(60)
    assert posts == [] and get_item(ctx.db, ID)["notified"] is None
