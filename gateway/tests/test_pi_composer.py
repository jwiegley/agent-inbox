"""Pi's own editor, read of a look and pasted into (CC-235): what a real Pi 1.10.0 and 1.11.0 drew
(`fixtures/pi_editor.json`), the one command that pastes and the one that enters, here and on another host. The
terminals are scripted; the scripts of another host are run by each shell with a tmux that only notes what it is
given."""
import dataclasses
import json
import re
from pathlib import Path

import pytest

from agent_inbox.executors import native, questionlock
from agent_inbox.executors.native import (FLAGS, REMOTE_STEP, REMOTE_TYPE, REMOTE_TYPE_END, REMOTE_TYPE_MARK, Terminal,
                                          cursor_of, enter_argv, look_argv, paste_argv, pi_composer, remote_step_argv,
                                          remote_type_stdin)
from agent_inbox.executors.pibox import Composer, holds, pasted
from agent_inbox.readers.run import RunResult, TextResult, run_json
from tests.helpers import make_ctx, run
from tests.test_piasks import PI

FIXTURE = json.loads((Path(__file__).parent / "fixtures" / "pi_editor.json").read_text())
REAL, PASTED = FIXTURE["runs"], FIXTURE["pasted"]
EVERY = pytest.mark.parametrize("version", sorted(REAL))
SHELLS = pytest.mark.parametrize("shell", ["/bin/sh", "/bin/dash", "/bin/bash"])
NAME, PANE = "agentdeck_x_1", "%12"
EMPTY = Composer("", False)
HOSTILE = "it's `id` $(touch pwned) $HOME #{pane_id} \"q\" \\ ; | & > pwned *\n\n  -- second; \t'\nlast;"


@pytest.fixture(autouse=True)
def no_waits(monkeypatch):
    monkeypatch.setattr(native, "SETTLE_S", 0)


def look(version, name):
    return REAL[version][name]["look"]


def test_the_captures_are_of_the_two_versions_that_the_reader_was_written_for():
    assert sorted(REAL) == ["1.10.0", "1.11.0"] and set(REAL["1.10.0"]) == set(REAL["1.11.0"])


# The reader.

@EVERY
@pytest.mark.parametrize("name", ["rest", "work", "queued", "menu", "widgets", "goal", "work-regular"])
def test_an_empty_editor_is_read_as_one_at_rest_and_at_work_whatever_stands_about_it(version, name):
    """Under the lines of two extensions, over a menu, under a goal's dashboard in a frame: none is a dialog. And by
    its upper edge Pi is at work, or is not."""
    assert pi_composer(look(version, name)) == EMPTY
    assert pi_composer(look(version, name)).working is (name != "rest")


@EVERY
@pytest.mark.parametrize("name", ["warden", "ask", "ask-overlay", "form", "tasks", "idle"])
def test_no_editor_is_read_while_a_dialog_takes_the_keys_though_an_empty_one_may_be_drawn_under_it(version, name):
    """Pi's own input form has a cursor of its own between its two rules, and its keys stand under that line."""
    shown = look(version, name)
    assert pi_composer(shown) is None
    if name in ("ask-overlay", "tasks"):  # over the transcript: the editor is there, and the cursor alone tells
        bottom = max(at for at, line in enumerate(shown) if line == "\u2500" * 100)
        placed = lambda column: pi_composer([f"0 0 %0 {column}.{bottom - 2}", *shown[1:]])
        assert shown[bottom - 1] == "" and placed(1) == EMPTY
        assert placed(99) is None and placed(100) is None            # where the drawing of the editor's line leaves it


@EVERY
def test_a_draft_is_no_empty_editor_and_neither_are_empty_lines_alone(version):
    assert pi_composer(look(version, "draft")) == Composer(" a draft of his", False)
    lines = pi_composer(look(version, "blank-lines"))
    assert lines == Composer("\n\n", False) and lines != EMPTY and not holds(lines, "x")
    assert not holds(Composer(lines.text, True), "x")                # nor the end of any text, with more above them


@EVERY
@pytest.mark.parametrize("name", ["line", "odd", "lines", "scrolled", "marked-lines", "marked-characters",
                                  "line-regular"])
def test_a_pasted_text_is_seen_whole_by_its_words_its_visible_end_or_pis_own_mark(version, name):
    shown, text = pi_composer(look(version, name)), PASTED[name]
    assert holds(shown, text) and shown.cut is (name == "scrolled") and not holds(EMPTY, text)
    at_rest = [re.sub(" . Working ", "\u2500" * 11, line) for line in look(version, name)]
    assert shown.working and pi_composer(at_rest).working is False   # `5 more` lines above are no work
    flags, *lines = look(version, name)
    column, row = (int(one) for one in flags.split()[3].split("."))
    for at in (f"{len(max(lines, key=len)) - 1}.{row}", f"{column - 5}.{row}", f"{column}.{row - 1}"):
        assert pi_composer([f"0 0 %0 {at}", *lines]) is None, at     # the same words, and the cursor not at their end
    for other in (text + "\nand more", text[:-3], text[1:], "Another text."):
        # Of a text whose head the editor hides the end alone can be told, and of a marked one its count
        assert holds(shown, other) is (name == "scrolled" and other == text[1:]
                                       or name == "marked-lines" and other.count("\n") == 13), other


@pytest.mark.parametrize("text, column", [
    ("good \U0001f44d\U0001f3fd work", 13), ("I love it \u2764\ufe0f so much", 21), ("step 1\ufe0f\u20e3 first", 14),
    ("the \U0001f1fa\U0001f1f8 flag", 12), ("caf\u00e9 cafe\u0301", 10), ("\u6f22\u5b57 \u30ac", 8),
    ("\u0928\u092e\u0938\u094d\u0924\u0947 \u0926\u0941\u0928\u093f\u092f\u093e", 11),
    ("\u0e2a\u0e27\u0e31\u0e2a\u0e14\u0e35", 5), ("\u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05dd", 5)])
def test_the_end_of_a_text_is_where_pi_puts_the_cursor_whatever_its_letters_and_emoji(text, column):
    """The columns are where a real Pi put it, 1.10.0 and 1.11.0 alike, a margin of one before the text."""
    screen = ["0 0 %0 {}.1", "\u2500" * 60, " " + text, "\u2500" * 60]
    read = lambda at: pi_composer([screen[0].format(at), *screen[1:]])
    assert read(column) == Composer(" " + text, False) and read(column + 8) is None and read(column - 4) is None


@EVERY
def test_a_text_with_a_rule_of_its_own_is_not_seen_whole_where_the_editor_has_no_margin(version):
    """Pi's default margin is none, and a line of the text that is a rule then looks as the editor's edge does."""
    shown = pi_composer(look(version, "rule-regular"))
    assert shown == Composer("and so on", False) and not holds(shown, PASTED["rule-regular"])


def test_a_mark_is_the_texts_own_by_its_count_and_a_tab_counts_four():
    assert holds(Composer(" [paste #3 +11 lines]", False), "x\n" * 10 + "y")
    assert not holds(Composer(" [paste #3 +12 lines]", False), "x\n" * 10 + "y")
    assert holds(Composer(" [paste #1 1004 chars]", False), "\t" + "y" * 1000)
    assert holds(Composer(" [paste #1 2002 chars]", False), "\U0001F680" * 1001)     # two units each, as Pi counts
    assert not holds(Composer(" [paste #1 2002 chars] and", False), "\U0001F680" * 1001)
    assert holds(Composer(" [paste #1 +2 lines]", False), "[paste #1 +2 lines]")      # and such words are only words


@EVERY
def test_a_look_that_cannot_be_trusted_shows_no_editor(version):
    flags, *lines = look(version, "work")
    mode, dead, pane, at = flags.split()
    assert cursor_of([flags]) == at and pi_composer([flags, *lines]) == EMPTY
    for bad in (f"1 {dead} {pane} {at}", f"{mode} 1 {pane} {at}", f"{mode} {dead} {pane}", f"{mode} {dead} {pane} x",
                f"{mode} {dead} {pane} .", f"{mode} {dead} {pane} 1.0", f"{mode} {dead} {pane} 1.{int(at[2:]) + 1}",
                f"{mode} {dead} {pane} 1.9999", f"{mode} {dead} {pane} 9999.{at[2:]}", ""):
        assert pi_composer([bad, *lines]) is None, bad
    assert pi_composer(None) is None and pi_composer([]) is None and cursor_of(None) is None


def test_a_text_is_pasted_without_the_white_space_at_its_ends_and_with_a_space_after_a_last_backslash():
    assert pasted(" \n two\n lines \n") == "two\n lines" and pasted("C:\\") == "C:\\ " and pasted("a\\ ") == "a\\ "


# The commands.

def test_a_text_is_pasted_by_one_tmux_command_as_one_argument_and_entered_only_where_the_cursor_was_seen():
    assert look_argv(PANE)[6] == FLAGS and FLAGS.endswith(" #{cursor_x}.#{cursor_y}")
    # tmux stops the list where the pane is gone, so that no buffer is left, and pastes into no pane that is scrolled
    # back, where it leaves the marks of a paste out and each line's end is an Enter
    assert paste_argv(PANE, "a\n\tb; c;") == [
        "tmux", "-u", "has-session", "-t", PANE, ";", "set-buffer", "-b", "agent-inbox", "--", "a\n\tb; c\\;", ";",
        "if-shell", "-F", "-t", PANE, "#{pane_in_mode}", "delete-buffer -b agent-inbox",
        "paste-buffer -p -d -b agent-inbox -t %12"]
    assert paste_argv(PANE, "x", "gui")[:4] == ["tmux", "-L", "gui", "-u"]
    assert enter_argv(PANE, "37.33") == [
        "tmux", "-u", "if-shell", "-F", "-t", PANE, "#{==:#{pane_in_mode}.#{cursor_x}.#{cursor_y},0.37.33}",
        "send-keys -t %12 Enter", "display-message -p moved"]
    for bad in (lambda: paste_argv("=name:", "x"), lambda: paste_argv(PANE, ""), lambda: paste_argv(PANE, "a\x1b[201~"),
                lambda: paste_argv(PANE, "a\rb"), lambda: paste_argv(PANE, "x" * 16002),
                lambda: enter_argv("=name:", "1.2"),
                lambda: enter_argv(PANE, "1.2}"), lambda: enter_argv(PANE, "#{x}"), lambda: enter_argv(PANE, "")):
        with pytest.raises(ValueError):
            bad()


class Pane:
    """A terminal that answers by a look of the captures; `calls` are the commands that it was given."""

    def __init__(self, screen, moved=False):
        self.screen, self.moved, self.calls = screen, moved, []

    async def local(self, argv, *, timeout, env=None, **more):
        self.calls.append(list(argv))
        if argv[2] == "display-message":
            return TextResult(0, "\n".join(self.screen) + "\n", False)
        return TextResult(0, "moved\n" if argv[2] == "if-shell" and self.moved else "", False)

    async def remote(self, argv, *, stdin=None, timeout, env=None, max_stdout=None):
        self.calls.append((argv[10:], stdin))
        said = {"state": "moved" if self.moved else "sent"} if argv[10] == "enter" else {
            "state": "seen", "screen": [*self.screen, ""]}
        return RunResult(0, said, 1, "", False)


@pytest.mark.parametrize("far", [False, True])
@pytest.mark.parametrize("moved", [False, True])
def test_the_terminal_pastes_looks_and_enters_here_and_on_another_host(tmp_path, far, moved):
    screen = [line.replace("%0", PANE, 1) if not at else line for at, line in enumerate(look("1.11.0", "line"))]
    pane, ctx = Pane(screen, moved), make_ctx(tmp_path)
    ctx.run_text, ctx.run = pane.local, pane.remote
    session = dataclasses.replace(PI, tmux_session=NAME)
    terminal, at = Terminal(ctx, session, "builder@clio" if far else None), screen[0].split()[3]

    async def go():
        assert await terminal.paste("x") is None and await terminal.enter(at) is False and pane.calls == []
        await terminal.look()                                        # which names the pane
        del pane.calls[:]
        assert holds(pi_composer(await terminal.paste(PASTED["line"])), PASTED["line"])
        return await terminal.enter(at)
    assert run(go()) is not moved
    if far:
        assert pane.calls == [(["paste", NAME, PANE], remote_type_stdin(PASTED["line"], "paste")),
                              (["enter", NAME, PANE, at], REMOTE_STEP)]
    else:
        assert pane.calls == [paste_argv(PANE, PASTED["line"]), look_argv(PANE), enter_argv(PANE, at)]


@pytest.mark.parametrize("far", [False, True])
def test_a_paste_and_an_enter_are_commands_that_the_question_lock_waits_for_and_a_moved_one_has_ended(tmp_path, far):
    held = []

    class Watched(Pane):
        async def local(self, argv, **more):
            held.append(len(questionlock._pending.get()))
            return await super().local(argv, **more)

        async def remote(self, argv, **more):
            held.append(len(questionlock._pending.get()))
            return await super().remote(argv, **more)
    pane, ctx = Watched(["0 0 %12 1.2", "x"], moved=True), make_ctx(tmp_path)
    ctx.run_text, ctx.run = pane.local, pane.remote

    async def go():
        waited = set()
        questionlock._pending.set(waited)
        terminal = Terminal(ctx, dataclasses.replace(PI, tmux_session=NAME), "builder@clio" if far else None)
        for step in (terminal.look, lambda: terminal.paste("x"), lambda: terminal.enter("1.2")):
            await step()
            assert waited == set()                                   # no command is waited for once it has ended
    run(go())
    assert held == ([0, 1, 1] if far else [0, 1, 0, 1])              # and a look, which types nothing, never is


# The scripts of another host.

def far_tmux(tmp_path, moved=False):
    """A tmux that writes each argument of each command between marks, so that one argument is seen to be one."""
    (tmp_path / "bin").mkdir(exist_ok=True)
    fake = tmp_path / "bin" / "tmux"
    fake.write_text('#!/bin/sh\n{ for a in "$@"; do printf "<%s>" "$a"; done; printf "\\n\\n"; } >> "$HOME/calls"\n'
                    'case "$*" in *capture-pane*) printf "0 0 %%12 5.1\\nrow\\n";; '
                    f'*if-shell*) {"echo moved" if moved else ":"};; esac\n')
    fake.chmod(0o755)
    return {"HOME": str(tmp_path), "PATH": str(tmp_path / "bin") + ":/usr/bin:/bin"}


@SHELLS
@pytest.mark.parametrize("text", [HOSTILE, "one line", "-t evil", "ends in one;", "x" * 16001, "\U0001F680" * 4000,
                                  "an odd ' apostrophe\nand a \" quote", f"a\n{REMOTE_TYPE_MARK}\nmain \"$@\"\nb",
                                  f"{REMOTE_TYPE_MARK}\n{REMOTE_TYPE_MARK}_"])
def test_the_remote_paste_step_gives_tmux_the_whole_text_as_one_argument(tmp_path, shell, text):
    env = far_tmux(tmp_path)
    words = remote_step_argv("clio", "paste", NAME, PANE)[10:]
    got = run(run_json([shell, "-s", "--", *words], stdin=remote_type_stdin(text, "paste"), timeout=30, env=env))
    assert got.data == {"state": "seen", "screen": ["0 0 %12 5.1", "row", ""]}
    given = text[:-1] + "\\;" if text.endswith(";") else text
    pasted, seen, rest = (tmp_path / "calls").read_text().split(">\n\n")
    assert pasted == (
        f"<-u><has-session><-t><{PANE}><;><set-buffer><-b><agent-inbox><--><{given}><;><if-shell><-F><-t><{PANE}>"
        f"<#{{pane_in_mode}}><delete-buffer -b agent-inbox><paste-buffer -p -d -b agent-inbox -t {PANE}")
    assert seen.startswith(f"<-u><display-message><-p><-t><{PANE}><{FLAGS}><;>") and not rest
    assert not (tmp_path / "pwned").exists()


@SHELLS
@pytest.mark.parametrize("step", ["type", "paste"])
def test_a_script_that_a_lost_connection_cut_short_types_nothing(tmp_path, shell, step):
    env, text = far_tmux(tmp_path), "Do not delete the old branch"
    whole = remote_type_stdin(text, step)
    for cut in (whole.index(text) + 13, whole.index(text) + len(text), whole.index(text) + len(text) + 8,
                len(whole) - len('main "$@"\n')):
        run(run_json([shell, "-s", "--", step, NAME, PANE], stdin=whole[:cut], timeout=30, env=env))
        assert not (tmp_path / "calls").exists(), whole[cut - 20:cut]
    run(run_json([shell, "-s", "--", step, NAME, PANE], stdin=whole, timeout=30, env=env))
    assert text in (tmp_path / "calls").read_text()


@SHELLS
def test_the_remote_steps_hold_a_paste_and_a_cursors_place_to_their_forms(tmp_path, shell):
    env = far_tmux(tmp_path)

    def step(script, *words):
        return run(run_json([shell, "-s", "--", *words], stdin=script, timeout=30, env=env)).data
    framed = lambda text: REMOTE_TYPE + text + REMOTE_TYPE_END
    for text, words in (("x" * 16002, ("paste", NAME, PANE)), ("\n\n", ("paste", NAME, PANE)),
                        ("x" * 2001, ("type", NAME, PANE)), ("x", ("paste", NAME, "-")), ("x", ("paste", "-t x", PANE)),
                        ("x", ("paste", NAME, PANE, "more")), ("x", ("enter", NAME, PANE))):
        assert step(framed(text), *words) == {"state": "refused"}, words
    for words in (("enter", NAME, PANE, "1;id"), ("enter", NAME, PANE, "#{x}"), ("enter", NAME, PANE, "1.2}"),
                  ("enter", NAME, PANE, ""), ("enter", NAME, PANE, "1.2", "3"), ("enter", NAME, "-", "1.2"),
                  ("enter", NAME, PANE, "1" * 12), ("paste", NAME, PANE)):
        assert step(REMOTE_STEP, *words) == {"state": "refused"}, words
    assert not (tmp_path / "calls").exists()                         # and tmux was given nothing
    assert step(REMOTE_STEP, "enter", NAME, PANE, "37.33") == {"state": "sent"}
    assert (tmp_path / "calls").read_text() == (
        f"<-u><if-shell><-F><-t><{PANE}><#{{==:#{{pane_in_mode}}.#{{cursor_x}}.#{{cursor_y}},0.37.33}}>"
        f"<send-keys -t {PANE} Enter><display-message -p moved>\n\n")
    far_tmux(tmp_path, moved=True)
    assert step(REMOTE_STEP, "enter", NAME, PANE, "37.33") == {"state": "moved"}
