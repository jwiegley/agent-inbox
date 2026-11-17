"""The phone by its pairing's name (John's decision of 2026-11-17; C7.6, C7.7, C7.8, C6.1, C10.1; CC-95).

gateway.toml's `ha_iphone` names the phone by its device id, as it did, or by the name of its pairing, and then
whichever active device carries that name is the phone: in the web mode the phone is a browser's pairing, a browser
loses its pairing now and then, and the pairing made again has another id, which a key that held an id would have
to follow by a change of configuration at every re-pairing. Each test stands on a context in the web mode whose
`ha_iphone` is the name `Phone Safari` (`named`), with Home Assistant alone or beside a push device, or on the
terminal's commands over a state directory whose gateway.toml holds that name; time is the context's clock. Where
more than one active device carries the name, the one paired most recently is the phone (`later`)."""
import json
import logging
from dataclasses import replace

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.clock import ts
from agent_inbox.cli import main
from agent_inbox.config import load_config
from agent_inbox.health import NOTIFIER_OFF, Health, Notices
from agent_inbox.notify import policy
from agent_inbox.notify.notifier import Notifier
from agent_inbox.notify.webhook import NotAccepted
from agent_inbox.pairing import phone, phone_id, phones, revoke_device
from agent_inbox.store import get_item, meta_get, notification, open_store, txn
from agent_inbox.vocab import PHONE_REVOKED
from tests.helpers import (CTX_NOW, HA_SECRET_SHA256, as_loopback, client_for, enrol_web, ha_ctx, ha_due, ha_step, poll,
                           push_ctx, pushes, run, until)
from tests.test_ha_dispatch import YES_NO, launcher, press
from tests.test_ha_intake import code_of, ha_answers, tap
from tests.test_pairing import qrencode_on_path
from tests.test_policy import leave
from tests.test_vocab import contract_table, quoted
from tests.test_web_pairing import PROD_TOML, paired

pytestmark = pytest.mark.usefixtures("stores_closed")  # the terminal's tests open the state directory's store

NAME = "Phone Safari"


def named(tmp_path, *, push=False, name=NAME):
    """A context in the web mode whose `ha_iphone` is the pairing's name `name`, on with the one active device of
    that name, the phone's browser: the context, the list its posts to Home Assistant are recorded in, and the
    phone's device id. Without `push` it is `ha_ctx`'s, Home Assistant alone, its native iPhone still in the roster
    under its own name; with `push`, `push_ctx`'s with Home Assistant and one subscribed browser, the Mac's. The
    first step, taken here, is the turning on with the phone."""
    if push:
        ctx, posts, _ = push_ctx(tmp_path, ha=True)
        with_ha = replace(ctx.cfg.ha, iphone=name)
    else:
        ctx, posts = ha_ctx(tmp_path)
        as_loopback(ctx)
        with_ha = replace(ctx.cfg.ha, iphone=name)
    the_phone = enrol_web(ctx, 8, name)
    ctx.cfg = replace(ctx.cfg, ha=with_ha)
    ha_step(ctx)
    assert ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == the_phone and posts == []
    return ctx, posts, the_phone


def later(ctx, scalar, name=NAME, dt=60.0):
    """A browser paired under `name` `dt` seconds after now, the clock moved on by them: its id. Paired later than
    every device before it, it is the newest of its name."""
    ctx.clock.t += dt
    return enrol_web(ctx, scalar, name)


def logged(caplog, event="notifier.phone_chosen"):
    """The gateway's log lines of `event`, each as its count and its device."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    assert all(list(line) == ["at", "event", "count", "device"] for line in lines if line["event"] == event)
    return [(line["count"], line["device"]) for line in lines if line["event"] == event]


# Ruling 1 and 2: what the key names.

def test_a_name_with_one_active_device_of_it_names_that_device_as_the_phone(tmp_path):
    ctx, posts, the_phone = named(tmp_path)
    assert [device["device_id"] for device in phones(ctx.db, NAME)] == [the_phone]
    assert phone(ctx.db, NAME)["device_id"] == phone_id(ctx.db, NAME) == the_phone
    assert ctx.notifier.on() and ctx.notifier.on_device() == the_phone
    item = poll(ctx)
    ha_due(ctx)
    assert [post["tag"] for post in posts] == [item["tag"]]            # and its notifications go out


@pytest.mark.parametrize("left", ["no device of the name", "a pending one", "a revoked one", "another name's"])
def test_a_name_that_no_active_device_carries_is_no_phone_and_the_notifier_is_off(tmp_path, left):
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=NAME))
    if left == "a pending one":
        enrol_web(ctx, 8, NAME, confirm=False)
    elif left == "a revoked one":
        revoke_device(ctx.db, enrol_web(ctx, 8, NAME), "terminal", ctx.clock.now(), ha_iphone=NAME)
    elif left == "another name's":
        enrol_web(ctx, 8, "phone safari")                              # compared exactly: no folding of case
    assert phones(ctx.db, NAME) == [] and phone(ctx.db, NAME) is None and phone_id(ctx.db, NAME) is None
    assert not ctx.notifier.ha_on() and not ctx.notifier.on() and ctx.notifier.on_device() is None
    poll(ctx)
    ha_due(ctx)
    assert posts == [] and ctx.notifier.health(ctx.clock.now()) == {**NOTIFIER_OFF, "push": NOTIFIER_OFF["push"]}


def test_of_several_active_devices_of_the_name_the_newest_is_the_phone_and_the_log_names_it(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, first = named(tmp_path)
    assert logged(caplog) == [(1, first)]                               # a start: the one that was chosen, once
    second = later(ctx, 9)
    assert [device["device_id"] for device in phones(ctx.db, NAME)] == [first, second]
    assert phone(ctx.db, NAME)["device_id"] == phone_id(ctx.db, NAME) == second     # the newer pairing
    item = poll(ctx)
    ha_due(ctx); ha_step(ctx, 60)
    ctx.notifier.health(ctx.clock.now())
    assert ctx.notifier.ha_on() and ctx.notifier.on_device() == second == meta_get(ctx.db, "ha_on_device")
    assert [post["tag"] for post in posts] == [item["tag"]]            # nothing is off for there being two
    assert logged(caplog) == [(1, first), (2, second)]                  # a change of the chosen device, once
    assert NAME not in "".join(record.getMessage() for record in caplog.records)
    third = later(ctx, 10)
    ha_step(ctx); ha_step(ctx, 5)
    assert logged(caplog)[2:] == [(3, third)]
    revoke_device(ctx.db, first, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx, 5)
    assert ctx.notifier.on_device() == third and len(logged(caplog)) == 3   # fewer of the name, the same phone: no line
    revoke_device(ctx.db, third, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx, 5)
    assert ctx.notifier.on_device() == second and logged(caplog)[3:] == [(1, second)]   # the older is the phone again
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)     # a start: said once more
    assert again.ha_on() and again.ha_on()
    assert logged(caplog)[4:] == [(1, second)]


def test_no_device_of_the_name_between_two_is_a_change_and_none_is_logged_under_an_id(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, first = named(tmp_path)
    revoke_device(ctx.db, first, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx); ha_step(ctx, 5)
    assert not ctx.notifier.ha_on() and logged(caplog) == [(1, first), (0, None)]   # a change to none, said once
    second = later(ctx, 9)
    ha_step(ctx)
    assert logged(caplog) == [(1, first), (0, None), (1, second)]
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=second))   # the key holds an id: its device, no line
    by_id = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)
    assert by_id.ha_on() and len(logged(caplog)) == 3


def test_a_name_that_no_active_device_carries_is_said_once_at_a_start_with_a_count_of_none(tmp_path, caplog):
    # M-2 of the review of the phone by its name: a name mistyped, or in another case, is a name all the same, and
    # the gateway ran with Home Assistant's path off and nothing in its log to say why.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)
    enrol_web(ctx, 8, NAME)
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone="phone safari"))    # the name, in another case
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)
    ctx.notifier.at_start(ctx.clock.now())
    ha_step(ctx); ha_step(ctx, 5)
    ctx.notifier.health(ctx.clock.now())
    assert not ctx.notifier.ha_on() and logged(caplog) == [(0, None)]   # once, however often it is read
    assert "safari" not in "".join(record.getMessage() for record in caplog.records).lower()    # and never the name


def test_two_paired_within_one_second_are_told_apart_by_the_greater_device_id(tmp_path):
    ctx, posts, first = named(tmp_path)
    second = later(ctx, 9, dt=0.4)                                      # later, and within the same second
    assert ts(ctx.clock.now())[:19] == ts(ctx.clock.now() - 0.4)[:19]
    assert phone(ctx.db, NAME)["device_id"] == max(first, second)
    with txn(ctx.db):                                                   # the lesser id paired a second later: it
        ctx.db.execute("UPDATE devices SET paired_at = paired_at + 1 WHERE device_id = ?", (min(first, second),))
    assert phone(ctx.db, NAME)["device_id"] == min(first, second)


def test_an_id_names_its_device_as_it_did_whatever_names_the_roster_holds(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)
    second, first = enrol_web(ctx, 8, NAME), later(ctx, 9)              # the key names the older of the two
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=second))
    assert ctx.cfg.ha.phone_name is None
    assert [device["device_id"] for device in phones(ctx.db, second)] == [second] and phone_id(ctx.db, second) == second
    assert ctx.notifier.ha_on() and ctx.notifier.on_device() == second and logged(caplog) == []
    revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=second)
    assert not ctx.notifier.ha_on() and phones(ctx.db, second) == []    # the other device of its name is not it
    assert phone_id(ctx.db, second) == second                           # the id the key names, active or not
    assert phones(ctx.db, None) == [] and phone(ctx.db, None) is None and phone_id(ctx.db, None) is None


# Ruling 3: one resolution, read at each use by the notifier, the intake, health and the revocation.

def test_the_intake_takes_a_tap_for_the_newest_device_of_the_name_and_refuses_ha_device_with_none(tmp_path):
    ctx, posts, older = named(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx, **YES_NO)
    ha_due(ctx)
    yes = press(posts[-1], "1")

    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, yes, user_id="stranger")) == (403, "ha_user", False)
            newer = later(ctx, 9)                                       # two of the name: the newer is the phone
            assert (await tap(c, yes)).status == 202                    # taken, and typed as the newer one's
            await until(lambda: not ctx.ha_tasks, timeout=60)
            for device in (newer, older):
                revoke_device(ctx.db, device, "terminal", ctx.clock.now(), ha_iphone=NAME)
            assert await code_of(tap(c, yes)) == (403, "ha_device", False)      # none: no phone
            return newer
    newer = run(go())
    records = ha_answers(ctx)
    assert [(record["verdict"], record["iphone"]) for record in records] == [
        ("ha_user", None), ("accepted", newer), ("ha_device", None)]
    assert len(launched) == 1 and list(ctx.switches._typed) == [newer]  # its buckets, and not the older device's
    assert older not in json.dumps(records) and NAME not in json.dumps(records)     # an id, never the name's text


def test_under_an_id_the_intakes_record_names_the_key_at_every_verdict_as_it_did(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    key = ctx.cfg.ha.iphone
    item = poll(ctx)
    ha_due(ctx)
    one = press(posts[-1], "1")

    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, one, user_id="stranger")) == (403, "ha_user", False)
            revoke_device(ctx.db, key, "terminal", ctx.clock.now(), ha_iphone=key)
            assert await code_of(tap(c, one)) == (403, "ha_device", False)
    run(go())
    assert [(record["verdict"], record["iphone"]) for record in ha_answers(ctx)] == [
        ("ha_user", key), ("ha_device", key)]


def test_health_names_the_device_that_is_the_phone_now_with_one_and_with_two_and_is_null_with_none(tmp_path):
    ctx, posts, first = named(tmp_path, push=True)
    device = lambda: Health(ctx).snapshot(ctx.clock.now())["notifier"]["device"]
    state = lambda: ctx.notifier.health(ctx.clock.now())["state"]
    assert (device(), state()) == (NAME, "ok")
    second = later(ctx, 9)
    assert (device(), state(), ctx.notifier.on_device()) == (NAME, "ok", second)    # two: the newer, and still on
    for gone in (first, second):
        assert gone not in json.dumps(ctx.notifier.health(ctx.clock.now()))         # and nothing else of a device
    revoke_device(ctx.db, first, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert (device(), state(), ctx.notifier.on_device()) == (NAME, "ok", second)    # the older revoked: no change
    revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert (device(), state(), ctx.notifier.on_device()) == (None, "off", "push")


def test_the_revocation_of_the_device_that_is_the_phone_voids_the_nonces_and_drops_the_queue(tmp_path):
    ctx, posts, the_phone = named(tmp_path)
    mac = enrol_web(ctx, 9, "Mac Safari")
    item = poll(ctx)
    ha_due(ctx)
    states = lambda: {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")}
    revoke_device(ctx.db, mac, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert states() == {"unused"}                                       # no other device's revocation
    newer = later(ctx, 10)                                              # the phone from now, the first the older
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert states() == {"unused"} and ctx.notifier.ha_on()              # nor the older of two of the name
    leave(ctx, item["id"])
    ctx.notifier.sender.enqueue(item["tag"], "clear", ctx.clock.now())
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert states() == {"void"} and ctx.notifier.sender.queued() == []
    assert not ctx.notifier.ha_on()


# Ruling 5: the terminal's line, and its row of C11.12.

def at_the_terminal(tmp_path, key=NAME):
    """A production state directory in the web mode whose gateway.toml holds the notifier's five keys, `ha_iphone`
    being `key`: its store, open, and its configuration."""
    (tmp_path / "gateway.toml").write_text(
        PROD_TOML + f'ha_host = "192.168.1.20"\nha_secret_sha256 = "{HA_SECRET_SHA256}"\nha_user_id = "devuser"\n'
                    f'ha_watch_id = "dev-watch"\nha_iphone = "{key}"\n')
    return open_store(tmp_path / "inbox.sqlite3"), load_config("prod", state_dir=tmp_path)


def test_the_terminals_two_lines_are_c11_12s_rows():
    rows = contract_table("11.12")
    assert [quoted(row[1]) for row in rows] == [[PHONE_REVOKED["id"]], [PHONE_REVOKED["name"]]]
    assert list(PHONE_REVOKED) == ["id", "name"]
    assert PHONE_REVOKED["name"] == ("{id} was the phone, which ha_iphone names as {name}: Home Assistant's "
                                     "notifications are off until a browser is paired under that name")
    assert "!" not in "".join(PHONE_REVOKED.values())


def aged(db, device, by=60):
    """Make `device`'s pairing `by` seconds older than it is, so that one paired after it within the same wall
    second is the newer of the two beyond doubt: the terminal's commands pair at the wall clock's time."""
    with txn(db):
        db.execute("UPDATE devices SET paired_at = paired_at - ? WHERE device_id = ?", (by, device))


def test_revoke_says_under_a_name_that_notifications_are_off_until_a_browser_is_paired_under_it(tmp_path, monkeypatch,
                                                                                               capsys):
    db, cfg = at_the_terminal(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    the_phone, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    mac, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, name="Mac Chrome")
    assert main(["--state-dir", str(tmp_path), "revoke", mac]) == 0
    assert capsys.readouterr() == (f"revoked {mac}\n", "")             # any other device: the one line, on stdout
    assert main(["--state-dir", str(tmp_path), "revoke", the_phone]) == 0
    assert capsys.readouterr() == (
        f"revoked {the_phone}\n", f"{the_phone} was the phone, which ha_iphone names as Phone Safari: Home "
        "Assistant's notifications are off until a browser is paired under that name\n")
    assert main(["--state-dir", str(tmp_path), "revoke", the_phone]) == 0
    assert capsys.readouterr() == (f"revoked {the_phone}\n", "")       # revoked already: it is the phone no longer


def test_pairs_offer_under_a_name_revokes_an_entry_that_is_the_phone_no_longer_and_says_nothing(tmp_path, monkeypatch,
                                                                                               capsys):
    db, cfg = at_the_terminal(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    aged(db, old)
    db.execute("INSERT INTO ha_nonces (hash, item_id, tag, choice, kind, auth, destructive, display_digest, issued_at, "
               "expires_at, state) VALUES ('h', 'qna:aaaaaaaaaaaa', 't', 'a', 'answer', 0, 0, 'd', 0, 600, 'unused')")
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, typed="y\ny\n")
    assert (status, err) == (0, "") and out.endswith(f"revoked {old}\n")    # the new pairing is the phone: no line
    assert phone(db, NAME)["device_id"] == new
    # the newer pairing was the phone from its confirmation, so the older one's revocation was none of the phone's
    assert [row["state"] for row in db.execute("SELECT state FROM ha_nonces")] == ["unused"]
    # the offer declined: both stay, and the newer is the phone all the same, with nothing said
    aged(db, new)
    newest, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5, typed="y\nn\n")
    assert (status, err) == (0, "") and "revoked" not in out
    assert [device["device_id"] for device in phones(db, NAME)] == [new, newest]
    assert phone(db, NAME)["device_id"] == newest


def test_revoking_the_newer_of_two_says_nothing_and_the_last_of_the_name_says_the_line(tmp_path, monkeypatch, capsys):
    db, cfg = at_the_terminal(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    aged(db, old)
    new, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, typed="y\nn\n")
    db.execute("INSERT INTO ha_nonces (hash, item_id, tag, choice, kind, auth, destructive, display_digest, issued_at, "
               "expires_at, state) VALUES ('h', 'qna:aaaaaaaaaaaa', 't', 'a', 'answer', 0, 0, 'd', 0, 600, 'unused')")
    assert main(["--state-dir", str(tmp_path), "revoke", new]) == 0
    assert capsys.readouterr() == (f"revoked {new}\n", "")             # the older is the phone again: nothing is off
    assert phone(db, NAME)["device_id"] == old
    assert [row["state"] for row in db.execute("SELECT state FROM ha_nonces")] == ["void"]    # it was the phone
    assert main(["--state-dir", str(tmp_path), "revoke", old]) == 0
    assert capsys.readouterr().err == PHONE_REVOKED["name"].format(id=old, name=NAME) + "\n"
    newest, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5)
    assert (status, err) == (0, "") and phone(db, NAME)["device_id"] == newest      # and nothing at the pairing


# Ruling 4: the same name is the same phone. A pairing made again under the name finds the phone's cards as they
# were: a question that still waits has a card that works, and one that closed meanwhile is withdrawn.

def carded(tmp_path, push):
    """`named`, with a card on the phone for each of two polls, one that will still wait and one that will close:
    the context, its posts, the phone's id and the two items."""
    ctx, posts, the_phone = named(tmp_path, push=push)
    waits, closes = poll(ctx, item_id="qna:aaaaaaaaaaaa"), poll(ctx, item_id="qna:bbbbbbbbbbbb")
    ha_due(ctx)
    assert len(posts) == 2 and nonce_states(ctx, waits["tag"]) == {"unused": 3}
    return ctx, posts, the_phone, waits, closes


def nonce_states(ctx, tag):
    """How many nonces the store keeps under `tag`, by their state."""
    return dict(ctx.db.execute("SELECT state, COUNT(*) FROM ha_nonces WHERE tag = ? GROUP BY state", (tag,)).fetchall())


def said(posts):
    """Each post to Home Assistant as its op, its tag and the number of its buttons."""
    return [(post["op"], post["tag"], len(post.get("buttons", []))) for post in posts]


@pytest.mark.parametrize("push", [False, True], ids=["Home Assistant alone", "with a push device"])
def test_revoked_and_paired_again_under_the_name_the_waiting_card_works_and_the_closed_one_is_withdrawn(tmp_path, push):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, push)
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)   # `agent-inbox revoke`
    ha_step(ctx)
    assert nonce_states(ctx, waits["tag"]) == {"void": 3} and not ctx.notifier.ha_on()
    assert ctx.notifier.on() is push                                    # with a push device, on by push alone
    if push:                                                            # a turning on: the cards are ended in the store
        assert meta_get(ctx.db, "ha_on_device") == "push" and notification(ctx.db, waits["tag"])["result"] == "cleared"
    leave(ctx, closes["id"])                                            # one of the two closes meanwhile
    ha_step(ctx, 5)
    assert len(posts) == 2                                              # nothing can reach the phone
    again = enrol_web(ctx, 9, NAME)                                     # `agent-inbox pair --name "Phone Safari"`
    ha_step(ctx, 5)                                                     # no change of gateway.toml, and no restart
    assert ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == again
    assert said(posts[2:]) == [("notify", waits["tag"], 4),             # the waiting item's own card again
                               ("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]   # the closed one's line
    assert posts[2]["level"] == "passive" and nonce_states(ctx, waits["tag"]) == {"void": 3, "unused": 3}
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    assert get_item(ctx.db, waits["id"])["notified"]["count"] == 2
    assert meta_get(ctx.db, "ha_cards_owed") is None and meta_get(ctx.db, "ha_phone_cards") is None
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == 5 and ctx.notifier.sender.queued() == []
    if push:                                                            # the Mac had its own card and its own line
        assert [payload["tag"] for _, payload in pushes(ctx)].count(waits["tag"]) == 1


@pytest.mark.parametrize("push", [False, True], ids=["Home Assistant alone", "with a push device"])
def test_paired_again_beside_the_older_entry_the_phone_moves_to_the_newer_with_no_turning_on(tmp_path, push):
    ctx, posts, older, waits, closes = carded(tmp_path, push)
    since = meta_get(ctx.db, "ha_on_since")
    due = poll(ctx, item_id="qna:cccccccccccc")                         # one more, in its 20 s when the phone moves
    ha_step(ctx)
    newer = later(ctx, 9, dt=5)                                         # `pair`: two of the name, the newer the phone
    ha_step(ctx)
    assert ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == newer
    assert meta_get(ctx.db, "ha_on_since") == since == repr(CTX_NOW)    # on since it was: no turning on
    assert len(posts) == 2 and nonce_states(ctx, waits["tag"]) == {"unused": 3}     # the cards stand, and work
    ha_step(ctx, 15)
    assert said(posts[2:]) == [("notify", due["tag"], 4)]              # what waited falls due: nothing was settled
    leave(ctx, closes["id"])
    ha_step(ctx, 5)
    withdrawn = [("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]
    assert said(posts[3:]) == withdrawn                                 # and a close is withdrawn at once
    revoke_device(ctx.db, older, "terminal", ctx.clock.now(), ha_iphone=NAME)   # its offer: the older entry
    ha_step(ctx, 5); ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == 5 and meta_get(ctx.db, "ha_on_device") == newer        # the older revoked: nothing changes
    assert nonce_states(ctx, waits["tag"]) == {"unused": 3} and meta_get(ctx.db, "ha_phone_cards") is None
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    if push:                                                            # no turning on by push alone between them
        assert [payload["tag"] for _, payload in pushes(ctx)].count(waits["tag"]) == 1


@pytest.mark.parametrize("push", [False, True], ids=["Home Assistant alone", "with a push device"])
def test_the_newer_of_two_revoked_the_older_is_the_phone_again_with_its_cards(tmp_path, push):
    ctx, posts, older, waits, closes = carded(tmp_path, push)
    newer = later(ctx, 9, dt=5)
    ha_step(ctx)
    due = poll(ctx, item_id="qna:cccccccccccc")
    ha_step(ctx)
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)   # the phone's pairing: its nonces go
    assert nonce_states(ctx, waits["tag"]) == {"void": 3}
    leave(ctx, closes["id"])
    ha_step(ctx, 5)
    assert ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == older   # the older is the phone again
    assert said(posts[2:]) == [("notify", waits["tag"], 4),             # the waiting card again, its buttons working
                               ("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]
    assert posts[2]["level"] == "passive" and nonce_states(ctx, waits["tag"]) == {"void": 3, "unused": 3}
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    ha_step(ctx, 20)
    assert said(posts[5:]) == [("notify", due["tag"], 4)]              # and what waited was not settled
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == 6 and ctx.notifier.sender.queued() == [] and meta_get(ctx.db, "ha_phone_cards") is None


def test_the_newer_of_two_revoked_while_the_gateway_was_stopped_is_followed_at_the_start_with_no_turning_on(tmp_path):
    ctx, posts, older, waits, closes = carded(tmp_path, True)
    since = meta_get(ctx.db, "ha_on_since")
    newer = later(ctx, 9, dt=5)
    ha_step(ctx)
    due = poll(ctx, item_id="qna:cccccccccccc")
    ha_step(ctx)
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)   # `agent-inbox revoke`, with no gateway
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post, push=ctx.notifier.push)
    assert policy.phone_moved(ctx, ctx.notifier.on_device()) and not policy.on_with(ctx.db, older)
    ctx.notifier.at_start(ctx.clock.now())
    ha_step(ctx, 5); ha_step(ctx, 20)
    assert meta_get(ctx.db, "ha_on_device") == older and meta_get(ctx.db, "ha_on_since") == since
    assert sorted(said(posts[2:])) == sorted([("notify", item["tag"], 4) for item in (waits, closes, due)])
    assert [post["level"] for post in posts[2:4]] == ["passive", "passive"]     # the two cards again, then the due


@pytest.mark.parametrize("other", ["a key that holds an id", "another name's device", "the store has it off"])
def test_a_change_of_device_that_is_no_move_of_the_phone_is_a_turning_on_as_it_was(tmp_path, other):
    ctx, posts, older, waits, closes = carded(tmp_path, False)
    newer = later(ctx, 9, dt=5)
    if other == "a key that holds an id":
        ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=newer))
    elif other == "another name's device":
        with txn(ctx.db):
            ctx.db.execute("UPDATE devices SET name = 'Tablet Safari' WHERE device_id = ?", (older,))
    else:
        with txn(ctx.db):
            ctx.db.execute("DELETE FROM meta WHERE key = 'ha_on_since'")
    assert ctx.notifier.on_device() == newer
    assert not any(policy.phone_moved(ctx, device) for device in (newer, older, "push", None))
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_on_since") == repr(ctx.clock.now()) and meta_get(ctx.db, "ha_on_device") == newer
    stand = other == "the store has it off"     # the same name after a time off; else another phone, as it was
    assert notification(ctx.db, waits["tag"])["result"] == ("sent" if stand else "cleared") and len(posts) == 2


def test_the_phones_cards_are_kept_through_push_alone_however_long_and_through_a_restart(tmp_path):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, True)
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx)
    kept = json.loads(meta_get(ctx.db, "ha_phone_cards"))
    assert kept == {"name": NAME, "at": ctx.clock.now(), "cards": {waits["tag"]: "sent", closes["tag"]: "sent"}}
    leave(ctx, closes["id"])
    ha_step(ctx, 3600); ha_step(ctx, 86400)
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post, push=ctx.notifier.push)
    ctx.notifier.at_start(ctx.clock.now())                              # the gateway started again meanwhile
    ha_step(ctx, 5)
    assert len(posts) == 2 and meta_get(ctx.db, "ha_phone_cards") is not None
    enrol_web(ctx, 9, NAME)
    ha_step(ctx, 5)
    assert said(posts[2:]) == [("notify", waits["tag"], 4), ("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]
    assert meta_get(ctx.db, "ha_phone_cards") is None


def test_a_card_closed_by_its_own_tap_before_the_revocation_is_not_withdrawn_at_the_pairing_made_again(tmp_path):
    ctx, posts, the_phone = named(tmp_path, push=True)
    notice = Notices(ctx).once("reconcile", ctx.clock.now(), n=2)       # a card with Mark read
    waits = poll(ctx)
    ha_due(ctx)
    read = next(button["id"] for post in posts if post["tag"] == notice["tag"]
                for button in post["buttons"] if button["kind"] == "read")

    async def go():
        async with client_for(build_app(ctx)) as c:
            assert (await tap(c, read)).status == 202

    run(go())
    ha_step(ctx, 5)
    assert len(posts) == 2 and notification(ctx.db, notice["tag"])["result"] == "sent"   # its own close: nothing sent
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx, 5)
    enrol_web(ctx, 9, NAME)
    ha_step(ctx, 5); ha_step(ctx, 60)
    assert said(posts[2:]) == [("notify", waits["tag"], 4)]             # and nothing for the card John closed himself
    assert notification(ctx.db, notice["tag"])["result"] == "sent"      # its row as it stood


@pytest.mark.parametrize("now_named", ["another name", "a device id"])
def test_under_another_name_or_an_id_the_cards_are_another_phones_and_nothing_is_sent(tmp_path, now_named):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, True)
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_phone_cards") is not None
    other = enrol_web(ctx, 9, "Tablet Safari")
    key = "Tablet Safari" if now_named == "another name" else other
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=key))      # gateway.toml changed: a restart
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post, push=ctx.notifier.push)
    ctx.notifier.at_start(ctx.clock.now())
    ha_step(ctx, 5)
    leave(ctx, closes["id"]); ha_step(ctx, 5); ha_step(ctx, 3600)
    assert meta_get(ctx.db, "ha_on_device") == other and len(posts) == 2
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["cleared", "cleared"]
    assert meta_get(ctx.db, "ha_phone_cards") is None                   # forgotten: they were never this phone's


def test_a_name_changed_with_home_assistant_alone_is_another_phone_as_it_was(tmp_path):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, False)
    other = enrol_web(ctx, 9, "Tablet Safari")
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone="Tablet Safari"))
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)
    ctx.notifier.at_start(ctx.clock.now())
    ha_step(ctx, 5)
    on = ctx.clock.now()
    leave(ctx, closes["id"]); ha_step(ctx, 5); ha_step(ctx, 3600)
    assert meta_get(ctx.db, "ha_on_device") == other and len(posts) == 2
    assert [(row["result"], row["cleared_at"]) for row in ctx.db.execute("SELECT * FROM notifications")] == [
        ("cleared", on)] * 2
    assert {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")} == {"void"}


def test_where_the_key_holds_an_id_a_pairing_made_again_beside_a_push_device_is_as_it_was_built(tmp_path):
    # The scoped re-review's probe of M1, kept as it found it: an id names one device, and its successor is named by
    # a change of gateway.toml and a restart, after the revocation was a turning on by push alone.
    ctx, posts, (mac,) = push_ctx(tmp_path, ha=True)
    the_phone = ctx.cfg.ha.iphone
    waits = poll(ctx)
    ha_due(ctx)
    assert len(posts) == 1 and notification(ctx.db, waits["tag"])["result"] == "sent"
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=the_phone)
    ha_step(ctx)
    assert meta_get(ctx.db, "ha_on_device") == "push" and meta_get(ctx.db, "ha_phone_cards") is None
    again = enrol_web(ctx, 8, "The phone")
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=again))
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post, push=ctx.notifier.push)
    ctx.notifier.at_start(ctx.clock.now())
    ha_step(ctx, 5); ha_step(ctx, 30); ha_step(ctx, 3600)
    assert meta_get(ctx.db, "ha_on_device") == again
    assert len(posts) == 1 and notification(ctx.db, waits["tag"])["result"] == "cleared"


def test_under_a_name_the_platform_of_either_pairing_is_not_asked(tmp_path):
    # Where the key holds an id, a native pairing revoked is a lost phone's and its successor another iPhone (M1 of
    # the whole-branch review, as narrowed). A name says more: whichever device carries it is the phone.
    ctx, posts = ha_ctx(tmp_path)
    native = ctx.cfg.ha.iphone                                          # `enrol`'s device, named iPhone by itself
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone="iPhone"))
    waits = poll(ctx)
    ha_due(ctx)
    assert len(posts) == 1 and meta_get(ctx.db, "ha_on_device") == native   # the same device: no turning on
    revoke_device(ctx.db, native, "terminal", ctx.clock.now(), ha_iphone="iPhone")
    ha_step(ctx)
    as_loopback(ctx)
    again = enrol_web(ctx, 9, "iPhone")                                 # a browser, under the name the iPhone had
    ha_step(ctx, 5)
    assert meta_get(ctx.db, "ha_on_device") == again and said(posts[1:]) == [("notify", waits["tag"], 4)]
    assert notification(ctx.db, waits["tag"])["result"] == "sent"


def test_a_row_that_was_written_since_it_was_ended_is_left_as_it_is_at_the_pairing_made_again(tmp_path):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, True)
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx)
    ctx.clock.t += 5
    with txn(ctx.db):                                                   # as an item that arrives again and joins does
        policy.join_summary(ctx, None, get_item(ctx.db, waits["id"]), ctx.clock.now())
    enrol_web(ctx, 9, NAME)
    ha_step(ctx, 5); ha_step(ctx, 60)
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["summarized", "sent"]
    assert said(posts[2:]) == [("notify", closes["tag"], 4)]           # the other card, and nothing over the join


# I-1 of the review of the phone by its name: the revocation of the phone's pairing dropped Home Assistant's queue as
# it stood, and under "the same name is the same phone" nothing made good what the drop took. Home Assistant is
# failing in each of these when the pairing is revoked, so that something is still queued for it.

async def refuse(body):
    raise NotAccepted("connect")


def test_a_first_notification_queued_when_the_newer_of_two_is_revoked_goes_when_home_assistant_answers(tmp_path):
    ctx, posts, older = named(tmp_path)
    newer = later(ctx, 9, dt=5)
    ha_step(ctx)
    good, ctx.notifier.sender.post = ctx.notifier.sender.post, refuse
    item = poll(ctx)
    ha_due(ctx)                                                         # due, and its post not accepted
    assert [(row["tag"], row["what"], row["attempts"]) for row in ctx.notifier.sender.queued()] == [
        (item["tag"], "item", 1)]
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)   # the older is the phone again
    assert len(ctx.notifier.sender.queued()) == 1 and nonce_states(ctx, item["tag"]) == {"void": 3}
    ctx.notifier.sender.post = good                                     # Home Assistant answers again
    ha_step(ctx, 1); ha_step(ctx, 5)
    assert said(posts) == [("notify", item["tag"], 4)] and meta_get(ctx.db, "ha_on_device") == older
    assert nonce_states(ctx, item["tag"]) == {"void": 3, "unused": 3}   # with buttons of its own attempt
    assert get_item(ctx.db, item["id"])["notified"]["result"] == "sent"
    ha_step(ctx, 60); ha_step(ctx, 3600)
    assert len(posts) == 1 and ctx.notifier.sender.queued() == []


def test_a_withdrawal_queued_when_the_newer_of_two_is_revoked_is_made_when_home_assistant_answers(tmp_path):
    ctx, posts, older, waits, closes = carded(tmp_path, False)
    newer = later(ctx, 9, dt=5)
    ha_step(ctx)
    good, ctx.notifier.sender.post = ctx.notifier.sender.post, refuse
    leave(ctx, closes["id"])
    ha_step(ctx, 1)                                                     # the line and the clear are queued, not taken
    assert [(row["tag"], row["what"]) for row in ctx.notifier.sender.queued()] == [
        (closes["tag"], "replacement"), (closes["tag"], "clear")]
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ctx.notifier.sender.post = good
    ha_step(ctx, 1); ha_step(ctx, 5)
    assert said(posts[2:]) == [("notify", closes["tag"], 0), ("clear", closes["tag"], 0),   # the closed card goes
                               ("notify", waits["tag"], 4)]             # and the waiting one has buttons that work
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    ha_step(ctx, 60); ha_step(ctx, 3600)
    assert len(posts) == 5 and ctx.notifier.sender.queued() == []


@pytest.mark.parametrize("push", [False, True], ids=["Home Assistant alone", "with a push device"])
def test_a_withdrawal_queued_when_the_one_phone_is_revoked_is_made_at_the_pairing_made_again(tmp_path, push):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, push)
    good, ctx.notifier.sender.post = ctx.notifier.sender.post, refuse
    leave(ctx, closes["id"])
    ha_step(ctx, 1)
    assert [(row["tag"], row["what"]) for row in ctx.notifier.sender.queued()] == [
        (closes["tag"], "replacement"), (closes["tag"], "clear")]
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)   # no phone is left
    assert ctx.notifier.sender.queued() == []                           # nothing is sent to a phone that is revoked
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals WHERE item_id = ?", (closes["id"],)).fetchone()[0] is None
    ctx.notifier.sender.post = good
    ha_step(ctx, 5)
    assert len(posts) == 2
    again = later(ctx, 9)
    ha_step(ctx); ha_step(ctx, 5)
    assert meta_get(ctx.db, "ha_on_device") == again
    assert sorted(said(posts[2:4])) == sorted([("notify", waits["tag"], 4), ("notify", closes["tag"], 0)])
    assert said(posts[4:]) == [("clear", closes["tag"], 0)]             # the withdrawal that was dropped, made again
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    ha_step(ctx, 60); ha_step(ctx, 3600)
    assert len(posts) == 5 and ctx.notifier.sender.queued() == []


def test_under_an_id_the_revocation_drops_the_queue_as_it_stood_as_it_did(tmp_path):
    ctx, posts = ha_ctx(tmp_path)
    key = ctx.cfg.ha.iphone
    closes = poll(ctx)
    ha_due(ctx)
    ctx.notifier.sender.post = refuse
    leave(ctx, closes["id"])
    ha_step(ctx, 1)
    stamped = ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()[0]
    revoke_device(ctx.db, key, "terminal", ctx.clock.now(), ha_iphone=key)
    assert ctx.notifier.sender.queued() == [] and stamped is not None
    assert ctx.db.execute("SELECT closed_at FROM ha_arrivals").fetchone()[0] == stamped     # the drop's own, no more
    assert meta_get(ctx.db, "ha_cards_owed") is None


# M-3 of the same review: nothing failed where a start no longer took up the queues after a move made while the
# gateway was stopped. Home Assistant's queue is empty then, so it is the push devices' rows that show it.

def test_a_start_after_a_move_made_while_stopped_takes_up_the_push_devices_queues(tmp_path):
    ctx, posts, older, waits, closes = carded(tmp_path, True)
    (mac,) = ctx.notifier.push.devices()
    newer = later(ctx, 9, dt=5)
    ha_step(ctx)
    with txn(ctx.db):                                                   # a message of the Mac's that waits its turn
        ctx.notifier.push.enqueue(mac, waits["tag"], "item", ctx.clock.now(), level="passive", decision=99,
                                  counts=False)
        ctx.db.execute("UPDATE push_queue SET next_at = ?", (ctx.clock.now() + 600,))
    revoke_device(ctx.db, newer, "terminal", ctx.clock.now(), ha_iphone=NAME)   # with no gateway: the older again
    ctx.notifier = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post, push=ctx.notifier.push)
    start = ctx.clock.now()
    ctx.notifier.at_start(start)
    assert [row["next_at"] for row in ctx.notifier.push.queued(mac)] == [start]     # due at the start, as at any
    assert meta_get(ctx.db, "ha_on_device") == newer                    # the store follows at the first step
