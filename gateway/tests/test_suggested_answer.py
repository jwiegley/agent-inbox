"""CC-234 (John's J264 and J265): the poll of a message's suggested replies, end to end on the gateway: the item that
the engine makes of a Pi session's record, Stay blocked, a reply's tap, his own words, the record's confirmation, and
then `/goal-resume`, kept as a message of the session's chat that waits for the reply's turn to end and goes once
(`executors.turnwait`). The session's file is a real file of the test's; agent-deck is scripted, and writes what it is
given to the file as Pi does: a reply as the user's message, and `/goal-resume` as nothing of the user's, the goal's
continuation event alone."""
import asyncio
import dataclasses
import json

import pytest

from agent_inbox.executors import ownsubmit, turnwait
from agent_inbox.executors.discussion import app_event, stored_message, turn_key
from agent_inbox.piasks import FRESH_S
from agent_inbox.readers.pinative import Reading
from agent_inbox.receipts import GATEWAY_DEVICE
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.suggestedask import RULE, STAY, THEN_RESUME, is_suggested, only_reply
from agent_inbox.store import get_item
from agent_inbox.suggested import REPLY_CALL, SEND_OP, Suggested
from tests import test_piasks as asks
from tests import test_warden_answer as held
from tests.helpers import run, session_item
from tests.test_goal_state import GOAL, live
from tests.test_native_answer import answer, receipt
from tests.test_piasks import SID
from tests.test_pinative import entry, header, user
from tests.test_suggested import J265, J265_REPLY, VENDOR_HASH, VENDOR_REPLY, said_pi

@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    """No settle, and no wait between the record's reads: the steer hold's, and the waiting message's own."""
    from agent_inbox.executors import conductor, native
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)
    monkeypatch.setattr(turnwait, "RESUME_EVERY_S", 0)
    monkeypatch.setattr(turnwait, "RESUME_CONFIRM_S", 0.2)


def paused():
    return live(f"[PI GOAL PAUSED goalId={GOAL}]\nThe goal is paused.")


def resumed():
    """pi-goal-x's continuation event of a `/goal-resume`, the goal `active` (`readers.goalstate`)."""
    return {"type": "custom_message", "customType": "pi-goal-event", "id": "ev000001", "parentId": None,
            "timestamp": "2026-11-30T02:20:00.000Z", "content": "Continue.", "display": False,
            "details": {"goalId": GOAL, "status": "active"}}


class Session(held.Held):
    """The scripted session: a reply typed is the user's message, and the turn that it begins ends at once in the
    assistant's message `ends` (None leaves it running); `/goal-resume` writes the goal's continuation event and no
    message of the user's, as pi-goal-x's command does."""

    def __init__(self, root, entries, *, ends="Updated the hash; the build passes."):
        super().__init__(root, entries)
        self.ends = ends
        self.on_send = self.taken

    def taken(self, text):
        if text == "/goal-resume":
            self.entries.append(resumed())
            return
        self.entries.append(held.typed(text))
        if self.ends is not None:
            self.entries.append(said_pi(self.ends))


def made(tmp_path, entries, **kept):
    """`(ctx, deck, item)`: the steer hold's harness, its session scripted as `Session`."""
    real = held.Held
    held.Held = lambda root, entries, far=False: Session(root, entries, **kept)
    try:
        ctx, deck, _ = held.made(tmp_path, entries=entries)
    finally:
        held.Held = real
    asking = entries[-1]
    return ctx, deck, get_item(ctx.db, native_id(SID, REPLY_CALL + asking["id"]))


def tick(ctx):
    """One round of the reader and the engine, and the tries that the waiting messages' step begins, awaited."""
    async def go():
        await ctx.pinative.refresh_local()
        await ctx.engine.tick()  # which begins the tries (`turnwait.due`)
        await asyncio.gather(*list(turnwait._TASKS.values()))
    run(go())


def waiting(ctx):
    """The messages that the gateway keeps in John's name, each its text and its delivery's state and line."""
    rows = ctx.db.execute("SELECT answer_id, payload FROM answers WHERE device_id = ? AND op = 'message'",
                          (GATEWAY_DEVICE,)).fetchall()
    found = []
    for row in rows:
        message = stored_message(ctx.db, turn_key(app_event(GATEWAY_DEVICE, row["answer_id"])))
        found.append((message["text"], message["delivery"]["state"], message["delivery"]["line"],
                      json.loads(row["payload"]).get("said")))
    return found


VENDOR = [header(), paused(), user("Why are you blocked?"), said_pi(VENDOR_HASH)]


# The item.

def test_the_real_message_is_a_poll_of_its_one_reply_and_stay_blocked(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    assert is_suggested(item) and item["kind"] == "poll" and item["state"] == "open" and item["stream"] is not None
    assert item["ask"] == "Send the reply that the agent asks for?"
    assert [(one["key"], one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("1", "Send: " + VENDOR_REPLY, THEN_RESUME, True), ("2", STAY, "Sends nothing.", True)]
    assert item["command"] == {"text": VENDOR_REPLY, "warning": None, "clipped": False}
    assert item["context"] == VENDOR_HASH and item["context_format"] == "markdown"
    assert item["risk"] == {"level": "risky", "rule": RULE, "context_word": None}
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert only_reply(item) == "1" and ownsubmit.approve_only(item) == "1"
    # The poll is the row of the message: the session's chat stays out while it stands, and the session, at its
    # prompt, takes his messages meanwhile
    assert ctx.engine._pending(SID)[0] == item["id"] and ctx.engine._warden_holds(SID)
    from agent_inbox.executors import conductor
    assert conductor.asking(ctx.pinative.readings(), SID) is False


def test_his_example_of_j265_is_protected_by_its_own_words_and_auto_approve_needs_the_second_box(tmp_path):
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), said_pi(J265)])
    assert [one["label"] for one in item["options"]] == ["Send: " + J265_REPLY, STAY]
    assert item["risk"]["level"] == "protected" and item["risk"]["rule"] == "vocab:push"
    assert ownsubmit.approve_only(item) is None and ownsubmit.approve_only(item, protected=True) == "1"


def test_two_suggested_replies_are_two_options_and_never_auto_approved(tmp_path):
    two = "Pi Warden held the push.\n\nTo approve, reply: \"Approve the push.\"\nTo decline, reply: \"Do not push.\""
    ctx, deck, item = made(tmp_path, [header(), user("Go on."), said_pi(two)])
    assert [one["label"] for one in item["options"]] == ["Send: Approve the push.", "Send: Do not push.", STAY]
    assert item["ask"] == "Send one of the replies that the agent suggests?" and item["command"] is None
    assert only_reply(item) is None
    assert ownsubmit.approve_only(item) is None and ownsubmit.approve_only(item, protected=True) is None


def test_a_message_with_a_quote_and_no_instruction_makes_no_poll(tmp_path):
    ctx, deck, _ = made(tmp_path, [header(), user("Go on."), said_pi("The guard said \"Approve it\".")])
    assert not [row for row in ctx.db.execute("SELECT id FROM items WHERE id LIKE 'page:%'")]


# Stay blocked.

def test_stay_blocked_sends_nothing_and_nothing_comes_back(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = answer(ctx, item, "2")
    assert status == 202 and deck.sent == [] and receipt(ctx)["state"] == "applied"
    assert receipt(ctx)["text"] == "\u2713 Nothing sent"
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"]) == ("answered", None)
    assert stored["reason"]["text"].startswith("Answered 2 ")
    # the record still shows the message: no question of the session's stands, and its chat stays out
    assert ctx.engine._pending(SID) is None and ctx.engine._acted_on(SID)
    tick(ctx)
    assert get_item(ctx.db, item["id"])["state"] == "answered" and waiting(ctx) == []


# A reply, then /goal-resume.

def test_a_reply_goes_once_and_goal_resume_follows_its_turns_end(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = answer(ctx, item, "1")
    assert status == 202 and deck.sent == [VENDOR_REPLY] and receipt(ctx)["state"] == "recorded"
    stored = get_item(ctx.db, item["id"])
    assert stored["state"] == "answered" and stored["reason"]["text"].startswith("Answered 1 ")
    (row,) = held.sends(ctx)
    assert (row["op"], row["item_id"], row["prompt"]) == (SEND_OP, item["id"], VENDOR_REPLY)
    assert waiting(ctx) == [("/goal-resume", "waiting", "Waits for the session\u2019s turn to end", None)]
    tick(ctx)  # the reply's turn has ended, nothing asked, the goal paused: it goes, and the record shows it taken
    assert deck.sent == [VENDOR_REPLY, "/goal-resume"]
    assert waiting(ctx) == [("/goal-resume", "sent", "Sent; the session took it", "resumed")]
    assert get_item(ctx.db, item["id"])["reason"]["text"].endswith("; then /goal-resume")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, "/goal-resume"]  # once


def test_goal_resume_waits_while_the_replys_turn_runs(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, ends=None)
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and waiting(ctx)[0][1] == "waiting"
    deck.entries.append(said_pi("Updated the hash."))
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY, "/goal-resume"]


def test_a_question_that_comes_first_stops_goal_resume_and_the_item_says_so(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, ends="Pi Warden held it again.\n\nPlease reply:\n\n> Approve it again.")
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]
    assert waiting(ctx) == [("/goal-resume", "refused", "Not sent: a question came first", "question")]
    assert get_item(ctx.db, item["id"])["reason"]["text"].endswith("; /goal-resume not sent: a question came first")


def test_a_message_of_his_after_the_reply_stops_goal_resume(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, ends=None)
    answer(ctx, item, "1")
    deck.entries += [held.typed("Stop there."), said_pi("Stopped.")]
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and waiting(ctx)[0][1:] == ("refused", "Not sent: the session went on",
                                                                    "went_on")


def test_a_session_with_no_paused_goal_gets_the_reply_alone_and_the_item_says_so(tmp_path):
    ctx, deck, item = made(tmp_path, [header(), user("Why are you blocked?"), said_pi(VENDOR_HASH)])
    answer(ctx, item, "1")
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and waiting(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["text"].endswith("; no goal was paused: the reply alone")


def test_a_goal_resumed_meanwhile_stops_goal_resume(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, ends=None)
    answer(ctx, item, "1")
    deck.entries += [resumed(), said_pi("Updated the hash.")]
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY] and waiting(ctx)[0][3] == "not_paused"


def test_his_own_words_go_and_goal_resume_follows_them(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, _ = held.reply(ctx, item, "Approve it, and then stop.")
    assert status == 202 and deck.sent == ["Approve it, and then stop."]
    tick(ctx)
    assert deck.sent == ["Approve it, and then stop.", "/goal-resume"]


@pytest.mark.parametrize("words", ["/goal-resume", "!git push"])
def test_his_own_words_that_read_as_a_command_are_refused(tmp_path, words):
    ctx, deck, item = made(tmp_path, VENDOR)
    status, body = held.reply(ctx, item, words)
    assert status == 422 and body["error"]["code"] == "command_reply" and deck.sent == []


def test_a_reply_whose_message_changed_before_it_went_sends_nothing(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR)
    deck.entries.append(user("Never mind."))
    deck.save()
    answer(ctx, item, "1")
    assert deck.sent == [] and waiting(ctx) == []
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered_in_pane"


def test_a_wait_cut_off_by_a_restart_is_never_sent_twice(tmp_path):
    ctx, deck, item = made(tmp_path, VENDOR, ends=None)
    answer(ctx, item, "1")
    (text, state, _, _), = waiting(ctx)
    row = ctx.db.execute("SELECT answer_id FROM answers WHERE device_id = ? AND op = 'message'",
                         (GATEWAY_DEVICE,)).fetchone()
    key = turn_key(app_event(GATEWAY_DEVICE, row["answer_id"]))
    message = stored_message(ctx.db, key)
    from agent_inbox.executors.discussion import delivery, record_delivery
    from agent_inbox.store import put_message
    gone = {**message, "delivery": {**delivery("held_uncertain", "Held: input may have landed; check the session")}}
    put_message(ctx.db, gone, ctx.clock.now(), key, False)  # its send cut off, and settled from its row
    record_delivery(ctx.db, GATEWAY_DEVICE, row["answer_id"], gone["delivery"], None, ctx.clock.now())
    deck.entries.append(said_pi("Updated the hash."))
    deck.save()
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]  # never typed again
    stored = get_item(ctx.db, item["id"])
    assert stored["reason"]["code"] == "not_done"
    assert stored["reason"]["text"].startswith("Not done: /goal-resume was typed and the session shows no resume")


def test_a_wait_that_outlives_its_bound_stops_as_a_failure(tmp_path, monkeypatch):
    ctx, deck, item = made(tmp_path, VENDOR, ends=None)
    answer(ctx, item, "1")
    monkeypatch.setattr(turnwait, "WAIT_MOST_S", -1.0)
    tick(ctx)
    assert deck.sent == [VENDOR_REPLY]
    assert waiting(ctx)[0][1:] == ("refused", "Not sent: the turn did not end within six hours", "expired")
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "not_done"


def test_auto_approve_sends_the_one_reply_at_its_level(tmp_path):
    from agent_inbox import settings
    ctx, deck, item = made(tmp_path, VENDOR)
    assert ownsubmit.approving(ctx.db, item) is settings.auto_approve_on(ctx.db)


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


def test_a_session_that_stops_and_starts_again_keeps_the_poll_of_its_message(tmp_path):
    ctx, engine = asks.engine_of(tmp_path)
    asks.tick(ctx, engine, asks.T0, suggests())
    asks.tick(ctx, engine, asks.T0 + 5, None, sessions=asks.STOPPED)
    for dt in (10, 15, asks.AFTER + 10):
        asks.tick(ctx, engine, asks.T0 + dt, suggests(), sessions=asks.RESUMED)
    assert asks.state_of(ctx, POLL) == ("open", "blocking", None)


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
    ctx.switches.pause_path("conductor", "router_drift", CTX_NOW)  # as with no approved copy: the own way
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
    assert item["options"][0]["description"] is None  # no /goal-resume for a Claude session
    status, _ = answer(ctx, item, "1", again=False)
    assert status == 202 and deck.sent == [J265_REPLY] and receipt(ctx)["state"] == "recorded", receipt(ctx)
    tick(ctx)
    assert deck.sent == [J265_REPLY] and waiting(ctx) == []
    reason = get_item(ctx.db, item["id"])["reason"]["text"]
    assert reason.startswith("Answered 1 ") and ";" not in reason
