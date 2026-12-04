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
from agent_inbox.currency import GONE_AFTER_S, QUESTION_QUIET_S, UNDER_QUESTION, asks, judged_for_asking
from agent_inbox.engine import Engine
from agent_inbox.lifecycle import close, counts, reopen
from agent_inbox.model import option, snapshot
from agent_inbox.notify import policy
from agent_inbox.piasks import is_native
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.discussions import Discussion, Turn
from agent_inbox.readers.pinative import NONE, Asked, Reading, call_key, unknown
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.shape.piask import OPTIONS_MOST, native_id, shape_pi_ask
from agent_inbox.store import events_after, get_item, meta_get, newest_message, open_items, put_item
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_CHOICES, SEVERAL_QUESTIONS, TYPED_ANSWER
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


def test_a_pending_call_of_one_question_is_a_poll_in_the_blocking_run_whose_options_a_tap_answers():
    item = shaped()
    assert item["id"] == ID == "page:" + call_key(SID, "call_1")[:32]
    assert (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["asker"] == {"session_id": SID, "title": "pi-work", "tool": "pi", "host": "hera", "group": "Personal",
                             "conductor": None, "steward": None, "topic": None}
    assert (item["ask"], item["context"], item["context_format"]) == ("Which store?", "Two would do.", "markdown")
    assert item["options"] == [
        {"key": "1", "label": "SQLite", "description": "One file.", "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "Postgres", "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None}]
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None                       # the gateway itself answers its box (C8.15)
    typed = {"enabled": False, "via": None, "reason": "A typed answer: answer at the terminal"}
    assert item["escapes"]["chat"] == typed and TYPED_ANSWER == typed["reason"]
    # John may type his own answer through the box's `Type something.` row (C8.19)
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    closed = shaped(asked=dataclasses.replace(ASKED, freeform=False))  # a call that allows no typed answer
    assert closed["escapes"]["reply"] == typed and closed["marks"]["needs_pane"] is None
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None,
                              "tool_use_id": "call_1", "steward": None, "q_id": None, "discussion_ids": [],
                              "request_id": None, "dedupe_key": None, "location": None, "kind": "question"}
    assert item["since"] == ts(T0 - 30) and item["positron"] is False and item["chat"] is None
    assert item["risk"]["level"] == "routine" and item["command"] is None
    assert is_native(item) and holds_place(item)  # it asks its session's question: no missed menu beside it


def needs(item):
    """The item's mark, where it is also the reason of each of its options, all disabled, and of its escapes."""
    reasons = {option["disabled_reason"] for option in item["options"]} | {
        item["escapes"]["reply"]["reason"], item["escapes"]["chat"]["reason"]}
    assert not any(option["enabled"] for option in item["options"]) and reasons == {item["marks"]["needs_pane"]}
    return item["marks"]["needs_pane"]


def test_what_the_inbox_does_not_answer_is_listed_disabled_and_says_why_in_plain_words():
    assert needs(shaped(asked=dataclasses.replace(ASKED, multiple=True))) == SEVERAL_CHOICES == (
        "Several choices: answer at the terminal")
    batch = (("Which store?", None, (("SQLite", None),)), ("Ship today?", None, ()))
    assert needs(shaped(asked=Asked("c", None, None, None, (), batch))) == SEVERAL_QUESTIONS == (
        "Several questions: answer at the terminal")
    assert needs(shaped(asked=dataclasses.replace(ASKED, options=()))) == TYPED_ANSWER
    for name in (None, "", "-L other", "a b", "x;y", "a" * 129, ".hidden", "caf\u00e9"):
        away = dataclasses.replace(PI, tmux_session=name)
        assert needs(shaped(away)) == NO_TERMINAL == "The session's terminal cannot be reached", name
    # An option of which nothing is left once it is cleaned has no number that is the box's: nothing is answered.
    assert needs(shaped(asked=dataclasses.replace(ASKED, options=(("SQLite", None), ("\x00", None))))) == ANSWER_IN_PANE
    assert needs(shaped(asked=dataclasses.replace(ASKED, question=None))) == ANSWER_IN_PANE
    # One option alone: the pointer cannot be seen to move to it, so the box cannot be proved live (C8.15).
    assert needs(shaped(asked=dataclasses.replace(ASKED, options=(("Go on", None),)))) == ANSWER_IN_PANE
    # An overlay's box stands in from the line's beginning, and is not read.
    assert needs(shaped(asked=dataclasses.replace(ASKED, overlay=True))) == ANSWER_IN_PANE
    assert all(len(line) <= 72 for line in (SEVERAL_CHOICES, SEVERAL_QUESTIONS, TYPED_ANSWER, NO_TERMINAL))


def test_an_option_after_the_ninth_is_listed_and_not_answered_since_no_digit_reaches_it():
    eleven = tuple((f"Option {n}", None) for n in range(1, 12))
    options = shaped(asked=dataclasses.replace(ASKED, options=eleven))["options"]
    assert [one["enabled"] for one in options] == [True] * 9 + [False] * 2
    assert [one["disabled_reason"] for one in options[8:]] == [None, ANSWER_IN_PANE, ANSWER_IN_PANE]


def test_a_protected_question_is_answered_as_a_protected_card_is_and_keeps_its_risk():
    item = shaped(asked=dataclasses.replace(ASKED, question="Shall I push to main?"))
    assert item["risk"]["level"] == "protected" and item["marks"]["needs_pane"] is None
    assert all(option["enabled"] for option in item["options"])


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
        "A question is open at the terminal", None, None, [])
    assert item["marks"]["needs_pane"] == TYPED_ANSWER
    assert item["since"] == ts(T0)  # a far clock ahead of hera's never puts the item in the future


def test_a_call_that_asks_several_questions_shows_the_first_as_its_ask_and_all_of_them_as_its_context():
    batch = (("Which store?", "Two would do.", (("SQLite", "One file."), ("Postgres", None))),
             ("Ship today?", None, ()))
    item = shaped(asked=Asked("c", None, None, None, (), batch))
    assert item["ask"] == "Which store?" and item["options"] == [] and item["context_format"] == "markdown"
    assert item["marks"]["needs_pane"] == SEVERAL_QUESTIONS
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
    assert not any(option["enabled"] for option in options)          # more rows than the item can number


def test_a_positron_sessions_words_are_withheld_wherever_the_item_is_pushed(tmp_path):
    assert shaped(WORK)["positron"] is True
    assert shaped(dataclasses.replace(PI, group=None))["positron"] is True  # no group: it cannot be told
    assert shaped(positron_hosts=("hera",))["positron"] is True
    ctx = make_ctx(tmp_path)
    stored = put_item(ctx.db, {**shaped(WORK), "stream": "blocking"}, T0, ctx.tag_key)
    pushed = snapshot(stored)
    assert pushed["withheld"] is True and pushed["asker"]["title"] is None
    assert (pushed["ask"], pushed["context"], pushed["options"]) == (None, None, None)
    assert pushed["id"] == ID and pushed["kind"] == "poll" and pushed["marks"]["needs_pane"] is None


# Registration and withdrawal.

class Readings:
    """What the engine takes of the background reader: its last readings, each with the time of its read."""

    def __init__(self):
        self.now, self.down = {}, {}

    def readings(self):
        return dict(self.now)

    def failing(self):
        return dict(self.down)

    def unread_sessions(self, now):
        return []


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


SEVERAL = dataclasses.replace(ASKED, multiple=True)  # a call that the inbox does not answer


def kept():
    """A reading of a call that is kept for the terminal, which a card that can be answered is the row before."""
    return pending(SEVERAL)


def rowed(ctx, item_id="qna:00000000aaaa", **more):
    """The director's card of the session's box, one that a tap answers: the row before a call's item that none
    does (`piasks._card_is_row`)."""
    made = card(ctx, item_id, **more)
    answerable = {**made, "options": [option("1", "Yes"), option("2", "No")]}
    return put_item(ctx.db, answerable, ctx.clock.now(), ctx.tag_key)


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
    assert get_item(ctx.db, ID)["reason"]["text"] == "Answered at the terminal"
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


def test_an_item_that_a_wrong_reading_closed_comes_back_when_a_later_read_shows_its_call_pending_again(tmp_path):
    # A read can say `none` wrongly, as where the directory's newest file is for a moment another Pi process's
    # while the box is open. The call's item then left as answered in the pane, and must not be lost for good.
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    since = get_item(ctx.db, ID)["since"]
    tick(ctx, engine, T0 + 5, NONE)
    assert state_of(ctx)[2] == "answered_in_pane"
    tick(ctx, engine, T0 + 10, unknown("bad-line"))
    assert state_of(ctx)[2] == "answered_in_pane"                    # a read that proves nothing brings nothing back
    tick(ctx, engine, T0 + 15, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    back = get_item(ctx.db, ID)
    assert back["reason"] is None and back["escapes"] == shaped()["escapes"] and back["since"] == since
    tick(ctx, engine, T0 + 20, NONE)                                 # and when it is answered, it leaves as before
    assert state_of(ctx)[2] == "answered_in_pane"


def test_the_chat_under_a_question_that_a_wrong_reading_closed_does_not_show_meanwhile(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    talk(ctx, engine, T0 + 5, pending())
    assert state_of(ctx, CHAT)[2] == "superseded"
    since = head(ctx)
    talk(ctx, engine, T0 + 15, NONE)                                 # the wrong reading
    talk(ctx, engine, T0 + 25, pending())                            # and the right one again, inside the half minute
    talk(ctx, engine, T0 + 60, pending())
    assert state_of(ctx) == ("open", "blocking", None) and chat_events(ctx, since) == []


def test_an_item_that_john_marked_read_or_that_left_with_its_session_is_not_brought_back_by_registration(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    for state, code in (("marked_read", "marked_read"), ("resolved_elsewhere", "session_ended")):
        put_item(ctx.db, close({**get_item(ctx.db, ID), "state": "open", "stream": "blocking", "reason": None}, state,
                               code, T0 + 1, ctx.cfg.tz), T0 + 1, ctx.tag_key)
        engine._register_native(types.SimpleNamespace(now=T0 + 5, sessions={SID: PI}))
        assert state_of(ctx)[2] == code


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


# A session that ended, or was killed, with its call open (the coordinator's ruling of 2026-12-04; found on the
# fixtures' `--end`): its item is a row that he cannot answer, and leaves at the second listing in a row that
# lacks the session, not two minutes on.

def listed_at(at, got, sessions=None, *, host="hera", session=PI):
    """Sources at `at` whose last listing of `host` was got at `got`, None for one that was not got."""
    sessions = {SID: session} if sessions is None else sessions
    hosts = {"hera": HostState(True, 0.0, at), host: HostState(got is not None, 0.0, T0 if got is None else got)}
    return FakeSources(now=at, sessions=sessions, hosts=hosts, stewards={})


def at_listing(ctx, engine, at, got, reading=None, **more):
    ctx.clock.t = at
    ctx.pinative.now = {} if reading is None else {SID: (reading, at)}
    engine.sources = listed_at(at, got, **more)
    run(engine.tick())


def test_an_own_calls_item_leaves_at_the_second_listing_in_a_row_that_lacks_its_session(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    at_listing(ctx, engine, T0 + 10, T0 + 10, sessions={})           # the first listing that lacks it: not yet
    assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 15, T0 + 10, sessions={})           # the same listing, read by another tick
    assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 20, T0 + 20, sessions={})           # the second, ten seconds on
    assert state_of(ctx) == ("resolved_elsewhere", None, "session_ended")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Session ended" and T0 + 20 - (T0 + 10) < GONE_AFTER_S


def test_a_host_whose_listing_was_not_got_keeps_the_item_however_long(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    for dt in (10, 70, 200, 900, 3600):                              # its host did not answer: that says nothing
        at_listing(ctx, engine, T0 + dt, None, sessions={})
        assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 3610, T0 + 3610, sessions={})       # a listing got, which lacks it: the first
    at_listing(ctx, engine, T0 + 3620, None, sessions={})            # one not got neither counts nor breaks the run
    assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 3630, T0 + 3630, sessions={})       # the second that was got
    assert state_of(ctx)[2] == "session_ended"


def test_a_listing_that_shows_the_session_again_starts_the_run_over(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    at_listing(ctx, engine, T0 + 10, T0 + 10, sessions={})
    at_listing(ctx, engine, T0 + 20, T0 + 20, pending())             # listed again, its call pending still
    at_listing(ctx, engine, T0 + 30, T0 + 30, sessions={})
    assert state_of(ctx) == ("open", "blocking", None)               # one listing lacks it, not two in a row
    at_listing(ctx, engine, T0 + 40, T0 + 40, sessions={})
    assert state_of(ctx)[2] == "session_ended"


def test_a_remote_sessions_item_leaves_at_its_hosts_second_listing_and_an_archived_one_likewise(tmp_path):
    far = dataclasses.replace(PI, host="clio", remote="clio")
    ctx, engine = engine_of(tmp_path)
    at_listing(ctx, engine, T0, T0, pending(), host="clio", session=far)
    assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 60, T0 + 60, sessions={}, host="clio")
    at_listing(ctx, engine, T0 + 65, T0 + 60, sessions={}, host="clio")
    assert state_of(ctx) == ("open", "blocking", None)
    at_listing(ctx, engine, T0 + 120, T0 + 120, sessions={}, host="clio")   # a remote is listed every minute
    assert state_of(ctx)[2] == "session_ended"
    ctx, engine = engine_of(tmp_path / "archived")
    tick(ctx, engine, T0, pending())
    gone = {SID: dataclasses.replace(PI, archived=True)}
    at_listing(ctx, engine, T0 + 10, T0 + 10, sessions=gone)
    at_listing(ctx, engine, T0 + 20, T0 + 20, sessions=gone)
    assert state_of(ctx)[2] == "session_ended"


def test_an_item_that_left_so_comes_back_when_its_session_is_listed_again_with_its_call_pending(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    at_listing(ctx, engine, T0 + 10, T0 + 10, sessions={})
    at_listing(ctx, engine, T0 + 20, T0 + 20, sessions={})           # a listing that lacked a row for a moment
    assert state_of(ctx)[2] == "session_ended"
    at_listing(ctx, engine, T0 + 30, T0 + 30, pending())
    assert state_of(ctx) == ("open", "blocking", None)


STOPPED = {SID: dataclasses.replace(PI, status="stopped")}
RESUMED = {SID: dataclasses.replace(PI, substate="idle-at-empty-prompt")}   # at its prompt again: no box, no menu


def test_a_call_whose_session_was_seen_stopped_is_over_though_its_file_still_shows_it_pending(tmp_path):
    # Pi writes a result for a call that is cancelled or aborted, but none for one whose process was killed inside
    # the box; and a resumed session writes none either, until its next message. The file then shows the call
    # pending with no box on any screen. A listing that showed the session stopped says that the process which held
    # the box ended, and the box with it.
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 5, None, sessions=STOPPED)                # killed: the reader reads no stopped session
    assert state_of(ctx) == ("resolved_elsewhere", None, "session_ended")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Session ended"
    for dt in (10, 15, 60, AFTER, 2 * AFTER):                        # resumed: its file is as it was
        tick(ctx, engine, T0 + dt, pending(), sessions=RESUMED)
        assert state_of(ctx)[2] == "session_ended" and open_items(ctx.db) == [], dt
    again = Engine(ctx, listing(T0 + 3 * AFTER))                     # nor after a restart of the gateway
    tick(ctx, again, T0 + 3 * AFTER, pending(), sessions=RESUMED)
    tick(ctx, again, T0 + 3 * AFTER + 5, pending(), sessions=RESUMED)
    assert state_of(ctx)[2] == "session_ended" and open_items(ctx.db) == []
    second = dataclasses.replace(ASKED, call_id="call_2", question="And then?")
    tick(ctx, again, T0 + 3 * AFTER + 10, pending(second))           # the session's next call is its own
    assert state_of(ctx, native_id(SID, "call_2")) == ("open", "blocking", None)


def test_a_call_that_had_the_directors_card_for_its_row_is_over_too_when_its_session_is_seen_stopped(tmp_path):
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)
    tick(ctx, engine, T0, kept())                                 # the card is the row; the call is known
    assert state_of(ctx) is None
    tick(ctx, engine, T0 + 5, None, sessions=STOPPED)
    close_card(ctx, T0 + 6)
    for dt in (10, 15, 60, 120):
        tick(ctx, engine, T0 + dt, kept(), sessions=RESUMED)
    assert state_of(ctx) is None and open_items(ctx.db) == []        # no item for a box that is gone


def test_a_dead_call_keeps_no_chat_out_and_a_queued_session_counts_as_a_stopped_one(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    talk(ctx, engine, T0 + 5, pending())
    assert state_of(ctx, CHAT)[2] == "superseded"
    tick(ctx, engine, T0 + 10, None, sessions={SID: dataclasses.replace(PI, status="queued")},
         discussions=([DISCUSSION], []), router_rows=[])
    assert state_of(ctx)[2] == "session_ended"
    talk(ctx, engine, T0 + 15, pending())
    talk(ctx, engine, T0 + 10 + QUIET, pending())                    # the file still shows the call: it holds nothing
    talk(ctx, engine, T0 + 15 + QUIET, pending())
    assert state_of(ctx, CHAT) == ("open", "rest", None) and state_of(ctx)[2] == "session_ended"


def test_a_session_in_error_or_missing_from_a_listing_ends_no_call(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 5, pending(), sessions={SID: dataclasses.replace(PI, status="error")})
    tick(ctx, engine, T0 + 10, None, sessions={})                    # one listing that lacks it proves nothing
    tick(ctx, engine, T0 + 15, pending())
    assert state_of(ctx) == ("open", "blocking", None)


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
    rowed(ctx)
    tick(ctx, engine, T0, kept())
    tick(ctx, engine, T0 + 5, kept())
    assert state_of(ctx) is None and [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    close_card(ctx, T0 + 7)
    # A reading taken before the card was seen gone may be of the box that the card's own answer has since closed.
    tick(ctx, engine, T0 + 10, kept(), read_at=T0 + 6)
    assert state_of(ctx) is None
    tick(ctx, engine, T0 + 15, kept(), read_at=T0 + 6)
    assert state_of(ctx) is None
    tick(ctx, engine, T0 + 20, kept(), read_at=T0 + 12)  # read after it: the call is still pending
    assert state_of(ctx) == ("open", "blocking", None)


def test_a_card_answered_from_the_app_leaves_no_twin_behind_it(tmp_path):
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)
    tick(ctx, engine, T0, kept())
    close_card(ctx, T0 + 2)
    tick(ctx, engine, T0 + 5, kept(), read_at=T0 + 1)  # the reader has not read since
    tick(ctx, engine, T0 + 10, NONE)                       # and then reads the call's result
    tick(ctx, engine, T0 + 15, NONE)
    assert state_of(ctx) is None and open_items(ctx.db) == []


def test_a_card_that_arrives_after_the_calls_item_takes_its_place_and_gives_it_back_when_it_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, kept())
    assert state_of(ctx) == ("open", "blocking", None)
    rowed(ctx)
    tick(ctx, engine, T0 + 5, kept())
    assert state_of(ctx) == ("resolved_elsewhere", None, "superseded")
    assert [item["id"] for item in open_items(ctx.db)] == ["qna:00000000aaaa"]
    tick(ctx, engine, T0 + 10, kept())
    assert state_of(ctx)[2] == "superseded"
    close_card(ctx, T0 + 12)
    tick(ctx, engine, T0 + 15, kept(), read_at=T0 + 11)
    assert state_of(ctx)[2] == "superseded"  # not on a reading older than the card's leaving
    tick(ctx, engine, T0 + 20, kept())
    assert state_of(ctx) == ("open", "blocking", None)
    back = get_item(ctx.db, ID)
    assert back["reason"] is None and back["escapes"] == shaped(asked=SEVERAL)["escapes"]
    assert back["since"] == ts(T0 - 30)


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


# One row, reversed (C8.15): a call's item that a tap answers is the row, and the card gives way.

def test_a_calls_item_that_the_inbox_answers_takes_the_row_from_a_card_that_stood_first(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)                                                        # no router is approved: nothing answers it
    told = []
    engine.listeners.append(lambda item_id, winner: told.append(item_id))
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, "qna:00000000aaaa") == ("resolved_elsewhere", None, "superseded")
    assert told == ["qna:00000000aaaa"] and [item["id"] for item in open_items(ctx.db)] == [ID]
    for dt in (5, 10, 300):
        tick(ctx, engine, T0 + dt, pending())
    assert state_of(ctx) == ("open", "blocking", None) and len(open_items(ctx.db)) == 1
    tick(ctx, engine, T0 + 305, NONE)                                # answered at the terminal: neither comes back
    tick(ctx, engine, T0 + 310, NONE)
    assert state_of(ctx)[2] == "answered_in_pane" and state_of(ctx, "qna:00000000aaaa")[2] == "superseded"
    assert open_items(ctx.db) == []


def test_a_card_that_arrives_after_a_calls_item_that_the_inbox_answers_gives_way_at_once(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    rowed(ctx)                                                       # even a card that a tap could answer
    tick(ctx, engine, T0 + 5, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, "qna:00000000aaaa") == ("resolved_elsewhere", None, "superseded")
    card(ctx, "qna:00000000bbbb")
    tick(ctx, engine, T0 + 10, pending())
    assert [item["id"] for item in open_items(ctx.db)] == [ID]


def test_a_card_that_the_router_raises_while_the_calls_item_stands_is_never_in_the_stream(tmp_path):
    from agent_inbox.readers.routerstore import RouterRow
    from tests.helpers import router_row
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    since = head(ctx)
    box = {"body": "", "question": "Which store?", "options": {"1": "SQLite", "2": "Postgres"}, "selected": 1,
           "tool": "pi", "fingerprint": "c" * 64}                    # a Pi box as the scanner reads one
    row = RouterRow(**router_row(id="00000000cccc", location="local/pi-work", identity={"session": SID, "tool": "pi"},
                                 created=T0 + 1, snapshot=box))
    tick(ctx, engine, T0 + 5, pending(), router_rows=[row])
    assert state_of(ctx, "qna:00000000cccc") == ("resolved_elsewhere", None, "superseded")
    shown = [event["data"]["id"] for event in events_after(ctx.db, since, 500)
             if event["type"] == "item" and event["data"]["stream"] is not None]
    assert "qna:00000000cccc" not in shown and state_of(ctx) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 10, pending(), router_rows=[row])         # and it stays so while the row is pending
    assert state_of(ctx, "qna:00000000cccc")[2] == "superseded" and len(open_items(ctx.db)) == 1
    # Amended for the coordinator's ruling of 2026-12-02 (John's J90: an answered question does not come back).
    # Until then only this tick's reading of the same call, pending, refused a card: where the reader proved
    # nothing of the session, or the call was answered and its item not yet withdrawn, the card was registered as
    # any card is, and so a card whose call John had just answered was shown. This row was made while the call's
    # item stood, so it is that call's copy whatever the reading says now (`NativeAsks._copy_of_call`).
    for at, reading, first in ((T0 + 20, unknown("remote-failed"), "resolved_elsewhere"),
                               (T0 + 40, None, "resolved_elsewhere"), (T0 + 60, NONE, "resolved_elsewhere"),
                               # A reading newer than the card that shows another call pending: the card's box is
                               # that call's, whose item is the row, and the card is never in the stream (J91).
                               (T0 + 80, pending(dataclasses.replace(ASKED, call_id="call_2")), "resolved_elsewhere")):
        ctx3, engine3 = engine_of(tmp_path / f"at{int(at - T0)}")
        tick(ctx3, engine3, T0, pending())
        mark = head(ctx3)
        tick(ctx3, engine3, at, reading, router_rows=[row])
        opened = [event["data"]["state"] for event in events_after(ctx3.db, mark, 500)
                  if event["type"] == "item" and event["data"]["id"] == "qna:00000000cccc"]
        assert opened and opened[0] == first, at
    # A card of a call that the inbox does not answer is registered as any card: it may be the row.
    other = RouterRow(**router_row(id="00000000dddd", location="local/pi-work", snapshot=box,
                                   identity={"session": SID, "tool": "pi"}, created=T0 + 20))
    ctx2, engine2 = engine_of(tmp_path / "two")
    tick(ctx2, engine2, T0, kept())
    tick(ctx2, engine2, T0 + 5, kept(), router_rows=[other])
    card_now = get_item(ctx2.db, "qna:00000000dddd")
    assert card_now["state"] == "open" and card_now["options"][0]["enabled"] is True
    assert state_of(ctx2)[2] == "superseded"                         # and the call's item gives way to it


def test_a_card_gives_way_while_johns_answer_to_the_calls_item_is_on_its_way(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    for at, state in ((T0 + 1, "held"), (T0 + 6, "sending")):
        own = get_item(ctx.db, ID)
        put_item(ctx.db, {**own, "state": state, "stream": None}, at, ctx.tag_key)
        card(ctx, f"qna:0000000{int(at - T0):05d}")
        tick(ctx, engine, at + 4, pending())
        assert state_of(ctx, f"qna:0000000{int(at - T0):05d}")[2] == "superseded", state
        assert state_of(ctx)[0] == state                             # and his answer goes on as it was


def test_a_card_whose_answer_is_on_its_way_keeps_the_row_and_hands_it_over_when_it_goes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    item = card(ctx)
    put_item(ctx.db, {**item, "state": "sending", "stream": None}, T0, ctx.tag_key)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 5, pending())
    assert state_of(ctx) is None and state_of(ctx, "qna:00000000aaaa")[0] == "sending"
    close_card(ctx, T0 + 7)                                          # its answer settled: the box may be gone
    tick(ctx, engine, T0 + 10, pending(), read_at=T0 + 6)
    assert state_of(ctx) is None                                     # not on a reading older than its leaving
    tick(ctx, engine, T0 + 15, pending(), read_at=T0 + 12)
    assert state_of(ctx) == ("open", "blocking", None)               # the call still stands: its item is the row


def test_where_neither_can_be_answered_the_calls_item_is_the_row_since_it_says_why(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    tick(ctx, engine, T0, kept())
    assert state_of(ctx) == ("open", "blocking", None) and get_item(ctx.db, ID)["marks"]["needs_pane"] == (
        "Several choices: answer at the terminal")
    assert state_of(ctx, "qna:00000000aaaa")[2] == "superseded"


def test_a_card_that_is_the_row_and_that_a_tap_answers_keeps_it_though_the_call_becomes_one_the_inbox_answers(tmp_path):
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)
    tick(ctx, engine, T0, kept())
    assert state_of(ctx) is None                                     # the card is the row
    # The same call, read as one that a choice answers: the card was shown first and a tap answers it, so it keeps
    # the row, and no second row takes its place (J91). Until 2026-12-01 the call's item took it at once.
    tick(ctx, engine, T0 + 5, pending(), read_at=T0 + 1)
    assert state_of(ctx) is None and state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)


def test_the_chat_stays_out_while_the_row_passes_from_the_card_to_the_calls_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    card(ctx)
    talk(ctx, engine, T0 + 5)                                        # the card alone: the chat leaves
    assert state_of(ctx, CHAT)[2] == "superseded"
    since = head(ctx)
    for dt in (10, 15, 45, 120):                                     # the call's item takes the row
        talk(ctx, engine, T0 + dt, pending())
        assert state_of(ctx) == ("open", "blocking", None) and state_of(ctx, CHAT)[2] == "superseded", dt
    assert chat_events(ctx, since) == []


def test_the_scanners_page_of_the_same_box_gives_way_to_the_calls_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    page = "page:" + "1" * 32
    session_item(ctx, page, "poll", "menu", SID, SINCE, stream="blocking", native_kind="question")
    notice = "page:" + "2" * 32                                      # an error's: a stall is no item (J92)
    session_item(ctx, notice, "notice", "page", SID, SINCE, stream="rest", native_kind="error")
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, page) == ("resolved_elsewhere", None, "superseded")
    assert state_of(ctx, notice) == ("open", "rest", None)  # a notice of the session's asks nothing, and stays


def test_a_missed_menu_of_the_session_leaves_once_the_calls_item_asks_its_question(tmp_path):
    ctx, engine = engine_of(tmp_path)
    session_item(ctx, f"menu:{SID}", "poll", "menu", SID, SINCE, stream="blocking")
    tick(ctx, engine, T0, pending())
    assert state_of(ctx, f"menu:{SID}") == ("resolved_elsewhere", None, "question_gone")
    assert state_of(ctx) == ("open", "blocking", None)


# One row for one question (the coordinator's ruling B): while a question of a session stands in the stream, the
# director's card or the call's own item, that session's discussion chat is not in the stream beside it.

CHAT = f"chat:{SID}"
DISCUSSION = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/pi-work", identity={"session": SID},
                        context="Which constraints matter to you?", state="active", thread=None, created=T0 - 3600,
                        request="native:r1")
REPORT = dataclasses.replace(DISCUSSION, context="The index is rebuilt.")
QUIET = QUESTION_QUIET_S


def talk(ctx, engine, at, reading=None, *, discussion=DISCUSSION, turns=(), read_at=None):
    """One tick at `at` with the session's discussion bound, and the reader's last reading of the session."""
    tick(ctx, engine, at, reading, read_at=read_at, discussions=([discussion], list(turns)), router_rows=[])


def chat_events(ctx, after=0):
    """The states in which the chat was written into the stream after the event `after`, oldest first."""
    return [event["data"]["state"] for event in events_after(ctx.db, after, 500)
            if event["type"] == "item" and event["data"]["id"] == CHAT and event["data"]["stream"] is not None]


def head(ctx):
    return ctx.db.execute("SELECT COALESCE(MAX(seq), 0) FROM events").fetchone()[0]


def test_a_chat_in_the_stream_leaves_when_a_card_of_its_session_stands_and_comes_back_when_none_does(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    card(ctx)
    talk(ctx, engine, T0 + 5)
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "superseded")
    assert get_item(ctx.db, CHAT)["reason"]["text"] == "Superseded"
    talk(ctx, engine, T0 + 10)
    talk(ctx, engine, T0 + 300)
    assert state_of(ctx, CHAT)[2] == "superseded"                    # for as long as the card stands
    close_card(ctx, T0 + 301)
    talk(ctx, engine, T0 + 305)
    talk(ctx, engine, T0 + 300 + QUIET - 1)
    assert state_of(ctx, CHAT)[2] == "superseded"                    # not at once: another row of the box may follow
    talk(ctx, engine, T0 + 300 + QUIET)
    assert state_of(ctx, CHAT) == ("open", "rest", None)             # its newest turn still asks: the ordinary rules


def test_a_chat_that_is_new_while_a_question_stands_is_stored_out_of_the_stream_and_enters_when_it_is_gone(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())                                 # the call's own item stands first
    assert state_of(ctx) == ("open", "blocking", None)
    talk(ctx, engine, T0 + 5, pending())
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "superseded") and chat_events(ctx) == []
    talk(ctx, engine, T0 + 10, NONE)                                 # answered in the pane
    assert state_of(ctx)[2] == "answered_in_pane"
    talk(ctx, engine, T0 + 15, NONE)
    assert chat_events(ctx) == []
    talk(ctx, engine, T0 + 10 + QUIET, NONE)
    assert state_of(ctx, CHAT) == ("open", "rest", None) and chat_events(ctx) == ["open"]


def test_the_chat_does_not_flap_while_the_card_and_the_calls_item_hand_over_to_each_other(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    rowed(ctx)
    talk(ctx, engine, T0 + 5, kept())                             # the director's card is the row
    assert state_of(ctx, CHAT)[2] == "superseded" and state_of(ctx) is None
    since = head(ctx)
    close_card(ctx, T0 + 7)                                          # the card goes; the call is still pending
    for dt in (10, 15, 20, 25, 30, 35, 40, 45):                      # the reader has not read since the card went
        talk(ctx, engine, T0 + dt, kept(), read_at=T0 + 6)
        assert state_of(ctx) is None and state_of(ctx, CHAT)[2] == "superseded", dt
    talk(ctx, engine, T0 + 50, kept())                            # it has: the call's own item is the row now
    assert state_of(ctx) == ("open", "blocking", None) and state_of(ctx, CHAT)[2] == "superseded"
    rowed(ctx, "qna:00000000bbbb")                                    # and a card takes its place again
    talk(ctx, engine, T0 + 55, kept())
    assert state_of(ctx)[2] == "superseded" and state_of(ctx, CHAT)[2] == "superseded"
    close_card(ctx, T0 + 57, "qna:00000000bbbb")
    for dt in (60, 65, 70, 100, 130, 200):                           # no card and no item, but the call is pending
        talk(ctx, engine, T0 + dt, kept(), read_at=T0 + 56)
        assert state_of(ctx, CHAT)[2] == "superseded", dt
    assert chat_events(ctx, since) == []                             # not once in the stream through all of it


@pytest.mark.parametrize("discussion,turns,back", [
    (DISCUSSION, (), True),                                          # its newest turn still asks
    (REPORT, (), False),                                             # it only reports: the ordinary rules keep it out
    (DISCUSSION, "his", True),                                       # a report that answers his own message
])
def test_once_the_question_is_answered_in_the_pane_the_chat_comes_back_by_the_ordinary_rules(tmp_path, discussion,
                                                                                            turns, back):
    if turns == "his":
        turns = (Turn(event="app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", discussion=DISCUSSION.id,
                      body="Go on.", state="done", created=T0 - 60, result="Done: the append path is settled.",
                      wait=None, wait_at=None, sent_at=T0 - 50, hold=None, request="native:r2"),)
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0, discussion=DISCUSSION, turns=turns)        # in the stream: it asks, or it answers him
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    talk(ctx, engine, T0 + 5, pending(), discussion=discussion, turns=turns)
    assert state_of(ctx) == ("open", "blocking", None) and state_of(ctx, CHAT)[2] == "superseded"
    talk(ctx, engine, T0 + 10, NONE, discussion=discussion, turns=turns)
    assert state_of(ctx)[2] == "answered_in_pane"
    talk(ctx, engine, T0 + 10 + QUIET, NONE, discussion=discussion, turns=turns)
    talk(ctx, engine, T0 + 15 + QUIET, NONE, discussion=discussion, turns=turns)
    assert state_of(ctx, CHAT) == (("open", "rest", None) if back else ("resolved_elsewhere", None, "superseded"))


def test_the_answer_to_his_own_message_that_comes_while_a_question_stands_waits_for_the_question_to_go(tmp_path):
    # The coordinator's ruling 11 brings his chat back with the reply to a message of his own, whatever it says;
    # but not beside a question of the same session: it stays out until the question is gone, and then returns.
    event = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
    working = Turn(event=event, discussion=DISCUSSION.id, body="Go on.", state="waiting", created=T0 - 6, result=None,
                   wait=None, wait_at=None, sent_at=T0 + 4, hold=None, request="native:r2")
    done = dataclasses.replace(working, state="done", result="Done: the append path is settled.")
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    talk(ctx, engine, T0 + 5, turns=[working])                       # his message is sent: the session works on it
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")
    card(ctx)                                                        # and then it asks, by a card
    since = head(ctx)
    for dt in (10, 15, 20, 60):
        talk(ctx, engine, T0 + dt, turns=[done])                     # its answer to him is there, under the card
        assert state_of(ctx, CHAT)[0] == "resolved_elsewhere", dt
    assert newest_message(ctx.db, CHAT, "agent")[0] == f"reply:{event}" and chat_events(ctx, since) == []
    close_card(ctx, T0 + 62)
    talk(ctx, engine, T0 + 65, turns=[done])
    talk(ctx, engine, T0 + 60 + QUIET - 1, turns=[done])
    assert chat_events(ctx, since) == []                             # not between two rows of one box
    talk(ctx, engine, T0 + 60 + QUIET, turns=[done])
    assert state_of(ctx, CHAT) == ("open", "rest", None) and get_item(ctx.db, CHAT)["ask"] is None
    assert chat_events(ctx, since) == ["open"]                       # and then it returns, once, though it only reports


APP = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"
WORKING = Turn(event=APP, discussion=DISCUSSION.id, body="Go on.", state="waiting", created=T0 - 6, result=None,
               wait=None, wait_at=None, sent_at=T0 + 4, hold=None, request="native:r2")


def test_the_answer_that_came_under_a_question_still_brings_his_chat_back_after_a_restart(tmp_path):
    # The re-review's minor 2: the chat waits out as `moved_on`, noted for its return in memory alone; a restart
    # dropped the note, and the chat stayed out for good.
    done = dataclasses.replace(WORKING, state="done", result="Done: the append path is settled.")
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    talk(ctx, engine, T0 + 5, turns=[WORKING])
    assert state_of(ctx, CHAT)[2] == "moved_on"
    card(ctx)
    talk(ctx, engine, T0 + 10, turns=[done])                         # his answer arrives under the card
    assert state_of(ctx, CHAT)[2] == "moved_on"
    close_card(ctx, T0 + 12)
    again = Engine(ctx, listing(T0 + 15))                            # a new process: its note of the message is gone
    talk(ctx, again, T0 + 15, turns=[done])
    assert state_of(ctx, CHAT)[2] == "moved_on"
    talk(ctx, again, T0 + 15 + QUIET, turns=[done])
    assert state_of(ctx, CHAT) == ("open", "rest", None)


def test_a_chat_taken_out_whose_turn_is_the_agents_when_the_question_goes_still_returns_when_that_turn_ends_held(
        tmp_path):
    # The re-review's minor 3: the return pass forgot a chat that it found out by its turn, and the held turn's own
    # return looks for `moved_on`, which a chat taken out by a question is not.
    held = dataclasses.replace(WORKING, state="held", hold="no-reply")
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    card(ctx)
    talk(ctx, engine, T0 + 5, turns=[WORKING])                       # taken out by the card, his message sent meanwhile
    assert state_of(ctx, CHAT)[2] == "superseded"
    close_card(ctx, T0 + 7)
    for dt in (10, 10 + QUIET, 20 + QUIET, 120):                     # the question gone: but its turn is the agent's
        talk(ctx, engine, T0 + dt, turns=[WORKING])
        assert state_of(ctx, CHAT)[2] == "superseded", dt
    talk(ctx, engine, T0 + 3700, turns=[held])                       # the turn ends held, with no reply to come
    talk(ctx, engine, T0 + 3705, turns=[held])
    assert state_of(ctx, CHAT) == ("open", "rest", None)


def test_a_chat_that_the_ordinary_rules_keep_out_for_good_is_forgotten_by_the_return_pass(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    card(ctx)
    talk(ctx, engine, T0 + 5, discussion=REPORT)
    assert json.loads(meta_get(ctx.db, UNDER_QUESTION)) == [CHAT]
    close_card(ctx, T0 + 7)
    talk(ctx, engine, T0 + 10 + QUIET, discussion=REPORT)            # it asks nothing: nothing more to wait for
    assert state_of(ctx, CHAT)[2] == "superseded" and json.loads(meta_get(ctx.db, UNDER_QUESTION)) == []


def test_the_chat_comes_back_after_a_restart_and_a_chat_superseded_by_something_else_does_not(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    card(ctx)
    talk(ctx, engine, T0 + 5)
    assert state_of(ctx, CHAT)[2] == "superseded"
    close_card(ctx, T0 + 7)
    again = Engine(ctx, listing(T0 + 10))                            # a new process: what it kept in memory is gone
    talk(ctx, again, T0 + 10)
    assert state_of(ctx, CHAT)[2] == "superseded"                    # it waits its while from its own start
    talk(ctx, again, T0 + 10 + QUIET)
    assert state_of(ctx, CHAT) == ("open", "rest", None)

    ctx, engine = engine_of(tmp_path / "new")                        # a chat that was new while the question stood
    card(ctx)
    talk(ctx, engine, T0)
    assert state_of(ctx, CHAT)[2] == "superseded" and chat_events(ctx) == []
    close_card(ctx, T0 + 2)
    again = Engine(ctx, listing(T0 + 5))                             # the note that it took a new message is gone
    talk(ctx, again, T0 + 5)
    talk(ctx, again, T0 + 5 + QUIET)
    assert state_of(ctx, CHAT) == ("open", "rest", None) and chat_events(ctx) == ["open"]

    ctx, engine = engine_of(tmp_path / "declared")                   # one that a declared poll took out (C8.12)
    talk(ctx, engine, T0)
    put_item(ctx.db, close(get_item(ctx.db, CHAT), "resolved_elsewhere", "superseded", T0 + 1, ctx.cfg.tz), T0 + 1,
             ctx.tag_key)
    for dt in (5, 10, QUIET + 10, 10 * QUIET):
        talk(ctx, engine, T0 + dt)
    assert state_of(ctx, CHAT)[2] == "superseded"                    # it comes back with its agent's next message


def test_a_chat_of_the_direct_routes_own_and_a_chat_with_his_write_on_its_way_are_left_where_they_are(tmp_path):
    ctx, engine = engine_of(tmp_path)
    item = session_item(ctx, CHAT, "chat", "conductor", SID, SINCE, stream="rest")
    item["chat"] = {"session_id": SID, "route": "conductor", "binding": None, "turn": "john", "parked": False,
                    "live_line": None, "quick_replies": [], "last_agent_at": SINCE}
    put_item(ctx.db, item, T0, ctx.tag_key)
    card(ctx)
    tick(ctx, engine, T0 + 5)
    tick(ctx, engine, T0 + 10)
    assert state_of(ctx, CHAT) == ("open", "rest", None)             # only a chat that a discussion binds is judged

    ctx, engine = engine_of(tmp_path / "held")
    talk(ctx, engine, T0)
    ctx.db.execute("INSERT INTO holds (hold_id, device_id, op, target, state, due_at, created_at) "
                   "VALUES ('h-1', '7c1e2b9a40d3', 'message', ?, 'held', ?, ?)", (CHAT, T0 + 3600, T0))
    card(ctx)
    talk(ctx, engine, T0 + 5)
    assert state_of(ctx, CHAT) == ("open", "rest", None)             # nothing closes under a write of his
    ctx.db.execute("DELETE FROM holds")
    talk(ctx, engine, T0 + 10)
    assert state_of(ctx, CHAT)[2] == "superseded"


def test_a_card_marked_read_is_no_question_in_the_stream_and_a_pending_call_alone_takes_no_open_chat_out(tmp_path):
    ctx, engine = engine_of(tmp_path)
    talk(ctx, engine, T0)
    stored = card(ctx)
    put_item(ctx.db, close(stored, "marked_read", "marked_read", T0 + 1, ctx.cfg.tz), T0 + 1, ctx.tag_key)
    talk(ctx, engine, T0 + 5, unknown("remote-failed"))
    talk(ctx, engine, T0 + 10, unknown("remote-failed"))
    assert state_of(ctx, CHAT) == ("open", "rest", None)


# The scanner's own reading of the box. It pages a Pi session's box as a prose question, which the engine folds
# into the session's chat (CC-9): a second row for the one box, which no discussion binds.

RAW_PASS = json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"]
BOX_PAGE = {"where": "local/pi-work", "status": "waiting",
            "question": "Which store?\n\nContext (2 lines) - ctrl+e expand\n\nOptions: 1. SQLite 2. Postgres"}
NEXT_PAGE = {"where": "local/pi-work", "status": "waiting", "question": "The store is in.\n\nShall I migrate it now?"}


def paged(number, *questions):
    """The scanner's pass `number`, which pages `questions` as prose questions and names the session."""
    raw = {**RAW_PASS, "timestamp": f"2026-11-07T14:{20 + number}:40", "questions": list(questions),
           "completed_at": f"2026-11-07T14:{20 + number}:50", "stalled_sessions": [], "steward_alerts": [],
           "errors": [], "actions": [], "session_ids": {"local/pi-work": SID}}
    return StateView(number, parse_pass(raw, "America/Los_Angeles"), {}, {})


PROSE = dataclasses.replace(PI, substate=None)  # as agent-deck lists a Pi session at its box: no menu's substate


def scan(ctx, engine, at, reading, state, **more):
    tick(ctx, engine, at, reading, state=state, state_changed=True, sessions={SID: PROSE}, **more)


def pages_of(ctx):
    """The scanner's own `page:` items in the store."""
    return [row["id"] for row in ctx.db.execute("SELECT id FROM items WHERE id >= 'page:' AND id < 'page;'")
            if row["id"] != ID]


def test_the_scanners_prose_page_of_a_pending_calls_box_is_folded_into_no_chat_and_makes_no_page(tmp_path):
    ctx, engine = engine_of(tmp_path)
    scan(ctx, engine, T0, pending(), paged(1, BOX_PAGE))           # the reading and the page in one tick
    assert state_of(ctx) == ("open", "blocking", None)
    assert get_item(ctx.db, CHAT) is None and pages_of(ctx) == []
    for number, dt in ((2, 60), (3, 120)):                           # for as long as the call is pending
        scan(ctx, engine, T0 + dt, pending(), paged(number, BOX_PAGE))
    assert get_item(ctx.db, CHAT) is None and pages_of(ctx) == []
    # Answered. A pass that was begun before the answer still lists the box: it is the same page, and is folded
    # no more than it was, for as long as the passes go on listing it.
    scan(ctx, engine, T0 + 125, NONE, paged(3, BOX_PAGE))
    scan(ctx, engine, T0 + 180, NONE, paged(4, BOX_PAGE))
    assert state_of(ctx)[2] == "answered_in_pane" and get_item(ctx.db, CHAT) is None and pages_of(ctx) == []
    scan(ctx, engine, T0 + 240, NONE, paged(5))                     # it has left the pane
    assert get_item(ctx.db, CHAT) is None
    scan(ctx, engine, T0 + 300, NONE, paged(6, BOX_PAGE))           # the same words asked again, as prose: a question
    assert state_of(ctx, CHAT) == ("open", "rest", None)


def test_a_call_marked_read_keeps_its_boxs_page_out_of_the_chat_too(tmp_path):
    ctx, engine = engine_of(tmp_path)
    scan(ctx, engine, T0, pending(), paged(1, BOX_PAGE))
    put_item(ctx.db, close(get_item(ctx.db, ID), "marked_read", "marked_read", T0 + 1, ctx.cfg.tz), T0 + 1,
             ctx.tag_key)
    scan(ctx, engine, T0 + 60, pending(), paged(2, BOX_PAGE))      # the question that John put away is no chat row
    assert state_of(ctx)[0] == "marked_read" and get_item(ctx.db, CHAT) is None and pages_of(ctx) == []


@pytest.mark.parametrize("reading", [None, NONE, unknown("remote-failed")])
def test_a_prose_page_is_folded_as_ever_while_no_reading_shows_a_call_pending(tmp_path, reading):
    ctx, engine = engine_of(tmp_path)
    scan(ctx, engine, T0, reading, paged(1, BOX_PAGE))
    assert state_of(ctx, CHAT) == ("open", "rest", None) and get_item(ctx.db, CHAT)["native"]["kind"] == "question"


def test_a_chat_that_holds_the_boxs_folded_question_leaves_for_the_calls_item_and_does_not_return_with_it(tmp_path):
    ctx, engine = engine_of(tmp_path)
    scan(ctx, engine, T0, None, paged(1, BOX_PAGE))                # paged before the reader has read the call
    chat = get_item(ctx.db, CHAT)
    assert state_of(ctx, CHAT) == ("open", "rest", None) and chat["source"] == "conductor"
    assert chat["ask"] == "Which store?" or chat["ask"] is not None
    since = head(ctx)
    scan(ctx, engine, T0 + 5, pending(), paged(1, BOX_PAGE))       # the call's own item: the one row of the box
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "superseded")
    for number, dt in ((2, 60), (3, 120)):
        scan(ctx, engine, T0 + dt, pending(), paged(number, BOX_PAGE))
        assert state_of(ctx, CHAT)[2] == "superseded", dt
    # Answered at the terminal. The scanner goes on paging the box for a pass, then finds no question there: the
    # chat's question was the box's, and nothing brings it back.
    scan(ctx, engine, T0 + 125, NONE, paged(3, BOX_PAGE))
    assert state_of(ctx)[2] == "answered_in_pane"
    for number, dt in ((3, 130), (3, 150), (4, 180), (5, 240), (5, 600)):
        scan(ctx, engine, T0 + dt, NONE, paged(number, *([BOX_PAGE] if number == 3 else [])))
        assert state_of(ctx, CHAT)[0] == "resolved_elsewhere", dt
    assert chat_events(ctx, since) == []
    assert CHAT not in json.loads(meta_get(ctx.db, UNDER_QUESTION) or "[]")
    # The session's next question, paged as prose, is a new asking: the chat is back with it, as any chat is.
    scan(ctx, engine, T0 + 660, NONE, paged(6, NEXT_PAGE))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    assert get_item(ctx.db, CHAT)["ask"] == "Shall I migrate it now?"


def test_a_folded_question_leaves_for_a_card_of_its_session_too(tmp_path):
    ctx, engine = engine_of(tmp_path)
    scan(ctx, engine, T0, None, paged(1, BOX_PAGE))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    card(ctx)
    scan(ctx, engine, T0 + 5, None, paged(1, BOX_PAGE))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "superseded")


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
