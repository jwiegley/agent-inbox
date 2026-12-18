"""The fixture fleet's talking back (Task 11; the coordinator's ruling 9 of phase 2): what a fixture session says and
does once John writes to it, kept where agent-deck's stand-in (`fake_cli`) answers from, so that the development
gateway reads the session as agent-deck and the copy's transcript reader would read a real one.

- Each session's live state, `<state>/fleet/live/<id>.json`: its `status`, `substate`, `last_activity_at` and last
  `response`, each merged over its row of fleet.json, which stays as `fleet.write_fleet` wrote it or as `dev-fleet
  set` changed it since (`fleet.set_session`, which takes the live `status` and `substate` out again with
  `clear_live`, so that the row it wrote is the one listed). `live_substate` is the one reading of the session's
  substate now. With them, `response_at`, when that response was said, which `write_live` stamps and no caller
  gives; the `form` in which the session's menu or dialog was last opened again (`fleet.rearm_menu`), null for
  its own, which no row shows and `fleet.up` starts a lacking pane by; and `step`, the step of a form's pane, null or
  absent for a session that draws none, which nothing but a form's pane writes (`panes.form`) and nothing reads but
  `fleet.questions`, and that only while the session's substate is `interactive-menu`.
- Its transcript's records, as Claude writes them: a human prompt, and the assistant's turn that answers it.
- The scripted replies of the fixture sessions that are not the steward, whose answers are `fixture_steward`'s.

It uses the standard library alone, since the pane programs import it as a script (`panes`)."""
import json
import os
import tempfile
import time
import uuid
from pathlib import Path

LIVE = Path("fleet") / "live"  # under the state directory
LIVE_KEYS = ("status", "substate", "last_activity_at", "response", "response_at", "form", "step")

# Each fixture session's replies, by its title, in the order a session gives them, going round once all are given.
# Each of dev-prose's asks something, a sentence of it ending in a question mark. A chat that a discussion binds
# stays in the stream, and comes back to it, only while its newest agent turn answers a message that John sent from
# the app, as these do where the app sent what they answer, or asks a question that needs his own written answer,
# which none of these is (the contracts' C1.8, rule 11; J93); a page of the scanner's that ends in a yes or no shows
# its chat as before. dev-prose is the session that the fleet binds one to (`fleet.bind_discussion`). Only its
# second ends with its question: that one the scanner's stand-in pages again (`fleet.questions`, which pages a
# response that ends with a question mark), as it did before the rule; the first and the third ask in their middle,
# so that no pass pages them and neither brings a chat back by a page.
SCRIPTED: dict[str, tuple[str, ...]] = {
    "dev-prose": (
        "Append speed it is: the buffered path stays, and a clean stop flushes it, so only a crash can lose a record. "
        "Is that the trade you want? Say so and it stays as it is.",
        "The flush on stop is in. Should the buffer also flush every five seconds, or only on stop?",
        "Done: the fixture store's append path is settled. Is there more to weigh here? The store is yours again.",
    ),
    "dev-menu": (
        "Noted. The evaluation runs with the policy you chose.",
        "The lanes are evaluated; nothing was skipped.",
    ),
}
_ANY = ("Noted.",)  # the replies of a fixture session that SCRIPTED does not name


def replace_text(path: Path, text: str) -> None:
    """Make `text` the file at `path`, mode 0600: written whole beside it, then renamed over it, so that a reader finds
    the old file or the new one and never a part."""
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            os.fchmod(f.fileno(), 0o600)
            f.write(text)
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


def _live(state: Path, session_id: str) -> Path:
    if not session_id or "/" in session_id or session_id.startswith("."):
        raise ValueError(f"not a session id: {session_id!r}")
    return state / LIVE / f"{session_id}.json"


def read_live(state: Path, session_id: str) -> dict:
    """The session's live state; `{}` while nothing has written one."""
    try:
        return json.loads(_live(state, session_id).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def write_live(state: Path, session_id: str, *, said_at: float | None = None, **fields) -> None:
    """`fields`, each of LIVE_KEYS but `response_at`, merged into the session's live state, which is written whole by
    temp file and rename, mode 0600, into `<state>/fleet/live`, which `fleet.write_fleet` makes. A `response` is
    stamped: its `response_at` is the wall clock's time now, or `said_at`, Unix seconds, where the caller says when
    the response was said (`fleet.declare`, whose response follows its record by a second), as a transcript's record
    time (`_timestamp`), so that whoever reads the response reads when it was said. The stamp itself is given by no
    caller: one that names `response_at` is a ValueError, as a key that is no live key is, and as a `said_at` with
    no response to stamp, and nothing is written."""
    unknown = set(fields) - set(LIVE_KEYS)
    if unknown:
        raise ValueError(f"not a live key: {', '.join(sorted(unknown))}")
    if "response_at" in fields:
        raise ValueError("response_at is stamped with a response, and given by no caller")
    if said_at is not None and "response" not in fields:
        raise ValueError("said_at is the time of a response, and none is given")
    if "response" in fields:
        fields["response_at"] = _timestamp(time.time() if said_at is None else said_at)
    replace_text(_live(state, session_id), json.dumps({**read_live(state, session_id), **fields}))


def clear_live(state: Path, session_id: str, keys: tuple[str, ...]) -> None:
    """`keys`, each of LIVE_KEYS, taken out of the session's live state, which is then written whole, as `write_live`
    writes it, so that the session reads its row's own for each again. Nothing is written when it holds none of
    them, as while the session has no live state. A key that is no live key is a ValueError, and nothing is
    written."""
    unknown = set(keys) - set(LIVE_KEYS)
    if unknown:
        raise ValueError(f"not a live key: {', '.join(sorted(unknown))}")
    live = read_live(state, session_id)
    kept = {key: value for key, value in live.items() if key not in keys}
    if len(kept) != len(live):
        replace_text(_live(state, session_id), json.dumps(kept))


def live_substate(state: Path, session_id: str, row: dict) -> str | None:
    """The session's substate now: its live state's, else that of its row in fleet.json, so that a session whose pane
    has written no live state yet reads its static one; None for a row that names none, as one that `dev-fleet set`
    wrote with `substate=none`."""
    return read_live(state, session_id).get("substate") or row.get("substate")


def append(transcript: Path, records: list[dict]) -> None:
    """`records` appended to the transcript, one JSON line each, in one write."""
    with transcript.open("a", encoding="utf-8") as f:
        f.write("".join(json.dumps(record) + "\n" for record in records))


def last_uuid(transcript: Path) -> str | None:
    """The `uuid` of the transcript's last record that has one, the parent of the next; None when there is none."""
    try:
        lines = transcript.read_text(encoding="utf-8").splitlines()
    except FileNotFoundError:
        return None
    for line in reversed(lines):
        if line.strip() and isinstance(record := json.loads(line), dict) and record.get("uuid"):
            return record["uuid"]
    return None


def _timestamp(now: float) -> str:
    """Claude's record time: UTC, whole milliseconds, then Z (the gateway's `clock.ts`)."""
    ms = round(now * 1000)
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ms // 1000)) + f".{ms % 1000:03d}Z"


def _record(kind: str, message: dict, parent: str | None, session_uuid: str, now: float) -> dict:
    return {"type": kind, "uuid": str(uuid.uuid4()), "parentUuid": parent, "sessionId": session_uuid,
            "isSidechain": False, "timestamp": _timestamp(now), "message": message}


def user_record(text: str | list, *, parent: str, session_uuid: str, now: float) -> dict:
    """A user record: a human prompt when `text` is a string, else its content blocks, such as a tool_result."""
    return _record("user", {"role": "user", "content": text}, parent, session_uuid, now)


def assistant_record(content: list, *, parent: str, session_uuid: str, now: float, stop: str = "end_turn") -> dict:
    """An assistant record of one message, its own `msg_` id, whose `stop` ends the turn (`end_turn`) or waits on a
    tool (`tool_use`)."""
    message = {"role": "assistant", "id": "msg_" + uuid.uuid4().hex, "type": "message", "content": content,
               "stop_reason": stop}
    return _record("assistant", message, parent, session_uuid, now)


def scripted_reply(title: str, n: int) -> str:
    """The fixture session `title`'s reply to the `n`th message sent to it, counted from 0."""
    replies = SCRIPTED.get(title, _ANY)
    return replies[n % len(replies)]


def replies_given(transcript: Path, title: str, first: str | None = None) -> int:
    """How many of `title`'s scripted replies its transcript holds: the `n` of its next. With `first`, the session's
    first response as the fleet wrote it, they are counted from the transcript's last turn of the session's that
    says those words whole: the first record that the fleet writes says them, so a session that has not said them
    since counts every reply it gave; and one that says them again (`dev-fleet later <title>` with those words,
    unposted or not) gives its replies from the first again, as a fleet just started does. That is how the suite
    of the browser's tests puts a session back between two of its files, whose cases else met whichever reply the
    files before them had left next (the contracts' C4.6; CC-211). With no `first`, every reply is counted."""
    replies = set(SCRIPTED.get(title, _ANY))
    given = 0
    for line in transcript.read_text(encoding="utf-8").splitlines():
        record = json.loads(line) if line.strip() else {}
        content = (record.get("message") or {}).get("content") if record.get("type") == "assistant" else None
        said = [block.get("text") for block in content
                if isinstance(block, dict) and block.get("type") == "text"] if isinstance(content, list) else []
        if first is not None and first in said:
            given = 0
        elif any(text in replies for text in said):
            given += 1
    return given
