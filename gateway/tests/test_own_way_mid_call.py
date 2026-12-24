"""Nothing is typed blind into a Pi session that is in the middle of a call (the coordinator's ruling of
2026-12-04, on the hazard that pi-warden's approval dialog made plain): a call that pi-warden holds in its dialog is
in the session's record exactly as a command that runs is, a call with no result, and an Enter that follows typed
text into that dialog takes the row it points at, which is Yes. So the gateway's own way reads the session's record
afresh, under the session's lock, before it types, and refuses `working` where the newest assistant message has any
call without a result, whatever agent-deck lists the session as and whatever the reader last kept of it. John's own
words alone go in then, by the gateway's own hand and only where Pi's editor is seen to take the keys (CC-235;
tests/test_into_work.py): here his words meet the dialog as it was captured, and an answer to a hold the rest.

The records are real files of the test's; agent-deck and the pane are scripted, and a send that reaches either is
seen in `ctx.calls` or in the pane's keys."""
import dataclasses
import json
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.executors import conductor, native
from agent_inbox.executors.conductor import send
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import NONE, PiNative
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.wardenheld import SEND_OP, WardenAsked
from agent_inbox.store import get_messages
from agent_inbox.suggested import SEND_OP as SUGGESTED_OP
from tests.helpers import client_for, enrol, make_ctx, run, settled, signed
from tests.test_claudenative import ask as claude_ask
from tests.test_claudenative import asst, prompt
from tests.test_conductor_route import NOW, SENT
from tests.test_native_answer import Catalog
from tests.test_own_way import UNVERIFIED, Readings, pi_ctx, sends, typing
from tests.test_piasks import PI, SID
from tests.test_pinative import ask, assistant, entry, header
from tests.test_pinative import write as write_pi
from tests.test_warden_reading import call, calls, held, ran, says
from tests.wardenboxes import WardenPane
from tests.wardenboxes import call as held_call

WORDS = "Go on, then."
PROMPT = entry({"role": "user", "content": [{"type": "text", "text": WORDS}]})
ASKED = entry({"role": "user", "content": [{"type": "text", "text": "Clean the tree."}]})


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def session_with(tmp_path, *more, status="waiting", tool="pi"):
    """A session whose record ends with `more`, listed by agent-deck as `status`, with nothing kept of it by the
    reader: `(ctx, session)`. agent-deck's send would write John's words to the record, as Pi does."""
    ctx, session, record = pi_ctx(tmp_path, status=status, tool=tool)
    kept = lambda *typed: record(*more, *typed)
    kept()
    reply = UNVERIFIED if tool == "pi" else {**SENT, "submitted": False, "delivery": "typed_not_submitted"}
    typing(ctx, kept, reply, PROMPT if tool == "pi" else prompt(WORDS))
    return ctx, session


def given(ctx, session, op=SEND_OP):
    got = run(send(ctx, session, WORDS, chat_id=f"chat:{SID}", op=op))
    return got["state"], got["code"]


def untouched(ctx):
    """No command of agent-deck's was run at all, no key went to the pane, and the pane was not so much as looked
    at: the record alone refused the send."""
    return ctx.calls == [] and ctx.pane.keys == [] and ctx.pane.looks == 0


# The refusal.

@pytest.mark.parametrize("status", ["waiting", "idle", "running", "starting"])
def test_a_call_with_no_result_refuses_the_send_whatever_agent_deck_lists_the_session_as(tmp_path, status):
    ctx, session = session_with(tmp_path, ASKED, calls(call("c9")), status=status)
    assert ctx.pinative.readings() == {}                             # the reader has kept nothing of it yet
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("op", ["more", "undo-decision", SEND_OP, SUGGESTED_OP])
def test_every_write_of_the_own_ways_but_his_own_words_is_refused_alike(tmp_path, op):
    ctx, session = session_with(tmp_path, ASKED, calls(call("c9")))
    assert conductor.own_way_carries(op, None, None)
    assert given(ctx, session, op) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("kept", [NONE, pinative.unknown("screen-unread"), pinative.unknown("remote-failed")])
def test_what_the_reader_last_kept_of_the_session_does_not_let_the_send_through(tmp_path, kept):
    ctx, session = session_with(tmp_path, ASKED, calls(call("c9")))
    ctx.pinative.now = {SID: (kept, float(NOW))}                     # read before the call was made
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("name, arguments", [
    ("bash", {"command": "sleep 600"}),                              # a command at work, or one in pi-warden's dialog
    ("write", {"path": "/srv/made-up/notes.txt", "content": "x"}),
    ("read", {"path": "README.md"}),                                 # any call at all, held by pi-warden or not
    ("some_extension_tool", {}),
])
def test_any_call_at_all_without_a_result_refuses_it(tmp_path, name, arguments):
    ctx, session = session_with(tmp_path, ASKED, calls(call("c9", name, **arguments)))
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)


def test_one_call_of_several_without_a_result_refuses_it(tmp_path):
    # Two dialogs in a row: pi-warden writes neither result until the last is answered, and a call that ran beside
    # a held one has its result while the other has none
    both = calls(call("c1"), call("c2", command="git clean -fdx"))
    ctx, session = session_with(tmp_path, ASKED, both)
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)
    ctx, session = session_with(tmp_path / "one", ASKED, both, ran("c1"))
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)
    ctx, session = session_with(tmp_path / "other", ASKED, both, ran("c2"))
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)


def test_a_question_of_the_sessions_own_that_the_reader_has_not_seen_yet_refuses_it(tmp_path):
    # ask_user's call is a call without a result too: its box is open, and typed text would go into it
    ctx, session = session_with(tmp_path, ASKED, assistant(ask("q1")))
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)


# What it leaves alone.

def test_a_session_whose_calls_all_have_their_results_takes_the_send_as_before(tmp_path):
    ctx, session = session_with(tmp_path, ASKED, calls(call("c1"), call("c2")), ran("c1"), ran("c2"), says("Done."))
    assert given(ctx, session) == ("sent", None) and [stdin for _, stdin in sends(ctx)] == [WORDS]
    assert ctx.pane.keys == []


def test_a_call_that_pi_warden_held_and_the_agent_asked_about_takes_the_send(tmp_path):
    # Steer mode's hold has its result, pi-warden's own, and the turn has ended: the session is at its prompt
    for op in ("message", SEND_OP):
        ctx, session = session_with(tmp_path / op, ASKED, calls(call("c1")), held("c1"), says())
        assert given(ctx, session, op) == ("sent", None), op
        assert [stdin for _, stdin in sends(ctx)] == [WORDS]


def test_an_earlier_messages_call_that_never_had_a_result_refuses_nothing(tmp_path):
    # Only the newest assistant message's calls count: one that the user's next message passed over is over
    ctx, session = session_with(tmp_path, ASKED, calls(call("c1")), ASKED, says("As you like."))
    assert given(ctx, session) == ("sent", None)


def test_a_claude_session_is_read_and_sent_to_as_before(tmp_path):
    # This guard is a Pi session's: a Claude session queues a line typed during a call (C8.6), and its own
    # question is refused by the reading that the reader keeps, as ever
    working = asst({"type": "tool_use", "id": "toolu_a", "name": "Bash", "input": {"command": "ls"}}, "msg_2",
                   stop="tool_use")
    ctx, session = session_with(tmp_path, working, tool="claude")
    assert given(ctx, session)[0] == "sent"
    ctx, session = session_with(tmp_path / "asking", asst(claude_ask(), "msg_2", stop="tool_use"), tool="claude")
    assert given(ctx, session)[0] == "sent"


def test_a_pi_session_whose_record_cannot_be_read_is_sent_to_as_before(tmp_path):
    # No file to read is no call seen: a session that has said nothing yet has none, and takes its first message
    ctx, session = session_with(tmp_path)
    ctx.pinative = Readings(roots=(tmp_path / "elsewhere",))
    assert given(ctx, session)[0] in ("sent", "uncertain") and len(sends(ctx)) == 1


# Read afresh, and under the session's lock.

def test_the_record_is_read_at_the_send_itself_under_the_sessions_lock(tmp_path, monkeypatch):
    ctx, session = session_with(tmp_path, ASKED, says("Done."))
    assert given(ctx, session) == ("sent", None)                     # at rest: sent
    ctx, session = session_with(tmp_path / "later", ASKED, says("Done."))
    reads, read_now = [], native.read_now

    async def read(ctx_, session_, destination):
        reads.append(ctx.locks.lock(session.id).locked())
        if len(reads) == 1:                                          # the call is made just before this send's read
            write_pi(tmp_path / "later" / "pi", SID, entries=[header(), assistant(stop="stop"), ASKED,
                                                              calls(call("c9"))])
        return await read_now(ctx_, session_, destination)
    monkeypatch.setattr(native, "read_now", read)
    assert given(ctx, session) == ("refused", "working") and untouched(ctx)
    assert reads == [True]


# pi-warden's dialog itself, as the reader meets it: in its first round nothing is kept of the dialog yet.

def dialog_standing(tmp_path, rounds, *, far=False, paused=True):
    """A Pi session stopped in pi-warden's dialog, its record and its pane as captured, read by the real reader
    `rounds` times: `(ctx, session, pane, sent)`, `sent` what agent-deck was given to type. The direct route's
    path is `paused`, as with no approved copy, unless it is said not to be."""
    ctx = make_ctx(tmp_path / "state")
    if paused:
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    pane = WardenPane(tmp_path / "pi", held_call(), far=far)
    session = dataclasses.replace(PI, host="clio", remote="clio") if far else PI
    ctx.catalog = Catalog(session)
    sent = []

    async def deck(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if argv[0] == pinative.SSH and f"{SID}:+" in argv:           # where its record ends now
            return RunResult(0, {SID: {"file": ["f.jsonl", ""], "state": "from", "size": 9, "next": 9, "lines": [""]}},
                             1, "", False)
        if argv[0] == pinative.SSH:
            return await pane.remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)
        sent.append(stdin)                                           # agent-deck's send: text, then Enter
        pane.press("Enter")
        return RunResult(0, UNVERIFIED, 1, "", False)
    ctx.run_text, ctx.run = pane.local, deck
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    for _ in range(rounds):
        run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    pane.calls.clear()
    return ctx, session, pane, sent


@pytest.mark.parametrize("far", [False, True])
@pytest.mark.parametrize("rounds", [0, 1])
def test_a_message_sent_before_the_reader_has_seen_the_dialog_approves_nothing(tmp_path, rounds, far):
    ctx, session, pane, sent = dialog_standing(tmp_path, rounds, far=far)
    kept = ctx.pinative.readings().get(SID)
    assert kept is None or kept[0].state == "none"                   # the two-round rule: no dialog is kept yet
    assert given(ctx, session) == ("refused", "working")             # by the record alone, and no look at the pane
    looked = lambda: [argv for argv, stdin in pane.calls if stdin != pinative.REMOTE_SCRIPT]
    assert looked() == []
    assert given(ctx, session, "message") == ("refused", "menu") and len(looked()) == 3  # and his words by its looks
    assert sent == [] and pane.keys == [] and pane.open and pane.answers == {}


def chatted(ctx, text=WORDS):
    """John's message from the session's chat screen, through the signed API, its hold fallen due: the message as
    its chat keeps it."""
    device = enrol(ctx)

    async def go():
        async with client_for(build_app(ctx)) as client:
            post = lambda path, body: signed(client, "POST", path, body=json.dumps(body).encode(),
                                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            chat_id = (await (await post("/v1/chats", {"session": SID})).json())["chat_id"]
            message_id = str(uuid.uuid4())
            got = await post(f"/v1/chats/{chat_id}/messages", {
                "message_id": message_id, "text": text, "as_command": False, "confirm": None, "hold_ms": 0})
            assert got.status == 202
            await settled(ctx, device, message_id)                   # the send is a task of the hold's own
            return chat_id
    (john,) = get_messages(ctx.db, run(go()), None, 100)[0]
    return john


@pytest.mark.parametrize("rounds", [0, 1])
def test_his_message_from_the_chat_screen_is_kept_unsent_and_says_that_a_dialog_is_open(tmp_path, rounds):
    ctx, session, pane, sent = dialog_standing(tmp_path, rounds)
    john = chatted(ctx)
    assert (john["from"], john["text"]) == ("john", WORDS)
    assert (john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["resend"]) == (
        "held_unsent", "Not sent: a menu or a draft is open in the session", True)
    assert sent == [] and pane.keys == [] and pane.open and pane.answers == {}
    (row,) = ctx.db.execute("SELECT state, op FROM conductor_sends").fetchall()
    assert (row["state"], row["op"]) == ("refused", "message")


def test_a_message_sent_once_the_reader_has_seen_the_dialog_is_refused_as_a_menu(tmp_path):
    ctx, session, pane, sent = dialog_standing(tmp_path, 2)
    assert isinstance(ctx.pinative.readings()[SID][0].asked, WardenAsked)
    assert given(ctx, session) == ("refused", "menu")
    assert sent == [] and pane.keys == [] and pane.open
