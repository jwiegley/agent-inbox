"""The command-line tool: the global options, and the registry that each task's commands join."""
import argparse
import asyncio
import fcntl
import hashlib
import json
import os
import shlex
import shutil
import sqlite3
import stat
import subprocess
import sys
import time
import tomllib
from collections.abc import Callable
from contextlib import closing, contextmanager, suppress
from uuid import uuid4
from dataclasses import dataclass
from functools import partial
from pathlib import Path

from agent_inbox.audit import append_audit, audit_body, verify_chain
from agent_inbox.clock import is_timestamp, parse_ts, ts
from agent_inbox.config import Config, StatePaths, load_config, new_vapid_key_text, record_factor_helper_sha256
from agent_inbox.devfleet import askfleet, codexfleet, fakeha, fakepush, fleet, review, wardenfleet
from agent_inbox.drain import marker_identity
from agent_inbox.factor import factor_for, install_helper
from agent_inbox.gitrepo import GitFailed, empty_tree, git_text, resolve_commit
from agent_inbox.health import measurements
from agent_inbox.launch import data_dir
from agent_inbox.limits import Switches, make_kill_switch
from agent_inbox.logrule import log_event, setup_logging
from agent_inbox.pairing import (PairTicket, awaiting_terminal, code_used_by, confirm_pairing, issue_pair_code,
                                 phone_id, revoke_device, roster)
from agent_inbox.readers.routerstore import RouterUnavailable, connect_ro
from agent_inbox.routercopy import DEV_REPO, STORES, _blob, _hashes, approve, repo_of, router_status
from agent_inbox.sanitize import WEB_NAME_MOST, pairing_name, sanitize
from agent_inbox.server import AlreadyServing, serve, serving
from agent_inbox.shape.risk import risk_report
from agent_inbox.store import WrongEnvironment, open_ro, open_store, txn
from agent_inbox.vocab import (PHONE_REVOKED, REFUSALS, REPORT_LINES, GatewayError, error_body,
                               pair_confirm_prompt)

Handler = Callable[[argparse.Namespace, Config | StatePaths], int]
QRENCODE_TIMEOUT_S = 10
# What John types to say yes, when the codes match or to approve a commit; anything else, nothing included, is no
CONFIRMATIONS = ("y", "yes")


@dataclass(frozen=True)
class Command:
    help: str
    arguments: tuple[tuple[tuple[str, ...], dict], ...]
    fn: Handler
    reads_config: bool = True  # False: `fn` takes the state directory's paths alone, and gateway.toml is never read


COMMANDS: dict[str, Command] = {}


def command(name: str, help: str, *arguments: tuple[tuple[str, ...], dict],
            reads_config: bool = True) -> Callable[[Handler], Handler]:
    """Register `fn(args, cfg) -> int` as `agent-inbox NAME`. A two-word name such as "audit verify" nests
    under its first word. Each argument is the names and the keywords of one `add_argument` call. With `reads_config`
    false, `cfg` is the state directory's `StatePaths`, from `--env` and `--state-dir` alone, and gateway.toml is not
    read, so that a file that cannot be read stands in the command's way no more than an absent one."""
    def register(fn: Handler) -> Handler:
        COMMANDS[name] = Command(help, arguments, fn, reads_config)
        return fn
    return register


def _add_command(subparsers, name: str, entry: Command) -> None:
    parser = subparsers.add_parser(name, help=entry.help)
    for names, options in entry.arguments:
        parser.add_argument(*names, **options)
    parser.set_defaults(fn=entry.fn, reads_config=entry.reads_config)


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
    """Run the command that `argv` names on the gateway.toml of its environment, or, for a command that reads none,
    `disable`, `enable`, `devices` and `vapid new`, on its state directory's paths alone. A gateway.toml that cannot
    be read, as one not there, or that `load_config` refuses, as one that is not UTF-8 or not TOML, one with a key not
    listed or one whose address is not unicast IPv4, is one line on stderr and exit 2, as a usage error is
    (`_config_refused`); so is a store that is the other environment's (`store.WrongEnvironment`), which no command
    acts on; and so, before anything is read or made, is a `--state-dir` that is the other environment's own state
    directory (`config.StatePaths.of`; M29's second half, the residual round's ruling)."""
    args = build_parser().parse_args(argv)
    try:
        paths = StatePaths.of(args.env, args.state_dir)
    except ValueError as err:
        print(f"agent-inbox: {err}", file=sys.stderr)
        return 2
    cfg: Config | StatePaths = paths
    if args.reads_config:
        try:
            cfg = load_config(args.env, args.state_dir)
        except (OSError, ValueError) as err:
            return _config_refused(args, paths, err)
    try:
        return args.fn(args, cfg)
    except WrongEnvironment as err:  # the store is the other gateway's (`store.open_store`): nothing was done
        print(f"agent-inbox: {err}", file=sys.stderr)
        return 2


def _config_refused(args: argparse.Namespace, paths: StatePaths, err: OSError | ValueError) -> int:
    """The refusal of a gateway.toml that `err` stopped: for `serve`, first `server.failed` with the error's class in
    the state directory's log, where the log can be opened and no other gateway serves that directory, whose log it is
    (`server.serving`), as a fault of a start is logged (`serve_command`); then one line on stderr, naming the file and
    what was wrong with it; and exit 2."""
    if isinstance(err, OSError):
        line = f"cannot read {paths.config_path}: {_why(err)}"
    elif isinstance(err, UnicodeDecodeError):  # tomllib decodes the bytes before it parses them
        line = f"{paths.config_path} is not UTF-8: {err}"
    elif isinstance(err, tomllib.TOMLDecodeError):
        line = f"{paths.config_path} is not TOML: {err}"
    else:
        line = str(err)  # load_config's own refusals name gateway.toml
    if args.fn is serve_command:
        with suppress(OSError):  # no log to write to, or no lock to look at: the line on stderr alone says it
            if not serving(paths):
                setup_logging(paths.log_path)
                log_event("server.failed", error=type(err).__name__.lower())
    print(f"agent-inbox: {line}", file=sys.stderr)
    return 2


@command("audit verify", "check the audit chain from its base to its head, and the records prune kept below its base")
def audit_verify(args: argparse.Namespace, cfg: Config) -> int:
    """Print `ok <n> records` and return 0, or `broken at <seq>`, naming the first record that does not hold, and
    return 1."""
    db = open_store(cfg.store_path, cfg.env)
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


@command("pair", "pair a browser under --name",
         (("--name",), {"required": True, "help": "the device, as hera's factor names it"}))
def pair(args: argparse.Namespace, cfg: Config) -> int:
    """Pair a browser (C6): hera's factor, a one-time code shown as a QR code and as its link, a wait for the
    device's request until the code expires, then the comparison code, which John confirms at the terminal and with
    the factor again (CC-31). Returns 0 once the terminal has confirmed, else 1. Any pairing is refused before the
    factor is asked for while no gateway serves the state directory (`server.serving`), since the device's request
    reaches the store only through one. A factor helper refused for its SHA-256 is recorded in the audit as
    `factor-mismatch`.

    `--name` is the device's name, kept as the sanitizer leaves it with each run of whitespace one space, and one
    that keeps nothing visible is refused before the factor, as is one that is then longer than WEB_NAME_MOST
    characters. The link is the web link (C6.1), a development gateway's loopback link on the line after it where its
    origin is another. The terminal's confirmation makes the browser active, and then each older active web device of
    its name is offered for revocation (`_offer_older`), which changes no exit."""
    db = open_store(cfg.store_path, cfg.env)
    try:
        return _pair(db, cfg, args.name)
    finally:
        db.close()


def _pair(db: sqlite3.Connection, cfg: Config, name: str) -> int:
    name = pairing_name(name)  # the device's name, which the code's row keeps (C6.2)
    if not name:
        print("--name must hold something visible", file=sys.stderr)
        return 1
    if len(name) > WEB_NAME_MOST:
        print(f"--name must be at most {WEB_NAME_MOST} characters", file=sys.stderr)
        return 1
    # The device's request reaches the store only through a gateway that serves it: none asks nothing and issues no
    # code, rather than waiting the code out (F17 of the whole-branch review, ruled by the coordinator).
    try:
        served = serving(cfg)
    except OSError as err:
        print(f"cannot tell whether a gateway serves {cfg.state_dir}: {_why(err)}", file=sys.stderr)
        return 1
    if not served:
        how = "agent-inbox --env dev serve" if cfg.env == "dev" else "its LaunchAgent or agent-inbox serve"
        print(f"no gateway serves {cfg.state_dir}: start it first, with {how}", file=sys.stderr)
        return 1
    factor = factor_for(cfg, on_mismatch=partial(_record_factor_mismatch, db, cfg))
    reason = f"Pair {name} with the agent inbox"
    if not factor.confirm(reason):
        print("hera's factor was not given: nothing paired", file=sys.stderr)
        return 1
    ticket = issue_pair_code(db, cfg, time.time(), name=name)
    _show_links(ticket.urls)
    used = _wait_for_device(db, ticket)
    if used is None:
        print("the code expired: run agent-inbox pair again", file=sys.stderr)
        return 1
    device_id, shown = used
    try:
        answer = input(pair_confirm_prompt(shown, awaiting_terminal(db, device_id)))
    except EOFError:
        answer = ""
    if answer.strip().lower() not in CONFIRMATIONS:
        print(f"not confirmed: {device_id} stays pending until it is dropped", file=sys.stderr)
        return 1
    if not factor.confirm(reason):
        print(f"hera's factor was not given: {device_id} stays pending", file=sys.stderr)
        return 1
    try:
        device = confirm_pairing(db, device_id, time.time())
    except GatewayError as err:  # the device was revoked, or dropped, while John looked
        print(error_body(err, cfg.tz)[1]["error"]["reason"], file=sys.stderr)
        return 1
    print(f"paired {device_id}")
    _offer_older(db, cfg, device)
    return 0


def _record_factor_mismatch(db: sqlite3.Connection, cfg: Config, found: str | None) -> None:
    """Append `factor-mismatch` to the audit when hera's factor refuses its helper for its SHA-256, beside the
    factor's line on stderr, so that the refusal outlives the terminal (the coordinator's ruling on Task 10d): the
    SHA-256 of the helper found, or None when it could not be read, and the one gateway.toml records, or None. A
    record that cannot be written is said on stderr, and the factor refuses all the same."""
    now = time.time()
    try:
        append_audit(db, audit_body("factor-mismatch", now, helper_sha256=found,
                                    recorded_sha256=cfg.factor_helper_sha256), now)
    except sqlite3.Error as err:  # the store busy past its timeout, or unwritable
        print(f"the refusal could not be recorded in {cfg.store_path}: {_why(err)}", file=sys.stderr)


def _show_links(urls: tuple[str, ...]) -> None:
    """The first link as a QR code, when qrencode can draw it, then every link on its own line, in their order, in any
    case (C6.1), for a device without a camera: the web link and, for a development gateway whose origin is another,
    its loopback link after it. All are flushed before the wait that follows, as output to a pipe is otherwise held
    back."""
    try:
        drawn = subprocess.run(["qrencode", "-t", "ANSIUTF8", "-o", "-", urls[0]], stdout=subprocess.PIPE,
                               encoding="utf-8", timeout=QRENCODE_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError, ValueError):  # missing, too slow, or not UTF-8
        drawn = None
    if drawn is not None and drawn.returncode == 0:
        print(drawn.stdout, end="")
    else:
        print("qrencode could not draw the QR code: open the link on the device", file=sys.stderr)
    print("\n".join(urls), flush=True)


def _wait_for_device(db: sqlite3.Connection, ticket: PairTicket) -> tuple[str, str] | None:
    """Look once a second for the device that used the code, until the code expires: its id and the comparison code,
    or None. The last look comes after the expiry, so a device that posted in the code's last second is seen."""
    while True:
        used = code_used_by(db, ticket.code)
        if used is not None or time.time() > ticket.expires_at:
            return used
        time.sleep(1)


def _offer_older(db: sqlite3.Connection, cfg: Config, device: dict) -> None:
    """After a browser is paired (C6.1; the design of 2026-11-16, 5.3): for each other device of the roster that is
    active, of platform `web` and of `device`'s name, the oldest paired first, ask `Revoke the older <name> (<device
    id>, paired <its paired_at>)? [y/N] `, so that a browser paired again after its key was lost leaves no dead entry
    behind. On `y` or `yes` the device is revoked as `agent-inbox revoke` revokes one, with no factor, and `revoked
    <id>` is printed; where it was the device that gateway.toml's `ha_iphone` names, Home Assistant's path is off
    from then (C7.7), web push going on where a browser holds a subscription, and stderr says so
    (`_say_ha_iphone_revoked`). Anything else, the end of input included, leaves the device as it is.

    Where `ha_iphone` holds a pairing's name and that name is `device`'s, the phone's browser paired again, the
    older entry was the phone until `device` became active beside it, and `device`, the newer pairing, has been the
    phone from that moment (`pairing.phone`): the older one's revocation here is none of the phone's, nothing is
    said on stderr, and nothing changes for Home Assistant's path whether it is revoked or left."""
    ha_iphone = None if cfg.ha is None else cfg.ha.iphone
    older = [other for other in roster(db)
             if other["device_id"] != device["device_id"] and other["state"] == "active"
             and other["platform"] == "web" and other["name"] == device["name"]]
    for other in sorted(older, key=lambda entry: entry["paired_at"]):  # a timestamp's text sorts as its time does
        older_id = other["device_id"]
        try:
            answer = input(f"Revoke the older {other['name']} ({older_id}, paired {other['paired_at']})? [y/N] ")
        except EOFError:
            answer = ""
        if answer.strip().lower() not in CONFIRMATIONS:
            continue
        named = phone_id(db, ha_iphone)
        revoke_device(db, older_id, time.time(), ha_iphone=ha_iphone)
        print(f"revoked {older_id}")
        _say_ha_iphone_revoked(cfg, older_id, named, phone_id(db, ha_iphone))


def _say_ha_iphone_revoked(cfg: Config, device_id: str, named: str | None, left: str | None) -> None:
    """After the terminal has revoked `device_id`, by `agent-inbox revoke` or by `pair`'s offer (C3.6, C6.1): where it
    is the device that gateway.toml's `ha_iphone` named, `named` being that device's id as it was read just before
    the revocation (`pairing.phone_id`), stderr says its row of C11.13 (`vocab.PHONE_REVOKED`). Where the key holds
    the device's id: `<id> was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key
    names an active device`. Where it holds a pairing's name, and no active device carries the name any longer,
    `left`, what the key names after the revocation, being None: `<id> was the phone, which ha_iphone names as
    <name>: Home Assistant's notifications are off until a browser is paired under that name`, which is what is
    true then, no change of the key being needed. Where an older active device of the name is left, it is the
    phone from then and the path stays on, so nothing is said. The line is of Home Assistant's path, which is the
    one that device carries; one act has one answer, whichever command did it (M3 of the whole-branch review).
    Nothing is said of any other device, or with no configuration of Home Assistant's."""
    if cfg.ha is None or device_id != named:
        return
    name = cfg.ha.phone_name
    if name is None or left is None:
        print(PHONE_REVOKED["id" if name is None else "name"].format(id=device_id, name=name), file=sys.stderr)


@command("revoke", "revoke a device at hera, which needs no factor",
         (("device",), {"metavar": "DEVICE", "help": "the device's id"}))
def revoke(args: argparse.Namespace, cfg: Config) -> int:
    """Revoke DEVICE as the terminal (C3.6, design §13.8): print `revoked <id>` and return 0, or say that there is no
    such device and return 1. Where gateway.toml holds the notifier's configuration, the revocation is told what
    names its iPhone, the key's device id or its pairing's name, whose nonces and queue go with it (C7.7); and where
    DEVICE is that one, stderr says that Home Assistant's path is off, in the line that `pair`'s offer has for the
    same act (`_say_ha_iphone_revoked`)."""
    db = open_store(cfg.store_path, cfg.env)
    ha_iphone = None if cfg.ha is None else cfg.ha.iphone
    try:
        named = phone_id(db, ha_iphone)
        device = revoke_device(db, args.device, time.time(), ha_iphone=ha_iphone)
        left = phone_id(db, ha_iphone)
    except GatewayError as err:
        if err.code != "not_found":  # the terminal revokes any device, so nothing else can refuse it
            raise
        print(f"no device {args.device}", file=sys.stderr)
        return 1
    finally:
        db.close()
    print(f"revoked {device['device_id']}")
    _say_ha_iphone_revoked(cfg, device["device_id"], named, left)
    return 0


@command("devices", "list the paired devices with their ids, read-only", reads_config=False)
def devices(args: argparse.Namespace, cfg: StatePaths) -> int:
    """Print the roster, revoked devices included, in the order of their first requests to pair, one line a device:
    `<device_id>  <state>  <platform>  <name>`, two spaces between the four, the name last because it alone may hold
    spaces, each run of whitespace in it shown as one space so that a line holds no tab and no line break. An empty
    roster prints nothing. Nothing is written, no audit record either; return 0. The id is what `ha_iphone` and
    `revoke` take.

    gateway.toml is never read (M1 of the notifier's whole-branch review, as ruled): the command is how John finds
    the id that `ha_iphone` takes, so it runs whatever the `ha_` keys hold, the other four written and that one not
    yet among them, where `load_config` refuses such a file. With no gateway.toml to vouch for the state directory,
    a store that is not there is not made: one line on stderr and exit 2, as for a gateway.toml not there."""
    if not cfg.store_path.is_file():
        print(f"agent-inbox: no store at {cfg.store_path}", file=sys.stderr)
        return 2
    with closing(open_store(cfg.store_path, cfg.env)) as db:
        listed = roster(db)
    for device in listed:
        print(f"{device['device_id']}  {device['state']}  {device['platform']}  {' '.join(device['name'].split())}")
    return 0


@command("vapid new", "print a new VAPID key for web push, for John to store; nothing is written", reads_config=False)
def vapid_new(args: argparse.Namespace, cfg: StatePaths) -> int:
    """Print a new VAPID key (C7.10; CC-87), its one line on stdout, and on stderr where John stores it and what a new
    key ends; return 0. Nothing is read and nothing written: no gateway.toml, no store, no keychain and no file, so the
    key is in no place until John puts it in one."""
    print(new_vapid_key_text())
    print("Store it as the keychain item agent-inbox-vapid-key, or for the development gateway as the file vapid-key, "
          "mode 0600, in its state directory. A new key ends every web push subscription.", file=sys.stderr)
    return 0


@contextmanager
def _maintenance_lock(cfg: StatePaths):
    path = cfg.maintenance_path.with_suffix(".lock")
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise OSError("maintenance lock is not a regular file")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def _record_maintenance(cfg: StatePaths, marker_id: str, on: bool) -> None:
    with closing(open_store(cfg.store_path, cfg.env)) as db, txn(db):
        if not on:
            last = db.execute("SELECT body FROM audit WHERE op = 'maintenance-drain' ORDER BY seq DESC LIMIT 1").fetchone()
            body = {} if last is None else json.loads(last[0])
            if body.get("marker_id") != marker_id or body.get("on") not in (True, False):
                raise ValueError("no matching audited maintenance start")
            if body["on"] is False:
                return  # a prior release was audited but its unlink failed
        now = time.time()
        append_audit(db, audit_body("maintenance-drain", now, on=on, marker_id=marker_id), now)


@command("maintenance-status", "inspect the maintenance barrier without releasing it", reads_config=False)
def maintenance_status(args: argparse.Namespace, cfg: StatePaths) -> int:
    path = cfg.maintenance_path
    try:
        with _maintenance_lock(cfg):
            try:
                path.lstat()
            except FileNotFoundError:
                print("maintenance marker absent")
                return 0
            from agent_inbox.drain import Drain
            marker_id = Drain(path).marker_id()
            if marker_id is None:
                print("maintenance admission is closed; marker is invalid or unreadable")
            else:
                print(f"maintenance admission is closed; marker ID: {marker_id}")
            print("marker presence does not prove that work is drained")
            return 0
    except OSError as err:
        print(f"cannot inspect maintenance marker at {path}: {_why(err)}", file=sys.stderr)
        return 1


@command("maintenance-recover", "audit and release an inspected exceptional regular-file marker",
         (("sha256",), {"help": "SHA-256 of the marker bytes, independently inspected by the operator"}),
         reads_config=False)
def maintenance_recover(args: argparse.Namespace, cfg: StatePaths) -> int:
    path = cfg.maintenance_path
    try:
        with _maintenance_lock(cfg):
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            try:
                entry = os.fstat(fd)
                if not stat.S_ISREG(entry.st_mode) or entry.st_size > 4096:
                    raise ValueError("marker is not a small regular file")
                raw = os.read(fd, 4097)
                if len(raw) != entry.st_size or hashlib.sha256(raw).hexdigest() != args.sha256:
                    raise ValueError("marker digest does not match")
                with closing(open_store(cfg.store_path, cfg.env)) as db:
                    now = time.time()
                    append_audit(db, audit_body("maintenance-recover", now, marker_sha256=args.sha256), now)
                current = path.lstat()
                if (not os.path.samestat(entry, current) or current.st_size != entry.st_size
                        or current.st_mtime_ns != entry.st_mtime_ns or current.st_ctime_ns != entry.st_ctime_ns):
                    raise OSError("maintenance marker changed during recovery")
                path.unlink()
            finally:
                os.close(fd)
    except Exception as err:
        print(f"cannot recover maintenance marker at {path}: {_why(err)}", file=sys.stderr)
        return 1
    print("maintenance marker recovered; independent write controls are unchanged")
    return 0


@command("maintenance-drain", "set the maintenance marker and record it; does not stop the gateway",
         reads_config=False)
def maintenance_drain(args: argparse.Namespace, cfg: StatePaths) -> int:
    path = cfg.maintenance_path
    marker_id = str(uuid4())
    try:
        with _maintenance_lock(cfg):
            try:
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            except FileExistsError:
                print("maintenance marker already exists; unchanged and not claimed by this command", file=sys.stderr)
                return 1
            try:
                with os.fdopen(fd, "w", encoding="ascii") as marker:
                    marker.write(marker_id + "\n")
                _record_maintenance(cfg, marker_id, True)
            except Exception as err:
                print(f"maintenance marker is set at {path}, but initialization or audit failed: {_why(err)}", file=sys.stderr)
                return 1
    except OSError as err:
        print(f"cannot set maintenance marker at {path}: {_why(err)}", file=sys.stderr)
        return 1
    print(f"maintenance marker set: {marker_id}; this does not prove the running gateway is drained")
    return 0


@command("maintenance-resume", "release the named maintenance marker after operator verification",
         (("marker_id",), {"help": "the exact identifier printed by maintenance-drain"}), reads_config=False)
def maintenance_resume(args: argparse.Namespace, cfg: StatePaths) -> int:
    path = cfg.maintenance_path
    try:
        with _maintenance_lock(cfg):
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            try:
                entry = os.fstat(fd)
                if not stat.S_ISREG(entry.st_mode) or marker_identity(os.read(fd, 38)) != args.marker_id:
                    print("maintenance marker does not match; unchanged", file=sys.stderr)
                    return 1
                _record_maintenance(cfg, args.marker_id, False)
                if not os.path.samestat(entry, path.lstat()):
                    raise OSError("maintenance marker changed during release")
                path.unlink()
            finally:
                os.close(fd)
    except Exception as err:
        print(f"cannot release maintenance marker at {path}: {_why(err)}", file=sys.stderr)
        return 1
    print("maintenance marker released; independent write controls are unchanged")
    return 0


@command("disable", "set the kill switch: every write is refused, answers and messages alike, until enable",
         reads_config=False)
def disable(args: argparse.Namespace, cfg: StatePaths) -> int:
    """Set the kill switch (§13.10), which only the terminal sets or clears, then record the change (§12.9). The
    file comes first and the store only after it, so that a store that cannot be opened or written never stands in
    the way of the stop: the switch is on all the same, and a line on stderr says that its record is not written.
    gateway.toml is never read, since the switch's path is the state directory's, so that a file mistyped or missing
    never stands in its way either (the coordinator's ruling on the whole-branch review's triage). Return 0 once the
    switch is on and recorded, or when it was on already, and 1 otherwise; each failure's line names the file."""
    path, now = cfg.kill_switch_path, time.time()
    try:
        made = make_kill_switch(cfg)
    except OSError as err:
        print(f"cannot set the kill switch: {path}: {_why(err)}", file=sys.stderr)
        return 1
    if not made:
        print("the kill switch was already on")
        return 0
    # Said at once, before any wait for the store's lock
    print("kill switch on: every write is refused until agent-inbox enable", flush=True)
    try:
        _record_kill_switch(cfg, True, now)
    except Exception as err:  # whatever stops the record: the store busy, read-only, corrupt or of another version
        print(f"the kill switch is on at {path}, but its record could not be written to {cfg.store_path}: "
              f"{_why(err)}", file=sys.stderr)
        return 1
    return 0


@command("enable", "clear the kill switch that disable set", reads_config=False)
def enable(args: argparse.Namespace, cfg: StatePaths) -> int:
    """Clear the kill switch: record the change (§12.9), then remove the file. The record is committed before the
    file goes, so that no clearing goes unrecorded: a record that cannot be written leaves the switch on. A removal
    that fails after its record leaves the switch on as well, recorded as cleared, and its line says so. A
    directory at the path, which nothing here removes, is refused before anything is recorded. Like `disable`, it
    reads no gateway.toml. Return 0 once the switch is off, or when it was off already, and 1 while it stays on; each
    failure's line names the file. The breaker and the paused paths stay as they are."""
    path, now = cfg.kill_switch_path, time.time()
    try:
        entry = path.lstat()
    except FileNotFoundError:
        print("the kill switch was already off")
        return 0
    except OSError as err:  # what cannot be looked at counts as set (Switches.kill_switch_on), and stays so
        print(f"cannot clear the kill switch: {path}: {_why(err)}", file=sys.stderr)
        return 1
    if stat.S_ISDIR(entry.st_mode):
        print(f"cannot clear the kill switch: {path}: is a directory, which enable does not remove", file=sys.stderr)
        return 1
    try:
        _record_kill_switch(cfg, False, now)
    except Exception as err:  # whatever stops the record, as for disable: the switch stays on
        print(f"cannot clear the kill switch at {path}: its record could not be written to {cfg.store_path}: "
              f"{_why(err)}", file=sys.stderr)
        return 1
    try:
        path.unlink(missing_ok=True)  # gone already, as by hand meanwhile, is as good as removed
    except OSError as err:
        print(f"cannot clear the kill switch: {path}: {_why(err)}; its clearing is recorded, but writes stay refused "
              "until the file is gone", file=sys.stderr)
        return 1
    print("kill switch off")
    return 0


def _record_kill_switch(cfg: StatePaths, on: bool, now: float) -> None:
    """Append `kill-switch` with `on` to the audit (§12.9), committed by the time this returns."""
    db = open_store(cfg.store_path, cfg.env)
    try:
        append_audit(db, audit_body("kill-switch", now, on=on), now)
    finally:
        db.close()


@command("breaker reset", "clear the tripped breaker at hera, after hera's factor")
def breaker_reset(args: argparse.Namespace, cfg: Config) -> int:
    """Clear the tripped breaker as the terminal (C3.6, CC-83; the design of 2026-11-16, 16.3 item 1): the one reset
    there is, since no device clears the breaker. In this
    order: a breaker that is not tripped is said on stderr by its refusal's line, the factor not asked, and returns 1;
    hera's factor, without which the breaker stays tripped, 1; then the reset, recorded as the terminal's with no
    signature (`Switches.reset_breaker`), `breaker reset: tripped since <since> for <cause>` printed, and 0. It needs
    no gateway serving: one that serves follows the reset by the count of resets that the store keeps, before it
    next counts anything toward a trip, whether or not it had read the breaker tripped (`Switches`). A
    factor helper refused for its SHA-256 is recorded in the audit as `factor-mismatch`, as `pair` records it. The
    kill switch and the paused paths stay as they are."""
    db = open_store(cfg.store_path, cfg.env)
    try:
        return _breaker_reset(db, cfg)
    finally:
        db.close()


def _breaker_reset(db: sqlite3.Connection, cfg: Config) -> int:
    switches, not_tripped = Switches(db, cfg), REFUSALS["breaker_not_tripped"][1]
    was = switches.breaker()
    if not was["tripped"]:
        print(not_tripped, file=sys.stderr)
        return 1
    factor = factor_for(cfg, on_mismatch=partial(_record_factor_mismatch, db, cfg))
    if not factor.confirm("Reset the agent inbox's breaker"):
        print("hera's factor was not given: the breaker stays tripped", file=sys.stderr)
        return 1
    try:
        switches.reset_breaker(time.time(), by="terminal")
    except GatewayError as err:
        if err.code != "breaker_not_tripped":  # the terminal's reset is refused for nothing else
            raise
        print(not_tripped, file=sys.stderr)  # a device cleared it while the factor was asked
        return 1
    print(f"breaker reset: tripped since {was['since']} for {was['cause']}")
    return 0


@command("approve-router", "approve a commit of the review's repository as the router copy",
         (("commit",), {"metavar": "COMMIT", "nargs": "?", "default": "HEAD",
                        "help": "the commit to approve (default: the HEAD of the review's repository: the conductor's, "
                                "or in development the stand-in once one stands)"}))
def approve_router(args: argparse.Namespace, cfg: Config) -> int:
    """Approve COMMIT as the router copy, as the terminal (design §12.1, §16.0): show the approved copy and the commits
    and files changed since it, up to COMMIT, ask `Approve <commit>? [y/N]`, and on a yes approve it. Print `approved
    <commit>` and return 0, or say why not and return 1. The terminal may approve any commit with the six files; the
    phone only the HEAD that its review shows, while no file's diff is one the sanitizer altered, of which the review
    here warns. The repository is `routercopy.repo_of`'s: the conductor's, or in development the stand-in for it once
    `dev-fleet review` has made one, which holds every commit of the conductor's by its id, and whose HEAD is then
    the commit approved where none is given."""
    try:
        repo = repo_of(cfg)
    except GitFailed as err:  # whether a stand-in stands could not be told: nothing is read in its place
        print(f"cannot read {cfg.state_dir / DEV_REPO}: {err}", file=sys.stderr)
        return 1
    return _approve_commit(cfg, args.commit, repo)


# What a router copy needs of R1 and R2 for the app's answers and messages to be sent through it (F14 of the
# whole-branch review, with the coordinator's ruling): each one's marker in its director file at the commit, and what
# John sends that goes unsent through a copy that lacks it.
R1R2 = (("R1", "discord_qna.py", '"principal"', "answers to cards"),
        ("R2", "direct_threads.py", "def submit_main", "messages to discussions"))


def _lacking_r1r2(repo: Path, commit: str) -> list[tuple[str, str, str, str]]:
    """Each of R1 and R2, as R1R2 gives it, whose marker `commit`'s director file lacks: a file the commit lacks, or
    whose content git cannot give, lacks it too."""
    found = []
    for change in R1R2:
        _, name, marker, _ = change
        data = _blob(repo, commit, name)
        if data is None or marker.encode() not in data:
            found.append(change)
    return found


def _approve_commit(cfg: Config, rev: str, repo: Path) -> int:
    """approve-router's dialogue, as the terminal: the commit that `rev` names in `repo`; the router copy's review up
    to it (`routercopy.router_status`, `_show_review`), and before the first approval the commit itself and its
    files, or why git could not list it, as when the approved commit is gone from the repository, after which John
    may approve all the same; a warning of what the commit lacks (`_warn_lacking`); `Approve <commit>? [y/N]`, and
    after a yes, when the commit lacks anything, `Approve <commit> without <what>? [y/N]`; and on a yes the approval
    (`routercopy.approve`), with `listed_only` false, since the terminal may approve any commit. `approved <commit>`
    and 0, or why not on stderr and 1."""
    with closing(open_store(cfg.store_path, cfg.env)) as db:
        try:
            commit = resolve_commit(repo, rev)
        except GitFailed as err:
            print(f"cannot read {repo}: {err}", file=sys.stderr)
            return 1
        if commit is None:
            print(f"no commit {rev} in {repo}", file=sys.stderr)
            return 1
        try:
            _show_review(router_status(db, cfg, upto=commit), commit, repo)
        except GitFailed as err:
            print(f"cannot list the changes since the approved router copy: {err}", file=sys.stderr)
        missing = _warn_lacking(repo, commit)
        questions = [f"Approve {commit}? [y/N] "]
        if missing:
            questions.append(f"Approve {commit} without {' and '.join(change[0] for change in missing)}? [y/N] ")
        for question in questions:
            try:
                answer = input(question)
            except EOFError:
                answer = ""
            if answer.strip().lower() not in CONFIRMATIONS:
                print(f"not approved: {commit}", file=sys.stderr)
                return 1
        try:
            approved = approve(db, cfg, commit, "terminal", time.time(), listed_only=False)
        except GatewayError as err:  # approved already, or not a commit that may be approved
            print(error_body(err, cfg.tz)[1]["error"]["reason"], file=sys.stderr)
            return 1
        except (GitFailed, OSError) as err:  # nothing is recorded: a copy or a file that could not be written
            print(f"cannot approve {commit}: {_why(err)}", file=sys.stderr)
            return 1
    print(f"approved {approved['commit']}")
    return 0


def _warn_lacking(repo: Path, commit: str) -> list[tuple[str, str, str, str]]:
    """What `commit` lacks of R1 and R2 (`_lacking_r1r2`), each by its marker in its file, with a warning line, before
    the question, of what goes unsent through a copy of it: John's answers to cards without R1, his messages to
    discussions without R2. A commit whose files git cannot give is taken to lack both, and the line says why."""
    try:
        missing = _lacking_r1r2(repo, commit)
    except GitFailed as err:
        print(f"cannot tell whether {commit} carries R1 and R2: {err}", file=sys.stderr)
        missing = list(R1R2)
    if missing:
        marks = " and ".join(f"{name} ('{marker}' in director/{file})" for name, file, marker, _ in missing)
        unsent = " and ".join(what for _, _, _, what in missing)
        print(f"Warning: {commit} lacks {marks}: through this copy, {unsent} are not sent, until a commit that "
              f"carries {' and '.join(change[0] for change in missing)} is approved")
    return missing


def _show_review(review: dict, commit: str, repo: Path) -> None:
    """What approve-router shows before it asks, from C3.2's review: the approved router copy; its drift; the commits
    since it, up to `commit`, each subject as the sanitizer leaves it; the files changed (the router copy's six); and,
    last, a warning line when a file's diff is one the sanitizer altered (`diff_altered`), which the phone cannot
    approve, with the git command that shows it whole (the whole-branch review's finding on gitrepo.py:79): from the
    approved commit, and in a line of its own from the empty tree for each file that the approved copy lacks, which
    the review shows whole (ruling Z3). Before the first approval, which has nothing to compare, `commit` itself: its
    committer time and its subject, as the sanitizer leaves it, and each file at it with its SHA-256 (`_copy_files`),
    `missing` for one it lacks, so that John sees what he approves (F15 of the whole-branch review)."""
    approved = review["approved"]
    if approved is None:
        print("No router copy is approved yet.")
        seconds, _, subject = git_text(repo, "log", "-1", "--no-show-signature", "--format=%ct%x09%s", commit,
                                       "--").removesuffix("\n").partition("\t")
        print(f"Commit {commit}: {ts(float(seconds))} {sanitize(subject)}")
        print(f"Files at {commit[:12]}:")
        for path, digest in _copy_files(repo, commit).items():
            print(f"  {path} {digest or 'missing'}")
        return
    print(f"Approved: {approved['commit']}, {approved['approved_at']} by {approved['approved_by']}")
    drifted = [kind for kind, drifting in review.get("drift", {}).items() if drifting]
    if drifted:
        print(f"Drift: {', '.join(drifted)}")
    print(f"Commits since, up to {commit}: {len(review['commits'])}")
    for entry in review["commits"]:
        print(f"  {entry['commit'][:12]} {entry['at']} {entry['subject']}")
    changed = [entry["path"] for entry in review["files"] if entry["head_sha256"] != entry["approved_sha256"]]
    print(f"Files changed: {len(changed)}")
    for path in changed:
        print(f"  {path}")
    altered = [entry for entry in review["files"] if entry["diff_altered"]]
    whole = [entry["path"] for entry in altered if entry["approved_sha256"] is None]  # diffed from the empty tree
    altered = [entry["path"] for entry in altered if entry["approved_sha256"] is not None]
    for since, paths in ((approved["commit"], altered), (empty_tree(repo) if whole else None, whole)):
        if paths:
            print(f"Warning: the diff of {', '.join(paths)} holds masked or invisible content, which the phone cannot "
                  f"approve: read it whole with git -C {shlex.quote(str(repo))} diff --no-ext-diff --no-textconv "
                  f"{since} {commit} -- {' '.join(shlex.quote(path) for path in paths)}")


def _whole(text: str) -> int:
    """A whole number for argparse, else a usage error."""
    try:
        return int(text)
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a whole number: {text!r}") from None


def _copy_files(repo: Path, commit: str) -> dict[str, str | None]:
    """The router copy's six files at `commit`, each by its path, `director/<name>`, with its SHA-256, None for one the
    commit lacks, and each optional file it holds, `command_judge.py`, `turn_reader.py` and `heartbeat_wake.py`
    (`routercopy._hashes`), as the first approve-router shows them."""
    return {f"director/{name}": digest for name, digest in _hashes(repo, commit).items()}


def _count(text: str) -> int:
    """argparse's type for a count: a whole number of 0 or more, else a usage error, before anything is read."""
    value = _whole(text)
    if value < 0:
        raise argparse.ArgumentTypeError(f"must be 0 or more, not {value}")
    return value


REPORT_DAYS_MOST = 3650  # `report --days`: ten years back at most, well within the times that C0.3 can write


def _days(text: str) -> int:
    """argparse's type for `report --days`: a whole number from 1 to REPORT_DAYS_MOST, else a usage error that names
    that range, a negative count's included, before anything is read, so that no count reaches back past what a time
    can be (the coordinator's rulings on Task 36 and on Task 40c)."""
    value = _whole(text)
    if not 1 <= value <= REPORT_DAYS_MOST:
        raise argparse.ArgumentTypeError(f"must be 1 to {REPORT_DAYS_MOST}, not {value}")
    return value


@command("serve", "run the gateway: settle what a stop left in flight, then serve the app until SIGTERM")
def serve_command(args: argparse.Namespace, cfg: Config) -> int:
    """Run the gateway (`server.serve`), as its LaunchAgent does: what a stop left in flight settled from its owners'
    records, then the app on hera's loopback address and the loops, until SIGTERM, or SIGINT at a
    terminal; with `--env dev`, the development gateway, in its own state directory. Return 0 once it has stopped.
    A gateway that cannot start, or that stops on a fault, is logged as `server.failed` by the fault's class alone,
    through the one handler, which is set up on the state directory's log here when the fault came before `serve` set
    it up, and only then says what the fault was on stderr, and returns 1; under launchd, KeepAlive starts it again. A
    log that cannot be opened leaves the line on stderr alone. One whose state directory another serve holds
    (`server.AlreadyServing`) says so on stderr, naming the lock, and returns 1, its log the other serve's (the
    coordinator's ruling on Task 38, in 40c)."""
    try:
        asyncio.run(serve(cfg))
    except AlreadyServing as err:
        print(f"agent-inbox serve: {err}", file=sys.stderr)
        return 1
    except Exception as err:
        with suppress(OSError):  # no log to write to: the line on stderr alone says what went wrong
            setup_logging(cfg.log_path)
        log_event("server.failed", error=type(err).__name__.lower())
        print(f"agent-inbox serve: {type(err).__name__}: {_why(err)}", file=sys.stderr)
        return 1
    return 0


@command("risk-report", "measure what share of the router's cards the risk rules mark protected, read-only",
         (("--limit",), {"type": _count, "metavar": "N", "help": "only the N most recent rows (default: every row)"}),
         (("--json",), {"action": "store_true", "help": "print the report as one line of JSON"}))
def risk_report_command(args: argparse.Namespace, cfg: Config) -> int:
    """Measure the risk rules (design §4.6) over the router's store, `discord-qna.sqlite3` in `launch.data_dir(cfg)`,
    which is only read. Print the report as one line of JSON with --json, otherwise a line for each rule that fired,
    the most frequent first, then a line for the protected share and, when rows out of form were left out, a last
    line that counts them, and return 0. When the store cannot be read, say why on stderr and return 1. A negative
    --limit is a usage error, exit 2."""
    path = data_dir(cfg) / STORES["router"]
    try:
        report = risk_report(path, args.limit)
    except RouterUnavailable as err:
        print(f"cannot read {path}: {err.cause}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(report))
    else:
        for rule, count in report["by_rule"].items():
            print(f"{count:>5} {rule}")
        print(f"{report['share_protected']} protected: {report['protected']} of {report['cards']} cards")
        if report["skipped"] > 0:
            print(f"{report['skipped']} rows skipped")
    return 0


def _timestamp(text: str) -> float:
    """argparse's type for a time: C0.3's timestamp, in Unix seconds, else a usage error, before anything is read."""
    if not is_timestamp(text):
        raise argparse.ArgumentTypeError(f"not a timestamp of the form YYYY-MM-DDTHH:MM:SS.mmmZ: {text!r}")
    return parse_ts(text)


@command("noise", "list John's Not a question reports for the director, read-only",
         (("--json",), {"action": "store_true", "help": "print the reports as one line of JSON"}),
         (("--since",), {"type": _timestamp, "metavar": "TIMESTAMP",
                         "help": "only the reports made at or after TIMESTAMP, YYYY-MM-DDTHH:MM:SS.mmmZ"}))
def noise(args: argparse.Namespace, cfg: Config) -> int:
    """The Not a question reports (design §6.10), from the store, which is only read, through a connection that
    cannot write: each report's item, the page's dedupe key and location as the scanner gave them, and when John made
    it, oldest first. Print them as one line of JSON with --json, a list of `{"item_id", "dedupe_key", "location",
    "at"}`, otherwise one line for each, `<at> <item id> <dedupe key> <location>`, `-` for a value the report lacks;
    and return 0. When the store cannot be read, say why on stderr and return 1."""
    try:
        reports = _noise_reports(cfg.store_path, args.since)
    except sqlite3.Error as err:  # no store yet, or one that cannot be opened or read
        print(f"cannot read {cfg.store_path}: {_why(err)}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(reports, ensure_ascii=False))
    else:
        for report in reports:
            print(f"{report['at']} {report['item_id']} {report['dedupe_key'] or '-'} {report['location'] or '-'}")
    return 0


def _noise_reports(path: Path, since: float | None) -> list[dict]:
    """The rows of the store's `noise` table at `path`, those made at or after `since` when it is given, oldest
    first, ties in the order they were written; a read-only connection, closed once they are read."""
    with closing(connect_ro(path)) as db:
        rows = db.execute("SELECT item_id, dedupe_key, location, at FROM noise WHERE ? IS NULL OR at >= ? "
                          "ORDER BY at, rowid", (since, since)).fetchall()
    return [{"item_id": item_id, "dedupe_key": dedupe_key, "location": location, "at": ts(at)}
            for item_id, dedupe_key, location, at in rows]


@command("report", "the measurements of the last days, from the store, read-only (§16.1)",
         (("--days",), {"type": _days, "default": 14, "metavar": "N",
                        "help": "the days the measurements cover, back from now, 1 to 3650 (default: 14)"}),
         (("--json",), {"action": "store_true", "help": "print the report as one line of JSON"}))
def report(args: argparse.Namespace, cfg: Config) -> int:
    """The measurements of design §16.1 over the last --days days (`health.measurements`), read from the store in one
    read transaction on a connection that cannot write: the resolve times by source, the waits at idle prose questions,
    the Not a question reports, the menus the scanner missed, the risk rules that fired with the protected share,
    each day's reconciliation, and the decision-89 signal's count of the stewards' lines that were never paged, or
    paged twice (C8.11). Counts and times only, so that no item's text and no session's title is printed. Print
    them as one line of JSON with --json, otherwise a few lines for each, and return 0; when the store cannot be read,
    say why on stderr and return 1."""
    try:
        with closing(open_ro(cfg.store_path)) as db:
            db.execute("BEGIN")
            got = measurements(db, cfg.tz, time.time(), args.days)
    except sqlite3.Error as err:  # no store yet, or one that cannot be opened or read
        print(f"cannot read {cfg.store_path}: {_why(err)}", file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(got, ensure_ascii=False))
    else:
        _show_report(got, args.days)
    return 0


def _spread_line(spread: dict) -> str:
    """`median <m> s, p90 <p> s` of a measured spread, `-` for a value that nothing was measured for."""
    median, p90 = ("-" if spread[key] is None else f"{spread[key]} s" for key in ("median_s", "p90_s"))
    return f"median {median}, p90 {p90}"


def _show_report(got: dict, days: int) -> None:
    """The report as lines, a section at a time, in the order of `measurements`: the decision-89 signal's line last,
    which is the vocabulary's (`REPORT_LINES`, C8.11)."""
    print(f"Resolve times of the items closed in the last {days} days, by source:")
    for source, spread in got["resolve_times"].items():
        print(f"{spread['count']:>7} {source}: {_spread_line(spread)}")
    prose = got["prose_waits"]
    print(f"Waits at idle prose questions: {prose['count']} ended ({_spread_line(prose)}), "
          f"{prose['waiting']} still waiting")
    print(f"Not a question reports: {got['noise']['count']}")
    print(f"Menus the scanner missed: {got['missed_menus']}")
    risk = got["risk"]
    print(f"Risk: {risk['share_protected']} protected, {risk['protected']} of {risk['items']} items, "
          f"{risk['risky']} risky")
    for rule, count in risk["by_rule"].items():
        print(f"{count:>7} {rule}")
    print("Reconciliation, by day:")
    for day in got["reconciliation"]:
        print(f"  {day['date']}: Discord pages {day['discord_pages']} · in the app {day['app_items']} · "
              f"missing {day['missing']} · in the app only {day['app_only']} · "
              f"menus not read by the scanner {day['missed_menus']}")
    print(REPORT_LINES["steward_lines"].format(**got["steward_lines"]))


@command("dev-fleet up", "start the development gateway's fixture fleet on its own tmux server, through the approved "
         "router copy")
def dev_fleet_up(args: argparse.Namespace, cfg: Config) -> int:
    """Start the fixture fleet (`devfleet.fleet.up`) of the development gateway (`--env dev`): its sessions on a tmux
    server under the state directory's tmux/, its director stores made by the router copy approved at the terminal.
    Print the fleet's status as one line of JSON and return 0, or say why not on stderr and return 1."""
    return _dev_fleet(lambda: _print_json(fleet.up(cfg)))


@command("dev-fleet down", "kill the fixture fleet's tmux server, and nothing else")
def dev_fleet_down(args: argparse.Namespace, cfg: Config) -> int:
    """Kill the fixture fleet's own tmux server (`devfleet.fleet.down`), leaving its files and stores. Print `fixture
    fleet down` and return 0, or say why not on stderr and return 1."""
    def down() -> int:
        fleet.down(cfg)
        print("fixture fleet down")
        return 0
    return _dev_fleet(down)


@command("dev-fleet register", "register the fixture menu through the approved router copy, as the scanner would, and "
         "page it")
def dev_fleet_register(args: argparse.Namespace, cfg: Config) -> int:
    """Register the fixture menu through the router copy's own `discord_qna.register` and write the pass result that
    pages it (`devfleet.fleet.register`). Print the router rows the copy gave as one line of JSON, a list, and return
    0; when it gave none, which leaves the page standing alone, say so on stderr and return 1, as when the fleet
    refuses."""
    def register() -> int:
        rows = fleet.register(cfg)
        print(json.dumps(rows))
        if not rows:
            print("the router copy registered no row for dev-menu: its page stands alone", file=sys.stderr)
            return 1
        return 0
    return _dev_fleet(register)


MENU_FORMS = ("esc", "form", "seven")  # `dev-fleet menu`'s flags, each the form of its name (`devfleet.fleet.FORMS`)


@command("dev-fleet menu", "open a fresh menu or permission dialog on a fixture session that has answered its own",
         (("title",), {"help": "the fixture session: dev-menu or dev-permission"}),
         (("--esc",), {"action": "store_true", "help": "dev-permission's dialog with a No row that takes no text, its "
                                                       "label ending (esc), where its own is an input row"}),
         (("--form",), {"action": "store_true", "help": "dev-menu's two-question form in place of its menu, a tab for "
                                                        "each question and then the review"}),
         (("--seven",), {"action": "store_true", "help": "dev-menu's menu of seven options in place of its menu, "
                                                         "which stands in for the tools that ask more than four"}))
def dev_fleet_menu(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh menu on the fixture session `title` (`devfleet.fleet.rearm_menu`): a new call in its transcript and
    its pane started again, with `--esc` in the form whose No row takes no text, with `--form` as a two-question form
    and with `--seven` as a menu of seven options. Print `<title>: a fresh menu is open` and return 0, or say why not
    on stderr and return 1; two of the flags together are refused so, `dev-fleet menu takes one form at most: --esc,
    --form, --seven`, before anything is written."""
    def rearm() -> int:
        forms = [form for form in MENU_FORMS if getattr(args, form)]
        if len(forms) > 1:
            raise fleet.FleetError("dev-fleet menu takes one form at most: "
                                   + ", ".join(f"--{form}" for form in MENU_FORMS))
        fleet.rearm_menu(cfg, args.title, form=forms[0] if forms else None)
        print(f"{args.title}: a fresh menu is open")
        return 0
    return _dev_fleet(rearm)


@command("dev-fleet goal-draft", "open a fresh goal draft of dev-goal's, a fixture Pi session stopped in "
                                 "pi-goal-x's dialog, which the development gateway reads and answers itself, or "
                                 "with --end take the session away",
         (("--tweak",), {"action": "store_true", "help": "a draft that changes the running goal"}),
         (("--sisyphus",), {"action": "store_true", "help": "a sisyphus goal's draft, with its own header"}),
         (("--end",), {"action": "store_true", "help": "take dev-goal away whole: its pane, its row and its record"}))
def dev_fleet_goal_draft(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh draft on the fixture fleet's goal-draft session, dev-goal (`devfleet.fleet.goal_draft`): a new
    goal's, with `--tweak` one that changes the running goal, with `--sisyphus` a sisyphus goal's; the session is
    started where the fleet has none. Print `dev-goal: a goal draft waits for confirmation` and return 0. With
    `--end`, take the session away (`devfleet.fleet.end_goal_draft`), print `dev-goal: ended` and return 0. More
    than one flag is refused, `dev-fleet goal-draft takes one of --tweak, --sisyphus and --end`, before anything
    is written; that and every refusal of the fleet's is said on stderr with a return of 1."""
    def act() -> int:
        if args.tweak + args.sisyphus + args.end > 1:
            raise fleet.FleetError("dev-fleet goal-draft takes one of --tweak, --sisyphus and --end")
        if args.end:
            fleet.end_goal_draft(cfg)
            print(f"{fleet.GOAL_DRAFT.title}: ended")
            return 0
        fleet.goal_draft(cfg, mode="tweak" if args.tweak else "sisyphus" if args.sisyphus else None)
        print(f"{fleet.GOAL_DRAFT.title}: a goal draft waits for confirmation")
        return 0
    return _dev_fleet(act)


@command("dev-fleet goal-tasks", "open a fresh task-list review of dev-goal's, a fixture Pi session stopped in the "
                                 "review that pi-goal-x's set_goal_tasks shows a page at a time, which the "
                                 "development gateway reads as one item and confirms page by page itself, or with "
                                 "--end take the session away",
         (("--long",), {"action": "store_true",
                        "help": "eighteen pages, over the goal's own tasks with their progress"}),
         (("--differs-at",), {"type": int, "metavar": "PAGE", "help": "with --long: draw that page, 1 to 3, with one "
                                                                     "line other than the record says"}),
         (("--slow",), {"action": "store_true", "help": "draw each next page 0.8 s late"}),
         (("--end",), {"action": "store_true", "help": "take dev-goal away whole: its pane, its row and its record"}))
def dev_fleet_goal_tasks(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh task-list review on the fixture fleet's goal session, dev-goal (`devfleet.fleet.goal_tasks`;
    C8.29): of three pages, or with `--long` of eighteen, over the goal's own tasks with their progress; the
    session is started where the fleet has none. Print `dev-goal: a task list waits for its review (3 pages)`,
    with the count, and return 0. `--long --differs-at PAGE` has the pane draw that page with one line other
    than the session's record says, and the line then ends `; page PAGE is not as its record says)`; `--slow`
    has it draw each next page 0.8 s late. With `--end`, take the session away (`devfleet.fleet.end_goal_draft`),
    print `dev-goal: ended` and return 0. `--end` with another flag is refused, `dev-fleet goal-tasks takes --end
    alone`, before anything is written; that and every refusal of the fleet's is said on stderr with a return
    of 1."""
    def act() -> int:
        if args.end and (args.long or args.slow or args.differs_at is not None):
            raise fleet.FleetError("dev-fleet goal-tasks takes --end alone")
        if args.end:
            fleet.end_goal_draft(cfg)
            print(f"{fleet.GOAL_DRAFT.title}: ended")
            return 0
        pages = fleet.goal_tasks(cfg, long=args.long, differs_at=args.differs_at, slow=args.slow)
        differs = "" if args.differs_at is None else f"; page {args.differs_at} is not as its record says"
        print(f"{fleet.GOAL_DRAFT.title}: a task list waits for its review ({pages} pages{differs})")
        return 0
    return _dev_fleet(act)


@command("dev-fleet pi-ask", "open a question in dev-ask's, a fixture Pi session stopped inside ask_user: with no "
                          "options, in Pi's own input form, which only his own words answer; with --options in "
                          "pi-ask-user's box, at its list, or with --editor or --words at its editor of a typed "
                          "answer; or with --end take the session away",
         (("--options",), {"action": "store_true", "help": "a question with three options, in pi-ask-user's box"}),
         (("--editor",), {"action": "store_true",
                          "help": "with --options: the box at its typed answer's editor, empty"}),
         (("--words",), {"action": "store_true", "help": "with --options: the box at that editor, with words in it"}),
         (("--end",), {"action": "store_true", "help": "take dev-ask away whole: its pane, its row and its record"}))
def dev_fleet_pi_ask(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh question on the fixture fleet's question session, dev-ask (`devfleet.askfleet.ask`; C8.19,
    C8.15): with no options, in Pi's own input form; with `--options`, in pi-ask-user's box at its list, and
    with `--editor` or `--words` beside it at its editor of a typed answer, empty or holding words; the session
    is started where the fleet has none. Print `dev-ask: a question waits` and return 0. With `--end`, take the
    session away (`devfleet.askfleet.end`), print `dev-ask: ended` and return 0. `--end` with another flag,
    `--editor` with `--words`, and either with no `--options`, are refused, `dev-fleet pi-ask takes --end alone,
    and --editor or --words with --options`, before anything is written; that and every refusal of the fleet's is
    said on stderr with a return of 1."""
    def act() -> int:
        at_editor = args.editor or args.words
        if (args.end and (args.options or at_editor)) or (args.editor and args.words) \
                or (at_editor and not args.options):
            raise fleet.FleetError("dev-fleet pi-ask takes --end alone, and --editor or --words with --options")
        if args.end:
            askfleet.end(cfg)
            print(f"{askfleet.ASK.title}: ended")
            return 0
        askfleet.ask(cfg, options=args.options, stands="words" if args.words else "editor" if args.editor else "list")
        print(f"{askfleet.ASK.title}: a question waits")
        return 0
    return _dev_fleet(act)


@command("dev-fleet warden", "open a call that pi-warden holds in dev-warden's, a fixture Pi session: in "
                             "pi-warden's own dialog, which the development gateway reads and answers itself, or "
                             "with --steer held with no dialog, or with --end take the session away",
         (("--steer",), {"action": "store_true", "help": "held with no dialog: the agent asks, and a message answers"}),
         (("--two",), {"action": "store_true", "help": "two held calls of one message, each in its own dialog"}),
         (("--suggest",), {"action": "store_true", "help": "the agent's request for a reply word for word after a "
                                                           "held call, its goal paused (CC-234)"}),
         (("--socket",), {"action": "store_true", "help": "on the fleet's second tmux server, listed with its "
                                                          "tmux_socket_name, as agent-deck's window starts one"}),
         (("--end",), {"action": "store_true", "help": "take dev-warden away whole: its pane, its row and its record"}))
def dev_fleet_warden(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh held call on the fixture fleet's pi-warden session, dev-warden
    (`devfleet.wardenfleet.hold`): in pi-warden's approval dialog, with `--two` two held calls of one message,
    with `--steer` held with no dialog and asked about by the agent; the session is started where the fleet has
    none, and with `--socket` on the fleet's second tmux server, its row naming that server's socket (CC-182).
    Print `dev-warden: a held call waits for approval` and return 0. With `--end`, take the session away
    (`devfleet.wardenfleet.end`), print `dev-warden: ended` and return 0. `--end` with another flag, and
    `--steer` with `--two`, are refused, `dev-fleet warden takes --end alone, and --steer without --two`, before
    anything is written; that and every refusal of the fleet's is said on stderr with a return of 1."""
    def act() -> int:
        if (args.end and (args.steer or args.two or args.socket or args.suggest)) or (args.steer and args.two) \
                or (args.suggest and (args.steer or args.two)):
            raise fleet.FleetError("dev-fleet warden takes --end alone, --steer without --two, and --suggest alone")
        if args.end:
            wardenfleet.end(cfg)
            print(f"{wardenfleet.WARDEN.title}: ended")
            return 0
        wardenfleet.hold(cfg, steer=args.steer, two=args.two, socket=args.socket, suggest=args.suggest)
        print(f"{wardenfleet.WARDEN.title}: " + ("a request for a reply waits" if args.suggest
                                                  else "a held call waits for approval"))
        return 0
    return _dev_fleet(act)


@command("dev-fleet codex", "open a question of dev-codex's, a fixture Codex session stopped in the dialog of its "
                            "request_user_input call, which the development gateway reads and answers itself, or "
                            "with --approval a command that Codex asks an approval for, or with --end take "
                            "the session away",
         (("--approval",), {"action": "store_true", "help": "a command's call in Codex's approval dialog, in "
                                                            "place of a question"}),
         (("--patch-lines",), {"type": int, "metavar": "N", "help": "with --approval: a patch of N lines in place "
                                                                    "of the command, N from its first line to "
                                                                    "its last, four at the least"}),
         (("--end",), {"action": "store_true", "help": "take dev-codex away whole: its pane, its row and its record"}))
def dev_fleet_codex(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh question on the fixture fleet's Codex session, dev-codex (`devfleet.codexfleet.ask`; C8.27):
    the session is started where the fleet has none. Print `dev-codex: a question waits for an answer` and
    return 0. With `--approval`, open a command's call that Codex asks an approval for, in its dialog (C8.28), and
    print `dev-codex: a command waits for approval`. With `--patch-lines N` beside it (CC-177), the call applies
    a made-up patch of N lines, from its first to its last as the item's bound counts them, and the line printed
    is `dev-codex: a patch of N lines (C characters) waits for approval`; without `--approval`, and under four
    lines, it is refused. With `--end`, take the session away
    (`devfleet.codexfleet.end`), print `dev-codex: ended` and return 0. `--end` with `--approval` or
    `--patch-lines` is refused,
    `dev-fleet codex takes --end alone`, before anything is written; that and every refusal of the fleet's is said
    on stderr with a return of 1."""
    def act() -> int:
        if args.end and (args.approval or args.patch_lines is not None):
            raise fleet.FleetError("dev-fleet codex takes --end alone")
        if args.end:
            codexfleet.end(cfg)
            print(f"{codexfleet.CODEX.title}: ended")
            return 0
        codexfleet.ask(cfg, approval=args.approval, patch_lines=args.patch_lines)
        waits = "a question waits for an answer"
        if args.patch_lines is not None:
            patch = codexfleet.codexpanes.patch_of(args.patch_lines)
            size = patch.index("*** End Patch") + len("*** End Patch") - patch.index("*** Begin Patch")
            waits = f"a patch of {args.patch_lines} lines ({size} characters) waits for approval"
        elif args.approval:
            waits = "a command waits for approval"
        print(f"{codexfleet.CODEX.title}: {waits}")
        return 0
    return _dev_fleet(act)


@command("dev-fleet limit-menu", "open the rate-limit options menu of dev-limit's, a fixture Claude session at "
                                 "its usage limit, which the development gateway reads and answers itself, or "
                                 "with --end take the session away",
         (("--end",), {"action": "store_true", "help": "take dev-limit away whole: its pane, its row and its "
                                                       "transcript"}))
def dev_fleet_limit_menu(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh limit on the fixture fleet's limit-menu session, dev-limit (`devfleet.fleet.limit_menu`), with
    its menu in its pane; the session is started where the fleet has none. Print `dev-limit: the limit's menu is
    open` and return 0. With `--end`, take the session away (`devfleet.fleet.end_limit_menu`), print `dev-limit:
    ended` and return 0. Every refusal of the fleet's is said on stderr with a return of 1."""
    def act() -> int:
        if args.end:
            fleet.end_limit_menu(cfg)
            print(f"{fleet.LIMIT_MENU.title}: ended")
            return 0
        fleet.limit_menu(cfg)
        print(f"{fleet.LIMIT_MENU.title}: the limit's menu is open")
        return 0
    return _dev_fleet(act)


@command("dev-fleet own-call", "open a fresh question of dev-approve's, a fixture session whose own call the "
                               "development gateway reads and answers itself, or with --end take the session away",
         (("--protected",), {"action": "store_true", "help": "the form whose question names a protected act, which "
                                                             "Auto-approve leaves to John"}),
         (("--choice",), {"action": "store_true", "help": "a question that takes several options: boxes to check, "
                                                          "and a Submit"}),
         (("--choice-form",), {"action": "store_true", "help": "a form of two questions, the first of which takes "
                                                               "several options"}),
         (("--choice-last",), {"action": "store_true", "help": "a form of two questions, the last of which takes "
                                                               "several options"}),
         (("--long",), {"action": "store_true", "help": "a question of two paragraphs whose first option's label is "
                                                        "too long for its row"}),
         (("--fault",), {"choices": ("stuck", "dark"), "help": "with --choice, --choice-form or --choice-last: a "
                                                               "pane that stops an answer after its first digit, "
                                                               "by losing the next (stuck) or by drawing nothing "
                                                               "more (dark)"}),
         (("--layout",), {"choices": ("2.1.329", "2.1.346"), "help": "draw the dialog as that version of Claude "
                                                                     "Code draws it: 2.1.329's, which is drawn "
                                                                     "without this, or 2.1.346's (`Ask`, no "
                                                                     "`Chat about this`)"}),
         (("--end",), {"action": "store_true", "help": "take dev-approve away whole: its pane, its row and its "
                                                       "transcript"}))
def dev_fleet_own_call(args: argparse.Namespace, cfg: Config) -> int:
    """Open a fresh call on the fixture fleet's own-call session, dev-approve (`devfleet.fleet.own_call`): a question
    of two options, Approve and Reject, in a transcript that the development gateway's own reader reads, with
    `--protected` one that the risk vocabulary classes protected; the session is started where the fleet has none.
    Print `dev-approve: a fresh question is open` and return 0. With `--choice`, a question that takes several
    options, whose dialog has boxes (CC-179): print `dev-approve: a question of boxes is open`; with
    `--choice-form`, a form of two questions whose first takes several: print `dev-approve: a form with a step of
    boxes is open`; with `--choice-last`, a form of two whose LAST takes several, whose row under the boxes Claude
    Code 2.1.346 names `Next`: print `dev-approve: a form whose last step has boxes is open`; and with `--long`, a
    question of two paragraphs whose first option's label is too long for its row: print `dev-approve: a question
    with a long label is open`; it goes with `--layout 2.1.346` alone, the layout whose wrapping of a label was
    captured, and is refused without. With `--fault stuck` or `--fault dark` beside a form with boxes, the pane stops an
    answer of boxes after its first digit (`choicepanes.FAULTS`), for the cases of `boxes_left` and `box_unseen`,
    and the line ends ` (fault: stuck)` or ` (fault: dark)`; without one it is refused, `dev-fleet own-call --fault
    goes with --choice, --choice-form or --choice-last`. With `--layout 2.1.346` beside any form, the pane draws
    the dialog as Claude Code 2.1.346 draws it (`devfleet.panes.LAYOUTS`), and the line ends ` (layout: 2.1.346)`;
    with `--end` it is refused, `dev-fleet own-call --layout goes with a question, not with --end`. With `--end`,
    take the session away (`devfleet.fleet.end_own_call`), print `dev-approve: ended` and return 0. The two flags
    together are refused,
    `dev-fleet own-call takes --protected or --end, not both`, before anything is written, and so are any two of
    the six, `dev-fleet own-call takes one of --protected, --choice, --choice-form, --choice-last, --long and
    --end`; that and every refusal of the fleet's is said on stderr with a return of 1."""
    def act() -> int:
        boxes = {"choice": args.choice, "choice-form": args.choice_form, "choice-last": args.choice_last}
        if args.protected and args.end:
            raise fleet.FleetError("dev-fleet own-call takes --protected or --end, not both")
        if args.protected + sum(boxes.values()) + args.long + args.end > 1:
            raise fleet.FleetError("dev-fleet own-call takes one of --protected, --choice, --choice-form, "
                                   "--choice-last, --long and --end")
        if args.fault is not None and not any(boxes.values()):
            raise fleet.FleetError("dev-fleet own-call --fault goes with --choice, --choice-form or --choice-last")
        if args.layout is not None and args.end:
            raise fleet.FleetError("dev-fleet own-call --layout goes with a question, not with --end")
        drawn = "" if args.layout is None else f" (layout: {args.layout})"
        if args.end:
            fleet.end_own_call(cfg)
            print(f"{fleet.OWN_CALL.title}: ended")
            return 0
        if any(boxes.values()):
            form = next(name for name, asked in boxes.items() if asked)
            fleet.own_call(cfg, form=form, fault=args.fault, layout=args.layout)
            print(f"{fleet.OWN_CALL.title}: " + {"choice": "a question of boxes is open",
                                                 "choice-form": "a form with a step of boxes is open",
                                                 "choice-last": "a form whose last step has boxes is open"}[form]
                  + ("" if args.fault is None else f" (fault: {args.fault})") + drawn)
            return 0
        if args.long:
            fleet.own_call(cfg, form="long", layout=args.layout)
            print(f"{fleet.OWN_CALL.title}: a question with a long label is open{drawn}")
            return 0
        fleet.own_call(cfg, protected=args.protected, layout=args.layout)
        print(f"{fleet.OWN_CALL.title}: a fresh question is open{drawn}")
        return 0
    return _dev_fleet(act)


@command("dev-fleet scan", "one pass of the scanner's stand-in: register what the fixture fleet asks through the "
         "approved router copy, and page it")
def dev_fleet_scan(args: argparse.Namespace, cfg: Config) -> int:
    """One pass of the scanner's stand-in (`devfleet.fleet.scan`): each question the fixture fleet asks offered to the
    router copy's own `discord_qna.register`, and the pass that pages them written. Print the router row the copy gave
    for each question, null for none, as one line of JSON, a list, and return 0, or say why not on stderr and return
    1."""
    return _dev_fleet(lambda: _print_json(fleet.scan(cfg)))


@command("dev-fleet worker", "one pass of the discussion worker's stand-in, through the approved router copy")
def dev_fleet_worker(args: argparse.Namespace, cfg: Config) -> int:
    """One pass of the discussion worker's stand-in (`devfleet.fleet.tick`), the router copy's own
    `direct_threads.tick()`. Print nothing and return 0, or say why not on stderr and return 1."""
    def worker() -> int:
        fleet.tick(cfg)
        return 0
    return _dev_fleet(worker)


@command("dev-fleet run", "run the fixture fleet's loop in the foreground until Ctrl-C: a scan every 60 s and a worker "
         "pass every 5 s")
def dev_fleet_run(args: argparse.Namespace, cfg: Config) -> int:
    """The fixture fleet's loop (`devfleet.fleet.run`), in the foreground: a scan at once and every 60 s, a worker
    pass every 5 s. A pass that fails is said on stderr by the loop itself, `dev-fleet run: a pass failed and the
    loop goes on: <error>`, and the loop goes on. Return 0 at Ctrl-C; where five passes in a row have failed, or the
    configuration is not development's, say the last error on stderr, which ends the loop, and return 1."""
    def loop() -> int:
        try:
            fleet.run(cfg)
        except KeyboardInterrupt:
            pass
        return 0
    return _dev_fleet(loop)


@command("dev-fleet bind", "bind a fixture session a discussion through the approved router copy, active",
         (("title",), {"help": "the fixture session, as dev-prose"}),
         (("--channel",), {"action": "store_true",
                           "help": "a discussion with a main-channel surface, its opening posted to Discord's "
                                   "stand-in, where its own is a thread's without a thread"}))
def dev_fleet_bind(args: argparse.Namespace, cfg: Config) -> int:
    """Bind the fixture session `title` an active discussion through the router copy's own `direct_threads.save`
    (`devfleet.fleet.bind_discussion`; C4.6): a thread's without a thread, for which nothing is posted, or with
    `--channel` one with a main-channel surface, whose opening the copy's `publish` posts to the launcher's stand-in
    for Discord. Print the discussion's id and return 0, or say why not on stderr and return 1."""
    def bind() -> int:
        print(fleet.bind_discussion(cfg, args.title, channel=args.channel))
        return 0
    return _dev_fleet(bind)


@command("dev-fleet later", "have a fixture session say a further response with no prompt before it, and post it as a "
         "later message of its main-channel discussion",
         (("title",), {"help": "the fixture session, as dev-prose"}),
         (("--unposted",), {"action": "store_true",
                            "help": "the session says it and nothing is posted: the chat gains it as the message "
                                    "shown after the next hold; before the title, or first after it"}),
         (("words",), {"nargs": argparse.REMAINDER, "metavar": "WORD",
                       "help": "the text the session says, its words joined by one space"}))
def dev_fleet_later(args: argparse.Namespace, cfg: Config) -> int:
    """Have the fixture session `title` say the rest of the line, its words joined by one space, as a further
    completed response with no prompt of John's before it, and post it through the router copy as a later message
    of the session's main-channel discussion (`devfleet.fleet.later`; C4.6); with `--unposted`, the session says it
    and nothing more is done. `--unposted` is taken before the title, where argparse reads it, or as the first word
    after it, which argparse leaves with the rest, as `dev-fleet declare` takes `--menu`; anywhere later it is a word
    of the text. Print the launcher's `dev-later` object as one line of JSON, `{"discussion_id", "digest"}`, both
    null with `--unposted`, and return 0, or say why not on stderr and return 1."""
    words = list(args.words)
    unposted = args.unposted or words[:1] == ["--unposted"]
    if words[:1] == ["--unposted"]:
        words = words[1:]
    return _dev_fleet(lambda: _print_json(fleet.later(cfg, args.title, " ".join(words), unposted=unposted)))


@command("dev-fleet reset", "kill the fixture fleet's tmux server, remove its files and stores, and start it again")
def dev_fleet_reset(args: argparse.Namespace, cfg: Config) -> int:
    """Start the fixture fleet again as new: its tmux server killed (`devfleet.fleet.down`, which refuses production's
    configuration before anything is done), the state directory's fleet/ removed, its files, its stores and its pass
    with it, and the fleet started (`devfleet.fleet.up`). Print the fleet's status as one line of JSON and return 0,
    or say why not on stderr and return 1."""
    def reset() -> int:
        fleet.down(cfg)
        files = cfg.state_dir / "fleet"
        if files.exists():
            shutil.rmtree(files)
        return _print_json(fleet.up(cfg))
    return _dev_fleet(reset)


@command("dev-fleet declare", "declare a question for a fixture session, as tools/inbox-declare would from its pane, "
         "and have the session ask it",
         (("title",), {"help": "the fixture session, as dev-prose"}),
         (("--menu",), {"action": "store_true",
                        "help": "write the record alone, for the menu that dev-fleet menu then opens; before the "
                                "title, or first after it"}),
         (("words",), {"nargs": argparse.REMAINDER, "metavar": "ARGUMENT",
                       "help": "inbox-declare's own arguments, as they stand: --ask TEXT, then --option "
                               "'LETTER|LABEL[|CONSEQUENCE]' (none, or 2 to 4), --recommended LETTER, --blocking, "
                               "--deadline N(m|h), --default LETTER, --protected, --risky, --time-sensitive"}))
def dev_fleet_declare(args: argparse.Namespace, cfg: Config) -> int:
    """Declare a question for the fixture session `title` (`devfleet.fleet.declare`; C4.6, C8.12): a record made by
    the tool's own functions from the rest of the line, written into the development gateway's spool, and then the
    session's response that asks it; with `--menu`, the record alone. The rest of the line is the tool's, as it
    stands. `--menu` is the fleet's own flag, taken before the title, where argparse reads it, or as the first word
    after it, which argparse leaves with the rest; anywhere later it goes to the tool, which knows no such flag.
    Print the record's id and return 0, or say why not on stderr, the tool's own refusals among the reasons, and
    return 1."""
    words = list(args.words)
    menu = args.menu or words[:1] == ["--menu"]
    if words[:1] == ["--menu"]:
        words = words[1:]

    def declare() -> int:
        print(fleet.declare(cfg, args.title, words, menu=menu))
        return 0
    return _dev_fleet(declare)


@command("dev-fleet ask", "have the fixture steward ask its question again under the next id, or with --drop close "
         "its open question as a drop does",
         (("--drop",), {"action": "store_true",
                        "help": "close the steward's open question as a drop closes it, typed into no pane, and ask "
                                "nothing"}),
         (("words",), {"nargs": "*", "metavar": "WORD", "help": "none: any word is refused"}))
def dev_fleet_ask(args: argparse.Namespace, cfg: Config) -> int:
    """Have the fixture steward ask its question again (`devfleet.fleet.ask`; C4.6), under the next id, `dev-<n>`, n
    one more than the highest it has asked, with the same two options. Print the id and return 0; while a question
    of the steward's is open, say `the steward has a question still open: answer it first` on stderr and return 1,
    with nothing written. With `--drop`, close the steward's open question as a drop closes it
    (`devfleet.fleet.drop_question`), print the id it closed and return 0, or with none open print nothing and return
    0. Any other word, with `--drop` or without, is refused before anything is read, `dev-fleet ask takes --drop or
    nothing`, exit 1, as whatever else the fleet refuses is."""
    def ask() -> int:
        if args.words:
            raise fleet.FleetError("dev-fleet ask takes --drop or nothing")
        q = fleet.drop_question(cfg) if args.drop else fleet.ask(cfg)
        if q is not None:
            print(q)
        return 0
    return _dev_fleet(ask)


@command("dev-fleet set", "change the fixture fleet while the app watches: a session's row, the remote's reach, or "
         "hera's mail pause",
         (("words",), {"nargs": "*", "metavar": "WORD",
                       "help": "a session's title, then its changes: status=<s>, substate=<s> (none for no substate), "
                               "detail=<text> (empty for none), background=<kind>[:<task>] or background=none, "
                               "archived=<true or false>, and for a session that has a pane queue=<on or off>, "
                               "whether it queues what it is sent as a working Claude session does, and "
                               "undelivered=<cause> or undelivered=none, the cause the development gateway keeps a "
                               "tap's answer or a typed reply to it undelivered for (at_terminal ends its tries at "
                               "once); then, last, "
                               "hold=<reason> or hold=none, the key "
                               "withheld from a session of hera's, every word after it the reason's; with "
                               "--remote, reachable=<true or false> alone; with --mail, paused=<true or false> "
                               "alone"}),
         (("--remote",), {"metavar": "NAME", "help": "the fleet's remote, dev-remote, in place of a session"}),
         (("--mail",), {"action": "store_true", "help": "hera's mail, in place of a session"}))
def dev_fleet_set(args: argparse.Namespace, cfg: Config) -> int:
    """Change the fixture fleet as the words say (`devfleet.fleet.set_words`; C4.6), fleet.json written whole: a
    session's row, of hera's or the remote's, with `queue=`, whether a session that has a pane queues what it is sent,
    with `undelivered=`, the cause for which the development gateway keeps a tap's answer to the session, or a
    typed Reply, from its executor (C8.21), and with `hold=`, the key withheld from a session of hera's (C8.10);
    with `--remote`, whether that remote can be reached; with `--mail`, whether hera's mail is paused. Print what
    was written as one line of
    JSON, the row, `{"session", "hold"}` for a line with `hold=`, `{"session", "queue"}` for one with `queue=`,
    `{"session", "undelivered"}` for one with `undelivered=`, `{"name", "reachable"}` or `{"paused"}`, and return 0,
    or say why not on stderr and return 1."""
    return _dev_fleet(lambda: _print_json(fleet.set_words(cfg, args.words, remote=args.remote, mail=args.mail)))


@command("dev-fleet ha", "serve the fixture fleet's fake Home Assistant in the foreground until Ctrl-C, after printing "
         "the lines gateway.toml takes for it",
         (("--port",), {"type": _whole, "metavar": "N",
                        "help": "the port of hera's loopback it serves on, written into ha-webhook-url, where 7445 "
                                "is the default"}))
def dev_fleet_ha(args: argparse.Namespace, cfg: Config) -> int:
    """The fleet's fake Home Assistant (`devfleet.fakeha`; C4.6), in a terminal of its own: its two files made in the
    state directory where they are absent, the six lines that gateway.toml takes printed, and its webhook served on
    127.0.0.1's `--port`, or else on 7445, until Ctrl-C. Return 0 then.

    The port reaches the gateway by the file the gateway reads at its start: before the lines, an `ha-webhook-url`
    that names another port than the one served is written again with that port and the id it held
    (`fakeha.prepare` with the port, which this command alone calls so), so that a start's port wins over a kept
    file. A gateway that was running then still posts to the address it read, until it is started again.

    Without jinja2, PyYAML or the package file, and for a port that is not 1 to 65535, say so on stderr, with
    nothing made, rewritten, printed or served, and return 1; where the port is taken, say so after the lines and
    return 1."""
    def ha() -> int:
        fakeha.ready(cfg)
        port = fakeha.PORT if args.port is None else args.port
        fakeha.prepare(cfg, port)
        print("\n".join(fakeha.toml_lines(cfg)), flush=True)
        with suppress(KeyboardInterrupt):
            asyncio.run(fakeha.serve(cfg, port))
        return 0
    return _dev_fleet(ha)


@command("dev-fleet tap", "tap a button of a notification on the fake Home Assistant's phone, or with no tag list what "
         "stands there",
         (("words",), {"nargs": "*", "metavar": "WORD",
                       "help": "the notification's tag, then its button: an option key, reply, read, done, later or "
                               "open; neither, to list the notifications that stand"}),
         (("--text",), {"metavar": "TEXT", "help": "the reply's text, the tap's reply_text"}),
         (("--watch",), {"action": "store_true",
                         "help": "tap on the Watch, dev-watch, where the iPhone is the default"}),
         (("--unlocked",), {"action": "store_true",
                            "help": "the phone is unlocked: a button that asks for it is not run without"}),
         (("--stale",), {"action": "store_true",
                         "help": "tap the button in the newest recorded body under the tag that carried it, though "
                                 "it stands no more"}),
         (("--action",), {"metavar": "ID", "help": "post this action identifier as it stands, forged or malformed"}),
         (("--user",), {"metavar": "ID", "help": "another user's id, where devuser is the default"}),
         (("--no-user",), {"action": "store_true", "help": "no user: an event that no user's device fired"}),
         (("--secret",), {"metavar": "TEXT", "help": "another header secret than the fake's own"}),
         (("--report",), {"metavar": "KIND", "choices": fakeha.REPORT_KINDS,
                          "help": "tap nothing and post a report of this kind instead: rate_limited, notify_failed or "
                                  "invalid_call"}),
         (("--detail",), {"metavar": "TEXT", "help": "with --report, the report's detail"}))
def dev_fleet_tap(args: argparse.Namespace, cfg: Config) -> int:
    """A tap on the fake Home Assistant's phone (`devfleet.fakeha.tap`; C4.6), which needs no running `dev-fleet ha`.
    - With no words, print each notification that stands as one line of JSON, `{"tag", "level", "title", "body",
      "buttons": [{"button", "title", "auth"}]}`, `button` the word a tap takes, and return 0.
    - With a tag and a button, tap it. `open` prints its link and `later` is dropped: neither posts, and both return
      0. A button that asks for the unlock, without `--unlocked`, prints `needs unlock` on stderr and returns 1,
      nothing posted. Any other is posted to the development gateway, and the status, the response's body and the
      automation's own line, null where it has none, are printed as one line of JSON, `{"status", "response",
      "fallback"}`: return 0 for a 202, and 1 otherwise.
    - With `--report`, post that report (`devfleet.fakeha.report`), print `{"status"}`, and return 0 for a 200, and 1
      otherwise.
    Whatever else the fake refuses is said on stderr, and the return is 1; production's configuration is refused
    before the words are looked at."""
    def tap() -> int:
        fleet._development(cfg)
        if args.report is not None:
            if args.words:
                raise fleet.FleetError("dev-fleet tap --report taps nothing: give it no tag and no button")
            status = asyncio.run(fakeha.report(cfg, args.report, args.detail or ""))
            print(json.dumps({"status": status or None}))
            return 0 if status == 200 else 1
        if args.detail is not None:
            raise fleet.FleetError("dev-fleet tap: --detail goes with --report")
        if not args.words:
            for tag, shown in fakeha.standing(cfg).items():
                buttons = [{"button": fakeha.button_name(button), "title": button["title"], "auth": button["auth"]}
                           for button in shown["buttons"]]
                print(json.dumps({"tag": tag, "level": shown["level"], "title": shown["title"], "body": shown["body"],
                                  "buttons": buttons}))
            return 0
        if len(args.words) != 2:
            raise fleet.FleetError("dev-fleet tap takes a tag and a button, or neither to list what stands")
        if args.user is not None and args.no_user:
            raise fleet.FleetError("dev-fleet tap takes --user or --no-user, not both")
        tag, button = args.words
        user = None if args.no_user else fakeha.USER if args.user is None else args.user
        opened = None
        if button == "open" and args.action is None:
            opened = fakeha.button_of(cfg, tag, button, stale=args.stale)["uri"]
        status, response, fallback = asyncio.run(fakeha.tap(
            cfg, tag, button, text=args.text, watch=args.watch, unlocked=args.unlocked, stale=args.stale,
            action=args.action, user=user, secret=args.secret))
        if opened is not None:
            print(opened)
            return 0
        print(json.dumps({"status": status, "response": response, "fallback": fallback}))
        return 0 if status in (0, 202) else 1
    return _dev_fleet(tap)


@command("dev-fleet push", "serve the fixture fleet's fake push service in the foreground until Ctrl-C, or with one "
         "of its flags make a subscription of its own, set what it answers, or print what it took",
         (("--new",), {"action": "store_true",
                       "help": "print a new subscription of the fake's as one line of JSON, to stub a browser's "
                               "PushManager.subscribe with, and serve nothing"}),
         (("--port",), {"type": _whole, "metavar": "N",
                        "help": "with --new, the port its endpoint names, and with none of the three flags the port "
                                "the fake serves on, where 7446 is the default"}),
         (("--answer",), {"type": _whole, "metavar": "STATUS", "choices": fakepush.ANSWERS,
                          "help": "what the fake answers from now on, until it is told otherwise: 201, 404, 410 or "
                                  "429"}),
         (("--retry-after",), {"type": _count, "metavar": "S",
                               "help": "with --answer 429, the seconds of its Retry-After header"}),
         (("--calls",), {"action": "store_true",
                         "help": "print what the fake took, one line of JSON for each call, oldest first"}))
def dev_fleet_push(args: argparse.Namespace, cfg: Config) -> int:
    """The fleet's fake push service (`devfleet.fakepush`; C4.6, CC-92). With none of its three flags it serves the
    fake on 127.0.0.1's `--port`, or else on 7446, in a terminal of its own until Ctrl-C, and returns 0 then; where
    the port is taken, or is not 1 to 65535, it says so on stderr and returns 1. With one of them it serves nothing,
    needs no running fake, and returns 0:
    - `--new` prints a new subscription of the fake's (`fakepush.new_subscription`) as one line of JSON,
      `{"endpoint", "p256dh", "auth"}`, its endpoint on `--port` or else on 7446;
    - `--answer STATUS` sets what the fake answers from now on (`fakepush.answer_with`), with `--retry-after S` the
      seconds that a 429 carries, and prints nothing;
    - `--calls` prints the fake's record (`fakepush.calls`), one line of JSON for each call, nothing where none.
    Two of the three together, `--retry-after` without `--answer` and `--port` with `--answer` or with `--calls`
    are each said on stderr, and the return is 1; production's configuration is refused before the flags are looked
    at."""
    def push() -> int:
        fleet._development(cfg)
        if sum((args.new, args.answer is not None, args.calls)) > 1:
            raise fleet.FleetError("dev-fleet push takes one of --new, --answer and --calls")
        if args.retry_after is not None and args.answer is None:
            raise fleet.FleetError("dev-fleet push: --retry-after goes with --answer")
        if args.port is not None and (args.answer is not None or args.calls):
            raise fleet.FleetError("dev-fleet push: --port goes with --new")
        if args.new:
            return _print_json(fakepush.new_subscription(cfg, port=fakepush.PORT if args.port is None else args.port))
        if args.answer is not None:
            fakepush.answer_with(cfg, args.answer, args.retry_after)
        elif args.calls:
            for call in fakepush.calls(cfg):
                print(json.dumps(call))
        else:
            with suppress(KeyboardInterrupt):
                asyncio.run(fakepush.serve(cfg, args.port))
        return 0
    return _dev_fleet(push)


@command("dev-fleet review", "add one commit to development's own stand-in for the conductor's repository, on the "
         "approved commit, for the router review to show")
def dev_fleet_review(args: argparse.Namespace, cfg: Config) -> int:
    """A change for the router review (`devfleet.review.change`; C4.6, CC-94): one commit more in the stand-in under
    the state directory, on what is approved, and nothing written in the conductor's repository. Print what it made,
    `{"repo", "base", "parent", "head", "file", "line"}`, as one line of JSON and return 0, or say why not on stderr
    and return 1."""
    return _dev_fleet(lambda: _print_json(review.change(cfg)))


@command("dev-fleet status", "say which of the fixture fleet's sessions run, read-only")
def dev_fleet_status(args: argparse.Namespace, cfg: Config) -> int:
    """Print the fixture fleet's status (`devfleet.fleet.status`) as one line of JSON and return 0, or say why not on
    stderr and return 1."""
    return _dev_fleet(lambda: _print_json(fleet.status(cfg)))


def _print_json(value: object) -> int:
    print(json.dumps(value))
    return 0


def _dev_fleet(act: Callable[[], int]) -> int:
    """A dev-fleet command's act, and the exit it gives; 1 when the fleet refuses the act, production's configuration
    among the refusals, or a file or the store cannot be written, each said on stderr."""
    try:
        return act()
    except fleet.FleetError as err:
        print(err, file=sys.stderr)
        return 1
    except (OSError, sqlite3.Error) as err:
        print(f"the fixture fleet: {_why(err)}", file=sys.stderr)
        return 1


def _why(err: Exception) -> str:
    """What went wrong, for a line on stderr: an OSError's strerror, or else the error's own text."""
    return getattr(err, "strerror", None) or str(err) or type(err).__name__
