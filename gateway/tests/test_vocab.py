# gateway/tests/test_vocab.py
import json
import re
import string
from pathlib import Path

import pytest
from agent_inbox import health
from agent_inbox.ids import PIPE_CHECKS
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_item
from agent_inbox.shape.pages import shape_pipe
from agent_inbox.vocab import (REFUSALS, RECEIPTS, GatewayError, error_body, line,
                               already_answered_line, BREAKER_TRIPPED_WEB, CONTROL_EFFECTS, DEVICE_PENDING_APPROVE,
                               DELIVERY, NOTICE_ASKS, NOTICE_ASKS_ONE, REASONS, REPLY_MOST, SENDING_LINE,
                               AUTOMATION_LINES, BREAKER_CAUSES, HA_REFUSED_WORDS, KIND_LABELS, NOTIFICATION,
                               REPLACEMENTS)

TZ = "America/Los_Angeles"

def test_refusal_table_is_c11_1():
    # `store_busy` is gone: the Task 33 ruling keeps a store-busy message sending, so nothing says it. Amended for the
    # whole-branch review's finding on gitrepo.py:79 and M36 (the coordinator's rulings): `review_altered` and
    # `review_stale`, the phone's two refusals of an approval whose review it may not approve; phase 2A's `one_line`
    # and `placeholder_text`; phase 2B's `session_not_listed`; phase 2C's nine of the notification answer intake; web
    # push's three
    assert len(REFUSALS) == 89  # CC-179: page_outdated
    assert REFUSALS["item_changed"] == (409, "Item changed: look again.")
    assert REFUSALS["writes_disabled"] == (503, "Answers are switched off on hera. Switch them on at hera's terminal: agent-inbox enable.")
    assert REFUSALS["invalid_hold"] == (422, "The hold must be 0 to 10 seconds.")

def test_error_body_shape():
    status, body = error_body(GatewayError("router_drift", path="router"), TZ)
    assert status == 503
    assert body == {"error": {"code": "router_drift",
                              "reason": "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal.",
                              "args": {"path": "router"}, "retry_after_s": None}}
    status, body = error_body(GatewayError("rate_limited", n=7, retry_after_s=7), TZ)
    assert (status, body["error"]["reason"], body["error"]["retry_after_s"]) == (429, "Too many requests: wait 7 s.", 7)

def test_device_pending_lines():
    status, body = error_body(GatewayError("device_pending", awaiting=["terminal", "device"]), TZ)
    assert (status, body["error"]["reason"]) == (403, "Confirm the code on hera.")
    status, body = error_body(GatewayError("device_pending", awaiting=["device"]), TZ)
    assert body["error"]["reason"] == DEVICE_PENDING_APPROVE == "Approve this device from an enrolled one."

def test_times_print_in_heras_zone():
    assert line("Sending {key}, given {time} offline", TZ, key="A",
                time="2026-11-07T22:02:00.000Z") == "Sending A, given 14:02 offline"
    with pytest.raises(KeyError):
        line("Sending {key}", TZ)

def test_receipt_lines():
    assert RECEIPTS[("recorded", None)] == "✓ Recorded"
    assert RECEIPTS[("refused", "label_mismatch")] == "Labels differ: answer at the terminal"
    assert RECEIPTS[("dropped", "restart")] == "Not sent: gateway restarted"
    assert RECEIPTS[("refused", "not_sent")] == "Not sent"
    assert RECEIPTS[("refused", "router_drift")] == "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal"

def test_already_answered_variants():
    names = {"7c1e2b9a40d3": "iPhone"}
    assert already_answered_line({"by": "discord", "choice": "2"}, names, TZ) == "Already answered on Discord: 2."
    assert already_answered_line({"by": "app", "device_id": "7c1e2b9a40d3", "choice": "1"}, names, TZ) == "Already answered on iPhone: 1."
    assert already_answered_line({"by": "pane", "choice": "B"}, names, TZ) == "Already answered at the terminal (B)."
    assert already_answered_line({"by": "policy", "choice": "1"}, names, TZ) == "Approved by your standing policy."

def test_control_effects():
    assert line(CONTROL_EFFECTS["pause"], TZ, steward="nix-steward") == "pause nix-steward: it stops nudging and offering"

# Beyond the brief's seven: the tables against the contracts' own text, then what each interface does.

CONTRACTS = (Path(__file__).resolve().parents[2] / "docs" / "superpowers" / "specs"
             / "2026-11-07-agent-inbox-contracts.md")
RENAMES = {"{HH:MM}": "{hhmm}", "{device name}": "{device}", "{q-id}": "{q_id}", "{iPhone or Watch}": "{via}",
           "{secret, host or user}": "{what}"}

def contract_table(heading):
    """The rows of the table under the contracts' section `### <heading> `, each as its list of cells."""
    lines = CONTRACTS.read_text(encoding="utf-8").split("\n")
    start = next(i for i, text in enumerate(lines) if text.startswith(f"### {heading} "))
    rows = []
    for text in lines[start + 1:]:
        if text.startswith("#"):
            break
        if text.startswith("|"):
            rows.append([cell.strip() for cell in text.strip("|").split("|")])
    return rows[2:]  # the header and the rule under it

def quoted(cell):
    """The `quoted` texts of a table cell in order, with the contracts' placeholder names made Python's."""
    texts = re.findall(r"`([^`]+)`", cell)
    for old, new in RENAMES.items():
        texts = [text.replace(old, new) for text in texts]
    return texts

def contract_row(heading, first_cell):
    return next(row for row in contract_table(heading) if row[0] == first_cell)

def placeholders(template):
    return {name for _, name, _, _ in string.Formatter().parse(template) if name}

def test_refusals_are_c11_1_row_for_row():
    rows = contract_table("11.1")
    # amended for the whole-branch review's gitrepo.py:79 and M36: review_altered, review_stale; phase 2A: one_line,
    # and placeholder_text, a Reply's or a No, then chat's text that is its field's own placeholder; phase 2B:
    # session_not_listed; phase 2C: the intake's nine (ha_action to ha_device, unknown_tag, the three nonce refusals);
    # web push: push_off, push_host_refused, no_subscription
    # a typed answer's two (C8.19): secret_text, unseen_text; a hold's Reply (C8.25): command_reply
    assert len(rows) == 89
    # C11.1's `text_too_long` row prints its limit as `{n}` (the coordinator's ruling on Task 31, in 35c; the docs pass).
    assert REFUSALS == {quoted(code)[0]: (int(status), quoted(text)[0]) for code, status, text in rows}
    # C0.6 names these eleven statuses
    assert {status for status, _ in REFUSALS.values()} == {400, 401, 403, 404, 409, 410, 413, 422, 429, 500, 503}

def test_device_pending_has_the_two_lines_of_c11_1():
    row = contract_row("11.1", "`device_pending`")
    assert quoted(row[2]) == [REFUSALS["device_pending"][1], DEVICE_PENDING_APPROVE]

def test_breaker_tripped_has_the_two_lines_of_c11_1_and_the_second_is_the_web_modes():
    # The whole-branch review of the web gateway (the coordinator's ruling): a web device has no roster key, so in
    # the web mode the line names the reset there is, the terminal's (C3.6, CC-83). The first line is the native
    # one, kept byte for byte.
    row = contract_row("11.1", "`breaker_tripped`")
    assert quoted(row[2]) == [REFUSALS["breaker_tripped"][1], BREAKER_TRIPPED_WEB]
    assert REFUSALS["breaker_tripped"][1] == (
        "Answers paused: too many in a short time. Clear it from a paired device's roster.")
    assert BREAKER_TRIPPED_WEB == (
        "Answers paused: too many in a short time. Reset it at hera's terminal: agent-inbox breaker reset.")
    native = error_body(GatewayError("breaker_tripped"), TZ)
    assert native == (503, {"error": {"code": "breaker_tripped", "reason": REFUSALS["breaker_tripped"][1], "args": {},
                                      "retry_after_s": None}})
    assert error_body(GatewayError("breaker_tripped"), TZ, web=False) == native
    web = error_body(GatewayError("breaker_tripped"), TZ, web=True)
    assert web == (503, {"error": {**native[1]["error"], "reason": BREAKER_TRIPPED_WEB}})


@pytest.mark.parametrize("code", [code for code in REFUSALS if code != "breaker_tripped"])
def test_no_other_refusals_line_is_another_in_the_web_mode(code):
    status, template = REFUSALS[code]
    args = {name: SAMPLE[name] for name in placeholders(template)}
    assert error_body(GatewayError(code, **args), TZ, web=True) == error_body(GatewayError(code, **args), TZ)


@pytest.mark.parametrize("by,n", [("pane", 0), ("discord", 1), ("app", 2), ("ha", 3), ("policy", 4),
                                  ("steward-default", 5)])
def test_already_answered_lines_are_the_six_of_c11_1(by, n):
    lines = quoted(contract_row("11.1", "`already_answered`")[2])
    assert len(lines) == 6 and lines[0] == REFUSALS["already_answered"][1]
    winner = {"by": by, "device_id": "7c1e2b9a40d3", "choice": "B", "at": "2026-11-07T22:19:58.000Z"}
    got = already_answered_line(winner, {"7c1e2b9a40d3": "iPhone"}, TZ, default="hold")
    assert got == lines[n].format(key="B", device="iPhone", hhmm="22:19", default="hold")

def test_reasons_are_c1_5():
    rows = contract_table("1.5")
    # phase 2A: answered_chat; J82: moved_on, nothing_asked and expired; J90: not_delivered; C8.23: not_done
    assert len(rows) == 26
    assert REASONS == {quoted(code)[0]: tuple(quoted(text)) for code, text in rows}
    assert REASONS["cleared"][3] == "Hold ended {time}"  # phase 2D: a held page's, the row's fourth text (C8.10)

def test_the_reasons_of_an_item_that_is_no_longer_current_are_the_approved_ones():
    # John's J82 (2026-11-29): the texts that the web client shows for the codes the gateway writes.
    assert (REASONS["session_ended"], REASONS["moved_on"], REASONS["nothing_asked"], REASONS["expired"]) == (
        ("Session ended",), ("Session moved on",), ("Nothing asked",), ("Expired {time}",))
    gone = close(blank_item("pipe:reconcile:1", "notice", "pipeline"), "cleared", "expired", 1794090005.0, "America/Los_Angeles")
    assert (gone["state"], gone["stream"], gone["reason"]) == (
        "cleared", None, {"code": "expired", "text": "Expired 14:20", "at": "2026-11-07T22:20:05.000Z"})

def test_receipts_are_c11_2():
    expected = {}
    for state_cell, code_cell, text_cell in contract_table("11.2"):
        texts = quoted(text_cell)
        if not texts:
            continue  # `cancelled`: the strip closes
        state = quoted(state_cell)[0]
        # a code cell may gloss a code in parentheses, and the gloss quotes words that are not codes
        codes = re.findall(r"`([a-z_]+)`", re.sub(r"\([^)]*\)", "", code_cell)) or [None]
        for code in codes:
            expected[(state, code)] = texts[0]
        if state == "sending" and codes == [None]:
            expected[(state, "outbox")] = texts[1]  # "from the outbox"
        else:
            assert len(texts) == 1, state
    assert RECEIPTS == expected

QUEUED_CELL = ("`sent`, conductor route, `queued` (a working Claude session took it into its composer's queue, "
               "C8.6)")

# Which line of which C11.4 row each key of DELIVERY takes: the row's first cell, and the index of the line in
# its second.
DELIVERY_LINES = {
    ("saved", None): ("`saved`", 0),
    ("waiting", "queue-prior"): ("`waiting`, `queue-prior`", 0),
    ("waiting", "queue-source"): ("`waiting`, `queue-source`", 0),
    ("waiting", "queue-editor"): ("`waiting`, `queue-editor`", 0),
    ("not_picked_up", None): ("`not_picked_up`", 0),
    ("sending", None): ("`sending`", 0),
    ("sent", "discussion"): ("`sent`, discussion", 0),
    ("sent", "remote-unproven"): ("`sent`, discussion", 1),
    ("sent", "conductor"): ("`sent`, conductor route", 0),
    ("sent", "conductor-remote-unproven"): ("`sent`, conductor route", 1),
    ("sent", "queued"): (QUEUED_CELL, 0),
    ("sent", "queued-remote-unproven"): (QUEUED_CELL, 1),
    ("held_unsent", None): ("`held_unsent`", 0),
    ("held_unsent", "working"): ("`held_unsent`", 1),
    ("held_unsent", "menu"): ("`held_unsent`", 2),
    ("held_uncertain", None): ("`held_uncertain`", 0),
    ("held_no_reply", None): ("`held_no_reply`", 0),
    ("session_stopped", "not-sent"): ("`session_stopped`", 0),
    ("session_stopped", "sent"): ("`session_stopped`", 1),
}

def test_delivery_lines_are_c11_4():
    rows = {row[0]: quoted(row[1]) for row in contract_table("11.4")}
    assert DELIVERY == {key: rows[cell][n] for key, (cell, n) in DELIVERY_LINES.items()}
    used = {cell for cell, _ in DELIVERY_LINES.values()}
    assert [cell for cell in rows if cell not in used] == ["`replied`", "`refused`"]  # they have no line of their own

def test_a_store_busy_submit_has_no_refusal_line():
    # The coordinator's ruling on Task 33 (in 35c) took back the Task 14 drop: a message whose submit's outcome is unknown
    # stays `sending`, so neither C11.1 nor C11.4 names a store-busy line and the vocabulary has none.
    assert "store_busy" not in REFUSALS
    assert "store_busy" not in contract_row("11.4", "`refused`")[1]

# The C11.6 row, by its first cell, that each key of CONTROL_EFFECTS takes.
CONTROL_CELLS = {"pause": "`pause`", "resume": "`resume`", "close": "`close`", "drop": "`drop <name>`",
                 "undo": "`D-<n> undo`", "purpose": "`purpose`", "members": "`members`, `add`",
                 "add": "`members`, `add`", "channel": "`channel`"}

def test_control_effects_are_c11_6():
    rows = {row[0]: quoted(row[1])[0] for row in contract_table("11.6")}
    assert set(CONTROL_CELLS.values()) == set(rows)
    assert CONTROL_EFFECTS == {control: rows[cell] for control, cell in CONTROL_CELLS.items()}

def test_the_lines_of_a_sessions_own_question_are_c11_14():
    from agent_inbox.vocab import (CHAT_UNDER_QUESTION, EDITOR_HOLDS, EDITOR_OPEN, NATIVE_NOT_SENT, NO_TERMINAL,
                                   REVIEW_ASK, SEVERAL_CHOICES, SEVERAL_QUESTIONS, SUBMIT_ANSWERS, TYPED_ANSWER)
    rows = {quoted(row[0])[0]: quoted(row[1])[0] for row in contract_table("11.14")}
    assert rows == {"several_questions": SEVERAL_QUESTIONS, "several_choices": SEVERAL_CHOICES,
                    "typed_answer": TYPED_ANSWER, "no_terminal_mark": NO_TERMINAL, **NATIVE_NOT_SENT,
                    "editor_open": EDITOR_OPEN, "editor_holds": EDITOR_HOLDS,  # a box at its editor (CC-168)
                    "chat_under_question": CHAT_UNDER_QUESTION,      # the session's chat meanwhile (CC-170)
                    "review_ask": REVIEW_ASK, "submit_answers": SUBMIT_ANSWERS}  # a call of several (C8.18)
    assert "other_step" in NATIVE_NOT_SENT
    assert {"text_left", "no_editor", "at_editor"} < set(NATIVE_NOT_SENT)  # a typed answer's (C8.19)
    assert {"arrow_stuck", "arrow_sent", "arrow_moved"} < set(NATIVE_NOT_SENT)  # a Claude dialog's (C8.16)
    assert all(len(text) <= 72 for text in rows.values())
    assert all(text.startswith("Not sent: ") for text in NATIVE_NOT_SENT.values())

def test_notice_asks_are_c11_8_for_every_check():
    rows = contract_table("11.8")
    def key(check):   # a check of one host is keyed by its word alone
        return {"host-<host>": "host", "pi-unread-<host>": "pi-unread"}.get(check, check)
    assert NOTICE_ASKS == {key(quoted(check)[0]): quoted(ask)[0] for check, ask in rows}
    assert set(NOTICE_ASKS) == {key(check) for check in PIPE_CHECKS}

def test_placeholders_are_the_python_names_the_callers_pass():
    # the tables' own; `already_answered_line` fills the `{device}` of C11.1's winner lines
    templates = ([text for _, text in REFUSALS.values()] + [DEVICE_PENDING_APPROVE, BREAKER_TRIPPED_WEB]
                 + list(RECEIPTS.values())
                 + [text for texts in REASONS.values() for text in texts] + list(DELIVERY.values())
                 + list(NOTICE_ASKS.values()) + list(CONTROL_EFFECTS.values())
                 + list(REPLACEMENTS.values()) + [text for texts in NOTIFICATION.values() for text in texts])
    assert set().union(*map(placeholders, templates)) == {
        "key", "secs", "via", "default", "hhmm", "time", "time_s", "title", "n", "m", "where", "host", "effect", "age",
        "decision", "steward", "topic", "name", "q_id", "cause", "date", "what", "reason", "kind", "label", "by"}

def test_gateway_error_carries_its_parts():
    err = GatewayError("rate_limited", {"receipt": None}, 7, n=7)
    assert (err.code, err.args_, err.extra, err.retry_after_s) == ("rate_limited", {"n": 7}, {"receipt": None}, 7)
    bare = GatewayError("item_changed")
    assert (bare.args_, bare.extra, bare.retry_after_s) == ({}, {}, None)
    assert isinstance(bare, Exception) and str(bare) == "item_changed"

def test_line_prints_both_clocks_in_the_zone_it_is_given():
    stamp = "2026-11-07T22:20:05.000Z"
    assert line("Sent {time_s}", TZ, time_s=stamp) == "Sent 14:20:05"
    assert line("Done for now {time}", TZ, time=stamp) == "Done for now 14:20"
    assert line("{time} {time_s}", TZ, time=stamp, time_s=stamp) == "14:20 14:20:05"
    assert line("{time}", TZ, time="2026-07-07T22:02:00.000Z") == "15:02"  # summer time
    assert line("{time}", "UTC", time=stamp) == "22:20"
    with pytest.raises(ValueError):  # a time is a C0.3 timestamp, not a clock reading
        line("{time}", TZ, time="14:20")

def test_line_needs_a_value_for_every_placeholder_but_a_zero_is_one():
    with pytest.raises(KeyError):
        line("Sending {key}", TZ, key=None)
    assert line("Item changed: look again.", TZ, key="A", n=3) == "Item changed: look again."  # extras are ignored
    assert line("Too many requests: wait {n} s.", TZ, n=0) == "Too many requests: wait 0 s."

SAMPLE = {"key": "A", "device": "iPhone", "hhmm": "17:00", "default": "hold", "n": 7, "path": "router",
          "title": "ares-pipeline", "host": "clio", "effect": "pause nix-steward: it stops nudging and offering",
          "where": "the session on clio"}  # `not_answerable`'s, as its callers compose it (`vocab.where_of`)

@pytest.mark.parametrize("code", REFUSALS)
def test_every_refusal_makes_its_body(code):
    status, template = REFUSALS[code]
    args = {name: SAMPLE[name] for name in placeholders(template)}
    assert error_body(GatewayError(code, **args), TZ) == (status, {"error": {
        "code": code, "reason": template.format(**args), "args": args, "retry_after_s": None}})

def test_error_body_fails_loudly_on_a_bug():
    with pytest.raises(KeyError):
        error_body(GatewayError("no_such_code"), TZ)
    with pytest.raises(KeyError):
        error_body(GatewayError("rate_limited"), TZ)  # {n} has no value

def test_error_body_puts_extra_beside_error_and_leaves_args_as_they_were():
    winner = {"by": "discord", "device_id": None, "via": None, "choice": "2", "at": "2026-11-07T22:19:58.000Z"}
    assert error_body(GatewayError("already_answered", {"winner": winner}, key="2"), TZ) == (409, {  # C3.1's example
        "error": {"code": "already_answered", "reason": "Already answered on Discord: 2.", "args": {"key": "2"},
                  "retry_after_s": None},
        "winner": winner})
    stamp = "2026-11-07T22:02:00.000Z"
    _, body = error_body(GatewayError("item_changed", {"receipt": {"state": "recorded"}}, time=stamp), TZ)
    assert body["error"]["args"] == {"time": stamp} and body["receipt"] == {"state": "recorded"}

def test_confirm_control_shows_the_effect():
    effect = line(CONTROL_EFFECTS["pause"], TZ, steward="nix-steward")
    status, body = error_body(GatewayError("confirm_control", control="pause", effect=effect), TZ)
    assert (status, body["error"]["reason"]) == (422, "Confirm: pause nix-steward: it stops nudging and offering.")
    assert body["error"]["args"] == {"control": "pause", "effect": effect}

@pytest.mark.parametrize("awaiting,reason", [
    (["terminal"], "Confirm the code on hera."), (["device", "terminal"], "Confirm the code on hera."),
    ([], "Confirm the code on hera."), (None, "Confirm the code on hera."),
    (("device",), DEVICE_PENDING_APPROVE), (["device"], DEVICE_PENDING_APPROVE)])
def test_device_pending_asks_for_an_approval_only_when_that_is_all_it_awaits(awaiting, reason):
    err = GatewayError("device_pending") if awaiting is None else GatewayError("device_pending", awaiting=awaiting)
    assert error_body(err, TZ)[1]["error"]["reason"] == reason

def test_a_winner_is_named_by_the_roster_or_as_another_device():
    winner = {"by": "app", "device_id": "7c1e2b9a40d3", "via": None, "choice": "1", "at": "2026-11-07T22:19:58.000Z"}
    err = GatewayError("already_answered", {"winner": winner}, key="1")
    assert error_body(err, TZ, {"7c1e2b9a40d3": "iPad"})[1]["error"]["reason"] == "Already answered on iPad: 1."
    assert error_body(err, TZ, {})[1]["error"]["reason"] == "Already answered on another device: 1."
    assert error_body(err, TZ)[1]["error"]["reason"] == "Already answered on another device: 1."
    # with no winner the first line of C11.1's row stands
    assert error_body(GatewayError("already_answered", key="B"), TZ)[1]["error"]["reason"] == (
        "Already answered at the terminal (B).")

def test_a_default_that_won_prints_its_utc_time_and_its_words_only_for_a_personal_item():
    winner = {"by": "steward-default", "device_id": None, "via": None, "choice": "B", "at": "2026-11-07T22:19:58.000Z"}
    personal = GatewayError("already_answered", {"winner": winner}, key="B", default="hold", positron=False)
    positron = GatewayError("already_answered", {"winner": winner}, key="B", default="hold", positron=True)
    assert error_body(personal, TZ)[1]["error"]["reason"] == "Default applied 22:19Z: hold."
    assert error_body(personal, TZ)[1]["error"]["args"] == {"key": "B", "default": "hold", "positron": False}
    status, body = error_body(positron, TZ)
    assert (status, body["error"]["reason"]) == (409, "Default applied 22:19Z.")
    # the coordinator's ruling on Task 3: a Positron item's words leave the gateway in C1.6's four calls only
    assert body["error"]["args"] == {"key": "B", "positron": True}

@pytest.mark.parametrize("positron,args", [
    (True, {"key": "B", "positron": True}),
    (False, {"key": "B", "default": "hold", "title": "ares-pipeline", "positron": False}),
    (None, {"key": "B", "default": "hold", "title": "ares-pipeline", "positron": None})])
def test_args_leave_out_a_positron_items_title_and_default(positron, args):
    err = GatewayError("item_changed", key="B", default="hold", title="ares-pipeline", positron=positron)
    status, body = error_body(err, TZ)
    assert (status, body["error"]["reason"], body["error"]["args"]) == (409, "Item changed: look again.", args)
    assert err.args_ == {"key": "B", "default": "hold", "title": "ares-pipeline", "positron": positron}  # untouched

# The coordinator's ruling on Task 12 (P2): `reason` is composed from the args that leave out a Positron item's title
# and default, its `{title}` read as C1.6's placeholder, so neither word reaches the phone in a refusal's line.

def test_a_positron_items_target_paused_line_names_it_only_as_a_positron_item():
    paused = (503, {"error": {"code": "target_paused",
                              "reason": "Answers to Positron item are paused for ten minutes: three in a row were refused. Answer at its terminal.",
                              "args": {"positron": True}, "retry_after_s": None}})
    assert error_body(GatewayError("target_paused", title="ares-pipeline", positron=True), TZ) == paused
    assert error_body(GatewayError("target_paused", title=None, positron=True), TZ) == paused  # withheld already
    personal = GatewayError("target_paused", title="ares-pipeline", positron=False)
    assert error_body(personal, TZ)[1]["error"]["reason"] == (
        "Answers to ares-pipeline are paused for ten minutes: three in a row were refused. Answer at its terminal.")

@pytest.mark.parametrize("code", REFUSALS)
def test_no_refusal_line_carries_a_positron_items_title_or_default(code):
    args = {name: SAMPLE[name] for name in placeholders(REFUSALS[code][1])}
    err = GatewayError(code, **{**args, "title": "Ship ares-pipeline?", "default": "roll back ares-pipeline",
                                "positron": True})
    assert "ares-pipeline" not in json.dumps(error_body(err, TZ))

@pytest.mark.parametrize("by,expected", [
    ("pane", "Already answered at the terminal (B)."), ("worker", "Already answered at the terminal (B)."),
    ("unknown", "Already answered at the terminal (B)."), ("discord", "Already answered on Discord: B."),
    ("app", "Already answered on iPhone: B."), ("ha", "Already answered from a notification: B."),
    ("policy", "Approved by your standing policy."), ("steward-default", "Default applied 22:19Z: hold.")])
def test_already_answered_line_for_each_way_of_winning(by, expected):
    winner = {"by": by, "device_id": "7c1e2b9a40d3", "via": None, "choice": "B", "at": "2026-11-07T22:19:58.000Z"}
    assert already_answered_line(winner, {"7c1e2b9a40d3": "iPhone"}, TZ, default="hold") == expected

@pytest.mark.parametrize("choice", [None, ""])
@pytest.mark.parametrize("by,expected", [
    ("pane", "Already answered at the terminal."), ("worker", "Already answered at the terminal."),
    ("unknown", "Already answered at the terminal."), ("discord", "Already answered on Discord."),
    ("app", "Already answered on iPhone."), ("ha", "Already answered from a notification."),
    ("policy", "Approved by your standing policy."), ("steward-default", "Default applied 22:19Z: hold.")])
def test_a_winner_with_no_known_choice_drops_the_key_from_its_line(by, expected, choice):
    winner = {"by": by, "device_id": "7c1e2b9a40d3", "via": None, "choice": choice, "at": "2026-11-07T22:19:58.000Z"}
    assert already_answered_line(winner, {"7c1e2b9a40d3": "iPhone"}, TZ, default="hold") == expected

def test_a_default_that_is_not_known_is_left_out_rather_than_printed():
    winner = {"by": "steward-default", "choice": "B", "at": "2026-11-07T22:19:58.000Z"}
    assert already_answered_line(winner, {}, TZ) == "Default applied 22:19Z."
    assert already_answered_line(winner, {}, TZ, default=None) == "Default applied 22:19Z."

def test_a_winner_the_vocabulary_cannot_name_is_an_error_not_a_guess():
    with pytest.raises(KeyError):
        already_answered_line({"by": "robot", "choice": "1"}, {}, TZ)
    with pytest.raises(KeyError):  # a default's line prints its time
        already_answered_line({"by": "steward-default", "choice": "B"}, {}, TZ, default="hold")

def test_reasons_with_more_than_one_text_are_chosen_by_position():
    stamp = "2026-11-07T22:40:00.000Z"
    assert line(REASONS["answered"][0], TZ, key="A", secs=9) == "Answered A · 9 s"
    assert line(REASONS["answered"][1], TZ, key="1", via="iPhone") == "Answered 1 from the iPhone"
    assert [line(text, TZ, key="B") for text in REASONS["answered_in_pane"]] == [
        "Answered at the terminal", "Answered at the terminal: B"]
    assert [line(text, TZ, time=stamp) for text in REASONS["cleared"]] == [
        "Progress resumed 14:40", "Running again 14:40", "STATUS fresh again 14:40",
        "Hold ended 14:40"]  # amended for phase 2D: a held page's (C8.10)
    assert line(REASONS["default_applied"][0], TZ, default="hold", hhmm="17:00") == "Default applied: hold, 17:00Z"
    assert line(REASONS["not_applied"][0], TZ, default="hold", hhmm="17:00", key="B") == (
        "Default applied 17:00Z: hold; your B was not applied")

def test_receipt_lines_are_filled_from_their_arguments():
    assert line(RECEIPTS[("held", None)], TZ, key="A", title="ares-pipeline") == "Answered A · ares-pipeline · Undo"
    assert line(RECEIPTS[("sending", None)], TZ, key="A") == "Sending A"
    assert line(RECEIPTS[("sending", "outbox")], TZ, key="A", time="2026-11-07T22:02:00.000Z") == (
        "Sending A, given 14:02 offline")
    assert RECEIPTS[("refused", "claimed")] == RECEIPTS[("refused", "not_pending")] == "Already answered at the terminal"
    assert line(RECEIPTS[("refused", "closed")], TZ, decision="D-3") == "Already decided: D-3"
    assert line(RECEIPTS[("dropped", "resolved")], TZ, key="B") == "Not sent: already answered at the terminal (B)"
    assert line(RECEIPTS[("not_applied", None)], TZ, hhmm="17:00", default="hold", key="B") == (
        "Default applied 17:00Z: hold; your B was not applied")

def test_delivery_lines_are_filled_from_their_arguments():
    sent, stopped = "2026-11-07T22:20:05.000Z", "2026-11-07T22:40:00.000Z"
    assert line(DELIVERY[("sent", "discussion")], TZ, time_s=sent) == "Sent 14:20:05"
    assert line(DELIVERY[("sent", "remote-unproven")], TZ, time_s=sent) == "Sent 14:20:05 · outcome may be unconfirmed"
    assert line(DELIVERY[("waiting", "queue-source")], TZ, age="12 min") == "Saved; the session is working · 12 min"
    assert line(DELIVERY[("session_stopped", "not-sent")], TZ, time=stopped) == (
        "Session stopped 14:40; your message was not sent")
    assert line(DELIVERY[("session_stopped", "sent")], TZ, time=stopped) == "Session stopped 14:40; sent; no reply"

def test_notice_asks_are_filled_from_their_arguments():
    assert line(NOTICE_ASKS["host"], TZ, host="clio", n=11) == "clio unreachable 15 min with 11 open items"
    assert line(NOTICE_ASKS["ha-down"], TZ, time="2026-11-07T22:02:00.000Z") == (
        "Notifications down: Home Assistant unreachable since 14:02")
    assert line(NOTICE_ASKS["not-applied"], TZ, q_id="nix-4", key="B") == (
        "Default applied after your answer: nix-4, your B was not applied")
    assert line(NOTICE_ASKS["ha-refused"], TZ, what="secret") == "Notification answer refused: secret"

def test_control_effects_are_filled_from_their_arguments():
    args = {"steward": "nix-steward", "topic": "nix-config", "name": "pi", "n": 3}
    assert {control: line(effect, TZ, **args) for control, effect in CONTROL_EFFECTS.items()} == {
        "pause": "pause nix-steward: it stops nudging and offering", "resume": "resume nix-steward",
        "close": "close the topic +nix-config", "drop": "drop pi from the topic and orphan its items",
        "undo": "undo decision D-3", "purpose": "change the topic's purpose", "members": "add members to the topic",
        "add": "add members to the topic", "channel": "change the steward's channel"}


# The coordinator's ruling on Task 24 (applied in Task 25c): the Positron variants of the three C1.5 texts that quote a
# default are fixed texts, from one helper, which the lifecycle's reasons and the winner's line use.

from agent_inbox.vocab import POSITRON_REASONS, positron_line

AT = "2026-11-07T22:20:05.000Z"  # 14:20 in hera's zone


def test_the_three_positron_texts():
    assert positron_line("default_applied", TZ, hhmm="17:00") == "Default applied 17:00Z"  # C1.5's own prose
    assert positron_line("dropped", TZ, time=AT) == "Dropped 14:20"
    assert positron_line("not_applied", TZ, hhmm="17:00", key="B") == "Default applied 17:00Z; your B was not applied"
    # Nothing of the asker's: a default given is not printed, and none is needed.
    assert positron_line("default_applied", TZ, hhmm="17:00", default="hold") == "Default applied 17:00Z"


def test_only_a_text_that_quotes_a_default_has_a_positron_variant():
    for code in REASONS:
        if any("{default}" in text for text in REASONS[code]):
            assert "{default}" not in POSITRON_REASONS[code]
        else:
            with pytest.raises(KeyError):
                positron_line(code, TZ, key="B", time=AT, hhmm="17:00", secs=1, via="Watch")


def test_a_positron_items_steward_default_wins_with_the_fixed_text():
    winner = {"by": "steward-default", "choice": "B", "at": "2026-11-07T22:19:58.000Z"}
    assert already_answered_line(winner, {}, TZ, default="hold", positron=True) == "Default applied 22:19Z."
    assert already_answered_line(winner, {}, TZ, default="hold", positron=False) == "Default applied 22:19Z: hold."


# The coordinator's rulings on Tasks 30c and 31 (applied in Task 35c): C11.1's `text_too_long` line takes the limit
# that refused the text as `{n}`, and C11.2's `held` line without the title is an entry of its own.

from agent_inbox.vocab import HELD_UNTITLED


def test_text_too_long_names_the_limit_that_refused_the_text():
    assert REFUSALS["text_too_long"] == (422, "Too long: at most {n} characters.")
    assert error_body(GatewayError("text_too_long", n=300), TZ)[1]["error"]["reason"] == (
        "Too long: at most 300 characters.")
    assert quoted(contract_row("11.1", "`text_too_long`")[2]) == [REFUSALS["text_too_long"][1]]  # the row prints `{n}`


def test_the_held_line_without_its_title_is_an_entry_of_its_own():
    assert HELD_UNTITLED[None] == "Answered {key} · Undo"
    assert line(HELD_UNTITLED[None], TZ, key="A") == "Answered A · Undo"
    assert line(RECEIPTS[("held", None)], TZ, key="A", title="nix-steward") == "Answered A · nix-steward · Undo"


# Phase 2A (the amended contracts): a Reply, a held Chat and a No, then chat; the direct route's delivery lines.

def test_phase_2a_refusals():
    # 69 in phase 2A; phase 2B: session_not_listed; phase 2C: the intake's nine; web push: its three
    assert len(REFUSALS) == 89 and len(contract_table("11.1")) == 89
    assert REFUSALS["one_line"] == (422, "One line only: no line break or tab.")
    assert REFUSALS["placeholder_text"] == (422, "That is the field's own placeholder: word it differently.")
    assert REFUSALS["resend_needs_pane"] == (422, "Not sent: the session is no longer listed.")
    assert REFUSALS["roster_required"] == (
        403, "This needs the roster key (Face ID, Touch ID, Apple Watch or the login password).")
    assert REFUSALS["sig_required"] == (403, "The roster key is only for approvals.")
    assert REFUSALS["breaker_tripped"] == (
        503, "Answers paused: too many in a short time. Clear it from a paired device's roster.")
    assert REPLY_MOST == 2000


def test_phase_2a_receipts_reasons_and_lines():
    assert RECEIPTS[("held", "reply")] == "Replied · {title} · Undo"
    assert RECEIPTS[("held", "chat")] == "Chat · {title} · Undo"
    assert RECEIPTS[("held", "no_then_chat")] == "No, then chat · {title} · Undo"
    assert RECEIPTS[("refused", "draft_mismatch")] == "Not sent: the typed text did not match; nothing entered"
    assert REASONS["answered_chat"] == ("Continued in the chat", "Answered {key}, then chat")
    # J82 adds three: moved_on, nothing_asked and expired; J90 not_delivered; C8.23 not_done
    assert len(contract_table("1.5")) == 26
    assert DELIVERY[("sent", "queued")] == "Queued; the session is working"
    assert DELIVERY[("held_unsent", "working")] == "Not sent: the session is working"
    assert DELIVERY[("held_unsent", "menu")] == "Not sent: a menu or a draft is open in the session"
    assert SENDING_LINE == "Sending"


def test_untitled_held_lines_are_c11_0s():
    text = CONTRACTS.read_text(encoding="utf-8")
    assert HELD_UNTITLED == {None: "Answered {key} · Undo", "reply": "Replied · Undo", "chat": "Chat · Undo",
                             "no_then_chat": "No, then chat · Undo"}
    assert all(f"`{line}`" in text for line in HELD_UNTITLED.values())


# Phase 2B (the dashboard's contracts): C3.8's status words and their reasons, C11.9's doing lines, C11.1's
# `session_not_listed`, and the fleet's three sources of C10.1.

from agent_inbox.vocab import FLEET_STATUSES, FLEET_REASONS, DOING, FLEET_SOURCES


def test_fleet_reasons_are_c3_8_row_for_row():
    rows = contract_table("3.8")
    assert len(rows) == 26 == len(FLEET_REASONS)
    # the usage_limit row's When cell holds an escaped bar, which contract_table splits: a row is read from its two ends
    assert [quoted(row[-2])[0] for row in rows] == list(FLEET_REASONS)
    for row in rows:
        status, code = quoted(row[1])[0], quoted(row[-2])[0]
        assert FLEET_REASONS[code] == (status, tuple(quoted(row[-1])))
        assert int(row[0]) == FLEET_STATUSES.index(status) + 1 and row[2] == status.replace("_", " ").capitalize()
    assert FLEET_STATUSES == ("unreachable", "needs_you", "error", "limited", "paused", "stale", "working", "idle",
                              "stopped")
    assert FLEET_REASONS["host_unreachable"] == ("unreachable", ("{host} unreachable since {time}",))
    assert FLEET_REASONS["waiting_on_you"] == ("needs_you", ("{n} waiting on you",))
    assert FLEET_REASONS["process_exited"] == ("error", ("process exited with code {n}", "process exited"))
    assert FLEET_REASONS["usage_limit"] == ("limited", ("usage limit, resets {time}", "usage limit"))
    assert FLEET_REASONS["paused"] == ("paused", ("paused since {hhmm}Z",))
    assert FLEET_REASONS["status_old"] == ("stale", ("no STATUS since {hhmm}Z",))
    assert FLEET_REASONS["no_progress"] == ("stale", ("no pane progress since {time}", "no pane progress for 30 min"))
    assert FLEET_REASONS["queued"] == ("stopped", ("queued; starts when its group has room",))


def test_doing_lines_are_c11_9_row_for_row():
    assert [quoted(row[1])[0] for row in contract_table("11.9")] == list(DOING.values())
    assert DOING == {"workflow_task": "workflow: {task}", "workflow": "workflow", "agent_task": "agent: {task}",
                     "agent": "agent", "shell": "background shell", "monitor": "monitor", "watcher": "watcher armed",
                     "other": "background work", "progress": " · {step}/{steps}", "elapsed": " · {elapsed}",
                     "detail": "{detail}"}


def test_session_not_listed_is_c11_1s_row():
    assert len(REFUSALS) == 89 and len(contract_table("11.1")) == 89  # phase 2C: the intake's nine; web push's three
    assert REFUSALS["session_not_listed"] == (404, "Session not listed.")
    assert list(REFUSALS)[list(REFUSALS).index("not_a_steward") + 1] == "session_not_listed"


def test_the_fleet_headers_failure_lines_name_the_sources_health_serves():
    text = CONTRACTS.read_text(encoding="utf-8")
    lines = {"channels": "Topics unreadable: agent-mail channels failed",
             "mail_doctor": "Mail pause unknown: agent-mail doctor failed",
             "session_output": "Last responses unreadable: agent-deck session output failed"}
    assert FLEET_SOURCES == tuple(lines)
    header = next(line for line in text.split("\n") if line.startswith("**The Fleet's header line**"))
    row = next(row for row in contract_table("11.10") if row[0].startswith("a fleet source that is"))
    for source, said in lines.items():
        assert f"`{source}`, `{said}`" in header and f"`{said}`" in row[1] and f"| `sources.{source}` |" in text


# Phase 2C (the notifier's contracts): C11.1's nine refusals of the notification answer intake, C0.5's four `ha-`
# checks, the three words of `ha-refused`, C11.5's replacements, C11.11's notification lines and the breaker's causes.

def test_the_intakes_refusals_are_c11_1s_rows():
    assert len(REFUSALS) == 89 == len(contract_table("11.1"))
    assert {code: REFUSALS[code] for code in ("ha_action", "ha_secret", "ha_source", "ha_user", "ha_device",
                                              "unknown_tag", "nonce_invalid", "nonce_used", "nonce_expired")} == {
        "ha_action": (400, "Notification answer refused: its action is not the inbox's."),
        "ha_secret": (401, "Notification answer refused: wrong secret."),
        "ha_source": (403, "Notification answer refused: not from Home Assistant's host."),
        "ha_user": (403, "Notification answer refused: not your Home Assistant user."),
        "ha_device": (403, "Notification answers are off: the iPhone is not an active device."),
        "unknown_tag": (404, "No item for that notification."),
        "nonce_invalid": (409, "That button no longer works."),
        "nonce_used": (409, "That button was already used."),
        "nonce_expired": (409, "That button has expired.")}


def test_each_refusal_stands_where_c11_1_has_it():
    assert list(REFUSALS) == [quoted(row[0])[0] for row in contract_table("11.1")]


def test_pipe_checks_are_c0_5s_seventeen():
    text = CONTRACTS.read_text(encoding="utf-8")
    listed = next(line for line in text.split("\n") if line.startswith("- **The gateway's notice checks**"))
    assert tuple(re.findall(r"`([a-z<>-]+)`", listed.split("):", 1)[1].split(". The episode")[0])) == PIPE_CHECKS
    assert (PIPE_CHECKS[-7:] == ("ha-down", "ha-limit", "ha-refused", "ha-unsent", "push-down", "pi-unread-<host>",
                                 "not-delivered") and len(PIPE_CHECKS) == 18)  # J90: `not-delivered`


def test_ha_unsent_counts_one_notification_in_the_singular():
    # RR6 of the first runs on the development gateway: `1 unsent notifications` was the vocabulary's own line
    assert quoted(contract_row("11.8", "`ha-unsent`")[1]) == [NOTICE_ASKS["ha-unsent"], NOTICE_ASKS_ONE["ha-unsent"]]
    assert set(NOTICE_ASKS_ONE) == {"ha-unsent"} and "{" not in NOTICE_ASKS_ONE["ha-unsent"]
    assert [health._ask("ha-unsent", TZ, n=n) for n in (1, 2, 11)] == [
        "Gateway restarted with 1 unsent notification", "Gateway restarted with 2 unsent notifications",
        "Gateway restarted with 11 unsent notifications"]
    assert health._ask("host-clio", TZ, host="clio", n=1) == "clio unreachable 15 min with 1 open items"   # C11.8 gives that row no other form


def test_ha_refused_names_one_of_three_words():
    assert HA_REFUSED_WORDS == ("secret", "host", "user")
    for word in HA_REFUSED_WORDS:
        assert line(NOTICE_ASKS["ha-refused"], TZ, what=word) == f"Notification answer refused: {word}"
    assert quoted(contract_row("11.8", "`ha-refused`")[1]) == [NOTICE_ASKS["ha-refused"]]


def test_replacements_are_c11_5():
    said = [text for row in contract_table("11.5") for text in quoted(row[1])]
    for code, text in REPLACEMENTS.items():
        assert text in said, code
    assert REPLACEMENTS == {"withdrawn": "{reason} · {time}", "unconfirmed": "Unconfirmed: check the terminal",
                            "changed": "Not sent: the question changed", "not_sent": "Not sent",
                            "answered_in_pane": "Not sent: already answered at the terminal ({key})",
                            "paused": "Not sent: answers paused on hera"}
    assert list(AUTOMATION_LINES) == quoted(contract_table("11.5")[-1][1])
    assert line(REPLACEMENTS["withdrawn"], TZ, reason="Answered at the terminal", time="2026-11-07T22:21:00.000Z") == (
        "Answered at the terminal · 14:21")


def test_notification_lines_are_c11_11_row_for_row():
    rows = contract_table("11.11")
    assert len(rows) == 11 == len(NOTIFICATION)
    assert [tuple(quoted(row[1])) for row in rows] == list(NOTIFICATION.values())
    assert list(NOTIFICATION) == ["kind", "title", "option", "default", "positron", "unfit", "answer", "button",
                                  "summary_title", "summary", "push_test"]
    assert NOTIFICATION["kind"] == tuple(KIND_LABELS.values()) == ("POLL", "YES/NO", "CHAT", "NOTICE")
    assert NOTIFICATION["title"] == ("{kind} · {title} · {host}", "{kind} ! · {title} · {host}", "{kind} · {host}",
                                     "{kind} ! · {host}")
    assert NOTIFICATION["default"] == ("Default by {by}: {default}", "Default: {default}", "Deadline {time}",
                                       "No deadline. The session waits.")
    assert NOTIFICATION["unfit"] == ("Open it in the app to read it whole.",)
    assert NOTIFICATION["button"] == ("Later", "Open", "Reply", "Mark read", "Done for now")
    assert NOTIFICATION["summary"] == ("{n} blocking items from {host}", "1 blocking item from {host}",
                                       "{n} blocking items", "1 blocking item")


def test_the_breakers_causes():
    assert BREAKER_CAUSES == ("rate-minute", "rate-hour", "roster", "digest", "ha-refused")


# Phase 2D: the one line of `agent-inbox report` that the vocabulary holds, the decision-89 signal's (C8.11).
from agent_inbox.vocab import REPORT_LINES
from tests.helpers import contract_section


def test_the_reports_steward_line_is_c8_11s():
    assert list(REPORT_LINES) == ["steward_lines"]
    # the section's back-quoted texts, line by line: its fenced example would pair the quotes of the lines after it
    said = [text for row in contract_section("8.11").split("\n") for text in quoted(row)]
    assert said.count(REPORT_LINES["steward_lines"]) == 1
    assert placeholders(REPORT_LINES["steward_lines"]) == {"lines", "stewards", "missed", "paged_twice", "undecided"}


# Web push (C7.10): its three refusals, the notice of its outage and the body of its test.

def test_web_pushs_three_refusals_its_notice_and_its_tests_line():
    assert {code: REFUSALS[code] for code in ("push_off", "push_host_refused", "no_subscription")} == {
        "push_off": (409, "Web push is not set up on hera."),
        "push_host_refused": (422, "This browser's push service is not one hera sends to."),
        "no_subscription": (422, "Web push is not on for this browser.")}
    codes = list(REFUSALS)
    assert codes[codes.index("nonce_expired") + 1] == "push_off"
    assert codes[codes.index("invalid_hold") + 1:][:2] == ["push_host_refused", "no_subscription"]
    assert PIPE_CHECKS[-3] == "push-down" and NOTICE_ASKS["push-down"] == "Web push down since {time}"
    assert line(NOTICE_ASKS["push-down"], TZ, time="2026-11-07T22:02:00.000Z") == "Web push down since 14:02"
    notice = shape_pipe("push-down", 1, "Web push down since 14:02", 1794090010.0, "hera", None)
    assert notice["id"] == "pipe:push-down:1" and notice["time_sensitive"]["value"] is True
    assert list(NOTIFICATION)[-1] == "push_test"
    assert NOTIFICATION["push_test"] == ("Notifications are on for this browser.",)
    assert not any(text.endswith("!") for _, text in REFUSALS.values())
