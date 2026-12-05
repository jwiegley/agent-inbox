"""Every write that the API refuses leaves one line in the gateway's log (John's report of 2026-12-05: an option
chosen in the Inbox "never actually happened in the session", and nothing told a press that never left the page
from a write refused at the door, since the gateway wrote no line for a write that it refused). The line is
`api.write_refused` with the call as a code, the HTTP status, the refusal's code, the device where its signature
proved it, the device that the key id claims where it did not, and the id of what the call's path names: ids and
codes only, never a body, a label or a word of the item. An accepted write leaves none, since the audit has it."""
import json
import logging

import pytest

from agent_inbox.api import app as api
from agent_inbox.api.app import build_app
from agent_inbox.model import blank_item
from agent_inbox.store import put_item
from tests.helpers import client_for, enrol, make_ctx, run, signed

NOW = 1794090010
ITEM, NOTICE, CHAT = "qna:000000000001", "page:" + "4" * 32, "chat:0a1b2c3d-1794000000"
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


def send(client, device, method, path, payload=None, created=NOW, **more):
    body = b"" if payload is None else json.dumps(payload).encode()
    return signed(client, method, path, body=body, keyid=device + ".sig", scalar=1, created=created, **more)


def refused(caplog):
    """The lines that the refusals left, each without its time."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{name: value for name, value in line.items() if name != "at"}
            for line in lines if line["event"] == "api.write_refused"]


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


# Each family of refusal, once.

@pytest.mark.parametrize("method, path, payload, op, named", [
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
    ("DELETE", "/v1/holds/0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b", None, "delete.holds",
     {"hold": "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b"}),
    ("POST", "/v1/decisions/nix-steward/D-7/undo", {"note": WORDS}, "post.decisions.undo", {}),
    ("POST", "/v1/settings/auto-approve", {"enabled": WORDS}, "post.settings.auto-approve", {}),
    ("PUT", "/v1/push/subscription", {"endpoint": WORDS}, "put.push.subscription", {}),
    ("POST", "/v1/nothing/of/the/kind", {"text": WORDS}, "post.unknown", {}),       # a call that no route takes
])
def test_a_write_that_a_handler_refuses_leaves_one_line_of_ids_and_codes(tmp_path, caplog, method, path, payload, op,
                                                                        named):
    ctx, device = served(tmp_path)
    ((status, code),) = calls(ctx, (device, method, path, payload, {}))
    assert status >= 400 and code is not None
    assert refused(caplog) == [{"event": "api.write_refused", "op": op, "status": status, "code": code,
                                "device": device, **named}]
    assert WORDS not in caplog.text and "Friday" not in caplog.text and "scratch" not in caplog.text


def test_a_write_refused_at_the_door_names_the_device_that_its_key_claims_and_no_other(tmp_path, caplog):
    ctx, device = served(tmp_path)
    path, payload = f"/v1/items/{ITEM}/answer", {"answer": WORDS}

    async def go():
        async with client_for(build_app(ctx)) as client:
            first = await send(client, device, "POST", path, payload, nonce="n" * 22)
            again = await send(client, device, "POST", path, payload, nonce="n" * 22)        # the same nonce
            forged = await signed(client, "POST", path, body=json.dumps(payload).encode(), keyid=device + ".sig",
                                  scalar=7, created=NOW)                                       # another key's hand
            late = await send(client, device, "POST", path, payload, created=NOW - 86400)
            bare = await client.post(path, data=json.dumps(payload))                          # no signature at all
            return [(await one.json())["error"]["code"] for one in (first, again, forged, late, bare)]
    codes = run(go())
    lines = refused(caplog)
    assert [line["code"] for line in lines] == codes and codes[1:4] == ["nonce_replayed", "signature_invalid",
                                                                        codes[3]]
    assert "device" in lines[0] and lines[0]["device"] == device     # its signature proved it, and a handler refused
    for line in lines[1:4]:                                          # refused before its signature proved anything
        assert "device" not in line and line["claimed"] == device and line["item"] == ITEM
    assert "device" not in lines[4] and "claimed" not in lines[4]    # no key id to claim by
    assert WORDS not in caplog.text


def test_a_key_id_or_a_paths_id_out_of_its_form_is_written_by_its_hash_and_never_as_it_stands(tmp_path, caplog):
    ctx, device = served(tmp_path)

    async def go():
        async with client_for(build_app(ctx)) as client:
            await signed(client, "POST", "/v1/items/Friday%20release/answer", body=b"{}", keyid=device + ".sig", scalar=1,
                         created=NOW)
            await signed(client, "POST", f"/v1/items/{ITEM}/answer", body=b"{}", keyid="Friday-release.sig", scalar=1,
                         created=NOW)
            await signed(client, "POST", f"/v1/items/{NOTICE}/answer", body=b"{}", keyid="pair:" + "A" * 87, scalar=1,
                         created=NOW)
            await signed(client, "POST", f"/v1/items/{CHAT}/answer", body=b"{}", keyid=device + ".sig.sig", scalar=1,
                         created=NOW)
    run(go())
    worded, keyed, pairing, longer = refused(caplog)
    assert set(worded["item"]) == {"len", "sha256"} and "Friday" not in caplog.text
    assert "claimed" not in keyed and "claimed" not in pairing       # no device's key id: nothing is claimed by it
    assert "claimed" not in longer and "A" * 87 not in caplog.text   # nor by one that only begins as a device's


def test_two_devices_refused_alike_at_the_door_from_one_address_have_each_their_line(tmp_path, caplog):
    ctx, device = served(tmp_path)
    other = enrol(ctx, sig=3, roster=4)

    async def go():
        async with client_for(build_app(ctx)) as client:
            for claimed in (device, other, device):                  # each signed by a key that is not its own
                await signed(client, "POST", f"/v1/items/{ITEM}/answer", body=b"{}", keyid=claimed + ".sig", scalar=7,
                             created=NOW)
    run(go())
    assert [(line["code"], line["claimed"]) for line in refused(caplog)] == [("signature_invalid", device),
                                                                             ("signature_invalid", other)]


# What leaves no line.

def test_an_accepted_write_and_a_refused_read_leave_no_line(tmp_path, caplog):
    ctx, device = served(tmp_path)
    got = calls(ctx, (device, "POST", f"/v1/items/{NOTICE}/read", {"read": True, "reason": "read", "hold_ms": 0}, {}),
                (device, "POST", "/v1/presence", {"foreground": True, "touched_at": None}, {}),
                (device, "GET", "/v1/items/qna:00000000dead", None, {}),
                (device, "GET", "/v1/nothing", None, {}))
    assert [status for status, _ in got[:2]] == [202, got[1][0]] and got[1][0] < 300
    assert got[2][0] >= 400 and got[3][0] == 404
    assert refused(caplog) == []


# A device that loops.

def test_the_same_refusal_of_one_device_is_one_line_a_minute_with_the_count_of_those_between(tmp_path, caplog):
    ctx, device = served(tmp_path)
    other = enrol(ctx, sig=3, roster=4)
    answer = (device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, {})
    calls(ctx, answer, answer, answer)
    assert len(refused(caplog)) == 1 and "repeats" not in refused(caplog)[0]

    async def go():
        async with client_for(build_app(ctx)) as client:
            for _ in range(3):
                await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS})
            await send(client, device, "POST", f"/v1/items/{ITEM}/reply", {"text": WORDS})     # another call
            await signed(client, "POST", f"/v1/items/{ITEM}/answer", body=b"{}", keyid=other + ".sig", scalar=3,
                         created=NOW)                                                         # another device
            await send(client, device, "POST", f"/v1/items/{NOTICE}/answer", {"answer": WORDS})   # another item
            ctx.clock.t += api.REFUSED_LOG_EVERY_S - 1
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, created=int(ctx.clock.t))
            ctx.clock.t += 1
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, created=int(ctx.clock.t))
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, created=int(ctx.clock.t))
            ctx.clock.t += api.REFUSED_LOG_EVERY_S
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"answer": WORDS}, created=int(ctx.clock.t))
    caplog.clear()
    run(go())
    lines = refused(caplog)
    assert [(line["op"], line.get("device"), line.get("item"), line.get("repeats")) for line in lines] == [
        ("post.items.answer", device, ITEM, None),                   # a new app's first, and two more with no line
        ("post.items.reply", device, ITEM, None), ("post.items.answer", other, ITEM, None),
        ("post.items.answer", device, NOTICE, None),
        ("post.items.answer", device, ITEM, 3),                      # a minute on: one line, and how many it stands for
        ("post.items.answer", device, ITEM, 1)]                      # and a minute after that: the one since
    assert api.REFUSED_LOG_EVERY_S == 60.0


def test_the_kinds_kept_for_the_minute_are_bounded(tmp_path, caplog, monkeypatch):
    monkeypatch.setattr(api, "REFUSED_KINDS_MOST", 2)
    ctx, device = served(tmp_path)
    made = [(device, "POST", f"/v1/items/{ITEM}/{call}", {"x": WORDS}, {}) for call in ("answer", "reply", "more", "drop")]
    calls(ctx, *made, made[0])
    assert [line["op"] for line in refused(caplog)] == ["post.items.answer", "post.items.reply", "post.items.more",
                                                       "post.items.drop", "post.items.answer"]
    # Past the bound the kinds older than a minute go first, and one of this minute keeps its count
    ctx, device = served(tmp_path / "aged")
    caplog.clear()

    async def go():
        async with client_for(build_app(ctx)) as client:
            await send(client, device, "POST", f"/v1/items/{ITEM}/answer", {"x": WORDS})
            ctx.clock.t += api.REFUSED_LOG_EVERY_S
            for call in ("reply", "more", "reply"):
                await send(client, device, "POST", f"/v1/items/{ITEM}/{call}", {"x": WORDS}, created=int(ctx.clock.t))
    run(go())
    assert [line["op"] for line in refused(caplog)] == ["post.items.answer", "post.items.reply", "post.items.more"]
