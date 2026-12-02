"""Router cards to items (design §4.3 rows 1 to 8, 12 and 13, §4.9, §6.11; contracts C1, C8.1, C8.2).

A card is a row of the router's store: a menu, a review, a goal draft, a prose yes/no or a permission dialog, as the
router parsed it from its session's pane, the options keyed "1", "2", ... (C8.1). `shape_card` makes one row a `qna:`
item. Every text it takes from the row, the catalog or the transcript is sanitized before it is shaped or assessed
(§12.2 item 2, C0.4). The raw text is read only to foresee the router's own checks of it: the joins' comparison of
labels and the custom-choice test (C8.2).

A Claude menu is answerable only while its transcript holds exactly the question the pane shows, with labels that match
the pane's in order (§4.9). `join_claude` compares each label as the item will show it with the pane's label as the
router stored it, by `labels_match`: the comparison R1 makes when John answers (C8.2), so that the gateway and the
router agree by construction. A Pi or Codex card rests on the router's own parse, since the transcript readers return
no questions for those tools. On any card, an option whose label the sanitizer changes is disabled, since R1 would
refuse that label as served; on a Claude menu the join fails on it first. A call's `tool_use_id` is served only in the
form the transcript reader gives one, and a result that names any other joins nothing.

A multi-select menu is one the router cannot drive (DISCORD-QNA.md:70), whatever its labels, so its card is a poll that
needs the pane, shown and never hidden (§4.3 row 13). Only the transcript says which questions are multi-select, since
the router's parse does not tell them apart: `join_claude` refuses one, says why, and keeps its place in its form.
"""
import re
from dataclasses import dataclass

from agent_inbox.clock import ts
from agent_inbox.copycaps import NONE, Capabilities
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.scanstate import host_of
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.shape.common import asker_block, names_terminal
from agent_inbox.shape.escapes import card_escapes, permission_options
# The menu's escapes and C8.2's normalization are shape.risk's, imported and never copied, so that the cards and the
# risk report drop the same options (ruling s1120-8).
from agent_inbox.shape.risk import ESCAPES, assess, is_escape, norm_label
from agent_inbox.vocab import ANSWER_IN_PANE, NEEDS_PANE_FOR_NOW, RECEIPTS, REFUSALS

# The router's pattern for an option it will not type, since choosing one opens a text field (discord_qna.py:21-22,
# copied). R1 refuses such a choice (C8.2 step 7).
CUSTOM_CHOICE = re.compile(
    r"type something|chat about|\bother\b|\bcustom\b|write your own answer|none of the above", re.I)

# The lines a card shows (C1.2, C11): each escape's reason (C1.7; `escapes.card_escapes`); the mark, and each
# option's reason, of a card whose join failed (§4.9; the line C8.2's label_mismatch refusal shows too), which is also
# the reason of a Pi or Codex option whose label the sanitizer changed; C11.1's needs_pane line (vocab's
# ANSWER_IN_PANE), the mark of a permission dialog that R8 cannot answer (§4.3 rows 7 and 8) and the mark, and each
# option's reason, of a multi-select menu (row 13); and C11.1's line for an option the router cannot type.
# NEEDS_PANE_FOR_NOW is the mark, and each option's reason, of every card while the approved copy lacks R1 (C8.9).
_LABELS_DIFFER = RECEIPTS[("refused", "label_mismatch")]
_CHOICE_NEEDS_PANE = REFUSALS["choice_needs_pane"][1]

_RECOMMENDED = "(Recommended)"  # what ends the label of the option Claude recommends (C1.2)
_REVIEWS = ({"1": "Submit answers", "2": "Cancel"}, {"1": "Submit these answers"})  # Claude's review, then Pi's
# A yes/no menu's two options begin with one of these words, whole: "Yes, ship it" affirms and "Yesterday" does not.
_AFFIRMING = re.compile(r"(?:Yes|Confirm|Submit|Approve|Proceed|Allow)\b")
_REFUSING = re.compile(r"(?:No|Cancel|Deny|Reject)\b")
_CONFIRM = re.compile(r"Confirm\b")
_UNJOINED_TOOLS = ("pi", "codex")  # whose cards rest on the router's own parse (§4.9)
# A tool_use_id as `thread_transcript.py` reads one: Claude's `toolu_`, then the characters of the reader's TOKEN,
# `[A-Za-z0-9_.-]`, 160 in all at most (director/thread_transcript.py:36).
_TOOL_USE_ID = re.compile(r"toolu_[A-Za-z0-9_.-]{1,154}")
_READS = ("pending", "completed")  # `thread_transcript.py`'s outcomes of a `question` read that read the transcript
FLOORS = {"permission": ("risky", "permission-dialog"), "prose-yesno": ("risky", "prose-yesno")}  # §4.6
PERMISSION_ASK = "Do you want to proceed?"  # the line below a permission dialog's command
# A Claude card's context from its pane (`pane_context`; the whole-branch review's F9): at most this many lines above
# its block, which a capture's 2,000 lines of scrollback would otherwise fill; the marks that open an agent's message
# in Claude's pane, ⏺ and ●, and a prompt John typed, ❯ or >, as agent-deck's screen reader takes them
# (internal/slashcmd/screen.go); and what stands between the block and the message: a form's tabs (` ☐ Policy`,
# `←  ☒ Policy  ✔ Submit  →`) and a rule, as the router's review parse reads them (discord_qna.py at 8f14fb9).
CONTEXT_LINES = 40
_BULLETS = ("\u23fa", "\u25cf")
_PROMPTS = ("\u276f ", "> ")
_TAB_HEADER = re.compile(r"\s*(?:\u2190\s*)?[\u2610\u2611\u2612\u2714]\s")
_RULE = re.compile(r"\s*[\u2500\u2501]+(?:\s+[\w .()-]+\s+[\u2500\u2501]+)?\s*")


@dataclass(frozen=True)
class JoinResult:
    """What `join_claude` found. When `ok`: the question's 0-based index in its call (for a review step, the number of
    the call's questions); the form's steps, its questions and then the review, or None for a call of one question,
    which is no form; the call's `tool_use_id`; and for a question, its labels as the item shows them, sanitized and
    with one trailing `(Recommended)` removed, their descriptions, sanitized, and the index of the recommended label,
    None unless exactly one is marked. A review step shows the snapshot's own labels, so its join carries none.
    `multi_select` is set only on a join refused because its question is multi-select, so that the card can say why it
    needs the pane (§4.3 row 13); such a join carries the question's index, the form's steps and the call's
    `tool_use_id` as a question's does, so that the step keeps its place in its form (row 12; the coordinator's ruling
    on Task 20), and no labels."""
    ok: bool
    question_index: int | None
    steps: int | None
    tool_use_id: str | None
    labels: tuple[str, ...]
    descriptions: tuple[str | None, ...]
    recommended: int | None
    multi_select: bool = False


_NO_JOIN = JoinResult(False, None, None, None, (), (), None)


def labels_match(shown: str, snapshot_label: str) -> bool:
    """C8.2's rule, as R1 applies it to the label John chose: normalized by `norm_label`, the labels are equal, or the
    snapshot's label followed by one space begins the shown one, since the pane showed only the first line of a label
    that wrapped."""
    shown, pane = norm_label(shown), norm_label(snapshot_label)
    return shown == pane or shown.startswith(pane + " ")


def _real_options(snapshot: dict) -> list[tuple[str, str]]:
    """The snapshot's options as (key, label), the label as the router stored it and in its order, the menu's escapes
    left out. The escape is told by the sanitized label, so that no invisible character passes one off as an option."""
    return [(key, label) for key, label in snapshot["options"].items() if not is_escape(sanitize(label))]


def classify(snapshot: dict) -> tuple[str, str]:
    """A card's `(source, kind)` (C1.3), from what the router's parse recorded: a permission dialog and a prose yes/no
    by their flags, a review by its exact options, a Pi goal draft by its confirmation and its first option, and
    anything else a menu, a yes/no when exactly two real options remain, the first affirming and the second refusing
    (§4.1), and otherwise a poll."""
    options = snapshot["options"]
    if snapshot.get("command_permission"):
        return "permission", "yesno"
    if snapshot.get("reply_mode") == "text":
        return "prose-yesno", "yesno"
    if options in _REVIEWS:
        return "review", "yesno"
    labels = [sanitize(label) for label in options.values()]
    if snapshot.get("tool") == "pi" and snapshot.get("confirmation") and labels and _CONFIRM.match(labels[0]):
        return "goal-draft", "yesno"
    real = [sanitize(label) for _, label in _real_options(snapshot)]
    if len(real) == 2 and _AFFIRMING.match(real[0]) and _REFUSING.match(real[1]):
        return "menu", "yesno"
    return "menu", "poll"


def _dicts(value: object) -> bool:
    return isinstance(value, list) and all(isinstance(entry, dict) for entry in value)


def _pending_calls(transcript: dict) -> list[dict] | None:
    """The pending AskUserQuestion calls of a `question` result, as `thread_transcript.py` gives them: each with its
    `tool_use_id`, in the form the reader gives one (`_TOOL_USE_ID`), and its `questions`; each question with its
    text, its `options` and, if it has one, its boolean `multiSelect`, as Claude wrote it; each option with a `label`
    and, if it has one, a `description`. The texts, the labels and the descriptions are text. A held read has none,
    nor has the launcher's failure, which lacks the key. None for anything else: a result in another shape joins
    nothing, so that no item serves an id the reader would not have given."""
    calls = transcript.get("pending_questions", [])
    if not (_dicts(calls) and all(isinstance(call.get("tool_use_id"), str)
                                  and _TOOL_USE_ID.fullmatch(call["tool_use_id"]) and _dicts(call.get("questions"))
                                  for call in calls)):
        return None
    for question in (question for call in calls for question in call["questions"]):
        if not (isinstance(question.get("question"), str) and isinstance(question.get("multiSelect", False), bool)
                and _dicts(question.get("options"))
                and all(isinstance(choice.get("label"), str) and isinstance(choice.get("description"), str | None)
                        for choice in question["options"])):
            return None
    return calls


def pending_calls(result: dict) -> list[dict] | None:
    """The calls that a `question` read shows pending, for withdrawal's rule 7 (C1.8): the read's `pending_questions`
    when it read the transcript, its `outcome` `pending` or `completed`, and names them, in the form the join takes
    them in (`_pending_calls`), an empty list for a transcript with no call pending. None for anything else, which
    proves nothing of any call: a held read, the launcher's failure, any other outcome, a result that lacks the key,
    and a list out of the reader's form."""
    if result.get("outcome") not in _READS or "pending_questions" not in result:
        return None
    return _pending_calls(result)


def _unmarked(label: str) -> str:
    """`label` with one trailing `(Recommended)` removed, and the white space before it; any other label as it is."""
    head = label.rstrip()
    return head.removesuffix(_RECOMMENDED).rstrip() if head.endswith(_RECOMMENDED) else label


def join_claude(snapshot: dict, transcript: dict, review: bool = False) -> JoinResult:
    """The join of §4.9 between a Claude card and its session's transcript, read by `thread_transcript.py`'s `question`.

    A question joins when exactly one question of the pending calls has the snapshot's question as its text, the two
    normalized alike, and its labels match the snapshot's real ones in number and in order: each label as the item will
    show it (sanitized, one trailing `(Recommended)` removed) against the pane's label as the router stored it, by
    `labels_match`. R1 makes that comparison when John answers (C8.2), so a label the sanitizer changes fails here, as
    it would there. That question joins nothing if it is multi-select, whatever its labels, and the result says so,
    with the question's place in its call: the router cannot drive such a menu (DISCORD-QNA.md:70), so its card needs
    the pane (§4.3 row 13), as a step of its form (row 12). A review step joins when exactly one pending call asks two
    or more questions, and its index is their number. Anything else joins nothing."""
    calls = _pending_calls(transcript)
    if calls is None:
        return _NO_JOIN
    if review:
        forms = [call for call in calls if len(call["questions"]) >= 2]
        if len(forms) != 1:
            return _NO_JOIN
        count = len(forms[0]["questions"])
        return JoinResult(True, count, count + 1, forms[0]["tool_use_id"], (), (), None)
    asked = norm_label(snapshot["question"])  # C8.2's normalization: for a question, its white space
    found = [(call, index) for call in calls for index, question in enumerate(call["questions"])
             if norm_label(question["question"]) == asked]
    if len(found) != 1:
        return _NO_JOIN
    call, index = found[0]
    count = len(call["questions"])
    steps = count + 1 if count > 1 else None
    if call["questions"][index].get("multiSelect", False):
        return JoinResult(False, index, steps, call["tool_use_id"], (), (), None, multi_select=True)
    choices = call["questions"][index]["options"]
    labels = [sanitize(choice["label"]) for choice in choices]
    shown = [_unmarked(label) for label in labels]
    pane = [label for _, label in _real_options(snapshot)]
    if len(shown) != len(pane) or not all(map(labels_match, shown, pane)):
        return _NO_JOIN
    marked = [position for position, (label, plain) in enumerate(zip(labels, shown)) if plain != label]
    return JoinResult(True, index, steps, call["tool_use_id"], tuple(shown),
                      tuple(sanitize(choice["description"]) if choice.get("description") else None
                            for choice in choices),
                      marked[0] if len(marked) == 1 else None)


def _block_start(lines: list[str]) -> int | None:
    """The line at which a Claude card's block opens in its pane, found as the router finds it (discord_qna.py's parse
    at 8f14fb9): a review's last `Review your answers`, where it stands below the last `Enter to select`, else the
    first of the boxed lines (`│`) last before the last `Enter to select`. None where the pane shows no block."""
    ends = [n for n, line in enumerate(lines) if "Enter to select" in line]
    reviews = [n for n, line in enumerate(lines) if line.strip() == "Review your answers"]
    if reviews and (not ends or reviews[-1] > ends[-1]):
        return reviews[-1]
    boxed = [] if not ends else [n for n in range(max(0, ends[-1] - 90), ends[-1])
                                 if lines[n].lstrip().startswith("\u2502")]
    if not boxed:
        return None
    start = boxed[-1]
    while start > 0 and lines[start - 1].lstrip().startswith("\u2502"):
        start -= 1
    return start


def pane_context(pane: str | None) -> str | None:
    """A Claude menu's or review's context, from its session's pane as captured: the agent's latest message above its
    block, where the router's body is the block alone (the whole-branch review's F9), so that the item shows the
    agent's background and does not show the menu twice. Above the block (`_block_start`), the form's tabs, a rule
    and blank lines are left out, and of the last CONTEXT_LINES lines left, those after the newest prompt John typed
    are taken, from the agent's newest message among them (`⏺`, `●`); the escape sequences are stripped and the text
    sanitized, as a page's pane text is (§12.2 item 2, C0.4). None where no pane is given, the pane shows no block, or
    nothing of the agent's stands above it, an earlier turn's message before that prompt included: the card then
    keeps the router's body."""
    if not pane:
        return None
    lines = strip_ansi(pane).splitlines()
    start = _block_start(lines)
    if start is None:
        return None
    above = lines[:start]
    while above and (not above[-1].strip() or _TAB_HEADER.match(above[-1]) or _RULE.fullmatch(above[-1])):
        above.pop()
    above = above[-CONTEXT_LINES:]
    prompts = [n for n, line in enumerate(above) if line.strip().startswith(_PROMPTS)]
    bullets = [n for n, line in enumerate(above) if line.lstrip().startswith(_BULLETS)]
    if prompts and (not bullets or bullets[-1] < prompts[-1]):
        return None  # John's prompt, with nothing of the agent's after it
    text = sanitize("\n".join(above[bullets[-1]:] if bullets else above)).strip("\n")
    return text if text.strip() else None


def permission_command(body: str) -> str:
    """A permission dialog's command: its body above the last `Do you want to proceed?` line, verbatim but for the blank
    lines at either end. A body without that line is all command, so that nothing of it is hidden."""
    lines = body.split("\n")
    asks = [index for index, line in enumerate(lines) if line.strip() == PERMISSION_ASK]
    above = lines[:asks[-1]] if asks else lines
    kept = [index for index, line in enumerate(above) if line.strip()]
    return "\n".join(above[kept[0]:kept[-1] + 1]) if kept else ""


# What pi-ask-user draws under a question whose context it has folded away (its `buildContextDisplayLines`:
# `Context (${n} lines) \u2014 ${key} expand`, the key `ctrl+e`, or `ctrl+x` or `ctrl+y` where that one is taken),
# at the end of what the scanner read as the question; the dash as the box draws it, or as a terminal made it plain.
_PI_CONTEXT_HINT = re.compile(r"\s*Context \(\d+ lines\) (?:\u2014|\u2013|--?) ctrl\+[exy] expand\s*\Z")


def _question(snapshot: dict) -> str:
    """The card's question as the router's snapshot gives it; for a Pi card without the line that pi-ask-user's box
    itself draws under a question for a context folded away (`_PI_CONTEXT_HINT`), which is the box's own and no
    word of the question. A question that is that line and nothing else is kept as it is."""
    question = snapshot["question"]
    if snapshot.get("tool") != "pi" or not isinstance(question, str):
        return question
    return _PI_CONTEXT_HINT.sub("", question) or question


@names_terminal
def shape_card(row: RouterRow, *, join: JoinResult | None, session: Session | None, positron_hosts: tuple[str, ...],
               first_id: str | None = None, first_created: float | None = None, capture: str | None = None,
               caps: Capabilities = NONE, bound: bool = False) -> dict:
    """The `qna:` item of a router row: all of it but `seq`, `rev`, `display_digest` and `tag`, which the store fills.

    `join` is `join_claude`'s result for a Claude menu or review step, made with `review` for a review, and None where
    none was made. Such a card is answerable only while its join holds: without one, every option is disabled and the
    item needs the pane (§4.9). A menu whose join was refused as multi-select is a poll that needs the pane, whatever
    its labels (§4.3 row 13), and takes the join's index, step and `tool_use_id` as a joined one does. No other card
    needs a join, and none given to it is read. On every card, an option whose label the sanitizer changed is disabled
    with the line of a failed join, whatever its tool and its kind (the coordinator's rulings on Task 20, M4, and on
    Task 20c). `session` is the catalog's row for the card's session, None when the catalog lacks it. A form's later
    step names its first tab: `first_id` gives the item its id and `first_created` its `since` (§4.3 row 12, §6.11).
    `capture` is the session's pane as the engine captured it for the row's fingerprint, None for none: a Claude
    menu's or review's context is the agent's message above its block in it (`pane_context`; the whole-branch
    review's F9), as pane text, and every other card's, or one whose capture gives none, is the router's body.

    `caps` are the approved copy's capabilities (C8.9), NONE by default, which fails closed: without R1 every option is
    disabled and the card needs the pane for now. `bound` says that the card's session's chat holds an active
    discussion binding. The escapes are C1.2's (`escapes.card_escapes`). A permission dialog never serves an
    always-allow row; with R8 and its one-time marks it serves only its one-time Yes and its No and is answerable,
    and otherwise it needs the pane (`escapes.permission_options`)."""
    snapshot = row.snapshot
    source, kind = classify(snapshot)
    real = _real_options(snapshot)
    in_pane = False  # a permission dialog that only the pane can answer
    if source == "permission":
        real, in_pane = permission_options(row.id, snapshot, real, caps)
    parsed_only = snapshot.get("tool") in _UNJOINED_TOOLS  # a Pi or Codex card: its labels are the pane's, sanitized
    needs_join = source in ("menu", "review") and not parsed_only
    joined = join if needs_join and join is not None and join.ok else None
    if joined is not None and len(joined.labels) != (len(real) if source == "menu" else 0):
        joined = None  # a join made for another step, or of another snapshot
    failed = needs_join and joined is None
    # A failed join reads "Labels differ" (§4.9), but for a menu refused as multi-select: the router cannot drive that
    # menu, so it is a poll that needs the pane however its labels read (§4.3 row 13).
    multi_select = failed and source == "menu" and join is not None and join.multi_select
    unjoined = ANSWER_IN_PANE if multi_select else _LABELS_DIFFER
    step = joined if joined is not None else join if multi_select else None  # what places the card in its call
    location = sanitize(row.location)
    item = blank_item(f"qna:{first_id or row.id}", "poll" if multi_select else kind, source, host_of(location))

    # The asker is the catalog's session, else what the row's location and identity say; its host is the location's.
    item["asker"].update(asker_block(session, location, row.identity))
    item["positron"] = is_positron(session, item["asker"]["host"], positron_hosts)

    if joined is not None and source == "menu":
        shown = [(key, pane, label, description, position == joined.recommended)
                 for position, ((key, pane), label, description)
                 in enumerate(zip(real, joined.labels, joined.descriptions))]
    else:
        shown = [(key, pane, sanitize(pane), None, False) for key, pane in real]
    options = []
    for key, pane, label, description, recommended in shown:
        # What the router cannot type is what its pattern finds in the pane's label as stored (C8.2 step 7). R1 then
        # compares the label as served with the pane's as stored (step 8), so a label that the sanitizer changes is
        # disabled beforehand on every card, as a Claude label that would fail its join is (the coordinator's rulings
        # on Task 20, M4, and on Task 20c).
        if not caps.r1:
            reason = NEEDS_PANE_FOR_NOW
        elif failed:
            reason = unjoined
        elif CUSTOM_CHOICE.search(pane):
            reason = _CHOICE_NEEDS_PANE
        elif sanitize(pane) != pane:
            reason = _LABELS_DIFFER
        else:
            reason = None
        options.append(option(key, label, description, recommended, enabled=reason is None, disabled_reason=reason))

    ask, body = sanitize(_question(snapshot)), sanitize(snapshot["body"])
    context = (pane_context(capture) if needs_join else None) or body
    command = {"text": permission_command(body), "warning": None, "clipped": False} if source == "permission" else None
    floor, floor_rule = FLOORS.get(source, ("routine", None))
    item.update(since=ts(row.created if first_created is None else first_created), ask=ask, context=context,
                context_format="pane", options=options, command=command, fingerprint=row.fingerprint,
                risk=assess(ask=ask, options=options, command=None if command is None else command["text"],
                            context=context, floor=floor, floor_rule=floor_rule))
    item["escapes"] = card_escapes(source, snapshot, joined=joined is not None, multi_select=multi_select,
                                   tool=snapshot.get("tool"), listed=session is not None, bound=bound, caps=caps,
                                   row_pending=row.status == "pending")
    if source != "prose-yesno":  # a native modal holds its session; a prose yes/no only if declared (§4.5)
        item["blocking"] = {"value": True, "how": "modal", "blocks": None}
    item["native"].update(router_id=row.id, router_status=row.status,
                          question_index=0 if step is None else step.question_index,
                          tool_use_id=None if step is None else step.tool_use_id, location=location)
    if step is not None and step.steps is not None:  # a review step's index is the questions' number: the last step
        item["form"] = {"step": step.question_index + 1, "steps": step.steps, "review": source == "review"}
    # A permission dialog that R8 cannot answer is refused by the answer call's needs_pane check (§4.3 rows 7 and 8).
    item["marks"]["needs_pane"] = (NEEDS_PANE_FOR_NOW if not caps.r1 else ANSWER_IN_PANE if in_pane
                                   else unjoined if failed else None)
    return item
