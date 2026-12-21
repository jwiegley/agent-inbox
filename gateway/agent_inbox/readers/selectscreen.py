"""A select dialog that a script's call opened in a Pi session, witnessed by the record and the screen together
(CC-231; John's J259 of 2026-12-21: "I can see questions pending for me in three different sessions right now. Why
aren't they being surfaced in the Agent Inbox?"): the part of the background reader (`readers.pinative.PiNative`)
that puts such a dialog to John as the poll that it is, once pi-warden's dialog and pi-goal-x's two have each been
looked for on the pane (`readers.wardenscreen`).

**The case.** Pi's own tool `codemode` runs a script that may call other tools, pi-goal-x's among them, and the
called tool's dialog then stands while the record shows the script's call with no result and no call of the tool
itself (`readers.goaldialogs`, "A dialog that a script opened"; CC-161). treasury-review's of 2026-12-21 was
pi-goal-x's proposal of a goal draft, opened so: its frame, its words masked, is the frame that `executors.goalbox`
reads of a draft's own call. Until CC-231 such a dialog was no question, `unknown`, `screen-unfit` by the cause
`script`, and its session one of Health's unread sessions after `pinative.DIALOG_UNREAD_AFTER_S`: the script's
arguments are in its source and not in the record's form, so the dialog cannot be tied to its call word for word.
It is tied here by what the screen shows, read twice, under the one call that waits.

**What is read** is the frame of pi-goal-x's shared questionnaire for a question of one choice
(`executors.selectbox`), whole, and nothing else: its question's line, its context's lines, its rows with their
titles and descriptions, the star, the pointer, and the auditor's line where it toggles pi-goal-x's completion
auditor. A call of several questions, the editor of his own answer and the task list's confirmation draw other
frames, and stay what `readers.goaldialogs` makes of them.

**When it is asked** (`after`): for a Pi session whose record shows calls with no result, at each look that
`readers.wardenscreen` makes of its pane where pi-warden's dialog is not there, and only where pi-goal-x's two
readers found no dialog of their own on the screen (`goaldialogs.NO_DIALOG`) or one that a script opened (SCRIPT).
Every other word of theirs stands: a question of a call of their tools, a dialog of theirs not whole, and a task
list's or a questionnaire's of several questions under a script.

**Whose call.** The record says which calls wait, and the screen which dialog stands; the dialog is a call's only
where exactly one call waits. Where several wait the screen cannot say which of them asks, and the look is
`unknown`, `screen-unfit`, by the cause `match`, as for pi-goal-x's own.

**Twice before it opens.** A dialog is put to John only once two looks in a row have shown it the same: its call,
its question, its context and its rows, wherever its pointer and its auditor stood. The first is `unknown`,
`screen-once` (ONCE), which opens nothing and closes nothing; the second is `pending`, the question `SelectAsked`.
The dialog that the last look showed is kept where a Code Mode session's dialog is (`PiNative._screens`, C8.20),
whose own rounds drop it as they drop that one: at a reading with no call waiting, and for a session that the
catalog lists no more.

**The question's id** (`select_call`) is the waiting call's own, after SELECT_CALL and a digest of the dialog's
words with their white space and the rules' fill taken out, which are what a pane's width changes: so the same
dialog under the same call is the same item however the pane wraps it, and a script's second dialog under one call
is another item, not the first one answered again.

**What withdraws it** is what withdraws every call's item (`piasks`, rule 13): a look that finds the pane with no
dialog, the call's result in the record, and another dialog, whose question has another id. A look that could not
be had closes nothing (`readers.wardenscreen`, `_kept`). Nothing here logs a word of a dialog's.
"""
import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from agent_inbox.executors import selectbox
from agent_inbox.readers import goaldialogs
from agent_inbox.readers.catalog import Session

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import PiNative, Reading

SELECT_CALL = "pi-select:"  # the head of the id that such a question goes by: a digest, `:`, the waiting call's id
_SELECT_ID = re.compile(re.escape(SELECT_CALL) + r"[0-9a-f]{12}:(.+)", re.DOTALL)
SCRIPT = "script"  # `goaldialogs.on_screen`'s cause of a dialog of pi-goal-x's whole under a script's call
ONCE = "screen-once"  # the reading of the first look that shows a dialog so (the module's "Twice before it opens")


@dataclass(frozen=True)
class SelectAsked:
    """A select dialog that a script's call opened, as a question: `call_id`, its id (`select_call`); `asked_at`,
    when the waiting call's message was written; `tool`, the waiting call's tool; the dialog's question, its
    context's lines, its options, each a title and a description or None, and its recommended row from 1, as the
    screen showed them (`selectbox.Box`); `own`, whether a row of his own answer follows them; `toggles`, whether
    the dialog toggles pi-goal-x's completion auditor. And of the look that read it, no part of what the question
    is: `pointer`, the row that the pointer was on, and `auditor`, what the auditor's line said."""
    call_id: str
    asked_at: float | None
    tool: str
    question: str
    context: tuple[str, ...]
    options: tuple[tuple[str, str | None], ...]
    recommended: int | None
    own: bool
    toggles: bool
    pointer: int | None = field(default=None, compare=False)
    auditor: bool | None = field(default=None, compare=False)


def _flat(text: str) -> str:
    """`text` without its white space and its rules' fill: what a pane's width leaves alike."""
    return "".join(char for char in text if not char.isspace() and char != selectbox.RULE)


def select_call(call_id: str, box: selectbox.Box) -> str:
    """The id of the question that the dialog `box` asks under the waiting call `call_id` (the module's "The
    question's id")."""
    words = json.dumps([_flat("".join((box.question, *box.context))), [list(one) for one in box.options],
                        box.recommended, box.own, box.auditor is not None], ensure_ascii=True)
    return f"{SELECT_CALL}{hashlib.sha256(words.encode()).hexdigest()[:12]}:{call_id}"


def call_of(asked_id: object) -> str | None:
    """The id of the waiting call that the question `asked_id` is of; None for an id of no such question."""
    found = _SELECT_ID.fullmatch(asked_id) if isinstance(asked_id, str) else None
    return None if found is None else found[1]


def asked_on(call_id: str, tool: str, at: float | None, box: selectbox.Box) -> SelectAsked:
    """The question that the dialog `box` asks under the waiting call `call_id` of `tool`, written at `at`."""
    return SelectAsked(select_call(call_id, box), at, tool, box.question, box.context, box.options, box.recommended,
                       box.own, box.auditor is not None, box.pointer, box.auditor)


def waiting_call(reading: "Reading") -> tuple[str, str] | None:
    """The one call that `reading` shows waiting, its id and its tool, where it shows exactly one (the module's
    "Whose call"); None for none and for several."""
    calls = [(call_id, tool) for call_id, tool, _ in reading.waiting if isinstance(call_id, str) and isinstance(tool, str)]
    return calls[0] if len(calls) == 1 and len(reading.waiting) == 1 else None


def after(reader: "PiNative", session: Session, reading: "Reading", lines: list[str], found: "Reading | None",
          why: str | None) -> tuple["Reading | None", str | None]:
    """What a look whose screen's `lines` pi-goal-x's readers made `found` of, for `why` (`goaldialogs.on_screen`),
    gives of the waiting calls of `reading`, the session's record's own (the module's "When it is asked"): their
    word, where it is no dialog of theirs and none of this frame either, and wherever it is anything but those
    two; else this module's: the reading to keep and why it is no question, None where it is one or a first
    sight of one."""
    from agent_inbox.readers.pinative import Reading, unknown  # which imports this module inside a function
    box = selectbox.read(lines) if why in (goaldialogs.NO_DIALOG, SCRIPT) else None
    if not isinstance(box, selectbox.Box):
        reader._screens.pop(session.id, None)
        if isinstance(box, str):
            return unknown("screen-unfit"), box
        return found, why
    call = waiting_call(reading)
    if call is None:
        reader._screens.pop(session.id, None)
        return unknown("screen-unfit"), "match"
    asked = asked_on(call[0], call[1], reading.waiting_at, box)
    if reader._screens.get(session.id) != asked:  # the first look that shows it so: the next one decides
        reader._screens[session.id] = asked
        return unknown(ONCE), None
    return Reading("pending", asked), None
