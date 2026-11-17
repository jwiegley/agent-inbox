"""The router copy (design §12.1, §12.10, §16.0; contracts C3.2, C3.5, C8.7, C10.1; SEC-9): the six modules of the
director that the gateway types through, vendored from git objects at a commit John approved, never from a working
tree; the review of what the director has committed since; the approval of a refresh; and the guard that pauses
writes on drift.

`approve` takes a commit's six files, and `command_judge.py`, `turn_reader.py` and `heartbeat_wake.py` where it holds
them, out of the conductor's repository (`vendor`) into `<state>/router/<commit>/director/`, then records the
approval in one transaction: in the audit, `router-approve` with the commit, who approved it and the files' SHA-256,
and in `meta.router_copy`, which `current` reads back, with the copy's capabilities (C8.9, `copycaps`):

    {"commit": "<40 hex>", "sha256": {"discord_qna.py": "<64 hex>", ...}, "approved_at": "<C0.3 timestamp>",
     "approved_by": "terminal" | "device:<id>", "audit_seq": <n>,
     "capabilities": {"r1": <bool>, "r2": <bool>, "r6": <bool>, "r8": <bool>, "no_then_chat": <bool>,
                      "handover": <bool>}}

A director's commit pauses nothing: answers go on through the approved copy, and `router_status` lists the commits
since it, with each file's diff, for John's review (C3.2): from the approved commit for a file the copy holds, and
the whole file, its diff from the empty tree, for one the copy's record lacks (`_unheld`), so that no approval takes
a file into the copy whose text the review did not show. He approves the refresh from his phone, which may approve
only the HEAD that the review shows, and only while no file's diff is one the sanitizer altered, or at the terminal
(`agent-inbox approve-router`), which may approve any.

Writes stop only on drift (`CopyGuard`), the path's pause kept in `meta.paused_paths` by `Switches` with C10.1's one
cause: all three paths while no copy is approved, since the first approval is John's at a terminal (§16.0);
`router` and `discussion` while the copy's files do not match their hashes, or its `director/` holds anything beside
them (`verify`); and the path of each store, while the live store lacks a table or a column that the copy's own
`connect()` makes, or declares one with another type, and until the store has been read against the copy at all.
Extra tables and columns in a live store are not drift. Each reading of a store is kept in `meta.router_copy_stores`
with the commit it was read against, and a reading of another commit is no reading:

    {"router": {"commit": "<40 hex>", "drift": ["<table>" | "<table>.<column>", ...]}, "discussion": {...}}

So an approval holds both store paths, in its own transaction, until the guard has read the stores against the new
copy; only a store whose last reading is already of the copy's commit, as after a refresh of the approved commit,
follows that reading at once. Each pause and each resumption is recorded in the audit as `router-drift`, with the path
and `paused` or `resumed`, in the transaction that makes it (§12.9; the coordinator's ruling on Task 11).

The repository that all of this reads is `repo_of`'s: the conductor's own, `cfg.conductor_dir`, and in production
never another. In development it is the stand-in under the state directory, `<state>/review/conductor.git` (DEV_REPO),
once `dev-fleet review` has made one (`devfleet.review`; C4.6, CC-94): a bare repository that holds the conductor's
commits by reference and the development fleet's own, so that the development review has a change to show, and an
approval of its head takes that change and not whatever the director has committed since. It is read only while it
is a repository with a commit at its HEAD, which is how that command puts it there. Only the git moves there:
the copy is still run by the conductor's own interpreter (`cfg.conductor_python`) through the launcher, on the stores
of `launch.data_dir`."""
import asyncio
import hashlib
import json
import os
import shutil
import sqlite3
import stat
import tempfile
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import copycaps, ids
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import ts
from agent_inbox.config import Config, replace_file
from agent_inbox.gitrepo import GitFailed, check_approval, commits, diff, head, run_git, stands
from agent_inbox.launch import call_launcher, data_dir
from agent_inbox.limits import PATHS, PAUSE_CAUSE, Switches
from agent_inbox.logrule import log_event
from agent_inbox.readers.routerstore import RouterUnavailable, table_columns
from agent_inbox.readers.run import run_json
from agent_inbox.store import meta_get, meta_set, txn
from agent_inbox.vocab import GatewayError

# §12.1's six: the modules the gateway calls and those they load at runtime.
COPY_FILES = ("discord_qna.py", "notify_discord.py", "direct_threads.py", "thread_transcript.py", "monitor_sessions.py",
              "pi_goal_context.py")
# The copy's too wherever the approved commit holds them (C8.7): J7's discord_qna imports the first, A15's
# monitor_sessions the second, and AR1's direct_threads the third (041c845), of which it calls `unready` alone. A
# file joins this list when a file of the copy first imports it (the hera test of the copy's imports, in test_e2e),
# and a copy approved before it joined, whose record lacks it, stays the copy it was: `verify` and `copy_files` read
# the names that the record holds.
OPTIONAL_COPY_FILES = ("command_judge.py", "turn_reader.py", "heartbeat_wake.py")
PATHSPECS = tuple(f"director/{name}" for name in COPY_FILES + OPTIONAL_COPY_FILES)
SCHEMA_TIMEOUT_S = 30  # the launcher's `schema`, which makes two scratch stores
# The store each write path writes through the copy (C8.7): C10.1's name of the path is the launcher's `schema` key.
STORES = {"router": "discord-qna.sqlite3", "discussion": "direct-threads.sqlite3"}
COPY_KEY = "router_copy"  # meta: the approved copy
DEV_REPO = Path("review") / "conductor.git"  # under the state directory: development's stand-in for the conductor's
STORES_KEY = "router_copy_stores"  # meta: each store's last reading, with the commit it was read against
NO_COPY = {"commit": None, "approved_at": None, "commits_since": 0, "files_changed": 0, "drift": False,  # CC-3
           "capabilities": copycaps.NONE.as_json()}


@dataclass(frozen=True)
class CopyInfo:
    commit: str  # 40 hex
    dir: Path  # <router_copy_dir>/<commit>, whose director/ holds the copy's files: the launcher's --code (C8.7)
    sha256: dict[str, str]  # each file's SHA-256 as git holds it at the commit, by its name: the six and the optional


def copy_files(info: CopyInfo) -> tuple[str, ...]:
    """The files that the copy's hashes cover, in the order of COPY_FILES and then OPTIONAL_COPY_FILES."""
    return tuple(name for name in COPY_FILES + OPTIONAL_COPY_FILES if name in info.sha256)


def _unheld(sha256: dict[str, str]) -> tuple[str, ...]:
    """The files of the copy's lists that a copy with the hashes `sha256` lacks, by name: an optional file its commit
    lacked, or one that joined the list after the copy was approved, though its commit holds it. A review shows each
    of them that its head holds whole, from the empty tree, not by the commits since the approved one, which may
    show a part of it or nothing (ruling Z3)."""
    return tuple(name for name in COPY_FILES + OPTIONAL_COPY_FILES if name not in sha256)


def repo_of(cfg: Config) -> Path:
    """The repository whose commits the review lists and an approval takes its copy from. In production it is the
    conductor's, `cfg.conductor_dir`, always, and nothing of the state directory is looked at. In development it is
    the stand-in, `cfg.state_dir / DEV_REPO`, while one stands there, else the conductor's. A stand-in stands where
    that directory is itself a repository whose HEAD names a commit (`gitrepo.stands`), as `devfleet.review.change`
    puts one there, whole: never because a directory is at the path, which git would take for a part of whichever
    repository encloses the state directory, and never a repository with no commit, whose HEAD no review can read.
    A git that cannot tell is GitFailed, as it is for every reader of the review: the conductor's is not read in a
    stand-in's place for a fault."""
    if cfg.env == "dev":
        stand_in = cfg.state_dir / DEV_REPO
        if stands(stand_in):
            return stand_in
    return cfg.conductor_dir


def vendor(conductor_dir: Path, commit: str, dest_root: Path) -> CopyInfo:
    """Take the six files of `commit`, and each of OPTIONAL_COPY_FILES that it holds, from the conductor's git
    objects, never its working tree, into a new `dest_root/<commit>/director/`: each file mode 0600, each directory
    0700. A commit not of C0.5's form, one git does not know, or one that lacks any of the six is `unknown_commit`. The
    files are written into a new directory, which then takes the place of any copy of the commit already there, so a
    copy taken again holds its files and nothing else."""
    if not ids.COMMIT.fullmatch(commit) or run_git(conductor_dir, "cat-file", "-e", f"{commit}^{{commit}}").returncode:
        raise GatewayError("unknown_commit")
    files = {name: _blob(conductor_dir, commit, name) for name in COPY_FILES}
    if any(data is None for data in files.values()):
        raise GatewayError("unknown_commit")
    files |= {name: data for name in OPTIONAL_COPY_FILES if (data := _blob(conductor_dir, commit, name)) is not None}
    _private_dir(dest_root)
    staging = Path(tempfile.mkdtemp(prefix=f".{commit}.", dir=dest_root))  # mode 0700
    try:
        _private_dir(staging / "director")
        for name, data in files.items():
            replace_file(staging / "director" / name, data, 0o600)
        _swap_in(staging, dest_root / commit)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    return CopyInfo(commit, dest_root / commit,
                    {name: hashlib.sha256(data).hexdigest() for name, data in files.items()})


def verify(info: CopyInfo) -> bool:
    """Whether the copy's `director/` is a directory, not a link to one, that holds the files its hashes cover, the
    six and those of OPTIONAL_COPY_FILES its commit held, and nothing else, each a regular file with the SHA-256
    recorded for it. The launcher puts `director/` first on `sys.path`, where CPython imports a package directory, an
    extension module or a cached `.pyc` in place of the source hashed here, and a module planted there in place of a
    standard one; so an entry added beside the hashed files is drift, as an edit is, an optional file the commit
    lacked among them. A file that is missing or cannot be read has not its hash, nor has a link, a directory or a
    FIFO in its place."""
    if not set(COPY_FILES) <= set(info.sha256) <= set(COPY_FILES) | set(OPTIONAL_COPY_FILES):
        return False
    director = info.dir / "director"
    try:
        if not stat.S_ISDIR(os.lstat(director).st_mode) or sorted(os.listdir(director)) != sorted(info.sha256):
            return False
        return all(_regular_sha256(director / name) == info.sha256[name] for name in copy_files(info))
    except OSError:
        return False


def _regular_sha256(path: Path) -> str | None:
    """The SHA-256 of `path` when it is a regular file, None when it is anything else. It is opened without following
    a link (an OSError) and without waiting for a FIFO's writer, then checked on the open file itself."""
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            return None
        digest = hashlib.sha256()
        while chunk := os.read(fd, 1 << 16):
            digest.update(chunk)
        return digest.hexdigest()
    finally:
        os.close(fd)


def current(db: sqlite3.Connection, cfg: Config) -> CopyInfo | None:
    """The approved copy, from `meta.router_copy`, in its directory under `cfg.router_copy_dir`; None until John
    approves the first commit."""
    record = _record(db)
    return None if record is None else _info(record, cfg)


def schema_drift(expected: dict[str, list], live: dict[str, list]) -> list[str]:
    """Each table the copy expects that the live store lacks, as `<table>`, and each column of a table both have that
    the live table lacks or declares with another type, as `<table>.<column>`, in the order `expected` gives them.
    Columns are compared pair by pair, as [name, declared type], so a list and a tuple of the same pair agree. Tables
    and columns that only the live store has are not drift."""
    drift = []
    for table, columns in expected.items():
        if table not in live:
            drift.append(table)
            continue
        declared = {name: kind for name, kind in live[table]}
        drift += [f"{table}.{name}" for name, kind in columns if declared.get(name) != kind]
    return drift


def router_status(db: sqlite3.Connection, cfg: Config, *, upto: str | None = None) -> dict:
    """C3.2's `GET /v1/router` body: the approved copy; the conductor's HEAD; the commits since the copy that change
    any of its files, newest first; each file that the copy or HEAD holds, the six and those of OPTIONAL_COPY_FILES,
    with its SHA-256 in the copy and at HEAD, null where one lacks it, and its diff, from the approved commit, or
    from the empty tree, the file whole, where the copy's record lacks it (`_unheld`), capped at
    `gitrepo.DIFF_CAP`, and whether the sanitizer altered that diff, `diff_altered` (`gitrepo.diff`); and the drift,
    of the files by `verify` and of the stores by the guard's last reading of them against this copy (a store not read
    against it yet shows none, though its path is held until it is). The commits' subjects and the diffs are the
    sanitizer's output, since sessions write them (C0.4), each code point it removes from a diff shown in its place
    as ⟨U+XXXX⟩. Before the first
    approval nothing can be compared: `approved` is null and both lists are empty. With `upto`, a commit's full id,
    the lists and hashes run to that commit instead of HEAD, as `agent-inbox approve-router` shows them. Every git
    here is run in `repo_of(cfg)`: where that is development's stand-in for the conductor's repository, the HEAD, the
    commits and the diffs are the stand-in's."""
    if upto is not None and not ids.COMMIT.fullmatch(upto):
        raise ValueError(f"upto is a commit's full id, not {upto!r}")
    repo = repo_of(cfg)
    record, tip = _record(db), head(repo)
    if record is None:
        return {"approved": None, "head": tip, "commits": [], "files": [], "drift": {"files": False, "stores": False}}
    stores = any(_readings(db, record["commit"]).values())  # a store not read against this copy shows no drift yet
    since, target = record["commit"], tip if upto is None else upto
    hashes = _hashes(repo, target)
    unheld = _unheld(record["sha256"])
    files = []
    for name in COPY_FILES + OPTIONAL_COPY_FILES:
        if name in unheld and name not in hashes:
            continue
        reviewed = diff(repo, None if name in unheld else since, target, (f"director/{name}",))
        files.append({"path": f"director/{name}", "approved_sha256": record["sha256"].get(name),
                      "head_sha256": hashes.get(name), "diff": reviewed.text, "diff_truncated": reviewed.truncated,
                      "diff_altered": reviewed.altered})
    return {"approved": {"commit": since, "approved_at": record["approved_at"], "approved_by": record["approved_by"]},
            "head": tip, "commits": commits(repo, since, target, PATHSPECS), "files": files,
            "drift": {"files": not verify(_info(record, cfg)), "stores": stores}}


def approve(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, *, listed_only: bool,
            request_sig: dict | None = None) -> dict:
    """Approve `commit` for the router copy, as `by`, `terminal` or `device:<id>` (any other is a ValueError), and
    return C3.5's `{"commit", "approved_at", "audit_seq"}`. The copy is taken by `vendor`, then the audit record and
    `meta.router_copy`, with the copy's capabilities (`_checked_copy`), are written in one transaction. The record,
    `router-approve`, holds the commit, `by`, the copy's files' SHA-256 and the verdict `accepted`, and keeps
    `request_sig`, the signature of a device's request (`audit_body`); a refusal writes nothing here. The same
    transaction settles the write paths for the new copy, as the guard does (`_settle`): a store not yet read against
    the commit holds its path from this moment until the guard's reading of it, and a path that the commit's own last
    readings leave clear, or the first copy's `conductor`, goes on at once.

    Refused, in this order: a commit not of C0.5's form, `unknown_commit`; with `listed_only`, as for the phone, any
    commit before the first approval, which is the terminal's (§16.0), and a commit that is neither the conductor's
    HEAD nor one since the approved one, the copy's, `unknown_commit`; any commit since it that is not HEAD, whatever
    paths it changes, `review_stale`; and HEAD while a file's diff from the copy, or the whole of a file that the
    copy's record lacks, is one the sanitizer altered, `review_altered`; the approved commit while its files still
    match their hashes, `already_approved` (a copy that drifted is taken again); then `vendor`'s `unknown_commit`.
    The first checks are a build's too (`gitrepo.check_approval`)."""
    info, intact, caps = _checked_copy(cfg, current(db, cfg), commit, by, listed_only=listed_only)
    return _record_approval(db, cfg, commit, by, now, info, intact, caps, request_sig)


async def approve_async(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, *, listed_only: bool,
                        request_sig: dict | None = None) -> dict:
    """`approve` for the phone's call, `POST /v1/router/approve`: its checks, which run git, and `vendor`, which runs
    git and writes the copy's files, in a thread (`asyncio.to_thread`), each git command within
    `gitrepo.GIT_TIMEOUT_S`, so that the event loop, and every stream with it, goes on meanwhile (M3, M16 and M46 of
    the whole-branch review, ruled as the build's approval is, `builds.approve_build_async`); the store, whose
    connection is the loop's, read before them and written after them on the loop. Its caller makes one approval at
    a time, so that none lands between another's checks and its record (`api.router`)."""
    approved = current(db, cfg)
    info, intact, caps = await asyncio.to_thread(_checked_copy, cfg, approved, commit, by, listed_only=listed_only)
    return _record_approval(db, cfg, commit, by, now, info, intact, caps, request_sig)


def _checked_copy(cfg: Config, approved: CopyInfo | None, commit: str, by: str, *,
                  listed_only: bool) -> tuple[CopyInfo, bool, copycaps.Capabilities | None]:
    """`approve`'s refusals of `commit`, in its order, against `approved`, the approved copy or None; then the copy
    taken (`vendor`), whether its files match their hashes (`verify`), and its capabilities, read by the launcher
    (`copycaps.read`) only from a copy whose files match, as the guard runs no other, else none (C8.9), and None for
    a read that failed, which the approval records as unread, for the engine to make again. It reads no
    store, so that the phone's approval runs it, git and the launcher with it, in a thread (`approve_async`). The
    checks' git and `vendor`'s are run in `repo_of(cfg)`; the launcher is the conductor's own, as ever."""
    repo = repo_of(cfg)
    check_approval(repo, PATHSPECS, commit, by, None if approved is None else approved.commit,
                   listed_only=listed_only,
                   whole=() if approved is None else tuple(f"director/{name}" for name in _unheld(approved.sha256)))
    if approved is not None and approved.commit == commit and verify(approved):
        raise GatewayError("already_approved")
    info = vendor(repo, commit, cfg.router_copy_dir)
    intact = verify(info)
    return info, intact, copycaps.read(cfg, info.dir) if intact else copycaps.NONE


def _record_approval(db: sqlite3.Connection, cfg: Config, commit: str, by: str, now: float, info: CopyInfo,
                     intact: bool, caps: copycaps.Capabilities | None, request_sig: dict | None) -> dict:
    """The approval of `commit`, its checks passed and its copy taken (`_checked_copy`), written in one transaction
    as `approve` says: its record, `meta.router_copy` with the copy's capabilities, `caps`, none and marked unread
    for a read that failed (`copycaps.recorded`), and the settled paths. C3.5's body."""
    with txn(db):
        seq, _ = append_audit(db, audit_body("router-approve", now, request_sig=request_sig, commit=commit, by=by,
                                             sha256=info.sha256, verdict="accepted"), now)
        meta_set(db, COPY_KEY, _json({"commit": commit, "sha256": info.sha256, "approved_at": ts(now),
                                      "approved_by": by, "audit_seq": seq, **copycaps.recorded(caps)}))
        _settle(db, Switches(db, cfg), info, intact, now)
    return {"commit": commit, "approved_at": ts(now), "audit_seq": seq}


class CopyGuard:
    """The router copy's checks (design §12.1; §12.7 check 3) and C10.1's `router_copy`.

    `check_files` runs before each write through the copy, and `check_stores` at the stores' cadence and at startup.
    Each settles the three write paths by everything known at that moment (see the module's docstring): a path that
    drift holds is paused, and one that nothing holds any more is resumed, whichever check found the drift. The
    copy's schema is taken once for each commit, only by running a copy whose files match, before the run and after
    it, and the counts that `status` reports are kept until HEAD or the copy moves."""

    def __init__(self, db: sqlite3.Connection, cfg: Config, switches: Switches, run=run_json) -> None:
        self.db, self.cfg, self.switches, self.run = db, cfg, switches, run
        self._schema: tuple[str, dict] | None = None  # (the commit of the copy, its stores' schema)
        self._counts: dict | None = None  # commits and files changed from a copy to HEAD, when they were counted

    def check_files(self, now: float) -> bool:
        """Whether an approved copy exists and its files match their hashes, which a write through it needs; then
        the paths are settled, so that a mismatch pauses `router` and `discussion`, and no copy all three paths."""
        info = current(self.db, self.cfg)
        intact = info is not None and verify(info)
        _settle(self.db, self.switches, info, intact, now)
        return intact

    async def check_stores(self, now: float) -> list[str]:
        """Compare the copy's schema, from the launcher's `schema` (C8.7), with each live store's `table_columns`, then
        settle the paths: a store that drifted holds its path, `router` or `discussion`, and one found clear holds it
        no more. The launcher runs the copy's own code, so a copy whose files do not match (`verify`) is never run,
        and its stores are not read: the mismatch holds both paths already. A store that is locked or unreadable, or
        a copy whose schema the launcher does not give, is no reading, and the last reading of the store against this
        copy stands; with none, its path stays held. A store not made yet has none of the copy's tables. The commits
        and files changed since the copy are counted here too, off the event loop, for `status`. Returns each
        store's drift from this copy as it then stands, the router store's first, as `schema_drift` names it; a store
        not read against it adds nothing."""
        info = current(self.db, self.cfg)
        if info is not None:
            found = await self._read_stores(info) if verify(info) else {}
            await self._count(info)
            stored = _stored_readings(self.db)
            readings = {**stored, **{path: {"commit": info.commit, "drift": drift} for path, drift in found.items()}}
            if current(self.db, self.cfg) == info and readings != stored:  # not approved meanwhile
                with txn(self.db):
                    meta_set(self.db, STORES_KEY, _json(readings))
            info = current(self.db, self.cfg)
        _settle(self.db, self.switches, info, info is not None and verify(info), now)
        if info is None:
            return []
        drift = _readings(self.db, info.commit)
        return [*(drift["router"] or []), *(drift["discussion"] or [])]

    def status(self) -> dict:
        """C10.1's `router_copy`: the approved commit and when it was approved, the commits and files changed since
        it as `check_stores` last counted them (0 until it has, for this copy), whether the copy has drifted, in
        its files or in either store as last read against it, and its capabilities (C8.9, `copycaps.of`). Before the
        first approval every key is there, null, zero or false (CC-3)."""
        record = _record(self.db)
        if record is None:
            return dict(NO_COPY)
        counts = self._counts if self._counts is not None and self._counts["commit"] == record["commit"] else {}
        drifted = not verify(_info(record, self.cfg)) or any(_readings(self.db, record["commit"]).values())
        return {"commit": record["commit"], "approved_at": record["approved_at"],
                "commits_since": counts.get("commits_since", 0), "files_changed": counts.get("files_changed", 0),
                "drift": drifted, "capabilities": copycaps.of(self.db).as_json()}

    async def _read_stores(self, info: CopyInfo) -> dict[str, list[str]]:
        """Each store's drift from the copy's schema, for each store read; nothing without the copy's schema."""
        schema = await self._copy_schema(info)
        if schema is None:
            return {}
        found = {}
        for path, store in STORES.items():
            try:  # read_ro waits on a lock, so off the event loop
                live = await asyncio.to_thread(table_columns, data_dir(self.cfg) / store)
            except RouterUnavailable as error:
                if error.cause != "missing":
                    log_event("routercopy.store_unread", path=path, cause=error.cause)
                    continue
                live = {}
            found[path] = schema_drift(schema[path], live)
        return found

    async def _copy_schema(self, info: CopyInfo) -> dict | None:
        """Both stores' tables and columns as the copy's own `connect()` makes them, by the launcher's `schema`, once
        for each commit; None when the launcher gives none of C8.7's shape, or when the copy's files no longer match
        once it has run, since then what ran may not be the approved commit's code. The caller runs it only on a copy
        that matched before, so a schema kept for a commit is one that the commit's own files gave."""
        if self._schema is not None and self._schema[0] == info.commit:
            return self._schema[1]
        result = await call_launcher(self.cfg, info.dir, "schema", None, SCHEMA_TIMEOUT_S, run=self.run)
        # the runner keeps a failed exit's JSON (the coordinator's ruling on Task 40, in 40d), which is no schema
        schema = _schema_of(result.data) if result.code == 0 else None
        if schema is None:
            log_event("routercopy.schema_unavailable", code=result.code, timed_out=result.timed_out)
            return None
        if not verify(info):
            log_event("routercopy.schema_unverified")
            return None
        self._schema = (info.commit, schema)
        return schema

    async def _count(self, info: CopyInfo) -> None:
        """Count the commits and the files changed from the copy to HEAD, in `repo_of(cfg)`, in threads, unless they
        were counted from this copy to this HEAD already. A git that fails leaves the last count."""
        try:
            repo = await asyncio.to_thread(repo_of, self.cfg)
            tip = await asyncio.to_thread(head, repo)
            if self._counts is not None and (self._counts["commit"], self._counts["head"]) == (info.commit, tip):
                return
            since = await asyncio.to_thread(commits, repo, info.commit, tip, PATHSPECS)
            hashes = await asyncio.to_thread(_hashes, repo, tip)
        except GitFailed:
            log_event("routercopy.count_failed")
            return
        self._counts = {"commit": info.commit, "head": tip, "commits_since": len(since),
                        "files_changed": sum(hashes.get(name) != info.sha256.get(name)
                                             for name in hashes.keys() | info.sha256.keys())}


def _settle(db: sqlite3.Connection, switches: Switches, info: CopyInfo | None, intact: bool, now: float) -> None:
    """Pause each path that drift holds and resume each it no longer holds, each change with its `router-drift` record.
    No copy holds all three paths; files that do not match (`intact` false) hold `router` and `discussion`; and each
    store holds its path while its last reading against this copy found drift, or while it has none.

    `info` is the copy as the caller read it, None for none; when the copy approved now is another, John approved it
    since, in this process or another (the terminal's), and that approval settled the paths for it in its own
    transaction, so nothing is changed here (the coordinator's ruling on Task 18, N1). The settle first looks with no
    lock (`_changes`), and returns when nothing would change, as nearly always: `check_files` runs on the event loop
    before each write, and must not wait out the busy timeout behind another process's write (the coordinator's
    ruling on Task 20c). Only a change due takes the write lock, `BEGIN IMMEDIATE` (joining the caller's transaction,
    when one is open); under it the approved copy, the pauses and the readings are read again, and the changes made
    are the ones that this second look finds, none at all when the copy approved has moved."""
    if not _changes(db, switches, info, intact):
        return
    with txn(db):
        for path, pause in _changes(db, switches, info, intact):
            if pause:
                switches.pause_path(path, PAUSE_CAUSE, now)
            else:
                switches.resume_path(path)
            append_audit(db, audit_body("router-drift", now, path=path, change="paused" if pause else "resumed"), now)


def _changes(db: sqlite3.Connection, switches: Switches, info: CopyInfo | None, intact: bool) -> list[tuple[str, bool]]:
    """The paths whose pause `_settle` would change, each with whether it would pause it, in C10.1's order of the
    paths, as the store stands: none when the approved copy is not the one the caller read (`info`)."""
    record = _record(db)
    if (None if record is None else record["commit"]) != (None if info is None else info.commit):
        return []
    if info is None:
        held = set(PATHS)
    else:
        readings = _readings(db, info.commit)
        held = {path for path in STORES if not intact or readings[path] is None or readings[path]}
    paused = {entry["path"] for entry in switches.paused()}
    return [(path, path in held) for path in PATHS if (path in held) != (path in paused)]


def _blob(conductor_dir: Path, commit: str, name: str) -> bytes | None:
    """director/<name> as `commit` holds it, from git objects; None when it holds no such file."""
    done = run_git(conductor_dir, "show", f"{commit}:director/{name}")
    return done.stdout if done.returncode == 0 else None


def _hashes(conductor_dir: Path, commit: str) -> dict[str, str | None]:
    """Each of the six files' SHA-256 as `commit` holds it, None for one it lacks, then that of each of
    OPTIONAL_COPY_FILES that it holds."""
    blobs = {name: _blob(conductor_dir, commit, name) for name in COPY_FILES + OPTIONAL_COPY_FILES}
    return {name: None if data is None else hashlib.sha256(data).hexdigest() for name, data in blobs.items()
            if data is not None or name in COPY_FILES}


def _schema_of(data: object) -> dict[str, dict] | None:
    """The launcher's `schema` output, `{"router": {...}, "discussion": {...}}`, when each table in it maps to a list
    of [name, declared type] pairs of text; else None."""
    def pairs(columns: object) -> bool:
        return isinstance(columns, list) and all(
            isinstance(column, list) and len(column) == 2 and all(isinstance(part, str) for part in column)
            for column in columns)

    if not isinstance(data, dict):
        return None
    tables = {path: data.get(path) for path in STORES}
    if not all(isinstance(each, dict) and all(pairs(columns) for columns in each.values()) for each in tables.values()):
        return None
    return tables


def _record(db: sqlite3.Connection) -> dict | None:
    value = meta_get(db, COPY_KEY)
    return None if value is None else json.loads(value)


def _info(record: dict, cfg: Config) -> CopyInfo:
    return CopyInfo(record["commit"], cfg.router_copy_dir / record["commit"], dict(record["sha256"]))


def _stored_readings(db: sqlite3.Connection) -> dict:
    """`meta.router_copy_stores` as it is kept: each store's last reading, with the commit it was read against."""
    value = meta_get(db, STORES_KEY)
    return {} if value is None else json.loads(value)


def _readings(db: sqlite3.Connection, commit: str) -> dict[str, list[str] | None]:
    """Each store's drift at its last reading against the copy of `commit`, by its path; None for a store with no
    reading of that commit, whether never read or last read against another."""
    stored = _stored_readings(db)
    readings = {}
    for path in STORES:
        reading = stored.get(path)
        ours = isinstance(reading, dict) and reading.get("commit") == commit and isinstance(reading.get("drift"), list)
        readings[path] = reading["drift"] if ours else None
    return readings


def _private_dir(path: Path) -> None:
    """`path` made if need be, and mode 0700 whatever mode it had."""
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    path.chmod(0o700)


def _swap_in(new: Path, target: Path) -> None:
    """Put the directory `new` at `target`: whatever is there is moved aside first, then removed."""
    old = None
    if target.exists() or target.is_symlink():
        old = target.with_name(f"{new.name}.old")  # unique: `new` is mkdtemp's
        os.replace(target, old)
    os.replace(new, target)
    if old is not None:
        if old.is_symlink():
            old.unlink()
        else:
            shutil.rmtree(old, ignore_errors=True)


def _json(doc: dict) -> str:
    return json.dumps(doc, separators=(",", ":"))
