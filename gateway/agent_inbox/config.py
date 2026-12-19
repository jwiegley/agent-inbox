"""Configuration and paths: `gateway.toml`, the state directory (C0.1, C4.6), the web mode's
keys (C0.7), the tag key, the notifier's configuration with its webhook's address (C7.6), web push's, `push_contact`
with the VAPID key (C7.10), the limit by address, which development's file alone may set (C3.1, C4.6), and the
indicator's two commands (CC-220)."""
import base64
import ipaddress
import os
import re
import secrets
import stat
import subprocess
import tempfile
import tomllib
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import ec

from agent_inbox import ids
from agent_inbox.sanitize import WEB_NAME_MOST, pairing_name, sanitize

PORTS = {"prod": 7443, "dev": 7444}  # CC-1: defaults, which `gateway.toml` may override
STATE_DIRS = {"prod": "agent-inbox", "dev": "agent-inbox-dev"}  # under ~/.local/share
# What production accepts (C4.6). `none` is no factor at all, and production has it only where gateway.toml says
# so in as many words (John's J80 and J81, 2026-11-29); development always has it.
FACTORS = ("localauth", "yubikey", "none")
# The development gateway's agent-deck: the fixture fleet's stand-in (Task 39), in the gateway's own `devbin/`.
DEV_AGENT_DECK = Path(__file__).resolve().parents[1] / "devbin" / "agent-deck"
# The development gateway's agent-mail: the fixture fleet's stand-in beside it, which answers `channels` and `doctor`
# (C3.7) and nothing else.
DEV_AGENT_MAIL = Path(__file__).resolve().parents[1] / "devbin" / "agent-mail"
KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-tag-key", "-w")
KEYCHAIN_TIMEOUT_S = 30  # an access prompt on hera's screen would wait for no one under launchd
# The webhook's address is no key of gateway.toml, since its id is a bearer secret (C7.6): the keychain's in production.
WEBHOOK_KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-ha-webhook", "-w")
WEBHOOK_FILE = "ha-webhook-url"  # the development gateway's, one line in its state directory (C4.6)
HELPER_SHA256_KEY = "factor_helper_sha256"
_SHA256_HEX = re.compile(r"[0-9a-f]{64}")
_HELPER_SHA256_LINE = re.compile(rf"""[ \t]*(["']?){HELPER_SHA256_KEY}\1[ \t]*=""")  # the key, bare or quoted
_TABLE_HEADER = re.compile(r"[ \t]*\[")
# The notifier's configuration (C7.6): the five keys that are set together or not at all, in the order in which a
# missing one is named, and the two options that stand only beside them.
HA_KEYS = ("ha_host", "ha_secret_sha256", "ha_user_id", "ha_watch_id", "ha_iphone")
HA_OPTIONS = ("ha_webhook_pin", "ha_webhook_http")
_HA_USER_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
# C7.6's form of the webhook's address, whole: scheme, host, port, path. The host is a name or an IPv4 address, held
# to what the call can encode (F1 of the notifier's whole-branch review): it begins with a letter or a digit, and is
# labels of 1 to 63 characters with a dot between each two, none before the first and none after the last, 253
# characters at most. Python's codec refuses a name with an empty label or a longer one at every post
# (`webhook._connect`), so the start refuses it once. `parse_webhook` holds the length and a host that ends in digits.
_WEBHOOK = re.compile(r"(https?)://((?!-)[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*)(?::([1-9][0-9]{0,4}))?"
                      r"(/api/webhook/[A-Za-z0-9_-]{16,128})")
_HOST_MAX = 253
_DIGITS = re.compile(r"[0-9]+")
_WEBHOOK_OUT_OF_FORM = "the webhook's address is not of the form http(s)://host[:port]/api/webhook/<id>"
_DEFAULT_PORTS = {"http": 80, "https": 443}
# Where plain http may go (C7.6): a private address of the home LAN, and for the development gateway hera's loopback.
_PRIVATE_LAN = tuple(ipaddress.IPv4Network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))
_LOOPBACK = ipaddress.IPv4Network("127.0.0.0/8")
# The listener (C0.1, C0.7): one plain HTTP listener on LOOPBACK at `port`, behind hera's own nginx. `listen` names
# it, and has the one value.
LISTEN = "loopback"
# The web mode's three keys, in the order in which a missing one is named.
WEB_KEYS = ("origin", "web_root", "forwarders")
LOOPBACK = "127.0.0.1"
HTTPS_PORT, HTTP_PORT = 443, 80  # each scheme's own port, which a browser's origin never spells (`origin`)
FORWARDERS_MOST = 4  # how many proxies' addresses `forwarders` may name; none where hera's nginx is the one proxy
# The development gateway's bundle where gateway.toml names none: the checkout's own build of the web client.
DEV_WEB_ROOT = Path(__file__).resolve().parents[2] / "web" / "dist"
# `origin`'s form, whole (C0.7): `https://`, a host and an optional port. The host is lowercase labels of 1 to 63
# characters, letters and digits with `-` only inside, a dot between each two; `_https_origin` holds its length and the
# port's range.
_HOST_LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
_HTTPS_ORIGIN = re.compile(rf"https://({_HOST_LABEL}(?:\.{_HOST_LABEL})*)(?::([1-9][0-9]{{0,4}}))?")
# Web push's configuration (C7.10): `push_contact`, the VAPID `sub` that the push services see, with which web push is
# on. Its form, whole: `mailto:` and one `@` with printable ASCII, no space, on each side of it; or `https://` and at
# least one such character; PUSH_CONTACT_MOST characters at most.
_PUSH_CONTACT = re.compile(r"mailto:[!-?A-~]+@[!-?A-~]+|https://[!-~]+")
PUSH_CONTACT_MOST = 254
# The VAPID key is no key of gateway.toml, as the webhook's address is none: the keychain's in production.
VAPID_KEYCHAIN_ARGV = ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-vapid-key", "-w")
VAPID_FILE = "vapid-key"  # the development gateway's, one line in its state directory, mode 0600
# The key's text (C7.10): 43 characters of base64url, the 32 bytes of a P-256 private key's scalar.
_VAPID_KEY = re.compile(r"[A-Za-z0-9_-]{43}")
# The limit by address (C3.1's Caps): the requests a minute that one source address has before authentication, 1200 in
# production and wherever gateway.toml names none. `address_per_minute` is the development gateway's key alone (C4.6),
# a whole number in ADDRESS_PER_MINUTE_RANGE, for a run of tests whose every request comes from one address; the burst
# is a fifth of the rate (`limits.AddressLimiter.of`).
ADDRESS_PER_MINUTE = 1200
ADDRESS_PER_MINUTE_RANGE = (60, 6000)
# The indicator's configuration (CC-220; John's J242 of 2026-12-19): the two keys that are set together or not at
# all, in the order in which a missing one is named. `indicator_on` is the command that the gateway runs when the
# Inbox comes to list something, and `indicator_off` the one it runs when the Inbox lists nothing more
# (`indicator.Indicator`). Each is the command's whole argv, a list of 1 to INDICATOR_ARGS_MOST texts, the program
# first: none of them empty, none longer than INDICATOR_ARG_MOST characters, and none with a NUL, which no argv can
# carry. It is run as it stands, with no shell, so no word of it is expanded, split or looked up but the program,
# which the gateway's own PATH finds where it is no path.
INDICATOR_KEYS = ("indicator_on", "indicator_off")
INDICATOR_ARGS_MOST = 16
INDICATOR_ARG_MOST = 1024
# The keys that gateway.toml may hold, each a row of the README's table. Any other is refused by its name, so that a
# misspelt key, `positron_host` for `positron_hosts`, fails closed rather than leaving its setting at the default (the
# coordinator's ruling on the whole-branch review's triage).
KEYS = frozenset({"name", "port", "tz", "positron_hosts", "factor", HELPER_SHA256_KEY, "conductor_dir",
                  "agent_deck", "agent_mail", "remote_delivery_proven", *HA_KEYS, *HA_OPTIONS,
                  "listen", *WEB_KEYS, "push_contact", "address_per_minute", "asks_model", "pi_idle_send",
                  *INDICATOR_KEYS})
# `asks_model`'s values (the contracts' C1.8, rule 11): `off`, the fixed rule alone, and `jev`, a model's reading
# of a chat's newest agent turn through OpenRouter (`asksmodel`). The development gateway is always `off`.
ASKS_MODELS = ("off", "jev")
# `pi_idle_send`'s values (the contracts' C8.17): what the gateway does where a chat message that it typed into a
# Pi session stands behind the session's idle dialog, `send`, one Enter, the dialog's plain send, or `hold`, no key.
PI_IDLE_SENDS = ("send", "hold")


@dataclass(frozen=True)
class StatePaths:
    """A gateway's state directory and the paths in it, which its environment and `--state-dir` name alone, with
    nothing read of its gateway.toml: what the kill switch's commands take, so that a gateway.toml mistyped never
    stands in the way of the stop (the coordinator's ruling on the whole-branch review's triage)."""
    env: str  # "prod" or "dev"
    state_dir: Path

    @classmethod
    def of(cls, env: str = "prod", state_dir: Path | None = None) -> "StatePaths":
        """The state directory `state_dir` of `env`, or with none given the environment's own; an `env` that is
        neither prod nor dev is a ValueError, and so is the other environment's own state directory, by whatever name
        it is given (`_same_directory`), so that the development gateway's commands never begin their work in
        production's directory, nor the reverse (M29's second half, the residual round's ruling)."""
        if env not in PORTS:
            raise ValueError(f"env must be prod or dev, not {env!r}")
        if state_dir is None:
            return cls(env, default_state_dir(env))
        other = next(name for name in PORTS if name != env)
        if _same_directory(Path(state_dir), default_state_dir(other)):
            raise ValueError(f"{state_dir} is the {other} gateway's state directory, not the {env} gateway's: give "
                             f"--env {other}, or the {env} gateway's own --state-dir")
        return cls(env, Path(state_dir))

    @property
    def config_path(self) -> Path:
        return self.state_dir / "gateway.toml"

    @property
    def store_path(self) -> Path:
        return self.state_dir / "inbox.sqlite3"

    @property
    def kill_switch_path(self) -> Path:
        return self.state_dir / "WRITES-DISABLED"

    @property
    def maintenance_path(self) -> Path:
        return self.state_dir / "MAINTENANCE-DRAIN"

    @property
    def router_copy_dir(self) -> Path:
        return self.state_dir / "router"

    @property
    def log_path(self) -> Path:
        return self.state_dir / "gateway.log"

    @property
    def bin_dir(self) -> Path:
        return self.state_dir / "bin"


def default_state_dir(env: str) -> Path:
    """`env`'s own state directory, under the home directory's `.local/share`."""
    return Path.home() / ".local/share" / STATE_DIRS[env]


def _same_directory(given: Path, other: Path) -> bool:
    """Whether `given` names the directory `other`: the same path once each is resolved, or, where both exist, the
    same file, since a volume that folds case, as hera's does, or a link gives one directory another name."""
    first, second = given.expanduser().resolve(), other.resolve()
    if first == second:
        return True
    try:
        return os.path.samefile(first, second)
    except OSError:  # either is not there: the resolved names alone decide
        return False


@dataclass(frozen=True)
class HaConfig:
    """The notifier's configuration (C7.6): gateway.toml's five `ha_` keys and its two options, each in its form."""
    host: str  # Home Assistant's IPv4 address on the home LAN, the one source address that H2 takes
    secret_sha256: str  # the SHA-256 of Home Assistant's secret, in lowercase hex; the secret is never hera's
    user_id: str  # John's Home Assistant user id, the `user_id` of H3
    watch_id: str  # the Watch's `sourceDeviceID`; empty where no Watch is told apart
    iphone: str  # `ha_iphone` as written: the phone's device id in the roster, or its pairing's name (C7.6, C7.7)
    webhook_pin: str | None  # the SHA-256 of the SubjectPublicKeyInfo of Home Assistant's certificate, or none
    webhook_http: bool  # true says in so many words that the webhook is called over plain http

    @property
    def phone_name(self) -> str | None:
        """The pairing's name by which `ha_iphone` names the phone (C7.6; John's decision of 2026-11-17), or None
        where it names it by its device id: a value in a device id's form (C0.5) is an id, and any other a name."""
        return None if ids.DEVICE_ID.fullmatch(self.iphone) else self.iphone


@dataclass(frozen=True)
class IndicatorConfig:
    """The indicator's configuration (CC-220): gateway.toml's `indicator_on` and `indicator_off`, each a command's
    argv as written, the program first."""
    on: tuple[str, ...]  # run when the Inbox comes to list something
    off: tuple[str, ...]  # run when it lists nothing more


@dataclass(frozen=True)
class Webhook:
    """The webhook's address in its parts (C7.6). The path holds the webhook's id, a bearer secret, so the `repr`
    leaves it out: what a log line or a traceback shows of a Webhook is its scheme, host and port."""
    scheme: str  # "http" or "https"
    host: str
    port: int
    path: str = field(repr=False)  # /api/webhook/<id>


@dataclass(frozen=True)
class Config(StatePaths):
    name: str
    port: int
    conductor_dir: Path
    conductor_python: Path
    tz: str
    positron_hosts: tuple[str, ...]
    factor: str  # "localauth", "yubikey" or "none"
    factor_helper_sha256: str | None  # bin/hera-factor's SHA-256 as `agent-inbox factor install` recorded it
    agent_deck: str  # gateway.toml's in production; in development always the fixture fleet's stand-in
    agent_mail: str  # likewise: the agent-mail command, of which the gateway runs `channels` and `doctor` alone (C3.7)
    tmux_tmpdir: Path | None  # in development `<state>/tmux`, the fixture fleet's tmux server's; None in production
    remote_delivery_proven: bool  # false until the supervised deliveries to andoria-08 of §7.4 step 7 pass
    ha: HaConfig | None  # the notifier's configuration, whole; None with none of the seven keys: the notifier is off
    origin: str  # where printed links point (C0.7)
    origins: tuple[str, ...]  # the origins a pairing may name, `origin` first
    web_root: Path  # the directory that holds the web client's bundle
    forwarders: tuple[str, ...]  # the proxies before hera's nginx whose word on a client is taken; () with none
    push_contact: str | None  # the VAPID `sub` (C7.10); None while web push is off
    address_per_minute: int  # an address's requests a minute (C3.1): 1200, or development's own `address_per_minute`
    # Whether a model reads a chat's newest agent turn (C1.8's rule 11): one of ASKS_MODELS, `off` unless
    # gateway.toml says otherwise, and always `off` in development, whatever its file says
    asks_model: str = "off"
    pi_idle_send: str = "send"  # one of PI_IDLE_SENDS (C8.17)
    # The indicator's two commands, whole (CC-220); None with neither key: nothing is then run, and no loop made
    indicator: IndicatorConfig | None = None


def _setting(raw: dict, key: str, kind: type, default):
    value = raw.get(key, default)
    # True is an int in Python, and a TOML `true` must not pass for a port
    if not isinstance(value, kind) or (isinstance(value, bool) and kind is not bool):
        raise ValueError(f"gateway.toml: {key} must be of type {kind.__name__}")
    return value


def _unicast_ipv4(raw: dict, key: str) -> str:
    """The unicast IPv4 address that `key` holds. A refusal never says the value written: at setup the notifier's
    values are pasted side by side, and what stands in `ha_host`'s place may be Home Assistant's secret or the
    webhook's address, which no line on stderr or in a log may hold (the whole-branch review's triage, ruled
    must-fix)."""
    if key not in raw:
        raise ValueError(f"gateway.toml: {key} is required")
    value = _setting(raw, key, str, None)
    try:
        address = ipaddress.IPv4Address(value)
    except ValueError:
        raise ValueError(f"gateway.toml: {key} must be an IPv4 address") from None
    if address.is_unspecified or address.is_multicast:
        raise ValueError(f"gateway.toml: {key} must be a unicast address")
    return str(address)


def _sha256_hex(raw: dict, key: str) -> str:
    value = raw[key]
    if not (isinstance(value, str) and _SHA256_HEX.fullmatch(value)):
        raise ValueError(f"gateway.toml: {key} must be a SHA-256 in lowercase hex")  # the value is never said
    return value


def _ha_config(raw: dict) -> HaConfig | None:
    """The notifier's configuration, whole or absent (C7.6): None with none of the seven keys; with any of them, the
    five of `HA_KEYS` are all required, the first one missing named, and each value is held to its form."""
    if not any(key in raw for key in HA_KEYS + HA_OPTIONS):
        return None
    for key in HA_KEYS:
        if key not in raw:
            raise ValueError(f"gateway.toml: {key} is required with the other ha_ keys")
    host = _unicast_ipv4(raw, "ha_host")
    secret_sha256 = _sha256_hex(raw, "ha_secret_sha256")
    user_id = _setting(raw, "ha_user_id", str, None)
    if not _HA_USER_ID.fullmatch(user_id):  # the value is never said: what is out of form may be anything
        raise ValueError("gateway.toml: ha_user_id must be 1 to 64 characters of A-Z, a-z, 0-9, _ and -")
    watch_id = _setting(raw, "ha_watch_id", str, None)
    if len(watch_id) > 64 or any(unicodedata.category(char) == "Cc" for char in watch_id):
        raise ValueError("gateway.toml: ha_watch_id must be at most 64 characters, none of them a control")
    iphone = _phone(_setting(raw, "ha_iphone", str, None))
    return HaConfig(
        host=host,
        secret_sha256=secret_sha256,
        user_id=user_id,
        watch_id=watch_id,
        iphone=iphone,
        webhook_pin=_sha256_hex(raw, "ha_webhook_pin") if "ha_webhook_pin" in raw else None,
        webhook_http=_setting(raw, "ha_webhook_http", bool, False),
    )


def _phone(value: str) -> str:
    """`ha_iphone`'s value, held to its form (C7.6; John's decision of 2026-11-17): a device id (C0.5), which names
    that device, or a pairing's name, which names the active device that carries it, the newest of several
    (`pairing.phone`). A name is held to what `agent-inbox pair --name` would keep of it (`sanitize.pairing_name`,
    and the pairing's own second pass of `sanitize`), so that it is compared with a device's name exactly as the
    roster keeps one: one that would
    be kept as nothing visible, as more than WEB_NAME_MOST characters, or otherwise than it is written here, a
    control character or a space at either end or two together in it, names no browser that `pair` can make and is
    refused by the key's name and the reason. The value is never said: at setup the notifier's values are pasted
    side by side, and what stands in this one's place may be any of them."""
    if ids.DEVICE_ID.fullmatch(value):
        return value
    kept = pairing_name(value)
    if not kept:
        reason = "which holds something visible"
    elif len(kept) > WEB_NAME_MOST:
        reason = f"of at most {WEB_NAME_MOST} characters"
    elif sanitize(kept) != value:
        reason = "as agent-inbox pair --name would keep it"
    else:
        return value
    raise ValueError(f"gateway.toml: ha_iphone must be a device id or a pairing's name {reason}")


def loopback_origin(port: int) -> str:
    """The origin of a gateway that a browser on hera reaches directly, at its loopback listener's `port`, as the
    browser spells it: without the port where that is 80, `http`'s own, which no origin names."""
    return f"http://{LOOPBACK}" if port == HTTP_PORT else f"http://{LOOPBACK}:{port}"


def _spells_its_schemes_port(origin: object, dev: bool, port: int) -> bool:
    """Whether `origin` is one that a gateway at `port` would take but for spelling the port that is its scheme's
    own: an `https` origin of C0.7's form at port 443, or, for a development gateway at port 80, its loopback origin
    written with that port. A browser's `location.origin` never spells that port, and a pairing must name the
    configured origin exactly (C6.2), so no browser could ever pair with a gateway that held such an origin."""
    if dev and port == HTTP_PORT and origin == f"http://{LOOPBACK}:{HTTP_PORT}":
        return True
    return _https_origin(origin) and origin.endswith(f":{HTTPS_PORT}")


def _https_origin(value: object) -> bool:
    """Whether `value` is an origin of C0.7's form, whole: `https://`, a host of lowercase labels, 253 characters at
    most, and an optional port of 1 to 65535, with no user, path, query or final slash."""
    found = _HTTPS_ORIGIN.fullmatch(value) if isinstance(value, str) else None
    if found is None:
        return False
    host, port = found.groups()
    return len(host) <= _HOST_MAX and (port is None or int(port) <= 65535)  # the pattern takes a port to 99999


def _absolute_path(value: object) -> Path | None:
    """The absolute path that the text `value` names once `~` is expanded, or None: for a value that is no text, a
    relative path, and a `~user` whose home the machine does not know."""
    if not isinstance(value, str):
        return None
    try:
        path = Path(value).expanduser()
    except RuntimeError:  # pathlib's word for a home it cannot find
        return None
    return path if path.is_absolute() else None


def _forwarder(entry: object) -> bool:
    """Whether `entry` is a unicast IPv4 address in its canonical spelling, as `_unicast_ipv4` reads one."""
    try:
        return _unicast_ipv4({"forwarders": entry}, "forwarders") == entry
    except ValueError:
        return False


def _web_mode(raw: dict, env: str, port: int) -> tuple[str, tuple[str, ...], Path, tuple[str, ...]]:
    """The web mode's `origin`, `origins`, `web_root` and `forwarders` (C0.7).
    Production requires each of WEB_KEYS, the first one missing named; development defaults `origin` to its own
    loopback origin, `web_root` to DEV_WEB_ROOT and `forwarders` to none. Each value is held to its form, and a
    ValueError says the form: an https origin, which in development may also be the gateway's own loopback origin,
    and which never spells its scheme's own port, refused by a line of its own (`_spells_its_schemes_port`); an
    absolute path once `~` is expanded, of which nothing is read here; and a list of unicast IPv4 addresses in their
    canonical spelling, each once, none to FORWARDERS_MOST of them in production and in development alike. The empty
    list is production's own where hera's nginx is the one proxy (John's decision of 2026-11-18), and production
    still requires the key, so that `forwarders = []` is written on purpose and never the result of a line left out.
    `origins` is `origin`, and in development the loopback origin after it unless that is `origin` itself."""
    dev = env == "dev"
    if not dev:
        for key in WEB_KEYS:
            if key not in raw:
                raise ValueError(f'gateway.toml: {key} is required with listen = "loopback"')
    own = loopback_origin(port)
    origin = raw.get("origin", own)
    if _spells_its_schemes_port(origin, dev, port):
        raise ValueError("gateway.toml: origin must be written without its port, the scheme's own, which no browser "
                         "spells")
    if not (_https_origin(origin) or (dev and origin == own)):
        raise ValueError("gateway.toml: origin must be of the form https://host[:port]")
    web_root = _absolute_path(raw["web_root"]) if "web_root" in raw else DEV_WEB_ROOT
    if web_root is None:
        raise ValueError("gateway.toml: web_root must be an absolute path")
    forwarders = raw.get("forwarders", [])
    if not (isinstance(forwarders, list) and len(forwarders) <= FORWARDERS_MOST
            and all(_forwarder(entry) for entry in forwarders) and len(set(forwarders)) == len(forwarders)):
        raise ValueError(f"gateway.toml: forwarders must be a list of none to {FORWARDERS_MOST} IPv4 addresses, each "
                         "once")
    origins = (origin, own) if dev and origin != own else (origin,)
    return origin, origins, web_root, tuple(forwarders)


def _push_contact(raw: dict) -> str | None:
    """Web push's `push_contact` (C7.10), None where gateway.toml holds none: web push is then off. Its value is a
    `mailto:` or an `https:` address in `_PUSH_CONTACT`'s form, PUSH_CONTACT_MOST characters at most; a ValueError
    says the form and never the value, which is an address of John's."""
    if "push_contact" not in raw:
        return None
    contact = _setting(raw, "push_contact", str, None)
    if len(contact) > PUSH_CONTACT_MOST or not _PUSH_CONTACT.fullmatch(contact):
        raise ValueError("gateway.toml: push_contact must be a mailto: or an https: address of at most "
                         f"{PUSH_CONTACT_MOST} characters")
    return contact


def _address_per_minute(raw: dict, env: str) -> int:
    """The limit by address (C3.1's Caps): ADDRESS_PER_MINUTE where gateway.toml holds no `address_per_minute`. The
    key is the development gateway's alone (C4.6): production's configuration refuses it, whatever it holds, so that
    no file loosens production's limit; development takes a whole number in ADDRESS_PER_MINUTE_RANGE, and a value of
    another type or out of the range is a ValueError that says the range."""
    if "address_per_minute" not in raw:
        return ADDRESS_PER_MINUTE
    if env != "dev":
        raise ValueError("gateway.toml: address_per_minute is the development gateway's alone")
    value, (least, most) = raw["address_per_minute"], ADDRESS_PER_MINUTE_RANGE
    # True is an int in Python, and a TOML `true` must not pass for a number
    if not isinstance(value, int) or isinstance(value, bool) or not least <= value <= most:
        raise ValueError(f"gateway.toml: address_per_minute must be a whole number from {least} to {most}")
    return value


def _asks_model(raw: dict, env: str) -> str:
    """`asks_model`, held to ASKS_MODELS in both environments, any other value a ValueError that says the two; and
    then `off` for the development gateway, which never calls the model, whatever its file says."""
    value = raw.get("asks_model", "off")
    if not isinstance(value, str) or value not in ASKS_MODELS:
        raise ValueError('gateway.toml: asks_model must be "off" or "jev"')
    return "off" if env == "dev" else value


def _pi_idle_send(raw: dict) -> str:
    """`pi_idle_send`, held to PI_IDLE_SENDS, any other value a ValueError that says the two; `send` with none."""
    value = raw.get("pi_idle_send", "send")
    if not isinstance(value, str) or value not in PI_IDLE_SENDS:
        raise ValueError('gateway.toml: pi_idle_send must be "send" or "hold"')
    return value


def _indicator_argv(raw: dict, key: str) -> tuple[str, ...]:
    """The argv that `key` holds, in its form (INDICATOR_KEYS): a ValueError says the form, each of its four rules,
    whichever of them the value broke (CC-221; audit-61's F5: a word of 1,025 characters was refused by the two
    rules it kept), and never the value."""
    value = raw[key]
    if not (isinstance(value, list) and 1 <= len(value) <= INDICATOR_ARGS_MOST
            and all(isinstance(word, str) and 0 < len(word) <= INDICATOR_ARG_MOST and "\0" not in word
                    for word in value)):
        raise ValueError(f"gateway.toml: {key} must be a command as a list of 1 to {INDICATOR_ARGS_MOST} strings, "
                         f"the program first, none of them empty, none longer than {INDICATOR_ARG_MOST:,} "
                         "characters and none with a NUL")
    return tuple(value)


def _indicator(raw: dict) -> IndicatorConfig | None:
    """The indicator's configuration, whole or absent (CC-220): None with neither of INDICATOR_KEYS, and the
    indicator is then off; with one of them the other is required, named in the refusal with the one that is there,
    so that a light that could be lit and never put out, or the reverse, never runs; and each is held to its form
    (`_indicator_argv`). Nothing of either command is looked for or run here: a program that is not there is the
    indicator's to find, and to log, when it runs it. Both environments take the keys: the development gateway
    runs whatever its own file names, over its fixture fleet's items."""
    on, off = INDICATOR_KEYS
    if on not in raw and off not in raw:
        return None
    for key, other in ((on, off), (off, on)):
        if key not in raw:
            raise ValueError(f"gateway.toml: {key} is required with {other}")
    return IndicatorConfig(on=_indicator_argv(raw, on), off=_indicator_argv(raw, off))


def load_config(env: str = "prod", state_dir: Path | None = None) -> Config:
    """Read `gateway.toml` from the state directory (the environment's own unless one is given).
    A key that is not listed (`KEYS`), named in the refusal, and a value that is missing where required, of the wrong
    type, or refused are each a ValueError, the notifier's keys among them, which are whole or absent (`_ha_config`),
    as is a file that is not UTF-8 (`UnicodeDecodeError`) or not TOML (`tomllib.TOMLDecodeError`); a file that cannot
    be read is that OSError.

    `listen`, where the file holds it, must be `loopback`, the one listener there is (C0.1); any other value, one
    of another type among them, is a ValueError. The web mode's keys are read after it (`_web_mode`); `push_contact`
    after them (`_push_contact`); `address_per_minute` after it, which development alone takes
    (`_address_per_minute`); and `asks_model`, which development reads and never takes (`_asks_model`). The
    indicator's two keys are whole or absent, as the notifier's are (`_indicator`; CC-220)."""
    paths = StatePaths.of(env, state_dir)
    state_dir = paths.state_dir
    with open(paths.config_path, "rb") as f:
        raw = tomllib.load(f)
    unknown = sorted(set(raw) - KEYS)
    if unknown:
        raise ValueError(f"gateway.toml: {'keys' if len(unknown) > 1 else 'key'} not listed: {', '.join(unknown)}")
    if raw.get("listen", LISTEN) != LISTEN:
        raise ValueError(f'gateway.toml: listen must be "{LISTEN}"')
    port = _setting(raw, "port", int, PORTS[env])
    if not 1 <= port <= 65535:
        raise ValueError(f"gateway.toml: port must be between 1 and 65535, not {port}")
    origin, origins, web_root, forwarders = _web_mode(raw, env, port)
    push_contact = _push_contact(raw)
    address_per_minute = _address_per_minute(raw, env)
    asks_model = _asks_model(raw, env)
    hosts = raw.get("positron_hosts", [])
    if not isinstance(hosts, list) or not all(isinstance(host, str) for host in hosts):
        raise ValueError("gateway.toml: positron_hosts must be a list of strings")
    if env == "dev":
        factor = "none"  # C4.6, whatever gateway.toml says
        # Every agent-deck, agent-mail and tmux call reaches the fixture fleet, the router copy's too, whatever
        # gateway.toml says
        agent_deck, agent_mail, tmux_tmpdir = str(DEV_AGENT_DECK), str(DEV_AGENT_MAIL), state_dir / "tmux"
    else:
        factor = _setting(raw, "factor", str, "localauth")
        if factor not in FACTORS:
            raise ValueError(f"gateway.toml: factor must be one of {', '.join(FACTORS)} in production, not {factor!r}")
        agent_deck, tmux_tmpdir = _setting(raw, "agent_deck", str, "agent-deck"), None
        agent_mail = _setting(raw, "agent_mail", str, "agent-mail")
    helper_sha256 = _sha256_hex(raw, HELPER_SHA256_KEY) if HELPER_SHA256_KEY in raw else None
    conductor_dir = Path(_setting(raw, "conductor_dir", str, "~/.local/share/agent-deck/conductor")).expanduser()
    return Config(
        env=env,
        state_dir=state_dir,
        name=_setting(raw, "name", str, "hera"),
        port=port,
        conductor_dir=conductor_dir,
        conductor_python=conductor_dir / "venv/bin/python3",
        tz=_setting(raw, "tz", str, "America/Los_Angeles"),
        positron_hosts=tuple(hosts),
        factor=factor,
        factor_helper_sha256=helper_sha256,
        agent_deck=agent_deck,
        agent_mail=agent_mail,
        tmux_tmpdir=tmux_tmpdir,
        remote_delivery_proven=_setting(raw, "remote_delivery_proven", bool, False),
        ha=_ha_config(raw),
        origin=origin,
        origins=origins,
        web_root=web_root,
        forwarders=forwarders,
        push_contact=push_contact,
        address_per_minute=address_per_minute,
        asks_model=asks_model,
        pi_idle_send=_pi_idle_send(raw),
        indicator=_indicator(raw),
    )


def ensure_state_dir(cfg: Config) -> None:
    """The state directory exists and is mode 0700, whatever mode it had."""
    cfg.state_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    cfg.state_dir.chmod(0o700)


def replace_file(path: Path, data: bytes, mode: int) -> None:
    """Make `data` the file at `path`, with `mode`: written whole and flushed beside it, then renamed over it, so
    that a reader finds the old file or the new one and never a part."""
    fd, temp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchmod(f.fileno(), mode)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp, path)
    except BaseException:
        Path(temp).unlink(missing_ok=True)
        raise


def record_factor_helper_sha256(cfg: Config, digest: str) -> None:
    """Set `factor_helper_sha256` in gateway.toml to `digest`, as `agent-inbox factor install` does once it has
    copied the helper (the coordinator's ruling on Task 9). The line takes the place of the one there, or else
    follows the file's other top-level keys; every other line stays as it was, and the file keeps its mode. The
    result must read back as the file did with that one key set, or nothing is written and it is a ValueError."""
    if not _SHA256_HEX.fullmatch(digest):
        raise ValueError(f"{HELPER_SHA256_KEY} is a SHA-256 in lowercase hex")
    path = cfg.config_path
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines(keepends=True)
    top = next((i for i, line in enumerate(lines) if _TABLE_HEADER.match(line)), len(lines))  # the first table's
    line = f'{HELPER_SHA256_KEY} = "{digest}"\n'
    found = [i for i in range(top) if _HELPER_SHA256_LINE.match(lines[i])]
    if found:
        lines[found[0]] = line
    else:
        if top and not lines[top - 1].endswith("\n"):
            lines[top - 1] += "\n"
        lines.insert(top, line)
    written = "".join(lines)
    try:
        same = tomllib.loads(written) == {**tomllib.loads(text), HELPER_SHA256_KEY: digest}
    except tomllib.TOMLDecodeError:
        same = False
    if not same:  # a line that only looked like the key, inside a multi-line string, or a key spelt another way
        raise ValueError(f"gateway.toml: {HELPER_SHA256_KEY} cannot be written in place; "
                         f'set {HELPER_SHA256_KEY} = "{digest}" by hand')
    replace_file(path, written.encode("utf-8"), stat.S_IMODE(path.stat().st_mode))


def _keychain(run, argv: tuple[str, ...], what: str, errors: str = "replace") -> str:
    """What the login keychain prints for `argv`, within KEYCHAIN_TIMEOUT_S; `what` names the item in the RuntimeError
    of a read that ran out of time or was refused. By default undecodable bytes become a character that the item's form
    refuses, rather than an error that carries them."""
    try:
        done = run(list(argv), capture_output=True, text=True, errors=errors, timeout=KEYCHAIN_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"the keychain did not give up {what} in time") from None
    if done.returncode != 0:
        raise RuntimeError(f"the keychain would not give up {what}")
    return done.stdout


def _keychain_tag_key(run) -> bytes:
    text = _keychain(run, KEYCHAIN_ARGV, "the tag key", errors="strict")
    try:
        return base64.b64decode(text.strip(), validate=True)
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


def parse_webhook(text: str) -> Webhook:
    """The webhook's address `text` in its parts, when it has C7.6's form: `http` or `https`, a host, an optional
    port (else 80 or 443), and the path `/api/webhook/<id>`, with nothing else. One final line break, and then the
    spaces and tabs around the line, are stripped before the form is judged; anything else is judged as it stands.
    Whatever is wrong, the ValueError says the same words and never the text, since the text may hold the id.

    The host is one the call can encode: at most 253 characters of letters, digits, `-` and `.`, beginning with a
    letter or a digit, each label between its dots 1 to 63 characters, so no empty label and no final dot. One whose
    last label is all digits is an IPv4 address and must be one in full, four numbers of 0 to 255 with no leading
    zero: `999.999.999.999` and `10.1` are neither a name nor an address."""
    line = text.removesuffix("\n").removesuffix("\r").strip(" \t")
    found = _WEBHOOK.fullmatch(line)
    if found is None:
        raise ValueError(_WEBHOOK_OUT_OF_FORM)
    scheme, host, port, path = found.groups()
    if port is not None and int(port) > 65535:  # the pattern takes 1 to 99999
        raise ValueError(_WEBHOOK_OUT_OF_FORM)
    if len(host) > _HOST_MAX or (_DIGITS.fullmatch(host.rpartition(".")[2]) and not _ipv4(host)):
        raise ValueError(_WEBHOOK_OUT_OF_FORM)
    return Webhook(scheme=scheme, host=host, port=int(port) if port else _DEFAULT_PORTS[scheme], path=path)


def _ipv4(host: str) -> bool:
    """Whether `host` is an IPv4 address written in full, as `ipaddress` reads one."""
    try:
        ipaddress.IPv4Address(host)
    except ValueError:
        return False
    return True


def _dev_webhook(path: Path) -> str:
    try:
        return path.read_bytes().decode("utf-8", errors="replace")  # as above: bytes that are no text are out of form
    except OSError as exc:
        raise RuntimeError(f"the development gateway's {WEBHOOK_FILE} cannot be read in its state directory: "
                           f"{exc.strerror}") from None


def _private_lan(host: str, env: str) -> bool:
    """Whether plain http may go to `host` (C7.6): an IPv4 address of a private LAN, or for the development gateway
    one of hera's loopback; a host that is no IPv4 literal, a name among them, is neither."""
    try:
        address = ipaddress.IPv4Address(host)
    except ValueError:
        return False
    return any(address in net for net in _PRIVATE_LAN) or (env == "dev" and address in _LOOPBACK)


def load_webhook(cfg: Config, run=subprocess.run) -> Webhook | None:
    """The webhook's address, read once at the start (C7.6): None with no configuration for the notifier, and
    nothing is then read; else the login keychain's in production and the one line of `ha-webhook-url` in
    development. An address that cannot be read, is out of form, or whose transport C7.6 refuses is a RuntimeError,
    which stops the start: its sentence names the rule broken and the key of gateway.toml in it, never the address."""
    if cfg.ha is None:
        return None
    text = (_keychain(run, WEBHOOK_KEYCHAIN_ARGV, "the webhook's address") if cfg.env == "prod"
            else _dev_webhook(cfg.state_dir / WEBHOOK_FILE))
    try:
        hook = parse_webhook(text)
    except ValueError as exc:
        raise RuntimeError(str(exc)) from None
    if hook.scheme == "https":
        if cfg.ha.webhook_http:
            raise RuntimeError("the webhook's address is https, where ha_webhook_http = true in gateway.toml says "
                               "that it is called over plain http")
        return hook
    if not cfg.ha.webhook_http:
        raise RuntimeError("the webhook's address is plain http, which takes ha_webhook_http = true in gateway.toml")
    if cfg.ha.webhook_pin is not None:
        raise RuntimeError("the webhook's address is plain http, where ha_webhook_pin in gateway.toml has no "
                           "certificate to pin")
    if not _private_lan(hook.host, cfg.env):
        raise RuntimeError("the webhook's address is plain http to a host that is no private LAN address: "
                           "ha_webhook_http allows an IPv4 address in 10/8, 172.16/12 or 192.168/16"
                           + (", or in 127/8 for the development gateway" if cfg.env == "dev" else ""))
    return hook


def new_vapid_key_text() -> str:
    """A new VAPID key as its text (C7.10): a P-256 private key made here, its 32-byte scalar in 43 characters of
    base64url. Nothing keeps it: `agent-inbox vapid new` prints it for John to store."""
    scalar = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    return base64.urlsafe_b64encode(scalar.to_bytes(32, "big")).rstrip(b"=").decode("ascii")


def vapid_key_of(text: str) -> ec.EllipticCurvePrivateKey:
    """The P-256 private key that `text` holds, as `new_vapid_key_text` writes one: exactly 43 characters of
    base64url, the 32 bytes of a scalar from 1 to below the curve's order. Anything else is a ValueError that says
    `not a VAPID key` and never the text: another length, a character outside the alphabet, padding, a scalar that
    is no key's, and a second spelling of a scalar, with a padding bit set, so that a key has one text."""
    if _VAPID_KEY.fullmatch(text) is None:
        raise ValueError("not a VAPID key")
    scalar = base64.urlsafe_b64decode(text + "=")
    if base64.urlsafe_b64encode(scalar).rstrip(b"=") != text.encode("ascii"):
        raise ValueError("not a VAPID key")
    try:
        return ec.derive_private_key(int.from_bytes(scalar, "big"), ec.SECP256R1())
    except ValueError:  # zero, or the order and beyond
        raise ValueError("not a VAPID key") from None


def _dev_vapid(path: Path) -> str:
    """The text of the development gateway's `vapid-key`, which must grant nothing to the group or to others: the
    mode is read from the file that was opened, before a byte of it is."""
    try:
        with open(path, "rb") as f:
            if stat.S_IMODE(os.fstat(f.fileno()).st_mode) & 0o077:
                raise RuntimeError(f"the development gateway's {VAPID_FILE} must be mode 0600")
            return f.read().decode("utf-8", errors="replace")  # as above: bytes that are no text are out of form
    except OSError as exc:
        raise RuntimeError(f"the development gateway's {VAPID_FILE} cannot be read in its state directory: "
                           f"{exc.strerror}") from None


def load_vapid_key(cfg: Config, run=subprocess.run) -> ec.EllipticCurvePrivateKey | None:
    """The VAPID key, read once at the start (C7.10): None with no `push_contact`, and nothing is then read; else the
    login keychain's in production and the one line of `vapid-key`, mode 0600, in development. One final line break is
    stripped, and what is left must be the key's text whole (`vapid_key_of`). A key that cannot be read or is out of
    form is a RuntimeError, which stops the start: its sentence says what was wrong and never the key."""
    if cfg.push_contact is None:
        return None
    text = (_keychain(run, VAPID_KEYCHAIN_ARGV, "the VAPID key") if cfg.env == "prod"
            else _dev_vapid(cfg.state_dir / VAPID_FILE))
    try:
        return vapid_key_of(text.removesuffix("\n").removesuffix("\r"))
    except ValueError:
        raise RuntimeError("the VAPID key is not 43 characters of base64url that hold a P-256 private key") from None
