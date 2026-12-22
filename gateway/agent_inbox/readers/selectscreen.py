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
Every other word of theirs stands, and so does theirs wherever the frame is not whole, with one exception. A part
of a frame is no question. Where it stands at the pane's foot, as a dialog stands (`selectbox.at_foot`), it is
`unknown`, `screen-unfit`, by `selectbox.read`'s word for it, which closes nothing and makes the session one of
Health's unread sessions after `pinative.DIALOG_UNREAD_AFTER_S`: a pane too narrow for the keys' line, a row's
label wrapped, a single row or more than `selectbox.ROWS_MOST`, each a dialog that waits on John and that no
item can show (J99). Anywhere else it stays theirs, no alarm, since a script's output, or a command's, can print
a line like the keys', and Pi's editor then stands under it.

**Whose call.** The record says which calls wait, and the screen which dialog stands; the dialog is a call's only
where exactly one call waits. Where several wait the screen cannot say which of them asks, and the look is
`unknown`, `screen-unfit`, by the cause `match`, as for pi-goal-x's own.

**Twice before it opens.** A dialog is put to John only once two looks in a row have shown it the same: its call,
its question, its context and its rows, wherever its pointer and its auditor stood. The first is `unknown`,
`screen-once` (ONCE), which opens nothing and closes nothing; the second is `pending`, the question `SelectAsked`.
What is kept of it (`Seen`) is kept where a Code Mode session's dialog is (`PiNative._screens`, C8.20), whose own
rounds drop it as they drop that one: at a reading with no call waiting, and for a session that a round does not
list.

**The question's id** (`select_call`) is the waiting call's own, after SELECT_CALL, a digest of the dialog's words
with their white space, the rules' fill and the box's side (U+2502, which pi-goal-x puts before each wrapped part of
a line that has it) taken out, which are what a pane's width changes, and the call's sequence. So the same dialog
under the same call is the same item however the pane wraps it, and another dialog is another item. A proposal that
pi-goal-x cut down to a short pane is the exception: its `fitProposalPresentation` leaves out the objective's box,
then the blank lines, then task lines with a note of how many, by the pane's height and by how many lines the width
wraps its words into, so it shows other words at another size, and is another item there.

**The sequence** (`Seen.seq`, from 1) tells apart the same dialog asked again under the same call, as a Code Mode
session's count of its script's answers does (C8.20). It goes up once the question last made under it is seen gone
while the call still waits: at the second look in a row that shows no frame at all (GONE_LOOKS), as the executor
sees its dialog gone (`executors.nativeselect._closed`: one look can fall between two drawings of the screen); at
a look that shows another dialog whole; and at the gateway's own Enter in it (`answered`, `executors.
nativeselect`). So the dialog asked again is another item, never the answered one; one asked again at once, with no
look between to see it gone, is told apart by the gateway's own Enter alone. A part of a frame ends such a run of
looks, and the editor of his own answer, which the question's last row opens at the terminal, neither counts in it
nor ends it: it is the dialog's own, whose list comes back with Escape. One look with no frame takes the question
out of the readings for a moment, and the same dialog seen again brings its item back (`piasks`, `_BACK_FROM`).

The sequence outlives the reader's memory, which a restart of the gateway, and a session that a round does not
list, take: where nothing is kept of a call, the store says where it stood (`_stored`), the highest sequence of
the call's questions that it holds, and the one after it where the gateway's Enter went in that question's dialog
(ENTERED).

**What withdraws it** is what withdraws every call's item (`piasks`, rule 13): a look that finds the pane with no
dialog, the call's result in the record, and another dialog, whose question has another id. A look that could not
be had closes nothing (`readers.wardenscreen`, `_kept`). Nothing here logs a word of a dialog's.
"""
import hashlib
import json
import re
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

from agent_inbox.executors import questbox, selectbox
from agent_inbox.readers import goaldialogs
from agent_inbox.readers.catalog import Session

if TYPE_CHECKING:  # the reader's own module imports this one inside a function
    from agent_inbox.readers.pinative import PiNative, Reading

SELECT_CALL = "pi-select:"  # the head of the id of such a question: a digest, `:`, the sequence, `:`, the call's id
_SELECT_ID = re.compile(re.escape(SELECT_CALL) + r"[0-9a-f]{12}:([1-9][0-9]{0,8}):(.+)", re.DOTALL)
SCRIPT = "script"  # `goaldialogs.on_screen`'s cause of a dialog of pi-goal-x's whole under a script's call
ONCE = "screen-once"  # the reading of the first look that shows a dialog so (the module's "Twice before it opens")
SIDE = "\u2502"  # the box's side, which pi-goal-x's questionnaire puts before each wrapped part of a line that has it
GONE_LOOKS = 2  # the looks in a row with no frame that see a question gone (the module's "The sequence")
# The states in which the gateway's Enter leaves a question's item: `answered`, its dialog seen to close or the
# call's result read; `uncertain`, neither (`executors.nativeselect`, step 7; `executors.native._moved`)
ENTERED = ("answered", "uncertain")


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


@dataclass
class Seen:
    """What the reader keeps of the select dialogs over one waiting call of a session's (the module's docstring):
    `call`, the call's id; `seq`, its sequence; `shown`, the digest of the question last made under that sequence,
    None while none is; `last`, the question that the last look showed, for the two looks, None after a look
    that showed none; and `gone`, the looks in a row that showed no frame at all while a question stands under
    the sequence, since the last that showed a frame or a part of one."""
    call: str
    seq: int = 1
    shown: str | None = None
    last: SelectAsked | None = None
    gone: int = 0

    def advance(self) -> None:
        """The question made under this sequence is gone: the next one is another."""
        self.seq, self.shown, self.last, self.gone = self.seq + 1, None, None, 0


def _flat(text: str) -> str:
    """`text` without its white space, its rules' fill and the box's side: what a pane's width leaves alike."""
    return "".join(char for char in text if not char.isspace() and char not in (selectbox.RULE, SIDE))


def digest_of(box: selectbox.Box) -> str:
    """The digest of what the dialog `box` asks, as its question's id holds it (the module's "The question's id")."""
    words = json.dumps([_flat("".join((box.question, *box.context))), [list(one) for one in box.options],
                        box.recommended, box.own, box.auditor is not None], ensure_ascii=True)
    return hashlib.sha256(words.encode()).hexdigest()[:12]


def select_call(call_id: str, box: selectbox.Box, seq: int = 1) -> str:
    """The id of the question that the dialog `box` asks under the waiting call `call_id`, at its sequence `seq`."""
    return f"{SELECT_CALL}{digest_of(box)}:{seq}:{call_id}"


def call_of(asked_id: object) -> str | None:
    """The id of the waiting call that the question `asked_id` is of; None for an id of no such question."""
    found = _SELECT_ID.fullmatch(asked_id) if isinstance(asked_id, str) else None
    return None if found is None else found[2]


def seq_of(asked_id: object) -> int | None:
    """The sequence under which the question `asked_id` was asked; None for an id of no such question."""
    found = _SELECT_ID.fullmatch(asked_id) if isinstance(asked_id, str) else None
    return None if found is None else int(found[1])


def asked_on(call_id: str, tool: str, at: float | None, box: selectbox.Box, seq: int = 1) -> SelectAsked:
    """The question that the dialog `box` asks under the waiting call `call_id` of `tool`, written at `at`, at the
    sequence `seq`."""
    return SelectAsked(select_call(call_id, box, seq), at, tool, box.question, box.context, box.options,
                       box.recommended, box.own, box.auditor is not None, box.pointer, box.auditor)


def waiting_call(reading: "Reading") -> tuple[str, str] | None:
    """The one call that `reading` shows waiting, its id and its tool, where it shows exactly one (the module's
    "Whose call"); None for none and for several."""
    calls = [(call_id, tool) for call_id, tool, _ in reading.waiting if isinstance(call_id, str) and isinstance(tool, str)]
    return calls[0] if len(calls) == 1 and len(reading.waiting) == 1 else None


def _stored(reader: "PiNative", session_id: str, call_id: str) -> int:
    """The sequence at which what is kept of the call `call_id` of the session `session_id` begins, where nothing
    is (the module's "The sequence"): the highest of the call's questions that the store holds, and the one after it
    where its item is ENTERED; 1 where the store holds none, and for a reader with no store."""
    db = getattr(getattr(reader, "_ctx", None), "db", None)
    if db is None:
        return 1
    seq, entered = 0, False
    for row in db.execute("SELECT data FROM items WHERE session_id = ? AND id >= 'page:' AND id < 'page;'",
                          (session_id,)):
        item = json.loads(row["data"])
        asked_id = (item.get("native") or {}).get("tool_use_id")
        if call_of(asked_id) == call_id and seq_of(asked_id) > seq:
            seq, entered = seq_of(asked_id), item.get("state") in ENTERED
    return seq + entered if seq else 1


def _seen(reader: "PiNative", session_id: str, call: tuple[str, str] | None) -> Seen | None:
    """What is kept of the select dialogs over `call`, the one call that waits, its own begun where what is kept is
    of another or is none, at the store's sequence of it (`_stored`); None where not one call waits, and then what
    is kept stands."""
    if call is None:
        return None
    kept = reader._screens.get(session_id)
    if not isinstance(kept, Seen) or kept.call != call[0]:
        kept = reader._screens[session_id] = Seen(call[0], _stored(reader, session_id, call[0]))
    return kept


def _editing(lines: list[str]) -> bool:
    """Whether a screen's `lines` show pi-goal-x's editor of a typed answer (`executors.questbox`), which the last
    row of a question that takes one opens: the dialog's own, and no sign that it is gone."""
    box = questbox.read(lines)
    return isinstance(box, questbox.Box) and box.kind == questbox.EDITOR


def answered(reader: "PiNative | None", session_id: str, asked_id: str) -> None:
    """Take the gateway's word that it has sent Enter in the dialog of the question `asked_id` (`executors.
    nativeselect`): its sequence is over, and the same dialog asked again under the call is another question,
    though no look saw it gone between (the module's "The sequence"). A reader with no such memory is told
    nothing."""
    call, seq = call_of(asked_id), seq_of(asked_id)
    screens = getattr(reader, "_screens", None)
    if call is None or seq is None or not isinstance(screens, dict):
        return
    kept = screens.get(session_id)
    if not isinstance(kept, Seen) or kept.call != call or kept.seq < seq:
        screens[session_id] = Seen(call, seq + 1)
    elif kept.seq == seq:
        kept.advance()


def after(reader: "PiNative", session: Session, reading: "Reading", lines: list[str], found: "Reading | None",
          why: str | None) -> tuple["Reading | None", str | None]:
    """What a look whose screen's `lines` pi-goal-x's readers made `found` of, for `why` (`goaldialogs.on_screen`),
    gives of the waiting calls of `reading`, the session's record's own (the module's "When it is asked"): their
    word, wherever it is anything but no dialog of theirs or a script's, and wherever the frame is not whole but
    for a part of one at the pane's foot under no dialog of theirs; else this module's: the reading to keep and why
    it is no question, None where it is one or a first sight of one."""
    from agent_inbox.readers.pinative import Reading, unknown  # which imports this module inside a function
    drawn = selectbox.read(lines)
    call = waiting_call(reading)
    kept = _seen(reader, session.id, call)
    if why not in (goaldialogs.NO_DIALOG, SCRIPT) or not isinstance(drawn, selectbox.Box):
        if kept is not None:
            kept.last = None
            if drawn is not None or kept.shown is None:  # a part of a frame proves nothing, as no question does
                kept.gone = 0
            elif not (why == SCRIPT and _editing(lines)):  # the editor of his own answer is the dialog's own
                kept.gone += 1
                if kept.gone == GONE_LOOKS:  # the question gone while its call waits
                    kept.advance()
        if why == goaldialogs.NO_DIALOG and isinstance(drawn, str) and selectbox.at_foot(lines):
            return unknown("screen-unfit"), drawn  # a dialog that waits on John and is not whole
        return found, why
    if call is None:
        return unknown("screen-unfit"), "match"
    digest = digest_of(drawn)
    kept.gone = 0
    if kept.shown is not None and kept.shown != digest:  # another dialog after a question: the next is another
        kept.advance()
    asked = asked_on(call[0], call[1], reading.waiting_at, drawn, kept.seq)
    if kept.last != asked:  # the first look that shows it so: the next one decides
        kept.last = asked
        return unknown(ONCE), None
    kept.shown = digest
    return Reading("pending", asked), None
