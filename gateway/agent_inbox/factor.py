"""Hera's factor (design 13.3, CC-31): what pairing asks John for before it enrols a device, and again before it
confirms the comparison code. It has to be something that no process of his can supply on its own, so it takes a
person at hera: Touch ID or an Apple Watch, through LocalAuthentication, or a touch on a YubiKey. The development
gateway asks for nothing (C4.6).

`confirm` never raises. It is True only when John acted, and False when he refused and when the asking failed: a
program that is missing or cannot run, or that does not answer in time."""
import re
import secrets
import subprocess
from pathlib import Path
from typing import Protocol

from agent_inbox.config import Config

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
    John approves. `reason` is the text of the prompt on hera's screen."""

    name = "localauth"

    def __init__(self, helper: Path, run=subprocess.run) -> None:
        self.helper = helper
        self._run = run

    def confirm(self, reason: str) -> bool:
        try:
            done = self._run([str(self.helper), reason], timeout=LOCALAUTH_TIMEOUT_S)
        except _NO_ANSWER:
            return False
        return done.returncode == 0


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
    """No factor: it confirms whatever it is asked. Only the development gateway has it."""

    name = "none"

    def confirm(self, reason: str) -> bool:
        return True


def factor_for(cfg: Config) -> HeraFactor:
    """The factor `cfg.factor` names. A name this does not know is an error, never `NoFactor`, and so is `none` on
    any gateway but the development one (`load_config` already refuses it in production)."""
    if cfg.factor == "localauth":
        return LocalAuthFactor(cfg.bin_dir / HELPER)
    if cfg.factor == "yubikey":
        return YubiKeyFactor()
    if cfg.factor == "none" and cfg.env == "dev":
        return NoFactor()
    raise ValueError(f"no factor {cfg.factor!r} for the {cfg.env} gateway")
