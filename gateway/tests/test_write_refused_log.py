"""Every write that the API refuses leaves one trace (John's report of 2026-12-05: an option chosen in the Inbox
"never actually happened in the session", and nothing told a press that never left the page from a write refused
at the door). A write that a handler refuses for an enrolled device is in the audit already, its verdict
`refused` with its code, and is not logged (`tests.test_app`). A write refused before that had no trace at all:
at the caps, at the signature, by no route, by a handler that records none, or by a fault. Each of those now
leaves one line in the gateway's log, `api.write_refused`, with the call as a code, the HTTP status, the
refusal's code, the device where its signature proved it, the device that the key id claims where it did not, and
the id of what the call's path names: ids and codes only, never a body, a label or a word of the item. An
accepted write leaves no line, since the audit has it."""
import json
import logging

import pytest

from agent_inbox.api import app as api
from agent_inbox.api.app import build_app
from agent_inbox.limits import AddressLimiter
from agent_inbox.model import blank_item
from agent_inbox.store import put_item
from tests.helpers import b64url, client_for, enrol, make_ctx, point_of, run, signed

NOW = 1794090010
ITEM, NOTICE, CHAT = "qna:000000000001", "page:" + "4" * 32, "chat:0a1b2c3d-1794000000"
HOLD = "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b"
WORDS = "Ship the scratch release on Friday"                         # words of a body, which no line may hold


def add(ctx, item_id, kind):
    item = blank_item(item_id, kind, "page" if kind == "notice" else "menu")
    item.update(since="2026-11-07T22:08:10.000Z", stream="rest", title=WORDS)
    return put_item(ctx.db, item, float(NOW), ctx.tag_key)


def served(tmp_path):
    ctx = make_ctx(tmp_path)
    device = enrol(ctx)
    add(ctx, ITEM, "poll"), add(ctx, NOTICE, "notice"), add(ctx, CHAT, "chat")
    return ctx, device


def send(client, device, method, path, payload=None, created=NOW, scalar=1, **more):
    """A call signed for `device`: by its own key, or with `scalar` 7 by a key that is not its own, which is
    refused at the door, `signature_invalid`."""
    body = b"" if payload is None else json.dumps(payload).encode()
    return signed(client, method, path, body=body, keyid=device + ".sig", scalar=scalar, created=created, **more)


def refused(caplog):
    """The lines that the refusals left, each without its time."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{name: value for name, value in line.items() if name != "at"}
            for line in lines if line["event"] == "api.write_refused"]


def audited(ctx):
    """The audit's records of a refusal, each its op and its code."""
    rows = [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit ORDER BY seq")]
    return [(row["op"], row["code"]) for row in rows if row.get("verdict") == "refused"]


def calls(ctx, *made):
    """Make the calls `made`, each `(device, method, path, payload, more)`, and give each one's status and code."""
    async def go():
        got = []
        async with client_for(build_app(ctx)) as client:
            for device, method, path, payload, more in made:
                response = await send(client, device, method, path, payload, **more)
                body = await response.json() if response.content_type == "application/json" else {}
                got.append((response.status, (body.get("error") or {}).get("code")))
        return got
    return run(go())


@pytest.fixture(autouse=True)
def logged(caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")


# Each family of refusal has one trace.

FAMILIES = [
    # C3.3's checks of an answer, and each handler's own
    ("POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, "post.items.answer", {"item": ITEM}),
    ("POST", "/v1/items/qna:00000000dead/answer", {"answer": WORDS}, "post.items.answer", {"item": "qna:00000000dead"}),
    ("POST", f"/v1/items/{ITEM}/reply", {"text": WORDS}, "post.items.reply", {"item": ITEM}),
    ("POST", f"/v1/items/{CHAT}/read", {"read": True, "reason": "read", "hold_ms": 0}, "post.items.read", {"item": CHAT}),
    ("POST", "/v1/items/read", {"ids": [ITEM], "hold_ms": 0}, "post.items.read", {}),
    ("POST", f"/v1/items/{ITEM}/more", {"note": WORDS}, "post.items.more", {"item": ITEM}),
    ("POST", "/v1/chats/chat:9a9a9a9a-1794000009/messages", {"text": WORDS}, "post.chats.messages",
     {"chat": "chat:9a9a9a9a-1794000009"}),
    ("POST", f"/v1/chats/{CHAT}/done", {"note": WORDS}, "post.chats.done", {"chat": CHAT}),
    ("DELETE", f"/v1/holds/{HOLD}", None, "delete.holds", {"hold": HOLD}),
    ("POST", "/v1/decisions/nix-steward/D-7/undo", {"note": WORDS}, "post.decisions.undo", {}),
    ("POST", "/v1/settings/auto-approve", {"enabled": WORDS}, "post.settings.auto-approve", {}),
    ("PUT", "/v1/push/subscription", {"endpoint": WORDS}, "put.push.subscription", {}),
    ("POST", "/v1/nothing/of/the/kind", {"text": WORDS}, "post.unknown", {}),       # a call that no route takes
]
UNRECORDED = ("put.push.subscription", "post.unknown")              # refused by a handler that records none, or by none


@pytest.mark.parametrize("method, path, payload, op, named", FAMILIES)
def test_a_write_that_its_handler_refuses_has_one_trace_the_audits_record_or_else_the_line(tmp_path, caplog, method,
                                                                                         path, payload, op, named):
    ctx, device = served(tmp_path)
    before = audited(ctx)
    ((status, code),) = calls(ctx, (device, method, path, payload, {}))
    assert status >= 400 and code is not None
    recorded, lines = audited(ctx)[len(before):], refused(caplog)
    if op in UNRECORDED:
        assert recorded == [] and lines == [{"event": "api.write_refused", "op": op, "status": status, "code": code,
                                             "device": device, **named}]
    else:
        assert [said for _, said in recorded] == [code] and lines == []   # the audit has it: no line beside its record
    assert WORDS not in caplog.text and "Friday" not in caplog.text and "scratch" not in caplog.text


@pytest.mark.parametrize("method, path, payload, op, named", FAMILIES)
def test_a_write_refused_at_the_door_leaves_one_line_of_ids_and_codes_whatever_it_asks(tmp_path, caplog, method, path,
                                                                                      payload, op, named):
    ctx, device = served(tmp_path)
    before = audited(ctx)
    ((status, code),) = calls(ctx, (device, method, path, payload, {"scalar": 7}))   # signed by a key that is not its own
    assert (status, code) == (401, "signature_invalid") and audited(ctx) == before
    assert refused(caplog) == [{"event": "api.write_refused", "op": op, "status": 401, "code": "signature_invalid",
                                "claimed": device, **named}]
    assert WORDS not in caplog.text and "Friday" not in caplog.text and "scratch" not in caplog.text


def test_each_refusal_of_the_door_names_the_device_that_its_key_claims_and_proves_none(tmp_path, caplog):
    ctx, device = served(tmp_path)
    path, payload = f"/v1/items/{ITEM}/answer", {"answer": WORDS}

    async def go():
        async with client_for(build_app(ctx)) as client:
            await send(client, device, "POST", path, payload, nonce="n" * 22)                 # past the door
            again = await send(client, device, "POST", path, payload, nonce="n" * 22)        # the same nonce
            forged = await send(client, device, "POST", path, payload, scalar=7)             # another key's hand
            late = await send(client, device, "POST", path, payload, created=NOW - 86400)
            bare = await client.post(path, data=json.dumps(payload))                          # no signature at all
            return [(await one.json())["error"]["code"] for one in (again, forged, late, bare)]
    codes = run(go())
    lines = refused(caplog)
    assert [line["code"] for line in lines] == codes and codes[:2] == ["nonce_replayed", "signature_invalid"]
    assert len(set(codes)) == 4
    for line in lines[:3]:                                           # refused before its signature proved anything
        assert "device" not in line and line["claimed"] == device and line["item"] == ITEM
    assert "device" not in lines[3] and "claimed" not in lines[3] and lines[3]["item"] == ITEM   # no key id to claim by
    assert WORDS not in caplog.text


def test_a_write_that_the_addresss_rate_refuses_before_anything_is_read_of_it_leaves_its_line(tmp_path, caplog):
    # The caps' own refusal, before the signature is so much as looked at: the one that a man answering fast on a
    # page that also reads may meet, and that left no hold, no answer and no record
    ctx, device = served(tmp_path)
    ctx.addresses = AddressLimiter(per_minute=60, burst=2)
    answer = (device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, {})
    before = audited(ctx)
    got = calls(ctx, answer, (device, "GET", f"/v1/items/{ITEM}", None, {}), answer, answer)
    assert got[2:] == [(429, "rate_limited"), (429, "rate_limited")] and got[0][0] != 429
    assert len(audited(ctx)) == len(before) + 1                      # the first, which its handler refused; no other
    assert refused(caplog) == [{"event": "api.write_refused", "op": "post.items.answer", "status": 429,
                                "code": "rate_limited", "claimed": device, "item": ITEM}]   # one line for the two
    assert WORDS not in caplog.text


def test_a_key_id_or_a_paths_id_out_of_its_form_is_written_by_its_hash_and_never_as_it_stands(tmp_path, caplog):
    ctx, device = served(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as client:
            await send(client, device, "POST", "/v1/items/Friday%20release/answer", {}, scalar=7)
            for keyid, item in (("Friday-release.sig", ITEM), ("pair:" + "A" * 87, NOTICE), (device + ".sig.sig", CHAT)):
                await signed(client, "POST", f"/v1/items/{item}/answer", body=b"{}", keyid=keyid, scalar=1, created=NOW)
    run(go())
    worded, keyed, pairing, longer = refused(caplog)
    assert set(worded["item"]) == {"len", "sha256"} and "Friday" not in caplog.text
    assert "claimed" not in keyed and "claimed" not in pairing       # no device's key id: nothing is claimed by it
    assert "claimed" not in longer and "A" * 87 not in caplog.text   # nor by one that only begins as a device's


def test_a_pairing_that_its_handler_refuses_keeps_its_one_line_and_one_refused_at_the_door_has_this_one(tmp_path, caplog):
    # A `pair:` key vouches for no one: its handler's refusal is logged once, as `pair.refused` with its code alone
    # (`tests.test_app`), and no second line stands beside that. One refused before its handler had none till now.
    from tests.test_web_pairing import web_body
    ctx, device = served(tmp_path)
    key = b64url(point_of(7))
    body = json.dumps(web_body("A" * 22, key)).encode()

    async def go():
        async with client_for(build_app(ctx)) as client:
            await signed(client, "POST", "/v1/pair", body=body, keyid="pair:" + key, scalar=7, created=NOW, bare=True)
            await client.post("/v1/pair", data=body)
    run(go())
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    lines = [line for line in lines if line["event"] != "proxy.no_forwarded_address"]   # the test's client is no proxy
    assert [{name: value for name, value in line.items() if name != "at"} for line in lines] == [
        {"event": "pair.refused", "code": "pair_code_invalid"},
        {"event": "api.write_refused", "op": "post.pair", "status": 401, "code": "signature_missing"}]
    assert key not in caplog.text and "A" * 22 not in caplog.text


# What leaves no line.

def test_an_accepted_write_and_a_refused_read_leave_no_line(tmp_path, caplog):
    ctx, device = served(tmp_path)
    got = calls(ctx, (device, "POST", f"/v1/items/{NOTICE}/read", {"read": True, "reason": "read", "hold_ms": 0}, {}),
                (device, "POST", "/v1/presence", {"foreground": True, "touched_at": None}, {}),
                (device, "GET", "/v1/items/qna:00000000dead", None, {}),
                (device, "GET", "/v1/nothing", None, {}),
                (device, "GET", f"/v1/items/{ITEM}", None, {"scalar": 7}))
    assert [status for status, _ in got] == [202, 204, got[2][0], 404, 401] and got[2][0] >= 400
    assert refused(caplog) == []


# A client that loops.

def test_the_same_refusal_is_one_line_a_minute_with_the_count_of_those_between(tmp_path, caplog):
    ctx, device = served(tmp_path)
    other = enrol(ctx, sig=3)
    answer, reply = f"/v1/items/{ITEM}/answer", f"/v1/items/{ITEM}/reply"

    async def go():
        async with client_for(build_app(ctx)) as client:
            forged = lambda who, path, **more: send(client, who, "POST", path, {"x": WORDS}, scalar=7, **more)
            for _ in range(3):
                await forged(device, answer)
            await forged(device, reply)                              # another call
            await forged(other, answer)                              # another device's key id
            await forged(device, f"/v1/items/{NOTICE}/answer")       # another item
            await send(client, device, "POST", answer, {"x": WORDS}, created=NOW - 86400)   # another code
            ctx.clock.t += api.REFUSED_LOG_EVERY_S - 1
            await forged(device, answer, created=int(ctx.clock.t))
            ctx.clock.t += 1
            await forged(device, answer, created=int(ctx.clock.t))
            await forged(device, answer, created=int(ctx.clock.t))
            ctx.clock.t += api.REFUSED_LOG_EVERY_S
            await forged(device, answer, created=int(ctx.clock.t))
    run(go())
    lines = refused(caplog)
    assert [(line["op"], line["claimed"], line.get("item"), line["code"] == "signature_invalid", line.get("repeats"))
            for line in lines] == [
        ("post.items.answer", device, ITEM, True, None),             # the first, and two more with no line
        ("post.items.reply", device, ITEM, True, None), ("post.items.answer", other, ITEM, True, None),
        ("post.items.answer", device, NOTICE, True, None), ("post.items.answer", device, ITEM, False, None),
        ("post.items.answer", device, ITEM, True, 3),                # a minute on: one line, and how many it stands for
        ("post.items.answer", device, ITEM, True, 1)]                # and a minute after that: the one since
    assert api.REFUSED_LOG_EVERY_S == 60.0


def test_a_device_that_proved_itself_has_its_own_minute_whatever_address_it_came_from(tmp_path, caplog):
    ctx, device = served(tmp_path)
    other = enrol(ctx, sig=3)

    async def go():
        async with client_for(build_app(ctx)) as client:
            for who, scalar in ((device, 1), (other, 3), (device, 1)):
                await signed(client, "POST", "/v1/nothing", body=b"{}", keyid=who + ".sig", scalar=scalar, created=NOW)
    run(go())
    assert [(line["op"], line["device"]) for line in refused(caplog)] == [("post.unknown", device), ("post.unknown", other)]


def test_the_kinds_kept_for_the_minute_are_bounded(tmp_path, caplog, monkeypatch):
    monkeypatch.setattr(api, "REFUSED_KINDS_MOST", 2)
    ctx, device = served(tmp_path)
    made = [(device, "POST", f"/v1/items/{ITEM}/{call}", {"x": WORDS}, {"scalar": 7})
            for call in ("answer", "reply", "more", "drop")]
    calls(ctx, *made, made[0])
    assert [line["op"] for line in refused(caplog)] == ["post.items.answer", "post.items.reply", "post.items.more",
                                                       "post.items.drop", "post.items.answer"]
    # Past the bound the kinds older than a minute go first, and one of this minute keeps its count
    ctx, device = served(tmp_path / "aged")
    caplog.clear()

    async def go():
        async with client_for(build_app(ctx)) as client:
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"x": WORDS}, scalar=7)
            ctx.clock.t += api.REFUSED_LOG_EVERY_S
            for call in ("reply", "more", "reply"):
                await send(client, device, "POST", f"/v1/items/{ITEM}/{call}", {"x": WORDS}, scalar=7,
                           created=int(ctx.clock.t))
    run(go())
    assert [line["op"] for line in refused(caplog)] == ["post.items.answer", "post.items.reply", "post.items.more"]
