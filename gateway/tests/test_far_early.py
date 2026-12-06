"""A remote's Pi session that is at work is read again sooner than its host's next round (John's word of
2026-12-06: pi-warden's approval requests from other hosts reached the Inbox more slowly than hera's own, since
they waited for the next read round). Measured on the fixture fleet with a remote stood in for: a hold's item came
14 s after the hold in the mean and up to 28 s, a dialog's 46 s and up to 58 s, where hera's own came in 5 s and
11 s.

A host is read early only while one of its Pi records is seen to change: its next read then comes
EARLY_PERIOD_S after, for EARLY_FOR_S after the last change, by the same one command, which names that host's Pi
sessions that were read before and no other. A record that shows calls with no result for the first time is read
again after `wardenscreen.SOON_S`, and its pane looked at where the same calls wait still: the second of the two
readings that a look needs, which was the next round's. A host none of whose records changes gets nothing new.

The records are real files' lines and the pane is scripted (`tests.wardenboxes`); the far side's command is
answered as the far side would."""
import asyncio
import dataclasses
import json
import time

import pytest

from agent_inbox.engine import Engine
from agent_inbox.readers import pinative, wardenscreen
from agent_inbox.readers.pinative import EARLY_FOR_S, EARLY_PERIOD_S, REMOTE_PERIOD_S, PiNative
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked, WardenHeld
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item, open_items
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.test_warden_reading import held, says
from tests.wardenboxes import WardenPane, call, calling, ran

CLIO = dataclasses.replace(PI, host="clio", remote="clio")
ID = native_id(SID, CONFIRM_CALL + "c1")


def made(tmp_path, *blocks, at_rest=True, **pane):
    """A gateway over one Pi session of another host, read once: `(ctx, pane)`. `at_rest`: its record ends with a
    turn that is over, and no dialog stands; else it is stopped in pi-warden's dialog."""
    ctx = make_ctx(tmp_path / "state")
    scripted = WardenPane(tmp_path / "pi", *blocks, far=True, **pane)
    if at_rest:
        scripted.queue.clear()
        scripted.entries += [ran("c1"), says("Done.")]
        scripted.save()
    ctx.catalog = Catalog(CLIO)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: CLIO}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    run(ctx.pinative.refresh_remotes())                              # the first read of the record: no change of it
    scripted.calls.clear()
    return ctx, scripted


def records(pane):
    """The far side's reads of the record, each as the words it was given."""
    return [argv[10:] for argv, stdin in pane.calls if stdin == pinative.REMOTE_SCRIPT]


def looks(pane):
    return sum(1 for argv, stdin in pane.calls if stdin != pinative.REMOTE_SCRIPT and "look" in argv)


def kept(ctx):
    return ctx.pinative.readings()[SID][0]


def early(ctx, after=0.0):
    """The reader's early rounds, `after` seconds on: which hosts it read."""
    ctx.clock.advance(after)
    return run(ctx.pinative.refresh_early())


def work(pane, *entries):
    pane.entries += entries
    pane.save()


def holds(pane, call_id="c7"):
    """The session goes on to a call that pi-warden holds with no dialog, and the agent asks about it."""
    work(pane, calling(call(call_id)), held(call_id), says())


def dialogs(pane, call_id="c7"):
    """The session goes on to a call that pi-warden holds in its dialog."""
    block = call(call_id)
    pane.blocks, pane.queue = [block], [call_id]
    work(pane, calling(block))


# A host none of whose records changes gets nothing new.

def test_a_remote_whose_records_do_not_change_is_read_by_its_round_alone(tmp_path):
    ctx, pane = made(tmp_path)
    assert ctx.pinative._early == {} and early(ctx, 3 * REMOTE_PERIOD_S) == []
    run(ctx.pinative.refresh_remotes())                              # its round: unchanged
    assert ctx.pinative._early == {} and early(ctx, 3 * REMOTE_PERIOD_S) == []
    assert len(records(pane)) == 1 and looks(pane) == 0


def test_a_first_read_is_no_change_of_a_record(tmp_path):
    ctx, pane = made(tmp_path, at_rest=False)                        # a dialog standing at the gateway's start
    assert ctx.pinative._early.keys() == {"clio"}                    # but the calls first seen waiting are read soon
    ctx, pane = made(tmp_path / "rest")
    assert ctx.pinative._early == {}


# A record that changed: its host is read again soon, for a while.

def test_a_remote_whose_pi_record_changed_is_read_again_after_the_early_period(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("And done again."))
    run(ctx.pinative.refresh_remotes())                              # the round that sees the change
    assert early(ctx, EARLY_PERIOD_S - 0.1) == []                    # not before its time
    assert early(ctx, 0.2) == ["clio"]
    assert len(records(pane)) == 2 and looks(pane) == 0
    size = sum(len(json.dumps(one)) + 1 for one in pane.entries)
    assert records(pane)[-1] == [f"{SID}:{size}"]                    # the same one command, the size it has kept


def test_early_reads_go_on_for_a_while_after_the_last_change_and_then_stop(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("And done again."))
    run(ctx.pinative.refresh_remotes())
    read = 0
    for _ in range(int(EARLY_FOR_S / EARLY_PERIOD_S) + 3):
        read += len(early(ctx, EARLY_PERIOD_S))
    assert read == int(EARLY_FOR_S / EARLY_PERIOD_S) - 1             # each unchanged, until the while is over
    assert ctx.pinative._early == {} and early(ctx, 10 * EARLY_PERIOD_S) == []


def test_a_change_seen_by_an_early_read_begins_the_while_again(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("One."))
    run(ctx.pinative.refresh_remotes())
    for _ in range(int(EARLY_FOR_S / EARLY_PERIOD_S) - 2):
        early(ctx, EARLY_PERIOD_S)
    work(pane, calling(call("c6")), ran("c6"), says("Two."))
    assert early(ctx, EARLY_PERIOD_S) == ["clio"]                    # this one read the change
    assert sum(len(early(ctx, EARLY_PERIOD_S)) for _ in range(5)) == 5


# A hold: read at the early read, with no wait for the round.

def test_a_hold_on_a_host_at_work_is_read_within_the_early_period(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    run(ctx.pinative.refresh_remotes())                              # the host is at work
    holds(pane)
    assert early(ctx, EARLY_PERIOD_S) == ["clio"]
    assert isinstance(kept(ctx).asked, WardenHeld) and looks(pane) == 0
    run(ctx.engine.tick())
    (item,) = open_items(ctx.db)
    assert is_hold(item) and item["stream"] == "blocking"


# A dialog: the second of its two readings comes soon.

def test_calls_first_seen_waiting_are_read_again_after_a_moment_and_the_pane_is_looked_at_then(tmp_path):
    ctx, pane = made(tmp_path)
    dialogs(pane)
    run(ctx.pinative.refresh_remotes())                              # the first reading: a call at work, no look
    assert looks(pane) == 0 and kept(ctx).state == "none" and kept(ctx).waiting
    assert early(ctx, wardenscreen.SOON_S - 0.1) == []
    assert early(ctx, 0.2) == ["clio"]
    assert looks(pane) == 1 and pane.keys == []
    asked = kept(ctx).asked
    assert isinstance(asked, WardenAsked) and asked.call_id == CONFIRM_CALL + "c7"
    run(ctx.engine.tick())
    assert get_item(ctx.db, native_id(SID, CONFIRM_CALL + "c7"))["stream"] == "blocking"


def test_the_first_sight_may_be_an_early_reads_own(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    run(ctx.pinative.refresh_remotes())
    dialogs(pane)
    assert early(ctx, EARLY_PERIOD_S) == ["clio"] and looks(pane) == 0   # the first reading of the call
    assert early(ctx, wardenscreen.SOON_S) == ["clio"] and looks(pane) == 1
    assert isinstance(kept(ctx).asked, WardenAsked)


def test_a_command_that_ended_before_the_second_reading_costs_no_look(tmp_path):
    ctx, pane = made(tmp_path)
    block = call("c7", command="sleep 2")
    work(pane, calling(block))
    run(ctx.pinative.refresh_remotes())
    work(pane, ran("c7"), says("Slept."))
    assert early(ctx, wardenscreen.SOON_S) == ["clio"]
    assert looks(pane) == 0 and kept(ctx) == pinative.NONE


def test_a_dialog_that_stands_is_looked_at_again_by_its_hosts_round_and_by_no_early_read(tmp_path):
    ctx, pane = made(tmp_path)
    dialogs(pane)
    run(ctx.pinative.refresh_remotes())
    early(ctx, wardenscreen.SOON_S)
    assert looks(pane) == 1
    for _ in range(4):                                               # the host is read early still, for its while
        assert early(ctx, EARLY_PERIOD_S) == ["clio"]
    assert looks(pane) == 1 and isinstance(kept(ctx).asked, WardenAsked)   # and the record's "unchanged" is all it costs
    run(ctx.pinative.refresh_remotes())
    assert looks(pane) == 2 and isinstance(kept(ctx).asked, WardenAsked)   # the round's own look, as it always was


# Which sessions an early read names, and when it is not made.

def test_an_early_read_names_the_hosts_pi_sessions_that_were_read_before_and_no_other(tmp_path):
    ctx, pane = made(tmp_path)
    claude = dataclasses.replace(CLIO, id="2b3c4d5e-1794000700", tool="claude", claude_session_id="x")
    unread = dataclasses.replace(CLIO, id="3c4d5e6f-1794000800")
    there = dataclasses.replace(PI, id="4d5e6f7a-1794000900")       # hera's own
    assert [one.id for one in ctx.pinative._early_sessions([CLIO, claude, unread, there])] == [SID]


def test_a_round_of_a_host_that_is_being_read_is_not_begun_again(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    remote = pane.remote

    async def slow(argv, **more):
        await asyncio.sleep(0.05)
        return await remote(argv, **more)
    ctx.run = slow

    async def both():
        await asyncio.gather(ctx.pinative._refresh_remote("clio", [CLIO]),
                             ctx.pinative._refresh_remote("clio", [CLIO], early=True))
    run(both())
    assert len(records(pane)) == 1                                   # the early read was not made beside the round

    async def round_after_early():
        await asyncio.gather(ctx.pinative._refresh_remote("clio", [CLIO], early=True),
                             ctx.pinative._refresh_remote("clio", [CLIO]))
    run(round_after_early())
    assert len(records(pane)) == 3                                   # and a round waits for an early read, then reads


def test_a_round_that_fails_begins_no_early_read(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    run(ctx.pinative.refresh_remotes())
    assert ctx.pinative._early.keys() == {"clio"}
    pane.fail.add("record")
    assert early(ctx, EARLY_PERIOD_S) == ["clio"]                    # the early read fails
    assert ctx.pinative._early == {} and early(ctx, 10 * EARLY_PERIOD_S) == []
    assert isinstance(kept(ctx), pinative.Reading)


def test_a_host_listed_no_more_is_read_early_no_more(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    run(ctx.pinative.refresh_remotes())
    ctx.catalog.listed.clear()
    assert early(ctx, EARLY_PERIOD_S) == [] and ctx.pinative._early == {}
    assert len(records(pane)) == 1


def test_a_reader_that_reads_no_remotes_makes_no_early_read(tmp_path):
    ctx, pane = made(tmp_path)
    work(pane, calling(call("c5")), ran("c5"), says("Working."))
    run(ctx.pinative.refresh_remotes())
    ctx.pinative._remote = False
    assert early(ctx, EARLY_PERIOD_S) == []


# The reader's own loop.

def test_the_readers_loop_reads_a_hold_long_before_its_hosts_next_round(tmp_path, monkeypatch):
    monkeypatch.setattr(pinative, "REMOTE_PERIOD_S", 1.0)
    monkeypatch.setattr(pinative, "EARLY_PERIOD_S", 0.05)
    monkeypatch.setattr(pinative, "EARLY_TICK_S", 0.01)
    ctx, pane = made(tmp_path)
    monkeypatch.setattr(ctx.clock, "monotonic", time.monotonic)      # the loop's own clock runs

    async def go():
        stop = asyncio.Event()
        loop = asyncio.create_task(ctx.pinative.run(stop))
        await asyncio.sleep(0.1)                                     # the loop's first round: unchanged
        work(pane, calling(call("c5")), ran("c5"), says("Working."))
        await asyncio.sleep(1.0)                                     # the round that sees the host at work
        holds(pane)
        began = time.monotonic()
        while not isinstance(kept(ctx).asked, WardenHeld):
            assert time.monotonic() - began < 0.5, "the hold waited for its host's round"
            await asyncio.sleep(0.005)
        took = time.monotonic() - began
        stop.set()
        await loop
        return took
    assert run(go()) < 0.5                                           # its host's next round was 0.9 s away
