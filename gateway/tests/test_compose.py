"""The notification's composer (C7.1, C7.2, C11.5, C11.11): the title, the body's four parts, the ten rows of
buttons, the fit rule and its fallback, the replacement and its lines, the summary and the clear, each body checked
against C7.2's vector or the Home Assistant package's own `problems` template."""
import json
import sys
from functools import partial

import pytest

from agent_inbox import ids
from agent_inbox.devfleet import hapackage
from agent_inbox.model import asks_for_words, option
from agent_inbox.notify import compose
from agent_inbox.notify.compose import buttons_served, carries_nonce, compose_clear, encode, fits
from agent_inbox.vocab import positron_line
from tests.helpers import contract_blocks, make_ctx, poll

ORIGIN = "https://inbox.hera.lan"
SHORT = "https://a.bc"  # an origin 10 characters shorter, for what is measured with the link

# The composer as this module calls it: for production's origin, whose links the package's own pattern takes (C7.2).
compose_item = partial(compose.compose_item, origin=ORIGIN)
compose_replacement = partial(compose.compose_replacement, origin=ORIGIN)
compose_summary = partial(compose.compose_summary, origin=ORIGIN)
replacement_text = partial(compose.replacement_text, origin=ORIGIN)
line_or_not_sent = partial(compose.line_or_not_sent, origin=ORIGIN)

KEY = bytes(range(32))
TZ = "America/Los_Angeles"
RISKY = {"level": "risky", "rule": "permission-dialog", "context_word": None}
OPEN = ("open", "Open", False, False)
LATER = ("later", "Later", False, False)


def D1(**over):
    """C1.7's first example, D1's item, with `over` over it."""
    return {**json.loads(contract_blocks("1.7")[0]), **over}


def counter():
    """An Issue that gives the n-th call the nonce of n's 22 digits and records each call's arguments in `calls`."""
    def issue(*button):
        issue.calls.append(button)
        return f"{len(issue.calls):022d}"
    issue.calls = []
    return issue


def body(item, **kw):
    return compose_item(item, level="active", key=KEY, tz=TZ, issue=counter(), later=lambda: "L" * 22, **kw)


def shown(b):
    return [(x["kind"], x["title"], x["auth"], x["destructive"]) for x in b["buttons"]]


def ask(n, recommended=None, **over):
    return D1(options=[option(str(i), f"o{i}", recommended=i == recommended) for i in range(1, n + 1)], **over)


def test_the_contracts_examples_are_read_where_they_stand_and_a_poll_is_d1_stored(tmp_path):
    assert json.loads(contract_blocks("1.7")[0])["tag"] == "2805c8d5d9dfcc11"
    assert [json.loads(block)["op"] for block in contract_blocks("7.2")] == ["notify", "clear"]
    ctx = make_ctx(tmp_path)
    item = poll(ctx)
    assert (item["id"], item["stream"], item["tag"], item["rev"]) == (
        "qna:2b3b5c56de32", "blocking", "4eb450bb3e22b520", 1)                       # H1: its tag under the test key
    assert item["ask"] == D1()["ask"] and item["options"] == D1()["options"] and item["notified"] is None
    other = poll(ctx, item_id="qna:aaaaaaaaaaaa", state="answered", positron=True)
    assert (other["id"], other["stream"], other["positron"]) == ("qna:aaaaaaaaaaaa", None, True)

def test_c7_2s_example_is_composed_from_d1(monkeypatch):
    given = iter(["IQ1fYFGJ1gIYLRsnaQhxhg", "q2Lm0s8VbN4cX7zR1tY5wA", "Zp3kR8vT1yW6nB0dF4hJ2A"])
    monkeypatch.setattr(compose, "group_of", lambda session, key: "5d792aa5e3315692")   # H1: its group is given
    made = compose_item(D1(), level="active", key=KEY, tz=TZ, issue=lambda *button: next(given))
    assert made == json.loads(contract_blocks("7.2")[0]) and list(made) == list(json.loads(contract_blocks("7.2")[0]))
    assert len(made["body"]) == 157 and len(encode(made)) == 1023 and fits(made)
    assert buttons_served(made) == ["1", "2", "3", "open"] and carries_nonce(buttons_served(made))
    assert compose_clear("2805c8d5d9dfcc11") == json.loads(contract_blocks("7.2")[1])

def test_the_group_is_the_sessions_and_health_without_one():
    assert body(D1())["group"] == "f10774211135067e"                     # H1: D1's session under the test key
    assert body(D1(kind="notice", options=[], asker={**D1()["asker"], "session_id": None}))["group"] == "health"
    assert not carries_nonce(["later", "open"]) and not carries_nonce([]) and carries_nonce(["later", "read"])

def test_the_title():
    assert body(D1(kind="yesno", risk={"level": "risky", "rule": "permission-dialog", "context_word": None},
                   asker={**D1()["asker"], "title": "ingest-worker-2", "host": "andoria-08"}))["title"] == (
        "YES/NO ! · ingest-worker-2 · andoria-08")
    for title in (None, "t" * 90, "a\tb", "a\nb"):                       # no title, past 100, a tab, a line break
        assert body(D1(asker={**D1()["asker"], "title": title}))["title"] == "POLL · hera"
    assert len(body(D1(asker={**D1()["asker"], "title": "t" * 86}))["title"]) == 100   # exactly 100 is kept
    assert body(D1(asker={**D1()["asker"], "title": "t" * 87}))["title"] == "POLL · hera"   # and 101 is not
    untitled = {**D1()["asker"], "title": None}
    assert body(D1(kind="notice", options=[], risk={**RISKY, "level": "protected"}, asker=untitled))["title"] == (
        "NOTICE ! · hera")
    assert body(D1(kind="chat", options=[]))["title"] == "CHAT · ares-pipeline · hera"

def test_the_default_lines_four_forms():
    last = lambda **over: body(D1(**over))["body"].split("\n")[2]
    assert last() == "No deadline. The session waits."
    assert last(default={"text": "hold", "by_text": "17:00Z"}) == "Default by 17:00Z: hold"
    assert last(default={"text": "hold", "by_text": None}, deadline="2026-11-08T01:00:00.000Z") == "Default by 17:00: hold"
    assert last(default={"text": "hold", "by_text": None}) == "Default: hold"
    assert last(deadline="2026-11-08T01:00:00.000Z") == "Deadline 17:00"

def test_a_command_is_the_fourth_part_whole_with_its_warning():
    made = body(D1(kind="yesno", command={"text": "git push --force origin main", "warning": "This rewrites history",
                                           "clipped": False},
                   risk={"level": "risky", "rule": "permission-dialog", "context_word": None},
                   options=[option("1", "Yes"), option("2", "No")]))
    assert made["body"].split("\n")[-2:] == ["git push --force origin main", "This rewrites history"]
    plain = body(D1(command={"text": "make check", "warning": None, "clipped": False}))
    assert plain["body"].split("\n")[-2:] == ["No deadline. The session waits.", "make check"]

def test_a_chat_and_a_notice_have_the_ask_alone_and_a_part_an_item_lacks_is_left_out():
    assert body(D1(kind="chat", options=[]))["body"] == D1()["ask"]      # no options line and no default line
    assert body(D1(kind="notice", options=[], deadline="2026-11-08T01:00:00.000Z"))["body"] == D1()["ask"]
    assert body(D1(ask=None))["body"] == (
        "★1 File (2) only · 2 Both files — one migration · 3 Neither: leave café as is\nNo deadline. The session waits.")
    assert body(D1(options=[]))["body"] == D1()["ask"] + "\nNo deadline. The session waits."
    empty = body(D1(kind="chat", options=[], ask=None))                  # a body of no characters does not fit
    assert (empty["body"], shown(empty)) == ("Open it in the app to read it whole.", [LATER, OPEN])

@pytest.mark.parametrize("label, recommended, title", [
    ("File (2) only", True, "1 File (2) only ★"), ("x" * 20, False, "1 " + "x" * 20), ("x" * 21, False, "1"),
    ("x" * 21, True, "1 ★"), ("a\nb", True, "1 ★")])
def test_an_answer_buttons_title(label, recommended, title):
    made = body(D1(options=[option("1", label, recommended=recommended), option("2", "No")]))
    assert next(x["title"] for x in made["buttons"] if x["kind"] == "answer" and x["id"].split(":")[2] == "1") == title

def test_a_label_with_a_tab_makes_the_item_unfit():
    made = body(D1(options=[option("1", "a\tb"), option("2", "No")]))    # the options line carries the tab into the body
    assert shown(made) == [LATER, OPEN] and made["body"] == "Open it in the app to read it whole."

def test_a_title_that_would_pass_24_characters_gives_the_key_alone():
    # "12 " + 20 characters + " ★" is 25: the key alone; "9 " + 20 characters + " ★" is 24: kept (C7.2)
    made = body(D1(options=[option(str(n), "y" * 20, recommended=n == 12) for n in (10, 11, 12)]))
    assert made["buttons"][0]["title"] == "12 ★"
    nine = body(D1(options=[option("9", "y" * 20, recommended=True), option("8", "No")]))
    assert nine["buttons"][0]["title"] == "9 " + "y" * 20 + " ★" and len(nine["buttons"][0]["title"]) == 24

ROWS = [
    (ask(3, 2), [("answer", "2 o2 ★", False, False), ("answer", "1 o1", False, False), ("answer", "3 o3", False, False), OPEN]),
    (ask(2, 1), [("answer", "1 o1 ★", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(5, 4), [("answer", "4 o4 ★", False, False), ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(3), [LATER, ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), ("answer", "3 o3", False, False)]),
    (ask(2), [LATER, ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), OPEN]),
    (ask(4), [LATER, OPEN]),
    (ask(2, 1, kind="yesno", risk=RISKY), [LATER, ("answer", "2 o2", True, True), ("answer", "1 o1 ★", True, True), OPEN]),
    (ask(3, risk={**RISKY, "level": "protected"}), [LATER, ("answer", "1 o1", True, True), ("answer", "2 o2", True, True),
                                                    ("answer", "3 o3", True, True)]),
    (ask(4, 1, risk=RISKY), [LATER, OPEN]),
    (ask(2, marks={**D1()["marks"], "needs_pane": "Answer at the terminal"}), [LATER, OPEN]),
    (D1(options=[option("1", "o1", enabled=False), option("2", "o2", enabled=False)]), [LATER, OPEN]),
    (D1(kind="chat", options=[]), [LATER, ("reply", "Reply", True, False), ("done", "Done for now", False, False), OPEN]),
    (D1(kind="notice", options=[]), [("read", "Mark read", False, False), OPEN])]

@pytest.mark.parametrize("item, buttons", ROWS)
def test_the_ten_rows_of_buttons(item, buttons):
    assert shown(body(item)) == buttons

def test_the_first_row_that_fits_decides():
    pane = {**D1()["marks"], "needs_pane": "Answer at the terminal"}
    assert shown(body(D1(kind="notice", options=[], marks=pane))) == [LATER, OPEN]   # needs the pane, before a notice
    assert shown(body(D1(kind="chat", options=[], risk=RISKY))) == [                 # a chat, before its risk
        LATER, ("reply", "Reply", True, False), ("done", "Done for now", False, False), OPEN]
    assert shown(body(ask(2, risk=RISKY))) == [                                      # a risky poll of two keeps its order
        LATER, ("answer", "1 o1", True, True), ("answer", "2 o2", True, True), OPEN]
    one = D1(kind="yesno", risk=RISKY, options=[option("1", "Yes", enabled=False), option("2", "No")])
    assert shown(body(one)) == [LATER, ("answer", "2 No", True, True), OPEN]         # a yesno with one option to type
    assert shown(body(ask(2, kind="yesno"))) == [                                    # a routine yesno keeps its order
        LATER, ("answer", "1 o1", False, False), ("answer", "2 o2", False, False), OPEN]
    assert shown(body(ask(2, 2, kind="yesno"))) == [
        ("answer", "2 o2 ★", False, False), ("answer", "1 o1", False, False), OPEN]

def test_disabled_options_are_in_the_body_and_never_buttons_and_the_thresholds_count_the_enabled():
    options = [option("1", "o1"), option("2", "o2", enabled=False), option("3", "o3"), option("4", "o4")]
    made = body(D1(options=options))
    assert "1 o1 · 2 o2 · 3 o3 · 4 o4" in made["body"]
    assert shown(made) == [LATER, ("answer", "1 o1", False, False), ("answer", "3 o3", False, False),
                           ("answer", "4 o4", False, False)]                      # three enabled: the row of up to 3
    assert shown(body(D1(options=[option("1", "o1", recommended=True, enabled=False), option("2", "o2")])))[0] == LATER

def test_every_button_id_carries_the_items_tag_its_choice_and_a_nonce_of_its_own():
    issue = counter()
    made = compose_item(D1(), level="passive", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    ids_ = [x["id"] for x in made["buttons"] if x["kind"] == "answer"]
    assert ids_ == [f"AINBOX:2805c8d5d9dfcc11:{n}:{n:022d}" for n in (1, 2, 3)]
    assert issue.calls == [("1", "answer", False, False), ("2", "answer", False, False), ("3", "answer", False, False)]
    assert made["buttons"][-1] == {"kind": "open", "id": None, "title": "Open", "auth": False, "destructive": False,
                                   "placeholder": None, "uri": "https://inbox.hera.lan/item/2805c8d5d9dfcc11"}
    assert made["level"] == "passive" and made["action_data"] == {"tag": "2805c8d5d9dfcc11"}
    later = body(ask(4))["buttons"][0]
    assert later == {"kind": "later", "id": "AINBOX:2805c8d5d9dfcc11:later:" + "L" * 22, "title": "Later", "auth": False,
                     "destructive": False, "placeholder": None, "uri": None}

def test_reply_mark_read_and_done_for_now_carry_their_choices_and_a_risky_answer_its_flags():
    issue = counter()
    chat = compose_item(D1(kind="chat", options=[]), level="active", key=KEY, tz=TZ, issue=issue,
                        later=lambda: "L" * 22)
    assert issue.calls == [("reply", "reply", True, False), ("done", "done", False, False)]   # in the buttons' order
    assert [x["id"] for x in chat["buttons"]] == [
        "AINBOX:2805c8d5d9dfcc11:later:" + "L" * 22, f"AINBOX:2805c8d5d9dfcc11:reply:{1:022d}",
        f"AINBOX:2805c8d5d9dfcc11:done:{2:022d}", None]
    assert buttons_served(chat) == ["later", "reply", "done", "open"] and chat["buttons"][1]["placeholder"] is None
    issue = counter()
    notice = compose_item(D1(kind="notice", options=[]), level="time-sensitive", key=KEY, tz=TZ, issue=issue)
    assert issue.calls == [("read", "read", False, False)] and buttons_served(notice) == ["read", "open"]
    assert notice["buttons"][0]["id"] == f"AINBOX:2805c8d5d9dfcc11:read:{1:022d}"
    assert notice["level"] == "time-sensitive"
    issue = counter()
    risky = compose_item(ask(2, 1, kind="yesno", risk=RISKY), level="active", key=KEY, tz=TZ, issue=issue)
    assert issue.calls == [("2", "answer", True, True), ("1", "answer", True, True)]
    assert buttons_served(risky) == ["later", "2", "1", "open"]
    assert ids.NONCE.fullmatch(risky["buttons"][0]["id"].split(":")[3])               # Later's own, never issued

@pytest.mark.parametrize("over", [
    {"ask": "x" * 1500},                                                          # the body passes 1,500 characters
    {"command": {"text": "printf 'a\tb'", "warning": None, "clipped": False}},     # a tab, which the script refuses
    {"ask": "é" * 1380},                                    # a body of 1,490 characters, a webhook body of 3,740 bytes
    {"command": {"text": "c" * 4096, "warning": None, "clipped": False}}])
def test_an_item_that_does_not_fit_keeps_its_title_and_takes_later_and_open(over):
    issue = counter()
    made = compose_item(D1(**over), level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    assert made["title"] == "POLL · ares-pipeline · hera" and made["body"] == "Open it in the app to read it whole."
    assert shown(made) == [LATER, OPEN] and issue.calls == [] and fits(made)

def test_the_fit_rule_is_the_one_measure():
    exact = D1(ask="x" * (1500 - (157 - len(D1()["ask"]))))                        # a body of exactly 1,500
    assert len(body(exact)["body"]) == 1500 and shown(body(exact))[-1] == OPEN and len(shown(body(exact))) == 4
    wide = D1(ask="é" * 1380)                                                      # within the characters, past the bytes
    assert len(wide["ask"]) + 110 == 1490 and shown(body(wide)) == [LATER, OPEN]
    assert len(shown(body(D1(ask="e" * 1380)))) == 4                               # the same characters in 1 byte each fit
    made = body(D1())
    assert fits(made) and not fits({**made, "body": ""}) and not fits({**made, "body": "x" * 1501})
    assert fits({**made, "body": "a\nb"}) and not fits({**made, "body": "a\tb"})
    room = 3000 - len(encode({**made, "body": ""}))                               # 3,000 bytes fit, and one more does not
    edge = {**made, "body": "é" * 1000 + "x" * (room - 2000)}
    assert len(encode(edge)) == 3000 and len(edge["body"]) < 1500 and fits(edge)
    assert not fits({**edge, "body": edge["body"] + "x"}) and not fits({**edge, "title": edge["title"] + "x"})

def test_a_positron_item_says_only_positron_item():
    issue = counter()
    made = compose_item(D1(positron=True), level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    assert (made["title"], made["body"], shown(made), issue.calls) == ("", "Positron item", [LATER, OPEN], [])
    assert "ares-pipeline" not in encode(made).decode() and "migration" not in encode(made).decode()

def test_a_replacement_keeps_the_tag_and_drops_the_buttons():
    closed = D1(state="resolved_elsewhere", stream=None,
                reason={"code": "answered_in_pane", "text": "Answered at the terminal: 2", "at": "2026-11-07T22:21:00.000Z"})
    text = replacement_text(closed, "withdrawn", TZ)
    assert text == "Answered at the terminal: 2 · 14:21"
    made = compose_replacement(closed, text, key=KEY)
    assert (made["level"], made["buttons"], made["body"], made["title"], made["tag"]) == (
        "passive", [], text, "POLL · ares-pipeline · hera", "2805c8d5d9dfcc11")
    assert list(made) == list(json.loads(contract_blocks("7.2")[0]))
    assert (made["group"], made["url"], made["action_data"]) == (
        "f10774211135067e", "https://inbox.hera.lan/item/2805c8d5d9dfcc11", {"tag": "2805c8d5d9dfcc11"})
    done = D1(kind="chat", reason={"code": "done_for_now", "text": "Done for now 14:21", "at": "2026-11-07T22:21:00.000Z"})
    assert replacement_text(done, "withdrawn", TZ) == "Done for now 14:21"          # it carries its own time
    expired = D1(kind="notice", state="cleared", stream=None,
                 reason={"code": "expired", "text": "Expired 14:21", "at": "2026-11-07T22:21:00.000Z"})
    assert replacement_text(expired, "withdrawn", TZ) == "Expired 14:21"            # and so does a notice past its day
    quoted = D1(reason={"code": "default_applied", "text": "Default applied: a\tb, 17:00Z", "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(quoted, "withdrawn", TZ) == "Default applied 17:00Z"   # the Positron form quotes nothing
    timed = D1(reason={"code": "default_applied", "text": "Default applied: at 09:30Z\tor so, 17:00Z",
                       "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(timed, "withdrawn", TZ) == "Default applied 17:00Z"    # the time at the text's end, not the default's
    untimed = D1(reason={"code": "default_applied", "text": "Default applied: a\tb", "at": "2026-11-08T01:00:00.000Z"})
    assert replacement_text(untimed, "withdrawn", TZ) == "Not sent"                # no time to be had: nothing is guessed
    assert compose_replacement(D1(positron=True), "Marked read · 14:21", key=KEY)["title"] == ""
    assert replacement_text(D1(), "answered_in_pane", TZ, key="2") == "Not sent: already answered at the terminal (2)"
    assert replacement_text(D1(), "paused", TZ) == "Not sent: answers paused on hera"

def test_a_withdrawn_line_whose_reason_carries_its_own_time_stands_alone():
    at = "2026-11-08T01:00:30.000Z"
    closed = lambda code, text, **over: D1(reason={"code": code, "text": text, "at": at}, **over)
    for code, text in (("default_applied", "Default applied: hold, 17:00Z"), ("cleared", "Running again 17:00"),
                       ("not_applied", "Default applied 17:00Z: hold; your 2 was not applied")):
        assert replacement_text(closed(code, text), "withdrawn", TZ) == text
    withdrawn = lambda *reason, **over: replacement_text(closed(*reason, **over), "withdrawn", TZ)
    assert withdrawn("dropped", "Dropped: hold applies") == "Dropped: hold applies · 17:00"
    assert withdrawn("dropped", "Dropped 17:00", positron=True) == "Dropped 17:00"   # a Positron item's carries its own
    assert withdrawn("marked_read", "Marked read", positron=True) == "Marked read · 17:00"

def test_a_line_that_cannot_go_as_it_stands_takes_its_positron_form_or_not_sent():
    at = "2026-11-08T01:00:30.000Z"
    closed = lambda code, text, **over: D1(reason={"code": code, "text": text, "at": at}, **over)
    answered = {"choice": "2"}                                                    # all that the form reads of an answer
    broken = closed("not_applied", "Default applied 17:00Z: at 09:30Z\nor so; your 2 was not applied", answer=answered)
    assert replacement_text(broken, "withdrawn", TZ) == "Default applied 17:00Z; your 2 was not applied"
    for answer in (None, {"choice": None}, {"choice": "2\t"}):               # no key to be had, or one that cannot go
        assert replacement_text({**broken, "answer": answer}, "withdrawn", TZ) == "Not sent"
    moved = closed("not_applied", "Was: Default applied 17:00Z\nhold; your 2 was not applied", answer=answered)
    assert replacement_text(moved, "withdrawn", TZ) == "Not sent"                 # not where the template has it
    late = closed("not_applied", "Default applied: a\nb at 09:30Z; your 2 was not applied", answer=answered)
    assert replacement_text(late, "withdrawn", TZ) == "Not sent"                  # the time is read at the text's start
    assert replacement_text(closed("dropped", "Dropped: a\tb applies"), "withdrawn", TZ) == "Dropped 17:00"
    twice = closed("default_applied", "Default applied: a, 09:30Z\tb, 17:00Z")   # a default that ends as the text does
    assert replacement_text(twice, "withdrawn", TZ) == "Default applied 17:00Z"
    long = closed("default_applied", "Default applied: " + "d" * 1500 + ", 17:00Z")
    assert replacement_text(long, "withdrawn", TZ) == "Default applied 17:00Z"   # past the body's 1,500 characters
    whole = closed("default_applied", "Default applied: " + "d" * 1475 + ", 17:00Z")
    assert len(replacement_text(whole, "withdrawn", TZ)) == 1500                  # exactly 1,500 goes as it stands
    assert replacement_text(closed("answered_in_pane", "Answered at the terminal: a\tb"), "withdrawn", TZ) == "Not sent"
    assert replacement_text(D1(), "answered_in_pane", TZ, key="a\nb") == "Not sent"   # a code with no Positron form
    assert replacement_text(D1(), "unconfirmed", TZ) == "Unconfirmed: check the terminal"
    assert replacement_text(D1(), "changed", TZ) == "Not sent: the question changed"
    assert replacement_text(D1(), "not_sent", TZ) == "Not sent"

# M14 of the notifier's whole-branch review, as ruled: a replacement's line is held to the bytes that keep the call
# deliverable, C7.2's one measure (`fits`), and not to its 1,500 characters alone. The three texts are the review's
# probes: a quoted default of 1,470 characters in two-byte, three-byte and four-byte text.
def unheld(item, text):
    """`item`'s replacement with `text` as its body whatever it is: what was posted before the line was measured."""
    return {**compose_replacement(item, "x", key=KEY), "body": text}


@pytest.mark.parametrize("char, size", [("é", 3213), ("€", 4683), ("😀", 6153)], ids=["2 bytes", "3 bytes", "4 bytes"])
def test_a_line_within_the_characters_and_past_the_bytes_takes_its_positron_form_or_not_sent(char, size):
    at = "2026-11-08T01:00:30.000Z"
    text = "Default applied: " + char * 1470 + ", 17:00Z"
    closed = D1(reason={"code": "default_applied", "text": text, "at": at})
    assert len(text) <= 1500 and len(encode(unheld(closed, text))) == size and not fits(unheld(closed, text))
    assert replacement_text(closed, "withdrawn", TZ) == "Default applied 17:00Z"   # the form that quotes nothing
    pane = D1(reason={"code": "answered_in_pane", "text": "Answered at the terminal: " + char * 1470, "at": at})
    assert replacement_text(pane, "withdrawn", TZ) == "Not sent"                    # a code with no Positron form
    assert replacement_text(D1(), "answered_in_pane", TZ, key=char * 1450) == "Not sent"
    assert line_or_not_sent(D1(), char * 1470) == "Not sent"
    made = compose_replacement(closed, text, key=KEY)                              # the composer holds it by itself
    assert made["body"] == "Not sent" and fits(made) and hapackage.problems(json.loads(encode(made))) == []


def test_a_replacements_line_is_measured_in_the_body_it_goes_into():
    room = lambda item: 3000 - len(encode(unheld(item, "")))                       # the bytes left for the line
    filled = lambda n: "é" * (n // 2) + "x" * (n % 2)                              # a line of n bytes, under 1,500 characters
    notice = D1(kind="notice", options=[], asker={**D1()["asker"], "session_id": None})
    for item in (D1(), notice, D1(asker={**D1()["asker"], "title": "é" * 80}), D1(positron=True)):
        line = filled(room(item))
        assert len(line) < 1500 and line_or_not_sent(item, line) == line
        assert len(encode(compose_replacement(item, line, key=KEY))) == 3000       # 3,000 bytes go, and one more does not
        assert line_or_not_sent(item, line + "x") == "Not sent"
        assert compose_replacement(item, line + "x", key=KEY)["body"] == "Not sent"
    # each part of the body counts: a notice's group is `health`, 10 bytes less than a session's, and its kind's
    # label 2 more than a poll's; a Positron item's title is empty
    assert room(notice) == room(D1()) + 10 - 2
    assert room(D1(positron=True)) == room(D1()) + len("POLL · ares-pipeline · hera".encode())


def test_line_or_not_sent_is_the_one_rule_for_a_replacements_line():
    # M2 of the same review: the rule is the composer's public word, which the notifier's lines share.
    for text in (None, 7, "", "a\tb", "two\nlines", "a\x7fb", "x" * 1501):
        assert line_or_not_sent(D1(), text) == "Not sent"
        assert compose_replacement(D1(), text, key=KEY)["body"] == "Not sent"       # whatever a caller gives it
    for text in ("x", "x" * 1500, "Recorded ✓ 14:21", "Not sent"):
        assert line_or_not_sent(D1(), text) == text and compose_replacement(D1(), text, key=KEY)["body"] == text


def test_the_summary():
    made = compose_summary(KEY, n=12, host="andoria-08", level="active")
    assert made == {"v": 1, "op": "notify", "title": "Agent inbox", "body": "12 blocking items from andoria-08",
                    "level": "active", "tag": "52594a91128aeb51", "group": "8db04248183744a8",
                    "url": "https://inbox.hera.lan/stream",
                    "action_data": {"tag": "52594a91128aeb51"},
                    "buttons": [{"kind": "open", "id": None, "title": "Open", "auth": False, "destructive": False,
                                 "placeholder": None, "uri": "https://inbox.hera.lan/stream"}]}
    assert compose_summary(KEY, n=1, host="hera", level="passive")["body"] == "1 blocking item from hera"
    assert compose_summary(KEY, n=2, host=None, level="passive")["body"] == "2 blocking items"
    assert compose_summary(KEY, n=1, host=None, level="passive")["body"] == "1 blocking item"

# M13 of the notifier's whole-branch review, as ruled: the script takes an answer button's key of `[1-9][0-9]?|[A-Z]`
# and a title of at most 100 characters with no control (C7.2). An item with an option's key or a host outside
# those gets Later and Open, and never a body the script refuses, which would never reach the phone.
OFF_KEYS = ("0", "100", "a", "01", "1 ", "", "é", "AA", "1\n")
OFF_HOSTS = ("h" * 101, "a\tb", "a\nb", "h" * 94)                     # the last: `POLL · ` and 94 characters are 101


@pytest.mark.parametrize("key", OFF_KEYS)
def test_an_option_whose_key_the_script_would_refuse_gives_later_and_open(key):
    issue = counter()
    item = D1(options=[option("1", "o1"), option(key, "odd")])
    made = compose_item(item, level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    assert shown(made) == [LATER, OPEN] and issue.calls == []          # no answer button, and so no nonce
    if "\n" not in key:                                                # the item's own text stays, where it fits
        assert made["body"].split("\n")[1] == f"1 o1 · {key} odd" and made["title"] == "POLL · ares-pipeline · hera"
    assert hapackage.problems(json.loads(encode(made))) == []
    guarded = body(D1(kind="yesno", risk=RISKY, options=[option("1", "Yes"), option(key, "No")]))
    assert shown(guarded) == [LATER, OPEN]
    # a key that is no button's is no matter: a disabled option is in the body alone
    off = body(D1(options=[option("1", "o1"), option(key, "odd", enabled=False)]))
    assert shown(off) == [LATER, ("answer", "1 o1", False, False), OPEN]
    assert hapackage.problems(json.loads(encode(off))) == []


def test_the_keys_the_script_takes_are_the_ids_own():
    for key in ("1", "9", "10", "99", "A", "Z"):
        made = body(D1(options=[option(key, "o")]))
        assert shown(made) == [LATER, ("answer", f"{key} o", False, False), OPEN] and ids.OPTION_KEY.fullmatch(key)
        assert hapackage.problems(json.loads(encode(made))) == []


@pytest.mark.parametrize("host", OFF_HOSTS)
@pytest.mark.parametrize("over", [{}, {"risk": RISKY}, {"kind": "notice", "options": []}, {"kind": "chat", "options": []},
                                  {"asker_title": None}],
                         ids=["a poll", "a risky poll", "a notice", "a chat", "untitled"])
def test_a_host_that_cannot_stand_in_a_title_gives_the_kind_alone_with_later_and_open(host, over):
    over = dict(over)
    asker = {**D1()["asker"], "host": host, **({"title": over.pop("asker_title")} if "asker_title" in over else {})}
    item = D1(asker=asker, **over)
    issue = counter()
    made = compose_item(item, level="active", key=KEY, tz=TZ, issue=issue, later=lambda: "L" * 22)
    kind = {"poll": "POLL", "notice": "NOTICE", "chat": "CHAT"}[item["kind"]]
    assert made["title"] == kind and shown(made) == [LATER, OPEN] and issue.calls == []
    assert made["body"].split("\n")[0] == D1()["ask"]                  # the item's own text stays
    assert hapackage.problems(json.loads(encode(made))) == []
    replaced = compose_replacement(item, "Not sent", key=KEY)          # a replacement's title is the same one
    assert replaced["title"] == kind and hapackage.problems(json.loads(encode(replaced))) == []


# A session's own question that lists no option: `ASK`, as the web page tags its row (CC-197, CC-203; J236).

def asks(**over):
    """D1's item as a session's own question that lists no option: a `page:` item that names its call."""
    return D1(**{"id": "page:" + "e6" * 16, "options": [],
                 "native": {**D1()["native"], "router_id": None, "tool_use_id": "call_1"}, **over})


def test_a_sessions_question_that_lists_no_option_is_titled_ask_and_no_poll():
    from agent_inbox.vocab import ASK_LABEL, KIND_LABELS
    assert ASK_LABEL == "ASK" and ASK_LABEL not in KIND_LABELS.values()
    assert asks_for_words(asks()) and not asks_for_words(D1())
    assert not asks_for_words({"kind": "poll", "id": "page:" + "e6" * 16})   # an item that lacks a key is none
    made = body(asks())
    assert made["title"] == "ASK · ares-pipeline · hera" and hapackage.problems(json.loads(encode(made))) == []
    assert made["body"].split("\n")[0] == D1()["ask"] and " · " not in made["body"]    # and no line of options
    assert body(asks(kind="yesno"))["title"] == "ASK · ares-pipeline · hera"           # a yes/no by its kind, the same
    assert body(asks(risk=RISKY))["title"] == "ASK ! · ares-pipeline · hera"
    assert body(asks(asker={**D1()["asker"], "title": None}))["title"] == "ASK · hera"
    assert body(asks(risk=RISKY, asker={**D1()["asker"], "title": "t" * 90}))["title"] == "ASK ! · hera"
    # Its close's line stands under the same title: a closed item is tagged as its card was, and has no Reply
    closed = asks(state="answered", stream=None, escapes={**D1()["escapes"], "reply": None})
    assert compose_replacement(closed, "Not sent", key=KEY)["title"] == "ASK · ares-pipeline · hera"


def test_the_word_ask_is_fitted_to_the_title_as_a_kinds_word_is():
    untitled = {**D1()["asker"], "title": None}
    edge = body(asks(asker={**untitled, "host": "h" * 94}))                            # `ASK · ` and 94 are 100
    assert edge["title"] == "ASK · " + "h" * 94 and len(edge["title"]) == 100
    assert body(D1(asker={**untitled, "host": "h" * 94}))["title"] == "POLL"           # where a poll's is 101
    alone = body(asks(asker={**untitled, "host": "h" * 95}))                           # no host that fits: the word alone
    assert alone["title"] == "ASK" and shown(alone) == [LATER, OPEN]
    assert hapackage.problems(json.loads(encode(alone))) == []


def test_a_positron_question_of_no_option_keeps_its_empty_title_and_its_fixed_line():
    made = body(asks(positron=True))
    assert (made["title"], made["body"]) == ("", "Positron item") and "ASK" not in encode(made).decode()
    closed = asks(positron=True, state="resolved_elsewhere", stream=None,
                  reason={"code": "answered_in_pane", "text": "Answered at the terminal", "at": "2026-11-07T22:21:00.000Z"})
    replaced = compose_replacement(closed, replacement_text(closed, "withdrawn", TZ), key=KEY)
    assert replaced["title"] == "" and "ASK" not in encode(replaced).decode()


NOT_ASKS = [({"id": "qna:2b3b5c56de32"}, "POLL"), ({"id": "ask:2b3b5c56de32"}, "POLL"),
            ({"options": D1()["options"]}, "POLL"),
            ({"native": {**D1()["native"], "tool_use_id": None}}, "POLL"),
            ({"native": {**D1()["native"], "tool_use_id": "broker:call_1"}}, "POLL"),
            ({"direct": {"spec": {}}}, "POLL"), ({"form": {"step": 1, "steps": 2}}, "POLL"),
            ({"marks": {**D1()["marks"], "needs_pane": "Answer at the terminal"}}, "POLL"),
            ({"kind": "chat"}, "CHAT"), ({"kind": "notice"}, "NOTICE")]


@pytest.mark.parametrize("over, kind", NOT_ASKS, ids=[", ".join(over) + ": " + str(next(iter(over.values())))[:24]
                                                      for over, _ in NOT_ASKS])
def test_only_a_sessions_own_question_with_no_option_form_or_mark_is_titled_ask(over, kind):
    item = asks(**over)
    assert not asks_for_words(item)
    assert compose.compose_replacement(item, "Not sent", key=KEY, origin=ORIGIN)["title"] == f"{kind} · ares-pipeline · hera"


def test_the_shapers_own_item_of_a_question_with_no_option_is_one_that_asks_for_words():
    from agent_inbox.readers.pinative import Asked
    from agent_inbox.shape.piask import shape_pi_ask
    from tests.helpers import CTX_NOW
    from tests.test_piasks import PI
    several = (("SQLite", None), ("Postgres", None))
    shaped = [shape_pi_ask(PI, Asked("call_1", None, "Which store?", None, options), positron_hosts=(),
                           first_seen=CTX_NOW) for options in ((), several)]
    assert [(one["kind"], asks_for_words(one), compose._kind(one)) for one in shaped] == [
        ("poll", True, "ASK"), ("poll", False, "POLL")]
    at_editor = shape_pi_ask(PI, Asked("call_1", None, "Which store?", None, several, editor="empty"),
                             positron_hosts=(), first_seen=CTX_NOW)
    assert at_editor["options_via"] == "native-text" and compose._kind(at_editor) == "POLL"   # its options are live


def test_a_host_of_the_titles_last_character_keeps_its_title_and_its_buttons():
    made = body(D1(asker={**D1()["asker"], "host": "h" * 93, "title": None}))      # `POLL · ` and 93 are 100
    assert made["title"] == "POLL · " + "h" * 93 and len(made["title"]) == 100 and len(shown(made)) == 4
    long = body(D1(asker={**D1()["asker"], "host": "h" * 93}))                     # with its title it would pass
    assert long["title"] == "POLL · " + "h" * 93 and len(shown(long)) == 4
    risky = body(D1(risk=RISKY, asker={**D1()["asker"], "host": "h" * 91, "title": None}))
    assert risky["title"] == "POLL ! · " + "h" * 91 and len(risky["title"]) == 100
    assert body(D1(risk=RISKY, asker={**D1()["asker"], "host": "h" * 92, "title": None}))["title"] == "POLL"
    assert body(D1(positron=True, asker={**D1()["asker"], "host": "h" * 200}))["title"] == ""   # never read


def test_every_composed_body_passes_the_packages_own_template():
    bodies = [body(item) for item, _ in ROWS]
    bodies += [body(D1(positron=True)), body(D1(ask="x" * 1500)), compose_summary(KEY, n=3, host=None, level="active"),
               compose_clear("2805c8d5d9dfcc11"), compose_replacement(D1(), "Not sent", key=KEY),
               body(D1(asker={**D1()["asker"], "title": "t" * 120})),
               body(D1(options=[option("1", "a\nb"), option("2", "x" * 40)]))]
    bodies += [body(D1(options=[option("1", "o1"), option(key, "odd")])) for key in OFF_KEYS]
    bodies += [body(D1(asker={**D1()["asker"], "host": host})) for host in OFF_HOSTS]
    bodies += [compose_replacement(D1(asker={**D1()["asker"], "host": host}), "x\ty", key=KEY) for host in OFF_HOSTS]
    for made in bodies:
        assert hapackage.problems(json.loads(encode(made))) == [], made["title"]
    assert hapackage.problems({**bodies[0], "extra": 1}) == ["keys"]
    assert "title" in hapackage.problems({**bodies[0], "title": "a\tb"})

def test_the_template_names_what_it_refuses():
    made = body(D1())
    assert hapackage.problems(None) == ["call"] and hapackage.problems([made]) == ["call"]
    assert hapackage.problems({"v": 1, "op": "clear", "tag": "2805c8d5d9dfcc11", "level": "active"}) == ["keys"]
    assert hapackage.problems({**made, "body": "a\tb"}) == ["body"]
    assert hapackage.problems({**made, "buttons": made["buttons"] + [made["buttons"][-1]]}) == ["buttons"]
    assert hapackage.problems({**made, "buttons": [{**made["buttons"][0], "title": "x" * 25}]}) == ["button 1"]

def test_the_package_is_unavailable_without_its_file_or_its_two_libraries(monkeypatch, tmp_path):
    with monkeypatch.context() as patch:
        patch.setattr(hapackage, "PACKAGE", tmp_path / "agent_inbox.yaml")
        with pytest.raises(hapackage.Unavailable, match="no package file at .*agent_inbox.yaml"):
            hapackage.problems({})
    for name in ("jinja2", "yaml"):
        with monkeypatch.context() as patch:
            patch.setitem(sys.modules, name, None)                        # an import of it is an ImportError
            with pytest.raises(hapackage.Unavailable, match=f"`{name}` cannot be imported"):
                hapackage.problems({})
    assert hapackage.problems(compose_clear("2805c8d5d9dfcc11")) == []    # and with all three it renders again


E_ACUTE = "\u00e9"                      # two bytes of UTF-8 and one character


def at(origin, item=None, **kw):
    return compose.compose_item(item or D1(), level="active", key=KEY, tz=TZ, issue=counter(),
                                later=lambda: "L" * 22, origin=origin, **kw)


def test_links_are_built_from_the_origin():
    made = at(ORIGIN)
    assert made["url"] == made["buttons"][-1]["uri"] == "https://inbox.hera.lan/item/2805c8d5d9dfcc11"
    assert compose.compose_replacement(D1(), "Not sent", key=KEY, origin=ORIGIN)["url"] == made["url"]
    summary = compose.compose_summary(KEY, n=2, host=None, level="active", origin=ORIGIN)
    assert summary["url"] == summary["buttons"][0]["uri"] == "https://inbox.hera.lan/stream"
    assert at("http://127.0.0.1:7444")["url"] == "http://127.0.0.1:7444/item/2805c8d5d9dfcc11"
    assert (len(encode(at(SHORT))), len(encode(made))) == (1003, 1023)       # computed: the link stands twice
    assert (compose.item_url("2805c8d5d9dfcc11", ORIGIN), compose.stream_url(ORIGIN)) == (
        "https://inbox.hera.lan/item/2805c8d5d9dfcc11", "https://inbox.hera.lan/stream")


def test_the_fit_rule_measures_the_link_that_is_sent():
    edge = D1(ask=E_ACUTE * 1000 + "x" * 44)                # computed: 3,000 bytes with the link under SHORT
    assert len(encode(at(SHORT, edge))) == 3000 and len(shown(at(SHORT, edge))) == 4
    longer = at(ORIGIN, edge)                               # 20 bytes more: it does not fit
    assert shown(longer) == [LATER, OPEN] and longer["body"] == "Open it in the app to read it whole."
    assert longer["url"].startswith(ORIGIN) and fits(longer)
    room = D1(ask=E_ACUTE * 990 + "x" * 44)                 # computed: 3,000 bytes with production's link
    assert len(encode(at(ORIGIN, room))) == 3000 and len(shown(at(ORIGIN, room))) == 4


def test_a_replacements_line_is_measured_with_the_link_it_goes_out_under():
    spare = lambda origin: 3000 - len(encode({**compose.compose_replacement(D1(), "x", key=KEY, origin=origin),
                                              "body": ""}))
    assert spare(SHORT) == spare(ORIGIN) + 10               # the link stands once in a replacement
    line = E_ACUTE * (spare(SHORT) // 2) + "x" * (spare(SHORT) % 2)
    assert compose.line_or_not_sent(D1(), line, SHORT) == line
    assert compose.line_or_not_sent(D1(), line, ORIGIN) == "Not sent"
    assert compose.replacement_text(D1(), "answered_in_pane", TZ, origin=ORIGIN, key="2") == (
        "Not sent: already answered at the terminal (2)")


# P1 of the notifications' review (Task 1), as ruled: the origin's effect on a replacement's line is held at each
# place where `replacement_text` hands the origin on, since a hand-off lost in a later move would post a body past
# Home Assistant's 3,000 bytes. Each line below fills D1's replacement under the native link to its last byte, in
# text of two bytes a character, so that under ORIGIN, whose link is 12 bytes longer, it cannot stand.
def spare(origin):
    """The bytes left for the line of D1's replacement under `origin`'s link."""
    return 3000 - len(encode({**compose.compose_replacement(D1(), "x", key=KEY, origin=origin), "body": ""}))


def filling(n):
    """A text of `n` bytes of UTF-8 in two-byte characters, with one `x` where `n` is odd."""
    return E_ACUTE * (n // 2) + "x" * (n % 2)


def test_a_line_of_the_vocabulary_at_the_edge_stands_under_the_native_link_and_is_not_sent_under_the_origin():
    line = lambda key, origin=None: compose.replacement_text(D1(), "answered_in_pane", TZ, origin=origin, key=key)
    key = filling(spare(None) - len(line("").encode()))
    assert line(key).endswith(f"({key})") and len(line(key).encode()) == spare(None) and len(line(key)) < 1500
    assert line(key + "x") == "Not sent"                    # the edge: one byte more does not stand there either
    assert line(key, ORIGIN) == "Not sent"                  # compose.py: the hand-off of a code that is no withdrawal


def test_a_withdrawn_reason_at_the_edge_stands_under_the_native_link_and_takes_its_positron_form_under_the_origin():
    at = "2026-11-08T01:00:30.000Z"
    reason = lambda quoted: {"code": "default_applied", "text": f"Default applied: {quoted}, 17:00Z", "at": at}
    closed = lambda quoted: D1(reason=reason(quoted))
    line = lambda quoted, origin=None: compose.replacement_text(closed(quoted), "withdrawn", TZ, origin=origin)
    quoted = filling(spare(None) - len(line("").encode()))
    assert line(quoted) == closed(quoted)["reason"]["text"] and len(line(quoted).encode()) == spare(None)
    assert len(line(quoted)) < 1500 and line(quoted + "x") == positron_line("default_applied", TZ, hhmm="17:00")
    assert line(quoted, ORIGIN) == positron_line("default_applied", TZ, hhmm="17:00")   # the measure of the reason


def test_a_positron_form_at_the_edge_stands_under_the_native_link_and_is_not_sent_under_the_origin():
    at = "2026-11-08T01:00:30.000Z"
    text = "Default applied 17:00Z: a\tb; your 2 was not applied"                 # a tab: it cannot go as it stands
    closed = lambda key: D1(reason={"code": "not_applied", "text": text, "at": at}, answer={"choice": key})
    line = lambda key, origin=None: compose.replacement_text(closed(key), "withdrawn", TZ, origin=origin)
    key = filling(spare(None) - len(line("").encode()))
    assert line(key) == positron_line("not_applied", TZ, hhmm="17:00", key=key)   # the form, which quotes the key
    assert len(line(key).encode()) == spare(None) and len(line(key)) < 1500 and line(key + "x") == "Not sent"
    assert line(key, ORIGIN) == "Not sent"                  # the fall-through: the form is measured there too
