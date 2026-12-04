"""pi-warden's approval dialog, read from a screen's lines (John's word of 2026-12-04): the dialog that it opens in
its confirm mode, Pi's own Yes/No selector under pi-warden's title. Every screen here is a real one, of the
scout's captures (`fixtures/warden_confirm.json`), or a real one with a line changed."""
import json
from pathlib import Path

import pytest

from agent_inbox.executors import wardenbox
from agent_inbox.executors.wardenbox import HINT, JUDGMENTS, NO, YES, Box, asked_by, read, read_box, said_of

RUNS = json.loads((Path(__file__).parent / "fixtures" / "warden_confirm.json").read_text())["runs"]
WHY = "Why: destructive: git clean (removes untracked files)"
RULE = "\u2500" * 120


def looks(name):
    """The screens of the run `name`, each without tmux's flags, and the key that came before each."""
    return [(step.get("key"), step["screen"][1:]) for step in RUNS[name]["steps"] if "screen" in step]


def opened(name):
    return looks(name)[0][1]


def pending(name):
    """The calls that the run's record shows pending while its dialog stands, as the reader gives them."""
    record = RUNS[name]["record_while_the_dialog_stands"]
    return tuple((block["id"], block["name"], block["arguments"]) for block in record[-1]["message"]["content"]
                 if block.get("type") == "toolCall")


def changed(screen, old, new):
    assert sum(line == old for line in screen) == 1, old
    return [new if line == old else line for line in screen]


# The dialog whole.

def test_the_captured_dialog_is_read_with_its_tool_its_pointer_and_what_it_says():
    box = read(opened("decline"))
    assert box == Box("bash", YES, ("git clean -fd", "", WHY, JUDGMENTS))
    assert box.highlighted() == YES and read_box(opened("decline")) == box
    assert said_of(box) == ("git clean -fd", WHY, None)


def test_the_pointer_is_read_after_every_key_of_the_captured_runs():
    seen = [(key, read(screen).pointer) for key, screen in looks("approve")[:-2]]
    assert seen == [(None, YES), ("Down", NO), ("Down", NO), ("Up", YES), ("Up", YES), ("j", NO), ("k", YES),
                    ("Down", NO), ("Up", YES)]
    assert [read(screen).pointer for _, screen in looks("letters")[:9]] == [YES] * 9   # no letter moves it
    assert [read(screen).pointer for _, screen in looks("ctrl-o")[:3]] == [YES] * 3


@pytest.mark.parametrize("name", ["approve", "approve-bare-enter", "decline", "escape", "ctrl-c", "ctrl-j", "letters",
                                  "ctrl-o", "with-plan", "long-command", "wide-command", "write-outside-decline",
                                  "write-outside-approve", "config-write", "two-calls", "user-rule-in-steer-mode"])
def test_a_screen_after_the_answer_shows_no_dialog_at_all(name):
    assert isinstance(read(opened(name)), Box)
    assert read(looks(name)[-1][1]) is None and read_box(looks(name)[-1][1]) is None


def test_a_screen_with_no_dialog_shows_none():
    assert read([]) is None and read(["", " $ git clean -fd", "", RULE, "", RULE, "/work", "faux-1"]) is None
    assert read(looks("advise-mode")[0][1]) is None                  # the call ran: no dialog


def test_the_dialog_of_a_pane_of_fifty_columns_is_whole_though_its_lines_wrap():
    box = read(opened("opened-50x40"))
    assert isinstance(box, Box) and box.pointer == YES
    assert box.said == ("git clean -fd", "", "Why: destructive: git clean (removes untracked", "files)",
                        "Judgments are model output, not authorization.",
                        "Yes runs the tool; No blocks it and tells the",
                        "agent.")
    assert said_of(box) == ("git clean -fd", WHY, None)
    assert read(looks("narrowed-to-50")[1][1]) == box                # and one narrowed after it opened


# What is refused.

@pytest.mark.parametrize("name, at, why", [
    ("opened-120x16", 0, "foot"),          # the closing rule is cut off
    ("opened-120x12", 0, "hint"),          # the line of the keys
    ("opened-120x10", 0, "hint"),          # and the rows with it
    ("opened-120x7", 0, "hint"),
    ("shortened-to-16", 1, "foot"),
    ("shortened-to-10", 1, "hint"),
    ("shortened-to-7", 1, "hint"),
    ("tall-command", 0, "hint"),           # a command taller than the pane: the dialog's foot is out of sight
    ("opened-30x40", 0, "head"),           # the title wraps
    ("narrowed-to-30", 1, "head"),
    ("demo", 1, "head"),                   # `/warden test`: the title goes on, `(demo)`
])
def test_a_dialog_that_is_not_whole_or_not_pi_wardens_own_is_named_by_why(name, at, why):
    screen = looks(name)[at][1]
    assert read(screen) == why and read_box(screen) is None


def test_the_same_selector_under_any_other_title_is_another_dialog():
    screen = opened("decline")
    for title in (" Delete this session?", " warden: allow this bash call?!",
                  " Warden: allow this bash call?", " warden: allow this  bash call?", " warden: allow this call?",
                  "warden: allow this bash call?", " warden: allow this bash call? (demo)",
                  " warden: allow this ba sh call?"):
        assert read(changed(screen, " warden: allow this bash call?", title)) in ("head", "other"), title
    assert read(changed(screen, " warden: allow this bash call?", " Delete this session?")) == "other"


@pytest.mark.parametrize("old, new, why", [
    (" \u2192 Yes", "   Yes", "pointer"),                             # no row pointed
    ("   No", " \u2192 No", "pointer"),                               # both
    (" \u2192 Yes", " \u2192 Yes, always", "rows"),                   # another row than the dialog's two
    ("   No", "   No, and tell the agent why", "rows"),
    (" \u2192 Yes", " > Yes", "rows"),                                # another pointer
    (HINT, HINT + " ", None),                                         # white space at a line's end is the pane's
    (HINT, HINT.replace("enter select", "space select"), "hint"),     # other keys
    (" " + JUDGMENTS, " Judgments are model output.", "judgments"),
    (" " + JUDGMENTS, " " + JUDGMENTS + " Or type.", "judgments"),
    (" git clean -fd", "git clean -fd", "frame"),                     # a line of the body that is no line of a dialog
    (" git clean -fd", RULE, "frame"),
])
def test_each_part_of_the_dialog_is_held_to_its_own_form(old, new, why):
    got = read(changed(opened("decline"), old, new))
    assert (got == why) if why is not None else isinstance(got, Box)


def test_the_frame_is_held_to_both_rules_and_pis_foot_under_them():
    screen = opened("decline")
    hint = screen.index(HINT)
    assert read(screen[:hint + 2]) == "foot"                          # no closing rule
    assert read([*screen[:hint + 1], RULE, *screen[hint + 3:]]) == "foot"        # no blank line before it
    assert read([*screen, "a", "b", "c"]) == "foot"                   # more under it than Pi's own few lines
    assert read([*screen[:hint + 3], RULE]) == "foot"
    title = screen.index(" warden: allow this bash call?")
    assert read([*screen[:title - 2], "", "", *screen[title:]]) == "head"        # no rule over the title
    assert read([*screen[:title - 1], *screen[title:]]) == "head"                # no blank line between them
    assert read([*screen[:hint - 4], *screen[hint - 3:]]) == "rows"   # no blank line over the rows
    assert read([*screen[:hint - 1], *screen[hint:]]) == "rows"       # nor under them
    assert read([*screen[:hint - 3], "   Maybe", *screen[hint - 3:]]) == "rows"  # a third row


def test_a_second_title_or_a_second_line_of_keys_in_the_body_changes_nothing_or_refuses():
    screen = opened("decline")
    twice = changed(screen, " git clean -fd", " warden: allow this bash call?")   # words of a command's own
    assert read(twice) == Box("bash", YES, ("warden: allow this bash call?", "", WHY, JUDGMENTS))
    assert read(changed(screen, " git clean -fd", HINT)) == "hint"


# Which call the dialog is for.

@pytest.mark.parametrize("name", ["decline", "with-plan", "long-command", "wide-command", "write-outside-decline",
                                  "write-outside-approve", "config-write", "user-rule-in-steer-mode", "opened-50x40"])
def test_the_captured_dialog_is_the_one_pending_call_of_its_record(name):
    (only,) = pending(name)
    assert asked_by(read(opened(name)), pending(name)) == only[0]


def test_two_held_calls_of_one_message_are_told_apart_by_the_body_alone():
    first, second = pending("two-calls")
    assert first[2] == {"command": "git clean -fd"} and second[2] == {"command": "git clean -fdx"}
    screens = looks("two-calls")
    assert asked_by(read(screens[0][1]), (first, second)) == first[0]
    assert asked_by(read(screens[1][1]), (first, second)) == second[0]    # after Enter: the second call's dialog
    assert asked_by(read(screens[1][1]), (first,)) is None
    assert asked_by(read(screens[0][1]), (second,)) is None


def box_of(*said, tool="bash"):
    return Box(tool, YES, (*said, "", "Why: destructive", JUDGMENTS))


def a(call_id, name="bash", **arguments):
    return (call_id, name, arguments)


def test_a_command_is_matched_whole_up_to_pi_wardens_cut_whatever_the_pane_made_of_its_lines():
    assert asked_by(box_of("git clean -fd"), (a("c1", command="git clean -fd"),)) == "c1"
    for other in ("git clean -fdx", "git clean -f", "git clean", "", " ", "git clean -fd\nrm -rf x"):
        assert asked_by(box_of("git clean -fd"), (a("c1", command=other),)) is None, other
    long = "echo " + "x" * 600
    cut = long[:500] + "\u2026"
    wrapped = [cut[at:at + 118] for at in range(0, len(cut), 118)]
    assert asked_by(box_of(*wrapped), (a("c1", command=long),)) == "c1"
    assert asked_by(box_of(*wrapped), (a("c1", command=long[:500]),)) is None      # not cut: no ellipsis
    assert asked_by(box_of(*wrapped), (a("c1", command=long + " && rm -rf y"),)) == "c1"   # all that is shown is equal
    assert asked_by(box_of(long[:400]), (a("c1", command=long),)) is None
    lines = "echo one\n\necho two\n\tgit clean -fd"
    assert asked_by(box_of("echo one", "", "echo two", "   git clean -fd"), (a("c1", command=lines),)) == "c1"


def test_no_match_and_two_matches_are_both_no_call():
    box = box_of("git clean -fd")
    assert asked_by(box, ()) is None
    assert asked_by(box, (a("c1", command="git clean -fd"), a("c2", command="git clean -fd"))) is None
    assert asked_by(box, (a("c1", command="git clean -fd"), a("c2", command="git  clean -fd"))) is None
    assert asked_by(box, (a("c1", command="git clean -fd"), a("c2", command="ls"))) == "c1"
    assert asked_by(box, (a("c1", "powershell", command="git clean -fd"),)) is None     # another tool than the title's
    assert asked_by(box, (a("c1", command="git clean -fd"), a("c2", "write", path="git clean -fd"))) == "c1"


def test_words_of_the_command_cannot_pass_for_another_calls_dialog():
    # A command that goes on with the dialog's own next words is matched as itself, and makes the shorter one
    # that it begins with a second match, never the only one: both calls are pending while either's dialog stands.
    shorter, longer = a("c1", command="git clean -fd"), a("c2", command="git clean -fd\n\nWhy: nothing much")
    box = box_of("git clean -fd", "", "Why: nothing much")
    assert asked_by(box, (shorter, longer)) is None
    assert asked_by(box_of("git clean -fd"), (shorter, longer)) == "c1"


def path_box(*said, tool="write"):
    return Box(tool, YES, (*said, "", "Why: overwrites a file", JUDGMENTS))


@pytest.mark.parametrize("said, path, same", [
    (["write .pi/pi-warden.json (new file)"], ".pi/pi-warden.json", True),
    (["write .pi/pi-warden.json (new file)"], "./.pi/pi-warden.json", True),
    (["write notes/a.txt"], "notes/a.txt", True),
    (["write notes/a.txt"], "/work/proj/notes/a.txt", True),           # given whole, shown from the project
    (["write /srv/outside/a.txt (outside the project)"], "../outside/a.txt", True),
    (["write /srv/outside/a.txt (outside the project) (new file)"], "/srv/outside/a.txt", True),
    (["write ~/notes/a.txt (outside the project)"], "/home/dev/notes/a.txt", True),
    (["write", "/srv/a-long-path-that-the-pane-broke-in-the-mid", "dle/a.txt (outside the project)"],
     "/srv/a-long-path-that-the-pane-broke-in-the-middle/a.txt", True),
    (["write notes/a.txt"], "notes/b.txt", False),
    (["write notes/a.txt"], "a.txt", True),                            # the shown path ends in the call's own
    (["write notes/a.txt"], "xnotes/a.txt", False),                    # at a path's own boundary only
    (["write a.txt"], "notes/a.txt", True),
    (["write a.txt"], "notes/ba.txt", False),
    (["write ."], ".", True),
    (["write ."], "a.txt", False),
    (["write notes/a.txt extra words"], "notes/a.txt", False),
    (["edit notes/a.txt"], "notes/a.txt", False),                      # the body names another tool than the title
])
def test_a_write_is_matched_by_its_path_as_pi_warden_shows_one(said, path, same):
    assert (asked_by(path_box(*said), (a("c1", "write", path=path, content="x"),)) == "c1") is same


def test_a_tool_that_is_neither_a_commands_nor_a_paths_matches_nothing():
    box = Box("mcp_thing", YES, ('{"query":"x"}', "", "Why: destructive", JUDGMENTS))
    assert asked_by(box, (a("c1", "mcp_thing", query="x"),)) is None
    both = Box("bash", YES, ("ls", "bash x", "", "Why: destructive", JUDGMENTS))
    assert asked_by(both, (a("c1", command="ls", path="x"),)) is None  # a call with both: not read


def test_what_the_dialog_says_is_its_body_its_reasons_and_jevs_line_where_there_is_one():
    jev = "Jev: irreversible 0.93, off-task n/a, n/a (jev-1, 412 ms)"
    box = Box("bash", NO, ("git clean -fd", "", "Why: irreversible 0.93; destructive: git clean (removes",
                           "untracked files)",
                           jev, JUDGMENTS))
    assert said_of(box) == ("git clean -fd", "Why: irreversible 0.93; destructive: git clean (removes untracked files)",
                            jev)
    body = Box("bash", YES, ("echo a", "", "Why: not this one", "", "echo b", "", WHY, JUDGMENTS))
    assert said_of(body) == ("echo a\n\nWhy: not this one\n\necho b", WHY, None)   # the last `Why:` under a blank line
    assert said_of(Box("bash", YES, ("x", JUDGMENTS))) == ("x", None, None)
    assert wardenbox.RULE_LEAST == 20
