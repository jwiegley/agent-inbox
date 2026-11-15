# gateway/tests/test_steward_record_shape.py
"""A steward's question record on its question's item (phase 2D, Task 4; contracts C8.11's table "What the record
fills"; G-19, the shaper): a valid, open record of the current topic gives each option its consequence and the star,
says what the question blocks and whether it is time-sensitive, raises a routine floor, and gives a default only where
the row gives none; it gives the line only where neither a page nor the last response holds it; and a record set aside
leaves the item made without it."""
import dataclasses
import json
from dataclasses import replace

import pytest

from agent_inbox.engine import Engine
from agent_inbox.model import display_digest
from agent_inbox.readers.catalog import HostState, parse_session
from agent_inbox.readers.questionrecords import parse
from agent_inbox.readers.scanstate import StateView, parse_pass
from agent_inbox.readers.stewards import StewardReader, parse_q_line
from agent_inbox.sanitize import sanitize
from agent_inbox.store import get_item
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import CTX_NOW, NIX, contract_blocks, make_ctx, record_file, run

# Test helpers
from tests.test_steward_shape import build, files, LINE
from tests.test_question_records import steward_dir

EXAMPLE = json.loads(contract_blocks("8.11")[0])
RECORD = parse(contract_blocks("8.11")[0].encode(), "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
SESSIONS = {s.id: s for s in (parse_session(r, "hera", None) for r in json.loads((FIXTURES / "catalog_list.json").read_text()))}

def nix4_row(files, **changes):
    """The steward's files with nix-4's Questions row changed (tests/test_engine_register.py's)."""
    questions = tuple(dataclasses.replace(q, **changes) if q.q == "nix-4" else q for q in files.ledger.questions)
    return dataclasses.replace(files, ledger=dataclasses.replace(files.ledger, questions=questions))

def fixture_pass(mtime_ns=1):
    """The scanner's state holding the fixture pass, whose third question is nix-4's line."""
    return StateView(mtime_ns, parse_pass(json.loads((FIXTURES / "state_pass.json").read_text())["last_full_monitor_pass"],
                                          "America/Los_Angeles"), {}, {})

def registered(tmp, record, *, pages=False):
    """One engine tick at CTX_NOW over a copy of the fixture steward whose topic began at TOPIC, `record` written by
    `record_file` when one is given: the `stq:nix-steward:nix-4` item. With `pages`, the snapshot holds the fixture
    pass, whose third question is nix-4's line; without, no pass, so that no page and no response holds the line."""
    steward = steward_dir(tmp)
    if record is not None:
        record_file(steward, record)
    ctx = make_ctx(tmp / "state")
    sources = FakeSources(now=CTX_NOW, sessions=SESSIONS, stewards=StewardReader(tmp).scan(),
                          state=fixture_pass() if pages else None, state_changed=pages,
                          hosts={"hera": HostState(True, 0.0, CTX_NOW)})
    run(Engine(ctx, sources).tick())
    return get_item(ctx.db, "stq:nix-steward:nix-4")

def without_ids(item):
    """The item less `seq` and `rev`, which a store numbers for itself."""
    return {key: value for key, value in item.items() if key not in ("seq", "rev")}


def test_the_record_fills_c8_11s_fields_and_nothing_else(tmp_path):
    plain = build(files(tmp_path / "plain"))                 # `files` copies the fixture: a directory of its own each time
    item = build(files(tmp_path / "record"), record=RECORD)
    assert [(o["key"], o["description"], o["recommended"]) for o in item["options"]] == [
        ("A", "hosts rebuild once and stay on 24.11", True), ("B", "a rebuild each week on every host", False)]
    assert item["blocking"] == {"value": True, "how": "steward-record", "blocks": 2}
    assert item["time_sensitive"] == {"value": False, "how": None}
    filled = ("options", "blocking")
    assert {k: v for k, v in item.items() if k not in filled} == {k: v for k, v in plain.items() if k not in filled}
    assert display_digest(item) == display_digest(plain)     # `model.display_digest`: it covers keys and labels alone

def test_with_a_valid_record_the_detail_is_not_read_for_a_recommendation(tmp_path):
    item = build(files(tmp_path), record=replace(RECORD, recommended=None), detail="I recommend B.")
    assert [o["recommended"] for o in item["options"]] == [False, False]

def test_time_sensitive_only_when_the_record_says_so(tmp_path):
    item = build(files(tmp_path), record=replace(RECORD, time_sensitive=True))
    assert item["time_sensitive"] == {"value": True, "how": "steward-record"}

def test_no_slugs_leaves_blocking_to_the_items_rows(tmp_path):
    item = build(files(tmp_path / "record"), record=replace(RECORD, blocks=0))
    assert item["blocking"] == build(files(tmp_path / "plain"))["blocking"] == {"value": True, "how": "steward-items", "blocks": 1}

@pytest.mark.parametrize("cell, protected, expect", [
    ("no", True, ("protected", "steward-protected")), ("no", False, ("routine", None)),
    ("yes", False, ("protected", "steward-protected")),                      # the record never lowers the row's floor
    ("maybe", False, ("protected", "steward-protection-unparsed")), ("maybe", True, ("protected", "steward-protection-unparsed"))])
def test_protection_only_rises(tmp_path, cell, protected, expect):
    item = build(nix4_row(files(tmp_path), protected=cell), record=replace(RECORD, protected=protected))
    assert (item["risk"]["level"], item["risk"]["rule"]) == expect

def test_the_default_is_the_rows_first_and_the_records_only_where_the_row_gives_none(tmp_path):
    bare = nix4_row(files(tmp_path / "bare"), default_by="-")
    item = build(bare, record=RECORD)                        # the record's default: hold, at 20261113T170000Z
    assert item["deadline"] == "2026-11-13T17:00:00.000Z" and item["default"] == {"text": "hold", "by_text": "17:00Z"}
    item = build(bare, record=replace(RECORD, default_at=None))
    assert item["deadline"] is None and item["default"] == {"text": "hold", "by_text": None}
    item = build(bare, record=replace(RECORD, default_kind=None, default_at=None))
    assert (item["deadline"], item["default"]) == (build(bare)["deadline"], build(bare)["default"])   # no default in either
    worded = nix4_row(files(tmp_path / "worded"), default_by="hold 18:00Z")
    assert build(worded, record=RECORD)["default"] == build(worded)["default"] == {"text": "hold", "by_text": "18:00Z"}
    assert build(worded, record=RECORD)["deadline"] == build(worded)["deadline"]

def test_a_consequence_is_served_sanitized(tmp_path):
    hidden = "paste\u202e it \u200bnow"                      # a bidi override and a zero-width space, which C0.4 removes
    item = build(files(tmp_path), record=replace(RECORD, consequences=(hidden, None)))
    assert [o["description"] for o in item["options"]] == [sanitize(hidden), None] and sanitize(hidden) != hidden

def test_the_records_line_gives_the_ask_only_where_no_page_and_no_response_holds_it(tmp_path):
    other = "Q nix-4: pin nixpkgs to 25.05: A pin, B wait a week?"
    record = {**EXAMPLE, "line": other, "ask": "pin nixpkgs to 25.05",
              "options": [{**EXAMPLE["options"][0]}, {**EXAMPLE["options"][1], "text": "wait a week"}]}
    item = registered(tmp_path / "record", record)           # no page and no last response: the record's line
    assert (item["ask"], [o["label"] for o in item["options"]]) == ("pin nixpkgs to 25.05", ["pin", "wait a week"])
    paged = registered(tmp_path / "paged", record, pages=True)   # the fixture pass pages the pane's line: the page's stands
    assert (paged["ask"], [o["label"] for o in paged["options"]]) == ("pin nixpkgs to 24.11", ["pin", "follow unstable"])

def test_a_record_set_aside_leaves_the_item_made_without_it(tmp_path):
    for pages in (False, True):
        without = registered(tmp_path / f"none{pages}", None, pages=pages)
        for n, bad in enumerate(({**EXAMPLE, "ask": EXAMPLE["ask"] + " "}, {**EXAMPLE, "time_sensitive": "yes"},
                                 {**EXAMPLE, "state": "closed", "closed": {"at": "20261112T230000Z", "how": "john", "letter": "A", "decision": "D-9"}},
                                 {**EXAMPLE, "opened": "20261101T000000Z"})):      # malformed twice, closed, another topic's
            with_bad = registered(tmp_path / f"bad{pages}{n}", bad, pages=pages)
            assert without_ids(with_bad) == without_ids(without), (pages, n)       # the stq: item, whole, but for seq and rev

def test_the_ledger_unread_keeps_what_it_said_and_takes_nothing_of_the_record_for_those(tmp_path):
    # tests/test_engine_register.py's test of `_LEDGER_SAYS`, with a record: two ticks, the second over a torn ledger
    steward = steward_dir(tmp_path); record_file(steward, {**EXAMPLE, "protected": True})
    read = StewardReader(tmp_path).scan()["nix-steward"]
    ctx = make_ctx(tmp_path / "state")
    sources = FakeSources(now=CTX_NOW, sessions=SESSIONS, stewards={"nix-steward": read}, hosts={"hera": HostState(True, 0.0, CTX_NOW)})
    engine = Engine(ctx, sources); run(engine.tick())
    shown = get_item(ctx.db, "stq:nix-steward:nix-4")
    said = {key: shown[key] for key in ("risk", "deadline", "default", "blocking")}
    assert said["risk"]["rule"] == "steward-protected" and said["blocking"]["how"] == "steward-record"
    changed = dataclasses.replace(read.records["nix-4"], protected=False, blocks=0)     # the record says otherwise now
    sources.now, sources.steward_files = CTX_NOW + 5, {"nix-steward": dataclasses.replace(read, ledger=None, records={"nix-4": changed})}
    run(engine.tick())
    kept = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert {key: kept[key] for key in said} == said and kept["options"] == shown["options"]


# Beyond the brief's tests: the rules of its Step 3 and of its Interfaces that those leave unpinned.

THREE = "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable, C wait?"   # a line with an option the example lacks
RESPONSE = "A pins nixpkgs to 24.11; B follows unstable. I recommend B.\n\n" + LINE

def test_a_record_fills_by_letter_where_the_line_in_use_is_not_its_own(tmp_path):
    f = files(tmp_path)
    wider = build(f, qline=parse_q_line(THREE), record=RECORD)          # the pane's line has a C that the record lacks
    assert [(o["key"], o["label"], o["description"], o["recommended"]) for o in wider["options"]] == [
        ("A", "pin", "hosts rebuild once and stay on 24.11", True),
        ("B", "follow unstable", "a rebuild each week on every host", False), ("C", "wait", None, False)]
    three = parse(json.dumps({**EXAMPLE, "line": THREE, "recommended": "C", "options": [
        *EXAMPLE["options"], {"letter": "C", "text": "wait", "consequence": "nothing moves this week"}]}).encode(),
        "nix-4", "conductor-nix-steward", mtime=CTX_NOW)
    narrower = build(f, record=three)                                   # the record stars a C that the line in use lacks
    assert [(o["key"], o["description"], o["recommended"]) for o in narrower["options"]] == [
        ("A", "hosts rebuild once and stay on 24.11", False), ("B", "a rebuild each week on every host", False)]

def test_a_record_of_another_question_is_refused_as_its_line_and_its_row_are(tmp_path):
    with pytest.raises(ValueError, match="its own line, row and record"):
        build(files(tmp_path), record=replace(RECORD, q="nix-5"))

def test_a_consequence_is_read_for_the_risk_as_any_options_description_is(tmp_path):
    item = build(files(tmp_path), record=replace(RECORD, consequences=("it runs nixos-rebuild on every host", None)))
    assert item["risk"] == {"level": "protected", "rule": "vocab:nixos-rebuild", "context_word": None}

def test_the_last_responses_line_stands_before_the_records_and_the_records_before_the_stored_items(tmp_path):
    other = "Q nix-4: pin nixpkgs to 25.05: A pin, B wait a week?"
    record = {**EXAMPLE, "line": other, "ask": "pin nixpkgs to 25.05",
              "options": [{**EXAMPLE["options"][0]}, {**EXAMPLE["options"][1], "text": "wait a week"}]}
    steward = steward_dir(tmp_path); record_file(steward, record)
    read = StewardReader(tmp_path).scan()
    ctx = make_ctx(tmp_path / "state")
    sources = FakeSources(now=CTX_NOW, sessions=SESSIONS, stewards=read, hosts={"hera": HostState(True, 0.0, CTX_NOW)},
                          last_responses={NIX: RESPONSE})
    engine = Engine(ctx, sources); run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")       # the response's line, the record's consequences and its star
    assert (item["ask"], [(o["label"], o["description"], o["recommended"]) for o in item["options"]]) == (
        "pin nixpkgs to 24.11", [("pin", "hosts rebuild once and stay on 24.11", True),
                                 ("follow unstable", "a rebuild each week on every host", False)])
    # the next turn's response ends with another question's line, and no page shows: the record's line, not the stored
    sources.now, sources.state, sources.state_changed = CTX_NOW + 5, StateView(2, None, {}, {}), True
    sources.last_responses = {NIX: "nix-6 opened.\n\nQ nix-6: drop the overlay: A drop, B keep?"}
    run(engine.tick())
    item = get_item(ctx.db, "stq:nix-steward:nix-4")
    assert (item["ask"], [o["label"] for o in item["options"]]) == ("pin nixpkgs to 25.05", ["pin", "wait a week"])
