# gateway/tests/test_declared_chat.py
"""A declaration with no options (phase 2D, Task 7b; contracts C8.12, C7.8; G-20, the chat): its session's chat takes
the response that asked as the agent's next message and carries what was declared, `shape` `declared`, its blocking,
its time-sensitivity, its deadline and a risk on the declared floor, through every later shaping of the chat; a page
that came first is the declared message; each declaration that makes the chat notify is an arrival of its own,
whether or not it changed the chat; and a second declaration ends the first and never takes a declared chat's fields
for what stood before, nor the first's risk for a message that is not the first's."""
import copy
import json
import logging
from dataclasses import replace

import pytest

from agent_inbox.clock import ts
from agent_inbox.declared import Reading, end, standing
from agent_inbox.engine import Engine
from agent_inbox.executors.conductor import REPLY_KEY
from agent_inbox.lifecycle import close
from agent_inbox.model import blank_message
from agent_inbox.notify.policy import arrive_again
from agent_inbox.readers.catalog import HostState
from agent_inbox.readers.declarations import from_json
from agent_inbox.shape.declared import PRIOR, decorate_chat, overlay, own_risk, undecorate
from agent_inbox.shape.risk import _entries
from agent_inbox.sources import Output
from agent_inbox.store import events_after, get_item, newest_message, put_item, put_message, txn
from tests.fakes import FakeSources
from tests.helpers import CTX_NOW, blocking_chat, ha_ctx, ha_due, ha_step, open_ids
from tests.helpers import scripted_polls  # noqa: F401  (autouse: this file scripts what a poll answers)

# Test helpers
from tests.test_declared_accept import (ARES, HERA_UP, SESSIONS, TRON, declare, events, message_count, page_pass, said,
                                        scene, tick_at, verdict_of)
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)

CHAT = f"chat:{ARES}"
CANARY = ["--ask", "Which host should take the canary?"]
SAID = "Two are free.\n\nWhich host should take the canary?"
PLAIN = {"value": False, "how": None, "blocks": None}
BLOCKS = {"value": True, "how": "declared", "blocks": None}
# The fixture's ARES sits in a menu, where a page is a menu's `page:` item (§4.3 row 13): a prose question is paged from
# a session at its prompt, and only that is folded into its chat (CC-9).
AT_PROMPT = {**SESSIONS, ARES: replace(SESSIONS[ARES], substate="idle-at-empty-prompt")}
PUSH = "Shall I push the ingest fix to origin/main now?"         # an ask that the vocabulary protects by its own rule
# C1.2's rules over it
PUSH_RISK = {"level": "protected", "rule": "vocab:" + next(_entries(PUSH), None), "context_word": None}
ROUTINE = {"level": "routine", "rule": None, "context_word": None}
NEXT = "And which one after that?"
HERA_DOWN = {"hera": HostState(False, CTX_NOW, CTX_NOW)}         # hera's last listing failed: no declaration is judged, none leaves

def accepted_chat(tmp_path, *flags):
    """A declaration with no options and `flags`, declared at CTX_NOW, said at CTX_NOW + 4 and accepted by a tick at
    CTX_NOW + 5: the scene and the record. The response is kept at version v1, request r1, message m1."""
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, [*CANARY, *flags], now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    return ctx, engine, sources, spool, made

def record(tmp_path, *flags, ask=CANARY[1]):
    """The declaration that `inbox-declare --ask <ask> <flags>` writes, as the gateway reads it."""
    return from_json(declare(tmp_path / "records", ["--ask", ask, *flags], now=CTX_NOW))

def priors(ctx, *made):
    """What the row of each of the records `made` keeps as `prior`."""
    return [json.loads(verdict_of(ctx, one["id"])["prior"]) for one in made]

def arrivals(ctx, item_id=CHAT):
    """The notifier's rows for the item: each one's state and whether its close was dealt with."""
    return [(row["state"], row["closed_at"] is not None)
            for row in ctx.db.execute("SELECT state, closed_at FROM ha_arrivals WHERE item_id = ?", (item_id,))]

def seen_at(ctx, item_id=CHAT):
    """When the notifier's row for the item says it arrived."""
    return ctx.db.execute("SELECT seen_at FROM ha_arrivals WHERE item_id = ?", (item_id,)).fetchone()["seen_at"]

def notifier_scene(tmp_path, sessions=SESSIONS):
    """A context whose notifier is on and the posts it records, with an engine over a FakeSources as `scene` has it."""
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(sessions), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    return ctx, posts, Engine(ctx, sources), sources


def test_no_options_makes_the_sessions_chat_the_declared_question(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], chat["stream"]) == ("declared", {"value": True, "how": "declared", "blocks": None}, "blocking")
    assert (chat["time_sensitive"], chat["deadline"], chat["chat"]["turn"]) == ({"value": False, "how": None}, None, "john")
    source_key, message = newest_message(ctx.db, CHAT, "agent")
    assert (message["text"], message["format"], message["ask"], message["at"]) == (SAID, "markdown", CANARY[1], ts(CTX_NOW + 4))
    assert source_key == "declared:" + made["id"]
    row = verdict_of(ctx, made["id"])
    assert (row["verdict"], row["item_id"], row["ended_at"]) == ("chat", CHAT, None) and open_ids(ctx) == [CHAT]
    prior = json.loads(row["prior"])
    assert set(prior) == set(PRIOR) and (prior["shape"], prior["blocking"], prior["deadline"]) == ("derived", PLAIN, None)
    assert standing(ctx.db, CHAT)["id"] == made["id"] and not (spool.path / (made["id"] + ".json")).exists()

def test_the_chat_asks_what_its_declared_message_asks(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat = get_item(ctx.db, CHAT)                                # C1.1, C1.2: a chat's since and ask are its newest agent message's
    assert (chat["ask"], chat["since"], chat["chat"]["last_agent_at"]) == (CANARY[1], ts(CTX_NOW + 4), ts(CTX_NOW + 4))
    assert (chat["state"], chat["reason"], chat["source"], chat["chat"]["route"]) == ("open", None, "conductor", "conductor")
    row = verdict_of(ctx, made["id"])                            # and the row holds what Task 7a's holds
    assert (row["session_id"], row["at"], row["judged_at"], json.loads(row["record"])) == (ARES, CTX_NOW, CTX_NOW + 5, made)
    assert json.loads(row["response"]) == {"timestamp": CTX_NOW + 4, "request_id": "r1", "message_id": "m1", "content_version": "v1",
                                           "content_sha256": None}

def test_a_declaration_that_says_neither_leaves_the_chat_out_of_the_blocking_run(tmp_path):
    ctx, *_ = accepted_chat(tmp_path)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], chat["stream"]) == ("declared", PLAIN, "rest")

def test_a_deadline_time_sensitivity_and_a_declared_floor_show_on_the_chat(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--deadline", "1h", "--risky", "--time-sensitive")
    chat = get_item(ctx.db, CHAT)
    assert (chat["deadline"], chat["time_sensitive"]) == (made["deadline"], {"value": True, "how": "declared"})
    assert (chat["risk"]["level"], chat["risk"]["rule"]) == ("risky", "declared-risky")

def test_the_decoration_survives_the_engines_next_shaping_of_the_chat(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat = get_item(ctx.db, CHAT)
    prior = json.loads(verdict_of(ctx, made["id"])["prior"])
    reshaped = undecorate(chat, prior)                           # the chat as any shaper would give it, knowing no declaration
    assert (reshaped["shape"], reshaped["stream"]) == ("derived", "rest")
    again = engine._store(reshaped, chat, CTX_NOW + 6)           # the engine's one write: the overlay decorates it again
    assert (again["shape"], again["blocking"], again["stream"]) == ("declared", {"value": True, "how": "declared", "blocks": None}, "blocking")
    for t in (10, 15):                                           # and through its own ticks
        tick_at(ctx, engine, sources, CTX_NOW + t)
    assert get_item(ctx.db, CHAT)["shape"] == "declared"
    assert json.loads(verdict_of(ctx, made["id"])["prior"]) == prior    # what stood before it is kept once, never the decorated chat's

def test_a_page_that_came_first_is_the_declared_message(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    made = declare(spool.path, [*CANARY, "--blocking"], now=CTX_NOW)
    page_pass(sources, where="local/ares-pipeline", question=CANARY[1], at=CTX_NOW + 5)
    tick_at(ctx, engine, sources, CTX_NOW + 6)                   # the scanner's page is folded into the chat (CC-9); no output yet
    assert message_count(ctx, CHAT, "agent") == 1 and verdict_of(ctx, made["id"]) is None
    sources.state_changed = False
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 11)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 1 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "pane"   # no message added
    assert (chat["shape"], chat["stream"], verdict_of(ctx, made["id"])["verdict"]) == ("declared", "blocking", "chat")
    assert (chat["native"]["kind"], chat["native"]["location"]) == ("question", "local/ares-pipeline")    # the page's, kept for rule 3

def test_a_page_read_before_the_response_is_not_that_questions(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    page_pass(sources, where="local/ares-pipeline", question="An earlier question?", at=CTX_NOW - 9)
    tick_at(ctx, engine, sources, CTX_NOW - 8)                   # folded before the response that asks
    sources.state_changed = False
    declare(spool.path, CANARY, now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    assert message_count(ctx, CHAT, "agent") == 2 and newest_message(ctx.db, CHAT, "agent")[1]["text"] == SAID
    chat = get_item(ctx.db, CHAT)                                # the earlier page's question is the chat's newest no longer: rule 3
    assert (chat["ask"], chat["native"]["kind"]) == (CANARY[1], None)       # holds nothing of it (CC-9)

def test_each_declaration_that_makes_a_chat_notify_is_an_arrival_of_its_own(tmp_path):
    ctx, posts = ha_ctx(tmp_path)                                # the notifier on, its posts recorded
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    engine = Engine(ctx, sources)
    notified = lambda: [p for p in posts if p["op"] == "notify" and p.get("tag") == get_item(ctx.db, CHAT)["tag"]]
    for n in range(2):
        t = CTX_NOW + 100 * n
        declare(sources.spool().path, [*CANARY, "--blocking"], now=t)
        said(sources, SAID, at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}"); tick_at(ctx, engine, sources, t + 5)
        assert arrivals(ctx) == [("waiting", False)] and seen_at(ctx) == t + 5     # an arrival again, from the acceptance
        ha_due(ctx)                                              # 20 s on: it falls due, and is posted under the chat's tag
        assert len(notified()) == n + 1 and arrivals(ctx) == [("settled", False)]

def test_a_time_sensitive_declaration_is_an_arrival_too(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    engine = Engine(ctx, sources)
    declare(sources.spool().path, [*CANARY, "--blocking"], now=CTX_NOW)          # the chat notifies once, as a blocking one
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5); ha_due(ctx)
    declare(sources.spool().path, [*CANARY, "--time-sensitive"], now=CTX_NOW + 100)      # and again for one that blocks nothing
    said(sources, SAID, at=CTX_NOW + 104, version="v2", request="r2", message="m2"); tick_at(ctx, engine, sources, CTX_NOW + 105)
    assert arrivals(ctx) == [("waiting", False)]
    ha_due(ctx)
    chat = get_item(ctx.db, CHAT)
    assert (chat["blocking"], chat["time_sensitive"]) == (PLAIN, {"value": True, "how": "declared"})
    assert [p["tag"] for p in posts if p["op"] == "notify"] == [chat["tag"]] * 2

def test_a_second_declaration_whose_page_came_first_is_an_arrival_though_nothing_of_the_chat_changes(tmp_path):
    ctx, posts, engine, sources = notifier_scene(tmp_path, AT_PROMPT)
    declare(sources.spool().path, [*CANARY, "--blocking"], now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5); ha_due(ctx)
    tag = get_item(ctx.db, CHAT)["tag"]
    notified = lambda: [p for p in posts if p["op"] == "notify" and p.get("tag") == tag]
    assert len(notified()) == 1 and arrivals(ctx) == [("settled", False)]
    t = ctx.clock.t
    second = declare(sources.spool().path, ["--ask", NEXT, "--blocking"], now=t + 20)
    page_pass(sources, where="local/ares-pipeline", question=NEXT, at=t + 25)
    sources.hosts = dict(HERA_DOWN)                              # hera's listing failed at this tick, so nothing is judged of the
    tick_at(ctx, engine, sources, t + 26); ha_due(ctx)           # first, which the page, the agent's next message, would else have
    sources.hosts = dict(HERA_UP)                                # ended (Task 9). The page comes first: the changed chat's fresh card (C7.8)
    asked_at, t, before, shown = t + 24, ctx.clock.t, get_item(ctx.db, CHAT), len(notified())
    sources.state_changed = False
    said(sources, "Noted.\n\n" + NEXT, at=asked_at, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, t + 5)                         # the second is accepted: it says what the first said, and adds
    assert verdict_of(ctx, second["id"])["verdict"] == "chat" and get_item(ctx.db, CHAT) == before     # no message: the chat is as it was
    assert arrivals(ctx) == [("waiting", False)] and seen_at(ctx) == t + 5   # its row kept, and waiting again in that transaction
    ha_due(ctx)                                                  # and it arrives all the same, 20 s on, under the chat's tag
    assert len(notified()) == shown + 1 and arrivals(ctx) == [("settled", False)]
    ha_due(ctx)
    assert len(notified()) == shown + 1                          # once
    sent, t = len(posts), ctx.clock.t
    put_item(ctx.db, close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", t + 1, ctx.cfg.tz), t + 1, ctx.tag_key)
    ha_due(ctx)                                                  # the chat closes: its card is withdrawn by the clear alone (J261)
    assert [(p["op"], p.get("tag")) for p in posts[sent:]] == [("clear", tag)] and arrivals(ctx) == [("settled", True)]

def test_arrive_again_sets_the_items_row_back_to_waiting_whatever_changed(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    assert [p["tag"] for p in posts if p["op"] == "notify"] == [chat["tag"]] and arrivals(ctx) == [("settled", False)]
    gone, t = "chat:" + "f" * 8 + "-1794000000", ctx.clock.t      # an item that the store does not hold
    with txn(ctx.db):
        arrive_again(ctx.db, gone, t)
        ctx.db.execute("UPDATE ha_arrivals SET held = 1 WHERE item_id = ?", (CHAT,))     # as presence once held it back
    assert arrivals(ctx, gone) == [] and arrivals(ctx) == [("settled", False)]     # takes no row, and touches no other's
    with txn(ctx.db):                                            # nothing of the chat is written: no step would read it again
        arrive_again(ctx.db, CHAT, t + 1); arrive_again(ctx.db, CHAT, t + 1)
    row = ctx.db.execute("SELECT state, seen_at, held FROM ha_arrivals WHERE item_id = ?", (CHAT,)).fetchall()
    assert [tuple(r) for r in row] == [("waiting", t + 1, 0)]    # its one row, kept: waiting from that moment, held back no more
    ha_step(ctx, 20)
    assert len(posts) == 1                                       # its 20 s run from the acceptance, not from the notifier's last step
    ha_step(ctx, 1)
    assert [p["tag"] for p in posts if p["op"] == "notify"] == [chat["tag"]] * 2 and arrivals(ctx) == [("settled", False)]

def test_an_item_with_no_row_takes_one_that_waits(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)                                    # stored, and no step of the notifier since
    with txn(ctx.db):
        arrive_again(ctx.db, CHAT, ctx.clock.t)
    assert arrivals(ctx) == [("waiting", False)] and seen_at(ctx) == ctx.clock.t
    ha_due(ctx)
    assert [p["tag"] for p in posts if p["op"] == "notify"] == [chat["tag"]]     # once: the step's own noting made no second row

def test_an_item_that_left_the_stream_before_the_next_step_has_its_row_and_its_card_withdrawn(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    sent, t = len(posts), ctx.clock.t
    with txn(ctx.db):                                            # to arrive again, and closed before the notifier's next step
        arrive_again(ctx.db, CHAT, t)
        put_item(ctx.db, close(chat, "done_for_now", "done_for_now", t, ctx.cfg.tz), t, ctx.tag_key)
    assert arrivals(ctx) == [("waiting", False)]                 # the close finds its row
    ha_due(ctx)                                                  # it does not arrive, and the card that stood is withdrawn,
    assert [(p["op"], p.get("tag")) for p in posts[sent:]] == [("clear", chat["tag"])]     # by its clear alone (J261)
    assert arrivals(ctx) == [("settled", True)]

def test_a_close_from_the_items_own_card_before_the_next_step_keeps_its_stamp(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    ha_due(ctx)
    sent, t = len(posts), ctx.clock.t
    with txn(ctx.db):                                            # to arrive again; then Done for now from its own card, which
        arrive_again(ctx.db, CHAT, t)                            # stamps the close as dealt with, as the intake does
        put_item(ctx.db, close(chat, "done_for_now", "done_for_now", t, ctx.cfg.tz), t, ctx.tag_key)
        assert ctx.db.execute("UPDATE ha_arrivals SET closed_at = ? WHERE item_id = ?", (t, CHAT)).rowcount == 1
    ha_due(ctx)                                                  # the stamp was not lost with the row: nothing is withdrawn again
    assert posts[sent:] == [] and arrivals(ctx) == [("settled", True)]

def test_an_item_that_was_to_arrive_again_is_settled_by_a_turning_on(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    chat = blocking_chat(ctx)
    with txn(ctx.db):
        arrive_again(ctx.db, CHAT, ctx.clock.t)
        ctx.db.execute("DELETE FROM meta WHERE key = 'ha_on_since'")       # the notifier was off since
    ha_due(ctx); ha_step(ctx, 30)
    assert posts == [] and arrivals(ctx) == [("settled", False)]
    assert get_item(ctx.db, CHAT)["notified"] is None and chat["stream"] == "blocking"

def test_a_declaration_that_says_neither_is_no_arrival(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    sources = FakeSources(now=CTX_NOW, sessions=dict(SESSIONS), hosts=dict(HERA_UP), stewards={}, spool=tmp_path / "spool")
    engine = Engine(ctx, sources)
    declare(sources.spool().path, CANARY, now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5); ha_due(ctx)
    assert get_item(ctx.db, CHAT)["shape"] == "declared" and posts == []          # C7.8: it notifies nothing

def test_a_second_declaration_on_a_chat_ends_the_first_and_takes_its_prior(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    one, two = verdict_of(ctx, first["id"]), verdict_of(ctx, second["id"])
    assert (one["ended_at"], two["ended_at"], standing(ctx.db, CHAT)["id"]) == (CTX_NOW + 25, None, second["id"])
    # Both questions are routine by their own rules, so the two rows keep the same: of PRIOR the risk alone is its own
    # message's (the next test), and the rest is the first's, never the decorated chat's.
    assert json.loads(two["prior"]) == json.loads(one["prior"]) and json.loads(two["prior"])["blocking"] == PLAIN
    chat = get_item(ctx.db, CHAT)                                # never the decorated chat's fields: undecorated, it blocks nothing
    assert (undecorate(chat, json.loads(two["prior"]))["shape"], undecorate(chat, json.loads(two["prior"]))["blocking"]) == ("derived", PLAIN)
    assert message_count(ctx, CHAT, "agent") == 2 and chat["shape"] == "declared"
    assert one["winner"] is None                                 # ended by the session's asking again: no winner is kept

def test_a_second_declaration_keeps_the_risk_of_its_own_question_as_what_stood_before(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")    # the canary: routine by its own rules
    second = declare(spool.path, ["--ask", PUSH, "--blocking"], now=CTX_NOW + 20)        # the vocabulary protects this one
    said(sources, "It passes.\n\n" + PUSH, at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    one, two = priors(ctx, first, second)
    assert "risk" not in one and "risk" not in two and one == two            # no row keeps a risk: it is never put back
    chat = get_item(ctx.db, CHAT)
    assert (chat["risk"], chat["ask"], undecorate(chat, two)["risk"]) == (PUSH_RISK, PUSH, PUSH_RISK)    # ended, no lower
    third = declare(spool.path, ["--ask", NEXT, "--risky"], now=CTX_NOW + 40)       # and a routine one after it
    said(sources, "Pushed.\n\n" + NEXT, at=CTX_NOW + 44, version="v3", request="r3", message="m3")
    tick_at(ctx, engine, sources, CTX_NOW + 45)
    chat = get_item(ctx.db, CHAT)                                # is not kept protected by the question before it
    assert chat["risk"] == {"level": "risky", "rule": "declared-risky", "context_word": None}
    assert undecorate(chat, priors(ctx, third)[0])["risk"] == ROUTINE        # and, ended, is routine by its own rules

@pytest.mark.parametrize("first_says", [("--blocking",), ("--blocking", "--protected")])
def test_a_second_declaration_whose_page_came_first_keeps_the_paged_questions_risk(tmp_path, first_says):
    ctx, engine, sources, spool = scene(tmp_path, sessions=AT_PROMPT)
    first = declare(spool.path, [*CANARY, *first_says], now=CTX_NOW)             # the canary: routine by its own rules
    said(sources, SAID, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    second = declare(spool.path, ["--ask", PUSH, "--blocking"], now=CTX_NOW + 20)
    page_pass(sources, where="local/ares-pipeline", question=PUSH, at=CTX_NOW + 25)
    sources.hosts = dict(HERA_DOWN)                              # hera's listing failed at this tick: nothing is judged of the first,
    tick_at(ctx, engine, sources, CTX_NOW + 26)                  # which the page, the agent's next message, would else have ended (Task
    sources.hosts = dict(HERA_UP)                                # 9). The second question's page, folded while the first stands
    paged = get_item(ctx.db, CHAT)                               # protected by the vocabulary; the first's floor names its own rule
    assert paged["risk"] == {**PUSH_RISK, "rule": "declared-protected" if "--protected" in first_says else PUSH_RISK["rule"]}
    assert (own_risk(paged), paged["ask"], verdict_of(ctx, second["id"])) == (PUSH_RISK, PUSH, None)
    sources.state_changed = False
    said(sources, "It passes.\n\n" + PUSH, at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 31)
    one, two = priors(ctx, first, second)
    assert (verdict_of(ctx, first["id"])["ended_at"], standing(ctx.db, CHAT)["id"]) == (CTX_NOW + 31, second["id"])
    assert message_count(ctx, CHAT, "agent") == 2 and newest_message(ctx.db, CHAT, "agent")[1]["format"] == "pane"   # no message added
    assert "risk" not in one and "risk" not in two               # the first's was the canary's: nothing keeps it to put back
    for t in (31, 36, 41):                                       # at the acceptance, and through the engine's next ticks
        tick_at(ctx, engine, sources, CTX_NOW + t)
        chat = get_item(ctx.db, CHAT)
        assert (chat["risk"], chat["shape"], chat["blocking"]) == (PUSH_RISK, "declared", BLOCKS)   # the first's floor gone with it
    assert undecorate(chat, two)["risk"] == PUSH_RISK            # and ending the second lowers nothing below the page's own

@pytest.mark.parametrize("first_says", [("--blocking",), ("--blocking", "--protected")])
def test_a_response_that_joins_behind_a_newer_message_keeps_that_messages_risk(tmp_path, first_says):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, *first_says)    # the canary: routine by its own rules
    reply = {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 30)), "text": PUSH, "ask": PUSH}
    with txn(ctx.db):                                            # a later message that asks to push, stamped when the gateway read
        stored = get_item(ctx.db, CHAT)                          # it, and the chat as its maker leaves it (C1.1, C1.2), written
        chat = {**copy.deepcopy(stored), "since": reply["at"], "ask": PUSH, "risk": dict(PUSH_RISK)}     # by the engine's one write
        chat["chat"]["last_agent_at"] = reply["at"]
        engine._store(chat, stored, CTX_NOW + 30)
        put_message(ctx.db, reply, CTX_NOW + 30, REPLY_KEY + "test", False)
    under = get_item(ctx.db, CHAT)["risk"]
    assert under == {**PUSH_RISK, "rule": "declared-protected" if "--protected" in first_says else PUSH_RISK["rule"]}
    second = declare(spool.path, ["--ask", NEXT, "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\n" + NEXT, at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 35)                  # its response is older than that message, and joins behind it
    one, two = priors(ctx, first, second)
    chat = get_item(ctx.db, CHAT)
    assert message_count(ctx, CHAT, "agent") == 3 and newest_message(ctx.db, CHAT, "agent")[0] == REPLY_KEY + "test"
    assert (chat["risk"], chat["ask"], undecorate(chat, two)["risk"]) == (PUSH_RISK, PUSH, PUSH_RISK)   # its newest message's own
    assert "risk" not in one and "risk" not in two
    assert (chat["shape"], chat["blocking"], standing(ctx.db, CHAT)["id"]) == ("declared", BLOCKS, second["id"])

def test_own_risk_is_the_chats_under_whatever_floor_stands_on_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path)
    plain = undecorate(get_item(ctx.db, CHAT), priors(ctx, made)[0])
    asks = {**plain, "ask": PUSH, "risk": {**PUSH_RISK, "context_word": "deploy"}}       # as a maker leaves a chat that asks to push
    assert own_risk(plain) == ROUTINE and own_risk(asks) == asks["risk"] and own_risk(asks) is not asks["risk"]    # a copy
    for flags, rule in ((("--protected",), "declared-protected"), (("--risky",), asks["risk"]["rule"]), ((), asks["risk"]["rule"])):
        decorated = decorate_chat(asks, record(tmp_path, *flags), capped=False)
        assert decorated["risk"] == {**asks["risk"], "rule": rule} and own_risk(decorated) == asks["risk"]
    for flags, level in ((("--protected",), "protected"), (("--risky",), "risky")):          # and a routine chat's, raised
        decorated = decorate_chat({**plain, "risk": {**ROUTINE, "context_word": "push"}}, record(tmp_path, *flags), capped=False)
        assert decorated["risk"]["level"] == level and own_risk(decorated) == {**ROUTINE, "context_word": "push"}

def test_no_risk_is_kept_in_prior_and_none_that_a_row_holds_is_put_back(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)                # the ruling on Task 7b's parked finding: risk only rises
    made = declare(spool.path, ["--ask", PUSH, "--blocking"], now=CTX_NOW)
    said(sources, "It passes.\n\n" + PUSH, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    chat, prior = get_item(ctx.db, CHAT), priors(ctx, made)[0]
    assert "risk" not in PRIOR and set(prior) == set(PRIOR) and chat["risk"] == PUSH_RISK
    stale = {**prior, "risk": dict(ROUTINE)}                     # a row written before this, its snapshot of another message's risk
    assert undecorate(chat, stale)["risk"] == PUSH_RISK          # is not put back over the chat's own for the message it shows
    with txn(ctx.db):
        ctx.db.execute("UPDATE declarations SET prior = ? WHERE id = ?", (json.dumps(stale), made["id"]))
    put_message(ctx.db, {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 8)), "text": "On it."}, CTX_NOW + 8, "reply:send:test", False)
    sources.outputs[ARES] = Output("unchanged", version="v1"); tick_at(ctx, engine, sources, CTX_NOW + 10)
    chat = get_item(ctx.db, CHAT)                                # the declaration ended by the agent's next message
    assert (chat["shape"], chat["risk"]) == ("derived", PUSH_RISK)           # undecorated, and no lower than its own rules give
    floored = decorate_chat({**chat, "ask": CANARY[1], "risk": dict(ROUTINE)}, record(tmp_path, "--protected"), capped=False)
    assert floored["risk"]["rule"] == "declared-protected" and undecorate(floored, prior)["risk"] == ROUTINE   # a floor goes with its declaration

def test_a_second_declaration_carries_only_what_it_declares(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking", "--risky", "--deadline", "1h", "--time-sensitive")
    declare(spool.path, ["--ask", "And which one after that?"], now=CTX_NOW + 20)        # it says none of them
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    chat = get_item(ctx.db, CHAT)
    assert (chat["shape"], chat["blocking"], chat["stream"]) == ("declared", PLAIN, "rest")
    assert (chat["time_sensitive"], chat["deadline"]) == ({"value": False, "how": None}, None)
    assert chat["risk"] == {"level": "routine", "rule": None, "context_word": None}     # the first's floor is gone with it

def test_what_stood_before_is_the_chats_own_risk_for_the_declared_message(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    made = declare(spool.path, ["--ask", PUSH, "--risky"], now=CTX_NOW)
    said(sources, "It passes.\n\n" + PUSH, at=CTX_NOW + 4); tick_at(ctx, engine, sources, CTX_NOW + 5)
    own = {"level": "protected", "rule": "vocab:" + next(_entries(PUSH), None), "context_word": None}
    chat = get_item(ctx.db, CHAT)
    assert chat["risk"] == own                                   # a higher level of the chat's own stands, with its own rule
    assert undecorate(chat, priors(ctx, made)[0])["risk"] == own                 # and ending the declaration lowers nothing

def test_a_chat_done_for_now_comes_back_with_the_declared_question(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path)
    chat = get_item(ctx.db, CHAT)
    put_item(ctx.db, close(chat, "done_for_now", "done_for_now", CTX_NOW + 8, ctx.cfg.tz), CTX_NOW + 8, ctx.tag_key)
    assert open_ids(ctx) == []
    declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 25)
    chat = get_item(ctx.db, CHAT)
    assert (chat["state"], chat["reason"], chat["stream"], chat["chat"]["turn"]) == ("open", None, "blocking", "john")

def test_a_response_older_than_the_chats_newest_message_joins_behind_it(tmp_path):
    ctx, engine, sources, spool, first = accepted_chat(tmp_path, "--blocking")    # the response its newest
    reply = {**blank_message(CHAT, None, "agent", ts(CTX_NOW + 30)), "text": "A reply the direct route matched.", "ask": None}
    with txn(ctx.db):                                            # a later message, stamped when the gateway read it
        chat = copy.deepcopy(get_item(ctx.db, CHAT))
        chat.update(since=reply["at"], ask=None)
        chat["chat"]["last_agent_at"] = reply["at"]
        put_item(ctx.db, chat, CTX_NOW + 30, ctx.tag_key)
        put_message(ctx.db, reply, CTX_NOW + 30, REPLY_KEY + "test", False)
    second = declare(spool.path, ["--ask", "And which one after that?", "--blocking"], now=CTX_NOW + 20)
    said(sources, "Noted.\n\nAnd which one after that?", at=CTX_NOW + 24, version="v2", request="r2", message="m2")
    tick_at(ctx, engine, sources, CTX_NOW + 35)                  # its response is older than that message
    chat = get_item(ctx.db, CHAT)
    assert verdict_of(ctx, second["id"])["verdict"] == "chat" and message_count(ctx, CHAT, "agent") == 3
    assert newest_message(ctx.db, CHAT, "agent")[0] == REPLY_KEY + "test"
    assert (chat["since"], chat["ask"], chat["chat"]["last_agent_at"]) == (reply["at"], None, reply["at"])   # C1.1: its newest's
    assert (chat["shape"], chat["blocking"], chat["chat"]["turn"]) == ("declared", BLOCKS, "john")

def test_declare_accepted_on_a_chat_logs_ids_and_field_names_alone(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking", "--deadline", "1h", "--risky", "--time-sensitive")
    (event,) = [e for e in events(caplog) if e["event"] == "declare.accepted"]
    assert {key: value for key, value in event.items() if key != "at"} == {
        "event": "declare.accepted", "id": made["id"], "session": ARES, "verdict": "chat", "blocking": True, "deadline": True,
        "risky": True, "time_sensitive": True}
    for said_by_record in ("canary", "Two are free", "agentdeck_ares"):
        assert said_by_record not in caplog.text
    assert "canary" not in "".join(row["body"] for row in ctx.db.execute("SELECT body FROM audit"))

def test_a_positron_sessions_declared_chat_is_withheld_as_any_chat_of_that_session(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    declare(spool.path, [*CANARY, "--blocking"], tmux_session=SESSIONS[TRON].tmux_session, now=CTX_NOW)
    said(sources, SAID, at=CTX_NOW + 4, session=TRON); tick_at(ctx, engine, sources, CTX_NOW + 5)
    chat = get_item(ctx.db, f"chat:{TRON}")
    assert (chat["positron"], chat["shape"], chat["blocking"]) == (True, "declared", BLOCKS)     # C1.6: its group is Positron
    sent = [event["data"] for event in events_after(ctx.db, 0, 100)]
    messages = [data for data in sent if data.get("chat_id") == chat["id"]]
    assert len(messages) == 1 and (messages[0]["withheld"], messages[0]["text"], messages[0]["ask"]) == (True, None, None)
    assert "canary" not in json.dumps(sent)                      # no event carries its words: the item's is withheld too

def test_a_record_judged_already_changes_nothing_on_its_chat(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    chat, row = get_item(ctx.db, CHAT), dict(verdict_of(ctx, made["id"]))
    (spool.path / (made["id"] + ".json")).write_text(json.dumps(made))           # its file, written again under the same id
    engine._accept(spool, from_json(made), SESSIONS[ARES], engine._outputs[ARES], Reading("completed", "r1", "m1", SAID), CTX_NOW + 9)
    assert get_item(ctx.db, CHAT) == chat and dict(verdict_of(ctx, made["id"])) == row and message_count(ctx, CHAT, "agent") == 1
    assert not (spool.path / (made["id"] + ".json")).exists()

def test_decorate_chat_carries_what_the_record_states_and_no_more(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path)
    plain = undecorate(get_item(ctx.db, CHAT), json.loads(verdict_of(ctx, made["id"])["prior"]))
    assert (plain["shape"], plain["risk"]) == ("derived", {"level": "routine", "rule": None, "context_word": None})
    said_all = decorate_chat(plain, record(tmp_path, "--blocking", "--deadline", "1h", "--protected", "--risky", "--time-sensitive"),
                             capped=False)
    assert (said_all["shape"], said_all["blocking"], said_all["stream"]) == ("declared", BLOCKS, "blocking")
    assert said_all["time_sensitive"] == {"value": True, "how": "declared"} and said_all["deadline"] == ts(CTX_NOW + 3600)
    assert said_all["risk"] == {"level": "protected", "rule": "declared-protected", "context_word": None}     # protected before risky
    assert plain["shape"] == "derived" and decorate_chat(said_all, record(tmp_path), capped=False)["blocking"] == PLAIN    # a copy; and
    capped = decorate_chat(plain, record(tmp_path, "--time-sensitive"), capped=True)                           # what it lacks, taken away
    assert capped["time_sensitive"] == {"value": False, "how": None}             # the cap takes it (Task 7c)
    risky = {**plain, "risk": {"level": "risky", "rule": "permission", "context_word": "push"}}
    assert decorate_chat(risky, record(tmp_path, "--risky"), capped=False)["risk"] == {
        "level": "risky", "rule": "declared-risky", "context_word": "push"}      # an equal level names the declared rule
    assert decorate_chat(risky, record(tmp_path), capped=False)["risk"] == risky["risk"]       # no floor: the chat's own
    protected = {**plain, "risk": {"level": "protected", "rule": "vocab:push", "context_word": None}}
    assert decorate_chat(protected, record(tmp_path, "--risky"), capped=False)["risk"] == protected["risk"]   # a higher one stands
    once = decorate_chat(plain, record(tmp_path, "--blocking", "--risky"), capped=False)
    assert decorate_chat(once, record(tmp_path, "--blocking", "--risky"), capped=False) == once               # applied again, the same

def test_a_chat_out_of_the_stream_is_decorated_and_undecorated_out_of_it(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path)
    prior = json.loads(verdict_of(ctx, made["id"])["prior"])
    done = close(get_item(ctx.db, CHAT), "done_for_now", "done_for_now", CTX_NOW + 8, ctx.cfg.tz)
    decorated = decorate_chat(done, record(tmp_path, "--blocking"), capped=False)
    assert (decorated["blocking"], decorated["stream"], decorated["state"]) == (BLOCKS, None, "done_for_now")
    assert (undecorate(decorated, prior)["blocking"], undecorate(decorated, prior)["stream"]) == (PLAIN, None)
    assert {key: undecorate(decorated, prior)[key] for key in PRIOR} == prior and decorated["blocking"] == BLOCKS      # a copy

def test_overlay_decorates_a_chat_by_the_row_that_stands_and_nothing_else(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    row, chat = standing(ctx.db, CHAT), get_item(ctx.db, CHAT)
    plain = undecorate(chat, json.loads(row["prior"]))
    assert overlay(plain, None) is plain                         # no declaration stands: the item itself
    assert overlay(plain, row) == chat                           # the record and the cap are the row's
    poll = {**plain, "id": "ask:" + made["id"]}
    assert overlay(poll, row) is poll                            # no chat: nothing here decorates it

def test_standing_is_the_newest_accepted_declaration_not_ended(tmp_path):
    ctx, engine, sources, spool, made = accepted_chat(tmp_path, "--blocking")
    assert standing(ctx.db, "chat:" + "f" * 8 + "-1794000000") is None and standing(ctx.db, "ask:" + made["id"]) is None
    with txn(ctx.db):                                            # rows of the same item, written as an acceptance writes them
        for record_id, verdict, judged_at in (("older", "chat", CTX_NOW + 1), ("newer", "chat", CTX_NOW + 9), ("gone", "dropped", CTX_NOW + 99)):
            ctx.db.execute("INSERT INTO declarations (id, session_id, at, verdict, item_id, judged_at) VALUES (?, ?, ?, ?, ?, ?)",
                           (record_id, ARES, CTX_NOW, verdict, CHAT, judged_at))
    assert standing(ctx.db, CHAT)["id"] == "newer"               # by judged_at; a dropped record stands on nothing
    with txn(ctx.db):
        end(ctx.db, "newer", CTX_NOW + 10, winner={"by": "app", "device": "d1", "choice": None, "at": ts(CTX_NOW + 10)})
    kept = verdict_of(ctx, "newer")
    assert (kept["ended_at"], json.loads(kept["winner"])["by"]) == (CTX_NOW + 10, "app")
    assert standing(ctx.db, CHAT)["id"] == made["id"]            # ended, it stands no longer: the one before it does
    with txn(ctx.db):
        end(ctx.db, made["id"], CTX_NOW + 11); end(ctx.db, "older", CTX_NOW + 11)
    assert standing(ctx.db, CHAT) is None and verdict_of(ctx, made["id"])["winner"] is None
