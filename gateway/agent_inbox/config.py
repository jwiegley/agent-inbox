"""Configuration and paths: `gateway.toml`, the state directory (C0.1, C4.6) and the tag key."""
import base64
import ipaddress
import os
import secrets
import subprocess
import tomllib
from dataclasses import dataclass
from pathlib import Path

PORTS = {"prod": 7443, "dev": 7444}  # CC-1: defaults, which `gateway.toml` may override
STATE_DIRS = {"prod": "agent-inbox", "dev": "agent-inbox-dev"}  # under ~/.local/share
FACTORS = ("localauth", "yubikey")  # what production accepts; development has none (C4.6)
KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-tag-key", "-w")
KEYCHAIN_TIMEOUT_S = 30  # an access prompt on hera's screen would wait for no one under launchd


@dataclass(frozen=True)
class Config:
    env: str  # "prod" or "dev"
    state_dir: Path
    name: str
    lan: str
    wg: str
    port: int
    conductor_dir: Path
    conductor_python: Path
    app_repo: Path
    tz: str
    positron_hosts: tuple[str, ...]
    factor: str  # "localauth", "yubikey" or "none"
    agent_deck: str
    tmux_tmpdir: Path | None
    remote_delivery_proven: bool  # false until the supervised deliveries to andoria-08 of §7.4 step 7 pass

    @property
    def store_path(self) -> Path:
        return self.state_dir / "inbox.sqlite3"

    @property
    def tls_dir(self) -> Path:
        return self.state_dir / "tls"

    @property
    def kill_switch_path(self) -> Path:
        return self.state_dir / "WRITES-DISABLED"

    @property
    def router_copy_dir(self) -> Path:
        return self.state_dir / "router"

    @property
    def refresh_dir(self) -> Path:
        return self.state_dir / "refresh"

    @property
    def builds_dir(self) -> Path:
        return self.state_dir / "builds"

    @property
    def log_path(self) -> Path:
        return self.state_dir / "gateway.log"

    @property
    def bin_dir(self) -> Path:
        return self.state_dir / "bin"


def _setting(raw: dict, key: str, kind: type, default):
    value = raw.get(key, default)
    # True is an int in Python, and a TOML `true` must not pass for a port
    if not isinstance(value, kind) or (isinstance(value, bool) and kind is not bool):
        raise ValueError(f"gateway.toml: {key} must be of type {kind.__name__}")
    return value


def _unicast_ipv4(raw: dict, key: str) -> str:
    if key not in raw:
        raise ValueError(f"gateway.toml: {key} is required")
    value = _setting(raw, key, str, None)
    try:
        address = ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError(f"gateway.toml: {key} must be an IPv4 address, not {value!r}") from None
    if address.is_unspecified or address.is_multicast:
        raise ValueError(f"gateway.toml: {key} must be a unicast address, not {value!r}")
    return str(address)


def load_config(env: str = "prod", state_dir: Path | None = None) -> Config:
    """Read `gateway.toml` from the state directory (the environment's own unless one is given).
    A value that is missing where required, of the wrong type, or refused is a ValueError."""
    if env not in PORTS:
        raise ValueError(f"env must be prod or dev, not {env!r}")
    state_dir = Path(state_dir) if state_dir is not None else Path.home() / ".local/share" / STATE_DIRS[env]
    with open(state_dir / "gateway.toml", "rb") as f:
        raw = tomllib.load(f)
    port = _setting(raw, "port", int, PORTS[env])
    if not 1 <= port <= 65535:
        raise ValueError(f"gateway.toml: port must be between 1 and 65535, not {port}")
    hosts = raw.get("positron_hosts", [])
    if not isinstance(hosts, list) or not all(isinstance(host, str) for host in hosts):
        raise ValueError("gateway.toml: positron_hosts must be a list of strings")
    if env == "dev":
        factor = "none"  # C4.6, whatever gateway.toml says
    else:
        factor = _setting(raw, "factor", str, "localauth")
        if factor not in FACTORS:
            raise ValueError(f"gateway.toml: factor must be one of {', '.join(FACTORS)} in production, not {factor!r}")
    conductor_dir = Path(_setting(raw, "conductor_dir", str, "~/.local/share/agent-deck/conductor")).expanduser()
    return Config(
        env=env,
        state_dir=state_dir,
        name=_setting(raw, "name", str, "hera"),
        lan=_unicast_ipv4(raw, "lan"),
        wg=_unicast_ipv4(raw, "wg"),
        port=port,
        conductor_dir=conductor_dir,
        conductor_python=conductor_dir / "venv/bin/python3",
        app_repo=Path(_setting(raw, "app_repo", str, "/Users/johnw/src/sys/agent-inbox")).expanduser(),
        tz=_setting(raw, "tz", str, "America/Los_Angeles"),
        positron_hosts=tuple(hosts),
        factor=factor,
        agent_deck=_setting(raw, "agent_deck", str, "agent-deck"),
        tmux_tmpdir=None,
        remote_delivery_proven=_setting(raw, "remote_delivery_proven", bool, False),
    )


def ensure_state_dir(cfg: Config) -> None:
    """The state directory exists and is mode 0700, whatever mode it had."""
    cfg.state_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    cfg.state_dir.chmod(0o700)


def _keychain_tag_key(run) -> bytes:
    try:
        done = run(list(KEYCHAIN_ARGV), capture_output=True, text=True, timeout=KEYCHAIN_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise RuntimeError("the keychain did not give up the tag key in time") from None
    if done.returncode != 0:
        raise RuntimeError("the keychain would not give up the tag key")
    try:
        return base64.b64decode(done.stdout.strip(), validate=True)
    except ValueError:
        raise RuntimeError("the keychain's tag key is not base64") from None


def _dev_tag_key(path: Path) -> bytes:
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        pass
    else:
        with os.fdopen(fd, "wb") as f:
            f.write(secrets.token_bytes(32))
    return path.read_bytes()


def load_tag_key(cfg: Config, run=subprocess.run) -> bytes:
    """The key that turns an item id into its tag: the login keychain's in production, a file in development."""
    key = _keychain_tag_key(run) if cfg.env == "prod" else _dev_tag_key(cfg.state_dir / "tag.key")
    if len(key) != 32:
        raise RuntimeError("the tag key must be 32 bytes")
    return key
