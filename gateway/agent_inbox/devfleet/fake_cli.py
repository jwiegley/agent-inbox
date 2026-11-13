"""The development fleet's agent-deck (Task 39): `devbin/agent-deck` runs `main`, which answers from the fixture fleet
that `fleet.write_fleet` wrote, `<state>/fleet/fleet.json`, `<state>` being `$AGENT_INBOX_STATE`, and reads and types
into the fixture panes on the fleet's own tmux server alone. It takes these calls, each as agent-deck takes it, with
agent-deck's `-p default` before any, as the copy's transcript reader passes it:

- `list --json`: the sessions, each row as agent-deck lists it, its live `status`, `substate` and `last_activity_at`
  (`talkback`, Task 11) merged over it;
- `session show --json <id>`: one session's row, merged so;
- `session output --json [--if-version <v>] <id>`: its last response, its live `response` over fleet.json's, `content`
  and `content_version`, or only `{"unchanged": true}` with the version when `<v>` is the version it has;
  `--if-version` never comes with `--pane`;
- `session output --pane --json <id>`: its pane, escape sequences and all;
- `session send --json --no-tag --message-file - -- <id>`, with `--no-wait` and `--require-input-prompt` before `--`
  as the gateway sends: refused for a session whose live substate is `interactive-menu`, as agent-deck 1.16.38 refuses
  a send to an open menu, `delivery` `menu_open`, exit 1, before anything is read or typed; otherwise the text on
  stdin typed into its pane with `tmux send-keys -l`, then Enter, at once, as `--no-wait` types, into a pane whose
  prompt it does not read; then the text, exactly, appended to the session's transcript as a human prompt, and the
  session's reply after it as the assistant's turn that ends, the fixture steward's (`fixture_steward.respond`) or a
  scripted one (`talkback.scripted_reply`), and made its live `response`; and answered as agent-deck 1.16.38 answers
  a submitted send, `delivery` `submitted`, `submitted` true, untagged;
- `conductor status --json`: the steward's conductor;
- `remote list --json`: `[]`, the fleet having no remote.

Anything else, a flag it does not know among them (`--wait` above all), and a session the fleet lacks, are refused
with exit 2 before anything is typed, as agent-deck refuses them; a send whose typing failed part way exits 1, and so
does a send to an open menu, with its JSON answer.

Its tmux runs with `TMUX_TMPDIR=<state>/tmux` and `TMUX` empty, `launch.development_env`'s two, since tmux dials the
socket that `TMUX` names before it looks in `TMUX_TMPDIR` (the coordinator's ruling on Task 17). And it answers nothing
while `<state>/tmux` is not a directory: tmux takes a `TMUX_TMPDIR` that resolves to none as unset and dials /tmp's
server, hera's live one, and the copy's own tmux calls that follow a listing, `Live.validate`'s among them, would go
there too. The gateway's own code types into no pane; this stand-in is the one exception the Global Constraints make,
on the fixture socket alone."""
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from agent_inbox.devfleet import fixture_steward, talkback

STATE_ENV = "AGENT_INBOX_STATE"
FLEET_FILE = Path("fleet") / "fleet.json"  # under the state directory
STEWARDS = Path("fleet") / "conductor"  # under the state directory: each steward's directory, `sources.stewards_dir`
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
LIVE_ROW_KEYS = ("status", "substate", "last_activity_at")  # the live state merged over a session's row


def content_version(content: str) -> str:
    """The version of a last response, as agent-deck names the transcript's state it was read from."""
    return hashlib.sha256(content.encode("utf-8")).hexdigest()[:16]


def tmux_env(state: Path) -> dict[str, str]:
    """The environment of a tmux call on the fleet's own server: the stand-in's own and `launch.development_env`'s two,
    which it cannot call, having no configuration to read: `TMUX_TMPDIR` the fleet's, `TMUX` empty."""
    return {**os.environ, "TMUX_TMPDIR": str(state / TMUX_DIR), "TMUX": ""}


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
    try:
        return json.loads((state / FLEET_FILE).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise Refused(f"no fixture fleet at {state / FLEET_FILE}") from None


def _live_row(state: Path, row: dict) -> dict:
    """The session's row with its live `status`, `substate` and `last_activity_at` over it."""
    live = talkback.read_live(state, row["id"])
    return {**row, **{key: live[key] for key in LIVE_ROW_KEYS if key in live}}


def _row(state: Path, fleet: dict, session_id: str) -> dict:
    row = next((row for row in fleet["sessions"] if row["id"] == session_id), None)
    if row is None:
        raise Refused(f"no session {session_id}")
    return _live_row(state, row)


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


def _output(state: Path, fleet: dict, args: list[str]) -> dict:
    flags, session_id = _flags(args, OUTPUT_FLAGS)
    if "--json" not in flags:
        raise Refused("--json is required")
    row = _row(state, fleet, session_id)
    if "--pane" in flags:
        if "--if-version" in flags:
            raise Refused("--if-version is not taken with --pane")
        done = _tmux(state, "capture-pane", "-p", "-e", "-t", row["tmux_session"])
        if done.returncode:
            raise Failed(f"the pane of {session_id} could not be captured")
        return {"success": True, "session_id": session_id, "role": "pane", "content": done.stdout}
    content = talkback.read_live(state, session_id).get("response", fleet["outputs"][session_id]["content"])
    version = content_version(content)
    if flags.get("--if-version") == version:
        return {"success": True, "unchanged": True, "content_version": version}
    return {"success": True, "session_id": session_id, "session_title": row["title"], "role": "assistant",
            "content": content, "content_version": version}


def _send(state: Path, fleet: dict, args: list[str]) -> dict:
    flags, session_id = _flags(args, SEND_FLAGS)
    if "--json" not in flags or "--no-tag" not in flags or flags.get("--message-file") != "-":
        raise Refused("a send is --json --no-tag --message-file -")
    row = _row(state, fleet, session_id)
    if talkback.live_substate(state, session_id, row) == "interactive-menu":
        raise Unsent(MENU_OPEN)
    text = sys.stdin.buffer.read().decode("utf-8")
    if not text:
        raise Refused("the message is empty")
    target = row["tmux_session"]
    if _tmux(state, "has-session", "-t", target).returncode:
        raise Refused(f"the pane of {session_id} is gone")
    if (_tmux(state, "send-keys", "-t", target, "-l", "--", text).returncode
            or _tmux(state, "send-keys", "-t", target, "Enter").returncode):
        raise Failed(f"typing into the pane of {session_id} failed")
    _talk_back(state, row, text)
    return {"success": True, "session_id": session_id, "session_title": row["title"], "message": text,
            "tagged": False, "delivery": "submitted", "submitted": True, "confirmation": "confirmed"}


def _talk_back(state: Path, row: dict, text: str) -> None:
    """The prompt `text`, exactly, and the session's reply to it, appended to its transcript, the reply its live
    `response`: the steward's from its files (`fixture_steward`), any other's the next of its scripted ones."""
    transcript = Path(row["transcript_path"])
    now = time.time()
    if row.get("conductor_name"):
        reply = fixture_steward.respond(state / STEWARDS / row["conductor_name"], text, now)
    else:
        reply = talkback.scripted_reply(row["title"], talkback.replies_given(transcript, row["title"]))
    thread = row["claude_session_id"]
    prompt = talkback.user_record(text, parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)
    said = talkback.assistant_record([{"type": "text", "text": reply}], parent=prompt["uuid"], session_uuid=thread,
                                     now=now)
    talkback.append(transcript, [prompt, said])
    talkback.write_live(state, row["id"], response=reply)


def _answer(state: Path, fleet: dict, args: list[str]) -> object:
    if args[:2] == ["-p", "default"]:  # the one profile there is
        args = args[2:]
    if args == ["list", "--json"]:
        return [_live_row(state, row) for row in fleet["sessions"]]
    if len(args) == 4 and args[:3] == ["session", "show", "--json"]:
        return _row(state, fleet, args[3])
    if args[:2] == ["session", "output"]:
        return _output(state, fleet, args[2:])
    if args[:2] == ["session", "send"]:
        return _send(state, fleet, args[2:])
    if args == ["conductor", "status", "--json"]:
        return {"enabled": True, "conductors": fleet["conductors"]}
    if args == ["remote", "list", "--json"]:
        return []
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
