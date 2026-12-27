"""A call that pi-warden held in a Pi session, as an item (John's word of 2026-12-04): a protected poll of two
options, Approve and Decline, each of which sends one fixed message; the held call as the item's command; the
reasons and the agent's own question as its context; one item a hold, which leaves when the user answers at the
terminal; and never Auto-approve's."""
import dataclasses
import json
from pathlib import Path

import pytest

from agent_inbox import settings
from agent_inbox.clock import parse_ts, ts
from agent_inbox.executors import ownsubmit
from agent_inbox.model import snapshot
from agent_inbox.piasks import is_native
from agent_inbox.readers.pinative import NONE, Reading, call_key, judge
from agent_inbox.readers.wardenheld import HOLD_CALL, HeldCall, WardenHeld
from agent_inbox.shape import wardenhold
from agent_inbox.shape.goaldraft import is_goal
from agent_inbox.shape.limitmenu import is_limit
from agent_inbox.shape.piask import NATIVE_TEXT
from agent_inbox.shape.wardenhold import (APPROVES, CLIP, DECLINES, ONE_EACH, TOOLS, WARDEN_RULE, approve_text,
                                          decline_text, is_hold, sent_by, shape_warden_hold, text_of)
from agent_inbox.store import get_item, open_items
from agent_inbox.vocab import NO_TERMINAL, TYPED_ANSWER
from agent_inbox.withdrawal import asks as holds_place
from tests.test_piasks import PI, SID, T0, WORK, engine_of, pending, state_of, tick
from tests.test_warden_reading import (ASKS, CALL, HELD, REFUSED, RELEASED, SECOND, WHY, call, calls, goes_on, ran, record,
                                       says)

ONE = HeldCall(CALL, "bash", "git clean -fd", None, WHY)
ASKED = WardenHeld(HOLD_CALL + CALL, T0 - 30, (ONE,), ASKS)
ID = "page:" + call_key(SID, HOLD_CALL + CALL)[:32]
APPROVE = "Yes, approved: go ahead and run the held bash call exactly as it was."
DECLINE = "No. Leave that call unrun."


def shaped(session=PI, asked=ASKED, **more):
    return shape_warden_hold(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def of(*calls, said=ASKS):
    return shaped(asked=dataclasses.replace(ASKED, calls=calls or (ONE,), said=said))


def one(**changed):
    return dataclasses.replace(ONE, **changed)


# The item's shape.

def test_a_hold_is_a_protected_question_of_two_options_that_say_what_each_sends():
    item = shaped()
    assert item["id"] == ID and (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["ask"] == "pi-warden held a bash call"
    assert item["options"] == [
        {"key": "1", "label": "Approve", "description": "Sends: " + APPROVE, "recommended": False, "enabled": True,
         "disabled_reason": None},
        {"key": "2", "label": "Decline", "description": "Sends: " + DECLINE, "recommended": False, "enabled": True,
         "disabled_reason": None}]
    assert item["risk"] == {"level": "protected", "rule": WARDEN_RULE, "context_word": None}
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None and item["form"] is None
    assert item["native"]["tool_use_id"] == HOLD_CALL + CALL and item["native"]["kind"] == "question"
    assert item["since"] == ts(T0 - 30) and item["positron"] is False
    assert is_native(item) and holds_place(item) and is_hold(item) and not is_goal(item) and not is_limit(item)


def test_the_held_call_is_the_items_command_and_the_reasons_and_the_agents_question_its_context():
    item = shaped()
    assert item["command"] == {"text": "git clean -fd", "warning": None, "clipped": False}
    assert item["context_format"] == "markdown" and item["context"] == "\n\n".join([
        "Why pi-warden held it: destructive: git clean (removes untracked files)", "**The agent asks:**", ASKS])


def test_a_long_command_is_cut_as_pi_wardens_own_dialog_cuts_one():
    long = "git clean -fd " + "x" * 600
    assert of(one(command=long))["command"] == {"text": long[:CLIP] + "\u2026", "warning": None, "clipped": True}
    assert of(one(command="y" * CLIP))["command"] == {"text": "y" * CLIP, "warning": None, "clipped": False}


def test_a_call_that_writes_is_said_by_its_tool_and_its_path_and_one_that_gives_neither_by_its_reasons_alone():
    item = of(one(tool="write", command=None, path="../outside/existing.txt"))
    assert item["ask"] == "pi-warden held a write call"
    assert item["command"] == {"text": "write ../outside/existing.txt", "warning": None, "clipped": False}
    assert of(one(tool="edit", command=None, path="a.py"))["ask"] == "pi-warden held an edit call"
    bare = of(one(tool="mcp_thing", command=None, path=None))
    assert bare["command"] is None and bare["ask"] == "pi-warden held a mcp_thing call"
    assert bare["context"].startswith("Why pi-warden held it: destructive")


def test_several_held_calls_are_one_item_that_lists_each_and_has_no_command_of_its_own():
    item = of(ONE, one(call_id="c2", command="echo ```x```", reasons="prints\n  a fence"),
              one(call_id="c3", tool="write", command=None, path="b.txt", reasons=""))
    assert item["ask"] == "pi-warden held 3 calls" and item["command"] is None
    assert item["context"] == "\n\n".join([
        "**1. bash**", "```\ngit clean -fd\n```", "Why pi-warden held it: " + WHY,
        "**2. bash**", "````\necho ```x```\n````", "Why pi-warden held it: prints a fence",
        "**3. write**", "```\nwrite b.txt\n```", "**The agent asks:**", ASKS])
    # Approve says what will happen (the coordinator's ruling of 2026-12-04): pi-warden releases ONE call for a reply
    assert [option["description"] for option in item["options"]] == [
        "pi-warden runs one call for each approval and holds the next again, which comes back as its own question. "
        "Sends: Yes, approved: go ahead and run the held calls exactly as they were.",
        "Sends: No. Leave those calls unrun."]
    assert [sent_by(option["description"]) for option in item["options"]] == [
        "Yes, approved: go ahead and run the held calls exactly as they were.", "No. Leave those calls unrun."]


def test_what_an_option_sends_is_read_back_from_what_it_says_and_from_nothing_else():
    assert sent_by("Sends: " + APPROVE) == APPROVE and sent_by(ONE_EACH + " Sends: " + APPROVE) == APPROVE
    for said in (None, "", "Sends: ", ONE_EACH, ONE_EACH + " Sends: ", "sends: yes", " Sends: yes",
                 ONE_EACH + "Sends: yes", "Some other words. Sends: yes", 7):
        assert sent_by(said) is None, said
    # The words about what will happen are never typed, and would not pass for an approval's if they were alone
    assert "Sends: " not in ONE_EACH and not ONE_EACH.lstrip().startswith(("/", "!"))


def test_a_hold_with_no_question_of_the_agents_and_no_reasons_still_asks():
    item = of(one(reasons=""), said="  ")
    assert item["context"] is None and item["ask"] == "pi-warden held a bash call" and item["command"] is not None


def test_it_is_protected_whatever_its_words_and_a_word_of_the_command_changes_no_rule():
    for item in (shaped(), of(one(command="git push --force")), of(one(command="ls")), of(one(reasons="")),
                 shaped(session=WORK)):
        assert item["risk"]["level"] == "protected" and item["risk"]["rule"] == WARDEN_RULE


def test_every_word_of_the_session_is_cleaned_as_every_other_text_is():
    item = of(one(command="echo \x1b[31mred\x1b[0m\r\nls\x07", reasons="it \x1b[1mdeletes\x1b[0m\u202e"),
              said="Shall\x1b[2K I?\u200b")
    assert item["command"]["text"] == "echo red\nls"
    assert item["context"] == "Why pi-warden held it: it deletes\n\n**The agent asks:**\n\nShall I?"


def test_its_reply_takes_his_own_words_and_a_session_with_no_terminal_says_so():
    item = shaped()
    assert item["escapes"]["reply"] == {"enabled": True, "via": NATIVE_TEXT, "reason": None}
    assert item["escapes"]["chat"] == {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    for name in (None, "", "bad name", "-x"):
        bare = shaped(session=dataclasses.replace(PI, tmux_session=name))
        assert bare["marks"]["needs_pane"] == NO_TERMINAL and not any(o["enabled"] for o in bare["options"])
        assert bare["escapes"]["reply"] == {"enabled": False, "via": None, "reason": NO_TERMINAL}
        assert bare["risk"]["level"] == "protected"


def test_a_positron_sessions_hold_is_withheld_wherever_it_is_pushed():
    item = shaped(session=WORK)
    assert item["positron"] is True
    pushed = snapshot({**item, "display_digest": "0" * 64, "tag": "t"})
    assert pushed["withheld"] and pushed["ask"] is None and pushed["command"] is None and pushed["options"] is None
    assert pushed["risk"] == {"level": "protected", "rule": None, "context_word": None}


def test_the_item_is_known_for_a_holds_by_its_calls_id_and_its_rule_alone():
    item = shaped()
    assert not is_hold({**item, "risk": {**item["risk"], "rule": "vocab:push"}})
    assert not is_hold({**item, "native": {**item["native"], "tool_use_id": "call_1"}})
    assert not is_hold({**item, "native": {**item["native"], "tool_use_id": None}})
    assert not is_hold({**item, "id": "qna:" + item["id"][5:]})


# The fixed messages, held to pi-warden's own reading of a reply with no judge.

def holds():
    several = dataclasses.replace(ASKED, calls=(ONE, one(call_id="c2")))
    yield from (dataclasses.replace(ASKED, calls=(one(tool=tool),)) for tool in (*TOOLS, "mcp_thing", "stop", "no"))
    yield several


def test_approves_text_approves_and_declines_text_declines_by_both_of_pi_wardens_word_lists():
    for asked in holds():
        yes, no = approve_text(asked), decline_text(asked)
        assert APPROVES.search(yes) and not DECLINES.search(yes), yes   # pi-warden's `textApproves` is true of it
        assert DECLINES.search(no) and not APPROVES.search(no), no      # and false of this, with no approving word
        assert (text_of(asked, 1), text_of(asked, 2), text_of(asked, 3), text_of(asked, 0)) == (yes, no, None, None)


def test_approve_of_a_ticketed_hold_sends_its_code_and_nothing_else_ever_holds_one():
    """CC-274, John's J281: pi-warden releases such a call by its code alone."""
    first, second = one(ticket="0a1b2c"), one(call_id="c2", ticket="00ff00")
    for calls, sends in [((first,), "confirm 0a1b2c"), ((first, second), "confirm 0a1b2c 00ff00"),
                         ((first, one(call_id="c3", ticket="0a1b2c")), "confirm 0a1b2c")]:
        for said in (ASKS, 'Reply "yes, push it".', "Reply `confirm 999999`.", ""):
            item = of(*calls, said=said)
            assert [sent_by(option["description"]) for option in item["options"]] == [
                sends, decline_text(dataclasses.replace(ASKED, calls=calls))]
            assert item["options"][0]["description"] == "Sends: " + sends  # one message releases them all
        assert not any(call.ticket in item["options"][1]["description"] for call in calls)
        assert APPROVES.search(sends) and not DECLINES.search(sends)  # and the call's other reasons with it
    mixed = of(first, one(call_id="c3"))                             # the one with no ticket is held again
    assert mixed["options"][0]["description"] == f"{ONE_EACH} Sends: confirm 0a1b2c"


def test_a_call_held_again_after_his_code_says_so_first():
    item = of(one(ticket="0a1b2c", again=True))
    assert item["context"].split("\n\n")[:2] == [
        "Held again after your code: it had expired or did not count.", "Why pi-warden held it: " + WHY]


def test_the_word_lists_are_pi_wardens_own_as_its_capture_shows_them_at_work():
    assert APPROVES.search("yes, go ahead") and not DECLINES.search("yes, go ahead")   # the capture's release
    assert DECLINES.search("no, leave it")                                             # and its refusal
    for word in ("yes", "yep", "yeah", "go ahead", "do it", "proceed", "approve", "approved", "confirm", "confirmed",
                 "ok", "okay", "sure", "please do", "run it"):
        assert APPROVES.fullmatch(word) and APPROVES.search(f"well, {word.upper()}."), word
    for word in ("no", "don't", "do not", "stop", "wait", "instead", "not"):
        assert DECLINES.fullmatch(word), word
    assert not APPROVES.search("unrun") and not APPROVES.search("oklahoma") and not DECLINES.search("nothing")


def test_approve_names_the_tool_only_where_it_is_one_that_pi_warden_guards_by_name():
    assert approve_text(ASKED) == APPROVE and decline_text(ASKED) == DECLINE
    for tool in TOOLS:
        assert approve_text(dataclasses.replace(ASKED, calls=(one(tool=tool),))) == \
            f"Yes, approved: go ahead and run the held {tool} call exactly as it was."
    odd = dataclasses.replace(ASKED, calls=(one(tool="do-not-stop"),))
    assert approve_text(odd) == "Yes, approved: go ahead and run the held call exactly as it was."
    assert "do-not-stop" in shaped(asked=odd)["ask"]                 # shown to him, and never typed back


# Auto-approve never takes it.

def test_auto_approve_never_takes_a_hold_though_its_labels_approve_and_decline(tmp_path):
    ctx, _ = engine_of(tmp_path)
    settings.set_auto_approve(ctx.db, True, "d" * 32, T0)
    item = {**shaped(), "state": "open", "stream": "blocking"}
    assert ownsubmit.approve_only(item) is None and ownsubmit.take(ctx, item, T0) is None
    ticketed = {**of(one(ticket="0a1b2c")), "state": "open", "stream": "blocking"}
    assert ownsubmit.approve_only(ticketed) is None and ownsubmit.take(ctx, ticketed, T0) is None
    routine = {**item, "risk": {"level": "routine", "rule": None, "context_word": None}}
    assert ownsubmit.approve_only(routine) == "1"                    # the labels alone would have had it taken


# Registration and withdrawal, by the engine's own rules of a session's own call.

def test_the_captured_hold_becomes_one_item_and_the_users_reply_at_the_terminal_takes_it_out(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record(HELD), whole=True))
    assert [item["id"] for item in open_items(ctx.db)] == [ID] and state_of(ctx, ID) == ("open", "blocking", None)
    stored = get_item(ctx.db, ID)
    assert is_hold(stored) and stored["command"]["text"] == "git clean -fd"
    tick(ctx, engine, T0 + 10, judge(record(HELD), whole=True))
    assert get_item(ctx.db, ID)["rev"] == stored["rev"]              # the same hold read again changes nothing
    tick(ctx, engine, T0 + 20, judge(record(RELEASED), whole=True))
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")
    assert get_item(ctx.db, ID)["reason"]["text"] == "Answered at the terminal"


def test_a_reading_that_proves_nothing_closes_no_hold_and_a_later_hold_is_a_later_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record(HELD), whole=True))
    tick(ctx, engine, T0 + 10, Reading("unknown", None, "bad-line"))
    assert state_of(ctx, ID) == ("open", "blocking", None)
    until = next(at for at, entry in enumerate(REFUSED) if entry.get("id") == "7039d990")
    tick(ctx, engine, T0 + 20, judge(record(REFUSED[:until + 1]), whole=True))
    second = "page:" + call_key(SID, HOLD_CALL + SECOND)[:32]
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")
    assert state_of(ctx, second) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 30, judge(record(REFUSED), whole=True))
    assert state_of(ctx, second) == ("resolved_elsewhere", None, "answered_in_pane")
    assert [item["id"] for item in open_items(ctx.db)] == []


def test_a_session_that_went_on_by_itself_takes_its_hold_out(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record(HELD), whole=True))
    tick(ctx, engine, T0 + 10, NONE)
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")


def typed(text, at):
    return {"type": "message", "id": "u0000099", "parentId": None, "timestamp": at,
            "message": {"role": "user", "content": [{"type": "text", "text": text}]}}


GOES_ON = goes_on(at="2099-01-01T00:00:00.000Z")
MADE = next(one["arguments"] for entry in HELD for one in (entry.get("message") or {}).get("content") or ()
            if isinstance(one, dict) and one.get("id") == CALL)
ELSE = [calls(call("g1", **MADE)), ran("g1")]                        # the held call ran with no word of his


@pytest.mark.parametrize("after, whole, code", [
    ([GOES_ON, *ELSE], True, "moved_on"),
    ([GOES_ON, *ELSE], False, "moved_on"),                           # though the tail shows no message of his at all
    (ELSE, True, "moved_on"),                                        # with no event of a goal's
    ([typed("Yes.", "2099-01-01T00:00:00.000Z")], True, "answered_in_pane"),
    ([typed("Yes.", "2099-01-01T00:00:00.000Z"), GOES_ON], True, "answered_in_pane")])
def test_a_hold_that_nobody_answered_closes_as_moved_on(tmp_path, after, whole, code):
    """CC-256: `Answered at the terminal` only where the record does not show that the session went on by itself."""
    ctx, engine = engine_of(tmp_path)
    now = parse_ts(HELD[-1]["timestamp"]) + 5                        # the capture's own day: the hold is 5 s old
    tick(ctx, engine, now, judge(record(HELD), whole=True))
    entries = [*HELD, *after]
    if not whole:
        entries = [one for one in entries if (one.get("message") or {}).get("role") != "user"]
    tick(ctx, engine, now + 10, judge(record(entries), whole=whole))
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, code)
    assert get_item(ctx.db, ID)["reason"]["text"] == (
        "Session moved on" if code == "moved_on" else "Answered at the terminal")


def test_what_the_record_does_not_show_is_not_said_to_be_nobodys():
    """After a line that told of a goal and could not be read, nothing of the conversation is known; and an event from
    before the question tells nothing of after it."""
    asked_at = parse_ts(HELD[-1]["timestamp"])
    assert judge(record([*HELD, GOES_ON]), whole=True).went_on_from(asked_at)
    unread = judge([*record(HELD), b'{"customType":"pi-goal-event", not json', *record([GOES_ON])], whole=True)
    older = Reading("none", event="ev1", event_at=asked_at - 60)
    assert not unread.went_on_from(asked_at) and not older.went_on_from(asked_at)


def test_his_answer_in_a_sessions_own_dialog_writes_no_message_and_reads_as_before(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, pending())
    tick(ctx, engine, T0 + 10, Reading("none", said_id="u1", said_at=T0 - 600))  # its call has its result
    assert state_of(ctx) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_hold_whose_goal_went_on_at_once_is_an_item_while_that_turn_runs_and_after_it(tmp_path):
    """CC-274, John's J281: about half of the requests of a week had such a turn after them before he wrote, which may
    run for an hour, and a remote is read every 30 seconds."""
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record([*HELD, GOES_ON]), whole=True))
    assert state_of(ctx, ID) == ("open", "blocking", None)
    first = get_item(ctx.db, ID)
    tick(ctx, engine, T0 + 5, judge(record([*HELD, GOES_ON, calls(call("g1", command="make"))]), whole=True))
    assert get_item(ctx.db, ID)["rev"] == first["rev"]
    tick(ctx, engine, T0 + 10, judge(record([*HELD, GOES_ON, says("Nothing to do.")]), whole=True))
    assert state_of(ctx, ID) == ("open", "blocking", None)


def test_a_box_of_the_sessions_own_takes_the_place_of_a_standing_hold_until_it_is_cancelled(tmp_path):
    from tests.test_standing import boxed
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record(HELD), whole=True))
    asks, cancelled = boxed(True)
    tick(ctx, engine, T0 + 10, judge(record([*HELD, asks]), whole=True))
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "superseded")
    tick(ctx, engine, T0 + 20, judge(record([*HELD, asks, cancelled, says("It was cancelled.")]), whole=True))
    assert state_of(ctx, ID) == ("open", "blocking", None)


def test_a_page_of_a_turn_that_runs_is_shown_beside_the_request_that_stands(tmp_path):
    """No copy of the request, as one at the prompt is: the turn has opened a dialog of its own."""
    from tests.test_piasks import PAGED, menu_page
    ctx, engine = engine_of(tmp_path)
    running = judge(record([*HELD, GOES_ON, calls(call("g1", command="make"))]), whole=True)
    tick(ctx, engine, T0, running)
    menu_page(ctx)
    tick(ctx, engine, T0 + 5, running)
    assert state_of(ctx, PAGED)[1] is not None and state_of(ctx, ID) == ("open", "blocking", None)


def test_a_dialog_read_from_the_pane_takes_the_place_of_a_standing_request_until_it_is_answered(tmp_path):
    """Its reading is made of the pane (`carried`): the request comes back after it, as after a box of the record's."""
    from agent_inbox.readers.pinative import carried
    from tests.test_piasks import ASKED as BOX
    ctx, engine = engine_of(tmp_path)
    running = judge(record([*HELD, GOES_ON, calls(call("g1", command="make"))]), whole=True)
    tick(ctx, engine, T0, running)
    tick(ctx, engine, T0 + 10, carried(pending(BOX), running))
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "superseded")
    tick(ctx, engine, T0 + 20, running)
    assert state_of(ctx, ID) == ("open", "blocking", None)


def test_turns_that_begin_by_themselves_neither_close_nor_change_the_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, judge(record(HELD), whole=True))
    first, entries = get_item(ctx.db, ID), list(HELD)
    for place in range(3):
        for one in (GOES_ON, calls(call(f"g{place}", name="get_goal")), ran(f"g{place}", tool="get_goal"),
                    says("Still waiting.")):
            entries.append(one)
            tick(ctx, engine, T0 + 10 + place, judge(record(entries), whole=True))
            assert get_item(ctx.db, ID)["rev"] == first["rev"], one


def test_no_word_of_a_hold_is_in_the_log(tmp_path, caplog):
    ctx, engine = engine_of(tmp_path)
    with caplog.at_level("DEBUG"):
        tick(ctx, engine, T0, judge(record(HELD), whole=True))
        tick(ctx, engine, T0 + 20, judge(record(RELEASED), whole=True))
    logged = "\n".join(record.getMessage() for record in caplog.records)
    assert "git clean" not in logged and "Shall I" not in logged and "destructive" not in logged


def test_the_fixture_is_the_scouts_capture_and_holds_no_real_path():
    text = (Path(__file__).parent / "fixtures" / "warden_steer_hold.json").read_text()
    assert "/Users/" not in text and "/home/dev/scratch/" in text and json.loads(text)["runs"]["held"]["typed"]
    assert wardenhold.CLIP == 500


# One row for one hold: neither the scanner's page of the agent's question nor the session's chat beside it.

def test_the_scanners_page_of_the_agents_question_is_folded_into_no_chat_while_the_hold_stands(tmp_path):
    from tests.test_piasks import CHAT, NEXT_PAGE, paged, pages_of, scan
    ctx, engine = engine_of(tmp_path)
    hold = judge(record(HELD), whole=True)
    scan(ctx, engine, T0, hold, paged(1, NEXT_PAGE))                 # the reading and the page in one tick
    assert state_of(ctx, ID) == ("open", "blocking", None)
    assert get_item(ctx.db, CHAT) is None and pages_of(ctx) == [ID]
    scan(ctx, engine, T0 + 60, hold, paged(2, NEXT_PAGE))            # for as long as the hold stands
    assert get_item(ctx.db, CHAT) is None and pages_of(ctx) == [ID]
    assert [item["id"] for item in open_items(ctx.db)] == [ID]


def replied_chat(ctx, engine):
    """The session's chat in the stream, its newest agent message the direct route's reply to a message that John
    sent from the Inbox and no question that the scanner paged: `(chat id, the event after which to look)`."""
    from agent_inbox.store import put_item
    from tests.test_piasks import CHAT, NEXT_PAGE, head, paged, scan
    scan(ctx, engine, T0, None, paged(1, NEXT_PAGE))
    chat = get_item(ctx.db, CHAT)
    assert state_of(ctx, CHAT) == ("open", "rest", None) and chat["source"] == "conductor"
    put_item(ctx.db, {**chat, "native": {**chat["native"], "kind": None}}, T0 + 1, ctx.tag_key)
    return CHAT, head(ctx)


def test_the_sessions_chat_gives_way_to_its_hold_and_comes_back_when_the_hold_has_gone(tmp_path):
    from tests.test_piasks import QUIET, chat_events, paged, scan
    ctx, engine = engine_of(tmp_path)
    chat, since = replied_chat(ctx, engine)
    hold = judge(record(HELD), whole=True)
    scan(ctx, engine, T0 + 5, hold, paged(1))                        # the hold's item is made
    scan(ctx, engine, T0 + 10, hold, paged(1))
    assert state_of(ctx, ID) == ("open", "blocking", None)
    assert state_of(ctx, chat) == ("resolved_elsewhere", None, "superseded")   # one row for the one question
    scan(ctx, engine, T0 + 60, hold, paged(1))
    assert state_of(ctx, chat)[2] == "superseded" and chat_events(ctx, since) == []
    assert engine._under_question(get_item(ctx.db, chat), T0 + 60, entering=True) is True
    scan(ctx, engine, T0 + 70, judge(record(RELEASED), whole=True), paged(1))
    scan(ctx, engine, T0 + 70 + QUIET + 5, judge(record(RELEASED), whole=True), paged(1))
    assert state_of(ctx, ID)[2] == "answered_in_pane"
    # The question keeps it out no more: whether it comes back is the ordinary rules' to say, as for any chat
    assert engine._under_question(get_item(ctx.db, chat), T0 + 70 + QUIET + 5, entering=True) is False


def test_a_chat_that_is_no_folded_question_stays_beside_any_other_question_of_its_session_as_before(tmp_path):
    from tests.test_piasks import ASKED as BOX
    from tests.test_piasks import ID as BOX_ID
    from tests.test_piasks import paged, pending, scan
    ctx, engine = engine_of(tmp_path)
    chat, _ = replied_chat(ctx, engine)
    scan(ctx, engine, T0 + 5, pending(BOX), paged(1))
    scan(ctx, engine, T0 + 10, pending(BOX), paged(1))
    assert state_of(ctx, BOX_ID) == ("open", "blocking", None)
    assert state_of(ctx, chat)[2] != "superseded"                    # only a hold's own question is the chat's own
