"""The fleet's calls (design §10; contracts C3.7): `GET /v1/fleet`, the snapshot of every host, session, conductor,
steward and topic, as the context's collector builds it (`fleet.FleetCollector`); and the two session reads, which
serve what the snapshot leaves out: `GET /v1/sessions?ids=`, the on-screen read (CC-53), the said line and the doing
line of the rows on screen, and `GET /v1/sessions/{session_id}`, a session's detail (CC-54), its row with those two
lines and its whole last response.

The snapshot is not paced (C3.2): the collector builds it in memory, from what the catalog, the engine's ticks and the
mail reader last read, and runs no program for it.

The session reads alone start the said read (`readers.said`), so that only a session someone looks at is read: each
names the sessions it serves to it, which reads those that are due and waits at most `said.WAIT_S` for them, and then
serves what its cache holds, with the doing line of each session's row. They serve a Positron session's words whole,
as any other's: they are two of C1.6's six calls. What a session said is stripped of its escape sequences and
sanitized as it is served (`shape.fleet`), off the event loop, since a last response may be long. Each read checks
its request's form, then, the detail, that its session is listed, and only then spends the device's budget, the
on-screen read's or the details' (`limits.ReadPacer`; C3.2's fourth and fifth), so that a refusal spends nothing and
runs nothing.

None of the three writes or records anything, and none logs anything of its own: the said read logs each read by its
session's id, its host and a code (SEC-11)."""
import asyncio

from aiohttp import web

from agent_inbox.api.app import DEVICE, json_response
from agent_inbox.clock import ts
from agent_inbox.context import Context
from agent_inbox.ids import SESSION_ID
from agent_inbox.limits import ReadPacer
from agent_inbox.readers import said
from agent_inbox.readers.catalog import Session
from agent_inbox.shape.fleet import doing_line, response_block, said_line
from agent_inbox.vocab import GatewayError

IDS_MOST = 50  # CC-24: the ids of one `GET /v1/sessions?ids=`


def routes(ctx: Context) -> list[web.RouteDef]:
    async def fleet(request: web.Request) -> web.Response:
        """C3.7: the snapshot at the gateway's clock, with `fleet_rev` (CC-51). The collector is the context's as it
        stands at the call. Before the engine's first tick the stewards' files are read for it, off the event loop,
        while `conductor status` names a steward (`FleetCollector.snapshot`)."""
        return json_response(await ctx.fleet.snapshot(ctx.clock.now()))

    pacer = ReadPacer()  # C3.2's fourth and fifth budgets, for as long as the app serves

    async def onscreen(request: web.Request) -> web.Response:
        """C3.7 (CC-53): the said line and the doing line of the rows on screen. `ids` is given once and names 1 to
        IDS_MOST ids, each C0.5's session id, else `malformed`; then the device's on-screen budget. The sessions
        served are those the catalog lists that are not archived, in the order asked, each once: an id that names no
        such session is left out. They are named to the said read, which reads each at most once in `said.FLOOR_S`
        for all devices together; then each is served from its cache and from the row the catalog held as the call
        came, and `at` is the gateway's clock once that wait is over."""
        given = request.query.getall("ids", [])
        wanted = given[0].split(",") if len(given) == 1 else []
        if not 1 <= len(wanted) <= IDS_MOST or not all(SESSION_ID.fullmatch(one) for one in wanted):
            raise GatewayError("malformed")
        pacer.take_onscreen_read(request[DEVICE]["device_id"], ctx.clock.now())
        listed = {} if ctx.catalog is None else ctx.catalog.sessions()
        shown = [listed[one] for one in dict.fromkeys(wanted) if one in listed and not listed[one].archived]
        await ctx.fleet.said.ensure(shown, fresh_s=said.FLOOR_S, wait_s=said.WAIT_S)
        at = ts(ctx.clock.now())
        kept = [(session, ctx.fleet.said.get(session.id)) for session in shown]
        rows = await asyncio.to_thread(
            lambda: [{"id": session.id, **_onscreen_values(session, entry)} for session, entry in kept])
        return json_response({"sessions": rows, "at": at})

    async def detail(request: web.Request) -> web.Response:
        """C3.7 (CC-54): a session's row as the snapshot serves it, the on-screen read's four values and its whole
        last response (`shape.fleet.response_block`). An id out of C0.5's form is `malformed`; a session the snapshot
        does not list, an archived one included, is `session_not_listed`; then the device's detail budget. The row is
        read once, before the budget is spent, and the doing line is of that same listing. The said read reads the
        session again when its last read is `said.DETAIL_FRESH_S` old; a session on an unreachable host is not read,
        and is served from the cache and its last listing. `at` is the gateway's clock once the wait is over."""
        session_id = request.match_info["session_id"]
        if not SESSION_ID.fullmatch(session_id):
            raise GatewayError("malformed")
        row = await ctx.fleet.session_row(session_id, ctx.clock.now())
        if row is None:
            raise GatewayError("session_not_listed")
        session = ctx.catalog.session(session_id)  # the row's own: no task has run since the snapshot that listed it
        pacer.take_detail_read(request[DEVICE]["device_id"], ctx.clock.now())
        await ctx.fleet.said.ensure([session], fresh_s=said.DETAIL_FRESH_S, wait_s=said.WAIT_S)
        at, kept = ts(ctx.clock.now()), ctx.fleet.said.get(session_id)
        values, response = await asyncio.to_thread(lambda: (_onscreen_values(session, kept), response_block(kept)))
        return json_response({"session": row, "said": values["said"], "said_at": values["said_at"],
                              "doing": values["doing"], "last_response": response, "as_of": values["as_of"], "at": at})

    # No HEAD beside the GETs, as for every read (`api.reads`).
    return [web.get("/v1/fleet", fleet, allow_head=False), web.get("/v1/sessions", onscreen, allow_head=False),
            web.get("/v1/sessions/{session_id}", detail, allow_head=False)]


def _onscreen_values(session: Session, kept: said.Said | None) -> dict:
    """The on-screen read's four values for `session` (C3.7), `kept` what the said read holds of it: `said`, the
    said line of its last response, and `said_at`, that response's time, each None when it has none; `doing`, the
    doing line of its row (C11.9); and `as_of`, when the read that `said` comes from was made, None before one."""
    return {"said": None if kept is None else said_line(kept.content),
            "said_at": None if kept is None or kept.at is None else ts(kept.at),
            "doing": doing_line(session),
            "as_of": None if kept is None else ts(kept.as_of)}
