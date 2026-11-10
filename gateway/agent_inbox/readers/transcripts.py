"""The transcript reader (design §4.9, §7.5; §12.2 item 1): `thread_transcript.py`'s `question`, `snapshot` and `poll`,
run by the approved copy's own `direct_threads.transcript` through the launcher, so that a session's transcript is read
exactly as the discussion worker reads it. What a result carries is the session's own text, raw: the shapers sanitize
it at ingestion, before shaping (C0.4)."""
from collections.abc import Callable
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.launch import call_launcher
from agent_inbox.readers.run import run_json

TIMEOUT_S = 30
LAUNCHER_FAILED = {"outcome": "held", "reason": "launcher_failed"}


def expected_identity(identity: dict, tool: str | None) -> dict:
    """`identity` with the `tool` that `thread_transcript.py` requires of it and a Claude card's router identity lacks:
    the identity's own when it names one, else `tool`, else `"claude"`."""
    return {**identity, "tool": identity.get("tool") or tool or "claude"}


class Transcripts:
    """The three reads, each through the launcher's `transcript` subcommand from the copy that `copy_dir()` names when
    the read is made. Each returns `thread_transcript.py`'s result, or `{"outcome": "held", "reason":
    "launcher_failed"}` when the launcher fails, prints something other than a JSON object, or runs past
    TIMEOUT_S, and at once, with no launcher run, while `copy_dir()` names none, before the first approval (the
    coordinator's ruling on Task 38, in 40c)."""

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
