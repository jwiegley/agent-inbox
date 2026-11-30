"""The gateway's own way for a message of John's (John's J84; the contracts' C8.17): while no approved copy allows
the write, his chat message is not refused. The gateway carries it itself by agent-deck's send, with nothing of the
director's: its own guards before a key, agent-deck's answer for the outcome, the session's own record for a send
that agent-deck could not confirm, and agent-deck's `session output` for the reply."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.executors import conductor, native, pibox
from agent_inbox.executors.conductor import match_replies, prompts_of, send, send_argv
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import NONE, Reading
from agent_inbox.readers.run import RunResult, TextResult
from tests.helpers import client_for, fake_runner, make_ctx, run
from tests.test_claudenative import CLAUDE_ID, asst, prompt, text as said_block
from tests.test_claudenative import write as write_transcript
from tests.test_conductor_route import (MID, NOW, OUTPUT, SENT, SID, STEWARD_CHAT, chat_message, launched, messages,
                                        open_chat, own_way, records, rows, sends, setup, steward_session)
from tests.test_native_answer import Catalog
from tests.test_pinative import assistant, entry, header
from tests.test_pinative import write as write_pi
from tests.test_piasks import PI
from tests.test_piasks import SID as PI_SID

FIX = Path(__file__).parent / "fixtures"
LATER = {**OUTPUT, "content": "All quiet: 1 open, 0 for you.", "timestamp": "2026-11-07T22:21:00.000Z"}
UNVERIFIED = {"success": True, "session_id": PI_SID, "message": "(echoed)", "tagged": False, "delivery": "unverified",
              "submitted": False, "confirmation": "unknown", "transport": "tmux"}  # agent-deck 1.16.40, a Pi session


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 3)


def paused(tmp_path):
    ctx, d = setup(tmp_path)
    ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    own_way(ctx)
    return ctx, d


def listed_at(ctx, at, **fields):
    """The catalog's listing of hera as got at `at`, the steward's session's row with `fields` changed."""
    ctx.catalog.set_hosts({**ctx.catalog.hosts(), "hera": HostState(True, 0.0, float(at))})
    if fields:
        ctx.catalog._local[SID] = dataclasses.replace(ctx.catalog._local[SID], **fields)


def sent_message(ctx, d, text="Status, please."):
    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            reply = await chat_message(c, d, text)
            await ctx.holds.tick(NOW)
            return reply.status
    return run(go())


# The whole path.

def test_a_message_is_carried_by_agent_deck_with_nothing_of_the_copys_while_the_path_is_paused(tmp_path):
    ctx, d = paused(tmp_path)
    assert sent_message(ctx, d) == 202
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("sent", "Sent; no reply matched yet")
    # agent-deck alone was called: its `session output` for what stood before, then its send, the text on stdin
    assert [argv[1:3] for argv, _ in ctx.calls] == [["session", "output"], ["session", "send"]]
    ((argv, stdin),) = sends(ctx)
    assert argv == send_argv(ctx.cfg, steward_session(ctx)) and "--require-input-prompt" in argv
    assert stdin == "Status, please." and launched(ctx, "identity") == [] and launched(ctx, "transcript") == []
    (row,) = rows(ctx)
    baseline = json.loads(row["baseline"])
    assert (row["state"], row["op"], row["prompt"]) == ("sent", "message", "Status, please.")
    assert baseline["own_way"] is True and baseline["state"] == {"at": 1794088800.0, "version": None}
    assert [(r["state"], r["code"], r["send_op"]) for r in records(ctx, "conductor-send")] == [("sent", None, "message")]
    assert "Status" not in json.dumps(records(ctx, "conductor-send"))


def test_the_reply_is_the_sessions_next_response_once_its_turn_is_over(tmp_path):
    ctx, d = paused(tmp_path)
    sent_message(ctx, d)
    listed_at(ctx, NOW + 1, status="running")
    assert run(match_replies(ctx, NOW + 5)) == 0                     # the response that stood before the send
    own_way(ctx, LATER)
    ctx.clock.t = NOW + 10
    assert run(match_replies(ctx, NOW + 10)) == 0                    # another: seen once, and its turn not known over
    listed_at(ctx, NOW + 12, status="running")
    ctx.clock.t = NOW + 15
    assert run(match_replies(ctx, NOW + 15)) == 0                    # listed since, and still at work
    growing = {**LATER, "content": "All quiet: 1 open, 0 for you. And more.", "timestamp": "2026-11-07T22:21:30.000Z"}
    own_way(ctx, growing)
    listed_at(ctx, NOW + 17, status="waiting")
    ctx.clock.t = NOW + 20
    assert run(match_replies(ctx, NOW + 20)) == 0                    # at rest, but this response is new to the poll
    ctx.clock.t = NOW + 25
    assert run(match_replies(ctx, NOW + 25)) == 0                    # and no listing since it was first seen
    listed_at(ctx, NOW + 27, status="waiting")
    ctx.clock.t = NOW + 30
    assert run(match_replies(ctx, NOW + 30)) == 1
    john, agent = messages(ctx)
    assert (agent["from"], agent["text"]) == ("agent", "All quiet: 1 open, 0 for you. And more.")
    assert john["delivery"]["state"] == "replied" and rows(ctx)[0]["state"] == "replied"
    assert launched(ctx, "transcript") == []                         # no poll of the copy's


def test_with_no_copy_approved_at_all_only_the_own_ways_sends_are_read(tmp_path, monkeypatch):
    ctx, d = paused(tmp_path)
    sent_message(ctx, d)
    monkeypatch.setattr(conductor.routercopy, "current", lambda db, cfg: None)
    own_way(ctx, LATER)
    listed_at(ctx, NOW + 1, status="waiting")
    ctx.clock.t = NOW + 5
    run(match_replies(ctx, NOW + 5))
    listed_at(ctx, NOW + 7, status="waiting")
    ctx.clock.t = NOW + 10
    assert run(match_replies(ctx, NOW + 10)) == 1


def test_a_read_that_fails_is_tried_again_and_a_session_that_says_nothing_is_held_after_its_hour(tmp_path):
    ctx, d = paused(tmp_path)
    sent_message(ctx, d)
    own_way(ctx, RunResult(1, None, 0, "", False))
    before = len(ctx.calls)
    assert run(match_replies(ctx, NOW + 5)) == 0 and len(ctx.calls) == before + 1
    assert run(match_replies(ctx, NOW + 10)) == 0 and len(ctx.calls) == before + 1   # not again within the minute
    own_way(ctx)
    conductor._POLL_FAILED.clear()
    assert run(match_replies(ctx, NOW + conductor.NO_REPLY_S + 5)) == 0
    (john,) = messages(ctx)
    assert john["delivery"]["line"] == "Held: no reply yet; check the session" and rows(ctx)[0]["state"] == "held"


# The guards before a key.

class Readings:
    def __init__(self, now=None, roots=(), claude_roots=()):
        self.now, self.roots, self.claude_roots = now or {}, roots, claude_roots

    def readings(self):
        return dict(self.now)


def test_nothing_is_typed_while_the_sessions_own_question_is_open(tmp_path):
    ctx, d = paused(tmp_path)
    asked = claudenative.Asked("toolu_q", None, ())
    ctx.pinative = Readings({SID: (Reading("pending", asked), float(NOW))})
    sent_message(ctx, d)
    (john,) = messages(ctx)
    assert john["delivery"]["line"] == "Not sent: a menu or a draft is open in the session"
    assert john["delivery"]["resend"] is True and ctx.calls == []
    assert [(r["state"], r["code"]) for r in records(ctx, "conductor-send")] == [("refused", "menu")]


@pytest.mark.parametrize("reading", [NONE, pinative.unknown("remote-failed")])
def test_a_reading_that_shows_no_question_open_keeps_no_message_back(tmp_path, reading):
    ctx, d = paused(tmp_path)
    ctx.pinative = Readings({SID: (reading, float(NOW))})
    sent_message(ctx, d)
    assert messages(ctx)[0]["delivery"]["state"] == "sent"


def test_a_session_whose_last_response_cannot_be_read_takes_no_send(tmp_path):
    ctx, d = paused(tmp_path)
    own_way(ctx, RunResult(1, None, 0, "", False))
    sent_message(ctx, d)
    (john,) = messages(ctx)
    assert (john["delivery"]["state"], john["delivery"]["line"]) == ("held_unsent", "Held: nothing sent")
    assert sends(ctx) == [] and rows(ctx)[0]["baseline"] is None


def test_the_kill_switch_set_during_the_hold_stops_the_send(tmp_path):
    ctx, d = paused(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as c:
            await open_chat(c, d)
            assert (await chat_message(c, d, "Status, please.", hold_ms=3000)).status == 202
            ctx.cfg.kill_switch_path.write_text("")
            await ctx.holds.tick(NOW + 3)
    run(go())
    (john,) = messages(ctx)
    assert john["delivery"]["line"] == "Not sent" and sends(ctx) == []


def test_only_a_message_of_johns_goes_by_the_own_way(tmp_path):
    ctx, d = paused(tmp_path)
    for op in ("more", "drop", "digest", "undo", "answer", "label"):
        got = run(send(ctx, steward_session(ctx), "nix-4 more", chat_id=STEWARD_CHAT, op=op))
        assert (got["state"], got["code"]) == ("refused", "router_drift"), op
    assert ctx.calls == []
    for op in ("message", "resend"):
        assert run(send(ctx, steward_session(ctx), "Status?", chat_id=STEWARD_CHAT, op=op))["state"] == "sent"


# A Pi session, whose send agent-deck cannot confirm, and the session's own record.

def pi_ctx(tmp_path, *, tool="pi", status="waiting"):
    """A context whose catalog lists one session of `tool` with its own record on disk, its path of the direct
    route paused: `(ctx, session, record)`, `record(*more)` writing the record with `more` entries after it."""
    ctx = make_ctx(tmp_path / "state")
    ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    ctx.calls = []
    if tool == "pi":
        session = dataclasses.replace(PI, status=status)
        kept = [header(), assistant(stop="stop")]
        record = lambda *more: write_pi(tmp_path / "pi", PI_SID, entries=[*kept, *more])
        ctx.pinative = Readings(roots=(tmp_path / "pi",))
    else:
        kept = [prompt(), asst(said_block("Done."), stop="end_turn")]
        record = lambda *more: write_transcript(tmp_path / "claude", [*kept, *more])
        session = dataclasses.replace(PI, tool="claude", status=status, claude_session_id=CLAUDE_ID,
                                      transcript_path=str(record()))
        ctx.pinative = Readings(claude_roots=(tmp_path / "claude",))
    record()
    ctx.catalog = Catalog(session)
    return ctx, session, record


IDLE_SCREEN = [line.rstrip() for line in json.loads((FIX / "pi_idle.json").read_text())["idle"]]
AT_REST = [*IDLE_SCREEN[:44], "\u2500" * 200, "", "\u2500" * 200, *IDLE_SCREEN[47:]]  # the composer, empty
PANE = "%7"


class Pane:
    """A Pi session's pane as tmux shows it: `screen`, its lines, and the keys sent to it; `on_enter` is what an
    Enter does. `fail` holds the commands that fail, `look` among them."""

    def __init__(self, screen=AT_REST):
        self.screen, self.keys, self.looks, self.on_enter, self.fail = list(screen), [], 0, None, set()

    async def run_text(self, argv, *, timeout, env=None):
        assert argv[:2] == ["tmux", "-u"]
        if argv[2] == "display-message":
            self.looks += 1
            assert argv == native.look_argv(native.target_of(PI.tmux_session) if self.looks == 1 else PANE)
            if "look" in self.fail:
                return TextResult(1, "", False)
            return TextResult(0, "\n".join([f"0 0 {PANE}", *self.screen]) + "\n", False)
        assert argv == native.key_argv(PANE, "Enter")                # the one key ever sent, to the pane's own id
        self.keys.append(argv[-1])
        if self.on_enter is not None:
            self.on_enter()
        return TextResult(0, "", False)


def typing(ctx, record, reply, *typed, pane=None, idle=False):
    """The runner of a session whose send agent-deck answers with `reply`, and whose record then holds `typed`;
    its pane `pane`, a new one at rest with none given, which shows Pi's idle dialog after the send where `idle`."""
    output = {**OUTPUT, "session_id": PI_SID}
    ctx.pane = Pane() if pane is None else pane
    ctx.run_text = ctx.pane.run_text

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        ctx.calls.append((list(argv), stdin))
        if argv[1:3] == ["session", "output"]:
            data = output
        else:
            assert argv[1:3] == ["session", "send"]
            record(*typed)
            if idle:
                ctx.pane.screen = list(IDLE_SCREEN)
            data = reply
        return RunResult(0, data, 1, "", False)
    ctx.run = runner


def test_a_pi_sessions_send_goes_without_agent_decks_prompt_guard_and_its_file_confirms_it(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    typing(ctx, record, UNVERIFIED, entry({"role": "user", "content": [{"type": "text", "text": "Go on, then."}]}))
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert (got["state"], got["code"]) == ("sent", None)
    ((argv, stdin),) = sends(ctx)
    assert argv == send_argv(ctx.cfg, session, guarded=False) and "--require-input-prompt" not in argv
    assert argv[1:] == ["session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait", "--", PI_SID]


def test_a_send_that_neither_agent_deck_nor_the_record_confirms_is_uncertain(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    typing(ctx, record, UNVERIFIED)                                  # typed, and waiting on a dialog of Pi's own
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    ctx, session, record = pi_ctx(tmp_path / "other")
    typing(ctx, record, UNVERIFIED, entry({"role": "user", "content": "Something else."}))
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"


def test_the_same_words_sent_before_confirm_nothing(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    again = entry({"role": "user", "content": "Go on, then."})
    kept = lambda *more: record(again, *more)
    kept()
    typing(ctx, kept, UNVERIFIED)                                    # one prompt of these words before, and one after
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    typing(ctx, kept, UNVERIFIED, again)                             # and one more: this send's
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "sent"


def test_a_pi_session_at_work_takes_no_send_and_one_at_its_own_question_takes_none(tmp_path):
    ctx, session, record = pi_ctx(tmp_path, status="running")
    typing(ctx, record, UNVERIFIED)
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "working") and ctx.calls == []
    ctx, session, record = pi_ctx(tmp_path / "asking")
    ctx.pinative.now = {PI_SID: (Reading("pending", pinative.Asked("c", None, "Which?", None, ())), float(NOW))}
    typing(ctx, record, UNVERIFIED)
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "menu") and ctx.calls == []


def test_a_claude_sessions_transcript_confirms_a_send_that_agent_deck_left_uncertain(tmp_path):
    ctx, session, record = pi_ctx(tmp_path, tool="claude")
    typing(ctx, record, {**SENT, "submitted": False, "delivery": "typed_not_submitted"}, prompt("Go on, then."))
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert got["state"] == "sent" and "--require-input-prompt" in sends(ctx)[0][0]
    ctx, session, record = pi_ctx(tmp_path / "not", tool="claude")
    typing(ctx, record, {**SENT, "submitted": False, "delivery": "typed_not_submitted"})
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"


def test_a_session_of_a_tool_with_no_record_keeps_agent_decks_own_answer(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    ctx.catalog = Catalog(dataclasses.replace(session, tool="codex"))
    typing(ctx, record, UNVERIFIED, entry({"role": "user", "content": "Go on, then."}))
    got = run(send(ctx, ctx.catalog.session(PI_SID), "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert got["state"] == "uncertain" and "--require-input-prompt" in sends(ctx)[0][0]


def test_the_prompts_of_a_record_are_counted_by_their_exact_words():
    pi = [json.dumps(one) for one in (
        header(), entry({"role": "user", "content": "Go on."}), entry({"role": "user", "content": " Go on.\n"}),
        entry({"role": "user", "content": [{"type": "text", "text": "Go "}, {"type": "text", "text": "on."}]}),
        entry({"role": "user", "content": "Go on. And more."}), entry({"role": "assistant", "content": "Go on."}),
        entry({"role": "toolResult", "content": "Go on."}), {"type": "custom", "message": {"role": "user",
                                                                                         "content": "Go on."}})]
    assert prompts_of([*pi, "not json", "[]", '"text"'], "pi", "Go on.") == 3
    claude = [json.dumps(one) for one in (
        prompt("Go on."), prompt("Go on. "), prompt("Go on.", isSidechain=True), prompt("Stop."),
        asst(said_block("Go on.")), {"type": "last-prompt", "lastPrompt": "Go on."})]
    assert prompts_of(claude, "claude", "Go on.") == 2 and prompts_of(claude, "claude", "Go") == 0
    assert prompts_of([line.encode() for line in claude], "claude", " Go on.\n") == 2


# A Pi session's idle dialog (the coordinator's ruling of 2026-11-30; gateway.toml's `pi_idle_send`).

PROMPT = entry({"role": "user", "content": [{"type": "text", "text": "Go on, then."}]})


def idle_send(tmp_path, *, enters=True, **cfg):
    """A send to a Pi session that has sat idle: agent-deck types the line, the idle dialog stands over it, and an
    Enter there sends it, so that the session's file takes the prompt, where `enters`."""
    ctx, session, record = pi_ctx(tmp_path)
    ctx.cfg = dataclasses.replace(ctx.cfg, **cfg)
    typing(ctx, record, UNVERIFIED, idle=True)

    def entered():
        ctx.pane.screen = list(AT_REST)
        if enters:
            record(PROMPT)
    ctx.pane.on_enter = entered
    return ctx, session


def test_the_idle_dialog_that_a_send_left_takes_one_enter_and_the_file_confirms_it(tmp_path):
    ctx, session = idle_send(tmp_path)
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert (got["state"], got["code"]) == ("sent", None)
    assert ctx.pane.keys == ["Enter"] and ctx.pane.looks == 2        # looked before the send, and after it
    assert [(r["state"], r.get("idle_enter")) for r in records(ctx, "conductor-send")] == [("sent", True)]


def test_with_pi_idle_send_hold_no_key_is_sent_and_the_send_is_uncertain(tmp_path):
    ctx, session = idle_send(tmp_path, pi_idle_send="hold")
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    assert ctx.pane.keys == [] and "idle_enter" not in records(ctx, "conductor-send")[0]


def test_an_enter_that_the_file_does_not_confirm_leaves_the_send_uncertain_and_is_on_record(tmp_path):
    ctx, session = idle_send(tmp_path, enters=False)
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    assert ctx.pane.keys == ["Enter"]                                # one, and never another
    assert [(r["state"], r.get("idle_enter")) for r in records(ctx, "conductor-send")] == [("uncertain", True)]


def test_an_idle_dialog_that_stood_before_the_send_takes_no_text_at_all(tmp_path):
    ctx, session, record = pi_ctx(tmp_path)
    typing(ctx, record, UNVERIFIED, pane=Pane(IDLE_SCREEN))          # left there from the terminal: its keys are letters
    got = run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "menu") and sends(ctx) == [] and ctx.pane.keys == []


@pytest.mark.parametrize("after", [
    AT_REST,                                                         # no dialog: the line may have gone, or not
    [*IDLE_SCREEN[:44], "Session idle for 3m; 10.1% context exceeds 10%", "Enter send", *IDLE_SCREEN[46:]],
    [*IDLE_SCREEN, "\u256d\u2500 ask_user \u2500\u256e", "\u2502 Which? \u2502", "\u2570\u2500\u256f"],
])
def test_any_other_screen_after_the_send_takes_no_key(tmp_path, after):
    ctx, session, record = pi_ctx(tmp_path)
    typing(ctx, record, UNVERIFIED)
    real = ctx.run

    async def runner(argv, **more):
        result = await real(argv, **more)
        if argv[1:3] == ["session", "send"]:
            ctx.pane.screen = list(after)
        return result
    ctx.run = runner
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    assert ctx.pane.keys == [] and ctx.pane.looks == 1 + conductor.OWN_IDLE_LOOKS


def test_a_pane_that_could_not_be_looked_at_before_the_send_takes_no_enter_after_it(tmp_path):
    ctx, session = idle_send(tmp_path)
    ctx.pane.fail = {"look"}
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    assert ctx.pane.keys == [] and len(sends(ctx)) == 1              # the send is made; whose dialog it is, not known
    ctx, session, record = pi_ctx(tmp_path / "unnamed")              # nor a session with no terminal to name
    ctx.catalog = Catalog(dataclasses.replace(session, tmux_session=None))
    typing(ctx, record, UNVERIFIED, idle=True)
    got = run(send(ctx, ctx.catalog.session(PI_SID), "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))
    assert got["state"] == "uncertain" and ctx.pane.looks == 0 and ctx.pane.keys == []


def test_a_claude_sessions_pane_is_never_looked_at_for_it(tmp_path):
    ctx, session, record = pi_ctx(tmp_path, tool="claude")
    typing(ctx, record, {**SENT, "submitted": False, "delivery": "typed_not_submitted"}, idle=True)
    assert run(send(ctx, session, "Go on, then.", chat_id=f"chat:{PI_SID}", op="message"))["state"] == "uncertain"
    assert ctx.pane.looks == 0 and ctx.pane.keys == []


def test_the_idle_dialog_is_read_only_in_its_own_two_lines_as_the_last_thing_on_the_screen():
    assert pibox.idle_prompt(IDLE_SCREEN) is True and pibox.idle_prompt(AT_REST) is False
    assert IDLE_SCREEN[44:46] == ["Session idle for 38m46s; 10.1% context exceeds 10%",
                                  "Enter send \u00b7 c compact + send \u00b7 C new session + send \u00b7 Esc cancel"]
    at = 44
    for timed in ("Session idle for 1h32m49s; 10.1% context exceeds 10%", "Session idle for 14m48s; 34% context exceeds 10%"):
        assert pibox.idle_prompt([*IDLE_SCREEN[:at], timed, *IDLE_SCREEN[at + 1:]]) is True
    for odd in (
            [*IDLE_SCREEN[:at], "Session idle for a while; 10.1% context exceeds 10%", *IDLE_SCREEN[at + 1:]],
            [*IDLE_SCREEN[:at], " " + IDLE_SCREEN[at], *IDLE_SCREEN[at + 1:]],
            [*IDLE_SCREEN[:at + 1], "Enter send \u00b7 Esc cancel", *IDLE_SCREEN[at + 2:]],
            [*IDLE_SCREEN[:at + 1], "", *IDLE_SCREEN[at + 1:]],            # the two lines apart
            [*IDLE_SCREEN[:at + 2], *IDLE_SCREEN[at:]],                      # the dialog twice
            [*IDLE_SCREEN, "a", "b"],                                        # more under it than Pi's foot
            [*IDLE_SCREEN[:at + 2], "\u2502 a frame's line \u2502"],
            IDLE_SCREEN[:at + 1], [], [""]):
        assert pibox.idle_prompt(odd) is False


def test_pi_idle_send_is_send_unless_gateway_toml_says_hold(tmp_path):
    from agent_inbox.config import KEYS, load_config
    base = 'lan = "127.0.0.1"\nwg = "10.6.0.1"\n'
    (tmp_path / "gateway.toml").write_text(base)
    assert "pi_idle_send" in KEYS and load_config("prod", state_dir=tmp_path).pi_idle_send == "send"
    (tmp_path / "gateway.toml").write_text(base + 'pi_idle_send = "hold"\n')
    assert load_config("prod", state_dir=tmp_path).pi_idle_send == "hold"
    assert load_config("dev", state_dir=tmp_path).pi_idle_send == "hold"
    for bad in ('"enter"', "true", "1", '""'):
        (tmp_path / "gateway.toml").write_text(base + f"pi_idle_send = {bad}\n")
        with pytest.raises(ValueError, match='pi_idle_send must be "send" or "hold"'):
            load_config("prod", state_dir=tmp_path)
