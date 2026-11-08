"""The command-line tool: the global options, and the registry that each task's commands join."""
import argparse
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from agent_inbox.audit import verify_chain
from agent_inbox.config import Config, load_config
from agent_inbox.store import open_store

Handler = Callable[[argparse.Namespace, Config], int]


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
