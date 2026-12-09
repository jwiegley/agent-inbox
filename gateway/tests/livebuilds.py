"""Which build of a program a real-program case runs (CC-171 and its follow-ups): the one that the running system
installs, asked of the system and never taken from the store by name. The store holds many builds of one version
of a package, nix-config's patches change what a build does, and a case that took the first by name ran a build
that no session ran. Held by `tests/test_live_builds.py`."""
import os
import re
import shutil
import subprocess

SYSTEM = "/run/current-system"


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
