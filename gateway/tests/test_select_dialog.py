"""A select dialog that a script's call opened, read by the background reader and shaped as a poll (CC-231; John's
J259 of 2026-12-21): `readers.selectscreen` asked after pi-warden's and pi-goal-x's readers, at two looks in a row,
under the one call that waits, and `shape.selectdialog`'s item of it. The panes are drawn as pi-goal-x draws the
frame (`tests.selectpanes`); the session's file is a real file of the test's. No word here is a real session's."""
import dataclasses
import json
import logging
import types

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import selectbox
from agent_inbox.readers import goaldialogs, selectscreen, wardenscreen
from agent_inbox.readers.pinative import DIALOG_UNREAD_AFTER_S, PiNative, Reading, unknown
from agent_inbox.readers.selectscreen import (ONCE, SCRIPT, SELECT_CALL, after, answered, asked_on, call_of,
                                              select_call, seq_of, waiting_call)
from agent_inbox.shape.piask import CALL_ID_MOST, native_id
from agent_inbox.shape.risk import VOCAB
from agent_inbox.shape.selectdialog import (GOAL_RULE, READ, SELECT_RULE, confirms, is_draft, is_select,
                                            shape_select_dialog)
from agent_inbox.store import get_item, open_items, put_item
from agent_inbox.vocab import NO_TERMINAL
from tests.fakes import FakeSources
from tests.goalpanes import screen as quest_screen
from tests.helpers import CTX_NOW, make_ctx, run
from tests.selectpanes import DRAFT, DRAFTS, QUEST, SelectPane, frame, screen, script
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID
from tests.wardenboxes import call, composer, ran

UNFIT = unknown("screen-unfit")
AT = 1796004600.0


def waiting(*blocks):
    return Reading("none", waiting=tuple((block["id"], block["name"], block["arguments"]) for block in blocks),
                   waiting_at=AT)


def held():
    """What the reader keeps of the last look's dialog, as `PiNative` has it."""
    return types.SimpleNamespace(_screens={})


def look(reader, lines, reading=None, found=None, why=goaldialogs.NO_DIALOG):
    return after(reader, PI, reading or waiting(script()), lines, found, why)


def drawn(dialog=DRAFT, pointer=1):
    return screen(frame(dialog, pointer))


# The look.

def test_a_dialog_is_once_at_its_first_look_and_a_question_at_its_second():
    reader = held()
    assert look(reader, drawn()) == (unknown(ONCE), None)
    reading, why = look(reader, drawn())
    box = selectbox.read(drawn())
    assert why is None and reading.state == "pending"
    asked = reading.asked
    assert asked.call_id == select_call("k1", box) and call_of(asked.call_id) == "k1"
    assert (asked.tool, asked.question, asked.options, asked.recommended, asked.own, asked.toggles) == (
        "codemode", "Confirm Goal Draft", DRAFT.options, 1, False, True)
    assert (asked.context, asked.asked_at, asked.pointer, asked.auditor) == (DRAFT.context, AT, 1, True)


def test_the_same_dialog_with_its_pointer_moved_and_its_auditor_off_is_the_same_dialog():
    reader = held()
    look(reader, drawn())
    reading, why = look(reader, drawn(dataclasses.replace(DRAFT, auditor=False), 3))
    assert why is None and (reading.asked.pointer, reading.asked.auditor) == (3, False)


def test_another_dialog_at_the_next_look_is_once_again():
    reader = held()
    look(reader, drawn())
    assert look(reader, drawn(QUEST, 2)) == (unknown(ONCE), None)
    assert look(reader, drawn(QUEST, 2))[0].state == "pending"


def test_a_dialog_that_pi_goal_xs_readers_name_a_scripts_is_read_the_same():
    reader = held()
    assert look(reader, drawn(), found=UNFIT, why=SCRIPT) == (unknown(ONCE), None)
    assert look(reader, drawn(), found=UNFIT, why=SCRIPT)[0].state == "pending"


@pytest.mark.parametrize("found, why", [(Reading("pending", None), None), (UNFIT, "rows"), (UNFIT, "match"),
                                        (UNFIT, "typed"), (UNFIT, "unanswered"), (unknown("screen-unread"), "x")])
def test_every_other_word_of_pi_goal_xs_readers_stands_whatever_the_screen_shows(found, why):
    reader = held()
    look(reader, drawn())
    assert look(reader, drawn(), found=found, why=why) == (found, why)
    assert look(reader, drawn()) == (unknown(ONCE), None)                       # the last look's dialog forgotten


def test_a_task_list_or_a_questionnaire_of_several_under_a_script_stays_the_scripts():
    for name in ("tasks-open", "many-open", "many-submit"):
        lines = quest_screen(name)
        assert goaldialogs.on_screen(waiting(script()), lines) == (UNFIT, SCRIPT)
        assert after(held(), PI, waiting(script()), lines, UNFIT, SCRIPT) == (UNFIT, SCRIPT)


def test_the_questionnaire_of_one_question_under_a_script_is_read_by_this_reader():
    lines = quest_screen("one-open")
    assert goaldialogs.on_screen(waiting(script()), lines) == (UNFIT, SCRIPT)   # pi-goal-x's reader, as before
    reader = held()
    after(reader, PI, waiting(script()), lines, UNFIT, SCRIPT)
    reading, why = after(reader, PI, waiting(script()), lines, UNFIT, SCRIPT)
    assert why is None and reading.asked.question == QUEST.question and reading.asked.own


def test_no_frame_leaves_the_word_as_it_was_and_forgets_the_dialog():
    reader = held()
    look(reader, drawn())
    assert look(reader, composer()) == (None, goaldialogs.NO_DIALOG)
    assert look(reader, drawn()) == (unknown(ONCE), None)                       # a first look again


def test_two_calls_that_wait_are_no_dialog_of_either():
    reader = held()
    assert look(reader, drawn(), reading=waiting(script(), call("c1"))) == (UNFIT, "match")
    assert look(reader, drawn(), reading=waiting(script(), call("c1"))) == (UNFIT, "match")
    assert waiting_call(waiting(script())) == ("k1", "codemode") and waiting_call(waiting()) is None


def row_at(lines, number):
    return [at for at, line in enumerate(lines) if line.startswith(f"  {number}. ")][0]


def two_pointers():
    lines = drawn()
    lines[row_at(lines, 2)] = "> 2. Continue chatting \u2014 keep refining"
    return lines


def wrapped_row():
    """The second row's label wrapped by pi-goal-x, which wraps a row as it wraps prose (`render.ts`, `addWrapped`)."""
    lines = drawn()
    at = row_at(lines, 2)
    return [*lines[:at], "  2. Continue chatting \u2014 keep", "refining", *lines[at + 1:]]


PARTS = {
    "two pointers": (two_pointers, "pointer"),
    "a pane of 40 columns": (lambda: screen(frame(DRAFT, 1, width=40)), "hint"),  # the keys' line cut
    "the real capture of 50": (lambda: list(DRAFTS["draft-50x40-p1"]), "hint"),
    "a wrapped row": (wrapped_row, "rows"),
    "one row": (lambda: drawn(dataclasses.replace(DRAFT, options=DRAFT.options[:1])), "rows"),
    "ten rows": (lambda: drawn(dataclasses.replace(QUEST, options=tuple((f"Store {n}", None) for n in range(10)),
                                                   recommended=None, own=False)), "rows"),
}


@pytest.mark.parametrize("part", PARTS)
def test_a_part_of_the_frame_at_the_panes_foot_is_unread_and_no_question(part):
    """A part of a frame where a dialog stands (`selectbox.at_foot`) is a dialog that waits on John and that no
    item can show: `unknown`, `screen-unfit`, by the reader's word for it, where pi-goal-x's readers found no
    dialog; under a script's dialog of theirs their word stands (the review of CC-231)."""
    lines, cause = PARTS[part][0](), PARTS[part][1]
    reader = held()
    look(reader, drawn())
    assert selectbox.read(lines) == cause and selectbox.at_foot(lines)
    assert look(reader, lines) == (UNFIT, cause)
    assert look(reader, lines, found=UNFIT, why=SCRIPT) == (UNFIT, SCRIPT)
    assert look(reader, drawn()) == (unknown(ONCE), None)                       # and the dialog is seen anew


PRINTED = " \u2191\u2193 navigate \u2022 Enter select \u2022 Esc cancel (a command's help)"


@pytest.mark.parametrize("printed", [
    [*composer()[:2], " \u2191\u2193 navigate \u2022 the help text of a command", *composer()[2:]],
    [*composer()[:5], PRINTED, *composer()[5:]],                                # right over the editor's rule
    [*composer()[:5], *frame(DRAFT, 1), *composer()[5:]],                       # a whole frame, printed
])
def test_a_line_like_the_keys_that_the_sessions_work_printed_is_no_question_and_no_alarm(printed):
    """A command or a script may print a line like the keys', or a frame: Pi's editor and its two rules stand under
    it, and the look is what pi-goal-x's readers made of it (the review of CC-231)."""
    reader = held()
    look(reader, drawn())
    assert selectbox.read(printed) in ("hint", "foot") and not selectbox.at_foot(printed)
    assert look(reader, printed) == (None, goaldialogs.NO_DIALOG)
    assert look(reader, drawn()) == (unknown(ONCE), None)


# The question's id.

def test_the_questions_id_is_its_calls_and_a_digest_that_a_panes_width_leaves_alike():
    box = selectbox.read(drawn())
    rewrapped = dataclasses.replace(DRAFT, context=(*DRAFT.context[:-1], "[ ] t2: Run the", "scratch tests"))
    assert select_call("k1", selectbox.read(screen(frame(rewrapped, 2, width=90)))) == select_call("k1", box)
    worded = dataclasses.replace(DRAFT, context=(*DRAFT.context[:-1], "[ ] t2: Run the scratch checks"))
    assert select_call("k1", selectbox.read(drawn(worded))) != select_call("k1", box)
    assert select_call("k2", box) != select_call("k1", box) and select_call("k1", box).startswith(SELECT_CALL)
    assert call_of(select_call("a:b#c", box)) == "a:b#c"
    assert [call_of(one) for one in ("k1", "pi-goal-question:k1#1", SELECT_CALL + "k1", None)] == [None] * 4


OBJECTIVE = "Tidy the scratch fixture store, and write one index file for every page that the notes hold."


@pytest.mark.parametrize("width, lines", [
    (120, ["\u2502   " + OBJECTIVE]),
    (70, ["\u2502   Tidy the scratch fixture store, and write one index file for", "\u2502   every page that the notes hold."]),
    (60, ["\u2502   Tidy the scratch fixture store, and write one index", "\u2502   file for every page that the notes hold."]),
])
def test_a_line_of_the_boxs_side_wrapped_by_a_narrower_pane_keeps_the_questions_id(width, lines):
    """pi-goal-x puts the box's side before each wrapped part of a line that has one (`questionnaire/render.ts`,
    `addWrappedPipe`): a pane's width must not change the question's id (the review of CC-231). Under 59 columns
    no width does: the keys' line is cut there, and no frame is whole."""
    whole = dataclasses.replace(DRAFT, context=(*DRAFT.context[:20], "\u2502   " + OBJECTIVE, *DRAFT.context[20:]))
    wrapped = dataclasses.replace(DRAFT, context=(*DRAFT.context[:20], *lines, *DRAFT.context[20:]))
    assert select_call("k1", selectbox.read(screen(frame(wrapped, 1, width=width)))) == \
        select_call("k1", selectbox.read(drawn(whole)))
    assert selectbox.read(screen(frame(wrapped, 1, width=58))) == "hint"


def test_the_sequence_is_in_the_id_and_read_back_from_it():
    box = selectbox.read(drawn())
    assert select_call("k1", box) == select_call("k1", box, 1) != select_call("k1", box, 2)
    assert (call_of(select_call("a:b", box, 7)), seq_of(select_call("a:b", box, 7))) == ("a:b", 7)
    assert seq_of("k1") is None and seq_of(SELECT_CALL + "0123456789ab:0:k1") is None


# The sequence: the same dialog asked again under the same call.

def asked_now(reader, dialog=DRAFT, pointer=1, **more):
    """The question that two looks in a row make of `dialog`, the first of them asserted a first sight."""
    assert look(reader, drawn(dialog, pointer), **more) == (unknown(ONCE), None)
    reading, why = look(reader, drawn(dialog, pointer), **more)
    assert why is None and reading.state == "pending"
    return reading.asked


def test_a_question_seen_gone_while_its_call_waits_is_another_when_it_is_asked_again():
    reader = held()
    first = asked_now(reader)
    assert look(reader, composer()) == (unknown(ONCE), goaldialogs.NO_DIALOG)   # one look: it stands
    assert look(reader, composer()) == (None, goaldialogs.NO_DIALOG)             # gone; the script asks it again
    again = asked_now(reader)
    assert again.call_id != first.call_id and (seq_of(first.call_id), seq_of(again.call_id)) == (1, 2)
    assert call_of(again.call_id) == call_of(first.call_id) == "k1"


def test_one_look_with_no_frame_is_no_sign_that_the_question_is_gone():
    """One look can fall between two drawings of the screen, as the executor has it (`nativeselect._closed`): the
    question stands through it, `unknown`, which closes nothing and is no dialog for Health, and goes only at the
    second such look in a row (the review of CC-231)."""
    reader = held()
    first = asked_now(reader)
    assert look(reader, composer()) == (unknown(ONCE), goaldialogs.NO_DIALOG)
    assert asked_now(reader).call_id == first.call_id                           # the same question
    look(reader, composer())
    look(reader, screen(frame(DRAFT, 1, width=40)))                             # a part of it ends the run
    look(reader, composer())
    assert asked_now(reader).call_id == first.call_id


def test_the_editor_of_his_own_answer_is_the_dialogs_own_and_no_sign_that_it_is_gone():
    """The last row of a question that takes his own answer opens pi-goal-x's editor at the terminal, which reads
    as a script's dialog with no frame of this reader's: it neither counts toward the question's going nor ends
    such a run, and Escape brings the same question back (the review of CC-231)."""
    reader = held()

    def on(name):
        return after(reader, PI, waiting(script()), quest_screen(name), UNFIT, SCRIPT)
    on("one-open")
    first = on("one-open")[0].asked
    for _ in range(3):
        assert on("own-editor") == (UNFIT, SCRIPT)                              # pi-goal-x's word stands
    on("own-row")
    assert on("own-row")[0].asked.call_id == first.call_id                     # Escape: the same question
    look(reader, composer())
    on("own-editor")
    look(reader, composer())                                                    # submitted, and asked again
    on("one-open")
    assert seq_of(on("one-open")[0].asked.call_id) == 2


@pytest.mark.parametrize("name", ["tasks-open", "many-open"])
def test_another_dialog_of_pi_goal_xs_under_the_script_counts_toward_the_questions_going(name):
    """A task list's box, or a questionnaire of several questions, that the script opened after the question:
    pi-goal-x's readers name it the script's, and it is no frame of this reader's, but it is not the question's own
    as its editor is. At the second look the question is gone, and the record's own `none` withdraws its item,
    while the script's dialog is Health's by pi-goal-x's word (the review of CC-231)."""
    reader = held()

    def on(screen_name):
        return after(reader, PI, waiting(script()), quest_screen(screen_name), UNFIT, SCRIPT)
    on("one-open")
    first = on("one-open")[0].asked
    assert on(name) == (UNFIT, SCRIPT)                                          # pi-goal-x's word: one look
    assert on(name) == (None, SCRIPT)                                           # the second: its item withdrawn
    on("one-open")
    assert on("one-open")[0].asked.call_id != first.call_id and seq_of(on("one-open")[0].asked.call_id) == 2


def quest_wrapped():
    """pi-goal-x's questionnaire of one question with its first row's label wrapped: a part of a frame, `rows`."""
    lines = drawn(QUEST, 2)
    at = row_at(lines, 1)
    return [*lines[:at], "  1. The scratch", "store", *lines[at + 1:]]


def test_a_part_of_another_dialog_at_the_foot_sees_the_question_gone_at_once():
    """The draft answered at the terminal and the script's next question at once, its row wrapped: a part of a
    frame whose question's line is another's. The question is gone, and its item is withdrawn by the record's own
    `none`, while Health's run begins by the part's word; a part of the same question's frame withdraws nothing,
    its first line in a narrower pane among them (the review of CC-231)."""
    reader = held()
    first = asked_now(reader)
    assert selectbox.read(quest_wrapped()) == "rows" and selectbox.question_at_foot(quest_wrapped()) == QUEST.question
    assert look(reader, quest_wrapped()) == (None, "rows")
    assert look(reader, quest_wrapped()) == (UNFIT, "rows")                      # no question stands any more
    assert seq_of(asked_now(reader).call_id) == 2 != seq_of(first.call_id)
    assert look(reader, quest_wrapped(), found=UNFIT, why=SCRIPT) == (None, SCRIPT)  # where pi-goal-x reads it whole
    assert seq_of(asked_now(reader).call_id) == 3
    long = dataclasses.replace(DRAFT, question="Confirm Goal Draft for the scratch fixture store and its index")
    second = asked_now(reader, long)
    wrapped = dataclasses.replace(long, question="Confirm Goal Draft for the scratch fixture store and its",
                                  context=("index", *long.context))             # as pi-goal-x wraps it at 58
    narrow = screen(frame(wrapped, 1, width=58))
    assert look(reader, narrow) == (UNFIT, "hint") and asked_now(reader, long).call_id == second.call_id


def test_the_store_is_asked_for_the_sequence_only_at_the_first_frame_whole(monkeypatch):
    """Every call that runs long is a waiting call to this reader, a command's among them: no look of its pane that
    shows no frame whole asks the store anything, and one look that does asks it once (the review of CC-231)."""
    asked = []
    monkeypatch.setattr(selectscreen, "_stored", lambda reader, session_id, call_id: asked.append(call_id) or 1)
    reader = held()
    for lines in (composer(), composer(), two_pointers(), screen(frame(DRAFT, 1, width=40))):
        look(reader, lines)
    assert asked == []
    asked_now(reader)
    look(reader, composer())
    asked_now(reader)
    assert asked == ["k1"]


def keep(ctx, call_id, number, state, dialog=DRAFT):
    """The item of `dialog`'s question under the call `call_id` at the sequence `number`, stored in `state`."""
    asked = asked_on(call_id, "codemode", AT, selectbox.read(drawn(dialog, dialog.opens)), number)
    item = shape_select_dialog(PI, asked, positron_hosts=(), first_seen=CTX_NOW)
    put_item(ctx.db, {**item, "state": state}, CTX_NOW, ctx.tag_key)
    return asked.call_id


def kept_nothing(ctx):
    """A reader that keeps nothing of any call, as after a restart, with the context's store."""
    return types.SimpleNamespace(_screens={}, _ctx=ctx)


@pytest.mark.parametrize("kept, seq", [
    ((), 1),
    (((1, "open"),), 1),
    (((1, "held"),), 1),                                                        # his answer on its way
    (((1, "answered"),), 2),                                                    # the gateway's Enter went
    (((1, "uncertain"), (2, "open")), 2),                                       # asked again at once
    (((1, "uncertain"), (2, "uncertain")), 3),
    (((1, "resolved_elsewhere"),), 1),                                          # comes back where it is asked
    # Two questions of one sequence, the store giving them in its own order: the Enter's on each of them in turn
    (((1, "resolved_elsewhere"), (1, "answered", QUEST)), 2),
    (((1, "answered"), (1, "resolved_elsewhere", QUEST)), 2),
])
def test_a_reader_that_kept_nothing_begins_the_calls_sequence_where_the_store_left_it(tmp_path, kept, seq):
    """A restart, a round that did not list the session, or a record that could not be read takes the reader's
    memory: the store says where the call's sequence stood, by every question of the call that it holds, whichever
    it gives first (the review of CC-231)."""
    ctx = make_ctx(tmp_path)
    for number, state, *dialog in kept:
        keep(ctx, "k1", number, state, *dialog)
    keep(ctx, "k2", 9, "answered")                                              # another call's, which is not
    assert seq_of(asked_now(kept_nothing(ctx)).call_id) == seq


@pytest.mark.parametrize("state", ["sending", "uncertain", "marked_read"])
def test_the_gateways_enter_is_kept_in_the_store_whatever_its_item_reads_later(tmp_path, state):
    """The store's note of the gateway's Enter, written as it goes (`answered`), and not the item's state: an item
    still `sending` while its executor reads what came of Enter, and one that John marked read after it was
    `uncertain` (the review of CC-231)."""
    ctx = make_ctx(tmp_path)
    asked_id = keep(ctx, "k1", 1, state)
    assert seq_of(asked_now(kept_nothing(ctx)).call_id) == (2 if state == "uncertain" else 1)   # by its state
    answered(kept_nothing(ctx), SID, asked_id)
    assert seq_of(asked_now(kept_nothing(ctx)).call_id) == 2


def test_a_question_whose_id_the_item_cut_is_its_calls_still(tmp_path):
    """An item keeps 200 characters of a question's id (`shape.piask.CALL_ID_MOST`): a long call's question is the
    call's as far as the item keeps it, and a short call's is its own call's only, never a longer one's that it
    begins (the review of CC-231)."""
    ctx = make_ctx(tmp_path)
    long = "call_" + "7c536e13" * 24
    asked_id = keep(ctx, long, 1, "answered")
    assert len(get_item(ctx.db, native_id(SID, asked_id))["native"]["tool_use_id"]) == CALL_ID_MOST < len(asked_id)
    keep(ctx, "k1", 4, "answered")
    assert seq_of(asked_now(kept_nothing(ctx), reading=waiting(script(long))).call_id) == 2
    assert seq_of(asked_now(kept_nothing(ctx), reading=waiting(script("k10"))).call_id) == 1



def test_a_dialog_between_two_askings_of_another_makes_three_questions():
    reader = held()
    first, between = asked_now(reader), asked_now(reader, QUEST, 2)
    third = asked_now(reader)
    assert len({first.call_id, between.call_id, third.call_id}) == 3 and seq_of(third.call_id) == 3


def test_a_question_rewrapped_or_its_pointer_moved_is_the_same_question():
    reader = held()
    first = asked_now(reader)
    rewrapped = dataclasses.replace(DRAFT, context=(*DRAFT.context[:-1], "[ ] t2: Run the", "scratch tests"))
    assert look(reader, drawn(rewrapped)) == (unknown(ONCE), None)              # its lines changed: looked at again
    reading, _ = look(reader, drawn(rewrapped, 3))
    assert reading.asked.call_id == first.call_id and reading.asked.pointer == 3


def test_a_dialog_never_made_a_question_is_not_counted_gone():
    reader = held()
    assert look(reader, drawn()) == (unknown(ONCE), None)
    look(reader, composer())                                                    # a flash, and gone
    assert seq_of(asked_now(reader).call_id) == 1


def test_the_gateways_own_enter_ends_the_questions_sequence_though_no_look_saw_it_gone():
    reader = held()
    first = asked_now(reader)
    answered(reader, SID, first.call_id)
    again = asked_now(reader)                                                   # asked again at once
    assert seq_of(again.call_id) == 2
    answered(reader, SID, first.call_id)                                        # an older word changes nothing
    assert look(reader, drawn())[0].asked.call_id == again.call_id
    other = held()
    answered(other, SID, first.call_id)                                         # a reader that kept nothing
    assert seq_of(asked_now(other).call_id) == 2
    answered(None, SID, first.call_id)                                          # and no reader at all


# The item.

def asked_of(dialog=DRAFT, pointer=1):
    reader = held()
    look(reader, drawn(dialog, pointer))
    return look(reader, drawn(dialog, pointer))[0].asked


def options_of(item):
    return [(one["key"], one["label"], one["description"], one["recommended"], one["enabled"])
            for one in item["options"]]


def test_a_goal_drafts_item_is_a_poll_of_its_rows_with_the_star_and_says_its_session_and_tool():
    asked = asked_of()
    item = shape_select_dialog(PI, asked, positron_hosts=(), first_seen=CTX_NOW)
    assert item["id"] == native_id(SID, asked.call_id) and item["kind"] == "poll" and is_select(item)
    assert item["ask"] == "Confirm Goal Draft" and options_of(item) == [
        ("1", "Confirm", "create this goal now", True, True), ("2", "Continue chatting", "keep refining", False, True),
        ("3", "Cancel", "discard this draft", False, True)]
    said, fenced = item["context"].split("\n\n", 1)
    assert said == READ.format(title="pi-work", tool="codemode")
    assert fenced.split("\n") == ["```text", *DRAFT.context, "```"]
    assert "uditor" not in item["context"]                                     # J254: the auditor is the gateway's
    assert item["risk"] == {"level": "risky", "rule": GOAL_RULE, "context_word": None}
    assert item["marks"]["needs_pane"] is None and item["escapes"]["reply"]["enabled"] is False
    assert is_draft(asked) and confirms(item) == "1"


def test_a_questionnaires_tab_offers_no_row_of_his_own_answer_and_is_never_confirmed():
    asked = asked_of(QUEST, 2)
    item = shape_select_dialog(PI, asked, positron_hosts=(), first_seen=CTX_NOW)
    assert [one["label"] for one in item["options"]] == ["The scratch store", "The archive store", "Both stores"]
    assert [one["recommended"] for one in item["options"]] == [False, True, False]
    assert item["risk"]["rule"] == SELECT_RULE and not is_draft(asked) and confirms(item) is None


@pytest.mark.parametrize("change", [
    {"options": (("Confirm now", "create this goal now"), ("Cancel", None))},     # no title exactly Confirm
    {"options": (("Confirm", None), ("Confirm", "again"))},                     # two of them
    {"question": "Confirm Goal Draft?"},                                         # not the proposal's question
    {"auditor": None},                                                           # no auditor to turn on
])
def test_a_dialog_whose_titles_are_not_exact_is_never_confirmed(change):
    item = shape_select_dialog(PI, asked_of(dataclasses.replace(DRAFT, **change)), positron_hosts=(),
                               first_seen=CTX_NOW)
    assert confirms(item) is None


def test_a_word_of_the_vocabulary_raises_the_floor_and_confirms_nothing():
    dialog = dataclasses.replace(DRAFT, options=(("Confirm", f"then {VOCAB[0]}"), *DRAFT.options[1:]))
    item = shape_select_dialog(PI, asked_of(dialog), positron_hosts=(), first_seen=CTX_NOW)
    assert item["risk"]["level"] == "protected" and confirms(item) is None


def test_an_item_disabled_or_of_another_kind_is_never_confirmed():
    item = shape_select_dialog(PI, asked_of(), positron_hosts=(), first_seen=CTX_NOW)
    item["options"][0]["enabled"] = False
    assert confirms(item) is None
    other = dict(item, native={**item["native"], "tool_use_id": "call_1"})
    assert not is_select(other) and confirms(other) is None


def test_a_session_with_no_terminal_says_so_and_nothing_answers_it():
    session = dataclasses.replace(PI, tmux_session=None)
    item = shape_select_dialog(session, asked_of(), positron_hosts=(), first_seen=CTX_NOW)
    assert item["marks"]["needs_pane"] == NO_TERMINAL and not any(one["enabled"] for one in item["options"])
    assert confirms(item) is None


def test_no_line_of_the_dialogs_context_can_end_its_block():
    dialog = dataclasses.replace(DRAFT, context=("A line with ``` three", "````", "and `one`"))
    item = shape_select_dialog(PI, asked_of(dialog), positron_hosts=(), first_seen=CTX_NOW)
    block = item["context"].split("\n\n", 1)[1].split("\n")
    assert block[0] == "`````text" and block[-1] == "`````" and block[1:-1] == list(dialog.context)


# The background reader and the engine.

def made(tmp_path, dialog=DRAFT, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = SelectPane(tmp_path / "pi", dialog, **pane)
    ctx.catalog = Catalog(PI)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: PI}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    return ctx, scripted


def read(ctx, rounds=1):
    async def go():
        for _ in range(rounds):
            await ctx.pinative.refresh_local()
        wardenscreen.stop(ctx.pinative)
    run(go())
    return ctx.pinative.readings()[SID][0]


def stored(ctx):
    return [item for item in open_items(ctx.db) if item["id"].startswith("page:")]


def test_the_reader_makes_the_question_at_its_third_round_and_the_engine_shows_it(tmp_path):
    ctx, pane = made(tmp_path)
    assert read(ctx).state == "none"                                           # the calls, first read: no look
    assert read(ctx) == unknown(ONCE)                                          # the dialog, first seen
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.question == "Confirm Goal Draft"
    run(ctx.engine.tick())
    [item] = stored(ctx)
    assert item["id"] == native_id(SID, reading.asked.call_id) and item["stream"] is not None
    assert item["state"] == "open" and confirms(item) == "1" and pane.keys == []


@pytest.mark.parametrize("ends", ["result", "gone", "another"])
def test_the_item_leaves_when_the_dialog_leaves_the_pane_or_the_call_has_its_result(tmp_path, ends):
    ctx, pane = made(tmp_path)
    read(ctx, 3)
    run(ctx.engine.tick())
    [item] = stored(ctx)
    if ends == "result":
        pane.dialog = None
        pane.entries.append(ran("k1", "codemode", "Script completed"))
        pane.save()
    elif ends == "gone":
        pane.dialog = None
        assert read(ctx) == unknown(ONCE)                                     # one look with no frame: no change
        run(ctx.engine.tick())
        assert get_item(ctx.db, item["id"])["state"] == "open"
    else:
        pane.dialog, pane.pointer = QUEST, 2
        assert read(ctx) == unknown(ONCE)                                     # another dialog, first seen: no change
        run(ctx.engine.tick())
        assert get_item(ctx.db, item["id"])["state"] == "open"
    read(ctx)
    run(ctx.engine.tick())
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["reason"]["code"]) == ("resolved_elsewhere", None, "answered_in_pane")
    assert [one["ask"] for one in stored(ctx)] == ([QUEST.question] if ends == "another" else [])


def test_a_look_that_cannot_be_had_closes_nothing(tmp_path):
    ctx, pane = made(tmp_path)
    read(ctx, 3)
    run(ctx.engine.tick())
    pane.fail.add("look")
    assert read(ctx) == unknown("screen-unread")                               # not the record's own `none`
    run(ctx.engine.tick())
    assert stored(ctx)[0]["state"] == "open"
    pane.fail.clear()
    assert read(ctx).state == "pending"


def test_a_dialog_seen_once_and_gone_makes_no_item(tmp_path):
    ctx, pane = made(tmp_path)
    read(ctx, 2)
    pane.dialog = None
    assert read(ctx).state == "none"
    run(ctx.engine.tick())
    assert stored(ctx) == []


def unseen(caplog):
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [line["cause"] for line in logged if line["event"] == "pinative.warden_unseen" and line["cause"] != "no-dialog"]


@pytest.mark.parametrize("shown", ["printed keys", "printed frame"])
def test_a_line_like_the_keys_printed_during_a_long_call_is_no_question_and_never_healths(tmp_path, caplog, shown):
    """A command or a script that prints a line like the keys', or a whole frame, over Pi's editor: the record's
    own `none`, as before CC-231, and no unread session after DIALOG_UNREAD_AFTER_S (the review of CC-231)."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    printed = [PRINTED] if shown == "printed keys" else frame(DRAFT, 1)
    pane.lines = [*composer()[:3], *printed, *composer()[3:]]
    assert read(ctx, 2).state == "none"
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    assert read(ctx).state == "none" and ctx.pinative.unread_sessions(ctx.clock.now()) == []
    run(ctx.engine.tick())
    assert stored(ctx) == [] and unseen(caplog) == []
    assert "Goal Draft" not in caplog.text and "scratch" not in caplog.text and "command" not in caplog.text


@pytest.mark.parametrize("part", ["two pointers", "the real capture of 50"])
def test_a_part_of_the_frame_at_the_panes_foot_is_health_s_unread_session_and_makes_no_item(tmp_path, caplog,
                                                                                            part):
    """A dialog that waits on John and that no item can show, as pi-goal-x's keys' line cut by a pane of 50
    columns (`fixtures/goal_draft.json`, `draft-50x40-p1`): `unknown`, `screen-unfit`, logged once by its cause
    and no word of it, and one of Health's unread sessions, `dialog_unread`, after DIALOG_UNREAD_AFTER_S (J99;
    the review of CC-231)."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    pane.lines, cause = PARTS[part][0](), PARTS[part][1]
    assert read(ctx).state == "none"                                           # the calls, first read: no look
    assert read(ctx) == UNFIT
    assert ctx.pinative.unread_sessions(ctx.clock.now()) == []
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    assert read(ctx) == UNFIT
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, "dialog_unread")]
    run(ctx.engine.tick())
    assert stored(ctx) == [] and unseen(caplog) == [cause]
    assert "Goal Draft" not in caplog.text and "scratch" not in caplog.text


def test_a_question_whose_pane_narrows_under_the_keys_line_stays_open_and_comes_back_the_same(tmp_path):
    """The pane narrowed to 50 columns, where pi-goal-x cuts its keys' line (`draft-50x40-p1`): a part of the
    frame, which closes nothing, and the same question once the pane is wide again (the review of CC-231)."""
    ctx, pane = made(tmp_path)
    read(ctx, 3)
    run(ctx.engine.tick())
    [item] = stored(ctx)
    pane.lines = list(DRAFTS["draft-50x40-p1"])
    for _ in range(3):
        assert read(ctx) == UNFIT
        run(ctx.engine.tick())
        assert get_item(ctx.db, item["id"])["state"] == "open"
    pane.lines = None
    assert read(ctx) == unknown(ONCE)
    assert read(ctx).asked.call_id == item["native"]["tool_use_id"]
    run(ctx.engine.tick())
    assert [(one["id"], one["state"]) for one in stored(ctx)] == [(item["id"], "open")]


def test_the_scripts_next_question_with_a_row_wrapped_withdraws_the_answered_drafts_item_at_once(tmp_path, caplog):
    """The draft answered at the terminal, and the script's next question at once, a row of it wrapped, which
    pi-goal-x's reader of its questionnaire reads whole, as the script's: the draft's item is withdrawn at the
    first look, never left to take a tap that no dialog stands for, and Health has the dialog that no item can
    show after DIALOG_UNREAD_AFTER_S (the review of CC-231)."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    read(ctx, 3)
    run(ctx.engine.tick())
    [item] = stored(ctx)
    pane.lines = quest_wrapped()
    assert read(ctx).state == "none"                                           # the record's own
    run(ctx.engine.tick())
    left = get_item(ctx.db, item["id"])
    assert (left["state"], left["stream"], left["reason"]["code"]) == ("resolved_elsewhere", None, "answered_in_pane")
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    assert read(ctx) == UNFIT
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, "dialog_unread")]
    run(ctx.engine.tick())
    assert stored(ctx) == [] and unseen(caplog) == [SCRIPT]
    assert "scratch" not in caplog.text and "Goal Draft" not in caplog.text


def test_a_far_sessions_dialog_is_read_the_same(tmp_path):
    session = dataclasses.replace(PI, host="clio", remote="clio")
    ctx, pane = made(tmp_path, far=True)
    ctx.catalog = Catalog(session)
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)

    async def go():
        for _ in range(3):
            await ctx.pinative.refresh_remotes()
    run(go())
    reading = ctx.pinative.readings()[SID][0]
    assert reading.state == "pending" and reading.asked.question == "Confirm Goal Draft"
    steps = [argv[10] for argv, stdin in pane.calls if stdin is not None and argv[10:11] == ["look"]]
    assert len(steps) == 2                                                     # two looks, one a round from the second
