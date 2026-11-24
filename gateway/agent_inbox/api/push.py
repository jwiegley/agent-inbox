"""A browser's calls for its own push subscription (C7.10, "The calls"; CC-89; the design of 2026-11-16, 10.2). Each
is signed with the device's `sig` key, as any call is, in both listener modes, and each reads, changes or tries the
signing device's subscription and no other's. The three that write name a `write_id` of the device's making (C3.1;
John's decision J54), the `PUT` and the test in their bodies and the `DELETE` in its query, and one that names none in
its form, or one that a record of the device's names already, is 400 `malformed`, the first of its refusals; each
record of the three names the device and that id (`writes.signed_write`), so that a sync's summary serves it and the
device holds it to its journal:

- `GET /v1/push`: the gateway's VAPID public key, which a browser subscribes under, and the device's subscription
  as `notify.push.state_json` gives it, null where it has none. 409 `push_off` while web push is not configured.
- `PUT /v1/push/subscription`, with what a browser's `PushSubscription` gives, `{"endpoint", "p256dh", "auth"}`, and its
  `write_id`: the device's subscription made, or replaced, and `GET`'s body. Its refusals, in this order: 400
  `malformed`, for a body that is no object, an `endpoint` out of its form (`pushcall.parse_endpoint`), a `p256dh` that
  is not 87 characters of base64url holding a point on P-256 in its 65 uncompressed bytes, and an `auth` that is not 22
  characters holding 16 bytes; 409 `push_off`; 422 `push_host_refused`, for an endpoint in form whose host is no push
  service's (`pushcall.check_host`). So a body out of shape is told so whether web push is configured or not, and the
  host's rule is asked only of a gateway that sends.
- `DELETE /v1/push/subscription?write_id=`: the device's subscription removed, with what was owed to it and what
  stood on it. 200 `{"subscription": null}` whether one stood or not and whether web push is configured or not: a
  removal that names a `write_id` of its own, in its form and not spent, is never refused.
- `POST /v1/push/test`, with `{"write_id"}`: one notification queued for the device, by which its browser shows that
  web push reaches it, and 202 `{"queued": true}`. It goes at the notifier's next step, counts nothing toward the day
  and leaves no card's row; a test that is queued is one `push-test` record, the device's and its write's id's, with
  the request's signature. Its refusals, in this order: 400 `malformed`, for a body that is no object; 409 `push_off`,
  while the gateway has no push sender; 422 `no_subscription`, while the device holds no subscription or its own has
  expired; 429 `rate_limited`, for a second test within a minute of one that was queued (TEST_PER_MINUTE), with the
  whole seconds to wait. A refusal spends no minute.

The endpoint is a bearer address and the two keys are the browser's own: no response of these calls holds any of the
three, and a refusal holds its code and its line alone. No refusal of these calls is recorded.
"""
import math

from aiohttp import web

from agent_inbox.api.app import DEVICE, json_body, json_response
from agent_inbox.api.writes import query_write, signed_write
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.context import Context
from agent_inbox.limits import TokenBucket
from agent_inbox.model import tag_of
from agent_inbox.notify import push
from agent_inbox.notify.pushcall import check_host, parse_endpoint
from agent_inbox.notify.webpush import check_keys, unb64u
from agent_inbox.store import txn
from agent_inbox.vocab import GatewayError

P256DH_CHARS = 87  # a P-256 point's 65 uncompressed bytes in base64url without padding
AUTH_CHARS = 22  # a subscription's 16-byte secret likewise
TEST_PER_MINUTE = 1  # C7.10: the tests of web push that one device may ask for in a minute, one at a time
TEST_ID = "push-test"  # what a test's tag is made of, as an item's is of its id (C7.1): one tag for every test


def _key_bytes(text: object, chars: int) -> bytes:
    """The bytes of one of a subscription's keys as the body gives it: a str of exactly `chars` characters of
    base64url without padding, read strictly (`webpush.unb64u`). Anything else is a ValueError."""
    if not isinstance(text, str) or len(text) != chars:
        raise ValueError("a subscription's key is base64url of its own length")
    return unb64u(text)


def routes(ctx: Context) -> list[web.RouteDef]:
    """C7.10's four calls over `ctx`, each taking the device's `sig` key, the default of `api.app.ROUTE_KEYS`. The
    buckets that hold each device to its tests a minute are these routes' own, one a device, in memory: a restart
    forgets them, and they are as many as the devices that have asked for a test."""
    tests: dict[str, TokenBucket] = {}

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
        `push_host_refused` in that order. The same subscription put again changes nothing and answers the same. Of the
        body the three keys and `write_id` are read, and any other is not (CC-3). The write looks at the device again,
        in its own transaction: one revoked since the request was authenticated, as at the terminal meanwhile, is
        `device_revoked` with nothing written (`push.subscribe`; S3 of the whole-branch review)."""
        body = json_body(request)
        sig = signed_write(ctx, request, body.get("write_id"))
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
        push.subscribe(ctx.db, device_id, endpoint, p256dh, auth, ctx.clock.now(), request_sig=sig)
        ctx.bus.notify()
        return json_response(state(device_id))

    async def drop(request: web.Request) -> web.Response:
        """C7.10: the signing device's subscription removed, with its queue and its cards; the same answer where
        it had none, and while web push is not configured. Its one refusal is `malformed`, for a query that does
        not name the removal's `write_id` once and in its form (`writes.query_write`), or names one that is spent
        (`writes.signed_write`)."""
        push.unsubscribe(ctx.db, request[DEVICE]["device_id"], "device", ctx.clock.now(),
                         request_sig=signed_write(ctx, request, query_write(request)))
        return json_response({"subscription": None})

    async def queue_test(request: web.Request) -> web.Response:
        """C7.10: one `test` message queued for the signing device, after `malformed`, `push_off`, `no_subscription`
        and `rate_limited` in that order, so that a test which cannot be sent spends no minute of the device's. The
        row is `active` under the tag of TEST_ID, of no decision, and its acceptance counts nothing toward the day;
        a device's queue keeps one `test` row, so a test asked for while one waits adds none (`PushSender.enqueue`).
        A test that is queued is recorded as `push-test`, with the device, its `write_id` and the request's
        signature; a refusal is not recorded. The bus is told, at whose word the notifier steps without waiting out
        its second (`Notifier.run`)."""
        sig = signed_write(ctx, request, json_body(request).get("write_id"))
        sender = None if ctx.notifier is None else ctx.notifier.push
        if sender is None:
            raise GatewayError("push_off")
        device_id, now = request[DEVICE]["device_id"], ctx.clock.now()
        held = push.subscription(ctx.db, device_id)
        if held is None or held["state"] == "expired":
            raise GatewayError("no_subscription")
        bucket = tests.setdefault(device_id, TokenBucket(per_minute=TEST_PER_MINUTE, burst=1))
        wait = math.ceil(bucket.wait_s(now))
        if wait:
            raise GatewayError("rate_limited", retry_after_s=wait, n=wait)
        bucket.take(now)
        with txn(ctx.db):  # the row and its record, together or not at all
            sender.enqueue(device_id, tag_of(TEST_ID, ctx.tag_key), "test", now, level="active")
            append_audit(ctx.db, audit_body("push-test", now, request_sig=sig, verdict="accepted"), now)
        ctx.bus.notify()
        return json_response({"queued": True}, status=202)

    return [web.get("/v1/push", read, allow_head=False), web.put("/v1/push/subscription", put),
            web.delete("/v1/push/subscription", drop), web.post("/v1/push/test", queue_test)]
