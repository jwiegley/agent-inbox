"""Steward questions to items (design §4.3 row 11, §4.5, §4.6, §6.4, §12.4 B; contracts C1.2, C1.7, C8.5, C8.11).

A steward asks John through a Questions row of its LEDGER.md with rung `john`, and pages the question with the line its
turn ends with, `Q <q-id>: <text>: A <x>, B <y>?`, from its own conductor session (UX-7; SEC-5).
`shape_steward_question` makes one such question the item `stq:<steward>:<q-id>`: a poll with the line's letters in
the line's own words, the steward's detail above the line as its context, its protection and its default from the row,
and blocking while an Items row that waits names it. A question whose line was never captured is still an item, from
its row alone, with More on its bar (§12.4 B step 2).

A steward that has read S1 keeps a record of each question (C8.11), and a valid, open record of the current topic
fills what C8.11's table "What the record fills" gives it, and nothing else: each option's consequence and the star,
what the question blocks, whether it is time-sensitive, a floor of protection that only rises, and a default where
the row gives none. A record makes no item and closes none; without one the item is as it was before S1.

The steward takes the app's answers only once it has read S2 and S3 (C8.5, `ready`). Until then its options, Reply and
Drop are disabled under GATE_LINE, while Chat and More stay open, since `more` answers nothing (§6.4).

What a steward wrote is read raw (Task 16) and sanitized here, before anything is shaped or assessed (§12.2 item 2,
C0.4). The steward's name is held to C0.5's alphabet, and the item's id carries it verbatim, as `native.steward`,
`asker.steward` and `asker.conductor` do; its title and its topic are served as text, so they are sanitized as every
served string is, since a C0.5 name or a channel name can hold what the sanitizer masks (`sk-...-steward`).

The shaper takes only its own question's inputs: a line, a row or a record of another question, or a page from a pane
other than the steward's own conductor session (SEC-5), is a ValueError. Where the ledger cannot be read, a question
paged with no row fails closed: protected, as a row whose protection cannot be parsed (§4.6).
"""
import re

from agent_inbox.clock import ts, utc_hhmm
from agent_inbox.ids import QID, STEWARD
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.questionrecords import Record
from agent_inbox.readers.scanstate import Page, host_of
from agent_inbox.readers.stewards import QLine, QuestionRow, StewardFiles, parse_default_by, parse_q_line, ready
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.common import asker_block, names_terminal, needs_pane_escape
from agent_inbox.shape.risk import assess
# Withdrawal's one reading of a Questions row's `since` cell, which the deadline counts from too (M10).
from agent_inbox.withdrawal import _row_since

# The reason on the options, Reply and Drop of a steward that has not read S2 and S3 (C1.7). C11.1's refusal of an
# answer to such a steward, `steward_not_ready`, is the same line with a period.
GATE_LINE = "Answer at the terminal or on Discord: the steward has not read the app's label yet"

# The steward's recommendation in its detail: the word in any case, then a capital letter, which only an option's is.
_RECOMMENDATION = re.compile(r"(?i:recommend\w*):?\s+([A-D])\b")
# What negates a recommendation in its own clause, before the word, in any case: `not`, `n't` with either apostrophe,
# `never`, `cannot`, `no`, `nor` and `neither` (the whole-branch review's F18), the clause running from the last end of
# a sentence or a line before the word.
_NEGATION = re.compile(r"(?i)\b(?:not|never|cannot|no|nor|neither)\b|n['\u2019]t\b")
_CLAUSE_END = re.compile(r"[.;!?\n]")
_WAITING = ("blocked", "waiting-john")  # the Items states in which a row that names a question waits on it (§4.5)
# The risk a row's `protected` cell gives as written (§4.6); any other cell is unparsed, and fails closed.
_PROTECTION = {"yes": ("protected", "steward-protected"), "no": ("routine", None)}
_UNPARSED = ("protected", "steward-protection-unparsed")


def steward_line_and_detail(last_response: str | None, q_id: str) -> tuple[QLine | None, str]:
    """Question `q_id`'s line in the steward's last response and its detail: the response's last line that parses as
    that question's line (`parse_q_line`, its 4-hour form included), and the text above it, as written but for the
    blank lines at either end, "" when nothing stands above the line. `(None, "")` for no response, and for one with no
    such line, a line of another question included: a steward with more than one question open ends each turn with the
    line of one of them. The response is split into lines by `splitlines`, as the steward's receipt is found (Task 16),
    each line kept with its own ending, so that the detail is cut from the response and never rewritten; it is raw, and
    `shape_steward_question` sanitizes it."""
    lines = [] if last_response is None else last_response.splitlines(keepends=True)
    found = [(n, parsed) for n, line in enumerate(lines)
             if (parsed := parse_q_line(line)) is not None and parsed.q_id == q_id]
    if not found:
        return None, ""
    at, line = found[-1]
    above = lines[:at]
    kept = [n for n, text in enumerate(above) if text.strip()]
    if not kept:
        return line, ""
    return line, "".join(above[kept[0]:kept[-1]]) + above[kept[-1]].splitlines()[0]  # the last without its ending


def steward_detail(last_response: str | None, q_id: str) -> str | None:
    """The detail of question `q_id` in the steward's last response (`steward_line_and_detail`), None where the
    response holds no line of that question."""
    line, detail = steward_line_and_detail(last_response, q_id)
    return None if line is None else detail


def recommendation(detail: str | None) -> str | None:
    """The letter a detail recommends, as written: a capital A to D after `recommend`, `recommended` or
    `recommendation` in any case, an optional colon and white space, which no negation in its own clause before the
    word takes back (`_NEGATION`: "I don't recommend A", "Not recommended: A"), and the only letter so recommended. A
    small letter is none, so that "I recommend a pin" recommends nothing, and so are two letters, since a false mark
    would arm the full swipe (§5.6): no star is the reading that fails closed (the whole-branch review's F18). None for
    no detail, or none named."""
    if detail is None:
        return None
    letters = set()
    for found in _RECOMMENDATION.finditer(detail):
        ends = [end.end() for end in _CLAUSE_END.finditer(detail, 0, found.start())]
        if not _NEGATION.search(detail, ends[-1] if ends else 0, found.start()):
            letters.add(found[1])
    return letters.pop() if len(letters) == 1 else None


def _blocks(steward: StewardFiles, q_id: str) -> int:
    """How many Items rows wait on question `q_id` (§4.5): rows in state `blocked` or `waiting-john` that name the
    q-id, in any cell, as a whole token, with no letter, digit, underscore or hyphen beside it, so that `nix-40` and
    `nix-4-retry` do not name `nix-4`. Each cell is read as sanitized. A ledger that cannot be read names none."""
    if steward.ledger is None:
        return 0
    token = re.compile(rf"(?<![\w-]){re.escape(q_id)}(?![\w-])")
    return sum(1 for row in steward.ledger.items
               if sanitize(row.state) in _WAITING and any(token.search(sanitize(cell)) for cell in row.cells))


def _asked_at(row: QuestionRow, first_seen: float) -> float:
    """When the question of `row` was asked, from which a `default by` of `HH:MMZ` is counted: its `since` cell's
    `HH:MMZ`, the latest UTC instant with that time at or before `first_seen`, as withdrawal reads the cell against a
    question's lines (`withdrawal._row_since`), so that a question first seen after its deadline's time keeps its own
    day's deadline (M10 of the whole-branch review); `first_seen` for a cell in any other form."""
    asked = _row_since(sanitize(row.since), first_seen)
    return first_seen if asked is None else asked


def _escape(via: str, gate: str | None) -> dict:
    """An escape by `via`, open, or disabled with `gate` as its reason."""
    return {"enabled": gate is None, "via": via, "reason": gate}


def _consequences(record: Record) -> dict[str, str | None]:
    """The record's consequences by the letter of its own line's option, each as the steward wrote it."""
    return {letter: consequence for (letter, _), consequence in zip(record.qline.options, record.consequences)}


@names_terminal
def shape_steward_question(steward: StewardFiles, *, q_id: str, row: QuestionRow | None, qline: QLine | None,
                           page: Page | None, detail: str | None, session: Session | None,
                           positron_hosts: tuple[str, ...], first_seen: float, record: Record | None = None) -> dict:
    """The `stq:` item of question `q_id` of `steward`: all of it but `seq`, `rev`, `display_digest` and `tag`, which
    the store fills.

    `row` is the question's Questions row, None for a question paged with no row; `qline` its line, from the page or
    the steward's last response, None when neither holds it; at least one of the two is given. `page` is the
    scanner's page of the line, `detail` the text above the line in the last response (`steward_line_and_detail`),
    and `session` the catalog's row for the steward's own session, None when the catalog lacks it. `first_seen` is the
    item's `since` (C1.1); a `default by` of `HH:MMZ` is counted from when the row says the question was asked, read
    against it (`_asked_at`).

    The ask is the line's text, else the row's summary; the options are the line's letters and words, none without
    a line, and the option the detail recommends is marked. The context is the detail, as Markdown, else the row's
    summary, as plain text. The risk starts from the row's `protected` cell: `yes` is protected, `no` routine, and
    anything else protected as unparsed. A question with no row is routine only where the ledger was read and lacks
    the row; where the ledger could not be read it is protected as unparsed, with no deadline, no default and no Items
    row known to wait on it (§4.6: risk fails closed). Then the words of the ask and the options can raise it, and the
    context gives its mark. Reply sends a letter, so a question with no options has it disabled, as needing the pane.
    Every text is sanitized before it is read (§12.2 item 2).

    `record` is the question's record, given only when it is valid, of the current topic and open (C8.11), and it
    fills what C8.11's table "What the record fills" gives it, and nothing else. Each option's `description` is its
    consequence, sanitized, and the star is the record's letter, the detail then not read for one. Both go by letter:
    where the line in use is not the record's own, the page's while the record lags a turn, each option that both
    have takes the record's consequence and star for its letter, and an option the record lacks takes none. `blocking`
    is the record's number of slugs, `steward-record`, when it names any, else the Items rows' as before;
    `time_sensitive` is true, `steward-record`, when the record says so; a routine floor becomes protected,
    `steward-protected`, when the record says `protected`, and no other floor moves, so that the record never lowers
    what the row gives; and where the row's `default by` gives neither words nor a stamp, as with no row, the record's
    default gives the `deadline`, its `at`, and the `default`, its kind with its `at` as `HH:MMZ`. The line is not the
    shaper's to choose: its caller gives the record's own where nothing nearer the pane holds one.

    A steward name or a q-id outside C0.5, which no item id could carry, is a ValueError, and so are a question with
    neither its row nor its line, a line, a row or a record of another question, and a page from any pane but the
    steward's own conductor session, `local/conductor-<steward>`, as the scanner wrote it (SEC-5)."""
    if not (STEWARD.fullmatch(steward.name) and QID.fullmatch(q_id)):
        raise ValueError("a steward question's id is C0.5's stq:<steward>:<q-id>")
    if row is None and qline is None:
        raise ValueError("a steward question is shaped from its row, its line, or both")
    if ((qline is not None and qline.q_id != q_id) or (row is not None and row.q != q_id)
            or (record is not None and record.q != q_id)):
        raise ValueError("a steward question is shaped from its own line, row and record")
    if page is not None and page.where != f"local/conductor-{steward.name}":
        raise ValueError("a steward question is paged from the steward's own conductor session")
    location = f"local/conductor-{steward.name}" if page is None else sanitize(page.where)
    item = blank_item(f"stq:{steward.name}:{q_id}", "poll", "steward", host_of(location))

    # The asker is the steward's own session, shown under the steward's name (C1.2).
    asker = item["asker"]
    asker.update(asker_block(session))
    asker.update(title=sanitize(steward.name), conductor=steward.name, steward=steward.name,
                 topic=None if steward.channel is None else sanitize(steward.channel))
    item["positron"] = is_positron(session, asker["host"], positron_hosts)

    ask = sanitize(qline.text if qline is not None else row.summary)
    detail = None if detail is None else sanitize(detail)
    if detail is not None and detail.strip():
        context, context_format = detail, "markdown"
    elif row is not None:
        context, context_format = sanitize(row.summary), "plain"
    else:
        context, context_format = None, None

    gate = None if ready(steward.state) else GATE_LINE
    # With a record, the star is its letter and the detail is not read for one (C8.11).
    recommended = recommendation(detail) if record is None else record.recommended
    consequences = {} if record is None else _consequences(record)
    options = [option(letter, sanitize(words),
                      None if consequences.get(letter) is None else sanitize(consequences[letter]),
                      recommended=letter == recommended, enabled=gate is None, disabled_reason=gate)
               for letter, words in (qline.options if qline is not None else ())]

    if row is None:  # routine only where a ledger that was read lacks the row; an unread one fails closed
        floor, floor_rule = ("routine", None) if steward.ledger is not None else _UNPARSED
        words = stamp = deadline = None
    else:
        floor, floor_rule = _PROTECTION.get(sanitize(row.protected), _UNPARSED)
        words, stamp, deadline = parse_default_by(sanitize(row.default_by), _asked_at(row, first_seen))
    if record is not None:
        if record.protected and floor == "routine":  # the record raises a routine floor, and lowers none
            floor, floor_rule = _PROTECTION["yes"]
        if words is None and stamp is None and record.default_kind is not None:  # the row's `default by` first
            words, deadline = record.default_kind, record.default_at
            stamp = None if deadline is None else utc_hhmm(deadline) + "Z"
    item.update(since=ts(first_seen), ask=ask, context=context, context_format=context_format, options=options,
                deadline=None if deadline is None else ts(deadline),
                default=None if words is None else {"text": words, "by_text": stamp},  # Default.text is never null
                risk=assess(ask=ask, options=options, command=None, context=context, floor=floor,
                            floor_rule=floor_rule))
    item["escapes"].update(reply=needs_pane_escape("steward-condition") if not options
                           else _escape("steward-condition", gate),
                           chat=_escape("conductor", None), more=_escape("conductor", None),
                           drop=_escape("conductor", gate))
    if record is not None and record.blocks:
        item["blocking"] = {"value": True, "how": "steward-record", "blocks": record.blocks}
    elif blocks := _blocks(steward, q_id):
        item["blocking"] = {"value": True, "how": "steward-items", "blocks": blocks}
    if record is not None and record.time_sensitive:
        item["time_sensitive"] = {"value": True, "how": "steward-record"}
    item["native"].update(steward=steward.name, q_id=q_id, dedupe_key=None if page is None else page.key,
                          location=location)
    item["marks"]["still_open"] = qline is not None and qline.still_open
    return item
