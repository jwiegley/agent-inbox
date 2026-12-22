"""The app's fixed vocabulary (C11, with C1.5's history reasons) and the error body of C0.6.

Each table holds the contracts' lines as they print them, with one change: a placeholder takes a Python name, so
`{HH:MM}` is `{hhmm}`, `{device name}` is `{device}`, `{q-id}` is `{q_id}`, `{iPhone or Watch}` is `{via}` and
`{secret, host or user}` is `{what}`. `line` fills a template and `error_body` makes a refusal's body. C11.5's
replacements and C11.11's notification lines are here too. The fleet's reasons and doing lines are C3.8's and C11.9's,
and C11.10's lines are the app's. `REPORT_LINES` holds the one line of `agent-inbox report`, read at hera's terminal,
that the contracts pin (C8.11).
"""
import re

from agent_inbox.clock import local_hhmm, local_hhmmss, parse_ts, utc_hhmm

# C11.0, CC-24, CC-50: the most characters of a Reply's and a No, then chat's text, the `{n}` of their `text_too_long`.
REPLY_MOST = 2000

# C11.1: each code's status and the first line of its row. The row of `already_answered` has six, which are
# `_WINNER_LINES`.
REFUSALS: dict[str, tuple[int, str]] = {
    "malformed": (400, "Malformed request."),
    "ha_action": (400, "Notification answer refused: its action is not the inbox's."),
    "signature_missing": (401, "Request not signed."),
    "signature_malformed": (401, "Request signature malformed."),
    "signature_stale": (401, "Request refused: this device's clock is off by more than a minute."),
    "nonce_replayed": (401, "Request refused: replayed."),
    "content_digest_mismatch": (401, "Request refused: the body does not match its digest."),
    "unknown_key": (401, "Request refused: unknown key."),
    "signature_invalid": (401, "Request refused: bad signature."),
    "pair_code_invalid": (401, "Pairing code invalid or expired: run agent-inbox pair again."),
    "ha_secret": (401, "Notification answer refused: wrong secret."),
    "device_pending": (403, "Confirm the code on hera."),
    "device_revoked": (403, "This device was revoked."),
    "ha_source": (403, "Notification answer refused: not from Home Assistant's host."),
    "ha_user": (403, "Notification answer refused: not your Home Assistant user."),
    "ha_device": (403, "Notification answers are off: the iPhone is not an active device."),
    "not_found": (404, "Item not found."),
    "hold_not_found": (404, "Nothing to undo."),
    "not_a_steward": (404, "No such steward."),
    "session_not_listed": (404, "Session not listed."),
    "unknown_decision": (404, "No such decision."),
    "unknown_tag": (404, "No item for that notification."),
    "already_answered": (409, "Already answered at the terminal ({key})."),
    "item_changed": (409, "Item changed: look again."),
    "labels_differ": (409, "Labels differ: answer at the terminal."),
    "hold_applied": (409, "Too late to undo: already sent."),
    "resend_unavailable": (409, "Nothing to send again."),
    "key_reused": (409, "This key is already enrolled: reset the app's keys and pair again."),
    "not_pending": (409, "That device is not waiting for approval."),
    "breaker_not_tripped": (409, "The breaker is not tripped."),
    "already_approved": (409, "Already approved."),
    "review_stale": (409, "The review changed: look again."),
    "nonce_invalid": (409, "That button no longer works."),
    "nonce_used": (409, "That button was already used."),
    "nonce_expired": (409, "That button has expired."),
    "push_off": (409, "Web push is not set up on hera."),  # C7.10: a call of web push while it is not configured
    "resync": (410, "Too far behind: reloading."),
    "too_large": (413, "Request too large."),
    "idempotency_mismatch": (422, "That answer was already sent with different content."),
    # What to do, and where (John's J99). `{where}` is the session and its host.
    "not_answerable": (422, "Answer at the terminal: {where}."),
    "needs_pane": (422, "Answer at the terminal."),
    # A message, or a Send again, to a session's chat that is marked as under a question of its session (C3.4;
    # CC-170): the mark's own line, so that the refusal reads what the chat itself says, and not `needs_pane`'s.
    "chat_under_question": (422, "A question is open in the session: answer it first."),
    "steward_not_ready": (422, "Answer at the terminal or on Discord: the steward has not read the app's label yet."),
    "invalid_choice": (422, "Not one of its options."),
    # One option sent for a question that takes several (C3.3; CC-179): the page is one from before such a
    # question was served with its boxes, and a reload brings the page that sends them.
    "page_outdated": (422, "This question takes several options. Reload the page to answer it."),
    "choice_needs_pane": (422, "This option needs the terminal."),
    # A tap on an option that the reader's look disabled meanwhile, the question's box at its editor of a typed
    # answer (C8.15; CC-168): the option's own reason, which is what he can do, and not `choice_needs_pane`.
    "editor_open": (422, "The box is at its typed answer: reply in words."),
    "editor_holds": (422, "Something is typed in the question's box: answer at the terminal."),
    "condition_not_allowed": (422, "A condition goes only with a steward's letter."),
    "use_answer_bar": (422, "Use the answer bar."),
    "confirm_control": (422, "Confirm: {effect}."),
    "confirm_command": (422, "Send as a command?"),
    # a Reply to a call that pi-warden held (C8.25), which is typed into Pi's composer as a message
    "command_reply": (422, "A reply that begins with / or ! would run as a command in Pi. Reword it, or answer at "
                           "the terminal."),
    "needs_confirmation": (422, "Confirm first."),
    "text_too_long": (422, "Too long: at most {n} characters."),  # `n` the limit that refused it (sanitize.outbound)
    "empty_text": (422, "Nothing to send."),
    "one_line": (422, "One line only: no line break or tab."),
    "placeholder_text": (422, "That is the field's own placeholder: word it differently."),
    # a typed answer to a session's own question (C8.19): the line is typed as John wrote it, or not at all
    "secret_text": (422, "Not sent: the answer looks like it holds a secret; type it at the terminal"),
    "unseen_text": (422, "Not sent: the answer holds characters that cannot be shown; type it again"),
    "use_done": (422, "A chat leaves with Done for now."),
    "notices_only": (422, "Only notices can be marked read together."),
    "chat_unavailable": (422, "Chat with this session at its terminal for now."),
    "resend_needs_pane": (422, "Not sent: the session is no longer listed."),
    "risky_path": (422, "Risky: answer it on the item screen."),
    "risky_outbox": (422, "Offline: answer it when hera is reachable."),
    "risky_needs_unlock": (422, "Not sent: unlock to answer this one."),
    "malformed_key": (422, "Not a P-256 public key."),
    "unknown_commit": (422, "Unknown commit."),
    "review_altered": (422, "Masked or invisible content in the diff: approve it at hera's terminal."),
    "invalid_hold": (422, "The hold must be 0 to 10 seconds."),
    # C7.10: a subscription whose endpoint's host is outside the allow-list, and a test asked of a device that holds
    # no subscription.
    "push_host_refused": (422, "This browser's push service is not one hera sends to."),
    "no_subscription": (422, "Web push is not on for this browser."),
    "rate_limited": (429, "Too many requests: wait {n} s."),
    "device_rate": (429, "Too many answers in a minute: wait a moment."),
    "internal": (500, "Gateway error: nothing sent."),
    # John's J99 of 2026-12-01: each says in plain words what happened and what he should do, and none names a
    # refresh, a copy or a path. `router_drift` takes `path` in its error's args alone.
    "writes_disabled": (503, "Answers are switched off on hera. Switch them on at hera's terminal: agent-inbox "
                             "enable."),
    "maintenance_active": (503, "The inbox is in maintenance on hera. Ask the operator to check the maintenance "
                                "marker and agent-inbox maintenance-resume; agent-inbox enable will not release it."),
    "breaker_tripped": (503, "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox "
                             "breaker reset."),
    "router_drift": (503, "This cannot be sent from the inbox: the director's router is not approved on hera. "
                          "Use the session's terminal."),
    "target_paused": (503, "Answers to {title} are paused for ten minutes: three in a row were refused. Answer at "
                           "its terminal."),
    "host_unreachable": (503, "{host} unreachable: answer when it is back."),
}
def where_of(asker: dict, positron: bool) -> str:
    """An item's session and its host, as a line names them, from its `asker` and its Positron flag: `<title> on
    <host>`; `the session on <host>` for a Positron item, whose title no served form carries (C1.6), and for one
    with no title; and the host left out where the item names none."""
    title = None if positron else asker.get("title")
    host = asker.get("host")
    named = title or "the session"
    return named if not host else f"{named} on {host}"


def at_terminal(asker: dict, positron: bool) -> str:
    """NEEDS_PANE_FOR_NOW for the item of `asker`: `Answer at the terminal: <title> on <host>` (`where_of`)."""
    return NEEDS_PANE_FOR_NOW.format(where=where_of(asker, positron))


def not_answerable(item: dict) -> "GatewayError":
    """The refusal `not_answerable` of a call on `item`, its line naming the terminal to answer at."""
    return GatewayError("not_answerable", where=where_of(item["asker"], item["positron"]))


# The lines of `not_answerable` and `needs_pane` without their closing period, which is how an item's own fields carry
# them: the reason of a disabled escape (C1.2's own example) and `marks.needs_pane`. Each is taken from its refusal, so
# that the two cannot drift, and every shaper that says an item needs the pane imports them from here.
# NEEDS_PANE_FOR_NOW is the line's template: a shaper writes it as it stands, and the item's session and host are
# filled in once the item names them (`at_terminal`, `shape.common.name_terminal`), so that no item is stored or
# served with the placeholder.
NEEDS_PANE_FOR_NOW = REFUSALS["not_answerable"][1].removesuffix(".")
ANSWER_AT = NEEDS_PANE_FOR_NOW.removesuffix("{where}")  # `Answer at the terminal: `, before the session and its host
ANSWER_IN_PANE = REFUSALS["needs_pane"][1].removesuffix(".")

# C8.15: why the inbox does not answer a Pi session's own question, as the item's `marks.needs_pane` and each of its
# options' reason say it: the call asks several questions together; its question takes several choices; it takes
# only words of John's own; or its session has no terminal that the gateway can name. Any other cause, a risky or a
# protected question among them, is ANSWER_IN_PANE.
SEVERAL_QUESTIONS = "Several questions: answer at the terminal"
SEVERAL_CHOICES = "Several choices: answer at the terminal"
TYPED_ANSWER = "A typed answer: answer at the terminal"
NO_TERMINAL = "The session's terminal cannot be reached"
# C8.15, C8.19 (CC-168): the reason of an option of a Pi question whose box the reader saw at its editor of a
# typed answer, where no list stands to choose from: while the editor is empty, his own words still answer it,
# by the item's Reply; once it holds words nothing of the inbox's is typed there, and the Reply says the same.
# Since CC-196 an option whose label the gateway types stays enabled at the empty editor, a tap on it being sent
# as his typed answer, and EDITOR_OPEN is the reason of the other options there alone.
# Neither is the item's `marks.needs_pane`: the question stays a row. Each is the line of the refusal that a tap
# on such an option meets at the answer call, without its period (`editor_open`, `editor_holds`; C11.1).
EDITOR_OPEN = REFUSALS["editor_open"][1].removesuffix(".")
EDITOR_HOLDS = REFUSALS["editor_holds"][1].removesuffix(".")
# C3.4, C1.2 (CC-170): the mark of a session's chat of the direct route, and the reason of its Chat, while the
# reader reads the session standing in a call's dialog, where typed text would go into the dialog's box.
# It is the line of the refusal that a write to such a chat meets, without its period (`chat_under_question`).
CHAT_UNDER_QUESTION = REFUSALS["chat_under_question"][1].removesuffix(".")
# C8.15, C8.16, C11.2: the texts of the receipt `refused`, `not_sent` of an answer that the gateway did not type
# into a Pi session's box or a Claude session's dialog, by what stopped it (`executors.native`): each says that
# nothing was sent, and why. The lines of an arrow are a Claude session's alone, whose dialog takes no digit.
NATIVE_NOT_SENT = {
    "no_terminal": "Not sent: the session's terminal cannot be reached",
    "no_record": "Not sent: the session's own record could not be read",
    "changed": "Not sent: the question is not as it was shown",
    "scrolled": "Not sent: the session's terminal is scrolled back",
    "no_box": "Not sent: the question is not on the session's screen",
    "other_box": "Not sent: the screen shows another question",
    # words in the box's filter, in the row or the editor of a typed answer, or a comment turned on: they are
    # cleared at the terminal, or the question finished there, and no try is made again meanwhile (CC-190)
    "typed_into": "Not sent: something is typed in the box; clear it at the terminal",
    "wrong_row": "Not sent: the pointer did not reach the option; a digit was typed",
    "digit_typed": "Not sent: the box could not be checked; a digit may have been typed",
    # the digit that proves a box live moved the pointer off the option meant, and the answer stopped after it
    "moved": "Not sent: a digit was typed; the pointer was last seen on option {n}",
    "arrow_stuck": "Not sent: the pointer did not reach the option; an arrow was sent",
    "arrow_sent": "Not sent: the dialog could not be checked; an arrow may have been sent",
    # an arrow left the pointer on another row than it stood on, and the answer stopped after it
    "arrow_moved": "Not sent: an arrow was sent; the pointer was last seen on row {n}",
    "unbegun": "Not sent: stopped before any key was sent",
    "at_terminal": "Not sent: answer at the terminal",
    # a call of several questions (C8.18): the dialog shows another question than the item did, or its review, or
    # other answers than the item's review showed; nothing was sent, and the item is put where the dialog is
    "other_step": "Not sent: the dialog is at another step, which is shown here now",
    # a typed answer (C8.19): its text was typed and could not be seen as typed, nor seen erased, so it may stand
    # in the box; and pi-ask-user's editor did not open on Enter at the typed answer's row
    "text_left": "Not sent: text may stand in the question's box at the terminal",
    "no_editor": "Not sent: the box did not open its editor for a typed answer",
    # an option's tap that found the box of its question at its editor of a typed answer, empty, while its item
    # said the list still: no list is on the screen to choose from, and Escape, which would bring it back, is
    # never sent (CC-168). A tap on an item that says the editor is typed there as its option's label (CC-196)
    "at_editor": "Not sent: the box is at its typed answer; reply in words",
    # an answer that is a message into the session's chat, a call that pi-warden held (`executors.wardensteer`):
    # the direct route's own refusals before it types (C8.6)
    "working": "Not sent: the session is working",
    "menu": "Not sent: a question is open in the session",
    "turn_unsettled": "Not sent: another message to the session is still on its way",
    "session_stopped": "Not sent: the session is stopped",
    "session_changed": "Not sent: the session is not as it was listed",
    # a question that takes several options (C8.16, "A question that takes several options"; CC-179): boxes
    # found checked before any key, someone answering at the terminal (not tried again); a stop after a key, with
    # the boxes that were then seen checked, `{n}` of them; and a key whose effect on the boxes was not seen
    "boxes_checked": "Not sent: boxes are already checked at the terminal",
    # the dialog did not stand the same at the second look before the first key: someone is at the terminal
    "dialog_moved": "Not sent: the dialog changed at the terminal while it was read",
    "boxes_left": "Not sent: stopped with {n} checked; finish or clear it at the terminal",
    "box_unseen": "Not sent: a box may be checked; finish or clear it at the terminal",
    # a script's select dialog (CC-231): its key was sent to turn pi-goal-x's auditor on (J254), and its line was
    # not seen saying enabled; no row was moved to, and the key is not sent again unseen
    "auditor_off": "Not sent: the auditor did not turn on; its key may have been pressed",
}
# C8.23, C11.2: a goal draft's Confirm that pi-goal-x then refused, by the class of its result
# (`readers.pinative.GOAL_NOT_DONE`): the keys were sent and nothing was made or changed. The line is the answer's
# receipt and, without its head, the reason of the item, which leaves with it.
GOAL_NOT_DONE = {
    "tweak_not_applied": "Not done: the goal was not changed; look at the session",
    "goal_changed": "Not done: the goal changed while it was drafted; look at the session",
    "dialog_failed": "Not done: the dialog failed and no goal was made; look at the session",
}
# C1.5 (CC-234; John's J264): what an answered item of a message's suggested replies says after its own line, after
# `; `, once the `/goal-resume` that waited for the reply's turn to end has gone or stopped (`executors.turnwait`).
# A failure is no such line: the item's reason is then `not_done`, `Not done: ` and AFTER_REPLY_FAILED's line.
AFTER_REPLY = {
    "alone": "no goal was paused: the reply alone",
    "resumed": "then /goal-resume",
    "question": "/goal-resume not sent: a question came first",
    "went_on": "/goal-resume not sent: the session went on",
    "not_paused": "/goal-resume not sent: the goal was not paused any more",
    "stopped": "/goal-resume not sent: the session stopped or changed",
}
AFTER_REPLY_FAILED = {
    "unsent": "/goal-resume was not sent: {line}",
    "uncertain": "/goal-resume was typed and the session shows no resume; look at the session",
    "expired": "/goal-resume was not sent: the turn did not end within six hours",
}
# C8.29, C11.2: the three values of `review_finished`'s `{what}`: how a task list's review that the gateway's walk
# found answered at the terminal ended, by its call's own result; `ended` where the record has none, or another's.
REVIEW_FINISHED = {"confirmed": "was confirmed", "kept": "was kept", "ended": "ended"}
# C8.18, C11.14: the last step of the item of a call of several questions, its review: what it asks, and its one option.
REVIEW_ASK = "Submit these answers?"
SUBMIT_ANSWERS = "Submit answers"

# C11.1's six lines of `already_answered`, by the winner's `by` (C1.2). The pane's is the row's first line, and a
# worker's or an unknown winner's takes it too (C11.2).
_PANE_LINE = REFUSALS["already_answered"][1]
_WINNER_LINES = {
    "pane": _PANE_LINE,
    "worker": _PANE_LINE,
    "unknown": _PANE_LINE,
    "discord": "Already answered on Discord: {key}.",
    "app": "Already answered on {device}: {key}.",
    "ha": "Already answered from a notification: {key}.",
    "policy": "Approved by your standing policy.",
    "steward-default": "Default applied {hhmm}Z: {default}.",
}

# C11.2, keyed (receipt.state, receipt.code). `sending` has a second line, from the outbox, which takes the variant
# "outbox" where a code would be: the receipt's own `code` stays null. `cancelled` has no line (the strip closes).
# A held Reply, Chat and No, then chat take the `held` lines of their codes.
RECEIPTS: dict[tuple[str, str | None], str] = {
    ("held", None): "Answered {key} · {title} · Undo",
    ("held", "reply"): "Replied · {title} · Undo",
    ("held", "chat"): "Chat · {title} · Undo",
    ("held", "no_then_chat"): "No, then chat · {title} · Undo",
    # the one write that answers a whole form (C8.30): it names no key, and its lines say its answers in words
    ("held", "form"): "Submitting answers \u00b7 {title} \u00b7 Undo",
    ("sending", None): "Sending {key}",
    ("sending", "outbox"): "Sending {key}, given {time} offline",
    # the gateway's Confirm of a task list's whole review, while it turns the pages: the page that it is at (C8.29)
    ("sending", "turning"): "Confirming: page {n} of {m}",
    # a whole form's write as the gateway enters it (C8.30): begun, and then the question that was last entered
    # and seen ticked, of how many the call asks. Neither is final: its `recorded` follows, or what stopped it
    ("sending", "answers"): "Sending answers",
    ("sending", "entered"): "Entered {n} of {m}",
    ("sending", "pi_accepted"): "Pi accepted the answer · awaiting its record",
    ("recorded", None): "✓ Recorded",
    # A goal draft's dialog, answered (C8.23): what the session's own record says the row did
    ("recorded", "goal_created"): "✓ Goal created",
    ("recorded", "goal_changed"): "✓ Goal changed",
    ("recorded", "draft_kept"): "✓ Draft kept for refining",
    ("recorded", "draft_discarded"): "✓ Draft discarded",
    # A steward's answer, delivered: its session's own record shows the line (C8.17; John's ruling of 2026-12-02).
    # The item is answered with it.
    ("sent", None): "Sent to {steward}",
    # one question of a session's own call of several, chosen in its dialog: the item is open again at the next (C8.18)
    ("sent", "chosen"): "✓ Chosen {n} of {m}",
    # a row of a Claude session's rate-limit options menu, taken: the menu was seen gone, and its session's
    # record gains nothing that says so (C8.24)
    ("sent", "menu_closed"): "Sent: the menu closed",
    # Yes or No taken in pi-warden's approval dialog: the dialog was seen gone, and the call's result is not in
    # its session's record yet, a command that still runs or another dialog of the same message standing (C8.25)
    ("sent", "dialog_closed"): "Sent: the dialog closed",
    ("applied", None): "✓ Applied",
    # `Stay blocked`, the answer to a message's suggested replies that sends nothing (CC-234; John's J264)
    ("applied", "stayed"): "✓ Nothing sent",
    # and the steward's own word for it, its DECISIONS.md line, added whenever it comes; with a comma and no middle
    # dot (the coordinator's ruling of 2026-12-02, from John's review of the page: no chains of dots)
    ("applied", "recorded"): "Sent to {steward}, recorded as {decision}",
    ("awaiting_confirmation", None): "Sent; the display has not caught up",
    ("unconfirmed", None): "⚠ Unconfirmed: check the terminal",
    ("uncertain", None): "Uncertain: check the session",
    ("refused", "changed"): "That question changed or was answered locally. No input sent.",
    ("refused", "claimed"): "Already answered at the terminal",
    ("refused", "not_pending"): "Already answered at the terminal",
    ("refused", "label_mismatch"): "Labels differ: answer at the terminal",
    ("refused", "session_changed"): "Changed at the terminal: re-reading",
    ("refused", "draft_mismatch"): "Not sent: the typed text did not match; nothing entered",  # R6 and R8, C8.8
    ("refused", "box_open"): "Not sent: a box is open in the session; answer it there first",  # AR1's guard, C8.2
    ("refused", "closed"): "Already decided: {decision}",
    ("refused", "item_changed"): "Not sent: item changed",
    ("refused", "not_sent"): "Not sent",
    ("refused", "not_done"): "Not done",  # C8.23: its lines are GOAL_NOT_DONE's, one a class
    # the gateway's Confirm of a task list's whole review, ended at a page that it would not pass, after it had
    # turned a page and with nothing confirmed: the item closes, that page's own item follows, and no try follows
    # by itself (C8.29)
    ("refused", "review_stopped"): ("Stopped at page {n} of {m}: nothing was confirmed. Go on a page at a time, or "
                                    "finish at the terminal"),
    # and that walk where it found the call answered at the terminal after it had turned a page: `{what}` is
    # REVIEW_FINISHED's word of how, by the call's own result where the record has one. Never "nothing was
    # confirmed": the gateway does not know that
    ("refused", "review_finished"): "Stopped at page {n} of {m}: the review {what} at the terminal",
    ("refused", "router_drift"): ("This cannot be sent from the inbox: the director's router is not approved on "
                                  "hera. Use the session's terminal"),
    ("not_applied", None): "Default applied {hhmm}Z: {default}; your {key} was not applied",
    ("dropped", "resolved"): "Not sent: already answered at the terminal ({key})",
    ("dropped", "restart"): "Not sent: gateway restarted",
    ("dropped", "revoked"): "Not sent",  # C11.2: the hold of a device revoked meanwhile
    ("dropped", "not_sent"): "Not sent",  # C11.2: an applier that sent nothing (the coordinator's ruling on Task 33, in 35c)
    # An answer of John's that could not be delivered is kept, and the gateway tries again by itself (C8.21; John's
    # decision of 2026-12-01, J90): its receipt while it waits, the code its cause's (`NOT_DELIVERED`); once the
    # tries have ended, with the same code; and once the question was answered or changed meanwhile.
    ("retrying", None): "Answered {key}, not delivered yet: {reason}; trying again",
    ("undelivered", None): "Not delivered: {reason}",
    ("undelivered", "resolved"): "Not delivered: the question was answered or changed; your answer {key} was not applied",
}
# C8.21, C11.2: why an answer was not delivered, by its cause, the code that its receipt and its records carry: the
# native executors' own (NATIVE_NOT_SENT's lines without their head), the router's refusals that sent nothing, a
# pause, and a restart. `{n}` is the row that the pointer was last seen on. A cause that has no line here takes
# NOT_DELIVERED_PLAIN.
NOT_DELIVERED: dict[str, str] = {
    **{cause: text.removeprefix("Not sent: ") for cause, text in NATIVE_NOT_SENT.items()},
    "restart": "the gateway restarted",
    "target_paused": "answers to this session are paused",
    "writes_disabled": "answers are switched off",
    "maintenance_active": "inbox maintenance is active",
    "breaker_tripped": "answers are paused: the breaker tripped",
    "host_unreachable": "the session's host cannot be reached",
    "not_found": "the router does not hold this question",
    "publishing": "the question is still being posted",
    "box_open": "a box is open in the session",
    "box_card": "a box is open in the session",
    "pane_in_mode": "the session's terminal is scrolled back",
    "router_drift": "the director's router is not approved on hera",
    "label_mismatch": "the labels differ; answer at the terminal",
    "draft_mismatch": "the typed text did not match; nothing was entered",
    "copy_lacks_r1": "the router cannot answer this; answer at the terminal",
    # a steward's question, typed into its session by the conductor route (C8.6, C8.17; J99)
    "steward_unread": "the steward's files could not be read",
    "no_session": "the steward's session is not listed",
    "menu": "a question is open in the session",
    "working": "the session is working",
    "turn_unsettled": "another message to the session is still on its way",
    "session_stopped": "the session is stopped",
    "session_changed": "the session is not as it was listed",
}
NOT_DELIVERED_PLAIN = "nothing was sent"
# C8.21: the causes that no waiting mends, or under which nothing is typed again unseen: the answer is not tried
# again, and its notice is raised at once. `typed_into` is one since CC-190: what is typed in a question's box
# stays there until someone at the terminal clears it, and a try that came the moment he had would type under
# his hands, as `boxes_checked` has it.
NOT_DELIVERED_FINAL = frozenset({"at_terminal", "draft_mismatch", "text_left", "label_mismatch", "copy_lacks_r1",
                                 "always_allow", "no_text_path", "at_editor", "boxes_left", "box_unseen",
                                 "boxes_checked", "dialog_moved", "typed_into", "auditor_off"})
# C11.0's `held` lines without their title, keyed by the held receipt's code as RECEIPTS is: a strip for a Positron
# item, whose title no stored or pushed form carries (C1.6; the ruling self3140-5), and for an item whose asker has
# none to show.
# C11.2's two lines of a steward's delivered answer for a Positron item, which name no steward (C1.6), keyed as
# RECEIPTS is.
SENT_UNTITLED = {("sent", None): "Sent", ("applied", "recorded"): "Sent, recorded as {decision}"}
HELD_UNTITLED: dict[str | None, str] = {
    None: "Answered {key} · Undo",
    "reply": "Replied · Undo",
    "chat": "Chat · Undo",
    "no_then_chat": "No, then chat · Undo",
}

# C1.5, each code's texts in the table's order, chosen by the index a caller passes. `answered` 1 is a
# notification's line, 2 Auto-approve's (C8.22) and 3 that of a form answered whole (C8.30); `answered_chat` 1 is a
# No, then chat's; `answered_in_pane` 0 is
# a chat's and 1 carries the key;
# `cleared` 0 was a stall page's, which nothing writes since J92 (a stall is no item), 1 is an error page's, 2 a stale
# steward page's and 3 a held page's, whose hold ended (C8.10). `moved_on`, `nothing_asked` and `expired` are those of
# an item that is no longer current (C1.8's rules 9 to 12; John's decision of 2026-11-29, J82), with `session_ended`,
# which the first of those rules shares.
REASONS: dict[str, tuple[str, ...]] = {
    "answered": ("Answered {key} · {secs} s", "Answered {key} from the {via}",
                 "Auto-approved {key} · {time}", "Answers submitted \u00b7 {secs} s"),
    "answered_text": ("Answered (text)",),
    "answered_chat": ("Continued in the chat", "Answered {key}, then chat"),
    "answered_on_discord": ("Answered on Discord",),
    "answered_in_pane": ("Answered at the terminal", "Answered at the terminal: {key}"),
    "superseded": ("Superseded",),
    "question_gone": ("Question gone",),
    "session_ended": ("Session ended",),
    "moved_on": ("Session moved on",),
    "nothing_asked": ("Nothing asked",),
    "resolved_in_session": ("Resolved in the session",),
    "default_applied": ("Default applied: {default}, {hhmm}Z",),
    "dropped": ("Dropped: {default} applies",),
    "policy": ("Approved by your standing policy",),
    "marked_read": ("Marked read",),
    "noise": ("Noise",),
    "done_for_now": ("Done for now {time}",),
    "cleared": ("Progress resumed {time}", "Running again {time}", "STATUS fresh again {time}", "Hold ended {time}"),
    "expired": ("Expired {time}",),
    "not_sent_restart": ("Not sent: gateway restarted",),
    "not_delivered": ("Not delivered: {reason}",),  # C8.21: the tries of an answer of John's ended (J90)
    "not_done": ("Not done: {reason}",),  # C8.23: a goal draft's Confirm that pi-goal-x refused (GOAL_NOT_DONE)
    "uncertain": ("Uncertain: check the session",),
    "refused": ("Changed or answered at the terminal; nothing sent",),
    "not_applied": ("Default applied {hhmm}Z: {default}; your {key} was not applied",),
    "awaiting_confirmation": ("Sent; the display has not caught up",),
}

# The Positron variants of the three C1.5 texts that quote the item's default, which a Positron item's reason never
# does (C1.5, C1.6, C11.0): fixed texts, one per code, that quote nothing of the asker (the coordinator's ruling on
# Task 24). Beside each, its personal text in REASONS:
#   default_applied  "Default applied: {default}, {hhmm}Z"                             (C1.5's own prose for Positron)
#   dropped          "Dropped: {default} applies"
#   not_applied      "Default applied {hhmm}Z: {default}; your {key} was not applied"
# `{hhmm}` is the default's UTC time, as the personal text prints it; `{time}` the reason's own, in hera's zone.
POSITRON_REASONS: dict[str, str] = {
    "default_applied": "Default applied {hhmm}Z",
    "dropped": "Dropped {time}",
    "not_applied": "Default applied {hhmm}Z; your {key} was not applied",
}

# C11.4, keyed (delivery.state, variant). The variant is R2's `wait` for `waiting`; for `sent` the route
# ("discussion", or "remote-unproven" for a discussion on a remote host before its supervised test, or "conductor",
# or "conductor-remote-unproven" for the conductor route on such a host), or "queued" for a message a working Claude
# session took into its composer's queue (C8.6), "queued-remote-unproven" on such a host; for `held_unsent` on the
# direct route, why agent-deck refused before typing ("working" or "menu", C8.6); for `session_stopped` whether the
# message went out ("not-sent" or "sent"); for `held_no_reply` on the direct route, "turn-error" for a send whose
# session's turn ended in an error, and "turn-error-status" where the session's record gave that error's HTTP
# status, which a Positron session's line never says (C8.17; CC-212; `without_status`); else None.
# `replied` has no line, and a `refused` message shows the refusal's own line, so neither is here.
DELIVERY: dict[tuple[str, str | None], str] = {
    ("saved", None): "Saved",
    ("waiting", "queue-prior"): "Waiting for your previous message",
    ("waiting", "queue-source"): "Saved; the session is working · {age}",
    ("waiting", "queue-editor"): "Saved; a menu or a draft is open",
    # a message that the gateway keeps until its session's turn ends, and then sends (`executors.turnwait`; CC-234)
    ("waiting", "turn-end"): "Waits for the session’s turn to end",
    # and that the gateway's own look then did not send, one line for each reason (`turnwait.STOPS`)
    ("refused", "question"): "Not sent: a question came first",
    ("refused", "went_on"): "Not sent: the session went on",
    ("refused", "not_paused"): "Not sent: the goal is not paused any more",
    ("refused", "stopped"): "Not sent: the session stopped or changed",
    ("refused", "expired"): "Not sent: the turn did not end within six hours",
    # and one that a command was, whose own record showed it taken, as the record shows no prompt of a command
    ("sent", "taken"): "Sent; the session took it",
    ("not_picked_up", None): "Not yet picked up: check the bridge",
    ("sending", None): "Sending",
    ("sent", "discussion"): "Sent {time_s}",
    ("sent", "remote-unproven"): "Sent {time_s} · outcome may be unconfirmed",
    ("sent", "conductor"): "Sent; no reply matched yet",
    ("sent", "conductor-remote-unproven"): "Sent; no reply matched yet · outcome may be unconfirmed",
    ("sent", "queued"): "Queued; the session is working",
    ("sent", "queued-remote-unproven"): "Queued; the session is working · outcome may be unconfirmed",
    ("held_unsent", None): "Held: nothing sent",
    ("held_unsent", "working"): "Not sent: the session is working",
    ("held_unsent", "menu"): "Not sent: a menu or a draft is open in the session",
    ("held_uncertain", None): "Held: input may have landed; check the session",
    ("held_no_reply", None): "Held: no reply yet; check the session",
    ("held_no_reply", "turn-error"): "Sent; the session's turn ended in an error",
    ("held_no_reply", "turn-error-status"): "Sent; the session's turn ended in an error (HTTP {status})",
    ("session_stopped", "not-sent"): "Session stopped {time}; your message was not sent",
    ("session_stopped", "sent"): "Session stopped {time}; sent; no reply",
}
# C11.4, C1.6 (CC-212): the delivery lines that say an HTTP status, each as a pattern of the whole line, with the
# line that says the same without it: what a Positron chat's message reads, whatever was said before the chat
# was Positron's (`without_status`). The status is the only thing of a session's own record that any line holds.
_STATUS_LINES = tuple(
    (re.compile(re.escape(template).replace(re.escape("{status}"), "[0-9]{3}")),
     DELIVERY[(state, variant.removesuffix("-status"))])
    for (state, variant), template in DELIVERY.items() if variant is not None and variant.endswith("-status"))


def without_status(line: object) -> object:
    """`line`, a delivery's line or a receipt's text, as a Positron chat reads it (C1.6; CC-212): the fixed line
    of the same outcome where `line` is one of C11.4's that say an HTTP status, whole; else `line` as it stands,
    whatever it is."""
    if isinstance(line, str):
        for pattern, plain in _STATUS_LINES:
            if pattern.fullmatch(line):
                return plain
    return line


# C11.0: a Reply's and a held Chat's `sending` receipt has no key to name, and reads C11.4's `Sending`.
SENDING_LINE = DELIVERY[("sending", None)]

# C1.5's words for the source of an answer from a notification, by the `via` of its `app:ha:<via>:<answer_id>` reply
# (C8.2): the history's `Answered {key} from the {via}`, and the device that the gateway's `answer-unsigned` notice
# names for such a reply.
VIA_WORDS: dict[str, str] = {"iphone": "iPhone", "watch": "Watch"}

# C11.8, the `ask` of each gateway notice, keyed by its check, with `host-<host>` as `host`.
NOTICE_ASKS: dict[str, str] = {
    "scanner-silent": "Scanner has not completed a pass for 5 min",
    "host": "{host} unreachable 15 min with {n} open items",
    # What it is and what to do (John's J99). `{what}` names what is answered at the terminal meanwhile, by the
    # paths paused.
    "router-drift": ("The director's router copy on hera is not approved, so {what} are answered at the terminal. "
                     "To approve it, at hera's terminal: agent-inbox approve-router"),
    "router-changed": "Router changed: {n} files, {m} commits · Review",
    "reconcile": "Reconciliation: {n} pages reached Discord but not the app",
    "answer-unsigned": "An answer was recorded in your {name}'s name that it did not send",
    "not-applied": "Default applied after your answer: {q_id}, your {key} was not applied",
    "not-delivered": "Your answer {key} to {title} was not delivered: {reason}",  # C8.21 (J90)
    "breaker": "Answers paused: the breaker tripped ({cause})",
    "roster-unseen": "A device you did not approve is enrolled: {name}",
    "ha-down": "Notifications down: Home Assistant unreachable since {time}",
    "ha-limit": "Home Assistant's limit: {n} of 500 today",
    "ha-refused": "Notification answer refused: {what}",
    "ha-unsent": "Gateway restarted with {n} unsent notifications",
    "push-down": "Web push down since {time}",  # C7.10: every device that holds a push subscription is in its outage
    # C8.13, C8.14: the gateway's ssh cannot read the Pi sessions' files and the Claude sessions' transcripts on a
    # remote; keyed for `pi-unread-<host>`, the check's name from when it read Pi's alone
    "pi-unread": "Pi and Claude sessions on {host} unread since {time}: ssh failed",
}
# C11.8, C8.21: `not-delivered`'s ask for an answer to a session whose title is not shown, a Positron session's.
NOT_DELIVERED_UNTITLED = "Your answer {key} was not delivered: {reason}"
# C8.21: what stands for `{key}` in the lines of a typed answer that was not delivered, as C1.5's `Answered (text)`.
TEXT_KEY = "(text)"
# C8.30: what stands for the key of the one write that answers a whole form, which names no option: in the notice's
# `about.key` (C1.1). Its lines take no `{key}`: where the line of an answer names its key, this write's says its
# answers in words (FORM_LINES), and its coded receipts are RECEIPTS' (`held`, `form`; `sending`, `answers` and
# `entered`).
FORM_KEY = "answers"
# C8.30, C11.2, C11.8: the lines of that write which have no code of their own, by what each stands in for: the
# `held` line without its title (HELD_UNTITLED), the `retrying` line, the line of `undelivered`, `resolved`, and the
# notice's ask with and without the session's title (NOTICE_ASKS' `not-delivered`, NOT_DELIVERED_UNTITLED).
FORM_LINES: dict[str, str] = {
    "held_untitled": "Submitting answers \u00b7 Undo",
    "retrying": "Answers not delivered yet: {reason}; trying again",
    "resolved": "Not delivered: the question was answered or changed; your answers were not applied",
    "notice": "Your answers to {title} were not delivered: {reason}",
    "notice_untitled": "Your answers were not delivered: {reason}",
}
# C11.8: the ask of a notice whose `{n}` is 1, for each check whose row gives that form.
NOTICE_ASKS_ONE: dict[str, str] = {
    "ha-unsent": "Gateway restarted with 1 unsent notification",
}
# C11.8, C7.4: the three values of `ha-refused`'s `{what}`, a refusal for the secret, the host or the user, in the
# order of the intake's checks.
HA_REFUSED_WORDS: tuple[str, ...] = ("secret", "host", "user")

# C11.6, the effect line of a steward control, keyed by the control's own word: `drop <name>` is `drop` and
# `D-<n> undo` is `undo`.
CONTROL_EFFECTS: dict[str, str] = {
    "pause": "pause {steward}: it stops nudging and offering",
    "resume": "resume {steward}",
    "close": "close the topic +{topic}",
    "drop": "drop {name} from the topic and orphan its items",
    "undo": "undo decision D-{n}",
    "purpose": "change the topic's purpose",
    "members": "add members to the topic",
    "add": "add members to the topic",
    "channel": "change the steward's channel",
}

# C11.5, the lines the gateway composes as the body of a notification's replacement (C7.2). `withdrawn` is the line of
# an item closed after its notification: `{reason}` is the item's `reason.text` as it stands and `{time}` its reason's
# `at`. The lines C11.5 takes as they stand from elsewhere, a receipt's text, a delivery's line and a winner's line,
# are not repeated here.
REPLACEMENTS: dict[str, str] = {
    "withdrawn": "{reason} · {time}",
    "unconfirmed": "Unconfirmed: check the terminal",
    "changed": "Not sent: the question changed",
    "not_sent": "Not sent",
    "answered_in_pane": "Not sent: already answered at the terminal ({key})",
    "paused": "Not sent: answers paused on hera",
}
# C11.5's last row, the answer automation's own two lines, for when hera gave no answer and for when it refused
# without a line of its own (C7.3). The gateway never composes them: only the Home Assistant package and the
# development fleet's fake send them.
AUTOMATION_LINES: tuple[str, str] = ("Not sent: hera did not answer", "Not sent: hera refused the answer")

# C11.11, the lines of a notification the gateway posts (C7.2), in the table's row order, each row's lines in the
# row's own order: the title's kind label, the fifth for a session's question that lists no option (CC-203); the
# title, with and without the asker's title, the second and the fourth
# for a risky or protected item; an option of the body's options line, the second for the recommended one; the body's
# default line; a Positron item's body; the body of an item that does not fit; an answer button, the third and the
# fourth for the recommended option; the other buttons; the summary's title; the summary's body, the first two when
# all its items are on one host and none is Positron's; and the body of a web push test (C7.10), whose title is the
# summary's.
NOTIFICATION: dict[str, tuple[str, ...]] = {
    "kind": ("POLL", "YES/NO", "CHAT", "NOTICE", "ASK"),
    "title": ("{kind} · {title} · {host}", "{kind} ! · {title} · {host}", "{kind} · {host}", "{kind} ! · {host}"),
    "option": ("{key} {label}", "★{key} {label}"),
    "default": ("Default by {by}: {default}", "Default: {default}", "Deadline {time}",
                "No deadline. The session waits."),
    "positron": ("Positron item",),
    "unfit": ("Open it in the app to read it whole.",),
    "answer": ("{key} {label}", "{key}", "{key} {label} ★", "{key} ★"),
    "button": ("Later", "Open", "Reply", "Mark read", "Done for now"),
    "summary_title": ("Agent inbox",),
    "summary": ("{n} blocking items from {host}", "1 blocking item from {host}", "{n} blocking items",
                "1 blocking item"),
    "push_test": ("Notifications are on for this browser.",),
}
# C11.13, the terminal's line once it has revoked the device that is the notifier's phone, by `agent-inbox revoke`
# or by `pair`'s offer (C3.6, C6.1), in the table's row order: the first where gateway.toml's `ha_iphone` holds that
# device's id, and the second where it holds a pairing's name (C7.6). `{id}` is the revoked device's id and `{name}`
# the name as the key holds it.
PHONE_REVOKED: dict[str, str] = {
    "id": "{id} was ha_iphone in gateway.toml: Home Assistant's notifications are off until that key names an "
          "active device",
    "name": "{id} was the phone, which ha_iphone names as {name}: Home Assistant's notifications are off until a "
            "browser is paired under that name",
}
# C11.11's first row by the item's kind: the `{kind}` of a notification's title.
KIND_LABELS: dict[str, str] = {"poll": "POLL", "yesno": "YES/NO", "chat": "CHAT", "notice": "NOTICE"}
# And in the kind's place for a session's own question that lists no option, a poll by its kind and no poll to John
# (`model.asks_for_words`; CC-197, CC-203; John's J236): the word that the web page tags its row with.
ASK_LABEL = "ASK"

# The causes of a breaker's trip, the `{cause}` of its notice (C11.8's `breaker`): the last, `ha-refused`, is the
# notification answer intake's (C7.7).
BREAKER_CAUSES: tuple[str, ...] = ("rate-minute", "rate-hour", "digest", "ha-refused")

# C3.8: a fleet session's `status`, the nine values in the order of their precedence.
FLEET_STATUSES: tuple[str, ...] = ("unreachable", "needs_you", "error", "limited", "paused", "stale", "working",
                                   "idle", "stopped")

# C3.8, keyed by `reason.code` in the table's row order: the row's `status` and its `reason.text` lines. A row with
# two lines holds the one with a placeholder first and, second, the line for when that value is not known.
FLEET_REASONS: dict[str, tuple[str, tuple[str, ...]]] = {
    "host_unreachable": ("unreachable", ("{host} unreachable since {time}",)),
    "waiting_on_you": ("needs_you", ("{n} waiting on you",)),
    "menu_open": ("needs_you", ("menu open, not yet in the inbox",)),
    "auth_failed": ("error", ("authentication failed",)),
    "account_blocked": ("error", ("account blocked",)),
    "model_unavailable": ("error", ("model unavailable",)),
    "process_exited": ("error", ("process exited with code {n}", "process exited")),
    "exited_unknown": ("error", ("exited for an unknown reason",)),
    "error": ("error", ("agent-deck reports an error",)),
    "status_unknown": ("error", ("agent-deck status not known",)),
    "usage_limit": ("limited", ("usage limit, resets {time}", "usage limit")),
    "model_limit": ("limited", ("model limit, resets {time}", "model limit")),
    "paused": ("paused", ("paused since {hhmm}Z",)),
    "status_old": ("stale", ("no STATUS since {hhmm}Z",)),
    "no_progress": ("stale", ("no pane progress since {time}", "no pane progress for 30 min")),
    "starting": ("working", ("starting",)),
    "turn_running": ("working", ("turn running",)),
    "background_workflow": ("working", ("background workflow running",)),
    "background_agent": ("working", ("background agent running",)),
    "background_work": ("working", ("background work running",)),
    "at_prompt_shell": ("idle", ("at its prompt; a background shell runs",)),
    "at_prompt_monitor": ("idle", ("at its prompt; a monitor runs",)),
    "at_prompt_watcher": ("idle", ("at its prompt; a watcher is armed",)),
    "at_prompt": ("idle", ("at its prompt",)),
    "queued": ("stopped", ("queued; starts when its group has room",)),
    "stopped": ("stopped", ("stopped",)),
}

# C11.9, a fleet session's `doing`, in the table's order: a kind's line, with and without its task; then the two
# segments appended to a line, a workflow's progress and the elapsed time; then the line that is a `substate_detail`.
DOING: dict[str, str] = {
    "workflow_task": "workflow: {task}",
    "workflow": "workflow",
    "agent_task": "agent: {task}",
    "agent": "agent",
    "shell": "background shell",
    "monitor": "monitor",
    "watcher": "watcher armed",
    "other": "background work",
    "progress": " · {step}/{steps}",
    "elapsed": " · {elapsed}",
    "detail": "{detail}",
}

# C8.11, the lines of `agent-inbox report` at the terminal that the contracts pin, by the report's section:
# `steward_lines`, the decision-89 signal's counts (`stewardlines.report`), which the report prints last.
REPORT_LINES: dict[str, str] = {
    "steward_lines": ("Steward lines: {lines} from {stewards} stewards · missed {missed} · paged twice {paged_twice} "
                      "· undecided {undecided}"),
}

# C10.1: the fleet's three sources, the keys of the health snapshot's `sources` that the fleet adds. The failure line
# of each is the app's (C10.2, C11.10).
FLEET_SOURCES: tuple[str, ...] = ("channels", "mail_doctor", "session_output")

# The arguments of a refusal that carry a Positron item's words (C1.6's text set: `asker.title` and `default`), which
# its body leaves out, and what its line says in the title's place: C1.6's own words for such an item.
_POSITRON_WORDS = ("title", "default")
_POSITRON_TITLE = "Positron item"


class GatewayError(Exception):
    """A refusal, raised wherever it arises and turned into C0.6's body by `error_body`.

    `code` is a key of REFUSALS. `args_` holds the values that fill its line (`args` is the exception's own
    attribute). `extra` is what goes beside `error` in the body: C3.1's `winner`, a replay's `receipt`.
    `retry_after_s` is the body's `retry_after_s`."""

    def __init__(self, code: str, extra: dict | None = None, retry_after_s: int | None = None, **args: object) -> None:
        super().__init__(code)
        self.code = code
        self.args_ = args
        self.extra = extra or {}
        self.retry_after_s = retry_after_s


def pair_confirm_prompt(shown: str, name: str) -> str:
    """The terminal's question before it confirms a pairing (C6.3), the device named as the terminal named it, on one
    line: `Confirm on Phone Safari (web, no roster key): 239 620 matches? [y/N] `."""
    return f"Confirm on {' '.join(name.split())} (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "


def line(template: str, tz: str, **args: object) -> str:
    """Fill `template` from `args`. A value for `time` or `time_s` is a C0.3 timestamp, printed as `HH:MM` or
    `HH:MM:SS` in the zone `tz` (C11.0). A placeholder with no value, absent or None, is a KeyError."""
    shown = {name: value for name, value in args.items() if value is not None}
    if "time" in shown:
        shown["time"] = local_hhmm(parse_ts(shown["time"]), tz)
    if "time_s" in shown:
        shown["time_s"] = local_hhmmss(parse_ts(shown["time_s"]), tz)
    return template.format_map(shown)


def positron_line(code: str, tz: str, **fields: object) -> str:
    """The Positron text of C1.5's `code` (POSITRON_REASONS), filled from `fields` as `line` fills a template, in the
    zone `tz`: the line that a Positron item's reason, a winner's line and Task 35's not_applied receipt print, so that
    a default's text is never quoted and nothing of the line is left dangling. A code that quotes no default has no
    Positron text, a KeyError, and so is a placeholder with no value."""
    return line(POSITRON_REASONS[code], tz, **fields)


def already_answered_line(winner: dict, device_names: dict[str, str], tz: str, **args: object) -> str:
    """C11.1's line for an answer that won, by `winner["by"]` (a `by` outside C1.2's list is a KeyError).

    `winner` has C3.1's shape. `{key}` is its `choice`, `{device}` the name `device_names` gives its `device_id`
    (else "another device") and `{hhmm}` the UTC time of its `at`, which only a steward's default prints. `{default}`
    is `args["default"]`. `: {key}` or ` ({key})` is left out when the choice is unknown. A steward's default that
    cannot be quoted, the item being a Positron one (`args["positron"]`, C11.0) or its default not known, prints
    `default_applied`'s Positron text (`positron_line`) as the line, with its closing period."""
    by = winner["by"]
    template = _WINNER_LINES[by]
    choice = winner.get("choice")
    if choice is None or choice == "":
        template = template.replace(": {key}", "").replace(" ({key})", "")
    default = args.get("default")
    values = {"key": choice, "default": default}
    if by == "app":
        values["device"] = device_names.get(winner.get("device_id")) or "another device"
    if by == "steward-default":
        values["hhmm"] = utc_hhmm(parse_ts(winner["at"]))
        if args.get("positron") or default is None:
            return positron_line("default_applied", tz, **values) + "."
    return line(template, tz, **values)


def error_body(err: GatewayError, tz: str, device_names: dict[str, str] | None = None) -> tuple[int, dict]:
    """The status and the body of C0.6 for `err`, with `err.extra` beside `error`. `args` repeats `err.args_`, save a
    Positron item's title and default (`args.positron` true): C1.6 lets a Positron item's words out in four calls
    only, and a refusal is none of them (the coordinator's ruling on Task 3). `reason` is the code's line of REFUSALS
    filled from those same args, a Positron item's `{title}` reading `Positron item`, so that neither word reaches a
    line either (the coordinator's ruling on Task 12). An `already_answered` with a `winner` takes the winner's own
    line, naming a device by `device_names`. A code that REFUSALS lacks, or a line with a placeholder that has no
    value, is a KeyError."""
    status, template = REFUSALS[err.code]
    args, positron = err.args_, err.args_.get("positron")
    shown = {name: value for name, value in args.items() if not (positron and name in _POSITRON_WORDS)}
    winner = err.extra.get("winner")
    if err.code == "already_answered" and winner:
        reason = already_answered_line(winner, device_names or {}, tz, **shown)
    else:
        reason = line(template, tz, **shown, **({"title": _POSITRON_TITLE} if positron else {}))
    error = {"code": err.code, "reason": reason, "args": shown, "retry_after_s": err.retry_after_s}
    return status, {"error": error, **err.extra}
