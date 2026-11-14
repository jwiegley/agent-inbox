"""The transcript reader (design §4.9, §7.5; §12.2 item 1): `thread_transcript.py`'s `question`, `snapshot` and `poll`,
run by the approved copy's own `direct_threads.transcript` through the launcher, so that a session's transcript is read
exactly as the discussion worker reads it. What a result carries is the session's own text, raw: the shapers sanitize
it at ingestion, before shaping (C0.4).

And the identity that those reads take for a session that no router row and no discussion names (`identity_for`, C8.3,
C8.7): the copy's own `direct_threads.identity_for`, through the launcher's `identity`, for the direct route's sends
(`executors.conductor`) and for the engine's reads of a session that declared a question (C8.12)."""
from collections.abc import Callable
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.launch import call_launcher
from agent_inbox.logrule import log_event
from agent_inbox.readers.catalog import Session
from agent_inbox.readers.run import run_json

TIMEOUT_S = 30
LAUNCHER_FAILED = {"outcome": "held", "reason": "launcher_failed"}
# agent-deck's runtime fields of a session, which the copy's `direct_threads.identity_for` keeps from its row, and its
# `Live.validate` compares with the row once the identity names its tool (the approved copy's discord_qna.py).
RUNTIME_FIELDS = ("runtime_generation", "codex_session_id", "pi_session_id", "pi_session_path")


def expected_identity(identity: dict, tool: str | None) -> dict:
    """`identity` with what `thread_transcript.py` and the copy's `Live.validate` require of it and a Claude card's
    router identity lacks: its `tool`, the identity's own when it names one, else `tool`, else `"claude"`; and its
    `runtime`, the identity's own when it has one, else each of RUNTIME_FIELDS None, as the copy's `identity_for` fills
    them from agent-deck's row of a Claude session, which agent-deck 1.16.38 lists with none of them, so that the
    copy's validate compares them instead of raising KeyError (the coordinator's ruling on Task 39, in 40d)."""
    return {"runtime": dict.fromkeys(RUNTIME_FIELDS), **identity, "tool": identity.get("tool") or tool or "claude"}


def _where(session: Session) -> str:
    """The session's place as the scanner names it, `local/<title>` or `<remote>/<title>`, whose first part tells the
    copy where the session lives (C8.1)."""
    return f"{session.remote or 'local'}/{session.title or session.id}"


async def identity_for(cfg: Config, run, copy_dir: Path, session: Session) -> dict | None:
    """The session's identity as the copy's `direct_threads.identity_for` makes it from agent-deck's own row of the
    session (the launcher's `identity`, C8.3), run by `run` from the copy at `copy_dir`; or None when the launcher
    fails or names another session, which is logged as `conductor.no_identity`."""
    payload = {"where": _where(session), "session": {"id": session.id}}
    result = await call_launcher(cfg, copy_dir, "identity", payload, TIMEOUT_S, run=run)
    data = result.data
    if result.code != 0 or not isinstance(data, dict) or data.get("session") != session.id:
        log_event("conductor.no_identity", session=session.id, code=result.code)
        return None
    return data


class Transcripts:
    """The three reads, each through the launcher's `transcript` subcommand from the copy that `copy_dir()` names when
    the read is made. Each returns `thread_transcript.py`'s result, or `{"outcome": "held", "reason":
    "launcher_failed"}` when the launcher fails, prints something other than a JSON object, or runs past
    TIMEOUT_S, and at once, with no launcher run, while `copy_dir()` names none, before the first approval (the
    coordinator's ruling on Task 38, in 40c). And the identity that a read of a session takes when nothing recorded
    one for it (`identity`)."""

    def __init__(self, cfg: Config, copy_dir: Callable[[], Path | None], run=run_json):
        self._cfg = cfg
        self._copy_dir = copy_dir
        self._run = run

    async def question(self, identity: dict, tool: str | None) -> dict:
        """The question the session's transcript holds pending: its text, labels, descriptions and `tool_use_id`."""
        return await self._read(identity, tool, {"op": "question"})

    async def snapshot(self, identity: dict, tool: str | None, mode: str = "prompt") -> dict:
        """A baseline taken before a send, whose `state` each poll carries on."""
        return await self._read(identity, tool, {"op": "snapshot", "mode": mode})

    async def poll(self, identity: dict, tool: str | None, state: dict, prompt: str | None) -> dict:
        """The turn that answers `prompt` since the baseline `state`; a continuation's polls give no prompt."""
        request = {"op": "poll", "state": state}
        if prompt is not None:
            request["prompt"] = prompt
        return await self._read(identity, tool, request)

    async def identity(self, session: Session) -> dict | None:
        """The session's identity (`identity_for`) from the copy that `copy_dir()` names when the read is made; None,
        with no launcher run, while it names none. It is a read: it asks nothing of the write paths' check
        (`executors.router.writable_copy`), since it has no write path to pause, as no transcript read has one."""
        copy_dir = self._copy_dir()
        if copy_dir is None:
            return None
        return await identity_for(self._cfg, self._run, copy_dir, session)

    async def _read(self, identity: dict, tool: str | None, request: dict) -> dict:
        copy_dir = self._copy_dir()
        if copy_dir is None:
            return dict(LAUNCHER_FAILED)
        result = await call_launcher(self._cfg, copy_dir, "transcript",
                                     {"identity": expected_identity(identity, tool), "request": request},
                                     TIMEOUT_S, run=self._run)
        if result.code != 0 or not isinstance(result.data, dict):
            return dict(LAUNCHER_FAILED)
        return result.data
