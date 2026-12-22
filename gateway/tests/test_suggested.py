"""CC-234 (John's J264 and J265): the recognizer of a reply that an agent tells John to send word for word, and the
three readers that hand it a session's newest message (`agent_inbox.suggested`)."""
import pytest

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.readers import claudenative, codexnative
from agent_inbox.suggested import REPLY_CALL, REPLY_MOST, Suggested, replies
from tests import codexrecords
from tests import test_claudenative as claude
from tests import test_pinative as pi

# The real messages of hera's records of 2026-12-22, as CC-234's survey read them (sessions outside Positron)
VENDOR_HASH = ("Pi Warden blocked a **reversible vendor-hash edit** in the separate Nix worktree and requires your direct "
               "approval before I retry it. The hash came from the package build\u2019s expected-versus-actual output."
               "\n\nPlease reply:\n\n> Approve updating the vendor hash in "
               "`/Users/johnw/src/nix/.worktrees/agent-deck-pin-11646/sources/ai.json`.\n\nThen I can continue without "
               "running local Go tests. GitHub fork `main` is already at `fd7e5aa68`; the Nix pin and host activations "
               "remain unfinished.")
VENDOR_REPLY = "Approve updating the vendor hash in `/Users/johnw/src/nix/.worktrees/agent-deck-pin-11646/sources/ai.json`."
# John's own example of J265
J265 = ("I'm blocked on publishing, not on building. Agent Deck's required push hook runs Go tests. You asked me not to "
        "run them, and I won't bypass the hook.\n\nTo make progress now, say: \"Build and verify fc90a72b locally on "
        "Titan. Don't publish or activate it.\"\nI'll check CLI and interactive deletion in isolation, with no Go tests "
        "and no changes to Titan's installed configuration.\n\nIf you want the full rollout instead, send me the commit "
        "URL for an equivalent signed fix that's already published.")
J265_REPLY = "Build and verify fc90a72b locally on Titan. Don't publish or activate it."


# The recognizer.

def test_the_real_blockquote_after_please_reply_is_the_reply_with_its_markdown_kept():
    assert replies(VENDOR_HASH) == (VENDOR_REPLY,)


def test_johns_example_of_j265_is_one_reply_and_its_request_for_a_url_is_none():
    assert replies(J265) == (J265_REPLY,)


@pytest.mark.parametrize("text, reply", [
    ("x\n\nTo continue, please reply:\n\n> Approve the exact leased push to jwiegley/agent-deck main.\n\nI'll then wait.",
     "Approve the exact leased push to jwiegley/agent-deck main."),
    ("Please reply directly in chat: **Approve the exact leased push to jwiegley/agent-deck main.**",
     "Approve the exact leased push to jwiegley/agent-deck main."),
    ("NEED: Please reply in chat: **Approve the two #537 replacements.** Goal blocked; eight tests compiled.",
     "Approve the two #537 replacements."),
    ("To switch as well, tell me here: \"switch Hera when your pin is published\". If the lane arrives, I'll ask.",
     "switch Hera when your pin is published"),
    ("To go on, say: \u201cRun the migration on staging only.\u201d", "Run the migration on staging only."),
    ("Please reply: `yes, run the backfill`.", "yes, run the backfill"),
    ("Please reply:\n\n```\nApprove the deploy to staging\n```\n", "Approve the deploy to staging"),
    ("Please reply:\n\n```text\nApprove the deploy to staging\n```\n", "Approve the deploy to staging"),
    ("Please reply:\n\n\"Approve the deploy to staging.\"\n", "Approve the deploy to staging."),
    ("**4. Tell me it's done**\nReply with \"applied\". I'll run the check from athena.", "applied"),
    ("- please respond with \"go on with the second half\"", "go on with the second half"),
    ("Type: \"Resume the import\"", "Resume the import"),
    ("send: \"Resume the import\"", "Resume the import"),
])
def test_each_form_of_instruction_and_quote_gives_its_reply_verbatim(text, reply):
    assert replies(text) == (reply,)


@pytest.mark.parametrize("text", [
    "Please tell that session:\n\n> Prepare an hourly backup.",  # words for another session
    "Please paste this into Aside:\n\n> Read-only: check the loaded rules.",  # and for another tool
    "every session is asked to answer with `in_reply_to`; the check is built",  # a field's name
    "Please reply: `yes`.",  # a code span of one word: a name, not a sentence
    "Reply with \"RBCCA confirmed\" (or tell me what Gmail shows), and \"BIA unread set\" once done.",  # part of more
    "The guard said \"Approve it\" earlier.\n\n> Approve updating the hash.",  # quotes, and no instruction
    "```\nPlease reply: \"Approve it now\"\n```",  # inside a block of code
    "> Please reply: \"Approve it now\"",  # inside a blockquote
    "Please reply:\n\n```sh\ngit push origin main\n```\n",  # a fence of a shell's code
    "Then reply: \"Approve it now\"",  # no clause's start
    "Please reply:\n\nApprove it now.",  # no quote
    "Please reply:",  # nothing after it
])
def test_what_is_no_suggested_reply_is_none(text):
    assert replies(text) is None


@pytest.mark.parametrize("text", [
    "To continue, send: \"/goal-resume\"",
    "Please reply:\n\n> /goal-resume",
    "Please reply: `!git push --force`",
    "To approve, reply: \"Approve the push.\"\nOr run it: reply: \"!git push\"",
])
def test_a_reply_that_begins_with_a_command_refuses_the_whole_message(text):
    assert replies(text) is None


def test_an_empty_a_long_and_a_two_line_reply_refuse_the_whole_message():
    assert replies("Please reply:\n\n>\n") is None
    assert replies("Please reply:\n\n> " + "a" * REPLY_MOST) == ("a" * REPLY_MOST,)
    assert replies("Please reply:\n\n> " + "a" * (REPLY_MOST + 1)) is None
    assert replies("Please reply:\n\n> Approve the push\n> and the tag.") is None


def test_a_reply_that_the_cleaning_of_session_text_would_change_is_never_offered():
    assert replies("Please reply: \"Approve the \x07push\"") is None
    assert replies("Please reply: \"Approve the push\"") == ("Approve the push",)


def test_up_to_three_replies_are_offered_in_order_and_the_same_text_once():
    two = "To approve, reply: \"Approve the push.\"\nTo decline, reply: \"Do not push.\"\nOr say: \"Approve the push.\""
    assert replies(two) == ("Approve the push.", "Do not push.")
    three = "say: \"a b\"\nsay: \"c d\"\nsay: \"e f\""
    assert replies(three) == ("a b", "c d", "e f")
    assert replies(three + "\nsay: \"g h\"") is None  # more than three: the message stays a chat


def test_a_suggestion_needs_a_message_id_and_names_its_item_by_it():
    assert suggested.suggestion("m1", 5.0, J265, "pi") == Suggested(REPLY_CALL + "m1", 5.0, J265, (J265_REPLY,), "pi")
    assert suggested.suggestion(None, 5.0, J265, "pi") is None
    assert suggested.suggestion("", 5.0, J265, "pi") is None
    assert suggested.suggestion("m1", 5.0, "Nothing to say.", "pi") is None


# The Pi reader: a turn's end that is the record's newest message.

def said_pi(text, *, stop="stop"):
    one = pi.entry({"role": "assistant", "content": [{"type": "text", "text": text}], "stopReason": stop,
                    "model": "m", "provider": "p"})
    return one


def test_a_pi_turn_that_ends_in_a_suggested_reply_reads_pending_with_it():
    asking = said_pi(VENDOR_HASH)
    reading = pi.judged(pi.header(), pi.user("Why are you blocked?"), asking)
    assert reading.state == "pending"
    assert reading.asked == Suggested(REPLY_CALL + asking["id"], zoned_seconds(pi.AT), VENDOR_HASH, (VENDOR_REPLY,), "pi")


def test_a_pi_message_after_it_or_a_turn_that_did_not_end_reads_none():
    asking = said_pi(VENDOR_HASH)
    assert pi.judged(pi.header(), asking, pi.user(VENDOR_REPLY)).state == "none"
    assert pi.judged(pi.header(), said_pi(VENDOR_HASH, stop="error")).state == "none"
    assert pi.judged(pi.header(), said_pi(VENDOR_HASH, stop="aborted")).state == "none"
    assert pi.judged(pi.header(), said_pi("All done.")).state == "none"
    # a custom entry after it, a goal's own among them, is no message of the conversation
    assert pi.judged(pi.header(), asking, pi.custom()).state == "pending"


def test_a_pi_line_that_cannot_be_read_after_it_proves_nothing():
    lines = pi.lines(pi.header(), said_pi(VENDOR_HASH)) + [b"{not json"]
    assert pi.judge(lines, whole=True).state == "unknown"


# The Claude reader: the newest turn's text blocks, where it ended by itself.

def test_a_claude_turn_that_ends_in_a_suggested_reply_reads_pending_with_its_blocks_together():
    reading = claude.judged(claude.prompt(), claude.asst(claude.text("I'm blocked."), mid="msg_9", stop="end_turn"),
                            claude.asst(claude.text(J265), mid="msg_9", stop="end_turn"))
    assert reading.state == "pending"
    assert reading.asked == Suggested(REPLY_CALL + "msg_9", zoned_seconds(claude.AT), "I'm blocked.\n\n" + J265, (J265_REPLY,),
                                      "claude")


def test_a_claude_prompt_after_it_or_a_turn_that_calls_a_tool_reads_none():
    ended = claude.asst(claude.text(J265), mid="msg_9", stop="end_turn")
    assert claude.judged(claude.prompt(), ended, claude.prompt(J265_REPLY)).state == "none"
    assert claude.judged(claude.prompt(), claude.asst(claude.text(J265), mid="msg_9", stop="tool_use"),
                         claude.asst(claude.tool(), mid="msg_9", stop="tool_use")).state != "pending"
    assert claude.judged(claude.prompt(), claude.asst(claude.text("Done."), mid="msg_9", stop="end_turn")).state == "none"
    # the program's own lines after it change nothing
    assert claude.judged(claude.prompt(), ended, claude.noise()).state == "pending"


# The Codex reader: the newest turn's completion and its last message.

def completed(text, turn="turn-7"):
    return codexrecords.line("event_msg", {"type": "task_complete", "turn_id": turn, "last_agent_message": text})


def test_a_codex_turn_that_completes_with_a_suggested_reply_reads_pending_with_it():
    reading = codexnative.judge([codexrecords.meta(), codexrecords.started("turn-7"), completed(J265)], whole=True)
    assert reading.state == "pending"
    assert reading.asked == Suggested(REPLY_CALL + "turn-7", reading.asked.asked_at, J265, (J265_REPLY,), "codex")


def test_a_codex_turn_begun_after_it_or_a_turn_with_no_message_reads_none():
    lines = [codexrecords.meta(), codexrecords.started("turn-7"), completed(J265)]
    assert codexnative.judge([*lines, codexrecords.started("turn-8")], whole=True).state == "none"
    assert codexnative.judge([codexrecords.meta(), codexrecords.started(), codexrecords.complete()],
                             whole=True).state == "none"
    assert codexnative.judge([codexrecords.meta(), codexrecords.started("turn-7"), completed(None)],
                             whole=True).state == "none"
    assert codexnative.judge([*lines[:2], codexrecords.aborted("turn-7")], whole=True).state == "none"


def test_the_readers_types_are_as_their_modules_name_them():
    assert claudenative.Reading is pi.Reading and codexnative.Reading is pi.Reading


def test_a_codex_session_whose_turn_suggests_replies_is_at_its_prompt_and_takes_a_message():
    reading = codexnative.judge([codexrecords.meta(), codexrecords.started("turn-7"), completed(J265)], whole=True)
    assert reading.state == "pending" and not codexnative.mid_call(reading)
    asked = codexnative.judge([codexrecords.meta(), codexrecords.started(), codexrecords.ask()], whole=True)
    assert asked.state == "pending" and codexnative.mid_call(asked)  # a question of its own is still a call
