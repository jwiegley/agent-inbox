"""Time: the clock the gateway reads, a fake one for tests, and C0.3's timestamp text."""
import re
import time
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

_TIMESTAMP = re.compile(r"([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2})\.([0-9]{3})Z")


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


def local_hhmm(t: float, tz: str) -> str:
    return datetime.fromtimestamp(t, ZoneInfo(tz)).strftime("%H:%M")


def local_hhmmss(t: float, tz: str) -> str:
    return datetime.fromtimestamp(t, ZoneInfo(tz)).strftime("%H:%M:%S")


def utc_hhmm(t: float) -> str:
    return datetime.fromtimestamp(t, UTC).strftime("%H:%M")
