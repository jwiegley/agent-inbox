"""The launcher (C8.7; design §12.1): runs the approved copy of the director's modules against the live director's data.

    <conductor>/venv/bin/python3 -I -B launcher.py --code <copy>/director --data <conductor>/director <subcommand>

It runs under the conductor venv's interpreter in isolated mode, so it imports only the standard library and the
copy's modules. `--code` goes first on `sys.path`, so `monitor_sessions`, `discord_qna` and `direct_threads`, and
J7's `command_judge` where the copy holds it, are the copy's own. C8.7's data constants are then pointed into
`--data`, and every `ROOT` and `CWD` stays at the copy, where the modules find the code they read beside themselves
(`thread_transcript.py`, `pi_goal_context.py`). No bytecode is written, by `-B` and again by
`sys.dont_write_bytecode` before the copy is imported, so `--code` keeps only the copy's files: the gateway counts
anything else there as drift (`routercopy.verify`), since CPython would import a cached `.pyc` there in place of the
source the gateway checked.

Subcommands, each with at most one JSON object on stdin and one on stdout:
- `router`: R1, `discord_qna.main()`.
- `discussion-submit`: R2, `direct_threads.submit_main()`; from a copy whose `direct_threads` has no `submit_main`, one
  approved before R2 landed, exit COPY_LACKS_R2 with nothing on stdout and stdin unread, which the discussion executor
  reads as such a copy (the residual round's ruling on F1's runtime diagnostics).
- `transcript`: stdin `{"identity", "request"}`; `direct_threads.transcript(identity, request)`, or a held result with
  the first 300 characters of the reason when it raises ValueError.
- `identity`: stdin `{"where", "session"}`, `session` naming the agent-deck session by its row's `id`;
  `direct_threads.identity_for(where, row)`, `row` the session's whole row as agent-deck lists it now, read as the
  copy's own `Live.validate` reads it (C8.3). The gateway keeps a few of a row's fields alone, and an identity made
  from those fails `Live.validate`: agent-deck's runtime fields are compared there. A session that the listing lacks,
  or a listing that fails, ends the launcher with no stdout.
- `schema`: the tables and columns of both stores as the copy's own `connect()` makes them, in scratch stores in a
  fresh temporary directory, so that no CREATE TABLE runs on a live store and nothing is created under `--data`.
- `probe`, read-only and allowed everywhere: the data constants as the launcher pointed them (C8.7), `router_db`,
  `task_log`, `discussion_db`, `state` and `log`, each as a string, and `question_ids`, the ids of the router store's
  questions in rowid order, read through the copy's own `discord_qna.connect()`; a store not there has none, and is
  not made.
- `capabilities`, read-only and allowed everywhere: C8.9's six markers in the copy, of R1, R2, R6 and R8 and of R2's
  handover, `{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}`, each a bool: `discord_qna` defines `app_main`;
  `direct_threads` defines `submit_main`; `discord_qna.APP_OPS` holds `text` and `chat`; `discord_qna.APP_ONE_TIME`
  is True; `APP_OPS` holds `no-then-chat`; `direct_threads.APP_HANDOVER` is True. It reads no store.

The development fleet's six (Task 39; Task 13 of the dialog plan; Task 6 of the handover plan), each refused, exit 3
and nothing imported, for a `--data` inside the live conductor, `Path.home()`'s `.local/share/agent-deck/conductor`,
by whatever name (`in_live_conductor`), and each run with Discord stood in (below):
- `init-stores`: both stores made, empty, by the copy's own `connect()`.
- `dev-register`: stdin `{"where", "session", "text", "question"}`; the copy's `discord_qna.register`, called as the
  scanner calls it, `session` the agent-deck row; `{"question_id"}`, null when it registered none.
- `dev-bind`: stdin `{"where", "identity", "context", "request"}`, and where a main-channel surface is wanted
  `"surface"` and `"human"` beside them; the copy's `direct_threads.save`. With no `surface`, or with `thread`, the
  discussion is then marked `active`, the state that a thread's opening leaves it in, its `thread` left unset, and
  its `created` put BOUND_AGO_S (60 s) before now where it is later than that, since the director's line holds a
  reply from the inbox that is handed over with nothing while the opening it follows has stood under 20 s, and the
  copy's `save` opens a discussion now; one opened earlier, as one bound a second time, keeps its time. With
  `surface` `channel`, which needs `human`, a request, the call is `save(where, identity, context, None,
  request_key=request, human=human, kind="channel")`, and the copy's own `publish` then posts the opening through
  the stand-in and leaves the discussion `active`, its `created` as `save` made it; where `save` names a discussion
  whose surface is not `channel`, the session's own from a bind without the flag, it ends before any publish.
  `{"discussion_id"}`; a `surface` that is neither, a `channel` without `human`, a save that left no discussion of
  that id to mark, and a save or a publish that fails end it, exit 1, with nothing on stdout.
- `dev-later`: stdin `{"where", "identity", "context", "request", "human"}`, a later message under a request that
  has a main-channel surface, saved as the scanner's registration saves one and published as its delivery publishes
  it. Where a discussion of `where` and `identity` whose surface is `channel` stands under `human`, as its
  surface's request or as the request of one of its turns, it runs the copy's `direct_threads.save(where, identity,
  context, None, request_key=request, human=human)` and then the copy's `publish` of the discussion that `save`
  named, which posts the message through the stand-in under its receipts; `{"discussion_id", "digest"}`, `digest`
  that of the row of `surface_messages` whose `discussion` is that one and whose `context` is the given one, read
  after `save`, null where no such row stands, the words being the opening's own or a turn's own answer. Where
  `save` names a discussion whose surface is not `channel` it ends, exit 1 and no stdout, before any publish; where
  no such discussion stands, or `request` or `human` is no name, it ends so with nothing written and no store made,
  so that it never opens a discussion.
- `dev-scan`: the scanner's stand-in, one pass. Stdin `{"questions": [{"where", "session", "text", "question",
  "kind"}], "sessions": {<where>: <id>}}`, `session` the agent-deck row as `dev-register` takes it, `kind` C1.2's
  page kind, and `sessions` every session the pass monitors, asking or not, each `where` with its agent-deck id; a
  `question` entry may also carry `discussion_id`, 24 lowercase hex, the discussion whose own message the question
  is, which the pass writes on that question's entry beside `question_id`, as the scanner's page of a discussion's
  message carries one (C8.3); any other value ends it, exit 1, before any question is registered. Each `question`
  is offered to the copy's `discord_qna.register` as the scanner offers it, and the pass then replaces
  `last_full_monitor_pass` in `monitor_sessions.STATE`, every other key kept, the whole file written by a temporary
  file and a rename. The pass is the scanner's (`readers.scanstate`): its `timestamp` and `completed_at`, naive and
  local as the scanner writes them, no error of a host's listing, `session_ids` mapping the `where` of every
  monitored session, `sessions`' and each entry's own, to its agent-deck id, and each entry in its section, a
  `question` as `{"where", "question"}` with the `question_id` the copy gave, a `stall` as `{"where"}`, a `steward`
  as `{"where", "kind": "steward", "detail"}` and an `error` as `{"where", "error"}`, the last two taking the entry's
  `question`. A `held` entry is a key the scanner withheld (C8.10), written as the scanner writes a hold: in
  `held_keys` as `{"where", "key": "Continue", "detail", "since"}` and in `recovery_holds` under `<where>|Continue`
  as `{"reason", "since"}`, the reason the entry's `question`, the detail that reason and HOLD_TAIL, and the `since`
  the one that the pass STATE holds, the pass before this one, gives that slot with that reason, else this pass's
  `timestamp`, so that a hold keeps its start from pass to pass and a new reason starts another; every pass carries
  both sections, empty where nothing is held. Where the copy registered a question, the pass completes in a later
  second than the registration, at most a second on, as the scanner's pass runs on after it registers: the gateway
  holds a permission dialog's card until a pass has completed after its row was made (§4.3 rows 6 to 8).
  `{"question_ids": [<id or null>, ...], "at"}`, `at` the pass's `completed_at`. A kind of no section, `sessions`
  that are no such map, or a STATE that is not a JSON object, ends it, exit 1, no stdout and STATE as it was.
- `dev-tick`: the discussion worker's stand-in, the copy's `direct_threads.tick()` once, its posts, as that of the
  session's current message after a hold (C8.4), going to the stand-in; `{}`.

Discord is stood in for every development subcommand (C8.7), so that the copy's own `save`, `publish`, `post` and
`show_current` run in development as they run live, their receipts written to the fleet's own store, and nothing of
John's Discord is read or reached: under a development subcommand this process opens no socket and reads no line of
his Discord settings, `~/.config/agent-deck/config.toml`. Before anything of the copy is imported, every opening of
a socket in the process is made to fail with an OSError, and `urllib.request.urlopen` to raise one
(`refuse_sockets`). Three things of the copy are then replaced, in two steps. The launcher imports the copy's
`notify_discord` itself, where the copy holds it, first of all the copy's modules, and at once, before
`monitor_sessions`, `discord_qna` and `direct_threads` are imported, stands its settings in (`stand_in_settings`):
`notify_discord.CONFIG`, the path of that file, is pointed at a path inside `--data` that names no file, and
`notify_discord.settings` gives the fixed settings STAND_IN_SETTINGS; so that a module of the copy that reads the
settings as it is imported reads the stand-in's, and the stand-in does not follow the copy's order of imports.
After the import and before the subcommand's function runs (`stand_in_discord`), `direct_threads.api` is
`stand_in_api`, which reaches nothing: it answers `POST /channels/<id>/messages` with an id made as Discord makes
one from the time now, `GET /users/@me` with `{"id": "400"}` and `GET` of a channel's messages with `[]`, and raises
ValueError for any other call, so that no thread is made in development; it keeps nothing, the copy's own rows being
the record. The subcommands that run everywhere are not stood in, in development or in production, and no
`notify_discord` is imported for them."""
import argparse
import itertools
import json
import math
import os
import re
import sqlite3
import sys
import tempfile
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path

REASON_CHARS = 300  # of a transcript read's held reason
SCAN_KINDS = ("question", "stall", "steward", "held", "error")  # the page kinds that `dev-scan` takes (C1.2)
HOLD_KEY = "Continue"  # the key that a `held` entry's hold withholds
HOLD_TAIL = "; answer or recover it in the session."  # what the scanner adds to a hold's reason for its detail (C8.10)
LIVE_CONDUCTOR = (".local", "share", "agent-deck", "conductor")  # under Path.home()
REFUSED_LIVE = 3  # the exit of a development subcommand given the live conductor's data
# The exit of `discussion-submit` from a copy without R2, whose `direct_threads` has no `submit_main`: the discussion
# executor's `executors.discussion.COPY_LACKS_R2`, apart from a crash's 1 and argparse's 2.
COPY_LACKS_R2 = 4
# How long before now `dev-bind` leaves its discussion's `created`, in seconds. The director's line holds a reply from
# the agent inbox as not sent while the opening it follows has stood under 20 s (its INBOX_SHOWN_AFTER, at 10abc17),
# and the copy's `save` makes a discussion now: a discussion that the fleet has just bound takes a reply at once.
BOUND_AGO_S = 60
# What a development subcommand's process is told when anything of it opens a socket (C8.7; `refuse_sockets`).
REFUSED_SOCKET = "refused: a development subcommand opens no socket"
# Discord's stand-in for the development subcommands (C8.7; `stand_in_settings`, `stand_in_discord`): the settings
# that the copy reads in place of John's, the bot's id, the name inside `--data` that the copy's settings path is
# pointed at, which names no file, and the epoch of a Discord id, the milliseconds of 2015-01-01T00:00:00Z.
STAND_IN_SETTINGS = {"channel_id": "100", "user_id": "200", "guild_id": "300", "bot_token": "development"}
STAND_IN_BOT = "400"
NO_CONFIG = "no-discord-config.toml"
DISCORD_EPOCH_MS = 1420070400000


def point_data_at(data: Path, monitor_sessions, discord_qna, direct_threads, command_judge=None) -> None:
    """Point C8.7's data constants into `data`, leaving every ROOT and CWD at the copy: `command_judge`'s too, J7's,
    for a copy that holds it."""
    monitor_sessions.STATE = data / "state.json"
    monitor_sessions.LOG = data / "task-log.md"
    discord_qna.DB = data / "discord-qna.sqlite3"
    discord_qna.TASK_LOG = data / "task-log.md"  # R1's constant, set whether or not the copy defines it yet
    direct_threads.DB = data / "direct-threads.sqlite3"
    if command_judge is not None:
        command_judge.JUDGMENT_LOG = data / "command-judgments.log"


def refuse_sockets() -> None:
    """From now on in this process, nothing opens a socket (C8.7): every audit event of the `socket` module but
    `socket.gethostname`, a name read with no socket, raises OSError(REFUSED_SOCKET) before the call is made, a
    socket's making, its connecting and binding and a name's resolution among them, and `urllib.request.urlopen` is a
    function that raises the same. `socket.socket` stays the class it is, which the import of `ssl` needs. An audit
    hook cannot be taken out again: this is called by `main` alone, for a development subcommand, before anything of
    the copy is imported."""
    def refuse(event: str, args: tuple) -> None:
        if event.startswith("socket.") and event != "socket.gethostname":
            raise OSError(REFUSED_SOCKET)

    def urlopen(*args: object, **more: object):
        raise OSError(REFUSED_SOCKET)

    sys.addaudithook(refuse)
    import urllib.request  # under the hook, and here alone: for the other subcommands only the copy imports it
    urllib.request.urlopen = urlopen


_CHANNEL_MESSAGES = re.compile(r"/channels/[0-9]+/messages")
_DISCUSSION_ID = re.compile(r"[0-9a-f]{24}")  # a discussion's id, as a `question` entry of `dev-scan` may carry one
_posts = itertools.count()  # this process's posts to the stand-in, the one thing it keeps


def stand_in_api(method: str, path: str, payload=None) -> dict | list:
    """The copy's `direct_threads.api` in development (C8.7), of its signature and reaching nothing. `POST
    /channels/<id>/messages` answers `{"id"}`, a text of digits made as Discord makes an id from the time now, the
    milliseconds since DISCORD_EPOCH_MS shifted left 22 bits, with the count of this process's posts before it in the
    low bits, so that each is greater than the one before and stands on the clock by which the director places a
    post (C8.4). `GET /users/@me` answers the stand-in bot, and `GET` of a channel's messages, with a query or
    without, `[]`. Any other call is a ValueError, so that no thread is made in development. The payload is not
    kept: the copy's own rows are the record."""
    if method == "POST" and _CHANNEL_MESSAGES.fullmatch(path):
        return {"id": str(((int(time.time() * 1000) - DISCORD_EPOCH_MS) << 22) | next(_posts))}
    if method == "GET" and path == "/users/@me":
        return {"id": STAND_IN_BOT}
    if method == "GET" and _CHANNEL_MESSAGES.fullmatch(path.split("?", 1)[0]):
        return []
    raise ValueError(f"Discord's stand-in in development takes no {method} {path}")


def stand_in_settings(data: Path, notify_discord) -> None:
    """The settings half of Discord's stand-in for a development subcommand (C8.7), made as soon as the copy's
    `notify_discord` is imported and before any other module of the copy is: its `CONFIG`, the path of John's Discord
    settings, is pointed at a name inside `data` that names no file, and its `settings`, by which the copy's modules
    read them, gives a copy of STAND_IN_SETTINGS. So a module of the copy that reads the settings as it is imported,
    at its top, reads these (ruling 10 of phase 2E, fail closed). The module is given, never looked for among those
    the copy has imported: the stand-in does not depend on which of the copy's files imports `notify_discord`, nor on
    whether it does so at its top or inside a function."""
    notify_discord.CONFIG = data / NO_CONFIG
    notify_discord.settings = lambda: dict(STAND_IN_SETTINGS)


def stand_in_discord(direct_threads) -> None:
    """The other half of the stand-in (C8.7), after the copy is imported and before the subcommand's function runs:
    `direct_threads.api`, the one function by which the copy reaches Discord, is `stand_in_api`. It can be replaced
    only once `direct_threads` is imported; until then nothing opens a socket (`refuse_sockets`)."""
    direct_threads.api = stand_in_api


def run_router(monitor_sessions, discord_qna, direct_threads) -> None:
    discord_qna.main()


def run_discussion_submit(monitor_sessions, discord_qna, direct_threads) -> None:
    direct_threads.submit_main()


def run_transcript(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    try:
        result = direct_threads.transcript(event["identity"], event["request"])
    except ValueError as error:  # the copy's word that the conversation changed or its evidence is unavailable
        result = {"outcome": "held", "reason": str(error)[:REASON_CHARS]}
    print(json.dumps(result))


def run_identity(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    where = event["where"]
    print(json.dumps(direct_threads.identity_for(where, listed_row(monitor_sessions, where, event["session"]["id"]))))


def listed_row(monitor_sessions, where: str, session_id: str) -> dict:
    """The row that agent-deck lists for `session_id`, read where `where` places the session, as `Live.validate`
    reads it: hera's `agent-deck list --json` for `local/`, else the remote's direct listing, which names its host. A
    LookupError when the listing lacks the session, and the copy's own error when the listing fails."""
    remote = where.split("/", 1)[0]
    if remote == "local":
        rows = monitor_sessions.listify(monitor_sessions.load_json_cmd(["agent-deck", "list", "--json"]))
    else:
        rows, errors = monitor_sessions.direct_remote_sessions(remote,
                                                               monitor_sessions.configured_remote_map().get(remote))
        if errors:
            raise LookupError(f"the listing of {remote} failed")
    row = next((row for row in rows if monitor_sessions.id_of(row) == session_id), None)
    if row is None:
        raise LookupError("agent-deck lists no such session")
    return row


def table_columns(db: sqlite3.Connection) -> dict[str, list[list[str]]]:
    """Each table of `db` but SQLite's own `sqlite_` tables, by name, with its columns in order as [name, declared
    type], from PRAGMA table_info: the shape of `readers.routerstore.table_columns`, so that the two compare."""
    tables = [row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
              if not row[0].startswith("sqlite_")]
    return {table: [[row[0], row[1]] for row in
                    db.execute("SELECT name, type FROM pragma_table_info(?) ORDER BY cid", (table,))]
            for table in tables}


def run_schema(monitor_sessions, discord_qna, direct_threads) -> None:
    with tempfile.TemporaryDirectory() as scratch:
        scratch = Path(scratch)
        # every data constant, so that no connect() reaches a live file; direct_threads.connect() takes no path
        point_data_at(scratch, monitor_sessions, discord_qna, direct_threads, sys.modules.get("command_judge"))
        with closing(discord_qna.connect(scratch / "discord-qna.sqlite3")) as db:
            router = table_columns(db)
        with closing(direct_threads.connect()) as db:
            discussion = table_columns(db)
    print(json.dumps({"router": router, "discussion": discussion}))


def run_probe(monitor_sessions, discord_qna, direct_threads) -> None:
    ids = []
    if Path(discord_qna.DB).exists():  # connect() would make a store that is not there
        with closing(discord_qna.connect()) as db:
            ids = [row[0] for row in db.execute("SELECT id FROM questions ORDER BY rowid")]
    print(json.dumps({"router_db": str(discord_qna.DB), "task_log": str(discord_qna.TASK_LOG),
                      "discussion_db": str(direct_threads.DB), "state": str(monitor_sessions.STATE),
                      "log": str(monitor_sessions.LOG), "question_ids": ids}))


def run_capabilities(monitor_sessions, discord_qna, direct_threads) -> None:
    """C8.9's six markers in the copy, `{"r1", "r2", "r6", "r8", "no_then_chat", "handover"}`: of R1, R2, R6 and R8,
    and of R2's handover. A copy with no `APP_OPS` takes `answer` alone, and one whose `APP_OPS` is no collection of
    names, a text among them, takes none of R6's and R8's ops. R8's one-time answers are marked by `APP_ONE_TIME`
    being True itself, and its No, then chat by `APP_OPS` holding the op, each without the other, since the
    director's landing candidate carries the first alone. The handover, R2's `shown` and its binding by it (C8.4), is
    marked by `direct_threads.APP_HANDOVER` being True itself, read by itself as each of the others is."""
    ops = getattr(discord_qna, "APP_OPS", ("answer",))
    ops = set(ops) if isinstance(ops, (tuple, list, set, frozenset)) else set()
    print(json.dumps({"r1": hasattr(discord_qna, "app_main"), "r2": hasattr(direct_threads, "submit_main"),
                      "r6": {"text", "chat"} <= ops, "r8": getattr(discord_qna, "APP_ONE_TIME", False) is True,
                      "no_then_chat": "no-then-chat" in ops,
                      "handover": getattr(direct_threads, "APP_HANDOVER", False) is True}))


def run_init_stores(monitor_sessions, discord_qna, direct_threads) -> None:
    discord_qna.connect().close()
    direct_threads.connect().close()
    print(json.dumps({"router_db": str(discord_qna.DB), "discussion_db": str(direct_threads.DB)}))


def run_dev_register(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    print(json.dumps({"question_id": discord_qna.register(event["where"], event["session"], event["text"],
                                                          event["question"])}))


def surface_of(direct_threads, key: str) -> str | None:
    """The `kind` of the discussion `key`'s row of `surfaces`, read through the copy's own `connect()`; None where
    it has no row, which the copy reads as a thread's."""
    with closing(direct_threads.connect()) as db:
        row = db.execute("SELECT kind FROM surfaces WHERE discussion = ?", (key,)).fetchone()
    return row[0] if row else None


def run_dev_bind(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    surface, human = event.get("surface", "thread"), event.get("human")
    if surface not in ("thread", "channel"):  # before anything of the copy is called
        raise SystemExit("dev-bind: a surface is thread or channel")
    if surface == "channel":
        if not (isinstance(human, str) and human):
            raise SystemExit("dev-bind: a main-channel surface needs human, the request it stands under")
        key = direct_threads.save(event["where"], event["identity"], event["context"], None,
                                  request_key=event["request"], human=human, kind="channel")
        # A session bound before without the flag keeps that discussion: `save` names it again for the same words
        # and request, and the copy's `publish` would try to make its thread.
        if surface_of(direct_threads, key) != "channel":
            raise SystemExit("dev-bind: the session's discussion is a thread's; reset the fleet to bind it a "
                             "main-channel surface")
        direct_threads.publish(key)  # the opening, posted to the stand-in; `active`, its `created` as `save` made it
        print(json.dumps({"discussion_id": key}))
        return
    # save()'s source_key, the session output's content_version for the scanner, is a value it keeps nowhere
    key = direct_threads.save(event["where"], event["identity"], event["context"], None, request_key=event["request"])
    with closing(direct_threads.connect()) as db, db:  # MIN of two values is SQLite's scalar: the earlier of them
        marked = db.execute("UPDATE discussions SET state = 'active', created = MIN(created, ?) WHERE id = ?",
                            (time.time() - BOUND_AGO_S, key)).rowcount
    if marked != 1:  # the save made no discussion of that id: none is named (the coordinator's ruling on Task 39, 40d)
        raise SystemExit("dev-bind: the copy's save left no discussion to mark active")
    print(json.dumps({"discussion_id": key}))


def run_dev_later(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    where, identity, context = event["where"], event["identity"], event["context"]
    request, human = event["request"], event["human"]
    # The copy's `save` looks for a surface under `human` only where it is given both names, and opens a discussion
    # otherwise: neither is left empty here.
    if not all(isinstance(name, str) and name for name in (request, human)):
        raise SystemExit("dev-later: request and human are each a request's name")
    stands = False
    if Path(direct_threads.DB).exists():  # connect() would make a store that is not there
        with closing(direct_threads.connect()) as db:  # the rule of `save`'s own step, narrowed to a main channel's
            stands = any(json.loads(stored) == identity for (stored,) in db.execute(
                "SELECT d.identity FROM discussions d JOIN surfaces s ON s.discussion = d.id "
                "WHERE d.location = ? AND s.kind = 'channel' AND (s.human = ? OR EXISTS ("
                "SELECT 1 FROM turns t JOIN turn_requests r ON r.event = t.event "
                "WHERE t.discussion = d.id AND r.request = ?))", (where, human, human)).fetchall())
    if not stands:  # nothing is written: it never opens a discussion
        raise SystemExit("dev-later: no main-channel discussion stands under that request")
    key = direct_threads.save(where, identity, context, None, request_key=request, human=human)
    if surface_of(direct_threads, key) != "channel":  # `save`'s match of a turn's answer or of an opening's words
        raise SystemExit("dev-later: the discussion that the copy's save named has no main-channel surface")
    direct_threads.publish(key)
    with closing(direct_threads.connect()) as db:  # no row where the words are the opening's own or a turn's answer
        row = db.execute("SELECT digest FROM surface_messages WHERE discussion = ? AND context = ?",
                         (key, context)).fetchone()
    print(json.dumps({"discussion_id": key, "digest": row[0] if row else None}))


def run_dev_scan(monitor_sessions, discord_qna, direct_threads) -> None:
    event = json.load(sys.stdin)
    questions, monitored = event["questions"], event.get("sessions", {})
    unknown = sorted({entry["kind"] for entry in questions} - set(SCAN_KINDS))
    if unknown:  # before any question is registered
        raise SystemExit(f"dev-scan: not a page kind: {', '.join(map(str, unknown))}")
    if not (isinstance(monitored, dict) and all(isinstance(session_id, str) for session_id in monitored.values())):
        raise SystemExit("dev-scan: sessions maps each where to its session's id")
    for entry in questions:  # before any question is registered
        if entry["kind"] == "question" and "discussion_id" in entry:
            named = entry["discussion_id"]
            if not (isinstance(named, str) and _DISCUSSION_ID.fullmatch(named)):
                raise SystemExit("dev-scan: a question's discussion_id is a discussion's id, 24 lowercase hex")
    result = {"timestamp": _scanner_time(), "questions": [], "stalled_sessions": [], "steward_alerts": [],
              "held_keys": [], "recovery_holds": {}, "actions": [], "errors": [], "session_ids": dict(monitored)}
    held = []  # each `held` entry's where and reason, written once STATE has given the pass before
    question_ids = []
    registered_at = None
    for entry in questions:
        where, kind, said = entry["where"], entry["kind"], entry["question"]
        result["session_ids"][where] = entry["session"]["id"]
        question_id = None
        if kind == "question":
            question_id = discord_qna.register(where, entry["session"], entry["text"], said)
            if question_id is not None:
                registered_at = time.time()  # at or after the row's own `created`
            page = {"where": where, "question": said}
            if question_id is not None:
                page["question_id"] = question_id
            if "discussion_id" in entry:  # the discussion whose own message the question is (C8.3)
                page["discussion_id"] = entry["discussion_id"]
            result["questions"].append(page)
        elif kind == "stall":
            result["stalled_sessions"].append({"where": where})
        elif kind == "steward":
            result["steward_alerts"].append({"where": where, "kind": "steward", "detail": said})
        elif kind == "held":
            held.append((where, said))
        else:
            result["errors"].append({"where": where, "error": said})
        question_ids.append(question_id)
    state_path = Path(monitor_sessions.STATE)
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}
    if not isinstance(state, dict):
        raise SystemExit("dev-scan: the scanner's state is not a JSON object")
    for where, reason in held:
        slot = f"{where}|{HOLD_KEY}"
        since = _held_since(state.get("last_full_monitor_pass"), slot, reason) or result["timestamp"]
        result["held_keys"].append({"where": where, "key": HOLD_KEY, "detail": reason + HOLD_TAIL, "since": since})
        result["recovery_holds"][slot] = {"reason": reason, "since": since}
    if registered_at is not None:  # into the next whole second, since a pass's times are stamped to the second
        while (left := math.floor(registered_at) + 1 - time.time()) > 0:
            time.sleep(left)
    result["completed_at"] = _scanner_time()
    state["last_full_monitor_pass"] = result
    replace_whole(state_path, json.dumps(state, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"question_ids": question_ids, "at": result["completed_at"]}))


def _held_since(before: object, slot: str, reason: str) -> str | None:
    """When the hold of `slot` for `reason` began, as `before`, the pass before this one, carries it in its
    `recovery_holds`; None where that pass carries no such hold, or none that can be read: another reason is another
    hold, which starts with the pass that finds it (C8.10)."""
    holds = before.get("recovery_holds") if isinstance(before, dict) else None
    hold = holds.get(slot) if isinstance(holds, dict) else None
    if not isinstance(hold, dict) or hold.get("reason") != reason or not isinstance(hold.get("since"), str):
        return None
    return hold["since"]


def _scanner_time() -> str:
    """Now as the scanner writes a pass's times: naive, in the host's own zone, to the second."""
    return datetime.now().isoformat(timespec="seconds")


def replace_whole(path: Path, text: str) -> None:
    """`text` made the file at `path`, mode 0600 as the scanner's state is: written whole to a temporary file beside
    it, then renamed over it, so that a reader finds the old file or the new one and never a part."""
    descriptor, temp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with open(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


def run_dev_tick(monitor_sessions, discord_qna, direct_threads) -> None:
    direct_threads.tick()
    print(json.dumps({}))


SUBCOMMANDS = {"router": run_router, "discussion-submit": run_discussion_submit, "transcript": run_transcript,
               "identity": run_identity, "schema": run_schema, "probe": run_probe, "capabilities": run_capabilities,
               "init-stores": run_init_stores, "dev-register": run_dev_register, "dev-bind": run_dev_bind,
               "dev-later": run_dev_later, "dev-scan": run_dev_scan, "dev-tick": run_dev_tick}
# the development fleet's, which live data refuses and for which Discord is stood in
DEV_ONLY = ("init-stores", "dev-register", "dev-bind", "dev-later", "dev-scan", "dev-tick")


def in_live_conductor(data: Path) -> bool:
    """Whether `data` is the live conductor, `Path.home()`'s `.local/share/agent-deck/conductor`, or lies inside it,
    by any name. Both are resolved first, so that no link or `..` leads a development subcommand into it; and while the
    live conductor exists, `data` and each existing directory above it are compared with it as files, since hera's
    volume folds case and its firmlinks give each directory under their roots a second name
    (`/System/Volumes/Data/Users` is `/Users`; a directory outside them keeps its one): spellings that resolve to
    themselves, and that no comparison of strings takes for the conductor's. While it exists, a path that cannot be
    read for any reason but its absence raises, ending the launcher before the copy is imported; while it does not,
    `data` is never stat'ed, and its resolved name alone decides, since there is then no live data to reach."""
    live = Path.home().joinpath(*LIVE_CONDUCTOR)
    resolved = data.resolve()
    if resolved.is_relative_to(live.resolve()):  # the one comparison there is while the live conductor is not there
        return True
    conductor = existing_stat(live)
    return conductor is not None and any(found is not None and os.path.samestat(found, conductor)
                                         for found in map(existing_stat, (resolved, *resolved.parents)))


def existing_stat(path: Path) -> os.stat_result | None:
    """`path`'s stat, following links, or None when nothing is there."""
    try:
        return path.stat()
    except (FileNotFoundError, NotADirectoryError):
        return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="launcher.py", description="Run the approved router copy on live data.")
    parser.add_argument("--code", type=Path, required=True, help="the copy's director directory")
    parser.add_argument("--data", type=Path, required=True, help="the director directory the copy's data lives in")
    parser.add_argument("subcommand", choices=SUBCOMMANDS)
    args = parser.parse_args(argv)
    development = args.subcommand in DEV_ONLY
    if development and in_live_conductor(args.data):  # before anything of the copy is imported
        print("refused: live conductor data", file=sys.stderr)
        return REFUSED_LIVE
    sys.dont_write_bytecode = True  # before the copy is imported, even when run without -B: -I alone writes bytecode
    if development:
        refuse_sockets()  # before the copy is on the path: its import opens none either
    sys.path.insert(0, str(args.code))
    # The copy's own `notify_discord`, imported here, first of the copy and not left to it, and its settings stood in
    # before any other module of the copy is imported: at 10abc17 `direct_threads` imports it at its top and
    # `discord_qna` inside functions, and neither reads the settings as it is imported, but a later copy may, and
    # would else read John's (ruling 10, fail closed). The import of `notify_discord` itself reads nothing: its top
    # sets CONFIG and defines functions, which the recorder's test shows of each dialog commit.
    if development and (args.code / "notify_discord.py").exists():
        import notify_discord
        stand_in_settings(args.data, notify_discord)
    import monitor_sessions, discord_qna, direct_threads  # the copy's, from --code
    command_judge = None
    if (args.code / "command_judge.py").exists():  # J7's, which its discord_qna imports (C8.7)
        import command_judge
    point_data_at(args.data, monitor_sessions, discord_qna, direct_threads, command_judge)
    if development:
        stand_in_discord(direct_threads)
    if args.subcommand == "discussion-submit" and not hasattr(direct_threads, "submit_main"):
        print("refused: the copy's direct_threads has no submit_main (R2)", file=sys.stderr)
        return COPY_LACKS_R2
    SUBCOMMANDS[args.subcommand](monitor_sessions, discord_qna, direct_threads)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
