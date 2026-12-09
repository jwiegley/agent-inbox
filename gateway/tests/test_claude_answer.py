"""John's answer to a Claude session's own question, given in Claude Code's dialog by the gateway itself (the
contracts' C8.16): the transcript read afresh, the terminal looked at before a key is sent and again before Enter,
the pointer moved by arrows alone and seen after each, and the answer confirmed from the transcript's result. The
terminal here is scripted, drawn as the real dialog is (`tests.claudeboxes`, which `test_claudebox` holds to real
captures) and moved as the real one was seen to move; the transcript is a real file of the test's."""
import dataclasses
import json

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import native
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, remote_step_argv, target_of
from agent_inbox.readers import claudenative, pinative
from agent_inbox.readers.run import RunResult, TextResult
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import NATIVE_NOT_SENT
from tests.claudeboxes import dialog, preview_dialog, screen
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, enrol, kept_as, make_ctx, run
from tests.test_claudenative import BASE, CLAUDE_ID, SID, ask, asst, lines, prompt
from tests.test_claudenative import part as far_part
from tests.test_claudenative import write as write_file
from tests.test_native_answer import PANE, Catalog, answer, answered, receipt, records

QUESTION = {"question": "Which store shall the index use?", "header": "Store", "multiSelect": False,
            "options": [{"label": "SQLite", "description": "One file."}, {"label": "Postgres", "description": ""},
                        {"label": "Neither", "description": "Keep the flat files."}]}
ID = native_id(SID, "toolu_q")
NAME = "agentdeck_claude-work_1a2b3c4d"
FAR_PATH = f"/home/dev/.claude/projects/-work-project/{CLAUDE_ID}.jsonl"
ARROWS = {"Down": "down", "Up": "up"}


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)
    monkeypatch.setattr(native, "CONFIRM_EVERY_S", 0)


def said(call_id, answers, *, error=False):
    """The line that Claude Code writes when its dialog is answered, as a real one had it: the `tool_result` of
    the call, and beside the message the line's own `toolUseResult` with each question's answer."""
    text = "Your questions have been answered: " + ", ".join(f'"{q}"="{a}"' for q, a in (answers or {}).items())
    block = {"type": "tool_result", "content": text, "tool_use_id": call_id}
    if error:
        block["is_error"] = True
    entry = {"parentUuid": "p", "isSidechain": False, "type": "user", "sessionId": CLAUDE_ID,
             "message": {"role": "user", "content": [block]}, "uuid": "u", "timestamp": "2026-11-30T02:11:00.000Z"}
    if answers is not None:
        entry["toolUseResult"] = {"questions": [QUESTION], "answers": answers, "annotations": {}}
    return entry


class Reader:
    def __init__(self, root):
        self.roots, self.claude_roots, self.now = (), (root,), {}

    def readings(self):
        return dict(self.now)

    def failing(self):
        return {}

    def unread_sessions(self, now):
        return []


class Dialog:
    """A Claude session's pane with the dialog of its open call in it, moved by the keys as the real dialog was
    seen to move, and the session's transcript, which an answer writes the call's result to. Down and Up move the
    pointer one row and stop at the ends; Enter on an option answers with it; a DIGIT answers with its option at
    once, as the real dialog does, which is why none may ever be sent. `calls` are the argv of every command,
    tmux's or ssh's, with what was given on its standard input."""

    def __init__(self, root, *, question=QUESTION, call_id="toolu_q", far=False):
        self.root, self.question, self.call_id, self.far = root, question, call_id, far
        self.pointer, self.open, self.mode, self.dead, self.pane = 1, True, "0", "0", PANE
        self.calls, self.keys, self.targets = [], [], []
        self.entries = [prompt(), asst(ask(call_id, [question]))]
        self.on_key = None  # called with each key before it takes effect; True from it swallows the key
        self.fail = set()  # the steps whose command fails: `look`, `down`, `up`, `enter`, `record`
        self.result = lambda label: said(self.call_id, {self.question["question"]: label})
        self.drawn = None  # another dialog's lines, shown in place of this one's
        self.path = self.save()

    def save(self):
        return write_file(self.root, self.entries)

    def options(self):
        return [(one["label"], one["description"] or None) for one in self.question["options"]]

    def previews(self):
        return [one.get("preview") for one in self.question["options"]]

    def shown(self):
        if not self.open:
            return ["", "\u276f Ask me which store.", "", "\u23fa Answered Claude's questions:", "", "\u2500" * 200,
                    "\u276f", "\u2500" * 200]
        if self.drawn is None and any(self.previews()):  # the dialog of a question whose options have previews
            return screen(preview_dialog(self.question["question"], self.question["header"], self.options(),
                                         self.previews(), pointer=self.pointer))
        return screen(self.drawn or dialog(self.question["question"], self.question["header"], self.options(),
                                           pointer=self.pointer))

    def choose(self, number):
        self.entries.append(self.result(self.question["options"][number - 1]["label"]))
        self.save()
        self.open = False

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.mode != "0":
            return
        options = len(self.question["options"])
        if key == "Down":  # past the options: the typed answer's row, where there is one, and `Chat about this`
            self.pointer = min(options + (1 if any(self.previews()) else 2), self.pointer + 1)
        elif key == "Up":
            self.pointer = max(1, self.pointer - 1)
        elif key == "Enter" and self.pointer <= options:
            self.choose(self.pointer)
        elif key in "123456789" and int(key) <= options:
            self.choose(int(key))  # a digit chooses and submits at once

    def look(self):
        return [f"{self.mode} {self.dead} {self.pane}", *self.shown()]

    def aimed(self, target, look=False):
        self.targets.append(target)
        assert target == PANE or (look and target == target_of(NAME)), self.targets

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((list(argv), None))
        assert argv[:2] == ["tmux", "-u"] and timeout == native.TMUX_TIMEOUT_S and env is None
        if argv[2] == "display-message":
            self.aimed(argv[5], look=True)
            assert argv == look_argv(argv[5])
            return TextResult(1, "", False) if "look" in self.fail else TextResult(0, "\n".join(self.look()) + "\n",
                                                                                 False)
        self.aimed(argv[argv.index("-t") + 1])
        assert argv[2] == "send-keys" and argv == key_argv(PANE, argv[-1])
        if {"Enter": "enter", **ARROWS}.get(argv[-1], "digit") in self.fail:
            return TextResult(1, "", False)
        self.press(argv[-1])
        return TextResult(0, "", False)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append((list(argv), stdin))
        assert self.far, "a session of this host is reached by no ssh command"
        assert argv[:6] == [pinative.SSH, "-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10"]
        assert argv[6:10] == ["builder@clio", "sh", "-s", "--"] and max_stdout is not None
        words = argv[10:]
        if stdin == pinative.REMOTE_SCRIPT:
            assert words == [f"{SID}::{FAR_PATH}"]                   # the transcript, read anew by the reader's script
            return RunResult(255, None, 0, "", False) if "record" in self.fail else answered(
                {SID: far_part(*self.entries)})
        assert stdin == REMOTE_STEP and words[1] == NAME and argv == remote_step_argv("builder@clio", *words)
        step = words[0]
        self.aimed(target_of(NAME) if words[2] == "-" else words[2], look=step == "look")
        if step in self.fail:
            return answered({"state": "failed"})
        if step != "look":
            self.press({"enter": "Enter", "down": "Down", "up": "Up"}[step])
        return answered({"state": "sent"} if step == "enter" else {"state": "seen", "screen": [*self.look(), ""]})


def made(tmp_path, *, far=False, **pane):
    """A context whose engine has made the item of the session's open call, the session's pane and transcript
    scripted: `(ctx, pane, item)`. `ctx.device` is an enrolled device."""
    ctx = make_ctx(tmp_path / "state")
    scripted = Dialog(tmp_path / "claude", far=far, **pane)
    session = dataclasses.replace(BASE, id=SID, tool="claude", title="claude-work", group="Personal",
                                  status="waiting", tmux_session=NAME, claude_session_id=CLAUDE_ID,
                                  transcript_path=FAR_PATH if far else str(scripted.path),
                                  **({"host": "clio", "remote": "clio"} if far else {}))
    ctx.catalog, ctx.pinative = Catalog(session), Reader(tmp_path / "claude")
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: session}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    ctx.holds.attach(ctx.engine)
    ctx.pinative.now = {SID: (claudenative.judge(lines(*scripted.entries), whole=True), CTX_NOW)}
    run(ctx.engine.tick())
    ctx.device = enrol(ctx)
    return ctx, scripted, get_item(ctx.db, ID)


def state(ctx):
    item = get_item(ctx.db, ID)
    return item["state"], item["stream"], (item["reason"] or {}).get("code")


def stopped(ctx, pane, why, keys=(), n=None):
    assert pane.keys == list(keys)
    # Kept as John's answer and tried again by the gateway: never back in its run to be answered again (C8.21)
    assert state(ctx) == kept_as(receipt(ctx), why, n)


# The whole path.

def test_a_tap_moves_the_pointer_to_the_option_by_an_arrow_and_the_transcript_confirms_it(tmp_path):
    ctx, pane, item = made(tmp_path)
    assert item["marks"]["needs_pane"] is None and all(option["enabled"] for option in item["options"])
    status, body = answer(ctx, item, "2")
    assert status == 202 and body["receipt"]["state"] in ("held", "sending", "recorded")
    assert pane.keys == ["Down", "Enter"]
    assert [argv for argv, _ in pane.calls] == [
        look_argv(target_of(NAME)), key_argv(PANE, "Down"), look_argv(PANE), key_argv(PANE, "Enter")]
    assert receipt(ctx)["state"] == "recorded" and receipt(ctx)["text"] == "\u2713 Recorded"
    stored = get_item(ctx.db, ID)
    assert state(ctx) == ("answered", None, "answered") and stored["reason"]["text"].startswith("Answered 2")
    assert [(one["status"], one.get("digits"), one.get("arrows")) for one in records(ctx)] == [
        ("calling", None, None), ("answered", 0, 1)]
    assert "Postgres" not in json.dumps(records(ctx)) and "store" not in json.dumps(records(ctx))


def test_a_question_of_several_paragraphs_is_found_on_the_screen_and_answered(tmp_path):
    # Seen live on 2026-12-01: the dialog draws the bar alone between two paragraphs, the reader took that line for
    # one out of the question's form, and each answer was refused, `no_box`, with the dialog whole on the screen.
    asks = {**QUESTION, "question": "The index has outgrown its flat files, and two stores were tried.\n\n"
                                    "SQLite kept every query under a second. Postgres did too, with a server to "
                                    "keep.\n\nWhich store shall the index use?"}
    ctx, pane, item = made(tmp_path, question=asks)
    drawn = pane.shown()
    assert sum(line == "\u2502" for line in drawn) == 2              # the bar alone, between the three paragraphs
    status, _ = answer(ctx, item, "2")
    assert status == 202 and pane.keys == ["Down", "Enter"]
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    assert [(one["status"], one.get("cause")) for one in records(ctx)] == [("calling", None), ("answered", None)]


@pytest.mark.parametrize("stands,choice,keys", [
    (1, "1", ["Down", "Up", "Enter"]),                               # there already: seen to leave it and come back
    (1, "3", ["Down", "Down", "Enter"]),
    (3, "3", ["Down", "Up", "Enter"]),                               # the row after the last option is the typed answer's
    (3, "1", ["Up", "Up", "Enter"]),
    (4, "2", ["Up", "Up", "Enter"]),                                 # from `Type something.`
    (5, "3", ["Up", "Up", "Enter"]),                                 # from `Chat about this`
    (2, "3", ["Down", "Enter"]),
])
def test_the_pointer_is_walked_one_row_a_key_from_wherever_it_stands_and_must_be_seen_to_move(tmp_path, stands,
                                                                                            choice, keys):
    ctx, pane, item = made(tmp_path)
    pane.pointer = stands
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {
        QUESTION["question"]: QUESTION["options"][int(choice) - 1]["label"]}
    assert records(ctx)[-1]["arrows"] == len(keys) - 1 and records(ctx)[-1]["digits"] == 0
    looks = [argv for argv, _ in pane.calls if argv[2] == "display-message"]
    assert len(looks) == len(keys)                                   # the first look, and one after each arrow


def test_no_digit_is_ever_sent_since_a_digit_answers_the_dialog_at_once(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.press("3")                                                  # what the dialog does with one
    assert not pane.open and pane.entries[-1]["toolUseResult"]["answers"] == {QUESTION["question"]: "Neither"}
    for choice in ("1", "2", "3"):
        ctx, pane, item = made(tmp_path / choice)
        answer(ctx, item, choice)
        assert set(pane.keys) <= {"Down", "Up", "Enter"} and receipt(ctx)["state"] == "recorded"
        assert not any("-l" in argv for argv, _ in pane.calls)       # and no key is sent as a literal character


def test_a_session_of_another_host_is_answered_by_one_ssh_command_a_step(tmp_path):
    ctx, pane, item = made(tmp_path, far=True)
    answer(ctx, item, "3")
    assert receipt(ctx)["state"] == "recorded" and state(ctx) == ("answered", None, "answered")
    steps = [(argv[10], stdin == REMOTE_STEP) for argv, stdin in pane.calls]
    record = (f"{SID}::{FAR_PATH}", False)
    assert steps == [record, ("look", True), ("down", True), ("down", True), record, ("enter", True), record]
    assert pane.keys == ["Down", "Down", "Enter"] and pane.calls[1][0][10:] == ["look", NAME, "-"]
    assert pane.calls[2][0][10:] == ["down", NAME, PANE] and pane.calls[5][0][10:] == ["enter", NAME, PANE]


@pytest.mark.parametrize("label", ['Say "yes" and \'go\'', "-rf --force", "$(touch pwned); `id`", "back\\slash", "9"])
def test_an_options_words_never_reach_a_command(tmp_path, label):
    question = {**QUESTION, "options": [{"label": "First", "description": ""}, {"label": label, "description": ""}]}
    ctx, pane, item = made(tmp_path, question=question)
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "recorded" and pane.keys == ["Down", "Enter"]
    assert not any(label in word for argv, _ in pane.calls for word in argv)


# Each stop sends nothing, or says what it sent.

def test_a_call_that_is_pending_no_more_ends_the_answer_as_changed_and_the_item_as_answered_in_the_pane(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.choose(1)                                                   # John answered at the terminal meanwhile
    answer(ctx, item, "2")
    assert pane.keys == [] and pane.calls == []
    assert (receipt(ctx)["state"], receipt(ctx)["code"]) == ("refused", "changed")
    assert state(ctx) == ("resolved_elsewhere", None, "answered_in_pane") and records(ctx) == []


def test_a_transcript_that_cannot_be_read_sends_nothing(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.path.unlink()
    answer(ctx, item, "2")
    stopped(ctx, pane, "no_record")
    ctx.pinative = None                                              # nor with no reader to say where it is read
    answer(ctx, get_item(ctx.db, ID), "2")
    stopped(ctx, pane, "no_record")
    assert pane.calls == []


@pytest.mark.parametrize("now", [
    {**QUESTION, "options": [QUESTION["options"][1], QUESTION["options"][0], QUESTION["options"][2]]},
    {**QUESTION, "question": "Which store, then?"},
    {**QUESTION, "multiSelect": True},
    {**QUESTION, "options": QUESTION["options"][:2]},
])
def test_a_transcript_whose_question_is_not_the_one_shown_sends_nothing(tmp_path, now):
    ctx, pane, item = made(tmp_path)
    pane.entries[-1] = asst(ask("toolu_q", [now]))
    pane.save()
    answer(ctx, item, "2")
    stopped(ctx, pane, "changed")
    assert pane.calls == []


OPTIONS = [(one["label"], one["description"] or None) for one in QUESTION["options"]]
TABS = [line.replace(" \u2610 Store", "\u2190  \u2610 Store  \u2714 Submit  \u2192")
        for line in dialog(QUESTION["question"], "Store", OPTIONS)]


@pytest.mark.parametrize("how,why", [
    ({"mode": "1"}, "scrolled"), ({"dead": "1"}, "no_terminal"), ({"open": False}, "no_box"),
    ({"pane": "seven"}, "no_terminal"), ({"fail": {"look"}}, "no_terminal"),
    ({"drawn": dialog("Which shade?", "Store", OPTIONS)}, "other_box"),
    ({"drawn": dialog(QUESTION["question"], "Shade", OPTIONS)}, "other_box"),
    ({"drawn": dialog(QUESTION["question"], "Store", OPTIONS[:2])}, "other_box"),
    ({"drawn": TABS}, "no_box"),                                     # a dialog of tabs: several questions, or choices
])
def test_a_terminal_that_does_not_show_the_questions_dialog_sends_nothing(tmp_path, how, why):
    ctx, pane, item = made(tmp_path)
    for name, value in how.items():
        setattr(pane, name, value)
    assert answer(ctx, item, "2")[0] == 202
    stopped(ctx, pane, why)
    assert records(ctx) == []                                        # nothing was begun: no `calling` record


def test_an_arrow_that_does_not_move_the_pointer_stops_the_answer_and_no_enter_follows(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Down"                          # the dialog takes no arrow: a dead frame
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_stuck", ["Down"])
    assert [(one["status"], one.get("reason"), one.get("arrows"), one.get("pointer")) for one in records(ctx)] == [
        ("calling", None, None, None), ("not_sent", "arrow_stuck", 1, None)]
    looks = [argv for argv, _ in pane.calls if argv[2] == "display-message"]
    assert len(looks) == 1 + native.LOOKS_MOST                       # looked for it LOOKS_MOST times, and gave up


def test_a_dialog_that_goes_after_an_arrow_stops_the_answer(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: setattr(pane, "open", False)           # answered at the terminal as the arrow went
    answer(ctx, item, "2")
    stopped(ctx, pane, "arrow_sent", ["Down"])
    pane.open, pane.on_key, pane.fail, pane.keys = True, None, {"down"}, []
    answer(ctx, get_item(ctx.db, ID), "2")                           # the arrow's own command fails, and the
    stopped(ctx, pane, "arrow_stuck")                                # dialog is seen again, its pointer where it was


def test_a_stop_after_an_arrow_says_which_row_it_left_the_pointer_on(tmp_path):
    ctx, pane, item = made(tmp_path)
    pane.on_key = lambda key: key == "Up"                            # Down leaves row 1, and Up does not bring it back
    answer(ctx, item, "1")
    stopped(ctx, pane, "arrow_moved", ["Down", "Up"], n=2)
    assert receipt(ctx)["text"] == ("Answered 1, not delivered yet: an arrow was sent; the pointer was last seen on "
                                    "row 2; trying again")
    assert [(one["status"], one.get("reason"), one.get("arrows"), one.get("pointer")) for one in records(ctx)][-1] == (
        "not_sent", "arrow_moved", 2, 2)
    assert "Enter" not in pane.keys and pane.pointer == 2            # no third arrow is sent to put it back


def test_the_transcript_is_read_again_before_enter_and_a_call_that_is_no_longer_this_one_gets_none(tmp_path):
    ctx, pane, item = made(tmp_path)

    def asked_again(key):
        # The same question asked again under another call: the screen cannot tell the two apart.
        pane.entries += [said("toolu_q", {QUESTION["question"]: "SQLite"}), asst(ask("toolu_r", [QUESTION]), "msg_2")]
        pane.save()
    pane.on_key = asked_again
    answer(ctx, item, "2")
    assert pane.keys == ["Down"]                                     # and no Enter
    stopped(ctx, pane, "arrow_moved", ["Down"], n=2)
    ctx, pane, item = made(tmp_path / "back")
    pane.on_key = lambda key: asked_again(key) if key == "Up" else None
    pane.asked_again = asked_again
    answer(ctx, item, "1")                                           # the pointer back where it stood: no row is named
    stopped(ctx, pane, "arrow_sent", ["Down", "Up"])


@pytest.mark.parametrize("written", [
    {QUESTION["question"]: "SQLite"},                                # another option's label
    {QUESTION["question"]: "Postgres", "Another?": "Yes"},           # more than the one question
    {"Which store?": "Postgres"},                                    # another question's
    {},
    None,                                                            # a result with no answers: dismissed
])
def test_a_result_that_does_not_say_the_option_is_uncertain_never_a_success(tmp_path, written):
    ctx, pane, item = made(tmp_path)
    pane.result = lambda label: said("toolu_q", written)
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"
    assert state(ctx)[0] == "uncertain" and records(ctx)[-1]["status"] == "uncertain"


def test_an_error_result_and_no_result_in_time_are_uncertain(tmp_path, monkeypatch):
    ctx, pane, item = made(tmp_path)
    pane.result = lambda label: said("toolu_q", {QUESTION["question"]: label}, error=True)
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "uncertain"
    monkeypatch.setattr(native, "CONFIRM_READS_MOST", 3)
    ctx, pane, item = made(tmp_path / "none")
    pane.choose = lambda number: setattr(pane, "open", False)        # the dialog closes and nothing is written
    answer(ctx, item, "2")
    assert pane.keys == ["Down", "Enter"] and receipt(ctx)["state"] == "uncertain"


def test_a_result_is_found_though_the_tail_does_not_show_where_its_turn_began(tmp_path, monkeypatch):
    # After the answer the reading may be `unknown`, the tail too short to show the turn's start: the result that
    # names the call still says what it says.
    ctx, pane, item = made(tmp_path)
    real = claudenative.judge
    monkeypatch.setattr(claudenative, "judge", lambda lines, *, whole: (
        real(lines, whole=whole) if real(lines, whole=whole).state == "pending" else pinative.unknown("no-turn-start")))
    answer(ctx, item, "2")
    assert receipt(ctx)["state"] == "recorded"


def test_a_session_that_is_no_longer_listed_or_has_no_terminal_gets_no_command(tmp_path):
    ctx, pane, item = made(tmp_path)
    listed = ctx.catalog.listed[SID]
    for now in (dataclasses.replace(listed, tmux_session="-L evil"), dataclasses.replace(listed, tmux_session=None),
                dataclasses.replace(listed, tool="codex"), None):
        ctx.catalog.listed = {} if now is None else {SID: now}
        answer(ctx, get_item(ctx.db, ID), "2")
        stopped(ctx, pane, "no_terminal")
    assert pane.calls == []


# A question whose options have previews (C8.16): another drawing of the dialog, the same keys.

SKETCHED = {**QUESTION, "options": [{**QUESTION["options"][0], "preview": "+---+\n| a |\n+---+"},
                                    {**QUESTION["options"][1], "preview": "+---+---+\n| a | b |\n+---+---+"},
                                    QUESTION["options"][2]]}


@pytest.mark.parametrize("stands,choice,keys", [
    (1, "2", ["Down", "Enter"]),
    (1, "1", ["Down", "Up", "Enter"]),
    (3, "3", ["Down", "Up", "Enter"]),                               # Down from the last option is `Chat about this`
    (4, "2", ["Up", "Up", "Enter"]),                                 # from `Chat about this`, the list's mark on 3
    (2, "3", ["Down", "Enter"]),                                     # the option with no preview
])
def test_a_dialog_with_previews_is_answered_by_the_same_arrows_and_enter(tmp_path, stands, choice, keys):
    ctx, pane, item = made(tmp_path, question=SKETCHED)
    assert item["marks"]["needs_pane"] is None and all(option["enabled"] for option in item["options"])
    assert "Previews" in item["context"] and "| a | b |" in item["context"]      # the page has them all to show
    pane.pointer = stands
    answer(ctx, item, choice)
    assert pane.keys == keys and receipt(ctx)["state"] == "recorded"
    assert pane.entries[-1]["toolUseResult"]["answers"] == {
        QUESTION["question"]: QUESTION["options"][int(choice) - 1]["label"]}


def test_a_call_with_previews_whose_screen_shows_the_plain_dialog_gets_no_key_and_the_other_way_about(tmp_path):
    ctx, pane, item = made(tmp_path, question=SKETCHED)
    pane.drawn = dialog(QUESTION["question"], "Store", OPTIONS)
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")
    ctx, pane, item = made(tmp_path / "plain")
    pane.drawn = preview_dialog(QUESTION["question"], "Store", OPTIONS, ["a", "b", None])
    answer(ctx, item, "2")
    stopped(ctx, pane, "other_box")
