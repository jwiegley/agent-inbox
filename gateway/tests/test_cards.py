# gateway/tests/test_cards.py
import copy, dataclasses, json
from pathlib import Path
import pytest
from agent_inbox.model import display_doc, display_digest
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.readers.catalog import parse_session
from agent_inbox.copycaps import NONE, Capabilities
from agent_inbox.shape.cards import classify, labels_match, join_claude, shape_card
from agent_inbox.shape import cards, escapes, risk
from agent_inbox.shape.escapes import is_always_allow
from tests.helpers import MENU, router_row

FIX = Path(__file__).parent / "fixtures"
TRANSCRIPT = json.loads((FIX / "transcript_menu.json").read_text())
SESSION = parse_session(json.loads((FIX / "catalog_list.json").read_text())[0], "hera", None)

# Every `shape_card(...)` call in this file but the escapes' own passes `caps=R1R2`, the slice-1 copy's markers, so that
# slice 1's expectations hold; `shape_card`'s own default stays NONE, failing closed (C8.9).
R1R2 = Capabilities(True, True, False, False)
R6 = Capabilities(True, True, True, False)
R8 = Capabilities(True, True, True, True)  # one-time answers (APP_ONE_TIME), as the director's landing candidate
R8_CHAT = Capabilities(True, True, True, True, True)  # and No, then chat, its own capability (Task 8's ruling)
OFF = {"enabled": False, "via": None, "reason": "The inbox cannot answer this yet: the director's router is not approved"}

def row(**kw):
    return RouterRow(**router_row(**kw))

def test_claude_menu_from_the_transcript():
    item = shape_card(row(), join=join_claude(row().snapshot, TRANSCRIPT), session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["id"], item["kind"], item["source"], item["state"], item["stream"]) == ("qna:2b3b5c56de32", "poll", "menu", "open", None)
    assert item["ask"] == "Which policy should be used for this evaluation?"
    assert [(o["key"], o["label"], o["description"], o["recommended"], o["enabled"]) for o in item["options"]] == [
        ("1", "Strict", "Reject skipped lanes.", True, True), ("2", "Permissive", "Report skipped lanes.", False, True)]
    assert item["native"]["tool_use_id"] == "toolu_01HxQ3sV9cK2mN8bR4tY7wZp" and item["native"]["question_index"] == 0
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["escapes"]["reply"] == {"enabled": False, "via": None, "reason": "The inbox cannot answer this yet: the director's router is not approved"}
    assert item["since"] == "2026-11-07T22:08:10.000Z" and item["marks"]["needs_pane"] is None
    assert item["asker"]["title"] == "ares-pipeline" and item["positron"] is False and item["context_format"] == "pane"

def test_labels_differ_fails_closed():
    other = copy.deepcopy(TRANSCRIPT)
    other["pending_questions"][0]["questions"][0]["options"][1]["label"] = "Lenient"
    join = join_claude(row().snapshot, other)
    item = shape_card(row(), join=join, session=SESSION, positron_hosts=(), caps=R1R2)
    assert not join.ok and item["marks"]["needs_pane"] == "Labels differ: answer at the terminal"
    assert all(not o["enabled"] for o in item["options"])
    twice = copy.deepcopy(TRANSCRIPT)
    twice["pending_questions"].append(copy.deepcopy(twice["pending_questions"][0]))
    assert not join_claude(row().snapshot, twice).ok

@pytest.mark.parametrize("shown,pane,ok", [("File (2) only", "File (2) only (Recommended)", True),
    ("Both files — one migration", "Both files", True), ("Both", "Both files", False), ("Keep  it", "Keep it", True)])
def test_label_rule(shown, pane, ok):
    assert labels_match(shown, pane) is ok

@pytest.mark.parametrize("snapshot,expected", [
    ({"command_permission": True, "confirmation": True, "options": {"1": "Yes", "2": "No"}}, ("permission", "yesno")),
    ({"reply_mode": "text", "tool": "pi", "options": {"1": "Yes", "2": "No"}}, ("prose-yesno", "yesno")),
    ({"confirmation": True, "options": {"1": "Submit answers", "2": "Cancel"}}, ("review", "yesno")),
    ({"tool": "pi", "confirmation": True, "options": {"1": "Confirm — create this goal now ★",
      "2": "Continue chatting — keep refining", "3": "Cancel — discard this draft"}}, ("goal-draft", "yesno")),
    ({"tool": "codex", "options": {"1": "a", "2": "b", "3": "c"}}, ("menu", "poll"))])
def test_classify(snapshot, expected):
    assert classify(snapshot) == expected

def test_permission_and_prose_yesno_risk():
    perm = row(snapshot={"body": " Bash command\n\n   rm -rf build\n\n Do you want to proceed?\n\n1. Yes\n2. No",
                         "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
                         "confirmation": True, "command_permission": True, "fingerprint": "a" * 64})
    item = shape_card(perm, join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["kind"], item["risk"]["level"], item["risk"]["rule"]) == ("yesno", "protected", "vocab:rm -rf")
    assert "rm -rf build" in item["command"]["text"] and item["command"]["clipped"] is False
    assert (item["marks"]["needs_pane"], item["native"]["question_index"]) == ("Answer at the terminal", 0)
    prose = row(snapshot={"body": "Should I run the tests?\n\n1. Yes\n2. No", "question": "Should I run the tests?",
                          "options": {"1": "Yes", "2": "No"}, "selected": 1, "tool": "claude", "reply_mode": "text",
                          "fingerprint": "b" * 64})
    item = shape_card(prose, join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["risk"]["level"], item["risk"]["rule"], item["blocking"]["value"]) == ("risky", "prose-yesno", False)
    assert item["native"]["question_index"] == 0

def test_custom_choice_option_needs_the_pane():
    pi = row(snapshot={"body": "", "question": "Which branch?", "options": {"1": "Main", "2": "Use the other branch"},
                       "selected": 1, "tool": "pi", "fingerprint": "c" * 64})
    item = shape_card(pi, join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert item["options"][1]["enabled"] is False and item["options"][1]["disabled_reason"] == "This option needs the terminal."
    assert item["native"]["question_index"] == 0

def test_text_is_sanitized_before_shaping():
    codex = row(snapshot={"body": "Token ghp_" + "A1b2C3d4" * 5, "question": "Ship\u200b it?", "options": {"1": "Yes", "2": "No"},
                          "selected": 1, "tool": "codex", "fingerprint": "e" * 64})
    item = shape_card(codex, join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["ask"], item["context"]) == ("Ship it?", "Token ghp_⟨masked 44⟩C3d4")

def test_form_steps_and_review():
    two = copy.deepcopy(TRANSCRIPT)
    q2 = {"question": "Which records?", "header": "Records", "multiSelect": False,
          "options": [{"label": "All", "description": ""}, {"label": "New", "description": ""}]}
    two["pending_questions"][0]["questions"].append(q2)
    first = shape_card(row(), join=join_claude(row().snapshot, two), session=SESSION, positron_hosts=(), caps=R1R2)
    assert first["form"] == {"step": 1, "steps": 3, "review": False}
    review = row(id="3c4d5e6f7a8b", snapshot={"body": "", "question": "Ready to submit your answers?",
                 "options": {"1": "Submit answers", "2": "Cancel"}, "selected": 1, "confirmation": True, "fingerprint": "d" * 64})
    item = shape_card(review, join=join_claude(review.snapshot, two, review=True), session=SESSION, positron_hosts=(), caps=R1R2,
                      first_id="2b3b5c56de32", first_created=1794089290.0)
    assert item["id"] == "qna:2b3b5c56de32" and item["native"]["router_id"] == "3c4d5e6f7a8b"
    assert item["form"] == {"step": 3, "steps": 3, "review": True} and item["native"]["question_index"] == 2


# Beyond the brief's tests: the rules of its Step 3 that those leave unpinned.

PANE = {"enabled": False, "via": None, "reason": "The inbox cannot answer this yet: the director's router is not approved"}
TWO = copy.deepcopy(TRANSCRIPT)  # a form of two questions, then its review
TWO["pending_questions"][0]["questions"].append(
    {"question": "Which records?", "header": "Records", "multiSelect": False,
     "options": [{"label": "All", "description": ""}, {"label": "New", "description": ""}]})
REVIEW = {"body": "", "question": "Ready to submit your answers?", "options": {"1": "Submit answers", "2": "Cancel"},
          "selected": 1, "confirmation": True, "fingerprint": "d" * 64}
PI_GOAL = {"body": "Confirm Goal Draft\n\n1. Confirm — create this goal now ★\n2. Continue chatting — keep refining\n"
                   "3. Cancel — discard this draft", "question": "Confirm Goal Draft",
           "options": {"1": "Confirm — create this goal now ★", "2": "Continue chatting — keep refining",
                       "3": "Cancel — discard this draft"}, "selected": 1, "tool": "pi", "confirmation": True,
           "fingerprint": "f" * 64}


def transcript_of(question, labels):
    """A `question` result whose one pending call asks `question` with `labels`, each described by its own words."""
    return {"outcome": "pending", "pending_questions": [{"tool_use_id": "toolu_x", "questions": [
        {"question": question, "options": [{"label": label, "description": f"About {label}."} for label in labels]}]}]}


def menu_snapshot(question, labels):
    """A Claude menu's snapshot: `labels` keyed from 1, then the menu's two escapes."""
    options = {str(key): label for key, label in enumerate([*labels, "Type something.", "Chat about this"], 1)}
    return {"body": question, "question": question, "options": options, "selected": 1, "fingerprint": "9" * 64}


def test_the_escape_rules_are_shape_risks_own():
    # Ruling s1120-8: imported, never copied, so that the cards and the risk report drop the same options.
    assert cards.ESCAPES is risk.ESCAPES and cards.norm_label is risk.norm_label and cards.is_escape is risk.is_escape


def test_the_transcript_fixture_is_menus():
    question = TRANSCRIPT["pending_questions"][0]["questions"][0]
    assert all(o["label"] in MENU and o["description"] in MENU for o in question["options"])
    assert all(label in MENU for label in row().snapshot["options"].values())  # router_row's snapshot is MENU's


def test_a_claude_menu_needs_its_join():
    # §4.9: answerable only while the join holds. No join, or one made for a review step, is no join.
    for join in (None, join_claude(REVIEW, TWO, review=True)):
        item = shape_card(row(), join=join, session=SESSION, positron_hosts=(), caps=R1R2)
        assert item["marks"]["needs_pane"] == "Labels differ: answer at the terminal"
        assert [(o["label"], o["description"], o["recommended"], o["enabled"], o["disabled_reason"]) for o in item["options"]] == [
            ("Strict (Recommended)", None, False, False, "Labels differ: answer at the terminal"),
            ("Permissive", None, False, False, "Labels differ: answer at the terminal")]
        assert (item["native"]["question_index"], item["native"]["tool_use_id"], item["form"]) == (0, None, None)
    # A review step needs its join too.
    item = shape_card(row(id="3c4d5e6f7a8b", snapshot=REVIEW), join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert item["marks"]["needs_pane"] == "Labels differ: answer at the terminal" and item["form"] is None


def test_a_later_tab_joins_by_its_own_question():
    tab = row(id="4d5e6f7a8b9c", created=1794089350.0, snapshot=menu_snapshot("Which records?", ["All", "New"]))
    join = join_claude(tab.snapshot, TWO)
    assert (join.ok, join.question_index, join.steps, join.labels, join.descriptions, join.recommended) == (
        True, 1, 3, ("All", "New"), (None, None), None)
    item = shape_card(tab, join=join, session=SESSION, positron_hosts=(), caps=R1R2, first_id="2b3b5c56de32",
                      first_created=1794089290.0)
    assert (item["id"], item["native"]["router_id"], item["since"]) == ("qna:2b3b5c56de32", "4d5e6f7a8b9c",
                                                                         "2026-11-07T22:08:10.000Z")
    assert item["form"] == {"step": 2, "steps": 3, "review": False}
    # A call of one question is no form.
    single = join_claude(row().snapshot, TRANSCRIPT)
    assert single.steps is None and shape_card(row(), join=single, session=SESSION, positron_hosts=(), caps=R1R2)["form"] is None


def test_the_join_compares_what_r1_compares():
    # The pane shows only the first line of a label that wrapped (C8.2); the item shows the transcript's whole.
    wrapped = join_claude(menu_snapshot("Which?", ["Both files", "Neither"]),
                          transcript_of("Which?", ["Both files — one migration", "Neither"]))
    assert (wrapped.ok, wrapped.labels) == (True, ("Both files — one migration", "Neither"))
    # A label the sanitizer changes would be refused by R1, which compares the label as served with the pane's.
    secret = "Use password=not-a-real-one"
    masked = join_claude(menu_snapshot("Which?", [secret, "Neither"]), transcript_of("Which?", [secret, "Neither"]))
    assert not masked.ok
    item = shape_card(row(snapshot=menu_snapshot("Which?", [secret, "Neither"])), join=masked, session=SESSION,
                      positron_hosts=(), caps=R1R2)
    assert item["options"][0]["label"] == "Use password=⟨masked 14⟩" and not item["options"][0]["enabled"]
    # Labels in another number or order join nothing.
    assert not join_claude(menu_snapshot("Which?", ["A", "B"]), transcript_of("Which?", ["A", "B", "C"])).ok
    assert not join_claude(menu_snapshot("Which?", ["A", "B"]), transcript_of("Which?", ["B", "A"])).ok
    assert not join_claude(menu_snapshot("Which?", ["A", "B"]), transcript_of("What?", ["A", "B"])).ok
    # The question's text is compared as C8.2 normalizes it: its white space, line breaks included.
    assert join_claude(menu_snapshot("Which  one is it?", ["A", "B"]), transcript_of("Which\none is it? ", ["A", "B"])).ok


def test_custom_choice_is_read_from_the_pane_label():
    # R1 tests the label as the router stored it, so a choice it refuses stays disabled however the item shows it.
    pi = row(snapshot={"body": "", "question": "Which build?", "options": {"1": "Main", "2": "Use password=custom-build"},
                       "selected": 1, "tool": "pi", "fingerprint": "c" * 64})
    choice = shape_card(pi, join=None, session=SESSION, positron_hosts=(), caps=R1R2)["options"][1]
    assert (choice["label"], choice["enabled"], choice["disabled_reason"]) == (
        "Use password=⟨masked 12⟩", False, "This option needs the terminal.")
    # A wrapped label matches at a word, not inside one.
    assert not labels_match("Both filesystems", "Both files") and labels_match("Both files (Recommended)", "Both files")


def test_a_pi_boxs_own_hint_of_a_folded_context_is_no_part_of_the_cards_ask():
    # pi-ask-user draws `Context (N lines) \u2014 ctrl+e expand` under a question whose context it folded away
    # (its `buildContextDisplayLines`); the scanner reads the line as the question's end.
    def asked(question, **more):
        snap = {"body": "", "question": question, "options": {"1": "Yes", "2": "No"}, "selected": 1, "tool": "pi",
                "fingerprint": "c" * 64, **more}
        return shape_card(row(snapshot=snap), join=None, session=None, positron_hosts=())["ask"]
    hint = "Context (6 lines) \u2014 ctrl+e expand"
    assert asked(f"Resume from checkpoint 217? {hint}") == "Resume from checkpoint 217?"
    assert asked(f"Resume from checkpoint 217?\n{hint}\n") == "Resume from checkpoint 217?"
    for key in ("ctrl+x", "ctrl+y"):                                 # the keys it falls back to
        assert asked(f"Resume? Context (12 lines) \u2014 {key} expand") == "Resume?"
    assert asked("Resume? Context (4 lines) - ctrl+e expand") == "Resume?"   # a dash that a terminal made plain
    # Only that line, only at the end, only on a Pi card.
    assert asked(f"{hint}") == hint                                  # nothing else would be left: it is kept
    assert asked(f"Is {hint} the hint? Yes") == f"Is {hint} the hint? Yes"
    assert asked("Expand the Context (6 lines)?") == "Expand the Context (6 lines)?"
    assert asked(f"Resume? {hint}", tool="claude") == f"Resume? {hint}"
    assert asked(f"Resume? {hint}", tool="codex") == f"Resume? {hint}"


def test_one_recommended_option_is_marked():
    both = join_claude(menu_snapshot("Which?", ["A (Recommended)", "B (Recommended)"]),
                       transcript_of("Which?", ["A (Recommended)", "B (Recommended)"]))
    assert (both.ok, both.labels, both.recommended) == (True, ("A", "B"), None)
    one = join_claude(menu_snapshot("Which?", ["A", "B"]), transcript_of("Which?", ["A", "B  (Recommended) "]))
    assert (one.ok, one.labels, one.recommended) == (True, ("A", "B"), 1)


def test_join_failures():
    assert not join_claude(REVIEW, TRANSCRIPT, review=True).ok  # one question: no form to review
    forms = copy.deepcopy(TWO)
    forms["pending_questions"].append({**copy.deepcopy(TWO["pending_questions"][0]), "tool_use_id": "toolu_y"})
    assert not join_claude(REVIEW, forms, review=True).ok  # two forms: which one is not known
    snapshot = row().snapshot
    for result in ({"outcome": "held", "reason": "launcher_failed"}, {"pending_questions": "none"},
                   {"pending_questions": [{"tool_use_id": "t", "questions": "none"}]},
                   {"pending_questions": [{"questions": TRANSCRIPT["pending_questions"][0]["questions"]}]},
                   {"pending_questions": [{"tool_use_id": "t", "questions": [
                       {"question": snapshot["question"], "options": [{"label": 7, "description": ""}]}]}]}):
        assert join_claude(snapshot, result) == cards.JoinResult(False, None, None, None, (), (), None)


def test_asker_from_the_row_and_the_host_from_the_location():
    remote = row(location="andoria-08/glm-5.2", identity={
        "session": "c3d4e5f6-1794010000", "target": "glm-5.2", "thread": "11111111-2222-4333-8444-555555555555",
        "host": "andoria-08", "remote": "andoria-08", "pane": "%3:9:$2", "tool": "codex", "runtime": "codex"},
        snapshot={"body": "", "question": "Which?", "options": {"1": "a", "2": "b"}, "selected": 1, "tool": "codex",
                  "fingerprint": "e" * 64})
    item = shape_card(remote, join=None, session=None, positron_hosts=(), caps=R1R2)
    assert item["asker"] == {"session_id": "c3d4e5f6-1794010000", "title": "glm-5.2", "tool": "codex",
                             "host": "andoria-08", "group": None, "conductor": None, "steward": None, "topic": None}
    assert item["positron"] is True and item["native"]["location"] == "andoria-08/glm-5.2"  # the catalog lacks it
    # With the catalog's session, the asker is the session's but for its host, which is the location's.
    item = shape_card(row(location="clio/ares-pipeline"), join=join_claude(row().snapshot, TRANSCRIPT),
                      session=SESSION, positron_hosts=("clio",), caps=R1R2)
    assert item["asker"] == {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "tool": "claude",
                             "host": "clio", "group": "my-sessions", "conductor": None, "steward": None, "topic": None}
    assert item["positron"] is True  # clio is a Positron-only host here
    # A Claude card's identity names no tool (C8.1); an identity's session that is no agent-deck id names no session.
    item = shape_card(row(identity={"session": "not a session id", "target": "ares-pipeline"}),
                      join=join_claude(row().snapshot, TRANSCRIPT), session=None, positron_hosts=(), caps=R1R2)
    assert (item["asker"]["session_id"], item["asker"]["tool"], item["asker"]["host"]) == (None, "claude", "hera")


def test_session_strings_are_sanitized():
    titled = dataclasses.replace(SESSION, title="ares\u200b-pipeline")
    for session in (titled, None):
        item = shape_card(row(location="local/ares\u200b-pipeline"), join=join_claude(row().snapshot, TRANSCRIPT),
                          session=session, positron_hosts=(), caps=R1R2)
        assert (item["asker"]["title"], item["native"]["location"]) == ("ares-pipeline", "local/ares-pipeline")
    labelled = copy.deepcopy(TRANSCRIPT)
    labelled["pending_questions"][0]["questions"][0]["options"][1]["description"] = "Report\u200b with ghp_" + "A1b2C3d4" * 5
    item = shape_card(row(), join=join_claude(row().snapshot, labelled), session=SESSION, positron_hosts=(), caps=R1R2)
    assert item["options"][1]["description"] == "Report with ghp_⟨masked 44⟩C3d4"
    # An escape is told by its sanitized label, so an invisible character cannot pass one off as an option.
    hidden = row(snapshot={"body": "", "question": "Which?", "options": {"1": "a", "2": "Chat\u200b about this"},
                           "selected": 1, "tool": "codex", "fingerprint": "e" * 64})
    assert [o["key"] for o in shape_card(hidden, join=None, session=SESSION, positron_hosts=(), caps=R1R2)["options"]] == ["1"]


def test_goal_draft_escapes_and_a_menu_yesno():
    item = shape_card(row(snapshot=PI_GOAL), join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["kind"], item["source"], [o["key"] for o in item["options"]]) == ("yesno", "goal-draft", ["1", "3"])
    assert all(o["enabled"] for o in item["options"]) and item["marks"]["needs_pane"] is None
    assert item["escapes"] == {"reply": PANE, "chat": PANE, "more": None, "drop": None}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None} and item["native"]["question_index"] == 0
    assert classify({"options": {"1": "Yes, ship it", "2": "No", "3": "Type something.", "4": "Chat about this"}}) == (
        "menu", "yesno")
    assert classify({"options": {"1": "Allow once", "2": "Deny"}}) == ("menu", "yesno")
    assert classify({"options": {"1": "Yesterday's build", "2": "Nothing new"}}) == ("menu", "poll")  # words, not prefixes
    assert classify({"options": {"1": "No", "2": "Yes"}}) == ("menu", "poll")
    assert classify({"options": {"1": "Yes", "2": "No", "3": "Later"}}) == ("menu", "poll")
    assert classify({"options": {"1": "Yes", "2": "Nothing new"}}) == ("menu", "poll")
    assert classify({"options": {"1": "\u200bYes", "2": "No"}}) == ("menu", "yesno")  # the labels as sanitized
    assert classify({"tool": "pi", "options": {"1": "Submit these answers"}}) == ("review", "yesno")
    # A goal draft is Pi's confirmation whose first option is the word Confirm.
    assert classify({"confirmation": True, "options": {"1": "Confirm", "2": "Cancel"}}) == ("menu", "yesno")
    assert classify({"tool": "pi", "confirmation": True, "options": {"1": "Confirmations", "2": "Cancel"}}) == (
        "menu", "poll")


def test_every_card_has_a_digest_document():
    # C5.1: `router` for every router card, its question_index never null (F8); `command` for a permission dialog only.
    perm = {"body": " Bash command\n\n   rm -rf build\n\n Do you want to proceed?\n\n1. Yes\n2. No",
            "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
            "confirmation": True, "command_permission": True, "fingerprint": "a" * 64}
    prose = {"body": "Shall I?\n\n1. Yes\n2. No", "question": "Shall I?", "options": {"1": "Yes", "2": "No"},
             "selected": 1, "tool": "claude", "reply_mode": "text", "fingerprint": "b" * 64}
    codex = {"body": "", "question": "Which?", "options": {"1": "a", "2": "b"}, "selected": 1, "tool": "codex",
             "fingerprint": "c" * 64}
    shaped = [shape_card(row(), join=join_claude(row().snapshot, TRANSCRIPT), session=SESSION, positron_hosts=(), caps=R1R2)]
    shaped += [shape_card(row(snapshot=snapshot), join=None, session=SESSION, positron_hosts=(), caps=R1R2)
               for snapshot in (perm, prose, codex, PI_GOAL)]
    shaped.append(shape_card(row(snapshot=REVIEW), join=join_claude(REVIEW, TWO, review=True), session=SESSION,
                             positron_hosts=(), caps=R1R2))
    for item, fingerprint in zip(shaped, ("20a2305e9e8d16aa448b531c013fe6263a7d72d9fd6b0b3f09c886508c10c3fe", "a" * 64,
                                          "b" * 64, "c" * 64, "f" * 64, "d" * 64)):
        assert (item["fingerprint"], item["native"]["router_status"]) == (fingerprint, "pending")
        doc = display_doc(item)
        assert doc["router"] == {"row_id": "2b3b5c56de32", "question_index": item["native"]["question_index"],
                                 "fingerprint": item["fingerprint"]}
        assert isinstance(doc["router"]["question_index"], int) and len(display_digest(item)) == 64
        assert (doc["command"] is not None) == (item["source"] == "permission")
    assert shaped[1]["command"] == {"text": " Bash command\n\n   rm -rf build", "warning": None, "clipped": False}


def test_a_permission_dialog_is_risky_and_its_command_runs_to_the_last_question():
    # The floor holds with no word of the vocabulary; a command that quotes the question keeps that line.
    perm = row(snapshot={"body": "Bash command\n\n   echo 'Do you want to proceed?'\n   Do you want to proceed?\n\n"
                                 " Do you want to proceed?\n\n1. Yes\n2. No",
                         "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
                         "confirmation": True, "command_permission": True, "fingerprint": "a" * 64})
    item = shape_card(perm, join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["risk"]["level"], item["risk"]["rule"]) == ("risky", "permission-dialog")
    assert item["command"]["text"] == "Bash command\n\n   echo 'Do you want to proceed?'\n   Do you want to proceed?"
    # C1.2 as amended: a permission dialog's text goes by Chat, so it has no Reply; its Chat needs R8 and its marks.
    assert item["escapes"] == {"reply": None, "chat": PANE, "more": None, "drop": None}


def test_a_multi_select_menu_is_a_poll_that_needs_the_pane():
    # §4.3 row 13: shown, never hidden, and answered only in the pane. The router cannot drive a multi-select menu
    # (DISCORD-QNA.md:70), so the transcript's multiSelect refuses the join even where the labels match.
    multi = copy.deepcopy(TRANSCRIPT)
    multi["pending_questions"][0]["questions"][0]["multiSelect"] = True
    join = join_claude(row().snapshot, multi)
    assert (join.ok, join.multi_select) == (False, True)
    assert (join_claude(row().snapshot, TRANSCRIPT).ok, join_claude(row().snapshot, TRANSCRIPT).multi_select) == (
        True, False)
    item = shape_card(row(), join=join, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["id"], item["kind"], item["source"], item["state"], item["marks"]["needs_pane"]) == (
        "qna:2b3b5c56de32", "poll", "menu", "open", "Answer at the terminal")
    assert [(o["key"], o["label"], o["description"], o["recommended"], o["enabled"], o["disabled_reason"])
            for o in item["options"]] == [("1", "Strict (Recommended)", None, False, False, "Answer at the terminal"),
                                          ("2", "Permissive", None, False, False, "Answer at the terminal")]
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["escapes"] == {"reply": PANE, "chat": PANE, "more": None, "drop": None}
    # The refused join keeps its call's id (the coordinator's ruling on Task 20); a call of one question is no form.
    assert (item["native"]["question_index"], item["native"]["tool_use_id"], item["form"]) == (
        0, "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", None)
    # Its labels need not match: should the pane draw a checkbox in each row, the card still reads as row 13.
    boxed = transcript_of("Which?", ["A", "B"])
    boxed["pending_questions"][0]["questions"][0]["multiSelect"] = True
    snapshot = menu_snapshot("Which?", ["[ ] A", "[ ] B"])
    item = shape_card(row(snapshot=snapshot), join=join_claude(snapshot, boxed), session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["marks"]["needs_pane"], [o["label"] for o in item["options"]]) == (
        "Answer at the terminal", ["[ ] A", "[ ] B"])
    # A poll even where its two options read as a yes/no, which only a single choice can be.
    yes_no = transcript_of("Apply these?", ["Yes", "No"])
    yes_no["pending_questions"][0]["questions"][0]["multiSelect"] = True
    snapshot = menu_snapshot("Apply these?", ["Yes", "No"])
    assert classify(snapshot) == ("menu", "yesno")
    item = shape_card(row(snapshot=snapshot), join=join_claude(snapshot, yes_no), session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["kind"], item["marks"]["needs_pane"]) == ("poll", "Answer at the terminal")


def test_a_multi_select_tab_needs_the_pane_and_its_form_goes_on():
    # In a form only the multi-select tab is refused: the other tabs and the review are single choices, which the
    # router drives (§4.3 rows 12 and 13).
    form = copy.deepcopy(TWO)
    form["pending_questions"][0]["questions"][1]["multiSelect"] = True
    first = join_claude(row().snapshot, form)
    assert (first.ok, first.question_index, first.steps, first.multi_select) == (True, 0, 3, False)
    tab = join_claude(menu_snapshot("Which records?", ["All", "New"]), form)
    assert (tab.ok, tab.multi_select) == (False, True)
    review = join_claude(REVIEW, form, review=True)
    assert (review.ok, review.question_index, review.steps, review.multi_select) == (True, 2, 3, False)
    # A card that needs no join reads none, a multi-select one included; for a review step it is no join.
    codex = {"body": "", "question": "Apply these?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
             "tool": "codex", "fingerprint": "c" * 64}
    item = shape_card(row(snapshot=codex), join=tab, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["kind"], item["marks"]["needs_pane"]) == ("yesno", None) and all(o["enabled"] for o in item["options"])
    item = shape_card(row(snapshot=REVIEW), join=tab, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["kind"], item["marks"]["needs_pane"]) == ("yesno", "Labels differ: answer at the terminal")
    # multiSelect is Claude's boolean: any other value is a result in another shape, which joins nothing.
    for value in ("true", 1, None):
        odd = copy.deepcopy(TRANSCRIPT)
        odd["pending_questions"][0]["questions"][0]["multiSelect"] = value
        assert join_claude(row().snapshot, odd) == cards.JoinResult(False, None, None, None, (), (), None)


def test_a_refused_multi_select_tab_keeps_its_place_in_its_form():
    # The coordinator's ruling on Task 20: the join refused for a multi-select question keeps its call's tool_use_id
    # and the question's index, so that Task 25 groups the tab into its form as step N of M (§4.3 rows 12 and 13).
    form = copy.deepcopy(TWO)
    form["pending_questions"][0]["questions"][1]["multiSelect"] = True
    tab = row(id="4d5e6f7a8b9c", created=1794089350.0, snapshot=menu_snapshot("Which records?", ["All", "New"]))
    join = join_claude(tab.snapshot, form)
    assert join == cards.JoinResult(False, 1, 3, "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", (), (), None, multi_select=True)
    item = shape_card(tab, join=join, session=SESSION, positron_hosts=(), caps=R1R2, first_id="2b3b5c56de32",
                      first_created=1794089290.0)
    assert (item["id"], item["kind"], item["marks"]["needs_pane"], item["native"]["router_id"]) == (
        "qna:2b3b5c56de32", "poll", "Answer at the terminal", "4d5e6f7a8b9c")
    assert (item["native"]["tool_use_id"], item["native"]["question_index"], item["form"]) == (
        "toolu_01HxQ3sV9cK2mN8bR4tY7wZp", 1, {"step": 2, "steps": 3, "review": False})
    assert [(o["enabled"], o["disabled_reason"]) for o in item["options"]] == [(False, "Answer at the terminal")] * 2
    # Only a menu takes its place from such a join: a card that needs no join, and a review step, take none from it.
    codex = {"body": "", "question": "Apply these?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
             "tool": "codex", "fingerprint": "c" * 64}
    for other in (row(snapshot=codex), row(snapshot=REVIEW)):
        item = shape_card(other, join=join, session=SESSION, positron_hosts=(), caps=R1R2)
        assert (item["native"]["question_index"], item["native"]["tool_use_id"], item["form"]) == (0, None, None)
    # A form whose first tab is the multi-select one: step 1 of 3, under the call's id.
    first = copy.deepcopy(TWO)
    first["pending_questions"][0]["questions"][0]["multiSelect"] = True
    join = join_claude(row().snapshot, first)
    assert (join.ok, join.multi_select, join.question_index, join.steps, join.tool_use_id) == (
        False, True, 0, 3, "toolu_01HxQ3sV9cK2mN8bR4tY7wZp")
    item = shape_card(row(), join=join, session=SESSION, positron_hosts=(), caps=R1R2)
    assert (item["native"]["question_index"], item["form"]) == (0, {"step": 1, "steps": 3, "review": False})


@pytest.mark.parametrize("tool", ["pi", "codex"])
def test_a_pi_or_codex_label_the_sanitizer_changes_is_served_disabled(tool):
    # The coordinator's ruling on Task 20 (M4): R1 compares the label as served with the pane's as stored (C8.2 step
    # 8), so a label the sanitizer changed would be refused as label_mismatch; the card says so beforehand, as a
    # failed Claude join does. The other options stay answerable.
    snapshot = {"body": "", "question": "Which?", "selected": 1, "tool": tool, "fingerprint": "c" * 64,
                "options": {"1": "Main", "2": "Ship\u200b it", "3": "Use password=not-a-real-one"}}
    item = shape_card(row(snapshot=snapshot), join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    assert [(o["key"], o["label"], o["enabled"], o["disabled_reason"]) for o in item["options"]] == [
        ("1", "Main", True, None), ("2", "Ship it", False, "Labels differ: answer at the terminal"),
        ("3", "Use password=⟨masked 14⟩", False, "Labels differ: answer at the terminal")]
    assert item["marks"]["needs_pane"] is None and item["kind"] == "poll"


# The coordinator's rulings on Task 20c's review (applied in Task 25c): the sanitized-label check holds for every card,
# whatever its tool or kind, and a tool_use_id is served only in the transcript's own form.

LABELS_DIFFER = "Labels differ: answer at the terminal"


@pytest.mark.parametrize("snapshot", [
    {"body": "Shall I?\n\n1. Yes\n2. No", "question": "Shall I?", "options": {"1": "Yes\u200b", "2": "No"},
     "selected": 1, "tool": "claude", "reply_mode": "text", "fingerprint": "b" * 64},  # a Claude prose yes/no
    {"body": "Bash command\n\nls\n\nDo you want to proceed?", "question": "Do you want to proceed?",
     "options": {"1": "Yes\u200b", "2": "No"}, "selected": 1, "confirmation": True, "command_permission": True,
     "fingerprint": "a" * 64},  # a permission dialog
    {**PI_GOAL, "options": {"1": "Confirm — create this goal now ★", "2": "Continue chatting",
                            "3": "Cancel\u200b — discard this draft"}},  # a goal draft: its Cancel
])
def test_a_label_the_sanitizer_changes_is_served_disabled_on_every_card(snapshot):
    # R1 compares the label as served with the pane's as stored (C8.2 step 8), whatever the card: one the sanitizer
    # changed would be refused label_mismatch, so the card says so beforehand. The others stay as they were.
    item = shape_card(row(snapshot=snapshot), join=None, session=SESSION, positron_hosts=(), caps=R1R2)
    changed = [o for o in item["options"] if not o["enabled"]]
    assert [(o["label"], o["disabled_reason"]) for o in changed] == [
        (next(label for label in snapshot["options"].values() if "\u200b" in label).replace("\u200b", ""),
         LABELS_DIFFER)]
    assert all(o["enabled"] and o["disabled_reason"] is None for o in item["options"] if o not in changed)
    assert item["marks"]["needs_pane"] == ("Answer at the terminal" if snapshot.get("command_permission") else None)


@pytest.mark.parametrize("tool_use_id,served", [
    ("toolu_01HxQ3sV9cK2mN8bR4tY7wZp", True), ("toolu_x", True), ("toolu_a.b-c_d", True), ("toolu_" + "a" * 154, True),
    ("../x", False), ("toolu_", False), ("toolu_" + "a" * 155, False), ("toolu_x/../y", False), ("toolu x", False),
    ("TOOLU_x", False), ("toolu_x\n", False), ("srvtoolu_x", False)])
def test_a_tool_use_id_is_served_only_in_the_transcripts_form(tool_use_id, served):
    # thread_transcript.py's TOKEN ([A-Za-z0-9_.-], 160 at most) after Claude's `toolu_`; any other fails the join
    # closed, with its reason, and is served by no item.
    odd = copy.deepcopy(TRANSCRIPT)
    odd["pending_questions"][0]["tool_use_id"] = tool_use_id
    join = join_claude(row().snapshot, odd)
    item = shape_card(row(), join=join, session=SESSION, positron_hosts=(), caps=R1R2)
    if served:
        assert (join.ok, item["native"]["tool_use_id"], item["marks"]["needs_pane"]) == (True, tool_use_id, None)
    else:
        assert join == cards.JoinResult(False, None, None, None, (), (), None)
        assert (item["native"]["tool_use_id"], item["marks"]["needs_pane"]) == (None, LABELS_DIFFER)
        assert not any(o["enabled"] for o in item["options"])
    # Nor does a multi-select refusal carry one in another form.
    odd["pending_questions"][0]["questions"][0]["multiSelect"] = True
    assert join_claude(row().snapshot, odd).multi_select is served


# The whole-branch review's F9: a Claude card's context is what its pane shows above the block, where the router's
# body is the block alone, so that the item screen shows the agent's background and the menu is not shown twice: the
# agent's newest message after John's newest prompt, among the last CONTEXT_LINES lines before the block, the form's
# tabs and rule left out, its escape sequences stripped and sanitized, as pane text (C1.1's `pane`); the router's
# body where no pane was captured, it shows no block, or nothing of the agent's stands above the block.

from agent_inbox.shape.cards import CONTEXT_LINES, pane_context
from tests.helpers import MENU_BLOCK

AGENT = ("⏺ I compared the two policies.\n  Strict rejects a skipped lane; permissive reports it.\n"
         "  Then I will push the branch.\n")
SAID = AGENT.rstrip("\n")
REVIEW_PANE = ("⏺ Two questions before I archive the run.\n" + "─" * 40 + "\n"
               "←  ☒ Policy  ☒ Records  ✔ Submit  →\n\nReview your answers\n\n"
               " │ ● Which policy should be used for this evaluation?\n   → Strict (Recommended)\n"
               " │ ● Which records?\n   → All\n\nReady to submit your answers?\n\n"
               "❯ 1. Submit answers\n  2. Cancel\n\n\n" + "─" * 40 + " ares ─\n")  # the router's CLAUDE_REVIEW's shape


def test_a_cards_context_is_the_agents_message_above_its_menu_block():
    item = shape_card(row(), join=join_claude(row().snapshot, TRANSCRIPT), session=SESSION, positron_hosts=(), caps=R1R2,
                      capture="❯ Check the lanes\n\n" + AGENT + "\n" + MENU_BLOCK)
    assert (item["context"], item["context_format"]) == (SAID, "pane")
    assert "Which policy should be used" not in item["context"]  # the menu block is not shown twice
    # The mark that the context gives can fire now: "Context mentions push" (§4.6).
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": "push"}
    # MENU's line above its box, which stands for the agent's prose, is its context: its tab header is left out.
    assert pane_context(MENU) == "Private transcript must not be posted"


def test_a_cards_context_opens_at_the_agents_newest_message_and_is_bounded():
    older = "⏺ An older message.\n" + "".join(f"  line {n}\n" for n in range(3))
    assert pane_context(older + AGENT + MENU_BLOCK) == SAID  # the newest message, not the older
    scroll = "".join(f"scrollback {n}\n" for n in range(2000))  # a capture holds up to 2,000 lines
    assert pane_context(scroll + MENU_BLOCK).splitlines() == [  # the last CONTEXT_LINES lines before the block
        f"scrollback {n}" for n in range(2000 - CONTEXT_LINES, 2000)]


def test_a_reviews_context_is_the_agents_message_above_its_tabs_and_rule():
    item = shape_card(row(snapshot=REVIEW), join=join_claude(REVIEW, TWO, review=True), session=SESSION,
                      positron_hosts=(), caps=R1R2, capture=REVIEW_PANE)
    assert (item["source"], item["context"]) == ("review", "⏺ Two questions before I archive the run.")
    # A menu drawn below an older review is the block, as the router reads it, and the review's `❯ 1.` row is not
    # John's prompt: the context is the message after it.
    assert pane_context(REVIEW_PANE + AGENT + MENU_BLOCK) == SAID


def test_a_cards_pane_context_is_stripped_and_sanitized():
    colored = "\x1b[1m⏺ Token ghp_" + "A1b2C3d4" * 5 + "\x1b[0m\u200b\n" + MENU_BLOCK
    assert pane_context(colored) == "⏺ Token ghp_⟨masked 44⟩C3d4"


@pytest.mark.parametrize("capture", [
    None, "", "no menu here\n", "Enter to select\n", MENU.replace("│", " "),  # no capture, or no block in it
    MENU_BLOCK, "\n\n" + MENU_BLOCK,  # nothing above the block
    "❯ Check the lanes\n\n" + MENU_BLOCK, "> Check the lanes\n" + MENU_BLOCK,  # asked at once after John's prompt
    "⏺ An earlier answer.\n\n❯ Check the lanes\n\n" + MENU_BLOCK])  # an earlier turn's message is not this one's
def test_a_card_whose_pane_gives_no_message_of_the_agents_keeps_the_routers_body(capture):
    item = shape_card(row(), join=join_claude(row().snapshot, TRANSCRIPT), session=SESSION, positron_hosts=(), caps=R1R2,
                      capture=capture)
    assert (item["context"], item["context_format"]) == (row().snapshot["body"], "pane")
    assert pane_context(capture) is None


def test_only_a_claude_menu_or_review_takes_its_pane_context():
    for tool in ("pi", "codex"):  # a Pi or Codex card rests on the router's parse (§4.9)
        card = row(snapshot={"body": "Pick one", "question": "Which branch?", "options": {"1": "Main", "2": "Dev"},
                             "selected": 1, "tool": tool, "fingerprint": "c" * 64})
        item = shape_card(card, join=None, session=SESSION, positron_hosts=(), caps=R1R2, capture=AGENT + MENU_BLOCK)
        assert item["context"] == "Pick one", tool
    perm = row(snapshot={"body": " Bash command\n\n   rm -rf build\n\n Do you want to proceed?\n\n1. Yes\n2. No",
                         "question": "Do you want to proceed?", "options": {"1": "Yes", "2": "No"}, "selected": 1,
                         "confirmation": True, "command_permission": True, "fingerprint": "a" * 64})
    item = shape_card(perm, join=None, session=SESSION, positron_hosts=(), caps=R1R2, capture=AGENT + MENU_BLOCK)
    assert item["context"] == perm.snapshot["body"].strip("\n")  # a dialog's context is its command, as the body


# M56: the shaper hands a card's options to assess, so a word of VOCAB in one option's label alone, or in its
# description alone, protects the card; no other text of the card holds it, so it is no context mark either.

def test_a_word_in_one_options_label_or_description_alone_protects_a_card():
    snapshot = copy.deepcopy(row().snapshot)
    snapshot["options"]["2"] = "Delete skipped lanes"
    labelled = copy.deepcopy(TRANSCRIPT)
    labelled["pending_questions"][0]["questions"][0]["options"][1]["label"] = "Delete skipped lanes"
    item = shape_card(row(snapshot=snapshot), join=join_claude(snapshot, labelled), session=SESSION,
                      positron_hosts=(), caps=R1R2)
    assert [(o["label"], o["enabled"]) for o in item["options"]] == [("Strict", True), ("Delete skipped lanes", True)]
    assert item["risk"] == {"level": "protected", "rule": "vocab:delete", "context_word": None}
    described = copy.deepcopy(TRANSCRIPT)
    described["pending_questions"][0]["questions"][0]["options"][1]["description"] = "Report them, then rm -rf build."
    item = shape_card(row(), join=join_claude(row().snapshot, described), session=SESSION, positron_hosts=(), caps=R1R2)
    assert item["options"][1]["description"] == "Report them, then rm -rf build."
    assert item["risk"] == {"level": "protected", "rule": "vocab:rm -rf", "context_word": None}


# Escapes (C1.2, C8.1's marks, C8.9).

MENU_SNAPSHOT = router_row()["snapshot"]  # helpers' MENU: 3 Type something., 4 Chat about this
MARKED = {**MENU_SNAPSHOT, "escapes": {"text": "3", "chat": "4"}}
JOINED = join_claude(MENU_SNAPSHOT, TRANSCRIPT)
PROSE_YESNO = {"body": "Should I run the tests?\n\n1. Yes\n2. No", "question": "Should I run the tests?",
               "options": {"1": "Yes", "2": "No"}, "selected": 1, "tool": "claude", "reply_mode": "text",
               "fingerprint": "b" * 64}
PERMISSION = {"body": "Bash command\n\n  pytest -q gateway/tests\n\nDo you want to proceed?",
              "question": "Do you want to proceed?",
              "options": {"1": "Yes", "3": "No, and tell Claude what to do differently (esc)"}, "selected": 1,
              "command_permission": True, "one_time": {"yes": "1", "no": "3"}, "fingerprint": "f"}


def test_a_joined_menu_with_marks_offers_reply_and_chat():
    item = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["reply"] == {"enabled": True, "via": "router-text", "reason": None}
    assert item["escapes"]["chat"] == {"enabled": True, "via": "router-chat", "reason": None}
    assert [o["key"] for o in item["options"]] == ["1", "2"]
    assert (item["escapes"]["more"], item["escapes"]["drop"]) == (None, None)


def _no_route_card(case):
    """The card of each case in which no route carries a menu's escapes."""
    multi = copy.deepcopy(TRANSCRIPT)
    multi["pending_questions"][0]["questions"][0]["multiSelect"] = True
    review = {**REVIEW, "escapes": {"text": "1", "chat": "2"}}
    shaped = {
        "no_marks": (row(), JOINED, R6),
        "no_r6": (row(snapshot=MARKED), JOINED, R1R2),
        "join_failed": (row(snapshot=MARKED), None, R6),
        "multi_select": (row(snapshot=MARKED), join_claude(MARKED, multi), R6),
        "codex": (row(snapshot={**MARKED, "tool": "codex"}), None, R6),
        "review": (row(snapshot=review), join_claude(review, TWO, review=True), R6),
        "row_submitting": (row(snapshot=MARKED, status="submitting"), JOINED, R6),
        "row_publishing": (row(snapshot=MARKED, status="publishing"), JOINED, R6),
        "marks_on_options": (row(snapshot={**MENU_SNAPSHOT, "escapes": {"text": "1", "chat": "2"}}), JOINED, R6),
    }
    card, join, caps = shaped[case]
    return shape_card(card, join=join, session=SESSION, positron_hosts=(), caps=caps)


@pytest.mark.parametrize("case", ["no_marks", "no_r6", "join_failed", "multi_select", "codex", "review",
                                  "row_submitting", "row_publishing", "marks_on_options"])
def test_menus_no_route_carries_keep_both_escapes_disabled(case):
    item = _no_route_card(case)
    assert item["escapes"]["reply"] == OFF and item["escapes"]["chat"] == OFF


def test_pi_goal_draft_chats_by_continue_chatting():
    snap = {"body": "", "question": "Confirm Goal Draft", "selected": 1, "fingerprint": "d" * 64,
            "tool": "pi", "confirmation": True,
            "options": {"1": "Confirm", "2": "Cancel", "3": "Continue chatting — keep refining"},
            "escapes": {"chat": "3"}}
    item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["chat"]["via"] == "router-chat" and item["escapes"]["reply"] == OFF
    assert item["escapes"]["chat"] == {"enabled": True, "via": "router-chat", "reason": None}
    # A mark on a row that is not Continue chatting carries no route.
    wrong = {**snap, "escapes": {"chat": "2"}}
    item = shape_card(row(snapshot=wrong), join=None, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["chat"] == OFF


def test_a_permission_card_with_r8_is_a_risky_yes_no_with_no_then_chat():
    # amended for Task 8's ruling: Chat via no-then-chat needs the copy's APP_OPS to hold it (`no_then_chat`)
    item = shape_card(row(snapshot=PERMISSION), join=None, session=SESSION, positron_hosts=(), caps=R8_CHAT)
    assert [(o["key"], o["label"]) for o in item["options"]] == [
        ("1", "Yes"), ("3", "No, and tell Claude what to do differently (esc)")]
    assert item["marks"]["needs_pane"] is None and item["escapes"]["reply"] is None
    assert item["escapes"]["chat"] == {"enabled": True, "via": "no-then-chat", "reason": None}
    assert item["risk"]["level"] == "risky" and item["command"]["text"] == "Bash command\n\n  pytest -q gateway/tests"


def test_one_time_answers_are_served_without_no_then_chat():
    # Task 8's ruling: the director's landing candidate carries APP_ONE_TIME and not `no-then-chat` in APP_OPS, so a
    # permission card's one-time Yes and No are answered by R8 while its Chat stays disabled.
    item = shape_card(row(snapshot=PERMISSION), join=None, session=SESSION, positron_hosts=(), caps=R8)
    assert [(o["key"], o["label"]) for o in item["options"]] == [
        ("1", "Yes"), ("3", "No, and tell Claude what to do differently (esc)")]
    assert item["marks"]["needs_pane"] is None and item["escapes"]["chat"] == OFF
    # and No, then chat's capability alone, without the one-time marker, serves neither
    alone = Capabilities(True, True, True, False, True)
    item = shape_card(row(snapshot=PERMISSION), join=None, session=SESSION, positron_hosts=(), caps=alone)
    assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF


def test_a_permission_card_with_r8_serves_only_its_one_time_rows_in_order():
    snap = {**PERMISSION, "options": {"1": "No, and tell Claude what to do differently (esc)", "2": "Yes"},
            "one_time": {"yes": "2", "no": "1"}}
    item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=R8)
    assert [(o["key"], o["label"]) for o in item["options"]] == [
        ("2", "Yes"), ("1", "No, and tell Claude what to do differently (esc)")]
    item = shape_card(row(snapshot=PERMISSION, status="publishing"), join=None, session=SESSION, positron_hosts=(),
                      caps=R8)
    assert item["escapes"]["chat"] == OFF and item["marks"]["needs_pane"] is None


def test_always_allow_never_served_whatever_one_time_says(monkeypatch):  # Review Focus 2
    caplog_events = []
    monkeypatch.setattr(escapes, "log_event", lambda name, **kw: caplog_events.append((name, kw.get("reason"))))
    snap = {**PERMISSION, "options": {"1": "Yes", "2": "Yes, and don't ask again for pytest commands",
                                      "3": "No, and tell Claude what to do differently (esc)"},
            "one_time": {"yes": "2", "no": "3"}}
    item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=R8)
    assert all(not is_always_allow(o["label"]) for o in item["options"])
    assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF
    assert ("router.bug", "always_allow") in caplog_events
    # A two-row dialog relabelled, and the copy without R8: the row is dropped all the same.
    for caps, options in ((R8, {"1": "Yes, and don't ask again", "2": "No"}),
                          (R1R2, {"1": "Yes", "2": "Yes, and don't ask again for git push commands"})):
        relabelled = {**PERMISSION, "options": options, "one_time": {"yes": "1", "no": "2"}}
        item = shape_card(row(snapshot=relabelled), join=None, session=SESSION, positron_hosts=(), caps=caps)
        assert all(not is_always_allow(o["label"]) for o in item["options"])
        assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF


# The permission card's Chat under a copy that carries No, then chat (C1.2, C8.9): the capability alone opens
# nothing. Each of the three other conditions closes it by itself: the row pending, no always-allow row among the
# options, and good one-time marks.

NO = "No, and tell Claude what to do differently (esc)"
ALWAYS = "Yes, and don't ask again for pytest commands"


def permission_card(snapshot=None, caps=R8_CHAT, **row_fields):
    return shape_card(row(snapshot=PERMISSION if snapshot is None else snapshot, **row_fields), join=None,
                      session=SESSION, positron_hosts=(), caps=caps)


def test_an_always_allow_row_beside_good_marks_closes_the_chat_and_is_never_an_option(monkeypatch):
    # the marks name the one-time Yes and the No, so only the gateway's own check of the labels stands in the way
    monkeypatch.setattr(escapes, "log_event", lambda name, **kw: None)
    snap = {**PERMISSION, "options": {"1": "Yes", "2": ALWAYS, "3": NO}, "one_time": {"yes": "1", "no": "3"}}
    item = permission_card(snap)
    assert [o["key"] for o in item["options"]] == ["1", "3"]
    assert [o["label"] for o in item["options"]] == ["Yes", NO]
    assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF


def test_a_row_that_is_not_pending_closes_the_chat_of_a_copy_with_no_then_chat():
    assert permission_card()["escapes"]["chat"] == {"enabled": True, "via": "no-then-chat", "reason": None}
    for status in ("publishing", "submitting"):
        item = permission_card(status=status)
        assert item["escapes"]["chat"] == OFF and item["marks"]["needs_pane"] is None


@pytest.mark.parametrize("marks", [None, {"yes": "1", "no": "2"}, {"yes": "1", "no": "1"}, {"yes": "1"}, "1,3"])
def test_missing_or_bad_one_time_marks_close_the_chat_of_a_copy_with_no_then_chat(marks):
    snap = {k: v for k, v in PERMISSION.items() if k != "one_time"}
    item = permission_card(snap if marks is None else {**snap, "one_time": marks})
    assert item["escapes"]["chat"] == OFF and item["marks"]["needs_pane"] == "Answer at the terminal"


# The always-allow check is the router's own rule (C1.2, C8.8): the label, sanitized and normalized as C8.2
# normalizes a label, begins `Yes, and don't ask again`, and so does the label as the router reads it, normalized
# alone, since seven control characters are white space to that normalization and nothing once sanitized. It is the
# backstop for the day the router's marks are wrong, which is when a label is least likely to be clean.

@pytest.mark.parametrize("label", [
    "Yes, and don't ask again", ALWAYS, "Yes, and don't ask again this session", "Yes, and don't ask again: pytest",
    "Yes, and don't\nask again for pytest commands", "  Yes,  and don't   ask again  ",
    "Yes, and don't ask again for pytest commands (Recommended)",
    "Yes, and don't ask\u200b again for pytest commands",  # a code point that the sanitizer removes
    "Yes,\u000band don't ask again", "Yes, and don't\u0085ask\u001f\u001fagain for pytest commands",  # white space
    # to the router's normalization, removed by the sanitizer: always-allow in the router's reading alone
])
def test_every_form_of_the_always_allow_label_is_dropped_whatever_the_marks_say(monkeypatch, label):
    bugs = []
    monkeypatch.setattr(escapes, "log_event", lambda name, **kw: bugs.append((name, kw.get("reason"))))
    assert is_always_allow(label) and escapes.always_allow_keys({"options": {"2": label}}) == ["2"]
    for marks in ({"yes": "1", "no": "3"}, {"yes": "2", "no": "3"}):  # good marks, and marks that name the row itself
        item = permission_card({**PERMISSION, "options": {"1": "Yes", "2": label, "3": NO}, "one_time": marks})
        assert [o["key"] for o in item["options"]] == ["1", "3"]
        assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF
    assert bugs == [("router.bug", "always_allow")] * 2


@pytest.mark.parametrize("label", ["Yes", "Yes, and ask again", "No, and don't ask again", NO,
                                   "Say Yes, and don't ask again"])
def test_a_label_that_does_not_begin_as_the_always_allow_row_is_served(label):
    assert not is_always_allow(label)


# With `r1` false every `qna:` card's options are disabled and no route is served, whatever else the copy carries
# (C8.9): a copy with R6's and R8's markers and no `app_main`.

NO_R1 = Capabilities(False, True, True, True, True)


def test_a_marked_menu_of_a_copy_without_r1_serves_no_route():
    item = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=(), caps=NO_R1)
    assert item["escapes"]["reply"] == OFF and item["escapes"]["chat"] == OFF
    assert all(o["enabled"] is False and o["disabled_reason"] == "The inbox cannot answer this yet: the director's router is not approved" for o in item["options"])


def test_a_one_time_dialog_of_a_copy_without_r1_is_not_served_by_r8():
    # its options as the dialog shows them, in the dialog's order and disabled, never the one-time pair in R8's
    snap = {**PERMISSION, "options": {"1": NO, "2": "Yes"}, "one_time": {"yes": "2", "no": "1"}}
    item = permission_card(snap, caps=NO_R1)
    assert [(o["key"], o["enabled"], o["disabled_reason"]) for o in item["options"]] == [
        ("1", False, "The inbox cannot answer this yet: the director's router is not approved"), ("2", False, "The inbox cannot answer this yet: the director's router is not approved")]
    assert item["marks"]["needs_pane"] == "The inbox cannot answer this yet: the director's router is not approved" and item["escapes"]["chat"] == OFF
    assert [o["key"] for o in permission_card(snap)["options"]] == ["2", "1"]  # with R1, the one-time Yes first


def test_a_goal_drafts_chat_needs_r6():
    snap = {"body": "", "question": "Confirm Goal Draft", "selected": 1, "fingerprint": "d" * 64, "tool": "pi",
            "confirmation": True, "options": {"1": "Confirm", "2": "Cancel", "3": "Continue chatting — keep refining"},
            "escapes": {"chat": "3"}}
    for caps, chat in ((R6, {"enabled": True, "via": "router-chat", "reason": None}), (R1R2, OFF), (NO_R1, OFF),
                       (Capabilities(True, True, False, True, True), OFF)):
        item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=caps)
        assert item["escapes"]["chat"] == chat and item["escapes"]["reply"] == OFF


def test_a_permission_card_without_r8_or_marks_needs_the_pane():
    for caps, snap in ((R6, PERMISSION), (R8, {k: v for k, v in PERMISSION.items() if k != "one_time"}),
                       (R8, {**PERMISSION, "one_time": {"yes": "1", "no": "2"}})):
        item = shape_card(row(snapshot=snap), join=None, session=SESSION, positron_hosts=(), caps=caps)
        assert item["marks"]["needs_pane"] == "Answer at the terminal" and item["escapes"]["chat"] == OFF
        assert item["escapes"]["reply"] is None


def test_prose_yes_no_chats_by_the_direct_route():
    item = shape_card(row(snapshot=PROSE_YESNO), join=None, session=SESSION, positron_hosts=(), caps=R6)
    assert item["escapes"]["reply"] is None
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    unlisted = shape_card(row(snapshot=PROSE_YESNO), join=None, session=None, positron_hosts=(), caps=R6)
    assert unlisted["escapes"]["chat"] == OFF


def test_prose_yes_no_of_a_bound_session_chats_by_its_discussion():
    item = shape_card(row(snapshot=PROSE_YESNO), join=None, session=SESSION, positron_hosts=(), caps=R6, bound=True)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}


def test_without_r1_every_option_needs_the_pane():
    item = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=(), caps=NONE)
    assert all(o["enabled"] is False and o["disabled_reason"] == "The inbox cannot answer this yet: the director's router is not approved" for o in item["options"])
    assert item["marks"]["needs_pane"] == "The inbox cannot answer this yet: the director's router is not approved"
    assert item["escapes"]["reply"] == OFF and item["escapes"]["chat"] == OFF
    default = shape_card(row(snapshot=MARKED), join=JOINED, session=SESSION, positron_hosts=())
    assert default["marks"]["needs_pane"] == "The inbox cannot answer this yet: the director's router is not approved"  # shape_card's default fails closed
