import hashlib
import json

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.canonical import sha256_hex
from agent_inbox.clock import ts
from agent_inbox.health import Health
from agent_inbox.pairing import (awaiting_terminal, begin_pairing, build_report, comparison_code, comparison_code_v2,
                                 confirm_pairing, issue_pair_code, lookup_key, pair_url, pair_urls, roster)
from agent_inbox.store import open_store
from agent_inbox.vocab import GatewayError, pair_confirm_prompt
from tests.helpers import (BUNDLE_ID, CTX_NOW, WEB_ORIGIN, as_loopback, b64url, client_for, make_ctx, open_ids,
                           point_of, run, signed)
from tests.test_pairing import PIN, ROSTER, SIG, T0, body

# Every store this module opens by its own `open_store` is closed when the test ends (conftest's `stores_closed`). A
# native context here is `make_ctx`'s, never `tests.test_pairing.setup`'s, whose store that fixture would not close.
pytestmark = pytest.mark.usefixtures("stores_closed")

CODE = "day6-mTEWr8OgGabwfPAjg"            # C12's, P1's and P2's
STAGING = "https://inbox-dev.vulcan.lan"
NOW = int(CTX_NOW)


def staged(tmp_path):
    """A development context fronted by staging: its two origins, staging's first."""
    return as_loopback(make_ctx(tmp_path, "dev"), origin=STAGING, origins=(STAGING, "http://127.0.0.1:7444"))


def test_vector_p2_is_the_comparison_code_of_a_web_pairing():
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan") == "170315"
    text = f"agent-inbox pair v2\n{CODE}\n{SIG}\nhttps://inbox.vulcan.lan"
    assert hashlib.sha256(text.encode()).hexdigest() == (
        "843dc0438dbd430ba918ffbe6356449b615404a73286b42fd06ce438ce46ab14")


def test_the_comparison_code_binds_the_origin_the_key_and_the_code():                       # Review Focus 4
    assert comparison_code_v2(CODE, SIG, STAGING) == "684802"
    assert comparison_code_v2(CODE, SIG, "http://127.0.0.1:7444") == "734394"
    assert comparison_code_v2(CODE, SIG, "https://evil.example") == "352013"
    assert comparison_code_v2(CODE, SIG, "https://inbox.vulcan.lan/") == "177922"           # no text is trimmed
    assert comparison_code_v2(CODE, b64url(point_of(4)), "https://inbox.vulcan.lan") == "969690"
    assert comparison_code_v2("A" * 22, SIG, "https://inbox.vulcan.lan") == "772575"
    assert comparison_code(CODE, SIG, ROSTER, PIN) == "239620"                              # v1 stands as it was


def test_the_web_link_is_the_origin_then_pair_with_the_code_in_the_fragment(tmp_path):
    prod = as_loopback(make_ctx(tmp_path / "prod"))
    assert pair_urls(prod.cfg, CODE, None, 1794090300) == (f"https://inbox.vulcan.lan/pair#{CODE}",)
    dev = staged(tmp_path / "dev")
    assert pair_urls(dev.cfg, CODE, None, 1794090300) == (f"{STAGING}/pair#{CODE}",
                                                          f"http://127.0.0.1:7444/pair#{CODE}")
    native = make_ctx(tmp_path / "native")
    assert pair_urls(native.cfg, CODE, PIN, 1794090300) == (pair_url(native.cfg, CODE, PIN, 1794090300),)


def test_a_code_keeps_the_terminals_name_and_its_ticket_every_link(tmp_path):
    ctx = staged(tmp_path / "dev")
    ticket = issue_pair_code(ctx.db, ctx.cfg, None, T0, name="Phone Safari")
    assert ticket.urls == pair_urls(ctx.cfg, ticket.code, None, int(T0) + 300) and ticket.url == ticket.urls[0]
    assert ctx.db.execute("SELECT name FROM pair_codes").fetchone()["name"] == "Phone Safari"
    native = make_ctx(tmp_path / "native")
    plain = issue_pair_code(native.db, native.cfg, PIN, T0)
    assert plain.urls == (plain.url,) and native.db.execute("SELECT name FROM pair_codes").fetchone()["name"] is None
