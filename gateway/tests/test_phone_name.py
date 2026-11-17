"""The phone by its pairing's name (John's decision of 2026-11-17; C7.6, C7.7, C7.8, C6.1, C10.1; CC-95).

gateway.toml's `ha_iphone` names the phone by its device id, as it did, or by the name of its pairing, and then
whichever active device carries that name is the phone: in the web mode the phone is a browser's pairing, a browser
loses its pairing now and then, and the pairing made again has another id, which a key that held an id would have
to follow by a change of configuration at every re-pairing. Each test stands on a context in the web mode whose
`ha_iphone` is the name `Phone Safari` (`named`), with Home Assistant alone or beside a push device, or on the
terminal's commands over a state directory whose gateway.toml holds that name; time is the context's clock."""
import dataclasses
import json
import logging
from dataclasses import replace

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.cli import main
from agent_inbox.config import load_config
from agent_inbox.health import NOTIFIER_OFF, Health, Notices
from agent_inbox.notify import policy
from agent_inbox.notify.notifier import Notifier
from agent_inbox.pairing import confirm_pairing, phone, phone_id, phones, revoke_device, roster
from agent_inbox.store import get_item, meta_get, notification, open_store, txn
from agent_inbox.vocab import PHONE_REVOKED
from tests.helpers import (HA_SECRET_SHA256, as_loopback, client_for, enrol_web, ha_ctx, ha_due, ha_step, poll,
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


def logged(caplog, event="notifier.phone_ambiguous"):
    """The gateway's log lines of `event`, each as its fields."""
    lines = [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]
    return [{name: value for name, value in line.items() if name != "at"} for line in lines if line["event"] == event]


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


def test_two_active_devices_of_the_name_are_no_phone_and_the_log_says_so_once_a_start_or_change(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, first = named(tmp_path)
    assert logged(caplog) == []
    second = enrol_web(ctx, 9, NAME)
    assert len(phones(ctx.db, NAME)) == 2 and phone(ctx.db, NAME) is None and phone_id(ctx.db, NAME) is None
    poll(ctx)
    ha_due(ctx); ha_step(ctx, 60)
    ctx.notifier.health(ctx.clock.now())
    assert posts == [] and not ctx.notifier.on()                        # off, as with no active device of the name
    two = dict(zip(("device_1", "device_2"), sorted((first, second))))
    assert logged(caplog) == [{"event": "notifier.phone_ambiguous", "count": 2, **two}]    # once, by ids alone
    assert NAME not in "".join(record.getMessage() for record in caplog.records)
    third = enrol_web(ctx, 10, NAME)                                    # a change: said again, with the three
    ha_step(ctx); ha_step(ctx, 5)
    three = dict(zip(("device_1", "device_2", "device_3"), sorted((first, second, third))))
    assert logged(caplog)[1:] == [{"event": "notifier.phone_ambiguous", "count": 3, **three}]
    for device in (first, second):                                      # read between the two: three, two, one
        revoke_device(ctx.db, device, "terminal", ctx.clock.now(), ha_iphone=NAME)
        ha_step(ctx, 5)
    assert ctx.notifier.on_device() == third
    assert [line["count"] for line in logged(caplog)] == [2, 3, 2]      # the two left of three were a change
    fourth = enrol_web(ctx, 11, NAME)
    ha_step(ctx, 5); ha_step(ctx, 5)
    assert [line["count"] for line in logged(caplog)] == [2, 3, 2, 2]   # ambiguous anew after one: said anew
    again = Notifier(ctx, ctx.notifier.hook, post=ctx.notifier.sender.post)     # a start: said once more
    assert not again.ha_on() and not again.ha_on()
    assert len(logged(caplog)) == 5 and logged(caplog)[-1] == logged(caplog)[-2]
    assert set(logged(caplog)[-1].values()) >= {third, fourth}


def test_two_became_one_after_the_first_line_is_a_change_that_is_said(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts, first = named(tmp_path)
    second, third = enrol_web(ctx, 9, NAME), enrol_web(ctx, 10, NAME)
    ha_step(ctx)
    revoke_device(ctx.db, first, "terminal", ctx.clock.now(), ha_iphone=NAME)
    ha_step(ctx)
    assert [line["count"] for line in logged(caplog)] == [3, 2]       # another set of devices: another line
    assert set(logged(caplog)[-1].values()) >= {second, third} and first not in logged(caplog)[-1].values()


def test_an_id_names_its_device_as_it_did_whatever_names_the_roster_holds(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx, posts = ha_ctx(tmp_path)
    as_loopback(ctx)
    first, second = enrol_web(ctx, 8, NAME), enrol_web(ctx, 9, NAME)
    ctx.cfg = replace(ctx.cfg, ha=replace(ctx.cfg.ha, iphone=second))
    assert ctx.cfg.ha.phone_name is None
    assert [device["device_id"] for device in phones(ctx.db, second)] == [second] and phone_id(ctx.db, second) == second
    assert ctx.notifier.ha_on() and ctx.notifier.on_device() == second and logged(caplog) == []
    revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=second)
    assert not ctx.notifier.ha_on() and phones(ctx.db, second) == []    # the other device of its name is not it
    assert phone_id(ctx.db, second) == second                           # the id the key names, active or not
    assert phones(ctx.db, None) == [] and phone(ctx.db, None) is None and phone_id(ctx.db, None) is None


# Ruling 3: one resolution, read at each use by the notifier, the intake, health and the revocation.

def test_the_intake_takes_a_tap_for_the_one_device_of_the_name_and_refuses_ha_device_otherwise(tmp_path):
    ctx, posts, the_phone = named(tmp_path)
    launched = launcher(ctx)
    item = poll(ctx, **YES_NO)
    ha_due(ctx)
    yes = press(posts[-1], "1")

    async def go():
        async with client_for(build_app(ctx)) as c:
            assert await code_of(tap(c, yes, user_id="stranger")) == (403, "ha_user", False)
            second = enrol_web(ctx, 9, NAME)                            # two of the name: no phone
            assert await code_of(tap(c, yes)) == (403, "ha_device", False)
            revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=NAME)
            assert (await tap(c, yes)).status == 202                    # one again: taken, and typed as the phone's
            await until(lambda: not ctx.ha_tasks, timeout=60)
            revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
            assert await code_of(tap(c, yes)) == (403, "ha_device", False)      # none: no phone
    run(go())
    records = ha_answers(ctx)
    assert [(record["verdict"], record["iphone"]) for record in records] == [
        ("ha_user", None), ("ha_device", None), ("accepted", the_phone), ("ha_device", None)]
    assert len(launched) == 1 and list(ctx.switches._typed) == [the_phone]  # the buckets of the device that is it
    assert NAME not in json.dumps(records)                              # an id, and never the name's text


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


def test_health_names_the_device_that_is_the_phone_now_and_is_null_with_none_and_with_two(tmp_path):
    ctx, posts, first = named(tmp_path, push=True)
    device = lambda: Health(ctx).snapshot(ctx.clock.now())["notifier"]["device"]
    state = lambda: ctx.notifier.health(ctx.clock.now())["state"]
    assert (device(), state()) == (NAME, "ok")
    second = enrol_web(ctx, 9, NAME)
    assert (device(), state()) == (None, "off")                         # two: Home Assistant's own state is off
    revoke_device(ctx.db, first, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert (device(), state()) == (NAME, "ok")                          # the pairing made again: the same name
    assert second not in json.dumps(ctx.notifier.health(ctx.clock.now()))   # and nothing else of the device
    revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert (device(), state()) == (None, "off")


def test_the_revocation_of_the_device_that_is_the_phone_voids_the_nonces_and_drops_the_queue(tmp_path):
    ctx, posts, the_phone = named(tmp_path)
    mac = enrol_web(ctx, 9, "Mac Safari")
    item = poll(ctx)
    ha_due(ctx)
    states = lambda: {row["state"] for row in ctx.db.execute("SELECT state FROM ha_nonces")}
    revoke_device(ctx.db, mac, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert states() == {"unused"}                                       # no other device's revocation
    second = enrol_web(ctx, 10, NAME)
    revoke_device(ctx.db, second, "terminal", ctx.clock.now(), ha_iphone=NAME)
    assert states() == {"unused"}                                       # nor one of two of the name: neither is it
    leave(ctx, item["id"])
    ctx.notifier.sender.enqueue(item["tag"], "clear", ctx.clock.now())
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)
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


def test_pairs_offer_under_a_name_leaves_nothing_alarming_once_the_new_pairing_is_the_phone(tmp_path, monkeypatch,
                                                                                         capsys):
    db, cfg = at_the_terminal(tmp_path)
    qrencode_on_path(tmp_path, monkeypatch, 'printf ""')
    old, *_ = paired(tmp_path, monkeypatch, capsys, db, cfg, 1)
    db.execute("INSERT INTO ha_nonces (hash, item_id, tag, choice, kind, auth, destructive, display_digest, issued_at, "
               "expires_at, state) VALUES ('h', 'qna:aaaaaaaaaaaa', 't', 'a', 'answer', 0, 0, 'd', 0, 600, 'unused')")
    new, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 4, typed="y\ny\n")
    assert (status, err) == (0, "") and out.endswith(f"revoked {old}\n")    # the new pairing is the phone: no line
    assert phone(db, NAME)["device_id"] == new
    # while both were active neither was the phone, so the older one's revocation was no revocation of the phone
    assert [row["state"] for row in db.execute("SELECT state FROM ha_nonces")] == ["unused"]
    # the other order, revoke and then pair: the line at the revocation, and nothing at the pairing after it
    assert main(["--state-dir", str(tmp_path), "revoke", new]) == 0
    assert capsys.readouterr().err == PHONE_REVOKED["name"].format(id=new, name=NAME) + "\n"
    assert [row["state"] for row in db.execute("SELECT state FROM ha_nonces")] == ["void"]
    newest, status, out, err = paired(tmp_path, monkeypatch, capsys, db, cfg, 5)
    assert (status, err) == (0, "") and phone(db, NAME)["device_id"] == newest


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
def test_paired_again_and_the_older_entry_revoked_as_pair_offers_the_phone_keeps_what_waits(tmp_path, push):
    ctx, posts, the_phone, waits, closes = carded(tmp_path, push)
    again = enrol_web(ctx, 9, NAME)                                     # `pair`: two of the name, so no phone
    ha_step(ctx)
    assert not ctx.notifier.ha_on() and ctx.notifier.on() is push
    leave(ctx, closes["id"])
    ha_step(ctx, 5)
    revoke_device(ctx.db, the_phone, "terminal", ctx.clock.now(), ha_iphone=NAME)   # its offer: the older entry
    ha_step(ctx, 5)
    assert ctx.notifier.ha_on() and meta_get(ctx.db, "ha_on_device") == again and len(posts) >= 4
    withdrawn = [("notify", closes["tag"], 0), ("clear", closes["tag"], 0)]
    if push:    # the turning on by push alone voided the card's buttons: the waiting item is given its card again
        assert said(posts[2:]) == [("notify", waits["tag"], 4), *withdrawn]
        assert nonce_states(ctx, waits["tag"]) == {"void": 3, "unused": 3}
    else:       # the notifier was only off: the card on the phone still works, and nothing is sent for it
        assert said(posts[2:]) == withdrawn and nonce_states(ctx, waits["tag"]) == {"unused": 3}
    assert [notification(ctx.db, item["tag"])["result"] for item in (waits, closes)] == ["sent", "cleared"]
    ha_step(ctx, 30); ha_step(ctx, 3600)
    assert len(posts) == (5 if push else 4) and ctx.notifier.sender.queued() == []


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
