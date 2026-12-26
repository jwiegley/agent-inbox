# gateway/tests/test_e2e_handover.py
"""The dialog commit's own copy under the recorder (Review Focus 1), at either commit: each development subcommand of the
copy that AGENT_INBOX_DIALOG_COMMIT names opens no socket and never the settings file. (John's messages were handed over
to the director's worker here until CC-271, by which every message goes by the direct route.)"""
import json
import os
import shutil
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import pytest

from agent_inbox.devfleet import fleet, panes
from agent_inbox.launch import _development_path, data_dir, development_env
from agent_inbox.readers.discussions import read_discussions
from agent_inbox.routercopy import current
from agent_inbox.store import open_store
from tests.helpers import dialog_config, fake_home, only_the_stand_in_posted, recorded
from tests.test_director_line import INBOX_SHOWN_AFTER
from tests.test_e2e import TURN_ENDED
from tests.test_e2e_dialog import (PROSE_ID, fleet_rows, new_id)

pytestmark = pytest.mark.hera

FIRST = "Append speed most."
LATER_TEXT = "One more thing: the compaction pass is in as well."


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

        def its_turn():
            return next(turn for turn in read_discussions(store)[1] if turn.event == event)

        assert caps.handover or its_turn().created - opened < INBOX_SHOWN_AFTER, "too slow for the 20 s rule"
        for _ in range(40):
            if its_turn().state in TURN_ENDED:
                break
            run_recorded("dev-tick", None)
        assert its_turn().state in TURN_ENDED
        run_recorded("dev-scan", {"questions": [], "sessions": {}})
        only_the_stand_in_posted(cfg)
        with closing(sqlite3.connect(store)) as db:
            posted = [key.split(":")[0] for (key,) in db.execute("SELECT key FROM posts")]
        assert {"surface", "later"} <= set(posted)                           # the copy's own `post` ran under the recorder
        turn = its_turn()
        assert (turn.state, turn.hold, turn.sent_at) == ("held", "not-sent", None), turn
        assert "shown" in posted                                             # and its `show_current`, after the hold
    finally:
        fleet.down(cfg)
