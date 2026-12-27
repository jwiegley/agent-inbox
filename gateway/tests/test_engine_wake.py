"""A question that a reader has read reaches the Inbox without waiting for the engine's next tick, and a remote
that John's own keys were sent into is read again soon (CC-155).

The engine made an item of a reading at its next tick, TICK_S after the one before: up to 5 s that every item
waited, on hera as from another host. The reader now wakes the engine when a session's reading turns to a
question, and the engine ticks at once, though no sooner than WAKE_GAP_S after its last tick began.

And a remote none of whose Pi records had changed was read by its round alone, REMOTE_PERIOD_S apart, so that
the question which follows John's own answer or message, sent from the Inbox into a session at rest, waited as a
still host's does. The Enter that the gateway sends into a remote's Pi session now begins that host's early
reads (CC-151), as a change seen of a record does.

The records are real files' lines and the pane is scripted (`tests.wardenboxes`)."""
import asyncio
import dataclasses
import json
import logging


from agent_inbox import engine as engine_module
from agent_inbox.engine import Engine
from agent_inbox.executors.native import Terminal
from agent_inbox.readers import pinative, wardenscreen
from agent_inbox.readers.pinative import EARLY_FOR_S, EARLY_PERIOD_S, REMOTE_PERIOD_S, PiNative
from agent_inbox.readers.wardenheld import WardenAsked, WardenHeld
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import open_items
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_far_early import CLIO, dialogs, early, holds, kept, looks, made, records, work
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.test_warden_reading import says
from tests.wardenboxes import WardenPane, call, calling, ran

GAP = 0.05


class Ticks:
    """An engine whose tick does nothing but say when it began, on the loop's clock."""

    def __init__(self, tmp_path, monkeypatch, *, tick_s=30.0, gap_s=GAP, takes=0.0):
        monkeypatch.setattr(engine_module, "TICK_S", tick_s)
        monkeypatch.setattr(engine_module, "WAKE_GAP_S", gap_s)
        self.ctx = make_ctx(tmp_path / "state")
        self.engine = Engine(self.ctx, FakeSources(now=CTX_NOW, sessions={}, hosts=[], stewards={}))
        self.began, self.takes = [], takes
        self.engine.tick = self.tick

    async def tick(self):
        self.began.append(asyncio.get_running_loop().time())
        await asyncio.sleep(self.takes)

    async def ticked(self, count, within=2.0):
        """Wait until `count` ticks have begun; whether they did `within` seconds."""
        until = asyncio.get_running_loop().time() + within
        while len(self.began) < count and asyncio.get_running_loop().time() < until:
            await asyncio.sleep(0.005)
        return len(self.began) >= count


# The engine: a wake brings its next tick.

def test_a_wake_brings_the_next_tick_before_its_time(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        await asyncio.sleep(3 * GAP)                                 # at rest, long past the gap
        assert len(ticks.began) == 1
        woken = asyncio.get_running_loop().time()
        ticks.engine.wake()
        assert await ticks.ticked(2), "the wake brought no tick"
        assert ticks.began[1] - woken < GAP                          # at once: the gap was over already
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())


def test_without_a_wake_the_ticks_keep_their_time(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch, tick_s=0.2)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(3)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert all(0.19 <= later - sooner < 0.3 for sooner, later in zip(ticks.began, ticks.began[1:]))


def test_a_woken_tick_comes_no_sooner_than_the_gap_after_the_tick_before(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch, gap_s=0.3)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        ticks.engine.wake()                                          # right after a tick
        assert await ticks.ticked(2)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert 0.29 <= ticks.began[1] - ticks.began[0] < 0.45


def test_many_wakes_bring_one_tick(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        for _ in range(20):
            ticks.engine.wake()
        await asyncio.sleep(6 * GAP)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert len(ticks.began) == 2


def test_a_wake_while_a_tick_runs_brings_the_tick_after_it(tmp_path, monkeypatch):
    """The tick that runs took its readings at its start (`NativeAsks._read_native`): a question read since is
    the next tick's, which a wake during this one must bring."""
    ticks = Ticks(tmp_path, monkeypatch, takes=0.2)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        await asyncio.sleep(0.05)                                    # the first tick is under way
        ticks.engine.wake()
        assert await ticks.ticked(2), "a wake during a tick was lost"
        assert ticks.began[1] - ticks.began[0] >= 0.2                # after that tick, never beside it
        await asyncio.sleep(0.2 + 4 * GAP)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert len(ticks.began) == 2                                     # and the one wake brought one tick


def test_a_stop_ends_a_woken_engine_at_once(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch, gap_s=20.0)

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        ticks.engine.wake()                                          # it waits out the gap now
        await asyncio.sleep(0.05)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert len(ticks.began) == 1


def test_a_wake_before_the_engine_runs_is_no_fault(tmp_path, monkeypatch):
    ticks = Ticks(tmp_path, monkeypatch)
    ticks.engine.wake()                                              # no loop runs yet

    async def scenario():
        stop = asyncio.Event()
        loop = asyncio.create_task(ticks.engine.run(stop))
        assert await ticks.ticked(1)
        await asyncio.sleep(4 * GAP)
        stop.set()
        await asyncio.wait_for(loop, 2.0)
    run(scenario())
    assert len(ticks.began) == 1                                     # the first tick reads all there is


# The reader: a reading that turns to a question wakes the engine.

def wakes(ctx):
    """Count the wakes that the reader gives the context's engine from now on."""
    counted = []
    ctx.engine.wake = lambda: counted.append(ctx.clock.monotonic())
    return counted


def faults(caplog):
    """The log's lines that say something failed."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [line["event"] for line in lines if line["event"].endswith("_failed")]


def near(tmp_path, *blocks, **pane):
    """A gateway over one Pi session of this host, at rest and read once: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = WardenPane(tmp_path / "pi", *blocks, **pane)
    scripted.queue.clear()
    scripted.entries += [ran("c1"), says("Done.")]
    scripted.save()
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    run(ctx.pinative.refresh_local())
    return ctx, scripted


def test_a_local_reading_that_turns_to_a_question_wakes_the_engine(tmp_path):
    ctx, pane = near(tmp_path)
    woken = wakes(ctx)
    run(ctx.pinative.refresh_local())                                # at rest still
    assert woken == [] and kept(ctx).state == "none"
    holds(pane)
    run(ctx.pinative.refresh_local())
    assert isinstance(kept(ctx).asked, WardenHeld) and len(woken) == 1


def test_a_question_that_stands_wakes_the_engine_once(tmp_path):
    ctx, pane = near(tmp_path)
    woken = wakes(ctx)
    holds(pane)
    for _ in range(3):                                               # the round that reads it, and two that find it as it was
        run(ctx.pinative.refresh_local())
        ctx.clock.advance(pinative.LOCAL_PERIOD_S)
    assert kept(ctx).state == "pending" and len(woken) == 1


def test_a_dialog_that_stands_wakes_the_engine_once(tmp_path, monkeypatch):
    """Its pane is looked at again at every round while it stands (`_scripted`), and what is made of it kept
    again: the same question, and no wake."""
    monkeypatch.setattr(wardenscreen, "SOON_S", 30.0)                # the rounds' two readings, not the timer's
    ctx, pane = near(tmp_path)
    woken = wakes(ctx)
    dialogs(pane)

    async def rounds():
        for _ in range(4):
            await ctx.pinative.refresh_local()
            ctx.clock.advance(pinative.LOCAL_PERIOD_S)
        wardenscreen.stop(ctx.pinative)
    run(rounds())
    assert isinstance(kept(ctx).asked, WardenAsked) and len(woken) == 1


def test_a_remotes_question_that_stands_wakes_the_engine_once(tmp_path):
    ctx, pane = made(tmp_path)
    woken = wakes(ctx)
    holds(pane)
    for _ in range(3):                                               # each round keeps its reading again
        run(ctx.pinative.refresh_remotes())
        ctx.clock.advance(REMOTE_PERIOD_S)
    assert isinstance(kept(ctx).asked, WardenHeld) and len(woken) == 1


def test_another_question_of_the_same_session_wakes_the_engine_again(tmp_path):
    ctx, pane = near(tmp_path)
    woken = wakes(ctx)
    holds(pane, "c7")
    run(ctx.pinative.refresh_local())
    first = kept(ctx).asked
    holds(pane, "c8")                                                # held again, with no reading at rest between
    run(ctx.pinative.refresh_local())
    assert kept(ctx).state == "pending" and kept(ctx).asked != first and len(woken) == 2


def test_a_reading_that_turns_from_a_question_wakes_nothing(tmp_path):
    ctx, pane = near(tmp_path)
    holds(pane)
    run(ctx.pinative.refresh_local())
    woken = wakes(ctx)
    work(pane, *(one for n in range(11) for one in (calling(call(f"g{n}")), ran(f"g{n}"))), says("Went on."))
    run(ctx.pinative.refresh_local())
    assert kept(ctx).state == "none" and woken == []


def test_the_local_timers_dialog_wakes_the_engine(tmp_path, monkeypatch):
    """A dialog's question is read by the session's own timer, SOON_S after its calls were first seen waiting
    (CC-140): that reading, between two rounds, wakes the engine too."""
    monkeypatch.setattr(wardenscreen, "SOON_S", 0.01)
    ctx, pane = near(tmp_path)
    woken = wakes(ctx)

    async def scenario():
        dialogs(pane)
        await ctx.pinative.refresh_local()                           # the calls with no result: no question yet
        assert kept(ctx).state == "none" and woken == []
        for _ in range(200):
            if kept(ctx).state == "pending":
                break
            await asyncio.sleep(0.01)
    run(scenario())
    assert isinstance(kept(ctx).asked, WardenAsked) and len(woken) == 1


def test_a_remote_rounds_question_wakes_the_engine(tmp_path):
    ctx, pane = made(tmp_path)
    woken = wakes(ctx)
    run(ctx.pinative.refresh_remotes())
    assert woken == []
    holds(pane)
    run(ctx.pinative.refresh_remotes())
    assert isinstance(kept(ctx).asked, WardenHeld) and len(woken) == 1


def test_an_early_reads_question_wakes_the_engine(tmp_path):
    ctx, pane = made(tmp_path)
    woken = wakes(ctx)
    dialogs(pane)
    run(ctx.pinative.refresh_remotes())                              # the calls with no result
    assert kept(ctx).state == "none" and woken == []
    assert early(ctx, wardenscreen.SOON_S) == ["clio"]               # the second reading, and the look
    assert isinstance(kept(ctx).asked, WardenAsked) and len(woken) == 1
    assert early(ctx, EARLY_PERIOD_S) == ["clio"] and len(woken) == 1   # as it was


def test_a_reader_with_no_engine_reads_as_before(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = near(tmp_path)
    ctx.engine = None
    holds(pane)
    run(ctx.pinative.refresh_local())
    assert isinstance(kept(ctx).asked, WardenHeld) and faults(caplog) == []


def test_an_engine_that_cannot_be_woken_costs_no_reading(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = near(tmp_path)

    def broken():
        raise RuntimeError("no loop")
    ctx.engine.wake = broken
    holds(pane)
    run(ctx.pinative.refresh_local())
    assert isinstance(kept(ctx).asked, WardenHeld)                   # the next tick makes its item
    assert faults(caplog) == ["pinative.wake_failed"]


def test_the_woken_engines_tick_makes_the_item(tmp_path, monkeypatch):
    """The whole of it: the reader's loop and the engine's own, with a tick time that the test would never
    wait out. The hold's item is in the store well before one."""
    monkeypatch.setattr(engine_module, "TICK_S", 60.0)
    monkeypatch.setattr(engine_module, "WAKE_GAP_S", GAP)
    monkeypatch.setattr(pinative, "LOCAL_PERIOD_S", 0.05)
    ctx, pane = near(tmp_path)
    ctx.holds.attach(ctx.engine)

    async def scenario():
        stop = asyncio.Event()
        loops = [asyncio.create_task(ctx.engine.run(stop)), asyncio.create_task(ctx.pinative.run(stop))]
        await asyncio.sleep(0.3)                                     # the first tick, and rounds at rest
        assert [item for item in open_items(ctx.db) if is_hold(item)] == []
        holds(pane)
        found = []
        for _ in range(300):
            found = [item for item in open_items(ctx.db) if is_hold(item)]
            if found:
                break
            await asyncio.sleep(0.01)
        stop.set()
        await asyncio.wait_for(asyncio.gather(*loops), 5.0)
        return found
    assert len(run(scenario())) == 1


# John's own keys, sent into a remote's Pi session: its host is read again soon.

async def entered(ctx, session=CLIO, destination="builder@clio"):
    """The gateway's Enter into the session's pane, as every answer and message of John's ends."""
    terminal = Terminal(ctx, session, destination)
    assert await terminal.look() is not None
    return await terminal.enter()


def test_an_enter_into_a_remotes_pi_session_begins_its_hosts_early_reads(tmp_path):
    ctx, pane = made(tmp_path)
    assert ctx.pinative._early == {} and early(ctx, 3 * REMOTE_PERIOD_S) == []   # a still host: its round alone
    assert run(entered(ctx)) is True
    pane.calls.clear()
    assert early(ctx, EARLY_PERIOD_S - 0.1) == []
    assert early(ctx, 0.2) == ["clio"]
    assert len(records(pane)) == 1 and looks(pane) == 0              # the one command, and no look


def test_the_early_reads_after_an_enter_last_as_long_as_a_changes(tmp_path):
    ctx, pane = made(tmp_path)
    run(entered(ctx))
    read = 0
    for _ in range(int(EARLY_FOR_S / EARLY_PERIOD_S) + 3):
        read += len(early(ctx, EARLY_PERIOD_S))
    assert read == int(EARLY_FOR_S / EARLY_PERIOD_S) - 1             # nothing came of it: the while ends
    assert ctx.pinative._early == {} and early(ctx, 10 * EARLY_PERIOD_S) == []


def test_the_question_after_johns_enter_is_read_by_early_reads(tmp_path):
    """What it is for: the session, at rest on a still host, is sent John's words, works, and stops in
    pi-warden's dialog. The item is there with no round at all."""
    ctx, pane = made(tmp_path)
    woken = wakes(ctx)
    run(entered(ctx))
    dialogs(pane)                                                    # the session's next call, held
    assert early(ctx, EARLY_PERIOD_S) == ["clio"]                    # its calls with no result
    assert kept(ctx).state == "none"
    assert early(ctx, wardenscreen.SOON_S) == ["clio"]               # the second reading, and the look
    assert isinstance(kept(ctx).asked, WardenAsked) and len(woken) == 1


def test_an_enter_puts_off_no_early_read_that_is_due_sooner(tmp_path):
    ctx, pane = made(tmp_path)
    dialogs(pane)
    run(ctx.pinative.refresh_remotes())                              # calls with no result: due in SOON_S
    due = ctx.pinative._early["clio"]
    run(entered(ctx))
    assert ctx.pinative._early["clio"] == due
    assert early(ctx, wardenscreen.SOON_S) == ["clio"]


def test_an_enter_whose_command_failed_begins_them_too(tmp_path):
    """A command that failed may have sent its key: what follows is read as soon."""
    ctx, pane = made(tmp_path)
    pane.fail = {"enter"}
    assert run(entered(ctx)) is False
    assert early(ctx, EARLY_PERIOD_S) == ["clio"]


def test_an_enter_with_no_pane_named_sends_nothing_and_begins_nothing(tmp_path):
    ctx, pane = made(tmp_path)
    assert run(Terminal(ctx, CLIO, "builder@clio").enter()) is False  # no look named its pane
    assert ctx.pinative._early == {} and pane.calls == []


def test_an_enter_into_a_session_of_this_host_begins_nothing(tmp_path):
    ctx, pane = near(tmp_path)
    assert run(entered(ctx, PI, None)) is True
    assert ctx.pinative._early == {} and ctx.pinative._early_until == {}
    ctx.pinative.expect(PI)                                          # and the reader, told of one, begins none
    assert ctx.pinative._early == {} and ctx.pinative._early_until == {}


def test_an_enter_into_a_remotes_claude_session_begins_nothing(tmp_path):
    """The early reads name Pi sessions alone (CC-151): a Claude session's Enter would buy reads of other
    sessions' records and none of its own."""
    ctx, pane = made(tmp_path)
    ctx.pinative.expect(dataclasses.replace(CLIO, tool="claude"))
    assert ctx.pinative._early == {} and ctx.pinative._early_until == {}
    ctx.pinative.expect(CLIO)                                        # where the same host's Pi session does
    assert ctx.pinative._early.keys() == {"clio"}


def test_an_enter_with_no_reader_is_sent_as_before(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    ctx.pinative = None
    assert run(entered(ctx)) is True and faults(caplog) == []


def test_a_reader_that_fails_at_it_costs_no_enter(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)

    def broken(session):
        raise RuntimeError("no")
    ctx.pinative.expect = broken
    assert run(entered(ctx)) is True and faults(caplog) == ["native.expect_failed"]
