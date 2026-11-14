"""A steward's question record (design §4.4, §12.3; contracts C8.11, S1), validated and parsed, never written: the
bytes of `questions/<q-id>.json` in a steward's directory, which a steward that has read S1 keeps for each question it
carries to John. `readers.stewards` reads the files, with the steward's others; this module only judges their bytes.

The reading is strict, and fails back (the coordinator's rulings 8 and 15): one JSON object of exactly C8.11's
seventeen keys, at most 16 KiB, each key of its exact type and within its bounds, and one bad field sets the whole
record aside, so that no part of a malformed record is used. `failure` names the first check that fails by one of
FAILURES, a fixed list: never by a name or a value read from the file, since nothing a record says is logged.

The checks are the steward helper's own, one for one (`question_record_failure` in agent-mail's
steward/steward-signals), of which the gateway keeps this copy and imports nothing; the helper's vectors are carried
over as data in tests/data/steward_record_vectors.json. So nothing is trimmed from `line`, `ask` or an option's `text`;
`ask` and an option's `text` are compared with the line's words once each run of white space is one space; a key that
an object gives twice is refused; and neither `true` nor `1.0` is the integer 1.

A Record's texts are as the steward wrote them: whoever serves one sanitizes it first (§12.2 item 2)."""
import json
import re
from dataclasses import dataclass
from typing import Any

from agent_inbox import ids
from agent_inbox.clock import carried
from agent_inbox.readers.stewards import _Q_LINE, QLine, _stamp_seconds, parse_q_line

KEYS = ("v", "q", "steward", "channel", "opened", "line", "ask", "options", "recommended", "default", "blocks",
        "protected", "time_sensitive", "asked_by", "refs", "state", "closed")  # C8.11's table, in its order
FAILURES = ("file", "json", "keys") + KEYS  # every name a failure can have: never a name read from the file
MAX_BYTES = 16 * 1024
MAX_FILES = 64  # the files of one steward's `questions/` that a scan reads

_LINE_MOST = 120  # the characters of `line`
_TEXT_MOST = 300  # of `ask`, of an option's `text` and of its `consequence`
_ONE_LINE = re.compile(r"[^\x00-\x1f\x7f-\x9f\u2028\u2029]+")  # no line break, no tab and no other control character
_STAMP = re.compile(r"[0-9]{8}T[0-9]{6}Z")
_SPACES = re.compile(r"\s+")
_REPEATS = object()  # what `_object` gives in place of an object that names a key twice


@dataclass(frozen=True)
class Record:
    q: str
    opened: float  # Unix seconds of `opened`; it places the record in its topic and is served nowhere
    line: str  # as written: the pane's line
    qline: QLine  # the line parsed: its text, its (letter, words) and whether it is the 4-hour form
    consequences: tuple[str | None, ...]  # one for each of the line's options, in order
    recommended: str | None
    default_kind: str | None  # `hold`, `wait` or `skip`; None for no default
    default_at: float | None  # the default's `at`, Unix seconds; None for none, and for one that C0.3 cannot carry
    blocks: int  # the number of slugs
    protected: bool
    time_sensitive: bool
    open: bool  # `state` is `open`
    mtime: float  # the file's stamp, Unix seconds


def _object(pairs: list[tuple[str, Any]]) -> Any:
    """For `json.loads`'s `object_pairs_hook`: the object that `pairs` make, or _REPEATS when a key is there twice,
    which `json.loads` by itself reads as the later value and says nothing of."""
    keys = [key for key, _ in pairs]
    return dict(pairs) if len(set(keys)) == len(keys) else _REPEATS


def _matches(pattern: re.Pattern[str], value: object) -> bool:
    return type(value) is str and pattern.fullmatch(value) is not None


def _one_line(value: object, most: int) -> bool:
    """Whether `value` is "one line" of C8.11: a string of 1 to `most` characters, none of them in U+0000 to U+001F,
    U+007F to U+009F, U+2028 or U+2029."""
    return type(value) is str and _ONE_LINE.fullmatch(value) is not None and len(value) <= most


def _stamp(value: object) -> float | None:
    """Unix seconds of `value` when it is a steward's stamp, `YYYYMMDDTHHMMSSZ` with no fraction, that names a real
    time, in any year from 1 to 9999, which are the stamps of that form that `strptime` takes; None for anything
    else."""
    return _stamp_seconds(value) if type(value) is str and _STAMP.fullmatch(value) is not None else None


def _spaceless(value: object, most: int) -> bool:
    """Whether `value` is a string of 1 to `most` characters with no white space."""
    return type(value) is str and 1 <= len(value) <= most and not any(c.isspace() for c in value)


def _exactly(value: object, keys: tuple[str, ...]) -> bool:
    """Whether `value` is an object of these keys and no other; _REPEATS, an object that gave one twice, is none."""
    return type(value) is dict and set(value) == set(keys)


def _squeezed(text: str) -> str:
    """`text` as `ask` and an option's `text` are compared: each run of white space one space, its ends untrimmed."""
    return _SPACES.sub(" ", text)


def _line(value: object) -> QLine | None:
    """The record's `line`, read as the pane's own is (`stewards.parse_q_line`) but matched whole as it stands: a
    record's line is the line itself, so the white space that the pane's parse takes off first makes this one no line.
    None for anything that is not one line of at most 120 characters in section 9's form for some question."""
    if not _one_line(value, _LINE_MOST) or _Q_LINE.fullmatch(value) is None:
        return None
    return parse_q_line(value)


def _read(raw: bytes, q_id: str, steward_title: str) -> str | tuple[dict[str, Any], QLine]:
    """The first failure of `raw`, by its name, or for bytes with none the object they hold and its line parsed. The
    checks, in order: the bytes' length and their encoding, `file`; one JSON object, `json`; its keys, each once and
    exactly the seventeen, `keys`; then every key's value in KEYS's order. A check of one key against another, against
    `q_id`, against `steward_title` or against the line fails as the key checked."""
    if len(raw) > MAX_BYTES:
        return "file"
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return "file"
    try:
        record = json.loads(text, object_pairs_hook=_object)
    except (ValueError, RecursionError):  # RecursionError: brackets nested deeper than the parser goes
        return "json"
    if record is _REPEATS:  # one JSON object, whose keys are not each of the seventeen once
        return "keys"
    if type(record) is not dict:
        return "json"
    if set(record) != set(KEYS):
        return "keys"
    qline = _line(record["line"])
    said = qline.options if qline is not None else ()  # the line's options: (letter, words)
    letters = [letter for letter, _ in said]
    channel, options, default, blocks, asked_by, refs = (
        record[key] for key in ("channel", "options", "default", "blocks", "asked_by", "refs"))
    state, closed = record["state"], record["closed"]
    passes = {
        "v": type(record["v"]) is int and record["v"] == 1,
        "q": _matches(ids.QID, record["q"]) and record["q"] == q_id,
        "steward": type(record["steward"]) is str and record["steward"] == steward_title,
        "channel": _matches(ids.CHANNEL, channel),  # C0.5's: at most 64 characters, no `--`, no `-` last
        "opened": _stamp(record["opened"]) is not None,
        "line": qline is not None and qline.q_id == record["q"],
        "ask": (qline is not None and _one_line(record["ask"], _TEXT_MOST)
                and _squeezed(record["ask"]) == _squeezed(qline.text)),
        "options": type(options) is list and 2 <= len(options) <= 4 and len(options) == len(said) and all(
            _exactly(option, ("letter", "text", "consequence")) and option["letter"] == letter
            and _one_line(option["text"], _TEXT_MOST) and _squeezed(option["text"]) == _squeezed(words)
            and (option["consequence"] is None or _one_line(option["consequence"], _TEXT_MOST))
            for option, (letter, words) in zip(options, said)),
        "recommended": record["recommended"] is None or record["recommended"] in letters,
        "default": default is None or (
            _exactly(default, ("letter", "kind", "at")) and default["kind"] in ("hold", "wait", "skip")
            and (default["letter"] is None or default["letter"] in letters)
            and (default["at"] is None or _stamp(default["at"]) is not None)),
        "blocks": type(blocks) is list and len(blocks) <= 20 and all(
            _spaceless(slug, 64) and "|" not in slug for slug in blocks),
        "protected": type(record["protected"]) is bool,
        "time_sensitive": type(record["time_sensitive"]) is bool,
        "asked_by": asked_by is None or (_spaceless(asked_by, 64) and "|" not in asked_by),
        "refs": type(refs) is list and len(refs) <= 10 and all(_spaceless(ref, 128) for ref in refs),
        "state": state in ("open", "closed"),
        "closed": closed is None if state == "open" else (
            _exactly(closed, ("at", "how", "letter", "decision")) and _stamp(closed["at"]) is not None
            and _matches(ids.DECISION, closed["decision"])
            and (closed["how"] == "john" and closed["letter"] in letters
                 or closed["how"] == "default" and (closed["letter"] is None or closed["letter"] in letters)
                 or closed["how"] == "drop" and closed["letter"] is None))}
    failed = next((key for key in KEYS if not passes[key]), None)
    if failed is not None or qline is None:  # the second never without the first: with no line read, `line` fails
        return failed or "line"
    return record, qline


def failure(raw: bytes, q_id: str, steward_title: str) -> str | None:
    """None when `raw`, the bytes of `questions/<q_id>.json` in the directory of the steward whose session title is
    `steward_title`, is a record that C8.11 takes; else the name of the first check that fails, one of FAILURES:
    `file` for more than MAX_BYTES bytes or for bytes that are not UTF-8, `json` for text that is not one JSON object,
    `keys` for an object that names one of its own keys twice or whose keys are not exactly the seventeen, then the
    first of KEYS, in order, whose value fails, a key given twice inside `options`, `default` or `closed` failing as
    that key. Reads nothing but its arguments and raises nothing for any bytes."""
    found = _read(raw, q_id, steward_title)
    return found if isinstance(found, str) else None


def parse(raw: bytes, q_id: str, steward_title: str, mtime: float) -> Record:
    """The Record of bytes that `failure` passes, `mtime` its file's stamp; a ValueError whose one argument is the
    failure's name for any others. Its times are a reader's (`clock.carried`): `default_at` is None for a deadline
    that C0.3 cannot carry, a stamp before 1970 or past 9998, and the record is still a good one; `opened` is only
    ever compared with the topic's start, and stands as its stamp gives it."""
    found = _read(raw, q_id, steward_title)
    if isinstance(found, str):
        raise ValueError(found)
    record, qline = found
    default = record["default"]
    return Record(q=record["q"], opened=_stamp_seconds(record["opened"]), line=record["line"], qline=qline,
                  consequences=tuple(option["consequence"] for option in record["options"]),
                  recommended=record["recommended"],
                  default_kind=None if default is None else default["kind"],
                  default_at=None if default is None or default["at"] is None else carried(_stamp(default["at"])),
                  blocks=len(record["blocks"]), protected=record["protected"],
                  time_sensitive=record["time_sensitive"], open=record["state"] == "open", mtime=mtime)
