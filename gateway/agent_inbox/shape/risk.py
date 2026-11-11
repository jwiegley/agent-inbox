"""The present-tense risk rules and the protected-share report (design §4.6; contracts C1.2's Risk).

Risk is the gateway's to decide, and it fails closed. A shaper gives `assess` a floor, the level that its source already
implies (a permission dialog, a declaration, a steward's row), and the words of the answer itself can raise it to
`protected`; nothing lowers it. The rule that fired is recorded, so that the vocabulary is tuned on evidence, by John or
the builder and never by an asker.

The menu's escapes and C8.2's normalization of a label live here too: the shaper of router cards and `risk_report` must
drop the same options, and the cards compare labels under the same normalization that R1 applies.
"""
import re
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

from agent_inbox.readers.routerstore import read_rows

# The menu's own escapes (C1.2): Claude's "Type something." and "Chat about this", and Pi's "Continue chatting". They
# are never options: they become the item's `escapes`.
ESCAPES = ("Type something.", "Chat about this", "Continue chatting")
_RECOMMENDED = "(Recommended)"

# §4.6's vocabulary, matched in this order, so that the entry a rule names is the most specific one that is present:
# the command vocabulary, then steward/WORKER.md:29's phrases, then its words. Base forms only: a past form ("I pushed
# the fix") names no action that is being asked about. The command vocabulary holds the destructive push's compounds,
# `force-push` and `--force-with-lease`, ahead of the words they hold (the whole-branch review's F11).
_WORDS = ("push", "publish", "activate", "switch", "delete", "spend", "deploy", "merge", "drop", "rotate", "pay")
VOCAB: tuple[str, ...] = (
    "git push", "force-push", "--force-with-lease", "--force", "reset --hard", "rm -rf", "darwin-rebuild",
    "nixos-rebuild", "home-manager switch", "launchctl", "gh release",
    "rewrite history", "change scope", "another session's files",
    *_WORDS,
)


def _pattern(entry: str) -> re.Pattern[str]:
    """How an entry of VOCAB is found, whatever its case. It is present only whole, with no letter, digit, underscore or
    hyphen after it, and none of them before it, so that `pushed`, `pushes`, `pushing`, `pay-per-view` and `payload`
    hold none; but a hyphen before one of steward/WORKER.md's action words is no bound, so that a compound that ends in
    one names its action, `force-push`, `squash-merge`, `auto-merge` and `re-deploy`, and so does a hook's name such as
    `pre-push`, the few labels more that the bounds ruling accepts (the whole-branch review's F11). Its words may stand
    apart by any run of white space, and its apostrophe may be the typographic one (’), so that a wrapped pane line, a
    doubled space or a typeset phrase keeps the protection (the coordinator's ruling on Task 19)."""
    words = (re.escape(word).replace("'", "['\u2019]") for word in entry.split(" "))  # re.escape leaves ' as it is
    before = r"(?<!\w)" if entry in _WORDS else r"(?<![\w-])"
    return re.compile(rf"{before}{r'\s+'.join(words)}(?![\w-])", re.IGNORECASE)


_PATTERNS = tuple((entry, _pattern(entry)) for entry in VOCAB)

LEVELS = ("routine", "risky", "protected")  # lowest first


def norm_label(text: str) -> str:
    """C8.2's normalization of a label: every run of whitespace, newlines included, becomes one space, the ends are
    trimmed, one trailing `(Recommended)` is removed, and the ends are trimmed again. `str.split()` splits on the same
    characters that the regular expression `\\s` matches, so splitting and joining does the first two steps."""
    return " ".join(text.split()).removesuffix(_RECOMMENDED).strip()


def is_escape(label: str) -> bool:
    """Whether an option labelled `label` is one of the menu's escapes: its normalized label is `Type something.`, or
    begins with `Chat about this` or `Continue chatting` (Pi's has a gloss after the words)."""
    label = norm_label(label)
    return label == ESCAPES[0] or label.startswith(ESCAPES[1:])


def _entries(text: str | None) -> Iterator[str]:
    """The entries of VOCAB that `text` holds, in VOCAB's order."""
    if text is not None:
        for entry, pattern in _PATTERNS:
            if pattern.search(text):
                yield entry


def find_action(text: str | None) -> str | None:
    """The first entry of VOCAB that `text` holds, whatever its case, or None for no text or no entry."""
    return next(_entries(text), None)


def assess(*, ask: str | None, options: list[dict], command: str | None, context: str | None,
           floor: str = "routine", floor_rule: str | None = None) -> dict:
    """C1.2's Risk for an item: `level`, the `rule` that set it and the `context_word`.

    `floor` is the level that the item's source gives it, with its `floor_rule`, or `routine` and no rule. An entry of
    VOCAB in the ask, in an option's label or description, or in the command makes the item `protected` with the rule
    `vocab:<entry>`, the first entry in VOCAB's order wherever it was found, unless the floor is `protected` already,
    whose rule then stands. Otherwise the item keeps its floor and its rule, but for a routine item, whose rule is
    null whatever `floor_rule` says (C1.2). A word found only in the context protects nothing (§4.6): `context_word`
    is the first entry that the context holds and the answer's own words do not, which the item shows as a mark.
    """
    if floor not in LEVELS:
        raise ValueError(f"floor must be one of {', '.join(LEVELS)}, not {floor!r}")
    answer = [ask, command]
    for option in options:
        answer += [option["label"], option["description"]]
    held = {entry for text in answer for entry in _entries(text)}
    hit = next((entry for entry in VOCAB if entry in held), None)
    level, rule = floor, floor_rule
    if hit is not None and floor != "protected":
        level, rule = "protected", f"vocab:{hit}"
    if level == "routine":
        rule = None
    return {"level": level, "rule": rule,
            "context_word": next((entry for entry in _entries(context) if entry not in held), None)}


def percent(part: int, whole: int) -> str:
    """`part` of `whole` as a whole percent, a half rounded up, written `33%`; `0%` of nothing: the protected share as
    this report and `agent-inbox report` (`health.measurements`) write it."""
    return f"{(200 * part + whole) // (2 * whole) if whole else 0}%"


def _is_card(snapshot: dict) -> bool:
    """Whether a router row's snapshot has what the report reads, in C8.1's form: its question and its body as text,
    and its options an object of labels, each text."""
    options = snapshot.get("options")
    return (isinstance(snapshot.get("question"), str) and isinstance(snapshot.get("body"), str)
            and isinstance(options, dict) and all(isinstance(label, str) for label in options.values()))


def risk_report(router_db: Path, limit: int | None = None) -> dict:
    """The rules measured over the router's store at `router_db`, read-only (§4.6, §16.1): for each of the `limit` most
    recent rows, or every row when `limit` is None, `assess` over the snapshot's question and its options, the menu's
    escapes left out, with the snapshot's body as the context. No floor is given, so a card here is protected only by a
    word of its ask or its options, which is what §4.6 counts, and `risky` counts none. A row whose snapshot lacks its
    question, options or body, or holds them in another form than C8.1's (`_is_card`), is no card: it is left out and
    counted, so that one malformed row makes no traceback (the coordinator's ruling on Task 19).

    Returns `{"cards", "protected", "risky", "share_protected", "by_rule", "skipped"}`: the share is an integer percent
    of the cards, written as `"33%"`, `by_rule` counts the rules that fired, the most frequent first, and `skipped` the
    rows left out."""
    rows = read_rows(router_db, float("-inf"))  # no cutoff: every row, oldest first
    if limit is not None:
        rows = rows[max(len(rows) - limit, 0):]
    snapshots = [row.snapshot for row in rows if _is_card(row.snapshot)]
    levels: Counter[str] = Counter()
    rules: Counter[str] = Counter()
    for snapshot in snapshots:
        options = [{"key": key, "label": label, "description": None}
                   for key, label in snapshot["options"].items() if not is_escape(label)]
        risk = assess(ask=snapshot["question"], options=options, command=None, context=snapshot["body"])
        levels[risk["level"]] += 1
        if risk["rule"] is not None:
            rules[risk["rule"]] += 1
    return {"cards": len(snapshots), "protected": levels["protected"], "risky": levels["risky"],
            "share_protected": percent(levels["protected"], len(snapshots)),
            "by_rule": dict(sorted(rules.items(), key=lambda item: (-item[1], item[0]))),
            "skipped": len(rows) - len(snapshots)}
