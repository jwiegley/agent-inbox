"""CC-234 (John's J264 and J265): the poll of a message's suggested replies, end to end on the gateway: the item,
Stay blocked, a reply's tap and his own words with the record's confirmation, the goal resumed after the reply's turn
(`executors.goalresume`), a hold's Approve that sends the agent's own reply, Auto-approve's take, and which messages
make a poll (the engine). A Pi session's file is a real file of the test's; agent-deck is scripted, and writes what
it is given to the file as Pi does: a reply as the user's message and the turn after it, and `/goal-resume` as
nothing of the user's, the goal's continuation event alone."""
import asyncio
import dataclasses
import json
import types

import pytest

from agent_inbox import settings
from agent_inbox.clock import ts, zoned_seconds
from agent_inbox.currency import answers_john, johns_write
from agent_inbox.engine import Engine
from agent_inbox.executors import conductor, goalresume, ownsubmit, suggestedsend
from agent_inbox.piasks import FRESH_S
from agent_inbox.readers.pinative import PiNative, Reading
from agent_inbox.readers.wardenheld import HOLD_CALL
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.suggestedask import RULE, STAY, is_suggested, only_reply
from agent_inbox.shape.wardenhold import is_hold, sent_by
from agent_inbox.store import open_items, get_item, meta_get
from agent_inbox.suggested import REPLY_CALL, RESUME, SEND_OP, Suggested
from tests import test_piasks as asks
from tests import test_warden_answer as held
from tests import test_warden_reading as hold
from tests.fakes import FakeSources
from tests.helpers import enrol, kept_as, make_ctx, run, session_item
from tests.pipanes import PiEditor
from tests.test_goal_state import GOAL, live, result
from tests.test_native_answer import Catalog, answer, receipt
from tests.test_piasks import PI, SID
from tests.test_pinative import AT, assistant, header, user
from tests.test_pinative import ask as ask_user
from tests.test_suggested import J265, J265_REPLY, VENDOR_HASH, VENDOR_REPLY, said_pi

LATER = zoned_seconds(AT) + 600  # the clock: ten minutes after the record's own times


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    """No settle, no wait between the record's reads, and the goal's continuation looked for at once."""
    from agent_inbox.executors import native
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(goalresume, "EVERY_S", 0.01)
    monkeypatch.setattr(goalresume, "CONFIRM_S", 0.05)


def paused(state="PAUSED"):
    return live(f"[PI GOAL {state} goalId={GOAL}]\nThe goal is {state.lower()}.")


def resumed(n=1, at=AT):
    """pi-goal-x's continuation event of a `/goal-resume`, the goal `active` (`readers.goalstate`)."""
    return {"type": "custom_message", "customType": "pi-goal-event", "id": f"ev{n:06d}", "parentId": None,
            "timestamp": at, "content": "Continue.", "display": False, "details": {"goalId": GOAL, "status": "active"}}


def big(results):
    """A turn that writes `results` results of 40,000 characters, and its end."""
    calls = [one for n in range(results) for one in (
        hold.calls(hold.call(f"b{n}")), hold.ran(f"b{n}", text="x" * 40_000))]
    return [*calls, said_pi("Built it.")]


class Session(held.Held):
    """The scripted session: a reply typed is the user's message, with `added` after it as an extension may add, and
    the turn that it begins ends at once in the entries `turn` (none leaves it running); `/goal-resume` writes the
    goal's continuation event and no message of the user's, as pi-goal-x's command does, unless `taken` is false:
    then it is lost, as one typed at a turn's end was measured to be."""

    def __init__(self, root, entries, *, turn=None, taken=True, added=""):
        super().__init__(root, entries)
        self.turn = [said_pi("Updated the hash; the build passes.")] if turn is None else list(turn)
        self.taken, self.added = taken, added
        self.on_send = self.typed

    def typed(self, text):
        if text == RESUME:
            if self.taken:
                self.entries.append(resumed(len(self.sent)))
            return
        self.entries += [held.typed(text + self.added), *self.turn]

    def resumes(self):
        return self.sent.count(RESUME)


def made(tmp_path, entries, *, session=PI, auto=False, protected=False, asks=None, **kept):
    """`(ctx, deck, item)`: the poll that the engine made at LATER of the record `entries`, whose last is the asking
    message, None for none; the direct route's path paused, as with no approved copy, so that its own way carries
    the sends. With `auto`, Auto-approve on before the first tick, and its second box with `protected`."""
    ctx = make_ctx(tmp_path / "state")
    ctx.clock.t = LATER
    if auto:
        settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", LATER)
        settings.set_auto_approve_protected(ctx.db, protected, "7c1e2b9a40d3", LATER)
    deck = Session(tmp_path / "pi", entries, **kept)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=LATER, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    tick(ctx)
    ctx.device = enrol(ctx)
    deck.calls.clear()
    return ctx, deck, get_item(ctx.db, native_id(SID, REPLY_CALL + (asks or entries[-1])["id"]))


def tick(ctx, dt=0.0):
    """`dt` seconds on, one round of the reader and the engine, and the tasks that it began awaited: the goal's
    resume (`goalresume.due`) and Auto-approve's answers."""
    ctx.clock.t = ctx.sources.now = ctx.clock.t + dt

    async def go():
        await ctx.pinative.refresh_local()
        await ctx.engine.tick()
        await asyncio.gather(*list(goalresume._TASKS.values()), *list(ctx.ha_tasks.values()))
    run(go())


def kept(ctx):
    """The entries of the goal's resume, as meta keeps them."""
    return json.loads(meta_get(ctx.db, goalresume.GOAL_RESUMES) or "[]")


VENDOR = [header(), paused(), user("Why are you blocked?"), said_pi(VENDOR_HASH)]
RESUME_ONLY = "The goal is paused.\n\nPlease reply:\n\n> /goal-resume"


# The item.

def test_the_real_message_is_a_poll_of_its_one_reply_and_stay_blocked_with_nothing_under_them(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    assert is_suggested(item) and item["kind"] == "poll" and item["state"] == "open" and item["stream"] is not None
    assert item["ask"] == "Send the reply that the agent asks for?" and item["command"] is None
    assert [(one["key"], one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("1", "Send: " + VENDOR_REPLY, None, True), ("2", STAY, None, True)]
    assert item["context"] == VENDOR_HASH and item["context_format"] == "markdown"
    assert item["risk"] == {"level": "risky", "rule": RULE, "context_word": None}
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert only_reply(item) == "1" and ownsubmit.approve_only(item) == "1"
    assert ctx.engine._pending(SID)[0] == item["id"] and ctx.engine._warden_holds(SID)  # the message's one row


def test_his_chat_message_goes_while_the_poll_stands_and_is_refused_while_a_box_does(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    assert conductor.asking(ctx.pinative.readings(), SID) is False
    got = run(conductor.send(ctx, PI, "Leave it; do this instead.", chat_id=f"chat:{SID}", op="message"))
    assert got["state"] == "sent" and deck.sent == ["Leave it; do this instead."]
    ctx, deck, _ = made(tmp_path / "box", [*VENDOR, held.typed("ask me"), assistant(ask_user())])
    got = run(conductor.send(ctx, PI, "Leave it.", chat_id=f"chat:{SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "menu") and deck.sent == []


def test_his_example_of_j265_is_protected_by_its_own_words_and_approves_nothing(tmp_path):
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), said_pi(J265)])
    assert [one["label"] for one in item["options"]] == ["Send: " + J265_REPLY, STAY]
    assert item["risk"]["level"] == "protected" and item["risk"]["rule"] == "vocab:push"
    assert ownsubmit.approve_only(item) is None and ownsubmit.approve_only(item, protected=True) is None


def test_two_suggested_replies_are_two_options(tmp_path):
    two = "Pi Warden held the push.\n\nTo approve, reply: \"Approve the push.\"\nTo decline, reply: \"Do not push.\""
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), said_pi(two)])
    assert [one["label"] for one in item["options"]] == ["Send: Approve the push.", "Send: Do not push.", STAY]
    assert item["ask"] == "Send one of the replies that the agent suggests?" and only_reply(item) is None


def test_a_message_with_a_quote_and_no_instruction_makes_no_poll(tmp_path):
    assert made(tmp_path, [header(), user("Go on."), said_pi("The guard said \"Approve it\".")])[2] is None


def test_goal_resume_alone_is_a_poll_only_while_the_goal_is_paused_or_blocked(tmp_path):
    item = made(tmp_path, [header(), paused("BLOCKED"), user("Go on."), said_pi(RESUME_ONLY)])[2]
    assert [one["label"] for one in item["options"]] == ["Send: " + RESUME, STAY]
    assert made(tmp_path / "active", [header(), user("Go on."), said_pi(RESUME_ONLY)])[2] is None


# Stay blocked.

def test_stay_blocked_sends_nothing_and_nothing_comes_back(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = answer(ctx, item, "2")
    assert status == 202 and deck.sent == [] and receipt(ctx)["state"] == "applied"
    assert receipt(ctx)["text"] == "\u2713 Nothing sent"
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"]) == ("answered", None) and stored["reason"]["text"].startswith("Answered 2")
    tick(ctx, 60)
    assert get_item(ctx.db, item["id"])["state"] == "answered" and kept(ctx) == [] and deck.sent == []
    assert ctx.engine._pending(SID) is None and ctx.engine._acted_on(SID)


# A reply, and the goal resumed after its turn.

@pytest.mark.parametrize("state", ["PAUSED", "BLOCKED"])
def test_a_reply_goes_once_and_goal_resume_follows_its_turns_end_once(tmp_path, state):
    ctx, deck, item = made(tmp_path, [header(), paused(state), user("Why are you blocked?"), said_pi(VENDOR_HASH)])
    status, _ = answer(ctx, item, "1")
    assert status == 202 and deck.sent == [VENDOR_REPLY] and receipt(ctx)["state"] == "recorded"
    stored = get_item(ctx.db, item["id"])
    assert stored["state"] == "answered" and stored["reason"]["text"].startswith("Answered 1")
    (row,) = held.sends(ctx)
    assert (row["op"], row["item_id"], row["prompt"]) == (SEND_OP, item["id"], VENDOR_REPLY)
    assert [(one["item"], one["after"], one["tries"]) for one in kept(ctx)] == [(item["id"], VENDOR_REPLY, 0)]
    tick(ctx)  # the reply's turn has ended, nothing asked, the goal paused: it goes, and its event says it was taken
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"] == stored["reason"]  # success says nothing
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_goal_resume_waits_while_the_turn_runs_and_after_an_error_that_pi_tries_again(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[said_pi("The model failed.", stop="error")])
    answer(ctx, item, "1")
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == 1
    deck.entries.append(said_pi("Updated the hash.", stop="length"))
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == 1
    deck.entries.append(said_pi("Updated the hash."))
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []


def test_a_reply_whose_turn_ends_by_asking_for_goal_resume_is_followed_by_it_and_by_no_poll(tmp_path):
    """The agent acts on the reply and ends its turn by asking for the very command that is about to go (CC-244):
    he is asked nothing."""
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    asking = said_pi(RESUME_ONLY)
    asking["timestamp"] = ts(ctx.clock.t - 4)
    deck.entries.append(asking)
    deck.save()
    poll = native_id(SID, REPLY_CALL + asking["id"])
    tick(ctx)  # four seconds after that message: not yet
    assert deck.sent == [VENDOR_REPLY] and get_item(ctx.db, poll) is None
    tick(ctx, 6)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME] and get_item(ctx.db, poll) is None


def test_a_poll_for_goal_resume_comes_once_the_resume_that_was_to_go_has_failed(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[said_pi(RESUME_ONLY)], taken=False)
    answer(ctx, item, "1")
    poll = native_id(SID, REPLY_CALL + deck.entries[-1]["id"])
    for _ in range(3):
        assert get_item(ctx.db, poll) is None
        tick(ctx, 60)
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME, RESUME, RESUME] and kept(ctx) == []
    tick(ctx, 10)
    assert get_item(ctx.db, poll)["state"] == "open"


def test_goal_resume_goes_no_sooner_than_ten_seconds_after_the_turns_last_answer(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    end = said_pi("Updated the hash.")
    end["timestamp"] = ts(ctx.clock.t - 4)
    deck.entries.append(end)
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]
    tick(ctx, 6)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_a_question_in_the_replys_turn_holds_goal_resume_back_until_his_answer_to_it(tmp_path):
    again = "Pi Warden held it again.\n\nPlease reply:\n\n> Approve it again."
    ctx, deck, item = made(tmp_path, VENDOR, turn=[said_pi(again)])
    answer(ctx, item, "1")
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == 1
    second = get_item(ctx.db, native_id(SID, REPLY_CALL + deck.entries[-1]["id"]))
    deck.turn = [said_pi("Done.")]
    answer(ctx, second, "1")
    assert [(one["item"], one["after"]) for one in kept(ctx)] == [(second["id"], "Approve it again.")]
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, "Approve it again.", RESUME]


def test_a_message_of_his_after_the_reply_takes_over_and_nothing_is_typed(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[said_pi("Updated."), held.typed("Stop there."),
                                                   said_pi("Stopped.")])
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


@pytest.mark.parametrize("turn", [[result(status="complete"), said_pi("The goal is complete.")],
                                  [resumed(9), said_pi("Going on.")]])
def test_a_goal_completed_or_resumed_in_the_replys_turn_takes_no_goal_resume(tmp_path, turn):
    ctx, deck, item = made(tmp_path, VENDOR, turn=turn)
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


@pytest.mark.parametrize("away", ["not listed yet", "unreachable", None])
@pytest.mark.parametrize("session", [None, dataclasses.replace(PI, status="stopped"),
                                     dataclasses.replace(PI, archived=True)])
def test_a_session_whose_host_is_away_waits_and_one_gone_halted_or_archived_ends_in_silence(tmp_path, session, away):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    said = get_item(ctx.db, item["id"])["reason"]
    ctx.sources.sessions = {} if session is None else {SID: session}
    hosts = {} if away == "not listed yet" else {
        name: dataclasses.replace(one, reachable=away is None) for name, one in ctx.catalog.hosts().items()}
    ctx.catalog.hosts = lambda: hosts
    tick(ctx)
    waits = 1 if session is None and away else 0
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == waits
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == waits
    assert get_item(ctx.db, item["id"])["reason"] == said


def restarted(ctx, root):
    """The gateway started again over the same store: a new reader, which has read nothing, and a new engine, whose
    first tick comes before the reader's first round."""
    goalresume._TASKS.clear()
    ctx.pinative = PiNative(ctx, roots=(root,), claude_roots=())
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.engine.tick())


def test_a_restart_in_the_replys_turn_loses_no_resume(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    restarted(ctx, tmp_path / "pi")
    assert len(kept(ctx)) == 1
    deck.entries.append(said_pi("Updated."))
    deck.save()
    tick(ctx, 30)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []


def test_a_reading_older_than_the_look_that_showed_the_reply_is_no_taking_over(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    ctx.clock.t = ctx.sources.now = ctx.clock.t + 5
    answer(ctx, item, "1")
    reading, at = ctx.pinative.readings()[SID]
    assert at < kept(ctx)[0]["seen"] and reading.said != VENDOR_REPLY
    run(ctx.engine.tick())  # before the reader's next round
    assert len(kept(ctx)) == 1
    tick(ctx, 30)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_a_gateway_stopped_while_it_looks_for_the_reply_keeps_the_resume(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, VENDOR)
    kept_then = []

    async def looks(*_args):
        kept_then.extend(kept(ctx))
        return True
    monkeypatch.setattr(suggestedsend, "_delivered", looks)
    answer(ctx, item, "1")
    assert [one["after"] for one in kept_then] == [VENDOR_REPLY]


@pytest.mark.parametrize("known", [True, False])
def test_a_turn_longer_than_the_readers_tail_is_followed_by_the_resume(tmp_path, monkeypatch, known):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    if not known:  # the send did not prove it: the first reading that shows it does
        monkeypatch.setattr(suggestedsend, "_delivered", lambda *_: asyncio.sleep(0, False))
    answer(ctx, item, "1")
    tick(ctx, 1)  # the reader sees the poll's end, and with it goes the start that it kept (CC-281)
    assert kept(ctx)[0]["seen"] is not None
    deck.entries += big(8)
    deck.save()
    tick(ctx, 1)
    assert ctx.pinative.readings()[SID][0].said is None and deck.sent == [VENDOR_REPLY, RESUME]


def test_what_he_wrote_in_the_replys_turn_is_his_taking_over_though_the_tail_has_lost_it_since(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    deck.entries.append(held.typed("And do the letter too."))
    deck.save()
    tick(ctx, 1)
    deck.entries += big(8)
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


@pytest.mark.parametrize("turn", [
    [resumed(9, ts(LATER + 5)), paused(), said_pi("Blocked again.")],  # by `/goal-resume` at the terminal
    [said_pi("Half", stop="aborted")]])
def test_a_goal_that_went_on_and_stopped_anew_and_a_turn_he_broke_off_are_left_in_silence(tmp_path, turn):
    ctx, deck, item = made(tmp_path, VENDOR, turn=turn)
    answer(ctx, item, "1")
    said = get_item(ctx.db, item["id"])["reason"]
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"] == said


def test_the_paused_goals_own_tools_in_the_replys_turn_are_no_stopping_anew(tmp_path):
    """`update_goal` refused, after which the turn goes on, and `set_goal_tasks`, which a paused goal takes."""
    refused = [result(tool="set_goal_tasks", status="paused", updatedAt=ts(LATER + 20)),
               result(status="paused", updatedAt=ts(LATER + 20))]
    ctx, deck, item = made(tmp_path, VENDOR, turn=refused)
    answer(ctx, item, "1")
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == 1  # the turn goes on
    deck.entries.append(said_pi("Updated."))
    deck.save()
    tick(ctx, 5)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_a_long_turn_in_which_the_paused_goals_own_tool_ran_is_followed_by_the_resume(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    tick(ctx, 1)  # as above
    deck.entries += [*big(8)[:-1], result(tool="set_goal_tasks", status="paused", updatedAt=ts(LATER + 20)),
                     said_pi("Updated.")]
    deck.save()
    tick(ctx, 60)
    assert ctx.pinative.readings()[SID][0].said is None and deck.sent == [VENDOR_REPLY, RESUME]


def test_a_listed_session_whose_host_was_away_all_night_is_resumed_once_it_is_back(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    said, hosts = get_item(ctx.db, item["id"])["reason"], ctx.catalog.hosts()
    ctx.catalog.hosts = lambda: {name: dataclasses.replace(one, reachable=False) for name, one in hosts.items()}
    tick(ctx, 60)
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [VENDOR_REPLY] and len(kept(ctx)) == 1  # nothing is known of it, and nothing said
    ctx.catalog.hosts = lambda: hosts
    deck.entries.append(said_pi("Updated the hash; the build passes."))
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == [] and get_item(ctx.db, item["id"])["reason"] == said


@pytest.mark.parametrize("text, goes", [("Task list set and confirmed. 3 tasks.", True), ("Task list kept unchanged.", False)])
def test_a_task_list_that_he_confirmed_ends_the_replys_turn(tmp_path, text, goes):
    """Measured on a real Pi with pi-goal-x 0.39.4: confirmed on a paused goal, it is the turn's last message."""
    done = hold.ran("t1", text=text, tool="set_goal_tasks")
    done["message"]["details"] = {"goal": {"id": GOAL, "status": "paused"}}
    turn = [hold.calls(hold.call("t1", "set_goal_tasks", tasks=[])), done]
    ctx, deck, item = made(tmp_path, [header(), paused(), user("Go on."), said_pi(VENDOR_HASH)], turn=turn)
    answer(ctx, item, "1")
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME][:1 + goes]


def test_a_try_whose_entry_he_dropped_while_it_waited_for_the_lock_types_nothing(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    read = goalresume.read_now

    async def reads(*args):
        goalresume.drop(ctx.db, SID)  # `/goal-pause`, say, whose send had the lock
        return await read(*args)
    monkeypatch.setattr(goalresume, "read_now", reads)
    tick(ctx, 30)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


def test_a_try_is_counted_as_it_is_let_go_so_that_a_restart_finds_it(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    then = []
    deck.on_send = lambda text: (then.extend((one["tries"], one["typed_at"]) for one in kept(ctx)), deck.typed(text))
    tick(ctx, 30)
    assert deck.sent == [VENDOR_REPLY, RESUME] and then == [(1, ctx.clock.t)]


@pytest.mark.parametrize("act", ["2", "read", "noise", None])
def test_a_second_poll_that_he_lets_be_or_that_stands_makes_no_false_failure(tmp_path, act):
    from agent_inbox.api.writes import _mark_read
    ctx, deck, item = made(tmp_path, VENDOR, turn=[said_pi("Please reply:\n\n> Done.")])
    answer(ctx, item, "1")
    tick(ctx, 60)
    second, said = get_item(ctx.db, native_id(SID, REPLY_CALL + deck.entries[-1]["id"])), \
        get_item(ctx.db, item["id"])["reason"]
    if act == "2":
        answer(ctx, second, "2")
    elif act is not None:
        _mark_read(ctx, second, ctx.device, ctx.clock.t, noise=act == "noise")
    assert len(kept(ctx)) == (1 if act is None else 0)
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [VENDOR_REPLY] and get_item(ctx.db, item["id"])["reason"] == said
    assert [one["kept"] for one in kept(ctx)] == ([ctx.clock.t] if act is None else [])  # it waits for him


def test_what_he_types_between_the_tick_and_the_send_is_not_typed_over(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    read = goalresume.read_now

    async def then(*args):
        deck.entries += [held.typed("Stop there."), said_pi("Stopped.")]
        deck.save()
        return await read(*args)
    monkeypatch.setattr(goalresume, "read_now", then)
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]


def test_a_try_that_typed_nothing_is_not_counted_and_the_next_waits_thirty_seconds(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    deck.fail.add("send")

    def tried():
        return sum(argv[-1] == SID and "send" in argv for argv, _ in deck.calls)
    before = tried()
    for number in range(1, 5):
        tick(ctx, 31)
        tick(ctx, 5)
        assert tried() - before == number and kept(ctx)[0]["tries"] == 0
    deck.fail.clear()
    tick(ctx, 31)
    assert deck.sent[-1] == RESUME and kept(ctx) == []


VERIFIED = {"success": True, "tagged": False, "submitted": True, "delivery": "verified"}


def test_no_goal_resume_holds_the_chats_turn_though_agent_deck_calls_it_submitted(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    deck.reply = dict(VERIFIED)
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME] and held.sends(ctx)[-1]["state"] == "sent"
    assert conductor._turn_of(ctx.db, f"chat:{SID}") == "john"
    ctx, deck, item = made(tmp_path / "alone", [header(), paused(), user("Go on."), said_pi(RESUME_ONLY)])
    deck.reply = dict(VERIFIED)
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and conductor._turn_of(ctx.db, f"chat:{SID}") == "john"


def test_a_session_with_no_paused_goal_gets_the_reply_alone(tmp_path):
    ctx, deck, item = made(tmp_path, [header(), user("Why are you blocked?"), said_pi(VENDOR_HASH)])
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


def test_his_own_words_go_and_goal_resume_follows_them(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = held.reply(ctx, item, "Approve it, and then stop.")
    assert status == 202 and deck.sent == ["Approve it, and then stop."]
    tick(ctx)
    assert deck.sent == ["Approve it, and then stop.", RESUME]


def test_his_own_words_take_line_breaks_and_a_chat_messages_length(tmp_path):
    words = "Approve it, but:\n\n- only on titan\n- " + "x" * 600
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = held.reply(ctx, item, words)
    assert status == 202 and deck.sent == [words] and receipt(ctx)["state"] == "recorded"
    tick(ctx)
    assert deck.sent == [words, RESUME]
    ctx, deck, item = made(tmp_path / "long", VENDOR)
    status, body = held.reply(ctx, item, "x" * 4001)
    assert (status, body["error"]["code"]) == (422, "text_too_long") and deck.sent == []


def test_a_reply_that_an_extension_lengthened_in_the_record_is_delivered_and_followed(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, added=" (pi-dynamic-workflows: no workflow named)")
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded"
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_a_reply_before_which_pi_wrote_its_system_prompt_again_is_delivered_and_followed(tmp_path):
    # CC-250: each of the first three replies that went live was `Uncertain: check the session` for this alone
    ctx, deck, item = made(tmp_path, VENDOR)
    typed = deck.on_send

    def again(text):
        deck.entries.append(held.entry({"role": "system", "sections": [{"id": "s1", "text": "The date."}]}))
        typed(text)
    deck.on_send = again
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded" and get_item(ctx.db, item["id"])["state"] == "answered"
    deck.on_send = typed
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME]


@pytest.mark.parametrize("words", ["/goal-resume", "!git push"])
def test_his_own_words_that_read_as_a_command_are_refused(tmp_path, words):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, body = held.reply(ctx, item, words)
    assert status == 422 and body["error"]["code"] == "command_reply" and deck.sent == []


# What stops a reply, and a reply left uncertain.

def test_a_reply_whose_message_changed_before_it_went_sends_nothing(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.entries.append({**user("Never mind."), "timestamp": ts(LATER)})
    deck.save()
    answer(ctx, item, "1")
    assert deck.sent == [] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered_in_pane"


def test_a_reply_pressed_while_a_mails_turn_runs_goes_once_at_its_end_and_then_the_goals_resume(tmp_path):
    """CC-274: the request stands through a turn that began by itself."""
    from tests.test_redelivery import turn
    from tests.test_standing import by_itself
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.entries.append(by_itself())
    deck.save()
    tick(ctx, 10)
    assert get_item(ctx.db, item["id"])["state"] == "open"  # neither closed nor changed
    answer(ctx, item, "1")
    assert deck.sent == [] and receipt(ctx)["code"] == "working" and kept(ctx) == []
    deck.entries.append(said_pi("The mail is read."))
    deck.save()
    tick(ctx)
    turn(ctx, 5)
    assert deck.sent == [VENDOR_REPLY] and receipt(ctx)["state"] == "recorded"
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME] and get_item(ctx.db, item["id"])["state"] == "answered"


def test_a_reply_pressed_in_a_long_turn_waits_for_its_end_and_he_presses_once(tmp_path):
    """Such a turn ran for more than an hour in a record of 2026-12-26; the ten minutes of other answers are too few."""
    from tests.test_redelivery import turn
    from tests.test_standing import by_itself
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.entries.append(by_itself())
    deck.save()
    answer(ctx, item, "1")
    for _ in range(130):
        turn(ctx, 31)
    assert get_item(ctx.db, item["id"])["state"] == "delivering" and deck.sent == []
    deck.entries.append(said_pi("The work is done."))
    deck.save()
    turn(ctx, 31)
    assert deck.sent == [VENDOR_REPLY]


def test_auto_approve_waits_for_the_prompt_since_its_answer_has_one_try(tmp_path):
    from tests.test_standing import by_itself
    ctx, deck, item = made(tmp_path, [*VENDOR, by_itself()], auto=True, asks=VENDOR[-1])
    assert item["state"] == "open" and deck.sent == []
    deck.entries.append(said_pi("The mail is read."))
    deck.save()
    tick(ctx, 5)
    assert deck.sent == [VENDOR_REPLY]


@pytest.mark.parametrize("text", ["Please reply `approve 0a1b2c`.", "Please type: confirm c0ffee",
                                  "Please reply `I approve the push, confirm 0a1b2c`.", "Please reply `yes, 033398`."])
def test_auto_approve_never_sends_what_may_be_pi_wardens_code(tmp_path, text):
    ctx, deck, _ = made(tmp_path, [header(), paused(), user("Go on."), said_pi("Working.")])
    assert not again(ctx, deck, text) and deck.sent == []
    assert len(open_items(ctx.db)) == 1  # his to press


def test_a_reply_is_recorded_though_a_mails_turn_came_between_and_not_where_he_wrote_something_else(tmp_path):
    from tests.test_standing import by_itself
    ctx, deck, item = made(tmp_path / "mail", VENDOR)
    typed = deck.on_send
    deck.on_send = lambda text: (deck.entries.extend([by_itself(), said_pi("The mail is read.")]), typed(text))
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "recorded"
    ctx, deck, item = made(tmp_path / "his", VENDOR)
    deck.on_send = lambda text: deck.entries.append({**held.typed("Never mind."), "id": "u0000099"})
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain" and deck.sent == [VENDOR_REPLY]


def test_a_later_message_that_asks_nothing_leaves_the_chat_to_its_own_rules_beside_an_acted_poll(tmp_path):
    from tests.test_standing import by_itself
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "2")
    tick(ctx)
    assert ctx.engine._acted_on(SID) is True
    deck.entries += [by_itself(), said_pi("The mail is read.")]
    deck.save()
    tick(ctx, 10)
    assert ctx.engine._acted_on(SID) is False and get_item(ctx.db, item["id"])["state"] == "answered"


def test_a_question_that_opens_between_the_first_look_and_the_lock_sends_nothing(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, VENDOR)
    read = suggestedsend.read_now

    async def opened(*args, **kwargs):  # the record as the look under the lock reads it: a box of the session's own
        if deck.entries[-1]["message"].get("stopReason") != "toolUse":
            deck.entries += [{**held.typed("ask me"), "timestamp": ts(LATER)}, assistant(ask_user())]
            deck.save()
        return await read(*args, **kwargs)
    monkeypatch.setattr(suggestedsend, "read_now", opened)
    answer(ctx, item, "1")
    assert deck.sent == [] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered_in_pane"


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    (tmp_path / "pi" / SID / next(iter(one.name for one in (tmp_path / "pi" / SID).iterdir()))).write_bytes(b"{no\n")
    answer(ctx, item, "1")
    stored = get_item(ctx.db, item["id"])
    assert deck.sent == [] and kept(ctx) == []
    assert (stored["state"], stored["stream"], (stored["reason"] or {}).get("code")) == kept_as(receipt(ctx),
                                                                                                "no_record")


def test_a_reply_that_the_record_shows_only_later_is_uncertain_and_its_goal_resumed_after_its_turn(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.on_send = lambda text: None  # typed, and the record shows nothing of it yet
    answer(ctx, item, "1")
    assert receipt(ctx)["state"] == "uncertain" and [one["after"] for one in kept(ctx)] == [VENDOR_REPLY]
    deck.on_send = deck.typed
    deck.entries += [held.typed(VENDOR_REPLY), said_pi("Updated the hash.")]
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME] and kept(ctx) == []


def test_a_reply_that_the_record_never_shows_resumes_nothing_once_he_wrote_something_else(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.on_send = lambda text: None
    answer(ctx, item, "1")
    tick(ctx, 5)
    assert len(kept(ctx)) == 1                                       # the message asks still
    deck.entries += [held.typed("Leave it."), said_pi("All right.")]
    deck.save()
    tick(ctx, 5)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []


# The goal's resume that is never taken, and one that waits too long.

def test_a_goal_resume_that_is_never_taken_goes_three_times_and_is_then_said_once(tmp_path):
    # an earlier continuation of the goal's stands in the record: only a new one would prove a resume
    ctx, deck, item = made(tmp_path, [header(), resumed(0), paused(), user("Why are you blocked?"),
                                      said_pi(VENDOR_HASH)], taken=False)
    answer(ctx, item, "1")
    ctx.db.execute("INSERT INTO push_cards (device_id, tag, item_id, level, first_at, last_at, count, result, "
                   "closed_at) VALUES ('p1', ?, ?, 'normal', ?, ?, 1, 'sent', ?)",
                   (item["tag"], item["id"], LATER, LATER, LATER))
    tick(ctx)
    assert deck.resumes() == 1 and kept(ctx)[0]["tries"] == 1
    tick(ctx, 20)
    assert deck.resumes() == 1  # not again within AGAIN_S of the last
    tick(ctx, 11)
    assert deck.resumes() == 2
    tick(ctx, 31)
    assert deck.resumes() == 3
    tick(ctx, 31)
    stored = get_item(ctx.db, item["id"])
    assert deck.resumes() == 3 and kept(ctx) == [] and stored["reason"]["code"] == "not_done"
    assert stored["reason"]["text"].startswith("Not done: /goal-resume went three times and the goal did not go on")
    assert ctx.db.execute("SELECT closed_at FROM push_cards WHERE item_id = ?", (item["id"],)).fetchone()[0] is None
    tick(ctx, 60)
    assert deck.resumes() == 3 and get_item(ctx.db, item["id"])["rev"] == stored["rev"]  # said once


def test_a_resume_not_done_is_home_assistants_line_too_where_it_is_on(tmp_path):
    import types
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    lines = []
    ctx.notifier = types.SimpleNamespace(ha_on=lambda: True, send_line=lambda *args: lines.append(args))
    goalresume.not_done(ctx, item["id"], "expired", LATER)
    assert lines == [(item["tag"], "withdrawn", LATER)]


def test_a_goal_resume_kept_six_hours_is_said_not_done(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])  # the reply's turn never ends
    answer(ctx, item, "1")
    tick(ctx, goalresume.LAST_S)
    assert deck.sent == [VENDOR_REPLY] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["text"] == ("Not done: the goal was not resumed within six hours; "
                                                              "look at the session")


# The command alone as the reply.

def test_goal_resume_alone_goes_as_the_command_and_is_known_by_the_goals_own_event(tmp_path):
    entries = [header(), paused(), user("Go on."), said_pi(RESUME_ONLY)]
    ctx, deck, item = made(tmp_path, entries)
    answer(ctx, item, "1")
    assert deck.sent == [RESUME] and receipt(ctx)["state"] == "recorded" and kept(ctx) == []
    ctx, deck, item = made(tmp_path / "lost", entries, taken=False)
    answer(ctx, item, "1")
    assert deck.sent == [RESUME] and receipt(ctx)["state"] == "uncertain" and kept(ctx) == []
    # held for the session's background jobs, it writes no event, and agent-deck lists the session running (CC-282)
    ctx, deck, item = made(tmp_path / "jobs", entries, taken=False, session=dataclasses.replace(PI, status="running"))
    answer(ctx, item, "1")
    assert deck.sent == [RESUME] and receipt(ctx)["state"] == "recorded" and kept(ctx) == []


def test_goal_resume_alone_waits_ten_seconds_after_the_message_that_asks_for_it(tmp_path):
    asking = said_pi(RESUME_ONLY)
    asking["timestamp"] = ts(LATER - 4)
    ctx, deck, item = made(tmp_path, [header(), paused(), user("Go on."), asking])
    answer(ctx, item, "1")
    stored = get_item(ctx.db, item["id"])
    assert deck.sent == [] and (stored["state"], stored["stream"], (stored["reason"] or {}).get("code")) == kept_as(
        receipt(ctx), "working")


# Auto-approve (J264: "if I have auto-approve turned on, it will get auto-approved as well").

def test_auto_approve_sends_the_one_approving_reply_once_and_goal_resume_after_it(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, auto=True)
    stored = get_item(ctx.db, item["id"])
    assert deck.sent == [VENDOR_REPLY] and stored["state"] == "answered" and stored["answer"]["by"] == "policy"
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, RESUME]


def test_auto_approve_takes_a_protected_reply_under_its_second_box_alone(tmp_path):
    push = [header(), user("Go on."), said_pi("Pi Warden held the push.\n\nPlease reply:\n\n> Approve the push.")]
    ctx, deck, item = made(tmp_path, push, auto=True)
    assert item["risk"]["level"] == "protected" and deck.sent == [] and item["state"] == "open"
    ctx, deck, item = made(tmp_path / "both", push, auto=True, protected=True)
    assert deck.sent == ["Approve the push."]


@pytest.mark.parametrize("asking", ["Please reply:\n\n> Done.", "Please reply:\n\n> Switch.",
                                    'To approve, reply: "Approve it."\nTo decline, reply: "Do not."'])
def test_auto_approve_leaves_a_reply_that_neither_approves_nor_says_to_go_on_to_him(tmp_path, asking):
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), said_pi(asking)], auto=True)
    assert is_suggested(item) and item["state"] == "open" and deck.sent == []


def test_auto_approve_leaves_a_message_older_than_an_hour_to_him(tmp_path):
    asking = said_pi(VENDOR_HASH)
    asking["timestamp"] = ts(LATER - ownsubmit.FRESH_S - 60)
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), asking], auto=True)
    assert item["state"] == "open" and deck.sent == []


def test_auto_approve_never_sends_the_reply_that_it_sent_last_into_the_session(tmp_path):
    asking = said_pi(VENDOR_HASH)
    ctx, deck, item = made(tmp_path, VENDOR, auto=True, turn=[asking])  # the agent asks it again
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]
    assert get_item(ctx.db, native_id(SID, REPLY_CALL + asking["id"]))["state"] == "open"


@pytest.mark.parametrize("reply, takes", [
    ("Approve updating the vendor hash.", True), ("I approve the edit to `ai.json`.", True), ("Yes", True),
    ("Yes, go ahead.", True), ("authorise the push", True), ("Allow it.", True), ("Permit the write.", True),
    ("Proceed.", True), ("Yes, done", False), ("Done.", False), ("Applied.", False), ("Ready.", False),
    ("Continue.", True), ("continue with the letter, and then stop at the list", True), ("Resume", True),
    ("Yes, retry", True), ("restart the build", True), ("Go on.", True), ("keep going", True), (RESUME, True),
    ("go", True), ("Go!", True), ("go away", False), ("switch", False), ("none", False), (J265_REPLY, False),
    ("Yes, I approve the edit.", True), ("yes, I authorize it", True), ("Is it fine?", False),
    ("I'll approve it.", False), ("Approved.", False)])
def test_auto_approve_takes_a_reply_that_approves_or_says_to_go_on_and_no_other(reply, takes):
    item = {"options": [{"key": "1", "label": "Send: " + reply, "enabled": True},
                        {"key": "2", "label": STAY, "enabled": True}]}
    assert (only_reply(item) == "1") is takes


def test_auto_approve_never_sends_its_last_reply_again_though_the_goals_resume_went_after_it(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, auto=True)
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME]
    asking = said_pi(VENDOR_HASH)  # the goal's own turn asks for the same reply again
    deck.entries.append(asking)
    deck.save()
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME]
    assert get_item(ctx.db, native_id(SID, REPLY_CALL + asking["id"]))["state"] == "open"


def test_auto_approve_takes_a_reply_that_he_last_sent_himself(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, turn=[])
    answer(ctx, item, "1")
    ctx.clock.advance(30)
    assert again(ctx, deck) and deck.sent == [VENDOR_REPLY, VENDOR_REPLY]


def asks_again(ctx, deck, text):
    """The goal stops again, in a message that asks for its reply; the poll of it, a minute on."""
    asking = said_pi(text)
    asking["timestamp"] = ts(ctx.clock.t + 30)
    deck.entries += [paused(), asking]
    deck.save()
    tick(ctx, 60)
    return get_item(ctx.db, native_id(SID, REPLY_CALL + asking["id"]))


STOPPED_AT = [header(), paused(), user("Go on."), said_pi(RESUME_ONLY)]


def test_auto_approve_resumes_a_goal_once_and_the_next_time_running_it_is_his(tmp_path):
    ctx, deck, item = made(tmp_path, STOPPED_AT, auto=True)
    assert deck.sent == [RESUME] and get_item(ctx.db, item["id"])["state"] == "answered"
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "open" and deck.sent == [RESUME]


def test_his_own_tap_between_lets_auto_approve_resume_the_goal_again(tmp_path):
    ctx, deck, _ = made(tmp_path, STOPPED_AT, auto=True)
    poll = asks_again(ctx, deck, RESUME_ONLY)
    answer(ctx, poll, "1")
    assert deck.sent == [RESUME] * 2
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "answered" and deck.sent == [RESUME] * 3
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "open" and deck.sent == [RESUME] * 3


def test_his_message_into_the_session_breaks_the_row_and_his_stay_blocked_does_not(tmp_path):
    ctx, deck, _ = made(tmp_path / "stay", STOPPED_AT, auto=True)
    answer(ctx, asks_again(ctx, deck, RESUME_ONLY), "2")
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "open" and deck.sent == [RESUME]
    ctx, deck, _ = made(tmp_path / "words", STOPPED_AT, auto=True)
    held.reply(ctx, asks_again(ctx, deck, RESUME_ONLY), "Leave the list for now.")
    tick(ctx, 60)  # and the goal resumed after his words, which is no reply that Auto-approve sent
    sent = list(deck.sent)
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "answered" and deck.sent == [*sent, RESUME]


def written(ctx, state, op="message", dt=0.0):
    """A write of his into the session, `dt` seconds from now, as `answers` keeps it."""
    if get_item(ctx.db, f"chat:{SID}") is None:
        session_item(ctx, f"chat:{SID}", "chat", "discussion", SID, ts(LATER))
    ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, state, receipt, payload, "
                   "created_at) VALUES (?, ?, ?, ?, '', ?, '{}', '{}', ?)",
                   (ctx.device, f"w{ctx.clock.t}{state}{op}", op, f"chat:{SID}", state, ctx.clock.t + dt))


def again(ctx, deck, text=VENDOR_HASH):
    """Auto-approve on, and the session's message `text`, written now, at the next tick: whether it was taken."""
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.t)
    before = len(deck.sent)
    asking = said_pi(text)
    asking["timestamp"] = ts(ctx.clock.t)
    deck.entries.append(asking)
    deck.save()
    tick(ctx, 1)
    return len(deck.sent) > before


@pytest.mark.parametrize("state, dt, takes", [
    ("in_hold", -5, False), ("sending", -5, False), ("held", -5, False), ("retrying", -5, False),  # he goes first
    ("sent", 0.5, False), ("held_uncertain", 0.5, False),  # typed, and not in the record yet
    ("sent", -5, True), ("cancelled", 0.5, True), ("held_unsent", 0.5, True), ("session_stopped", 0.5, True)])
def test_auto_approve_takes_nothing_of_a_message_that_he_wrote_after_or_is_writing_to(tmp_path, state, dt, takes):
    ctx, deck, _ = made(tmp_path, [header(), user("Go on."), said_pi("Working.")])
    written(ctx, state, dt=dt)
    assert again(ctx, deck) is takes


def test_auto_approve_takes_nothing_while_words_of_his_wait_in_the_sessions_queue(tmp_path):
    """Entered into the work before the agent's message, and not in the record yet (CC-235): he goes first."""
    at_work = dataclasses.replace(PI, status="running")
    ctx, deck, _ = made(tmp_path, [header(), user("Go on."), hold.calls(hold.call("b1"))], session=at_work)
    ctx.run_text = PiEditor(held.PANE, working=True).local
    got = run(conductor.send(ctx, at_work, "Not that way.", chat_id=f"chat:{SID}", op="message"))
    assert (got["state"], got["code"]) == ("sent", "queued") and deck.sent == []
    ctx.run_text = deck.local
    ctx.clock.advance(5)
    deck.entries.append(hold.ran("b1"))
    assert not again(ctx, deck) and deck.sent == []
    deck.entries += [held.typed("Not that way."), said_pi("Understood.")]
    deck.save()
    tick(ctx, 5)
    assert again(ctx, deck) and deck.sent == [VENDOR_REPLY]


@pytest.mark.parametrize("state, op, takes", [
    ("sent", "message", True), ("cancelled", "answer", False), ("session_stopped", "message", False),
    ("applied", "read", False), ("applied", "done", False)])
def test_the_same_reply_goes_again_only_after_an_act_of_his_that_had_its_effect(tmp_path, state, op, takes):
    ctx, deck, _ = made(tmp_path, VENDOR, auto=True)
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME]
    written(ctx, state, op, dt=-5)
    assert again(ctx, deck) is takes


def test_a_reply_of_auto_approves_that_never_went_is_not_its_last(tmp_path):
    ctx, deck, item = made(tmp_path, [header(), paused(), user("Go on."), said_pi("Working.")])
    deck.fail.add("send")
    assert not again(ctx, deck) and held.sends(ctx)[-1]["state"] == "refused"
    deck.fail.clear()
    ctx.clock.advance(60)
    assert not again(ctx, deck) and deck.sent == []  # told again, it is the same request, which has had its one try
    deck.entries += [held.typed("Go on, please."), said_pi("Working.")]
    ctx.clock.advance(60)
    assert again(ctx, deck) and deck.sent == [VENDOR_REPLY]


def test_a_goal_resume_that_followed_an_approval_is_not_the_reply_that_was_last_sent(tmp_path):
    ctx, deck, _ = made(tmp_path, VENDOR, auto=True)
    tick(ctx, 60)
    assert deck.sent == [VENDOR_REPLY, RESUME]
    assert asks_again(ctx, deck, RESUME_ONLY)["state"] == "answered" and deck.sent == [VENDOR_REPLY, RESUME, RESUME]


def test_auto_approves_goal_resume_waits_until_its_message_is_ten_seconds_old(tmp_path, monkeypatch):
    asking = said_pi(RESUME_ONLY)
    asking["timestamp"] = ts(LATER - 4)
    ctx, deck, item = made(tmp_path, [*STOPPED_AT[:-1], asking])
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.t)
    sleep, waits = asyncio.sleep, []

    async def slept(seconds):
        if seconds > 1:
            waits.append(round(seconds, 1))
            ctx.clock.advance(seconds)
            seconds = 0
        await sleep(seconds)
    monkeypatch.setattr(asyncio, "sleep", slept)
    tick(ctx)
    assert waits == [6.1] and deck.sent == [RESUME] and get_item(ctx.db, item["id"])["state"] == "answered"


@pytest.mark.parametrize("hooks", [25, 3600])
def test_auto_approves_goal_resume_waits_for_the_turns_last_hooks_a_minute_at_the_most(tmp_path, monkeypatch, hooks):
    """All that time Pi's editor says that it works, and Pi loses a command."""
    ctx, deck, item = made(tmp_path, STOPPED_AT)
    pane, began, sleep = PiEditor(held.PANE, working=True), ctx.clock.t, asyncio.sleep
    ctx.run_text = pane.local

    async def slept(seconds):
        ctx.clock.advance(seconds)
        pane.working = ctx.clock.t - began < hooks
        await sleep(0)
    monkeypatch.setattr(asyncio, "sleep", slept)
    settings.set_auto_approve(ctx.db, True, "7c1e2b9a40d3", ctx.clock.t)
    tick(ctx)
    took = hooks == 25
    assert deck.sent == [RESUME] * took and get_item(ctx.db, item["id"])["state"] == ("answered" if took else "open")
    assert took or 60 <= ctx.clock.t - began < 90


def test_a_claude_session_whose_own_goal_is_paused_takes_no_resume(tmp_path):
    ctx, _, item = made(tmp_path, VENDOR)
    goal = ctx.pinative.goals()[SID]
    assert goal.state == "paused"
    goalresume.keep(ctx, item["id"], dataclasses.replace(PI, tool="claude"), "Continue.", goal, None, LATER)
    assert kept(ctx) == []
    goalresume.keep(ctx, item["id"], PI, "Continue.", goal, None, LATER)
    assert len(kept(ctx)) == 1


def test_auto_approve_takes_the_reply_of_a_session_that_its_listing_shows_running(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, auto=True, session=dataclasses.replace(PI, status="running"))
    assert deck.sent == [VENDOR_REPLY] and get_item(ctx.db, item["id"])["state"] == "answered"


# A hold whose agent asks for its approval word for word: the hold's item stays, and Approve sends those words.

HOLD_ASKS = "pi-warden held the clean. Please reply:\n\n> I approve running `git clean -fd`."
HELD_HERE = [header(), paused(), user("Clean the scratch."), hold.calls(hold.call()), hold.held(), hold.says(HOLD_ASKS)]


def test_a_holds_approve_sends_the_agents_own_reply_and_the_goal_is_resumed_after_its_turn(tmp_path):
    ctx, deck, poll = made(tmp_path, HELD_HERE)
    item = get_item(ctx.db, native_id(SID, HOLD_CALL + "c1"))
    assert poll is None and is_hold(item) and item["risk"]["level"] == "protected"
    assert sent_by(item["options"][0]["description"]) == "I approve running `git clean -fd`."
    answer(ctx, item, "1")
    assert deck.sent == ["I approve running `git clean -fd`."] and receipt(ctx)["state"] == "recorded"
    tick(ctx)
    assert deck.sent[-1] == RESUME and kept(ctx) == []


def test_his_own_words_to_a_hold_are_followed_and_an_approve_that_the_record_never_showed_is_not(tmp_path):
    ctx, deck, _ = made(tmp_path, HELD_HERE)
    held.reply(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c1")), "Yes, but only there.")
    tick(ctx)
    assert deck.sent == ["Yes, but only there.", RESUME]
    ctx, deck, _ = made(tmp_path / "lost", HELD_HERE)
    deck.on_send = lambda text: None
    answer(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c1")), "1")
    assert receipt(ctx)["state"] == "uncertain" and kept(ctx) == []


def test_a_holds_approve_never_sends_a_reply_that_declines(tmp_path):
    asks_no = "pi-warden held the clean. Please reply:\n\n> No, I do not approve running it."
    ctx, deck, _ = made(tmp_path, [*HELD_HERE[:-1], hold.says(asks_no)])
    answer(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c1")), "1")
    assert deck.sent == ["Yes, approved: go ahead and run the held bash call exactly as it was."]


def test_a_holds_decline_is_followed_too(tmp_path):
    """He answered (John's J271; CC-247)."""
    ctx, deck, _ = made(tmp_path, HELD_HERE)
    answer(ctx, get_item(ctx.db, native_id(SID, HOLD_CALL + "c1")), "2")
    assert [(one["after"], one["seen"] is not None) for one in kept(ctx)] == [("No. Leave that call unrun.", True)]
    tick(ctx)
    assert deck.sent == ["No. Leave that call unrun.", RESUME] and kept(ctx) == []


# The reply to an answer of the agent's own ask is the agent's turn as any other: a report makes no row of its own.

def test_an_answer_to_the_agents_own_ask_is_no_write_of_his(tmp_path):
    assert not johns_write(SEND_OP) and not johns_write(WARDEN_OP) and johns_write("message")
    ctx, deck, item = made(tmp_path, VENDOR)
    answer(ctx, item, "1")
    (row,) = held.sends(ctx)
    assert answers_john(ctx.db, {"id": f"chat:{SID}"}, "reply:send:" + row["send_id"]) is False


# Which messages make a poll: the readers say which messages suggest replies, the engine which of those asks.

ASKS = Suggested(REPLY_CALL + "m1", asks.T0 - 30, VENDOR_HASH, (VENDOR_REPLY,), "pi")
POLL = native_id(SID, ASKS.call_id)
DECLARED = "ask:2b3b5c56de34"


def suggests(asked=ASKS, **changed):
    return Reading("pending", dataclasses.replace(asked, **changed))


def acted(ctx, act):
    """His act on the poll, as the store then holds it: Stay blocked's answer, Mark read, or Not a question."""
    from agent_inbox.api.writes import _mark_read
    from agent_inbox.lifecycle import close
    from agent_inbox.store import put_item
    item, now = get_item(ctx.db, POLL), ctx.clock.now()
    if act == "stay":
        put_item(ctx.db, close(item, "answered", "answered", now, ctx.cfg.tz, key="2", secs=1), now, ctx.tag_key)
    else:
        _mark_read(ctx, item, "d1", now, noise=act == "noise")


def test_the_poll_of_a_message_is_its_sessions_one_row(tmp_path):
    ctx, engine = asks.engine_of(tmp_path)
    asks.talk(ctx, engine, asks.T0)
    assert asks.state_of(ctx, asks.CHAT) == ("open", "rest", None)
    asks.talk(ctx, engine, asks.T0 + 5, suggests())
    assert asks.state_of(ctx, POLL) == ("open", "blocking", None)
    assert asks.state_of(ctx, asks.CHAT) == ("resolved_elsewhere", None, "superseded")


def test_a_message_that_asks_for_the_resume_on_its_way_is_no_poll_and_no_chat_row_until_that_has_failed(
        tmp_path, monkeypatch):
    ctx, engine = asks.engine_of(tmp_path)
    ctx.pinative.goals = lambda: {SID: types.SimpleNamespace(state="paused", since=None)}
    standing = [SID]
    monkeypatch.setattr(goalresume, "on_its_way", lambda db, session_id: session_id in standing)
    asks.talk(ctx, engine, asks.T0)
    assert asks.state_of(ctx, asks.CHAT) == ("open", "rest", None)
    for dt in (5, 10, asks.QUIET + 20):
        asks.talk(ctx, engine, asks.T0 + dt, suggests(replies=(RESUME,)))
        assert asks.state_of(ctx, POLL) is None
        assert asks.state_of(ctx, asks.CHAT) == ("resolved_elsewhere", None, "superseded")
        assert engine._pending(SID) is None and engine._warden_holds(SID)  # as for a poll that he acted on
    standing.clear()
    asks.talk(ctx, engine, asks.T0 + asks.QUIET + 25, suggests(replies=(RESUME,)))
    assert asks.state_of(ctx, POLL) == ("open", "blocking", None)


def test_a_message_older_than_a_day_when_first_seen_makes_no_poll_and_its_chat_stays(tmp_path):
    ctx, engine = asks.engine_of(tmp_path)
    asks.talk(ctx, engine, asks.T0)
    for dt in (5, 10, asks.QUIET + 20):
        asks.talk(ctx, engine, asks.T0 + dt, suggests(asked_at=asks.T0 - FRESH_S - 1))
    assert asks.state_of(ctx, POLL) is None and asks.state_of(ctx, asks.CHAT) == ("open", "rest", None)
    at = asks.T0 + asks.QUIET + 25  # a newer message, a day old to the second
    asks.talk(ctx, engine, at, suggests(call_id=REPLY_CALL + "m2", asked_at=at - FRESH_S))
    assert asks.state_of(ctx, native_id(SID, REPLY_CALL + "m2")) == ("open", "blocking", None)


def test_a_poll_made_is_kept_however_old_its_message_grows(tmp_path):
    ctx, engine = asks.engine_of(tmp_path)
    asks.tick(ctx, engine, asks.T0, suggests())
    asks.tick(ctx, engine, asks.T0 + FRESH_S + 60, suggests())
    assert asks.state_of(ctx, POLL) == ("open", "blocking", None)


@pytest.mark.parametrize("declared", [{"stream": "blocking"}, {"state": "sending"}])
def test_no_poll_stands_beside_a_question_that_the_agent_declared(tmp_path, declared):
    ctx, engine = asks.engine_of(tmp_path)
    session_item(ctx, DECLARED, "poll", "declared", SID, asks.SINCE, **declared)
    asks.tick(ctx, engine, asks.T0, suggests())
    assert asks.state_of(ctx, POLL) is None and not engine._warden_holds(SID) and engine._pending(SID) is None


def test_a_poll_gives_way_to_a_question_that_the_agent_declares_after_it_and_never_comes_back(tmp_path):
    from agent_inbox.lifecycle import close
    from agent_inbox.store import put_item
    ctx, engine = asks.engine_of(tmp_path)
    asks.tick(ctx, engine, asks.T0, suggests())
    session_item(ctx, DECLARED, "poll", "declared", SID, asks.SINCE, stream="blocking")
    asks.tick(ctx, engine, asks.T0 + 5, suggests())
    assert asks.state_of(ctx, POLL) == ("resolved_elsewhere", None, "superseded")
    declared = get_item(ctx.db, DECLARED)
    put_item(ctx.db, close(declared, "answered", "answered", asks.T0 + 6, ctx.cfg.tz, key="1", secs=1), asks.T0 + 6,
             ctx.tag_key)  # answered: until the record shows his answer, the message is still the newest
    asks.tick(ctx, engine, asks.T0 + 10, suggests())
    assert asks.state_of(ctx, POLL) == ("resolved_elsewhere", None, "superseded")


def test_a_session_seen_halted_ends_its_poll_as_any_calls_and_its_chat_is_kept_out_no_more(tmp_path):
    ctx, engine = asks.engine_of(tmp_path)
    asks.tick(ctx, engine, asks.T0, suggests())
    asks.tick(ctx, engine, asks.T0 + 5, None, sessions=asks.STOPPED)
    assert asks.state_of(ctx, POLL) == ("resolved_elsewhere", None, "session_ended")
    for dt in (10, 15, asks.AFTER + 10):
        asks.tick(ctx, engine, asks.T0 + dt, suggests(), sessions=asks.RESUMED)
    assert asks.state_of(ctx, POLL)[2] == "session_ended" and not engine._warden_holds(SID)


@pytest.mark.parametrize("act", ["stay", "read", "noise"])
def test_nor_once_the_session_was_stopped_and_started(tmp_path, act):
    ctx, engine = asks.engine_of(tmp_path)
    asks.talk(ctx, engine, asks.T0)
    asks.talk(ctx, engine, asks.T0 + 5, suggests())
    acted(ctx, act)
    asks.tick(ctx, engine, asks.T0 + 10, None, sessions=asks.STOPPED)
    since = asks.head(ctx)
    for dt in (15, asks.QUIET + 20, 1800 + 60):
        asks.talk(ctx, engine, asks.T0 + dt, suggests())
    assert asks.chat_events(ctx, since) == [] and engine._acted_on(SID)


@pytest.mark.parametrize("act", ["stay", "read", "noise"])
def test_after_any_act_of_his_on_the_poll_nothing_comes_back_for_its_message(tmp_path, act):
    ctx, engine = asks.engine_of(tmp_path)
    asks.talk(ctx, engine, asks.T0)
    asks.talk(ctx, engine, asks.T0 + 5, suggests())
    acted(ctx, act)
    since = asks.head(ctx)
    # past the return of a question marked read (30 minutes) and of a chat (4 hours)
    for dt in (10, asks.QUIET + 20, 1800 + 60, 4 * 3600 + 60, 4 * 3600 + 120):
        asks.talk(ctx, engine, asks.T0 + dt, suggests())
    assert get_item(ctx.db, POLL)["stream"] is None and asks.chat_events(ctx, since) == []
    assert engine._pending(SID) is None and engine._acted_on(SID)
    newer = suggests(call_id=REPLY_CALL + "m2", asked_at=asks.T0 + 4 * 3600)  # a newer message makes its own
    asks.talk(ctx, engine, asks.T0 + 4 * 3600 + 180, newer)
    assert asks.state_of(ctx, native_id(SID, REPLY_CALL + "m2")) == ("open", "blocking", None)


# A Claude session (J265: every kind the gateway reads as a chat): the reply alone, and no /goal-resume.

class ClaudeSession:
    """A Claude session at its prompt after a turn that suggests a reply: its transcript, a real file of the test's,
    and agent-deck's send to it, which writes the text that it was given as the user's prompt, as Claude Code does."""

    def __init__(self, root, entries):
        from tests import test_claudenative as claude
        self.claude, self.root, self.entries, self.sent, self.calls = claude, root, list(entries), [], []
        self.path = self.save()

    def save(self):
        return self.claude.write(self.root, self.entries)

    async def local(self, argv, *, timeout, env=None, quiet=False):
        from agent_inbox.readers.run import TextResult
        self.calls.append((list(argv), None))
        return TextResult(0, "", False)

    async def run(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        from agent_inbox.readers.run import RunResult
        self.calls.append((list(argv), stdin))
        words = [word for word in argv[1:] if not word.startswith("-")]
        assert words[-3:-1] == ["session", "send"], argv
        self.sent.append(stdin)
        self.entries.append(self.claude.prompt(stdin))
        self.save()
        return RunResult(0, {"success": True, "session_id": SID, "message": "(echoed)", "tagged": False,
                             "delivery": "verified", "submitted": True, "confirmation": "seen", "transport": "tmux"},
                         1, "", False)


def test_a_claude_sessions_reply_goes_alone_and_no_goal_resume_follows(tmp_path):
    from agent_inbox.engine import Engine
    from agent_inbox.readers.pinative import PiNative
    from tests import test_claudenative as claude
    from tests.fakes import FakeSources
    from tests.helpers import CTX_NOW, enrol, make_ctx
    from tests.limitmenus import session_of
    from tests.test_native_answer import Catalog
    ctx = make_ctx(tmp_path / "state")
    deck = ClaudeSession(tmp_path / "claude", [claude.prompt("Go on."),
                                               claude.asst(claude.text(J265), mid="msg_9", stop="end_turn")])
    session = session_of(deck)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={session.id: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    item = get_item(ctx.db, native_id(session.id, REPLY_CALL + "msg_9"))
    assert is_suggested(item) and [one["label"] for one in item["options"]] == ["Send: " + J265_REPLY, STAY]
    status, _ = answer(ctx, item, "1", again=False)
    assert status == 202 and deck.sent == [J265_REPLY] and receipt(ctx)["state"] == "recorded", receipt(ctx)
    tick(ctx)
    assert deck.sent == [J265_REPLY] and kept(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["text"].startswith("Answered 1")


# A Codex session: the reply alone, confirmed by the user's message as Codex writes it, and no /goal-resume.

class CodexSession:
    """A Codex session at its composer after a turn that suggests a reply: its rollout, a real file of the test's,
    which the reader finds held open by the session's own process (`tests.codexboxes.CodexPane`), and agent-deck's
    send to it, which writes what it was given as Codex 0.179.0 writes a message typed at its composer, and the turn
    after it (`tests.test_suggested.typed_codex`)."""

    def __init__(self, root):
        from tests.codexboxes import COMPOSER, CodexPane
        from tests.codexrecords import meta, started
        from tests.test_suggested import completed
        self.pane, self.composer, self.sent = CodexPane(root), COMPOSER, []
        self.pane.record = [meta(), started("turn-7"), completed(J265)]
        self.pane.save()

    async def local(self, argv, *, timeout, env=None, quiet=False):
        from agent_inbox.readers.run import TextResult
        if quiet:  # the reader's own look at the session's process
            return await self.pane.local(argv, timeout=timeout, env=env, quiet=quiet)
        return TextResult(0, "\n".join([f"0 0 {self.pane.pane}", *self.composer]) + "\n", False)

    async def run(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        from agent_inbox.readers.run import RunResult
        from tests.codexrecords import complete, started
        from tests.test_suggested import typed_codex
        words = [word for word in argv[1:] if not word.startswith("-")]
        if words[-3:-1] == ["session", "output"]:  # the own way's baseline: the session's last response
            return RunResult(0, {"success": True, "content": J265, "content_version": f"v{len(self.sent)}",
                                 "timestamp": "2026-12-06T21:03:02Z"}, 1, "", False)
        assert words[-3:-1] == ["session", "send"], argv
        self.sent.append(stdin)
        self.pane.record += [started("turn-8"), *typed_codex(stdin), complete("turn-8")]
        self.pane.save()
        return RunResult(0, {"success": True, "session_id": SID, "message": "(echoed)", "tagged": False,
                             "delivery": "verified", "submitted": True, "confirmation": "seen", "transport": "tmux"},
                         1, "", False)


def test_a_codex_sessions_reply_goes_alone_and_its_record_confirms_it(tmp_path):
    from agent_inbox.engine import Engine
    from agent_inbox.readers.codexnative import CodexRecords
    from agent_inbox.readers.pinative import PiNative
    from tests.fakes import FakeSources
    from tests.helpers import CTX_NOW, enrol, make_ctx
    from tests.test_native_answer import Catalog
    from tests.test_piasks import PI
    ctx = make_ctx(tmp_path / "state")
    deck = CodexSession(tmp_path / "codex")
    session = dataclasses.replace(PI, tool="codex", title="codex-work")
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = deck.local, deck.run
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(), codex=CodexRecords((tmp_path / "none",)))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    item = get_item(ctx.db, native_id(SID, REPLY_CALL + "turn-7"))
    assert is_suggested(item) and [one["label"] for one in item["options"]] == ["Send: " + J265_REPLY, STAY]
    status, _ = answer(ctx, item, "1", again=False)
    assert status == 202 and deck.sent == [J265_REPLY] and receipt(ctx)["state"] == "recorded", receipt(ctx)
    tick(ctx)
    assert deck.sent == [J265_REPLY]  # and no /goal-resume
    assert get_item(ctx.db, item["id"])["reason"]["text"].startswith("Answered 1 ")
