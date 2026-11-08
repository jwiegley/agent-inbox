"""The command-line tool: the global options, and the registry that each task's commands join."""
import argparse
import sqlite3
import subprocess
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.audit import verify_chain
from agent_inbox.config import Config, load_config, record_factor_helper_sha256
from agent_inbox.factor import factor_for, install_helper
from agent_inbox.limits import set_kill_switch
from agent_inbox.pairing import PairTicket, code_used_by, confirm_pairing, issue_pair_code, revoke_device, roster
from agent_inbox.store import open_store
from agent_inbox.tlsid import ensure_tls, leaf_pin
from agent_inbox.vocab import GatewayError, error_body

Handler = Callable[[argparse.Namespace, Config], int]
QRENCODE_TIMEOUT_S = 10
CONFIRMATIONS = ("y", "yes")  # what John types when the codes match; anything else, nothing included, is no


@dataclass(frozen=True)
class Command:
    help: str
    arguments: tuple[tuple[tuple[str, ...], dict], ...]
    fn: Handler


COMMANDS: dict[str, Command] = {}


def command(name: str, help: str, *arguments: tuple[tuple[str, ...], dict]) -> Callable[[Handler], Handler]:
    """Register `fn(args, cfg) -> int` as `agent-inbox NAME`. A two-word name such as "audit verify" nests
    under its first word. Each argument is the names and the keywords of one `add_argument` call."""
    def register(fn: Handler) -> Handler:
        COMMANDS[name] = Command(help, arguments, fn)
        return fn
    return register


def _add_command(subparsers, name: str, entry: Command) -> None:
    parser = subparsers.add_parser(name, help=entry.help)
    for names, options in entry.arguments:
        parser.add_argument(*names, **options)
    parser.set_defaults(fn=entry.fn)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="agent-inbox", description="The agent inbox gateway's command-line tool.")
    parser.add_argument("--env", choices=("prod", "dev"), default="prod",
                        help="which gateway: prod (the default), or dev, with its own state directory")
    parser.add_argument("--state-dir", type=Path, metavar="PATH",
                        help="the state directory, with gateway.toml in it (default: the environment's own)")
    commands = parser.add_subparsers(dest="command", metavar="COMMAND", required=True)
    groups: dict[str, list[tuple[str, Command]]] = {}
    for name, entry in COMMANDS.items():
        first, _, second = name.partition(" ")
        if second:
            groups.setdefault(first, []).append((second, entry))
        else:
            _add_command(commands, first, entry)
    for first, members in groups.items():
        group = commands.add_parser(first, help=", ".join(second for second, _ in members))
        nested = group.add_subparsers(dest="subcommand", metavar="SUBCOMMAND", required=True)
        for second, entry in members:
            _add_command(nested, second, entry)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    return args.fn(args, load_config(args.env, args.state_dir))


@command("audit verify", "check the audit chain from its base to its head")
def audit_verify(args: argparse.Namespace, cfg: Config) -> int:
    """Print `ok <n> records` and return 0, or `broken at <seq>`, naming the first record that does not hold, and
    return 1."""
    db = open_store(cfg.store_path)
    try:
        ok, broken, count = verify_chain(db)
    finally:
        db.close()
    print(f"ok {count} records" if ok else f"broken at {broken}")
    return 0 if ok else 1


@command("factor install", "copy hera's factor helper into the state directory and record its SHA-256",
         (("helper",), {"metavar": "HELPER", "type": Path, "help": "the helper built from factor/hera_factor.swift"}))
def factor_install(args: argparse.Namespace, cfg: Config) -> int:
    """Copy HELPER to the state directory's bin/hera-factor, then record its SHA-256 as `factor_helper_sha256` in
    gateway.toml, which `localauth` checks before each run (the coordinator's ruling on Task 9). Print where it went
    and the SHA-256 and return 0, or say what could not be done and return 1."""
    try:
        data = args.helper.read_bytes()
    except OSError as err:
        print(f"cannot read {args.helper}: {err.strerror or type(err).__name__}", file=sys.stderr)
        return 1
    try:
        helper, digest = install_helper(data, cfg.bin_dir)
    except OSError as err:  # nothing is recorded for a helper that is not in place
        print(f"cannot install into {cfg.bin_dir}: {err.strerror or type(err).__name__}", file=sys.stderr)
        return 1
    try:
        record_factor_helper_sha256(cfg, digest)
    except ValueError as err:  # gateway.toml would read back otherwise than written: John sets the line himself
        print(err, file=sys.stderr)
        return 1
    print(f"installed {helper}: SHA-256 {digest}")
    return 0


@command("pair", "pair a device, or with --rekey register an enrolled device's new roster key",
         (("--name",), {"required": True, "help": "the device, as hera's factor names it"}),
         (("--rekey",), {"metavar": "DEVICE", "help": "the active device whose roster key is replaced (C6.4)"}))
def pair(args: argparse.Namespace, cfg: Config) -> int:
    """Pair a device, or rekey one (C6): hera's factor, a one-time code shown as a QR code and as its link, a wait for
    the device's request until the code expires, then the comparison code, which John confirms at the terminal and
    with the factor again (CC-31). Returns 0 once the terminal has confirmed, else 1. A rekey is refused before the
    factor is asked for when its device is not active."""
    db = open_store(cfg.store_path)
    try:
        return _pair(db, cfg, args.name, args.rekey)
    finally:
        db.close()


def _pair(db: sqlite3.Connection, cfg: Config, name: str, rekey: str | None) -> int:
    if rekey is not None and not any(d["device_id"] == rekey and d["state"] == "active" for d in roster(db)):
        print(f"no active device {rekey} to rekey", file=sys.stderr)
        return 1
    factor, reason = factor_for(cfg), f"Pair {name} with the agent inbox"
    if not factor.confirm(reason):
        print("hera's factor was not given: nothing paired", file=sys.stderr)
        return 1
    now = time.time()
    pin = leaf_pin(ensure_tls(cfg.tls_dir, (cfg.lan, cfg.wg), now))
    ticket = issue_pair_code(db, cfg, pin, now, rekey=rekey)
    _show_link(ticket.url)
    used = _wait_for_device(db, ticket)
    if used is None:
        print("the code expired: run agent-inbox pair again", file=sys.stderr)
        return 1
    device_id, shown = used
    try:
        answer = input(f"Confirm on the phone: {shown[:3]} {shown[3:]} matches? [y/N] ")
    except EOFError:
        answer = ""
    # An unconfirmed rekey leaves its device active with the roster key it had (the coordinator's ruling on Task 10)
    if answer.strip().lower() not in CONFIRMATIONS:
        left = "keeps its old roster key" if rekey is not None else "stays pending until it is dropped"
        print(f"not confirmed: {device_id} {left}", file=sys.stderr)
        return 1
    if not factor.confirm(reason):
        left = "keeps its old roster key" if rekey is not None else "stays pending"
        print(f"hera's factor was not given: {device_id} {left}", file=sys.stderr)
        return 1
    try:
        device = confirm_pairing(db, device_id, time.time())
    except GatewayError as err:  # the device was revoked, or dropped, while John looked
        print(error_body(err, cfg.tz)[1]["error"]["reason"], file=sys.stderr)
        return 1
    if device["state"] == "active":
        print(f"paired {device_id}")
    else:
        print(f"confirmed {device_id}: approve it from an enrolled device")
    return 0


def _show_link(url: str) -> None:
    """The link as a QR code, when qrencode can draw it, then the link itself on its own line in any case (C6.1),
    for a device without a camera, such as the Simulator. Both are flushed before the wait that follows, as output
    to a pipe is otherwise held back."""
    try:
        drawn = subprocess.run(["qrencode", "-t", "ANSIUTF8", "-o", "-", url], stdout=subprocess.PIPE,
                               encoding="utf-8", timeout=QRENCODE_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError, ValueError):  # missing, too slow, or not UTF-8
        drawn = None
    if drawn is not None and drawn.returncode == 0:
        print(drawn.stdout, end="")
    else:
        print("qrencode could not draw the QR code: open the link on the device", file=sys.stderr)
    print(url, flush=True)


def _wait_for_device(db: sqlite3.Connection, ticket: PairTicket) -> tuple[str, str] | None:
    """Look once a second for the device that used the code, until the code expires: its id and the comparison code,
    or None. The last look comes after the expiry, so a device that posted in the code's last second is seen."""
    while True:
        used = code_used_by(db, ticket.code)
        if used is not None or time.time() > ticket.expires_at:
            return used
        time.sleep(1)


@command("revoke", "revoke a device at hera, which needs no factor",
         (("device",), {"metavar": "DEVICE", "help": "the device's id"}))
def revoke(args: argparse.Namespace, cfg: Config) -> int:
    """Revoke DEVICE as the terminal (C3.6, design §13.8): print `revoked <id>` and return 0, or say that there is no
    such device and return 1."""
    db = open_store(cfg.store_path)
    try:
        device = revoke_device(db, args.device, "terminal", time.time())
    except GatewayError as err:
        if err.code != "not_found":  # the terminal revokes any device, so nothing else can refuse it
            raise
        print(f"no device {args.device}", file=sys.stderr)
        return 1
    finally:
        db.close()
    print(f"revoked {device['device_id']}")
    return 0


@command("disable", "set the kill switch: every write is refused, answers and messages alike, until enable")
def disable(args: argparse.Namespace, cfg: Config) -> int:
    """Set the kill switch (§13.10), which only the terminal sets or clears. Return 0 once it is set, or 1 when it
    cannot be."""
    return _kill_switch(cfg, True)


@command("enable", "clear the kill switch that disable set")
def enable(args: argparse.Namespace, cfg: Config) -> int:
    """Clear the kill switch. Return 0 once it is clear, or 1 when it cannot be. The breaker and the paused paths
    stay as they are."""
    return _kill_switch(cfg, False)


def _kill_switch(cfg: Config, on: bool) -> int:
    db = open_store(cfg.store_path)
    try:
        changed = set_kill_switch(db, cfg, on, time.time())
    except OSError as err:
        print(f"cannot {'set' if on else 'clear'} the kill switch: {err.strerror or type(err).__name__}",
              file=sys.stderr)
        return 1
    finally:
        db.close()
    if not changed:
        print(f"the kill switch was already {'on' if on else 'off'}")
    elif on:
        print("kill switch on: every write is refused until agent-inbox enable")
    else:
        print("kill switch off")
    return 0
