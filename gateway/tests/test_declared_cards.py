# gateway/tests/test_declared_cards.py
"""A declaration beside a native menu, and one wait in one row (phase 2D, Task 8; contracts C8.12, "Beside a native
menu" and "One wait, one row"; G-20, the menu and the scanner's sight): a record that its session's next menu answers
decorates that menu's `qna:` card and makes no item of its own, the menu judged before the response within a tick;
and while a session has an `ask:` item whose declaration stands, open or marked read, or its chat carries a
declaration, the scanner's page of the same question, and the router's prose yes/no card of it, make nothing more;
a page of another question is any prose question's."""
import json
import logging

import pytest

from agent_inbox.declared import end
from agent_inbox.engine import Engine, merge
from agent_inbox.lifecycle import close, mark_read
from agent_inbox.readers.declarations import from_json
from agent_inbox.readers.routerstore import RouterRow
from agent_inbox.shape.declared import decorate_card, norm_declared, overlay
from agent_inbox.shape.pages import shape_page
from agent_inbox.sources import Output
from agent_inbox.store import get_item, newest_message, put_item, set_return_at, txn
from tests.fakes import FIXTURES, FakeSources
from tests.helpers import CTX_NOW, ha_ctx, ha_due, open_ids, router_row

# Test helpers
from tests.test_cards import TWO, menu_snapshot, transcript_of
from tests.test_declared_accept import (ARES, ARGV, ASK, BODY, HERA_UP, SESSIONS, accepted_ask, declare, events,
                                        message_count, page_pass, said, scene, tick_at, verdict, verdict_of)
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_chat import AT_PROMPT, CANARY, CHAT, NEXT, accepted_chat
from tests.test_engine_register import PROSE          # a prose yes/no's row, its snapshot's `reply_mode` `text`

CARD = "qna:2b3b5c56de32"
TRANSCRIPT = json.loads((FIXTURES / "transcript_menu.json").read_text())
ROW2 = router_row(created=CTX_NOW - 3)                # the fixture menu's row, made 3 s before the clock
CARD_ASK = "Which policy should be used for this evaluation?"
DECLARED = ("--recommended", "B", "--deadline", "2h", "--default", "B", "--protected", "--time-sensitive")

def card_scene(tmp_path, row=ROW2, transcript=TRANSCRIPT, *, tick=True):
    """Task 7a's scene with the menu's row in the router's store and its call in the transcript; with `tick`, the card
    registered by one tick at CTX_NOW."""
    ctx, engine, sources, spool = scene(tmp_path)
    sources.router_rows, sources.transcript = [RouterRow(**row)], transcript
    if tick:
        tick_at(ctx, engine, sources, CTX_NOW)
    return ctx, engine, sources, spool

def declare_for_card(spool, *, ask=CARD_ASK, first="Strict", second="Permissive", more=DECLARED, now=ROW2["created"] - 2):
    """A declaration that the fixture menu's card answers, made 2 s before the card's row. The card's own first label
    is `Strict (Recommended)`, which `Strict` answers to by C8.2's normalization."""
    return declare(spool.path, ["--ask", ask, "--option", f"A|{first}", "--option", f"B|{second}|nothing changes", *more], now=now)

def undecorated_card(tmp_path, row=ROW2, transcript=TRANSCRIPT):
    """The card as one tick registers it with no declaration."""
    ctx, *_ = card_scene(tmp_path / "plain", row, transcript)
    return get_item(ctx.db, CARD)

def declaration(tmp_path, *flags):
    """A Declaration of the tool's own making, with no options and `flags`."""
    return from_json(declare(tmp_path / "made", ["--ask", CARD_ASK, *flags], now=CTX_NOW))

def at_its_prompt(sources):
    """ARES at its prompt from here on: the fixture's sits in a menu, where a page is a menu's `page:` item (§4.3 row
    13), and a prose question is paged from a session at its prompt (CC-9; `tests.test_declared_chat.AT_PROMPT`)."""
    sources.sessions = dict(AT_PROMPT)


def test_a_declaration_that_the_menus_card_answers_decorates_it_and_makes_no_item(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    item, plain = get_item(ctx.db, CARD), undecorated_card(tmp_path)
    row = verdict_of(ctx, made["id"])
    assert open_ids(ctx) == [CARD] and (row["verdict"], row["item_id"], row["router_id"]) == ("card", CARD, "2b3b5c56de32")
    assert (item["shape"], item["time_sensitive"], item["deadline"]) == ("declared", {"value": True, "how": "declared"}, made["deadline"])
    assert item["default"] == {"text": plain["options"][1]["label"], "by_text": None}
    assert [o["recommended"] for o in item["options"]] == [True, False] == [o["recommended"] for o in plain["options"]]   # the menu's own mark stands
    assert (item["risk"]["level"], item["risk"]["rule"]) == ("protected", "declared-protected")
    assert item["blocking"] == {"value": True, "how": "modal", "blocks": None}
    for key in ("id", "source", "ask", "escapes", "native", "display_digest", "kind", "form"):
        assert item[key] == plain[key], key
    assert [(o["key"], o["label"], o["description"]) for o in item["options"]] == [(o["key"], o["label"], o["description"]) for o in plain["options"]]
    assert not (spool.path / (made["id"] + ".json")).exists() and get_item(ctx.db, "ask:" + made["id"]) is None

def test_a_declared_recommendation_marks_a_card_that_marks_none(tmp_path):
    labels = ["Strict", "Permissive"]                             # a menu that marks none of its own
    row = router_row(created=CTX_NOW - 3, snapshot=menu_snapshot(CARD_ASK, labels))
    ctx, engine, sources, spool = card_scene(tmp_path, row, transcript_of(CARD_ASK, labels))
    assert [o["recommended"] for o in get_item(ctx.db, CARD)["options"]] == [False, False]
    declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert [o["recommended"] for o in get_item(ctx.db, CARD)["options"]] == [False, True]

def test_it_is_decorated_in_the_tick_that_registers_the_card(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path, tick=False)     # the record and the row both there before the first tick
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW)
    assert get_item(ctx.db, CARD)["shape"] == "declared" and verdict(ctx, made["id"]) == ("card", None)

def test_a_higher_level_of_the_cards_own_keeps_its_rule_and_an_equal_one_names_the_declared(tmp_path):
    card = undecorated_card(tmp_path)                            # routine by its own rules
    own = {**card, "risk": {"level": "protected", "rule": "destructive-word", "context_word": "delete"}}
    assert decorate_card(own, declaration(tmp_path / "a", "--risky"), capped=False)["risk"] == own["risk"]
    equal = decorate_card(own, declaration(tmp_path / "b", "--protected"), capped=False)["risk"]
    assert (equal["level"], equal["rule"]) == ("protected", "declared-protected")
    raised = decorate_card(card, declaration(tmp_path / "c", "--risky"), capped=False)["risk"]
    assert (raised["level"], raised["rule"]) == ("risky", "declared-risky")
    assert decorate_card(card, declaration(tmp_path / "d"), capped=False)["risk"] == card["risk"]
    capped_card = decorate_card(card, declaration(tmp_path / "e", "--time-sensitive"), capped=True)
    assert (capped_card["shape"], capped_card["time_sensitive"]) == ("declared", card["time_sensitive"])

CHANGES = {"another_ask": dict(ask="Which policy?"), "a_label_the_card_lacks": dict(second="Lenient"),
           "two_declared_options_for_one_of_the_cards": dict(first="Strict", second="Strict (Recommended)"),
           "a_multi_question_form": {}}

@pytest.mark.parametrize("change", sorted(CHANGES))
def test_a_card_that_does_not_answer_to_the_declaration_drops_it_not_asked(tmp_path, change):
    transcript = TWO if change == "a_multi_question_form" else TRANSCRIPT       # tests/test_cards.py's form of two questions
    ctx, engine, sources, spool = card_scene(tmp_path, transcript=transcript)
    made = declare_for_card(spool, **CHANGES[change]); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) == ("dropped", "not_asked") and get_item(ctx.db, CARD)["shape"] == "derived"
    assert open_ids(ctx) == [CARD]

def test_labels_are_compared_by_c8_2s_normalization_without_its_prefix_clause():
    assert norm_declared("Pin   24.11 ") == norm_declared("Pin 24.11 (Recommended)") == "Pin 24.11"
    assert norm_declared("Pin") != norm_declared("Pin 24.11")              # a prefix is no answer: no pane wrapped a declared label

def test_a_card_from_a_row_created_before_the_record_decides_nothing(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool, now=ROW2["created"] + 1); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) is None and get_item(ctx.db, CARD)["shape"] == "derived"     # it waits for the response

def test_a_declaration_with_no_options_beside_a_menu_decorates_it_too(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare(spool.path, ["--ask", CARD_ASK, "--blocking", "--deadline", "1h"], now=ROW2["created"] - 2)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    item = get_item(ctx.db, CARD)
    assert (item["shape"], item["deadline"], item["default"]) == ("declared", made["deadline"], None)
    assert verdict(ctx, made["id"]) == ("card", None) and get_item(ctx.db, CHAT) is None

def test_overlay_leaves_a_card_whose_row_is_not_the_one_matched(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    row, plain = verdict_of(ctx, made["id"]), undecorated_card(tmp_path)
    assert plain["native"]["router_id"] == row["router_id"] and overlay(plain, row)["shape"] == "declared"
    later = {**plain, "native": {**plain["native"], "router_id": "dddddddddddd"}}     # the item's current step is another row
    assert overlay(later, row) is later

def test_the_cards_notification_is_time_sensitive_from_its_first_post(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool",
                          router_rows=[RouterRow(**ROW2)], question=TRANSCRIPT)
    engine = Engine(ctx, sources)
    declare_for_card(sources.spool()); tick_at(ctx, engine, sources, CTX_NOW)       # registered and decorated in one tick
    ha_due(ctx)
    assert [(p["op"], p["level"], p["tag"]) for p in posts] == [("notify", "time-sensitive", get_item(ctx.db, CARD)["tag"])]

def test_a_prose_page_under_an_ask_item_makes_no_message_and_no_page_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # Task 7a's item, open
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["native"]["kind"], item["native"]["location"], len(item["native"]["dedupe_key"])) == ("question", "local/ares-pipeline", 64)
    assert open_ids(ctx) == [item["id"]] and get_item(ctx.db, CHAT) is None
    assert item["native"]["dedupe_key"] == sources.state.pass_result.pages[0].key

def test_rule_3_never_closes_an_ask_item_whose_page_left(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["kind"] == "question"   # the page joined it, so rule 3 has a location to read
    sources.outputs[ARES] = Output("unchanged", version="v1")                # the response stands
    page_pass(sources, where="local/ares-pipeline", question=None, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["state"] == "open"          # it leaves by C8.12's evidence alone (Task 9)

def test_a_prose_page_under_a_declared_chat_is_the_declared_messages_own(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "markdown"   # no second message
    assert (chat["native"]["location"], chat["native"]["dedupe_key"]) == ("local/ares-pipeline", sources.state.pass_result.pages[0].key)
    assert open_ids(ctx) == [CHAT] and chat["shape"] == "declared"

def test_a_prose_yesno_card_of_the_declared_question_goes_straight_to_the_history(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # its `since` is CTX_NOW + 4
    after = {**PROSE, "created": CTX_NOW + 6}
    before = {**PROSE, "id": "4a4a4a4a4a4a", "created": CTX_NOW + 3}
    sources.router_rows = [RouterRow(**before), RouterRow(**after)]; tick_at(ctx, engine, sources, CTX_NOW + 7)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"], card["stream"]) == ("resolved_elsewhere", "superseded", None)
    assert get_item(ctx.db, "qna:4a4a4a4a4a4a")["state"] == "open"           # a row from before the question is another question's

def test_a_prose_yesno_card_already_open_closes_when_the_declaration_is_accepted(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 4.5})]; tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, "qna:" + PROSE["id"])["state"] == "open"         # the scanner's card came first
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_chat_whose_newest_message_is_that_questions_page_leaves_when_the_ask_item_is_accepted(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 5); tick_at(ctx, engine, sources, CTX_NOW + 6)
    assert get_item(ctx.db, CHAT)["state"] == "open"                         # the page came first, folded into the chat (CC-9)
    sources.state_changed = False
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_any_other_newest_message_leaves_the_chat_as_it_is(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    page_pass(sources, where="local/ares-pipeline", question="An earlier question?", at=CTX_NOW - 9)
    tick_at(ctx, engine, sources, CTX_NOW - 8)                               # folded before the response that asks
    sources.state_changed = False
    made = declare(spool.path, ARGV, now=CTX_NOW)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert get_item(ctx.db, CHAT)["state"] == "open" and get_item(ctx.db, "ask:" + made["id"])["state"] == "open"


# Beyond the brief's tests: the rules of its Step 3 that those leave unpinned.

def test_of_two_records_that_one_card_answers_the_later_is_accepted_and_the_other_not_asked(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    older = declare_for_card(spool, more=("--deadline", "1h"), now=ROW2["created"] - 4)
    newer = declare_for_card(spool, more=("--deadline", "2h"), now=ROW2["created"] - 2)
    tick_at(ctx, engine, sources, CTX_NOW + 5)                               # C8.12, "More than one record"
    assert (verdict(ctx, older["id"]), verdict(ctx, newer["id"])) == (("dropped", "not_asked"), ("card", None))
    assert get_item(ctx.db, CARD)["deadline"] == newer["deadline"] and list(spool.path.iterdir()) == []

def test_the_card_decides_before_the_response_within_a_tick(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool)
    said(sources, "No menu here.\n\nSomething else?", at=CTX_NOW + 4)        # a response that would drop it `not_asked`
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) == ("card", None)
    assert [call for call in sources.calls if call[0] == "output"] == []     # no response is read for a record the card decided

def test_each_record_meets_its_own_card_in_one_tick(tmp_path):
    second = router_row(id="3c3c3c3c3c3c", created=CTX_NOW + 2, snapshot={**menu_snapshot("Which lane?", ["Fast", "Slow"]), "fingerprint": "8" * 64})
    ctx, engine, sources, spool = card_scene(tmp_path, tick=False)
    sources.router_rows.append(RouterRow(**second))                          # two menus of the session, each after its own record
    first = declare_for_card(spool)
    other = declare(spool.path, ["--ask", "Which lane?", "--option", "A|Fast", "--option", "B|Missing"], now=CTX_NOW)
    tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict_of(ctx, first["id"])["router_id"] == "2b3b5c56de32"       # the first menu took the record made before it
    assert verdict(ctx, other["id"]) == ("dropped", "not_asked")             # and the later one decided the later record, which it does not answer

def test_while_the_routers_store_cannot_be_read_no_card_decides(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool)
    sources.router_rows = None; tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert verdict(ctx, made["id"]) is None and get_item(ctx.db, CARD)["shape"] == "derived"     # it proves nothing: the record waits
    sources.router_rows = [RouterRow(**ROW2)]; tick_at(ctx, engine, sources, CTX_NOW + 10)
    assert verdict(ctx, made["id"]) == ("card", None)

def test_a_restart_between_the_card_and_the_records_judging_loses_nothing(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)                       # the card is the store's
    made = declare_for_card(spool)
    tick_at(ctx, Engine(ctx, sources), sources, CTX_NOW + 5)                 # another engine: nothing of the first's memory
    assert verdict(ctx, made["id"]) == ("card", None) and get_item(ctx.db, CARD)["shape"] == "declared"

def test_a_record_judged_already_changes_nothing_on_its_card(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    card, row, logged = get_item(ctx.db, CARD), dict(verdict_of(ctx, made["id"])), len(events(caplog))
    (spool.path / (made["id"] + ".json")).write_text(json.dumps(made))       # its file, written again under the same id
    engine._accept_card(spool, from_json(made), SESSIONS[ARES], card, RouterRow(**ROW2), CTX_NOW + 9)
    assert get_item(ctx.db, CARD) == card and dict(verdict_of(ctx, made["id"])) == row       # the verdict it has, kept (F5)
    assert ctx.db.execute("SELECT COUNT(*) FROM declarations").fetchone()[0] == 1 and len(events(caplog)) == logged
    assert not (spool.path / (made["id"] + ".json")).exists()                # and its file is removed again

def test_the_decoration_stands_through_every_later_shaping_of_the_card(tmp_path):
    ctx, engine, sources, spool = card_scene(tmp_path)
    made = declare_for_card(spool); tick_at(ctx, engine, sources, CTX_NOW + 5)
    decorated = get_item(ctx.db, CARD)
    tick_at(ctx, engine, sources, CTX_NOW + 10)                              # shaped again from its row, and written as decorated
    tick_at(ctx, Engine(ctx, sources), sources, CTX_NOW + 15)                # and by another engine, from the store's row alone
    assert get_item(ctx.db, CARD) == decorated and decorated["deadline"] == made["deadline"]

def test_decorating_a_decorated_card_changes_nothing(tmp_path):
    labels = ["Strict", "Permissive"]
    card = undecorated_card(tmp_path, router_row(created=CTX_NOW - 3, snapshot=menu_snapshot(CARD_ASK, labels)), transcript_of(CARD_ASK, labels))
    d = from_json(declare_for_card(FakeSources(now=CTX_NOW, spool=tmp_path / "made").spool()))
    once = decorate_card(card, d, capped=False)
    assert decorate_card(once, d, capped=False) == once and card["shape"] == "derived"     # and the card given is left as it was

def test_a_label_that_reads_recommended_stands_though_no_option_is_marked(tmp_path):
    card = undecorated_card(tmp_path)
    unjoined = {**card, "options": [{**card["options"][0], "label": "Strict (Recommended)", "recommended": False}, card["options"][1]]}
    d = from_json(declare_for_card(FakeSources(now=CTX_NOW, spool=tmp_path / "made").spool()))      # it recommends B
    assert [o["recommended"] for o in decorate_card(unjoined, d, capped=False)["options"]] == [False, False]

def test_a_declared_letter_that_answers_to_no_option_of_the_card_as_it_now_reads_adds_nothing(tmp_path):
    card = undecorated_card(tmp_path)
    moved = {**card, "options": [{**card["options"][0], "recommended": False}, {**card["options"][1], "label": "Lenient"}]}
    d = from_json(declare_for_card(FakeSources(now=CTX_NOW, spool=tmp_path / "made").spool()))      # B, `Permissive`, by default and recommended
    out = decorate_card(moved, d, capped=False)
    assert (out["default"], [o["recommended"] for o in out["options"]], out["shape"]) == (None, [False, False], "declared")

def test_a_time_sensitive_declaration_beside_a_menu_is_capped_by_the_sessions_open_one(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool, first = accepted_ask(tmp_path, ARGV + ["--time-sensitive"])
    assert get_item(ctx.db, "ask:" + first["id"])["time_sensitive"] == {"value": True, "how": "declared"}
    sources.router_rows, sources.transcript = [RouterRow(**router_row(created=CTX_NOW + 22))], TRANSCRIPT
    sources.outputs[ARES] = Output("unchanged", version="v1")
    made = declare_for_card(spool, now=CTX_NOW + 20); tick_at(ctx, engine, sources, CTX_NOW + 25)
    card, row = get_item(ctx.db, CARD), verdict_of(ctx, made["id"])
    assert (card["shape"], card["time_sensitive"], card["deadline"], row["capped"]) == ("declared", {"value": False, "how": None}, made["deadline"], 1)
    logged = [{key: value for key, value in e.items() if key != "at"}        # each event whole, but its time (M15 of the review)
              for e in events(caplog) if e["event"] in ("declare.accepted", "declare.capped") and e["id"] == made["id"]]
    assert logged == [{"event": "declare.accepted", "id": made["id"], "session": ARES, "verdict": "card", "options": True,
                       "recommended": True, "deadline": True, "default": True, "protected": True, "time_sensitive": True},
                      {"event": "declare.capped", "id": made["id"], "session": ARES}]
    for said_by_record in (CARD_ASK, "Permissive", "nothing changes", "agentdeck_ares"):      # nothing it says is logged: no ask, no
        assert said_by_record not in caplog.text                 # label, no consequence and no tmux session name (C8.12)

def test_an_open_prose_yesno_card_from_before_the_question_stays_open_at_the_acceptance(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ARGV, now=CTX_NOW)
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 3})]; tick_at(ctx, engine, sources, CTX_NOW + 5)
    said(sources, BODY, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)      # asked a second after that row was made
    assert get_item(ctx.db, "qna:" + PROSE["id"])["state"] == "open"         # another question's card
    assert sorted(open_ids(ctx)) == sorted(["qna:" + PROSE["id"], "ask:" + made["id"]])

def test_a_page_already_taken_is_written_once(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    rev = get_item(ctx.db, "ask:" + made["id"])["rev"]
    sources.outputs[ARES] = Output("unchanged", version="v1")
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["rev"] == rev and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_page_item_stored_for_the_question_before_closes_superseded_under_the_ask_item(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6)
    page = sources.state.pass_result.pages[0]                                # its `page:` item, as a store from before CC-9 holds one
    put_item(ctx.db, merge(None, shape_page(page, session=None, positron_hosts=(), first_seen=CTX_NOW + 5)), CTX_NOW + 5, ctx.tag_key)
    assert sorted(open_ids(ctx)) == sorted(["ask:" + made["id"], page.item_id])
    tick_at(ctx, engine, sources, CTX_NOW + 7)
    stored = get_item(ctx.db, page.item_id)                                  # as a fold closes one: one wait, one row
    assert (stored["state"], stored["reason"]["code"]) == ("resolved_elsewhere", "superseded") and open_ids(ctx) == ["ask:" + made["id"]]

def test_a_page_under_a_declared_chat_put_down_brings_nothing_back(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)
    chat = get_item(ctx.db, CHAT)
    put_item(ctx.db, {**chat, "state": "done_for_now", "stream": None, "chat": {**chat["chat"], "parked": True}}, CTX_NOW + 6, ctx.tag_key)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    chat = get_item(ctx.db, CHAT)                                            # the page is the declared message's own: no new message, no return
    assert (chat["state"], chat["native"]["kind"], message_count(ctx, CHAT, "agent")) == ("done_for_now", "question", 1)

def test_a_page_of_another_question_under_a_declared_chat_is_a_message_of_its_own(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    at_its_prompt(sources)                                                   # the session's next question, paged before its response is read
    page_pass(sources, where="local/ares-pipeline", question=NEXT, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert message_count(ctx, CHAT, "agent") == 2 and (message["format"], message["ask"]) == ("pane", NEXT)
    assert source_key == "prose:" + sources.state.pass_result.pages[0].key and get_item(ctx.db, CHAT)["ask"] == NEXT

def test_an_ask_item_marked_read_still_takes_its_page_and_supersedes_its_card(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # Mark read holds as for any poll (F2 of the review):
    at_its_prompt(sources)                                                   # put away, its declaration stands, and so does its one row
    item = get_item(ctx.db, "ask:" + made["id"])
    read, at = mark_read(item, CTX_NOW + 6, "America/Los_Angeles", noise=False)
    put_item(ctx.db, read, CTX_NOW + 6, ctx.tag_key); set_return_at(ctx.db, read["id"], at)
    sources.outputs[ARES] = Output("unchanged", version="v1")
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 6})]
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    page = sources.state.pass_result.pages[0]
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["state"], item["native"]["dedupe_key"], item["native"]["kind"]) == ("marked_read", page.key, "question")
    assert open_ids(ctx) == [] and get_item(ctx.db, CHAT) is None and get_item(ctx.db, page.item_id) is None   # nothing comes back
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"]) == ("resolved_elsewhere", "superseded")
    sources.state_changed = False
    tick_at(ctx, engine, sources, at)                                        # four hours on it returns, and there is one row
    assert open_ids(ctx) == ["ask:" + made["id"]] and verdict_of(ctx, made["id"])["ended_at"] is None

def test_a_page_of_another_question_under_an_open_ask_item_is_the_chats_message(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)               # the parked finding of Task 8: the session's next question,
    at_its_prompt(sources)                                                   # paged before the response that asks it is read
    sources.outputs[ARES] = Output("failed")                                 # a read that proves nothing: the item stays
    page_pass(sources, where="local/ares-pipeline", question=NEXT, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    item = get_item(ctx.db, "ask:" + made["id"])
    assert (item["state"], item["native"]["dedupe_key"]) == ("open", None)   # not its question's page: it takes nothing of it
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["format"], message["ask"]) == ("pane", NEXT) and source_key == "prose:" + sources.state.pass_result.pages[0].key
    assert sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + made["id"]])      # shown, as any prose question's is

def test_a_page_after_the_question_left_the_pane_is_not_the_ask_items(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    sources.outputs[ARES] = Output("failed")
    page_pass(sources, where="local/ares-pipeline", question=None, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 12); tick_at(ctx, engine, sources, CTX_NOW + 13)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] is None     # a clean pass since: the same words, asked anew
    assert message_count(ctx, CHAT, "agent") == 1 and sorted(open_ids(ctx)) == sorted([CHAT, "ask:" + made["id"]])

@pytest.mark.parametrize("state", ["uncertain", "marked_read"])
def test_an_ask_item_whose_declaration_has_ended_takes_no_page(tmp_path, state):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    item = get_item(ctx.db, "ask:" + made["id"])                             # its label perhaps typed, or put away and its session moved on:
    put_item(ctx.db, close(item, state, state, CTX_NOW + 6, "America/Los_Angeles"), CTX_NOW + 6, ctx.tag_key)
    with txn(ctx.db):
        end(ctx.db, made["id"], CTX_NOW + 6)                                 # the tick's evidence has ended its declaration
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 6})]
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] is None     # the scanner's sight is its own again
    assert message_count(ctx, CHAT, "agent") == 1 and get_item(ctx.db, "qna:" + PROSE["id"])["state"] == "open"
    assert get_item(ctx.db, "ask:" + made["id"])["state"] == state

def test_an_ask_item_whose_answer_is_on_its_way_still_takes_its_page(tmp_path):
    ctx, engine, sources, spool, made = accepted_ask(tmp_path)
    at_its_prompt(sources)
    item = get_item(ctx.db, "ask:" + made["id"])
    put_item(ctx.db, {**item, "state": "sending", "stream": None}, CTX_NOW + 6, ctx.tag_key)
    page_pass(sources, where="local/ares-pipeline", question=ASK, at=CTX_NOW + 6); tick_at(ctx, engine, sources, CTX_NOW + 7)
    assert get_item(ctx.db, "ask:" + made["id"])["native"]["dedupe_key"] == sources.state.pass_result.pages[0].key
    assert get_item(ctx.db, CHAT) is None

def test_a_prose_yesno_card_under_a_declared_chat_goes_straight_to_the_history_and_one_held_is_closed(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    told = []
    engine.listeners.append(lambda item_id, winner: told.append((item_id, winner)))
    made = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW)
    sources.router_rows = [RouterRow(**{**PROSE, "created": CTX_NOW + 4.5})]; tick_at(ctx, engine, sources, CTX_NOW + 5)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    put_item(ctx.db, {**card, "state": "held", "stream": None}, CTX_NOW + 6, ctx.tag_key)        # John's answer to it waits out its hold
    said(sources, "Two are free.\n\n" + CANARY[1], at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 10)
    card = get_item(ctx.db, "qna:" + PROSE["id"])
    assert (card["state"], card["reason"]["code"], told) == ("resolved_elsewhere", "superseded", [(card["id"], None)])
    sources.outputs[ARES] = Output("unchanged", version="v1")
    sources.router_rows.append(RouterRow(**{**PROSE, "id": "6c6c6c6c6c6c", "created": CTX_NOW + 12})); tick_at(ctx, engine, sources, CTX_NOW + 15)
    later = get_item(ctx.db, "qna:6c6c6c6c6c6c")
    assert (later["state"], later["reason"]["code"], later["stream"]) == ("resolved_elsewhere", "superseded", None)
    assert open_ids(ctx) == [CHAT] and verdict(ctx, made["id"]) == ("chat", None)
