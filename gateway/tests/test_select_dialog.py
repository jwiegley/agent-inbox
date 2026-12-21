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
from agent_inbox.readers import goaldialogs, wardenscreen
from agent_inbox.readers.pinative import DIALOG_UNREAD, DIALOG_UNREAD_AFTER_S, PiNative, Reading, unknown
from agent_inbox.readers.selectscreen import ONCE, SCRIPT, SELECT_CALL, after, call_of, select_call, waiting_call
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.risk import VOCAB
from agent_inbox.shape.selectdialog import (GOAL_RULE, READ, SELECT_RULE, confirms, is_draft, is_select,
                                            shape_select_dialog)
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NO_TERMINAL
from tests.fakes import FakeSources
from tests.goalpanes import screen as quest_screen
from tests.helpers import CTX_NOW, make_ctx, run
from tests.selectpanes import DRAFT, QUEST, SelectPane, frame, screen, script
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
    assert look(reader, drawn(), found=found, why=why) == (found, why) and reader._screens == {}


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
    assert look(reader, composer()) == (None, goaldialogs.NO_DIALOG) and reader._screens == {}
    assert look(reader, drawn()) == (unknown(ONCE), None)                       # a first look again


def test_two_calls_that_wait_are_no_dialog_of_either():
    reader = held()
    assert look(reader, drawn(), reading=waiting(script(), call("c1"))) == (UNFIT, "match")
    assert look(reader, drawn(), reading=waiting(script(), call("c1"))) == (UNFIT, "match")
    assert waiting_call(waiting(script())) == ("k1", "codemode") and waiting_call(waiting()) is None


def test_a_part_of_the_frame_is_unfit_by_the_readers_own_word():
    lines = drawn()
    lines[[at for at, line in enumerate(lines) if line.startswith("  2. ")][0]] = "> 2. Continue chatting \u2014 keep refining"
    reader = held()
    assert look(reader, lines) == (UNFIT, "pointer") and reader._screens == {}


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


def test_a_part_of_the_frame_reaches_health_and_the_log_names_no_word(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path)
    lines = drawn()
    lines[[at for at, line in enumerate(lines) if line.startswith("  3. ")][0]] = "> 3. Cancel \u2014 discard this draft"
    pane.lines = lines
    assert read(ctx, 2) == UNFIT
    ctx.clock.advance(DIALOG_UNREAD_AFTER_S)
    read(ctx)
    assert [(one["session_id"], one["cause"]) for one in ctx.pinative.unread_sessions(ctx.clock.now())] == [
        (SID, DIALOG_UNREAD)]
    logged = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(line["event"], line["cause"]) for line in logged if line["event"] == "pinative.warden_unseen"] == [
        ("pinative.warden_unseen", "pointer")]
    assert "Goal Draft" not in caplog.text and "scratch" not in caplog.text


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
