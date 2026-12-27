"""CC-234 (John's J264 and J265): the recognizer of a reply that an agent tells John to send word for word, and the
three readers that hand it a session's newest message (`agent_inbox.suggested`). Every text here is a written one,
shaped as his agents' messages were on hera's records, and none is copied from a record."""
import json

import pytest

from agent_inbox import suggested
from agent_inbox.clock import zoned_seconds
from agent_inbox.executors import goalresume, suggestedsend
from agent_inbox.readers import claudenative, codexnative
from agent_inbox.suggested import LINE, REPLY_CALL, REPLY_MOST, RESUME, TAIL, Suggested, replies
from tests import codexrecords
from tests import test_claudenative as claude
from tests import test_pinative as pi

# J264's request, as such a message reads, and J265's example
VENDOR_HASH = ("Pi Warden blocked a **reversible vendor-hash edit** in the separate Nix worktree and requires your direct "
               "approval before I retry it.\n\nPlease reply:\n\n> Approve updating the vendor hash in `/w/sources/ai.json`."
               "\n\nThen I can continue without running local Go tests.")
VENDOR_REPLY = "Approve updating the vendor hash in `/w/sources/ai.json`."
J265 = ("I'm blocked on publishing, not on building. Agent Deck's required push hook runs Go tests. You asked me not to "
        "run them, and I won't bypass the hook.\n\nTo make progress now, say: \"Build and verify fc90a72b locally on "
        "Titan. Don't publish or activate it.\"\nI'll check CLI and interactive deletion in isolation, with no Go tests "
        "and no changes to Titan's installed configuration.\n\nIf you want the full rollout instead, send me the commit "
        "URL for an equivalent signed fix that's already published.")
J265_REPLY = "Build and verify fc90a72b locally on Titan. Don't publish or activate it."

# The written cases: each ending, and the replies that it suggests, None for none (the module's 1 to 6)
CASES = [
    ('Please reply:\n\n> Approve updating the vendor hash in `/a/b.json`.\n\nThen I can continue.',
     ('Approve updating the vendor hash in `/a/b.json`.',)),
    ('To make progress now, say: "Build and verify fc90a72b locally on Titan. Don\'t publish or '
     'activate it." I\'ll check it.\n\nIf you want the full rollout instead, send me the commit URL for '
     'an equivalent signed fix.',
     ("Build and verify fc90a72b locally on Titan. Don't publish or activate it.",)),
    ('Reply with "approve push" to continue.', ('approve push',)),
    ('Reply with "approve push" and I\'ll retry.', ('approve push',)),
    ('Say "go ahead" if you want me to run it.', ('go ahead',)),
    ('Just say **go**.', ('go',)),
    ('Reply **yes** to proceed or **no** to stop.', ('yes', 'no')),
    ('Reply `yes` or `no`.', ('yes', 'no')),
    ('Reply "merge" to merge it now, or "hold" to keep it open.', ('merge', 'hold')),
    ('**Reply:** "Approve the edit."', ('Approve the edit.',)),
    ('**Please reply:**\n\n> Approve the edit.', ('Approve the edit.',)),
    ('**To continue, reply:**\n> Approve the edit.', ('Approve the edit.',)),
    ('**Reply with** "Approve the edit" to **continue**.', ('Approve the edit',)),
    ('**Action needed:** reply with "Approve the edit".', ('Approve the edit',)),
    ('NEED: Reply **\u201cApprove the remaining test replacement\u201d** to install the tests.',
     ('Approve the remaining test replacement',)),
    ('To continue, please say: **\u201cI approve the edit to `../g/docs/HANDOFF.md`.\u201d** Then I can '
     'record the results.',
     ('I approve the edit to `../g/docs/HANDOFF.md`.',)),
    ('You can authorize that by saying:\n\n> Proceed with preparing the release. Do not activate it yet.',
     ('Proceed with preparing the release. Do not activate it yet.',)),
    ('**How you can help:** Give the repair priority by saying:\n\n> Give it the next window.\n\n'
     'Otherwise I wait.',
     ('Give it the next window.',)),
    ('**What I need from you now:** send `/goal-resume`, then reply with one of these:\n- **"Approve '
     'all"** (my recommendation): both.\n- **"Switch only"**: the first.\n- **"Not now"**: nothing.',
     ('Approve all', 'Switch only', 'Not now')),
    ('When you\'re ready, send `/goal-resume` with one of these:\n- **"done: A"** or **"done: B"**, '
     'after you look.\n- a question',
     ('done: A', 'done: B')),
    ('Send `/goal-resume`, then **"Approve Drive switch"**. That approves me to:\n- put it there',
     ('Approve Drive switch',)),
    ('To continue, send `/goal-resume` and tell me what you found.', ('/goal-resume',)),
    ("The goal is paused until 12:55. Send `/goal-resume` then and I'll do three things:\n1. **Count**: "
     'one',
     ('/goal-resume',)),
    ('To restart it at the right place, send:\n\n```text\n/goal-resume Continue at #379, the letter. '
     '#378 is closed.\n```',
     ('Continue at #379, the letter. #378 is closed.',)),
    ('type something like **"approve the switch."** and I go on', ('approve the switch.',)),
    ('Reply with one of:\n\n> Use the cached build.\n\nor\n\n> Rebuild from source.',
     ('Use the cached build.', 'Rebuild from source.')),
    ('Reply with "Use the cache." or "Rebuild."', ('Use the cache.', 'Rebuild.')),
    ('Please reply: "Use the cached build." To rebuild instead, just say "rebuild".',
     ('Use the cached build.', 'rebuild')),
    ('Please reply:\n\n> Approve the edit in\n> the separate worktree.',
     ('Approve the edit in the separate worktree.',)),
    ('Please reply:\n\n> Approve the edit in the separate worktree\nand nothing else.',
     ('Approve the edit in the separate worktree and nothing else.',)),
    ('Please reply:\n\n> Approve.\n>\n> And publish.', None),
    ('I need you to reply with: "Approve the push."', ('Approve the push.',)),
    ('\u2192 Reply "go" and I publish.', ('go',)),
    ('\U0001f449 Reply with **approve** to continue.', ('approve',)),
    ('Confirm with "yes, publish" and I will.', ('yes, publish',)),
    ("Reply 'yes' to proceed.", ('yes',)),
    ('You can confirm by replying "publish it".', ('publish it',)),
    ('Once you reply "approved", I will push.', ('approved',)),
    ('Suggested reply: "Approve the push to main."', ('Approve the push to main.',)),
    ('Please reply in this chat with exactly this line:\n```\nApprove the push to main.\n```',
     ('Approve the push to main.',)),
    ('In the shell, type: `agent-deck list --json`', None),
    ('On titan, type: `make switch`', None),
    ('In the titan session, say: "Pull main and rebuild."', None),
    ('Paste this into the new session:\n```text\nDo the thing now\n```', None),
    ('answer with `in_reply_to` set', None),
    ('Send: `GET /healthz HTTP/1.1`', None),
    ('In Emacs, type: `M-x magit-status RET`', None),
    ('They now say "terminal", with the suite clean.', None),
    ('It used to say "Answer at the terminal." It no longer does.', None),
    ('I asked it to send "start" and "done".', None),
    ('docs/HANDOFF.md should say: "Clio read it."', None),
    ('Send me **only the staging directory path**, never the token.', None),
    ('Tell me which you want next:\n- **Router:** supply the access\n- **Vulcan:** tell it', None),
    ('All done. If you want it undone, say: "Revert the hash edit."', None),
    ('If you would rather not wait, say "push now".', None),
    ('Type this in the Pi session:\n\n```\n/smart-router local on\n```', None),
    ('Please reply:\n\n> /goal-clear', None),
    ('Then tell me "done" and which account.', None),
    ('The output should reply with "PASS".', None),
    ('> Please reply: "yes"', None),
    ('```\nPlease reply: "yes"\n```', None),
    ('The commit message says: "Fix the thing."', None),
    ('Reply with one of: "a b", "c d", "e f" or "g h".', None),
    ('- Type: **positive integer** - Default: 3', None),
    ('- Send: "GET /health"', None),
    ('All 412 tests pass. To undo it, say: "Undo the rename."', None),
    ('To roll it back, reply: "Roll it back."', None),
    ('To stop this loop, reply with "stop".', None),
    ('The import will finish by itself. To cancel it, reply: "Cancel the import."', None),
    ('Please reply: "Approve the hash." If you don\'t want it, reply: "Do not update the hash."',
     ('Approve the hash.', 'Do not update the hash.')),
    ('To close the session, type: "exit"', None),
    ('To proceed, reply "exit".', None),
    ('To approve, send this message: "Approve the push."', ('Approve the push.',)),
    ('In the mail to Bob, say: "I can\'t come on Friday."', None),
    ('To approve in this chat, reply "yes".', ('yes',)),
    # a second reply, whatever stands between: his choice, and never the first alone
    ('Reply **"Approve the edit"** to edit `sources/ai.json`, or **"Leave it"** to stop here.',
     ('Approve the edit', 'Leave it')),
    ('Reply **approve** to update `ai.json`, or **hold** to wait.', ('approve', 'hold')),
    ('Reply `approve` to update `ai.json`, or `hold` to wait.', ('approve', 'hold')),
    ('Reply **approve** to deploy v1.2, or "hold" to wait.', ('approve', 'hold')),
    ('Reply "approve" to deploy, "hold" to wait.', ('approve', 'hold')),
    ('Say "approve" (recommended), "skip" or "stop".', ('approve', 'skip', 'stop')),
    ('Please reply "yes" / "no".', ('yes', 'no')),
    ('Say "approve" to do A; "deny" to do B.', ('approve', 'deny')),
    ('Reply "approve" and I push it, "hold" and I wait.', ('approve', 'hold')),
    ('Reply "approve" to deploy. Or "hold" to wait.', ('approve', 'hold')),
    ('Please reply:\n\n> Approve the build.\n\nOr, to hold it:\n\n> Hold it.', ('Approve the build.', 'Hold it.')),
    ('Please reply with one of:\n\n> Approve the first.\n\n> Approve both.', ('Approve the first.', 'Approve both.')),
    ('Please reply with one of:\n\n> Approve the first.\n> Approve both.', None),
    ('Please reply with one of these: "Approve the first."', None),
    ('Please reply with one of:\n\n> Approve the first.\n\nThe other is to wait.', None),
    ('Reply "approve" to deploy. The other keys are "hold", "x".', ('approve',)),
    ('Reply "approve" to update `a.json`, `b c.json` and `flake.nix`.', ('approve',)),
    ('Reply "approve" to deploy, ' + 'and then wait a little ' * 6 + 'or "hold".', ('approve',)),
    # quoted, denied or reported
    ('The recognizer now reads `Please reply: "Approve the edit."` as a poll.', None),
    ('It prints "please reply \'yes\'" and waits.', None),
    ('Don\'t just say "yes"; tell me which of the two stores you want.', None),
    ('I verified it by sending "Approve the edit." to the test session.', None),
    ('The hold is lifted by replying "Approve the push."', ('Approve the push.',)),
    ('I could not push `main`. Please reply: "Approve the push."', ('Approve the push.',)),
    ('I changed the 3" margin. Please reply: "Approve the push."', ('Approve the push.',)),
    ('"main" is ready. To push it, reply "Approve the push."', ('Approve the push.',)),
    # more work offered after a finished job, and work that waits for him
    ('All done. If it would help, reply "yes" and I will also open the upstream PR.', None),
    ('The work is done. If useful, I can also delete the old worktrees: say "go ahead".', None),
    ('Done. If you want it undone: say "undo".', None),
    ('I can also file the upstream PR; just say "go ahead".', None),
    ('Happy to also clean up the old branches, just say "yes".', None),
    ('Optionally, reply "yes" and I file it.', None),
    ('Happy to continue: just say "go ahead".', ('go ahead',)),
    ('I can also see the lock. To continue, reply "go ahead".', ('go ahead',)),
    ('You can say "continue" whenever you want.', ('continue',)),
    # a part of a longer answer, or a blank to fill in
    ('Reply "approve <host>" with the host you want.', None),
    ('Reply with "approve" followed by the hash.', None),
    ('Reply with "approve" plus the hash.', None),
    ('Reply with "Approve option N", where N is your choice.', None),
    ('Reply "Approve the edit to `List<int>`."', ('Approve the edit to `List<int>`.',)),
]


@pytest.mark.parametrize("said, expected", CASES)
def test_each_written_ending_suggests_what_it_should(said, expected):
    assert replies(said) == expected


def test_j264s_request_and_j265s_example_are_one_reply_each():
    assert replies(VENDOR_HASH) == (VENDOR_REPLY,)
    assert replies(J265) == (J265_REPLY,)


@pytest.mark.parametrize("said", [
    "To continue, send: \"/goal-clear\"",
    "Please reply:\n\n> !git push --force",
    "Please reply: \"Approve the \x07push\"",  # what the cleaning of a session's text would change
    "Please reply:\n\n> " + "a" * (REPLY_MOST + 1),
    "Please reply:\n\n> Approve the path C:\\",  # Enter after a backslash breaks the line in Pi, and sends nothing
])
def test_a_reply_that_may_not_be_typed_as_it_stands_makes_the_message_none(said):
    assert replies(said) is None


def test_goal_resume_alone_is_the_reply_and_beside_another_it_goes():
    assert replies("To continue, send `/goal-resume`.") == (RESUME,)
    assert replies("Send `/goal-resume`, then **\"Approve the switch\"**.") == ("Approve the switch",)
    assert replies("Please reply:\n\n```text\n/goal-resume Go on with the letter.\n```") == ("Go on with the letter.",)


def test_only_the_tail_of_a_long_message_and_no_long_line_is_read():
    assert replies("Please reply: \"Approve it.\"\n" + "x\n" * TAIL) is None
    assert replies("x" * (LINE + 1) + "\nPlease reply: \"Approve it.\"") == ("Approve it.",)
    assert replies("Please reply: \"Approve it.\" " + "x" * LINE) is None


def test_a_block_of_code_that_begins_before_the_tail_is_code_still():
    log = "Log:\n```\n" + "a line of the log\n" * 330
    assert replies(log + "```\n\nPlease reply:\n\n> Approve the edit.") == ("Approve the edit.",)
    assert replies(log + "Type \"yes\" to continue\n```\n\nAll done.") is None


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


def goal_event(status="active"):
    """pi-goal-x's continuation event (`readers.goalstate`): the goal goes on by itself."""
    return {"type": "custom_message", "customType": "pi-goal-event", "id": "ev000001", "parentId": None,
            "timestamp": pi.AT, "content": "Continue.", "display": False,
            "details": {"goalId": "g1", "status": status}}


@pytest.mark.parametrize("said, found", [
    # A: more words before the colon that a quote stands under
    ("Send this as a normal chat message, and then run `/goal-resume` again:\n\n> I approve the made-up push",
     ("I approve the made-up push",)),
    # B: a list's `Send:` over an approval in double quotes is no field's label
    ('To continue:\n1. Run `/goal-resume`.\n2. Send: **"Yes, delete the made-up folder"**',
     ("Yes, delete the made-up folder",)),
    ('- Send: "I approve the made-up push."', ("I approve the made-up push.",)),
    ('- Send: "the made-up header"', None), ('- Type: "yes, a string"', None),
    # C: words with no quote at all
    ("Please send this as a separate chat message:\n\nI approve the made-up push from `0a1b2c` to main.",
     ("I approve the made-up push from `0a1b2c` to main.",)),
    ("Please reply: I approve the made-up push.", ("I approve the made-up push.",)),
    ("Please reply here:\nYes, delete\nthe made-up folder.", ("Yes, delete the made-up folder.",)),
    ("Please reply: I approve the push. I then go on.", None), ("Please reply: the name of the folder.", None),
    ("Please send this file:\n\nThe report of the week, in two parts.", None),
    ("Please reply:\n\nI approve the push. It is made up.", None), ("Please reply:\n\n## Approve", None),
    ("Please reply: approve which of the two?", None),
    ("To undo it, reply: I approve the made-up revert.", None),
    # D: the goal's command with an approval after it
    ("Recheck first. Resume with /goal-resume I approve the made-up push. Then recheck.",
     ("I approve the made-up push.",)),
    ("Enter this command:\n\n```text\n/goal-resume I authorize you to go on. Stop at the list.\n```",
     ("I authorize you to go on. Stop at the list.",)),
    ("/goal-resume confirm 0a1b2c", ("confirm 0a1b2c",)),
    ("Then run /goal-resume. I approve nothing.", None), ("Run /goal-resume when the key is there.", None),
    ("Run /goal-resume confirm it", None), ("```sh\necho /goal-resume yes\n```", None),
    ("The help says `/goal-resume approve` is refused.", None), ("> /goal-resume I approve it", None),
    # and every other one beside it, since one missed would let Auto-approve make the choice
    ('1. Send: "Approve the deletion"\n2. Send: "Keep the file"', ("Approve the deletion", "Keep the file")),
    ('1. Send: "Approve the deletion"\n2. Send: keep it', None),
    ("/goal-resume I approve the push\n/goal-resume keep it local", ("I approve the push", "keep it local")),
    ("1. `/goal-resume I approve it`\n2. `/goal-resume keep it local`", ("I approve it", "keep it local")),
    # narration is no reply
    ("Once you run /goal-resume I continue with the push.", None), ("After /goal-resume approve nothing.", None),
    ("After /goal-resume continue with the build.", None),
    ("Run /goal-resume approve or decline is up to you.", None),
    ("When ready, resume with /goal-resume I approve the push. Then go.", ("I approve the push.",)),
    # E: words of his own in code, after the verbs that elsewhere lead to a command
    ("Please type `I approve the made-up push`.", ("I approve the made-up push",)),
    ("Please send `I approve the made-up push` as a chat message.", ("I approve the made-up push",)),
    ("Please type `confirm 0a1b2c 00ff00` in chat.", ("confirm 0a1b2c 00ff00",)),
    ("To continue, type `commit 0a1b2c`.", ("commit 0a1b2c",)),
    ("Send `/goal-resume I approve the made-up push`.", ("I approve the made-up push",)),
    ("Run `/goal-resume I approve the made-up push` to go on.", ("I approve the made-up push",)),
    ("Do not run `/goal-resume I approve it`.", None), ("Type `npm run x`.", None), ("Type `yes | head`.", None),
    ("Type `commit the files`.", None), ("Type `restart nginx`.", None),
    # F: a code with no quote, and one that a line says is missing
    ("Please reply commit 0a1b2c.", ("commit 0a1b2c",)), ("Please type: approve 0a1b2c", ("approve 0a1b2c",)),
    ("The push still needs `confirm 0a1b2c` in chat.", ("confirm 0a1b2c",)),
    ("The push no longer needs `confirm 0a1b2c`.", None), ("If you want it, it needs `confirm 0a1b2c`.", None),
    ("The push of `commit 0a1b2c` went.", None),
    # G: `confirm` over a quote, and a typed reply that is needed
    ('Please confirm explicitly: **"Publish the made-up page"**', ("Publish the made-up page",)),
    ("Please confirm:\n\n> Publish the made-up page.", ("Publish the made-up page.",)),
    ('Please confirm: "main" is the branch?', None), ('- Confirm: "yes, a string"', None),
    ("The suite needs a typed chat reply because it is guarded:\n\n`I approve the made-up suite`",
     ("I approve the made-up suite",)),
    ("The suite needs a typed reply:\n\n`make the suite`", None),
])
def test_the_shapes_of_cc_274_and_what_stands_nearest_to_each(said, found):
    assert replies(said) == found


def test_a_pi_goal_that_goes_on_by_itself_after_the_message_leaves_the_request_standing():
    """CC-274, John's J281; but one for the goal's going on is done with that."""
    asking = said_pi(VENDOR_HASH)
    at_work = pi.judged(pi.header(), asking, goal_event())
    assert at_work.state == "none" and at_work.standing.replies == (VENDOR_REPLY,)
    assert pi.judged(pi.header(), said_pi("Please reply `/goal-resume`."), goal_event()).standing is None
    assert pi.judged(pi.header(), goal_event(), pi.user("Go on."), asking).state == "pending"  # one before it
    assert pi.judged(pi.header(), asking, goal_event("paused")).state == "pending"


def goal_call(text, status="blocked", *more):
    """The assistant's message that says `text` and calls pi-goal-x's `update_goal` (and the calls `more`), and that
    call's result, the goal left `status`."""
    asking = pi.entry({"role": "assistant", "content": [{"type": "text", "text": text}, {
        "type": "toolCall", "id": "g1", "name": "update_goal", "arguments": {"status": status}}, *more],
        "stopReason": "toolUse", "model": "m", "provider": "p"})
    result = pi.entry({"role": "toolResult", "toolCallId": "g1", "toolName": "update_goal", "isError": False,
                       "content": [{"type": "text", "text": "Goal updated."}],
                       "details": {"version": 3, "goal": {"id": "goal1", "status": status}}})
    return asking, result


@pytest.mark.parametrize("status", ["blocked", "paused"])
def test_a_request_beside_the_goals_own_call_that_ended_the_turn_is_read(status):
    asking, result = goal_call(VENDOR_HASH, status)
    reading = pi.judged(pi.header(), pi.user("Go on."), asking, result)
    assert reading.asked == Suggested(REPLY_CALL + asking["id"], zoned_seconds(pi.AT), VENDOR_HASH, (VENDOR_REPLY,),
                                      "pi")
    lines = pi.lines(pi.header(), asking, result, pi.user(VENDOR_REPLY))
    assert goalresume.taken(lines, None, VENDOR_REPLY) is True  # its call's result is none of his


def test_the_system_prompt_that_pi_writes_again_before_the_reply_is_no_message_that_followed():
    # Pi 1.11.0 writes a `message` of role `system`, its `sections`, right before the user's, wherever its system
    # prompt has changed since the last request: in 211 of the turns that began by a message, in a week of hera's records
    asking = said_pi(VENDOR_HASH)
    again = pi.entry({"role": "system", "sections": [{"id": "s1", "text": "The date."}], "timestamp": 1796419011940})
    before, reply = {**pi.user("Go on."), "id": "u0000001"}, pi.user(VENDOR_REPLY)
    lines = pi.lines(pi.header(), before, asking, again, reply)
    assert goalresume.taken(lines, "u0000001", VENDOR_REPLY) is True
    assert goalresume.taken(lines[:4], "u0000001", VENDOR_REPLY) is None  # the reply may still come


def test_a_goal_call_that_left_the_goal_active_or_had_another_beside_it_ends_no_turn():
    assert pi.judged(pi.header(), *goal_call(VENDOR_HASH, "active")).state == "none"
    other = {"type": "toolCall", "id": "c2", "name": "bash", "arguments": {"command": "ls"}}
    asking, result = goal_call(VENDOR_HASH, "blocked", other)
    assert pi.judged(pi.header(), asking, result).state == "none"
    assert pi.judged(pi.header(), asking, hold_ran("c2"), result).state == "none"
    assert pi.judged(pi.header(), *goal_call(VENDOR_HASH), pi.user("Hm.")).state == "none"
    assert pi.judged(pi.header(), *goal_call(VENDOR_HASH), goal_event()).state == "none"


def hold_ran(call_id):
    from tests import test_warden_reading as hold
    return hold.ran(call_id)


def test_a_hold_whose_agent_suggests_its_reply_is_read_as_the_hold_still():
    from tests import test_warden_reading as hold
    entries = [pi.header(), pi.user("Clean the scratch."), hold.calls(hold.call()), hold.held()]
    asking = hold.says("pi-warden held the clean. Please reply:\n\n> I approve running `git clean -fd`.")
    reading = pi.judged(*entries, asking)
    assert reading.asked.call_id.startswith("pi-warden-hold:") and reading.asked.said == asking["message"]["content"][
        0]["text"]  # whose Approve sends the agent's own reply (`shape.wardenhold.approve_text`)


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


@pytest.mark.parametrize("line", [
    claude.prompt("Caveat: the messages below were generated by the user while running local commands.", isMeta=True),
    claude.prompt("<command-name>/model</command-name>\n<command-message>model</command-message>"),
    claude.prompt([{"type": "text", "text": "<local-command-stdout>Set model to opus</local-command-stdout>"}])])
def test_a_line_that_claude_code_writes_under_the_users_name_does_not_end_the_ask(line):
    ended = claude.asst(claude.text(J265), mid="msg_9", stop="end_turn")
    assert claude.judged(claude.prompt(), ended, line).asked.replies == (J265_REPLY,)
    assert claude.judged(claude.prompt(), ended, line, claude.prompt("Wait.")).state == "none"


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


def typed_codex(text):
    """The two lines that Codex writes of a message typed at its composer, as the capture of Codex 0.172.0 has them
    (`fixtures/codex_question.json`, `question/open`): the user's `response_item`, and the `event_msg`
    `item_completed` of its `UserMessage`, their text `text`. Codex 0.179.0 writes the same (CC-234's probe)."""
    said, event = (json.loads(line) for line in codexrecords.captured("question/open")[7:9])
    assert said["payload"]["role"] == "user" and event["payload"]["item"]["type"] == "UserMessage"
    said["payload"]["content"][0]["text"] = event["payload"]["item"]["content"][0]["text"] = text
    return [json.dumps(said).encode(), json.dumps(event).encode()]


def test_a_codex_reply_is_read_after_the_turn_that_asked_for_it(tmp_path):
    lines = [codexrecords.meta(), codexrecords.started("turn-7"), completed(J265), codexrecords.started("turn-8"),
             *typed_codex(J265_REPLY)]
    assert suggestedsend.followed(lines, "codex", "turn-7") == J265_REPLY
    assert suggestedsend.followed(lines[:3], "codex", "turn-7") is None
    path = codexrecords.write(tmp_path, *lines)
    _, kept = codexnative.read_record(path, path.stat())
    assert suggestedsend.followed(kept, "codex", "turn-7") == J265_REPLY  # the lines that the executor reads


def test_a_codex_session_whose_turn_suggests_replies_is_at_its_prompt_and_takes_a_message():
    reading = codexnative.judge([codexrecords.meta(), codexrecords.started("turn-7"), completed(J265)], whole=True)
    assert reading.state == "pending" and not codexnative.mid_call(reading)
    asked = codexnative.judge([codexrecords.meta(), codexrecords.started(), codexrecords.ask()], whole=True)
    assert asked.state == "pending" and codexnative.mid_call(asked)  # a question of its own is still a call


def test_the_text_parts_of_one_pi_message_are_paragraphs_of_their_own():
    two = pi.entry({"role": "assistant", "content": [{"type": "text", "text": "Please reply:\n\n> Approve the edit."},
                                                     {"type": "text", "text": "Then I can continue."}],
                    "stopReason": "stop", "model": "m", "provider": "p"})
    reading = pi.judged(pi.header(), pi.user("Go on."), two)
    assert reading.asked.replies == ("Approve the edit.",)
    assert reading.asked.said == "Please reply:\n\n> Approve the edit.\n\nThen I can continue."
