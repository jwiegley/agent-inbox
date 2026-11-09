"""Sync, the live event stream and presence (design §9.2, §12.6; contracts C2.4, C2.5, CC-14 to CC-16): `GET /v1/sync`,
the pages of the event log a device catches up with; `GET /v1/stream`, the same events as server-sent events while the
app is in front; and `POST /v1/presence`, whether John is using the app.

Every event is served in the form C1.6 lets out (`_served`): an item's snapshot, and a chat message, are withheld while
their item is Positron's as the store holds it now, or is gone, since the gateway then cannot tell. So an event that
was written with its text before its item was known to be Positron's is never served with it again.

A cursor below the highest seq that compaction deleted has missed events, whatever older event an open item kept (the
coordinator's ruling on Task 5), and one above the head names no event of this store: either is 410 `resync` (C2.5),
from the sync, and from the stream before it starts.

A stream ends when its device is revoked, and sends no event written at or after the revocation (`_send_live`): before
its next frame when this process revoked it (`Bus.close_device`), and when the terminal did, since `agent-inbox revoke`
runs in a process of its own and reaches no bus, once the stream reads the store again: after the page it is sending,
or at its next wake, within `keepalive_s`.

Presence is held in memory (`ctx.presence`) and written to no record: it changes nothing that the audit records
(design §12.9), and a device reports it as often as every 10 s while John touches the app (CC-16).
"""
import json
import re
import sqlite3

from aiohttp import web

from agent_inbox.api.app import DEVICE, KEYID, json_body, json_response
from agent_inbox.audit import audit_summaries
from agent_inbox.clock import is_timestamp, ts
from agent_inbox.context import Context
from agent_inbox.lifecycle import counts
from agent_inbox.logrule import log_event
from agent_inbox.model import snapshot, withhold_message
from agent_inbox.pairing import build_report, lookup_key, rekey_pending, roster
from agent_inbox.store import compacted_through, events_after, head_seq, items_by_ids, open_items, txn
from agent_inbox.vocab import GatewayError

PAGE = 500  # C2.4: a sync's `limit` is at most this, and this when not given; the stream replays in pages of it too
_COUNT = re.compile(r"[0-9]{1,16}")  # ASCII digits alone, which int() would not insist on
_MOST = 2 ** 53 - 1  # C0.3: integers within ±(2^53 − 1)
# The line breaks of Unicode that JSON writes as they are, and the escapes `_one_line` writes in their place.
_LINE_BREAKS = {0x85: "\\u0085", 0x2028: "\\u2028", 0x2029: "\\u2029"}


class _Revoked(Exception):
    """The stream's device is revoked: its stream ends where it is, before its next frame (C2.4)."""


def routes(ctx: Context) -> list[web.RouteDef]:
    async def sync(request: web.Request) -> web.Response:
        """C2.4: a page of the log after the device's cursor (`sync_body`), the build it reports kept on its row."""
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

    # No HEAD beside the GETs: a stream with no body to send would only wait, and a sync keeps the reported build.
    return [web.get("/v1/sync", sync, allow_head=False), web.get("/v1/stream", stream, allow_head=False),
            web.post("/v1/presence", presence)]


def sync_body(ctx: Context, device: dict, after: int, limit: int, audit_after: int) -> dict:
    """C2.4's body for `device`, C6.5's Device as it reports itself, from the cursor `after`: at most `limit` events,
    the audit's summaries after `audit_after`, the roster, the counts and the health. The device's `build` is kept on
    its row, as the device last reported it (C6.5), so the roster shows it; a report is no change that C2.1 announces
    (pairing, approval, revocation), and no event is appended. What the store holds is read in one transaction, so that
    `head` is the head of the events served and the audit's base, records and head are read together (the
    coordinator's ruling on Task 6). A cursor that cannot be served is 410 `resync` (`_check_cursor`), and then nothing
    is kept. `server_time` is the gateway's clock at the response."""
    with txn(ctx.db):
        head = _check_cursor(ctx.db, after)
        _keep_build(ctx.db, device)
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
    """A frame that is no log event (C2.4), `counts`, `health` or, from slice 4, `fleet`: no `id:`."""
    return f"event: {kind}\ndata: {_one_line(data)}\n\n".encode("utf-8")


async def _send_live(ctx: Context, response: web.StreamResponse, device_id: str, keyid: str, cursor: int) -> None:
    """The stream's frames until its device is revoked (`_Revoked`). Each round sends the events after the cursor, in
    pages of PAGE, the first round's being the replay; then a `counts` frame and a `health` frame, each when it differs
    from the last one sent, so that both follow the replay; and a `: keepalive <time>` comment when the round sent
    nothing. Then it waits for the bus, or `keepalive_s` at most, unless an event was written while its frames went
    out, whose word on the bus came before the wait.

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

    shown_counts = shown_health = None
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
        if health != shown_health:
            await send(sse_frame("health", health))
            shown_health, sent = health, True
        if not sent:
            await send(f": keepalive {ts(ctx.clock.now())}\n\n".encode("ascii"))
        if not events_after(ctx.db, cursor, 1):
            _check_active(ctx, device_id, keyid)
            await ctx.bus.wait(ctx.keepalive_s)


def _page(ctx: Context, device_id: str, keyid: str, cursor: int) -> list[dict]:
    """The page of events after `cursor`, as served, given only when the stream's device is still active once the page
    is read (`_check_active`)."""
    events = _served(ctx.db, events_after(ctx.db, cursor, PAGE))
    _check_active(ctx, device_id, keyid)
    return events


def _check_active(ctx: Context, device_id: str, keyid: str) -> None:
    """`_Revoked` when the device's streams were closed on the bus, or the store no longer holds the key that opened
    the stream active, as when the terminal revoked the device."""
    if ctx.bus.is_closed(device_id):
        raise _Revoked
    key = lookup_key(ctx.db, keyid)
    if key is None or key.state != "active":
        raise _Revoked


def _check_cursor(db: sqlite3.Connection, after: int) -> int:
    """The head, when the log can be served from the cursor `after`: from the highest seq that compaction deleted,
    below which events were missed whatever older event an open item kept, up to the head, above which this store
    wrote none. Else 410 `resync`, whose `oldest` is the lowest cursor served (C2.5)."""
    head, oldest = head_seq(db), compacted_through(db)
    if not oldest <= after <= head:
        raise GatewayError("resync", oldest=oldest, head=head)
    return head


def _served(db: sqlite3.Connection, events: list[dict]) -> list[dict]:
    """`events` as they are served (C2.1, C1.6): an `item` event's snapshot through `model.snapshot`, which withholds it
    when it is Positron's, and is taken as Positron's while its item is now (`_withheld_now`); a `message` event's
    message withheld while its chat is; `hold` and `roster` events as they were written."""
    withheld = _withheld_now(db, events)
    served = []
    for event in events:
        data = event["data"]
        if event["type"] == "item":
            data = snapshot({**data, "positron": data["positron"] or data["id"] in withheld})
        elif event["type"] == "message" and data["chat_id"] in withheld:
            data = withhold_message(data)
        served.append({**event, "data": data})
    return served


def _withheld_now(db: sqlite3.Connection, events: list[dict]) -> set[str]:
    """The items, among those that the `item` and `message` events written with their text name, whose text is
    withheld now: those that the store holds as Positron's, and those that it holds no longer."""
    named = {event["data"]["id"] if event["type"] == "item" else event["data"]["chat_id"]
             for event in events if event["type"] in ("item", "message") and not event["data"]["withheld"]}
    positron = {item["id"]: item["positron"] for item in items_by_ids(db, sorted(named))}
    return {item_id for item_id in named if positron.get(item_id, True)}


def _roster(db: sqlite3.Connection) -> list[dict]:
    """Every device as C6.5 shows it, `rekey_pending` included (the coordinator's ruling on Task 10d): so that a device
    can alarm on one it did not see approved (§13.3), and the app's rekey ends when its own entry's turns false."""
    return [{**device, "rekey_pending": rekey_pending(db, device["device_id"])} for device in roster(db)]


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
    anything else, a missing `build` included, is `malformed`."""
    return build_report({"commit": _one(request, "build"), "profile_expires_at": _one(request, "profile_expires")})
