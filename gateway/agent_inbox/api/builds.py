"""The builds' and the refresh's calls (C3.2, C3.5; design §14.3): `GET /v1/builds`, the review of the app's commits
since the approved build; `POST /v1/builds/approve`, a commit approved for hera's refresh to install from John's
unlocked phone with its `sig` key, the repository's HEAD or a commit the review lists, and no other
(`builds.approve_build`); and `POST /v1/refresh`, a device's request for a refresh while it is home
(`builds.request_refresh`).

Each call that writes is recorded with the request's signature (§12.9; the coordinator's ruling on Task 12): an
approval under `build-approve` and a request under `refresh`, each with the verdict `accepted` in the transaction of
what it changes, and a refusal by the handler under the same op, with the verdict `refused`, its code and what the
request named (`api.app._refusal_recorded`), which `audit.approvals` leaves out. An approval whose refresh could not
be asked for stands (`builds.RefreshUnasked`): it is answered as approved and logged as `build.request_unwritten`. A
request's body is C3.5's `{"profile_expires_at"}`, read for its shape alone: the device reports the same expiry at
every sync (C9.4), which keeps it on the device's row."""
from aiohttp import web

from agent_inbox import ids
from agent_inbox.api.app import DEVICE, _refusal_recorded, json_body, json_response, listener_of, request_sig
from agent_inbox.builds import RefreshUnasked, app_status, approve_build, request_refresh
from agent_inbox.clock import is_timestamp
from agent_inbox.context import Context
from agent_inbox.logrule import log_event
from agent_inbox.vocab import GatewayError


def routes(ctx: Context) -> list[web.RouteDef]:
    async def review(request: web.Request) -> web.Response:
        """C3.2: the approved build, HEAD, the commits since that change the app, and their diff."""
        return json_response(app_status(ctx.db, ctx.cfg))

    async def approve_commit(request: web.Request) -> web.Response:
        """C3.5: `{"commit"}` approved for install, in the signing device's name. A body without a commit of C0.5's
        form is `malformed`; then `unknown_commit` and `already_approved`, as `builds.approve_build` refuses them."""
        by = f"device:{request[DEVICE]['device_id']}"
        with _refusal_recorded(ctx, request, "build-approve", commit=None, by=by):
            commit = json_body(request).get("commit")
            if not (isinstance(commit, str) and ids.COMMIT.fullmatch(commit)):
                raise GatewayError("malformed")
        with _refusal_recorded(ctx, request, "build-approve", commit=commit, by=by):
            try:
                approved = approve_build(ctx.db, ctx.cfg, commit, by, ctx.clock.now(), listed_only=True,
                                         request_sig=request_sig(request))
            except RefreshUnasked as unasked:  # approved all the same: the script builds it at its next run
                log_event("build.request_unwritten", commit=commit, error=type(unasked.error).__name__.lower())
                approved = unasked.approved
        return json_response(approved)

    async def refresh(request: web.Request) -> web.Response:
        """C3.5: a refresh of the signing device's build, 202 `{"request_id", "requested_at"}`. A body that is not an
        object, or whose `profile_expires_at` is neither a timestamp nor null, is `malformed`; then `not_home`,
        `refresh_too_soon` and `refresh_running`, as `builds.request_refresh` refuses them. Each is recorded as
        `refresh`, with the device."""
        device = request[DEVICE]
        with _refusal_recorded(ctx, request, "refresh", device_id=device["device_id"]):
            expires = json_body(request).get("profile_expires_at")
            if expires is not None and not is_timestamp(expires):
                raise GatewayError("malformed")
            accepted = request_refresh(ctx.db, ctx.cfg, device, listener_of(request), ctx.clock.now(),
                                       request_sig=request_sig(request))
        return json_response(accepted, 202)

    # No HEAD beside the GET: the review runs git, and a HEAD would run it for nothing.
    return [web.get("/v1/builds", review, allow_head=False), web.post("/v1/builds/approve", approve_commit),
            web.post("/v1/refresh", refresh)]
