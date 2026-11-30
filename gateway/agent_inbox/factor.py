"""Hera's factor (design 13.3, CC-31): what pairing asks John for before it enrols a device, and again before it
confirms the comparison code. It takes a person at hera: Touch ID or an Apple Watch, through LocalAuthentication,
or a touch on a YubiKey. The development gateway asks for nothing (C4.6).

What the gateway checks is a program's answer: the helper's exit status, or `ykman`'s output. So the factor proves
John's presence to an honest hera, and a process of John's that is hostile can defeat it, as it can the gateway's
TLS key, its store and the router copy (design 13.12 and 14.4; the coordinator's ruling on Task 9). Within that
limit, the helper runs only while its SHA-256 is the one `agent-inbox factor install` recorded in gateway.toml, so a
helper replaced by a program that does not know of the record is refused.

`confirm` never raises. It is True only when John acted, and False when he refused and when the asking failed: a
program that is missing, is not the one installed, cannot run, or does not answer in time."""
import re
import secrets
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Protocol

from agent_inbox.canonical import sha256_hex
from agent_inbox.config import HELPER_SHA256_KEY, Config, replace_file
from agent_inbox.logrule import log_event

LOCALAUTH_TIMEOUT_S = 120  # John has this long to reach hera and approve
YUBIKEY_TIMEOUT_S = 60  # and this long to touch the key
HELPER = "hera-factor"  # the LocalAuthentication helper, in the state directory's bin/
# What stops a program from answering: it is missing or cannot run (OSError), it outlives its time (SubprocessError),
# or it is handed text that cannot be passed on or read back (ValueError).
_NO_ANSWER = (OSError, subprocess.SubprocessError, ValueError)
_RESPONSE = re.compile(r"[0-9a-fA-F]{40}")  # an HMAC-SHA1 answer: 20 bytes, as hex


class HeraFactor(Protocol):
    """What John is asked for. `name` is the `factor` in `gateway.toml` that selects it."""

    name: str

    def confirm(self, reason: str) -> bool:
        """Ask John to act, saying why, and block until he does. True only when he has."""
        ...


class LocalAuthFactor:
    """Touch ID or Apple Watch approval, by the helper built from `factor/hera_factor.swift`, which exits 0 only when
    John approves. `reason` is the text of the prompt on hera's screen. `sha256` is the helper's SHA-256 as
    `agent-inbox factor install` recorded it, or None while none is recorded. Before each run the helper's bytes
    must hash to it; a helper that does not, or that cannot be read, is refused unrun, with `factor_helper_mismatch`
    logged, a line on stderr for the terminal that asked, and `on_mismatch`, when given, told what was found: the
    helper's SHA-256, or None when it cannot be read. `agent-inbox pair` records that in the audit (the coordinator's
    ruling on Task 10d); `on_mismatch` must not raise, so that `confirm` never does."""

    name = "localauth"

    def __init__(self, helper: Path, sha256: str | None = None, run=subprocess.run,
                 on_mismatch: Callable[[str | None], None] | None = None) -> None:
        self.helper = helper
        self.sha256 = sha256
        self._run = run
        self.on_mismatch = on_mismatch

    def confirm(self, reason: str) -> bool:
        found = self._found()
        if self.sha256 is None or found != self.sha256:
            log_event("factor_helper_mismatch")
            print(f"{self.helper} does not match {HELPER_SHA256_KEY} in gateway.toml: install it with "
                  "agent-inbox factor install", file=sys.stderr)
            if self.on_mismatch is not None:
                self.on_mismatch(found)
            return False
        try:
            done = self._run([str(self.helper), reason], timeout=LOCALAUTH_TIMEOUT_S)
        except _NO_ANSWER:
            return False
        return done.returncode == 0

    def _found(self) -> str | None:
        """The SHA-256 of the helper's bytes, or None when they cannot be read."""
        try:
            return sha256_hex(self.helper.read_bytes())
        except OSError:  # missing, a directory, or unreadable
            return None


class YubiKeyFactor:
    """A touch on the YubiKey whose `slot` holds a challenge-response credential that waits for a touch (the README
    programs it). The gateway holds no secret, so it cannot check the key's answer: the touch is the factor, and
    `ykman` succeeds, with an answer of 20 bytes in hex, only once a finger has been on the key. `reason` is not shown,
    since the key blinks and `ykman` says so on stderr."""

    name = "yubikey"

    def __init__(self, slot: int = 2, ykman: str = "ykman", run=subprocess.run) -> None:
        self.slot = slot
        self.ykman = ykman
        self._run = run

    def confirm(self, reason: str) -> bool:
        argv = [self.ykman, "otp", "calculate", str(self.slot), secrets.token_hex(16)]
        try:
            done = self._run(argv, stdout=subprocess.PIPE, text=True, timeout=YUBIKEY_TIMEOUT_S)
        except _NO_ANSWER:
            return False
        return done.returncode == 0 and _RESPONSE.fullmatch(done.stdout.strip()) is not None


class NoFactor:
    """No factor: it confirms whatever it is asked. The development gateway always has it; production has it only
    where gateway.toml says `factor = "none"` (John's J80 and J81): a pairing then rests on the command run at hera
    and on the terminal's confirmation of the comparison code alone."""

    name = "none"

    def confirm(self, reason: str) -> bool:
        return True


def install_helper(data: bytes, bin_dir: Path) -> tuple[Path, str]:
    """Write `data`, a helper built from `factor/hera_factor.swift`, to `bin_dir/hera-factor`, mode 0700, in place
    of any helper there; `bin_dir` is made, or set, mode 0700. Returns the helper's path and its SHA-256, which
    `agent-inbox factor install` then records."""
    bin_dir.mkdir(mode=0o700, exist_ok=True)
    bin_dir.chmod(0o700)
    helper = bin_dir / HELPER
    replace_file(helper, data, 0o700)
    return helper, sha256_hex(data)


def factor_for(cfg: Config, on_mismatch: Callable[[str | None], None] | None = None) -> HeraFactor:
    """The factor `cfg.factor` names. A name this does not know is an error, never `NoFactor`: `NoFactor` is for
    `none` alone, which development always has and production has only when gateway.toml names it. `localauth`
    checks its helper against `cfg.factor_helper_sha256`, and tells `on_mismatch` of a helper it refuses for that."""
    if cfg.factor == "localauth":
        return LocalAuthFactor(cfg.bin_dir / HELPER, cfg.factor_helper_sha256, on_mismatch=on_mismatch)
    if cfg.factor == "yubikey":
        return YubiKeyFactor()
    if cfg.factor == "none":
        return NoFactor()
    raise ValueError(f"no factor {cfg.factor!r} for the {cfg.env} gateway")
