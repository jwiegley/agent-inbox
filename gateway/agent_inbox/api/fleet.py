"""The fleet's calls (design §10; contracts C3.7): `GET /v1/fleet`, the snapshot of every host, session, conductor,
steward and topic, as the context's collector builds it (`fleet.FleetCollector`); the two session reads, which
serve what the snapshot leaves out: `GET /v1/sessions?ids=`, the on-screen read (CC-53), the said line and the doing
line of the rows on screen, and `GET /v1/sessions/{session_id}`, a session's detail (CC-54), its row with those two
lines and its whole last response; and `GET /v1/stewards/{name}`, a steward's detail (CC-55), its Conductor with its
members, its newest decisions and, for `?digest=1` alone, its DIGEST.md.

The snapshot is not paced (C3.2): the collector builds it in memory, from what the catalog, the engine's ticks and the
mail reader last read, and runs no program for it.

The session reads alone start the said read (`readers.said`), so that only a session someone looks at is read: each
names the sessions it serves to it, which reads those that are due and waits at most `said.WAIT_S` for them, and then
serves what its cache holds, with the doing line of each session's row: the detail the line whatever it names
(`shape.fleet.doing_line`), the on-screen read the line only when it names work of the session's own, and none for a
background shell, a monitor or a watcher alone (`shape.fleet.own_doing_line`), so that such a session's row shows
what it said. They serve a Positron session's words whole,
as any other's: they are two of C1.6's six calls. What a session said is stripped of its escape sequences,
sanitized and cut once, when it is read (`readers.said.kept_of`), and served as the said read's cache holds it, its
time only when C0.3 can carry it (`_kept`). Each read checks its request's form, then, the detail, that its session
is listed, and only then spends the device's budget, the on-screen read's or the details' (`limits.ReadPacer`;
C3.2's fourth and fifth), so that a refusal spends nothing and runs nothing.

The steward's detail starts no said read and runs no program: it serves the steward's files as the collector holds
them, sanitized (`FleetCollector.steward_detail`), a Positron steward's whole, as its title is (C1.6). It checks its
query, then that the name is a steward's, and then spends the details' budget, the session detail's own; only after
that is DIGEST.md read, so that a refusal reads no file of the steward's.

None of the four writes or records anything, and none logs anything of its own: the said read logs each read by its
session's id, its host and a code (SEC-11)."""
import dataclasses

from aiohttp import web

from agent_inbox.api.app import DEVICE, json_response
from agent_inbox.clock import carried, ts
from agent_inbox.context import Context
from agent_inbox.ids import SESSION_ID
from agent_inbox.limits import ReadPacer
from agent_inbox.readers import said
from agent_inbox.shape.fleet import doing_line, own_doing_line, response_block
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
        """C3.7 (CC-53): the said line and the doing line of the rows on screen, the doing line only where it names
        work of the session's own (`shape.fleet.own_doing_line`). `ids` is given once and names 1 to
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
        rows = [{"id": session.id, **_said_and_doing(_kept(ctx, session.id), own_doing_line(session))}
                for session in shown]
        return json_response({"sessions": rows, "at": at})

    async def detail(request: web.Request) -> web.Response:
        """C3.7 (CC-54): a session's row as the snapshot serves it, the on-screen read's said line with its two
        times, the doing line of its row whatever work that names (`shape.fleet.doing_line`), and its whole last
        response (`shape.fleet.response_block`). An id out of C0.5's form is `malformed`; a session the snapshot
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
        at, kept = ts(ctx.clock.now()), _kept(ctx, session_id)
        values, response = _said_and_doing(kept, doing_line(session)), response_block(kept)
        return json_response({"session": row, "said": values["said"], "said_at": values["said_at"],
                              "doing": values["doing"], "last_response": response, "as_of": values["as_of"], "at": at})

    async def steward(request: web.Request) -> web.Response:
        """C3.7 (CC-55): a steward's detail, its Conductor as the snapshot serves it, its members, its newest
        decisions and, when asked, its DIGEST.md (`FleetCollector.steward_detail`). The query is empty or exactly
        `digest=1`, as it was sent, else `malformed`; a name that is no steward `conductor status` names is
        `not_a_steward`, the director's and any other conductor's included; then the device's detail budget. The
        check is the detail without its digest, which reads what the collector holds and no file; it is what is
        served unless the digest is asked for, and then the detail is made again with DIGEST.md read, the one read
        the budget is spent ahead of. A steward that `conductor status` stopped naming between the two is
        `not_a_steward` then."""
        asked = request.rel_url.raw_query_string
        if asked not in ("", "digest=1"):
            raise GatewayError("malformed")
        name = request.match_info["name"]
        body = await ctx.fleet.steward_detail(name, ctx.clock.now(), digest=False)
        if body is None:
            raise GatewayError("not_a_steward")
        pacer.take_detail_read(request[DEVICE]["device_id"], ctx.clock.now())
        if asked:
            body = await ctx.fleet.steward_detail(name, ctx.clock.now(), digest=True)
            if body is None:
                raise GatewayError("not_a_steward")
        return json_response(body)

    # No HEAD beside the GETs, as for every read (`api.reads`).
    return [web.get("/v1/fleet", fleet, allow_head=False), web.get("/v1/sessions", onscreen, allow_head=False),
            web.get("/v1/sessions/{session_id}", detail, allow_head=False),
            web.get("/v1/stewards/{name}", steward, allow_head=False)]


def _kept(ctx: Context, session_id: str) -> said.Said | None:
    """What the said read holds of the session (`SaidReader.get`), its response's time one that C0.3 can carry, else
    none (`clock.carried`): the said read keeps no other, and no call fails on one that it hands on all the same (F2
    of the dashboard's whole-branch review)."""
    kept = ctx.fleet.said.get(session_id)
    return kept if kept is None or carried(kept.at) is not None else dataclasses.replace(kept, at=None)


def _said_and_doing(kept: said.Said | None, doing: str | None) -> dict:
    """The four values that the on-screen read and the detail both serve of a session (C3.7), in their order, `kept`
    what the said read holds of it: `said`, the said line of its last response, and `said_at`, that response's time,
    each None when it has none; `doing`, the line that the call serves of the session's row (C11.9), which its caller
    chooses; and `as_of`, when the read that `said` comes from was made, None before one."""
    return {"said": None if kept is None else kept.said,
            "said_at": None if kept is None or kept.at is None else ts(kept.at),
            "doing": doing,
            "as_of": None if kept is None else ts(kept.as_of)}
