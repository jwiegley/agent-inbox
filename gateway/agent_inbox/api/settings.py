"""The settings' calls (C3.9): `GET /v1/settings`, the gateway's own settings as they stand, and
`POST /v1/settings/auto-approve`, Auto-approve set on or off (C8.22; `agent_inbox.settings`). Both take the `sig` key
of an active device, the default of `api.app.ROUTE_KEYS`: a setting is the gateway's, one value for every device, so
any paired device reads it and sets it, and the record says which did.

The set is a signed write that is no answer and no message, so its body names a `write_id` of the device's making
(C3.1; `writes.signed_write`), and its record, accepted or refused (`api.app._refusal_recorded`), names the device
and that id. It is not held: it types nothing into any session, and is undone by setting it back. Nor does it ask
the write switches: turning Auto-approve off must go through while answers are switched off, and turning it on
approves nothing while they are (`executors.ownsubmit` asks them for each answer). The bus is told, so that each
stream sends the health frame that carries the new value (C10.1) without waiting for its next round."""
from aiohttp import web

from agent_inbox import settings
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response
from agent_inbox.api.writes import named_write, signed_write
from agent_inbox.context import Context
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    async def read(request: web.Request) -> web.Response:
        """C3.9: every setting as the store holds it now."""
        return json_response({settings.AUTO_APPROVE: settings.auto_approve(ctx.db)})

    async def set_auto_approve(request: web.Request) -> web.Response:
        """C3.9: `{"enabled", "write_id"}` sets Auto-approve in the signing device's name, and the setting as it
        then stands is returned. A body without a `write_id` of its form, or with one that is spent, or whose
        `enabled` is no boolean, is `malformed`, and sets nothing."""
        device_id = request[DEVICE]["device_id"]
        named = {"device_id": device_id, "write_id": None}
        with _refusal_recorded(ctx, request, settings.SET_OP, **named):
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, settings.SET_OP, **named):
            sig, enabled = signed_write(ctx, request, body.get("write_id")), body.get("enabled")
            if type(enabled) is not bool:
                raise GatewayError("malformed")
        value = settings.set_auto_approve(ctx.db, enabled, device_id, ctx.clock.now(), request_sig=sig)
        ctx.bus.notify()
        return json_response({settings.AUTO_APPROVE: value})

    return [web.get("/v1/settings", read, allow_head=False), web.post("/v1/settings/auto-approve", set_auto_approve)]
