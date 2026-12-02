"""A Code Mode Claude session's question (the contracts' C8.20): its transcript holds no `AskUserQuestion` line
until the dialog is answered, so the dialog is read from the terminal's screen, under the transcript's own word
that a script which asks is running, and answered by the same arrows and Enter. The terminal is scripted, drawn as
the real dialog is (`tests.claudeboxes`); the transcript is a real file of the test's, with the lines that a real
Code Mode session wrote."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.claudenative import Asked, Question
from agent_inbox.readers.pinative import NONE, PiNative, Reading
from agent_inbox.shape.claudeask import READ_FROM_SCREEN
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NATIVE_NOT_SENT
from tests.claudeboxes import dialog, screen, tabbed
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_claude_answer import FAR_PATH, NAME, QUESTION, Dialog
from tests.test_claudebox import PARAS
from tests.test_claudebox import screen as captured
from tests.test_claudenative import BASE, CLAUDE_ID, SID, asst, dispatched, poll, prompt, repl, text
from tests.test_claudenative import part as far_part
from tests.test_native_answer import Catalog, answer, answered, receipt
from tests.test_typed_answer import reply

CODE = ("const r = await tools.AskUserQuestion({questions: [{question: 'Which store shall the index use?', "
        "header: 'Store', multiSelect: false, options: [{label: 'SQLite', description: 'One file.'}, "
        "{label: 'Postgres'}, {label: 'Neither', description: 'Keep the flat files.'}]}]});\nr.answers")
ASKED = Question("Which store shall the index use?", "Store",
                 (("SQLite", "One file."), ("Postgres", None), ("Neither", "Keep the flat files.")), False)
ID = native_id(SID, "toolu_r#1")


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def answered_lines(question, label, call_id="repl_0814"):
    """The virtual pair that the transcript gains when the dialog is answered, as a real one had it."""
    questions = [question]
    called = asst({"type": "tool_use", "id": call_id, "name": "AskUserQuestion", "input": {"questions": questions}},
                  "msg_v", stop="stop_sequence", isVirtual=True)
    result = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID, "uuid": "u",
              "timestamp": "2026-11-30T02:11:00.000Z", "isVirtual": True,
              "toolUseResult": {"questions": questions, "answers": {question["question"]: label},
                                "annotations": {}},
              "message": {"role": "user", "content": [{"tool_use_id": call_id, "type": "tool_result",
                                                       "content": "answered"}]}}
    return [called, result]


class Scripted(Dialog):
    """`Dialog`, for a Code Mode session: the transcript holds the script's call, its dispatch and a `Poll`, and
    gains the virtual pair of an answer only when the dialog is answered."""

    def __init__(self, root, *, code=CODE, far=False, **more):
        super().__init__(root, far=far, **more)
        self.entries = [prompt(), repl(code=code), dispatched(code=code), poll()]
        self.result = lambda label: answered_lines(self.question, label)
        self.path = self.save()

    def choose(self, number):
        self.entries += self.result(self.question["options"][number - 1]["label"])
        self.save()
        self.open = False

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        words = argv[10:]
        if stdin == pinative.REMOTE_SCRIPT and words[0].startswith(f"{SID}:") and "::" not in words[0]:
            self.calls.append((list(argv), stdin))               # the reader's later round: it names the size it has
            return answered({SID: far_part(*self.entries, size=100 + len(self.entries))})
        return await super().remote(argv, stdin=stdin, timeout=timeout, env=env, max_stdout=max_stdout)


def made(tmp_path, *, far=False, looks=2, **pane):
    """A context with the real reader over a Code Mode session's transcript and scripted pane, read `looks` times,
    and the engine ticked once after: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Scripted(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog = Catalog(session)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    for _ in range(looks):
        read(ctx, far)
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted


def read(ctx, far=False):
    """One round of the background reader."""
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    return ctx.pinative.readings().get(SID, (None, None))[0]


def looks(pane):
    return sum(1 for argv, _ in pane.calls if "display-message" in argv or "look" in argv)


# The reader: the screen, under the transcript's word.

def test_a_dialog_seen_twice_under_a_script_that_asks_is_the_sessions_pending_question(tmp_path):
    ctx, pane = made(tmp_path, looks=1)
    assert ctx.pinative.readings()[SID][0] == Reading("unknown", None, "screen-once")   # seen once: nothing yet
    assert open_items(ctx.db) == []
    reading = read(ctx)                                              # the same dialog a round later
    assert reading == Reading("pending", Asked("toolu_r#1", 1796004600.0, (ASKED,), screen=True))
    assert looks(pane) == 2 and pane.keys == []                      # two looks, and never a key
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["ask"]) == ("open", "blocking", ASKED.question)
    assert item["context"] == f"*{READ_FROM_SCREEN}*\n\nStore"       # said on its face
    assert [(one["label"], one["description"], one["enabled"]) for one in item["options"]] == [
        ("SQLite", "One file.", True), ("Postgres", None, True), ("Neither", "Keep the flat files.", True)]
    assert item["escapes"]["reply"]["enabled"] is False and item["native"]["tool_use_id"] == "toolu_r#1"


def test_a_dialog_that_changes_between_the_looks_is_not_yet_a_question(tmp_path):
    ctx, pane = made(tmp_path, looks=1)
    pane.question = {**QUESTION, "question": "Which store, then?"}
    pane.entries = [prompt(), repl(code=CODE.replace("store shall the index use", "store, then")),
                    dispatched(code=CODE.replace("store shall the index use", "store, then")), poll()]
    pane.save()
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx).state == "pending"


@pytest.mark.parametrize("change,cause", [
    (lambda pane: setattr(pane, "question", {**QUESTION, "options": [
        {"label": "SQLite 3", "description": "One file."}, *QUESTION["options"][1:]]}), "screen-unwitnessed"),
    (lambda pane: setattr(pane, "question", {**QUESTION, "question": "Which store will the index use?"}),
     "screen-unwitnessed"),
    (lambda pane: setattr(pane, "drawn", tabbed([(ASKED.question, "Store", list(ASKED.options), []),
                                                 ("And the cache?", "Cache", [("Yes", None), ("No", None)], [])],
                                                [False, False], 0)), "screen-unfit"),
    (lambda pane: setattr(pane, "typed_into", True), "screen-unfit"),
    (lambda pane: pane.fail.add("look"), "screen-unread"),
    (lambda pane: setattr(pane, "mode", "1"), "screen-unread"),
])
def test_what_the_screen_does_not_show_as_this_scripts_question_makes_no_item(tmp_path, change, cause):
    ctx = make_ctx(tmp_path / "state")
    pane = Scripted(tmp_path / "claude")
    if cause == "screen-unfit" and getattr(pane, "drawn", None) is None:
        pane.drawn = dialog(ASKED.question, "Store", list(ASKED.options), typed="words")
    change(pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", status="waiting", tmux_session=NAME,
                                  claude_session_id=CLAUDE_ID, transcript_path=str(pane.path))
    ctx.catalog, ctx.run_text = Catalog(session), pane.local
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    for _ in range(3):
        assert read(ctx) == Reading("unknown", None, cause)
    assert pane.keys == []


# A question of several paragraphs (the coordinator's task of 2026-12-01). The dialog draws each paragraph behind its
# bar and the bar alone between two, and the reader gives the question's words with a space where a line ended; the
# script holds the break itself, as an escape in a string or as line ends in a template. So the script's code is held
# to the screen's words with all white space taken out on both sides, as the dialog is held to a call's question
# (`claudebox.fits`). The screen `paras-1` is a real capture of such a dialog, a scratch session's of 2026-12-01 at
# 200 columns, taken outside Code Mode: Claude Code draws the dialog of a script's call with the same code. No Code
# Mode session's script for such a question was captured: the three forms below are the test's own.

PARAS_Q = {"question": PARAS.question, "header": PARAS.header, "multiSelect": False,
           "options": [{"label": label, "description": description} for label, description in PARAS.options]}
PARAS_SEEN = Question(" ".join(PARAS.question.split()), PARAS.header, PARAS.options, False)   # as the screen draws it


def script(question=PARAS_Q, form="escaped"):
    """A script that asks `question`: its question as a string with `\n` escapes, as a template over several lines,
    or put together from its paragraphs when the script runs, which no code holds whole."""
    words = {"escaped": json.dumps(question["question"]),
             "template": "`" + question["question"] + "`",
             "joined": "[" + ", ".join(json.dumps(one) for one in question["question"].split("\n\n")) + "].join('\\n\\n')"}
    options = ", ".join("{label: %s, description: %s}" % (json.dumps(one["label"]), json.dumps(one["description"]))
                        for one in question["options"])
    return ("const r = await tools.AskUserQuestion({questions: [{question: %s,\n  header: %s, multiSelect: false, "
            "options: [%s]}]});\nr.answers" % (words[form], json.dumps(question["header"]), options))


class Captured(Scripted):
    """`Scripted`, its pane the real capture `paras-1` as it stands, which no key moves."""

    def shown(self):
        return captured("paras-1") if self.open else super().shown()


@pytest.mark.parametrize("form", ["escaped", "template"])
def test_a_real_dialog_of_a_question_of_several_paragraphs_is_the_scripts_pending_question(tmp_path, form):
    assert "\\n\\n" in script(form="escaped") and "\n\n" not in script(form="escaped")   # the break as two characters
    assert PARAS.question in script(form="template")                                      # and as the line ends
    ctx = make_ctx(tmp_path / "state")
    pane = Captured(tmp_path / "claude", code=script(form=form), question=PARAS_Q)
    session = dataclasses.replace(BASE, id=SID, tool="claude", status="waiting", tmux_session=NAME,
                                  claude_session_id=CLAUDE_ID, transcript_path=str(pane.path))
    ctx.catalog, ctx.run_text = Catalog(session), pane.local
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    assert read(ctx) == Reading("unknown", None, "screen-once")
    assert read(ctx) == Reading("pending", Asked("toolu_r#1", 1796004600.0, (PARAS_SEEN,), screen=True))
    assert pane.keys == []


def test_a_question_of_several_paragraphs_is_answered_by_arrows_and_confirmed_by_its_own_words(tmp_path):
    ctx, pane = made(tmp_path, code=script(), question=PARAS_Q)
    item = get_item(ctx.db, ID)
    assert (item["state"], item["stream"], item["ask"]) == ("open", "blocking", PARAS_SEEN.question)
    assert answer(ctx, item, "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {PARAS.question: "Keep red everywhere"}   # the script's words
    assert get_item(ctx.db, ID)["state"] == "answered"


@pytest.mark.parametrize("code", [
    script(form="joined"),                                                    # no code holds the question whole
    script({**PARAS_Q, "question": PARAS.question.replace("fifth run", "sixth run")}),   # another word
    script({**PARAS_Q, "question": "\n\n".join(reversed(PARAS.question.split("\n\n")))}),   # the paragraphs in another order
    script({**PARAS_Q, "options": [{**PARAS_Q["options"][0], "label": "Green for every theme"}, PARAS_Q["options"][1]]}),
], ids=["joined", "another-word", "another-order", "a-label-without-its-comma"])
def test_a_script_that_does_not_hold_the_several_paragraphs_as_the_screen_has_them_is_no_witness(tmp_path, code):
    ctx = make_ctx(tmp_path / "state")
    pane = Captured(tmp_path / "claude", code=code, question=PARAS_Q)
    session = dataclasses.replace(BASE, id=SID, tool="claude", status="waiting", tmux_session=NAME,
                                  claude_session_id=CLAUDE_ID, transcript_path=str(pane.path))
    ctx.catalog, ctx.run_text = Catalog(session), pane.local
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(tmp_path / "claude",))
    for _ in range(3):
        assert read(ctx) == Reading("unknown", None, "screen-unwitnessed")
    assert pane.keys == []


def seen(question="Which store shall the index use?", header="Store", labels=("SQLite", "Postgres")):
    return Question(question, header, tuple((label, None) for label in labels), False)


def test_the_witness_holds_every_character_that_is_no_white_space_in_its_order():
    held = "ask({question: 'Which store shall the index use?', header: 'Store', options: ['SQLite', 'Postgres']})"
    assert claudenative.witnessed(held, seen())
    for other in (seen(question="Which store will the index use?"), seen(header="Stores"),
                  seen(labels=("SQLite", "Postgres 17")), seen(labels=("SQLite", "postgres")),
                  seen(question="Which store shall the index use"[::-1]), seen(question="  "), seen(header=""),
                  seen(labels=())):
        assert not claudenative.witnessed(held, other), other
    # a quote that the script escapes reads as the quote, as before; an escaped line end or tab as the space it is
    assert claudenative.witnessed(held.replace("Which store", "Which \\'new\\' store"),
                                  seen(question="Which 'new' store shall the index use?"))
    assert claudenative.witnessed(held.replace("Which store ", "Which store\\n\\t\\r\\n"), seen())
    assert claudenative.witnessed(held.replace("Which store ", "Which store \\\n"), seen())   # a line continued


def test_what_the_witness_takes_since_it_is_blind_to_white_space_and_the_verbatim_rule_did_not():
    # Said to the coordinator with the change: these are words that the script does not hold as the screen has
    # them, and the witness cannot tell. Each differs from the script by white space alone.
    held = "ask({question: 'Which store shall the index use?', header: 'Store', options: ['Goon', 'No\\none']})"
    assert claudenative.witnessed(held, seen(labels=("Go on", "No one")))            # a space the script has not
    assert claudenative.witnessed(held, seen(question="Which stores hall the index use?", labels=("Goon",)))
    apart = "// options: Keep\n// both\nask({question: 'Which store shall the index use?', header: 'Store'})"
    assert claudenative.witnessed(apart, seen(labels=("Keep // both",)))             # across a line end, mark and all
    assert not claudenative.witnessed(apart, seen(labels=("Keep both",)))            # but never past a character


def test_no_dialog_on_the_screen_is_no_question_and_a_session_with_no_script_is_never_looked_at(tmp_path):
    ctx, pane = made(tmp_path, looks=1)
    pane.open = False
    assert read(ctx) == NONE
    # the turn ends: no script that asks, and no look at the pane at all
    seen = looks(pane)
    pane.entries.append(asst(text("Done."), "msg_e", stop="end_turn"))
    pane.save()
    assert read(ctx) == NONE and read(ctx) == NONE and looks(pane) == seen


def test_a_session_whose_tmux_name_is_out_of_its_form_is_never_given_to_tmux(tmp_path):
    ctx, pane = made(tmp_path, looks=0)
    ctx.catalog.listed[SID] = dataclasses.replace(ctx.catalog.listed[SID], tmux_session="-t evil")
    assert read(ctx) == Reading("unknown", None, "screen-unread") and pane.calls == []


def test_the_second_dialog_of_one_script_is_another_item(tmp_path):
    ctx, pane = made(tmp_path)
    assert get_item(ctx.db, ID)["state"] == "open"
    pane.choose(1)                                                   # answered at the terminal
    pane.open = True                                                 # and the script asks again
    assert read(ctx) == Reading("unknown", None, "screen-once")
    again = read(ctx)
    assert again.state == "pending" and again.asked.call_id == "toolu_r#2"
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["state"] == "resolved_elsewhere"     # the first: answered at the terminal
    assert get_item(ctx.db, native_id(SID, "toolu_r#2"))["state"] == "open"


def test_a_remotes_dialog_is_looked_at_by_one_ssh_step_a_round(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert ctx.pinative.readings()[SID][0].state == "pending"
    steps = [argv[10:] for argv, stdin in pane.calls if stdin == native.REMOTE_STEP]
    assert steps == [["look", NAME, "-"], ["look", NAME, "-"]] and pane.keys == []
    assert get_item(ctx.db, ID)["context"].startswith(f"*{READ_FROM_SCREEN}*")


# The answer: the same arrows and Enter, and the transcript's after-the-fact line.

def test_a_tap_answers_the_dialog_by_arrows_and_the_virtual_result_confirms_it(tmp_path):
    ctx, pane = made(tmp_path)
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and not pane.open
    assert receipt(ctx)["state"] == "recorded"
    item = get_item(ctx.db, ID)
    assert (item["state"], item["reason"]["code"]) == ("answered", "answered")
    assert pane.entries[-1]["toolUseResult"]["answers"] == {ASKED.question: "Postgres"}
    assert not any(key in "123456789" for key in pane.keys)


def test_a_remotes_dialog_is_answered_by_ssh_steps(tmp_path):
    ctx, pane = made(tmp_path, far=True)
    assert answer(ctx, get_item(ctx.db, ID), "3")[0] == 202
    assert pane.keys == ["Down", "Down", "Enter"] and receipt(ctx)["state"] == "recorded"


def not_sent(ctx, why, n=None):
    if why == "other_step":  # the dialog is at another question, which the item now shows: nothing is kept
        assert receipt(ctx) == {**receipt(ctx), "state": "refused", "code": "not_sent",
                                "text": NATIVE_NOT_SENT[why].format(n=n)}
    else:  # kept for another try, or its tries ended: never back to be answered again (C8.21)
        kept_as(receipt(ctx), why, n)


def test_a_script_that_is_over_before_the_tap_ends_it_as_changed(tmp_path):
    ctx, pane = made(tmp_path)
    pane.entries += [*answered_lines(QUESTION, "SQLite"), asst(text("Done."), "msg_e", stop="end_turn")]
    pane.save()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == [] and (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert get_item(ctx.db, ID)["state"] == "resolved_elsewhere"


def test_a_screen_that_shows_another_dialog_than_the_item_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    pane.question = {**QUESTION, "options": [QUESTION["options"][1], QUESTION["options"][0],
                                             QUESTION["options"][2]]}          # the same words in another order
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "other_box")
    pane.question, pane.open = QUESTION, False
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    not_sent(ctx, "no_box")


def test_a_dialog_whose_words_the_script_does_not_hold_gets_no_key(tmp_path):
    ctx, pane = made(tmp_path)
    other = CODE.replace("Postgres", "MySQL")
    pane.entries = [prompt(), repl(code=other), dispatched(code=other), poll()]
    pane.save()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == []
    not_sent(ctx, "changed")


def test_an_answer_gained_between_the_arrows_and_enter_sends_no_enter(tmp_path):
    ctx, pane = made(tmp_path)

    def answered_meanwhile(key):
        if key == "Down":
            pane.entries += answered_lines(QUESTION, "SQLite")
            pane.save()
        return False
    pane.on_key = answered_meanwhile
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down"]
    not_sent(ctx, "arrow_moved", n=2)


@pytest.mark.parametrize("written", [
    lambda: answered_lines(QUESTION, "Neither"),                                     # another option
    lambda: answered_lines({**QUESTION, "question": "Another question?"}, "Postgres"),
    lambda: [asst(text("Done."), "msg_e", stop="end_turn")],                         # no result at all
])
def test_a_virtual_result_that_does_not_hold_the_option_for_this_question_is_uncertain(tmp_path, monkeypatch,
                                                                                    written):
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 2)
    ctx, pane = made(tmp_path)
    pane.result = lambda label: written()
    assert answer(ctx, get_item(ctx.db, ID), "2")[0] == 202
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_typed_answer_is_not_taken_for_a_question_read_from_the_screen(tmp_path):
    ctx, pane = made(tmp_path)
    status, body = reply(ctx, "Teal", ID)
    assert body["error"]["code"] == "not_answerable" and pane.keys == []


def test_the_audit_holds_no_word_of_the_dialog(tmp_path):
    ctx, pane = made(tmp_path)
    assert answer(ctx, get_item(ctx.db, ID), "1")[0] == 202
    records = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
    assert "SQLite" not in json.dumps(records) and "index" not in json.dumps(records)
    assert [one["status"] for one in records if one["op"] == "native-answer"] == ["calling", "answered"]
    assert pinative.TOOLS and claudenative.REPL_TOOL == "REPL"
