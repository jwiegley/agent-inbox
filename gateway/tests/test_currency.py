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
from agent_inbox.store import get_item, put_item, put_message
from agent_inbox.suggested import SEND_OP as SUGGESTED_OP
from tests.fakes import FakeSources
from tests.helpers import make_ctx, run, session_item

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


ONE, TWO = "page:" + "a" * 32, "page:" + "b" * 32


def card(ctx, item_id=ONE, session=GONE, **more):
    """A question of the session's in the blocking run, as the scanner paged it."""
    return session_item(ctx, item_id, "poll", "menu", session, SINCE, stream="blocking", native_kind="question", **more)


# Rule 9 (John's rule 1): the session is gone.

def test_an_item_whose_session_two_clean_listings_lack_leaves_once_it_was_missed_long_enough(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    session_item(ctx, "page:" + "1" * 32, "notice", "page", GONE, SINCE, stream="rest", native_kind="error")
    card(ctx, TWO, session=ARES)  # a session that the listing names stays, whatever the time
    ticks(engine, listing(T0))
    assert state_of(ctx, ONE) == ("open", "blocking", None)   # one listing lacks it
    ticks(engine, listing(T0 + 10))
    assert state_of(ctx, ONE) == ("open", "blocking", None)   # two do, but not yet for long enough
    ticks(engine, listing(T0 + AFTER))
    assert state_of(ctx, ONE) == ("resolved_elsewhere", None, "session_ended")
    assert get_item(ctx.db, ONE)["reason"]["text"] == "Session ended"
    assert state_of(ctx, "page:" + "1" * 32) == ("cleared", None, "session_ended")  # a notice leaves as cleared
    assert state_of(ctx, TWO) == ("open", "blocking", None)


def test_one_listing_read_at_every_tick_is_one_listing_however_long_it_stands(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    stale = {"hera": HostState(True, 0.0, T0)}
    ticks(engine, *(listing(T0 + dt, hosts=stale) for dt in (0, 5, AFTER, 10 * AFTER)))
    assert state_of(ctx, ONE) == ("open", "blocking", None)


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
    assert state_of(ctx, ONE) == ("open", "blocking", None)


def test_a_listing_that_was_not_got_neither_counts_nor_breaks_the_run_and_one_that_names_the_session_starts_it_over(
        tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)
    ticks(engine, listing(T0), listing(T0 + AFTER, reachable=False))
    assert state_of(ctx, ONE) == ("open", "blocking", None)   # one clean listing, then none got
    ticks(engine, listing(T0 + AFTER + 10))
    assert state_of(ctx, ONE)[2] == "session_ended"           # the second clean one, long after the first

    ctx, engine = engine_of(tmp_path / "back")
    card(ctx)
    back = {**SESSIONS, GONE: dataclasses.replace(SESSIONS[ARES], id=GONE)}
    ticks(engine, listing(T0), listing(T0 + 10), listing(T0 + 20, back), listing(T0 + AFTER), listing(T0 + AFTER + 10))
    assert state_of(ctx, ONE) == ("open", "blocking", None)   # missed again, but for 10 s only
    ticks(engine, listing(T0 + 2 * AFTER + 20))
    assert state_of(ctx, ONE)[2] == "session_ended"


@pytest.mark.parametrize("change,leaves", [({"status": "stopped"}, True), ({"status": "queued"}, True),
                                           ({"archived": True}, True), ({"status": "error"}, False),
                                           ({"status": "idle"}, False)])
def test_a_session_stopped_queued_or_archived_is_gone_and_one_in_error_exists(tmp_path, change, leaves):
    ctx, engine = engine_of(tmp_path)
    card(ctx, session=ARES)
    listed = {**SESSIONS, ARES: dataclasses.replace(SESSIONS[ARES], **change)}
    ticks(engine, listing(T0, listed), listing(T0 + 10, listed))
    assert state_of(ctx, ONE) == ("open", "blocking", None)   # a restart shows a session stopped too
    ticks(engine, listing(T0 + AFTER, listed))
    assert state_of(ctx, ONE) == (
        ("resolved_elsewhere", None, "session_ended") if leaves else ("open", "blocking", None))


def chat_of(ctx, session=GONE, *, paged=True, ask="Where does the index belong?", turn="john", state="open"):
    """A stored chat, its newest agent message a page that the scanner paged, or with `paged` false John's own
    conversation with its session."""
    item = session_item(ctx, f"chat:{session}", "chat", "conductor", session, SINCE,
                        stream="rest" if state == "open" else None, state=state)
    item.update(ask=ask)
    item["native"]["kind"] = "question" if paged else None
    item["chat"] = {"session_id": session, "route": "conductor", "binding": None, "turn": turn, "parked": False,
                    "live_line": None, "quick_replies": [], "last_agent_at": SINCE}
    return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)


def test_the_chat_of_a_dead_session_leaves_too(tmp_path):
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
    # Nothing is lost to a host that listed nothing for a while: a page that the latest pass still lists.
    from tests import test_engine_withdraw as W
    def passed(errors):
        raw = {**W.RAW, "questions": [], "stalled_sessions": [], "steward_alerts": [], "errors": errors,
               "session_ids": {"local/gone": GONE}}
        return {"state": StateView(1, parse_pass(raw, "America/Los_Angeles"), {})}
    ctx, engine = engine_of(tmp_path)
    held, let_go = passed([{"where": "local/gone", "error": "boom"}]), passed([])
    (page,) = held["state"].pass_result.pages
    ticks(engine, listing(T0, state_changed=True, **held))
    assert state_of(ctx, page.item_id)[0] == "open"
    chat_of(ctx, paged=False)
    ticks(engine, listing(T0 + 10, **held), listing(T0 + AFTER, **held))
    assert state_of(ctx, page.item_id)[2] == state_of(ctx, f"chat:{GONE}")[2] == "session_ended"
    back = {**SESSIONS, GONE: dataclasses.replace(SESSIONS[ARES], id=GONE, substate="idle-at-empty-prompt")}
    ticks(engine, listing(T0 + AFTER + 10, back, **held))
    assert state_of(ctx, page.item_id)[:1] == ("open",) and get_item(ctx.db, page.item_id)["reason"] is None
    assert state_of(ctx, f"chat:{GONE}")[2] == "session_ended"  # a chat comes back when its agent speaks, and asks
    ticks(engine, listing(T0 + AFTER + 20, **let_go), listing(T0 + AFTER + 30, **let_go),
          listing(T0 + 3 * AFTER, **let_go), listing(T0 + 3 * AFTER + 10, back, **let_go))
    assert state_of(ctx, page.item_id)[0] == "cleared"          # its source let it go: it does not return


# Rule 10 (John's rule 2): the session has moved on. By the chat's turn, and by the read that rule 5 makes.

from agent_inbox.store import events_after  # noqa: E402

BOUND = "c3d4e5f6-1794010000"  # a session that no listing here names: rule 9 needs two
CHAT = f"chat:{BOUND}"


def stream_events(ctx, after=0):
    """The item events after `after` that show an item in the stream, as (id, state)."""
    return [(event["data"]["id"], event["data"]["state"]) for event in events_after(ctx.db, after, 500)
            if event["type"] == "item" and event["data"]["stream"] is not None]


@pytest.mark.parametrize("paged", [True, False])
def test_a_chat_whose_turn_is_the_agents_leaves_as_moved_on(tmp_path, paged):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, paged=paged, turn="agent")
    chat_of(ctx, GONE, paged=paged, turn="john")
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




def read_of(outcome, observed, *, human=None, calls=(), message=None):
    state = {"observed_request_id": observed, **({} if human is None else {"human_request_id": human})}
    return {"outcome": outcome, "state": state, "pending_questions": list(calls),
            **({} if message is None else {"request_id": observed, "message_id": message, "body": "x"})}


# Rule 11 (John's rule 3): a chat that asks nothing. The fixed rule: a chat asks when its item's `ask` is not null.

from agent_inbox.currency import asks, judged_for_asking  # noqa: E402

TZ = "America/Los_Angeles"


def test_a_chat_whose_newest_agent_turn_asks_nothing_leaves_and_one_that_asks_stays(tmp_path):
    ctx, engine = engine_of(tmp_path)
    chat_of(ctx, ARES, ask=None)
    chat_of(ctx, GONE, ask="Where does the index belong?")
    ticks(engine, listing(T0))
    assert state_of(ctx, f"chat:{ARES}") == ("resolved_elsewhere", None, "nothing_asked")
    assert get_item(ctx.db, f"chat:{ARES}")["reason"]["text"] == "Nothing asked"
    assert state_of(ctx, f"chat:{GONE}") == ("open", "rest", None)


def test_a_page_the_scanner_folded_is_judged_never_a_declared_chat_nor_johns_own(tmp_path):
    ctx, engine = engine_of(tmp_path)
    direct = chat_of(ctx, ARES, paged=False, ask=None)              # the direct route's: John's own conversation
    declared = put_item(ctx.db, {**chat_of(ctx, GONE, ask=None), "shape": "declared"}, T0, ctx.tag_key)
    paged = chat_of(ctx, BOUND, ask=None)                           # the scanner's page, folded in (J93)
    assert [judged_for_asking(item) for item in (direct, declared, paged)] == [False, False, True]
    assert [asks(ctx, item) for item in (direct, declared, paged)] == [True, True, False]
    ticks(engine, listing(T0, hosts={}))
    assert [state_of(ctx, item["id"])[0] for item in (direct, declared)] == ["open", "open"]
    assert state_of(ctx, paged["id"])[2] == "nothing_asked"
    asked = chat_of(ctx, "d1e2f3a4-1794020003", paged=False, ask="The lanes are merged. Shall I push them now?")
    assert asks(ctx, asked) is True                                 # John's own conversation: not judged
    asked["native"]["kind"] = "question"                            # the scanner's page of a yes or no: shown
    assert asks(ctx, asked) is True and judged_for_asking(asked)
    card(ctx, session=ARES)                                         # and no question, whatever it asks
    assert asks(ctx, get_item(ctx.db, ONE))


@pytest.mark.parametrize("said", ["All of it is merged. What would you like me to do next?",
                                  "The index is rebuilt. Let me know if you want the old one kept.",
                                  "Why did it fail? The lock was stale, and it is cleared now."])
def test_an_offer_a_sign_off_and_a_question_the_turn_answers_are_no_chat_for_the_inbox(tmp_path, said):
    # J93: only a question that needs his own written answer is shown as a chat; the chat that says these is reached
    # from the Fleet. A page's yes or no, and its choice, are shown: `asksrule.closed_ask` (tests/test_chats_ask.py).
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


def folded(ctx, said):
    """The session BOUND's chat, open, its newest agent message `said`, a page that the scanner paged (rule 11)."""
    chat = {**chat_of(ctx, BOUND, ask=None), "since": ts(T0 - 3600)}
    chat["native"]["kind"] = "question"
    message = blank_message(CHAT, None, "agent", ts(T0 - 3600))
    message.update(text=said)
    put_message(ctx.db, message, T0, "prose:local-bound-0001", False)
    return put_item(ctx.db, chat, T0, ctx.tag_key)


def personal(now, **change):
    """A tick's sources with the session BOUND listed as personal work, or as `change` says."""
    row = dataclasses.replace(SESSIONS[ARES], id=BOUND, substate="idle-at-empty-prompt", **change)
    return listing(now, {BOUND: row})


def answered(ctx, model):
    """The readings asked for so far come back."""
    model.held = False
    run(ctx.asks.drain())


RHETORICAL = "All lanes pass. Who would have thought?"
WAITS = "The migration is written. I will wait for your word before I run it."
KEPT, LEFT = ("open", "rest", None), ("resolved_elsewhere", None, "nothing_asked")


def test_the_model_takes_out_a_chat_that_the_fixed_rule_would_keep_only_once_its_reading_is_back(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.03, held=True)
    folded(ctx, RHETORICAL)
    engine = Engine(ctx, personal(T0))
    ticks(engine, personal(T0), personal(T0 + 5))
    assert state_of(ctx, CHAT) == KEPT                           # no reading yet: nothing leaves on doubt
    answered(ctx, model)
    ticks(engine, personal(T0 + 10), personal(T0 + 15))
    assert state_of(ctx, CHAT) == LEFT
    assert model.turns == [RHETORICAL]                           # one reading for the turn, however many ticks


def test_a_reading_lost_to_a_restart_is_made_again_and_one_that_was_kept_never_flips_an_item(tmp_path):
    ctx, _ = modelled(tmp_path, lambda turn: 0.92, held=True)
    folded(ctx, WAITS)
    ticks(Engine(ctx, personal(T0)), personal(T0))               # waiting for its reading when the gateway stops
    again = Model(lambda turn: 0.92)
    ctx.asks = AsksReader(ctx, reading=again)                    # a new process: its notes of what waits are gone
    engine = Engine(ctx, personal(T0 + 20))
    ticks(engine, personal(T0 + 20))
    answered(ctx, again)
    ticks(engine, personal(T0 + 25))
    assert state_of(ctx, CHAT) == KEPT and again.turns == [WAITS]
    flipped = Model(lambda turn: 0.01)                           # a later process, whose model would say otherwise
    ctx.asks = AsksReader(ctx, reading=flipped)
    ticks(Engine(ctx, personal(T0 + 40)), personal(T0 + 40), personal(T0 + 45))
    assert state_of(ctx, CHAT) == KEPT and flipped.started == []
    assert json.loads(meta_get(ctx.db, VERDICTS))[digest_of(WAITS)][0] == 0.92  # the number, not a verdict


@pytest.mark.parametrize("number,stays", [(ASKS_AT_LEAST, True), (ASKS_AT_LEAST - 0.01, False), (0.5, False)])
def test_only_a_confident_reading_keeps_a_chat_in(tmp_path, number, stays):
    # J93: strict, shown only on a confident yes. The fixed rule would let this turn through; the model decides.
    ctx, model = modelled(tmp_path, lambda turn: number)
    folded(ctx, "The index is rebuilt. Where does it belong?")
    engine = Engine(ctx, personal(T0))
    ticks(engine, personal(T0))
    answered(ctx, model)
    ticks(engine, personal(T0 + 5), personal(T0 + 10))
    assert state_of(ctx, CHAT) == (KEPT if stays else LEFT)


def test_no_usable_answer_leaves_the_fixed_rule_to_decide_for_now_and_keeps_no_verdict(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: None)
    folded(ctx, RHETORICAL)
    engine = Engine(ctx, personal(T0))
    ticks(engine, personal(T0))
    answered(ctx, model)
    ticks(engine, personal(T0 + 5), personal(T0 + 10))
    assert state_of(ctx, CHAT) == KEPT                           # the fixed rule reads an open question at its end
    assert meta_get(ctx.db, VERDICTS) is None and model.turns == [RHETORICAL]
    # Ten minutes on the model is asked again, and its reading decides.
    model.said = lambda turn: 0.02
    ctx.clock.t += 601
    ticks(engine, personal(T0 + 605))
    answered(ctx, model)
    ticks(engine, personal(T0 + 610))
    assert model.turns == [RHETORICAL] * 2 and state_of(ctx, CHAT) == LEFT


def test_a_turn_that_carries_a_secret_looking_sign_is_judged_by_the_fixed_rule_and_never_given_to_the_model(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.02)
    folded(ctx, "I connected as deploy:hunter2@db1.internal. Where should its password be kept?")
    ticks(Engine(ctx, personal(T0)), personal(T0), personal(T0 + 5))
    answered(ctx, model)
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None
    assert state_of(ctx, CHAT) == KEPT                           # it ends in an open question: the fixed rule keeps it


@pytest.mark.parametrize("sources", [lambda at: personal(at, group="Positron/kernels"),     # listed in a Positron group
                                     lambda at: listing(at, sessions={}, reachable=False)])  # listed nowhere now
def test_the_turn_of_a_positron_session_or_of_an_unlisted_one_is_never_given_to_the_model(tmp_path, sources):
    # C1.6: the stored flag says what the session was, and the catalog says what it is now. The fixed rule decides.
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    folded(ctx, WAITS)
    ticks(Engine(ctx, sources(T0)), sources(T0), sources(T0 + 5))
    answered(ctx, model)
    assert model.started == [] and meta_get(ctx.db, VERDICTS) is None
    assert state_of(ctx, CHAT) == LEFT


def test_a_chat_stored_personal_whose_session_has_left_the_catalog_is_never_given_to_the_model(tmp_path):
    # The stored flag says what the session was when the chat was last shaped; the catalog says what it is now.
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    chat = chat_of(ctx, BOUND, ask=None)
    assert chat["positron"] is False and chat["asker"]["session_id"] == BOUND
    listed = {BOUND: dataclasses.replace(SESSIONS[ARES], id=BOUND)}
    assert asks(ctx, chat, WAITS, sessions={}) is False            # the fixed rule, at once
    assert asks(ctx, chat, WAITS) is False                         # nor with no catalog to ask
    assert model.started == [] and ctx.asks._wanted == {}
    assert asks(ctx, chat, WAITS, sessions=listed) is None        # listed now: its reading is asked for
    assert list(ctx.asks._wanted) == [digest_of(WAITS)]


def test_the_development_gateway_never_calls_the_model_whatever_it_is_given(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92, env="dev")   # a reader, and a configuration forced to `jev`
    assert ctx.loaded_asks_model == "off" and ctx.cfg.env == "dev"
    folded(ctx, WAITS)
    ticks(Engine(ctx, personal(T0)), personal(T0))
    assert state_of(ctx, CHAT) == LEFT
    answered(ctx, model)
    assert model.started == []


def test_a_personal_sessions_turn_is_read_and_only_its_text_is_given(tmp_path):
    ctx, model = modelled(tmp_path, lambda turn: 0.92)
    folded(ctx, WAITS)
    ticks(Engine(ctx, personal(T0)), personal(T0))
    answered(ctx, model)
    assert model.turns == [WAITS]


def test_with_no_reader_or_with_the_key_off_the_fixed_rule_decides_at_once(tmp_path):
    ctx = make_ctx(tmp_path)
    assert ctx.asks is None and asks(ctx, chat_of(ctx, ARES, ask=None)) is False
    assert asks(ctx, chat_of(ctx, GONE, ask="Where does it belong?")) is True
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
                                        ("ha-down", {"time": "2026-11-07T22:20:05.000Z"})])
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
    ("roster-unseen", {"name": "Tablet"}, False), ("breaker", {"cause": "rate-minute"}, False),
    ("roster-unseen", {"name": "Tablet"}, True),
    ("ha-refused", {"what": "secret"}, False)])   # the one sign of a forged call: the coordinator's later ruling
def test_a_security_notice_never_expires_open_settled_or_an_events(tmp_path, check, args, event):
    assert check in SECURITY_CHECKS and len(SECURITY_CHECKS) == 3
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
    sources = W.snap(raw=raw, now=now)
    sources.state = StateView(2, parse_pass(raw, "America/Los_Angeles"), {}, progress or {})
    return sources


def pages(tmp_path):
    ctx = make_ctx(tmp_path)
    engine = Engine(ctx, W.snap(changed=True))
    ticks(engine, W.snap(changed=True))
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
    sources = W.snap(changed=False, now=W.T0 + 3 * DAY)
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
    # stand on the phone is withdrawn there, by its clear, with no line for a session that ended (J261); an item never
    # notified sends nothing.
    ctx, posts = ha_ctx(tmp_path)
    # two blocking questions of a session long gone
    notified = [put_item(ctx.db, {**item, "id": "page:" + item["id"][4:].rjust(32, "0")}, ctx.clock.now(), ctx.tag_key)
                for item in ha_burst(ctx, 2, session=GONE)]
    ctx.db.execute("DELETE FROM items WHERE id LIKE 'qna:%'")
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
    assert [post["op"] for post in posts] == ["clear", "clear"]     # and no `Session ended` line
    assert ctx.db.execute("SELECT count(*) FROM notifications").fetchone()[0] == 2


def test_a_stall_page_that_had_a_card_on_the_phone_is_closed_with_its_clear_and_no_line(tmp_path):
    # J92 (John, 2026-12-01): nothing of a stall may ask for his attention, and the close of one that stood before
    # the rule is no news either. Its card, where one stands, is cleared; the line that says how an item closed is
    # not sent for it. An error's page beside it, closed the same way, had its line as before, until J261 (John,
    # 2026-12-21): a close that went well, its session's end among them, is said by no line.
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
    assert [post["op"] for post in posts if post["tag"] == pages["error"]["tag"]] == ["clear"]


# The coordinator's ruling 11: the reply to a message that John himself sent from the app always brings the chat
# back, on every route, and rule 11 does not judge the chat while that reply is its newest agent turn.

from agent_inbox.currency import answers_john  # noqa: E402



def arrivals_of(ctx, item_id=CHAT):
    return [(row["state"], row["seen_at"]) for row in ctx.db.execute(
        "SELECT state, seen_at FROM ha_arrivals WHERE item_id = ?", (item_id,))]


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
    assert newest("disc:9a8b7c6d5e4f3a2b1c0d9e8f", T0 + 1) == (False, False)         # an old discussion's opening
    for n, (op, message_id, his) in enumerate([("message", "m-1", True), ("resend", "m-2", True), ("more", None, True),
                                               ("digest", None, True), ("answer", None, True), ("drop", None, True),
                                               ("chat", "m-3", True), (SUGGESTED_OP, None, False)]):
        sent(f"s-{n}", op, message_id)                                                # the direct route's sends
        assert newest(f"reply:send:s-{n}", T0 + 10 + n) == (his, his), op
    assert newest("reply:send:s-unknown", T0 + 30) == (False, False)                 # a send that the store lacks
    assert answers_john(ctx.db, chat, "reply:send:s-0") is True                      # by a key that the caller has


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

    ctx.db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, op, prompt, state) "
                   "VALUES ('s-1', ?, ?, 'm-1', 'message', 'x', 'replied')", (ARES, chat["id"]))
    said("reply:send:s-1", reply, T0 + 1)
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



# Under the marker `handover` the director's recovery post for that hold, a `shown:` row, is the chat's newest agent
# message: it is the late answer to his own message, and rule 11 does not judge it.


LATE = "The append path is settled, and nothing else changed."

