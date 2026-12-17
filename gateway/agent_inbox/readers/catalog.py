"""agent-deck's catalog (design §10.3 and §10.7; u2 F13): the sessions of hera and of each remote host, whether each
host could be listed, and the conductors. A row is kept to the fields of KEEP and nothing else of it is read:
`command`, which can hold a launch line with environment exports, and any environment are never stored, served or
logged (SEC-11). The text is kept as agent-deck gave it; whoever serves it sanitizes it first (§12.2 item 2). One
field beyond KEEP is read and not kept: the `path` of a row of hera's that bears the title of a conductor which
agent-deck names no row for, compared with that conductor's own directory (`by_directory`; C3.7, CC-135).

The last of KEEP's keys is not kept as it comes: `tmux_socket_name`, the name of the socket of the tmux server that
the row's session is on (CC-182), which agent-deck gives for a session that is not on the default server. The
session keeps it as `tmux_socket` only in the form that tmux may be given after `-L` (`ids.TMUX_SOCKET`); a row with
any other value there gives a session with no tmux session's name, so that nothing of the gateway's ever names a
server by a word it did not hold to that form, and the catalog logs the session's id and a code once
(`socket_of`, `Catalog._note_sockets`).

Of a row's `background_work` only the sub-keys of BACKGROUND_KEYS are read (`parse_background`): its kind, its count,
its step of its steps, its elapsed time and its source, each kept only in its own form and within its bound, and its
task for a workflow or an agent alone, sanitized here, made one line and cut at TASK_MOST. The task of a shell, a
monitor or a watcher, which is its command line or its description, is never kept: only its kind is (SEC-11; ruling 13
of phase 2B)."""
import asyncio
import os
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, replace
from pathlib import Path

from agent_inbox.clock import Clock, zoned_seconds
from agent_inbox.config import Config
from agent_inbox.ids import SESSION_ID, TMUX_NAME, TMUX_SOCKET
from agent_inbox.launch import development_env
from agent_inbox.logrule import log_event
from agent_inbox.readers.run import RunResult, run_json
from agent_inbox.readers.scanstate import HERA
from agent_inbox.sanitize import joined_line

LOCAL_PERIOD_S = 10  # `agent-deck list --json`
# `agent-deck remote sessions <remote> --json --with-errors` and `agent-deck remote <remote> list --json`, for each remote
REMOTE_PERIOD_S = 60
CONDUCTOR_PERIOD_S = 30  # `agent-deck conductor status --json`
STALE_AFTER_S = 3 * LOCAL_PERIOD_S  # §10.4: a value older than three refresh periods of its source is stale
LIST_TIMEOUT_S = 15  # a call that reads hera's own state
REMOTE_TIMEOUT_S = 30  # a call that goes to a remote over ssh
PRESENT_WITHIN_S = 60  # §9.2: a viewer whose activity is under this old means John is at the session

KEEP: tuple[str, ...] = ("id", "title", "tool", "status", "substate", "substate_detail", "group", "conductor_name",
                         "claude_session_id", "codex_session_id", "tmux_session", "transcript_path", "last_activity_at",
                         "viewers", "background_work", "archived", "exit_code", "tmux_socket_name")
# The fields kept as text or None: the others each have a form of their own.
_TEXT = tuple(name for name in KEEP if name not in ("id", "last_activity_at", "viewers", "background_work", "archived",
                                                    "exit_code", "tmux_socket_name"))
# The most characters kept of a row's `substate_detail`, cut as agent-deck gave it, before anything else is done to
# it: a doing line is made of it at each serve, on the event loop, and the sanitizer's cost grows with its length (R2
# of the dashboard's residual round). What is served of one is far shorter (`shape.fleet.DETAIL_MOST`).
DETAIL_KEPT = 4_000
# What is read of a row's `background_work` (SEC-11), the kinds agent-deck defines (`internal/tmux/background_work.go`),
# the most characters kept of a task (CC-24), and the form of an elapsed time (`6m12s`, `1h 2m`).
BACKGROUND_KEYS = ("kind", "count", "task", "step", "steps", "elapsed", "source")
BACKGROUND_KINDS = ("workflow", "agent", "bash", "monitor", "watcher")
TASK_MOST = 80
ELAPSED = re.compile(r"[0-9]+[hms](?: ?[0-9]+[hms])*")
ELAPSED_MOST = 16  # the most characters of an elapsed time that is kept: `999h 59m 59s` has 12
COUNT_MOST = 999_999_999  # the largest count, step or steps that is kept: nine digits
_TASK_KINDS = ("workflow", "agent")  # the kinds whose task is a name or a description John may read
_SOURCES = ("pane", "transcript", "pane+transcript")  # where agent-deck says it read the work
# A remote's name goes into a command line, so it must be neither a flag nor more than one word.
_REMOTE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
# A conductor's session where agent-deck names no row for it (`by_directory`; C3.7, CC-135): the title that agent-deck
# gives a conductor's session, `conductor-<name>` (its `ConductorSessionTitle`), a conductor's name as agent-deck
# takes one (its `ValidateConductorName`: a letter or a digit, then letters, digits, `.`, `_` and `-`, 64 at the
# most), which is one part of a path and never `.` or `..`, and the codes of what was read for a conductor.
_CONDUCTOR_TITLE = "conductor-"
_CONDUCTOR_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
FOUND = "found"  # the one row of hera's with the conductor's title in the conductor's own directory
TWO_ROWS = "two_rows"  # more than one such row: none is taken
PATH_DIFFERS = "path_differs"  # a row with the title, and none of them in the conductor's directory
NO_DIRECTORY = "no_directory"  # a row with the title, and no directory of that conductor's under the base


@dataclass(frozen=True)
class Background:
    """A row's background work, kept to what the dashboard shows of it (C3.8, C11.9)."""
    kind: str  # one of BACKGROUND_KINDS, or `unknown` for work of a kind agent-deck does not define
    count: int | None  # how many of the kind are in flight
    task: str | None  # a workflow's or an agent's, sanitized, one line of TASK_MOST characters at most; never a shell's
    step: int | None  # a workflow's step
    steps: int | None  # of this many
    elapsed: str | None  # as agent-deck writes it (ELAPSED), of ELAPSED_MOST characters at most
    source: str | None  # `pane`, `transcript` or `pane+transcript`


@dataclass(frozen=True)
class Session:
    id: str
    title: str | None
    host: str  # `hera`, the literal that every `local/` location's host is (`scanstate.host_of`), or the remote's name
    remote: str | None  # the remote's name, None for a session on hera
    tool: str | None
    status: str | None
    substate: str | None
    substate_detail: str | None  # its first DETAIL_KEPT characters, less a word cut in part
    group: str | None
    conductor_name: str | None
    claude_session_id: str | None
    codex_session_id: str | None
    tmux_session: str | None
    transcript_path: str | None
    last_activity_at: float | None  # Unix seconds
    viewer_activity: tuple[float, ...]  # when each attached terminal was last active
    background: Background | None = None  # the row's `background_work`; None for none, and for a remote's row
    archived: bool = False
    exit_code: int | None = None  # of a process that exited
    # Whether `conductor_name` is the catalog's reading of the row's title and directory (`by_directory`), agent-deck
    # naming no row for that conductor; False where the name is agent-deck's own word, and where there is none.
    by_directory: bool = False
    # The name of the socket of the tmux server that holds `tmux_session`, the row's `tmux_socket_name` in the form
    # that tmux may be given (`ids.TMUX_SOCKET`; CC-182); None for the default server. A row whose socket name is
    # out of that form gives a session with no `tmux_session` at all: it has no terminal for the gateway.
    tmux_socket: str | None = None


@dataclass(frozen=True)
class HostState:
    reachable: bool  # the last listing was got
    since: float  # when `reachable` last changed, or when the host was first tried
    listed_at: float | None  # when the last listing was got; None if never


def parse_time(text: str | None) -> float | None:
    """Unix seconds for a time as `last_activity_at` and a viewer's `activity` give it, in any of the three forms of
    u2 F13: UTC with a `Z` (`2026-11-07T03:12:41Z`), a local offset with fractions (`2026-11-06T19:15:08.61824-08:00`)
    and a local offset without (`2026-11-06T19:15:08-08:00`). None for what is no time; for a time that names no
    offset, which would be a guess at the zone; and for one that C0.3 cannot carry (`clock.zoned_seconds`, the one
    reader of that form)."""
    return zoned_seconds(text)


def _text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _count(value: object) -> int | None:
    """A JSON integer that counts something: an int that is no bool, not negative and no more than COUNT_MOST, else
    None."""
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= COUNT_MOST else None


def _task(value: object) -> str | None:
    """A workflow's or an agent's task as it is served (`sanitize.joined_line`): sanitized, each run of white space
    made one space, its ends trimmed, sanitized again as the one line it now is, and cut at TASK_MOST; None for what
    is no text and for a text of which nothing is left."""
    if not isinstance(value, str):
        return None
    return joined_line(value, TASK_MOST) or None


def parse_background(value: object) -> Background | None:
    """A row's `background_work`, kept to its named sub-keys. None for no value and for an empty one, which is how a
    row says that nothing is in flight; a value that is no object is work of an unknown kind, as R2's rule reads it
    (`background_kind`, `director/direct_threads.py` at 38a1822), and so is an object whose kind agent-deck does not
    define. A sub-key of another form than its own, or past its bound (COUNT_MOST, ELAPSED_MOST), reads as no value.
    A task is kept for a workflow and an agent
    alone (`_task`): a shell's, a monitor's or a watcher's is never read into anything (SEC-11)."""
    if not value:
        return None
    if not isinstance(value, dict):
        return Background("unknown", None, None, None, None, None, None)
    kept = {name: value.get(name) for name in BACKGROUND_KEYS}  # the only reads of it
    kind = kept["kind"] if isinstance(kept["kind"], str) and kept["kind"] in BACKGROUND_KINDS else "unknown"
    elapsed, source = kept["elapsed"], kept["source"]
    return Background(
        kind=kind, count=_count(kept["count"]), task=_task(kept["task"]) if kind in _TASK_KINDS else None,
        step=_count(kept["step"]), steps=_count(kept["steps"]),
        elapsed=(elapsed if isinstance(elapsed, str) and len(elapsed) <= ELAPSED_MOST and ELAPSED.fullmatch(elapsed)
                 else None),
        source=source if isinstance(source, str) and source in _SOURCES else None)


def _viewer_activity(viewers: object) -> tuple[float, ...]:
    """When each viewer of a session was last active; of a viewer only `activity` is read."""
    if not isinstance(viewers, list):
        return ()
    times = (parse_time(viewer.get("activity")) for viewer in viewers if isinstance(viewer, dict))
    return tuple(t for t in times if t is not None)


def _detail(value: object) -> object:
    """A row's `substate_detail` as it is kept: whole when it is no longer than DETAIL_KEPT characters, else its first
    DETAIL_KEPT less the word that the cut fell in, so that no word is kept in part: a credential cut after a few
    characters of its value is too short for the sanitizer to know, and what is kept is what the sanitizer reads. A
    detail with no white space before the cut keeps its first DETAIL_KEPT characters; anything but text is as it was."""
    if not isinstance(value, str) or len(value) <= DETAIL_KEPT:
        return value
    head = value[:DETAIL_KEPT]
    if value[DETAIL_KEPT].isspace() or head[-1].isspace():
        return head
    cut = re.search(r"\s\S*\Z", head)
    return head if cut is None else head[:cut.start()]


def parse_session(row: dict, host: str, remote: str | None) -> Session:
    """One row of `list --json`, or of a remote's envelope, kept to the fields of KEEP. A field of another type than
    the one it should be reads as no value: `archived` is true only for JSON's `true`, and an `exit_code` is an
    integer. Of a `substate_detail` its first DETAIL_KEPT characters are kept, less a word cut in part (`_detail`). A row that is no object,
    or whose id is not C0.5's session id, is a ValueError: it could not name an item."""
    if not isinstance(row, dict):
        raise ValueError("a session row is a JSON object")
    kept = {name: row.get(name) for name in KEEP}  # the only reads of a row, with its socket's name (`socket_of`)
    session_id = kept["id"]
    if not (isinstance(session_id, str) and SESSION_ID.fullmatch(session_id)):
        raise ValueError("a session row's id has the shape of C0.5's session id")
    exit_code = kept["exit_code"]
    kept["substate_detail"] = _detail(kept["substate_detail"])
    socket, wrong = socket_of(row)
    if wrong is not None:
        kept["tmux_session"] = None  # on a server that the gateway will not name: no terminal (CC-182)
    return Session(id=session_id, host=host, remote=remote, last_activity_at=parse_time(kept["last_activity_at"]),
                   tmux_socket=socket,
                   viewer_activity=_viewer_activity(kept["viewers"]),
                   background=parse_background(kept["background_work"]), archived=kept["archived"] is True,
                   exit_code=exit_code if isinstance(exit_code, int) and not isinstance(exit_code, bool) else None,
                   **{name: _text(kept[name]) for name in _TEXT})


SOCKET_KEY = KEEP[-1]  # `tmux_socket_name`: the row's key that names its tmux server's socket


def socket_of(row: dict) -> tuple[str | None, str | None]:
    """The tmux server of a listing's `row` (CC-182): the name of its socket, the row's `tmux_socket_name`, and None
    for no fault; `(None, None)` for a row that names none, the key absent, null or empty, which is the default
    server; and `(None, <code>)` for a value that is no name of a socket which the gateway will give to tmux
    (`ids.TMUX_SOCKET`): `not_text` for what is no text, `malformed` for text out of that form. The code is for
    the log, which never takes the value."""
    value = row.get(SOCKET_KEY)
    if value is None or value == "":
        return None, None
    if not isinstance(value, str):
        return None, "not_text"
    return (value, None) if TMUX_SOCKET.fullmatch(value) else (None, "malformed")


def bad_sockets(rows: object) -> dict[str, str]:
    """By session id, the code of each row of a listing whose socket's name is out of its form (`socket_of`): the
    sessions that have no terminal for it. Rows that are no objects, or have no id of a session's form, are none."""
    found: dict[str, str] = {}
    for row in rows if isinstance(rows, list) else ():
        if isinstance(row, dict) and isinstance(row.get("id"), str) and SESSION_ID.fullmatch(row["id"]):
            code = socket_of(row)[1]
            if code is not None:
                found[row["id"]] = code
    return found


def parse_envelope(data: dict) -> tuple[list[dict], str | None]:
    """A remote's `{"sessions": [...], "errors": [...]}` (`remote sessions --json --with-errors`): the rows that are
    objects, and the text of the first error, or None where there is none. An error with no text is "", which is
    not None. Go writes an empty list as null, and so does this read it."""
    sessions, errors = data.get("sessions"), data.get("errors")
    rows = [row for row in sessions if isinstance(row, dict)] if isinstance(sessions, list) else []
    if errors is None or errors == []:
        return rows, None
    first = errors[0] if isinstance(errors, list) else errors
    text = first.get("error") if isinstance(first, dict) else first
    return rows, text if isinstance(text, str) else ""


def is_positron(session: Session | None, host: str, positron_hosts: tuple[str, ...]) -> bool:
    """Whether an item's text is Positron's (§13.13): its session is in the Positron group or a group under it, or its
    host is a Positron-only one. When the gateway cannot tell it is Positron's: the catalog lacks the session, or
    its row names no group."""
    if session is None or not session.group:
        return True
    return session.group == "Positron" or session.group.startswith("Positron/") or host in positron_hosts


def present(session: Session, now: float) -> bool:
    """Whether John is at the session (§9.2): one of its viewers was active under a minute ago. A stamp a minute or
    more ahead of `now` is no activity, so that a bad clock cannot hold a notification back for good."""
    return any(abs(now - activity) < PRESENT_WITHIN_S for activity in session.viewer_activity)


def _listing(rows: object, host: str, remote: str | None) -> dict[str, Session] | None:
    """The sessions of one listing by id. None when `rows` is no list, or lists rows of which none can be read, as
    after agent-deck changes its format: that is a listing that failed, not a listing of no sessions."""
    if not isinstance(rows, list):
        return None
    sessions: dict[str, Session] = {}
    parsed = False
    for row in rows:
        try:
            session = parse_session(row, host, remote)
        except ValueError:
            continue
        # A listing containing only private sessions is a successful empty listing.
        # Treating it as a read failure would keep their previous, public identities.
        parsed = True
        if session.title and "huquq" in session.title.casefold():
            continue
        sessions[session.id] = session
    return sessions if parsed or not rows else None


def _real(path: object) -> str | None:
    """The real path of `path`, every link in it followed, for an absolute path; None for what is no text, for a
    path that is not absolute, which would be read from the gateway's own directory, and for one that cannot be
    read as a path at all."""
    if not isinstance(path, str) or not os.path.isabs(path):
        return None
    try:
        return os.path.realpath(path)
    except (OSError, ValueError):
        return None


def by_directory(sessions: dict[str, Session], rows: object, base: Path) -> tuple[dict[str, Session], dict[str, str]]:
    """`sessions`, a listing of hera's own as `_listing` read it from `rows`, with each conductor's session that
    agent-deck does not name read by its title and its directory (C3.7, CC-135; the coordinator's ruling of
    2026-12-04, amending the ruling on Task 35c), and what was read for each such conductor, by its name: FOUND,
    TWO_ROWS, PATH_DIFFERS or NO_DIRECTORY.

    agent-deck's own word comes first: a conductor that any row of the listing names by its `conductor_name` is that
    row's, and nothing is read for it here, whatever other rows are titled. For a conductor that no row names, the
    row that agent-deck's own bridge would take for it is its session (agent-deck 1.16.42,
    internal/session/conductor_bridge.py, `ensure_conductor_running`, which makes a conductor's session again with
    `agent-deck add`, and `add` never sets the flag that gives a row its `conductor_name`): the row titled exactly
    `conductor-<name>` whose `path`, as a real path, is exactly the conductor's own directory, `<base>/<name>`, as a
    real path, a directory that is there. Exactly one such row, else none; a title alone proves nothing, and a
    directory alone proves nothing. No row that agent-deck names for a conductor is ever read as another's, and no
    row of a remote's is read at all. The group is no part of the rule.

    The row found is returned with that conductor as its `conductor_name` and `by_directory` true, so that every
    reader of a row's conductor reads one thing (`executors.conductor.conductor_name_of` and those that share it);
    every other row is the listing's own, and `sessions` is not changed. A row's `path` is no field that a Session
    keeps (KEEP; SEC-11): it is read here, of `rows`, only for a row that bears the title of a conductor that no row
    names, the last row of its id as `_listing` keeps the last, compared, and kept nowhere. It reads the file
    system, the links of each path compared: call it off the event loop."""
    named = {session.conductor_name for session in sessions.values() if session.remote is None}
    titled: dict[str, list[Session]] = {}
    for session in sessions.values():
        if session.remote is not None or session.conductor_name or not session.title \
                or not session.title.startswith(_CONDUCTOR_TITLE):
            continue
        name = session.title[len(_CONDUCTOR_TITLE):]
        if _CONDUCTOR_NAME.fullmatch(name) and name not in named:
            titled.setdefault(name, []).append(session)
    if not titled:
        return sessions, {}
    wanted = {session.id for those in titled.values() for session in those}
    paths: dict[str, object] = {}
    for row in rows if isinstance(rows, list) else ():
        row_id = row.get("id") if isinstance(row, dict) else None
        if isinstance(row_id, str) and row_id in wanted:
            paths[row_id] = row.get("path")
    read, verdicts = dict(sessions), {}
    for name, those in titled.items():
        home = _real(str(base / name))
        if home is None or not os.path.isdir(home):
            verdicts[name] = NO_DIRECTORY
            continue
        there = [session for session in those if _real(paths.get(session.id)) == home]
        verdicts[name] = FOUND if len(there) == 1 else TWO_ROWS if there else PATH_DIFFERS
        if len(there) == 1:
            read[there[0].id] = replace(there[0], conductor_name=name, by_directory=True)
    return read, verdicts


def _remote_names(data: object) -> list[str] | None:
    """The names `remote list --json` gave, each once, in order; None if it gave no list."""
    if not isinstance(data, list):
        return None
    names = (row.get("name") for row in data if isinstance(row, dict))
    return list(dict.fromkeys(name for name in names if isinstance(name, str) and _REMOTE_NAME.fullmatch(name)))


def _remote_destinations(data: object) -> dict[str, str]:
    """Where ssh reaches each remote that `remote list --json` names, its row's `host` (`host` or `user@host`), by
    the remote's name: what agent-deck's own calls of the remote go to. A row with no such text gives none."""
    rows = [row for row in data if isinstance(row, dict)] if isinstance(data, list) else []
    return {row["name"]: row["host"] for row in rows if isinstance(row.get("name"), str)
            and _REMOTE_NAME.fullmatch(row["name"]) and isinstance(row.get("host"), str) and row["host"]}


def _remote_listing(result: RunResult, name: str) -> dict[str, Session] | None:
    """A remote's sessions by id; None when its call failed: it did not exit 0, printed no envelope, reported an error,
    or printed an envelope that cannot be read, as after agent-deck changes its format. Such an envelope has no
    `sessions`, a `sessions` that is no list, or a list of which no row can be read (`_listing`). agent-deck always
    writes `sessions` as a list, so none of these is a remote with no sessions; only a null, which is how Go writes an
    empty list, is read as an empty one."""
    if result.code != 0 or not isinstance(result.data, dict) or "sessions" not in result.data:
        return None
    _, error = parse_envelope(result.data)
    if error is not None:
        return None
    # The raw rows, not parse_envelope's: it drops what is no object, and with that the sign that none could be read.
    rows = result.data["sessions"]
    return _listing([] if rows is None else rows, name, name)


def _own_names(result: RunResult) -> dict[str, tuple[str, str | None]] | None:
    """The tmux session's name of each session that a remote's own listing names (`remote <name> list --json`, the
    remote's `list --json` as it prints it: a list of rows), with the name of its tmux server's socket, None for
    the default server, by the session's id; None for a call that failed: it did not exit 0, or printed no list.
    Of a row only `id`, `tmux_session` and `tmux_socket_name` are read, never its `command` (SEC-11; CC-182), and
    a name is kept only in the form that tmux may be given (`ids.TMUX_NAME`); a row that is no object, or has no
    such id or name, gives none, and so does one whose socket's name is out of its form (`socket_of`): its session
    is on a server that the gateway will not name."""
    if result.code != 0 or not isinstance(result.data, list):
        return None
    names: dict[str, tuple[str, str | None]] = {}
    for row in result.data:
        if not isinstance(row, dict):
            continue
        session_id, name = row.get("id"), row.get("tmux_session")
        socket, wrong = socket_of(row)
        if isinstance(session_id, str) and isinstance(name, str) and TMUX_NAME.fullmatch(name) and wrong is None:
            names[session_id] = (name, socket)
    return names


def _named(sessions: dict[str, Session], names: dict[str, tuple[str, str | None]] | None,
           before: dict[str, Session]) -> dict[str, Session]:
    """`sessions`, a remote's envelope's, each one that the envelope gave no tmux session's name given the one that
    the remote's own listing has for it, and its server's socket with it (`names`); where that listing failed
    (None), the name and the socket that the session had in the remote's last rows (`before`), so that one failed
    call takes no terminal away. A name that the envelope gave stands, with the socket that the envelope's own row
    named, and a listing that was read and does not name a session leaves it without one."""
    def name_of(session: Session) -> tuple[str | None, str | None]:
        if names is not None:
            return names.get(session.id, (None, None))
        return (before[session.id].tmux_session, before[session.id].tmux_socket) if session.id in before \
            else (None, None)

    def given(session: Session) -> Session:
        name, socket = name_of(session)
        return replace(session, tmux_session=name, tmux_socket=socket if name is not None else None)
    return {session_id: session if session.tmux_session is not None else given(session)
            for session_id, session in sessions.items()}


def _conductors_of(result: RunResult) -> tuple[bool, list[str]] | None:
    """What a `conductor status --json` call said, all that the gateway reads of it (the residual round's ruling on
    the conductor-status clause): whether conductors are enabled, its `enabled`, which only `false` denies, and the
    names of its conductors, each once, in agent-deck's order; None when it failed. A conductor's session, its title
    and whether it runs are the listing's, never this call's (`executors.conductor.conductor_session`), so nothing
    else of a row is read. agent-deck says `{"enabled": false}` alone while no conductor is set up, naming none; any
    other reply names its conductors, Go's empty list as null."""
    data = result.data
    if result.code != 0 or not isinstance(data, dict):
        return None
    enabled = data.get("enabled", True)
    if not isinstance(enabled, bool):
        return None
    if "conductors" not in data:
        return (False, []) if enabled is False else None
    rows = data["conductors"]
    if rows is None:  # Go's empty list
        return enabled, []
    if not isinstance(rows, list):
        return None
    names = (row.get("name") for row in rows if isinstance(row, dict))
    return enabled, list(dict.fromkeys(name for name in names if isinstance(name, str)))


async def _every(source: str, refresh: Callable[[], Awaitable[None]], period: float, event: str) -> None:
    """Refresh, over and over, each round starting one `period` after the one before it started, or at once if that
    one ran longer. A remote that is down holds its round to the call's timeout, and the cadence of the others must
    not slip by it. A round that fails is logged as `event`."""
    loop = asyncio.get_running_loop()
    while True:
        started = loop.time()
        try:
            await refresh()
        except Exception as error:  # a round that fails leaves what the last one read, and the next one tries again
            log_event(event, source=source, error=type(error).__name__.lower())
        await asyncio.sleep(max(0.0, period - (loop.time() - started)))


BACK_WITHIN_S = 3600.0  # how long a session that a listing lacks is watched for its return (`Catalog._note_back`)
MISSED_MOST = 500  # the sessions so watched, the oldest dropped first


class Catalog:
    """What agent-deck lists, as of the last round that read it. A round that fails changes nothing but the host's
    state: its sessions stay as the last good listing left them, so that a failed call is never taken for sessions that
    ended. A session that a remote lists belongs to that remote, whatever hera lists under the same id, and whichever
    of the two was read last."""

    def __init__(self, cfg: Config, clock: Clock, run: Callable[..., Awaitable[RunResult]] = run_json) -> None:
        self._cfg, self._clock, self._run = cfg, clock, run
        self._local: dict[str, Session] = {}  # hera's last good listing
        self._remote: dict[str, dict[str, Session]] = {}  # each remote's, in the order agent-deck names them
        self._hosts: dict[str, HostState] = {}
        self._destinations: dict[str, str] = {}  # by remote: where ssh reaches it, as `remote list` last said
        self._conductors: list[str] = []  # the conductors' names, as `conductor status` last named them
        self._conductors_enabled = False  # whether it last said they are enabled; not before it has said
        self._conductors_at: float | None = None  # when `conductor status` was last read; None before it has been
        # By host and session id: when a got listing first lacked a session that the one before held, and how many
        # got listings have lacked it since (`_note_back`)
        self._missed: dict[tuple[str, str], tuple[float, int]] = {}
        # By conductor: what hera's last good listing gave for one that agent-deck named no row for (`by_directory`),
        # so that each reading is logged when it comes and when it changes, not at every listing
        self._by_directory: dict[str, str] = {}
        # by host, then session id: the code of a row whose socket's name is out of its form, as last logged
        self._bad_sockets: dict[str, dict[str, str]] = {}

    async def _call(self, args: list[str], timeout: float) -> RunResult:
        """agent-deck with `args`; in development with `launch.development_env`, so that it lists the fixture fleet."""
        return await self._run([self._cfg.agent_deck, *args], timeout=timeout, env=development_env(self._cfg))

    def _note(self, host: str, listed: bool, now: float) -> None:
        """Record that a listing of `host` was (or was not) got at `now`. `since` moves only when that changes."""
        before = self._hosts.get(host)
        since = before.since if before is not None and before.reachable == listed else now
        listed_at = now if listed else (before.listed_at if before is not None else None)
        self._hosts[host] = HostState(listed, since, listed_at)

    def _note_back(self, host: str, sessions: dict[str, Session], before: dict[str, Session], now: float) -> None:
        """Log a session of `host` that is back, in `sessions`, the listing got at `now`, after a run of got
        listings that lacked it; `before` is the host's last good listing. One line, `catalog.session_back`, by the
        session's id and its host, with the run's length in listings and the whole seconds from the first of them
        to this one: the gap that C1.8's rule 9 must not take for a session that ended, counted here since nothing
        else on hera keeps it (CC-126). A listing that was not got is never given here, so it neither counts nor
        ends a run. A session is watched for BACK_WITHIN_S, and MISSED_MOST of them at most."""
        for session_id in before.keys() - sessions.keys():
            self._missed.setdefault((host, session_id), (now, 0))
        for key in [key for key in self._missed if key[0] == host]:
            first, listings = self._missed[key]
            if key[1] in sessions:
                del self._missed[key]
                log_event("catalog.session_back", session=key[1], host=host, listings=listings,
                          seconds=int(now - first))
            elif now - first > BACK_WITHIN_S:
                del self._missed[key]
            else:
                self._missed[key] = (first, listings + 1)
        for old in list(self._missed)[:max(0, len(self._missed) - MISSED_MOST)]:
            del self._missed[old]

    async def refresh_local(self) -> None:
        """Read `agent-deck list --json`: hera's sessions, which it lists alone (§10.7). Its state and its sessions'
        host are keyed by the literal `hera`, as every item's host for a `local/` location is (`scanstate.host_of`),
        whatever the gateway's `name`, which is for display only (M12 of the whole-branch review)."""
        result = await self._call(["list", "--json"], LIST_TIMEOUT_S)
        sessions = _listing(result.data, HERA, None) if result.code == 0 else None
        if sessions is not None:
            sessions, verdicts = await asyncio.to_thread(by_directory, sessions, result.data,
                                                         self._cfg.conductor_dir)
            for name, code in verdicts.items():
                if self._by_directory.get(name) != code:
                    log_event("conductor.by_directory", conductor=name, code=code)
            self._by_directory = verdicts
            self._note_sockets(HERA, result.data)
            self._note_back(HERA, sessions, self._local, self._clock.now())
            self._local = sessions
        self._note(HERA, sessions is not None, self._clock.now())

    async def refresh_remotes(self) -> None:
        """Read each remote's sessions, one `remote sessions <name> --json --with-errors` call a remote, since the rows
        of its envelope do not name it; and, since those rows have no `tmux_session` (agent-deck 1.16.40), the
        remote's own listing beside it, `remote <name> list --json`, of which each session's tmux name alone is
        taken, with the name of its tmux server's socket (`_own_names`, `_named`; CC-182). The envelope alone says whether the remote was listed and which sessions
        it has; an own listing that fails changes neither. The calls run together, so that a remote that is slow
        or dead holds up no other. A remote that is no longer named is forgotten. Where `remote list` itself fails
        nothing is learned,
        and the remotes stay as they were: none at all after a start, and else each as its last listing left it, its
        `as_of` growing old. The contracts give that failure no place in the snapshot or in health (C3.7's Host is a
        remote that was listed; C10.1's `sources.catalog` is hera's listing), so it is logged, by the call's exit
        code and whether it timed out, at each round (M18 of the dashboard's whole-branch review)."""
        listed = await self._call(["remote", "list", "--json"], LIST_TIMEOUT_S)
        names = _remote_names(listed.data) if listed.code == 0 else None
        if names is None:
            log_event("catalog.remote_list_failed", code=listed.code, timed_out=listed.timed_out)
            return
        self._destinations = _remote_destinations(listed.data)
        async with asyncio.TaskGroup() as group:
            calls = [group.create_task(self._call(["remote", "sessions", name, "--json", "--with-errors"],
                                                  REMOTE_TIMEOUT_S)) for name in names]
            owns = [group.create_task(self._call(["remote", name, "list", "--json"], REMOTE_TIMEOUT_S))
                    for name in names]
        now = self._clock.now()
        rows: dict[str, dict[str, Session]] = {}
        for name, call, own in zip(names, calls, owns):
            sessions = _remote_listing(call.result(), name)
            before = self._remote.get(name, {})
            if sessions is not None:
                self._note_back(name, sessions, before, now)
            rows[name] = before if sessions is None else _named(sessions, _own_names(own.result()), before)
            if own.result().code == 0:
                self._note_sockets(name, own.result().data)
            self._note(name, sessions is not None, now)
        self._remote = rows
        for gone in self._hosts.keys() - {HERA, *names}:
            del self._hosts[gone]
        for key in [key for key in self._missed if key[0] not in (HERA, *names)]:
            del self._missed[key]

    def _note_sockets(self, host: str, rows: object) -> None:
        """Log each session of `host`'s listing `rows` whose tmux socket's name is out of its form (`bad_sockets`;
        CC-182), by its id and the fault's code and never the value: once, and again only where the code changes
        or the session was well in between. Such a session has no terminal for the gateway."""
        found, before = bad_sockets(rows), self._bad_sockets.get(host, {})
        for session_id, code in found.items():
            if before.get(session_id) != code:
                log_event("catalog.tmux_socket", host=host, session=session_id, code=code)
        self._bad_sockets[host] = found

    async def refresh_conductors(self) -> None:
        """Read `agent-deck conductor status --json`: whether conductors are enabled, and their names
        (`_conductors_of`). A call that fails leaves both as they were, and the time of the last read with them."""
        found = _conductors_of(await self._call(["conductor", "status", "--json"], LIST_TIMEOUT_S))
        if found is not None:
            self._conductors_enabled, self._conductors = found
            self._conductors_at = self._clock.now()

    async def run(self, stop: asyncio.Event) -> None:
        """Refresh until `stop` is set, or this is cancelled: hera's sessions every 10 s, the remotes every 60 s and the
        conductors every 30 s (§10.7), each as soon as it starts. A call in flight at the end is cancelled, which kills
        its child."""
        rounds = (("local", self.refresh_local, LOCAL_PERIOD_S), ("remotes", self.refresh_remotes, REMOTE_PERIOD_S),
                  ("conductors", self.refresh_conductors, CONDUCTOR_PERIOD_S))
        tasks = [asyncio.create_task(_every(source, refresh, period, "catalog.refresh_failed"))
                 for source, refresh, period in rounds]
        try:
            await stop.wait()
        finally:
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)

    def sessions(self) -> dict[str, Session]:
        """Every session known, by id, the remotes' over hera's."""
        merged = dict(self._local)
        for rows in self._remote.values():
            merged.update(rows)
        return merged

    def session(self, session_id: str) -> Session | None:
        return self.sessions().get(session_id)

    def by_host(self) -> list[tuple[str, list[Session]]]:
        """Each host of `hosts()` with its sessions: hera first, then each remote in agent-deck's order, then any
        other host; a host's sessions in its listing's order, the archived ones among them. Each session of
        `sessions()` is under one host, the one it has there: a session that a remote lists is left out of hera's."""
        mine = self.sessions()
        rows: dict[str, list[Session]] = {host: [] for host in (HERA, *self._remote, *self._hosts)}
        for listing in (self._local, *self._remote.values()):
            for session in listing.values():
                if mine[session.id] is session:
                    rows[session.host].append(session)
        return [(host, sessions) for host, sessions in rows.items() if host in self._hosts]

    def destination(self, host: str) -> str | None:
        """Where ssh reaches the remote `host`, as agent-deck's `remote list` last named it (`host` or `user@host`);
        None for hera, for a remote that is not named, and for one whose row gave none. The reader of Pi's session
        files reads a remote's through it (`readers.pinative`; C8.13)."""
        return self._destinations.get(host)

    def conductors_at(self) -> float | None:
        """The clock's time at the last `conductor status` read that was got; None before one."""
        return self._conductors_at

    def hosts(self) -> dict[str, HostState]:
        """Each host tried so far: hera, and each remote agent-deck names."""
        return dict(self._hosts)

    def set_hosts(self, hosts: dict[str, HostState]) -> None:
        """Take `hosts` as each host's state, in place of what the rounds have read: a seam for tests (Task 31), so
        that a host can stand unreachable without a round that fails. The sessions are left as they are."""
        self._hosts = dict(hosts)

    def conductors(self) -> list[str]:
        """Each conductor's name, in agent-deck's order, as `conductor status` last named them: the names alone, since a
        conductor's session is the listing's (`executors.conductor.conductor_session`; the residual round's ruling on
        the conductor-status clause)."""
        return list(self._conductors)

    def conductors_enabled(self) -> bool:
        """Whether `conductor status` last said that conductors are enabled; false before it has said."""
        return self._conductors_enabled

    def status_of_source(self) -> str:
        """The state of hera's listing, the catalog's source (C10.1's `sources.catalog`): `unreadable` where the last
        call failed or none has been made, `stale` where the last good listing is older than three periods, else
        `ok`. A remote's failure shows in `hosts()`."""
        state = self._hosts.get(HERA)
        if state is None or not state.reachable or state.listed_at is None:
            return "unreadable"
        return "stale" if self._clock.now() - state.listed_at > STALE_AFTER_S else "ok"
