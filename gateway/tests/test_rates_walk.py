"""Two things that the raised rates rest on (the contracts' C3.1; CC-146; John's J168: he walks his list at an
answer a second, and the page is about to send a lost call once more). An answer sent again under its own id is
taken once: hera replays its receipt, acts once, and counts the replay against no rate, the risky one least of
all. And the address's refusal says how long to wait, in its body."""
import json

import pytest

from agent_inbox import limits
from agent_inbox.api.app import build_app
from agent_inbox.limits import AddressLimiter
from tests.helpers import cards_have_an_owner, client_for, run  # noqa: F401  (a fixture of this file's)
from tests.test_answer import NOW, card, post_to, records, routed, setup

RISKS = {"risky": {"level": "risky", "rule": "vocab:delete", "context_word": None},
         "protected": {"level": "protected", "rule": "vocab:push", "context_word": None}}
ITEM = "qna:000000000001"


@pytest.mark.usefixtures("cards_have_an_owner")
@pytest.mark.parametrize("level", ["risky", "protected"])
def test_an_answer_sent_again_under_its_id_is_taken_once_and_counts_against_no_rate(tmp_path, level):
    ctx, device, _ = setup(tmp_path)
    digest = card(ctx, 1, risk=RISKS[level])

    async def go():
        async with client_for(build_app(ctx)) as client:
            send = lambda: post_to(client, device, ITEM, display_digest=digest)   # the same id, the same given_at
            first = await (await send()).json()
            typed, risky = ctx.switches._typed[device]._level, ctx.switches._risky.get(device)
            assert typed == (limits.TYPED_BURST - 1) * limits.MS_PER_MINUTE
            assert (risky is None) is (level == "protected")         # a protected answer counts in the first limit alone
            spent = None if risky is None else risky._level
            again = [await send() for _ in range(3)]
            bodies = [await one.json() for one in again]
            assert [one.status for one in again] == [202] * 3 and [body["replayed"] for body in bodies] == [True] * 3
            assert first["replayed"] is False and {body["hold_id"] for body in bodies} == {first["hold_id"]}
            assert ctx.switches._typed[device]._level == typed       # no typed token for a replay,
            assert risky is None or risky._level == spent            # and no risky one
            # With every token of the device spent, a replay is a replay still, never a second risky answer refused
            ctx.switches._typed[device]._level = 0
            if risky is not None:
                risky._level = 0
            empty = await send()
            assert (empty.status, (await empty.json())["replayed"]) == (202, True)
            # The hold falls due: the answer is carried once, and a replay after it carries nothing again
            await ctx.holds.tick(NOW + 4)
            sent = len(routed(ctx))
            after = await send()
            await ctx.holds.tick(NOW + 8)
            assert sent == 1 and len(routed(ctx)) == 1 and (after.status, (await after.json())["replayed"]) == (202, True)
    run(go())
    assert ctx.db.execute("SELECT COUNT(*) FROM answers").fetchone()[0] == 1
    assert [(record["verdict"], record["replayed"]) for record in records(ctx)] == [("accepted", False)] + [("accepted", True)] * 5


def test_the_addresss_refusal_says_how_long_to_wait_in_its_body_and_in_no_header(tmp_path):
    # What is so today: C0.6's `retry_after_s` in the body, 1 for the address's rate; hera sets no `Retry-After`
    ctx, device, _ = setup(tmp_path)
    digest = card(ctx, 1)
    ctx.addresses = AddressLimiter(per_minute=1200, burst=1)

    async def go():
        async with client_for(build_app(ctx)) as client:
            await post_to(client, device, ITEM, display_digest=digest)
            refused = await post_to(client, device, ITEM, display_digest=digest)
            return refused.status, await refused.json(), dict(refused.headers)
    status, body, headers = run(go())
    assert status == 429 and body["error"]["code"] == "rate_limited"
    assert body["error"]["retry_after_s"] == 1 and body["error"]["args"] == {"n": 1}
    assert "Retry-After" not in headers
    assert AddressLimiter().per_minute == 1200 and json.dumps(body["error"]["reason"]) == '"Too many requests: wait 1 s."'
