"""A Pi question's box that stands at its editor of a typed answer (the contracts' C8.15, C8.19; CC-168): the
record says only that the call is pending, so the reader looks at the pane, and the item says where the box
stands, while its Reply stays enabled; an editor that holds words takes nothing. At the empty editor an option's
tap is taken and typed as the option's label, his typed answer (CC-196; John's J237): the item's options stay
live and say so, and the gateway looks at the pane before it carries such a tap, so that one that finds the
list come back is the selection it is; a look that read no pane chooses no path, and the tap is kept for its
next try with no key sent (CC-203). The pane is the scripted one of
`tests.test_typed_answer`, drawn as real captures show the box and its editor (`fixtures/pi_typed.json`,
`fixtures/pi_input_form.json`); the reader is the gateway's own."""
import dataclasses
import json
import logging
from pathlib import Path

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native, pibox
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import FAR_LOOK_EVERY_S, Asked, PiNative, Reading, judge
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.shape.piask import native_id, shape_pi_ask
from agent_inbox.store import get_item
from agent_inbox.vocab import EDITOR_HOLDS, EDITOR_OPEN, NATIVE_NOT_SENT, NOT_DELIVERED_FINAL, TYPED_ANSWER
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.piboxes import editor
from tests.piboxes import screen as pi_screen
from tests.test_native_answer import CLIO, Catalog, answer, receipt, records
from tests.test_piasks import PI, SID
from tests.test_pinative import ask, assistant, chosen
from tests.test_pinative import lines as pi_lines
from tests.test_typed_answer import ASKING, OPTIONS, TEXT, Editing, freeform, made_pi, reply

ID = native_id(SID, "call_1")
FORM = json.loads((Path(__file__).parent / "fixtures" / "pi_input_form.json").read_text())["runs"]
STORE = Asked("call_1", None, "Which fixture store should the notes go to?", "Only one store is indexed.",
              (("The scratch store", "Where drafts go"), ("The archive store", None), ("Both stores", None)))
ON = {"enabled": True, "via": "native-text", "reason": None}


pytestmark = pytest.mark.usefixtures("no_waits")


def made(tmp_path, session=PI, **pane):
    """A context whose reader is the gateway's own, over a scripted pane with the box of one question."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Editing(tmp_path / "pi", question=ASKING, options=OPTIONS, **pane)
    scripted.result = lambda text: freeform(scripted.call_id, text)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.device = enrol(ctx)
    return ctx, scripted


def read(ctx):
    """One round of the reader, and what it keeps of the session."""
    run(ctx.pinative.refresh_local())
    return ctx.pinative.readings()[SID][0]


def looks(pane):
    return sum(argv[2] == "display-message" for argv, _ in pane.calls if argv[0] == "tmux")


def shot(name):
    return [line.rstrip() for line in FORM[name]["screen"]]


# The real box, at its editor.

@pytest.mark.parametrize("name, holds", [("box-editor-empty", ""), ("box-editor-digit", "2"), ("box-editor-up", "2"),
                                         ("box-editor-down", "2"), ("box-editor-erased", ""),
                                         ("box-editor-words", "Neitherstore"), ("box-editor-again", "Neitherstore"),
                                         ("box-editor-more", "Neitherstoreatall")])
def test_the_real_editor_is_read_as_this_questions_with_the_words_it_holds(name, holds):
    assert pibox.read_box(shot(name)) is None                        # no list of options is on the screen there
    assert native.pi_editor(["0 0 %7", *shot(name)], STORE) == holds
    assert native.pi_editor(["0 0 %7", *shot(name)], dataclasses.replace(STORE, question="Another one?")) is None


@pytest.mark.parametrize("name", ["box-open", "box-editor-escaped", "box-list-digit-after", "box-list-up-up",
                                  "box-editor-answered", "box-escaped", "open", "fresh"])
def test_a_real_screen_that_shows_the_list_or_no_box_shows_no_editor(name):
    assert native.pi_editor(["0 0 %7", *shot(name)], STORE) is None


def test_escape_in_the_real_editor_goes_back_to_the_list_and_keeps_its_words_out_of_sight():
    back = shot("box-editor-escaped")
    assert pibox.read_box(back) is not None and "Neither" not in "".join(back)
    assert native.pi_editor(["0 0 %7", *shot("box-editor-again")], STORE) == "Neitherstore"


# What the reader's look adds to the record's reading.

def test_the_reader_looks_once_a_round_and_says_where_the_box_stands(tmp_path):
    ctx, pane = made(tmp_path)
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.editor is None and looks(pane) == 1
    pane.editing = True
    assert read(ctx).asked.editor == "empty" and looks(pane) == 2    # the record as it was: looked at again
    pane.text = "left here"
    assert read(ctx).asked.editor == "words"
    pane.editing = False                                             # Escape at the terminal: the list again
    assert read(ctx).asked.editor is None and looks(pane) == 4
    assert read(ctx) == dataclasses.replace(reading)                 # and the reading is the record's own again


@pytest.mark.parametrize("spoil", ["other", "fail", "scrolled", "dead", "gone"])
def test_a_look_that_shows_no_editor_of_this_question_adds_nothing_and_closes_nothing(tmp_path, spoil):
    ctx, pane = made(tmp_path)
    pane.editing = True
    assert read(ctx).asked.editor == "empty"
    if spoil == "other":
        pane.shown = lambda: pi_screen(editor("Another question?", ""))
    elif spoil == "fail":
        pane.fail = {"look"}
    elif spoil == "scrolled":
        pane.mode = "1"
    elif spoil == "dead":
        pane.dead = "1"
    else:
        pane.shown = lambda: ["pi 1.8  ~/work", "", "> Pick a store for me."]
    reading = read(ctx)
    assert reading.state == "pending" and reading.asked.call_id == "call_1" and reading.asked.editor is None


def unlooked(tmp_path, asked, session=PI):
    ctx, pane = made(tmp_path, session)
    pane.editing = True
    before = len(pane.calls)
    kept = run(ctx.pinative._screened(session, Reading("pending", asked)))
    return kept, len(pane.calls) - before


@pytest.mark.parametrize("change", [
    {"options": ()}, {"freeform": False}, {"multiple": True}, {"overlay": True}, {"question": None},
    {"options": (("Only one", None),)}, {"batch": (("Which?", None, (("a", None), ("b", None))),)}])
def test_no_pane_is_looked_at_for_a_call_whose_box_has_no_editor_to_stand_at(tmp_path, change):
    asked = dataclasses.replace(Asked("call_1", None, ASKING, None, (("SQLite", None), ("Postgres", None))), **change)
    kept, commands = unlooked(tmp_path, asked)
    assert commands == 0 and kept.asked == asked


def test_no_pane_is_looked_at_for_a_session_with_no_terminals_name(tmp_path, caplog):
    import logging
    caplog.set_level(logging.INFO, logger="agent_inbox")
    asked = Asked("call_1", None, ASKING, None, (("SQLite", None), ("Postgres", None)))
    kept, commands = unlooked(tmp_path, asked, dataclasses.replace(PI, tmux_session="a b;c"))
    assert commands == 0 and kept.asked.editor is None
    assert not [record for record in caplog.records if "look_failed" in record.getMessage()]   # none was tried


def test_a_far_sessions_pane_is_looked_at_by_one_step_and_no_more_than_once_in_two_minutes(tmp_path):
    ctx, pane = made(tmp_path, CLIO)
    pane.editing = True
    reading = judge(pi_lines(*pane.entries), whole=True)
    assert FAR_LOOK_EVERY_S == 120.0

    def screened(of=reading):
        return run(ctx.pinative._screened(CLIO, of)).asked.editor

    assert screened() == "empty" and len(pane.calls) == 1 and pane.calls[0][0][0] == pinative.SSH
    pane.editing = False
    ctx.clock.advance(FAR_LOOK_EVERY_S - 1)
    assert screened() == "empty" and len(pane.calls) == 1            # what the last look said, and no command
    ctx.clock.advance(1)
    assert screened() is None and len(pane.calls) == 2
    pane.editing = True
    other = dataclasses.replace(reading, asked=dataclasses.replace(reading.asked, call_id="call_2"))
    assert screened(other) == "empty" and len(pane.calls) == 3       # another call: looked at at once
    pane.fail = {"look"}
    ctx.clock.advance(FAR_LOOK_EVERY_S)
    assert screened(other) is None and len(pane.calls) == 4          # a look that failed says nothing
    pane.fail = set()
    ctx.clock.advance(FAR_LOOK_EVERY_S - 1)
    assert screened(other) is None and len(pane.calls) == 4          # and its two minutes hold all the same
    ctx.clock.advance(1)
    assert screened(other) == "empty" and len(pane.calls) == 5
    pane.mode = "1"                                                  # so for a pane scrolled back, which shows nothing:
    ctx.clock.advance(FAR_LOOK_EVERY_S)
    assert screened(other) is None and len(pane.calls) == 6
    for _ in range(4):                                               # one ssh command in two minutes, not one a round
        ctx.clock.advance(30)
        assert screened(other) is None
    assert len(pane.calls) == 7


def test_this_hosts_pane_is_looked_at_every_round_and_the_look_is_not_logged(tmp_path):
    ctx, pane = made(tmp_path)
    for count in (1, 2, 3):
        read(ctx)
        assert looks(pane) == count
    assert pane.quiets == [True] * 3                                 # a standing look: no line of the log a round
    run(ctx.engine.tick())
    assert reply(ctx, TEXT, ID)[0] == 202 and receipt(ctx)["state"] == "recorded"
    assert pane.quiets[3:] and not any(pane.quiets[3:])              # an answer's own commands are logged as ever


@pytest.mark.parametrize("broken", ["pi_editor", "unseen"])
def test_an_error_in_the_reading_of_a_look_is_that_sessions_alone_and_ends_no_round(tmp_path, monkeypatch, broken):
    ctx, pane = made(tmp_path)
    pane.editing = True
    monkeypatch.setattr(native, broken, lambda *given: 1 / 0)
    reading = read(ctx)                                              # the round goes on, and the record is believed
    assert reading.state == "pending" and reading.asked.editor is None
    monkeypatch.undo()
    assert read(ctx).asked.editor == "empty"


def test_a_far_look_whose_reading_fails_is_kept_for_its_two_minutes_like_any_other(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made(tmp_path, CLIO)
    pane.editing = True
    reading = judge(pi_lines(*pane.entries), whole=True)
    monkeypatch.setattr(native, "pi_editor", lambda *given: 1 / 0)
    for _ in range(3):
        assert run(ctx.pinative._screened(CLIO, reading)).asked.editor is None
        ctx.clock.advance(30)
    assert len(pane.calls) == 1                                      # one command, and one line of the log
    assert [json.loads(one.getMessage())["error"] for one in caplog.records
            if "look_failed" in one.getMessage()] == ["zerodivisionerror"]
    monkeypatch.undo()
    ctx.clock.advance(FAR_LOOK_EVERY_S - 90)
    assert run(ctx.pinative._screened(CLIO, reading)).asked.editor == "empty" and len(pane.calls) == 2


def test_where_the_box_stands_never_changes_which_of_the_calls_item_and_a_card_is_the_row():
    from agent_inbox import piasks
    from agent_inbox.model import option
    card = {"state": "open", "stream": "blocking", "marks": {"needs_pane": None},
            "options": [option("1", "SQLite", None, enabled=True, disabled_reason=None)]}
    for editor in (None, "empty", "words"):
        assert piasks._card_is_row(shaped(editor=editor), [card]) is False, editor
    assert piasks._card_is_row(shaped(multiple=True), [card]) is True           # what the inbox does not answer
    for reason in (EDITOR_OPEN, EDITOR_HOLDS):                       # by either of the look's lines, and no other
        item = shaped(editor="words")
        item["options"] = [{**one, "disabled_reason": reason} for one in item["options"]]
        assert piasks._answers(item) is True and piasks._card_is_row(item, [card]) is False
    item["options"] = [{**one, "disabled_reason": TYPED_ANSWER} for one in item["options"]]
    assert piasks._answers(item) is False and piasks._card_is_row(item, [card]) is True
    assert piasks._answers({**shaped(editor="words"), "options": None}) is False


# What the item says.

def shaped(**call):
    asked = dataclasses.replace(
        Asked("call_1", None, ASKING, None, (("SQLite", "One file."), ("Postgres", None))), **call)
    return shape_pi_ask(PI, asked, positron_hosts=(), first_seen=CTX_NOW)


def test_at_an_empty_editor_each_option_stays_live_and_the_item_says_that_a_tap_is_typed():
    item = shaped(editor="empty")
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(True, None)] * 2
    assert item["options_via"] == "native-text"                      # CC-196: a tap is typed as its option's label
    assert item["escapes"]["reply"] == ON and item["marks"]["needs_pane"] is None
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    # But for that one key it is the item of the box at its list: the same options, digest and all
    at_list = shaped()
    assert {**item, "options_via": None} == {**at_list, "options_via": None} and "options_via" not in at_list


def titled(*titles, **call):
    return shaped(options=tuple((title, None) for title in titles), **call)


def test_at_an_empty_editor_only_a_label_that_is_typed_as_the_sessions_own_title_stays_live():
    assert EDITOR_OPEN == "The box is at its typed answer: reply in words"
    secret = "Use sk-ant-api03-" + "A" * 48
    item = titled("SQLite", "Two  spaces", "x" * 501, "tab\there", secret, "zero\u200bwidth", " Trimmed ", "/model",
                  "caf\u00e9 \u2014 ok", editor="empty")
    assert [one["enabled"] for one in item["options"]] == [True, False, False, False, False, False, True, True, True]
    assert {one["disabled_reason"] for one in item["options"] if not one["enabled"]} == {EDITOR_OPEN}
    assert item["options"][6]["label"] == "Trimmed" and item["options_via"] == "native-text"
    assert secret not in json.dumps(item) and "zerowidth" in json.dumps(item)   # served cleaned, and never typed so
    # At the list every one of them is a digit's, as it was
    assert [one["enabled"] for one in titled("SQLite", "Two  spaces", "x" * 501, secret)["options"]] == [True] * 4
    # An option past the ninth is no digit's at the list, and so none that a tap answers at the editor
    many = titled(*(f"Store {n}" for n in range(1, 12)), editor="empty")
    assert [one["disabled_reason"] for one in many["options"]] == [None] * 9 + [EDITOR_OPEN] * 2
    assert [one["disabled_reason"] for one in titled(*(f"Store {n}" for n in range(1, 12)))["options"]] == \
        [None] * 9 + ["Answer at the terminal"] * 2
    # With no label that is typed the item is CC-168's: every option disabled, and no word of a tap
    none = titled("Two  spaces", "x" * 501, editor="empty")
    assert [one["disabled_reason"] for one in none["options"]] == [EDITOR_OPEN] * 2 and "options_via" not in none
    assert none["escapes"]["reply"] == ON


def test_types_whole_is_a_typed_answers_own_rule_and_the_sessions_own_title():
    from agent_inbox.shape.piask import types_whole
    assert types_whole("Postgres", "Postgres") and types_whole("Postgres", "  Postgres\n")
    assert not types_whole("Postgres", "Postgre\u200bs") and not types_whole("Postgres", "postgres")
    assert not types_whole("", "") and not types_whole("a  b", "a  b") and not types_whole("a\nb", "a\nb")
    assert types_whole("x" * 500, "x" * 500) and not types_whole("x" * 501, "x" * 501)
    assert not types_whole(None, "x") and not types_whole("x", None)


def test_an_item_that_no_look_says_stands_at_an_empty_editor_has_no_such_key():
    for call in ({}, {"editor": "words"}, {"editor": "empty", "freeform": False}, {"editor": "empty", "multiple": True},
                 {"editor": "empty", "overlay": True}, {"options": ()},
                 {"editor": "empty", "batch": (("Which?", None, (("a", None), ("b", None))),)}):
        assert "options_via" not in shaped(**call), call
    # A box with no row of a typed answer has no editor for the gateway to type into: CC-168's lines, were one seen
    closed = shaped(editor="empty", freeform=False)
    assert [one["disabled_reason"] for one in closed["options"]] == [EDITOR_OPEN] * 2
    from agent_inbox.shape.claudeask import shape_claude_ask  # no other shaper says where a box stands
    from agent_inbox.shape.piask import shape_native
    plain = shape_native(PI, "call_1", None, "Which?", None, [("a", None), ("b", None)], positron_hosts=(),
                         first_seen=CTX_NOW, needs=None, typed=True, editor="empty")
    assert [one["disabled_reason"] for one in plain["options"]] == [EDITOR_OPEN] * 2 and "options_via" not in plain
    assert shape_claude_ask is not None


def test_the_withheld_form_and_a_round_that_says_nothing_take_the_key_away():
    from agent_inbox.engine import merge
    from agent_inbox.model import withhold
    item = shaped(editor="empty")
    assert "options_via" not in withhold(item) and withhold(item)["options"] is None
    stored = {**item, "seq": 3, "rev": 2}
    assert "options_via" not in merge(stored, shaped()) and merge(stored, shaped())["rev"] == 2
    assert merge(stored, shaped(editor="empty"))["options_via"] == "native-text"
    assert merge({**shaped(), "seq": 3, "rev": 2}, shaped(editor="empty"))["options_via"] == "native-text"
    assert "options_via" not in merge(stored, shaped(editor="words"))


def test_an_editor_that_holds_words_takes_nothing_from_the_inbox():
    item = shaped(editor="words")
    assert EDITOR_HOLDS == "Something is typed in the question's box: answer at the terminal"
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(False, EDITOR_HOLDS)] * 2
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": EDITOR_HOLDS}
    assert item["marks"]["needs_pane"] is None                       # it stays a row: the page hides what is marked


def test_a_box_at_its_list_is_shaped_as_it_was():
    item = shaped()
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(True, None)] * 2
    assert item["escapes"]["reply"] == ON and shaped() == shaped(editor=None)


def test_the_item_follows_the_readers_looks(tmp_path):
    ctx, pane = made(tmp_path)

    def item():
        read(ctx)
        run(ctx.engine.tick())
        got = get_item(ctx.db, ID)
        return [one["enabled"] for one in got["options"]], got["escapes"]["reply"]["enabled"], got["stream"]
    def via():
        return get_item(ctx.db, ID).get("options_via")
    assert item() == ([True, True, True], True, "blocking") and via() is None
    pane.editing = True
    assert item() == ([True, True, True], True, "blocking") and via() == "native-text"    # CC-196
    pane.text = "left here"
    assert item() == ([False, False, False], False, "blocking") and via() is None
    pane.text = ""
    assert item() == ([True, True, True], True, "blocking") and via() == "native-text"
    pane.editing = False
    assert item() == ([True, True, True], True, "blocking") and via() is None
    assert "options_via" not in get_item(ctx.db, ID)                 # the key is gone with the editor, not null


def test_at_the_editor_a_tap_on_an_option_whose_label_is_not_typed_is_refused_before_any_hold(tmp_path):
    ctx, pane = made(tmp_path)
    pane.options[1] = {"title": "Post  gres"}                        # a run of spaces: no line that is typed whole
    pane.entries[1] = assistant(ask(pane.call_id, question=pane.question, options=pane.options))
    pane.save()
    pane.editing = True
    read(ctx)
    run(ctx.engine.tick())
    status, body = answer(ctx, get_item(ctx.db, ID), "2", again=False)
    assert status == 422 and pane.keys == []
    # By the option's own reason, in the refusal's own code and line: not `This option needs the terminal.`
    assert (body["error"]["code"], body["error"]["reason"]) == ("editor_open", EDITOR_OPEN + ".")
    assert reply(ctx, TEXT, ID)[0] == 202
    assert pane.keys == [("type", TEXT), "Enter"] and receipt(ctx)["state"] == "recorded"
    assert get_item(ctx.db, ID)["reason"]["code"] == "answered_text"


def test_a_tap_on_an_option_under_an_editor_that_holds_words_is_refused_with_that_line(tmp_path):
    ctx, pane = made(tmp_path)
    pane.editing, pane.text = True, "left here"
    read(ctx)
    run(ctx.engine.tick())
    status, body = answer(ctx, get_item(ctx.db, ID), "2", again=False)
    assert status == 422 and pane.keys == [] and pane.text == "left here"
    assert (body["error"]["code"], body["error"]["reason"]) == ("editor_holds", EDITOR_HOLDS + ".")
    assert EDITOR_HOLDS + "." == "Something is typed in the question's box: answer at the terminal."


def test_the_two_refusals_say_what_the_disabled_options_already_read():
    from agent_inbox.vocab import REFUSALS
    assert REFUSALS["editor_open"] == (422, "The box is at its typed answer: reply in words.")
    assert REFUSALS["editor_holds"] == (422, "Something is typed in the question's box: answer at the terminal.")
    assert [REFUSALS[code][1].removesuffix(".") for code in ("editor_open", "editor_holds")] == [
        EDITOR_OPEN, EDITOR_HOLDS]


def test_a_reply_to_an_editor_that_holds_words_is_refused_at_the_call(tmp_path):
    ctx, pane = made(tmp_path)
    pane.editing, pane.text = True, "left here"
    read(ctx)
    run(ctx.engine.tick())
    status, body = reply(ctx, TEXT, ID)
    assert status == 422 and body["error"]["code"] == "not_answerable" and pane.keys == []


# An option's tap at the empty editor: sent as his typed answer, the option's label (CC-196; John's J237).

def stood(tmp_path, **pane):
    """A context whose item is that of the box at its empty editor, as the reader's look and a tick made it. The
    pane writes a typed answer's result from its editor, and a selection's from its list."""
    ctx, scripted = made(tmp_path, **pane)
    scripted.result = lambda words: (freeform if scripted.editing else chosen)(scripted.call_id, words)
    scripted.editing = True
    read(ctx)
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["options_via"] == "native-text"
    return ctx, scripted


def after_looks(pane, count, change):
    """Run `change` straight after the pane has been looked at `count` times from now: that look shows the pane
    as it stood, and the next one as `change` left it."""
    seen, shown = [], pane.shown

    def look():
        lines = shown()
        seen.append(1)
        if len(seen) == count:
            change()
        return lines
    pane.shown = look


def response(pane):
    return pane.entries[-1]["message"]["details"]["response"]


def test_a_tap_at_the_empty_editor_is_typed_as_its_options_label_and_recorded(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    before = looks(pane)
    status, body = answer(ctx, get_item(ctx.db, ID), "2", again=False)
    assert status == 202 and body["receipt"]["text"].startswith("Answered 2")
    # No key but the label and Enter: no digit, no arrow, no Escape, and nothing to open an editor that stands open
    assert pane.keys == [("type", "Postgres"), "Enter"] and not pane.open
    assert response(pane) == {"kind": "freeform", "text": "Postgres"}   # words, and no selection
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["reason"]["code"]) == ("answered", None, "answered_text")
    assert (item["answer"]["choice"], item["answer"]["text"], item["answer"]["path"]) == ("2", None, "screen")
    # The typing path's own proofs, by its records: the count of what was typed, and never a word of it
    assert [(one["status"], one.get("typed"), one.get("erased"), one.get("digits")) for one in records(ctx)] == [
        ("calling", None, None, None), ("answered", len("Postgres"), 0, 0)]
    said = [json.loads(one.getMessage()) for one in caplog.records if "native.tap_as_label" in one.getMessage()]
    assert [(one["target"], one["typed"]) for one in said] == [(ID, 8)]
    assert "Postgres" not in json.dumps(records(ctx)) + "".join(one.getMessage() for one in caplog.records)
    # One look says which path the answer takes; the path's own looks follow it
    assert looks(pane) - before >= 3


def test_each_option_is_typed_as_its_own_label(tmp_path):
    for key, label in (("1", "SQLite"), ("3", "Neither")):
        ctx, pane = stood(tmp_path / key)
        assert answer(ctx, get_item(ctx.db, ID), key, again=False)[0] == 202
        assert pane.keys == [("type", label), "Enter"] and response(pane) == {"kind": "freeform", "text": label}
        assert receipt(ctx)["state"] == "recorded"


def test_a_tap_given_at_the_editor_that_finds_the_list_is_the_selection_it_is(tmp_path):
    ctx, pane = stood(tmp_path)
    item = get_item(ctx.db, ID)
    pane.editing = False                                             # Escape at the terminal: the list again
    assert answer(ctx, item, "2", again=False)[0] == 202
    assert pane.keys == ["2", "Enter"] and response(pane) == {"kind": "selection", "selections": ["Postgres"]}
    assert receipt(ctx)["state"] == "recorded"
    stored = get_item(ctx.db, ID)
    assert (stored["state"], stored["reason"]["code"]) == ("answered", "answered")
    assert stored["reason"]["text"].startswith("Answered 2")


def test_a_list_that_comes_back_between_the_two_looks_gets_no_key_and_the_next_try_selects(tmp_path):
    from tests.test_redelivery import turn
    ctx, pane = stood(tmp_path)

    def back():
        pane.editing = False
    after_looks(pane, 1, back)                                       # the look that chose the path saw the editor
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and pane.open                             # no editor is opened for a tap, and nothing typed
    assert kept_as(receipt(ctx), "unbegun") == ("delivering", None, None)
    assert receipt(ctx)["text"].endswith("not delivered yet: stopped before any key was sent; trying again")
    assert [one["status"] for one in records(ctx)] == []            # no key, and so no call's record
    assert turn(ctx, 5.0) == [ID]                                    # C8.21's first try again, looked at afresh
    assert pane.keys == ["2", "Enter"] and response(pane) == {"kind": "selection", "selections": ["Postgres"]}
    assert receipt(ctx)["state"] == "recorded" and get_item(ctx.db, ID)["reason"]["code"] == "answered"


def test_a_tap_given_at_the_list_that_finds_the_empty_editor_is_told_so_at_once_and_looked_at_for_no_path(tmp_path):
    ctx, pane = made_pi(tmp_path)                                    # the item as the record alone shapes it
    assert "options_via" not in get_item(ctx.db, ID)
    pane.editing = True                                              # opened at the terminal since the reader looked
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == [] and "at_editor" in NOT_DELIVERED_FINAL
    assert NATIVE_NOT_SENT["at_editor"] == "Not sent: the box is at its typed answer; reply in words"
    assert kept_as(receipt(ctx), "at_editor") == ("undelivered", None, "not_delivered")
    assert receipt(ctx)["text"] == "Not delivered: the box is at its typed answer; reply in words"
    assert looks(pane) == 1                                          # the native executor's own, and no other


def test_a_tap_at_the_list_is_looked_at_for_no_path(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.result = lambda words: chosen(pane.call_id, words)
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert looks(pane) == 2                                          # before the digit and after it: as it ever was


def test_words_typed_at_the_terminal_after_the_look_keep_the_label_out(tmp_path):
    ctx, pane = stood(tmp_path)

    def typed():
        pane.text = "left here"
    after_looks(pane, 1, typed)                                      # the look that chose the path saw it empty
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and pane.text == "left here"
    assert kept_as(receipt(ctx), "typed_into") == ("undelivered", None, "not_delivered")
    assert [one["status"] for one in records(ctx)] == []            # stopped at the look before any key (step 2)


def test_a_tap_at_an_editor_that_holds_words_since_the_reader_looked_types_nothing(tmp_path):
    ctx, pane = stood(tmp_path)
    item = get_item(ctx.db, ID)                                      # served with its options live
    pane.text = "left here"
    assert answer(ctx, item, "2", again=False)[0] == 202
    assert pane.keys == [] and pane.text == "left here" and pane.open
    assert kept_as(receipt(ctx), "typed_into") == ("undelivered", None, "not_delivered")
    read(ctx)
    run(ctx.engine.tick())                                           # and the reader's next look says EDITOR_HOLDS
    assert "options_via" not in get_item(ctx.db, ID)


def test_a_label_that_the_editor_does_not_show_as_typed_is_erased_and_never_entered(tmp_path):
    ctx, pane = stood(tmp_path)
    pane.mangle = lambda text: text[:-2]                             # the editor took a part of it
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys[0] == ("type", "Postgres") and "Enter" not in pane.keys and pane.text == "" and pane.open
    assert kept_as(receipt(ctx), "draft_mismatch") == ("undelivered", None, "not_delivered")


def test_a_call_that_ends_while_the_label_is_typed_gets_no_enter(tmp_path):
    ctx, pane = stood(tmp_path)

    def on_key(key):
        if isinstance(key, tuple):                                   # answered at the terminal as the label went in
            pane.entries.append(chosen(pane.call_id, "SQLite"))
            pane.save()
            pane.open = False
            return True
        return False
    pane.on_key = on_key
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [("type", "Postgres")]                       # no Enter, and no Backspace into a box that went
    assert kept_as(receipt(ctx), "text_left") == ("undelivered", None, "not_delivered")


def test_a_label_that_is_no_longer_the_calls_own_title_is_not_typed(tmp_path):
    ctx, pane = stood(tmp_path)
    item = get_item(ctx.db, ID)
    # Another call of the same id's place, the same but for a title that the sanitizer would serve the same
    pane.options[1] = {"title": "Post\u200bgres"}
    pane.entries[1] = assistant(ask(pane.call_id, question=pane.question, options=pane.options))
    pane.save()
    assert answer(ctx, item, "2", again=False)[0] == 202
    assert pane.keys == [] and receipt(ctx)["code"] == "changed"     # by the record read afresh, before any key


def test_the_answer_is_this_processs_while_the_pane_is_looked_at_for_the_path(tmp_path):
    ctx, pane = stood(tmp_path)
    seen, shown = [], pane.shown

    def look():
        stored = get_item(ctx.db, ID)
        if stored["state"] == "sending":                             # each look of the answer's, the first among them
            seen.append((native.at_work(ctx, {"device_id": ctx.device, "answer_id": ctx.answer_id}),
                         native.settle_cut_off(ctx, stored, ctx.clock.now())))
        return shown()
    pane.shown = look
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert len(seen) >= 3 and set(seen) == {(True, None)}            # no tick would settle it as cut off
    assert receipt(ctx)["state"] == "recorded" and not native._SENDING


# A look that read no pane chooses no path (CC-203; finding F2 of audit 50).

def unread(caplog):
    """The log's `native.tap_unread` lines, each without its time and its event."""
    found = [json.loads(one.getMessage()) for one in caplog.records if "native.tap_unread" in one.getMessage()]
    return [{key: value for key, value in one.items() if key not in ("at", "event")} for one in found]


def one_look_fails(ctx, pane, how):
    """The next look at this host's pane fails, by its command (`failed`) or cut off at its bound (`timed_out`);
    every look after it is had."""
    local = ctx.run_text

    async def once(argv, **more):
        if argv[2] != "display-message":
            return await local(argv, **more)
        ctx.run_text = local
        pane.calls.append((list(argv), None))
        return TextResult(1, "", False) if how == "failed" else TextResult(None, None, True)
    ctx.run_text = once


def typed_at_the_next_try(ctx, pane):
    """The answer's next try (C8.21), looked at afresh, types the label into the editor that stood there all along."""
    from tests.test_redelivery import turn
    assert turn(ctx, 5.0) == [ID]
    assert pane.keys == [("type", "Postgres"), "Enter"] and response(pane) == {"kind": "freeform", "text": "Postgres"}
    assert receipt(ctx)["state"] == "recorded" and get_item(ctx.db, ID)["reason"]["code"] == "answered_text"


@pytest.mark.parametrize("how", ["failed", "timed_out"])
def test_a_look_for_the_path_that_fails_sends_no_key_and_the_next_try_types_the_label(tmp_path, caplog, how):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    before = looks(pane)
    one_look_fails(ctx, pane, how)                                   # and the editor stands there, empty, all along
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and pane.editing and pane.open and pane.text == ""
    assert looks(pane) - before == 1                                 # the one look, and the choice's own never made
    assert "unbegun" not in NOT_DELIVERED_FINAL
    assert kept_as(receipt(ctx), "unbegun") == ("delivering", None, None)
    assert receipt(ctx)["text"].endswith("not delivered yet: stopped before any key was sent; trying again")
    assert [one["status"] for one in records(ctx)] == []            # no key, and so no call's record
    assert unread(caplog) == [{"target": ID, "answer": ctx.answer_id, "cause": "unbegun", "read": "no_look",
                               "error": None}]
    assert not native._SENDING
    typed_at_the_next_try(ctx, pane)
    assert len(unread(caplog)) == 1


@pytest.mark.parametrize("flag, cause, read_as", [("mode", "scrolled", "scrolled"), ("dead", "unbegun", "no_look")])
def test_a_look_for_the_path_that_shows_no_screen_sends_no_key_either(tmp_path, caplog, flag, cause, read_as):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    setattr(pane, flag, "1")                                         # scrolled back in tmux's copy mode, or dead,
    after_looks(pane, 1, lambda: setattr(pane, flag, "0"))           # at the look for the path, and not after it
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and pane.editing
    assert kept_as(receipt(ctx), cause) == ("delivering", None, None)
    assert unread(caplog) == [{"target": ID, "answer": ctx.answer_id, "cause": cause, "read": read_as,
                               "error": None}]
    typed_at_the_next_try(ctx, pane)


@pytest.mark.parametrize("broken", ["_title", "_label", "_looked"])
def test_an_error_while_the_path_is_chosen_sends_no_key_and_keeps_the_answer(tmp_path, monkeypatch, caplog, broken):
    from agent_inbox.executors import nativetext
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    before = len(pane.calls)
    monkeypatch.setattr(nativetext, broken, lambda *given: 1 / 0)
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and pane.editing and len(pane.calls) == before   # no command at all, the choice's among them
    assert kept_as(receipt(ctx), "unbegun") == ("delivering", None, None)
    assert [one["status"] for one in records(ctx)] == []
    assert unread(caplog) == [{"target": ID, "answer": ctx.answer_id, "cause": "unbegun", "read": None,
                               "error": "zerodivisionerror"}]
    assert not native._SENDING
    monkeypatch.undo()
    typed_at_the_next_try(ctx, pane)


def test_an_error_while_the_path_is_chosen_never_sends_the_choice_to_a_list_either(tmp_path, monkeypatch, caplog):
    from agent_inbox.executors import nativetext
    from tests.test_redelivery import turn
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    pane.editing = False                                             # the list come back: it is not known here
    monkeypatch.setattr(nativetext, "_looked", lambda *given: 1 / 0)
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and kept_as(receipt(ctx), "unbegun") == ("delivering", None, None)
    monkeypatch.undo()
    assert turn(ctx, 5.0) == [ID]                                    # looked at afresh: the selection it is
    assert pane.keys == ["2", "Enter"] and response(pane) == {"kind": "selection", "selections": ["Postgres"]}
    assert receipt(ctx)["state"] == "recorded"


def test_a_look_that_read_the_pane_and_shows_no_editor_of_this_question_goes_on_as_the_choice(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = stood(tmp_path)
    pane.shown = lambda: pi_screen(editor("Another question?", ""))
    before = looks(pane)
    assert answer(ctx, get_item(ctx.db, ID), "2", again=False)[0] == 202
    assert pane.keys == [] and looks(pane) - before == 2             # the look for the path, and the choice's own
    assert kept_as(receipt(ctx), "no_box") == ("delivering", None, None)
    assert unread(caplog) == []


def test_an_item_that_says_the_list_is_held_by_no_failure_of_the_path(tmp_path, monkeypatch, caplog):
    from agent_inbox.executors import nativetext
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = made_pi(tmp_path)                                    # the item as the record alone shapes it
    pane.result = lambda words: chosen(pane.call_id, words)
    assert "options_via" not in get_item(ctx.db, ID)
    monkeypatch.setattr(nativetext, "_label", lambda *given: 1 / 0)
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["2", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert unread(caplog) == []


def test_no_pane_is_looked_at_for_an_answer_that_is_never_typed_as_a_label(tmp_path):
    from agent_inbox.executors import nativetext
    ctx, pane = stood(tmp_path)
    item, tap = get_item(ctx.db, ID), {"device_id": "d", "answer_id": "a", "choice": "2"}
    assert nativetext._label(ctx, item, PI, tap)[0] == "Postgres"
    off = {**item, "escapes": {**item["escapes"], "reply": {"enabled": False, "via": None, "reason": TYPED_ANSWER}}}
    at_list = {key: value for key, value in item.items() if key != "options_via"}
    never = [(at_list, tap), ({**item, "options_via": "telepathy"}, tap),
             (item, {**tap, "choice": None, "choices": ["1", "2"]}), (item, {**tap, "text": "words"}),
             (item, {**tap, "form": {"from": 1}}), (item, {**tap, "choice": "7"}), (off, tap),
             ({**item, "select": "many"}, tap), ({**item, "form": {"step": 1}}, tap),
             ({**item, "direct": {"spec": {}}}, tap), ({**item, "id": "qna:1"}, tap),
             ({**item, "marks": {**item["marks"], "needs_pane": TYPED_ANSWER}}, tap),
             ({**item, "options": [{**one, "enabled": False} for one in item["options"]]}, tap),
             ({**item, "options": [{**one, "label": one["label"] + " "} for one in item["options"]]}, tap)]
    for of, given in never:
        assert nativetext._label(ctx, of, PI, given) is None, (of["id"], given)
    assert nativetext._label(ctx, item, dataclasses.replace(PI, tool="claude"), tap) is None
    ctx.pinative._readings.clear()                                   # the reader holds no call of the session's
    assert nativetext._label(ctx, item, PI, tap) is None


class FarEditing(Editing):
    """`Editing` on another host: the text comes on the step's standard input, as `native.REMOTE_TYPE` frames it."""

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        if stdin is not None and stdin.startswith(native.REMOTE_TYPE):
            self.calls.append((list(argv), stdin))
            assert argv == native.remote_step_argv("builder@clio", "type", argv[11], self.pane)
            assert stdin.endswith(native.REMOTE_TYPE_END)
            self.press(("type", stdin[len(native.REMOTE_TYPE):-len(native.REMOTE_TYPE_END)]))
            return RunResult(0, {"state": "seen", "screen": [*self.look(), ""]}, 1, "", False)
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def far_stood(tmp_path):
    """A context whose item is that of a far session's box at its empty editor, as the reader's far look last
    marked it, and the pane, which stands there."""
    from tests.test_typed_answer import PiReader
    ctx = make_ctx(tmp_path / "state")
    pane = FarEditing(tmp_path / "pi", question=ASKING, options=OPTIONS)
    pane.result = lambda words: (freeform if pane.editing else chosen)(pane.call_id, words)
    ctx.catalog, ctx.pinative = Catalog(CLIO), PiReader((tmp_path / "pi",))
    ctx.run_text, ctx.run = pane.local, pane.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: CLIO}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    reading = judge(pi_lines(*pane.entries), whole=True)             # as the reader's far look last marked it
    ctx.pinative.now = {SID: (dataclasses.replace(reading, asked=dataclasses.replace(reading.asked, editor="empty")),
                              CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    pane.editing = True
    assert get_item(ctx.db, ID)["options_via"] == "native-text"
    return ctx, pane


def test_a_far_sessions_tap_is_looked_at_by_one_step_and_typed_there(tmp_path):
    ctx, pane = far_stood(tmp_path)
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == [("type", "Postgres"), "Enter"] and receipt(ctx)["state"] == "recorded"
    steps = [argv[10] for argv, stdin in pane.calls if stdin != pinative.REMOTE_SCRIPT]
    # The look that chose the path comes before the record is read, and the path's own look after it
    assert pane.calls[0][0][10] == "look" and pane.calls[1][1] == pinative.REMOTE_SCRIPT
    assert steps[:3] == ["look", "look", "type"] and steps.count("type") == 1 and steps[-1] == "enter"
    assert all(argv[0] == pinative.SSH for argv, _ in pane.calls)    # nothing of it by this host's tmux


@pytest.mark.parametrize("how", ["timed_out", "failed", "no_screen"])
def test_a_far_sessions_look_that_is_cut_off_sends_no_key_and_the_next_try_types_the_label(tmp_path, caplog, how):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = far_stood(tmp_path)
    remote = ctx.run

    async def once(argv, **more):                                    # the one ssh step of the look for the path
        if more.get("stdin") != native.REMOTE_STEP or argv[10] != "look":
            return await remote(argv, **more)
        ctx.run = remote
        pane.calls.append((list(argv), more.get("stdin")))
        if how == "timed_out":
            return RunResult(None, None, 0, "", True)
        return RunResult(0, {"state": "failed"} if how == "failed" else {"state": "seen", "screen": []}, 1, "", False)
    ctx.run = once
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == [] and pane.editing and len(pane.calls) == 1   # that step, and no other command
    assert kept_as(receipt(ctx), "unbegun") == ("delivering", None, None)
    assert receipt(ctx)["text"].endswith("not delivered yet: stopped before any key was sent; trying again")
    assert unread(caplog) == [{"target": ID, "answer": ctx.answer_id, "cause": "unbegun", "read": "no_look",
                               "error": None}]
    typed_at_the_next_try(ctx, pane)
    assert all(argv[0] == pinative.SSH for argv, _ in pane.calls)


def test_auto_approve_answers_no_question_whose_box_stands_at_its_editor():
    from agent_inbox.executors.ownsubmit import approve_only
    two = {"options": (("Approve the plan", None), ("Reject it", None))}
    at_list, at_editor = shaped(**two), shaped(editor="empty", **two)
    at_list["state"] = at_editor["state"] = "open"
    assert [one["enabled"] for one in at_editor["options"]] == [True, True]
    assert approve_only(at_list) == "1" and approve_only(at_editor) is None


def test_an_option_tapped_while_the_editor_holds_words_is_told_that_something_is_typed(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.editing, pane.text = True, "left here"
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    kept_as(receipt(ctx), "typed_into")


def test_an_option_tapped_under_another_questions_editor_finds_no_box(tmp_path):
    ctx, pane = made_pi(tmp_path)
    pane.shown = lambda: pi_screen(editor("Another question?", ""))
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    kept_as(receipt(ctx), "no_box")
