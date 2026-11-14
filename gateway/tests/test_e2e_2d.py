# gateway/tests/test_e2e_2d.py
"""Phase 2D's paths, end to end on the fixture fleet (the phase's Tasks 2, 4 and 11), on tests/test_e2e_dialog.py's own
scene: the fleet up on the director's commit that AGENT_INBOX_DIALOG_COMMIT names, scanned once, and the development
gateway's context over it (`dialog`), the engine begun and a device enrolled (`begin`), and each wait made by ticking
the engine until what is waited for stands (`ticked`). Each test skips while that commit is not named."""
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.launch import data_dir
from agent_inbox.readers.routerstore import read_row
from agent_inbox.sources import stewards_dir
from agent_inbox.store import get_item
from tests.helpers import client_for, run, settled
from tests.test_e2e_dialog import MENU_ID, STQ, answer_body, begin, by, dialog, new_id, pane_keys, post, ticked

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
        assert get_item(d.ctx.db, card_id)["reason"]["text"] == "Answered in the pane"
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
