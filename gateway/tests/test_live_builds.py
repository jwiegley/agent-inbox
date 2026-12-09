"""Which build a real-program case runs (CC-171 and its follow-ups): the one that the running system installs.

Six cases of this suite drive a real program that Nix builds, pi-goal-x, pi-ask-user, pi-warden or Codex, and run
only where they are asked for (`-m hera` and a variable of each). Each took the first build of one version in the
store by name, where the store holds many builds of a version and nix-config's patches change what a build does:
the case of pi-goal-x's dialogs ran a build that no session ran, for two days. Each now asks the running system
(`tests.livebuilds`), and this file holds every one of them to that, with no real program and no store."""
import importlib
import shutil
import subprocess
import types

import pytest

from tests import livebuilds
from tests.livebuilds import SYSTEM, installed, live_build

# Each live case: its module, the function that finds its program, the variable that asks for it, the variable that
# names another build's file, the package, the file within a build, and the words of its skip for none found.
CASES = [
    ("tests.test_goal_live", "parts", "AGENT_INBOX_GOAL_LIVE", "AGENT_INBOX_GOAL_LIVE_EXT", "pi-goal-x",
     "share/pi-packages/pi-goal-x/extensions/goal.ts", "pi-ai's scripted provider or pi-goal-x's extension not found"),
    ("tests.test_goal_dialogs_live", "parts", "AGENT_INBOX_GOAL_LIVE", "AGENT_INBOX_GOAL_LIVE_EXT", "pi-goal-x",
     "share/pi-packages/pi-goal-x/extensions/goal.ts", "pi-ai's scripted provider or pi-goal-x's extension not found"),
    ("tests.test_held_live", "parts", "AGENT_INBOX_HELD_LIVE", "AGENT_INBOX_HELD_LIVE_EXT", "pi-ask-user",
     "share/pi-packages/pi-ask-user/index.ts", "pi-ai's scripted provider or pi-ask-user's extension not found"),
    ("tests.test_typed_ask_live", "parts", "AGENT_INBOX_ASK_LIVE", "AGENT_INBOX_ASK_LIVE_EXT", "pi-ask-user",
     "share/pi-packages/pi-ask-user/index.ts", "pi-ai's scripted provider or pi-ask-user's extension not found"),
    ("tests.test_warden_live", "parts", "AGENT_INBOX_WARDEN_LIVE", "AGENT_INBOX_WARDEN_LIVE_EXT", "pi-warden",
     "share/pi-packages/pi-warden/extensions/index.js", "pi-ai's scripted provider or pi-warden's extension not found"),
    ("tests.test_codex_live", "binary", "AGENT_INBOX_CODEX_LIVE", "AGENT_INBOX_CODEX_LIVE_BIN", "codex",
     "libexec/codex/bin/codex", "Codex's own executable or tmux not found"),
]


def path(digit: str, name: str) -> str:
    return f"/nix/store/{digit * 32}-{name}"


def test_the_one_build_of_a_package_in_the_systems_closure_is_taken_and_several_are_never_guessed_among():
    one, two = path("0", "pi-warden-2.6.1"), path("1", "pi-warden-2.6.0")
    others = "\n".join([path("2", "pi-warden-2.6.1.lock"), path("3", "pi-warden-entry"), path("4", "pi-warden-source"),
                        path("5", "pi-warden-2.6.1-doc") + "/x", path("6", "pi-hera-pi-warden.ts"),
                        "/nix/store/" + "7" * 31 + "-pi-warden-2.6.1", " " + path("8", "pi-warden-2.6.1"),
                        path("9", "codex-0.172.0-host-state"), path("a", "xpi-warden-2.6.1"), ""])
    assert installed(others, "pi-warden", "X_EXT") is None and installed("", "pi-warden", "X_EXT") is None
    assert installed(others + one + "\n", "pi-warden", "X_EXT") == one
    assert installed(f"{one}\n{one}\n", "pi-warden", "X_EXT") == one             # the same path twice is one build
    with pytest.raises(AssertionError) as failed:
        installed(f"{two}\n{others}{one}\n", "pi-warden", "X_EXT")              # the first by name would be a guess
    assert str(failed.value) == f"{SYSTEM} holds 2 builds of pi-warden; name one with X_EXT"
    assert installed(path("9", "codex-0.172.0-host-state") + "\n" + path("b", "codex-0.172.0"), "codex", "X") \
        == path("b", "codex-0.172.0")                                           # a package's own name, whole
    assert installed(path("c", "pi.goal-x-1.0"), "pi.goal-x", "X") is not None   # the name is no pattern
    assert installed(path("c", "piXgoal-x-1.0"), "pi.goal-x", "X") is None


@pytest.mark.parametrize("module, finder, flag, named, package, inside, none_found", CASES,
                         ids=[case[0].rsplit(".", 1)[1] for case in CASES])
def test_each_real_program_case_takes_the_systems_build_and_fails_where_there_are_several(
        module, finder, flag, named, package, inside, none_found, tmp_path, monkeypatch):
    live, base = importlib.import_module(module), tmp_path.resolve()
    pi = base / "pi/bin/pi"
    faux = base / "pi/lib/node_modules/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/dist" \
                  "/providers/faux.js"
    for made in (pi, faux):
        made.parent.mkdir(parents=True)
        made.write_text("")
    one, two = path("0", f"{package}-9.9.9"), path("1", f"{package}-9.9.8")
    listing, asked = {"out": f"{two}\n{one}\n", "code": 0}, []

    def run(argv, **how):
        asked.append(argv)
        return types.SimpleNamespace(returncode=listing["code"], stdout=listing["out"], stderr="no such path")

    def took():
        """What the finder came to: what it found, why it failed, or why it skipped. A skip is caught here, so
        that it is never this test's own."""
        try:
            return getattr(live, finder)()
        except AssertionError as failed:
            return f"failed: {failed}"
        except pytest.skip.Exception as skipped:
            return f"skipped: {skipped}"
    monkeypatch.setenv(flag, "1")
    monkeypatch.delenv(named, raising=False)
    monkeypatch.setattr(shutil, "which", lambda name: str(pi) if name == "pi" else f"/bin/{name}")
    monkeypatch.setattr(subprocess, "run", run)
    assert took() == f"failed: {SYSTEM} holds 2 builds of {package}; name one with {named}"   # whatever their versions
    assert asked == [["nix-store", "-q", "--requisites", SYSTEM]]
    listing["out"] = f"{one}\n"
    assert took() == f"skipped: {none_found}"                                 # the one build, which this store lacks
    listing["out"] = ""
    assert took() == f"skipped: {none_found}"                                 # a system with none: never the store's
    listing["code"] = 1
    assert took() == f"failed: the closure of {SYSTEM} could not be listed: no such path"
    other = base / "named" / inside
    other.parent.mkdir(parents=True)
    other.write_text("")
    monkeypatch.setenv(named, str(other))
    found = took()
    assert (found if isinstance(found, str) else found[-1]) == str(other) and len(asked) == 4  # the system: not asked
    if finder == "parts":
        assert found == (str(pi), str(faux), str(other))
    monkeypatch.delenv(named)
    monkeypatch.setattr(shutil, "which", lambda name: None if name == "nix-store" else str(pi))
    assert took() == f"skipped: {none_found}" and len(asked) == 4             # no store to ask: a skip, and no guess
    monkeypatch.setenv(flag, "0")
    assert took() == f"skipped: asked for with {flag}=1"


def test_a_named_file_is_taken_as_it_is_and_the_systems_build_gives_the_file_within_it(monkeypatch):
    one = path("0", "pi-ask-user-0.17.2")
    monkeypatch.setattr(shutil, "which", lambda name: f"/bin/{name}")
    listing = {"out": ""}
    monkeypatch.setattr(subprocess, "run", lambda argv, **how: types.SimpleNamespace(
        returncode=0, stdout=listing["out"], stderr=""))
    monkeypatch.delenv("X_EXT", raising=False)
    assert live_build("pi-ask-user", "share/x/index.ts", "X_EXT") is None     # a system that installs none
    listing["out"] = f"{one}\n"
    assert live_build("pi-ask-user", "share/x/index.ts", "X_EXT") == f"{one}/share/x/index.ts"
    monkeypatch.setenv("X_EXT", "/elsewhere/index.ts")
    assert live_build("pi-ask-user", "share/x/index.ts", "X_EXT") == "/elsewhere/index.ts"
    monkeypatch.setenv("X_EXT", "")                                           # an empty variable names nothing
    assert live_build("pi-ask-user", "share/x/index.ts", "X_EXT") == f"{one}/share/x/index.ts"
    assert livebuilds.version_of(f"{one}/share/x/index.ts", "pi-ask-user") == "0.17.2"
    assert livebuilds.version_of("/elsewhere/index.ts", "pi-ask-user") is None
    assert livebuilds.version_of(f"{one}/share/x/index.ts", "pi-ask") is None  # another package's build
    assert livebuilds.version_of(path("1", "codex-0.172.0-host-state") + "/bin/codex", "codex") is None
    assert livebuilds.version_of(path("2", "xpi-ask-user-0.17.2") + "/index.ts", "pi-ask-user") is None
    monkeypatch.setattr(shutil, "which", lambda name: None)                   # no store to ask, and nothing named
    assert live_build("pi-ask-user", "share/x/index.ts", "X_EXT") is None
