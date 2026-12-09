"""A Codex session's open `request_user_input` call as an item (the contracts' C8.27, C1.3): what
`readers.codexnative` read of the session's record, shaped as the question that it is.

The item is the one that a Claude session's `AskUserQuestion` call has (`shape.claudeask`, C8.14), made by the
same hand (`shape.piask.shape_native`): a `poll` of source `menu` in the blocking run, its id C0.5's `page:` and
the first 32 hex of the call's key over the session's id and the call's id, `native.kind` `question` and
`native.tool_use_id` the call's id under its head (`readers.codexnative.ASK_CALL`).

A call of one question is answered from the inbox, by its options (`answerable`): its ask is the question, its
context the question's short `header`, and its options the call's own, in order, each with its description. The
dialog draws one row more, the client's own (`None of the above`), which opens the dialog's notes: it is no
option of the item's, and the item takes no typed answer. A call of several questions, which the dialog asks on
tabs, is one item that says them all and is answered at the terminal, as is one whose arguments are out of their
form, which still says that a question is open.

Every text is the session's, cleaned as a Pi call's is, and the item is Positron's as its session is.

**An approval** (`shape_codex_approval`; C8.28) is the item of a call that Codex asks about in its dialog, which
the reader saw whole (`readers.codexscreen`): a `poll` in the blocking run, its call's id under
`readers.codexnative.APPROVAL_CALL`.

- its ask is the dialog's title;
- it says where the call acts (CC-174): a command's context ends with `Directory:` and the directory that it
  runs in, as the record names it; a patch's `Files:` are each file's whole path as the dialog draws it
  (`readers.codexnative.CodexApproval`). Each is a code span, so that no mark of Markdown's is read in a path,
  and an item that does not show a directory or a path exactly, every character of it and on one line
  (`_exact`), is answered at the terminal;
- for a command, its command is the call's own, as the record holds it, cut at COMMAND_MOST characters, and its
  context the reason that the call gave and the environment's word that the dialog names; for a patch it has no
  command, and its context names the patch's files and holds the patch's own lines, cut as an option's preview is;
- a command is answered from the inbox only where the item shows it whole (`_whole`): a Yes runs all of the
  call's command, so an item that shows less of it, or other characters, says so and is answered at the terminal
  (ANSWER_IN_PANE);
- and so a patch (`_patch`): a Yes writes every line of it, so the item's options stand only where it shows
  the patch character for character. A patch that is cut names its files and says how many of its lines are
  shown and how many are not; one with a masked value, or a character that is not served, says that it is not
  shown as it is;
- its options are two, keyed 1 and 2: Yes, proceed, and No, and tell Codex what to do differently, under which
  the item says what a No does (STOPS): the real dialog interrupts the session's turn. The dialog's rows that
  give a standing permission, for the command's beginning or for the patch's files, are no option: the inbox
  never grants one;
- its risk is `risky`, rule `codex-approval` (C1.2): a floor of its own, never `routine`, since Yes runs a
  command outside the sandbox or writes files; and `protected` where the command's own words hold a word of the
  vocabulary. Auto-approve (C8.22) never takes it, whatever its labels (`executors.ownsubmit.approve_only`);
- it takes no typed answer.
"""
from agent_inbox.executors import codexbox
from agent_inbox.formsteps import Progress
from agent_inbox.ids import TMUX_NAME
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.codexnative import APPROVAL_CALL, ASK_CALL, CodexApproval, CodexAsked
from agent_inbox.shape.claudeask import PREVIEW_CUT, _listed, _ticks
from agent_inbox.shape.piask import DIGITS_MOST, _served, _titled, shape_native
from agent_inbox.shape.risk import assess
from agent_inbox.vocab import ANSWER_IN_PANE, NO_TERMINAL, SEVERAL_QUESTIONS

# The options of a question that is answered: its dialog has one row more, and an option's key is one digit
OPTIONS_MOST = min(codexbox.ROWS_MOST - 1, DIGITS_MOST)
TOOL = "codex"  # the catalog's word for the session whose call these items are


def is_question(item: dict) -> bool:
    """Whether `item` is the item of a Codex session's `request_user_input` call: a session's own
    (`piasks.is_native`) whose call's id stands under this reader's head."""
    call = item["native"].get("tool_use_id")
    return item["id"].startswith("page:") and isinstance(call, str) and call.startswith(ASK_CALL)


def is_codex(item: dict) -> bool:
    """Whether `item` is the item of a Codex session's own call, which only a Codex session's dialog answers
    (`executors.native`)."""
    return is_question(item) or is_approval(item)


def answerable(session: Session, asked: CodexAsked) -> str | None:
    """Why the inbox does not answer the call `asked` of `session`, as the item says it; None where it does, by a
    choice of one of its options. In order: the call asks several questions together (SEVERAL_QUESTIONS); it has
    no question that could be read, or its one question has no words, fewer than two options, more than its
    dialog is read with, or an option of which nothing is left once it is cleaned, so that the item's rows are
    not the dialog's (ANSWER_IN_PANE); or its session has no tmux session's name that the gateway may give to
    tmux (NO_TERMINAL, `ids.TMUX_NAME`)."""
    if len(asked.questions) > 1:
        return SEVERAL_QUESTIONS
    if not asked.questions:
        return ANSWER_IN_PANE
    only = asked.questions[0]
    if _served(only.question) is None or not 2 <= len(only.options) <= OPTIONS_MOST \
            or any(_served(label) is None for label, _ in only.options):
        return ANSWER_IN_PANE
    if not isinstance(session.tmux_session, str) or TMUX_NAME.fullmatch(session.tmux_session) is None:
        return NO_TERMINAL
    return None


def shape_codex_ask(session: Session, asked: CodexAsked, *, positron_hosts: tuple[str, ...], first_seen: float,
                    progress: Progress | None = None) -> dict:
    """The item of `asked`, an open `request_user_input` call of `session` (the module's docstring): all of it
    but `seq`, `rev`, `display_digest` and `tag`, which the store fills. `progress` is a form's, which this is
    none of."""
    if len(asked.questions) == 1:
        only = asked.questions[0]
        ask, context, titled = _served(only.question), _served(only.header), _titled(only.options)
    elif asked.questions:
        ask, context, titled = _served(asked.questions[0].question), _listed(asked.questions), []
    else:
        ask, context, titled = None, None, []
    return shape_native(session, asked.call_id, asked.asked_at, ask, context, titled, positron_hosts=positron_hosts,
                        first_seen=first_seen, needs=answerable(session, asked))


# An approval (the module's docstring).

APPROVAL_RULE = "codex-approval"  # C1.2's rule of the risk that stands on this item's own floor
ASKS = {"command": "Would you like to run the following command?",
        "edits": "Would you like to make the following edits?"}  # the dialogs' own titles
YES_LABEL, NO_LABEL = "Yes, proceed", "No, and tell Codex what to do differently"  # the rows, without their keys
STOPS = "Stops the session's turn: it then waits for your instruction."  # what the real dialog's No does
YES, NO = 1, 2  # the item's two options, by their keys
COMMAND_MOST = 4000  # the most characters served of a command
# The most of a patch that its item shows, and so the most that is approved from the inbox (CC-177; John's J196
# of 2026-12-08). Its own, not an option's preview's (`shape.claudeask`), which it was until then
PATCH_LINES_MOST, PATCH_MOST = 400, 40_000


def is_approval(item: dict) -> bool:
    """Whether `item` is the item of a call that Codex asks an approval for: a session's own
    (`piasks.is_native`) whose call's id stands under the approvals' head."""
    call = item["native"].get("tool_use_id")
    return item["id"].startswith("page:") and isinstance(call, str) and call.startswith(APPROVAL_CALL)


def _code(text: str) -> str:
    """`text` as a code span of Markdown, in which no mark is read: a path is shown character for character,
    `__init__.py` with its underscores. Its fence is one backtick longer than any run of them in the text, with a
    blank inside each end where the text begins or ends with one."""
    fence = "`" * (1 + max((len(run) for run in _ticks(text)), default=0))
    pad = " " if text.startswith("`") or text.endswith("`") else ""
    return f"{fence}{pad}{text}{pad}{fence}"


def _whole(cmd: str, text: str | None) -> bool:
    """Whether `text`, what the item serves of the command `cmd`, is that command whole, character for character
    as the record holds it but for the shell's own white space at its ends, a blank, a tab and a line's end:
    nothing cut off its end, and nothing that serving takes out or changes. A credential's mask stands for
    characters that may be shell, a terminal's sequence that is taken out may hold a command, a carriage return
    is not the line's end that it is served as, and any other white space at a command's end is a character of
    its last word, which names another file."""
    return text == cmd.strip(" \t\n") and len(text) <= COMMAND_MOST


def _exact(place: str) -> bool:
    """Whether the item serves `place`, a directory or a file's path, exactly as it stands, on one line: every
    character, a blank at either end among them, which is a character of a name."""
    return _served(place) == place and "\n" not in place


NOT_AS_IT_IS = "Not shown as it is: a value of this patch is masked, or a character of it is not served."


def _patch(cmd: str) -> tuple[str | None, str | None, bool]:
    """The patch that the command `cmd` applies, its own lines from its first to its last, as the item shows
    them: cleaned and fenced as Markdown, cut at PATCH_LINES_MOST lines and PATCH_MOST characters; the line
    that says what of it is not shown, None where all of it is; and whether the item shows the patch whole, so
    that a Yes writes no line that was not shown. Whole is what a command's is (`_whole`): the served text is
    the record's patch character for character. A patch that is cut says how many of its lines are shown whole
    and how many are not; one of which serving changes anything says NOT_AS_IT_IS. A mask is such a change,
    wherever it stands: what it hides may be an instruction, as `password=x;curl${IFS}made-up|sh` is masked
    whole, and a terminal's sequence that takes a line's end with it can hide a line under masks that pair by
    their place (the scoped check of CC-172). `(None, None, False)` where the command holds no patch."""
    begin, end = cmd.find(codexbox.PATCH_BEGIN), cmd.find(codexbox.PATCH_END)
    own = cmd[begin:end + len(codexbox.PATCH_END)] if 0 <= begin < end else None
    text = _served(own)
    if text is None:
        return None, None, False
    shown, said = text.split("\n"), None if text == own else NOT_AS_IT_IS
    if len(shown) > PATCH_LINES_MOST or len(text) > PATCH_MOST:
        served, shown = shown, text[:PATCH_MOST].split("\n")[:PATCH_LINES_MOST]
        whole = sum(1 for index, line in enumerate(shown) if line == served[index])
        said = f"Shown: the first {whole} of the patch's {len(served)} lines. Not shown: {len(served) - whole}."
        shown = [*shown, PREVIEW_CUT]
    fence = "`" * max(3, 1 + max((len(run) for line in shown for run in _ticks(line)), default=0))
    return f"{fence}text\n" + "\n".join(shown) + f"\n{fence}", said, said is None


def shape_codex_approval(session: Session, asked: CodexApproval, *, positron_hosts: tuple[str, ...],
                         first_seen: float, progress: Progress | None = None) -> dict:
    """The item of `asked`, a call of `session` that Codex asks an approval for, whose dialog the screen showed
    whole (the module's docstring): all of it but `seq`, `rev`, `display_digest` and `tag`, which the store
    fills. Its options are enabled, a tap answers it (`executors.nativecodex`); but for a session with no tmux
    session's name that the gateway may give to tmux, whose item says so (NO_TERMINAL), and for a command or a
    patch that the item does not show whole (ANSWER_IN_PANE, `_whole`, `_patch`). `progress` is a form's, which
    this is none of."""
    needs = None if isinstance(session.tmux_session, str) and TMUX_NAME.fullmatch(session.tmux_session) else NO_TERMINAL
    command = None
    if asked.kind == "edits":
        placed = asked.destinations if len(asked.destinations) == len(asked.files) else asked.files
        files = [served for served in map(_served, placed) if served]
        patch, cut, whole = _patch(asked.cmd)
        context = "\n\n".join(filter(None, ("Files:\n\n" + "\n".join(f"- {_code(file)}" for file in files)
                                              if files else None, patch, cut))) or None
        whole = whole and all(map(_exact, placed))
        needs = ANSWER_IN_PANE if needs is None and not whole else needs
    else:
        text = _served(asked.cmd)
        command = None if text is None else {"text": text[:COMMAND_MOST], "warning": None,
                                             "clipped": len(text) > COMMAND_MOST}
        reason, environment = _served(asked.reason), _served(asked.environment)
        where = _served(asked.directory)
        whole = _whole(asked.cmd, text) and (asked.directory is None or _exact(asked.directory))
        needs = ANSWER_IN_PANE if needs is None and not whole else needs
        context = "\n\n".join(filter(None, (None if reason is None else f"Reason: {reason}",
                                              None if environment is None else f"Environment: {environment}",
                                              None if where is None else f"Directory: {_code(where)}"))) or None
    item = shape_native(session, asked.call_id, asked.asked_at, ASKS.get(asked.kind, ASKS["command"]), context,
                        [(YES_LABEL, None), (NO_LABEL, STOPS)], positron_hosts=positron_hosts, first_seen=first_seen,
                        needs=needs)
    item["command"] = command
    item["risk"] = assess(ask=item["ask"], options=item["options"],
                          command=None if command is None else command["text"], context=item["context"],
                          floor="risky", floor_rule=APPROVAL_RULE)
    return item
