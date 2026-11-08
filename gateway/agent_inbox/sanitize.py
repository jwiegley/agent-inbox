"""The one sanitizer (C0.4; design §13.7, SEC-10, SEC-11).

`sanitize` makes a string safe to store, serve and type: LF line endings, none of the control, bidirectional and
zero-width code points that C0.4 lists, no lone surrogate, and no credential in the clear. The display digest (C5) is
taken over its output and the app shows that output as it stands, so everything that carries a session's words, or
John's, goes through it once, at ingestion. `strip_ansi` comes first for a pane's text, which has escape sequences,
and `outbound` is `sanitize` for the text John types, with its length checked.
"""
import re

from agent_inbox.vocab import GatewayError

# C0.4's forbidden code points as the contracts print them, as (first, last) pairs. TAB and LF are the only controls
# kept. CR is in the set as well, but `sanitize` makes it an LF before it removes anything.
_FORBIDDEN = ((0x0000, 0x0008), (0x000B, 0x001F), (0x007F, 0x009F), (0x061C, 0x061C), (0x200B, 0x200F),
              (0x202A, 0x202E), (0x2060, 0x2060), (0x2066, 0x2069), (0xFEFF, 0xFEFF))
# str.translate's table: each forbidden code point goes, and each surrogate, which a Python string can hold and UTF-8
# cannot encode, becomes U+FFFD.
_CLEAN = {code: None for first, last in _FORBIDDEN for code in range(first, last + 1)}
_CLEAN.update({code: "\N{REPLACEMENT CHARACTER}" for code in range(0xD800, 0xE000)})

# C0.4's mask: a value of 16 or more code points keeps its first and last four, any value keeps its length.
_MASK_ENDS_FROM = 16
_VALUE = r"""([^\s"'⟨]{8,})"""  # what the Bearer rule and the key-word rule take as a value

# The credential rules, applied in this order, and after them the URL rule (`_URL_PASSWORD`). Each pattern has one
# group, the value that is masked; what the pattern matches around the group stays. No value class admits "⟨", which
# opens every mask, so a second pass finds no value in a mask: a mask's four-character head is under the eight that
# `_VALUE` needs, and the URL rule, which has no minimum, refuses the head itself. A mask's four-character tail is
# another matter, since it can make a value of its own with the text that follows it.
_CREDENTIALS = tuple(re.compile(pattern) for pattern in (
    # a private-key block, from its BEGIN line to its END line
    r"(-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?s:.*?)-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----)",
    # Anthropic and OpenAI keys, GitHub tokens, Slack tokens, AWS access key ids and Google API keys
    r"(sk-ant-[A-Za-z0-9_-]{20,})",
    r"(sk-(?:proj-)?[A-Za-z0-9_-]{20,})",
    r"(gh[pousr]_[A-Za-z0-9]{36,})",
    r"(github_pat_[A-Za-z0-9_]{22,})",
    r"(xox[abprs]-[A-Za-z0-9-]{10,})",
    r"((?:AKIA|ASIA)[0-9A-Z]{16})",
    r"(AIza[0-9A-Za-z_-]{35})",
    # a JSON web token, then a Discord token
    r"(eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})",
    r"([MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,})",
    # the value after Bearer, and after a key word and its : or =
    r"Bearer " + _VALUE,
    r"""(?i)\b(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)\s*[:=]\s*"?"""
    + _VALUE,
))
# The last rule: the password of scheme://user:password@host. It may hold ":", "@", "?" and "#", which people leave raw
# in a hand-written URL, so the run it reads goes to the last "@" before the next "/", white space or quote, whatever it
# holds: the longest reading, which covers all of a password (the shortest would stop at its first "@"). Where more than
# a host name comes after the run's first "@" (a "?" or "#" and a query or fragment, as in https://u:pw@host?a=b@c, or
# any other character that a host name cannot hold), the run can take in more than the password: the host and the
# start of what follows it, and `_mask_url_password` masks the two sides of that "@" apart, or all of the run with no
# ends when it begins with that "@". The lookahead, whose class is the password's, is for a second pass: the four
# characters that a mask keeps at its start, and then its "⟨", are not a password, even when an "@" among the four
# would end a short one there.
_URL_PASSWORD = re.compile(r"""://[^\s/:@"'⟨]*:(?![^\s/"'⟨]{4}⟨)([^\s/"'⟨]+)@""")
_HOST_NAME = re.compile(r"[A-Za-z0-9._-]*")  # what can stand between a run's first "@" and the "@" that ends the run

# What `strip_ansi` removes: a CSI sequence (colours, the cursor, erasing), an OSC sequence (a title, a hyperlink),
# and a two-character escape, ESC and one final character other than "[", which opens a CSI.
_ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[0-Z\\-~]")


def _label(value: str) -> str:
    """The mask without its ends: the length of `value` and nothing of it."""
    return f"⟨masked {len(value)}⟩"


def _mask(value: str) -> str:
    label = _label(value)
    return value[:4] + label + value[-4:] if len(value) >= _MASK_ENDS_FROM else label


def _replace_group(match: re.Match[str], replacement: str) -> str:
    """The text `match` covers with its one group replaced."""
    first = match.start()
    start, end = match.span(1)
    whole = match.group()
    return whole[:start - first] + replacement + whole[end - first:]


def _mask_group(match: re.Match[str]) -> str:
    return _replace_group(match, _mask(match.group(1)))


def _mask_url_password(match: re.Match[str]) -> str:
    """The URL rule's replacement. The run it read is masked as one value, unless more than a host name comes after
    its first "@". Then the run can be a short password, the "@" that ends it, the host and the start of what follows
    the host (a query, a fragment, an address glued on with a comma), and a mask of all of it would show the first
    four characters of the run: the password's own. So where something comes before that "@", the run is split there:
    what comes before is masked as the value it is, and what comes after, which can be the rest of a password that
    holds an "@", is masked whole, with no ends. A run that begins with that "@", as a password may, has nothing to
    split off, and all of it is masked whole, with no ends."""
    run = match.group(1)
    password, _, after = run.partition("@")
    if _HOST_NAME.fullmatch(after):  # no "@" in the run, or no more than a host name after the first
        return _replace_group(match, _mask(run))
    if password:
        return _replace_group(match, _mask(password) + "@" + _label(after))
    return _replace_group(match, _label(run))


def mask_credentials(text: str) -> str:
    """`text` with each credential in it masked: its start and end kept when it is long enough, its length always
    (C0.4). It masks and does nothing else; `sanitize` cleans the text first so that no invisible character can
    break a credential in two."""
    for rule in _CREDENTIALS:
        text = rule.sub(_mask_group, text)
    return _URL_PASSWORD.sub(_mask_url_password, text)


def strip_ansi(text: str) -> str:
    """`text` without its ANSI escape sequences. An ESC that begins nothing complete stays, for `sanitize` to drop."""
    return _ANSI.sub("", text)


def sanitize(text: str) -> str:
    """C0.4's text: CRLF and CR made LF, the forbidden code points removed, each lone surrogate replaced by U+FFFD,
    then the credentials masked. A second pass changes nothing, unless a mask's tail has made a new value with the text
    after it (see `_CREDENTIALS`): two credentials with nothing between them, or a value that ends in a key word."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return mask_credentials(text.translate(_CLEAN))


def outbound(text: str, limit: int = 4000) -> str:
    """The sanitized text that John typed, ready to send to a session, kept as it is otherwise: whitespace included.
    Nothing but whitespace left is `empty_text`, and more than `limit` code points `text_too_long` (CC-24); the
    count is of the sanitized text."""
    clean = sanitize(text)
    if not clean.strip():
        raise GatewayError("empty_text")
    if len(clean) > limit:
        raise GatewayError("text_too_long")
    return clean


def looks_like_command(text: str) -> bool:
    """True when the first non-blank character of `text` is `!` or `/`: a Claude composer takes the line as a shell
    command or a slash command (§7.4). Ask it of what `outbound` returned, which is what the composer would receive."""
    return text.lstrip().startswith(("!", "/"))
