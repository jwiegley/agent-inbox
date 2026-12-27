# gateway/tests/test_chat_shape.py
import dataclasses, json
from pathlib import Path
import pytest
from agent_inbox.canonical import canonical_json
from agent_inbox.model import ITEM_KEYS
from agent_inbox.readers.catalog import parse_session
from agent_inbox.readers.stewards import StewardReader
from agent_inbox.shape.chats import (prose_ask, quick_replies, shape_conductor_chat,
                                     shape_session_chat)

FIX = Path(__file__).parent / "fixtures"
TZ = "America/Los_Angeles"
NOW = 1794090005.0

def test_ask_and_quick_replies():
    assert prose_ask("I found two ways. Which constraints matter to you: size or speed?") == "Which constraints matter to you: size or speed?"
    assert prose_ask("All done.") is None
    assert quick_replies("Shall I also migrate the 2025 archive now?") == ["Yes", "No"] and quick_replies("Which one?") == []

# Beyond the brief's tests: the rules of its Step 3, its ruling and the controller's notes that those leave unpinned.

SESSION = "c3d4e5f6-1794010000"
ROWS = json.loads((FIX / "catalog_list.json").read_text())
SECRET = "ghp_" + "A1b2C3d4" * 5  # a GitHub token of 44 characters, which the sanitizer masks to MASKED
MASKED = "ghp_⟨masked 44⟩C3d4"
STEWARD = StewardReader(FIX / "conductor").scan()["nix-steward"]
CONDUCTOR = parse_session(ROWS[2], "hera", None)  # conductor-nix-steward, 5e6f7a8b-1794003600


def catalogued(index, **kw):
    """The fixture's session `index`, made the session of these chats."""
    return dataclasses.replace(parse_session(ROWS[index], "hera", None), id=SESSION, **kw)


@pytest.mark.parametrize("text,ask", [
    ("Shall I proceed? It takes forty minutes.", "Shall I proceed?"),  # the last question, which need not end the text
    ("Which one? Or both? Say so.", "Or both?"),
    ("Done. Is that right?\n\nThanks.", "Is that right?"),
    ("First.\n\nWhich layout do you prefer?\n", "Which layout do you prefer?"),
    ("I read it.\nWhich constraints matter:\nsize or speed?", "Which constraints matter:\nsize or speed?"),  # a wrapped sentence
    ("What?\nWhy?", "Why?"),
    ("Maybe? yes", "Maybe?"),
    ("  Which one?  ", "Which one?"),  # the ask is the sentence, and no white space of the text's
    ("Wait.  \n Which one?", "Which one?"),  # a run of white space between sentences is one break
    ("See https://x.test/a?b=1 now?", "See https://x.test/a?b=1 now?"),  # a ? with no white space after it ends nothing
    ("Is it so", None), ("All done.", None), ("Wait! Stop.", None), ("", None), ("  \n ", None), (None, None)])
def test_prose_ask(text, ask):
    assert prose_ask(text) == ask


@pytest.mark.parametrize("ask", [
    "Shall I go on?", "should i go on?", "Should I merge it?", "Do you want the long form?", "WOULD YOU LIKE a summary?",
    "Can I merge it?", "may i continue?", "May I?", "Is it okay to restart?", "Proceed?", "Proceed with the migration?",
    "Shall  I\ngo on?"])
def test_the_loose_yes_no_openers(ask):
    assert quick_replies(ask) == ["Yes", "No"]


@pytest.mark.parametrize("ask", [
    None, "", "Which one?", "What shall I do?", "Also, shall I go on?", "Proceeding with it?", "Can Isabel come?",
    "May Ibrahim go?", "Do you wanted it?", "Is it OK to go on?", "Is it so?"])
def test_no_other_ask_gets_quick_replies(ask):
    assert quick_replies(ask) == []




@pytest.mark.parametrize("session_id", ["", "nope", "C3D4E5F6-1794010000", SESSION + "x", "chat:" + SESSION, "c3d4-"])
def test_a_session_id_outside_c0_5_makes_no_chat(session_id):
    with pytest.raises(ValueError):
        shape_session_chat(session_id, None, host="hera", positron_hosts=())


def test_a_steward_chat():
    item = shape_conductor_chat("nix-steward", CONDUCTOR, steward=STEWARD)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["state"]) == ("chat:5e6f7a8b-1794003600", "chat", "conductor", "open")
    assert item["since"] is None  # no agent message yet, and no clock here: whoever opens the chat sets it
    assert item["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude", "host": "hera",
                             "group": "conductor", "conductor": "nix-steward", "steward": "nix-steward",
                             "topic": "nix-config"}
    assert item["chat"] == {"session_id": "5e6f7a8b-1794003600", "route": "conductor", "binding": None, "turn": "john",
                            "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    assert item["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "conductor", "reason": None},
                               "more": None, "drop": None}
    assert (item["ask"], item["context"], item["fingerprint"], item["options"], item["blocking"]["value"]) == (
        None, None, None, [], False)
    assert item["native"]["discussion_ids"] == [] and item["marks"]["needs_pane"] is None
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None} and item["positron"] is False


def test_another_conductors_chat_and_a_steward_whose_files_are_missing():
    director = shape_conductor_chat("director", CONDUCTOR, steward=None)
    assert director["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "conductor-nix-steward", "tool": "claude",
                                 "host": "hera", "group": "conductor", "conductor": "director", "steward": None,
                                 "topic": None}
    lone = shape_conductor_chat("nix-steward", CONDUCTOR, steward=None)  # named a steward, so its questions are pinned
    assert (lone["asker"]["title"], lone["asker"]["steward"], lone["asker"]["topic"]) == ("nix-steward", "nix-steward", None)
    untitled = dataclasses.replace(CONDUCTOR, title=None)
    assert shape_conductor_chat("director", untitled, steward=None)["asker"]["title"] == "director"
    remote = dataclasses.replace(CONDUCTOR, host="andoria-08", remote="andoria-08")  # a conductor on a remote host
    assert shape_conductor_chat("director", remote, steward=None)["asker"]["host"] == "andoria-08"
    odd = shape_conductor_chat("dir\U0000200bector", dataclasses.replace(CONDUCTOR, title="dir\U0000200bector " + SECRET), steward=None)
    assert (odd["asker"]["conductor"], odd["asker"]["title"]) == ("director", "director " + MASKED)


def test_a_conductors_live_line_and_positron_rule():
    running = dataclasses.replace(CONDUCTOR, status="running", substate_detail="working " + SECRET + "\U0000200b")
    assert shape_conductor_chat("nix-steward", running, steward=STEWARD)["chat"]["live_line"] == "working " + MASKED
    assert shape_conductor_chat("nix-steward", dataclasses.replace(running, status="waiting"),
                                steward=STEWARD)["chat"]["live_line"] is None
    # §13.13: the session's group decides, and a row that names none is not told apart from Positron's.
    for group, positron in (("conductor", False), ("Positron", True), ("Positron/tron", True), (None, True)):
        item = shape_conductor_chat("nix-steward", dataclasses.replace(CONDUCTOR, group=group), steward=STEWARD)
        assert item["positron"] is positron


@pytest.mark.parametrize("session_id", ["", "nope", "5E6F7A8B-1794003600", "chat:5e6f7a8b-1794003600"])
def test_a_conductor_session_id_outside_c0_5_makes_no_chat(session_id):
    with pytest.raises(ValueError):
        shape_conductor_chat("nix-steward", dataclasses.replace(CONDUCTOR, id=session_id), steward=STEWARD)


# The coordinator's rulings on Task 22 (applied in Task 25c): the ask is the last sentence of its paragraph, and a
# stopped session's saved turn says so.

PLAN = "Plan:\n\n1. Push the branch\n2. Deploy it\n\nShall I go on?"


@pytest.mark.parametrize("text,ask", [
    (PLAN, "Shall I go on?"),  # a numbered list before the question
    ("Two layouts:\n\n- day segments\n- one file per source\n\nWhich do you prefer?", "Which do you prefer?"),
    ("Options:\n* one\n+ two\n- three\n\nWhich one?", "Which one?"),
    ("Steps:\n9. Build it\n10. Ship it.\nShall I go on?", "Shall I go on?"),  # any N.
    ("## Summary\nI will run the tests\n\nShall I go on?", "Shall I go on?"),  # after a heading
    ("## Shall I go on now\nThen say so?", "Then say so?"),  # a heading is a line of its own
    ("Run this:\n```\nnix build .#hera\n```\nShall I run it?", "Shall I run it?"),  # after a fence
    ("| host | state |\n|---|---|\n| hera | ok |\nShall I go on?", "Shall I go on?"),  # after a table row
    ("I checked both.\n\n**Shall I go on?**", "Shall I go on?"),  # a question in bold
    ("I checked both. __Shall I merge it?__", "Shall I merge it?"),
    ("*Shall I go on?*", "Shall I go on?"),
    ("Before I start:\n> Shall I?", "Shall I?"),  # a quoted question
    ("> Is this the one\n> you meant?", "Is this the one\nyou meant?"),  # each quoted line
    ('He asked: "Shall I go on?"', 'He asked: "Shall I go on?"'),  # a question that a closing quote ends
    ("(Shall I go on?)", "(Shall I go on?)"),
    ("Wait. Ready? Shall I go on?»", "Shall I go on?»"),
    ("**Shall I go on?** It takes a minute.", "Shall I go on?"),  # a closer before the break is the question's
    ("Done. Is that right?\n\nThanks.", "Is that right?"),  # the last question, which need not end the text
])
def test_the_ask_is_the_last_sentence_of_its_paragraph(text, ask):
    assert prose_ask(text) == ask


@pytest.mark.parametrize("ask", ["**Shall I go on?**", "> Shall I go on?", "_Shall I go on?_",
                                 # a list item's or a heading's marker (the ruling on Task 25c, applied in Task 30c)
                                 "- Shall I go on?", "* Shall I go on?", "+ Shall I go on?", "## Shall I go on?",
                                 "- **Shall I go on?**", "> - Shall I go on?"])
def test_the_openers_are_found_on_the_ask_without_its_markers(ask):
    assert quick_replies(prose_ask("I checked both.\n\n" + ask)) == ["Yes", "No"]


STOPPED_AT = NOW - 1800  # 13:50:05 in hera's zone


# The coordinator's rulings on Task 25c (applied in Task 30c): the ask loses a list item's or a heading's marker and is
# never a line inside a code fence; the risk's context is everything before the ask; and a tool outside C1.2's is null.

from agent_inbox.shape.chats import prose_parts

@pytest.mark.parametrize("text,ask", [
    ("- Shall I go on?", "Shall I go on?"),
    ("Plan:\n\n* Shall I go on?", "Shall I go on?"),
    ("Done.\n+ Shall I go on?", "Shall I go on?"),
    ("## Shall I go on?", "Shall I go on?"),
    ("###### Shall I go on?", "Shall I go on?"),
    ("- **Shall I go on?**", "Shall I go on?"),
    ("> - Shall I go on?", "Shall I go on?"),
    ("-5 degrees, or colder?", "-5 degrees, or colder?"),  # no marker: a marker is followed by white space
    ("Shall I merge x - y?", "Shall I merge x - y?"),  # nor is one inside the sentence
    ("#hashtag or not?", "#hashtag or not?"),
    ("Run this:\n```\nis it ok?\n```\nDone.", None),  # a ? inside a fence is no ask
    ("Which one?\n```sh\n[ -f x ] && echo why?\n```\n", "Which one?"),
    ("Which one?\n  ```\nwhy?\n  ```", "Which one?"),  # an indented fence
    ("Shall I?\n```\nwhy?", "Shall I?"),  # a fence that never closes runs to the end
    ("```\nwhy?\n```\nAnd now?", "And now?"),  # the prose after the fence closes is read again
])
def test_the_ask_loses_its_marker_and_is_never_a_line_inside_a_fence(text, ask):
    assert prose_ask(text) == ask

# M9 of the whole-branch review: an abbreviation's period, and the last period of a dotted token, end no sentence.
@pytest.mark.parametrize("text,ask", [
    ("Should I use e.g. the JSON format?", "Should I use e.g. the JSON format?"),
    ("Shall I proceed with Dr. Smith's plan?", "Shall I proceed with Dr. Smith's plan?"),
    ("Shall I tag v1.2. now?", "Shall I tag v1.2. now?"),
    ("Should I push the branch, e.g. to origin?", "Should I push the branch, e.g. to origin?"),
    ("Is it ok, i.e. safe?", "Is it ok, i.e. safe?"), ("Fix x, y, etc. first?", "Fix x, y, etc. first?"),
    ("Tabs vs. spaces?", "Tabs vs. spaces?"), ("Is it fixed, cf. #12?", "Is it fixed, cf. #12?"),
    ("Ask Mr. Lee, Mrs. Ito or Ms. Roe?", "Ask Mr. Lee, Mrs. Ito or Ms. Roe?"),
    ("Done with U.S. builds. Next?", "Next?"),  # the dotted token's own period: then a sentence does end
    ("It is done. Shall I go on?", "Shall I go on?"), ("I read it. Dr. Who? No.", "Dr. Who?"),
])
def test_an_abbreviation_ends_no_sentence(text, ask):
    assert prose_ask(text) == ask


# The residual round's ruling on M9's dotted-token rule (the re-review of slice C): a dotted token's last period, not an
# abbreviation's, ends the sentence when the next word begins with a capital, as after a file name, a version, a domain
# or a decimal, and joins it to the next otherwise (`v1.2. now`, `U.S. builds`).
@pytest.mark.parametrize("text,ask", [
    ("I updated README.md. Shall I commit?", "Shall I commit?"),
    ("Coverage is now 95.2. Should I raise the floor?", "Should I raise the floor?"),
    ("I bumped it to v1.2. Shall I tag it?", "Shall I tag it?"),
    ("The site moved to example.com. Shall I update the links?", "Shall I update the links?"),
    ('I updated README.md. "Shall I commit?"', '"Shall I commit?"'),  # the next word read past its opening quote
    ("I updated README.md. **Shall I commit?**", "Shall I commit?"),
    ("Shall I tag v1.2. now?", "Shall I tag v1.2. now?"), ("Is it built for the U.S. market?",
                                                          "Is it built for the U.S. market?"),
    ("Pin it to 3.12. 3.13 breaks it?", "Pin it to 3.12. 3.13 breaks it?"),  # no capital: still one sentence
])
def test_a_dotted_token_ends_its_sentence_before_a_capital_and_only_then(text, ask):
    assert prose_ask(text) == ask


@pytest.mark.parametrize("text,ask,before", [
    ("I will push the branch. Shall I go on?", "Shall I go on?", "I will push the branch."),
    ("Shall I go on? Then I will push the branch.", "Shall I go on?", None),
    ("Plan:\n\n- push it\n- deploy it\n\n- Shall I go on?\n\nThanks.", "Shall I go on?",
     "Plan:\n\n- push it\n- deploy it"),
    ("Before I start:\n> Shall I?", "Shall I?", "Before I start:"),
    ("All done.", None, None), ("", None, None), (None, None, None),
])
def test_the_context_of_an_ask_is_everything_before_it(text, ask, before):
    assert prose_parts(text) == (ask, before)

def test_a_catalogued_sessions_tool_outside_c1_2s_is_null():
    for tool, shown in (("claude", "claude"), ("codex", "codex"), ("pi", "pi"), ("gemini", None), ("shell", None),
                        (None, None)):
        shaped = shape_session_chat(SESSION, catalogued(0, tool=tool), host="hera", positron_hosts=())
        assert shaped["asker"]["tool"] == shown


# Phase 2A, Task 5a (the coordinator's ruling 1; C1.2's route rule): a chat with no discussion to bind takes the direct
# route while the catalog lists its session, and the chat of any session that `POST /v1/chats` makes.

def test_a_sessions_chat_on_the_direct_route():
    worker = catalogued(0)
    item = shape_session_chat(SESSION, worker, host="hera", positron_hosts=())
    assert tuple(item) == ITEM_KEYS
    assert (item["id"], item["kind"], item["source"], item["state"], item["since"]) == (
        "chat:" + SESSION, "chat", "conductor", "open", None)
    assert item["asker"] == {"session_id": SESSION, "title": "ares-pipeline", "tool": "claude", "host": "hera",
                             "group": "my-sessions", "conductor": None, "steward": None, "topic": None}
    assert item["chat"] == {"session_id": SESSION, "route": "conductor", "binding": None, "turn": "john",
                            "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None}
    assert item["escapes"] == {"reply": None, "chat": {"enabled": True, "via": "conductor", "reason": None},
                               "more": None, "drop": None}
    assert (item["ask"], item["fingerprint"], item["native"]["discussion_ids"], item["marks"]["needs_pane"],
            item["positron"]) == (None, None, [], None, False)


def test_a_sessions_chat_on_a_remote_and_by_the_pane():
    remote = dataclasses.replace(catalogued(0), host="andoria-08", remote="andoria-08", group="Positron")
    listed = shape_session_chat(SESSION, remote, host="andoria-08", positron_hosts=())
    assert (listed["source"], listed["chat"]["route"], listed["asker"]["host"], listed["positron"]) == (
        "conductor", "conductor", "andoria-08", True)
    pane = shape_session_chat(SESSION, None, host="andoria-08", positron_hosts=())
    assert (pane["asker"]["session_id"], pane["asker"]["host"], pane["chat"]["route"], pane["positron"]) == (
        SESSION, "andoria-08", "pane", True)  # a session the catalog lacks counts as Positron
    assert pane["escapes"]["chat"] == {"enabled": False, "via": None,
                                       "reason": "Answer at the terminal: the session on andoria-08"}
    assert pane["marks"]["needs_pane"] == "Answer at the terminal"
    running = dataclasses.replace(catalogued(0), status="running", substate_detail="working " + SECRET)
    shaped = shape_session_chat(SESSION, running, host="hera",
                                positron_hosts=("hera",))
    assert (shaped["chat"]["live_line"], shaped["positron"]) == ("working " + MASKED, True)  # a Positron-only host
    with pytest.raises(ValueError):
        shape_session_chat("nope", None, host="hera", positron_hosts=())
