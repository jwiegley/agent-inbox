"""Builds and refresh (design §14.3, §14.4, §12.9, §12.10; contracts C3.2, C3.5, C6.5, C9, C10.1, C11.8): the app's
commits since the approved build, which John reviews (`app_status`, `GET /v1/builds`); his approval of a commit for
hera's refresh to install (`approve_build`, from his unlocked phone with `POST /v1/builds/approve` or at a terminal with
`agent-inbox approve-build`); a device's request for a refresh while it is home (`request_refresh`, `POST /v1/refresh`);
the refresh script's results (`read_results`); and the check of the build that each device reports (`check_report`,
`check_build`).

The gateway and the refresh script, which runs on hera under John's LaunchAgent (the tools stream's), talk through
files in the state directory (C9, CC-41), each written whole to a temporary name and renamed into place, mode 0600
(`write_json_atomic`): the gateway writes `builds/approved.json` (C9.1) and `refresh/request.json` (C9.2), whose change
starts the script, and it reads `refresh/results/<run_id>.json` (C9.3) and moves each into `refresh/results/done/`.

An approval is kept as the router copy's is (`routercopy.approve`), after the same first checks
(`gitrepo.check_approval`): an audit record, `build-approve`, with the commit, who approved it and its verdict, and the
request's signature when a device made it (§12.9); and `meta.build_approved`, `approved.json` but for its `v`, which
`app_status` and the next approval read. `approved.json` is written in the transaction that records the approval, and
put back as it was, or removed, when that transaction fails once the file is replaced, its commit included: the script
always builds `approved.json`'s commit (C9.2), and must never find there one that the audit chain lacks (§14.4).
`request.json` is written once the approval is committed, after `approved.json` (the coordinator's ruling from the tools
stream), so that the script, once asked, finds the new commit, and is never asked to build one whose approval could
still fail; a request that cannot be written then leaves the approval standing, for the script's next run
(`RefreshUnasked`). An approval's request names no device, which the script reads as every device (C9.2), and so has no
row of `refresh_requests`, whose rows are the devices' own requests.

A device's request is recorded as `refresh`, with the device, the request and the request's signature (§12.9, which
records every request; the coordinator's rulings on Task 12 and on Task 37, in 40c): accepted in the transaction that
writes its row and its `request.json`, and refused by the handler (`api.app._refusal_recorded`). That `request.json` is
written in the transaction, last, since it names no commit: whatever starts the script, it builds the approved one.
The row is `pending` until a result names it, `done` then; one that no result names within RUNNING_S is `no_result`, a
failure of its device's refresh (the coordinator's ruling from the tools stream), which names C9.3's `other` as its
cause, since C9.3's causes are the script's own and `no_result` is none of them, the row's state and the log saying
which it was.

Each result is read against C9.3, whose `commit`, `xcode.version`, `xcode.build`, `detail` and each device's
`expires_at` may be null (CC-3; the coordinator's rulings F11 and from the tools stream); one out of that shape, or
larger than 1 MiB, which is read no further, is moved to `done/` all the same and logged by its file name alone, and a
name that begins with `.`, the script's own while it writes, is passed over. A result's `detail` is the build's last
lines, which only the sanitizer's output, cut to C9.3's 2,000 characters, leaves this module, and which is never
logged. Each installed device takes an audit record, `install` (§12.9). Each device's last refresh, installed or
failed, is kept for C10.1's `builds[].last_refresh` (`last_refreshes`), which a skipped one leaves as it was, a failure
that names no cause reading `other`, and the refresh notice, `pipe:refresh-failed:<n>` (C9.3, C11.8), says what they
hold: raised while any device's last refresh failed, for the one whose build expires first, its context that failure's
`detail` (§14.3: "The notice gives the build's last lines"), and cleared, `Running again`, once none has, so that one
device's install leaves another's failure standing. A revoked device's failure no longer counts, from its revocation by
a device (`pairing.revoke_device`), and from the gateway's next read of the results after one at the terminal, which
reaches no context (`recount_refreshes`; the coordinator's rulings on Task 37, in 40c).

A device reports its build at every sync (C9.4), and sync passes it here (`check_report`), which judges it unless it
is the build judged last for the device, which the device's row keeps as `judged_build` (schema version 5; the
coordinator's ruling on Task 37, in 40c): so the build a device paired with, which pairing keeps on its row (C6.5) and
judges nothing of, leaving `judged_build` null, is judged at the device's first sync, though that sync's report changes
nothing on the row, and each install a device reports, a new profile of the same commit included, is judged once, at
the first sync that reports it (§14.4). A build that is not `dev` on the development gateway, nor a commit that a
`build-approve` record approved (`audit.approvals`, which leaves out a refusal's record), raises
`pipe:build-unapproved:<n>`, one notice for each such report, which stays until John reads it (`Notices.once`), since
the build a device runs can change again to another that no one approved while the first notice stands read. Its
context names the device and the build (C9.4), so that the first sync after an install from Xcode, whose build says
`dev`, is seen for what it is. Both notices offer the builds' review, C1.1's `review-builds`."""
import asyncio
import json
import os
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING
from zoneinfo import ZoneInfo

from agent_inbox import ids
from agent_inbox.audit import append_audit, approvals, audit_body
from agent_inbox.clock import is_timestamp, parse_ts, ts
from agent_inbox.config import Config, replace_file
from agent_inbox.gitrepo import check_approval, commits, diff, head, resolve_commit
from agent_inbox.logrule import log_event
from agent_inbox.sanitize import sanitize, strip_ansi
from agent_inbox.store import meta_get, meta_set, txn
from agent_inbox.vocab import GatewayError

if TYPE_CHECKING:  # health imports this module for the last refreshes, so its Notices is imported for the annotations
    from agent_inbox.health import Notices

APP_PATHSPECS = ("app",)  # the app's code within its repository (§14.3), whose commits and diff John reviews
APPROVED_KEY = "build_approved"  # meta: the approved build, `approved.json` but for its `v`
LAST_REFRESH_KEY = "refresh_last"  # meta: each device's last refresh by its id (`_refreshes`)
TOO_SOON_S = 6 * 3600  # C3.5: a device's requests at least this far apart
RUNNING_S = 2 * 3600  # C3.5's `refresh_running`: a request runs this long at most, and has no result after it
NO_RESULT = "no_result"  # the state of the row of a request that no result named within RUNNING_S
OTHER = "other"  # C9.3's cause of a failure that names none
REVIEW_BUILDS = "review-builds"  # C1.1's `notice_action` of the build notices, refresh-failed's and build-unapproved's
UNAPPROVED_CONTEXT = "{name} reports build {commit}"  # build-unapproved's context (C9.4): the device and its build
UNKNOWN_DATE = "unknown"  # the notice's `{date}` when neither the result nor the device's report gives an expiry
DETAIL_MOST = 2000  # C9.3: a device's `detail`, the build's last lines, at most this many characters
RESULT_MOST = 1024 * 1024  # a result file is read no further than this many bytes; a larger one is out of C9.3's shape
# C9.3's vocabularies.
TRIGGERS = ("nightly", "device", "approval", "manual")
RUN_STATUSES = ("ok", "partial", "failed")
DEVICE_STATUSES = ("installed", "skipped", "failed")
CAUSES = ("session_expired", "device_unpaired", "tunnel_failed", "keychain_locked", "build_failed", "ppq_unavailable",
          "profile_too_short", "not_on_wifi", "xcode_mismatch", "install_failed", "other")


class RefreshUnasked(Exception):
    """An approval recorded, with `approved.json` written, whose `refresh/request.json` could not be written: the
    approval stands, and the script builds the commit at its next run. `approved` is C3.5's body for the approval,
    and `error` the OSError that the request met."""

    def __init__(self, approved: dict, error: OSError) -> None:
        super().__init__(f"the refresh was not asked for: {error}")
        self.approved, self.error = approved, error


def write_json_atomic(path: Path, doc: dict) -> None:
    """Make `doc` the file at `path` as C9 has every file between the gateway and the refresh script: JSON in UTF-8,
    written whole to a temporary name beside it, flushed, and renamed into place, mode 0600 (`config.replace_file`),
    so that the script finds the old file or the new one and never a part. Its directory is made when it is missing,
    mode 0700, within the state directory."""
    path.parent.mkdir(mode=0o700, exist_ok=True)
    text = json.dumps(doc, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    replace_file(path, text.encode("utf-8"), 0o600)


# The review and the approval (C3.2, C3.5, C9.1).

def app_status(db: sqlite3.Connection, cfg: Config, *, upto: str | None = None) -> dict:
    """C3.2's `GET /v1/builds` body: the approved build, `approved`, with its commit and when and by whom it was
    approved, null before the first approval; the app repository's HEAD, `head`; the commits since the approved one
    that change the app's code under `app/`, newest first, each with its subject and C0.3's form of git's committer
    time, `commits`; and the diff of the app's code from the approved commit, capped at `gitrepo.DIFF_CAP` bytes,
    `diff`, whether it was cut, `diff_truncated`, and whether the sanitizer altered it, `diff_altered`
    (`gitrepo.diff`). The subjects and the diff are the sanitizer's output, since a build session writes them (C0.4),
    each code point it removes from the diff shown in its place as ⟨U+XXXX⟩. Before the first approval nothing can be
    compared: the list is empty and the diff null. With `upto`, a commit's full id, the list and the diff run to that
    commit instead of HEAD, as `agent-inbox approve-build` shows them. A repository that git cannot read is
    GitFailed."""
    if upto is not None and not ids.COMMIT.fullmatch(upto):
        raise ValueError(f"upto is a commit's full id, not {upto!r}")
    approved, tip = _approved(db), head(cfg.app_repo)
    if approved is None:
        return {"approved": None, "head": tip, "commits": [], "diff": None, "diff_truncated": False,
                "diff_altered": False}
    since, target = approved["commit"], tip if upto is None else upto
    reviewed = diff(cfg.app_repo, since, target, APP_PATHSPECS)
    return {"approved": {key: approved[key] for key in ("commit", "approved_at", "approved_by")}, "head": tip,
            "commits": commits(cfg.app_repo, since, target, APP_PATHSPECS), "diff": reviewed.text,
            "diff_truncated": reviewed.truncated, "diff_altered": reviewed.altered}


def approve_build(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, *, listed_only: bool,
                  request_sig: dict | None = None) -> dict:
    """Approve `commit` of the app repository for hera's refresh to install, as `by`, `terminal` or `device:<id>` (any
    other is a ValueError), and return C3.5's `{"commit", "approved_at", "audit_seq"}`, as the router copy's approval
    does (`routercopy.approve`). In one transaction: the audit record `build-approve`, with the commit, `by` and the
    verdict `accepted`, keeping `request_sig`, the signature of a device's request (`audit_body`);
    `meta.build_approved`; and C9.1's `builds/approved.json`, which a failure of the transaction once the file is
    replaced, its commit's included, puts back as it was, or removes (`_put_back`), and a write of it that failed, which
    replaced nothing, its rename being its last step, leaves as it was (the coordinator's ruling on Task 37, in 40c).
    Then, once the approval is committed, C9.2's `refresh/request.json`, a new request of trigger `approval` that names
    no device, which starts the script; one that cannot be written is RefreshUnasked, the approval standing. A refusal
    writes nothing here. The approval commits a transaction of its own before it asks for the refresh, so a caller that
    holds one open is a RuntimeError.

    Refused, in this order: a commit not of C0.5's form, `unknown_commit`; with `listed_only`, as for the phone, any
    commit before the first approval, and a commit that is neither the repository's HEAD nor one since the approved
    one, `unknown_commit`; any commit since it that is not HEAD, whatever paths it changes, `review_stale`; and HEAD
    while the diff from the approved one is one the sanitizer altered, `review_altered` (`gitrepo.check_approval`);
    the approved commit while `approved.json` still says so, `already_approved` (a file that was lost or changed is
    written again); then a commit that the repository does not hold, `unknown_commit`."""
    if db.in_transaction:
        raise RuntimeError("an approval commits a transaction of its own before it asks for a refresh")
    _check_approvable(cfg, _approved(db), commit, by, listed_only=listed_only)
    return _approve(db, cfg, commit, by, now, request_sig)


async def approve_build_async(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, *,
                              listed_only: bool, request_sig: dict | None = None) -> dict:
    """`approve_build` for the app's call, `POST /v1/builds/approve`: its checks, which run git and read
    `approved.json`, in a thread (`asyncio.to_thread`), each git command within `gitrepo.GIT_TIMEOUT_S`, so that the
    event loop, and every stream with it, goes on meanwhile (the coordinator's ruling on Task 37, in 40c); the store,
    whose connection is the loop's, read before them and written after them on the loop. Its caller makes one approval
    at a time, so that none lands between another's checks and its record (`api.builds`)."""
    if db.in_transaction:
        raise RuntimeError("an approval commits a transaction of its own before it asks for a refresh")
    await asyncio.to_thread(_check_approvable, cfg, _approved(db), commit, by, listed_only=listed_only)
    return _approve(db, cfg, commit, by, now, request_sig)


def _check_approvable(cfg: Config, approved: dict | None, commit: str, by: str, *, listed_only: bool) -> None:
    """`approve_build`'s refusals, in its order, of `commit` against `approved`, the approved build as
    `meta.build_approved` keeps it, or None: git's checks (`gitrepo.check_approval`), then `approved.json`'s, then
    git's again. It reads no store, so that the app's approval runs it in a thread (`approve_build_async`)."""
    check_approval(cfg.app_repo, APP_PATHSPECS, commit, by, None if approved is None else approved["commit"],
                   listed_only=listed_only)
    path = _approved_path(cfg)
    if approved is not None and approved["commit"] == commit and _file_doc(path) == {"v": 1, **approved}:
        raise GatewayError("already_approved")
    if resolve_commit(cfg.app_repo, commit) != commit:
        raise GatewayError("unknown_commit")


def _approve(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, request_sig: dict | None) -> dict:
    """The approval of `commit`, its checks passed (`_check_approvable`), written as `approve_build` says: its record,
    `meta.build_approved` and `approved.json` in one transaction, then `request.json` (RefreshUnasked when that cannot
    be written)."""
    path = _approved_path(cfg)
    previous, written = None, False
    try:
        with txn(db):
            previous = _file_bytes(path)  # under the write lock, which every approval writes the file under
            seq, _ = append_audit(db, audit_body("build-approve", now, request_sig=request_sig, commit=commit, by=by,
                                                 verdict="accepted"), now)
            record = {"commit": commit, "approved_at": ts(now), "approved_by": by, "audit_seq": seq}
            meta_set(db, APPROVED_KEY, json.dumps(record, separators=(",", ":")))
            write_json_atomic(path, {"v": 1, **record})
            written = True  # replaced: its rename is write_json_atomic's last step, so a failure of it left the file
    except BaseException:
        if written:
            _put_back(path, previous)
        raise
    body = {"commit": commit, "approved_at": ts(now), "audit_seq": seq}
    try:
        write_json_atomic(_request_path(cfg), _request(ids.new_uuid(), now, "approval", None, None))
    except OSError as error:
        raise RefreshUnasked(body, error) from error
    return body


# A device's request (C3.5, C9.2).

def request_refresh(db: sqlite3.Connection, cfg: Config, device: dict, listener: str, now: float, *,
                    request_sig: dict | None = None) -> dict:
    """A refresh of `device`'s build, C6.5's Device, asked for at `now` through `listener` (`api.app.listener_of`), and
    C3.5's 202 body, `{"request_id", "requested_at"}`. In one transaction: a row of `refresh_requests`, `pending` and
    requested at `now`; the audit record `refresh`, with the device, the request and the verdict `accepted`, keeping
    `request_sig`, the request's signature (`audit_body`; §12.9 records every request, the coordinator's rulings on Task
    12 and on Task 37, in 40c); and, last, C9.2's `refresh/request.json`, of trigger `device`, naming the device and its
    name, which starts the script. Refused, in this order, with nothing written here, since the handler records the
    refusal: a request that did not come through the LAN listener, `not_home`, since a refresh needs the home Wi-Fi; one
    within TOO_SOON_S of the device's newest request, `refresh_too_soon`; and one while a request is `pending` and under
    RUNNING_S old, `refresh_running`, a request that a result has named, or that none named in time, running no longer
    (the coordinator's ruling self3140-15)."""
    if listener != "lan":
        raise GatewayError("not_home")
    device_id = device["device_id"]
    with txn(db):
        (newest,) = db.execute("SELECT MAX(requested_at) FROM refresh_requests WHERE device_id = ?",
                               (device_id,)).fetchone()
        if newest is not None and now - newest < TOO_SOON_S:
            raise GatewayError("refresh_too_soon")
        if db.execute("SELECT 1 FROM refresh_requests WHERE state = 'pending' AND requested_at > ? LIMIT 1",
                      (now - RUNNING_S,)).fetchone() is not None:
            raise GatewayError("refresh_running")
        request_id = ids.new_uuid()
        db.execute("INSERT INTO refresh_requests (request_id, device_id, requested_at, state) "
                   "VALUES (?, ?, ?, 'pending')", (request_id, device_id, now))
        append_audit(db, audit_body("refresh", now, request_sig=request_sig, device_id=device_id,
                                    request_id=request_id, verdict="accepted"), now)
        write_json_atomic(_request_path(cfg), _request(request_id, now, "device", device_id, device["name"]))
    return {"request_id": request_id, "requested_at": ts(now)}


# The results (C9.3).

def read_results(db: sqlite3.Connection, cfg: Config, notices: Notices, now: float) -> list[dict]:
    """Take each result the script has written, `refresh/results/*.json`, and return those of C9.3's shape, oldest
    `finished_at` first, each device's `detail` as it may leave this module (`_detail`). A name that begins with `.` is
    the script's own while it writes, and is passed over unread. A file that cannot be read, is larger than
    RESULT_MOST, which is read no further, or is out of that shape, is logged as `refresh.result_invalid` by its name
    alone and moved into `refresh/results/done/` all the same (the coordinator's ruling on Task 37, in 40c); the name is
    logged without its `.json`, so that the script's own, its run id, is kept as an id (`logrule`). Each result is
    taken in a transaction of its own (`_take`), the file moved into `done/` as its last step, so that a result is
    taken once and whole: one that cannot be moved is logged as `refresh.result_unmoved`, leaves nothing recorded, and
    is read again the next time. Then each request still `pending` RUNNING_S after it was made has no result
    (`_unanswered`), and last the refresh notice says what the devices' last refreshes hold now (`recount_refreshes`),
    so that a revocation at the terminal, which reaches no context, counts by the next read. `notices` writes through
    `db`, the context's store."""
    results = cfg.refresh_dir / "results"
    done = results / "done"
    found = [(path, _result(path)) for path in sorted(results.glob("*.json"))
             if not path.name.startswith(".") and path.is_file()]
    for path, doc in found:
        if doc is None:
            log_event("refresh.result_invalid", file=path.stem)
            try:
                _move(path, done)
            except OSError as error:
                log_event("refresh.result_unmoved", file=path.stem, error=type(error).__name__.lower())
    taken = []
    for path, doc in sorted(((path, doc) for path, doc in found if doc is not None),
                            key=lambda pair: (pair[1]["finished_at"], pair[0].name)):
        try:
            with txn(db):
                _take(db, cfg, notices, doc, now)
                _move(path, done)
        except OSError as error:
            log_event("refresh.result_unmoved", file=path.stem, error=type(error).__name__.lower())
            continue
        taken.append({**doc, "devices": [{**entry, "detail": _detail(entry["detail"])} for entry in doc["devices"]]})
    _unanswered(db, cfg, notices, now)
    recount_refreshes(db, notices, now)
    return taken


def recount_refreshes(db: sqlite3.Connection, notices: Notices, now: float) -> None:
    """The refresh notice made to say what each device's last refresh holds now (`_refresh_notice`), as a change that
    is no refresh's leaves it: a revocation, whose device's failure no longer counts (`pairing.revoke_device`; the
    coordinator's ruling on Task 37, in 40c). Nothing is written while the notice says that already. `notices` writes
    through `db`, the context's store."""
    _refresh_notice(db, notices.ctx.cfg, notices, _refreshes(db), now)


def last_refreshes(db: sqlite3.Connection) -> dict[str, dict]:
    """Each device's last refresh by its id, as C10.1's `builds[].last_refresh` gives it: `at`, the result's
    `finished_at`, or when its request was found to have no result; `status`, `ok` when it was installed and `failed`
    when it was not; and `cause`, C9.3's, `other` for a request that no result named, or null. A device whose refresh
    was never tried has none."""
    return {device_id: {key: kept[key] for key in ("at", "status", "cause")}
            for device_id, kept in _refreshes(db).items()}


# The build a device reports (C9.4).

def check_build(db: sqlite3.Connection, notices: Notices, device: dict, commit: str, now: float) -> bool:
    """Whether `commit`, the build that `device` reports (C9.4), is one John approved: `dev` on the development
    gateway, whose builds are the Simulator's and Xcode's own, or a commit that a `build-approve` record approved,
    however long ago, since the prune keeps the newest approval of each build an active device runs. Any other raises
    `build-unapproved` at `now`, a notice of its own for each report (`Notices.once`) that offers the builds' review
    (C1.1's `review-builds`) and whose context names the device and the build, `iPhone reports build dev` (C9.4),
    cleaned as an ask is, since the device named itself, logged with the device and the commit. It writes no audit
    record and no roster event: the report is a device fact (the coordinator's ruling on Task 27). `notices` writes
    through `db`, the context's store.

    A device of platform `web` reports its bundle's id (CC-80), which no approval judges: True before anything else,
    with no notice and no log."""
    if device.get("platform") == "web":
        return True
    if commit == "dev" and notices.ctx.cfg.env == "dev":
        return True
    if commit in {body.get("commit") for body in approvals(db, "build-approve")}:
        return True
    notices.once("build-unapproved", now, notice_action=REVIEW_BUILDS,
                 context=sanitize(strip_ansi(UNAPPROVED_CONTEXT.format(name=device["name"], commit=commit))))
    log_event("build.unapproved", device=device["device_id"], commit=commit)
    return False


def check_report(db: sqlite3.Connection, notices: Notices, device: dict, now: float) -> None:
    """At a sync, in the caller's transaction: judge the build that `device`, C6.5's Device, reports (`check_build`)
    whenever it differs from the build judged last, which the device's row keeps as `judged_build`, its commit and its
    profile's expiry, and keep it as that one (the coordinator's ruling on Task 37, in 40c). Pairing leaves
    `judged_build` null, so the device's first sync judges the build it paired with, whatever its row holds; a new
    profile of the same commit, a new install, is judged again; and a build reported again is not, so that a device
    that reports the same build at every sync raises one notice for it, not one a sync. A report of no build, C6.5's
    null, which no sync's query makes (C2.4), judges nothing and keeps nothing. `notices` writes through `db`, the
    context's store."""
    build = device["build"]
    if build is None:
        return
    row = db.execute("SELECT judged_build FROM devices WHERE device_id = ?", (device["device_id"],)).fetchone()
    if row is not None and row["judged_build"] is not None and json.loads(row["judged_build"]) == build:
        return
    db.execute("UPDATE devices SET judged_build = ? WHERE device_id = ?", (json.dumps(build), device["device_id"]))
    check_build(db, notices, device, build["commit"], now)


def _take(db: sqlite3.Connection, cfg: Config, notices: Notices, doc: dict, now: float) -> None:
    """In the caller's transaction, one result of C9.3's shape: the request it names `done`; an `install` record for
    each device installed; and each device's last refresh, unless it was skipped, with the refresh notice
    (`_keep_refreshes`): a failure's cause `other` when it names none, as the notice reads it, and its `detail`, the
    build's last lines as they may leave this module (`_detail`), which the notice shows (the coordinator's rulings on
    Task 37, in 40c)."""
    if doc["request_id"] is not None:
        db.execute("UPDATE refresh_requests SET state = 'done' WHERE request_id = ?", (doc["request_id"],))
    last = _refreshes(db)
    for entry in doc["devices"]:
        if entry["status"] == "installed":
            append_audit(db, audit_body("install", now, device_id=entry["device_id"], commit=doc["commit"],
                                        run_id=doc["run_id"], request_id=doc["request_id"], trigger=doc["trigger"],
                                        expires_at=entry["expires_at"]), now)
        if entry["status"] != "skipped":
            failed = entry["status"] == "failed"
            last[entry["device_id"]] = {"at": doc["finished_at"], "status": "failed" if failed else "ok",
                                        "cause": (entry["cause"] or OTHER) if failed else entry["cause"],
                                        "name": entry["name"], "expires_at": entry["expires_at"],
                                        "detail": _detail(entry["detail"]) if failed else None}
    _keep_refreshes(db, cfg, notices, last, now)


def _unanswered(db: sqlite3.Connection, cfg: Config, notices: Notices, now: float) -> None:
    """Each request still `pending` RUNNING_S after it was made, which no result has named: in one transaction, its
    row `no_result`, and the device's last refresh failed with C9.3's cause `other`, under the device's name, with the
    refresh notice (`_keep_refreshes`), the request and its device logged as `refresh.no_result`."""
    rows = db.execute("SELECT request_id, device_id FROM refresh_requests "
                      "WHERE state = 'pending' AND requested_at <= ? ORDER BY requested_at",
                      (now - RUNNING_S,)).fetchall()
    if not rows:
        return
    with txn(db):
        last = _refreshes(db)
        for row in rows:
            db.execute("UPDATE refresh_requests SET state = ? WHERE request_id = ?", (NO_RESULT, row["request_id"]))
            named = db.execute("SELECT name FROM devices WHERE device_id = ?", (row["device_id"],)).fetchone()
            last[row["device_id"]] = {"at": ts(now), "status": "failed", "cause": OTHER,
                                      "name": row["device_id"] if named is None else named["name"],
                                      "expires_at": None, "detail": None}
        _keep_refreshes(db, cfg, notices, last, now)
    for row in rows:
        log_event("refresh.no_result", request=row["request_id"], device=row["device_id"])


def _keep_refreshes(db: sqlite3.Connection, cfg: Config, notices: Notices, last: dict[str, dict], now: float) -> None:
    """In the caller's transaction, keep `last`, each device's last refresh (`_refreshes`), and make the refresh notice
    say what it holds (`_refresh_notice`)."""
    meta_set(db, LAST_REFRESH_KEY, json.dumps(last, separators=(",", ":")))
    _refresh_notice(db, cfg, notices, last, now)


def _refresh_notice(db: sqlite3.Connection, cfg: Config, notices: Notices, last: dict[str, dict], now: float) -> None:
    """Make the refresh notice say what `last`, each device's last refresh, holds. While any device's last refresh
    failed, the notice is raised, or brought up to date, for the one whose build expires first, by the expiry its
    refresh gave or else the one it last reported (C6.5), its context that refresh's `detail`, the build's last lines
    (§14.3, C9.3); once none has, it is cleared. So the notice covers each device that failed until that device has
    installed since, whatever the others do. A revoked device's failure no longer counts, from its revocation
    (`recount_refreshes`)."""
    revoked = {row["device_id"] for row in db.execute("SELECT device_id FROM devices WHERE state = 'revoked'")}
    failed = [(kept["expires_at"] or _reported_expiry(db, device_id), kept) for device_id, kept in last.items()
              if kept["status"] == "failed" and device_id not in revoked]
    if not failed:
        notices.clear("refresh-failed", now)
        return
    expires, kept = min(failed, key=lambda pair: (pair[0] is None, pair[0] or ""))  # the first to expire
    notices.open("refresh-failed", now, notice_action=REVIEW_BUILDS, context=kept.get("detail"),
                 cause=kept["cause"] or OTHER, name=kept["name"], date=_local_date(expires, cfg.tz))


def _refreshes(db: sqlite3.Connection) -> dict[str, dict]:
    """`meta.refresh_last` as it is kept: each device's last refresh by its id, C10.1's `at`, `status` and `cause`
    (`last_refreshes`), with the device's `name`, the `expires_at` that its refresh gave and a failure's `detail`, each
    null for none, which the refresh notice reads; one kept before the detail was has none."""
    value = meta_get(db, LAST_REFRESH_KEY)
    return {} if value is None else json.loads(value)


def _result(path: Path) -> dict | None:
    """The result in `path` when it is a JSON object of C9.3's shape, each key that it leaves out filled in as null
    (CC-3), else None: None too for a file larger than RESULT_MOST, which is read no further than that."""
    doc = _result_doc(path)
    if not _result_shaped(doc):
        return None
    for key in ("request_id", "commit"):
        doc.setdefault(key, None)
    for key in ("version", "build"):
        doc["xcode"].setdefault(key, None)
    for entry in doc["devices"]:
        for key in ("expires_at", "cause", "detail"):
            entry.setdefault(key, None)
    return doc


def _result_shaped(doc: object) -> bool:
    """Whether `doc` has C9.3's shape: `v` 1; `run_id` a UUID and `request_id` one or null; `trigger` and `status`
    from their lists; both times C0.3's; `commit` 40 hex or null; `xcode` with its `developer_dir`, and its `version`
    and `build` text or null; and `devices` a list of entries of that shape (`_entry_shaped`). Keys it does not name
    are ignored, and a missing one reads as null (CC-3)."""
    if not (isinstance(doc, dict) and type(doc.get("v")) is int and doc["v"] == 1):
        return False
    xcode, devices = doc.get("xcode"), doc.get("devices")
    return (_matches(doc.get("run_id"), ids.UUID4)
            and (doc.get("request_id") is None or _matches(doc.get("request_id"), ids.UUID4))
            and doc.get("trigger") in TRIGGERS and doc.get("status") in RUN_STATUSES
            and is_timestamp(doc.get("started_at")) and is_timestamp(doc.get("finished_at"))
            and (doc.get("commit") is None or _matches(doc.get("commit"), ids.COMMIT))
            and isinstance(xcode, dict) and isinstance(xcode.get("developer_dir"), str)
            and all(_text_or_null(xcode.get(key)) for key in ("version", "build"))
            and isinstance(devices, list) and all(_entry_shaped(entry) for entry in devices))


def _entry_shaped(entry: object) -> bool:
    """Whether `entry` is a device of C9.3's result: the gateway's device id; a name and a UDID that are text, the
    name not empty; `status` from its list; `expires_at` C0.3's or null; `cause` from its list or null; and `detail`
    text or null."""
    return (isinstance(entry, dict) and _matches(entry.get("device_id"), ids.DEVICE_ID)
            and isinstance(entry.get("name"), str) and entry["name"] != "" and isinstance(entry.get("udid"), str)
            and entry.get("status") in DEVICE_STATUSES
            and (entry.get("expires_at") is None or is_timestamp(entry.get("expires_at")))
            and (entry.get("cause") is None or entry.get("cause") in CAUSES) and _text_or_null(entry.get("detail")))


def _matches(value: object, pattern) -> bool:
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def _text_or_null(value: object) -> bool:
    return value is None or isinstance(value, str)


def _detail(detail: str | None) -> str | None:
    """A result's `detail`, the build's last lines, as it may leave this module: its escape sequences stripped, then
    C0.4's sanitizing, then cut to its last DETAIL_MOST characters, C9.3's bound, which keeps the last lines whole
    but for the first (the coordinator's ruling on Task 37, in 40c)."""
    return None if detail is None else sanitize(strip_ansi(detail))[-DETAIL_MOST:]


def _reported_expiry(db: sqlite3.Connection, device_id: str) -> str | None:
    """The expiry of the profile that the device last reported (C6.5's `build.profile_expires_at`), or None."""
    row = db.execute("SELECT build FROM devices WHERE device_id = ?", (device_id,)).fetchone()
    build = None if row is None or row["build"] is None else json.loads(row["build"])
    return None if build is None else build.get("profile_expires_at")


def _local_date(expires: str | None, tz: str) -> str:
    """The notice's `{date}`: the C0.3 time `expires` as a date in the zone `tz`, `YYYY-MM-DD`, or UNKNOWN_DATE."""
    if expires is None:
        return UNKNOWN_DATE
    return datetime.fromtimestamp(parse_ts(expires), ZoneInfo(tz)).date().isoformat()


def _move(path: Path, done: Path) -> None:
    """Move a result into `done`, made when it is missing, mode 0700."""
    done.mkdir(mode=0o700, exist_ok=True)
    os.replace(path, done / path.name)


def _approved(db: sqlite3.Connection) -> dict | None:
    value = meta_get(db, APPROVED_KEY)
    return None if value is None else json.loads(value)


def _approved_path(cfg: Config) -> Path:
    return cfg.builds_dir / "approved.json"


def _request_path(cfg: Config) -> Path:
    return cfg.refresh_dir / "request.json"


def _request(request_id: str, now: float, trigger: str, device_id: str | None, device_name: str | None) -> dict:
    """C9.2's request, every key present: a device's names it, and an approval's names none, every device (CC-3)."""
    return {"v": 1, "request_id": request_id, "requested_at": ts(now), "trigger": trigger, "device_id": device_id,
            "device_name": device_name}


def _file_doc(path: Path) -> object:
    """The JSON in `path`, or None when it cannot be read or is not JSON in UTF-8."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):  # UnicodeDecodeError and JSONDecodeError are ValueErrors
        return None


def _result_doc(path: Path) -> object:
    """The JSON in the result at `path`, read no further than RESULT_MOST bytes, or None: for a file larger than that,
    and for one that cannot be read, is not JSON in UTF-8, or is nested past the parser's depth."""
    try:
        with path.open("rb") as file:
            data = file.read(RESULT_MOST + 1)
    except OSError:
        return None
    if len(data) > RESULT_MOST:
        return None
    try:
        return json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):  # UnicodeDecodeError and JSONDecodeError are ValueErrors
        return None


def _file_bytes(path: Path) -> bytes | None:
    """The bytes of `path`, or None when there is no file there; any other OSError is raised, so that an approval
    whose `approved.json` could not be put back is never begun."""
    try:
        return path.read_bytes()
    except FileNotFoundError:
        return None


def _put_back(path: Path, previous: bytes | None) -> None:
    """Make `path` again what it was before an approval that failed: `previous`, its bytes, mode 0600, or no file.
    One that cannot be put back is logged as `build.approved_unrestored`, and the approval's failure raised all the
    same."""
    try:
        if previous is None:
            path.unlink(missing_ok=True)
        else:
            replace_file(path, previous, 0o600)
    except OSError as error:
        log_event("build.approved_unrestored", error=type(error).__name__.lower())
