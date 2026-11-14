"""Declared questions as the gateway shapes them (design §4.4, §12.4 E; contracts C8.12). This is the module's first
part, what an acceptance is judged by: C8.12's word for word, and how a declared option answers to a card's.

**Word for word.** A declaration is held to its session by its ask, which must stand, character for character, in
what the session then says. Both texts pass the sanitizer (C0.4), and each is then read as the director's own binding
of a prose question reads it (`direct_threads.prose_text`), which the gateway cannot load where it shapes and so keeps
as `prose_text`: an inline link becomes its text, every `**`, `__` and backtick is removed, and every run of white
space becomes one space. Nothing else is folded: not case, not punctuation, not a single `*` or `_`."""
import re

from agent_inbox.sanitize import sanitize
from agent_inbox.shape.risk import norm_label

_LINK = re.compile(r"\[([^\]\n]+)\]\([^\s)]+\)")  # an inline link: its text holds no `]` and no line break
_MARKS = re.compile(r"\*\*|__|`")


def prose_text(text: str) -> str:
    """`text` as the director's `prose_text` leaves it, in its three steps: each inline link `[text](address)` made its
    text, the address ending at white space or `)`; then every `**`, `__` and backtick removed, in one pass, so that
    what removing a mark leaves beside it is not removed again; then every run of white space, line breaks among it,
    made one space and the ends trimmed."""
    text = _LINK.sub(r"\1", text)
    return " ".join(_MARKS.sub("", text).split())


def holds_ask(ask: str, other: str) -> bool:
    """Whether `other` holds `ask` word for word (C8.12): what is left of the ask, sanitized and then read by
    `prose_text`, is not empty and stands, character for character, within what is left of `other` read the same way.
    An ask that leaves nothing appears nowhere."""
    found = prose_text(sanitize(ask))
    return bool(found) and found in prose_text(sanitize(other))


def norm_declared(label: str) -> str:
    """A declared option's label, or a card's, as the two are compared (C8.12, "How an option answers to the
    card's"): C8.2's normalization, `shape.risk.norm_label`, each run of white space one space, the ends trimmed, one
    trailing `(Recommended)` removed and the ends trimmed again; without C8.2's prefix clause, which is for a label that
    the pane wrapped."""
    return norm_label(label)
