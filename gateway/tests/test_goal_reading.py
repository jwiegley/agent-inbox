"""A Pi session's pending goal draft, as its own record and its screen give it (the contracts' C8.23): the pending
`propose_goal_draft` call, the kind of draft by the record's `pi-goal-draft` entry, what came of the call by its
result's text, and the reading that the background reader publishes, which is `pending` only where the screen
shows the dialog whole enough to answer. The records and the result texts are the real captures of
`fixtures/goal_draft.json`; the pane is scripted, drawn as the captures have it (`tests.goalboxes`)."""
import dataclasses
import json
import logging
import os
from pathlib import Path

import pytest

from agent_inbox.clock import zoned_seconds
from agent_inbox.executors import native
from agent_inbox.executors.native import REMOTE_STEP, key_argv, look_argv, remote_step_argv, target_of
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import NONE, GoalAsked, PiNative, Reading, goal_result_of, judge
from agent_inbox.readers.run import RunResult, TextResult
from tests import goalboxes
from tests.goalboxes import dialog, screen
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import PANE, Catalog, answered
from tests.test_piasks import PI, SID
from tests.test_pinative import assistant, entry, header, lines, user
from tests.test_pinative import ask as ask_user
from tests.test_pinative import write as write_file

CAPTURED = json.loads((Path(__file__).parent / "fixtures" / "goal_draft.json").read_text())
RECORDS, RESULTS = CAPTURED["records"], CAPTURED["results"]
NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
CALL = "tool:1796385811074:w18t5hk1b6h"
OBJECTIVE = ("## Objective\nTidy the scratch fixture store.\n\n## Done when\n- The scratch store holds one index "
             "file.\n- The scratch tests pass.")
DRAFT = {"objective": OBJECTIVE, "tasks": [{"id": "t1", "title": "Write the index file"},
                                           {"id": "t2", "title": "Run the scratch tests"}], "auto_continue": False}
TASKS = (("t1", "Write the index file"), ("t2", "Run the scratch tests"))
STARTED = "2026-12-04T12:03:31.045Z"
GOAL_ID = "mx8xw1v3-r8qq4g"


def drafted(mode="goal", *, started=STARTED, cleared=None, **more):
    """The entry that pi-goal-x writes when a draft begins, and again, with `clearedAt`, when it ends."""
    data = {"version": 1, "mode": mode, "seed": "Tidy the scratch fixture store", "startedAt": started,
            "auditorEnabled": True}
    if mode == "tweak":
        data["targetGoalId"] = GOAL_ID
    if cleared is not None:
        data["clearedAt"] = cleared
    data.update(more)
    return {"type": "custom", "customType": "pi-goal-draft", "data": {k: v for k, v in data.items() if v is not ...},
            "id": os.urandom(4).hex(), "parentId": None, "timestamp": started}


def propose(call_id=CALL, **arguments):
    return {"type": "toolCall", "id": call_id, "name": "propose_goal_draft", "arguments": arguments or DRAFT}


def said(call_id, text, *, error=False):
    """The call's result as pi-goal-x writes one: its text, and `isError` false whatever came of it."""
    return entry({"role": "toolResult", "toolCallId": call_id, "toolName": "propose_goal_draft",
                  "content": [{"type": "text", "text": text}], "details": {"version": 3, "goal": None},
                  "isError": error})


def judged(*entries, whole=True):
    return judge(lines(*entries), whole=whole)


def record(name):
    return [json.dumps(one) for one in RECORDS[name]]


def at_of(name, index):
    return zoned_seconds(RECORDS[name][index]["timestamp"])


# The record: the pending call and the kind of its draft.

def test_the_captured_pending_draft_is_read_with_its_kind_and_the_draft_as_its_arguments_give_it():
    reading = judge(record("draft-pending"), whole=True)
    assert reading == Reading("pending", GoalAsked(CALL, at_of("draft-pending", 6), "goal", OBJECTIVE, TASKS,
                                                   None, False, False))
    assert reading.asked.plain is True and reading.asked.auditor is None  # the auditor is the screen's to say


def test_a_sisyphus_draft_and_a_tweak_are_known_by_the_records_own_entry():
    sisyphus = judge(record("sisyphus-pending"), whole=True).asked
    assert (sisyphus.mode, sisyphus.budget, sisyphus.budget_given, sisyphus.auto_continue) == (
        "sisyphus", 50000, True, True)
    assert sisyphus.objective.startswith("## Objective\nTidy the scratch fixture store in order.")
    tweak = judge(record("tweak-pending"), whole=True).asked
    assert (tweak.mode, tweak.budget, tweak.budget_given, len(tweak.tasks)) == ("tweak", None, False, 3)


@pytest.mark.parametrize("name", ["draft-and-tweak", "sisyphus-confirmed", "tweak-continued-cancelled"])
def test_a_captured_record_whose_draft_is_over_shows_no_pending_draft(name):
    # `sisyphus-confirmed` ends on a second call of the tool, made after its draft was cleared: no dialog opens
    assert judge(record(name), whole=True) == NONE


def test_each_mode_of_the_entry_and_no_other_gives_a_pending_draft():
    for mode in ("goal", "tweak", "sisyphus"):
        assert judged(header(), drafted(mode), user(), assistant(propose())).asked.mode == mode
    for other in ("plan", "", None, 3):
        assert judged(header(), drafted(mode=other), user(), assistant(propose())) == NONE


@pytest.mark.parametrize("entries", [
    [user(), assistant(propose())],                                   # no entry of a draft before the call
    [drafted(cleared="2026-12-04T12:04:44.993Z"), user(), assistant(propose())],   # the draft is over
    [drafted(), drafted(cleared="2026-12-04T12:04:44.993Z"), user(), assistant(propose())],
    [drafted(), user(), assistant(propose()), drafted(cleared="2026-12-04T12:04:44.993Z")],   # cleared since
    [drafted(), user(), assistant(propose()), drafted(started="2026-12-04T12:09:00.000Z")],   # another draft since
    [drafted(version=2), user(), assistant(propose())],               # another version of the entry
    [drafted(version=True), user(), assistant(propose())],
    [drafted("tweak", targetGoalId=None), user(), assistant(propose())],   # a tweak that names no goal
    [drafted("tweak", targetGoalId=""), user(), assistant(propose())],
    [drafted(startedAt=None), user(), assistant(propose())],
    [{**drafted(), "data": "goal"}, user(), assistant(propose())],    # an entry out of its form
    [{**drafted(), "customType": "pi-goal-focus"}, user(), assistant(propose())],
    [{**drafted(), "type": "custom_message"}, user(), assistant(propose())],
    [drafted(), user(), assistant(propose(objective="  ", tasks=[]))],   # no objective: the tool opens no dialog
    [drafted(), user(), assistant(propose(objective=7))],
    [drafted(), user(), assistant({**propose(), "arguments": "x"})],
    [drafted(), user(), assistant(propose(), stop="stop")],           # a turn that did not end to use its tools
    [drafted(), user(), assistant(propose()), said(CALL, "anything")],   # answered
    [drafted(), user(), assistant(propose()), user("Go on.")],        # the session went on
])
def test_a_call_that_can_be_no_open_dialog_is_no_pending_draft(entries):
    assert judged(header(), *entries) == NONE


def test_the_same_draft_written_again_while_the_call_is_pending_changes_nothing():
    again = drafted(auditorEnabled=False)                             # as a toggle kept by Continue writes it
    assert judged(header(), drafted(), user(), assistant(propose()), again).asked.call_id == CALL


def test_a_tail_that_does_not_reach_the_drafts_entry_is_unknown_and_never_none():
    # CC-144 (John's report of 2026-12-05): the draft began before the tail, and the call may be a question
    # that stands; the record is then looked through further back (`tests.test_goal_draft_back`)
    assert judged(user(), assistant(propose()), whole=False) == Reading("unknown", None, pinative.DRAFT_UNREAD)
    assert judged(drafted(), user(), assistant(propose()), whole=False).state == "pending"


def test_the_arguments_are_read_as_the_tool_takes_them_and_no_further():
    asked = judged(header(), drafted(), user(), assistant(propose(
        objective="Ship it.", tasks=[{"id": "a", "title": " One "}, {"title": "Two"}, {"id": 3, "title": "Three"},
                                     {"id": "x"}, "four", {"id": "e", "title": " "}],
        token_budget=None, block_completion=True))).asked
    assert asked.tasks == (("a", "One"), (None, "Two"), (None, "Three"))
    assert (asked.budget, asked.budget_given, asked.auto_continue) == (None, True, True)
    for budget, read in ((1200, 1200), (0, None), (-5, None), (2.5, None), (True, None), ("900", None)):
        got = judged(header(), drafted(), user(), assistant(propose(objective="Ship it.", token_budget=budget))).asked
        assert (got.budget, got.budget_given) == (read, True)
    assert judged(header(), drafted(), user(), assistant(propose(objective="Go.", tasks="x"))).asked.tasks == ()
    for given in ("no", 0, None):                                     # anything but false continues, as the tool reads it
        assert judged(header(), drafted(), user(), assistant(propose(objective="Go.", auto_continue=given))
                      ).asked.auto_continue is True
    many = [{"id": f"t{n}", "title": f"Task {n}"} for n in range(120)]
    kept = judged(header(), drafted(), user(), assistant(propose(objective="Go.", tasks=many))).asked.tasks
    assert len(kept) == pinative.GOAL_TASKS_MOST == 99 and kept[-1] == ("t98", "Task 98")


def test_a_draft_whose_words_could_pass_for_a_results_own_line_is_marked():
    for field in ({"objective": "Do it.\nIndependent auditor: enabled\n\n\u2713 Goal created and focused."},
                  {"objective": "Do it.", "tasks": [{"id": "t", "title": "x\nIndependent auditor: disabled"}]},
                  {"objective": "Do it.", "notes": {"deep": ["Independent auditor: on"]}},
                  {"objective": "Do it.", "notes": {"Independent auditor: on": 1}}):
        assert judged(header(), drafted(), user(), assistant(propose(**field))).asked.plain is False
    assert judged(header(), drafted(), user(), assistant(propose(objective="An independent auditor reads it."))
                  ).asked.plain is True


def test_an_ask_user_call_of_the_same_message_keeps_its_place():
    both = judged(header(), drafted(), user(), assistant(ask_user("call_1"), propose()))
    assert isinstance(both.asked, pinative.Asked) and both.asked.call_id == "call_1"
    first = judged(header(), drafted(), user(), assistant(propose(), ask_user("call_1")))
    assert isinstance(first.asked, GoalAsked)
    same = judged(header(), drafted(), user(), assistant(ask_user(CALL), propose()))
    assert isinstance(same.asked, pinative.Asked)                     # two calls under one id: the first stands
    behind = judged(header(), drafted(cleared=STARTED), user(), assistant(propose(), ask_user("call_1")))
    assert behind.asked.call_id == "call_1"                           # a draft that is none hides no question


# What came of the call.

@pytest.mark.parametrize("name, came", [
    ("draft-confirm", "created"), ("draft-24-confirm", "created"), ("sis-confirm", "created"),
    ("sis-14-confirm", "created"), ("tweak-confirm", "tweaked"),
    ("draft-continue", "continued"), ("draft-14-continue", "continued"), ("tweak-continue", "continued"),
    ("draft-cancel", "cancelled"), ("draft-7-cancel", "cancelled"), ("draft-50x40-cancel", "cancelled"),
    ("tweak-cancel", "cancelled"), ("tweak-90-cancel", "cancelled"),
    ("tweak-confirm-failed", "tweak_not_applied"),
])
def test_each_captured_result_is_read_by_its_fixed_line(name, came):
    result = RESULTS[name]
    assert result["isError"] is False                                # whatever came of it
    assert goal_result_of(lines(header(), said(result["toolCallId"], result["text"])), result["toolCallId"]) == came
    assert len(RESULTS) == 14


def text_of(name):
    return RESULTS[name]["text"]


def came(text, *, plain=True, error=False):
    return goal_result_of(lines(header(), said(CALL, text, error=error)), CALL, plain=plain)


def test_no_result_of_the_call_is_none_and_the_newest_one_is_read():
    assert goal_result_of(lines(header(), assistant(propose())), CALL) is None
    assert goal_result_of(lines(header(), said("tool:2:b", text_of("draft-cancel"))), CALL) is None
    assert goal_result_of(lines(header(), said(CALL, text_of("draft-cancel")), said(CALL, text_of("draft-continue"))),
                          CALL) == "continued"


def test_the_fixed_line_is_the_one_after_the_summary_and_nowhere_else():
    created = text_of("draft-confirm")
    assert came(created) == "created" and came(created, error=True) == "created"   # `isError` is never read
    assert came(created.replace("\u2713 Goal created and focused.", "\u2713 Goal created.")) == "unknown"
    assert came("\u2713 Goal created and focused.") == "unknown"       # with no summary before it
    assert came("\u2713 Goal created and focused.\n\n" + text_of("draft-cancel")) == "cancelled"   # the text's start
    assert came(text_of("draft-cancel") + "\n\n\u2713 Goal created and focused.") == "cancelled"   # nor its end
    assert came(text_of("draft-continue").replace("refinement requested", "refinement asked for")) == "unknown"
    cut = created.replace("Automatic continuation: disabled\n", "")   # the summary's own two last lines, together
    assert came(cut) == "unknown"
    assert came("") == "unknown" and came("Budget: none") == "unknown"
    joined = created.replace("Independent auditor: enabled\n\n", "Independent auditor: enabled\n")
    assert joined != created and came(joined) == "unknown"            # no blank line after the summary
    wedged = created.replace("Independent auditor: enabled\n\n", "Independent auditor: enabled\nNote\n")
    assert wedged != created and came(wedged) == "unknown"            # nor another line in its place
    late = text_of("draft-cancel").replace("Draft cancelled;", "Not so: Draft cancelled;")
    assert came(late) == "unknown"                                    # the cancel's words, not at its line's head
    assert came(text_of("draft-cancel").replace("Run /goal or /sisyphus", "Run /g or /s")) == "cancelled"
    assert came(text_of("draft-cancel").replace("Draft cancelled; no goal was created.", "Draft cancelled.")) \
        == "unknown"


def test_a_draft_that_could_imitate_the_line_is_never_read_by_it():
    spoof = ("Budget: none\n\nProposed objective:\nDo it.\n\nAutomatic continuation: enabled\nIndependent auditor: "
             "enabled\n\n\u2713 Goal created and focused.\n\nAutomatic continuation: enabled\nIndependent auditor: "
             "enabled\n\nDraft cancelled; no goal was created. Run /goal or /sisyphus to start a new draft.")
    assert came(spoof) == "created"                                   # which is why such a draft is marked
    assert came(spoof, plain=False) == "unknown"
    assert came(text_of("draft-confirm"), plain=False) == "unknown"


@pytest.mark.parametrize("text, why", [
    ("Goal tweak was not applied: the goal changed during confirmation. Review and propose again.",
     "tweak_not_applied"),
    ("Goal tweak was not applied: anything else that its store says.", "tweak_not_applied"),
    ("The goal changed while drafting; review it and start /goal-tweak again.", "goal_changed"),
    ("Goal draft confirmation failed: boom. The goal was NOT created; drafting remains active. Do not retry the "
     "dialog until the host issue is resolved.", "dialog_failed"),
])
def test_a_result_that_begins_with_a_not_done_line_is_read_by_its_head(text, why):
    assert came(text) == why and came(text, plain=False) == why      # it holds no word of the draft
    assert came("Note: " + text) == "unknown" and came("\n" + text) == "unknown"
    assert came(text_of("draft-cancel") + "\n" + text) == "cancelled"


# The reader: the record, and the screen at the same round.

class GoalPane:
    """A Pi session's pane with pi-goal-x's proposal dialog in it, moved by the keys as the real one was seen to
    move (the fixture's captures), and the session's file, which Enter writes the call's result to as pi-goal-x
    does. Down and Up move the pointer one row and stop at the ends; Enter takes the pointed row; `a` toggles the
    auditor and Escape cancels, which is why neither may ever be sent; a digit does nothing. `calls` are the argv
    of every command, tmux's or ssh's, with what was given on its standard input."""

    def __init__(self, root, *, mode="goal", call_id=CALL, far=False, draft=DRAFT, **drawn):
        self.root, self.mode, self.call_id, self.far, self.drawn = root, mode, call_id, far, drawn
        self.pointer, self.auditor, self.open, self.tmux_mode, self.dead, self.pane = 1, True, True, "0", "0", PANE
        self.calls, self.keys, self.targets = [], [], []
        self.entries = [header(), drafted(mode), user("Draft it."), assistant(propose(call_id, **draft))]
        self.on_key = None  # called with each key before it takes effect; True from it swallows the key
        self.fail = set()  # the steps whose command fails: `look`, `down`, `up`, `enter`, `record`
        self.lines = None  # other lines, shown in place of the dialog's
        self.texts = {1: text_of("tweak-confirm" if mode == "tweak" else "draft-confirm"),
                      2: text_of("draft-continue"), 3: text_of("draft-cancel")}
        self.save()

    def save(self):
        write_file(self.root, SID, entries=self.entries)

    def shown(self):
        if self.lines is not None:
            return self.lines
        if not self.open:
            return goalboxes.composer()
        return screen(dialog("sisyphus" if self.mode == "sisyphus" else "goal", self.pointer, self.auditor,
                             **self.drawn))

    def choose(self, row):
        if row != 2 and not self.texts[row].startswith("Goal tweak was not applied"):
            self.entries.append(drafted(self.mode, cleared="2026-12-04T12:07:59.589Z"))
        self.entries.append(said(self.call_id, self.texts[row]))
        self.save()
        self.open = False

    def press(self, key):
        self.keys.append(key)
        if self.on_key is not None and self.on_key(key):
            return
        if not self.open or self.tmux_mode != "0":
            return
        if key == "Down":
            self.pointer = min(3, self.pointer + 1)
        elif key == "Up":
            self.pointer = max(1, self.pointer - 1)
        elif key == "Enter":
            self.choose(self.pointer)

    def look(self):
        return [f"{self.tmux_mode} {self.dead} {self.pane}", *self.shown()]

    def aimed(self, target, look=False):
        self.targets.append(target)
        assert target == PANE or (look and target == target_of(NAME)), self.targets

    async def local(self, argv, *, timeout, env=None, quiet=False):
        self.calls.append((list(argv), None))
        assert not self.far, "a session of another host is reached by no local command"
        assert argv[:2] == ["tmux", "-u"] and timeout == native.TMUX_TIMEOUT_S and env is None
        if argv[2] == "display-message":
            self.aimed(argv[5], look=True)
            assert argv == look_argv(argv[5])
            return TextResult(1, "", False) if "look" in self.fail else TextResult(0, "\n".join(self.look()) + "\n",
                                                                                 False)
        self.aimed(argv[argv.index("-t") + 1])
        assert argv[2] == "send-keys" and argv == key_argv(PANE, argv[-1])
        assert argv[-1] in ("Down", "Up", "Enter"), argv              # and no other key, ever
        if argv[-1].lower() in self.fail:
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
            assert words[0].split(":")[0] == SID and len(words) == 1
            if "record" in self.fail:
                return RunResult(255, None, 0, "", False)
            raw = [json.dumps(one) for one in self.entries]
            size = sum(len(one) + 1 for one in raw)
            if words[0] == f"{SID}:{size}":                           # the reader's later round names the size it has
                return answered({SID: {"file": ["f.jsonl", ""], "state": "unchanged", "size": size}})
            return answered({SID: {"file": ["f.jsonl", ""], "state": "read", "size": size, "head": [raw[0], ""],
                                   "tail": [*raw[1:], ""]}})
        assert stdin == REMOTE_STEP and words[1] == NAME and argv == remote_step_argv("builder@clio", *words)
        step = words[0]
        assert step in ("look", "down", "up", "enter"), step
        self.aimed(target_of(NAME) if words[2] == "-" else words[2], look=step == "look")
        if step in self.fail:
            return answered({"state": "failed"})
        if step != "look":
            self.press({"enter": "Enter", "down": "Down", "up": "Up"}[step])
        return answered({"state": "sent"} if step == "enter" else {"state": "seen", "screen": [*self.look(), ""]})


def reading_of(tmp_path, *, far=False, session=None, **pane):
    """A context with the real reader over a Pi session's file and scripted pane: `(ctx, pane)`."""
    ctx = make_ctx(tmp_path / "state")
    scripted = GoalPane(tmp_path / "pi", far=far, **pane)
    ctx.catalog = Catalog(session or (CLIO if far else PI))
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
    return ctx, scripted


def read(ctx, far=False):
    """One round of the background reader."""
    run(ctx.pinative.refresh_remotes() if far else ctx.pinative.refresh_local())
    return ctx.pinative.readings().get(SID, (None, None))[0]


def looks(pane):
    return sum(1 for argv, _ in pane.calls if "display-message" in argv or "look" in argv)


def events(caplog, name):
    logged = [json.loads(one.getMessage()) for one in caplog.records if one.name == "agent_inbox"]
    return [one for one in logged if one["event"] == name]


def pending(pane, **screen_says):
    asked = judge(lines(*pane.entries), whole=True).asked
    return Reading("pending", dataclasses.replace(asked, **screen_says))


@pytest.mark.parametrize("far", [False, True])
def test_a_pending_draft_whose_dialog_the_screen_shows_whole_is_the_sessions_question(tmp_path, far):
    ctx, pane = reading_of(tmp_path, far=far)
    assert read(ctx, far) == pending(pane, auditor=True)
    assert looks(pane) == 1 and pane.keys == []                       # one look, and never a key
    pane.auditor = False                                              # toggled at the terminal
    assert read(ctx, far) == pending(pane, auditor=False)             # the screen is looked at again each round
    assert looks(pane) == 2 and pane.keys == []


@pytest.mark.parametrize("mode, kind", [("goal", "goal"), ("tweak", "goal"), ("sisyphus", "sisyphus")])
def test_the_header_must_be_the_one_of_the_records_kind(tmp_path, mode, kind, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path, mode=mode)
    assert read(ctx).asked.mode == mode
    other = "goal" if kind == "sisyphus" else "sisyphus"
    pane.lines = screen(dialog(other, 1, True))
    assert read(ctx) == Reading("unknown", None, "screen-unfit")
    assert [(one["session"], one["cause"]) for one in events(caplog, "pinative.goal_unseen")] == [(SID, "kind")]


def test_a_dialog_with_no_line_of_the_auditor_is_a_question_that_says_nothing_of_it(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.lines = screen(dialog("goal", 2, None))
    assert read(ctx) == pending(pane, auditor=None)


def test_a_pending_call_with_no_dialog_on_the_screen_is_no_question(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)
    pane.open = False                                                 # refused at once, or behind another tool
    assert read(ctx) == NONE and read(ctx) == NONE and pane.keys == []
    assert [(one["session"], one["cause"]) for one in events(caplog, "pinative.goal_unseen")] == [(SID, "no-dialog")]
    assert "Tidy" not in caplog.text and "scratch" not in caplog.text
    pane.open = True
    assert read(ctx) == pending(pane, auditor=True)                   # the reader looks again at its next round


@pytest.mark.parametrize("name", ["draft3-24-p1", "draft3-10-p1", "draft-7-p1", "draft-50x40-p1"])
def test_a_captured_dialog_that_is_not_whole_is_no_question_and_is_logged_once(tmp_path, caplog, name):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)
    pane.lines = CAPTURED["screens"][name]
    for _ in range(3):
        assert read(ctx) == Reading("unknown", None, "screen-unfit")
    assert [(one["session"], one["cause"]) for one in events(caplog, "pinative.goal_unseen")] == [(SID, "hint")]
    assert looks(pane) == 3 and pane.keys == []
    pane.lines = None
    assert read(ctx) == pending(pane, auditor=True)
    pane.lines = CAPTURED["screens"][name]
    read(ctx)
    assert len(events(caplog, "pinative.goal_unseen")) == 2           # and once more when it is so again


@pytest.mark.parametrize("change, cause", [
    (lambda pane: pane.fail.add("look"), "no_terminal"),
    (lambda pane: setattr(pane, "tmux_mode", "1"), "scrolled"),
    (lambda pane: setattr(pane, "dead", "1"), "no_terminal"),
])
def test_a_screen_that_cannot_be_looked_at_proves_nothing(tmp_path, caplog, change, cause):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)
    change(pane)
    assert read(ctx) == Reading("unknown", None, "screen-unread")
    assert [one["cause"] for one in events(caplog, "pinative.goal_unseen")] == [cause]


def test_a_session_with_no_terminal_to_look_at_proves_nothing(tmp_path):
    ctx, pane = reading_of(tmp_path, session=dataclasses.replace(PI, tmux_session=None))
    assert read(ctx) == Reading("unknown", None, "screen-unread") and pane.calls == []
    far, pane = reading_of(tmp_path / "far", far=True)
    asked = judge(lines(*pane.entries), whole=True).asked
    for where in (None, "-oProxyCommand=x"):                          # no destination, and one out of its form
        far.catalog.where = where
        assert read(far, True).state == "unknown" and looks(pane) == 0
        assert run(far.pinative._goal_on_screen(CLIO, asked)) == (Reading("unknown", None, "screen-unread"),
                                                                  "no_terminal")
        assert pane.calls == []


def test_a_look_that_raises_proves_nothing_and_stops_no_round(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, pane = reading_of(tmp_path)

    async def broken(argv, **more):
        raise OSError("no tmux")
    ctx.run_text = broken
    assert read(ctx) == Reading("unknown", None, "screen-unread")
    assert [one["error"] for one in events(caplog, "pinative.look_failed")] == ["oserror"]


def test_the_result_ends_the_question_and_the_screen_is_looked_at_no_more(tmp_path):
    ctx, pane = reading_of(tmp_path)
    assert read(ctx).state == "pending"
    pane.press("Enter")
    assert read(ctx) == NONE and looks(pane) == 1
    assert read(ctx) == NONE and looks(pane) == 1                     # the file as it was: no look for it


def test_an_ask_user_question_is_pending_by_its_record_alone_whatever_its_pane_shows(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.entries = [header(), user(), assistant(ask_user("call_1"))]
    pane.save()
    # One look, for where its box stands (CC-168; `tests.test_ask_editor`): the pane here shows a goal draft's
    # dialog, no box of the question's at all, and the record's call is pending all the same, with no mark
    assert read(ctx).asked.call_id == "call_1" and looks(pane) == 1 and read(ctx).asked.editor is None
    pane.fail = {"look"}
    assert read(ctx).state == "pending"


# Health (C10.1): a dialog that the gateway cannot read is said there, and is not silent.

def unread(ctx):
    return ctx.pinative.unread_sessions(ctx.clock.now())


def test_a_draft_whose_dialog_stays_unreadable_is_one_of_healths_unread_sessions_after_a_minute(tmp_path):
    ctx, pane = reading_of(tmp_path)
    assert read(ctx).state == "pending" and unread(ctx) == []
    pane.lines = CAPTURED["screens"]["draft-50x40-p1"]               # its line of keys cut by a narrow pane
    began = ctx.clock.now()
    assert read(ctx).state == "unknown" and unread(ctx) == []        # not at once
    ctx.clock.t += pinative.DIALOG_UNREAD_AFTER_S - 1
    assert read(ctx).state == "unknown" and unread(ctx) == []
    ctx.clock.t += 1
    assert read(ctx).state == "unknown"
    assert unread(ctx) == [{"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": began}]
    assert pinative.DIALOG_UNREAD_AFTER_S == 60.0
    ctx.clock.t += pinative.UNREAD_AFTER_S + 60                      # and never as a record that cannot be read
    read(ctx)
    assert [one["cause"] for one in unread(ctx)] == ["dialog_unread"] and unread(ctx)[0]["since"] == began
    pane.lines = None                                                # the first look that reads it takes it out
    assert read(ctx).state == "pending" and unread(ctx) == []
    pane.lines = CAPTURED["screens"]["draft3-24-p1"]                 # unreadable again: a new minute
    again = ctx.clock.now()
    assert read(ctx).state == "unknown" and unread(ctx) == []
    ctx.clock.t += 61
    assert unread(ctx) == [{"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": again}]


def test_it_is_out_when_the_call_has_its_result_and_when_the_session_is_listed_no_more(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.lines = CAPTURED["screens"]["draft-7-p1"]
    read(ctx)
    ctx.clock.t += 61
    assert [one["cause"] for one in unread(ctx)] == ["dialog_unread"]
    pane.lines = None
    pane.press("Enter")                                              # answered at the terminal: the call has its result
    assert read(ctx) == NONE and unread(ctx) == []
    ctx, pane = reading_of(tmp_path / "gone")
    pane.lines = CAPTURED["screens"]["draft-7-p1"]
    read(ctx)
    ctx.clock.t += 61
    assert len(unread(ctx)) == 1
    ctx.catalog.listed = {}
    read(ctx)
    assert unread(ctx) == []


@pytest.mark.parametrize("change", [
    lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft3-24-p1"]),   # its rows cut off by a short pane
    lambda pane: setattr(pane, "lines", CAPTURED["screens"]["draft-50x40-p1"]),   # its line of keys cut
    lambda pane: setattr(pane, "lines", [line.replace("\u2191\u2193 navigate", "j/k navigate")
                                         for line in screen(dialog())]),   # other keys
    lambda pane: setattr(pane, "lines", [line.replace("Cancel \u2014", "Abort \u2014")
                                         for line in screen(dialog())]),   # other labels
    lambda pane: setattr(pane, "lines", screen(dialog("sisyphus", 1, True))),   # a header of another kind
    lambda pane: setattr(pane, "lines", screen(dialog()[2:])),       # its keys' line, and its header out of sight
    lambda pane: pane.fail.add("look"),                              # a pane that cannot be looked at
    lambda pane: setattr(pane, "tmux_mode", "1"),                    # scrolled back
    lambda pane: setattr(pane, "dead", "1"),
])
def test_a_look_that_shows_a_dialog_not_whole_and_one_that_cannot_be_had_count_toward_the_minute(tmp_path, change):
    ctx, pane = reading_of(tmp_path)
    change(pane)
    began = ctx.clock.now()
    assert read(ctx).state == "unknown"
    ctx.clock.t += 61
    read(ctx)
    assert unread(ctx) == [{"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": began}]


def test_a_pane_that_shows_no_goal_dialog_at_all_never_counts(tmp_path):
    """The call may wait behind another tool of the same message: the session is then at work, not waiting on
    him (the coordinator's ruling of 2026-12-04)."""
    ctx, pane = reading_of(tmp_path)
    pane.open = False                                                # the pane read, and no dialog in it
    assert read(ctx) == NONE
    for _ in range(4):
        ctx.clock.t += 300
        assert read(ctx) == NONE and unread(ctx) == []
    pane.open = True                                                 # the other tool done: the dialog opens
    assert read(ctx).state == "pending" and unread(ctx) == []


def test_a_look_that_shows_no_dialog_ends_the_minute_that_a_dialog_not_whole_began(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.lines = CAPTURED["screens"]["draft-7-p1"]
    read(ctx)
    ctx.clock.t += 61
    assert [one["cause"] for one in unread(ctx)] == ["dialog_unread"]
    pane.lines, pane.open = None, False                              # the dialog gone from the pane, no result yet
    assert read(ctx) == NONE and unread(ctx) == []
    pane.lines = CAPTURED["screens"]["draft-7-p1"]                   # and one that is not whole again begins anew
    later = ctx.clock.now()
    read(ctx)
    ctx.clock.t += 59
    assert unread(ctx) == []
    ctx.clock.t += 1
    assert unread(ctx) == [{"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": later}]


def test_a_draft_proposed_again_begins_its_own_minute(tmp_path):
    ctx, pane = reading_of(tmp_path)
    pane.lines = CAPTURED["screens"]["draft-50x40-p1"]
    read(ctx)
    ctx.clock.t += 61
    assert len(unread(ctx)) == 1
    pane.entries += [said(CALL, text_of("draft-continue")), user("Again."), assistant(propose("tool:2:b"))]
    pane.save()
    later = ctx.clock.now()
    assert read(ctx).state == "unknown" and unread(ctx) == []        # another call: its dialog was not looked at before
    ctx.clock.t += 61
    assert unread(ctx) == [{"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": later}]


def test_a_session_of_another_host_is_said_with_its_host_and_an_ask_user_question_is_none_of_these(tmp_path):
    ctx, pane = reading_of(tmp_path / "far", far=True)
    pane.lines = CAPTURED["screens"]["draft-50x40-p1"]
    read(ctx, True)
    ctx.clock.t += 61
    assert [(one["host"], one["cause"]) for one in unread(ctx)] == [("clio", "dialog_unread")]
    ctx, pane = reading_of(tmp_path / "ask")
    pane.entries = [header(), user(), assistant(ask_user("call_1"))]
    pane.save()
    pane.open = False
    read(ctx)
    ctx.clock.t += 600
    read(ctx)
    assert unread(ctx) == []


def test_the_longest_unread_is_first_whatever_its_cause(tmp_path):
    ctx, pane = reading_of(tmp_path)
    other = dataclasses.replace(PI, id="2b3c4d5e-1794000700", tmux_session=None)   # a session with no record at all
    ctx.catalog.listed[other.id] = other
    read(ctx)                                                        # the other's run of unread readings begins
    ctx.clock.t += 100
    pane.lines = CAPTURED["screens"]["draft-50x40-p1"]
    read(ctx)
    ctx.clock.t += pinative.UNREAD_AFTER_S
    ctx.pinative._worked[other.id] = None                            # a listing has shown it at work
    read(ctx)
    assert [(one["session_id"], one["cause"]) for one in unread(ctx)] == [
        (other.id, "no_record"), (SID, "dialog_unread")]
