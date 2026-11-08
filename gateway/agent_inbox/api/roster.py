"""The roster calls (C3.6, C6; design §13.3): pairing a device, an enrolled device's approval of a second one, the
revocation of another device, and the breaker's reset. The last three take the signing device's roster key, a fresh
Face ID (CC-26), which the authentication middleware has checked before any of these handlers runs."""
from aiohttp import web

from agent_inbox.api.app import DEVICE, KEYID, json_body, json_response
from agent_inbox.context import Context
from agent_inbox.pairing import approve_device, begin_pairing, revoke_device
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    async def pair(request: web.Request) -> web.Response:
        """C6.2: a new device's two keys, or a rekey's new roster key, compared with the gateway's own pin (C6.3)."""
        started = begin_pairing(ctx.db, ctx.cfg, json_body(request), request[KEYID], ctx.pin, ctx.clock.now())
        return json_response(started, 202)

    async def approve(request: web.Request) -> web.Response:
        """C6.4: the signing device approves a second one, which awaits only that. The body is `{}`."""
        json_body(request)  # an object, whose keys say nothing here (CC-3)
        approver = request[DEVICE]["device_id"]
        device = approve_device(ctx.db, request.match_info["device_id"], approver, ctx.clock.now())
        return json_response({"device": device})

    async def revoke(request: web.Request) -> web.Response:
        """C3.6: the signing device revokes another one, once the body confirms it: `{"confirmed": true}`."""
        if json_body(request).get("confirmed") is not True:
            raise GatewayError("needs_confirmation")
        by = f"device:{request[DEVICE]['device_id']}"
        device = revoke_device(ctx.db, request.match_info["device_id"], by, ctx.clock.now())
        return json_response({"device": device})

    async def reset_breaker(request: web.Request) -> web.Response:
        """C3.6: clear a tripped breaker, in the signing device's name; the kill switch is never cleared from a device
        (§13.10). The body is `{}`."""
        json_body(request)  # an object, whose keys say nothing here (CC-3)
        breaker = ctx.switches.reset_breaker(ctx.clock.now(), by=request[DEVICE]["device_id"])
        return json_response({"breaker": breaker})

    return [web.post("/v1/pair", pair),
            web.post("/v1/devices/{device_id}/approve", approve),
            web.post("/v1/devices/{device_id}/revoke", revoke),
            web.post("/v1/breaker/reset", reset_breaker)]
