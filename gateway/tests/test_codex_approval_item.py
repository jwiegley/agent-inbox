"""A call that Codex asks an approval for, read by the record and the screen together and shaped as an item (the
contracts' C8.28): a risky poll of two options, Yes and No, with the command as the record holds it; never the
row that gives a standing permission; protected where the command's own words say so; and never Auto-approve's.
The pane is scripted, drawn as the real dialog was captured (`tests.codexboxes`); the record is a real file of the
test's."""
import dataclasses
import logging

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import ownsubmit
from agent_inbox.piasks import is_native
from agent_inbox.readers import codexscreen, pinative
from agent_inbox.readers.codexnative import APPROVAL_CALL, CodexApproval, CodexRecords
from agent_inbox.readers.pinative import NONE, PiNative, unknown
from agent_inbox.shape.codexask import (APPROVAL_RULE, COMMAND_MOST, STOPS, is_approval, is_question,
                                        shape_codex_approval)
from agent_inbox.shape.piask import native_id
from agent_inbox.store import get_item
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, TYPED_ANSWER
from tests.codexboxes import LABEL, LONG, SHORT, ApprovalPane, approval, approval_screen, patch
from tests.codexrecords import APPROVALS, custom
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, make_ctx, run
from tests.test_native_answer import Catalog
from tests.test_piasks import PI, SID, T0, WORK

CODEX = dataclasses.replace(PI, tool="codex", title="codex-work")
TOUCH = {"cmd": "touch made-up-file.txt", "justification": "Make it?"}
ASKED = CodexApproval(APPROVAL_CALL + "call_a", T0 - 30, "command", "touch made-up-file.txt", (), "Make it?", "local")
ID = native_id(SID, APPROVAL_CALL + "call_a")
SECOND = native_id(SID, APPROVAL_CALL + "call_b")


def shaped(session=CODEX, asked=ASKED, **more):
    return shape_codex_approval(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def of(**changed):
    return shaped(asked=dataclasses.replace(ASKED, **changed))


# The item's shape.

def test_an_approval_is_a_risky_question_of_two_options_with_the_records_own_command():
    item = shaped()
    assert item["id"] == ID and (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["ask"] == "Would you like to run the following command?"
    assert item["command"] == {"text": "touch made-up-file.txt", "warning": None, "clipped": False}
    assert item["context"] == "Reason: Make it?\n\nEnvironment: local"
    assert item["options"] == [
        {"key": "1", "label": "Yes, proceed", "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "No, and tell Codex what to do differently", "description": STOPS,
         "recommended": False, "enabled": True, "disabled_reason": None}]
    assert item["risk"] == {"level": "risky", "rule": APPROVAL_RULE, "context_word": None}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None and item["form"] is None
    assert item["native"]["tool_use_id"] == APPROVAL_CALL + "call_a"
    assert is_approval(item) and is_native(item) and not is_question(item)
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}


def test_the_row_that_gives_a_standing_permission_is_no_option_of_the_item():
    labels = [one["label"] for one in shaped()["options"]]
    assert labels == ["Yes, proceed", "No, and tell Codex what to do differently"]
    assert not any("don't ask again" in (one["label"] + (one["description"] or "")) for one in shaped()["options"])


def test_a_command_of_the_vocabulary_is_protected_whatever_its_floor():
    item = of(cmd="git push --force origin main")
    assert item["risk"]["level"] == "protected" and item["risk"]["rule"] == "vocab:git push"
    assert of(cmd="rm -rf made-up-dir")["risk"]["level"] == "protected"
    assert of(reason="Shall I push it?")["risk"] == {"level": "risky", "rule": APPROVAL_RULE, "context_word": "push"}


def test_a_long_command_is_cut_and_says_so_and_no_reason_and_no_environment_leave_no_context():
    long = of(cmd="touch " + "made-up " * 1000)
    assert len(long["command"]["text"]) == COMMAND_MOST and long["command"]["clipped"] is True
    assert of(reason=None, environment=None)["context"] is None
    assert of(reason=None)["context"] == "Environment: local"


def answered_here(item):
    return item["marks"]["needs_pane"] is None and all(one["enabled"] for one in item["options"])


@pytest.mark.parametrize("cmd", [
    "touch made-up-file.txt",
    "for n in 1 2 3; do\n  echo \"made-up line $n\" >> made-up-list.txt\ndone\n\nwc -l made-up-list.txt",
    "  touch made-up-file.txt\n\n",                                  # white space at its ends, and nothing else
    "printf '%s\\n' " + "x" * (COMMAND_MOST - 14),                    # the longest that is served whole
])
def test_a_command_is_answered_from_the_inbox_where_the_item_shows_it_whole_as_the_record_holds_it(cmd):
    item = of(cmd=cmd)
    assert item["command"] == {"text": cmd.strip(), "warning": None, "clipped": False} and answered_here(item)
    assert item["command"]["text"].split("\n") == cmd.strip().split("\n")   # every line of it
    assert len(cmd.strip()) <= COMMAND_MOST


@pytest.mark.parametrize("cmd, shown", [
    ("printf made-up; " + "x" * COMMAND_MOST, None),                 # longer than is served: cut, and marked so
    ("export API_TOKEN=$(printf${IFS}made-up)", "export API_TOKEN=$(pr\u27e8masked 22\u27e9-up)"),   # masked
    ("printf made-up \x1b]0;printf hidden\x07", "printf made-up"),   # a terminal's sequence, taken out
    ("printf a\rprintf b", "printf a\nprintf b"),                     # a carriage return, made a line's end
    ("printf made\x01up", "printf madeup"), ("printf made\u200bup", "printf madeup"),   # a character not served
    ("\x01", None),                                                  # nothing of it is left
])
def test_a_command_that_the_item_cannot_show_whole_is_answered_at_the_terminal(cmd, shown):
    """An approval's Yes runs the call's command, all of it: so the item's two options stand only where the item
    shows that command whole, character for character as the record holds it. A command that is cut, or of which
    the served text changes anything (a masked value can hold shell, and a terminal's sequence can hold a
    command), is an item that says so and is answered at the terminal."""
    item = of(cmd=cmd)
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    assert [(one["key"], one["label"]) for one in item["options"]] == [("1", "Yes, proceed"), (
        "2", "No, and tell Codex what to do differently")]
    if shown is not None:
        assert item["command"]["text"] == shown and item["command"]["clipped"] is False
    elif len(cmd) > COMMAND_MOST:
        assert item["command"]["clipped"] is True and len(item["command"]["text"]) == COMMAND_MOST
    else:
        assert item["command"] is None


def test_a_patch_is_asked_with_its_files_and_its_own_lines_and_no_command():
    asked = dataclasses.replace(ASKED, kind="edits", cmd=patch("made-up-a.txt", "sub/made-up-b.txt"),
                                files=("made-up-a.txt", "sub/made-up-b.txt"), reason=None, environment=None)
    item = shaped(asked=asked)
    assert item["ask"] == "Would you like to make the following edits?" and item["command"] is None
    assert item["context"].startswith("Files:\n\n- made-up-a.txt\n- sub/made-up-b.txt\n\n```text\n*** Begin Patch\n")
    assert item["context"].endswith("*** End Patch\n```") and "apply_patch" not in item["context"]
    assert item["risk"] == {"level": "risky", "rule": APPROVAL_RULE, "context_word": None}
    assert [one["label"] for one in item["options"]] == ["Yes, proceed", "No, and tell Codex what to do differently"]


def test_a_session_with_no_terminal_and_a_positron_session_are_said_so():
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None))["marks"]["needs_pane"] == NO_TERMINAL
    hidden = dataclasses.replace(ASKED, cmd="export API_TOKEN=$(printf${IFS}made-up)")   # and that reason first
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None), asked=hidden)["marks"]["needs_pane"] == \
        NO_TERMINAL
    assert shaped(session=dataclasses.replace(WORK, tool="codex"))["positron"] is True


def test_auto_approve_never_takes_a_codex_approval_whatever_its_labels():
    item = dict(shaped(), state="open")
    assert [one["label"].split(",")[0] for one in item["options"]] == ["Yes", "No"]   # words that the rule knows
    assert item["risk"]["level"] == "risky" and ownsubmit.approve_only(item) is None
    routine = {**item, "risk": {"level": "routine", "rule": None, "context_word": None}}
    assert ownsubmit.approve_only(routine) is None                   # by what it is, not by its level
    plain = {**item, "native": {**item["native"], "tool_use_id": "call_a"}}
    assert ownsubmit.approve_only(plain) == "1"                      # the same words on any other call's item


# The reading: the record and the screen together.

def reader(tmp_path, *calls, **pane):
    ctx = make_ctx(tmp_path / "state")
    scripted = ApprovalPane(tmp_path / "codex", *calls, **pane)
    ctx.catalog = Catalog(CODEX)
    ctx.run_text, ctx.run = scripted.local, scripted.remote
    ctx.pinative = PiNative(ctx, roots=(), claude_roots=(), codex=CodexRecords((tmp_path / "nowhere",)))
    ctx.sources = FakeSources(now=CTX_NOW, sessions={SID: CODEX}, hosts=ctx.catalog.hosts(), stewards={})
    ctx.engine = Engine(ctx, ctx.sources)
    return ctx, scripted


def rounds(ctx, count=1):
    for _ in range(count):
        run(ctx.pinative.refresh_local())
    return ctx.pinative.readings()[SID][0]


def looks(pane):
    return sum(1 for argv, _ in pane.calls if "display-message" in argv)


def test_the_first_reading_of_a_waiting_call_looks_at_no_pane_and_the_second_reads_its_dialog(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))
    first = rounds(ctx)
    assert first.state == "none" and [one[0] for one in first.waiting] == ["call_a"] and looks(pane) == 0
    second = rounds(ctx)
    assert looks(pane) == 1 and pane.keys == []
    assert second.state == "pending" and second.asked == dataclasses.replace(ASKED, asked_at=second.asked.asked_at)
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert is_approval(item) and (item["state"], item["stream"]) == ("open", "blocking")
    assert item["command"]["text"] == "touch made-up-file.txt"


def test_the_timer_reads_the_session_again_soon_and_looks(tmp_path, monkeypatch):
    monkeypatch.setattr(codexscreen, "SOON_S", 0.01)
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))

    async def go():
        await ctx.pinative.refresh_local()
        assert ctx.pinative.readings()[SID][0].state == "none"
        timer = ctx.pinative.codex._soon[SID]
        await timer
        return ctx.pinative.readings()[SID][0]
    assert run(go()).state == "pending" and looks(pane) == 1 and SID not in ctx.pinative.codex._soon


def test_a_command_that_runs_shows_no_dialog_and_reads_none(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))
    pane.lines = list(APPROVALS["screens"]["approval/approved"]["lines"])
    assert rounds(ctx, 3) == NONE and looks(pane) == 2 and ctx.pinative.unread_sessions(CTX_NOW + 600) == []


def test_a_call_of_another_tool_is_never_looked_for(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))
    pane.record[2:] = [custom("call_c", text="run()")]
    pane.save()
    assert rounds(ctx, 3).waiting[0][0] == "call_c" and looks(pane) == 0


@pytest.mark.parametrize("lines, cause", [
    (approval_screen(approval(TOUCH, title="  Would you like to grant these permissions?"), "x"), "other"),
    (list(APPROVALS["screens"]["approval_multi/short_9"]["lines"]), "cut"),
    (approval_screen(approval({"cmd": "touch another-file.txt"}), "x"), "match"),
    (approval_screen(approval(TOUCH, foot="  Press enter to confirm"), "x"), "foot"),
])
def test_a_dialog_that_is_not_whole_or_not_this_calls_makes_no_item_and_health_says_so(tmp_path, caplog, lines,
                                                                                      cause):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))
    pane.lines = lines
    with caplog.at_level(logging.INFO, logger="agent_inbox"):
        assert rounds(ctx, 3) == unknown("screen-unfit")
    said = [record.getMessage() for record in caplog.records if "codexnative.dialog_unseen" in record.getMessage()]
    assert len(said) == 1 and cause in said[0] and "touch" not in said[0]   # once, and no word of the call
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and pane.keys == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.DIALOG_UNREAD_AFTER_S - 1) == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.DIALOG_UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": CTX_NOW}]
    pane.lines = None                                                # the dialog whole again: read, and out of Health
    assert rounds(ctx).state == "pending" and ctx.pinative.unread_sessions(CTX_NOW + 600) == []


def test_a_look_that_cannot_be_had_closes_nothing_and_is_no_word_for_health(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH))
    pane.fail.add("look")
    assert rounds(ctx, 2) == NONE                                    # the record's own reading, as before any look
    pane.fail.clear()
    assert rounds(ctx).state == "pending"
    pane.tmux_mode = "1"                                             # the pane scrolled by a hand: the item stands
    assert rounds(ctx) == unknown("screen-unread") and ctx.pinative.unread_sessions(CTX_NOW + 600) == []


@pytest.mark.parametrize("calls", [
    (("call_a", TOUCH), ("call_b", {"cmd": "touch made-up-two.txt"})),
    (("call_a", {"cmd": patch("made-up-a.txt")}), ("call_b", {"cmd": "ls"})),   # beside a call that asks nothing
])
def test_calls_that_wait_together_make_no_item_and_health_says_so(tmp_path, caplog, calls):
    """No dialog is tied to a call while another call waits (`codexbox.asked_by`; the review of CC-172): Codex
    writes no output of any call of a message while a dialog of one of them stands, and the body alone does
    not say safely whose a dialog is."""
    ctx, pane = reader(tmp_path, *calls)
    with caplog.at_level(logging.INFO, logger="agent_inbox"):
        assert rounds(ctx, 3) == unknown("screen-unfit")
    said = [record.getMessage() for record in caplog.records if "codexnative.dialog_unseen" in record.getMessage()]
    assert len(said) == 1 and "several" in said[0] and "touch" not in said[0] and "made-up" not in said[0]
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and get_item(ctx.db, SECOND) is None and pane.keys == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.DIALOG_UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": CTX_NOW}]
    pane.press("Enter")                                              # the first is approved at the terminal
    assert rounds(ctx) == unknown("screen-unfit")                    # the second's dialog: both wait still
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and get_item(ctx.db, SECOND) is None
    pane.press("Enter")
    assert rounds(ctx) == NONE and ctx.pinative.unread_sessions(CTX_NOW + 600) == []


def test_a_patchs_dialog_is_read_as_its_calls_own(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", {"cmd": patch("made-up-a.txt", "sub/made-up-b.txt")}))
    asked = rounds(ctx, 2).asked
    assert (asked.kind, asked.files, asked.reason, asked.environment) == (
        "edits", ("made-up-a.txt", "sub/made-up-b.txt"), None, None)
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["ask"] == "Would you like to make the following edits?"


@pytest.mark.parametrize("files, work, one_line", [
    (("made-up-note.txt",), SHORT, 1),                               # the usual: a path that fits after its label
    (("made-up-c.txt", "made-up-a.txt", "sub/made-up-b.txt"), SHORT, 3),
    (("made-up-a.txt", LONG, "made-up dir/made-up b.txt"), SHORT, 2),   # both forms in one dialog
    (("made-up dir/" + "made-up word " * 7 + "note.txt",), SHORT, 1),   # the label's line holds its first words
    (("made-up-note.txt",), "/home/dev/" + "w" * 66, 1),             # the line ends at the dialog's margin
    (("made-up-note.txt",), "/home/dev/" + "w" * 67, 0),             # one column more: under its label
])
def test_a_patchs_dialog_is_read_whichever_way_the_pane_draws_its_destinations(tmp_path, files, work, one_line):
    ctx, pane = reader(tmp_path, ("call_a", {"cmd": patch(*files)}), work=work)
    drawn = pane.shown()
    assert sum(line.startswith("  Destination: /") for line in drawn) == one_line
    assert drawn.count("  Destination:") == len(files) - one_line and max(map(len, drawn)) <= 110 - 2
    if len(work) == 76:                                              # the line that ends at the dialog's margin
        assert max(map(len, drawn)) == 110 - 2 == len(f"  Destination: {work}/{files[0]}")
    asked = rounds(ctx, 2).asked
    assert (asked.call_id, asked.kind, asked.files) == (APPROVAL_CALL + "call_a", "edits", files)
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert item["state"] == "open" and item["marks"]["needs_pane"] is None
    assert ctx.pinative.unread_sessions(CTX_NOW + 600) == []


def test_a_patch_after_cd_is_read_as_nothing_no_item_and_health_says_so(tmp_path, caplog):
    """Codex draws the edits dialog for `cd sub && apply_patch ...` (captured, `tie_cd`). It is no patch that the
    reader reads, since its item would show the patch and not the `cd`; and its dialog is no command's. So it is
    no question at all: no item, and the session in Health."""
    ctx, pane = reader(tmp_path, ("call_a", {"cmd": "cd sub && " + patch("made-up-z.txt")}))
    pane.lines = list(APPROVALS["screens"]["tie_cd/open"]["lines"])
    with caplog.at_level(logging.INFO, logger="agent_inbox"):
        assert rounds(ctx, 3) == unknown("screen-unfit")
    said = [record.getMessage() for record in caplog.records if "codexnative.dialog_unseen" in record.getMessage()]
    assert len(said) == 1 and "match" in said[0]
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and pane.keys == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.DIALOG_UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": CTX_NOW}]


def test_a_patch_of_a_file_whose_name_holds_the_dialogs_label_is_its_own_or_no_item_at_all(tmp_path, caplog):
    """Such a file's line is drawn as two files' where the pane breaks it before the label: then the dialog is
    not its call's, and with no other call waiting it is no call's. Drawn whole it is its own."""
    ctx, pane = reader(tmp_path, ("call_a", {"cmd": patch(LABEL)}), work=SHORT)
    assert f"  Destination: {SHORT}/{LABEL}" in pane.shown()
    assert rounds(ctx, 2).asked.files == (LABEL,)
    broken = "/home/dev/" + "w" * 66
    ctx, pane = reader(tmp_path / "broken", ("call_a", {"cmd": patch(LABEL)}), work=broken)
    assert [line for line in pane.shown() if "Destination:" in line] == [
        f"  Destination: {broken}/made-up-x", "  Destination: /made-up-y/made-up-z.txt"]
    with caplog.at_level(logging.INFO, logger="agent_inbox"):
        assert rounds(ctx, 3) == unknown("screen-unfit")
    said = [record.getMessage() for record in caplog.records if "codexnative.dialog_unseen" in record.getMessage()]
    assert len(said) == 1 and "match" in said[0] and "made-up" not in said[0]
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID) is None and pane.keys == []
    assert ctx.pinative.unread_sessions(CTX_NOW + pinative.DIALOG_UNREAD_AFTER_S) == [
        {"session_id": SID, "host": "hera", "cause": "dialog_unread", "since": CTX_NOW}]
