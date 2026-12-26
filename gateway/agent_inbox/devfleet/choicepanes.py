"""The fixture fleet's pane program for a question that takes several options (`fleet.own_call`'s forms `choice`,
`choice-form` and `choice-last`; CC-179) and for dev-menu's form of two questions (`fleet.rearm_menu`), as
`python3 -u choicepanes.py choice <state> <title> [<fault>] [<layout>]`, and the dialog that it draws and moves. As a
script it uses the standard library alone, and `panes` and `talkback` from its own directory.

What it draws is what Claude Code 2.1.336 was captured drawing on 2026-12-09
(`tests/fixtures/claude_checks.json`, to which the tests hold `Dialog` line for line, key by key), for the
transcript's one open `AskUserQuestion` call:

- **a question that takes several options** (`multiSelect`): under a rule the line of tabs, drawn even for one
  question, its box empty until an option is checked; the question; a row for each option with a box before its
  label and its description under it; the typed answer's row, `Type something`, with a box of its own; a row with
  no number, `Submit`, or `Next` at a form's step that another follows; a rule; `Chat about this`; the
  foot. An option's digit toggles its box while the pointer stands on an option's row, and Space and Enter toggle
  the box under the pointer. A digit pressed while the pointer stands on the typed row is typed into that row, and
  on the rows under it does nothing: no capture shows a digit there, and this is the safe thing to hold a sender
  of digits to. Down moves the pointer a row, through the typed row and the row with no number to `Chat about this`,
  where it stops; Up moves it back, and from the first option goes to the typed row. Enter on `Submit` opens the
  review, and on `Next` the next question's tab.
- **a question that takes one**, as a form's other tabs are: the dialog of one question under the line of tabs.
  Down and Up move the pointer and stop at the ends; Enter on an option, or its digit, takes it and goes on.
- **the review**: every question with its answer, a question that takes several with the labels of its checked
  options joined by `, ` in the order in which they were checked, a label that holds a comma or a double quote
  as its JSON string; `Ready to submit your answers?`; and the two rows. With a question unanswered, as a
  question of boxes is with none checked, the review says so over the others and shows no line of that question,
  and its submit gives that question the empty string. Enter on `Submit answers` answers the call, and on `Cancel`
  dismisses it.

A label too long for its row goes on under itself, nine in, where a description stands. The row with no number
is `Next` at a step that another follows, and `Submit` at the last. Not drawn, since no capture shows it: a typed
answer in this dialog, a short question's line without its bar. Tab, the other arrows and Escape do nothing here.
When the call is answered its result is written as Claude Code writes one, `toolUseResult.answers` each question's
words with its answer, and what the session then says. Every text here is made up, and nothing is run.

**With the layout `panes.LAYOUT_346`** the same dialog is drawn and moved as Claude Code 2.1.346 was captured
drawing it on 2026-12-16 (`tests/fixtures/claude_dialog_346.json`, to which the tests hold it line for line), every
line of it two columns in:

- **the head**: for ONE question its header, `Ask`, a middle dot and the question's `header`, with no line of
  tabs, whatever the question takes; for several the line of tabs, `Ask`, each header with a check mark after one
  that is answered, and `Submit`;
- **the question** on one line, or wrapped behind the bar, the bar alone between two of its paragraphs
  (`panes.asked_346`), and no blank line under it; **the rows** as before, a box before each label of a question
  that takes several, a label too long for its row going on under it, set in as its description is (the capture
  `paragraphs-long-label`, of a question that takes one: none shows one with a box), the typed answer's row
  `Type something else`, and for a question that takes several the row with no number: `Submit` in the dialog of
  ONE question, and `Next` at every step of a dialog of several, the last among them (the capture
  `form-last-multi-on-next`); no rule and no `Chat about this`; a blank line and **the foot**, which says what
  Enter does on the row under the pointer;
- **the review**: a line for each question, its header, a colon and its answer, the answers in one column, `Not
  answered` for a question with none; a blank line, the two rows, a blank line and the foot.

The keys do what they did, with what the captures show otherwise: Down on the dialog's last row leaves the
pointer there, and Enter on `Submit` of a dialog of ONE question that takes several answers the call at once,
with no review. Up on the first row takes the pointer round to the typed answer's row, which in the dialog of a
question that takes one is the last (the capture `up-on-first`); under a line of tabs, and from the first of the
boxes, where the earlier dialog was captured doing the same, no capture of 2.1.346 shows it, and it is drawn
alike. Enter on `Next` at the last step of a dialog of several opens the review
(`form-last-multi-review`). On the review each arrow takes the pointer to the other of its two rows, round at
either end: Down on `Cancel` to `Submit answers`, and Up on `Submit answers` to `Cancel` (the captures
`review-pointer-cancel-down` and `review-pointer-submit-up`), where the earlier review stops at its ends. A dialog
of one question that takes one answers at its Enter as well."""
import codecs
import os
import sys
import textwrap
import tty
from pathlib import Path

try:  # as a module of the package, which `fleet` imports for its constants
    from agent_inbox.devfleet import panes
except ImportError:  # as the script `fleet.own_call` runs, its own directory first on sys.path
    import panes

POINTER, RULE, BAR = "\u276f", "\u2500", "\u2502"
EMPTY, TICKED, TICK, CHECK = "\u2610", "\u2612", "\u2714", "\u2714"
FOOT = "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 Esc to cancel"
FOOT_FORM = "Enter to select \u00b7 Tab/Arrow keys to navigate \u00b7 Esc to cancel"
EDIT = " \u00b7 ctrl+g to edit in Emacsclient"  # in the foot while the pointer is on the typed row or under it
FREEFORM_BOX, FREEFORM = "Type something", "Type something."
SUBMIT_ROW, NEXT_ROW, CHAT = "Submit", "Next", "Chat about this"
REVIEW, READY, SUBMIT, CANCEL = "Review your answers", "Ready to submit your answers?", "Submit answers", "Cancel"
JOIN, QUOTE = ", ", '"'
UNANSWERED = "\u26a0 You have not answered all questions"  # in the review, over the questions that were answered
NO_ANSWER = "The user did not answer the questions."  # the result's text where nothing was answered
REPLY = "Noted: {answers}."  # what the session says once its call is answered
FREEFORM_346, NOT_ANSWERED_346 = panes.TEXT_PLACEHOLDER_346, "Not answered"  # as 2.1.346 has them
INDENT = "  "  # what 2.1.346 sets every line of the dialog in by
CANCELLED = "The questions were dismissed."
ACTION, CHAT_ROW = "action", "chat"  # where the pointer is on a row that has no number, and on `Chat about this`


def _asked(question: str, width: int, lead: str = BAR + " ", more: str = BAR + " ") -> list[str]:
    """A question's lines, each behind the bar, wrapped at the pane's width."""
    first, *later = textwrap.wrap(question, width - len(lead), break_on_hyphens=False) or [""]
    return [lead + first, *(more + line for line in later)]


class Dialog:
    """The dialog of the call's `questions`, each as the call's input gives it, in a pane `width` columns wide: what
    it draws (`lines`) and how a key moves it (`key`), as the module's docstring says. `done` is None while it
    stands, and then `submitted` or `cancelled`; `answers` are what the call's result then holds."""

    def __init__(self, questions: list[dict], width: int = panes.PANE_WIDTH, layout: str = panes.LAYOUT_329) -> None:
        self.questions, self.width, self.later = questions, width, layout == panes.LAYOUT_346
        self.tab, self.pointer, self.review, self.done = 0, 1, None, None
        self.checked: list[list[int]] = [[] for _ in questions]  # of each question, in the order of the checking
        self.taken: list[int | None] = [None] * len(questions)  # of a question that takes one: its option
        self.typed = [""] * len(questions)  # of a question of boxes: what was typed into its typed answer's row
        self.height = 0

    def _many(self, tab: int) -> bool:
        return self.questions[tab].get("multiSelect") is True

    def answered(self, tab: int) -> bool:
        return bool(self.checked[tab]) if self._many(tab) else self.taken[tab] is not None

    def answer(self, tab: int) -> str:
        labels = [option["label"] for option in self.questions[tab]["options"]]
        if self._many(tab):  # a label that holds a comma or a double quote as its JSON string, as captured
            return JOIN.join(QUOTE + label.replace(QUOTE, "\\" + QUOTE) + QUOTE if "," in label or QUOTE in label
                             else label for label in (labels[number - 1] for number in self.checked[tab]))
        return "" if self.taken[tab] is None else labels[self.taken[tab] - 1]

    @property
    def answers(self) -> dict[str, str]:
        return {question["question"]: self.answer(tab) for tab, question in enumerate(self.questions)}

    def _tabs(self) -> str:
        if self.later:  # one question: its header alone; several: each header, a check mark after one answered
            if len(self.questions) == 1:
                return f"{INDENT}Ask \u00b7 {self.questions[0]['header']}"
            return f"{INDENT}Ask  " + "".join(f"{question['header']}{' ' + TICK if self.answered(tab) else ''}   "
                                              for tab, question in enumerate(self.questions)) + "Submit"
        return ("\u2190  " + "".join(f"{TICKED if self.answered(tab) else EMPTY} {question['header']}  "
                                    for tab, question in enumerate(self.questions)) + f"{TICK} Submit  \u2192")

    def _rows(self) -> list[object]:
        """Where the pointer can stand on the tab that is shown, top to bottom."""
        count = len(self.questions[self.tab]["options"])
        many = [ACTION] if self._many(self.tab) else []
        return [*range(1, count + 2), *many, *([] if self.later else [CHAT_ROW])]

    def lines(self) -> list[str]:
        """The dialog's lines, from the rule over the line of tabs down, each screen as tall as the first."""
        if self.later:
            drawn = self._review_346() if self.review is not None else self._tab_346()
        else:
            drawn = self._review() if self.review is not None else self._tab()
        self.height = max(self.height, len(drawn))
        return [*drawn, *[""] * (self.height - len(drawn))]

    def _tab(self) -> list[str]:
        question, form = self.questions[self.tab], len(self.questions) > 1
        options, many = question["options"], self._many(self.tab)

        def mark(row: object) -> str:
            return POINTER if self.pointer == row else " "
        rows = []
        for number, option in enumerate(options, 1):
            box = f"[{CHECK if number in self.checked[self.tab] else ' '}] " if many else ""
            first, *later = textwrap.wrap(option["label"], self.width - 9, break_on_hyphens=False) if many \
                else [option["label"]]
            rows += [f"{mark(number)} {number}. {box}{first}", *(" " * 9 + line for line in later)]
            rows += [" " * (9 if many else 5) + line
                     for line in textwrap.wrap(option.get("description") or "", self.width - (9 if many else 5),
                                               break_on_hyphens=False)]
        typed = len(options) + 1
        rows.append(f"{mark(typed)} {typed}. " + (f"[ ] {self.typed[self.tab] or FREEFORM_BOX}" if many else FREEFORM))
        if many:  # `Next` at a step that another follows, `Submit` at the last and in a dialog of one question
            rows.append(f"{mark(ACTION)}    {NEXT_ROW if self.tab + 1 < len(self.questions) else SUBMIT_ROW}")
        low = many and self.pointer in (typed, ACTION, CHAT_ROW)
        foot = (FOOT_FORM if form else FOOT).replace(" \u00b7 Esc", EDIT + " \u00b7 Esc") if low \
            else FOOT_FORM if form else FOOT
        return [RULE * self.width, self._tabs(), "", *_asked(question["question"], self.width), "", *rows,
                RULE * self.width, f"{mark(CHAT_ROW)} {typed + 1}. {CHAT}", "", foot]

    def _tab_346(self) -> list[str]:
        """The tab that is shown, as 2.1.346 draws it (the module's docstring)."""
        question, form = self.questions[self.tab], len(self.questions) > 1
        options, many = question["options"], self._many(self.tab)

        def mark(row: object) -> str:
            return POINTER if self.pointer == row else " "
        # No line of the dialog reaches the pane's last three columns, by the captures
        asked = panes.asked_346(question["question"], self.width)
        rows, under = [], INDENT + " " * (9 if many else 5)
        room = self.width - panes.EDGE_346 - len(under)
        for number, option in enumerate(options, 1):
            box = f"[{CHECK if number in self.checked[self.tab] else ' '}] " if many else ""
            first, *later = textwrap.wrap(option["label"], room, break_on_hyphens=False) or [""]
            rows += [f"{INDENT}{mark(number)} {number}. {box}{first}", *(under + line for line in later)]
            rows += [under + line for line in textwrap.wrap(option.get("description") or "", room,
                                                            break_on_hyphens=False)]
        typed = len(options) + 1
        rows.append(f"{INDENT}{mark(typed)} {typed}. " + ("[ ] " if many else "")
                    + (self.typed[self.tab] or FREEFORM_346))
        if many:  # `Submit` in the dialog of one question; `Next` at every step of a dialog of several
            rows.append(f"{INDENT}{mark(ACTION)}    {SUBMIT_ROW if len(self.questions) == 1 else NEXT_ROW}")
        if self.pointer == typed:
            does = ("enter to confirm" if many else "enter to submit") + EDIT
        elif self.pointer == ACTION:
            does = "enter to confirm"
        else:
            does = ("\u2190/\u2192 to switch \u00b7 " if form else "") + ("space to toggle" if many
                                                                         else "enter to select")
        return [RULE * self.width, self._tabs(), "", *asked, *rows, "",
                f"{INDENT}\u2191/\u2193 to navigate \u00b7 {does} \u00b7 esc to cancel"]

    def _review_346(self) -> list[str]:
        """The review, as 2.1.346 draws it: every question's header with its answer, the answers in one column."""
        widest = max(len(question["header"]) for question in self.questions) + 1
        said = [f"{INDENT}{(question['header'] + ':').ljust(widest)}  "
                f"{self.answer(tab) if self.answered(tab) else NOT_ANSWERED_346}"
                for tab, question in enumerate(self.questions)]
        return [RULE * self.width, self._tabs(), "", *said, "",
                f"{INDENT}{POINTER if self.review == 1 else ' '} 1. {SUBMIT}",
                f"{INDENT}{POINTER if self.review == 2 else ' '} 2. {CANCEL}", "",
                f"{INDENT}\u2191/\u2193 to navigate \u00b7 \u2190/\u2192 to switch \u00b7 enter to select "
                "\u00b7 esc to cancel"]

    def _review(self) -> list[str]:
        said = [] if all(self.answered(tab) for tab in range(len(self.questions))) else [UNANSWERED, ""]
        for tab, question in enumerate(self.questions):
            if self.answered(tab):
                first, *later = textwrap.wrap(f"\u2192 {self.answer(tab)}", self.width - 3, break_on_hyphens=False)
                said += [*_asked(question["question"], self.width, f" {BAR} \u25cf ", f" {BAR}   "),
                         f"   {first}", *(f"   {line}" for line in later)]
        return ["", RULE * self.width, self._tabs(), "", REVIEW, "", *said, "", READY, "",
                f"{POINTER if self.review == 1 else ' '} 1. {SUBMIT}",
                f"{POINTER if self.review == 2 else ' '} 2. {CANCEL}"]

    def key(self, key: str) -> None:
        """Take one key: `Up`, `Down`, `Enter`, `Space` or a digit; any other does nothing."""
        if self.done is not None:
            return
        if self.review is not None:
            if key in ("Up", "Down"):  # 2.1.346's review goes round at both ends, by the captures of its pointer
                self.review = 3 - self.review if self.later else 2 if key == "Down" else 1
            elif key == "Enter":
                self.done = "submitted" if self.review == 1 else "cancelled"
            return
        rows, count = self._rows(), len(self.questions[self.tab]["options"])
        at = rows.index(self.pointer)
        if key == "Down":
            self.pointer = rows[min(at + 1, len(rows) - 1)]
        elif key == "Up":
            # From the first row round to the typed answer's row: of a dialog of boxes as a capture of 2.1.336
            # has it, and of any tab as 2.1.346 draws it, by the capture `up-on-first` of a dialog of one choice
            self.pointer = rows[count] if at == 0 and (self._many(self.tab) or self.later) \
                else rows[max(at - 1, 0)]
        elif self._many(self.tab) and key.isdigit() and self.pointer not in range(1, count + 1):
            # No capture shows a digit pressed while the pointer stands under the options. On the typed answer's
            # row it is taken as typed, which is the safe thing to hold a sender to; on the rows under it, nothing.
            if self.pointer == count + 1:
                self.typed[self.tab] += key
        elif self._many(self.tab):
            number = int(key) if key.isdigit() else self.pointer if key in ("Enter", "Space") else None
            if isinstance(number, int) and 1 <= number <= count:
                marked = self.checked[self.tab]
                marked.remove(number) if number in marked else marked.append(number)
            elif key == "Enter" and self.pointer == ACTION:
                self._on()
        else:
            number = int(key) if key.isdigit() else self.pointer if key == "Enter" else None
            if isinstance(number, int) and 1 <= number <= count:
                self.taken[self.tab] = number
                self._on()

    def _on(self) -> None:
        """Past the tab that is shown: to the next question's, or from the last to the review. As 2.1.346 draws
        it, a dialog of one question has no review: it is answered there and then."""
        if self.tab + 1 < len(self.questions):
            self.tab, self.pointer = self.tab + 1, 1
        elif self.later and len(self.questions) == 1:
            self.done = "submitted"
        else:
            self.review = 1


_KEYS = {"\r": "Enter", "\n": "Enter", " ": "Space"}


FAULTS = ("stuck", "dark")  # what `choice` can be told to do wrong, for the cases of an answer that stops half way


def choice(state: Path, title: str, fault: str | None = None, layout: str = panes.LAYOUT_329) -> None:
    """The program `choice`: a composer below the session's last response where its transcript holds no open
    `AskUserQuestion` call; else that call's dialog (`Dialog`), drawn after each read, until it is submitted or
    cancelled. Submitted, the call's result is written with each question's answer and Claude says REPLY, or the
    session's own line (`panes.replied`); cancelled, the call is rejected as a plain No is.

    With `fault`, one of FAULTS, the pane does what no working one does, so that a sender of digits stops after
    its first: `stuck`, every digit is lost while a box is checked, so that a second box never turns; `dark`,
    from the first digit on the pane is drawn empty, the dialog standing behind it as it was left. With `layout`
    `panes.LAYOUT_346` the dialog is drawn and moved as Claude Code 2.1.346 does (the module's docstring)."""
    row = panes._row(state, title)
    asked = panes.open_call(Path(row["transcript_path"]))
    if asked is None:
        return panes.composer(panes._last_response(state, row))
    said, questions = asked
    dialog = Dialog(questions, layout=layout)
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    dark = False
    while dialog.done is None:
        panes._draw("" if dark else "\n".join([*panes._said(said), "", *dialog.lines(), RULE * dialog.width, ""]))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in panes.keys(decode(data)):
            key = _KEYS.get(key, key)
            if not (fault == "stuck" and key.isdigit() and any(dialog.checked)):
                dialog.key(key)
            dark = dark or (fault == "dark" and key.isdigit())
    if dialog.done == "cancelled":
        return panes.composer(panes._answer(state, title, panes.REJECTED + panes.REJECTED_STOP, rejected=True,
                                            reply=CANCELLED))
    answers = dialog.answers
    pairs = ", ".join(f'"{question}"="{answer}"' for question, answer in answers.items())
    said_all = any(answers.values())
    panes.composer(panes._answer(
        state, title, f"User has answered your questions: {pairs}. You can now continue with the user's answers "
                      "in mind." if said_all else NO_ANSWER,
        reply=panes.replied(title, list(answers.values()), REPLY.format(answers="; ".join(answers.values()))),
        tool_use_result={"questions": questions, "answers": answers, "annotations": {}}))


if __name__ == "__main__":
    more = sys.argv[4:]
    faults = [one for one in more if one in FAULTS]
    layouts = [one for one in more if one in panes.LAYOUTS]
    if len(sys.argv) < 4 or sys.argv[1] != "choice" or more != faults + layouts or len(faults) > 1 \
            or len(layouts) > 1:
        print(f"usage: choicepanes.py choice <state> <title> [stuck|dark] [{'|'.join(panes.LAYOUTS)}]",
              file=sys.stderr)
        raise SystemExit(2)
    choice(Path(sys.argv[2]), sys.argv[3], faults[0] if faults else None,
           layouts[0] if layouts else panes.LAYOUT_329)
