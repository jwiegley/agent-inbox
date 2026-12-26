"""The direct route, which the wire names `conductor` after the conductors it first served (design §7.4 step 6, §7.5,
§7.7, §7.8, §12.8; contracts C2.2, C3.3, C3.4, C8.3, C8.6, C11.4; the coordinator's ruling 1 of phase 2A): John's chat
messages to any session that the catalog lists, hera's and the remotes', that the director has not bound to a
discussion, and in a session that it has bound his reply under a message that the director does not hold (C3.4,
CC-75; John's decision of 2026-11-15), the lines of the steward's own grammar that the app's steward calls type
(`<q-id> more`, `<q-id> drop`,
`digest`, `D-<n> undo`; C8.6), and the label of the option that John chose of a declared poll, which
`executors.declared` types (C8.12), each sent into the session by agent-deck,
`session send --json --no-tag --message-file - --no-wait --require-input-prompt`, and the reply that the session's
transcript gives each, matched into the session's chat.

`send` makes a send once, under the session's lock, which every executor shares, so that a session takes one send at a
time (§7.4 step 6, §12.2 item 5). Its row of `conductor_sends` is written first, `sending`, with the hold and the device
of the write that it carries, before anything is awaited. Then, under the lock, in this order: the session is read again
in the catalog, which must list it, neither deleted nor in error, on the host that the chat or the call was accepted
for, and, for a conductor's or a steward's, as hera's own row, whose own `conductor_name` still names that conductor, so
that a remote that lists a row under a hera session's id takes no send (`session_changed`, nothing sent; the
whole-branch review's F7), and a session still its own but stopped takes none either (`session_stopped`,
`_still_its`); the caller's own check of that row, where it gave one (`send`'s `before`), is awaited, a check that
reads the session and so cannot be made in a transaction, as a declared poll's reading of the response that asked
(C8.12), and a code that it returns ends the send refused with that code, its identity and its baseline never taken;
the write must be allowed
through the copy on the `conductor` path, as when it was accepted (`router.writable_copy`, the three routes' one check:
the kill switch and the breaker, a copy approved with its files intact, and the path's pause: `router_drift`, or
`not_sent` for the kill switch and the breaker), a check made again just before agent-deck is called, so that a switch
set while the identity and the baseline are taken stops the send (M19 of the whole-branch review); and the session's
identity is taken, the approved copy's own `direct_threads.identity_for` (C8.3) through the launcher's `identity`, and
then a `snapshot` baseline of its transcript with that identity (§7.5), both kept in the send's row just before
agent-deck is called, while the row is still `sending` and the write that the send carries is still wanted, as its
caller reads it in that transaction (the steward executor's answer still `sending`, not settled by the engine or
withdrawal while the send waited for the lock: else `not_sent`, nothing typed; the review of Task 35c). An identity made
of the catalog's fields would fail the copy's `Live.validate`, and no reply would join; a send whose identity or
baseline cannot be had is not made (`session_changed`), since no reply to it could be matched. Then, for a session
that a discussion binds, one writer at a time (`_other_writer`; C8.6): the director's store is read now, and nothing
is typed while a turn of the session's discussions is `received`, `submitting` or `waiting`, or while a message of
John's that the gateway carries to one of them is in its hold, `sending` or `saved` and that store does not show
its turn yet, nor while the store cannot be read: the send ends refused, `turn_unsettled`, its baseline never kept,
and John's message is held with Send again, `Held: nothing sent`. The chat then takes a
`fresh-context` divider when the session's `claude_session_id`, as the identity names it, is not the one that the last
send to the session took its identity in (§7.7, UX-9): agent-deck's listing as the copy reads it at the send, which the
gateway's catalog follows up to 10 s behind, so that no restart between two sends goes unseen. The divider stands just
before John's message that the send carries, with his message's time to the millisecond before it, since the send that
met the new conversation is that message's (the coordinator's ruling on Task 34); a send that carries none draws it at
the send. The text goes on stdin, and no log holds it or agent-deck's echo of it (`message`).

The text is typed now, `--no-wait`, as the director's worker sends, and only while an input prompt shows before each of
its batches, `--require-input-prompt`: without `--no-wait`, agent-deck 1.16.38 queues a `--json` send for a worker of
its own and answers at once, before anything is typed (the coordinator's ruling on Task 40, in 40d). What agent-deck
answers then decides the send (`_outcome`), as C8.6 reads it. What a send with `--no-wait` does and what agent-deck
answers it were read first for agent-deck 1.16.38, and read again for 1.16.39 on 2026-11-17, for 1.16.40 and 1.16.41
on 2026-11-28, for 1.16.42 on 2026-12-04, for 1.16.44 on 2026-12-08 and for 1.16.46 on 2026-12-22, each time between
the sources of the builds that hera had installed:
`--no-wait` still sends in the call, never queued for that worker, and the exits, the deliveries and the JSON read
here stand; from 1.16.42 it drops a body's escape sequences and controls but TAB and LF before it types, none of
which `sanitize.outbound` leaves in a text of John's (the docstring of
`test_the_installed_agent_decks_send_exits_were_read_in_its_source`, tests/test_e2e.py, records each reading and
what differs). It is `sent` only when it exits 0 and says
`success: true` and `tagged: false`, since a tagged line counts as a peer's (SEC-5), and either `submitted: true`, the
one field that it says a caller may trust, which rests on positive evidence that the agent took the message up, or
`delivery: queued`, a line that a working Claude session took into its composer's queue for the end of its turn, which
is `sent`, `queued`, and reads `Queued; the session is working`, its reply polled as any sent message's (the
coordinator's ruling on queued deliveries). It is `refused` only on positive evidence that nothing was typed
(`_untyped`), as agent-deck's own queue worker reads its refusals (`notSentDeliveries`, `classifyChild`; the
coordinator's ruling on Task 40d), its code saying why, which John's message reads (C8.6, C11.4): a JSON error whose
`delivery` is `composer_blocked`, `working` when its error is the input prompt's guard's, `input prompt unavailable; no
keys typed`, else `menu`, or `target_busy` or `acceptance_refused`, `working`, each of which it gives only before its
first batch of keys; a `menu_open` refusal whose error ends `no keys typed`, `menu`; an exit of 2 with its JSON error
and no `delivery`, which it gives only for a session it cannot find (`NOT_FOUND`), before the send is begun, and a
program that could not be started, each `not_sent`. The delivery of such a refusal is logged (`send.not_typed`).
Everything else is `uncertain`, since the text may have landed: a tagged line (logged `send.tagged`), `delivered`,
`typed_not_submitted`, `pane_gone`, `line_too_long`, any other `menu_open`, a `delivery` it does not know, a
`success: false` that names `queued`, an exit of 2 with no JSON, which agent-deck gives for a flag it refuses,
printing its usage (1.16.38's exit, and each version's to 1.16.46 by that test), and which an unrecovered panic gives
too, a timeout, and a stdout out of that form. The
runner keeps a failed exit's JSON, and nothing of it but `success`, `submitted`, `tagged`, `delivery`, `error` and
`code` is read.
No send is ever made again (§7.4). Every call of `send` is a row of `conductor_sends` and a `conductor-send` record,
refused ones included, the record naming the op and the hold that carried it, never text. A send's outcome is written in
one transaction: its row, its record, John's message that it carries, while that is still `sending` as its applier left
it, with the message's row of `answers`, and the chat's turn.

A send cut off between its `sending` row and its settle, by a restart, a crash, the task's cancellation or a failure,
is settled from its row (`settle_cut_off`), never sent again, its record's code `cut_off`, naming the hold and the
device as the row keeps them: with its baseline kept, `uncertain`, since the text may have landed, and John's message
`Held: input may have landed; check the session` (§7.6); with none, `refused`, `not_sent`, since agent-deck was never
called, and John's message `Not sent`; so, at the startup, is a message of John's left `sending` that no row names,
since the crash that cut it off came before its row (`settle_cut_off_message`). The engine's tick settles each such row
whose send this process no longer awaits (`match_replies`), and one whose call of agent-deck has run past its timeout
and a grace for the kill and the reap, an age measured on the monotonic clock, so that a step of the wall clock cuts off
no send still in flight; the gateway's startup settles every one, since a new process awaits none. Until then, while
agent-deck is called for a send, what it types is not yet known, and the steward executor's settle of a cut-off answer
leaves the answer that the send carries to it (`in_call`; the review of Task 35c), as rule 4's item_changed close and
registration's asked-again close do (the coordinator's ruling on Task 35c, in 40d).

`match_replies` reads, at each engine tick, each `sent` row's transcript from its baseline for the turn that answers its
prompt (`poll`, as the discussion worker reads one, §7.5), at most two polls at a time, each up to the launcher's 30 s,
and then writes what they found in the order of the sends; its new state is kept as the row's baseline while the turn
is still pending, as the worker keeps it, and with it the request that the copy took the prompt as (`request_id`), once
a poll gives it. A completed turn is the agent's message in the session's chat, its text sanitized first (§12.2 item 2,
C0.4), under the source key `reply:send:<send_id>`, and the row turns `replied`; where a declaration that stands on
the chat has already made that same response the chat's message, no second copy is stored, and the row's reply is
that message (`_declared_message`; C8.12). Words that went into a Pi session's work may have a second one after it, the
turn's last words, under `reply:send:<send_id>:end` (`_read_on`; CC-235). A reply to More or Digest begins the
steward's chat when it has none (§7.1); the reply to a declared poll's label, the row of an `ask:` item, is a message
only where the store holds the session's chat, and makes none (C8.12); a reply to John's own asks, his message, Send
again, More and Digest, and the
text of a No, then chat that R8 typed, whose reply its continuation carries, brings a chat done for now back to the
stream (§7.3, `_johns_ask`); any reply is the chat's newest agent message, its `since`, its ask and its chips (C1.1,
C1.2). A row not settled an hour after its send ends `held`, as the discussion worker holds a turn after its hour
(§7.6), so that no row is read for good (the coordinator's rulings on Task 34 and on Task 35c, in 40d): one whose poll
is still pending or failed, logged as `conductor.no_reply`, and one whose reply has come, to a More or a Digest, for a
steward whose chat cannot be begun, its session naming no conductor, logged once as `conductor.no_chat`. The first is
polled again from the baseline it kept, every five minutes for up to a day after its send, so that a reply that comes
after the hour, a director's task that ran long, still joins the chat and John's message turns `replied`; a poll that
the copy holds ends those polls as it ends a row within the hour (M22 of the whole-branch review). A poll that the
launcher failed is made again a minute after the failure, on the monotonic clock, not at every tick, and is logged,
`conductor.poll_failed`, once for its send for as long as its polls go on failing (CC-185). After a start, a send
of the gateway's own way whose session the catalog lacks is not polled before its host's first listing, for at most
LISTING_WAIT_S: it would have no row to ask by, and that is no failed poll (`_awaits_listing`; CC-194). Nor is a
send that is watched for its typed text judged before that listing, by the same rule and the same bound: its ten
minutes may have ended while the gateway was down, and it is not ended `uncertain` unread (`watch_typed`; CC-199).

A send still read so, within its hour or held for want of a reply after it, whose session is gone from its host is
let go (CC-185; `_session_gone`, `_let_go`): the catalog lacks the session by a listing of its host that was got, in
two such listings or more in a row and for GONE_AFTER_S from the first, as C1.8's rule 9 judges an item's session.
It is read once more in that round, whenever its last poll was, and a reply that this last read finds is its reply,
as any is: the reply wins (`_last_read`). Else
its row ends `gone`, a state of its own, read no more and matched to no reply; John's message, where the chat holds
one, reads `Session stopped {time}; sent; no reply`, the time when the listings first lacked the session, as a
discussion's turn reads whose session went before it answered (`shape.chats.delivery_of`); the chat's turn follows;
and it is logged once, `conductor.let_go`, with the send's id and the code `session_gone`. Nothing brings the chat
back for it, and nothing notifies. A listing that was not got, a host that no listing names and one listing alone let
nothing go, nor is a send judged whose chat and item the store no longer holds, which alone tell its host; one
whose typed text its session's record does not show yet is the watch's (`watch_typed`); and while no copy is
approved a send that only the copy reads waits, unread, for its last read. A new process judges the
sends it finds by the same rule, and says once, START_JUDGED_S after its first reading, how many of them it let go
(`conductor.start_judged`). A row that ended `held` with no later polls, or whose day of them is over, is history
and stays as it is.

The reply is marked `after_other_input` when the poll saw another human request first (§7.5, C2.2): the newest request
that the session took before the prompt, which the copy's snapshot finds and each poll carries in its state
(`observed_request_id`, as rule 5 of withdrawal reads it), is not the request of the gateway's previous send to the
session, so a human request that the gateway did not send came between the two. That previous send is the newest one
before it that may have typed something, agent-deck called for it and no refusal its outcome; when no poll gave its
request, or there is none, nothing marks the reply, since any request would then read as other input (rule 5 makes no
read then either). Other input after the baseline is never passed over: the copy's poll takes only the watched prompt
as the first human request after the baseline, and holds when another comes before it or after it
(`thread_transcript.py`'s `_accept`). A send that follows the gateway's own write into the session, a No, then chat's,
whose baseline is marked so (`own_write`), is never marked, the request before its prompt being the router's typed No
or the dialog's interrupt record (C3.3). A poll that the copy holds ends the row, `held`, since no reply can be matched
from that baseline any more, and John's message reads `Held: no reply yet; check the session`. While a send to a chat
waits for its reply the chat's turn is the agent's.

The steward calls' text is made when their holds fall due, from the op and the target the hold names, and for D-n undo
the decision that its call kept in the hold's `note` (`apply_typed`), so that nothing of a call waits in the process.
The conductor that a session is has one evidence rule, the row's own `conductor_name` as the catalog keeps it
(`conductor_name_of`): agent-deck's own word first, and, for a conductor that agent-deck names no row of hera's for,
the one row that has both the conductor's title and the conductor's own directory, which the catalog reads at each
listing (`readers.catalog.by_directory`; C3.7, CC-135, the coordinator's ruling of 2026-12-04 amending the one on
Task 35c: agent-deck's bridge makes a conductor's session again by `agent-deck add`, which never sets the flag that
names a row). `conductor_of`, `conductor_session` and the engine's `_steward_session` share it through one
helper (`session_of_conductor`), `conductor status` naming no conductor's session, and a chat that a call of the
app's opens is made and recorded by one transaction (`open_chat`), for `POST /v1/chats` and for Chat on a steward
question alike. The chat that `POST /v1/chats` opens for any session of the catalog is `session_chat`'s, made empty,
out of the stream, when the store holds none (`empty`; C3.4).

**Without the copy** (John's J84 of 2026-11-30; the contracts' C8.17). The copy gives the route three things: leave
to write, the session's identity and baseline, and the reply's poll. While it does not allow the write
(`router_drift`), a message of John's, the ops `message` and `resend`, his answer in the app to a steward's
question, the op `answer` of an `stq:` item (John's J99 of 2026-12-01; `own_way_carries`), and a steward's More,
Drop, Digest and D-n undo (STEWARD_OPS; the coordinator's ruling of 2026-12-02), each is carried all the
same, by the gateway's own way (`_own_way`): the same send, once, under the same lock, row and record; its own
guards before a key, the session's own question open (`menu`) and a Pi session at work (`working`); a baseline
that is the time and version
of the session's last response, as agent-deck's `session output` gives it, marked `own_way`; agent-deck's answer
for the outcome, and for one that it leaves `uncertain` the session's own record, which makes it `sent` where it
shows one more prompt of the text; and the reply read by `session output` once the session's turn is over
(`_own_poll`). A Pi session's send goes without agent-deck's guard of the input prompt, which 1.16.40 never finds
in Pi's composer. Every other write of the path is refused `router_drift` as before.

A chat's messages, the reply, a divider and John's own, are stored withheld in their events when the chat is Positron's
(C1.6; the coordinator's ruling on Task 22: a conductor's chat is Positron's exactly when `is_positron` says so for its
session), and when the chat is not stored, which the gateway can then not tell.

**A turn that ended in an error** (CC-212; the contracts' C8.17). A session whose turn ends in an error says nothing
more, so no reply was ever matched to the send, and John's message read `Sent; no reply matched yet` for its hour
and `Held: no reply yet; check the session` after it. Where the gateway reads the session's own record, the poll now
knows such a turn (`Reply.erred`, `_own_poll`): its last message of the assistant's after John's prompt is a Pi
message whose `stopReason` is `error`, or a line that Claude Code flags `isApiErrorMessage`. One such line is no
error's here: the notice of a usage limit, known by the line's own `error` as C8.24's reader knows it
(`readers.claudenative.LIMIT_ERROR`), whose words say when the session can go on and are the turn's reply, as
they were (the coordinator's ruling of 2026-12-18). The row then ends `held`, as one held for want
of a reply does, and John's message reads `Sent; the session's turn ended in an error`, with ` (HTTP {status})`
after it where the record gave the status in a field known to hold one (`_error_of`), and nothing else of the error
or of the session, ever. It is logged, `conductor.turn_error`, with the send's id and that status. The row is read
on as a row held for want of a reply is, every five minutes for a day: a request that the session makes again and
that is answered is the reply, and wins. What the turn said before it failed does not win over the error: the
line is the error's, and those words join the chat as the session's message, by the reply's own writer, the row
held (`_turn_erred`; the coordinator's ruling on audit 55's M2). A row held for want of a reply, which carries no
words between its polls, carries those from the poll that read them with the error to the poll that says it
(`_carried`; audit 55b's P1). Words read while the turn was still at work, no error read yet, leave the row
whenever it is held before the error is read, at its hour's settle or at a held row's later poll, by the bound of
2026-12-06: of that turn the error alone is said (the coordinator's rulings of 2026-12-18, 14:50 and 15:38). A
send that is let go, its session gone from its host, keeps the line of its error. For a Positron session, and for
a send whose chat the store does not hold, no status is read from the record, kept in the row, said in the line or
logged (`_plain`, `_error_line`): the fixed line alone; one that an earlier poll kept leaves the row at the next
poll and at its settle (`_statusless`, `_settled`), and a chat that becomes Positron's later keeps none in its
messages (`store.plain_lines`). The copy's own read knows no such outcome, and neither does `session output`.
"""
import asyncio
import copy
import hashlib
import json
import re
import sqlite3
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import ids, routercopy
from agent_inbox.appliers import NOT_SENT, NotSent
from agent_inbox.audit import append_audit, audit_body
from agent_inbox.clock import parse_ts, ts
from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.currency import GONE_AFTER_S, QUESTION, asks, johns_write
from agent_inbox.executors.discussion import (NOT_SENT_LINE, SEND_REPLY_KEY, back_undelivered, delivery, event_of,
                                              record_delivery, repark, still_parked, stored_message, turn_key,
                                              write_event)
from agent_inbox.executors.questionlock import deck_completed, dispatch
from agent_inbox.executors.router import writable_copy
from agent_inbox.ids import STEWARD, new_uuid
from agent_inbox.launch import development_env
from agent_inbox.lifecycle import reopen, stream_of
from agent_inbox.logrule import log_event
from agent_inbox.model import blank_message
from agent_inbox.notify.policy import arrive_again, level_of
from agent_inbox.readers import forward
from agent_inbox.readers.catalog import LIST_TIMEOUT_S, REMOTE_TIMEOUT_S, Session, is_positron
from agent_inbox.readers.claudenative import LIMIT_ERROR
from agent_inbox.readers.goalstate import EVENT
from agent_inbox.readers.run import RunResult
from agent_inbox.readers.scanstate import HERA
from agent_inbox.readers.stewards import StewardFiles
from agent_inbox.readers.transcripts import LAUNCHER_FAILED, Transcripts, identity_for
from agent_inbox.readers.wardenheld import SEND_OP as WARDEN_OP, WardenHeld
from agent_inbox.suggested import COMMANDS, RESUMABLE, RESUME, SEND_OP as SUGGESTED_OP, Suggested
from agent_inbox.receipts import HA_DEVICE, writer_of
from agent_inbox.sanitize import sanitize
from agent_inbox.shape.chats import (around_ask, chat_route, newest_binding, prose_parts, quick_replies,
                                     shape_conductor_chat, shape_session_chat)
from agent_inbox.shape.escapes import route_escape
from agent_inbox.shape.risk import assess
from agent_inbox.shape.suggestedask import is_suggested
from agent_inbox.shape.wardenhold import is_hold
from agent_inbox.sources import read_output
from agent_inbox.store import IN_FLIGHT_STATES, get_item, put_item, put_message, txn
from agent_inbox.vocab import CHAT_UNDER_QUESTION, DELIVERY, REFUSALS, GatewayError, line as vocab_line
# Rule 5's own, so that each has one copy: the chats that a reply brings back, and the reading of the newest request
# that a read of the copy found in the session's transcript.
from agent_inbox.withdrawal import _BROUGHT_BACK, AWAITS_REPLY, _observed_request, settle_unapplied

SEND_TIMEOUT_S = 90.0  # agent-deck's send types at once (`--no-wait`) and confirms its submission within this; a send
#                        that runs past it is uncertain and never made again (§7.4)
CUT_OFF_GRACE_S = 30.0  # past SEND_TIMEOUT_S, ample for the runner to kill and reap agent-deck: a send still awaited
#                         then is cut off (`settle_cut_off`)
REFUSED_EXIT = 2  # agent-deck's exit, with its JSON error, for a session it cannot find (NOT_FOUND), before it types
_MENU_OPEN = "menu_open"  # agent-deck's `delivery` for a send that an open menu or dialog kept from the composer
_QUEUED = "queued"  # agent-deck's `delivery` for a line that a working Claude session took into its composer's queue
_COMPOSER_BLOCKED = "composer_blocked"  # ... for a composer that is not the input prompt, or is not empty
# agent-deck 1.16.40's deliveries (read first for 1.16.38) that it gives only before its first batch of keys, whatever
# their error, as its queue worker reads them (`notSentDeliveries`, cmd/agent-deck/session_send_queue_cmd.go; the
# coordinator's ruling on Task 40d): `_COMPOSER_BLOCKED`, which John's line reads by its error (`_untyped`), and these
# two, the session's send lock held and its acceptance's refusal, which it reads as the session working (C8.6).
_BUSY_DELIVERIES = ("target_busy", "acceptance_refused")
# The end of agent-deck's error for a refusal before its first batch of keys (cmd/agent-deck/session_send_prompt_
# guard.go, `refusal`): any of them, a `menu_open` refusal's among them; and its input prompt's guard's, no input prompt
# showing (`--require-input-prompt`), the session working.
_NO_KEYS = "no keys typed"
_NO_PROMPT = "input prompt unavailable; no keys typed"
REPLY_KEY = SEND_REPLY_KEY  # the source key's head of a reply to a send of the gateway's, `<it><send_id>`
# The source key's head of the response that a declaration with no options made its chat's message (C8.12),
# `<it><the record's id>`, which `declared` writes: the reply matcher stores no second copy of that response.
DECLARED_KEY = "declared:"
POLLS_AT_ONCE = 2  # the replies' polls in flight at once, each up to the launcher's 30 s (`match_replies`)
NO_REPLY_S = 3600.0  # a send whose reply has not come this long after it ends `held` (§7.6: the worker's own hour)
POLL_RETRY_S = 60.0  # a poll that the launcher failed is made again this long after the failure, not at every tick
LATE_POLL_S = 300.0  # a row held for want of a reply is polled again this long after its last poll (M22)
LATE_REPLY_S = 86400.0  # ... for up to this long after its send, after which no late reply is looked for
_LATE = "late"  # the baseline's mark of a row held for want of a reply in its hour, which is polled again (M22)
# Whether a row's baseline bears that mark, read only from a baseline that is JSON, so that a row that cannot be read
# fails no query of the others (CASE keeps the order of its tests, where AND need not).
_MARKED_LATE = f"CASE WHEN json_valid(baseline) THEN json_extract(baseline, '$.{_LATE}') END = 1"
_LET_GO = "gone"  # the state of a send's row that was let go: its session gone from its host, no reply matched (CC-185)
_SESSION_GONE = "session_gone"  # ... and the code that its log line gives for it
START_JUDGED_S = 300.0  # a process says what it let go of the sends it found this long after its first reading of them
# For this long after that first reading, a send of the gateway's own way whose session the catalog lacks waits,
# unread, for its host's first listing in this process (`_awaits_listing`; CC-194): as long as the remotes' first
# round can take, their names' call and then each remote's. A send watched for its typed text waits so too, and
# is not judged meanwhile (`watch_typed`; CC-199).
LISTING_WAIT_S = float(LIST_TIMEOUT_S + REMOTE_TIMEOUT_S)
_GONE = ("stopped", "deleted", "error")  # a session no longer active, as the copy's `Live.validate` reads one
_BEGINS = ("more", "digest")  # the sends whose reply begins the steward's chat when it has none (§7.1)
# John's own asks, whose reply brings a chat done for now back (§7.3): the sends of these ops, and a continuation that
# carries a message of his, a No, then chat's text that R8 typed (`_johns_ask`).
_JOHNS = ("message", "resend", "more", "digest")
_ON_QUESTION = ("more", "drop")  # the steward calls on a steward question, `<q-id> more` and `<q-id> drop` (C8.6)
_DIVIDER = "fresh-context"  # C2.2: "Fresh context 14:40", which the app composes from the message's `at`
_BEFORE_S = 0.001  # a divider stands this far before John's message, a C0.3 timestamp's one millisecond
RESUMES = "resumes"  # the code of an `uncertain` send, his `/goal-resume`, that `executors.goalresume` follows
_UNCERTAIN_LINE = DELIVERY[("held_uncertain", None)]  # "Held: input may have landed; check the session"
# The code of a send that was not made because a writer of the discussion route stood before it (`_other_writer`):
# John's message is held with Send again, `Held: nothing sent` (C8.6, C11.4)
_ONE_WRITER = "turn_unsettled"
# The refusals that hold John's message with Send again (C8.6), and those of them with a line of their own: the
# others read `Held: nothing sent`
_HELD_UNSENT = ("session_changed", "working", "menu", _ONE_WRITER)
_HELD_UNSENT_LINES = ("working", "menu")
_UNSETTLED_TURNS = ("received", "submitting", "waiting")  # C8.3: a turn that the worker has yet to send or to settle
_ON_ITS_WAY = ("in_hold", "sending", "saved")  # a discussion message of John's that the director's store may not show
_CONTINUATION = ""  # a continuation's prompt (`add_continuation`): no text of the gateway's, polled for none
_NO_REPLY_LINE = DELIVERY[("held_no_reply", None)]  # "Held: no reply yet; check the session"
# The baseline's mark of a send that follows the gateway's own write into the session, a No, then chat's (C3.3): its
# reply is never `after_other_input` (`_after_other_input`). No store migration: the mark rides in the JSON.
_OWN_WRITE = "own_write"
# The baseline's own key for what the session's open turn had said when a continuation's baseline was taken, the
# snapshot's `state.machine.content` (`add_continuation`): kept apart from `state`, which each pending poll replaces
# with its own, grown, and cut from the front of the completed reply (`_said_after`).
_SAID_BEFORE = "said_before"
_TURNS_APART = "\n\n"  # what the copy's reader puts between two assistant messages of one turn (`_add_text`)
_GIVEN_BACK = "given_back"  # the mark, in its row of `answers`, of a Send again whose hold was undone or dropped
_OWN_WRITE_MARK = {True: {_OWN_WRITE: True}, False: {}}
# The gateway's own way (J84; the module's "Without the copy"): the writes of John's that it carries while the copy
# does not allow them, his chat messages and their Send again; the baseline's mark of a send made so, whose reply
# is read by agent-deck's `session output`; how long and how often a session's own record is read for John's text
# after a send that agent-deck could not confirm; and how often the reply of a remote's session is looked for.
_OWN_WAY_OPS = ("message", "resend")
_TURN_READ = (WARDEN_OP, SUGGESTED_OP)  # and the sends whose own look, under the session's lock, reads its turn over
# A steward's own lines that the app types for John (C8.6; the steward text's section 9, "What John types"):
# `<q-id> more`, `<q-id> drop`, `digest` and `D-<n> undo`. Each is a line of its own there, which a bare typed line
# carries, so the gateway's own way types them too while no copy allows the path (the coordinator's ruling of
# 2026-12-02 on J99), delivered by the session's record as a steward's answer is.
STEWARD_OPS = ("more", "drop", "digest", "undo-decision")
# How long after each try of a steward's line that was refused before a key the next one is made, while no copy
# carries the path (`apply_typed`): the first delays of an answer's own tries (`redelivery.DELAYS_S`). After the
# last, the hold is dropped `Not sent`, nothing typed.
TYPED_RETRY_S = (5.0, 15.0, 30.0)
_OWN_WAY = "own_way"
_STEWARD_QUESTION = "stq:"  # the id of a steward's question, whose answer of the app's goes by the own way too (J99)
_QUEUED_COMMAND = "queued_command"  # a Claude transcript's attachment for a line read while a turn ran (`prompts_of`)
# A steward's answer that was typed and that its session's record does not show yet (John's ruling of 2026-12-02
# on J99): the send's row is `sent`, its outcome's code UNSEEN, and its baseline keeps WATCH, how many prompts of
# the text the record held before the send and until when the record is read for one more (`watch_typed`). The
# line is never typed again.
UNSEEN = "unseen"
WATCH = "watch"
WATCH_S = 600.0
OWN_CONFIRM_S = 10.0
OWN_CONFIRM_EVERY_S = 1.0
OWN_CONFIRM_READS_MOST = 12
OWN_REMOTE_POLL_S = 30.0
OWN_IDLE_LOOKS = 3  # the looks in which a Pi session's idle dialog is looked for after a send, and how far apart
OWN_IDLE_EVERY_S = 0.5
OWN_IDLE_TRIES = 8  # and the looks in all, once one showed it, for an Enter that found the cursor moved (CC-266)
PASSED_MOST = 2  # the assistant's messages in a row that pass over words entered into its work, till they are held
QUEUED_MOST_S = 6 * 3600.0  # ... and how long the record may gain nothing while they wait (CC-235)
AWAY_S = 1800.0  # but a longer time than this between two readings, their host away, say, counts for none of it
_TAG = re.compile(r"\s+#[a-z]+\Z", re.IGNORECASE)  # what pi-smart-router takes off the end of a line
_RECORDED = ("pi", "claude")  # the tools whose sessions keep a record that the gateway reads (`executors.native`)
# C11.1's line for a write paused on the conductor path, as C11.4's lines print theirs, without a closing period.
_PAUSED = REFUSALS["router_drift"][1].format(path="conductor").removesuffix(".")


def send_argv(cfg: Config, session: Session, *, guarded: bool = True) -> list[str]:
    """agent-deck's send to `session`, its text on stdin (`--message-file -`), untagged and answered as JSON, typed now
    (`--no-wait`) and refused before anything is typed while no input prompt shows (`--require-input-prompt`), as the
    director's worker sends (the coordinator's ruling on Task 40, in 40d), through `remote <name>` for a remote's
    session (§7.4 step 7), with `--` before the session's id (SEC-10). Never `--wait`, whose output can be the previous
    turn's (§7.5). Not `guarded`, it is sent without agent-deck's own guard of the input prompt, for a Pi session
    by the gateway's own way alone, whose composer agent-deck 1.16.40 takes for no input prompt and so refuses
    every send to (the first checks of `_own_way` stand in for it)."""
    prefix = [] if session.remote is None else ["remote", session.remote]
    return [cfg.agent_deck, *prefix, "session", "send", "--json", "--no-tag", "--message-file", "-", "--no-wait",
            *(["--require-input-prompt"] if guarded else []), "--", session.id]


async def send(ctx: Context, session: Session, text: str, *, chat_id: str, op: str, item_id: str | None = None,
               device_id: str | None = None, hold_id: str | None = None, send_id: str | None = None,
               wanted: Callable[[sqlite3.Connection], bool] | None = None, conductor: str | None = None,
               before: Callable[[Session], Awaitable[str | None]] | None = None) -> dict:
    """Send `text`, as it is to be typed, to `session` once, for the hold `hold_id` of `device_id`'s write `op` (C2.3),
    its reply to come in the chat `chat_id`, and return `{"state", "code", "send_id"}`: `sent`, its code None or
    `queued` for a line that a working Claude session queued (C8.6); `uncertain`; or `refused`, its code `working` or
    `menu` for agent-deck's refusals before typing, `session_changed`, `session_stopped`, `router_drift` or `not_sent`,
    `turn_unsettled` for a send into a session that a discussion binds while a writer of the discussion route
    stands before it (`_other_writer`), or the code that `before` gave;
    and for a send that `settle_cut_off` settled meanwhile, the state that it gave the row, with no code. `send_id`
    names the send's row of
    `conductor_sends`, which a refused send has too: a new id, or the one that the caller gives, which it may keep
    before the call, as the steward executor keeps it on the answer's row, so that an answer whose send is cut off is
    settled from that row. `session` names the session as the caller knows it; what is read again, and sent to, is the
    catalog's row of it now (see the module's docstring). `item_id` is the item that the send concerns, a steward
    question's; it goes into the send's row and its record, as the hold and the device do, and the send carries no
    message of John's. `wanted`, when given, says whether the write that the send carries is still to be made,
    read in the transaction that keeps the send's baseline, just before agent-deck is called (`_baselined`): a send
    whose write is no longer wanted, the steward executor's answer settled while the send waited for the session's
    lock, is `refused`, `not_sent`, with nothing typed (the review of Task 35c). `conductor` is the conductor that the
    write was accepted for, the steward's name for an answer, else the one that the caller's row of `session` names
    (`conductor_name_of`), None for a session of no conductor's: the row read again under the lock must still be
    hera's own and name it when there is one (`_still_its`), and must still be on `session.host`, the host that the
    write was accepted for. `before`, when given, is the caller's own check
    of the session, one that reads it and so is awaited, which `wanted`, read in a transaction, cannot be: it is
    awaited under the session's lock with the catalog's row of the session as read again, once that row is still the
    session that the write was accepted for and before its identity and its baseline are taken; a code that it
    returns ends the send `refused` with that code, nothing typed, and None lets the send go on."""
    return await _send(ctx, session.id, text, chat_id=chat_id, op=op, item_id=item_id, message_id=None,
                       device_id=device_id, hold_id=hold_id, send_id=send_id, wanted=wanted,
                       conductor=conductor_name_of(session) if conductor is None else conductor,
                       host=session.host, before=before)


@dataclass(frozen=True)
class _Send:
    """What one call of `send` is for, as its row and its record name it; the session None only for a message of
    John's that no send was made for, its chat no longer stored (`settle_cut_off_message`). `conductor` is the
    conductor that the chat or the call was accepted for, None for a session of no conductor's, and `host` the host,
    which the row read again under the lock must still name (`_still_its`); a cut-off send's settle, which types
    nothing, reads neither. `device_id` is the device that the store keeps the send's write under, the pseudo device
    for an answer or a reply from a notification (`receipts.writer_of`, C7.7), and with `message_id` it names John's
    message that the send carries (`discussion.write_event`)."""
    session_id: str | None
    chat_id: str
    op: str
    item_id: str | None
    message_id: str | None
    device_id: str | None
    hold_id: str | None
    conductor: str | None = None
    host: str | None = None


@dataclass
class _Flight:
    """A send of this process between its `sending` row and its settle: what it is for, when agent-deck was called for
    it on the context's monotonic clock, None before, and whether the send is still awaited. One that ends unsettled,
    cut off by a cancellation or a failure, stays here, no longer awaited, until `settle_cut_off` settles its row as it
    knew it."""
    attempt: _Send
    called_at: float | None = None
    awaited: bool = True


# The sends of this process that have a `sending` row and no settle yet, by their ids. None outlives the process: a
# restart's sends are settled from their rows alone.
_FLIGHTS: dict[str, _Flight] = {}
# When the launcher last failed a `sent` row's poll, by the send's id, on the context's monotonic clock, so that a step
# of the wall clock defers no poll (the coordinator's ruling on Task 35c, in 40d): the poll is made again only
# POLL_RETRY_S after it. A restart forgets it, and polls at once.
_POLL_FAILED: dict[str, float] = {}
# When a row held for want of a reply was last polled, by the send's id, on the same clock: it is polled again only
# LATE_POLL_S after (M22). A restart forgets it too, and polls at once.
_LATE_POLLED: dict[str, float] = {}


async def _send(ctx: Context, session_id: str, text: str, *, chat_id: str, op: str, item_id: str | None,
                message_id: str | None, device_id: str | None, hold_id: str | None, conductor: str | None,
                send_id: str | None = None, wanted: Callable[[sqlite3.Connection], bool] | None = None,
                host: str | None = None, own_write: bool = False,
                before: Callable[[Session], Awaitable[str | None]] | None = None) -> dict:
    """`send` for the session `session_id` on the host `host` of the conductor `conductor`, the ones its write was
    accepted for, None for a session of no conductor's: its row of `conductor_sends`, `sending` with no baseline yet,
    written before anything is awaited, so that the send is settled from it wherever it is cut off (`settle_cut_off`);
    then the send itself, under the session's lock (`_locked`), made only while its write is `wanted` and `before`,
    the caller's own check, refuses nothing. The row's id is `send_id`, else a new one. `own_write` marks the row's
    baseline as following the gateway's own write into the session, a No, then chat's (`_after_other_input`)."""
    attempt = _Send(session_id, chat_id, op, item_id, message_id, device_id, hold_id, conductor, host)
    send_id = send_id or new_uuid()
    with txn(ctx.db):
        _insert(ctx.db, send_id, attempt, text, ctx.clock.now())
    flight = _FLIGHTS[send_id] = _Flight(attempt)
    try:
        settled = await _locked(ctx, send_id, attempt, text, flight, wanted, own_write, before)
    finally:  # a send that ends otherwise than by its settle leaves its row to `settle_cut_off`
        flight.awaited = False
    _FLIGHTS.pop(send_id, None)
    return settled


async def _locked(ctx: Context, send_id: str, attempt: _Send, text: str, flight: _Flight,
                  wanted: Callable[[sqlite3.Connection], bool] | None = None, own_write: bool = False,
                  before: Callable[[Session], Awaitable[str | None]] | None = None) -> dict:
    """The send whose row is `send_id`, under its session's lock, and its outcome (`_settle`): the checks, each a
    refusal with nothing typed, then the identity and the baseline, kept in the row with the fresh-context divider
    while the write is still `wanted` (`_baselined`) and no writer of the discussion route stands before the send
    (`_other_writer`, read just before that), and last agent-deck's call, made once. The session read again
    must still be the one that the write was accepted for (`_still_its`), else `session_stopped` or `session_changed`:
    a remote that lists a row under a hera session's id, which the catalog's merge lays over hera's, takes no send (the
    whole-branch review's F7). Then the caller's own check of that row, `before`, where it gave one, is awaited, and a
    code that it returns is the send's refusal (`send`). A send to a remote's session before its supervised test says
    that its outcome may be unconfirmed (`remote_unproven`, C11.4).

    **No copy sends into a Pi session** (the coordinator's ruling of 2026-12-04; CC-138): where the copy allows
    the path, a write into a Pi session that is no conductor's own goes by the gateway's own way all the same
    (`_own_way`), whatever its op, a declared poll's label among them. The copy's way would take the session's
    identity and its baseline from the director's launcher, which knows no Pi session: such a send was refused
    `session_changed` every time, with nothing typed. The kill switch, the breaker and the path's own refusals
    are met first, as for any send, so a write that only a copy carries (`own_way_carries`) still waits for one;
    and the own way holds the send to the session's own record (`_mid_call`). A conductor's own session goes by
    the copy whatever its tool, as before, and is then not held to that record: none is a Pi session today."""
    async with ctx.locks.lock(attempt.session_id):
        now = ctx.clock.now()
        current = None if ctx.catalog is None else ctx.catalog.session(attempt.session_id)
        changed = _still_its(current, attempt)
        if changed is not None:
            if changed == "session_changed" and current is not None and current.status not in _GONE:  # listed, live
                log_event("conductor.not_its_session", send=send_id, op=attempt.op, remote=current.remote is not None)
            return _settle(ctx, send_id, attempt, "refused", changed, now)
        if before is not None:
            refused = await before(current)
            now = ctx.clock.now()  # the check read the session: the time is read again after it
            if refused is not None:
                return _settle(ctx, send_id, attempt, "refused", refused, now)
        try:
            copy_dir = writable_copy(ctx, now, path="conductor")
        except GatewayError as refusal:
            if refusal.code == "router_drift" and own_way_carries(attempt.op, attempt.item_id, attempt.device_id):
                # No copy carries it: the gateway's own way, for a message of John's (J84) and for his answer to
                # a steward's question (J99)
                return await _own_way(ctx, send_id, attempt, text, flight, current, wanted, own_write)
            code = "router_drift" if refusal.code == "router_drift" else "not_sent"
            return _settle(ctx, send_id, attempt, "refused", code, now)
        if current.tool == "pi" and attempt.conductor is None:
            # A copy allows the path, and can deliver nothing into a Pi session itself: the director's launcher
            # knows no Pi session, so its identity and its baseline are never had. The gateway's own way carries
            # every write into one, under its own guards (the coordinator's ruling of 2026-12-04; CC-138).
            return await _own_way(ctx, send_id, attempt, text, flight, current, wanted, own_write)
        if await _codex_mid_call(ctx, attempt, current):  # a dialog of Codex's takes a typed character (C8.27)
            log_event("conductor.mid_call", send=send_id, op=attempt.op)
            return _settle(ctx, send_id, attempt, "refused", "working", ctx.clock.now())
        identity = await _identity(ctx, copy_dir, current)
        taken = None if identity is None else await Transcripts(ctx.cfg, lambda: copy_dir, run=ctx.run).snapshot(
            identity, current.tool)
        if taken is None or taken.get("outcome") == "held" or not isinstance(taken.get("state"), dict):
            log_event("conductor.no_baseline", session=attempt.session_id, op=attempt.op)
            return _settle(ctx, send_id, attempt, "refused", "session_changed", ctx.clock.now())
        baseline = {"identity": identity, "state": taken["state"], **_OWN_WRITE_MARK[own_write]}
        writer = await _other_writer(ctx, attempt.session_id)
        if writer is not None:  # a discussion's writer stands before this send: nothing is typed (C8.6)
            log_event("conductor.one_writer", send=send_id, op=attempt.op, cause=writer)
            return _settle(ctx, send_id, attempt, "refused", _ONE_WRITER, ctx.clock.now())
        refused = _baselined(ctx, send_id, attempt, baseline, wanted)
        if refused is not None:
            # never to be made: refused by its code, its write no longer wanted or the switches set meanwhile, or,
            # settled meanwhile, what that settle gave the row, which `_settle` returns
            return _settle(ctx, send_id, attempt, "refused", refused, ctx.clock.now())
        from agent_inbox.executors.questionlock import permit
        async with permit(ctx, current) as ready:
            if not ready:
                return _settle(ctx, send_id, attempt, "refused", "menu", ctx.clock.now())
            flight.called_at = ctx.clock.monotonic()
            result = await dispatch(ctx.run(send_argv(ctx.cfg, current), stdin=text, timeout=SEND_TIMEOUT_S,
                                            env=development_env(ctx.cfg)), deck_completed)
        state, code = _outcome(result, send_id)
        unproven = current.remote is not None and not ctx.cfg.remote_delivery_proven
        return _settle(ctx, send_id, attempt, state, code, ctx.clock.now(), remote_unproven=unproven)


# Without the copy (J84): the gateway's own way.

def own_way_carries(op: str, item_id: str | None, device_id: str | None) -> bool:
    """Whether the gateway's own way carries a write of the conductor path while no copy allows it: a message of
    John's and its Send again (J84); and his answer to a steward's question, the op `answer` of an `stq:` item, in
    the steward's own grammar (`executors.steward.answer_text`; John's J99 of 2026-12-01), given in the app, where
    it is held with its Undo; and a steward's More, Drop, Digest and D-n undo, each a line of the steward's own
    grammar (STEWARD_OPS; the coordinator's ruling of 2026-12-02). Not an answer from a notification, the pseudo
    device's, which is not held (C7.3); nor a declared poll's label, which the path's refusal still meets. And
    his answer to a call that pi-warden held in a Pi session (WARDEN_OP; `executors.wardensteer`), which is a
    message into the session's chat and nothing else; and his answer to a message's suggested replies, a reply or his
    own words (SUGGESTED_OP; `executors.suggestedsend`; CC-234), which is one too.

    This is what the own way carries WHILE NO COPY ALLOWS THE PATH. Where one allows it, every write into a Pi
    session goes by the own way, whatever its op (`_locked`; CC-138)."""
    if op in _OWN_WAY_OPS or op in STEWARD_OPS or op in _TURN_READ:
        return True
    return (op == "answer" and isinstance(item_id, str) and item_id.startswith(_STEWARD_QUESTION)
            and device_id != HA_DEVICE)


async def _own_way(ctx: Context, send_id: str, attempt: _Send, text: str, flight: _Flight, current: Session,
                   wanted: Callable[[sqlite3.Connection], bool] | None, own_write: bool) -> dict:
    """`_locked`, from where the approved copy would give the session's identity and baseline, for a message of
    John's while no copy allows it (`router_drift`: none approved, its files changed, or its path paused): the
    send made by agent-deck all the same, with nothing of the director's.

    In this order, each a refusal with nothing typed: the session's own question is open, by the reading that the
    gateway keeps of a Pi or a Claude session (`menu`: text typed then would go into the question's box; but not
    for a call that pi-warden held, `readers.wardenheld`, which opens no box and waits for a message); a Pi
    session is working (`working`), as its listing says, unless the send is one of _TURN_READ, whose own look under
    the lock read the turn over (CC-234); a writer of the discussion route stands before the send (`_other_writer`); a
    Pi session is in the middle of a call by its own record, read afresh here under the session's lock
    (`working`; `_mid_call`), whatever agent-deck lists it as and whatever the reader last kept of it; the
    session keeps no record that the gateway reads and its last response cannot be read (`session_changed`),
    since the reply is known by its being another (`_own_poll`); the write is no longer wanted, or the kill switch
    or the breaker is set (`_baselined`). The baseline kept is marked `own_way`, with the Claude conversation that
    the catalog names, for the fresh-context divider, and says where the reply will be looked for: for a session
    whose own record the gateway reads, a Pi session's file or a Claude session's transcript, the mark of the
    line that the record ended with (`record_mark`), and agent-deck's `session output` is not called at all; for
    any other, that last response's time and version.

    An answer to a steward's question (op `answer`) is delivered by the session's own record alone, where one is
    read (John's ruling of 2026-12-02 on J99): whatever agent-deck answered of a line that was typed, the record
    is read for one more prompt of the text, and where it shows none within OWN_CONFIRM_S, as for a line typed
    into a turn in progress, the send ends `sent` with the code UNSEEN and is watched (`_watch`, `watch_typed`),
    never `uncertain` at once and never sent again.

    Then agent-deck's send, once, and its answer read as ever (`_outcome`). A Pi session's is sent without
    agent-deck's guard of the input prompt (`send_argv`), and agent-deck cannot say that a Pi session took its
    line up (`delivery` `unverified`), so an answer that leaves the send `uncertain` is looked into: where the
    session keeps a record that the gateway reads, Pi's file or Claude's transcript, and that record shows one
    more prompt of John's text than it did before the send, within OWN_CONFIRM_S, the send is `sent`. Else it
    stays `uncertain`, as for a session of any other tool.

    A Pi session's pane is looked at before the send (`_idle_on`): its idle dialog standing already refuses
    the send, `menu`, as does any line that begins as that dialog's first where no editor of Pi's is seen (CC-266), and
    so does any text in Pi's editor, behind which agent-deck would type, or a dialog in its place (`pibox.drafted`);
    and an editor that says that Pi works refuses it, `working`, whatever the listing says still, but
    for the words of one of _TURN_READ (CC-235). Where that look showed none of them and the send is left `uncertain`,
    the dialog that then stands is this send's, and takes one Enter (`_idle_enter`), unless gateway.toml's
    `pi_idle_send` is `hold`; the record is then read as above.

    **Into a Pi session's work** (CC-235). John's own words, a message or its Send again that is no command, go into
    a session at work, by its listing, its record or Pi's own editor, by the gateway's hand (`_into_editor`): Pi queues
    them, and the record tells of them from there on (`_own_poll`). Not where the record shows a question, or a call
    that pi-warden held and of which he was not asked yet (`Reading.holding`), nor where it cannot be read on from its
    end, since they might be lost to sight. At rest they go so only where the editor holds these very words already.
    His own `/goal-resume` at work types nothing: it is kept, his message `sent`, and goes once the turn is over
    (`executors.goalresume`)."""
    from agent_inbox.executors import goalresume, native, pibox  # of which the first builds on this module
    # The one rule by which the session's chat says so beforehand (`asking`, `under_question`; CC-170)
    if asking(None if ctx.pinative is None else ctx.pinative.readings(), current.id) is True:
        return _settle(ctx, send_id, attempt, "refused", "menu", ctx.clock.now())
    pi, command = current.tool == "pi", text.strip().startswith(COMMANDS)
    words = pi and attempt.op in _OWN_WAY_OPS and not command
    resume = pi and attempt.message_id is not None and text.strip() == RESUME
    works = pi and current.status == "running" and attempt.op not in _TURN_READ
    if works and not (words or resume):
        # but not an answer to a message's suggested replies or to a hold, nor the goal's resume after one (CC-234):
        # their own look has just read under this lock that the turn is over, which a listing may say later, and
        # `_mid_call` still guards below
        return _settle(ctx, send_id, attempt, "refused", "working", ctx.clock.now())
    writer = await _other_writer(ctx, attempt.session_id)
    if writer is not None:
        log_event("conductor.one_writer", send=send_id, op=attempt.op, cause=writer)
        return _settle(ctx, send_id, attempt, "refused", _ONE_WRITER, ctx.clock.now())
    # The session's own record first: where the gateway reads it, the reply is known from it (`_own_poll`), by the
    # line that it ended with before the send, and read on from where it ended (`_FROM`). Else agent-deck's
    # reading of the last response, as before.
    read = await _record_read(ctx, current)
    words = words and read is not None and not read[0].holding
    mine = None if attempt.message_id is None else (attempt.chat_id, attempt.device_id, attempt.message_id)

    def resumes(waits: bool) -> bool:
        """Whether his `/goal-resume`, typed now or, where it `waits`, to go once the turn is over, is `goalresume`'s:
        a command writes no prompt, and whether it was taken is the entry's to find out, and to try again."""
        return resume and read is not None and goalresume.typed(ctx, current, read[0], ctx.clock.now(), waits=waits,
                                                                message=mine)
    works = works or (pi and _mid_call(read))
    if works and resumes(True):
        return _settle(ctx, send_id, attempt, "uncertain", RESUMES, ctx.clock.now())
    into = works and words and (read[0].state == "none" or not _mid_call(read))
    if (works and not into) or await _codex_mid_call(ctx, attempt, current):
        # A call with no result: a command at work, or one that pi-warden holds in its dialog, where the Enter
        # after typed text would take the row that the dialog points at. Nothing is typed blind into it.
        # Nor into a Codex session in the middle of a call, whose dialog takes a typed character (C8.27).
        log_event("conductor.mid_call", send=send_id, op=attempt.op)
        return _settle(ctx, send_id, attempt, "refused", "working", ctx.clock.now())
    recorded = None if read is None else read[1]
    if recorded is None:
        said = await read_output(ctx.cfg, ctx.run, current, None)
        if said.outcome != "read":
            log_event("conductor.no_baseline", session=attempt.session_id, op=attempt.op, way="own")
            return _settle(ctx, send_id, attempt, "refused", "session_changed", ctx.clock.now())
        typed, stood = None, {"at": said.timestamp, "version": said.version}
    else:
        typed = await asyncio.to_thread(prompts_of, recorded, current.tool, text)
        stood = {"at": None, "version": None, _AFTER: record_mark(recorded)}
        # And where the record ends now, the file and its size: what it gains from here on is what came of the
        # send, however much that is (CC-158; `readers.forward`). Where that cannot be had, the mark alone.
        ended = await forward.read(ctx, current, None)
        if ended is not None:
            stood[_FROM] = forward.place(ended)
    terminal, idle = _pi_terminal(ctx, current), None
    if terminal is not None and not into:
        # A Pi session's pane, looked at before a key: its idle dialog standing already takes letters as its own
        # keys, so nothing is typed into it, nor behind a text that stands in its editor, nor into work that only the
        # editor shows; and a look that shows no dialog makes one that shows after the send this send's own. (A turn
        # that such a look of its own read as over may run its last hooks still: Pi takes words then, and loses a
        # command.)
        screen = await terminal.look()
        idle, editor = _idle_on(screen), native.pi_composer(screen)
        works = editor is not None and editor.working and (command or attempt.op not in _TURN_READ)
        draft, _ = native.box_on(screen, pibox.drafted)
        if works and resumes(True):
            return _settle(ctx, send_id, attempt, "uncertain", RESUMES, ctx.clock.now())
        into = words and (works or draft)
        # (a dialog in a form that is not known may stand where a line begins as its first does and no editor is seen)
        stands = idle or (editor is None and screen is not None
                          and any(line.startswith(pibox.IDLE_BEGINS) for line in screen[1:]))
        if stands or (not into and (works or draft)):
            return _settle(ctx, send_id, attempt, "refused", "working" if works else "menu", ctx.clock.now())
    if into and (terminal is None or _FROM not in stood):
        return _settle(ctx, send_id, attempt, "refused", "working", ctx.clock.now())
    if into and read[0].ended is not None:  # the turn is over, its last hooks at work: his words begin the next one
        stood[_REPLY] = {**Reply().kept(), "own": True}
    baseline = {_OWN_WAY: True, "identity": {"thread": current.claude_session_id},
                "state": {**stood, **(_behind_the_same(ctx.db, current.id, text) if into else {})},
                **_OWN_WRITE_MARK[own_write]}
    refused = _baselined(ctx, send_id, attempt, baseline, wanted, own_way=True)
    if refused is not None:
        return _settle(ctx, send_id, attempt, "refused", refused, ctx.clock.now())
    from agent_inbox.executors.questionlock import permit
    async with permit(ctx, current) as ready:
        if not ready:
            return _settle(ctx, send_id, attempt, "refused", "menu", ctx.clock.now())
        began = ctx.clock.now()
        if into:
            state, code = await _into_editor(ctx, terminal, text, flight)
            idle = False  # it saw Pi's editor there, where the dialog would stand
        else:
            flight.called_at = ctx.clock.monotonic()
            result = await dispatch(ctx.run(send_argv(ctx.cfg, current, guarded=not pi), stdin=text,
                                            timeout=SEND_TIMEOUT_S, env=development_env(ctx.cfg)), deck_completed)
            state, code = _outcome(result, send_id)
        entered = False
        if state == "uncertain" and typed is not None and idle is False and ctx.cfg.pi_idle_send == "send":
            entered = await _idle_enter(terminal, send_id)
    asked = _asked(ctx, attempt, text) if pi else None  # as the store has it, before what follows
    if state != "refused" and attempt.message_id is not None:
        if resumes(False):
            return _settle(ctx, send_id, attempt, "uncertain", RESUMES, ctx.clock.now(), idle_enter=entered)
        if not into:  # he says something else there: `/goal-pause`, say
            goalresume.drop(ctx.db, current.id, text if words else None, began)
        elif state == "sent":  # (a turn broken off from here on gives them back)
            if asked is not None:  # an answer all the same (CC-247), and not in the record yet
                goalresume.keep(ctx, asked, current, text, goalresume.resumable(ctx, current, read[0]), read[0].event,
                                began)
            goalresume.follow(ctx.db, current.id, text, began, mine)
    if into and state == "sent":
        with txn(ctx.db):
            ctx.db.execute(f"UPDATE conductor_sends SET baseline = json_set(baseline, '$.state.{_INTO}', ?) "
                           "WHERE send_id = ?", (ctx.clock.now(), send_id))
    # a steward's line, his answer or one of its calls: delivered by its session's own record alone, where one is read
    answer = attempt.op == "answer" or attempt.op in STEWARD_OPS
    if typed is not None and (state == "uncertain" or (answer and state == "sent")
                              or (asked is not None and (state, code) == ("sent", None))):
        if await _typed_since(ctx, current, text, typed, stood.get(_FROM)):
            log_event("conductor.own_confirmed", send=send_id)
            state, code = "sent", None
            if asked is not None:  # an answer to the session's question, in its record: its goal goes on after it (CC-247)
                goalresume.keep(ctx, asked, current, text, goalresume.resumable(ctx, current, read[0]), read[0].event,
                                ctx.clock.now(), known=True, message=mine)
        elif answer:
            # Typed, and the record does not show it yet: a session in mid-turn reads a queued line later. Not a
            # doubt, and not sent again: the record is read for it at each tick, up to WATCH_S (`watch_typed`).
            _watch(ctx, send_id, typed, ctx.clock.now(), stood.get(_FROM))
            log_event("conductor.own_watched", send=send_id)
            state, code = "sent", UNSEEN
    unproven = current.remote is not None and not ctx.cfg.remote_delivery_proven
    return _settle(ctx, send_id, attempt, state, code, ctx.clock.now(), remote_unproven=unproven,
                   idle_enter=entered)


def _asked(ctx: Context, attempt: _Send, text: str) -> str | None:
    """The item whose question `text` answers, for the goal's resume after it (`executors.goalresume`; CC-247): the poll
    that the session declared, where `text` is its label; and the session's chat, where a question of the session's
    stands beside it (`_asks_apart`), and where the row that he wrote in asked him something (its `ask`), his turn
    still, and stood in the Inbox, until this message of his parked it at the most (`api.chats._park`). None for a
    command, for a question that he asks back, for words to a chat that asked nothing, and for a send whose own
    executor keeps the entry."""
    if attempt.op == "answer":
        return attempt.item_id
    chat = get_item(ctx.db, attempt.chat_id)
    if attempt.op not in _OWN_WAY_OPS or text.lstrip().startswith(COMMANDS) or text.rstrip().endswith(("?", "\u061f")) \
            or chat is None or chat["chat"] is None:
        return None
    if _asks_apart(ctx.db, attempt.session_id):
        return chat["id"]
    if chat["ask"] is None or chat["chat"]["turn"] != "john":
        return None
    parked = ctx.db.execute(
        "SELECT CASE WHEN json_valid(payload) THEN json_extract(payload, '$.park_from.state') END FROM answers "
        "WHERE device_id = ? AND answer_id = ?", (attempt.device_id, attempt.message_id)).fetchone()
    return chat["id"] if chat["stream"] is not None or (parked is not None and parked[0] == "open") else None


def _asks_apart(db: sqlite3.Connection, session_id: str) -> bool:
    """Whether a question that the session asks in its own prose stands in the Inbox as a row of its own, which keeps
    the chat's row out and which his words in the chat answer: a poll that it declared, a call that pi-warden held, or
    a message that asks for a reply word for word."""
    return any(item["id"].startswith("ask:") or is_hold(item) or is_suggested(item) for item in (
        json.loads(row["data"]) for row in db.execute(
            "SELECT data FROM items WHERE session_id = ? AND stream IS NOT NULL AND state = 'open'", (session_id,))))


def _pi_terminal(ctx: Context, session: Session) -> "Terminal | None":
    """The pane of a Pi session, to look at for its idle dialog (`executors.native.Terminal`); None for a session
    of another tool, for one whose tmux session's name the gateway may not give to tmux, and for a remote's with
    no destination in its form."""
    from agent_inbox.executors.native import Terminal  # the executor of a session's own question
    from agent_inbox.readers.pinative import DESTINATION
    if session.tool != "pi" or not isinstance(session.tmux_session, str) \
            or ids.TMUX_NAME.fullmatch(session.tmux_session) is None:
        return None
    destination = None
    if session.host != HERA:
        destination = None if ctx.catalog is None else ctx.catalog.destination(session.host)
        if destination is None or DESTINATION.fullmatch(destination) is None:
            return None
    return Terminal(ctx, session, destination)


async def _into_editor(ctx: Context, terminal: "Terminal", text: str, flight: _Flight) -> tuple[str, str | None]:
    """`text`, words of John's, put into Pi's own editor and entered, once (CC-235), and what came of it, as
    `_outcome` says it: `queued` where the editor said that Pi works; at rest it begins a turn, and is `uncertain`
    until the record shows it, as a text of agent-deck's is.

    1. The editor must take the keys (`native.pi_composer`) and hold nothing, or the very text, which is entered as it
       stands. A dialog, a menu or any other text refuses the write, `menu`, but only by the third look, since one may
       fall into a frame that Pi is still drawing; a pane that cannot be looked at, `working`.
    2. The text is pasted whole, and must be seen whole. While the editor is empty still, Pi, held up at the disk, has
       not read the paste, and is waited for up to six seconds. A text not seen so is never typed again.
    3. Enter goes only while the cursor stands where that look saw it (`Terminal.enter`), so that a dialog drawn since
       takes none. One whose answer was lost has gone all the same where the next look finds the editor empty. Pi then
       has a moment to draw its editor anew, before the session's next send looks at it."""
    from agent_inbox.executors import native, pibox  # the executor of a session's own question
    line = pibox.pasted(text)
    for look in range(3):
        await asyncio.sleep(native.SETTLE_S / 3 if look else 0)
        screen = await terminal.look()
        editor = native.pi_composer(screen)
        if editor is not None or native.unseen(screen) is not None:
            break
    if native.unseen(screen) is not None:
        return "refused", "working"
    left = editor is not None and not editor.cut and pibox.squeezed(editor.text) == pibox.squeezed(line)
    if editor is None or (editor.text.strip() and not left):
        return "refused", "menu"
    flight.called_at = ctx.clock.monotonic()
    if not left:
        screen = await terminal.paste(line)
    tried = working = False
    for look in range(4 * native.LOOKS_MOST):
        if look:
            await asyncio.sleep(native.SETTLE_S)
            screen = await terminal.look()
        editor = native.pi_composer(screen)
        if editor is not None and pibox.holds(editor, line):
            tried, working = True, editor.working
            if await terminal.enter(native.cursor_of(screen)):
                break
        elif tried and editor is not None and not editor.text:
            break
        elif look + 1 >= native.LOOKS_MOST and (editor is None or editor.text):
            return "uncertain", None
    else:
        return "uncertain", None
    await asyncio.sleep(native.SETTLE_S)
    return ("sent", _QUEUED) if working else ("uncertain", None)


def _behind_the_same(db: sqlite3.Connection, session_id: str, text: str) -> dict:
    """Where the prompt of `text`, sent into a Pi session's work, is looked for while the same words of his wait there
    from before: from the place to which the record was read for the last of those, behind their own prompts."""
    behind = {}
    for one in db.execute("SELECT prompt, baseline FROM conductor_sends WHERE session_id = ? AND state = 'sent' "
                          "ORDER BY rowid", (session_id,)):
        state = _state_of(one)
        if _waits(state) and same_words(one["prompt"], text, "pi"):
            ahead = Reply.of(state.get(_REPLY)).behind + 1
            behind = {_FROM: state[_FROM], _REPLY: {**Reply().kept(), "behind": ahead}}
    return behind


def _idle_on(screen: list[str] | None) -> bool | None:
    """Whether the pane, looked at as `screen`, shows Pi's idle dialog (`pibox.idle_prompt`); None where the look
    failed, the pane is dead or in a mode of tmux's own, so that nothing is known."""
    from agent_inbox.executors import pibox
    from agent_inbox.executors.native import box_on
    shown, why = box_on(screen, pibox.idle_prompt)
    return shown if why is None else None


async def _idle_enter(terminal: "Terminal", send_id: str) -> bool:
    """One Enter, the idle dialog's plain send, into the pane that the look before the send named, where a look
    now shows that dialog, within OWN_IDLE_LOOKS looks OWN_IDLE_EVERY_S apart; whether it was sent. The dialog
    was not there before this send's text was typed, and the session's lock is held, so the line that it holds
    back is this send's (the coordinator's ruling of 2026-11-30, `pi_idle_send`). It goes only while the cursor stands
    where that look saw it (`Terminal.enter`; CC-266): lines that tick on the screen move it, and so an Enter that
    was held back for that has another look, OWN_IDLE_TRIES in all; but none follows one that went or may have gone.
    Any other screen: no key."""
    from agent_inbox.executors import native  # which imports this module
    seen = False
    for look in range(OWN_IDLE_TRIES):
        if look >= OWN_IDLE_LOOKS and not seen:
            break
        if look:
            await asyncio.sleep(OWN_IDLE_EVERY_S)
        screen = await terminal.look()
        at = native.cursor_of(screen)
        if not _idle_on(screen) or at is None:
            continue
        seen, sent = True, await terminal.enter(at)
        if not terminal.moved:
            log_event("conductor.idle_enter", send=send_id, sent=sent)
            return sent
    if seen:
        log_event("conductor.idle_enter", send=send_id, sent=False)
    return False


_AFTER = "after"  # the key of an own way's baseline state that holds the record's mark (`record_mark`)
# And of the place where the record ended at the send, `{"file", "at"}`, which each poll moves on to where it has
# read (CC-158; `readers.forward`); and of what the polls have made of the reply so far (`Reply.kept`).
_FROM, _REPLY = "from", "reply"
_INTO = "into"  # and of words entered into work, when the record last gained a line up to and with them (CC-235)
_ASKS = "asks"  # and when a question of the session was last seen standing since it took the words (`_hour_from`)
# The most of the session's words that a baseline carries between two polls, in bytes of UTF-8, the newest kept:
# the reply's own stored form, a chat's message, has no bound, so this is the coordinator's (2026-12-06). They are
# carried only while the row is `sent`, and leave the baseline when it settles, whatever its end (`_wordless`):
# a session's words, a Positron session's among them, lie in the store no longer than its reply would. One
# exception (CC-212; `_carried`): a held row that is polled again keeps the words that were read with an error,
# while that error is the turn's newest message and not yet taken for its end, so that the poll which says the
# error can post them; for a day after the send at the most, when the row is read no more
# (`_words_past_their_day`).
SAID_KEPT_MOST = 64 * 1024


def _statusless(baseline: dict) -> dict:
    """`baseline` without the HTTP status that its polls carried of an error (`Reply.kept`; CC-212): what the row
    of a Positron session's send keeps, whenever the status was read, and what a row keeps once a reply won."""
    state = baseline.get("state") if isinstance(baseline, dict) else None
    reply = state.get(_REPLY) if isinstance(state, dict) else None
    if not isinstance(reply, dict) or "status" not in reply:
        return baseline
    return {**baseline, "state": {**state, _REPLY: {key: value for key, value in reply.items() if key != "status"}}}


def _wordless(baseline: dict) -> dict:
    """`baseline` without the words that its polls carried of the reply (`Reply.kept`): what a row keeps once it
    has settled, and at each poll after that. What the polls know of the turn besides is kept."""
    state = baseline.get("state") if isinstance(baseline, dict) else None
    reply = state.get(_REPLY) if isinstance(state, dict) else None
    if not isinstance(reply, dict):
        return baseline
    return {**baseline, "state": {**state, _REPLY: {key: value for key, value in reply.items() if key != "said"}}}
# How a Claude message says that it ended (`stop_reason`): the turn's last, and one that a tool's result follows.
_CLAUDE_ENDED = ("end_turn", "stop_sequence", "max_tokens", "refusal")
_CLAUDE_GOES_ON = ("tool_use", "pause_turn")
MARK_HEX = 32
# How a record says that a request of the turn ended in an error (CC-212). A Pi message's `stopReason`, with what
# the provider's client said of the failure in its `errorMessage`; and the flag of the line that Claude Code
# writes itself, of the model `<synthetic>`, once a request has failed for good, with the failure's HTTP status in
# the line's `apiErrorStatus`. But not the notice of a usage limit, which is such a line whose `error` is
# LIMIT_ERROR, the one test by which the gateway knows a limit (`readers.claudenative._limit_of`; C8.24): its
# words are the turn's reply, and neither they nor its status, 429 as any refusal for the rate is, tell it apart.
_PI_ERRED = "error"
_CLAUDE_ERRED, _CLAUDE_STATUS = "isApiErrorMessage", "apiErrorStatus"
# A Pi message's `errorMessage` in the one form in which it names a status: as the providers' clients write an HTTP
# failure, the status first and, after one space, whatever the provider said. The status is read there and nowhere
# else in those words, and nothing else of them is read at all.
_STATUS_FIRST = re.compile(r"([0-9]{3})(?: .*)?", re.DOTALL)
_ERRED = "erred"  # the baseline's mark of a send's row whose turn ended in an error, its line saying so (CC-212)


def _http_error(value: object) -> int | None:
    """`value` where it is the HTTP status of a failure, a whole number from 400 to 599; else None."""
    return value if type(value) is int and 400 <= value <= 599 else None


def _error_of(tool: str | None, entry: dict, message: dict) -> tuple[bool, int | None]:
    """Whether `entry`, an assistant's line of a session's own record with its `message`, is an error's, and the
    HTTP status that the record gives for it, None where it gives none (CC-212): a Pi message whose `stopReason`
    is `error`, its status the three digits that its `errorMessage` begins with (`_STATUS_FIRST`); a Claude line
    that Claude Code flags `isApiErrorMessage`, its status the line's `apiErrorStatus`, unless its `error` is
    LIMIT_ERROR, the notice of a usage limit, which is a message like any other here and its words the reply. A
    status is a failure's, 400 to 599 (`_http_error`). An `errorMessage` that is no text, or text in another form,
    gives none, and the line is an error's all the same."""
    if tool == "pi":
        if message.get("stopReason") != _PI_ERRED:
            return False, None
        words = message.get("errorMessage")
        first = _STATUS_FIRST.fullmatch(words) if isinstance(words, str) else None
        return True, None if first is None else _http_error(int(first.group(1)))
    if tool != "claude" or entry.get(_CLAUDE_ERRED) is not True or entry.get("error") == LIMIT_ERROR:
        return False, None
    return True, _http_error(entry.get(_CLAUDE_STATUS))


def _line_mark(line: bytes | str) -> str:
    raw = line if isinstance(line, bytes) else line.encode("utf-8", "replace")
    return hashlib.sha256(raw.strip()).hexdigest()[:MARK_HEX]


def record_mark(lines: list) -> str | None:
    """The mark of where a session's own record ends: a digest of its last line that holds anything; None for a
    record with no such line. A send keeps it, and what the record holds after that line is what came of the
    send (`reply_of`)."""
    for line in reversed(lines):
        if line.strip():
            return _line_mark(line)
    return None


def _said(content: object) -> str:
    """The words of a message's content: itself where it is text, and else its `text` blocks, one after another."""
    if isinstance(content, str):
        return content
    return "".join(block["text"] for block in content if isinstance(block, dict) and block.get("type") == "text"
                   and isinstance(block.get("text"), str)) if isinstance(content, list) else ""


def reply_of(lines: list, tool: str | None, text: str, after: str | None) -> tuple[str | None, bool | None] | None:
    """What a session's own record says in answer to John's `text`, from the lines of its end (`_record_lines`).

    The answer is looked for after the first prompt of exactly `text` (`prompts_of`), a prompt of its own or a
    line that a turn in progress was given (`_queued`), that follows the line marked
    `after`, the line that the record ended with before the send (`record_mark`); where that line is no longer
    among those read, every line read is after it, and so with no mark. None while there is no such prompt. Else
    `(said, over)`: `said`, the words of the last message of the assistant's that says anything between that
    prompt and the next prompt, None while there is none; and `over`, whether the turn has ended: True once
    another prompt follows, once the assistant's last message says that it stopped, and no tool's result follows
    it (a Pi message's `stopReason` other than `toolUse`; a Claude message's `stop_reason` of `_CLAUDE_ENDED`),
    or once Claude Code wrote the turn's duration; False while the last message asks for a tool or a tool's
    result is the last line; and None where the last message gives no word on how it stopped, so that the record
    cannot say.

    A Claude message's blocks are a line each under one `message.id`: their words are one message's. A
    sidechain's lines, and every line that is neither a prompt, a message of the assistant's nor a tool's
    result, say nothing; a line that is no JSON is passed over. Nor are the words of a line that Claude Code
    flags as an API error the session's: they are the program's own (`_error_of`; CC-212). The notice of a usage
    limit is the one such line whose words are the reply, as they were."""
    return turn_of(lines, tool, text, after).found()


def turn_of(lines: list, tool: str | None, text: str, after: str | None, plain: bool = False, into: bool = False,
            later: list | None = None) -> "Reply":
    """The turn that answers John's `text` in the lines of a record's end, read whole: what `reply_of` gives is
    its `found`, and whether it ended in an error its `erred` (CC-212). `plain` reads no status of an error, and
    `into` and `later` are `Reply`'s."""
    marks = [_line_mark(line) for line in lines] if after is not None else []
    start = max((index + 1 for index, mark in enumerate(marks) if mark == after), default=0)
    reply = Reply(plain, into)
    reply.feed(lines[start:], tool, text, later)
    return reply


class Reply:
    """What a session's own record has said so far in answer to John's text, read a piece at a time (CC-158;
    `reply_of` says the rule): `feed` it the record's lines in their order, whatever the pieces, and `found` is
    what `reply_of` gives of them all. `kept` is what a send's baseline carries of it between two polls, and `of`
    takes that up again: whether the prompt was found, the words of the last message that said anything, whether
    the turn has ended, the message that those words are of (a Claude message's blocks are a line each), and
    whether the next prompt was reached, after which nothing more is read.

    **A turn that ended in an error** (CC-212). It notes too whether the newest message of the assistant's after
    the prompt is an error's (`_error_of`), how many of the turn's messages were, and the newest one's HTTP status
    where the record gives one. An error is the turn's last word only while nothing follows it: a message of the
    assistant's that is no error's, the same request made again and answered, or a call of a tool, takes its
    place, and so does a tool's result. `erred` says that the turn has an error for its last word, whatever it
    said before: the words that `found` gives of such a turn are what it said before it failed, which join the
    chat, and are no reply (the coordinator's ruling on audit 55's M2). `plain` is a reply that reads no status
    at all, a Positron session's (C1.6): none is read from the record and none that was kept is taken up, so
    none is ever carried.

    **In a Pi session** (CC-235) a goal's continuation event ends the turn too, once something was said; but not after
    an error, from which pi-goal-x recovers by that very event. The text began its turn, `own`, or went `into` the
    work of one that ran: then its reply is the first message with words after it, the `opening`, though the turn
    goes on, and once that is `given`, `said` is what the turn says besides. But Pi may take such a text only once
    that turn has ended (`stop`), and it begins the next. `behind` counts the prompts of the same words that are
    earlier messages', and `passed` the assistant's messages in a row before the prompt is found.

    `later`, given to `feed`, are the gateway's later sends to the session: the text of each, and its id where it went
    into work. The prompt of one that comes into this text's own turn, `since`, does not end it: of the messages with
    words after it, which `heard` counts, the first is that one's answer, and the turn's last this one's. Of two that
    went into the turn of another's the later has its last words. Any other prompt ends the turn; but one that is none
    of his does not before a word was said, nor in the middle of a turn into which this text or a later one went."""

    def __init__(self, plain: bool = False, into: bool = False) -> None:
        self.asked, self.said, self.over, self.last, self.done = False, None, False, None, False
        self.plain, self.error, self.errors, self.status = plain, False, 0, None
        self.into, self.own, self.since, self.heard, self.behind, self.passed = into, not into, None, 0, 0, 0
        self.opening, self.given = None, False

    @classmethod
    def of(cls, kept: object, plain: bool = False, into: bool = False) -> "Reply":
        """The reply that `kept` carries (`kept`); a new one for anything that is not in that form."""
        reply = cls(plain, into)
        if isinstance(kept, dict) and type(kept.get("asked")) is bool and type(kept.get("done")) is bool \
                and isinstance(kept.get("said"), (str, type(None))) and isinstance(kept.get("last"), (str, type(None))) \
                and (kept.get("over") is None or type(kept.get("over")) is bool):
            reply.asked, reply.said, reply.over = kept["asked"], kept.get("said"), kept.get("over")
            reply.last, reply.done = kept.get("last"), kept["done"]  # its words may have left it (`_wordless`)
            reply.behind, reply.passed = kept.get("behind", 0), kept.get("passed", 0)
            reply.own, reply.since, reply.heard = not into or "own" in kept, kept.get("since"), kept.get("heard", 0)
            reply.given = "given" in kept
            if type(kept.get("error")) is bool and type(kept.get("errors")) is int:  # (a turn with no error has none)
                reply.error, reply.errors = kept["error"], kept["errors"]
                reply.status = None if plain or not reply.error else _http_error(kept.get("status"))
        return reply

    def kept(self) -> dict:
        """What a baseline carries of it: of its words no more than the newest SAID_KEPT_MOST bytes; and of a turn
        that held an error, that its newest message is one or is not, how many were, and the status, where one
        was read."""
        said = self.said
        if said is not None and len(said) * 4 > SAID_KEPT_MOST:  # a character is four bytes at the most
            raw = said.encode("utf-8", "surrogatepass")
            if len(raw) > SAID_KEPT_MOST:
                said = raw[-SAID_KEPT_MOST:].decode("utf-8", "ignore")  # a character that the cut halved is left out
        kept = {"asked": self.asked, "said": said, "over": self.over, "last": self.last, "done": self.done,
                **{name: value for name, value in (
                    ("behind", self.behind), ("passed", self.passed), ("own", self.into and self.own),
                    ("since", self.since), ("heard", self.heard), ("given", self.given)) if value}}
        if self.errors:
            kept.update(error=self.error, errors=self.errors)
        if self.status is not None:
            kept["status"] = self.status
        return kept

    def found(self) -> tuple[str | None, bool | None] | None:
        """`reply_of`'s answer of the lines fed so far."""
        return (self.said, self.over) if self.asked else None

    def erred(self) -> bool:
        """Whether the turn that answers John's text, as far as it was fed, has an error for its last word: its
        newest message of the assistant's is an error's (CC-212), whether or not the turn said anything before
        it. Whether the turn is over is `found`'s to say, and the poll's (`_own_poll`)."""
        return self.asked and self.error

    def feed(self, lines: list, tool: str | None, text: str, later: list | None = None) -> None:
        for line in lines:
            if self.done:
                return
            try:
                entry = json.loads(line)
            except (ValueError, RecursionError):
                continue
            if not isinstance(entry, dict):
                continue
            kind = entry.get("type")
            if self.asked and tool == "claude" and kind == "system" and entry.get("subtype") == "turn_duration":
                self.over = True
                continue
            if tool == "pi" and entry.get("customType") == EVENT:
                if not self.asked:
                    self.own = not self.into  # the goal's next step: words that come behind this went into its work
                elif not self.error and (self.said or self.since or self.given):  # (after an error it is asked again)
                    self.over = self.done = True
            if tool == "claude" and kind == "attachment":
                # A line given to a turn in progress is that turn's prompt from there on: what the turn says
                # after it answers it. One that comes after the prompt is found begins no turn, and ends none.
                self.asked = self.asked or _queued(entry) == text.strip()
                continue
            message = entry.get("message")
            if not isinstance(message, dict) or kind != ("message" if tool == "pi" else message.get("role")) \
                    or (tool == "claude" and (entry.get("isSidechain") is True or entry.get("isMeta") is True)):
                continue
            role, content = message.get("role"), message.get("content")
            result = role == "toolResult" or (role == "user" and isinstance(content, list) and any(
                isinstance(block, dict) and block.get("type") == "tool_result" for block in content))
            if role == "user" and not result:
                if self.asked:
                    his = [went for one, went in later or () if same_words(_said(content), one, tool)]
                    goes_on = self.over is False or self.error  # (Pi asks again after an error, with what was queued)
                    if later is not None and (not self.error or self.since or self.into) and not his and (
                            self.said is None or self.since or self.into if goes_on else
                            self.said is None and not self.since and not self.given):
                        continue
                    if his and his[-1] and goes_on:
                        if self.own:
                            self.since, self.heard, self.over, self.error = his[-1], 0, False, False
                            continue
                        self.said = None  # what the turn says besides is that one's
                    self.over = self.done = True  # the next prompt: the turn that answered this one is over
                    self.error = self.error and not his  # (a queued one comes before Pi asks again after an error)
                    return
                self.passed = 0
                if same_words(_said(content), text, tool):
                    self.asked, self.behind = not self.behind, max(0, self.behind - 1)
                    if self.into and self.own:
                        self.over = None  # nothing said in its turn yet: a later one right behind it shares that turn
            elif not self.asked:
                self.passed += role == "assistant"
                self.own = not self.into or (role == "assistant" and message.get("stopReason") == "stop")
            elif result:
                self.over, self.error, self.status = None if _stops_goal(message) else False, False, None
            elif role == "assistant":
                if (self.since or self.given) and self.over and not self.error:
                    self.done = True  # another turn, which no prompt began: a background agent's result, say
                    return
                erred, status = _error_of(tool, entry, message)
                # What Claude Code says of an error that it flags is the program's own, none of the session's words
                words = "" if erred and tool == "claude" else _said(content)
                self.heard += bool(self.since and words.strip() and not erred)
                if words.strip() and not (self.own or self.given or erred):
                    self.opening, self.given, self.said = words, True, None
                elif words.strip() and (not self.since or self.heard > 1):
                    same = tool == "claude" and self.last is not None and message.get("id") == self.last
                    self.said = (self.said or "") + words if same and self.said is not None else words
                self.last = message.get("id") if tool == "claude" and words.strip() else self.last
                stopped = message.get("stopReason" if tool == "pi" else "stop_reason")
                if tool == "pi":
                    self.over = None if not isinstance(stopped, str) else stopped != "toolUse"
                else:
                    self.over = True if stopped in _CLAUDE_ENDED else False if stopped in _CLAUDE_GOES_ON else None
                self.error, self.errors = erred, self.errors + erred
                self.status = None if self.plain else status


def _stops_goal(message: dict) -> bool:
    """Whether a tool's result in a Pi session is of pi-goal-x's `update_goal`, and its goal at work no more: it ends
    the run with no message after it, and its words stand beside the call, unless pi-goal-x refused the call and the
    turn goes on, which the result does not say (CC-235)."""
    goal = message["details"].get("goal") if isinstance(message.get("details"), dict) else None
    return message.get("toolName") == "update_goal" and isinstance(goal, dict) \
        and goal.get("status") in ("complete", *RESUMABLE)


def _queued(entry: dict) -> str | None:
    """The words of a line that was typed while a turn ran and given to that turn, as a Claude transcript's
    `attachment` entry of the type `queued_command` keeps them, the white space at their ends apart; None for
    any other attachment, a sidechain's, and one whose prompt is no text."""
    queued = entry.get("attachment")
    if entry.get("isSidechain") is True or not isinstance(queued, dict) or queued.get("type") != _QUEUED_COMMAND:
        return None
    return queued["prompt"].strip() if isinstance(queued.get("prompt"), str) else None


def same_words(said: str, text: str, tool: str | None) -> bool:
    """Whether the prompt `said` of a session's own record is John's `text`: the same words, the white space at
    their ends apart. In a Pi session its first lines are those of the text (CC-235): pi-dynamic-workflows adds lines
    to one that names a workflow, Pi writes four spaces for a tab, and pi-smart-router takes off a last `#high`."""
    said, text = said.strip(), text.strip()
    return said == text or (tool == "pi" and any(f"{said}\n".startswith(one.replace("\t", "    ") + "\n")
                                                 for one in (text, _TAG.sub("", text))))


def prompts_of(lines: list, tool: str | None, text: str) -> int:
    """How many prompts of `text` (`same_words`) the lines of a session's own record hold: a Pi session file's
    `message` entries of the role `user`, by the text of their content; a Claude transcript's `user` lines, no
    sidechain's, whose content is that text, as Claude Code writes a typed prompt, and its `attachment` lines of the
    type `queued_command` whose `prompt` is that text, as Claude Code 2.1 writes a line that was typed while a turn
    ran and given to that turn: the session read it, though no turn began with it. A line that is none of these is
    passed over, whatever it holds."""
    wanted, found = text.strip(), 0
    for line in lines:
        try:
            entry = json.loads(line)
        except (ValueError, RecursionError):
            continue
        if tool == "claude" and isinstance(entry, dict) and entry.get("type") == "attachment":
            found += _queued(entry) == wanted
            continue
        message = entry.get("message") if isinstance(entry, dict) else None
        if not isinstance(message, dict) or message.get("role") != "user":
            continue
        if tool == "pi" and entry.get("type") != "message":
            continue
        if tool == "claude" and (entry.get("type") != "user" or entry.get("isSidechain") is True):
            continue
        content = message.get("content")
        said = content if isinstance(content, str) else "".join(
            block["text"] for block in content if isinstance(block, dict) and block.get("type") == "text"
            and isinstance(block.get("text"), str)) if isinstance(content, list) else None
        found += said is not None and same_words(said, text, tool)
    return found


async def _record_lines(ctx: Context, session: Session) -> list | None:
    """The lines of the end of the session's own record, read afresh (`_record_read`); None for a session of a
    tool that keeps none that the gateway reads, and where no line of it could be read."""
    read = await _record_read(ctx, session)
    return None if read is None else read[1]


# The readings that are pending with no box open, the session at its prompt: a call that pi-warden held and the agent
# then asked about (`readers.wardenheld`), and a message that tells the user what to send (`suggested`; CC-234)
AT_PROMPT = (WardenHeld, Suggested)


def _mid_call(read: "tuple[Reading, list] | None") -> bool:
    """Whether a Pi session's record, as `_record_read` gave it, shows the session in the middle of a call: the
    newest assistant message has a call with no result (`Reading.waiting`, `readers.wardenheld.Turn.waiting`),
    where its reading is `none`, and where it is `unknown` because a goal draft's own entry was not read
    (`readers.pinative.DRAFT_UNREAD`: its dialog may stand, and an Enter after typed text would take the row
    it points at); or one of the session's own questions is pending by the record, which is a call with no
    result too. A call that pi-warden held and the agent then asked about is none: it has its result, and the
    session is at its prompt; and so is a message that tells the user what to send (AT_PROMPT). A record that could
    not be read at all, and one whose newest lines could not be judged, show no call."""
    if read is None:
        return False
    reading = read[0]
    return bool(reading.waiting) or (reading.state == "pending" and not isinstance(reading.asked, AT_PROMPT))


async def _codex_mid_call(ctx: Context, attempt: _Send, session: Session) -> bool:
    """Whether `session` is a Codex session of this host, no conductor's own, whose own record, read afresh
    here under the session's lock, shows it in the middle of a call (`readers.codexnative.mid_call`; C8.27): a
    call with no output, behind which an approval's dialog or a question's may stand, where a typed character
    is the dialog's answer. Read from the record alone: no command of agent-deck's, no key and no look at the
    pane comes before it. A conductor's own session is not held to it, as before; nor is a session of another
    host, or of a gateway with no reader of Codex sessions, whose record is not read."""
    from agent_inbox.executors.native import read_now  # the executor of a session's own question
    from agent_inbox.readers import codexnative
    if session.tool != codexnative.TOOL or session.host != HERA or attempt.conductor is not None:
        return False
    reading, _ = await read_now(ctx, session, None)
    return codexnative.mid_call(reading)


async def _record_read(ctx: Context, session: Session) -> "tuple[Reading, list] | None":
    """The session's own record read afresh, as the gateway's answer to a session's question reads it
    (`executors.native.read_now`): its reading and the lines of its end, of a Pi session's file or a Claude
    session's transcript; None for a session of a tool that keeps none that the gateway reads, and where no line
    of it could be read and its reading shows no call with no result either. A Pi session that has none yet has one with
    no line: Pi writes it with its first answer (CC-235)."""
    from agent_inbox.executors.native import read_now  # the executor of a session's own question
    from agent_inbox.readers.pinative import unread_cause
    if session.tool not in _RECORDED:
        return None
    destination = None
    if session.host != HERA:
        destination = None if ctx.catalog is None else ctx.catalog.destination(session.host)
        if destination is None:
            return None
    reading, lines = await read_now(ctx, session, destination)
    if not lines and reading.state == "unknown" and not reading.waiting:  # (another host's unknown has no lines)
        return (reading, []) if session.tool == "pi" and unread_cause(reading.cause) == "no_record" else None
    return reading, lines


async def _prompts(ctx: Context, session: Session, text: str) -> int | None:
    """How many prompts of `text` the session's own record holds now (`prompts_of`, `_record_lines`); None where
    no line of it could be read."""
    lines = await _record_lines(ctx, session)
    return None if lines is None else await asyncio.to_thread(prompts_of, lines, session.tool, text)


async def _typed_since(ctx: Context, session: Session, text: str, before: int, place: dict | None = None) -> bool:
    """Whether the session's own record comes to hold more prompts of `text` than the `before` that it held before
    the send, within OWN_CONFIRM_S, read every OWN_CONFIRM_EVERY_S, OWN_CONFIRM_READS_MOST times at the most.
    With `place`, where the record ended before the send (`_FROM`): whether it holds a prompt of `text` after
    that place (`_typed_after`), which an earlier prompt of the same words that has left the tail since cannot
    hide; and by the count where the record cannot be read from the place."""
    loop = asyncio.get_running_loop()
    began = loop.time()
    for read in range(OWN_CONFIRM_READS_MOST):
        if read:
            if loop.time() - began >= OWN_CONFIRM_S:
                break
            await asyncio.sleep(OWN_CONFIRM_EVERY_S)
        after = None if place is None else await _typed_after(ctx, session, text, place)
        if after is not None:
            if after[0]:
                return True
            place = after[1]  # read on from where this read ended
            continue
        now = await _prompts(ctx, session, text)
        if now is not None and now > before:
            return True
    return False


async def _typed_after(ctx: Context, session: Session, text: str, place: dict) -> tuple[bool, dict] | None:
    """Whether the session's record holds a prompt of `text` in what it gained after `place` (`readers.forward`,
    one read), and the place after what was read; None where the record cannot be read from that place."""
    got = await forward.read(ctx, session, place)
    if got is None:
        return None
    found = await asyncio.to_thread(prompts_of, got.lines, session.tool, text)
    return found > 0, forward.place(got)


def _watch(ctx: Context, send_id: str, typed: int, now: float, place: dict | None = None) -> None:
    """Keep on the send's baseline that its text was typed and is not in the session's record yet: `typed`, the
    prompts of it that the record held before the send, and the time until which the record is read for one more;
    and `place`, where the record ended before the send, from which it is read on (`_FROM`), where that was had."""
    watch = {"typed": typed, "until": now + WATCH_S, "seen": None, **({} if place is None else {_FROM: place})}
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET baseline = json_set(baseline, '$.' || ?, json(?)) WHERE send_id = ?",
                       (WATCH, json.dumps(watch), send_id))


def watched(baseline: str | None) -> dict | None:
    """The watch that a send's `baseline` keeps (`_watch`), as `{"typed", "until", "seen"}`: `seen` None while the
    record is still read for the text, and the time it was found once it was; None for a send that was never
    watched, and for a baseline that cannot be read."""
    try:
        watch = json.loads(baseline or "null").get(WATCH)
    except (ValueError, AttributeError):
        return None
    return watch if isinstance(watch, dict) else None


async def watch_typed(ctx: Context, now: float) -> int:
    """Each send that was typed and not yet seen in its session's record (`_watch`), read for once more: the record
    shows one more prompt of the text than before the send, as a prompt of its own or as a line that a turn in
    progress read (`prompts_of`), and the send is seen, its text delivered; or WATCH_S have passed since the send
    with none, and the row ends `uncertain`, the one case in which a typed answer is a doubt. Until either the
    row stays as it is. Nothing is ever typed here. How many sends were seen.

    **Not before its host's first listing** (CC-199). After a start the catalog has no row of a remote's session
    until the remotes' first round ends, and with no row the record cannot be read. A send whose WATCH_S ended
    while the gateway was down, or ends in the first moments of the process, would then end `uncertain` at the
    first tick with no read made. So a send is not judged while it waits for that listing, by the rule and the
    bound of a poll at a start (`_awaits_listing`; LISTING_WAIT_S from the process's first reading of the
    replies): the tick after the listing reads the record and judges, `seen` or, past its time, `uncertain`; so
    does the tick after the bound, with or without a row; and a send whose host was listed without its session
    is judged at once, as before."""
    seen = 0
    rows = ctx.db.execute("SELECT send_id, session_id, chat_id, item_id, prompt, baseline FROM conductor_sends "
                          "WHERE state = 'sent' ORDER BY sent_at, rowid").fetchall()
    for row in rows:
        watch = watched(row["baseline"])  # read here, row by row: a baseline that cannot be read is not the others'
        if watch is None or watch.get("seen") is not None:
            continue
        try:
            if _awaits_listing(ctx, row):
                continue  # no row to read its record by yet, and none refused: judged after the listing (CC-199)
            session = None if ctx.catalog is None else ctx.catalog.session(row["session_id"])
            place = watch.get(_FROM) if isinstance(watch.get(_FROM), dict) else None
            after = None if session is None or place is None else await _typed_after(ctx, session, row["prompt"], place)
            if after is not None:  # read on from its place: found there, or the place moved on for the next tick
                shown = watch["typed"] + after[0]
                with txn(ctx.db):
                    ctx.db.execute(f"UPDATE conductor_sends SET baseline = json_set(baseline, '$.{WATCH}.{_FROM}', "
                                   "json(?)) WHERE send_id = ? AND state = 'sent'", (json.dumps(after[1]), row["send_id"]))
            else:
                shown = None if session is None else await _prompts(ctx, session, row["prompt"])
            with txn(ctx.db):
                if shown is not None and shown > watch["typed"]:
                    ctx.db.execute(f"UPDATE conductor_sends SET baseline = json_set(baseline, '$.{WATCH}.seen', ?) "
                                   "WHERE send_id = ? AND state = 'sent'", (now, row["send_id"]))
                    log_event("conductor.own_confirmed", send=row["send_id"], watched=True)
                    seen += 1
                elif now >= watch["until"]:
                    # (a watched row is not polled for its reply, `_unseen`: its baseline carries no words)
                    ctx.db.execute("UPDATE conductor_sends SET state = 'uncertain' WHERE send_id = ? "
                                   "AND state = 'sent'", (row["send_id"],))
                    log_event("conductor.own_unseen", send=row["send_id"])
        except Exception as error:  # one row that cannot be read is not the others'
            log_event("conductor.watch_failed", send=row["send_id"], error=type(error).__name__.lower())
    return seen


def _marked(row: sqlite3.Row, mark: str) -> bool:
    """Whether the send's row holds `mark` in its baseline: _OWN_WAY for a send made by the gateway's own way,
    _OWN_WRITE for one that follows the gateway's own write into the session (`own_write`); false for a baseline
    that cannot be read, and for none."""
    try:
        return json.loads(row["baseline"]).get(mark) is True
    except (ValueError, AttributeError, TypeError):
        return False


def _state_of(row: sqlite3.Row) -> dict:
    """The `state` of the send's baseline, by which its reply is looked for; empty where it holds none."""
    try:
        state = json.loads(row["baseline"])["state"]
    except (ValueError, TypeError, KeyError):
        return {}
    return state if isinstance(state, dict) else {}


def _went_into(row: sqlite3.Row) -> str | None:
    """The id of a send whose words went into the work of a Pi session's turn; None for any other, and for one that
    came after that turn's end, while its last hooks ran."""
    state = _state_of(row)
    return row["send_id"] if _INTO in state and "own" not in (state.get(_REPLY) or {}) else None


def _waits(state: dict) -> bool:
    """Whether words that were entered into a Pi session's work are not in its record yet, by their send's `state`."""
    return _INTO in state and not (state.get(_REPLY) or {}).get("asked")


def words_wait(db: sqlite3.Connection, session_id: str) -> bool:
    """Whether words of John's stand in the session's own queue, before anything that Auto-approve would say there."""
    return any(_waits(_state_of(row)) for row in db.execute(
        "SELECT baseline FROM conductor_sends WHERE session_id = ? AND state = 'sent'", (session_id,)))


def _listed_at_rest(ctx: Context, session: Session, since: float) -> bool:
    """Whether the catalog lists `session`, not `running`, by a listing of its host got after `since`."""
    listed = ctx.catalog.hosts().get(session.host)
    return (session.status != "running" and listed is not None and listed.listed_at is not None
            and listed.listed_at > since)


async def _rests(ctx: Context, session: Session, since: float) -> bool:
    """Whether a Pi session takes nothing more of what it has queued (CC-235): at rest by a listing got after `since`,
    by its pane, where one is seen, whose editor takes the keys and does not say that Pi works, and by its record, read
    now, which shows no call with no result; or ended in such a call, by that listing and with no pane to be seen. A
    dialog hides the editor, whatever runs under it, and a record that is not read says nothing."""
    if not _listed_at_rest(ctx, session, since):
        return False
    from agent_inbox.executors.native import pi_composer, unseen  # the executor of a session's own question
    read, terminal = await _record_read(ctx, session), _pi_terminal(ctx, session)
    screen = None if terminal is None else await terminal.look()
    editor, why = pi_composer(screen), unseen(screen)
    if read is None or (why is None and (editor is None or editor.working)):
        return False
    return not _mid_call(read) or (session.status in _GONE and why == "no_terminal")


async def _own_poll(ctx: Context, row: sqlite3.Row) -> dict:
    """One poll of a send made by the gateway's own way, in the form that the copy's poll answers in (`_match`).

    **The session's own record first.** A send whose baseline holds the record's mark (`_own_way`) is answered
    from that record alone, read afresh (`_record_lines`): the words that follow John's prompt there
    (`reply_of`) are the reply as soon as the record says that the turn has ended, which is the poll after the
    session stops. While the record holds no words yet, or the turn goes on, the poll is pending. Where the
    record cannot say whether the turn is over, the words are the reply once a later poll finds them unchanged
    and the catalog lists the session, not `running`, by a listing of its host got after they were first seen.
    A record that cannot be read is a poll that failed, made again later (`LAUNCHER_FAILED`): agent-deck's
    `session output` is never asked in its place, since where it finds no transcript it answers with the pane's
    last line and no time (the gateway under launchd has no `CLAUDE_CONFIG_DIR`), which is no reply.

    **Else the session's last response, read by agent-deck** (`sources.read_output`), for a session of a tool
    that keeps no record the gateway reads. The reply is a response other than the one that stood before the
    send, by its time, that says something, once the session's turn is over by the same listing rule. Until
    then the poll is pending, and keeps what it saw; a read that fails is a poll that failed. What stood before
    the send and has not changed says nothing: a session that answers nothing is held after its hour, as any
    send is.

    **A turn that ended in an error** (CC-212). Where the record shows that the turn has an error for its last
    word (`Reply.erred`), the poll answers `errored`, a fourth outcome, which only this poll gives: with its
    state; with the error's HTTP status where the record gave one and the session is not Positron's (`_plain`);
    and with what the turn said before the error as its `content`, where it said anything. A status that an
    earlier poll kept leaves the state at the first poll of a session that is Positron's, whichever way the
    record is then read. The record cannot say that an error ended the turn, since a request that failed may be
    made again within it: so the error is the turn's end once the next prompt follows it, or once a later poll
    finds it still the record's last word and the catalog lists the session, not `running`, by a listing of its
    host got after it was first seen, the rule of words whose turn the record cannot say is over. Until then the
    poll is pending. Another error after the first is seen anew. A session of a tool whose record the gateway
    does not read gives no such outcome: `session output` says nothing of an error.

    **Words that went into a Pi session's work** (`_INTO`; CC-235) were not taken, `untaken`, where PASSED_MOST messages
    of the assistant's in a row passed them over, or where the session rests and nothing was said after them (`_rests`),
    whether the record holds them, as after a stop, a restart or a `/compact`, which break off the turn that took them,
    or not. A message of a Pi session that has a later one of the gateway's in its turn, or right behind it, and to
    which nothing was said besides, is `followed`: its answer is that one's.

    Taken, they have the first words after them at once, with the state from which their row, `replied` then, is read on
    (`more`; `_read_on`): the turn's last words are a second answer, where they are other words, and where no message
    of his that began the turn has them (`Reply.since`) or waits for them within its hour (`_match`). Else the row's end
    is `followed` too, also once the session rests: a run that completes its goal ends with no message more."""
    baseline = json.loads(row["baseline"])
    state = baseline["state"]
    session = None if ctx.catalog is None else ctx.catalog.session(row["session_id"])
    if session is None:
        return dict(LAUNCHER_FAILED)
    erred, status, into, waits, answered = False, None, _INTO in state, _waits(state), row["state"] == "replied"
    first = answered and ctx.db.execute(  # the message that began the turn, which has its last words
        "SELECT state, reply_message_id FROM conductor_sends WHERE session_id = ? AND json_extract(CASE WHEN "
        f"json_valid(baseline) THEN baseline END, '$.state.{_REPLY}.since') = ?",
        (row["session_id"], row["send_id"])).fetchone()
    if first and (first["state"] == "sent" or first["reply_message_id"] is not None):
        return {"outcome": "pending", "state": state} if first["state"] == "sent" else {"outcome": "followed"}
    # (asked before the record is read on, which may gain a line between the two)
    rests = into and await _rests(ctx, session, state[_INTO] + OWN_CONFIRM_S)
    if _AFTER in state:
        plain = _plain(ctx, row, session)
        if plain:  # whatever an earlier poll kept, and however this one reads the record (audit 55's M1)
            state = _statusless({"state": state})["state"]
        # From where the record ended at the send, what it has gained since the last poll (CC-158): the reply
        # is found however much the session wrote after John's prompt. By the tail, as before, where the record
        # cannot be read from that place: it is another file now, or the place was never had.
        got = await forward.read(ctx, session, state[_FROM]) if isinstance(state.get(_FROM), dict) else None
        later = None if session.tool != "pi" else [
            (one["prompt"], _went_into(one)) for one in ctx.db.execute(
                "SELECT send_id, prompt, baseline FROM conductor_sends WHERE session_id = ? AND state IN ('sending', "
                "'sent', 'replied') AND rowid > (SELECT rowid FROM conductor_sends WHERE send_id = ?)",
                (row["session_id"], row["send_id"]))]
        held = row["state"] == "held"
        if held and not any(went for _, went in later or ()):
            later = None
        if got is not None:
            reply = Reply.of(state.get(_REPLY), plain, into)
            await asyncio.to_thread(reply.feed, got.lines, session.tool, row["prompt"], later)
            if "seen" not in state:  # the first poll: what the assistant wrote before the Enter passed nothing over
                reply.passed = 0
            state = {**state, _FROM: forward.place(got), _REPLY: reply.kept()}
            found = reply.found()
            if found is not None and got.next < got.size and not reply.done:
                found = (found[0], False)  # more of the record is to be read: the next poll's
        else:
            lines = await _record_lines(ctx, session)
            if lines is None:
                return dict(LAUNCHER_FAILED)
            reply = await asyncio.to_thread(turn_of, lines, session.tool, row["prompt"], state[_AFTER], plain, into,
                                            later)
            found = reply.found()
            if row["state"] == "held" and reply.asked and not reply.error:
                # The tail shows the turn with no error for its newest message: words that a held row carries
                # with an error, from a read of the place that this read cannot go on from, are carried no
                # more, as where the place's own read finds a later message in the error's place (`_carried`;
                # audit 55c's F4). What else the row kept of the place's read is as it was, and a row still
                # `sent` keeps its words, as at any poll.
                state = _wordless({"state": state})["state"]
        if held and reply.since:  # past its hour, and words that he added to its turn since bring that turn's end
            return {"outcome": "followed"}
        gained = got is not None and bool(got.lines)
        rests = rests and not gained  # (it wrote on since that was asked)
        if waits:
            now = ctx.clock.now()
            away = now - state.get("polled", now)
            state = {**state, "polled": now, _INTO: now if gained else state[_INTO] + (away if away > AWAY_S else 0)}
        if reply.opening is not None and not answered:
            more = {} if reply.over and reply.said is None else {"more": {**state, _INTO: ctx.clock.now()}}
            return {"outcome": "completed", "content": reply.opening, **more}  # (none where it ended the turn)
        if later is not None and reply.said is None and not reply.error and (
                reply.done or ((reply.since or reply.given) and (reply.over or rests))):
            return {"outcome": "followed"}
        # (not by the tail alone of words that an earlier poll saw taken: it may not reach back to them)
        if into and (waits or got is not None) and reply.said is None and not reply.error and (
                reply.passed >= PASSED_MOST or rests):
            return {"outcome": "untaken"}
        if reply.heard > 1 and _still_sent(ctx.db, reply.since):  # what was said to that one goes first
            return {"outcome": "pending", "state": {**state, "seen": None}}
        content, over = (None, False) if found is None else found
        erred, status = over is not False and reply.erred(), reply.status
        if erred and reply.done:  # the next prompt follows the error: the record says that the turn is over
            return _errored(state, status, content)
        if erred:
            # An error the record's last word: the turn's end once it is seen again with the session at rest,
            # as below. The version is the count of the turn's errors, and nothing of any.
            version, timestamp = f"{_ERRED}:{reply.errors}", None
        elif not (content or "").strip() or over is False:
            return {"outcome": "pending", "state": {**state, "seen": None}}
        elif over:
            return {"outcome": "completed", "content": content}
        else:
            version, timestamp = hashlib.sha256(content.encode("utf-8", "replace")).hexdigest()[:MARK_HEX], None
    else:
        said = await read_output(ctx.cfg, ctx.run, session, None)
        if said.outcome != "read":
            return dict(LAUNCHER_FAILED)
        if said.timestamp is None or said.timestamp == state.get("at") or not (said.content or "").strip():
            return {"outcome": "pending", "state": {**state, "seen": None}}
        content, version, timestamp = said.content, said.version, said.timestamp
    now, seen = ctx.clock.now(), state.get("seen")
    if not (isinstance(seen, list) and len(seen) == 3 and seen[:2] == [version, timestamp]):
        return {"outcome": "pending", "state": {**state, "seen": [version, timestamp, now]}}
    if not _listed_at_rest(ctx, session, seen[2]):
        return {"outcome": "pending", "state": state}
    return _errored(state, status, content) if erred else {"outcome": "completed", "content": content}


def _errored(state: dict, status: int | None, content: str | None) -> dict:
    """The poll's answer for a turn that ended in an error (`_own_poll`; CC-212): its `state`, the row's to keep;
    the error's HTTP `status` only where one was read; and as its `content` what the turn said before the error,
    only where it said anything."""
    said = {"content": content} if isinstance(content, str) and content.strip() else {}
    return {"outcome": "errored", "state": state, **({} if status is None else {"status": status}), **said}


def _listed(ctx: Context, row: sqlite3.Row) -> Session | None:
    """The catalog's row now of the session that the send of `row` went to; None where it lists none."""
    return None if ctx.catalog is None else ctx.catalog.session(row["session_id"])


def _settled(ctx: Context, row: sqlite3.Row, baseline: dict) -> dict:
    """What the send's row keeps of `baseline` once it is settled, and at each poll after that: none of the
    words that its polls carried (`_wordless`), and, for a send that is read for no status (`_plain`, by its chat
    and by the catalog's row of its session now, a session that the catalog lists no more among them), none of
    the status either (`_statusless`)."""
    kept = _wordless(baseline)
    return _statusless(kept) if _plain(ctx, row, _listed(ctx, row)) else kept


def _carried(ctx: Context, row: sqlite3.Row, baseline: dict) -> dict:
    """What a row held for want of a reply keeps of `baseline` between two polls, and at its hour: what a settled
    row keeps (`_settled`), with one exception (audit 55b's P1). While what the polls made of the turn has an
    error for its newest message, and the row is one that is polled again (`_LATE`), the words that the turn
    said before the error stay, no more of them than any poll carries: the error is taken for the turn's end
    only at a later poll (`_own_poll`), and that poll reads no words anew, so that without them the words would
    never join the chat (`_turn_erred`). They leave the row when the error is said and they are posted, when a
    later message of the turn takes the error's place, when the send is let go, and a day after the send, when
    the row is read no more (`_words_past_their_day`). Words with no error read yet are not kept: they leave
    the row here, at its hour or at a held row's poll, as any held row's do (the coordinator's rulings of
    2026-12-18, 14:50 and 15:38), and no status is ever kept by this."""
    kept = _settled(ctx, row, baseline)
    state = baseline.get("state") if isinstance(baseline, dict) else None
    reply = state.get(_REPLY) if isinstance(state, dict) else None
    if not (isinstance(reply, dict) and reply.get("error") is True and isinstance(reply.get("said"), str)
            and baseline.get(_LATE) is True):
        return kept
    return {**kept, "state": {**kept["state"], _REPLY: {**kept["state"][_REPLY], "said": reply["said"]}}}


def _words_past_their_day(ctx: Context, now: float) -> None:
    """The words that a held row still carries of a turn whose error was never taken for its end (`_carried`), or a
    row that is read on (`_read_on`) of one whose end never came, dropped once the row is read no more, LATE_REPLY_S
    after its send: a session's words lie in the store no longer than that."""
    with txn(ctx.db):
        ctx.db.execute("UPDATE conductor_sends SET baseline = json_remove(baseline, '$.state.reply.said') "
                       "WHERE state IN ('held', 'replied') AND sent_at < ? AND CASE WHEN json_valid(baseline) THEN "
                       "json_type(baseline, '$.state.reply.said') END = 'text'", (now - LATE_REPLY_S,))


def _plain(ctx: Context, row: sqlite3.Row, session: Session | None) -> bool:
    """Whether the send of `row` is read for nothing of an error but that it ended the turn (C1.6; CC-212): its
    chat is Positron's as the store holds it, or the store holds no chat for it, which the gateway can then not
    tell; or `session`, the catalog's row of its session now, is Positron's, by its group or its host
    (`is_positron`), whatever the chat still says, or the catalog lists no such session, which the gateway can
    not tell either. Only a chat and a session that both say otherwise are read for a status."""
    chat = get_item(ctx.db, row["chat_id"])
    host = "" if session is None else session.host
    return chat is None or chat["positron"] is not False or is_positron(session, host, ctx.cfg.positron_hosts)


def _error_line(ctx: Context, row: sqlite3.Row, status: object) -> tuple[str, int | None]:
    """John's line for the send of `row`, whose turn ended in an error, and the status that the line says, None
    where it says none (C11.4; CC-212): `Sent; the session's turn ended in an error`, and with a status that the
    poll gave `Sent; the session's turn ended in an error (HTTP {status})`. A Positron chat's line, that of a
    chat that the store does not hold, and that of a send whose session the catalog lists as Positron's now or
    lists no more (`_plain`), says no status whatever the poll gave: the fixed line alone (C1.6). Read in the
    caller's transaction, or with nothing awaited before it."""
    status = None if _plain(ctx, row, _listed(ctx, row)) else _http_error(status)
    if status is None:
        return DELIVERY[("held_no_reply", "turn-error")], None
    return vocab_line(DELIVERY[("held_no_reply", "turn-error-status")], ctx.cfg.tz, status=status), status


async def _other_writer(ctx: Context, session_id: str) -> str | None:
    """Whether a writer of the discussion route stands before a send of the direct route into the session
    `session_id`, and which: None for none, else the cause, for the log. One writer at a time (C8.6; John's decision
    of 2026-11-15 as the coordinator's ruling 22 builds it; S2 of phase 2E's whole-branch review): the director reads
    bare words typed while a turn of the session waits as that turn's own send, and holds a turn that is waiting
    for its reply when another line reaches the transcript, so the direct route types nothing into a session that a
    discussion binds while

    - any turn of the session's discussions is `received`, `submitting` or `waiting` in the director's store, a
      Discord turn's as much as the inbox's (`turn`); or
    - a message of John's that the gateway carries to one of them is in its hold, `sending` or `saved` and the
      director's store does not show its turn yet (`own`).

    The session is one that a discussion binds where the chat that the store holds for it names a binding, as the
    engine keeps it from the director's store: a chat that binds none is read nothing for, and its sends go as they
    always did. The copy's marker `handover` is not read: the rule holds with it and without, since a declared
    poll's label, a steward call and a No, then chat's text are typed into a bound session under either copy, and
    the director's reading of bare words is older than the handover. The director's store is read now, in one
    read off the event loop (`Sources.discussions`), under the session's lock, which the discussion route's submit
    takes too, and the gateway's own messages after it with nothing awaited between that and the call of agent-deck
    but the transaction that keeps the baseline. A store that cannot be read, and a context with no sources, says
    nothing of the turns: the send is held (`unread`), which is the safe side."""
    chat = get_item(ctx.db, f"chat:{session_id}")
    if chat is None or chat["chat"] is None or chat["chat"]["binding"] is None:
        return None
    read = None if ctx.sources is None else await ctx.sources.discussions()
    if read is None:
        return "unread"
    discussions, turns = read
    mine = {found.id for found in discussions if found.identity.get("session") == session_id}
    theirs = {turn.event: turn.state for turn in turns if turn.discussion in mine}
    if any(state in _UNSETTLED_TURNS for state in theirs.values()):
        return "turn"
    carried = ctx.db.execute(
        "SELECT source_key FROM messages WHERE chat_id = ? AND json_extract(data, '$.from') = 'john' "
        "AND json_type(data, '$.binding') = 'text' AND json_extract(data, '$.delivery.state') IN "
        "(SELECT value FROM json_each(?))", (chat["id"], json.dumps(_ON_ITS_WAY))).fetchall()
    return "own" if any(row["source_key"].removeprefix("turn:") not in theirs for row in carried) else None


def _still_its(current: Session | None, attempt: _Send) -> str | None:
    """Whether `current`, the catalog's row of the session read again under the lock, is still the session that the
    write `attempt` was accepted for (C8.6): None when it is, else the code of the refusal. The catalog must list it,
    neither deleted nor in error; on the host that the write was accepted for, when it names one; and, for a write
    accepted for a conductor, as hera's own row that names, by its own word (`conductor_name_of`), that conductor,
    compared as both are served, sanitized, since a chat keeps its conductor's name so. Else `session_changed`, and a
    row that is still the session's but stopped `session_stopped`."""
    if current is None or current.status in ("deleted", "error"):
        return "session_changed"
    if attempt.host is not None and current.host != attempt.host:
        return "session_changed"
    if attempt.conductor is not None:
        named = conductor_name_of(current)
        if named is None or sanitize(named) != sanitize(attempt.conductor):
            return "session_changed"
    return "session_stopped" if current.status == "stopped" else None


def _baselined(ctx: Context, send_id: str, attempt: _Send, baseline: dict,
               wanted: Callable[[sqlite3.Connection], bool] | None = None, *, own_way: bool = False) -> str | None:
    """In one transaction, just before agent-deck is called, and only while the send's row is still `sending`, so
    that a send settled meanwhile is never made; while its write is still `wanted`, read in this transaction, so that
    nothing is typed for a write settled while the send waited for the session's lock (the review of Task 35c); and
    while the copy still allows it, the three routes' one check made again (`router.writable_copy`: the kill switch,
    the breaker, the copy's files and the path's pause), so that a switch set while the copy took the session's
    identity and its snapshot, each up to the launcher's 30 s, stops the send (M19 of the whole-branch review), the
    paths that a failed files check pauses kept: the chat's fresh-context divider (`_fresh_context`), and the row's
    baseline, the identity and the snapshot's state, which a cut-off row's settle reads as the send having gone so far
    that it may have been typed. None for a send still to be made, else the code of its refusal: `not_sent`, or
    `router_drift` for the copy and the path. A send by the gateway's own way (`own_way`) is checked again against
    the kill switch and the breaker alone, no copy carrying it."""
    with txn(ctx.db):
        if ctx.db.execute("SELECT 1 FROM conductor_sends WHERE send_id = ? AND state = 'sending'",
                          (send_id,)).fetchone() is None:
            return "not_sent"
        if wanted is not None and not wanted(ctx.db):
            log_event("conductor.not_wanted", send=send_id, op=attempt.op)
            return "not_sent"
        try:
            if own_way:  # no copy carries it: the kill switch and the breaker alone are read again (J84)
                ctx.switches.check_writes(ctx.clock.now())
            else:
                writable_copy(ctx, ctx.clock.now(), path="conductor")
        except GatewayError as refusal:  # caught here, so that a pause the files check wrote is committed
            log_event("conductor.refused_at_send", send=send_id, op=attempt.op, code=refusal.code)
            return "router_drift" if refusal.code == "router_drift" else "not_sent"
        _fresh_context(ctx, attempt, baseline["identity"].get("thread"), ctx.clock.now())
        ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ?",
                       (json.dumps(baseline, ensure_ascii=False), send_id))
    return None


async def _identity(ctx: Context, copy_dir: Path, session: Session) -> dict | None:
    """The session's identity as the copy's `direct_threads.identity_for` makes it from agent-deck's own row of the
    session (the launcher's `identity`, C8.3), or None when the launcher fails or names another session: the one
    reader of it (`readers.transcripts.identity_for`), by the context's configuration and runner."""
    return await identity_for(ctx.cfg, ctx.run, copy_dir, session)


def _outcome(result: RunResult, send_id: str) -> tuple[str, str | None]:
    """What agent-deck 1.16.40's answer (read first for 1.16.38) makes of a send (C8.6; see the module's docstring), as
    (state, code): `sent` by its exit 0 with `success`, no tag and either `submitted`, code None, or `delivery`
    `queued`, code `queued`, a line that a working Claude session queued for the end of its turn; `refused` for a
    program that could not be started, `not_sent`, and for a refusal before typing, its code saying why (`_untyped`);
    and `uncertain` otherwise. Nothing of its stdout but `success`, `submitted`, `tagged`, `delivery`, `error` and
    `code` is read."""
    if result.timed_out:
        return "uncertain", None
    if result.code is None:  # the program could not be started: nothing was typed
        return "refused", "not_sent"
    reply = result.data if isinstance(result.data, dict) else {}
    if result.code == 0 and reply.get("success") is True:
        if reply.get("tagged") is True:
            log_event("send.tagged", send=send_id)
        elif reply.get("tagged") is False and reply.get("submitted") is True:
            return "sent", None
        elif reply.get("tagged") is False and reply.get("delivery") == _QUEUED:
            return "sent", _QUEUED
        return "uncertain", None
    code = _untyped(result.code, reply)
    if code is None:
        return "uncertain", None
    log_event("send.not_typed", send=send_id, delivery=reply.get("delivery"))  # one of `_untyped`'s, or none
    return "refused", code


def _untyped(code: int, reply: dict) -> str | None:
    """Whether agent-deck's `reply` to a send that failed with the exit `code` is positive evidence that it typed
    nothing, as agent-deck 1.16.40's own queue worker reads it (read first for 1.16.38; the coordinator's rulings on
    Task 40, in 40d, and on Task 40d), and if so why, as C8.6 reads it for John's line: None for no such evidence, else
    the refusal's code. Its JSON error, `success` false, whose `delivery` is one that it gives only before its first
    batch of keys, whatever its error: `composer_blocked`, `working` when its error is the input prompt's guard's, no
    input prompt showing, else `menu`, a draft or a composer that it cannot read; `target_busy` and
    `acceptance_refused`, `working` (the session's send lock held, a Codex turn's acceptance not established). Or, with
    its `error` text, a `menu_open` refusal before the first batch, its error ending `no keys typed`: `menu`. Or, with
    the exit REFUSED_EXIT, an error that names its `code` and no `delivery`, as it refuses a session it cannot find
    before the send is begun: `not_sent`. Any other `delivery` it reports is a send begun, which may have typed; a flag
    that it refuses exits 2 with its usage and no JSON; and a panic that it does not recover exits 2 too, with no JSON
    error, or after a reply it printed."""
    if reply.get("success") is not False:
        return None
    error = reply.get("error") if isinstance(reply.get("error"), str) else None
    if reply.get("delivery") == _COMPOSER_BLOCKED:
        return "working" if error is not None and error.endswith(_NO_PROMPT) else "menu"
    if reply.get("delivery") in _BUSY_DELIVERIES:
        return "working"
    if error is None:
        return None
    if reply.get("delivery") == _MENU_OPEN:
        return "menu" if error.endswith(_NO_KEYS) else None
    if code == REFUSED_EXIT and isinstance(reply.get("code"), str) and "delivery" not in reply:
        return "not_sent"
    return None


def _insert(db: sqlite3.Connection, send_id: str, attempt: _Send, text: str, now: float) -> None:
    """The send's row of `conductor_sends`, in the caller's transaction, `sending`: its prompt the text typed, which a
    poll must match, and the hold and the device of the write that it carries, which its record names after a restart
    too, and its own stamp, `now`, by which prune ages it once its hold is gone (the coordinator's ruling on Task 36, in
    40c); its baseline, the identity and the snapshot's state (§7.5), is kept in it later (`_baselined`), and with it
    the request that a poll gives (`_learned`)."""
    db.execute("INSERT INTO conductor_sends (send_id, session_id, chat_id, message_id, item_id, op, prompt, baseline, "
               "sent_at, state, reply_message_id, hold_id, device_id, created_at) "
               "VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'sending', NULL, ?, ?, ?)",
               (send_id, attempt.session_id, attempt.chat_id, attempt.message_id, attempt.item_id, attempt.op, text,
                attempt.hold_id, attempt.device_id, now))


def _record(ctx: Context, send_id: str | None, attempt: _Send, state: str, code: str | None, now: float,
            idle_enter: bool = False) -> None:
    """The `conductor-send` record of a send, in the caller's transaction: its ids, the op and the hold, the outcome and
    its code, never text (§12.9); no send's id for a message of John's that no send was made for
    (`settle_cut_off_message`); and `idle_enter` true where the gateway sent an Enter of its own to a Pi session's
    idle dialog after it (C8.17)."""
    append_audit(ctx.db, audit_body("conductor-send", now, device_id=attempt.device_id, message_id=attempt.message_id,
                                    send_id=send_id, session_id=attempt.session_id, chat_id=attempt.chat_id,
                                    target=attempt.item_id or attempt.chat_id, send_op=attempt.op,
                                    hold_id=attempt.hold_id, state=state, code=code,
                                    **({"idle_enter": True} if idle_enter else {})), now)


def _settle(ctx: Context, send_id: str, attempt: _Send, state: str, code: str | None, now: float, *,
            remote_unproven: bool = False, idle_enter: bool = False) -> dict:
    """A send's outcome written in one transaction: its row, with its `sent_at` when it was sent, and what its end
    writes (`_ended`), John's line saying that the outcome may be unconfirmed while `remote_unproven`; a refusal's row
    keeps the baseline it had, none when the refusal came before it. A row that `settle_cut_off` settled meanwhile
    keeps what that gave it, which is returned."""
    with txn(ctx.db):
        if not _move(ctx.db, send_id, state, now if state == "sent" else None):
            log_event("conductor.cut_off_before", send=send_id)
            row = ctx.db.execute("SELECT state FROM conductor_sends WHERE send_id = ?", (send_id,)).fetchone()
            return {"state": row["state"], "code": None, "send_id": send_id}
        _ended(ctx, send_id, attempt, state, code, now, remote_unproven=remote_unproven, idle_enter=idle_enter)
    return {"state": state, "code": code, "send_id": send_id}


def _move(db: sqlite3.Connection, send_id: str, state: str, sent_at: float | None) -> bool:
    """In the caller's transaction: the send's row moved out of `sending` to `state`, and whether this call moved
    it, so that a send is settled once, by its own call or by `settle_cut_off`."""
    return db.execute("UPDATE conductor_sends SET state = ?, sent_at = ? WHERE send_id = ? AND state = 'sending'",
                      (state, sent_at, send_id)).rowcount == 1


def _ended(ctx: Context, send_id: str | None, attempt: _Send, state: str, code: str | None, now: float, *,
           recorded: str | None = None, remote_unproven: bool = False, idle_enter: bool = False) -> None:
    """In the caller's transaction, once the send's row is settled, or for a message of John's that no send's row names
    (`send_id` None, `settle_cut_off_message`): its record, its code `recorded` when given, else `code`; John's message
    that it carries, given the delivery its outcome makes (`_johns_outcome`); and the turn of its chat, the agent's
    while a send to it waits for its reply."""
    _record(ctx, send_id, attempt, state, recorded or code, now, idle_enter)
    _johns_outcome(ctx, attempt, state, code, now, remote_unproven)
    _turn_follows(ctx, attempt.chat_id, now)


def _turn_of(db: sqlite3.Connection, chat_id: str) -> str:
    """The chat's turn as its sends make it (C1.2): the agent's while a send to it waits for its reply, else John's. A
    command waits for none, whatever agent-deck said (`withdrawal.AWAITS_REPLY`). Nor does a send into whose turn later
    words of his went that have their answer: it has that turn's end to come (CC-235)."""
    waiting = db.execute(
        f"SELECT 1 FROM conductor_sends AS one WHERE chat_id = ? AND {AWAITS_REPLY} AND "
        "NOT EXISTS (SELECT 1 FROM conductor_sends AS later WHERE later.session_id = one.session_id AND later.rowid > "
        "one.rowid AND later.state = 'replied' AND json_extract(CASE WHEN json_valid(later.baseline) THEN "
        f"later.baseline END, '$.state.{_INTO}') IS NOT NULL) LIMIT 1",
        (chat_id,)).fetchone() is not None
    return "agent" if waiting else "john"


def _awaits_reply(db: sqlite3.Connection, send_id: str) -> bool:
    """Whether the send waits for its reply: no command does (`withdrawal.AWAITS_REPLY`; CC-252)."""
    return db.execute(f"SELECT 1 FROM conductor_sends WHERE send_id = ? AND {AWAITS_REPLY}",
                      (send_id,)).fetchone() is not None


def _asked_in(baseline: dict) -> bool:
    """Whether the record had shown the send's prompt by the poll that kept `baseline` (`Reply.kept`)."""
    state = baseline.get("state")
    return isinstance(state, dict) and Reply.of(state.get(_REPLY)).asked


def _turn_follows(ctx: Context, chat_id: str, now: float) -> None:
    """In the caller's transaction, once a send's outcome or its reply's end is written: the stored chat's turn as its
    sends now make it (`_turn_of`), and its `parked` as John's turns now leave it, a chat done for now no longer parked
    once his turn was refused or ended held with no reply to come (`discussion.still_parked`; the coordinator's ruling
    on Task 33, in 35c)."""
    chat = get_item(ctx.db, chat_id)
    if chat is None or chat["chat"] is None:
        return
    turn, parked = _turn_of(ctx.db, chat_id), still_parked(ctx.db, chat)
    if (chat["chat"]["turn"], chat["chat"]["parked"]) != (turn, parked):
        out = copy.deepcopy(chat)
        out["chat"].update(turn=turn, parked=parked)
        put_item(ctx.db, out, now, ctx.tag_key)


def _fresh_context(ctx: Context, attempt: _Send, thread: str | None, now: float) -> None:
    """In the caller's transaction: a `fresh-context` divider in the stored chat of the send `attempt` when `thread`,
    the session's `claude_session_id` as the identity of this send names it, is not the conversation that the last send
    to the session took its identity in, both known (§7.7, UX-9): the conductor route binds no identity, so the divider
    is how John sees that the session no longer holds what was said before. It is keyed by that last send, so that one
    change is drawn once, however many sends meet it, and it stands at `_divider_at`."""
    last = ctx.db.execute("SELECT send_id, baseline FROM conductor_sends WHERE session_id = ? AND baseline IS NOT NULL "
                          "ORDER BY rowid DESC LIMIT 1", (attempt.session_id,)).fetchone()
    if last is None:
        return
    before = json.loads(last["baseline"])["identity"].get("thread")
    if before is None or thread is None or before == thread:
        return
    key = f"fresh-context:{last['send_id']}"
    chat = get_item(ctx.db, attempt.chat_id)
    if chat is None or stored_message(ctx.db, key) is not None:
        return
    divider = blank_message(attempt.chat_id, None, "other", _divider_at(ctx, attempt) or ts(now))
    divider["divider"] = _DIVIDER
    put_message(ctx.db, divider, now, key, chat["positron"])


def _divider_at(ctx: Context, attempt: _Send) -> str | None:
    """The time of the divider that the send `attempt` draws, when it carries a message of John's: that message's
    time, a millisecond before it, so that the divider stands before his message in C2.2's order by `at` whoever reads
    it, his message having been written at its acceptance, before the send (the coordinator's ruling on Task 34). None
    for a send that carries none, whose divider is drawn at the send."""
    if attempt.message_id is None or attempt.device_id is None:
        return None
    message = stored_message(ctx.db, turn_key(write_event(ctx.db, attempt.device_id, attempt.message_id)))
    return None if message is None else ts(parse_ts(message["at"]) - _BEFORE_S)


# John's message by the conductor route (C3.4, C2.2, C11.4): the executor of the chat's `conductor` route.

async def send_message(ctx: Context, chat: dict, message: dict, *, own_write: bool = False) -> dict | None:
    """Send John's `message`, `sending` as its applier left it, to the session of `chat`, any session that the catalog
    lists, on the host and for the conductor, if any, that the chat names (`send`), and return the message's delivery
    as the send left it (`delivery_of`), None for a message no longer stored. The send writes it, with its outcome, on
    the message while that is still `sending` and on its row of `answers`, unless that row is a held Chat's
    (`_johns_outcome`). `own_write` marks the send as following the gateway's own write into the session, a No, then
    chat's whose text R8 did not type, so that its reply is never `after_other_input` (C3.3)."""
    return await _send_johns(ctx, chat, message, "message", own_write=own_write)


async def send_again(ctx: Context, chat: dict, message: dict) -> dict | None:
    """Send again of a message that the direct route held (C3.4, CC-20, §7.7): John's new `message`, stored under
    its `resend_id` with the text of the message that it sends again and `sending` as its applier left it, sent by
    the direct route to the session's current conversation, with a fresh identity and a fresh baseline, as any send
    takes them (`send`), its row and its record op `resend`; and the message's delivery as the send left it, the
    direct route's (C2.2), None for a message no longer stored. A Send again that its acceptance settled for its
    discussion never comes here: it is sent again as a turn of that discussion, by R2 (`api.chats._sender`; John's
    decision of 2026-11-14); one of a discussion's turn whose chat ends, at the tap, with a message that the
    director does not hold comes here as a first send does (`api.chats._resend_route`; John's decision of
    2026-11-15)."""
    return await _send_johns(ctx, chat, message, "resend")


async def _send_johns(ctx: Context, chat: dict, message: dict, op: str, *, own_write: bool = False) -> dict | None:
    """John's `message` sent once for his write `op`, `message` or `resend`, into the session of `chat` on the host and
    for the conductor, if any, that the chat names, under the hold that its row of `answers` names, and its delivery as
    the send left it, None for a message no longer stored. The send is the message's writer's, the pseudo device's for a
    reply from a notification (`receipts.writer_of`). The conductor that the chat was accepted for is read by
    the one evidence rule (`conductor_name_of`): a chat on hera whose asker names one, since a chat's asker keeps
    whatever name its session's row carried, a remote's row and an empty name among them, and a remote's session, or
    one named by no text, is no conductor's for the check under the lock (`_still_its`)."""
    asker = chat["asker"]
    conductor = (asker["conductor"] or None) if asker["host"] == HERA else None
    await _send(ctx, chat["chat"]["session_id"], message["text"], chat_id=chat["id"], op=op, item_id=None,
                message_id=message["message_id"], device_id=writer_of(message), hold_id=_hold_of(ctx.db, message),
                conductor=conductor, host=asker["host"], own_write=own_write)
    stored = stored_message(ctx.db, turn_key(event_of(ctx.db, message)))
    return None if stored is None else stored["delivery"]


def sent_again(db: sqlite3.Connection, chat_id: str, message_id: str | None) -> bool:
    """Whether a Send again of the chat's message `message_id` stands (C3.4): a row of `answers`, op `resend`, on the
    chat names the message as its `resend_of`, and its hold was neither undone nor dropped, which marks the row
    (`give_back`). While one stands, held, sent or ended any other way, the original offers no Send again, whoever
    writes the message: the call that would accept a second (`api.chats._resend`), and the engine, which shapes a
    discussion turn's message again from R2's row, where a turn held before its send always offers it
    (`engine._register_chat`). The row outlives its month for as long as the chat stores the message that it names
    (`store.prune`), so that a Send again stands for as long as its original can be shaped. Never for no message
    id."""
    if message_id is None:
        return False
    return db.execute(
        "SELECT 1 FROM answers WHERE op = 'resend' AND target = ? AND CASE WHEN json_valid(payload) THEN "
        f"json_extract(payload, '$.resend_of') = ? AND json_extract(payload, '$.{_GIVEN_BACK}') IS NULL END LIMIT 1",
        (chat_id, message_id)).fetchone() is not None


def give_back(db: sqlite3.Connection, hold_id: str) -> None:
    """In the caller's transaction: the Send again that the hold `hold_id` held marked as ended with no effect, undone
    or dropped, on its row of `answers`, so that it no longer stands (`sent_again`) and its original offers Send again
    once more (C3.4). The mark is the row's own, since a hold's row is pruned long before the row of a chat still in
    the stream."""
    db.execute(f"UPDATE answers SET payload = json_set(payload, '$.{_GIVEN_BACK}', json('true')) WHERE hold_id = ? AND "
               "op = 'resend' AND json_valid(payload)", (hold_id,))


def _hold_of(db: sqlite3.Connection, message: dict) -> str | None:
    """The hold that carried John's `message`, as its row of `answers` names it (`_johns_write`), a held Chat's for a
    No, then chat's message; None for none."""
    bound = _johns_write(db, message)
    return None if bound is None else bound["hold_id"]


def _johns_write(db: sqlite3.Connection, message: dict) -> sqlite3.Row | None:
    """The row of `answers` of John's write that carries `message`, a message's or a Send again's, or the held Chat's
    whose No, then chat wrote it (C3.3), with its `op` and its `hold_id`, under the message's writer
    (`receipts.writer_of`); None for none."""
    return db.execute("SELECT op, hold_id FROM answers WHERE device_id = ? AND answer_id = ? AND op IN ('message', "
                      "'resend', 'chat')", (writer_of(message), message["message_id"])).fetchone()


def _rides_held_chat(db: sqlite3.Connection, device_id: str, message_id: str) -> bool:
    """Whether John's message `message_id` is a No, then chat's, its row of `answers` the held Chat's (op `chat`), which
    keeps the held Chat's receipt for a replay (C3.1): its delivery is then kept on the message alone (C3.3)."""
    return db.execute("SELECT 1 FROM answers WHERE device_id = ? AND answer_id = ? AND op = 'chat'",
                      (device_id, message_id)).fetchone() is not None


def settle_cut_off_message(ctx: Context, chat_id: str, message: dict, now: float) -> bool:
    """John's `message` in the chat `chat_id`, a message's or a Send again's, or a No, then chat's, `sending` by this
    route when the gateway stopped, settled at the gateway's startup, never sent (§4.7, UX-16); and whether it was
    settled here. One that a send's row names is that row's, which `settle_cut_off` settles with it, and is left as it
    is. One that none names was cut off between its applier's write and its send's row, which `_send` writes before
    anything is awaited, so that only a crash leaves it, and agent-deck was never called for it: it is settled as
    `_cut_off` settles a send cut off before its baseline, in one transaction (`_ended`): `refused`, `not_sent`, `Not
    sent`, on the message and its row of `answers`, the chat's turn and its `parked` following, and the
    `conductor-send` record, its code `cut_off`, naming the write's op, its hold and the device, the message's writer
    (`receipts.writer_of`), and no send. A No, then chat's, whose row of `answers` is the held Chat's (op `chat`), is
    held with Send again, `held_unsent`, `Held: nothing sent`, on the message alone, since the
    dialog it answered has closed and John's text was never typed (C3.3). A message no longer `sending` is left as it
    is."""
    key, writer = turn_key(event_of(ctx.db, message)), writer_of(message)
    db = ctx.db
    with txn(db):
        stored = stored_message(db, key)
        named = db.execute("SELECT 1 FROM conductor_sends WHERE message_id = ? AND device_id = ? LIMIT 1",
                           (message["message_id"], writer)).fetchone()
        if stored is None or (stored["delivery"] or {}).get("state") != "sending" or named is not None:
            return False
        chat = get_item(db, chat_id)
        session_id = None if chat is None or chat["chat"] is None else chat["chat"]["session_id"]
        bound = _johns_write(db, message)
        op, hold_id = ("message", None) if bound is None else (bound["op"], bound["hold_id"])
        attempt = _Send(session_id, chat_id, op, None, message["message_id"], writer, hold_id)
        code = "session_changed" if op == "chat" else "not_sent"  # a No, then chat's: held with Send again
        _ended(ctx, None, attempt, "refused", code, now, recorded="cut_off")
    log_event("conductor.cut_off", chat=chat_id, message=message["message_id"], op=op, state="refused")
    return True


def delivery_of(state: str, code: str | None, now: float, tz: str, *, remote_unproven: bool) -> tuple[dict, str | None]:
    """The delivery of John's message after a direct-route send whose outcome is `state` and `code`, settled at `now`,
    and the code its row of `answers` keeps (C8.6, C2.2, C11.4): `sent`, `Sent; no reply matched yet`, or for a line
    that a working Claude session queued `Queued; the session is working`, each saying that the outcome may be
    unconfirmed while `remote_unproven`; `sent` too for his `/goal-resume` that the gateway follows (RESUMES), whose
    row stays `uncertain`, since no reply is ever matched to a command; `held_uncertain` when the text may have
    landed; `held_unsent`, with Send again,
    for agent-deck's refusals before typing, `Not sent: the session is working` or `Not sent: a menu or a draft is open
    in the session`, and, `Held: nothing sent`, for a session changed at the recheck and for a send that a writer of
    the discussion route stood before (`turn_unsettled`); `session_stopped` for one that the recheck found
    stopped, its time `now` printed in the zone `tz`; and `refused` otherwise, `Answers paused on conductor until you
    approve the refresh` or `Not sent`."""
    if state == "sent":
        variant = ("queued" if code == _QUEUED else "conductor") + ("-remote-unproven" if remote_unproven else "")
        return {**delivery("sent", DELIVERY[("sent", variant)]), "sent_at": ts(now)}, None
    if state == "uncertain" and code == RESUMES:
        return {**delivery("sent", DELIVERY[("sent", "conductor")]), "sent_at": ts(now)}, None
    if state == "uncertain":
        return delivery("held_uncertain", _UNCERTAIN_LINE), None
    if code in _HELD_UNSENT:
        line = DELIVERY[("held_unsent", code if code in _HELD_UNSENT_LINES else None)]
        return {**delivery("held_unsent", line), "resend": True}, code
    if code == "session_stopped":
        stopped = vocab_line(DELIVERY[("session_stopped", "not-sent")], tz, time=ts(now))  # HH:MM in hera's zone
        return delivery("session_stopped", stopped), code
    return delivery("refused", _PAUSED if code == "router_drift" else NOT_SENT_LINE), code


def _johns_outcome(ctx: Context, attempt: _Send, state: str, code: str | None, now: float,
                   remote_unproven: bool = False) -> None:
    """In the caller's transaction: John's message that the send carries, if any, given the delivery of the send's
    outcome (`delivery_of`), on the message and on its row of `answers`, while the message is still `sending`, as its
    applier left it; a message settled meanwhile keeps what it was given, and its row of `answers` with it. A No, then
    chat's message keeps its delivery on the message alone (`_rides_held_chat`). Where the delivery says that a
    message which parked its chat did not reach the session, the chat comes back (`discussion.back_undelivered`)."""
    if attempt.message_id is None or attempt.device_id is None:
        return
    given, kept = delivery_of(state, code, now, ctx.cfg.tz, remote_unproven=remote_unproven)
    key = turn_key(write_event(ctx.db, attempt.device_id, attempt.message_id))
    stored = stored_message(ctx.db, key)
    if stored is not None and (stored["delivery"] or {}).get("state") != "sending":
        log_event("conductor.settled_elsewhere", chat=attempt.chat_id, message=attempt.message_id)
        return
    _give(ctx, attempt.chat_id, attempt.device_id, attempt.message_id, stored, given, kept, now)


def _give(ctx: Context, chat_id: str, device_id: str, message_id: str, stored: dict | None, given: dict,
          kept: str | None, now: float) -> None:
    """In the caller's transaction: the delivery `given`, its code `kept`, on John's message `stored` and its row."""
    if not _rides_held_chat(ctx.db, device_id, message_id):
        record_delivery(ctx.db, device_id, message_id, given, kept, now)
    if stored is not None:
        chat = get_item(ctx.db, chat_id)
        put_message(ctx.db, {**stored, "delivery": given}, now, turn_key(write_event(ctx.db, device_id, message_id)),
                    True if chat is None else chat["positron"])
    # A message that parked its chat and was not sent brings the chat back, for its line to be seen (CC-180)
    back_undelivered(ctx, chat_id, device_id, message_id, given, now)


def not_resumed(ctx: Context, chat_id: str, device_id: str, message_id: str, said: str, now: float) -> None:
    """John's `/goal-resume`, given up (`executors.goalresume`): its message, `sent` till now, says `said` as one that
    may not have gone, with what follows of that: its chat back where it parked it, and for a reply from a
    notification its one line (`notify.policy.say_outcomes`), whose row is asked again."""
    with txn(ctx.db):
        stored = stored_message(ctx.db, turn_key(write_event(ctx.db, device_id, message_id)))
        if stored is None or (stored["delivery"] or {}).get("state") not in ("sent", "replied"):
            return
        _give(ctx, chat_id, device_id, message_id, stored,
              {**stored["delivery"], "state": "held_uncertain", "line": said}, None, now)
        ctx.db.execute("UPDATE answers SET payload = json_remove(payload, '$.lined') WHERE device_id = ? AND "
                       "answer_id = ?", (HA_DEVICE, message_id))
    log_event("conductor.not_resumed", chat=chat_id, message=message_id)
    ctx.bus.notify()


# The steward calls' sends (C3.3, C3.4): More, Drop, Digest and D-n undo.

async def apply_typed(ctx: Context, hold: dict) -> NotSent | None:
    """`HOLD_APPLIERS` of `more`, `drop`, `digest` and `undo-decision`: the steward's own line that the call types, made
    now from its op and its target (`_typed`), sent once (`send`), changing no item (§6.6: More answers nothing, and a
    Drop, a Digest or an undo is the steward's to apply); the outcome is the send's row and record. A call changes no
    item and carries no message, so its hold is all the app is told of it: a hold whose line cannot be made, its
    steward no longer a conductor that the catalog names or its target out of form, types nothing, is logged as
    `conductor.not_typed`, and says so (`NOT_SENT`), and so does one whose send the route refused before anything was
    typed, `refused` whatever its code (the session stopped, gone or changed, no identity or baseline, the copy's or
    the switches' refusal at the call, or agent-deck's own refusal before typing), so that the hold manager drops its
    hold `not_sent` with C11.2's line, never leaving it `applied` (the coordinator's ruling on Tasks 30c and 31, in
    35c; the whole-branch review's F3). A send that was made, or whose text may have landed, leaves the hold
    applied.

    While no copy carries the path the gateway's own way types the line (`own_way_carries`; the coordinator's
    ruling of 2026-12-02 on J99), and a try that it refused before a key is made again, TYPED_RETRY_S after each,
    a whole try under every check each time; only after the last is the hold dropped. A line that was typed is
    never typed again: a try is made again only after a refusal, which types nothing."""
    typed = _typed(ctx, hold)
    if typed is None:
        log_event("conductor.not_typed", hold=hold["hold_id"], op=hold["op"])
        return NOT_SENT
    session_id, text, item_id, steward = typed
    waits = list(TYPED_RETRY_S)
    while True:
        sent = await _send(ctx, session_id, text, chat_id=f"chat:{session_id}", op=hold["op"], item_id=item_id,
                           message_id=None, device_id=hold["device_id"], hold_id=hold["hold_id"], conductor=steward,
                           host=HERA)  # a steward's session is hera's own
        if sent["state"] != "refused":
            return None
        # Refused before a key, nothing typed. Where the gateway's own way made the try, no copy carrying the
        # path, the line is John's still and is tried again, each try a whole one under every check, as an
        # answer's is (C8.21); a copy's refusal, and the switches', drop the hold as ever.
        try:
            own = not steward_path_carried(ctx)
        except GatewayError:  # the kill switch or the breaker since: no try more
            own = False
        if not waits or not own or sent["code"] in _NO_RETRY:
            return NOT_SENT
        log_event("conductor.typed_retry", hold=hold["hold_id"], op=hold["op"], cause=sent["code"])
        await asyncio.sleep(waits.pop(0))


_NO_RETRY = ("router_drift", "writes_disabled", "breaker_tripped")  # refusals that no waiting of the applier's mends


def steward_path_carried(ctx: Context, now: float | None = None) -> bool:
    """Whether an approved copy carries a write of the `conductor` path now (`executors.router.writable_copy`),
    as against the gateway's own way, which carries a steward's lines while none does (`own_way_carries`). The
    kill switch's and the breaker's refusals are raised as they are, for a call's acceptance to answer with."""
    try:
        writable_copy(ctx, ctx.clock.now() if now is None else now, path="conductor")
    except GatewayError as refusal:
        if refusal.code != "router_drift":
            raise
        return False
    return True


def _typed(ctx: Context, hold: dict) -> tuple[str, str, str | None, str] | None:
    """What the hold of a steward call types, made from its op and its target as the call placed them, never kept in
    the process (the coordinator's ruling on Task 34), as (the session, the text, the item it concerns, the steward it
    was accepted for, whose conductor the session must still be under the lock): More and Drop, on
    `stq:<steward>:<q-id>`, type `<q-id> more` and `<q-id> drop` into the session of the conductor named after the
    steward (`conductor_session`), about that question, while that session is the question's own, its asker's, which
    its display digest bound (§4.9); Digest and D-n undo, on the steward's chat `chat:<session>`, type `digest` and
    `D-<n> undo` into that session, the steward named, and for D-n undo the decision `D-<n>` after it, in the hold's
    `note` (`steward_note`). None for a hold whose line cannot be made."""
    op, target = hold["op"], hold["target"]
    if op in _ON_QUESTION:
        kind, _, rest = target.partition(":")
        steward, _, q_id = rest.partition(":")
        session = conductor_session(ctx, steward) if kind == "stq" and q_id else None
        question = None if session is None else get_item(ctx.db, target)
        if question is None or question["asker"]["session_id"] != session.id:  # the question's own session only
            return None
        return session.id, f"{q_id} {op}", target, steward
    session_id = target.removeprefix("chat:")
    steward, _, decision = (hold.get("note") or "").partition(" ")
    if not (target.startswith("chat:") and ids.SESSION_ID.fullmatch(session_id) and STEWARD.fullmatch(steward)):
        return None
    if op == "digest":
        return (session_id, "digest", None, steward) if not decision else None
    return (session_id, f"{decision} undo", None, steward) if ids.DECISION.fullmatch(decision) else None


def steward_note(steward: str, decision: str | None = None) -> str:
    """The `note` of a Digest's or a D-n undo's hold: the steward that the call was accepted for, whose conductor the
    session it types into must still be (`_locked`), and for D-n undo the decision after it, `nix-steward D-4`, both
    in C0.5's form, so that the line is made from the hold alone when it falls due (`_typed`)."""
    return steward if decision is None else f"{steward} {decision}"


# The chat (C1.2, §7.8).

def new_chat(name: str, session: Session, files: StewardFiles | None, now: float) -> dict:
    """The chat that opens the session of the conductor `name` (`shape_conductor_chat`, with the steward's files for its
    topic), begun `now`: `since` set, which the shaper leaves to its caller and the store refuses null (C1.1), and in
    the run that `open` puts it in. `POST /v1/chats`, Chat on a steward question and a first reply to More or Digest
    each make it so."""
    chat = shape_conductor_chat(name, session, steward=files)
    chat["since"] = ts(now)
    chat["stream"] = stream_of(chat)
    return chat


def empty(chat: dict, now: float) -> dict:
    """`chat`, as a copy, as a call that makes it leaves it (C3.4): holding no message and out of the stream until John
    sends in it or the agent writes, `since` `now`, state `done_for_now` with no reason, which tells it apart from a
    chat that John put down by Done for now, no `stream`, and John's turn. John's message brings it into its run when
    it goes `sending` (`api.chats._apply_message`; the plan's decision 6), so that an Undo leaves it empty."""
    out = copy.deepcopy(chat)
    out.update(since=ts(now), state="done_for_now", stream=None, reason=None)
    out["chat"]["turn"] = "john"
    return out


def made_chat(session: Session, files: StewardFiles | None, now: float, *, binding: str | None,
              positron_hosts: tuple[str, ...]) -> dict:
    """The chat of `session`, a session that the catalog lists, as its one maker makes it (C1.2, C3.4), for the call
    that opens it (`session_chat`), for the fold of a prose question (`engine._fold_prose`) and for a stored chat
    that follows the catalog (`following`) alike: a conductor's or a steward's own session, by the one evidence rule
    (`conductor_name_of`), as its conductor (`new_chat`, with `files`, the steward's, for its topic), so that a
    steward's chat names its steward whoever makes it and the grammar check of text bound for a steward finds it
    (design §7.4 step 6, SEC-1); any other session's by `shape_session_chat`, its route by C1.2's rule
    (`shape.chats.chat_route`): `discussion` with `binding`, the discussion bound, else `conductor`, the direct
    route."""
    name = conductor_name_of(session)
    if name is not None:
        return new_chat(name, session, files, now)
    return shape_session_chat(session.id, session, host=session.host, route=chat_route(binding, True), binding=binding,
                              positron_hosts=positron_hosts)


def asking(readings: dict | None, session_id: str | None) -> bool | None:
    """Whether the session `session_id` stands in a call's dialog, by `readings`, the reader's reading of each
    session with its time (`readers.pinative.PiNative.readings`, of a Pi, a Claude or a Codex session): True
    where its reading shows a call pending, its question's box, a goal draft's dialog, pi-warden's or a limit's
    menu, into which typed text would go; but False for a call that pi-warden held (`readers.wardenheld`), which
    opens no box and waits for a message, and for a message that suggests replies (`suggested`; CC-234), which is
    no box either (AT_PROMPT), and for a reading that shows no call pending; and None where nothing is
    known: no readings, none of this session, or one that proves nothing. The direct route refuses a send by
    this (`_own_way`, `menu`), and the session's chat says so beforehand by it (`under_question`)."""
    got = None if readings is None else readings.get(session_id)
    if got is None:
        return None
    reading = got[0]
    if reading.state == "pending":
        # A call that pi-warden held, and a message that suggests replies, are pending with no box open: the
        # session is at its prompt, and takes a message
        return not isinstance(reading.asked, AT_PROMPT)
    return False if reading.state == "none" else None


def readings_of(ctx: Context) -> dict | None:
    """The readings that the gateway's reader keeps now, for `asking`; None with no reader, and for a reader that
    cannot say: a chat is then as it was."""
    try:
        return None if ctx.pinative is None else ctx.pinative.readings()
    except Exception:
        return None


def asking_of(ctx: Context, session_id: str | None) -> bool | None:
    """`asking` of the session by the readings that the gateway's reader keeps now (`readings_of`)."""
    return asking(readings_of(ctx), session_id)


def under_question(chat: dict, stands: bool | None) -> dict:
    """`chat`, a session's chat, as it is offered while its session stands in a call's dialog, or does not
    (`stands`, as `asking` says it; CC-170, John's J123: nothing is shown that he cannot act on): a chat of the
    direct route, which would type into the dialog's box, is marked with CHAT_UNDER_QUESTION and its Chat disabled
    with that line for as long as the dialog is read; it takes text again, mark and Chat as the direct route has
    them, once a reading shows no dialog; and it keeps what it has while nothing is known. `chat` itself where
    nothing turns. A mark that is another line, the terminal's, is its own and is never touched; nor is a chat
    that a discussion carries, whose message the director keeps until the session takes it."""
    if stands is None or chat["source"] != "conductor" or chat["chat"]["route"] != "conductor":
        return chat
    if chat["marks"]["needs_pane"] != (None if stands else CHAT_UNDER_QUESTION):
        return chat  # as it should be already, or marked with a line that is not this rule's
    out = copy.deepcopy(chat)
    out["marks"]["needs_pane"] = CHAT_UNDER_QUESTION if stands else None
    out["escapes"]["chat"] = ({"enabled": False, "via": "conductor", "reason": CHAT_UNDER_QUESTION} if stands
                              else route_escape("conductor"))
    return out


def following(chat: dict, session: Session | None, files: StewardFiles | None, *,
              positron_hosts: tuple[str, ...], stands: bool | None = None) -> dict:
    """The stored `chat` as the catalog's row of its session, `session`, now has it: `chat` itself when nothing of it
    moved, and for a session that the catalog does not list, whose chat keeps what it has; else a copy. A chat is
    stamped when it is made, and no shaper reads a chat of the direct route again, so each standing rule that the
    stamp carries is read here, at each tick of the engine and wherever a call reads the chat first:
    - `positron` (C1.6) is the session's as its group and its host say now, by each chat's own rule: a conductor's or
      a steward's by its group alone (`shape_conductor_chat`), any other by `positron_hosts` too, so that the messages
      written from then on are withheld for a session regrouped into Positron;
    - a chat with no text path, `chat.route` `pane`, made while the catalog lacked the session, takes the direct
      route once the catalog lists it (C1.2): its asker, its route, `escapes.chat` and `marks.needs_pane` as the
      maker gives them (`made_chat`), in any state, closed ones included;
    - a chat of a conductor's or a steward's own session whose asker does not name that conductor, as one made
      before its conductor was known, takes the maker's asker, and with it `asker.steward` (SEC-1), and so does one
      whose topic is no longer the one that `files`, the steward's, give. An asker is only ever given a conductor
      here, never relieved of one, and the topic stays the stored one while `files` gives none.
    - a chat of the direct route says whether its session stands in a call's dialog, `stands` (`asking`), and takes
      no text while it does (`under_question`; CC-170); with None, nothing being known, it keeps what it has.
    A chat of the discussion route, which the engine shapes from its discussions while one is active, takes only the
    Positron flag here."""
    if session is None:
        return chat
    if chat["source"] != "conductor":
        positron = is_positron(session, chat["asker"]["host"], positron_hosts)
        return chat if positron == chat["positron"] else {**copy.deepcopy(chat), "positron": positron}
    return under_question(_as_listed(chat, session, files, positron_hosts), stands)


def _as_listed(chat: dict, session: Session, files: StewardFiles | None, positron_hosts: tuple[str, ...]) -> dict:
    """`following`, for a chat of the gateway's own making and what the catalog's row alone says of it."""
    made = made_chat(session, files, 0.0, binding=None, positron_hosts=positron_hosts)
    asker, theirs = chat["asker"], made["asker"]
    pane = chat["chat"]["route"] == "pane"
    unnamed = conductor_name_of(session) is not None and (
        (asker["conductor"], asker["steward"]) != (theirs["conductor"], theirs["steward"])
        or theirs["topic"] not in (None, asker["topic"]))
    if not (pane or unnamed or made["positron"] != chat["positron"]):
        return chat
    out = copy.deepcopy(chat)
    out["positron"] = made["positron"]
    if pane or unnamed:
        kept = asker["topic"] if theirs["topic"] is None and asker["steward"] == theirs["steward"] else theirs["topic"]
        out["asker"] = {**theirs, "topic": kept}
    if pane:
        out["chat"].update(route=made["chat"]["route"], binding=made["chat"]["binding"])
        out["escapes"]["chat"] = made["escapes"]["chat"]
        out["marks"]["needs_pane"] = made["marks"]["needs_pane"]
    return out


def follow_catalog(ctx: Context, chat: dict | None, now: float, files: StewardFiles | None = None) -> dict | None:
    """The stored `chat` made to follow the catalog's row of its session as it reads now (`following`), written when
    anything of it moved, in a transaction of its own, the event streams woken; and the chat as the store then holds
    it. None for no chat, which is left to its caller."""
    if chat is None or chat["chat"] is None or ctx.catalog is None:
        return chat
    session_id = chat["chat"]["session_id"]
    out = following(chat, ctx.catalog.session(session_id), files, positron_hosts=ctx.cfg.positron_hosts,
                    stands=asking_of(ctx, session_id))
    if out is chat:
        return chat
    with txn(ctx.db):
        written = put_item(ctx.db, out, now, ctx.tag_key)
    ctx.bus.notify()
    return written


async def session_chat(ctx: Context, session_id: str, now: float) -> dict | None:
    """The chat that a call of the app's opens for the session `session_id` (C3.4; the coordinator's ruling 1 of
    phase 2A): None while the catalog lists no such session, hera's or a remote's, and with no catalog; else the chat
    the store holds, first made to follow the catalog's row as it reads now and written so when it moved
    (`follow_catalog`): a chat made with no text path while the catalog lacked its session takes the direct route,
    one whose session was regrouped takes its Positron flag, and a steward's names its steward; else one made now
    and `empty` (`made_chat`): a conductor's or a steward's as its conductor, with the steward's files read off the
    event loop for its topic, and any other session's by `shape_session_chat`, its route `discussion` while the
    discussion store holds an active binding for the session (`_bound_discussion`), else `conductor`, the direct
    route. A chat that it makes it does not store: the caller does, `open_chat` for the calls that only open it."""
    session = None if ctx.catalog is None else ctx.catalog.session(session_id)
    if session is None:
        return None
    chat_id = f"chat:{session_id}"
    name = conductor_name_of(session)
    files = None if name is None else await steward_files(ctx, name)
    stored = get_item(ctx.db, chat_id)
    if stored is not None:
        return follow_catalog(ctx, stored, now, files)
    binding = None if name is not None else await _bound_discussion(ctx, session_id)
    made = empty(made_chat(session, files, now, binding=binding, positron_hosts=ctx.cfg.positron_hosts), now)
    return under_question(made, asking_of(ctx, session_id))


async def _bound_discussion(ctx: Context, session_id: str) -> str | None:
    """The discussion that the director has bound for the session `session_id`, read off the event loop from the
    discussion store (`Context.sources`): the newest of the session's discussions in state `opening` or `active`, by
    the rule the discussion chat's shaper binds by (`shape.chats.newest_binding`). None for none, and for a store
    that cannot be read or no sources, logged as `chat.bindings_unread`: the chat then takes the direct route, and
    the engine's next good read of the store shapes the session's discussion chat over it (`engine.merge`)."""
    read = None if ctx.sources is None else await ctx.sources.discussions()
    if read is None:
        log_event("chat.bindings_unread", session=session_id)
        return None
    bound = newest_binding([d for d in read[0] if d.identity.get("session") == session_id])
    return None if bound is None else bound.id


def conductor_session(ctx: Context, name: str) -> Session | None:
    """The catalog's session of the conductor named `name`, into which the conductor route types a steward's answers
    and its calls (More, Drop, Digest, D-n undo), by the one evidence rule (`session_of_conductor`): the row's own
    `conductor_name` as the catalog keeps it (`conductor_name_of`), never `conductor status`, which names no session
    for it (the coordinator's ruling on Task 35c, in 40d, carried to the final wave, and amended by CC-135); None
    while no row of the catalog names it, and with no catalog."""
    return None if ctx.catalog is None else session_of_conductor(ctx.catalog.sessions().values(), name)


def session_of_conductor(sessions: Iterable[Session], name: str) -> Session | None:
    """The session of the conductor named `name` among `sessions`, by the one evidence rule (`conductor_name_of`),
    which `conductor_session`, `conductor_of` and the engine's `_steward_session` read: of the rows that name it, the
    first that is not stopped, deleted or in error, else the first, in the order given; None for none."""
    named = [session for session in sessions if conductor_name_of(session) == name]
    return next((session for session in named if session.status not in _GONE), named[0] if named else None)


def conductor_name_of(session: Session | None) -> str | None:
    """The conductor that `session` is, the one evidence rule for it (the coordinator's ruling on Task 35c, in 40d, as
    CC-135 amends it): a local session's `conductor_name` as the catalog keeps it. That is agent-deck's own word
    first, which agent-deck 1.16.38 lists only for a session that it flags as a conductor's, from the name that
    `conductor setup` stamped, the conductor directory's meta.json or the session's title (`ListedConductorName`), so
    that a worker, which it never names so, is no conductor's. And where agent-deck names no row of hera's for a
    conductor, as for a session that its bridge made again by `agent-deck add`, it is the catalog's reading of the one
    row that has the conductor's title and the conductor's own directory, both (`readers.catalog.by_directory`, the
    row's `by_directory` true): a title alone still proves nothing. None for a remote's session, for one with
    neither, and for none. `conductor_of`, `conductor_session` and the engine's `_steward_session` read a conductor's
    session by it (`session_of_conductor`)."""
    if session is None or session.remote is not None:
        return None
    return session.conductor_name or None


def conductor_of(ctx: Context, session_id: str) -> tuple[str, Session] | None:
    """The conductor that owns the session `session_id`, the one rule for it (the coordinator's rulings on Task 34 and
    on Task 35c, in 40d): the conductor that the catalog's row of the session names (`conductor_name_of`), as the
    engine finds a steward's own session (`engine._steward_session`), and that row; None while the catalog lacks the
    session or its row names no conductor, and with no catalog."""
    session = None if ctx.catalog is None else ctx.catalog.session(session_id)
    name = conductor_name_of(session)
    return None if name is None else (name, session)


async def steward_files(ctx: Context, name: str) -> StewardFiles | None:
    """The files of the steward named `name`, read off the event loop by the engine's reader (`Context.sources`), for a
    chat's topic; None for a conductor that is no steward, a name no steward's directory has, and with no sources."""
    if ctx.sources is None or not STEWARD.fullmatch(name):
        return None
    return (await ctx.sources.stewards()).get(name)


def open_chat(ctx: Context, chat_id: str, made: dict | None, *, device_id: str, target: str, sig: dict,
              now: float) -> dict:
    """The chat `chat_id` opened for a call of the app's, in one transaction (§12.9), the one block that does it for
    `POST /v1/chats` and for Chat on an item (the coordinator's ruling on Task 34): `made`, the chat as `new_chat` makes
    it, stored when the store holds none, as another call may have made it meanwhile, or None for a chat that the call
    never makes; and the call's `chat` record, with the device, `target`, the chat, whether it was made and the
    request's signature. The event streams are woken for a chat made. `{"chat_id", "created"}` (C3.3, C3.4)."""
    with txn(ctx.db):
        created = made is not None and get_item(ctx.db, chat_id) is None
        if created:
            put_item(ctx.db, made, now, ctx.tag_key)
        append_audit(ctx.db, audit_body("chat", now, request_sig=sig, device_id=device_id, target=target,
                                        chat_id=chat_id, created=created, verdict="accepted"), now)
    if created:
        ctx.bus.notify()
    return {"chat_id": chat_id, "created": created}


async def _first_chat(ctx: Context, session_id: str, now: float) -> dict | None:
    """The chat that a reply to More or Digest begins (§7.1), for the steward whose session is `session_id`
    (`conductor_of`), with the steward's files read off the event loop. None while the catalog's row of the session
    names no conductor."""
    found = conductor_of(ctx, session_id)
    if found is None:
        return None
    name, session = found
    return new_chat(name, session, await steward_files(ctx, name), now)


# Continuations (C8.8): the reply to text that the router typed into a session for a `chat` or a `no-then-chat`.

def add_continuation(ctx: Context, *, session_id: str, chat_id: str, item_id: str | None, message_id: str | None,
                     device_id: str | None, hold_id: str | None, baseline: dict, now: float,
                     own_write: bool = False) -> str:
    """A continuation of the session `session_id` in the chat `chat_id`, from `baseline`, the identity and the
    snapshot's state taken before the router's write that `item_id`, `message_id`, `device_id` and `hold_id` name, and
    its id: in one transaction, a row of `conductor_sends`, op `chat`, its prompt `_CONTINUATION`, `sent` at `now`,
    with its `conductor-send` record, and the chat's turn following (the agent's while it waits). Nothing is typed by
    it: `match_replies` polls the row for the session's next completed turn, no prompt named (`_poll`), whose reply
    joins the chat as any send's does. No store migration: the row is told apart by its prompt alone. `own_write` marks
    the baseline as following the gateway's own write, a No, then chat's text that R8 typed (`_after_other_input`).

    The menu's or the dialog's turn is still open when the baseline is taken, and the copy's continuation snapshot
    keeps what that turn has said so far in its state, to which a completed poll appends the rest: the row keeps that
    text under a key of its own (`_SAID_BEFORE`), so that the reply stored is what the session said after John's
    write (`_said_after`; design §7.5)."""
    send_id = new_uuid()
    attempt = _Send(session_id, chat_id, "chat", item_id, message_id, device_id, hold_id)
    kept = {**baseline, **_OWN_WRITE_MARK[own_write], **_said_before(baseline)}
    with txn(ctx.db):
        _insert(ctx.db, send_id, attempt, _CONTINUATION, now)
        ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ?",
                       (json.dumps(kept, ensure_ascii=False), send_id))
        _move(ctx.db, send_id, "sent", now)
        _record(ctx, send_id, attempt, "sent", None, now)
        _turn_follows(ctx, chat_id, now)
    return send_id


def _said_before(baseline: dict) -> dict:
    """What a continuation's row keeps, beside its baseline, of the text that the session's open turn had said when
    the baseline was taken (`_SAID_BEFORE`): the snapshot's `state.machine.content`, where it is a text that says
    anything; `{}` for a state that holds none, as Codex's and Pi's, whose readers give a turn's last message
    alone."""
    machine = baseline["state"].get("machine") if isinstance(baseline.get("state"), dict) else None
    said = machine.get("content") if isinstance(machine, dict) else None
    return {_SAID_BEFORE: said} if isinstance(said, str) and said.strip() else {}


def _said_after(baseline: dict, content: str) -> tuple[str, dict]:
    """The reply that a completed poll's `content` is for the row whose baseline is `baseline`, and that baseline
    without the text it kept for this: for a continuation that kept what its turn had said before John's write
    (`_SAID_BEFORE`), `content` less that text, cut only where `content` begins with exactly it, and less the
    reader's separator after it, so that the chat takes what the session said after the write, and its ask, its chips
    and its risk come from that alone (design §7.5, C3.3). A content that does not begin with the kept text, as
    from a reader that replaces the content, is the reply whole; so is every send's that names its prompt, whose row
    keeps no such text."""
    said = baseline.get(_SAID_BEFORE)
    rest = {key: value for key, value in baseline.items() if key != _SAID_BEFORE}
    if not isinstance(said, str) or not content.startswith(said):
        return content, rest
    return content[len(said):].removeprefix(_TURNS_APART), rest


# Sends cut off before their settle (§7.4, §7.6).

def settle_cut_off(ctx: Context, now: float) -> int:
    """Settle each send cut off between its `sending` row and its settle, at `now`, and return how many: every row
    still `sending` but one whose send this process still awaits, unless agent-deck was called for it more than
    SEND_TIMEOUT_S and CUT_OFF_GRACE_S ago on the context's monotonic clock, so that a step of the wall clock cuts off
    no send in flight (the coordinator's ruling on Task 34). Each is settled once, never sent again, in a transaction of
    its own (`_cut_off`), so that one that cannot be written is logged and keeps no other from its settle. The engine's
    tick calls it (`match_replies`), and the gateway's startup, before it applies a hold or serves, settles every such
    row by it, since a new process awaits none."""
    settled = 0
    for row in ctx.db.execute("SELECT * FROM conductor_sends WHERE state = 'sending' ORDER BY rowid").fetchall():
        flight = _FLIGHTS.get(row["send_id"])
        if _in_flight(ctx, flight):
            continue
        try:
            settled += _cut_off(ctx, row, None if flight is None else flight.attempt, now)
        except Exception as error:  # one row that cannot be settled is not the others'
            log_event("conductor.cut_off_failed", send=row["send_id"], error=type(error).__name__.lower())
            continue
        _FLIGHTS.pop(row["send_id"], None)
    return settled


def _in_flight(ctx: Context, flight: _Flight | None) -> bool:
    """Whether this process still awaits the send of `flight` within its bound: before agent-deck is called for it,
    or no more than SEND_TIMEOUT_S and CUT_OFF_GRACE_S after, on the context's monotonic clock. Past that bound
    `settle_cut_off` settles its row."""
    return flight is not None and flight.awaited and (
        flight.called_at is None or ctx.clock.monotonic() - flight.called_at <= SEND_TIMEOUT_S + CUT_OFF_GRACE_S)


def in_call(ctx: Context, send_id: str) -> bool:
    """Whether agent-deck is called for the send `send_id` in this process now, its outcome still awaited within its
    bound (`_in_flight`): what it types is not yet known, so that the steward executor's settle of a cut-off answer
    (the review of Task 35c), rule 4's item_changed close and registration's asked-again close (the coordinator's ruling
    on Task 35c, in 40d; `executors.steward.answer_in_call`) each leave the answer that the send carries to the send's
    own outcome. Before the call, the send checks that its write is still wanted (`send`'s `wanted`)."""
    flight = _FLIGHTS.get(send_id)
    return _in_flight(ctx, flight) and flight.called_at is not None


def _cut_off(ctx: Context, row: sqlite3.Row, attempt: _Send | None, now: float) -> int:
    """One cut-off send settled in one transaction, 1 when this call settled it, its record's code `cut_off`: with a
    baseline, which is kept just before agent-deck is called, `uncertain`, since the text may have landed, and John's
    message `Held: input may have landed; check the session`; with none, `refused`, `not_sent`, since agent-deck was
    never called, and John's message `Not sent`. `attempt` is what this process knew of the send, else what its row
    tells (`_attempt_of`)."""
    state, code = ("refused", "not_sent") if row["baseline"] is None else ("uncertain", None)
    with txn(ctx.db):
        if not _move(ctx.db, row["send_id"], state, None):
            return 0
        _ended(ctx, row["send_id"], attempt or _attempt_of(row), state, code, now, recorded="cut_off")
    log_event("conductor.cut_off", send=row["send_id"], op=row["op"], state=state)
    return 1


def _attempt_of(row: sqlite3.Row) -> _Send:
    """What a send that no process awaits was for, as its row names it, the hold and the device of the write that it
    carried among it (schema version 4)."""
    return _Send(row["session_id"], row["chat_id"], row["op"], row["item_id"], row["message_id"], row["device_id"],
                 row["hold_id"])


# Replies (§7.5).

async def match_replies(ctx: Context, now: float) -> int:
    """Settle the sends cut off before their settle (`settle_cut_off`), then read each `sent` row's transcript for its
    reply, at most POLLS_AT_ONCE polls at a time, a row whose poll the launcher failed only POLL_RETRY_S after the
    failure, and write what each found in the order of the sends, oldest first, so that the replies stand in the
    order John asked; and return how many rows turned `replied` (see the module's docstring). The reads go through
    `Transcripts` from the approved copy; with none approved, nothing is read. A row that cannot be read or written is
    logged and left for the next tick. A row whose session is gone from its host (`_gone_since`; CC-185) is read
    in this round whenever its last poll was, and then let go unless the read found its reply (`_last_read`).
    The process's first reading is noted as it begins (`_first_reading`): the watch waits by it too (CC-199)."""
    _first_reading(ctx)
    settle_cut_off(ctx, now)
    await watch_typed(ctx, now)
    _words_past_their_day(ctx, now)
    rows = [row for row in ctx.db.execute(
        "SELECT * FROM conductor_sends WHERE state = 'sent' OR (state IN ('held', 'replied') AND sent_at >= ? AND "
        f"{_MARKED_LATE}) ORDER BY sent_at, rowid", (now - LATE_REPLY_S,)) if not _unseen(row)]
    gone = _gone_since(ctx, rows, now)
    rows = [row for row in rows if row["send_id"] in gone or _poll_due(ctx, row)]
    if not rows:
        return 0
    info = routercopy.current(ctx.db, ctx.cfg)
    if info is None:  # no copy: only the sends made by the gateway's own way are read, by agent-deck
        rows = [row for row in rows if _marked(row, _OWN_WAY)]
        if not rows:
            return 0
    transcripts = None if info is None else Transcripts(ctx.cfg, lambda: info.dir, run=ctx.run)
    gate = asyncio.Semaphore(POLLS_AT_ONCE)

    async def polled(row: sqlite3.Row) -> dict:
        async with gate:
            if _marked(row, _OWN_WAY):
                ctx.polls.own[row["session_id"]] = ctx.clock.monotonic()
                return await _own_poll(ctx, row)
            return await _poll(transcripts, row)

    results = await asyncio.gather(*(polled(row) for row in rows), return_exceptions=True)
    replied = 0
    for row, result in zip(rows, results):
        try:
            if isinstance(result, BaseException):
                raise result
            if row["send_id"] in gone:
                replied += await _last_read(ctx, row, result, gone[row["send_id"]], now)
            else:
                replied += await _match(ctx, row, result, now)
        except Exception as error:  # one row that cannot be read is not the others'
            log_event("conductor.match_failed", send=row["send_id"], error=type(error).__name__.lower())
    return replied


def _first_reading(ctx: Context) -> float:
    """When this process first read the replies, on the context's monotonic clock: noted at that reading, as it
    begins (`context.SendPolls.started`), and the same from then on. The start's waits and its one line are
    counted from it (`_awaits_listing`, `watch_typed`, `_gone_since`)."""
    if ctx.polls.started is None:
        ctx.polls.started = ctx.clock.monotonic()
    return ctx.polls.started


def _gone_since(ctx: Context, rows: list[sqlite3.Row], now: float) -> dict[str, float]:
    """Of `rows`, the sends whose replies are still read, those whose sessions are gone from their hosts at `now`,
    each by its id with when the listings first lacked its session (`_session_gone`; CC-185): the round reads each
    once more and lets it go (`_last_read`). A row that cannot be judged is logged, `conductor.match_failed`, and
    is read on as any. The context's notes of a send that is read no more are dropped (`context.SendPolls`). And
    the start's line, once: the rows of the process's first reading are noted, and START_JUDGED_S after it, on
    the monotonic clock, `conductor.start_judged` says how many they were and how many of them were let go in the
    rounds before this one, with the code that each was let go for."""
    polls = ctx.polls
    reading = {row["send_id"] for row in rows}
    _first_reading(ctx)
    if polls.at_start is None:
        polls.at_start = frozenset(reading)
    polls.failing &= reading
    for send_id in polls.absent.keys() - reading:
        del polls.absent[send_id]
    if not polls.summed and ctx.clock.monotonic() - polls.started >= START_JUDGED_S:
        polls.summed = True
        log_event("conductor.start_judged", polled=len(polls.at_start), let_go=polls.let_go_at_start,
                  code=_SESSION_GONE)
    gone: dict[str, float] = {}
    if ctx.catalog is None:
        return gone
    sessions, hosts = ctx.catalog.sessions(), ctx.catalog.hosts()
    for row in rows:
        try:
            since = _session_gone(ctx, row, sessions, hosts, now)
        except Exception as error:  # one row that cannot be judged is not the others'
            log_event("conductor.match_failed", send=row["send_id"], error=type(error).__name__.lower())
            continue
        if since is not None:
            gone[row["send_id"]] = since
    return gone


async def _last_read(ctx: Context, row: sqlite3.Row, result: dict, since: float, now: float) -> int:
    """What the last poll `result` makes of a row whose session is gone from its host since `since` (CC-185), 1
    when the row turned `replied`, else 0. A completed poll is the row's reply, as it is for any row (`_match`):
    the reply wins. Anything else lets the send go (`_let_go`), a completed poll among it that could begin no chat
    for its reply: a pending poll, one that the launcher failed, which is not logged as a poll that failed, and
    one that the copy held, which makes no `Held: no reply yet` of it and brings no chat back, since there is no
    session left to check. But words that the session never took from its queue are held (`_match`; CC-235)."""
    replied = 0
    if result.get("outcome") == "completed" and isinstance(result.get("content"), str):
        replied = await _match(ctx, row, result, now)
    elif row["state"] == "replied" or _waits(_state_of(row)):
        await _match(ctx, row, {"outcome": "untaken"}, now)
    _let_go(ctx, row, since, now)  # (not a row that the reply ended: `_awaiting`)
    return replied


def _session_gone(ctx: Context, row: sqlite3.Row, sessions: dict[str, Session], hosts: dict, now: float
                  ) -> float | None:
    """When the listings first lacked the session of the send's `row`, once they say that it is gone, else None:
    `sessions`, the catalog's, lack it; its host's last listing was got (`hosts`, the catalog's states); and two
    such listings or more in a row have lacked it, for GONE_AFTER_S from the first (C1.8's rule 9, as
    `currency.Currency._session_gone` judges an item's session). Each listing counts once, by the time it was got,
    however many ticks find it; a listing that was not got neither counts nor starts the run over; one that names
    the session again does. The host is the one that the send's chat names, else its item: a send whose chat and
    item the store holds no more is judged by no listing. The run is kept for the life of the process alone
    (`context.SendPolls.absent`), so that a start counts two listings of its own."""
    absent, send_id = ctx.polls.absent, row["send_id"]
    if row["session_id"] in sessions:
        absent.pop(send_id, None)
        return None
    item = get_item(ctx.db, row["chat_id"])
    if item is None and row["item_id"] is not None:
        item = get_item(ctx.db, row["item_id"])
    host = None if item is None else hosts.get(item["asker"]["host"])
    if host is None or not host.reachable:
        return None
    first, counted, run = absent.get(send_id, (now, None, 0))
    if counted != host.listed_at:
        counted, run = host.listed_at, run + 1
    absent[send_id] = (first, counted, run)
    return first if run >= 2 and now - first >= GONE_AFTER_S else None


def _let_go(ctx: Context, row: sqlite3.Row, since: float, now: float) -> None:
    """Let the send of `row` go, its session gone from its host since `since` (`_session_gone`; CC-185) and its
    last read made (`_last_read`): in one transaction, and only while a reply might still be matched to the row
    (`_awaiting`), which a row that the last read ended `replied` is not, the
    row ends `gone`, its baseline without the words its polls carried and without the mark of its later polls;
    John's message that it carried reads `Session stopped {time}; sent; no reply`, the time `since`; and the chat's
    turn follows. Once: a row `gone` is read no more. It is logged as `conductor.let_go`, with the state the row was
    in. No chat is brought back for it, unlike a send held for want of a reply (`_unmatched`): the session is
    gone, and there is nothing there for John to check. A row whose turn ended in an error (CC-212) is ended so
    too, and John's message keeps the line of that error, which says more of what came of the send."""
    send_id = row["send_id"]
    with txn(ctx.db):
        if not _awaiting(ctx.db, send_id):
            return
        try:
            baseline = json.loads(row["baseline"] or "null")
        except ValueError:
            baseline = None
        if isinstance(baseline, dict):
            baseline = _settled(ctx, row, {key: value for key, value in baseline.items() if key != _LATE})
        ctx.db.execute("UPDATE conductor_sends SET state = ?, baseline = COALESCE(?, baseline) WHERE send_id = ?",
                       (_LET_GO, json.dumps(baseline, ensure_ascii=False) if isinstance(baseline, dict) else None,
                        send_id))
        if not _marked(row, _ERRED):  # a turn that ended in an error keeps its line, which says more (CC-212)
            chat = get_item(ctx.db, row["chat_id"])
            line = vocab_line(DELIVERY[("session_stopped", "sent")], ctx.cfg.tz, time=ts(since))
            _johns_delivery(ctx, row, "session_stopped", line, now, True if chat is None else chat["positron"])
        _turn_follows(ctx, row["chat_id"], now)
    for polled in (_POLL_FAILED, _LATE_POLLED):
        polled.pop(send_id, None)
    if send_id in (ctx.polls.at_start or ()):  # (its other notes go at the next tick, with every send read no more)
        ctx.polls.let_go_at_start += 1
    log_event("conductor.let_go", send=send_id, code=_SESSION_GONE, was=row["state"])


def _poll_failed(ctx: Context, send_id: str, result: dict) -> bool:
    """Whether the poll `result` of the send `send_id` is one that the launcher failed, logged as
    `conductor.poll_failed` once for the send for as long as its polls go on failing (CC-185): a poll that was
    read, whatever it says, ends that, and the next failure after it is logged again. A process that starts logs
    each anew (`context.SendPolls.failing`)."""
    failed = result.get("outcome") == "held" and result.get("reason") == LAUNCHER_FAILED["reason"]
    failing = ctx.polls.failing
    if not failed:
        failing.discard(send_id)
    elif send_id not in failing:
        failing.add(send_id)
        log_event("conductor.poll_failed", send=send_id)
    return failed


def _unseen(row: sqlite3.Row) -> bool:
    """Whether the send's text is typed and not yet seen in its session's record (`_watch`): no reply is looked
    for before the record shows what it would answer."""
    watch = watched(row["baseline"])
    return watch is not None and watch.get("seen") is None


def _poll_due(ctx: Context, row: sqlite3.Row) -> bool:
    """Whether the send's row is to be polled now, on the context's monotonic clock: a `sent` row unless the launcher
    failed its last poll less than POLL_RETRY_S before (`_POLL_FAILED`); a row held for want of a reply, LATE_POLL_S
    after its last poll (`_LATE_POLLED`); and a row of the gateway's own way to a remote's session, whose poll is
    a command over ssh, OWN_REMOTE_POLL_S after the last of its session's (`context.SendPolls.own`). None of them while
    it waits for its host's first listing after a start (`_awaits_listing`; CC-194), nor one whose words went into a
    session's work while its host is away, for whose ssh every round would wait (CC-235)."""
    if _awaits_listing(ctx, row):
        return False
    session = None if ctx.catalog is None else ctx.catalog.session(row["session_id"])
    host = None if session is None else ctx.catalog.hosts().get(session.host)
    if host is not None and not host.reachable and _INTO in _state_of(row):
        return False
    if row["state"] == "held":
        polled = _LATE_POLLED.get(row["send_id"])
        return polled is None or ctx.clock.monotonic() - polled >= LATE_POLL_S
    failed = _POLL_FAILED.get(row["send_id"])
    if failed is not None and ctx.clock.monotonic() - failed < POLL_RETRY_S and not (
            host is not None and host.reachable and session.remote is not None and _marked(row, _OWN_WAY)):
        return False
    own = ctx.polls.own.get(row["session_id"])
    if own is None or not _marked(row, _OWN_WAY):
        return True
    return session is None or session.remote is None or ctx.clock.monotonic() - own >= OWN_REMOTE_POLL_S


def _awaits_listing(ctx: Context, row: sqlite3.Row) -> bool:
    """Whether the send's row waits, unread, for its host's first listing in this process (CC-194): a send made by
    the gateway's own way, whose poll asks by the catalog's row of its session (`_own_poll`), and whose watch
    reads its session's record by that row (`watch_typed`, which judges none that waits so; CC-199), while the catalog
    lacks that session and holds no listing of its host that was got, the host unnamed there or its every listing
    failed, for at most LISTING_WAIT_S from the process's first reading of the replies, on the monotonic clock
    (`context.SendPolls.started`). A process has hera's listing before its loops begin, and each remote's only
    when the catalog's first round of them ends, after the engine's first tick: a poll before it would have no
    row to ask by, and would be taken, and logged, for one that the launcher failed, the next put off as a
    failure's is. The host is the one that the send's chat names, else its item, as `_session_gone` reads it; a
    send whose chat and item the store holds no more has no host whose listing could be told, and waits out the
    bound. Nothing is kept of the wait, and nothing of the row is changed by it: the tick after the listing polls
    it as any, and past the bound it is polled as it was before, with or without a row of its session."""
    started = ctx.polls.started
    if (ctx.catalog is None or started is None or ctx.clock.monotonic() - started >= LISTING_WAIT_S
            or not _marked(row, _OWN_WAY) or ctx.catalog.session(row["session_id"]) is not None):
        return False
    item = get_item(ctx.db, row["chat_id"])
    if item is None and row["item_id"] is not None:
        item = get_item(ctx.db, row["item_id"])
    host = None if item is None else ctx.catalog.hosts().get(item["asker"]["host"])
    return host is None or host.listed_at is None


async def _poll(transcripts: Transcripts, row: sqlite3.Row) -> dict:
    """One `sent` row's poll from its baseline, for its prompt; a continuation's (`add_continuation`) for none, the
    session's next completed turn."""
    baseline = json.loads(row["baseline"])
    identity = baseline["identity"]
    prompt = None if row["prompt"] == _CONTINUATION else row["prompt"]
    return await transcripts.poll(identity, identity.get("tool"), baseline["state"], prompt)


async def _match(ctx: Context, row: sqlite3.Row, result: dict, now: float) -> int:
    """What one row's poll `result` makes of the row: 1 when the row turned `replied`, else 0. A completed poll's
    content is the reply, a continuation's less what its turn had said before John's write (`_said_after`), cut before
    anything is derived from it. A pending poll keeps its
    state as the row's baseline; one that the launcher failed is made again a minute on; a completed one to a More or a
    Digest whose chat cannot be begun yet, its session naming no conductor (`_first_chat`), waits for it; each of the
    three, an hour after the send, ends the row `held` (`_unmatched`), the last logged as `conductor.no_chat`, once, so
    that the hour bounds every row not yet settled (the coordinator's ruling on Task 35c, in 40d); and a poll that the
    copy held, or that answered out of form, ends it at once. A poll of the gateway's own way that found the turn
    ended in an error (`_own_poll`'s `errored`; CC-212) ends the row `held` too, at once (`_turn_erred`).

    A command's hour ends in silence (CC-255): where the session's record, read since the send, shows no prompt of it,
    no reply was to come, and its message is `replied`, with no line.

    Words that went into a Pi session's work (CC-235) have their hour from when they were taken. Not taken, by the
    poll or since the record gained nothing for QUEUED_MOST_S, they are held for good, as input that may have landed;
    and a message whose answer is a later one's (`followed`) is `replied`, with no line. With their first answer they
    are `replied` too, so that nothing waits for them, and their row is read on (`_read_on`): for the turn's end also
    from the hour on of a message that began the turn, which is `followed` by them then.

    While a question of the session stands, the hour of a message that it took does not run out (`_hour_from`)."""
    if row["state"] != "sent":
        return await _late(ctx, row, result, now)
    baseline = json.loads(row["baseline"])
    outcome, failed = result.get("outcome"), _poll_failed(ctx, row["send_id"], result)
    state = result["state"] if isinstance(result.get("state"), dict) else _state_of(row)
    waits, since = _waits(state), max(row["sent_at"] or 0, _hour_from(ctx, row, state, now))
    expired = row["sent_at"] is not None and now - since > (QUEUED_MOST_S if waits else NO_REPLY_S)
    if outcome == "followed" or (
            expired and (outcome == "pending" or failed) and (state.get(_REPLY) or {}).get("since")):
        _unmatched(ctx, row, now, event="conductor.followed", state="replied", line=None)
        return 0
    if outcome == "untaken" or (outcome == "pending" and waits and expired):
        _unmatched(ctx, row, now, event="conductor.untaken", state="held_uncertain", line=_UNCERTAIN_LINE)
        return 0
    if expired and (outcome == "pending" or failed) and not _awaits_reply(ctx.db, row["send_id"]) \
            and (state.get(_REPLY) or {}).get("asked") is False:
        _unmatched(ctx, row, now, event="conductor.command_over", state="replied", line=None)
        return 0
    if outcome == "completed" and isinstance(result.get("content"), str):
        made = None
        if get_item(ctx.db, row["chat_id"]) is None and row["op"] in _BEGINS:
            made = await _first_chat(ctx, row["session_id"], now)
            if made is None:  # no chat to take the reply yet: it waits, for the hour
                if expired:  # keeping the request that the poll gave, for the session's next reply (C2.2)
                    _unmatched(ctx, row, now, baseline=_learned(baseline, result), event="conductor.no_chat")
                return 0
        said, kept = _said_after(_learned(baseline, result), result["content"])
        return _replied(ctx, row, sanitize(said), now, made=made, baseline=_read_on(kept, result),
                        observed=_observed_request(result))
    if outcome == "pending" and isinstance(result.get("state"), dict):
        kept = {**_learned(baseline, result), "state": result["state"]}
        if expired:  # held, and polled again from what it kept for a reply that comes later (M22)
            _unmatched(ctx, row, now, baseline={**kept, _LATE: True}, event="conductor.no_reply")
            _LATE_POLLED[row["send_id"]] = ctx.clock.monotonic()
        else:
            with txn(ctx.db):
                ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ? AND state = 'sent'",
                               (json.dumps(kept, ensure_ascii=False), row["send_id"]))
                if _asked_in(kept) and not _asked_in(baseline):  # a line that began as a command, and is a message (CC-252)
                    _turn_follows(ctx, row["chat_id"], now)
                if _waits(_state_of(row)) and not waits:  # taken: queued no more
                    chat = get_item(ctx.db, row["chat_id"])
                    _johns_delivery(ctx, row, "sent", DELIVERY[("sent", "conductor")], now,
                                    True if chat is None else chat["positron"])
        return 0
    if failed:  # logged once for the send while its polls go on failing (`_poll_failed`)
        if expired:  # held, and polled again later (M22)
            _unmatched(ctx, row, now, baseline={**baseline, _LATE: True}, event="conductor.no_reply")
            _LATE_POLLED[row["send_id"]] = ctx.clock.monotonic()
        else:
            _POLL_FAILED[row["send_id"]] = ctx.clock.monotonic()
        return 0
    if outcome == "errored" and isinstance(result.get("state"), dict) and _marked(row, _OWN_WAY):
        await _turn_erred(ctx, row, result, baseline, now)
        return 0
    _unmatched(ctx, row, now)
    return 0


async def _turn_erred(ctx: Context, row: sqlite3.Row, result: dict, baseline: dict, now: float) -> None:
    """What a poll of the gateway's own way that found the turn ended in an error makes of the row (`_own_poll`'s
    `errored`; CC-212), within its hour or held for want of a reply after it. The row is held, marked as one whose
    error was said and as one to be polled again as a row held for want of a reply is (M22), so that a reply
    that comes after all still wins; John's message reads the line that says so (`_error_line`); and it is
    logged, `conductor.turn_error`, with the status that the line says.

    **What the turn said before it failed** (the poll's `content`; the coordinator's ruling on audit 55's M2)
    joins the chat as the session's message, as a reply's words do and by a reply's own writer (`_replied`, with
    the line): under the send's own key, with its ask and its chips, the chat brought back as a reply brings it.
    The send is no `replied` for that: its row is held and its line the error's. Where the store holds no chat
    to take the words, a reply to More or Digest of a steward whose chat cannot be begun, the error alone is
    said. A request made again and answered at a later poll is the reply, and takes those words' place.

    A row already held whose error was said keeps its line at a later poll that finds the same, and only its
    state is kept; words that such a poll reads with the error join the chat all the same. The words are the
    poll's, which a row carries between its polls while it is `sent`, and, held, from the poll that read them
    with the error to the poll that takes the error for the turn's end (`_carried`; audit 55b's P1). Once
    they are posted, or where no chat could take them, the row keeps none."""
    kept = {**_learned(baseline, result), "state": result["state"], _LATE: True, _ERRED: True}
    words = result.get("content")
    words, kept = _said_after(kept, words) if isinstance(words, str) else ("", kept)
    words, made = sanitize(words), None
    if words.strip() and get_item(ctx.db, row["chat_id"]) is None and row["op"] in _BEGINS:
        made = await _first_chat(ctx, row["session_id"], now)
        words = words if made is not None else ""
    line, status = _error_line(ctx, row, result.get("status"))  # (nothing is awaited from here on)
    if words.strip():
        log_event("conductor.turn_error", send=row["send_id"], status=status)
        _replied(ctx, row, words, now, made=made, baseline=kept, observed=_observed_request(result), erred=line)
    elif row["state"] != "held":  # (words that no chat could take are carried no further: the error is said)
        _unmatched(ctx, row, now, baseline=_wordless(kept), event="conductor.turn_error", line=line, status=status)
    else:
        newly = baseline.get(_ERRED) is not True  # said once, by the row's mark
        with txn(ctx.db):
            held = ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ? AND state = 'held'",
                                  (json.dumps(_settled(ctx, row, kept), ensure_ascii=False), row["send_id"])
                                  ).rowcount == 1
            if newly and held:
                chat = get_item(ctx.db, row["chat_id"])
                _johns_delivery(ctx, row, "held_no_reply", line, now, True if chat is None else chat["positron"])
        if newly and held:
            log_event("conductor.turn_error", send=row["send_id"], status=status)
    _LATE_POLLED[row["send_id"]] = ctx.clock.monotonic()


async def _late(ctx: Context, row: sqlite3.Row, result: dict, now: float) -> int:
    """What a poll `result` makes of a row held for want of a reply in its hour (M22 of the whole-branch review), 1
    when the row turned `replied`, else 0, and the poll's time kept for the next (`_LATE_POLLED`): a completed one is
    its reply, as within the hour (`_replied`), John's message `replied`, a reply to More or Digest whose chat cannot
    be begun waiting for its next poll; a pending one keeps its state as the row's baseline; one that the launcher
    failed is made again at the next; and one that the copy held, or that answered out of form, ends the polls, the
    row staying `held`, as within the hour it ends the row at once. One of the gateway's own way that found the
    turn ended in an error (CC-212) keeps its state as a pending one does, and, where the row's line does not say so
    yet, a row held for want of a reply whose turn ended in an error only then, gives John's message that line,
    marks the row and logs it, once (`_turn_erred`).

    And what it makes of a row that is read on after its first answer (`_read_on`; CC-235): the turn's last words are a
    second message of the agent's (`_replied`); any other end of the turn, and QUEUED_MOST_S after the first answer,
    or after a question that stood since (`_hour_from`), end the polls and say nothing."""
    _LATE_POLLED[row["send_id"]] = ctx.clock.monotonic()
    baseline = json.loads(row["baseline"])
    outcome, failed, more = result.get("outcome"), _poll_failed(ctx, row["send_id"], result), row["state"] == "replied"
    if outcome == "completed" and isinstance(result.get("content"), str):
        made = None
        if get_item(ctx.db, row["chat_id"]) is None and row["op"] in _BEGINS:
            made = await _first_chat(ctx, row["session_id"], now)
            if made is None:
                return 0
        said, kept = _said_after(_learned(baseline, result), result["content"])
        replied = _read_on({key: value for key, value in kept.items() if key not in (_LATE, _ERRED)}, result)
        return _replied(ctx, row, sanitize(said), now, made=made, baseline=replied,
                        observed=_observed_request(result))
    if outcome == "errored" and isinstance(result.get("state"), dict) and _marked(row, _OWN_WAY) and not more:
        await _turn_erred(ctx, row, result, baseline, now)
        return 0
    if outcome == "pending" and isinstance(result.get("state"), dict) \
            and not (more and now - _hour_from(ctx, row, result["state"], now) > QUEUED_MOST_S):
        kept = {**_learned(baseline, result), "state": result["state"]}
        with txn(ctx.db):
            ctx.db.execute("UPDATE conductor_sends SET baseline = ? WHERE send_id = ? AND state = ?",
                           (json.dumps(kept if more else _carried(ctx, row, kept), ensure_ascii=False),
                            row["send_id"], row["state"]))
        return 0
    if failed:
        return 0
    log_event("conductor.late_ended", send=row["send_id"])
    with txn(ctx.db):
        ctx.db.execute(f"UPDATE conductor_sends SET baseline = json_remove(baseline, '$.{_LATE}', "
                       f"'$.state.{_REPLY}.said') WHERE send_id = ? AND state = ?", (row["send_id"], row["state"]))
    _LATE_POLLED.pop(row["send_id"], None)
    return 0


def _hour_from(ctx: Context, row: sqlite3.Row, state: dict, now: float) -> float:
    """From when the row's words wait for their reply, by its baseline's `state`, 0 where only the send's own time says
    it: when they went into the session's work (`_INTO`), or when a question of the session was last seen standing
    after the record had shown them, which is the agent's answer to them so far (CC-265). A poll that finds one notes
    it in `state` (_ASKS), so that the hour begins anew once the question is gone. One stands where the reader shows a
    call's dialog (`asking`), though John put its item down, or where its item does (`currency.QUESTION`), though the
    reader has read nothing yet, after a restart or its host's return."""
    if (state.get(_REPLY) or {}).get("asked") and (
            asking_of(ctx, row["session_id"]) or ctx.db.execute(
                f"SELECT 1 FROM items WHERE session_id = ? AND {QUESTION} LIMIT 1",
                (row["session_id"], json.dumps(IN_FLIGHT_STATES))).fetchone()):
        state[_ASKS] = now
    return max(state.get(_INTO) or 0, state.get(_ASKS) or 0)


def _read_on(baseline: dict, result: dict) -> dict:
    """The `baseline` of a row whose reply the poll `result` found: marked, where that is the first answer to words that
    went into a Pi session's work, to be read on from the state that it gives (`_own_poll`; CC-235)."""
    return {**baseline, "state": result["more"], _LATE: True} if "more" in result else baseline


def _learned(baseline: dict, result: dict) -> dict:
    """The row's `baseline` with the request that the copy took its prompt as, when the poll `result` gives one
    (`request_id`), kept for the replies to the session's later sends (`_after_other_input`); a poll that gives none
    keeps the one that an earlier poll gave."""
    request = result.get("request_id")
    return {**baseline, "request_id": request} if isinstance(request, str) and request else baseline


def _after_other_input(db: sqlite3.Connection, row: sqlite3.Row, observed: str | None) -> bool:
    """Whether the reply to the send `row` follows other input (§7.5, C2.2), read in the caller's transaction: the
    newest request that the session took before the send's prompt, `observed`, is not the request of the gateway's
    previous send to the session, the newest before this one that may have typed something (agent-deck called for it,
    which its baseline tells, and no refusal its outcome), so that a human request the gateway did not send came between
    the two. False when the copy saw no request before the prompt, when there is no previous send, and when no poll gave
    its request, or its row cannot be read, since any request would then read as other input. False too for a row
    whose baseline is marked as following the gateway's own write (`own_write`), a No, then chat's, the request just
    before its prompt being the router's (the typed No, or the dialog's interrupt record), which the gateway cannot
    name by its id (C3.3); the request that the row learns still serves the next send's comparison."""
    if observed is None or _marked(row, _OWN_WRITE):
        return False
    previous = db.execute("SELECT baseline FROM conductor_sends WHERE session_id = ? AND baseline IS NOT NULL "
                          "AND state != 'refused' AND rowid < (SELECT rowid FROM conductor_sends WHERE send_id = ?) "
                          "ORDER BY rowid DESC LIMIT 1", (row["session_id"], row["send_id"])).fetchone()
    if previous is None:
        return False
    try:
        known = json.loads(previous["baseline"]).get("request_id")
    except (ValueError, AttributeError):  # a row that cannot be read tells nothing, and keeps no reply from its chat
        return False
    return isinstance(known, str) and known != observed


def holds_words(words: str | None, text: str | None) -> bool:
    """Whether `text` holds `words`, each run of white space made one space in both. Words of no text, or of white
    space alone, are held by nothing, since every text would hold them."""
    found = " ".join((words or "").split())
    return bool(found) and found in " ".join((text or "").split())


def same_response(kept_request: object, request: object, declared_text: str | None, text: str | None) -> bool:
    """Whether a response that reaches a chat by one of its ordinary routes, the reply to a send or a discussion's
    turn, is the response that a declaration made that chat's message (C8.12; the coordinator's ruling on Task 9's
    parked finding): the same response reaching the chat a second time, and not the agent's next message.

    It is known by the request that each answers, where both are known: `kept_request`, which the declaration's
    confirming `question` read gave, and `request`, which the send's poll gave, are one reader's names for the
    human request that a turn answers (C8.7), so that two that differ are two turns, whatever they say. Where
    either is not known, a turn's message among them, it is known by its words: `text` holds `declared_text`
    (`holds_words`), the reader giving a turn's text whole to a poll and to a `question` read alike."""
    if isinstance(kept_request, str) and isinstance(request, str):
        return kept_request == request
    return holds_words(declared_text, text)


def reply_request(db: sqlite3.Connection, send_id: str) -> str | None:
    """The request that a poll gave for the send `send_id`, as its row's baseline keeps it (`_learned`); None for a
    send that no poll named one for, one the store holds no row of, and a row that cannot be read."""
    row = db.execute("SELECT baseline FROM conductor_sends WHERE send_id = ?", (send_id,)).fetchone()
    try:
        request = None if row is None else json.loads(row["baseline"]).get("request_id")
    except (TypeError, ValueError, AttributeError):
        return None
    return request if isinstance(request, str) else None


def _declared_message(db: sqlite3.Connection, chat_id: str, text: str, request: object) -> dict | None:
    """The message that a declaration standing on the chat `chat_id` made of the response that asked (C8.12, "Prose
    with no options"), where `text`, the reply to a send whose poll named `request`, is that same response
    (`same_response`): the chat holds it already, and the matcher stores no second copy of it. None where no
    declaration stands on the chat, where its response joined as no message, the scanner's page having come first,
    and where the reply is another response."""
    rows = db.execute("SELECT declarations.response, messages.data FROM declarations JOIN messages "
                      "ON messages.chat_id = declarations.item_id AND messages.source_key = ? || declarations.id "
                      "WHERE declarations.item_id = ? AND declarations.verdict = 'chat' "
                      "AND declarations.ended_at IS NULL ORDER BY declarations.judged_at DESC",
                      (DECLARED_KEY, chat_id)).fetchall()
    for found in rows:
        message = json.loads(found["data"])
        if same_response(json.loads(found["response"]).get("request_id"), request, message["text"], text):
            return message
    return None


def _replied(ctx: Context, row: sqlite3.Row, text: str, now: float, *, made: dict | None, baseline: dict,
             observed: str | None, erred: str | None = None) -> int:
    """The reply, `text` sanitized already, written in one transaction: the agent's message in the chat, when it says
    anything, marked `after_other_input` when the poll saw another human request first, the newest before the prompt
    being `observed` (`_after_other_input`), in the chat `made` that a reply to More or Digest begins when the store
    holds none, None for any other; John's message, `replied`; for a steward answer's send left `uncertain`, the
    steward's S2 line, which refuses it `closed` (`withdrawal.settle_unapplied`); the chat, its newest agent message
    this one; and the row, `replied`, its baseline `baseline`, which keeps the request that the poll gave. The reply
    to a declared poll's label, the row of an `ask:` item (`executors.declared`), is the agent's message only where
    the store holds the row's chat, the session's, and no chat is made for it (C8.12); and the steward answer's
    settle is run for no item but a steward's question. A reply to any send that says something brings its chat
    back to the stream where a declared poll had taken it out, `superseded`, the session's next agent message
    having come (`_left_as`; C8.12, "One wait, one row"); a chat that John put down or that was answered in the
    pane comes back only for a reply to an ask of his own (`_johns_ask`), which a poll's label is not. A chat that
    left as `moved_on` while its session worked on the send comes back with the reply to it, whatever the send, once
    no other send to it waits (C1.8's rule 10). The reply to a write of John's own brings its chat back whether or
    not it asks (the coordinator's ruling 11); only the reply to a continuation that typed nothing of his is held
    to C1.8's rule 11, and brings back no judged chat that it leaves asking nothing (`currency.asks`). A chat that
    the reply to a write of his own brings back, and that notifies as it then stands (`notify.policy.level_of`),
    arrives again for the notifier (`notify.policy.arrive_again`), so that the answer he waited for is notified as
    an arrival is, once.

    A reply that is the response which a declaration standing on the chat has already made the chat's message
    (`_declared_message`), the tick having judged the declaration before it matched the reply, is stored no second
    time: the row's reply is that message, and the chat is left asking what it asks (C8.12; the coordinator's ruling
    on Task 9's parked finding).

    With `erred`, `text` is what a turn said before it ended in an error, and `erred` the line that says so
    (`_turn_erred`; CC-212): the words join the chat by all of the above, and the send is no `replied`. John's
    message reads `erred`, `held_no_reply`, the row is held with `baseline` as given, its reply that message, and
    0 is returned."""
    db = ctx.db
    with txn(db):
        if not _awaiting(db, row["send_id"]):
            return 0
        chat = get_item(db, row["chat_id"])
        if chat is None and made is not None:
            chat = put_item(db, made, now, ctx.tag_key)
        positron = True if chat is None else chat["positron"]
        item_kind = (row["item_id"] or "").partition(":")[0]  # the kind of the item that the send concerns, if any
        reply = held = None
        if text.strip() and (chat is not None or item_kind != "ask"):
            held = _declared_message(db, row["chat_id"], text, baseline.get("request_id"))
        if text.strip() and (chat is not None or item_kind != "ask") and held is None:
            message = blank_message(row["chat_id"], None, "agent", ts(now))
            message.update(text=text, format="markdown", ask=prose_parts(text)[0],
                           after_other_input=_after_other_input(db, row, observed))
            end = ":end" if row["state"] == "replied" else ""  # a second one (`_read_on`)
            reply = put_message(db, message, now, f"{REPLY_KEY}{row['send_id']}{end}", positron)
        if erred is None:
            _johns_delivery(ctx, row, "replied", None, now, positron)
        else:  # the words of a turn that then ended in an error: his message reads that, and the row is held
            _johns_delivery(ctx, row, "held_no_reply", erred, now, positron)
        if row["op"] == "answer" and item_kind == "stq":  # S2's line settles a steward answer left uncertain
            settle_unapplied(ctx, row["item_id"], row["send_id"], text, now)
        # (a reply won: the status of an error that it took the place of is kept no longer)
        kept = baseline if _LATE in baseline and erred is None else (
            _statusless(_wordless(baseline)) if erred is None else _settled(ctx, row, baseline))
        db.execute("UPDATE conductor_sends SET state = ?, reply_message_id = ?, baseline = ? WHERE send_id = ?",
                   ("replied" if erred is None else "held", (reply or held or {}).get("message_id"),
                    json.dumps(kept, ensure_ascii=False), row["send_id"]))
        if chat is not None and chat["chat"] is not None:
            turn = _turn_of(db, row["chat_id"])
            # A chat that rule 10 took out while its session worked on this send comes back with its reply, once no
            # other send to it waits: a steward's, with the receipt of an answer (C1.8, "What answers a message of
            # John's").
            left = (_left_as(chat, "moved_on") and turn == "john")
            bring_back = _johns_ask(row) or (reply is not None and _left_as(chat, "superseded")) or left
            # C1.8's rule 11 judges no reply to a write of John's own: his message's reply always brings the chat
            # back. The reply to a continuation that typed nothing of his brings back no judged chat that it leaves
            # asking nothing, and unparks it; one whose reading by the model is still to come is left to the
            # engine's next ticks.
            if bring_back and not johns_write(row["op"], row["message_id"]):
                asked = asks(ctx, _with_reply(chat, reply, turn, bring_back=False), text)
                if asked is None and ctx.engine is not None:
                    ctx.engine.awaits_reading(row["chat_id"])
                if not asked:
                    bring_back, chat = False, {**chat, "chat": {**chat["chat"], "parked": asked is None and
                                                                 chat["chat"]["parked"]}}
            if bring_back and chat["stream"] is None and ctx.engine is not None \
                    and ctx.engine.question_holds(chat, now):
                # One row for one question (C1.8): a card or a Pi call's item of the session stands, so the chat
                # stays out, noted, and comes back by the tick's rules when the question has gone.
                bring_back = False
            kept = (baseline.get("state") or {}).get(_REPLY) or {}  # words from before an answer that the chat has
            if kept.get("heard") == 1 and sanitize(kept.get("said") or "") == text \
                    and not _still_sent(db, kept["since"]):
                reply = None  # its question stands
            back = put_item(db, _with_reply(chat, reply, turn, bring_back=bring_back), now, ctx.tag_key)
            if (chat["stream"] is None and back["stream"] is not None and level_of(back) is not None
                    and johns_write(row["op"], row["message_id"])):
                # The reply to a write of John's own brought back his chat, one that notifies: it arrives again
                # for the notifier, as an item's first arrival does, once (C7.9; the review of 8c4abc88, finding 7).
                arrive_again(db, back["id"], now)
    _POLL_FAILED.pop(row["send_id"], None)
    _LATE_POLLED.pop(row["send_id"], None)
    return 1 if erred is None else 0


def _left_as(chat: dict, code: str) -> bool:
    """Whether `chat` is out of the stream as `resolved_elsewhere` for the reason `code`. `superseded` is a chat
    put out by a declared poll of its session, whose question was the chat's newest agent message (C8.12, "One
    wait, one row"), and due back with the session's next agent message."""
    return chat["state"] == "resolved_elsewhere" and (chat["reason"] or {}).get("code") == code


def _johns_ask(row: sqlite3.Row) -> bool:
    """Whether the send `row` carried an ask of John's own, whose reply brings a chat done for now back to the stream,
    no longer parked (§7.3, UX-9): his message, a Send again, More or Digest (`_JOHNS`); and a continuation that
    names a message of his, the text of a No, then chat that R8 typed into the dialog, which is the unfinished turn
    that parked the chat (C3.3). A continuation with none, a Chat on a menu's, is no ask of his: its reply joins the
    chat where John left it."""
    return row["op"] in _JOHNS or (row["op"] == "chat" and row["message_id"] is not None)


def _unmatched(ctx: Context, row: sqlite3.Row, now: float, *, baseline: dict | None = None,
               event: str = "conductor.unmatched", line: str | None = _NO_REPLY_LINE, state: str = "held_no_reply",
               **logged: object) -> None:
    """A row whose reply cannot be matched from its baseline any more, its poll held by the copy or answered out of
    form, or its reply not come within the hour: the row ends `held`, with `baseline` as its baseline when given, the
    one its last poll left, John's message reads `Held: no reply yet; check the session`, and the chat's turn follows.
    A chat that had left the stream as `moved_on` while its session worked on the send comes back to it, once no
    other send to it waits, so that the hold's line is seen on the page (C1.8's rule 10). It is logged as `event`.
    For a Positron session's send the row keeps no status, whatever else it keeps (`_settled`). It keeps none of
    the words that its polls carried either, unless it is one polled again whose turn has an error for its newest
    message, not yet taken for its end: those words stay, and they alone (`_carried`).
    A row whose turn ended in an error ends so too, with `line`, the line that says it, in that line's place, and
    what the log says of it besides in `logged` (`_match`; CC-212). So does one with another delivery `state` (CC-235):
    `held_uncertain`, which brings back a chat that he had put away too, and `replied`, the row's own state then. Where
    that is a command's, which nobody waited for, the chat's turn is no send's to set and there is no line to be seen:
    the chat stays as it is, but that it is parked on the command no longer (CC-255)."""
    log_event(event, send=row["send_id"], **logged)
    with txn(ctx.db):
        if not _still_sent(ctx.db, row["send_id"]):
            return
        silent = state == "replied" and not _awaits_reply(ctx.db, row["send_id"])
        if baseline is None:  # the one that the row has: without the words that its polls carried, as any is
            try:
                baseline = json.loads(row["baseline"] or "null")
            except ValueError:
                baseline = None
        kept = _carried(ctx, row, baseline) if isinstance(baseline, dict) else None
        ctx.db.execute("UPDATE conductor_sends SET state = ?, baseline = COALESCE(?, baseline) WHERE send_id = ?",
                       (state if state == "replied" else "held",
                        None if kept is None else json.dumps(kept, ensure_ascii=False), row["send_id"]))
        chat = get_item(ctx.db, row["chat_id"])
        _johns_delivery(ctx, row, state, line, now, True if chat is None else chat["positron"])
        if state == "held_uncertain":
            back_undelivered(ctx, row["chat_id"], row["device_id"], row["message_id"], {"state": state, "line": line},
                             now)
            chat = get_item(ctx.db, row["chat_id"])
            if chat is not None and (chat["state"] == "done_for_now" or _left_as(chat, "superseded")):
                put_item(ctx.db, reopen(chat), now, ctx.tag_key)
            # (a reply from a notification was dealt with as it was queued: its row is asked again for its one line)
            ctx.db.execute("UPDATE answers SET payload = json_remove(payload, '$.lined') WHERE device_id = ? AND "
                           "answer_id = ?", (HA_DEVICE, row["message_id"]))
        if silent:
            repark(ctx, row["chat_id"], now)
        else:
            _turn_follows(ctx, row["chat_id"], now)
            chat = get_item(ctx.db, row["chat_id"])
            if chat is not None and _left_as(chat, "moved_on") and _turn_of(ctx.db, row["chat_id"]) == "john":
                put_item(ctx.db, reopen(chat), now, ctx.tag_key)  # so that the hold's line is seen on the page (C1.8)
    _POLL_FAILED.pop(row["send_id"], None)


def _still_sent(db: sqlite3.Connection, send_id: str) -> bool:
    """Whether the send's row still awaits its reply, read in the caller's transaction, so that a row is ended once."""
    return db.execute("SELECT 1 FROM conductor_sends WHERE send_id = ? AND state = 'sent'",
                      (send_id,)).fetchone() is not None


def _awaiting(db: sqlite3.Connection, send_id: str) -> bool:
    """Whether a reply may still be matched to the send's row, read in the caller's transaction, so that a reply is
    written once: the row `sent`, or held for want of a reply in its hour and polled again (M22), or read on for the
    turn's last words (`_read_on`)."""
    return db.execute("SELECT 1 FROM conductor_sends WHERE send_id = ? AND (state = 'sent' OR (state IN ('held', "
                      f"'replied') AND {_MARKED_LATE}))", (send_id,)).fetchone() is not None


def _johns_delivery(ctx: Context, row: sqlite3.Row, state: str, line: str | None, now: float, positron: bool) -> None:
    """In the caller's transaction: John's message that the row carried, if any, in `state` with `line`, its send's time
    kept and, once replied, the reply's; on the message and on its row of `answers`, the message's writer's
    (`receipts.writer_of`), unless that row is a held Chat's, whose receipt it keeps (`_rides_held_chat`)."""
    if row["message_id"] is None:
        return
    found = ctx.db.execute("SELECT source_key, data FROM messages WHERE chat_id = ? AND message_id = ?",
                           (row["chat_id"], row["message_id"])).fetchone()
    if found is None:
        return
    message = json.loads(found["data"])
    given = {**delivery(state, line), "sent_at": (message["delivery"] or {}).get("sent_at"),
             "replied_at": ts(now) if state == "replied" else None}
    put_message(ctx.db, {**message, "delivery": given}, now, found["source_key"], positron)
    if not _rides_held_chat(ctx.db, writer_of(message), message["message_id"]):
        record_delivery(ctx.db, writer_of(message), message["message_id"], given, None, now)


def _with_reply(chat: dict, reply: dict | None, turn: str, *, bring_back: bool) -> dict:
    """`chat` with `reply`, its newest agent message, as a copy (C1.1, C1.2): its `since` and `last_agent_at` the
    reply's time, its ask the reply's own, the `ask` that the message is stored with, and the chips and the risk that
    ask gives, as a discussion chat takes them from its newest agent message (Task 22), so that a message stored with
    no ask, the question that a recorded held Chat opens the chat on (`api.dialog.chat_recorded`), leaves the chat
    asking nothing and offering no chip, its whole text read as context (C1.2); its `turn`; and, for a reply to
    John's own ask (`bring_back`; `_johns_ask`), back in the stream when it was done for now or answered in the pane
    (§7.3), no longer parked. A reply with no text changes only the turn and
    that, and, with or without text, ends a prose question's hold on withdrawal's rule 3: the session has answered
    John since, so a question no longer at its location is no sign that it was answered in the pane (CC-9, Task 6's
    review); `native.kind` goes back to None until the scanner pages the session's next question."""
    out = copy.deepcopy(chat)
    out["chat"]["turn"] = turn
    if out["native"].get("kind") == "question":
        out["native"]["kind"] = None
    if reply is not None:
        ask = reply["ask"]
        context = around_ask(reply["text"]) if ask is not None else reply["text"] or None
        out.update(since=reply["at"], ask=ask, risk=assess(ask=ask, options=[], command=None, context=context))
        out["chat"].update(last_agent_at=reply["at"], quick_replies=quick_replies(ask))
    if bring_back and out["state"] in _BROUGHT_BACK:
        out = reopen(out)
    out["stream"] = stream_of(out)
    return out
