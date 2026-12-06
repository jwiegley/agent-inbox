"""A Claude session at its usage limit, as its own transcript says it (the contracts' C8.24; John's J149): the
newest record of the conversation is the program's own notice of the limit, and nothing of the conversation
follows it. That is the witness under which alone the session's pane is looked at for the menu. The record's form
is the one that the coordinator read off a real transcript on 2026-12-04, by its keys and its fixed fields."""
import pytest

from agent_inbox.clock import zoned_seconds
from agent_inbox.readers import claudenative
from agent_inbox.readers.claudenative import Limit, judge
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


# What stands after the notice (CC-156). Until then a fixed list of thirteen record types and three `system`
# subtypes said which records were the program's own, and any other ended the witness: Claude Code's own
# bookkeeping after a turn's end, in a session that has a title, a bridge or a frame, holds types that the list
# did not, and so does a line that is queued while the session waits. Measured on hera's four transcripts on
# 2026-12-06, read-only and by record types alone: of 38 notices of an API error, the same record as a limit's
# under another `error`, 11 were followed by such a type before the next line of the conversation, 7 of them
# by the block below within the same second. Now only the conversation ends it.
BLOCK = ("last-prompt", "custom-title", "agent-name", "mode", "permission-mode", "session-owner", "isolation-latch",
         "atis-latch", "frame-link", "bridge-session")              # the bookkeeping block, in the order it was seen
SEEN = (*BLOCK, "queue-operation", "cost-state", "file-history-snapshot", "file-history-delta", "attachment",
        "api-request", "api-request-shape", "api-request-blob", "artifact-autoreact-ledger", "repl-mode",
        "tools-used", "artifact-comment-monitor")                   # every type of those transcripts but the two


def system(subtype=None, **more):
    made = {"type": "system", "sessionId": CLAUDE_ID, "isSidechain": False, "uuid": "s-1", "timestamp": LATER,
            "content": "Session renamed.", "level": "info", **more}
    return {**made, "subtype": subtype} if subtype is not None else made


@pytest.mark.parametrize("kind", SEEN)
def test_the_programs_own_records_after_it_do_not_end_it(kind):
    assert judged(prompt(), limit(), noise(kind), ledger()).limit == WITNESS


@pytest.mark.parametrize("subtype", ["stop_hook_summary", "turn_duration", "api_retry", "informational",
                                     "local_command", "compact_boundary", "model_refusal_no_fallback", None])
def test_a_system_record_after_it_does_not_end_it(subtype):
    assert judged(prompt(), limit(), system(subtype)).limit == WITNESS


def test_the_bookkeeping_block_and_what_was_seen_after_it_leave_the_witness_standing():
    # As after a notice in a session with a title, a frame and a bridge; then a line that was queued 87 s later
    queued = [noise("queue-operation", operation="enqueue", content="Go on."), noise("queue-operation", operation="dequeue")]
    after = [noise("file-history-snapshot"), *(noise(kind) for kind in BLOCK), *queued, system("local_command"),
             blob(text("a copy")), noise("api-request"), noise("attachment")]
    reading = judged(prompt(), limit(), *after)
    assert (reading.state, reading.cause, reading.limit) == ("none", None, WITNESS)
    for upto in range(len(after) + 1):                               # at whatever line the read came
        assert judged(prompt(), limit(), *after[:upto]).limit == WITNESS, upto


def test_a_type_that_this_build_does_not_know_does_not_end_it_and_neither_does_a_line_that_is_no_record():
    assert judged(prompt(), limit(), noise("a-kind-not-listed")).limit == WITNESS
    assert judged(prompt(), limit(), {"kind": "no type at all"}).limit == WITNESS
    assert judge([*lines(prompt(), limit()), b'{"type":"mode" not json'], whole=True).limit == WITNESS
    assert judge([*lines(prompt(), limit()), b"[1, 2]"], whole=True).limit == WITNESS
    assert not hasattr(claudenative, "LIMIT_SKIPPED") and not hasattr(claudenative, "LIMIT_SKIPPED_SYSTEM")


def test_a_line_that_may_be_the_conversations_and_cannot_be_read_leaves_nothing_known():
    for bad in (b'{"type":"user" not json', b'{"type": "assistant", "message": 7}'):
        reading = judge([*lines(prompt(), limit()), bad], whole=True)
        assert (reading.state, reading.cause, reading.limit) == ("unknown", "bad-line", None), bad


def test_a_session_that_went_on_in_another_file_is_at_no_limit_here():
    left = {"type": "continued-in", "sessionId": CLAUDE_ID, "continuedInSessionId": "0a0a0a0a-0000-4000-8000-000000000009"}
    assert judged(prompt(), limit(), left).limit is None
    assert judged(prompt(), limit(), noise("mode", continuedInSessionId=7)).limit == WITNESS   # no such word of it


def test_a_remote_which_sends_the_conversations_lines_alone_reads_the_same_witness():
    whole = lines(prompt(), limit(), *(noise(kind) for kind in BLOCK), noise("queue-operation"), system("informational"))
    sent = [line for line in whole if claudenative._SPOKEN[bytes].search(line)]
    assert len(sent) == 2 and judge(sent, whole=False).limit == judge(whole, whole=True).limit == WITNESS
    ended = lines(prompt(), limit(), noise("custom-title"), prompt("Go on."))
    assert judge(ended, whole=True).limit is None
    assert judge([line for line in ended if claudenative._SPOKEN[bytes].search(line)], whole=False).limit is None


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
