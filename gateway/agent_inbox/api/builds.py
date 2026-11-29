"""The builds' and the refresh's calls (C3.2, C3.5; design §14.3): `GET /v1/builds`, the review of the app's commits
since the approved build; `POST /v1/builds/approve`, a commit approved for hera's refresh to install from John's
unlocked phone with its `sig` key, the HEAD that the review shows, while its diff is not one the sanitizer altered, and
no other (`builds.approve_build_async`); and `POST /v1/refresh`, a device's request for a refresh while it is home
(`builds.request_refresh`). The review's and the approval's git runs in a thread, each command within its 10 s, so that
the event loop, and every stream with it, goes on meanwhile, and one approval is made at a time (the coordinator's
ruling on Task 37, in 40c). The approval and the request meet the kill switch and the breaker before anything else is
asked of them (§12.7 check 3; M35 of the whole-branch review, ruled by the coordinator).

Each call that writes is recorded with the request's signature (§12.9, which records every request; the coordinator's
rulings on Task 12 and on Task 37, in 40c): an approval under `build-approve` and a request under `refresh`, each with
the verdict `accepted` in the transaction of what it changes, and a refusal by the handler under the same op, with the
verdict `refused`, its code and what the request named (`api.app._refusal_recorded`), which `audit.approvals` leaves
out. An approval names no answer and no message, so its body names a `write_id` of the device's making (C3.1, C3.5;
John's decision J54), and each of its records, accepted or refused, names the device that signed it and that id
(`writes.signed_write`), as the router's approval does (`api.router`), so that a sync's summary serves both and the
device holds an approval made in its name to its journal. And it is no call of a web device's, whose page never makes
it (the web app's design, 5.5 and section 8): a device of platform `web` is refused `roster_required`, as the roster's
calls answer it (C4.4), before anything of its body is read, so that a browser's key, which no hardware holds,
approves no build (the whole-branch review's seat G; the fix wave's Task 50). An approval whose refresh could not be
asked for stands (`builds.RefreshUnasked`): it is answered as approved and logged as `build.request_unwritten`. A
request's body is C3.5's `{"profile_expires_at"}`, read for its shape alone: the device reports the same expiry at
every sync (C9.4), which keeps it on the device's row."""
import asyncio

from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import (DEVICE, _refusal_recorded, json_body, json_response, listener_of, read_off_loop,
                                 request_sig)
from agent_inbox.api.writes import named_write, signed_write
from agent_inbox.builds import RefreshUnasked, app_status, approve_build_async, request_refresh
from agent_inbox.clock import is_timestamp
from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    approving = asyncio.Lock()  # one approval at a time, from its checks to its record (`builds.approve_build_async`)

    async def review(request: web.Request) -> web.Response:
        """C3.2: the approved build, HEAD, the commits since that change the app, and their diff, read in a thread on a
        connection of its own (`api.app.read_off_loop`)."""
        return json_response(await read_off_loop(ctx.cfg, app_status))

    async def approve_commit(request: web.Request) -> web.Response:
        """C3.5: `{"commit", "write_id"}` approved for install, in the signing device's name. A device of platform
        `web` is `roster_required`, whatever its body. A body without a `write_id` of its form, or with one that is
        spent (`writes.signed_write`), or without a commit of C0.5's form is `malformed`; then, once no other
        approval is under way, the switches, `writes_disabled` and `breaker_tripped`; then `unknown_commit`,
        `review_stale`, `review_altered` and `already_approved`, as `builds.approve_build` refuses them, from the
        phone before the terminal's first approval included. Each record names the device and the write's id, where
        the request names one in its form."""
        device = request[DEVICE]
        named = {"device_id": device["device_id"], "write_id": None, "commit": None,
                 "by": f"device:{device['device_id']}"}
        with _refusal_recorded(ctx, request, "build-approve", **named):
            if device["platform"] == "web":
                raise GatewayError("roster_required")
            body = json_body(request)
        named["write_id"] = named_write(body.get("write_id"))
        with _refusal_recorded(ctx, request, "build-approve", **named):
            sig, commit = signed_write(ctx, request, body.get("write_id")), body.get("commit")
            if not (isinstance(commit, str) and ids.COMMIT.fullmatch(commit)):
                raise GatewayError("malformed")
        named["commit"] = commit
        async with approving:
            with _refusal_recorded(ctx, request, "build-approve", **named):
                ctx.switches.check_writes(ctx.clock.now())
                try:
                    approved = await approve_build_async(ctx.db, ctx.cfg, commit, named["by"], ctx.clock.now(),
                                                         listed_only=True, request_sig=sig)
                except RefreshUnasked as unasked:  # approved all the same: the script builds it at its next run
                    log_event("build.request_unwritten", commit=commit, error=type(unasked.error).__name__.lower())
                    approved = unasked.approved
        return json_response(approved)

    async def refresh(request: web.Request) -> web.Response:
        """C3.5: a refresh of the signing device's build, 202 `{"request_id", "requested_at"}`. A body that is not an
        object, or whose `profile_expires_at` is neither a timestamp nor null, is `malformed`; then the switches,
        `writes_disabled` and `breaker_tripped`; then `not_home`, `refresh_too_soon` and `refresh_running`, as
        `builds.request_refresh` refuses them. Each is recorded as `refresh`, with the device."""
        device = request[DEVICE]
        with _refusal_recorded(ctx, request, "refresh", device_id=device["device_id"]):
            expires = json_body(request).get("profile_expires_at")
            if expires is not None and not is_timestamp(expires):
                raise GatewayError("malformed")
            ctx.switches.check_writes(ctx.clock.now())
            accepted = request_refresh(ctx.db, ctx.cfg, device, listener_of(request), ctx.clock.now(),
                                       request_sig=request_sig(request))
        return json_response(accepted, 202)

    # No HEAD beside the GET: the review runs git, and a HEAD would run it for nothing.
    return [web.get("/v1/builds", review, allow_head=False), web.post("/v1/builds/approve", approve_commit),
            web.post("/v1/refresh", refresh)]
