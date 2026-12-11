"""Which build of a program a real-program case runs (CC-171 and its follow-ups): the one that the running system
installs, asked of the system and never taken from the store by name. The store holds many builds of one version
of a package, nix-config's patches change what a build does, and a case that took the first by name ran a build
that no session ran. Held by `tests/test_live_builds.py`.

And the agent directory that such a case gives its Pi (`pi_agent_dir`; for Pi 1.9.1, 2026-12-11), held by
`tests/test_pi_agent_dir.py`."""
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

SYSTEM = "/run/current-system"
# What a case's Pi finds in its settings before it first starts. Pi 1.9.1 plays a full-screen intro at its first
# interactive start in an agent directory whose settings do not say this: it does not end by itself, it swallows
# the keys typed into it, and Enter leaves the session at a sign-in selector, so a case's first prompt was lost.
PI_SETTINGS = {"radiusIntroShown": True}


def pi_agent_dir(path: str | Path) -> str:
    """`path` as the agent directory of a case's own Pi, the value of its PI_CODING_AGENT_DIR: made if it is not
    there, and its `settings.json` holding PI_SETTINGS over whatever it held, so that the Pi starts at its
    composer in every version. The one place that a case or a recorder takes such a directory from."""
    made = Path(path)
    made.mkdir(parents=True, exist_ok=True)
    file = made / "settings.json"
    held = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    file.write_text(json.dumps({**held, **PI_SETTINGS}, indent=2) + "\n", encoding="utf-8")
    return str(made)


def installed(requisites: str, package: str, named: str) -> str | None:
    """The build of `package` that the running system installs: of `requisites`, the store paths of the system's
    closure a line each (`nix-store -q --requisites /run/current-system`), the one whose name is the package's
    with a version after it, whatever the version. None where the closure holds none. Where it holds several this
    fails, and guesses none: a case is held to what one build does, and the builds of a version do not do alike.
    `named` is the variable that names another build's file, which the failure says."""
    build = re.compile(r"/nix/store/[0-9a-z]{32}-" + re.escape(package) + r"-[0-9][0-9.]*")
    found = sorted({line for line in requisites.splitlines() if build.fullmatch(line)})
    assert len(found) <= 1, f"{SYSTEM} holds {len(found)} builds of {package}; name one with {named}"
    return found[0] if found else None


def live_build(package: str, inside: str, named: str) -> str | None:
    """The file that a real-program case runs: the one that the variable `named` names, for a run against a build
    that is not installed; else the file `inside` of the running system's own build of `package` (`installed`).
    None where there is no store to ask or the system installs none; a closure that cannot be listed, and one
    with several builds, fail."""
    file = os.environ.get(named)
    if file or shutil.which("nix-store") is None:
        return file or None
    listed = subprocess.run(["nix-store", "-q", "--requisites", SYSTEM], capture_output=True, text=True, timeout=120)
    assert listed.returncode == 0, f"the closure of {SYSTEM} could not be listed: {listed.stderr[:200]}"
    build = installed(listed.stdout, package, named)
    return None if build is None else f"{build}/{inside}"


def version_of(file: str, package: str) -> str | None:
    """The version of the build of `package` that holds `file`, by the build's own name; None for a file of no
    such build, as one that a variable named may be. For the head of a transcript that a case writes."""
    found = re.search(r"/nix/store/[0-9a-z]{32}-" + re.escape(package) + r"-([0-9][0-9.]*)/", file)
    return None if found is None else found[1]
