# gateway/tests/test_factor.py
from agent_inbox.config import load_config
from agent_inbox.factor import LocalAuthFactor, YubiKeyFactor, NoFactor, factor_for
import dataclasses, re, shutil, subprocess, sys
from pathlib import Path
from types import SimpleNamespace
import pytest

def test_localauth_runs_the_helper_with_the_reason(tmp_path):
    helper = tmp_path / "hera-factor"
    helper.write_text('#!/bin/sh\n[ "$1" = "Pair iPhone with the agent inbox" ]\n'); helper.chmod(0o755)
    assert LocalAuthFactor(helper).confirm("Pair iPhone with the agent inbox") is True
    assert LocalAuthFactor(helper).confirm("anything else") is False
    assert LocalAuthFactor(tmp_path / "missing").confirm("x") is False

def test_yubikey_needs_a_touch_response():
    seen = []
    class Ok: returncode = 0; stdout = "a" * 40 + "\n"
    class Fail: returncode = 1; stdout = ""
    assert YubiKeyFactor(run=lambda argv, **kw: seen.append(argv) or Ok()).confirm("x") is True
    assert seen[0][:4] == ["ykman", "otp", "calculate", "2"] and len(seen[0][4]) == 32
    assert YubiKeyFactor(run=lambda argv, **kw: Fail()).confirm("x") is False

def test_factor_for(tmp_path):
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "yubikey"\n')
    assert isinstance(factor_for(load_config("prod", state_dir=tmp_path)), YubiKeyFactor)
    assert isinstance(factor_for(load_config("dev", state_dir=tmp_path)), NoFactor)


# Beyond the brief's three: what each sentence of Step 3 leaves to the tests.

HELPER_SOURCE = Path(__file__).resolve().parents[1] / "factor" / "hera_factor.swift"
RESPONSE = "0123456789abcdef0123456789abcdef01234567"  # what ykman prints: an HMAC-SHA1 answer, 20 bytes as hex


def script(path, body):
    """An executable shell script standing in for the helper or for ykman."""
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(0o755)
    return path


def config(tmp_path, env="prod", factor="localauth"):
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "{factor}"\n')
    return load_config(env, state_dir=tmp_path)


def recording_run(done, seen):
    """A `run` that notes what it was called with and answers `done`."""
    def run(argv, **kw):
        seen.append((argv, kw))
        return done
    return run


def failing_run(error):
    def run(argv, **kw):
        raise error
    return run


# Each way a factor can fail to answer; a factor that cannot answer has not confirmed.
CANNOT_ANSWER = [FileNotFoundError(2, "No such file"), PermissionError(13, "Permission denied"),
                 OSError(8, "Exec format error"), ValueError("embedded null byte"),
                 subprocess.TimeoutExpired("factor", 60)]
MAKERS = [lambda run: LocalAuthFactor(Path("/x/hera-factor"), run=run), lambda run: YubiKeyFactor(run=run)]


def test_localauth_hands_the_helper_the_reason_as_one_argument_and_waits_two_minutes(tmp_path):
    seen, helper = [], tmp_path / "hera-factor"
    reason = 'Pair "iPhone"; $(touch pwned) \n`id`'
    assert LocalAuthFactor(helper, run=recording_run(SimpleNamespace(returncode=0), seen)).confirm(reason) is True
    [(argv, kw)] = seen
    assert argv == [str(helper), reason]
    assert kw["timeout"] == 120 and not kw.get("shell")


@pytest.mark.parametrize("body,confirmed", [("exit 0", True), ("exit 1", False), ("exit 2", False),
                                            ("exit 255", False), ("kill -KILL $$", False)])
def test_localauth_confirms_on_exit_zero_and_nothing_else(tmp_path, body, confirmed):
    assert LocalAuthFactor(script(tmp_path / "hera-factor", body + "\n")).confirm("x") is confirmed


def test_localauth_refuses_what_the_system_will_not_run(tmp_path):
    plain = tmp_path / "plain"
    plain.write_text("#!/bin/sh\nexit 0\n")  # a script that would confirm, were it executable
    ok = script(tmp_path / "ok", "exit 0\n")
    (tmp_path / "directory").mkdir()
    assert LocalAuthFactor(plain).confirm("x") is False
    assert LocalAuthFactor(tmp_path / "directory").confirm("x") is False
    assert LocalAuthFactor(ok).confirm("a reason with a NUL \0 in it") is False
    assert LocalAuthFactor(ok).confirm("x") is True


def test_yubikey_waits_a_minute_and_asks_the_slot_and_the_ykman_it_is_given():
    seen = []
    key = YubiKeyFactor(slot=1, ykman="/opt/homebrew/bin/ykman",
                        run=recording_run(SimpleNamespace(returncode=0, stdout=RESPONSE + "\n"), seen))
    assert key.confirm("x") is True
    [(argv, kw)] = seen
    assert argv[:4] == ["/opt/homebrew/bin/ykman", "otp", "calculate", "1"] and len(argv) == 5
    assert kw["timeout"] == 60 and not kw.get("shell")


def test_yubikey_asks_a_fresh_challenge_of_16_random_bytes_each_time():
    seen = []
    key = YubiKeyFactor(run=recording_run(SimpleNamespace(returncode=0, stdout=RESPONSE), seen))
    for _ in range(3):
        key.confirm("x")
    challenges = [argv[4] for argv, _ in seen]
    assert all(re.fullmatch(r"[0-9a-f]{32}", challenge) for challenge in challenges)
    assert len(set(challenges)) == 3


@pytest.mark.parametrize("stdout", [RESPONSE, RESPONSE + "\n", RESPONSE + "\r\n", " " + RESPONSE + " \n"])
def test_yubikey_confirms_forty_hex_characters_after_a_clean_exit(stdout):
    assert YubiKeyFactor(run=lambda argv, **kw: SimpleNamespace(returncode=0, stdout=stdout)).confirm("x") is True


@pytest.mark.parametrize("returncode,stdout", [
    (0, ""), (0, "\n"), (0, RESPONSE[:39]), (0, RESPONSE + "0"), (0, "g" + RESPONSE[1:]),
    (0, RESPONSE[:20] + " " + RESPONSE[20:]), (0, "0x" + RESPONSE[2:]),
    (0, "Touch your YubiKey...\n" + RESPONSE), (0, RESPONSE + "\n" + RESPONSE),
    (1, RESPONSE), (2, RESPONSE + "\n"), (-9, RESPONSE),
])
def test_yubikey_refuses_any_other_answer_and_any_failed_exit(returncode, stdout):
    seen = SimpleNamespace(returncode=returncode, stdout=stdout)
    assert YubiKeyFactor(run=lambda argv, **kw: seen).confirm("x") is False


def test_yubikey_runs_ykman_for_real_and_reads_the_answer_from_stdout_alone(tmp_path):
    ykman = script(tmp_path / "ykman", f"""echo "Touch your YubiKey..." >&2
[ "$#" = 4 ] && [ "$1" = otp ] && [ "$2" = calculate ] && [ "$3" = 2 ] || exit 3
case "$4" in *[!0-9a-f]*|"") exit 4 ;; esac
[ "${{#4}}" = 32 ] || exit 5
echo {RESPONSE}
""")
    assert YubiKeyFactor(ykman=str(ykman)).confirm("x") is True
    assert YubiKeyFactor(ykman=str(tmp_path / "missing")).confirm("x") is False
    assert YubiKeyFactor(slot=1, ykman=str(ykman)).confirm("x") is False  # the stand-in answers slot 2 only
    garbled = script(tmp_path / "garbled", 'printf "\\377\\376\\n"\n')  # a clean exit, and bytes that are not text
    assert YubiKeyFactor(ykman=str(garbled)).confirm("x") is False


@pytest.mark.parametrize("make", MAKERS, ids=["localauth", "yubikey"])
@pytest.mark.parametrize("error", CANNOT_ANSWER, ids=lambda error: type(error).__name__)
def test_a_factor_that_cannot_answer_has_not_confirmed(make, error):
    assert make(failing_run(error)).confirm("x") is False


def test_nofactor_confirms_whatever_it_is_asked():
    assert NoFactor().confirm("anything") is True and NoFactor().confirm("") is True


@pytest.mark.parametrize("env,factor", [("prod", "localauth"), ("prod", "yubikey"), ("dev", "none")])
def test_every_factor_is_named_as_gateway_toml_names_it(tmp_path, env, factor):
    assert factor_for(config(tmp_path, env, factor)).name == factor


def test_factor_for_localauth_runs_the_helper_in_the_state_directorys_bin(tmp_path):
    (tmp_path / "bin").mkdir()
    script(tmp_path / "bin" / "hera-factor", '[ "$1" = "Pair iPhone with the agent inbox" ]\n')
    prod = factor_for(config(tmp_path))
    assert isinstance(prod, LocalAuthFactor)
    assert prod.confirm("Pair iPhone with the agent inbox") is True
    assert prod.confirm("something else") is False


def test_factor_for_a_name_it_does_not_know_is_an_error_and_never_no_factor(tmp_path):
    cfg = dataclasses.replace(config(tmp_path), factor="touchid")
    with pytest.raises(ValueError):
        factor_for(cfg)


def test_none_is_for_the_development_gateway_alone(tmp_path):
    prod = dataclasses.replace(config(tmp_path), factor="none")  # a Config that `load_config` never makes
    with pytest.raises(ValueError):
        factor_for(prod)


def test_the_helper_asks_for_biometrics_or_a_companion_and_hides_the_password_button():
    # A prompt cannot be answered in a test, so the two lines that keep a password out are read from the source.
    source = HELPER_SOURCE.read_text()
    policies = re.findall(r"\.deviceOwnerAuthentication\w*", source)
    assert policies == [".deviceOwnerAuthenticationWithBiometricsOrCompanion"]
    assert 'localizedFallbackTitle = ""' in source


@pytest.mark.skipif(sys.platform != "darwin" or shutil.which("swiftc") is None,
                    reason="the helper builds on a Mac with swiftc")
def test_the_helper_builds_and_exits_1_without_a_reason_instead_of_prompting(tmp_path):
    helper = tmp_path / "hera-factor"
    built = subprocess.run(["swiftc", "-Onone", str(HELPER_SOURCE), "-o", str(helper)], capture_output=True, text=True)
    assert built.returncode == 0, built.stderr
    for argv in ([], [""], ["one", "two"]):  # never a real reason: that would put a prompt on hera's screen
        done = subprocess.run([str(helper), *argv], capture_output=True, text=True, timeout=30)
        assert (done.returncode, done.stdout, done.stderr) == (1, "", "usage: hera-factor REASON\n")
