import pytest
from pathlib import Path

from agent_inbox import config
from agent_inbox.config import DEV_WEB_ROOT, KEYS, WEB_KEYS, load_config

NATIVE = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
PROD = ('listen = "loopback"\norigin = "https://inbox.vulcan.lan"\nweb_root = "/srv/inbox-web"\n'
        'forwarders = ["192.168.1.2"]\n')


def cfg_of(tmp_path, text, env="prod"):
    (tmp_path / "gateway.toml").write_text(text)
    return load_config(env, state_dir=tmp_path)


def without(key):
    return "".join(line + "\n" for line in PROD.splitlines() if not line.startswith(key + " "))


def test_addresses_is_the_default_and_takes_none_of_the_web_keys(tmp_path):
    cfg = cfg_of(tmp_path, NATIVE)
    assert (cfg.listen, cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == ("addresses", None, (), None, ())
    assert cfg_of(tmp_path, 'listen = "addresses"\n' + NATIVE) == cfg
    for line in ('origin = "https://inbox.vulcan.lan"', 'web_root = "/srv/w"', 'forwarders = ["192.168.1.2"]'):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, NATIVE + line + "\n")
        assert str(refused.value) == f'gateway.toml: {line.split(" = ")[0]} stands only with listen = "loopback"'


def test_production_loopback_requires_its_three_keys_and_reads_neither_lan_nor_wg(tmp_path):
    cfg = cfg_of(tmp_path, PROD)
    assert (cfg.listen, cfg.lan, cfg.wg, cfg.port) == ("loopback", "127.0.0.1", "127.0.0.1", 7443)
    assert (cfg.origin, cfg.origins, cfg.web_root, cfg.forwarders) == (
        "https://inbox.vulcan.lan", ("https://inbox.vulcan.lan",), Path("/srv/inbox-web"), ("192.168.1.2",))
    assert cfg_of(tmp_path, PROD + 'lan = "not an address"\nwg = 7\n') == cfg          # neither required nor read
    for key in WEB_KEYS:
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, without(key))
        assert str(refused.value) == f'gateway.toml: {key} is required with listen = "loopback"'


@pytest.mark.parametrize("line", [
    'listen = "both"', "listen = 7",
    'origin = "http://inbox.vulcan.lan"', 'origin = "https://inbox.vulcan.lan/"', 'origin = "https://Inbox.vulcan.lan"',
    'origin = "https://inbox.vulcan.lan:70000"', 'origin = "https://john@inbox.vulcan.lan"',
    'origin = "https://inbox.vulcan.lan/pair"', 'origin = "https://inbox..lan"', "origin = 7",
    'web_root = "dist"', "web_root = 7",
    "forwarders = []", 'forwarders = "192.168.1.2"', 'forwarders = ["vulcan.lan"]', 'forwarders = ["0.0.0.0"]',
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
    staged = cfg_of(tmp_path, 'listen = "loopback"\nport = 7450\norigin = "https://inbox-dev.vulcan.lan"\n'
                              'forwarders = ["192.168.1.2"]\n', "dev")
    assert (staged.origin, staged.origins, staged.forwarders) == (
        "https://inbox-dev.vulcan.lan", ("https://inbox-dev.vulcan.lan", "http://127.0.0.1:7450"), ("192.168.1.2",))
    own = cfg_of(tmp_path, 'listen = "loopback"\norigin = "http://127.0.0.1:7444"\n', "dev")
    assert own.origins == ("http://127.0.0.1:7444",)
    for origin in ("http://127.0.0.1:7445", "http://localhost:7444", "http://inbox-dev.vulcan.lan"):
        with pytest.raises(ValueError, match="^gateway.toml: origin "):
            cfg_of(tmp_path, f'listen = "loopback"\norigin = "{origin}"\n', "dev")


def test_the_web_keys_are_listed_and_push_contact_is_not():
    assert WEB_KEYS == ("origin", "web_root", "forwarders")
    assert {"listen", *WEB_KEYS} <= KEYS and "push_contact" not in KEYS


def test_each_refusal_of_a_value_out_of_its_form_says_its_rule_whole(tmp_path):
    # the sentences of C0.7's table, word for word; a `web_root` under the home of a user the machine does not know
    # cannot be expanded, and is refused as no absolute path rather than left to raise as it stands
    said = {
        'listen = "both"': 'listen must be "addresses" or "loopback"',
        'origin = "https://inbox.vulcan.lan/"': "origin must be of the form https://host[:port]",
        'web_root = "~no-such-user-of-this-machine/dist"': "web_root must be an absolute path",
        "forwarders = []": "forwarders must be a list of 1 to 4 IPv4 addresses, each once"}
    for line, sentence in said.items():
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, without(line.split(" = ")[0]) + line + "\n")
        assert str(refused.value) == "gateway.toml: " + sentence
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, 'listen = "loopback"\nforwarders = ["192.168.1.2", "192.168.1.2"]\n', "dev")
    assert str(refused.value) == "gateway.toml: forwarders must be a list of 0 to 4 IPv4 addresses, each once"
