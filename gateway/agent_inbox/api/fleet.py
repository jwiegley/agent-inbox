"""The fleet's calls (design §10; contracts C3.7): `GET /v1/fleet`, the snapshot of every host, session, conductor,
steward and topic, as the context's collector builds it (`fleet.FleetCollector`).

The call writes nothing, records nothing and is not paced (C3.2): the collector builds its snapshot in memory, from
what the catalog, the engine's ticks and the mail reader last read, and runs no program for it."""
from aiohttp import web

from agent_inbox.api.app import json_response
from agent_inbox.context import Context


def routes(ctx: Context) -> list[web.RouteDef]:
    async def fleet(request: web.Request) -> web.Response:
        """C3.7: the snapshot at the gateway's clock, with `fleet_rev` (CC-51). The collector is the context's as it
        stands at the call. Before the engine's first tick the stewards' files are read for it, off the event loop,
        while `conductor status` names a steward (`FleetCollector.snapshot`)."""
        return json_response(await ctx.fleet.snapshot(ctx.clock.now()))

    # No HEAD beside the GET, as for every read (`api.reads`).
    return [web.get("/v1/fleet", fleet, allow_head=False)]
