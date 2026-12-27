"""A question becomes visible once, as the row it will stay (John's decision of 2026-12-01, J91; the contracts'
C8.13, "Settled before it is shown"): where the scanner's page and a session's own call can both describe one box,
nothing of it enters the stream until the gateway knows which of the two is the row."""
import dataclasses

import pytest

from agent_inbox import piasks
from agent_inbox.readers.pinative import NONE, UNREAD_AFTER_S, unknown
from agent_inbox.store import events_after, open_items
from tests.helpers import run
from tests.test_piasks import (ASKED, ID, NEXT_PAGE, PI, PROSE, SID, T0, engine_of, kept, listing, paged, pending,
                               state_of, tick)

WAITS = True  # this module's subject: the waits are as the gateway has them (`conftest.settled_at_once`)


def shown(ctx, since=0):
    """The ids of the items that an `item` event since `since` put in the stream, in order, each once."""
    seen = [event["data"]["id"] for event in events_after(ctx.db, since, 2000)
            if event["type"] == "item" and event["data"]["stream"] is not None]
    return list(dict.fromkeys(seen))


def test_a_call_that_a_tap_answers_is_the_row_at_once(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending(ASKED))
    assert state_of(ctx) == ("open", "blocking", None)


# The scanner's own page of a question, of a session whose own record the gateway reads.

def scanned(ctx, engine, at, reading, number, *questions, **more):
    from tests.test_piasks import PROSE
    tick(ctx, engine, at, reading, state=paged(number, *questions), state_changed=number is not None,
         sessions={SID: PROSE}, **more)


def rows_of(ctx):
    return [(item["id"].split(":")[0], item["stream"]) for item in open_items(ctx.db)]


def test_a_question_that_the_scanner_pages_is_not_shown_before_a_reading_newer_than_it(tmp_path):
    from tests.test_piasks import BOX_PAGE
    ctx, engine = engine_of(tmp_path)
    scanned(ctx, engine, T0 + 100, NONE, 1, BOX_PAGE, read_at=T0)    # read before the page was seen: says nothing
    assert open_items(ctx.db) == [] and shown(ctx) == []
    tick(ctx, engine, T0 + 105, pending(), sessions={SID: dataclasses.replace(PI, substate=None)}, state=paged(1, BOX_PAGE))
    assert shown(ctx) == [ID] and rows_of(ctx) == [("page", "blocking")]  # the call's own item alone, once
    scanned(ctx, engine, T0 + 160, pending(), 2, BOX_PAGE)
    assert shown(ctx) == [ID] and len(open_items(ctx.db)) == 1


@pytest.mark.parametrize("named", [{"question_id": "0123456789ab"}, {"discussion_id": "9a8b7c6d5e4f3a2b1c0d9e8f"}])
def test_a_page_that_names_a_row_no_store_holds_never_stands_beside_the_calls_own_item(tmp_path, named):
    from tests.test_piasks import BOX_PAGE
    ctx, engine = engine_of(tmp_path)
    page = {**BOX_PAGE, **named}                                     # (CC-276)
    scanned(ctx, engine, T0 + 100, NONE, 1, page, read_at=T0)        # read before the page was seen: says nothing
    assert shown(ctx) == []
    scanned(ctx, engine, T0 + 105, pending(), 2, page)
    scanned(ctx, engine, T0 + 160, NONE, 3, page)                    # answered, and paged by a pass begun before that
    assert shown(ctx) == [ID] and open_items(ctx.db) == []


def test_a_question_that_the_scanner_pages_on_a_host_not_read_for_five_minutes_is_not_held_back(tmp_path):
    from tests.test_piasks import NEXT_PAGE, PROSE
    far = {SID: dataclasses.replace(PROSE, host="clio", remote="clio")}
    for down, held in (({}, True), ({"clio": T0 + 100 - UNREAD_AFTER_S}, False)):
        ctx, engine = engine_of(tmp_path / str(held))
        ctx.pinative.down = down
        tick(ctx, engine, T0 + 100, unknown("remote-failed"), state=paged(1, NEXT_PAGE), state_changed=True,
             sessions=far)
        assert (open_items(ctx.db) == []) is held, down


def test_a_question_that_the_scanner_pages_of_a_session_with_no_call_is_shown_once_that_is_read(tmp_path):
    from tests.test_piasks import NEXT_PAGE
    ctx, engine = engine_of(tmp_path)
    scanned(ctx, engine, T0 + 100, NONE, 1, NEXT_PAGE, read_at=T0)
    assert open_items(ctx.db) == []
    tick(ctx, engine, T0 + 105, NONE, sessions={SID: dataclasses.replace(PI, substate=None)}, state=paged(1, NEXT_PAGE))
    assert [item["id"].split(":")[0] for item in open_items(ctx.db)] == ["chat"]  # a prose question, in its chat


@pytest.mark.parametrize("reading", [None, unknown("remote-failed"), NONE])
@pytest.mark.parametrize("far,bound", [(False, piasks.SETTLE_LOCAL_S), (True, piasks.SETTLE_REMOTE_S)])
def test_a_page_is_shown_after_its_hosts_bound_though_no_reading_settles_it(tmp_path, reading, far, bound):
    assert (piasks.SETTLE_LOCAL_S, piasks.SETTLE_REMOTE_S) == (25.0, 65.0)
    ctx, engine = engine_of(tmp_path)
    sessions = {SID: dataclasses.replace(PROSE, **({"host": "clio", "remote": "clio"} if far else {}))}
    at = T0 + 5
    while at < T0 + 5 + bound:                                       # a reader that proves nothing, or reads no more
        tick(ctx, engine, at, reading, read_at=T0, state=paged(1, NEXT_PAGE), state_changed=at == T0 + 5,
             sessions=sessions)
        assert open_items(ctx.db) == [], at
        at += 5
    tick(ctx, engine, at, reading, read_at=T0, state=paged(1, NEXT_PAGE), sessions=sessions)
    assert rows_of(ctx) == [("chat", "rest")]


@pytest.mark.parametrize("tool,codex,far,reading,waits", [
    ("codex", False, False, None, False),                            # no reader of Codex's records
    ("codex", True, False, None, True),                              # one, of hera's own Codex sessions
    ("codex", True, True, None, False),                              # and of no other host's (C8.27)
    ("pi", False, False, unknown("no-file"), False)])                # a session whose record the reader does not find
def test_a_page_waits_only_for_a_reading_that_may_come(tmp_path, tool, codex, far, reading, waits):
    ctx, engine = engine_of(tmp_path)
    if codex:
        ctx.pinative.codex = object()
    session = dataclasses.replace(PROSE, tool=tool, **({"host": "clio", "remote": "clio"} if far else {}))
    tick(ctx, engine, T0 + 5, reading, state=paged(1, NEXT_PAGE), state_changed=True, sessions={SID: session})
    assert rows_of(ctx) == ([] if waits else [("chat", "rest")])


def test_a_gateway_with_no_reader_of_the_sessions_files_shows_a_page_at_once(tmp_path):
    ctx, engine = engine_of(tmp_path)
    ctx.pinative, ctx.clock.t = None, T0 + 5
    engine.sources = listing(T0 + 5, {SID: PROSE}, state=paged(1, NEXT_PAGE), state_changed=True)
    run(engine.tick())
    assert rows_of(ctx) == [("chat", "rest")]


def test_a_call_that_no_tap_answers_is_the_row_at_once_too(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, kept())                                    # several choices: answered at the terminal
    assert state_of(ctx) == ("open", "blocking", None) and shown(ctx) == [ID]
