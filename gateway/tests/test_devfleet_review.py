"""A change for the router review, in development's own repository (`dev-fleet review`; Task 28 of the web
notifications plan): the stand-in under the state directory, what the review reads of it, an approval of its head,
and that nothing of the conductor's own repository is written. The conductor here is a scratch repository under
`tmp_path` (`tests.test_routercopy.conductor`): no test reads hera's."""
import builtins
import hashlib
import json
import logging
import re
import shutil
import subprocess

import pytest

from agent_inbox.api.app import build_app
from agent_inbox.cli import main
from agent_inbox.clock import FakeClock
from agent_inbox.config import load_config
from agent_inbox.context import Context
from agent_inbox.devfleet import fleet, review
from agent_inbox.gitrepo import GitFailed
from agent_inbox.limits import AddressLimiter, Switches
from agent_inbox.routercopy import CopyGuard, approve, current, repo_of, router_status
from agent_inbox.vocab import GatewayError
from tests.helpers import client_for, enrol, run, signed
from tests.test_routercopy import PIN, T0, commit_file, conductor, git

LINE = "# dev-fleet review {n}: a line the development fleet added, for the review to show."
SUBJECT = "dev-fleet: a change for the review to show ({n})"
PHONE = "device:7c1e2b9a40d3"                               # an approval as a device makes one (`listed_only`)


def everything(repo):
    """Every file under `repo`, its `.git` among them, with the SHA-256 of its bytes."""
    return {str(path.relative_to(repo)): hashlib.sha256(path.read_bytes()).hexdigest()
            for path in sorted(repo.rglob("*")) if path.is_file()}


def configs(tmp_path):
    """A scratch conductor, its commits A and then B, and the development and the production configuration that name
    it, over one state directory."""
    repo, a, b = conductor(tmp_path)
    (tmp_path / "gateway.toml").write_text(f'lan = "127.0.0.1"\nwg = "127.0.0.2"\nconductor_dir = "{repo}"\n')
    return repo, b, load_config("dev", state_dir=tmp_path), load_config("prod", state_dir=tmp_path)


def approved(tmp_path, store):
    """`configs`, with B approved into the development store as the terminal approves a commit."""
    repo, b, cfg, _ = configs(tmp_path)
    approve(store, cfg, b, "terminal", T0, listed_only=False)
    return repo, b, cfg


def aside(tmp_path):
    """What stands under `<state>/review` beside the stand-in itself and the lock of a run: a repository that a run
    was building aside, or one that it moved out of the stand-in's way, by its name."""
    return sorted(path.name for path in (tmp_path / "review").iterdir()
                  if path.name not in ("conductor.git", "change.lock"))


def test_dev_fleet_review_makes_one_commit_in_a_stand_in_and_the_review_shows_it(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    assert repo_of(cfg) == repo and router_status(store, cfg)["commits"] == []
    before = everything(repo)
    made = review.change(cfg)
    stand_in = tmp_path / "review" / "conductor.git"
    assert made == {"repo": str(stand_in), "base": b, "parent": b, "head": made["head"],
                    "file": "director/notify_discord.py", "line": LINE.format(n=1)}
    assert re.fullmatch(r"[0-9a-f]{40}", made["head"]) and made["head"] != b and repo_of(cfg) == stand_in
    assert (stand_in / "objects" / "info" / "alternates").read_text() == f"{(repo / '.git' / 'objects').resolve()}\n"
    status = router_status(store, cfg)
    assert (status["approved"]["commit"], status["head"]) == (b, made["head"])
    assert [(c["commit"], c["subject"]) for c in status["commits"]] == [(made["head"], SUBJECT.format(n=1))]
    changed = [f for f in status["files"] if f["approved_sha256"] != f["head_sha256"]]
    assert [f["path"] for f in changed] == ["director/notify_discord.py"]
    assert changed[0]["diff"].endswith(f" # notify_discord.py at A\n+{LINE.format(n=1)}\n")
    assert not changed[0]["diff_altered"] and not changed[0]["diff_truncated"]
    assert all(f["diff"] == "" for f in status["files"] if f["path"] != "director/notify_discord.py")
    assert git(stand_in, "show", f"{made['head']}:director/notify_discord.py") == (
        f"# notify_discord.py at A\n{LINE.format(n=1)}")
    assert git(stand_in, "log", "-1", "--format=%an <%ae>|%G?|%P", made["head"]) == (
        f"dev-fleet <dev-fleet@agent-inbox.invalid>|N|{b}")
    assert not (stand_in / "review-index").exists()
    guard = CopyGuard(store, cfg, Switches(store, cfg))     # what raises the stream's notice of a changed router
    run(guard._count(current(store, cfg)))
    assert (guard.status()["commits_since"], guard.status()["files_changed"]) == (1, 1)
    # nothing of the conductor's own repository is written, and it does not know the commit
    assert everything(repo) == before and git(repo, "rev-parse", "HEAD") == b
    assert subprocess.run(["git", "-C", str(repo), "cat-file", "-e", made["head"]],
                          capture_output=True).returncode != 0


def test_the_head_is_approved_as_a_device_approves_it_and_the_review_then_reads_as_approved(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    first = review.change(cfg)
    second = review.change(cfg)                             # before any approval: on the first
    assert (second["parent"], second["base"], second["line"]) == (first["head"], b, LINE.format(n=2))
    assert [c["commit"] for c in router_status(store, cfg)["commits"]] == [second["head"], first["head"]]
    with pytest.raises(GatewayError) as stale:              # the first is a head that a later commit superseded
        approve(store, cfg, first["head"], PHONE, T0 + 1, listed_only=True)
    assert stale.value.code == "review_stale"
    assert approve(store, cfg, second["head"], PHONE, T0 + 2, listed_only=True)["commit"] == second["head"]
    status = router_status(store, cfg)
    assert (status["approved"]["commit"], status["approved"]["approved_by"], status["head"]) == (
        second["head"], PHONE, second["head"])
    assert status["commits"] == [] and status["drift"]["files"] is False
    assert all(f["approved_sha256"] == f["head_sha256"] and f["diff"] == "" for f in status["files"])
    assert (current(store, cfg).dir / "director" / "notify_discord.py").read_text() == (
        f"# notify_discord.py at A\n{LINE.format(n=1)}\n{LINE.format(n=2)}\n")
    third = review.change(cfg)                              # after it: on what is approved
    assert (third["parent"], third["base"], third["line"]) == (second["head"], second["head"], LINE.format(n=3))
    assert git(repo, "rev-parse", "HEAD") == b


def test_the_review_and_its_approval_over_http_as_the_page_makes_them(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    ctx = Context(cfg=cfg, db=store, clock=FakeClock(T0), tag_key=bytes(range(32)), pin=PIN,
                  switches=Switches(store, cfg), addresses=AddressLimiter())
    device = enrol(ctx)
    made = review.change(cfg)

    async def go():
        async with client_for(build_app(ctx)) as c:
            r = await signed(c, "GET", "/v1/router", keyid=device + ".sig", scalar=1, created=int(T0))
            shown = await r.json()
            assert r.status == 200 and shown == router_status(store, cfg)
            assert (shown["head"], len(shown["commits"])) == (made["head"], 1)
            r = await signed(c, "POST", "/v1/router/approve", keyid=device + ".sig", scalar=1, created=int(T0),
                             body=json.dumps({"commit": shown["head"]}).encode())
            assert (r.status, (await r.json())["commit"]) == (200, made["head"])
            r = await signed(c, "GET", "/v1/router", keyid=device + ".sig", scalar=1, created=int(T0))
            after = await r.json()
            assert after["approved"]["commit"] == after["head"] == made["head"] and after["commits"] == []
            assert after["approved"]["approved_by"] == f"device:{device}"
    run(go())


def test_the_stand_in_is_developments_alone_and_is_made_only_over_an_approved_copy(tmp_path, store, capsys):
    repo, b, dev, prod = configs(tmp_path)
    with pytest.raises(fleet.FleetError, match="no router copy is approved"):
        review.change(dev)
    with pytest.raises(fleet.FleetError, match="--env dev"):
        review.change(prod)
    assert not (tmp_path / "review").exists()
    approve(store, dev, b, "terminal", T0, listed_only=False)
    capsys.readouterr()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "dev-fleet", "review"]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert sorted(printed) == ["base", "file", "head", "line", "parent", "repo"] and printed["parent"] == b
    assert repo_of(dev) == tmp_path / "review" / "conductor.git"
    assert repo_of(prod) == repo                           # production reads the conductor's own, whatever stands there
    assert main(["--env", "prod", "--state-dir", str(tmp_path), "dev-fleet", "review"]) == 1
    assert "--env dev" in capsys.readouterr().err


# The two tests below go beyond the brief's four: rules of `review.change` that the four do not reach.
def test_a_change_on_a_commit_of_the_conductors_own_keeps_its_files_mode_and_ends_its_last_line(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    stand_in = tmp_path / "review" / "conductor.git"
    first = review.change(cfg)
    (repo / "director" / "notify_discord.py").chmod(0o755)
    c = commit_file(repo, "notify_discord.py", "# notify_discord.py at C", "C")     # no line break at its end
    assert approve(store, cfg, c, "terminal", T0 + 1, listed_only=False)["commit"] == c  # by its id: it is borrowed
    alternates = stand_in / "objects" / "info" / "alternates"
    alternates.write_text(f"{tmp_path / 'nowhere'}\n")      # written whole each time, whatever stands there
    made = review.change(cfg)                               # the stand-in's head is not of C's line: on C, and 1 again
    assert alternates.read_text() == f"{(repo / '.git' / 'objects').resolve()}\n"
    assert (made["parent"], made["base"], made["line"]) == (c, c, LINE.format(n=1))
    assert git(stand_in, "rev-parse", "refs/heads/review") == made["head"] != first["head"]
    held = subprocess.run(["git", "-C", str(stand_in), "cat-file", "blob", f"{made['head']}:{made['file']}"],
                          check=True, capture_output=True).stdout
    assert held == f"# notify_discord.py at C\n{LINE.format(n=1)}\n".encode()
    assert git(stand_in, "ls-tree", made["head"], "director/notify_discord.py").split()[0] == "100755"
    assert git(stand_in, "diff", "--name-only", c, made["head"]) == "director/notify_discord.py"
    assert git(stand_in, "log", "-1", "--format=%B", made["head"]) == SUBJECT.format(n=1)


def test_a_change_that_cannot_be_made_says_why_and_leaves_the_stand_ins_head_and_no_index(tmp_path, store):
    repo, b, cfg = approved(tmp_path, store)
    stand_in = tmp_path / "review" / "conductor.git"
    first = review.change(cfg)
    # git can write no object: none in a new fan-out directory, and none in one that is there, where the new blob's
    # would else be written whenever its id began as an object's of the first change does. `info` stays as it is: the
    # change writes its alternates there first.
    objects = stand_in / "objects"
    held = {d: d.stat().st_mode & 0o7777 for d in (objects, *sorted(objects.iterdir()))
            if d.is_dir() and d.name != "info"}
    assert objects in held and objects / first["head"][:2] in held  # the first change's own directories among them
    for d in held:
        d.chmod(0o500)
    try:
        with pytest.raises(fleet.FleetError, match=r"^git hash-object failed on .*conductor\.git \(exit \d+\): \S"):
            review.change(cfg)
    finally:
        for d, mode in held.items():
            d.chmod(mode)
    assert git(stand_in, "rev-parse", "refs/heads/review") == first["head"] and not (stand_in / "review-index").exists()
    # a copy approved from the stand-in, and the stand-in then removed: the approved commit is in no repository
    approve(store, cfg, first["head"], "terminal", T0 + 1, listed_only=False)
    shutil.rmtree(tmp_path / "review")
    with pytest.raises(fleet.FleetError, match=f"the approved commit {first['head']} is not in the conductor's"):
        review.change(cfg)
    # P28 of the fix wave: the refused run leaves nothing at the stand-in's path, so the review reads the conductor's
    assert not stand_in.exists() and aside(tmp_path) == [] and repo_of(cfg) == repo
    approve(store, cfg, b, "terminal", T0 + 2, listed_only=False)   # a commit of the conductor's own, by its id
    status = router_status(store, cfg)                              # the refusal's own advice taken: the review reads
    assert (status["approved"]["commit"], status["head"], status["commits"]) == (b, b, [])
    again = review.change(cfg)
    assert (again["parent"], again["line"]) == (b, LINE.format(n=1))
    assert git(repo, "rev-parse", "HEAD") == b


# The fix wave of the web notifications' whole-branch review: P28 with M16 and M18 (the stand-in whole or not at all,
# one run at a time, and `repo_of` naming a repository alone).
def test_a_first_run_that_fails_after_its_repository_is_made_leaves_nothing_at_the_stand_ins_path(tmp_path, store,
                                                                                                  monkeypatch):
    repo, b, cfg = approved(tmp_path, store)
    stand_in = tmp_path / "review" / "conductor.git"
    real, made_in = review._git, []

    def failing(where, *args, **more):
        if args[0] == "init":
            made_in.append(where)
        if args[0] == "commit-tree":                        # after the repository, its alternates, a blob and a tree
            raise fleet.FleetError(f"git commit-tree failed on {where} (exit 128): fatal: as a full disk would")
        return real(where, *args, **more)

    monkeypatch.setattr(review, "_git", failing)
    with pytest.raises(fleet.FleetError, match="^git commit-tree failed on .* as a full disk would$"):
        review.change(cfg)
    monkeypatch.setattr(review, "_git", real)
    # built aside, never at the stand-in's path, and removed with the failure
    assert [where.parent for where in made_in] == [tmp_path / "review"] and made_in[0] != stand_in
    assert not stand_in.exists() and aside(tmp_path) == [] and repo_of(cfg) == repo
    status = router_status(store, cfg)                      # the review reads the conductor's, as before any run
    assert (status["approved"]["commit"], status["head"], status["commits"]) == (b, b, [])
    made = review.change(cfg)                               # and a later run makes the stand-in, whole
    assert (made["repo"], made["parent"], made["line"]) == (str(stand_in), b, LINE.format(n=1))
    assert repo_of(cfg) == stand_in and git(stand_in, "rev-parse", "HEAD") == made["head"] and aside(tmp_path) == []
    assert (tmp_path / "review").stat().st_mode & 0o777 == 0o700 and stand_in.stat().st_mode & 0o777 == 0o700


def test_two_runs_at_once_the_second_is_refused_and_the_first_makes_its_change_whole(tmp_path, store, monkeypatch):
    repo, b, cfg = approved(tmp_path, store)
    stand_in = tmp_path / "review" / "conductor.git"
    real, refused = review._git, []

    def overlapped(where, *args, **more):
        if args[0] == "write-tree" and len(refused) % 2 == 0:  # a second run, begun while the first builds its tree
            refused.append(None)
            with pytest.raises(fleet.FleetError) as second:
                review.change(cfg)
            refused.append(str(second.value))
        return real(where, *args, **more)

    monkeypatch.setattr(review, "_git", overlapped)
    first = review.change(cfg)                              # the run that makes the stand-in
    later = review.change(cfg)                              # and a run on a stand-in that stands
    monkeypatch.setattr(review, "_git", real)
    lock = tmp_path / "review" / "change.lock"
    assert refused[1::2] == [f"another dev-fleet review is making a change (it holds {lock}): run this one again "
                             "when that one has ended"] * 2
    assert (first["parent"], later["parent"], later["line"]) == (b, first["head"], LINE.format(n=2))
    assert git(stand_in, "rev-parse", "refs/heads/review") == later["head"] and aside(tmp_path) == []
    files = git(repo, "ls-tree", "-r", "--name-only", b)
    for made in (first, later):                             # each a whole tree: the conductor's, one file changed
        assert git(stand_in, "ls-tree", "-r", "--name-only", made["head"]) == files
        assert git(stand_in, "diff", "--name-only", made["parent"], made["head"]) == "director/notify_discord.py"
    assert not (stand_in / "review-index").exists()
    third = review.change(cfg)                              # the lock is the run's own: it is free once the run ends
    assert (third["parent"], third["line"]) == (later["head"], LINE.format(n=3))


def test_a_directory_at_the_stand_ins_path_that_is_no_repository_with_a_commit_is_not_the_reviews(tmp_path, store):
    repo, b, cfg, prod = configs(tmp_path)
    git(tmp_path, "init", "-q")                             # a repository that merely encloses the state directory
    git(tmp_path, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "-q",
        "--allow-empty", "-m", "outer")
    outer = git(tmp_path, "rev-parse", "HEAD")
    approve(store, cfg, b, "terminal", T0, listed_only=False)
    stand_in = tmp_path / "review" / "conductor.git"
    stand_in.mkdir(parents=True)                            # a plain directory: git looks above it, and finds `outer`
    assert git(stand_in, "rev-parse", "HEAD") == outer != b
    assert repo_of(cfg) == repo and router_status(store, cfg)["head"] == b
    stand_in.rmdir()
    subprocess.run(["git", "init", "-q", "--bare", "--template=", "--initial-branch=review", str(stand_in)],
                   check=True, capture_output=True)         # a repository with no commit, as a failed run once left
    (stand_in / "left").write_text("by an earlier build\n")
    assert repo_of(cfg) == repo and router_status(store, cfg)["head"] == b
    made = review.change(cfg)                               # a run makes a whole one in its place
    assert (made["parent"], made["line"]) == (b, LINE.format(n=1)) and not (stand_in / "left").exists()
    assert repo_of(cfg) == stand_in and router_status(store, cfg)["head"] == made["head"] and aside(tmp_path) == []
    assert repo_of(prod) == repo                            # and production reads the conductor's own, as ever


def test_a_stand_in_that_git_cannot_be_asked_about_is_a_fault_and_never_the_conductors(tmp_path, store, monkeypatch,
                                                                                       capsys, caplog):
    caplog.set_level(logging.INFO, logger="agent_inbox")
    repo, b, cfg = approved(tmp_path, store)
    made = review.change(cfg)
    stand_in = tmp_path / "review" / "conductor.git"
    real = subprocess.run

    def slow(argv, **more):
        if f"--git-dir={stand_in}" in argv and "rev-parse" in argv and "HEAD^{commit}" in argv:
            raise subprocess.TimeoutExpired(argv, 10)
        return real(argv, **more)

    monkeypatch.setattr(subprocess, "run", slow)
    with pytest.raises(GitFailed, match="^git rev-parse: TimeoutExpired$"):
        repo_of(cfg)
    with pytest.raises(GitFailed):
        router_status(store, cfg)
    guard = CopyGuard(store, cfg, Switches(store, cfg))
    caplog.clear()
    run(guard._count(current(store, cfg)))                  # the guard's count keeps what it had, and says so
    assert guard.status()["commits_since"] == 0
    assert [json.loads(r.getMessage())["event"] for r in caplog.records if r.name == "agent_inbox"] == [
        "routercopy.count_failed"]
    with pytest.raises(fleet.FleetError, match=f"^{re.escape(str(stand_in))} cannot be read: git rev-parse: Timeout"):
        review.change(cfg)
    capsys.readouterr()
    monkeypatch.setattr(builtins, "input", lambda prompt: "y")
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "approve-router"]) == 1
    assert capsys.readouterr().err == f"cannot read {stand_in}: git rev-parse: TimeoutExpired\n"
    monkeypatch.setattr(subprocess, "run", real)
    assert current(store, cfg).commit == b and repo_of(cfg) == stand_in
    assert git(stand_in, "rev-parse", "refs/heads/review") == made["head"]


# M19 of the same review: no test held approve-router to the stand-in, and its help said the conductor's HEAD.
def test_approve_router_with_no_commit_approves_the_stand_ins_head_and_says_so_in_its_help(tmp_path, store,
                                                                                           monkeypatch, capsys):
    repo, b, cfg = approved(tmp_path, store)
    made = review.change(cfg)
    monkeypatch.setattr(builtins, "input", lambda prompt: "y")
    monkeypatch.setenv("COLUMNS", "400")                    # argparse wraps its help to the terminal's width
    capsys.readouterr()
    assert main(["--env", "dev", "--state-dir", str(tmp_path), "approve-router"]) == 0
    out = capsys.readouterr().out
    assert out.endswith(f"approved {made['head']}\n") and SUBJECT.format(n=1) in out
    assert current(store, cfg).commit == made["head"] != git(repo, "rev-parse", "HEAD")
    with pytest.raises(SystemExit):
        main(["approve-router", "--help"])
    said = " ".join(capsys.readouterr().out.split())
    assert "the review's repository: the conductor's, or in development the stand-in once one stands" in said
    assert "the conductor's HEAD" not in said
    with pytest.raises(SystemExit):
        main(["--help"])
    assert "approve a commit of the review's repository as the router copy" in capsys.readouterr().out
