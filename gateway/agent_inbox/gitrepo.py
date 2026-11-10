"""A local git repository, read through its objects (contracts C3.2, C3.5): the git that the router copy (`routercopy`),
the app's builds (`builds`) and the gateway's own commit (`health`) run; the review of the commits since an approved one
that change given paths, with their diff; and the checks an approval of a commit meets before anything is written.

Git runs without its own environment variables, so that `-C` alone names the repository, even under a hook that set
GIT_DIR, and for at most GIT_TIMEOUT_S each time; it reads only local objects. A review's subjects and diff are the
sanitizer's output, since sessions write them (C0.4)."""
import os
import subprocess
from pathlib import Path

from agent_inbox import ids
from agent_inbox.clock import ts
from agent_inbox.sanitize import sanitize
from agent_inbox.vocab import GatewayError

DIFF_CAP = 256 * 1024  # C3.2: a diff, in bytes of UTF-8
GIT_TIMEOUT_S = 10  # each git command, all of which read only local objects


class GitFailed(Exception):
    """A git command on a repository that could not be started, ran past GIT_TIMEOUT_S, or failed where nothing but a
    fault explains it."""


def run_git(repo: Path, *args: str) -> subprocess.CompletedProcess:
    """`git -C <repo> <args>`, its output captured as bytes. Git's own environment variables are left out, so that
    `-C` alone names the repository, even under a hook that set GIT_DIR. One that cannot be started, or runs past
    GIT_TIMEOUT_S, is GitFailed."""
    env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    try:
        return subprocess.run(["git", "-C", str(repo), *args], stdin=subprocess.DEVNULL, capture_output=True,
                              env=env, timeout=GIT_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise GitFailed(f"git {args[0]}: {type(error).__name__}") from error


def git_text(repo: Path, *args: str) -> str:
    """The output of a git command that must succeed, as text; GitFailed when it does not."""
    done = run_git(repo, *args)
    if done.returncode != 0:
        raise GitFailed(f"git {args[0]} exited {done.returncode}")
    return done.stdout.decode("utf-8", "replace")


def resolve_commit(repo: Path, rev: str) -> str | None:
    """The full id of the commit that `rev` names in `repo` (HEAD, a branch, an abbreviated id), or None when it names
    none."""
    done = run_git(repo, "rev-parse", "--verify", "--quiet", "--end-of-options", f"{rev}^{{commit}}")
    commit = done.stdout.decode("utf-8", "replace").strip()
    return commit if done.returncode == 0 and ids.COMMIT.fullmatch(commit) else None


def head(repo: Path) -> str:
    """The commit at `repo`'s HEAD; GitFailed when it names none."""
    commit = resolve_commit(repo, "HEAD")
    if commit is None:
        raise GitFailed("HEAD names no commit")
    return commit


def commits(repo: Path, since: str, upto: str, pathspecs: tuple[str, ...]) -> list[dict]:
    """C3.2's `commits`: those reachable from `upto` and not from `since` that change any of `pathspecs`, newest
    first, each with its subject and `at`, C0.3's form of git's committer time, read in Unix seconds (the
    coordinator's ruling s1120-7)."""
    text = git_text(repo, "log", "--no-show-signature", "--format=%H%x09%ct%x09%s", f"{since}..{upto}", "--",
                    *pathspecs)
    found = []
    for line in text.split("\n"):  # never splitlines(): a subject may hold U+2028 and its kin
        if line:
            commit, seconds, subject = line.split("\t", 2)
            found.append({"commit": commit, "subject": sanitize(subject), "at": ts(float(seconds))})
    return found


def diff(repo: Path, since: str, upto: str, pathspecs: tuple[str, ...]) -> tuple[str, bool]:
    """The unified diff of `pathspecs` from `since` to `upto`, with no colour, external diff or text conversion,
    sanitized whole and then cut to DIFF_CAP bytes at a character's boundary; and whether it was cut."""
    text = sanitize(git_text(repo, "diff", "--no-color", "--no-ext-diff", "--no-textconv", since, upto, "--",
                             *pathspecs))
    data = text.encode("utf-8")
    if len(data) <= DIFF_CAP:
        return text, False
    return data[:DIFF_CAP].decode("utf-8", "ignore"), True


def check_approval(repo: Path, pathspecs: tuple[str, ...], commit: str, by: str, approved: str | None, *,
                   listed_only: bool) -> None:
    """The checks an approval of `commit` in `repo` meets first, the router copy's (`routercopy.approve`) and a
    build's (`builds.approve_build`) alike. `by` is `terminal` or `device:<id>`, and any other is a ValueError; a
    commit not of C0.5's form is `unknown_commit`; and with `listed_only`, as for the phone (C3.5), so is a commit
    that is neither `repo`'s HEAD nor one of the commits since `approved`, the approved commit, that change
    `pathspecs` (`commits`), and so is any commit before the first approval (`approved` None), which is the
    terminal's, since the phone has been shown nothing to approve then (§16.0)."""
    if by != "terminal" and not (by.startswith("device:") and ids.DEVICE_ID.fullmatch(by.removeprefix("device:"))):
        raise ValueError(f"an approval is by the terminal or by device:<id>, not {by!r}")
    if not ids.COMMIT.fullmatch(commit):
        raise GatewayError("unknown_commit")
    if listed_only:
        if approved is None:
            raise GatewayError("unknown_commit")
        tip = head(repo)
        if commit != tip and commit not in {entry["commit"] for entry in commits(repo, approved, tip, pathspecs)}:
            raise GatewayError("unknown_commit")
