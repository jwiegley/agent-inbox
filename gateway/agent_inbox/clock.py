"""Time: the clock the gateway reads, a fake one for tests, and C0.3's timestamp text."""
import re
import time
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

_TIMESTAMP = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})\.([0-9]{3})Z")
# The times a reader keeps (`carried`): from 1970 up to the end of 9998, a day and more inside what a datetime holds,
# so that `ts` and the local lines can write every one of them, in any zone and once rounded.
CARRIED_FROM = 0.0
CARRIED_BEFORE = datetime(9999, 1, 1, tzinfo=UTC).timestamp()


class Clock:
    """The wall clock, in Unix seconds, and a monotonic one, for the age of what this process is waiting on, which a
    step of the wall clock (sleep and wake, NTP) must not change."""

    def now(self) -> float:
        return time.time()

    def monotonic(self) -> float:
        return time.monotonic()


class FakeClock(Clock):
    """A clock that stands still until it is advanced. Its monotonic reading moves only with `advance`, so that a test
    can step the wall time, `t`, alone."""

    def __init__(self, t: float) -> None:
        self.t = t
        self._elapsed = 0.0

    def now(self) -> float:
        return self.t

    def monotonic(self) -> float:
        return self._elapsed

    def advance(self, seconds: float) -> None:
        self.t += seconds
        self._elapsed += seconds


def ts(t: float) -> str:
    """C0.3's timestamp: UTC, whole milliseconds, always three digits, then Z."""
    ms = round(t * 1000)
    return f"{datetime.fromtimestamp(ms // 1000, UTC):%Y-%m-%dT%H:%M:%S}.{ms % 1000:03d}Z"


def parse_ts(s: str) -> float:
    """The inverse of `ts`; anything but exactly that form is a ValueError."""
    match = _TIMESTAMP.fullmatch(s)
    if match is None:
        raise ValueError(f"not a timestamp of the form YYYY-MM-DDTHH:MM:SS.mmmZ: {s!r}")
    whole = datetime.strptime(match[1], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=UTC)
    return (int(whole.timestamp()) * 1000 + int(match[2])) / 1000


def is_timestamp(value: object) -> bool:
    """Whether `value` is C0.3's timestamp text, which `parse_ts` reads."""
    if not isinstance(value, str):
        return False
    try:
        parse_ts(value)
    except ValueError:
        return False
    return True


def carried(t: object) -> float | None:
    """`t`, Unix seconds, when C0.3 can carry it: a number from CARRIED_FROM up to CARRIED_BEFORE; else None, as for
    a NaN, an infinity, a time before 1970 or past 9998, and anything that is no number. A reader of what agent-deck,
    the scanner, a steward or agent-mail wrote keeps a time only through this, so that no value it hands on fails
    `ts`, `utc_hhmm` or `local_hhmm` (M3 of the dashboard's whole-branch review)."""
    if isinstance(t, bool) or not isinstance(t, (int, float)):
        return None
    return t if CARRIED_FROM <= t < CARRIED_BEFORE else None


def zoned_seconds(text: object) -> float | None:
    """Unix seconds for an ISO 8601 time that names its offset, as agent-deck, the scanner's limit jobs and a
    steward's state write one: UTC with a `Z` (`2026-11-07T03:12:41Z`), or a local offset with fractions or without
    (`2026-11-06T19:15:08.61824-08:00`). None for what is no such time; for one that names no offset, which would be
    a guess at the zone; and for one that C0.3 cannot carry (`carried`). The one reader of that form."""
    if not isinstance(text, str):
        return None
    try:
        when = datetime.fromisoformat(text)
        return carried(when.timestamp()) if when.tzinfo is not None else None
    except (ValueError, OverflowError):
        return None


def local_hhmm(t: float, tz: str) -> str:
    return datetime.fromtimestamp(t, ZoneInfo(tz)).strftime("%H:%M")


def local_hhmmss(t: float, tz: str) -> str:
    return datetime.fromtimestamp(t, ZoneInfo(tz)).strftime("%H:%M:%S")


def utc_hhmm(t: float) -> str:
    return datetime.fromtimestamp(t, UTC).strftime("%H:%M")
