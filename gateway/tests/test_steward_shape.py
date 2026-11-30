# gateway/tests/test_steward_shape.py
import dataclasses, json, shutil
from pathlib import Path
import pytest
from agent_inbox.readers.stewards import StewardReader, parse_q_line, parse_state
from agent_inbox.readers.catalog import parse_session
from agent_inbox.model import display_digest
from agent_inbox.shape.steward import shape_steward_question, steward_detail, recommendation, GATE_LINE
from agent_inbox.shape.steward import steward_line_and_detail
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
    # Amended for the coordinator's ruling on Task 26 (in 30c): native's `kind`, a page's kind.
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": "nix-steward", "q_id": "nix-4", "discussion_ids": [], "request_id": None,
                              "dedupe_key": None, "location": "local/conductor-nix-steward", "kind": None}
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
    # A page from any other pane, one that the sanitizer would make the steward's own included, is refused (the
    # coordinator's ruling on Task 21, the shaper's inputs; SEC-5; test_the_shaper_refuses_inputs_...).
    # A page whose question has no row: the line alone, with no default and no protection to read (§4.3 row 11).
    lone = build(f, row=None, page=PAGE)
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
    # `HH:MMZ` is the first such time at or after the question was asked, its row's `since` as the latest such time at
    # or before the item's `since`, `first_seen` (C1.1; amended for M10 of the whole-branch review).
    later = build(f, first_seen=T0 + 86400)
    assert (later["since"], later["deadline"]) == (ts(T0 + 86400), "2026-11-09T17:00:00.000Z")


@pytest.mark.parametrize("since,deadline", [
    ("22:10Z", "2026-11-07T22:15:00.000Z"),  # asked at 22:10Z: its 22:15Z is that day's, past once first seen
    ("22:18Z", "2026-11-08T22:15:00.000Z"),  # asked at 22:18Z: the next 22:15Z
    ("soon", "2026-11-08T22:15:00.000Z"), ("-", "2026-11-08T22:15:00.000Z")])  # no time: from the first sight
def test_a_defaults_hh_mm_counts_from_when_the_question_was_asked(tmp_path, since, deadline):
    # M10 of the whole-branch review: a question first seen after its `HH:MMZ`, on a first start, after a restart or
    # for a page the gateway missed, keeps its own day's deadline, not one a day later.
    f = files(tmp_path)
    row = dataclasses.replace(next(q for q in f.ledger.questions if q.q == "nix-4"), since=since,
                              default_by="hold by 22:15Z")
    item = build(f, row=row, first_seen=T0)  # first seen at 22:20Z
    assert item["deadline"] == deadline and item["default"] == {"text": "hold", "by_text": "22:15Z"}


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
    # The whole-branch review's F18: a steward that warns against an option makes it no one-gesture answer.
    warned = build(f, detail="I don't recommend A; B is safer.")
    assert not any(o["recommended"] for o in warned["options"])


@pytest.mark.parametrize("text,letter", [
    ("I recommend B.", "B"), ("Recommended: C", "C"), ("RECOMMENDATION:  D", "D"), ("recommendation:\nA", "A"),
    # amended for the whole-branch review's F18: two letters recommended is no star (Task 20's precedent: a star only
    # where exactly one option is marked)
    ("I recommend A; others recommend B", None), ("recommend E", None), ("recommend Apple", None),
    ("recommend a", None), ("recommendation:A", None), ("no recommendation here", None), ("", None), (None, None),
    # F18: a recommendation that its own clause negates names no option, in any of the negations' forms
    ("I don't recommend A; B is safer.", None), ("Not recommended: A (it rewrites the lock). B holds.", None),
    ("We cannot recommend A without a review.", None), ("I would not recommend B here. My recommendation: A.", "A"),
    ("No recommendation: A and B are equal.", None), ("I don\u2019t recommend A", None),
    ("I do not recommend C.", None), ("I never recommend D", None), ("Neither recommended: A nor B", None),
    ("Nor would I recommend B", None), ("I can't recommend A. Recommended: B", "B"),
    ("A is fast; I recommend B.", "B"), ("Not A. I recommend B.", "B")])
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


# The coordinator's rulings on Task 21 (applied in Task 25c): an unreadable ledger fails closed, the shaper checks that
# its inputs are its question's, Reply needs a letter, and the title and the topic are served sanitized.

UNPARSED = {"level": "protected", "rule": "steward-protection-unparsed", "context_word": None}
NOT_BLOCKING = {"value": False, "how": None, "blocks": None}
NEEDS_PANE = {"enabled": False, "via": "steward-condition", "reason": "The inbox cannot answer this yet: the director's router is not approved"}


def test_an_unreadable_ledger_fails_closed(tmp_path):
    # Design §4.6: risk fails closed. With the ledger unread, a question paged with no row is protected as one whose
    # protection cannot be parsed; its deadline and default are not known, and no Items row is known to wait on it.
    f = files(tmp_path)
    unread = dataclasses.replace(f, ledger=None)

    def paged(steward, **kw):  # the question as the engine shapes it from its page alone: no row to give
        args = dict(q_id="nix-4", row=None, qline=parse_q_line(LINE), page=PAGE, detail=None, session=session(),
                    positron_hosts=(), first_seen=T0)
        return shape_steward_question(steward, **{**args, **kw})

    for page in (PAGE, None):
        item = paged(unread, page=page)
        assert item["risk"] == UNPARSED
        assert (item["deadline"], item["default"], item["blocking"]) == (None, None, NOT_BLOCKING)
    # Only a ledger that was read, and lacks the row, says that the question has no protection to read.
    read = paged(f)
    assert read["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert (read["deadline"], read["default"], read["blocking"]["blocks"]) == (None, None, 1)
    # A word of the answer still raises an unparsed floor no further than protected, under the floor's rule.
    push = parse_q_line("Q nix-4: push the pin to origin: A push, B hold?")
    assert paged(unread, qline=push)["risk"] == UNPARSED


@pytest.mark.parametrize("change", [
    dict(qline=parse_q_line(NEXT)),  # another question's line
    dict(row="nix-5"),  # another question's row
    dict(page="local/nix-steward"),  # a Q line from a pane other than the steward's own (SEC-5)
    dict(page="local/conductor-nix-stewards"),
    dict(page="local/conductor-nix\u200b-steward"),  # the location as the scanner wrote it, not as it is served
    dict(page="andoria-08/conductor-nix-steward"),
])
def test_the_shaper_refuses_inputs_that_are_not_its_questions(tmp_path, change):
    f = files(tmp_path)
    if "row" in change:
        change = dict(row=next(q for q in f.ledger.questions if q.q == change["row"]))
    if "page" in change:
        change = dict(page=dataclasses.replace(PAGE, where=change["page"]))
    with pytest.raises(ValueError):
        build(f, **change)


def test_reply_needs_a_letter(tmp_path):
    # Reply sends `<q-id> <letter> <condition>`: a question with no options has no letter to give it.
    f = files(tmp_path)
    lone = build(f, qline=None)
    assert (lone["options"], lone["escapes"]["reply"]) == ([], NEEDS_PANE)
    assert lone["escapes"]["more"] == {"enabled": True, "via": "conductor", "reason": None}
    assert lone["escapes"]["drop"] == {"enabled": True, "via": "conductor", "reason": None}
    gated = build(dataclasses.replace(f, state=parse_state("{}")), qline=None)  # whatever its steward has read
    assert gated["escapes"]["reply"] == NEEDS_PANE and gated["escapes"]["drop"]["reason"] == GATE_LINE
    assert build(f)["escapes"]["reply"] == {"enabled": True, "via": "steward-condition", "reason": None}


def test_the_title_and_the_topic_are_served_sanitized(tmp_path):
    # A C0.5 name can hold what the sanitizer masks: the id, native.steward, asker.steward and asker.conductor carry
    # the name verbatim, and the two texts the app shows as text are sanitized as every served string is (C0.4).
    f = dataclasses.replace(files(tmp_path), name="sk-abcdefghijklmnopqrstuvwxyz-steward",
                            channel="xoxb-nix-config-topic")
    page = dataclasses.replace(PAGE, where="local/conductor-sk-abcdefghijklmnopqrstuvwxyz-steward")
    item = build(f, page=page)
    assert item["id"] == "stq:sk-abcdefghijklmnopqrstuvwxyz-steward:nix-4"
    assert (item["asker"]["title"], item["asker"]["topic"]) == ("sk-a⟨masked 37⟩ward", "xoxb⟨masked 21⟩opic")
    assert item["asker"]["steward"] == item["asker"]["conductor"] == item["native"]["steward"] == f.name
    assert build(dataclasses.replace(f, channel=None))["asker"]["topic"] is None


@pytest.mark.parametrize("response,line,detail", [
    (None, None, ""), ("No question here.", None, ""), ("Why.\n\n" + NEXT, None, ""),  # none, or another question's
    ("A pins nixpkgs to 24.11; B follows unstable. My recommendation: A.\n\n" + LINE, LINE,
     "A pins nixpkgs to 24.11; B follows unstable. My recommendation: A."),
    (LINE, LINE, ""),  # the line with nothing above it
    ("First.\n" + LINE + "\nThen.\n\n" + LINE, LINE, "First.\n" + LINE + "\nThen."),  # its last line
    ("Why.\nQ nix-4 still open 4h: pin nixpkgs to 24.11: A pin, B follow unstable?",
     "Q nix-4 still open 4h: pin nixpkgs to 24.11: A pin, B follow unstable?", "Why."),
])
def test_the_line_and_the_detail_of_a_question_in_the_last_response(response, line, detail):
    # The engine takes both from one scan (the coordinator's ruling on Task 21): the line found, the detail above it.
    assert steward_line_and_detail(response, "nix-4") == (None if line is None else parse_q_line(line), detail)
    assert steward_detail(response, "nix-4") == (None if line is None else detail)  # the detail alone, as before


def test_a_word_in_one_option_alone_protects_a_steward_question(tmp_path):
    # M56: the steward shaper hands its options to assess: the line's ask and the row's summary hold no word of VOCAB,
    # option A's words alone hold `push`.
    item = build(files(tmp_path), qline=parse_q_line("Q nix-4: settle the pin: A push it to origin, B hold?"))
    assert (item["ask"], [o["label"] for o in item["options"]]) == ("settle the pin", ["push it to origin", "hold"])
    assert item["risk"] == {"level": "protected", "rule": "vocab:push", "context_word": None}
