"""A page whose only claim to ask is the scanner's own note of a box makes no row (the contracts' C1.8, rule 11,
and C10.1; John's J123, J99 and J148; the coordinator's ruling of 2026-12-04): the director pages a session that
shows a question's box or an input form with a last line of its own, `(pi-ask-user's box: answer in the
session.)`, and where no item of that call stands, its session's chat was the one row for it, with no button: all
that John could do there was to mark it. Forty-six such rows in three days, of which he wrote in one. The page
joins its chat as every page does, the chat stays out of the stream, and Health names the session among its
`unread_sessions` as `dialog_unread`, from the first such page until the box is gone. One log line says what the
reader of the session's own record read then, by a code."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.asksrule import noted_box
from agent_inbox.clock import ts
from agent_inbox.currency import asks_by
from agent_inbox.health import Health
from agent_inbox.piasks import BOX_WHY
from agent_inbox.readers.pinative import NONE, unknown
from agent_inbox.shape.pages import box_noted
from agent_inbox.store import get_item, put_item
from tests import test_currency as C
from tests import test_engine_register as R
from tests.helpers import make_ctx
from tests.test_asks_decided import his_message, BOX_NOTE, page_of
from tests.test_chats_ask import BOX, CHAT, YES_NO, lifecycle, said

SESSION = R.PROSE_SESSION
FORM = {**R.PROSE_PAGE, "question": "I have asked for the lane. Nothing is switched.\n"
                                    "(Pi's input form: answer in the session.)"}
BOXED = {**R.PROSE_PAGE, "question": "Which path should the fixture store keep?\n"
                                     "Options: 1. The buffered one; 2. The synchronous one"}   # a box, and no note


def unread(fleet):
    return Health(fleet.ctx).snapshot(fleet.now)["unread_sessions"]


def waits(fleet, since):
    return [{"session_id": SESSION, "host": "hera", "cause": "dialog_unread", "since": ts(since)}]


def lines(caplog):
    events = [json.loads(record.getMessage()) for record in caplog.records]
    assert not [e for e in events if e["event"] == "engine.boxes_failed"]   # no tick's note of the boxes failed
    return [{k: v for k, v in e.items() if k != "at"} for e in events if e["event"] == "chat.box_unread"]


def failing(fleet, sources):
    """`sources` as a pass makes them that could not read the box's place, and so lists no page there."""
    def made_of(questions):
        made = sources(questions)
        failed = dataclasses.replace(made.state.pass_result, failed_locations=frozenset({BOX["where"]}))
        made.state = dataclasses.replace(made.state, pass_result=failed)
        return made
    return made_of


# The row.

@pytest.mark.parametrize("page", [BOX, FORM])
def test_a_page_under_the_scanners_note_of_a_box_joins_its_chat_and_shows_no_row(tmp_path, page):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([page])
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert said(fleet) == [page["question"]]                         # the message is the chat's all the same
    assert not [item for item in R.open_ids(fleet.ctx) if item.startswith("page:")]
    fleet.tick([page])
    fleet.tick([page], new_pass=False)
    assert C.stream_events(fleet.ctx) == []                          # never in the stream, not for one tick
    assert fleet.ctx.db.execute("SELECT count(*) FROM ha_arrivals").fetchone()[0] == 0   # and it notifies nobody


def test_the_other_closed_asks_of_a_page_show_its_chat_as_before(tmp_path):
    for n, page in enumerate((YES_NO, BOXED, R.PROSE_PAGE)):         # a yes or no, a box with no note, an open one
        fleet = R.ProseFleet(tmp_path / str(n))
        fleet.tick([page])
        assert lifecycle(fleet.ctx) == ("open", "rest", None), page
        assert unread(fleet) == []


def test_the_reply_to_a_message_of_his_own_is_shown_whatever_stands_under_it(tmp_path):
    ctx = make_ctx(tmp_path)
    page = page_of(ctx, C.GONE)
    assert asks_by(ctx, page, BOX_NOTE) == (False, "page_box_note")
    his_message(ctx, page["id"])
    assert asks_by(ctx, page, BOX_NOTE, "reply:send:s-1") == (True, "reply_to_john")
    assert asks_by(ctx, page, BOX["question"]) == (False, "page_box_note")   # a question and its options above it
    assert asks_by(ctx, page, BOXED["question"]) == (True, "page_box")


def test_a_chat_that_an_earlier_gateway_left_standing_on_such_a_page_leaves_with_no_notification(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([R.PROSE_PAGE])
    assert lifecycle(fleet.ctx) == ("open", "rest", None)
    chat = get_item(fleet.ctx.db, CHAT)
    key = fleet.ctx.db.execute("SELECT source_key FROM messages WHERE chat_id = ?", (CHAT,)).fetchone()[0]
    fleet.ctx.db.execute("UPDATE messages SET data = json_set(data, '$.text', ?) WHERE chat_id = ?",
                         (BOX["question"], CHAT))                    # as if the page it stands on were a box's
    fleet.ctx.db.commit()
    assert key.startswith("prose:") and chat["native"]["kind"] == "question"
    fleet.tick([R.PROSE_PAGE], new_pass=False)
    assert lifecycle(fleet.ctx) == ("resolved_elsewhere", None, "nothing_asked")
    assert fleet.ctx.db.execute("SELECT count(*) FROM ha_arrivals").fetchone()[0] == 0


@pytest.mark.parametrize("state, code", [("done_for_now", None), ("resolved_elsewhere", "answered_in_pane")])
def test_a_chat_out_of_the_stream_stays_as_it_left_and_its_session_is_healths(tmp_path, state, code):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([R.PROSE_PAGE])
    chat = get_item(fleet.ctx.db, CHAT)
    out = {**chat, "state": state, "stream": None,
           "reason": None if code is None else {**(chat["reason"] or {}), "code": code, "text": "x", "at": chat["since"],
                                               "by": None}}
    if state == "done_for_now":
        out["reason"] = {"code": "done_for_now", "text": "Done for now", "at": chat["since"], "by": None}
    put_item(fleet.ctx.db, out, fleet.now, fleet.ctx.tag_key)
    fleet.tick([])                                                   # the first question left the pane
    fleet.tick([BOX])
    after = get_item(fleet.ctx.db, CHAT)
    assert (after["state"], after["stream"]) == (state, None) and said(fleet)[-1] == BOX["question"]
    assert unread(fleet) == waits(fleet, fleet.now)


# Health.

def test_health_names_the_session_from_the_first_such_page_and_keeps_its_first_time(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    assert unread(fleet) == []
    fleet.tick([BOX])
    since = fleet.now
    assert unread(fleet) == waits(fleet, since)                      # at once: no minute's wait, the scanner saw it
    fleet.tick([BOX])
    fleet.tick([BOX], new_pass=False)
    assert unread(fleet) == waits(fleet, since)
    assert fleet.ctx.db.execute("SELECT COUNT(*) FROM items WHERE stream IS NOT NULL").fetchone()[0] == 0


def test_it_is_out_when_a_pass_shows_the_box_gone(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    fleet.tick([])                                                   # a pass that read the place and found no question
    assert unread(fleet) == []
    fleet.tick([BOX])                                                # and the same box asked again begins anew
    assert unread(fleet) == waits(fleet, fleet.now)


def test_it_stays_through_a_pass_that_could_not_read_the_place(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    since = fleet.now
    sources = fleet.sources
    fleet.sources = failing(fleet, sources)
    fleet.tick([])                                                   # it listed no page there because it could not look
    assert unread(fleet) == waits(fleet, since)

    def unread_state(questions):
        made = sources(questions)
        made.state = None
        return made
    fleet.sources = unread_state
    fleet.tick([])                                                   # nor does a tick that has no pass to read
    assert unread(fleet) == waits(fleet, since)
    fleet.sources = sources
    fleet.tick([])
    assert unread(fleet) == [] and len(lines(caplog)) == 1


@pytest.mark.parametrize("gone", ["question", "pending", "unlisted"])
def test_a_pass_that_could_not_read_the_place_keeps_no_session_whose_question_stands_or_that_is_listed_no_more(
        tmp_path, caplog, gone):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    fleet.sources = failing(fleet, fleet.sources)
    if gone == "question":
        noted = fleet.engine._note_questions
        fleet.engine._note_questions = lambda snap: (noted(snap), setattr(fleet.engine, "_questions_now",
                                                                         frozenset({SESSION})))
    elif gone == "pending":                                          # a reading shows a call of it pending now
        fleet.engine._pending = lambda session_id: ("page:0", fleet.now)
    else:
        fleet.sessions = {}
    fleet.tick([])
    assert unread(fleet) == [] and len(lines(caplog)) == 1


def test_it_is_out_when_the_sessions_next_page_is_another_and_that_page_is_judged_as_any(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    fleet.tick([])
    fleet.tick([R.PROSE_PAGE])                                       # it asks him an open question now
    assert unread(fleet) == [] and lifecycle(fleet.ctx) == ("open", "rest", None)


def test_another_box_in_its_place_begins_its_own_count_and_has_its_own_line(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    first = fleet.now
    fleet.tick([FORM])                                               # no clean pass between the two
    assert fleet.now > first and unread(fleet) == waits(fleet, fleet.now)
    assert [line["note"] for line in lines(caplog)] == ["box", "form"]


@pytest.mark.parametrize("change", [
    lambda chat: chat["native"].update(kind=None),                   # its newest agent message is no page now
    lambda chat: chat["native"].update(dedupe_key="0" * 64),         # or is another page than the pass lists
])
def test_it_is_out_when_the_page_is_no_longer_what_the_chat_stands_on(tmp_path, change):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    assert unread(fleet) == waits(fleet, fleet.now)
    chat = get_item(fleet.ctx.db, CHAT)
    change(chat)
    put_item(fleet.ctx.db, chat, fleet.now, fleet.ctx.tag_key)
    fleet.tick([BOX], new_pass=False)
    assert unread(fleet) == []


def test_only_a_questions_page_under_the_note_on_a_line_of_its_own_is_one(tmp_path):
    assert noted_box(BOX["question"]) == "box" and noted_box(FORM["question"]) == "form"
    assert noted_box(BOXED["question"]) is None and noted_box(None) is None and noted_box("") is None
    assert noted_box("The note said (pi-ask-user's box: answer in the session.) and the run went on.") is None
    assert noted_box("Look at the box: answer in the session.)") is None   # no note of the scanner's: no line of its own
    assert noted_box("He wrote box: answer in the session.)") is None
    made = R.prose_page_of(R.ProseFleet(tmp_path), BOX)
    assert box_noted(made) == "box" and box_noted(dataclasses.replace(made, kind="error")) is None


def test_it_is_out_when_a_question_of_the_session_stands_and_when_the_session_is_listed_no_more(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet_log = caplog.records
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    since = fleet.now
    fleet.engine._questions_now = frozenset()
    noted = fleet.engine._note_questions

    def standing(snap):
        noted(snap)
        fleet.engine._questions_now = frozenset({SESSION})           # a call's own item of the session, or a card
    fleet.engine._note_questions = standing
    fleet.tick([BOX])
    assert unread(fleet) == []
    fleet.engine._note_questions = noted
    fleet.tick([BOX])
    assert unread(fleet) == waits(fleet, fleet.now) and fleet.now > since   # and in again, from then
    fleet.sessions = {}                                              # the catalog lists the session no more
    fleet.tick([BOX])
    assert unread(fleet) == []
    assert not [record for record in fleet_log if "boxes_failed" in record.getMessage()]


def test_a_session_that_the_reader_calls_unread_already_is_named_once_by_the_readers_cause(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])

    class Reader:
        def unread_sessions(self, now):
            return [{"session_id": SESSION, "host": "hera", "cause": "unreadable", "since": fleet.now - 900}]
    fleet.ctx.pinative = Reader()
    assert unread(fleet) == [{"session_id": SESSION, "host": "hera", "cause": "unreadable",
                              "since": ts(fleet.now - 900)}]

    class Other:
        def unread_sessions(self, now):                              # another session, unread since later
            return [{"session_id": "aa-other", "host": "clio", "cause": "no_record", "since": fleet.now + 5}]
    fleet.ctx.pinative = Other()
    assert [(one["session_id"], one["cause"]) for one in unread(fleet)] == [
        (SESSION, "dialog_unread"), ("aa-other", "no_record")]       # the longest unread first


def test_it_is_nothing_but_healths_no_item_no_count_and_no_notification(tmp_path):
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    fleet.tick([BOX])
    db = fleet.ctx.db
    assert db.execute("SELECT COUNT(*) FROM items WHERE stream IS NOT NULL").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM items WHERE id LIKE 'page:%' OR id LIKE 'check:%'").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM ha_arrivals").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM push_queue").fetchone()[0] == 0


# The log's line.

def test_the_log_says_once_for_each_box_what_the_reader_read_of_the_session_by_codes_alone(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.tick([BOX])
    fleet.tick([BOX])
    fleet.tick([BOX], new_pass=False)
    assert lines(caplog) == [{"event": "chat.box_unread", "item": CHAT, "why": "not_read", "note": "box"}]
    fleet.tick([])
    fleet.tick([FORM])                                               # another box: its own line
    assert lines(caplog)[1:] == [{"event": "chat.box_unread", "item": CHAT, "why": "not_read", "note": "form"}]
    text = "\n".join(record.getMessage() for record in caplog.records)
    for word in ("fixture", "buffered", "lane", "Options", "answer in the session"):   # no word of a page
        assert word not in text
    assert "not_read" in BOX_WHY


def test_the_lines_code_is_the_readers_reading_of_that_session_at_the_time(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.ctx.pinative = type("Reader", (), {"unread_sessions": lambda self, now: []})()
    fleet.engine._read_native = lambda: None                         # the tick's readings are the test's
    fleet.engine._native = {SESSION: (unknown("no-record"), fleet.now)}
    fleet.tick([BOX])
    assert [line["why"] for line in lines(caplog)] == ["unknown.no-record"]


@pytest.mark.parametrize("after, why", [(1.0, "none"), (-1.0, "none_old")])
def test_a_reading_that_finds_no_call_is_new_or_old_by_the_pass_that_paged_the_box(tmp_path, caplog, after, why):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    fleet = R.ProseFleet(tmp_path)
    fleet.ctx.pinative = type("Reader", (), {"unread_sessions": lambda self, now: []})()
    fleet.engine._read_native = lambda: None
    fleet.minute += 1
    started = fleet.sources([BOX]).state.pass_result.started_at      # the next pass's beginning
    fleet.minute -= 1
    fleet.engine._native = {SESSION: (NONE, started + after)}
    fleet.tick([BOX])
    assert [line["why"] for line in lines(caplog)] == [why]
