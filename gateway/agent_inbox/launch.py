"""Where the scanner's state is read (`data_dir`; C8.7), and what a subprocess of the development gateway's adds to its
environment (`development_env`)."""
from pathlib import Path

from agent_inbox.config import Config


def data_dir(cfg: Config) -> Path:
    """The director directory whose `state.json` the scanner writes: the conductor's own in production, the development
    fleet's under the state directory in development."""
    if cfg.env == "prod":
        return cfg.conductor_dir / "director"
    return cfg.state_dir / "fleet" / "director"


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
