"""The logging rule (design §12.9, SEC-11): one handler, one JSON object a line, and field values that are
ids, codes, counts or hashes. Nothing a session or a device said is logged, only its length and SHA-256."""
import hashlib
import json
import logging
import logging.handlers
import re
import time
from pathlib import Path

from agent_inbox import ids
from agent_inbox.clock import ts

LOGGER = "agent_inbox"
MAX_BYTES = 10 * 1024 * 1024
BACKUPS = 5

_CODE = re.compile(r"[a-z][a-z0-9_.-]{0,39}")
# C0.5 names thirteen identifiers and each may be logged but the nonce and the channel: "Nonces never appear in a log"
# (C7.5), and a pairing code (C6.1) has a nonce's shape; and any lowercase word of up to 64 characters has a channel's,
# so a channel is logged only where it is a code too, and a code's 40 characters stay the bound (SEC-11). The director's
# discussion id, 24 lowercase hex (C8.3), is no line of C0.5's and is logged as it stands, an id of no word of anyone's,
# so that `handover.held` names its turn's discussion (C8.4).
_LOGGABLE = (_CODE, *(pattern for pattern in ids.PATTERNS if pattern not in (ids.NONCE, ids.CHANNEL)),
             re.compile(r"[0-9a-f]{24}"))
_SHA256 = re.compile(r"[0-9a-f]{64}")
_SERVICE_WORD = re.compile(r"[A-Za-z0-9_.-]{1,64}")
# What a stopped answer's line says of the last look that the answer had of its session's pane (CC-191;
# `executors.native.looked`): `read`, the reader's verdict of that look, one word of READS; `cols` and `rows`, the
# size of what it showed; `step`, the question of a form that the answer was at, from 1; and `blind`, whether the
# stop was the record's, read again before Enter and no longer showing the call. And of the one Backspace that
# takes back a digit which landed in a filter: `erased`, the Backspaces sent, and `cleared`, whether the look
# after that one showed the filter empty. The words:
#   no_look       no look was had, or it failed, or its pane is dead
#   scrolled      the pane is in a mode of tmux's own
#   no_frame      the screen shows no frame of the dialog, or for Claude Code's no dialog that is read
#   unread_frame  a frame of the dialog stands on the screen, and the reader made nothing of it
#   editor        the frame stands at its editor of a typed answer
#   review        a call of several questions stands at its review
#   other_page    it stands at another question than the answer was at
#   fits          the box is the call's, one that a key may be sent to
#   unseen        the same, with a comment's row that its window hides (`pibox.UNSEEN`)
#   filter, question, options, comment, pointer, typed
#                 why the box is not the call's, the reader's own word (`pibox.fits`, `claudebox.fits`)
# The other dialogs' lines say the same words of their own readers (CC-216; `executors.native.whole_word`), a goal
# draft's dialog, pi-warden's, Codex's question and its approval, and the limit menu, each read whole or not at
# all: `no_frame`, no such dialog on the screen; `unread_frame`, a part of one that its reader refuses, whatever the
# part; `fits`, the dialog whole and the call's own; and with a wider meaning than above
#   question      the dialog whole, and another's: a draft of another kind, a menu under another title, another
#                 call's command or question
#   pointer       the dialog with its pointer on no row, or on more than one
# And of a typed answer to a Pi question with no options, which is asked in Pi's own input form
# (`executors.nativetext._read`): `fits`, the call's form with nothing on its line; `question`, a form of other
# words than the call's; `unread_frame`, no form and a frame of pi-ask-user's; `no_frame`, neither; and
#   typed         the call's form with words on its line
# `cols` is the width of pi-ask-user's frame on the look, whatever dialog the answer meant: None where it shows none.
READS = frozenset({"no_look", "scrolled", "no_frame", "unread_frame", "editor", "review", "other_page", "fits",
                   "unseen", "filter", "question", "options", "comment", "pointer", "typed"})
COUNT_MOST = 99999  # the most that a count of HELD's may be


def _count(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 0 <= value <= COUNT_MOST


# The fields that take values of ONE kind, under whatever event: a word of a fixed set, a count, a flag. None says
# that there is nothing to say. Anything else under such a name, a word with a code's shape among it, as a session's
# own word may have one, is written by its length and SHA-256 as any text is (`log_event`).
HELD = {"read": lambda value: isinstance(value, str) and value in READS, "step": _count, "cols": _count,
        "rows": _count, "erased": _count, "blind": lambda value: isinstance(value, bool),
        "cleared": lambda value: isinstance(value, bool)}


class Sha256(str):
    """A SHA-256 that the gateway made itself, in lowercase hex, which its caller hands to `log_event` so declared: a
    hash, which a line holds as it stands (the design's section 12.9: the logs hold ids and hashes), so that the line
    names a thing by the text that an audit record and a response name it by. It is the caller's word that passes it
    and never the shape: 64 hex characters that nobody declared are a word like any other, a channel's shape among
    them, and are written by their length and SHA-256 (SEC-11). A value so declared that is not 64 characters of
    lowercase hex is held to the rule as if it were not declared. A caller declares only a hash that may be said: the
    hash of a secret is the caller's to keep out of the log, as the secret is."""

    __slots__ = ()


class ServiceWord(str):
    """The word by which an outside service that the gateway called names its own answer, a push service's reason
    for a refusal (CC-201; `pushcall.reason_of`), which its caller hands to `log_event` so declared: a code of the
    service's, in the service's own capitals, which a line holds as it stands, so that the line says `BadJwtToken`
    as the service's documents do. As with `Sha256`, it is the caller's word that passes it and never the shape:
    such a word that nobody declared is a word like any other, held to a code's lowercase and its 40 characters or
    written by its length and SHA-256 (SEC-11). A value so declared that is not 1 to 64 characters of ASCII
    letters, digits, `_`, `.` and `-` is held to the rule as if it were not declared, so no space and no sentence
    passes by it. A caller declares only what a service that it called said of an answer, never a word of a
    session's or a device's."""

    __slots__ = ()


def safe_value(value: object) -> bool:
    """True for a value that may be logged as it stands."""
    if value is None or isinstance(value, (bool, int)):
        return True
    if isinstance(value, Sha256) and _SHA256.fullmatch(value):
        return True
    if isinstance(value, ServiceWord) and _SERVICE_WORD.fullmatch(value):
        return True
    return isinstance(value, str) and any(pattern.fullmatch(value) for pattern in _LOGGABLE)


def _clean(value: object, name: str | None = None) -> object:
    """`value` as a line holds it: as it stands where the rule lets it (`safe_value`), and where it is given under
    a name of HELD's, only where it is of that name's own kind; else its length and SHA-256."""
    if safe_value(value) and (name not in HELD or value is None or HELD[name](value)):
        return value
    if isinstance(value, (bytes, bytearray)):
        data, length = bytes(value), len(value)
    else:
        text = value if isinstance(value, str) else str(value)
        data, length = text.encode("utf-8", "surrogatepass"), len(text)
    return {"len": length, "sha256": hashlib.sha256(data).hexdigest()}


def log_event(event: str, **fields: object) -> None:
    record = {"at": ts(time.time()), "event": _clean(event)}
    for name, value in fields.items():
        record.setdefault(name, _clean(value, name))  # a field never takes the place of the time or the event
    logging.getLogger(LOGGER).info(json.dumps(record, separators=(",", ":")))


def _gateways(record: logging.LogRecord) -> bool:
    """Whether `record` is the gateway's own, from its logger or one below it: a line that `log_event` made."""
    return record.name == LOGGER or record.name.startswith(LOGGER + ".")


class _Lines(logging.Formatter):
    """The one handler's lines: `log_event`'s as it made them, and any other logger's record, aiohttp's or asyncio's,
    as `log_event` would write it, the event `log.<level>` with the logger's name, the message by its length and
    SHA-256 as any text is, and the class of the exception it carries, never the exception's text nor its traceback,
    which may quote what a session or a device said (§12.9). A message whose arguments do not fit it is given as it
    stands, unformatted, so that the record is written all the same and no error of the logging's reaches stderr."""

    def format(self, record: logging.LogRecord) -> str:
        if _gateways(record):
            return record.getMessage()
        try:
            message = record.getMessage()
        except Exception:
            message = str(record.msg)
        line = {"at": ts(record.created), "event": _clean(f"log.{record.levelname.lower()}"),
                "logger": _clean(record.name), "message": _clean(message)}
        kind = record.exc_info[0] if isinstance(record.exc_info, tuple) else None
        if kind is not None:
            line["error"] = _clean(kind.__name__.lower())
        return json.dumps(line, separators=(",", ":"))


def setup_logging(path: Path) -> None:
    """Make `path` the one place the gateway's lines go, through one rotating handler (§12.9): `log_event`'s, from the
    gateway's logger at INFO, and every other logger's at WARNING and above, aiohttp's and asyncio's among them,
    through the root logger, whose level is WARNING, so that none of them reaches stderr, which under launchd is
    launchd.log, by logging's last resort (the coordinator's ruling on Task 38, in 40c); and each warning that Python
    shows, by the `py.warnings` logger (`logging.captureWarnings`; the coordinator's ruling on Task 40c), which the
    warning's own text, its source's name and line among it, reaches by its length and SHA-256 alone. `_Lines` writes
    each. Calling it again moves the log there, from both loggers, and closes the handler it made before; a path that
    cannot be opened is that OSError, and the log stays where it was."""
    handler = logging.handlers.RotatingFileHandler(path, maxBytes=MAX_BYTES, backupCount=BACKUPS, encoding="utf-8")
    handler.setFormatter(_Lines())
    handler.addFilter(lambda record: _gateways(record) or record.levelno >= logging.WARNING)
    logger, root = logging.getLogger(LOGGER), logging.getLogger()
    for old in list(logger.handlers):
        logger.removeHandler(old)
        root.removeHandler(old)
        old.close()
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False
    root.addHandler(handler)
    root.setLevel(logging.WARNING)
    logging.captureWarnings(True)
    logging.getLogger("aiohttp.access").disabled = True
