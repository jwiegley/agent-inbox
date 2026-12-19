"""What the line of a stop says of the last look in the other dialogs' executors (the contracts' CC-191, as CC-216
carries it on): a goal draft's dialog, pi-warden's, Codex's question and its approval, the limit menu, and a typed
answer to a question of one; and in the lines of an end that is no stop of the walk's, `uncertain` or the text
taken out again. Each line is read from the log as the executor wrote it, in the scripted panes of that executor's
own tests. `read` is a word of CC-191's fifteen and never a word of the reader's own or of the screen's; `blind`
is true only where the stop was the record's, read again before Enter."""
import json

import pytest

from agent_inbox.executors import native, nativecodex, nativegoal, nativewarden
from agent_inbox.logrule import HELD, READS, safe_value
from tests import test_codex_answer as codex
from tests import test_codex_approval_answer as approval
from tests import test_form_submit as form_whole
from tests import test_form_typed as form_typed
from tests import test_goal_answer as goal
from tests import test_limit_answer as limit
from tests import test_typed_answer as typed
from tests import test_typed_ask as typed_ask
from tests import test_warden_dialog_answer as warden
from tests.helpers import events
from tests.piboxes import box as pi_box
from tests.test_native_answer import answer, receipt

pytestmark = pytest.mark.usefixtures("no_waits")
LOOK = ("read", "cols", "rows")                                  # what `native.looked` says of the last look


def stopped_line(caplog):
    """The one `native.stopped` line of the test's log, every value of it one that the log's rule lets stand."""
    (line,) = [one for one in events(caplog) if one["event"] == "native.stopped"]
    for name in ("outcome", "cause", "arrows", *HELD):
        assert name not in line or safe_value(line[name]), (name, line)      # never a text's length and hash
    assert line["read"] is None or line["read"] in READS
    return line


def said(line, *names):
    return tuple(line[name] for name in names)


@pytest.fixture(autouse=True)
def logged(caplog):
    caplog.set_level("INFO", logger="agent_inbox")


# The verdict of a dialog that is read whole or not at all.

def test_the_verdict_of_a_dialog_read_whole_is_a_word_of_the_fifteen_and_never_the_readers_own():
    assert native.whole_word(None, lambda box: True) == "no_frame"
    assert native.whole_word("pointer", lambda box: True) == "pointer"
    for own in ("head", "hint", "frame", "foot", "rows", "short", "several", "cut", "other", "judgments", "question"):
        assert native.whole_word(own, lambda box: True) == "unread_frame"    # a part of a dialog, whatever part
    box = object()
    assert native.whole_word(box, lambda found: found is box) == "fits"
    assert native.whole_word(box, lambda found: False) == "question"
    assert {"no_frame", "pointer", "unread_frame", "fits", "question"} < READS and len(READS) == 15


# A goal draft's dialog (C8.23).

@pytest.mark.parametrize("change, cause, read", [
    (lambda pane: setattr(pane, "open", False), "no_box", "no_frame"),
    (lambda pane: setattr(pane, "lines", goal.CAPTURED["screens"]["draft3-24-p1"]), "other_box", "unread_frame"),
    (lambda pane: setattr(pane, "lines", goal.CAPTURED["screens"]["draft-50x40-p1"]), "other_box", "unread_frame"),
    (lambda pane: setattr(pane, "lines", goal.screen(goal.dialog("sisyphus", 1, True))), "other_box", "question"),
    (lambda pane: setattr(pane, "lines", goal.screen(goal.dialog(pointer=None))), "other_box", "pointer"),
    (lambda pane: setattr(pane, "tmux_mode", "1"), "scrolled", "scrolled"),
    (lambda pane: setattr(pane, "dead", "1"), "no_terminal", "no_look"),
    (lambda pane: pane.fail.add("look"), "no_terminal", "no_look"),
    (lambda pane: setattr(pane, "auditor", False), "changed", "fits"),      # the dialog whole, and not as the item shows it
])
def test_a_goal_drafts_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, change, cause, read):
    ctx, pane, item = goal.made(tmp_path)
    change(pane)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    rows = None if read == "no_look" else len(pane.shown())
    assert said(line, "cause", *LOOK, "blind", "arrows") == (cause, read, None, rows, False, 0)
    assert "step" not in line and "erased" not in line and "cleared" not in line     # no form, and no Backspace ever
    assert "Tidy" not in caplog.text and "scratch" not in caplog.text and "index" not in caplog.text


def test_cols_is_the_width_of_a_pi_ask_user_frame_that_the_last_look_shows_whatever_dialog_was_meant(tmp_path, caplog):
    # `cols` is null for these dialogs only because they have no frame of pi-ask-user's: where the look shows one,
    # as a session that went on to ask a question of its own, its width is said, and `read` says no dialog.
    ctx, pane, item = goal.made(tmp_path)
    pane.lines = pi_box("Which one?", [("Index", None), ("Contents", None)])
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "cols", "rows") == ("no_box", "no_frame", 80, len(pane.lines))
    assert "Which one" not in caplog.text


def test_a_goal_drafts_stop_at_the_record_read_again_before_enter_is_blind_and_the_screen_fitted(tmp_path, caplog,
                                                                                               monkeypatch):
    ctx, pane, item = goal.made(tmp_path)
    read_now, reads = nativegoal.read_now, []

    async def reading(*args):
        reads.append(1)
        if len(reads) == 2:                                          # after the arrows: answered at the terminal,
            pane.entries.append(goal.said(goal.CALL, goal.text_of("draft-cancel")))     # the dialog on the screen still
            pane.save()
        return await read_now(*args)
    monkeypatch.setattr(nativegoal, "read_now", reading)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == ["Down", "Up"]
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_sent", "fits", True, 2)


def test_a_goal_drafts_stop_at_the_screen_looked_at_again_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = goal.made(tmp_path)

    def after_first(key):
        if len(pane.keys) == 1:
            pane.pointer = 2
            pane.lines = goal.CAPTURED["screens"]["draft3-24-p1"]    # its rows cut off after the first arrow
            return True
    pane.on_key = after_first
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_sent", "unread_frame", False, 1)


def test_a_goal_drafts_stop_at_a_record_that_cannot_be_read_had_no_look(tmp_path, caplog):
    ctx, pane, item = goal.made(tmp_path)
    pane.entries = pane.entries[:1] + [{"type": "message"}]          # a line that proves nothing
    pane.save()
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", *LOOK, "blind") == ("no_record", "no_look", None, None, False)


# pi-warden's dialog (C8.25).

@pytest.mark.parametrize("shown, cause, read", [
    (warden.composer(), "no_box", "no_frame"),
    (warden.screen(warden.dialog()[:-2]), "other_box", "unread_frame"),          # cut off by a short pane
    (warden.screen(warden.dialog(title=" Delete this session?")), "other_box", "unread_frame"),
    (warden.screen(warden.dialog(pointer=None)), "other_box", "pointer"),
    (warden.screen(warden.dialog(body=("git clean -fdx",))), "other_box", "question"),   # another command's dialog
])
def test_a_warden_dialogs_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, shown, cause, read):
    ctx, pane, item = warden.made(tmp_path)
    pane.lines = shown
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", *LOOK, "blind", "arrows") == (cause, read, None, len(shown), False, 0)
    assert "step" not in line and "erased" not in line and "git clean" not in caplog.text


@pytest.mark.parametrize("how, cause, read", [("look", "no_terminal", "no_look"), ("scrolled", "scrolled", "scrolled"),
                                              ("dead", "no_terminal", "no_look")])
def test_a_warden_dialogs_pane_that_cannot_be_looked_at_is_told_so(tmp_path, caplog, how, cause, read):
    ctx, pane, item = warden.made(tmp_path)
    if how == "look":
        pane.fail.add("look")
    elif how == "scrolled":
        pane.tmux_mode = "1"
    else:
        pane.dead = "1"
    answer(ctx, item, "1")
    assert said(stopped_line(caplog), "cause", "read", "blind") == (cause, read, False)


def test_a_warden_dialogs_stop_at_the_record_read_again_after_its_arrow_is_blind(tmp_path, caplog):
    ctx, pane, item = warden.made(tmp_path)

    def answered_meanwhile(key):
        if key == "Down":                                            # after the arrow, before Enter: its result
            pane.entries.append(warden.declined("c1"))
            pane.save()
    pane.on_key = answered_meanwhile
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    assert pane.keys == ["Down"]
    # The dialog stands on the screen still, the pointer on No: the call's own by the reading that the answer
    # had of the record, which is the one it is read by; `blind` says that the record has gone on since.
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_moved", "fits", True, 1)


def test_a_warden_dialogs_stop_at_the_record_read_again_with_no_arrow_sent_is_blind_too(tmp_path, caplog, monkeypatch):
    ctx, pane, item = warden.made(tmp_path)
    reads, original = [], nativewarden.read_now

    async def read(*args):
        reads.append(1)
        if len(reads) == 2:                                          # the read before Enter
            pane.entries.append(warden.ran("c1"))
            pane.save()
        return await original(*args)
    monkeypatch.setattr(nativewarden, "read_now", read)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "outcome", "cause", "blind", "arrows") == ("gone", None, True, 0)


def test_a_warden_dialogs_stop_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = warden.made(tmp_path)
    looks, look = [], pane.look

    def then_cut():
        looks.append(1)
        if len(looks) == 2:                                          # the look before Enter: cut off by a short pane
            pane.lines = warden.screen(warden.dialog()[:-2])
        return look()
    pane.look = then_cut
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "cause", "read", "blind") == ("other_box", "unread_frame", False)


# Codex's question (C8.27).

@pytest.mark.parametrize("change, cause, read", [
    ({"lines": list(codex.FIX["screens"]["question/answered"]["lines"])}, "no_box", "no_frame"),
    ({"lines": codex.screen(codex.dialog(codex.SIZE))}, "other_box", "question"),     # another question's dialog
    ({"lines": codex.screen(codex.dialog(foot=codex.FOOT + " now"))}, "other_box", "unread_frame"),
    ({"lines": list(codex.FIX["screens"]["question_sizes/short_12"]["lines"])}, "other_box", "unread_frame"),
    ({"tmux_mode": "1"}, "scrolled", "scrolled"),
    ({"dead": "1"}, "no_terminal", "no_look"),
])
def test_a_codex_questions_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, change, cause, read):
    ctx, pane, item = codex.made(tmp_path)
    for name, value in change.items():
        setattr(pane, name, value)
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    rows = None if read == "no_look" else len(pane.shown())
    assert said(line, "cause", *LOOK, "blind", "arrows") == (cause, read, None, rows, False, 0)
    assert "step" not in line and "erased" not in line


def test_a_codex_dialog_of_one_question_is_not_the_own_of_a_call_of_several(tmp_path, caplog):
    ctx, pane, item = codex.made(tmp_path)
    pane.record = [codex.meta(), codex.started(), codex.ask("call_q", codex.COLOUR, codex.SIZE)]
    pane.save()                                                      # the record's call now asks two questions, and
    answer(ctx, item, "2")                                           # the screen shows the first's dialog, whole
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "cause", "read", "blind") == ("other_box", "question", False)


def test_a_codex_questions_stop_at_the_record_read_again_before_enter_is_blind(tmp_path, caplog):
    ctx, pane, item = codex.made(tmp_path)

    def restarted(key):
        pane.pid = "777"                                             # another process holds the record now: unread
        return False
    pane.on_key = restarted
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    assert pane.keys == ["Down"]                                     # and the line names the row that the arrow left
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_moved", "fits", True, 1)


def test_a_codex_questions_stop_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = codex.made(tmp_path)
    looks = []

    def look():
        looks.append(1)
        return ["0 0 " + codex.PANE, *(codex.screen(codex.dialog(pointer=1)) if len(looks) > 2 else pane.shown())]
    pane.look = look                                                 # the last look shows the pointer back on row 1
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_stuck", "fits", False, 1)


def test_a_codex_questions_stop_at_a_dialog_gone_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = codex.made(tmp_path)
    looks = []

    def look():
        looks.append(1)                                              # the first look, the arrow's, and then the one
        gone = list(codex.FIX["screens"]["question/answered"]["lines"])     # before Enter, which shows no dialog
        return ["0 0 " + codex.PANE, *(gone if len(looks) > 2 else pane.shown())]
    pane.look = look
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    assert pane.keys == ["Down"] and said(line, "cause", "read", "blind", "arrows") == (
        "arrow_moved", "no_frame", False, 1)


# Codex's approval (C8.28).

@pytest.mark.parametrize("change, cause, read", [
    ({"lines": list(approval.APPROVALS["screens"]["approval/approved"]["lines"])}, "no_box", "no_frame"),
    ({"lines": approval.approval_screen(approval.approval({"cmd": "touch another-file.txt"}), "x")}, "other_box",
     "question"),
    ({"lines": list(approval.APPROVALS["screens"]["approval_multi/short_9"]["lines"])}, "other_box", "unread_frame"),
    ({"tmux_mode": "1"}, "scrolled", "scrolled"),
    ({"dead": "1"}, "no_terminal", "no_look"),
])
def test_a_codex_approvals_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, change, cause, read):
    ctx, pane, item = approval.made(tmp_path)
    for name, value in change.items():
        setattr(pane, name, value)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    rows = None if read == "no_look" else len(pane.shown())
    assert said(line, "cause", *LOOK, "blind", "arrows") == (cause, read, None, rows, False, 0)
    assert "step" not in line and "erased" not in line and "another-file" not in caplog.text


def test_a_codex_approvals_stop_at_the_record_read_again_before_enter_is_blind(tmp_path, caplog):
    ctx, pane, item = approval.made(tmp_path)

    def restarted(key):
        pane.pid = "777"
        return False
    pane.on_key = restarted
    answer(ctx, item, "2")
    line = stopped_line(caplog)
    assert pane.keys == ["Up"] and said(line, "cause", "read", "blind", "arrows") == ("arrow_moved", "fits", True, 1)


def test_a_codex_approvals_stop_at_the_record_read_again_with_no_arrow_sent_is_blind_too(tmp_path, caplog, monkeypatch):
    ctx, pane, item = approval.made(tmp_path)
    reads, original = [], nativecodex.read_now

    async def read(*args):
        reads.append(1)
        if len(reads) == 2:                                          # the read before Enter: another process's record
            pane.pid = "777"
        return await original(*args)
    monkeypatch.setattr(nativecodex, "read_now", read)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "outcome", "cause", "read", "blind", "arrows") == (
        "not_sent", "no_record", "fits", True, 0)


def test_a_codex_approvals_stop_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = approval.made(tmp_path)
    looks, look = [], pane.look

    def then_gone():
        looks.append(1)
        if len(looks) == 2:                                          # the look before Enter: no dialog there
            pane.lines = list(approval.APPROVALS["screens"]["approval/approved"]["lines"])
        return look()
    pane.look = then_gone
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "cause", "read", "blind") == ("no_box", "no_frame", False)


# The limit menu (C8.24).

@pytest.mark.parametrize("change, cause, read", [
    (lambda pane: setattr(pane, "open", False), "no_box", "no_frame"),
    (lambda pane: setattr(pane, "drawn", limit.menu(title="Your trial has ended")), "other_box", "question"),
    (lambda pane: setattr(pane, "drawn", limit.menu(height=7)), "other_box", "unread_frame"),
    (lambda pane: setattr(pane, "drawn", limit.wrapped(limit.menu())), "other_box", "unread_frame"),
    (lambda pane: setattr(pane, "mode", "1"), "scrolled", "scrolled"),
    (lambda pane: pane.fail.add("look"), "no_terminal", "no_look"),
])
def test_a_limit_menus_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, change, cause, read):
    ctx, pane, item = limit.made(tmp_path)
    change(pane)
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "cols", "blind", "arrows") == (cause, read, None, False, 0)
    assert (line["rows"] is None) == (read == "no_look") and "step" not in line and "erased" not in line


def test_a_limit_menus_stop_at_the_transcript_read_again_after_its_arrows_is_blind(tmp_path, caplog):
    ctx, pane, item = limit.made(tmp_path)

    def went_on(key):
        if key == "Up":                                              # the last arrow: then, before Enter, he typed
            pane.entries.append(limit.prompt("Go on."))
            pane.save()
        return False
    pane.on_key = went_on
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == ["Down", "Up"]
    assert said(line, "cause", "read", "blind", "arrows") == ("arrow_sent", "fits", True, 2)


def test_a_limit_menus_stop_at_the_transcript_read_again_with_no_arrow_sent_is_blind_too(tmp_path, caplog):
    ctx, pane, item = limit.made(tmp_path, rows=limit.MIDDLE)
    looked = pane.look

    def then_went_on():
        screen = looked()
        if len(pane.entries) == 6:
            pane.entries.append(limit.prompt("Go on."))
            pane.save()
        return screen
    pane.look = then_went_on
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "outcome", "cause", "read", "blind") == ("gone", None, "fits", True)


def test_a_limit_menus_stop_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = limit.made(tmp_path, rows=limit.MIDDLE)
    looked = pane.look

    def then_moved():
        screen = looked()
        pane.pointer = 2                                             # moved at the terminal, onto the row of funds
        return screen
    pane.look = then_moved
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "arrows") == ("changed", "fits", False, 0)


def test_a_limit_menus_stop_at_a_menu_gone_at_the_look_before_enter_is_not_blind(tmp_path, caplog):
    ctx, pane, item = limit.made(tmp_path, rows=limit.MIDDLE)
    looked = pane.look

    def then_gone():
        screen = looked()
        pane.open = False                                            # gone by the look before Enter: the screen's stop
        return screen
    pane.look = then_gone
    answer(ctx, item, "1")
    line = stopped_line(caplog)
    assert pane.keys == [] and said(line, "cause", "read", "blind", "arrows") == ("no_box", "no_frame", False, 0)


# A typed answer to a question of one (C8.19): Claude Code's dialog.

def test_a_typed_answers_stop_at_a_row_that_holds_words_says_typed_and_every_field_of_a_stop(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)
    pane.pointer, pane.typed = 4, "left here"
    assert typed.reply(ctx, typed.TEXT)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "cols", "step", "blind") == ("typed_into", "typed", None, None, False)
    assert said(line, "digits", "arrows", "typed", "erased", "cleared") == (0, 0, 0, 0, None)
    assert line["rows"] == len(pane.shown()) and "left" not in json.dumps(line)


def test_a_typed_answers_stop_at_text_that_may_stand_says_what_the_row_then_showed(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)
    pane.mangle = lambda text: "something else"                      # no part of John's text
    assert typed.reply(ctx, typed.TEXT)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "typed", "erased") == ("text_left", "typed", False, len(typed.TEXT), 0)
    assert "something" not in caplog.text and typed.TEXT not in caplog.text


def test_a_typed_answers_stop_at_the_record_read_again_before_enter_is_blind(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(typed.said("toolu_q", {typed.QUESTION["question"]: "Red"}))
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert typed.reply(ctx, typed.TEXT)[0] == 202
    line = stopped_line(caplog)
    # The text was seen taken out again: the row is empty, and the dialog, on the screen still, is the call's.
    assert said(line, "cause", "read", "blind", "typed", "erased") == (
        "arrow_moved", "fits", True, len(typed.TEXT), len(typed.TEXT))


def test_a_typed_answers_stop_at_the_record_with_its_dialog_gone_is_blind_and_says_that_no_dialog_stood(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)

    def answered_and_closed(key):
        if isinstance(key, tuple):                                   # typed, and seen, as it should be
            pane.entries.append(typed.said("toolu_q", {typed.QUESTION["question"]: "Red"}))
            pane.save()
            pane.closing = True                                      # and the dialog closes after the next look
        return False
    looks = []

    def shown():
        if getattr(pane, "closing", False):
            looks.append(1)
            if len(looks) > 1:
                pane.open = False
        return typed.Typing.shown(pane)
    pane.on_key, pane.shown = answered_and_closed, shown
    assert typed.reply(ctx, typed.TEXT)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "typed", "erased") == ("text_left", "no_frame", True, len(typed.TEXT), 0)


def test_a_typed_answers_end_with_its_text_taken_out_again_has_a_line_with_no_cause(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)
    pane.mangle = lambda text: text[:10]                             # the row took only a part of it
    assert typed.reply(ctx, typed.TEXT)[0] == 202
    assert receipt(ctx)["code"] == "draft_mismatch"
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "read", "step", "blind") == ("draft_mismatch", None, "fits", None, False)
    assert said(line, "arrows", "typed", "erased", "cleared") == (3, len(typed.TEXT), len(typed.TEXT), None)
    assert typed.TEXT[:10] not in caplog.text


def test_a_typed_answer_that_is_recorded_writes_no_line_of_a_stop(tmp_path, caplog):
    ctx, pane = typed.made(tmp_path)
    assert typed.reply(ctx, typed.TEXT)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert [one for one in events(caplog) if one["event"] == "native.stopped"] == []


# pi-ask-user's box, and its editor.

def test_a_pi_typed_answers_stop_at_an_editor_that_holds_words_says_editor(tmp_path, caplog):
    ctx, pane = typed.made_pi(tmp_path)
    pane.editing, pane.text = True, "left here"
    assert typed.reply(ctx, typed.TEXT, typed.PI_ID)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "step", "blind", "erased", "cleared") == (
        "typed_into", "editor", None, False, 0, None)
    assert isinstance(line["cols"], int) and line["rows"] == len(pane.shown()) and "left" not in json.dumps(line)


def test_a_pi_typed_answers_stop_at_an_enter_that_opened_no_editor_says_the_list_still_fits(tmp_path, caplog):
    ctx, pane = typed.made_pi(tmp_path)
    pane.on_key = lambda key: key == "Enter"
    assert typed.reply(ctx, typed.TEXT, typed.PI_ID)[0] == 202
    line = stopped_line(caplog)
    assert pane.keys == ["2", "1", "Up", "Enter"]
    assert said(line, "cause", "read", "blind", "digits", "arrows", "typed") == ("no_editor", "fits", False, 2, 1, 0)


def test_a_pi_typed_answers_end_with_its_text_taken_out_again_says_the_editor(tmp_path, caplog):
    ctx, pane = typed.made_pi(tmp_path)
    pane.mangle = lambda text: text[:7]
    assert typed.reply(ctx, typed.TEXT, typed.PI_ID)[0] == 202
    assert receipt(ctx)["code"] == "draft_mismatch"
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "read", "blind", "typed", "erased") == (
        "draft_mismatch", None, "editor", False, len(typed.TEXT), len(typed.TEXT))


def test_a_pi_typed_answers_digit_taken_back_on_the_way_to_the_typed_row_says_whether_the_filter_was_seen_empty(
        tmp_path, caplog):
    ctx, pane = typed.made_pi(tmp_path)

    def fewer(key):                                                  # between the look and the walk's first digit: a
        if key == "2":                                               # box of one option, where the digit is text
            pane.options = pane.options[:1]
    pane.on_key = fewer
    assert typed.reply(ctx, typed.TEXT, typed.PI_ID)[0] == 202
    line = stopped_line(caplog)
    assert pane.keys == ["2", "BSpace"] and pane.query == ""
    assert said(line, "cause", "digits", "typed", "erased", "cleared", "blind") == ("digit_typed", 1, 0, 1, True, False)
    assert line["read"] == "options"                                 # what stood there after it: a box of one


# Pi's own input form, of a question with no options (CC-166).

@pytest.mark.parametrize("shows, cause, read", [
    (lambda pane: ["pi 1.8", "", *typed_ask.input_form("What shall the contents page be called?", typed_ask.CONTEXT),
                   *typed_ask.FOOT], "other_box", "question"),
    (lambda pane: ["pi 1.8", "", "> Name the index for me.", "", *typed_ask.FOOT], "no_box", "no_frame"),
    (lambda pane: ["pi 1.8", "", *typed_ask.box(typed_ask.ASKING, [("Index", None), ("Contents", None)]),
                   *typed_ask.FOOT], "no_box", "unread_frame"),          # a box of pi-ask-user's, where a form is meant
    (lambda pane: ["pi 1.8", "", *typed_ask.input_form(typed_ask.ASKING, typed_ask.CONTEXT)[:-3], *typed_ask.FOOT],
     "no_box", "no_frame"),                                              # cut off over its keys: no form is read
])
def test_an_input_forms_stop_before_any_key_says_what_the_look_showed(tmp_path, caplog, shows, cause, read):
    ctx, pane = typed_ask.made(tmp_path)
    pane.shows = shows
    assert typed_ask.reply(ctx, typed_ask.TEXT, typed_ask.ID)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "step", "blind", "typed", "erased") == (cause, read, None, False, 0, 0)
    assert "contents" not in caplog.text and "Name the index" not in caplog.text


def test_an_input_form_whose_line_holds_words_says_typed_and_one_that_is_the_calls_fits(tmp_path, caplog):
    ctx, pane = typed_ask.made(tmp_path)
    pane.text = "left here"
    assert typed_ask.reply(ctx, typed_ask.TEXT, typed_ask.ID)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind") == ("typed_into", "typed", False) and "left" not in json.dumps(line)


@pytest.mark.parametrize("gone, outcome, cause", [(True, "gone", None), (False, "not_sent", "no_record")])
def test_an_input_forms_stop_at_the_record_read_again_before_enter_is_blind(tmp_path, caplog, gone, outcome, cause):
    ctx, pane = typed_ask.made(tmp_path)

    def answered_meanwhile(key):
        if isinstance(key, tuple):
            if gone:
                pane.entries.append(typed_ask.said(pane.call_id, "answered at the terminal"))
                pane.save()
            else:
                typed_ask.write_file(pane.root, typed_ask.SID, raw=b"not a session file\n")
    pane.on_key = answered_meanwhile
    assert typed_ask.reply(ctx, typed_ask.TEXT, typed_ask.ID)[0] == 202
    line = stopped_line(caplog)
    # The text was seen taken out again: the form's line is empty, and the form is the call's own.
    assert said(line, "outcome", "cause", "read", "blind", "typed", "erased") == (
        outcome, cause, "fits", True, len(typed_ask.TEXT), len(typed_ask.TEXT))


def test_an_input_forms_stop_at_the_record_with_anothers_form_on_the_screen_is_blind_and_says_question(tmp_path, caplog):
    ctx, pane = typed_ask.made(tmp_path)
    after = []                                                       # the looks since the text was typed

    def over_meanwhile(key):
        if isinstance(key, tuple):
            pane.entries.append(typed_ask.said(pane.call_id, ""))    # cancelled at the terminal, as it was typed
            pane.save()
            after.append(0)

    def shown():
        if not after:
            return typed_ask.Asking.shown(pane)
        after.append(1)
        if len(after) == 2:                                          # the first look still shows the text, whole
            return typed_ask.Asking.shown(pane)
        return ["pi 1.8", "", *typed_ask.input_form("And what shall the contents page be called?", None, pane.text),
                *typed_ask.FOOT]
    pane.on_key, pane.shown = over_meanwhile, shown
    assert typed_ask.reply(ctx, typed_ask.TEXT, typed_ask.ID)[0] == 202
    line = stopped_line(caplog)
    assert said(line, "cause", "read", "blind", "erased") == ("text_left", "question", True, 0)


def test_an_input_forms_end_with_its_text_taken_out_again_has_a_line_with_no_cause(tmp_path, caplog):
    ctx, pane = typed_ask.made(tmp_path)
    pane.mangle = lambda text: text[:5]
    assert typed_ask.reply(ctx, typed_ask.TEXT, typed_ask.ID)[0] == 202
    assert receipt(ctx)["code"] == "draft_mismatch"
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "read", "blind", "erased") == (
        "draft_mismatch", None, "fits", False, len(typed_ask.TEXT))


# The lines of an end that is no stop of the walk's, in a form (C8.18; `nativetext._Done`).

def test_a_forms_end_with_its_text_taken_out_again_names_its_step_and_what_the_look_showed(tmp_path, caplog):
    ctx, pane = form_typed.made(tmp_path)
    pane.mangle = lambda text: text[:5]
    assert form_typed.reply(ctx, form_typed.TEXT)[0] == 202
    assert receipt(ctx)["code"] == "draft_mismatch"
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "step", "blind", "cleared") == ("draft_mismatch", None, 1, False, None)
    assert said(line, "arrows", "typed", "erased") == (3, len(form_typed.TEXT), len(form_typed.TEXT))
    assert said(line, "read", "cols") == ("fits", None) and line["rows"] == len(pane.shown())


def test_a_batchs_uncertain_end_names_its_step_and_says_that_the_batch_stands_at_another_page(tmp_path, caplog):
    ctx, pane = form_typed.made_pi(tmp_path)

    def taken_as_a_choice(key):
        if key == "Enter":
            pane.pick(1)                                             # the Enter chose a row after all
            return True
        return False
    pane.on_key = taken_as_a_choice
    assert form_typed.reply(ctx, form_typed.TEXT, form_typed.PI_ID)[0] == 202
    assert receipt(ctx)["state"] == "uncertain"
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "step", "read", "blind") == ("uncertain", None, 1, "other_page", False)
    assert said(line, "typed", "erased", "cleared") == (0, 0, None) and isinstance(line["cols"], int)


def test_a_form_answered_wholes_end_with_its_text_taken_out_again_names_the_question_it_was_at(tmp_path, caplog):
    ctx, pane = form_whole.made(tmp_path)
    pane.mangle = lambda text: text[:-3]                             # the third question's row shows a part of his words
    assert form_whole.submit(ctx)[0] == 202
    assert form_whole.said(ctx)[:2] == ("undelivered", "draft_mismatch")
    line = stopped_line(caplog)
    assert said(line, "outcome", "cause", "step", "read", "blind") == ("draft_mismatch", None, 3, "fits", False)
    assert said(line, "typed", "erased", "cleared") == (len(form_whole.TEXT), len(form_whole.TEXT), None)
    assert form_whole.TEXT[:-3] not in caplog.text
