"""The model's reading of a chat's newest agent turn (the contracts' C1.8, rule 11, "The model's reading"; the
coordinator's rulings 1 to 3 on John's J82): off unless gateway.toml says so, never in development, never for a
Positron item, one verdict for a turn, and neither the key nor a turn's text in any log line or exception.

No test here reaches a network: the client is pointed at a server on the loopback that the test itself starts, and
the key is read from a file of the test's own."""
import asyncio
import functools
import json
import logging
import os
import time

import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer

from agent_inbox import asksmodel
from agent_inbox.asksmodel import (ASKS_AT_MOST, AUTH_ENTRY, CAP, ENDPOINT, MODEL, TIMEOUT_S, VERDICTS, AsksReader,
                                   NoReading, Reading, api_key, asks_probability, digest_of, keep_verdict,
                                   kept_verdict, request_body)
from agent_inbox.config import KEYS, load_config
from agent_inbox.store import meta_get, meta_set
from tests.helpers import make_ctx, run

CANARY_KEY = "sk-or-v1-CANARYKEYcanarykey0123456789abcdef"
CANARY_TEXT = "CANARY-TURN the migration is done; shall I drop the old table for the ledger?"
T0 = 1794090010.0


def auth_file(tmp_path, entry=None, *, mode=0o600, name=AUTH_ENTRY):
    """A Pi auth file of the test's own, holding `entry` under `name`: by default an OAuth login, not expired."""
    entry = {"type": "oauth", "access": CANARY_KEY, "expires": (time.time() + 3600) * 1000} if entry is None else entry
    path = tmp_path / "auth.json"
    path.write_text(json.dumps({"anthropic": {"type": "api_key", "key": "another-login-0123456789"}, name: entry}))
    path.chmod(mode)
    return path


def answer(asks):
    """The decisions endpoint's answer whose probability that the turn asks is `asks`."""
    return {"answers": {"asks": {"type": "score", "probabilities": {"0": 1 - asks, "1": asks}}}, "model": "jev"}


# The key in gateway.toml.

def test_the_model_is_off_unless_gateway_toml_says_jev_and_development_never_has_it(tmp_path):
    assert "asks_model" in KEYS
    base = 'lan = "127.0.0.1"\nwg = "10.6.0.1"\n'
    (tmp_path / "gateway.toml").write_text(base)
    assert (load_config("prod", state_dir=tmp_path).asks_model, load_config("dev", state_dir=tmp_path).asks_model) == (
        "off", "off")
    (tmp_path / "gateway.toml").write_text(base + 'asks_model = "jev"\n')
    assert load_config("prod", state_dir=tmp_path).asks_model == "jev"
    assert load_config("dev", state_dir=tmp_path).asks_model == "off"   # whatever its file says
    (tmp_path / "gateway.toml").write_text(base + 'asks_model = "off"\n')
    assert load_config("prod", state_dir=tmp_path).asks_model == "off"


@pytest.mark.parametrize("value", ['"on"', '"Jev"', "true", "1", '""'])
def test_any_other_value_of_the_key_is_refused_in_both_environments(tmp_path, value):
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "10.6.0.1"\nasks_model = {value}\n')
    for env in ("prod", "dev"):
        with pytest.raises(ValueError) as refused:
            load_config(env, state_dir=tmp_path)
        assert str(refused.value) == 'gateway.toml: asks_model must be "off" or "jev"'


def test_the_readme_lists_the_key():
    from pathlib import Path
    table = (Path(__file__).parents[1] / "README.md").read_text()
    assert "| `asks_model` | `\"off\"` |" in table


# The key of the request (ruling 2).

def test_the_key_is_the_openrouter_j_entry_of_a_file_like_pis(tmp_path):
    assert api_key(auth_file(tmp_path)) == CANARY_KEY
    assert api_key(auth_file(tmp_path, {"type": "api_key", "key": f"  {CANARY_KEY}\n"})) == CANARY_KEY
    assert AUTH_ENTRY == "openrouter-j" and asksmodel.AUTH_FILE.parts[-4:] == (".config", "pi", "agent", "auth.json")


@pytest.mark.parametrize("make,kind", [
    (lambda p: p / "none.json", "no-auth-file"),
    (lambda p: auth_file(p, mode=0o644), "auth-file-mode"),
    (lambda p: auth_file(p, mode=0o660), "auth-file-mode"),
    (lambda p: auth_file(p, name="openrouter"), "no-openrouter-login"),         # the director's own entry is not it
    (lambda p: auth_file(p, {"type": "oauth", "access": CANARY_KEY, "expires": 1000}), "openrouter-login-expired"),
    (lambda p: auth_file(p, {"type": "session", "access": CANARY_KEY}), "openrouter-login-type"),
    (lambda p: auth_file(p, {"type": "oauth", "access": "short"}), "openrouter-key-malformed"),
    (lambda p: auth_file(p, {"type": "oauth", "access": CANARY_KEY + "\r\nX-Injected: 1"}), "openrouter-key-malformed"),
    (lambda p: auth_file(p, {"type": "oauth", "access": 7}), "openrouter-key-malformed"),
])
def test_a_key_that_cannot_be_read_names_its_kind_and_nothing_of_the_file(tmp_path, make, kind):
    with pytest.raises(NoReading) as failed:
        api_key(make(tmp_path))
    assert failed.value.args == (kind,) and CANARY_KEY not in repr(failed.value)
    assert failed.value.__cause__ is None and (failed.value.__context__ is None or failed.value.__suppress_context__)


def test_a_symbolic_link_a_directory_and_a_file_that_is_no_json_are_refused(tmp_path):
    real = auth_file(tmp_path)
    link = tmp_path / "link.json"
    link.symlink_to(real)
    (tmp_path / "dir.json").mkdir()
    bad = tmp_path / "bad.json"
    bad.write_text("{" + CANARY_KEY)
    bad.chmod(0o600)
    kinds = []
    for path in (link, tmp_path / "dir.json", bad):
        with pytest.raises(NoReading) as failed:
            api_key(path)
        kinds.append(failed.value.args[0])
    assert kinds == ["auth-file-unreadable", "auth-file-mode", "auth-file-unparseable"]


def test_a_fifo_in_the_files_place_fails_at_once(tmp_path):
    fifo = tmp_path / "auth.json"
    os.mkfifo(fifo, 0o600)
    with pytest.raises(NoReading) as failed:
        api_key(fifo)
    assert failed.value.args == ("auth-file-mode",)


# The request and the answer, as the director's reader makes and reads them.

def test_the_request_is_the_turn_the_one_score_question_and_the_models_name(tmp_path):
    body = json.loads(request_body(CANARY_TEXT))
    assert set(body) == {"state", "questions", "model"} and body["state"] == {"turn": CANARY_TEXT}
    assert body["model"] == MODEL == "~typesafe/jev-latest" and ENDPOINT == "https://openrouter.ai/api/alpha/decisions"
    assert list(body["questions"]) == ["asks"] and body["questions"]["asks"]["type"] == "score"
    assert len(body["questions"]["asks"]["criteria"]) == 2 and (ASKS_AT_MOST, TIMEOUT_S, CAP) == (0.10, 4.0, 8000)
    assert json.loads(request_body("x" * CAP))["state"]["turn"] == "x" * CAP
    with pytest.raises(NoReading) as failed:
        request_body("x" * (CAP + 1))
    assert failed.value.args == ("over-cap",)


@pytest.mark.parametrize("payload", [
    b"not json", b"[]", b'{"answers": {}}', json.dumps({"answers": {"asks": {"type": "pick", "probabilities": {}}}}),
    json.dumps({"answers": {"asks": {"type": "score", "probabilities": {"0": 0.5}}}}),
    json.dumps({"answers": {"asks": {"type": "score", "probabilities": {"0": 0.5, "1": 0.5, "2": 0.0}}}}),
    json.dumps({"answers": {"asks": {"type": "score", "probabilities": {"0": 0.9, "1": 0.9}}}}),
    json.dumps({"answers": {"asks": {"type": "score", "probabilities": {"0": True, "1": False}}}}),
    json.dumps({"answers": {"asks": {"type": "score", "probabilities": {"0": 1.5, "1": -0.5}}}}),
    '{"answers": {"asks": {"type": "score", "probabilities": {"0": NaN, "1": 1}}}}',
])
def test_an_answer_out_of_its_form_is_no_reading(payload):
    with pytest.raises(NoReading) as failed:
        asks_probability(payload if isinstance(payload, bytes) else payload.encode())
    assert failed.value.args == ("response-unparseable",)


def test_the_probability_of_asking_is_the_criterion_keyed_one():
    assert asks_probability(json.dumps(answer(0.25)).encode()) == 0.25
    assert asks_probability(json.dumps(answer(0.0)).encode()) == 0.0


# The call itself, against a server on the loopback: neither the key nor the turn's text is in any log record or
# exception, whatever the server does.

def served(handler):
    """A decisions endpoint on the loopback that answers each POST by `handler`, the requests it took, and the
    reading of `turn` through it."""
    seen = []

    async def decisions(request):
        seen.append({"auth": request.headers.get("Authorization"), "agent": request.headers.get("User-Agent"),
                     "body": await request.read(), "headers": dict(request.headers)})
        return await handler(request)

    async def reading(turn, *, auth_file, timeout_s=TIMEOUT_S):
        app = web.Application()
        app.router.add_post("/api/alpha/decisions", decisions)
        async with TestServer(app) as server:
            return await asksmodel.read(turn, auth_file=auth_file, timeout_s=timeout_s,
                                        endpoint=str(server.make_url("/api/alpha/decisions")))
    return seen, reading


async def _slow(request):
    await asyncio.sleep(5)
    return web.json_response(answer(0.9))


CASES = [
    ("asks", lambda request: _json(answer(0.11)), Reading(True, None, 0.11)),
    ("nothing", lambda request: _json(answer(0.10)), Reading(False, None, 0.10)),
    ("401", lambda request: _json({"error": {"message": "No auth credentials found"}}, 401), Reading(None, "http-401")),
    ("500", lambda request: _json({"error": "upstream"}, 500), Reading(None, "http-500")),
    ("redirect", lambda request: _redirect(), Reading(None, "http-302")),
    ("bad json", lambda request: _text("<html>busy</html>"), Reading(None, "response-unparseable")),
    ("too large", lambda request: _text("x" * (asksmodel.MAX_RESPONSE + 1)), Reading(None, "response-too-large")),
    ("timeout", _slow, Reading(None, "timeout")),
]


async def _json(body, status=200):
    return web.json_response(body, status=status)


async def _text(body):
    return web.Response(text=body, content_type="application/json")


async def _redirect():
    return web.Response(status=302, headers={"Location": "http://127.0.0.1:1/elsewhere"})


@pytest.mark.parametrize("name,handler,expected", CASES, ids=[case[0] for case in CASES])
def test_the_call_gives_a_reading_or_names_its_failure_and_leaks_neither_the_key_nor_the_turn(tmp_path, caplog, name,
                                                                                            handler, expected):
    caplog.set_level(logging.DEBUG)
    seen, reading = served(handler)
    got = run(reading(CANARY_TEXT, auth_file=auth_file(tmp_path), timeout_s=0.3 if name == "timeout" else TIMEOUT_S))
    assert got == expected
    (request,) = seen
    assert request["auth"] == "Bearer " + CANARY_KEY and request["agent"] == "agent-inbox-asks/1"
    assert json.loads(request["body"]) == json.loads(request_body(CANARY_TEXT))
    assert CANARY_KEY not in request["body"].decode()
    assert [name for name, value in request["headers"].items() if CANARY_KEY in value] == ["Authorization"]
    for record in caplog.records:   # whatever logger wrote it, the gateway's or the client's own
        said = " ".join(map(str, (record.getMessage(), record.args, record.exc_info, record.exc_text)))
        assert CANARY_KEY not in said and "CANARY" not in said
    assert CANARY_KEY not in repr(got) and "CANARY" not in repr(got)


def test_a_turn_over_the_cap_and_a_missing_key_make_no_call(tmp_path):
    seen, reading = served(lambda request: _json(answer(0.9)))
    assert run(reading("x" * (CAP + 1), auth_file=auth_file(tmp_path))) == Reading(None, "over-cap")
    assert run(reading(CANARY_TEXT, auth_file=tmp_path / "none.json")) == Reading(None, "no-auth-file")
    assert seen == []


def test_a_failure_inside_the_reader_is_named_by_its_class_and_never_by_its_text(tmp_path, monkeypatch):
    async def broken(endpoint, body, key, timeout_s):
        raise RuntimeError(f"{key} {body!r}")
    monkeypatch.setattr(asksmodel, "post", broken)
    got = run(asksmodel.read(CANARY_TEXT, auth_file=auth_file(tmp_path)))
    assert got == Reading(None, "internal-runtimeerror") and "CANARY" not in repr(got)


# The reader: one verdict for a turn, kept in the store.

class Model:
    """A stand-in for `asksmodel.read` that answers each turn by `said`, a Reading or a function of the turn, and
    counts its calls."""

    def __init__(self, said):
        self.said, self.turns = said, []

    async def __call__(self, turn, *, auth_file):
        self.turns.append(turn)
        await asyncio.sleep(0)
        return self.said(turn) if callable(self.said) else self.said


def test_a_turn_is_read_once_and_its_verdict_is_kept_across_a_restart(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    ctx = make_ctx(tmp_path)
    model = Model(Reading(False, None, 0.02))
    reader = AsksReader(ctx, auth_file=tmp_path / "none.json", reading=model)

    async def go():
        assert reader.verdict(CANARY_TEXT, True) is None      # asked for, and not waited for
        assert reader.verdict(CANARY_TEXT, True) is None and model.turns == []
        await reader.drain()
        assert reader.verdict(CANARY_TEXT, True) is False     # the model's, over the fixed rule's
        await reader.drain()
    run(go())
    assert model.turns == [CANARY_TEXT]
    again = Model(Reading(True, None, 0.9))                   # a new process, whose model would say otherwise
    assert AsksReader(ctx, reading=again).verdict(CANARY_TEXT, False) is False and again.turns == []
    kept = json.loads(meta_get(ctx.db, VERDICTS))
    assert kept == {digest_of(CANARY_TEXT): [0, ctx.clock.now(), "model"]}
    assert "CANARY" not in meta_get(ctx.db, VERDICTS)
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert [(line["event"], line["turn"], line["by"], line["asks"], line["failure"]) for line in lines] == [
        ("asks.read", digest_of(CANARY_TEXT), "model", False, None)]
    assert all("CANARY" not in record.getMessage() for record in caplog.records)


@pytest.mark.parametrize("fixed", [True, False])
def test_a_turn_with_no_usable_answer_takes_the_fixed_rules_verdict_and_keeps_it(tmp_path, fixed):
    ctx = make_ctx(tmp_path)
    model = Model(Reading(None, "http-500"))
    reader = AsksReader(ctx, reading=model)

    async def go():
        assert reader.verdict("The index is rebuilt.", fixed) is None
        await reader.drain()
    run(go())
    assert reader.verdict("The index is rebuilt.", not fixed) is fixed and model.turns == ["The index is rebuilt."]
    assert json.loads(meta_get(ctx.db, VERDICTS))[digest_of("The index is rebuilt.")][2] == "rule"


def test_the_first_verdict_of_a_turn_stands_and_old_ones_are_dropped_with_a_write(tmp_path):
    ctx = make_ctx(tmp_path)
    keep_verdict(ctx.db, "a" * 64, True, "model", T0)
    keep_verdict(ctx.db, "a" * 64, False, "rule", T0 + 5)
    assert kept_verdict(ctx.db, "a" * 64) is True and kept_verdict(ctx.db, "b" * 64) is None
    keep_verdict(ctx.db, "b" * 64, False, "model", T0 + 31 * 86400)
    assert (kept_verdict(ctx.db, "a" * 64), kept_verdict(ctx.db, "b" * 64)) == (None, False)
    meta_set(ctx.db, VERDICTS, "not json")
    assert kept_verdict(ctx.db, "b" * 64) is None                 # read as holding none, and written over
    keep_verdict(ctx.db, "b" * 64, True, "model", T0)
    assert kept_verdict(ctx.db, "b" * 64) is True


def test_a_reading_cut_off_by_a_stop_is_made_again_and_the_reader_closes_cleanly(tmp_path):
    ctx = make_ctx(tmp_path)
    started = []

    async def hangs(turn, *, auth_file):
        started.append(turn)
        await asyncio.sleep(3600)

    reader = AsksReader(ctx, reading=hangs)

    async def stopped():
        assert reader.verdict(CANARY_TEXT, True) is None
        await asyncio.sleep(0.01)
        await reader.aclose()
    run(stopped())
    assert started == [CANARY_TEXT] and kept_verdict(ctx.db, digest_of(CANARY_TEXT)) is None
    model = Model(Reading(True, None, 0.8))
    reader._read = model

    async def again():
        assert reader.verdict(CANARY_TEXT, False) is None
        await asyncio.sleep(0.01)
        assert reader.verdict(CANARY_TEXT, False) is True
        await reader.aclose()
    run(again())
    assert model.turns == [CANARY_TEXT]


def test_the_real_reading_is_what_a_reader_makes_by_default(tmp_path):
    seen, reading = served(lambda request: _json(answer(0.03)))
    ctx = make_ctx(tmp_path)
    reader = AsksReader(ctx, auth_file=auth_file(tmp_path), reading=functools.partial(reading))

    async def go():
        assert reader.verdict(CANARY_TEXT, True) is None
        await reader.drain()
    run(go())
    assert reader.verdict(CANARY_TEXT, True) is False and len(seen) == 1
    assert AsksReader(ctx)._read is asksmodel.read


# The whole path, from an item to the wire (rulings 1 and 2): a Positron item makes no call, and a call carries the
# turn's text and nothing that names its session.

def test_a_positron_item_makes_no_call_and_a_personal_ones_call_names_neither_title_host_nor_session(tmp_path):
    import dataclasses

    from agent_inbox.clock import ts
    from agent_inbox.currency import asks
    from agent_inbox.model import blank_message
    from agent_inbox.store import put_item, put_message
    from tests.helpers import session_item

    seen, reading = served(lambda request: _json(answer(0.02)))
    ctx = make_ctx(tmp_path)
    ctx.cfg = dataclasses.replace(ctx.cfg, asks_model="jev")
    ctx.asks = AsksReader(ctx, auth_file=auth_file(tmp_path), reading=reading)
    session, title, host = "c3d4e5f6-1794010000", "ledger-migration-worker", "andoria-08"

    def chat(positron):
        item = session_item(ctx, f"chat:{session}", "chat", "discussion", session, ts(T0), stream="rest")
        item.update(ask="shall I drop the old table for the ledger?", positron=positron)
        item["asker"].update(title=title, host=host)
        item["chat"] = {"session_id": session, "route": "discussion", "binding": "9a8b7c6d5e4f3a2b1c0d9e8f",
                        "turn": "john", "parked": False, "live_line": None, "quick_replies": [],
                        "last_agent_at": ts(T0)}
        stored = put_item(ctx.db, item, T0, ctx.tag_key)
        message = blank_message(stored["id"], None, "agent", ts(T0))
        message.update(text=CANARY_TEXT, ask=stored["ask"])
        put_message(ctx.db, message, T0, "disc:9a8b7c6d5e4f3a2b1c0d9e8f", positron)
        return stored

    listed = {session: object()}                             # the catalog lists the session now

    async def go():
        assert asks(ctx, chat(True), sessions=listed) is True    # Positron's: the fixed rule, at once
        assert asks(ctx, chat(False), sessions={}) is True       # personal as stored, but listed no more: likewise
        await ctx.asks.drain()
        assert seen == []
        assert asks(ctx, chat(False), sessions=listed) is None   # personal and listed: asked for, not waited for
        await ctx.asks.drain()
        assert asks(ctx, chat(False), sessions=listed) is False  # the model's verdict, though the turn ends in "?"
    run(go())
    (request,) = seen
    sent = request["body"].decode()
    assert json.loads(sent)["state"] == {"turn": CANARY_TEXT}
    for word in (session, title, host, "hera", "chat:", "9a8b7c6d5e4f3a2b1c0d9e8f", "John"):
        assert word not in sent
