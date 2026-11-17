import base64
import re
import subprocess

import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from agent_inbox.cli import main
from agent_inbox.config import (KEYS, VAPID_FILE, VAPID_KEYCHAIN_ARGV, load_config, load_vapid_key, new_vapid_key_text,
                                vapid_key_of)

DEV = 'listen = "loopback"\n'
PROD = ('listen = "loopback"\norigin = "https://inbox.vulcan.lan"\nweb_root = "/srv/inbox-web"\n'
        'forwarders = ["192.168.1.2"]\n')
CONTACT = 'push_contact = "mailto:push@example.invalid"\n'
ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551     # P-256's: no scalar reaches it


def cfg_of(root, text, env="dev"):
    root.mkdir(parents=True, exist_ok=True)
    (root / "gateway.toml").write_text(text)
    return load_config(env, state_dir=root)


def b64(number):
    return base64.urlsafe_b64encode(number.to_bytes(32, "big")).rstrip(b"=").decode()


def keychain(text, returncode=0):
    def run(argv, **kw):
        run.seen.append((tuple(argv), kw["timeout"]))
        return subprocess.CompletedProcess(argv, returncode, text, "")
    run.seen = []
    return run


def test_push_contact_is_a_mailto_or_an_https_address_and_stands_only_in_the_loopback_mode(tmp_path):
    assert "push_contact" in KEYS and cfg_of(tmp_path, DEV).push_contact is None
    assert cfg_of(tmp_path, DEV + CONTACT).push_contact == "mailto:push@example.invalid"
    assert cfg_of(tmp_path, PROD + 'push_contact = "https://example.invalid/contact"\n', "prod").push_contact == (
        "https://example.invalid/contact")
    for bad in ('"push@example.invalid"', '"http://example.invalid/"', '"mailto:"', '"mailto:a b@example.invalid"',
                '""', '"https://"', '"mailto:x@' + "a" * 250 + '"', '"MAILTO:push@example.invalid"'):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, DEV + f"push_contact = {bad}\n")
        assert str(refused.value) == (
            "gateway.toml: push_contact must be a mailto: or an https: address of at most 254 characters")
    with pytest.raises(ValueError, match="^gateway.toml: push_contact must be of type str$"):
        cfg_of(tmp_path, DEV + "push_contact = 7\n")
    with pytest.raises(ValueError) as refused:
        cfg_of(tmp_path, 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n' + CONTACT, "prod")
    assert str(refused.value) == 'gateway.toml: push_contact stands only with listen = "loopback"'


def test_push_contact_takes_254_characters_and_a_mailto_one_at_sign_with_something_on_each_side(tmp_path):
    # beyond the brief's five: the bound itself, and the `@` of a mailto
    longest = "https://" + "a" * 246
    assert len(longest) == 254 and cfg_of(tmp_path, DEV + f'push_contact = "{longest}"\n').push_contact == longest
    for bad in (longest + "a", "mailto:a@b@example.invalid", "mailto:@example.invalid", "mailto:push@",
                "mailto:push.example.invalid", "https://example.invalid/a b", "https://example.invalid/\u00e9"):
        with pytest.raises(ValueError) as refused:
            cfg_of(tmp_path, DEV + f'push_contact = "{bad}"\n')
        assert str(refused.value) == (
            "gateway.toml: push_contact must be a mailto: or an https: address of at most 254 characters")


def test_the_vapid_key_is_read_once_from_the_keychain_or_the_0600_file_and_only_with_push_contact(tmp_path):
    text = new_vapid_key_text()
    assert re.fullmatch("[A-Za-z0-9_-]{43}", text) and new_vapid_key_text() != text
    scalar = int.from_bytes(base64.urlsafe_b64decode(text + "="), "big")
    assert vapid_key_of(text).private_numbers().private_value == scalar
    assert isinstance(vapid_key_of(text).curve, ec.SECP256R1)
    run = keychain(text + "\n")
    key = load_vapid_key(cfg_of(tmp_path / "prod", PROD + CONTACT, "prod"), run=run)
    assert key.private_numbers().private_value == scalar and run.seen == [(VAPID_KEYCHAIN_ARGV, 30)]
    assert VAPID_KEYCHAIN_ARGV == ("/usr/bin/security", "find-generic-password", "-s", "agent-inbox-vapid-key", "-w")
    assert load_vapid_key(cfg_of(tmp_path / "off", PROD, "prod"), run=None) is None      # no contact: nothing is read
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    (dev.state_dir / VAPID_FILE).write_text(text + "\n")
    (dev.state_dir / VAPID_FILE).chmod(0o600)
    assert load_vapid_key(dev, run=None).private_numbers().private_value == scalar       # development runs no security
    assert load_vapid_key(cfg_of(tmp_path / "dev-off", DEV), run=None) is None


@pytest.mark.parametrize("offered", ["A" * 43, b64(ORDER), "!" * 43, "x" * 42, "x" * 44, "", "x" * 43 + "="])
def test_a_key_that_cannot_be_read_stops_the_start_and_is_never_said(tmp_path, offered):       # Review Focus 2
    form = "the VAPID key is not 43 characters of base64url that hold a P-256 private key"
    prod = cfg_of(tmp_path / "prod", PROD + CONTACT, "prod")
    with pytest.raises(RuntimeError) as stopped:
        load_vapid_key(prod, run=keychain(offered + "\n"))
    assert str(stopped.value) == form
    with pytest.raises(ValueError, match="^not a VAPID key$"):
        vapid_key_of(offered)
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    with pytest.raises(RuntimeError, match="^the development gateway's vapid-key cannot be read in its state "
                                           "directory: No such file or directory$"):
        load_vapid_key(dev, run=None)
    path = dev.state_dir / VAPID_FILE
    path.write_text(offered + "\n")
    path.chmod(0o600)
    with pytest.raises(RuntimeError) as stopped:
        load_vapid_key(dev, run=None)
    assert str(stopped.value) == form


def test_a_key_has_one_text_and_only_one_final_line_break_is_stripped(tmp_path):
    # beyond the brief's five: a second spelling of a scalar, its text's two spare bits set, is no key, as a point's is
    # none (`sigs.point_from_b64url`); and nothing but one final line break is taken off what was read
    text = b64(7)
    assert text.endswith("c") and vapid_key_of(text).private_numbers().private_value == 7
    prod = cfg_of(tmp_path / "prod", PROD + CONTACT, "prod")
    assert load_vapid_key(prod, run=keychain(text + "\r\n")).private_numbers().private_value == 7
    assert load_vapid_key(prod, run=keychain(text)).private_numbers().private_value == 7
    for offered in (text[:-1] + "d", text + "\n\n", " " + text, text + " "):
        with pytest.raises(RuntimeError) as stopped:
            load_vapid_key(prod, run=keychain(offered))
        assert str(stopped.value) == "the VAPID key is not 43 characters of base64url that hold a P-256 private key"
    with pytest.raises(ValueError, match="^not a VAPID key$"):
        vapid_key_of(text[:-1] + "d")


def test_the_keychains_refusals_and_a_file_others_can_read(tmp_path):
    good = new_vapid_key_text()
    prod = cfg_of(tmp_path / "prod", PROD + CONTACT, "prod")
    with pytest.raises(RuntimeError, match="^the keychain would not give up the VAPID key$"):
        load_vapid_key(prod, run=keychain("", returncode=44))
    def hung(argv, **kw):
        raise subprocess.TimeoutExpired(argv, kw["timeout"])
    with pytest.raises(RuntimeError, match="^the keychain did not give up the VAPID key in time$"):
        load_vapid_key(prod, run=hung)
    dev = cfg_of(tmp_path / "dev", DEV + CONTACT)
    path = dev.state_dir / VAPID_FILE
    path.write_text(good + "\n")
    for mode in (0o640, 0o604, 0o660):
        path.chmod(mode)
        with pytest.raises(RuntimeError) as stopped:
            load_vapid_key(dev, run=None)
        assert str(stopped.value) == "the development gateway's vapid-key must be mode 0600"
        assert good not in str(stopped.value)


def test_vapid_new_prints_one_key_for_john_to_store_and_writes_nothing(tmp_path, capsys):
    argv = ["--env", "dev", "--state-dir", str(tmp_path), "vapid", "new"]
    assert main(argv) == 0
    first = capsys.readouterr()
    assert re.fullmatch("[A-Za-z0-9_-]{43}\n", first.out) and vapid_key_of(first.out.strip())
    assert first.err == ("Store it as the keychain item agent-inbox-vapid-key, or for the development gateway as the "
                         "file vapid-key, mode 0600, in its state directory. A new key ends every web push "
                         "subscription.\n")
    assert main(argv) == 0 and capsys.readouterr().out != first.out
    assert list(tmp_path.iterdir()) == []                   # no file, no store, no gateway.toml asked for
