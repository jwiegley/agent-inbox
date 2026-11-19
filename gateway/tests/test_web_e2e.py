"""Section 11 of the web app's design, "Pairing a browser profile with no one at the terminal", on the gateway's side:
the development gateway in the loopback mode on a free port and a temporary state directory, `agent-inbox pair` as a
child process, and the browser's three calls made as a browser makes them, over plain HTTP on 127.0.0.1."""
import asyncio
import json
import logging
import logging.handlers
import os
import signal
import socket
import time
import warnings
from asyncio.subprocess import PIPE
from pathlib import Path

import aiohttp
import pytest
from yarl import URL

from agent_inbox import server
from agent_inbox.config import load_config
from agent_inbox.ids import new_token
from agent_inbox.pairing import comparison_code_v2
from tests.helpers import BUNDLE_ID, b64url, point_of, run, sign_headers, web_bundle
from tests.test_server import pristine_logging  # its import makes it this module's too: autouse, around each test

GATEWAY = Path(__file__).resolve().parents[1]
KEY = b64url(point_of(1))                      # C12's test key, scalar 1: the browser's one key
SYNC = "after=0&limit=500&audit_after=0&build=" + BUNDLE_ID
WAIT_S = 30


@pytest.fixture(scope="module", autouse=True)
def logging_left_as_found():
    """The check that this module leaves the process's logging as it found it, made once its last test's own
    fixtures have put things back: `server.serve` sets the gateway's log up (`logrule.setup_logging`), which
    outlives it, and pytest runs every later module in the same process. No handler of the gateway's stays on its
    logger or on the root's, each logger's level and the access log are as they stood, and Python's warnings are
    shown by what showed them before."""
    root = logging.getLogger()
    level, shown_by = root.level, warnings.showwarning
    yield
    logger = logging.getLogger("agent_inbox")
    files = [handler for handler in root.handlers if isinstance(handler, logging.handlers.RotatingFileHandler)]
    assert (logger.handlers, logger.level, logger.propagate, files, root.level) == ([], logging.NOTSET, True, [], level)
    assert not logging.getLogger("aiohttp.access").disabled and warnings.showwarning is shown_by


@pytest.fixture(autouse=True)
def warnings_shown_as_before():
    """`logging.captureWarnings`, which `serve` turns on with the gateway's log and `pristine_logging` leaves as it
    is, turned off again where this test turned it on, so that Python's warnings are shown by what showed them
    before the test."""
    shown_by = warnings.showwarning
    yield
    if warnings.showwarning is not shown_by:
        logging.captureWarnings(False)


def free_port():
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


def signing(method, path, query, body, keyid):
    return sign_headers(method, path, query, body, keyid, 1, int(time.time()), new_token())


@pytest.mark.skipif(not (GATEWAY / ".venv/bin/python").exists(), reason="the wrapper runs the venv's interpreter")
def test_a_browser_is_paired_with_the_development_gateway_with_no_one_at_the_terminal(tmp_path):
    port = free_port()
    (tmp_path / "gateway.toml").write_text(
        f'listen = "loopback"\nport = {port}\nweb_root = "{web_bundle(tmp_path / "dist")}"\n'
        f'conductor_dir = "{tmp_path / "conductor"}"\n')
    cfg = load_config("dev", state_dir=tmp_path)
    base = f"http://127.0.0.1:{port}"
    argv = [str(GATEWAY / "bin" / "agent-inbox"), "--env", "dev", "--state-dir", str(tmp_path), "pair", "--name",
            "pw-0"]

    async def get(http, target, keyid=None):
        path, _, query = target.partition("?")
        headers = {} if keyid is None else signing("GET", path, query, b"", keyid)
        async with http.get(URL(base + target, encoded=True), headers=headers) as r:
            return r.status, r.headers, await r.read()

    async def browser():
        async with aiohttp.ClientSession() as http, asyncio.timeout(WAIT_S):
            while True:                                    # until the gateway listens, as `tests.helpers.until` waits
                try:
                    status, headers, _ = await get(http, "/pair")
                    break
                except aiohttp.ClientError:
                    await asyncio.sleep(0.05)
            assert status == 200 and "trusted-types inbox" in headers["Content-Security-Policy"]
            assert "Strict-Transport-Security" not in headers          # an http origin, reached directly
            pair = await asyncio.create_subprocess_exec(*argv, stdin=PIPE, stdout=PIPE, stderr=PIPE)
            try:
                link = ""
                while "/pair#" not in link:                # a QR code, where qrencode is there, comes before the link
                    line = await pair.stdout.readline()
                    assert line, (await pair.stderr.read()).decode()
                    link = line.decode().rstrip("\n")
                code = link.partition("#")[2]
                assert link == f"{base}/pair#{code}"
                body = json.dumps({"code": code, "name": None, "platform": "web", "key_storage": "webcrypto",
                                   "roster_guard": "none", "sig_key": KEY, "roster_key": None, "origin": base,
                                   "build": {"commit": BUNDLE_ID, "profile_expires_at": None}, "rekey": None}).encode()
                async with http.post(base + "/v1/pair", data=body,
                                     headers=signing("POST", "/v1/pair", "", body, "pair:" + KEY)) as r:
                    accepted = await r.json()
                    assert r.status == 202
                device, shown = accepted["device_id"], accepted["comparison_code"]
                assert shown == comparison_code_v2(code, KEY, base)                    # what the page computes itself
                prompt = (await pair.stdout.readuntil(b"[y/N] ")).decode()
                assert prompt == f"Confirm on pw-0 (web, no roster key): {shown[:3]} {shown[3:]} matches? [y/N] "
                status, _, raw = await get(http, "/v1/sync?" + SYNC, device + ".sig")
                assert (status, json.loads(raw)["error"]["code"]) == (403, "device_pending")
                out, _ = await pair.communicate(b"y\n")
                assert (pair.returncode, out.decode()) == (0, f"paired {device}\n")
                status, headers, raw = await get(http, "/v1/sync?" + SYNC, device + ".sig")
                health = json.loads(raw)["health"]
                assert status == 200 and headers["Cache-Control"] == "no-store"
                assert (health["web"], health["proxy"]) == ({"bundle": BUNDLE_ID, "origin": base}, "ok")
            finally:
                if pair.returncode is None:
                    pair.kill()
                    await pair.wait()

    async def probe():
        try:
            await browser()
        finally:
            if signal.getsignal(signal.SIGTERM) not in (signal.SIG_DFL, None):         # still serving: stop it
                os.kill(os.getpid(), signal.SIGTERM)

    async def main():
        probing = asyncio.create_task(probe())
        await server.serve(cfg)                                                       # until the probe's SIGTERM
        probing.result()

    run(main())
    assert not (tmp_path / "tls").exists() and not (tmp_path / "conductor").exists()
