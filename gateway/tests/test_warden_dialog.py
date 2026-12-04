"""pi-warden's approval dialog as a question (John's word of 2026-12-04): a held call that the session's record
shows with no result AND whose dialog its screen shows whole, with a body that is that call's and no other's. The
records and the screens are the scout's real captures (`fixtures/warden_confirm.json`); the pane that is looked at
is scripted, drawn as the captures have it (`tests.wardenboxes`)."""
import dataclasses
import json
import logging
from pathlib import Path

import pytest

from agent_inbox import settings
from agent_inbox.clock import zoned_seconds
from agent_inbox.engine import Engine
from agent_inbox.executors import ownsubmit, wardenbox
from agent_inbox.executors.native import look_argv, target_of
from agent_inbox.executors.wardenbox import JUDGMENTS, NO, YES, Box
from agent_inbox.model import snapshot
from agent_inbox.piasks import is_native
from agent_inbox.readers import pinative
from agent_inbox.readers.pinative import NONE, PiNative, judge
from agent_inbox.readers.wardenheld import CONFIRM_CALL, WardenAsked
from agent_inbox.shape.piask import native_id
from agent_inbox.shape.wardendialog import WARDEN_DIALOG_RULE, is_dialog, shape_warden_dialog
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NO_TERMINAL, TYPED_ANSWER
from tests import wardenboxes
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID, T0, WORK
from tests.test_pinative import assistant, entry, header, lines, user
from tests.test_pinative import ask as ask_user
from tests.wardenboxes import WHY, WardenPane, call, calling, composer, declined, dialog, ran, screen

RUNS = json.loads((Path(__file__).parent / "fixtures" / "warden_confirm.json").read_text())["runs"]
NAME = PI.tmux_session
CLIO = dataclasses.replace(PI, host="clio", remote="clio")
ID = native_id(SID, CONFIRM_CALL + "c1")
SAID = ("git clean -fd", "", "Why: " + WHY, JUDGMENTS)
ASKED = WardenAsked(CONFIRM_CALL + "c1", T0 - 30, "bash", "git clean -fd", None, SAID)


def record(name, part="record_while_the_dialog_stands"):
    return [json.dumps(one) for one in RUNS[name][part]]


def judged(*entries, whole=True):
    return judge(lines(*entries), whole=whole)


# The drawing that the tests move is the captured dialog.

def test_the_drawing_is_the_captured_dialog_line_for_line():
    captured = RUNS["decline"]["steps"]
    for step, pointer in ((captured[0], 1), (captured[1], 2)):
        at = step["screen"].index(" warden: allow this bash call?") - 2
        assert step["screen"][at:-2] == dialog(pointer=pointer)
        assert wardenbox.read(screen(dialog(pointer=pointer))) == Box("bash", pointer, SAID)
    assert wardenbox.read(composer()) is None
    assert RUNS["decline"]["steps"][-1]["screen"][-4:-2] == composer()[-4:-2]   # the editor between its two rules
    long = RUNS["long-command"]
    block = long["record_while_the_dialog_stands"][-1]["message"]["content"][0]
    at = long["steps"][0]["screen"].index(" warden: allow this bash call?") - 2
    assert long["steps"][0]["screen"][at:-2] == dialog(body=wardenboxes.body_of(block))
    said = RUNS["decline"]["record_after"][-2]["message"]
    assert said == {**declined(said["toolCallId"])["message"], "timestamp": said["timestamp"]}
    done = RUNS["approve-bare-enter"]["record_after"][-2]["message"]
    assert done == {**ran(done["toolCallId"])["message"], "timestamp": done["timestamp"],
                    "durationMs": done["durationMs"]}


# The record: the calls that have no result yet.

def test_the_captured_record_reads_as_a_call_at_work_and_carries_the_call_that_waits():
    reading = judge(record("decline"), whole=True)
    assert reading == NONE and reading.state == "none"               # as it always read: a call at work
    (waiting,) = reading.waiting
    assert waiting[1:] == ("bash", {"command": "git clean -fd"})
    assert reading.waiting_at == zoned_seconds(RUNS["decline"]["record_while_the_dialog_stands"][-1]["timestamp"])
    assert judge(record("decline", "record_after"), whole=True).waiting == ()
    both = judge(record("two-calls"), whole=True).waiting
    assert [one[2]["command"] for one in both] == ["git clean -fd", "git clean -fdx"]
    middle = [json.dumps(one) for one in RUNS["two-calls"]["steps"][3]["record"]]
    assert judge(middle, whole=True).waiting == both                 # after the first dialog: still both


def test_only_the_newest_messages_calls_that_have_no_result_wait():
    two = calling(call("c1"), call("c2", command="ls"))
    assert [one[0] for one in judged(header(), user(), two).waiting] == ["c1", "c2"]
    assert [one[0] for one in judged(header(), user(), two, ran("c2")).waiting] == ["c1"]
    assert judged(header(), user(), two, ran("c1"), ran("c2")).waiting == ()
    assert judged(header(), user(), two, user("stop")).waiting == ()
    ended = entry({"role": "assistant", "content": [{"type": "text", "text": "Done."}], "stopReason": "stop"})
    assert judged(header(), user(), two, ended).waiting == ()        # the turn ended: nothing of it waits
    assert judged(header(), user(), two, ran("c1"), ran("c2"), calling(call("c3"))).waiting[0][0] == "c3"
    for stop in ("stop", "aborted", "error"):                        # a turn that did not end to use its tools
        cut = entry({"role": "assistant", "content": [call()], "stopReason": stop})
        assert judged(header(), user(), cut).waiting == (), stop
    assert judged(header(), user(), calling({**call(), "name": 7})).waiting == ()
    pending = judged(header(), user(), assistant(ask_user()))
    assert pending.state == "pending" and pending.waiting == ()      # a question of the session's own is its own


# The reader: the record and the screen together.

class Reader:
    """The real reader over one scripted pane and its file, with what it is told of time."""

    def __init__(self, tmp_path, *blocks, far=False, session=None, **pane):
        self.ctx = ctx = make_ctx(tmp_path / "state")
        self.pane = WardenPane(tmp_path / "pi", *blocks, far=far, **pane)
        self.far, self.session = far, session or (CLIO if far else PI)
        ctx.catalog = Catalog(self.session)
        ctx.run_text, ctx.run = self.pane.local, self.pane.remote
        ctx.pinative = PiNative(ctx, roots=(tmp_path / "pi",), claude_roots=())
        ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: self.session}, hosts=ctx.catalog.hosts(), stewards={})
        ctx.engine = Engine(ctx, ctx.sources)
        ctx.holds.attach(ctx.engine)

    def round(self, later=10.0):
        """One round of the reader, `later` seconds on, and a tick: the reading that it then keeps."""
        self.ctx.clock.t += later
        self.ctx.sources.now = self.ctx.clock.t
        run(self.ctx.pinative.refresh_remotes() if self.far else self.ctx.pinative.refresh_local())
        run(self.ctx.engine.tick())
        return self.ctx.pinative.readings()[SID][0]

    def looks(self):
        return [argv for argv, stdin in self.pane.calls
                if "display-message" in argv or (stdin is not None and "look" in argv)]

    def unread(self, later=0.0):
        return self.ctx.pinative.unread_sessions(self.ctx.clock.t + later)


def state_of(ctx, item_id=ID):
    item = get_item(ctx.db, item_id)
    return None if item is None else (item["state"], item["stream"], (item["reason"] or {}).get("code"))


@pytest.mark.parametrize("far", [False, True])
def test_the_pane_is_looked_at_once_a_call_has_waited_at_two_readings_and_its_dialog_is_a_question(tmp_path, far):
    reader = Reader(tmp_path, far=far)
    first = reader.round()
    assert first == NONE and first.waiting and reader.looks() == []  # most such calls are commands that run
    assert open_items(reader.ctx.db) == []
    second = reader.round()
    assert second.state == "pending" and second.asked == WardenAsked(
        CONFIRM_CALL + "c1", zoned_seconds("2026-11-30T02:10:00.000Z"), "bash", "git clean -fd", None, SAID)
    assert len(reader.looks()) == 1 and reader.pane.keys == []       # one look, and no key
    if not far:
        assert reader.looks() == [look_argv(target_of(NAME))]
    assert state_of(reader.ctx) == ("open", "blocking", None) and is_dialog(get_item(reader.ctx.db, ID))
    reader.round()
    assert len(reader.looks()) == 2 and state_of(reader.ctx) == ("open", "blocking", None)   # and at each round after
    assert reader.unread(later=3600) == []


def test_a_command_that_runs_is_no_question_however_long_it_runs(tmp_path):
    reader = Reader(tmp_path, held=[])                               # the call was not held: no dialog
    for _ in range(4):
        assert reader.round() == NONE
    assert len(reader.looks()) == 3 and open_items(reader.ctx.db) == [] and reader.unread(later=3600) == []
    reader.pane.entries.append(ran("c1"))
    reader.pane.save()
    assert reader.round().waiting == ()
    before = len(reader.looks())
    reader.round()
    assert len(reader.looks()) == before                             # nothing waits: nothing is looked at


def test_the_dialog_answered_at_the_terminal_takes_its_item_out(tmp_path):
    reader = Reader(tmp_path)
    reader.round(), reader.round()
    assert state_of(reader.ctx) == ("open", "blocking", None)
    reader.pane.press("Down"), reader.pane.press("Enter")            # his own hand, at the terminal
    reader.round()
    assert state_of(reader.ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert get_item(reader.ctx.db, ID)["reason"]["text"] == "Answered at the terminal"


def test_a_yes_at_the_terminal_whose_command_still_runs_takes_the_item_out_too(tmp_path):
    reader = Reader(tmp_path, runs=True)
    reader.round(), reader.round()
    reader.pane.press("Enter")
    assert reader.round() == NONE                                    # the same call waits, and no dialog stands
    assert state_of(reader.ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_two_held_calls_of_one_message_are_two_questions_one_after_the_other(tmp_path):
    reader = Reader(tmp_path, call("c1"), call("c2", command="git clean -fdx"))
    reader.round()
    assert reader.round().asked.call_id == CONFIRM_CALL + "c1"
    reader.pane.press("Enter")                                       # Yes to the first, at the terminal
    second = reader.round()                                          # the record is as it was: both wait
    assert second.asked.call_id == CONFIRM_CALL + "c2" and second.asked.command == "git clean -fdx"
    other = native_id(SID, CONFIRM_CALL + "c2")
    assert state_of(reader.ctx) == ("resolved_elsewhere", None, "answered_in_pane")
    assert state_of(reader.ctx, other) == ("open", "blocking", None)
    assert [item["id"] for item in open_items(reader.ctx.db)] == [other]


@pytest.mark.parametrize("shown, cause", [
    (screen(dialog()[:-2]), "foot"),                                 # the closing rule cut off by a short pane
    (screen(dialog()[:-6]), "hint"),                                 # the rows and the keys' line with it
    (screen(dialog(title=" warden: allow this bash call? (demo)")), "head"),
    (screen(dialog(title=" warden: allow this bash")), "head"),      # a title that a narrow pane wrapped
    (screen(dialog(title=" Delete this session?")), "other"),        # the same selector, another question
    (screen(dialog(pointer=None)), "pointer"),
    (screen(dialog(body=("git clean -fdx",))), "match"),             # a dialog whose body is no waiting call's
    (screen(dialog(tool="write", body=("write a.txt",))), "match"),
])
def test_a_dialog_that_cannot_be_answered_is_no_question_and_is_said_by_health(tmp_path, caplog, shown, cause):
    reader = Reader(tmp_path)
    reader.pane.lines = shown
    reader.round()
    with caplog.at_level(logging.INFO, logger="agent_inbox"):
        reading = reader.round()
        reader.round()
    assert (reading.state, reading.cause) == ("unknown", "screen-unfit") and open_items(reader.ctx.db) == []
    logged = [json.loads(one.getMessage()) for one in caplog.records if "warden_unseen" in one.getMessage()]
    assert [(one["event"], one["session"], one["cause"]) for one in logged] == [("pinative.warden_unseen", SID, cause)]
    assert "git clean" not in caplog.text
    assert reader.unread(later=pinative.DIALOG_UNREAD_AFTER_S - 11) == []
    (said,) = reader.unread(later=pinative.DIALOG_UNREAD_AFTER_S)
    assert (said["session_id"], said["host"], said["cause"]) == (SID, "hera", "dialog_unread")
    reader.pane.lines = None                                         # the pane is made taller: the dialog is whole
    assert reader.round().state == "pending" and reader.unread(later=3600) == []
    assert state_of(reader.ctx) == ("open", "blocking", None)


def test_two_calls_that_the_body_cannot_tell_apart_are_no_question(tmp_path):
    reader = Reader(tmp_path, call("c1"), call("c2"))                # the same command twice in one message
    reader.round()
    reading = reader.round()
    assert (reading.state, reading.cause) == ("unknown", "screen-unfit") and open_items(reader.ctx.db) == []
    assert reader.unread(later=pinative.DIALOG_UNREAD_AFTER_S)[0]["cause"] == "dialog_unread"


@pytest.mark.parametrize("how", ["look", "scrolled", "dead", "no-name"])
def test_a_pane_that_cannot_be_looked_at_opens_nothing_closes_nothing_and_is_no_health_matter(tmp_path, how):
    reader = Reader(tmp_path)
    reader.round(), reader.round()
    assert state_of(reader.ctx) == ("open", "blocking", None)
    if how == "look":
        reader.pane.fail.add("look")
    elif how == "scrolled":
        reader.pane.tmux_mode = "1"
    elif how == "dead":
        reader.pane.dead = "1"
    else:
        reader.ctx.catalog.listed[SID] = dataclasses.replace(PI, tmux_session="bad name")
    reading = reader.round()
    assert (reading.state, reading.cause) == ("unknown", "screen-unread")
    assert state_of(reader.ctx) == ("open", "blocking", None)        # the item stands: nothing was proved
    assert reader.unread(later=3600) == []                           # and the record says nothing of a dialog


@pytest.mark.parametrize("how", ["look", "scrolled", "no-name"])
def test_a_command_that_runs_in_a_pane_that_cannot_be_looked_at_reads_as_it_always_did(tmp_path, how):
    reader = Reader(tmp_path, held=[])                               # no dialog, and no item of one
    if how == "look":
        reader.pane.fail.add("look")
    elif how == "scrolled":
        reader.pane.tmux_mode = "1"
    else:
        reader.ctx.catalog.listed[SID] = dataclasses.replace(PI, tmux_session=None)
    for _ in range(3):
        reading = reader.round()
        assert reading == NONE and reading.state == "none"           # the record's own word: nothing proves otherwise
    assert open_items(reader.ctx.db) == [] and reader.unread(later=3600) == []


def test_a_chat_message_is_not_typed_into_a_session_whose_dialog_stands(tmp_path):
    from agent_inbox.executors import conductor
    reader = Reader(tmp_path)
    reader.round(), reader.round()
    reader.ctx.switches.pause_path("conductor", "router_drift", CTX_NOW)   # as with no approved copy: the own way
    reader.pane.calls.clear()
    got = run(conductor.send(reader.ctx, PI, "Go on.", chat_id=f"chat:{SID}", op="message"))
    assert (got["state"], got["code"]) == ("refused", "menu") and reader.pane.calls == []
    assert reader.pane.keys == []                                    # its Enter would have taken the pointed row: Yes


def test_a_call_that_ends_while_its_dialog_was_unread_ends_healths_word_of_it(tmp_path):
    reader = Reader(tmp_path)
    reader.pane.lines = screen(dialog()[:-6])
    reader.round(), reader.round()
    assert reader.unread(later=pinative.DIALOG_UNREAD_AFTER_S) != []
    reader.pane.entries.append(declined("c1"))
    reader.pane.save()
    assert reader.round() == NONE and reader.unread(later=3600) == []


def test_a_claude_session_and_a_session_with_a_question_of_its_own_are_never_looked_at_for_it(tmp_path):
    reader = Reader(tmp_path)
    reader.pane.entries = [header(), user(), assistant(ask_user())]
    reader.pane.save()
    reader.pane.lines = composer()
    reader.round(), reader.round()
    assert reader.ctx.pinative._warden_waiting == {}


# The item.

def shaped(session=PI, asked=ASKED, **more):
    return shape_warden_dialog(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def of(**changed):
    return shaped(asked=dataclasses.replace(ASKED, **changed))


def test_the_dialog_is_a_protected_question_of_its_own_two_rows():
    item = shaped()
    assert item["id"] == ID and (item["kind"], item["source"]) == ("poll", "menu")
    assert item["ask"] == "warden: allow this bash call?"            # the dialog's own title
    assert item["options"] == [
        {"key": str(number), "label": label, "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None} for number, label in enumerate(("Yes", "No"), 1)]
    assert item["command"] == {"text": "git clean -fd", "warning": None, "clipped": False}
    assert item["context"] == "Why: " + WHY and item["context_format"] == "markdown"
    assert item["risk"] == {"level": "protected", "rule": WARDEN_DIALOG_RULE, "context_word": None}
    assert item["marks"]["needs_pane"] is None and item["form"] is None
    assert item["native"]["tool_use_id"] == CONFIRM_CALL + "c1"
    assert is_native(item) and is_dialog(item) and not is_hold(item)
    words = {"enabled": False, "via": None, "reason": TYPED_ANSWER}  # the dialog has no row for a typed answer
    assert item["escapes"]["reply"] == words and item["escapes"]["chat"] == words


def test_the_command_is_the_records_cut_as_the_dialog_cuts_it_and_a_judges_line_is_context():
    long = "echo " + "x" * 600
    jev = "Jev: irreversible 0.93, off-task n/a, n/a (jev-1, 412 ms)"
    item = of(command=long, said=(long[:118], long[118:236], "", "Why: irreversible 0.93; destructive: git clean",
                                  "(removes untracked files)", jev, JUDGMENTS))
    assert item["command"] == {"text": long[:500] + "\u2026", "warning": None, "clipped": True}
    assert item["context"] == ("Why: irreversible 0.93; destructive: git clean (removes untracked files)\n\n" + jev)


def test_a_write_is_said_by_its_tool_its_path_and_what_the_dialog_adds():
    said = ("write", "/srv/a-long-path-that-the-pane-broke-in-the-mid", "dle/a.txt (outside the project) (new file)",
            "", "Why: writes outside the project", JUDGMENTS)
    item = of(tool="write", command=None, path="../middle/a.txt", said=said)
    assert item["ask"] == "warden: allow this write call?"
    assert item["command"]["text"] == "write ../middle/a.txt (outside the project) (new file)"
    inside = of(tool="edit", command=None, path="a.py", said=("edit a.py", "", "Why: x", JUDGMENTS))
    assert inside["command"]["text"] == "edit a.py"
    new = of(tool="write", command=None, path=".pi/pi-warden.json",
             said=("write .pi/pi-warden.json (new file)", "", "Why: x", JUDGMENTS))
    assert new["command"]["text"] == "write .pi/pi-warden.json (new file)"
    assert of(command=None, path=None)["command"] is None


def test_it_is_protected_whatever_its_words_and_auto_approve_never_takes_it(tmp_path):
    ctx = make_ctx(tmp_path)
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    for item in (shaped(), of(command="ls"), shaped(session=WORK)):
        assert (item["risk"]["level"], item["risk"]["rule"]) == ("protected", WARDEN_DIALOG_RULE)
        stored = {**item, "state": "open", "stream": "blocking"}
        assert ownsubmit.approve_only(stored) is None and ownsubmit.take(ctx, stored, T0) is None


def test_a_session_with_no_terminal_says_so_and_a_positron_sessions_item_is_withheld():
    bare = shaped(session=dataclasses.replace(PI, tmux_session=None))
    assert bare["marks"]["needs_pane"] == NO_TERMINAL and not any(one["enabled"] for one in bare["options"])
    pushed = snapshot({**shaped(session=WORK), "display_digest": "0" * 64, "tag": "t"})
    assert pushed["withheld"] and pushed["ask"] is None and pushed["command"] is None and pushed["options"] is None


def test_every_word_is_cleaned_and_the_item_is_known_by_its_calls_id_and_its_rule():
    item = of(command="echo \x1b[31mred\x1b[0m", said=("echo red", "", "Why: it \x1b[1mdeletes\x1b[0m", JUDGMENTS))
    assert item["command"]["text"] == "echo red" and item["context"] == "Why: it deletes"
    assert not is_dialog({**item, "risk": {**item["risk"], "rule": "warden-hold"}})
    assert not is_dialog({**item, "native": {**item["native"], "tool_use_id": "pi-warden-hold:c1"}})
    assert (YES, NO) == (1, 2)
