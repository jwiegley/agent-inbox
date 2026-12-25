"""John's own words go into a Pi session that works at once, and are not refused for the work (CC-235; his J269 of
2026-12-22): the gateway puts them into Pi's own editor, only while that takes the keys and is empty, enters them only
where it saw them whole, and says that they went only by the session's record. Every other write, a command of his
among them, is refused at work as before. The record is a real file of the test's, read by the gateway's own readers;
the pane is `tests.pipanes`, and agent-deck, which types blind, is counted."""
import asyncio
import dataclasses
import json
import os
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.context import SendPolls
from agent_inbox.currency import answers_john
from agent_inbox.executors import conductor, native
from agent_inbox.executors.conductor import match_replies, prompts_of, send, turn_of
from agent_inbox.lifecycle import close
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP
from agent_inbox.receipts import HA_DEVICE
from agent_inbox.store import get_item, get_messages, put_item, txn
from agent_inbox.suggested import RESUME, SEND_OP as SUGGESTED_OP
from agent_inbox.withdrawal import send_in_flight
from tests.helpers import client_for, enrol, run, settled, signed
from tests.pipanes import FOOT, RULE, PiEditor
from tests.test_conductor_route import NOW
from tests.test_own_way import IDLE_SCREEN, UNVERIFIED, pi_ctx, sends, typing
from tests.test_piasks import SID
from tests.test_pinative import ask, assistant, entry, user
from tests.test_warden_reading import call, calls, held, ran, says

WORDS = "Please also check the second page."
JOB, THIRD = "Mend the failing checks, please, and tell me what was wrong.", "And the third."
START, FIRST = "I run the checks first.", "That comes after them."
REPORT = "Two of them read the clock twice. Shall I commit?"
ASKED = user("Clean the tree.")
CHAT = f"chat:{SID}"
QUEUED, TAKEN = "Queued; the session is working", "Sent; no reply matched yet"
HELD = "Held: input may have landed; check the session"
DIALOG = ["", " warden: allow this bash call?", "", " \u2192 Yes", "   No", "", " enter select"]
ABORTED = entry({"role": "assistant", "content": [], "stopReason": "aborted"})
FAILED = entry({"role": "assistant", "content": [], "stopReason": "error", "errorMessage": "529 overloaded"})
RESUMED = {"type": "custom_message", "customType": "pi-goal-event", "id": "ev01", "content": "Continue.",
           "timestamp": "2026-11-30T02:10:09.000Z", "details": {"goalId": "g", "status": "active"}}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def goes_on(text, call_id):
    """The assistant's message that says `text` and calls a tool: the turn goes on."""
    return entry({"role": "assistant", "content": [{"type": "text", "text": text}, call(call_id)],
                  "stopReason": "toolUse"})


class Work:
    """A Pi session whose record ends with `entries`, its pane an editor (`pane`), listed as `status`."""

    def __init__(self, tmp_path, *entries, status="running", working=True, far=False, tool="pi"):
        self.ctx, self.session, self.record = pi_ctx(tmp_path, tool=tool, status=status)
        self.entries, self.pane, self.listed_at = list(entries), PiEditor(working=working), float(NOW)
        self.reads, self.away = 0, False
        self.unread = ()  # the readings of another host's record that fail: its `tail`, its `end`, or `on` from a place
        self.record(*self.entries)
        typing(self.ctx, self.record, UNVERIFIED)
        self.deck, self.ctx.run_text = self.ctx.run, self.pane.local
        if far:
            self.session = dataclasses.replace(self.session, host="clio", remote="clio")
            self.ctx.catalog.listed[SID] = self.session
            self.ctx.run = self.far
        self.ctx.catalog.hosts = lambda: {host: HostState(not self.away, 0.0, self.listed_at)
                                          for host in ("hera", "clio")}

    async def far(self, argv, *, stdin=None, **more):
        """The commands of another host: its record's by the reader's script, whose answer is made here, and the
        pane's."""
        self.reads += 1
        if self.away:
            return conductor.RunResult(255, None, 0, "", False)
        if stdin != pinative.REMOTE_SCRIPT:
            return await self.pane.remote(argv, stdin=stdin, **more)
        path = next((self.ctx.pinative.roots[0] / SID).iterdir())
        raw, words = path.read_bytes(), argv[argv.index("--") + 1:]
        at = words[0].partition(":+")[2] if ":+" in words[0] else None
        if ("tail" if at is None else "on" if at else "end") in self.unread:
            return conductor.RunResult(255, None, 0, "", False)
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
        for kept in (conductor._LATE_POLLED, conductor._POLL_FAILED):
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

    def his(self, text=WORDS):
        """The state and the line of each message of his that is `text`, in their order."""
        return [(one["delivery"]["state"], one["delivery"]["line"]) for one in self.messages("john")
                if one["text"] == text]

    def said(self, text=WORDS):
        return self.his(text)[-1]

    def agent(self):
        return [one["text"] for one in self.messages("agent")]

    def messages(self, writer):
        messages, _ = get_messages(self.ctx.db, CHAT, None, 100)
        return [one for one in sorted(messages, key=lambda one: one["seq"]) if one["from"] == writer]

    def chat(self):
        chat = get_item(self.ctx.db, CHAT)
        return chat["state"], chat["stream"] is not None, chat["chat"]["turn"]

    def tick(self, seconds=5.0, status=None, listed=True):
        """`seconds` on, one round of the replies, the session listed anew just before it, as `status` where given."""
        self.ctx.clock.advance(seconds)
        if status is not None:
            self.ctx.catalog.listed[SID] = dataclasses.replace(self.ctx.catalog.listed[SID], status=status)
        if listed and not self.away:
            self.listed_at = self.ctx.clock.now() - 0.5
        return run(match_replies(self.ctx, self.ctx.clock.now()))

    def rests(self, status="waiting"):
        """The session at rest, and rounds enough to see it, on any host."""
        self.pane.working = False
        for _ in range(6):
            self.tick(12, status=status)

    def row(self):
        return self.ctx.db.execute("SELECT * FROM conductor_sends ORDER BY rowid DESC LIMIT 1").fetchone()


def put_away(work, state="done_for_now", code="done_for_now"):
    with txn(work.ctx.db):
        away = close(get_item(work.ctx.db, CHAT), state, code, work.ctx.clock.now(), work.ctx.cfg.tz)
        away["chat"]["parked"] = state == "done_for_now"
        put_item(work.ctx.db, away, work.ctx.clock.now(), work.ctx.tag_key)
    assert work.chat()[1] is False


def at_rest(tmp_path, text=WORDS, *entries, op="message", **more):
    """A session that was at rest, to which agent-deck gave his message `text`, and that works on it."""
    work = Work(tmp_path, *(entries or (ASKED, says("Done."))), status="waiting", working=False, **more)
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(text))
    deck, work.ctx.run_text = work.ctx.run, work.pane.local
    if more.get("far"):                                              # `agent-deck remote clio session send ...`
        work.ctx.run = lambda argv, **given: (
            deck([argv[0], *argv[3:]], **given) if argv[1] == "remote" else work.far(argv, **given))
    if op == "message":
        assert work.john(text, park=True)[0] == "sent"
    else:                                                            # an answer that is a message, or a Send again
        assert work.send(text, op) == ("sent", None)
    work.entries.append(user(text))
    work.pane.working = True
    return work


def queued(tmp_path, *entries, park=False, text=WORDS, **more):
    work = Work(tmp_path, *(entries or (ASKED, calls(call("c1")))), **more)
    assert work.john(text, park=park)[1].startswith(QUEUED)
    return work


# It goes at once, and the first thing said after it is its answer.

@pytest.mark.parametrize("entries, status", [
    ((ASKED, calls(call("c1"))), "running"),                         # a command at work
    ((ASKED, calls(call("c1"))), "waiting"),                         # the listing behind its record
    ((ASKED,), "running"),                                           # the model still answering
    ((ASKED,), "waiting"),                                           # which Pi's own editor alone says
    ((ASKED, calls(call("c1")), ran("c1")), "running")])
def test_his_words_go_into_the_work_at_once_and_the_first_words_after_them_answer_them(tmp_path, entries, status):
    work = Work(tmp_path, *entries, status=status)
    assert work.john() == ("sent", QUEUED)
    assert work.pane.entered == [WORDS] and work.pane.did[-4:] == ["look", "paste", "look", "enter"]
    assert sends(work.ctx) == [] and work.chat()[2] == "agent"       # agent-deck, which would type blind, never
    work.gain(ran("c1") if entries[-1]["message"]["role"] == "assistant" else calls(call("c1")))
    assert work.tick(status="running") == 0 and work.said() == ("sent", QUEUED)
    assert conductor.words_wait(work.ctx.db, SID)
    work.gain(user(WORDS), calls(call("c2")), ran("c2"))             # taken, and not answered yet
    assert work.tick() == 0 and work.said() == ("sent", TAKEN) and not conductor.words_wait(work.ctx.db, SID)
    work.gain(goes_on("Two of the five pages are done.", "c3"))
    assert work.tick() == 1 and work.said() == ("replied", None)     # and the turn goes on, for an hour maybe
    assert work.agent() == ["Two of the five pages are done."]


@pytest.mark.parametrize("op, text", [
    ("message", "/compact"), ("message", " /new"), ("message", "!ls"), ("resend", "/goal-pause"),
    ("message", "/goal-status"), ("message", RESUME), (SUGGESTED_OP, RESUME),  # (no goal of the session's is paused)
    (WARDEN_OP, WORDS), (SUGGESTED_OP, WORDS), ("answer", "1"), ("more", "Q-1 more")])
@pytest.mark.parametrize("seen_by", ["the listing", "the record", "the editor"])
def test_every_other_write_is_refused_while_the_session_works(tmp_path, op, text, seen_by):
    """The editor alone says it of a turn that has just begun: typed then, `/compact` breaks that turn off. But the
    words of a suggested reply go, and the answer to a hold: its own look has just read that the turn is over, whose
    last hooks run still, and Pi takes words then, as measured on a real one, though it loses a command."""
    editor = seen_by == "the editor"
    work = Work(tmp_path, ASKED, says("Done.") if editor else calls(call("c1")),
                status="running" if seen_by == "the listing" else "waiting")
    goes = editor and op in (SUGGESTED_OP, WARDEN_OP) and text == WORDS
    assert goes or work.send(text, op) == ("refused", "working")
    assert not goes or (work.send(text, op)[0] != "refused" and work.pane.entered == [])
    assert [stdin for _, stdin in sends(work.ctx)] == ([WORDS] if goes else [])
    assert goes or work.pane.did == (["look"] if editor else [])


@pytest.mark.parametrize("op", ["answer", "more", "message"])
def test_no_record_outranks_a_listing_that_shows_the_session_at_work(tmp_path, op):
    work = Work(tmp_path, ASKED, says("Done."), working=False)
    assert work.send("/compact" if op == "message" else WORDS, op) == ("refused", "working")
    assert work.pane.did == [] and work.ctx.calls == []


def test_a_question_that_the_record_shows_refuses_his_words_unseen_and_so_does_a_record_that_is_not_read(tmp_path):
    work = Work(tmp_path / "asks", ASKED, assistant(ask("q1")))
    assert work.send() == ("refused", "working") and work.pane.did == []
    work = Work(tmp_path / "no-record", ASKED)
    work.ctx.pinative.roots = (tmp_path / "elsewhere",)
    assert work.send() == ("refused", "working") and work.pane.entered == []
    work = Work(tmp_path / "no-end", ASKED, calls(call("c1")), far=True)
    work.unread = ("end",)                                           # his words could be lost to sight in a long turn
    assert work.send() == ("refused", "working") and work.pane.did == []


@pytest.mark.parametrize("step", [
    [calls(call("c1")), held()], [calls(call("c1"), call("c2")), held()],
    [calls(call("c1"), call("c2")), held(), ran("c2")], [calls(call("c1"), call("c2")), ran("c1"), held("c2")]])
@pytest.mark.parametrize("status", ["running", "waiting"])
def test_his_words_do_not_go_behind_a_held_call_that_he_has_not_seen(tmp_path, step, status):
    """The agent is writing its question, and pi-warden takes the user's next words for the answer: a "Yes, go ahead"
    that was said of something else would let the call run."""
    work = Work(tmp_path, ASKED, *step, status=status)
    assert work.john("Yes, go ahead with it.") == ("held_unsent", "Not sent: the session is working")
    assert "paste" not in work.pane.did and sends(work.ctx) == []
    work.gain(calls(call("c3")))                                     # but the agent went on without it
    assert work.john("Yes, go ahead with it.") == ("sent", QUEUED)


# At rest.

def test_his_words_go_as_before_to_a_session_at_rest(tmp_path):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    work.send()
    assert [stdin for _, stdin in sends(work.ctx)] == [WORDS] and set(work.pane.did) == {"look"}
    assert "into" not in json.loads(work.row()["baseline"])["state"]


@pytest.mark.parametrize("op, text", [
    ("message", WORDS), ("message", "/compact"), ("resend", RESUME), (WARDEN_OP, WORDS), (SUGGESTED_OP, RESUME),
    ("more", "Q-1 more"), ("answer", "1")])
def test_nothing_is_typed_behind_a_text_that_stands_in_the_editor(tmp_path, op, text):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    work.pane.draft = "Leave that; check"
    assert work.send(text, op) == ("refused", "menu")
    assert sends(work.ctx) == [] and work.pane.entered == [] and work.pane.draft == "Leave that; check"


def test_words_of_his_that_an_abort_gave_back_are_entered_as_they_stand_when_he_sends_them_again(tmp_path):
    """At rest they begin a turn, whose last words are the answer, as for any message at rest."""
    long = "Please also check the second page, its links and the three notes under it, before you go on with the third."
    mark = Work(tmp_path / "mark", ASKED, says("Done."), status="waiting", working=False)
    mark.pane.draft = "[paste #1 +12 lines]"                         # a paste of his at the terminal, as long as his words
    assert mark.send("\n".join(["A line."] * 12)) == ("refused", "menu") and mark.pane.entered == []
    work = queued(tmp_path, text=long, park=True)
    work.gain(ran("c1", text="Command aborted"), ABORTED)            # Escape at the terminal
    work.rests()
    assert work.his(long) == [("held_uncertain", HELD)] and work.chat()[1]
    work.pane.draft = long[:60] + "\n" + long[60:]                   # as the pane's width breaks them
    work.pane.on_enter = lambda text: work.gain(user(long))
    pastes = work.pane.did.count("paste")
    assert work.john(long) == ("sent", TAKEN) and work.pane.did.count("paste") == pastes and "key" not in work.pane.did
    assert len(work.pane.entered) == 2 and sends(work.ctx) == []
    work.gain(goes_on("Let me look.", "c2"), ran("c2"), says("All of them are in order."))
    work.tick()
    assert work.his(long) == [("held_uncertain", HELD), ("replied", None)]
    assert work.agent() == ["All of them are in order."]             # once, and the held message is as it was


def test_the_idle_dialog_that_his_words_open_takes_its_one_enter(tmp_path):
    """At rest behind background agents, whose spinner makes agent-deck list the session `running`."""
    for send_it, state in (("send", ("sent", TAKEN)), ("hold", ("held_uncertain", HELD))):
        work = Work(tmp_path / send_it, ASKED, says("They run."), working=False)
        work.ctx.cfg = dataclasses.replace(work.ctx.cfg, pi_idle_send=send_it)
        work.pane.on_enter = lambda text, pane=work.pane: setattr(pane, "dialog", IDLE_SCREEN)

        def goes(work=work):
            work.pane.dialog = None
            work.gain(user(WORDS))
        work.pane.on_key = goes
        assert work.john() == state and work.pane.did.count("key") == (send_it == "send"), send_it
        assert work.pane.entered == [WORDS]


# Before a key.

def test_nothing_is_typed_where_a_dialog_a_draft_or_no_pane_is_seen(tmp_path):
    for n, (change, code, looks) in enumerate([
            (dict(dialog=DIALOG), "menu", 3), (dict(draft="half a thought"), "menu", 1),
            (dict(mode="1 0"), "working", 1), (dict(mode="0 1"), "working", 1), (dict(fail={"look"}), "working", 1)]):
        work = Work(tmp_path / str(n), ASKED, calls(call("c1")))
        for name, value in change.items():
            setattr(work.pane, name, value)
        assert work.send() == ("refused", code), change
        assert work.pane.did == ["look"] * looks and work.pane.entered == [] and sends(work.ctx) == []
        assert work.pane.draft == change.get("draft", "")
    work = Work(tmp_path / "none", ASKED, calls(call("c1")))
    work.ctx.catalog.listed[SID] = dataclasses.replace(work.session, tmux_session=None)
    assert work.send() == ("refused", "working") and work.pane.did == []
    work = Work(tmp_path / "cut", ASKED, calls(call("c1")))
    work.pane.draft, look = WORDS, work.pane.look                    # nor where more stands above his very words
    work.pane.look = lambda: [line.replace("\u280b Working", "\u2191 3 more") for line in look()]
    assert work.send() == ("refused", "menu") and work.pane.did == ["look"]


@pytest.mark.parametrize("change", [
    dict(draft="half a thought", cursor=lambda: "1.4"),              # he left the cursor at the beginning of his line
    dict(dialog=["", " Said before.", RULE, " Which model?", " \u2192 one", "   two", RULE, *FOOT])])  # `/model`, say
def test_at_rest_too_nothing_goes_behind_his_line_or_into_a_dialog_in_the_editors_place(tmp_path, change):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    for name, value in change.items():
        setattr(work.pane, name, value)
    assert work.send() == ("refused", "menu") and work.send("/compact") == ("refused", "menu")
    assert sends(work.ctx) == [] and work.pane.entered == [] and work.pane.draft == change.get("draft", "")


@pytest.mark.parametrize("working", [False, True])
def test_an_editor_that_holds_only_an_empty_line_is_empty(tmp_path, working):
    """A stray Ctrl+J: there is nothing in the pane by which he could know it."""
    work = Work(tmp_path, ASKED, calls(call("c1")) if working else says("Done."), status="waiting", working=working)
    work.pane.draft = "\n"
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    assert work.john() == ("sent", QUEUED if working else TAKEN)
    assert work.pane.entered == ["\n" + WORDS] * working and len(sends(work.ctx)) == (not working)


def test_a_look_into_a_frame_that_pi_is_still_drawing_is_made_again(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.dialog = ["", " the cursor still in the transcript"]   # what the first two looks saw
    work.pane.before = lambda name: work.pane.did.count("look") == 3 and setattr(work.pane, "dialog", None)
    assert work.send() == ("sent", "queued") and work.pane.entered == [WORDS]


# After the text, before Enter.

def test_a_dialog_that_opens_before_the_text_takes_no_enter_and_the_text_is_never_typed_again(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.before = lambda name: name == "paste" and setattr(work.pane, "dialog", DIALOG)
    assert work.john() == ("held_uncertain", HELD)
    assert work.pane.entered == [] and work.pane.did[:2] == ["look", "paste"]
    assert work.pane.did[2:] == ["look"] * (native.LOOKS_MOST + 3)   # the last three for pi-idle-check's dialog
    assert work.chat() == ("open", True, "john") and sends(work.ctx) == []


@pytest.mark.parametrize("change", [dict(dialog=DIALOG), dict(mode="1 0")])
def test_a_dialog_or_a_scroll_between_the_last_look_and_the_enter_takes_none(tmp_path, change):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane.before = lambda name: name == "enter" and [setattr(work.pane, *one) for one in change.items()]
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


def test_a_pi_that_is_held_up_is_waited_for_while_its_editor_is_still_empty(tmp_path):
    for looks, state in ((12, "sent"), (30, "uncertain")):
        work = Work(tmp_path / str(looks), ASKED, calls(call("c1")))
        work.pane.lost = True                                        # the paste is in the terminal, and not read yet
        work.pane.before = lambda name, pane=work.pane, looks=looks: (
            name == "look" and pane.did.count("look") == looks and setattr(pane, "draft", WORDS))
        assert work.send()[0] == state and work.pane.did.count("paste") == 1


@pytest.mark.parametrize("change", [dict(fail={"paste"}, lost=True), dict(fail={"enter"})])
def test_a_text_that_is_not_seen_or_not_entered_is_uncertain(tmp_path, change):
    work = Work(tmp_path, ASKED, calls(call("c1")))
    for name, value in change.items():
        setattr(work.pane, name, value)
    assert work.send() == ("uncertain", None) and work.pane.entered == [] and work.pane.did.count("paste") == 1


class Late(PiEditor):
    """Pi draws its editor anew a moment after an Enter: until a wait, a look shows the text that has gone."""

    def __init__(self, monkeypatch, **more):
        super().__init__(**more)
        self.gone, sleep = "", asyncio.sleep

        async def waits(seconds, *rest):
            if seconds > 0:
                self.gone = ""
            await sleep(0)
        monkeypatch.setattr(native, "SETTLE_S", 0.3)
        monkeypatch.setattr(conductor.asyncio, "sleep", waits)
        self.on_enter = lambda text: setattr(self, "gone", text)

    def cursor(self):
        return self.with_what_is_gone(super().cursor)

    def look(self):
        return self.with_what_is_gone(super().look)

    def with_what_is_gone(self, asked):
        draft, self.draft = self.draft, self.draft or self.gone
        try:
            return asked()
        finally:
            self.draft = draft


@pytest.mark.parametrize("second", ["Go on.", "And check the third page."])
def test_a_second_message_finds_the_editor_drawn_anew(tmp_path, monkeypatch, second):
    """Both wait for the one lock, and the second looks as soon as the first is out: what went is no draft of his, nor
    the second's own words."""
    work = Work(tmp_path, ASKED, calls(call("c1")))
    work.pane = Late(monkeypatch, working=True)
    work.ctx.run_text = work.pane.local
    assert work.send("Go on.")[0] == work.send(second)[0] == "sent"
    assert work.pane.entered == ["Go on.", second]


@pytest.mark.parametrize("far", [False, True])
def test_an_enter_whose_answer_was_lost_went_where_the_editor_is_empty_after_it(tmp_path, far):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=far)
    work.pane.unheard.add("enter")
    assert work.john()[1].startswith(QUEUED) and work.pane.entered == [WORDS]
    work.gain(ran("c1"), user(WORDS), says("Both pages are in order."))
    for _ in range(4):
        work.tick(10)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


# Whether they went is the record's to say.

def test_words_that_the_agents_next_messages_pass_over_are_held_and_the_chat_he_had_put_away_comes_back(tmp_path):
    work = queued(tmp_path, park=True)
    assert work.chat()[1] is False
    work.tick()
    work.gain(ran("c1"), calls(call("c2")))
    work.tick()
    assert work.said() == ("sent", QUEUED)                           # one that was already on its way
    work.gain(ran("c2"), calls(call("c3")))
    work.tick()
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john")
    assert work.pane.entered == [WORDS]                              # and nothing is typed again
    (back,) = work.ctx.db.execute("SELECT json_extract(payload, '$.park_back') FROM answers WHERE op = 'message'")
    assert back[0] == 1                                              # so that no rule of the tick takes it away again


def test_quick_steps_that_ended_before_the_enter_passed_nothing_over(tmp_path):
    """The record is read on from before the paste, seconds before the Enter on another host."""
    work = Work(tmp_path, ASKED, calls(call("c1")))
    quick = [ran("c1"), calls(call("c2")), ran("c2"), calls(call("c3")), ran("c3"), calls(call("c4"))]
    work.pane.before = lambda name: name == "enter" and work.gain(*quick)
    assert work.john() == ("sent", QUEUED)
    for n in (4, 5):
        work.tick()
        assert work.said() == ("sent", QUEUED), n
        work.gain(ran(f"c{n}"), calls(call(f"c{n + 1}")))
    work.tick()
    assert work.said() == ("held_uncertain", HELD)


def test_a_reply_from_a_notification_that_was_not_taken_is_told_by_its_one_line(tmp_path):
    """Its row was marked as dealt with when Pi queued the words (`notify.policy.say_outcomes`)."""
    work = queued(tmp_path)
    row = work.row()
    work.ctx.db.execute("UPDATE conductor_sends SET device_id = ? WHERE send_id = ?", (HA_DEVICE, row["send_id"]))
    work.ctx.db.execute("UPDATE answers SET device_id = ?, payload = json_set(payload, '$.lined', 'none') "
                        "WHERE answer_id = ?", (HA_DEVICE, row["message_id"]))
    lined = lambda: work.ctx.db.execute("SELECT json_extract(payload, '$.lined') FROM answers WHERE answer_id = ?",
                                        (row["message_id"],)).fetchone()[0]
    work.tick()
    assert lined() == "none"
    work.gain(ran("c1"), says("Done."))
    work.rests()
    assert work.row()["state"] == "held" and lined() is None


def test_held_words_are_held_for_good(tmp_path):
    """No later prompt is theirs, not even these very words: he has been told, and what he enters himself he sees."""
    work = queued(tmp_path)
    work.gain(ran("c1"), says("Done."))
    work.rests()
    assert work.said() == ("held_uncertain", HELD)
    work.gain(user(WORDS), says("Both pages are in order."))
    for _ in range(5):
        work.tick(400)
    assert work.said() == ("held_uncertain", HELD) and work.agent() == []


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
    taken_up = [user(WORDS), goes_on("Both pages are in order.", "c2"), ran("c2")]
    for name, taken, state in (("taken", taken_up, "replied"), ("not", [], "held_uncertain")):
        work = Work(tmp_path / name, ASKED, calls(call("c1")), far=far)
        work.john()
        work.tick(10, status="running")
        work.gain(ran("c1"), *taken, *long, says("Done."))
        for _ in range(8):
            work.tick(10, status="running")
        assert work.said()[0] == state and work.agent() == ["Both pages are in order.", "Done."][:len(taken)]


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


def test_words_that_come_into_the_record_while_it_is_asked_whether_the_session_rests_are_seen(tmp_path):
    work = queued(tmp_path, ASKED, status="waiting")
    work.tick(20)
    work.pane.working = False
    work.pane.before = lambda name: len(work.entries) == 1 and work.gain(user(WORDS), says("Seen."))
    assert work.tick(20) == 1 and work.agent() == ["Seen."]


@pytest.mark.parametrize("status", ["stopped", "error", "waiting"])
@pytest.mark.parametrize("park", [False, True])
def test_words_that_a_stop_a_restart_or_a_compaction_writes_into_the_record_were_not_taken(tmp_path, status, park):
    """Pi then writes its queue into the record and breaks that turn off too, with nothing said."""
    work = queued(tmp_path, park=park)
    work.gain(ran("c1", text="Command aborted"), user(WORDS), ABORTED)
    work.tick()
    assert work.said() == ("sent", TAKEN)
    work.rests(status)
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john") and work.agent() == []


COMPLETED = entry({"role": "toolResult", "toolCallId": "g1", "toolName": "update_goal", "isError": False, "content": [
    {"type": "text", "text": "Goal complete. The notes are in one page."}],
    "details": {"version": 3, "goal": {"id": "g", "status": "complete"}}})  # with which pi-goal-x ends the turn


def test_words_in_the_run_that_completes_the_goal_have_the_answer_that_stands_beside_the_call(tmp_path):
    """Measured on a real Pi: no message of the assistant's follows that call's result."""
    work = queued(tmp_path, park=True)
    said = {"type": "text", "text": "It has three pages, and the goal is reached."}
    work.gain(ran("c1"), user(WORDS), calls(said, call("g1", "update_goal", status="complete")), COMPLETED)
    work.rests()
    assert work.said() == ("replied", None) and work.agent() == ["It has three pages, and the goal is reached."]
    assert work.chat() == ("open", True, "john")


@pytest.mark.parametrize("last", [[calls(call("g1", "update_goal", status="complete")), COMPLETED], [says("")]])
@pytest.mark.parametrize("park", [False, True])
def test_words_after_which_nothing_is_said_are_held_once_the_session_rests_and_their_chat_is_back(tmp_path, last, park):
    work = queued(tmp_path, park=park)
    work.gain(ran("c1"), user(WORDS), calls(call("c2")))
    work.tick(20)
    work.tick(3000, status="waiting")                                # a listing that is wrong, and a call at work
    assert work.said() == ("sent", TAKEN)
    work.gain(ran("c2"))
    for _ in range(3):
        work.tick(15)                                                # the model answers: Pi's editor says so
    assert work.said() == ("sent", TAKEN)
    work.gain(*last)
    work.rests()
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john") and work.agent() == []


@pytest.mark.parametrize("taken", [False, True])
def test_a_dialog_over_a_turn_with_no_call_at_work_is_no_rest(tmp_path, taken):
    """A selector that he opened at the terminal hides the editor and its spinner, and the listing says `waiting`."""
    work = queued(tmp_path)
    work.gain(ran("c1"), *([user(WORDS)] if taken else []))
    work.pane.dialog = DIALOG
    for _ in range(5):
        work.tick(15, status="waiting")
    assert work.said() == ("sent", TAKEN if taken else QUEUED)
    work.pane.dialog = None
    work.gain(*([] if taken else [user(WORDS)]), says("Both pages are in order."))
    work.tick()
    assert work.said() == ("replied", None)


@pytest.mark.parametrize("last", [[ABORTED], [says("")]])
def test_a_message_at_rest_whose_turn_says_nothing_waits_out_its_hour_as_before(tmp_path, last):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    assert work.john(park=True) == ("sent", TAKEN)
    work.entries.append(user(WORDS))
    work.gain(*last)
    work.rests()
    assert work.said() == ("sent", TAKEN)
    work.tick(3600)
    assert work.said() == ("held_no_reply", "Held: no reply yet; check the session") and work.chat()[1] is False
    work.gain(user("And how is the title?"), says("It is fine."))    # his own line there, and not the answer
    work.tick(400)
    work.tick(400)
    assert work.agent() == []


def test_a_session_that_goes_on_after_a_restart_answers_them(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1", text="Command aborted"), user(WORDS), ABORTED)
    work.tick()
    work.gain(user("Go on where you were."), says("Both pages are in order."))  # as he types it there
    work.rests()
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


def test_a_session_that_ended_in_the_middle_of_a_call_did_not_take_them(tmp_path):
    work = queued(tmp_path)
    for change in (dict(working=False), dict(dialog=DIALOG)):        # one listing that says so, and its pane is there
        for name, value in change.items():
            setattr(work.pane, name, value)
        work.tick(15, status="error")
        assert work.said() == ("sent", QUEUED)
    work.pane.fail.add("look")
    for status in ("running", "waiting"):                            # a pane that cannot be seen says nothing alone
        work.tick(15, status=status)
        assert work.said() == ("sent", QUEUED)
    work.tick(15, status="stopped")
    assert work.said() == ("held_uncertain", HELD)
    work = queued(tmp_path / "gone", park=True)
    del work.ctx.catalog.listed[SID]                                 # and so is one that is listed no more
    for _ in range(2):                                               # by two listings, two minutes apart
        assert work.said() == ("sent", QUEUED)
        work.tick(130)
    assert work.said() == ("held_uncertain", HELD) and work.chat()[1]


def test_a_night_in_which_its_host_was_away_counts_for_no_waiting_message(tmp_path):
    """A laptop, its lid closed over a command: the words are taken as it goes on, seconds after it is back."""
    work = queued(tmp_path, far=True)
    work.tick(31)
    work.away = True
    work.tick(7 * 3600)
    work.away = False
    work.unread = ("on",)                                            # nor does a first reading that fails
    work.tick(31)
    work.unread = ()
    work.tick(31)
    assert work.said()[1].startswith(QUEUED)
    work.gain(ran("c1"), user(WORDS), says(REPORT))
    work.tick(31)
    assert work.said() == ("replied", None) and work.agent() == [REPORT]


def test_words_taken_and_answered_between_two_readings_after_more_than_six_hours_are_answered(tmp_path):
    work = queued(tmp_path)
    work.tick()
    work.gain(ran("c1"), user(WORDS), says(REPORT))
    work.tick(6 * 3600 + 60)
    assert work.said() == ("replied", None) and work.agent() == [REPORT]


def test_no_message_is_queued_for_ever(tmp_path):
    work = queued(tmp_path)                                          # Pi killed hard in mid-call, and started again
    work.pane.working = False
    for _ in range(35):
        work.tick(600, status="waiting")
        assert work.said() == ("sent", QUEUED)
    work.gain(ran("c1"), calls(call("c2")))                          # but any line of the record begins the six hours
    for _ in range(35):
        work.tick(600)
        assert work.said() == ("sent", QUEUED)
    work.tick(1300)
    assert work.said() == ("held_uncertain", HELD)


@pytest.mark.parametrize("state, code", [("done_for_now", "done_for_now"), ("resolved_elsewhere", "superseded")])
def test_a_chat_that_is_out_of_the_list_comes_back_with_the_held_words_and_stays(tmp_path, state, code):
    """He put it away, or a question of the session's had taken it out."""
    work = queued(tmp_path)
    put_away(work, state, code)
    work.gain(ran("c1"), says("Done."))
    work.rests()
    assert work.said() == ("held_uncertain", HELD) and work.chat() == ("open", True, "john")


def test_an_error_that_pi_tries_again_holds_nothing_and_the_words_come_with_the_next_try(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1"), FAILED)
    work.tick()
    assert work.said() == ("sent", QUEUED)
    half = entry({**FAILED["message"], "content": [{"type": "text", "text": "Both pages a"}]})
    work.gain(user(WORDS), half, says("Back again."))                # what the failed request had said is no answer
    assert work.tick() == 1 and work.tick() == 0 and work.agent() == ["Back again."]
    work = at_rest(tmp_path / "job", JOB)                            # nor is it the added word's
    work.gain(calls(call("c1")))
    assert work.john() == ("sent", QUEUED)
    work.gain(ran("c1"), user(WORDS), half, says("Back again."))
    for _ in range(3):
        work.tick()
    assert work.agent() == ["Back again."] and work.said(JOB) == ("replied", None)


@pytest.mark.parametrize("at_work", [False, True])
def test_the_first_message_to_a_session_that_has_no_record_yet_has_its_reply(tmp_path, at_work):
    """Pi writes its record with its first answer: until then there is none, and at work no end to read on from."""
    work = Work(tmp_path, status="running" if at_work else "waiting", working=at_work)
    next((tmp_path / "pi" / SID).iterdir()).unlink()
    typing(work.ctx, lambda *typed: None, {**UNVERIFIED, "submitted": True, "delivery": "submitted"})
    work.ctx.run_text = work.pane.local
    got = work.john(park=True)
    assert [stdin for _, stdin in work.ctx.calls] == [WORDS] * (not at_work)  # and no reading of agent-deck's
    if at_work:
        assert got == ("held_unsent", "Not sent: the session is working")
        return
    assert got == ("sent", TAKEN)
    work.tick()
    work.gain(user(WORDS), says(REPORT))
    work.tick()
    assert work.said() == ("replied", None) and work.agent() == [REPORT] and work.chat()[1]


def test_words_taken_after_more_than_an_hour_have_their_own_hour_for_the_reply(tmp_path):
    work = queued(tmp_path)
    work.tick(4000)
    work.gain(ran("c1"), user(WORDS), calls(call("c2")))
    work.tick()
    work.gain(ran("c2"), calls(call("c2")))
    work.tick(3500)
    assert work.said() == ("sent", TAKEN)
    work.tick(200)
    assert work.said() == ("held_no_reply", "Held: no reply yet; check the session")
    work.gain(ran("c2"), goes_on("Both pages are in order.", "c3"))  # and a day for a late one, as any message
    work.tick(400)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


# Several prompts.

@pytest.mark.parametrize("far", [False, True])
def test_two_messages_that_pi_takes_together_have_one_answer_and_their_chat_comes_back_with_it(tmp_path, far):
    work = queued(tmp_path, park=True, far=far)
    work.tick(20)                                                    # another host's record is read by a clock of each
    assert work.john("And the third.", park=True)[1].startswith(QUEUED)
    work.gain(ran("c1"), user(WORDS), user("And the third."), says("All three are in order."))
    for _ in range(8):
        work.tick(5)
        with txn(work.ctx.db):                                       # rule 10, as the engine's tick applies it
            chat = get_item(work.ctx.db, CHAT)
            if chat["stream"] is not None and chat["chat"]["turn"] == "agent":
                put_item(work.ctx.db, close(chat, "resolved_elsewhere", "moved_on", work.ctx.clock.now(),
                                            work.ctx.cfg.tz), work.ctx.clock.now(), work.ctx.tag_key)
    assert work.said() == work.said("And the third.") == ("replied", None)
    assert work.agent() == ["All three are in order."] and work.chat() == ("open", True, "john")
    assert [row["state"] for row in work.ctx.db.execute("SELECT state FROM conductor_sends")] == ["replied"] * 2


@pytest.mark.parametrize("texts", [("Go on.", "Go on."), ("Go on.\nAnd check page two.", "Go on.")])
@pytest.mark.parametrize("apart", [False, True])
@pytest.mark.parametrize("read", [False, True])                      # the first one's prompt, before the second is sent
def test_the_same_words_sent_twice_are_each_their_own_prompts(tmp_path, texts, apart, read):
    first, second = texts
    work = queued(tmp_path, text=first)
    if read:                                                         # taken, and not read by the gateway yet
        work.gain(ran("c1"), user(first), goes_on("Going on.", "c2"))
    assert work.john(second)[1] == QUEUED
    if not read:
        work.tick()
        work.gain(ran("c1"), user(first), *([goes_on("Going on.", "c2"), ran("c2")] if apart else []))
    else:
        work.gain(ran("c2"))
    work.gain(user(second), says("All of it is done."))
    for _ in range(3):
        work.tick()
    assert [state for state, _ in [*work.his(first), *work.his(second)]] == ["replied"] * (4 if first == second else 2)
    assert work.agent() == (["Going on."] if apart or read else []) + ["All of it is done."]


@pytest.mark.parametrize("far", [False, True])                       # and a host that gives no more of its record then
def test_the_first_ones_prompt_that_comes_while_the_second_of_the_same_words_is_sent_is_the_first_ones(tmp_path, far):
    work = queued(tmp_path, ASKED, status="waiting", text="Go on.", far=far)
    looks = work.pane.did.count("look")                              # the record's end is read, and then the pane

    def comes(name):
        if work.pane.did.count("look") == looks + 1 and len(work.entries) == 1:
            work.gain(user("Go on."), calls(call("c1")))
            work.unread = ("on",)
    work.pane.before = comes
    assert work.john("Go on.")[1].startswith(QUEUED)
    work.unread = ()
    work.gain(ran("c1"), says("One is done."), user("Go on."), says("Both are done."))
    for _ in range(4):
        work.tick(31)
    assert work.his("Go on.") == [("replied", None)] * 2 and work.agent() == ["One is done.", "Both are done."]


def test_the_same_words_again_and_again_are_each_their_own_prompts(tmp_path):
    work = queued(tmp_path, text="Go on.")
    work.gain(ran("c1"), user("Go on."), calls(call("c2")))
    work.tick()                                                      # the first is taken, and the turn says no word yet
    for _ in range(3):
        assert work.john("Go on.")[1] == QUEUED
    for n in (3, 4, 5):
        work.gain(ran(f"c{n - 1}"), user("Go on."), goes_on(f"That was step {n}.", f"c{n}"))
    work.tick()
    assert work.his("Go on.") == [("replied", None)] * 4 and work.agent() == [f"That was step {n}." for n in (3, 4, 5)]


def test_words_that_pi_gave_back_are_ahead_of_none_at_rest(tmp_path):
    """Escape, and he cleared the editor there: he sends them again before the first ones are held."""
    work = queued(tmp_path)
    work.gain(ran("c1", text="Command aborted"), ABORTED)
    work.pane.working = False
    work.ctx.catalog.listed[SID] = dataclasses.replace(work.session, status="waiting")
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    assert work.john() == ("sent", TAKEN)
    work.entries.append(user(WORDS))
    work.gain(says("Both pages are in order."))
    work.tick()
    assert work.his() == [("replied", None)] * 2


def another(work, **values):
    """A send more, as the newest is but for `values`, put into the store."""
    values = {**dict(work.row()), "send_id": str(uuid.uuid4()), "message_id": None, **values}
    work.ctx.db.execute(f"INSERT INTO conductor_sends ({', '.join(values)}) VALUES ({', '.join('?' * len(values))})",
                        tuple(values.values()))


def test_a_message_that_is_on_its_way_still_is_a_later_one(tmp_path, monkeypatch):
    monkeypatch.setattr(conductor, "settle_cut_off", lambda ctx, now: None)  # as one whose send still runs is let be
    work = queued(tmp_path)
    another(work, state="sending", prompt="And the third.")
    work.gain(ran("c1"), user(WORDS), user("And the third."), says("All three are in order."))
    work.tick()
    assert work.said() == ("replied", None) and work.agent() == []


def test_the_report_comes_once_though_the_added_words_send_still_ran_as_they_were_read(tmp_path, monkeypatch):
    monkeypatch.setattr(conductor, "settle_cut_off", lambda ctx, now: None)
    work = at_rest(tmp_path, JOB)
    work.gain(calls(call("c1")))
    assert work.john() == ("sent", QUEUED)
    row = dict(work.row())
    kept = "UPDATE conductor_sends SET state = ?, baseline = ? WHERE send_id = ?"
    state = json.loads(row["baseline"])
    del state["state"]["into"]                                       # which it is given once the send has ended
    work.ctx.db.execute(kept, ("sending", json.dumps(state), row["send_id"]))
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    work.ctx.db.execute(kept, (row["state"], row["baseline"], row["send_id"]))
    work.gain(ran("c2"), says(REPORT))
    for _ in range(3):
        work.tick()
    assert work.agent() == [FIRST, REPORT]


def test_two_messages_of_which_the_record_shows_neither_yet_share_the_turn_that_they_begin(tmp_path):
    """A slow `input` hook has the first still, and the record ends with the turn before: Pi takes both at once then."""
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    typing(work.ctx, lambda *typed: None, {**UNVERIFIED, "submitted": True, "delivery": "submitted"})
    work.ctx.run_text = work.pane.local
    assert work.john(JOB) == ("sent", TAKEN)
    work.pane.working = True
    assert work.john() == ("sent", QUEUED)
    work.gain(user(JOB), user(WORDS), goes_on(FIRST, "c1"), ran("c1"), says(REPORT))
    for _ in range(3):
        work.tick()
    assert work.agent() == [REPORT] and work.said(JOB) == work.said() == ("replied", None)


def test_a_line_typed_at_the_terminal_right_after_his_words_leaves_them_their_answer(tmp_path):
    for n, more in enumerate(([], [user("Go on.")])):                # the words of an earlier message of his among them
        work = Work(tmp_path / str(n), ASKED, says("Done."), user("Go on."), calls(call("c1")))
        assert work.john("Go on.", park=True) == ("sent", QUEUED)
        work.gain(ran("c1"), user("Go on."), goes_on("Going on.", "c1"))
        assert work.tick() == 1 and work.john(park=True) == ("sent", QUEUED)
        work.gain(ran("c1"), user(WORDS), user("Look at the title too."), *more)
        work.tick()
        assert work.said() == ("sent", TAKEN)
        work.gain(says("Both pages are in order. Shall I commit?"))
        assert work.tick() == 1 and work.chat()[1]
        assert work.agent()[1:] == ["Both pages are in order. Shall I commit?"]


def test_a_second_message_that_comes_between_an_error_and_pis_next_try_tells_the_first_of_no_error(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), FAILED)
    work.tick()
    assert work.john("And the third.") == ("sent", QUEUED)
    work.gain(user("And the third."), says("All three are in order."))
    work.tick()
    assert work.said() == work.said("And the third.") == ("replied", None)
    assert work.agent() == ["All three are in order."]
    work = queued(tmp_path / "for good")                             # and one that ends the turn is told as ever
    work.gain(ran("c1"), user(WORDS), FAILED)
    work.rests()
    assert work.said() == ("held_no_reply", "Sent; the session's turn ended in an error (HTTP 529)")


def test_the_answer_of_a_message_at_rest_is_its_turns_end_and_not_what_its_goal_does_after(tmp_path):
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    assert work.john() == ("sent", TAKEN)
    work.entries.append(user(WORDS))
    work.gain(goes_on("Let me look.", "c1"), ran("c1"))
    assert work.tick() == 0
    work.gain(says("Both pages are in order."), RESUMED, calls(call("c3")), ran("c3"), says("The next step is done."))
    assert work.tick() == 1 and work.agent() == ["Both pages are in order."]
    work = Work(tmp_path / "wordless", ASKED, says("Done."), status="waiting", working=False)
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    work.john()
    work.entries.append(user(WORDS))
    work.gain(says(""), RESUMED, says("Both pages are in order."))   # a turn that said nothing is no answer yet
    assert work.tick() == 1 and work.agent() == ["Both pages are in order."]


def test_a_second_message_ends_the_first_one_at_rest_that_has_no_word_yet(tmp_path):
    """Seconds apart, the listing still from before both: neither goes blind, and the one answer is the second's."""
    work = Work(tmp_path, ASKED, says("Done."), status="waiting", working=False)
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(WORDS))
    work.ctx.run_text = work.pane.local
    assert work.john(park=True) == ("sent", TAKEN)
    work.entries.append(user(WORDS))
    work.pane.working = True
    assert work.john("And the third.", park=True) == ("sent", QUEUED) and len(sends(work.ctx)) == 1
    work.gain(user("And the third."), says("All three are in order."))
    work.tick()
    assert work.said() == work.said("And the third.") == ("replied", None) and work.chat()[1]
    assert work.agent() == ["All three are in order."]


# A job of his, and a word that he adds to it.

def plays(work, *steps, apart=True):
    """The turn goes on by `steps`: a text of his, which he sends into the work and Pi takes at the next step, or what
    the assistant says, with a call, or, as the last of a turn, a tuple. The gateway reads after each, or, not `apart`,
    not before the end. What the agent said in the chat, in its order, comes back."""
    waiting, calling = [], None
    for n, step in enumerate(steps):
        if step in (WORDS, THIRD):
            assert work.john(step, park=True)[1].startswith(QUEUED)
            waiting.append(step)
            continue
        if calling is not None:
            work.gain(ran(calling), *map(user, waiting))
            waiting = []
        calling = None if isinstance(step, tuple) else f"s{n}"
        work.gain(*(says(one) for one in step) if calling is None else [goes_on(step, calling)])
        if calling is None:
            work.gain(*map(user, waiting))
            waiting = []
        if apart:
            work.tick(31)
    for _ in range(3):
        work.tick(31)
    return work.agent()


@pytest.mark.parametrize("far", [False, True])
@pytest.mark.parametrize("apart", [True, False])
@pytest.mark.parametrize("steps, said", [
    ((START, WORDS, FIRST, "", (REPORT,)), [FIRST, REPORT]),
    (("", WORDS, "", "", (REPORT,)), [REPORT]),                      # it says nothing but the report
    (("", WORDS, FIRST, "", (REPORT,)), [FIRST, REPORT]),
    ((START, WORDS, "", "", (REPORT,)), [START, REPORT]),            # the report is what it says to the added word
    ((START, WORDS, (FIRST,)), [START, FIRST]),                      # and so are the turn's last words here
    (("", WORDS, FIRST, THIRD, "And that.", (REPORT,)), [FIRST, "And that.", REPORT]),
    (("", WORDS, THIRD, FIRST, "", (REPORT,)), [FIRST, REPORT]),
    ((WORDS, (START,), FIRST, (REPORT,)), [START, REPORT]),          # it was writing its one answer: a turn of its own
    ((WORDS, THIRD, (START,), FIRST, (REPORT,)), [START, REPORT])])  # and one for both
def test_the_turns_last_words_answer_the_job_and_the_first_ones_after_it_a_word_that_he_added(
        tmp_path, steps, said, apart, far):
    work = at_rest(tmp_path, JOB, far=far)
    assert plays(work, *steps, apart=apart) == said
    assert work.chat() == ("open", True, "john")
    assert {row["state"] for row in work.ctx.db.execute("SELECT state FROM conductor_sends")} == {"replied"}


def test_what_was_said_between_two_added_words_is_the_jobs_where_the_turn_ends_with_the_seconds_answer(tmp_path):
    work = at_rest(tmp_path, JOB)
    assert plays(work, "", WORDS, FIRST, "Now the links.", THIRD, (REPORT,)) == [FIRST, "Now the links.", REPORT]


@pytest.mark.parametrize("op", [SUGGESTED_OP, WARDEN_OP, "resend"])
def test_so_does_the_turn_of_an_answer_that_was_a_message(tmp_path, op):
    assert plays(at_rest(tmp_path, JOB, op=op), START, WORDS, FIRST, (REPORT,)) == [FIRST, REPORT]


def test_a_job_with_its_report_to_come_is_no_message_that_waits(tmp_path):
    """The chat is back with the first answer, and stays though the session works on (rule 10)."""
    work = at_rest(tmp_path, JOB)
    work.gain(goes_on(START, "c1"))
    work.tick()
    assert work.chat() == ("done_for_now", False, "agent") and work.john(park=True) == ("sent", QUEUED)
    work.gain(ran("c1"), user(WORDS))
    work.tick()
    assert work.chat()[2] == "agent"
    work.gain(goes_on(FIRST, "c2"))
    work.tick()
    assert work.chat() == ("open", True, "john") and work.said(JOB) == ("sent", TAKEN)
    assert work.john(THIRD, park=True) == ("sent", QUEUED) and work.chat()[2] == "agent"
    work = at_rest(tmp_path / "alone", JOB)
    another(work, state="replied")                                   # none that went into its turn: it waits as before
    assert conductor._turn_of(work.ctx.db, CHAT) == "agent"


@pytest.mark.parametrize("begins", [RESUMED, user("And the title?"), {
    "type": "custom_message", "customType": "subagent-result", "id": "n01", "content": "The agent is done.",
    "timestamp": RESUMED["timestamp"]}])
def test_what_a_goal_or_another_does_after_the_turn_is_no_answer_to_the_job(tmp_path, begins):
    after = [calls(call("g1")), ran("g1"), says("The next step is done.")]
    for n in range(begins["type"] == "custom_message" and begins is not RESUMED, 2):
        work = at_rest(tmp_path / str(n), JOB)
        if n:                                                        # with an added word, and alone
            work.gain(calls(call("c1")))
            assert work.john() == ("sent", QUEUED)
        work.gain(*[ran("c1"), user(WORDS)] * n, says(REPORT), begins, *after)
        for _ in range(3):
            work.tick()
        assert work.agent() == [REPORT] and work.said(JOB) == ("replied", None)


@pytest.mark.parametrize("hour", [None, "at work", "away"])
def test_a_line_of_anothers_in_the_middle_of_that_turn_and_its_hour_lose_no_report(tmp_path, hour):
    """agent-mail's doorbell, say: it ended the job's part in the turn, whose end the added word's had left to it."""
    work = at_rest(tmp_path, JOB, far=hour == "away")
    work.gain(goes_on(START, "c1"))
    work.tick(31)
    assert work.john(park=True)[1].startswith(QUEUED)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick(31)
    work.tick(31)
    if hour is not None:                                             # and its host away all that hour, or not
        work.away = hour == "away"
        work.tick(3700)
        work.away = False
        assert work.said(JOB) == ("replied", None) and work.chat() == ("open", True, "john")
    work.gain(ran("c2"), goes_on("One more look.", "c3"), ran("c3"), user("[mail] 1 waits."), goes_on("Noted.", "c4"))
    work.tick(31)
    assert work.agent() == [FIRST]
    work.gain(ran("c4"), says(REPORT))
    for _ in range(3):
        work.tick(400)
    assert work.agent() == [FIRST, REPORT]
    assert {row["state"] for row in work.ctx.db.execute("SELECT state FROM conductor_sends")} == {"replied"}


def test_a_question_with_which_the_agent_stopped_its_goal_is_the_jobs_answer_and_what_follows_his_reply_the_replys(
        tmp_path):
    """No message ends that turn but the call; he answers at rest, by agent-deck, and that begins another."""
    asks = {"type": "text", "text": "It needs a title. Which one?"}
    work = Work(tmp_path, ASKED, calls(call("c1")))
    assert work.john() == ("sent", QUEUED)
    work.gain(ran("c1"), says("Page zero is written."), user(WORDS), calls(call("c2")), ran("c2"),
              calls(asks, call("g1", "update_goal", status="blocked")), COMPLETED)
    work.tick()
    work.pane.working = False
    work.ctx.catalog.listed[SID] = dataclasses.replace(work.session, status="waiting")
    typing(work.ctx, work.record, UNVERIFIED, *work.entries, user(THIRD))
    work.ctx.run_text = work.pane.local
    assert work.john(THIRD) == ("sent", TAKEN) and len(sends(work.ctx)) == 1
    work.entries.append(user(THIRD))
    work.gain(goes_on("Then I set it.", "c3"), ran("c3"), says(REPORT))
    for _ in range(3):
        work.tick()
    assert work.agent() == [asks["text"], REPORT]


BLOCKED = entry({**COMPLETED["message"], "details": {"version": 3, "goal": {"id": "g", "status": "blocked"}}})
TITLE = "It needs a title. Which one?"
STOPS = [calls({"type": "text", "text": TITLE}, call("g1", "update_goal", status="blocked")), BLOCKED]


@pytest.mark.parametrize("queued", [False, True])
def test_the_question_beside_the_goals_own_stop_is_the_jobs_answer_once_the_session_rests(tmp_path, queued):
    """No message follows that call; and words of his that Pi had queued begin a run of their own right after it."""
    work = at_rest(tmp_path, JOB)
    work.gain(calls(call("c1")))
    assert not queued or work.john() == ("sent", QUEUED)
    work.gain(ran("c1"), *STOPS)
    work.tick(status="running")
    assert work.agent() == []                                        # (it may be refused, and the turn goes on then)
    if queued:
        work.gain(user(WORDS), goes_on(FIRST, "c2"), ran("c2"), says(REPORT))
        for _ in range(3):
            work.tick()
    else:
        work.rests()
    assert work.agent() == [TITLE, *[FIRST, REPORT] * queued] and work.said(JOB) == ("replied", None)


@pytest.mark.parametrize("begins", [RESUMED, user("[mail] 1 waits.")])
@pytest.mark.parametrize("job", [False, True])
def test_what_follows_the_goals_own_stop_is_no_word_of_that_turn(tmp_path, begins, job):
    """His Resume, or a line of another's, before the listing says that the session rests."""
    work = at_rest(tmp_path, JOB) if job else Work(tmp_path, ASKED)
    work.gain(calls(call("c1")))
    assert work.john() == ("sent", QUEUED)
    work.gain(ran("c1"), user(WORDS), *STOPS, begins, goes_on("On with it.", "c3"), ran("c3"), says(REPORT))
    for _ in range(4):
        work.tick()
    assert work.agent() == [TITLE] and work.said() == ("replied", None)
    assert not job or work.said(JOB) == ("replied", None)


def test_words_that_began_the_turn_which_an_added_ones_answer_ends_so_are_held_by_nothing(tmp_path):
    work = Work(tmp_path, ASKED, says("Done."))
    assert work.john() == ("sent", QUEUED)                           # while the last hooks run: they begin the next turn
    work.gain(user(WORDS), calls(call("c1")))
    assert work.john(THIRD) == ("sent", QUEUED)
    work.gain(ran("c1"), user(THIRD), *STOPS)
    work.rests()
    assert work.agent() == [TITLE] and work.said() == work.said(THIRD) == ("replied", None)


def test_a_stop_of_the_goal_that_was_refused_ends_no_turn(tmp_path):
    work = at_rest(tmp_path, JOB)
    work.gain(*STOPS)
    for _ in range(3):
        work.tick(status="running")
    work.gain(goes_on("Now I found the key.", "c2"), ran("c2"), says(REPORT))
    work.tick()
    assert work.agent() == [REPORT]


@pytest.mark.parametrize("mail", [False, True])
def test_words_that_come_while_the_turns_last_hooks_run_begin_a_turn_of_their_own(tmp_path, mail):
    """Whose end is their answer, though a line of another's comes in the middle of it."""
    work = Work(tmp_path, ASKED, says("Done."))
    assert work.john() == ("sent", QUEUED)
    work.gain(user(WORDS), goes_on(FIRST, "c1"))
    work.tick()
    assert work.agent() == [] and work.said() == ("sent", TAKEN)
    work.gain(ran("c1"), *[user("[mail] 1 waits."), goes_on("Noted.", "c2"), ran("c2")] * mail, says(REPORT))
    work.tick()
    assert work.agent() == [REPORT]


def test_an_error_that_pi_tries_again_with_the_added_word_ends_the_job_no_sooner(tmp_path):
    work = at_rest(tmp_path, JOB)
    work.gain(goes_on(START, "c1"), ran("c1"), FAILED)
    work.tick()
    assert work.john() == ("sent", QUEUED)
    work.gain(user(WORDS), goes_on(FIRST, "c2"), ran("c2"), says(REPORT))
    for _ in range(2):
        work.tick()
    assert work.agent() == [FIRST, REPORT] and work.said(JOB) == work.said() == ("replied", None)


# And a turn that no message of his began: it has a second answer, its last words.

@pytest.mark.parametrize("far", [False, True])
def test_the_turns_last_words_follow_the_first_and_his_chat_comes_back_for_each(tmp_path, far):
    work = queued(tmp_path, park=True, far=far)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick(31)
    assert work.agent() == [FIRST] and work.said() == ("replied", None) and work.chat() == ("open", True, "john")
    put_away(work)
    work.gain(ran("c2"), goes_on("One more look.", "c3"))
    work.tick(31)
    assert work.agent() == [FIRST] and work.chat()[1] is False
    work.unread = ("on",)                                            # by the record's tail, where its place gives none
    work.tick(31)
    assert work.agent() == [FIRST]
    work.gain(ran("c3"), FAILED, says(REPORT))                       # a request that Pi made again
    work.tick(31)
    assert work.agent() == [FIRST, REPORT] and work.chat() == ("open", True, "john")
    assert work.said() == ("replied", None)
    assert answers_john(work.ctx.db, get_item(work.ctx.db, CHAT))    # so that no reading of it takes it from him
    reads = work.reads
    work.gain(user("And now?"), says("Nothing more."))
    for _ in range(3):
        work.tick(400)
    assert work.agent() == [FIRST, REPORT] and work.reads == reads


@pytest.mark.parametrize("ends", [[says(FIRST)], [goes_on(FIRST, "c2"), ran("c2"), says("")],
                                  [goes_on(FIRST, "c2"), ran("c2"), FAILED],
                                  [goes_on(FIRST, "c2"), ran("c2", text="Command aborted"), ABORTED],
                                  [goes_on(FIRST, "c2"), ran("c2"), calls(call("g1", "update_goal")), COMPLETED]])
def test_a_turn_that_says_no_more_ends_in_silence(tmp_path, ends):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), *ends)
    work.tick()
    put_away(work)
    work.rests()
    assert "late" not in json.loads(work.row()["baseline"])          # it is read no more
    work.gain(user("[mail] 1 waits."), says("Nothing new."))         # another turn
    work.rests()
    assert work.agent() == [FIRST] and work.chat()[1] is False and work.said() == ("replied", None)


def test_first_and_last_words_that_are_read_at_once_come_in_their_order(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"), ran("c2"), says(REPORT))
    for _ in range(3):
        work.tick()
    assert work.agent() == [FIRST, REPORT]


@pytest.mark.parametrize("apart", [True, False])
@pytest.mark.parametrize("steps, said", [
    (("One more look.", THIRD, "I take it too.", (REPORT,)), [FIRST, "I take it too.", REPORT]),
    ((THIRD, "", (REPORT,)), [FIRST, REPORT])])
def test_of_several_messages_in_such_a_turn_the_newest_has_its_end(tmp_path, steps, said, apart):
    assert plays(Work(tmp_path, ASKED), WORDS, "", FIRST, *steps, apart=apart) == said


def test_a_line_that_is_none_of_his_does_not_end_it_while_it_goes_on(tmp_path):
    """agent-mail's doorbell, say, or what he types at the terminal."""
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    work.gain(ran("c2"), goes_on("One more look.", "c3"), ran("c3"), user("[mail] 1 waits."), goes_on("Noted.", "c4"))
    work.tick()
    assert work.agent() == [FIRST]
    work.gain(ran("c4"), says(REPORT), user("[mail] 2 wait."), says("Nothing new."))
    work.tick()
    work.tick()
    assert work.agent() == [FIRST, REPORT]


@pytest.mark.parametrize("more", [False, True])
def test_a_goals_next_round_is_no_word_of_that_turn(tmp_path, more):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), *([goes_on(FIRST, "c2"), ran("c2"), says(REPORT)] if more else [says(FIRST)]),
              RESUMED, goes_on("The next step.", "c3"), ran("c3"), says("The next step is done."))
    for _ in range(3):
        work.tick()
    assert work.agent() == [FIRST, REPORT][:1 + more]


def test_the_last_words_beside_the_call_that_completes_the_goal_come_once_the_session_rests(tmp_path):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    work.gain(ran("c2"), calls({"type": "text", "text": REPORT}, call("g1", "update_goal", status="complete")),
              COMPLETED)
    work.tick()
    assert work.agent() == [FIRST]
    work.rests()
    assert work.agent() == [FIRST, REPORT]


@pytest.mark.parametrize("end", ["gone", "six hours", "a day", "restart"])
def test_nothing_waits_for_a_message_that_has_its_first_answer(tmp_path, end):
    work = queued(tmp_path)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    db = work.ctx.db
    assert not conductor.words_wait(db, SID) and not send_in_flight(db, SID) and work.chat()[2] == "john"
    work.gain(ran("c2"), goes_on("One more look.", "c3"))
    work.tick()
    if end in ("six hours", "a day"):                                # the gateway itself away, say
        work.tick(6 * 3600 + 60 if end == "six hours" else 86460)
    elif end == "restart":
        work.restarted()
    else:
        listed = work.ctx.catalog.listed.copy()
        work.ctx.catalog.listed.clear()
        for _ in range(3):
            work.tick(130)
        work.ctx.catalog.listed.update(listed)
    assert ("One more look." in work.row()["baseline"]) == (end == "restart")  # nor are the session's words kept
    work.gain(ran("c3"), says(REPORT))
    for _ in range(3):
        work.tick(31)
    assert work.agent() == [FIRST, REPORT][:1 + (end == "restart")] and work.said() == ("replied", None)


def test_the_end_of_a_job_that_was_held_after_its_hour_comes_by_the_word_that_he_adds(tmp_path):
    work = at_rest(tmp_path, JOB)
    work.gain(goes_on(START, "c1"))
    work.tick()
    work.tick(3700)
    assert work.said(JOB) == ("held_no_reply", "Held: no reply yet; check the session")
    assert work.john() == ("sent", QUEUED)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick(400)
    work.gain(ran("c2"), says(REPORT))
    for _ in range(3):
        work.tick(400)
    assert work.agent() == [FIRST, REPORT]


# A session of another host.

def test_another_hosts_session_takes_them_by_its_scripts_and_its_record_is_read_twice_a_minute(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    assert work.john() == ("sent", QUEUED + " \u00b7 outcome may be unconfirmed")
    assert work.pane.did == ["look", "paste", "enter"] and work.pane.entered == [WORDS]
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


def test_a_host_that_is_away_costs_no_command_and_says_nothing_of_his_words(tmp_path):
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    assert work.john(park=True)[0] == "sent"
    work.tick(5)                                                     # its record read, and the next time in 30 s
    work.gain(ran("c1"), user(WORDS), says("Both pages are in order."))
    work.tick(10, status="waiting")                                  # listed at rest meanwhile
    work.away, before = True, work.reads
    for _ in range(120):
        work.tick(30)
    assert work.reads == before and work.said()[1].startswith(QUEUED) and work.chat()[1] is False
    work.away = False
    work.tick(30)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]
    work = queued(tmp_path / "taken", far=True)                      # and so it is once they are taken
    work.gain(ran("c1"), user(WORDS), calls(call("c2")))
    work.tick(31)
    assert work.said() == ("sent", TAKEN)
    work.away, before = True, work.reads
    for _ in range(65):
        work.tick(61)
    assert work.reads == before and work.said() == ("sent", TAKEN)
    assert conductor._poll_due(work.ctx, {**dict(work.row()), "baseline": '{"own_way": true}'})  # (not so any other)
    work.away = False
    work.gain(ran("c2"), says("Both pages are in order."))
    work.tick(30)
    assert work.said() == ("replied", None)


@pytest.mark.parametrize("unread", [("tail",), ("on",), ("tail", "on")])
def test_a_record_that_could_not_be_read_says_nothing_either(tmp_path, unread):
    """The session listed at rest and its editor still: whether a call waits, or whether they came, is not known."""
    work = Work(tmp_path, ASKED, calls(call("c1")), far=True)
    work.john()
    work.gain(ran("c1"), calls(call("c2")))
    work.tick(5)
    work.unread, work.pane.working = unread, False
    for _ in range(3):
        work.tick(70, status="waiting")
        assert work.said()[1].startswith(QUEUED)
    work.gain(ran("c2"), user(WORDS), says("Both pages are in order."))
    if unread == ("on",):                                            # but the tail alone shows them too
        work.tick(70, status="waiting")
        assert work.said() == ("replied", None)
        return
    for _ in range(4):
        work.tick(70, status="waiting")
        assert work.said()[0] == ("sent" if "on" in unread else "replied")
    work.unread = ()
    work.tick(70)
    assert work.said() == ("replied", None) and work.agent() == ["Both pages are in order."]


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

def test_a_pi_sessions_prompt_is_his_text_by_its_whole_lines(tmp_path):
    for said, text in (("Fix it.\n\n---\nUse a workflow.", " Fix it. "), ("a    b\n  c", "a\tb\n  c"),
                       ("Fix it.", "Fix it. #high"), ("Fix it. #high", "Fix it. #high"), ("Fix #3", "Fix #3"),
                       ("#high", "#high"), ("Fix it. #high\n\n---\nUse a workflow.", "Fix it. #high")):
        assert conductor.same_words(said, text, "pi") and prompts_of([json.dumps(user(said))], "pi", text) == 1, said
        reply = turn_of([json.dumps(one) for one in (user(said), says("Done."))], "pi", text, None).found()
        assert reply == ("Done.", True), said
    for said, text in (("Then fix it.", "Fix it."), ("Fix", "Fix it."), ("", "Fix it."), ("Go on.", "#high"),
                       ("Fix it. And more.", "Fix it."), ("Fix it. And more.", "Fix it. #high"),
                       ("Good, now write the notes.", "Go")):
        assert not conductor.same_words(said, text, "pi"), said
    assert not conductor.same_words("Fix it.\nAnd more.", "Fix it.", "claude")  # of which nothing of the kind is known


# What its last reading found (round 4).

NETWORK = [FAILED] * 4                                               # Pi's own tries, before pi-goal-x's event
LINE = user("A line at the terminal.")


def job(tmp_path, start=START, **more):
    """A job of his at rest that has said `start`, and a word that he added to it, queued."""
    work = at_rest(tmp_path, JOB, **more)
    seconds = 31 if more.get("far") else 5
    work.gain(goes_on(start, "c1"))
    work.tick(seconds)
    assert work.john(park=True)[1].startswith(QUEUED)
    return work


def ask_of(work):
    return get_item(work.ctx.db, CHAT)["ask"]


def test_a_goal_that_recovers_after_an_error_brings_the_report_all_the_same(tmp_path):
    work = at_rest(tmp_path / "job", JOB)
    work.gain(goes_on(START, "c1"))
    work.tick(status="running")
    added = queued(tmp_path / "added")
    added.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    added.tick()
    for one, call_id in ((work, "c1"), (added, "c2")):
        one.gain(ran(call_id), *NETWORK)
        one.tick(status="running")
        one.gain(RESUMED, goes_on("On with it.", "c3"))
        one.tick(status="running")
        one.gain(ran("c3"), says(REPORT))
        for _ in range(5):
            one.tick(400)
    assert work.agent() == [REPORT] and added.agent() == [FIRST, REPORT]


def test_a_line_at_the_terminal_between_an_error_and_the_next_try_ends_neither_turn(tmp_path):
    word = queued(tmp_path / "word", park=True)
    word.gain(ran("c1"), user(WORDS), FAILED)
    word.tick()
    word.gain(LINE, goes_on(FIRST, "c2"))
    word.tick(status="running")
    word.gain(ran("c2"), says(REPORT))
    work = job(tmp_path / "job")
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick(); work.tick()
    work.gain(ran("c2"), FAILED)
    work.tick()
    work.gain(LINE, goes_on("Noted.", "c3"), ran("c3"), says(REPORT))
    for one in (word, work):
        for _ in range(4):
            one.tick(400)
        assert one.agent() == [FIRST, REPORT]


def test_words_right_behind_the_goals_event_went_into_its_next_step(tmp_path):
    work = queued(tmp_path, park=True)
    work.gain(ran("c1"), says("Step one is done."), RESUMED, user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    assert work.agent() == [FIRST] and work.said() == ("replied", None)


@pytest.mark.parametrize("ends", ["the goal's stop", "Escape", "the goal completed"])
def test_older_words_that_come_after_the_added_ones_answer_leave_its_question_in_the_row(tmp_path, ends):
    work = job(tmp_path)
    if ends == "the goal's stop":
        work.gain(ran("c1"), user(WORDS), *STOPS)
    elif ends == "Escape":
        work.gain(ran("c1"), user(WORDS), goes_on(TITLE, "c2"))
        work.tick()
        work.gain(ran("c2", text="Command aborted"), ABORTED)
    else:
        work.gain(ran("c1"), user(WORDS), calls({"type": "text", "text": REPORT}, call("g1", "update_goal",
                                                                                      status="complete")), COMPLETED)
    work.tick()
    asked = ask_of(work)
    assert asked is not None
    work.rests()
    assert work.agent()[-1] == START and ask_of(work) == asked and work.chat()[1:] == (True, "john")


def test_the_report_that_comes_a_round_after_the_added_ones_answer_asks_its_question(tmp_path):
    work = job(tmp_path)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"))
    work.tick()
    work.gain(ran("c2"), says(REPORT))
    work.tick()
    work.rests()
    assert work.agent() == [FIRST, REPORT] and ask_of(work) == "Shall I commit?"


def short_tail(work, keep):
    """Another host's `tail` as its script gives it, the end of the record alone: its last `keep` lines."""
    was = work.ctx.run

    async def far(argv, *, stdin=None, **more):
        got = await was(argv, stdin=stdin, **more)
        if stdin == pinative.REMOTE_SCRIPT and isinstance(got.data, dict) and "tail" in (got.data.get(SID) or {}):
            got.data[SID]["tail"] = [*got.data[SID]["tail"][:-1][-keep:], ""]
        return got
    work.ctx.run = far


@pytest.mark.parametrize("ended, keep", [(False, 8), (True, 8), (True, 1)])
def test_one_failed_read_from_its_place_does_not_hold_words_that_were_taken(tmp_path, ended, keep):
    """The tail does not reach back to his words, of which an earlier poll knows."""
    work = queued(tmp_path, far=True, park=True)
    work.tick(31)
    work.gain(ran("c1"), user(WORDS), *[one for n in range(2, 12) for one in (calls(call(f"c{n}")), ran(f"c{n}"))])
    work.tick(31)
    if ended:
        work.gain(says(REPORT))
        work.pane.working = False
        work.tick(12, status="waiting")
    short_tail(work, keep)
    work.unread = ("on",)
    work.tick(31)
    assert work.said()[0] != "held_uncertain"
    work.unread = ()
    if not ended:
        work.gain(says(REPORT))
    for _ in range(4):
        work.tick(31)
    assert work.agent() == [REPORT] and work.said() == ("replied", None)


@pytest.mark.parametrize("taken", [False, True])
def test_words_whose_session_went_on_to_another_record_are_held(tmp_path, taken):
    """`/new` at the terminal: at once where Pi had not taken them; else at their hour, for want of a reply."""
    work = queued(tmp_path, park=True)
    work.tick(12)
    if taken:
        work.gain(ran("c1"), user(WORDS))
        work.tick(12)
    folder = work.ctx.pinative.roots[0] / SID
    old = next(folder.iterdir())
    new = folder / ("2099" + old.name[4:])
    new.write_text(old.read_text().splitlines()[0] + "\n")
    os.utime(new, (4e9, 4e9))
    work.rests()
    if taken:
        assert work.said() == ("sent", TAKEN)
        work.tick(3700)
        assert work.said() == ("held_no_reply", "Held: no reply yet; check the session")
    else:
        assert work.said()[0] == "held_uncertain" and work.chat()[1]


@pytest.mark.parametrize("off", [0, 5, 20, 25, 40, 55])
def test_the_report_comes_once_after_its_host_was_off_the_network(tmp_path, off):
    work = job(tmp_path, far=True)
    work.tick(31)
    work.away, before = True, work.reads
    for _ in range(60 + off // 5):
        work.tick(5)
    assert work.reads - before <= 14                                 # while it is away no poll is made any sooner
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"), ran("c2"), says(REPORT))
    work.away = False
    for _ in range(60):
        work.tick(5)
    assert work.agent() == [FIRST, REPORT]


@pytest.mark.parametrize("wait", [0, 60, 200])
def test_a_word_added_to_a_job_past_its_hour_brings_the_end_and_no_older_line_comes_after_it(tmp_path, wait):
    work = at_rest(tmp_path, JOB)
    work.gain(goes_on(START, "c1"))
    work.tick()
    work.tick(3700)
    assert work.said(JOB)[0] == "held_no_reply"
    for _ in range(wait // 5):
        work.tick(5)
    work.gain(ran("c1"), goes_on("I am at page nine of twenty.", "c2"))
    assert work.john()[1] == QUEUED
    work.gain(ran("c2"), user(WORDS), goes_on(FIRST, "c3"))
    work.tick(5)
    work.gain(ran("c3"), says(REPORT))
    for _ in range(100):
        work.tick(5)
    assert work.agent() == [FIRST, REPORT] and ask_of(work) == "Shall I commit?"


def test_a_job_past_its_hour_that_reported_before_his_word_went_into_another_turn_still_reports(tmp_path):
    work = at_rest(tmp_path, JOB)
    work.gain(goes_on(START, "c1"))
    work.tick()
    work.tick(3700)
    work.tick(5)
    work.gain(ran("c1"), says(REPORT), LINE, calls(call("c2")))
    work.tick(5, status="running")
    assert work.john()[1] == QUEUED
    work.gain(ran("c2"), user(WORDS), goes_on(FIRST, "c3"), ran("c3"), says("End of the other."))
    for _ in range(100):
        work.tick(5)
    assert sorted(work.agent()) == sorted([REPORT, FIRST, "End of the other."])


@pytest.mark.parametrize("off", [5, 20])
def test_both_are_read_in_one_round(tmp_path, off):
    """All of one session's rows on another host, whenever each was sent: else the later one's answer comes alone."""
    work = at_rest(tmp_path, JOB, far=True)
    work.gain(goes_on(START, "c1"))
    work.tick(31)
    work.tick(off)
    assert work.john(park=True)[1].startswith(QUEUED)
    work.gain(ran("c1"), user(WORDS), goes_on(FIRST, "c2"), ran("c2"), says(REPORT))
    for _ in range(60):
        work.tick(5)
    assert work.agent() == [FIRST, REPORT]
