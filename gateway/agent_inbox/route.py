"""The Inbox offers an answer only where the gateway can deliver it now (John's J99 of 2026-12-01: "I should *never*
be presented with a question I can't meaningfully answer"; the contracts' C1.9).

Until this, an item's options stood enabled by what its source said of the question, and whether an answer could be
carried was found out at the tap: a steward's question with no router copy approved answered 503 `router_drift`,
`Answers paused on conductor until you approve the refresh`, which told John neither what had happened nor what to
do. Now the route is looked at before the offer. Each question, an item of kind `poll` or `yesno` in the stream,
has one route that carries its answer, by its id:

- a session's own call, a `page:` item with a `native.tool_use_id`: `native`, the gateway types into the box
  (C8.15); open always;
- a steward's question, `stq:`: `own`, the gateway types the steward's grammar (C8.17); open always;
- a router card, `qna:`: `router`, R1 of the approved copy (C8.2); open while a copy is approved, has R1, and the
  `router` path is not paused;
- a declared poll, `ask:`: `conductor`, its label typed through the copy (C8.12); open while a copy is approved and
  the `conductor` path is not paused;

and over every route the same four stops that the answer call would refuse it by: the kill switch, the breaker, a
pause of answers to its session, and a host whose last listing failed.

Where the route is closed (`closed`), the item is not offered as a question to answer (`routed`): every option is
disabled, its typed answer's escape too, and its `marks.needs_pane` is ONE line that says what John can do, which
always ends by naming the terminal to answer at, `Answer at the terminal: <session> on <host>`. The page draws such
an item with that line and no option buttons, and the answer call refuses it before a hold is placed, by the
stop's own refusal while it stands and else `needs_pane`.
When the route opens again the same function gives the item back as its source shaped it. An item that its own
shaper already says is the terminal's (a call of several choices, a card whose labels differ, a steward that has not
read the app's label) is left as it says: that is a fact of the question, not of the route.

The engine applies it to every item it stores (`Engine._store`) and, once a tick, to every question in the stream
that the tick did not shape again (`Engine._reroute`), with the routes read once (`read`). What it writes is
recognised afterwards by its words alone (`is_line`), so nothing of it is kept beside the item.

Nothing is taken out of the stream by this: for every question that the inbox cannot answer there is still a
terminal at which John can, and the line names it.
"""
import copy
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox.copycaps import Capabilities
from agent_inbox.logrule import log_event
from agent_inbox.vocab import ANSWER_AT, where_of

if TYPE_CHECKING:  # the context holds the engine that reads this
    from agent_inbox.context import Context

QUESTIONS = ("poll", "yesno")  # the kinds of item that are answered by an option
TAIL = ANSWER_AT  # `Answer at the terminal: `, what every line of this module ends with, before the session and host
STEWARD_TYPED = ("more", "drop")  # a steward question's escapes that the `conductor` path types (C8.6), not its own way
# C1.9's lines, by the cause that closes the route; `{where}` is the session and its host (`_where`)
LINES = {
    "no_route": TAIL + "{where}",
    "writes_disabled": "Answers are switched off on hera. " + TAIL + "{where}",
    "breaker_tripped": "Answers are paused on hera for now. " + TAIL + "{where}",
    "target_paused": "Answers to this session are paused for ten minutes. " + TAIL + "{where}",
    "host_unreachable": "{host} cannot be reached from hera. " + TAIL + "{where}",
}


@dataclass(frozen=True)
class Routes:
    """What a tick knows of the routes, read once (`read`)."""
    off: bool = False  # the kill switch is set
    tripped: bool = False  # the breaker is tripped
    router: bool = False  # R1 can be called: a copy approved and intact, with R1, its `router` path not paused
    conductor: bool = False  # the copy carries a write of the `conductor` path
    unreachable: frozenset[str] = frozenset()  # the hosts whose last listing failed


def read(ctx: "Context", now: float, caps: Capabilities) -> Routes:
    """The routes as they stand at `now`: the switches; the approved copy, by whether the store holds one and by
    the paths that are paused, which the engine's own check of the copy settles at each tick before this is read
    (`ApprovedCopy.check_stores`: no copy pauses all three, files that do not match pause the router's) and which
    nothing is written for here; `caps`, the copy's capabilities as the tick read them; and the catalog's reach of
    each host. A read of the store that fails leaves the copy's two routes closed, as the answer call's own check of
    the copy fails closed, and says nothing of the switches, which the answer call reads for itself."""
    from agent_inbox import routercopy  # read here, so that importing this module loads nothing of the copy's
    try:
        off, tripped = ctx.switches.kill_switch_on(), bool(ctx.switches.breaker()["tripped"])
        paused = {entry["path"] for entry in ctx.switches.paused()}
        approved = routercopy.current(ctx.db, ctx.cfg) is not None and ctx.copy is not None
    except Exception as error:
        log_event("route.check_failed", error=type(error).__name__.lower())
        off, tripped, paused, approved = False, False, set(), False
    hosts = {} if ctx.catalog is None else ctx.catalog.hosts()
    return Routes(off=off, tripped=tripped, router=approved and caps.r1 and "router" not in paused,
                  conductor=approved and "conductor" not in paused,
                  unreachable=frozenset(host for host, reach in hosts.items() if not reach.reachable))


def via(item: dict) -> str | None:
    """The route that carries an answer to `item`, by its id (the module's table); None for an item that no route of
    the inbox answers, a scanner's page or a missed menu, which its own shaper marks as the terminal's."""
    family = item["id"].partition(":")[0]
    if family == "qna":
        return "router"
    if family == "stq":
        return "own"
    if family == "ask":
        return "conductor"
    if family == "page" and (item.get("native") or {}).get("tool_use_id"):
        return "native"
    return None


def is_line(text: object) -> bool:
    """Whether `text` is a line that this module wrote: no shaper's own line holds TAIL."""
    return isinstance(text, str) and TAIL in text


def _where(item: dict) -> str:
    """The session and its host, as the line names them (`vocab.where_of`)."""
    return where_of(item["asker"], item["positron"])


def _cause(routes: Routes, ctx: "Context", item: dict, way: str, now: float) -> str | None:
    """Why nothing can be delivered to `item` by `way` now, None where it can: in the answer call's own order (the
    design's 12.7, check 3), the kill switch, the breaker, the route itself, the session's pause, its host's reach."""
    asker = item["asker"]
    if routes.off:
        return "writes_disabled"
    if routes.tripped:
        return "breaker_tripped"
    if (way == "router" and not routes.router) or (way == "conductor" and not routes.conductor):
        return "no_route"
    if asker.get("session_id") is not None and ctx.switches.target_paused(asker["session_id"], now):
        return "target_paused"
    if asker.get("host") in routes.unreachable:
        return "host_unreachable"
    return None


def _line(cause: str | None, item: dict) -> str | None:
    return None if cause is None else LINES[cause].format(where=_where(item), host=item["asker"].get("host"))


def closed(routes: Routes, ctx: "Context", item: dict, now: float) -> tuple[str, str] | None:
    """Why no answer to `item` can be delivered now, as its cause and the line that says what John can do; None
    where its route is open, for an item that is no question in the stream, and for one that its own shaper marks
    as the terminal's already, by a mark that is no line of this form (`_cause`)."""
    if item["kind"] not in QUESTIONS or item["stream"] is None:
        return None
    way = via(item)
    mark = item["marks"]["needs_pane"]
    if way is None or (mark is not None and not is_line(mark)):
        return None
    cause = _cause(routes, ctx, item, way, now)
    return None if cause is None else (cause, _line(cause, item))


def _escape(escape: object, line: str | None, bare_is_ours: bool) -> None:
    """One escape of an item, in place, by the line that closes its route, None where the route is open: an enabled
    one is disabled under the line, and one that this module disabled is given the line as it now reads, or
    enabled again. An escape that no route carries, its `via` null, is its shaper's for good. So is one disabled
    with the bare line, TAIL and the session, where `bare_is_ours` is false: a route that is never closed for want
    of a copy writes only lines that begin with their cause, so the bare one there is the shaper's own
    (`shape.common.needs_pane_escape`), and enabling it would offer what the shaper withheld."""
    if not isinstance(escape, dict) or escape.get("via") is None:
        return
    reason = escape.get("reason")
    ours = is_line(reason) and (bare_is_ours or not reason.startswith(TAIL))
    if line is not None and (escape.get("enabled") or ours):
        escape.update(enabled=False, reason=line)
    elif line is None and ours:
        escape.update(enabled=True, reason=None)


def routed(routes: Routes, ctx: "Context", item: dict, now: float) -> dict:
    """`item` as it is offered now: as its source shaped it where its route is open, and with every option and its
    typed answer's escape disabled under the one line, which is its `marks.needs_pane` too, where the route is
    closed. A steward question's More and Drop go by another route than its options, the `conductor` path's typed
    operations (C8.6), which the gateway's own way does not carry: they are disabled under that route's line while
    it is closed, whatever the options' route does (John's J99: nothing is offered that cannot be delivered).
    `item` may be as shaped or as stored with an earlier line: what this module wrote before is taken off first, so
    the outcome is the same either way, and `item` itself is given back where nothing differs."""
    if item["kind"] not in QUESTIONS or item["stream"] is None:
        return item
    found = closed(routes, ctx, item, now)
    out = copy.deepcopy(item)
    line = None if found is None else found[1]
    for option in out["options"] or ():
        if line is not None and (option["enabled"] or is_line(option.get("disabled_reason"))):
            option.update(enabled=False, disabled_reason=line)
        elif line is None and is_line(option.get("disabled_reason")):
            option.update(enabled=True, disabled_reason=None)
    mark = out["marks"]["needs_pane"]
    if line is not None and (mark is None or is_line(mark)):
        out["marks"]["needs_pane"] = line
    elif line is None and is_line(mark):
        out["marks"]["needs_pane"] = None
    way, escapes = via(item), out.get("escapes") or {}
    # a typed answer goes by the options' route; one that its shaper disabled stays its own
    _escape(escapes.get("reply"), line, way in ("router", "conductor"))
    if way == "own":
        typed = _line(_cause(routes, ctx, item, "conductor", now), item)
        for name in STEWARD_TYPED:
            if (escapes.get(name) or {}).get("via") == "conductor":
                _escape(escapes[name], typed, True)
    return item if out == item else out
