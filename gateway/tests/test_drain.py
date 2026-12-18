import asyncio
import os
import threading
from contextlib import closing
from types import SimpleNamespace

import pytest
from aiohttp import web

from agent_inbox.api.app import _write_admission
from agent_inbox.drain import Drain, DrainState, durable_pending
from agent_inbox.notify.notifier import Notifier
from agent_inbox.redelivery import Redelivery
from agent_inbox.store import meta_set, open_store, txn
from agent_inbox.vocab import GatewayError


def test_durable_counts_require_a_snapshot_and_include_queued_retry(tmp_path):
    with closing(open_store(tmp_path / "inbox.sqlite3", "dev")) as db:
        with pytest.raises(RuntimeError, match="read transaction"):
            durable_pending(db)
        with txn(db):
            assert not any(durable_pending(db).values())
            drain = Drain()
            drain.close()
            before = drain.evidence(db)
            meta_set(db, "answer_waits", '{"synthetic":{}}')
            after = drain.evidence(db)
            assert after == {**before, "durable_pending": {**before["durable_pending"], "retries": 1}}
            assert after["pid"] == os.getpid()
            assert after["admission_closed"] is True
            assert "idle" not in after  # no cutover verdict from these observations alone
            assert Drain().evidence(db)["instance"] != after["instance"]
            assert after["effects_started"] == 0

            async def finish_between_samples():
                await drain.carry(asyncio.sleep(0))

            asyncio.run(finish_between_samples())
            later = drain.evidence(db)
            assert later["pending"] == after["pending"] == 0
            assert later["admitted"] == after["admitted"] == 0
            assert later["effects_started"] == 1


def test_cancelled_approval_record_says_outcome_unknown(tmp_path):
    import json
    from agent_inbox.api.router import _record_cut_off
    from tests.helpers import make_ctx

    ctx = make_ctx(tmp_path)
    named = {"device_id": "device", "write_id": "write", "commit": "abc", "by": "device:device"}
    sig = {key: "test" for key in ("keyid", "signature", "signature_input", "content_digest")}
    _record_cut_off(ctx, sig, named)
    row = ctx.db.execute("SELECT body FROM audit WHERE op = 'router-approve'").fetchone()
    body = json.loads(row[0])
    assert body["verdict"] == "cut_off" and body["outcome"] == "unknown"
    assert body["write_id"] == "write" and body["commit"] == "abc"


def test_router_handler_records_cancelled_approval(tmp_path, monkeypatch):
    import json
    from agent_inbox.api import router
    from tests.helpers import make_ctx

    ctx = make_ctx(tmp_path)
    commit = "a" * 40
    sig = {key: "test" for key in ("keyid", "signature", "signature_input", "content_digest")}
    monkeypatch.setattr(router, "json_body", lambda request: {"write_id": "write", "commit": commit})
    monkeypatch.setattr(router, "named_write", lambda value: value)
    monkeypatch.setattr(router, "signed_write", lambda *_args: sig)

    async def cancelled(*_args, **_kwargs):
        raise asyncio.CancelledError

    monkeypatch.setattr(router, "approve_async", cancelled)
    handler = router.routes(ctx)[1].handler
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(handler({router.DEVICE: {"device_id": "device"}}))
    row = ctx.db.execute("SELECT body FROM audit WHERE op = 'router-approve'").fetchone()
    body = json.loads(row[0])
    assert (body["verdict"], body["outcome"], body["commit"]) == ("cut_off", "unknown", commit)


def test_unreadable_message_is_counted_as_pending(tmp_path):
    with closing(open_store(tmp_path / "inbox.sqlite3", "dev")) as db, txn(db):
        db.execute("INSERT INTO messages VALUES (?, ?, ?, ?, ?, ?, ?)",
                   ("chat", "message", "source", 1, 0, "2026-01-01", "{bad"))
        assert durable_pending(db)["messages"] == 1


def test_closed_admission_prevents_a_new_redelivery_pass():
    drain = Drain()
    drain.close()
    # A closed pass must not read the store, advance startup state, or start a send.
    retry = Redelivery(SimpleNamespace(drain=drain))
    assert asyncio.run(retry.tick()) == []
    assert drain.state() == DrainState(True, 0, 0, 0)


def test_maintenance_does_not_start_notification_delivery(monkeypatch):
    drain = Drain()
    drain.close()

    async def exercise():
        stop = asyncio.Event()
        called = []

        async def next_wait(_seconds):
            stop.set()

        async def step(_notifier):
            called.append(True)

        monkeypatch.setattr(Notifier, "step", step)
        notifier = Notifier.__new__(Notifier)
        notifier.ctx = SimpleNamespace(drain=drain, bus=SimpleNamespace(wait=next_wait))
        await asyncio.wait_for(notifier.run(stop), 5)
        assert called == []
        assert drain.state().accounted_idle

    asyncio.run(exercise())


def test_marker_blocks_admission_across_process_instances(tmp_path):
    marker = tmp_path / "MAINTENANCE-DRAIN"
    old = Drain(marker)
    effect = old.admit()
    assert effect is not None
    marker.touch()
    assert old.admit() is None
    assert not old.state().accounted_idle
    replacement = Drain(marker)
    assert replacement.admit() is None
    marker.unlink()
    assert replacement.admit() is not None
    effect.finish(known=True)


def test_closed_admission_waits_for_delegated_work():
    drain = Drain()
    parent = drain.admit()
    assert parent is not None
    drain.close()
    assert drain.admit() is None
    child = parent.delegate()
    parent.finish(known=True)
    assert drain.state() == DrainState(True, 1, 1, 0)
    assert not drain.state().accounted_idle
    child.finish(known=True)
    assert drain.state().accounted_idle


def test_cancellation_never_becomes_idle_evidence():
    drain = Drain()
    effect = drain.admit()
    assert effect is not None
    child = effect.delegate()
    drain.close()
    with pytest.raises(asyncio.CancelledError), effect.track():
        raise asyncio.CancelledError
    child.finish(known=True)
    assert drain.state() == DrainState(True, 1, 0, 1)
    assert not drain.state().accounted_idle


def test_finished_effect_cannot_unbalance_accounting():
    drain = Drain()
    effect = drain.admit()
    assert effect is not None
    with effect.track():
        pass
    with pytest.raises(RuntimeError):
        effect.finish(known=True)
    with pytest.raises(RuntimeError):
        effect.delegate()
    assert not drain.state().accounted_idle
    drain.close()
    assert drain.state().accounted_idle


def test_cancelled_awaiter_does_not_release_running_worker():
    drain = Drain()
    release = threading.Event()
    middleware = _write_admission(SimpleNamespace(drain=drain))

    async def exercise():
        loop = asyncio.get_running_loop()
        entered = asyncio.Event()

        def worker():
            loop.call_soon_threadsafe(entered.set)
            assert release.wait(5)

        async def handler(_request):
            await drain.in_thread(worker)
            return web.Response(status=202)

        task = asyncio.create_task(middleware(SimpleNamespace(method="POST"), handler))
        try:
            await asyncio.wait_for(entered.wait(), 5)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            drain.close()
            assert drain.state() == DrainState(True, 1, 1, 1)
            assert not drain.state().accounted_idle
        finally:
            release.set()
        async with asyncio.timeout(5):
            while drain.state().pending:
                await asyncio.sleep(0.01)
        assert drain.state() == DrainState(True, 1, 0, 1)
        assert not drain.state().accounted_idle

    asyncio.run(exercise())


def test_detached_continuation_is_counted_before_it_starts_and_until_it_exits():
    drain = Drain()

    async def exercise():
        release = asyncio.Event()
        task = drain.carry(release.wait())
        drain.close()
        assert drain.state() == DrainState(True, 0, 1, 0)
        release.set()
        await task
        assert drain.state().accounted_idle
        stopped = drain.carry(asyncio.sleep(10))
        stopped.cancel()
        with pytest.raises(asyncio.CancelledError):
            await stopped
        assert drain.state() == DrainState(True, 0, 0, 1)
        assert not drain.state().accounted_idle

    asyncio.run(exercise())


@pytest.mark.parametrize("method,path", [("POST", "/v1/settings/auto-approve"), ("GET", "/v1/history")])
def test_http_gate_denies_new_api_requests_but_waits_for_an_admitted_handler(method, path):
    drain = Drain()
    middleware = _write_admission(SimpleNamespace(drain=drain))

    async def exercise():
        entered, release = asyncio.Event(), asyncio.Event()

        async def handler(_request):
            entered.set()
            await release.wait()
            return web.Response(status=202)

        admitted = SimpleNamespace(method=method, rel_url=SimpleNamespace(path=path))
        active = asyncio.create_task(middleware(admitted, handler))
        await entered.wait()
        drain.close()
        assert drain.state() == DrainState(True, 1, 1, 0)
        for refused_method in ("POST", "PUT", "DELETE", "PATCH"):
            with pytest.raises(GatewayError) as refusal:
                await middleware(SimpleNamespace(method=refused_method), handler)
            assert refusal.value.code == "maintenance_active"
        release.set()
        assert (await active).status == 202
        def get(path):
            return SimpleNamespace(method="GET", rel_url=SimpleNamespace(path=path))

        for refused_path in ("/v1/sync", "/v1/stream", "/v1/history"):
            with pytest.raises(GatewayError) as refusal:
                await middleware(get(refused_path), handler)
            assert refusal.value.code == "maintenance_active"
        assert (await middleware(get("/build.json"), handler)).status == 202
        assert drain.state() == DrainState(True, 1, 0, 0)
        assert drain.state().accounted_idle

    asyncio.run(exercise())
