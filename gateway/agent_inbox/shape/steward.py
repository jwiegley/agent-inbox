"""Steward questions to items (design §4.3 row 11, §4.5, §4.6, §6.4, §12.4 B; contracts C1.2, C1.7, C8.5).

A steward asks John through a Questions row of its LEDGER.md with rung `john`, and pages the question with the line its
turn ends with, `Q <q-id>: <text>: A <x>, B <y>?`, from its own conductor session (UX-7; SEC-5).
`shape_steward_question` makes one such question the item `stq:<steward>:<q-id>`: a poll with the line's letters in
the line's own words, the steward's detail above the line as its context, its protection and its default from the row,
and blocking while an Items row that waits names it. A question whose line was never captured is still an item, from
its row alone, with More on its bar (§12.4 B step 2).

The steward takes the app's answers only once it has read S2 and S3 (C8.5, `ready`). Until then its options, Reply and
Drop are disabled under GATE_LINE, while Chat and More stay open, since `more` answers nothing (§6.4).

What a steward wrote is read raw (Task 16) and sanitized here, before anything is shaped or assessed (§12.2 item 2,
C0.4). The steward's name and its topic are no session's words, and no sanitizing could change them: the id check holds
the name to C0.5's alphabet, and Task 16 reads a topic only in agent-mail's alphabet of channel names.
"""
import re

from agent_inbox.clock import ts
from agent_inbox.ids import QID, STEWARD
from agent_inbox.model import blank_item, option
from agent_inbox.readers.catalog import Session, is_positron
from agent_inbox.readers.scanstate import Page, host_of
from agent_inbox.readers.stewards import QLine, QuestionRow, StewardFiles, parse_default_by, parse_q_line, ready
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.risk import assess

# The reason on the options, Reply and Drop of a steward that has not read S2 and S3 (C1.7). C11.1's refusal of an
# answer to such a steward, `steward_not_ready`, is the same line with a period.
GATE_LINE = "Answer in the pane or on Discord: the steward has not read the app's label yet"

# The steward's recommendation in its detail: the word in any case, then a capital letter, which only an option's is.
_RECOMMENDATION = re.compile(r"(?i:recommend\w*):?\s+([A-D])\b")
_WAITING = ("blocked", "waiting-john")  # the Items states in which a row that names a question waits on it (§4.5)
# The risk a row's `protected` cell gives as written (§4.6); any other cell is unparsed, and fails closed.
_PROTECTION = {"yes": ("protected", "steward-protected"), "no": ("routine", None)}
_UNPARSED = ("protected", "steward-protection-unparsed")


def steward_detail(last_response: str | None, q_id: str) -> str | None:
    """The detail of question `q_id` in the steward's last response: the text above the response's last line that
    parses as that question's line (`parse_q_line`, its 4-hour form included), as written but for the blank lines at
    either end, and "" when nothing stands above the line. None for no response, and for one with no such line, a
    line of another question included: a steward with more than one question open ends each turn with the line of
    one of them. The response is split into lines by `splitlines`, as the steward's receipt is found (Task 16), each
    line kept with its own ending, so that the detail is cut from the response and never rewritten; it is raw, and
    `shape_steward_question` sanitizes it."""
    if last_response is None:
        return None
    lines = last_response.splitlines(keepends=True)
    found = [n for n, line in enumerate(lines) if (parsed := parse_q_line(line)) is not None and parsed.q_id == q_id]
    if not found:
        return None
    above = lines[:found[-1]]
    kept = [n for n, line in enumerate(above) if line.strip()]
    if not kept:
        return ""
    return "".join(above[kept[0]:kept[-1]]) + above[kept[-1]].splitlines()[0]  # the last line without its ending


def recommendation(detail: str | None) -> str | None:
    """The letter a detail recommends, as written: the first capital A to D after `recommend`, `recommended` or
    `recommendation` in any case, an optional colon and white space. A small letter is none, so that "I recommend a
    pin" recommends nothing (a false mark would arm the full swipe, §5.6). None for no detail, or none named."""
    if detail is None:
        return None
    found = _RECOMMENDATION.search(detail)
    return None if found is None else found[1]


def _blocks(steward: StewardFiles, q_id: str) -> int:
    """How many Items rows wait on question `q_id` (§4.5): rows in state `blocked` or `waiting-john` that name the
    q-id, in any cell, as a whole token, with no letter, digit, underscore or hyphen beside it, so that `nix-40` and
    `nix-4-retry` do not name `nix-4`. Each cell is read as sanitized. A ledger that cannot be read names none."""
    if steward.ledger is None:
        return 0
    token = re.compile(rf"(?<![\w-]){re.escape(q_id)}(?![\w-])")
    return sum(1 for row in steward.ledger.items
               if sanitize(row.state) in _WAITING and any(token.search(sanitize(cell)) for cell in row.cells))


def _escape(via: str, gate: str | None) -> dict:
    """An escape by `via`, open, or disabled with `gate` as its reason."""
    return {"enabled": gate is None, "via": via, "reason": gate}


def shape_steward_question(steward: StewardFiles, *, q_id: str, row: QuestionRow | None, qline: QLine | None,
                           page: Page | None, detail: str | None, session: Session | None,
                           positron_hosts: tuple[str, ...], first_seen: float) -> dict:
    """The `stq:` item of question `q_id` of `steward`: all of it but `seq`, `rev`, `display_digest` and `tag`, which
    the store fills.

    `row` is the question's Questions row, None for a question paged with no row; `qline` its line, from the page or
    the steward's last response, None when neither holds it; at least one of the two is given. `page` is the
    scanner's page of the line, `detail` the text above the line in the last response (`steward_detail`), and
    `session` the catalog's row for the steward's own session, None when the catalog lacks it. `first_seen` is the
    item's `since`, from which a `default by` of `HH:MMZ` is counted (C1.1).

    The ask is the line's text, else the row's summary; the options are the line's letters and words, none without
    a line, and the option the detail recommends is marked. The context is the detail, as Markdown, else the row's
    summary, as plain text. The risk starts from the row's `protected` cell: `yes` is protected, `no` routine, and
    anything else protected as unparsed, while a question with no row is routine; then the words of the ask and the
    options can raise it, and the context gives its mark (§4.6). Every text is sanitized before it is read (§12.2 item
    2). A steward name or a q-id outside C0.5, which no item id could carry, is a ValueError, and so is a question with
    neither its row nor its line."""
    if not (STEWARD.fullmatch(steward.name) and QID.fullmatch(q_id)):
        raise ValueError("a steward question's id is C0.5's stq:<steward>:<q-id>")
    if row is None and qline is None:
        raise ValueError("a steward question is shaped from its row, its line, or both")
    location = f"local/conductor-{steward.name}" if page is None else sanitize(page.where)
    item = blank_item(f"stq:{steward.name}:{q_id}", "poll", "steward", host_of(location))

    # The asker is the steward's own session, shown under the steward's name (C1.2).
    asker = item["asker"]
    asker.update(title=steward.name, conductor=steward.name, steward=steward.name, topic=steward.channel)
    if session is not None:
        asker.update(session_id=session.id, tool=session.tool, group=session.group)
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
    recommended = recommendation(detail)
    options = [option(letter, sanitize(words), recommended=letter == recommended, enabled=gate is None,
                      disabled_reason=gate) for letter, words in (qline.options if qline is not None else ())]

    if row is None:
        floor, floor_rule = "routine", None
        words = stamp = deadline = None
    else:
        floor, floor_rule = _PROTECTION.get(sanitize(row.protected), _UNPARSED)
        words, stamp, deadline = parse_default_by(sanitize(row.default_by), first_seen)
    item.update(since=ts(first_seen), ask=ask, context=context, context_format=context_format, options=options,
                deadline=None if deadline is None else ts(deadline),
                default=None if words is None else {"text": words, "by_text": stamp},  # Default.text is never null
                risk=assess(ask=ask, options=options, command=None, context=context, floor=floor,
                            floor_rule=floor_rule))
    item["escapes"].update(reply=_escape("steward-condition", gate), chat=_escape("conductor", None),
                           more=_escape("conductor", None), drop=_escape("conductor", gate))
    blocks = _blocks(steward, q_id)
    if blocks:
        item["blocking"] = {"value": True, "how": "steward-items", "blocks": blocks}
    item["native"].update(steward=steward.name, q_id=q_id, dedupe_key=None if page is None else page.key,
                          location=location)
    item["marks"]["still_open"] = qline is not None and qline.still_open
    return item
