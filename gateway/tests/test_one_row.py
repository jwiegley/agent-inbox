"""A question becomes visible once, as the row it will stay (John's decision of 2026-12-01, J91; the contracts'
C8.13, "Settled before it is shown"): where the director's card and a session's own call can both describe one box,
nothing of it enters the stream until the gateway knows which of the two is the row."""
import dataclasses

import pytest

from agent_inbox import piasks
from agent_inbox.readers.pinative import NONE, UNREAD_AFTER_S, unknown
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.store import events_after, get_item, open_items
from tests.helpers import router_row
from tests.test_piasks import (ASKED, ID, PI, SID, T0, card, engine_of, head, kept, paged, pending, rowed, state_of,
                               tick)

WAITS = True  # this module's subject: the waits are as the gateway has them (`conftest.settled_at_once`)
CARD = "qna:00000000cccc"
BOX = {"body": "", "question": "Which store?", "options": {"1": "SQLite", "2": "Postgres"}, "selected": 1,
       "tool": "pi", "fingerprint": "c" * 64}                        # a Pi box as the scanner reads one


def row(created=T0 + 1, **more):
    return RouterRow(**router_row(id="00000000cccc", location="local/pi-work", snapshot=BOX, created=created,
                                  identity={"session": SID, "tool": "pi"}, **more))


def shown(ctx, since=0):
    """The ids of the items that an `item` event since `since` put in the stream, in order, each once."""
    seen = [event["data"]["id"] for event in events_after(ctx.db, since, 2000)
            if event["type"] == "item" and event["data"]["stream"] is not None]
    return list(dict.fromkeys(seen))


def test_a_new_card_waits_for_a_reading_of_its_session_newer_than_itself_and_is_shown_when_none_is_pending(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0 + 5, NONE, read_at=T0, router_rows=[row()])     # read before the row was made: says nothing
    assert get_item(ctx.db, CARD) is None and open_items(ctx.db) == []
    tick(ctx, engine, T0 + 10, NONE, read_at=T0 + 10, router_rows=[row()])
    assert state_of(ctx, CARD) == ("open", "blocking", None) and shown(ctx) == [CARD]
    assert get_item(ctx.db, CARD)["rev"] == 1                        # its first version is the one that is shown


@pytest.mark.parametrize("first", [None, NONE, unknown("remote-failed")])
def test_a_card_whose_box_is_a_call_that_the_inbox_answers_is_never_in_the_stream(tmp_path, first):
    ctx, engine = engine_of(tmp_path)
    if first is not None:                                            # a tick or two before the reader has read the call
        tick(ctx, engine, T0 + 5, first, read_at=T0 if first is NONE else T0 + 5, router_rows=[row()])
        assert get_item(ctx.db, CARD) is None
    tick(ctx, engine, T0 + 10, pending(), router_rows=[row()])       # the card and the call, known in one tick
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, CARD) == ("resolved_elsewhere", None, "superseded")
    assert shown(ctx) == [ID]                                        # one row, once: the card went to the history unseen
    tick(ctx, engine, T0 + 15, pending(), router_rows=[row()])
    assert shown(ctx) == [ID] and [item["id"] for item in open_items(ctx.db)] == [ID]


@pytest.mark.parametrize("reading", [None, unknown("remote-failed"), NONE])
def test_a_card_is_shown_after_its_bound_though_no_reading_settles_it(tmp_path, reading):
    ctx, engine = engine_of(tmp_path)
    at = T0 + 5
    while at < T0 + 5 + piasks.SETTLE_LOCAL_S:                       # a reader that proves nothing, or reads no more
        tick(ctx, engine, at, reading, read_at=T0, router_rows=[row()])
        assert get_item(ctx.db, CARD) is None, at
        at += 5
    tick(ctx, engine, at, reading, read_at=T0, router_rows=[row()])
    assert state_of(ctx, CARD) == ("open", "blocking", None)


def test_a_remote_sessions_card_is_given_its_hosts_longer_round(tmp_path):
    assert (piasks.SETTLE_LOCAL_S, piasks.SETTLE_REMOTE_S) == (25.0, 65.0)
    ctx, engine = engine_of(tmp_path)
    far = {SID: dataclasses.replace(PI, host="clio", remote="clio")}
    tick(ctx, engine, T0 + 5, None, router_rows=[row()], sessions=far)
    tick(ctx, engine, T0 + 5 + piasks.SETTLE_LOCAL_S, None, router_rows=[row()], sessions=far)
    assert get_item(ctx.db, CARD) is None


def test_a_host_that_the_reader_has_not_read_for_five_minutes_holds_none_of_its_cards_back(tmp_path):
    # The coordinator's condition on J91: a reader that is failing for a host, Health's `pi-unread-<host>` state,
    # will claim none of that host's boxes, so a card of it is shown at this gateway's first sight of it.
    assert UNREAD_AFTER_S == 300.0
    far = {SID: dataclasses.replace(PI, host="clio", remote="clio")}
    ctx, engine = engine_of(tmp_path)
    ctx.pinative.down = {"clio": T0 + 5 - UNREAD_AFTER_S}
    tick(ctx, engine, T0 + 5, unknown("remote-failed"), router_rows=[row()], sessions=far)
    assert state_of(ctx, CARD) == ("open", "blocking", None) and shown(ctx) == [CARD]
    ctx2, engine2 = engine_of(tmp_path / "two")                      # failing, and not yet for that long: its bound
    ctx2.pinative.down = {"clio": T0 + 5 - UNREAD_AFTER_S + 30}
    tick(ctx2, engine2, T0 + 5, unknown("remote-failed"), router_rows=[row()], sessions=far)
    assert get_item(ctx2.db, CARD) is None
    tick(ctx2, engine2, T0 + 40, unknown("remote-failed"), router_rows=[row()], sessions=far)
    assert state_of(ctx2, CARD) == ("open", "blocking", None)        # five minutes of it now, before the bound's 65 s
    ctx3, engine3 = engine_of(tmp_path / "three")                    # another host's failure says nothing of this one
    ctx3.pinative.down = {"andoria-08": T0 - 3600}
    tick(ctx3, engine3, T0 + 5, None, router_rows=[row()], sessions=far)
    assert get_item(ctx3.db, CARD) is None


def test_a_card_of_a_session_that_no_reader_reads_is_shown_at_once(tmp_path):
    ctx, engine = engine_of(tmp_path)
    codex = {SID: dataclasses.replace(PI, tool="codex")}
    tick(ctx, engine, T0 + 5, None, router_rows=[row()], sessions=codex)
    assert state_of(ctx, CARD) == ("open", "blocking", None)
    ctx2, engine2 = engine_of(tmp_path / "two")
    ctx2.pinative = None                                             # a gateway with no reader of the sessions' files
    tick_no_reader(ctx2, engine2, T0 + 5, router_rows=[row()])
    assert state_of(ctx2, CARD) == ("open", "blocking", None)
    ctx3, engine3 = engine_of(tmp_path / "three")
    tick(ctx3, engine3, T0 + 5, None, router_rows=[row()], sessions={})  # a session that the catalog does not list
    assert state_of(ctx3, CARD) == ("open", "blocking", None)
    ctx4, engine4 = engine_of(tmp_path / "four")                     # a session whose record the reader does not find
    tick(ctx4, engine4, T0 + 5, unknown("no-file"), router_rows=[row()])
    assert state_of(ctx4, CARD) == ("open", "blocking", None)


def tick_no_reader(ctx, engine, at, **more):
    from tests.test_piasks import listing, run
    ctx.clock.t = at
    engine.sources = listing(at, **more)
    run(engine.tick())


def test_a_card_that_is_shown_and_can_be_answered_keeps_the_row_when_the_call_is_read_later(tmp_path):
    ctx, engine = engine_of(tmp_path)
    rowed(ctx)                                                       # shown first, and a tap answers it
    since = head(ctx)
    for dt in (0, 5, 10):
        tick(ctx, engine, T0 + dt, pending())                        # the call's own item would be answerable too
    assert state_of(ctx, "qna:00000000aaaa") == ("open", "blocking", None)
    assert get_item(ctx.db, ID) is None and shown(ctx, since) == []  # no second row, and nothing that replaces the first


def test_a_card_that_is_shown_and_cannot_be_answered_still_gives_way_to_a_call_that_can(tmp_path):
    ctx, engine = engine_of(tmp_path)
    card(ctx)                                                        # no router is approved: nothing answers it
    tick(ctx, engine, T0, pending())
    assert state_of(ctx) == ("open", "blocking", None)
    assert state_of(ctx, "qna:00000000aaaa") == ("resolved_elsewhere", None, "superseded")


def test_a_call_that_no_tap_answers_waits_for_the_scanners_next_pass_and_is_shown_if_no_card_takes_the_box(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, kept())                                    # several choices: answered at the terminal
    tick(ctx, engine, T0 + 5, kept())
    assert get_item(ctx.db, ID) is None and open_items(ctx.db) == []
    tick(ctx, engine, T0 + 100, kept(), state=paged(1), state_changed=True)  # a pass begun after the call was first read
    assert state_of(ctx) == ("open", "blocking", None) and shown(ctx) == [ID]


def test_a_call_that_no_tap_answers_is_never_shown_where_a_card_that_one_does_takes_the_box(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, kept())
    assert get_item(ctx.db, ID) is None
    rowed(ctx, since_now := "qna:00000000aaaa")
    tick(ctx, engine, T0 + 5, kept())
    tick(ctx, engine, T0 + 100, kept(), state=paged(1), state_changed=True)
    assert get_item(ctx.db, ID) is None and state_of(ctx, since_now) == ("open", "blocking", None)


def test_a_call_that_no_tap_answers_is_shown_after_its_bound_though_no_pass_comes(tmp_path):
    ctx, engine = engine_of(tmp_path)
    at = T0
    while at < T0 + piasks.SETTLE_PASS_S:
        tick(ctx, engine, at, kept())
        assert get_item(ctx.db, ID) is None, at
        at += 15
    tick(ctx, engine, at, kept())
    assert state_of(ctx) == ("open", "blocking", None)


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


# An answered question does not come back (John's J90; the coordinator's ruling of 2026-12-02 on J111). Three cards
# reached John on 2026-12-02 that were the router's late copies of his own sessions' `AskUserQuestion` calls, each
# already answered: the row was made 10 to 66 s after the call opened, the card was held back for its bound, and
# by the time the gateway decided the call was pending no more, so nothing claimed the card and it was shown. A
# card whose row was made while a call's item of its session stood is that call's copy, and is never shown.

from agent_inbox.lifecycle import close as close_item  # noqa: E402
from agent_inbox.store import put_item  # noqa: E402
from tests import test_claudeasks as claude  # noqa: E402

COPY = "qna:00000000dddd"
DIALOG = {"body": "", "question": "Which store?", "options": {"1": "SQLite", "2": "Postgres"}, "selected": 1,
          "tool": "claude", "fingerprint": "d" * 64}                 # the same dialog as the scanner reads it
OPENED = T0                                                          # the call's own item is first read at T0


def copy_row(created, snapshot=DIALOG, **more):
    return RouterRow(**router_row(id="00000000dddd", location="local/claude-work", snapshot=snapshot,
                                  created=created, identity={"session": SID, "tool": "claude"}, **more))


def asked_and_read(tmp_path, sessions=None):
    """A Claude session whose `AskUserQuestion` call the gateway has read and shown: its engine."""
    ctx, engine = claude.engine_of(tmp_path)
    more = {} if sessions is None else {"sessions": sessions}
    claude.step(ctx, engine, OPENED, claude.pending(), **more)
    assert state_of(ctx, claude.ID) == ("open", "blocking", None)
    return ctx, engine, more


def until(ctx, engine, start, end, reading, rows, more, every=5):
    """A tick every `every` seconds from `start` to `end`, both among them."""
    at = start
    while at <= end:
        claude.step(ctx, engine, at, reading, router_rows=rows, **more)
        at += every


def test_a_card_made_while_its_call_stood_is_not_shown_once_the_call_was_answered_at_the_terminal(tmp_path):
    # hera, 13:04 PST: the call opened, its row was made 25 s later, John answered at the terminal 14 s after that,
    # and the card was shown 21 s after his answer.
    ctx, engine, more = asked_and_read(tmp_path)
    rows = [copy_row(OPENED + 25)]
    until(ctx, engine, OPENED + 30, OPENED + 35, claude.pending(), rows, more)   # seen, and held back
    assert get_item(ctx.db, COPY) is None
    until(ctx, engine, OPENED + 40, OPENED + 30 + piasks.SETTLE_LOCAL_S + 10, NONE, rows, more)   # answered at :39
    assert state_of(ctx, claude.ID) == ("resolved_elsewhere", None, "answered_in_pane")
    assert state_of(ctx, COPY) == ("resolved_elsewhere", None, "superseded")
    assert shown(ctx) == [claude.ID]                                 # the question was in the stream once, as its call


def test_a_card_made_while_its_call_stood_is_not_shown_once_the_inbox_itself_answered_the_call(tmp_path):
    # delphi, 09:21 PST: John answered from the app; 26 s later the card of the same question was shown.
    far = {SID: dataclasses.replace(claude.CLAUDE, host="clio", remote="clio")}
    ctx, engine, more = asked_and_read(tmp_path, far)
    rows = [copy_row(OPENED + 10)]
    until(ctx, engine, OPENED + 45, OPENED + 70, claude.pending(), rows, more)
    assert get_item(ctx.db, COPY) is None
    answered = close_item(get_item(ctx.db, claude.ID), "answered", "answered", OPENED + 82, ctx.cfg.tz, key="1", secs=3)
    put_item(ctx.db, answered, OPENED + 82, ctx.tag_key)             # the gateway typed his answer into the box
    until(ctx, engine, OPENED + 85, OPENED + 45 + piasks.SETTLE_REMOTE_S + 10, NONE, rows, more)
    assert state_of(ctx, COPY) == ("resolved_elsewhere", None, "superseded") and shown(ctx) == [claude.ID]


def test_a_card_made_after_its_sessions_call_was_answered_is_a_new_question_and_is_shown(tmp_path):
    ctx, engine, more = asked_and_read(tmp_path)
    until(ctx, engine, OPENED + 5, OPENED + 10, NONE, [], more)      # answered at the terminal
    assert state_of(ctx, claude.ID)[0] == "resolved_elsewhere"
    rows = [copy_row(OPENED + 20)]                                   # a row made after that: another box
    until(ctx, engine, OPENED + 25, OPENED + 25 + piasks.SETTLE_LOCAL_S + 5, NONE, rows, more)
    assert state_of(ctx, COPY) == ("open", "blocking", None) and shown(ctx) == [claude.ID, COPY]


@pytest.mark.parametrize("snapshot", [
    {**DIALOG, "options": {"1": "SQLite", "2": "Postgres", "3": "Neither"}},      # another count of options
])
def test_a_card_that_does_not_match_the_call_is_a_new_question_and_is_shown(tmp_path, snapshot):
    ctx, engine, more = asked_and_read(tmp_path)
    rows = [copy_row(OPENED + 25, snapshot)]
    until(ctx, engine, OPENED + 30, OPENED + 35, claude.pending(), rows, more)
    until(ctx, engine, OPENED + 40, OPENED + 30 + piasks.SETTLE_LOCAL_S + 10, NONE, rows, more)
    assert state_of(ctx, COPY) == ("open", "blocking", None)


def test_a_card_whose_question_index_is_another_is_a_new_question_and_is_shown(tmp_path):
    ctx, engine, more = asked_and_read(tmp_path)
    stored = get_item(ctx.db, claude.ID)                             # the call's item shows its second question
    put_item(ctx.db, {**stored, "native": {**stored["native"], "question_index": 1}}, OPENED + 1, ctx.tag_key)
    until(ctx, engine, OPENED + 5, OPENED + 10, NONE, [], more)      # and is answered at the terminal
    put_item(ctx.db, {**get_item(ctx.db, claude.ID), "native": {**stored["native"], "question_index": 1}},
             OPENED + 11, ctx.tag_key)
    rows = [copy_row(OPENED + 4)]                                    # a row made while it stood, of no step known
    until(ctx, engine, OPENED + 15, OPENED + 15 + piasks.SETTLE_LOCAL_S + 5, NONE, rows, more)
    assert state_of(ctx, COPY) == ("open", "blocking", None)


@pytest.mark.parametrize("state,stream", [("refused", "blocking"), ("uncertain", "blocking"), ("delivering", None),
                                          ("undelivered", None)])
def test_a_card_stays_hidden_while_the_calls_item_or_its_notice_still_speaks_for_the_question(tmp_path, state, stream):
    # The call's own item is refused or uncertain in its run, or John's answer to it is kept or was not delivered:
    # the question is that item's to show, and the card of the same box is its copy.
    ctx, engine, more = asked_and_read(tmp_path)
    stored = get_item(ctx.db, claude.ID)
    put_item(ctx.db, {**stored, "state": state, "stream": stream}, OPENED + 20, ctx.tag_key)
    rows = [copy_row(OPENED + 25)]
    # with no reading at all the card waits its bound, and then its join's: it is judged after both
    until(ctx, engine, OPENED + 30, OPENED + 30 + 2 * piasks.SETTLE_LOCAL_S + 5, None, rows, more)
    assert state_of(ctx, COPY) == ("resolved_elsewhere", None, "superseded") and COPY not in shown(ctx)


def test_a_form_steps_row_is_its_calls_copy_only_at_the_step_that_the_item_shows(tmp_path):
    # A call of several questions has a row of the router's for each step (C8.18). With no join a card names no
    # step, the index 0: the row of the step that the item shows at that index is its copy. Any other step's is
    # shown as before (the test of another question's index, above).
    ctx, engine, more = asked_and_read(tmp_path)
    stored = get_item(ctx.db, claude.ID)
    form = {**stored, "form": {"step": 1, "steps": 3, "review": False},
            "native": {**stored["native"], "question_index": 0}}
    put_item(ctx.db, form, OPENED + 1, ctx.tag_key)                  # the item of a form, at its first step
    answered = close_item(form, "resolved_elsewhere", "answered_in_pane", OPENED + 12, ctx.cfg.tz, variant=1, key="1")
    put_item(ctx.db, answered, OPENED + 12, ctx.tag_key)             # answered at the terminal
    rows = [copy_row(OPENED + 4)]                                    # the first step's row, made while it stood
    until(ctx, engine, OPENED + 15, OPENED + 15 + piasks.SETTLE_LOCAL_S + 5, NONE, rows, more)
    assert state_of(ctx, COPY) == ("resolved_elsewhere", None, "superseded") and COPY not in shown(ctx)


def test_a_calls_item_that_gave_way_to_a_card_hides_no_card(tmp_path):
    # The call's item closed `superseded`: a card was the row of its box. It no longer speaks for the question,
    # so a card of that box is shown as before, or the question would be in neither row.
    ctx, engine, more = asked_and_read(tmp_path)
    gave_way = close_item(get_item(ctx.db, claude.ID), "resolved_elsewhere", "superseded", OPENED + 30, ctx.cfg.tz)
    put_item(ctx.db, gave_way, OPENED + 30, ctx.tag_key)
    rows = [copy_row(OPENED + 25)]
    until(ctx, engine, OPENED + 35, OPENED + 35 + 2 * piasks.SETTLE_LOCAL_S + 5, None, rows, more)
    assert state_of(ctx, COPY) == ("open", "blocking", None)
