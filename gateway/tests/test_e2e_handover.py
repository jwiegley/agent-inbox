# gateway/tests/test_e2e_handover.py
"""The handover end to end on the fixture fleet (phase 2E's E-1; C3.4, C8.3, C8.4): dev-prose bound a main-channel
discussion on a copy of the director's commit that AGENT_INBOX_DIALOG_COMMIT names, and the development gateway's
context over it (`handed`), which skips at a commit whose copy carries no handover (C8.9). John's message is handed
over with the message that the chat showed (`shown_message_id`), bound by the director's own worker by that name and
by no clock, and what the director posts later, and after a hold, joins the chat. A reply under a message that the
director does not hold, a prose question's page outside the discussion, is typed bare by the direct route, with
nothing submitted to the director, and is held while a turn of the discussion waits (John's decision of 2026-11-15;
C3.4, C8.6, CC-75). The first test runs at either
commit: each development subcommand of the dialog commit's own copy under the recorder (Review Focus 1)."""
import asyncio
import hashlib
import json
import logging
import os
import shutil
import sqlite3
import time
from contextlib import closing, contextmanager
from dataclasses import dataclass
from pathlib import Path

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.config import Config
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, panes
from agent_inbox.devfleet.talkback import scripted_reply
from agent_inbox.launch import _development_path, data_dir, development_env
from agent_inbox.readers.discussions import find_turn
from agent_inbox.routercopy import current
from agent_inbox.server import build_context
from agent_inbox.store import get_item, open_store
from tests.helpers import client_for, dialog_config, fake_home, only_the_stand_in_posted, recorded, run, settled
from tests.test_director_line import INBOX_AFTER_SENT_HOLD_SHOWN, INBOX_SHOWN_AFTER
from tests.test_e2e import TURN_ENDED, WORKED_WITHIN_S, worked
from tests.test_e2e_dialog import (Ahead, Dialog, PROSE_ID, begin, by, fleet_rows, message_body, new_id, one_tick,
                                   post, prompts, ticked)

pytestmark = pytest.mark.hera

FIRST, STALE, AGAIN_TEXT = "Append speed most.", "And the index?", "Rebuild it now."
LATER_TEXT = "One more thing: the compaction pass is in as well."
OUTSIDE = "Apart from the layout: shall I also compact the old segments?"   # a question outside the discussion
CHAT = f"chat:{PROSE_ID}"


@dataclass
class Handed:
    cfg: Config
    ctx: Context
    discussion: str
    store: Path
    d: Dialog


@contextmanager
def handed(tmp_path):
    """The fixture fleet up on a copy that carries the handover, dev-prose bound a main-channel discussion, and the
    development gateway's context over it; skipped at a commit that carries none. After a test that passed, everything
    the fleet's stores hold as posted went to the launcher's stand-in."""
    cfg, caps = dialog_config(tmp_path)
    ctx = None
    try:
        if not caps.handover:
            pytest.skip("the approved router copy lacks handover (C8.9)")
        discussion = fleet.bind_discussion(cfg, "dev-prose", channel=True)
        ctx = build_context(cfg)
        yield Handed(cfg, ctx, discussion, data_dir(cfg) / "direct-threads.sqlite3", Dialog(cfg, ctx, {}))
        only_the_stand_in_posted(cfg)
    finally:
        fleet.down(cfg)
        if ctx is not None:
            ctx.db.close()  # the store build_context opened, which the collector would close under a warning


def shown_body(text, message_id, shown):
    return {**message_body(text, message_id), "shown_message_id": shown}


def newest(h):
    return by(h.ctx, CHAT, "agent")[-1]


def key_of(h, message_id):
    return h.ctx.db.execute("SELECT source_key FROM messages WHERE chat_id = ? AND message_id = ?",
                            (CHAT, message_id)).fetchone()["source_key"]


def handed_over(h, event):
    with closing(sqlite3.connect(h.store)) as db:           # the fleet's own store, under the test's directory
        return db.execute("SELECT shown FROM turn_shown WHERE event = ?", (event,)).fetchone()[0]


def typed(h, text):
    return [prompt for prompt in prompts(h.cfg, "dev-prose") if text in prompt]


async def answered(c, h, device, text, shown):
    """`text` sent under `shown`, saved, typed by the worker's stand-in and replied to: the message's id."""
    message_id = new_id()
    await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(text, message_id, shown))
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    await worked(h.cfg, h.ctx, f"app:{device}:{message_id}", CHAT)
    return message_id


async def held(c, h, device, text, shown):
    """`text` sent under `shown` and held by the worker before its send: the message's id."""
    message_id = new_id()
    await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(text, message_id, shown))
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    async with asyncio.timeout(WORKED_WITHIN_S):
        while find_turn(h.store, f"app:{device}:{message_id}").state not in TURN_ENDED:
            await asyncio.to_thread(fleet.tick, h.cfg)
            await asyncio.sleep(0.2)
    await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] != "saved")
    turn = find_turn(h.store, f"app:{device}:{message_id}")
    delivery = by(h.ctx, CHAT, "john")[-1]["delivery"]
    assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
    assert (delivery["state"], delivery["line"], delivery["resend"]) == ("held_unsent", "Held: nothing sent", True)
    return message_id


def test_the_dialog_commits_own_copy_opens_no_socket_and_never_the_settings_file(tmp_path):       # Review Focus 1
    # At either commit, since the stand-in follows no marker. Each development subcommand of the real copy is run by
    # this test itself under the recorder, with HOME at a directory that holds a canary, on the fleet's own data, and
    # in the development gateway's whole launch environment (C8.7), as `launch.call_launcher` makes it: the fleet's tmux
    # variables, and the PATH that reaches agent-deck's stand-in first. `identity` and `discussion-submit` run
    # everywhere and are not stood in: for them the two assertions are a tripwire on the copy itself, at this commit.
    # The turn it submits is always held, so that the copy's `show_current` always runs under the recorder (M9 of
    # phase 2E's whole-branch review): under a copy with the handover it names `other`, which the director holds as
    # naming no question of the surface (C8.4); under one without, it is made within the 20 s of the opening's and
    # the later message's posts, so that no question stood before it (C8.3), and the test says so if it was slower.
    cfg, caps = dialog_config(tmp_path)
    try:
        home, canary = fake_home(tmp_path)
        with closing(open_store(cfg.store_path)) as db:
            copy = current(db, cfg)
        row = next(row for row in fleet_rows(cfg) if row["title"] == "dev-prose")
        first = json.loads(Path(row["transcript_path"]).read_text().splitlines()[0])
        request = f"{first['sessionId']}:{first['uuid']}"
        env = {**os.environ, **development_env(cfg), "PATH": _development_path(cfg)}
        assert shutil.which("agent-deck", path=env["PATH"]) == cfg.agent_deck   # the fleet's stand-in, never hera's own

        def run_recorded(sub, payload):
            out, events = recorded(cfg.conductor_python, copy.dir / "director", data_dir(cfg), sub, payload, home,
                                   env=env)
            assert out.returncode == 0, (sub, out.stderr)
            names = {event for event, _ in events}
            assert "open" in names, sub                                      # the recorder was listening
            assert not {name for name in names if name.startswith("socket.") and name != "socket.gethostname"}, sub
            assert str(canary) not in {path for event, path in events if event == "open"}, sub
            return json.loads(out.stdout)

        identity = run_recorded("identity", {"where": "local/dev-prose", "session": {"id": PROSE_ID}})
        bind = {"where": "local/dev-prose", "identity": identity, "context": panes.PROSE, "request": request,
                "surface": "channel", "human": request}
        run_recorded("init-stores", None)
        opened = time.time()
        discussion = run_recorded("dev-bind", bind)["discussion_id"]
        run_recorded("dev-later", {"where": "local/dev-prose", "identity": identity, "context": LATER_TEXT,
                                   "request": request, "human": request})
        event = f"app:7c1e2b9a40d3:{new_id()}"                               # a turn for the worker to hold
        handover = {"shown": "other"} if caps.handover else {}
        saved = run_recorded("discussion-submit", {"discussion_id": discussion, "body": FIRST, "event_id": event,
                                                   **handover})
        assert (saved["status"], saved["state"]) == ("saved", "received")
        store = data_dir(cfg) / "direct-threads.sqlite3"
        assert caps.handover or find_turn(store, event).created - opened < INBOX_SHOWN_AFTER, "too slow for the 20 s rule"
        for _ in range(40):
            if find_turn(store, event).state in TURN_ENDED:
                break
            run_recorded("dev-tick", None)
        assert find_turn(store, event).state in TURN_ENDED
        run_recorded("dev-scan", {"questions": [], "sessions": {}})
        only_the_stand_in_posted(cfg)
        with closing(sqlite3.connect(store)) as db:
            posted = [key.split(":")[0] for (key,) in db.execute("SELECT key FROM posts")]
        assert {"surface", "later"} <= set(posted)                           # the copy's own `post` ran under the recorder
        turn = find_turn(store, event)
        assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
        assert "shown" in posted                                             # and its `show_current`, after the hold
    finally:
        fleet.down(cfg)


def test_a_message_at_once_after_the_opening_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                assert [m["text"] for m in by(h.ctx, CHAT, "agent")] == [panes.PROSE]
                return await answered(c, h, device, FIRST, newest(h)["message_id"])

        message_id = run(go())
        turn = find_turn(h.store, f"app:{device}:{message_id}")
        assert turn.state in ("ready", "done") and turn.hold is None and turn.sent_at is not None
        # "At once" (M9): the turn was made within the 20 s for which the 20 s rule would have held it, so it was
        # typed by what it names and by no clock. A run too slow for that proves nothing, and fails here.
        with closing(sqlite3.connect(h.store)) as db:
            (opened,) = db.execute("SELECT created FROM discussions WHERE id = ?", (h.discussion,)).fetchone()
        assert 0 <= turn.created - opened < INBOX_SHOWN_AFTER, (turn.created, opened)
        assert handed_over(h, f"app:{device}:{message_id}") == f"opening:{h.discussion}"
        (prompt,) = typed(h, FIRST)                                      # typed once, under the opening it answers
        assert prompt.endswith(f"\n\nJohn:\n{FIRST}") and panes.PROSE in prompt
        assert by(h.ctx, CHAT, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        assert h.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0


def test_a_reply_under_a_message_the_session_moved_past_is_held_and_sent_again_is_typed_under_the_newer(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    with handed(tmp_path) as h:
        device = begin(h.d)
        again = new_id()

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                await answered(c, h, device, FIRST, opening)
                stale = await held(c, h, device, STALE, opening)             # written under the opening: superseded
                assert typed(h, STALE) == []                                 # the pane: nothing typed
                # the message shown after the hold repeats the chat's last message: it makes none
                assert [m["text"] for m in by(h.ctx, CHAT, "agent")] == [panes.PROSE, scripted_reply("dev-prose", 0)]
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages/{stale}/resend",
                           {"resend_id": again, "hold_ms": 0, "shown_message_id": newest(h)["message_id"]})
                assert (await settled(h.ctx, device, again))["state"] == "saved"
                await worked(h.cfg, h.ctx, f"app:{device}:{again}", CHAT)
                return stale

        stale = run(go())
        logged = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        assert [(e["message"], e["discussion"], e["kind"]) for e in logged if e["event"] == "handover.held"] == [
            (stale, h.discussion, "own_discussion")]
        assert len(typed(h, STALE)) == 1 and typed(h, STALE)[0].endswith(f"\n\nJohn:\n{STALE}")
        assert scripted_reply("dev-prose", 0) in typed(h, STALE)[0]          # under the newer message
        assert by(h.ctx, CHAT, "agent")[-1]["text"] == scripted_reply("dev-prose", 1)
        assert h.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0


def test_a_reply_that_ends_with_a_question_joins_the_chat_once(tmp_path):
    # The second run's surprise 4: dev-prose's second reply ends with a question, which the next scan pages. The
    # fleet's pass names it by its discussion, as the scanner's does, so it is the turn's reply and no message more.
    with handed(tmp_path) as h:
        device = begin(h.d)

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                await answered(c, h, device, FIRST, newest(h)["message_id"])
                await answered(c, h, device, STALE, newest(h)["message_id"])
            await asyncio.to_thread(fleet._scan, h.cfg)
            await one_tick(h.ctx)
            await one_tick(h.ctx)

        run(go())
        said = scripted_reply("dev-prose", 1)
        # The pass did page the question, and named it by its discussion (M9): a pass that paged nothing would
        # leave the chat's count at one too.
        scanned = json.loads((data_dir(h.cfg) / "state.json").read_text())["last_full_monitor_pass"]
        assert [(asked.get("discussion_id"), asked.get("question_id")) for asked in scanned["questions"]
                if asked["where"] == "local/dev-prose"] == [(h.discussion, None)], scanned["questions"]
        assert said.endswith("?") and [m["text"] for m in by(h.ctx, CHAT, "agent")].count(said) == 1


def test_a_later_message_joins_the_chat_and_a_reply_to_it_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)
        digest = hashlib.sha256(LATER_TEXT.encode()).hexdigest()[:16]

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                await answered(c, h, device, FIRST, newest(h)["message_id"])
                # on a thread of its own, as `fleet.tick` is run: it runs the launcher by a loop of its own
                assert await asyncio.to_thread(fleet.later, h.cfg, "dev-prose", LATER_TEXT) == {
                    "discussion_id": h.discussion, "digest": digest}
                await ticked(h.ctx, lambda: newest(h)["text"] == LATER_TEXT)
                assert key_of(h, newest(h)["message_id"]) == f"later:{h.discussion}:{digest}"
                return await answered(c, h, device, AGAIN_TEXT, newest(h)["message_id"])

        message_id = run(go())
        assert handed_over(h, f"app:{device}:{message_id}") == f"later:{h.discussion}:{digest}"
        assert len(typed(h, AGAIN_TEXT)) == 1 and LATER_TEXT in typed(h, AGAIN_TEXT)[0]


def test_after_a_hold_the_shown_message_joins_the_chat_and_a_reply_to_it_is_typed(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)
        wall = h.ctx.clock

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                await answered(c, h, device, FIRST, opening)
                assert fleet.later(h.cfg, "dev-prose", LATER_TEXT, unposted=True) == {"discussion_id": None, "digest": None}
                # rule 5's minute read, against the unposted response: the chat is not closed. What this proves is
                # only that the read is made and closes nothing here: in the fleet the response stands under the
                # newest prompt's request, the turn's own, which the chat knows by its turn (Task 6's check). It
                # cannot fail for rule 5's count of the rows' requests, which the fleet cannot make differ and
                # tests/test_chat_rows.py pins (`test_rule_5_counts_the_request_of_every_row...`; M9).
                before = time.time()
                h.ctx.clock = Ahead(65.0)
                await one_tick(h.ctx)
                assert h.ctx.engine._chat_read_at[CHAT] >= before + 65.0     # the read was made, by the clock moved on
                h.ctx.clock = wall
                assert get_item(h.ctx.db, CHAT)["state"] == "open" and newest(h)["text"] == scripted_reply("dev-prose", 0)
                await held(c, h, device, STALE, opening)                     # stale: held, and the current message shown
                await ticked(h.ctx, lambda: newest(h)["text"] == LATER_TEXT)
                shown = newest(h)
                assert key_of(h, shown["message_id"]).startswith(f"shown:{h.discussion}:")
                item = get_item(h.ctx.db, CHAT)
                assert (item["state"], item["since"]) == ("open", shown["at"])
                message_id = await answered(c, h, device, AGAIN_TEXT, shown["message_id"])
                return key_of(h, shown["message_id"]), message_id

        key, message_id = run(go())
        assert handed_over(h, f"app:{device}:{message_id}") == key
        assert typed(h, STALE) == [] and len(typed(h, AGAIN_TEXT)) == 1 and LATER_TEXT in typed(h, AGAIN_TEXT)[0]


# After a hold that followed a send (C8.4, at the director's 01a6eb0; C8.3's message shown for a hold after a send;
# C3.4's capture without the client's naming). The fleet's one-use switch fails dev-prose's next send where its typing
# would begin (`fleet.fail_next_send`): the worker has claimed the turn by then, so it holds it `uncertain`, though in
# the fixture nothing of that reply lands, and shows the session's current message, the opening's own words again.

KEYLESS = "Or leave it as it is?"
SENT_HOLD_LINE = "Held: input may have landed; check the session"


async def held_after_a_send(c, h, device, text, shown):
    """`text` sent under `shown`, its send failed once by the fleet's switch after the worker's claim, and so held
    after a send: the turn's event, once the chat reads the hold."""
    message_id = new_id()
    event = f"app:{device}:{message_id}"
    fleet.fail_next_send(h.cfg, "dev-prose")
    await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(text, message_id, shown))
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    async with asyncio.timeout(WORKED_WITHIN_S):
        while find_turn(h.store, event).state not in TURN_ENDED:
            await asyncio.to_thread(fleet.tick, h.cfg)
            await asyncio.sleep(0.2)
    turn = find_turn(h.store, event)
    assert (turn.state, turn.hold, turn.sent_at) == ("held", "uncertain", None), turn
    assert not fleet.send_failure_armed(h.cfg, "dev-prose")                  # the one send used it
    await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] != "saved")
    delivery = by(h.ctx, CHAT, "john")[-1]["delivery"]
    assert (delivery["state"], delivery["line"], delivery["resend"]) == ("held_uncertain", SENT_HOLD_LINE, False)
    return event


async def left_held(h, device, message_id):
    """The turn of the message `message_id`, saved already, worked until the worker holds it before any send."""
    event = f"app:{device}:{message_id}"
    assert (await settled(h.ctx, device, message_id))["state"] == "saved"
    async with asyncio.timeout(WORKED_WITHIN_S):
        while find_turn(h.store, event).state not in TURN_ENDED:
            await asyncio.to_thread(fleet.tick, h.cfg)
            await asyncio.sleep(0.2)
    await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] != "saved")
    turn, john = find_turn(h.store, event), by(h.ctx, CHAT, "john")[-1]
    assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
    assert (john["message_id"], john["delivery"]["state"], john["delivery"]["line"], john["delivery"]["resend"]) == (
        message_id, "held_unsent", "Held: nothing sent", True)
    return event


def typed_into_the_pane(h, text):
    """How often the fixture session's pane, as tmux shows it, holds `text`."""
    return fleet.capture(h.cfg, "dev-prose").count(text)


def test_after_a_send_hold_a_reply_is_typed_only_under_the_message_shown_for_it(tmp_path):
    with handed(tmp_path) as h:
        device = begin(h.d)
        before = len(prompts(h.cfg, "dev-prose"))
        again, keyless = new_id(), new_id()

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                held_event = await held_after_a_send(c, h, device, FIRST, opening)
                # The recovery post: the session stands where it stood, so the message shown for the hold has the
                # opening's own request and words. It joins the chat all the same, under its own name, whose
                # digest is the held turn's (C8.3): the chat ends with the same words a second time.
                digest = hashlib.sha256((held_event + "\n" + panes.PROSE).encode()).hexdigest()[:16]
                await ticked(h.ctx, lambda: key_of(h, newest(h)["message_id"]).startswith("shown:"))
                recovery = newest(h)
                assert key_of(h, recovery["message_id"]) == f"shown:{h.discussion}:{digest}"
                assert [m["text"] for m in by(h.ctx, CHAT, "agent")] == [panes.PROSE, panes.PROSE]
                assert recovery["message_id"] != opening
                # A reply that names the opening, as one written before the hold and kept in an outbox names it,
                # handed over now that the recovery post stands: held, nothing typed; and held again when sent again
                # under the opening.
                stale = await held(c, h, device, STALE, opening)
                assert handed_over(h, f"app:{device}:{stale}") == f"opening:{h.discussion}"
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages/{stale}/resend",
                           {"resend_id": again, "hold_ms": 0, "shown_message_id": opening})
                assert handed_over(h, await left_held(h, device, again)) == f"opening:{h.discussion}"
                # A reply that names nothing: the gateway names no shown message for it (C3.4), so it is `other`,
                # and held.
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", message_body(KEYLESS, keyless))
                assert handed_over(h, await left_held(h, device, keyless)) == "other"
                assert typed(h, FIRST) == typed(h, STALE) == typed(h, KEYLESS) == []
                assert len(prompts(h.cfg, "dev-prose")) == before            # nothing has been typed yet
                # The reply that names the recovery post is typed, once, under the session's current message.
                named = await answered(c, h, device, AGAIN_TEXT, recovery["message_id"])
                return held_event, recovery, named

        held_event, recovery, named = run(go())
        assert handed_over(h, f"app:{device}:{named}") == key_of(h, recovery["message_id"])
        assert len(typed(h, AGAIN_TEXT)) == 1 and typed(h, AGAIN_TEXT)[0].endswith(f"\n\nJohn:\n{AGAIN_TEXT}")
        assert panes.PROSE in typed(h, AGAIN_TEXT)[0]
        # In the fixture the held reply never landed, the switch failing its send before a key: so the session's
        # transcript gained one prompt, and its pane shows one typed reply, the one that named the recovery post.
        assert typed(h, FIRST) == typed(h, STALE) == typed(h, KEYLESS) == []
        assert len(prompts(h.cfg, "dev-prose")) == before + 1
        assert (typed_into_the_pane(h, AGAIN_TEXT), typed_into_the_pane(h, FIRST), typed_into_the_pane(h, STALE),
                typed_into_the_pane(h, KEYLESS)) == (1, 0, 0, 0), fleet.capture(h.cfg, "dev-prose")
        assert typed_into_the_pane(h, "> John replied in the agent inbox for this session.") == 1
        assert by(h.ctx, CHAT, "agent")[-1]["text"] == scripted_reply("dev-prose", 0)
        # The held turn's result ends with the form for a turn handed over with what the chat showed and held after
        # a send, none of whose words the chat serves (C8.3).
        result = find_turn(h.store, held_event).result
        assert result.startswith("Delivery held: ") and INBOX_AFTER_SENT_HOLD_SHOWN in result
        assert "From this chat" not in repr(by(h.ctx, CHAT, "john")) + repr(get_item(h.ctx.db, CHAT))
        assert h.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0


def test_after_a_send_hold_a_reply_under_a_later_message_made_since_is_typed(tmp_path):
    # A message that the session writes after the hold is made after it, so a reply that names it is typed, though
    # it names no message shown for the hold: the inbox opens again when the session writes on (C8.4).
    with handed(tmp_path) as h:
        device = begin(h.d)
        before = len(prompts(h.cfg, "dev-prose"))
        digest = hashlib.sha256(LATER_TEXT.encode()).hexdigest()[:16]

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                await held_after_a_send(c, h, device, FIRST, newest(h)["message_id"])
                assert await asyncio.to_thread(fleet.later, h.cfg, "dev-prose", LATER_TEXT) == {
                    "discussion_id": h.discussion, "digest": digest}
                await ticked(h.ctx, lambda: newest(h)["text"] == LATER_TEXT)
                assert key_of(h, newest(h)["message_id"]) == f"later:{h.discussion}:{digest}"
                return await answered(c, h, device, AGAIN_TEXT, newest(h)["message_id"])

        named = run(go())
        assert handed_over(h, f"app:{device}:{named}") == f"later:{h.discussion}:{digest}"
        assert len(typed(h, AGAIN_TEXT)) == 1 and LATER_TEXT in typed(h, AGAIN_TEXT)[0]
        assert typed(h, FIRST) == [] and len(prompts(h.cfg, "dev-prose")) == before + 1


async def paged_outside(h):
    """dev-prose says OUTSIDE with no prompt of John's before it and nothing of the director's made for it, and the
    scanner's stand-in pages its question, which is no message of the discussion's (`fleet.questions`): the engine
    folds the page into the session's chat, where it is the newest agent message, under a prose question's key."""
    assert fleet.later(h.cfg, "dev-prose", OUTSIDE, unposted=True) == {"discussion_id": None, "digest": None}
    await asyncio.to_thread(fleet._scan, h.cfg)
    await ticked(h.ctx, lambda: newest(h)["text"] == OUTSIDE)
    scanned = json.loads((data_dir(h.cfg) / "state.json").read_text())["last_full_monitor_pass"]
    assert [asked.get("discussion_id") for asked in scanned["questions"] if asked["where"] == "local/dev-prose"] == [None]
    page = newest(h)
    assert key_of(h, page["message_id"]).startswith("prose:") and page["binding"] is None
    return page


def turns_of(h):
    with closing(sqlite3.connect(h.store)) as db:           # the fleet's own store, under the test's directory
        return [tuple(row) for row in db.execute("SELECT event, state FROM turns ORDER BY created")], db.execute(
            "SELECT COUNT(*) FROM turn_shown").fetchone()[0]


def test_a_reply_under_a_prose_page_outside_the_discussion_is_typed_bare_and_the_chat_stays_open(tmp_path):
    # John's decision of 2026-11-15 (C3.4, CC-75): the chat that a main-channel discussion binds ends with a page
    # that the director does not hold. John's reply under it is typed bare at the session's prompt by the direct
    # route; nothing is submitted to the director; and rule 5's minute read, which finds the request of that very
    # prompt as the session's newest, leaves the chat open, the request being one that the gateway sent (C8.3).
    with handed(tmp_path) as h:
        device = begin(h.d)
        wall = h.ctx.clock
        message_id = new_id()

        async def read_a_minute_on(ahead):
            before = time.time()
            h.ctx.clock = Ahead(ahead)
            await one_tick(h.ctx)
            assert h.ctx.engine._chat_read_at[CHAT] >= before + ahead        # the read was made, by the clock moved on
            h.ctx.clock = wall
            return get_item(h.ctx.db, CHAT)["state"]

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                page = await paged_outside(h)
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages",
                           shown_body(FIRST, message_id, page["message_id"]))
                assert (await settled(h.ctx, device, message_id))["state"] == "sent"
                assert await read_a_minute_on(65.0) == "open"                # a minute after John's own message
                await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] == "replied")
                assert await read_a_minute_on(130.0) == "open"               # and again after its reply

        run(go())
        assert prompts(h.cfg, "dev-prose").count(FIRST) == 1 and typed(h, FIRST) == [FIRST]   # bare, and once
        assert turns_of(h) == ([], 0)                                        # the director's store: nothing submitted
        (sent,) = h.ctx.db.execute("SELECT op, prompt, state, baseline FROM conductor_sends").fetchall()
        assert (sent["op"], sent["prompt"], sent["state"]) == ("message", FIRST, "replied")
        assert isinstance(json.loads(sent["baseline"]).get("request_id"), str)   # the request that rule 5 knew it by
        row = json.loads(h.ctx.db.execute("SELECT payload FROM answers WHERE answer_id = ?",
                                          (message_id,)).fetchone()["payload"])
        assert (row["route"], row["shown"], row["shown_kind"]) == ("conductor", "other", "not_directors")
        assert "handed_over" not in row and by(h.ctx, CHAT, "john")[-1]["binding"] is None
        chat = get_item(h.ctx.db, CHAT)
        assert (chat["state"], chat["chat"]["route"], chat["chat"]["binding"]) == ("open", "discussion", h.discussion)
        assert newest(h)["text"] == scripted_reply("dev-prose", 0)
        assert key_of(h, newest(h)["message_id"]).startswith("reply:send:")


def test_the_same_reply_is_held_while_a_turn_of_the_discussion_waits_and_sent_again_is_typed_bare(tmp_path):
    # One writer at a time (C8.6): John's message under the discussion's opening is saved and waits for the worker,
    # which has not run. His reply under the page falls due meanwhile: nothing is typed, and it reads `Held: nothing
    # sent` with Send again. Once the worker has sent the turn and the session has answered it, Send again types it.
    with handed(tmp_path) as h:
        device = begin(h.d)
        first, second, again = new_id(), new_id(), new_id()
        turn = f"app:{device}:{first}"

        async def go():
            async with client_for(build_app(h.ctx)) as c:
                opening = newest(h)["message_id"]
                page = await paged_outside(h)
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(FIRST, first, opening))
                assert (await settled(h.ctx, device, first))["state"] == "saved"
                assert find_turn(h.store, turn).state == "received"          # the worker's stand-in has not run
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages", shown_body(STALE, second, page["message_id"]))
                held = await settled(h.ctx, device, second)
                assert (held["state"], held["text"]) == ("held_unsent", "Held: nothing sent")
                delivery = by(h.ctx, CHAT, "john")[-1]["delivery"]
                assert (delivery["state"], delivery["line"], delivery["resend"]) == (
                    "held_unsent", "Held: nothing sent", True)
                assert typed(h, STALE) == typed(h, FIRST) == []              # the pane: nothing typed by either route
                assert turns_of(h) == ([(turn, "received")], 1)              # and the reply is no turn of the director's
                async with asyncio.timeout(WORKED_WITHIN_S):                 # the worker's stand-in settles the turn
                    while find_turn(h.store, turn).state not in TURN_ENDED:
                        await asyncio.to_thread(fleet.tick, h.cfg)
                        await asyncio.sleep(0.2)
                await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[0]["delivery"]["state"] != "saved")
                assert typed(h, STALE) == []                                 # still nothing of the held reply
                await post(c, h.d, device, f"/v1/chats/{CHAT}/messages/{second}/resend",
                           {"resend_id": again, "hold_ms": 0, "shown_message_id": newest(h)["message_id"]})
                assert (await settled(h.ctx, device, again))["state"] == "sent"
                await ticked(h.ctx, lambda: by(h.ctx, CHAT, "john")[-1]["delivery"]["state"] == "replied")

        run(go())
        assert typed(h, STALE) == [STALE]                                    # the reply, bare, once, by the direct route
        # The turn that waited was held by the director's own native check, the session having said the page since
        # the opening that it named: nothing of it was typed either. The reply never was a turn of the director's.
        ended = find_turn(h.store, turn)
        assert (ended.state, ended.hold, typed(h, FIRST)) == ("held", "not-sent", []) and turns_of(h)[0] == [
            (turn, "held")]
        assert [(row["op"], row["state"]) for row in h.ctx.db.execute(
            "SELECT op, state FROM conductor_sends ORDER BY rowid")] == [("message", "refused"), ("resend", "replied")]
        assert newest(h)["text"] == scripted_reply("dev-prose", 0)           # the session's answer to the bare words
