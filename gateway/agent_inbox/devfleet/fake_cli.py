"""The development fleet's agent-deck (Task 39; Task 12b of the dashboard plan; contracts C4.6): `devbin/agent-deck`
runs `main`, which answers from the fixture fleet that `fleet.write_fleet` wrote, `<state>/fleet/fleet.json`, `<state>`
being `$AGENT_INBOX_STATE`, and reads and types into the fixture panes on the fleet's own tmux server alone. It takes
these calls, each as agent-deck takes it, with agent-deck's `-p default` before any, as the copy's transcript reader
passes it:

- `list --json`: hera's sessions, each row as agent-deck lists it, its live `status`, `substate` and
  `last_activity_at` (`talkback`, Task 11) merged over it;
- `session show --json <id>`: one of hera's sessions' rows, merged so;
- `session output --json [--if-version <v>] <id>`: its last response, its live `response` over fleet.json's: `content`,
  `timestamp`, when it was said, the live response's `response_at`, else the time that fleet.json's `outputs` gives
  it, and `content_version`, which names the session's transcript, not the response (C8.12): the size and the
  modification time of the file at the row's `transcript_path`, as agent-deck's does (`content_version`), so that
  it moves with any record appended, a response or not, and with nothing else; or only `{"unchanged": true}` with
  the version when `<v>` is the version it has. A session with no transcript, as every session has that the fleet
  only lists, on hera and on its remote, and one whose file is gone, answers without the key and is never
  `unchanged`. `--if-version` never comes with `--pane`;
- `session output --pane --json <id>`: its pane, escape sequences and all; for a session with no pane, one whose row
  has no `tmux_session`, as every session has that the fleet only lists, its last response as the pane's text, and
  tmux is not run;
- `session send --json --no-tag --message-file - -- <id>`, with `--no-wait` and `--require-input-prompt` before `--`
  as the gateway sends: refused, exit 2, for a session with no pane, before anything is read or typed; refused for a
  session whose live substate is `interactive-menu`, as agent-deck 1.16.38 refuses a send to an open menu, `delivery`
  `menu_open`, exit 1, before anything is read or typed; otherwise the text on stdin typed into its pane with `tmux
  send-keys -l`, then Enter, at once, as `--no-wait` types, into a pane whose prompt it does not read; then the text,
  exactly, appended to the session's transcript, or a Codex session's rollout, as a human prompt, and the session's
  reply after it as the assistant's turn that ends, the fixture steward's (`fixture_steward.respond`) or a scripted one
  (`talkback.scripted_reply`), and made its live `response`; and answered as agent-deck 1.16.38 answers a submitted
  send, `delivery` `submitted`, `submitted` true, untagged. A send to a Pi session, the fleet's dev-warden at a
  hold (`wardenfleet`), is typed the same and answered as agent-deck 1.16.40 answers one, whose composer it cannot
  read: `delivery` `unverified`, `submitted` false; nothing is written here, since that session's own pane writes
  what it was sent to its record (`wardenpanes.hold`). One send fails where its typing would begin, exit 1 with
  nothing on stdout, nothing typed and no record written, while the fleet's one-use switch is armed for its session
  (`<state>/fleet/send-fails/<id>`, which `fleet.fail_next_send` writes): that send takes the switch off again,
  and a send refused before that point leaves it armed. It is how the fleet shows a send whose outcome its caller
  cannot know, which the director's worker, having claimed its turn first, holds as `uncertain` (C8.4). And while
  the session is set to queue (`dev-fleet set <title> queue=on`; `queue_on`), a send that reaches its typing is
  answered as agent-deck 1.16.38 answers for a Claude session whose turn is running and whose composer is empty,
  which takes the line and queues it for the end of its turn (C8.6): the text is typed and entered as ever, `delivery`
  `queued`, `submitted` false, untagged, exit 0, and no record is written and nothing said until `queue=off` ends
  that turn (`end_turn`), when each queued text is John's prompt with the session's reply after it, in the order
  they came. A send that is refused before its typing is refused so whatever the queue. The three answers named
  above for agent-deck 1.16.38 are that version's, for which they were first read. Of what the gateway reads in a
  send's answer, agent-deck's source was read again for 1.16.39 and, on 2026-11-28, for 1.16.40: the deliveries that
  it reads as nothing typed are given where they were, and a refusal's JSON has gained fields that it does not read
  (the docstring of `test_agent_deck_refuses_the_conductor_routes_send_with_exit_2_before_it_types`,
  tests/test_e2e.py);
- `conductor status --json`: the conductors, the director's, each steward's and any other, with `enabled` fleet.json's
  `conductors_enabled`;
- `remote list --json`: `[{"name": <name>}]`, each of fleet.json's `remotes`;
- `remote sessions <name> --json --with-errors`: the envelope of that remote's rows, `{"sessions": [<row>],
  "errors": []}`, each row merged as hera's are; or, while fleet.json says the remote is not `reachable`,
  `{"sessions": null, "errors": [{"remote": <name>, "error": "<name> unreachable (development fleet)"}]}`, exit 0
  either way, as agent-deck reports a remote it could not reach;
- `remote <name> session output --json [--if-version <v>] <id>` and `remote <name> session output --pane --json
  <id>`: the two `session output` calls above for a session of that remote's rows, none of which has a pane; exit 1
  while the remote is not `reachable`, whatever session is named.

Anything else is refused with exit 2 before anything is typed, as agent-deck refuses it: a flag it does not know
(`--wait` above all); a remote the fleet lacks, and any other call through `remote <name>`, a send among them, each
whether or not the remote is `reachable`; and a session that the host asked does not list, which a remote that is not
`reachable` is never asked. Every call is refused so, with one line that names `dev-fleet down` and `dev-fleet up`,
while fleet.json is one that an earlier build wrote (`_fleet`). A send whose typing failed part way exits 1, and so
does a send to an open menu, with its JSON answer.

Its tmux runs with `TMUX_TMPDIR=<state>/tmux` and `TMUX` empty, `launch.development_env`'s two, since tmux dials the
socket that `TMUX` names before it looks in `TMUX_TMPDIR` (the coordinator's ruling on Task 17). And it answers nothing
while `<state>/tmux` is not a directory: tmux takes a `TMUX_TMPDIR` that resolves to none as unset and dials /tmp's
server, hera's live one, and the copy's own tmux calls that follow a listing, `Live.validate`'s among them, would go
there too. The gateway's own code types into no pane; this stand-in is the one exception the Global Constraints make,
on the fixture socket alone."""
import fcntl
import hashlib
import json
import os
import subprocess
import sys
import time
import uuid
from pathlib import Path

from agent_inbox.devfleet import codexpanes, fixture_steward, talkback

STATE_ENV = "AGENT_INBOX_STATE"
FLEET_FILE = Path("fleet") / "fleet.json"  # under the state directory
STEWARDS = Path("fleet") / "conductor"  # under the state directory: each steward's directory, `sources.stewards_dir`
# Under the state directory: the one-use switch that fails a send, a file named by the session's id while it is armed
# (`fleet.fail_next_send`). Nothing but `_send` reads it, and a fleet as written has none (`fleet.write_fleet`).
SEND_FAILS = Path("fleet") / "send-fails"
# Under the state directory: the queue of each session that is set to queue, a file named by the session's id while
# the session is working (`queue_on`), which holds the texts it queued since, a line of JSON each, until its turn ends
# (`end_turn`). Nothing but this module reads or writes one, and a fleet as written has none (`fleet.write_fleet`).
QUEUED = Path("fleet") / "queued"
TMUX_DIR = "tmux"  # under the state directory: the fleet's TMUX_TMPDIR, `cfg.tmux_tmpdir`
TMUX_TIMEOUT_S = 10
REFUSED = 2  # agent-deck's exit for a call it refuses before it types
FAILED = 1
# Each call's flags: whether it takes a value. A flag of none of these is refused.
OUTPUT_FLAGS = {"--json": False, "--pane": False, "--if-version": True}
SEND_FLAGS = {"--json": False, "--no-tag": False, "--message-file": True, "--no-wait": False,
              "--require-input-prompt": False}


class Refused(Exception):
    """A call refused before anything is typed: exit 2."""


class Failed(Exception):
    """A call that failed once it had begun: exit 1."""


class Unsent(Exception):
    """A send that agent-deck answers as not sent, nothing typed: its answer printed, exit 1."""

    def __init__(self, answer: dict) -> None:
        super().__init__(answer["error"])
        self.answer = answer


MENU_OPEN = {"success": False, "delivery": "menu_open", "error": "interactive menu open; no keys typed"}
UNREACHABLE = "{name} unreachable (development fleet)"  # the error of a remote that fleet.json says is not reachable
LIVE_ROW_KEYS = ("status", "substate", "last_activity_at")  # the live state merged over a session's row
FLEET_LISTS = ("sessions", "remotes", "conductors")  # fleet.json's keys that each hold a list


def content_version(transcript: Path) -> str | None:
    """The version of the session whose transcript is the file at `transcript`, in agent-deck's own form
    (`sources.VERSION`): `v1-<the first 8 hex of the SHA-256 of the path>-<the file's size>-<its modification time
    in ns>`. It names the transcript as it stands, not the response read from it (C8.12): any record appended moves
    it, a hook's or the harness's own among them, and the same words said again are another version by the record
    that says them. None where no file is there, for a session that then has no version."""
    try:
        stat = os.stat(transcript)
    except OSError:
        return None
    path = hashlib.sha256(str(transcript).encode("utf-8")).hexdigest()[:8]
    return f"v1-{path}-{stat.st_size}-{stat.st_mtime_ns}"


def tmux_env(state: Path) -> dict[str, str]:
    """The environment of a tmux call on the fleet's own server: the stand-in's own and `launch.development_env`'s two,
    which it cannot call, having no configuration to read: `TMUX_TMPDIR` the fleet's, `TMUX` empty."""
    return {**os.environ, "TMUX_TMPDIR": str(state / TMUX_DIR), "TMUX": ""}


SOCKET_KEY = "tmux_socket_name"  # a row's key for the tmux server it is on, as agent-deck lists it (CC-182)
# The name of the fleet's second tmux server, in the fleet's own tmux directory: the one that a fixture session is
# started on as agent-deck's window starts one (`dev-fleet warden --socket`). The stand-in types and reads there
# for a row that names it, as agent-deck finds its own socket, and for no other name.
WINDOW_SOCKET = "dev-fleet-gui"


def _server(row: dict) -> tuple[str, ...]:
    """tmux's words for the server that `row` is on: none for the fleet's own, `-L` and the fleet's second
    server's name for a row that names it. Any other name is refused: the stand-in reaches no server but the
    fleet's two."""
    name = row.get(SOCKET_KEY)
    if not name:
        return ()
    if name != WINDOW_SOCKET:
        raise Refused(f"{row.get('id')} is on a tmux server that is not the fleet's")
    return ("-L", WINDOW_SOCKET)


def _tmux(state: Path, *args: str) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(["tmux", *args], stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8",
                              errors="replace", env=tmux_env(state), timeout=TMUX_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise Failed(f"tmux could not be run: {type(error).__name__}") from None


def _state() -> Path:
    """The state directory, from AGENT_INBOX_STATE, once its tmux directory is there."""
    named = os.environ.get(STATE_ENV)
    if not named:
        raise Refused(f"{STATE_ENV} is unset")
    state = Path(named)
    if not (state / TMUX_DIR).is_dir():
        raise Refused(f"{state / TMUX_DIR} is not a directory, and tmux would reach the live server")
    return state


def _fleet(state: Path) -> dict:
    """fleet.json, as this build's `fleet.write_fleet` writes it. Refused for a file that is not there or is no JSON,
    and for one an earlier build wrote, which no call here could answer from without a fault: one that is no object,
    that lacks `remotes`, `conductors_enabled` or `mail`, or whose `sessions`, `remotes` or `conductors` is no list,
    or whose `outputs` holds anything but an object for each session, as the bare strings of the first fleet."""
    where = state / FLEET_FILE
    try:
        fleet = json.loads(where.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise Refused(f"no fixture fleet at {where}") from None
    if not (isinstance(fleet, dict) and all(isinstance(fleet.get(key), list) for key in FLEET_LISTS)
            and "conductors_enabled" in fleet and "mail" in fleet and isinstance(fleet.get("outputs"), dict)
            and all(isinstance(output, dict) for output in fleet["outputs"].values())):
        raise Refused(f"{where} is not a fleet this build wrote: run dev-fleet down, then dev-fleet up")
    return fleet


def _live_row(state: Path, row: dict) -> dict:
    """The session's row with its live `status`, `substate` and `last_activity_at` over it."""
    live = talkback.read_live(state, row["id"])
    return {**row, **{key: live[key] for key in LIVE_ROW_KEYS if key in live}}


def _row(state: Path, rows: list[dict], session_id: str) -> dict:
    """The row of `session_id` among `rows`, one host's, with its live state over it."""
    row = next((row for row in rows if row["id"] == session_id), None)
    if row is None:
        raise Refused(f"no session {session_id}")
    return _live_row(state, row)


def _remote(fleet: dict, name: str) -> dict:
    """The remote `name` of fleet.json's `remotes`: `{"name", "reachable", "sessions"}`."""
    remote = next((remote for remote in fleet["remotes"] if remote["name"] == name), None)
    if remote is None:
        raise Refused(f"no remote {name}")
    return remote


def _flags(args: list[str], known: dict[str, bool]) -> tuple[dict[str, str | bool], str]:
    """A call's flags, each with its value or True, and its one session id, after them or after `--`."""
    flags: dict[str, str | bool] = {}
    words = []
    rest = iter(args)
    for word in rest:
        if word == "--":
            words += list(rest)
        elif word.startswith("-"):
            if word not in known:
                raise Refused(f"unknown flag {word}")
            flags[word] = next(rest, None) if known[word] else True
            if flags[word] is None:
                raise Refused(f"{word} takes a value")
        else:
            words.append(word)
    if len(words) != 1:
        raise Refused("one session id is required")
    return flags, words[0]


def _output(state: Path, fleet: dict, args: list[str], remote: dict | None = None) -> dict:
    """`session output` with `args`, for a session of hera's, or of `remote`'s when the call came through one. A call
    that agent-deck would not take is refused before the remote is tried; a remote that is not reachable then fails
    it, whatever session it names. With `--pane`, a session that has a pane is read from it by tmux. Any other read
    is of the session's last response: its live one, said at its `response_at`, else fleet.json's own with its time;
    with `--pane`, it stands as the pane's text of a session that has none, and tmux is not run. Its version is its
    transcript's (`content_version`), taken before the response is read: a reply of the stand-in's own send, the
    response of `fleet.declare` and a pane's own answer to its menu or dialog (`panes._answer`), the three that say
    a response, are each the live response before they are a record (`_talk_back`), so one that lands between the
    two reads is read under the older version, and read again whole at the next call, and never left `unchanged`
    under the newer one with the words it replaced. A row with no `transcript_path`, or whose file is missing,
    answers without `content_version`, and never `unchanged`."""
    flags, session_id = _flags(args, OUTPUT_FLAGS)
    if "--json" not in flags:
        raise Refused("--json is required")
    if "--pane" in flags and "--if-version" in flags:
        raise Refused("--if-version is not taken with --pane")
    if remote is not None and not remote["reachable"]:
        raise Failed(UNREACHABLE.format(name=remote["name"]))
    row = _row(state, fleet["sessions"] if remote is None else remote["sessions"], session_id)
    if "--pane" in flags and row.get("tmux_session"):
        done = _tmux(state, *_server(row), "capture-pane", "-p", "-e", "-t", row["tmux_session"])
        if done.returncode:
            raise Failed(f"the pane of {session_id} could not be captured")
        return {"success": True, "session_id": session_id, "role": "pane", "content": done.stdout}
    version = content_version(Path(row["transcript_path"])) if row.get("transcript_path") else None
    live, written = talkback.read_live(state, session_id), fleet["outputs"][session_id]
    content = live.get("response", written["content"])
    if "--pane" in flags:
        return {"success": True, "session_id": session_id, "role": "pane", "content": content}
    if version is not None and flags.get("--if-version") == version:
        return {"success": True, "unchanged": True, "content_version": version}
    return {"success": True, "session_id": session_id, "session_title": row["title"], "role": "assistant",
            "content": content, **({} if version is None else {"content_version": version}),
            "timestamp": live.get("response_at", written["timestamp"])}


def _send(state: Path, fleet: dict, args: list[str]) -> dict:
    flags, session_id = _flags(args, SEND_FLAGS)
    if "--json" not in flags or "--no-tag" not in flags or flags.get("--message-file") != "-":
        raise Refused("a send is --json --no-tag --message-file -")
    row = _row(state, fleet["sessions"], session_id)
    if not row.get("tmux_session"):
        raise Refused(f"{session_id} has no pane to type into")
    if talkback.live_substate(state, session_id, row) == "interactive-menu":
        raise Unsent(MENU_OPEN)
    text = sys.stdin.buffer.read().decode("utf-8")
    if not text:
        raise Refused("the message is empty")
    target, server = row["tmux_session"], _server(row)
    if _tmux(state, *server, "has-session", "-t", target).returncode:
        raise Refused(f"the pane of {session_id} is gone")
    if _fails_once(state, session_id):
        raise Failed(f"the send to {session_id} was failed by the fleet's one-use switch; nothing was typed")
    if (_tmux(state, *server, "send-keys", "-t", target, "-l", "--", text).returncode
            or _tmux(state, *server, "send-keys", "-t", target, "Enter").returncode):
        raise Failed(f"typing into the pane of {session_id} failed")
    sent = {"success": True, "session_id": session_id, "session_title": row["title"], "message": text, "tagged": False}
    if row.get("tool") == "pi":  # as agent-deck 1.16.40 answers a send to a Pi session, whose composer it cannot read;
        # the pane's own program writes what was typed to the session's record (`wardenpanes.hold`)
        return {**sent, "delivery": "unverified", "submitted": False, "confirmation": "unknown", "transport": "tmux"}
    if _queued(state, session_id, text):
        return {**sent, "delivery": "queued", "submitted": False}
    _talk_back(state, row, text)
    return {**sent, "delivery": "submitted", "submitted": True, "confirmation": "confirmed"}


def _fails_once(state: Path, session_id: str) -> bool:
    """Whether the fleet's one-use switch is armed for the session `session_id`, one that the fleet lists, and the
    switch off from here on: its file's removal is the taking, so of two sends at once one fails and one is typed."""
    try:
        (state / SEND_FAILS / session_id).unlink()
    except OSError:
        return False
    return True


def queue_on(state: Path, session_id: str) -> None:
    """The session `session_id` set to queue, as a Claude session whose turn is running: its queue made, empty, mode
    0600 in a directory of mode 0700, where it has none. One that is queueing already keeps what it queued."""
    directory = state / QUEUED
    directory.mkdir(mode=0o700, exist_ok=True)
    directory.chmod(0o700)
    os.close(os.open(directory / session_id, os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600))


def _queued(state: Path, session_id: str, text: str) -> bool:
    """Whether the session's queue took `text`, which was typed into its pane: true while the session is set to queue,
    the text then the queue's last line; false for a session that is not, and nothing is written. The line is written
    under the file's lock, and only into a queue that still stands, so that of a send and an `end_turn` at once the
    text is either a prompt of the turn that ended or a send that was not queued, and never lost between them."""
    try:
        fd = os.open(state / QUEUED / session_id, os.O_WRONLY | os.O_APPEND)
    except OSError:
        return False
    with os.fdopen(fd, "a", encoding="utf-8") as queue:
        fcntl.flock(queue, fcntl.LOCK_EX)
        if os.fstat(queue.fileno()).st_nlink == 0:  # the turn ended while this send waited for the lock
            return False
        queue.write(json.dumps(text) + "\n")
    return True


def end_turn(state: Path, row: dict) -> int:
    """The turn of the session of `row` ended, and the session set to queue no longer (`dev-fleet set <title>
    queue=off`): its queue removed, and each text it held taken up as Claude takes a queued line at the end of its
    turn, John's prompt with the session's reply after it in its transcript and the reply its live response
    (`_talk_back`), in the order the texts came. How many it took up: 0 for a session that was not queueing, and
    nothing is written."""
    try:
        queue = (state / QUEUED / row["id"]).open(encoding="utf-8")
    except OSError:
        return 0
    with queue:
        fcntl.flock(queue, fcntl.LOCK_EX)
        if os.fstat(queue.fileno()).st_nlink == 0:  # another `end_turn` took it while this one waited for the lock
            return 0
        texts = [json.loads(line) for line in queue.read().splitlines()]
        (state / QUEUED / row["id"]).unlink()
    for text in texts:
        _talk_back(state, row, text)
    return len(texts)


def _first_response(state: Path, row: dict) -> str | None:
    """The first response of the session of `row`, as the fleet wrote it: its `content` in fleet.json's `outputs`,
    which no response of the session's rewrites; None for a session that the file gives none."""
    written = _fleet(state)["outputs"].get(row["id"])
    content = written.get("content") if isinstance(written, dict) else None
    return content if isinstance(content, str) else None


def _talk_back(state: Path, row: dict, text: str) -> None:
    """The prompt `text`, exactly, and the session's reply to it, appended to its transcript, the reply its live
    `response`: the steward's from its files (`fixture_steward`), any other's the next of its scripted ones, counted
    from the last time the session said its first response (`talkback.replies_given`). The
    reply is the live response before it is a record, so that no `session output` finds the transcript's new
    version over the response it had before (`_output`). A Codex session's go to its rollout, in Codex's lines."""
    now = time.time()
    if row.get("tool") == "codex":
        reply = talkback.scripted_reply(row["title"], 0)
        talkback.write_live(state, row["id"], response=reply)
        return talkback.append(codexpanes.record_of(state, row), codexpanes.talked(str(uuid.uuid4()), text, reply, now))
    transcript = Path(row["transcript_path"])
    if row.get("conductor_name"):
        reply = fixture_steward.respond(state / STEWARDS / row["conductor_name"], text, now)
    else:
        reply = talkback.scripted_reply(row["title"],
                                        talkback.replies_given(transcript, row["title"], _first_response(state, row)))
    thread = row["claude_session_id"]
    prompt = talkback.user_record(text, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    said = talkback.assistant_record([{"type": "text", "text": reply}], parent=prompt["uuid"], session_uuid=thread,
                                     now=now)
    talkback.write_live(state, row["id"], response=reply)
    talkback.append(transcript, [prompt, said])


def _answer(state: Path, fleet: dict, args: list[str]) -> object:
    if args[:2] == ["-p", "default"]:  # the one profile there is
        args = args[2:]
    if args == ["list", "--json"]:
        return [_live_row(state, row) for row in fleet["sessions"]]
    if len(args) == 4 and args[:3] == ["session", "show", "--json"]:
        return _row(state, fleet["sessions"], args[3])
    if args[:2] == ["session", "output"]:
        return _output(state, fleet, args[2:])
    if args[:2] == ["session", "send"]:
        return _send(state, fleet, args[2:])
    if args == ["conductor", "status", "--json"]:
        return {"enabled": fleet["conductors_enabled"], "conductors": fleet["conductors"]}
    if args == ["remote", "list", "--json"]:
        return [{"name": remote["name"]} for remote in fleet["remotes"]]
    if len(args) == 5 and args[:2] == ["remote", "sessions"] and args[3:] == ["--json", "--with-errors"]:
        remote = _remote(fleet, args[2])
        if not remote["reachable"]:
            return {"sessions": None,
                    "errors": [{"remote": remote["name"], "error": UNREACHABLE.format(name=remote["name"])}]}
        return {"sessions": [_live_row(state, row) for row in remote["sessions"]], "errors": []}
    if args[:1] == ["remote"] and args[2:4] == ["session", "output"]:
        return _output(state, fleet, args[4:], _remote(fleet, args[1]))
    raise Refused(f"not a call the development fleet takes: {' '.join(args)}")


def main(argv: list[str]) -> int:
    """agent-deck's call `argv`, answered on stdout as JSON; 0, or 2 for a call refused, 1 for one that failed, with
    nothing on stdout, or for a send to an open menu, with its answer."""
    try:
        state = _state()
        answer = _answer(state, _fleet(state), list(argv))
    except Refused as refusal:
        print(f"agent-deck (development fleet): {refusal}", file=sys.stderr)
        return REFUSED
    except Failed as failure:
        print(f"agent-deck (development fleet): {failure}", file=sys.stderr)
        return FAILED
    except Unsent as unsent:
        print(json.dumps(unsent.answer))
        return FAILED
    print(json.dumps(answer))  # ASCII, its other characters escaped: no locale can change it
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
