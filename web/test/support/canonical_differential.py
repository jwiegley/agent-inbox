"""Makes web/test/fixtures/canonical_differential.json: about three hundred JSON values, each with the bytes that
the gateway's own canonical_json (C5.2) writes for it, in hex, for test/core/canonical.test.ts to hold canonicalBytes
to. The gateway is the judge of those bytes; this file only asks it.

Run by hand, from the repository's root, whenever gateway/agent_inbox/canonical.py changes, and commit what it writes:

    PYTHONPATH=gateway gateway/.venv/bin/python web/test/support/canonical_differential.py

It is test tooling: no part of the bundle, and nothing under src knows of it. It reads no file and writes that one.
Every value is made here, the hand-made ones first and then trees drawn with a fixed seed, so that a second run with
the same Python writes the same file.

Each row of the file:

- note: what the value is there for.
- input: the value as JSON text in ASCII, every character beyond it as a \\u escape, a lone surrogate too.
- hex: the gateway's bytes in lowercase hex; null where canonical_json refuses the value.
- refused: the name of the exception canonical_json raised, else null.
- safe: whether every number of the value is an integer within +-(2^53 - 1). A value that is not safe is one the
  wire does not carry (C0.3, C5.2 rule 1): the client refuses it whatever the gateway does with it.
"""
import json
import pathlib
import random

from agent_inbox.canonical import canonical_json

OUT = pathlib.Path(__file__).resolve().parent.parent / "fixtures" / "canonical_differential.json"
LIMIT = 2**53 - 1
SEED = 20261116
RANDOM_TREES = 260


def hand_made() -> list[tuple[str, object]]:
    """The stress inputs of the whole-branch review, by what each one presses on."""
    cases: list[tuple[str, object]] = [
        ("empty object", {}), ("empty array", []), ("empty containers as members", {"a": {}, "b": []}),
        ("nested empty containers", [[], {}, [[]], [{}]]),
        ("key order, ASCII, with the empty key", {"b": 1, "a": 2, "B": 3, "aa": 4, "": 5}),
        ("key order by UTF-8 bytes, not by UTF-16 code units",
         {"\U0001f600": 1, "\ufb00": 2, "\uffff": 3, "\U00010000": 4, "": 5, "\ud7ff": 6, "z": 7, "\u007f": 8, "\u0080": 9}),
        ("a composed and a decomposed key stay two keys", {"\u00e9": 1, "e\u0301": 2}),
        ("a lone surrogate in a key", {"a\ud800": 1}),
        ("a lone high surrogate", "a\ud800b"), ("a lone low surrogate", "\udc00"),
        ("an astral character", "\U0001f642"), ("a reversed surrogate pair", "\ude42\ud83d"),
        ("every control character below U+0020", "".join(chr(c) for c in range(0x20))),
        ("characters that C5.2 writes literally",
         "\"\\/\u007f\u0080\u0085\u009f\u00a0\u2028\u2029\ufeff\ufffd\ufffe\uffff\U0010ffff"),
        ("the integers at the edges", [0, 7, -7, LIMIT, -LIMIT]),
        ("2^53", 2**53), ("-(2^53)", -(2**53)), ("2^53 + 1", 2**53 + 1), ("2^64", 2**64), ("10^21", 10**21),
        ("10^22", 10**22), ("a float", 1.5), ("a small float in an array", [1, 0.25]),
        ("the three literals", [True, False, None]), ("true by itself", True), ("null by itself", None),
        ("the empty string", ""), ("a string of digits", "0123"),
        ("names every object inherits",
         {"__proto__": 1, "constructor": 2, "toString": 3, "hasOwnProperty": {"__proto__": None}}),
        ("keys that look like integers", {"1": "a", "10": "b", "2": "c", "-1": "d", "01": "e"}),
        ("C12's D1 option label", {"key": "2", "label": "Both files \u2014 one migration"}),
        ("text that is never normalized", ["caf\u00e9", "cafe\u0301", "\u212b", "\u00c5", "A\u030a"]),
        ("spaces of every kind", " \u00a0\u2002\u2003\u3000\t"),
        ("markup and quotes", "<script>&\"'</script>"),
    ]
    deep: list = []
    inner = deep
    for _ in range(200):
        nested: list = []
        inner.append(nested)
        inner = nested
    cases.append(("an array two hundred deep", deep))
    tower: dict = {}
    level = tower
    for _ in range(200):
        below: dict = {}
        level["k"] = below
        level = below
    cases.append(("an object two hundred deep", tower))
    return cases


POOL = ["a", "b", "\u00e9", "e\u0301", "\u2014", "\U0001f642", "\ufb00", "\uffff", "\u2028", "\u2029", "\u0085", "\x00",
        "\x1f", "\x7f", "\t", "\n", "\r", "\b", "\f", "\"", "\\", "/", " ", "\U0001d538", "\u00a0", "\U0010ffff", "\x0b",
        "\x1b", "<", "&", "'"]
NUMBERS = [0, 1, -1, 2**31, -(2**31), LIMIT, -LIMIT]


def tree(rng: random.Random, depth: int) -> object:
    """A random value: text and integers at the leaves, arrays and objects above them."""
    def text() -> str:
        return "".join(rng.choice(POOL) for _ in range(rng.randint(0, 6)))

    roll = rng.random()
    if depth > 4 or roll < 0.35:
        leaf = rng.random()
        if leaf < 0.5:
            return text()
        if leaf < 0.8:
            return rng.choice(NUMBERS + [rng.randint(-(10**15), 10**15)])
        return rng.choice([True, False, None])
    if roll < 0.65:
        return [tree(rng, depth + 1) for _ in range(rng.randint(0, 4))]
    return {text(): tree(rng, depth + 1) for _ in range(rng.randint(0, 5))}


def is_safe(value: object) -> bool:
    """Whether every number of `value` is an integer within +-(2^53 - 1)."""
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return True
    if isinstance(value, int):
        return -LIMIT <= value <= LIMIT
    if isinstance(value, float):
        return False
    if isinstance(value, dict):
        return all(is_safe(member) for member in value.values())
    return all(is_safe(member) for member in value)


def row(note: str, value: object) -> dict:
    try:
        written, refused = canonical_json(value).hex(), None
    except (TypeError, ValueError) as error:  # a float is a TypeError, a lone surrogate a UnicodeEncodeError
        written, refused = None, type(error).__name__
    return {"note": note, "input": json.dumps(value, ensure_ascii=True), "hex": written, "refused": refused,
            "safe": is_safe(value)}


def main() -> None:
    rng = random.Random(SEED)
    rows = [row(note, value) for note, value in hand_made()]
    rows += [row("a random tree", tree(rng, 0)) for _ in range(RANDOM_TREES)]
    lines = ",\n".join(json.dumps(entry, ensure_ascii=True, sort_keys=True) for entry in rows)
    OUT.write_text("[\n" + lines + "\n]\n", encoding="ascii")
    print(f"{OUT.name}: {len(rows)} rows, {sum(1 for entry in rows if entry['hex'] is None)} refused by the gateway")


if __name__ == "__main__":
    main()
