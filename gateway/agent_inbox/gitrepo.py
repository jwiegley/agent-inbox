"""A local git repository, read through its objects (contracts C3.2, C3.5): the git that the router copy (`routercopy`),
the app's builds (`builds`) and the gateway's own commit (`health`) run; the review of the commits since an approved one
that change given paths, with their diff; and the checks an approval of a commit meets before anything is written.

Git runs without its own environment variables, so that `-C` alone names the repository, even under a hook that set
GIT_DIR, and for at most GIT_TIMEOUT_S each time; it reads only local objects. A review's subjects and diff are the
sanitizer's output, since sessions write them (C0.4), and the review fails closed (the whole-branch review's finding on
gitrepo.py:79, with M36, ruled by the coordinator): a diff says whether sanitizing altered it, and the phone approves
only the head of a review whose diffs it was shown whole and unaltered (`check_approval`)."""
import os
import subprocess
from dataclasses import dataclass
from pathlib import Path

from agent_inbox import ids
from agent_inbox.clock import ts
from agent_inbox.sanitize import sanitize, sanitize_visibly
from agent_inbox.vocab import GatewayError

DIFF_CAP = 256 * 1024  # C3.2: a diff, in bytes of UTF-8
DIFF_READ_MOST = 4 * DIFF_CAP  # the most of git's diff that is sanitized, in bytes: one longer is cut first, altered
GIT_TIMEOUT_S = 10  # each git command, all of which read only local objects


@dataclass(frozen=True)
class Diff:
    """A review's diff of some paths (C3.2), as `diff` serves it."""
    text: str  # the sanitizer's output, each code point that it removes shown in its place (`sanitize_visibly`)
    truncated: bool  # cut, at DIFF_CAP bytes after sanitizing or at DIFF_READ_MOST before
    altered: bool  # sanitizing masked a span or removed a code point, or git's diff was cut before it or was no UTF-8


class GitFailed(Exception):
    """A git command on a repository that could not be started, ran past GIT_TIMEOUT_S, or failed where nothing but a
    fault explains it."""


def run_git(repo: Path, *args: str) -> subprocess.CompletedProcess:
    """`git -C <repo> <args>`, its output captured as bytes. Git's own environment variables are left out, so that
    `-C` alone names the repository, even under a hook that set GIT_DIR. One that cannot be started, or runs past
    GIT_TIMEOUT_S, is GitFailed."""
    return _git(("-C", str(repo)), args)


def _git(where: tuple[str, ...], args: tuple[str, ...]) -> subprocess.CompletedProcess:
    """`git <where> <args>`, as `run_git` runs it: `where` names the repository, by `-C` or by `--git-dir`."""
    env = {name: value for name, value in os.environ.items() if not name.startswith("GIT_")}
    try:
        return subprocess.run(["git", *where, *args], stdin=subprocess.DEVNULL, capture_output=True,
                              env=env, timeout=GIT_TIMEOUT_S)
    except (OSError, subprocess.SubprocessError) as error:
        raise GitFailed(f"git {args[0]}: {type(error).__name__}") from error


def stands(git_dir: Path) -> bool:
    """Whether `git_dir` is itself a repository, a bare one's top level, whose HEAD names a commit. Git is given the
    directory by `--git-dir`, so that it looks for no repository above it: under `-C`, in a directory that is no
    repository, it would read whichever one encloses the directory. A path that is no directory, a directory that
    is no repository and a repository whose HEAD names no commit yet are all not one; a git that cannot be started,
    or runs past GIT_TIMEOUT_S, is GitFailed, since then nothing is known of it."""
    if not git_dir.is_dir():
        return False
    done = _git((f"--git-dir={git_dir}",), ("rev-parse", "--verify", "--quiet", "--end-of-options", "HEAD^{commit}"))
    return done.returncode == 0 and ids.COMMIT.fullmatch(done.stdout.decode("utf-8", "replace").strip()) is not None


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


def empty_tree(repo: Path) -> str:
    """The id of the tree that holds nothing, as `repo`'s hash names it: git knows it without holding it, and a diff
    from it shows each file whole, as added. Nothing is written (`hash-object` without `-w`, of an empty stdin)."""
    return git_text(repo, "hash-object", "-t", "tree", "--stdin").strip()


def diff(repo: Path, since: str | None, upto: str, pathspecs: tuple[str, ...]) -> Diff:
    """The unified diff of `pathspecs` from `since` to `upto`, with no colour, external diff or text conversion, as a
    review serves it (C3.2), and with `since` None their diff from the empty tree (`empty_tree`), each file of them
    that `upto` holds whole, as one added: at most DIFF_READ_MOST bytes of git's diff, sanitized whole, each code
    point that the sanitizer removes shown in its place as ⟨U+XXXX⟩ (`sanitize.sanitize_visibly`), then cut to
    DIFF_CAP bytes at a character's boundary; whether it was cut; and whether it is altered: whether sanitizing
    changed anything but its line endings, masking a span or removing a code point, or git's diff ran past
    DIFF_READ_MOST, which is cut before it is sanitized and so never read whole, or was no UTF-8, whose bytes the
    text cannot show. An altered review is approved only at the terminal (`check_approval`): a mask can hide code
    between two lines that read as a key's markers, or after a key word, and a removed code point makes a change of
    nothing but it two identical lines."""
    done = run_git(repo, "diff", "--no-color", "--no-ext-diff", "--no-textconv",
                   empty_tree(repo) if since is None else since, upto, "--", *pathspecs)
    if done.returncode != 0:
        raise GitFailed(f"git diff exited {done.returncode}")
    data = done.stdout
    whole = len(data) <= DIFF_READ_MOST
    raw = data[:DIFF_READ_MOST].decode("utf-8", "replace")
    clean = sanitize(raw)
    changed = clean != raw.replace("\r\n", "\n").replace("\r", "\n")
    altered = changed or not whole or not _utf8(data)
    text = sanitize_visibly(raw) if changed else clean
    encoded = text.encode("utf-8")
    if whole and len(encoded) <= DIFF_CAP:
        return Diff(text, False, altered)
    return Diff(encoded[:DIFF_CAP].decode("utf-8", "ignore"), True, altered)


def _utf8(data: bytes) -> bool:
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def check_approval(repo: Path, pathspecs: tuple[str, ...], commit: str, by: str, approved: str | None, *,
                   listed_only: bool, whole: tuple[str, ...] = ()) -> None:
    """The checks an approval of `commit` in `repo` meets first, the router copy's (`routercopy.approve`) and a
    build's (`builds.approve_build`) alike. `by` is `terminal` or `device:<id>`, and any other is a ValueError; a
    commit not of C0.5's form is `unknown_commit`. With `listed_only`, as for the phone (C3.5), which approves only
    what a review showed it: any commit before the first approval (`approved` None), which is the terminal's, since
    the phone has been shown nothing to approve then (§16.0), and a commit that is neither `repo`'s HEAD nor one of
    the commits since `approved`, the approved commit, reachable from HEAD and not from it (`_since`), are
    `unknown_commit`; any other commit that is not HEAD, `review_stale`, whether or not it changes `pathspecs`, since
    a review shows the diff to HEAD alone and its head may change none of them, so that a head that a later commit
    superseded makes the app read the review again (the residual round's ruling on M36); and HEAD while the diff of
    any one of `pathspecs` from `approved`, each as the review serves it (`diff`), is altered, `review_altered`,
    since what the sanitizer hid or removed was never shown (the whole-branch review's finding on gitrepo.py:79, with
    M36). Each of `whole`, the paths that the review shows whole since what was approved holds none of them (the
    router copy's files that its record lacks, ruling Z3), is judged by its diff from the empty tree instead, as the
    review serves that one. The terminal, without `listed_only`, may approve any commit of C0.5's form."""
    if by != "terminal" and not (by.startswith("device:") and ids.DEVICE_ID.fullmatch(by.removeprefix("device:"))):
        raise ValueError(f"an approval is by the terminal or by device:<id>, not {by!r}")
    if not ids.COMMIT.fullmatch(commit):
        raise GatewayError("unknown_commit")
    if listed_only:
        if approved is None:
            raise GatewayError("unknown_commit")
        tip = head(repo)
        if commit != tip:
            raise GatewayError("review_stale" if commit in _since(repo, approved, tip) else "unknown_commit")
        if any(diff(repo, None if path in whole else approved, commit, (path,)).altered for path in pathspecs):
            raise GatewayError("review_altered")


def _since(repo: Path, since: str, upto: str) -> set[str]:
    """The commits reachable from `upto` and not from `since`, whatever paths they change; GitFailed when either
    names no commit `repo` holds."""
    return set(git_text(repo, "rev-list", f"{since}..{upto}").split())
