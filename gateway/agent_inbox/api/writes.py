"""The app's held writes (design §6.6, §12.5; contracts C2.3, C3.1, C3.3): the calls that place holds, and the one
that undoes a hold. Each held op's effect, and its `on_drop` hook, is its entry of `appliers.HOLD_APPLIERS`, which the
tasks of the calls fill (Tasks 31 to 35), so that the hold manager imports nothing of the web layer (the coordinator's
ruling on Task 29).

`DELETE /v1/holds/{hold_id}` (C3.3) undoes a hold for the device that placed it, while it is held. Its record keeps the
request's signature and names its verdict: `Holds.cancel` writes the accepted one in the cancel's transaction, and a
refusal is recorded under the same op, `hold-cancel`, with its code (`api.app._refusal_recorded`, the coordinator's
ruling on Task 12).
"""
from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_response, request_sig
from agent_inbox.context import Context


def routes(ctx: Context) -> list[web.RouteDef]:
    async def cancel(request: web.Request) -> web.Response:
        """C3.3: undo a hold of the signing device's while it is held: 200 with `{"hold_id", "state", "op",
        "target"}`, and the same again for a hold cancelled already. 404 `hold_not_found` for an unknown hold, another
        device's, and one the gateway dropped, which never took effect and leaves nothing to undo; 409 `hold_applied`
        once it has taken effect. The body says nothing, and is not read."""
        device_id, hold_id = request[DEVICE]["device_id"], request.match_info["hold_id"]
        named = hold_id if ids.UUID4.fullmatch(hold_id) else None  # any other text names no hold, and is no record's
        with _refusal_recorded(ctx, request, "hold-cancel", device_id=device_id, hold_id=named):
            body = ctx.holds.cancel(hold_id, device_id, ctx.clock.now(), request_sig=request_sig(request))
        return json_response(body)

    return [web.delete("/v1/holds/{hold_id}", cancel)]
