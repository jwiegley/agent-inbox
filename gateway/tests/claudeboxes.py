"""Claude Code's `AskUserQuestion` dialog of one question, drawn as Claude Code 2.1.329 draws it, for the tests
that move its pointer (`tests.test_claude_answer`). Claude Code's source is not read: `test_claudebox` holds this
drawing to the real captures of `fixtures/claude_boxes.json`, line for line."""
import textwrap

POINTER = "\u276f"
RULE = "\u2500"
BALLOT = "\u2610"
BAR = "\u2502 "
FOOT = "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 Esc to cancel"
FOOT_EDIT = "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 ctrl+g to edit in VS Code \u00b7 Esc to cancel"


def dialog(question: str, header: str, options: list[tuple[str, str | None]], *, pointer: int = 1,
           width: int = 200) -> list[str]:
    """The dialog's lines, from the rule above its header to its foot: `options` each a label and its description
    or None, `pointer` the number of the row that the pointer is on, the options' from 1, then the typed answer's
    and `Chat about this`."""
    def row(number: int, label: str) -> str:
        return f"{POINTER if number == pointer else ' '} {number}. {label}"

    asked = textwrap.wrap(question, width - 2)
    lines = [RULE * width, f" {BALLOT} {header}", ""]
    lines += asked if len(asked) == 1 else [BAR + line for line in asked]
    lines.append("")
    for number, (label, description) in enumerate(options, 1):
        lines.append(row(number, label))
        lines += [f"     {line}" for line in textwrap.wrap(description or "", width - 8)]
    typed = len(options) + 1
    lines += [row(typed, "Type something."), RULE * width, row(typed + 1, "Chat about this"), "",
              FOOT_EDIT if pointer >= typed else FOOT]
    return lines


def screen(drawn: list[str], *, above: tuple[str, ...] = ("", f"{POINTER} Ask me which store.", ""),
           width: int = 200) -> list[str]:
    """A pane that shows `drawn` under the conversation's last lines, with the rule that ends the pane."""
    return [*above, *drawn, RULE * width]
