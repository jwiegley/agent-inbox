"""Secret-looking signs in a turn's text: what keeps a turn from ever being sent to a model (the contracts' C1.8,
rule 11, "Work text never goes to the model"; the review of 8c4abc88, finding 3).

The gateway's sanitizer (`sanitize`) does not make a text safe to send: a credential that it masks keeps its first
and last four characters and its length, and it knows fewer shapes than the director's detector does. So a turn is
sent to the model only when `withheld` finds nothing in it: no mask of the sanitizer's, and none of the shapes and
markers that the director's own reader of turns withholds on. A turn that is withheld is never sent, and the
fixed rule decides for it (`asksmodel`).

WHERE THE DETECTOR CAME FROM. Everything between the two rules below is the director's code, carried over from
`director/command_judge.py` of the conductor's repository at commit 0e68b829212d411b3432ed340b193a743001631a (the
file last changed in b34467578aafe3bb36cb8d36203642e6022ac4ba, 2026-11-13), read from git and not from the working
tree. It is the rule set that the director's `turn_reader.py` uses for turns (`_shapes_and_markers`: John's word of
2026-11-11): the word shapes, the tool password flags, the known token prefixes with crypt hashes and a Basic
credential, and armor. The two rule classes that the director turns off for turns are not carried: the name rules
(`_name_spans`: a flag, a setting or a bare word whose name says secret, a command or file word) and opaque runs
(`_opaque`), which withheld 37 of 43 real turns there. The stated cost is the director's own: a bare opaque token
with no known prefix, or a NAME=value whose name says secret, is not found by this, and for those the sanitizer's
mask is the sign.

The code is as the director's is, but for three things, none of which changes what it finds for a turn:
`_word_spans` has lost its loop over opaque runs and the git words that only that loop read; `_found` no longer
calls `_name_spans`; and the box-drawing character U+2502 is written as an escape, this file being ASCII. `_Text`
is carried whole, with the lookups that only the name rules used. When the director's detector changes, this
copy does not follow by itself: carry the change over, and move the commit named above.
"""
import bisect
import re
import unicodedata

# ---- the director's detector, shapes and markers: carried over, see above ----

_WORD = re.compile(r"\S+")
_SPACE = re.compile(r"\s")
_ROW_EDGE = re.compile(r"[ \t\u2502]*")
_DASH_WORD = re.compile(r"(?<=[ \t])-\S*")
# What makes a row more than one plain command: a secret can then stand anywhere on it (echoed into a pipe, fed
# by a here-string, set for a later command), so a name's sign there takes the whole row.
_JOINED = re.compile(r"[|<>;`]|&&|\$\(")
# A value that is built or opened on its row (a format, a substitution, a bracket), or holds an escape (an
# escaped space goes on past it), is somewhere on the row.
_BUILT = re.compile(r"%|\$\(|<\(|`|[\[{(]|\\")
# host:port:... with a port of digits or "*" (PATH's second field is a directory).
_PGPASS = re.compile(r"[^:]*:(?:[0-9]+|\*):")
_TOKEN_TAIL = re.compile(r"[A-Za-z0-9_.=+/$-]*")
_PREFIXED = re.compile(
    r"(?<![A-Za-z0-9])(?:sk-|sk_live_|sk_test_|rk_live_|rk_test_|pk_live_|gh[pousr]_|github_pat_|glpat-|glrt-|gldt-|"
    r"glsa_|glc_|xox[a-z]-|xapp-|npm_|pypi-|hf_|dop_v1_|doo_v1_|dor_v1_|shpat_|shpss_|shpca_|shppa_|dckr_pat_|"
    r"tskey-|lin_api_|sntrys_|figd_|r8_|gsk_|xai-|nvapi-|pplx-|tvly-|ntn_|whsec_|pscale_|sq0atp-|sq0csp-|hvs\.|"
    r"hvb\.|ya29\.|SG\.|eyJ|AIza|ATATT|EAA[A-Z]|AGE-SECRET-KEY-|age1)[A-Za-z0-9_-]{4}"
    r"|(?<![A-Za-z0-9])(?:AKIA|ASIA|AIDA|AROA|ANPA|AGPA)[A-Z0-9]{4}"
    r"|\$(?:1|2[abxy]?|5|6|y|apr1|argon2[a-z]*|scrypt)\$[./A-Za-z0-9$=,-]{8}"
    r"|(?<![A-Za-z])Basic[ \t]+[A-Za-z0-9+/=_-]{8}")
_ARMOR = ("-----BEGIN", "-----END", "PRIVATE KEY")


def _tool(names: str):
    return re.compile(r"(?<![A-Za-z0-9_.-])(?:" + names + r")(?:\.exe)?(?=[ \t'\"]|$)", re.M)


def _starts(*prefixes: str):
    return lambda word: word.startswith(prefixes)


def _letter(letters: str):
    """A short option cluster holding one of letters: -S, -kS, -bBC."""
    return lambda word: not word.startswith("--") and any(letter in word.partition("=")[0] for letter in letters)


def _user(word: str) -> bool:
    return word.startswith(("-u", "-U", "--proxy-user")) or word == "--user" or word.startswith("--user=")


# Tool password forms with no secret-saying name: after the tool's word, anywhere later in the dialog, each such
# flag is a sign with its whole row (the value glued, spaced or quoted, echoed ahead of the tool or fed after it).
_TOOL_FLAGS = [
    (_tool(r"mysql|mysqlsh|mysqldump|mysqladmin|mysqlimport|mysqlcheck|mysqlshow|mysqlslap|mariadb|mariadb-dump|mycli"),
     _starts("-p")),
    (_tool(r"curl|wget|aria2c|lftp"), lambda word: _user(word) or word.startswith(("-b", "-E"))),
    (_tool(r"http|https|xh"), lambda word: _user(word) or word.startswith("-a")),
    (_tool(r"redis-cli|valkey-cli|keydb-cli"), _starts("-a")),
    (_tool(r"openssl"), _starts("-k", "-K")),
    (_tool(r"sudo"), lambda word: word in ("--stdin", "-A", "--askpass") or (word[1:].isalpha() and "S" in word)),
    (_tool(r"read"), lambda word: word[1:].isalpha() and "s" in word),
    (_tool(r"security"), _starts("-p", "-w")),
    (_tool(r"zip|unzip|zipcloak|zipsplit"), _letter("P")),
    (_tool(r"7z|7za|7zr|7zz|rar|unrar"), _starts("-p", "-hp")),
    (_tool(r"sqlcmd|bcp|osql|isql|tsql|mosquitto_pub|mosquitto_sub"), _starts("-P")),
    (_tool(r"ssh-keygen"), _starts("-N", "-P")),
    (_tool(r"mongosh|mongo|mongodump|mongorestore|mongoexport|mongoimport|mongostat|mongotop"), _starts("-p")),
    (_tool(r"ldapsearch|ldapmodify|ldapadd|ldapdelete|ldapwhoami|ldappasswd|ldapcompare|ldapmodrdn"),
     _starts("-w", "-y")),
    (_tool(r"smbclient|smbmap|rpcclient|smbget|pdbedit"), _starts("-U")),
    (_tool(r"psql|pg_dump|pg_dumpall|pg_restore|pgcli|createdb|dropdb|createuser"), _starts("-W")),
    (_tool(r"useradd|usermod|adduser|newusers"), _starts("-p")),
]


def _fold(text: str) -> str:
    """text, character for character, with what could hide a name folded away.

    A combining mark or a format character (zero width, a joiner) reads as
    "_", so a name it splits is still one name; a compatibility form of an
    ASCII character (full width, a ligature of one) reads as that character.
    """
    if text.isascii():
        return text
    folded = []
    for char in text:
        if char.isascii():
            folded.append(char)
        elif unicodedata.category(char) in ("Mn", "Me", "Mc", "Cf"):
            folded.append("_")
        else:
            plain = unicodedata.normalize("NFKC", char)
            folded.append(plain if len(plain) == 1 and plain.isascii() else char)
    return "".join(folded)


class _Text:
    """A text with its rows, words and marks indexed once, so no rule scans it again for each sign."""

    def __init__(self, text: str):
        self.text = text
        self.length = len(text)
        self.breaks = [at for at, char in enumerate(text) if char == "\n"]
        self.gaps = [m.start() for m in _SPACE.finditer(text)]
        self.built = [m.start() for m in _BUILT.finditer(text)]
        # Each quote's places, and those no backslash escapes: a value's closing quote is looked up, not scanned
        # for (a scan repeated for each escaped quote was quadratic: agent-cat-mail's I5 of J5).
        self.quotes = {mark: [at for at, char in enumerate(text) if char == mark] for mark in ("'", '"')}
        self.unescaped = {mark: [at for at in places if text[at - 1:at] != "\\"] for mark, places in self.quotes.items()}
        self._content: dict[int, tuple[int, int]] = {}
        self._joined: dict[int, bool] = {}

    def row(self, at: int) -> int:
        return bisect.bisect_left(self.breaks, at)

    def start(self, row: int) -> int:
        return self.breaks[row - 1] + 1 if row else 0

    def stop(self, row: int) -> int:
        return self.breaks[row] if row < len(self.breaks) else self.length

    def content(self, row: int) -> tuple[int, int]:
        """Where the row's own text starts and stops, its margin and box edges aside."""
        if row not in self._content:
            start, stop = self.start(row), self.stop(row)
            first = _ROW_EDGE.match(self.text, start, stop).end()
            self._content[row] = (first, first + len(self.text[first:stop].rstrip(" \t\u2502")))
        return self._content[row]

    def joined(self, row: int) -> bool:
        if row not in self._joined:
            self._joined[row] = bool(_JOINED.search(self.text, self.start(row), self.stop(row)))
        return self._joined[row]

    def word_end(self, at: int, stop: int) -> int:
        """Where the run of non-space characters from `at` ends, at `stop` at the latest."""
        gap = bisect.bisect_left(self.gaps, at)
        return min(self.gaps[gap], stop) if gap < len(self.gaps) else stop

    def quote(self, mark: str, after: int, stop: int, escapes: bool = False) -> int:
        """The next mark past `after` and before `stop` (one no backslash escapes, when escapes), or -1."""
        places = (self.unescaped if escapes else self.quotes)[mark]
        place = bisect.bisect_right(places, after)
        return places[place] if place < len(places) and places[place] < stop else -1

    def is_built(self, at: int, end: int) -> bool:
        mark = bisect.bisect_left(self.built, at)
        return mark < len(self.built) and self.built[mark] < end


def _word_spans(index: _Text):
    """Signs by shape, word by word: URL userinfo, user:password@host, Oracle's user/password@database and .pgpass
    rows."""
    text = index.text
    for m in _WORD.finditer(text):
        start, end = m.span()
        word = m[0]
        scheme = word.find("://")
        at = word.rfind("@")
        if scheme >= 0:
            if at > scheme:
                yield start + scheme + 3, start + at + 1  # URL userinfo of any form
        elif 0 <= word.find(":") < at:
            yield start, start + at + 1  # user:password@host with no scheme
        elif 0 < word.find("/") < at - 1 and "." not in word[:word.find("/")] and "/" not in word[at:] \
                and word.lstrip("'\"")[:1] not in ("/", "~", "@"):
            yield start, start + at + 1  # Oracle's user/password@database
        elif word.count(":") >= 4 and _PGPASS.match(word.lstrip("'\"")):
            yield start, end  # a .pgpass row: host:port:database:user:password


def _armor_spans(index: _Text):
    """Every armor marker (PEM, OpenSSH, PGP), boxed or cut short: from a BEGIN to its END row, or to the end."""
    text = index.text
    at = text.find(_ARMOR[0])
    first_end = text.find(_ARMOR[1])
    if 0 <= first_end and (at < 0 or first_end < at):
        yield 0, index.stop(index.row(first_end))  # an END whose BEGIN is cut off above
    while at >= 0:
        close = text.find(_ARMOR[1], at)
        stop = index.stop(index.row(close)) if close >= 0 else len(text)
        yield at, stop
        at = text.find(_ARMOR[0], stop)
    at = text.find(_ARMOR[2])
    while at >= 0:
        row = index.row(at)
        yield index.start(row), index.stop(row)
        at = text.find(_ARMOR[2], index.stop(row))


def _tool_spans(index: _Text):
    text = index.text
    flags = [(m.start(), m[0]) for m in _DASH_WORD.finditer(text)]
    starts = [start for start, _ in flags]
    for tool, takes in _TOOL_FLAGS:
        found = tool.search(text)
        if not found:
            continue
        for start, word in flags[bisect.bisect_left(starts, found.end()):]:
            if takes(word):
                row = index.row(start)
                yield index.start(row), index.stop(row)


def _prefix_spans(index: _Text):
    text = index.text
    found = _PREFIXED.search(text)
    while found:
        end = _TOKEN_TAIL.match(text, found.end()).end()
        yield found.start(), end
        found = _PREFIXED.search(text, end)


def _found(text: str) -> list[tuple[int, int]]:
    """Every rule's spans over one copy of the text, unmerged."""
    index = _Text(text)
    found = []
    for start, end in (*_word_spans(index), *_tool_spans(index), *_prefix_spans(index)):
        row = index.row(start)
        if index.joined(row) or text[index.content(row)[1] - 1:index.content(row)[1]] == "\\":
            start, end = index.start(row), max(end, index.stop(row))  # the secret may stand anywhere on the row
        found.append((start, len(text) if end >= index.content(index.row(end))[1] else end))
    found.extend(_armor_spans(index))
    return found


def _inked(char: str) -> bool:
    """Whether a row's end or start is a word's character: no space, and no rule or box drawing."""
    return bool(char) and not char.isspace() and not "\u2500" <= char <= "\u257f"


def _unwrapped(text: str, width: int | None = None) -> tuple[str, list[int]]:
    """text with the rows a terminal wrapped joined again, and each character's index in text.

    A row as wide as the pane (give or take a cell) that ends in a word's
    character is joined to the next when that one's text, its margin and box
    edge dropped, starts with one: both sides of the break belong to one
    word.  width is the pane's, from the rule the dialog is drawn under;
    without it, the widest row's.  Joining more than the terminal wrapped
    only adds signs.
    """
    rows = text.split("\n")
    width = width or max(len(row) for row in rows)
    parts, origin, at, joined = [], [], 0, False
    for number, row in enumerate(rows):
        skip = _ROW_EDGE.match(row).end() if joined else 0
        parts.append(row[skip:])
        origin.extend(range(at + skip, at + len(row)))
        at += len(row) + 1
        if number + 1 == len(rows):
            break
        after = rows[number + 1]
        joined = len(row) >= width - 1 and _inked(row[-1:]) and _inked(after[_ROW_EDGE.match(after).end():][:1])
        if not joined:
            parts.append("\n")
            origin.append(at - 1)
    return "".join(parts), origin


def signs(text: str, width: int | None = None) -> list[tuple[int, int]]:
    """The (start, end) spans of text's secret-looking signs, merged and in order; empty when it carries none.

    The forms, each over-inclusive:
    - URL userinfo of any form, user:password@host, Oracle's
      user/password@database, and a .pgpass row;
    - the tool password flags of _TOOL_FLAGS, each with its whole row (mysql
      -p, curl -u, redis-cli -a, openssl -k, sudo -S, read -s, security -p
      and -w, zip -P, 7z -p, sqlcmd -P, mongosh -p, ldapsearch -w, smbclient
      -U, ssh-keygen -N, psql -W, useradd -p);
    - every armor marker (PEM, OpenSSH, PGP), to its END or the text's end;
    - the known token prefixes, crypt hashes and a Basic credential.
    A sign takes its whole row when the row is more than one plain command
    (a pipe, a redirection, ";", "&&", a substitution) or is continued by a
    backslash, armor aside.  And a sign that runs to the end of its row's
    text runs to the end of the text: where its value stops cannot be told.
    The rules read the text twice: as it is, and with the rows a terminal
    wrapped joined again (_unwrapped; width is the pane's, and with none
    given the widest row's), so a URL broken between rows is still a sign.
    """
    folded = _fold(text)
    found = _found(folded)
    # A terminal's wrap can break a name or a URL between rows, where no rule reads it (agent-cat-mail's C1 of
    # J5): the rules read a de-wrapped copy too, and a sign in either copy is a sign.
    copy, origin = _unwrapped(folded, width)
    if len(copy) != len(folded):
        found.extend((origin[start], origin[end - 1] + 1) for start, end in _found(copy))
    merged: list[tuple[int, int]] = []
    for start, end in sorted(span for span in found if span[0] < span[1]):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


# ---- the gateway's own ----

# A mask of the gateway's sanitizer (`sanitize._mask`), U+27E8 `masked <length>` U+27E9: where one stands a
# credential stood, of which the mask keeps the length, and of a long one the first and last four characters.
_MASK = re.compile("\u27e8masked [0-9]+\u27e9")


def withheld(turn: str) -> bool:
    """Whether `turn` must never leave the machine: it holds a mask of the sanitizer's, or a sign that the
    director's detector knows (`signs`). A detector that fails on a text withholds it."""
    if _MASK.search(turn):
        return True
    try:
        return bool(signs(turn))
    except Exception:  # whatever it could not read is not sent
        return True
