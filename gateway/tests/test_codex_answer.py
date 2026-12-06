"""John's answer to a Codex session's question, given in the dialog by the gateway itself (the contracts' C8.27):
the record read afresh, the terminal looked at before a key is sent, the pointer moved by arrows that are each seen
to land and never onto the client's own row, the record and the screen read again before Enter, no key after it,
and what came of it read from the call's output. The terminal is scripted, drawn as the real dialog was captured
and moved as the real one was seen to move (`tests.codexboxes`); the session's record is a real file of the
test's."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, nativecodex
from agent_inbox.executors.native import key_argv, look_argv, target_of
from agent_inbox.executors.nativecodex import outcome_of, way_of
from agent_inbox.readers.claudenative import Question
from agent_inbox.readers.codexnative import ASK_CALL, CodexAsked, CodexRecords, result_of
from agent_inbox.readers.pinative import PiNative
from agent_inbox.shape.codexask import is_question
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from tests.codexboxes import FOOT, CodexPane, dialog, screen
from tests.codexrecords import COLOUR, FIX, SIZE, ask, meta, started
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_native_answer import PANE, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work")
ID = native_id(SID, ASK_CALL + "call_q")
NAME = CODEX.tmux_session
PLAN = {"id": "plan", "header": "Plan", "question": "Which made-up plan?",
        "options": [{"label": "Careful plan", "description": "Slow."}, {"label": "Quick plan", "description": "Fast."},
                    {"label": "No plan", "description": "Stops."}]}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def made(tmp_path, question=None, *, stands=1, session=CODEX, **pane):
    """A context whose engine has made the item of the session's question, read by the real reader from the
    session's record: `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = CodexPane(tmp_path / "codex", question, **pane)
    scripted.pointer = stands
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=(),
                            codex=CodexRecords((tmp_path / "nowhere",)))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    run(ctx.pinative.refresh_local())
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    scripted.calls.clear()
    scripted.targets.clear()
    return ctx, scripted, get_item(ctx.db, ID)


def state(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why, n)


def argvs(pane):
    return [argv for argv, _ in pane.calls]


def test_the_drawing_is_the_captured_dialog_line_for_line():
    assert screen(dialog()) == FIX["screens"]["question/open"]["lines"]
    assert screen(dialog(pointer=2)) == FIX["screens"]["question/after_down_2"]["lines"]
    assert screen(dialog(pointer=3)) == FIX["screens"]["question/after_up_from_1"]["lines"]


def test_the_scripted_pane_moves_as_the_real_one_was_seen_to_move(tmp_path):
    pane = CodexPane(tmp_path)
    for key in ("Up", "Down", "Down", "Down", "Up", "Up"):
        pane.press(key)
    assert pane.rows == [3, 1, 2, 3, 2, 1]                           # the captures' own order of rows


# The whole path.

def test_a_tap_moves_the_pointer_to_its_option_and_the_sessions_record_confirms_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert is_question(item) and item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])
    status, body = answer(ctx, item, "2")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["Down", "Enter"]
    assert argvs(pane) == [look_argv(target_of(NAME)), key_argv(PANE, "Down"), look_argv(PANE), look_argv(PANE),
                           key_argv(PANE, "Enter")]                   # and no key and no look after Enter
    assert receipt(ctx) | {"at": None} == {"state": "recorded", "code": None, "text": "\u2713 Recorded", "at": None}
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 2 ")
    assert json.loads(result_of(pane.record, "call_q")) == {"answers": {"colour": {"answers": ["Green"]}}}
    assert [(one["status"], one.get("reason"), one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", None, 0, 1)]
    assert "colour" not in json.dumps(records(ctx)).lower() and "Green" not in json.dumps(records(ctx))


def test_a_pointer_that_stands_on_the_option_is_seen_to_leave_it_and_come_back_before_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    answer(ctx, item, "1")
    assert pane.keys == ["Down", "Up", "Enter"] and pane.rows == [2, 1]
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    last = made(tmp_path / "last", stands=2)
    answer(last[0], last[2], "2")
    assert last[1].keys == ["Up", "Down", "Enter"] and last[1].rows == [1, 2]  # up from the last option: never down


@pytest.mark.parametrize("stands, choice, keys", [
    (3, "1", ["Up", "Up", "Enter"]),                                 # left on the client's own row at the terminal
    (3, "2", ["Up", "Enter"]),
    (2, "1", ["Up", "Enter"]),
])
def test_the_pointer_is_brought_from_where_it_is_seen(tmp_path, stands, choice, keys):
    ctx, pane, item = made(tmp_path, stands=stands)
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"


@pytest.mark.parametrize("options", [2, 3, 5])
def test_no_arrow_ever_puts_the_pointer_on_the_clients_own_row(options):
    for stands in range(1, options + 2):
        for wanted in range(1, options + 1):
            way = way_of(stands, wanted, options)
            rows = [to for _, to in way]
            assert way and rows[-1] == wanted and all(1 <= row <= options for row in rows), (stands, wanted)
            at = stands
            for key, to in way:                                      # each arrow is one row, and never round
                assert to - at == (1 if key == "Down" else -1), (stands, wanted, way)
                at = to


def test_a_question_of_three_options_is_answered_by_its_last(tmp_path):
    ctx, pane, item = made(tmp_path, PLAN)
    answer(ctx, item, "3")
    assert pane.keys == ["Down", "Down", "Enter"] and pane.rows == [2, 3] and receipt(ctx)["state"] == "recorded"
    assert json.loads(result_of(pane.record, "call_q")) == {"answers": {"plan": {"answers": ["No plan"]}}}


# What stops it before a key.

def test_a_question_answered_at_the_terminal_first_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.choose(1)
    answer(ctx, item, "2")
    assert pane.keys == [] and argvs(pane) == []                     # not even a look
    assert receipt(ctx)["state"] == "refused" and receipt(ctx)["code"] == "changed"
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_record_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.path.unlink()
    pane.fail.add("held")
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_record")


@pytest.mark.parametrize("change, why", [
    ({"lines": list(FIX["screens"]["question/answered"]["lines"])}, "no_box"),
    ({"lines": screen(dialog(SIZE))}, "other_box"),                  # another question's dialog
    ({"lines": screen(dialog(foot=FOOT + " now"))}, "other_box"),
    ({"lines": screen(dialog(head="  Question 1/2 (2 unanswered)"))}, "other_box"),
    ({"lines": list(FIX["screens"]["question_sizes/short_12"]["lines"])}, "other_box"),
    ({"tmux_mode": "1"}, "scrolled"),
    ({"dead": "1"}, "no_terminal"),
])
def test_a_screen_that_does_not_show_the_calls_own_dialog_whole_gets_no_key(tmp_path, change, why):
    ctx, pane, item = made(tmp_path)
    for name, value in change.items():
        setattr(pane, name, value)
    answer(ctx, item, "2")
    stopped(ctx, pane, why)


def test_a_look_that_fails_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.fail.add("look")
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_terminal")


def test_an_item_that_no_longer_shows_what_the_record_asks_gets_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    other = dict(COLOUR, header="Shade")                             # the same dialog on the screen, another call
    pane.record = [meta(), started(), ask("call_q", other)]
    pane.save()
    answer(ctx, item, "2")
    stopped(ctx, pane, "changed")


# What stops it after an arrow.

def test_an_arrow_that_the_dialog_does_not_take_stops_before_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: True                                   # the dialog takes no key
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_stuck", ["Down"])


def test_an_arrow_that_is_not_seen_to_land_is_followed_by_no_other(tmp_path):
    ctx, pane, item = made(tmp_path, PLAN)
    pane.on_key = lambda key: True
    answer(ctx, item, "3")                                           # two rows away: the second arrow is never sent
    stopped(ctx, pane, "arrow_stuck", ["Down"])


def test_an_arrow_that_lands_elsewhere_stops_and_names_the_row_it_left_the_pointer_on(tmp_path):
    ctx, pane, item = made(tmp_path, PLAN)

    def twice(key):
        pane.pointer = 3                                             # seen on the third row, not the second
        return True
    pane.on_key = twice
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_moved", ["Down"], n=3)


def test_a_dialog_answered_at_the_terminal_after_the_arrow_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def then(key):
        if key == "Down":
            pane.pointer = 2
            pane.choose(2)                                           # a hand took the row at the terminal
            return True
        return False
    pane.on_key = then
    answer(ctx, item, "2")
    assert pane.keys == ["Down"]
    assert receipt(ctx)["state"] != "recorded" and "Enter" not in pane.keys


def test_a_codex_that_was_started_again_between_the_reading_and_enter_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)

    def restarted(key):
        pane.pid = "777"                                             # another process holds the record now
        return False
    pane.on_key = restarted
    answer(ctx, item, "2")
    assert pane.keys == ["Down"] and receipt(ctx)["state"] != "recorded"


def test_a_dialog_that_changed_under_the_pointer_gets_no_enter(tmp_path):
    ctx, pane, item = made(tmp_path)
    looks = []

    def look():
        looks.append(1)
        return ["0 0 " + PANE, *(screen(dialog(pointer=1)) if len(looks) > 2 else pane.shown())]
    pane.look = look                                                 # the last look shows the pointer back on row 1
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_stuck", ["Down"])


# What came of it.

def test_enter_with_no_output_in_the_record_is_uncertain(tmp_path, monkeypatch):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Enter"                         # Enter is sent, and nothing comes of it
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"]
    assert receipt(ctx)["state"] == "uncertain" and state(ctx)[0] == "uncertain"


@pytest.mark.parametrize("says", ['{"answers":{"colour":{"answers":["Blue (Recommended)"]}}}',
                                  '{"answers":{"colour":{"answers":["Green","Blue (Recommended)"]}}}',
                                  '{"answers":{"size":{"answers":["Green"]}}}', "aborted by user after 5.9s", ""])
def test_any_other_output_than_the_chosen_label_is_uncertain(tmp_path, says):
    ctx, pane, item = made(tmp_path)
    pane.says = says
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


def test_the_outcome_is_answered_only_for_this_questions_own_id_and_label():
    asked = CodexAsked(ASK_CALL + "c", None, (Question("Q?", None, (("A", None), ("B", None)), False),), ("q",))
    assert outcome_of(asked, 2, '{"answers":{"q":{"answers":["B"]}}}') == "answered"
    assert outcome_of(asked, 1, '{"answers":{"q":{"answers":["B"]}}}') == "uncertain"
    assert outcome_of(asked, 2, None) == "uncertain" and outcome_of(asked, 2, "not json") == "uncertain"
    assert nativecodex.KEYS == ("Down", "Up", "Enter")


def test_a_codex_calls_item_is_answered_in_no_session_of_another_tool(tmp_path):
    ctx, pane, item = made(tmp_path)
    for tool in ("pi", "claude"):
        ctx.catalog.listed = {SID: dataclasses.replace(CODEX, tool=tool)}
        answer(ctx, get_item(ctx.db, ID), "2")
        stopped(ctx, pane, "no_terminal")
    assert pane.calls == []


def test_a_session_of_another_host_and_one_with_no_reader_get_no_key(tmp_path):
    ctx, pane, item = made(tmp_path)
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())  # a reader with no Codex records
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_record")
