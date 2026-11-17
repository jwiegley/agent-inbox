"""A change for the router review, in development's own repository (`dev-fleet review`; Task 28 of the web
notifications plan): the stand-in under the state directory, what the review reads of it, an approval of its head,
and that nothing of the conductor's own repository is written. The conductor here is a scratch repository under
`tmp_path` (`tests.test_routercopy.conductor`): no test reads hera's."""
import hashlib
import json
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
    approve(store, cfg, b, "terminal", T0 + 2, listed_only=False)   # a commit of the conductor's own, by its id
    again = review.change(cfg)
    assert (again["parent"], again["line"]) == (b, LINE.format(n=1))
    assert git(repo, "rev-parse", "HEAD") == b
