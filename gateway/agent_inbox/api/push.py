"""A browser's calls for its own push subscription (C7.10, "The calls"; CC-89; the design of 2026-11-16, 10.2). Each
is signed with the device's `sig` key, as any call is, in both listener modes, and each reads and changes the signing
device's subscription and no other's:

- `GET /v1/push`: the gateway's VAPID public key, which a browser subscribes under, and the device's subscription
  as `notify.push.state_json` gives it, null where it has none. 409 `push_off` while web push is not configured.
- `PUT /v1/push/subscription`, with what a browser's `PushSubscription` gives, `{"endpoint", "p256dh", "auth"}`: the
  device's subscription made, or replaced, and `GET`'s body. Its refusals, in this order: 400 `malformed`, for a body
  that is no object, an `endpoint` out of its form (`pushcall.parse_endpoint`), a `p256dh` that is not 87 characters
  of base64url holding a point on P-256 in its 65 uncompressed bytes, and an `auth` that is not 22 characters
  holding 16 bytes; 409 `push_off`; 422 `push_host_refused`, for an endpoint in form whose host is no push
  service's (`pushcall.check_host`). So a body out of shape is told so whether web push is configured or not, and
  the host's rule is asked only of a gateway that sends.
- `DELETE /v1/push/subscription`: the device's subscription removed, with what was owed to it and what stood on it.
  200 `{"subscription": null}` whether one stood or not and whether web push is configured or not: a removal is
  never refused.

The endpoint is a bearer address and the two keys are the browser's own: no response of these calls holds any of the
three, and a refusal holds its code and its line alone. No refusal of these calls is recorded.
"""
from aiohttp import web

from agent_inbox.api.app import DEVICE, json_body, json_response, request_sig
from agent_inbox.context import Context
from agent_inbox.notify import push
from agent_inbox.notify.pushcall import check_host, parse_endpoint
from agent_inbox.notify.webpush import check_keys, unb64u
from agent_inbox.vocab import GatewayError

P256DH_CHARS = 87  # a P-256 point's 65 uncompressed bytes in base64url without padding
AUTH_CHARS = 22  # a subscription's 16-byte secret likewise


def _key_bytes(text: object, chars: int) -> bytes:
    """The bytes of one of a subscription's keys as the body gives it: a str of exactly `chars` characters of
    base64url without padding, read strictly (`webpush.unb64u`). Anything else is a ValueError."""
    if not isinstance(text, str) or len(text) != chars:
        raise ValueError("a subscription's key is base64url of its own length")
    return unb64u(text)


def routes(ctx: Context) -> list[web.RouteDef]:
    """C7.10's three calls over `ctx`, each taking the device's `sig` key, the default of `api.app.ROUTE_KEYS`."""
    def state(device_id: str) -> dict:
        """`GET /v1/push`'s body for the device, which `PUT` answers with too. Web push is configured."""
        return {"vapid_public_key": ctx.vapid.public_b64, "subscription": push.state_json(ctx.db, device_id)}

    async def read(request: web.Request) -> web.Response:
        """C7.10: the VAPID public key and the signing device's own subscription; `push_off` with no VAPID key."""
        if ctx.vapid is None:
            raise GatewayError("push_off")
        return json_response(state(request[DEVICE]["device_id"]))

    async def put(request: web.Request) -> web.Response:
        """C7.10: the signing device's subscription made or replaced, after `malformed`, `push_off` and
        `push_host_refused` in that order. The same subscription put again changes nothing and answers the same.
        Of the body the three keys are read, and any other is not (CC-3)."""
        body = json_body(request)
        endpoint = parse_endpoint(body.get("endpoint"), ctx.cfg.env)
        try:
            p256dh, auth = _key_bytes(body.get("p256dh"), P256DH_CHARS), _key_bytes(body.get("auth"), AUTH_CHARS)
            check_keys(p256dh, auth)
        except ValueError:
            raise GatewayError("malformed") from None
        if ctx.vapid is None:
            raise GatewayError("push_off")
        check_host(endpoint, ctx.cfg.env)
        device_id = request[DEVICE]["device_id"]
        push.subscribe(ctx.db, device_id, endpoint, p256dh, auth, ctx.clock.now(), request_sig=request_sig(request))
        ctx.bus.notify()
        return json_response(state(device_id))

    async def drop(request: web.Request) -> web.Response:
        """C7.10: the signing device's subscription removed, with its queue and its cards; the same answer where
        it had none, and while web push is not configured."""
        push.unsubscribe(ctx.db, request[DEVICE]["device_id"], "device", ctx.clock.now(),
                         request_sig=request_sig(request))
        return json_response({"subscription": None})

    return [web.get("/v1/push", read, allow_head=False), web.put("/v1/push/subscription", put),
            web.delete("/v1/push/subscription", drop)]
