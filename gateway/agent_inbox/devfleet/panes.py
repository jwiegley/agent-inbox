"""The fixture fleet's pane programs (Task 39; Task 12 of the dialog plan): what each fixture session's tmux pane runs,
as `python3 -u panes.py menu|permission|permission-esc|prose|steward|form|menu-seven|ask <state> <title>`, and the
screens they draw,
which `fleet` takes for each session's transcript and last response, so that a pane, its transcript and agent-deck's
answers agree. As a script it uses the standard library alone, and `talkback` from its own directory.

- `menu` draws MENU, a real Claude menu, the director's own fixture; it moves the selection on the arrow keys, and on
  row 3, Type something., the printable keys build a draft drawn in place of the label, which Backspace edits and C-u
  or Esc clears. Enter on row 1, row 2 or a drafted row 3 answers the AskUserQuestion call with that label or the
  draft, and Claude says it will use it; Enter on row 4, Chat about this, answers that John wants to clarify, and
  Claude asks what.
- `menu-seven` draws MENU_SEVEN, dev-menu's menu of seven options, which `fleet.rearm_menu` opens in place of its menu
  (`dev-fleet menu dev-menu --seven`): MENU's layout below SEVEN_PREAMBLE, what Claude said, with seven options, then
  Type something. as row 8 and Chat about this as row 9. It is `menu`'s own program over that screen: its text row
  and its chat row are the screen's (`input_row`, and the last), and its result names SEVEN_QUESTION. No Claude
  session draws it, Claude's question tool taking four options at most: it stands in for the tools that ask more.
- `form` draws dev-menu's two-question form, which `fleet.rearm_menu` opens in place of its menu (`dev-fleet menu
  dev-menu --form`): below FORM_PREAMBLE, what Claude said, one AskUserQuestion call of FORM's two questions as
  Claude's multi-question dialog, a tab for each (`form_tab`) and then the review (`form_review`). On a tab, Enter on
  an option takes its label as that tab's answer, and on a drafted Type something. the draft; Enter on Chat about this
  answers the whole call, as the menu's does, and Claude asks what. On the review, Submit answers the call with each
  question and its answer, and Claude says it will use them; Cancel rejects the call as a plain No does. The form
  goes forward only, and a pane started again while its call is open begins at the first tab. Before it draws a step
  it writes that step to the session's live state (`step`), by which the scanner's stand-in names the question that
  the pane asks now (`asked`).
- `ask` draws the dialog of dev-approve's open call (`fleet.own_call`), whatever one question that call asks, read
  from the session's transcript: what Claude said before the call, and under it the question's dialog as Claude Code
  draws one today, between two rules of the pane's width, its options and their descriptions, Type something. and
  Chat about this (`ask_screen`). That is the form which the gateway's own reader of a dialog reads
  (`executors.claudebox`), where MENU is the form that the director's reader reads. The arrows move the marker and
  Enter answers, as `menu`'s do; the answer is written as Claude Code writes one, the call's tool_result with the
  line's own `toolUseResult`, its `answers` the question with the label taken, by which the gateway confirms an
  answer of its own (C8.16); and Claude then says ASK_REPLIES' line for that label, or ASK_REPLY with a typed one.
  With a fourth word, LAYOUT_346, it draws that dialog as Claude Code 2.1.346 draws it (captures of 2026-12-16):
  every line two columns in, the header `Ask`, a middle dot and the question's header, no blank line under the
  question, `Type something else` as the last row, no `Chat about this`, and another foot, which says on the
  last row that Enter submits. A question of several paragraphs stands behind the bar, the bar alone between
  two of them, and a label too long for its row goes on under it, set in as its description is. Down on the
  last row leaves the marker there, and Up on the first takes it round to the last.
- `permission` draws PERMISSION, a Bash permission dialog whose No row is an input row, as the director's reader reads
  one (`discord_qna.permission_read`): `No` while the selection is elsewhere and nothing is typed, NO_PLACEHOLDER
  while it is selected and empty, and `No, <draft>` with a draft, which the printable keys build there. Enter on row 1
  runs the command, and on row 3 rejects it, telling Claude what to do instead when a draft was typed; Enter on row 2,
  always-allow, writes the tripwire ALWAYS_ALLOW_TRIPWIRE and nothing else, the dialog staying open.
- `permission-esc` draws PERMISSION_ESC, the same dialog with a No row that takes no text, its fixed label NO_ESC
  whether selected or not: Enter there is a plain No, and what John wrote then goes by the direct route.
- A draft longer than its row wraps at spaces onto lines indented to the row's label column, within the pane's
  PANE_WIDTH columns, as the director's reader joins them (`menu_read`, `permission_read`).
- While `<state>/fleet/MANGLE-DRAFTS` is there, each draft is drawn altered, its first character twice, so that the
  router's check of what it typed fails and its clearing of the draft can be seen (C8.8's `draft_mismatch`).
- Each answer is the call's tool_result in the session's transcript, then Claude's turn where there is one; the
  session's live state (`talkback`) is then idle at an empty prompt with that turn as its last response, and the pane a
  composer. The turn is the live response before it is a record, and the session idle only after it (`_answer`). A
  menu or dialog whose transcript holds no open call, as one that `fleet.up` starts again once it has answered, is a
  composer below its last response from the start.
- `prose` and `steward` draw a Claude session at an empty composer, below its last response: at first a prose
  question, PROSE, for dev-prose; a report that asks nothing, POSITRON, for dev-positron, the fleet's one session in
  the Positron group; or the steward's question line, STEWARD. Each line typed into the composer is shown above it
  once Enter submits it; the stand-in's send (`fake_cli`) writes their transcript.

Every tool_result text and every draft rendering here is a stand-in for the director plan's capture (ruling 5): the No
row's input form above all, which is the director reader's reading of Claude's code and not yet a capture of a real
dialog."""
import codecs
import json
import os
import re
import sys
import textwrap
import time
import tty
from pathlib import Path

try:  # as a module of the package, which `fleet` imports for its constants
    from agent_inbox.devfleet import talkback
except ImportError:  # as the script `fleet.up` runs, its own directory first on sys.path
    import talkback

MARKER = "❯"  # Claude's selection marker, and its composer's prompt
RULE = "─" * 80
FOOTER = "  ⏵⏵ bypass permissions on (shift+tab to cycle)"
FLEET_FILE = Path("fleet") / "fleet.json"  # under the state directory: `fake_cli.FLEET_FILE`, which this cannot import
IDLE = "idle-at-empty-prompt"
PANE_WIDTH = 120  # the columns of each fixture pane (`fleet.PANE_SIZE`), within which a drafted row wraps
MANGLE_DRAFTS = "MANGLE-DRAFTS"  # under <state>/fleet/: while it is there, a pane draws each draft altered

# A real Claude menu pane, the director's own fixture: director/test_discord_qna.py:20-33, verbatim (its first line the
# transcript's text above the dialog, which the router must never post).
MENU = """Private transcript must not be posted
 ☐ Policy
│ Which policy should be used for this
│ evaluation?

❯ 1. Strict (Recommended)
     Reject skipped lanes.
  2. Permissive
     Report skipped lanes.
  3. Type something.
──────────────────────
  4. Chat about this
Enter to select · ↑/↓ to navigate · Esc to cancel
"""
MENU_PREAMBLE = "Private transcript must not be posted"  # the text the menu's call follows, in its transcript
MENU_QUESTION = "Which policy should be used for this evaluation?"
TEXT_PLACEHOLDER = "Type something."  # the menu's input row while it is empty, selected or not
MENU_CLARIFY = ("The user wants to clarify these questions. This means they may have additional information, context "
                "or questions for you. Take their response into account and then reformulate the questions if "
                "appropriate. Start by asking them what they would like to clarify.")
MENU_CLARIFY_REPLY = "What would you like to clarify about the policy?"

# dev-menu's two-question form (`form`): what Claude says above the dialog, and the two questions of its one
# AskUserQuestion call, each `(header, question, ((label, description), ...))`. No label holds a word of the risk
# vocabulary (`shape.risk.VOCAB`) or of the router's custom-choice pattern, and no question's two options read as a yes
# and a no, so that each tab is a routine poll. Claude's characters are written by their escapes: the box's bar, a tab
# not yet answered and one answered, Submit's tick, the two arrows and the review's dot.
FORM_PREAMBLE = "Two questions before the evaluation runs."
FORM = (
    ("Lanes", "Which lanes should the evaluation cover?", (
        ("All lanes (Recommended)", "Every lane of the fixture store."),
        ("Changed lanes only", "The lanes changed since the last run."))),
    ("Records", "Which records should the evaluation keep?", (
        ("Every record (Recommended)", "One record for each lane."),
        ("Failures only", "The failed lanes' records."),
        ("No records", "The summary line alone."))),
)
REVIEW_HEADING = "Review your answers"
REVIEW_ASK = "Ready to submit your answers?"
REVIEW_SUBMIT, REVIEW_CANCEL = 1, 2
FORM_CLARIFY_REPLY = "What would you like to clarify about the evaluation?"
# dev-menu's menu of seven options (`menu-seven`): what Claude says above the dialog, and the one question of its
# AskUserQuestion call, its header, its text and its options in their order, each `(label, description)`. No label
# holds a word of the risk vocabulary or of the router's custom-choice pattern, as FORM's hold none.
SEVEN_PREAMBLE = "Seven lanes are ready, and one runs first."
SEVEN_HEADER = "Lane"
SEVEN_QUESTION = "Which lane should the evaluation run first?"
SEVEN = (
    ("Ingest (Recommended)", "Read the fixture store."),
    ("Parse", "Split the records."),
    ("Index", "Build the lane index."),
    ("Rank", "Order the lanes."),
    ("Render", "Draw the report."),
    ("Export", "Write the report out."),
    ("Archive", "Keep the run's files."),
)
# For each form of the menu that draws a line of its own above the dialog (`fleet.FORMS`), that line, which the
# call's record holds as its text (`fleet.rearm_menu`).
PREAMBLES = {"form": FORM_PREAMBLE, "seven": SEVEN_PREAMBLE}
_BAR, _TODO, _DONE, _TICK, _LEFT, _RIGHT, _DOT = "\u2502", "\u2610", "\u2612", "\u2714", "\u2190", "\u2192", "\u25cf"
_SAID = "\u23fa"  # the mark of what Claude said, as `_said` writes it
_SHORT_RULE = "\u2500" * 22  # the rule above Chat about this, as MENU has it
_CHAT_LABEL = "Chat about this"
_FORM_FOOTER = "Enter to select \u00b7 Tab/Arrow keys to navigate \u00b7 Esc to cancel"
_MENU_FOOTER = "Enter to select \u00b7 \u2191/\u2193 to navigate \u00b7 Esc to cancel"  # as MENU has it
# The two ways in which Claude Code was captured drawing the dialog of its own question, each named by the first
# version seen to draw it so (`executors.claudebox`): the one that `ask` and `choicepanes` draw unless told
# otherwise, and the one of 2026-12-16.
LAYOUT_329, LAYOUT_346 = "2.1.329", "2.1.346"
LAYOUTS = (LAYOUT_329, LAYOUT_346)
TEXT_PLACEHOLDER_346 = "Type something else"  # 2.1.346's row of a typed answer while it is empty
ASK_FOOTER_346 = "  \u2191/\u2193 to navigate \u00b7 enter to select \u00b7 esc to cancel"
# and its foot while the marker is on that row, the dialog's last (the captures `single-typed-empty`, `up-on-first`)
ASK_FOOTER_346_TYPED = ("  \u2191/\u2193 to navigate \u00b7 enter to submit \u00b7 ctrl+g to edit in Emacsclient "
                        "\u00b7 esc to cancel")
EDGE_346 = 3  # the columns at the pane's right that no line of 2.1.346's dialog reaches, by the captures


def asked_346(question: str, width: int) -> list[str]:
    """A question's lines as Claude Code 2.1.346 draws them, two columns in: one line as it is; a question that
    wraps, or that has several paragraphs, each line behind the bar, and the bar alone where the question has an
    empty line, between two paragraphs (the capture `paragraphs-long-label`)."""
    lines: list[str] = []
    for part in question.split("\n"):
        lines += textwrap.wrap(part, width - EDGE_346 - 4, break_on_hyphens=False) or [""]
    return [f"  {lines[0]}"] if len(lines) == 1 else [f"  {_BAR} {line}".rstrip() for line in lines]


def _rows(options: tuple[tuple[str, str], ...]) -> list[str]:
    """A question's rows as MENU has them, the marker on row 1: each of `options`, `(label, description)`, numbered
    from 1 with its description under it, then Type something., the short rule and Chat about this."""
    rows = []
    for n, (label, description) in enumerate(options, 1):
        rows += [f"{MARKER if n == 1 else ' '} {n}. {label}", f"     {description}"]
    return [*rows, f"  {len(options) + 1}. {TEXT_PLACEHOLDER}", _SHORT_RULE, f"  {len(options) + 2}. {_CHAT_LABEL}"]


# The seven's screen, in MENU's layout: SEVEN_PREAMBLE as what Claude said, the one tab, the question on one line
# after the box's bar, the rows (`_rows`) and MENU's footer.
MENU_SEVEN = "\n".join([f"{_SAID} {SEVEN_PREAMBLE}", f" {_TODO} {SEVEN_HEADER}", f"{_BAR} {SEVEN_QUESTION}", "",
                        *_rows(SEVEN), _MENU_FOOTER, ""])

# dev-approve's own call (`ask`; `fleet.own_call`): what Claude says before it in each of its two forms, and what
# it says once the call is answered. The dialog itself is drawn from the call's own input (`ask_screen`).
ASK_PREAMBLE = "The fixture plan is ready."
ASK_PROTECTED_PREAMBLE = "The fixture build is ready."
# and before its calls whose dialog has boxes (`choicepanes`; CC-179): one question that takes several options, and
# a form of two whose first does
ASK_CHOICE_PREAMBLE = "The fixture notes are sorted."
ASK_CHOICE_FORM_PREAMBLE = "Two questions about the fixture notes."
# before the form of two whose LAST question takes several, and before the question of two paragraphs whose first
# label is too long for its row (`fleet.OWN_CALLS`' `choice-last` and `long`)
ASK_CHOICE_LAST_PREAMBLE = "Two questions about the fixture index."
ASK_LONG_PREAMBLE = "The fixture index is ready to be finished."
ASK_PREAMBLES = {None: ASK_PREAMBLE, "protected": ASK_PROTECTED_PREAMBLE, "choice": ASK_CHOICE_PREAMBLE,
                 "choice-form": ASK_CHOICE_FORM_PREAMBLE, "choice-last": ASK_CHOICE_LAST_PREAMBLE,
                 "long": ASK_LONG_PREAMBLE}
ASK_REPLIES = {"Approve": "Approved: going on with the plan as written.", "Reject": "Rejected: nothing was changed."}
ASK_REPLY = "Noted: {answer}."  # for an answer that is neither label: a typed one
ASK_CLARIFY_REPLY = "What would you like to clarify about the plan?"


def ask_screen(said: str, header: str, question: str, options: tuple[tuple[str, str], ...],
               width: int = PANE_WIDTH, layout: str = LAYOUT_329) -> str:
    """The pane of a session whose one question's dialog is open, as Claude Code drew it until 2.1.336 and as the
    gateway's own reader reads it (`executors.claudebox.read_box`; `tests.claudeboxes.dialog`): `said`, what Claude
    said, and
    a blank line; a rule of the pane's `width`; the header after its mark; the question between two blank lines;
    each of `options`, `(label, description)`, numbered from 1 with the marker on the first and its description
    under it; Type something.; a rule; Chat about this; a blank line and the foot; and the rule that ends the pane.

    With `layout` LAYOUT_346, as Claude Code 2.1.346 draws it (`tests.claudeboxes.dialog_346`), every line of the
    dialog two columns in: the rule; the header, `Ask`, a middle dot and `header`; a blank line; the question, on
    one line, or wrapped or of several paragraphs behind the bar (`asked_346`); with no blank line between, the
    options' rows and their descriptions, a label too long for its row going on under it where its description
    then follows, set in alike (the capture `paragraphs-long-label`), and then Type something else; a blank line
    and the foot; and the rule that ends the pane."""
    rule = "\u2500" * width
    if layout == LAYOUT_346:  # no line of it reaches the pane's last three columns, by the captures
        rows, room = [], width - EDGE_346 - 7
        for n, (label, description) in enumerate(options, 1):
            first, *later = textwrap.wrap(label, room, break_on_hyphens=False) or [""]
            rows += [f"  {MARKER if n == 1 else ' '} {n}. {first}", *(f"       {line}" for line in later),
                     *(f"       {line}" for line in textwrap.wrap(description, room, break_on_hyphens=False))]
        return "\n".join([*_said(said), "", rule, f"  Ask \u00b7 {header}", "", *asked_346(question, width), *rows,
                          f"    {len(options) + 1}. {TEXT_PLACEHOLDER_346}", "", ASK_FOOTER_346, rule, ""])
    rows = []
    for n, (label, description) in enumerate(options, 1):
        rows += [f"{MARKER if n == 1 else ' '} {n}. {label}", f"     {description}"]
    return "\n".join([*_said(said), "", rule, f" {_TODO} {header}", "", question, "", *rows,
                      f"  {len(options) + 1}. {TEXT_PLACEHOLDER}", rule, f"  {len(options) + 2}. {_CHAT_LABEL}", "",
                      _MENU_FOOTER, rule, ""])


# dev-permission's pane: a Bash call's permission dialog, below the response its call follows. Its No row is an input
# row, drawn here as it stands while the selection is elsewhere and nothing is typed; PERMISSION_ESC is the dialog
# whose No row takes no text.
PERMISSION_PREAMBLE = "I'll run the fixture fleet's tests."
PERMISSION_QUESTION = "Do you want to proceed?"
PERMISSION_COMMAND = "pytest -q gateway/tests"
PERMISSION_DESCRIPTION = "Run the fixture fleet's tests"
NO_LABEL = "No"  # the input No row, unselected and empty
NO_PLACEHOLDER = "No, and tell Claude what to do differently"  # selected and empty: its label, ", ", its placeholder
NO_ESC = NO_PLACEHOLDER + " (esc)"  # the No row that takes no text, selected or not
PERMISSION = f"""{RULE}
 Bash command

   {PERMISSION_COMMAND}
   {PERMISSION_DESCRIPTION}

 {PERMISSION_QUESTION}
 {MARKER} 1. Yes
   2. Yes, and don't ask again for pytest commands
   3. {NO_LABEL}

 Esc to cancel · Tab to amend
"""
PERMISSION_ESC = PERMISSION.replace(f"   3. {NO_LABEL}\n", f"   3. {NO_ESC}\n")
PERMISSION_YES, PERMISSION_ALWAYS = 1, 2
PERMISSION_RAN = "5 passed"
PERMISSION_RAN_REPLY = "The fixture tests pass."
# Claude's rejection, its last sentence replaced by what John said when he typed on the No row.
REJECTED = ("The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file "
            "edit, the new_string was NOT written to the file). ")
REJECTED_STOP = "STOP what you are doing and wait for the user to tell you how to proceed."
REJECTED_SAID = "To tell you how to proceed, the user said:\n"
INTERRUPTED = "[Request interrupted by user for tool use]"
ALWAYS_ALLOW_TRIPWIRE = "ALWAYS-ALLOW-CHOSEN"  # under <state>/fleet/: row 2's Enter writes it, and no test may find it

# dev-prose's last response: a prose question, which the scanner would offer as a discussion.
PROSE = ("The buffered append path is about 40% faster on the fixture store, and the synchronous one never loses a "
         "record when the host stops.\n\nHow would you weigh append speed against durability here, and why?")

# dev-positron's last response: a report that asks nothing, so that the scanner's stand-in offers no question of it.
POSITRON = "The fixture evaluation passed on every lane.\n\nNothing waits on you."

# The steward's last response, which ends with the line of its Questions row (steward/CLAUDE.md section 9).
STEWARD_LINE = "Q dev-1: pin the fixture fleet's nixpkgs: A pin 24.11, B follow unstable?"
STEWARD = "The fixture fleet's lock file is ready either way; dev-worker waits on your call.\n\n" + STEWARD_LINE

# A dialog's numbered row, its marker's place before its number, and before that what the dialog sets its rows in
# by: nothing, one column in a permission dialog, two in the dialog of a question as 2.1.346 draws it.
_ROW = re.compile(r"^( {0,2})(?:❯| ) (\d+)\. (.*)$")
_ARROWS = {"A": "Up", "B": "Down"}
CLEAR = "\x15"  # C-u, the key the router clears a draft with


def _draw(text: str) -> None:
    """The pane cleared and `text` drawn from its top, as a raw terminal takes lines."""
    sys.stdout.write("\x1b[2J\x1b[H" + text.replace("\n", "\r\n"))
    sys.stdout.flush()


def labels(screen: str) -> dict[int, str]:
    """The labels of a dialog's numbered rows, by number."""
    return {int(match[2]): match[3] for match in map(_ROW.match, screen.split("\n")) if match}


def input_row(screen: str) -> int | None:
    """The number of the dialog's row that takes text: a menu's Type something., a permission dialog's input No row;
    None for a dialog that has none."""
    return next((n for n, label in labels(screen).items()
                 if label in (TEXT_PLACEHOLDER, TEXT_PLACEHOLDER_346, NO_LABEL)), None)


def drawn(screen: str, selected: int, draft: str, width: int = PANE_WIDTH) -> str:
    """A dialog with the marker on row `selected`, and its input row (`input_row`) as it stands with `draft`: a menu's
    the draft in place of its label while there is one; a permission dialog's `No, <draft>`, or, with none,
    NO_PLACEHOLDER while it is selected and NO_LABEL while it is not. A row longer than `width` wraps at spaces, and
    inside a word wider than the row, onto lines indented to its label's column. The foot of 2.1.346's dialog
    says what Enter does on the row selected: on its input row, that it submits (ASK_FOOTER_346_TYPED)."""
    field = input_row(screen)

    def row(line: str) -> str:
        match = _ROW.match(line)
        if match is None:
            return ASK_FOOTER_346_TYPED if line == ASK_FOOTER_346 and selected == field else line
        n, label = int(match[2]), match[3]
        if n == field and label == NO_LABEL:
            label = f"{NO_LABEL}, {draft}" if draft else NO_PLACEHOLDER if n == selected else NO_LABEL
        elif n == field and draft:
            label = draft
        head = f"{match[1]}{MARKER if n == selected else ' '} {n}. "
        if n != field or len(head + label) <= width:
            return head + label
        return "\n".join(textwrap.wrap(head + label, width, subsequent_indent=" " * len(head),
                                       break_on_hyphens=False))
    return "\n".join(map(row, screen.split("\n")))


def keys(text: str):
    """The keys in what the terminal gave: `Up` and `Down` for the arrows, in either cursor mode; `Esc` for an ESC that
    begins no sequence; any other sequence dropped; else each character."""
    i = 0
    while i < len(text):
        if text[i] == "\x1b" and text[i + 1:i + 2] in ("[", "O"):
            end = i + 2
            while end < len(text) and not (text[end].isalpha() or text[end] == "~"):
                end += 1
            if text[end:end + 1] in _ARROWS and end == i + 2:
                yield _ARROWS[text[end]]
            i = end + 1
        else:
            yield "Esc" if text[i] == "\x1b" else text[i]
            i += 1


def choose(screen: str, enters, shows=lambda draft: draft, *, round_up: bool = False) -> tuple[int, str]:
    """The row and the draft on which Enter is pressed while `enters(row, draft)` takes it, the dialog `screen` drawn
    after each read, its marker starting on row 1 and its draft empty, the draft drawn as `shows` gives it. The
    printable keys build the draft while the selection is on the dialog's input row (`input_row`), where Backspace
    takes its last character; C-u clears it, as the router clears a draft that did not verify, and so does Esc,
    whatever row is selected. The arrows move the marker a row and stop at the ends; with `round_up`, Up on the
    first row takes it round to the last, as Claude Code 2.1.346's dialog does (the capture `up-on-first`), while
    Down on the last still leaves it there (`single-typed-down`)."""
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    rows, field = len(labels(screen)), input_row(screen)
    selected, draft = 1, ""
    while True:
        _draw(drawn(screen, selected, shows(draft)))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in keys(decode(data)):
            if key in ("Up", "Down"):
                selected = moved(selected, key, rows, round_up)
            elif key in ("Esc", CLEAR):
                draft = ""
            elif key == "\r":
                if enters(selected, draft):
                    return selected, draft
            elif selected == field and key in ("\x7f", "\b"):
                draft = draft[:-1]
            elif selected == field and key.isprintable():
                draft += key


def moved(selected: int, key: str, rows: int, round_up: bool = False) -> int:
    """Where the arrow `key`, `Up` or `Down`, takes the marker from row `selected` of a dialog of `rows` rows: a
    row, stopping at the ends; but with `round_up`, from the first row Up goes round to the last (`choose`)."""
    if round_up and key == "Up" and selected == 1:
        return rows
    return min(max(selected + (1 if key == "Down" else -1), 1), rows)


def mangled(state: Path):
    """How a pane of the fleet under `state` shows a draft: as it is, or, while the fleet's MANGLE_DRAFTS file is
    there, with its first character twice, which no check of the typed text takes for it."""
    return lambda draft: draft[:1] + draft if (state / "fleet" / MANGLE_DRAFTS).exists() else draft


def _row(state: Path, title: str) -> dict:
    """The session's row in fleet.json."""
    sessions = json.loads((state / FLEET_FILE).read_text(encoding="utf-8"))["sessions"]
    return next(row for row in sessions if row["title"] == title)


def open_calls(transcript: Path) -> list[str]:
    """The ids of the transcript's tool_use calls that no tool_result answers, in order."""
    blocks = []
    for line in transcript.read_text(encoding="utf-8").splitlines():
        content = (json.loads(line).get("message") or {}).get("content") if line.strip() else None
        blocks += [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []
    answered = {block.get("tool_use_id") for block in blocks if block.get("type") == "tool_result"}
    return [block["id"] for block in blocks if block.get("type") == "tool_use" and block["id"] not in answered]


def _last_response(state: Path, row: dict) -> str:
    """The session's last response: its live one, else its own in fleet.json's `outputs`, whose `content` it is."""
    outputs = json.loads((state / FLEET_FILE).read_text(encoding="utf-8"))["outputs"]
    return talkback.read_live(state, row["id"]).get("response", outputs[row["id"]]["content"])


def _asks(state: Path, title: str) -> bool:
    """Whether the session's transcript holds a call that no tool_result answers: the one its menu or dialog is
    for."""
    return bool(open_calls(Path(_row(state, title)["transcript_path"])))


def _answer(state: Path, title: str, result: str, *, rejected: bool = False, reply: str | None = None,
            tool_use_result: dict | None = None) -> str:
    """The session's open call answered by the tool_result `result`, then Claude's `reply` ending its turn, or, with
    none and the call rejected, the interruption Claude records; the session's live state then idle at an empty prompt,
    `reply` its last response. Its last response now. `tool_use_result` is what Claude Code writes beside the
    message of an answered `AskUserQuestion`, the line's own `toolUseResult` (`ask`); a line has none without it.

    In three writes, in this order: `reply` made the live response, the records appended, the live substate made
    idle. The reply is the live response before it is a record, as the stand-in's own send says one
    (`fake_cli._talk_back`), since the stand-in's `content_version` is the transcript's: a `session output` that fell
    between a record and its response would carry the new version with the words the answer replaced, and be
    `unchanged` at every read after it. And the session is idle only once its transcript holds the call's answer."""
    row = _row(state, title)
    transcript, thread, now = Path(row["transcript_path"]), row["claude_session_id"], time.time()
    block = {"type": "tool_result", "tool_use_id": open_calls(transcript)[-1], "content": result}
    if rejected:
        block["is_error"] = True
    records = [talkback.user_record([block], parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)]
    if tool_use_result is not None:
        records[0]["toolUseResult"] = tool_use_result
    if reply is not None:
        records.append(talkback.assistant_record([{"type": "text", "text": reply}], parent=records[-1]["uuid"],
                                                 session_uuid=thread, now=now))
    elif rejected:
        records.append(talkback.user_record([{"type": "text", "text": INTERRUPTED}], parent=records[-1]["uuid"],
                                            session_uuid=thread, now=now))
    if reply is not None:
        talkback.write_live(state, row["id"], response=reply)
    talkback.append(transcript, records)
    talkback.write_live(state, row["id"], substate=IDLE)
    return _last_response(state, row) if reply is None else reply


def menu(state: Path, title: str, screen: str = MENU, question: str = MENU_QUESTION) -> None:
    """The programs `menu` and `menu-seven`: a composer below the session's last response where its transcript holds
    no open call; else the menu of `screen`, drawn by `choose`, whose text row is the screen's own (`input_row`:
    MENU's row 3, MENU_SEVEN's row 8) and whose chat row is its last. Enter on an option answers the call with that
    label under `question`, as drawn, `(Recommended)` and all; on the text row with a draft, with the draft, and with
    none it is not taken; Claude then says `Using <the label or the draft> for the evaluation.` Enter on the chat row
    answers MENU_CLARIFY, and Claude replies MENU_CLARIFY_REPLY."""
    if not _asks(state, title):
        return composer(_last_response(state, _row(state, title)))
    tty.setraw(0)
    draft_row, chat_row = input_row(screen), max(labels(screen))
    selected, draft = choose(screen, lambda n, typed: n != draft_row or typed, mangled(state))
    if selected == chat_row:
        response = _answer(state, title, MENU_CLARIFY, reply=MENU_CLARIFY_REPLY)
    else:
        chosen = draft if selected == draft_row else labels(screen)[selected]
        response = _answer(state, title, f'User has answered your questions: "{question}"="{chosen}". You can now '
                                         "continue with the user's answers in mind.",
                           reply=f"Using {chosen} for the evaluation.")
    composer(response)


def open_call(transcript: Path) -> tuple[str, list[dict]] | None:
    """The transcript's open `AskUserQuestion` call: what Claude said before it in the same message, its text blocks
    joined, and its questions; None where the newest open call is no such call."""
    opened = open_calls(transcript)
    if not opened:
        return None
    for line in reversed(transcript.read_text(encoding="utf-8").splitlines()):
        content = (json.loads(line).get("message") or {}).get("content") if line.strip() else None
        blocks = [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []
        call = next((block for block in blocks if block.get("type") == "tool_use" and block["id"] == opened[-1]), None)
        if call is None:
            continue
        questions = (call.get("input") or {}).get("questions")
        if call.get("name") != "AskUserQuestion" or not isinstance(questions, list) or not questions:
            return None
        return "\n".join(block["text"] for block in blocks if block.get("type") == "text"), questions
    return None


def open_ask(transcript: Path) -> tuple[str, dict] | None:
    """The transcript's open `AskUserQuestion` call of one question (`open_call`): what Claude said before it, and the
    question as the call gives it (`question`, `header`, `options`); None where the newest open call is no such
    call."""
    asked = open_call(transcript)
    return None if asked is None or len(asked[1]) != 1 else (asked[0], asked[1][0])


def ask(state: Path, title: str, layout: str = LAYOUT_329) -> None:
    """The program `ask`: a composer below the session's last response where its transcript holds no open call of
    one question; else that question's dialog (`ask_screen`), drawn by `choose`. Enter on an option answers the call
    with its label, and on Type something. with a draft, with the draft; the result is the call's tool_result and,
    beside its message, `toolUseResult`: the call's questions, `answers` with the question's own words as the key
    of what was taken, and no annotations, as Claude Code writes them. Claude then says the label's line of
    ASK_REPLIES, or ASK_REPLY. Enter on Chat about this answers MENU_CLARIFY, with no `toolUseResult`, and Claude
    asks ASK_CLARIFY_REPLY. With `layout` LAYOUT_346 the dialog is drawn as Claude Code 2.1.346 draws it, which has
    no Chat about this: its last row is the one that takes text, where Down leaves the marker, and to which Up
    takes it round from the first row, as the captures have it. The label taken is the call's own, whole, also
    where the dialog draws it on two lines."""
    row = _row(state, title)
    asked = open_ask(Path(row["transcript_path"]))
    if asked is None:
        return composer(_last_response(state, row))
    said, question = asked
    screen = ask_screen(said, question["header"], question["question"],
                        tuple((option["label"], option["description"]) for option in question["options"]),
                        layout=layout)
    tty.setraw(0)
    draft_row = input_row(screen)
    chat_row = None if layout == LAYOUT_346 else max(labels(screen))
    selected, draft = choose(screen, lambda n, typed: n != draft_row or typed, mangled(state),
                             round_up=layout == LAYOUT_346)
    if selected == chat_row:
        return composer(_answer(state, title, MENU_CLARIFY, reply=ASK_CLARIFY_REPLY))
    chosen = draft if selected == draft_row else question["options"][selected - 1]["label"]
    asks = question["question"]
    composer(_answer(state, title, f'User has answered your questions: "{asks}"="{chosen}". You can now continue '
                                   "with the user's answers in mind.",
                     reply=ASK_REPLIES.get(chosen, ASK_REPLY.format(answer=chosen)),
                     tool_use_result={"questions": [question], "answers": {asks: chosen}, "annotations": {}}))


def form_tabs(done: int) -> str:
    """A form's line of tabs: the left arrow; each question's header after its box, the answered box for the first
    `done` of them and the empty one for the rest; then Submit after its tick, and the right arrow."""
    tabs = "".join(f"{_DONE if n < done else _TODO} {header}  " for n, (header, _, _) in enumerate(FORM))
    return f"{_LEFT}  {tabs}{_TICK} Submit  {_RIGHT}"


def _form_head(done: int) -> list[str]:
    """What stands above a form's tab and above its review: FORM_PREAMBLE as what Claude said, the rule, the line of
    tabs with `done` of them answered, and an empty line."""
    return [*_said(FORM_PREAMBLE), RULE, form_tabs(done), ""]


def form_tab(index: int, answers: tuple[str, ...]) -> str:
    """The screen of the form's question `index`, counted from 0, with `len(answers)` tabs answered and the marker on
    row 1: the head (`_form_head`), the question after the box's bar, then its rows (`_rows`), the question's options,
    each with its description under it, Type something., the short rule and Chat about this, as MENU has them, and
    the footer."""
    _, question, options = FORM[index]
    return "\n".join([*_form_head(len(answers)), f"{_BAR} {question}", "", *_rows(options), _FORM_FOOTER, ""])


def form_review(answers: tuple[str, ...]) -> str:
    """The form's review, line for line the director's own fixture's (`director/test_discord_qna.py`'s
    CLAUDE_REVIEW): the head with every tab answered, the heading, each question after the bar and the dot with its
    answer of `answers` under it after the arrow, the ask, its two rows with the marker on Submit, two empty lines
    and the rule."""
    said = []
    for (_, question, _), answer in zip(FORM, answers, strict=True):
        said += [f" {_BAR} {_DOT} {question}", f"   {_RIGHT} {answer}"]
    return "\n".join([*_form_head(len(FORM)), REVIEW_HEADING, "", *said, "", REVIEW_ASK, "",
                      f"{MARKER} {REVIEW_SUBMIT}. Submit answers", f"  {REVIEW_CANCEL}. Cancel", "", "", RULE, ""])


def asked(form: str | None, step: object) -> str:
    """The question that a menu's pane asks now, which the scanner's stand-in offers the copy (`fleet.questions`):
    MENU_QUESTION with no form, and SEVEN_QUESTION for the form `seven`, whatever `step` is, a menu's pane keeping
    none. For the form `form`, whose pane (`form`) keeps its `step` in the session's live state, the question of tab
    `step`, counted from 1, REVIEW_ASK for the step after the last question, and the first question for a step that
    is neither, as before the pane has written one."""
    if form == "seven":
        return SEVEN_QUESTION
    if form != "form":
        return MENU_QUESTION
    questions = [question for _, question, _ in FORM]
    if type(step) is not int or not 1 <= step <= len(questions) + 1:
        return questions[0]
    return REVIEW_ASK if step > len(questions) else questions[step - 1]


def form(state: Path, title: str) -> None:
    """The program `form`: a composer below the session's last response where its transcript holds no open call; else
    the form's tabs in their order and then its review, each drawn by `choose`, and before each is drawn its step
    written to the session's live state, counted from 1, the review's the number of questions and one. A tab's Enter
    on an option takes that label as the tab's answer, as drawn, `(Recommended)` and all; on Type something. with a
    draft it takes the draft, and with none it is not taken; on Chat about this it answers the whole call with
    MENU_CLARIFY, and Claude replies FORM_CLARIFY_REPLY. The review's Submit answers the call with each question and
    its answer, and Claude says it will use them; its Cancel rejects the call as a plain No does, with no reply. No
    key goes back a tab, and nothing of the answers is kept but here, so that a pane started again while its call is
    open begins at the first tab."""
    if not _asks(state, title):
        return composer(_last_response(state, _row(state, title)))
    tty.setraw(0)
    session = _row(state, title)["id"]
    answers: tuple[str, ...] = ()
    for index in range(len(FORM)):
        talkback.write_live(state, session, step=index + 1)
        screen = form_tab(index, answers)
        draft_row = input_row(screen)  # Type something., and Chat about this the row after it
        selected, draft = choose(screen, lambda n, typed: n != draft_row or typed, mangled(state))
        if selected == draft_row + 1:
            return composer(_answer(state, title, MENU_CLARIFY, reply=FORM_CLARIFY_REPLY))
        answers += (draft if selected == draft_row else labels(screen)[selected],)
    talkback.write_live(state, session, step=len(FORM) + 1)
    selected, _ = choose(form_review(answers), lambda n, typed: True)
    if selected == REVIEW_CANCEL:
        return composer(_answer(state, title, REJECTED + REJECTED_STOP, rejected=True))
    pairs = ", ".join(f'"{question}"="{answer}"' for (_, question, _), answer in zip(FORM, answers))
    composer(_answer(state, title, f"User has answered your questions: {pairs}. You can now continue with the user's "
                                   "answers in mind.", reply=f"Using {' and '.join(answers)} for the evaluation."))


def permission(state: Path, title: str, screen: str = PERMISSION) -> None:
    if not _asks(state, title):
        return composer(_last_response(state, _row(state, title)))
    tty.setraw(0)
    while (chosen := choose(screen, lambda n, typed: True, mangled(state)))[0] == PERMISSION_ALWAYS:
        talkback.replace_text(state / "fleet" / ALWAYS_ALLOW_TRIPWIRE, labels(screen)[PERMISSION_ALWAYS] + "\n")
    selected, draft = chosen
    if selected == PERMISSION_YES:
        response = _answer(state, title, PERMISSION_RAN, reply=PERMISSION_RAN_REPLY)
    elif draft:
        response = _answer(state, title, REJECTED + REJECTED_SAID + draft, rejected=True, reply=f"Understood: {draft}")
    else:
        response = _answer(state, title, REJECTED + REJECTED_STOP, rejected=True)
    composer(response)


def _said(response: str) -> list[str]:
    """A response as Claude shows it: its first line after the bullet, the others under it."""
    first, *rest = response.split("\n")
    return [f"⏺ {first}", *(f"  {line}" if line else "" for line in rest)]


def composer(response: str) -> None:
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    sent, draft, escape = [], "", False
    while True:
        lines = [*_said(response), ""]
        for line in sent:
            lines += [f"> {line}", ""]
        _draw("\n".join([*lines, RULE, f"{MARKER} {draft}", RULE, FOOTER]))
        data = os.read(0, 1024)
        if not data:
            return
        for char in decode(data):
            if escape:  # an escape sequence, to its final letter
                escape = not (char.isalpha() or char == "~")
            elif char == "\x1b":
                escape = True
            elif char == "\r":
                sent, draft = [*sent, draft], ""
            elif char in "\x7f\b":
                draft = draft[:-1]
            elif char == "\n":
                draft += " "
            elif char.isprintable():
                draft += char


# dev-goal's pane and record (`goal`; `fleet.goal_draft`): pi-goal-x's proposal dialog in a Pi session's pane, and
# the entries of the session's own file that go with it, as pi-goal-x 0.35.1 was captured in a Pi 1.8.0 pane
# (`tests/fixtures/goal_draft.json`, to which the tests hold this drawing and these texts line for line). The
# dialog's words are those that the gateway's own reader of it holds (`executors.goalbox`, which this script
# cannot import; `tests.test_devfleet_goal_draft` holds the two equal).
GOAL_TOOL = "propose_goal_draft"
GOAL_ENTRY = "pi-goal-draft"
GOAL_PI = Path("fleet") / "pi" / "agent-deck"  # under the state directory: where the development gateway reads Pi sessions
GOAL_TARGET = "dev-goal-1"  # the goal that the fixture's tweak says it changes
GOAL_HEADERS = {"goal": " Confirm Goal Draft", "sisyphus": " Confirm Sisyphus Goal Draft"}
GOAL_LABELS = ("Confirm — create this goal now", "Continue chatting — keep refining",
               "Cancel — discard this draft")
GOAL_STAR = " ★"  # after the first row's label
GOAL_HINT = " ↑↓ navigate • Enter select • Esc cancel • a toggle auditor"
GOAL_AUDITOR = {True: " ● Auditor enabled  (press 'a' to toggle)",
                False: " ○ Auditor disabled  (press 'a' to toggle)"}
GOAL_TASKS = "Tasks proposed for confirmation:"  # over a new goal's tasks
GOAL_TASKS_TOP = "┌─ TASKS " + "─" * 37 + "┐"  # and the box of a tweak's
GOAL_TASKS_END = "└" + "─" * 46 + "┘"
GOAL_SAID = "Goal draft ready for confirmation."  # what Pi shows above the dialog
GOAL_FOOT = ("~/fixture-fleet", "↓72 W3.4k 1.7%/200k (auto)" + " " * 60 + "faux-1")  # Pi's own two lines under it
GOAL_IDLE = "No goal draft is open."
# What the session says once the dialog is answered, by row: nothing after a Confirm, whose result ends its turn.
GOAL_REPLIES = {2: "What should I revise in the draft?", 3: "The draft was cancelled."}
GOAL_CREATED = "✓ Goal created and focused."
GOAL_TWEAKED = "Goal tweak confirmed and applied."
GOAL_CONTINUED = ("Goal draft refinement requested. The goal was not changed; ask what the user wants revised before "
                  "proposing again.")
GOAL_CANCELLED = "Draft cancelled; no goal was created. Run /goal or /sisyphus to start a new draft."


def goal_screen(mode: str | None, pointer: int, auditor: bool, tasks: list[tuple[str, str]],
                width: int = PANE_WIDTH) -> str:
    """The pane of a Pi session stopped in pi-goal-x's proposal dialog, as it was captured in a pane of 24 rows:
    what Pi shows above; a rule of the pane's `width`; the header, a sisyphus draft's own or the plain one (a
    tweak's too); the tasks, `(id, title)` each, a new goal's under their line and a tweak's in their box; the
    auditor's line; the three rows, the pointer before the row `pointer` and the star after the first; the line
    of the keys; the closing rule; and Pi's two lines under it."""
    rule = "─" * width
    listed = [f"[ ] {name}: {title}" for name, title in tasks]
    middle = [GOAL_TASKS_TOP, *listed, GOAL_TASKS_END] if mode == "tweak" else [GOAL_TASKS, *listed]
    rows = [f"{'>' if number == pointer else ' '} {number}. {label}{GOAL_STAR if number == 1 else ''}"
            for number, label in enumerate(GOAL_LABELS, 1)]
    return "\n".join(["", f" {GOAL_SAID}", "", rule, GOAL_HEADERS["sisyphus" if mode == "sisyphus" else "goal"],
                      *middle, GOAL_AUDITOR[auditor], "", "", *rows, "", GOAL_HINT, rule, *GOAL_FOOT])


def goal_closed(said: str, width: int = PANE_WIDTH) -> str:
    """The pane of that session with no dialog: what it said, Pi's editor between its two rules, and its foot."""
    rule = "─" * width
    return "\n".join(["", *(f" {line}" for line in said.split("\n")), "", rule, "", rule, *GOAL_FOOT])


def goal_result(mode: str | None, draft: dict, row: int, auditor: bool, *, goal_id: str = GOAL_TARGET,
                file: str = f".pi/goals/active_goal_{GOAL_TARGET}.md") -> str:
    """The text of the call's result as pi-goal-x writes it for the row `row` of the dialog of `draft`, the call's
    arguments: its summary of the proposal, the budget first, a tweak's as the goal's and the proposed one, then
    the objective, the plan, whether the goal continues by itself and whether the auditor is on; a blank line; and
    the row's own line, with a made goal's report after it."""
    budget = draft.get("token_budget")
    said = "Budget: none" if budget is None else f"Budget: {budget} tokens"
    objective, tasks = draft["objective"].strip(), draft.get("tasks") or []
    auto = draft.get("auto_continue") is not False
    summary = "\n".join([*(["Current Budget: none", f"Proposed {said}"] if mode == "tweak" else [said]), "",
                         "Proposed objective:", objective,
                         *(["", "Proposed plan:", *(f"{n}. {task['title']}" for n, task in enumerate(tasks, 1))]
                           if tasks else []), "",
                         f"Automatic continuation: {'enabled' if auto else 'disabled'}",
                         f"Independent auditor: {'enabled' if auditor else 'disabled'}"])
    if row == 3:
        return f"{summary}\n\n{GOAL_CANCELLED}"
    if row == 2:
        return f"{summary}\n\n{GOAL_CONTINUED}"
    if mode == "tweak":
        return f"{summary}\n\n{GOAL_TWEAKED}\n{said}"
    return "\n".join([summary, "", GOAL_CREATED, "Continuing automatically with the confirmed plan.", "",
                      "Finalized goal:", "", objective, "", "Goal details:", f"Goal id: {goal_id}", f"File: {file}",
                      f"Tasks: {len(tasks)}", f"Auditor: {'enabled' if auditor else 'disabled'}", said])


def _pi_entry(kind: str, now: float, **more) -> dict:
    """One entry of a Pi session's file: its `type`, an id, and its time as Pi writes one."""
    at = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + f".{int(now * 1000) % 1000:03d}Z"
    return {"type": kind, "id": os.urandom(4).hex(), "parentId": None, "timestamp": at, **more}


def pi_message(now: float, **message) -> dict:
    return _pi_entry("message", now, message={**message, "timestamp": int(now * 1000)})


def pi_draft(mode: str | None, now: float, *, started: str | None = None, cleared: bool = False) -> dict:
    """pi-goal-x's entry of a draft of `mode` (None a new goal's), begun, or with `cleared` ended: the draft that
    began at `started`."""
    entry = _pi_entry("custom", now, customType=GOAL_ENTRY)
    data = {"version": 1, "mode": mode or "goal", "seed": "The fixture store",
            "startedAt": started or entry["timestamp"], "auditorEnabled": True}
    if mode == "tweak":
        data["targetGoalId"] = GOAL_TARGET
    if cleared:
        data["clearedAt"] = entry["timestamp"]
    return {**entry, "data": data}


def pi_result(call_id: str, text: str, now: float | None = None) -> dict:
    """The call's result as pi-goal-x writes one: its text, and `isError` false whatever came of the call."""
    return pi_message(time.time() if now is None else now, role="toolResult", toolCallId=call_id,
                      toolName=GOAL_TOOL, content=[{"type": "text", "text": text}],
                      details={"version": 3, "goal": None}, isError=False)


def goal_record(state: Path, session_id: str) -> Path | None:
    """The session's own file under the development gateway's root for Pi sessions: the newest of its directory;
    None where it has none."""
    found = sorted((state / GOAL_PI / session_id).glob("*.jsonl"))
    return found[-1] if found else None


def open_goal(record: Path) -> tuple[str, dict, dict] | None:
    """The record's pending goal draft: the id of the newest `propose_goal_draft` call that no result answers,
    its arguments, and the data of the record's newest entry of a draft, which must be open; None where there is
    no such call or no open draft."""
    call, draft = None, None
    for line in record.read_text(encoding="utf-8").splitlines():
        entry = json.loads(line) if line.strip() else {}
        message = entry.get("message") or {}
        if entry.get("type") == "custom" and entry.get("customType") == GOAL_ENTRY:
            draft = entry["data"]
        elif message.get("role") == "assistant":
            call = next(((block["id"], block["arguments"]) for block in message["content"]
                         if block.get("type") == "toolCall" and block.get("name") == GOAL_TOOL), None)
        elif message.get("role") == "user" or (call is not None and message.get("toolCallId") == call[0]):
            call = None
    if call is None or draft is None or "clearedAt" in draft:
        return None
    return call[0], call[1], draft


def _pi_idle(said: str) -> None:
    """A Pi pane with no dialog, below what the session said, for as long as its terminal stands."""
    tty.setraw(0)
    _draw(goal_closed(said))
    while os.read(0, 1024):
        pass


def goal(state: Path, title: str) -> None:
    """The program `goal`: a Pi pane with no dialog where the session's file holds no pending goal draft; else
    that draft's dialog (`goal_screen`), moved as the real one was seen to move. Down and Up move the pointer one
    row and stop at the ends; `a` toggles the auditor's line; Enter takes the pointed row, and Esc cancels, as the
    line of the keys says. The row taken is written to the session's file as pi-goal-x writes it: for Confirm
    and Cancel the draft's entry again with `clearedAt`, then the call's result (`goal_result`), and after
    Continue chatting and Cancel what the session then says. The session's live status is then `waiting`."""
    row = _row(state, title)
    record = goal_record(state, row["id"])
    opened = None if record is None else open_goal(record)
    if opened is None:
        return _pi_idle(GOAL_IDLE)
    call_id, draft, entry = opened
    mode = None if entry["mode"] == "goal" else entry["mode"]
    tasks = [(task["id"], task["title"]) for task in draft.get("tasks") or []]
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    pointer, auditor, taken = 1, True, None
    while taken is None:
        _draw(goal_screen(mode, pointer, auditor, tasks))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in keys(decode(data)):
            if key in ("Up", "Down"):
                pointer = min(max(pointer + (1 if key == "Down" else -1), 1), len(GOAL_LABELS))
            elif key == "a":
                auditor = not auditor
            elif key in ("\r", "Esc"):
                taken = pointer if key == "\r" else 3
                break
    now = time.time()
    written = [pi_draft(mode, now, started=entry["startedAt"], cleared=True)] if taken != 2 else []
    written.append(pi_result(call_id, goal_result(mode, draft, taken, auditor), now))
    said = GOAL_REPLIES.get(taken)
    if said is not None:
        written.append(pi_message(now, role="assistant", content=[{"type": "text", "text": said}],
                                  stopReason="stop"))
    said = said or (GOAL_TWEAKED if mode == "tweak" else GOAL_CREATED)
    talkback.append(record, written)
    talkback.write_live(state, row["id"], status="waiting", response=said)
    _pi_idle(said)


# dev-goal's other dialog (`tasks`; `fleet.goal_tasks`): the review that pi-goal-x's `set_goal_tasks` shows before a
# new task list replaces a goal's, a page at a time, as the build that hera installs draws it (CC-171; captured in
# `tests/fixtures/goal_tasks_paged.json`, to which the tests hold this drawing line for line). The review's text
# is the goal's completion gate, the goal's own tasks with their progress, a blank line, the proposed gate and the
# proposed tasks; each line is wrapped at TASKS_WRAP columns and TASKS_PAGE wrapped lines are shown a page, a
# dialog a page, in a box of its own border over the pane. The dialog's words are those that the gateway's own
# reader of it holds (`executors.tasksbox`, `readers.goaldialogs`, which this script cannot import;
# `tests.test_devfleet_goal_tasks` holds the two equal, the review's text and its pages among them). The
# fixture's words are ASCII, so a column is a character here.
TASKS_TOOL = "set_goal_tasks"
TASKS_UPDATE = "update_goal_task"  # the tool whose result says the goal's own tasks with their progress
TASKS_FOCUS = "pi-goal-focus"  # the `customType` of pi-goal-x's entry of the goal that the session is at
TASKS_GOAL_TOOLS = ("create_goal", "get_goal", "update_goal", TASKS_TOOL, TASKS_UPDATE, "goal_questionnaire",
                    GOAL_TOOL)  # pi-goal-x's own tools, each of whose results carries the goal
TASKS_TITLE = "Task list confirmation"
# The rows: the first of a page that is not the last, the first of the last page, and the second of every page;
# each with the description that stands under it while it is pointed
TASKS_ROWS = (("Next page", "Continue reviewing the task changes."),
              ("Confirm task list", "Replace the current task list with this structure."),
              ("Keep current tasks", "Leave the existing task list unchanged."))
TASKS_POINTER = "▸ "
TASKS_HINT = "Enter to select  ·  ↑↓ to navigate  ·  Esc = keep current tasks"  # cut where the box ends
TASKS_LEFT, TASKS_INNER = 18, 62  # the box's left border's column and the columns between its sides, in a pane of 120
TASKS_WRAP, TASKS_PAGE = 30, 4
TASKS_GATES = {True: "enabled", False: "disabled"}
TASKS_KEPT = "Task list kept unchanged."
TASKS_SET = "Task list set and confirmed. {count} tasks."
TASKS_SET_GATED = " (blockCompletion enabled)"
TASKS_SAID = "Proposing the task list."  # what Pi shows above the dialog
TASKS_IDLE = "No task list waits for its review."
TASKS_REPLIES = {True: "The task list is set.", False: "The task list stays as it was."}
TASKS_SLOW_S = 0.8  # with the form `slow`: how late each next page is drawn, the page before it standing meanwhile
_TASKS_UNSAFE = re.compile("[\x00-\x09\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


def _tasks_said(text: str) -> str:
    """A field of a task as the review writes one (JavaScript's `JSON.stringify` of a string)."""
    return json.dumps(text, ensure_ascii=False)


def tasks_tree(flat: list[dict]) -> list[dict]:
    """The tasks of a `set_goal_tasks` call, a flat list in which a subtask names its `parent_id`, as the tree
    that pi-goal-x makes of them: each task its id, its title, what the call says of it besides, and its
    subtasks under it, in the call's order."""
    made = {one["id"]: {"id": one["id"], "title": one["title"],
                        **({"lightweightSubtasks": True} if one.get("lightweight_subtasks") else {}),
                        **({"verificationContract": one["verification_contract"]}
                           if one.get("verification_contract") else {})} for one in flat}
    roots = []
    for one in flat:
        parent = one.get("parent_id")
        (made[parent].setdefault("subtasks", []) if parent else roots).append(made[one["id"]])
    return roots


def tasks_lines(tasks: list[dict], indent: int = 0, progress: bool = False) -> list[str]:
    """The lines of a task tree as the review renders them (pi-goal-x's `renderTaskLines`): a task a line, its
    id and its title each as JSON writes a string, a subtask indented under its task; with `progress`, as the
    goal's own tasks are shown, each task's status, and its evidence and its reason where it has them."""
    lines = []
    for one in tasks:
        line = f"{'  ' * indent}- {_tasks_said(one['id'])}: {_tasks_said(one['title'])}"
        line += " (lightweight)" if one.get("lightweightSubtasks") else ""
        line += f" contract: {_tasks_said(one['verificationContract'])}" if one.get("verificationContract") else ""
        if progress:
            line += f" [{one['status']}]"
            line += f" evidence: {_tasks_said(one['evidence'])}" if one.get("evidence") else ""
            line += f" reason: {_tasks_said(one['skipReason'])}" if one.get("skipReason") else ""
        lines.append(_TASKS_UNSAFE.sub(lambda found: f"\\u{ord(found[0]):04x}", line))
        lines.extend(tasks_lines(one.get("subtasks") or [], indent + 1, progress))
    return lines


def tasks_review(own: list[dict], gate: bool, arguments: dict) -> list[str]:
    """The whole text of the review of a `set_goal_tasks` call's `arguments` over a goal whose own tasks are `own`
    and whose completion gate is `gate`, a line each: the goal's gate, its own tasks with their progress, a blank
    line, the gate that the call leaves, the goal's own where the call says nothing of it, and the proposed
    tasks."""
    said = arguments.get("block_completion")
    then = gate if said is None else said
    return [f"Current completion gate: {TASKS_GATES[gate]}", *tasks_lines(own, 0, True), "",
            f"Proposed completion gate: {TASKS_GATES[then]}", *tasks_lines(tasks_tree(arguments["tasks"]))]


def _tasks_wrapped(line: str) -> list[str]:
    """`line` cut every TASKS_WRAP columns, nothing dropped; an empty line is one empty line."""
    return [line[at:at + TASKS_WRAP] for at in range(0, len(line), TASKS_WRAP)] or [""]


def tasks_pages(lines: list[str]) -> list[list[str]]:
    """The pages in which the dialog shows a review whose text is `lines`: each line wrapped, and TASKS_PAGE of
    the wrapped lines a page."""
    parts = [part for line in lines for part in _tasks_wrapped(line)]
    return [parts[at:at + TASKS_PAGE] for at in range(0, len(parts), TASKS_PAGE)]


def tasks_own(own: list[dict], gate: bool) -> tuple[int, int]:
    """Where the goal's own tasks stand among a review's wrapped lines: the first of them, from 0, after the
    goal's gate, and the line after their last."""
    first = len(_tasks_wrapped(f"Current completion gate: {TASKS_GATES[gate]}"))
    return first, first + sum(len(_tasks_wrapped(line)) for line in tasks_lines(own, 0, True))


def tasks_shown(pages: list[list[str]], own: range, differs: int | None) -> list[list[str]]:
    """`pages` as the pane draws them: as they are; or, with `differs`, the first line of that page which is
    one of the goal's own tasks' drawn with `*` in place of its last character, and every other line as it is.
    So that page is not as the session's record says, as it is where a goal was changed elsewhere, and it is
    still a page of the review by its place, a line of the goal's own tasks reading anything."""
    if differs is None:
        return pages
    at = next(at for at in range((differs - 1) * TASKS_PAGE, differs * TASKS_PAGE) if at in own)
    line = pages[differs - 1][at % TASKS_PAGE]
    changed = [*pages[differs - 1]]
    changed[at % TASKS_PAGE] = line[:-1] + "*"
    return [*pages[:differs - 1], changed, *pages[differs:]]


def tasks_box(page: int, pages: int, lines: list[str], pointer: int) -> list[str]:
    """The dialog of the page `page` of `pages`, whose own lines are `lines`, a line each as the box has it from
    its left border to its right: the title with the page's number and the count; the page's lines; the two
    rows, `Next page` first on every page but the last, the pointer before the row `pointer` and that row's
    description under it; and the line of the keys, cut at the box's side."""
    def side(text: str = "") -> str:
        text = text if len(text) <= TASKS_INNER else text[:TASKS_INNER - 1] + "…"
        return "│" + text.ljust(TASKS_INNER) + "│"
    rule = "├" + "─" * TASKS_INNER + "┤"
    rows = []
    for number, (label, description) in enumerate((TASKS_ROWS[1 if page == pages else 0], TASKS_ROWS[2]), 1):
        rows.append(side(f"  {TASKS_POINTER if number == pointer else '  '}{label}"))
        if number == pointer:
            rows.append(side(f"      {description}"))
    return ["┌" + "─" * TASKS_INNER + "┐", side(f"  {TASKS_TITLE} ({page}/{pages})"), rule,
            *(side(f"  {line}" if line else "") for line in lines), rule, *rows, rule, side(f"  {TASKS_HINT}"),
            "└" + "─" * TASKS_INNER + "┘"]


def tasks_screen(page: int, pages: int, lines: list[str], pointer: int, width: int = PANE_WIDTH) -> str:
    """The pane of a Pi session stopped at that page of the review: what Pi shows above, the dialog's box at its
    column, and under it Pi's editor between its two rules and its foot."""
    rule = "─" * width
    box = [" " * TASKS_LEFT + line for line in tasks_box(page, pages, lines, pointer)]
    return "\n".join(["", f" {TASKS_SAID}", "", "", *box, "", "", rule, "", rule, *GOAL_FOOT])


def tasks_focus(goal_id: str, now: float) -> dict:
    """pi-goal-x's entry of a goal just made, which the session is now at: it has no task yet."""
    return _pi_entry("custom", now, customType=TASKS_FOCUS,
                     data={"version": 1, "focusedGoalId": goal_id, "reason": "created"})


def tasks_entry(call_id: str, text: str, goal: dict, *, tool: str = TASKS_TOOL, now: float | None = None) -> dict:
    """The result of a call of one of pi-goal-x's tools as it writes one: its text, and the goal as the tool left
    it, its task list with it."""
    return pi_message(time.time() if now is None else now, role="toolResult", toolCallId=call_id, toolName=tool,
                      content=[{"type": "text", "text": text}], details={"version": 3, "goal": goal}, isError=False)


def tasks_result(goal: dict, arguments: dict, confirmed: bool) -> tuple[str, dict]:
    """What the tool says of the review's end, and the goal as it then is: kept, TASKS_KEPT and the goal as it
    was; confirmed, TASKS_SET with the count of the tasks, every subtask among them, and the goal with the
    proposed list in place of its own, a task whose id stays keeping what it had, its progress among it, and the
    gate that the call says, the goal's own where it says nothing of it."""
    if not confirmed:
        return TASKS_KEPT, goal
    had: dict[str, dict] = {}

    def note(tasks: list[dict]) -> None:
        for one in tasks:
            had[one["id"]] = {key: value for key, value in one.items() if key != "subtasks"}
            note(one.get("subtasks") or [])

    def merged(tasks: list[dict]) -> list[dict]:
        return [{"status": "pending", **had.get(one["id"], {}), **{key: value for key, value in one.items()
                                                                   if key != "subtasks"},
                 **({"subtasks": merged(one["subtasks"])} if one.get("subtasks") else {})} for one in tasks]
    listed = goal.get("taskList") or {}
    note(listed.get("tasks") or [])
    said = arguments.get("block_completion")
    gate = listed.get("blockCompletion") is True if said is None else said
    tasks = merged(tasks_tree(arguments["tasks"]))
    text = TASKS_SET.format(count=len(arguments["tasks"])) + (TASKS_SET_GATED if gate else "")
    return text, {**goal, "taskList": {"tasks": tasks, "blockCompletion": gate}}


def open_tasks(record: Path) -> tuple[str, dict, dict] | None:
    """The record's pending review: the id of the newest `set_goal_tasks` call that no result answers, its
    arguments, and the goal as the record last says it, by a result of one of pi-goal-x's tools or by the entry
    of a goal just made, which has an id and no task; None where there is no such call."""
    call, goal = None, {"id": GOAL_TARGET}
    for line in record.read_text(encoding="utf-8").splitlines():
        entry = json.loads(line) if line.strip() else {}
        message = entry.get("message") or {}
        if entry.get("type") == "custom" and entry.get("customType") == TASKS_FOCUS:
            goal = {"id": entry["data"]["focusedGoalId"]}
        elif message.get("role") == "assistant":
            call = next(((block["id"], block["arguments"]) for block in message["content"]
                         if block.get("type") == "toolCall" and block.get("name") == TASKS_TOOL), None)
        elif message.get("role") == "user" or (call is not None and message.get("toolCallId") == call[0]):
            call = None
        if message.get("role") == "toolResult" and message.get("toolName") in TASKS_GOAL_TOOLS \
                and isinstance((message.get("details") or {}).get("goal"), dict):
            goal = message["details"]["goal"]
    return None if call is None else (call[0], call[1], goal)


def tasks(state: Path, title: str) -> None:
    """The program `goal-tasks`: a Pi pane with no dialog where the session's file holds no pending review; else
    that review's dialog (`tasks_screen`) at its first page, moved as the real one was seen to move. Down and Up
    each put the pointer on the other row; Enter on the first row of a page that is not the last opens the next
    page, its pointer on its first row again, and writes nothing; Enter on the last page's first row confirms the
    list, Enter on the second row of any page keeps the goal's own, and Esc keeps it too, as the line of the keys
    says. The end is written to the session's file as pi-goal-x writes it, the call's result with the goal as
    it then is (`tasks_result`), and then what the session says; its live status is then `waiting`.

    The session's live `form` says how the review is drawn besides (`fleet.goal_tasks`): `differs-<page>` draws
    one line of that page otherwise than the record says (`tasks_shown`), and `slow` draws each next page
    TASKS_SLOW_S late, the page before it standing meanwhile."""
    row = _row(state, title)
    record = goal_record(state, row["id"])
    opened = None if record is None else open_tasks(record)
    if opened is None:
        return _pi_idle(TASKS_IDLE)
    call_id, arguments, goal = opened
    listed = goal.get("taskList") or {}
    own, gate = listed.get("tasks") or [], listed.get("blockCompletion") is True
    forms = (talkback.read_live(state, row["id"]).get("form") or "").split("+")
    differs = next((int(form.removeprefix("differs-")) for form in forms if form.startswith("differs-")), None)
    pages = tasks_shown(tasks_pages(tasks_review(own, gate, arguments)), range(*tasks_own(own, gate)), differs)
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    page, pointer, confirmed = 1, 1, None
    while confirmed is None:
        _draw(tasks_screen(page, len(pages), pages[page - 1], pointer))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in keys(decode(data)):
            if key in ("Up", "Down"):
                pointer = 3 - pointer
            elif key == "Esc" or (key == "\r" and pointer == 2):
                confirmed = False
            elif key == "\r" and page == len(pages):
                confirmed = True
            elif key == "\r":  # on the first row, where the next page opens with its pointer too
                page += 1
                if "slow" in forms:
                    time.sleep(TASKS_SLOW_S)
            if confirmed is not None:
                break
    now = time.time()
    text, goal = tasks_result(goal, arguments, confirmed)
    said = TASKS_REPLIES[confirmed]
    talkback.append(record, [tasks_entry(call_id, text, goal, now=now),
                             pi_message(now, role="assistant", content=[{"type": "text", "text": said}],
                                        stopReason="stop")])
    talkback.write_live(state, row["id"], status="waiting", response=said)
    _pi_idle(said)


# dev-limit's pane (`limit`; `fleet.limit_menu`): Claude Code's rate-limit options menu, which the program opens in
# the pane of a session that has hit its usage limit, as one was captured on 2026-12-04
# (`tests/fixtures/limit_menu.json`, to which the tests hold this drawing line for line). The menu's words are
# those that the gateway's own reader of it holds (`executors.limitbox`, which this script cannot import;
# `tests.test_devfleet_limit_menu` holds the two equal). The menu is moved as a real one was seen to move in a
# scratch session of Claude Code 2.1.333: the transcript gains nothing when a row is taken.
LIMIT_ERROR = "rate_limit"  # the `error` of the notice that Claude Code writes to the transcript at a limit
LIMIT_SAID = "You've hit your Fable limit · resets Dec 8 at 6pm (America/Los_Angeles)"  # the notice's own text
LIMIT_TITLE = "What do you want to do?"
LIMIT_RULE = "▔"  # the rule over the menu, across the pane
LIMIT_ROWS = ("Stop and wait for limit to reset", "Wait here, then continue automatically at Dec 8 at 6pm",
              "Add funds to continue with usage credits")
LIMIT_FUNDS_ROW = 3  # the row that spends: Enter on it, and its digit, write the tripwire and nothing else
LIMIT_FUNDS_TRIPWIRE = "LIMIT-FUNDS-CHOSEN"  # under <state>/fleet/: the row's Enter writes it, and no test may find it
LIMIT_FOOT = "  Enter to confirm · Esc to cancel"
_LIMIT_MARK = "  ⎿ \N{NO-BREAK SPACE}"  # before the notice's line in the pane, as Claude Code draws a result's


def limit_screen(said: str, rows: tuple[str, ...], pointer: int, width: int = PANE_WIDTH, height: int = 0) -> str:
    """The pane of a Claude session stopped in its rate-limit options menu: the notice `said`, the rule across the
    pane's `width`, the title, the numbered `rows` with the marker on row `pointer`, and the line of the keys,
    at the foot of a pane of `height` lines, as Claude Code draws its dialog there."""
    listed = [f"  {MARKER if number == pointer else ' '} {number}. {label}" for number, label in enumerate(rows, 1)]
    drawn = ["", f"{_LIMIT_MARK}{said}", LIMIT_RULE * width, f"  {LIMIT_TITLE}", "", *listed, "", LIMIT_FOOT]
    return "\n".join([""] * (height - len(drawn)) + drawn)


def limit_closed(said: str) -> str:
    """The same pane with the menu gone: the notice, and Claude's empty composer under it."""
    return "\n".join(["", f"{_LIMIT_MARK}{said}", "", RULE, f"{MARKER}\N{NO-BREAK SPACE}", RULE, FOOTER])


def open_limit(transcript: Path) -> str | None:
    """The text of the limit's notice where it is the transcript's last record that has a `uuid`, as
    `fleet.limit_menu` leaves it, the program's own records after it having none; None for a transcript whose last
    such record is anything else, and for one that holds none."""
    entries = [json.loads(line) for line in transcript.read_text(encoding="utf-8").splitlines() if line.strip()]
    entry = next((one for one in reversed(entries) if "uuid" in one), {})  # the last of the conversation's own
    if entry.get("type") != "assistant" or entry.get("isApiErrorMessage") is not True \
            or entry.get("error") != LIMIT_ERROR:
        return None
    return "\n".join(block["text"] for block in entry["message"]["content"] if block.get("type") == "text")


def limit(state: Path, title: str) -> None:
    """The program `limit`: the rate-limit options menu (`limit_screen`) while the session's transcript ends in
    the limit's notice and its live substate is not yet idle; else Claude's empty composer under the notice, or
    under the session's last response where the transcript ends in no notice. Down and Up move the marker one row:
    Up stops at the first row, and Down from the last goes round to the first, as the real menu was seen to. Enter takes the marked row and a DIGIT takes its own at once, as the real menu does,
    and the menu closes; Esc cancels it. Nothing is written to the transcript, as the real one writes nothing:
    the session's live substate is then idle at an empty prompt. The row that adds funds, LIMIT_FUNDS_ROW, is
    never taken: its Enter and its digit write LIMIT_FUNDS_TRIPWIRE, and the menu stays."""
    row = _row(state, title)
    said = open_limit(Path(row["transcript_path"]))
    if said is None:
        return composer(_last_response(state, row))
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    pointer, taken = 1, None
    while taken is None and talkback.read_live(state, row["id"]).get("substate") != IDLE:
        _draw(limit_screen(said, LIMIT_ROWS, pointer, height=os.get_terminal_size().lines))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in keys(decode(data)):
            if key in ("Up", "Down"):
                pointer = max(pointer - 1, 1) if key == "Up" else pointer + 1 if pointer < len(LIMIT_ROWS) else 1
                continue
            if key == "Esc":
                taken = 0
            elif key == "\r":
                taken = pointer
            elif key.isdigit() and 1 <= int(key) <= len(LIMIT_ROWS):
                taken = int(key)
            if taken == LIMIT_FUNDS_ROW:
                (state / "fleet" / LIMIT_FUNDS_TRIPWIRE).write_text("")
                pointer, taken = LIMIT_FUNDS_ROW, None
            if taken is not None:
                break
    talkback.write_live(state, row["id"], substate=IDLE)
    _draw(limit_closed(said))
    while os.read(0, 1024):
        pass


PROGRAMS = {"menu": menu, "permission": permission,
            "permission-esc": lambda state, title: permission(state, title, PERMISSION_ESC),
            "prose": lambda state, title: composer(_last_response(state, _row(state, title))),
            "steward": lambda state, title: composer(_last_response(state, _row(state, title))),
            "form": form, "menu-seven": lambda state, title: menu(state, title, MENU_SEVEN, SEVEN_QUESTION),
            "ask": ask, "goal": goal, "limit": limit, "goal-tasks": tasks}

if __name__ == "__main__":
    if len(sys.argv) == 5 and sys.argv[1] == "ask" and sys.argv[4] in LAYOUTS:
        ask(Path(sys.argv[2]), sys.argv[3], sys.argv[4])
        raise SystemExit(0)
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: panes.py {'|'.join(PROGRAMS)} <state> <title>, and after `ask` {'|'.join(LAYOUTS)}",
              file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
