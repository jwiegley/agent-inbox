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


FOOT_NOTES = "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 n to add notes \u00b7 Esc to cancel"
LIST_WIDTH = 34  # the list's column in a dialog with previews, at 80 columns and more
LABEL_WIDTH = 26
PREVIEW_LEAST = 40
NO_PREVIEW = "No preview available"


def preview_dialog(question: str, header: str, options: list[tuple[str, str | None]], previews: list[str | None],
                   *, pointer: int = 1, width: int = 200) -> list[str]:
    """The dialog of a question whose options have previews, as `dialog` draws the plain one: the list at the
    left, labels alone, and beside it the box of the pointed option's preview, as wide as the widest preview of
    them all and no wider than the pane; `pointer` past the last option is `Chat about this`, the list keeping
    its mark on the last option."""
    asked = textwrap.wrap(question, width - 2)
    lines = [RULE * width, f" {BALLOT} {header}", ""]
    lines += asked if len(asked) == 1 and len(question) <= 100 else [BAR + line for line in asked]
    lines.append("")
    marked = min(pointer, len(options))
    left = []
    for number, (label, _) in enumerate(options, 1):
        first, *more = textwrap.wrap(label, LABEL_WIDTH)
        left.append(f"{POINTER if number == marked else ' '} {number}. {first}")
        left += [f"    {line}" for line in more]
    widest = max((len(line) for preview in previews if preview for line in preview.split("\n")), default=0)
    inner = min(max(PREVIEW_LEAST, widest), width - LIST_WIDTH - 4)
    shown = previews[marked - 1]
    body = (shown or NO_PREVIEW).split("\n")
    right = ["\u250c" + RULE * (inner + 2) + "\u2510", *(f"\u2502 {line.ljust(inner)} \u2502" for line in body),
             "\u2514" + RULE * (inner + 2) + "\u2518", "", "Notes: press n to add notes"]
    for index in range(max(len(left), len(right))):
        beside = right[index] if index < len(right) else ""
        row = left[index] if index < len(left) else ""
        lines.append((row.ljust(LIST_WIDTH) + beside).rstrip() if beside else row)
    lines += ["", RULE * width, f"{POINTER if pointer > len(options) else ' '} Chat about this", "", FOOT_NOTES]
    return lines


def screen(drawn: list[str], *, above: tuple[str, ...] = ("", f"{POINTER} Ask me which store.", ""),
           width: int = 200) -> list[str]:
    """A pane that shows `drawn` under the conversation's last lines, with the rule that ends the pane."""
    return [*above, *drawn, RULE * width]
