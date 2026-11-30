"""The Inbox page holds only what is current (John's decision of 2026-11-29, J82; the contracts' C1.8, rules 9 to
12): an item whose session is gone, whose session has moved on, that asks nothing, or a notice past its day, leaves
the stream by itself, with its reason, and nothing leaves on doubt."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox.clock import ts
from agent_inbox.currency import GONE_AFTER_S, in_flight
from agent_inbox.engine import Engine
from agent_inbox.executors.discussion import delivery
from agent_inbox.model import blank_message
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import get_item, put_item, put_message
from tests.fakes import FakeSources
from tests.helpers import make_ctx, router_row, run, session_item

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090010.0
SESSIONS = {s.id: s for s in (parse_session(row, "hera", None)
                              for row in json.loads((FIX / "catalog_list.json").read_text()))}
ARES = "0a1b2c3d-1794000000"  # a session that hera lists, waiting in its menu
GONE = "d1e2f3a4-1794020000"  # one that no listing names
SINCE = "2026-11-07T22:08:10.000Z"
AFTER = GONE_AFTER_S + 5  # past the least time a session must have been missed for


def listing(at, sessions=SESSIONS, *, reachable=True, hosts=None, **more):
    """The sources of one tick at `at`: hera's listing got then, unless `reachable` is false, when the last one got
    stands; `hosts` in place of hera's state alone."""
    state = {"hera": HostState(reachable, 0.0, at if reachable else T0)} if hosts is None else hosts
    return FakeSources(now=at, sessions=sessions, hosts=state, **more)


def ticks(engine, *sources):
    for one in sources:
        engine.sources = one
        run(engine.tick())


def engine_of(tmp_path):
    ctx = make_ctx(tmp_path)
    return ctx, Engine(ctx, listing(T0))


def state_of(ctx, item_id):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def card(ctx, item_id="qna:00000000aaaa", session=GONE, **more):
    return session_item(ctx, item_id, "poll", "menu", session, SINCE, stream="blocking", **more)


# Rule 9 (John's rule 1): the session is gone.

def test_an_item_whose_session_two_clean_listings_lack_leaves_once_it_was_missed_long_enough(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    session_item(ctx, "page:" + "1" * 32, "notice", "page", GONE, SINCE, stream="rest", native_kind="stall")
    card(ctx, "qna:00000000bbbb", session=ARES)  # a session that the listing names stays, whatever the time
    ticks(engine, listing(T0))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)   # one listing lacks it
    ticks(engine, listing(T0 + 10))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)   # two do, but not yet for long enough
    ticks(engine, listing(T0 + AFTER))
    assert state_of(ctx, "qna:00000000aaaa") == ("resolved_elsewhere", None, "session_ended")
    assert get_item(ctx.db, "qna:00000000aaaa")["reason"]["text"] == "Session ended"
    assert state_of(ctx, "page:" + "1" * 32) == ("cleared", None, "session_ended")  # a notice leaves as cleared
    assert state_of(ctx, "qna:00000000bbbb") == ("open", "blocking", None)


def test_one_listing_read_at_every_tick_is_one_listing_however_long_it_stands(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    stale = {"hera": HostState(True, 0.0, T0)}
    ticks(engine, *(listing(T0 + dt, hosts=stale) for dt in (0, 5, AFTER, 10 * AFTER)))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)


@pytest.mark.parametrize("hosts", [{"hera": HostState(False, T0, T0)},   # its last listing was not got
                                   {"clio": HostState(True, 0.0, T0)},    # the listing names no such host
                                   {}])
def test_a_host_that_cannot_be_read_closes_nothing(tmp_path, hosts):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    for dt in (0, 10, AFTER, 2 * AFTER):
        moved = {name: dataclasses.replace(state, listed_at=T0 + dt if state.reachable else state.listed_at)
                 for name, state in hosts.items()}
        ticks(engine, listing(T0 + dt, hosts=moved))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)


def test_a_listing_that_was_not_got_neither_counts_nor_breaks_the_run_and_one_that_names_the_session_starts_it_over(
        tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    ticks(engine, listing(T0), listing(T0 + AFTER, reachable=False))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)   # one clean listing, then none got
    ticks(engine, listing(T0 + AFTER + 10))
    assert state_of(ctx, "qna:00000000aaaa")[2] == "session_ended"           # the second clean one, long after the first

    ctx, engine = engine_of(tmp_path / "back")
    card(ctx)
    back = {**SESSIONS, GONE: dataclasses.replace(SESSIONS[ARES], id=GONE)}
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + 20, back), listing(T0 + AFTER), listing(T0 + AFTER + 10))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)   # missed again, but for 10 s only
    ticks(engine, listing(T0 + 2 * AFTER + 20))
    assert state_of(ctx, "qna:00000000aaaa")[2] == "session_ended"


@pytest.mark.parametrize("change,leaves", [({"status": "stopped"}, True), ({"status": "queued"}, True),
                                           ({"archived": True}, True), ({"status": "error"}, False),
                                           ({"status": "idle"}, False)])
def test_a_session_stopped_queued_or_archived_is_gone_and_one_in_error_exists(tmp_path, change, leaves):
    ctx, engine = engine_of(tmp_path)
    card(ctx, session=ARES)
    listed = {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], **change)}
    ticks(engine, listing(T0, listed), listing(T0 + 10, listed))
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)   # a restart shows a session stopped too
    ticks(engine, listing(T0 + AFTER, listed))
    assert state_of(ctx, "qna:00000000aaaa") == (
        ("resolved_elsewhere", None, "session_ended") if leaves else ("open", "blocking", None))


def chat_of(ctx, session=GONE, *, source="discussion", ask="Shall I go on?", turn="john", state="open"):
    item = session_item(ctx, f"chat:{session}", "chat", source, session, SINCE,
                        stream="rest" if state == "open" else None, state=state)
    item.update(ask=ask)
    item["chat"] = {"session_id": session, "route": "discussion" if source == "discussion" else "conductor",
                    "binding": None, "turn": turn, "parked": False, "live_line": None, "quick_replies": [],
                    "last_agent_at": SINCE}
    return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)


def test_the_chat_of_a_dead_session_whose_discussions_all_went_inactive_leaves_too(tmp_path):
    # Its discussions closed, nothing shapes the chat again and no read of its session is made: it stayed for ever.
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx)
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + AFTER))
    assert state_of(ctx, f"chat:{GONE}") == ("resolved_elsewhere", None, "session_ended")


@pytest.mark.parametrize("state", ["held", "sending", "awaiting_confirmation", "uncertain", "not_applied"])
def test_an_item_whose_answer_is_on_its_way_or_not_settled_is_never_closed(tmp_path, state):
    ctx, engine = engine_of(tmp_path)
    item = card(ctx)
    kept = put_item(ctx.db, {**item, "state": state,
                             "stream": "blocking" if state in ("uncertain", "not_applied") else None}, T0, ctx.tag_key)
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + AFTER), listing(T0 + 2 * AFTER))
    assert state_of(ctx, kept["id"]) == (state, kept["stream"], None)


def hold_on(ctx, item_id, op="done"):
    ctx.db.execute("INSERT INTO holds (hold_id, device_id, op, target, state, due_at, created_at) "
                   "VALUES ('h-1', '7c1e2b9a40d3', ?, ?, 'held', ?, ?)", (op, item_id, T0 + 3600, T0))


def send_to(ctx, session, state):
    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, op, prompt, state, created_at) "
                   "VALUES ('s-1', ?, ?, 'message', 'x', ?, ?)", (session, f"chat:{session}", state, T0))


def johns(ctx, session, state):
    message = blank_message(f"chat:{session}", "4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", "john", ts(T0))
    message.update(text="Go on.", via="app", delivery=delivery(state, None))
    put_message(ctx.db, message, T0, "turn:app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d", False)


IN_FLIGHT = [lambda ctx: hold_on(ctx, f"chat:{GONE}", "message"),
             *(lambda ctx, state=state: johns(ctx, GONE, state)
               for state in ("in_hold", "sending", "saved", "waiting", "not_picked_up"))]


@pytest.mark.parametrize("flight", IN_FLIGHT)
def test_a_chat_with_a_write_of_johns_in_flight_survives_its_sessions_end(tmp_path, flight):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx)
    flight(ctx)
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + AFTER), listing(T0 + 2 * AFTER))
    assert state_of(ctx, f"chat:{GONE}") == ("open", "rest", None)


def test_a_send_being_typed_is_in_flight_and_one_that_waits_for_its_reply_is_not(tmp_path):
    # The engine settles a send left `sending` with no executor at work within two minutes, so this is read directly.
    ctx, _ = engine_of(tmp_path)
    chat = chat_of(ctx)
    assert not in_flight(ctx.db, chat)
    send_to(ctx, GONE, "sending")
    assert in_flight(ctx.db, chat) and in_flight(ctx.db, card(ctx))       # every item of the session waits for it
    for state in ("sent", "replied", "held", "uncertain", "refused"):
        ctx.db.execute("UPDATE conductor_sends SET state = ?", (state,))
        assert not in_flight(ctx.db, chat)
    johns(ctx, GONE, "sent")                                              # sent, and so the session's to work on
    assert not in_flight(ctx.db, chat)


def test_an_item_that_left_with_its_session_returns_when_the_session_is_listed_again_and_its_source_holds_it_open(
        tmp_path):
    # Nothing is lost to a host that listed nothing for a while: a card whose router row still holds its question.
    ctx, engine = engine_of(tmp_path)
    row = router_row(id="00000000aaaa", identity={"session": GONE, "host": "hera"})
    rows = [RouterRow(**row)]
    ticks(engine, listing(T0, router_rows=rows))
    assert state_of(ctx, "qna:00000000aaaa")[0] == "open"
    chat_of(ctx)
    ticks(engine, listing(T0 + 10, router_rows=rows), listing(T0 + AFTER, router_rows=rows))
    assert state_of(ctx, "qna:00000000aaaa")[2] == state_of(ctx, f"chat:{GONE}")[2] == "session_ended"
    back = {**SESSIONS, GONE: dataclasses.replace(SESSIONS[ARES], id=GONE, substate="idle-at-empty-prompt")}
    ticks(engine, listing(T0 + AFTER + 10, back, router_rows=rows))
    assert state_of(ctx, "qna:00000000aaaa")[:1] == ("open",) and get_item(ctx.db, "qna:00000000aaaa")["reason"] is None
    assert state_of(ctx, f"chat:{GONE}")[2] == "session_ended"  # a chat comes back when its agent speaks, and asks
    done = [RouterRow(**{**row, "status": "resolved_elsewhere"})]
    ticks(engine, listing(T0 + AFTER + 20, router_rows=done), listing(T0 + AFTER + 30, router_rows=done),
          listing(T0 + 3 * AFTER, router_rows=done), listing(T0 + 3 * AFTER + 10, back, router_rows=done))
    assert state_of(ctx, "qna:00000000aaaa")[0] == "resolved_elsewhere"  # its row let it go: it does not return
