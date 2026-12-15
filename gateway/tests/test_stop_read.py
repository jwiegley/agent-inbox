"""What a stopped answer's line of the log says of the last look it had (the contracts' C8.15; CC-191): `read`, the
reader's verdict of that look, a word of a fixed set; `cols` and `rows`; `step`, a form's question; and `blind`,
whether the stop was the record's and not the screen's. John's form of 2026-12-15 stopped `digit_typed` and then
`other_box` twenty times, and neither line said whether a frame stood unread on the screen, showed other options,
or was gone, nor which question the stop was at; its cause stayed unknown. Each word is reached here from a real
screen of a Pi with pi-ask-user (the fixtures of `tests/test_pibox_filter.py`, `test_pibox_comment.py` and
`test_pibox_tall.py`), but for `pointer`, a real screen with its pointer taken out, and `typed`, Claude Code's own.

And the log's rule for those fields: each takes values of one kind, and a text under such a name is written by
its length and SHA-256, whatever its shape."""
import dataclasses
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from agent_inbox import logrule
from agent_inbox.executors import native, nativeform, pibox
from agent_inbox.logrule import HELD, READS, log_event, safe_value, setup_logging
from agent_inbox.readers.pinative import _call
from agent_inbox.store import get_item
from tests.helpers import events
from tests.piboxes import ARROW
from agent_inbox.formsteps import Progress, read_forms
from agent_inbox.readers import pinative
from agent_inbox.redelivery import DELAYS_S
from tests.test_form_answer import PI_ID, made_pi, tap
from tests.test_form_submit import RECORDED, SENDING, entered, receipts, said, submit, turn
from tests.test_pinative import lines as pi_lines
from tests.test_native_answer import OPTIONS, answer, made
from tests.test_pinative import batch_result, chosen
from tests.test_typed_answer import ID as CLAUDE_ITEM
from tests.test_typed_answer import made as made_claude

pytestmark = pytest.mark.usefixtures("no_waits")
FIXTURES = Path(__file__).parent / "fixtures"
REAL = {name: json.loads((FIXTURES / f"pi_{name}_box.json").read_text()) for name in ("filter", "comment", "tall")}
CALLS = {name: {key: _call("call_r", None, arguments) for key, arguments in one["asked"].items()}
         for name, one in REAL.items()}
ONE, FOUR, TALL = CALLS["filter"]["one"], CALLS["comment"]["four"], CALLS["tall"]["tall"]
LISTED, BATCH = CALLS["filter"]["listed"], CALLS["tall"]["batch"]


def real(fixture, name):
    return [line.rstrip() for line in REAL[fixture]["runs"][name]["screen"]]


def look_of(fixture, name, flags="0 0 %7"):
    """The capture as a look gives it: tmux's flags of the pane on a first line, then the pane's lines."""
    return [flags, *REAL[fixture]["runs"][name]["screen"]]


def stopped_lines(caplog):
    return [one for one in events(caplog) if one["event"] == "native.stopped"]


# The words, each from a screen.

@pytest.mark.parametrize("fixture,name,asked,word", [
    ("filter", "wide", ONE, "fits"),
    ("filter", "wide-unmatched", ONE, "filter"),                     # text in the filter, the list emptied
    ("filter", "wide-some", ONE, "filter"),
    ("filter", "wide", CALLS["filter"]["neither"], "question"),      # another question's box
    ("filter", "wide", dataclasses.replace(ONE, options=ONE.options[:2]), "options"),
    ("filter", "wrapped-ticked", ONE, "comment"),
    ("comment", "opens", FOUR, "unseen"),                            # a window that hides the comment's row
    ("tall", "editor", TALL, "editor"),                              # the editor of a typed answer
    ("comment", "comment-editor", FOUR, "unread_frame"),             # the comment's editor: a frame, and not read
    ("tall", "cut-12", TALL, "unread_frame"),                        # a frame cut off inside its list
    ("filter", "page", ONE, "unread_frame"),                         # a batch's page, read as one question's
    ("tall", "form", TALL, "no_frame"),                              # Pi's own input form: no frame at all
])
def test_the_verdict_of_a_real_screen_of_one_question(fixture, name, asked, word):
    assert native._pi_read(real(fixture, name), asked) == word and word in READS
    terminal = SimpleNamespace(last=look_of(fixture, name))
    said = native.looked(terminal, lambda lines: native._pi_read(lines, asked))
    cols, rows = REAL[fixture]["runs"][name]["size"]
    assert said == {"read": word, "cols": cols if word != "no_frame" else None, "rows": rows}


def test_a_box_whose_pointer_is_on_no_row_is_told_so():
    lines = [line.replace(f"{ARROW} 1.", "  1.") for line in real("filter", "wide")]
    assert lines != real("filter", "wide") and native._pi_read(lines, ONE) == "pointer"


@pytest.mark.parametrize("name,asked,step,word", [
    ("page", LISTED, 0, "unseen"), ("page-digit-3", LISTED, 0, "fits"), ("page-unmatched", LISTED, 0, "filter"),
    ("page-2", LISTED, 1, "fits"), ("page-2-digit-4", LISTED, 1, "filter"),
    ("page-2", LISTED, 0, "other_page"), ("page", LISTED, 2, "other_page"), ("page", LISTED, 3, "other_page"),
    ("page", dataclasses.replace(LISTED, batch=LISTED.batch[:2]), 0, "question"),   # a batch of another count
    ("wide", LISTED, 0, "unread_frame"),                             # the frame of one question, where a batch is meant
])
def test_the_verdict_of_a_real_page_of_a_batch_at_a_step(name, asked, step, word):
    assert nativeform._pi_read(real("filter", name), asked, step) == word and word in READS


@pytest.mark.parametrize("name,step,word", [
    ("batch-review", 2, "review"), ("batch-review", 0, "review"),    # at its review, whatever step was meant
    ("batch-page-2", 1, "fits"), ("batch-page-2", 0, "other_page"), ("batch", 0, "fits"),
    ("form", 0, "no_frame"), ("editor", 0, "unread_frame"),
])
def test_the_verdict_of_a_real_batchs_review_and_pages(name, step, word):
    assert nativeform._pi_read(real("tall", name), BATCH, step) == word


def test_a_look_that_failed_a_dead_pane_and_a_pane_scrolled_back_are_told_without_reading():
    def word(lines):
        raise AssertionError("not read")
    assert native.looked(SimpleNamespace(last=None), word) == {"read": "no_look", "cols": None, "rows": None}
    dead = SimpleNamespace(last=look_of("filter", "wide", "0 1 %7"))
    assert native.looked(dead, word) == {"read": "no_look", "cols": None, "rows": None}
    scrolled = SimpleNamespace(last=look_of("filter", "wide", "1 0 %7"))
    assert native.looked(scrolled, word) == {"read": "scrolled", "cols": 108, "rows": 87}


def test_a_verdict_is_a_word_of_the_set_or_nothing_and_a_reader_that_fails_costs_nothing(caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    terminal = SimpleNamespace(last=look_of("filter", "wide"))
    assert native.looked(terminal, lambda lines: lines[5])["read"] is None       # a line of the screen: never
    assert native.looked(terminal, lambda lines: "hello")["read"] is None        # nor a word of no set
    assert native.looked(terminal, None) == {"read": None, "cols": 108, "rows": 87}   # no call to read it by

    def broken(lines):
        raise ValueError("Which fixture store shall the notes go to?")
    assert native.looked(terminal, broken) == {"read": None, "cols": None, "rows": 87}
    assert [(one["event"], one["error"]) for one in events(caplog)] == [("native.read_unsaid", "valueerror")]
    assert "fixture store" not in caplog.text


def test_the_frames_width_is_its_top_lines_cells():
    for fixture, name in (("filter", "wide"), ("filter", "wrapped"), ("filter", "narrow"), ("filter", "page"),
                          ("filter", "cells"), ("tall", "cut-12"), ("tall", "batch-review")):
        assert pibox.frame_width(real(fixture, name)) == REAL[fixture]["runs"][name]["size"][0], name
    assert pibox.frame_width(real("tall", "form")) is None and pibox.frame_width([]) is None
    assert pibox.frame_width(["> " + real("filter", "wide")[-10]]) is None       # no frame begins that line


# The line of a stop.

def test_a_stop_at_the_first_look_says_what_the_look_showed(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path, width=108, comment=False)
    pane.query = "none-of-these"
    answer(ctx, item, "2")
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["read"], line["cols"], line["rows"], line["step"], line["blind"]) == (
        "typed_into", "filter", 108, len(pane.shown()), None, False)
    assert (line["digits"], line["arrows"], line["erased"], line["cleared"]) == (0, 0, 0, None)   # no Backspace


@pytest.mark.parametrize("how,cause,read", [
    ({"open": False}, "no_box", "no_frame"), ({"mode": "1"}, "scrolled", "scrolled"),
    ({"dead": "1"}, "no_terminal", "no_look"), ({"fail": {"look"}}, "no_terminal", "no_look"),
    ({"question": "Which engine shall it use?"}, "other_box", "question"),
    ({"options": OPTIONS[:2]}, "other_box", "options"),
    ({"drawn": {"comment": True}}, "typed_into", "comment"),
    ({"drawn": {"title": "ask_user 1/2"}}, "no_box", "unread_frame"),   # a frame of the tool's that is not read
    ({"drawn": {"indent": "   "}}, "no_box", "no_frame"),          # an overlay's box begins no line: no frame
])
def test_the_line_of_a_stop_tells_apart_what_one_cause_covers(tmp_path, caplog, how, cause, read):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)
    for name, value in how.items():
        setattr(pane, name, value)
    answer(ctx, item, "2")
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["read"], line["blind"], line["step"]) == (cause, read, False, None)
    assert safe_value(line["read"]) and not isinstance(line["read"], dict)


def test_a_stop_at_the_record_read_again_before_enter_is_blind_and_the_screen_fitted(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)

    def answered_elsewhere(key):                                     # the record holds a result once the digit went,
        if key == "2":                                               # and the box stands on the screen all the same
            pane.entries.append(chosen("call_1", "SQLite"))
            pane.save()
    pane.on_key = answered_elsewhere
    answer(ctx, item, "2")
    assert pane.keys == ["2"]
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["read"], line["blind"], line["digits"]) == ("digit_typed", "fits", True, 1)


def test_a_digit_that_left_the_box_unread_is_not_blind_and_says_what_stood_there(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)

    def gone(key):
        if key == "2":
            pane.open = False
    pane.on_key = gone
    answer(ctx, item, "2")
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["read"], line["blind"], line["digits"]) == ("digit_typed", "no_frame", False, 1)


# The Backspace that takes a digit back: counted, and looked at once.

def test_a_digit_taken_back_is_counted_and_the_look_after_it_says_the_filter_is_empty(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)

    def swap(key):                                                   # between the look and the key: a box of two
        if key == "3":
            pane.options = OPTIONS[:2]
    pane.on_key = swap
    answer(ctx, item, "3")
    assert pane.keys == ["3", "BSpace"] and pane.query == ""
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["digits"], line["erased"], line["cleared"], line["blind"]) == (
        "digit_typed", 1, 1, True, False)
    assert line["read"] == "options"                                 # what stood there after it: a box of two


def test_a_space_typed_after_the_digit_is_what_the_backspace_takes_and_the_look_after_it_says_so(tmp_path, caplog):
    # The review's case: the gateway's digit lands as text and a hand's Space follows within the settle. The
    # filter's line shows the digit alone, since a line's end shows no space; the Backspace takes the space, and
    # the digit stays. ONE look says so; no second Backspace follows, whatever it shows.
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)
    pressed = pane.press

    def press(key):
        if key == "3":
            pane.options = OPTIONS[:2]
        pressed(key)
        if key == "3":
            pane.query += " "                                        # the hand's Space, before the gateway's look
    pane.press = press
    answer(ctx, item, "3")
    assert pane.keys == ["3", "BSpace"] and pane.query == "3"        # one Backspace, and the digit is there still
    looks = [call for call, _ in pane.calls if call[2] == "display-message"]
    assert len(looks) == 3 and pane.calls[-1][0][2] == "display-message"
    assert native._filter_of(pane.look()) == "3"
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["digits"], line["erased"], line["cleared"], line["read"]) == (
        "digit_typed", 1, 1, False, "filter")


def test_a_look_after_the_backspace_that_fails_is_not_a_filter_seen_empty(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane, item = made(tmp_path)

    def swap(key):
        if key == "3":
            pane.options = OPTIONS[:2]
        if key == "BSpace":
            pane.fail = {"look"}
    pane.on_key = swap
    answer(ctx, item, "3")
    (line,) = stopped_lines(caplog)
    assert pane.keys == ["3", "BSpace"] and (line["erased"], line["cleared"], line["read"]) == (1, False, "no_look")


THREE = [{"question": "Which colour for the self-test?", "options": [{"title": "Red"}, {"title": "Green"},
                                                                    {"title": "Blue"}]},
         {"question": "Which size for the self-test?", "options": [{"title": "Small"}, {"title": "Middling"},
                                                                  {"title": "Large"}]},
         {"question": "Which day for the self-test?", "options": [{"title": "Today"}, {"title": "Tomorrow"}]}]


def test_a_digit_taken_back_in_the_middle_of_a_whole_form_is_gone_on_from_and_nothing_is_typed_twice(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane = made_pi(tmp_path, questions=THREE)
    assert len(get_item(ctx.db, PI_ID)["form"]["questions"]) == 3

    def fewer(key):                                                  # at the second question's digit its page
        if key == "3" and pane.page == 1:                            # shows two options: the digit is typed text
            pane.questions[1] = {**THREE[1], "options": THREE[1]["options"][:2]}
    pane.on_key = fewer
    assert submit(ctx, PI_ID, [{"choice": "2"}, {"choice": "3"}, {"choice": "1"}])[0] == 202
    # The first question entered and proved; at the second the digit, seen as the filter's whole text, taken back.
    assert pane.keys == ["2", "Enter", "3", "BSpace"] and pane.query == "" and pane.page == 1
    assert said(ctx)[:2] == ("retrying", "digit_typed")
    assert read_forms(ctx.db)[PI_ID] == Progress(2, ("Green", None, None))       # the first answer is kept
    assert receipts(ctx, PI_ID)[1:3] == [SENDING, entered(1, 3)]
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["step"], line["digits"], line["erased"], line["cleared"], line["blind"]) == (
        "digit_typed", 2, 1, 1, True, False)
    assert line["read"] == "options"                                 # the page of two, which is not the call's of three

    pane.questions[1], pane.on_key = THREE[1], None                  # the page as the call has it, at the next try
    assert turn(ctx, DELAYS_S[0]) == [PI_ID]
    # It goes on from the second question: no answer typed twice, the third proved by 2 and then 1, the review.
    assert pane.keys == ["2", "Enter", "3", "BSpace", "3", "Enter", "2", "1", "Enter", "Enter"] and not pane.open
    assert said(ctx) == RECORDED and len(stopped_lines(caplog)) == 1
    assert pinative.batch_result_of(pi_lines(*pane.entries), "call_1") == {
        "answers": (("Green",), ("Large",), ("Today",)), "typed": (None, None, None), "cancelled": False}
    assert get_item(ctx.db, PI_ID)["state"] == "answered"


def test_a_forms_stop_names_its_step_and_what_that_steps_look_showed(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane = made_pi(tmp_path)
    assert tap(ctx, "2", PI_ID) == 202 and stopped_lines(caplog) == []       # the first question: chosen
    pane.query = "zzqx"                                              # the second page, text in its filter
    assert tap(ctx, "1", PI_ID) == 202
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["step"], line["read"], line["cols"], line["blind"]) == (
        "typed_into", 2, "filter", 120, False)
    assert (line["digits"], line["arrows"]) == (0, 0)                # the counts of that step's terminal alone


def test_a_forms_stop_at_the_record_is_blind_and_names_its_step(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane = made_pi(tmp_path)

    def cancelled_elsewhere(key):
        if key == "2":
            pane.entries.append(batch_result("call_1", (("Green",), ("Small",)), cancelled=True))
            pane.save()
    pane.on_key = cancelled_elsewhere
    assert tap(ctx, "2", PI_ID) == 202 and pane.keys == ["2"]
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["step"], line["read"], line["blind"], line["digits"]) == (
        "digit_typed", 1, "fits", True, 1)


def test_a_forms_stop_on_another_page_and_at_its_review(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane = made_pi(tmp_path)

    def turned(key):                                                 # answered at the terminal under the digit
        if key == "3":
            pane.pick(1)
    pane.on_key = turned
    assert tap(ctx, "3", PI_ID) == 202
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["step"], line["read"]) == ("digit_typed", 1, "other_page")


def test_a_claude_dialogs_stop_says_typed(tmp_path, caplog):
    caplog.set_level("INFO", logger="agent_inbox")
    ctx, pane = made_claude(tmp_path)
    pane.typed = "left here"
    assert answer(ctx, get_item(ctx.db, CLAUDE_ITEM), "2")[0] == 202
    (line,) = stopped_lines(caplog)
    assert (line["cause"], line["read"], line["cols"], line["step"], line["blind"]) == (
        "typed_into", "typed", None, None, False)
    assert "left" not in json.dumps(line)


# The log's rule.

def test_every_word_of_the_set_is_a_code_and_the_set_is_what_the_readers_say():
    assert all(safe_value(word) and logrule._CODE.fullmatch(word) for word in READS) and len(READS) == 15
    assert {"filter", "question", "options", "comment", "pointer", pibox.UNSEEN} < READS     # `pibox.fits`
    assert {"question", "options", "typed", "pointer"} < READS                                # `claudebox.fits`
    assert set(HELD) == {"read", "step", "cols", "rows", "blind", "erased", "cleared"}


def logged(tmp_path, **fields):
    setup_logging(tmp_path / "gateway.log")
    log_event("native.stopped", **fields)
    raw = (tmp_path / "gateway.log").read_text().splitlines()[-1]
    return json.loads(raw), raw


def test_the_fields_of_a_stop_are_logged_as_they_stand(tmp_path):
    line, _ = logged(tmp_path, read="options", step=2, cols=108, rows=87, blind=True, erased=1, cleared=False)
    assert (line["read"], line["step"], line["cols"], line["rows"], line["blind"]) == ("options", 2, 108, 87, True)
    assert (line["erased"], line["cleared"]) == (1, False)
    line, _ = logged(tmp_path, read=None, step=None, cols=None, rows=None, blind=False, erased=0, cleared=None)
    assert (line["read"], line["step"], line["cols"], line["rows"], line["blind"]) == (None, None, None, None, False)
    assert (line["erased"], line["cleared"]) == (0, None)
    for word in READS:
        assert logged(tmp_path, read=word)[0]["read"] == word


@pytest.mark.parametrize("name,value", [
    ("read", "hello"), ("read", "sqlite"), ("read", "Which store shall the index use?"), ("read", "typed_into"),
    ("read", "other_box"), ("read", 3), ("read", True), ("read", ["options"]),
    ("cols", "108"), ("cols", "wide"), ("cols", -1), ("cols", 100000), ("cols", True), ("cols", 80.0),
    ("rows", "postgres"), ("rows", "24"), ("step", "two"), ("step", "neither"), ("step", False),
    ("blind", "yes"), ("blind", 1), ("blind", "keep"), ("blind", 0),
    ("erased", "one"), ("erased", "1"), ("erased", -1), ("erased", True), ("cleared", "yes"), ("cleared", 1),
    ("cleared", "green"),
], ids=repr)
def test_a_text_under_a_stops_field_is_never_logged_as_it_stands(tmp_path, name, value):
    # A session's word may have a code's shape (`sqlite`), which the rule lets by under any other name: under
    # these it is held to the field's own kind.
    line, raw = logged(tmp_path, **{name: value})
    text = value if isinstance(value, str) else str(value)
    assert line[name] == {"len": len(text), "sha256": hashlib.sha256(text.encode()).hexdigest()}
    if isinstance(value, str) and not value.isdigit():
        assert value not in raw
    other, _ = logged(tmp_path, cause=value) if isinstance(value, str) and safe_value(value) else (None, None)
    assert other is None or other["cause"] == value                  # the same word under a name that is not held
