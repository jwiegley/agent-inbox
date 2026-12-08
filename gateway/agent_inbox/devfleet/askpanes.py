"""The fixture fleet's pane program for dev-ask (`askfleet`; CC-166 to CC-168): a Pi session stopped inside
`ask_user`, as `python3 -u askpanes.py ask <state> <title> [list|editor|words]`, and the screens that it draws. As
a script it uses the standard library alone, and `panes` and `talkback` from its own directory.

What it draws is what a real Pi 1.8.0 with pi-ask-user 0.17.2 was captured drawing
(`tests/fixtures/pi_input_form.json`, to which the tests hold these drawings), for the record's one waiting call:

- **a call with no options**: Pi's own input form, between two rules: the question and, where the call gives one,
  `Context:` and the context; the line of the answer, `>` and what was typed, which never wraps and shows a long
  text's end alone; the line of its keys. Every character typed is text, a digit too; the arrows do nothing;
  Backspace takes the last character out; Enter answers with the line and, on an empty line, cancels the
  question, as Escape and Ctrl-C do.
- **a call with options**: pi-ask-user's box, at its list or, by the program's last word, at its editor of a
  typed answer, empty (`editor`) or holding words (`words`). At the list a digit puts the pointer on its option,
  the arrows move it and go round, the last row is `Type something.`, Enter takes the pointed option or, on that
  row, opens the editor, and Escape cancels. In the editor every character is text, Backspace takes the last one
  out, Enter answers with the text and, with none, cancels, and Escape goes back to the list and keeps the words.

When the call is answered its result is written as pi-ask-user writes one, and what the session then says. Every
text here is made up, and nothing is run."""
import codecs
import math
import os
import sys
import textwrap
import time
import tty
from pathlib import Path

try:  # as a module of the package, which `askfleet` imports for its constants
    from agent_inbox.devfleet import panes, talkback, wardenpanes
except ImportError:  # as the script `askfleet.ask` runs, its own directory first on sys.path
    import panes
    import talkback
    import wardenpanes

TOOL = "ask_user"
REQUEST = "Name the fixture's index page."  # what John typed, as the session's file holds it
QUESTION = "What shall the fixture's index page be called?"
CONTEXT = "The notes are three made-up pages.\n\nNone of them has a name yet."
OPTIONS = (("The scratch store", "Where drafts go"), ("The archive store", None), ("Both stores", None))
BOX_QUESTION = "Which fixture store shall the notes go to?"
BOX_CONTEXT = "Only one store is indexed."
LEFT = "left here"  # the words that the editor holds where the program is started with `words`
DONE = "Noted."  # what the session says once its question is answered
IDLE = "No question is open."
FOOT = wardenpanes.FOOT
ARROW, RULE, BAR = "\u2192", "\u2500", "\u2502"
VERSION = "0.17.2"
INPUT_KEYS = "enter submit  escape/ctrl+c cancel"
HELP = ("type filter \u2022 backspace/shift+backspace erase \u2022 \u2191\u2193 navigate \u2022 enter select "
        "\u2022 esc clear/cancel \u2022 ctrl+c cancel")
EDITOR_KEYS = "enter submit \u2022 shift+enter/ctrl+j newline \u2022 esc back \u2022 ctrl+c cancel"
FREEFORM = "Type something. \u2014 Enter a custom response"
MODES = ("list", "editor", "words")


def wrapped(text: str, width: int) -> list[str]:
    """White space made one space, then wrapped by words."""
    return textwrap.wrap(" ".join(text.split()), max(1, width), break_long_words=True) or [""]


def line_shows(text: str, width: int) -> str:
    """What the form's one line shows of `text`, the cursor at its end: all of it up to three characters fewer
    than the pane has columns, and beyond that its last so many."""
    return text if len(text) <= width - 3 else text[3 - width:]


def form_lines(question: str, context: str | None, text: str, width: int = panes.PANE_WIDTH) -> list[str]:
    """Pi's own input form: between two rules as wide as the pane, the question and its context, each line one
    column in and wrapped by words, the line of the answer and the line of its keys."""
    prompt = question if not context else f"{question}\n\nContext:\n{context}"
    body = [" " + part if part else "" for line in prompt.split("\n") for part in wrapped(line, width - 2)]
    shown = line_shows(text, width)
    return [RULE * width, "", *body, "", "> " + shown if shown else ">", "", " " + INPUT_KEYS, "", RULE * width]


def _framed(body: list[str], width: int) -> list[str]:
    label, tag, inner = f" {TOOL} ", f" v{VERSION} ", width - 4
    top = f"\u256d{RULE}{label}{RULE * max(0, width - 2 - 1 - len(label))}\u256e"
    bottom = f"\u2570{RULE * max(0, width - 2 - len(tag) - 1)}{tag}{RULE}\u256f"
    return [top, *(f"{BAR} {line:<{inner}} {BAR}" for line in body), bottom]


def _prompt(question: str, context: str | None, inner: int) -> list[str]:
    prompt = [" " + line for line in wrapped(question, inner - 2)]
    if context:
        shown = [" Context:", *(" " + line for line in wrapped(context, inner - 2))]
        prompt += [f"Context ({len(shown)} lines) \u2014 ctrl+e expand"] if len(shown) > 3 else ["", *shown]
    return prompt


def box_lines(question: str, context: str | None, options: tuple, selected: int,
              width: int = panes.PANE_WIDTH) -> list[str]:
    """pi-ask-user's box of one question at its list, in a pane wide enough for its two columns: the options
    under their numbers at the left, the pointer on the row `selected`, from 0, the typed answer's row the last;
    at the right the pointed option's own words."""
    inner = width - 4
    left = max(32, min(math.floor((inner - 3) * 0.42), inner - 3 - 28))
    rows = ["Filter: type to filter"]
    for index, title in enumerate([*(title for title, _ in options), FREEFORM]):
        pointer = ARROW if index == selected else " "
        prefix = f"{pointer}   " if index == len(options) else f"{pointer} {index + 1}. "
        rows += [(prefix if n == 0 else " " * len(prefix)) + part
                 for n, part in enumerate(wrapped(title, max(8, left - len(prefix))))]
    if selected < len(options):
        title, description = options[selected]
        preview = [title, "", *wrapped(description or "No additional details provided for this option.",
                                       inner - 3 - left), "", RULE * (inner - 3 - left), "",
                   "Press Enter to select this option."]
    else:
        preview = ["Custom response", "", "Open the editor to write any answer.", "",
                   "Use this when none of the listed options fit."]
    count = max(len(rows), len(preview))
    mode = [f"{(rows[n] if n < len(rows) else ''):<{left}} {BAR} {preview[n] if n < len(preview) else ''}"
            for n in range(count)]
    return _framed([*_prompt(question, context, inner), "", *mode, "",
                    *(" " + line for line in wrapped(HELP, inner - 2))], width)


def editor_lines(question: str, context: str | None, text: str, width: int = panes.PANE_WIDTH) -> list[str]:
    """The same box at its editor of a typed answer: the question, `Custom response`, and between two rules the
    words typed, wrapped at the box's width."""
    inner = width - 4
    return _framed([*_prompt(question, context, inner), "", " Custom response", "", RULE * inner,
                    *(wrapped(text, inner) if text else [""]), RULE * inner, "",
                    *(" " + line for line in wrapped(EDITOR_KEYS, inner - 2))], width)


def screen(lines: list[str], question: str) -> str:
    """A Pi pane that shows `lines`, a form or a box, under the call's own line and over Pi's own two."""
    return "\n".join(["", f" {TOOL} {question}", " Waiting for user input...", "", "", *lines, *FOOT])


def waiting(record: Path) -> dict | None:
    """The `ask_user` call of the record's newest assistant's message that has no result yet; None where it has
    none."""
    found = [block for block in wardenpanes.waiting(record) if block.get("name") == TOOL]
    return found[0] if found else None


def _options(arguments: dict) -> tuple:
    return tuple((one["title"], one.get("description")) for one in arguments.get("options") or ())


def result(block: dict, response: dict | None, now: float) -> dict:
    """The call's result as pi-ask-user 0.17.2 writes one: `response` its answer, a selection or his own words,
    or None for a question that was cancelled."""
    arguments = block["arguments"]
    details = {"question": arguments["question"], **({"context": arguments["context"]} if arguments.get("context")
                                                     else {}),
               "options": [{"title": title, **({"description": description} if description else {})}
                           for title, description in _options(arguments)],
               "response": response, "cancelled": response is None}
    said = "User cancelled the question" if response is None else "User answered: " + (
        response["text"] if response["kind"] == "freeform" else ", ".join(response["selections"]))
    return panes.pi_message(now, role="toolResult", toolCallId=block["id"], toolName=TOOL,
                            content=[{"type": "text", "text": said}], details=details, isError=False)


def _idle(said: str) -> None:
    """A Pi pane with no question, below what the session said, for as long as its terminal stands."""
    tty.setraw(0)
    panes._draw(wardenpanes.prompt_screen(said))
    while os.read(0, 1024):
        pass


def _read(decode) -> list[str]:
    data = os.read(0, 1024)
    if not data:
        raise SystemExit(0)
    return list(panes.keys(decode(data)))


def _form(block: dict, decode) -> dict | None:
    """The input form's loop: the answer, or None for a question cancelled."""
    arguments, text = block["arguments"], ""
    while True:
        panes._draw(screen(form_lines(arguments["question"], arguments.get("context"), text), arguments["question"]))
        for key in _read(decode):
            if key in ("\r", "\n"):
                return {"kind": "freeform", "text": text.strip()} if text.strip() else None
            if key in ("Esc", "\x03"):
                return None
            if key == "\x7f":
                text = text[:-1]
            elif len(key) == 1 and key.isprintable():
                text += key


def _box(block: dict, decode, mode: str) -> dict | None:
    """The box's loop, begun at its list or at its editor (`mode`): the answer, or None for a question
    cancelled."""
    arguments = block["arguments"]
    options, question, context = _options(arguments), arguments["question"], arguments.get("context")
    editing, text, selected = mode != "list", LEFT if mode == "words" else "", 0
    if editing:
        selected = len(options)
    while True:
        lines = editor_lines(question, context, text) if editing else box_lines(question, context, options, selected)
        panes._draw(screen(lines, question))
        for key in _read(decode):
            if editing:
                if key in ("\r", "\n"):
                    return {"kind": "freeform", "text": text.strip()} if text.strip() else None
                if key == "\x03":
                    return None
                if key == "Esc":
                    editing = False                                  # back to the list: the words are kept
                elif key == "\x7f":
                    text = text[:-1]
                elif len(key) == 1 and key.isprintable():
                    text += key
            elif key in ("Esc", "\x03"):
                return None
            elif key in ("Up", "Down"):
                selected = (selected + (1 if key == "Down" else -1)) % (len(options) + 1)
            elif key in ("\r", "\n"):
                if selected < len(options):
                    return {"kind": "selection", "selections": [options[selected][0]]}
                editing = True
            elif key.isdigit() and 1 <= int(key) <= len(options):
                selected = int(key) - 1


def ask(state: Path, title: str, mode: str = "list") -> None:
    """The program `ask` (the module's docstring)."""
    row = panes._row(state, title)
    record = panes.goal_record(state, row["id"])
    block = None if record is None else waiting(record)
    if block is None:
        return _idle(IDLE if record is None else wardenpanes.last_said(record))
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    response = _box(block, decode, mode) if block["arguments"].get("options") else _form(block, decode)
    now = time.time()
    talkback.append(record, [result(block, response, now),
                             panes.pi_message(now, role="assistant", content=[{"type": "text", "text": DONE}],
                                              stopReason="stop")])
    talkback.write_live(state, row["id"], status="waiting", response=DONE)
    _idle(DONE)


if __name__ == "__main__":
    if len(sys.argv) not in (4, 5) or sys.argv[1] != "ask" or (len(sys.argv) == 5 and sys.argv[4] not in MODES):
        print(f"usage: askpanes.py ask <state> <title> [{'|'.join(MODES)}]", file=sys.stderr)
        raise SystemExit(2)
    ask(Path(sys.argv[2]), sys.argv[3], *sys.argv[4:])
