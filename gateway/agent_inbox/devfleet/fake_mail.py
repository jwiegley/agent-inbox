"""The development fleet's agent-mail (Task 13 of the dashboard plan; contracts C4.6, C3.7): `devbin/agent-mail` runs
`main`, which answers the two calls the gateway makes of agent-mail, each with no name and nothing after it, from the
`mail` of the fixture fleet, `<state>/fleet/fleet.json`, `<state>` being `$AGENT_INBOX_STATE`, as `fleet.write_fleet`
wrote it and `fleet.set_mail` changes it:

- `channels`: agent-mail's own text with no name (`channels_text`), a line for each of `mail`'s channels, as
  `readers.agentmail.parse_channels` reads it;
- `doctor`: its report (`doctor_text`), which says whether this host's mail is paused, and exits 1 with its finding
  while `mail` is `paused`, as agent-mail's doctor exits whenever it reports one.

Anything else is refused, exit 2, with one line on stderr and nothing on stdout: every other call of agent-mail's,
`pending`, `steward-signals signals`, `probe`, `send` and `watch` among them, each of which writes; either call with a
name or a flag after it; and both calls while the state is no fleet's, which is AGENT_INBOX_STATE unset, no `tmux`
directory in it, which `write_fleet` makes before fleet.json, no fleet.json that can be read, or one whose `mail` is
not in C4.6's form, as an earlier build's, which wrote none. It reads that one file. It writes nothing, runs no
program and reaches no mailbox.

It uses the standard library alone."""
import json
import os
import sys
from pathlib import Path

STATE_ENV = "AGENT_INBOX_STATE"  # as `fake_cli`'s, and so the three below
FLEET_FILE = Path("fleet") / "fleet.json"  # under the state directory
TMUX_DIR = "tmux"  # under the state directory: the fleet's TMUX_TMPDIR, which a fleet that is written always has
REFUSED = 2
HOST = "hera"  # the host the fleet stands in for, whose mail the gateway reads
# agent-mail's line of the sessions it knows from its peers' member records, of which the fleet has none
KNOWN_SESSIONS = "known sessions (approximate; member records are written by peers): none"


class Refused(Exception):
    """A call the stand-in does not answer: exit 2."""


def channels_text(mail: dict, host: str) -> str:
    """`agent-mail channels`' text with no name (C3.7), made from `mail`'s channels: the first line with their count;
    a line for each, in their order, which the fleet keeps as agent-mail's own, by name (`fleet.MAIL`), its
    `last_post` a steward's stamp or `none` and its subscribers, in their order too, `none` when it lists none; the
    known sessions line; and last the line of the binding, the host, the watch backend and the mailbox's file system,
    as agent-mail prints them for a caller with no name on `host`."""
    channels = mail["channels"]
    lines = [f"agent-mail: {len(channels)} channel(s)"]
    lines += [f"+{channel['name']}: {channel['purpose']}; {channel['posts_7d']} post(s) in 7 days; last post "
              f"{channel['last_post'] or 'none'}; subscribers listed: {', '.join(channel['subscribers']) or 'none'}"
              for channel in channels]
    lines += [KNOWN_SESSIONS, f"bound name none; host {host}; watch backend poll; mailbox on NFS: not checked"]
    return "\n".join(lines) + "\n"


def doctor_text(mail: dict, where: Path) -> tuple[str, int]:
    """`agent-mail doctor`'s text and its exit code: no finding and `paused: no`, exit 0; or, while `mail` is `paused`,
    the one finding that says so, exit 1, naming `where` as agent-mail names its pause file, the file that holds the
    pause here."""
    if mail["paused"]:
        return ("agent-mail doctor: 1 finding(s)\n"
                f"finding: paused: {where} exists, so this host sends nothing and rings no doorbell\n", 1)
    return "agent-mail doctor: 0 finding(s)\npaused: no\n", 0


def _in_form(mail: object) -> bool:
    """Whether `mail` is fleet.json's `mail` in C4.6's form, as `fleet.write_fleet` writes it."""
    if not (isinstance(mail, dict) and isinstance(mail.get("paused"), bool) and isinstance(mail.get("channels"), list)):
        return False
    return all(isinstance(channel, dict) and isinstance(channel.get("name"), str)
               and isinstance(channel.get("purpose"), str) and type(channel.get("posts_7d")) is int
               and isinstance(channel.get("last_post"), str | None) and isinstance(channel.get("subscribers"), list)
               and all(isinstance(name, str) for name in channel["subscribers"]) for channel in mail["channels"])


def _mail() -> tuple[dict, Path]:
    """The fleet's `mail` and the file that holds it, fleet.json under the state directory that AGENT_INBOX_STATE
    names; Refused while that state is no fleet's (see the module's docstring)."""
    named = os.environ.get(STATE_ENV)
    if not named:
        raise Refused(f"{STATE_ENV} is unset")
    state = Path(named)
    if not (state / TMUX_DIR).is_dir():
        raise Refused(f"{state / TMUX_DIR} is not a directory: no fixture fleet")
    where = state / FLEET_FILE
    try:
        fleet = json.loads(where.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raise Refused(f"no fixture fleet at {where}") from None
    mail = fleet.get("mail") if isinstance(fleet, dict) else None
    if not _in_form(mail):
        raise Refused(f"{where} holds no mail in the fleet's form: run dev-fleet down, then dev-fleet up")
    return mail, where


def main(argv: list[str]) -> int:
    """agent-mail's call `argv`, `["channels"]` or `["doctor"]` exactly: its text on stdout and its exit code, 0, or 1
    for a doctor that reports the pause; anything else, and either call while the state is no fleet's, 2, with one
    line on stderr and nothing on stdout."""
    try:
        if argv not in (["channels"], ["doctor"]):
            raise Refused(f"not a call the development fleet takes: {' '.join(argv) or '(no call)'}")
        mail, where = _mail()
    except Refused as refusal:
        print(f"agent-mail (development fleet): {refusal}", file=sys.stderr)
        return REFUSED
    text, code = (channels_text(mail, HOST), 0) if argv == ["channels"] else doctor_text(mail, where)
    sys.stdout.write(text)
    return code


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
