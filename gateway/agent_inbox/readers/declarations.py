"""A declared question's record (design §4.4, §12.4 E; contracts C8.12), validated and parsed, and hera's spool, which
the gateway lists, reads and clears and never writes: `tools/inbox-declare` writes one record there, the file
`<id>.json`, just before its session asks John something.

The reading is strict, and fails back (the coordinator's ruling 8): one JSON object of exactly C8.12's thirteen keys
followed by one line feed, at most 8 KiB, each key of its exact type and within its bounds, and one bad field sets the
whole record aside, so that no part of a malformed record is used. `failure` names the first check that fails by one
of FAILURES, a fixed list: never by a name or a value read from the file, since nothing a declaration says is logged.

The bounds are the tool's own (`read_arguments` and `build_record` in tools/inbox-declare), of which the gateway keeps
this copy and loads nothing: "one line" is the tool's `one_line`, and two labels are one when they are equal once
their ends are trimmed and each run of white space is one space (the coordinator's ruling 14). The gateway asks one
thing more, which the tool does not: the ask and every label must pass the sanitizer unchanged (C0.4), since a label
is typed as it is shown.

A Declaration's texts are as the session wrote them. The ask and the labels are sanitized already, by that check;
whoever serves a consequence sanitizes it first (§12.2 item 2)."""
import json
import os
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from agent_inbox import ids
from agent_inbox.clock import parse_ts, ts
from agent_inbox.config import Config
from agent_inbox.logrule import log_event
from agent_inbox.readers.questionrecords import _REPEATS, _exactly, _object
from agent_inbox.readers.stewards import _read_regular
from agent_inbox.sanitize import sanitize

KEYS = ("v", "id", "at", "tmux_session", "ask", "options", "recommended", "blocking", "deadline", "default",
        "protected", "risky", "time_sensitive")  # C8.12's table, in its order
FAILURES = ("file", "json", "keys") + KEYS  # every name a failure can have: never a name read from the file
MAX_BYTES = 8192
FILES_A_TICK = 64  # the files of the spool that one engine tick reads

_SESSION_MOST = 128  # the characters of `tmux_session`
_ASK_MOST = 500
_LABEL_MOST = 80
_CONSEQUENCE_MOST = 200
_LETTERS = "ABCD"  # the options' letters, from `A` in order
_OPTION_KEYS = ("letter", "label", "consequence")
_DEADLINE_MOST_MS = 7 * 86400 * 1000  # a deadline is at most 7 days after `at`


@dataclass(frozen=True)
class Declaration:
    id: str
    at: float  # Unix seconds
    tmux_session: str
    ask: str
    options: tuple[tuple[str, str, str | None], ...]  # (letter, label, consequence), none or 2 to 4
    recommended: str | None
    blocking: bool
    deadline: float | None  # Unix seconds
    default: str | None
    protected: bool
    risky: bool
    time_sensitive: bool

    def stated(self) -> tuple[str, ...]:
        """The names, of `options`, `recommended`, `blocking`, `deadline`, `default`, `protected`, `risky` and
        `time_sensitive` and in that order, of what the record states: its options when it has any, a letter or a
        deadline that is not null, and a flag that is true. What `declare.accepted` logs of a record (C8.12)."""
        states = {"options": bool(self.options), "recommended": self.recommended is not None,
                  "blocking": self.blocking, "deadline": self.deadline is not None,
                  "default": self.default is not None, "protected": self.protected, "risky": self.risky,
                  "time_sensitive": self.time_sensitive}
        return tuple(name for name, stated in states.items() if stated)

    def as_json(self) -> dict[str, Any]:
        """The record as C8.12 writes it, its thirteen keys in the table's order and its times C0.3's timestamps: what
        the store keeps of an accepted declaration, and `from_json` reads back."""
        return {"v": 1, "id": self.id, "at": ts(self.at), "tmux_session": self.tmux_session, "ask": self.ask,
                "options": [dict(zip(_OPTION_KEYS, option)) for option in self.options],
                "recommended": self.recommended, "blocking": self.blocking,
                "deadline": None if self.deadline is None else ts(self.deadline), "default": self.default,
                "protected": self.protected, "risky": self.risky, "time_sensitive": self.time_sensitive}


def _one_line(text: str) -> bool:
    """Whether `text` is "one line" of C8.12, as the tool's `one_line` reads it: no character of the general categories
    Cc and Cs, so no line break, no tab, no other control and no lone surrogate, and neither U+2028 nor U+2029."""
    return not any(c in "\u2028\u2029" or unicodedata.category(c) in ("Cc", "Cs") for c in text)


def _line(value: object, most: int) -> bool:
    """Whether `value` is a string of 1 to `most` characters that is one line (`_one_line`)."""
    return type(value) is str and 1 <= len(value) <= most and _one_line(value)


def _ms(value: object) -> int | None:
    """Milliseconds since 1970 of `value` when it is C0.3's timestamp, `YYYY-MM-DDTHH:MM:SS.mmmZ`, and names a real
    time; None for anything else. In whole milliseconds, so that a deadline is held to its 7 days exactly."""
    if type(value) is not str:
        return None
    try:
        return round(parse_ts(value) * 1000)
    except ValueError:
        return None


def _label(value: object) -> bool:
    """Whether `value` is a label of C8.12: one line of 1 to 80 characters with no bar, not white space alone, whose
    first character that is not white space is neither `!` nor `/`, and that the sanitizer leaves as it is."""
    return (_line(value, _LABEL_MOST) and "|" not in value and bool(value.strip()) and value.strip()[0] not in "!/"
            and sanitize(value) == value)


def _options(value: object) -> bool:
    """Whether `value` is C8.12's `options`: an array that is empty or of 2 to 4 objects, each of exactly the three
    keys, each given once, with the letters from `A` in order, a label (`_label`) and a consequence that is null or one
    line of 1 to 200 characters, and no two labels equal once each one's ends are trimmed and each run of white space
    in it is one space."""
    if type(value) is not list or len(value) not in (0, 2, 3, 4):
        return False
    labels = set()
    for letter, option in zip(_LETTERS, value):
        if not (_exactly(option, _OPTION_KEYS) and option["letter"] == letter and _label(option["label"])
                and (option["consequence"] is None or _line(option["consequence"], _CONSEQUENCE_MOST))):
            return False
        labels.add(" ".join(option["label"].split()))
    return len(labels) == len(value)


def _read(raw: bytes, file_id: str) -> str | dict[str, Any]:
    """The first failure of `raw`, by its name, or for bytes with none the object they hold. The checks, in order: the
    bytes' length and their encoding, `file`; one JSON object and then one line feed, `json`, which is text that ends
    with one line feed and not two, and that parses as one object before it; its keys, each once and exactly the
    thirteen, `keys`; then every key's value in KEYS's order. A check of one key against another or against `file_id`
    fails as the key checked."""
    if len(raw) > MAX_BYTES:
        return "file"
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return "file"
    if not text.endswith("\n") or text.endswith("\n\n"):
        return "json"
    try:
        record = json.loads(text[:-1], object_pairs_hook=_object)
    except (ValueError, RecursionError):  # RecursionError: brackets nested deeper than the parser goes
        return "json"
    if record is _REPEATS:  # one JSON object, whose keys are not each of the thirteen once
        return "keys"
    if type(record) is not dict:
        return "json"
    if set(record) != set(KEYS):
        return "keys"
    ask, options, deadline = record["ask"], record["options"], record["deadline"]
    at_ms, deadline_ms = _ms(record["at"]), _ms(deadline)
    options_pass = _options(options)
    letters = [option["letter"] for option in options] if options_pass else []
    passes = {
        "v": type(record["v"]) is int and record["v"] == 1,
        "id": type(record["id"]) is str and ids.UUID4.fullmatch(record["id"]) is not None and record["id"] == file_id,
        "at": at_ms is not None,
        "tmux_session": _line(record["tmux_session"], _SESSION_MOST),
        "ask": _line(ask, _ASK_MOST) and bool(ask.strip()) and sanitize(ask) == ask,
        "options": options_pass,
        "recommended": record["recommended"] is None or record["recommended"] in letters,
        "blocking": type(record["blocking"]) is bool,
        "deadline": deadline is None or (at_ms is not None and deadline_ms is not None
                                         and 0 < deadline_ms - at_ms <= _DEADLINE_MOST_MS),
        "default": record["default"] is None or (deadline is not None and record["default"] in letters),
        "protected": type(record["protected"]) is bool,
        "risky": type(record["risky"]) is bool,
        "time_sensitive": type(record["time_sensitive"]) is bool}
    failed = next((key for key in KEYS if not passes[key]), None)
    return record if failed is None else failed


def failure(raw: bytes, file_id: str) -> str | None:
    """None when `raw`, the bytes of the spool's file `<file_id>.json`, is a record that C8.12 takes; else the name of
    the first check that fails, one of FAILURES: `file` for more than MAX_BYTES bytes or for bytes that are not UTF-8,
    `json` for text that is not one JSON object followed by exactly one line feed, `keys` for an object that names one
    of its own keys twice or whose keys are not exactly the thirteen, then the first of KEYS, in order, whose value
    fails, a failure inside `options`, a key given twice there among them, as `options`. Reads nothing but its
    arguments and raises nothing for any bytes."""
    found = _read(raw, file_id)
    return found if isinstance(found, str) else None


def parse(raw: bytes, file_id: str) -> Declaration:
    """The Declaration of bytes that `failure` passes; a ValueError whose one argument is the failure's name for any
    others."""
    found = _read(raw, file_id)
    if isinstance(found, str):
        raise ValueError(found)
    return from_json(found)


def from_json(record: dict[str, Any]) -> Declaration:
    """The Declaration of `record`, a record that passed `failure` or that the store kept of one that did
    (`Declaration.as_json`). It checks nothing: a record from anywhere else goes through `parse`."""
    return Declaration(
        id=record["id"], at=parse_ts(record["at"]), tmux_session=record["tmux_session"], ask=record["ask"],
        options=tuple(tuple(option[key] for key in _OPTION_KEYS) for option in record["options"]),
        recommended=record["recommended"], blocking=record["blocking"],
        deadline=None if record["deadline"] is None else parse_ts(record["deadline"]), default=record["default"],
        protected=record["protected"], risky=record["risky"], time_sensitive=record["time_sensitive"])


def spool_dir(cfg: Config) -> Path:
    """The spool that the gateway of `cfg` reads (C8.12): the production gateway's is the tool's own default on hera,
    `~/.local/state/agent-inbox/declarations/`, and the development gateway's `<its state directory>/declarations/`,
    where `dev-fleet declare` writes (C4.6). Neither is a key of gateway.toml, and this only names the path."""
    if cfg.env == "prod":
        return Path.home() / ".local/state/agent-inbox/declarations"
    return cfg.state_dir / "declarations"


class Spool:
    """The spool at `path`: its records' ids, a record's bytes, and a record removed. With no path it is a spool that
    lists nothing, reads nothing and removes nothing, and touches no file system: what an engine has whose sources
    name none, as a test's that gives it none."""

    def __init__(self, path: Path | None) -> None:
        self.path = path
        self._unlisted = False  # whether the last listing failed, and was logged

    def names(self) -> list[str]:
        """The ids of the entries named `<lowercase UUID v4>.json`, in name order, listed now and by name alone: a
        directory, a FIFO or a link of such a name is listed like a file, and every other name, the tool's temporary
        ones among them, is passed over. A spool that is missing is an empty one. One that cannot be listed gives
        none, and is logged once, `declare.spool_unreadable`, until a listing works again."""
        if self.path is None:
            return []
        try:
            entries = os.listdir(self.path)
        except FileNotFoundError:
            entries = []
        except OSError:
            if not self._unlisted:
                log_event("declare.spool_unreadable")
            self._unlisted = True
            return []
        self._unlisted = False
        return sorted(name[:-5] for name in entries
                      if name.endswith(".json") and ids.UUID4.fullmatch(name[:-5]) is not None)

    def read(self, record_id: str) -> bytes | None:
        """The bytes of the record's file, at most MAX_BYTES + 1 of them, which is how its reader knows a longer one;
        None for what is no regular file, a directory, a FIFO or a link, and for one that cannot be opened or read. It
        is opened as `readers.stewards._read_regular` opens every file, so that a FIFO is never waited on."""
        if self.path is None:
            return None
        path = self.path / f"{record_id}.json"
        try:
            if path.is_symlink():  # a link is no record, whatever it names
                return None
            return _read_regular(path, None, most=MAX_BYTES)[1]
        except OSError:
            return None

    def remove(self, record_id: str) -> None:
        """Unlink the record's file. A failure is passed over, as for a file already gone or a directory under its
        name: the record's id is kept in the store, so that what stays is never read again (C8.12)."""
        if self.path is None:
            return
        try:
            os.unlink(self.path / f"{record_id}.json")
        except OSError:
            pass
