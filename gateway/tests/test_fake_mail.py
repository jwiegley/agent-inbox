# gateway/tests/test_fake_mail.py
# agent-mail's stand-in for the development fleet (C4.6; Task 13 of the dashboard plan): its two answers, read by the
# gateway's own parsers, and its refusal of every other call. No test here runs agent-mail itself: `main` is called in
# this process, and the wrapper, devbin/agent-mail, runs the stand-in alone.
import ast, json, os, subprocess, sys
from pathlib import Path
import pytest
from agent_inbox.config import DEV_AGENT_MAIL
from agent_inbox.devfleet import fake_cli, fake_mail, fleet
from agent_inbox.readers.agentmail import MailReader, parse_channels, parse_doctor
from agent_inbox.readers.run import run_text
from tests.helpers import CTX_NOW, dev_state, make_ctx, run

def test_the_stand_ins_text_is_read_as_agent_mails(tmp_path):
    text = fake_mail.channels_text(fleet.MAIL, "hera"); lines = text.splitlines()
    assert lines[0] == "agent-mail: 3 channel(s)" and lines[-2].startswith("known sessions (approximate")
    assert lines[-1] == "bound name none; host hera; watch backend poll; mailbox on NFS: not checked"
    channels, cut = parse_channels(text)
    assert cut is False and [(c.name, c.purpose, c.posts_7d, c.subscribers) for c in channels] == [
        ("dev-fleet", "The fixture fleet's pins", 12, ("dev-steward", "dev-worker")),
        ("dev-quiet", "A topic nobody posts on", 0, ()), ("fleet", "Fleet-wide notices; every host reads them", 3, ())]
    assert channels[0].last_post is not None and channels[1].last_post is None
    quiet, paused = (fake_mail.doctor_text({"paused": p}, tmp_path / "fleet.json") for p in (False, True))
    assert (parse_doctor(quiet[0]), quiet[1], parse_doctor(paused[0]), paused[1]) == (False, 0, True, 1)
    assert paused[0].splitlines()[1] == f"finding: paused: {tmp_path / 'fleet.json'} exists, so this host sends nothing and rings no doorbell"

@pytest.mark.parametrize("argv", [["pending", "nix"], ["signals"], ["probe"], ["channels", "nix"], ["doctor", "nix"],
                                  ["send"], [], ["channels", "--dir", "/x"], ["watch", "x", "--doorbell"]])
def test_the_stand_in_refuses_everything_else_and_writes_nothing(tmp_path, monkeypatch, capsys, argv):
    cfg = dev_state(tmp_path); monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    before = sorted((p, p.stat().st_mtime_ns) for p in cfg.state_dir.rglob("*"))
    assert fake_mail.main(argv) == 2 and capsys.readouterr().out == ""
    assert sorted((p, p.stat().st_mtime_ns) for p in cfg.state_dir.rglob("*")) == before

def test_the_stand_in_answers_from_the_fleets_mail_and_the_mail_reader_reads_it(tmp_path, monkeypatch, capsys):
    cfg = dev_state(tmp_path); monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    assert fake_mail.main(["channels"]) == 0 and len(parse_channels(capsys.readouterr().out)[0]) == 3
    assert fake_mail.main(["doctor"]) == 0 and parse_doctor(capsys.readouterr().out) is False
    fleet.set_mail(cfg, paused=True)
    assert fake_mail.main(["doctor"]) == 1 and parse_doctor(capsys.readouterr().out) is True
    monkeypatch.delenv("AGENT_INBOX_STATE"); assert fake_mail.main(["channels"]) == 2
    assert cfg.agent_mail == str(DEV_AGENT_MAIL) and os.access(DEV_AGENT_MAIL, os.X_OK)


# Everything below goes beyond the tests above: the texts whole, as agent-mail prints them; the fleet's `mail` as
# `write_fleet` stamps it; what the stand-in says of a state it cannot answer from; and the wrapper, which the
# gateway's own reader runs.

GATEWAY = Path(__file__).resolve().parents[1]

def wrapper_python(gateway=GATEWAY):
    """The interpreter that the stand-in's wrapper runs, `<gateway>/.venv/bin/python`. Each test that runs
    devbin/agent-mail asks for it first, and in a tree that has none, as a `git archive` copy, the test fails, saying
    so, and is not skipped (M38 of the dashboard's whole-branch review): these are the only tests that run the
    wrapper, which the Global Constraints hold to running nothing without TMUX_TMPDIR, and a count of `passed` from
    such a tree would hide that it was never run."""
    python = gateway / ".venv/bin/python"
    if not python.exists():
        pytest.fail(f"{python} is not there, and devbin/agent-mail runs it: make the venv, or link it (README, 'Set up "
                    "and test'), before this file's count is read", pytrace=False)
    return python

def test_a_tree_without_the_venv_fails_the_tests_that_run_the_wrapper_and_skips_none(tmp_path):
    with pytest.raises(pytest.fail.Exception, match="devbin/agent-mail runs it: make the venv"):
        wrapper_python(tmp_path)
    assert wrapper_python() == GATEWAY / ".venv/bin/python"
    wrapper = DEV_AGENT_MAIL.read_text()
    assert 'exec "$here/.venv/bin/python" -P -m agent_inbox.devfleet.fake_mail "$@"' in wrapper   # what it runs
    for test in (test_the_wrapper_finds_the_state_from_tmux_tmpdir_and_runs_nothing_without_it,
                 test_the_gateways_mail_reader_reads_the_topics_and_the_pause_through_the_wrapper):
        assert not hasattr(test, "pytestmark")                                   # no skip, and no other mark
        assert "wrapper_python" in test.__code__.co_names                         # and each asks for the interpreter

def fleet_doc(cfg):
    return json.loads((cfg.state_dir / "fleet" / "fleet.json").read_text())

def test_the_channels_text_is_agent_mails_line_for_line_and_the_doctors_two_texts_are_whole(tmp_path):
    assert fake_mail.channels_text(fleet.MAIL, "hera") == (
        "agent-mail: 3 channel(s)\n"
        "+dev-fleet: The fixture fleet's pins; 12 post(s) in 7 days; last post 20261112T184803Z; "
        "subscribers listed: dev-steward, dev-worker\n"
        "+dev-quiet: A topic nobody posts on; 0 post(s) in 7 days; last post none; subscribers listed: none\n"
        "+fleet: Fleet-wide notices; every host reads them; 3 post(s) in 7 days; last post 20261112T184803Z; "
        "subscribers listed: none\n"
        "known sessions (approximate; member records are written by peers): none\n"
        "bound name none; host hera; watch backend poll; mailbox on NFS: not checked\n")
    none = fake_mail.channels_text({"channels": [], "paused": False}, "other")
    assert none.splitlines()[0] == "agent-mail: 0 channel(s)" and none.splitlines()[-1].startswith("bound name none; host other; ")
    assert parse_channels(none) == ([], False)
    where = tmp_path / "fleet.json"
    assert fake_mail.doctor_text({"paused": False}, where) == ("agent-mail doctor: 0 finding(s)\npaused: no\n", 0)
    assert fake_mail.doctor_text({"paused": True}, where) == (
        f"agent-mail doctor: 1 finding(s)\nfinding: paused: {where} exists, so this host sends nothing and rings no "
        "doorbell\n", 1)

def test_the_fleet_writes_its_mail_with_the_stamp_of_the_writing_and_leaves_the_constant_as_it_is(tmp_path):
    assert fleet.MAIL == {"channels": [
        {"name": "dev-fleet", "purpose": "The fixture fleet's pins", "posts_7d": 12, "last_post": "20261112T184803Z",
         "subscribers": ["dev-steward", "dev-worker"]},
        {"name": "dev-quiet", "purpose": "A topic nobody posts on", "posts_7d": 0, "last_post": None,
         "subscribers": []},
        {"name": "fleet", "purpose": "Fleet-wide notices; every host reads them", "posts_7d": 3,
         "last_post": "20261112T184803Z", "subscribers": []}], "paused": False}
    # M12 of the dashboard's whole-branch review: in the order agent-mail prints them, the channels by name and each
    # one's subscribers by name (its `list_channels`), so that the fleet shows no order production never gives
    names = [channel["name"] for channel in fleet.MAIL["channels"]]
    assert names == sorted(names) and len(names) == 3
    assert all(channel["subscribers"] == sorted(channel["subscribers"]) for channel in fleet.MAIL["channels"])
    assert len(fleet.MAIL["channels"][0]["subscribers"]) == 2                      # one with two, so the order shows
    kept = json.dumps(fleet.MAIL)
    cfg = dev_state(tmp_path); doc = fleet_doc(cfg); mail = doc["mail"]
    (written,) = {row["last_activity_at"] for row in doc["sessions"]}                # `2026-11-13T05:10:00Z`
    stamp = written.replace("-", "").replace(":", "")                                # the same second, as a steward's stamp
    assert [c["last_post"] for c in mail["channels"]] == [stamp, None, stamp] and mail["paused"] is False
    unstamped = lambda m: [{**c, "last_post": None} for c in m["channels"]]
    assert unstamped(mail) == unstamped(fleet.MAIL) and json.dumps(fleet.MAIL) == kept
    channels, cut = parse_channels(fake_mail.channels_text(mail, "hera"))
    assert cut is False and [c.last_post is not None for c in channels] == [True, False, True]

def test_the_stand_in_answers_nothing_from_a_state_that_is_not_the_fleets(tmp_path, monkeypatch, capsys):
    cfg = dev_state(tmp_path); path = cfg.state_dir / "fleet" / "fleet.json"; whole = path.read_text()
    said = lambda: capsys.readouterr()
    monkeypatch.delenv("AGENT_INBOX_STATE", raising=False)
    for call in ("channels", "doctor"):
        assert fake_mail.main([call]) == 2 and said().err == "agent-mail (development fleet): AGENT_INBOX_STATE is unset\n"
    monkeypatch.setenv("AGENT_INBOX_STATE", str(cfg.state_dir))
    for text in (json.dumps({k: v for k, v in json.loads(whole).items() if k != "mail"}), "[]", "{", '{"mail": []}',
                 '{"mail": {"channels": {}, "paused": false}}', '{"mail": {"channels": [], "paused": "no"}}',
                 '{"mail": {"channels": [{"name": "fleet"}], "paused": false}}'):
        path.write_text(text)
        for call in ("channels", "doctor"):  # a fleet with no mail of the form: one line, and no traceback
            code, (out, err) = fake_mail.main([call]), said()
            assert (code, out) == (2, "") and err.startswith("agent-mail (development fleet): ") and err.count("\n") == 1
    path.unlink()
    assert fake_mail.main(["channels"]) == 2 and "no fixture fleet" in said().err
    path.write_text(whole); (cfg.state_dir / "tmux").rmdir()  # no tmux directory: the state is no fleet's
    assert fake_mail.main(["doctor"]) == 2 and said() == ("", f"agent-mail (development fleet): {cfg.state_dir / 'tmux'} "
                                                          "is not a directory: no fixture fleet\n")
    assert fake_mail.main(["pending", "nix"]) == 2 and said() == (
        "", "agent-mail (development fleet): not a call the development fleet takes: pending nix\n")

def test_the_stand_in_imports_the_standard_library_alone_and_names_the_fleets_files_as_agent_decks_does():
    tree = ast.parse(Path(fake_mail.__file__).read_text())
    imported = {alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
    imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert imported == {"json", "os", "sys", "pathlib"} and imported <= sys.stdlib_module_names
    assert (fake_mail.STATE_ENV, fake_mail.FLEET_FILE, fake_mail.TMUX_DIR, fake_mail.REFUSED) == (
        fake_cli.STATE_ENV, fake_cli.FLEET_FILE, fake_cli.TMUX_DIR, fake_cli.REFUSED)

def test_the_wrapper_finds_the_state_from_tmux_tmpdir_and_runs_nothing_without_it(tmp_path):
    wrapper_python(); cfg = dev_state(tmp_path); caller = tmp_path / "caller"; caller.mkdir()
    (caller / "json.py").write_text("raise SystemExit('the caller\\'s json.py was imported')\n")  # `python -P`
    bare = {k: v for k, v in os.environ.items() if k not in ("AGENT_INBOX_STATE", "TMUX_TMPDIR")}
    env = {**bare, "TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""}
    ask = lambda env, *argv: subprocess.run([cfg.agent_mail, *argv], cwd=caller, capture_output=True, text=True,
                                            env=env, timeout=30)
    out = ask(env, "channels")
    assert out.returncode == 0 and out.stdout == fake_mail.channels_text(fleet_doc(cfg)["mail"], "hera")
    assert (ask(env, "doctor").returncode, ask(env, "doctor").stdout) == (0, "agent-mail doctor: 0 finding(s)\npaused: no\n")
    refused = ask(env, "pending", "nix")
    assert (refused.returncode, refused.stdout) == (2, "") and "not a call the development fleet takes" in refused.stderr
    # AGENT_INBOX_STATE names the state over TMUX_TMPDIR's parent
    elsewhere = ask({**env, "TMUX_TMPDIR": str(tmp_path / "elsewhere" / "tmux"), "AGENT_INBOX_STATE": str(tmp_path)}, "doctor")
    assert elsewhere.returncode == 0 and ask({**env, "TMUX_TMPDIR": str(tmp_path / "elsewhere" / "tmux")}, "doctor").returncode == 2
    for call in ("channels", "doctor"):
        nothing = ask({**bare, "AGENT_INBOX_STATE": str(tmp_path)}, call)
        assert (nothing.returncode, nothing.stdout) == (2, "") and "TMUX_TMPDIR is unset" in nothing.stderr

def test_the_gateways_mail_reader_reads_the_topics_and_the_pause_through_the_wrapper(tmp_path):
    wrapper_python(); ctx = make_ctx(tmp_path, "dev"); fleet.write_fleet(ctx.cfg); mail = MailReader(ctx); calls = []
    async def run_the_wrapper(argv, *, timeout, env=None, quiet=False):  # the reader's own call, given a loaded hera's time to start
        calls.append((argv, timeout, env))
        return await run_text(argv, timeout=60, env=env)
    ctx.run_text = run_the_wrapper
    run(mail.refresh_channels()); run(mail.refresh_doctor())
    assert calls == [([str(DEV_AGENT_MAIL), call], 15, {"TMUX_TMPDIR": str(tmp_path / "tmux"), "TMUX": ""})
                     for call in ("channels", "doctor")]
    assert [(c.name, c.posts_7d, c.subscribers) for c in mail.channels()] == [
        ("dev-fleet", 12, ("dev-steward", "dev-worker")), ("dev-quiet", 0, ()), ("fleet", 3, ())]
    assert (mail.truncated(), mail.paused(), mail.channels_status(CTX_NOW), mail.doctor_status(CTX_NOW)) == (
        False, False, "ok", "ok")
    fleet.set_mail(ctx.cfg, paused=True); run(mail.refresh_doctor())
    assert (mail.paused(), mail.doctor_status(CTX_NOW)) == (True, "ok")
    fleet.set_mail(ctx.cfg, paused=False); run(mail.refresh_doctor())
    assert mail.paused() is False
