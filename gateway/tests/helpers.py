"""Helpers the test modules share. Each name is added by the task that first needs it and reused, never redefined."""
import ast
import asyncio
import atexit
import base64
import contextlib
import copy
import dataclasses
import functools
import hashlib
import io
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
import warnings
import weakref
from collections.abc import Awaitable, Callable
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from urllib.parse import quote

import pytest
from aiohttp import ClientResponse, web
from aiohttp.test_utils import TestClient, TestServer
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from yarl import URL

from agent_inbox import copycaps, routercopy
from agent_inbox.api import writes
from agent_inbox.api.writes import binding_sha256
from agent_inbox.clock import Clock, FakeClock, parse_ts, ts
from agent_inbox.config import Config, HaConfig, load_config, new_vapid_key_text, parse_webhook, vapid_key_of
from agent_inbox.context import Context
from agent_inbox.devfleet import fake_cli, fakepush, fleet
from agent_inbox.executors import conductor
from agent_inbox.executors.discussion import delivery, turn_key
from agent_inbox.fleet import FleetCollector
from agent_inbox.gitrepo import run_git
from agent_inbox.holds import Holds
from agent_inbox.ids import new_token, new_uuid
from agent_inbox.launch import LAUNCHER, data_dir
from agent_inbox.lifecycle import close, stream_of
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.model import blank_item, blank_message
from agent_inbox.notify import push
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.pushcall import usable
from agent_inbox.notify.webpush import Vapid, unb64u
from agent_inbox.pairing import begin_pairing, confirm_pairing, issue_pair_code
from agent_inbox.pairing import roster as roster_of
from agent_inbox.readers.catalog import Catalog, HostState
from agent_inbox.readers.routerstore import read_row
from agent_inbox.readers.run import RunResult, TextResult, run_json
from agent_inbox.readers.scanstate import StateView
from agent_inbox.readers.transcripts import LAUNCHER_FAILED, Transcripts
from agent_inbox.receipts import (HA_DEVICE, holds_answer, line_receipt, new_receipt, record_receipt,
                                  with_receipt)
from agent_inbox.routercopy import COPY_FILES, COPY_KEY, STORES, CopyInfo, approve, current
from agent_inbox.server import build_context
from agent_inbox.shape.chats import shape_session_chat
from agent_inbox.sigs import content_digest, signature_base
from agent_inbox.sources import LiveSources, Snapshot
from agent_inbox.store import (get_item, meta_get, meta_set, open_items, open_ro, open_store, put_item,
                               put_message, txn)
from launcher import STAND_IN_SETTINGS
from tests.fakes import FIXTURES


def run(coro):
    """Drive a coroutine to its result: there is no pytest-asyncio, so async code is tested through this."""
    return asyncio.run(coro)


# C12's test keys, the private scalars 1, 2 and 3, which must never be used for anything but tests. Scalar 1 signs
# vector S1 and is P2's sig_key.
TEST_SCALARS = (1, 2, 3)


def point_of(scalar: int) -> bytes:
    """The 65-byte uncompressed point of the P-256 key whose private scalar is `scalar`."""
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    return key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def b64url(point: bytes) -> str:
    """`point` in base64url without padding, as a pairing's keys and its `pair:` key id carry it (C0.5, C6.2)."""
    return base64.urlsafe_b64encode(point).rstrip(b"=").decode("ascii")


def sign_headers(method: str, path: str, query: str, body: bytes, keyid: str, scalar: int, created: int,
                 nonce: str) -> dict[str, str]:
    """The three headers of C4.1 for a request signed as the app signs it, by the key whose private scalar is
    `scalar`. `path` and `query` are the request target as sent, the query without its `?`; `created` and `nonce`
    are the caller's. ECDSA here is randomized, so two calls with the same arguments give two signatures, each of
    which verifies."""
    digest = content_digest(body)
    params = f'("@method" "@path" "@query" "content-digest");created={created};keyid="{keyid}";nonce="{nonce}"'
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    r, s = decode_dss_signature(key.sign(signature_base(method, path, query, digest, params),
                                         ec.ECDSA(hashes.SHA256())))
    signature = base64.b64encode(r.to_bytes(32, "big") + s.to_bytes(32, "big")).decode("ascii")
    return {"Content-Digest": digest, "Signature-Input": f"inbox={params}", "Signature": f"inbox=:{signature}:"}


def client_for(app: web.Application) -> TestClient:
    """A client of `app`, which is served on an ephemeral port of 127.0.0.1 while `async with` holds the client."""
    return TestClient(TestServer(app))


# The signed writes that are no answer and no message (C3.1; the parity pass's Task 8, John's J54): each names a
# `write_id` of the device's making, a DELETE in its query and any other in its body. Since the fix wave's Task 50
# they include a chat opened with no hold, by its session and from an item. Chat on an
# item is one of them only in its unheld form: its held form names a `message_id` and no `write_id` (C3.3).
_NAMES_A_WRITE = {
    "POST": re.compile(r"/v1/(?:items/read|items/[^/]+/(?:more|drop|read|chat|flag)|sessions/[^/]+/flag|chats|"
                       r"chats/[^/]+/done|"
                       r"stewards/[^/]+/digest|decisions/[^/]+/[^/]+/undo|router/approve|push/test|"
                       r"settings/auto-approve(?:-protected)?)"),
    "PUT": re.compile(r"/v1/push/subscription"),
    "DELETE": re.compile(r"/v1/(?:holds/[^/]+|push/subscription)")}


def naming_its_write(method: str, path: str, body: bytes, query: str) -> tuple[bytes, str]:
    """`body` and `query` as a device sends them to one of the writes that name a `write_id` (C3.1): with a new id, as
    the app makes one for each write, where the test wrote none, in the query of a DELETE that has no query and in the
    body of any other whose body is a JSON object without the key. Whatever else a test wrote goes as written: a body
    that is no JSON object, a query of its own, a `write_id` it named, the held form of Chat on an item, which names
    a `message_id`, and every call that names none."""
    names = _NAMES_A_WRITE.get(method)
    if names is None or not names.fullmatch(path):
        return body, query
    if method == "DELETE":
        return body, query or f"write_id={new_uuid()}"
    try:
        given = json.loads(body)
    except ValueError:
        return body, query
    if not isinstance(given, dict) or "write_id" in given or (path.endswith("/chat") and "message_id" in given):
        return body, query
    return json.dumps({**given, "write_id": new_uuid()}).encode(), query


def signed(client: TestClient, method: str, path: str, *, keyid: str, scalar: int, created: int, body: bytes = b"",
           query: str = "", nonce: str | None = None, bare: bool = False) -> Awaitable[ClientResponse]:
    """Send a request signed as the app signs it (C4), by the key whose private scalar is `scalar`, under a fresh
    nonce unless `nonce` is given. `path` and `query` (without its `?`) go out exactly as they were signed: the
    target is not encoded again on its way. A write that names a `write_id` is given a new one where the test wrote
    none (`naming_its_write`), as the app gives each write its own; with `bare`, nothing is added, and the request
    goes as the test wrote it, as a client that names no id sends it."""
    if not bare:
        body, query = naming_its_write(method, path, body, query)
    headers = sign_headers(method, path, query, body, keyid, scalar, created, nonce or new_token())
    if body:
        headers["Content-Type"] = "application/json"
    target = URL(path + ("?" + query if query else ""), encoded=True)
    return client.request(method, target, data=body, headers=headers)


# The director's two stores as its own code makes them: the scripts of connect() in discord_qna.py:89-99 and
# direct_threads.py:26-40, copied verbatim (the conductor repository at 5c7dd70; the same bytes at 9ee41da).
ROUTER_DDL = """
        CREATE TABLE IF NOT EXISTS questions (
          id TEXT PRIMARY KEY, location TEXT, identity TEXT, snapshot TEXT,
          fingerprint TEXT, status TEXT, created REAL, reply TEXT, result TEXT);
        CREATE TABLE IF NOT EXISTS messages (
          message TEXT PRIMARY KEY, question TEXT, channel TEXT);
        CREATE INDEX IF NOT EXISTS question_location ON questions(location);
        CREATE TABLE IF NOT EXISTS presentation (question TEXT PRIMARY KEY, status TEXT);
        CREATE TABLE IF NOT EXISTS submissions (
          question TEXT PRIMARY KEY, choice INTEGER, enter_sent INTEGER);
    """
DISCUSSION_DDL = '''
    CREATE TABLE IF NOT EXISTS discussions (
      id TEXT PRIMARY KEY, location TEXT, identity TEXT, context TEXT,
      state TEXT, thread TEXT UNIQUE, created REAL, error TEXT);
    CREATE TABLE IF NOT EXISTS turns (
      event TEXT PRIMARY KEY, discussion TEXT, body TEXT, prompt TEXT,
      state TEXT, baseline TEXT, send TEXT, created REAL, result TEXT);
    CREATE TABLE IF NOT EXISTS posts (
      key TEXT PRIMARY KEY, channel TEXT, body TEXT, state TEXT,
      message TEXT, attempted REAL, error TEXT);
    CREATE TABLE IF NOT EXISTS request_owners (
      discussion TEXT PRIMARY KEY, request TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS turn_requests (
      event TEXT PRIMARY KEY, request TEXT NOT NULL);
    '''

# A real Claude menu pane, the director's own test fixture: director/test_discord_qna.py:20-33, verbatim (the plan
# cites :21-33; the assignment spans :20-33 in the live tree and at 9ee41da, byte for byte).
MENU = """Private transcript must not be posted
 ☐ Policy
│ Which policy should be used for this
│ evaluation?

❯ 1. Strict (Recommended)
     Reject skipped lanes.
  2. Permissive
     Report skipped lanes.
  3. Type something.
──────────────────────
  4. Chat about this
Enter to select · ↑/↓ to navigate · Esc to cancel
"""
# MENU from its tab header down: the block alone, with nothing of the agent's above it (the whole-branch review's F9).
MENU_BLOCK = MENU.split("\n", 1)[1]

# What discord_qna.parse() gives for MENU (director/test_discord_qna.py:20-33) asked "Which policy should be used for
# this evaluation?", worked by hand from discord_qna.py:401-436: the body is the menu from its boxed question down to
# the line above "Enter to select", each line trimmed, the box's │ and the rule dropped; the fingerprint is the
# SHA-256 of those lines without the blank one.
_MENU_SNAPSHOT = {
    "body": "Which policy should be used for this\nevaluation?\n\n1. Strict (Recommended)\nReject skipped lanes.\n"
            "2. Permissive\nReport skipped lanes.\n3. Type something.\n4. Chat about this",
    "question": "Which policy should be used for this evaluation?",
    "options": {"1": "Strict (Recommended)", "2": "Permissive", "3": "Type something.", "4": "Chat about this"},
    "selected": 1,
    "fingerprint": "20a2305e9e8d16aa448b531c013fe6263a7d72d9fd6b0b3f09c886508c10c3fe",
}
_ROUTER_IDENTITY = {"session": "0a1b2c3d-1794000000", "target": "ares-pipeline",
                    "thread": "11111111-2222-4333-8444-555555555555", "host": None, "remote": "local",
                    "pane": "%1:4242:$1"}


def router_row(*, id: str = "2b3b5c56de32", location: str = "local/ares-pipeline", identity: dict | None = None,
               snapshot: dict | None = None, fingerprint: str | None = None, status: str = "pending",
               created: float = 1794089290.0, reply: str | None = None, result: str | None = None,
               choice: int | None = None) -> dict:
    """A router row as a dict of exactly RouterRow's ten fields and no other key (ruling F-15), for
    `RouterRow(**router_row(...))` and `make_router_db`. A field not named is a pending card for MENU at
    local/ares-pipeline; `identity` and `snapshot` are fresh copies at each call, and `fingerprint` is the
    snapshot's unless named."""
    identity = copy.deepcopy(_ROUTER_IDENTITY if identity is None else identity)
    snapshot = copy.deepcopy(_MENU_SNAPSHOT if snapshot is None else snapshot)
    return {"id": id, "location": location, "identity": identity, "snapshot": snapshot,
            "fingerprint": snapshot.get("fingerprint") if fingerprint is None else fingerprint, "status": status,
            "created": created, "reply": reply, "result": result, "choice": choice}


def make_router_db(path: Path, rows: list[dict]) -> Path:
    """A router store at `path`, made by ROUTER_DDL and holding `rows` (router_row's dicts) as the router writes
    them: `identity` and `snapshot` as JSON (discord_qna.py:547, :559), and a `choice` as its row of `submissions`,
    keyed and Enter sent (:776, :780). Closed before it returns."""
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(ROUTER_DDL)
        for row in rows:
            db.execute("INSERT INTO questions VALUES (?,?,?,?,?,?,?,?,?)",
                       (row["id"], row["location"], json.dumps(row["identity"], sort_keys=True),
                        json.dumps(row["snapshot"]), row["fingerprint"], row["status"], row["created"], row["reply"],
                        row["result"]))
            if row["choice"] is not None:
                db.execute("INSERT INTO submissions VALUES (?,?,1)", (row["id"], row["choice"]))
    return path


def make_discussion_db(path: Path, discussions: list[dict], turns: list[dict], r2: bool = False) -> Path:
    """A discussion store at `path`, made by DISCUSSION_DDL, with R2's four turn columns added when `r2`, as R2's
    migration adds them (C8.4). Each discussion and turn is a dict of its columns, any it leaves out NULL; a
    discussion's `identity` is stored as JSON, as direct_threads.save() stores it, and a `request` goes to
    `request_owners` or `turn_requests`. Closed before it returns."""
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(DISCUSSION_DDL)
        if r2:
            for name, declared in (("wait", "TEXT"), ("wait_at", "REAL"), ("sent_at", "REAL"), ("hold", "TEXT")):
                db.execute(f"ALTER TABLE turns ADD COLUMN {name} {declared}")
        for discussion in discussions:
            columns = {**discussion, "identity": json.dumps(discussion["identity"])}
            if (request := columns.pop("request", None)) is not None:
                db.execute("INSERT INTO request_owners VALUES (?,?)", (discussion["id"], request))
            _insert(db, "discussions", columns)
        for turn in turns:
            columns = dict(turn)
            if (request := columns.pop("request", None)) is not None:
                db.execute("INSERT INTO turn_requests VALUES (?,?)", (turn["event"], request))
            _insert(db, "turns", columns)
    return path


def _insert(db: sqlite3.Connection, table: str, columns: dict) -> None:
    """One row of `table` with `columns` named, every other column NULL."""
    db.execute(f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({', '.join('?' * len(columns))})",
               tuple(columns.values()))


def before_native_kind(item: dict) -> dict:
    """`item` with no `kind` in its `native`, which every shaper writes: an item whose kind no rule can read."""
    return {**item, "native": {name: value for name, value in item["native"].items() if name != "kind"}}


def fake_runner(replies: dict, calls: list) -> Callable[..., Awaitable[RunResult]]:
    """An async stand-in for `run_json` that appends each call to `calls` as `(argv, stdin)` and answers it as a
    program that exits 0 and prints its reply as JSON, `data` a fresh copy each time. A call to the launcher is
    answered by `replies[<its subcommand>]`, the last word of its command line; any other, to agent-deck, by the
    longest key of `replies` that is a prefix of the tuple of its words after the program that do not begin with `-`,
    so `("session", "output")` answers any session. A reply given as a RunResult is given back as it is: an exit other
    than 0, a timeout or a program never started. A call that no key answers is a KeyError: the test's mistake, never
    a program's failure; but a remote's own listing (`remote <name> list`, of which the catalog takes its sessions'
    tmux names) that no key of three words answers is a call that failed, exit 1 with nothing printed, so that a
    test which gives its remote rows in the envelope alone need not script it; and a session's last response
    (`session output`) that no key answers is STOOD."""
    async def fake(argv: list[str], *, stdin: str | None = None, timeout: float,
                   env: dict[str, str] | None = None, max_stdout: int | None = None) -> RunResult:
        calls.append((list(argv), stdin))
        if str(LAUNCHER) in argv:
            key = argv[-1]
        else:
            words = tuple(word for word in argv[1:] if not word.startswith("-"))
            if len(words) == 3 and words[0] == "remote" and words[2] == "list" and words not in replies:
                return RunResult(1, None, 0, hashlib.sha256(b"").hexdigest(), False)
            prefixes = [prefix for prefix in replies if isinstance(prefix, tuple) and words[:len(prefix)] == prefix]
            if not prefixes and words[-3:-1] == ("session", "output"):
                return _printed(STOOD)
            if not prefixes:
                raise KeyError(words)
            key = max(prefixes, key=len)
        if isinstance(replies[key], RunResult):
            return replies[key]
        return _printed(replies[key])
    return fake


def _printed(reply: object) -> RunResult:
    stdout = json.dumps(reply).encode("utf-8")
    return RunResult(0, json.loads(stdout), len(stdout), hashlib.sha256(stdout).hexdigest(), False)


# What a session last said, as `session output --json` gives it, where a test scripts none: the direct route's baseline
# for a session that keeps no record the gateway reads (C8.17).
STOOD = {"success": True, "role": "assistant", "content": "Earlier words.", "timestamp": "2026-11-07T22:00:00.000Z"}


async def scripted_poll(ctx: Context, row: sqlite3.Row) -> dict:
    """In place of `conductor._own_poll`, a poll whose answer the test's runner scripts, for what the matcher makes of
    each: a call `transcript`, its stdin the row's baseline and its prompt, answered with the poll's outcome (`pending`,
    `completed`, `held`), a program that failed being a poll that failed. The poll itself: tests/test_own_way.py."""
    baseline = json.loads(row["baseline"])
    got = await ctx.run([sys.executable, str(LAUNCHER), "transcript"], timeout=30.0, stdin=json.dumps(
        {"identity": baseline["identity"],
         "request": {"op": "poll", "state": baseline["state"], "prompt": row["prompt"]}}))
    return got.data if got.code == 0 and isinstance(got.data, dict) else dict(LAUNCHER_FAILED)


@pytest.fixture(autouse=True)
def scripted_polls(monkeypatch: pytest.MonkeyPatch) -> None:
    """Every poll of the file that imports this answered by its runner's script (`scripted_poll`), but for a send whose
    reply is read from a real record of the test's, and one whose runner scripts no poll: those polls are made."""
    made = conductor._own_poll

    async def poll(ctx: Context, row: sqlite3.Row) -> dict:
        if conductor._AFTER in json.loads(row["baseline"])["state"]:
            return await made(ctx, row)
        try:
            return await scripted_poll(ctx, row)
        except (KeyError, AssertionError):
            return await made(ctx, row)
    monkeypatch.setattr(conductor, "_own_poll", poll)


async def card_owner(ctx: Context, item: dict, answer: dict) -> None:
    """A stand-in for an owner of `qna:` items (`cards_have_an_owner`): the answer handed to `ctx.run` as the program
    `router`, one JSON object on its stdin, and by the `status` that it answers with the item closed `answered`, its
    receipt `recorded`, for `recorded`, else back in its run, `refused`, `Not sent`."""
    label = next(option["label"] for option in item["options"] if option["key"] == answer["choice"])
    done = await ctx.run([sys.executable, str(LAUNCHER), "router"], stdin=json.dumps({
        "question_id": item["native"]["router_id"], "text": answer["choice"], "expected_label": label,
        "message": f"app:{answer['device_id']}:{answer['path']}:{answer['answer_id']}",
        "signature": answer["signature"]}), timeout=90.0)
    now, took = ctx.clock.now(), isinstance(done.data, dict) and done.data.get("status") == "recorded"
    receipt = line_receipt("recorded", None, now, ctx.cfg.tz) if took else line_receipt("refused", "not_sent", now,
                                                                                       ctx.cfg.tz)
    device_id, answer_id = answer["device_id"], answer["answer_id"]
    with txn(ctx.db):
        stored = get_item(ctx.db, item["id"])
        if stored["state"] == "sending" and holds_answer(stored, device_id, answer_id):
            given = {"key": answer["choice"]}
            if took and device_id == HA_DEVICE:
                stored = close(stored, "answered", "answered", now, ctx.cfg.tz, variant=1, **given,
                               via={"iphone": "iPhone", "watch": "Watch"}[answer["path"]])
            elif took:
                stored = close(stored, "answered", "answered", now, ctx.cfg.tz, **given,
                               secs=max(0, round(now - parse_ts(answer["given_at"]))))
            else:
                stored = close(stored, "refused", "refused", now, ctx.cfg.tz)
            put_item(ctx.db, with_receipt(stored, device_id, answer_id, receipt), now, ctx.tag_key)
        record_receipt(ctx.db, device_id, answer_id, receipt)
    ctx.bus.notify()


@pytest.fixture
def cards_have_an_owner(monkeypatch: pytest.MonkeyPatch) -> None:
    """`qna:` items given an owner of the test's (`card_owner`) for the tests of what every answer goes through, its
    checks, its hold, its replay and its outcome's line, which take one as any item that a tap answers. The gateway's
    own code answers no card since CC-271, and shapes none that a tap answers."""
    monkeypatch.setitem(writes._EXECUTORS, "qna", card_owner)


def fake_text_runner(replies: dict[str, str | TextResult], calls: list) -> Callable[..., Awaitable[TextResult]]:
    """An async stand-in for `run_text` that appends each call to `calls` as `(argv, timeout, env)` and answers it by
    `argv[1]`, agent-mail's call, from `replies` as they stand at the call: a string as a program that exits 0 and
    prints it, a TextResult as it is, for an exit other than 0, a timeout, a program never started or text that is not
    UTF-8. A call that no key answers is a KeyError: the test's mistake, never a program's failure."""
    async def fake(argv: list[str], *, timeout: float, env: dict[str, str] | None = None,
                   quiet: bool = False) -> TextResult:
        calls.append((list(argv), timeout, env))
        if len(argv) < 2 or argv[1] not in replies:
            raise KeyError(tuple(argv[1:]))
        reply = replies[argv[1]]
        return reply if isinstance(reply, TextResult) else TextResult(0, reply, False)
    return fake


# What `make_ctx` gives Task 12's context: a clock standing at 2026-11-07T22:20:10Z, the time the engine's tests
# stand at.
CTX_NOW = 1794090010.0

# The router copy that `make_ctx` records as approved (Task 30; the rulings S2130-05, self3140-16 and F-9): a commit of
# C0.5's form, whose six files are not vendored, since nothing runs them.
APPROVED_COPY = "0123456789abcdef0123456789abcdef01234567"


class ApprovedCopy:
    """The router copy's guard as `make_ctx` gives it: the copy in `meta.router_copy` approved, its files intact and
    its stores read against it with no drift, so that no write path is paused. Each check is defined whole and none runs
    a program, so a test whose every `ctx.run` raises can check the copy (Tasks 36 and 38)."""

    def check_files(self, now: float) -> bool:
        return True

    async def check_stores(self, now: float) -> list[str]:
        return []

    def status(self) -> dict:
        """C10.1's `router_copy`: the approved commit, nothing committed since, no drift, and the slice-1 copy's
        capabilities, R1 and R2."""
        return {"commit": APPROVED_COPY, "approved_at": ts(CTX_NOW), "commits_since": 0, "files_changed": 0,
                "drift": False, "capabilities": copycaps.NONE.as_json() | {"r1": True, "r2": True}}


def approve_copy(ctx: Context) -> None:
    """Record APPROVED_COPY in `meta.router_copy` in `routercopy`'s own format, so that `routercopy.current` returns it,
    its directory under the state directory's `router/`, with the slice-1 copy's markers, R1 and R2 (C8.9), so that
    a context serves slice 1's cards as before; a test that needs R6 or R8 sets them (`set_capabilities`). No audit
    record is written, as `approve` would write one, so that the store's audit stays the test's own: its `audit_seq`
    is 0, before any record."""
    record = {"commit": APPROVED_COPY, "sha256": {name: hashlib.sha256(b"").hexdigest() for name in COPY_FILES},
              "approved_at": ts(CTX_NOW), "approved_by": "terminal", "audit_seq": 0,
              "capabilities": copycaps.NONE.as_json() | {"r1": True, "r2": True}}
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, json.dumps(record, separators=(",", ":")))


def set_capabilities(ctx: Context, caps: copycaps.Capabilities) -> None:
    """Rewrite the capabilities that `meta.router_copy` keeps for the approved copy (C8.9), as a test that needs R6
    or R8 does; the rest of the record stays as it is."""
    record = json.loads(meta_get(ctx.db, COPY_KEY))
    with txn(ctx.db):
        meta_set(ctx.db, COPY_KEY, json.dumps({**record, "capabilities": caps.as_json()}, separators=(",", ":")))


# The stores of contexts that the collector freed in a thread other than the one that opened them, each with that
# thread's id: SQLite lets only the opening thread close a connection, and a context that holds its Holds is in a
# reference cycle, freed whenever the collector runs, in a worker of `asyncio.to_thread` as readily as anywhere. Each
# waits here, so that its own finalizer never runs in the wrong thread, until the next `make_ctx`, or the interpreter's
# exit, closes it from the thread that opened it.
_LEFT_OPEN: list[tuple[sqlite3.Connection, int]] = []


def _close_store(db: sqlite3.Connection, opened_in: int) -> None:
    """Close a context's store as the context goes: at once in the thread that opened it, else later (`_LEFT_OPEN`)."""
    if threading.get_ident() == opened_in:
        db.close()
    else:
        _LEFT_OPEN.append((db, opened_in))


def _close_left_open() -> None:
    """Close each store in `_LEFT_OPEN` that this thread opened."""
    here = threading.get_ident()
    for entry in [entry for entry in _LEFT_OPEN if entry[1] == here]:
        _LEFT_OPEN.remove(entry)
        entry[0].close()


atexit.register(_close_left_open)


def router_store_of(cfg: Config, tmp_path: Path) -> Path:
    """The router store that `make_ctx`'s `read_row` reads for a context whose state directory is `tmp_path`: the one
    `launch.data_dir` names while that lies under `tmp_path` (the fixture fleet's, which `with_fixture_fleet` makes
    the conductor, or a development context's), else the place the fixture fleet's would be, which holds none. A
    production context without the fleet keeps the default `conductor_dir`, the live conductor's on hera, whose store
    no test may read."""
    return _test_director(cfg, tmp_path) / STORES["router"]


def discussion_store_of(cfg: Config, tmp_path: Path) -> Path:
    """The discussion store that a test's sources read: beside `router_store_of`'s router store, by
    the same rule, so that no test reads the live conductor's either."""
    return _test_director(cfg, tmp_path) / STORES["discussion"]


def _test_director(cfg: Config, tmp_path: Path) -> Path:
    """The director directory whose stores a context under `tmp_path` reads: `launch.data_dir` while that lies under
    `tmp_path`, else `tmp_path / "conductor" / "director"` (`router_store_of`)."""
    director = data_dir(cfg)
    return director if director.is_relative_to(tmp_path) else tmp_path / "conductor" / "director"


def make_ctx(tmp_path: Path, env: str = "prod", *, with_fixture_fleet: bool = False) -> Context:
    """A context in `env` over a fresh store, its state directory `tmp_path`, made if need be: a `gateway.toml`
    of the web mode's keys (`web_toml`), production's origin in production and development's own loopback origin in
    development, a FakeClock at CTX_NOW, the test tag key, and the holds, which no engine is
    attached to: a test that runs one attaches it (`Holds.attach`). It holds the approved router copy, recorded in
    the store (`approve_copy`) and guarded by `ApprovedCopy`, and `read_row`, which reads a router store under
    `tmp_path`, never the live conductor's (`router_store_of`): the fixture fleet's under `with_fixture_fleet`, else one
    that is not there, so that a read fails closed (`missing`) on every host, and a test that leads the executor to
    read a row gives `ctx.read_row` its own rows, or makes that store. The store is closed when the context is
    collected, at the latest when the interpreter exits, and always in the thread that opened it (`_close_store`), so a
    test that drops the context leaves no connection for the garbage collector to warn about under `-W error`, as the
    `store` fixture leaves none; a test keeps the context, not only its `db`, for as long as it uses the store.

    `with_fixture_fleet` adds the fixture fleet: `tests/fixtures/conductor` copied to
    `tmp_path / "conductor"`, which `gateway.toml` makes `conductor_dir`, where a production context reads its stewards
    (`sources.stewards_dir`), so that a test may write into the stewards' files and none writes into the fixtures; a
    Catalog (`fixture_catalog`) that has read the fixtures' sessions and conductors; and the sources
    that the engine would read (`fixture_sources`), through which the fleet reads the stewards' files.

    Its runner, `ctx.run`, refuses every program, as `fixture_sources` does (a call is a KeyError), so that no path of
    the gateway reaches agent-deck by PATH, the launcher or the live conductor's python by default: a test that runs a
    program through the context opts in, with `fake_runner`'s replies or the real `run_json`.
    Its text runner, `ctx.run_text`, refuses every program likewise, so that
    none reaches agent-mail, hera's own, by PATH: a test opts in with `fake_text_runner`'s replies.

    It holds the fleet collector, `ctx.fleet`, which no tick has fed: a test feeds it (`feed`), or
    runs an engine that does."""
    _close_left_open()
    tmp_path.mkdir(parents=True, exist_ok=True)
    settings = web_toml(tmp_path, origin=env == "prod")
    if with_fixture_fleet:
        conductor = tmp_path / "conductor"
        shutil.copytree(FIXTURES / "conductor", conductor)
        settings += f"conductor_dir = {json.dumps(str(conductor))}\n"  # a JSON string is a TOML basic string
    (tmp_path / "gateway.toml").write_text(settings)
    cfg = load_config(env, state_dir=tmp_path)
    db = open_store(cfg.store_path)
    ctx = Context(cfg=cfg, db=db, clock=FakeClock(CTX_NOW), tag_key=bytes(range(32)),
                  switches=Switches(db, cfg), addresses=AddressLimiter(), run=fake_runner({}, []),
                  run_text=fake_text_runner({}, []))
    weakref.finalize(ctx, _close_store, db, threading.get_ident())
    ctx.holds = Holds(ctx)
    ctx.fleet = FleetCollector(ctx)
    approve_copy(ctx)
    ctx.copy = ApprovedCopy()
    ctx.read_row = functools.partial(read_row, router_store_of(cfg, tmp_path))
    if with_fixture_fleet:
        ctx.catalog = fixture_catalog(cfg, ctx.clock)
        ctx.sources = fixture_sources(ctx)
    return ctx


def fixture_sources(ctx: Context) -> LiveSources:
    """The LiveSources of `ctx`'s configuration and catalog, as Task 38 makes them for the engine and the context. No
    program is ever run through them: a call is a KeyError (`fake_runner` with no replies), so that none reaches the
    live agent-deck or the launcher. Their spool of declared questions is `declarations` under the context's state
    directory, whatever its environment, so that a production context's engine never lists the one under the home
    (phase 2D, Task 7a)."""
    refuse = fake_runner({}, [])
    return LiveSources(ctx.cfg, ctx.catalog, Transcripts(ctx.cfg, lambda: ctx.cfg.router_copy_dir, run=refuse),
                       run=refuse, spool=ctx.cfg.state_dir / "declarations")


# The approved copy as a stub that answers each executor's call through the real launcher as the director answers it
# (the whole-branch review's M61): R1 with C8.2's `recorded`, R2 with C8.4's `saved`, the launcher's `identity` with
# C8.3's identity of the one row that its listing, a stand-in that runs nothing, holds, the steward's conductor session
# of the fixture fleet; and a transcript read with a state, as the conductor route's baseline takes it.
STUB_COPY = {
    "monitor_sessions.py": textwrap.dedent("""\
        from pathlib import Path
        CWD = Path(__file__).resolve().parent
        STATE = CWD / "state.json"
        LOG = CWD / "task-log.md"
        def load_json_cmd(argv):
            assert argv == ["agent-deck", "list", "--json"], argv
            return [{"id": "5e6f7a8b-1794003600", "title": "conductor-nix-steward", "tool": "claude"}]
        def listify(rows):
            return rows
        def id_of(row):
            return row["id"]
        """),
    "discord_qna.py": textwrap.dedent("""\
        import json, sys
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "q.sqlite3"
        def main():
            event = json.load(sys.stdin)
            print(json.dumps({"handled": True, "principal": event["principal"], "question_id": event["question_id"],
                              "status": "recorded", "reason": None, "row_status": "recorded", "winner": None,
                              "replayed": False, "enter_sent": True,
                              "response": f"Q:{event['question_id']}: selected {event['text']}. The menu advanced."}))
        """),
    "direct_threads.py": textwrap.dedent("""\
        import json, sys
        from pathlib import Path
        ROOT = Path(__file__).resolve().parent
        DB = ROOT / "d.sqlite3"
        def submit_main():
            event = json.load(sys.stdin)
            print(json.dumps({"status": "saved", "reason": None, "event_id": event["event_id"],
                              "discussion_id": event["discussion_id"], "state": "received"}))
        def identity_for(where, row):
            return {"session": row["id"], "where": where, "tool": row["tool"]}
        def transcript(identity, request):
            return {"outcome": "pending", "state": {"cursor": 1}}
        """),
}
# agent-deck's stand-in for those calls: each call's argv and stdin noted, one JSON line in `<its name>.calls`, and a
# send answered as agent-deck 1.16.38 answers one that it typed and submitted; what a session last said, answered and
# not noted; any other call exits 2, as a flag it
# refuses does, with no JSON.
STUB_AGENT_DECK = textwrap.dedent("""\
    import json, sys
    from pathlib import Path
    if sys.argv[1:3] == ["session", "output"]:
        print(json.dumps({"success": True, "content": "Earlier words.", "timestamp": "2026-11-07T22:00:00.000Z"}))
        raise SystemExit(0)
    text = sys.stdin.read()
    with open(Path(__file__).with_suffix(".calls"), "a") as calls:
        calls.write(json.dumps({"argv": sys.argv[1:], "stdin": text}) + "\\n")
    if sys.argv[1:3] != ["session", "send"]:
        raise SystemExit(2)
    print(json.dumps({"success": True, "submitted": True, "tagged": False}))
    """)


def real_launcher(ctx: Context, tmp_path: Path) -> Path:
    """`ctx`, a context of the fixture fleet under `tmp_path`, made to carry each write through the real launcher (the
    whole-branch review's M61): the copy that `make_ctx` approved laid out as STUB_COPY, the conductor venv's python
    this interpreter, `ctx.run` the real `run_json`, and agent-deck STUB_AGENT_DECK under `tmp_path`, whose calls'
    file is returned. The live data is the fixture fleet's, so that nothing reaches the live conductor."""
    assert ctx.cfg.conductor_dir.is_relative_to(tmp_path), "the real launcher runs against the fixture fleet only"
    copy_dir = tmp_path / "router" / APPROVED_COPY / "director"
    copy_dir.mkdir(parents=True)
    for name, text in STUB_COPY.items():
        (copy_dir / name).write_text(text)
    stub = tmp_path / "bin" / "agent-deck"
    stub.parent.mkdir()
    stub.write_text(f"#!{sys.executable} -I\n" + STUB_AGENT_DECK)
    stub.chmod(0o755)
    ctx.cfg = dataclasses.replace(ctx.cfg, conductor_python=Path(sys.executable), agent_deck=str(stub))
    ctx.run = run_json
    return stub.with_suffix(".calls")


def fixture_catalog(cfg: Config, clock: Clock) -> Catalog:
    """A Catalog that has read `catalog_list.json` as hera's sessions and `conductor_status.json`'s conductors
    as agent-deck's rows, at `clock`'s time, so that hera is reachable. Its runner is a
    stand-in that answers only those two calls, so that a later refresh reads the same and nothing reaches the live
    agent-deck."""
    status = json.loads((FIXTURES / "conductor_status.json").read_text())
    replies = {("list",): json.loads((FIXTURES / "catalog_list.json").read_text()), ("conductor", "status"): status}
    catalog = Catalog(cfg, clock, run=fake_runner(replies, []))

    async def read() -> None:
        await catalog.refresh_local()
        await catalog.refresh_conductors()

    run(read())
    return catalog


def enrol(ctx: Context, sig: int = 1) -> str:
    """The suite's device: a browser paired as `enrol_web` pairs one and confirmed at the terminal, under the name
    `iPhone`, or `iPad` while a device is active already. Its id."""
    active = any(device["state"] == "active" for device in roster_of(ctx.db))
    return enrol_web(ctx, sig, "iPad" if active else "iPhone")


# The web mode (C0.7) as the tests have it: the origin that production's pages come by; the address, as hera sees it,
# of a further proxy in front of hera's own nginx, which production has none of (John's decision of 2026-11-18) and
# which a test names in `forwarders` itself; and the fixture bundle's id and its one script.
WEB_ORIGIN = "https://inbox.hera.lan"
FORWARDER = "192.168.1.2"
# The web mode's three keys as production requires them (C0.7), for the gateway.toml of a test that reads the file
# and serves no page: no bundle is at its `web_root`. A file that holds them reads in development too.
REQUIRED_KEYS = f'origin = "{WEB_ORIGIN}"\nweb_root = "/srv/inbox-web"\nforwarders = []\n'
BUNDLE_ID = "ab" * 32
ASSET = "app-0a1b2c3d.js"


def web_bundle(root: Path) -> Path:
    """Make the fixture bundle of the web client under `root`, and return `root`: `index.html`, `build.json`, which
    names BUNDLE_ID and the bundle's three listed files, `sw.js`, `manifest.webmanifest`, `assets/` with the one
    script ASSET, and `icons/icon-192.png`, a PNG's eight-byte signature and no more. Each directory is made where
    absent and each file written anew, so a test may change a file and call this again for the bundle as it was."""
    files = {
        "index.html": b'<!doctype html><html lang="en" translate="no"><head><meta charset="utf-8"><title>Inbox</title>'
                      b'<script type="module" src="/assets/app-0a1b2c3d.js"></script></head><body></body></html>\n',
        "build.json": json.dumps({"bundle": BUNDLE_ID, "files": ["/assets/" + ASSET, "/manifest.webmanifest",
                                                                 "/icons/icon-192.png"]}).encode(),
        "sw.js": b"// fixture worker\n",
        "manifest.webmanifest": json.dumps({"name": "Agent Inbox", "short_name": "Inbox", "id": "/",
                                            "start_url": "/stream", "scope": "/", "display": "standalone"}).encode(),
        "assets/" + ASSET: b"export {};\n",
        "icons/icon-192.png": b"\x89PNG\r\n\x1a\n",
    }
    for name, data in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return root


def web_toml(state_dir: Path, *, origin: bool = True) -> str:
    """The web mode's keys (C0.7) as the gateway.toml of the state directory `state_dir` holds them: `listen`; the
    fixture bundle, made under the directory's `dist` (`web_bundle`), as `web_root`; and, with `origin`, the two that
    production requires, WEB_ORIGIN as `origin` and no forwarder, with which a file reads in production and in
    development alike. Without `origin` the file is development's alone, whose origin is then its own loopback one."""
    text = f'listen = "loopback"\nweb_root = {json.dumps(str(web_bundle(state_dir / "dist")))}\n'  # JSON is TOML here
    return text + (f'origin = "{WEB_ORIGIN}"\nforwarders = []\n' if origin else "")


def with_config(ctx: Context, **over: object) -> Context:
    """The context `ctx` with `over` applied to its configuration, in place, and returned: `forwarders=(FORWARDER,)`
    for a further proxy in front of hera's nginx, another `origin`, a port."""
    ctx.cfg = dataclasses.replace(ctx.cfg, **over)
    return ctx


def enrol_web(ctx: Context, sig: int = 1, name: str = "Phone Safari", *, confirm: bool = True) -> str:
    """A browser paired with the context `ctx` and confirmed at the terminal, both at the
    context's clock, so that it is active whatever the roster holds (C6.4). Its id. It pairs with the one key whose
    private scalar is `sig`, by a code issued with `name`, the terminal's name for it, naming the context's `origin`
    as the page's and reporting no build. The store takes two `roster` events and two audit records. Without
    `confirm` the terminal has not confirmed it yet: it is `pending`, awaiting the terminal alone, with one event
    and one record, until a test calls `pairing.confirm_pairing` for it."""
    now = ctx.clock.now()
    s = b64url(point_of(sig))
    body = {"code": issue_pair_code(ctx.db, ctx.cfg, now, name=name).code, "name": None, "platform": "web",
            "key_storage": "webcrypto", "roster_guard": "none", "sig_key": s, "roster_key": None,
            "origin": ctx.cfg.origin, "build": None, "rekey": None}
    device = begin_pairing(ctx.db, ctx.cfg, body, "pair:" + s, now)["device_id"]
    if confirm:
        confirm_pairing(ctx.db, device, now)
    return device


def forwarded(client: str) -> dict[str, str]:
    """The `X-Forwarded-For` header as hera's nginx, the one proxy, hands it on for a request of `client`'s that
    sent none of its own: `client`'s address, which is that nginx's peer's, and nothing else."""
    return {"X-Forwarded-For": client}


def fronted(client: str) -> dict[str, str]:
    """The header as hera's nginx hands it on for a request of `client`'s that came through a further proxy in
    front, one that `forwarders` names: the client's address, as that proxy set it, and then the proxy's own,
    FORWARDER, which hera's nginx appended."""
    return {"X-Forwarded-For": f"{client}, {FORWARDER}"}


# The two set-ups of the web mode (C0.7), each as its `forwarders` and the header that a client's request arrives with
# in it: hera's nginx alone, which is production's, and a further proxy in front of it.
SET_UPS = (((), forwarded), ((FORWARDER,), fronted))


PUSH_CONTACT = "mailto:push@example.invalid"  # a `push_contact` for tests: the VAPID `sub` (C7.10)


def a_vapid() -> Vapid:
    """A `Vapid` under a key made at this call and `PUSH_CONTACT`: no test holds a VAPID key that is written down.
    It is not named `test_...`, so that no module that imports it collects it."""
    return Vapid(vapid_key_of(new_vapid_key_text()), PUSH_CONTACT)


async def until(done: Callable[[], object], timeout: float = 5.0, interval: float = 0.01) -> None:
    """Wait, looking every `interval` seconds, until `done()` is true: a TimeoutError once `timeout` seconds have
    passed without it. The one wait that the test modules share, its timeout a parameter (the whole-branch review's
    M64)."""
    async with asyncio.timeout(timeout):
        while not done():
            await asyncio.sleep(interval)


def recording_sites(monkeypatch) -> list[str | None]:
    """Make each listener that the gateway starts (`api.app.start_listeners`) bind 127.0.0.1, whatever address it
    names, and return the list that records, in order, the address each one named: so that a test serves the
    production shape, two addresses, the LAN's and WireGuard's, on a host that holds only the loopback one, each on a
    port of its own when the port is 0 (the coordinator's rulings on Task 39, in 40d, and on M33 of the whole-branch
    review)."""
    named: list[str | None] = []

    class Recorded(web.TCPSite):
        def __init__(self, runner, host=None, port=None, **options):
            named.append(host)
            super().__init__(runner, "127.0.0.1", port, **options)

    monkeypatch.setattr(web, "TCPSite", Recorded)
    return named


def until_sync(done: Callable[[], object], timeout: float = 10.0, interval: float = 0.05) -> None:
    """`until` for a test that waits outside an event loop, on the development fleet's processes: an AssertionError,
    "timed out", once `timeout` seconds have passed without `done()`."""
    deadline = time.monotonic() + timeout
    while not done():
        assert time.monotonic() < deadline, "timed out"
        time.sleep(interval)


# The contracts, whose examples and vectors the tests read where they stand.
CONTRACTS = (Path(__file__).resolve().parents[2] / "docs" / "superpowers" / "specs"
             / "2026-11-07-agent-inbox-contracts.md")
_JSON_BLOCK = re.compile(r"^```json\n(.*?)^```$", re.MULTILINE | re.DOTALL)


def contract_section(section: str) -> str:
    """The text of the contracts' section `### <section> `, by its number: from its heading's own words down to the
    next heading of its level or the one above, so that a test reads what the contracts say where they say it."""
    found = CONTRACTS.read_text(encoding="utf-8").split(f"\n### {section} ")
    assert len(found) == 2, f"the contracts give the heading ### {section} {len(found) - 1} times"
    return re.split(r"^#{2,3} ", found[1], maxsplit=1, flags=re.MULTILINE)[0]


def contract_blocks(section: str) -> list[str]:
    """The fenced `json` blocks of the contracts' section `### <section> ` (`contract_section`), in order, each as
    written; so that a test serves the contracts' own example and copies none."""
    return _JSON_BLOCK.findall(contract_section(section))


def poll(ctx: Context, item_id: str = "qna:2b3b5c56de32", **fields: object) -> dict:
    """C1.7's first example, D1's item, stored in `ctx`'s store under `item_id` with `fields` over it, and returned as
    stored: a blocking, routine poll with option 1 recommended. Its `stream` is the one its state gives it
    (`lifecycle.stream_of`), and the store fills its `seq`, `rev`, `display_digest` and `tag`, the last from the
    context's tag key."""
    item = {**json.loads(contract_blocks("1.7")[0]), "id": item_id, **fields}
    item["stream"] = stream_of(item)
    return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)


def open_ids(ctx: Context) -> list[str]:
    """The ids of the items open in `ctx`'s store (`store.open_items`): in the stream, or out of it while their answer
    is on its way, in the order of their last change (Task 36)."""
    return [item["id"] for item in open_items(ctx.db)]


def approved_copy(cfg: Config | None = None) -> CopyInfo:
    """The router copy approved in the production store (Task 39), or in `cfg`'s when given, `routercopy.current` read
    through a connection that writes nothing and makes nothing beside the store, so that nothing of production's is
    made or changed (the coordinator's ruling on Task 39, in 40d): `immutable=1` while no `inbox.sqlite3-wal` stands
    beside the store, since no writer then holds it open and SQLite gives a store read so no sidecar file, and `mode=ro`
    otherwise (`store.open_ro`), its sidecar files there already. The test is skipped, by a reason that says which,
    while there is no production configuration, no store, a store that cannot be read, or no copy approved in it."""
    if cfg is None:
        try:
            cfg = load_config("prod")
        except (OSError, ValueError) as error:
            pytest.skip(f"no production configuration to read the approved router copy from ({type(error).__name__})")
    path = cfg.store_path
    if not path.exists():
        pytest.skip(f"no production store at {path}")
    try:
        with closing(_reader_making_nothing(path)) as db:
            approved = current(db, cfg)
    except (OSError, ValueError, sqlite3.Error) as error:
        pytest.skip(f"the production store at {path} cannot be read ({type(error).__name__})")
    if approved is None:
        pytest.skip("no router copy is approved in the production store")
    return approved


def _reader_making_nothing(path: Path) -> sqlite3.Connection:
    """A connection to the store at `path` that makes nothing beside it: immutable while it has no `-wal` file, and
    `store.open_ro`'s once its sidecar files are there, as `approved_copy` reads production's."""
    if path.with_name(path.name + "-wal").exists():
        return open_ro(path)
    db = sqlite3.connect(f"file:{quote(str(path))}?immutable=1", uri=True, isolation_level=None)
    db.row_factory = sqlite3.Row
    return db


def dev_config(tmp_path: Path, commit: str | None = None) -> Config:
    """A development configuration whose state directory is `tmp_path`, for the tests on hera's fixture fleet (Tasks 39
    and 40): a gateway.toml, `lan` and `wg` both `127.0.0.1`, whose `conductor_dir` is the real one, production's, or
    the one production takes by default while it has no gateway.toml, whose git objects the router copy is taken from;
    and in its own store `commit`, or with none given the commit John approved in the production store
    (`approved_copy`, which skips a test that has none to take), approved as the terminal approves one
    (`routercopy.approve(..., "terminal", listed_only=False)`), so that `routercopy.current` finds it (the
    coordinator's ruling on Task 39, in 40d). The fixture fleet's tmux directory is kept short enough for its socket
    (`short_tmux_dir`)."""
    if commit is None:
        commit = approved_copy().commit
    tmp_path.mkdir(parents=True, exist_ok=True)
    settings = web_toml(tmp_path, origin=False)
    try:  # a JSON string is a TOML basic string
        settings += f"conductor_dir = {json.dumps(str(load_config('prod').conductor_dir))}\n"
    except OSError:  # no production gateway.toml: the conductor_dir that it would take, the default
        pass
    (tmp_path / "gateway.toml").write_text(settings)
    cfg = load_config("dev", state_dir=tmp_path)
    short_tmux_dir(cfg)
    with closing(open_store(cfg.store_path)) as db:
        approve(db, cfg, commit, "terminal", time.time(), listed_only=False)
    return cfg


def dev_state(tmp_path: Path) -> Config:
    """A development configuration over `tmp_path`, `lan` and `wg` both `127.0.0.1`, with the fixture fleet's files
    written (`fleet.write_fleet`), for the tests that read the fleet as its stand-ins answer from it (Task 12a of the
    dashboard plan): no tmux server, no approved copy and no store."""
    (tmp_path / "gateway.toml").write_text(web_toml(tmp_path, origin=False))
    cfg = load_config("dev", state_dir=tmp_path)
    fleet.write_fleet(cfg)
    return cfg


def stand_in_runner(cfg: Config) -> Callable[..., Awaitable[RunResult]]:
    """An async stand-in for `run_json` whose every call is answered by agent-deck's own stand-in, in this process
    (Task 12b of the dashboard plan): `fake_cli.main(argv[1:])`, with AGENT_INBOX_STATE `cfg`'s state directory and
    the call's `env` added to the environment while it runs, and `stdin` its stdin, an empty one when None. What it
    prints is captured and read as `run_json` reads a program's, JSON or no data, under the exit code it returned, so
    that a call it refuses is exit 2 with nothing printed; what it says on stderr is dropped. The environment and the
    three streams are the process's own again once the call returns. Nothing is awaited in it, so calls made together
    are answered one after another, and `timeout` bounds nothing."""
    async def stand_in(argv: list[str], *, stdin: str | None = None, timeout: float,
                       env: dict[str, str] | None = None) -> RunResult:
        printed = io.StringIO()
        fed = io.TextIOWrapper(io.BytesIO((stdin or "").encode("utf-8")), encoding="utf-8")
        with (mock.patch.dict(os.environ, {**(env or {}), fake_cli.STATE_ENV: str(cfg.state_dir)}),
              mock.patch.object(sys, "stdin", fed), contextlib.redirect_stdout(printed),
              contextlib.redirect_stderr(io.StringIO())):
            code = fake_cli.main(list(argv[1:]))
        stdout = printed.getvalue().encode("utf-8")
        data = None
        with contextlib.suppress(ValueError):
            data = json.loads(stdout)
        return RunResult(code, data, len(stdout), hashlib.sha256(stdout).hexdigest(), False)
    return stand_in


# The variable that names the director's commit that the dialog's end-to-end tests run on, by its full id: R1 and
# R2's, or the director plan's R6 and R8 commit. A test that needs it is skipped while it is unset (`dialog_config`).
DIALOG_COMMIT_ENV = "AGENT_INBOX_DIALOG_COMMIT"


def dialog_config(tmp_path: Path) -> tuple[Config, copycaps.Capabilities]:
    """A development configuration over `tmp_path` whose store approves the director's commit that
    AGENT_INBOX_DIALOG_COMMIT names (`dev_config`), with the fixture fleet up (`fleet.up`), and the capabilities of that
    copy (C8.9) as the store keeps them once they are read again with the fleet up (`copycaps.refresh`, `copycaps.of`):
    `dev_config`'s approval ran the launcher before `<state>/tmux` was there, which in development runs nothing and
    records NONE (Task 2). The test is skipped while the variable is unset. The fleet is brought down again when
    anything here fails; once this returns, the caller brings it down (`fleet.down`) in its own `finally`."""
    commit = os.environ.get(DIALOG_COMMIT_ENV)
    if not commit:
        pytest.skip(f"{DIALOG_COMMIT_ENV} names no director commit for the dialog paths")
    cfg = dev_config(tmp_path, commit=commit)
    try:
        fleet.up(cfg)
        ctx = build_context(cfg)
        try:
            run(copycaps.refresh(ctx))
            caps = copycaps.of(ctx.db)
        finally:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning
    except BaseException:
        fleet.down(cfg)
        raise
    return cfg, caps


def copy_imports_outside_it(repo: Path, commit: str) -> list[tuple[str, str]]:
    """Each import of the router copy's files at `commit` that the copy cannot serve: (the copied file, the module),
    in the order of the copy's files, for every `import X` and `from X import` anywhere in a file of the copy whose
    `X`, by its first name, is a module of the director's at that commit, `director/X.py` or a directory
    `director/X`, and is not itself among the copy's files, the six and each optional one the commit holds
    (`routercopy.COPY_FILES`, `OPTIONAL_COPY_FILES`). The launcher puts the copy's `director/` first on `sys.path`
    and nothing else of the director's (C8.7), so each such import ends the copy at its first line, as
    `import heartbeat_wake` did at 041c845. Everything is read from `repo`'s git objects, by `git ls-tree` and
    `git show` alone, and nothing of its working tree; a relative import names no module of the directory, which is
    no package, and a module named only in a string, as `importlib.import_module` takes one, is not read."""
    def git(*args: str) -> bytes:
        done = run_git(repo, *args)
        assert done.returncode == 0, f"git {args[0]} failed at {commit}: {done.stderr.decode(errors='replace')}"
        return done.stdout

    files, modules = set(), set()  # the director's files, and its modules by the name an import takes
    for line in git("ls-tree", commit, "director/").decode().splitlines():  # <mode> <type> <id>\t<path>
        entry, path = line.split("\t", 1)
        name = path.removeprefix("director/")
        if entry.split()[1] == "tree":
            modules.add(name)
        elif name.endswith(".py"):
            files.add(name)
            modules.add(name.removesuffix(".py"))
    copied = [name for name in routercopy.COPY_FILES + routercopy.OPTIONAL_COPY_FILES if name in files]
    held = {name.removesuffix(".py") for name in copied}
    outside = []
    for name in copied:
        with warnings.catch_warnings():  # the director's source may warn, of an escape say, which -W error raises
            warnings.simplefilter("ignore")
            tree = ast.parse(git("show", f"{commit}:director/{name}"), filename=name)
        named = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                named += [alias.name.split(".")[0] for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                named.append(node.module.split(".")[0])
        outside += [(name, module) for module in dict.fromkeys(named) if module in modules and module not in held]
    return outside


def nothing_posted(cfg: Config) -> None:
    """Assert that the fixture fleet's director stores hold nothing bound for Discord: no row of the router store's
    `messages`, which the copy writes for each question it publishes there; no row of the discussion store's `posts`,
    its queue of what it posts; and no discussion with a thread. It holds for a fleet whose discussions are threads'
    without a thread, as `dev-fleet bind` with no flag leaves one: the copy posts nothing for such a discussion, by
    its own rules, and a copy that began to post from `dev-scan` or `dev-tick` would leave one of these. It does not
    hold once a discussion has a main-channel surface (`dev-fleet bind --channel`): that discussion's posts are the
    stand-in's, which the launcher answers for Discord under every development subcommand (C8.7), and the check
    for them is `only_the_stand_in_posted`."""
    director = data_dir(cfg)
    with closing(open_ro(director / "discord-qna.sqlite3")) as db:
        assert db.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0, "the copy published a question"
    with closing(open_ro(director / "direct-threads.sqlite3")) as db:
        assert db.execute("SELECT COUNT(*) FROM posts").fetchone()[0] == 0, "the copy queued a post"
        assert db.execute("SELECT COUNT(*) FROM discussions WHERE thread IS NOT NULL").fetchone()[0] == 0, (
            "a discussion has a thread")


def only_the_stand_in_posted(cfg: Config) -> None:
    """Assert that everything the fixture fleet's director stores hold as posted went to the launcher's stand-in for
    Discord (C8.7), for a fleet with a main-channel discussion, where `nothing_posted` cannot hold: no row of the
    router store's `messages`; every row of the discussion store's `posts` in the stand-in's channel, `100`
    (`launcher.STAND_IN_SETTINGS`), `done`, under a message id of digits, as the stand-in answers a post; and no
    discussion with a thread, which the stand-in makes none of. A failure names the keys of the posts that are not
    so, and nothing of their text."""
    director = data_dir(cfg)
    with closing(open_ro(director / "discord-qna.sqlite3")) as db:
        assert db.execute("SELECT COUNT(*) FROM messages").fetchone()[0] == 0, "the copy published a question"
    with closing(open_ro(director / "direct-threads.sqlite3")) as db:
        strays = [row["key"] for row in db.execute("SELECT key, channel, state, message FROM posts")
                  if not (row["channel"] == STAND_IN_SETTINGS["channel_id"] and row["state"] == "done"
                          and isinstance(row["message"], str) and re.fullmatch(r"[0-9]+", row["message"]))]
        assert not strays, f"a post is not the stand-in's, done in its channel under an id of digits: {strays}"
        assert db.execute("SELECT COUNT(*) FROM discussions WHERE thread IS NOT NULL").fetchone()[0] == 0, (
            "a discussion has a thread")


# The receipts of a write still on its way: an answer's `held` and `sending`, a chat message's `in_hold` and `sending`.
ON_ITS_WAY = ("held", "in_hold", "sending")
SETTLED_POLL_S = 0.05


async def settled(ctx: Context, device_id: str, write_id: str, *, timeout_s: float = 30) -> dict:
    """The receipt of `device_id`'s write `write_id`, an answer or a chat message, as its row of `answers` keeps it,
    once it has left its hold and `sending` (ON_ITS_WAY), read from the store every SETTLED_POLL_S (the coordinator's
    ruling on Task 40, in 40d): a hold of 0 applies on its own tick, and its applier's call of R1, R2 or agent-deck on
    a task of the hold manager's, which a test's `holds.tick` does not await. A TimeoutError once `timeout_s` seconds
    have passed without it."""
    async with asyncio.timeout(timeout_s):
        while True:
            row = ctx.db.execute("SELECT receipt FROM answers WHERE device_id = ? AND answer_id = ?",
                                 (device_id, write_id)).fetchone()
            receipt = None if row is None else json.loads(row["receipt"])
            if receipt is not None and receipt["state"] not in ON_ITS_WAY:
                return receipt
            await asyncio.sleep(SETTLED_POLL_S)


# The bytes of a unix socket's path that macOS takes: its sockaddr_un holds 104, the NUL among them (Linux's 108).
SOCKET_PATH_MAX = 103


def short_tmux_dir(cfg: Config) -> None:
    """Make the fixture fleet's tmux directory, `<state>/tmux`, a link to a new private directory with a short path,
    when the server's socket under it would be longer than a socket's path may be: tmux takes the real path of its
    TMUX_TMPDIR, then `tmux-<uid>/default`, and pytest's tmp_path on hera makes that 129 bytes, which tmux refuses as
    too long. The calls still name `<state>/tmux`, which tmux follows. The directory goes when the interpreter exits."""
    socket = os.path.join(os.path.realpath(cfg.tmux_tmpdir), f"tmux-{os.getuid()}", "default")
    if len(os.fsencode(socket)) <= SOCKET_PATH_MAX:
        return
    short = tempfile.mkdtemp(prefix="aif-")  # mode 0700
    atexit.register(shutil.rmtree, short, ignore_errors=True)
    cfg.tmux_tmpdir.symlink_to(short, target_is_directory=True)


# The SHA-256 of the notifier's test secret, H1's (C12), as `ha_secret_sha256` holds it: the secret itself is no part
# of a configuration.
HA_SECRET_SHA256 = "fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5"

# Two sessions of tests/fixtures/catalog_list.json, neither with a viewer: `ares-pipeline`, D1's asker, and the
# steward's conductor session.
ARES = "0a1b2c3d-1794000000"
NIX = "5e6f7a8b-1794003600"


def ha_ctx(tmp_path: Path, env: str = "dev", **over: object) -> tuple[Context, list[dict]]:
    """A context whose notifier is on, and the list its posts are recorded in: `make_ctx` in `env` with the fixture
    fleet; an enrolled iPhone (`enrol`); a configuration whose `ha` names it, with the test secret's hash, a webhook
    over plain http and `over` applied; the store's `ha_on_since` a second before CTX_NOW and its `ha_on_device` the
    iPhone that the configuration names, so that the notifier was on, with that iPhone, before anything the test
    stores; and `ctx.notifier`, a Notifier whose `post` appends each body it is given,
    decoded, to the list and accepts it. Nothing is posted anywhere: a test that wants a failure gives
    `ctx.notifier.ha.post` a coroutine of its own.

    In development `<tmp_path>/tmux` is made, a plain directory, since `launch.call_launcher` runs nothing in
    development while it is absent, and a test's fake launcher would then never be called; no tmux server is started
    there, the context's runner being `fake_runner`'s. A test on `ha_ctx` never calls `copycaps.refresh` and reads no
    transcript, the two launcher calls that take `run_json` itself: one that needs the copy's capabilities sets them
    (`set_capabilities`)."""
    ctx = make_ctx(tmp_path, env, with_fixture_fleet=True)
    ha = HaConfig(host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id="devuser", watch_id="dev-watch",
                  iphone=enrol(ctx), webhook_pin=None, webhook_http=True)
    ctx.cfg = dataclasses.replace(ctx.cfg, ha=dataclasses.replace(ha, **over))
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_since", repr(CTX_NOW - 1))
        meta_set(ctx.db, "ha_on_device", ctx.cfg.ha.iphone)
    posts: list[dict] = []
    ctx.notifier = Notifier(ctx, parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32),
                            post=accept_into(posts))
    if ctx.cfg.tmux_tmpdir is not None:
        ctx.cfg.tmux_tmpdir.mkdir()
    return ctx, posts


# The browsers of `push_ctx`, each the scalar of its one key and the name the terminal gave it; the phone, which is
# Home Assistant's device there and no browser of the list, pairs with the scalar 7.
PUSH_BROWSERS = ((1, "Mac Safari"), (4, "iPad Safari"), (5, "Mac Chrome"), (6, "Mac Firefox"))


def push_ctx(tmp_path: Path, *, ha: bool = False, browsers: int = 1) -> tuple[Context, list[dict], list[str]]:
    """A context whose notifier has the push carrier, the list that Home Assistant's posts are recorded in, and the
    ids of its subscribed browsers in the order made: a development context in the web mode with the fixture fleet
    (`make_ctx`); `ctx.vapid`, a VAPID key made here (`a_vapid`); and `browsers` web devices, the
    first of PUSH_BROWSERS (`enrol_web`), each subscribed with a subscription of the fleet's fake push service
    (`fakepush.new_subscription`, `push.subscribe`), each a microsecond after the one before, which no timestamp
    shows, so that the order made is the order of age, the order in which the push sender takes its devices.

    With `ha`, one more web device, the phone's, which is not subscribed, and a configuration whose `ha` names it,
    as `ha_ctx` makes one, with a webhook; without, no configuration for Home Assistant and no webhook. The store's
    `ha_on_since` is a second before CTX_NOW and its `ha_on_device` the phone, or the word `push` without one, so
    that the notifier was on, with those carriers, before anything the test stores.

    `ctx.notifier` is a Notifier whose post to Home Assistant appends each body it is given, decoded, to the list and
    accepts it, as `ha_ctx`'s does, and whose push sender posts to the fleet's fake with no socket (`fakepush.poster`),
    at the context's clock: the fake opens each message with its subscription's keys and records it (`pushes`), and
    a test makes it answer otherwise with `fakepush.answer_with`. No real push service is ever called."""
    if not 0 <= browsers <= len(PUSH_BROWSERS):
        raise ValueError(f"push_ctx has {len(PUSH_BROWSERS)} browsers at most")
    ctx = make_ctx(tmp_path, "dev", with_fixture_fleet=True)
    ctx.vapid = a_vapid()
    devices = []
    for n, (scalar, name) in enumerate(PUSH_BROWSERS[:browsers]):
        devices.append(enrol_web(ctx, scalar, name))
        made = fakepush.new_subscription(ctx.cfg)
        push.subscribe(ctx.db, devices[-1], usable(made["endpoint"], ctx.cfg.env), unb64u(made["p256dh"]),
                       unb64u(made["auth"]), ctx.clock.now() + n * 1e-6)
    hook, on_with = None, "push"
    if ha:
        on_with = enrol_web(ctx, 7, "The phone")
        ctx.cfg = dataclasses.replace(ctx.cfg, ha=HaConfig(
            host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id="devuser", watch_id="dev-watch", iphone=on_with,
            webhook_pin=None, webhook_http=True))
        hook = parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32)
    with txn(ctx.db):
        meta_set(ctx.db, "ha_on_since", repr(CTX_NOW - 1))
        meta_set(ctx.db, "ha_on_device", on_with)
    posts: list[dict] = []
    sender = push.PushSender(ctx, ctx.vapid, post=fakepush.poster(ctx.cfg, ctx.clock))
    ctx.notifier = Notifier(ctx, hook, post=accept_into(posts), push=sender)
    return ctx, posts, devices


def pushes(ctx: Context) -> list[tuple[str | None, dict]]:
    """Each call that the fleet's fake push service answered 201 (`fakepush.calls`), oldest first, as the device it
    went to and its payload in the clear. The device is the one whose subscription's endpoint ends in the call's
    token, which is the fake's own; None for a call to a subscription that the store holds no more."""
    devices = {row["endpoint"].rpartition("/")[2]: row["device_id"]
               for row in ctx.db.execute("SELECT device_id, endpoint FROM push_subscriptions")}
    return [(devices.get(call["token"]), call["payload"]) for call in fakepush.calls(ctx.cfg) if call["status"] == 201]


def ha_step(ctx: Context, dt: float = 0) -> None:
    """Move `ctx`'s clock on by `dt` seconds and run one step of its notifier at that time: nothing else moves it."""
    ctx.clock.t += dt
    run(ctx.notifier.step())


def ha_due(ctx: Context) -> None:
    """Two steps of `ctx`'s notifier, 20 s apart: what the first saw arrive falls due at the second."""
    ha_step(ctx)
    ha_step(ctx, 20)


def ha_due_as_before(ctx: Context) -> None:
    """`ha_due` as a gateway did it before John's word of 2026-12-03, with the notifier's rule that nothing of a
    conductor's or a steward's notifies switched off for these two steps (`lifecycle.unlisted`, as `notify.policy`
    reads it since CC-248): so that the card of a steward's question stands, as one posted before that word still does
    on the phone. What is answered from such a card goes as it always did, and that path is what a test wants of it."""
    from agent_inbox.notify import policy
    kept = policy.unlisted
    policy.unlisted = lambda item: False
    try:
        ha_due(ctx)
    finally:
        policy.unlisted = kept


def ha_burst(ctx: Context, n: int, session: str = ARES, start: int = 0) -> list[dict]:
    """`n` polls of `session` stored at once (`poll`), `qna:` and the 12 hex digits of `start + i`, as stored."""
    asker = {**json.loads(contract_blocks("1.7")[0])["asker"], "session_id": session}
    return [poll(ctx, item_id=f"qna:{start + i:012x}", asker=asker) for i in range(n)]


def blocking_chat(ctx: Context, session: str = ARES, route: str = "conductor", binding: str | None = None,
                  asker: dict | None = None) -> dict:
    """The chat of `session`, a session of the fixture catalog, stored blocking and returned as stored: the item that
    `shape.chats.shape_session_chat` makes of the catalog's row for it, on hera, by `route` with `binding`, its
    `since` the clock's time, its `blocking.value` true, which nothing of phase 2C sets on a chat (C7.8), and its
    `stream` the one its state gives it. Its id is `chat:<session>` and it has its `chat` block. It is given an ask,
    the agent's line that John is to answer, which the shaper leaves None for a chat with no message yet: a card's
    body is the item's ask, and a chat with none does not fit and takes Later and Open alone, where this one's card
    carries Later, Reply, Done for now and Open (C7.2). `asker` goes over its asker: the fixture catalog's second
    session of hera's own is the steward's, whose chat notifies of nothing (`lifecycle.said`), so a test that wants
    a second chat with a card stores it with `{"conductor": None}`, as an ordinary session's."""
    item = shape_session_chat(session, ctx.catalog.session(session), host="hera", route=route, binding=binding,
                              positron_hosts=ctx.cfg.positron_hosts)
    item["asker"].update(asker or {})
    item["ask"] = "Which of the two shall I take?"
    item["since"] = ts(ctx.clock.now())
    item["blocking"] = {**item["blocking"], "value": True}
    item["stream"] = stream_of(item)
    return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)


def ha_answer(state: str, text: str | None = None, **over: object) -> dict:
    """An item's `answer` (C1.2) as an answer from a notification leaves it (C7.3): a new UUID as its `answer_id`,
    `by` `ha` with no device, from the iPhone, the choice `1`, given at CTX_NOW, and its receipt in `state` with
    `text`, stamped CTX_NOW; `over` applied over it."""
    return {"answer_id": new_uuid(), "by": "ha", "device_id": None, "via": "iphone", "path": "notification",
            "choice": "1", "condition": None, "text": None, "given_at": ts(CTX_NOW), "hold_id": None, "due_at": None,
            "receipt": new_receipt(state, None, text, CTX_NOW), "decision": None, **over}


def _ha_row(ctx: Context, write_id: str, op: str, target: str, choice: str, receipt: dict, payload: dict) -> None:
    """In the caller's transaction: the row of `answers` that the intake keeps for a write from a notification
    (C7.7), under the pseudo device and `write_id`, made at the clock's time: no hold and no signature, and in its
    payload the via, a stand-in for the nonce's hash and the user id, with `payload` over them."""
    stand_in = "0" * 64
    kept = {"via": "iphone", "nonce_sha256": stand_in, "ha_user_id": ctx.cfg.ha.user_id, **payload}
    ctx.db.execute("INSERT INTO answers (device_id, answer_id, op, target, binding_sha256, hold_id, state, receipt, "
                   "payload, signature, created_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL, ?)",
                   (HA_DEVICE, write_id, op, target, binding_sha256(HA_DEVICE, target, choice, stand_in),
                    receipt["state"], json.dumps(receipt, ensure_ascii=False), json.dumps(kept), ctx.clock.now()))


def ha_answer_row(ctx: Context, item: dict, state: str, text: str | None = None) -> str:
    """An answer from a notification to `item` whose receipt is in `state` with `text`, at the clock's time, kept as
    the intake and the executors leave one: `ha_answer` as the answer of the item as the store now holds it, and its
    row of `answers` (`ha`, its id), op `answer`, with the same receipt. The item's state is left as it is. Returns
    the answer's id."""
    now = ctx.clock.now()
    answer = ha_answer(state, text, given_at=ts(now), receipt=new_receipt(state, None, text, now))
    with txn(ctx.db):
        put_item(ctx.db, {**get_item(ctx.db, item["id"]), "answer": answer}, now, ctx.tag_key)
        _ha_row(ctx, answer["answer_id"], "answer", item["id"], answer["choice"], answer["receipt"],
                {"choice": answer["choice"], "given_at": answer["given_at"], "path": answer["path"]})
    return answer["answer_id"]


def ha_reply_row(ctx: Context, chat: dict, state: str, line: str | None = None) -> str:
    """A reply from a notification in `chat` whose delivery is in `state` with `line`, at the clock's time, kept as
    the intake and the chat's route leave one: John's message, `via` `ha` with no device, under a new UUID, and its
    row of `answers` (`ha`, that id), op `message`, its target the chat. The chat is left as it is. Returns the
    message's id."""
    now = ctx.clock.now()
    message_id = new_uuid()
    message = {**blank_message(chat["id"], message_id, "john", ts(now)), "via": "ha", "text": "do the second one",
               "binding": chat["chat"]["binding"], "delivery": delivery(state, line)}
    with txn(ctx.db):
        put_message(ctx.db, message, now, turn_key(f"app:ha:iphone:{message_id}"), chat["positron"])
        _ha_row(ctx, message_id, "message", chat["id"], "reply", new_receipt(state, None, line, now),
                {"route": chat["chat"]["route"]})
    return message_id


# The dashboard (Task 8): the collector's feed, and C3.7's first example as a fleet (the contracts' own examples
# are read by `contract_blocks`, above).


def feed(ctx: Context, state: StateView | None = None) -> None:
    """Feed `ctx.fleet` as a tick of the engine would: a Snapshot at the clock's time whose stewards' files are
    `ctx.sources.stewards()` read now, whose scanner state is `state`, and whose sessions and hosts are the
    catalog's; the director's stores read and holding nothing."""
    ctx.fleet.feed(Snapshot(ctx.clock.now(), [], "ok", ([], []), state, False, run(ctx.sources.stewards()),
                            ctx.catalog.sessions(), ctx.catalog.hosts()))


def session_item(ctx: Context, item_id: str, kind: str, source: str, session_id: str, since: str, *,
                 stream: str | None = None, state: str = "open", native_kind: str | None = None) -> dict:
    """Store an item that the session `session_id` asked at `since`, at the clock's time: in the run `stream` of the
    unread stream, or out of it in `state`; `native_kind` is a page's kind, as the scanner paged it."""
    item = blank_item(item_id, kind, source)
    item.update(since=since, ask="Ship the build?", stream=stream, state=state)
    item["asker"]["session_id"] = session_id
    item["blocking"]["value"] = stream == "blocking"
    item["native"]["kind"] = native_kind
    return put_item(ctx.db, item, ctx.clock.now(), ctx.tag_key)


# C3.7's sessions, in its first example's order: four on hera, the director's and a steward's among them, one on
# andoria-08 and one on clio. The first, the second and the fourth are also `fixtures/catalog_list.json`'s three,
# and the first and the fourth are ARES and NIX above.
POSITRON, DIRECTOR = "9b8a7c6d-1794005000", "3c4d5e6f-1794001200"
LEDGER, PI = "7f6e5d4c-1794002400", "1a2b3c4d-1794000600"

# `agent-mail channels` as it prints the example's two topics, with no name given (C3.7).
CHANNELS_TEXT = (
    "agent-mail: 2 channel(s)\n"
    "+fleet: Fleet-wide notices; every host reads them; 3 post(s) in 7 days; last post 20261111T170244Z; "
    "subscribers listed: none\n"
    "+nix-config: nix-config changes, pins and host rollouts; 12 post(s) in 7 days; last post 20261112T184803Z; "
    "subscribers listed: ares-1, nix-1, nix-steward\n"
    "known sessions (approximate; member records are written by peers): none\n"
    "bound name none; host hera; watch backend poll; mailbox on NFS: no (apfs)\n")
_EXAMPLE_PURPOSE = ("Keep nix-config's pins and host rollouts agreed across the fleet (John, in this pane, "
                    "20261102T180000Z)")


def _listed(session_id: str, title: str, tool: str, group: str, status: str, active: str, **more: object) -> dict:
    """A row as agent-deck lists a session, last active at `active` on 2026-11-12, with `more` of its keys."""
    return {"id": session_id, "title": title, "tool": tool, "group": group, "status": status,
            "last_activity_at": f"2026-11-12T{active}Z", "viewers": [], **more}


def example_fleet(tmp_path: Path) -> SimpleNamespace:
    """A fixture-fleet context whose collector serves C3.7's first example (ruling 22 of phase 2B), every value of it
    made by the readers themselves from what agent-deck, the steward, the store and agent-mail would give:

    - `.ctx`, the context, its clock at 2026-11-12T22:20:05Z. Its catalog has read hera's listing (four sessions and
      two archived), andoria-08's and clio's, clio once and then failing, and `conductor status` at 22:19:50Z; its
      hosts' states are set as the example's. Its steward's STATUS and purpose are the example's, fed to the
      collector at 22:20:01Z. Its store holds ARES's poll and the steward's question in the blocking run, and the
      director's and the steward's chats out of the stream. Its mail reader has read `doctor` at 22:17:00Z and
      `channels` at 22:19:31Z.
    - `.deck`, the dict of the catalog's agent-deck replies, by call: `("list",)`, `("remote", "list")`,
      `("remote", "sessions", <name>)` and `("conductor", "status")`. A test changes a reply and reads it again.
    - `.mail`, the dict of the mail reader's agent-mail replies, by call: `channels` and `doctor`."""
    ctx = make_ctx(tmp_path, with_fixture_fleet=True)

    def at(stamp: str) -> float:
        """The clock stood at `stamp` of 2026-11-12, its monotonic reading where it was."""
        ctx.clock.t = parse_ts(f"2026-11-12T{stamp}.000Z")
        return ctx.clock.t

    deck = {
        ("list",): [
            _listed(ARES, "ares-pipeline", "claude", "my-sessions", "waiting", "22:08:10",
                    substate="idle-at-empty-prompt"),
            _listed(POSITRON, "positron-eval-harness", "claude", "Positron", "running", "22:19:58",
                    substate="running"),
            _listed(DIRECTOR, "conductor-director", "codex", "conductor", "idle", "22:19:24",
                    conductor_name="director"),
            _listed(NIX, "conductor-nix-steward", "claude", "conductor", "waiting", "22:11:02",
                    conductor_name="nix-steward"),
            _listed("aaaaaaa1-1794000001", "ares-archive", "claude", "my-sessions", "stopped", "09:00:00",
                    archived=True),
            _listed("aaaaaaa2-1794000002", "nix-archive", "claude", "my-sessions", "stopped", "09:30:00",
                    archived=True)],
        ("remote", "list"): [{"name": "andoria-08"}, {"name": "clio"}],
        ("remote", "sessions", "andoria-08"): {"sessions": [
            _listed(LEDGER, "ledger-semantics", "claude", "my-sessions", "running", "22:19:01",
                    substate="background-work", substate_detail="workflow ledger-check 3/5 · 6m12s")], "errors": []},
        ("remote", "sessions", "clio"): {"sessions": [
            _listed(PI, "pi-translate", "pi", "my-sessions", "waiting", "20:05:40")], "errors": []},
        ("conductor", "status"): {"enabled": True, "conductors": [{"name": "director"}, {"name": "nix-steward"}]}}
    catalog = Catalog(ctx.cfg, ctx.clock, run=fake_runner(deck, []))
    run(catalog.refresh_local())
    run(catalog.refresh_remotes())
    # clio's listing fails from here on, so that a later round fails as its last did
    deck[("remote", "sessions", "clio")] = {"sessions": [], "errors": [{"name": "clio", "error": "ssh: timed out"}]}
    at("22:19:50")
    run(catalog.refresh_conductors())
    catalog.set_hosts({"hera": HostState(True, at("16:00:01"), at("22:20:01")),
                       "andoria-08": HostState(True, at("16:00:03"), at("22:19:12")),
                       "clio": HostState(False, at("20:14:00"), at("20:13:02"))})
    ctx.catalog = catalog
    ctx.sources = fixture_sources(ctx)

    steward = ctx.cfg.conductor_dir / "nix-steward"
    (steward / "STATUS").write_text(
        "20261112T221100Z tick=15 open=6 active=2 waiting-john=1 last-post=20261112T220012Z doorbell=ok\n")
    topic = (steward / "TOPIC.md").read_text(encoding="utf-8").split("\n")
    topic[topic.index("## Purpose") + 1] = _EXAMPLE_PURPOSE
    (steward / "TOPIC.md").write_text("\n".join(topic), encoding="utf-8")
    at("22:20:01")
    feed(ctx)

    session_item(ctx, "qna:2b3b5c56de32", "poll", "menu", ARES, "2026-11-12T22:08:10.000Z", stream="blocking")
    session_item(ctx, "stq:nix-steward:nix-4", "poll", "steward", NIX, "2026-11-12T22:10:40.000Z", stream="blocking")
    session_item(ctx, f"chat:{DIRECTOR}", "chat", "conductor", DIRECTOR, "2026-11-12T21:00:00.000Z")
    session_item(ctx, f"chat:{NIX}", "chat", "conductor", NIX, "2026-11-12T21:30:00.000Z")

    mail = {"doctor": "agent-mail doctor: 0 finding(s)\npaused: no\n", "channels": CHANNELS_TEXT}
    ctx.run_text = fake_text_runner(mail, [])
    at("22:17:00")
    run(ctx.fleet.mail.refresh_doctor())
    at("22:19:31")
    run(ctx.fleet.mail.refresh_channels())
    at("22:20:05")
    return SimpleNamespace(ctx=ctx, deck=deck, mail=mail)


def record_file(steward_dir: Path, record: dict, *, age_s: float = 0, now: float = CTX_NOW) -> Path:
    """A steward's question record (C8.11) written as its steward would leave it: `questions/<q>.json` under
    `steward_dir`, `json.dumps(record)`, its mtime set to `now - age_s` with `os.utime`, never waited for. The path."""
    path = steward_dir / "questions" / f"{record['q']}.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(record), encoding="utf-8")
    os.utime(path, (now - age_s, now - age_s))
    return path


# Phase 2D's declared questions (C8.12): `tools/inbox-declare` in this checkout, which only the development fleet and
# the tests load, as the fleet loads it (`fleet._inbox_declare`).
def declare(spool: Path, argv: list[str], *, tmux_session: str = "agentdeck_ares-pipeline_0a1b2c3d",
            now: float = CTX_NOW) -> dict:
    """A declaration made by the tool's own code and written into `spool` as the tool writes one (C8.12): the record
    that `build_record(argv, tmux_session, now)` makes, with a new id, which `write_record` leaves as `<id>.json`
    there, making the spool when it is missing. `tmux_session` is ARES's in the fixture catalog, and `now` the
    record's `at`. The record is returned. A malformed record is written by its test as bytes, never by this."""
    tool = fleet._inbox_declare()
    record = tool.build_record(argv, tmux_session, now)
    tool.write_record(record, spool)
    return record


# Phase 2E's handover (C8.7): the launcher stands Discord in for its development subcommands. A test that runs one
# against a copy that holds `notify_discord.py` runs it under a HOME of its own, whose settings file is a canary, and
# under a recorder that writes what the launcher's process opened and which sockets it tried.

def fake_home(tmp_path: Path) -> tuple[Path, Path]:
    """A HOME under `tmp_path` and the canary in it, `(home, canary)`: a Discord settings file where the copy's
    `notify_discord` looks for John's, `~/.config/agent-deck/config.toml`, so that a stand-in that failed could open
    the canary alone, and a recorder would name it."""
    home = tmp_path / "home"
    canary = home / ".config" / "agent-deck" / "config.toml"
    canary.parent.mkdir(parents=True)
    canary.write_text('[conductor.discord]\nchannel_id = "999"\nuser_id = "998"\nbot_token = "canary"\n')
    return home, canary


# A program for `python -I -B -c`: `<log> <script> <the script's arguments>`. It appends to `<log>` one JSON line,
# `[event, str(args[0]) if args else None]`, for each `open` audit event and each event of the `socket` module, then
# runs `<script>` as `__main__` with its arguments. Its hook is added first, so it sees an event before a hook of the
# script's own refuses it. The hook keeps the log and `json.dumps` as its own defaults, and writes nothing once the
# log is closed, so that it raises nothing while the interpreter ends.
RECORDER = textwrap.dedent("""\
    import json, runpy, sys
    log = open(sys.argv[1], "a", buffering=1)
    def record(event, args, log=log, dumps=json.dumps):
        if (event == "open" or event.startswith("socket.")) and not log.closed:
            log.write(dumps([event, str(args[0]) if args else None]) + "\\n")
    sys.addaudithook(record)
    sys.argv = sys.argv[2:]
    runpy.run_path(sys.argv[0], run_name="__main__")
    """)


def recorded(python: Path | str, code: Path, data: Path, sub: str, payload: dict | None, home: Path,
             env: dict | None = None) -> tuple[subprocess.CompletedProcess, list[list]]:
    """The launcher's `sub` run by `python` under RECORDER, from the copy at `code` on `data`, with `payload` as JSON
    on its stdin (an empty stdin when None) and HOME at `home`, over `env`, else over this process's environment: the
    finished process, and the events the recorder wrote, each `[event, first argument as a text or None]`. It adds
    nothing but HOME: a caller that runs a real copy gives, as `env`, the development gateway's whole launch
    environment, `development_env(cfg)` and the development PATH as `launch.call_launcher` makes it, so that the
    copy's `agent-deck` is the fleet's stand-in; a stub copy that calls no `agent-deck` takes the test's own. The
    log is kept in a directory of its own beside `home`, gone when this returns."""
    with tempfile.TemporaryDirectory(dir=home.parent) as scratch:
        log = Path(scratch) / "events.jsonl"
        out = subprocess.run([str(python), "-I", "-B", "-c", RECORDER, str(log), str(LAUNCHER), "--code", str(code),
                              "--data", str(data), sub], input="" if payload is None else json.dumps(payload),
                             capture_output=True, text=True, timeout=60,
                             env={**(os.environ if env is None else env), "HOME": str(home)})
        events = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
    return out, events


def kept_as(receipt: dict, why: str, n: int | None = None) -> tuple:
    """Checks that `receipt` is that of an answer of John's that was not delivered for `why` (C8.21; J90): kept for
    another try, `retrying`, or, for a cause that no waiting mends, its tries ended, `undelivered`; its code the
    cause and its text the cause's line, `n` the row that the line names. Returns the state, the stream and the
    reason's code that the answer's item then has: out of the stream either way, never back to be answered again."""
    from agent_inbox.redelivery import reason_of
    from agent_inbox.vocab import NOT_DELIVERED_FINAL
    reason = reason_of(why, n)
    assert receipt["code"] == why, receipt
    if why in NOT_DELIVERED_FINAL:
        assert (receipt["state"], receipt["text"]) == ("undelivered", f"Not delivered: {reason}"), receipt
        return "undelivered", None, "not_delivered"
    assert receipt["state"] == "retrying" and receipt["text"].startswith("Answered ") \
        and receipt["text"].endswith(f", not delivered yet: {reason}; trying again"), receipt
    return "delivering", None, None


# What many test modules read in the same way.

def events(caplog) -> list[dict]:
    """What the gateway logged, each line's JSON."""
    return [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]


def records(ctx: Context, op: str) -> list[dict]:
    """The bodies of the audit's records of `op`, oldest first."""
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]


def argvs(pane) -> list:
    """The argv of each command that reached the scripted pane `pane`, in order."""
    return [argv for argv, _ in pane.calls]


def stands(form: dict) -> dict:
    """Where the Form `form` stands (C1.2): its `step`, its `steps` and its `review`. What it says of all its
    questions at once, `questions` (C8.30), is left out: `tests/test_form_whole.py` holds that."""
    return {key: form[key] for key in ("step", "steps", "review")}


def typed(pane) -> list:
    """What was typed into the scripted pane `pane` as text, each piece, in order."""
    return [key[1] for key in pane.keys if isinstance(key, tuple)]


def accept_into(posts: list) -> Callable[[bytes], Awaitable[None]]:
    """A `post` that records each body it is given, decoded, in `posts` and accepts it."""
    async def accept(body):
        posts.append(json.loads(body))

    return accept


async def cut_off(task: asyncio.Task) -> None:
    """Cancel `task`, as a shutdown would, and wait for it."""
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task


def free_port() -> int:
    """A port of 127.0.0.1 that nothing held a moment ago."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]
