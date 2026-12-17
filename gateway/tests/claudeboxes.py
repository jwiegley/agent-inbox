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


def asked_lines(question: str, width: int, *, bare: bool = True) -> list[str]:
    """The question's lines as the dialog draws them: one line as it is, where `bare` allows it; a question that
    wraps, each line behind the bar; and a question of several paragraphs, each paragraph so, with a line that
    holds the bar alone between two of them (seen in a capture of 2026-12-01, 108 columns)."""
    paragraphs = [textwrap.wrap(paragraph, width - 2) for paragraph in question.split("\n\n")]
    if bare and len(paragraphs) == 1 and len(paragraphs[0]) == 1:
        return paragraphs[0]
    lines: list[str] = []
    for paragraph in paragraphs:
        lines += ([BAR.rstrip()] if lines else []) + [BAR + line for line in paragraph]
    return lines


def dialog(question: str, header: str, options: list[tuple[str, str | None]], *, pointer: int = 1,
           width: int = 200, typed: str = "") -> list[str]:
    """The dialog's lines, from the rule above its header to its foot: `options` each a label and its description
    or None, `pointer` the number of the row that the pointer is on, the options' from 1, then the typed answer's
    and `Chat about this`; `typed` the words in the typed answer's row, which shows its placeholder with none
    and wraps them under itself as a description wraps."""
    def row(number: int, label: str) -> str:
        return f"{POINTER if number == pointer else ' '} {number}. {label}"

    lines = [RULE * width, f" {BALLOT} {header}", "", *asked_lines(question, width), ""]
    for number, (label, description) in enumerate(options, 1):
        lines.append(row(number, label))
        lines += [f"     {line}" for line in textwrap.wrap(description or "", width - 8)]
    own = len(options) + 1
    first, *more = textwrap.wrap(typed, width - 5, drop_whitespace=True) or ["Type something."]
    lines += [row(own, first), *(f"     {line}" for line in more), RULE * width, row(own + 1, "Chat about this"), "",
              FOOT_EDIT if pointer >= own else FOOT]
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
    lines = [RULE * width, f" {BALLOT} {header}", "", *asked_lines(question, width, bare=len(question) <= 100), ""]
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


# A dialog of several questions (C8.18).

TICKED = "\u2612"
TAB_FOOT = "Enter to select \u00b7 Tab/Arrow keys to navigate \u00b7 Esc to cancel"
TAB_FOOT_NOTES = ("Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 n to add notes \u00b7 "
                  "Tab to switch questions \u00b7 Esc to cancel")


def tabs_line(headers: list[str], ticked: list[bool]) -> str:
    """The line of tabs: each question's header, ticked once answered, and `Submit`."""
    return ("\u2190  " + "".join(f"{TICKED if done else BALLOT} {header}  " for header, done in zip(headers, ticked))
            + "\u2714 Submit  \u2192")


def tabbed(questions: list[tuple[str, str, list[tuple[str, str | None]], list[str | None]]], ticked: list[bool],
           shown: int, *, pointer: int = 1, width: int = 200, typed: str = "") -> list[str]:
    """The dialog of several questions with the tab of the question `shown`, from 0, in view: `questions` each
    its words, its header, its options and their previews, an empty list for none. Under the line of tabs it is
    the dialog of that one question (`dialog`, `preview_dialog`), with the foot of a dialog of several; `typed`
    is the words in its typed answer's row, as the dialog of one question shows them."""
    question, header, options, previews = questions[shown]
    if any(previews):
        body, foot = preview_dialog(question, header, options, previews, pointer=pointer, width=width), TAB_FOOT_NOTES
    else:
        body, foot = dialog(question, header, options, pointer=pointer, width=width, typed=typed), TAB_FOOT
    return [body[0], tabs_line([one[1] for one in questions], ticked), *body[2:-1], foot]


READY = "Ready to submit your answers?"  # over the review's two rows, as Claude Code 2.1.336 draws it


def review(questions: list[tuple], ticked: list[bool], answers: list[str], *, pointer: int = 1,
           width: int = 200, ready: bool = False) -> list[str]:
    """The review that the `Submit` tab shows: each question with its answer, and the two rows. A question of
    several paragraphs is drawn as a capture of 2026-12-01 has it, at a width where no paragraph wraps. With
    `ready`, as Claude Code 2.1.336 was captured drawing it on 2026-12-09 (`fixtures/claude_checks.json`): every
    question behind the review's bar, wrapped at the pane's width with its later lines set in under its first,
    and the line READY between two blank lines over the two rows."""
    lines = [RULE * width, tabs_line([one[1] for one in questions], ticked), "", "Review your answers", ""]
    if ready:
        for (question, *_), answer in zip(questions, answers):
            first, *later = textwrap.wrap(question, width - 5, break_on_hyphens=False)
            lines += [f" {BAR}\u25cf {first}", *(f" {BAR}  {line}" for line in later), f"   \u2192 {answer}"]
        return [*lines, "", READY, "", f"{POINTER if pointer == 1 else ' '} 1. Submit answers",
                f"{POINTER if pointer == 2 else ' '} 2. Cancel"]
    for (question, *_), answer in zip(questions, answers):
        first, *later = question.split("\n\n")
        if later:  # several paragraphs: each line behind a bar of the review's own, the bar alone between two
            lines.append(f" {BAR}\u25cf {first}")
            for paragraph in later:
                lines += [f" {BAR.rstrip()}", f" {BAR}  {paragraph}"]
        else:
            lines.append(f" \u25cf {question}")
        lines.append(f"   \u2192 {answer}")
    return [*lines, "", f"{POINTER if pointer == 1 else ' '} 1. Submit answers",
            f"{POINTER if pointer == 2 else ' '} 2. Cancel", "", "", ""]


# The dialog as Claude Code 2.1.346 draws it (captures of 2026-12-16, `fixtures/claude_dialog_346.json`, to which
# `test_claudebox_346` holds these drawings line for line). Every line of it stands two columns in.

INDENT = "  "
EDGE = 3  # the columns at the pane's right edge that no line of the dialog reaches
DONE = "\u2714"  # after the header of a tab that is answered, and after the label of the option it was answered with
FREEFORM_346 = "Type something else"
NOT_ANSWERED = "Not answered"


def foot_346(does: str, *, switch: bool = False) -> str:
    """The foot: the arrows, where `switch` says so the arrows between tabs, what Enter or Space `does` on the
    row under the pointer, and Escape."""
    return (f"{INDENT}\u2191/\u2193 to navigate \u00b7 " + ("\u2190/\u2192 to switch \u00b7 " if switch else "")
            + f"{does} \u00b7 esc to cancel")


EDIT_346 = " \u00b7 ctrl+g to edit in Emacsclient"  # in the foot while the pointer is on the typed answer's row


def asked_lines_346(question: str, width: int) -> list[str]:
    """The question's lines: one line as it is, or wrapped, each line behind the bar; and a question of several
    paragraphs, each paragraph so, with a line that holds the bar alone between two of them (the capture
    `paragraphs-long-label`). Every line of the dialog ends three columns before the pane's edge or sooner, by the
    captures `single-long`, `single-typed-long` and `form-review-long` (`EDGE`)."""
    lines: list[str] = []
    for paragraph in question.split("\n\n"):
        lines += ([""] if lines else []) + textwrap.wrap(paragraph, width - EDGE - 4)
    return [INDENT + lines[0]] if len(lines) == 1 else [(INDENT + BAR + line).rstrip() for line in lines]


def dialog_346(question: str, header: str, options: list[tuple[str, str | None]], *, pointer: int = 1,
               width: int = 200, typed: str = "", form: bool = False, taken: int | None = None) -> list[str]:
    """The dialog's lines, from the rule above its header to its foot, as `dialog` draws the earlier one: `pointer`
    the options' from 1 and then the typed answer's, which is the last row, with no rule and no `Chat about this`
    under it; `typed` the words in that row; `form` for the tab of a dialog of several, whose foot names the
    arrows between tabs; and `taken` the option that a tab shown again was answered with, marked after its label.
    Words typed that are too long for the row are drawn wrapped under it as a description is (the capture
    `single-typed-long`), and so is a label too long for it, its later lines set in exactly as the description
    that follows them (the capture `paragraphs-long-label`)."""
    def row(number: int, label: str) -> str:
        return f"{INDENT}{POINTER if number == pointer else ' '} {number}. {label}"

    lines = [RULE * width, f"{INDENT}Ask \u00b7 {header}", "", *asked_lines_346(question, width)]
    for number, (label, description) in enumerate(options, 1):
        first, *later = textwrap.wrap(label + (f" {DONE}" if number == taken else ""), width - EDGE - 7)
        lines += [row(number, first), *(f"{INDENT}     {line}" for line in later)]
        lines += [f"{INDENT}     {line}" for line in textwrap.wrap(description or "", width - EDGE - 7)]
    own = len(options) + 1
    first, *more = textwrap.wrap(typed, width - EDGE - 7, drop_whitespace=True) or [FREEFORM_346]
    does = "enter to submit" + EDIT_346 if pointer == own else "enter to select"
    return [*lines, row(own, first), *(f"{INDENT}     {line}" for line in more), "",
            foot_346(does, switch=form and pointer != own)]


def tabs_line_346(headers: list[str], ticked: list[bool]) -> str:
    """The line of tabs: `Ask`, each question's header with a check mark once it is answered, and `Submit`."""
    return f"{INDENT}Ask  " + "".join(f"{header}{' ' + DONE if done else ''}   "
                                      for header, done in zip(headers, ticked)) + "Submit"


def tabbed_346(questions: list[tuple[str, str, list[tuple[str, str | None]]]], ticked: list[bool], shown: int, *,
               pointer: int = 1, width: int = 200, typed: str = "", taken: int | None = None) -> list[str]:
    """The dialog of several questions with the tab of the question `shown`, from 0, in view: `questions` each its
    words, its header and its options. Under the line of tabs it is the dialog of that one question
    (`dialog_346`)."""
    question, header, options = questions[shown][:3]
    body = dialog_346(question, header, options, pointer=pointer, width=width, typed=typed, form=True, taken=taken)
    return [body[0], tabs_line_346([one[1] for one in questions], ticked), *body[2:]]


def review_346(questions: list[tuple], ticked: list[bool], answers: list[str | None], *, pointer: int = 1,
               width: int = 200) -> list[str]:
    """The review that the `Submit` tab shows: a line for each question, its header, a colon and its answer, the
    answers in one column, NOT_ANSWERED for a question with none, an answer too long for its line going on in
    that column (the capture `form-review-long`); and the two rows."""
    widest = max(len(one[1]) for one in questions) + 1
    said = []
    for one, answer in zip(questions, answers):
        first, *more = textwrap.wrap(NOT_ANSWERED if answer is None else answer, width - EDGE - widest - 4)
        said += [f"{INDENT}{(one[1] + ':').ljust(widest)}  {first}", *(" " * (widest + 4) + line for line in more)]
    return [RULE * width, tabs_line_346([one[1] for one in questions], ticked), "", *said, "",
            f"{INDENT}{POINTER if pointer == 1 else ' '} 1. Submit answers",
            f"{INDENT}{POINTER if pointer == 2 else ' '} 2. Cancel", "", foot_346("enter to select", switch=True)]
