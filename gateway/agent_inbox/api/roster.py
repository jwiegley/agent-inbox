"""The roster calls (C3.6, C6; design §13.3): pairing a device, an enrolled device's approval of a second one, the
revocation of another device, and the breaker's reset. The last three take the signing device's roster key, a fresh
Face ID (CC-26), which the authentication middleware has checked before any of these handlers runs.

The audit record of each call keeps the request's signature and names its verdict (design §12.9; the coordinator's
ruling on Task 12): the record of the change it makes, under the change's op with the verdict `accepted`, and the
record of a refusal by its handler, under the same op with the verdict `refused` and the refusal's code, when an
enrolled device signed the call (`_refusal_recorded`). The middleware's refusals come before any handler and write
no record."""
from collections.abc import Iterator
from contextlib import contextmanager

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, KEYID, json_body, json_response, request_sig
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.pairing import approve_device, begin_pairing, revoke_device
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    async def pair(request: web.Request) -> web.Response:
        """C6.2: a new device's two keys, or a rekey's new roster key, compared with the gateway's own pin (C6.3)."""
        signer = request[DEVICE]  # a rekey's device, or None for a new device's `pair:` key
        with _refusal_recorded(ctx, request, "pair-begin", device_id=None if signer is None else signer["device_id"]):
            started = begin_pairing(ctx.db, ctx.cfg, json_body(request), request[KEYID], ctx.pin, ctx.clock.now(),
                                    request_sig=request_sig(request))
        return json_response(started, 202)

    async def approve(request: web.Request) -> web.Response:
        """C6.4: the signing device approves a second one, which awaits only that. The body is `{}`."""
        target, approver = request.match_info["device_id"], request[DEVICE]["device_id"]
        with _refusal_recorded(ctx, request, "device-approve", device_id=_named(target), by=f"device:{approver}"):
            json_body(request)  # an object, whose keys say nothing here (CC-3)
            device = approve_device(ctx.db, target, approver, ctx.clock.now(), request_sig=request_sig(request))
        return json_response({"device": device})

    async def revoke(request: web.Request) -> web.Response:
        """C3.6: the signing device revokes another one, once the body confirms it: `{"confirmed": true}`. The revoked
        device's event streams end at once (C2.4, `Bus.close_device`)."""
        target, by = request.match_info["device_id"], f"device:{request[DEVICE]['device_id']}"
        with _refusal_recorded(ctx, request, "device-revoke", device_id=_named(target), by=by):
            if json_body(request).get("confirmed") is not True:
                raise GatewayError("needs_confirmation")
            device = revoke_device(ctx.db, target, by, ctx.clock.now(), request_sig=request_sig(request))
        ctx.bus.close_device(device["device_id"])
        return json_response({"device": device})

    async def reset_breaker(request: web.Request) -> web.Response:
        """C3.6: clear a tripped breaker, in the signing device's name; the kill switch is never cleared from a device
        (§13.10). The body is `{}`."""
        by = request[DEVICE]["device_id"]
        with _refusal_recorded(ctx, request, "breaker", by=by):
            json_body(request)  # an object, whose keys say nothing here (CC-3)
            breaker = ctx.switches.reset_breaker(ctx.clock.now(), by=by, request_sig=request_sig(request))
        return json_response({"breaker": breaker})

    return [web.post("/v1/pair", pair),
            web.post("/v1/devices/{device_id}/approve", approve),
            web.post("/v1/devices/{device_id}/revoke", revoke),
            web.post("/v1/breaker/reset", reset_breaker)]


@contextmanager
def _refusal_recorded(ctx: Context, request: web.Request, op: str, **named: object) -> Iterator[None]:
    """Record a refusal that the block raises, then raise it on: `op` with `verdict` `refused`, the refusal's `code`,
    the ids `named` and the request's signature. A request that no enrolled device signed, a new device's pairing under
    its `pair:` key, is left unrecorded: that key vouches for no one, so its refusal is one before authentication, as
    the middleware's are, and recording it would let any host that reaches the listeners grow the audit, and every
    device's sync, at will. It is logged once instead, as `pair.refused` with its code and nothing else, no address,
    key or PIN (the coordinator's ruling on Task 15c)."""
    try:
        yield
    except GatewayError as err:
        if request[DEVICE] is None:
            log_event("pair.refused", code=err.code)
        else:
            now = ctx.clock.now()
            append_audit(ctx.db, audit_body(op, now, request_sig=request_sig(request), verdict="refused",
                                            code=err.code, **named), now)
        raise


def _named(device_id: str) -> str | None:
    """A device id from a call's path as its record keeps it: an id of C0.5's shape, or None for any other text, which
    names no device."""
    return device_id if ids.DEVICE_ID.fullmatch(device_id) else None
