# gateway/tests/test_lifecycle.py
import copy, json
import pytest
from agent_inbox.model import blank_item
from agent_inbox.lifecycle import stream_of, close, reopen, mark_read, counts
from agent_inbox.lifecycle import MARK_READ_RETURN_S, QUESTION_RETURN_S, RUN_STATES
from agent_inbox.model import asks_for_words
from agent_inbox.store import events_after, get_item, open_items, put_item
from agent_inbox.vocab import POSITRON_REASONS, REASONS

TZ = "America/Los_Angeles"
NOW = 1794090005.0

def item(item_id, kind="poll", blocking=False, ts=False, host="hera", state="open", positron=False):
    i = blank_item(item_id, kind, "menu", host=host)
    i["blocking"]["value"], i["time_sensitive"]["value"], i["state"], i["positron"] = blocking, ts, state, positron
    i["stream"] = stream_of(i)
    return i

def test_streams():
    assert stream_of(item("qna:000000000001", blocking=True)) == "blocking"
    assert stream_of(item("qna:000000000002")) == "rest"
    assert stream_of(item("qna:000000000003", state="uncertain", blocking=True)) == "blocking"
    refused = item("qna:000000000004", state="refused")
    assert stream_of(refused, question_open=True) == "rest" and stream_of(refused, question_open=False) is None
    for state in ("held", "sending", "answered", "marked_read", "done_for_now", "policy"):
        assert stream_of(item("qna:000000000005", state=state)) is None

def test_close_and_reopen():
    done = close(item("qna:000000000001", blocking=True), "answered", "answered", NOW, TZ, key="A", secs=9)
    assert (done["state"], done["stream"]) == ("answered", None)
    assert done["reason"] == {"code": "answered", "text": "Answered A · 9 s", "at": "2026-11-07T22:20:05.000Z"}
    dflt = close(item("stq:nix-steward:nix-4", positron=True), "defaulted", "default_applied", NOW, TZ, default="hold", hhmm="17:00")
    assert "hold" not in dflt["reason"]["text"]
    back = reopen(dflt, returned=True)
    assert (back["state"], back["reason"], back["marks"]["returned"], back["stream"]) == ("open", None, True, "rest")

def test_mark_read_returns_questions_only():
    q, at = mark_read(item("qna:000000000001"), NOW, TZ, noise=False)
    assert (q["state"], q["stream"], q["reason"]["text"], at) == ("marked_read", None, "Marked read", NOW + 1800)
    n, at = mark_read(item("page:" + "0" * 32, kind="notice"), NOW, TZ, noise=True)
    assert (n["reason"]["code"], n["reason"]["text"], at) == ("noise", "Noise", None)

def test_counts():
    items = [item("qna:000000000001", blocking=True), item("qna:000000000002"),
             item("qna:000000000003", blocking=True, host="clio"), item("qna:000000000004", state="uncertain"),
             item("pipe:scanner-silent:1", kind="notice", ts=True), item("qna:000000000005", state="held")]
    assert counts(items, {"clio"}) == {"unread": 5, "blocking": 2, "rest": 3, "questions": 4, "chats": 0, "notices": 1, "badge": 2, "check": 1,
                                    "unreachable": {"clio": 1}}


# Beyond the brief: C1.4's whole table, every C1.5 text close composes, the Positron rule on each line that quotes a
# default, what reopen and mark_read leave alone, and each row of C2.6.

AT = "2026-11-07T22:20:05.000Z"  # NOW as C0.3 prints it; 14:20 in hera's zone, which is on PST by 2026-11-07

# C1.4's fifteen states and the stream of each, as its table gives it: "run" for the item's run of the two.
C1_4 = {"open": "run", "held": None, "sending": None, "answered": None, "awaiting_confirmation": None,
        "uncertain": "run", "refused": "run while open", "not_applied": "run", "resolved_elsewhere": None,
        "answered_on_discord": None, "defaulted": None, "policy": None, "marked_read": None, "done_for_now": None,
        "cleared": None}

def prose_chat(state="open", **chat):
    """A prose page that is a chat (C1.3), with C1.2's Chat; `chat` overrides its fields."""
    i = item("page:" + "1" * 32, kind="chat", state=state)
    i["chat"] = {"session_id": "c3d4e5f6-1794010000", "route": "pane", "binding": None, "turn": "john",
                 "parked": False, "live_line": None, "quick_replies": [], "last_agent_at": None, **chat}
    return i

def rest_of(i, *changed):
    """`i` without the fields named in `changed`, to see that nothing else moved."""
    return {k: v for k, v in i.items() if k not in changed}


def test_the_run_states_and_the_return_are_c1_4s_and_4_7s():
    assert RUN_STATES == frozenset({"open", "uncertain", "not_applied"})
    assert MARK_READ_RETURN_S == 14400 and type(MARK_READ_RETURN_S) is int
    assert QUESTION_RETURN_S == 1800 and type(QUESTION_RETURN_S) is int  # J241: a question's 30 minutes

@pytest.mark.parametrize("state", sorted(C1_4))
@pytest.mark.parametrize("blocking", [True, False])
@pytest.mark.parametrize("question_open", [True, False])
def test_every_state_takes_the_stream_c1_4_gives_it(state, blocking, question_open):
    run = "blocking" if blocking else "rest"
    expected = {"run": run, "run while open": run if question_open else None, None: None}[C1_4[state]]
    assert stream_of(item("qna:000000000001", blocking=blocking, state=state), question_open=question_open) == expected

def test_only_blocking_moves_an_item_between_the_runs():
    # §4.5, §5.1: a time-sensitive item, an uncertain answer and a notice keep the run their blocking gives them
    assert stream_of(item("pipe:scanner-silent:1", kind="notice", ts=True)) == "rest"
    assert stream_of(item("qna:000000000001", ts=True, state="uncertain")) == "rest"
    assert stream_of(item("qna:000000000002", blocking=True, ts=True, state="not_applied")) == "blocking"

def test_stream_of_reads_the_state_not_the_stored_stream_and_changes_nothing():
    i = item("qna:000000000001", blocking=True)
    i["stream"] = None
    before = copy.deepcopy(i)
    assert stream_of(i) == "blocking" and i == before


# Each C1.5 text, by its code and variant, with the state an item closes into and what fills it.
TEXTS = [
    ("answered", 0, "answered", {"key": "A", "secs": 9}, "Answered A · 9 s"),
    ("answered", 1, "answered", {"key": "A", "via": "Watch"}, "Answered A from the Watch"),
    ("answered", 2, "answered", {"key": "1"}, "Auto-approved 1 \u00b7 14:20"),  # Auto-approve's (C8.22)
    ("answered", 3, "answered", {"secs": 9}, "Answers submitted \u00b7 9 s"),  # a form answered whole (C8.30)
    ("answered_text", 0, "answered", {}, "Answered (text)"),
    ("answered_chat", 0, "answered", {}, "Continued in the chat"),  # phase 2A: a held Chat recorded (C8.8)
    ("answered_chat", 1, "answered", {"key": "3"}, "Answered 3, then chat"),  # and a No, then chat's, its No's key
    ("answered_on_discord", 0, "answered_on_discord", {}, "Answered on Discord"),
    ("answered_in_pane", 0, "resolved_elsewhere", {}, "Answered at the terminal"),
    ("answered_in_pane", 1, "resolved_elsewhere", {"key": "B"}, "Answered at the terminal: B"),
    ("superseded", 0, "resolved_elsewhere", {}, "Superseded"),
    ("question_gone", 0, "resolved_elsewhere", {}, "Question gone"),
    ("session_ended", 0, "resolved_elsewhere", {}, "Session ended"),
    ("moved_on", 0, "resolved_elsewhere", {}, "Session moved on"),  # J82: an item that is no longer current
    ("nothing_asked", 0, "resolved_elsewhere", {}, "Nothing asked"),
    ("resolved_in_session", 0, "resolved_elsewhere", {}, "Resolved in the session"),
    ("default_applied", 0, "defaulted", {"default": "hold", "hhmm": "17:00"}, "Default applied: hold, 17:00Z"),
    ("dropped", 0, "resolved_elsewhere", {"default": "hold"}, "Dropped: hold applies"),
    ("policy", 0, "policy", {}, "Approved by your standing policy"),
    ("marked_read", 0, "marked_read", {}, "Marked read"),
    ("noise", 0, "marked_read", {}, "Noise"),
    ("done_for_now", 0, "done_for_now", {}, "Done for now 14:20"),
    ("cleared", 0, "cleared", {}, "Progress resumed 14:20"),
    ("cleared", 1, "cleared", {}, "Running again 14:20"),
    ("cleared", 2, "cleared", {}, "STATUS fresh again 14:20"),
    ("cleared", 3, "cleared", {}, "Hold ended 14:20"),  # amended for phase 2D: a held page's (C8.10)
    ("expired", 0, "cleared", {}, "Expired 14:20"),  # J82: a notice past its day
    ("not_sent_restart", 0, "open", {}, "Not sent: gateway restarted"),
    ("not_delivered", 0, "undelivered", {"reason": "the question is not on the session's screen"},
     "Not delivered: the question is not on the session's screen"),  # J90 (C8.21)
    ("not_done", 0, "resolved_elsewhere", {"reason": "the goal was not changed; look at the session"},
     "Not done: the goal was not changed; look at the session"),  # a goal draft's refused Confirm (C8.23)
    ("uncertain", 0, "uncertain", {}, "Uncertain: check the session"),
    ("refused", 0, "refused", {}, "Changed or answered at the terminal; nothing sent"),
    ("not_applied", 0, "not_applied", {"default": "hold", "hhmm": "17:00", "key": "B"},
     "Default applied 17:00Z: hold; your B was not applied"),
    ("awaiting_confirmation", 0, "awaiting_confirmation", {}, "Sent; the display has not caught up"),
]

@pytest.mark.parametrize("code,variant,state,args,text", TEXTS)
def test_each_text_is_c1_5s_and_the_code_stays_whatever_the_variant(code, variant, state, args, text):
    out = close(item("qna:000000000001"), state, code, NOW, TZ, variant=variant, **args)
    assert out["reason"] == {"code": code, "text": text, "at": AT}

def test_every_c1_5_text_is_in_the_table_above():
    assert {(code, variant) for code, variant, *_ in TEXTS} == {
        (code, n) for code, texts in REASONS.items() for n in range(len(texts))}

def test_time_is_now_in_heras_zone_unless_the_caller_gives_it():
    i = item("page:" + "2" * 32, kind="notice")
    assert close(i, "cleared", "cleared", NOW, "UTC", variant=1)["reason"]["text"] == "Running again 22:20"
    given = close(i, "cleared", "cleared", NOW, TZ, time="2026-11-07T21:40:00.000Z")
    assert given["reason"] == {"code": "cleared", "text": "Progress resumed 13:40", "at": AT}

def test_the_reason_is_stamped_now_to_the_millisecond():
    assert close(item("qna:000000000001"), "answered", "answered_text", NOW + 0.123, TZ)["reason"]["at"] == \
        "2026-11-07T22:20:05.123Z"

# The Positron texts are fixed, one per code (the coordinator's ruling on Task 24, the Positron lines), where removing
# the quoted segment gave "Dropped applies" and "Default applied, 17:00Z".
@pytest.mark.parametrize("state,code,args,personal,positron", [
    ("defaulted", "default_applied", {"hhmm": "17:00"}, "Default applied: hold, 17:00Z", "Default applied 17:00Z"),
    ("resolved_elsewhere", "dropped", {}, "Dropped: hold applies", "Dropped 14:20"),
    ("not_applied", "not_applied", {"hhmm": "17:00", "key": "B"},
     "Default applied 17:00Z: hold; your B was not applied", "Default applied 17:00Z; your B was not applied"),
])
def test_a_positron_items_reason_leaves_out_its_default_and_nothing_else(state, code, args, personal, positron):
    mine, theirs = item("stq:nix-steward:nix-4"), item("stq:nix-steward:nix-4", positron=True)
    assert close(mine, state, code, NOW, TZ, default="hold", **args)["reason"]["text"] == personal
    assert close(theirs, state, code, NOW, TZ, default="hold", **args)["reason"]["text"] == positron
    assert close(theirs, state, code, NOW, TZ, **args)["reason"]["text"] == positron  # no default needed
    with pytest.raises(KeyError):
        close(mine, state, code, NOW, TZ, **args)  # a personal item's line still needs its default

def test_every_c1_5_text_that_quotes_a_default_has_a_positron_text_that_quotes_none():
    quoting = {code for code, texts in REASONS.items() if any("{default}" in t for t in texts)}
    assert quoting == set(POSITRON_REASONS) == {"default_applied", "dropped", "not_applied"}
    assert not any("{default}" in text for text in POSITRON_REASONS.values())

def test_a_positron_items_other_texts_are_as_composed():
    theirs = item("qna:000000000001", positron=True)
    assert close(theirs, "answered", "answered", NOW, TZ, key="2", secs=9)["reason"]["text"] == "Answered 2 · 9 s"
    assert close(theirs, "resolved_elsewhere", "answered_in_pane", NOW, TZ, variant=1, key="2")["reason"]["text"] == \
        "Answered at the terminal: 2"

@pytest.mark.parametrize("state", ["uncertain", "not_applied", "refused", "open"])
def test_a_reason_can_keep_the_item_in_its_run(state):
    # an uncertain answer, a default that won (C1.4), a refusal while the question is open, and a hold the
    # gateway's restart dropped (UX-16) stay in their run with their reason
    code = {"uncertain": "uncertain", "not_applied": "not_applied", "refused": "refused", "open": "not_sent_restart"}
    out = close(item("qna:000000000001", blocking=True), state, code[state], NOW, TZ, default="hold", hhmm="17:00",
                key="B")
    assert (out["state"], out["stream"], out["reason"]["code"]) == (state, "blocking", code[state])

def test_close_returns_a_copy_and_changes_nothing_else():
    i = item("qna:000000000001", blocking=True)
    before = copy.deepcopy(i)
    out = close(i, "answered", "answered", NOW, TZ, key="A", secs=9)
    assert i == before and rest_of(out, "state", "stream", "reason") == rest_of(before, "state", "stream", "reason")
    out["marks"]["returned"], out["asker"]["title"] = True, "changed"
    assert i == before

def test_a_positron_items_closing_event_quotes_nothing_of_its_asker(store):
    # C1.6: the event withholds the text set but keeps reason.text as composed, so the text itself must be safe
    theirs = item("stq:nix-steward:nix-4", positron=True)
    theirs.update(since=AT, ask="Pin nixpkgs to 24.11, or hold?", default={"text": "hold", "by_text": "17:00Z"})
    closed = close(theirs, "defaulted", "default_applied", NOW, TZ, default="hold", hhmm="17:00")
    put_item(store, closed, NOW, b"k" * 32)
    (event,) = events_after(store, 0, 10)
    assert (event["data"]["withheld"], event["data"]["reason"]["text"]) == (True, "Default applied 17:00Z")
    assert "hold" not in json.dumps(event["data"])

def test_close_refuses_what_c1_4_and_c1_5_do_not_list():
    i = item("qna:000000000001")
    with pytest.raises(ValueError):
        close(i, "closed", "answered_text", NOW, TZ)
    with pytest.raises(KeyError):
        close(i, "answered", "answered_by_magic", NOW, TZ)
    # amended for phase 2D: `cleared` has four texts, so its first variant out of range is 4
    for code, variant in (("superseded", 1), ("cleared", 4), ("cleared", -1), ("answered_in_pane", -2)):
        with pytest.raises(IndexError):
            close(i, "resolved_elsewhere", code, NOW, TZ, variant=variant)
    with pytest.raises(KeyError):
        close(i, "answered", "answered", NOW, TZ, key="A")  # {secs} has no value


def test_reopen_puts_a_closed_item_back_in_its_run():
    closed = close(item("qna:000000000001", blocking=True), "marked_read", "marked_read", NOW, TZ)
    back = reopen(closed)
    assert (back["state"], back["stream"], back["reason"], back["marks"]["returned"]) == \
        ("open", "blocking", None, False)

def test_returned_says_whether_this_reopen_is_mark_reads_return():
    came_back = reopen(close(item("qna:000000000001"), "marked_read", "marked_read", NOW, TZ), returned=True)
    assert came_back["marks"]["returned"] is True
    # read again, then marked unread from the history: back, but not by Mark read's return
    unread = reopen(close(came_back, "marked_read", "marked_read", NOW + 60, TZ))
    assert (unread["state"], unread["marks"]["returned"]) == ("open", False)

def test_a_reopened_chat_is_no_longer_parked():
    # C1.2, C1.4: parked is a chat done for now with a turn of John's unfinished; back in the stream, it is not
    parked = prose_chat(state="done_for_now", parked=True)
    back = reopen(parked)
    assert (back["state"], back["stream"], back["chat"]["parked"]) == ("open", "rest", False)
    assert parked["chat"]["parked"] is True

def test_a_closed_item_reopened_is_open_again_in_the_store(store):
    # nothing assumes that an item in a closed state stays closed: the store clears closed_at when it returns
    def closed_at():
        return store.execute("SELECT closed_at FROM items WHERE id = ?", ("qna:000000000001",)).fetchone()["closed_at"]
    i = item("qna:000000000001", blocking=True)
    i["since"] = AT
    put_item(store, i, NOW, b"k" * 32)
    answered = close(get_item(store, i["id"]), "answered", "answered", NOW, TZ, key="A", secs=9)
    put_item(store, answered, NOW + 1, b"k" * 32)
    assert (closed_at(), open_items(store)) == (NOW + 1, [])
    put_item(store, reopen(get_item(store, i["id"])), NOW + 2, b"k" * 32)
    assert (closed_at(), [x["id"] for x in open_items(store)]) == (None, ["qna:000000000001"])

def test_reopen_returns_a_copy_and_changes_nothing_else():
    closed = close(item("qna:000000000001", blocking=True), "answered", "answered", NOW, TZ, key="A", secs=9)
    before = copy.deepcopy(closed)
    back = reopen(closed, returned=True)
    assert closed == before
    assert rest_of(back, "state", "stream", "reason", "marks") == rest_of(before, "state", "stream", "reason", "marks")
    assert rest_of(back["marks"], "returned") == rest_of(before["marks"], "returned")
    back["marks"]["needs_pane"], back["asker"]["title"] = "changed", "changed"
    assert closed == before


def test_mark_read_and_not_a_question_both_mark_read():
    # Not a question marks the item read, and schedules no return: the report says nothing waits on John (the
    # coordinator's ruling on Task 24, the return after Mark read).
    q, at = mark_read(item("qna:000000000001", blocking=True), NOW, TZ, noise=True)
    assert (q["state"], q["stream"], q["reason"], at) == \
        ("marked_read", None, {"code": "noise", "text": "Noise", "at": AT}, None)
    n, at = mark_read(item("page:" + "0" * 32, kind="notice", ts=True), NOW, TZ, noise=False)
    assert (n["state"], n["stream"], n["reason"], at) == \
        ("marked_read", None, {"code": "marked_read", "text": "Marked read", "at": AT}, None)

def test_a_prose_chat_marked_read_returns_and_a_notice_never_does():
    chat, at = mark_read(prose_chat(), NOW, TZ, noise=False)
    assert (chat["state"], at) == ("marked_read", NOW + 14400)
    for kind, expected in (("yesno", NOW + 1800), ("poll", NOW + 1800), ("notice", None)):
        assert mark_read(item("page:" + "3" * 32, kind=kind), NOW, TZ, noise=False)[1] == expected

def asking(kind="poll"):
    """A session's own question that lists no option, the one the page tags ASK (`model.asks_for_words`)."""
    i = item("page:" + "5" * 32, kind=kind, blocking=True)
    i["native"]["tool_use_id"], i["options"] = "toolu_01ask", []
    assert asks_for_words(i)
    return i

@pytest.mark.parametrize("what,made", [
    ("a poll", lambda: item("qna:000000000001")), ("a blocking poll", lambda: item("qna:000000000001", blocking=True)),
    ("a yes/no", lambda: item("qna:000000000002", kind="yesno")),
    ("a steward's question", lambda: item("stq:nix-steward:nix-4")),
    ("a question with no option", asking), ("a yes/no with no option", lambda: asking("yesno")),
])
def test_a_question_marked_read_comes_back_30_minutes_on(what, made):
    # J241 (CC-205; John, 2026-12-17): "A question you marked read returns to the Inbox when its session is still
    # waiting on it 30 minutes later, once, so an accidental Mark read can't hide a live question for long."
    out, at = mark_read(made(), NOW, TZ, noise=False)
    assert (out["state"], at, at - NOW) == ("marked_read", NOW + 1800, QUESTION_RETURN_S), what

def test_a_prose_chat_marked_read_keeps_its_4_hours():
    # J241 names a question: a chat's return is §4.7's as it was, blocking or not.
    for blocking in (False, True):
        chat = prose_chat()
        chat["blocking"]["value"] = blocking
        assert mark_read(chat, NOW, TZ, noise=False)[1] == NOW + 14400

@pytest.mark.parametrize("kind", ["poll", "yesno", "chat", "notice"])
def test_j241_moves_no_other_rule_of_the_return(kind):
    # "Notices are unchanged": none for a notice, and none for Not a question or for an item back once already, of
    # any kind; and a return that the store holds stands, the 4 hours of an item marked read before J241 among them.
    made = prose_chat() if kind == "chat" else item("page:" + "3" * 32, kind=kind)
    assert mark_read(made, NOW, TZ, noise=True)[1] is None
    back = copy.deepcopy(made)
    back["marks"]["returned"] = True
    assert mark_read(back, NOW, TZ, noise=False)[1] is None
    kept = mark_read(made, NOW + 60, TZ, noise=False, return_at=NOW + 14400)[1]
    assert kept == (None if kind == "notice" else NOW + 14400)
    assert mark_read(made, NOW, TZ, noise=False)[1] == {"poll": NOW + 1800, "yesno": NOW + 1800, "chat": NOW + 14400,
                                                         "notice": None}[kind]

def test_mark_read_changes_nothing_of_the_item_it_is_given():
    i = item("qna:000000000001", blocking=True)
    before = copy.deepcopy(i)
    out, _ = mark_read(i, NOW, TZ, noise=False)
    assert i == before and rest_of(out, "state", "stream", "reason") == rest_of(before, "state", "stream", "reason")


def test_counts_of_an_empty_stream():
    assert counts([], set()) == {"unread": 0, "blocking": 0, "rest": 0, "questions": 0, "chats": 0, "notices": 0,
                                 "badge": 0, "check": 0, "unreachable": {}}
    assert counts([item("qna:000000000001", state="answered")], {"clio"})["unreachable"] == {}

def test_counts_keep_c2_4s_order_and_are_integers():
    items = [item("qna:000000000001", blocking=True), item("qna:000000000002", host="clio", state="uncertain")]
    c = counts(iter(items), {"clio"})
    assert list(c) == ["unread", "blocking", "rest", "questions", "chats", "notices", "badge", "check", "unreachable"]
    assert all(type(c[k]) is int for k in list(c)[:8]) and all(type(n) is int for n in c["unreachable"].values())

def test_items_on_an_unreachable_host_count_as_rows_and_checks_but_never_in_the_badge():
    items = [item("qna:000000000001", blocking=True, host="clio"), item("qna:000000000002", ts=True, host="clio"),
             item("qna:000000000003", state="uncertain", host="clio"),
             item("qna:000000000004", blocking=True, host="ares")]
    c = counts(items, {"clio", "ares", "nyx"})
    assert c == {"unread": 4, "blocking": 2, "rest": 2, "questions": 4, "chats": 0, "notices": 0, "badge": 0, "check": 1,
                 "unreachable": {"ares": 1, "clio": 3}}
    assert list(c["unreachable"]) == ["ares", "clio"]  # by host; nyx has no rows, so no entry
    assert counts(items, set()) == {"unread": 4, "blocking": 2, "rest": 2, "questions": 4, "chats": 0, "notices": 0,
                                    "badge": 3, "check": 1, "unreachable": {}}

def test_the_badge_counts_each_row_once_and_only_blocking_or_time_sensitive_ones():
    items = [item("qna:000000000001", blocking=True, ts=True), item("qna:000000000002"),
             item("qna:000000000003", ts=True, state="not_applied"),
             item("qna:000000000004", blocking=True, state="refused")]
    assert counts(items, set()) == {"unread": 4, "blocking": 2, "rest": 2, "questions": 4, "chats": 0, "notices": 0,
                                    "badge": 3, "check": 0, "unreachable": {}}

def test_counts_read_the_stored_stream_not_the_state():
    gone = item("qna:000000000001", blocking=True, state="refused")
    gone["stream"] = stream_of(gone, question_open=False)
    assert counts([gone], set())["unread"] == 0
    assert counts([item("qna:000000000002", blocking=True, state="refused")], set())["blocking"] == 1
    odd = item("qna:000000000003")
    odd["stream"] = "later"
    with pytest.raises(KeyError):
        counts([odd], set())

def test_a_blocking_question_marked_read_leaves_the_counts_until_it_returns():
    # §5.3: it leaves the badge until it returns (§4.7)
    q = item("qna:000000000001", blocking=True)
    read, _ = mark_read(q, NOW, TZ, noise=False)
    assert counts([read], set()) == counts([], set())
    assert counts([reopen(read, returned=True)], set()) == counts([q], set()) == {
        "unread": 1, "blocking": 1, "rest": 0, "questions": 1, "chats": 0, "notices": 0, "badge": 1, "check": 0,
        "unreachable": {}}


# The coordinator's rulings on Task 24 (applied in Task 25c): close cleans the default and the key it quotes, and Mark
# read brings an item back once at most.

def test_close_cleans_the_default_and_the_key_it_quotes():
    # DECISIONS.md is read raw: its words reach reason.text as every served string does, escapes stripped first.
    dflt = close(item("stq:nix-steward:nix-4"), "defaulted", "default_applied", NOW, TZ, default="\x1b[1mhold",
                 hhmm="17:00")
    assert dflt["reason"]["text"] == "Default applied: hold, 17:00Z"
    late = close(item("stq:nix-steward:nix-4"), "not_applied", "not_applied", NOW, TZ, hhmm="17:00",
                 default="hold \u200bghp_" + "A1b2C3d4" * 5, key="B\x1b[0m")
    assert late["reason"]["text"] == "Default applied 17:00Z: hold ghp_⟨masked 44⟩C3d4; your B was not applied"
    assert close(item("qna:000000000001"), "resolved_elsewhere", "answered_in_pane", NOW, TZ, variant=1,
                 key="2\u200b")["reason"]["text"] == "Answered at the terminal: 2"


def test_mark_read_brings_an_item_back_once_at_most():
    q, at = mark_read(item("qna:000000000001"), NOW, TZ, noise=False)
    assert at == NOW + QUESTION_RETURN_S
    back = reopen(q, returned=True)  # Task 26 rule 8, 30 minutes on (J241)
    assert mark_read(back, NOW + 20000, TZ, noise=False)[1] is None  # it has come back once: never again
    # A return already set stands, rather than being moved on by a second Mark read.
    assert mark_read(item("qna:000000000001"), NOW + 60, TZ, noise=False, return_at=at)[1] == at
    assert mark_read(item("qna:000000000001"), NOW, TZ, noise=True, return_at=at)[1] is None  # noise: none at all
    chat = reopen(mark_read(prose_chat(), NOW, TZ, noise=False)[0], returned=True)
    assert mark_read(chat, NOW + 20000, TZ, noise=False)[1] is None


# A closed item's escapes (C1.2).

OFF = {"enabled": False, "via": None, "reason": "Answer at the terminal: the session on hera"}
LISTED = {"listed": True, "bound": False}

def card_with_router_escapes():
    i = item("qna:2b3b5c56de32", blocking=True)
    i["asker"]["session_id"] = "0a1b2c3d-1794000000"
    i["escapes"].update(reply={"enabled": True, "via": "router-text", "reason": None},
                        chat={"enabled": True, "via": "router-chat", "reason": None})
    return i

def card_with_no_session():
    i = card_with_router_escapes()
    i["asker"]["session_id"] = None
    return i

def test_closing_a_card_leaves_its_sessions_chat_unheld():
    out = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3, reach=LISTED)
    assert out["escapes"]["reply"] is None
    assert out["escapes"]["chat"] == {"enabled": True, "via": "conductor", "reason": None}
    bound = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3,
                  reach={"listed": True, "bound": True})
    assert bound["escapes"]["chat"] == {"enabled": True, "via": "discussion", "reason": None}
    assert close(card_with_no_session(), "resolved_elsewhere", "question_gone", NOW, TZ)["escapes"]["chat"] == OFF
    assert close(card_with_router_escapes(), "refused", "refused", NOW, TZ,
                 reach=LISTED)["escapes"]["reply"]["via"] == "router-text"

def test_a_closed_card_whose_session_the_catalog_no_longer_lists_has_chat_off():
    out = close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3,
                reach={"listed": False, "bound": False})
    assert out["escapes"]["chat"] == OFF
    assert close(card_with_router_escapes(), "answered", "answered", NOW, TZ, key="1", secs=3)["escapes"]["chat"] == OFF

@pytest.mark.parametrize("state", ["open", "refused", "uncertain", "held", "sending", "awaiting_confirmation"])
def test_an_item_still_in_its_run_or_in_flight_keeps_its_escapes(state):
    card = card_with_router_escapes()
    code = "not_sent_restart" if state == "open" else "uncertain" if state in ("held", "sending") else state
    assert close(card, state, code, NOW, TZ, reach=LISTED)["escapes"] == card["escapes"]

def test_a_chat_closed_keeps_its_escapes_and_a_notice_with_no_chat_gains_none():
    chat = prose_chat()
    chat["escapes"]["chat"] = {"enabled": True, "via": "conductor", "reason": None}
    assert close(chat, "done_for_now", "done_for_now", NOW, TZ)["escapes"] == chat["escapes"]
    notice = item("pipe:router-changed:1", kind="notice")
    assert close(notice, "cleared", "cleared", NOW, TZ, variant=1)["escapes"] == notice["escapes"]

def test_mark_read_takes_its_callers_reach():
    out, _ = mark_read(card_with_router_escapes(), NOW, TZ, noise=False, reach=LISTED)
    assert (out["escapes"]["reply"], out["escapes"]["chat"]["via"]) == (None, "conductor")
    assert mark_read(card_with_router_escapes(), NOW, TZ, noise=False)[0]["escapes"]["chat"] == OFF

# The review of Task 3, I1: a close gives an item a closed item's escapes, and reopen never leaves them standing on an
# open question; they fail closed until the item's shaper gives it its own again (`escapes.reopened_escapes`).

def missed_menu():
    """A missed menu as `shape_missed_menu` gives it: Reply and Chat present and disabled, which no tick re-shapes."""
    i = item("menu:0a1b2c3d-1794000000", blocking=True)
    i["asker"]["session_id"] = "0a1b2c3d-1794000000"
    i["escapes"].update(reply=OFF, chat=OFF)
    i["marks"]["needs_pane"] = "Answer at the terminal"
    return i

@pytest.mark.parametrize("returned", [False, True])  # Mark unread, and Mark read's return
def test_a_missed_menu_marked_read_then_back_has_its_escapes_present_and_disabled_again(returned):
    menu = missed_menu()
    read, _ = mark_read(menu, NOW, TZ, noise=False, reach=LISTED)
    assert (read["escapes"]["reply"], read["escapes"]["chat"]["via"]) == (None, "conductor")
    back = reopen(read, returned=returned)
    assert back["escapes"] == menu["escapes"] and back["state"] == "open"

@pytest.mark.parametrize("source,reply", [("menu", OFF), ("review", OFF), ("goal-draft", OFF), ("permission", None),
                                          ("prose-yesno", None)])
def test_a_card_back_in_its_run_has_its_forms_escapes_with_no_route_until_it_is_shaped_again(source, reply):
    card = card_with_router_escapes()
    card["source"] = source
    closed = close(card, "marked_read", "marked_read", NOW, TZ, reach={"listed": True, "bound": True})
    assert closed["escapes"]["chat"]["via"] == "discussion"
    assert reopen(closed)["escapes"] == {"reply": reply, "chat": OFF, "more": None, "drop": None}

def test_a_steward_question_back_in_its_run_has_reply_and_chat_disabled_and_keeps_more_and_drop():
    on = {"enabled": True, "via": "conductor", "reason": None}
    stq = item("stq:nix-steward:nix-4")
    stq["asker"]["session_id"] = "5e6f7a8b-1794003600"
    stq["escapes"] = {"reply": {"enabled": True, "via": "steward-condition", "reason": None}, "chat": on, "more": on,
                      "drop": on}
    back = reopen(close(stq, "answered", "answered", NOW, TZ, key="A", secs=9, reach=LISTED))
    assert back["escapes"] == {"reply": OFF, "chat": OFF, "more": on, "drop": on}

def test_an_item_whose_close_kept_its_escapes_and_a_chat_or_notice_reopened_keep_theirs():
    for state in ("held", "uncertain", "refused"):  # a held item given back among them (holds.py), and the run's own
        card = card_with_router_escapes()
        card["state"] = state
        assert reopen(card)["escapes"] == card["escapes"]
    chat = prose_chat(state="done_for_now")
    chat["escapes"]["chat"] = {"enabled": True, "via": "conductor", "reason": None}
    assert reopen(chat)["escapes"] == chat["escapes"]
    notice = close(item("pipe:router-changed:1", kind="notice"), "marked_read", "marked_read", NOW, TZ, reach=LISTED)
    assert reopen(notice)["escapes"] == {"reply": None, "chat": None, "more": None, "drop": None}


# The Inbox page's three groups (John's J82, 2026-11-29): `questions`, `chats` and `notices` count the stream's rows by
# kind, and together they are `unread`.

def test_counts_group_the_stream_by_kind_questions_chats_and_everything_else():
    items = [item("qna:000000000001", kind="poll", blocking=True), item("qna:000000000002", kind="yesno"),
             item("chat:0a1b2c3d-1794050000", kind="chat"), item("chat:0a1b2c3e-1794050000", kind="chat", host="clio"),
             item("pipe:scanner-silent:1", kind="notice", ts=True), item("page:" + "0" * 32, kind="notice"),
             item("qna:000000000003", kind="later"),                    # a kind that no group names is a notice's row
             item("qna:000000000004", kind="poll", state="uncertain"),   # in its run still: a question
             item("qna:000000000005", kind="poll", state="held"), item("chat:0a1b2c3f-1794050000", kind="chat",
                                                                       state="done_for_now")]  # out of the stream
    c = counts(items, {"clio"})
    assert (c["questions"], c["chats"], c["notices"]) == (3, 2, 3)
    assert c["questions"] + c["chats"] + c["notices"] == c["unread"] == c["blocking"] + c["rest"] == 8
    assert all(type(c[key]) is int for key in ("questions", "chats", "notices"))
