"""Makes web/test/fixtures/digest_differential.json: every item among the wire samples, and a few hundred changes
to them, each with the document that the gateway's own display_doc (C5.1) makes of it, as the bytes canonical_json
writes, in hex, and their SHA-256. test/core/digest.test.ts holds digestDocument and digestOfItem to them. The
gateway is the judge of what an answer's digest covers; this file only asks it.

Run by hand, from the repository's root, whenever gateway/agent_inbox/model.py's display_doc, canonical.py or a wire
sample changes, and commit what it writes:

    PYTHONPATH=gateway gateway/.venv/bin/python web/test/support/digest_differential.py

It is test tooling: no part of the bundle, and nothing under src knows of it. It reads the samples of
web/test/fixtures/wire and nothing else, and writes that one file.

Each row of the file:

- sample: the wire sample's name, without .json.
- change: what was changed, or "as served".
- ops: the change as steps the test applies to the sample's own JSON, in order: ["set", [key, ...], value] sets
  the member at that path, ["delete", [key, ...]] removes it, and ["replace", value] puts a whole item in the
  sample's place.
- doc: the bytes of the item's display document in lowercase hex; null where display_doc refuses the item.
- digest: the SHA-256 of those bytes; null with a null doc.
- refused: the name of the exception display_doc raised, else null. A withheld item is a ValueError (its text is
  not there to cover), and an item that is not withheld and has no options a TypeError.

The changes are those of the whole-branch review's probe, the three shapes that the gateway's shapers do not make
today among them: a command on an item of another source, a router card whose question index is unset, and a
router id on an item that is no card. A change that only removes a key that display_doc reads is left out: the
gateway sends every key (C0.2), and a client that reads a missing key as null cannot tell the two apart.
"""
import copy
import json
import pathlib

from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.model import display_doc, withhold

HERE = pathlib.Path(__file__).resolve().parent
SAMPLES = HERE.parent / "fixtures" / "wire"
OUT = HERE.parent / "fixtures" / "digest_differential.json"
# How many samples each change is made to, at most, taken evenly from those it fits.
PER_CHANGE = 12

CHAT = {"session_id": "48d63b54-1793914207", "route": "discussion", "binding": "9a8b7c6d5e4f3a2b1c0d9e8f", "turn": "john",
        "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}


def set_(path: list, value: object) -> list:
    return ["set", path, value]


def another_id(item_id: str) -> str:
    """An id of the same family (C0.5) that differs in its last character."""
    last = item_id[-1]
    return item_id[:-1] + ("1" if last != "1" else "2")


def changes(item: dict) -> list[tuple[str, list]]:
    """Every change that fits `item`, each as its name and its ops."""
    native, options, command, chat = item["native"], item["options"], item["command"], item["chat"]
    carded = native["router_id"] is not None
    found: list[tuple[str, list]] = []
    if options and len(options) > 1:
        found.append(("options reversed", [set_(["options"], list(reversed(options)))]))
    if options:
        first = options[0]
        found.append(("a label with a trailing space", [set_(["options", 0, "label"], (first["label"] or "") + " ")]))
        found.append(("an option's description, star and enabled changed",
                      [set_(["options", 0, "description"], "changed"), set_(["options", 0, "recommended"], not first["recommended"]),
                       set_(["options", 0, "enabled"], not first["enabled"])]))
        found.append(("an option's label null", [set_(["options", 0, "label"], None)]))
    if item["ask"] is not None:
        found.append(("the ask with a trailing line feed", [set_(["ask"], item["ask"] + "\n")]))
    found.append(("the ask beyond ASCII", [set_(["ask"], "caf\u00e9 e\u0301 \u2014 \u2028 \U0001f642 \t\"\\")]))
    found.append(("the ask null", [set_(["ask"], None)]))
    if command is not None:
        found.append(("the command removed", [set_(["command"], None)]))
        found.append(("the command's warning null", [set_(["command", "warning"], None)]))
        found.append(("the command's clipped flipped", [set_(["command", "clipped"], not command["clipped"])]))
        found.append(("a command on an item of another source", [set_(["source"], "menu")]))
    else:
        found.append(("a command on an item that had none",
                      [set_(["command"], {"text": "rm -rf build", "warning": None, "clipped": False})]))
    if carded:
        found.append(("the router id null", [set_(["native", "router_id"], None)]))
        found.append(("the fingerprint null", [set_(["fingerprint"], None)]))
        found.append(("the question index null", [set_(["native", "question_index"], None)]))
        found.append(("the question index 2", [set_(["native", "question_index"], 2)]))
    else:
        found.append(("a router id on an item that is no card",
                      [set_(["native", "router_id"], "2b3b5c56de32"), set_(["native", "question_index"], 0),
                       set_(["fingerprint"], "ab" * 32)]))
        found.append(("a router id alone on an item that is no card", [set_(["native", "router_id"], "2b3b5c56de32")]))
    found.append(("the asker's title null", [set_(["asker", "title"], None)]))
    found.append(("the asker's session null", [set_(["asker", "session_id"], None)]))
    found.append(("the asker's host changed", [set_(["asker", "host"], "andoria-08")]))
    if chat is not None:
        found.append(("the chat's binding flipped", [set_(["chat", "binding"], None if chat["binding"] else "d-123")]))
    else:
        found.append(("a chat part on an item that is no chat", [set_(["chat"], CHAT)]))
    found.append(("keys the document does not read removed",
                  [["delete", [key]] for key in ("notified", "context", "deadline", "form", "reason", "answer", "notice_action",
                                               "stream", "context_format")]))
    found.append(("the options null on an item that is not withheld", [set_(["options"], None)]))
    found.append(("the gateway's own withheld form", [["replace", withhold(item)]]))
    found.append(("the withheld flag alone", [set_(["withheld"], True)]))
    found.append(("a kind no list holds", [set_(["kind"], "survey")]))
    found.append(("another id of the family", [set_(["id"], another_id(item["id"]))]))
    found.append(("keys no type names",
                  [set_(["zzz_new"], {"a": [1]}), set_(["asker", "new_key"], "x"), set_(["native", "kind"], "question")]))
    return found


def applied(item: dict, ops: list) -> dict:
    """`item` after `ops`, as the test applies them."""
    result = copy.deepcopy(item)
    for op in ops:
        if op[0] == "replace":
            result = copy.deepcopy(op[1])
            continue
        holder = result
        for key in op[1][:-1]:
            holder = holder[key]
        if op[0] == "set":
            holder[op[1][-1]] = copy.deepcopy(op[2])
        else:
            del holder[op[1][-1]]
    return result


def row(sample: str, change: str, item: dict, ops: list) -> dict:
    try:
        written = canonical_json(display_doc(applied(item, ops)))
        doc, digest, refused = written.hex(), sha256_hex(written), None
    except (TypeError, ValueError) as error:
        doc, digest, refused = None, None, type(error).__name__
    return {"sample": sample, "change": change, "ops": ops, "doc": doc, "digest": digest, "refused": refused}


def evenly(names: list[str], count: int) -> list[str]:
    """At most `count` of `names`, spread over the whole list."""
    if len(names) <= count:
        return names
    return [names[index * len(names) // count] for index in range(count)]


def main() -> None:
    items: dict[str, dict] = {}
    for path in sorted(SAMPLES.glob("*.json")):
        sample = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(sample, dict) and "display_digest" in sample and "asker" in sample:
            items[path.stem] = sample
    rows = [row(name, "as served", item, []) for name, item in items.items()]
    # A withheld sample has lost the words the document covers, and is changed no further.
    fitting: dict[str, dict[str, list]] = {}
    for name, item in items.items():
        if not item["withheld"]:
            for change, ops in changes(item):
                fitting.setdefault(change, {})[name] = ops
    for change, by_sample in fitting.items():
        for name in evenly(list(by_sample), PER_CHANGE):
            rows.append(row(name, change, items[name], by_sample[name]))
    lines = ",\n".join(json.dumps(entry, ensure_ascii=True, sort_keys=True) for entry in rows)
    OUT.write_text("[\n" + lines + "\n]\n", encoding="ascii")
    refused = sum(1 for entry in rows if entry["doc"] is None)
    print(f"{OUT.name}: {len(items)} samples, {len(rows)} rows, {refused} refused by the gateway")


if __name__ == "__main__":
    main()
