"""A change for the router review, in a repository of development's own (`dev-fleet review`; contracts C3.2, C4.6,
CC-94): the development gateway's review reads the conductor's repository (`routercopy.router_status`), which shows
whatever the director has committed since the commit approved into the development store, and an approval of its head
would make that the development copy. `change` gives the review a change that is the fleet's own, in a stand-in for
that repository under the state directory, `<state>/review/conductor.git` (`routercopy.DEV_REPO`), which
`routercopy.repo_of` then names for every git of the review, of an approval and of `approve-router`.

`change` makes one commit more in the stand-in, on what is approved, in seven steps, in this order:

1. A production configuration is refused, then a store with no approved copy, or one whose files do not match their
   hashes (`fleet._development`, `fleet._approved`), and nothing is made.
2. `<state>/review` is made, mode 0700, and the run takes its lock there, LOCK (`_alone`): a run that finds another
   at work is refused, so that one run at a time builds a tree and moves REF. Then, where no stand-in stands
   (`routercopy.repo_of`'s test: a repository with a commit at its HEAD), a new one is made aside, in a directory of
   this run's own beside the stand-in's path, `<state>/review/conductor.git.new-<random>`: a bare repository made
   with no template, whose HEAD names REF. The steps below are then done in it.
3. Its `objects/info/alternates` is written, whole, each time: one line, the conductor's object directory. So the
   stand-in holds every commit of the conductor's by reference, and copies none.
4. The approved commit must be one that the stand-in can read, its own or the conductor's.
5. The parent is the stand-in's REF where that names a commit that the approved commit is an ancestor of, or is; else
   the approved commit. So a second change before an approval stands on the first, which makes the first a head that
   a later commit superseded (`review_stale`), and a change after an approval stands on what was approved.
6. The change's number is one more than the number in the parent's subject where that subject is SUBJECT's form,
   else 1.
7. The new file is the parent's FILE with LINE at its end, in the parent's mode; the tree is the parent's with that one
   blob changed; and the commit has that tree, that one parent, SUBJECT as its whole message, and WHO as its author
   and its committer, at the time now. REF then names it; and a repository that was made aside is only then renamed
   to the stand-in's path, in the place of whatever was there.

So the stand-in is whole or it is not there (the Task 28 review's parked finding, with M16 and M18 of the whole-branch
review): a run that is refused at step 4, or that fails at any step, removes what it made aside and leaves the
stand-in's path as it found it, with no stand-in for `repo_of` to name, and a later run starts again. What a run
finds at that path that is no stand-in, a plain directory or a repository with no commit, as an earlier build's
failed run left one, is moved out of the way and removed once a whole one takes its place. On a stand-in that stands,
a run that fails leaves REF where it was. One failure leaves the path otherwise than it found it: where the rename
into place fails after what stood there was moved out of the way (`routercopy._swap_in`), the stand-in's path is
left empty, and what stood there may be left beside it under the name of the directory made aside with `.old` after
it, which no run sweeps. There is still no stand-in for `repo_of` to name, and the next run starts again.

The conductor's repository is never written. One command is run in it, `git rev-parse --git-path objects`, which
writes nothing; every other names the stand-in, or the one being made aside, by `--git-dir` and is run from
`<state>/review`, so that git looks for no repository from where the command was typed, and writes no object
anywhere but under the directory it was given:
an alternate is read and never written. The commit is made by plumbing alone (`hash-object`, `read-tree` and
`update-index` on an index file of the stand-in's own, `write-tree`, `commit-tree`, `update-ref`), not by `git
commit`: no hook runs, nothing is signed and no working tree is needed. Each command is run without git's own
environment variables, as `gitrepo.run_git` leaves them out, and with no global and no system configuration, so that
nothing of John's git configuration (his signing, his templates, his hooks path) plays a part.

The stand-in is not under `<state>/fleet/`, so `dev-fleet reset` leaves it: the gateway's store, which a reset leaves
too, may hold a copy approved from it."""
import contextlib
import fcntl
import os
import re
import shutil
import subprocess
import tempfile
import time
from collections.abc import Iterator
from pathlib import Path

from agent_inbox.config import Config, replace_file
from agent_inbox.devfleet import fleet
from agent_inbox.devfleet.fleet import FleetError
from agent_inbox.gitrepo import GIT_TIMEOUT_S, GitFailed, git_text
from agent_inbox.routercopy import DEV_REPO, _swap_in, repo_of

FILE = "director/notify_discord.py"  # the one file a change touches: a comment at its end changes nothing that runs
LINE = "# dev-fleet review {n}: a line the development fleet added, for the review to show."
SUBJECT = "dev-fleet: a change for the review to show ({n})"
REF = "refs/heads/review"  # the stand-in's one branch, which its HEAD names
WHO = ("dev-fleet", "dev-fleet@agent-inbox.invalid")  # the author and the committer of every change
INDEX = "review-index"  # the index file of a change, in the stand-in, there only while the change is made
LOCK = "change.lock"  # in <state>/review: locked by the one run that is making a change (`_alone`)
_NUMBERED = re.compile("([0-9]{1,9})".join(re.escape(part) for part in SUBJECT.split("{n}")))


def change(cfg: Config) -> dict:
    """One commit more in the stand-in, on what is approved (the module's seven steps), and what it made: `{"repo",
    "base", "parent", "head", "file", "line"}`, the stand-in's path as text, the approved commit, the new commit's
    parent, the new commit, FILE, and the line it added. A FleetError where it is refused, another run at work among
    the refusals, and where a git command fails, with git's last line. The stand-in is made whole or not at all: a
    first run builds it aside and renames it into place only once its commit stands, and a run that is refused or
    fails removes what it built and leaves nothing at the stand-in's path."""
    fleet._development(cfg)
    base = fleet._approved(cfg).commit
    stand_in = cfg.state_dir / DEV_REPO
    stand_in.parent.mkdir(mode=0o700, exist_ok=True)
    stand_in.parent.chmod(0o700)
    with _alone(stand_in.parent):
        try:
            stands = repo_of(cfg) == stand_in
        except GitFailed as error:
            raise FleetError(f"{stand_in} cannot be read: {error}") from None
        if stands:
            parent, head, line = _change(cfg, stand_in, base)
        else:
            aside = Path(tempfile.mkdtemp(prefix=f"{stand_in.name}.new-", dir=stand_in.parent))  # mode 0700
            try:
                _git(aside, "init", "-q", "--bare", "--template=",
                     f"--initial-branch={REF.removeprefix('refs/heads/')}", str(aside))
                parent, head, line = _change(cfg, aside, base)
                _swap_in(aside, stand_in)
            except BaseException:
                shutil.rmtree(aside, ignore_errors=True)
                raise
    return {"repo": str(stand_in), "base": base, "parent": parent, "head": head, "file": FILE, "line": line}


@contextlib.contextmanager
def _alone(home: Path) -> Iterator[None]:
    """Hold an exclusive lock on `home`'s LOCK (`fcntl.flock`), made mode 0600 when it is missing, for as long as the
    block runs, so that one run at a time makes a change: two at once would build their trees in one index file, and
    the one whose index the other removed would commit a tree that holds nothing (M16 of the whole-branch review).
    The lock is the open file's, so it goes with the process however it ends, and the file stays. A lock that another
    run holds is a FleetError that names that run as its reason; one that cannot be taken otherwise is that
    OSError."""
    path = home / LOCK
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise FleetError(f"another dev-fleet review is making a change (it holds {path}): run this one again "
                             "when that one has ended") from None
        yield
    finally:
        os.close(fd)


def _change(cfg: Config, stand_in: Path, base: str) -> tuple[str, str, str]:
    """Steps 3 to 7 in the repository `stand_in`, the stand-in itself or one being made aside: its alternates, the
    approved commit `base` read in it, and the commit of the change, which REF then names. The commit's parent, its
    id and the line it added."""
    _borrow(cfg, stand_in)
    if _run(stand_in, "cat-file", "-e", f"{base}^{{commit}}").returncode:
        raise FleetError(f"the approved commit {base} is not in the conductor's repository, {cfg.conductor_dir}: "
                         "approve one that is, at the terminal with agent-inbox --env dev approve-router <commit>")
    parent = _parent(stand_in, base)
    n = _number(stand_in, parent)
    line = LINE.format(n=n)
    return parent, _commit(stand_in, parent, line, SUBJECT.format(n=n)), line


def _borrow(cfg: Config, stand_in: Path) -> None:
    """Write the stand-in's `objects/info/alternates`, whole: one line, the absolute path of the conductor's object
    directory, which `git rev-parse --git-path objects` names in the conductor's repository, resolved against it. That
    is the one command run there, and it writes nothing; a conductor's repository that cannot be read is a
    FleetError."""
    try:
        named = git_text(cfg.conductor_dir, "rev-parse", "--git-path", "objects").rstrip("\n")
    except GitFailed as error:
        raise FleetError(f"the conductor's repository, {cfg.conductor_dir}, cannot be read: {error}") from None
    info = stand_in / "objects" / "info"
    info.mkdir(parents=True, exist_ok=True)
    replace_file(info / "alternates", f"{(cfg.conductor_dir / named).resolve()}\n".encode("utf-8"), 0o600)


def _parent(stand_in: Path, base: str) -> str:
    """The commit a change stands on: the stand-in's REF where it names a commit that `base`, the approved commit, is
    an ancestor of, or is; else `base`."""
    tip = _run(stand_in, "rev-parse", "--verify", "--quiet", "--end-of-options", f"{REF}^{{commit}}")
    if tip.returncode:
        return base
    commit = tip.stdout.decode("utf-8", "replace").strip()
    within = _run(stand_in, "merge-base", "--is-ancestor", base, commit)
    if within.returncode not in (0, 1):  # 1 says no; anything else is a fault
        raise FleetError(_failed(stand_in, "merge-base", within))
    return base if within.returncode else commit


def _number(stand_in: Path, parent: str) -> int:
    """The number of a change on `parent`: one more than the number in the parent's subject where that subject is
    SUBJECT's form, else 1."""
    subject = _git(stand_in, "log", "-1", "--format=%s", parent).decode("utf-8", "replace").rstrip("\n")
    numbered = _NUMBERED.fullmatch(subject)
    return int(numbered.group(1)) + 1 if numbered else 1


def _commit(stand_in: Path, parent: str, line: str, subject: str) -> str:
    """Make the commit of a change on `parent` and have REF name it; its id. The new FILE is the parent's, with a line
    break added where it ends with none, then `line` and a line break, in the parent's mode; the tree is the parent's
    with that one blob changed, built in an index file of the stand-in's own, INDEX, which is removed before and
    after; and the commit has that tree, that one parent, `subject` as its whole message, and WHO as its author and
    its committer, at the time now."""
    listed = _git(stand_in, "ls-tree", parent, "--", FILE).decode("utf-8", "replace").partition("\t")[0].split()
    if len(listed) != 3 or listed[1] != "blob":
        raise FleetError(f"{parent} holds no {FILE} for a change to add its line to")
    mode = listed[0]
    was = _git(stand_in, "cat-file", "blob", listed[2])
    new = was + (b"" if was.endswith(b"\n") else b"\n") + line.encode("utf-8") + b"\n"
    blob = _git(stand_in, "hash-object", "-w", "--stdin", stdin=new).decode("ascii").strip()
    index = stand_in / INDEX
    own = {"GIT_INDEX_FILE": str(index)}
    index.unlink(missing_ok=True)
    try:
        _git(stand_in, "read-tree", parent, env=own)
        _git(stand_in, "update-index", "--cacheinfo", f"{mode},{blob},{FILE}", env=own)
        tree = _git(stand_in, "write-tree", env=own).decode("ascii").strip()
    finally:
        index.unlink(missing_ok=True)
    name, email = WHO
    when = f"{int(time.time())} +0000"
    who = {"GIT_AUTHOR_NAME": name, "GIT_AUTHOR_EMAIL": email, "GIT_AUTHOR_DATE": when,
           "GIT_COMMITTER_NAME": name, "GIT_COMMITTER_EMAIL": email, "GIT_COMMITTER_DATE": when}
    head = _git(stand_in, "commit-tree", tree, "-p", parent, "-m", subject, env=who).decode("ascii").strip()
    _git(stand_in, "update-ref", REF, head)
    return head


def _run(stand_in: Path, *args: str, stdin: bytes = b"",
         env: dict[str, str] | None = None) -> subprocess.CompletedProcess:
    """`git --git-dir=<stand_in> <args>`, run from the directory that holds the stand-in, `stdin` on its standard
    input and its output captured as bytes, for at most GIT_TIMEOUT_S. Git's own environment variables are left out, as
    `gitrepo.run_git` leaves them out, but for those of `env`, and its global and system configuration are read from
    nowhere, so that the stand-in alone is named and nothing of John's configuration plays a part. One that cannot be
    started, or runs past its time, is a FleetError."""
    environ = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    environ |= {"GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1", **(env or {})}
    try:
        return subprocess.run(["git", f"--git-dir={stand_in}", *args], input=stdin, capture_output=True, env=environ,
                              cwd=stand_in.parent, timeout=GIT_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise FleetError(f"git {args[0]} could not be run on {stand_in}: {type(error).__name__}") from None


def _git(stand_in: Path, *args: str, stdin: bytes = b"", env: dict[str, str] | None = None) -> bytes:
    """The output of a git command on the stand-in that must succeed (`_run`); a FleetError with git's last line when
    it does not."""
    done = _run(stand_in, *args, stdin=stdin, env=env)
    if done.returncode:
        raise FleetError(_failed(stand_in, args[0], done))
    return done.stdout


def _failed(stand_in: Path, sub: str, done: subprocess.CompletedProcess) -> str:
    """What a FleetError says of a git command that failed on the stand-in: its exit, and the last line that git wrote
    on its stderr."""
    last = [line for line in done.stderr.decode("utf-8", "replace").splitlines() if line.strip()][-1:]
    return f"git {sub} failed on {stand_in} (exit {done.returncode})" + "".join(f": {line.strip()}" for line in last)
