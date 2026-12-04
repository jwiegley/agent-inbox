"""A Pi session whose own record the gateway cannot read is said so in Health, never left as silence (the
contracts' C10.1, `unread_sessions`; C8.13). Found on 2026-12-03: a recovered Pi session wrote its record outside
Pi's two roots, both of which held an empty directory for its id, so the reader proved nothing of it, nothing
said so, and a question of its stood unseen for six hours. The reader cannot find a record that is kept elsewhere
(agent-deck's listing names no file of a Pi session, and its `command` is not read: SEC-11), so it says which
sessions it cannot read: every listed Pi session of which it has proved nothing for UNREAD_AFTER_S, with why and
since when. The files here are made from Pi's session format; no test reads a real session's."""
import dataclasses
import json
import types

import pytest

from agent_inbox.clock import FakeClock, ts
from agent_inbox.health import Health
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import NONE, UNREAD_AFTER_S, PiNative, unread_cause
from agent_inbox.readers.run import RunResult
from tests.helpers import contract_blocks, make_ctx, run
from tests.test_pinative import OTHER, SID, T0, Listing, answered, ask, assistant, header, part, pi, write

THIRD = "3c4d5e6f-1794000800"
CLIO = {"hera": HostState(True, 0.0, T0), "clio": HostState(True, 0.0, T0)}


def reader_of(sessions, tmp_path, runner=None, **listing):
    ctx = types.SimpleNamespace(catalog=Listing(sessions, **listing), clock=FakeClock(T0))

    async def refuse(argv, **more):
        raise AssertionError(f"no command is expected: {argv}")
    return ctx, PiNative(ctx, roots=(tmp_path,), claude_roots=(tmp_path / "claude",),
                         run=refuse if runner is None else runner)


def at(ctx, reader, seconds, *, remote=False):
    """The reader's round at `seconds` after T0, and what it then says is unread."""
    ctx.clock.t = T0 + seconds
    run(reader.refresh_remotes() if remote else reader.refresh_local())
    return reader.unread_sessions(ctx.clock.now())


def test_a_session_with_no_record_is_unread_once_nothing_was_proved_of_it_for_five_minutes(tmp_path):
    write(tmp_path, entries=[header(), assistant(ask())])            # SID has a record, with a question in it
    (tmp_path / OTHER).mkdir()                                       # OTHER's directory is empty; THIRD has none
    ctx, reader = reader_of([pi(), pi(OTHER), pi(THIRD)], tmp_path)
    assert UNREAD_AFTER_S == 300 and reader.unread_sessions(T0) == []
    assert at(ctx, reader, 0) == [] and at(ctx, reader, 10) == []
    assert at(ctx, reader, UNREAD_AFTER_S - 1) == []
    unread = at(ctx, reader, UNREAD_AFTER_S)
    assert unread == [{"session_id": OTHER, "host": "hera", "cause": "no_record", "since": T0},
                      {"session_id": THIRD, "host": "hera", "cause": "no_record", "since": T0}]
    assert all(list(one) == ["session_id", "host", "cause", "since"] for one in unread)
    assert at(ctx, reader, 4000) == unread                           # since when, and not since the last round
    reader._readings[OTHER] = NONE                                   # a reading that proves something, newer than
    assert [one["session_id"] for one in reader.unread_sessions(T0 + 4000)] == [THIRD]   # the round's own note
    assert reader.unread_sessions(T0 + 10) == []                     # by the time asked of, not the last round's


def test_a_session_is_unread_no_more_once_its_record_is_read_and_a_new_run_begins_at_its_own_time(tmp_path):
    (tmp_path / SID).mkdir()
    ctx, reader = reader_of([pi()], tmp_path)
    assert [one["cause"] for one in at(ctx, reader, 0) + at(ctx, reader, 400)] == ["no_record"]
    path = write(tmp_path, entries=[header(), assistant(ask())])     # its first turn writes the file
    assert at(ctx, reader, 410) == [] and reader.readings()[SID][0].state == "pending"
    path.unlink()
    assert at(ctx, reader, 420) == [] and at(ctx, reader, 700) == []
    assert at(ctx, reader, 720) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0 + 420}]


def test_a_session_that_is_listed_no_more_or_has_stopped_is_not_said_to_be_unread(tmp_path):
    ctx, reader = reader_of([pi(), pi(OTHER)], tmp_path)
    assert len(at(ctx, reader, 0) + at(ctx, reader, 300)) == 2
    ctx.catalog.listed = {SID: dataclasses.replace(pi(), status="stopped")}   # one stopped, the other gone
    assert at(ctx, reader, 310) == []
    ctx.catalog.listed = {SID: pi()}
    assert at(ctx, reader, 320) == []                                # listed again: its run begins anew
    assert at(ctx, reader, 620) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0 + 320}]


def test_only_pi_sessions_are_listed_so_and_a_record_that_proves_nothing_is_unreadable(tmp_path):
    write(tmp_path, raw=b"not a header\n")                           # a file, and no session file's first line
    claude = dataclasses.replace(pi(OTHER), tool="claude", transcript_path=None, claude_session_id=None)
    ctx, reader = reader_of([pi(), claude], tmp_path)
    at(ctx, reader, 0)
    assert reader.readings()[OTHER][0].state == "unknown"            # a Claude session unread is not this list's
    assert at(ctx, reader, 300) == [{"session_id": SID, "host": "hera", "cause": "unreadable", "since": T0}]


@pytest.mark.parametrize("cause,said", [
    ("no-directory", "no_record"), ("no-file", "no_record"),
    ("remote-failed", "host_unread"), ("remote-timeout", "host_unread"), ("no-destination", "host_unread"),
    ("no-header", "unreadable"), ("file-unreadable", "unreadable"), ("file-changed", "unreadable"),
    ("directory-not-owned", "unreadable"), ("directory-unreadable", "unreadable"),
    ("directory-too-large", "unreadable"), ("read-failed", "unreadable"), ("remote-form", "unreadable"),
    ("no-message", "unreadable"), ("bad-line", "unreadable"), ("not-a-session-id", "unreadable"),
    (None, "unreadable"), ("a cause that a later reader may give", "unreadable"),
])
def test_the_cause_is_one_of_three_words_whatever_the_reader_said(cause, said):
    assert unread_cause(cause) == said


def test_a_remotes_sessions_are_said_so_too_by_what_its_command_printed_or_by_its_failing(tmp_path):
    document = {SID: {"state": "empty"}, OTHER: {"state": "missing"}, THIRD: part(header(), assistant(ask()))}
    replies = [answered(document)]

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        return replies[0]
    sessions = [pi(host="clio"), pi(OTHER, host="clio"), pi(THIRD, host="clio")]
    ctx, reader = reader_of(sessions, tmp_path, runner, hosts=CLIO, destinations={"clio": "clio"})
    assert at(ctx, reader, 0, remote=True) == []
    assert at(ctx, reader, 300, remote=True) == [
        {"session_id": SID, "host": "clio", "cause": "no_record", "since": T0},
        {"session_id": OTHER, "host": "clio", "cause": "no_record", "since": T0}]
    replies[0] = RunResult(255, None, 0, "", False)                  # the host's command fails: nothing is read
    assert at(ctx, reader, 330, remote=True) == [
        {"session_id": SID, "host": "clio", "cause": "host_unread", "since": T0},
        {"session_id": OTHER, "host": "clio", "cause": "host_unread", "since": T0}]
    assert at(ctx, reader, 631, remote=True)[-1] == {"session_id": THIRD, "host": "clio", "cause": "host_unread",
                                                     "since": T0 + 330}
    replies[0] = answered({**document, SID: part(header(), assistant(ask()))})
    assert [one["session_id"] for one in at(ctx, reader, 660, remote=True)] == [OTHER]
    run(reader.refresh_local())                                      # hera's round forgets no remote's run
    assert [one["session_id"] for one in reader.unread_sessions(ctx.clock.now())] == [OTHER]


# What Health says of it (C10.1).

def test_health_lists_the_unread_sessions_each_with_its_time_and_none_where_there_is_no_reader(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    health = Health(ctx)
    assert ctx.pinative is None and health.snapshot(T0)["unread_sessions"] == []
    listing = Listing([pi(), pi(OTHER)])
    (tmp_path / "pi" / OTHER).mkdir(parents=True)
    write(tmp_path / "pi", entries=[header(), assistant(ask())])
    ctx.pinative = PiNative(types.SimpleNamespace(catalog=listing, clock=ctx.clock), roots=(tmp_path / "pi",),
                            claude_roots=(tmp_path / "claude",))
    run(ctx.pinative.refresh_local())
    since = ctx.clock.now()
    assert health.snapshot(since + 299)["unread_sessions"] == []
    snap = health.snapshot(since + 300)
    assert snap["unread_sessions"] == [{"session_id": OTHER, "host": "hera", "cause": "no_record",
                                        "since": ts(since)}]
    keys = list(snap)
    assert keys[keys.index("sources") + 1] == "unread_sessions" and keys[-2:] == ["web", "proxy"]
    example = json.loads(contract_blocks("10.1")[0])
    assert keys == list(example) and list(example["unread_sessions"][0]) == list(snap["unread_sessions"][0])
    assert example["unread_sessions"][0]["cause"] in ("no_record", "unreadable", "host_unread")
    # Nothing of it is a notice: the stream holds no item for it.
    assert ctx.db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0


def test_the_readers_stand_ins_of_other_tests_say_that_none_is_unread():
    from tests import test_claude_answer, test_native_answer, test_own_way, test_piasks
    for module in (test_claude_answer, test_native_answer, test_own_way, test_piasks):
        made = [value for value in vars(module).values()
                if isinstance(value, type) and value.__module__ == module.__name__ and hasattr(value, "failing")]
        assert made and all(hasattr(one, "unread_sessions") for one in made), module.__name__
