# gateway/tests/test_transcript_watch.py
"""The transcript watch (phase 2D, Task 2; contracts C1.8 rule 7, C3.1, C11.0, C11.2, C11.5; G-15): a Claude menu, a
form or its review answered in its pane withdraws itself as `Answered at the terminal` once a `question` read of its
session no longer shows its call pending and its router row, read again, still reads `pending` or `publishing`. The
read is made when the catalog first shows the session out of its menu, and else once in 60 s, four reads a tick at
most; a read that proves nothing leaves the card as it is."""
import dataclasses
import json
import logging
import uuid

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.engine import Engine
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.transcripts import LAUNCHER_FAILED
from agent_inbox.shape.cards import pending_calls
from agent_inbox.store import get_item, put_item
from agent_inbox.withdrawal import WATCH_READS, WATCH_S, pane_winner
from tests.fakes import FakeSources
from tests.helpers import cards_have_an_owner  # noqa: F401  (a fixture that tests here name)
from tests.helpers import (client_for, enrol, fake_runner, ha_ctx, ha_due, ha_step, make_ctx, make_router_db, router_row, run,
                           signed, events)

# Test helpers
from tests.test_engine_register import live                                    # a LiveSources under tmp_path
from tests.test_engine_withdraw import ARES, ROW, SESSIONS, T0, TRANSCRIPT      # T0 is 1794090010.0, CTX_NOW

CARD = "qna:2b3b5c56de32"
CALL = TRANSCRIPT["pending_questions"][0]
TOOL = CALL["tool_use_id"]
ANSWERED = {**TRANSCRIPT, "outcome": "completed", "pending_questions": []}
NEXT = {**CALL, "tool_use_id": "toolu_01NextCa11OfTheSameSessi0n"}   # the session's next call, the card's answered

def listed(sessions, session_id, substate):
    return {**sessions, session_id: dataclasses.replace(sessions[session_id], substate=substate)}

def watch(tmp_path, *, substate=None, case=None, fleet=False):
    """The card registered by one tick at T0, its join's read made then; `(ctx, engine, sources)`, the sources' calls
    emptied, so that `question_calls` counts the watch's reads alone. `substate` is ARES's in the listing. `fleet` makes
    the context with the fixture fleet, for a test that posts to the API. `case` leaves one thing otherwise:
    `pi`, the row's snapshot names the tool `pi`, so its card has no `tool_use_id`; `held`, `sending`,
    `awaiting_confirmation`, the stored item put in that state, out of the stream, after the tick; `refused_in_its_run`,
    put in `refused` with its stream kept; `host_down`, hera's HostState not reachable from then on; `router_unread`,
    `sources.router_rows = None` from then on."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=fleet)
    row = {**ROW, "snapshot": {**ROW["snapshot"], "tool": "pi"}} if case == "pi" else ROW
    sources = FakeSources(now=T0, router_rows=[RouterRow(**row)], sessions=dict(SESSIONS), question=TRANSCRIPT,
                          hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    if substate is not None:
        sources.sessions = listed(sources.sessions, ARES, substate)
    engine = Engine(ctx, sources)
    run(engine.tick())
    item = get_item(ctx.db, CARD)
    if case in ("held", "sending", "awaiting_confirmation"):
        put_item(ctx.db, {**item, "state": case, "stream": None}, T0, ctx.tag_key)
    elif case == "refused_in_its_run":
        put_item(ctx.db, {**item, "state": "refused"}, T0, ctx.tag_key)
    elif case == "host_down":
        sources.hosts = {"hera": HostState(False, T0, None)}
    elif case == "router_unread":
        sources.router_rows = None
    sources.calls.clear()
    return ctx, engine, sources

def at(ctx, sources, t, *, substate=None, **over):
    """Both clocks at `t`; each of `over` set on the sources; with `substate`, ARES listed in it."""
    ctx.clock.t = sources.now = t
    for name, value in over.items():
        setattr(sources, name, value)
    if substate is not None:
        sources.sessions = listed(sources.sessions, ARES, substate)

def question_calls(sources):
    """The `question` reads made since the scene returned."""
    return sum(1 for call in sources.calls if call[0] == "question")

SESSIONS_OF = [f"{n:08x}-1794000000" for n in range(1, 7)]

def watch_many(tmp_path, n):
    """`n` Claude menus of `n` sessions, each registered by a tick of its own at T0 + i, so that their join reads are a
    second apart, each call under an id of its own, so that no two cards read as one form. The reads then prove
    nothing, and the join reads are cleared from the calls: they are not the watch's."""
    ctx = make_ctx(tmp_path)
    sessions = {sid: dataclasses.replace(SESSIONS[ARES], id=sid, title=f"s{i}") for i, sid in enumerate(SESSIONS_OF[:n])}
    rows = [RouterRow(**router_row(id=f"{i + 1:012x}", location=f"local/s{i}", created=ROW["created"] + i,
                                   identity={**ROW["identity"], "session": sid})) for i, sid in enumerate(SESSIONS_OF[:n])]
    sources = FakeSources(now=T0, router_rows=[], sessions=sessions, hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    engine = Engine(ctx, sources)
    for i in range(n):
        call = {**CALL, "tool_use_id": TOOL[:-1] + str(i)}
        at(ctx, sources, T0 + i, router_rows=rows[:i + 1], transcript={**TRANSCRIPT, "pending_questions": [call]})
        run(engine.tick())
    sources.transcript = dict(LAUNCHER_FAILED)
    sources.calls.clear()
    return ctx, engine, sources

def answer_call(ctx, item_id, choice, *, hold_ms=0, device=None, answer_id=None):
    """C3.3's answer posted to the signed API, as tests/test_answer.py's `post_to` posts one, by `device` or a device
    enrolled now: `(status, body)`. The context is one made with the fixture fleet."""
    device = device or enrol(ctx)
    body = {"answer_id": answer_id or str(uuid.uuid4()), "choice": choice, "condition": None,
            "display_digest": get_item(ctx.db, item_id)["display_digest"], "given_at": ts(ctx.clock.now()),
            "hold_ms": hold_ms, "outbox": False, "path": "screen"}

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", f"/v1/items/{item_id}/answer", body=json.dumps(body).encode(),
                             keyid=device + ".sig", scalar=1, created=int(ctx.clock.now()))
            return r.status, await r.json()
    return run(go())

def answer_receipt(ctx, answer_id):
    return json.loads(ctx.db.execute("SELECT receipt FROM answers WHERE answer_id = ?", (answer_id,)).fetchone()["receipt"])


def test_the_numbers_are_c1_8s():
    assert (WATCH_S, WATCH_READS) == (60.0, 4)

def test_the_panes_winner_is_c3_1s_with_no_choice():
    assert pane_winner(T0 + 60) == {"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(T0 + 60)}

@pytest.mark.parametrize("read, calls", [
    (TRANSCRIPT, [CALL]), (ANSWERED, []), ({"outcome": "pending", "pending_questions": []}, []),
    ({"outcome": "held", "reason": "conversation changed"}, None), (dict(LAUNCHER_FAILED), None),
    ({"outcome": "held", "pending_questions": []}, None), ({"outcome": "other", "pending_questions": []}, None),
    ({"outcome": "completed"}, None), ({"outcome": "completed", "pending_questions": "x"}, None),
    ({"outcome": "completed", "pending_questions": [{"tool_use_id": 7}]}, None),
    ({"outcome": "completed", "pending_questions": [{"tool_use_id": "call_7", "questions": []}]}, None),
    ({"outcome": "completed", "pending_questions": [{"tool_use_id": TOOL, "questions": ["x"]}]}, None),
    ({"outcome": "completed", "pending_questions": [{"tool_use_id": TOOL}]}, None),
    ({"outcome": "completed", "pending_questions": [{"tool_use_id": TOOL, "questions": []}]},
     [{"tool_use_id": TOOL, "questions": []}])])
def test_pending_calls_are_a_read_transcripts_calls_in_the_readers_form(read, calls):
    assert pending_calls(read) == calls

def test_the_live_sources_read_again_the_rows_named_and_no_other(tmp_path):
    cfg, sources = live(tmp_path, fake_runner({}, []))
    assert run(sources.rows_again(["000000000002"])) is None                  # no store there: not read, never empty
    make_router_db(cfg.conductor_dir / "director" / "discord-qna.sqlite3", [
        router_row(id="000000000001", created=T0 - 100), router_row(id="000000000002", created=T0 - 8 * 86400, status="recorded"),
        router_row(id="000000000003", created=T0 + 3650 * 86400)])                # one created ten years on: no cutoff takes it
    assert [(row.id, row.status) for row in run(sources.rows_again(["000000000002"]))] == [("000000000002", "recorded")]
    assert run(sources.rows_again(["00000000000f"])) == [] and run(sources.rows_again([])) == []

def test_a_read_that_no_longer_shows_the_call_withdraws_the_card(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=ANSWERED)
    run(engine.tick())
    item = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (item["state"], item["stream"]) == ("resolved_elsewhere", None)
    assert item["reason"] == {"code": "answered_in_pane", "text": "Answered at the terminal", "at": ts(T0 + 60)}   # no option named (ruling 6)

def test_another_call_pending_in_its_place_withdraws_the_card(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript={**TRANSCRIPT, "pending_questions": [NEXT]}); run(engine.tick())
    item = get_item(ctx.db, CARD)                        # the session asked its next question: the card's own call is answered
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")

@pytest.mark.parametrize("pending", [[NEXT, CALL], [CALL, NEXT]])
def test_its_call_pending_among_others_withdraws_nothing(tmp_path, pending):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript={**TRANSCRIPT, "pending_questions": pending}); run(engine.tick())
    assert (get_item(ctx.db, CARD)["state"], question_calls(sources)) == ("open", 1)

def test_nothing_is_read_before_60_s_and_then_once_in_60_s(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    for t, reads in ((T0 + 5, 0), (T0 + 55, 0), (T0 + 60, 1), (T0 + 65, 1), (T0 + 115, 1), (T0 + 120, 2)):
        at(ctx, sources, t)
        run(engine.tick())
        assert question_calls(sources) == reads          # counted from the join's own read at T0

def test_the_60_s_are_counted_from_the_joins_own_read_though_the_watch_first_saw_the_card_later(tmp_path):
    ctx = make_ctx(tmp_path)                             # the card registered, its join read at T0, while hera's listing had failed
    sources = FakeSources(now=T0, router_rows=[RouterRow(**ROW)], sessions=dict(SESSIONS), question=TRANSCRIPT,
                          hosts={"hera": HostState(False, T0, None)}, stewards={})
    engine = Engine(ctx, sources); run(engine.tick())
    assert get_item(ctx.db, CARD)["native"]["tool_use_id"] == TOOL and question_calls(sources) == 1   # the join's read, no other
    sources.calls.clear()
    for t, reads in ((T0 + 30, 0), (T0 + 59, 0), (T0 + 60, 1), (T0 + 90, 1), (T0 + 119, 1), (T0 + 120, 2)):
        at(ctx, sources, t, hosts={"hera": HostState(True, T0 + 30, t)})   # first watched at T0+30, the session in its menu
        run(engine.tick())
        assert question_calls(sources) == reads, t       # T0+60, not 60 s from the watch's first sight of it

FLAPS = {"router_unread": {"router_rows": None}, "host_down": {"hosts": {"hera": HostState(False, T0 + 65, T0 + 60)}},
         "host_unlisted": {"hosts": {}}}

@pytest.mark.parametrize("flap", sorted(FLAPS))
def test_a_tick_that_cannot_judge_a_card_keeps_its_last_read(tmp_path, flap):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60); run(engine.tick())        # read once, the call still pending
    good = {"router_rows": sources.router_rows, "hosts": sources.hosts}
    at(ctx, sources, T0 + 65, **FLAPS[flap]); run(engine.tick())   # the store unread, or hera's listing not got: no judging
    for t, reads in ((T0 + 70, 1), (T0 + 119, 1), (T0 + 120, 2)):
        at(ctx, sources, t, **good); run(engine.tick())
        assert question_calls(sources) == reads, t       # 60 s from the read at T0+60, not from the join's at T0

@pytest.mark.parametrize("flap", sorted(FLAPS))
def test_a_spent_trigger_stays_spent_through_a_tick_that_cannot_judge_its_card(tmp_path, flap):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu")
    at(ctx, sources, T0 + 10, substate="waiting"); run(engine.tick())   # out of its menu: read once, the call still pending
    good = {"router_rows": sources.router_rows, "hosts": sources.hosts}
    at(ctx, sources, T0 + 15, **FLAPS[flap]); run(engine.tick())
    at(ctx, sources, T0 + 20, **good); run(engine.tick())               # never back in its menu meanwhile
    assert question_calls(sources) == 1
    at(ctx, sources, T0 + 25, substate="interactive-menu"); run(engine.tick())
    at(ctx, sources, T0 + 30, substate="waiting"); run(engine.tick())   # back in it and out again: the next trigger
    assert question_calls(sources) == 2

def test_a_card_that_is_watched_no_more_keeps_nothing_of_its_watch(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60); run(engine.tick())        # read once
    open_item = get_item(ctx.db, CARD)
    put_item(ctx.db, {**open_item, "state": "sending", "stream": None}, T0 + 65, ctx.tag_key)   # its answer's, not the watch's
    at(ctx, sources, T0 + 65); run(engine.tick())
    put_item(ctx.db, {**get_item(ctx.db, CARD), "state": "open", "stream": open_item["stream"]}, T0 + 70, ctx.tag_key)
    at(ctx, sources, T0 + 70); run(engine.tick())        # watched afresh: counted from its join's read again
    assert question_calls(sources) == 2

def test_the_session_leaving_its_menu_is_the_trigger(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu")
    at(ctx, sources, T0 + 10, substate="waiting", transcript=ANSWERED)      # the first listing that shows it out of the menu
    run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["code"] == "answered_in_pane"
    assert question_calls(sources) == 1

def test_one_trigger_for_each_time_the_session_leaves_its_menu(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu")
    at(ctx, sources, T0 + 10, substate="waiting"); run(engine.tick())       # the call still pending: read once, nothing proved
    at(ctx, sources, T0 + 15); run(engine.tick())
    assert question_calls(sources) == 1 and get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    at(ctx, sources, T0 + 20, substate="interactive-menu"); run(engine.tick())   # back in its menu: the trigger is armed again
    at(ctx, sources, T0 + 25, substate="waiting"); run(engine.tick())
    assert question_calls(sources) == 2

def test_a_session_the_catalog_lacks_triggers_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 10, sessions={}, transcript=ANSWERED); run(engine.tick())
    assert question_calls(sources) == 0 and get_item(ctx.db, CARD)["state"] == "open"

def test_at_most_four_reads_start_in_a_tick_the_longest_unread_first(tmp_path):
    ctx, engine, sources = watch_many(tmp_path, 6)      # six Claude menus of six sessions, joined at T0, T0+1, ... T0+5
    at(ctx, sources, T0 + 100); run(engine.tick())
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"] == SESSIONS_OF[:4]
    at(ctx, sources, T0 + 105); run(engine.tick())
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"][4:] == SESSIONS_OF[4:]

def test_the_cards_due_are_read_longest_unread_first_whatever_the_stores_order(tmp_path):
    ctx, engine, sources = watch_many(tmp_path, 6)
    read = lambda: [call[1]["session"] for call in sources.calls if call[0] == "question"]
    at(ctx, sources, T0 + 61); run(engine.tick())       # the two joined at T0 and T0+1 are due, and read
    assert read() == SESSIONS_OF[:2]
    at(ctx, sources, T0 + 125); run(engine.tick())      # all six are due; the store's first two were read last
    assert read()[2:] == SESSIONS_OF[2:]
    at(ctx, sources, T0 + 130); run(engine.tick())
    assert read()[6:] == SESSIONS_OF[:2]

def test_a_trigger_the_cap_left_unread_is_read_at_the_next_tick(tmp_path):
    ctx, engine, sources = watch_many(tmp_path, 6)
    sources.sessions = {sid: dataclasses.replace(session, substate="waiting") for sid, session in sources.sessions.items()}
    at(ctx, sources, T0 + 10); run(engine.tick())       # all six leave their menus at once, none of them due by its 60 s
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"] == SESSIONS_OF[:4]
    at(ctx, sources, T0 + 15); run(engine.tick())
    assert [call[1]["session"] for call in sources.calls if call[0] == "question"][4:] == SESSIONS_OF[4:]
    at(ctx, sources, T0 + 20); run(engine.tick())
    assert question_calls(sources) == 6                 # each trigger spent by its one read

@pytest.mark.parametrize("read", [
    {"outcome": "held", "reason": "conversation changed"}, dict(LAUNCHER_FAILED),
    {"outcome": "completed", "pending_questions": "x"}, {"outcome": "completed", "pending_questions": [{"tool_use_id": 7}]},
    {"outcome": "completed"}, {"outcome": "pending", "pending_questions": [{**CALL}]},       # the call itself, still pending
    {"outcome": "other", "pending_questions": []}])
def test_what_proves_nothing_leaves_the_card_and_is_read_again_60_s_on(tmp_path, read):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=read); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"
    at(ctx, sources, T0 + 119); run(engine.tick())
    at(ctx, sources, T0 + 120); run(engine.tick())
    assert question_calls(sources) == 2

def test_a_read_that_fails_is_logged_by_its_item_alone_and_made_again_60_s_on(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources = watch(tmp_path)

    async def broken(identity, tool):
        sources.calls.append(("question", identity, tool))
        raise RuntimeError("private text of the session")
    working, sources.question = sources.question, broken
    at(ctx, sources, T0 + 60); run(engine.tick())
    at(ctx, sources, T0 + 65); run(engine.tick())
    failed = [event for event in events(caplog) if event["event"] == "withdraw.failed"]
    assert [(event["item"], event["error"]) for event in failed] == [(CARD, "runtimeerror")]
    assert "private text" not in caplog.text and question_calls(sources) == 1
    sources.question = working
    at(ctx, sources, T0 + 120, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, CARD)["reason"]["code"] == "answered_in_pane"

def test_a_row_that_left_pending_after_the_read_is_never_credited_to_the_pane(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    sources.rows_now = [RouterRow(**{**ROW, "status": "recorded", "reply": "1435990000000000000"})]   # what rows_again() reads
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"            # this tick's snapshot still said pending
    assert ("rows_again", ("2b3b5c56de32",)) in sources.calls
    at(ctx, sources, T0 + 65, router_rows=sources.rows_now); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["reason"]["text"] == "Answered on Discord"      # rule 1, with its own winner

def test_a_router_store_that_cannot_be_read_again_withdraws_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    sources.rows_now = None
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, "qna:2b3b5c56de32")["state"] == "open"

def test_a_row_the_second_read_lacks_withdraws_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    sources.rows_now = []
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, CARD)["state"] == "open"

def test_the_close_is_stamped_at_the_time_of_the_read_not_the_snapshots(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    heard = []
    engine.listeners.append(lambda item_id, winner: heard.append((item_id, winner)))
    answered = sources.question

    async def slow(identity, tool):
        ctx.clock.t = T0 + 63                                  # the read came back 3 s after the tick's snapshot
        return await answered(identity, tool)
    sources.question = slow
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, CARD)["reason"]["at"] == ts(T0 + 63)
    assert heard == [(CARD, pane_winner(T0 + 63))]

def test_no_read_for_a_card_with_no_tool_use_id_a_sending_one_or_a_host_whose_listing_failed(tmp_path):
    for case in ("pi", "sending", "awaiting_confirmation", "host_down", "router_unread"):
        ctx, engine, sources = watch(tmp_path / case, case=case)
        at(ctx, sources, T0 + 300, transcript=ANSWERED); run(engine.tick())
        assert question_calls(sources) == 0, case

@pytest.mark.parametrize("case", ["held", "refused_in_its_run"])
def test_a_held_and_a_refused_card_in_its_run_are_watched(tmp_path, case):
    ctx, engine, sources = watch(tmp_path, case=case)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["reason"]["code"], question_calls(sources)) == ("resolved_elsewhere", "answered_in_pane", 1)

@pytest.mark.usefixtures("cards_have_an_owner")
def test_a_hold_on_the_card_is_dropped_with_the_panes_line(tmp_path):
    ctx, engine, sources = watch(tmp_path, substate="interactive-menu", fleet=True)
    ctx.holds.attach(engine)
    answer_id = "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"
    item = get_item(ctx.db, CARD)                          # as an item that a tap answers, which no card is (CC-271)
    put_item(ctx.db, {**item, "marks": {**item["marks"], "needs_pane": None}, "options": [
        {**option, "enabled": True, "disabled_reason": None} for option in item["options"]]}, T0, ctx.tag_key)
    status, _ = answer_call(ctx, CARD, "1", hold_ms=10000, answer_id=answer_id)          # placed, its hold still waiting
    assert status == 202 and get_item(ctx.db, CARD)["state"] == "held"
    at(ctx, sources, T0 + 5, substate="waiting", transcript=ANSWERED); run(engine.tick())  # John answered in the pane meanwhile
    receipt = answer_receipt(ctx, answer_id)
    assert (receipt["state"], receipt["code"], receipt["text"]) == ("dropped", "resolved", "Not sent: already answered at the terminal")
    item = get_item(ctx.db, CARD)
    assert (item["state"], item["reason"]["code"]) == ("resolved_elsewhere", "answered_in_pane")
    answer = item["answer"]                                # no longer held: its hold's id and due time gone (C1.2; M10, M13)
    assert (answer["answer_id"], answer["receipt"], answer["hold_id"], answer["due_at"]) == (answer_id, receipt, None, None)

def test_an_answer_that_is_sending_is_never_touched(tmp_path):
    ctx, engine, sources = watch(tmp_path, case="sending", substate="interactive-menu")
    at(ctx, sources, T0 + 5, substate="waiting", transcript=ANSWERED); run(engine.tick())
    assert (get_item(ctx.db, CARD)["state"], question_calls(sources)) == ("sending", 0)   # its executor's, and rule 1's

def test_an_answer_sent_while_the_read_ran_is_never_touched(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    answered = sources.question

    async def meanwhile(identity, tool):                       # an answer's hold applied while the launcher read
        put_item(ctx.db, {**get_item(ctx.db, CARD), "state": "sending", "stream": None}, T0 + 60, ctx.tag_key)
        return await answered(identity, tool)
    sources.question = meanwhile
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    assert get_item(ctx.db, CARD)["state"] == "sending"

def test_a_later_answer_is_409_with_the_pane_as_its_winner(tmp_path):
    ctx, engine, sources = watch(tmp_path, fleet=True)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    device = enrol(ctx)
    status, body = answer_call(ctx, CARD, "1", device=device)
    assert (status, body["error"]["code"], body["error"]["reason"]) == (409, "already_answered", "Already answered at the terminal.")
    assert body["winner"] == {"by": "pane", "device_id": None, "via": None, "choice": None, "at": ts(T0 + 60)}
    ctx.read_row = lambda qid: RouterRow(**{**ROW, "status": "recorded", "reply": "1435990000000000000", "choice": 2})
    assert answer_call(ctx, CARD, "1", device=device)[1]["winner"]["by"] == "pane"       # whatever its row has become since

def test_registration_never_reopens_it_and_the_row_leaving_pending_changes_nothing(tmp_path):
    ctx, engine, sources = watch(tmp_path)
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    before = get_item(ctx.db, "qna:2b3b5c56de32")
    at(ctx, sources, T0 + 65); run(engine.tick())                                    # the row still pending: registered again
    at(ctx, sources, T0 + 130, router_rows=[RouterRow(**{**ROW, "status": "resolved_elsewhere"})]); run(engine.tick())
    after = get_item(ctx.db, "qna:2b3b5c56de32")
    assert (after["state"], after["reason"]) == (before["state"], before["reason"])
    assert question_calls(sources) == 1                                              # and it is watched no more

def test_its_notification_is_taken_away_when_it_is_answered_in_the_pane_with_no_line(tmp_path):
    ctx, posts = ha_ctx(tmp_path)                             # the notifier on, its posts recorded; the clock at CTX_NOW
    sources = FakeSources(now=T0, router_rows=[RouterRow(**ROW)], sessions=dict(SESSIONS), question=TRANSCRIPT,
                          hosts={"hera": HostState(True, 0.0, T0)}, stewards={})
    engine = Engine(ctx, sources); run(engine.tick())
    ha_due(ctx)                                               # the card's notification stands, 20 s on
    at(ctx, sources, T0 + 60, transcript=ANSWERED); run(engine.tick())
    ha_step(ctx)
    item = get_item(ctx.db, CARD)
    assert [(p["op"], p["tag"]) for p in posts] == [("notify", item["tag"]), ("clear", item["tag"])]
    assert posts[0]["buttons"] != []                           # its card, and then the clear alone: no line (J261)
