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
from agent_inbox.sanitize import sanitize
from agent_inbox.store import get_item, get_messages, newest_message, put_item, put_message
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
    session_item(ctx, "page:" + "1" * 32, "notice", "page", GONE, SINCE, stream="rest", native_kind="error")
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


def chat_of(ctx, session=GONE, *, source="discussion", ask="Where does the index belong?", turn="john", state="open"):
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
    chat_of(ctx, source="conductor")   # the direct route's own: a discussion's chat leaves under the card (C1.8)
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


# Rule 10 (John's rule 2): the session has moved on. By the chat's turn, and by the read that rule 5 makes.

from agent_inbox.readers.discussions import Discussion, Turn  # noqa: E402
from agent_inbox.store import events_after  # noqa: E402
from tests.test_engine_withdraw import slot_after  # noqa: E402

BOUND = "c3d4e5f6-1794010000"  # the session that DISCUSSION binds, which no listing here names: rule 9 needs two
CHAT = f"chat:{BOUND}"
DISCUSSION = Discussion(id="9a8b7c6d5e4f3a2b1c0d9e8f", location="local/ingest-worker-3", identity={"session": BOUND},
                        context="Which constraints matter to you?", state="active", thread=None, created=T0 - 3600,
                        request="native:r1")


def turn(event, at, request, *, state="done", result="Append speed. Where does the index belong?"):
    return Turn(event=event, discussion=DISCUSSION.id, body="Append speed.", state=state, created=at - 10,
                result=result if state in ("ready", "done", "notice") else None, wait=None, wait_at=None,
                sent_at=None if state == "received" else at, hold=None, request=request)


def bound(now, turns=(), read=None, discussion=DISCUSSION):
    """A tick's sources with DISCUSSION and `turns`, hera's listing not got, so that rule 9 says nothing of the
    session; `read` is what a `question` read of it gives."""
    return FakeSources(now=now, router_rows=[], stewards={}, discussions=([discussion], list(turns)), question=read,
                       hosts={"hera": HostState(False, 0.0, None)})


def stream_events(ctx, after=0):
    """The item events after `after` that show an item in the stream, as (id, state)."""
    return [(event["data"]["id"], event["data"]["state"]) for event in events_after(ctx.db, after, 500)
            if event["type"] == "item" and event["data"]["stream"] is not None]


@pytest.mark.parametrize("source", ["discussion", "conductor"])
def test_a_chat_whose_turn_is_the_agents_leaves_as_moved_on(tmp_path, source):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, source=source, turn="agent")
    chat_of(ctx, GONE, source=source, turn="john")
    ticks(engine, listing(T0))
    assert state_of(ctx, f"chat:{ARES}") == ("resolved_elsewhere", None, "moved_on")
    assert get_item(ctx.db, f"chat:{ARES}")["reason"]["text"] == "Session moved on"
    assert state_of(ctx, f"chat:{GONE}") == ("open", "rest", None)


@pytest.mark.parametrize("flight", [lambda ctx: hold_on(ctx, f"chat:{ARES}", "message"),
                                    *(lambda ctx, state=state: johns(ctx, ARES, state)
                                      for state in ("in_hold", "sending", "saved", "waiting", "not_picked_up"))])
def test_a_chat_does_not_leave_as_moved_on_while_a_write_of_johns_is_in_flight(tmp_path, flight):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, turn="agent")
    flight(ctx)
    ticks(engine, listing(T0), listing(T0 + 10))
    assert state_of(ctx, f"chat:{ARES}") == ("open", "rest", None)


def test_johns_own_message_once_sent_takes_the_chat_out_while_its_session_works_on_it(tmp_path):
    # The coordinator's ruling 7: while the agent works on John's reply from the app the chat is out of the stream.
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, turn="agent")
    johns(ctx, ARES, "saved")
    ticks(engine, listing(T0))
    assert state_of(ctx, f"chat:{ARES}") == ("open", "rest", None)
    johns(ctx, ARES, "sent")
    ticks(engine, listing(T0 + 5))
    assert state_of(ctx, f"chat:{ARES}") == ("resolved_elsewhere", None, "moved_on")


def test_a_new_chat_whose_turn_is_the_agents_never_enters_the_stream_and_comes_when_its_agent_asks(tmp_path):
    ctx = make_ctx(tmp_path)
    working = turn("1435990000000000000", T0 - 20, "native:r2", state="waiting")
    engine = Engine(ctx, bound(T0, [working]))
    ticks(engine, bound(T0, [working]), bound(T0 + 5, [working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on") and stream_events(ctx) == []
    ticks(engine, bound(T0 + 10, [dataclasses.replace(working, state="done", result="Done. Who owns it now?")]))
    assert state_of(ctx, CHAT) == ("open", "rest", None) and stream_events(ctx) == [(CHAT, "open")]


def test_a_closed_chat_that_takes_a_message_while_johns_turn_is_unfinished_comes_back_once_the_turn_is(tmp_path):
    ctx = make_ctx(tmp_path)
    asked = turn("1435990000000000000", T0 - 3000, "native:r2")
    working = turn("1435990000000000001", T0 + 4, "native:r3", state="waiting")
    engine = Engine(ctx, bound(T0, [asked]))
    ticks(engine, bound(T0, [asked]), bound(T0 + 5, [asked, working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")
    head = len(events_after(ctx.db, 0, 500))
    later = dataclasses.replace(turn("1435990000000000002", T0 + 8, "native:r4", result="And which lane?"))
    ticks(engine, bound(T0 + 10, [asked, working, later]))   # another turn's reply joins while r3 is unfinished
    assert state_of(ctx, CHAT)[2] == "moved_on" and stream_events(ctx, head) == []
    ticks(engine, bound(T0 + 15, [asked, dataclasses.replace(working, state="held", sent_at=None), later]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)


READ_AT = slot_after(CHAT, T0)  # the chat's own second of its minute, at which rule 5 reads its session


def read_of(outcome, observed, *, human=None, calls=(), message=None):
    state = {"observed_request_id": observed, **({} if human is None else {"human_request_id": human})}
    return {"outcome": outcome, "state": state, "pending_questions": list(calls),
            **({} if message is None else {"request_id": observed, "message_id": message, "body": "x"})}


def after_reads(tmp_path, *reads, turns=None):
    """The chat's state after each of `reads`, one at each minute of its own; `turns` are the discussion's."""
    ctx = make_ctx(tmp_path)
    turns = [turn("1435990000000000000", T0 - 3000, "native:r2")] if turns is None else turns
    engine = Engine(ctx, bound(T0, turns))
    ticks(engine, bound(T0, turns))
    seen = []
    for n, read in enumerate(reads):
        ticks(engine, bound(READ_AT + 60 * n, turns, read))
        seen.append(state_of(ctx, CHAT)[::2])
    return ctx, seen


@pytest.mark.parametrize("read,code", [
    (read_of("completed", "native:r9", human="native:r2"), "moved_on"),          # a newer request that John did not type
    (read_of("pending", "native:r9", human="native:r1"), "moved_on"),
    (read_of("completed", "native:r9", human="native:r9"), "answered_in_pane"),  # one he typed in the pane
    (read_of("completed", "native:r9", human="native:r8"), "answered_in_pane"),  # he typed, and then it went on
    (read_of("completed", "native:r9"), "answered_in_pane"),                     # a copy that names no human request
])
def test_a_newer_request_that_john_did_not_type_is_the_session_moving_on(tmp_path, read, code):
    _, seen = after_reads(tmp_path, read)
    assert seen == [("resolved_elsewhere", code)]


@pytest.mark.parametrize("read,leaves", [
    (read_of("pending", "native:r2"), True),                                     # at work again under its own request
    (read_of("pending", "native:r2", calls=[{"tool_use_id": "toolu_1", "questions": []}]), False),  # a question open
    (read_of("completed", "native:r2"), False),
    ({"outcome": "held", "reason": "conversation_changed", "state": {"observed_request_id": "native:r2"}}, False),
    ({"outcome": "held", "reason": "launcher_failed"}, False),
])
def test_a_session_at_work_again_with_no_new_request_has_moved_on(tmp_path, read, leaves):
    _, seen = after_reads(tmp_path, read)
    assert seen == [("resolved_elsewhere", "moved_on") if leaves else ("open", None)]


def test_a_session_that_said_more_under_the_same_request_has_moved_on(tmp_path):
    first, more = read_of("completed", "native:r2", message="t:msg_01"), read_of("completed", "native:r2",
                                                                                 message="t:msg_02")
    _, seen = after_reads(tmp_path, first, first, more)
    assert seen == [("open", None), ("open", None), ("resolved_elsewhere", "moved_on")]


def test_the_first_read_after_a_new_agent_message_only_says_what_the_session_last_said(tmp_path):
    ctx = make_ctx(tmp_path)
    one, two = turn("1435990000000000000", T0 - 3000, "native:r2"), turn("1435990000000000001", T0 + 30, "native:r3")
    engine = Engine(ctx, bound(T0, [one]))
    ticks(engine, bound(T0, [one]), bound(READ_AT, [one], read_of("completed", "native:r2", message="t:msg_01")),
          bound(READ_AT + 60, [one, two], read_of("completed", "native:r3", message="t:msg_02")),
          bound(READ_AT + 120, [one, two], read_of("completed", "native:r3", message="t:msg_02")))
    assert state_of(ctx, CHAT) == ("open", "rest", None)


@pytest.mark.parametrize("read", [read_of("pending", "native:r2"), read_of("completed", "native:r9", human="native:r2")])
def test_no_read_closes_a_chat_as_moved_on_under_a_write_of_johns(tmp_path, read):
    ctx = make_ctx(tmp_path)
    turns = [turn("1435990000000000000", T0 - 3000, "native:r2")]
    engine = Engine(ctx, bound(T0, turns))
    ticks(engine, bound(T0, turns))
    hold_on(ctx, CHAT, "message")
    ticks(engine, bound(READ_AT, turns, read))
    assert state_of(ctx, CHAT) == ("open", "rest", None)


# Rule 11 (John's rule 3): a chat that asks nothing. The fixed rule: a chat asks when its item's `ask` is not null.

from agent_inbox.currency import asks, judged_for_asking  # noqa: E402
from agent_inbox.lifecycle import close  # noqa: E402

TZ = "America/Los_Angeles"


def test_a_discussion_chat_whose_newest_agent_turn_asks_nothing_leaves_and_one_that_asks_stays(tmp_path):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, ask=None)
    chat_of(ctx, GONE, ask="Where does the index belong?")
    ticks(engine, listing(T0))
    assert state_of(ctx, f"chat:{ARES}") == ("resolved_elsewhere", None, "nothing_asked")
    assert get_item(ctx.db, f"chat:{ARES}")["reason"]["text"] == "Nothing asked"
    assert state_of(ctx, f"chat:{GONE}") == ("open", "rest", None)


def test_a_discussions_chat_and_a_page_the_scanner_folded_are_judged_never_a_declared_chat_nor_johns_own(tmp_path):
    ctx, engine = engine_of(tmp_path)
    direct = chat_of(ctx, ARES, source="conductor", ask=None)       # the direct route's: John's own conversation
    declared = put_item(ctx.db, {**chat_of(ctx, GONE, ask=None), "shape": "declared"}, T0, ctx.tag_key)
    paged = []
    for session, source in ((BOUND, "discussion"), ("d1e2f3a4-1794020002", "conductor")):
        prose = chat_of(ctx, session, source=source, ask=None)
        prose["native"]["kind"] = "question"                        # the scanner's page, folded in (J93)
        paged.append(put_item(ctx.db, prose, T0, ctx.tag_key))
    assert [judged_for_asking(item) for item in (direct, declared, *paged)] == [False, False, True, True]
    assert [asks(ctx, item) for item in (direct, declared, *paged)] == [True, True, False, False]
    assert judged_for_asking(chat_of(ctx, "d1e2f3a4-1794020001", ask=None))
    ticks(engine, listing(T0, hosts={}))
    assert [state_of(ctx, item["id"])[0] for item in (direct, declared)] == ["open", "open"]
    assert [state_of(ctx, item["id"])[2] for item in paged] == ["nothing_asked", "nothing_asked"]
    asked = chat_of(ctx, "d1e2f3a4-1794020003", source="conductor", ask="The lanes are merged. Shall I push them now?")
    assert asks(ctx, asked) is True                                 # John's own conversation: not judged
    asked["native"]["kind"] = "question"                            # the scanner's page of a yes or no: shown
    assert asks(ctx, asked) is True and judged_for_asking(asked)
    bound_chat = chat_of(ctx, "d1e2f3a4-1794020004", ask="The lanes are merged. Shall I push them now?")
    assert asks(ctx, bound_chat) is False                           # a discussion's turn: a question's to carry
    assert state_of(ctx, "chat:d1e2f3a4-1794020001")[2] == "nothing_asked"
    card(ctx, session=ARES, )                                       # and no question, whatever it asks
    assert asks(ctx, get_item(ctx.db, "qna:00000000aaaa"))


@pytest.mark.parametrize("said", ["Shall I run the migration now?", "Do you approve the plan?",
                                  "All of it is merged. What would you like me to do next?",
                                  "Both layouts work. Which would you prefer, the wide one or the narrow one?",
                                  "The index is rebuilt. Let me know if you want the old one kept.",
                                  "Why did it fail? The lock was stale, and it is cleared now."])
def test_a_yes_or_no_an_offer_a_choice_and_a_question_the_turn_answers_are_no_chat_for_the_inbox(tmp_path, said):
    # J93: only a question that needs his own written answer is shown as a chat. A yes/no and a choice are a
    # question's to carry, where one was made of them; the chat that says them is reached from the Fleet.
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, ask=said)
    assert asks(ctx, get_item(ctx.db, f"chat:{ARES}")) is False
    ticks(engine, listing(T0))
    assert state_of(ctx, f"chat:{ARES}") == ("resolved_elsewhere", None, "nothing_asked")


def test_a_chat_that_asks_nothing_stays_while_a_write_of_johns_is_in_flight(tmp_path):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, ask=None)
    johns(ctx, ARES, "in_hold")
    ticks(engine, listing(T0), listing(T0 + 5))
    assert state_of(ctx, f"chat:{ARES}") == ("open", "rest", None)


REPORT = dataclasses.replace(DISCUSSION, context="The lanes are evaluated. Nothing was skipped.")


def test_a_new_chat_whose_opening_only_reports_is_listed_in_the_history_and_never_in_the_stream(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0, discussion=REPORT))
    ticks(engine, bound(T0, discussion=REPORT), bound(T0 + 5, discussion=REPORT))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked") and stream_events(ctx) == []
    asked = turn("1435990000000000000", T0 + 8, "native:r2", result="Done. Which lane should the reader take?")
    ticks(engine, bound(T0 + 10, [asked], discussion=REPORT))     # it comes back when its agent speaks, and asks
    assert state_of(ctx, CHAT) == ("open", "rest", None) and stream_events(ctx) == [(CHAT, "open")]


@pytest.mark.parametrize("state,code", [("done_for_now", "done_for_now"), ("resolved_elsewhere", "answered_in_pane"),
                                        ("resolved_elsewhere", "moved_on")])
def test_a_report_only_reply_never_brings_a_closed_chat_back_and_makes_no_event_in_the_stream(tmp_path, state, code):
    # The flap: a reply that only reports must not put the chat into the stream for one tick.
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    ticks(engine, bound(T0))
    chat = close(get_item(ctx.db, CHAT), state, code, T0 + 1, TZ)
    put_item(ctx.db, {**chat, "chat": {**chat["chat"], "parked": True}}, T0 + 1, ctx.tag_key)
    head = len(events_after(ctx.db, 0, 500))
    said = turn("1435990000000000000", T0 + 4, "native:r2", result="Done: the append path is settled.")
    ticks(engine, bound(T0 + 5, [said]), bound(T0 + 10, [said]), Engine(ctx, bound(T0 + 15, [said])).sources)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["stream"], chat["reason"]["code"], chat["ask"]) == (state, None, code, None)
    assert chat["chat"]["parked"] is False                        # John's turn is finished: nothing holds it parked
    assert stream_events(ctx, head) == []
    more = turn("1435990000000000001", T0 + 18, "native:r3", result="One more thing: where should the index live?")
    ticks(engine, bound(T0 + 20, [said, more]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)


def test_an_open_chat_whose_agent_replies_with_a_report_leaves_as_nothing_asked(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    ticks(engine, bound(T0))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    ticks(engine, bound(T0 + 5, [turn("1435990000000000000", T0 + 4, "native:r2", result="Done.")]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")


# Rule 11 with the model's reading (the coordinator's rulings 1 and 3): off unless gateway.toml says so, never in
# development, never for a Positron item, and never awaited in the tick.

import asyncio  # noqa: E402

from agent_inbox.asksmodel import ASKS_AT_LEAST, VERDICTS, AsksReader, Reading, digest_of  # noqa: E402
from agent_inbox.store import meta_get  # noqa: E402


class Model:
    """A stand-in for the model's reading (`asksmodel.read`): `said` maps a turn's text to the probability that it
    asks, None for no usable answer. While `held` it does not answer, as a request under way, which the end of a
    test's event loop cancels as a stop would. `started` are the turns it was given, each time, and `turns` those
    it answered."""

    def __init__(self, said, *, held=False):
        self.said, self.held, self.started, self.turns = said, held, [], []

    async def __call__(self, turn, *, auth_file):
        self.started.append(turn)
        while self.held:
            await asyncio.sleep(0.005)
        self.turns.append(turn)
        asks_p = self.said(turn)
        return Reading(None, "http-500") if asks_p is None else Reading(asks_p >= ASKS_AT_LEAST, None, asks_p)


def modelled(tmp_path, said, *, env="prod", held=False):
    ctx = make_ctx(tmp_path, env)
    loaded = ctx.cfg.asks_model
    ctx.cfg = dataclasses.replace(ctx.cfg, asks_model="jev")    # as gateway.toml's `asks_model = "jev"` makes it
    ctx.loaded_asks_model = loaded
    model = Model(said, held=held)
    ctx.asks = AsksReader(ctx, auth_file=tmp_path / "no-such-auth.json", reading=model)
    return ctx, model


def personal(now, turns=(), read=None, discussion=DISCUSSION):
    """`bound`'s sources with the session listed as personal work, so that its chat is no Positron item (C1.6)."""
    sources = bound(now, turns, read, discussion)
    sources.sessions = {BOUND: dataclasses.replace(SESSIONS[ARES], id=BOUND, substate="idle-at-empty-prompt")}
    return sources


def answered(ctx, model):
    """The readings asked for so far come back."""
    model.held = False
    run(ctx.asks.drain())


RHETORICAL = dataclasses.replace(DISCUSSION, context="All lanes pass. Who would have thought?")
WAITS = dataclasses.replace(DISCUSSION, context="The migration is written. I will wait for your word before I run it.")


def test_the_model_takes_out_a_chat_that_the_fixed_rule_would_keep_only_once_its_reading_is_back(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.03, held=True)
    put_item(ctx.db, {**chat_of(ctx, BOUND, ask="Who would have thought?"), "since": ts(T0 - 3600)}, T0, ctx.tag_key)
    engine = Engine(ctx, personal(T0, discussion=RHETORICAL))
    ticks(engine, personal(T0, discussion=RHETORICAL), personal(T0 + 5, discussion=RHETORICAL))
    assert state_of(ctx, CHAT) == ("open", "rest", None)        # no reading yet: nothing leaves on doubt
    answered(ctx, model)
    ticks(engine, personal(T0 + 10, discussion=RHETORICAL), personal(T0 + 15, discussion=RHETORICAL))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")
    assert model.turns == [RHETORICAL.context]                  # one reading for the turn, however many ticks


def test_a_new_chat_waits_out_of_the_stream_for_its_reading_and_enters_once_when_the_model_reads_an_ask(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92, held=True)
    engine = Engine(ctx, personal(T0, discussion=WAITS))
    ticks(engine, personal(T0, discussion=WAITS), personal(T0 + 5, discussion=WAITS))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked") and stream_events(ctx) == []
    answered(ctx, model)
    ticks(engine, personal(T0 + 10, discussion=WAITS), personal(T0 + 15, discussion=WAITS))
    assert state_of(ctx, CHAT) == ("open", "rest", None) and stream_events(ctx) == [(CHAT, "open")]
    assert model.turns == [WAITS.context]


def test_a_new_chat_that_the_model_reads_as_asking_nothing_never_enters_whatever_its_question_mark(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.02, held=True)
    engine = Engine(ctx, personal(T0, discussion=RHETORICAL))
    ticks(engine, personal(T0, discussion=RHETORICAL))
    answered(ctx, model)
    ticks(engine, personal(T0 + 5, discussion=RHETORICAL), personal(T0 + 10, discussion=RHETORICAL))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked") and stream_events(ctx) == []


def test_a_reading_lost_to_a_restart_is_made_again_and_one_that_was_kept_never_flips_an_item(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92, held=True)
    engine = Engine(ctx, personal(T0, discussion=WAITS))
    ticks(engine, personal(T0, discussion=WAITS))
    assert state_of(ctx, CHAT)[2] == "nothing_asked"            # waiting for its reading when the gateway stops
    again = Model(lambda turn: 0.92)
    ctx.asks = AsksReader(ctx, reading=again)                    # a new process: its notes of what waits are gone
    engine = Engine(ctx, personal(T0 + 20, discussion=WAITS))
    ticks(engine, personal(T0 + 20, discussion=WAITS))
    answered(ctx, again)
    ticks(engine, personal(T0 + 25, discussion=WAITS))
    assert state_of(ctx, CHAT) == ("open", "rest", None) and stream_events(ctx) == [(CHAT, "open")]
    flipped = Model(lambda turn: 0.01)                           # a later process, whose model would say otherwise
    ctx.asks = AsksReader(ctx, reading=flipped)
    engine = Engine(ctx, personal(T0 + 40, discussion=WAITS))
    ticks(engine, personal(T0 + 40, discussion=WAITS), personal(T0 + 45, discussion=WAITS))
    assert state_of(ctx, CHAT) == ("open", "rest", None) and flipped.started == []
    assert json.loads(meta_get(ctx.db, VERDICTS))[digest_of(WAITS.context)][0] == 0.92  # the number, not a verdict


@pytest.mark.parametrize("number,enters", [(ASKS_AT_LEAST, True), (ASKS_AT_LEAST - 0.01, False), (0.5, False)])
def test_only_a_confident_reading_brings_a_chat_in(tmp_path, number, enters):
    # J93: strict, shown only on a confident yes. The fixed rule would let this turn through; the model decides.
    asked = dataclasses.replace(DISCUSSION, context="The index is rebuilt. Where does it belong?")
    ctx, model = modelled(tmp_path, lambda turn: number)
    engine = Engine(ctx, personal(T0, discussion=asked))
    ticks(engine, personal(T0, discussion=asked))
    answered(ctx, model)
    ticks(engine, personal(T0 + 5, discussion=asked), personal(T0 + 10, discussion=asked))
    assert (state_of(ctx, CHAT) == ("open", "rest", None)) is enters
    assert stream_events(ctx) == ([(CHAT, "open")] if enters else [])


def test_no_usable_answer_leaves_the_fixed_rule_to_decide_for_now_and_keeps_no_verdict(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: None)
    engine = Engine(ctx, personal(T0, discussion=WAITS))
    ticks(engine, personal(T0, discussion=WAITS))
    answered(ctx, model)
    ticks(engine, personal(T0 + 5, discussion=WAITS), personal(T0 + 10, discussion=WAITS))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked") and stream_events(ctx) == []
    assert meta_get(ctx.db, VERDICTS) is None and model.turns == [WAITS.context]
    # Ten minutes on the model is asked again, and its reading of an ask brings the chat in.
    model.said = lambda turn: 0.92
    ctx.clock.t += 601
    ticks(engine, personal(T0 + 605, discussion=WAITS))
    answered(ctx, model)
    ticks(engine, personal(T0 + 610, discussion=WAITS))
    assert model.turns == [WAITS.context] * 2
    assert state_of(ctx, CHAT) == ("open", "rest", None) and stream_events(ctx) == [(CHAT, "open")]


def test_a_turn_that_carries_a_secret_looking_sign_is_judged_by_the_fixed_rule_and_never_given_to_the_model(tmp_path):
    signed = dataclasses.replace(
        DISCUSSION, context="I connected as deploy:hunter2@db1.internal. Where should its password be kept?")
    ctx, model = modelled(tmp_path, lambda turn: 0.02)
    engine = Engine(ctx, personal(T0, discussion=signed))
    ticks(engine, personal(T0, discussion=signed), personal(T0 + 5, discussion=signed))
    answered(ctx, model)
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None
    assert state_of(ctx, CHAT) == ("open", "rest", None)       # it ends in an open question: the fixed rule keeps it


def test_a_positron_items_turn_is_never_given_to_the_model(tmp_path):
    # The session is one that the catalog lists in a Positron group (C1.6): the fixed rule decides at once.
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    engine = Engine(ctx, bound(T0, discussion=WAITS))
    assert get_item(ctx.db, CHAT) is None
    listed = {BOUND: dataclasses.replace(SESSIONS[ARES], id=BOUND, group="Positron/kernels")}
    sources = bound(T0, discussion=WAITS)
    sources.sessions = listed
    ticks(engine, sources)
    assert get_item(ctx.db, CHAT)["positron"] is True
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")
    answered(ctx, model)
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None


def test_the_turn_of_a_session_that_the_catalog_lacks_is_never_given_to_the_model(tmp_path):
    # A session that the catalog lacks counts as Positron's (C1.6), since the gateway cannot tell whose work it is.
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    sources = bound(T0, discussion=WAITS)
    assert sources.sessions == {}
    engine = Engine(ctx, sources)
    ticks(engine, sources)
    assert get_item(ctx.db, CHAT)["positron"] is True
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")
    answered(ctx, model)
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None


def test_a_chat_stored_personal_whose_session_has_left_the_catalog_is_never_given_to_the_model(tmp_path):
    # The stored flag says what the session was when the chat was last shaped; the catalog says what it is now.
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    chat = chat_of(ctx, BOUND, ask=None)
    assert chat["positron"] is False and chat["asker"]["session_id"] == BOUND
    listed = {BOUND: dataclasses.replace(SESSIONS[ARES], id=BOUND)}
    assert asks(ctx, chat, WAITS.context, sessions={}) is False            # the fixed rule, at once
    assert asks(ctx, chat, WAITS.context) is False                         # nor with no catalog to ask
    assert model.started == [] and ctx.asks._wanted == {}
    assert asks(ctx, chat, WAITS.context, sessions=listed) is None        # listed now: its reading is asked for
    assert list(ctx.asks._wanted) == [digest_of(WAITS.context)]
    # In the tick: the chat is open and personal, its session in no listing, and its newest turn only reports.
    ctx, model = modelled(tmp_path / "tick", lambda turn: 0.92)
    put_item(ctx.db, {**chat_of(ctx, BOUND, ask=None), "since": ts(T0 - 3600)}, T0, ctx.tag_key)
    message = blank_message(CHAT, None, "agent", ts(T0 - 3600))
    message.update(text=WAITS.context)
    put_message(ctx.db, message, T0, "disc:said", False)
    engine = Engine(ctx, listing(T0, sessions={}, reachable=False))
    ticks(engine, listing(T0, sessions={}, reachable=False), listing(T0 + 5, sessions={}, reachable=False))
    answered(ctx, model)
    assert model.started == []
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")


def test_the_development_gateway_never_calls_the_model_whatever_it_is_given(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92, env="dev")   # a reader, and a configuration forced to `jev`
    assert ctx.loaded_asks_model == "off" and ctx.cfg.env == "dev"
    sources = personal(T0, discussion=WAITS)
    engine = Engine(ctx, sources)
    ticks(engine, sources)
    assert get_item(ctx.db, CHAT)["positron"] is False
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")
    answered(ctx, model)
    assert model.started == []


def test_a_personal_sessions_turn_is_read_and_only_its_text_is_given(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    sources = personal(T0, discussion=WAITS)
    engine = Engine(ctx, sources)
    ticks(engine, sources)
    answered(ctx, model)
    assert model.turns == [WAITS.context]


def test_with_no_reader_or_with_the_key_off_the_fixed_rule_decides_at_once(tmp_path):
    ctx = make_ctx(tmp_path)
    assert ctx.asks is None and asks(ctx, chat_of(ctx, ARES, ask=None)) is False
    assert asks(ctx, chat_of(ctx, GONE, ask="Where does it belong?")) is True
    assert asks(ctx, chat_of(ctx, GONE, ask="Shall I?")) is False
    model = Model(lambda turn: 0.92)
    ctx.asks = AsksReader(ctx, reading=model)                    # a reader, but gateway.toml says `off`
    assert ctx.cfg.asks_model == "off" and asks(ctx, chat_of(ctx, ARES, ask=None), "The index is rebuilt.") is False
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None


# Rule 12 (John's rule 4): a notice stays only while what it reports is still true, and an event's notice no longer
# than a day. The security notices and any condition that is still open are exempt (the coordinator's ruling 5).

from agent_inbox.currency import NEVER_EXPIRE, NOTICE_DAY_S, SECURITY_CHECKS  # noqa: E402
from agent_inbox.health import Notices  # noqa: E402
from agent_inbox.readers.scanstate import StateView, parse_pass  # noqa: E402
from tests import test_engine_withdraw as W  # noqa: E402

DAY = NOTICE_DAY_S


def noticed(tmp_path):
    ctx = make_ctx(tmp_path)
    return ctx, Engine(ctx, listing(T0)), Notices(ctx)


def test_an_events_notice_leaves_as_expired_once_it_is_a_day_old(tmp_path):
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.once("ha-unsent", T0, n=2)
    ticks(engine, listing(T0 + 5), listing(T0 + DAY - 5))
    assert state_of(ctx, notice["id"]) == ("open", "rest", None)
    ticks(engine, listing(T0 + DAY + 5))
    assert state_of(ctx, notice["id"]) == ("cleared", None, "expired")
    assert get_item(ctx.db, notice["id"])["reason"]["text"] == "Expired 14:20"   # hera's zone, the day after
    again = notices.once("ha-unsent", T0 + DAY + 10, n=1)                        # the next event is its own notice
    ticks(engine, listing(T0 + DAY + 15))
    assert state_of(ctx, again["id"]) == ("open", "rest", None) and again["id"] != notice["id"]


@pytest.mark.parametrize("check,args", [("scanner-silent", {}), ("host-clio", {"host": "clio", "n": 3}),
                                        ("ha-down", {"time": "2026-11-07T22:20:05.000Z"}),
                                        ("refresh-failed", {"cause": "exit 1", "name": "phone", "date": "12 Nov"})])
def test_a_condition_that_is_still_open_never_expires_and_one_that_was_settled_has_a_day_from_then(tmp_path, check,
                                                                                               args):
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.open(check, T0, **args)
    ticks(engine, listing(T0 + 5), listing(T0 + 3 * DAY))
    assert state_of(ctx, notice["id"])[0] == "open"                 # three days on, and still true
    notices.settle(check, T0 + 3 * DAY, **args)                     # it can clear no more: an event's notice now
    ticks(engine, listing(T0 + 3 * DAY + 5), listing(T0 + 4 * DAY - 5))
    assert state_of(ctx, notice["id"])[0] == "open"                 # a day from its settling, not from its raising
    ticks(engine, listing(T0 + 4 * DAY + 5))
    assert state_of(ctx, notice["id"]) == ("cleared", None, "expired")


def test_a_condition_that_cleared_keeps_its_own_reason(tmp_path):
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.open("scanner-silent", T0)
    notices.clear("scanner-silent", T0 + 60)
    ticks(engine, listing(T0 + 2 * DAY))
    assert state_of(ctx, notice["id"]) == ("cleared", None, "cleared")


@pytest.mark.parametrize("check,args,event", [
    ("answer-unsigned", {"name": "iPhone"}, True), ("build-unapproved", {}, True),
    ("roster-unseen", {"name": "Tablet"}, False), ("breaker", {"cause": "rate-minute"}, False),
    ("router-drift", {"what": "cards"}, False),  # its line names what is answered at the terminal (CC-113)
    ("ha-refused", {"what": "secret"}, False)])   # the one sign of a forged call: the coordinator's later ruling
def test_a_security_notice_never_expires_open_settled_or_an_events(tmp_path, check, args, event):
    assert check in SECURITY_CHECKS and len(SECURITY_CHECKS) == 6
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.once(check, T0, **args) if event else notices.open(check, T0, **args)
    ticks(engine, listing(T0 + 5), listing(T0 + 2 * DAY))
    if not event:
        notices.settle(check, T0 + 2 * DAY, **args)
    ticks(engine, listing(T0 + 9 * DAY))
    assert state_of(ctx, notice["id"]) == ("open", "rest", None)


def test_the_notice_of_an_answer_that_was_not_applied_never_expires(tmp_path):
    # The coordinator's ruling on the review of 8c4abc88: John's answer did not take, and he must come to know it.
    # and so must he of an answer that was not delivered (C8.21; J90)
    assert "not-applied" in NEVER_EXPIRE and NEVER_EXPIRE == (*SECURITY_CHECKS, "not-applied", "not-delivered")
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.once("not-applied", T0, q_id="nix-4", key="B")
    ticks(engine, listing(T0 + 5), listing(T0 + DAY + 5), listing(T0 + 9 * DAY))
    assert state_of(ctx, notice["id"]) == ("open", "rest", None)


def test_a_notice_that_a_mark_read_holds_is_not_judged(tmp_path):
    ctx, engine, notices = noticed(tmp_path)
    notice = notices.once("ha-unsent", T0, n=2)
    held = put_item(ctx.db, {**notice, "state": "held", "stream": None}, T0 + 5, ctx.tag_key)
    ticks(engine, listing(T0 + 2 * DAY))
    assert state_of(ctx, held["id"]) == ("held", None, None)


def passed(now, raw, progress=None):
    """A tick's sources whose pass is `raw`, read anew, as tests/test_engine_withdraw.py makes them."""
    sources = W.snap([], raw=raw, now=now)
    sources.state = StateView(2, parse_pass(raw, "America/Los_Angeles"), {}, progress or {})
    return sources


def pages(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, W.snap([], changed=True))
    ticks(engine, W.snap([], changed=True))
    assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]
    assert get_item(ctx.db, W.STALL) is None                           # the pass's stall is no item (J92)
    return ctx, engine


def test_a_page_whose_condition_the_passes_still_report_stays_however_old_it_is(tmp_path):
    ctx, engine = pages(tmp_path)
    ticks(engine, passed(W.T0 + 3 * DAY, {**W.RAW, **W.LATER}))        # the pass lists each of them still
    assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]


def unseen(now, raw):
    """A tick's sources whose pass is `raw`, read at an earlier tick: rule 6, which reads a new pass only, says
    nothing of it, as after a restart."""
    sources = passed(now, raw)
    sources.state_changed = False
    return sources


def test_a_page_that_a_clean_pass_no_longer_lists_expires_after_a_day_where_rule_6_did_not_clear_it(tmp_path):
    # The pass read both places cleanly and lists neither the error nor the stale STATUS, and rule 6 never saw it
    # as a new pass: the scanner no longer reports them, and a day on they leave.
    ctx, engine = pages(tmp_path)
    gone = {**W.RAW, **W.LATER, "steward_alerts": [], "stalled_sessions": [], "errors": []}
    ticks(engine, unseen(W.T0 + 90, gone))
    assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]
    ticks(engine, unseen(W.T0 + DAY + 90, gone))
    assert state_of(ctx, W.ERROR) == state_of(ctx, W.STALE) == ("cleared", None, "expired")


def test_a_page_never_expires_on_a_pass_that_could_not_read_its_place_and_stands_when_it_is_listed_again(tmp_path):
    # An error page on a host, three days old: one pass cannot list that host, and so lists no page there, and
    # cannot check the stewards. It says nothing of either page; the next pass lists them again.
    ctx, engine = pages(tmp_path)
    unclean = [{"where": "clio/list", "error": "refused"}, {"where": "steward_status", "error": "boom"}]
    gone = {**W.RAW, **W.LATER, "steward_alerts": [], "stalled_sessions": [], "errors": unclean}
    for sources in (passed(W.T0 + 3 * DAY, gone), unseen(W.T0 + 3 * DAY + 5, gone), unseen(W.T0 + 9 * DAY, gone)):
        ticks(engine, sources)
        assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]
    ticks(engine, passed(W.T0 + 9 * DAY + 60, {**W.RAW, "timestamp": "2026-11-16T14:22:00",
                                               "completed_at": "2026-11-16T14:22:30"}))
    assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]


@pytest.mark.parametrize("errors,kept,left", [
    ([{"where": "clio/list", "error": "refused"}], W.ERROR, W.STALE),          # the error's host was not listed
    ([{"where": "steward_status", "error": "boom"}], W.STALE, W.ERROR),        # the stewards were not checked
])
def test_only_the_page_whose_own_place_was_not_read_is_kept_by_that(tmp_path, errors, kept, left):
    ctx, engine = pages(tmp_path)
    gone = {**W.RAW, **W.LATER, "steward_alerts": [], "stalled_sessions": [], "errors": errors}
    ticks(engine, unseen(W.T0 + 90, gone), unseen(W.T0 + DAY + 90, gone))
    assert state_of(ctx, kept) == ("open", "rest", None)
    assert state_of(ctx, left) == ("cleared", None, "expired")


def test_with_no_pass_read_no_page_expires(tmp_path):
    ctx, engine = pages(tmp_path)
    sources = W.snap([], changed=False, now=W.T0 + 3 * DAY)
    sources.state = None
    ticks(engine, sources)
    assert [state_of(ctx, page)[0] for page in (W.ERROR, W.STALE)] == ["open", "open"]


# Across the rules: an answer in flight, and the first tick after the upgrade.

from agent_inbox.holds import Holds  # noqa: E402
from tests.helpers import ha_burst, ha_ctx, ha_due, ha_step  # noqa: E402


@pytest.mark.parametrize("protect", ["held", "sending", "awaiting_confirmation", "uncertain", "a hold", "in_hold",
                                     "sending message", "saved"])
def test_a_chat_that_fails_every_rule_at_once_survives_while_johns_write_is_on_its_way_and_no_hold_is_dropped(
        tmp_path, protect):
    # Its session is gone, its turn is the agent's and it asks nothing: each rule would close it, and a close of an
    # open item tells the listeners, who drop every hold on it as answered in the pane.
    ctx, engine = engine_of(tmp_path)
    ctx.holds = Holds(ctx)
    ctx.holds.attach(engine)
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append(item_id))
    chat = chat_of(ctx, GONE, ask=None, turn="agent")
    hold_on(ctx, chat["id"], "message")
    if protect in ("held", "sending", "awaiting_confirmation", "uncertain"):
        chat = put_item(ctx.db, {**chat, "state": protect, "stream": "rest" if protect == "uncertain" else None}, T0,
                        ctx.tag_key)
        ctx.db.execute("DELETE FROM holds")
        hold_on(ctx, "chat:another", "message")
    elif protect != "a hold":
        ctx.db.execute("DELETE FROM holds")
        johns(ctx, GONE, protect.split()[0])
    before = state_of(ctx, chat["id"])
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + AFTER), listing(T0 + 2 * AFTER))
    assert state_of(ctx, chat["id"]) == before and heard == []
    assert [row["state"] for row in ctx.db.execute("SELECT state FROM holds")] in (["held"], [])
    if protect in ("a hold", "in_hold", "sending message", "saved"):   # and once the write is settled, it leaves
        ctx.db.execute("DELETE FROM holds")
        ctx.db.execute("DELETE FROM messages")
        ticks(engine, listing(T0 + 2 * AFTER + 10))
        assert state_of(ctx, chat["id"]) == ("resolved_elsewhere", None, "session_ended") and heard == [chat["id"]]


def test_the_first_tick_after_the_upgrade_closes_dozens_at_once_and_notifies_for_none_that_was_never_notified(
        tmp_path):
    # Risk 4: about 57 closes at once, against Home Assistant's 500 notifications a day. Only an item whose card may
    # stand on the phone is withdrawn there, by its line and its clear; an item never notified sends nothing.
    ctx, posts = ha_ctx(tmp_path)
    notified = ha_burst(ctx, 2, session=GONE)                       # two blocking cards of a session long gone
    for n in range(55):                                             # and 55 chats that only reported, never notified
        chat_of(ctx, f"d1e2f3a4-17940{20001 + n}", ask=None)
    ha_due(ctx)
    assert [post["op"] for post in posts] == ["notify", "notify"]
    assert {post["tag"] for post in posts} == {item["tag"] for item in notified}
    assert ctx.db.execute("SELECT count(*) FROM notifications").fetchone()[0] == 2
    def listing(at):   # with no steward's files, so that the ticks register nothing new to notify
        return FakeSources(now=at, sessions=SESSIONS, hosts={"hera": HostState(True, 0.0, at)}, stewards={})
    engine = Engine(ctx, listing(ctx.clock.now()))
    now = ctx.clock.now()
    ticks(engine, listing(now), listing(now + 10))
    closed = ctx.db.execute("SELECT count(*) FROM items WHERE stream IS NULL AND json_extract(data, '$.reason.code') "
                            "= 'nothing_asked'").fetchone()[0]
    assert closed == 55                                             # all of them, in the upgrade's first tick
    del posts[:]
    ha_step(ctx, 30)
    assert posts == []                                              # 55 closes, and not one notification
    ticks(engine, listing(now + AFTER))
    assert [state_of(ctx, item["id"])[2] for item in notified] == ["session_ended", "session_ended"]
    ha_step(ctx, AFTER)
    ha_step(ctx, 20)
    assert {post["tag"] for post in posts} == {item["tag"] for item in notified}
    lines = [post["body"] for post in posts if post["op"] == "notify"]
    assert len(lines) == 2 and all(line.startswith("Session ended \u00b7 ") for line in lines)
    assert len(posts) == 4 and sorted(post["op"] for post in posts) == ["clear", "clear", "notify", "notify"]
    assert ctx.db.execute("SELECT count(*) FROM notifications").fetchone()[0] == 2


def test_a_stall_page_that_had_a_card_on_the_phone_is_closed_with_its_clear_and_no_line(tmp_path):
    # J92 (John, 2026-12-01): nothing of a stall may ask for his attention, and the close of one that stood before
    # the rule is no news either. Its card, where one stands, is cleared; the line that says how an item closed is
    # not sent for it. An error's page beside it, closed the same way, has its line as before.
    ctx, posts = ha_ctx(tmp_path)
    pages = {}
    for kind, digit in (("stall", "1"), ("error", "2")):
        item = session_item(ctx, "page:" + digit * 32, "notice", "page", GONE, SINCE, stream="time_sensitive",
                            native_kind=kind)
        item["time_sensitive"] = {"value": True, "how": "model"}
        item["native"]["location"] = "local/gone"
        pages[kind] = put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)
    ha_due(ctx)
    assert sorted(post["tag"] for post in posts if post["op"] == "notify") == sorted(p["tag"] for p in pages.values())
    del posts[:]
    now = ctx.clock.now()
    engine = Engine(ctx, listing(now))
    ticks(engine, listing(now), listing(now + 10), listing(now + AFTER))
    assert state_of(ctx, pages["stall"]["id"]) == ("cleared", None, "expired")
    assert state_of(ctx, pages["error"]["id"]) == ("cleared", None, "session_ended")
    ha_step(ctx, AFTER)
    ha_step(ctx, 20)
    assert [(post["op"], post["tag"]) for post in posts if post["tag"] == pages["stall"]["tag"]] == [
        ("clear", pages["stall"]["tag"])]
    assert sorted(post["op"] for post in posts if post["tag"] == pages["error"]["tag"]) == ["clear", "notify"]


# The coordinator's ruling 11: the reply to a message that John himself sent from the app always brings the chat
# back, on every route, and rule 11 does not judge the chat while that reply is its newest agent turn.

from agent_inbox.currency import answers_john, waits_on_held  # noqa: E402

APP_EVENT = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c7d"   # a turn that the app's device made (C8.4)
HA_EVENT = "app:ha:iphone:5d3e0b2f-9c4e-4a7b-8d2f-3e4f5a6b7c8d"       # and one from a notification's reply


@pytest.mark.parametrize("event,back", [(APP_EVENT, True), (HA_EVENT, True), ("1435990000000000000", False)])
def test_a_report_only_reply_to_johns_own_message_from_the_app_brings_the_bound_chat_back_and_it_stays(tmp_path, event,
                                                                                                     back):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    working = turn(event, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")
    done = dataclasses.replace(working, state="done", result="Done: the append path is settled.")
    ticks(engine, bound(T0 + 10, [done]), bound(T0 + 15, [done]), bound(T0 + 20, [done]))
    # A reply to what he wrote on Discord is no reply to a message from the app: rule 11 judges it as before.
    assert state_of(ctx, CHAT) == (("open", "rest", None) if back else ("resolved_elsewhere", None, "moved_on"))
    if back:
        assert get_item(ctx.db, CHAT)["ask"] is None and answers_john(ctx.db, get_item(ctx.db, CHAT))


def arrivals_of(ctx, item_id=CHAT):
    return [(row["state"], row["seen_at"]) for row in ctx.db.execute(
        "SELECT state, seen_at FROM ha_arrivals WHERE item_id = ?", (item_id,))]


@pytest.mark.parametrize("event,said,notifies,arrives", [
    (APP_EVENT, "Done: the append path is settled.", True, True),    # the answer to his own message
    (HA_EVENT, "Done. Who owns it now?", True, True),
    ("1435990000000000000", "Done. Who owns it now?", True, False),    # a new question: back, but an item notifies once
    (APP_EVENT, "Done: the append path is settled.", False, False),  # a chat that does not notify takes no arrival
])
def test_the_chat_that_his_answer_brings_back_arrives_again_for_the_notifier_once(tmp_path, monkeypatch, event, said,
                                                                                 notifies, arrives):
    # The review of 8c4abc88, finding 7: the answer he waited for is notified as an arrival is. A discussion's chat
    # is blocking by nothing of its own (C7.8), so one that notifies, as a declaration makes one, is stood in for.
    from agent_inbox import withdrawal
    if notifies:
        monkeypatch.setattr(withdrawal, "level_of", lambda item: "blocking" if item["stream"] is not None else None)
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    working = turn(event, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on") and arrivals_of(ctx) == []
    done = dataclasses.replace(working, state="done", result=said)
    ticks(engine, bound(T0 + 10, [done]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    assert arrivals_of(ctx) == ([("waiting", T0 + 10)] if arrives else [])
    ticks(engine, bound(T0 + 15, [done]), bound(T0 + 20, [done]))
    assert arrivals_of(ctx) == ([("waiting", T0 + 10)] if arrives else [])   # once


def test_the_chat_that_holds_his_answer_still_leaves_when_the_session_goes_on_and_when_it_says_more(tmp_path):
    ctx = make_ctx(tmp_path)
    done = turn(APP_EVENT, T0 + 4, "native:r2", result="Done: the append path is settled.")
    engine = Engine(ctx, bound(T0, [done]))
    ticks(engine, bound(T0, [done]), bound(T0 + 5, [done]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)             # his answer, shown though it asks nothing
    ticks(engine, bound(READ_AT, [done], read_of("pending", "native:r2")))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")   # rule 10 still takes it

    ctx = make_ctx(tmp_path / "more")
    engine = Engine(ctx, bound(T0, [done]))
    ticks(engine, bound(T0, [done]))
    later = turn("1435990000000000001", T0 + 8, "native:r3", result="The index is rebuilt too.")
    ticks(engine, bound(T0 + 10, [done, later]))                     # a newer agent turn, which answers no message of his
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "nothing_asked")


def test_how_the_gateway_knows_that_a_chats_newest_agent_turn_answers_a_message_of_johns(tmp_path):
    ctx = make_ctx(tmp_path)
    chat = chat_of(ctx, ARES, ask=None)

    def newest(key, at):
        message = blank_message(chat["id"], None, "agent", ts(at))
        message.update(text="Done.")
        put_message(ctx.db, message, at, key, False)
        return answers_john(ctx.db, chat), asks(ctx, chat)

    def sent(send_id, op, message_id):
        ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, op, prompt, state) "
                       "VALUES (?, ?, ?, ?, ?, 'x', 'replied')", (send_id, ARES, chat["id"], message_id, op))

    assert (answers_john(ctx.db, chat), asks(ctx, chat)) == (False, False)          # no message at all
    assert newest("disc:9a8b7c6d5e4f3a2b1c0d9e8f", T0 + 1) == (False, False)         # a discussion's opening
    assert newest("reply:1435990000000000000", T0 + 2) == (False, False)             # the reply to a turn from Discord
    assert newest(f"reply:{APP_EVENT}", T0 + 3) == (True, True)                      # to a turn from the app
    assert newest("later:9a8b7c6d5e4f3a2b1c0d9e8f:0123456789abcdef", T0 + 4) == (False, False)
    assert newest(f"reply:{HA_EVENT}", T0 + 5) == (True, True)                       # to a notification's reply
    for n, (op, message_id, his) in enumerate([("message", "m-1", True), ("resend", "m-2", True), ("more", None, True),
                                               ("digest", None, True), ("answer", None, True), ("drop", None, True),
                                               ("chat", "m-3", True), ("chat", None, False)]):
        sent(f"s-{n}", op, message_id)                                                # the direct route's sends
        assert newest(f"reply:send:s-{n}", T0 + 10 + n) == (his, his), op
    assert newest("reply:send:s-unknown", T0 + 30) == (False, False)                 # a send that the store lacks
    assert answers_john(ctx.db, chat, f"reply:{APP_EVENT}") is True                  # by a key that the caller has


def test_the_scanners_page_of_the_reply_to_johns_own_message_is_that_reply_still(tmp_path):
    # J93: the scanner's pages are judged for asking now. The answer that John waits on does not lose its place
    # because the scanner paged a paragraph of it, which the fold stores as a message of its own.
    ctx = make_ctx(tmp_path)
    chat = chat_of(ctx, ARES, ask=None)
    reply = "The retention rule is in `store.py`.\n\nIt keeps thirty days of a chat, and the index is rebuilt nightly."
    page = "It keeps thirty days of a chat, and the index is\nrebuilt nightly."        # as the pane wrapped it

    def said(key, text, at):
        message = blank_message(chat["id"], None, "agent", ts(at))
        message.update(text=text)
        put_message(ctx.db, message, at, key, False)

    said(f"reply:{APP_EVENT}", reply, T0 + 1)
    assert answers_john(ctx.db, chat, "prose:local-ares-0011", said=page) is True      # before the page is stored
    assert asks(ctx, chat, page, "prose:local-ares-0011") is True
    said("prose:local-ares-0011", page, T0 + 2)
    assert (answers_john(ctx.db, chat), asks(ctx, chat)) == (True, True)               # and at every tick after
    said("prose:local-ares-0011:1", page, T0 + 3)                                      # paged again: the same reply
    assert (answers_john(ctx.db, chat), asks(ctx, chat)) == (True, True)
    short = "rebuilt nightly"                                                          # too little to be evidence
    assert answers_john(ctx.db, chat, "prose:local-ares-0012", said=short) is False
    other = "nix-config 14:00Z active, nothing blocked, the index is rebuilt"
    assert answers_john(ctx.db, chat, "prose:local-ares-0013", said=other) is False    # no part of the reply
    said("prose:local-ares-0013", other, T0 + 4)
    assert (answers_john(ctx.db, chat), asks(ctx, chat)) == (False, False)             # the session's own next turn
    plain = chat_of(ctx, GONE, ask=None)                                               # a page of no reply to him
    said_at = blank_message(plain["id"], None, "agent", ts(T0 + 1))
    said_at.update(text=reply)
    put_message(ctx.db, said_at, T0 + 1, "disc:9a8b7c6d5e4f3a2b1c0d9e8f", False)
    assert answers_john(ctx.db, plain, "prose:local-gone-0001", said=page) is False
    assert answers_john(ctx.db, chat_of(ctx, BOUND, ask=None), "prose:local-b-0001", said=page) is False  # nor of none


# A chat that left as `moved_on` after John's message comes back when that turn ends held with no reply, so that the
# hold's line is seen on the page (decision 3 of the first report).

@pytest.mark.parametrize("hold,line", [("no-reply", "Held: no reply yet; check the session"),
                                       ("uncertain", "Held: input may have landed; check the session")])
def test_a_chat_out_as_moved_on_comes_back_when_johns_turn_ends_held_with_no_reply(tmp_path, hold, line):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    working = turn(APP_EVENT, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")
    held = dataclasses.replace(working, state="held", hold=hold)
    ticks(engine, bound(T0 + 3700, [held]), bound(T0 + 3705, [held]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    (johns_message,) = [m for m in get_messages(ctx.db, CHAT, None, 10)[0] if m["from"] == "john"]
    assert (johns_message["delivery"]["state"], johns_message["delivery"]["line"]) == (f"held_{hold.replace('-', '_')}",
                                                                                      line)
    assert stream_events(ctx)[-1] == (CHAT, "open")


def returned(tmp_path, hold="no-reply"):
    """A chat that left as `moved_on` under John's message and came back when that turn ended held; its held turn."""
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    working = turn(APP_EVENT, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    held = dataclasses.replace(working, state="held", hold=hold)
    ticks(engine, bound(T0 + 3700, [held]), bound(T0 + 3705, [held]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    return ctx, engine, held


STILL = read_of("pending", "native:r2", human="native:r2")    # the session, still at work on his own message


@pytest.mark.parametrize("hold", ["no-reply", "uncertain", "not-sent"])
def test_the_return_lasts_while_the_session_is_still_at_work_on_the_request_that_was_held(tmp_path, hold):
    # "Still answering his own message" is not "went on": rule 5's next reads find the session at work under the
    # request the chat knows, and the hold's line stays on the page.
    ctx, engine, held = returned(tmp_path, hold)
    first = slot_after(CHAT, T0 + 3705)
    for n in range(4):
        ticks(engine, bound(first + 60 * n, [held], STILL))
        assert state_of(ctx, CHAT) == ("open", "rest", None), n
    assert len(engine.sources.calls) > 0                      # the read was made, and judged


def test_the_return_lasts_through_a_restart_that_loses_what_rule_5_had_read(tmp_path):
    ctx, engine, held = returned(tmp_path)
    first = slot_after(CHAT, T0 + 3705)
    ticks(engine, bound(first, [held], STILL))
    again = Engine(ctx, bound(first + 5, [held]))             # a new process: `_chat_said` and the read times are gone
    assert again._chat_said == {}
    for n in range(1, 4):
        ticks(again, bound(first + 60 * n, [held], STILL))
        assert state_of(ctx, CHAT) == ("open", "rest", None), n
    done = read_of("completed", "native:r2", human="native:r2", message="m-9")
    ticks(again, bound(first + 300, [held], done), bound(first + 360, [held], done))
    assert state_of(ctx, CHAT) == ("open", "rest", None)      # and at rest under it, as before


def test_once_the_agent_has_spoken_after_the_held_message_the_session_going_on_takes_the_chat_as_before(tmp_path):
    ctx, engine, held = returned(tmp_path)
    asked = turn("1435990000000000001", T0 + 3800, "native:r3", result="The index is rebuilt. Where does it belong?")
    ticks(engine, bound(T0 + 3810, [held, asked]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    at = slot_after(CHAT, T0 + 3810)
    ticks(engine, bound(at, [held, asked], read_of("pending", "native:r3", human="native:r3")))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")


# Under the marker `handover` the director's recovery post for that hold, a `shown:` row, is the chat's newest agent
# message: it is the late answer to his own message, and rule 11 does not judge it.

from agent_inbox.copycaps import Capabilities  # noqa: E402
from agent_inbox.readers.discussions import Row  # noqa: E402
from agent_inbox.shape.chats import shown_digest  # noqa: E402
from tests.helpers import set_capabilities  # noqa: E402

LATE = "The append path is settled, and nothing else changed."


def shown_row(event, words=LATE, at=T0 + 3900):
    return Row(kind="shown", discussion=DISCUSSION.id, digest=shown_digest(event, words), request="native:r2",
               context=words, created=at, posted=True)


@pytest.mark.parametrize("event,stays", [(APP_EVENT, True), (HA_EVENT, True), ("1435990000000000000", False)])
def test_the_recovery_post_of_a_held_turn_of_his_from_the_app_answers_him_though_it_only_reports(tmp_path, event,
                                                                                               stays):
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    engine = Engine(ctx, bound(T0))
    working = turn(event, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    assert state_of(ctx, CHAT) == ("resolved_elsewhere", None, "moved_on")
    held = dataclasses.replace(working, state="held", hold="no-reply")
    ticks(engine, bound(T0 + 3700, [held]), bound(T0 + 3705, [held]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    late = dataclasses.replace(DISCUSSION, rows=(shown_row(event),))
    ticks(engine, *(bound(T0 + 3905 + 5 * n, [held], discussion=late) for n in range(3)))
    key, newest = newest_message(ctx.db, CHAT, "agent")
    assert key == f"shown:{DISCUSSION.id}:{shown_digest(event, LATE)}" and newest["text"] == LATE
    chat = get_item(ctx.db, CHAT)
    assert chat["ask"] is None                                    # it only reports
    assert answers_john(ctx.db, chat) is stays
    # A turn that he wrote on Discord is no message from the app: its late answer is judged as any report is.
    assert state_of(ctx, CHAT) == (("open", "rest", None) if stays else ("resolved_elsewhere", None, "nothing_asked"))


def test_under_the_handover_the_return_lasts_after_the_recovery_post_has_landed(tmp_path):
    # The re-review's required case: his turn held with no reply, the chat back; the director's recovery post, a
    # `shown:` row, lands; rule 5 then reads the session still at work under his request. The recovery post is the
    # director's word about the hold and not the session's next turn: it does not end the wait.
    ctx = make_ctx(tmp_path)
    set_capabilities(ctx, Capabilities(r1=True, r2=True, handover=True))
    engine = Engine(ctx, bound(T0))
    working = turn(APP_EVENT, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0), bound(T0 + 5, [working]))
    held = dataclasses.replace(working, state="held", hold="no-reply")
    ticks(engine, bound(T0 + 3700, [held]), bound(T0 + 3705, [held]))
    assert state_of(ctx, CHAT) == ("open", "rest", None)
    late = dataclasses.replace(DISCUSSION, rows=(shown_row(APP_EVENT),))
    ticks(engine, bound(T0 + 3905, [held], discussion=late), bound(T0 + 3910, [held], discussion=late))
    assert newest_message(ctx.db, CHAT, "agent")[0].startswith("shown:")
    assert waits_on_held(ctx.db, get_item(ctx.db, CHAT))
    first = slot_after(CHAT, T0 + 3910)
    for n in range(4):                                        # the later ticks: still at work on his own message
        ticks(engine, bound(first + 60 * n, [held], STILL, discussion=late))
        assert state_of(ctx, CHAT) == ("open", "rest", None), n
    assert any(call[0] == "question" for call in engine.sources.calls)
    # The session's own next turn does end it: a reply that the worker matched, or any message that is no shown row.
    asked = turn("1435990000000000001", first + 300, "native:r3", result="The index is rebuilt. Where does it belong?")
    ticks(engine, bound(first + 310, [held, asked], discussion=late))
    assert waits_on_held(ctx.db, get_item(ctx.db, CHAT)) is False


def test_a_shown_row_answers_him_only_by_the_digest_of_a_held_turn_of_his_own(tmp_path):
    ctx = make_ctx(tmp_path)
    chat = chat_of(ctx, ARES, ask=None)
    key = f"shown:{DISCUSSION.id}:{shown_digest(APP_EVENT, LATE)}"

    def stored(source_key, sender, at, text, state=None):
        message = blank_message(chat["id"], None, sender, ts(at))
        message.update(text=text, delivery=None if state is None else delivery(state, None))
        put_message(ctx.db, message, at, source_key, False)

    stored(key, "agent", T0 + 50, LATE)
    assert answers_john(ctx.db, chat) is False                    # no turn of his at all
    stored("turn:1435990000000000000", "john", T0 + 1, "Go on.", "held_no_reply")
    assert answers_john(ctx.db, chat) is False                    # a held turn, but written on Discord
    stored(f"turn:{HA_EVENT}", "john", T0 + 2, "Go on.", "held_no_reply")
    assert answers_john(ctx.db, chat) is False                    # from the app, but the row is another turn's
    stored(f"turn:{APP_EVENT}", "john", T0 + 3, "Go on.", "replied")
    assert answers_john(ctx.db, chat) is False                    # the turn it names was not held
    stored(f"turn:{APP_EVENT}", "john", T0 + 3, "Go on.", "held_uncertain")
    assert answers_john(ctx.db, chat) is True and asks(ctx, chat) is True
    assert answers_john(ctx.db, chat, f"shown:{DISCUSSION.id}:0123456789abcdef") is False   # another row's digest
    # The digest is over the words as the director wrote them, which the caller gives where the sanitizer changed
    # what the store holds of them.
    raw = "The key was ghp_" + "a1B2" * 9 + ", and nothing else changed."
    masked = f"shown:{DISCUSSION.id}:{shown_digest(APP_EVENT, raw)}"
    stored(masked, "agent", T0 + 60, sanitize(raw))
    assert sanitize(raw) != raw and answers_john(ctx.db, chat) is False
    assert answers_john(ctx.db, chat, words=raw) is True


def test_a_chat_that_john_put_down_stays_down_when_his_turn_ends_held(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, bound(T0))
    working = turn(APP_EVENT, T0 + 4, "native:r2", state="waiting")
    ticks(engine, bound(T0))
    put_item(ctx.db, close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", T0 + 1, TZ), T0 + 1, ctx.tag_key)
    ticks(engine, bound(T0 + 5, [working]), bound(T0 + 3700, [dataclasses.replace(working, state="held",
                                                                                 hold="no-reply")]))
    assert state_of(ctx, CHAT) == ("done_for_now", None, "done_for_now")
