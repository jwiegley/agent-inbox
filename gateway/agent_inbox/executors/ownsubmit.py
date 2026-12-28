"""The review of a form is the gateway's own to submit (the contracts' C8.18, "The review is the gateway's own";
John's word of 2026-12-03: "I never want to see an Inbox entry whose only button is \"Submit answers\". This should
always be automatically submitted whenever it occurs, so that I don't have to click that in the Inbox.").

A session's own call of several questions is one item, answered a question at a time (`executors.nativeform`), and
its last step, the review, asks one thing: to submit what the steps chose. This module submits it, with no page open,
and is the one that does (CC-269: until then an open page did too): wherever the gateway is about to store such an
item `open`, it stores it `sending` instead, with an answer of its own, and hands that answer to the native executor,
the one path that a device's answer to the same item takes into the session's pane. So the review is never in a run of the stream, never counted and never notified of.

**Which item** (`submit_only`). Exactly this, and nothing near it:

- the item of a session's own call, a `page:` item that names its `native.tool_use_id`, of kind `poll` or `yesno`:
  the one item that the native executor carries. A router card's review has two options, and is not this;
- a form at its review, `form.review` true, in state `open`;
- with one option and no more, enabled, keyed `1` and labelled `Submit answers`, as its shaper alone writes it
  (`shape.piask.shape_form`): the label is the gateway's own fixed word, and it holds a Positron item's too;
- `routine`: a risky or a protected item is his to answer, with his unlock (no review is either as the shaper
  assesses one, since a word of the context protects nothing; the rule stands all the same);
- with no `marks.needs_pane`: the route is open (`route.routed` disables the option and sets the mark while the
  kill switch, the breaker, the session's pause or its host's reach closes it);
- not one that a conductor or a steward asks (`lifecycle.said`): theirs are left as they are, served on their
  own screens and answered there;
- and not one whose own answer came to nothing (CAME_TO_NOTHING): an answer on the item, his or the gateway's,
  whose receipt is `cancelled`, `dropped`, `refused`, `uncertain`, `not_applied`, `unconfirmed` or `undelivered`.
  Such a review is not the gateway's to submit: he took a submit back, or it was not delivered, or a step found
  the dialog at its review and the item was put there with the dialog's own answers (`nativeform`'s `other_step`,
  whose receipt is `refused`), which are not the ones he chose in the Inbox. It is an ordinary question with its
  button, for his eye. So the gateway's own look that finds the review showing other answers is its last: the
  item is put where the dialog is, with the gateway's `refused` answer on it, and is not taken again.

**The answer** (`take`) is the gateway's own act and says so. The item's `answer` is `by` `policy`, the one of
C1.2's values for an answer given on John's standing word, with no device, no via, no path and no hold. A hold is
his three seconds to take a tap back; this is no tap, no device is there to offer the Undo, and each choice that
the review submits had its own hold when he made it. The audit keeps the acceptance as `own-submit`, and the
executor's own `native-answer` records, the `calling` one and its outcome, all under the gateway's pseudo device
(`receipts.GATEWAY_DEVICE`), which is no device of the roster and has no row of `answers`. The switches are asked
as the answer call asks them (`api.writes._check_switches`), so nothing is typed while answers are off. A question of
Pi's question bridge is answered through the bridge (`executors.direct.send`), as a device's tap on its option is,
bound to the item as it was taken (its display digest, which `dispatch` hands on); the recheck there before the
answer is sent asks the write switches alone of the pseudo device, which no device's roster row or request can name
(`Holds.write_refusal`; CC-222, the coordinator's ruling of 2026-12-20 on John's J246).

**Once.** The answer that came to nothing is the first guard against a second try: every try that fails leaves
one on the item. A second guard stands beside it, whatever the item's answer says: what was tried is kept in the
store (`meta.own_submits`: by item id, a hash of the review as it stood and the tries so far), a review that reads
the same is not tried again, and no call is tried more than TRIES_MOST times. How it reads is what it shows him,
its display document (C5.1) and its context, which lists each question's answer; the display digest alone would
not do, since every review of one call has the same ask and the same option. A review that reads otherwise can
only be one that a new answer of his own brought, as where he went back at the terminal and answered the form's
last question in the Inbox again. The hash is of the gateway's own making and names no word.

**Where the delivery fails** the item is an ordinary question, `open` in its run with its button: the gateway's
answer is not kept for another try (C8.21 is for an answer of John's; `native._write`), the receipt on the item says
why, and he answers it as any other. An Enter that is never confirmed is `uncertain`, as his own is.
A task that a stop cuts off is settled by the next start, or the next tick, as any native answer cut off is
(`native.settle_cut_off`): `Not sent` where no key was sent, `uncertain` where one may have been.

**Auto-approve** (C8.22; John's word of 2026-12-03: "a global checkbox labelled 'Auto-approve' which, when checked,
will cause all questions that simply ask for Approval to be automatically approved without presenting them to me";
and his choice of its scope the same evening, "All but protected", which a second box of his widens to the protected,
J247 of 2026-12-20, "Auto-allow even for risky operations"). While the setting is on
(`settings.auto_approve_on`, read from the store at each asking), a second kind of item is the gateway's own to
answer, by everything above: taken in the write that would have stored it `open`, answered `by` `policy` with no
hold, carried by the native executor, tried once, and an ordinary question with its buttons where the delivery
fails. Its acceptance is the audit's APPROVE_OP, and its close says that it was approved by the gateway and when
(`native._moved`, which knows an approval from a submit by the item: a review is a form, and an approval none),
so that the History lists what went through.

**Which question** (`approve_only`). Exactly this, and nothing near it:

- the item of a session's own call, as above, of kind `poll` or `yesno`, in state `open`; never a question read
  from a terminal's screen (a Code Mode session's, C8.20), whose words are what a screen drew and no record's;
  and never a call that Codex asks an approval for (C8.28), whose Yes runs a command outside its sandbox or
  writes files: that one is John's, whatever its labels and its level; and never a tab of pi-goal-x's
  questionnaire nor its task list's confirmation (C8.29), by the head of the call's id: a draft's answers are
  his own, and Confirm replaces the plan of a goal that then goes on by itself;
- a question of Pi's question bridge (`direct`) as any other (John's J246 of 2026-12-20: "Why would the gateway
  refuse direct-bridge questions? It should not."): one that one tap answers carries its options as the item's
  own (CC-222), one of one choice whatever else it allows since CC-226 (J252), so that a pi-ask-user question of
  two that also takes his typed words is taken by its labels as any other, and the rest of this rule reads them.
  But never one that pi-goal-x's tools ask through the bridge,
  its draft, its questionnaire or its task list's confirmation (C8.29, by the specification's owner: BRIDGE_TAKEN
  names the two owners whose questions are taken, pi-ask-user's and pi-warden's), whatever their labels; except,
  since CC-226, its two confirmations (John's J254 of 2026-12-21: "Auto-accept should always accept "Confirm" and
  "Enabled" for these types of questions"), which C8.29 kept his until then: a goal draft (`propose_goal_draft`)
  whose Completion auditor the gateway answers Enabled itself (`questionbridge.own_answers`) and whose question
  offers an option titled exactly `Confirm`, taken by that option, its auditor Enabled with it; and since CC-233
  (John's J263 of 2026-12-21: "With Auto-approve on, the gateway answers "Confirm task list" itself and you never
  see the question, like goal drafts") a task list's confirmation (`set_goal_tasks`) in the one shape that
  pi-goal-x asks it, whole: no heading, one question titled `Review task list` of the options `Confirm task list`
  and `Keep current tasks`, in that order and with no description, taking nothing beyond one choice, taken by
  `Confirm task list` (CONFIRMS, `_confirms`).
  Each by those exact titles and by no label's first word, at its level as any question is, and else shown as it
  comes. The questionnaire, which asks of the goal's content, is never taken;
- no form: a call of one question. A step of a call of several is his, and its review is a submit, above;
- with exactly two options, both enabled, keyed `1` and `2` as the shaper keys them; and not one whose box
  stands at its editor of a typed answer (`options_via`; CC-196), where an option is no selection: a tap there
  is typed as words, and only a tap of John's own is;
- of which exactly one approves and the other declines, in either order: each by its label's first word or
  words, whatever their case (APPROVING, DECLINING), ended there (`Approved` and `Okay` begin with no word of
  either list). Two that approve, two that decline, a label that begins with neither list: never. The answer is
  the approving option's key. To authorize is to approve here (John's J193 of 2026-12-08: "auto-answer not just
  questions of 'approve or not' but also those that ask 'authorize or not'"): `Authorize` and `Authorise` begin
  an approving label as `Approve` does, `Authorized` and `Authorization` as little as `Approved` does, and the
  feature keeps its one name, its setting, its audit's word and its closing line. And four words more decline or
  put off (his J194 of the same day, "All four (Recommended)"): `Refuse`, `Not now`, `Stay` and `Later` begin a
  declining label as `Reject` and `Not yet` do, `Refused`, `Staying` and `Laterally` as little as `Nothing` does;
- `routine` or `risky`, by name; `protected` too, but only while Auto-approve's second box is on as well (John's
  J247 of 2026-12-20, "Auto-allow even for risky operations"; `settings.auto_approve_protected_on`): every protected
  question of this shape then, a push's and pi-warden's among them; and never a level that this build does not know;
- with no `marks.needs_pane`, and not a conductor's or a steward's, as above;
- and untouched: with no answer on it, his or the gateway's, however that answer ended, and not one that came
  back after he marked it read (`marks.returned`) or that its steward says is still open (`marks.still_open`).
  A question that he answered, held, took back or put off has had his eye, and is his.

One question read from a terminal's screen is taken all the same, by all of the above but the option lists
(CC-231): pi-goal-x's proposal of a goal draft that a script's call opened (`readers.selectscreen`), by its row
titled exactly `Confirm` (John's J254 of 2026-12-21: "Auto-accept should always accept "Confirm" and "Enabled" for
these types of questions", as CC-226 takes the bridge's), whose executor turns the auditor on before the row
(`executors.nativeselect`). No other dialog read so is taken, whatever its labels, and one whose titles are not
exact is shown as it comes (`shape.selectdialog.confirms`).

And pi-goal-x's own dialog of a goal draft (C8.23), by the same word of J254 (CC-260), by all of the above but the
option lists: by its three rows exactly as the dialog has them, its Confirm (`shape.goaldraft.confirms`), whose
executor turns on first an auditor that the dialog says is off (`executors.nativegoal`). Its words are the record's,
and one whose words or whose auditor the item cannot tell whole is his. One draft is tried once: the answer that came
to nothing stands on its item, though that comes to read otherwise, or closes and comes back.

And the poll of a message's suggested replies (CC-234; John's J264 of 2026-12-22: "if I have auto-approve turned
on, it will get auto-approved as well"; J265), by all of the above but the option lists: its one reply's option
(`shape.suggestedask.only_reply`), where the message offers exactly one reply, `Stay blocked` after it, and that
reply approves or only tells the agent to go on (John's J267 of 2026-12-22: "Also replies that only tell the agent
to go on, such as continue, resume or retry"): it begins, past a `Yes,` or an `I`, with approve, authorize,
authorise, allow, permit, proceed, go ahead, yes, continue, resume, retry, restart, go on, keep going or
`/goal-resume`, or is `go`; never `done`, `applied` or `switch`, which say that he did or chose something. It is
taken at the item's own level, which the replies and the agent's message grade, a protected one under the second box
alone. And two more of its own, which `take` asks (`_suggested_now`): the message is at most FRESH_S old when the
gateway takes it, and the reply is not the one that Auto-approve last sent into that session, unless he himself
answered or wrote there since. Two replies or three are his choice, and his own words are never automatic. A
`/goal-resume` waits for its message to be old enough before it goes (`_settled`).

And the hold of a call that pi-warden releases by a code alone (CC-274), under the second box as every hold, with one
more rule of its own (`_codes_unsent`): Auto-approve sends a code into a session at most once until he himself acts
there, an answer or words of his as for a suggested reply above. A hold under a code that it sent already is his, with
its buttons and the line that says that it was held again. Approve's message may have the codes of the same call's other
gates besides (`HeldCall.earlier`): these hold nothing back, and each counts as sent. A goal's checkpoint begins a
turn of its own right after most holds, so the answer first waits for the session's prompt, HOLD_WAIT_S at the most
(`_settled`; CC-279).

The labels are read here and nowhere kept: no record, no log line and no error of this module names a word of
one, a Positron item's or any other's. The option lists are short on purpose. A question of two that this rule
does not know is asked of John as it always was, and that is the safe side to err on: the rule approves nothing
that it cannot name.

**Off at once.** `take` reads the setting, and `_carry` reads it once more before it hands the answer to the
executor: an approval taken while the setting was on, whose task begins after it was turned off, is `Not sent`
and its item an ordinary question; and so is a protected one whose second box was turned off meanwhile (`approving`).
An answer to a question of Pi's question bridge is asked the settings once more by the bridge's executor, at the last
moment before its attempt is reserved, with no wait between (`executors.direct.send`; CC-222's second round): the
bridge's executor awaits the session's record and the owner's description first, and a box turned off meanwhile
leaves the answer `Not sent` there. The executors of a goal draft's dialog and of a script's ask them once more too,
under the session's lock, before the first key (CC-260). Any other answer already with the executor goes on to its end.
"""
import asyncio
import copy
import json
import re
import sqlite3

from agent_inbox import questionbridge, settings
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.canonical import canonical_json, sha256_hex
from agent_inbox.clock import parse_ts, ts
from agent_inbox.context import Context
from agent_inbox.executors import conductor, goalresume, native, wardensteer
from agent_inbox.ids import new_uuid
from agent_inbox.lifecycle import said, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import SELECT_MANY, broker_owned, display_digest, display_doc
from agent_inbox.readers import claudenative, codexnative, goaldialogs
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP, WardenHeld
from agent_inbox.receipts import GATEWAY_DEVICE, OWN_BY, as_write, holds_answer, new_receipt
from agent_inbox.shape import goaldraft, selectdialog, suggestedask, wardenhold
from agent_inbox.store import get_item, meta_get, meta_set, session_flags, txn
from agent_inbox.suggested import RESUME, SEND_OP as SUGGESTED_OP
from agent_inbox.vocab import RECEIPTS, SUBMIT_ANSWERS, GatewayError, line

AUDIT_OP = "own-submit"  # the audit's record of a review that the gateway took to submit by itself
TRIED = "own_submits"  # meta's key: by item id, `{"reading": <the review's hash>, "tries": <n>}`, oldest first
TRIED_MOST = 200  # and no more of them than this: the oldest are dropped
TRIES_MOST = 3  # the tries of one call at the most, however often its review comes to read otherwise
_KINDS = ("poll", "yesno")
# C1.2's receipt states of an answer that came to nothing: a review that carries one is left for John.
CAME_TO_NOTHING = ("cancelled", "dropped", "refused", "uncertain", "not_applied", "unconfirmed", "undelivered")
_SUBMIT_KEY = "1"  # the review's one option, as its shaper keys it

APPROVE_OP = "auto-approve"  # the audit's record of a question that the gateway took to approve by itself (C8.22)
# The words that a label begins with where its option approves, and where it declines or puts off (C8.22): each
# read at the label's start, whatever its case, and ended there. The second holds `shape.cards`' `_REFUSING`.
# The words a label begins with. `ready`, `run` and `prepare`, and `do not` with its two short forms, are John's of
# 2026-12-06 (J178): he chose them from a tally of the first words of the two-option questions that the lists had
# left out since he turned Auto-approve on ("Ready / Defer", "Prepare / Wait", "Run / Stop", "Run / Pause",
# "Allow / Do not"). `authorize` and `authorise` are his of 2026-12-08 (J193; CC-173): "Expand the auto-approve logic
# so that it auto-answer not just questions of 'approve or not' but also those that ask 'authorize or not'. So it
# would be both auto-approve (and this kept as the name of the feature) and auto-authorize." DECLINING gained nothing
# by it: "Do not authorize", "Don't authorize", "Deny", "Decline", "Hold" and "Not yet" begin with words that it had.
# `refuse`, `not now`, `stay` and `later` are his of the same day (J194; CC-175): asked by a question box which
# declining words the rule should gain, of the four that CC-173 had noted as plainly refusing or putting off and
# not in the list ("Authorize / Stay" was a real question that it left to him), he answered "All four (Recommended)".
# A question is still taken only where its other option begins with a word of the other list.
APPROVING = ("approve", "yes", "proceed", "allow", "go ahead", "confirm", "continue", "ok", "accept", "ready", "run",
             "prepare", "authorize", "authorise")
DECLINING = ("no", "deny", "reject", "cancel", "hold", "wait", "not yet", "decline", "stop", "skip", "abort",
             "defer", "pause", "do not", "don't", "don\u2019t", "refuse", "not now", "stay", "later")
_LEVELS = ("routine", "risky")  # the levels approved, by name: `protected` is not, nor one this build does not know
PROTECTED = "protected"  # and the level that Auto-approve's second box adds while it is on (J247; CC-222)
_APPROVE_KEYS = ("1", "2")  # the two options, as the shapers key them
# The owners of Pi's question bridge (questionbridge.OWNERS) whose questions Auto-approve may take: pi-ask-user's and
# pi-warden's. pi-goal-x's three, `propose_goal_draft`, `goal_questionnaire` and `set_goal_tasks`, are John's through
# the bridge as their dialogs are at the terminal (C8.29; CC-222), and an owner this build does not know is no one's.
BRIDGE_TAKEN = ("ask_user", "warden")
# But pi-goal-x's two confirmations through the bridge: its goal draft's, whose Completion auditor the gateway answers
# Enabled itself, by its option titled exactly CONFIRM (CC-226; John's J254); and its task list's, in the one shape
# that pi-goal-x asks it (extensions/question-owners.js of its build 0.37.1), whole: the members TASKS_SPEC of its
# specification and so no heading, its question TASKS_ASK, and its options TASKS exactly, each its title alone, by the
# first (CC-233; John's J263). Never its questionnaire.
CONFIRMS = ("propose_goal_draft", "set_goal_tasks")
CONFIRM = "Confirm"
TASKS_SPEC = frozenset({"owner", "review", "questions"})
TASKS_ASK = "Review task list"
TASKS = ("Confirm task list", "Keep current tasks")
# The states of an answer or a message of his (`_suggested_now`): those of one that came to nothing, and those of one
# that is still on its way
_NOTHING = ("cancelled", "dropped", "refused", "undelivered", "held_unsent", "session_stopped")
_ON_ITS_WAY = ("in_hold", "held", "sending", "retrying")
_HIS = ("SELECT 1 FROM answers AS a JOIN items AS i ON i.id = a.target WHERE i.session_id = ? AND a.device_id != ? "
        "AND a.op IN ('answer', 'reply', 'message', 'resend', 'chat') "
        "AND a.state NOT IN (SELECT value FROM json_each(?)) AND ")
_CODE = re.compile(r"\b[0-9a-f]{6}\b")  # a code of pi-warden's in a message that Approve sent (`_codes_unsent`)
FRESH_S = 3600.0  # the age of a message at the most when Auto-approve takes its suggested reply (CC-234)
LOOK_S = 2.0  # how often a pane is looked at while a turn's last hooks run (`native.HOOKS_S`; CC-235)
# How long at the most a hold's answer waits for the session's prompt (CC-279). pi-goal-x begins turns of its own after
# a hold, seen up to a minute long with a second between them, until its goal is blocked: 98 s in the first one measured.
HOLD_WAIT_S = 300.0


def _begins(words: tuple[str, ...]) -> re.Pattern[str]:
    """What matches a label that begins with one of `words`, whatever its case, the word ended there."""
    return re.compile(r"(?:%s)\b" % "|".join(r"\s+".join(map(re.escape, word.split())) for word in words),
                      re.IGNORECASE)


_APPROVES, _DECLINES = _begins(APPROVING), _begins(DECLINING)


def submit_only(item: dict) -> str | None:
    """The key of the one option of `item` that submits its form, where `item` is a review that the gateway
    submits by itself (the module's "Which item"); None for any other item."""
    if not item["id"].startswith("page:") or (item.get("native") or {}).get("tool_use_id") is None:
        return None
    if item["kind"] not in _KINDS or item["state"] != "open":
        return None
    form = item["form"]
    if form is None or form.get("review") is not True:
        return None
    if said(item) or item["risk"]["level"] != "routine" or item["marks"]["needs_pane"] is not None:
        return None
    options = item["options"] or []
    if len(options) != 1:
        return None
    only = options[0]
    if only["enabled"] is not True or only["key"] != _SUBMIT_KEY or only["label"] != SUBMIT_ANSWERS:
        return None
    answer = item["answer"]
    if answer is not None and answer["receipt"]["state"] in CAME_TO_NOTHING:
        return None
    return only["key"]


def _confirms(spec: dict) -> tuple[str, str] | None:
    """The key and the title of the option by which Auto-approve takes pi-goal-x's confirmation `spec` (the module's
    "Which question"), one tap answering it (`questionbridge.one_tap`): of a goal draft whose Completion auditor the
    gateway answers Enabled itself (`questionbridge.own_answers`), its one option titled exactly CONFIRM (J254); of
    a task list's confirmation in its one shape, whole, its specification of the members TASKS_SPEC and no other,
    a heading among them, its question titled TASKS_ASK, its options TASKS exactly and in their order with no
    description, and nothing taken beyond one choice, the first, `Confirm task list` (J263). None for any other
    specification, and for one out of its form: such a question is shown as it comes."""
    try:
        if spec["owner"] not in CONFIRMS or not questionbridge.one_tap(spec):
            return None
        if spec["owner"] == "set_goal_tasks":  # its one shape, whole, by every title of it (J263; CC-233)
            (asked,) = spec["questions"]
            if (set(spec) != TASKS_SPEC or asked["question"] != TASKS_ASK
                    or asked["options"] != [{"title": title} for title in TASKS]
                    or any(asked[flag] for flag in questionbridge.FLAGS)):
                return None
            return "1", TASKS[0]
        if not questionbridge.own_answers(spec):
            return None  # Enabled for its auditor is the gateway's only by those exact titles
        options = questionbridge.shown(spec)[0]["options"]
        keys = [str(number) for number, one in enumerate(options, 1) if one["title"] == CONFIRM]
    except (KeyError, TypeError, IndexError, AttributeError, ValueError):
        return None
    return (keys[0], CONFIRM) if len(keys) == 1 else None


def approve_only(item: dict, *, protected: bool = False) -> str | None:
    """The key of the option of `item` that approves, where `item` is a question that Auto-approve answers (the
    module's "Which question"); None for any other item. It says nothing of the settings, which `take` asks
    (`approving`); `protected` says whether a protected question is named too, as the second box allows."""
    call_id = (item.get("native") or {}).get("tool_use_id")
    if not item["id"].startswith("page:") or not isinstance(call_id, str) or not call_id:
        return None
    if claudenative.SCREEN_MARK in call_id:
        return None
    if item.get("select") == SELECT_MANY:  # a question that takes several options is John's to check (CC-179)
        return None
    if item.get("options_via") is not None:  # its box stands at its editor: only a tap of John's is typed (CC-196)
        return None
    if call_id.startswith(codexnative.APPROVAL_CALL):  # Codex's approval of a command or a patch: John's (C8.28)
        return None
    if call_id.startswith((goaldialogs.QUEST_CALL, *goaldialogs.TASKS_CALLS)):  # pi-goal-x's dialogs: John's (C8.29)
        return None
    direct, confirm = item.get("direct"), None
    if direct is not None:
        if not (isinstance(direct, dict) and isinstance(direct.get("spec"), dict)):
            return None
        if direct["spec"].get("owner") in CONFIRMS:  # pi-goal-x's confirmations, by their exact titles (J254, J263)
            confirm = _confirms(direct["spec"])
            if confirm is None:
                return None
        elif direct["spec"].get("owner") not in BRIDGE_TAKEN:
            return None  # and pi-goal-x's questionnaire through the bridge, which is his as its dialog is (C8.29)
    if item["kind"] not in _KINDS or item["state"] != "open" or item["form"] is not None:
        return None
    if said(item) or item["risk"]["level"] not in ((*_LEVELS, PROTECTED) if protected else _LEVELS):
        return None
    marks = item["marks"]
    if marks["needs_pane"] is not None or marks["returned"] or marks["still_open"] or item["answer"] is not None:
        return None
    if selectdialog.is_select(item):  # a script's select dialog, read from its screen (CC-231): J254's Confirm alone
        return selectdialog.confirms(item)
    if direct is None and goaldraft.is_goal(item):  # pi-goal-x's own dialog of a goal draft (CC-260): Confirm alone
        return goaldraft.confirms(item)
    if suggestedask.is_suggested(item):  # a message's suggested replies (CC-234): its one reply alone, never his words
        return suggestedask.only_reply(item)
    options = item["options"] or []
    if direct is not None and questionbridge.one_tap(direct["spec"]):  # not the words for the chat after them (CC-274)
        options = options[:len(questionbridge.shown(direct["spec"])[0]["options"])]
    if confirm is not None:  # the item's options are the shown question's, as the shaper keys them (J254, J263)
        key, title = confirm
        chosen = [one for one in options if one["key"] == key]
        if len(chosen) != 1 or chosen[0]["enabled"] is not True or chosen[0]["label"] != title:
            return None
        return key
    if len(options) != 2 or tuple(one["key"] for one in options) != _APPROVE_KEYS:
        return None
    if not all(one["enabled"] is True and isinstance(one["label"], str) for one in options):
        return None
    approving = [one for one in options if _APPROVES.match(one["label"])]
    declining = [one for one in options if _DECLINES.match(one["label"])]
    if len(approving) != 1 or len(declining) != 1 or approving[0] is declining[0]:
        return None
    return approving[0]["key"]


def approving(db: sqlite3.Connection, item: dict) -> bool:
    """Whether Auto-approve takes `item` now, a question that `approve_only` names at its level, by the settings as
    the store holds them: a routine or a risky one while Auto-approve is on, and a protected one while its second
    box is on as well (J247; `settings.auto_approve_protected_on`, which asks both). Asked by `take`, by `_carry`
    and, for a question of Pi's question bridge, by the bridge's executor at its last check (`executors.direct`).
    Never while its session is flagged, by the store's own entry and not the item's stamp, which `take` runs before
    (J272, CC-248)."""
    if (item.get("asker") or {}).get("session_id") in session_flags(db):
        return False
    if item["risk"]["level"] in _LEVELS:
        return settings.auto_approve_on(db)
    return settings.auto_approve_protected_on(db)


def _tried(db: sqlite3.Connection) -> dict[str, dict]:
    """What the store keeps of the reviews tried, by item id, oldest first; none where the value is out of its
    form, which costs one try more of a review that stands."""
    try:
        kept = json.loads(meta_get(db, TRIED) or "{}")
    except ValueError:
        return {}
    if not isinstance(kept, dict) or not all(
            isinstance(one, dict) and isinstance(one.get("reading"), str) and type(one.get("tries")) is int
            for one in kept.values()):
        return {}
    return kept


def _reading(item: dict) -> str:
    """How the review `item` reads, as one hash (the module's "Once"): of its display document and its context."""
    return sha256_hex(canonical_json({"display": display_doc(item), "context": item["context"]}))


def _acted(db: sqlite3.Connection, session_id: str, since: float) -> bool:
    """Whether John acted in the session after `since`: an answer or words of any device's that had their effect; Stay
    blocked is none (J267)."""
    return db.execute(_HIS + "a.created_at > ? AND json_extract(a.receipt, '$.code') IS NOT 'stayed' LIMIT 1",
                      (session_id, GATEWAY_DEVICE, json.dumps(_NOTHING), since)).fetchone() is not None


def _codes_unsent(ctx: Context, item: dict) -> bool:
    """Whether Auto-approve has sent none of the codes under which the calls of `item`, a hold of pi-warden's, are held
    now, since John last acted in the session (the module's "Which question"). Where the session's reading does not
    have the hold, every code that Approve would send is taken for one of these."""
    session_id = item["asker"]["session_id"]
    reading, _ = ctx.pinative.readings().get(session_id, (None, 0.0)) if ctx.pinative is not None else (None, 0.0)
    asked = next((one for one in (getattr(reading, "asked", None), getattr(reading, "standing", None))
                  if isinstance(one, WardenHeld) and one.call_id == item["native"]["tool_use_id"]), None)
    codes = set(_CODE.findall(wardenhold.sent_by(item["options"][0]["description"]) or "")) if asked is None \
        else {call.ticket for call in asked.calls if call.ticket is not None}
    sent = ctx.db.execute("SELECT prompt, created_at FROM conductor_sends WHERE session_id = ? AND op = ? AND "
                          "device_id = ? AND state != 'refused'", (session_id, WARDEN_OP, GATEWAY_DEVICE)).fetchall()
    return not any(codes & set(_CODE.findall(one["prompt"])) and not _acted(ctx.db, session_id, one["created_at"])
                   for one in sent)


def _suggested_now(ctx: Context, item: dict, now: float) -> bool:
    """Whether Auto-approve takes `item` now, where it is a message's suggested replies that `approve_only` names (the
    module's "Which question"): the message no older than FRESH_S; nothing of his written into the session since it, an
    answer or words of any device's, unless it came to nothing, and nothing of his on its way there, in the session's
    own queue too (`conductor.words_wait`): he goes first, whether or not the record shows his words yet; and its
    reply not the one that Auto-approve last sent into that session, by the session's newest send of SUGGESTED_OP
    that typed: a `/goal-resume` among them only where it was its item's own reply, not where it followed another
    (`executors.goalresume`). An act of his in the session between the two, an answer or words that had their effect,
    lets the same text go again; Stay blocked, which refuses it, does not."""
    db, since, session_id = ctx.db, parse_ts(item["since"]), item["asker"]["session_id"]
    reading, _ = ctx.pinative.readings().get(session_id, (None, 0.0)) if ctx.pinative is not None else (None, 0.0)
    if reading is not None and reading.standing is not None:
        return False  # a turn runs, into which nothing goes, and its answer has one try: at the prompt (CC-274)
    if now - since > FRESH_S or conductor.words_wait(db, session_id) or db.execute(
            _HIS + "(a.created_at > ? OR a.state IN (SELECT value FROM json_each(?))) LIMIT 1",
            (session_id, GATEWAY_DEVICE, json.dumps(_NOTHING), since, json.dumps(_ON_ITS_WAY))).fetchone():
        return False
    last = db.execute(
        "SELECT s.prompt, s.created_at FROM conductor_sends AS s LEFT JOIN items AS i ON i.id = s.item_id "
        "WHERE s.session_id = ? AND s.op = ? AND s.device_id = ? AND s.state != 'refused' AND (s.prompt != ? OR "
        "(json_extract(i.data, '$.options[0].label') = ? AND json_extract(i.data, '$.answer.by') = ?)) "
        "ORDER BY s.created_at DESC, s.rowid DESC LIMIT 1",
        (session_id, SUGGESTED_OP, GATEWAY_DEVICE, RESUME, suggestedask.SEND + RESUME, OWN_BY)).fetchone()
    if last is None or last["prompt"] != suggestedask.reply_of(item, suggestedask.only_reply(item)):
        return True
    return _acted(db, session_id, last["created_at"])


async def _settled(ctx: Context, item_id: str, answer_id: str) -> None:
    """Wait until the message of a taken `/goal-resume` is `goalresume.SETTLE_S` old, and then, `native.HOOKS_S` at the
    most, while Pi's own editor says that its turn's last hooks run: before that Pi loses the command and its
    executor sends nothing, and the gateway's own answer has one try, which would come to nothing. And HOLD_WAIT_S at
    the most while a hold of pi-warden's keeps its answer waiting, its turn just over or another begun by itself
    (`wardensteer.waits`; CC-279): the answer stays this process's all that while (`native._SENDING`)."""
    item = get_item(ctx.db, item_id)
    if item is not None and wardenhold.is_hold(item):
        session = ctx.catalog.session(item["asker"]["session_id"])
        far = session is not None and session.host != native.HERA
        destination = ctx.catalog.destination(session.host) if far else None
        for _ in range(0 if session is None or (far and destination is None) else int(HOLD_WAIT_S / LOOK_S)):
            native._SENDING[(GATEWAY_DEVICE, answer_id)] = ctx.clock.monotonic()
            if not wardensteer.waits(ctx, item, session, (await native.read_now(ctx, session, destination))[0]):
                break
            await asyncio.sleep(LOOK_S)
        return
    if item is not None and suggestedask.is_suggested(item) and suggestedask.reply_of(item, "1") == RESUME:
        left = goalresume.SETTLE_S - (ctx.clock.now() - parse_ts(item["since"]))
        if left > 0:
            await asyncio.sleep(min(left, goalresume.SETTLE_S) + 0.1)
        session = ctx.catalog.session(item["asker"]["session_id"])
        terminal = None if session is None else conductor._pi_terminal(ctx, session)
        for _ in range(0 if terminal is None else int(native.HOOKS_S / LOOK_S)):
            editor = native.pi_composer(await terminal.look())
            if editor is None or not editor.working:
                break
            await asyncio.sleep(LOOK_S)


def _writable(ctx: Context, item: dict, now: float) -> bool:
    """Whether the answer call would take an answer to `item` now, by its switches (12.7's check 3): the kill
    switch, the breaker, the session's pause and its host's reach."""
    from agent_inbox.api import writes  # the answer call's own check; its module reads the executors
    try:
        writes._check_switches(ctx, item["id"], item, now)
    except GatewayError as refusal:
        log_event("ownsubmit.paused", target=item["id"], code=refusal.code)
        return False
    return True


def take(ctx: Context, item: dict, now: float) -> dict | None:
    """`item`, as it is about to be stored, taken by the gateway to answer by itself, as a copy: `sending`, out of
    the stream, with the gateway's own answer (the module's "The answer"); None for an item that is neither a
    review that the gateway submits (`submit_only`) nor, while Auto-approve is on, a question that it approves
    (`approve_only`), for one that was tried already as it reads or TRIES_MOST times ("Once"), while the
    switches refuse an answer to it, and where no event loop runs to carry the answer.

    In the caller's transaction, with the write of the item that it returns: the try is kept and the acceptance
    recorded here, AUDIT_OP for a review and APPROVE_OP for an approval, so that they stand or fall with that
    write. The caller then hands the stored item to `dispatch`, once its transaction is over. A question of Pi's
    question bridge is taken by the same rule as any other (CC-222; John's J246): until then none was. Nothing is
    taken in a flagged session, a review neither (J272, CC-248)."""
    if (item.get("asker") or {}).get("session_id") in session_flags(ctx.db):
        return None
    key, op = submit_only(item), AUDIT_OP
    if key is None:
        key, op = approve_only(item, protected=True), APPROVE_OP
        if key is None or not approving(ctx.db, item):
            return None
        if suggestedask.is_suggested(item) and not _suggested_now(ctx, item, now):
            return None
        if wardenhold.is_hold(item) and not _codes_unsent(ctx, item):
            return None
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return None
    db, item_id = ctx.db, item["id"]
    out = copy.deepcopy(item)
    reading = _reading(out)
    tried = _tried(db)
    before = tried.pop(item_id, None)
    tries = 1 if before is None else before["tries"] + 1
    if before is not None and (before["reading"] == reading or before["tries"] >= TRIES_MOST):
        return None
    if not _writable(ctx, item, now):
        return None
    answer_id, given_at = new_uuid(), ts(now)
    receipt = new_receipt("sending", None, line(RECEIPTS[("sending", None)], ctx.cfg.tz, key=key), now)
    out.update(state="sending", reason=None, answer={
        "answer_id": answer_id, "by": OWN_BY, "device_id": None, "via": None, "path": None, "choice": key,
        "choices": None, "condition": None, "text": None, "given_at": given_at, "hold_id": None, "due_at": None,
        "receipt": receipt,
        "decision": None})
    out["stream"] = stream_of(out)
    tried[item_id] = {"reading": reading, "tries": tries}
    with txn(db):
        meta_set(db, TRIED, json.dumps(dict(list(tried.items())[-TRIED_MOST:]), separators=(",", ":")))
        append_audit(db, audit_body(op, now, device_id=GATEWAY_DEVICE, answer_id=answer_id, target=item_id,
                                    verdict="accepted", display_digest=display_digest(out), tries=tries), now)
    log_event("ownsubmit.taken", target=item_id, answer=answer_id, tries=tries, op=op)
    return out


def dispatch(ctx: Context, item: dict) -> None:
    """Hand the answer of `item`, a review as `take` returned it and the caller stored it, to a task of its own,
    which the context keeps until it ends, as it keeps the task of an answer accepted from a notification
    (`Context.ha_tasks`): a stop waits for it with the loops. From this moment the answer is this process's
    (`native._SENDING`), so that the tick's settle of answers cut off, which may come before the task has begun,
    passes over it. An answer to a question of Pi's question bridge carries the item's display digest, to which
    the bridge binds it (`executors.direct.send`; CC-222): the item as the gateway took it."""
    write = as_write(item["answer"])
    if broker_owned(item):
        write = {**write, "display_digest": item["display_digest"]}
    answer_id = write["answer_id"]
    native._SENDING[(GATEWAY_DEVICE, answer_id)] = ctx.clock.monotonic()
    task = ctx.drain.carry(_carry(ctx, item["id"], write))
    ctx.ha_tasks[answer_id] = task
    task.add_done_callback(lambda ended: ctx.ha_tasks.pop(answer_id, None))


async def _carry(ctx: Context, item_id: str, write: dict) -> None:
    """The task of one answer of the gateway's own: `write`, carried to the session's dialog by the native
    executor, which writes the outcome (`native.send_native_answer`), while the item still holds it in `sending`.
    A failure of the executor's is logged by its error's class alone, and what it left is settled at once from the
    audit, as a start settles a native answer cut off (`native.settle_cut_off`). A task that a stop cancels settles
    nothing: the next start does."""
    answer_id = write["answer_id"]
    try:
        await _settled(ctx, item_id, answer_id)
        item = get_item(ctx.db, item_id)
        if item is None or item["state"] != "sending" or not holds_answer(item, GATEWAY_DEVICE, answer_id):
            log_event("ownsubmit.not_sent", target=item_id, answer=answer_id)
            return
        if item["form"] is None and not approving(ctx.db, item):  # turned off since it was taken, either box
            log_event("ownsubmit.switched_off", target=item_id, answer=answer_id)
            native._write(ctx, item_id, write, native._NOT_SENT, ctx.clock.now(), why="unbegun")
            return
        await native.send_native_answer(ctx, item, write)
    except Exception as error:
        log_event("ownsubmit.failed", target=item_id, answer=answer_id, error=type(error).__name__.lower())
        native._SENDING.pop((GATEWAY_DEVICE, answer_id), None)
        try:
            left = get_item(ctx.db, item_id)
            if left is not None:
                native.settle_cut_off(ctx, left, ctx.clock.now())
        except Exception as again:
            log_event("ownsubmit.settle_failed", target=item_id, answer=answer_id, error=type(again).__name__.lower())
    finally:
        native._SENDING.pop((GATEWAY_DEVICE, answer_id), None)
        ctx.bus.notify()
