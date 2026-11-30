# gateway/tests/test_factor.py
from agent_inbox.config import load_config
from agent_inbox.factor import LocalAuthFactor, YubiKeyFactor, NoFactor, factor_for
import dataclasses, re, shutil, sqlite3, subprocess, sys
from pathlib import Path
from types import SimpleNamespace
import pytest
import hashlib
import json
import logging
import stat
from contextlib import closing
from agent_inbox import cli
from agent_inbox.cli import main
from agent_inbox.config import StatePaths, replace_file
from agent_inbox.server import serve_lock
from agent_inbox.store import open_store

def test_localauth_runs_the_helper_with_the_reason(tmp_path):
    helper = tmp_path / "hera-factor"
    helper.write_text('#!/bin/sh\n[ "$1" = "Pair iPhone with the agent inbox" ]\n'); helper.chmod(0o755)
    # Amended for the coordinator's ruling on Task 9: a helper runs only under the SHA-256 recorded for it.
    assert LocalAuthFactor(helper, recorded(helper)).confirm("Pair iPhone with the agent inbox") is True
    assert LocalAuthFactor(helper, recorded(helper)).confirm("anything else") is False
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


def recorded(helper):
    """The SHA-256 of `helper` as `agent-inbox factor install` records it."""
    return hashlib.sha256(Path(helper).read_bytes()).hexdigest()


def config(tmp_path, env="prod", factor="localauth", helper_sha256=None):
    record = "" if helper_sha256 is None else f'factor_helper_sha256 = "{helper_sha256}"\n'
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "{factor}"\n{record}')
    return load_config(env, state_dir=tmp_path)


def recording_run(done, seen):
    """A `run` that notes what it was called with and answers `done`."""
    def run(argv, **kw):
        seen.append((argv, kw))
        return done
    return run


def failing_run(error, tried):
    """A `run` that notes each call in `tried` and raises `error`."""
    def run(argv, **kw):
        tried.append(argv)
        raise error
    return run


# Each way a factor can fail to answer; a factor that cannot answer has not confirmed.
CANNOT_ANSWER = [FileNotFoundError(2, "No such file"), PermissionError(13, "Permission denied"),
                 OSError(8, "Exec format error"), ValueError("embedded null byte"),
                 subprocess.TimeoutExpired("factor", 60)]
# Amended for the coordinator's ruling on Task 9: the stand-in helper is a file whose SHA-256 is recorded, so that
# the run is reached; any readable file serves, as `run` stands in for running it.
MAKERS = [lambda run: LocalAuthFactor(Path(__file__), recorded(__file__), run=run), lambda run: YubiKeyFactor(run=run)]


def test_localauth_hands_the_helper_the_reason_as_one_argument_and_waits_two_minutes(tmp_path):
    seen, helper = [], script(tmp_path / "hera-factor", "exit 0\n")  # amended: a helper whose SHA-256 is recorded
    reason = 'Pair "iPhone"; $(touch pwned) \n`id`'
    factor = LocalAuthFactor(helper, recorded(helper), run=recording_run(SimpleNamespace(returncode=0), seen))
    assert factor.confirm(reason) is True
    [(argv, kw)] = seen
    assert argv == [str(helper), reason]
    assert kw["timeout"] == 120 and not kw.get("shell")


@pytest.mark.parametrize("body,confirmed", [("exit 0", True), ("exit 1", False), ("exit 2", False),
                                            ("exit 255", False), ("kill -KILL $$", False)])
def test_localauth_confirms_on_exit_zero_and_nothing_else(tmp_path, body, confirmed):
    helper = script(tmp_path / "hera-factor", body + "\n")
    assert LocalAuthFactor(helper, recorded(helper)).confirm("x") is confirmed  # amended: its SHA-256 recorded


def test_localauth_refuses_what_the_system_will_not_run(tmp_path):
    # Amended for the coordinator's ruling on Task 9: each helper's SHA-256 is recorded, so the system's refusal is
    # what is tested; a directory has no bytes to hash and is refused before any run.
    plain = tmp_path / "plain"
    plain.write_text("#!/bin/sh\nexit 0\n")  # a script that would confirm, were it executable
    ok = script(tmp_path / "ok", "exit 0\n")
    (tmp_path / "directory").mkdir()
    assert LocalAuthFactor(plain, recorded(plain)).confirm("x") is False
    assert LocalAuthFactor(tmp_path / "directory", recorded(ok)).confirm("x") is False
    assert LocalAuthFactor(ok, recorded(ok)).confirm("a reason with a NUL \0 in it") is False
    assert LocalAuthFactor(ok, recorded(ok)).confirm("x") is True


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
    tried = []
    assert make(failing_run(error, tried)).confirm("x") is False and len(tried) == 1  # amended: the run was reached


def test_nofactor_confirms_whatever_it_is_asked():
    assert NoFactor().confirm("anything") is True and NoFactor().confirm("") is True


@pytest.mark.parametrize("env,factor", [("prod", "localauth"), ("prod", "yubikey"), ("dev", "none")])
def test_every_factor_is_named_as_gateway_toml_names_it(tmp_path, env, factor):
    assert factor_for(config(tmp_path, env, factor)).name == factor


def test_factor_for_localauth_runs_the_helper_in_the_state_directorys_bin(tmp_path):
    (tmp_path / "bin").mkdir()
    helper = script(tmp_path / "bin" / "hera-factor", '[ "$1" = "Pair iPhone with the agent inbox" ]\n')
    # Amended for the coordinator's ruling on Task 9: under the SHA-256 that gateway.toml records, and no other.
    prod = factor_for(config(tmp_path, helper_sha256=recorded(helper)))
    assert isinstance(prod, LocalAuthFactor)
    assert prod.confirm("Pair iPhone with the agent inbox") is True
    assert prod.confirm("something else") is False
    assert factor_for(config(tmp_path)).confirm("Pair iPhone with the agent inbox") is False


def test_factor_for_a_name_it_does_not_know_is_an_error_and_never_no_factor(tmp_path):
    cfg = dataclasses.replace(config(tmp_path), factor="touchid")
    with pytest.raises(ValueError):
        factor_for(cfg)


def test_none_in_production_is_no_factor_and_confirms_without_asking(tmp_path):
    prod = dataclasses.replace(config(tmp_path), factor="none")  # gateway.toml's `factor = "none"` (J80, J81)
    factor = factor_for(prod)
    assert isinstance(factor, NoFactor) and factor.name == "none"
    assert factor.confirm("Pair phone") is True


# The coordinator's ruling on Task 9: `localauth` runs its helper only while the helper's SHA-256 is the one
# `agent-inbox factor install` recorded in gateway.toml, and refuses any other, logging `factor_helper_mismatch`.

def test_localauth_runs_the_helper_only_while_its_sha256_is_the_one_recorded(tmp_path, caplog, capsys):
    ran = tmp_path / "ran"
    helper = script(tmp_path / "hera-factor", f'echo ran >> "{ran}"\n')
    caplog.set_level(logging.INFO, logger="agent_inbox")
    before = recorded(helper)
    assert LocalAuthFactor(helper, before).confirm("x") is True and ran.read_text() == "ran\n"
    helper.write_text(helper.read_text() + "exit 0\n")  # another helper in its place, still one that would confirm
    for sha256 in (before, None, recorded(helper).upper()):  # the old record, none at all, the right one misspelt
        assert LocalAuthFactor(helper, sha256).confirm("x") is False
    assert ran.read_text() == "ran\n"  # none of the three ran
    assert [json.loads(record.getMessage())["event"] for record in caplog.records] == ["factor_helper_mismatch"] * 3
    line = f"{helper} does not match factor_helper_sha256 in gateway.toml: install it with agent-inbox factor install\n"
    assert capsys.readouterr() == ("", line * 3)
    assert LocalAuthFactor(helper, recorded(helper)).confirm("x") is True and ran.read_text() == "ran\nran\n"


# The coordinator's ruling on Task 10d: `agent-inbox pair` sets up no log handler, so the refusal of a helper that does
# not match is written to the audit as `factor-mismatch`, beside the line on stderr, and outlives the terminal.

T0 = 1794090000.0


def newest_record(tmp_path):
    """The body of the newest audit record in the store of the state directory `tmp_path`."""
    with closing(open_store(tmp_path / "inbox.sqlite3")) as db:
        row = db.execute("SELECT body FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
    return None if row is None else json.loads(row["body"])


def paired_at_hera(tmp_path):
    """`agent-inbox pair --name iPhone` on the state in `tmp_path` while a gateway serves it, as `pair` requires
    (amended for F17 of the whole-branch review): its exit status."""
    with serve_lock(StatePaths.of(state_dir=tmp_path)):
        return main(["--state-dir", str(tmp_path), "pair", "--name", "iPhone"])


@pytest.mark.parametrize("case", ["another helper", "nothing recorded", "no helper", "neither"])
def test_pair_records_a_helper_it_refused_in_the_audit(tmp_path, monkeypatch, capsys, case):
    (tmp_path / "bin").mkdir()
    helper = script(tmp_path / "bin" / "hera-factor", "exit 0\n")  # a helper that would confirm, were it run
    found, helper_sha256 = recorded(helper), None if case in ("nothing recorded", "neither") else "0" * 64
    if case in ("no helper", "neither"):
        helper.unlink()
        found = None
    config(tmp_path, helper_sha256=helper_sha256)
    monkeypatch.setattr(cli, "time", SimpleNamespace(time=lambda: T0))
    assert paired_at_hera(tmp_path) == 1
    assert capsys.readouterr() == ("", f"{helper} does not match factor_helper_sha256 in gateway.toml: install it "
                                       "with agent-inbox factor install\nhera's factor was not given: nothing paired\n")
    assert newest_record(tmp_path) == {"op": "factor-mismatch", "at": "2026-11-07T22:20:00.000Z", "seq": 1,
                                       "helper_sha256": found, "recorded_sha256": helper_sha256}


def test_pair_records_no_mismatch_when_the_helper_matches_and_john_refuses(tmp_path, capsys):
    (tmp_path / "bin").mkdir()
    helper = script(tmp_path / "bin" / "hera-factor", "exit 1\n")  # the helper as installed, and John's Cancel
    config(tmp_path, helper_sha256=recorded(helper))
    assert paired_at_hera(tmp_path) == 1
    assert capsys.readouterr() == ("", "hera's factor was not given: nothing paired\n")
    assert newest_record(tmp_path) is None


def test_pair_still_refuses_a_helper_whose_refusal_cannot_be_recorded_and_says_so(tmp_path, monkeypatch, capsys):
    (tmp_path / "bin").mkdir()
    helper = script(tmp_path / "bin" / "hera-factor", "exit 0\n")
    config(tmp_path, helper_sha256="0" * 64)

    def locked(db, body, now):
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(cli, "append_audit", locked)
    assert paired_at_hera(tmp_path) == 1
    assert capsys.readouterr().err == (
        f"{helper} does not match factor_helper_sha256 in gateway.toml: install it with agent-inbox factor install\n"
        f"the refusal could not be recorded in {tmp_path / 'inbox.sqlite3'}: database is locked\n"
        "hera's factor was not given: nothing paired\n")
    assert newest_record(tmp_path) is None


def test_gateway_toml_records_the_helpers_sha256_in_lowercase_hex_or_nothing(tmp_path):
    assert config(tmp_path).factor_helper_sha256 is None
    assert config(tmp_path, helper_sha256="0" * 64).factor_helper_sha256 == "0" * 64
    for value in ('"' + "A" * 64 + '"', '"' + "0" * 63 + '"', '"' + "0" * 65 + '"', '""', "7", "true"):
        toml = f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor_helper_sha256 = {value}\n'
        (tmp_path / "gateway.toml").write_text(toml)
        with pytest.raises(ValueError):
            load_config("prod", state_dir=tmp_path)


def test_factor_install_copies_the_helper_into_bin_then_records_its_sha256(tmp_path, capsys):
    state, build = tmp_path / "state", tmp_path / "build"
    state.mkdir()
    build.mkdir()
    toml = '# hera\nlan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor = "localauth"\n'
    (state / "gateway.toml").write_text(toml)
    mode = stat.S_IMODE((state / "gateway.toml").stat().st_mode)
    helper = script(build / "hera-factor", '[ "$1" = "Pair iPhone with the agent inbox" ]\n')
    installed = state / "bin" / "hera-factor"
    assert main(["--state-dir", str(state), "factor", "install", str(helper)]) == 0
    assert capsys.readouterr() == (f"installed {installed}: SHA-256 {recorded(helper)}\n", "")
    assert installed.read_bytes() == helper.read_bytes()
    assert [stat.S_IMODE(path.stat().st_mode) for path in (installed, state / "bin")] == [0o700, 0o700]
    assert (state / "gateway.toml").read_text() == toml + f'factor_helper_sha256 = "{recorded(helper)}"\n'
    assert stat.S_IMODE((state / "gateway.toml").stat().st_mode) == mode
    cfg = load_config("prod", state_dir=state)
    assert cfg.factor_helper_sha256 == recorded(helper)
    assert factor_for(cfg).confirm("Pair iPhone with the agent inbox") is True
    rebuilt = script(build / "hera-factor-2", "exit 0\n")  # installed again: the helper and its one line replaced
    (state / "bin").chmod(0o755)
    assert main(["--state-dir", str(state), "factor", "install", str(rebuilt)]) == 0
    assert installed.read_bytes() == rebuilt.read_bytes() and stat.S_IMODE((state / "bin").stat().st_mode) == 0o700
    assert (state / "gateway.toml").read_text() == toml + f'factor_helper_sha256 = "{recorded(rebuilt)}"\n'
    assert sorted(path.name for path in state.iterdir()) == ["bin", "gateway.toml"]  # no temporary file left
    assert [path.name for path in (state / "bin").iterdir()] == ["hera-factor"]


# Amended for the coordinator's ruling on the whole-branch review's triage: gateway.toml takes only the keys it lists,
# none of them a table, so `factor install` on a file with a table is refused before it runs; the writer still puts
# its line before the first table of a file written by hand (the two tests after this one).
@pytest.mark.parametrize("before,after", [
    ('lan = "192.168.1.20"\nfactor_helper_sha256 = "' + "0" * 64 + '" # by hand\nwg = "10.6.0.1"\n',
     'lan = "192.168.1.20"\nfactor_helper_sha256 = "{}"\nwg = "10.6.0.1"\n'),
    ('lan = "192.168.1.20"\nwg = "10.6.0.1"', 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nfactor_helper_sha256 = "{}"\n')],
    ids=["in place of the one there", "after a last line with no newline"])
def test_factor_install_writes_the_one_line_among_the_top_level_keys(tmp_path, capsys, before, after):
    (tmp_path / "gateway.toml").write_text(before)
    helper = script(tmp_path / "built", "exit 0\n")
    assert main(["--state-dir", str(tmp_path), "factor", "install", str(helper)]) == 0
    assert (tmp_path / "gateway.toml").read_text() == after.format(recorded(helper))


def test_the_helpers_line_goes_before_the_first_table_of_a_file_written_by_hand(tmp_path):
    from agent_inbox.config import record_factor_helper_sha256
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    (tmp_path / "gateway.toml").write_text('lan = "192.168.1.20"\nwg = "10.6.0.1"\n\n[later]\nnote = "a table"\n')
    record_factor_helper_sha256(cfg, "a" * 64)
    assert (tmp_path / "gateway.toml").read_text() == ('lan = "192.168.1.20"\nwg = "10.6.0.1"\n\n'
                                                      'factor_helper_sha256 = "' + "a" * 64 + '"\n'
                                                      '[later]\nnote = "a table"\n')


def test_factor_install_refuses_a_gateway_toml_with_a_table_and_changes_nothing(tmp_path, capsys):
    toml = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n\n[later]\nnote = "a table of its own"\n'
    (tmp_path / "gateway.toml").write_text(toml)
    helper = script(tmp_path / "built", "exit 0\n")
    assert main(["--state-dir", str(tmp_path), "factor", "install", str(helper)]) == 2
    assert capsys.readouterr().err == "agent-inbox: gateway.toml: key not listed: later\n"
    assert (tmp_path / "gateway.toml").read_text() == toml and not (tmp_path / "bin").exists()


def test_factor_install_writes_nothing_it_cannot_read_back_as_written(tmp_path, capsys):
    # A line that only looks like the key, inside a multi-line string, would change the string if it were replaced.
    # Amended for the coordinator's ruling on the whole-branch review's triage: the string is a listed key's, `name`.
    toml = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\nname = """\nfactor_helper_sha256 = "mine"\n"""\n'
    (tmp_path / "gateway.toml").write_text(toml)
    helper = script(tmp_path / "built", "exit 0\n")
    assert main(["--state-dir", str(tmp_path), "factor", "install", str(helper)]) == 1
    assert capsys.readouterr().err == ("gateway.toml: factor_helper_sha256 cannot be written in place; "
                                       f'set factor_helper_sha256 = "{recorded(helper)}" by hand\n')
    assert (tmp_path / "gateway.toml").read_text() == toml


def test_factor_install_records_nothing_for_a_helper_it_could_not_put_in_place(tmp_path, capsys):
    toml = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
    (tmp_path / "gateway.toml").write_text(toml)
    (tmp_path / "bin").write_text("a file where bin/ should be\n")
    helper = script(tmp_path / "built", "exit 0\n")
    assert main(["--state-dir", str(tmp_path), "factor", "install", str(helper)]) == 1
    assert capsys.readouterr().err.startswith(f"cannot install into {tmp_path / 'bin'}: ")
    assert (tmp_path / "gateway.toml").read_text() == toml


def test_a_file_replaced_whole_leaves_nothing_beside_it_when_the_rename_fails(tmp_path):
    (tmp_path / "target").mkdir()
    (tmp_path / "target" / "inside").write_text("a directory with something in it cannot be renamed over\n")
    with pytest.raises(OSError):
        replace_file(tmp_path / "target", b"data", 0o600)
    assert sorted(path.name for path in tmp_path.iterdir()) == ["target"]


def test_factor_install_refuses_a_helper_it_cannot_read_and_changes_nothing(tmp_path, capsys):
    toml = 'lan = "192.168.1.20"\nwg = "10.6.0.1"\n'
    (tmp_path / "gateway.toml").write_text(toml)
    (tmp_path / "directory").mkdir()
    for source in (tmp_path / "missing", tmp_path / "directory"):
        assert main(["--state-dir", str(tmp_path), "factor", "install", str(source)]) == 1
        assert capsys.readouterr().err.startswith(f"cannot read {source}: ")
    assert (tmp_path / "gateway.toml").read_text() == toml and not (tmp_path / "bin").exists()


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
