"""A session that ended, or was killed, with its own question open (C1.8's rule 9; the coordinator's ruling of
2026-12-04): its item is a row that John cannot answer, and it leaves without rule 9's two minutes where there is
a second proof that needs no waiting, the session's tmux pane gone. The reader asks the tmux server of the
session's host for its sessions' names when a listing that was got lacks a session that it was reading; a server
that answers and names no session of that id proves the pane gone. Nothing else does: a host that did not answer,
a tmux that failed, and a listing that drops a live session all leave the two minutes as they were."""
import dataclasses
import json

import pytest

from agent_inbox.executors import native
from agent_inbox.executors.native import REMOTE_STEP, names_argv, remote_step_argv, session_names
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import NONE, PiNative
from agent_inbox.readers.run import RunResult, TextResult, run_json
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_piasks import ID, PI, SID, T0, engine_of, pending, state_of, tick
from tests.test_native_answer import Catalog, answered

NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
OTHER = "agentdeck_other-work_2b3c4d5e"


# The tmux server's names, asked for by one command that sends no key.

def test_the_names_are_asked_for_by_a_fixed_argv_with_no_word_of_a_session():
    assert names_argv() == ["tmux", "-u", "list-sessions", "-F", "#{session_name}"]
    assert remote_step_argv("builder@clio", "names", NAME, "-")[6:] == ["builder@clio", "sh", "-s", "--", "names",
                                                                       NAME, "-"]


class Tmux:
    """A tmux server's answer to the names' command, here or over ssh; `calls` are every command's argv."""

    def __init__(self, names=(), *, code=0, far=False):
        self.names, self.code, self.far, self.calls = list(names), code, far, []

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append(list(argv))
        assert not self.far and argv == names_argv() and timeout == native.TMUX_TIMEOUT_S
        return TextResult(self.code, "".join(name + "\n" for name in self.names) if self.code == 0 else "", False)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append(list(argv))
        assert self.far and stdin == REMOTE_STEP and argv[6:10] == ["builder@clio", "sh", "-s", "--"]
        assert argv[10:] == ["names", NAME, "-"] and max_stdout is not None
        if self.code:
            return answered({"state": "failed"}) if self.code == 1 else RunResult(255, None, 0, "", False)
        return answered({"state": "names", "names": [*self.names, ""]})


def asked(tmp_path, tmux, destination=None):
    ctx = make_ctx(tmp_path)
    ctx.run_text, ctx.run = tmux.local, tmux.remote
    return run(session_names(ctx, NAME, destination))


def test_a_server_that_answers_gives_its_names_and_one_that_does_not_gives_nothing(tmp_path):
    assert asked(tmp_path / "a", Tmux([NAME, OTHER])) == [NAME, OTHER]
    assert asked(tmp_path / "b", Tmux([])) == []                     # it answered, and has no session
    assert asked(tmp_path / "c", Tmux([NAME], code=1)) is None       # no server, or tmux failed: nothing is known
    assert asked(tmp_path / "d", Tmux([NAME, OTHER], far=True), "builder@clio") == [NAME, OTHER]
    assert asked(tmp_path / "e", Tmux(far=True, code=1), "builder@clio") is None
    assert asked(tmp_path / "f", Tmux(far=True, code=255), "builder@clio") is None
    tmux = Tmux([NAME])
    ctx = make_ctx(tmp_path / "g")
    ctx.run_text = tmux.local
    assert run(session_names(ctx, "-L evil", None)) is None and tmux.calls == []   # a name out of its form asks nothing
    ctx.run = Tmux(far=True).remote
    assert run(session_names(ctx, NAME, "-oProxyCommand=x")) is None


def test_an_answer_out_of_its_form_and_a_command_that_failed_give_nothing(tmp_path):
    def far(where, result):
        ctx = make_ctx(tmp_path / where)

        async def remote(argv, **more):
            return result
        ctx.run = remote
        return run(session_names(ctx, NAME, "builder@clio"))
    good = {"state": "names", "names": [NAME, ""]}
    assert far("a", answered(good)) == [NAME]
    assert far("b", RunResult(1, good, 0, "", False)) is None        # the command failed, whatever it printed
    assert far("c", RunResult(0, good, 0, "", True)) is None         # or was cut off
    assert far("d", answered({"state": "seen", "names": [NAME, ""]})) is None
    assert far("e", answered({"state": "names", "names": [NAME]})) is None   # a list cut short of its end
    assert far("f", answered({"state": "names", "names": [NAME, 3, ""]})) is None
    assert far("g", answered({"state": "names", "names": []})) is None
    assert far("h", answered([NAME, ""])) is None
    ctx = make_ctx(tmp_path / "i")

    async def cut_off(argv, **more):
        return TextResult(0, NAME + "\n", True)
    ctx.run_text = cut_off
    assert run(session_names(ctx, NAME, None)) is None


def test_in_development_with_no_fleet_no_tmux_is_asked(tmp_path):
    tmux = Tmux([NAME])
    ctx = make_ctx(tmp_path, "dev")
    ctx.run_text = tmux.local
    assert run(session_names(ctx, NAME, None)) is None and tmux.calls == []   # it would dial the live server
    ctx.cfg.tmux_tmpdir.mkdir(parents=True)
    assert run(session_names(ctx, NAME, None)) == [NAME]


@pytest.mark.parametrize("shell", ["/bin/sh", "/bin/dash", "/bin/bash"])
def test_the_remote_step_lists_the_names_and_sends_no_key(tmp_path, shell):
    def step(*words):
        return run(run_json([shell, "-s", "--", *words], stdin=REMOTE_STEP, timeout=30,
                            env={"HOME": str(tmp_path), "PATH": str(tmp_path / "bin") + ":/usr/bin:/bin"})).data
    (tmp_path / "bin").mkdir()
    fake = tmp_path / "bin" / "tmux"
    fake.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$HOME/calls"\ncase "$*" in *list-sessions*) '
                    'printf "agentdeck_x_1\\nagentdeck_y_2\\n";; esac\n')
    fake.chmod(0o755)
    for words in (("names", "agentdeck_x_1", "%1"), ("names", "agentdeck_x_1"), ("names", "x;id", "-"),
                  ("names", "agentdeck_x_1", "-", "3"), ("names", "-t x", "-")):
        assert step(*words) == {"state": "refused"}, words
    assert not (tmp_path / "calls").exists()
    assert step("names", "agentdeck_x_1", "-") == {"state": "names", "names": ["agentdeck_x_1", "agentdeck_y_2", ""]}
    assert (tmp_path / "calls").read_text().splitlines() == ["-u list-sessions -F #{session_name}"]
    fake.write_text("#!/bin/sh\nexit 1\n")                           # no server running, or any failure of tmux's
    assert step("names", "agentdeck_x_1", "-") == {"state": "failed"}
    fake.write_text("#!/bin/sh\nexit 0\n")                           # a server that names none
    assert step("names", "agentdeck_x_1", "-") == {"state": "names", "names": ["", ""]}


# The reader: a session that it was reading, missing from a listing that was got.

def reader_of(tmp_path, tmux, session=PI):
    ctx = make_ctx(tmp_path / "state")
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = tmux.local, tmux.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    return ctx


def rounds(ctx, far=False):
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    return ctx.pinative.ended()


class Both:
    """hera's tmux server and a remote's, each a `Tmux`."""

    def __init__(self, here, there):
        self.local, self.remote = here.local, there.remote


class RemoteTmux(Tmux):
    """`Tmux` for a remote, which also answers the reader's own command for the records with nothing read."""

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if stdin == pinative.REMOTE_SCRIPT:
            return answered({argv[10].split(":")[0]: {"state": "missing"}})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def test_a_session_missing_from_a_listing_whose_pane_is_gone_is_ended_and_the_server_is_asked_once_a_round(tmp_path):
    tmux = Tmux([OTHER])
    ctx = reader_of(tmp_path, tmux)
    assert rounds(ctx) == {} and tmux.calls == []                    # listed: nothing to ask
    ctx.catalog.listed = {}
    at = ctx.clock.now()
    assert rounds(ctx) == {SID: at} and len(tmux.calls) == 1         # the server answers, and names no such session
    ctx.clock.t += 10
    assert rounds(ctx) == {SID: at} and len(tmux.calls) == 1         # known: not asked again


@pytest.mark.parametrize("names", [[NAME], [OTHER, NAME], ["agentdeck_renamed_" + SID.split("-")[0]]])
def test_a_session_whose_pane_is_there_under_its_name_or_its_id_is_not_ended(tmp_path, names):
    tmux = Tmux(names)
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {} and len(tmux.calls) == 1
    ctx.clock.t += 10
    assert rounds(ctx) == {} and len(tmux.calls) == 2                # asked again at the next round
    tmux.names = [OTHER]                                             # and when its pane goes, it is ended then
    ctx.clock.t += 10
    assert rounds(ctx) == {SID: ctx.clock.now()}


def test_a_name_that_only_ends_in_the_letters_of_the_id_is_no_pane_of_the_session(tmp_path):
    tmux = Tmux(["agentdeck_other_99" + SID.split("-")[0]])
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {SID: ctx.clock.now()}


@pytest.mark.parametrize("name", [None, "-L evil"])
def test_a_session_with_no_tmux_name_of_the_form_is_never_said_to_have_ended(tmp_path, name):
    bare = dataclasses.replace(PI, id="3c4d5e6f-1794000700", tmux_session=name)
    tmux = Tmux([OTHER])
    ctx = reader_of(tmp_path, tmux)
    ctx.catalog.listed = {SID: PI, bare.id: bare}
    rounds(ctx)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {SID: ctx.clock.now()}                     # nothing is known of a pane that has no name


def test_the_ended_sessions_kept_are_bounded_the_oldest_dropped_first(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "ENDED_MOST", 1)
    second = dataclasses.replace(PI, id="3c4d5e6f-1794000700", tmux_session="agentdeck_second_3c4d5e6f")
    ctx = reader_of(tmp_path, Tmux([OTHER]))
    ctx.catalog.listed = {SID: PI, second.id: second}
    rounds(ctx)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {second.id: ctx.clock.now()}


def test_a_session_listed_again_and_missed_again_is_asked_about_afresh(tmp_path):
    tmux = Tmux([NAME])
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    rounds(ctx)
    ctx.clock.t += 200
    ctx.catalog.listed = {SID: PI}
    rounds(ctx)
    ctx.catalog.listed = {}
    ctx.clock.t += 200                                               # past the bound from the first miss, not this one
    rounds(ctx)
    assert len(tmux.calls) == 2


def test_a_tmux_that_does_not_answer_proves_nothing(tmp_path):
    tmux = Tmux([OTHER], code=1)
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {} and len(tmux.calls) == 1

    async def broken(argv, **more):
        raise OSError("no tmux")
    ctx.run_text = broken
    assert rounds(ctx) == {}                                         # nor one that cannot be run: the round goes on


def test_a_host_whose_listing_was_not_got_is_asked_nothing(tmp_path):
    tmux = Tmux([OTHER])
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    ctx.catalog.hosts = lambda: {"hera": HostState(False, 0.0, CTX_NOW)}
    for _ in range(3):
        ctx.clock.t += 10
        assert rounds(ctx) == {} and tmux.calls == []                # it did not answer: that says nothing


def test_a_session_that_the_reader_never_read_is_never_asked_about_and_one_listed_again_is_ended_no_more(tmp_path):
    tmux = Tmux([OTHER])
    ctx = reader_of(tmp_path, tmux)
    ctx.catalog.listed = {}
    assert rounds(ctx) == {} and tmux.calls == []                    # nothing was being read
    ctx.catalog.listed = {SID: PI}
    rounds(ctx)
    ctx.catalog.listed = {}
    assert SID in rounds(ctx)
    ctx.catalog.listed = {SID: PI}                                   # listed again: whatever was said is unsaid
    assert rounds(ctx) == {}


def test_a_session_whose_pane_lingers_is_asked_about_for_a_while_and_then_left_to_rule_9(tmp_path):
    tmux = Tmux([NAME])
    ctx = reader_of(tmp_path, tmux)
    rounds(ctx)
    ctx.catalog.listed = {}
    rounds(ctx)
    ctx.clock.t += pinative.PANE_ASKED_FOR_S - 1
    rounds(ctx)
    assert len(tmux.calls) == 2
    ctx.clock.t += 1
    rounds(ctx)
    ctx.clock.t += 600
    rounds(ctx)
    assert len(tmux.calls) == 2 and rounds(ctx) == {}                # past its bound: no more commands for it


def test_a_remote_sessions_pane_is_asked_of_its_own_host_by_one_ssh_command(tmp_path):
    tmux = RemoteTmux([OTHER], far=True)
    ctx = reader_of(tmp_path, tmux, CLIO)
    assert rounds(ctx, True) == {}
    ctx.catalog.listed = {}
    asks = lambda: [argv for argv in tmux.calls if argv[10] == "names"]   # noqa: E731
    assert rounds(ctx, True) == {SID: ctx.clock.now()} and len(asks()) == 1
    ctx = reader_of(tmp_path / "there", RemoteTmux([NAME], far=True), CLIO)
    rounds(ctx, True)
    ctx.catalog.listed = {}
    assert rounds(ctx, True) == {}
    here = Tmux([OTHER])
    ctx = reader_of(tmp_path / "nowhere", Both(here, RemoteTmux([OTHER], far=True)), CLIO)
    rounds(ctx, True)
    ctx.catalog.listed, ctx.catalog.where = {}, None                 # no destination: nothing is asked,
    assert rounds(ctx, True) == {} and here.calls == []              # and never hera's own server in its place


def test_each_hosts_server_is_asked_only_about_its_own_sessions_and_only_by_its_own_round(tmp_path):
    here = Tmux([OTHER])
    ctx = reader_of(tmp_path / "far", Both(here, RemoteTmux([OTHER], far=True)), CLIO)
    rounds(ctx, True)                                                # clio's session is read
    assert rounds(ctx) == {} and here.calls == []                    # hera's round: it is none of hera's server's
    ctx.catalog.listed = {}
    assert rounds(ctx) == {} and here.calls == []                    # nor when a listing lacks it
    assert rounds(ctx, True) == {SID: ctx.clock.now()} and here.calls == []
    here = Tmux([OTHER])
    ctx = reader_of(tmp_path / "near", Both(here, RemoteTmux(far=True)))
    rounds(ctx)                                                      # hera's session is read
    ctx.catalog.listed = {}
    assert rounds(ctx, True) == {} and here.calls == []              # the remotes' round asks nothing of hera's
    assert rounds(ctx) == {SID: ctx.clock.now()} and len(here.calls) == 1


# The engine: the proof and a listing that lacks the session, together, close the item at once.

def gone(ctx, *, ended=True):
    ctx.pinative.ended = lambda: {SID: ctx.clock.now()} if ended else {}


def test_an_own_calls_item_leaves_at_the_first_listing_that_lacks_its_session_once_its_pane_is_proved_gone(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    gone(ctx)
    tick(ctx, engine, T0 + 10, None, sessions={})
    assert state_of(ctx) == ("resolved_elsewhere", None, "session_ended")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Session ended"


def test_without_the_proof_the_two_minutes_stand(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    gone(ctx, ended=False)
    for dt in (10, 20, 60, 110):                                     # a listing that drops a live session's row
        tick(ctx, engine, T0 + dt, None, sessions={})
        assert state_of(ctx) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 115, pending())                           # and it is back: nothing was closed, nothing arrives
    assert state_of(ctx) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 125, None, sessions={})                   # and past them, with no proof still, rule 9's own bound
    tick(ctx, engine, T0 + 250, None, sessions={})
    assert state_of(ctx) == ("resolved_elsewhere", None, "session_ended")


def test_the_proof_closes_nothing_while_the_ticks_own_listing_holds_the_session_or_was_not_got(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    gone(ctx)
    rev = get_item(ctx.db, ID)["rev"]
    tick(ctx, engine, T0 + 10, pending())                            # listed in this tick's snapshot
    assert state_of(ctx) == ("open", "blocking", None)
    assert get_item(ctx.db, ID)["rev"] == rev                        # and not closed and given back in one tick
    tick(ctx, engine, T0 + 20, None, sessions={}, reachable=False)   # its host's listing not got
    assert state_of(ctx) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 30, None, sessions={SID: dataclasses.replace(PI, archived=True)})   # listed archived
    assert state_of(ctx)[2] == "session_ended"


def test_a_reader_that_says_nothing_of_panes_changes_nothing_and_an_item_that_left_so_can_come_back(tmp_path):
    ctx, engine = engine_of(tmp_path)                                # the stand-in reader has no `ended` at all
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 10, None, sessions={})
    assert state_of(ctx) == ("open", "blocking", None)
    gone(ctx)
    tick(ctx, engine, T0 + 20, None, sessions={})
    assert state_of(ctx)[2] == "session_ended"
    gone(ctx, ended=False)
    tick(ctx, engine, T0 + 30, pending())                            # listed again, its call pending still
    assert state_of(ctx) == ("open", "blocking", None)


def test_only_an_own_calls_item_leaves_by_the_proof(tmp_path):
    from tests.test_piasks import card
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, NONE)
    card(ctx)                                                        # a router card of the same session
    gone(ctx)
    tick(ctx, engine, T0 + 10, None, sessions={})
    assert state_of(ctx, "qna:00000000aaaa")[0] == "open"            # rule 9's own bound is its only way out
