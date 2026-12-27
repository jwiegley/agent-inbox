"""The present-tense risk rules (design §4.6; contracts C1.2's Risk).

Risk is the gateway's to decide, and it fails closed. A shaper gives `assess` a floor, the level that its source already
implies (a permission dialog, a declaration, a steward's row), and the words of the answer itself can raise it to
`protected`; nothing lowers it. The rule that fired is recorded, so that the vocabulary is tuned on evidence, by John or
the builder and never by an asker.
"""
import re
from collections.abc import Iterator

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


def _entries(text: str | None) -> Iterator[str]:
    """The entries of VOCAB that `text` holds, whatever its case, in VOCAB's order; none for no text."""
    if text is not None:
        for entry, pattern in _PATTERNS:
            if pattern.search(text):
                yield entry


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
    `agent-inbox report` (`health.measurements`) writes it."""
    return f"{(200 * part + whole) // (2 * whole) if whole else 0}%"

