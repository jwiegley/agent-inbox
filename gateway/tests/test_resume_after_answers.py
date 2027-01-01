"""CC-247 (John's J271 of 2026-12-23: "If I ever answer a question in a session, and after answering the question, the
goal was paused before and still is paused after in that turn, then automatically send the goal resume statement"):
which answers `/goal-resume` follows, and which it does not (`executors.goalresume`, "Which answers"). The session is
`tests.test_suggested_answer`'s, its file a real one and agent-deck scripted, with pi-ask-user's box in its pane as
`tests.test_native_answer` moves one; for the question bridge it is `tests.test_bridge_tap`'s, and for each dialog of
another kind that kind's own."""
import asyncio
import contextlib
import dataclasses
import json
import logging

import pytest

from agent_inbox import settings
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, direct, goalresume, native, nativeselect, pibox, questionlock
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.lifecycle import close
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.declarations import Spool
from agent_inbox.readers.goalstate import Goal
from agent_inbox.readers.pinative import PiNative, judge
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.readers.wardenheld import HOLD_CALL
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, meta_set, open_items, put_item, txn
from agent_inbox.suggested import RESUME
from tests import test_bridge_approve as approve
from tests import test_bridge_tap as tap
from tests import test_declared_accept as declared_poll
from tests import test_form_submit as forms
from tests import test_goal_answer as goal_draft
from tests import test_goal_ask_answer as goal_ask
from tests import test_native_answer as boxed
from tests import test_own_goal_resume as own
from tests import test_select_answer as select
from tests import test_warden_answer as held
from tests import test_warden_dialog_answer as warden_dialog
from tests import test_warden_reading as hold
from tests.fakes import FakeSources
from tests.goalpanes import DRAFT, ONE_KEYS, TASKS_KEYS, quest, tasks
from tests.helpers import enrol, events, make_ctx, run, session_item
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)
from tests.selectpanes import QUEST
from tests.test_goal_state import GOAL, result
from tests.test_native_answer import OPTIONS, QUESTION, Catalog, answer, receipt
from tests.test_piasks import PI, SID
from tests.test_pinative import ask as ask_user
from tests.test_pinative import assistant, header, user
from tests.test_suggested import VENDOR_HASH, VENDOR_REPLY, said_pi
from tests.test_suggested_answer import (HELD_HERE, LATER, VENDOR, VERIFIED, Session, big, kept, made,  # noqa: F401
                                         no_waits, paused, restarted, resumed, tick)

CHAT = f"chat:{SID}"
CALL = assistant(ask_user("call_1", question=QUESTION, options=OPTIONS))
ASKED = [header(), paused(), user("Go on."), CALL]


@pytest.fixture(autouse=True)
def no_program(monkeypatch):
    """The question lock of a host that takes the bridge's questions is a program of the host's own: none is run."""
    @contextlib.asynccontextmanager
    async def permit(_ctx, _session):
        yield True
    monkeypatch.setattr(questionlock, "permit", permit)


class Boxed(Session):
    """The scripted session, stopped in the box of the call that its record ends with: Enter on an option writes the
    call's result to the one record, and what the turn does then is the test's to write (`goes_on`)."""

    def __init__(self, root, entries, *, options=OPTIONS, **more):
        super().__init__(root, entries, **more)
        self.box = boxed.Pane(root, options=options)
        self.box.entries = self.entries
        self.save()

    async def local(self, argv, **more):
        return await (self.box.local if self.box.open else super().local)(argv, **more)

    def goes_on(self, *entries):
        self.entries += entries
        self.save()

    def asks(self, call_id):
        self.goes_on(assistant(ask_user(call_id, question=QUESTION, options=OPTIONS)))
        self.box.call_id, self.box.open, self.box.selected = call_id, True, 0


def asked(tmp_path, entries=ASKED, *, auto=False, **more):
    """`(ctx, deck, item)`: the item that the engine made at LATER of the session's call, the direct route's path paused
    as with no approved copy; with `auto`, Auto-approve on before the first tick."""
    ctx = make_ctx(tmp_path / "state")
    ctx.clock.t = LATER
    if auto:
        settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", LATER)
    deck = Boxed(tmp_path / "pi", entries, **more)
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=LATER, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    tick(ctx)
    ctx.device = enrol(ctx)
    return ctx, deck, get_item(ctx.db, native_id(SID, "call_1"))


def at(ctx, entry, dt=0.0):
    """`entry` as written `dt` seconds from now."""
    return {**entry, "timestamp": ts(ctx.clock.t + dt)}


def waits(ctx):
    return [(one["item"], one["after"], one["tries"]) for one in kept(ctx)]


# A call of the session's own, answered in its box.

@pytest.mark.parametrize("state", ["PAUSED", "BLOCKED"])
def test_an_answer_is_followed_by_one_goal_resume_ten_seconds_after_its_turns_last_answer(tmp_path, state):
    ctx, deck, item = asked(tmp_path, [header(), paused(state), user("Go on."), CALL])
    answer(ctx, item, "2")
    done = get_item(ctx.db, item["id"])
    assert receipt(ctx)["state"] == "recorded" and done["state"] == "answered" and waits(ctx) == [(item["id"], "", 0)]
    tick(ctx, 60)
    assert deck.sent == []  # the turn goes on after the call's result
    deck.goes_on(at(ctx, said_pi("Postgres it is.")))
    tick(ctx, 5)
    assert deck.sent == []
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []
    tick(ctx, 60)
    assert deck.sent == [RESUME] and get_item(ctx.db, item["id"])["reason"] == done["reason"]  # success says nothing


def test_a_mails_turn_after_the_answers_own_holds_goal_resume_back_till_it_ends(tmp_path):
    """CC-274: between a notice and the agent's first words the session is not at rest."""
    from tests.test_standing import by_itself
    ctx, deck, _ = asked(tmp_path, [header(), paused(), user("Go on."), CALL])
    answer(ctx, get_item(ctx.db, native_id(SID, "call_1")), "2")
    deck.goes_on(at(ctx, said_pi("Postgres it is.")), at(ctx, by_itself(), 1))
    tick(ctx, 60)
    assert deck.sent == [] and len(kept(ctx)) == 1
    deck.goes_on(at(ctx, said_pi("The mail is read.")))
    tick(ctx, 10)
    assert deck.sent == [RESUME]


def test_auto_approves_answer_is_followed_as_his_is(tmp_path):
    yes = [{"title": "Approve"}, {"title": "Decline"}]
    ctx, deck, item = asked(tmp_path, [*ASKED[:-1], assistant(ask_user("call_1", question=QUESTION, options=yes))],
                            auto=True, options=yes)
    assert item["state"] == "answered" and item["answer"]["by"] == "policy" and waits(ctx) == [(item["id"], "", 0)]
    deck.goes_on(said_pi("Approved."))
    tick(ctx, 1)
    assert deck.sent == [RESUME]


@pytest.mark.parametrize("goal", [[], [resumed(1)], [result(status="complete")]])
@pytest.mark.parametrize("turn", [[], [result()]])
def test_a_goal_that_was_not_stopped_as_the_answer_went_is_left_though_it_is_stopped_in_that_turn(tmp_path, goal, turn):
    ctx, deck, item = asked(tmp_path, [header(), *goal, user("Go on."), CALL])
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and kept(ctx) == []
    deck.goes_on(*turn, said_pi("Blocked."))
    tick(ctx, 60)
    assert deck.sent == [] and kept(ctx) == []


def test_a_goal_stopped_before_the_executor_looks_for_the_result_was_none_as_the_answer_went(tmp_path):
    ctx, deck, item = asked(tmp_path, [header(), resumed(1), user("Go on."), CALL])
    writes = deck.box.result
    deck.box.result = lambda title: (deck.entries.append(writes(title)), result())[1]  # blocked at once after it
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and kept(ctx) == []


@pytest.mark.parametrize("turn", [
    [resumed(9), said_pi("Going on.")],  # by the agent itself, or at the terminal
    [resumed(9, ts(LATER + 5)), paused(), said_pi("Blocked again.")],
    [result(status="complete"), said_pi("The goal is complete.")]])
def test_a_goal_that_went_on_or_was_completed_in_that_turn_takes_no_goal_resume(tmp_path, turn):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(*turn)
    tick(ctx, 60)
    assert deck.sent == [] and kept(ctx) == []


def test_a_second_question_holds_goal_resume_back_and_its_answer_takes_the_first_ones_place(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.asks("call_2")
    tick(ctx, 60)
    second = get_item(ctx.db, native_id(SID, "call_2"))
    assert deck.sent == [] and waits(ctx) == [(item["id"], "", 0)] and second["state"] == "open"
    answer(ctx, second, "2")
    assert waits(ctx) == [(second["id"], "", 0)]
    deck.goes_on(said_pi("Both, then."))
    tick(ctx, 1)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_an_answer_in_the_turn_of_a_reply_takes_the_replys_place_and_no_other_sessions(tmp_path):
    ctx, deck, item = asked(tmp_path)
    other = dataclasses.replace(PI, id="2b3c4d5e-1794000700")
    for session in (PI, other):
        goalresume.keep(ctx, "page:reply", session, "Go on.", Goal("paused", None), None, ctx.clock.t, known=True)
    answer(ctx, item, "1")
    assert waits(ctx) == [("page:reply", "Go on.", 0), (item["id"], "", 0)]
    assert ["wrote" in one for one in kept(ctx)] == [False, True]


@pytest.mark.parametrize("turn", [
    lambda ctx: [at(ctx, said_pi("Half", stop="aborted"), 1)],  # he broke it off
    lambda ctx: [held.typed("Stop there."), said_pi("Stopped.")],  # he wrote something else at the terminal
    lambda ctx: [DRAFT, held.typed("Draft a goal."), said_pi("What shall it do?")]])  # and so did his `/goal-tweak`
def test_what_he_does_at_the_terminal_in_that_turn_is_his_taking_over_in_silence(tmp_path, turn):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    said = get_item(ctx.db, item["id"])["reason"]
    deck.goes_on(*turn(ctx))
    tick(ctx, 60)
    assert deck.sent == [] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"] == said


PICTURE = [assistant({"type": "toolCall", "id": "call_shot", "name": "read", "arguments": {"path": "page.png"}},
                     stop="toolUse"),
           {"type": "message", "id": "5e0e0001", "parentId": None, "timestamp": ts(LATER + 5),
            "message": {"role": "toolResult", "toolCallId": "call_shot", "toolName": "read", "isError": False,
                        "content": [{"type": "image", "data": "A" * 600_000, "mimeType": "image/png"}]}}]
SEVERAL = [hold.calls(*(hold.call(f"p{n}") for n in range(14))), *(hold.ran(f"p{n}", text="x" * 40_000) for n in range(14))]
LONG = [header(), resumed(90), user("Go on."), *big(7)[:-1], paused()]  # his words and the goal's event before the tail


def goes_on(deck, *entries):
    deck.entries += entries
    deck.save()


@pytest.mark.parametrize("large", [PICTURE, SEVERAL])  # one line longer than the tail, or one message's results
def test_old_words_and_an_old_event_that_a_longer_read_shows_in_that_turn_are_no_new_ones(tmp_path, large):
    """While they are the newest of the record, the reader reads further back (CC-157)."""
    ctx, deck, item = asked(tmp_path, [*LONG, CALL])
    answer(ctx, item, "1")
    (entry,) = kept(ctx)
    assert entry["wrote"] is None and entry["event"] is None
    deck.goes_on(*large)
    tick(ctx, 5)
    reading, _ = ctx.pinative.readings()[SID]
    assert reading.said_id is not None and reading.event is not None and len(kept(ctx)) == 1
    deck.goes_on(at(ctx, said_pi("SQLite it is."), 1))
    tick(ctx, 60)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_so_too_after_a_reply_and_after_his_own_lost_command(tmp_path):
    ctx, deck, item = made(tmp_path / "reply", [*LONG, said_pi(VENDOR_HASH)], turn=PICTURE)
    answer(ctx, item, "1")
    tick(ctx, 5)
    assert len(kept(ctx)) == 1
    goes_on(deck, at(ctx, said_pi("The hash is new."), 1))
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []
    ctx, deck, _ = made(tmp_path / "own", [*LONG, said_pi("The fixture is missing.")], taken=False)
    own.says(ctx)
    goes_on(deck, *PICTURE)
    tick(ctx, 5)
    assert len(kept(ctx)) == 1
    deck.taken = True
    goes_on(deck, at(ctx, said_pi("Looked at it."), 1))
    tick(ctx, 60)
    tick(ctx, 5)
    assert deck.sent == [RESUME] * 2 and kept(ctx) == []


def test_an_entry_that_was_turned_to_words_he_added_to_the_turn_waits_for_theirs(tmp_path):
    """CC-235 turns the session's entry, whatever it waits for, to a message that he sends into the running turn."""
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    goalresume._changed(ctx.db, *kept(ctx), after="And the page.", seen=None)
    deck.goes_on(user("And the page."), said_pi("Both are done."))
    tick(ctx, 60)
    assert deck.sent == [RESUME]


def test_his_message_through_the_inbox_in_that_turn_drops_it_too(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(at(ctx, said_pi("SQLite it is.")))
    tick(ctx, 1)
    own.says(ctx, "Leave it at that.")
    tick(ctx, 60)
    assert deck.sent == ["Leave it at that."] and kept(ctx) == []


def test_a_turn_longer_than_the_readers_tail_is_followed_too(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(*big(8))
    tick(ctx, 60)
    assert ctx.pinative.readings()[SID][0].said is None and deck.sent == [RESUME]


def test_a_goal_resume_that_is_never_taken_goes_three_times_and_is_said_once_on_the_question(tmp_path):
    ctx, deck, item = asked(tmp_path, taken=False)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    for _ in range(4):
        tick(ctx, 31)
    stored = get_item(ctx.db, item["id"])
    assert deck.sent == [RESUME] * 3 and kept(ctx) == [] and stored["reason"]["code"] == "not_done"
    assert stored["reason"]["text"].startswith("Not done: /goal-resume went three times and the goal did not go on")


def listed(ctx, status):
    """The session listed as `status` from now on, by the catalog and to the engine."""
    now = dataclasses.replace(PI, status=status)
    ctx.catalog, ctx.sources.sessions = Catalog(now), {SID: now}


def test_a_goal_held_for_background_jobs_takes_one_goal_resume_and_nothing_is_said(tmp_path):
    """CC-282: pi-goal-x took it, and writes no event until the jobs end; agent-deck lists the session `running`."""
    ctx, deck, item = asked(tmp_path, taken=False)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    listed(ctx, "running")
    for _ in range(8):
        tick(ctx, 31)
    tick(ctx, 7 * 3600)
    assert deck.sent == [RESUME] and len(kept(ctx)) == 1
    assert (get_item(ctx.db, item["id"])["reason"] or {}).get("code") != "not_done"
    deck.goes_on(at(ctx, resumed(9)))
    tick(ctx, 31)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_jobs_that_end_with_the_goal_still_stopped_leave_it_to_the_other_tries(tmp_path):
    ctx, deck, item = asked(tmp_path, taken=False)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    listed(ctx, "running")
    for _ in range(3):
        tick(ctx, 31)
    assert deck.sent == [RESUME]
    listed(ctx, "waiting")
    for _ in range(4):
        tick(ctx, 31)
    assert deck.sent == [RESUME] * 3 and get_item(ctx.db, item["id"])["reason"]["code"] == "not_done"


def test_an_entry_of_the_gateway_before_this_one_is_given_up_on_its_item(tmp_path):
    ctx, deck, item = asked(tmp_path, taken=False)
    answer(ctx, item, "1")
    meta_set(ctx.db, goalresume.GOAL_RESUMES, json.dumps([
        {key: value for key, value in one.items() if key not in ("message", "wrote", "kept")} for one in kept(ctx)]))
    deck.goes_on(said_pi("SQLite it is."))
    for _ in range(4):
        tick(ctx, 31)
    assert kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"]["code"] == "not_done"


RULE = "\u2500" * 100
FOOT = ["/Users/dev/scratch/proj (master)", "0.0%/200k (auto)"]


@pytest.mark.parametrize("lines, his", [
    ([RULE, "", RULE], False),  # a real Pi's editor, empty; and with a line of his, a long one, and one while it works
    ([RULE, " and when that is do", RULE], True),
    (["\u2500\u2500 \u2191 5 more " + RULE[:88], " decides how long a tick waits.", RULE], True),
    (["\u2500\u2500 \u2807 Working " + RULE[:87], " a draft of his", RULE], True),
    (["\u2500\u2500 \u2807 Working " + RULE[:87], "", RULE], False),
    ([RULE, "", " warden: allow this bash call?", "", " \u2192 Yes", "   No", "", RULE], True),  # nor over a dialog there
    (["a rule of its own", RULE, "text", RULE, "", RULE], False), (["no editor at all"], False),
    ([RULE, " a pane that is cut off"], False)])
def test_a_line_that_he_has_half_written_is_read_of_pis_editor(lines, his):
    assert pibox.drafted([" Noted.", *lines, *FOOT]) is his


def test_a_line_that_he_has_half_written_at_the_terminal_is_not_sent_with_the_command(tmp_path):
    """The box gone, the editor shows it again: `/goal-resume` was typed behind it, and the agent given both."""
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    rest, deck.screen = deck.screen, [RULE, " and when that is do", RULE, *FOOT]
    for _ in range(4):
        tick(ctx, 31)
    assert deck.sent == [] and [one["tries"] for one in kept(ctx)] == [0]
    deck.screen = rest
    tick(ctx, 31)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_what_he_drops_while_the_pane_is_looked_at_is_not_typed(tmp_path, monkeypatch):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    monkeypatch.setattr(pibox, "drafted", lambda _screen: goalresume.drop(ctx.db, SID))
    tick(ctx, 60)
    assert deck.sent == [] and kept(ctx) == []


def test_a_look_that_fails_holds_the_command_back_no_more_than_before(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("SQLite it is."))
    looks = ctx.run_text

    async def fails(argv, **more):
        return TextResult(1, "", False) if argv[2:3] == ["display-message"] else await looks(argv, **more)
    ctx.run_text = fails
    tick(ctx, 60)
    assert deck.sent == [RESUME]


def test_an_answer_that_the_record_does_not_show_is_followed_by_nothing(tmp_path):
    ctx, deck, item = asked(tmp_path)
    deck.box.result = lambda title: {"type": "custom", "id": "c0000001", "parentId": None, "customType": "ext"}
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain" and kept(ctx) == []


def test_a_question_answered_at_the_terminal_is_followed_by_nothing(tmp_path):
    ctx, deck, item = asked(tmp_path)
    deck.goes_on(boxed.chosen("call_1", "SQLite"), said_pi("SQLite it is."))
    tick(ctx, 60)
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered_in_pane" and deck.sent == [] and kept(ctx) == []


def test_a_turn_that_he_broke_off_is_so_after_a_night_with_the_host_away_too(tmp_path):
    """The six hours begin again while nothing is known of the session, and the time of his answer stays: once it moved
    past his Escape, the question was said `Not done` another six hours after."""
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    said, hosts = get_item(ctx.db, item["id"])["reason"], ctx.catalog.hosts()
    ctx.catalog.hosts = lambda: {name: dataclasses.replace(one, reachable=False) for name, one in hosts.items()}
    deck.goes_on(at(ctx, said_pi("Half", stop="aborted"), 5))
    tick(ctx, 60)
    tick(ctx, goalresume.LAST_S)
    assert len(kept(ctx)) == 1
    ctx.catalog.hosts = lambda: hosts
    tick(ctx, 60)
    assert kept(ctx) == []
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [] and get_item(ctx.db, item["id"])["reason"] == said


def test_a_restart_in_that_turn_loses_no_resume(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    restarted(ctx, tmp_path / "pi")
    assert len(kept(ctx)) == 1
    deck.goes_on(said_pi("SQLite it is."))
    tick(ctx, 60)
    assert deck.sent == [RESUME]


# A draft or a tweak of the goal: `/goal-resume` would throw its revision away.

TWEAK = {**DRAFT, "data": {**DRAFT["data"], "mode": "tweak", "targetGoalId": GOAL}}
CLEARED = {**TWEAK, "data": {**TWEAK["data"], "clearedAt": "2026-11-30T02:09:30.000Z"}}


@pytest.mark.parametrize("before, follows", [
    ([DRAFT, paused()], False), ([paused(), TWEAK], False), ([TWEAK, paused(), CLEARED], True),
    ([TWEAK, *big(8), paused()], False),  # begun before the reader's tail, which its first look finds
    ([TWEAK, CLEARED, *big(8), paused()], True)])
def test_an_answer_while_a_draft_of_the_goal_is_open_is_followed_by_nothing(tmp_path, before, follows):
    ctx, deck, item = asked(tmp_path, [header(), *before, user("Go on."), CALL])
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and len(kept(ctx)) == follows


@pytest.mark.parametrize("before, since, follows", [([TWEAK], CLEARED, True), ([], TWEAK, False)])
def test_what_the_record_says_of_a_draft_now_counts_before_what_the_reader_last_saw(tmp_path, before, since, follows):
    ctx, deck, item = asked(tmp_path, [header(), *before, paused(), user("Go on."), CALL])
    deck.goes_on(since)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and len(kept(ctx)) == follows


def test_neither_a_reply_nor_an_answer_to_a_hold_is_followed_while_a_draft_is_open(tmp_path):
    ctx, deck, item = made(tmp_path / "reply", [VENDOR[0], TWEAK, *VENDOR[1:]])
    answer(ctx, item, "1")
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY]
    ctx, deck, _ = made(tmp_path / "hold", [HELD_HERE[0], TWEAK, *HELD_HERE[1:]])
    answer(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c1")), "1")
    tick(ctx, 60)
    assert receipt(ctx)["state"] == "recorded" and len(deck.sent) == 1


def test_what_the_reader_last_saw_of_a_draft_stands_until_another_file_is_the_sessions_record(tmp_path):
    ctx, deck, item = asked(tmp_path, [header(), TWEAK, paused(), user("Go on."), CALL])
    deck.entries[3:3] = big(8)  # a turn longer than the tail, so that no later read sees the tweak's beginning
    deck.save()
    tick(ctx, 1)
    assert ctx.pinative.drafting(SID) is True
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and kept(ctx) == []
    boxed.write_file(tmp_path / "pi", SID, "2026-12-01T02-00-00-000Z_1d9c8b7a-6f5e-4d3c-8b2a-1f0e9d8c7b6a.jsonl",
                     ASKED, mtime=4e9)
    tick(ctx, 1)
    assert ctx.pinative.drafting(SID) is None


def test_nothing_is_kept_of_a_draft_of_a_session_that_is_listed_no_more(tmp_path):
    ctx, _, _ = asked(tmp_path, [header(), TWEAK, paused(), user("Go on."), CALL])
    assert ctx.pinative.drafting(SID) is True
    ctx.catalog.listed.clear()
    run(ctx.pinative.refresh_local())
    assert ctx.pinative.drafting(SID) is None


# Each kind of call, by its own executor.

KINDS = {
    "pi-warden's dialog, Yes": (warden_dialog.made, "1", True),
    "pi-warden's dialog, No": (warden_dialog.made, "2", True),
    "a script's dialog": (lambda root: select.made(root, QUEST), "1", True),
    "a script's goal draft": (select.made, "2", False),
    "a goal draft": (goal_draft.made, "2", False),
    "a questionnaire": (lambda root: goal_ask.made(root, quest("q1"), ONE_KEYS, "one-open"), "2", False),
    "a questionnaire whose draft was not read": (
        lambda root: goal_ask.made(root, quest("q1"), ONE_KEYS, "one-open", draft=False), "2", False),
    "a task list, confirmed": (lambda root: goal_ask.made(root, tasks(), TASKS_KEYS, "tasks-open", draft=False), "1", True),
    "a task list, kept": (lambda root: goal_ask.made(root, tasks(), TASKS_KEYS, "tasks-open", draft=False), "2", True)}


@pytest.mark.parametrize("kind", KINDS)
def test_the_answer_to_each_kind_of_call_is_followed_but_to_pi_goal_xs_own_draft_and_questionnaire(tmp_path, monkeypatch,
                                                                                                   kind):
    monkeypatch.setattr(nativeselect, "STANDS_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 12)
    make, key, follows = KINDS[kind]
    ctx, _, item = make(tmp_path)
    ctx.pinative._goals[SID] = Goal("paused", None, GOAL)  # its last word lies before the tail
    answer(ctx, item, key)
    assert get_item(ctx.db, item["id"])["state"] == "answered"
    assert waits(ctx) == ([(item["id"], "", 0)] if follows else [])


def test_a_form_answered_whole_is_followed_once_with_his_own_words_in_it(tmp_path):
    ctx, pane = forms.made_pi(tmp_path)
    ctx.pinative.goals = lambda: {forms.PI_SID: Goal("blocked", None, GOAL)}
    forms.submit(ctx, forms.PI_ID, [{"choice": "2"}, {"text": forms.TEXT}])
    assert forms.said(ctx) == forms.RECORDED and waits(ctx) == [(forms.PI_ID, "", 0)]


# Through pi-ask-user's question bridge.

class Bridge(tap.Pane):
    """The bridge's session with a goal's entry before its turn, which takes agent-deck's `/goal-resume` too."""

    def __init__(self, owner="ask_user", spec=None, before=(paused(),)):
        super().__init__(owner, spec)
        self.sent = []
        if len(self.spec["questions"]) > 1 and owner == "ask_user":  # a call of several questions names them so
            self.entries[-2]["message"]["content"][1]["arguments"] = {"questions": [
                {key: one[key] for key in ("question", "options", "allowFreeform", "allowMultiple")}
                for one in self.spec["questions"]]}
        for one in reversed(before):  # each after the enrollment, its parent
            head = self.entries[1]
            follower = next(entry for entry in self.entries if entry.get("parentId") == head["id"])
            self.entries.insert(2, {**one, "id": f"g{len(self.entries):07x}", "parentId": head["id"]})
            follower["parentId"] = self.entries[2]["id"]

    async def run(self, argv, *, stdin=None, **more):
        if "send" not in argv:
            return await super().run(argv, stdin=stdin, **more)
        self.sent.append(stdin)
        self.add(resumed(len(self.sent)))
        return RunResult(0, {"success": True, "tagged": False, "submitted": False, "delivery": "unverified"}, 1, "", False)


class BridgeReader(tap.Reader):
    def __init__(self, pane, ctx):
        super().__init__(pane)
        self.ctx = ctx

    def readings(self):
        return {SID: (self.pane.reading(), self.ctx.clock.now())}

    async def record_now(self, session, seen=None, destination=None, *, require_held=False):
        return judge(self.pane.lines(), whole=True), self.pane.lines()


def bridged(tmp_path, owner="ask_user", spec=None, *, auto=False, **more):
    ctx, _ = tap.bridged(tmp_path, owner, spec)
    pane = Bridge(owner, spec, **more)
    ctx.pinative, ctx.run = BridgeReader(pane, ctx), pane.run
    ctx.run_text = pane.terminal
    ctx.catalog.hosts = lambda: {"hera": HostState(True, 0.0, ctx.clock.now())}  # listed as the clock goes
    if auto:
        settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
        settings.set_auto_approve_protected(ctx.db, True, "7c1e2b9a40d3", ctx.clock.now())
    turn(ctx)
    ctx.device = enrol(ctx)
    return ctx, pane, get_item(ctx.db, tap.item_id(pane))


def turn(ctx, dt=0.0):
    ctx.clock.t = ctx.sources.now = ctx.clock.t + dt

    async def go():
        await ctx.engine.tick()
        await asyncio.gather(*list(ctx.ha_tasks.values()))
        await asyncio.gather(*list(goalresume._TASKS.values()))
    run(go())


TWO = tap.spec_of("ask_user", tap.question(allowFreeform=True, allowSkip=True), tap.question("Pick another"))


@pytest.mark.parametrize("given", [{"choices": ["1"]}, {"text": "Neither"}, {"skip": True}])
def test_an_answer_through_the_bridge_his_words_or_a_skip_is_followed(tmp_path, given):
    ctx, pane, item = bridged(tmp_path, spec=TWO)
    tap.whole(ctx, item, [given, {"choices": ["1"]}])
    assert get_item(ctx.db, item["id"])["state"] == "answered" and waits(ctx) == [(item["id"], "", 0)]
    turn(ctx, 60)
    assert pane.sent == []
    pane.add(at(ctx, said_pi("Noted."), -20))
    turn(ctx, 1)
    assert pane.sent == [RESUME] and kept(ctx) == []


# Words that a box tells him to type in the chat (CC-274, John's J281).

class Told(Bridge):
    """The bridge's session, which takes his words as the user's message; `lost` loses them."""
    lost = False

    async def run(self, argv, *, stdin=None, **more):
        if "send" not in argv or stdin == RESUME:
            return await super().run(argv, stdin=stdin, **more)
        self.sent.append(stdin)
        if not self.lost:
            self.add(at(self.ctx, user(stdin)))
        return RunResult(0, {"success": True, "tagged": False, "submitted": False, "delivery": "unverified"}, 1, "", False)


def told(tmp_path, monkeypatch, **more):
    """`(ctx, pane, item)`: the box's words tapped, and its call answered."""
    monkeypatch.setitem(globals(), "Bridge", Told)
    ctx, pane, item = bridged(tmp_path, spec=tap.spec_of("ask_user", tap.telling()), **more)
    pane.ctx = ctx
    tap.tap(ctx, item, "3")
    assert get_item(ctx.db, item["id"])["state"] == "answered" and pane.sent == []
    return ctx, pane, item


def ends(ctx, pane, text="Waiting for it.", dt=0.0):
    pane.add(at(ctx, said_pi(text), dt))


def test_words_from_a_box_go_once_at_the_turns_end_and_then_the_goals_resume(tmp_path, monkeypatch):
    ctx, pane, item = told(tmp_path, monkeypatch)
    turn(ctx, 60)
    assert pane.sent == []  # the turn goes on after the call's result
    ends(ctx, pane)
    turn(ctx, 1)
    assert pane.sent == []  # a goal's checkpoint may follow at once
    turn(ctx, 5)
    assert pane.sent == [tap.WORDS]
    turn(ctx, 5)
    turn(ctx, 60)
    assert pane.sent == [tap.WORDS]  # the turn of his words runs
    ends(ctx, pane, "It is pushed.")
    turn(ctx, 15)
    assert pane.sent == [tap.WORDS, RESUME] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered"


def test_they_wait_for_the_end_of_a_turn_that_began_by_itself(tmp_path, monkeypatch):
    from tests.test_standing import by_itself
    ctx, pane, _ = told(tmp_path, monkeypatch)
    ends(ctx, pane)
    pane.add(at(ctx, by_itself(), 0.3))
    turn(ctx, 30)
    assert pane.sent == []
    ends(ctx, pane, "The mail is read.")
    turn(ctx, 5)
    assert pane.sent == [tap.WORDS]


def test_they_go_where_no_goal_was_stopped_and_nothing_follows_them(tmp_path, monkeypatch):
    ctx, pane, _ = told(tmp_path, monkeypatch, before=())
    ends(ctx, pane)
    turn(ctx, 5)
    turn(ctx, 5)
    ends(ctx, pane, "It is pushed.")
    turn(ctx, 60)
    assert pane.sent == [tap.WORDS] and kept(ctx) == []


def test_what_he_writes_himself_takes_their_place_in_silence(tmp_path, monkeypatch):
    ctx, pane, item = told(tmp_path, monkeypatch)
    pane.add(at(ctx, user("Not that one.")))
    ends(ctx, pane)
    turn(ctx, 5)
    assert pane.sent == [] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"]["code"] == "answered"


@pytest.mark.parametrize("lost", [True, False])
def test_words_that_do_not_arrive_are_never_typed_twice_and_the_question_says_so(tmp_path, monkeypatch, lost):
    ctx, pane, item = told(tmp_path, monkeypatch)
    pane.lost = lost
    if lost:  # typed, and never in the record
        ends(ctx, pane)
        turn(ctx, 5)
        assert pane.sent == [tap.WORDS]
    turn(ctx, 610)  # else the turn never ended
    turn(ctx, 610)
    assert pane.sent == ([tap.WORDS] if lost else []) and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["text"].startswith(
        "Not done: the words were not sent; look at the session")


@pytest.mark.parametrize("terminal", [False, True])
def test_a_later_box_that_he_answers_takes_them_back(tmp_path, monkeypatch, terminal):
    """`Continue, or cancel the push?`, answered `Cancel`: no approval goes after that."""
    ctx, pane, item = told(tmp_path, monkeypatch)
    if terminal:
        pane.add(at(ctx, assistant(ask_user("call_2"))))
        pane.add(at(ctx, hold.entry({"role": "toolResult", "toolCallId": "call_2", "toolName": "ask_user",
                                "isError": False, "content": [{"type": "text", "text": "User answered: Cancel"}],
                                "details": {"cancelled": False}})))
    else:
        was = {"state": "paused", "since": 1.0, "event": None, "wrote": None, "at": ctx.clock.now()}
        goalresume.answered(ctx, {**item, "id": "page:another", "direct": None}, PI, was, {"choice": "1"})
    ends(ctx, pane, "The push is cancelled.")
    turn(ctx, 5)
    turn(ctx, 5)
    assert tap.WORDS not in pane.sent and not any(one.get("words") for one in kept(ctx))


def test_the_late_proof_of_their_own_box_takes_nothing_from_them(tmp_path, monkeypatch):
    ctx, pane, item = told(tmp_path, monkeypatch)
    goalresume.answered(ctx, item, PI, None, {"choice": "1"})
    ends(ctx, pane)
    turn(ctx, 5)
    assert pane.sent == [tap.WORDS]


def test_a_flag_drops_them_and_a_restart_does_not(tmp_path, monkeypatch):
    from agent_inbox import flags
    ctx, pane, _ = told(tmp_path / "flag", monkeypatch)
    flags.flag(ctx, SID, at=ctx.clock.now(), by=None, host="hera", now=ctx.clock.now())
    ends(ctx, pane)
    turn(ctx, 5)
    assert pane.sent == [] and kept(ctx) == []
    ctx, pane, _ = told(tmp_path / "restart", monkeypatch)
    goalresume._TASKS.clear()
    ctx.engine = type(ctx.engine)(ctx, ctx.sources)
    ends(ctx, pane)
    turn(ctx, 5)
    assert pane.sent == [tap.WORDS]


def test_the_same_words_asked_for_again_as_prose_make_no_second_row(tmp_path, monkeypatch):
    ctx, pane, item = told(tmp_path, monkeypatch)
    ends(ctx, pane, "Please send this as a chat message:\n\n" + tap.WORDS)
    turn(ctx, 1)
    rows = [row["id"] for row in ctx.db.execute("SELECT id FROM items WHERE stream IS NOT NULL")]
    assert rows == [] and pane.sent == []
    turn(ctx, 5)
    assert pane.sent == [tap.WORDS]


@pytest.mark.parametrize("owner, auto", [("ask_user", False), ("warden", False), ("warden", True)])
def test_a_tap_and_auto_approves_answer_through_the_bridge_are_followed(tmp_path, owner, auto):
    ctx, pane, item = bridged(tmp_path, owner, auto=auto)
    if not auto:
        tap.tap(ctx, item, "2")
    assert get_item(ctx.db, item["id"])["answer"]["by"] == ("policy" if auto else "app")
    assert waits(ctx) == [(item["id"], "", 0)]


@pytest.mark.parametrize("owner, spec, follows", [
    ("propose_goal_draft", tap.GOAL_DRAFT, False), ("set_goal_tasks", tap.TASK_LIST, True)])
def test_pi_goal_xs_draft_through_the_bridge_is_followed_by_nothing_and_its_task_list_is(tmp_path, owner, spec, follows):
    ctx, pane, item = bridged(tmp_path, owner, spec, before=(TWEAK, paused(), CLEARED))
    tap.tap(ctx, item, "2")
    assert get_item(ctx.db, item["id"])["state"] == "answered" and len(kept(ctx)) == follows


@pytest.mark.parametrize("then, follows", [
    ([], True), ([resumed(7), paused()], False),  # the goal went on since and was stopped anew
    ([lambda ctx: at(ctx, said_pi("Half", stop="aborted"), -30)], False)])  # he broke the turn off before the proof
def test_an_answer_that_the_record_shows_only_later_is_followed_by_the_goal_as_it_was_when_it_went(tmp_path, monkeypatch,
                                                                                                  then, follows):
    ctx, pane, item = bridged(tmp_path)
    show = approve.held_back(ctx, pane)
    tap.tap(ctx, item, "1")
    assert get_item(ctx.db, item["id"])["state"] == "uncertain" and kept(ctx) == []
    show()
    ctx.clock.t += 60
    for one in then or [lambda ctx: at(ctx, said_pi("Noted."), -20)]:
        pane.add(one(ctx) if callable(one) else one)
    run(direct.reconcile(ctx))
    assert get_item(ctx.db, item["id"])["state"] == "answered"
    turn(ctx, 1)
    assert pane.sent == [RESUME][:follows]


def test_a_proof_that_comes_after_a_night_is_followed_and_not_said_to_be_over(tmp_path):
    ctx, pane, item = bridged(tmp_path)
    show = approve.held_back(ctx, pane)
    tap.tap(ctx, item, "1")
    show()
    ctx.run = pane.run  # what comes from now on is held back no more
    ctx.clock.t += goalresume.LAST_S + 3600
    pane.add(at(ctx, said_pi("Noted."), -20))
    run(direct.reconcile(ctx))
    said = get_item(ctx.db, item["id"])["reason"]
    turn(ctx, 1)
    assert pane.sent == [RESUME] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"] == said


def test_a_late_proof_of_an_answer_that_met_a_goal_at_work_is_followed_by_nothing(tmp_path):
    ctx, pane, item = bridged(tmp_path, before=(resumed(1),))
    show = approve.held_back(ctx, pane)
    tap.tap(ctx, item, "1")
    show()
    pane.add(result())  # blocked in that turn
    run(direct.reconcile(ctx))
    assert get_item(ctx.db, item["id"])["state"] == "answered" and kept(ctx) == []


# His own words in the session's chat.

def chat_that(tmp_path, reply, **more):
    """`(ctx, deck)`: a chat that stands in the Inbox with the agent's `reply` to him, its goal paused."""
    ctx, deck, _ = made(tmp_path, own.BLOCKED, turn=[said_pi(reply)], **more)
    own.says(ctx, "What is missing?")
    tick(ctx, 1)
    chat = get_item(ctx.db, CHAT)
    assert (chat["stream"], chat["ask"], chat["chat"]["turn"]) == ("rest", reply if reply.endswith("?") else None, "john")
    deck.turn, deck.sent[:] = [said_pi("Thank you.")], []
    return ctx, deck


def asks_him(ctx, dt, stream="rest"):
    """The session's chat asks him another thing, `dt` seconds from now, its row in `stream`."""
    put_item(ctx.db, {**get_item(ctx.db, CHAT), "ask": "Which port?", "since": ts(ctx.clock.t + dt), "stream": stream},
             ctx.clock.t, ctx.tag_key)


@pytest.mark.parametrize("park, verified", [(True, False), (False, False), (False, True)])
def test_his_words_in_a_chat_that_asks_him_are_an_answer(tmp_path, park, verified):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    assert kept(ctx) == []  # his first words were to a chat that had asked nothing
    if verified:  # whatever agent-deck says of the send, the record is what shows it
        deck.reply = dict(VERIFIED)
    own.says(ctx, "The scratch store.", park=park)
    assert waits(ctx) == [(CHAT, "The scratch store.", 0)]
    tick(ctx, 1)
    assert deck.sent == ["The scratch store.", RESUME] and kept(ctx) == []
    assert own.line(ctx) == ("replied", None)


def test_a_reply_that_asks_him_again_waits_for_his_answer_which_is_followed_then(tmp_path):
    """The goal went on over that question, and his answer to it was refused: the session was at work."""
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.turn = [said_pi("Thank you. And on which port shall it listen?")]
    own.says(ctx, "The scratch store.", park=True)
    for dt in (1, 60, goalresume.LAST_S):  # as long as it stands
        tick(ctx, dt)
    chat = get_item(ctx.db, CHAT)
    assert (chat["stream"], chat["ask"], chat["chat"]["turn"]) == ("rest", "And on which port shall it listen?", "john")
    assert deck.sent == ["The scratch store."] and waits(ctx) == [(CHAT, "The scratch store.", 0)]
    deck.turn = [said_pi("Port 8765 it is.")]
    own.says(ctx, "On 8765.", park=True)
    tick(ctx, 1)
    assert deck.sent == ["The scratch store.", "On 8765.", RESUME] and kept(ctx) == []


@pytest.mark.parametrize("ask", ["Shall I resume the goal now?", "Will you send /goal-resume?", "Resume, or wait for the hash?"])
def test_a_reply_that_asks_whether_to_resume_is_answered_by_the_resume(tmp_path, ask):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.turn = [said_pi("Thank you. " + ask)]
    own.says(ctx, "The scratch store.")
    tick(ctx, 1)
    assert get_item(ctx.db, CHAT)["ask"] == ask and deck.sent == ["The scratch store.", RESUME]


def test_a_reply_that_is_not_in_the_chat_yet_is_waited_for(tmp_path):
    """Another host's replies are looked for twice a minute, and the reader may have seen the turn's end before."""
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    own.says(ctx, "The scratch store.")
    run(ctx.pinative.refresh_local())
    ctx.clock.t += 60

    async def due():
        tasks = goalresume.due(ctx, ctx.pinative.readings(), {SID: PI}, ctx.clock.t)
        await asyncio.gather(*tasks)
        return len(tasks)
    assert run(due()) == 0 and len(kept(ctx)) == 1
    run(conductor.match_replies(ctx, ctx.clock.t))
    assert run(due()) == 1 and deck.sent == ["The scratch store.", RESUME]


@pytest.mark.parametrize("follows, since, stream, goes", [
    ("a call", 5, "rest", False), ("a call", 5, None, True),  # while it stands: he may put its row away
    ("a call", -5, "rest", True),  # one that stood before that answer is no question that came after it
    ("a reply", 5, "rest", True), ("a hold", 5, "rest", True), ("a label", 5, "rest", True)])  # J264: at once
def test_only_after_an_answer_to_a_call_or_words_in_the_chat_does_a_question_there_hold_goal_resume_back(
        tmp_path, follows, since, stream, goes):
    ctx, deck = chat_that(tmp_path, "The store is missing.")
    item = {"a call": "page:call", "a reply": "page:reply", "a hold": "page:hold", "a label": POLL}[follows]
    after = "" if follows == "a call" else "What is missing?"
    goalresume.keep(ctx, item, PI, after, Goal("paused", None), "ev000000", ctx.clock.t, known=follows != "a call")
    if follows == "a call":
        goalresume._changed(ctx.db, *kept(ctx), wrote=ctx.pinative.readings()[SID][0].said_id)
    asks_him(ctx, since, stream)
    tick(ctx, 10)
    assert get_item(ctx.db, CHAT)["ask"] == "Which port?" and deck.sent == [RESUME] * goes


@pytest.mark.parametrize("words", ["Which ones are free?", "Is that not the old one?  \n", "\u06a9\u062f\u0627\u0645\u061f"])
def test_a_question_that_he_asks_back_is_no_answer(tmp_path, words):
    ctx, deck = chat_that(tmp_path, "Which port shall it listen on?")
    deck.turn = [said_pi("8765 and 8766 are free; 8765 is the usual one.")]
    own.says(ctx, words)
    tick(ctx, 60)
    assert len(deck.sent) == 1 and kept(ctx) == []


def stands_apart(tmp_path, what):
    """`(ctx, deck, item)`: the session's question, asked in its own prose, stands in the Inbox as a row of its own, and
    the chat's row is out for it: a poll that it declared, a hold of pi-warden's, or a reply that its message asks for."""
    asks = {"a declared poll": [said_pi(declared_poll.BODY)], "a suggested reply": [said_pi(VENDOR_HASH)],
            "a hold": [hold.calls(hold.call("c1")), hold.held("c1"), hold.says()]}[what]
    ctx, deck, _ = made(tmp_path, [header(), paused(), user("Go on."), *asks], turn=[said_pi("Noted; I leave it there.")])
    if what == "a declared poll":
        ctx.sources._spool = Spool(tmp_path / "spool")
        declared_poll.declare(ctx.sources.spool().path, declared_poll.ARGV, now=ctx.clock.t - 6,
                              tmux_session=PI.tmux_session)
        declared_poll.said(ctx.sources, declared_poll.BODY, at=ctx.clock.t - 2, version=None, session=SID)
        tick(ctx, 1)
    (item,) = open_items(ctx.db)
    assert not item["id"].startswith("chat:")
    return ctx, deck, item


@pytest.mark.parametrize("what", ["a declared poll", "a hold", "a suggested reply"])
@pytest.mark.parametrize("words, follows", [
    ("Use the scratch copy for it.", True), ("Which copy do you mean?", False), ("/goal-pause", False)])
def test_his_words_in_the_chat_answer_the_question_that_stands_there_as_a_row_of_its_own(tmp_path, what, words, follows):
    ctx, deck, item = stands_apart(tmp_path, what)
    if words[0] == "/":
        deck.on_send = lambda text: None
    own.says(ctx, words)
    assert waits(ctx) == [(CHAT, words, 0)] * follows
    if what == "a declared poll":  # as agent-deck reads the session's last response from then on
        declared_poll.moved(ctx.sources, {"outcome": "completed", "request_id": "r2", "message_id": "m2",
                                          "body": "Noted; I leave it there."}, session=SID)
    for _ in range(3):
        tick(ctx, 30)
    assert deck.sent == [words, *[RESUME] * follows] and kept(ctx) == []


@pytest.mark.parametrize("session, how", [
    (SID, {"state": "answered"}), ("2b3c4d5e-1794000700", {"stream": "blocking"})])  # it is over, or another session's
def test_a_poll_that_does_not_stand_there_makes_no_answer_of_his_words(tmp_path, session, how):
    ctx, deck = chat_that(tmp_path, "The store is missing.")
    session_item(ctx, POLL, "poll", "declared", session, ts(ctx.clock.t), **how)
    own.says(ctx, "Leave it.")
    assert deck.sent == ["Leave it."] and kept(ctx) == []


@pytest.mark.parametrize("words", ["/goal-pause", "!ls", RESUME + " now"])
def test_a_command_in_a_chat_that_asks_him_is_no_answer(tmp_path, words):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.on_send = lambda text: deck.entries.append(held.typed(text))
    own.says(ctx, words) if words[0] == "/" else run(conductor.send(ctx, PI, words, chat_id=CHAT, op="message"))
    tick(ctx, 60)
    assert deck.sent == [words] and kept(ctx) == []


def test_a_send_of_another_executors_into_a_session_whose_chat_asks_is_kept_by_that_executor_or_not_at_all(tmp_path):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    run(conductor.send(ctx, PI, "Approve it.", chat_id=CHAT, op=WARDEN_OP, item_id="page:hold"))
    assert deck.sent == ["Approve it."] and kept(ctx) == []


def test_his_words_while_a_tweak_of_the_goal_is_open_are_followed_by_nothing(tmp_path):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.entries.append(TWEAK)
    deck.save()
    own.says(ctx, "The scratch store.")
    assert deck.sent == ["The scratch store."] and kept(ctx) == []


def test_words_to_a_chat_that_asked_nothing_are_followed_by_nothing_and_drop_what_waits(tmp_path):
    ctx, deck = chat_that(tmp_path, "The fixture store is missing.")
    goalresume.keep(ctx, "page:one", PI, "", Goal("paused", None), "ev000000", ctx.clock.t)
    own.says(ctx, "Leave it.")
    tick(ctx, 1)
    assert deck.sent == ["Leave it."] and kept(ctx) == []


@pytest.mark.parametrize("change", ["put down", "his words before wait for their answer"])
def test_words_to_a_chat_whose_question_stands_no_more_are_no_answer(tmp_path, change):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    if change == "put down":
        from agent_inbox.api.chats import close_done
        with txn(ctx.db):
            close_done(ctx, get_item(ctx.db, CHAT), ctx.clock.t)
    else:
        deck.turn = []
        own.says(ctx, "The scratch store.")
        assert get_item(ctx.db, CHAT)["chat"]["turn"] == "agent"
    own.says(ctx, "And no other.")
    assert kept(ctx) == []


def test_his_words_that_the_record_never_showed_are_followed_by_nothing(tmp_path):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.on_send = lambda text: None
    own.says(ctx, "The scratch store.")
    assert own.line(ctx)[0] == "held_uncertain" and kept(ctx) == []


def test_a_resume_after_his_words_that_is_never_taken_is_said_once_on_them(tmp_path):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?", taken=False)
    own.says(ctx, "The scratch store.", park=True)
    for _ in range(4):
        tick(ctx, 31)
    assert deck.sent == ["The scratch store.", *[RESUME] * 3] and kept(ctx) == [] and own.line(ctx) == own.LOST
    assert get_item(ctx.db, CHAT)["stream"] == "rest"
    given = stored_message(ctx.db, turn_key(app_event(ctx.device, ctx.message)))["delivery"]
    assert given["sent_at"] and given["replied_at"]  # it was sent, and answered


def test_an_error_at_the_end_of_his_words_turn_is_no_end_as_for_any_reply(tmp_path):
    ctx, deck = chat_that(tmp_path, "Which store shall the index use?")
    deck.turn = [said_pi("Overloaded.", stop="error")]
    own.says(ctx, "The scratch store.")
    tick(ctx, 60)
    assert deck.sent == ["The scratch store."] and len(kept(ctx)) == 1


# A poll that the session declared.

POLL = "ask:2b3b5c56de34"


def declared(ctx, **how):
    """A poll that the session declared, open in the stream; `how` else."""
    session_item(ctx, POLL, "poll", "declared", SID, ts(ctx.clock.t), **(how or {"stream": "blocking"}))


def over(ctx):
    now = ctx.clock.t
    put_item(ctx.db, close(get_item(ctx.db, POLL), "answered", "answered", now, ctx.cfg.tz, key="1", secs=1), now,
             ctx.tag_key)


def test_a_declared_polls_label_is_followed_as_a_reply_is(tmp_path):
    ctx, deck, _ = held.made(tmp_path, entries=[header(), paused(), user("Go on."), said_pi("Which one?")])
    deck.on_send = lambda text: deck.entries.append(held.typed(text))
    got = run(conductor.send(ctx, PI, "The scratch store", chat_id=CHAT, op="answer", item_id=POLL))
    assert got["state"] == "sent" and waits(ctx) == [(POLL, "The scratch store", 0)] and kept(ctx)[0]["seen"]
    deck.on_send = lambda text: None
    goalresume.drop(ctx.db, SID)
    run(conductor.send(ctx, PI, "The archive", chat_id=CHAT, op="answer", item_id=POLL))
    assert kept(ctx) == []


def test_a_goal_that_goes_on_under_a_declared_poll_ends_the_entry_and_another_sessions_poll_is_none_of_it(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(resumed(9), said_pi("Going on."))
    declared(ctx)
    tick(ctx, 60)
    assert deck.sent == [] and kept(ctx) == []
    ctx, deck, item = asked(tmp_path / "other")
    answer(ctx, item, "1")
    deck.goes_on(said_pi("Done."))
    session_item(ctx, POLL, "poll", "declared", "2b3c4d5e-1794000700", ts(ctx.clock.t), stream="blocking")
    tick(ctx, 60)
    assert deck.sent == [RESUME]


@pytest.mark.parametrize("how", [{}, {"state": "sending"}])  # it stands, or has his answer on its way
def test_a_poll_that_the_session_declared_holds_goal_resume_back_and_its_six_hours(tmp_path, how):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "1")
    deck.goes_on(said_pi("One thing more."))
    declared(ctx, **how)
    tick(ctx, 60)
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [] and len(kept(ctx)) == 1
    over(ctx)
    tick(ctx, 1)
    assert deck.sent == [RESUME]


@pytest.mark.parametrize("comes", ["a declared poll", "a question in the chat"])
def test_a_question_that_comes_while_the_try_waited_for_the_lock_holds_it_back(tmp_path, monkeypatch, comes):
    ctx, deck = chat_that(tmp_path, "The store is missing.")
    goalresume.keep(ctx, "page:call", PI, "", Goal("paused", None), "ev000000", ctx.clock.t)
    goalresume._changed(ctx.db, *kept(ctx), wrote=ctx.pinative.readings()[SID][0].said_id)
    read = goalresume.read_now

    async def then(*args):
        declared(ctx) if comes == "a declared poll" else asks_him(ctx, 60)
        return await read(*args)
    monkeypatch.setattr(goalresume, "read_now", then)
    tick(ctx, 60)
    assert deck.sent == [] and len(kept(ctx)) == 1


# What an executor kept itself is never replaced by less, and an answer that cannot be noted costs nothing.

def test_a_failure_to_keep_the_resume_costs_the_answer_nothing(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, deck, item = asked(tmp_path)

    def fails(*_args, **_more):
        raise ValueError("no")
    monkeypatch.setattr(goalresume, "keep", fails)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and kept(ctx) == []
    assert [one["event"] for one in events(caplog) if one.get("error")][-1] == "native.resume_unkept"
    monkeypatch.setattr(goalresume, "seen", fails)
    deck.asks("call_2")
    tick(ctx, 1)
    answer(ctx, get_item(ctx.db, native_id(SID, "call_2")), "1")
    assert receipt(ctx)["state"] == "recorded" and kept(ctx) == []


def test_what_is_kept_of_an_answer_is_ids_times_and_a_state_and_never_a_word(tmp_path):
    ctx, deck, item = asked(tmp_path)
    answer(ctx, item, "2")
    raw = json.dumps(kept(ctx))
    assert raw != "[]" and "Postgres" not in raw and QUESTION not in raw


# A session that he flagged (CC-248): no /goal-resume of the gateway's there while the flag stands. His answer from the
# Inbox clears the flag (`flags`, A), and is then followed as any other answer is; an entry that stood as he flagged
# the session is dropped at the press.

def in_its_hold_at_the_press(ctx, item):
    """His answer `2` given in a hold of 3 s, the session flagged then, and the hold fallen due under the flag."""
    from agent_inbox import flags
    from tests.test_native_answer import settled
    assert answer(ctx, item, "2", hold_ms=3000, settle=False)[0] == 202
    flags.flag(ctx, SID, at=ctx.clock.now(), by=ctx.device, host="hera", now=ctx.clock.now())
    ctx.clock.advance(4)

    async def go():
        await ctx.holds.tick(ctx.clock.now())
        await settled(ctx, ctx.device, ctx.answer_id)
    run(go())


def test_his_answer_before_the_press_goes_on_the_agents_reply_clears_the_flag_and_the_resume_follows(tmp_path):
    # CC-261: an answer of his given before the flag goes on as it does (J274's rule 6), and clears nothing; the
    # agent's reply to it is new output, which clears the flag (J275), and the resume then follows as any other
    from agent_inbox.store import session_flags
    ctx, deck, item = asked(tmp_path)
    ctx.fleet = None
    in_its_hold_at_the_press(ctx, item)
    assert waits(ctx) == [(item["id"], "", 0)] and SID in session_flags(ctx.db)
    tick(ctx, 60)
    assert SID in session_flags(ctx.db)                                  # his answer clears nothing
    deck.goes_on(at(ctx, said_pi("Postgres it is.")))
    tick(ctx, 5)
    assert SID not in session_flags(ctx.db)                              # the agent's output did
    tick(ctx, 5)
    tick(ctx, 5)
    assert deck.sent == [RESUME] and kept(ctx) == []


def test_an_entry_that_stood_as_he_flagged_the_session_is_dropped_and_nothing_follows(tmp_path):
    from agent_inbox import flags
    ctx, deck, item = asked(tmp_path)
    ctx.fleet = None
    answer(ctx, item, "2")
    assert waits(ctx) == [(item["id"], "", 0)]
    flags.flag(ctx, SID, at=ctx.clock.now(), by=ctx.device, host="hera", now=ctx.clock.now())
    assert kept(ctx) == []
    deck.goes_on(at(ctx, said_pi("Postgres it is.")))
    for _ in range(4):
        tick(ctx, 10)
    assert deck.sent == []


def test_while_the_flag_stands_an_entry_kept_under_it_types_nothing(tmp_path):
    from agent_inbox.store import session_flags
    ctx, deck, item = asked(tmp_path)
    ctx.fleet = None
    in_its_hold_at_the_press(ctx, item)                                  # kept under the flag
    assert waits(ctx) == [(item["id"], "", 0)]
    for _ in range(4):
        tick(ctx, 10)
    assert SID in session_flags(ctx.db) and deck.sent == [] and len(kept(ctx)) == 1
