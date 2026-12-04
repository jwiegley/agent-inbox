"""A Pi session's pending goal draft as an item (the contracts' C8.23): three fixed options under the dialog's own
labels, the draft from the record as its context, risky by a floor of its own, and never Auto-approve's."""
import copy
import dataclasses

import pytest

from agent_inbox.clock import ts
from agent_inbox.model import snapshot
from agent_inbox.executors import goalbox, ownsubmit
from agent_inbox.piasks import is_native
from agent_inbox.readers.pinative import NONE, GoalAsked, Reading, call_key
from agent_inbox.shape.goaldraft import AUDITOR_OFF, AUDITOR_ON, CHANGES_GOAL, GOAL_RULE, is_goal, shape_goal_draft
from agent_inbox.shape.piask import shape_pi_ask
from agent_inbox.shape.risk import assess, find_action
from agent_inbox.store import get_item, open_items, put_item
from agent_inbox.vocab import NO_TERMINAL, TYPED_ANSWER
from agent_inbox.withdrawal import asks as holds_place
from tests.helpers import make_ctx
from tests.test_goal_reading import CALL, OBJECTIVE, TASKS
from tests.test_piasks import ASKED, PI, SID, T0, WORK, engine_of, state_of, tick

ASKS = GoalAsked(CALL, T0 - 30, "goal", OBJECTIVE, TASKS, None, False, False, auditor=True)
ID = "page:" + call_key(SID, CALL)[:32]
LABELS = ["Confirm \u2014 create this goal now", "Continue chatting \u2014 keep refining",
          "Cancel \u2014 discard this draft"]


def shaped(session=PI, asked=ASKS, **more):
    return shape_goal_draft(session, asked, positron_hosts=more.pop("positron_hosts", ()), first_seen=T0, **more)


def of(**changed):
    return shaped(asked=dataclasses.replace(ASKS, **changed))


def test_a_goal_draft_is_a_question_with_the_dialogs_own_three_rows_for_its_options():
    item = shaped()
    assert item["id"] == ID and (item["kind"], item["source"], item["shape"]) == ("poll", "menu", "derived")
    assert item["ask"] == "Confirm Goal Draft"                        # the dialog's own header
    assert item["options"] == [
        {"key": str(number), "label": label, "description": None, "recommended": False, "enabled": True,
         "disabled_reason": None} for number, label in enumerate(LABELS, 1)]
    assert [one["label"] for one in item["options"]] == list(goalbox.LABELS)   # what the screen is held to
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    assert item["marks"]["needs_pane"] is None and item["form"] is None
    assert item["native"]["tool_use_id"] == CALL and item["native"]["kind"] == "question"
    assert item["since"] == ts(T0 - 30) and item["positron"] is False
    assert is_native(item) and holds_place(item) and is_goal(item)


def test_it_takes_no_typed_answer_and_its_chat_is_any_own_calls():
    item = shaped()
    words = {"enabled": False, "via": None, "reason": TYPED_ANSWER}
    assert item["escapes"]["reply"] == words and item["escapes"]["chat"] == words
    assert item["escapes"]["chat"] == shape_pi_ask(PI, ASKED, positron_hosts=(), first_seen=T0)["escapes"]["chat"]


def test_its_context_is_the_draft_as_the_record_holds_it():
    assert shaped()["context"] == "\n\n".join([
        OBJECTIVE, "**Tasks**", "- t1: Write the index file\n- t2: Run the scratch tests",
        "- Budget: none\n- Auto-continue: no\n- " + AUDITOR_ON])
    assert shaped()["context_format"] == "markdown"
    bare = of(tasks=(), budget=50000, budget_given=True, auto_continue=True, auditor=False)
    assert bare["context"] == OBJECTIVE + "\n\n- Budget: 50000 tokens\n- Auto-continue: yes\n- " + AUDITOR_OFF
    assert of(tasks=((None, "Only this"),))["context"].startswith(OBJECTIVE + "\n\n**Tasks**\n\n- Only this\n\n")


def test_a_tweak_says_in_plain_words_that_it_changes_the_running_goal_and_names_nothing_it_cannot_prove():
    tweak = of(mode="tweak")
    assert tweak["ask"] == "Confirm Goal Draft"                       # the dialog's header says no more of a tweak
    assert tweak["context"].startswith(f"**{CHANGES_GOAL}**\n\n{OBJECTIVE}\n\n**Tasks**\n\n")
    assert CHANGES_GOAL == "Changes the running goal"
    assert tweak["context"].endswith("\n\n- " + AUDITOR_ON)           # no budget that it did not name, no auto-continue
    assert "Budget" not in tweak["context"] and "Auto-continue" not in tweak["context"]
    named = of(mode="tweak", budget=900, budget_given=True)
    assert named["context"].endswith("\n\n- Budget: 900 tokens\n- " + AUDITOR_ON)
    assert of(mode="tweak", budget_given=True)["context"].endswith("\n\n- Budget: none\n- " + AUDITOR_ON)
    assert [one["label"] for one in tweak["options"]] == LABELS and tweak["options"][2]["description"] is None
    assert CHANGES_GOAL not in shaped()["context"] and CHANGES_GOAL not in of(mode="sisyphus")["context"]


def test_a_sisyphus_draft_has_the_dialogs_own_header_for_it():
    assert of(mode="sisyphus")["ask"] == "Confirm Sisyphus Goal Draft"
    assert {goalbox.kind_of(mode) for mode in ("goal", "tweak")} == {"goal"}
    for header, kind in goalbox.HEADERS.items():                      # the asks are the headers that the screen has
        assert header.strip() in {of(mode=mode)["ask"] for mode in ("goal", "tweak", "sisyphus")
                                  if goalbox.kind_of(mode) == kind}


def test_the_auditor_is_said_as_the_screen_said_it_and_not_at_all_where_it_said_nothing():
    assert AUDITOR_ON == "Auditor on" and AUDITOR_OFF == "Auditor off"
    assert shaped()["context"].endswith("- " + AUDITOR_ON) and of(auditor=False)["context"].endswith("- " + AUDITOR_OFF)
    unsaid = of(auditor=None)
    assert "Auditor" not in unsaid["context"] and unsaid["context"].endswith("- Auto-continue: no")
    assert all(one["enabled"] for one in unsaid["options"]) and unsaid["marks"]["needs_pane"] is None
    assert "Auditor" not in of(mode="tweak", auditor=None)["context"]


def test_it_is_risky_by_a_floor_of_its_own_and_the_drafts_words_neither_raise_nor_lower_it():
    assert shaped()["risk"] == {"level": "risky", "rule": "goal-draft", "context_word": None} and GOAL_RULE == "goal-draft"
    loud = of(objective="git push --force to main, then deploy and delete the branch.",
              tasks=(("t1", "rm -rf the build"), ("t2", "publish the release")))
    assert loud["risk"] == {"level": "risky", "rule": "goal-draft", "context_word": "git push"}
    assert is_goal(loud)
    quiet = of(objective="Read one file.", tasks=())
    assert quiet["risk"]["level"] == "risky"                          # never routine
    # the fixed words themselves hold no entry of the vocabulary: the floor alone gives the level
    for mode in ("goal", "tweak", "sisyphus"):
        item = of(mode=mode)
        plain = assess(ask=item["ask"], options=item["options"], command=None, context=None)
        assert plain["level"] == "routine"
        assert find_action(CHANGES_GOAL) is None and find_action(AUDITOR_ON + AUDITOR_OFF) is None


def test_every_word_of_the_draft_is_sanitized_as_every_other_text_is():
    dirty = of(objective="Tidy \x1b[31mit\x1b[0m\x07 up.", tasks=(("t\x1b[1m1", "Write\x00 it"),))
    assert dirty["context"].startswith("Tidy it up.\n\n**Tasks**\n\n- t1: Write it\n\n")
    assert "\x1b" not in dirty["context"]
    gone = of(objective="\x1b[31m\x1b[0m", tasks=(("t1", "\x1b[0m"),))   # nothing left of them
    assert gone["context"] == "- Budget: none\n- Auto-continue: no\n- " + AUDITOR_ON


def test_a_session_with_no_terminal_that_the_gateway_may_name_is_answered_at_the_terminal():
    item = shaped(dataclasses.replace(PI, tmux_session=None))
    assert item["marks"]["needs_pane"] == NO_TERMINAL
    assert [(one["enabled"], one["disabled_reason"]) for one in item["options"]] == [(False, NO_TERMINAL)] * 3
    assert item["risk"]["level"] == "risky" and is_goal(item)


def test_a_positron_sessions_draft_is_withheld_wherever_the_item_is_pushed(tmp_path):
    assert shaped(WORK)["positron"] is True and shaped(positron_hosts=("hera",))["positron"] is True
    ctx = make_ctx(tmp_path)
    stored = put_item(ctx.db, {**shaped(WORK, dataclasses.replace(ASKS, mode="tweak")), "stream": "blocking"}, T0,
                      ctx.tag_key)
    assert is_goal(stored)                                            # the stored item is the executor's to read
    pushed = snapshot(stored)
    assert pushed["withheld"] is True and pushed["asker"]["title"] is None
    assert (pushed["ask"], pushed["context"], pushed["options"]) == (None, None, None)
    assert pushed["id"] == ID and pushed["marks"]["needs_pane"] is None


def test_only_the_item_of_a_goal_draft_is_one():
    ask = shape_pi_ask(PI, ASKED, positron_hosts=(), first_seen=T0)
    assert not is_goal(ask)
    assert not is_goal({**shaped(), "id": "qna:0000"})
    assert not is_goal({**shaped(), "native": {**shaped()["native"], "tool_use_id": None}})
    assert not is_goal({**shaped(), "risk": {"level": "risky", "rule": "permission-dialog", "context_word": None}})
    assert not is_goal({**shaped(), "risk": {"level": "protected", "rule": "vocab:push", "context_word": None}})


# Auto-approve never takes it (C8.22): its rule approves a question of two options, and this one has three.

@pytest.mark.parametrize("mode", ["goal", "tweak", "sisyphus"])
@pytest.mark.parametrize("level", ["risky", "routine"])
def test_auto_approve_never_takes_a_goal_draft(mode, level):
    item = {**of(mode=mode), "state": "open", "stream": "blocking"}
    item["risk"] = {**item["risk"], "level": level}                   # were it routine even
    assert ownsubmit.approve_only(item) is None
    assert len(item["options"]) == 3 and all(one["enabled"] for one in item["options"])
    two = copy.deepcopy(item)                                         # the rule looks at two options, keyed 1 and 2
    del two["options"][1]
    assert [one["key"] for one in two["options"]] == ["1", "3"] and ownsubmit.approve_only(two) is None


# Registration and withdrawal, as any own call's.

def test_a_pending_draft_becomes_one_item_in_the_blocking_run_and_leaves_when_its_call_is_over(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, Reading("pending", ASKS))
    assert state_of(ctx, ID) == ("open", "blocking", None)
    item = get_item(ctx.db, ID)
    assert item["ask"] == "Confirm Goal Draft" and len(item["options"]) == 3 and is_goal(item)
    rev = item["rev"]
    tick(ctx, engine, T0 + 5, Reading("pending", ASKS))
    assert get_item(ctx.db, ID)["rev"] == rev and len(open_items(ctx.db)) == 1
    tick(ctx, engine, T0 + 10, Reading("pending", dataclasses.replace(ASKS, auditor=False)))
    assert get_item(ctx.db, ID)["context"].endswith(AUDITOR_OFF)      # toggled at the terminal: the item says so
    tick(ctx, engine, T0 + 15, Reading("unknown", None, "screen-unfit"))
    assert state_of(ctx, ID) == ("open", "blocking", None)            # a look that proved nothing closes nothing
    tick(ctx, engine, T0 + 20, NONE)
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "answered_in_pane")


def test_a_draft_proposed_again_is_another_call_and_another_item(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, Reading("pending", ASKS))
    again = dataclasses.replace(ASKS, call_id="tool:1796385877029:s8gdwvns5ls")
    tick(ctx, engine, T0 + 10, Reading("pending", again))
    other = "page:" + call_key(SID, again.call_id)[:32]
    assert state_of(ctx, ID)[2] == "answered_in_pane" and state_of(ctx, other) == ("open", "blocking", None)


def test_a_goal_drafts_item_leaves_with_its_session_at_the_second_listing_that_lacks_it(tmp_path):
    ctx, engine = engine_of(tmp_path)
    tick(ctx, engine, T0, Reading("pending", ASKS))
    tick(ctx, engine, T0 + 10, None, sessions={})                    # ended, or killed, with its dialog open
    assert state_of(ctx, ID) == ("open", "blocking", None)
    tick(ctx, engine, T0 + 20, None, sessions={})
    assert state_of(ctx, ID) == ("resolved_elsewhere", None, "session_ended")
