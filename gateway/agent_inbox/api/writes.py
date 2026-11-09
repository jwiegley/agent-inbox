"""The app's held writes (design §6.6, §12.5; contracts C2.3, C3.1, C3.3): what each held op does once its hold falls
due, and the call that undoes a hold.

`HOLD_APPLIERS` gives each op of C2.3 its effect: a coroutine function that takes the context and the hold as the hold
manager applies it (`holds.Holds.tick`), C2.3's Hold with the `answer_id` it was placed under. Tasks 31 to 35 fill it,
each with its own ops. A hold whose op has no applier is handled as one whose applier failed, although no effect ran:
`tick` has already marked it `applied`, so an Undo gets `hold_applied`; the lookup's KeyError is logged by its class
name; the hold's items still `held` or `sending` become `uncertain`, and so does its answer's receipt while unsettled;
and it is never tried again.

`DELETE /v1/holds/{hold_id}` (C3.3) undoes a hold for the device that placed it, while it is held. Its record keeps the
request's signature and names its verdict: `Holds.cancel` writes the accepted one in the cancel's transaction, and a
refusal is recorded under the same op, `hold-cancel`, with its code (`api.roster`'s rule, the coordinator's ruling on
Task 12).
"""
from collections.abc import Awaitable, Callable

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, json_response, request_sig
from agent_inbox.api.roster import _refusal_recorded
from agent_inbox.context import Context

HOLD_APPLIERS: dict[str, Callable[[Context, dict], Awaitable[None]]] = {}


def apply_hold(ctx: Context, hold: dict) -> Awaitable[None]:
    """`hold`'s effect, from its op's applier, for the hold manager to await. An op with no applier is a KeyError."""
    return HOLD_APPLIERS[hold["op"]](ctx, hold)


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
