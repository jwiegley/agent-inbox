"""Sync, the live event stream and presence (design §9.2, §12.6; contracts C2.4, C2.5, CC-14 to CC-16): `GET /v1/sync`,
the pages of the event log a device catches up with; `GET /v1/stream`, the same events as server-sent events while the
app is in front; and `POST /v1/presence`, whether John is using the app. Then the reads (C3.2): the open items, the
item of a tag (CC-84) and the history, which serve snapshots; and the rows on screen, one item whole, a chat's messages
and a session's pane, the four calls that serve C1.6's text set, of the six calls that serve a Positron session's
words: the other two are `api.fleet`'s, the on-screen read (`GET /v1/sessions?ids=`) and a session's detail
(`GET /v1/sessions/{session_id}`).
A device's item reads, history pages and pane reads are paced, and it has one capture of a pane in flight at a time
(`limits.ReadPacer`; design §13.9). The fleet (C3.7), its conductors (CC-22) among it, is `api.fleet`'s to serve, from
the collector's snapshot (`fleet.FleetCollector`); the stream carries its revision alone, as `fleet` frames (CC-52;
`_send_live`).

Every event is served in the form C1.6 lets out (`_served`): an item's snapshot, and a chat message, are withheld while
their item is Positron's as the store holds it now, or is gone, since the gateway then cannot tell. So an event that
was written with its text before its item was known to be Positron's is never served with it again. A gone item's
event is withheld as it stands, its `positron` as it was written, so that it says nothing false of the item (the
coordinator's ruling on Task 27).

A cursor below the highest seq that compaction deleted has missed events, whatever older event an open item kept (the
coordinator's ruling on Task 5), and one above the head names no event of this store: either is 410 `resync` (C2.5),
from the sync, and from the stream before it starts. A compaction that overtakes a stream's cursor once it has begun,
during a long replay or across `prepare()`, ends the stream instead, logged as `stream.ended` with the code `resync`, so
that the app's sync before it reconnects meets the 410 and nothing is passed over unseen (the coordinator's ruling on
Task 27).

A stream ends when its device is revoked, and sends no event written at or after the revocation (`_send_live`): before
its next frame when this process revoked it (`Bus.close_device`), and when the terminal did, since `agent-inbox revoke`
runs in a process of its own and reaches no bus, once the stream reads the store again: after the page it is sending,
or at its next wake, within `keepalive_s`.

Presence is held in memory (`ctx.presence`) and written to no record: it changes nothing that the audit records
(design §12.9), and a device reports it as often as every 10 s while John touches the app (CC-16).

The reads write nothing and record nothing. The pane is looked up in the catalog first, then its host's reachability,
then the device's capture in flight and its pace, so that only a capture that will be tried spends a read; the item
reads and the history check their query before they spend one. A page of the history is read in a thread, on a
read-only connection of its own (`_history`), since a search reads every item out of the stream: the event loop, and
with it every stream, goes on meanwhile, and the store's writers are not held back (the coordinator's ruling on Task
28).
"""
import asyncio
import json
import re
import sqlite3
from collections.abc import Callable
from contextlib import closing
from pathlib import Path

from aiohttp import web

from agent_inbox.api.app import DEVICE, KEYID, json_body, json_response
from agent_inbox.audit import audit_summaries
from agent_inbox.builds import check_report
from agent_inbox.clock import is_timestamp, parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.health import Notices
from agent_inbox.ids import TAG
from agent_inbox.lifecycle import counts
from agent_inbox.limits import ReadPacer
from agent_inbox.logrule import log_event
from agent_inbox.model import snapshot, withhold, withhold_message
from agent_inbox.pairing import build_report, lookup_key, roster
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.sources import capture_pane
from agent_inbox.store import (compacted_through, events_after, get_item, get_messages, head_seq, history_page,
                               history_position, item_by_tag, items_by_ids, open_items, open_ro, txn)
from agent_inbox.vocab import GatewayError

PAGE = 500  # C2.4: a sync's `limit` is at most this, and this when not given; the stream replays in pages of it too
FLEET_FRAME_GAP_S = 10.0  # CC-52: a stream is sent at most one `fleet` frame in this long
IDS_MOST = 50  # CC-24: the ids of one `GET /v1/items?ids=`
HISTORY_PAGE, HISTORY_MOST = 100, 200  # C3.2: a history page's `limit` when not given, and at most
MESSAGES_PAGE, MESSAGES_MOST = 100, 200  # C3.2 (CC-21): a page of a chat's messages, as the history's
_COUNT = re.compile(r"[0-9]{1,16}")  # ASCII digits alone, which int() would not insist on
_MOST = 2 ** 53 - 1  # C0.3: integers within ±(2^53 − 1)
# The line breaks of Unicode that JSON writes as they are, and the escapes `_one_line` writes in their place.
_LINE_BREAKS = {0x85: "\\u0085", 0x2028: "\\u2028", 0x2029: "\\u2029"}


class _Revoked(Exception):
    """The stream's device is revoked: its stream ends where it is, before its next frame (C2.4)."""


class _Overtaken(Exception):
    """A compaction has deleted events after the stream's cursor: the stream ends, for the app's resync (C2.5)."""


def routes(ctx: Context) -> list[web.RouteDef]:
    async def sync(request: web.Request) -> web.Response:
        """C2.4: a page of the log after the device's cursor (`sync_body`), the build it reports kept on its row and
        checked when it is not the last one checked for the device (C9.4)."""
        after = _count(request, "after")
        limit = _count(request, "limit", default=PAGE, low=1, high=PAGE)
        audit_after = _count(request, "audit_after")
        device = {**request[DEVICE], "build": _reported_build(request)}
        return json_response(sync_body(ctx, device, after, limit, audit_after))

    async def stream(request: web.Request) -> web.StreamResponse:
        """C2.4: the log after the cursor, then each new event as it is written, as server-sent events, until the
        device is revoked or goes away. `Last-Event-ID` is not read: the cursor is the query's, which is signed."""
        device_id = request[DEVICE]["device_id"]
        after = _count(request, "after")
        _check_cursor(ctx.db, after)  # while a refusal can still be answered
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream", "Cache-Control": "no-cache"})
        await response.prepare(request)
        try:
            await _send_live(ctx, response, device_id, request[KEYID], after)
        except (_Revoked, ConnectionError):  # the device was revoked, or went away, which a write found
            pass
        except _Overtaken:  # the app's sync meets 410 `resync` before it reconnects (C2.5)
            log_event("stream.ended", device=device_id, code="resync")
        except Exception as fault:  # a response begun can take no refusal: it ends, and the app syncs and reconnects
            log_event("stream.failed", device=device_id, error=type(fault).__name__.lower())
        return response

    async def presence(request: web.Request) -> web.Response:
        """CC-16: whether the device is in front, and when John last touched it, kept as the device's latest report:
        a `foreground` that is true or false and a `touched_at` that is a timestamp or null, else `malformed`. Whoever
        reads `ctx.presence` judges it: a device is present while it is in front and its touch is under 60 s old
        (§9.2)."""
        body = json_body(request)
        foreground, touched_at = body.get("foreground"), body.get("touched_at")
        if not isinstance(foreground, bool) or not (touched_at is None or is_timestamp(touched_at)):
            raise GatewayError("malformed")
        ctx.presence[request[DEVICE]["device_id"]] = {"foreground": foreground, "touched_at": touched_at}
        return web.Response(status=204)

    pacer = ReadPacer()  # §13.9's paced reads, for as long as the app serves

    async def items(request: web.Request) -> web.Response:
        """C3.2: the open items (`state=open`), the rows on screen (`ids=`), or the item of a tag (`tag=`; CC-84),
        whichever one the query names: none of them, more than one, or one given twice is `malformed`. The rows on
        screen are at most 50, served in the order asked, each once, an unknown id left out; with C1.6's text set,
        since this is one of its four calls, and no context. A tag is 16 lowercase hex (C7.1), else `malformed`; its
        item is served in any state, as a snapshot (`model.snapshot`), so no context and never a Positron item's
        words, since this is none of C1.6's six calls; and a tag that is no stored item's, the summary's among them,
        is `unknown_tag`, once the read is spent."""
        state, ids, tag = _one(request, "state"), _one(request, "ids"), _one(request, "tag")
        if sum(given is not None for given in (state, ids, tag)) != 1 or state not in (None, "open"):
            raise GatewayError("malformed")
        wanted = None if ids is None else ids.split(",")
        if wanted is not None and (len(wanted) > IDS_MOST or "" in wanted):
            raise GatewayError("malformed")
        if tag is not None and not TAG.fullmatch(tag):
            raise GatewayError("malformed")
        pacer.take_item_read(request[DEVICE]["device_id"], ctx.clock.now())
        if tag is not None:
            found = item_by_tag(ctx.db, tag)
            if found is None:
                raise GatewayError("unknown_tag")
            return json_response({"item": snapshot(found)})
        if wanted is None:
            return json_response(_open_items_body(ctx.db))
        return json_response({"items": [{**item, "context": None} for item in items_by_ids(ctx.db, wanted)]})

    async def one_item(request: web.Request) -> web.Response:
        """C3.2: the item whole, its context and a Positron item's text included (C1.6); else `not_found`."""
        pacer.take_item_read(request[DEVICE]["device_id"], ctx.clock.now())
        found = get_item(ctx.db, request.match_info["item_id"])
        if found is None:
            raise GatewayError("not_found")
        return json_response({"item": found})

    async def history(request: web.Request) -> web.Response:
        """C3.2: a page of the history (`store.history_page`) as snapshots (C1.6), with the head read beside it, both
        in a thread (`_history`). `since` is a C0.3 timestamp, no bound when it is not given; `q` is searched on hera,
        Positron text included; `limit` is 1 to 200, 100 when not given; `cursor` is a `next_cursor` this call gave, and
        a text that cannot be one is `malformed`, the only fault of the read that is the device's (the coordinator's
        ruling on Task 28). Then the device's pace."""
        since = _since(request)
        q, cursor = _one(request, "q"), _one(request, "cursor")
        limit = _count(request, "limit", default=HISTORY_PAGE, low=1, high=HISTORY_MOST)
        if cursor is not None:
            try:
                history_position(cursor)
            except ValueError:
                raise GatewayError("malformed") from None
        pacer.take_history_page(request[DEVICE]["device_id"], ctx.clock.now())
        page, next_cursor, head = await asyncio.to_thread(_history, ctx.cfg.store_path, since, q, limit, cursor)
        return json_response({"items": [snapshot(item) for item in page], "next_cursor": next_cursor, "head": head})

    async def messages(request: web.Request) -> web.Response:
        """C3.2 (CC-21): a page of a chat's messages, newest first (`store.get_messages`), each with its text, a
        Positron chat's included (C1.6). `before` is a message's seq; `limit` is 1 to 200, 100 when not given."""
        before = None if _one(request, "before") is None else _count(request, "before", low=1)
        limit = _count(request, "limit", default=MESSAGES_PAGE, low=1, high=MESSAGES_MOST)
        page, more = get_messages(ctx.db, request.match_info["chat_id"], before, limit)
        return json_response({"messages": page, "more": more})

    async def pane(request: web.Request) -> web.Response:
        """C3.2, §6.9: the session's pane as it is now, read only. A session the catalog does not list is `not_found`,
        and one on a host whose last listing failed is `host_unreachable`, before any program runs; then the device's
        capture in flight and its pace (`ReadPacer.pane_read`), the capture in flight until its text is in hand. The
        capture runs through `ctx.run`, and one that fails is `host_unreachable` too. Its text is stripped of escape
        sequences and then sanitized (C0.4), off the event loop; it is a Positron session's too, since this is one of
        C1.6's four calls. `captured_at` is the gateway's clock once the capture is in hand."""
        session = None if ctx.catalog is None else ctx.catalog.session(request.match_info["session_id"])
        if session is None:
            raise GatewayError("not_found")
        if not _reachable(ctx, session.host):
            raise GatewayError("host_unreachable", host=session.host)
        with pacer.pane_read(request[DEVICE]["device_id"], ctx.clock.now()):
            content = await capture_pane(ctx.cfg, ctx.run, session)
            captured_at = ts(ctx.clock.now())
            if content is None:
                raise GatewayError("host_unreachable", host=session.host)
            text = await asyncio.to_thread(lambda: sanitize(strip_ansi(content)))
        return json_response({"session_id": session.id, "text": text, "captured_at": captured_at,
                              "lines": _lines(text)})

    # No HEAD beside the GETs: a stream with no body to send would only wait, a sync keeps the reported build, a read
    # spends a paced read, and the pane runs a program.
    return [web.get("/v1/sync", sync, allow_head=False), web.get("/v1/stream", stream, allow_head=False),
            web.post("/v1/presence", presence), web.get("/v1/items", items, allow_head=False),
            web.get("/v1/items/{item_id}", one_item, allow_head=False),
            web.get("/v1/history", history, allow_head=False),
            web.get("/v1/chats/{chat_id}/messages", messages, allow_head=False),
            web.get("/v1/sessions/{session_id}/pane", pane, allow_head=False)]


def sync_body(ctx: Context, device: dict, after: int, limit: int, audit_after: int) -> dict:
    """C2.4's body for `device`, C6.5's Device as it reports itself, from the cursor `after`: at most `limit` events,
    the audit's summaries after `audit_after`, the roster, the counts and the health. The device's `build` is kept on
    its row, as the device last reported it (C6.5), so the roster shows it; a report is no change that C2.1 announces
    (pairing, approval, revocation), so no roster event is appended and no audit record (the coordinator's ruling on
    Task 27). A build that is not the last one checked for the device is checked (`builds.check_report`, Task 37):
    the one it paired with at its first sync, though the row holds it already, and each other at the first sync that
    reports it (§14.4); one that no one approved raises its notice, whose event this sync serves. What the store holds
    is read in one transaction, so that `head` is the head of the events served and the audit's base, records and head
    are read together (the coordinator's ruling on Task 6). A cursor that cannot be served is 410 `resync`
    (`_check_cursor`), and then nothing is kept or checked. `server_time` is the gateway's clock at the response."""
    with txn(ctx.db):
        _check_cursor(ctx.db, after)
        _keep_build(ctx.db, device)
        check_report(ctx.db, Notices(ctx), device, ctx.clock.now())
        head = head_seq(ctx.db)  # after the check, whose notice this sync serves
        events = _served(ctx.db, events_after(ctx.db, after, limit))
        audit = audit_summaries(ctx.db, audit_after)
        devices = _roster(ctx.db)
        tally = current_counts(ctx)
    last = events[-1]["seq"] if events else after
    return {"events": events, "next": last, "head": head, "more": last < head, "audit": audit, "roster": devices,
            "counts": tally, "health": ctx.health(), "server_time": ts(ctx.clock.now())}


def current_counts(ctx: Context) -> dict:
    """C2.6's counts over the items as the store holds them now, a host whose last listing failed counting as
    unreachable (C10.1's `reachable` false). With no catalog, no host is known to be unreachable."""
    hosts = {} if ctx.catalog is None else ctx.catalog.hosts()
    return counts(open_items(ctx.db), {host for host, state in hosts.items() if not state.reachable})


def sse_event(event: dict) -> bytes:
    """A log event as a stream frame (C2.4): `id:` its seq, `event:` its type, and `data:` the whole event on one
    line."""
    return f"id: {event['seq']}\nevent: {event['type']}\ndata: {_one_line(event)}\n\n".encode("utf-8")


def sse_frame(kind: str, data: dict) -> bytes:
    """A frame that is no log event (C2.4), `counts`, `health` or `fleet`: no `id:`."""
    return f"event: {kind}\ndata: {_one_line(data)}\n\n".encode("utf-8")


async def _send_live(ctx: Context, response: web.StreamResponse, device_id: str, keyid: str, cursor: int) -> None:
    """The stream's frames until its device is revoked (`_Revoked`), or a compaction overtakes its cursor
    (`_Overtaken`). Each round sends the events after the cursor, in pages of PAGE, the first round's being the replay;
    then a `counts` frame and a `health` frame, each when it differs from the last one sent, the health compared without
    its `at`, which moves with every snapshot (the coordinator's ruling on Task 27), so that both follow the replay;
    then a `fleet` frame when one is due (below); and a `: keepalive <time>` comment when the round sent nothing. Then
    it waits for the bus, or `keepalive_s` at most, unless an event was written while its frames went out, whose word
    on the bus came before the wait.

    The `fleet` frame (CC-52) is the collector's revision and the gateway's clock, and nothing else. One is due when
    the revision is not the one last sent, which at first is the revision as the stream began, so that a stream that
    opens gets none until the next move; and when no `fleet` frame went out to this stream in the last
    FLEET_FRAME_GAP_S, by the monotonic clock, so that the revisions between are passed over and the newest alone is
    sent. A round that holds a frame back waits for the bus the rest of that time at most, and no longer than
    `keepalive_s`; and one that finds a frame due as it ends, the revision having moved while its frames went out,
    does not wait at all. A context with no collector as the stream begins sends none.

    A revocation ends the stream wherever it lands, and no event written at or after it is sent. The bus is asked
    before each frame, since this process's revocation (`Bus.close_device`) can land while a frame goes out, when its
    word wakes no stream; the store is asked after each page is read and before each wait, since the terminal's
    revocation reaches no bus. The page is read first, so that a page read while the store held the device active
    holds nothing of its revocation."""

    async def send(frame: bytes) -> None:
        """Write `frame`, unless the bus has closed the device's streams since the last one (`_Revoked`)."""
        if ctx.bus.is_closed(device_id):
            raise _Revoked
        await response.write(frame)

    def fleet_due() -> float | None:
        """The seconds until a `fleet` frame may go out, 0 when one is due now; None while there is none to send."""
        if fleet is None or fleet.rev == shown_rev:
            return None
        if fleet_sent is None:
            return 0.0
        return max(0.0, FLEET_FRAME_GAP_S - (ctx.clock.monotonic() - fleet_sent))

    fleet = ctx.fleet
    shown_counts = shown_health = None
    shown_rev = None if fleet is None else fleet.rev  # the revision last sent: at first, the one the stream began at
    fleet_sent: float | None = None  # when the last `fleet` frame went out, by the monotonic clock; None before one
    while True:
        sent = False
        while events := _page(ctx, device_id, keyid, cursor):
            for event in events:
                await send(sse_event(event))
            cursor, sent = events[-1]["seq"], True
        tally = current_counts(ctx)
        if tally != shown_counts:
            await send(sse_frame("counts", tally))
            shown_counts, sent = tally, True
        health = ctx.health()
        if (compared := {key: value for key, value in health.items() if key != "at"}) != shown_health:
            await send(sse_frame("health", health))
            shown_health, sent = compared, True
        if fleet_due() == 0:
            rev = fleet.rev
            await send(sse_frame("fleet", {"fleet_rev": rev, "at": ts(ctx.clock.now())}))
            shown_rev, fleet_sent, sent = rev, ctx.clock.monotonic(), True
        if not sent:
            await send(f": keepalive {ts(ctx.clock.now())}\n\n".encode("ascii"))
        if not events_after(ctx.db, cursor, 1):
            _check_active(ctx, device_id, keyid)
            if (due := fleet_due()) != 0:
                await ctx.bus.wait(ctx.keepalive_s if due is None else min(ctx.keepalive_s, due))


def _page(ctx: Context, device_id: str, keyid: str, cursor: int) -> list[dict]:
    """The page of events after `cursor`, as served, given only when the stream's device is still active once the page
    is read (`_check_active`), and when no compaction has deleted events after the cursor before the page was read, or
    while it was (`_Overtaken`): the mark is read after the page, so that a page read short by a compaction is never
    sent as whole."""
    events = _served(ctx.db, events_after(ctx.db, cursor, PAGE))
    _check_active(ctx, device_id, keyid)
    if compacted_through(ctx.db) > cursor:
        raise _Overtaken
    return events


def _check_active(ctx: Context, device_id: str, keyid: str) -> None:
    """`_Revoked` when the device's streams were closed on the bus, or the store no longer holds the key that opened
    the stream active, as when the terminal revoked the device."""
    if ctx.bus.is_closed(device_id):
        raise _Revoked
    key = lookup_key(ctx.db, keyid)
    if key is None or key.state != "active":
        raise _Revoked


def _check_cursor(db: sqlite3.Connection, after: int) -> None:
    """Refuse a cursor `after` that the log cannot be served from, 410 `resync`, whose `oldest` is the lowest cursor
    served (C2.5): one below the highest seq that compaction deleted, below which events were missed whatever older
    event an open item kept, and one above the head, above which this store wrote none. It returns nothing: the sync
    reads its head after its build's check, whose notice it serves (`sync_body`), and the stream from each page."""
    head, oldest = head_seq(db), compacted_through(db)
    if not oldest <= after <= head:
        raise GatewayError("resync", oldest=oldest, head=head)


def _served(db: sqlite3.Connection, events: list[dict]) -> list[dict]:
    """`events` as they are served (C2.1, C1.6): an `item` event's snapshot through `model.snapshot`, which withholds it
    when it is Positron's, and is taken as Positron's while its item is now (`_withheld_now`), and withheld as it
    stands while its item is gone, which the gateway can tell nothing of, its `positron` as it was written; a `message`
    event's message withheld while its chat is Positron's or gone; `hold` and `roster` events as they were written.

    Every event carries `changed` (C2.1; J91), null on one that is no `item` event. An `item` event's is the item's
    keys whose values differ from the version before, both as they are served here, in the item's own order and
    without `seq` and `rev`, which every version changes; an empty list for a version that changes nothing a
    snapshot carries, as one whose `context` alone changed; and null for an item's first version and where the log
    no longer holds the version before (C2.5). It is made at each serve from the log itself and stored nowhere, so
    a page of events that begins after the version before says the same as one that holds both."""
    positron, gone = _withheld_now(db, events)

    def shown(data: dict) -> dict:
        return withhold(data) if data["id"] in gone else snapshot(
            {**data, "positron": data["positron"] or data["id"] in positron})

    served, last = [], {}  # each item's newest version met so far in `events`, as served
    for event in events:
        data = event["data"]
        if event["type"] == "item":
            data = shown(data)
            before = last.get(data["id"])
            if before is None and data["rev"] > 1:
                before = _version_before(db, data["id"], event["seq"], shown)
            last[data["id"]] = data
            served.append({**event, "data": data, "changed": _changed(before, data)})
            continue
        if event["type"] == "message" and data["chat_id"] in positron | gone:
            data = withhold_message(data)
        served.append({**event, "data": data, "changed": None})
    return served


_EVERY_VERSION = ("seq", "rev")  # the keys that differ in every version of an item, which `changed` never names


def _version_before(db: sqlite3.Connection, item_id: str, seq: int, shown: Callable[[dict], dict]) -> dict | None:
    """The snapshot of the item's `item` event before the one at `seq`, as `shown` serves it; None where the log
    holds none, which compaction may have deleted (C2.5)."""
    row = db.execute("SELECT data FROM events WHERE target = ? AND type = 'item' AND seq < ? ORDER BY seq DESC LIMIT 1",
                     (item_id, seq)).fetchone()
    return None if row is None else shown(json.loads(row["data"]))


def _changed(before: dict | None, data: dict) -> list[str] | None:
    """C2.1's `changed` of the snapshot `data` against `before`, the version before it as served: the keys whose
    values differ, in `data`'s order, less `seq` and `rev`; None where `before` is none, or is not the version
    directly before, an older one that compaction left."""
    if before is None or before["rev"] != data["rev"] - 1:
        return None
    return [key for key in data if key not in _EVERY_VERSION and (key not in before or before[key] != data[key])]


def _withheld_now(db: sqlite3.Connection, events: list[dict]) -> tuple[set[str], set[str]]:
    """The items, among those that the `item` and `message` events written with their text name, whose text is
    withheld now: those that the store holds as Positron's, and those that it holds no longer, as two sets."""
    named = {event["data"]["id"] if event["type"] == "item" else event["data"]["chat_id"]
             for event in events if event["type"] in ("item", "message") and not event["data"]["withheld"]}
    stored = {item["id"]: item["positron"] for item in items_by_ids(db, sorted(named))}
    return {item_id for item_id, positron in stored.items() if positron}, named - stored.keys()


def _roster(db: sqlite3.Connection) -> list[dict]:
    """Every device as C6.5 shows it, `rekey_pending` included (the coordinator's ruling on Task 10d), as every roster
    event carries it too (`pairing.device_json`): so that a device can alarm on one it did not see approved (§13.3),
    and the app's rekey ends when its own entry's turns false."""
    return roster(db)


def _keep_build(db: sqlite3.Connection, device: dict) -> None:
    """Keep `device`'s `build` on its row, as `begin_pairing` writes it there, unless the row has it already."""
    build = None if device["build"] is None else json.dumps(device["build"])
    db.execute("UPDATE devices SET build = :build WHERE device_id = :id AND build IS NOT :build",
               {"build": build, "id": device["device_id"]})


def _one_line(doc: dict) -> str:
    """`doc` as compact JSON, its text written as it is (C0.2), on one line: JSON escapes CR and LF itself, and NEL and
    the line and paragraph separators are escaped too, since a reader that splits text into lines by Unicode's rules
    would break the line at them. The escapes decode to the same characters."""
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).translate(_LINE_BREAKS)


def _one(request: web.Request, name: str) -> str | None:
    """The value of the query's parameter `name`, or None when it is not given; one given twice is `malformed`."""
    values = request.query.getall(name, [])
    if len(values) > 1:
        raise GatewayError("malformed")
    return values[0] if values else None


def _count(request: web.Request, name: str, *, default: int | None = None, low: int = 0, high: int = _MOST) -> int:
    """The query's `name` as an integer from `low` to `high` written in ASCII digits alone, or `default` when it is not
    given; anything else, and a parameter with no default that is not given, is `malformed` (C2.4, C0.3)."""
    text = _one(request, name)
    if text is None and default is not None:
        return default
    if text is None or not _COUNT.fullmatch(text) or not low <= int(text) <= high:
        raise GatewayError("malformed")
    return int(text)


def _reported_build(request: web.Request) -> dict:
    """C6.5's `build` as the query reports it (C2.4), read as a pairing body's is (`pairing.build_report`): `build`,
    the app's commit or `dev` (C9.4), and `profile_expires`, its profile's expiry, which the Simulator leaves out;
    anything else, a missing `build` included, is `malformed`. A device of platform `web` reports its bundle's id, 64
    hex, as `build` and no `profile_expires` (CC-80): for it a `profile_expires`, like a missing `build`, is
    `malformed`."""
    return build_report({"commit": _one(request, "build"), "profile_expires_at": _one(request, "profile_expires")},
                        web=request[DEVICE]["platform"] == "web")


def _open_items_body(db: sqlite3.Connection) -> dict:
    """C3.2's open items: every item not done with (`store.open_items`) as its snapshot (C1.6), and the head, read in
    the same transaction as the items, so that a device's sync resumes from it after a 410 with nothing between
    (C2.5)."""
    with txn(db):
        items, head = open_items(db), head_seq(db)
    return {"items": [snapshot(item) for item in items], "head": head}


def _history(path: Path, since: float, q: str | None, limit: int,
             cursor: str | None) -> tuple[list[dict], str | None, int]:
    """`history_page` of the store at `path`, its next cursor and the head, read in one read transaction on a read-only
    connection of its own (`store.open_ro`, with the store's busy timeout), closed as soon as it returns, so that the
    head is the page's. In WAL mode a reader waits for no writer and holds none back, so a search that reads every item
    out of the stream holds no lock that a write of the gateway's waits for; it is run in a thread."""
    with closing(open_ro(path)) as db:
        db.execute("BEGIN")
        page, next_cursor = history_page(db, since, q, limit, cursor)
        return page, next_cursor, head_seq(db)


def _since(request: web.Request) -> float:
    """The query's `since`, a C0.3 timestamp, in Unix seconds; 0, which bounds nothing, when it is not given."""
    text = _one(request, "since")
    if text is None:
        return 0.0
    if not is_timestamp(text):
        raise GatewayError("malformed")
    return parse_ts(text)


def _reachable(ctx: Context, host: str) -> bool:
    """Whether the catalog's last listing of `host` was got."""
    state = ctx.catalog.hosts().get(host)
    return state is not None and state.reachable


def _lines(text: str) -> int:
    """The lines `text` shows: one for each LF, and one more for a last line that no LF ends."""
    return text.count("\n") + (1 if text and not text.endswith("\n") else 0)
