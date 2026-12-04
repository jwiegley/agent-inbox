"""A Claude session at its usage limit, as its own transcript says it (the contracts' C8.24; John's J149): the
newest record of the conversation is the program's own notice of the limit, and nothing of the conversation
follows it. That is the witness under which alone the session's pane is looked at for the menu. The record's form
is the one that the coordinator read off a real transcript on 2026-12-04, by its keys and its fixed fields."""
import pytest

from agent_inbox.clock import zoned_seconds
from agent_inbox.readers import claudenative
from agent_inbox.readers.claudenative import LIMIT_SKIPPED, Limit, judge
from tests.test_claudenative import AT, CLAUDE_ID, ask, asst, blob, judged, lines, noise, prompt, result, text

SAID = "You've hit your Fable limit \u00b7 resets Dec 8 at 6pm (America/Los_Angeles)"
UUID = "5f0e7a52-3c1b-4c7e-9a43-0d2b6f1e8c90"
LATER = "2026-11-30T02:47:22.000Z"


def limit(*, error="rate_limit", flagged=True, sidechain=False, said=SAID, mid="5d9f6c1e-synthetic", **more):
    """The record that Claude Code writes when a request is refused for the usage limit."""
    message = {"type": "message", "role": "assistant", "model": "<synthetic>", "stop_reason": "stop_sequence",
               "content": [{"type": "text", "text": said}]}
    if mid is not None:
        message["id"] = mid
    return {"parentUuid": "p", "isSidechain": sidechain, "type": "assistant", "sessionId": CLAUDE_ID, "uuid": UUID,
            "timestamp": LATER, "message": message, "isApiErrorMessage": flagged, "error": error,
            "apiError": "x", "apiErrorStatus": 429, "apiErrorType": "rate_limit_error", "quotaLimits": [],
            "failedResponseHadNoToolCall": True, "requestId": "req_1", **more}


def ledger():
    return {"type": "artifact-autoreact-ledger", "v": 1, "sessionId": CLAUDE_ID, "accountUuid": "a", "artifacts": []}


WITNESS = Limit(UUID, zoned_seconds(LATER), SAID)


def test_the_newest_record_of_the_conversation_a_limits_notice_is_the_witness():
    reading = judged(prompt(), asst(text("Working."), stop="end_turn"), prompt("More."), limit(),
                     *[ledger() for _ in range(5)])
    assert (reading.state, reading.asked, reading.limit) == ("none", None, WITNESS)
    assert judged(limit(), whole=False).limit == WITNESS             # the notice ends its turn by itself
    assert judged(limit(), whole=False).state == "none"


def test_a_notice_with_no_message_id_is_read_all_the_same_and_leaves_no_doubt():
    reading = judged(prompt(), limit(mid=None))
    assert (reading.state, reading.cause, reading.limit) == ("none", None, WITNESS)


@pytest.mark.parametrize("after", [prompt("Go on."), asst(text("Back."), "msg_9", stop="end_turn"),
                                   result("toolu_x"), asst(ask(), "msg_9")])
def test_a_record_of_the_conversation_after_it_ends_the_witness(after):
    assert judged(prompt(), limit(), after).limit is None


@pytest.mark.parametrize("kind", LIMIT_SKIPPED)
def test_the_programs_own_records_after_it_do_not(kind):
    assert judged(prompt(), limit(), noise(kind), ledger()).limit == WITNESS


def test_the_records_that_do_not_count_are_a_fixed_list_and_any_other_ends_the_witness():
    assert LIMIT_SKIPPED == ("artifact-autoreact-ledger", "last-prompt", "mode", "permission-mode", "repl-mode",
                             "session-owner", "atis-latch", "tools-used", "attachment", "file-history-snapshot",
                             "api-request", "api-request-shape", "api-request-blob")
    assert judged(prompt(), limit(), noise("a-kind-not-listed")).limit is None
    assert judged(prompt(), limit(), blob(text("a copy"))).limit == WITNESS
    for subtype in claudenative.LIMIT_SKIPPED_SYSTEM:
        assert judged(prompt(), limit(), {"type": "system", "subtype": subtype}).limit == WITNESS, subtype
    assert claudenative.LIMIT_SKIPPED_SYSTEM == ("stop_hook_summary", "turn_duration", "api_retry")
    assert judged(prompt(), limit(), {"type": "system", "subtype": "local_command"}).limit is None
    assert judged(prompt(), limit(), {"type": "system"}).limit is None
    assert judge([*lines(prompt(), limit()), b'{"type":"mode" not json'], whole=True).limit is None
    assert judge([*lines(prompt(), limit()), b"[1, 2]"], whole=True).limit is None


def test_a_sidechains_notice_is_none_and_a_sidechains_line_after_it_ends_nothing():
    assert judged(prompt(), limit(sidechain=True)).limit is None
    assert judged(prompt(), limit(), asst(text("A helper's."), "msg_s", sidechain=True)).limit == WITNESS


@pytest.mark.parametrize("other", [limit(error="overloaded"), limit(flagged=False), limit(error=None),
                                   limit(flagged="yes"), limit(type="user")])
def test_another_error_and_an_unflagged_line_are_no_limit(other):
    assert judged(prompt(), other).limit is None


def test_what_the_notice_says_is_its_one_text_and_none_where_it_has_no_text_in_that_form():
    assert judged(limit(said="  ")).limit == Limit(UUID, zoned_seconds(LATER), None)
    odd = limit()
    odd["message"]["content"] = [{"type": "text", "text": SAID}, {"type": "text", "text": "more"}]
    assert judged(odd).limit.said is None
    assert judged(limit(uuid=7)).limit is None                       # no id to know it by: no witness
    assert judged(limit(timestamp=7)).limit == Limit(UUID, None, SAID)


def test_the_notice_ends_a_script_that_asked_too(tmp_path):
    from tests.test_claudenative import dispatched, poll, repl
    asked = [prompt(), repl(), dispatched(), poll()]
    assert judged(*asked).dispatch is not None
    reading = judged(*asked, limit())
    assert (reading.state, reading.dispatch, reading.limit) == ("none", None, WITNESS)


def test_a_question_of_the_sessions_own_that_is_open_still_comes_first():
    reading = judged(asst(ask(), "msg_1", at=AT), limit())
    assert reading.limit == WITNESS and reading.state == "none"      # the notice began another turn: nothing open
