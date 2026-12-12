"""Home Assistant alone, held to what it did before the dispatcher stood in front of it (the web notifications plan,
Task 15; the design's 10.3). `replay` runs one scripted life of the notifier on `ha_ctx` and reads everything of it
after each act; `fixtures/notifier_replay.json` is that outcome as recorded at the commit before `notify/carriers.py`
existed. No later change may alter the file: a difference is a change to Home Assistant's own behaviour.

`seen` reads the posts, the notifier's tables and what an item says of its notification. What it leaves unread of the
same life, `beyond` reads: the log's lines, every audit record, each item's rev, the events and the names of the meta
keys (M25 of the notifications' whole-branch review). `fixtures/notifier_replay_beyond.json` is that reading as the
code at 29542d0 gave it, the commit this branch began from, which has no dispatcher and no table of web push: made
there once, in a scratch copy of that commit's tree, and never from a later tree's output. `replay_whole` gives both
readings of one run, and the second test holds the second file as the first holds the first.

How the second file was recorded, as the commit that added it says (7973abd), with the recording test that is kept
beside it, `fixtures/record_notifier_replay_beyond.py`, under a name that pytest does not collect:
1. `git archive 29542d0` is unpacked into a scratch directory, outside this repository;
2. this module and `fixtures/notifier_replay.json` are copied into that tree's `gateway/tests` and its `fixtures`,
   29542d0 having neither, and the recording test into `gateway/tests` as `test_zz_record_beyond.py`;
3. that one test is run there with pytest, by the gateway's interpreter, with BEYOND_OUT naming the file to write.
   It sets this module's PUSH to (), since 29542d0 has no table of web push for `seen` to count; runs `replay_whole`
   twice and requires the two equal; requires the marks, with the three push counts of 0 put back, to equal
   `notifier_replay.json`, so that the base reproduces the first recorded file; and writes the second reading with
   `json.dumps(indent=1, sort_keys=True)` and a line end. Run three times, it gave the same file byte for byte.

The second file holds more than the notifier's own: every audit record whole, a pairing's and a revocation's among
them, the name of every `meta` key and every event. So a deliberate change to a record that is not the notifier's,
a field more in `pair-begin`'s body, another key of the store's `meta`, another roster event at a pairing, fails the
second test here and the one that reads the file in tests/test_carriers.py, and 29542d0 cannot give the new value.
That one change is then applied to `fixtures/notifier_replay_beyond.json` by hand, at each place the record stands,
and the commit that does it says so and names the change; nothing else of the file is touched, and it is never
written from a later tree's output. A difference in what the notifier itself logs, audits or writes is no such case:
it is a change to Home Assistant's own behaviour, which this file is there to refuse.

Both files stand as recorded but for one change each, made by hand where `ha_ctx`'s context is the web mode's and
its device a browser: in the first, each link's head is the context's origin, `http://127.0.0.1:7444/`, where the
recording had the native app's `agentinbox://`; in the second, each `pair-begin` record is a browser's pairing,
`platform` `web`, `key_storage` `webcrypto`, `roster_guard` `none` and `roster_key_sha256` null. A run then gave both
files byte for byte, so nothing else of either differs from the recording."""
import json
import logging
import os
import re
from datetime import UTC, datetime
from pathlib import Path

from agent_inbox.health import Notices
from agent_inbox.store import meta_set, txn
from tests.helpers import ha_burst, ha_ctx, ha_step
from tests.test_policy import SUMMARY_TAG, accept_into, leave, mark_still_open, new_iphone, refuse, restart, reword

GOLDEN = Path(__file__).parent / "fixtures" / "notifier_replay.json"
BEYOND = Path(__file__).parent / "fixtures" / "notifier_replay_beyond.json"   # `beyond`'s reading, made at 29542d0
RECORD = "AGENT_INBOX_RECORD_REPLAY"     # set, the run is written to GOLDEN: used once, in this task
NONCE = re.compile(r'(AINBOX:[0-9a-f]{16}:[^:"]+:)[A-Za-z0-9_-]{22}')
TABLES = ("ha_queue", "notifications", "ha_arrivals", "checks")
PUSH = ("push_subscriptions", "push_queue", "push_cards")
HEALTH = ("state", "since", "sent_today", "limit", "mode")           # the five keys the notifier's health has today


def count(ctx, n):
    """`n` bodies accepted on the clock's own UTC day, which gives the mode (C7.8)."""
    day = datetime.fromtimestamp(ctx.clock.now(), UTC).date().isoformat()
    with txn(ctx.db):
        meta_set(ctx.db, "ha_day", json.dumps({"day": day, "n": n}))


def seen(ctx, posts, names):
    """Everything of the notifier that can be read, with what differs from one run to the next made the same: each
    nonce reads `<nonce>`, and each device id the name `names` gives it."""
    db = ctx.db

    def rows(sql):
        return [dict(row) for row in db.execute(sql)]

    health = ctx.notifier.health(ctx.clock.now())
    whole = {
        "posts": posts,
        "tables": {table: rows(f"SELECT * FROM {table} ORDER BY 1") for table in TABLES},
        "meta": {row["key"]: row["value"] for row in db.execute(
            "SELECT key, value FROM meta WHERE key LIKE 'ha@_%' ESCAPE '@' OR key LIKE 'notify%' OR key LIKE 'push%' "
            "ORDER BY key")},
        "items": {row["id"]: [row["state"], json.loads(row["data"])["notified"]]
                  for row in db.execute("SELECT id, state, data FROM items ORDER BY id")},
        "nonces": rows("SELECT tag, choice, kind, state, COUNT(*) AS n FROM ha_nonces GROUP BY 1, 2, 3, 4 "
                       "ORDER BY 1, 2, 3, 4"),
        "records": [[body["tag"], body["what"], body["level"], len(body["nonces"]), body["result"]]
                    for body in (json.loads(row["body"]) for row in db.execute(
                        "SELECT body FROM audit WHERE op = 'ha-notify' ORDER BY seq"))],
        "health": {key: health[key] for key in HEALTH},
        "push": {table: db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] for table in PUSH}}
    text = NONCE.sub(r"\1<nonce>", json.dumps(whole, sort_keys=True))
    for device, name in names.items():
        text = text.replace(device, name)
    return json.loads(text)


def replay(tmp_path):
    """One scripted life of the notifier with Home Assistant alone, on a context of its own under `tmp_path`: what
    `seen` reads after each act, under the act's name, in the order of the acts."""
    ctx, posts = ha_ctx(tmp_path)
    names, marks = {ctx.cfg.ha.iphone: "<iphone>"}, {}

    def mark(act):
        marks[act] = seen(ctx, posts, names)

    def step(dt=0):
        ha_step(ctx, dt)

    burst = ha_burst(ctx, 7); step(); step(20)
    mark("a burst of seven: five places and two joins")
    Notices(ctx).once("reconcile", ctx.clock.now(), n=2); step(); step(20)
    mark("a time-sensitive notice")
    leave(ctx, burst[0]["id"]); step()
    mark("a card withdrawn: its line, then its clear")
    leave(ctx, burst[5]["id"]); leave(ctx, burst[6]["id"]); step(); step(5)
    mark("the summary's items gone: its clear")
    reword(ctx, burst[1]["id"], "Both, or neither?"); step()
    mark("a changed item: a fresh card")
    count(ctx, 300); step(200); ha_burst(ctx, 3, start=0x100); step(); step(20)
    mark("the mode summaries: one place a window")
    count(ctx, 450); ha_burst(ctx, 2, start=0x200); step(); step(20)
    mark("the mode health_only: a summary owed")
    step(3600)
    mark("the hour over: the owed summary")
    count(ctx, 0); step(200)
    ctx.notifier.sender.post = refuse
    ha_burst(ctx, 2, start=0x300); Notices(ctx).once("reconcile", ctx.clock.now(), n=3); step(); step(20)
    for dt in (5, 10, 20, 40, 60):
        step(dt)
    mark("an outage: the queued first cards join, the notice stays queued")
    ctx.notifier.sender.post = accept_into(posts); step(60)
    mark("the return: one summary and the notice")
    step(14400); mark_still_open(ctx, burst[2]["id"]); step()
    mark("the steward's re-page")
    ctx.notifier.sender.post = refuse; ha_burst(ctx, 1, start=0x400); step(); step(20)
    restart(ctx, posts); step()
    mark("a restart with a row queued")
    names[new_iphone(ctx)] = "<another iphone>"; step(); ha_burst(ctx, 1, start=0x500); step(); step(20)
    mark("another iPhone: a turning on")
    return marks


def covered(marks):
    """The run met each thing the dispatcher could change: without these the recording would prove little."""
    last = list(marks.values())[-1]
    notify = [post for post in last["posts"] if post["op"] == "notify"]
    assert any(post["op"] == "clear" for post in last["posts"])
    assert any(post["buttons"] == [] and post["tag"] != SUMMARY_TAG for post in notify)          # a replacement
    assert sum(post["tag"] == SUMMARY_TAG for post in notify) >= 3
    assert {post["level"] for post in notify} == {"active", "passive", "time-sensitive"}
    assert any(row["result"] == "summarized" for row in last["tables"]["notifications"])
    assert any(record[-1] == "dropped" for record in last["records"])
    assert "ha_summary_owed" in marks["the mode health_only: a summary owed"]["meta"]
    outage = marks["an outage: the queued first cards join, the notice stays queued"]
    assert json.loads(outage["meta"]["ha_outage"])["open"]
    assert any(item.startswith("pipe:ha-unsent:") for item in last["items"])
    assert last["meta"]["ha_on_device"] == "<another iphone>"
    for mark in marks.values():
        assert mark["push"] == dict.fromkeys(PUSH, 0) and not [key for key in mark["meta"] if not key.startswith("ha_")]


def test_home_assistant_alone_behaves_as_it_was_recorded_before_the_dispatcher(tmp_path):         # Review Focus 4
    marks = replay(tmp_path / "a")
    covered(marks)
    assert marks == replay(tmp_path / "b")                  # nothing of one run is its own
    if os.environ.get(RECORD):
        GOLDEN.write_text(json.dumps(marks, indent=1, sort_keys=True) + "\n", encoding="ascii")
    assert json.loads(GOLDEN.read_text(encoding="ascii")) == marks


def beyond(ctx, lines, names):
    """What `seen` leaves unread at the same moment, made the same from one run to the next as `seen` makes its own:
    `log`, the log's lines so far, `lines`, each its event and its fields without `at`, which is the wall clock's;
    `audit`, every record's body in the order written, whole but for the hashes of the nonces it names, which are
    counted; `revs`, each item's rev; `events`, each event's type and target in the order written; and `meta`, the
    name of every key that the store's `meta` holds."""
    db = ctx.db

    def record(body):
        return {**body, "nonces": len(body["nonces"])} if "nonces" in body else body

    whole = {
        "log": [{name: value for name, value in line.items() if name != "at"} for line in lines],
        "audit": [record(json.loads(row["body"])) for row in db.execute("SELECT body FROM audit ORDER BY seq")],
        "revs": {row["id"]: json.loads(row["data"])["rev"]
                 for row in db.execute("SELECT id, data FROM items ORDER BY id")},
        "events": [[row["type"], row["target"]] for row in db.execute("SELECT type, target FROM events ORDER BY seq")],
        "meta": [row["key"] for row in db.execute("SELECT key FROM meta ORDER BY key")]}
    text = json.dumps(whole, sort_keys=True)
    for device, name in names.items():
        text = text.replace(device, name)
    return json.loads(text)


def replay_whole(tmp_path, monkeypatch, caplog):
    """`replay` under `tmp_path`, read twice over at each act: its marks, and what `beyond` reads at the same act,
    under the act's name. `replay` is left as it is: while it runs, a `seen` that reads both stands in for its own.
    The log is the test's own (`caplog`), taken from the run's start."""
    caplog.set_level(logging.INFO, logger="agent_inbox")
    caplog.clear()
    rest, read = [], seen

    def both(ctx, posts, names):
        lines = [json.loads(r.getMessage()) for r in caplog.records if r.name == "agent_inbox"]
        rest.append(beyond(ctx, lines, names))
        return read(ctx, posts, names)

    with monkeypatch.context() as patched:
        patched.setitem(replay.__globals__, "seen", both)
        marks = replay(tmp_path)
    return marks, dict(zip(marks, rest, strict=True))


def test_home_assistant_alone_logs_audits_and_writes_what_it_did_at_the_branchs_base(tmp_path, monkeypatch, caplog):
    marks, rest = replay_whole(tmp_path / "a", monkeypatch, caplog)                              # Review Focus 4
    last = list(rest.values())[-1]
    assert {line["event"] for line in last["log"]} == {"ha.post_failed"}       # the reading reads something of each
    assert {"ha-notify", "pair-begin", "pair-confirm", "device-revoke"} == {body["op"] for body in last["audit"]}
    assert max(last["revs"].values()) > 1 and len(last["events"]) > len(last["revs"]) and "ha_day" in last["meta"]
    again = replay_whole(tmp_path / "b", monkeypatch, caplog)
    assert (marks, rest) == again                           # nothing of one run is its own
    assert json.loads(GOLDEN.read_text(encoding="ascii")) == marks
    assert json.loads(BEYOND.read_text(encoding="ascii")) == rest
