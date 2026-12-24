"""pi-warden's dialog is looked for a few seconds after its call is first read waiting, and not a whole round
later (the coordinator's ruling of 2026-12-04, on a measurement: the dialog's row came about 30 s after the dialog
opened on hera, and a held call blocks its session). For a session of the gateway's own host, the first reading
that shows calls with no result starts a short timer of that session's own; when it ends the session's record is
read again, and the pane is looked at where the same calls still wait. A command that ended meanwhile costs no
look, as before. A session of another host waits for its next round, as before: a look there is an ssh command.

The record is a real file of the test's and the pane is scripted (`tests.wardenboxes`); the timer is the reader's
own, shortened."""
import asyncio
import dataclasses

import pytest

from agent_inbox.engine import Engine
from agent_inbox.readers import pinative, wardenscreen
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.test_warden_reading import says
from tests.wardenboxes import WardenPane, call, calling, composer, dialog, ran, screen

ID = native_id(SID, CONFIRM_CALL + "c1")
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
SOON = 0.05                                                          # the timer, shortened
PAST = 4 * SOON                                                      # well after it


@pytest.fixture(autouse=True)
def soon(monkeypatch):
    monkeypatch.setattr(wardenscreen, "SOON_S", SOON)


def made(tmp_path, *blocks, far=False, **pane):
    """A gateway over one Pi session stopped in pi-warden's dialog, nothing read yet: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = WardenPane(tmp_path / "pi", *blocks, far=far, **pane)
    session = CLIO if far else PI
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    return ctx, scripted


def looks(pane):
    return sum(1 for argv, stdin in pane.calls if "display-message" in argv or "look" in argv)


def kept(ctx):
    return ctx.pinative.readings()[SID][0]


def rounds_then(ctx, wait=PAST, rounds=1, between=None, far=False):
    """`rounds` rounds of the reader in one loop, `between` after the first, then `wait` seconds of that loop."""
    async def go():
        for at in range(rounds):
            await (ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
            if at == 0 and between is not None:
                between()
        await asyncio.sleep(wait)
        await ctx.engine.tick()
    run(go())


# The same calls: one look, and the question.

def test_the_dialog_is_read_a_moment_after_its_call_is_first_seen_waiting_with_no_second_round(tmp_path):
    ctx, pane = made(tmp_path)
    rounds_then(ctx, wait=0)
    assert looks(pane) == 0 and kept(ctx).state == "none" and kept(ctx).waiting   # the first reading looks at nothing
    assert get_item(ctx.db, ID) is None
    ctx, pane = made(tmp_path / "soon")
    rounds_then(ctx)
    assert looks(pane) == 1 and pane.keys == []
    assert kept(ctx).state == "pending" and isinstance(kept(ctx).asked, WardenAsked)
    item = get_item(ctx.db, ID)
    assert item is not None and item["stream"] == "blocking" and item["ask"] == "warden: allow this bash call?"


def test_the_timer_is_one_and_the_next_round_looks_again_as_it_did(tmp_path):
    ctx, pane = made(tmp_path)
    rounds_then(ctx)
    assert looks(pane) == 1 and ctx.pinative._warden_soon == {}      # ended, and no other was begun
    rounds_then(ctx)                                                 # the next round: the calls wait still
    assert looks(pane) == 2 and ctx.pinative._warden_soon == {} and kept(ctx).state == "pending"


def test_the_second_of_two_dialogs_is_found_at_the_next_round_and_begins_no_timer(tmp_path):
    ctx, pane = made(tmp_path, call("c1"), call("c2", command="git clean -fdx"))
    rounds_then(ctx)
    assert kept(ctx).asked.call_id == CONFIRM_CALL + "c1"
    pane.choose(1)                                                   # the first answered at the terminal: no result yet
    rounds_then(ctx)
    assert kept(ctx).asked.call_id == CONFIRM_CALL + "c2" and looks(pane) == 2


# A result or other calls meanwhile: no look.

def test_a_command_that_ended_before_the_timer_costs_no_look(tmp_path):
    ctx, pane = made(tmp_path)

    def ended():
        pane.queue.clear()
        pane.entries.append(ran("c1"))
        pane.save()
    rounds_then(ctx, between=ended)
    assert looks(pane) == 0 and get_item(ctx.db, ID) is None
    assert kept(ctx).state == "none"                                 # what the round read: the next one reads the result
    rounds_then(ctx)
    assert looks(pane) == 0 and kept(ctx) == pinative.NONE


def test_other_calls_than_those_first_seen_cost_no_look_and_wait_for_their_own_reading(tmp_path):
    ctx, pane = made(tmp_path)

    def went_on():
        pane.entries += [ran("c1"), calling(call("c7", command="sleep 600"))]
        pane.save()
    rounds_then(ctx, between=went_on)
    assert looks(pane) == 0 and get_item(ctx.db, ID) is None


def test_a_turn_that_ended_meanwhile_costs_no_look(tmp_path):
    ctx, pane = made(tmp_path)

    def over():
        pane.entries += [ran("c1"), says("Done.")]
        pane.save()
    rounds_then(ctx, between=over)
    assert looks(pane) == 0


# A session that went away, a round that came first, a remote.

@pytest.mark.parametrize("rounds", [1, 2])                           # by the catalog's word, and by a round's
def test_the_timer_of_a_session_that_went_away_is_dropped(tmp_path, rounds):
    ctx, pane = made(tmp_path)
    reads = []
    record_now = ctx.pinative.record_now

    async def counted(session, seen=None):
        reads.append(session.id)
        return await record_now(session, seen)
    ctx.pinative.record_now = counted

    def gone():
        ctx.catalog.listed.clear()                                   # listed no more
    rounds_then(ctx, rounds=rounds, between=gone)
    assert ctx.pinative._warden_soon == {} and (rounds == 1 or ctx.pinative.readings() == {})
    assert reads == [] and looks(pane) == 0                          # neither read again nor looked at


def test_a_round_that_reads_the_session_before_the_timer_ends_takes_its_place(tmp_path, monkeypatch):
    monkeypatch.setattr(wardenscreen, "SOON_S", 2 * SOON)
    ctx, pane = made(tmp_path)
    rounds_then(ctx, rounds=2)                                       # the second round looks, as it always did
    assert looks(pane) == 1 and kept(ctx).state == "pending"


def test_a_session_of_another_host_waits_for_its_next_round_as_before(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    begun = []
    rounds_then(ctx, far=True, between=lambda: begun.extend(ctx.pinative._warden_soon))
    assert begun == [] and looks(pane) == 0 and kept(ctx).state == "none"   # no timer was so much as begun
    rounds_then(ctx, wait=0, far=True)
    assert looks(pane) == 1 and kept(ctx).state == "pending"


# What the timer's look may not do.

def test_a_look_that_fails_at_the_timer_keeps_the_records_reading_and_the_next_round_looks(tmp_path):
    ctx, pane = made(tmp_path)
    pane.fail.add("look")
    rounds_then(ctx)
    assert kept(ctx).state == "none" and kept(ctx).waiting and get_item(ctx.db, ID) is None
    pane.fail.clear()
    rounds_then(ctx, wait=0)
    assert kept(ctx).state == "pending"


def test_a_dialog_that_is_not_whole_at_the_timer_is_no_question_and_begins_healths_count(tmp_path):
    ctx, pane = made(tmp_path)
    pane.lines = screen(dialog()[:-6])                               # its rows and its foot cut off by a short pane
    rounds_then(ctx)
    assert (kept(ctx).state, kept(ctx).cause) == ("unknown", "screen-unfit") and get_item(ctx.db, ID) is None
    later = ctx.clock.now() + pinative.DIALOG_UNREAD_AFTER_S
    assert [one["cause"] for one in ctx.pinative.unread_sessions(later)] == ["dialog_unread"]


def test_a_pane_with_no_dialog_at_the_timer_is_a_command_at_work(tmp_path):
    ctx, pane = made(tmp_path)
    pane.lines = composer()
    rounds_then(ctx)
    assert looks(pane) == 1 and kept(ctx).state == "none" and get_item(ctx.db, ID) is None


def test_a_reading_that_a_round_made_while_the_timer_looked_is_not_written_over(tmp_path):
    ctx, pane = made(tmp_path)
    local = pane.local

    async def answered_meanwhile(argv, *, timeout, env=None, quiet=False):
        shown = await local(argv, timeout=timeout, env=env)          # the timer's look sees the dialog
        if ctx.pinative._warden_soon:                                # and before it is back, the dialog is answered
            pane.choose(1)
            await ctx.pinative.refresh_local()                       # and a round reads the call's result
        return shown
    ctx.run_text = answered_meanwhile
    rounds_then(ctx)
    assert kept(ctx) == pinative.NONE and get_item(ctx.db, ID) is None
    assert SID not in ctx.pinative._scripted                         # and nothing is left to look at the pane for


def test_the_readers_end_ends_its_timers(tmp_path):
    ctx, pane = made(tmp_path)

    async def go():
        await ctx.pinative.refresh_local()
        (timer,) = ctx.pinative._warden_soon.values()
        wardenscreen.stop(ctx.pinative)
        await asyncio.sleep(PAST)
        return timer
    timer = run(go())
    assert timer.cancelled() and ctx.pinative._warden_soon == {} and looks(pane) == 0


def test_the_timers_look_keeps_the_records_word_for_a_flag(tmp_path):
    # CC-261: the reading that pi-warden's timer keeps for the dialog carries the record's `agent_at`
    ctx, pane = made(tmp_path)
    rounds_then(ctx, wait=0)
    record = kept(ctx)
    ctx, pane = made(tmp_path / "soon")
    rounds_then(ctx)
    assert kept(ctx).state == "pending" and kept(ctx).agent_at == record.agent_at is not None
