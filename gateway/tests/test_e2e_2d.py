# gateway/tests/test_e2e_2d.py
"""Phase 2D's paths, end to end on the fixture fleet (the phase's Tasks 2, 4 and 11), on tests/test_e2e_dialog.py's own
scene: the fleet up on the director's commit that AGENT_INBOX_DIALOG_COMMIT names, scanned once, and the development
gateway's context over it (`dialog`), the engine begun and a device enrolled (`begin`), and each wait made by ticking
the engine until what is waited for stands (`ticked`). Each test skips while that commit is not named."""
import dataclasses
import json
import os
import subprocess

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.config import HaConfig, parse_webhook
from agent_inbox.devfleet import fakeha, fleet, panes, talkback
from agent_inbox.devfleet.panes import IDLE
from agent_inbox.launch import data_dir, development_env
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.policy import DEBOUNCE_S
from agent_inbox.readers.routerstore import read_row
from agent_inbox.sources import stewards_dir
from agent_inbox.store import get_item
from tests.helpers import HA_SECRET_SHA256, client_for, open_ids, run, settled, until_sync
from tests.test_e2e_dialog import (MENU_ID, PROSE_ID, STQ, Ahead, answer_body, begin, by, dialog, message_body, new_id,
                                   pane_keys, post, sends, ticked)
from tests.test_e2e_ha import accepted, bodies, joined         # the gateway and the fake Home Assistant, joined

pytestmark = pytest.mark.hera


# Test helpers
def router_status(cfg, row_id):
    """The row's `status` as the fixture fleet's router store holds it now."""
    return read_row(data_dir(cfg) / "discord-qna.sqlite3", row_id).status

def state_of(d, item_id):
    item = get_item(d.ctx.db, item_id)
    return None if item is None else item["state"]


def test_a_menu_answered_in_its_pane_closes_itself(tmp_path):
    with dialog(tmp_path) as d:
        begin(d)                                               # dev-menu's card registered by the one scan and one tick
        card_id = f"qna:{d.rows['dev-menu']}"
        assert state_of(d, card_id) == "open"
        pane_keys(d.cfg, "dev-menu", "Enter")                  # its first option, chosen in the pane

        async def go():
            await ticked(d.ctx, lambda: state_of(d, card_id) == "resolved_elsewhere", timeout_s=60)

        run(go())
        assert get_item(d.ctx.db, card_id)["reason"]["text"] == "Answered at the terminal"
        assert router_status(d.cfg, d.rows["dev-menu"]) in ("pending", "publishing")   # no scan ran since: the watch, not rule 1


def test_the_fixture_stewards_record_shapes_its_question(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)                                      # the fleet up, one tick
        item = get_item(d.ctx.db, STQ)
        assert [(o["key"], bool(o["description"]), o["recommended"]) for o in item["options"]] == [("A", True, True), ("B", True, False)]
        assert item["blocking"] == {"value": True, "how": "steward-record", "blocks": 1}
        answer_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await post(c, d, device, f"/v1/items/{STQ}/answer", answer_body(d.ctx, item, "A", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, lambda: state_of(d, STQ) == "answered", timeout_s=60)

        run(go())                                              # applied as before, by its decision line
        record = json.loads((stewards_dir(d.cfg) / "dev-steward" / "questions" / "dev-1.json").read_text())
        assert (record["state"], record["closed"]["how"], record["closed"]["letter"]) == ("closed", "john", "A")


# Test helpers, beside Task 2's: the declared questions' (Task 11)
SHIP = ["--ask", "Ship the fixture build now?", "--option", "A|Ship", "--option", "B|Hold", "--blocking"]

def open_asks(d):
    return [item_id for item_id in open_ids(d.ctx) if item_id.startswith("ask:")]

def spool_files(d):
    return list((d.cfg.state_dir / "declarations").glob("*.json"))

def sent_from_a_terminal(cfg, session_id, text):
    """`text` sent to the fixture session by the fleet's own agent-deck, as `agent-deck session send` run at a
    terminal sends one: typed into its pane and submitted, and the prompt and the session's reply written to its
    transcript (`fake_cli`). The gateway has no part in it."""
    done = subprocess.run([cfg.agent_deck, "session", "send", "--json", "--no-tag", "--message-file", "-", "--",
                           session_id], input=text, capture_output=True, text=True,
                          env={**os.environ, **development_env(cfg)}, timeout=30)
    assert done.returncode == 0, done.stderr

def notifying(d, iphone):
    """The dialog's context with its notifier on, as `helpers.ha_ctx` gives a context one: a configuration whose `ha`
    names `iphone`, an enrolled device, with the test secret's hash, and a Notifier whose `post` appends each body it
    is given, decoded, to the list returned, and accepts it. The store does not yet say that a notifier was ever on,
    so its first step is a turning on (C7.8). Nothing is posted anywhere until the test joins the fake Home
    Assistant (`tests.test_e2e_ha.joined`), which makes the notifier post to the fake's webhook."""
    d.ctx.cfg = dataclasses.replace(d.ctx.cfg, ha=HaConfig(
        host="127.0.0.1", secret_sha256=HA_SECRET_SHA256, user_id="devuser", watch_id="dev-watch", iphone=iphone,
        webhook_pin=None, webhook_http=True))
    posts = []

    async def record(body):
        posts.append(json.loads(body))

    d.ctx.notifier = Notifier(d.ctx, parse_webhook("http://127.0.0.1:7445/api/webhook/" + "w" * 32), post=record)
    return posts


def test_a_declared_prose_poll_is_accepted_and_answered_from_the_app(tmp_path):
    with dialog(tmp_path) as d:
        device = begin(d)
        item_id = "ask:" + fleet.declare(d.cfg, "dev-prose", SHIP)
        answer_id = new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await ticked(d.ctx, lambda: state_of(d, item_id) == "open", timeout_s=60)     # the copy's own `question` read confirmed it
                await post(c, d, device, f"/v1/items/{item_id}/answer", answer_body(d.ctx, get_item(d.ctx.db, item_id), "B", answer_id))
                await settled(d.ctx, device, answer_id)
                await ticked(d.ctx, lambda: state_of(d, item_id) == "answered", timeout_s=60)

        run(go())
        item = get_item(d.ctx.db, item_id)
        assert (item["kind"], item["shape"], item["blocking"]["how"]) == ("poll", "declared", "declared")
        assert item["answer"]["receipt"]["state"] == "recorded"
        until_sync(lambda: "> Hold" in fleet.capture(d.cfg, "dev-prose"))   # the label, typed into the pane
        assert spool_files(d) == []


def test_a_declaration_before_the_fixture_menu_decorates_its_card(tmp_path):
    with dialog(tmp_path) as d:                               # its one scan registered dev-menu's first menu, before any record
        begin(d)
        pane_keys(d.cfg, "dev-menu", "Enter")                  # that menu answered at its pane; then declare, open it again, scan
        until_sync(lambda: talkback.read_live(d.cfg.state_dir, MENU_ID).get("substate") == IDLE)
        fleet.declare(d.cfg, "dev-menu", ["--ask", panes.MENU_QUESTION, "--deadline", "2h", "--blocking"], menu=True)
        fleet.rearm_menu(d.cfg, "dev-menu")
        row_id = dict((asked["session"]["title"], question_id) for asked, question_id in fleet._scan(d.cfg))["dev-menu"]

        async def go():
            await ticked(d.ctx, lambda: (get_item(d.ctx.db, f"qna:{row_id}") or {}).get("shape") == "declared", timeout_s=60)

        run(go())
        card = get_item(d.ctx.db, f"qna:{row_id}")
        assert card["deadline"] is not None and card["source"] == "menu" and open_asks(d) == [] and spool_files(d) == []


def test_a_declared_poll_leaves_when_the_fixture_session_is_typed_into(tmp_path):
    with dialog(tmp_path) as d:
        begin(d)
        item_id = "ask:" + fleet.declare(d.cfg, "dev-prose", SHIP)

        async def go():
            await ticked(d.ctx, lambda: state_of(d, item_id) == "open", timeout_s=60)
            # John, in the pane. A line typed at a fixture's pane is drawn there and written nowhere (`panes.composer`),
            # so the session takes it as the fleet's sessions take a prompt: by the stand-in's send, which types it
            # into the pane and writes the turn that answers it. The gateway sent nothing and knows of none.
            sent_from_a_terminal(d.cfg, PROSE_ID, "Never mind, I will look myself.")
            await ticked(d.ctx, lambda: state_of(d, item_id) == "resolved_elsewhere", timeout_s=60)

        run(go())
        assert get_item(d.ctx.db, item_id)["reason"]["text"] == "Resolved in the session"
        until_sync(lambda: "> Never mind, I will look myself." in fleet.capture(d.cfg, "dev-prose"))
        assert d.ctx.db.execute("SELECT COUNT(*) FROM conductor_sends").fetchone()[0] == 0


def test_a_declared_chat_carries_reply_and_done_for_now_to_the_fake_home_assistant_and_a_reply_ends_the_declaration(tmp_path):
    # The plan's last test, on the notifier's last task as the plan sets it up: the fake Home Assistant joined to the
    # gateway with nothing faked between them (`tests/test_e2e_ha.py`'s `joined`). The notifier posts the declared
    # chat's card to the fake's webhook, which reads it as the package's script does; what stands on the phone is
    # read from the fake's record (`fakeha.standing`); and the Reply is tapped there (`fakeha.tap`), as the package's
    # answer automation posts one. So a chat's Reply and Done for now pass through the package's own template (M20).
    with dialog(tmp_path) as d:
        notifying(d, begin(d))
        chat_id = f"chat:{PROSE_ID}"

        async def go():
            async with joined(d.ctx) as j:
                await d.ctx.notifier.step()             # a turning on: what the stream held already never falls due
                fleet.declare(d.cfg, "dev-prose", ["--ask", "Which host takes the canary?", "--blocking"])
                await ticked(d.ctx, lambda: (get_item(d.ctx.db, chat_id) or {}).get("shape") == "declared", timeout_s=60)
                declared = get_item(d.ctx.db, chat_id)
                await d.ctx.notifier.step()             # the declared chat arrived at its acceptance,
                d.ctx.clock = Ahead(DEBOUNCE_S)         # and with the wall clock moved on past its 20 s,
                await d.ctx.notifier.step()             # its card is posted, the one notification there is
                (standing_card,) = bodies(j.cfg)        # which the fake takes, with no problem,
                assert fakeha.standing(j.cfg) == {declared["tag"]: standing_card}      # and it stands on the phone
                tapped = await fakeha.tap(j.cfg, declared["tag"], "reply", text="clio", unlocked=True, post=j.post)
                await accepted(d.ctx, tapped)
                await ticked(d.ctx, lambda: get_item(d.ctx.db, chat_id)["shape"] == "derived", timeout_s=60)
                # the chat is out while the session works on it, and back with its reply (C1.8's rule 10)
                await ticked(d.ctx, lambda: by(d.ctx, chat_id, "john")[-1]["delivery"]["state"] == "replied", timeout_s=60)
                assert j.posted == [fakeha.ANSWER_PATH] and j.reports == []
                return declared, standing_card

        declared, standing_card = run(go())
        assert (declared["blocking"]["value"], declared["blocking"]["how"], declared["ask"]) == (
            True, "declared", "Which host takes the canary?")
        assert standing_card["tag"] == declared["tag"] and standing_card["title"].startswith("CHAT · ")
        kinds = [button["kind"] for button in standing_card["buttons"]]
        assert [kind for kind in kinds if kind in ("reply", "done")] == ["reply", "done"]          # C7.2's, under the chat's tag
        assert kinds == ["later", "reply", "done", "open"]
        assert [button["title"] for button in standing_card["buttons"]] == ["Later", "Reply", "Done for now", "Open"]
        john = by(d.ctx, chat_id, "john")
        assert john[-1]["text"] == "clio" and state_of(d, chat_id) == "open" and get_item(d.ctx.db, chat_id)["shape"] == "derived"
        assert (john[-1]["via"], get_item(d.ctx.db, chat_id)["blocking"]["value"]) == ("ha", False)
        until_sync(lambda: "> clio" in fleet.capture(d.cfg, "dev-prose"))      # typed into the pane, by the direct route
        assert spool_files(d) == []


def test_a_declared_poll_closes_when_john_answers_in_his_own_words_in_the_sessions_chat(tmp_path):
    # beyond the plan's four: the one way out of a declared poll that the others leave untried on the fleet, and what
    # the README's runbook says of it (C8.12, "John may answer in his own words instead")
    with dialog(tmp_path) as d:
        device = begin(d)
        item_id = "ask:" + fleet.declare(d.cfg, "dev-prose", SHIP)
        chat_id, message_id = f"chat:{PROSE_ID}", new_id()

        async def go():
            async with client_for(build_app(d.ctx)) as c:
                await ticked(d.ctx, lambda: state_of(d, item_id) == "open", timeout_s=60)
                await post(c, d, device, "/v1/chats", {"session": PROSE_ID}, 200)
                await post(c, d, device, f"/v1/chats/{chat_id}/messages", message_body("Hold it until Monday.", message_id))
                await settled(d.ctx, device, message_id)
                await ticked(d.ctx, lambda: state_of(d, item_id) == "answered", timeout_s=60)

        run(go())
        assert get_item(d.ctx.db, item_id)["reason"]["text"] == "Answered (text)"
        assert sends(d.ctx, "Hold it until Monday.") == 1 and sends(d.ctx, "Hold") == 0      # his words, and no label
