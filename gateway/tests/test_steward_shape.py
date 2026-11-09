# gateway/tests/test_steward_shape.py
import dataclasses, json, shutil
from pathlib import Path
import pytest
from agent_inbox.readers.stewards import StewardReader, parse_q_line, parse_state
from agent_inbox.readers.catalog import parse_session
from agent_inbox.model import display_digest
from agent_inbox.shape.steward import shape_steward_question, steward_detail, recommendation, GATE_LINE
from agent_inbox.canonical import canonical_json
from agent_inbox.clock import ts
from agent_inbox.model import ITEM_KEYS, option
from agent_inbox.readers.scanstate import parse_pass
from agent_inbox.readers.stewards import ItemRow, Ledger
from agent_inbox.vocab import REFUSALS

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090000.0
LINE = "Q nix-4: pin nixpkgs to 24.11: A pin, B follow unstable?"

def files(tmp_path, state_text=None):
    shutil.copytree(FIX / "conductor/nix-steward", tmp_path / "nix-steward")
    if state_text is not None:
        (tmp_path / "nix-steward/steward-state.json").write_text(state_text)
    return StewardReader(tmp_path).scan()["nix-steward"]

def session():
    return parse_session(json.loads((FIX / "catalog_list.json").read_text())[2], "hera", None)

def build(f, **kw):
    row = next(q for q in f.ledger.questions if q.q == "nix-4")
    args = dict(q_id="nix-4", row=row, qline=parse_q_line(LINE), page=None, detail=None, session=session(),
                positron_hosts=(), first_seen=T0)
    return shape_steward_question(f, **{**args, **kw})

def test_before_s2_s3_the_options_are_gated_and_d2_holds(tmp_path):
    item = build(files(tmp_path, "{}"))
    assert item["id"] == "stq:nix-steward:nix-4" and display_digest(item) == "988654db8b6f322e746397d2c9e1001a01aa50e4f8c1f898de6e6171b0e3dd53"
    assert [(o["key"], o["label"], o["enabled"], o["disabled_reason"]) for o in item["options"]] == [
        ("A", "pin", False, GATE_LINE), ("B", "follow unstable", False, GATE_LINE)]
    assert item["escapes"]["more"] == {"enabled": True, "via": "conductor", "reason": None}
    assert item["escapes"]["drop"] == {"enabled": False, "via": "conductor", "reason": GATE_LINE}
    assert (item["deadline"], item["default"]) == ("2026-11-08T17:00:00.000Z", {"text": "hold", "by_text": "17:00Z"})
    assert item["blocking"] == {"value": True, "how": "steward-items", "blocks": 1}
    assert (item["asker"]["title"], item["asker"]["steward"], item["asker"]["topic"]) == ("nix-steward", "nix-steward", "nix-config")

def test_ready_steward_enables_answers(tmp_path):
    item = build(files(tmp_path))
    assert all(o["enabled"] for o in item["options"]) and item["escapes"]["reply"]["via"] == "steward-condition"
    assert item["escapes"]["reply"]["enabled"] and item["risk"]["level"] == "routine"

def test_protection_unparsed_fails_closed_and_row_alone(tmp_path):
    f = files(tmp_path)
    row = dataclasses.replace(next(q for q in f.ledger.questions if q.q == "nix-4"), protected="perhaps")
    assert build(f, row=row)["risk"] == {"level": "protected", "rule": "steward-protection-unparsed", "context_word": None}
    lone = build(f, qline=None)
    assert lone["options"] == [] and lone["ask"] == "pin nixpkgs to 24.11" and lone["escapes"]["more"]["enabled"]

def test_detail_recommendation_and_still_open(tmp_path):
    response = "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.\n\n" + LINE
    detail = steward_detail(response, "nix-4")
    assert detail == "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A." and recommendation(detail) == "A"
    item = build(files(tmp_path), detail=detail, qline=parse_q_line("Q nix-4 still open 4h: pin nixpkgs to 24.11: A pin, B follow unstable?"))
    assert item["options"][0]["recommended"] and item["marks"]["still_open"] and item["context"] == detail
    assert recommendation("I recommend a pin") is None

def test_uncatalogued_steward_is_positron(tmp_path):
    assert build(files(tmp_path), session=None)["positron"] is True

def test_default_without_words_is_null(tmp_path):
    f = files(tmp_path)
    row = dataclasses.replace(next(q for q in f.ledger.questions if q.q == "nix-4"), default_by="17:00Z")
    item = build(f, row=row)
    assert (item["deadline"], item["default"]) == ("2026-11-08T17:00:00.000Z", None)

def test_steward_text_is_sanitized(tmp_path):
    item = build(files(tmp_path), detail="Use ghp_" + "A1b2C3d4" * 5 + "\u200b to pin.")
    assert item["context"] == "Use ghp_⟨masked 44⟩C3d4 to pin."


# Beyond the brief's tests: the rules of its Step 3 that those leave unpinned.

NEXT = "Q nix-5: seed the backlog: A seed, B wait?"  # another question's line, which a steward may end a turn with
# The scanner's page of the fixture's question, from its own conductor session (§12.4 B step 1).
PAGE = next(page for page in parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"],
                                        "America/Los_Angeles").pages if page.where == "local/conductor-nix-steward")
OPEN = {"enabled": True, "via": "conductor", "reason": None}


def nix4(f):
    return next(q for q in f.ledger.questions if q.q == "nix-4")


def test_the_item_whole(tmp_path):
    item = build(files(tmp_path))
    assert tuple(item) == ITEM_KEYS and canonical_json(item)  # every key of C1.1, and no float anywhere (C0.3)
    assert (item["kind"], item["source"], item["shape"], item["since"], item["state"], item["withheld"]) == (
        "poll", "steward", "derived", ts(T0), "open", False)
    assert item["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude",
                             "host": "hera", "group": "conductor", "conductor": "nix-steward",
                             "steward": "nix-steward", "topic": "nix-config"}
    assert item["positron"] is False and item["options"] == [option("A", "pin"), option("B", "follow unstable")]
    assert item["escapes"] == {"reply": {"enabled": True, "via": "steward-condition", "reason": None}, "chat": OPEN,
                               "more": OPEN, "drop": OPEN}
    # Without a page the item is still placed at its steward's own session (§4.3 row 11).
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": "nix-steward", "q_id": "nix-4", "discussion_ids": [], "request_id": None,
                              "dedupe_key": None, "location": "local/conductor-nix-steward"}
    # No detail: the context is the row's summary, as plain text.
    assert (item["ask"], item["context"], item["context_format"]) == (
        "pin nixpkgs to 24.11", "pin nixpkgs to 24.11", "plain")
    assert item["marks"] == {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False,
                             "returned": False}
    assert (item["time_sensitive"], item["command"], item["fingerprint"], item["form"], item["chat"]) == (
        {"value": False, "how": None}, None, None, None, None)


def test_a_page_brings_its_key_and_location_and_may_have_no_row(tmp_path):
    f = files(tmp_path)
    item = build(f, page=PAGE)
    assert (item["native"]["dedupe_key"], item["native"]["location"]) == (PAGE.key, "local/conductor-nix-steward")
    elsewhere = build(f, page=dataclasses.replace(PAGE, where="local/nix-steward"))
    assert elsewhere["native"]["location"] == "local/nix-steward"
    # A page whose question has no row: the line alone, with no default and no protection to read (§4.3 row 11).
    lone = build(f, row=None, page=dataclasses.replace(PAGE, where="local/conductor-nix\u200b-steward"))
    assert (lone["ask"], [o["label"] for o in lone["options"]]) == ("pin nixpkgs to 24.11", ["pin", "follow unstable"])
    assert (lone["deadline"], lone["default"], lone["context"], lone["context_format"]) == (None, None, None, None)
    assert lone["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert (lone["native"]["location"], lone["asker"]["host"], lone["blocking"]["blocks"]) == (
        "local/conductor-nix-steward", "hera", 1)
    assert build(f, row=None, detail="Why: the pin.")["context_format"] == "markdown"


def test_blocking_counts_the_waiting_rows_that_name_the_q_id_whole(tmp_path):
    # §4.5: an Items row in state blocked or waiting-john that names the q-id, in any cell, as a whole token.
    f = files(tmp_path)

    def ledger(*rows):  # each row its cells, slug, owner and state first
        return dataclasses.replace(f, ledger=Ledger(tuple(ItemRow(*row[:3], row) for row in rows), f.ledger.questions))

    named = ledger(("s1", "w", "blocked", "waits on nix-4"), ("s2", "w", "waiting-john", "John, nix-4."),
                   ("nix-4", "w", "waiting-john"), ("s4", "w", "blocked", "-", "(nix-4)"),
                   ("s5", "w", "blocked", "nix\u200b-4"), ("s6", "w", "blocked\u200b", "nix-4"),  # read as sanitized
                   ("s7", "w", "active", "nix-4"), ("s8", "w", "done", "nix-4"), ("s9", "w", "unclaimed", "nix-4"),
                   ("s10", "w", "blocked", "nix-40"), ("s11", "w", "blocked", "xnix-4"),
                   ("s12", "w", "blocked", "pre-nix-4"), ("s13", "w", "blocked", "nix-4-retry"),
                   ("s14", "w", "blocked", "from-nix-4_9c8b"), ("s15", "w", "blocked", "nix-4b"),
                   ("s16", "w", "blocked", "NIX-4"))
    assert build(named)["blocking"] == {"value": True, "how": "steward-items", "blocks": 6}
    assert build(ledger(("s1", "w", "active", "nix-4")))["blocking"] == {"value": False, "how": None, "blocks": None}
    # A ledger that cannot be read names nothing (Task 16 gives None for it, never an empty ledger).
    unread = shape_steward_question(dataclasses.replace(f, ledger=None), q_id="nix-4", row=nix4(f),
                                    qline=parse_q_line(LINE), page=None, detail=None, session=session(),
                                    positron_hosts=(), first_seen=T0)
    assert unread["blocking"] == {"value": False, "how": None, "blocks": None}


def test_risk_from_the_row_and_the_answers_words(tmp_path):
    f = files(tmp_path)
    protected = dataclasses.replace(nix4(f), protected="yes")
    assert build(f, row=protected)["risk"] == {"level": "protected", "rule": "steward-protected", "context_word": None}
    push = parse_q_line("Q nix-4: push the pin to origin: A push, B hold?")
    assert build(f, qline=push)["risk"] == {"level": "protected", "rule": "vocab:push", "context_word": None}
    assert build(f, row=protected, qline=push)["risk"]["rule"] == "steward-protected"  # the row's rule stands
    # `yes` and `no` only as written: any other cell is unparsed, and protected (§4.6: risk fails closed).
    for cell in ("Yes", "no.", "", "-", "yes, push"):
        assert build(f, row=dataclasses.replace(nix4(f), protected=cell))["risk"] == {
            "level": "protected", "rule": "steward-protection-unparsed", "context_word": None}
    # A word only the context holds protects nothing; it is the context's mark (C1.2), the context being the detail,
    # else the row's summary.
    assert build(f, detail="Then deploy it.")["risk"] == {"level": "routine", "rule": None, "context_word": "deploy"}
    deploy = dataclasses.replace(nix4(f), summary="pin nixpkgs, then deploy")
    assert build(f, row=deploy)["risk"] == {"level": "routine", "rule": None, "context_word": "deploy"}


def test_the_line_and_the_rows_cells_are_sanitized_before_they_are_read(tmp_path):
    f = files(tmp_path)
    line = parse_q_line("Q nix-4: pin\u200b with ghp_" + "A1b2C3d4" * 5 + ": A pin\u202e, B follow unstable?")
    item = build(f, qline=line)
    assert (item["ask"], [o["label"] for o in item["options"]]) == (
        "pin with ghp_⟨masked 44⟩C3d4", ["pin", "follow unstable"])
    # Each cell is sanitized before it is parsed: the stamp and the protection are read as the app would show them.
    odd = dataclasses.replace(nix4(f), protected="yes\u200b", default_by="hold 17:\u200b00Z",
                              summary="pin\u200b nixpkgs ghp_" + "A1b2C3d4" * 5)
    item = build(f, row=odd, qline=None)
    assert item["risk"] == {"level": "protected", "rule": "steward-protected", "context_word": None}
    assert (item["deadline"], item["default"]) == ("2026-11-08T17:00:00.000Z", {"text": "hold", "by_text": "17:00Z"})
    assert item["ask"] == item["context"] == "pin nixpkgs ghp_⟨masked 44⟩C3d4"


def test_the_default_and_its_deadline_from_the_rows_cell(tmp_path):
    f = files(tmp_path)
    for cell, deadline, default in (("hold", None, {"text": "hold", "by_text": None}), ("-", None, None),
                                    ("skip by 20261108T120000Z", "2026-11-08T12:00:00.000Z",
                                     {"text": "skip", "by_text": "20261108T120000Z"})):
        item = build(f, row=dataclasses.replace(nix4(f), default_by=cell))
        assert (item["deadline"], item["default"]) == (deadline, default)
    # `HH:MMZ` is the first such time at or after the item's `since`, which is `first_seen` (C1.1).
    later = build(f, first_seen=T0 + 86400)
    assert (later["since"], later["deadline"]) == (ts(T0 + 86400), "2026-11-09T17:00:00.000Z")


def test_a_steward_that_is_not_ready_is_gated_whatever_holds_it_back(tmp_path):
    # C8.5: a text_version of 1 or more, the steward's own text carrying its version line, and no `closed`.
    f = files(tmp_path)
    gated = {"enabled": False, "reason": GATE_LINE}
    for state in (dataclasses.replace(f.state, text_ok=False), parse_state('{"text_version": 0}'),
                  parse_state('{"text_version": 1, "closed": "20261108T000000Z"}')):
        item = build(dataclasses.replace(f, state=state))
        assert [(o["enabled"], o["disabled_reason"]) for o in item["options"]] == [(False, GATE_LINE)] * 2
        assert item["escapes"] == {"reply": {**gated, "via": "steward-condition"}, "chat": OPEN, "more": OPEN,
                                   "drop": {**gated, "via": "conductor"}}
    assert GATE_LINE + "." == REFUSALS["steward_not_ready"][1]  # C11.1's refusal of an answer says the same


def test_the_asker_without_its_session_and_on_a_positron_host(tmp_path):
    f = files(tmp_path)
    assert build(f, session=None)["asker"] == {"session_id": None, "title": "nix-steward", "tool": None,
                                               "host": "hera", "group": None, "conductor": "nix-steward",
                                               "steward": "nix-steward", "topic": "nix-config"}
    assert build(f, positron_hosts=("hera",))["positron"] is True
    assert build(f, positron_hosts=("clio",))["positron"] is False


def test_the_recommendation_is_the_details_and_marks_only_its_letter(tmp_path):
    f = files(tmp_path)
    assert [o["recommended"] for o in build(f, detail="I recommend B.")["options"]] == [False, True]
    assert not any(o["recommended"] for o in build(f, detail="Recommendation: D")["options"])  # no option D
    summary_only = build(f, row=dataclasses.replace(nix4(f), summary="recommend A"))  # no detail: no recommendation
    assert not any(o["recommended"] for o in summary_only["options"])


@pytest.mark.parametrize("text,letter", [
    ("I recommend B.", "B"), ("Recommended: C", "C"), ("RECOMMENDATION:  D", "D"), ("recommendation:\nA", "A"),
    ("I recommend A; others recommend B", "A"), ("recommend E", None), ("recommend Apple", None),
    ("recommend a", None), ("recommendation:A", None), ("no recommendation here", None), ("", None), (None, None)])
def test_recommendation(text, letter):
    assert recommendation(text) == letter


def test_an_empty_detail_is_no_detail(tmp_path):
    f = files(tmp_path)
    assert steward_detail(LINE, "nix-4") == ""  # the line, with nothing above it
    for detail in ("", " \n\t\n", "\u200b\n"):
        item = build(f, detail=detail)
        assert (item["context"], item["context_format"]) == ("pin nixpkgs to 24.11", "plain")


@pytest.mark.parametrize("response,detail", [
    (None, None), ("No question here.", None), ("Why.\n\n" + NEXT, None),  # no line, or another question's
    ("Why.\nQ nix-4: no options here?", None),  # a line that is no Q line
    ("Why.\n\n" + LINE + "\n\n" + NEXT, "Why."),  # a line below it is not its detail
    ("First.\n" + LINE + "\nThen.\n\n" + LINE, "First.\n" + LINE + "\nThen."),  # above its last line
    ("Why.\nQ nix-4 still open 4h: pin nixpkgs to 24.11: A pin, B follow unstable?", "Why."),  # the 4-hour form
    ("\n\n  indented\n\nmore  \n \n" + LINE + "\n", "  indented\n\nmore  "),  # blank lines at either end only
    ("Why.\r\n\r\n" + LINE + "\r\n", "Why."),
    ("One.\u2028Two.\u2028" + LINE, "One.\u2028Two."),  # a line as splitlines reads one, its ending kept
])
def test_steward_detail(response, detail):
    assert steward_detail(response, "nix-4") == detail


@pytest.mark.parametrize("name,q_id", [("Nix-steward", "nix-4"), ("nix-stewards", "nix-4"), ("nix steward", "nix-4"),
                                       ("nix-steward", "nix-0"), ("nix-steward", "NIX-4"), ("nix-steward", "nix 4"),
                                       ("nix-steward", "nix-4\u200b"), ("nix-steward", "4")])
def test_an_id_outside_c0_5_is_refused(tmp_path, name, q_id):
    # C0.5: an item's id names it in URL paths as it stands, so a name or a q-id outside its alphabet makes no item.
    with pytest.raises(ValueError):
        build(dataclasses.replace(files(tmp_path), name=name), q_id=q_id)


def test_a_question_needs_its_row_or_its_line(tmp_path):
    with pytest.raises(ValueError):
        build(files(tmp_path), row=None, qline=None)
