"""The pairing call (C6; design §13.3): `POST /v1/pair`, a device's request to pair, signed by the new key that its
body carries, which the authentication middleware has checked before the handler runs.

The audit record of the call keeps the request's signature and names its verdict (design §12.9; the coordinator's
ruling on Task 12): the record of the change it makes, `pair-begin` with the verdict `accepted`, and the record of a
refusal by its handler, under the same op with the verdict `refused` and the refusal's code, when an enrolled device
signed the call (`api.app._refusal_recorded`). The middleware's refusals come before the handler and write no record.

The change appends its `roster` event, and wakes the event streams at once (`Bus.notify`), so that a page sees the
device pending as it pairs (the coordinator's ruling on Task 27)."""
from aiohttp import web

from agent_inbox.api.app import DEVICE, KEYID, _refusal_recorded, json_body, json_response, request_sig
from agent_inbox.context import Context
from agent_inbox.pairing import begin_pairing


def routes(ctx: Context) -> list[web.RouteDef]:
    async def pair(request: web.Request) -> web.Response:
        """C6.2: a browser's new key, posted with its code."""
        signer = request[DEVICE]  # the device that signed, or None for a new device's `pair:` key
        with _refusal_recorded(ctx, request, "pair-begin", device_id=None if signer is None else signer["device_id"]):
            started = begin_pairing(ctx.db, ctx.cfg, json_body(request), request[KEYID], ctx.clock.now(),
                                    request_sig=request_sig(request))
        ctx.bus.notify()
        return json_response(started, 202)

    return [web.post("/v1/pair", pair)]
