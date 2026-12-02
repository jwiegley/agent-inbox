# gateway/tests/test_pages.py
import dataclasses, json
from pathlib import Path
import pytest
from agent_inbox.canonical import canonical_json
from agent_inbox.clock import ts
from agent_inbox.model import ITEM_KEYS
from agent_inbox.readers.scanstate import host_of, parse_pass
from agent_inbox.readers.catalog import parse_session
from agent_inbox.shape.pages import shape_page, shape_pipe, shape_missed_menu, missed_menus, prose_message, UNVERIFIED
from agent_inbox.store import get_item, put_item
from agent_inbox.sanitize import sanitize
from agent_inbox.vocab import ANSWER_IN_PANE, NEEDS_PANE_FOR_NOW, REFUSALS, at_terminal

FIX = Path(__file__).parent / "fixtures"
T0 = 1794090000.0
PASS = parse_pass(json.loads((FIX / "state_pass.json").read_text())["last_full_monitor_pass"], "America/Los_Angeles")
ROWS = json.loads((FIX / "catalog_list.json").read_text())
IDLE = dataclasses.replace(parse_session(ROWS[0], "hera", None), substate="idle-at-empty-prompt")
MENU_OPEN = parse_session(ROWS[0], "hera", None)

def page(kind, where=None):
    return next(p for p in PASS.pages if p.kind == kind and (where is None or p.where == where))

def test_stall_is_a_notice():
    item = shape_page(page("stall"), session=IDLE, positron_hosts=(), first_seen=T0)
    assert (item["id"], item["kind"], item["source"]) == ("page:43d7c292c192d038f8dc63e7bc0d86d9", "notice", "page")
    assert item["ask"] == "No meaningful pane progress for the policy threshold."
    assert item["blocking"]["value"] is False and item["time_sensitive"]["value"] is False
    assert item["native"]["dedupe_key"] == "43d7c292c192d038f8dc63e7bc0d86d97d9ae5b7017f7b3c03ab4b9a0a7143ae"

def test_prose_question_is_a_chat_that_needs_the_pane():
    p = dataclasses.replace(page("question", "andoria-08/glm-5.2"),
        detail="I found two layouts. Shall I also migrate the 2025 archive now?")
    item = shape_page(p, session=IDLE, positron_hosts=(), first_seen=T0)
    assert (item["kind"], item["chat"]["route"], item["marks"]["needs_pane"]) == ("chat", "pane", "Answer at the terminal")
    assert item["ask"] == "Shall I also migrate the 2025 archive now?" and item["chat"]["quick_replies"] == ["Yes", "No"]
    assert item["blocking"]["value"] is False

def test_unsupported_form_and_unverified_permission():
    p = page("question", "andoria-08/glm-5.2")
    form = shape_page(p, session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (form["kind"], form["source"], form["options"], form["blocking"]["how"]) == ("poll", "menu", [], "modal")
    perm = shape_page(dataclasses.replace(p, detail="Dangerous rm operation\nDo you want to proceed?\n\n" + UNVERIFIED),
                      session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (perm["kind"], perm["source"], perm["risk"]["level"], perm["risk"]["rule"]) == ("yesno", "permission", "risky", "permission-dialog")
    assert perm["command"]["clipped"] is True and perm["marks"]["needs_pane"] == "Answer at the terminal"

def test_page_risk_runs_the_vocabulary():
    p = dataclasses.replace(page("question", "andoria-08/glm-5.2"),
                            detail="git push origin main\nDo you want to proceed?\n\n" + UNVERIFIED)
    perm = shape_page(p, session=MENU_OPEN, positron_hosts=(), first_seen=T0)
    assert (perm["source"], perm["risk"]["level"], perm["risk"]["rule"]) == ("permission", "protected", "vocab:git push")

def test_page_text_is_sanitized():
    p = dataclasses.replace(page("stall"), detail="Stuck on ghp_" + "A1b2C3d4" * 5 + "\N{ZERO WIDTH SPACE} auth.")
    assert shape_page(p, session=IDLE, positron_hosts=(), first_seen=T0)["ask"] == "Stuck on ghp_⟨masked 44⟩C3d4 auth."

def test_gateway_notices():
    n = shape_pipe("scanner-silent", 1, "Scanner has not completed a pass for 5 min", T0, "hera")
    assert (n["id"], n["source"], n["time_sensitive"]) == ("pipe:scanner-silent:1", "pipeline", {"value": True, "how": "health"})
    r = shape_pipe("router-changed", 2, "Router changed: 3 files, 4 commits · Review", T0, "hera", notice_action="review-router")
    assert r["time_sensitive"]["value"] is False and r["notice_action"] == "review-router"

def test_missed_menus():
    s = MENU_OPEN
    assert missed_menus({s.id: s}, set(), {s.id: T0 - 200}, T0, asked_until={}) == [(s, 3)]
    assert missed_menus({s.id: s}, {s.id}, {s.id: T0 - 200}, T0, asked_until={}) == []
    assert missed_menus({s.id: s}, set(), {s.id: T0 - 100}, T0, asked_until={}) == []
    watched = dataclasses.replace(s, viewer_activity=(T0 - 30,))
    assert missed_menus({s.id: watched}, set(), {s.id: T0 - 200}, T0, asked_until={}) == []
    item = shape_missed_menu(s, minutes=4, pane_text="❯ 1. Strict", positron_hosts=(), first_seen=T0)
    assert (item["id"], item["ask"], item["context_format"]) == ("menu:0a1b2c3d-1794000000", "Menu open 4 min, not read by the scanner", "pane")

def test_a_menu_is_missed_only_180_s_after_the_last_asking_item_closed():
    s = MENU_OPEN
    assert s.id == "0a1b2c3d-1794000000"
    first = {s.id: T0 - 600}
    assert missed_menus({s.id: s}, set(), first, T0, asked_until={s.id: T0 - 5}) == []
    assert missed_menus({s.id: s}, set(), first, T0 + 174, asked_until={s.id: T0 - 5}) == []
    assert missed_menus({s.id: s}, set(), first, T0 + 175, asked_until={s.id: T0 - 5}) == [(s, 12)]


# Beyond the brief's tests: the rules of its Step 3, the controller's notes and the rulings that those leave unpinned.

SECRET = "ghp_" + "A1b2C3d4" * 5  # a GitHub token of 44 characters, which the sanitizer masks to MASKED
MASKED = "ghp_⟨masked 44⟩C3d4"
ZWSP = "\N{ZERO WIDTH SPACE}"
ASK = "Do you want to proceed?"  # the line below a permission dialog's command
PANE = {"enabled": False, "via": None, "reason": "Answer at the terminal: ares-pipeline on andoria-08"}  # a native menu's reply and chat (C1.2)
NO_ESCAPES = {"reply": None, "chat": None, "more": None, "drop": None}
NO_MARKS = {"needs_pane": None, "still_open": False, "reread_at": None, "rereading": False, "returned": False}
PROSE = page("question", "andoria-08/glm-5.2")  # a question the router and the discussion store hold no row for
POSITRON = parse_session(ROWS[1], "hera", None)  # tron-kernels, in the Positron group
STEWARD_SESSION = parse_session(ROWS[2], "hera", None)  # conductor-nix-steward
STALE_STEWARD = "conductor-nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)"


def shaped(p, **kw):
    args = dict(session=IDLE, positron_hosts=(), first_seen=T0)
    return shape_page(p, **{**args, **kw})


def said(detail, **kw):
    """The fixture's question, asking `detail`."""
    return dataclasses.replace(PROSE, detail=detail, **kw)


def test_a_stall_notice_whole():
    p = page("stall")
    item = shaped(p)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)  # every key of C1.1, and no float anywhere (C0.3)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["withheld"],
            item["positron"]) == (p.item_id, "notice", "page", "derived", "open", False, False)
    assert item["asker"] == {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "tool": "claude",
                             "host": "hera", "group": "my-sessions", "conductor": None, "steward": None, "topic": None}
    assert item["since"] == ts(T0)
    assert (item["context"], item["context_format"], item["options"], item["command"], item["fingerprint"]) == (
        None, None, [], None, None)
    # Amended for phase 2A's Task 6 (C1.2): a notice whose session the catalog lists offers that session's chat.
    assert item["escapes"] == {**NO_ESCAPES, "chat": {"enabled": True, "via": "conductor", "reason": None}}
    assert item["marks"] == NO_MARKS
    assert item["blocking"] == {"value": False, "how": None, "blocks": None}
    assert item["time_sensitive"] == {"value": False, "how": None}
    assert (item["deadline"], item["default"], item["form"], item["chat"], item["notice_action"]) == (
        None, None, None, None, None)
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    # Amended for the coordinator's ruling on Task 26 (in 30c): native's `kind`, a page's kind.
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": None, "q_id": None, "discussion_ids": [], "request_id": None,
                              "dedupe_key": p.key, "location": "local/ares-pipeline", "kind": "stall"}


@pytest.mark.parametrize("p", PASS.pages, ids=[f"{p.kind}:{p.where}" for p in PASS.pages])
def test_every_page_of_the_pass_makes_an_item_with_its_id_its_key_and_its_place(p):
    item = shaped(p)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["native"]["dedupe_key"], item["native"]["location"], item["since"]) == (
        p.item_id, p.key, p.where, ts(T0))
    assert item["asker"]["host"] == p.host  # the location's host: hera for `local/`, `steward` and `local_scan`


def test_an_error_and_a_stale_steward_status_are_notices_in_the_scanners_words():
    err, steward = shaped(page("error"), session=None), shaped(page("steward"), session=None)
    assert [(i["kind"], i["source"], i["ask"]) for i in (err, steward)] == [
        ("notice", "page", "ssh: timed out"), ("notice", "page", STALE_STEWARD)]
    for notice in (err, steward):
        assert (notice["blocking"]["value"], notice["time_sensitive"]["value"], notice["risk"]["level"]) == (
            False, False, "routine")
        assert (notice["context"], notice["options"], notice["escapes"], notice["chat"]) == (
            None, [], NO_ESCAPES, None)


def test_a_notice_stays_routine_whatever_it_says():
    # §4.6, C1.2: a notice asks nothing, so no word of it protects anything; only the pages that ask are assessed.
    for detail in ("Pushing to origin failed: rm -rf build", "deploy delete drop pay"):
        for kind in ("stall", "error", "steward"):
            item = shaped(dataclasses.replace(page(kind), detail=detail))
            assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}


def test_an_error_that_names_no_session_has_no_session_and_no_title():
    err = shaped(page("error"), session=None)
    assert err["asker"] == {"session_id": None, "title": None, "tool": None, "host": "clio", "group": None,
                            "conductor": None, "steward": None, "topic": None}
    assert err["native"]["location"] == "clio/fallback/~/.local/bin/agent-deck"
    # A page that names no session is Positron's by its host alone (the coordinator's ruling on Tasks 23 and 25):
    # clio is no Positron-only host here, so the scanner's line about it is shown, and on one it would be withheld.
    assert err["positron"] is False
    assert shaped(page("error"), session=None, positron_hosts=("clio",))["positron"] is True


def test_the_note_is_the_scanners_own():
    # monitor_sessions.py appends exactly these two sentences, so that the page can be told by its end.
    assert UNVERIFIED == ("The complete command and live Yes/No controls could not be verified. "
                          "Answer in the session locally.")


def test_the_host_is_the_sanitized_locations_not_the_raw_ones():
    raw = f"andoria{ZWSP}-08/glm-5.2"  # the reader took the page's host from the raw location, as it does here
    item = shaped(dataclasses.replace(PROSE, where=raw, host=host_of(raw)), session=None)
    assert (item["asker"]["host"], item["native"]["location"], item["asker"]["title"]) == (
        "andoria-08", "andoria-08/glm-5.2", "glm-5.2")


def test_a_recorded_session_with_a_location_that_has_no_title_has_none():
    for where in ("local_scan", "steward", "local"):
        item = shaped(dataclasses.replace(page("stall"), where=where), session=None)
        assert item["asker"]["session_id"] == "0a1b2c3d-1794000000" and item["asker"]["title"] is None


def test_without_a_catalog_row_the_asker_is_the_session_the_scanner_recorded():
    item = shaped(page("stall"), session=None)
    assert item["asker"] == {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "tool": None,
                             "host": "hera", "group": None, "conductor": None, "steward": None, "topic": None}
    assert item["positron"] is True
    # An id that is no C0.5 id names no session, and a path segment of the app's calls is never made of it.
    for odd in ("", "x/../y", "ABC-1", "0a1b2c3d-1794000000\n"):
        item = shaped(dataclasses.replace(page("stall"), session_id=odd), session=None)
        assert (item["asker"]["session_id"], item["asker"]["title"]) == (None, None)


def test_the_catalogs_session_is_the_asker_whatever_id_the_scanner_recorded():
    item = shaped(page("stall"), session=POSITRON)  # the page's own session is ares-pipeline
    assert item["asker"] == {"session_id": "9b8a7c6d-1794005000", "title": "tron-kernels", "tool": "claude",
                             "host": "hera", "group": "Positron", "conductor": None, "steward": None, "topic": None}
    elsewhere = shaped(page("question", "andoria-08/glm-5.2"), session=IDLE)
    assert (elsewhere["asker"]["host"], elsewhere["native"]["location"]) == ("andoria-08", "andoria-08/glm-5.2")


def test_a_stale_steward_status_names_its_steward():
    p = page("steward")
    alone = shaped(p, session=None)
    assert alone["asker"] == {"session_id": None, "title": "nix-steward", "tool": None, "host": "hera", "group": None,
                              "conductor": None, "steward": "nix-steward", "topic": None}
    seated = shaped(p, session=STEWARD_SESSION)
    assert seated["asker"] == {"session_id": "5e6f7a8b-1794003600", "title": "nix-steward", "tool": "claude",
                               "host": "hera", "group": "conductor", "conductor": "nix-steward",
                               "steward": "nix-steward", "topic": None}
    # Positron's as the steward's conductor session is, and with none by its host alone (the coordinator's ruling on
    # Tasks 23 and 25): the engine passes that session for a stale steward page.
    assert (alone["positron"], seated["positron"]) == (False, False)
    assert shaped(p, session=None, positron_hosts=("hera",))["positron"] is True
    assert shaped(p, session=dataclasses.replace(STEWARD_SESSION, group="Positron"))["positron"] is True
    assert seated["native"]["location"] == "steward" and seated["ask"] == STALE_STEWARD


@pytest.mark.parametrize("detail", [
    "conductor-Nix_steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)",  # no C0.5 steward name
    "conductor-nix STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)",
    "conductor- STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)",
    "nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)",
    "see conductor-nix-steward STATUS unchanged since 20261107T120000Z (tick 15m, 1 open)",
    "conductor-nix-steward STATUS fresh since 20261107T120000Z",
    "conductor-nix-steward STATUS unchanged", "conductor-nix-steward  STATUS unchanged since 20261107T120000Z",
    "conductor-nix-steward STATUS unchanged since", "Conductor-nix-steward STATUS unchanged since 20261107T120000Z"])
def test_only_the_scanners_stale_status_line_names_a_steward(detail):
    item = shaped(dataclasses.replace(page("steward"), detail=detail), session=None)
    assert (item["asker"]["steward"], item["asker"]["title"]) == (None, None) and item["ask"] == detail


def test_only_a_steward_page_names_a_steward():
    for kind in ("stall", "error"):
        item = shaped(dataclasses.replace(page(kind), detail=STALE_STEWARD), session=None)
        assert item["asker"]["steward"] is None


@pytest.mark.parametrize("detail,command,clipped", [
    ("Dangerous rm operation\nDo you want to proceed?\n\n" + UNVERIFIED, "Dangerous rm operation", True),
    (" Bash command\n\n   ls -la\n\n Do you want to proceed?\n", " Bash command\n\n   ls -la", False),
    ("Bash command\n\n   ls -la\n\n" + ASK + "\n\n" + UNVERIFIED + "\n \n", "Bash command\n\n   ls -la", True),
    ("\n\n  Bash command\n\n   ls -la  \n\n" + ASK, "  Bash command\n\n   ls -la  ", False),  # blank lines at the ends
    (ASK, "", False), (ASK + "\n\n" + UNVERIFIED, "", True),  # nothing above the question: no command to show
    ("echo 'Do you want to proceed?'\n" + ASK, "echo 'Do you want to proceed?'", False),  # a quote is the command's
    ("a\n" + ASK + "\nb\n" + ASK, "a\n" + ASK + "\nb", False),  # the command runs to the last such line
    ("Bash command\n\n   ls -la\n\n" + UNVERIFIED, "Bash command\n\n   ls -la", True),  # no question line: all command
    ("Allow it? " + ASK, "Allow it? " + ASK, False)])  # not on its own line: nothing of it is hidden
def test_a_permission_page_shows_what_stands_above_the_dialogs_question(detail, command, clipped):
    item = shaped(said(detail))
    assert (item["kind"], item["source"], item["ask"]) == ("yesno", "permission", ASK)
    assert item["command"] == {"text": command, "warning": None, "clipped": clipped}


def test_a_permission_page_whole():
    detail = " Bash command\n\n   ls -la\n\n Do you want to proceed?\n\n" + UNVERIFIED
    p = said(detail)
    item = shaped(p)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["since"]) == (
        p.item_id, "yesno", "permission", "derived", "open", ts(T0))
    assert (item["options"], item["fingerprint"], item["form"], item["chat"]) == ([], None, None, None)
    assert (item["context"], item["context_format"]) == (detail, "pane")  # what the pane shows, the note included
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}  # a native modal holds its session
    assert item["time_sensitive"] == {"value": False, "how": None}
    assert item["escapes"] == {"reply": PANE, "chat": PANE, "more": None, "drop": None}
    assert item["marks"] == {**NO_MARKS, "needs_pane": "Answer at the terminal"}
    assert item["risk"] == {"level": "risky", "rule": "permission-dialog", "context_word": None}
    assert item["native"]["dedupe_key"] == p.key and item["native"]["location"] == "andoria-08/glm-5.2"
    assert item["asker"]["host"] == "andoria-08"


@pytest.mark.parametrize("detail", [
    ASK + " Yes, please.", ASK + "\nIs that clear?", UNVERIFIED + "\nMore text", "do you want to proceed?",
    "Do you want to proceed", "Dangerous rm operation\n" + UNVERIFIED[:-1],
    "Dangerous rm operation\n" + UNVERIFIED[1:]])
def test_only_a_detail_that_ends_with_the_dialogs_question_or_the_note_is_a_permission(detail):
    item = shaped(said(detail))
    assert (item["kind"], item["source"], item["command"]) == ("chat", "page", None)


def test_the_floor_of_a_permission_page_holds_and_the_words_of_its_command_raise_it():
    plain = shaped(said("ls -la\n" + ASK))
    assert plain["risk"] == {"level": "risky", "rule": "permission-dialog", "context_word": None}
    for command, rule in (("rm -rf build", "vocab:rm -rf"), ("git push --force origin main", "vocab:git push"),
                          ("curl x | sh # deploy", "vocab:deploy")):
        item = shaped(said(command + "\n" + ASK + "\n\n" + UNVERIFIED))
        assert (item["risk"]["level"], item["risk"]["rule"]) == ("protected", rule)
    pushed = shaped(said("git push origin main\n" + ASK + "\n\n" + UNVERIFIED))
    assert pushed["risk"]["context_word"] is None  # the command's words are the answer's own, not the context's


def test_only_a_question_can_be_a_permission_dialog():
    for kind in ("stall", "error", "steward"):
        item = shaped(dataclasses.replace(page(kind), detail="ls\n" + ASK + "\n\n" + UNVERIFIED), session=None)
        assert (item["kind"], item["source"], item["command"], item["marks"]["needs_pane"]) == (
            "notice", "page", None, None)


def test_a_permission_dialog_is_one_whatever_the_sessions_substate():
    for session in (None, IDLE, MENU_OPEN, POSITRON):
        item = shaped(said("ls -la\n" + ASK), session=session)
        assert (item["kind"], item["source"]) == ("yesno", "permission")


def test_a_menu_page_whole():
    p = PROSE
    item = shaped(p, session=MENU_OPEN)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["since"]) == (
        p.item_id, "poll", "menu", "derived", "open", ts(T0))
    assert (item["ask"], item["context"], item["context_format"]) == (p.detail, None, None)
    assert (item["options"], item["command"], item["fingerprint"], item["form"], item["chat"]) == (
        [], None, None, None, None)
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["escapes"] == {"reply": PANE, "chat": PANE, "more": None, "drop": None}
    assert item["marks"] == {**NO_MARKS, "needs_pane": "Answer at the terminal"}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["native"]["dedupe_key"] == p.key and item["native"]["location"] == "andoria-08/glm-5.2"


def test_a_question_is_a_menu_only_while_its_sessions_substate_says_so():
    for substate in ("idle-at-empty-prompt", "background-work", "working", None, "interactive-menu "):
        item = shaped(PROSE, session=dataclasses.replace(MENU_OPEN, substate=substate))
        assert (item["kind"], item["source"]) == ("chat", "page")
    assert shaped(PROSE, session=None)["kind"] == "chat"  # with no row there is no substate to read
    assert shaped(PROSE, session=MENU_OPEN)["kind"] == "poll"
    # Only a question is judged by it: a stall of a session in a menu is still a notice.
    assert shaped(page("stall"), session=MENU_OPEN)["kind"] == "notice"


def test_a_menu_pages_ask_is_the_scanners_text_whole_and_its_words_are_assessed():
    ask = "Delete the build directory and all of its contents?\nThis cannot be undone."
    item = shaped(said(ask), session=MENU_OPEN)
    assert item["ask"] == ask and item["risk"] == {"level": "protected", "rule": "vocab:delete", "context_word": None}
    assert shaped(said("Which layout?"), session=MENU_OPEN)["risk"] == {"level": "routine", "rule": None,
                                                                         "context_word": None}


def test_a_prose_page_whole():
    p = said("I found two layouts. Shall I also migrate the 2025 archive now? It takes forty minutes.")
    item = shaped(p)
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["since"]) == (
        p.item_id, "chat", "page", "derived", "open", ts(T0))
    assert item["ask"] == "Shall I also migrate the 2025 archive now?"  # not the last sentence, the last question
    # The asker's words, none of them lost, as the pane showed them: a scanner detail is pane text on a prose page
    # as on a permission page (the coordinator's ruling on Tasks 22 and 23).
    assert (item["context"], item["context_format"]) == (p.detail, "pane")
    assert (item["options"], item["command"], item["fingerprint"], item["form"]) == ([], None, None, None)
    assert item["blocking"] == {"value": False, "how": None, "blocks": None}  # undeclared prose blocks nothing (§4.5)
    assert item["time_sensitive"] == {"value": False, "how": None}
    # an escape that the form offers and no route carries is present and disabled, its via null (C1.2)
    assert item["escapes"] == {"reply": None, "chat": {"enabled": False, "via": None,
                                                       "reason": "Answer at the terminal: ares-pipeline on andoria-08"}, "more": None, "drop": None}
    assert item["chat"] == {"session_id": IDLE.id, "route": "pane", "binding": None, "turn": "john", "parked": False,
                            "live_line": None, "quick_replies": ["Yes", "No"], "last_agent_at": ts(T0)}
    assert item["marks"] == {**NO_MARKS, "needs_pane": "Answer at the terminal"}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["native"]["dedupe_key"] == p.key and item["native"]["location"] == "andoria-08/glm-5.2"


def test_a_prose_pages_ask_context_and_chips():
    item = shaped(said("Which layout?"))
    assert (item["ask"], item["context"], item["context_format"], item["chat"]["quick_replies"]) == (
        "Which layout?", None, None, [])  # nothing else was written, so there is no context
    # A text with no question sentence is its own ask: the scanner found a question there, and nothing is hidden.
    item = shaped(said("Tell me which archive layout to keep."))
    assert (item["ask"], item["context"], item["chat"]["quick_replies"]) == (
        "Tell me which archive layout to keep.", None, [])
    item = shaped(said("Proceed with the migration"))
    assert (item["ask"], item["chat"]["quick_replies"]) == ("Proceed with the migration", ["Yes", "No"])
    assert shaped(said("Shall I go on? Or stop?"))["ask"] == "Or stop?"
    assert shaped(said("Shall I go on?"))["chat"]["quick_replies"] == ["Yes", "No"]


def test_a_prose_pages_words_are_assessed_as_a_chats_are():
    protected = shaped(said("Shall I push the fix to origin?"))
    assert protected["risk"] == {"level": "protected", "rule": "vocab:push", "context_word": None}
    marked = shaped(said("I will push to origin. Shall I go on?"))  # a word only the context holds protects nothing
    assert marked["risk"] == {"level": "routine", "rule": None, "context_word": "push"}
    assert shaped(said("Which layout?"))["risk"]["level"] == "routine"  # no floor but routine (§4.6)
    # The risk's context is the text with the ask's sentence removed, before it and after it (§6.3; the coordinator's
    # ruling on Task 25c, amended for M8 of the whole-branch review), while the item still serves the whole text as the
    # pane showed it.
    after = shaped(said("Shall I go on? Then I will push to origin."))
    assert (after["ask"], after["context"], after["risk"]) == (
        "Shall I go on?", "Shall I go on? Then I will push to origin.",
        {"level": "routine", "rule": None, "context_word": "push"})


def test_a_prose_page_whose_session_nobody_knows_is_a_notice_not_a_chat_with_no_session():
    # C1.2: a chat's session_id is never null, and a chat needs a session; the page is still shown, as a notice.
    nameless = said("Which layout?", session_id="")
    item = shaped(nameless, session=None)
    assert (item["kind"], item["source"], item["ask"], item["chat"]) == ("notice", "page", "Which layout?", None)
    # It still needs the pane, and says so (the coordinator's ruling on Tasks 22 and 23).
    assert (item["escapes"], item["marks"], item["blocking"]["value"]) == (
        NO_ESCAPES, {**NO_MARKS, "needs_pane": ANSWER_IN_PANE}, False)
    assert item["asker"]["session_id"] is None and item["native"]["dedupe_key"] == nameless.key
    assert shaped(said("Which layout?", session_id="not an id"), session=None)["kind"] == "notice"
    # With the catalog's row, or an id the scanner recorded, it is the chat.
    assert shaped(nameless, session=IDLE)["chat"]["session_id"] == IDLE.id
    assert shaped(said("Which layout?"), session=None)["chat"]["session_id"] == PROSE.session_id


def test_a_menu_or_a_permission_needs_no_session_id():
    nameless = dict(session_id="")
    assert shaped(said("ls\n" + ASK, **nameless), session=None)["source"] == "permission"
    assert shaped(said("Which layout?", **nameless), session=MENU_OPEN)["source"] == "menu"


def test_positron_follows_the_catalog_and_hosts_and_cannot_be_told_without_a_row():
    for p, session, positron in ((page("stall"), IDLE, False), (page("stall"), POSITRON, True),
                                 (page("stall"), None, True), (PROSE, IDLE, False), (PROSE, POSITRON, True),
                                 (PROSE, None, True)):
        assert shaped(p, session=session)["positron"] is positron
    assert shaped(PROSE, session=IDLE, positron_hosts=("andoria-08",))["positron"] is True  # the page's host
    assert shaped(page("stall"), session=IDLE, positron_hosts=("andoria-08",))["positron"] is False
    assert shaped(page("stall"), session=IDLE, positron_hosts=("hera",))["positron"] is True
    ungrouped = dataclasses.replace(IDLE, group=None)
    assert shaped(page("stall"), session=ungrouped)["positron"] is True
    # The item shapes whole; withholding it is the store's (C1.6).
    assert shaped(page("stall"), session=POSITRON)["withheld"] is False


def test_every_text_a_page_serves_is_sanitized_before_it_is_read_or_assessed():
    # A credential and invisible characters in the detail, the location and the session's title.
    p = dataclasses.replace(page("stall"), detail=f"Stuck on {SECRET}{ZWSP} auth.", where=f"local/ares{ZWSP}-pipeline")
    item = shaped(p, session=None)
    assert (item["ask"], item["native"]["location"], item["asker"]["title"]) == (
        f"Stuck on {MASKED} auth.", "local/ares-pipeline", "ares-pipeline")
    titled = shaped(page("stall"), session=dataclasses.replace(IDLE, title=f"ares{ZWSP}-{SECRET}"))
    assert titled["asker"]["title"] == f"ares-{MASKED}"
    # The classification and the risk rules read what the app will show, not what the pane held.
    assert shaped(said(f"ls\n{ASK}{ZWSP}\n\n{UNVERIFIED}"))["source"] == "permission"
    assert shaped(said(f"ls\r\n{ASK}\r\n"))["command"]["text"] == "ls"
    assert shaped(said(f"Shall I pu{ZWSP}sh the fix?"))["risk"]["rule"] == "vocab:push"
    assert shaped(said(STALE_STEWARD), session=None)["asker"]["steward"] is None  # a question names no steward
    steward = shaped(dataclasses.replace(page("steward"), detail=STALE_STEWARD.replace("nix-", f"nix{ZWSP}-")),
                     session=None)
    assert (steward["ask"], steward["asker"]["steward"]) == (STALE_STEWARD, "nix-steward")
    assert shaped(said(f"Which layout? {SECRET}"))["context"] == f"Which layout? {MASKED}"
    assert shaped(said(f"Which layout? {SECRET}"), session=MENU_OPEN)["ask"] == f"Which layout? {MASKED}"
    assert shaped(said(f"ls {SECRET}\n{ASK}"))["command"]["text"] == f"ls {MASKED}"


def test_a_pages_escape_sequences_are_stripped_first():
    # A pane's colours leave no "[31m" behind for the sanitizer to find; the page is shown as the pane reads.
    assert shaped(said("\x1b[1m\x1b[31mWhich layout?\x1b[0m"))["ask"] == "Which layout?"
    assert shaped(page("error"), session=None)["ask"] == "ssh: timed out"
    err = shaped(dataclasses.replace(page("error"), detail="\x1b[31mssh: timed out\x1b[0m"), session=None)
    assert err["ask"] == "ssh: timed out"


def test_since_is_the_first_time_the_engine_saw_the_page():
    for p, session in ((page("stall"), IDLE), (PROSE, IDLE), (PROSE, MENU_OPEN), (said("ls\n" + ASK), IDLE)):
        for first_seen in (T0, T0 + 61.5, 0.0):
            assert shaped(p, session=session, first_seen=first_seen)["since"] == ts(first_seen)


def test_pages_that_share_a_key_are_shaped_alike_and_share_nothing():
    twin = page("stall")
    first, second = shaped(twin), shaped(dataclasses.replace(twin))
    assert first == second and first is not second
    forms = ((PROSE, MENU_OPEN), (PROSE, IDLE), (said("ls\n" + ASK), IDLE), (twin, IDLE))
    for p, session in forms:
        a, b = shaped(p, session=session), shaped(p, session=session)
        a["escapes"]["chat"] = "x"
        a["escapes"]["reply"] = "y"
        a["asker"]["title"] = "z"
        a["marks"]["needs_pane"] = "w"
        a["blocking"]["value"] = "v"
        a["native"]["location"] = "u"
        assert b == shaped(p, session=session)


def test_a_page_the_shaper_is_given_changes_nothing_of_it():
    p = said("ls\n" + ASK + "\n\n" + UNVERIFIED)
    before = dataclasses.replace(p)
    shaped(p, session=MENU_OPEN)
    assert p == before


def test_the_needs_pane_lines_are_c11_1s_without_its_period():
    # amended for the coordinator's ruling of 2026-12-02 (J99): the line says what to do and where, its session and
    # host filled for each item; it read `The inbox cannot answer this yet: the director's router is not approved`
    assert (NEEDS_PANE_FOR_NOW, ANSWER_IN_PANE) == ("Answer at the terminal: {where}", "Answer at the terminal")
    asker = {"title": "ares-pipeline", "host": "andoria-08"}
    assert (at_terminal(asker, False), at_terminal(asker, True), at_terminal({"title": None, "host": None}, False)) == (
        "Answer at the terminal: ares-pipeline on andoria-08", "Answer at the terminal: the session on andoria-08",
        "Answer at the terminal: the session")
    assert NEEDS_PANE_FOR_NOW + "." == REFUSALS["not_answerable"][1]
    assert ANSWER_IN_PANE + "." == REFUSALS["needs_pane"][1]


def test_every_form_can_be_stored_with_its_digest_whole_or_withheld(store):
    # The shapers leave `stream` to the engine; the store fills the digest and the tag, and an event carries a Positron
    # item withheld (C1.6). Each of these has an id of its own.
    forms = [shaped(page("stall")), shaped(page("steward"), session=None), shaped(PROSE),
             shaped(page("question", "local/ares-pipeline"), session=MENU_OPEN),
             shaped(dataclasses.replace(page("question", "local/conductor-nix-steward"),
                                        detail="ls -la\n" + ASK + "\n\n" + UNVERIFIED)),
             shape_pipe("scanner-silent", 1, "Scanner has not completed a pass for 5 min", T0, "hera"),
             shape_missed_menu(MENU_OPEN, minutes=3, pane_text="❯ 1. Strict", positron_hosts=(), first_seen=T0)]
    assert len({item["id"] for item in forms}) == len(forms)
    for n, item in enumerate(forms):
        stored = put_item(store, {**item, "stream": "rest"}, T0 + n, b"\x01" * 32)
        assert len(stored["display_digest"]) == 64 and len(stored["tag"]) == 16
        assert get_item(store, item["id"])["ask"] == item["ask"]


# The gateway's own notices.

HEALTH = ("scanner-silent", "host-clio", "router-drift", "refresh-failed", "build-unapproved", "reconcile",
          "answer-unsigned", "not-applied", "breaker", "roster-unseen", "ha-down", "ha-limit", "ha-refused",
          "ha-unsent")


def test_a_gateway_notice_whole():
    n = shape_pipe("host-clio", 12, "clio unreachable 15 min with 3 open items", T0 + 0.5, "hera")
    assert tuple(n) == ITEM_KEYS and canonical_json(n)
    assert (n["id"], n["kind"], n["source"], n["shape"], n["state"], n["positron"], n["withheld"]) == (
        "pipe:host-clio:12", "notice", "pipeline", "derived", "open", False, False)
    assert n["since"] == ts(T0 + 0.5) and n["ask"] == "clio unreachable 15 min with 3 open items"
    assert n["asker"] == {"session_id": None, "title": "agent-inbox", "tool": None, "host": "hera", "group": None,
                          "conductor": None, "steward": None, "topic": None}
    assert (n["context"], n["context_format"], n["options"], n["command"], n["fingerprint"], n["form"], n["chat"]) == (
        None, None, [], None, None, None, None)
    assert n["escapes"] == NO_ESCAPES and n["marks"] == NO_MARKS
    assert n["blocking"] == {"value": False, "how": None, "blocks": None}
    assert n["time_sensitive"] == {"value": True, "how": "health"}
    assert n["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert (n["deadline"], n["default"], n["notice_action"], n["answer"], n["reason"]) == (None, None, None, None, None)
    # Amended for the coordinator's ruling on Task 26 (in 30c): native's `kind`, a page's kind.
    assert n["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                           "steward": None, "q_id": None, "discussion_ids": [], "request_id": None,
                           "dedupe_key": None, "location": None, "kind": None}


@pytest.mark.parametrize("check", HEALTH)
def test_a_health_notice_is_time_sensitive(check):
    n = shape_pipe(check, 3, "x", T0, "hera")
    assert (n["id"], n["time_sensitive"]) == (f"pipe:{check}:3", {"value": True, "how": "health"})


def test_router_changed_is_the_one_gateway_notice_that_is_not_time_sensitive():
    n = shape_pipe("router-changed", 1, "Router changed: 3 files, 4 commits · Review", T0, "hera")
    assert (n["id"], n["time_sensitive"], n["blocking"]["value"]) == (
        "pipe:router-changed:1", {"value": False, "how": None}, False)


def test_a_gateway_notice_is_the_gateways_own_and_names_the_host_it_runs_on():
    n = shape_pipe("scanner-silent", 1, "Scanner has not completed a pass for 5 min", T0, "andoria-08")
    assert (n["asker"]["host"], n["asker"]["title"], n["asker"]["session_id"], n["positron"]) == (
        "andoria-08", "agent-inbox", None, False)  # no session, and nothing of a session's words, is Positron's


@pytest.mark.parametrize("action", [None, "review-router", "review-builds"])
def test_a_notice_may_offer_the_review_of_a_router_or_a_build(action):
    assert shape_pipe("build-unapproved", 1, "x", T0, "hera", notice_action=action)["notice_action"] == action


def test_a_notice_action_outside_c1_1s_list_is_refused_rather_than_sent():
    for action in ("review", "REVIEW-ROUTER", "", "review-router "):
        with pytest.raises(ValueError):
            shape_pipe("router-changed", 1, "x", T0, "hera", notice_action=action)


@pytest.mark.parametrize("check,episode", [
    ("Scanner", 1), ("", 1), ("scanner silent", 1), ("1scanner", 1), ("-scanner", 1), ("scanner_silent", 1),
    ("scanner:silent", 1), ("a" * 49, 1), ("scanner-silent", 0), ("scanner-silent", -1), ("scanner-silent", 1.5),
    ("scanner-silent", 10 ** 9), ("scanner-silent", True)])
def test_an_id_outside_c0_5_is_a_value_error(check, episode):
    with pytest.raises(ValueError):
        shape_pipe(check, episode, "x", T0, "hera")


def test_the_largest_id_c0_5_allows_is_shaped():
    n = shape_pipe("a" * 48, 999999999, "x", T0, "hera")
    assert n["id"] == "pipe:" + "a" * 48 + ":999999999"


def test_a_gateway_notices_ask_is_sanitized_like_every_text_served():
    # `{cause}` and `{name}` can carry words that the gateway did not write: a refresh's failure, a device's name.
    n = shape_pipe("refresh-failed", 1, f"Refresh failed on hera: {SECRET}{ZWSP} · the iPhone's build expires Nov 14",
                   T0, "hera")
    assert n["ask"] == f"Refresh failed on hera: {MASKED} · the iPhone's build expires Nov 14"


# Menus the scanner missed.

def missed(session=MENU_OPEN, **kw):
    args = dict(minutes=4, pane_text="❯ 1. Strict\n  2. Permissive", positron_hosts=(), first_seen=T0)
    return shape_missed_menu(session, **{**args, **kw})


def test_a_missed_menu_whole():
    item = missed()
    assert tuple(item) == ITEM_KEYS and canonical_json(item)
    assert (item["id"], item["kind"], item["source"], item["shape"], item["state"], item["since"]) == (
        "menu:0a1b2c3d-1794000000", "poll", "menu", "derived", "open", ts(T0))
    assert item["ask"] == "Menu open 4 min, not read by the scanner"
    assert (item["context"], item["context_format"]) == ("❯ 1. Strict\n  2. Permissive", "pane")
    assert (item["options"], item["command"], item["fingerprint"], item["form"], item["chat"]) == (
        [], None, None, None, None)
    assert item["asker"] == {"session_id": "0a1b2c3d-1794000000", "title": "ares-pipeline", "tool": "claude",
                             "host": "hera", "group": "my-sessions", "conductor": None, "steward": None, "topic": None}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["time_sensitive"] == {"value": False, "how": None}
    here = {**PANE, "reason": "Answer at the terminal: ares-pipeline on hera"}
    assert item["escapes"] == {"reply": here, "chat": here, "more": None, "drop": None}
    assert item["marks"] == {**NO_MARKS, "needs_pane": "Answer at the terminal"}
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": None}
    assert item["positron"] is False and item["withheld"] is False
    assert (item["deadline"], item["default"], item["notice_action"], item["answer"], item["reason"]) == (
        None, None, None, None, None)
    # The scanner never read it, so no location of its was recorded.
    # Amended for the coordinator's ruling on Task 26 (in 30c): native's `kind`, a page's kind.
    assert item["native"] == {"router_id": None, "router_status": None, "question_index": None, "tool_use_id": None,
                              "steward": None, "q_id": None, "discussion_ids": [], "request_id": None,
                              "dedupe_key": None, "location": None, "kind": None}


def test_a_missed_menus_ask_counts_the_minutes_it_is_given():
    for minutes in (3, 4, 60):
        assert missed(minutes=minutes)["ask"] == f"Menu open {minutes} min, not read by the scanner"


def test_a_missed_menu_with_no_pane_has_no_context():
    for text in (None, "", " \n\t ", "\x1b[0m", ZWSP, "\x1b[2J\r\n"):
        item = missed(pane_text=text)
        assert (item["context"], item["context_format"]) == (None, None)


def test_the_live_pane_is_shown_as_the_pane_reads_and_sanitized():
    item = missed(pane_text=f"\x1b[1m❯ 1. Strict\x1b[0m\r\npane {SECRET}{ZWSP}\r\n")
    assert (item["context"], item["context_format"]) == (f"❯ 1. Strict\npane {MASKED}\n", "pane")  # whole, as it stands


def test_a_missed_menu_is_the_catalogs_session_whose_words_are_sanitized():
    item = missed(dataclasses.replace(MENU_OPEN, title=f"ares{ZWSP}-{SECRET}"))
    assert item["asker"]["title"] == f"ares-{MASKED}"
    untitled = missed(dataclasses.replace(MENU_OPEN, title=None, group="Positron", tool="codex"))
    assert (untitled["asker"]["title"], untitled["asker"]["tool"], untitled["asker"]["group"]) == (
        None, "codex", "Positron")
    stewardly = missed(STEWARD_SESSION)
    assert (stewardly["id"], stewardly["asker"]["conductor"], stewardly["asker"]["host"]) == (
        "menu:5e6f7a8b-1794003600", "nix-steward", "hera")


def test_a_missed_menus_host_is_its_sessions():
    remote = dataclasses.replace(MENU_OPEN, host="clio", remote="clio")
    assert missed(remote)["asker"]["host"] == "clio"


def test_a_missed_menu_is_positron_as_its_session_is():
    assert missed(POSITRON)["positron"] is True
    assert missed(dataclasses.replace(MENU_OPEN, group=None))["positron"] is True
    assert missed(MENU_OPEN, positron_hosts=("hera",))["positron"] is True
    assert missed(MENU_OPEN, positron_hosts=("clio",))["positron"] is False
    assert missed(MENU_OPEN)["withheld"] is False  # the store withholds it (C1.6)


def test_a_missed_menus_pane_gives_a_context_mark_and_protects_nothing():
    item = missed(pane_text="Deploy to production?\n❯ 1. Yes\n  2. No")
    assert item["risk"] == {"level": "routine", "rule": None, "context_word": "deploy"}  # §4.6: no protection
    assert missed(pane_text=None)["risk"] == {"level": "routine", "rule": None, "context_word": None}


def test_a_missed_menu_is_shaped_at_the_time_it_is_given():
    for first_seen in (T0, T0 + 61.5, 0.0):
        assert missed(first_seen=first_seen)["since"] == ts(first_seen)


def test_a_session_outside_c0_5_has_no_menu_item():
    for odd in ("not-an-id", "", "0a1b2c3d", "0a1b2c3d-1794000000/x", "ABC-1"):
        with pytest.raises(ValueError):
            missed(dataclasses.replace(MENU_OPEN, id=odd))


def test_a_menu_is_missed_at_180_s_and_its_minutes_are_whole_ones():
    s = MENU_OPEN
    for age, minutes in ((180, 3), (200, 3), (239, 3), (240, 4), (3600, 60)):
        got = missed_menus({s.id: s}, set(), {s.id: T0 - age}, T0, asked_until={})
        assert got == [(s, minutes)] and type(got[0][1]) is int  # C0.3: whole numbers, never a float
    for age in (0, 100, 179, 179.9, -30):
        assert missed_menus({s.id: s}, set(), {s.id: T0 - age}, T0, asked_until={}) == []


def test_only_a_waiting_session_in_an_interactive_menu_is_missed():
    s = MENU_OPEN
    for other in (dataclasses.replace(s, status="running"), dataclasses.replace(s, status="idle"),
                  dataclasses.replace(s, status="stopped"), dataclasses.replace(s, status=None),
                  dataclasses.replace(s, substate="idle-at-empty-prompt"), dataclasses.replace(s, substate=None)):
        assert missed_menus({other.id: other}, set(), {other.id: T0 - 200}, T0, asked_until={}) == []


def test_a_session_with_an_open_item_is_not_missed_whichever_item_it_is():
    s = MENU_OPEN
    assert missed_menus({s.id: s}, {s.id}, {s.id: T0 - 3600}, T0, asked_until={}) == []
    assert missed_menus({s.id: s}, {"another-1"}, {s.id: T0 - 3600}, T0, asked_until={}) == [(s, 60)]


def test_a_session_the_caller_has_not_timed_is_not_missed_and_nothing_is_changed():
    s = MENU_OPEN
    sessions, open_sessions, first = {s.id: s}, set(), {}
    assert missed_menus(sessions, open_sessions, first, T0, asked_until={}) == []
    assert missed_menus(sessions, open_sessions, {"another-1": T0 - 200}, T0, asked_until={}) == []
    assert (sessions, open_sessions, first) == ({s.id: s}, set(), {})
    timed = {s.id: T0 - 200}
    assert missed_menus(sessions, open_sessions, timed, T0, asked_until={}) == [(s, 3)] and timed == {s.id: T0 - 200}


def test_a_session_john_is_at_is_not_missed_until_its_viewer_has_been_quiet_for_a_minute():
    s = MENU_OPEN
    for activity, is_missed in ((T0 - 59, False), (T0 - 60, True), (T0 + 59, False), (T0 + 60, True)):
        watched = dataclasses.replace(s, viewer_activity=(T0 - 5000, activity))
        assert bool(missed_menus({s.id: watched}, set(), {s.id: T0 - 200}, T0, asked_until={})) is is_missed


def test_each_session_is_judged_alone_and_they_come_in_the_order_given():
    a = MENU_OPEN
    b = dataclasses.replace(a, id="1a2b3c4d-1794000001", title="b")
    c = dataclasses.replace(a, id="1a2b3c4d-1794000002", title="c")
    d = dataclasses.replace(a, id="1a2b3c4d-1794000003", title="d", status="running")
    sessions = {s.id: s for s in (c, a, d, b)}
    got = missed_menus(sessions, {b.id}, {a.id: T0 - 400, b.id: T0 - 400, c.id: T0 - 190, d.id: T0 - 400}, T0,
                       asked_until={})
    assert got == [(c, 3), (a, 6)]
    assert missed_menus({}, set(), {}, T0, asked_until={}) == []


# The coordinator's ruling on Tasks 22 and 23 (applied in Task 25c): one asker block, one chat object and one disabled
# needs-pane escape, shared by the four shapers in place of their copies.

from agent_inbox.ids import DEVICE_ID
from agent_inbox.shape import cards, chats, common, escapes, pages, steward


def test_the_shapers_share_their_blocks_and_copy_none():
    for module in (cards, chats, pages, steward):
        assert module.asker_block is common.asker_block
    # The cards' escapes are `escapes`' (Task 3 of phase 2A), and so, amended for Task 5a, are the chats': a chat's
    # escape is its route's (C1.2).
    for module in (escapes, pages, steward):
        assert module.needs_pane_escape is common.needs_pane_escape
    assert chats.route_escape is escapes.route_escape
    assert chats.chat_block is pages.chat_block is common.chat_block
    assert chats._APP_EVENT.pattern.startswith(f"app:(?:({DEVICE_ID.pattern})|")  # the device id is ids.DEVICE_ID's


def test_the_asker_block_is_the_catalogs_else_what_the_source_recorded():
    titled = dataclasses.replace(IDLE, title=f"ares{ZWSP}-pipeline")
    assert common.asker_block(titled, "local/x", {"session": "ffffffff-1"}) == {
        "session_id": IDLE.id, "title": "ares-pipeline", "tool": "claude", "group": "my-sessions", "conductor": None}
    identity = {"session": "c3d4e5f6-1794010000", "tool": "codex"}
    assert common.asker_block(None, "andoria-08/glm-5.2", identity) == {
        "session_id": "c3d4e5f6-1794010000", "title": "glm-5.2", "tool": "codex"}
    # A tool outside C1.2's is served as null (the coordinator's ruling on Task 25c, applied in Task 30c), from the
    # source's record as from the catalog's row; none, or one that is no text, is Claude's (C8.1 names a tool for Pi
    # and Codex).
    for tool, shown in (("gemini", None), ("pi", "pi"), (None, "claude"), ("", "claude"), (7, "claude")):
        assert common.asker_block(None, "local/x", {"session": "a-1", "tool": tool})["tool"] == shown
    for tool, shown in (("gemini", None), ("shell", None), ("codex", "codex"), (None, None)):
        assert common.asker_block(dataclasses.replace(IDLE, tool=tool))["tool"] == shown
    assert common.asker_block(None, "local", {"session": "not an id"}) == {"session_id": None, "title": None,
                                                                         "tool": "claude"}
    assert common.asker_block(None, "local/x", None) == {} and common.asker_block(None) == {}


def test_the_asker_blocks_group_and_conductor_are_served_sanitized():
    # M34 of the whole-branch review: agent-deck's group and conductor_name are served text, sanitized as the title
    # is; neither is in the display digest, and the Positron rule still reads the row's own group (`is_positron`).
    key = "sk-ant-api03-" + "Ab3Xz9Qw" * 6
    odd = dataclasses.replace(IDLE, group="work\u202e\x1b[2J " + key, conductor_name="x\u200bsteward\x07")
    block = common.asker_block(odd)
    assert (block["group"], block["conductor"]) == (sanitize("work\u202e\x1b[2J " + key),
                                                    sanitize("x\u200bsteward\x07"))
    assert key not in block["group"] and "\u202e" not in block["group"] and "\u200b" not in block["conductor"]
    assert common.asker_block(dataclasses.replace(IDLE, group=None, conductor_name=None))["group"] is None


def test_the_chat_object_and_the_needs_pane_escape():
    block = common.chat_block("a-1", "pane", binding=None, turn="john", live_line=None, quick_replies=["Yes", "No"],
                              last_agent_at=ts(T0))
    assert list(block) == ["session_id", "route", "binding", "turn", "parked", "live_line", "quick_replies",
                           "last_agent_at"]  # C1.2's order
    assert block == {"session_id": "a-1", "route": "pane", "binding": None, "turn": "john", "parked": False,
                     "live_line": None, "quick_replies": ["Yes", "No"], "last_agent_at": ts(T0)}
    assert common.needs_pane_escape("discussion") == {"enabled": False, "via": "discussion",
                                                      "reason": NEEDS_PANE_FOR_NOW}
    # the reason is the line's template until its item names its session (`common.name_terminal`, `common.named`)
    assert common.needs_pane_escape(None) == {"enabled": False, "via": None, "reason": NEEDS_PANE_FOR_NOW}
    asker = {"title": "ares-pipeline", "host": "andoria-08"}
    escapes = {"reply": None, "chat": common.needs_pane_escape(None), "more": {"enabled": True, "via": "conductor",
                                                                                 "reason": None}}
    assert common.named(escapes, asker, False) == {**escapes, "chat": PANE} and escapes["chat"] != PANE
    assert common.named({"reply": None}, asker, False) == {"reply": None}
    item = {"asker": asker, "positron": False, "escapes": escapes, "marks": {"needs_pane": NEEDS_PANE_FOR_NOW},
            "options": [{"disabled_reason": NEEDS_PANE_FOR_NOW}, {"disabled_reason": "Label unreadable"}]}
    assert common.name_terminal(item) is item and item["escapes"]["chat"] == PANE
    assert (item["marks"]["needs_pane"], [o["disabled_reason"] for o in item["options"]]) == (
        PANE["reason"], [PANE["reason"], "Label unreadable"])


# The coordinator's rulings on Tasks 22, 23 and 25 (applied in Task 25c): the gateway's notice is cleaned as a page is,
# a prose page's context is pane text, a question shaped as a notice still needs the pane, a page that names no session
# is Positron's by its host alone, and the steward a stale STATUS page names is found once, for the engine too.

def test_a_gateway_notices_ask_is_cleaned_as_a_pages_detail_is():
    # `{cause}` can carry a subprocess's words, colours included: no "[31m" remnant is served.
    n = shape_pipe("refresh-failed", 1, "Refresh failed on hera: \x1b[31mexit 1\x1b[0m · the iPhone's build expires Nov 14",
                   T0, "hera")
    assert n["ask"] == "Refresh failed on hera: exit 1 · the iPhone's build expires Nov 14"


def test_a_question_shaped_as_a_notice_still_needs_the_pane():
    for detail in ("Which layout?", "Pick one:\n1. A\n2. B"):
        item = shaped(said(detail, session_id=""), session=None)
        assert (item["kind"], item["marks"]["needs_pane"]) == ("notice", ANSWER_IN_PANE)
    for kind in ("stall", "error", "steward"):  # a notice that asks nothing needs nothing
        assert shaped(page(kind), session=None)["marks"]["needs_pane"] is None


def test_a_page_that_names_no_session_is_positrons_by_its_host_alone():
    # Amended for the whole-branch review's F10 (treated as Critical): the host-alone rule of the coordinator's ruling on
    # Tasks 23 and 25 is for the wheres that name no session, a host's and the scanner's own (`names_a_session`). A
    # session's location that the gateway can name no session for is Positron's, since it cannot tell (C1.1, §13.13).
    for where in ("clio/fallback/~/.local/bin/agent-deck", "andoria-08/list", "local_scan", "steward_status"):
        nameless = dataclasses.replace(page("error"), where=where, host=host_of(where), session_id="")
        host = host_of(where)
        assert shaped(nameless, session=None)["positron"] is False
        assert shaped(nameless, session=None, positron_hosts=(host,))["positron"] is True
    at_a_session = said("Which layout?", session_id="")  # andoria-08/glm-5.2, keyed by no session
    assert shaped(at_a_session, session=None)["positron"] is True
    assert shaped(at_a_session, session=IDLE)["positron"] is False  # the engine named its owner's row
    # A session it names that the catalog lacks, or names in no C0.5 form, cannot be told apart from Positron's.
    for session_id in (PROSE.session_id, "x/../y"):
        assert shaped(said("Which layout?", session_id=session_id), session=None)["positron"] is True


@pytest.mark.parametrize("under", ["restart", "attach", "direct-capture", "direct-continue", "direct-recapture"])
def test_an_error_under_a_sessions_location_is_that_sessions(under):
    # The whole-branch review's F10: the scanner keys an error at a session's sub-location with identity "", and the
    # engine gives it its owner's row, so that a Positron session's title and the scanner's line stay withheld.
    for where in (f"local/tron-kernels/{under}", f"andoria-08/tron-kernels/{under}"):
        error = dataclasses.replace(page("error"), where=where, host=host_of(where), session_id="",
                                    owner=POSITRON.id, detail="can't find session: tron-kernels")
        assert shaped(error, session=POSITRON)["positron"] is True
        assert shaped(error, session=dataclasses.replace(POSITRON, group="my-sessions"))["positron"] is False
        assert shaped(error, session=None)["positron"] is True  # an owner the catalog lacks: cannot tell
        unowned = dataclasses.replace(error, owner="")  # an error before the scanner recorded the session's id
        assert shaped(unowned, session=None)["positron"] is True


def test_the_steward_a_stale_status_page_names():
    assert pages.stale_steward(page("steward")) == "nix-steward"
    colored = dataclasses.replace(page("steward"), detail="\x1b[33m" + STALE_STEWARD.replace("nix-", f"nix{ZWSP}-"))
    assert pages.stale_steward(colored) == "nix-steward"  # read as it is served
    for p in (page("stall"), page("error"), dataclasses.replace(page("stall"), detail=STALE_STEWARD),
              dataclasses.replace(page("steward"), detail="conductor-Nix_steward STATUS unchanged since x")):
        assert pages.stale_steward(p) is None


def test_the_steward_whose_conductor_a_page_is_about():
    # The whole-branch review's F10: a stale STATUS page and an error at `steward/conductor-<name>` each name the
    # steward whose own conductor session the engine gives the page; no other page names one.
    unread = dataclasses.replace(page("error"), where="steward/conductor-nix-steward", host="hera", session_id="")
    assert (pages.steward_of(unread), pages.steward_of(page("steward"))) == ("nix-steward", "nix-steward")
    for where in ("steward/conductor-Nix_steward", "steward/conductor-", "local/conductor-nix-steward/restart",
                  "steward/conductor-nix-steward/x"):
        assert pages.steward_of(dataclasses.replace(unread, where=where)) is None
    assert pages.steward_of(page("stall")) is None and pages.steward_of(page("error")) is None


# The coordinator's ruling on Task 26 (applied in Task 30c): a page's kind travels in its item's native, where
# withdrawal reads it, and no served text or private line of the scanner's stands in its place.

@pytest.mark.parametrize("p", PASS.pages, ids=[f"{p.kind}:{p.where}" for p in PASS.pages])
def test_every_page_item_keeps_the_scanners_kind_of_its_page(p):
    assert shaped(p)["native"]["kind"] == p.kind


def test_a_page_keeps_its_kind_whatever_it_is_shaped_as():
    nameless = dataclasses.replace(PROSE, session_id="")  # a question no session can be named for: a notice
    for p, session, shown in ((PROSE, IDLE, "chat"), (PROSE, MENU_OPEN, "poll"), (nameless, None, "notice"),
                              (page("stall"), IDLE, "notice"), (page("error"), None, "notice")):
        item = shaped(p, session=session)
        assert (item["kind"], item["native"]["kind"]) == (shown, p.kind)
    assert shape_pipe("scanner-silent", 1, "x", T0, "hera")["native"]["kind"] is None  # no page, no kind


# M11 of the whole-branch review: a question page's form is decided once, when it first registers, and kept, so that
# one page id never moves between the rest run, as a chat, and the blocking run, as a menu, with its session's
# substate.

def test_a_question_pages_form_is_the_one_it_first_took():
    p = said("Which layout?")
    assert (shaped(p, session=MENU_OPEN)["kind"], shaped(p, session=IDLE)["kind"]) == ("poll", "chat")  # as first seen
    for kept, session in (("prose", MENU_OPEN), ("menu", IDLE), ("notice", IDLE), ("prose", None)):
        item = shaped(p, session=session, form=kept)
        assert (item["kind"], item["source"]) == {"prose": ("chat", "page"), "menu": ("poll", "menu"),
                                                  "notice": ("notice", "page")}[kept]
    for kept in ("prose", "menu", "notice", "permission"):
        assert pages.page_form(shaped(p, session=MENU_OPEN, form=kept)) == (
            kept if kept != "permission" else "menu")  # no dialog in its text: its form is read again
    dialog = said("ls\n" + ASK)
    assert pages.page_form(shaped(dialog, session=IDLE)) == "permission"
    assert pages.page_form({"kind": "yesno", "source": "menu"}) is None  # no page's form


# A notice of a session the catalog lists offers that session's chat (phase 2A, Task 6; C1.2): via its discussion
# while its chat is bound, else by the direct route; a notice of no session has no Chat.

def test_a_listed_sessions_notice_offers_chat_by_the_direct_route():
    stall_page, host_error_page = page("stall"), page("error")
    item = shape_page(stall_page, session=IDLE, positron_hosts=(), first_seen=T0)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    assert shape_page(host_error_page, session=None, positron_hosts=(), first_seen=T0)["escapes"]["chat"] is None
    bound = shape_page(stall_page, session=IDLE, positron_hosts=(), first_seen=T0, bound=True)
    assert bound["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    assert (item["escapes"]["reply"], item["escapes"]["more"], item["escapes"]["drop"]) == (None, None, None)

def test_a_stale_stewards_notice_offers_its_conductor_sessions_chat():
    item = shape_page(page("steward"), session=STEWARD_SESSION, positron_hosts=(), first_seen=T0)
    assert item["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}

def test_a_question_notice_offers_no_chat_whatever_session_it_is_given():
    # a question that no session could be named for when it first registered keeps its form, and still needs the pane
    item = shape_page(said("Which layout?", session_id=""), session=IDLE, positron_hosts=(), first_seen=T0,
                      form="notice")
    assert (item["kind"], item["escapes"]["chat"], item["marks"]["needs_pane"]) == ("notice", None, ANSWER_IN_PANE)


def test_prose_message_is_the_pages_text_as_the_pane_showed_it():
    p = said("I found two layouts.\n\nShall I also migrate the 2025 archive now? \x1b[1mIt takes forty minutes.\x1b[0m")
    source_key, message = prose_message(p, "chat:" + p.session_id, T0)
    assert source_key == f"prose:{p.key}"
    assert (message["chat_id"], message["from"], message["format"], message["at"], message["binding"]) == (
        "chat:" + p.session_id, "agent", "pane", ts(T0), None)
    assert message["text"] == (
        "I found two layouts.\n\nShall I also migrate the 2025 archive now? It takes forty minutes.")
    assert message["ask"] == "Shall I also migrate the 2025 archive now?"
    whole = "Tell me which layout to keep."  # no question sentence: the whole text is the ask
    assert prose_message(said(whole), "chat:x", T0)[1]["ask"] == whole
    assert prose_message(said("Stuck on " + SECRET), "chat:x", T0)[1]["text"] == "Stuck on " + MASKED
