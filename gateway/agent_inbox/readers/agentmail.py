"""agent-mail, read and never written to (design §10.5; contracts C3.7, C10.1): the fleet's topics, from `channels`,
and hera's mail pause, from `doctor`. Those are the two command lines the gateway runs of it, each with no name and
nothing more, and `argv` builds no other: `pending`, `steward-signals signals` and `probe` each write.

Both print text for a reader at a terminal, so each is held to the form C3.7 gives and a read out of it is a failed
read, never an empty one: the topics and the mark stay as the last good read left them, with its time, and C10.1's
`sources.channels` and `sources.mail_doctor` say so (`MailReader.channels_status`, `doctor_status`).

What agent-mail printed is kept as printed; whoever serves it sanitizes it first (§12.2 item 2)."""
import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import TYPE_CHECKING

from agent_inbox import ids
from agent_inbox.config import Config
from agent_inbox.launch import development_env
from agent_inbox.readers.stewards import _stamp_seconds, _stamp_time

if TYPE_CHECKING:  # the context is taken only for the annotations
    from agent_inbox.context import Context

CHANNELS_PERIOD_S = 60  # C3.7: `channels` every 60 s
DOCTOR_PERIOD_S = 300  # and `doctor` every 5 minutes
TIMEOUT_S = 15  # each call's
CHANNELS_STALE_S = 180  # C10.1: `sources.channels` is `stale` while the last good read is older than this
DOCTOR_STALE_S = 900  # and `sources.mail_doctor` past 15 minutes
CUT_MARKER = "[... the rest is cut at 8 KB]"  # agent-mail's line in place of the lines it cut
CALLS = ("channels", "doctor")

_COUNT = re.compile(r"[0-9]+")
_FIRST = re.compile(r"agent-mail: ([0-9]+) channel\(s\)")  # with no name given, so no `(bound name ...)`
# A channel line up to its count: the channel, the marks agent-mail gives a subscriber's own, and the purpose.
_HEAD = re.compile(rf"\+(?P<name>{ids.CHANNEL.pattern})(?: \(you, (?:wake|quiet)(?:, write)?\))?(?: \(pinned\))?: "
                   r"(?P<purpose>.*)")
_SUBSCRIBERS, _LAST_POST, _POSTS = "; subscribers listed: ", "; last post ", " post(s) in 7 days"
_NOT_PAUSED, _PAUSED = "paused: no", "finding: paused: "


def argv(cfg: Config, call: str) -> list[str]:
    """The command line of `call`, one of CALLS: the configuration's agent-mail and that one word. Any other call is a
    ValueError. This is the only place a command line of agent-mail's is made (C3.7)."""
    if call not in CALLS:
        raise ValueError(f"the gateway runs agent-mail's {' and '.join(CALLS)} alone, not {call!r}")
    return [cfg.agent_mail, call]


@dataclass(frozen=True)
class Channel:
    name: str  # C0.5's `<channel>`, without its +
    purpose: str  # as agent-mail prints it
    posts_7d: int
    last_post: float | None  # the newest post's stamp, Unix seconds; None for `none`, and for one C0.3 cannot carry
    subscribers: tuple[str, ...]  # the names listed, in their order; none for `none`


def _channel(line: str) -> Channel:
    """The channel of a line that begins with `+`, read from its right end, so that a purpose that holds `; ` or any
    of the line's own words is kept whole (C3.7); a ValueError for a line out of the form. A last post's stamp is in
    the form when it is `none` or a stamp of a date that exists (`stewards._stamp_seconds`); one of those that C0.3
    cannot carry (`_stamp_time`) reads as no last post, and the line is still a good one."""
    rest, found, names = line.rpartition(_SUBSCRIBERS)
    rest, stamped, stamp = rest.rpartition(_LAST_POST)
    head, counted, count = rest.removesuffix(_POSTS).rpartition("; ")
    m = _HEAD.fullmatch(head)
    last_post = None if stamp == "none" else _stamp_time(stamp)
    subscribers = () if names == "none" else tuple(names.split(", "))
    in_form = (found and stamped and rest.endswith(_POSTS) and counted and m is not None and _COUNT.fullmatch(count)
               and (stamp == "none" or _stamp_seconds(stamp) is not None) and "" not in subscribers)
    if not in_form:
        raise ValueError("a channel line of agent-mail's is out of its form")
    return Channel(m["name"], m["purpose"], int(count), last_post, subscribers)


def parse_channels(text: str) -> tuple[list[Channel], bool]:
    """The channels of `agent-mail channels`' text, in its order, and whether the cut marker stands in it, a line of
    its own. The first line gives the count; a later line that does not begin with `+` is passed over. A ValueError,
    which says nothing of the text, for text out of C3.7's form: a first line or a `+` line out of it, or, with no cut
    marker, a number of `+` lines other than the first line's."""
    first, *lines = text.split("\n")
    m = _FIRST.fullmatch(first)
    if m is None:
        raise ValueError("the first line of agent-mail's channels is out of its form")
    channels = [_channel(line) for line in lines if line.startswith("+")]
    truncated = CUT_MARKER in lines
    if not truncated and len(channels) != int(m[1]):
        raise ValueError("agent-mail's channels are not as many as its first line says")
    return channels, truncated


def parse_doctor(text: str) -> bool | None:
    """Whether `agent-mail doctor`'s text says this host's mail is paused: False for a line `paused: no`, True for a
    line that begins `finding: paused: `, and None for text that holds neither, or both, of which doctor prints one."""
    lines = text.split("\n")
    clear, paused = _NOT_PAUSED in lines, any(line.startswith(_PAUSED) for line in lines)
    return None if clear == paused else paused


class MailReader:
    """What the last good read of each of agent-mail's two calls gave, and when (C3.7): the collector's loop refreshes
    each on its period, and the snapshot and health read what is kept. Each read runs `ctx.run_text` as it stands at
    the call, with the development gateway's environment in development."""

    def __init__(self, ctx: Context):
        self._ctx = ctx
        self._channels: list[Channel] = []
        self._truncated = False
        self._paused: bool | None = None
        self._at: dict[str, float | None] = dict.fromkeys(CALLS)  # each call's last good read, by the clock
        self._failed = dict.fromkeys(CALLS, False)  # whether each call's last run was no good read

    async def _read[T](self, call: str, codes: tuple[int, ...], parse: Callable[[str], T | None]) -> T | None:
        """Run `call` and give what `parse` makes of its text: a good read, whose time is kept, or None for a failed
        one, which is a run that exits with none of `codes`, times out, cannot be started or prints no UTF-8, or text
        that `parse` refuses with a ValueError or gives None for. A runner that raises is a failed read too, and its
        error goes on to the caller."""
        try:
            result = await self._ctx.run_text(argv(self._ctx.cfg, call), timeout=TIMEOUT_S,
                                              env=development_env(self._ctx.cfg))
        except Exception:
            self._failed[call] = True
            raise
        good = None
        if result.code in codes and result.text is not None:
            try:
                good = parse(result.text)
            except ValueError:
                pass
        self._failed[call] = good is None
        if good is not None:
            self._at[call] = self._ctx.clock.now()
        return good

    def _status(self, call: str, now: float, stale_s: float) -> str:
        """C10.1's word for `call`'s source at `now`: `unreadable` before the first good read and while the last run
        failed, `stale` while the last good read is more than `stale_s` old, else `ok`."""
        at = self._at[call]
        if at is None or self._failed[call]:
            return "unreadable"
        return "stale" if now - at > stale_s else "ok"

    async def refresh_channels(self) -> None:
        """Read `channels`: a run that exits 0 with text in C3.7's form takes the place of the topics kept; any other
        leaves them, and their time, as they were."""
        good = await self._read("channels", (0,), parse_channels)
        if good is not None:
            self._channels, self._truncated = good

    async def refresh_doctor(self) -> None:
        """Read `doctor`, which exits 1 whenever it reports a finding, so that exits 0 and 1 are both read: text that
        says whether mail is paused sets the mark; any other run leaves it, and its time, as they were."""
        good = await self._read("doctor", (0, 1), parse_doctor)
        if good is not None:
            self._paused = good

    def channels(self) -> list[Channel]:
        """The topics of the last good read, in agent-mail's order; none before one."""
        return list(self._channels)

    def truncated(self) -> bool:
        """Whether agent-mail cut the last good read's text at 8 KB, so that topics past the cut are missing."""
        return self._truncated

    def channels_at(self) -> float | None:
        """When the topics were last read; None before a good read."""
        return self._at["channels"]

    def paused(self) -> bool | None:
        """Whether hera's mail is paused, by the last good read of `doctor`; None before one."""
        return self._paused

    def doctor_at(self) -> float | None:
        """When the mark was last read; None before a good read."""
        return self._at["doctor"]

    def channels_status(self, now: float) -> str:
        """C10.1's `sources.channels` at `now`."""
        return self._status("channels", now, CHANNELS_STALE_S)

    def doctor_status(self, now: float) -> str:
        """C10.1's `sources.mail_doctor` at `now`."""
        return self._status("doctor", now, DOCTOR_STALE_S)
