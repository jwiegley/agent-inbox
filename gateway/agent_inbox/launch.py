"""Calling the launcher (C8.7; design §12.1): `launcher.py` runs R1, R2, a transcript read or the schema probe from the
approved copy of the director's modules, under the conductor venv's interpreter, against the live director's data."""
import json
import os
from pathlib import Path

from agent_inbox.config import Config
from agent_inbox.logrule import log_event
from agent_inbox.readers.run import EMPTY_SHA256, RunResult, run_json

LAUNCHER = Path(__file__).resolve().parents[1] / "launcher.py"


def data_dir(cfg: Config) -> Path:
    """The director directory whose data files the copy reads and writes (C8.7): the conductor's own in production,
    the development fleet's under the state directory in development."""
    if cfg.env == "prod":
        return cfg.conductor_dir / "director"
    return cfg.state_dir / "fleet" / "director"


def launcher_argv(cfg: Config, copy_dir: Path, sub: str) -> list[str]:
    """C8.7's command line for the launcher's subcommand `sub`, its code the `director/` of the copy at `copy_dir`, with
    `-B` beside `-I` (the coordinator's ruling on Tasks 17 and 18): no bytecode is written into the copy, where
    `routercopy.verify` counts any entry beside the six files as drift and CPython would import a cached `.pyc` in
    place of the source the hashes cover."""
    return [str(cfg.conductor_python), "-I", "-B", str(LAUNCHER), "--code", str(copy_dir / "director"),
            "--data", str(data_dir(cfg)), sub]


def development_env(cfg: Config) -> dict[str, str] | None:
    """What a subprocess the gateway starts in development adds to its environment, so that its tmux reaches the
    fixture fleet's server and never the live one: `TMUX_TMPDIR` the fleet's, and `TMUX` empty, since tmux dials the
    socket `TMUX` names before it looks in `TMUX_TMPDIR`, and a gateway started from an agent session inherits that
    session's (tmux takes an empty `TMUX` for none; `run_json` adds to the environment and cannot take a name out of
    it). None outside development (`cfg.tmux_tmpdir` unset), where the environment is left as it is. A new dict each
    call."""
    if cfg.tmux_tmpdir is None:
        return None
    return {"TMUX_TMPDIR": str(cfg.tmux_tmpdir), "TMUX": ""}


def _development_path(cfg: Config) -> str:
    """The gateway's own PATH with the directory of `cfg.agent_deck`, the development fleet's stand-in, ahead of it,
    so that the copy's own calls to `agent-deck` by name reach the stand-in, as the gateway's do. A stand-in named
    without a directory adds none."""
    stand_in = Path(cfg.agent_deck)
    ahead = [str(stand_in.parent)] if stand_in.is_absolute() else []
    return os.pathsep.join([*ahead, os.environ.get("PATH", os.defpath)])


async def call_launcher(cfg: Config, copy_dir: Path, sub: str, payload: dict | None, timeout: float,
                        run=run_json) -> RunResult:
    """Run the launcher's `sub` from the copy at `copy_dir`, with `payload` as JSON on its stdin (an empty stdin when
    None), waiting at most `timeout` seconds. In development (`cfg.tmux_tmpdir` set), the copy's code gets
    `development_env` and the development PATH, so that its tmux and agent-deck calls reach the fixture fleet and never
    the live one; and while `<state>/tmux` is not a directory nothing is run, as `devfleet.fleet._tmux` and the
    stand-in agent-deck refuse then, since tmux takes a `TMUX_TMPDIR` that resolves to no directory for none and dials
    /tmp's server, hera's live one (the coordinator's ruling on Task 39, in 40d): the call is logged as
    `launch.no_tmux_dir` and is a result with no exit code, as a program that could not be started is."""
    env = development_env(cfg)
    if env is not None:
        if not cfg.tmux_tmpdir.is_dir():
            log_event("launch.no_tmux_dir", sub=sub)
            return RunResult(None, None, 0, EMPTY_SHA256, False)
        env["PATH"] = _development_path(cfg)
    return await run(launcher_argv(cfg, copy_dir, sub), stdin=None if payload is None else json.dumps(payload),
                     timeout=timeout, env=env)
