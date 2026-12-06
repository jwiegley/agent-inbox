"""Nothing of John's is typed into a Codex session that is in the middle of a call (the contracts' C8.27): a call
that Codex asks an approval for is in the session's record exactly as a command that runs is, a call with no
output, and its dialog takes a typed character for its answer (on Codex CLI 0.172.0 `y` approved at once, and a
digit took its row). So a send into a Codex session reads the session's record afresh, under the session's lock,
and refuses `working` from the record alone: before any command of agent-deck's, any key and any look at the pane,
by the gateway's own way and by the copy's alike.

The records are real files of the test's; agent-deck and tmux are scripted, and a send that reaches either is
seen."""
import dataclasses

import pytest

from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import send
from agent_inbox.readers.codexnative import LINE_UNREAD, CodexRecords, mid_call
from agent_inbox.readers.pinative import NONE, PiNative, Reading, unknown
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.readers.wardenheld import SEND_OP
from tests.codexrecords import CODEX_ID, aborted, ask, call, complete, custom, meta, other, output, started, write
from tests.helpers import make_ctx, run
from tests.test_conductor_route import NOW, OUTPUT, answering
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work", codex_session_id=CODEX_ID, status="waiting")
WORDS = "yes, go on then"  # a first letter that the approval dialog takes for Yes
CHAT = f"chat:{SID}"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_CONFIRM_READS_MOST", 2)


def session_with(tmp_path, *lines, copy=False, session=CODEX, reader=True):
    """A context whose catalog lists one Codex session with the record `lines`, nothing kept of it by the
    reader; with `copy` an approved copy allows the path, and without it the path is paused, so that the
    gateway's own way carries the send. `ctx.calls` are agent-deck's and the launcher's commands, `ctx.tmux`
    every command of tmux's that is no look at the session's own process."""
    ctx = make_ctx(tmp_path / "state", with_fixture_fleet=copy)
    if not copy:
        ctx.switches.pause_path("conductor", "router_drift", float(NOW))
    ctx.calls, ctx.tmux = [], []
    ctx.catalog = Catalog(session)
    if lines:
        write(tmp_path / "codex", *lines)
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(),
                            codex=CodexRecords((tmp_path / "codex",)) if reader else None)

    async def run_text(argv, *, timeout, env=None, quiet=False):
        if not quiet:
            ctx.tmux.append(list(argv))
        return TextResult(1, "", False)
    carried = answering(ctx.calls, identity={"session": SID, "tool": "codex", "thread": "native-1"})

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if ["session", "output"] in (argv[1:3], argv[3:5]):
            ctx.calls.append((list(argv), stdin))
            return RunResult(0, {**OUTPUT, "session_id": SID}, 1, "", False)
        return await carried(argv, stdin=stdin, timeout=timeout, env=env)
    ctx.run_text, ctx.run = run_text, runner
    return ctx


def given(ctx, op="message", session=CODEX):
    got = run(send(ctx, session, WORDS, chat_id=CHAT, op=op))
    return got["state"], got["code"]


def untouched(ctx):
    """No command of agent-deck's or of the launcher's was run, no key went to the pane, and the pane was not so
    much as looked at: the record alone refused the send."""
    return ctx.calls == [] and ctx.tmux == []


def sent(ctx):
    return [argv for argv, _ in ctx.calls if "send" in argv]


WAITING = (meta(), started(), call("call_a", cmd="touch made-up.txt", sandbox_permissions="require_escalated"))


@pytest.mark.parametrize("copy", [False, True])
@pytest.mark.parametrize("status", ["waiting", "idle", "running"])
def test_a_call_with_no_output_refuses_the_send_by_either_way_whatever_the_session_is_listed_as(tmp_path, copy,
                                                                                               status):
    session = dataclasses.replace(CODEX, status=status)
    ctx = session_with(tmp_path, *WAITING, copy=copy, session=session)
    assert ctx.pinative.readings() == {}                             # the reader has kept nothing of it yet
    assert given(ctx, session=session) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("lines", [
    (meta(), started(), call("call_a", cmd="sleep 600")),            # a command at work, or one in a dialog
    (meta(), started(), custom("call_c", text="run()")),             # a call of any kind at all
    (meta(), started(), call("call_a"), call("call_b"), output("call_a")),  # one of two with no output
    (meta(), started(), ask("call_q")),                              # the session's own question
])
def test_any_call_at_all_without_an_output_refuses_it(tmp_path, lines):
    ctx = session_with(tmp_path, *lines)
    assert given(ctx) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("op", ["message", "resend", SEND_OP])
def test_every_write_that_the_own_way_carries_is_refused_alike(tmp_path, op):
    ctx = session_with(tmp_path, *WAITING)
    assert given(ctx, op) == ("refused", "working") and untouched(ctx)


@pytest.mark.parametrize("kept", [NONE, unknown("no-file")])
def test_what_the_reader_last_kept_of_the_session_does_not_let_the_send_through(tmp_path, kept):
    ctx = session_with(tmp_path, *WAITING)
    ctx.pinative._readings[SID], ctx.pinative._at[SID] = kept, float(NOW)   # read before the call was made
    assert given(ctx) == ("refused", "working") and untouched(ctx)


def test_a_record_that_was_read_and_does_not_show_its_newest_turn_refuses_it_too(tmp_path, monkeypatch):
    from agent_inbox.readers import codexnative
    monkeypatch.setattr(codexnative, "FIRST_MOST", 300_000)
    ctx = session_with(tmp_path, *WAITING, *[other(size=100_000) for _ in range(5)])
    assert given(ctx) == ("refused", "working") and untouched(ctx)
    assert mid_call(unknown(LINE_UNREAD)) and not mid_call(unknown("no-file")) and not mid_call(NONE)
    assert mid_call(Reading("none", waiting=(("c", "exec_command", {}),)))


@pytest.mark.parametrize("copy", [False, True])
@pytest.mark.parametrize("end", [complete(), aborted(), output("call_a")])
def test_a_session_whose_call_has_its_output_or_whose_turn_is_over_is_sent_to(tmp_path, copy, end):
    ctx = session_with(tmp_path, *WAITING, end, copy=copy)
    given(ctx)
    assert len(sent(ctx)) == 1                                       # agent-deck's send was made, once


@pytest.mark.parametrize("copy", [False, True])
def test_a_session_with_no_record_yet_takes_its_first_message(tmp_path, copy):
    ctx = session_with(tmp_path, copy=copy)
    given(ctx)
    assert len(sent(ctx)) == 1


def test_a_gateway_with_no_reader_of_codex_sessions_and_a_session_of_another_host_are_not_held_to_it(tmp_path):
    ctx = session_with(tmp_path, *WAITING, reader=False)
    given(ctx)
    assert len(sent(ctx)) == 1
    far = dataclasses.replace(CODEX, host="clio", remote="clio")
    ctx = session_with(tmp_path / "far", *WAITING, session=far)
    given(ctx, session=far)
    assert len(sent(ctx)) == 1


def test_a_conductors_own_codex_session_goes_by_the_copy_as_before(tmp_path):
    own = dataclasses.replace(CODEX, conductor_name="director", title="conductor-director")
    ctx = session_with(tmp_path, *WAITING, copy=True, session=own)
    given(ctx, session=own)
    assert len(sent(ctx)) == 1                                       # not held to its record (C8.27)
