"""C0.5's identifiers, each compiled once and used with `fullmatch`.

The patterns carry no anchors: `fullmatch` is what makes each one exact. They are written once, here;
the logging rule takes them from this module and keeps no copy. The functions at the end make the identifiers
that the gateway itself invents, and `PIPE_CHECKS` names the notices it raises.
"""
import base64
import re
import secrets
import uuid

# The pieces more than one line of C0.5 builds on.
_SESSION = r"[0-9a-f]{1,32}-[0-9]{1,12}"
_STEWARD = r"[a-z0-9][a-z0-9-]{0,40}-steward"
_QID = r"[a-z0-9][a-z0-9-]{0,40}-[1-9][0-9]{0,5}"
_UUID4 = r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
_DEVICE = r"[0-9a-f]{12}"

ITEM_ID = re.compile("|".join((
    r"qna:[0-9a-f]{12}",
    rf"chat:{_SESSION}",
    rf"stq:{_STEWARD}:{_QID}",
    r"page:[0-9a-f]{32}",
    rf"ask:{_UUID4}",
    rf"menu:{_SESSION}",
    r"pipe:[a-z][a-z0-9-]{0,47}:[1-9][0-9]{0,8}",
)))
SESSION_ID = re.compile(_SESSION)  # agent-deck's id, e.g. 48d63b54-1793914207
STEWARD = re.compile(_STEWARD)  # the conductor's name, e.g. nix-steward
# agent-mail's channel without its +, e.g. nix-config: at most 64 characters, no two hyphens together, never ending in -
CHANNEL = re.compile(r"[a-z0-9](?:[a-z0-9.]|-(?!-)){0,63}(?<!-)")
QID = re.compile(_QID)  # a steward's question, e.g. nix-4
UUID4 = re.compile(_UUID4)  # lowercase, version 4: answer, message, resend, hold and request ids
DEVICE_ID = re.compile(_DEVICE)
KEY_ID = re.compile(rf"{_DEVICE}\.(?:sig|roster)|pair:[A-Za-z0-9_-]{{87}}")
NONCE = re.compile(r"[A-Za-z0-9_-]{22}")  # 128 random bits, base64url without padding
TAG = re.compile(r"[0-9a-f]{16}")  # a notification group may also be the literal "health"
DECISION = re.compile(r"D-[1-9][0-9]{0,5}")
COMMIT = re.compile(r"[0-9a-f]{40}")
OPTION_KEY = re.compile(r"[1-9][0-9]?|[A-Z]")  # a router card's number, or a steward's letter

# A tmux session's name as the gateway names one to tmux (C8.15): what agent-deck makes, `agentdeck_<title>_<id>`,
# and nothing that tmux, ssh or a shell could read as anything but a name. It never begins with a dash or a dot.
TMUX_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.+@-]{0,127}")
# The name of a tmux server's socket as the gateway names one to tmux, after `-L` (C8.15, CC-182): what agent-deck
# lists as a row's `tmux_socket_name` for a session that is not on the default server, `agent-deck-gui` for one
# started from its window. A file's name in tmux's own directory and nothing else: letters, digits, `_`, `-` and
# `.`, no slash, and never a dash or a dot first.
TMUX_SOCKET = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}")
# The thirteen lines of C0.5, in its order.
PATTERNS = (ITEM_ID, SESSION_ID, STEWARD, CHANNEL, QID, UUID4, DEVICE_ID, KEY_ID, NONCE, TAG, DECISION, COMMIT,
            OPTION_KEY)

# The `<check>` of a `pipe:<check>:<episode>` notice (C0.5), in its order; `<host>` stands for the unreachable host's
# name. `push-down` is web push's outage (C7.10), and `pi-unread-<host>` that of the reader of Pi's session files on
# a remote (C8.13).
PIPE_CHECKS = ("scanner-silent", "host-<host>", "router-drift", "router-changed", "refresh-failed", "build-unapproved",
               "reconcile", "answer-unsigned", "not-applied", "breaker", "roster-unseen", "ha-down", "ha-limit",
               "ha-refused", "ha-unsent", "push-down", "pi-unread-<host>", "not-delivered")


def new_uuid() -> str:
    """A lowercase version 4 UUID: an answer, message, resend, hold or request id."""
    return str(uuid.uuid4())


def new_device_id() -> str:
    """A device id: 12 random lowercase hex characters."""
    return secrets.token_hex(6)


def new_token() -> str:
    """A nonce or pairing code: 128 random bits as 22 base64url characters, unpadded."""
    return base64.urlsafe_b64encode(secrets.token_bytes(16)).rstrip(b"=").decode("ascii")
