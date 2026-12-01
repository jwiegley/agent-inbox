"""The one sanitizer (C0.4; design §13.7, SEC-10, SEC-11).

`sanitize` makes a string safe to store, serve and type: LF line endings, none of the code points that C0.4 forbids
(every control but TAB and LF, and every format character, the bidirectional and zero-width ones and the Tags among
them), no lone surrogate, and no credential in the clear. The display digest (C5) is
taken over its output and the app shows that output as it stands, so everything that carries a session's words, or
John's, goes through it once, at ingestion. `strip_ansi` comes first for a pane's text, which has escape sequences,
and `outbound` is `sanitize` for the text John types, with its length checked.
"""
import re
import unicodedata

from agent_inbox.vocab import REPLY_MOST, GatewayError

# C0.4's forbidden code points as the contracts print them, as (first, last) pairs: every control but TAB and LF, the
# only two kept; every code point of the general category Cf (format) in Unicode 16.0, the bidirectional controls, the
# zero-width characters, the soft hyphen, the invisible operators U+2061 to U+2064 and the Tags among them; and the
# whole Tags block, its unassigned code points included (the coordinator's ruling on the whole-branch review's
# triage). CR is in the set as well, but `sanitize` makes it an LF before it removes anything.
_FORBIDDEN = ((0x0000, 0x0008), (0x000B, 0x001F), (0x007F, 0x009F), (0x00AD, 0x00AD), (0x0600, 0x0605),
              (0x061C, 0x061C), (0x06DD, 0x06DD), (0x070F, 0x070F), (0x0890, 0x0891), (0x08E2, 0x08E2),
              (0x180E, 0x180E), (0x200B, 0x200F), (0x202A, 0x202E), (0x2060, 0x2064), (0x2066, 0x206F),
              (0xFEFF, 0xFEFF), (0xFFF9, 0xFFFB), (0x110BD, 0x110BD), (0x110CD, 0x110CD), (0x13430, 0x1343F),
              (0x1BCA0, 0x1BCA3), (0x1D173, 0x1D17A), (0xE0000, 0xE007F))
# str.translate's table: each forbidden code point goes, and each surrogate, which a Python string can hold and UTF-8
# cannot encode, becomes U+FFFD.
_CLEAN = {code: None for first, last in _FORBIDDEN for code in range(first, last + 1)}
_CLEAN.update({code: "\N{REPLACEMENT CHARACTER}" for code in range(0xD800, 0xE000)})

# C0.4's mask: a value of 16 or more code points keeps its first and last four, any value keeps its length.
_MASK_ENDS_FROM = 16
_VALUE = r"""([^\s"'⟨]{8,})"""  # what the Bearer rule and the key-word rule take as a value
# A credential's shape, which a value after "token", a colon and white space with no quote must have as well, since the
# word also opens prose there: 20 or more code points, or a digit, ".", "_" or "-" among them; "Which token:
# production" has neither.
_SHAPED = r"""(?=[^\s"'⟨]*[\d._-]|[^\s"'⟨]{20})"""
# The shape the value after Bearer must have, since Bearer opens prose as well: a digit anywhere; a ".", "_" or "-"
# with more of the value after it, save a hyphen between two letters, which joins the words of one; or 20 or more code
# points. A sentence's closing period has nothing after it, so "The API uses Bearer authentication." and "Bearer
# token-based auth" have none of these.
_IN_VALUE = r"""[^\s"'⟨]"""  # a character that `_VALUE` takes
_LETTER = r"[^\W\d_]"  # a letter, of any script
_BEARER_SHAPED = (rf"(?={_IN_VALUE}*(?:\d|[._]{_IN_VALUE}|-(?!{_LETTER}){_IN_VALUE}|(?<!{_LETTER})-{_IN_VALUE})"
                  rf"|{_IN_VALUE}{{20}})")

# The credential rules, applied in this order: a private-key block (`_mask_key_blocks`), the lines of a key shown only
# in part (`_mask_key_lines`), the rules of `_CREDENTIALS`, the flags of a program's command line (`_COMMAND_FLAGS`)
# and last the URL rule (`_URL_PASSWORD`). Each pattern has one group, the value that is masked; what the pattern
# matches around the group stays. No value class admits "⟨", which opens every mask, so a second pass finds no value in
# a mask: a mask's four-character head is under the eight that `_VALUE` needs, and the rules with no minimum, the URL
# rule and the flags of a command line (`--password`, curl's and mysql's), refuse the head itself (`_NOT_A_HEAD`); the
# Authorization rule's reading with no scheme refuses a scheme's word that a mask follows, a scheme that a first pass
# read (`_NO_MASK_AFTER`). A mask's four-character tail is another matter, since it can make a value of its own with the
# text that follows it.
# A mask's head, the four characters that a value of 16 or more keeps at its start and then its "⟨", which a rule with
# no minimum takes for no value of its own (the residual round's ruling on the final fix wave's re-review); the shape
# of a scheme's word, letters and hyphens, a part ending in digits as well (Basic, Bearer, AWS4-HMAC-SHA256,
# SCRAM-SHA-256), which the Authorization rule alone reads as a scheme, any other word after the colon being the value;
# and, for the rule's reading with no scheme, a scheme's word that white space and then a mask, or a mask's head,
# follow: the scheme that a first pass read, its value masked, which a second pass must not take for the value. A word
# of another shape before a mask is the header's value, masked on the first pass, though another credential masked
# before it follows it on the line (the R2 round's ruling on the re-review of slice R); one too short to be a value
# itself, under 8 characters, is still read as a scheme whatever its shape (`v1.0`, `my_auth`, `a1b2`), so that the
# value after it is masked (the coordinator's adjudication of the R2 round's re-review).
_NOT_A_HEAD = r"""(?![^\s"'⟨]{4}⟨)"""
_SCHEME = r"[A-Za-z]+\d*(?:-[A-Za-z]*\d*)*"
_NO_MASK_AFTER = r"""(?!""" + _SCHEME + r"""[ \t]+[^\s"'⟨]{0,4}⟨)"""
_KEY_LABEL = r"[A-Z ]*PRIVATE KEY(?: BLOCK)?"  # PRIVATE KEY, RSA PRIVATE KEY, ..., PGP PRIVATE KEY BLOCK
_KEY_BEGIN = re.compile(r"-----BEGIN " + _KEY_LABEL + r"-----")  # a block's first marker, wherever it stands
_KEY_END = re.compile(r"-----END " + _KEY_LABEL + r"-----")  # and its last
_CREDENTIALS = tuple(re.compile(pattern) for pattern in (
    # Anthropic and OpenAI keys, which begin a word, GitHub tokens, Slack tokens, AWS access key ids and Google API keys
    r"(?<![A-Za-z0-9-])(sk-ant-[A-Za-z0-9_-]{20,})",
    r"(?<![A-Za-z0-9-])(sk-(?:proj-)?[A-Za-z0-9_-]{20,})",
    r"(gh[pousr]_[A-Za-z0-9]{36,})",
    r"(github_pat_[A-Za-z0-9_]{22,})",
    r"(xox[abprs]-[A-Za-z0-9-]{10,})",
    r"((?:AKIA|ASIA)[0-9A-Z]{16})",
    r"(AIza[0-9A-Za-z_-]{35})",
    # Stripe's live secret and restricted keys, npm's, GitLab's and Hugging Face's tokens, each beginning a word
    r"(?<![A-Za-z0-9_])((?:sk|rk)_live_[A-Za-z0-9]{10,})",
    r"(?<![A-Za-z0-9_])(npm_[A-Za-z0-9]{36,})",
    r"(?<![A-Za-z0-9_-])(glpat-[A-Za-z0-9_-]{20,})",
    r"(?<![A-Za-z0-9_])(hf_[A-Za-z0-9]{30,})",
    # an age secret key, the form age and sops keep one in: its prefix and the run of Bech32 characters after it, in
    # either of Bech32's cases (age-keygen writes capitals), masked whole as one value. A whole key's run is 58, the
    # key's 52 and a checksum of 6, but a pane can cut a key off at its edge, and its first 52 are all of the key, so
    # a run is masked however short it is. A run stops before "AGE-", which begins the next key and the mask of one: a
    # key right after it is masked as a value of its own, and a second pass leaves that mask as it is.
    r"(?ai)(AGE-SECRET-KEY-1(?:(?!AGE-)[02-9ac-hj-np-z])+)",
    # a JSON web token, which begins a word, so that a run of "eyJ" is tried from its start alone; then a Discord token
    r"(?<![\w-])(eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})",
    r"([MN][A-Za-z\d]{23,25}\.[\w-]{6}\.[\w-]{27,})",
    # the value after Bearer; then an Authorization header's, in any case and of any scheme (Basic, Bearer, Token and
    # the rest), after its colon and the scheme's word, which a header holds rather than prose
    r"Bearer " + _BEARER_SHAPED + _VALUE,
    r"""(?i)(?<![A-Za-z0-9])authorization["']?[ \t]*:[ \t]*["']?(?:(?:""" + _SCHEME + r"""|(?=[^\s"'⟨]{1,7}[ \t])[a-z][a-z0-9._-]*)[ \t]+|""" + _NO_MASK_AFTER
    + ")" + _VALUE,
    # the value after a key word, a quote that may close the key word, and its : or =; the value may stand in quotes,
    # double or single. Most key words have no letter or digit before them (as in DB_PASSWORD=); password, passwd and
    # secret may have one (PGPASSWORD=, mypassword:), since the : or = that follows them makes them no word of prose.
    # The camelCase keys are key words too: access, refresh, auth, id or session and token, and secret and key.
    r"""(?i)(?:(?<![A-Za-z0-9])(?:pwd|api[_-]?key|access[_-]?key|client[_-]?secret|"""
    r"""(?:access|refresh|auth|id|session)[_-]?token|secret[_-]?key)|password|passwd|secret)"""
    r"""["']?[ \t]*[:=]\s*["']?""" + _VALUE,
    # the flag that names a password on a command line, `--password` with its = or a space, the value however short;
    # one that a space leaves before another flag is no value (`mysql --password -h db` asks for it)
    r"""(?<![\w-])--password(?:[ \t]*=[ \t]*["']?|[ \t]+["']?(?!-))""" + _NOT_A_HEAD + r"""([^\s"'⟨]+)""",
    # the key word "token" in the same forms; it is a word of prose as well ("Which token: production", "unexpected
    # token: identifier"), so after its colon and white space a value with no quote needs a credential's shape
    r"""(?i)(?<![A-Za-z0-9])token["']?[ \t]*(?:=\s*["']?|:\s*["']|:|:\s+""" + _SHAPED + ")" + _VALUE,
))

# The flags that name a password on the command line of one program, read only on a line that names the program,
# since the same flags mean other things elsewhere (`docker run -u 1000:1000`, `gcc -pedantic`): curl's `-u` and
# `--user`, `user:password`, its password masked however short; and mysql's `-p`, its password glued to the flag, since
# a space would make the word after it the name of a database. The value classes refuse "⟨", as `_VALUE` does, and the
# values, which have no minimum, a mask's head (`_NOT_A_HEAD`).
_COMMAND_FLAGS = (
    ("curl", re.compile(r"""(?<!\S)(?:-u|--user)(?:[ \t]*|=)["']?[^\s:"'⟨]*:""" + _NOT_A_HEAD + r"""([^\s"'⟨]+)""")),
    ("mysql", re.compile(r"""(?<!\S)-p["']?""" + _NOT_A_HEAD + r"""([^\s"'⟨]+)""")),
)

# What `_mask_key_lines` reads once every whole block is masked: a line that ends with a BEGIN or END marker, which has
# lost its partner, and a line that holds base64 and nothing else but blanks at either end. A line next to a lone
# marker is a key's when it has 40 or more base64 characters. An armor's own lines (RFC 4880, section 6.2, and an
# encrypted PEM key's RFC 1421 head) are read too: a header line, Name: value, as Version: or Proc-Type:, and the
# checksum line of a PGP key, = and the four base64 characters of a CRC-24.
_KEY_MARKER = re.compile(r"-----(BEGIN|END) " + _KEY_LABEL + r"-----[ \t]*$", re.MULTILINE)
_KEY_LINE = re.compile(r"[ \t]*([A-Za-z0-9+/=]+)[ \t]*")
_KEY_LINE_FROM = 40
_ARMOR_HEADER = re.compile(r"[ \t]*[A-Za-z][A-Za-z0-9-]*:(?:[ \t].*)?")
_ARMOR_CHECKSUM = re.compile(r"=[A-Za-z0-9+/]{4}")  # what a checksum line's base64 is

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

# What `strip_ansi` removes: a CSI sequence (colours, the cursor, erasing), an OSC sequence (a title, a hyperlink), an
# nF escape, ESC, one or more intermediates from 0x20 to 0x2F and a final byte (ESC ( B, which `tput sgr0` writes, or
# ESC % G), and a two-character escape, ESC and one final character other than "[", which opens a CSI.
_ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[ -/]+[0-~]|\x1b[0-Z\\-~]")

# A review's text (`sanitize_visibly`): each code point that `sanitize` removes shown in its place as ⟨U+XXXX⟩, whose
# "⟨" no value class admits, and each lone surrogate made U+FFFD, as `sanitize` makes it; and the pattern that finds
# such an escape again.
_VISIBLE = {**{code: f"⟨U+{code:04X}⟩" for first, last in _FORBIDDEN for code in range(first, last + 1)},
            **{code: "\N{REPLACEMENT CHARACTER}" for code in range(0xD800, 0xE000)}}
_ESCAPED = re.compile(r"⟨U\+[0-9A-F]{4,6}⟩")

# The most code points of a text as typed that `outbound` sanitizes: four times the 4,000 it may send, room for the
# invisible characters that sanitizing removes and the long values that masking shortens.
_RAW_LIMIT = 16000
_SPACES = re.compile(" {2,}")  # a run of spaces, which `one_line` makes one
# The texts that draw exactly as their field does when it is empty, by the router's op (C8.8; the copy's
# `discord_qna.reads_as_empty`): a menu's "Type something." row shows its placeholder, and a permission dialog's No row
# its placeholder's words after "No, ", with ` (esc)` or without. The router refuses such a body as `bad_request`,
# since it could never verify the draft, so the calls refuse it first (`reads_as_empty`).
_PLACEHOLDERS: dict[str, tuple[str, ...]] = {
    "text": ("Type something.",),
    "no-then-chat": ("and tell Claude what to do differently", "and tell Claude what to do differently (esc)"),
}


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


def _mask_key_blocks(text: str) -> str:
    """`text` with each private-key block masked whole, from its BEGIN marker to the first END marker after it,
    whatever lies between, as a value with its ends (`_mask`). The pairs are found in one pass, in linear time: a block
    ends at the first END after its BEGIN, the next block's BEGIN is looked for after that END, and the first BEGIN with
    no END after it ends the pass, since no BEGIN after it has one either (an END after a later BEGIN is after this one
    too). This is how a lazy body from BEGIN to END pairs the markers, whose second pass leaves its first as it was,
    without its cost, which grew with the square of a text of BEGIN markers with no END (the whole-branch review's
    finding on sanitize.py:45, ruled with its verifier's amended fix)."""
    kept, at = [], 0
    while (begin := _KEY_BEGIN.search(text, at)) is not None:
        end = _KEY_END.search(text, begin.end())
        if end is None:
            break
        kept += [text[at:begin.start()], _mask(text[begin.start():end.end()])]
        at = end.end()
    return "".join(kept) + text[at:] if kept else text


def _mask_key_lines(text: str) -> str:
    """`text` with the lines of a private key that it shows only in part masked, line by line and with no ends, since
    every character of them is the key's own. A pane is one screen: it can show a key's BEGIN line and its first lines,
    or its last lines and its END line. The lines masked are those of 40 or more base64 characters next to a BEGIN
    line with no END line after it, or an END line with no BEGIN line before it (`_mask_key_blocks` has masked every
    whole block by then). An armor puts its header lines and then one blank line below a BEGIN line, and those are
    passed over to reach the key's lines; the walk over them stops at a header line that is a BEGIN line too, which
    walks on from there itself, so that a text of such lines is read in linear time and masks what it did. Above an END
    line come a PGP key's checksum line, when it has one, and above that the key's last line, however short, since it
    holds only what is left of the key: both are masked with the lines above them when a line of 40 or more is above
    them."""
    if not _KEY_MARKER.search(text):
        return text
    lines = text.split("\n")
    bodies = [_KEY_LINE.fullmatch(line) for line in lines]
    markers = [_KEY_MARKER.search(line) for line in lines]  # `hide` rewrites only a key's lines, which hold none

    def base64_of(index: int) -> str:
        """The base64 that line `index` holds: "" for a line of anything else, and past either end."""
        body = bodies[index] if 0 <= index < len(lines) else None
        return body.group(1) if body else ""

    def hide(index: int) -> None:
        lines[index] = _replace_group(bodies[index], _label(bodies[index].group(1)))

    def begins(index: int) -> bool:
        return markers[index] is not None and markers[index].group(1) == "BEGIN"

    # `hide` rewrites lines this loop has still to read, below a BEGIN line; a hidden line holds no marker.
    for at, marker in enumerate(markers):
        if marker is None:
            continue
        if marker.group(1) == "BEGIN":
            step, index = 1, at + 1
            while index < len(lines) and _ARMOR_HEADER.fullmatch(lines[index]) and not begins(index):
                index += 1
            if index < len(lines) and not lines[index].strip(" \t"):
                index += 1
        else:
            step, index = -1, at - 1
            tail = []  # the checksum line and the key's last line, whichever of the two are there
            if _ARMOR_CHECKSUM.fullmatch(base64_of(index)):
                tail.append(index)
                index -= 1
            if 0 < len(base64_of(index)) < _KEY_LINE_FROM:
                tail.append(index)
                index -= 1
            if len(base64_of(index)) >= _KEY_LINE_FROM:
                for short in tail:
                    hide(short)
        while len(base64_of(index)) >= _KEY_LINE_FROM:
            hide(index)
            index += step
    return "\n".join(lines)


def _mask_command_flags(text: str) -> str:
    """`text` with the password of each of `_COMMAND_FLAGS` masked, on each line that names the flag's program."""
    if not any(program in text for program, _ in _COMMAND_FLAGS):
        return text
    lines = text.split("\n")
    for program, flag in _COMMAND_FLAGS:
        lines = [flag.sub(_mask_group, line) if program in line else line for line in lines]
    return "\n".join(lines)


def mask_credentials(text: str) -> str:
    """`text` with each credential in it masked: its length kept always, and its start and end when it is long enough
    (C0.4), save the lines of a key shown in part, which keep neither. It masks and does nothing else; `sanitize`
    cleans the text first, so that no invisible character can break a credential in two, and ends every line with an
    LF. The lines of a key shown in part are read between LFs only, so a direct call that passes CRLF lines leaves
    them as they are."""
    text = _mask_key_lines(_mask_key_blocks(text))
    for rule in _CREDENTIALS:
        text = rule.sub(_mask_group, text)
    return _URL_PASSWORD.sub(_mask_url_password, _mask_command_flags(text))


def strip_ansi(text: str) -> str:
    """`text` without its ANSI escape sequences. An ESC that begins nothing complete stays, for `sanitize` to drop."""
    return _ANSI.sub("", text)


def sanitize(text: str) -> str:
    """C0.4's text: CRLF and CR made LF, the forbidden code points removed, each lone surrogate replaced by U+FFFD,
    then the credentials masked. A second pass changes nothing, unless a mask's tail has made a new value with the text
    after it (see `_CREDENTIALS`): two credentials with nothing between them, or a value that ends in a key word."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return mask_credentials(text.translate(_CLEAN))


# The most characters of the name that `pair --name` gives a browser (C6.1), counted as it is kept: the name rides
# in the roster of every sync
WEB_NAME_MOST = 64


def pairing_name(text: str) -> str:
    """The name that `agent-inbox pair --name` keeps of `text` for a browser (C6.1, C6.2): what `sanitize` leaves of
    it, each run of white space one space and none at either end. It is what the code's row holds, and the roster
    after it, the pairing's own second pass of `sanitize` changing nothing of a name that this one left whole; and
    it is what gateway.toml's `ha_iphone` is held to where it names the phone by its pairing's name (C7.6;
    `config`), so that the key can name every browser that `pair` can make and no other text."""
    return " ".join(sanitize(text).split())


def cut(text: str, most: int) -> str:
    """`text` held to `most` characters (CC-24's caps on a line): as it stands when it has no more, else its first
    `most - 1` and `…`. Cut what `sanitize` returned, so that a mask is counted as it is shown."""
    return text if len(text) <= most else text[:most - 1] + "…"


def joined_line(text: str, most: int) -> str:
    """`text` as one line of at most `most` characters, for a task and a `substate_detail` (CC-24; C11.9): sanitized;
    each run of white space made one space, its ends trimmed; sanitized again; and then cut (`cut`). The second pass
    is for a credential whose key word and value stood on two lines, or either side of any white space but a space
    or a tab, which is a credential only once they stand on one line (SEC-11; the ruling on Task 2 of the
    dashboard). The first stands, for what is read across lines as it was written."""
    return cut(sanitize(" ".join(sanitize(text).split())), most)


def cut_bytes(text: str, most: int) -> tuple[str, bool]:
    """`text` held to `most` bytes of UTF-8 (CC-24's caps on a long text), and whether it was cut: as it stands when
    it has no more, else up to and including the last LF within its first `most` bytes, or, with no LF there, the
    whole characters within them. A lone surrogate, which only a text `sanitize` has not seen can hold, counts as the
    three bytes of the U+FFFD that `sanitize` makes of it."""
    raw = text.encode("utf-8", "surrogatepass")
    if len(raw) <= most:
        return text, False
    end = raw.rfind(b"\n", 0, most) + 1  # past the last line end within them; 0 with none
    if not end:
        end = most
        while end and raw[end] & 0xC0 == 0x80:  # the next byte continues a character: back to where that one begins
            end -= 1
    return raw[:end].decode("utf-8", "surrogatepass"), True


def sanitize_visibly(text: str) -> str:
    """`sanitize`'s text for a review that John approves, a diff (C3.2): LF line endings, each lone surrogate U+FFFD and
    every credential masked, as there, but each code point that `sanitize` removes shown in its place as ⟨U+XXXX⟩, so
    that a change made only of such a code point is no pair of identical lines (the coordinator's ruling on the
    whole-branch review's triage). An escape can split a credential that `sanitize`, which removes the code point
    before it masks, would mask whole, or keep a key word from its value; so the text shown, its escapes taken out,
    must be `sanitize`'s own, mask for mask, and when it is not, the text is `sanitize`'s own, each such code point
    removed. Every escape is visible text, so the result holds none of C0.4's forbidden code points either way."""
    plain = sanitize(text)
    shown = mask_credentials(text.replace("\r\n", "\n").replace("\r", "\n").translate(_VISIBLE))
    return shown if _ESCAPED.sub("", shown) == plain else plain


def outbound(text: str, limit: int = 4000) -> str:
    """The sanitized text that John typed, ready to send to a session, kept as it is otherwise: whitespace included.
    Nothing but whitespace left is `empty_text`, and more than `limit` code points `text_too_long` (CC-24); the
    count is of the sanitized text. A text of more than `_RAW_LIMIT` code points as typed is `text_too_long` before
    it is sanitized, whatever sanitizing would have left of it, so that a long text costs nothing to refuse. Either
    refusal names `limit` as its `n`, the limit John is held to (the coordinator's ruling on Task 31)."""
    if len(text) > _RAW_LIMIT:
        raise GatewayError("text_too_long", n=limit)
    clean = sanitize(text)
    if not clean.strip():
        raise GatewayError("empty_text")
    if len(clean) > limit:
        raise GatewayError("text_too_long", n=limit)
    return clean


def one_line(text: str, limit: int = REPLY_MOST) -> str:
    """The one line of a Reply or of a No, then chat's text, as the router types it (CC-50, C3.3, C8.8), in C3.3's
    order: `outbound`'s `empty_text` and `text_too_long`, `limit` its `n`; then `one_line` when the text as John sent
    it, read before the sanitizer turned CR into LF or removed VT, ESC and the rest of `_FORBIDDEN`'s controls, holds a
    line break or a tab: LF, CR, TAB, U+2028, U+2029 or any other character of Unicode category Cc. A CR typed into a
    menu's field would be Enter. The sanitized line is returned with its ends trimmed and each run of spaces made one,
    since the router refuses a body with a space at either end or two in a row (the coordinator's ruling on the text
    of a Reply and of a No, then chat), so that what is held, shown and typed is the text as sent."""
    clean = outbound(text, limit)
    if any(char in "\u2028\u2029" or unicodedata.category(char) == "Cc" for char in text):
        raise GatewayError("one_line")
    return _SPACES.sub(" ", clean.strip())


NATIVE_TEXT_MOST = 500  # the most characters of a typed answer to a session's own question (C8.19, C3.3)


def exact_line(text: str, limit: int = NATIVE_TEXT_MOST) -> str:
    """The one line of a typed answer that the gateway itself types into a session's own question (C8.19): `text`
    as John wrote it, its ends trimmed and each run of spaces made one, and nothing else changed. `one_line`'s
    refusals first, in its order (`empty_text`, `text_too_long` with `limit`, `one_line`). Then, since an answer
    is typed as it was written or not at all: `unseen_text` where the sanitizer would take a code point out of
    it, one that no screen shows, and `secret_text` where it would mask a credential in it. What is returned is
    therefore the text itself, which the sanitizer leaves whole."""
    line = one_line(text, limit)
    plain = _SPACES.sub(" ", text.strip())
    if plain.translate(_CLEAN) != plain:
        raise GatewayError("unseen_text")
    if line != plain:
        raise GatewayError("secret_text")
    return line


def reads_as_empty(op: str, line: str) -> bool:
    """Whether `line`, a Reply's (`op` `text`) or a No, then chat's (`no-then-chat`) as `one_line` returned it, is
    exactly its field's own placeholder (`_PLACEHOLDERS`): typed there, the draft could not be told from an empty
    field, and the router would refuse it as `bad_request` (C8.8), so the call refuses it, `placeholder_text`
    (C3.3)."""
    return line in _PLACEHOLDERS[op]


def looks_like_command(text: str) -> bool:
    """True when the first non-blank character of `text` is `!` or `/`: a composer, Claude's, Codex's or Pi's, takes
    the line as a shell command or a slash command (§7.4). Ask it of what `outbound` returned, which is what the
    composer would receive."""
    return text.lstrip().startswith(("!", "/"))
