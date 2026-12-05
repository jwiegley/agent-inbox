import dataclasses
import json

import pytest
from pathlib import Path

from agent_inbox import config
from agent_inbox.config import DEV_WEB_ROOT, KEYS, WEB_KEYS, load_config

NATIVE = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
# Production's file as John's decision of 2026-11-18 has it: one proxy, hera's own nginx, and so no forwarder (C0.7).
PROD = ('listen = "loopback"\norigin = "https://inbox.hera.lan"\nweb_root = "/srv/inbox-web"\n'
        'forwarders = []\n')


def cfg_of(tmp_path, text, env="prod"):
    (tmp_path / "gateway.toml").write_text(text)
    return load_config(env, state_dir=tmp_path)


def without(key):
    return "".join(line + "\n" for line in PROD.splitlines() if not line.startswith(key + " "))


def test_addresses_is_the_default_and_takes_none_of_the_web_keys(tmp_path):
    cfg = cfg_of(tmp_path, NATIVE)
    assert (cfg.listen, cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == ("addresses", None, (), None, ())
    assert cfg_of(tmp_path, 'listen = "addresses"\n' + NATIVE) == cfg
    for line in ('origin = "https://inbox.hera.lan"', 'web_root = "/srv/w"', 'forwarders = ["192.168.1.2"]'):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, NATIVE + line + "\n")
        assert str(refused.value) == f'gateway.toml: {line.split(" = ")[0]} stands only with listen = "loopback"'


def test_production_loopback_requires_its_three_keys_and_reads_neither_lan_nor_wg(tmp_path):
    cfg = cfg_of(tmp_path, PROD)
    assert (cfg.listen, cfg.lan, cfg.wg, cfg.port) == ("loopback", "127.0.0.1", "127.0.0.1", 7443)
    assert (cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == (
        "https://inbox.hera.lan", ("https://inbox.hera.lan",), Path("/srv/inbox-web"), ())
    assert cfg_of(tmp_path, PROD + 'lan = "not an address"\nwg = 7\n') == cfg          # neither required nor read
    for key in WEB_KEYS:
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, without(key))
        assert str(refused.value) == f'gateway.toml: {key} is required with listen = "loopback"'


def test_production_takes_an_empty_forwarders_which_it_still_requires_to_be_written(tmp_path):
    # One proxy, hera's own nginx (John's decision of 2026-11-18): there is no forwarder, and `forwarders = []` says
    # so on purpose. A file that leaves the key out is refused by the key's name, as before.
    assert "forwarders = []\n" in PROD and cfg_of(tmp_path, PROD).forwarders == ()
    assert "forwarders" not in without("forwarders")
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, without("forwarders"))
    assert str(refused.value) == 'gateway.toml: forwarders is required with listen = "loopback"'
    for named in (["192.168.1.2"], ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"]):   # a further proxy in front
        fronted = cfg_of(tmp_path, without("forwarders") + f"forwarders = {json.dumps(named)}\n")
        assert fronted.forwarders == tuple(named)
        assert dataclasses.replace(fronted, forwarders=()) == cfg_of(tmp_path, PROD)


@pytest.mark.parametrize("line", [
    'listen = "both"', "listen = 7",
    'origin = "http://inbox.hera.lan"', 'origin = "https://inbox.hera.lan/"', 'origin = "https://Inbox.hera.lan"',
    'origin = "https://inbox.hera.lan:70000"', 'origin = "https://john@inbox.hera.lan"',
    'origin = "https://inbox.hera.lan/pair"', 'origin = "https://inbox..lan"', "origin = 7",
    'web_root = "dist"', "web_root = 7",
    'forwarders = "192.168.1.2"', "forwarders = [[]]", 'forwarders = ["proxy.lan"]', 'forwarders = ["0.0.0.0"]',
    'forwarders = ["192.168.1.2", "192.168.1.2"]',
    'forwarders = ["10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4", "10.0.0.5"]'])
def test_production_loopback_refuses_a_value_out_of_its_form_by_its_keys_name(tmp_path, line):
    key = line.split(" = ")[0]
    with pytest.raises(ValueError, match=f"^gateway.toml: {key} "):
        cfg_of(tmp_path, without(key) + line + "\n")


def test_development_defaults_the_three_and_accepts_its_loopback_origin_beside_a_staging_one(tmp_path):
    dev = cfg_of(tmp_path, 'listen = "loopback"\n', "dev")
    assert (dev.port, dev.origin, dev.origins, dev.web_root, dev.forwarders) == (
        7444, "http://127.0.0.1:7444", ("http://127.0.0.1:7444",), DEV_WEB_ROOT, ())
    assert DEV_WEB_ROOT == Path(config.__file__).resolve().parents[2] / "web" / "dist"
    staged = cfg_of(tmp_path, 'listen = "loopback"\nport = 7450\norigin = "https://inbox-dev.hera.lan"\n'
                              'forwarders = ["192.168.1.2"]\n', "dev")
    assert (staged.origin, staged.origins, staged.forwarders) == (
        "https://inbox-dev.hera.lan", ("https://inbox-dev.hera.lan", "http://127.0.0.1:7450"), ("192.168.1.2",))
    own = cfg_of(tmp_path, 'listen = "loopback"\norigin = "http://127.0.0.1:7444"\n', "dev")
    assert own.origins == ("http://127.0.0.1:7444",)
    for origin in ("http://127.0.0.1:7445", "http://localhost:7444", "http://inbox-dev.hera.lan"):
        with pytest.raises(ValueError, match="^gateway.toml: origin "):
            cfg_of(tmp_path, f'listen = "loopback"\norigin = "{origin}"\n', "dev")


def test_the_web_keys_and_push_contact_are_listed():
    assert WEB_KEYS == ("origin", "web_root", "forwarders")
    assert {"listen", *WEB_KEYS, "push_contact"} <= KEYS


# Task 6 of the parity plan (C3.1's Caps, C4.6): `address_per_minute`, the limit by address, is the development
# gateway's key alone, a whole number from 60 to 6,000; production's configuration refuses the key itself, whatever it
# holds, and its limit is the 300 a minute that no file changes.

ALONE = "gateway.toml: address_per_minute is the development gateway's alone"
OUT_OF_RANGE = "gateway.toml: address_per_minute must be a whole number from 60 to 6000"


def test_production_refuses_address_per_minute(tmp_path):
    assert cfg_of(tmp_path, PROD).address_per_minute == 1200 and cfg_of(tmp_path, NATIVE).address_per_minute == 1200
    for text in (PROD, NATIVE):
        for value in ("3000", "300", "59", '"many"'):       # the key is refused, in its form or out of it
            with pytest.raises(ValueError) as refused:
                cfg_of(tmp_path, text + f"address_per_minute = {value}\n")
            assert str(refused.value) == ALONE


def test_development_reads_address_per_minute(tmp_path):
    assert "address_per_minute" in KEYS
    for text in ('listen = "loopback"\n', NATIVE):          # in either listener mode
        assert cfg_of(tmp_path, text, "dev").address_per_minute == 1200   # production's number, the default (CC-146)
        for number in (60, 300, 3000, 6000):
            assert cfg_of(tmp_path, text + f"address_per_minute = {number}\n", "dev").address_per_minute == number


@pytest.mark.parametrize("value", ["59", "6001", "0", "-3000", "3000.0", '"3000"', "true", "[3000]"])
def test_address_per_minute_out_of_range_is_refused(tmp_path, value):
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, f'listen = "loopback"\naddress_per_minute = {value}\n', "dev")
    assert str(refused.value) == OUT_OF_RANGE


def test_each_refusal_of_a_value_out_of_its_form_says_its_rule_whole(tmp_path):
    # the sentences of C0.7's table, word for word; a `web_root` under the home of a user the machine does not know
    # cannot be expanded, and is refused as no absolute path rather than left to raise as it stands
    said = {
        'listen = "both"': 'listen must be "addresses" or "loopback"',
        'origin = "https://inbox.hera.lan/"': "origin must be of the form https://host[:port]",
        'web_root = "~no-such-user-of-this-machine/dist"': "web_root must be an absolute path",
        'forwarders = ["192.168.1.2", "192.168.1.2"]':
            "forwarders must be a list of none to 4 IPv4 addresses, each once"}
    for line, sentence in said.items():
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, without(line.split(" = ")[0]) + line + "\n")
        assert str(refused.value) == "gateway.toml: " + sentence
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, 'listen = "loopback"\nforwarders = ["192.168.1.2", "192.168.1.2"]\n', "dev")
    assert str(refused.value) == "gateway.toml: forwarders must be a list of none to 4 IPv4 addresses, each once"


# The whole-branch review of the web gateway: a browser's `location.origin` never spells its scheme's own port, and a
# pairing must name the configured origin exactly (C6.2), so an origin written with that port could pair no browser.

OWN_PORT = "gateway.toml: origin must be written without its port, the scheme's own, which no browser spells"


@pytest.mark.parametrize("env,text", [
    ("prod", without("origin") + 'origin = "https://inbox.hera.lan:443"\n'),
    ("dev", 'listen = "loopback"\norigin = "https://inbox-dev.hera.lan:443"\n'),
    ("dev", 'listen = "loopback"\nport = 80\norigin = "http://127.0.0.1:80"\n')])
def test_an_origin_that_spells_its_schemes_own_port_is_refused_with_the_line_that_says_to_leave_it_out(tmp_path, env,
                                                                                                    text):
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, text, env)
    assert str(refused.value) == OWN_PORT


def test_every_other_port_passes_and_the_loopback_origin_of_port_80_is_written_without_it(tmp_path):
    for origin in ("https://inbox.hera.lan:8443", "https://inbox.hera.lan:80", "https://inbox.hera.lan:4430",
                   "https://inbox.hera.lan:44", "https://inbox.hera.lan:1443", "https://inbox.hera.lan"):
        assert cfg_of(tmp_path, without("origin") + f'origin = "{origin}"\n').origins == (origin,)
    for port in (7444, 7450, 8080, 443, 8000):                              # development's loopback ports
        dev = cfg_of(tmp_path, f'listen = "loopback"\nport = {port}\n', "dev")
        assert dev.origin == f"http://127.0.0.1:{port}" == config.loopback_origin(port)
        assert cfg_of(tmp_path, f'listen = "loopback"\nport = {port}\norigin = "{dev.origin}"\n', "dev") == dev
    on_80 = cfg_of(tmp_path, 'listen = "loopback"\nport = 80\n', "dev")     # as a browser spells that origin
    assert (on_80.origin, on_80.origins) == ("http://127.0.0.1", ("http://127.0.0.1",))
    assert cfg_of(tmp_path, 'listen = "loopback"\nport = 80\norigin = "http://127.0.0.1"\n', "dev") == on_80
    staged = cfg_of(tmp_path, 'listen = "loopback"\nport = 80\norigin = "https://inbox-dev.hera.lan"\n', "dev")
    assert staged.origins == ("https://inbox-dev.hera.lan", "http://127.0.0.1")
    for port, origin in ((7444, "http://127.0.0.1:80"), (7444, "http://127.0.0.1"), (80, "http://127.0.0.1:7444")):
        with pytest.raises(ValueError) as refused:                          # not its own loopback origin: the form's
            cfg_of(tmp_path, f'listen = "loopback"\nport = {port}\norigin = "{origin}"\n', "dev")
        assert str(refused.value) == "gateway.toml: origin must be of the form https://host[:port]"
