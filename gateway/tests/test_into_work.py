"""John's words go into a Pi session that works at once, and are not refused for the work (CC-235; his J269 of
2026-12-22): the gateway puts them into Pi's own editor, only while that takes the keys and is empty, enters them only
where it saw them whole, and says that they went only by the session's record. The record is a real file of the test's,
read by the gateway's own readers; the pane is `tests.pipanes`, and agent-deck, which none of this may call, is
counted."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.context import SendPolls
from agent_inbox.executors import conductor, native
from agent_inbox.executors.conductor import match_replies, prompts_of, send, turn_of
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP
from agent_inbox.store import get_item, get_messages
from agent_inbox.suggested import RESUME, SEND_OP as SUGGESTED_OP
from tests.helpers import client_for, enrol, run, settled, signed
from tests.pipanes import PiEditor
from tests.test_conductor_route import NOW
from tests.test_own_way import UNVERIFIED, pi_ctx, sends, typing
from tests.test_piasks import SID
from tests.test_pinative import ask, assistant, entry, user
from tests.test_suggested import goal_call
from tests.test_suggested_answer import paused
from tests.test_warden_reading import call, calls, held, ran, says

WORDS = "Please also check the second page."
ASKED = user("Clean the tree.")
CHAT = f"chat:{SID}"
QUEUED, HELD = "Queued; the session is working", "Held: input may have landed; check the session"
DIALOG = ["", " warden: allow this bash call?", "", " \u2192 Yes", "   No", "", " enter select"]
ABORTED = entry({"role": "assistant", "content": [], "stopReason": "aborted"})
RESUMED = {"type": "custom_message", "customType": "pi-goal-event", "id": "ev01", "content": "Continue.",
           "timestamp": "2026-11-30T02:10:09.000Z", "details": {"goalId": "g", "status": "active"}}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


class Work:
    """A Pi session whose record ends with `entries`, its pane an editor (`pane`), listed as `status`."""

    def __init__(self, tmp_path, *entries, status="running", working=True, far=False):
        self.ctx, self.session, self.record = pi_ctx(tmp_path, status=status)
        self.entries, self.pane, self.listed_at, self.away = list(entries), PiEditor(working=working), float(NOW), False
        self.unread = ()  # the readings of another host's record that fail: its `tail`, its `end`, or `on` from a place
        self.record(*self.entries)
        typing(self.ctx, self.record, UNVERIFIED)
        self.deck, self.ctx.run_text = self.ctx.run, self.pane.local
        if far:
            self.session = dataclasses.replace(self.session, host="clio", remote="clio")
            self.ctx.catalog.listed[SID] = self.session
            self.ctx.run = self.far
        self.ctx.catalog.hosts = lambda: {host: HostState(True, 0.0, self.listed_at) for host in ("hera", "clio")}

    async def far(self, argv, *, stdin=None, **more):
        """The commands of another host: its record's by the reader's script, whose answer is made here, and the
        pane's."""
        if self.away:
            return conductor.RunResult(255, None, 0, "", False)
        if stdin != pinative.REMOTE_SCRIPT:
            return await self.pane.remote(argv, stdin=stdin, **more)
        path = next((self.ctx.pinative.roots[0] / SID).iterdir())
        raw, words = path.read_bytes(), argv[argv.index("--") + 1:]
        at = words[0].partition(":+")[2] if ":+" in words[0] else None
        if ("tail" if at is None else "on" if at else "end") in self.unread:
            return conductor.RunResult(255, None, 0, "", False)
        self.reads = getattr(self, "reads", 0) + 1
        part = {"file": [path.name, ""], "size": len(raw)}
        if at is None:
            lines = raw.decode().splitlines()
            part.update(state="read", head=[lines[0], ""], tail=[*lines[1:], ""])
        else:
            start = int(at) if at.isdigit() else len(raw)
            part.update(state="from", next=len(raw), lines=[*raw[start:].decode().splitlines(), ""])
        return conductor.RunResult(0, {SID: part}, 1, "", False)

    def gain(self, *entries):
        self.entries += entries
        self.record(*self.entries)

    def restarted(self):
        """The gateway started again over the same store: a new reader, and nothing of what the process kept."""
        self.ctx.pinative, self.ctx.polls = pinative.PiNative(self.ctx, roots=self.ctx.pinative.roots), SendPolls()
        for kept in (conductor._OWN_POLLED, conductor._LATE_POLLED, conductor._POLL_FAILED):
            kept.clear()

    def send(self, text=WORDS, op="message"):
        item = "stq:Q-1" if op == "answer" else None
        got = run(send(self.ctx, self.session, text, chat_id=CHAT, op=op, item_id=item))
        return got["state"], got["code"]

    def john(self, text=WORDS, *, park=False):
        """His message from the session's chat screen, or, with `park`, by a link of the Inbox that puts the chat
        away, its hold fallen due and its send ended."""
        self.device = getattr(self, "device", None) or enrol(self.ctx)

        async def go():
            async with client_for(build_app(self.ctx)) as client:
                post = lambda path, body: signed(client, "POST", path, body=json.dumps(body).encode(), scalar=1,
                                                 keyid=self.device + ".sig", created=int(self.ctx.clock.now()))
                assert (await post("/v1/chats", {"session": SID})).status == 200
                message = str(uuid.uuid4())
                got = await post(f"/v1/chats/{CHAT}/messages", {
                    "message_id": message, "text": text, "as_command": text.startswith(("/", "!")), "confirm": None,
                    "hold_ms": 0, **({"park": True, "shown_message_id": None} if park else {})})
                assert got.status == 202, await got.text()
                await settled(self.ctx, self.device, message)
        run(go())
        return self.said(text)

    def said(self, text=WORDS):
        """The state and the line of his message `text`."""
        messages, _ = get_messages(self.ctx.db, CHAT, None, 100)
        (one,) = [one for one in messages if one["from"] == "john" and one["text"] == text]
        return one["delivery"]["state"], one["delivery"]["line"]

    def agent(self):
        return [one["text"] for one in get_messages(self.ctx.db, CHAT, None, 100)[0] if one["from"] == "agent"]

    def chat(self):
        chat = get_item(self.ctx.db, CHAT)
        return chat["state"], chat["stream"] is not None, chat["chat"]["turn"]

    def tick(self, seconds=5.0, status=None, listed=True):
        """`seconds` on, one round of the replies, the session listed anew just before it, as `status` where given."""
        self.ctx.clock.advance(seconds)
        if status is not None:
            self.ctx.catalog.listed[SID] = dataclasses.replace(self.ctx.catalog.listed[SID], status=status)
        if listed:
            self.listed_at = self.ctx.clock.now() - 0.5
        return run(match_replies(self.ctx, self.ctx.clock.now()))

    def row(self):
        return self.ctx.db.execute("SELECT * FROM conductor_sends ORDER BY rowid DESC LIMIT 1").fetchone()

    def deck_calls(self):
        return sends(self.ctx)


# It goes at once.

@pytest.mark.parametrize("entries, status", [
    ((ASKED, calls(call("c1"))), "running"),                         # a command at work
    ((ASKED, calls(call("c1"))), "waiting"),                         # the listing behind its record
    ((ASKED,), "running"),                                           # the model still answering
    ((ASKED, calls(call("c1")), ran("c1")), "running")])
def test_his_words_go_into_the_work_at_once_and_read_queued_until_they_are_answered(tmp_path, entries, status):
    work = Work(tmp_path, *entries, status=status)
    assert work.john() == ("sent", QUEUED)
    assert work.pane.entered == [WORDS] and work.pane.did == ["look", "paste", "look", "enter", "look"]
    assert work.deck_calls() == [] and work.chat()[2] == "agent"     # agent-deck, which would type blind, never
    work.gain(ran("c1") if entries[-1]["message"]["role"] == "assistant" else calls(call("c1")))
    assert work.tick() == 0 and work.said() == ("sent", QUEUED) and conductor.words_wait(work.ctx.db, SID)
    work.gain(user(WORDS), calls(call("c2")), ran("c2"))
    assert work.tick() == 0 and json.loads(work.row()["baseline"])["watch"]["seen"] is not None
    assert not conductor.words_wait(work.ctx.db, SID)                # taken, though not answered yet
    work.gain(says("Both pages are in order."))
    assert work.tick() == 1 and work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


@pytest.mark.parametrize("op, text", [("message", WORDS), ("resend", WORDS), ("message", RESUME),
                                      ("message", "/goal-status")])
def test_what_goes_into_the_work(tmp_path, op, text):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    assert work.send(text, op)[0] != "refused" and work.pane.entered == [text] and work.deck_calls() == []


@pytest.mark.parametrize("op, text", [
    ("message", "/compact"), ("message", " /new"), ("message", "!ls"), ("resend", "/reload"),  # which stop the work
    (WARDEN_OP, WORDS), (SUGGESTED_OP, WORDS), ("answer", "1"), ("more", "Q-1 more"), (WARDEN_OP, "/goal-pause")])
@pytest.mark.parametrize("entries", [(ASKED, calls(call("c1"))), (ASKED,)])
def test_every_other_write_is_refused_while_the_session_works_as_before(tmp_path, op, text, entries):
    work = Work(tmp_path, *entries)
    assert work.send(text, op) == ("refused", "working")
    assert work.pane.did == [] and work.ctx.calls == []


@pytest.mark.parametrize("op", [WARDEN_OP, "answer", "more", SUGGESTED_OP])
def test_a_listing_that_lags_behind_a_record_whose_turn_has_ended_refuses_nothing(tmp_path, op):
    work = Work(tmp_path, ASKED, says("Done."), working=False)
    work.send(WORDS, op)
    assert [stdin for _, stdin in work.deck_calls()] == [WORDS] and work.pane.entered == []


def test_a_command_that_would_stop_the_work_is_refused_by_pis_editor_too_where_the_listing_lags(tmp_path):
    work = Work(tmp_path, ASKED, status="waiting")
    for text in ("/compact", "/new", "!git status"):
        assert work.send(text) == ("refused", "working")
    assert work.deck_calls() == [] and work.pane.entered == []
    work.pane.working = False
    assert work.send("/compact")[0] != "refused" and len(work.deck_calls()) == 1


@pytest.mark.parametrize("op", ["warden", "answer", "more", "suggested"])
@pytest.mark.parametrize("turn", [
    [says("The page is done.")], goal_call("Please reply: \"Go on.\""), [calls(call("c1")), held(), says()]])  # a hold
def test_a_goal_that_went_on_after_the_turns_end_is_at_work_though_it_has_said_nothing_yet(tmp_path, op, turn):
    """Seconds pass between the goal's event and the model's first message, and the listing's `running` is true."""
    work = Work(tmp_path, ASKED, *turn, RESUMED)
    assert work.send(op=op) == ("refused", "working") and work.deck_calls() == []


def test_his_words_go_as_before_to_a_session_at_rest(tmp_path):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    work.send()
    assert [stdin for _, stdin in work.deck_calls()] == [WORDS] and work.pane.entered == []


@pytest.mark.parametrize("far", [False, True])
def test_a_second_message_goes_into_the_work_that_the_first_began_though_the_listing_lags(tmp_path, far):
    """No call is at work yet, and the listing is as old as before the first: Pi's own editor says that it works."""
    work = Work(tmp_path, ASKED, status="waiting", far=far)
    assert work.john(park=True)[1].startswith(QUEUED) and work.pane.entered == [WORDS]
    assert work.deck_calls() == [] and work.pane.did.count("paste") == 1
    work.gain(says("The tree is clean."), user(WORDS), says("Both pages are in order."))
    for _ in range(4):
        work.tick(10)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]
    work = Work(tmp_path / "scrolled", ASKED, status="waiting", far=far)  # where the pane says nothing, none goes blind
    work.pane.mode = "1 0"
    assert work.send() == ("refused", "working") and work.deck_calls() == []
    work = Work(tmp_path / "rests", ASKED, status="waiting", working=False)  # one cut off there, at rest: as before
    work.john()
    assert len(work.deck_calls()) == 1 and work.pane.entered == []
    work = Work(tmp_path / "other", ASKED, status="waiting", far=False)  # and every other write as before
    work.send(op="warden")
    assert len(work.deck_calls()) == 1 and work.pane.entered == []


def test_words_do_not_go_into_the_work_that_pis_editor_shows_where_the_record_cannot_be_read(tmp_path):
    work = Work(tmp_path, ASKED, status="waiting")
    work.ctx.pinative.roots = (tmp_path / "none",)
    assert work.send() == ("refused", "working") and work.pane.entered == [] and work.deck_calls() == []


def test_words_that_the_record_shows_at_once_are_sent_and_not_queued(tmp_path):
    work = Work(tmp_path, ASKED, says("Done."), working=False)       # at rest, listed at work still
    work.pane.on_enter = lambda text: work.gain(user(text))
    assert work.john() == ("sent", "Sent; no reply matched yet") and "watch" not in json.loads(work.row()["baseline"])


# Before a key.

def test_nothing_is_typed_where_a_dialog_a_draft_or_no_pane_is_seen(tmp_path):
    for n, (change, code) in enumerate([
            (dict(dialog=DIALOG), "menu"), (dict(draft="half a thought"), "menu"), (dict(draft="\n"), "menu"),
            (dict(mode="1 0"), "working"), (dict(mode="0 1"), "working"), (dict(fail={"look"}), "working")]):
        work = Work(tmp_path / str(n), ASKED, calls(call("c1")))
        for name, value in change.items():
            setattr(work.pane, name, value)
        assert work.send() == ("refused", code), change
        assert work.pane.did == ["look"] and work.pane.entered == [] and work.deck_calls() == []
        assert work.pane.draft == change.get("draft", "")
    work = Work(tmp_path / "none", ASKED, calls(call("c1")))
    work.ctx.catalog.listed[SID] = dataclasses.replace(work.session, tmux_session=None)
    assert work.send() == ("refused", "working") and work.pane.did == []


def test_a_question_that_the_record_shows_refuses_his_words_unseen_and_so_does_a_record_that_is_not_read(tmp_path):
    work = Work(tmp_path / "asks", ASKED, assistant(ask("q1")))
    assert work.send() == ("refused", "working") and work.pane.did == []
    work = Work(tmp_path / "no-record", ASKED)
    work.ctx.pinative.roots = (tmp_path / "elsewhere",)
    assert work.send() == ("refused", "working") and work.pane.did == []


# After the text, before Enter.

def test_a_dialog_that_opens_before_the_text_takes_no_enter_and_the_text_is_never_typed_again(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.before = lambda name: name == "paste" and setattr(work.pane, "dialog", DIALOG)
    assert work.john() == ("held_uncertain", HELD)
    assert work.pane.entered == [] and work.pane.did == ["look", "paste", *["look"] * native.LOOKS_MOST]
    assert work.chat() == ("open", True, "john") and work.deck_calls() == []


def test_a_dialog_that_opens_between_the_last_look_and_the_enter_takes_none(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.before = lambda name: name == "enter" and setattr(work.pane, "dialog", DIALOG)
    assert work.send() == ("uncertain", None)
    assert work.pane.entered == [] and work.pane.did[:4] == ["look", "paste", "look", "moved"]
    assert "enter" not in work.pane.did                              # the editor is not seen again: no other try


def test_the_enter_goes_once_the_editor_has_the_keys_again_and_shows_the_text_whole(tmp_path):
    work = Work(tmp_path / "again", ASKED, calls(call("c1")))
    opened = []

    def before(name):
        if name == "enter" and not opened:
            opened.append(setattr(work.pane, "dialog", DIALOG))
        elif name == "look" and opened:
            work.pane.dialog = None                                  # he answered it at the terminal
    work.pane.before = before
    assert work.send()[0] == "sent" and work.pane.entered == [WORDS]
    late = Work(tmp_path / "late", ASKED, calls(call("c1")))
    pieces = [WORDS[:9], WORDS]                                      # the pane drawn in two parts
    late.pane.before = lambda name: name == "look" and late.pane.draft and setattr(late.pane, "draft", pieces.pop(0))
    assert late.send()[0] == "sent" and late.pane.entered == [WORDS]


@pytest.mark.parametrize("change", [dict(lost=True), dict(fail={"paste"}, lost=True), dict(fail={"enter"})])
def test_a_text_that_is_not_seen_or_not_entered_is_uncertain(tmp_path, change):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    for name, value in change.items():
        setattr(work.pane, name, value)
    assert work.send() == ("uncertain", None) and work.pane.entered == [] and work.pane.did.count("paste") == 1


def test_words_entered_just_before_a_dialog_took_the_editors_place_are_the_records_to_tell(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.on_enter = lambda text: setattr(work.pane, "dialog", DIALOG)
    assert work.send() == ("sent", "queued") and work.pane.entered == [WORDS]


def test_a_text_that_stands_in_the_editor_whole_is_entered_and_not_typed_again(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.draft = WORDS                                          # left there by an earlier try, or his own
    assert work.send() == ("sent", "queued") and work.pane.entered == [WORDS]
    assert work.pane.did == ["look", "enter", "look"]
    work = Work(tmp_path / "cut", ASKED, calls(call("c1")))
    work.pane.draft, look = WORDS, work.pane.look                    # but not where more stands above it
    work.pane.look = lambda: [line.replace("\u280b Working", "\u2191 3 more") for line in look()]
    assert work.send() == ("refused", "menu") and work.pane.did == ["look"]


# Whether they went is the record's to say.

def queued(tmp_path, *entries, park=False, **more):
    work = Work(tmp_path, *(entries or (ASKED, calls(call("c1")))), **more)
    assert work.john(park=park) == ("sent", QUEUED)
    return work


def test_words_that_the_agents_next_messages_pass_over_are_held_and_the_chat_he_had_put_away_comes_back(tmp_path):
    work = queued(tmp_path, park=True)
    assert work.chat()[1] is False
    work.gain(ran("c1"), calls(call("c2")))
    work.tick()
    assert work.said() == ("sent", QUEUED)                           # one that was already on its way
    work.gain(ran("c2"), calls(call("c3")))
    work.tick()
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john")
    assert work.pane.entered == [WORDS]                              # and nothing is typed again


def test_a_step_that_ended_just_before_the_enter_passed_nothing_over(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.before = lambda name: name == "enter" and work.gain(ran("c1"), calls(call("c2")))
    assert work.john() == ("sent", QUEUED)
    work.gain(ran("c2"), calls(call("c3")))
    work.tick()
    assert work.said() == ("sent", QUEUED)
    work.gain(ran("c3"), calls(call("c4")))
    work.tick()
    assert work.said() == ("held_uncertain", HELD)


def test_words_that_wait_behind_others_are_not_passed_over(tmp_path):
    work = queued(tmp_path)                                          # Pi set to take one queued line a step
    for n in range(3):
        work.gain(ran(f"c{n + 1}"), user(f"Line {n}."), calls(call(f"c{n + 2}")))
        work.tick()
        assert work.said() == ("sent", QUEUED), n
    work.gain(ran("c4"), user(WORDS), says("Seen."))
    assert work.tick() == 1 and work.said() == ("replied", None)


@pytest.mark.parametrize("far", [False, True])
def test_what_a_long_turn_wrote_between_two_readings_is_read_whole(tmp_path, far):
    """400 KB, of which the reader's own tail holds the last 256 KiB: his words taken before it, or passed over."""
    long = [one for n in range(10) for one in (calls(call(f"b{n}")), ran(f"b{n}", text="x" * 40_000))]
    for name, taken, state in (("taken", [user(WORDS)], "replied"), ("not", [], "held_uncertain")):
        work = Work(tmp_path / name, ASKED, calls(call("c1")), far=far)
        work.john()
        work.gain(ran("c1"), *taken, *long, says("Both pages are in order."))
        for _ in range(8):
            work.tick(10, status="running")
        assert work.said()[0] == state and work.agent() == ["Both pages are in order."] * len(taken)


def test_words_that_an_abort_gave_back_to_the_editor_are_held_at_once_and_answered_once_he_enters_them(tmp_path):
    work = queued(tmp_path)                                          # `/goal-pause`, or Escape at the terminal
    work.gain(ran("c1", text="Command aborted"), ABORTED)
    work.tick()
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john")
    work.gain(user(WORDS), says("Both pages are in order."))
    work.tick(conductor.LATE_POLL_S)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


def test_a_session_at_rest_that_did_not_take_them_is_told_by_a_later_listing_and_by_no_time(tmp_path):
    work = queued(tmp_path)
    for _ in range(5):
        work.tick(1800, status="running")                            # a command that runs for hours
        assert work.said() == ("sent", QUEUED)
    work.pane.dialog = DIALOG
    work.tick(1800, status="waiting")                                # a dialog stands over the call
    assert work.said() == ("sent", QUEUED)
    work.pane.dialog = None
    work.gain(ran("c1"), says("Done."))
    work.pane.working = False
    work.tick(5, status="waiting")                                   # they may still come: the record has just moved
    assert work.said() == ("sent", QUEUED)
    work.tick(5, status="running")
    work.tick(5, status="waiting", listed=False)                     # a listing from before that says nothing
    assert work.said() == ("sent", QUEUED)
    work.tick(5, status="waiting")
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john")


def test_a_listing_that_calls_a_session_at_rest_while_pis_editor_says_that_it_works_judges_nothing(tmp_path):
    work = queued(tmp_path, ASKED, status="waiting")                 # the model makes a long answer, with no call
    for _ in range(6):
        work.tick(10)
    assert work.said() == ("sent", QUEUED)
    work.pane.working = False
    work.tick(10)
    assert work.said() == ("held_uncertain", HELD)


def test_a_session_that_stopped_in_the_middle_of_a_call_did_not_take_them(tmp_path):
    work = queued(tmp_path)
    work.tick(15, status="stopped")
    assert work.said() == ("held_uncertain", HELD)
    work = queued(tmp_path / "gone")
    del work.ctx.catalog.listed[SID]                                 # and one that is listed no more is let go
    for _ in range(3):
        work.tick(130)
    assert work.said()[0] == "session_stopped" and work.row()["state"] == "gone"


def test_an_error_that_pi_tries_again_holds_nothing_and_the_words_come_with_the_next_try(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1"), entry({"role": "assistant", "content": [], "stopReason": "error", "errorMessage": "529 x"}))
    work.tick()
    assert work.said() == ("sent", QUEUED)
    work.gain(user(WORDS), says("Back again."))
    assert work.tick() == 1 and work.agent() == ["Back again."]


def test_words_taken_after_more_than_an_hour_have_their_own_hour_for_the_reply(tmp_path):
    work = queued(tmp_path)
    work.tick(4000)
    work.gain(ran("c1"), user(WORDS), calls(call("c2")))
    work.tick()
    work.tick(1800)
    assert work.said() == ("sent", QUEUED)
    work.tick(1900)
    assert work.said() == ("held_no_reply", "Held: no reply yet; check the session")


def test_the_answer_of_a_running_goal_is_the_end_of_his_own_turn_however_late_it_is_read(tmp_path):
    work = queued(tmp_path)
    more = [RESUMED, calls(call("c3")), ran("c3"), says("The next step is done.")]
    work.gain(ran("c1"), user(WORDS), calls(call("c2")), ran("c2"), says("Both pages are in order."), *more)
    assert work.tick() == 1 and work.agent() == ["Both pages are in order."]
    work = queued(tmp_path / "stopped")                              # the goal's own stop ends it with no message more
    work.gain(ran("c1"), user(WORDS), *goal_call("The second page needs a word of yours."))
    assert work.tick() == 1 and work.agent() == ["The second page needs a word of yours."]
    work, (asks, done) = queued(tmp_path / "tasks"), goal_call("Here are its three tasks.", "paused")
    asks["message"]["content"][1]["name"] = done["message"]["toolName"] = "set_goal_tasks"
    done["message"]["content"][0]["text"] = "Task list set and confirmed. 3 tasks."
    work.gain(ran("c1"), user(WORDS), asks, done)                    # and so does a paused goal's task list, confirmed
    assert work.tick() == 1 and work.agent() == ["Here are its three tasks."]
    work = queued(tmp_path / "wordless")                             # a turn that said nothing is no answer yet
    work.gain(ran("c1"), user(WORDS), says(""), *more)
    assert work.tick() == 1 and work.agent() == ["The next step is done."]


def test_two_messages_that_pi_takes_together_have_one_answer(tmp_path):
    work = queued(tmp_path, park=True)
    assert work.john("And the third.", park=True) == ("sent", QUEUED)
    work.gain(ran("c1"), user(WORDS), user("And the third."))
    work.tick()
    work.tick()
    assert work.said() == ("replied", None) and work.agent() == []   # answered by the next one's answer
    assert work.chat()[1:] == (False, "agent") and work.said("And the third.") == ("sent", QUEUED)
    work.gain(says("All three are in order."))
    assert work.tick() == 1 and work.agent() == ["All three are in order."] and work.chat()[1]


# A command of pi-goal-x's. (`/goal-resume` where the record shows the goal paused or blocked: `test_own_goal_resume`.)

@pytest.mark.parametrize("text", ["/goal-status", RESUME])
def test_a_goal_command_is_known_by_the_editor_alone_and_no_reply_is_waited_for(tmp_path, text):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    assert work.john(text, park=True) == ("replied", None) and work.pane.entered == [text]
    assert work.tick(4000) == 0 and work.said(text) == ("replied", None)
    assert work.chat()[1:] == (False, "john") and work.deck_calls() == []  # and nothing comes back for it


def test_a_goal_command_that_opens_a_dialog_of_its_own_is_held(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.on_enter = lambda text: setattr(work.pane, "dialog", DIALOG)
    assert work.john("/goal-clear") == ("held_uncertain", HELD)


def test_a_goal_resume_that_a_goal_waits_for_goes_only_while_pi_rests(tmp_path):
    """The gateway's own after a reply, its caller's to judge; and John's (`test_own_goal_resume`)."""
    for n, (entries, status) in enumerate([
            ((ASKED, calls(call("c1"))), "running"), ((ASKED,), "waiting"),  # a turn, which may end with a question
            ((ASKED, says("Blocked.")), "waiting")]):                # and one that is over, its judge at work: lost
        work = Work(tmp_path / str(n), paused(), *entries, status=status)
        assert work.send(RESUME, SUGGESTED_OP) == ("refused", "working") and work.pane.did == ["look"], entries
    work.pane.working = False
    assert work.send(RESUME, SUGGESTED_OP) == ("uncertain", None) and work.pane.entered == [RESUME]


# A session of another host.

def test_another_hosts_session_takes_them_by_its_scripts_and_its_record_is_read_twice_a_minute(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    assert work.john() == ("sent", QUEUED + " \u00b7 outcome may be unconfirmed")
    assert work.pane.did == ["look", "paste", "enter", "look"] and work.pane.entered == [WORDS]
    before = work.reads
    for _ in range(12):
        work.tick(5)
    assert work.reads - before == 2
    work.gain(ran("c1"), user(WORDS), says("Both pages are in order."))
    for _ in range(12):
        work.tick(5)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]
    work = Work(tmp_path / "dialog", ASKED, calls(call("c1")), far=True)
    work.pane.dialog = DIALOG
    assert work.send() == ("refused", "menu") and work.pane.entered == []


def test_a_host_that_does_not_answer_says_nothing_of_words_that_it_may_have_taken(tmp_path):
    """The session listed at rest, then its host away: a record that could not be read does not show them missing."""
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    assert work.john(park=True)[0] == "sent"
    work.tick(5)                                                     # its record read, and the next time in 30 s
    work.gain(ran("c1"), user(WORDS), says("Both pages are in order."))
    work.tick(10, status="waiting")                                  # listed at rest meanwhile
    work.away = True
    for _ in range(12):
        work.tick(30, listed=False)
    assert work.said()[0] == "sent" and work.chat()[1] is False
    work.away = False
    work.tick(30)
    work.tick(30)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]
    work = Work(tmp_path / "tail", ASKED, calls(call("c1")), far=True)  # and whether a call waits is not known either
    work.john()
    work.gain(ran("c1"), calls(call("c2")))
    work.tick(5)
    work.unread, work.pane.working = ("tail",), False
    for _ in range(4):
        work.tick(30, status="waiting")
    assert work.said()[0] == "sent"


def test_a_session_listed_as_stopped_is_judged_only_once_its_record_is_read(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    work.john()
    work.tick(5)
    work.gain(ran("c1"), user(WORDS), says("Both pages are in order."))
    work.tick(10, status="stopped")
    work.away = True
    work.tick(30, listed=False)
    assert work.said()[0] == "sent"
    work.away = False
    work.tick(30)
    work.tick(30)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


def test_words_go_into_the_work_only_where_the_record_can_be_read_on_from_its_end(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    work.unread = ("end",)
    assert work.send() == ("refused", "working") and work.pane.did == []
    assert work.send("/goal-status") == ("sent", None)               # which leaves nothing there to be read


def test_a_restart_before_the_first_listing_and_the_first_round_loses_no_waiting_words(tmp_path):
    for far in (False, True):
        work = Work(tmp_path / str(far), ASKED, calls(call("c1")), far=far)
        work.john(park=True)
        work.gain(ran("c1"), calls(call("c2")))
        work.restarted()
        listed, work.ctx.catalog.listed = work.ctx.catalog.listed, {}
        hosts, work.ctx.catalog.hosts = work.ctx.catalog.hosts, lambda: {}
        work.tick(5)                                                 # no listing yet, and the reader has read nothing
        assert work.said()[0] == "sent"
        work.ctx.catalog.listed, work.ctx.catalog.hosts = listed, hosts
        work.tick(5)
        assert work.said()[0] == "sent" and work.chat()[1] is False
        work.gain(ran("c2"), user(WORDS), says("Both pages are in order."))
        for _ in range(8):
            work.tick(10)
        assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


# His words in a Pi session's record.

def test_a_pi_sessions_prompt_is_his_text_by_its_beginning(tmp_path):
    for said, text in (("Fix it.\n\n<workflow>Added.</workflow>", " Fix it. "), ("a    b\n  c", "a\tb\n  c"),
                       ("Fix it.", "Fix it. #high"), ("Fix #3", "Fix #3")):
        assert conductor.same_words(said, text, "pi") and prompts_of([json.dumps(user(said))], "pi", text) == 1, said
        reply = turn_of([json.dumps(one) for one in (user(said), says("Done."))], "pi", text, None).found()
        assert reply == ("Done.", True), said
    for said in ("Then fix it.", "Fix", ""):
        assert not conductor.same_words(said, "Fix it.", "pi"), said
    assert not conductor.same_words("Fix it. And more.", "Fix it.", "claude")  # of which nothing of the kind is known
