# gateway/tests/test_poll_at_start.py
"""CC-194: at a start, a send of the gateway's own way is not read for its reply before its host's first listing.

The gateway's own way reads a reply through the catalog's row of the send's session (`executors.conductor._own_poll`),
and with no row it answers as a poll that the launcher failed, with no read made. A process that starts has hera's
listing before its loops begin (`server.first_listing`), and each remote's only when the catalog's first round of
them ends, seconds later, after the engine's first tick. So the first tick after a start found no row for a send
to a remote's session, logged `conductor.poll_failed` for it, and put its next poll off as a failure's is: a minute
for a send within its hour, five for one held for want of a reply. One line for each such send at every start, and
none of them a failure of anything.

Now such a send waits, unread, while the catalog lacks its session and holds no listing of its host, for at most
LISTING_WAIT_S from the process's first reading of the replies, and is read at the first tick after the listing.

The first tests are the gateway's own start over the fixture fleet (`helpers.dev_state`): its context
(`server.build_context`), its recovery and first listing (`server.startup`, `server.first_listing`), and the
engine's ticks, with agent-deck's stand-in run as a program. The stand-in refuses a send to its remote's session,
which has no pane, so that one call alone is answered here (`carrying`). The rest are of the rule alone, over the
fixtures' catalog made anew and read when the test says (`unread`, `listed`).

CC-199, at the end: the same wait for a send that is watched for its typed text (`conductor.watch_typed`). A
steward's line typed into a turn in progress is read for in its session's record for ten minutes, and ended
`uncertain` where the record never shows it. The watch reads the record by the catalog's row of the session, so a
start whose catalog had no row yet ended every watch whose ten minutes were over `uncertain` at its first tick,
with no read made. Now such a send is not judged while it waits for its host's first listing, by CC-194's own rule
and bound, and the tick after the listing reads the record and judges."""
import asyncio
import json
import logging
import time
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import Clock, FakeClock
from agent_inbox.context import SendPolls
from agent_inbox.devfleet import talkback
from agent_inbox.executors import conductor
from agent_inbox.executors.conductor import LISTING_WAIT_S, match_replies
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.run import RunResult
from agent_inbox.server import build_context, first_listing, startup
from agent_inbox.store import get_item
from tests import test_own_way as own
from tests import test_steward_calls as steward_calls
from tests.test_claudenative import CLAUDE_ID, prompt
from tests.helpers import client_for, dev_state, enrol, run, signed, until
from tests.test_conductor_route import (LISTED, MID, NOW, SID, STATUS, STEWARD_CHAT, failed, launched, messages,
                                        own_way, polls, result, rows, sent_message, ticked_at)
from tests.test_own_way import LATER, paused
from tests.test_send_let_go import logged
from tests.test_steward_answers import AT_WORK, NOT_SAID, queued

REMOTE, REMOTE_ID = "dev-remote", "de0e0020-1794100000"  # the fixture fleet's remote, and its dev-remote-workflow
REMOTE_CHAT = f"chat:{REMOTE_ID}"
OUTPUT_CALL = ["remote", REMOTE, "session", "output", "--json", REMOTE_ID]  # the own way's poll of that session
SUBMITTED = {"success": True, "session_id": REMOTE_ID, "session_title": "dev-remote-workflow",
             "message": "(echoed text)", "tagged": False, "delivery": "submitted", "submitted": True,
             "confirmation": "confirmed"}
FAILED = {"outcome": "held", "reason": "launcher_failed"}
# The stand-in's wrapper, devbin/agent-deck, runs the interpreter of the venv beside it (`tests.test_devfleet`).
needs_venv = pytest.mark.skipif(not (Path(__file__).resolve().parents[1] / ".venv/bin/python").exists(),
                                reason="the stand-in's wrapper runs the venv's interpreter")


@pytest.fixture(autouse=True)
def nothing_kept(monkeypatch):
    """What the route keeps of its polls for the life of a process is a test's own, and gone after it."""
    for kept in ("_POLL_FAILED", "_LATE_POLLED", "_OWN_POLLED"):
        monkeypatch.setattr(conductor, kept, {})
    monkeypatch.setattr(conductor, "OWN_CONFIRM_EVERY_S", 0)
    monkeypatch.setattr(conductor, "OWN_IDLE_EVERY_S", 0)


# The gateway's start over the fixture fleet.

def carrying(ctx):
    """The context's runner as one that keeps each call's words after the program's name, and answers the send to
    the remote's session as agent-deck answers a submitted one, which the stand-in refuses: those calls."""
    calls, real = [], ctx.run

    async def runner(argv, **given):
        calls.append(list(argv[1:]))
        if argv[1:5] == ["remote", REMOTE, "session", "send"]:
            return RunResult(0, SUBMITTED, 0, "", False)
        return await real(argv, **given)

    ctx.run = runner
    return calls


def begun(cfg, clock):
    """A process of the gateway begun over the fixture fleet at `clock`, as `server.serve` begins one before its
    loops: its context, the start's recovery and hera's listing. Nothing is kept from a process before it. The
    context, and the calls that its runner is given from here on (`carrying`)."""
    for kept in (conductor._POLL_FAILED, conductor._LATE_POLLED, conductor._OWN_POLLED):
        kept.clear()
    ctx = build_context(cfg, clock)

    async def start():
        await startup(ctx)
        await first_listing(ctx)

    run(start())
    return ctx, carrying(ctx)


def held_send(cfg, clock):
    """A process that reads the whole fleet, carries a message of John's to the remote's session by the gateway's
    own way, from that session's chat, and reads no reply to it within its hour: the send's row ends `held`, and
    is read again for a day. The process ends there. The row."""
    ctx, calls = begun(cfg, clock)
    device = enrol(ctx)

    async def post(c, path, payload):
        return await signed(c, "POST", path, body=json.dumps(payload).encode(), keyid=device + ".sig", scalar=1,
                            created=int(clock.now()))

    async def go():
        await ctx.catalog.refresh_remotes()
        async with client_for(build_app(ctx)) as c:
            assert await (await post(c, "/v1/chats", {"session": REMOTE_ID})).json() == {
                "chat_id": REMOTE_CHAT, "created": True}
            message = {"message_id": MID, "text": "Status, please.", "as_command": False, "confirm": None,
                       "hold_ms": 0}
            assert (await post(c, f"/v1/chats/{REMOTE_CHAT}/messages", message)).status == 202
            await ctx.holds.tick(clock.now())
            await until(lambda: [row["state"] for row in rows(ctx)] == ["sent"])  # the hold's own task sends it
        assert await match_replies(ctx, clock.now()) == 0
        clock.advance(conductor.NO_REPLY_S + 10)
        await ctx.catalog.refresh_remotes()
        assert await match_replies(ctx, clock.now()) == 0

    try:
        run(go())
        (row,) = rows(ctx)
        assert get_item(ctx.db, REMOTE_CHAT)["asker"]["host"] == REMOTE
    finally:
        ctx.db.close()
    assert (row["state"], row["session_id"], json.loads(row["baseline"])["own_way"]) == ("held", REMOTE_ID, True)
    assert calls.count(OUTPUT_CALL) == 3  # what stood before the send, and its two polls
    return row


@needs_venv
def test_a_start_with_a_held_send_logs_no_failed_poll_before_its_hosts_first_listing_and_polls_it_after(
        tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    cfg, clock = dev_state(tmp_path), FakeClock(time.time())
    row = held_send(cfg, clock)
    clock.advance(600)
    ctx, calls = begun(cfg, clock)                                   # a start: hera listed, the remote not yet
    try:
        assert list(ctx.catalog.hosts()) == ["hera"] and ctx.catalog.session(REMOTE_ID) is None
        run(ctx.engine.tick())                                       # the engine's first tick comes first
        assert logged(caplog, "conductor.poll_failed") == [] and calls == []
        assert rows(ctx) == [row]                                    # as the last process left it
        clock.advance(5)
        run(ctx.engine.tick())
        assert logged(caplog, "conductor.poll_failed") == [] and calls == []
        run(ctx.catalog.refresh_remotes())                           # the remotes' first round ends
        assert ctx.catalog.hosts()[REMOTE].listed_at is not None
        clock.advance(5)
        run(ctx.engine.tick())                                       # and the next tick reads the send, once
        assert calls == [OUTPUT_CALL] and logged(caplog, "conductor.poll_failed") == []
        assert rows(ctx) == [row]                                    # nothing new said there: held, as it was
        # The session answers: the reply is found by the late polls, five minutes apart, as it ever was.
        talkback.write_live(cfg.state_dir, REMOTE_ID, response="All quiet on the remote.", status="waiting")
        for _ in range(2):                                           # seen, and then its turn over by a listing since
            clock.advance(conductor.LATE_POLL_S + 1)
            run(ctx.catalog.refresh_remotes())
            run(ctx.engine.tick())
        assert calls == [OUTPUT_CALL] * 3 and logged(caplog, "conductor.poll_failed") == []
        (replied,) = rows(ctx)
        assert (replied["state"], replied["send_id"]) == ("replied", row["send_id"])
        john, agent = messages(ctx, REMOTE_CHAT)
        assert (agent["from"], agent["text"], john["delivery"]["state"]) == (
            "agent", "All quiet on the remote.", "replied")
        clock.advance(conductor.LATE_POLL_S + 1)
        run(ctx.engine.tick())
        assert calls == [OUTPUT_CALL] * 3 and len(messages(ctx, REMOTE_CHAT)) == 2  # read no more, and said once
    finally:
        ctx.db.close()


@needs_venv
def test_a_start_whose_remote_is_not_listed_polls_the_held_send_once_the_wait_is_over_and_logs_its_failure_once(
        tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    cfg, clock = dev_state(tmp_path), FakeClock(time.time())
    row = held_send(cfg, clock)
    clock.advance(600)
    doc = json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())
    doc["remotes"][0]["reachable"] = False                           # the remote is down when the gateway starts
    (cfg.state_dir / "fleet" / "fleet.json").write_text(json.dumps(doc))
    ctx, calls = begun(cfg, clock)
    try:
        run(ctx.engine.tick())
        run(ctx.catalog.refresh_remotes())                           # tried, and not got: no listing of it yet
        assert ctx.catalog.hosts()[REMOTE] == HostState(False, clock.now(), None)
        clock.advance(LISTING_WAIT_S - 1)
        run(ctx.engine.tick())
        assert logged(caplog, "conductor.poll_failed") == []
        clock.advance(1)
        run(ctx.engine.tick())                                       # the wait is over: the poll fails, as before
        assert logged(caplog, "conductor.poll_failed") == [{"send": row["send_id"]}]
        clock.advance(conductor.LATE_POLL_S + 1)
        run(ctx.engine.tick())
        assert logged(caplog, "conductor.poll_failed") == [{"send": row["send_id"]}]  # once for the send (CC-185)
        assert calls == [] and rows(ctx) == [row]                    # no row of the session: nothing to ask
    finally:
        ctx.db.close()


@needs_venv
def test_the_engines_and_the_catalogs_loops_begun_together_log_no_failed_poll_and_read_the_held_send(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    cfg, clock = dev_state(tmp_path), FakeClock(time.time())
    row = held_send(cfg, clock)
    ctx, calls = begun(cfg, Clock())                                 # at the wall clock, as the gateway serves

    async def served():
        """The two loops as `server._loops` begins them, until the send was read after the remote's listing."""
        stop = asyncio.Event()
        loops = [asyncio.create_task(ctx.engine.run(stop)), asyncio.create_task(ctx.catalog.run(stop))]
        try:
            await until(lambda: REMOTE in ctx.catalog.hosts(), timeout=30.0)
            ctx.engine.wake()                                        # the next tick now, not five seconds on
            await until(lambda: OUTPUT_CALL in calls, timeout=30.0)
        finally:
            stop.set()
            await asyncio.gather(*loops, return_exceptions=True)

    try:
        run(served())
        assert logged(caplog, "conductor.poll_failed") == [] and logged(caplog, "engine.tick_failed") == []
        assert calls.count(OUTPUT_CALL) == 1 and rows(ctx) == [row]
    finally:
        ctx.db.close()


# The rule alone, over the fixtures' catalog.

def unread(ctx, listed=LISTED):
    """The context as a process that has just started: nothing kept of its polls, and its catalog made anew, no
    listing read. What agent-deck lists for hera when the test reads it (`listed`): its `rows` and its `code`."""
    listing = {"rows": listed, "code": 0}

    async def runner(argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = tuple(word for word in argv[1:] if not word.startswith("-"))
        if words[:1] == ("list",):
            return result(listing["rows"]) if listing["code"] == 0 else failed(listing["code"])
        if words[:2] == ("conductor", "status"):
            return result(STATUS)
        raise KeyError(words)

    ctx.catalog, ctx.polls = Catalog(ctx.cfg, ctx.clock, run=runner), SendPolls()
    for kept in (conductor._POLL_FAILED, conductor._LATE_POLLED, conductor._OWN_POLLED):
        kept.clear()
    return listing


def listed(ctx):
    """hera's listing read once, at the context's clock."""
    run(ctx.catalog.refresh_local())


def outputs(ctx):
    """The own way's polls: agent-deck's `session output` calls."""
    return [argv for argv, _ in ctx.calls if argv[1:3] == ["session", "output"]]


def own_sent(tmp_path):
    """A context whose steward chat holds a message of John's that the gateway's own way carried, awaiting its
    reply, and how many times `session output` was called for it by then."""
    ctx, d = paused(tmp_path)
    assert own.sent_message(ctx, d) == 202 and rows(ctx)[0]["state"] == "sent"
    return ctx, len(outputs(ctx))


def test_a_send_of_the_own_way_waits_for_its_hosts_first_listing_and_is_polled_at_the_tick_after_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, before = own_sent(tmp_path)
    (row,) = rows(ctx)
    unread(ctx)
    for at in (5, 10, 15):
        assert ticked_at(ctx, at) == 0
    assert len(outputs(ctx)) == before and logged(caplog, "conductor.poll_failed") == []
    assert rows(ctx) == [row] and conductor._POLL_FAILED == {} and ctx.polls.failing == set()
    listed(ctx)
    assert ticked_at(ctx, 20) == 0 and len(outputs(ctx)) == before + 1  # at once, not a minute after a failure
    assert logged(caplog, "conductor.poll_failed") == []
    assert ticked_at(ctx, 25) == 0 and len(outputs(ctx)) == before + 2  # and at each tick after it, as ever


def test_a_held_send_of_the_own_way_waits_likewise_and_is_polled_at_the_tick_after_the_listing(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, before = own_sent(tmp_path)
    assert ticked_at(ctx, conductor.NO_REPLY_S + 5) == 0
    (row,) = rows(ctx)
    assert row["state"] == "held" and json.loads(row["baseline"])["late"] is True
    before = len(outputs(ctx))
    unread(ctx)
    at = conductor.NO_REPLY_S + 600                                  # a later process
    assert ticked_at(ctx, at) == 0 and ticked_at(ctx, at + 5) == 0
    assert len(outputs(ctx)) == before and logged(caplog, "conductor.poll_failed") == [] and rows(ctx) == [row]
    assert conductor._LATE_POLLED == {}                              # no poll was made: none to count five minutes from
    listed(ctx)
    assert ticked_at(ctx, at + 10) == 0 and len(outputs(ctx)) == before + 1
    assert ticked_at(ctx, at + 15) == 0 and len(outputs(ctx)) == before + 1  # then five minutes apart, as ever
    assert ticked_at(ctx, at + 11 + conductor.LATE_POLL_S) == 0 and len(outputs(ctx)) == before + 2
    assert logged(caplog, "conductor.poll_failed") == [] and rows(ctx)[0]["state"] == "held"


def test_the_reply_that_came_while_the_gateway_was_down_is_matched_once_after_the_listing(tmp_path):
    ctx, _ = own_sent(tmp_path)
    unread(ctx)
    own_way(ctx, LATER)                                              # the session answered meanwhile
    assert ticked_at(ctx, 5) == 0 and len(messages(ctx)) == 1
    listed(ctx)
    assert ticked_at(ctx, 10) == 0                                   # seen once
    ctx.clock.advance(2)
    listed(ctx)                                                      # and its turn over by a listing since
    assert ticked_at(ctx, 15) == 1 and ticked_at(ctx, 20) == 0
    john, agent = messages(ctx)
    assert (agent["text"], john["delivery"]["state"], rows(ctx)[0]["state"]) == (LATER["content"], "replied",
                                                                                 "replied")


def test_the_wait_ends_after_its_bound_and_the_poll_then_fails_and_is_logged_as_before(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, before = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    unread(ctx)
    assert ticked_at(ctx, 5) == 0                                    # the process's first reading
    assert ticked_at(ctx, 5 + LISTING_WAIT_S - 1) == 0 and logged(caplog, "conductor.poll_failed") == []
    assert ticked_at(ctx, 5 + LISTING_WAIT_S) == 0
    assert logged(caplog, "conductor.poll_failed") == [{"send": send_id}] and send_id in conductor._POLL_FAILED
    assert ticked_at(ctx, 5 + LISTING_WAIT_S + conductor.POLL_RETRY_S) == 0  # a minute on, and once for the send
    assert logged(caplog, "conductor.poll_failed") == [{"send": send_id}]
    assert len(outputs(ctx)) == before and rows(ctx)[0]["state"] == "sent"   # the catalog has no row to ask by


def test_a_listing_that_failed_is_no_listing_and_the_wait_goes_on_to_its_bound(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    listing = unread(ctx)
    listing["code"] = 1
    listed(ctx)
    assert ctx.catalog.hosts()["hera"].listed_at is None
    assert ticked_at(ctx, 5) == 0 and ticked_at(ctx, 5 + LISTING_WAIT_S - 1) == 0
    assert logged(caplog, "conductor.poll_failed") == []
    assert ticked_at(ctx, 5 + LISTING_WAIT_S) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]


def test_a_send_whose_session_its_hosts_listing_lacks_is_polled_and_its_failure_logged_at_once(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    unread(ctx, [row for row in LISTED if row["id"] != SID])
    listed(ctx)                                                      # hera was listed, and has no such session
    assert ticked_at(ctx, 5) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]


def test_a_send_whose_chat_and_item_the_store_holds_no_more_waits_as_one_whose_host_is_not_listed(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, before = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    with ctx.db:
        ctx.db.execute("DELETE FROM items WHERE id = ?", (STEWARD_CHAT,))
    assert get_item(ctx.db, STEWARD_CHAT) is None
    unread(ctx, [row for row in LISTED if row["id"] != SID])
    listed(ctx)                                                      # no host can be told: no listing is its host's
    assert ticked_at(ctx, 5) == 0 and logged(caplog, "conductor.poll_failed") == []
    assert ticked_at(ctx, 5 + LISTING_WAIT_S) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]
    assert len(outputs(ctx)) == before


def test_a_send_whose_session_is_listed_is_polled_at_the_first_tick_though_the_store_cannot_tell_its_host(tmp_path):
    ctx, before = own_sent(tmp_path)
    with ctx.db:
        ctx.db.execute("DELETE FROM items WHERE id = ?", (STEWARD_CHAT,))
    unread(ctx)
    listed(ctx)
    assert ticked_at(ctx, 5) == 0 and len(outputs(ctx)) == before + 1


def test_a_host_listed_once_in_the_process_is_listed_though_its_last_listing_failed(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    listing = unread(ctx, [row for row in LISTED if row["id"] != SID])
    listed(ctx)
    listing["code"] = 1
    listed(ctx)
    hera = ctx.catalog.hosts()["hera"]
    assert not hera.reachable and hera.listed_at is not None
    assert ticked_at(ctx, 5) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]


def test_a_send_that_the_copy_reads_is_polled_at_the_first_tick_whatever_is_listed(tmp_path):
    ctx, _ = sent_message(tmp_path)                                  # the conductor route's, read by the launcher
    unread(ctx)
    assert ticked_at(ctx, 5) == 0 and len(polls(ctx)) == 1 and launched(ctx, "transcript") != []


def test_with_no_catalog_at_all_nothing_waits(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, _ = own_sent(tmp_path)
    send_id = rows(ctx)[0]["send_id"]
    unread(ctx)
    ctx.catalog = None
    assert ticked_at(ctx, 5) == 0 and logged(caplog, "conductor.poll_failed") == [{"send": send_id}]


def test_the_wait_is_as_long_as_the_remotes_first_round_can_be():
    from agent_inbox.readers.catalog import LIST_TIMEOUT_S, REMOTE_TIMEOUT_S
    assert LISTING_WAIT_S == LIST_TIMEOUT_S + REMOTE_TIMEOUT_S == 45


# CC-199: a send watched for its typed text is not judged before its host's first listing.

LINES = {"digest": "digest", "more": "nix-4 more"}                 # what each call types (`steward_calls.calls`)


def watched_send(tmp_path, op="digest"):
    """A context whose steward was sent `op`'s line by the gateway's own way while its turn ran: typed, not in its
    session's record within the send's own ten seconds, and so watched for there until WATCH_S after the send
    (`conductor.watch_typed`). The context; `record`, which writes the session's record again with more entries
    after those it holds; how long after NOW the watch ends; and hera's listing with the session as one whose
    record the gateway reads, as a later process lists it. A Digest's row names a chat that the store holds only
    once the steward has answered, and no item; a More's names the steward's question, whose host is hera."""
    ctx, d = steward_calls.no_copy(tmp_path)
    record = steward_calls.recorded(ctx, tmp_path, prompt("nix-9 A"), AT_WORK)
    steward_calls.typing_into(ctx, record, NOT_SAID)                 # agent-deck cannot say that it was taken
    assert steward_calls.asked(ctx, d, op)[0] == 202
    (row,) = rows(ctx)
    watch = conductor.watched(row["baseline"])
    assert (row["state"], watch["seen"], json.loads(row["baseline"])["own_way"]) == ("sent", None, True)
    assert watch["until"] == NOW + conductor.WATCH_S and logged_sends(ctx) == [LINES[op]]
    told = [get_item(ctx.db, row[key]) for key in ("chat_id", "item_id") if row[key] is not None]
    assert [one["asker"]["host"] for one in told if one is not None] == {"digest": [], "more": ["hera"]}[op]
    with_record = [{**one, "claude_session_id": CLAUDE_ID, "transcript_path": str(record())} if one["id"] == SID
                   else one for one in LISTED]
    return ctx, record, int(conductor.WATCH_S), with_record


def logged_sends(ctx):
    """What was typed into the session: each send's text."""
    return [stdin for argv, stdin in ctx.calls if argv[1:3] == ["session", "send"]]


def watch_of(ctx):
    """The one send's state, and when its watch saw its text in the record, None while it has not."""
    (row,) = rows(ctx)
    return row["state"], conductor.watched(row["baseline"])["seen"]


SEEN, UNSEEN = "conductor.own_confirmed", "conductor.own_unseen"   # the watch's two lines of the log


@pytest.mark.parametrize("shows", [True, False], ids=["shown", "not-shown"])
@pytest.mark.parametrize("starts", [300, -10], ids=["after-the-watch-ended", "ten-seconds-before-it-ends"])
def test_a_watched_send_is_not_judged_before_its_hosts_first_listing_and_is_read_and_judged_after_it(
        tmp_path, caplog, starts, shows):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, with_record = watched_send(tmp_path)
    (row,) = rows(ctx)
    if shows:
        record(queued("digest"))                                     # the turn read the line while the gateway was down
    unread(ctx, with_record)                                         # a later process: no listing of hera's yet
    at = ends + starts
    for later in (0, 5, 15):                                         # each tick here finds no row to read by; the
        assert ticked_at(ctx, at + later) == 0                       # last is past the watch's end in either case
        assert watch_of(ctx) == ("sent", None), "judged before its host's first listing"
        assert rows(ctx) == [row] and logged(caplog, UNSEEN) == [] and logged(caplog, SEEN) == []
    assert at + 15 >= ends and ctx.catalog.session(SID) is None
    listed(ctx)                                                      # the listing: the record can be read
    assert ticked_at(ctx, at + 20) == 0
    if shows:                                                        # read, and seen: delivered, no doubt of it
        assert watch_of(ctx) == ("sent", NOW + at + 20)
        assert logged(caplog, SEEN) == [{"send": row["send_id"], "watched": True}] and logged(caplog, UNSEEN) == []
    else:                                                            # read, and not there past its time: the doubt
        assert watch_of(ctx) == ("uncertain", None)
        assert logged(caplog, UNSEEN) == [{"send": row["send_id"]}] and logged(caplog, SEEN) == []
    assert logged_sends(ctx) == ["digest"]                           # and nothing is ever typed by the watch


@pytest.mark.parametrize("tried", [False, True], ids=["no-listing-tried", "a-listing-that-failed"])
def test_the_watchs_wait_ends_after_its_bound_and_the_send_is_then_judged_as_before(tmp_path, caplog, tried):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, with_record = watched_send(tmp_path)
    (row,) = rows(ctx)
    listing = unread(ctx, with_record)
    if tried:
        listing["code"] = 1
        listed(ctx)                                                  # tried, and not got: no listing of its host
        assert ctx.catalog.hosts()["hera"].listed_at is None
    at = ends + 300
    assert ticked_at(ctx, at) == 0                                   # the process's first reading of the replies
    assert ticked_at(ctx, at + LISTING_WAIT_S - 1) == 0
    assert watch_of(ctx) == ("sent", None), "judged inside the wait"   # 44 s on: it waits still
    assert rows(ctx) == [row] and logged(caplog, UNSEEN) == []
    assert ticked_at(ctx, at + LISTING_WAIT_S) == 0                  # 45 s on: judged, with no row to read by
    assert watch_of(ctx) == ("uncertain", None) and logged(caplog, UNSEEN) == [{"send": row["send_id"]}]


def test_a_watched_send_whose_session_its_hosts_listing_lacks_is_judged_at_the_first_tick(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, _ = watched_send(tmp_path, "more")
    (row,) = rows(ctx)
    unread(ctx, [one for one in LISTED if one["id"] != SID])
    listed(ctx)                                                      # hera was listed, and has no such session
    assert ticked_at(ctx, ends + 300) == 0                           # no listing to wait for: the doubt, at once
    assert watch_of(ctx) == ("uncertain", None) and logged(caplog, UNSEEN) == [{"send": row["send_id"]}]


def test_a_watched_send_whose_host_the_store_cannot_tell_waits_out_the_bound_as_a_poll_does(tmp_path, caplog):
    # CC-194's own rule, which the watch shares: a send whose chat and item the store holds none of has no host
    # whose listing could be told. A Digest's is such until the steward's chat is begun.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, _ = watched_send(tmp_path, "digest")
    (row,) = rows(ctx)
    unread(ctx, [one for one in LISTED if one["id"] != SID])
    listed(ctx)
    at = ends + 300
    assert ticked_at(ctx, at) == 0 and ticked_at(ctx, at + LISTING_WAIT_S - 1) == 0
    assert watch_of(ctx) == ("sent", None), "judged inside the wait"
    assert rows(ctx) == [row]
    assert ticked_at(ctx, at + LISTING_WAIT_S) == 0 and watch_of(ctx) == ("uncertain", None)
    assert logged(caplog, UNSEEN) == [{"send": row["send_id"]}]


@pytest.mark.parametrize("shows", [True, False], ids=["shown", "not-shown"])
def test_a_watched_send_to_a_session_of_heras_listed_before_the_loops_is_judged_at_the_first_tick(
        tmp_path, caplog, shows):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, with_record = watched_send(tmp_path)
    (row,) = rows(ctx)
    if shows:
        record(queued("digest"))
    unread(ctx, with_record)
    listed(ctx)                                                      # as `server.first_listing` has it at a start
    assert ctx.catalog.session(SID) is not None and ctx.polls.started is None
    assert ticked_at(ctx, ends + 300) == 0                           # the first tick: read, and judged
    assert watch_of(ctx) == (("sent", NOW + ends + 300) if shows else ("uncertain", None))
    assert logged(caplog, SEEN if shows else UNSEEN) != [] and logged(caplog, UNSEEN if shows else SEEN) == []


def test_with_no_catalog_at_all_no_watch_waits(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, record, ends, with_record = watched_send(tmp_path)
    unread(ctx, with_record)
    ctx.catalog = None
    assert ticked_at(ctx, ends + 300) == 0 and watch_of(ctx) == ("uncertain", None)


def test_the_start_still_says_what_it_found_and_let_go_once_five_minutes_after_its_first_reading(tmp_path, caplog):
    # The first reading is noted before the watch now, and the sends that it found still read after it, as before.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, before = own_sent(tmp_path)
    unread(ctx)
    assert ctx.polls.started is None and ctx.polls.at_start is None
    assert ticked_at(ctx, 5) == 0
    assert ctx.polls.started == ctx.clock.monotonic() and ctx.polls.at_start == {rows(ctx)[0]["send_id"]}
    started = ctx.polls.started
    listed(ctx)
    assert ticked_at(ctx, 10) == 0 and ctx.polls.started == started   # the same from then on
    assert ticked_at(ctx, 5 + conductor.START_JUDGED_S) == 0
    assert logged(caplog, "conductor.start_judged") == [{"polled": 1, "let_go": 0, "code": "session_gone"}]
