import asyncio, dataclasses, fcntl, hashlib, io, json, logging, os, re, runpy, stat, subprocess, sys, time, tomllib
import traceback, types
from contextlib import closing
from logging.handlers import RotatingFileHandler
from pathlib import Path
import pytest
from agent_inbox import cli, ids
from agent_inbox.config import (HA_KEYS, HaConfig, load_config, ensure_state_dir, load_tag_key, load_webhook,
                                parse_webhook)
from agent_inbox.config import DEV_AGENT_DECK, DEV_AGENT_MAIL, HA_OPTIONS, KEYS, load_config, ensure_state_dir, load_tag_key
from agent_inbox.config import WEB_KEYS
from agent_inbox.clock import Clock, FakeClock, ts, parse_ts, is_timestamp, local_hhmm, local_hhmmss, utc_hhmm
from agent_inbox.clock import CARRIED_FROM, CARRIED_BEFORE, carried, zoned_seconds
from agent_inbox.logrule import setup_logging, log_event, safe_value
from agent_inbox.cli import main
from agent_inbox.store import open_store
from tests.helpers import run

GATEWAY = Path(__file__).resolve().parents[1]

def write_toml(d, text='lan = "192.168.1.20"\nwg = "10.6.0.1"\n'):
    (d / "gateway.toml").write_text(text)

def plain(text):
    return re.sub(r"\x1b\[[0-9;]*m", "", text)  # Python 3.14's argparse colours help when FORCE_COLOR is set

@pytest.fixture(autouse=True)
def pristine_logging():
    root = logging.getLogger()
    level = root.level
    yield
    logger = logging.getLogger("agent_inbox")
    for handler in list(logger.handlers):
        logger.removeHandler(handler)
        root.removeHandler(handler)  # setup_logging gives the root logger its handler too (Task 38's ruling, in 40c)
        handler.close()
    logger.setLevel(logging.NOTSET)
    logger.propagate = True
    root.setLevel(level)
    logging.getLogger("aiohttp.access").disabled = False

def test_config_values_and_paths(tmp_path):
    write_toml(tmp_path)
    cfg = load_config("prod", state_dir=tmp_path)
    assert (cfg.port, cfg.lan, cfg.wg, cfg.tz, cfg.name, cfg.factor) == (
        7443, "192.168.1.20", "10.6.0.1", "America/Los_Angeles", "hera", "localauth")
    assert cfg.store_path == tmp_path / "inbox.sqlite3"
    assert cfg.kill_switch_path == tmp_path / "WRITES-DISABLED"
    assert cfg.conductor_dir == Path.home() / ".local/share/agent-deck/conductor"
    assert cfg.conductor_python == cfg.conductor_dir / "venv/bin/python3"
    assert cfg.positron_hosts == ()
    dev = load_config("dev", state_dir=tmp_path)
    assert (dev.env, dev.port, dev.factor) == ("dev", 7444, "none")

@pytest.mark.parametrize("lan,wg", [("0.0.0.0", "10.6.0.1"), ("192.168.1.20", "fe80::1"), ("hera", "10.6.0.1")])
def test_config_refuses_anything_but_two_unicast_ipv4(tmp_path, lan, wg):
    write_toml(tmp_path, f'lan = "{lan}"\nwg = "{wg}"\n')
    with pytest.raises(ValueError):
        load_config("prod", state_dir=tmp_path)

def test_state_dir_mode_and_dev_tag_key(tmp_path):
    d = tmp_path / "s"; d.mkdir(mode=0o755); write_toml(d)
    cfg = load_config("dev", state_dir=d)
    ensure_state_dir(cfg)
    assert stat.S_IMODE(d.stat().st_mode) == 0o700
    key = load_tag_key(cfg)
    assert len(key) == 32 and load_tag_key(cfg) == key
    assert stat.S_IMODE((d / "tag.key").stat().st_mode) == 0o600

def test_prod_tag_key_reads_the_keychain_once(tmp_path):
    write_toml(tmp_path)
    calls = []
    def fake_run(argv, **kw):
        calls.append(argv)
        class R: returncode = 0; stdout = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=\n"
        return R()
    assert load_tag_key(load_config("prod", state_dir=tmp_path), run=fake_run) == bytes(range(32))
    assert calls == [["/usr/bin/security", "find-generic-password", "-s", "agent-inbox-tag-key", "-w"]]

def test_timestamps_and_local_lines():
    assert ts(1794090005.123) == "2026-11-07T22:20:05.123Z"
    assert parse_ts("2026-11-07T22:20:05.123Z") == 1794090005.123
    assert local_hhmm(1794090005.0, "America/Los_Angeles") == "14:20"
    assert utc_hhmm(1794090005.0) == "22:20"

# M3 of the dashboard's whole-branch review: a reader keeps only a time that C0.3 can carry.

def test_a_time_is_carried_from_1970_to_the_end_of_9998_and_every_such_time_can_be_written():
    import datetime as dt
    assert CARRIED_FROM == 0.0 and CARRIED_BEFORE == dt.datetime(9999, 1, 1, tzinfo=dt.UTC).timestamp() == 253370764800.0
    for t in (0, 0.0, 0.0004, 1794090005.123, CARRIED_BEFORE - 1, CARRIED_BEFORE - 0.0006, CARRIED_BEFORE - 0.0001):
        assert carried(t) == t and is_timestamp(ts(t)) and len(utc_hhmm(t)) == 5
        assert all(len(local_hhmm(t, zone)) == 5 for zone in ("America/Los_Angeles", "Pacific/Kiritimati", "Etc/GMT+12"))
    assert ts(CARRIED_BEFORE - 0.0006) == "9998-12-31T23:59:59.999Z" and ts(0.0004) == "1970-01-01T00:00:00.000Z"
    for t in (-0.001, -1, -62135596800.0, CARRIED_BEFORE, 1.79e12, 253402300800.0, 10 ** 400, -10 ** 400,
              float("inf"), float("-inf"), float("nan"), None, True, "1794090005", [0.0]):
        assert carried(t) is None

@pytest.mark.parametrize("text,seconds", [
    ("2026-11-07T03:12:41Z", 1794021161.0), ("2026-11-06T19:15:08.61824-08:00", 1794021308.61824),
    ("2026-11-06T19:15:08-08:00", 1794021308.0), ("1970-01-01T00:00:00Z", 0.0), ("1970-01-01T14:00:00+14:00", 0.0),
    ("9998-12-31T23:59:59Z", 253370764799.0), ("9998-12-31T11:59:59-12:00", 253370764799.0),
    ("2026-11-06T19:15:08", None), ("yesterday", None), ("", None), (None, None), (1794021308, None),
    ("1969-12-31T23:59:59Z", None), ("0001-01-01T00:00:00Z", None), ("0001-01-01T00:00:00+14:00", None),
    ("9999-01-01T00:00:00Z", None), ("9999-12-31T23:59:59Z", None), ("9999-12-31T23:59:59-12:00", None)])
def test_an_iso_time_is_read_only_with_its_offset_and_only_where_it_is_carried(text, seconds):
    assert zoned_seconds(text) == seconds
    assert seconds is None or is_timestamp(ts(seconds))

def test_log_event_keeps_ids_and_hashes_everything_else(tmp_path):
    setup_logging(tmp_path / "gateway.log")
    log_event("answer.accepted", item="qna:2b3b5c56de32", device="7c1e2b9a40d3",
              state="held", count=3, text="Push the fix?")
    raw = (tmp_path / "gateway.log").read_text()
    line = json.loads(raw.splitlines()[-1])
    assert (line["event"], line["item"], line["device"], line["state"], line["count"]) == (
        "answer.accepted", "qna:2b3b5c56de32", "7c1e2b9a40d3", "held", 3)
    assert line["text"] == {"len": 13, "sha256": hashlib.sha256(b"Push the fix?").hexdigest()}
    assert "Push" not in raw

def test_cli_help_exits_zero():
    with pytest.raises(SystemExit) as exc:
        main(["--help"])
    assert exc.value.code == 0

# Beyond the brief's nine: the rules that later tasks lean on.

def test_default_state_directories_and_derived_paths(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    for env, leaf in (("prod", "agent-inbox"), ("dev", "agent-inbox-dev")):
        d = tmp_path / ".local/share" / leaf
        d.mkdir(parents=True); write_toml(d)
        cfg = load_config(env)
        assert cfg.state_dir == d
        assert (cfg.tls_dir, cfg.router_copy_dir, cfg.refresh_dir, cfg.builds_dir, cfg.bin_dir, cfg.log_path) == (
            d / "tls", d / "router", d / "refresh", d / "builds", d / "bin", d / "gateway.log")
    with pytest.raises(dataclasses.FrozenInstanceError):
        cfg.port = 1

def test_optional_keys_and_their_defaults(tmp_path):
    write_toml(tmp_path)
    defaults = load_config("prod", state_dir=tmp_path)
    assert (defaults.app_repo, defaults.agent_deck, defaults.tmux_tmpdir, defaults.remote_delivery_proven) == (
        Path("/Users/johnw/src/sys/agent-inbox"), "agent-deck", None, False)
    assert defaults.agent_mail == "agent-mail"
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nname = "hera-test"\nport = 8443\ntz = "UTC"\n'
                         'positron_hosts = ["andoria-08", "andoria-t2"]\nconductor_dir = "~/conductor"\n'
                         'app_repo = "/srv/agent-inbox"\nagent_deck = "/opt/bin/agent-deck"\nremote_delivery_proven = true\n')
    cfg = load_config("prod", state_dir=tmp_path)
    assert (cfg.name, cfg.port, cfg.tz, cfg.positron_hosts) == ("hera-test", 8443, "UTC", ("andoria-08", "andoria-t2"))
    assert cfg.conductor_dir == Path.home() / "conductor"
    assert cfg.conductor_python == cfg.conductor_dir / "venv/bin/python3"
    assert (cfg.app_repo, cfg.agent_deck, cfg.remote_delivery_proven) == (
        Path("/srv/agent-inbox"), "/opt/bin/agent-deck", True)

# The dashboard's Task 6 (C3.7): `agent_mail` is the agent-mail command, gateway.toml's in production and the fixture
# fleet's stand-in in development whatever the file says, as `agent_deck` is agent-deck's.
def test_agent_mail_is_the_files_in_production_and_always_the_stand_in_in_development(tmp_path):
    write_toml(tmp_path)
    assert load_config("prod", state_dir=tmp_path).agent_mail == "agent-mail"
    assert load_config("dev", state_dir=tmp_path).agent_mail == str(DEV_AGENT_MAIL)
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nagent_mail = "/opt/bin/agent-mail"\n')
    assert load_config("prod", state_dir=tmp_path).agent_mail == "/opt/bin/agent-mail"
    dev = load_config("dev", state_dir=tmp_path)
    assert (dev.agent_mail, dev.agent_deck) == (str(DEV_AGENT_MAIL), str(DEV_AGENT_DECK))
    assert DEV_AGENT_MAIL == GATEWAY / "devbin" / "agent-mail" and DEV_AGENT_MAIL.parent == DEV_AGENT_DECK.parent

@pytest.mark.parametrize("line", ['positron_hosts = "andoria-08"', 'positron_hosts = [1]', 'remote_delivery_proven = "false"',
                                  'port = "7443"', 'port = true', 'port = 70000', 'name = 7', 'tz = false',
                                  'agent_mail = 7', 'agent_mail = ["agent-mail"]'])
def test_config_refuses_values_of_the_wrong_type(tmp_path, line):
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n' + line + "\n")
    with pytest.raises(ValueError):
        load_config("prod", state_dir=tmp_path)

@pytest.mark.parametrize("text", ['lan = "192.168.1.20"\n', 'wg = "10.6.0.1"\n', 'lan = 7\nwg = "10.6.0.1"\n',
                                  'lan = "224.0.0.1"\nwg = "10.6.0.1"\n', 'lan = "192.168.1.20"\nwg = "224.0.0.251"\n',
                                  'lan = "192.168.1.20"\nwg = "0.0.0.0"\n'])
def test_config_needs_two_unicast_addresses_that_are_named(tmp_path, text):
    write_toml(tmp_path, text)
    with pytest.raises(ValueError):
        load_config("prod", state_dir=tmp_path)

def test_config_refuses_an_unknown_environment(tmp_path):
    write_toml(tmp_path)
    with pytest.raises(ValueError):
        load_config("staging", state_dir=tmp_path)

def test_factor_is_none_in_development_and_none_in_production_only_when_named(tmp_path):
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "yubikey"\n')
    assert load_config("prod", state_dir=tmp_path).factor == "yubikey"
    assert load_config("dev", state_dir=tmp_path).factor == "none"
    # John's J80 and J81: production takes no factor where gateway.toml says so in as many words.
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "none"\n')
    assert load_config("prod", state_dir=tmp_path).factor == "none"
    # Left unsaid, production's factor is still `localauth`, never `none`.
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    assert load_config("prod", state_dir=tmp_path).factor == "localauth"
    for refused in ("touchid", "", "None", "off"):
        write_toml(tmp_path, f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "{refused}"\n')
        with pytest.raises(ValueError):
            load_config("prod", state_dir=tmp_path)
        assert load_config("dev", state_dir=tmp_path).factor == "none"

@pytest.mark.parametrize("returncode,stdout", [(44, "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=\n"), (0, "\n"),
                                               (0, "AAEC\n"), (0, "not base64 at all!\n")])
def test_prod_tag_key_refuses_a_failed_read_or_a_key_that_is_not_32_bytes(tmp_path, returncode, stdout):
    write_toml(tmp_path)
    fake_run = lambda argv, **kw: types.SimpleNamespace(returncode=returncode, stdout=stdout)
    with pytest.raises(RuntimeError) as exc:
        load_tag_key(load_config("prod", state_dir=tmp_path), run=fake_run)
    assert not stdout.strip() or stdout.strip() not in str(exc.value)

def test_prod_tag_key_gives_up_when_the_keychain_never_answers(tmp_path):
    write_toml(tmp_path)
    def hung(argv, **kw):
        raise subprocess.TimeoutExpired(argv, kw["timeout"])
    with pytest.raises(RuntimeError):
        load_tag_key(load_config("prod", state_dir=tmp_path), run=hung)

def test_dev_tag_key_that_is_not_32_bytes_is_refused(tmp_path):
    write_toml(tmp_path)
    (tmp_path / "tag.key").write_bytes(b"short")
    with pytest.raises(RuntimeError):
        load_tag_key(load_config("dev", state_dir=tmp_path))

def test_timestamps_round_to_milliseconds_and_parse_strictly():
    assert ts(0) == "1970-01-01T00:00:00.000Z"
    assert ts(1794090005.0) == "2026-11-07T22:20:05.000Z"
    assert ts(1794090005.9996) == "2026-11-07T22:20:06.000Z"
    assert parse_ts(ts(1794090005.123)) == 1794090005.123
    for bad in ("2026-11-07T22:20:05Z", "2026-11-07T22:20:05.1234Z", "2026-11-07 22:20:05.123Z",
                "2026-11-07T22:20:05.123+00:00", "2026-1-7T22:20:05.123Z", "",
                "2026-11-07T22:20:05.\u0661\u0662\u0663Z", "\u0662\u0660\u0662\u0666-11-07T22:20:05.123Z"):
        with pytest.raises(ValueError):
            parse_ts(bad)

def test_is_timestamp_takes_c03s_text_alone():
    # The one reading of C0.3's timestamps that pairing's body and the sync's query and presence share.
    assert is_timestamp(ts(1794090005.123)) and is_timestamp("2026-11-07T22:20:05.000Z")
    for bad in (None, 1794090005, 1794090005.123, b"2026-11-07T22:20:05.123Z", ["2026-11-07T22:20:05.123Z"],
                "2026-11-07T22:20:05Z", "2026-11-07", "", "2026-11-07T22:20:05.\u0661\u0662\u0663Z"):
        assert not is_timestamp(bad)

def test_local_lines_follow_the_zones_rules():
    assert local_hhmmss(1794090005.0, "America/Los_Angeles") == "14:20:05"
    assert local_hhmm(1782907200.0, "America/Los_Angeles") == "05:00"
    assert local_hhmm(1794090005.0, "UTC") == "22:20"

def test_fake_clock_stands_where_the_clock_does():
    clock = FakeClock(10.0)
    assert isinstance(clock, Clock) and clock.now() == 10.0
    clock.advance(2.5)
    assert clock.now() == 12.5
    assert abs(Clock().now() - time.time()) < 5

IDENTIFIERS = {
    "ITEM_ID": (["qna:2b3b5c56de32", "chat:48d63b54-1793914207", "stq:nix-steward:nix-4", "page:" + "a" * 32,
                 "ask:0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "menu:48d63b54-1793914207", "pipe:host-clio:2"],
                ["qna:2B3B5C56DE32", "qna:2b3b5c56de3", "chat:48d63b54", "stq:nix-4", "page:" + "a" * 31,
                 "ask:0f8e5a52-3c1d-1b8e-9a77-5d2c8e1f6b10", "pipe:Host:1", "pipe:host-clio:0", "qna:2b3b5c56de32\n"]),
    "SESSION_ID": (["48d63b54-1793914207", "a-1"], ["48d63b54", "48D63B54-1793914207", "-1"]),
    "STEWARD": (["nix-steward", "a-steward"], ["steward", "-steward", "Nix-steward", "nix-steward-"]),
    "CHANNEL": (["nix-config", "fleet", "a", "a.b-c", "a" * 64], ["-a", "a--b", "a-", "Fleet", "a" * 65, "+fleet", ""]),
    "QID": (["nix-4", "ares-1"], ["nix-0", "nix", "nix-1234567", "Nix-4"]),
    "UUID4": (["0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10"], ["0F8E5A52-3C1D-4B8E-9A77-5D2C8E1F6B10",
              "0f8e5a52-3c1d-1b8e-9a77-5d2c8e1f6b10", "0f8e5a52-3c1d-4b8e-7a77-5d2c8e1f6b10"]),
    "DEVICE_ID": (["7c1e2b9a40d3"], ["7c1e2b9a40d", "7C1E2B9A40D3", "7c1e2b9a40d3a"]),
    "KEY_ID": (["7c1e2b9a40d3.sig", "7c1e2b9a40d3.roster", "pair:" + "A" * 87],
               ["7c1e2b9a40d3", "7c1e2b9a40d3.other", "pair:" + "A" * 86]),
    "NONCE": (["IQ1fYFGJ1gIYLRsnaQhxhg"], ["IQ1fYFGJ1gIYLRsnaQhxh", "IQ1fYFGJ1gIYLRsnaQhxhgA", "IQ1fYFGJ1gIYLRsnaQhxh="]),
    "TAG": (["2805c8d5d9dfcc11"], ["2805C8D5D9DFCC11", "2805c8d5d9dfcc1"]),
    "DECISION": (["D-1", "D-123456"], ["D-0", "D-1234567", "d-1"]),
    "COMMIT": (["a" * 40], ["a" * 39, "A" * 40]),
    "OPTION_KEY": (["1", "9", "12", "A", "Z"], ["0", "100", "a", "AB", "01"]),
}

def test_ids_has_the_thirteen_c05_lines_in_order():
    assert len(IDENTIFIERS) == 13
    assert [getattr(ids, name) for name in IDENTIFIERS] == list(ids.PATTERNS)

@pytest.mark.parametrize("name", IDENTIFIERS)
def test_identifier_patterns_follow_c05(name):
    valid, invalid = IDENTIFIERS[name]
    pattern = getattr(ids, name)
    assert [v for v in valid if not pattern.fullmatch(v)] == []
    assert [v for v in invalid if pattern.fullmatch(v)] == []

@pytest.mark.parametrize("value", [None, True, False, 0, 3, -7, "qna:2b3b5c56de32", "chat:48d63b54-1793914207",
    "stq:nix-steward:nix-4", "pipe:host-clio:2", "48d63b54-1793914207", "7c1e2b9a40d3", "7c1e2b9a40d3.sig",
    "0f8e5a52-3c1d-4b8e-9a77-5d2c8e1f6b10", "2805c8d5d9dfcc11", "a" * 40, "D-12", "A", "12",
    "held", "answer.accepted", "router-drift", "z" * 40,
    "9a8b7c6d5e4f3a2b1c0d9e8f"], ids=repr)  # the last is the director's discussion id, 24 lowercase hex (C8.3)
def test_safe_value_passes_ids_codes_and_counts(value):
    assert safe_value(value)

@pytest.mark.parametrize("value", ["Push the fix?", "Held", "", "z" * 41, "1.5", "held\n", "qna:2b3b5c56de32\n",
    "qna:2B3B5C56DE32", "/Users/johnw/x", 1.5, b"abc", ["held"], {"a": 1},
    "IQ1fYFGJ1gIYLRsnaQhxhg",  # nonce-shaped: C7.5, nonces never appear in a log
    "9a8b7c6d5e4f3a2b1c0d9e8"], ids=repr)  # 23 hex: one short of a discussion id
def test_safe_value_refuses_everything_else(value):
    assert not safe_value(value)

# The dashboard's Task 6: C0.5's thirteenth identifier, the channel, is not loggable for its shape, which any lowercase
# word of up to 64 characters has, so that a code's 40 characters stay the bound on a word in the log (SEC-11).
@pytest.mark.parametrize("value", ["z" * 41, "a" * 64, "1.5", "9lives", "2026.11", "x" * 41 + ".y-z"], ids=repr)
def test_a_value_of_a_channels_shape_alone_is_not_logged_as_it_stands(value):
    assert ids.CHANNEL.fullmatch(value) and not safe_value(value)

def test_log_event_hashes_bytes_and_text_it_cannot_encode(tmp_path):
    setup_logging(tmp_path / "gateway.log")
    log_event("run.done", out=b"abc", err="bad \udc80 byte", words="na\u00efve \U0001d538", code=0)
    line = json.loads((tmp_path / "gateway.log").read_text())
    assert line["out"] == {"len": 3, "sha256": hashlib.sha256(b"abc").hexdigest()}
    assert line["err"]["len"] == 10 and len(line["err"]["sha256"]) == 64 and line["code"] == 0
    assert line["words"] == {"len": 7, "sha256": hashlib.sha256("na\u00efve \U0001d538".encode()).hexdigest()}

def test_log_event_keeps_its_own_time_and_holds_the_event_name_to_the_rule(tmp_path):
    setup_logging(tmp_path / "gateway.log")
    log_event("answer.accepted", at="2000-01-01T00:00:00.000Z")
    log_event("Push the fix?")
    first, second = [json.loads(line) for line in (tmp_path / "gateway.log").read_text().splitlines()]
    assert first["event"] == "answer.accepted" and abs(parse_ts(first["at"]) - time.time()) < 5
    assert second["event"] == {"len": 13, "sha256": hashlib.sha256(b"Push the fix?").hexdigest()}

def test_setup_logging_leaves_one_handler_and_silences_aiohttp_access(tmp_path, caplog):
    caplog.set_level(logging.INFO)
    first, second = tmp_path / "a.log", tmp_path / "b.log"
    setup_logging(first); setup_logging(second)
    logger = logging.getLogger("agent_inbox")
    assert len(logger.handlers) == 1 and isinstance(logger.handlers[0], RotatingFileHandler)
    assert (logger.handlers[0].maxBytes, logger.handlers[0].backupCount) == (10 * 1024 * 1024, 5)
    assert logging.getLogger("aiohttp.access").disabled
    log_event("check.done")
    assert first.read_text() == "" and json.loads(second.read_text())["event"] == "check.done"
    assert caplog.records == []

def test_a_failed_setup_leaves_the_log_where_it_was(tmp_path):
    setup_logging(tmp_path / "gateway.log")
    with pytest.raises(OSError):
        setup_logging(tmp_path / "no-such-directory" / "gateway.log")
    log_event("check.done")
    assert json.loads((tmp_path / "gateway.log").read_text())["event"] == "check.done"

def test_commands_register_nest_and_receive_the_config(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cli, "COMMANDS", {})
    write_toml(tmp_path)
    seen = []

    @cli.command("shout", "say a word", (("word",), {}), (("--twice",), {"action": "store_true"}))
    def shout(args, cfg):
        seen.append((args.word, args.twice, cfg.env, cfg.port, args.state_dir))
        return 3

    @cli.command("fleet up", "bring the fleet up")
    def up(args, cfg):
        return 0

    @cli.command("fleet down", "take the fleet down")
    def down(args, cfg):
        return 4

    base = ["--env", "dev", "--state-dir", str(tmp_path)]
    assert main(base + ["shout", "hello", "--twice"]) == 3
    assert seen == [("hello", True, "dev", 7444, tmp_path)]
    assert main(["--state-dir", str(tmp_path), "shout", "hi"]) == 3
    assert seen[-1] == ("hi", False, "prod", 7443, tmp_path)
    assert (main(base + ["fleet", "up"]), main(base + ["fleet", "down"])) == (0, 4)
    for incomplete in (["fleet"], [], ["unknown"]):
        with pytest.raises(SystemExit) as exc:
            main(base + incomplete)
        assert exc.value.code == 2
    capsys.readouterr()
    with pytest.raises(SystemExit):
        main(["--help"])
    listing = plain(capsys.readouterr().out)
    assert "say a word" in listing and "fleet" in listing and "--env {prod,dev}" in listing and "--state-dir PATH" in listing

def test_the_main_module_exits_with_the_commands_result(tmp_path, monkeypatch):
    monkeypatch.setattr(cli, "COMMANDS", {})
    write_toml(tmp_path)
    cli.command("probe", "a probe")(lambda args, cfg: 3)
    monkeypatch.setattr(sys, "argv", ["agent-inbox", "--env", "dev", "--state-dir", str(tmp_path), "probe"])
    with pytest.raises(SystemExit) as exc:
        runpy.run_module("agent_inbox", run_name="__main__")
    assert exc.value.code == 3

def test_run_drives_a_coroutine_to_its_result():
    async def answer():
        await asyncio.sleep(0)
        return 42
    assert run(answer()) == 42

@pytest.mark.skipif(not (GATEWAY / ".venv/bin/python").exists(), reason="the wrapper runs the venv's interpreter")
def test_wrapper_runs_the_cli_from_any_directory(tmp_path):
    wrapper = GATEWAY / "bin" / "agent-inbox"
    assert os.access(wrapper, os.X_OK)
    done = subprocess.run([str(wrapper), "--help"], cwd=tmp_path, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and plain(done.stdout).startswith("usage: agent-inbox")

# The whole-branch review's finding on bin/agent-inbox:3, with M26 and M66 (the coordinator's ruling): the wrapper
# runs Python with -P, so the caller's working directory is not put first on sys.path, and a json.py or a secrets.py
# there is never imported in place of the standard module, by the CLI or by the LaunchAgent's serve, which runs the
# same wrapper from John's home. PYTHONPATH still finds the package.
@pytest.mark.skipif(not (GATEWAY / ".venv/bin/python").exists(), reason="the wrapper runs the venv's interpreter")
def test_the_wrapper_imports_no_module_from_the_callers_directory(tmp_path):
    for name in ("json", "secrets", "tomllib"):
        (tmp_path / f"{name}.py").write_text(f"raise SystemExit('the caller\\'s {name}.py was imported')\n")
    done = subprocess.run([str(GATEWAY / "bin" / "agent-inbox"), "--help"], cwd=tmp_path, capture_output=True,
                          text=True, timeout=60)
    assert (done.returncode, done.stderr) == (0, "") and plain(done.stdout).startswith("usage: agent-inbox")
    assert "-P -m agent_inbox" in (GATEWAY / "bin" / "agent-inbox").read_text()

# M62 of the whole-branch review (the coordinator's ruling): a warning fails a test by the project's own settings, not
# only under the -W error that the reviews pass by hand, so the README's plain `pytest` holds the suite to the same
# rule.
def test_the_projects_pytest_settings_make_a_warning_an_error():
    import tomllib
    settings = tomllib.loads((GATEWAY / "pyproject.toml").read_text())["tool"]["pytest"]["ini_options"]
    assert settings["filterwarnings"] == ["error"]

# The coordinator's ruling on the whole-branch review's triage (Task 1's deferred minor): gateway.toml takes only the
# keys it lists, and any other is refused by its name, so that a misspelt key, `positron_host` for `positron_hosts`,
# fails closed rather than leaving its setting at the default; the command line says so on one line and exits 2.
@pytest.mark.parametrize("line,named", [('positron_host = ["andoria-08"]', "positron_host"), ("Port = 8443", "Port"),
                                        ('[positron]\nhosts = ["andoria-08"]', "positron"),
                                        ('lan_address = "192.168.1.21"\nfactors = "yubikey"', "factors, lan_address")])
def test_config_refuses_a_key_that_is_not_listed_by_its_name(tmp_path, line, named):
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n' + line + "\n")
    for env in ("prod", "dev"):
        with pytest.raises(ValueError) as exc:
            load_config(env, state_dir=tmp_path)
        assert str(exc.value) == f"gateway.toml: {'keys' if ',' in named else 'key'} not listed: {named}"

def test_config_takes_every_key_it_lists(tmp_path):
    write_toml(tmp_path, 'listen = "addresses"\n'
                         'lan = "192.168.1.20"\nwg = "10.6.0.1"\nname = "hera"\nport = 7443\ntz = "UTC"\n'
                         'positron_hosts = []\nfactor = "localauth"\nfactor_helper_sha256 = "' + "a" * 64 + '"\n'
                         'conductor_dir = "~/c"\napp_repo = "/srv/app"\nagent_deck = "agent-deck"\n'
                         'agent_mail = "agent-mail"\nremote_delivery_proven = false\nasks_model = "off"\n'
                         'pi_idle_send = "hold"\n')
    config = load_config("prod", state_dir=tmp_path)
    assert (config.factor_helper_sha256, config.pi_idle_send) == ("a" * 64, "hold")
    keys = set(tomllib.loads((tmp_path / "gateway.toml").read_text()))
    # every key the configuration lists, `agent_mail` among them, and no other, but the notifier's, which are whole or
    # absent together and have their own tests below (C7.6), and the web mode's three and web push's `push_contact`,
    # which stand only with `listen = "loopback"` and have theirs in tests/test_web_config.py (C0.7) and
    # tests/test_push_config.py (C7.10); and `address_per_minute`, which this file, production's, is refused for and
    # the development gateway's alone takes, with its tests in tests/test_web_config.py too (C3.1, C4.6; amended
    # for Task 6 of the parity plan)
    assert keys == KEYS - set(HA_KEYS) - set(HA_OPTIONS) - set(WEB_KEYS) - {"push_contact", "address_per_minute"}

def test_the_command_line_refuses_a_gateway_toml_with_a_key_not_listed_on_one_line(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(cli, "COMMANDS", {})
    cli.command("probe", "a probe")(lambda args, cfg: 0)
    write_toml(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\npositron_host = ["andoria-08"]\n')
    assert main(["--state-dir", str(tmp_path), "probe"]) == 2
    out = capsys.readouterr()
    assert (out.out, out.err) == ("", "agent-inbox: gateway.toml: key not listed: positron_host\n")

# The coordinator's ruling on Task 40c (in the final wave): `report --days` names its range, 1 to 3650, for any count
# out of it, a negative one included, rather than the "0 or more" of a count of another option.
@pytest.mark.parametrize("days", ["-1", "0", "3651"])
def test_report_refuses_days_out_of_its_range_by_naming_the_range(tmp_path, capsys, days):
    write_toml(tmp_path)
    with pytest.raises(SystemExit) as exc:
        main(["--state-dir", str(tmp_path), "report", "--days", days])
    assert exc.value.code == 2
    assert capsys.readouterr().err.splitlines()[-1].endswith(f"argument --days: must be 1 to 3650, not {days}")
    assert not (tmp_path / "inbox.sqlite3").exists()  # refused before anything is read


# The coordinator's rulings on the whole-branch review's triage (Task 1's and Task 11's deferred lines): a gateway.toml
# that is missing, unreadable, not TOML or refused is one line on stderr and exit 2, never a traceback, and for `serve`
# a `server.failed` line in the log first, where the log can be opened and no other gateway serves the directory; and
# `disable` and `enable` read no gateway.toml at all, the kill switch's path being the state directory's.
BROKEN = {"missing": None, "not TOML": 'lan = "192.168.1.20\n',
          "not unicast": 'lan = "192.168.1.300"\nwg = "10.6.0.1"\n', "a directory": "dir",
          # the residual round's ruling on the re-review of slice D: a file of bytes that are no UTF-8 names the file
          "not UTF-8": b'lan = "192.168.1.20"\nwg = "10.6.0.1"\nname = "\xff"\n'}


def broken_toml(tmp_path, case):
    """`tmp_path`'s gateway.toml as `case` breaks it, and the line that the command says of it."""
    path = tmp_path / "gateway.toml"
    text = BROKEN[case]
    if text == "dir":
        path.mkdir()
        return f"agent-inbox: cannot read {path}: Is a directory"
    if text is None:
        return f"agent-inbox: cannot read {path}: No such file or directory"
    if isinstance(text, bytes):
        path.write_bytes(text)
        return f"agent-inbox: {path} is not UTF-8: "  # then Python's words, which name the byte and its place
    path.write_text(text)
    if case == "not TOML":
        return f"agent-inbox: {path} is not TOML: "  # then tomllib's own words, which name the line and the column
    return "agent-inbox: gateway.toml: lan must be an IPv4 address, not '192.168.1.300'"


@pytest.mark.parametrize("case", BROKEN)
def test_a_gateway_toml_that_cannot_be_read_or_is_refused_is_one_line_and_exit_2(tmp_path, capsys, case):
    said = broken_toml(tmp_path, case)
    assert main(["--state-dir", str(tmp_path), "audit", "verify"]) == 2
    out = capsys.readouterr()
    assert out.out == "" and out.err.endswith("\n") and out.err.count("\n") == 1 and out.err.startswith(said)
    assert "Traceback" not in out.err and not (tmp_path / "inbox.sqlite3").exists()  # the command never ran


@pytest.mark.parametrize("case", BROKEN)
def test_serve_logs_a_gateway_toml_it_cannot_take_as_server_failed_before_its_line(tmp_path, monkeypatch, case):
    said = broken_toml(tmp_path, case)
    lines, logged_first = io.StringIO(), []
    def failed():
        log = tmp_path / "gateway.log"
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
    class Stderr(io.StringIO):
        def write(self, text):
            logged_first.append(failed())
            return lines.write(text)
    monkeypatch.setattr(sys, "stderr", Stderr())
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "serve"]) == 2
    assert lines.getvalue().startswith(said) and lines.getvalue().count("\n") == 1
    error = {"missing": "filenotfounderror", "not TOML": "tomldecodeerror", "not unicast": "valueerror",
             "a directory": "isadirectoryerror", "not UTF-8": "unicodedecodeerror"}[case]
    assert [(line["event"], line["error"], set(line)) for line in failed()] == [
        ("server.failed", error, {"at", "event", "error"})]
    assert logged_first and all(len(seen) == 1 for seen in logged_first)  # logged before the line on stderr


def test_serve_with_no_state_directory_or_another_serve_on_it_says_its_line_alone(tmp_path, capsys):
    missing = tmp_path / "nowhere"
    assert main(["--env", "dev", "--state-dir", str(missing), "serve"]) == 2
    said = capsys.readouterr().err
    assert said == f"agent-inbox: cannot read {missing / 'gateway.toml'}: No such file or directory\n"
    assert not missing.exists()
    lock = os.open(tmp_path / "serve.lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)  # the gateway that serves this directory: its log is its own
        assert main(["--env", "dev", "--state-dir", str(tmp_path), "serve"]) == 2
    finally:
        os.close(lock)
    assert capsys.readouterr().err.startswith("agent-inbox: cannot read ") and not (tmp_path / "gateway.log").exists()


@pytest.mark.parametrize("case", BROKEN)
def test_disable_and_enable_take_the_switch_from_the_state_directory_whatever_gateway_toml_says(tmp_path, capsys,
                                                                                               case):
    broken_toml(tmp_path, case)
    switch = tmp_path / "WRITES-DISABLED"
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "disable"]) == 0 and switch.is_file()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "enable"]) == 0 and not switch.exists()
    assert capsys.readouterr() == ("kill switch on: every write is refused until agent-inbox enable\nkill switch off\n",
                                   "")
    with closing(open_store(tmp_path / "inbox.sqlite3")) as db:
        assert [json.loads(row["body"])["on"] for row in db.execute("SELECT body FROM audit ORDER BY seq")] == [
            True, False]


# M29 of the whole-branch review (the coordinator's ruling): the store keeps the environment that made it, meta.env,
# and an opener of another environment is refused, so that `--env dev` never pairs into production's store and roster
# with development's rules, and `--env prod` never serves the development gateway's devices; the command says so in one
# line and exits 2, before anything is asked or written.
@pytest.mark.parametrize("made,opened", [("prod", "dev"), ("dev", "prod")])
def test_a_store_made_by_one_environment_is_refused_by_the_other(tmp_path, monkeypatch, capsys, made, opened):
    # a conductor of the test's own, so that no refusal that failed could lead approve-router to the live one
    write_toml(tmp_path, f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{tmp_path / "conductor"}"\n')
    assert main(["--env", made, "--state-dir", str(tmp_path), "audit", "verify"]) == 0
    capsys.readouterr()
    monkeypatch.setattr(cli, "factor_for", lambda cfg, on_mismatch=None: pytest.fail("the factor was asked for"))
    for command in (["audit", "verify"], ["pair", "--name", "iPhone"], ["revoke", "ffffffffffff"], ["devices"],
                    ["approve-router"]):
        assert main(["--env", opened, "--state-dir", str(tmp_path), *command]) == 2, command
        assert capsys.readouterr() == ("", f"agent-inbox: the store {tmp_path / 'inbox.sqlite3'} is the {made} "
                                           f"gateway's, not the {opened} gateway's: give --env {made}, or the "
                                           f"{opened} gateway's own --state-dir\n")
    with closing(open_store(tmp_path / "inbox.sqlite3", made)) as db:
        assert [row["op"] for row in db.execute("SELECT op FROM audit")] == []  # nothing was written by the other


def test_the_store_names_its_environment_from_its_making_and_one_made_unnamed_takes_its_first_namers(tmp_path):
    from agent_inbox.store import WrongEnvironment, meta_get
    with closing(open_store(tmp_path / "prod.sqlite3", "prod")) as db:
        assert meta_get(db, "env") == "prod"
    with closing(open_store(tmp_path / "unnamed.sqlite3")) as db:  # as a test's store, or one made before meta.env
        assert meta_get(db, "env") is None
    with closing(open_store(tmp_path / "unnamed.sqlite3", "dev")) as db:
        assert meta_get(db, "env") == "dev"
    with closing(open_store(tmp_path / "unnamed.sqlite3")) as db:  # an opener that names none checks nothing
        assert meta_get(db, "env") == "dev"
    with pytest.raises(WrongEnvironment):
        open_store(tmp_path / "unnamed.sqlite3", "prod")


def test_build_context_refuses_a_store_of_the_other_environment(tmp_path):
    from agent_inbox import server
    from agent_inbox.store import WrongEnvironment
    write_toml(tmp_path, 'lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    open_store(tmp_path / "inbox.sqlite3", "prod").close()  # production's store, given to the development gateway
    with pytest.raises(WrongEnvironment):
        server.build_context(load_config("dev", state_dir=tmp_path))


# M29's second half (the residual round's ruling on the re-review of slice D): `--env dev` refuses production's default
# state directory, and `--env prod` the development one, whatever names it, by one line on stderr and exit 2, before
# anything is read or made, so that neither gateway's command ever begins its work in the other's directory, the
# first store of one stamped by the other included.

def default_state_dir(home, env):
    return home / ".local/share" / {"prod": "agent-inbox", "dev": "agent-inbox-dev"}[env]


@pytest.mark.parametrize("env,other", [("dev", "prod"), ("prod", "dev")])
def test_an_environment_refuses_the_other_ones_default_state_directory_before_anything_is_made(tmp_path, monkeypatch,
                                                                                            capsys, env, other):
    monkeypatch.setenv("HOME", str(tmp_path))  # Path.home(), whose `.local/share` holds both defaults
    theirs = default_state_dir(tmp_path, other)
    refused = (f"agent-inbox: {theirs} is the {other} gateway's state directory, not the {env} gateway's: give --env "
               f"{other}, or the {env} gateway's own --state-dir\n")
    for command in (["audit", "verify"], ["serve"], ["disable"], ["enable"], ["pair", "--name", "iPhone"],
                    ["devices"]):
        assert main(["--env", env, "--state-dir", str(theirs), *command]) == 2, command
        assert capsys.readouterr() == ("", refused)
    assert not (tmp_path / ".local").exists()  # nothing made
    theirs.mkdir(parents=True)
    (tmp_path / "theirs").symlink_to(theirs)
    for named in (tmp_path / "theirs", Path(f"{theirs}/"),
                  tmp_path / ".local" / "share" / ".." / "share" / theirs.name):
        assert main(["--env", env, "--state-dir", str(named), "disable"]) == 2
        assert capsys.readouterr().err.startswith("agent-inbox: ") and not (theirs / "WRITES-DISABLED").exists()
    assert sorted(theirs.iterdir()) == []


def test_an_environments_own_default_and_any_other_directory_stay_its_own(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    for env in ("prod", "dev"):
        own = default_state_dir(tmp_path, env)
        assert cli.StatePaths.of(env, own).state_dir == own
        assert cli.StatePaths.of(env).state_dir == own
        assert cli.StatePaths.of(env, tmp_path / "elsewhere").state_dir == tmp_path / "elsewhere"


# The residual round's ruling on the re-review of slice D (M29's README sentence): `serve` checks the store's
# environment right after it takes serve.lock, before the TLS identity and the tag key, so that a serve of the other
# environment's store leaves nothing of its own there but the lock and its `server.failed` line, and never reaches
# production's keychain.

@pytest.mark.parametrize("made,opened", [("prod", "dev"), ("dev", "prod")])
def test_serve_refuses_a_store_of_the_other_environment_before_its_tls_identity_and_its_tag_key(tmp_path, monkeypatch,
                                                                                               capsys, made, opened):
    from agent_inbox import server
    def reached(*args, **kwargs):
        raise AssertionError("the serve went past the store's environment")
    monkeypatch.setattr(server, "tls_identity", reached)
    monkeypatch.setattr(server, "load_tag_key", reached)
    write_toml(tmp_path, 'lan = "127.0.0.1"\nwg = "127.0.0.1"\n')
    open_store(tmp_path / "inbox.sqlite3", made).close()
    assert main(["--env", opened, "--state-dir", str(tmp_path), "serve"]) == 1
    assert capsys.readouterr().err.startswith(f"agent-inbox serve: WrongEnvironment: the store {tmp_path}")
    logged = [json.loads(line) for line in (tmp_path / "gateway.log").read_text().splitlines()]
    assert [(line["event"], line["error"]) for line in logged] == [("server.failed", "wrongenvironment")]
    left = {path.name for path in tmp_path.iterdir() if not path.name.startswith("inbox.sqlite3-")}  # WAL's files
    assert left == {"gateway.log", "gateway.toml", "inbox.sqlite3", "serve.lock"}  # no tls/, no tag.key


@pytest.mark.parametrize("made,opened", [("prod", "dev"), ("dev", "prod")])
def test_disable_sets_the_switch_and_enable_leaves_it_on_over_a_store_of_the_other_environment(tmp_path, capsys,
                                                                                               made, opened):
    # As the README says: the kill switch is the state directory's, so the stop holds whatever the store says; its
    # record, and the record of its clearing, cannot be written to the other environment's store.
    open_store(tmp_path / "inbox.sqlite3", made).close()
    switch = tmp_path / "WRITES-DISABLED"
    assert main(["--env", opened, "--state-dir", str(tmp_path), "disable"]) == 1 and switch.is_file()
    assert "but its record could not be written to" in capsys.readouterr().err
    assert main(["--env", opened, "--state-dir", str(tmp_path), "enable"]) == 1 and switch.is_file()
    assert "its record could not be written to" in capsys.readouterr().err
    with closing(open_store(tmp_path / "inbox.sqlite3", made)) as db:
        assert db.execute("SELECT count(*) FROM audit").fetchone()[0] == 0


# The notifier's configuration (C7.6): seven keys of gateway.toml, the first five whole or absent, and the webhook's
# address, which is no key: the login keychain's in production, through a runner that every test here injects, and
# the file `ha-webhook-url` in development. The secret's hash is the plan's fixed value; every address is made up.
BASE = 'lan = "127.0.0.1"\nwg = "10.6.0.1"\n'
FIVE = ('ha_host = "192.168.1.20"\n'
        'ha_secret_sha256 = "fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5"\n'
        'ha_user_id = "0123456789abcdef0123456789abcdef"\nha_watch_id = ""\nha_iphone = "7c1e2b9a40d3"\n')
OUT_OF_FORM = "the webhook's address is not of the form http(s)://host[:port]/api/webhook/<id>"


def cfg_of(tmp_path, text, env="prod"):
    tmp_path.mkdir(parents=True, exist_ok=True)
    (tmp_path / "gateway.toml").write_text(text)
    return load_config(env, state_dir=tmp_path)


def keychain_says(text, returncode=0):
    """A stand-in for `security`, which prints `text`: no test runs the real one."""
    return lambda argv, **kw: subprocess.CompletedProcess(argv, returncode, text, "")


def test_no_ha_key_leaves_the_notifier_off(tmp_path):
    assert cfg_of(tmp_path, BASE).ha is None


def test_the_five_keys_make_the_notifiers_configuration(tmp_path):
    ha = cfg_of(tmp_path, BASE + FIVE).ha
    assert ha == HaConfig(host="192.168.1.20",
                          secret_sha256="fc696bf8d3c0708a7d7081b21abb54f93a37bf798e3d67c4e83ac2936653e7f5",
                          user_id="0123456789abcdef0123456789abcdef", watch_id="", iphone="7c1e2b9a40d3",
                          webhook_pin=None, webhook_http=False)
    pinned = cfg_of(tmp_path, BASE + FIVE + f'ha_webhook_pin = "{"ab" * 32}"\n').ha
    assert (pinned.webhook_pin, pinned.webhook_http) == ("ab" * 32, False)
    plain_http = cfg_of(tmp_path, BASE + FIVE.replace('ha_watch_id = ""', 'ha_watch_id = "Watch of John \\u231a"')
                        + "ha_webhook_http = true\n").ha
    assert (plain_http.watch_id, plain_http.webhook_pin, plain_http.webhook_http) == (
        "Watch of John \u231a", None, True)
    with pytest.raises(dataclasses.FrozenInstanceError):
        ha.host = "192.168.1.21"


@pytest.mark.parametrize("missing", HA_KEYS)
def test_some_of_the_five_and_not_all_is_refused_by_the_missing_keys_name(tmp_path, missing):
    text = BASE + "".join(line + "\n" for line in FIVE.splitlines() if not line.startswith(missing + " "))
    with pytest.raises(ValueError, match=rf"gateway\.toml: {missing} is required"):
        cfg_of(tmp_path, text)


def test_the_first_missing_key_in_the_fives_order_is_the_one_named(tmp_path):
    assert HA_KEYS == ("ha_host", "ha_secret_sha256", "ha_user_id", "ha_watch_id", "ha_iphone")
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, BASE + 'ha_iphone = "7c1e2b9a40d3"\nha_host = "192.168.1.20"\n')
    assert str(refused.value) == "gateway.toml: ha_secret_sha256 is required with the other ha_ keys"


@pytest.mark.parametrize("option", ['ha_webhook_http = true\n', f'ha_webhook_pin = "{"ab" * 32}"\n'])
def test_an_option_without_the_five_is_refused(tmp_path, option):
    with pytest.raises(ValueError, match=r"gateway\.toml: ha_host is required"):
        cfg_of(tmp_path, BASE + option)


@pytest.mark.parametrize("key, value", [
    ("ha_host", '"homeassistant.local"'), ("ha_host", '"0.0.0.0"'), ("ha_secret_sha256", '"FC69"'),
    ("ha_secret_sha256", f'"{"G" * 64}"'), ("ha_user_id", '""'), ("ha_user_id", '"a b"'), ("ha_user_id", f'"{"a" * 65}"'),
    ("ha_watch_id", f'"{"w" * 65}"'), ("ha_watch_id", '"a\\tb"'), ("ha_watch_id", "7"), ("ha_iphone", '" phone"'),
    ("ha_iphone", '""'), ("ha_webhook_pin", '"abcd"'), ("ha_webhook_http", '"true"'), ("ha_webhook_http", "1"),
    ("ha_host", "7"), ("ha_secret_sha256", "7"), ("ha_secret_sha256", f'"{"a" * 64}\\n"'), ("ha_user_id", "7"),
    ("ha_user_id", '"abc\\n"'), ("ha_watch_id", '"a\\u0085b"'), ("ha_iphone", "7"), ("ha_iphone", '"7c1e2b9a40d3\\n"'),
    ("ha_webhook_pin", "7"), ("ha_webhook_pin", f'"{"AB" * 32}"')])
def test_a_value_out_of_form_is_refused_by_its_keys_name(tmp_path, key, value):
    lines = [line for line in FIVE.splitlines() if not line.startswith(key + " ")] + [f"{key} = {value}"]
    for env in ("prod", "dev"):
        with pytest.raises(ValueError, match=rf"gateway\.toml: {key} "):
            cfg_of(tmp_path, BASE + "\n".join(lines) + "\n", env)


# John's decision of 2026-11-17: `ha_iphone` names the phone by its device id, as it did, or by the name of its
# pairing, so that a browser paired again under the name needs no change of gateway.toml. A value in a device id's
# form is an id; any other is a name, held to what `agent-inbox pair --name` would keep of it.
@pytest.mark.parametrize("value", ["phone", "Phone Safari", "7C1E2B9A40D3", "ha", "T\u00e9l\u00e9phone", "p" * 64])
def test_ha_iphone_takes_a_pairings_name_as_pair_would_keep_it(tmp_path, value):
    ha = cfg_of(tmp_path, BASE + FIVE.replace('ha_iphone = "7c1e2b9a40d3"', f'ha_iphone = "{value}"')).ha
    assert (ha.iphone, ha.phone_name) == (value, value)
    assert cfg_of(tmp_path, BASE + FIVE).ha.phone_name is None      # a device id is no name


@pytest.mark.parametrize("value, reason", [
    ("", "which holds something visible"), ("\u200b", "which holds something visible"),
    ("p" * 65, "of at most 64 characters"),
    (" Pixel", "as agent-inbox pair --name would keep it"), ("Pixel ", "as agent-inbox pair --name would keep it"),
    ("Phone  Safari", "as agent-inbox pair --name would keep it"),
    ("Phone\tSafari", "as agent-inbox pair --name would keep it"),
    ("Pix\u0007el", "as agent-inbox pair --name would keep it"),
    ("7c1e2b9a40d3\n", "as agent-inbox pair --name would keep it"),
    ("password: hunter2hunter2", "as agent-inbox pair --name would keep it")])
def test_a_name_that_pair_would_not_keep_as_given_is_refused_by_the_keys_name_and_the_reason(tmp_path, value, reason):
    written = json.dumps(value)                                     # a TOML basic string takes JSON's escapes
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, BASE + FIVE.replace('ha_iphone = "7c1e2b9a40d3"', f"ha_iphone = {written}"))
    said = str(refused.value)
    assert said == f"gateway.toml: ha_iphone must be a device id or a pairing's name {reason}"
    assert value.strip() == "" or value.strip() not in said        # the value is never said


# The last three are `ha_host`'s (the whole-branch review's triage, ruled must-fix): at setup John pastes five values
# side by side, and the secret or the webhook's address pasted as the host must not be said on stderr, nor in the log
# that launchd keeps of every restart. Each value here is made up.
@pytest.mark.parametrize("key, value", [("ha_secret_sha256", "f" * 63 + "G"), ("ha_user_id", "not a user id"),
                                        ("ha_webhook_pin", "e" * 63 + "G"),
                                        ("ha_host", "Zm9yLXRoZS10ZXN0LW9ubHktbm8tc2VjcmV0"),
                                        ("ha_host", "https://192.168.1.20:8123/api/webhook/" + "k" * 32),
                                        ("ha_host", "224.0.0.251")],
                         ids=["the secret's hash", "the user id", "the pin", "a secret as the host",
                              "the webhook's address as the host", "a multicast host"])
def test_a_refusal_never_says_the_value_of_a_hash_or_of_the_user_id(tmp_path, key, value):
    lines = [line for line in FIVE.splitlines() if not line.startswith(key + " ")] + [f'{key} = "{value}"']
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, BASE + "\n".join(lines) + "\n")
    said = str(refused.value)
    assert said.startswith(f"gateway.toml: {key} must be ") and value not in said and value[:8] not in said
    assert value[:8] not in "".join(traceback.format_exception(refused.value))        # nor in a traceback's chain


def test_the_gateways_own_addresses_are_still_said_in_their_refusals(tmp_path):
    # `lan` and `wg` are hera's own addresses and no secret's neighbours: their refusals say what was written.
    with pytest.raises(ValueError, match=r"gateway\.toml: lan must be an IPv4 address, not 'hera\.local'"):
        cfg_of(tmp_path, 'lan = "hera.local"\nwg = "10.6.0.1"\n')
    with pytest.raises(ValueError, match=r"gateway\.toml: wg must be a unicast address, not '0\.0\.0\.0'"):
        cfg_of(tmp_path, 'lan = "127.0.0.1"\nwg = "0.0.0.0"\n')


def test_the_webhooks_form():
    hook = parse_webhook("https://192.168.1.20:8123/api/webhook/" + "A-b_9" * 8 + "\n")
    assert (hook.scheme, hook.host, hook.port, hook.path) == ("https", "192.168.1.20", 8123, "/api/webhook/" + "A-b_9" * 8)
    assert parse_webhook("http://10.0.0.5/api/webhook/" + "x" * 16).port == 80
    assert "x" * 16 not in repr(parse_webhook("http://10.0.0.5/api/webhook/" + "x" * 16))
    for bad in ("", "ftp://h/api/webhook/" + "x" * 16, "https://u:p@h/api/webhook/" + "x" * 16,
                "https://h/api/webhook/" + "x" * 15, "https://h/api/webhook/" + "x" * 129,
                "https://h/api/webhook/" + "x" * 16 + "?a=1", "https://h/api/webhook/" + "x" * 16 + "#f",
                "https://h/api/webhook/" + "x" * 16 + "/", "https://h/hook/" + "x" * 16,
                "https://h:0/api/webhook/" + "x" * 16, "https://h/api/webhook/" + "x" * 16 + "\nhttps://evil/"):
        with pytest.raises(ValueError) as refused:
            parse_webhook(bad)
        assert "x" * 15 not in str(refused.value) and "evil" not in str(refused.value)


def test_the_webhooks_form_at_its_edges():
    tail = "/api/webhook/" + "x" * 16
    hook = parse_webhook("https://ha.example-home.net" + tail)
    assert (hook.scheme, hook.host, hook.port, hook.path) == ("https", "ha.example-home.net", 443, tail)
    assert repr(hook) == "Webhook(scheme='https', host='ha.example-home.net', port=443)" and "x" * 16 not in str(hook)
    assert parse_webhook("http://h:1" + tail).port == 1 and parse_webhook("http://h:65535" + tail).port == 65535
    assert len(parse_webhook("https://h/api/webhook/" + "x" * 128).path) == len("/api/webhook/") + 128
    # the host (F1 of the notifier's whole-branch review): labels of 1 to 63 characters, 253 in all
    longest = ".".join(["h" * 63] * 3 + ["h" * 61])
    assert len(longest) == 253 and parse_webhook("https://" + longest + tail).host == longest
    for host in ("h" * 63, "h-h.example", "h-.x", "7.example", "1a.2b", "0.0.0.0", "255.255.255.255", "10.0.0.5"):
        assert parse_webhook("https://" + host + tail).host == host
    with pytest.raises(dataclasses.FrozenInstanceError):
        hook.port = 80
    # what is stripped: spaces and tabs around the line, and one final line break; anything else is judged as it stands
    assert parse_webhook("  https://h" + tail + " \t\r\n") == parse_webhook("https://h" + tail)
    for bad in ("https://h" + tail + "\n\n", "\nhttps://h" + tail, "https://h" + tail + "\n ",
                "https://h" + tail + "\x0b", "https://h" + tail + "\r\r\n", "https: //h" + tail,
                "https://h" + tail[:-4] + " " + tail[-4:], "HTTPS://h" + tail, "https:/h" + tail,
                "//h" + tail, "h" + tail, "https://" + tail, "https://h:" + tail, "https://h:65536" + tail,
                "https://h:080" + tail, "https://h:+80" + tail, "https://h:8a" + tail, "https://[::1]" + tail,
                "https://h/x/.." + tail, "https://h/" + tail, "https://h/API/webhook/" + "x" * 16,
                "https://h/api/webhook/" + "x" * 15 + "%78", "https://h/api/webhook/" + "x" * 15 + "\u00e9",
                "https://h\u00e9" + tail, "https://-h" + tail, "https://h_h" + tail, "https://" + "h" * 254 + tail,
                "https://" + longest + "h" + tail,                           # 254 characters in labels that would do
                # what the call cannot encode: an empty label, or one of 64 characters
                "https://h..h" + tail, "https://ha..home.lan" + tail, "https://192.168..1.20" + tail,
                "https://.h" + tail, "https://" + "a" * 64 + ".lan" + tail, "https://h." + "a" * 64 + tail,
                # a final dot
                "https://h." + tail, "https://ha.home.lan." + tail, "https://1.2.3.4." + tail,
                # a last label of digits makes the host an IPv4 address, which is then one in range and in full
                "https://999.999.999.999" + tail, "https://256.1.1.1" + tail, "https://1.2.3.256" + tail,
                "https://10.1" + tail, "https://010.0.0.1" + tail, "https://1.2.3" + tail,
                "https://1.2.3.4.5" + tail, "https://7" + tail, "https://ha.7" + tail,
                "http://999.999.999.999" + tail, "http://h..h" + tail):
        with pytest.raises(ValueError) as refused:
            parse_webhook(bad)
        assert str(refused.value) == OUT_OF_FORM and refused.value.__cause__ is None
        assert "999" not in "".join(traceback.format_exception(refused.value))   # an address's own error is not chained


def test_production_reads_the_webhook_from_the_keychain_and_development_from_its_file(tmp_path):
    calls = []
    def security(argv, **kwargs):
        calls.append((argv, kwargs.get("timeout")))
        return subprocess.CompletedProcess(argv, 0, "https://192.168.1.20:8123/api/webhook/" + "k" * 32 + "\n", "")
    cfg = cfg_of(tmp_path, BASE + FIVE)
    assert load_webhook(cfg, run=security).host == "192.168.1.20"
    assert calls == [(["/usr/bin/security", "find-generic-password", "-s", "agent-inbox-ha-webhook", "-w"], 30)]
    assert load_webhook(cfg_of(tmp_path, BASE), run=None) is None            # no configuration: nothing is read
    dev = cfg_of(tmp_path / "dev", BASE + FIVE.replace("192.168.1.20", "127.0.0.1") + "ha_webhook_http = true\n", "dev")
    (dev.state_dir / "ha-webhook-url").write_text("http://127.0.0.1:7445/api/webhook/" + "d" * 32 + "\n")
    assert load_webhook(dev, run=None).port == 7445                          # development never runs `security`


def test_production_never_reads_the_development_file(tmp_path):
    cfg = cfg_of(tmp_path, BASE + FIVE)
    (tmp_path / "ha-webhook-url").write_text("https://192.168.1.20:8123/api/webhook/" + "d" * 32 + "\n")
    assert load_webhook(cfg, run=keychain_says("https://192.168.1.20:8123/api/webhook/" + "k" * 32 + "\n")).path == (
        "/api/webhook/" + "k" * 32)
    with pytest.raises(RuntimeError, match="the keychain would not give up the webhook's address"):
        load_webhook(cfg, run=keychain_says("", returncode=44))


@pytest.mark.parametrize("address, extra, env", [
    ("http://192.168.1.20:8123", "", "prod"),                                 # http without the key
    ("http://192.168.1.20:8123", f'ha_webhook_http = true\nha_webhook_pin = "{"ab" * 32}"\n', "prod"),   # http with a pin
    ("http://8.8.8.8", "ha_webhook_http = true\n", "prod"),                   # http to a public address
    ("http://ha.local:8123", "ha_webhook_http = true\n", "prod"),             # http to a name
    ("http://127.0.0.1:7445", "ha_webhook_http = true\n", "prod"),            # loopback is development's alone
    ("http://172.32.0.1", "ha_webhook_http = true\n", "prod"),                # outside 172.16/12
    ("https://192.168.1.20:8123", "ha_webhook_http = true\n", "prod")])       # https with the http key
def test_a_transport_that_c7_6_refuses_stops_the_start(tmp_path, address, extra, env):
    cfg = cfg_of(tmp_path, BASE + FIVE + extra, env)
    run = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, address + "/api/webhook/" + "s" * 32, "")
    with pytest.raises(RuntimeError) as stopped:
        load_webhook(cfg, run=run)
    assert "s" * 16 not in str(stopped.value)


@pytest.mark.parametrize("address, extra, env, named", [
    ("http://192.168.1.20:8123", "", "prod", "ha_webhook_http"),
    ("http://192.168.1.20:8123", f'ha_webhook_http = true\nha_webhook_pin = "{"ab" * 32}"\n', "prod", "ha_webhook_pin"),
    ("http://8.8.8.8", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),
    ("http://169.254.1.1", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),      # link-local is no private LAN
    ("http://172.15.255.255", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),
    ("http://192.169.0.1", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),
    ("http://11.0.0.1", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),
    ("http://ha.lan", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),           # no IPv4 literal: a name
    ("http://10.1.lan", "ha_webhook_http = true\n", "prod", "ha_webhook_http"),
    ("http://8.8.8.8", "ha_webhook_http = true\n", "dev", "ha_webhook_http"),           # development's public is public
    ("http://192.168.1.20:8123", "", "dev", "ha_webhook_http"),
    ("https://192.168.1.20:8123", "ha_webhook_http = true\n", "dev", "ha_webhook_http")])
def test_a_refused_transport_names_its_key_and_never_the_address(tmp_path, address, extra, env, named):
    cfg = cfg_of(tmp_path, BASE + FIVE + extra, env)
    (tmp_path / "ha-webhook-url").write_text(address + "/api/webhook/" + "s" * 32 + "\n")
    with pytest.raises(RuntimeError) as stopped:
        load_webhook(cfg, run=keychain_says(address + "/api/webhook/" + "s" * 32 + "\n"))
    said = str(stopped.value)
    assert named in said and "s" * 16 not in said and address.partition("://")[2].partition(":")[0] not in said
    assert stopped.value.__cause__ is None


@pytest.mark.parametrize("address", ["http://10.1.2.3", "http://172.16.0.9:8123", "http://172.31.255.1", "http://192.168.0.2"])
def test_plain_http_goes_to_a_private_lan_address_when_the_key_says_so(tmp_path, address):
    cfg = cfg_of(tmp_path, BASE + FIVE + "ha_webhook_http = true\n")
    run = lambda argv, **kw: subprocess.CompletedProcess(argv, 0, address + "/api/webhook/" + "s" * 32, "")
    assert load_webhook(cfg, run=run).scheme == "http"


@pytest.mark.parametrize("address, extra", [
    ("https://192.168.1.20:8123", ""), ("https://ha.example-home.net", ""), ("https://8.8.8.8", ""),
    ("https://192.168.1.20:8123", f'ha_webhook_pin = "{"ab" * 32}"\n'), ("https://127.0.0.1:8123", "")])
def test_https_goes_to_any_host_with_a_pin_or_without(tmp_path, address, extra):
    cfg = cfg_of(tmp_path, BASE + FIVE + extra)
    assert load_webhook(cfg, run=keychain_says(address + "/api/webhook/" + "s" * 32 + "\n")).scheme == "https"


def test_an_address_that_cannot_be_read_stops_the_start(tmp_path):
    cfg = cfg_of(tmp_path, BASE + FIVE)
    with pytest.raises(RuntimeError, match="the keychain would not give up the webhook's address"):
        load_webhook(cfg, run=lambda argv, **kw: subprocess.CompletedProcess(argv, 44, "", "no such item"))
    dev = cfg_of(tmp_path / "dev", BASE + FIVE, "dev")
    with pytest.raises(RuntimeError, match="ha-webhook-url"):
        load_webhook(dev, run=None)


def test_a_keychain_that_never_answers_stops_the_start(tmp_path):
    def hung(argv, **kw):
        raise subprocess.TimeoutExpired(argv, kw["timeout"])
    with pytest.raises(RuntimeError, match="the keychain did not give up the webhook's address in time") as stopped:
        load_webhook(cfg_of(tmp_path, BASE + FIVE), run=hung)
    assert stopped.value.__cause__ is None


@pytest.mark.parametrize("text", ["", "\n", "https://192.168.1.20:8123/api/webhook/" + "s" * 15 + "\n",
                                  "https://192.168.1.20:8123/api/webhook/" + "s" * 32 + "\nhttps://192.168.1.21/\n",
                                  "https://192.168.1.20:8123/api/webhook/" + "s" * 32 + "?id=" + "s" * 32 + "\n"],
                         ids=["empty", "a line break alone", "a short id", "two lines", "a query"])
def test_an_address_out_of_form_stops_the_start_and_is_never_said(tmp_path, text):
    for env in ("prod", "dev"):
        cfg = cfg_of(tmp_path / env, BASE + FIVE, env)
        (cfg.state_dir / "ha-webhook-url").write_text(text)
        with pytest.raises(RuntimeError) as stopped:
            load_webhook(cfg, run=keychain_says(text))
        assert str(stopped.value) == OUT_OF_FORM and stopped.value.__cause__ is None


def test_a_keychain_item_that_is_no_text_is_out_of_form(tmp_path):
    def security(argv, **kw):  # decodes what the item holds as subprocess.run does, by the caller's own arguments
        assert kw["capture_output"] and kw["text"]
        printed = b"https://192.168.1.20/api/webhook/" + b"s" * 31 + b"\xff\n"
        return subprocess.CompletedProcess(argv, 0, printed.decode("utf-8", errors=kw.get("errors", "strict")), "")
    with pytest.raises(RuntimeError) as stopped:
        load_webhook(cfg_of(tmp_path, BASE + FIVE), run=security)
    assert str(stopped.value) == OUT_OF_FORM


def test_a_development_file_that_is_no_text_is_out_of_form(tmp_path):
    dev = cfg_of(tmp_path, BASE + FIVE, "dev")
    (tmp_path / "ha-webhook-url").write_bytes(b"https://192.168.1.20/api/webhook/" + b"s" * 31 + b"\xff\n")
    with pytest.raises(RuntimeError) as stopped:
        load_webhook(dev, run=None)
    assert str(stopped.value) == OUT_OF_FORM
    (tmp_path / "ha-webhook-url").unlink()
    (tmp_path / "ha-webhook-url").mkdir()
    with pytest.raises(RuntimeError, match="ha-webhook-url cannot be read") as stopped:
        load_webhook(dev, run=None)
    assert stopped.value.__cause__ is None


# The suite's own clock (the coordinator's ruling of 2026-12-04): a test's store waits for no flush of the drive
# (`conftest.quick_commits`, `store.FULL_FSYNC`); `tests/test_store.py` alone opens its stores as shipped.
def test_a_tests_own_store_is_opened_without_the_full_sync(tmp_path):
    from agent_inbox import store
    assert store.FULL_FSYNC is False
    with closing(store.open_store(tmp_path / "inbox.sqlite3")) as db:
        assert db.execute("PRAGMA fullfsync").fetchone()[0] == 0
        assert db.execute("PRAGMA checkpoint_fullfsync").fetchone()[0] == 0
        assert db.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
