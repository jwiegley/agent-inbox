"""The fixture fleet's question session, dev-ask (`devfleet.askfleet`; CC-166 to CC-168): a Pi session stopped
inside `ask_user`, with its record where the development gateway's own reader of Pi sessions looks and its pane
drawn as a real Pi with pi-ask-user was captured drawing (`fixtures/pi_input_form.json`), so that the development
gateway reads the call itself, makes its item, and answers it as it answers a real session's: a question with no
options by John's own words, typed into Pi's input form; a question with options at its list by a tap; and the
same at its editor of a typed answer, where a tap is typed as its option's label while the editor is empty
(CC-196) and nothing is taken once it holds words. The session is no part of the fleet that `up` starts: it is
there only between `ask` and `end`."""
import dataclasses
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from agent_inbox.cli import main
from agent_inbox.devfleet import askfleet, askpanes, fleet
from agent_inbox.engine import Engine
from agent_inbox.executors import native, pibox
from agent_inbox.launch import development_env
from agent_inbox.readers import pinative
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.pinative import PiNative
from agent_inbox.readers.run import run_json, run_text
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import EDITOR_HOLDS
from tests import piboxes
from tests.fakes import FakeSources
from tests.helpers import enrol, make_ctx, run, until_sync
from tests.test_devfleet import decoy_tmux, dev, fleet_up, shown  # noqa: F401  (the fixtures)
from tests.test_native_answer import Catalog, answer, receipt
from tests.test_typed_answer import reply

TITLE = "dev-ask"
FORM = json.loads((Path(__file__).parent / "fixtures" / "pi_input_form.json").read_text())["runs"]
STORE = ("Which fixture store should the notes go to?", "Only one store is indexed.")
OPTIONS = (("The scratch store", "Where drafts go"), ("The archive store", None), ("Both stores", None))
TEXT = "Call it the fixture's index; $HOME and `x` are no words of mine"


def shot(name):
    return [line.rstrip() for line in FORM[name]["screen"]]


def framed(lines):
    """The last frame of a real screen, from its top line down."""
    top = max(index for index, line in enumerate(lines) if line.startswith("\u256d"))
    return lines[top:]


def stripped(lines):
    return [line.rstrip() for line in lines]


# The drawings and the results as the pane makes them, with no tmux.

@pytest.mark.parametrize("name, selected, width", [("box-open", 0, 120), ("box-list-digit-after", 1, 100),
                                                   ("box-list-up-up", 3, 100), ("box-editor-escaped", 3, 100)])
def test_the_pane_draws_the_box_at_its_list_as_it_was_captured(name, selected, width):
    drawn = stripped(askpanes.box_lines(*STORE, OPTIONS, selected, width))
    assert framed(shot(name))[:len(drawn)] == drawn
    box = pibox.read_box(drawn)
    assert [row.text for row in box.rows if row.number is not None] == [
        pibox.squeezed(title) for title, _ in OPTIONS]
    assert box.freeform and pibox.on_freeform(box) is (selected == 3)


@pytest.mark.parametrize("name, text", [("box-editor-empty", ""), ("box-editor-words", "Neither store"),
                                        ("box-editor-more", "Neither store at all")])
def test_the_pane_draws_the_box_at_its_editor_as_it_was_captured(name, text):
    drawn = stripped(askpanes.editor_lines(*STORE, text, 100))
    assert framed(shot(name))[:len(drawn)] == drawn
    assert pibox.read_editor(drawn).text == pibox.squeezed(text) and pibox.read_box(drawn) is None


@pytest.mark.parametrize("name, question, context, text, width", [
    ("open", "What should the fixture's index page be called?", "The notes are three made-up pages.", "", 120),
    ("typed", "What should the fixture's index page be called?", "The notes are three made-up pages.",
     "Fixture notes", 120),
    ("plain-open", "And who signs the fixture's notes?", None, "", 120),
    ("narrow-open", "What should the fixture's index page be called?", "The notes are three made-up pages.", "", 80)])
def test_the_pane_draws_pis_input_form_as_it_was_captured(name, question, context, text, width):
    drawn = askpanes.form_lines(question, context, text, width)
    assert shot(name)[-len(drawn) - 2:-2] == drawn == piboxes.input_form(question, context, text, width=width)
    assert pibox.read_input([*drawn, *askpanes.FOOT]).text == text


def test_the_panes_words_are_the_ones_that_the_gateways_readers_hold():
    assert askpanes.INPUT_KEYS == pibox.INPUT_KEYS and askpanes.EDITOR_KEYS.startswith(pibox.EDITOR_KEYS)
    assert askpanes.FREEFORM.startswith(pibox.FREEFORM) and askpanes.ARROW == pibox.POINTER
    for count in (0, 5, 116, 117, 118, 300):
        assert askpanes.line_shows("x" * count, 120) == pibox.line_shows("x" * count, 120)
    whole = askpanes.screen(askpanes.form_lines(askpanes.QUESTION, askpanes.CONTEXT, "Teal"), askpanes.QUESTION)
    assert pibox.read_input(whole.split("\n")).text == "Teal"       # under the call's line and over Pi's foot


def test_the_results_that_the_pane_writes_are_the_captured_ones():
    def captured(name):
        return next(entry["message"] for entry in FORM[name]["entries"] if entry["message"]["role"] == "toolResult")

    def block(name):
        """The call that the captured result answers, by what the result itself says was asked."""
        real = captured(name)
        asked = {key: real["details"][key] for key in ("question", "context", "options") if real["details"].get(key)}
        return {"type": "toolCall", "id": real["toolCallId"], "name": "ask_user", "arguments": asked}
    for name, response in (("plain-open", {"kind": "freeform", "text": "Fixture pages"}), ("closed-open", None),
                           ("box-editor-answered", {"kind": "freeform", "text": "Neither store at all"}),
                           ("box-escaped", None)):
        real = captured(name)
        mine = askpanes.result(block(name), response, 1796419009.0)["message"]
        assert {key: mine[key] for key in real} == real, name
    picked = askpanes.result(block("box-escaped"), {"kind": "selection", "selections": ["Both stores"]}, 1.0)
    assert picked["message"]["content"][0]["text"] == "User answered: Both stores"
    assert pinative.result_of([json.dumps(picked)], picked["message"]["toolCallId"])["selections"] == ("Both stores",)


def test_the_script_runs_where_the_package_cannot_be_imported(tmp_path):
    out = subprocess.run([sys.executable, "-E", "-S", "-B", str(askfleet.PANES)], cwd=tmp_path, capture_output=True,
                         text=True, timeout=30)
    assert out.returncode == 2 and out.stderr.startswith("usage: askpanes.py ask <state> <title> [list|editor|words]")


# The session, on the fleet's own tmux server.

def row_of(cfg):
    rows = json.loads((cfg.state_dir / "fleet/fleet.json").read_text())["sessions"]
    return next((row for row in rows if row["title"] == TITLE), None)


def keys(cfg, *typed, literal=None):
    env = {**os.environ, **development_env(cfg)}
    if literal is not None:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], "-l", "--", literal], env=env,
                       check=True, timeout=10)
    for key in typed:
        subprocess.run(["tmux", "send-keys", "-t", row_of(cfg)["tmux_session"], key], env=env, check=True, timeout=10)


def reading(cfg):
    return pinative.read_local(pinative.roots_of(cfg), askfleet.ASK.id)[0]


def results(cfg):
    found = [json.loads(line).get("message") or {} for line in askfleet.record(cfg).read_text().splitlines()]
    return [(one["details"]["cancelled"], one["content"][0]["text"]) for one in found
            if one.get("role") == "toolResult"]


def pane(cfg):
    return askfleet.capture(cfg).split("\n")


def typed(cfg):
    """What the form's line shows; None where the pane shows no form."""
    form = pibox.read_input(pane(cfg))
    return None if form is None else form.text


def pointed(cfg):
    """The option that the box's pointer is on, 0 for the typed answer's row; None where the pane shows no list."""
    box = pibox.read_box(pane(cfg))
    return None if box is None else 0 if pibox.on_freeform(box) else box.highlighted()


def edited(cfg):
    """The words that the box's editor holds, squeezed; None where the pane shows no editor."""
    editor = pibox.read_editor(pane(cfg))
    return None if editor is None else editor.text


def test_the_session_is_no_part_of_the_fleet_until_it_is_asked_for(fleet_up):
    cfg = fleet_up
    assert row_of(cfg) is None and askfleet.ASK not in fleet.FLEET and fleet.status(cfg)["sessions"] == 5
    assert not askfleet.directory(cfg).exists() and not askfleet.runs(cfg)


def test_ask_opens_a_pi_session_whose_question_with_no_options_stands_in_pis_input_form(fleet_up):
    cfg = fleet_up
    askfleet.ask(cfg)
    row = row_of(cfg)
    assert (row["tool"], row["status"], row["group"]) == ("pi", "waiting", "dev-fleet")
    (root,) = pinative.roots_of(cfg)
    assert askfleet.record(cfg).parent == root / askfleet.ASK.id     # where the development gateway reads
    asked = reading(cfg).asked
    assert (asked.question, asked.context, asked.options) == (askpanes.QUESTION, askpanes.CONTEXT, ())
    form = pibox.read_input(pane(cfg))
    assert pibox.asks(form, asked) and (form.text, form.width) == ("", 120)
    with pytest.raises(fleet.FleetError, match="still open"):
        askfleet.ask(cfg)
    keys(cfg, "Down", "Up", "7")
    keys(cfg, literal="Fixture notes")
    until_sync(lambda: typed(cfg) == "7Fixture notes")               # a digit is text; the arrows are nothing
    keys(cfg, "BSpace", "Enter")
    until_sync(lambda: reading(cfg).state == "none")
    assert results(cfg) == [(False, "User answered: 7Fixture note")]
    until_sync(lambda: typed(cfg) is None)
    assert shown(cfg, TITLE)["status"] == "waiting"


@pytest.mark.parametrize("typed", [("Enter",), ("Escape",)])
def test_enter_on_the_forms_empty_line_and_escape_cancel_the_question(fleet_up, typed):
    cfg = fleet_up
    askfleet.ask(cfg)
    keys(cfg, *typed)
    until_sync(lambda: reading(cfg).state == "none")
    assert results(cfg) == [(True, "User cancelled the question")]


def test_the_box_is_answered_at_its_list_and_stands_at_its_editor_where_it_is_asked_to(fleet_up):
    cfg = fleet_up
    askfleet.ask(cfg, options=True)
    asked = reading(cfg).asked
    assert asked.options == OPTIONS and pibox.fits(pibox.read_box(pane(cfg)), asked) is None
    keys(cfg, "2")
    until_sync(lambda: pointed(cfg) == 2)
    keys(cfg, "Down", "Down")                                        # the third option, then the typed answer's row
    until_sync(lambda: pointed(cfg) == 0)
    keys(cfg, "Down", "Enter")                                       # round to the first, and taken
    until_sync(lambda: reading(cfg).state == "none")
    assert results(cfg) == [(False, "User answered: The scratch store")]

    askfleet.ask(cfg, options=True, stands="editor")
    asked = reading(cfg).asked
    assert pibox.read_box(pane(cfg)) is None and native.pi_editor(["0 0 %1", *pane(cfg)], asked) == ""
    keys(cfg, "1")
    until_sync(lambda: edited(cfg) == "1")                           # a digit is text there
    keys(cfg, "Escape")
    until_sync(lambda: pointed(cfg) == 0)                            # the list again, the words kept out of sight
    keys(cfg, "Enter")
    until_sync(lambda: edited(cfg) == "1")
    keys(cfg, "BSpace")
    until_sync(lambda: edited(cfg) == "")
    keys(cfg, "Enter")                                               # Enter on the empty editor cancels
    until_sync(lambda: reading(cfg).state == "none")
    assert results(cfg)[-1] == (True, "User cancelled the question")

    askfleet.ask(cfg, options=True, stands="words")
    assert native.pi_editor(["0 0 %1", *pane(cfg)], reading(cfg).asked) == pibox.squeezed(askpanes.LEFT)
    keys(cfg, "Enter")
    until_sync(lambda: reading(cfg).state == "none")
    assert results(cfg)[-1] == (False, f"User answered: {askpanes.LEFT}")


def test_end_takes_the_session_away_whole_and_the_command_opens_it_in_each_form(fleet_up, capsys):
    cfg = fleet_up
    askfleet.end(cfg)                                                # with none there, nothing to do
    argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet", "pi-ask"]
    capsys.readouterr()
    for flags in (["--end", "--options"], ["--editor"], ["--words"], ["--options", "--editor", "--words"]):
        assert main([*argv, *flags]) == 1
        assert "dev-fleet pi-ask takes --end alone, and --editor or --words with --options" in capsys.readouterr().err
    assert row_of(cfg) is None
    assert main(argv) == 0 and capsys.readouterr().out == "dev-ask: a question waits\n"
    assert reading(cfg).asked.options == ()
    assert main(argv) == 1 and "has a question still open" in capsys.readouterr().err
    directory = askfleet.directory(cfg)
    assert main([*argv, "--end"]) == 0 and capsys.readouterr().out == "dev-ask: ended\n"
    assert row_of(cfg) is None and not directory.exists() and not askfleet.runs(cfg)
    assert main([*argv, "--options", "--editor"]) == 0 and pibox.read_editor(pane(cfg)) is not None
    assert main([*argv, "--end"]) == 0 and main([*argv, "--end"]) == 0
    assert main([*argv, "--options", "--words"]) == 0 and pibox.read_editor(pane(cfg)).text == "lefthere"
    fleet.down(cfg)
    fleet.up(cfg)                                                    # a fleet written again lists none
    assert row_of(cfg) is None


def test_ask_refuses_a_fleet_that_is_not_up_and_production(tmp_path):
    cfg = dev(tmp_path)
    with pytest.raises(fleet.FleetError, match="not up"):
        askfleet.ask(cfg)
    with pytest.raises(fleet.FleetError, match="only with options"):
        askfleet.ask(cfg, stands="editor")
    askfleet.end(cfg)
    prod = dataclasses.replace(cfg, env="prod")
    for call in (askfleet.ask, askfleet.end):
        with pytest.raises(fleet.FleetError):
            call(prod)


# The development gateway, end to end.

def gateway_over(cfg, tmp_path, monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0.05)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0.05)
    ctx = make_ctx(tmp_path / "gateway")
    ctx.cfg = dataclasses.replace(ctx.cfg, env="dev", tmux_tmpdir=cfg.tmux_tmpdir, agent_deck=cfg.agent_deck,
                                  state_dir=cfg.state_dir)
    session = parse_session(row_of(cfg), "hera", None)
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = run_text, run_json
    ctx.pinative = PiNative(ctx, roots=pinative.roots_of(cfg), claude_roots=(), remote=False)
    ctx.sources = FakeSources(now=ctx.clock.now(), sessions={session.id: session}, hosts=ctx.catalog.hosts(),
                              stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.device = enrol(ctx)
    return ctx, session


def item_of(ctx, session):
    async def go():
        await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
    run(go())
    return get_item(ctx.db, native_id(session.id, ctx.pinative.readings()[session.id][0].asked.call_id))


def test_the_development_gateway_types_his_words_into_the_form_of_a_question_with_no_options(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert (item["ask"], item["options"], item["marks"]["needs_pane"]) == (askpanes.QUESTION, [], None)
    assert item["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert reply(ctx, TEXT, item["id"])[0] == 202
    assert receipt(ctx)["state"] == "recorded" and results(cfg) == [(False, f"User answered: {TEXT}")]
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered_text"


def test_the_development_gateways_item_follows_the_box_to_its_editor_and_its_reply_is_typed_there(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg, options=True, stands="editor")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    # At the empty editor each option stays live, and the item says that a tap is typed (CC-196)
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(True, None)] * 3
    assert item["options_via"] == "native-text"
    assert item["escapes"]["reply"]["enabled"] is True and item["marks"]["needs_pane"] is None
    keys(cfg, literal="left")                                        # words in the editor: nothing is offered
    until_sync(lambda: edited(cfg) == "left")
    item = item_of(ctx, session)
    assert [one["disabled_reason"] for one in item["options"]] == [EDITOR_HOLDS] * 3 and "options_via" not in item
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": EDITOR_HOLDS}
    keys(cfg, "BSpace", "BSpace", "BSpace", "BSpace")
    until_sync(lambda: edited(cfg) == "")
    item = item_of(ctx, session)
    assert item["options_via"] == "native-text"
    assert reply(ctx, TEXT, item["id"])[0] == 202
    assert receipt(ctx)["state"] == "recorded" and results(cfg) == [(False, f"User answered: {TEXT}")]


def responses(cfg):
    """What each result in the session's record says was answered: pi-ask-user's own `details.response`."""
    found = [json.loads(line).get("message") or {} for line in askfleet.record(cfg).read_text().splitlines()]
    return [one["details"]["response"] for one in found if one.get("role") == "toolResult"]


def test_the_development_gateway_types_the_label_of_an_option_tapped_at_the_boxs_empty_editor(
        fleet_up, tmp_path, monkeypatch):
    # CC-196 (John's J237): the box of dev-ask stands at its editor of a typed answer, empty, in a real pane on the
    # fleet's own tmux server. A tap on an option is typed there as the option's label and recorded as his words.
    cfg = fleet_up
    askfleet.ask(cfg, options=True, stands="editor")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert item["options_via"] == "native-text" and [one["label"] for one in item["options"]] == [
        title for title, _ in OPTIONS]
    assert pibox.read_box(pane(cfg)) is None and edited(cfg) == ""  # no list is on the screen to choose from
    assert answer(ctx, item, "2", again=False)[0] == 202
    assert receipt(ctx)["state"] == "recorded"
    assert results(cfg) == [(False, "User answered: The archive store")]
    assert responses(cfg) == [{"kind": "freeform", "text": "The archive store"}]   # words, and no selection
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["reason"]["code"], stored["reason"]["text"]) == (
        "answered", "answered_text", "Answered (text)")
    assert (stored["answer"]["choice"], stored["answer"]["text"]) == ("2", None)
    typed = [json.loads(row["body"]) for row in ctx.db.execute(
        "SELECT body FROM audit WHERE op = 'native-answer' ORDER BY seq")]
    assert [(one["status"], one.get("typed"), one.get("erased"), one.get("digits")) for one in typed] == [
        ("calling", None, None, None), ("answered", len("The archive store"), 0, 0)]
    until_sync(lambda: edited(cfg) is None)                          # the box is gone with its call


def test_the_development_gateway_refuses_a_tap_while_the_boxs_editor_holds_words(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg, options=True, stands="words")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert [one["disabled_reason"] for one in item["options"]] == [EDITOR_HOLDS] * 3 and "options_via" not in item
    status, body = answer(ctx, item, "2", again=False)
    assert (status, body["error"]["code"], body["error"]["reason"]) == (422, "editor_holds", EDITOR_HOLDS + ".")
    assert edited(cfg) == pibox.squeezed(askpanes.LEFT) and results(cfg) == []   # nothing was typed, and no key sent


def test_a_tap_given_at_the_empty_editor_types_nothing_into_words_that_came_since(fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg, options=True, stands="editor")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)                                     # served with its options live
    assert item["options_via"] == "native-text"
    keys(cfg, literal="left")                                        # typed at the terminal since the reader looked
    until_sync(lambda: edited(cfg) == "left")
    assert answer(ctx, item, "2", again=False)[0] == 202
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], receipt(ctx)["state"], receipt(ctx)["code"]) == (
        "undelivered", "undelivered", "typed_into")
    assert edited(cfg) == "left" and results(cfg) == []             # his words stand as they were


def test_a_tap_given_at_the_empty_editor_that_finds_the_list_again_is_the_selection_it_is(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg, options=True, stands="editor")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert item["options_via"] == "native-text"
    keys(cfg, "Escape")                                              # at the terminal: back to the list
    until_sync(lambda: pointed(cfg) == 0)
    assert answer(ctx, item, "2", again=False)[0] == 202
    assert receipt(ctx)["state"] == "recorded"
    assert results(cfg) == [(False, "User answered: The archive store")]
    assert responses(cfg) == [{"kind": "selection", "selections": ["The archive store"]}]
    assert get_item(ctx.db, item["id"])["reason"]["code"] == "answered"


def test_a_reply_that_the_fleets_word_ends_undelivered_brings_the_question_back_with_his_words(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg)                                                # no options: the Reply is its one way
    fleet_argv = ["--env", "dev", "--state-dir", str(cfg.state_dir), "dev-fleet"]   # the test's own fleet, by name
    assert main([*fleet_argv, "set", TITLE, "undelivered=at_terminal"]) == 0
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert reply(ctx, TEXT, item["id"])[0] == 202
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"], receipt(ctx)["code"]) == ("undelivered", None, "at_terminal")
    assert typed(cfg) == "" and results(cfg) == []                   # nothing was typed into the form
    back = item_of(ctx, session)                                     # the reader's next round, and a tick (CC-167)
    assert (back["state"], back["stream"]) == ("open", "blocking")
    assert back["answer"]["receipt"]["text"] == "Not delivered: answer at the terminal"
    assert back["answer"]["text"] == TEXT                            # his words, which the page gives back
    assert back["escapes"]["reply"] == {"enabled": True, "via": "native-text", "reason": None}
    assert main([*fleet_argv, "set", TITLE, "undelivered=none"]) == 0
    ctx.clock.t += 120
    assert reply(ctx, TEXT, back["id"])[0] == 202
    assert receipt(ctx)["state"] == "recorded" and results(cfg) == [(False, f"User answered: {TEXT}")]


def test_the_development_gateways_chat_of_the_session_takes_no_text_until_its_question_is_answered(
        fleet_up, tmp_path, monkeypatch):
    from agent_inbox.executors.conductor import session_chat
    from agent_inbox.store import put_item, txn
    from agent_inbox.vocab import CHAT_UNDER_QUESTION
    cfg = fleet_up
    askfleet.ask(cfg)
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)                                     # the reader's own reading of the session's record
    chat = run(session_chat(ctx, session.id, ctx.clock.now()))       # the chat that `POST /v1/chats` opens (CC-170)
    assert chat["marks"]["needs_pane"] == CHAT_UNDER_QUESTION == "A question is open in the session: answer it first"
    assert chat["escapes"]["chat"] == {"enabled": False, "via": "conductor", "reason": CHAT_UNDER_QUESTION}
    with txn(ctx.db):
        put_item(ctx.db, chat, ctx.clock.now(), ctx.tag_key)
    assert reply(ctx, TEXT, item["id"])[0] == 202 and receipt(ctx)["state"] == "recorded"

    async def tick():
        await ctx.pinative.refresh_local()
        ctx.sources.now = ctx.clock.now()
        await ctx.engine.tick()
    run(tick())                                                      # the record shows the call over: the chat is back
    chat = get_item(ctx.db, chat["id"])
    assert chat["marks"]["needs_pane"] is None
    assert chat["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}


def test_a_tap_that_the_fleets_word_ends_undelivered_brings_the_question_back_with_its_line(
        fleet_up, tmp_path, monkeypatch):
    cfg = fleet_up
    askfleet.ask(cfg, options=True)
    fleet.set_session(cfg, TITLE, {}, undelivered="at_terminal")
    ctx, session = gateway_over(cfg, tmp_path, monkeypatch)
    item = item_of(ctx, session)
    assert answer(ctx, item, "2")[0] == 202
    stored = get_item(ctx.db, item["id"])
    assert (stored["state"], stored["stream"], receipt(ctx)["code"]) == ("undelivered", None, "at_terminal")
    back = item_of(ctx, session)                                     # the reader's next round, and a tick (CC-167)
    assert (back["state"], back["stream"]) == ("open", "blocking")
    assert back["answer"]["receipt"]["text"] == "Not delivered: answer at the terminal"
    assert [one for one in ctx.db.execute("SELECT id FROM items WHERE id LIKE 'pipe:not-delivered:%'")] == []
    fleet.set_session(cfg, TITLE, {}, undelivered="none")
    ctx.clock.t += 120
    assert answer(ctx, back, "2", again=False)[0] == 202
    assert receipt(ctx)["state"] == "recorded" and results(cfg) == [(False, "User answered: The archive store")]
