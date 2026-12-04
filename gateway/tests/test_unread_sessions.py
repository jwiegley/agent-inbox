"""A Pi session whose own record the gateway cannot read is said so in Health, never left as silence (the
contracts' C10.1, `unread_sessions`; C8.13). Found on 2026-12-03: a recovered Pi session wrote its record outside
Pi's two roots, both of which held an empty directory for its id, so the reader proved nothing of it, nothing
said so, and a question of its stood unseen for six hours. The reader here cannot find a record that is kept
elsewhere (agent-deck's listing names no file of a Pi session, and its `command` is not read: SEC-11; since CC-134
the gateway's reader does find one of a session of its own host, by the file that the session's Pi holds open:
`tests/test_piheld.py`), so it says which sessions it cannot read: every listed Pi session of which it has proved nothing for UNREAD_AFTER_S, with why and
since when. A session with no record is said so only where a listing has shown it at work: one that has not had
its first turn has no record either, and John is shown nothing that he can do nothing about (J99, J123). The files
here are made from Pi's session format; no test reads a real session's."""
import dataclasses
import json
import types

import pytest

from agent_inbox.clock import FakeClock, ts
from agent_inbox.health import Health
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.pinative import NONE, UNREAD_AFTER_S, PiNative, unread_cause
from agent_inbox.readers.run import RunResult
from agent_inbox.store import meta_get, meta_set, txn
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


def worked(session_id=SID, host="hera"):
    """A Pi session that a listing shows at work, a turn running."""
    return dataclasses.replace(pi(session_id, host), status="running")


def rest(ctx):
    """Every listed session back at its prompt, waiting, as a listing shows one whose turn has ended."""
    ctx.catalog.listed = {session_id: dataclasses.replace(session, status="waiting")
                          for session_id, session in ctx.catalog.listed.items()}


def at(ctx, reader, seconds, *, remote=False):
    """The reader's round at `seconds` after T0, and what it then says is unread."""
    ctx.clock.t = T0 + seconds
    run(reader.refresh_remotes() if remote else reader.refresh_local())
    return reader.unread_sessions(ctx.clock.now())


def test_a_session_with_no_record_is_unread_once_nothing_was_proved_of_it_for_five_minutes(tmp_path):
    write(tmp_path, entries=[header(), assistant(ask())])            # SID has a record, with a question in it
    (tmp_path / OTHER).mkdir()                                       # OTHER's directory is empty; THIRD has none
    ctx, reader = reader_of([pi(), worked(OTHER), worked(THIRD)], tmp_path)
    assert UNREAD_AFTER_S == 300 and reader.unread_sessions(T0) == []
    assert at(ctx, reader, 0) == []
    rest(ctx)                                                        # each seen at work once, and waiting since
    assert at(ctx, reader, 10) == []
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
    ctx, reader = reader_of([worked()], tmp_path)
    assert [one["cause"] for one in at(ctx, reader, 0) + at(ctx, reader, 400)] == ["no_record"]
    path = write(tmp_path, entries=[header(), assistant(ask())])     # its first turn writes the file
    assert at(ctx, reader, 410) == [] and reader.readings()[SID][0].state == "pending"
    path.unlink()
    assert at(ctx, reader, 420) == [] and at(ctx, reader, 700) == []
    assert at(ctx, reader, 720) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0 + 420}]


def test_a_session_that_is_listed_no_more_or_has_stopped_is_not_said_to_be_unread(tmp_path):
    ctx, reader = reader_of([worked(), worked(OTHER)], tmp_path)
    assert len(at(ctx, reader, 0) + at(ctx, reader, 300)) == 2
    ctx.catalog.listed = {SID: dataclasses.replace(pi(), status="stopped")}   # one stopped, the other gone
    assert at(ctx, reader, 310) == []
    ctx.catalog.listed = {SID: pi()}                                 # listed again, waiting: its run begins anew,
    assert at(ctx, reader, 320) == []                                # and that it once worked is not forgotten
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
    sessions = [worked(host="clio"), worked(OTHER, host="clio"), pi(THIRD, host="clio")]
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


# A session with no record is said so only once a listing has shown it at work (J99, J123).

def test_a_session_that_was_only_ever_seen_at_its_prompt_is_never_said_to_have_no_record(tmp_path):
    (tmp_path / SID).mkdir()
    idle = dataclasses.replace(pi(OTHER), status="idle")
    starting = dataclasses.replace(pi(THIRD), status="starting")
    ctx, reader = reader_of([pi(), idle, starting], tmp_path)        # waiting, idle and starting: none at work
    assert at(ctx, reader, 0) == [] and at(ctx, reader, 300) == [] and at(ctx, reader, 90000) == []
    assert reader.readings()[SID][0].cause == "no-file" and reader.readings()[OTHER][0].cause == "no-directory"


@pytest.mark.parametrize("seen", [{"status": "running"}, {"status": "waiting", "substate": "running"}],
                         ids=["status running", "a turn running in the pane"])
def test_once_a_listing_has_shown_it_at_work_it_is_said_so_from_when_nothing_was_first_proved(tmp_path, seen):
    ctx, reader = reader_of([pi()], tmp_path)
    assert at(ctx, reader, 0) == [] and at(ctx, reader, 600) == []   # no record for ten minutes, and never at work
    ctx.catalog.listed = {SID: dataclasses.replace(pi(), **seen)}
    assert at(ctx, reader, 610) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0}]
    rest(ctx)
    assert at(ctx, reader, 620) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0}]


def test_a_stopped_or_queued_session_that_reads_running_is_not_at_work(tmp_path):
    ctx, reader = reader_of([dataclasses.replace(pi(), status="stopped", substate="running")], tmp_path)
    at(ctx, reader, 0)
    ctx.catalog.listed = {SID: pi()}
    assert at(ctx, reader, 10) == [] and at(ctx, reader, 400) == []


def test_the_other_two_causes_need_no_sight_of_work(tmp_path):
    write(tmp_path, raw=b"not a header\n")
    replies = [RunResult(255, None, 0, "", False)]

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        return replies[0]
    ctx, reader = reader_of([pi(), pi(OTHER, host="clio")], tmp_path, runner, hosts=CLIO,
                            destinations={"clio": "clio"})
    at(ctx, reader, 0)
    at(ctx, reader, 0, remote=True)
    at(ctx, reader, 300)
    assert at(ctx, reader, 300, remote=True) == [
        {"session_id": SID, "host": "hera", "cause": "unreadable", "since": T0},
        {"session_id": OTHER, "host": "clio", "cause": "host_unread", "since": T0}]
    replies[0] = answered({OTHER: {"state": "empty"}})               # the host is read again: no record, and the
    assert [one["session_id"] for one in at(ctx, reader, 330, remote=True)] == [SID]   # session never seen at work


def test_what_was_seen_at_work_is_kept_for_the_next_start_and_told_only_when_it_grows(tmp_path):
    told = []
    claude = dataclasses.replace(worked(THIRD), tool="claude", transcript_path=None, claude_session_id=None)
    ctx = types.SimpleNamespace(catalog=Listing([worked(), pi(OTHER), claude]), clock=FakeClock(T0))
    reader = PiNative(ctx, roots=(tmp_path,), claude_roots=(tmp_path / "claude",), remember=told.append)
    run(reader.refresh_local())
    assert told == [(SID,)]                                          # Pi's alone: a Claude session at work is not kept
    run(reader.refresh_local())
    rest(ctx)
    run(reader.refresh_local())
    assert told == [(SID,)]                                          # told once, not at each round
    ctx.catalog.listed[OTHER] = worked(OTHER)
    run(reader.refresh_local())
    assert told == [(SID,), (SID, OTHER)]                            # the oldest first
    # The next start is given what the last one told, and needs no second sight of the session at work.
    ctx = types.SimpleNamespace(catalog=Listing([pi(), pi(THIRD)]), clock=FakeClock(T0))
    again = PiNative(ctx, roots=(tmp_path,), claude_roots=(tmp_path / "claude",), worked=told[-1])
    assert at(ctx, again, 0) == []
    assert at(ctx, again, 300) == [{"session_id": SID, "host": "hera", "cause": "no_record", "since": T0}]


def test_no_more_sessions_are_kept_than_the_bound_and_the_oldest_go_first(tmp_path, monkeypatch):
    from agent_inbox.readers import pinative
    monkeypatch.setattr(pinative, "WORKED_MOST", 3)
    told = []
    ctx = types.SimpleNamespace(catalog=Listing([worked()]), clock=FakeClock(T0))
    reader = PiNative(ctx, roots=(tmp_path,), claude_roots=(tmp_path / "claude",), remember=told.append,
                      worked=("0a0a0a0a-1794000001", "0b0b0b0b-1794000002", "0c0c0c0c-1794000003", "not an id", 7))
    run(reader.refresh_local())                                      # three at the most, and only ids in their form
    assert told == [("0b0b0b0b-1794000002", "0c0c0c0c-1794000003", SID)]


def test_the_gateway_keeps_them_in_its_store_across_a_restart(tmp_path):
    from agent_inbox.readers.pinative import WORKED, remembered, remember_in
    ctx = make_ctx(tmp_path)
    assert remembered(ctx.db) == ()
    remember_in(ctx.db)((SID, OTHER))
    assert remembered(ctx.db) == (SID, OTHER) and json.loads(meta_get(ctx.db, WORKED)) == [SID, OTHER]
    for value in ("{not json", "{}", "7", '["' + SID + '", 7]'):
        with txn(ctx.db):
            meta_set(ctx.db, WORKED, value)
        assert remembered(ctx.db) == ()                              # a value out of its form: none, never an error


def test_the_gateways_own_reader_is_given_what_its_store_kept_and_keeps_what_it_sees(tmp_path):
    from contextlib import closing

    from agent_inbox.readers.pinative import remember_in, remembered
    from agent_inbox.server import build_context
    before = make_ctx(tmp_path, "dev")
    remember_in(before.db)((SID,))
    ctx = build_context(before.cfg)
    with closing(ctx.db):
        ctx.catalog = Listing([pi(), worked(OTHER)])
        run(ctx.pinative.refresh_local())
        assert remembered(ctx.db) == (SID, OTHER) == remembered(before.db)


# What Health says of it (C10.1).

def test_health_lists_the_unread_sessions_each_with_its_time_and_none_where_there_is_no_reader(tmp_path):
    ctx = make_ctx(tmp_path / "state")
    health = Health(ctx)
    assert ctx.pinative is None and health.snapshot(T0)["unread_sessions"] == []
    listing = Listing([pi(), worked(OTHER)])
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
