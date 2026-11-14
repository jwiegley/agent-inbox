# gateway/tests/test_declared_cap.py
"""The cap on time-sensitive declarations (phase 2D, Task 7c; contracts C8.12, "The cap on time-sensitive
declarations"; G-20; the coordinator's ruling 11): while an open item of a session is time-sensitive by declaration,
its `ask:` item or its chat, a further declaration of that session that states it is taken without it, everything
else as declared, a superseding one included; open is in the unread stream, or `held`, `sending` or
`awaiting_confirmation`; and it is judged at the acceptance, before that acceptance ends anything."""
import json
import logging

import pytest

from agent_inbox.clock import ts
from agent_inbox.declared import capped
from agent_inbox.lifecycle import stream_of
from agent_inbox.model import blank_item
from agent_inbox.store import get_item, meta_get, put_item
from tests.helpers import CTX_NOW, ha_due, make_ctx

# Test helpers
from tests.test_declared_accept import ARES, TRON, declare, events, said, scene, tick_at, verdict_of
from tests.test_declared_accept import no_judging_failed  # noqa: F401  (autouse here too: no judging of this file fails)
from tests.test_declared_chat import arrivals, notifier_scene

TS = ["--option", "A|Now", "--option", "B|Later", "--time-sensitive", "--blocking"]
DECLARED = {"value": True, "how": "declared"}
NOT = {"value": False, "how": None}

def accept(ctx, engine, sources, spool, argv, n):
    """One more declaration of ARES's, its n-th: declared at CTX_NOW + 20 n, said 4 s later, judged a second after that."""
    t = CTX_NOW + 20 * n
    made = declare(spool.path, argv, now=t)
    said(sources, "So.\n\n" + argv[1], at=t + 4, version=f"v{n}", request=f"r{n}", message=f"m{n}")
    tick_at(ctx, engine, sources, t + 5)
    return made

def stored(ctx, item_id, source, time_sensitive, state="open"):
    """An item of ARES's, a poll of `source`, stored in `state` with `time_sensitive`: in the unread stream, or out of
    it, as its state gives."""
    item = {**blank_item(item_id, "poll", source), "since": ts(CTX_NOW), "time_sensitive": time_sensitive, "state": state}
    item["asker"]["session_id"] = ARES
    item["stream"] = stream_of(item)
    return put_item(ctx.db, item, CTX_NOW, ctx.tag_key)


def test_the_cap_takes_a_second_time_sensitive_declaration_without_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = scene(tmp_path)
    one = accept(ctx, engine, sources, spool, ["--ask", "First?", *TS], 0)
    two = accept(ctx, engine, sources, spool, ["--ask", "Second?", *TS], 1)
    first, second = (get_item(ctx.db, "ask:" + record["id"]) for record in (one, two))
    assert first["time_sensitive"] == DECLARED                   # the second's acceptance superseded it (Task 9), after the cap was judged
    assert (first["state"], first["reason"]["code"]) == ("resolved_elsewhere", "superseded")
    assert second["time_sensitive"] == NOT and second["blocking"] == {"value": True, "how": "declared", "blocks": None}   # everything else as declared
    assert (verdict_of(ctx, one["id"])["capped"], verdict_of(ctx, two["id"])["capped"]) == (0, 1)
    assert [(e["id"], e["session"]) for e in events(caplog) if e["event"] == "declare.capped"] == [(two["id"], ARES)]
    three = accept(ctx, engine, sources, spool, ["--ask", "Third?", *TS], 2)     # the first closed, the second not time-sensitive
    assert get_item(ctx.db, "ask:" + three["id"])["time_sensitive"] == DECLARED
    assert get_item(ctx.db, "ask:" + two["id"])["time_sensitive"] == NOT

@pytest.mark.parametrize("state, counts", [("open", True), ("uncertain", True), ("held", True), ("sending", True),
                                           ("awaiting_confirmation", True), ("marked_read", False), ("answered", False),
                                           ("resolved_elsewhere", False)])
def test_which_items_count_as_open_for_the_cap(tmp_path, state, counts):
    ctx = make_ctx(tmp_path)
    stored(ctx, "ask:3f2b8c1d-6a4e-4f70-9b21-5c8d7e6f0a14", "declared", DECLARED, state)
    assert capped(ctx.db, ARES) is counts and capped(ctx.db, TRON) is False

def test_time_sensitivity_that_no_declaration_gave_caps_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    stored(ctx, "stq:nix-steward:nix-4", "steward", {"value": True, "how": "steward-record"})
    assert capped(ctx.db, ARES) is False

def test_a_time_sensitive_chat_caps_the_sessions_next_declaration(tmp_path):
    ctx, engine, sources, spool = scene(tmp_path)
    accept(ctx, engine, sources, spool, ["--ask", "Which host first?", "--time-sensitive"], 0)     # no options: on the chat
    assert get_item(ctx.db, f"chat:{ARES}")["time_sensitive"] == DECLARED
    two = accept(ctx, engine, sources, spool, ["--ask", "Second?", *TS], 1)
    assert get_item(ctx.db, "ask:" + two["id"])["time_sensitive"] == NOT

def test_a_second_chat_declaration_is_capped_by_the_first_though_it_ends_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = scene(tmp_path)
    accept(ctx, engine, sources, spool, ["--ask", "Which host first?", "--time-sensitive"], 0)
    two = accept(ctx, engine, sources, spool, ["--ask", "And then which?", "--time-sensitive", "--blocking"], 1)
    chat = get_item(ctx.db, f"chat:{ARES}")                      # the cap is judged before the first is ended (C8.12)
    assert (chat["time_sensitive"], chat["blocking"]["value"], verdict_of(ctx, two["id"])["capped"]) == (NOT, True, 1)
    assert [(e["id"], e["session"]) for e in events(caplog) if e["event"] == "declare.capped"] == [(two["id"], ARES)]

def test_a_declaration_that_does_not_state_it_is_never_capped(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, engine, sources, spool = scene(tmp_path)
    one = accept(ctx, engine, sources, spool, ["--ask", "First?", *TS], 0)
    two = accept(ctx, engine, sources, spool, ["--ask", "Second?", "--option", "A|Now", "--option", "B|Later"], 1)
    assert (verdict_of(ctx, one["id"])["capped"], verdict_of(ctx, two["id"])["capped"]) == (0, 0)     # nothing of it was taken
    assert [e["id"] for e in events(caplog) if e["event"] == "declare.accepted"] == [one["id"], two["id"]]
    assert [e for e in events(caplog) if e["event"] == "declare.capped"] == []

def test_a_capped_declaration_that_blocks_nothing_is_no_arrival_of_its_chat(tmp_path):
    ctx, posts, engine, sources = notifier_scene(tmp_path)
    spool, chat_id = sources.spool(), f"chat:{ARES}"
    accept(ctx, engine, sources, spool, ["--ask", "Which host first?", "--time-sensitive"], 0)
    assert arrivals(ctx, chat_id) == [] and json.loads(meta_get(ctx.db, "ha_arriving_again")) == [chat_id]   # within the cap: an arrival
    ha_due(ctx)
    assert arrivals(ctx, chat_id) == [("settled", False)] and [p["op"] for p in posts] == ["notify"]
    two = accept(ctx, engine, sources, spool, ["--ask", "And then which?", "--time-sensitive"], 2)
    chat = get_item(ctx.db, chat_id)                             # capped, and it blocks nothing: the chat notifies no more (C7.8)
    assert (chat["time_sensitive"], chat["blocking"]["value"], verdict_of(ctx, two["id"])["capped"]) == (NOT, False, 1)
    assert arrivals(ctx, chat_id) == [("settled", False)] and meta_get(ctx.db, "ha_arriving_again") is None
