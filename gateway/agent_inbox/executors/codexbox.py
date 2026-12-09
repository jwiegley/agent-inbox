"""Codex's `request_user_input` dialog, read from a screen's lines (the contracts' C8.27): the dialog in which a
Codex session asks its user one question and waits. Read as Codex CLI 0.172.0 draws it, from real captures
(`tests/fixtures/codex_question.json`), and held to them line for line (`tests.test_codexbox`): nothing here is
taken from a description of the dialog.

**What is drawn**, at the foot of the pane, each line two spaces in: the head, `Question 1/1 (1 unanswered)`; the
question, wrapped at the pane's width; a blank line; a row for each option, `<pointer> <number>. <label>` and its
description after it in a column of its own, wrapped under itself, the pointer U+203A before one row; one more
row of the client's own, NONE_LABEL with NONE_DESCRIPTION; a blank line; and the keys' line, FOOT, with nothing
under it but blank lines.

**What is refused.** `read` gives the box only where the screen shows the dialog whole. Anything else that
shows a part of one is named by why it is not: `foot`, a keys' line that is not FOOT whole and last, as a narrow
pane wraps it, as a short pane writes it when it cuts rows off (`option 1/4 | ...`), and as the dialog writes it
while its notes take the keys; `several`, one of several questions, which the dialog asks on tabs; `head`,
`question`, `rows`, `pointer`. No key is ever sent to such a dialog (`executors.nativecodex`). A screen with no
head of the dialog's and no keys' line of it shows no dialog at all, None.

**Whose question it is** (`says`). The words are a terminal's drawing, so the record is their witness: the
dialog is a call's only where its question and each row are the call's own question and options, label and
description, each compared with all white space taken out on both sides, and its last row the client's own.
"""
import re
from dataclasses import dataclass

from agent_inbox.readers.claudenative import Question

POINTER = "\u203a"
HEAD = re.compile(r"  Question (\d+)/(\d+) \((\d+) unanswered\)")
FOOT = "  tab to add notes | enter to submit answer | esc to interrupt"  # the keys' line of one question, whole
_FOOTISH = re.compile(r"enter to submit (?:answer|all)|^\s*esc to interrupt\s*$")  # a part of any keys' line of it
NONE_LABEL, NONE_DESCRIPTION = "None of the above", "Optionally, add details in notes (tab)"
NONE_ROW = f"{NONE_LABEL}   {NONE_DESCRIPTION}"  # the client's own row, as the capture of a short label draws it
ROWS_MOST = 12  # the rows of a dialog that is read, at the most
LOOKED = 80  # the lines above the keys' line among which the head is looked for
_ROW = re.compile(rf"  ({POINTER}| ) (\d{{1,2}})\. (\S.*)")
_MORE = re.compile(r" {5,}\S.*")  # a row's line after its first: what the pane wrapped


@dataclass(frozen=True)
class Box:
    """The dialog as a screen shows it whole: `question`, its words, a wrapped line joined to the one before by
    a space; `rows`, each row's words after its number, as the pane drew them, a wrapped line joined so too;
    `pointer`, the row that is pointed at, from 1."""
    question: str
    rows: tuple[str, ...]
    pointer: int


def read(lines: list[str]) -> Box | str | None:
    """The dialog that `lines`, a pane's lines, show whole; why a part of one is not whole (the module's
    docstring); None where they show none."""
    last = len(lines)
    while last and not lines[last - 1].strip():
        last -= 1
    shown = lines[:last]
    heads = [index for index, line in enumerate(shown) if HEAD.fullmatch(line.rstrip())]
    if not shown or (not heads and not any(_FOOTISH.search(line) for line in shown[-3:])):
        return None
    if heads:
        number, of, unanswered = (int(part) for part in HEAD.fullmatch(shown[heads[-1]].rstrip()).groups())
        if of != 1:
            return "several"
        if (number, unanswered) != (1, 1):
            return "head"
    if shown[-1].rstrip() != FOOT:
        return "foot"
    if not heads or len(shown) - heads[-1] > LOOKED:
        return "head"
    body = [line.rstrip() for line in shown[heads[-1] + 1:-1]]
    first = next((index for index, line in enumerate(body) if _ROW.fullmatch(line)), None)
    if first is None or not body or body[-1] != "":
        return "rows"
    asked = [line.strip() for line in body[:first]]
    if len(asked) < 2 or asked[-1] != "" or not all(asked[:-1]):
        return "question"
    rows, pointed = [], []
    for line in body[first:-1]:
        row = _ROW.fullmatch(line)
        if row is not None and int(row[2]) == len(rows) + 1:
            rows.append(row[3])
            if row[1] == POINTER:
                pointed.append(len(rows))
        elif row is None and rows and _MORE.fullmatch(line):
            rows[-1] += " " + line.strip()
        else:
            return "rows"
    if not 2 <= len(rows) <= ROWS_MOST:
        return "rows"
    if len(pointed) != 1:
        return "pointer"
    return Box(" ".join(asked[:-1]), tuple(rows), pointed[0])


def read_box(lines: list[str]) -> Box | None:
    """`read`, with a dialog that is not whole as none."""
    box = read(lines)
    return box if isinstance(box, Box) else None


def _squeezed(text: str | None) -> str:
    return "".join((text or "").split())


def says(box: Box, question: Question) -> bool:
    """Whether the dialog `box` asks `question`, a call's own (the module's "Whose question it is"): the same
    question, a row for each of its options in their order, label and description, and the client's own row
    last; each compared with all white space taken out."""
    return (_squeezed(box.question) == _squeezed(question.question) and len(box.rows) == len(question.options) + 1
            and all(_squeezed(row) == _squeezed(label) + _squeezed(description)
                    for row, (label, description) in zip(box.rows, question.options))
            and _squeezed(box.rows[-1]) == _squeezed(NONE_ROW))


# The approval dialogs (the contracts' C8.28).
#
# **What is drawn**, at the foot of the pane as Codex CLI 0.172.0 draws it (`tests/fixtures/codex_approval.json`),
# each line two spaces in: the title, RUN_TITLE or EDIT_TITLE; a blank line; the body; two blank lines; the rows,
# `<number>. <label>`, the pointer U+203A in the first column of one, a row that the pane wrapped going on five
# spaces in; a blank line; and the keys' line, APPROVAL_FOOT, with nothing under it but blank lines. A command's
# body is a line `Environment: <word>`, a blank line, where the call gave a reason `Reason: <its words>` and a
# blank line, then `$ ` and the command, as many lines as it has and as the pane wraps. A patch's body is
# `Description: Apply proposed file edits`, then for each file `Destination: <the file's whole path>`, the files
# in the order of their paths. Each of those is wrapped by itself as one line of words into the pane's width less
# four columns (the captures of 2026-12-08, `dest_*`): a path that fits after its label stands on the label's
# line, which is what a short path in a pane of an ordinary width does; one that does not fit there stands
# under its label, which is then alone on its line, and is cut at every full line; and a path with blanks in it
# is broken at a blank wherever its next word does not fit, the blank dropped, so that the label's line may hold
# its first words alone. The first row is YES and the last NO; between them stand the rows that give a standing
# permission, which no reader of this module ever names as a row to take.
#
# **What is refused** (`read_approval`): a body that a short pane cut, which the dialog itself says by a line
# `[... n lines] ^a view all` (`cut`); a keys' line that is not APPROVAL_FOOT whole and last (`foot`); a dialog of
# the same frame under any other title, one that a narrow pane wrapped among them (`other`); a frame with a
# line missing (`frame`); other rows than those (`rows`); no pointer, or two (`pointer`).
RUN_TITLE = "  Would you like to run the following command?"
EDIT_TITLE = "  Would you like to make the following edits?"
TITLES = {RUN_TITLE: "command", EDIT_TITLE: "edits"}
TITLE_HEAD = "  Would you like to "  # how every title of this frame begins
APPROVAL_FOOT = "  Press enter to confirm or esc to cancel"
_FOOT_HEAD = "Press enter to confirm"
YES, NO = "Yes, proceed (y)", "No, and tell Codex what to do differently (esc)"
STANDING = "Yes, and don't ask again "  # how a row that gives a standing permission begins
APPROVAL_ROWS_MOST = 4
_CUT = re.compile(r"\s*\[\u2026 \d+ lines?\] ")  # the dialog's own word of a body that it cut
_APPROVAL_ROW = re.compile(rf"({POINTER}| ) (\d)\. (\S.*)")
ENVIRONMENT, REASON, COMMAND = "Environment: ", "Reason: ", "$ "
DESCRIPTION, DESTINATION = "Description: ", "Destination:"
PATCH_BEGIN, PATCH_END = "*** Begin Patch", "*** End Patch"
# The whole of a command that applies one patch: `apply_patch <<'WORD'`, the patch from its first line to its
# last, the word alone on the line after it, and nothing before, between or after but blanks and line ends
_PATCH_WHOLE = re.compile(r"[ \t\n]*apply_patch[ \t]*<<[ \t]*(['\"])([A-Za-z0-9_]+)\1[ \t]*\n\*\*\* Begin Patch[ \t]*\n"
                          r"(?:.*\n)?\*\*\* End Patch[ \t]*\n\2[ \t\n]*", re.DOTALL)
# A line of the patch's own marks, wherever it begins: Codex reads one that is indented as the mark it is
_PATCH_MARK = re.compile(r"\*\*\* (?:(?:Add|Update|Delete) File:|Move to:|Begin Patch|End Patch|End of File)")
_PATCH_EOF = "*** End of File"
_PATCH_FILE = re.compile(r"\*\*\* (?:Add|Update|Delete) File: (\S.*)")
FILES_MOST = 6  # the files of a patch whose dialog is matched to it


@dataclass(frozen=True)
class Approval:
    """An approval dialog as a screen shows it whole: `kind`, `command` or `edits` by its title; `said`, the
    lines of its body, each without the dialog's two spaces before it, as the pane drew them; `rows`, each
    row's words after its number, a wrapped line joined to the one before by a space; `pointer`, the row that
    is pointed at, from 1. The first row is YES and the last NO."""
    kind: str
    said: tuple[str, ...]
    rows: tuple[str, ...]
    pointer: int


def read_approval(lines: list[str]) -> Approval | str | None:
    """The approval dialog that `lines`, a pane's lines, show whole; why a part of one is not whole (the
    comment above); None where they show none: no title of this frame and no keys' line of it."""
    last = len(lines)
    while last and not lines[last - 1].strip():
        last -= 1
    shown = [line.rstrip() for line in lines[:last]]
    titles = [index for index, line in enumerate(shown) if line.startswith(TITLE_HEAD)]
    if not shown or (not titles and not any(_FOOT_HEAD in line for line in shown[-3:])):
        return None
    if any(_CUT.match(line) for line in shown[titles[-1]:] if titles):
        return "cut"
    if shown[-1] != APPROVAL_FOOT:
        return "foot"
    if not titles or shown[titles[-1]] not in TITLES:
        return "other"
    title = titles[-1]
    first = next((index for index in range(title + 1, len(shown)) if _APPROVAL_ROW.fullmatch(shown[index])), None)
    if first is None or first - title < 5 or shown[title + 1] or shown[first - 1] or shown[first - 2] \
            or not shown[first - 3] or shown[-2]:
        return "frame"
    rows, pointed = [], []
    for line in shown[first:-2]:
        row = _APPROVAL_ROW.fullmatch(line)
        if row is not None and int(row[2]) == len(rows) + 1:
            rows.append(row[3])
            if row[1] == POINTER:
                pointed.append(len(rows))
        elif row is None and rows and _MORE.fullmatch(line):
            rows[-1] += " " + line.strip()
        else:
            return "rows"
    if not 2 <= len(rows) <= APPROVAL_ROWS_MOST or rows[0] != YES or rows[-1] != NO \
            or not all(row.startswith(STANDING) for row in rows[1:-1]):
        return "rows"
    if len(pointed) != 1:
        return "pointer"
    said = tuple(line[2:] if line.startswith("  ") else line for line in shown[title + 2:first - 2])
    return Approval(TITLES[shown[title]], said, tuple(rows), pointed[0])


def command_of(box: Approval) -> tuple[str | None, str | None, str] | None:
    """What a command's dialog says: the environment's word, None where it names none; the reason, its wrapped
    lines joined by a space, None where it gives none; and the command, its lines joined by line feeds. None
    for a body that is not in that form."""
    said = list(box.said)
    at = next((index for index, line in enumerate(said) if line.startswith(COMMAND)), None)
    if box.kind != "command" or at is None:
        return None
    environment = reason = None
    blocks = [block.strip("\n") for block in "\n".join(said[:at]).split("\n\n") if block.strip()]
    for block in blocks:
        if block.startswith(ENVIRONMENT) and environment is None and reason is None and "\n" not in block:
            environment = block[len(ENVIRONMENT):].strip()
        elif block.startswith(REASON) and reason is None:
            reason = " ".join(block[len(REASON):].split())
        else:
            return None
    return environment, reason, "\n".join([said[at][len(COMMAND):], *said[at + 1:]])


def destinations_of(box: Approval) -> tuple[str, ...] | None:
    """The files that a patch's dialog names, in the dialog's order, each its whole path as its lines hold it:
    what stands after the label on the label's own line, and every line under that one up to the next label,
    put together with nothing between them. A blank at which the pane broke a line is in no line, and so not in
    the path: a path is only ever compared with all white space taken out (`says_call`). A line that begins
    with the label is a file's first, always: where a name holds the label, of a file or of its directory, no
    reader can tell its lines from two files', which is one reason why a dialog is tied to a call only where
    no other call waits (`asked_by`). None for a body that is not in that form."""
    said = list(box.said)
    if box.kind != "edits" or len(said) < 2 or not said[0].startswith(DESCRIPTION):
        return None
    paths: list[str] = []
    for line in said[1:]:
        if line == DESTINATION:                                      # the path is under its label
            paths.append("")
        elif line.startswith(DESTINATION + " "):                     # the path, or its first words, after its label
            paths.append(line[len(DESTINATION) + 1:])
            if paths[-1].startswith(" "):
                return None
        elif paths and line.strip() and not line.startswith(" "):
            paths[-1] += line
        else:
            return None
    return tuple(paths) if all(paths) else None


def files_of(cmd: object) -> tuple[str, ...] | None:
    """The files of the patch that the command `cmd` applies, as its own lines name them, in their order: a
    command that is `apply_patch` with one patch as its quoted here-document and nothing else (_PATCH_WHOLE),
    each file one that the patch adds, updates or deletes. None for any other command, since the item of a patch
    shows the patch alone:

    - a patch with a word of shell before it, after it or on its first line, which Codex draws as a command or
      under another directory (captured, `tie_after_title`, `tie_cd`);
    - a patch one of whose lines is the here-document's own end word, with white space about it or none: for
      the shell the document ends there, and what follows is shell (captured, `tie_endword`);
    - a patch with a line that begins with its marks, `***`, and is none of the four that are read, a file
      added, updated or deleted and `*** End of File`: a move, whose dialog names two paths (captured,
      `tie_move`), and any other; and one with a mark's line indented, which Codex reads as the mark (captured,
      `tie_indent`) and a reader of lines cannot tell from a line of a file;
    - a patch of no file, or of more than FILES_MOST."""
    whole = _PATCH_WHOLE.fullmatch(cmd) if isinstance(cmd, str) else None
    if whole is None or cmd.count(PATCH_BEGIN) != 1 or cmd.count(PATCH_END) != 1:
        return None
    files = []
    for line in cmd[cmd.index(PATCH_BEGIN) + len(PATCH_BEGIN):cmd.index(PATCH_END)].split("\n"):
        named = _PATCH_FILE.fullmatch(line.rstrip())
        if named is not None:
            files.append(named[1].strip())
        elif line.strip() == whole[2] or (line.startswith("***") and line.rstrip() != _PATCH_EOF) \
                or (line[:1] in " \t" and _PATCH_MARK.match(line.lstrip()) is not None):
            return None
    return tuple(files) if 1 <= len(files) <= FILES_MOST else None


def placed(paths: tuple[str, ...], files: tuple[str, ...]) -> tuple[str, ...] | None:
    """The one of `paths` that is each of `files`', in the files' order: each path ends with its file as its
    last parts, each file for one path and each path for one file. None where they do not pair so; of several
    pairings, the first by the paths' order."""
    if not files:
        return None if paths else ()
    for index, path in enumerate(paths):
        if _squeezed(path).endswith("/" + _squeezed(files[0]).lstrip("/")):
            rest = placed(paths[:index] + paths[index + 1:], files[1:])
            if rest is not None:
                return (path, *rest)
    return None


def directory_of(workdir: object, cwd: str | None) -> str | None:
    """The directory that a call acts in, by the record: its `workdir` where it gives one, taken under `cwd`,
    the turn's own, where it is no whole path (captured, `tie_workdir`, `tie_workdir_rel`); else `cwd`. None
    where the record names neither. A `workdir` that is no whole path, under a turn that names no directory,
    is said as it stands."""
    if not isinstance(workdir, str) or not workdir.strip():
        return cwd
    return workdir if workdir.startswith("/") or cwd is None else cwd.rstrip("/") + "/" + workdir


def destination(path: str, file: str, directory: str | None) -> str:
    """Where a patch's `file` lands, as the item says it: the whole path that the dialog draws for it, `path`.
    Where the record names the directory and the two agree, every character but white space, it is said as
    the record has it, `directory` and `file`, since a blank at which the pane broke a line is in no line of
    the screen's. Else it is the screen's own: the path up to its file, as its lines hold it, and the file as
    the record names it."""
    whole = None if directory is None else directory.rstrip("/") + "/" + file
    if whole is not None and _squeezed(whole) == _squeezed(path):
        return whole
    left, at = len(_squeezed("/" + file.lstrip("/"))), len(path)
    while left and at:
        at -= 1
        left -= not path[at].isspace()
    return path[:at] + "/" + file.lstrip("/")


def says_call(box: Approval, tool: object, arguments: object) -> bool:
    """Whether the dialog `box` is the one of a call of `tool` with `arguments`: an `exec_command` call whose
    command is the dialog's own, every character of it but white space, under the reason that the call gave,
    or under none where it gave none; or one whose command applies a patch (`files_of`) of exactly the files
    that the dialog names, one for one, each path ending with its file's own."""
    if tool != "exec_command" or not isinstance(arguments, dict) or not isinstance(arguments.get("cmd"), str):
        return False
    if box.kind == "edits":
        paths, files = destinations_of(box), files_of(arguments["cmd"])
        return paths is not None and files is not None and placed(paths, files) is not None
    said = command_of(box)
    reason = arguments.get("justification")
    return (said is not None and _squeezed(said[2]) == _squeezed(arguments["cmd"]) != ""
            and _squeezed(said[1]) == _squeezed(reason if isinstance(reason, str) else None))


def asked_by(box: Approval, calls: tuple[tuple[str, object, object], ...]) -> str | None:
    """The id of the call that the dialog `box` asks about: the one call of `calls`, each its id, its tool and
    its input, where `calls` is one call alone and the dialog is its own (`says_call`); None for a dialog that
    is not that call's, and None wherever more than one call waits, whatever the body says.

    A dialog's body is drawn from its own call, and a call's own dialog need not be read as that call's: a
    patch that `files_of` does not read as Codex does, a path drawn under a directory of the call's, a name with
    a character that is not drawn, a command whose own lines draw another dialog's title and body under its
    own (all captured, `tie_*`). Beside such a call, any other waiting call whose files end the drawn paths, or
    whose command the drawn one is, would be the one that matches: its item, and a Yes on the other's dialog.
    With one call waiting the dialog on the screen can only be that call's, so that what does not match it is
    no question at all."""
    if len(calls) != 1:
        return None
    [(call_id, tool, arguments)] = calls
    return call_id if says_call(box, tool, arguments) else None
