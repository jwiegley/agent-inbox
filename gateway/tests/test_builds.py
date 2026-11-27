# gateway/tests/test_builds.py
import json, stat, subprocess
import pytest
from agent_inbox.builds import approve_build, request_refresh, read_results, check_build
from agent_inbox.health import Notices
from agent_inbox.vocab import GatewayError
from tests.helpers import make_ctx, open_ids

T0 = 1794090010.0
DEVICE = {"device_id": "7c1e2b9a40d3", "name": "iPhone"}

def app_repo(tmp_path):
    repo = tmp_path / "app-repo"; (repo / "app").mkdir(parents=True)
    run_git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
    run_git("init", "-q"); run_git("config", "user.email", "t@example.com"); run_git("config", "user.name", "t")
    run_git("config", "commit.gpgsign", "false")  # hera's global config signs every commit, with John's key
    (repo / "app" / "Main.swift").write_text("// 1\n"); run_git("add", "."); run_git("commit", "-q", "-m", "app 1")
    return repo, run_git("rev-parse", "HEAD")

def test_approve_writes_the_file_and_requests_a_refresh(tmp_path):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    got = approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    approved = ctx.cfg.builds_dir / "approved.json"
    doc = json.loads(approved.read_text())
    assert (doc["v"], doc["commit"], doc["approved_by"], doc["audit_seq"]) == (1, commit, "terminal", got["audit_seq"])
    assert stat.S_IMODE(approved.stat().st_mode) == 0o600
    assert json.loads((ctx.cfg.refresh_dir / "request.json").read_text())["trigger"] == "approval"
    with pytest.raises(GatewayError) as e:
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert e.value.code == "already_approved"

def test_a_device_approves_only_a_listed_commit(tmp_path):
    repo, first = app_repo(tmp_path)
    run_git = lambda *a: subprocess.run(["git", "-C", str(repo), *a], check=True, capture_output=True, text=True).stdout.strip()
    (repo / "app" / "Main.swift").write_text("// 2\n"); run_git("commit", "-q", "-am", "app 2")
    second = run_git("rev-parse", "HEAD")
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, second, "terminal", T0, listed_only=False)
    with pytest.raises(GatewayError) as e:                     # first is neither head nor listed since second
        approve_build(ctx.db, ctx.cfg, first, "device:7c1e2b9a40d3", T0 + 1, listed_only=True)
    assert e.value.code == "unknown_commit"
    (repo / "app" / "Main.swift").write_text("// 3\n"); run_git("commit", "-q", "-am", "app 3")
    third = run_git("rev-parse", "HEAD")
    assert approve_build(ctx.db, ctx.cfg, third, "device:7c1e2b9a40d3", T0 + 2, listed_only=True)["commit"] == third

def test_refresh_rules(tmp_path):
    ctx = make_ctx(tmp_path)
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "wg", T0)
    assert e.value.code == "not_home"
    got = request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0)
    req = json.loads((ctx.cfg.refresh_dir / "request.json").read_text())
    assert (req["v"], req["request_id"], req["trigger"], req["device_id"], req["device_name"]) == (
        1, got["request_id"], "device", "7c1e2b9a40d3", "iPhone")
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0 + 60)
    assert e.value.code == "refresh_too_soon"
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, {"device_id": "aaaaaaaaaaaa", "name": "iPad"}, "lan", T0 + 60)
    assert e.value.code == "refresh_running"

def test_failed_result_raises_a_notice_and_moves(tmp_path):
    ctx = make_ctx(tmp_path)
    results = ctx.cfg.refresh_dir / "results"; results.mkdir(parents=True)
    (results / "r1.json").write_text(json.dumps({"v": 1, "run_id": "9c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b", "request_id": None,
        "trigger": "nightly", "started_at": "2026-11-08T10:00:00.000Z", "finished_at": "2026-11-08T10:05:00.000Z",
        "commit": "a" * 40, "xcode": {"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer", "version": "27.2", "build": "27C1"},
        "status": "failed", "devices": [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": "00008150-000A1B2C3D4E5F60",
        "status": "failed", "expires_at": "2026-11-10T18:00:00.000Z", "cause": "session_expired", "detail": "Your session has expired."}]}))
    (got,) = read_results(ctx.db, ctx.cfg, Notices(ctx), T0)
    assert got["status"] == "failed" and (results / "done" / "r1.json").exists() and not (results / "r1.json").exists()
    (item_id,) = [i for i in open_ids(ctx) if i.startswith("pipe:refresh-failed:")]
    from agent_inbox.store import get_item
    assert get_item(ctx.db, item_id)["ask"] == "Refresh failed on hera: session_expired · the iPhone's build expires 2026-11-10"

def test_unapproved_build_is_reported(tmp_path):
    ctx = make_ctx(tmp_path)
    assert not check_build(ctx.db, Notices(ctx), DEVICE, "b" * 40, T0)
    assert any(i.startswith("pipe:build-unapproved:") for i in open_ids(ctx))


# Beyond the brief's five: the files' rule, the review, the approval's refusals, record and files, the request's
# bounds, the results' shape, records, notices and moves, the request with no result, the build check, the three
# calls, the sync's check, the command and the health's last refresh.
import builtins, dataclasses, errno, logging, re, sqlite3
from contextlib import contextmanager
from pathlib import Path
from agent_inbox import builds
from agent_inbox.api.app import build_app
from agent_inbox.api.reads import sync_body
from agent_inbox.audit import append_audit, approvals, audit_body
from agent_inbox.builds import NO_RESULT, app_status, last_refreshes, write_json_atomic
from agent_inbox.gitrepo import DIFF_CAP
from agent_inbox.cli import main
from agent_inbox.clock import local_hhmm, ts
from agent_inbox.config import replace_file
from agent_inbox.health import Health
from agent_inbox.pairing import revoke_device, roster
from agent_inbox.store import get_item, head_seq, meta_get, meta_set, txn
from tests.helpers import client_for, enrol, run, signed

NOW = int(T0)
HOUR = 3600.0
RUN_ID = "9c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b"
SIG = {"keyid": "7c1e2b9a40d3.sig", "signature": "inbox=:x:", "signature_input": "inbox=(...)",
       "content_digest": "sha-256=:y:"}
TIMESTAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z")

def git(repo, *args):
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()

def commit_to(repo, name, text, subject):
    path = repo / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_text(text)
    git(repo, "add", "."); git(repo, "commit", "-q", "-m", subject)
    return git(repo, "rev-parse", "HEAD")

def records(ctx, op):
    return [json.loads(row["body"]) for row in ctx.db.execute("SELECT body FROM audit WHERE op = ? ORDER BY seq", (op,))]

def audit_count(ctx):
    return ctx.db.execute("SELECT COUNT(*) FROM audit").fetchone()[0]

def logged(caplog):
    return [json.loads(record.getMessage()) for record in caplog.records if record.name == "agent_inbox"]

def notices(ctx):
    return {i: get_item(ctx.db, i)["ask"] for i in open_ids(ctx) if i.startswith("pipe:")}

def entry(**fields):
    return {"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": "00008150-000A1B2C3D4E5F60", "status": "installed",
            "expires_at": "2026-11-15T10:00:00.000Z", "cause": None, "detail": None, **fields}

def result(*devices, **fields):
    return {"v": 1, "run_id": RUN_ID, "request_id": None, "trigger": "nightly", "started_at": "2026-11-08T10:00:00.000Z",
            "finished_at": "2026-11-08T10:05:00.000Z", "commit": "a" * 40,
            "xcode": {"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer", "version": "27.2", "build": "27C1"},
            "status": "ok", "devices": list(devices) or [entry()], **fields}

def put_result(ctx, name, doc):
    results = ctx.cfg.refresh_dir / "results"; results.mkdir(parents=True, exist_ok=True)
    (results / name).write_text(doc if isinstance(doc, str) else json.dumps(doc))
    return results / name

def take(ctx, now=T0):
    return read_results(ctx.db, ctx.cfg, Notices(ctx), now)

def set_build(ctx, device_id, commit, expires):
    ctx.db.execute("UPDATE devices SET build = ? WHERE device_id = ?",
                   (json.dumps({"commit": commit, "profile_expires_at": expires}), device_id))


# The files (C9).

def test_a_file_is_written_whole_under_a_temporary_name_with_mode_0600_in_a_directory_made_0700(tmp_path):
    path = tmp_path / "state" / "refresh" / "request.json"; (tmp_path / "state").mkdir()
    write_json_atomic(path, {"v": 1, "device_name": "João’s iPhone"})
    assert json.loads(path.read_text(encoding="utf-8")) == {"v": 1, "device_name": "João’s iPhone"}
    assert "João’s" in path.read_text(encoding="utf-8")            # C0.2: written literally
    assert (stat.S_IMODE(path.stat().st_mode), stat.S_IMODE(path.parent.stat().st_mode)) == (0o600, 0o700)
    path.chmod(0o644)
    write_json_atomic(path, {"v": 2})
    assert json.loads(path.read_text()) == {"v": 2} and stat.S_IMODE(path.stat().st_mode) == 0o600
    assert sorted(p.name for p in path.parent.iterdir()) == ["request.json"]  # no temporary name left behind
    with pytest.raises(ValueError):
        write_json_atomic(path, {"v": float("nan")})                # C0.3
    assert json.loads(path.read_text()) == {"v": 2}


# The review (C3.2).

def test_the_review_lists_the_commits_since_the_approved_build_that_change_the_app_and_their_diff(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    # amended for the whole-branch review's finding on gitrepo.py:79 (the coordinator's ruling): the review says
    # whether the sanitizer altered its diff, `diff_altered`
    assert app_status(ctx.db, ctx.cfg) == {"approved": None, "head": first, "commits": [], "diff": None,
                                           "diff_truncated": False, "diff_altered": False}
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two\x1b[31m")   # a subject a session wrote
    docs = commit_to(repo, "README.md", "# docs\n", "docs only")
    got = app_status(ctx.db, ctx.cfg)
    assert got["approved"] == {"commit": first, "approved_at": ts(T0), "approved_by": "terminal"}
    assert (got["head"], [c["commit"] for c in got["commits"]]) == (docs, [second])  # README.md is not the app's
    assert got["commits"][0]["subject"] == "app: two[31m" and TIMESTAMP.fullmatch(got["commits"][0]["at"])
    assert "+// 2" in got["diff"] and "README" not in got["diff"] and got["diff_truncated"] is False
    assert got["diff_altered"] is False
    third = commit_to(repo, "app/Other.swift", "// other\n", "app: three")
    upto = app_status(ctx.db, ctx.cfg, upto=second)
    assert ([c["commit"] for c in upto["commits"]], "Other.swift" in upto["diff"], upto["head"]) == ([second], False, third)
    with pytest.raises(ValueError):
        app_status(ctx.db, ctx.cfg, upto="HEAD")

def test_the_reviews_diff_is_cut_at_its_cap_on_a_characters_boundary(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    commit_to(repo, "app/Big.swift", "é" * (DIFF_CAP // 2 + 7) + "\n", "app: big")
    got = app_status(ctx.db, ctx.cfg)
    assert got["diff_truncated"] is True and len(got["diff"].encode("utf-8")) <= DIFF_CAP
    assert len(got["diff"].encode("utf-8")) > DIFF_CAP - 4


# The approval (C3.5, C9.1, C9.2).

def test_an_approval_records_its_commit_who_and_the_requests_signature_and_writes_the_files_in_order(tmp_path, monkeypatch):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    written = []
    original = builds.write_json_atomic
    monkeypatch.setattr(builds, "write_json_atomic", lambda path, doc: (written.append(path.name), original(path, doc)))
    first = commit
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    got = approve_build(ctx.db, ctx.cfg, second, "device:7c1e2b9a40d3", T0 + 5, listed_only=True, request_sig=SIG)
    assert written == ["approved.json", "request.json"] * 2          # approved.json first (the tools stream's ruling)
    assert got == {"commit": second, "approved_at": ts(T0 + 5), "audit_seq": got["audit_seq"]}
    (body,) = [b for b in records(ctx, "build-approve") if b["commit"] == second]
    assert (body["by"], body["verdict"], body["seq"], {k: body[k] for k in SIG}) == (
        "device:7c1e2b9a40d3", "accepted", got["audit_seq"], SIG)
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first, second]
    assert json.loads((ctx.cfg.builds_dir / "approved.json").read_text()) == {
        "v": 1, "commit": second, "approved_at": ts(T0 + 5), "approved_by": "device:7c1e2b9a40d3", "audit_seq": got["audit_seq"]}
    request = json.loads((ctx.cfg.refresh_dir / "request.json").read_text())
    assert (request["v"], request["requested_at"], request["trigger"], request["device_id"], request["device_name"]) == (
        1, ts(T0 + 5), "approval", None, None)                     # an approval's request names every device
    assert re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", request["request_id"])
    assert ctx.db.execute("SELECT COUNT(*) FROM refresh_requests").fetchone()[0] == 0

def test_an_approval_is_refused_in_order_and_a_refusal_writes_nothing(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    def refused(commit, by="terminal", listed_only=False):
        with pytest.raises(GatewayError) as e:
            approve_build(ctx.db, ctx.cfg, commit, by, T0, listed_only=listed_only)
        return e.value.code
    assert refused(first[:12]) == refused("HEAD") == refused(first.upper()) == "unknown_commit"   # C0.5's form
    assert refused(first, "device:7c1e2b9a40d3", listed_only=True) == "unknown_commit"   # the first is the terminal's
    assert refused("f" * 40) == "unknown_commit"                    # a commit the repository does not hold
    with pytest.raises(ValueError):
        approve_build(ctx.db, ctx.cfg, first, "device:phone", T0, listed_only=False)
    assert (audit_count(ctx), meta_get(ctx.db, "build_approved")) == (0, None)
    assert not ctx.cfg.builds_dir.exists() and not ctx.cfg.refresh_dir.exists()

@contextmanager
def commit_fails(db):
    """A transaction whose COMMIT fails, as on a full disk: its block runs, then it is rolled back."""
    with txn(db):
        yield db
        raise sqlite3.OperationalError("database or disk is full")

def replace_fails(path, data, mode):
    """`config.replace_file` failing before its rename, its last step, as on an I/O error: the file at `path` is never
    replaced. Amended for the coordinator's ruling on Task 37 (in 40c): an approval puts back only a file it replaced,
    and a failure once approved.json is replaced is the commit's, the other fault."""
    raise OSError(errno.EIO, "Input/output error")

FAULTS = {"commit": ("txn", commit_fails), "write": ("replace_file", replace_fails)}  # in builds

def request_json_full(path, doc):
    """write_json_atomic, with refresh/request.json on a full disk."""
    if path.name == "request.json":
        raise OSError(errno.ENOSPC, "No space left on device")
    write_json_atomic(path, doc)

def test_approved_json_is_written_in_the_approvals_transaction_and_request_json_after_its_commit(tmp_path, monkeypatch):
    # The Task 37 review: the script, which request.json starts and which builds approved.json's commit, is never asked
    # while the approval can still fail.
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    seen = []
    def watching(path, doc):
        seen.append((path.name, ctx.db.in_transaction))
        write_json_atomic(path, doc)
    monkeypatch.setattr(builds, "write_json_atomic", watching)
    approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert seen == [("approved.json", True), ("request.json", False)]
    with txn(ctx.db), pytest.raises(RuntimeError):                  # a caller's open transaction would hold the commit
        approve_build(ctx.db, ctx.cfg, commit_to(repo, "app/Main.swift", "// 2\n", "app: two"), "terminal", T0 + 1,
                      listed_only=False)
    assert len(approvals(ctx.db, "build-approve")) == 1

@pytest.mark.parametrize("fault", sorted(FAULTS))
def test_an_approval_that_fails_puts_approved_json_back_as_it_was(tmp_path, monkeypatch, fault):
    # The Task 37 review: approved.json named a commit whose approval failed, which the script would have built.
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    approved, request = ctx.cfg.builds_dir / "approved.json", ctx.cfg.refresh_dir / "request.json"
    def kept():
        return approved.read_bytes(), request.read_bytes(), audit_count(ctx), meta_get(ctx.db, "build_approved")
    before = kept()
    monkeypatch.setattr(builds, *FAULTS[fault])
    with pytest.raises((sqlite3.OperationalError, OSError)):
        approve_build(ctx.db, ctx.cfg, second, "terminal", T0 + 1, listed_only=False)
    assert kept() == before and stat.S_IMODE(approved.stat().st_mode) == 0o600
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first]
    assert sorted(p.name for p in ctx.cfg.builds_dir.iterdir()) == ["approved.json"]   # no temporary name left behind

@pytest.mark.parametrize("fault", sorted(FAULTS))
def test_a_first_approval_that_fails_leaves_no_approved_json(tmp_path, monkeypatch, fault):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    monkeypatch.setattr(builds, *FAULTS[fault])
    with pytest.raises((sqlite3.OperationalError, OSError)):
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert list(ctx.cfg.builds_dir.iterdir()) == [] and not ctx.cfg.refresh_dir.exists()
    assert (audit_count(ctx), meta_get(ctx.db, "build_approved"), approvals(ctx.db, "build-approve")) == (0, None, [])

def test_an_approved_json_that_cannot_be_read_begins_no_approval(tmp_path):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    (ctx.cfg.builds_dir / "approved.json").mkdir(parents=True)        # nothing it could be put back as
    with pytest.raises(IsADirectoryError):
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert (audit_count(ctx), meta_get(ctx.db, "build_approved")) == (0, None) and not ctx.cfg.refresh_dir.exists()

def test_approved_json_that_cannot_be_put_back_is_logged_and_the_failure_raised(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    monkeypatch.setattr(builds, "txn", commit_fails)
    def unlink_fails(path, missing_ok=False):
        raise PermissionError(errno.EACCES, "Permission denied")
    monkeypatch.setattr(Path, "unlink", unlink_fails)
    with pytest.raises(sqlite3.OperationalError):
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert [(e["event"], e["error"]) for e in logged(caplog) if e["event"].startswith("build.")] == [
        ("build.approved_unrestored", "permissionerror")]
    assert json.loads((ctx.cfg.builds_dir / "approved.json").read_text())["commit"] == commit  # what it says

def test_an_approval_whose_request_cannot_be_written_stands_and_says_so(tmp_path, monkeypatch):
    # The reviewer's probe, request.json failing: the approval, its record and approved.json now agree.
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    monkeypatch.setattr(builds, "write_json_atomic", request_json_full)
    with pytest.raises(builds.RefreshUnasked) as e:
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    (body,) = approvals(ctx.db, "build-approve")
    assert e.value.approved == {"commit": commit, "approved_at": ts(T0), "audit_seq": body["seq"]}
    assert e.value.error.errno == errno.ENOSPC and json.loads(meta_get(ctx.db, "build_approved"))["commit"] == commit
    assert json.loads((ctx.cfg.builds_dir / "approved.json").read_text())["audit_seq"] == body["seq"]
    assert not (ctx.cfg.refresh_dir / "request.json").exists()

def test_the_approved_commit_whose_file_was_lost_or_changed_is_approved_again(tmp_path):
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    approved = ctx.cfg.builds_dir / "approved.json"
    approved.write_text(json.dumps({**json.loads(approved.read_text()), "commit": "e" * 40}))
    again = approve_build(ctx.db, ctx.cfg, commit, "terminal", T0 + 1, listed_only=False)
    assert json.loads(approved.read_text())["audit_seq"] == again["audit_seq"] == 2
    approved.unlink()
    assert approve_build(ctx.db, ctx.cfg, commit, "terminal", T0 + 2, listed_only=False)["audit_seq"] == 3
    with pytest.raises(GatewayError) as e:
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0 + 3, listed_only=False)
    assert e.value.code == "already_approved"


# A device's request (C3.5, C9.2).

def test_a_request_is_a_pending_row_and_request_json_within_its_bounds(tmp_path):
    ctx = make_ctx(tmp_path)
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "other", T0)
    assert e.value.code == "not_home"
    got = request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0, request_sig=SIG)
    assert got == {"request_id": got["request_id"], "requested_at": ts(T0)}
    row = ctx.db.execute("SELECT * FROM refresh_requests").fetchone()
    assert (row["request_id"], row["device_id"], row["requested_at"], row["state"]) == (
        got["request_id"], "7c1e2b9a40d3", T0, "pending")
    (body,) = records(ctx, "refresh")                               # in the request's own transaction
    assert ({k: body[k] for k in ("device_id", "request_id", "verdict", "at")}, {k: body[k] for k in SIG}) == (
        {"device_id": "7c1e2b9a40d3", "request_id": got["request_id"], "verdict": "accepted", "at": ts(T0)}, SIG)
    assert json.loads((ctx.cfg.refresh_dir / "request.json").read_text())["requested_at"] == ts(T0)
    assert stat.S_IMODE((ctx.cfg.refresh_dir / "request.json").stat().st_mode) == 0o600
    ipad = {"device_id": "aaaaaaaaaaaa", "name": "iPad"}
    with pytest.raises(GatewayError) as e:                          # a request under two hours old runs
        request_refresh(ctx.db, ctx.cfg, ipad, "lan", T0 + 2 * HOUR - 1)
    assert e.value.code == "refresh_running"
    assert request_refresh(ctx.db, ctx.cfg, ipad, "lan", T0 + 2 * HOUR)["requested_at"] == ts(T0 + 2 * HOUR)
    with pytest.raises(GatewayError) as e:
        request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0 + 6 * HOUR - 1)
    assert e.value.code == "refresh_too_soon"
    ctx.db.execute("UPDATE refresh_requests SET state = 'done'")
    assert request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0 + 6 * HOUR)["requested_at"] == ts(T0 + 6 * HOUR)
    # One record for each request accepted; a refusal writes none here, since the handler records it.
    rows = ctx.db.execute("SELECT request_id, device_id FROM refresh_requests ORDER BY requested_at").fetchall()
    assert [(b["request_id"], b["device_id"], b["verdict"]) for b in records(ctx, "refresh")] == [
        (row["request_id"], row["device_id"], "accepted") for row in rows] and audit_count(ctx) == 3

def test_a_request_whose_file_cannot_be_written_leaves_no_row_and_no_record(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    def failing(path, doc):
        raise OSError(errno.ENOSPC, "No space left on device")
    monkeypatch.setattr(builds, "write_json_atomic", failing)
    with pytest.raises(OSError):
        request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0)
    assert (ctx.db.execute("SELECT COUNT(*) FROM refresh_requests").fetchone()[0], audit_count(ctx)) == (0, 0)
    monkeypatch.undo()
    assert request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0 + 1)["requested_at"] == ts(T0 + 1)  # not too soon

def test_a_finished_request_blocks_no_other_device(tmp_path):
    # The coordinator's ruling self3140-15: refresh_running is a pending row, and a result sets its row done.
    ctx = make_ctx(tmp_path)
    got = request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0)
    put_result(ctx, "r1.json", result(request_id=got["request_id"], trigger="device"))
    take(ctx, T0 + 600)
    assert ctx.db.execute("SELECT state FROM refresh_requests").fetchone()["state"] == "done"
    assert request_refresh(ctx.db, ctx.cfg, {"device_id": "aaaaaaaaaaaa", "name": "iPad"}, "lan", T0 + 601)


# The results (C9.3).

def test_a_result_sets_its_request_done_records_each_install_and_moves(tmp_path):
    ctx = make_ctx(tmp_path)
    request_refresh(ctx.db, ctx.cfg, DEVICE, "lan", T0)
    (request_id,) = [row[0] for row in ctx.db.execute("SELECT request_id FROM refresh_requests")]
    ipad = entry(device_id="aaaaaaaaaaaa", name="iPad", status="skipped", expires_at=None, detail="not due")
    put_result(ctx, f"{RUN_ID}.json", result(entry(), ipad, request_id=request_id, trigger="device"))
    (got,) = take(ctx, T0 + 600)
    assert (got["run_id"], got["devices"][1]["detail"]) == (RUN_ID, "not due")
    assert ctx.db.execute("SELECT state FROM refresh_requests").fetchone()["state"] == "done"
    (install,) = records(ctx, "install")
    assert {k: install[k] for k in ("device_id", "commit", "run_id", "request_id", "trigger", "expires_at", "at")} == {
        "device_id": "7c1e2b9a40d3", "commit": "a" * 40, "run_id": RUN_ID, "request_id": request_id, "trigger": "device",
        "expires_at": "2026-11-15T10:00:00.000Z", "at": ts(T0 + 600)}
    assert ctx.db.execute("SELECT device_id FROM audit WHERE op = 'install'").fetchone()[0] == "7c1e2b9a40d3"
    results = ctx.cfg.refresh_dir / "results"
    assert [p.name for p in results.iterdir()] == ["done"] and (results / "done" / f"{RUN_ID}.json").exists()
    assert stat.S_IMODE((results / "done").stat().st_mode) == 0o700
    assert last_refreshes(ctx.db) == {"7c1e2b9a40d3": {"at": "2026-11-08T10:05:00.000Z", "status": "ok", "cause": None}}
    assert notices(ctx) == {} and take(ctx, T0 + 660) == []          # taken once

def test_a_result_may_leave_its_commit_xcodes_version_and_build_and_a_detail_null_or_out(tmp_path):
    # The coordinator's rulings (CC-3, F11): a run with no approved commit fails every device, null commit and all.
    ctx = make_ctx(tmp_path)
    failed = entry(status="failed", expires_at=None, cause="other", detail=None)
    doc = result(failed, commit=None, status="failed", xcode={"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer",
                                                              "version": None, "build": None})
    put_result(ctx, "r1.json", doc)
    bare = {k: v for k, v in result(run_id="2c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b").items() if k not in ("request_id", "commit")}
    bare["xcode"] = {"developer_dir": "/Applications/Xcode-27.2.app/Contents/Developer"}
    bare["devices"] = [{k: v for k, v in entry(status="skipped").items() if k not in ("cause", "detail")}]
    put_result(ctx, "r2.json", bare)
    first, second = take(ctx)
    assert (first["commit"], first["xcode"]["version"], first["devices"][0]["detail"]) == (None, None, None)
    assert (second["request_id"], second["commit"], second["xcode"]["build"], second["devices"][0]["cause"]) == (None,) * 4
    assert list(notices(ctx).values()) == ["Refresh failed on hera: other · the iPhone's build expires unknown"]

@pytest.mark.parametrize("change", [
    {"v": 2}, {"v": True}, {"run_id": "R1"}, {"request_id": "x"}, {"trigger": "weekly"}, {"started_at": "2026-11-08"},
    {"finished_at": None}, {"commit": "A" * 40}, {"xcode": None}, {"xcode": {"version": "27.2"}}, {"status": "partly"},
    {"devices": None}, {"devices": [None]}, {"devices": [{**entry(), "device_id": "iPhone"}]},
    {"devices": [{**entry(), "name": ""}]}, {"devices": [{**entry(), "udid": None}]},
    {"devices": [{**entry(), "status": "done"}]}, {"devices": [{**entry(), "expires_at": "soon"}]},
    {"devices": [{**entry(), "status": "failed", "cause": "gremlins"}]}, {"devices": [{**entry(), "detail": 7}]}])
def test_a_result_out_of_c93s_shape_is_moved_and_logged_by_its_name_alone(tmp_path, caplog, change):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    path = put_result(ctx, "bad.json", {**result(entry(status="failed", cause="other", detail="secret build line")), **change})
    assert take(ctx) == [] and not path.exists() and (path.parent / "done" / "bad.json").exists()
    assert (audit_count(ctx), notices(ctx), last_refreshes(ctx.db)) == (0, {}, {})
    assert [e for e in logged(caplog) if e["event"] == "refresh.result_invalid"] == [
        {"at": logged(caplog)[0]["at"], "event": "refresh.result_invalid", "file": "bad"}]
    assert "secret build line" not in caplog.text

def test_a_file_that_is_not_a_result_is_moved_and_logged(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    for name, text in (("a.json", "{"), ("b.json", "[]"), ("c.json", "\xff")):
        put_result(ctx, name, text)
    (ctx.cfg.refresh_dir / "results" / "d.json").write_bytes(b"\xff\xfe")
    put_result(ctx, f"{RUN_ID}.json", '{"v": 1}')                   # the script's name: the run id is logged as it is
    put_result(ctx, ".partial.json.x1.tmp", "{")                    # the script's own temporary name stays
    assert take(ctx) == []
    assert sorted(p.name for p in (ctx.cfg.refresh_dir / "results" / "done").iterdir()) == [
        f"{RUN_ID}.json", "a.json", "b.json", "c.json", "d.json"]
    assert (ctx.cfg.refresh_dir / "results" / ".partial.json.x1.tmp").exists()
    assert sorted(e["file"] for e in logged(caplog) if e["event"] == "refresh.result_invalid") == [
        RUN_ID, "a", "b", "c", "d"]

def test_no_results_directory_is_no_result(tmp_path):
    ctx = make_ctx(tmp_path)
    assert take(ctx) == [] and not ctx.cfg.refresh_dir.exists()

def test_a_detail_is_served_sanitized_and_never_logged(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    detail = "\x1b[31merror:\x1b[0m build failed\r\nline\u202etwo\x07"
    put_result(ctx, "r1.json", result(entry(status="failed", cause="build_failed", detail=detail), status="failed"))
    (got,) = take(ctx)
    assert got["devices"][0]["detail"] == "error: build failed\nlinetwo"
    assert "build failed" not in caplog.text and "error:" not in caplog.text

def test_the_failed_device_named_is_the_one_whose_build_expires_first(tmp_path):
    ctx = make_ctx(tmp_path)
    phone = entry(status="failed", cause="device_unpaired", expires_at="2026-11-14T10:00:00.000Z")
    pad = entry(device_id="aaaaaaaaaaaa", name="iPad", status="failed", cause="tunnel_failed",
                expires_at="2026-11-12T07:30:00.000Z")                # 2026-11-11 23:30 in Los Angeles
    put_result(ctx, "r1.json", result(phone, pad, status="failed"))
    take(ctx)
    assert list(notices(ctx).values()) == ["Refresh failed on hera: tunnel_failed · the iPad's build expires 2026-11-11"]

def test_a_failed_devices_date_falls_back_to_the_expiry_it_reported(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    set_build(ctx, d, "a" * 40, "2026-11-13T09:00:00.000Z")
    put_result(ctx, "r1.json", result(entry(device_id=d, status="failed", cause="keychain_locked", expires_at=None),
                                      status="failed"))
    take(ctx)
    assert list(notices(ctx).values()) == ["Refresh failed on hera: keychain_locked · the iPhone's build expires 2026-11-13"]

def test_the_refresh_notice_clears_once_a_result_installs_and_fails_nothing(tmp_path):
    ctx = make_ctx(tmp_path)
    put_result(ctx, "r1.json", result(entry(status="failed", cause="session_expired"), status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    put_result(ctx, "r2.json", result(entry(status="skipped", detail="not due"), run_id="2c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b",
                                      finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 60)
    assert list(notices(ctx)) == [item_id]                          # a run that skips every device clears nothing
    put_result(ctx, "r3.json", result(run_id="3c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b", finished_at="2026-11-10T10:05:00.000Z"))
    take(ctx, T0 + 120)
    item = get_item(ctx.db, item_id)
    assert (notices(ctx), item["state"], item["reason"]["text"]) == (
        {}, "cleared", f"Running again {local_hhmm(T0 + 120, 'America/Los_Angeles')}")
    assert last_refreshes(ctx.db)["7c1e2b9a40d3"] == {"at": "2026-11-10T10:05:00.000Z", "status": "ok", "cause": None}

def test_results_are_taken_oldest_first_whatever_their_names(tmp_path):
    ctx = make_ctx(tmp_path)
    put_result(ctx, "a.json", result(run_id="2c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b", finished_at="2026-11-09T10:05:00.000Z"))
    put_result(ctx, "b.json", result(entry(status="failed", cause="build_failed"), status="failed"))
    assert [r["finished_at"] for r in take(ctx)] == ["2026-11-08T10:05:00.000Z", "2026-11-09T10:05:00.000Z"]
    assert notices(ctx) == {} and last_refreshes(ctx.db)["7c1e2b9a40d3"]["status"] == "ok"

def test_a_result_that_cannot_be_moved_records_nothing_and_is_read_again(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    put_result(ctx, "r1.json", result())
    done = ctx.cfg.refresh_dir / "results" / "done"; done.write_text("in the way")
    assert take(ctx) == [] and (audit_count(ctx), last_refreshes(ctx.db)) == (0, {})
    assert [(e["event"], e["file"]) for e in logged(caplog)] == [("refresh.result_unmoved", "r1")]
    done.unlink()
    assert len(take(ctx)) == 1 and len(records(ctx, "install")) == 1

def test_a_request_that_no_result_names_within_two_hours_raises_the_refresh_notice(tmp_path, caplog):
    # The coordinator's ruling from the tools stream: the bound is refresh_running's. Amended for M51 of the final
    # review: the failure's cause on the wire, and in the notice, is C9.3's `other`; `no_result` stays in the request's
    # row and the log.
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    set_build(ctx, d, "a" * 40, "2026-11-12T20:00:00.000Z")
    got = request_refresh(ctx.db, ctx.cfg, {"device_id": d, "name": "iPhone"}, "lan", T0)
    take(ctx, T0 + 2 * HOUR - 1)
    assert notices(ctx) == {}
    caplog.set_level(logging.INFO, logger="agent_inbox")
    take(ctx, T0 + 2 * HOUR)
    assert list(notices(ctx).values()) == ["Refresh failed on hera: other · the iPhone's build expires 2026-11-12"]
    assert ctx.db.execute("SELECT state FROM refresh_requests").fetchone()["state"] == NO_RESULT
    assert last_refreshes(ctx.db)[d] == {"at": ts(T0 + 2 * HOUR), "status": "failed", "cause": "other"}
    assert [(e["event"], e["request"], e["device"]) for e in logged(caplog)] == [
        ("refresh.no_result", got["request_id"], d)]
    assert request_refresh(ctx.db, ctx.cfg, {"device_id": "aaaaaaaaaaaa", "name": "iPad"}, "lan", T0 + 2 * HOUR + 1)
    put_result(ctx, "late.json", result(entry(device_id=d), request_id=got["request_id"], trigger="device"))
    take(ctx, T0 + 3 * HOUR)
    assert notices(ctx) == {}
    assert dict(ctx.db.execute("SELECT request_id, state FROM refresh_requests WHERE device_id = ?", (d,)).fetchone()) == {
        "request_id": got["request_id"], "state": "done"}

# The refresh notice covers every device whose last refresh failed (the Task 37 review).
IPAD = "aaaaaaaaaaaa"
RUN_2, RUN_3, RUN_4 = (f"{n}c1e2b9a-40d3-4e5f-8a9b-0c1d2e3f4a5b" for n in (2, 3, 4))

def test_an_install_on_one_device_leaves_standing_the_notice_of_anothers_failure(tmp_path):
    # The reviewer's probe: the iPhone fails, then the iPad's own request installs the iPad.
    ctx = make_ctx(tmp_path)
    put_result(ctx, "r1.json", result(entry(status="failed", cause="device_unpaired"), status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    asked = request_refresh(ctx.db, ctx.cfg, {"device_id": IPAD, "name": "iPad"}, "lan", T0 + 60)
    put_result(ctx, "r2.json", result(entry(device_id=IPAD, name="iPad"), run_id=RUN_2, request_id=asked["request_id"],
                                      trigger="device", finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 600)
    assert notices(ctx) == {item_id: "Refresh failed on hera: device_unpaired · the iPhone's build expires 2026-11-15"}
    assert last_refreshes(ctx.db) == {
        "7c1e2b9a40d3": {"at": "2026-11-08T10:05:00.000Z", "status": "failed", "cause": "device_unpaired"},
        IPAD: {"at": "2026-11-09T10:05:00.000Z", "status": "ok", "cause": None}}     # C10.1's three keys alone
    put_result(ctx, "r3.json", result(run_id=RUN_3, finished_at="2026-11-10T10:05:00.000Z"))  # the iPhone installs
    take(ctx, T0 + 1200)
    assert notices(ctx) == {} and get_item(ctx.db, item_id)["state"] == "cleared"

def test_the_notice_names_the_first_to_expire_of_the_devices_still_failed(tmp_path):
    ctx = make_ctx(tmp_path)
    phone = entry(status="failed", cause="session_expired", expires_at="2026-11-14T10:00:00.000Z")
    put_result(ctx, "r1.json", result(phone, status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    pad = entry(device_id=IPAD, name="iPad", status="failed", cause="tunnel_failed",
                expires_at="2026-11-20T10:00:00.000Z")
    put_result(ctx, "r2.json", result(pad, run_id=RUN_2, status="failed", finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 60)
    assert notices(ctx) == {item_id: "Refresh failed on hera: session_expired · the iPhone's build expires 2026-11-14"}
    put_result(ctx, "r3.json", result(run_id=RUN_3, finished_at="2026-11-10T10:05:00.000Z"))  # the iPhone installs
    take(ctx, T0 + 120)
    assert notices(ctx) == {item_id: "Refresh failed on hera: tunnel_failed · the iPad's build expires 2026-11-20"}
    put_result(ctx, "r4.json", result(entry(device_id=IPAD, name="iPad"), run_id=RUN_4,
                                      finished_at="2026-11-11T10:05:00.000Z"))
    take(ctx, T0 + 180)
    assert notices(ctx) == {} and get_item(ctx.db, item_id)["state"] == "cleared"

def test_a_request_with_no_result_stands_until_its_own_device_installs(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    set_build(ctx, d, "a" * 40, "2026-11-12T20:00:00.000Z")
    request_refresh(ctx.db, ctx.cfg, {"device_id": d, "name": "iPhone"}, "lan", T0)
    take(ctx, T0 + 2 * HOUR)
    (item_id,) = notices(ctx)
    put_result(ctx, "pad.json", result(entry(device_id=IPAD, name="iPad")))     # a nightly run installs the iPad alone
    take(ctx, T0 + 2 * HOUR + 60)
    # Amended for M51 of the final review: C9.3's `other`, not the request row's `no_result`.
    assert notices(ctx) == {item_id: "Refresh failed on hera: other · the iPhone's build expires 2026-11-12"}
    put_result(ctx, "phone.json", result(entry(device_id=d), run_id=RUN_2, finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 3 * HOUR)
    assert notices(ctx) == {}

def test_a_revoked_devices_failure_no_longer_holds_the_notice(tmp_path):
    ctx = make_ctx(tmp_path)
    phone, pad = enrol(ctx), enrol(ctx, 3, 4)
    put_result(ctx, "r1.json", result(entry(device_id=pad, name="iPad", status="failed", cause="not_on_wifi"),
                                      status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    revoke_device(ctx.db, pad, "terminal", T0 + 30)
    put_result(ctx, "r2.json", result(entry(device_id=phone), run_id=RUN_2, finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 60)
    assert notices(ctx) == {} and get_item(ctx.db, item_id)["state"] == "cleared"
    put_result(ctx, "r3.json", result(entry(device_id=pad, name="iPad", status="failed", cause="not_on_wifi"),
                                      run_id=RUN_3, status="failed", finished_at="2026-11-10T10:05:00.000Z"))
    take(ctx, T0 + 120)
    assert notices(ctx) == {}                                       # nor raises it again


# The build a device reports (C9.4).

def test_a_development_build_passes_on_the_development_gateway_only(tmp_path):
    dev = make_ctx(tmp_path / "dev", "dev")
    assert check_build(dev.db, Notices(dev), DEVICE, "dev", T0) and notices(dev) == {}
    prod = make_ctx(tmp_path / "prod")
    assert not check_build(prod.db, Notices(prod), DEVICE, "dev", T0)
    assert list(notices(prod).values()) == ["Installed build matches no approved commit"]
    assert not check_build(dev.db, Notices(dev), DEVICE, "b" * 40, T0)

def test_an_approved_build_passes_and_a_refused_approval_approves_nothing(tmp_path, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="b" * 40, by="device:7c1e2b9a40d3", verdict="refused",
                                    code="unknown_commit"), T0)
    before = audit_count(ctx)
    assert check_build(ctx.db, Notices(ctx), DEVICE, "a" * 40, T0) and notices(ctx) == {}
    assert not check_build(ctx.db, Notices(ctx), DEVICE, "b" * 40, T0)
    assert not check_build(ctx.db, Notices(ctx), DEVICE, "c" * 40, T0 + 1)
    assert sorted(notices(ctx)) == ["pipe:build-unapproved:1", "pipe:build-unapproved:2"]  # one for each report
    assert get_item(ctx.db, "pipe:build-unapproved:1")["time_sensitive"]["value"] is True
    assert audit_count(ctx) == before                               # the report is a device fact
    assert [(e["event"], e["device"], e["commit"]) for e in logged(caplog)] == [
        ("build.unapproved", "7c1e2b9a40d3", "b" * 40), ("build.unapproved", "7c1e2b9a40d3", "c" * 40)]


# The calls (C3.2, C3.5) and the sync's check (C9.4).

def test_a_device_reviews_and_approves_a_listed_build_and_a_refusal_is_recorded(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    d = enrol(ctx)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    async def go():
        async with client_for(build_app(ctx)) as c:
            post = lambda body: signed(c, "POST", "/v1/builds/approve", keyid=d + ".sig", scalar=1, created=NOW,
                                       body=json.dumps(body).encode())
            r = await post({"commit": first})                        # HEAD, and approved already
            assert (r.status, (await r.json())["error"]["code"]) == (409, "already_approved")
            second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
            r = await signed(c, "GET", "/v1/builds", keyid=d + ".sig", scalar=1, created=NOW)
            assert (r.status, await r.json()) == (200, app_status(ctx.db, ctx.cfg))
            for body, status, code in (({"commit": second[:7]}, 400, "malformed"), ({}, 400, "malformed"),
                                       ({"commit": first}, 422, "unknown_commit"),   # no longer HEAD, nor listed
                                       ({"commit": "f" * 40}, 422, "unknown_commit")):
                r = await post(body)
                assert (r.status, (await r.json())["error"]["code"]) == (status, code)
            r = await post({"commit": second})
            assert r.status == 200
            return second, await r.json()
    second, got = run(go())
    assert got == {"commit": second, "approved_at": ts(T0), "audit_seq": got["audit_seq"]}
    bodies = records(ctx, "build-approve")
    assert [(b["commit"], b["by"], b["verdict"], b.get("code")) for b in bodies] == [
        (first, "terminal", "accepted", None), (first, f"device:{d}", "refused", "already_approved"),
        (None, f"device:{d}", "refused", "malformed"), (None, f"device:{d}", "refused", "malformed"),
        (first, f"device:{d}", "refused", "unknown_commit"), ("f" * 40, f"device:{d}", "refused", "unknown_commit"),
        (second, f"device:{d}", "accepted", None)]
    assert all({"keyid", "signature", "signature_input", "content_digest"} <= set(b) for b in bodies[1:])
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first, second]

def test_a_phones_approval_whose_refresh_cannot_be_asked_for_is_answered_as_approved(tmp_path, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    d = enrol(ctx)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    monkeypatch.setattr(builds, "write_json_atomic", request_json_full)
    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/builds/approve", keyid=d + ".sig", scalar=1, created=NOW,
                             body=json.dumps({"commit": second}).encode())
            return r.status, await r.json()
    status, got = run(go())
    (record,) = [b for b in approvals(ctx.db, "build-approve") if b["commit"] == second]
    assert (status, got) == (200, {"commit": second, "approved_at": ts(T0), "audit_seq": record["seq"]})
    assert [(e["event"], e["commit"], e["error"]) for e in logged(caplog) if e["event"].startswith("build.")] == [
        ("build.request_unwritten", second, "oserror")]

def test_a_device_asks_for_a_refresh_at_home_only_and_each_request_is_recorded(tmp_path):
    # The Task 37 review: §12.9 and the coordinator's ruling on Task 12, a record for each write from the app, accepted
    # or refused, with the request's signature.
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    before = audit_count(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            post = lambda body: signed(c, "POST", "/v1/refresh", keyid=d + ".sig", scalar=1, created=NOW, body=body)
            for body in (b"", b"[]", b'{"profile_expires_at": "2026-11-12"}', b'{"profile_expires_at": 1794690010}'):
                r = await post(body)
                assert (r.status, (await r.json())["error"]["code"]) == (400, "malformed"), body
            ctx.cfg = dataclasses.replace(ctx.cfg, lan="10.9.9.9", wg="127.0.0.1")
            r = await post(b'{"profile_expires_at": "2026-11-12T10:00:00.000Z"}')
            assert (r.status, await r.json()) == (409, {"error": {"code": "not_home", "reason": "Refresh needs the home Wi-Fi.",
                                                                  "args": {}, "retry_after_s": None}})
            ctx.cfg = dataclasses.replace(ctx.cfg, lan="127.0.0.1", wg="10.6.0.1")
            r = await post(b'{"profile_expires_at": "2026-11-12T10:00:00.000Z"}')
            assert r.status == 202
            accepted = await r.json()
            r = await post(b'{"profile_expires_at": null}')
            assert (r.status, (await r.json())["error"]["code"]) == (429, "refresh_too_soon")
            return accepted
    accepted = run(go())
    assert accepted == {"request_id": accepted["request_id"], "requested_at": ts(T0)}
    request = json.loads((ctx.cfg.refresh_dir / "request.json").read_text())
    assert (request["request_id"], request["device_id"], request["device_name"]) == (accepted["request_id"], d, "iPhone")
    bodies = records(ctx, "refresh")
    assert [(b["verdict"], b.get("code")) for b in bodies] == [("refused", "malformed")] * 4 + [
        ("refused", "not_home"), ("accepted", None), ("refused", "refresh_too_soon")]
    assert all(b["device_id"] == d and {"keyid", "signature", "signature_input", "content_digest"} <= set(b)
               for b in bodies) and bodies[5]["request_id"] == accepted["request_id"]
    assert {b["keyid"] for b in bodies} == {d + ".sig"} and audit_count(ctx) == before + 7
    assert [row[0] for row in ctx.db.execute("SELECT device_id FROM audit WHERE op = 'refresh'")] == [d] * 7

async def sync_reporting(c, device_id, commit, scalar=1, expires=None):
    query = f"after=0&limit=500&audit_after=0&build={commit}"
    query += "" if expires is None else f"&profile_expires={expires}"
    r = await signed(c, "GET", "/v1/sync", query=query, keyid=device_id + ".sig", scalar=scalar, created=NOW)
    assert r.status == 200
    return await r.json()

def test_a_sync_checks_the_build_its_device_reports_when_it_changes(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx, commit="a" * 40)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    before = audit_count(ctx)
    async def go():
        async with client_for(build_app(ctx)) as c:
            sync = lambda build: sync_reporting(c, d, build)
            assert (await sync("a" * 40))["events"][-1]["type"] == "roster"   # paired with the approved build: passes
            assert notices(ctx) == {}
            body = await sync("b" * 40)
            served = [e for e in body["events"] if e["type"] == "item"]
            assert [e["data"]["id"] for e in served] == ["pipe:build-unapproved:1"]  # served by the sync that raised it
            assert (body["next"], body["more"]) == (body["head"], False)
            head = head_seq(ctx.db)
            await sync("b" * 40)                                     # the same build again: no second notice
            assert head_seq(ctx.db) == head
            await sync_reporting(c, d, "b" * 40, expires="2026-11-15T10:00:00.000Z")  # re-signed: a new install
            assert list(notices(ctx)) == ["pipe:build-unapproved:1", "pipe:build-unapproved:2"]
            head = head_seq(ctx.db)
            await sync("a" * 40)                                     # approved
            assert head_seq(ctx.db) == head
    run(go())
    assert list(notices(ctx)) == ["pipe:build-unapproved:1", "pipe:build-unapproved:2"]
    assert audit_count(ctx) == before
    assert ctx.db.execute("SELECT COUNT(*) FROM events WHERE type = 'roster'").fetchone()[0] == 2  # enrol's two
    assert roster(ctx.db)[0]["build"] == {"commit": "a" * 40, "profile_expires_at": None}

@pytest.mark.parametrize("env, commit, raised", [
    ("prod", "dev", True),       # a development build, which production approves never (C9.4)
    ("prod", "b" * 40, True),    # a commit that no one approved
    ("prod", "a" * 40, False),   # the approved commit
    ("dev", "dev", False)])      # a development build on the development gateway
def test_a_sync_checks_the_build_its_device_paired_with_at_its_first_sync_once(tmp_path, env, commit, raised):
    # The Task 37 re-review: pairing keeps the build its body reports on the device's row (C6.5) and checks nothing,
    # so the device's first sync checks it, though its report changes nothing on the row (§14.4, C9.4).
    ctx = make_ctx(tmp_path, env)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    d = enrol(ctx, commit=commit)
    paired = {"commit": commit, "profile_expires_at": None}
    async def go():
        async with client_for(build_app(ctx)) as c:
            first = await sync_reporting(c, d, commit)
            head = head_seq(ctx.db)
            again = await sync_reporting(c, d, commit)
            return first, head, again
    first, head, again = run(go())
    assert roster(ctx.db)[0]["build"] == paired                      # the report changed nothing on the row
    served = [e["data"]["id"] for e in first["events"] if e["type"] == "item"]
    assert served == (["pipe:build-unapproved:1"] if raised else [])  # served by the first sync, which raised it
    assert (first["next"], first["more"]) == (first["head"], False)
    assert list(notices(ctx)) == served
    assert again["head"] == head == head_seq(ctx.db)                 # the same build again: checked once

def test_a_refused_sync_checks_nothing_so_the_next_one_checks_its_build(tmp_path):
    ctx = make_ctx(tmp_path)
    enrol(ctx)                                                       # paired with dev, which production never approves
    device = roster(ctx.db)[0]
    with pytest.raises(GatewayError) as e:
        sync_body(ctx, device, head_seq(ctx.db) + 1, 500, 0)         # a cursor past the head
    assert e.value.code == "resync" and notices(ctx) == {}
    assert [e["data"]["id"] for e in sync_body(ctx, device, 0, 500, 0)["events"] if e["type"] == "item"] == [
        "pipe:build-unapproved:1"]

def test_a_device_that_reports_no_build_is_not_checked(tmp_path):
    ctx = make_ctx(tmp_path)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    enrol(ctx, commit="a" * 40)
    device = roster(ctx.db)[0]
    sync_body(ctx, device, 0, 500, 0)                                # the approved build: checked, and passes
    sync_body(ctx, {**device, "build": None}, 0, 500, 0)             # C6.5's null, which no query reports (C2.4)
    assert notices(ctx) == {} and roster(ctx.db)[0]["build"] is None

def test_each_device_s_report_is_checked_on_its_own(tmp_path):
    ctx = make_ctx(tmp_path)
    append_audit(ctx.db, audit_body("build-approve", T0, commit="a" * 40, by="terminal", verdict="accepted"), T0)
    phone, pad = enrol(ctx, commit="a" * 40), enrol(ctx, 3, 4, commit="b" * 40)
    async def go():
        async with client_for(build_app(ctx)) as c:
            await sync_reporting(c, phone, "a" * 40)                 # the approved build: passes
            await sync_reporting(c, pad, "b" * 40, 3)                # the iPad's paired build, unapproved: raised
            await sync_reporting(c, phone, "b" * 40)                 # the iPhone's own report of it: raised too
            await sync_reporting(c, pad, "b" * 40, 3)                # the iPad's, again: checked once
    run(go())
    assert sorted(notices(ctx)) == ["pipe:build-unapproved:1", "pipe:build-unapproved:2"]


# The command, and the health's last refresh (C10.1).

def test_approve_build_at_the_terminal_shows_the_commits_and_asks(tmp_path, monkeypatch, capsys):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    asked = []
    def answer(reply):
        monkeypatch.setattr(builtins, "input", lambda prompt: (asked.append(prompt), reply)[1])
    command = ["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "approve-build"]
    answer("yes")
    assert main([*command, first]) == 0                            # the first approval is the terminal's
    # amended for F15 of the whole-branch review: the first approval shows the commit it approves, its committer time
    # and its subject, before it asks
    at = ts(float(subprocess.run(["git", "-C", str(repo), "log", "-1", "--format=%ct", first], check=True,
                                 capture_output=True, text=True).stdout))
    assert capsys.readouterr().out == f"No build is approved yet.\nCommit {first}: {at} app 1\napproved {first}\n"
    asked.clear()
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    answer("n")
    assert main([*command, second[:10]]) == 1 and len(approvals(ctx.db, "build-approve")) == 1
    assert asked == [f"Approve {second}? [y/N] "]
    out = capsys.readouterr()
    assert f"Approved: {first}" in out.out and f"{second[:12]} " in out.out and "app: two" in out.out
    assert f"not approved: {second}" in out.err
    answer("y")
    assert main([*command, "HEAD"]) == 0 and capsys.readouterr().out.endswith(f"approved {second}\n")
    assert [(b["commit"], b["by"]) for b in approvals(ctx.db, "build-approve")] == [(first, "terminal"), (second, "terminal")]
    assert main([*command, second]) == 1 and "Already approved." in capsys.readouterr().err
    assert main([*command, "nowhere"]) == 1 and f"no commit nowhere in {repo}" in capsys.readouterr().err

def test_approve_build_at_the_terminal_says_what_was_not_done(tmp_path, monkeypatch, capsys):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    monkeypatch.setattr(builtins, "input", lambda prompt: "y")
    command = ["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "approve-build"]
    monkeypatch.setattr(builds, "replace_file", replace_fails)
    assert main([*command, first]) == 1                             # nothing recorded, nothing left in approved.json
    assert capsys.readouterr().err == f"cannot approve {first}: Input/output error\n"
    assert approvals(ctx.db, "build-approve") == [] and list(ctx.cfg.builds_dir.iterdir()) == []
    monkeypatch.setattr(builds, "replace_file", replace_file)
    monkeypatch.setattr(builds, "write_json_atomic", request_json_full)
    assert main([*command, first]) == 0                             # approved, though the script was not asked
    out = capsys.readouterr()
    assert out.out.endswith(f"approved {first}\n") and out.err == (
        f"the refresh was not asked for: No space left on device; the script builds {first} at its next run\n")
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first]

def test_the_health_reports_each_active_devices_last_refresh(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    assert Health(ctx).snapshot(T0)["builds"][0]["last_refresh"] is None
    put_result(ctx, "r1.json", result(entry(device_id=d, status="failed", cause="ppq_unavailable"), status="failed"))
    take(ctx)
    assert Health(ctx).snapshot(T0)["builds"][0]["last_refresh"] == {
        "at": "2026-11-08T10:05:00.000Z", "status": "failed", "cause": "ppq_unavailable"}


# Task 40c: the coordinator's rulings on Task 37. The refresh notice carries the build's last lines; a result over
# 1 MiB is invalid and read no further, and a dot-file is the script's own, unread; a failed device with no cause reads
# `other`; a revocation recomputes the notice; and approved.json is put back only once it was replaced.

def test_the_refresh_notice_carries_the_builds_last_lines_sanitized_and_cut_to_2000_characters(tmp_path):
    ctx = make_ctx(tmp_path)
    lines = "".join(f"line {n}\n" for n in range(400)) + "\x1b[31merror: build failed\x1b[0m\u200b"
    put_result(ctx, "r1.json", result(entry(status="failed", cause="build_failed", detail=lines), status="failed"))
    (got,) = take(ctx)
    (item_id,) = notices(ctx)
    item = get_item(ctx.db, item_id)
    assert (item["context_format"], len(item["context"])) == ("pane", 2000)
    assert item["context"].endswith("line 399\nerror: build failed") and "\x1b" not in item["context"]
    assert got["devices"][0]["detail"] == item["context"]  # read_results' own, the same lines
    put_result(ctx, "r2.json", result(entry(status="failed", cause="build_failed", detail="error: still failing"),
                                      run_id=RUN_2, status="failed", finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 60)
    assert get_item(ctx.db, item_id)["context"] == "error: still failing"  # the notice brought up to date


def test_a_result_over_1_mib_is_invalid_and_unread_and_a_dot_file_is_the_scripts_own(tmp_path, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    ctx = make_ctx(tmp_path)
    doc = result(entry(status="failed", cause="build_failed", detail="x" * (2 * 1024 * 1024)), status="failed")
    big = put_result(ctx, "r1.json", doc)
    temporary = put_result(ctx, ".r2.tmp.json", result(run_id=RUN_2))
    # Amended for 40c's ruling: the reads are those of `path.open`'s files, `_result_doc`'s own, each asked of by its
    # size, so that a whole read of the big file, or any read of the script's own, shows (the patched `read_bytes` and
    # `read_text` that it never calls could not tell).
    read = []
    opened = Path.open
    class Counted:
        def __init__(self, file, name):
            self.file, self.name = file, name
        def __enter__(self):
            return self
        def __exit__(self, *args):
            self.file.close()
        def read(self, size=-1):
            read.append((self.name, size))
            return self.file.read(size)
    def counted(path, mode="r", *args, **kwargs):
        file = opened(path, mode, *args, **kwargs)
        return Counted(file, path.name) if path.parent.name == "results" else file
    monkeypatch.setattr(Path, "open", counted)
    assert take(ctx) == [] and notices(ctx) == {} and read == [("r1.json", builds.RESULT_MOST + 1)]
    assert (not big.exists(), (big.parent / "done" / "r1.json").exists(), temporary.exists()) == (True, True, True)
    assert [(e["event"], e["file"]) for e in logged(caplog)] == [("refresh.result_invalid", "r1")]


def test_a_failed_device_with_no_cause_reads_other_in_its_last_refresh_as_in_the_notice(tmp_path):
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)
    put_result(ctx, "r1.json", result(entry(device_id=d, status="failed"), status="failed"))
    take(ctx)
    assert last_refreshes(ctx.db)[d] == {"at": "2026-11-08T10:05:00.000Z", "status": "failed", "cause": "other"}
    assert list(notices(ctx).values()) == ["Refresh failed on hera: other · the iPhone's build expires 2026-11-15"]


def test_a_revocation_recomputes_the_refresh_notice_at_once_and_the_terminals_at_the_next_read(tmp_path):
    ctx = make_ctx(tmp_path)
    phone, pad = enrol(ctx), enrol(ctx, 3, 4)
    put_result(ctx, "r1.json", result(entry(device_id=pad, name="iPad", status="failed", cause="not_on_wifi"),
                                      entry(device_id=phone, status="failed", cause="session_expired",
                                            expires_at="2026-11-20T10:00:00.000Z"), status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    assert notices(ctx)[item_id].startswith("Refresh failed on hera: not_on_wifi · the iPad's")
    revoke_device(ctx.db, pad, f"device:{phone}", T0 + 30, notices=Notices(ctx))  # a device's revocation
    assert notices(ctx)[item_id].startswith("Refresh failed on hera: session_expired · the iPhone's")
    revoke_device(ctx.db, phone, "terminal", T0 + 40)  # the terminal's, which reaches no context
    assert item_id in notices(ctx)
    take(ctx, T0 + 60)  # the gateway's next read of the results, within a minute
    assert notices(ctx) == {} and get_item(ctx.db, item_id)["state"] == "cleared"


def test_approved_json_never_replaced_is_left_as_it_was_and_put_back_by_no_one(tmp_path, monkeypatch, caplog):
    # The Task 37 re-review's probe: write_json_atomic fails before its rename, so approved.json was never replaced, and
    # its put-back, which a full disk would fail too, is never tried.
    caplog.set_level(logging.INFO, logger="agent_inbox")
    repo, commit = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approved = ctx.cfg.builds_dir / "approved.json"
    approved.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    approved.write_text('{"v": 1, "commit": "old"}\n')
    def full(path, doc):
        raise OSError(errno.ENOSPC, "No space left on device")
    monkeypatch.setattr(builds, "write_json_atomic", full)
    monkeypatch.setattr(builds, "replace_file", full)  # a put-back would meet the same full disk
    with pytest.raises(OSError):
        approve_build(ctx.db, ctx.cfg, commit, "terminal", T0, listed_only=False)
    assert approved.read_text() == '{"v": 1, "commit": "old"}\n' and approvals(ctx.db, "build-approve") == []
    assert [e["event"] for e in logged(caplog) if e["event"].startswith("build.")] == []


def test_the_build_judged_last_is_kept_on_the_devices_row_null_after_pairing(tmp_path):
    # The coordinator's ruling on Task 37 (in 40c): `devices.judged_build`, schema version 5, in place of a map in meta.
    ctx = make_ctx(tmp_path)
    d = enrol(ctx)                                                   # paired with dev, which production never approves
    judged = lambda: ctx.db.execute("SELECT judged_build FROM devices WHERE device_id = ?", (d,)).fetchone()[0]
    assert judged() is None
    device = roster(ctx.db)[0]
    sync_body(ctx, device, 0, 500, 0)
    assert json.loads(judged()) == {"commit": "dev", "profile_expires_at": None} and len(notices(ctx)) == 1
    sync_body(ctx, device, 0, 500, 0)                                # the same build again: judged once
    assert len(notices(ctx)) == 1 and meta_get(ctx.db, "build_checked") is None


def test_the_reviews_and_the_phones_approval_run_their_git_off_the_event_loop(tmp_path, monkeypatch):
    # The coordinator's ruling on Task 37 (in 40c): GET /v1/builds, POST /v1/builds/approve and GET /v1/router run
    # their git in a thread, each command within its 10 s, so that another request is answered while git runs.
    import asyncio, threading
    from agent_inbox import gitrepo
    from agent_inbox.routercopy import COPY_KEY
    repo, first = app_repo(tmp_path)
    conductor = tmp_path / "conductor"
    conductor.mkdir()
    git(conductor, "init", "-q"); git(conductor, "config", "user.email", "t@example.com")
    git(conductor, "config", "user.name", "t"); git(conductor, "config", "commit.gpgsign", "false")
    tip = commit_to(conductor, "director/README", "director\n", "director")
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    ctx.cfg = dataclasses.replace(ctx.cfg, conductor_dir=conductor)
    with txn(ctx.db):
        ctx.db.execute("DELETE FROM meta WHERE key = ?", (COPY_KEY,))  # no copy approved: its review reads HEAD alone
    d = enrol(ctx)
    async def phone_before_any_approval():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "POST", "/v1/builds/approve", keyid=d + ".sig", scalar=1, created=NOW,
                             body=json.dumps({"commit": first}).encode())
            return r.status, (await r.json())["error"]["code"]
    assert run(phone_before_any_approval()) == (422, "unknown_commit")  # HEAD included: the first is the terminal's
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    begun, release, real = threading.Event(), threading.Event(), gitrepo.run_git
    def slow(where, *args):
        begun.set()
        release.wait(5)  # past this, a git on the event loop would answer at last, and the test fail
        return real(where, *args)
    monkeypatch.setattr(gitrepo, "run_git", slow)
    calls = (("GET", "/v1/builds", b""), ("POST", "/v1/builds/approve", json.dumps({"commit": second}).encode()),
             ("GET", "/v1/router", b""))
    async def go():
        answered = []
        async with client_for(build_app(ctx)) as c:
            for method, path, body in calls:
                begun.clear(); release.clear()
                slow_call = asyncio.ensure_future(signed(c, method, path, keyid=d + ".sig", scalar=1, created=NOW,
                                                         body=body))
                assert await asyncio.to_thread(begun.wait, 5)  # its git is under way
                r = await signed(c, "POST", "/v1/presence", keyid=d + ".sig", scalar=1, created=NOW,
                                 body=b'{"foreground": true, "touched_at": null}')
                assert (r.status, slow_call.done()) == (204, False), path  # answered while git ran
                release.set()
                r = await slow_call
                answered.append((path, r.status, await r.json()))
        return answered
    (builds_review, approval, router_review) = run(go())
    assert (builds_review[1], builds_review[2]["approved"]["commit"], builds_review[2]["head"]) == (200, first, second)
    assert [entry["commit"] for entry in builds_review[2]["commits"]] == [second]
    assert (approval[1], approval[2]["commit"]) == (200, second)
    assert [body["commit"] for body in approvals(ctx.db, "build-approve")] == [first, second]
    assert (router_review[1], router_review[2]["head"]) == (200, tip)



# The whole-branch review's finding on gitrepo.py:79 and M36 (the coordinator's rulings): the build's review fails
# closed as the router copy's does. A diff that the sanitizer altered says so, the phone may not approve its commit,
# `review_altered`, nor any commit but the review's head, `review_stale`, and approve-build warns before it asks.

def test_an_altered_build_review_is_served_so_and_only_the_terminal_approves_its_commit(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    hidden = commit_to(repo, "app/Main.swift", "// -----BEGIN PRIVATE KEY-----\nlet run = true\n"
                                                "// -----END PRIVATE KEY-----\n", "app: hidden")
    got = app_status(ctx.db, ctx.cfg)
    assert got["diff_altered"] is True and "let run" not in got["diff"]
    with pytest.raises(GatewayError) as e:
        approve_build(ctx.db, ctx.cfg, hidden, "device:7c1e2b9a40d3", T0 + 1, listed_only=True)
    assert e.value.code == "review_altered"
    zero_width = commit_to(repo, "app/Main.swift", "let a = \"x\u200b\"\n", "app: zero width")
    assert "+let a = \"x⟨U+200B⟩\"" in app_status(ctx.db, ctx.cfg)["diff"]
    assert approve_build(ctx.db, ctx.cfg, zero_width, "terminal", T0 + 2, listed_only=False)["commit"] == zero_width


def test_the_phone_approves_only_the_head_of_the_build_review_it_was_served(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    third = commit_to(repo, "app/Main.swift", "// 3\n", "app: three")
    with pytest.raises(GatewayError) as e:
        approve_build(ctx.db, ctx.cfg, second, "device:7c1e2b9a40d3", T0 + 1, listed_only=True)
    assert e.value.code == "review_stale"
    assert approve_build(ctx.db, ctx.cfg, third, "device:7c1e2b9a40d3", T0 + 2, listed_only=True)["commit"] == third


def test_approve_build_warns_of_an_altered_diff_before_it_asks(tmp_path, monkeypatch, capsys):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "let a = \"x\u200b\"\n", "app: zero width")
    monkeypatch.setattr(builtins, "input", lambda prompt: "n")
    assert main(["--env", "prod", "--state-dir", str(ctx.cfg.state_dir), "approve-build", second]) == 1
    assert capsys.readouterr().out.splitlines()[-1] == (
        f"Warning: the diff of app holds masked or invisible content, which the phone cannot approve: read it whole "
        f"with git -C {repo} diff --no-ext-diff --no-textconv {first} {second} -- app")


# M35 of the whole-branch review (the coordinator's ruling): the build's approval and a refresh request meet the kill
# switch and the breaker first, each refusal recorded under its own op, `build-approve` or `refresh`.

@pytest.mark.parametrize("switch", ["kill switch", "breaker"])
def test_a_build_approval_and_a_refresh_meet_the_switches_first(tmp_path, switch):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    d = enrol(ctx)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    meta_set(ctx.db, "breaker", json.dumps({"tripped": True, "since": ts(T0), "cause": "roster"}))
    if switch == "kill switch":
        ctx.cfg.kill_switch_path.touch()
    code = "writes_disabled" if switch == "kill switch" else "breaker_tripped"
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for path, body in (("/v1/builds/approve", {"commit": second}),
                               ("/v1/refresh", {"profile_expires_at": None})):
                r = await signed(c, "POST", path, keyid=d + ".sig", scalar=1, created=NOW,
                                 body=json.dumps(body).encode())
                got.append((r.status, (await r.json())["error"]["code"]))
            return got
    assert run(go()) == [(503, code), (503, code)]
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first]
    assert not (ctx.cfg.refresh_dir / "request.json").exists() or json.loads(
        (ctx.cfg.refresh_dir / "request.json").read_text())["trigger"] == "approval"  # the terminal's own request
    assert [(b["verdict"], b.get("code"), b["commit"]) for b in records(ctx, "build-approve")] == [
        ("accepted", None, first), ("refused", code, second)]
    assert [(b["verdict"], b["code"], b["device_id"]) for b in records(ctx, "refresh")] == [("refused", code, d)]


# 40c's ruling: a refresh's detail is sanitized once, so that C9.3's 2,000-character bound holds whatever the
# sanitizer does to text it has cleaned already.

def test_a_refresh_failures_detail_is_sanitized_once_and_stays_within_its_bound(tmp_path, monkeypatch):
    ctx = make_ctx(tmp_path)
    clean = builds.sanitize
    def counted(text):
        return clean(text) + "!"  # a sanitizer whose second pass would add to what its first left
    monkeypatch.setattr(builds, "sanitize", counted)
    import agent_inbox.health as health_module
    monkeypatch.setattr(health_module, "sanitize", counted, raising=False)  # the notice's own pass, were it to make one
    put_result(ctx, "r1.json", result(entry(status="failed", cause="build_failed", detail="x" * 3000), status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    context = get_item(ctx.db, item_id)["context"]
    assert (len(context), context.endswith("x!"), context.endswith("!!")) == (builds.DETAIL_MOST, True, False)


# M54 and M67 of the final review: both build notices offer C1.1's `review-builds`, and the unapproved build's notice
# names the device and the build it reports in its context, cleaned as an ask is, since a device named itself.

def test_an_unapproved_builds_notice_names_the_device_and_its_build_and_offers_the_builds_review(tmp_path):
    ctx = make_ctx(tmp_path)
    assert not check_build(ctx.db, Notices(ctx), {"device_id": "7c1e2b9a40d3", "name": "iPhone\u202e"}, "dev", T0)
    item = get_item(ctx.db, "pipe:build-unapproved:1")
    assert (item["ask"], item["context"], item["context_format"], item["notice_action"]) == (
        "Installed build matches no approved commit", "iPhone reports build dev", "pane", "review-builds")
    assert not check_build(ctx.db, Notices(ctx), DEVICE, "b" * 40, T0 + 1)
    assert get_item(ctx.db, "pipe:build-unapproved:2")["context"] == "iPhone reports build " + "b" * 40

def test_a_refresh_failures_notice_offers_the_builds_review_and_keeps_it_when_brought_up_to_date(tmp_path):
    ctx = make_ctx(tmp_path)
    put_result(ctx, "r1.json", result(entry(status="failed", cause="device_unpaired"), status="failed"))
    take(ctx)
    (item_id,) = notices(ctx)
    assert get_item(ctx.db, item_id)["notice_action"] == "review-builds"
    put_result(ctx, "r2.json", result(entry(status="failed", cause="tunnel_failed"), run_id=RUN_2, status="failed",
                                      finished_at="2026-11-09T10:05:00.000Z"))
    take(ctx, T0 + 60)
    assert notices(ctx) == {item_id: "Refresh failed on hera: tunnel_failed · the iPhone's build expires 2026-11-15"}
    assert get_item(ctx.db, item_id)["notice_action"] == "review-builds"


# M36's ruling in the residual round (the re-reviewer's stale probe): the phone is refused `review_stale` for any commit
# since the approved one that is not the review's head, whether or not that commit, or the one that superseded it,
# changes the app: a review's head is often a commit outside app/, and one landing between the review and the tap
# makes the app read the review again rather than say "Unknown commit."; a commit that is no descendant of the approved
# one, or that the repository does not hold, stays `unknown_commit`.

def test_a_review_head_that_a_later_commit_superseded_is_stale_whatever_paths_either_changes(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    served = commit_to(repo, "README.md", "docs\n", "docs")  # the review's head, which changes no app file
    assert app_status(ctx.db, ctx.cfg)["head"] == served
    git(repo, "checkout", "-q", "-b", "side", first)
    aside = commit_to(repo, "app/Main.swift", "// aside\n", "app: aside")  # on no line from the approved build
    git(repo, "checkout", "-q", "-")
    commit_to(repo, "NOTES.md", "more docs\n", "more docs")  # lands between the review and the tap
    for commit, code in ((served, "review_stale"), (first, "unknown_commit"), (aside, "unknown_commit"),
                         ("e" * 40, "unknown_commit")):
        with pytest.raises(GatewayError) as e:
            approve_build(ctx.db, ctx.cfg, commit, "device:7c1e2b9a40d3", T0 + 1, listed_only=True)
        assert e.value.code == code, commit


# The fix wave's Task 50 (the whole-branch review's seat G, answer 3; John's J54; C3.5): the build's approval is no
# call of a web device's, whose page never makes it (the web app's design, 5.5 and section 8), so a web device's key
# approves no build, on any network: 403 `roster_required`, as the roster's calls answer it, before anything of the
# body is read, with nothing approved and no refresh asked for. And an approval by any other device names the device
# and a `write_id` of its making in its record, as the router's approval does (`writes.signed_write`).

from agent_inbox.audit import audit_summaries
from tests.helpers import as_loopback, enrol_web

WRITE = "9b2d6f4e-1a3c-4e5f-8a7b-6c5d4e3f2a1b"


def test_a_web_device_may_not_approve_a_build(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = as_loopback(make_ctx(tmp_path / "s", app_repo=repo))
    browser = enrol_web(ctx)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")  # the review's head, which a phone could approve
    asked = (ctx.cfg.refresh_dir / "request.json").read_text()
    async def go():
        async with client_for(build_app(ctx)) as c:
            got = []
            for body in ({"commit": second, "write_id": WRITE}, {"commit": second}, {}):
                r = await signed(c, "POST", "/v1/builds/approve", keyid=browser + ".sig", scalar=1, created=NOW,
                                 body=json.dumps(body).encode(), bare=True)
                got.append((r.status, (await r.json())["error"]["code"]))
            return got
    assert run(go()) == [(403, "roster_required")] * 3
    assert [b["commit"] for b in approvals(ctx.db, "build-approve")] == [first]
    assert json.loads((ctx.cfg.builds_dir / "approved.json").read_text())["commit"] == first
    assert (ctx.cfg.refresh_dir / "request.json").read_text() == asked
    refused = [b for b in records(ctx, "build-approve") if b["verdict"] == "refused"]
    assert [(b["code"], b["device_id"], b["by"], b["commit"], b["write_id"]) for b in refused] == [
        ("roster_required", browser, f"device:{browser}", None, None)] * 3


def test_a_devices_build_approval_names_the_device_and_its_write(tmp_path):
    repo, first = app_repo(tmp_path)
    ctx = make_ctx(tmp_path / "s", app_repo=repo)
    d = enrol(ctx)
    approve_build(ctx.db, ctx.cfg, first, "terminal", T0, listed_only=False)
    second = commit_to(repo, "app/Main.swift", "// 2\n", "app: two")
    async def go():
        async with client_for(build_app(ctx)) as c:
            post = lambda body: signed(c, "POST", "/v1/builds/approve", keyid=d + ".sig", scalar=1, created=NOW,
                                       body=json.dumps(body).encode(), bare=True)
            unnamed = await post({"commit": second})  # as a build that names no id sends it
            approved = await post({"commit": second, "write_id": WRITE})
            return (unnamed.status, (await unnamed.json())["error"]["code"]), approved.status
    assert run(go()) == ((400, "malformed"), 200)
    terminal, refused, accepted = records(ctx, "build-approve")
    assert ("device_id" in terminal, "write_id" in terminal) == (False, False)  # the terminal's names neither
    assert (refused["verdict"], refused["code"], refused["device_id"], refused["write_id"]) == (
        "refused", "malformed", d, None)
    assert (accepted["verdict"], accepted["device_id"], accepted["write_id"], accepted["by"], accepted["commit"]) == (
        "accepted", d, WRITE, f"device:{d}", second)
    served = [r for r in audit_summaries(ctx.db, 0)["records"] if r["op"] == "build-approve"]  # as a sync serves them
    assert [(r["device_id"], r["write_id"]) for r in served] == [(None, None), (d, None), (d, WRITE)]
