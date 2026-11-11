"""The fixture fleet's pane programs (Task 39): what each fixture session's tmux pane runs, as
`python3 -u panes.py menu|prose|steward`, and the screens they draw, which `fleet` takes for each session's transcript
and last response, so that a pane, its transcript and agent-deck's answers agree. As a script it uses the standard
library alone.

- `menu` draws MENU, a real Claude menu, the director's own fixture; it moves the selection on the arrow keys and on
  Enter prints `RECORDED <n>` in its place, as the director's tests drive one (director/test_discord_qna.py,
  `check_real_tmux_navigation`). It then stays, its pane as it is, so that R1 finds the pane it typed into while it
  checks the display.
- `prose` and `steward` draw a Claude session at an empty composer, below its last response: a prose question, or the
  steward's question line. Each line typed into the composer is shown above it once Enter submits it."""
import codecs
import os
import sys
import tty

# A real Claude menu pane, the director's own fixture: director/test_discord_qna.py:20-33, verbatim (its first line the
# transcript's text above the dialog, which the router must never post).
MENU = """Private transcript must not be posted
 ☐ Policy
│ Which policy should be used for this
│ evaluation?

❯ 1. Strict (Recommended)
     Reject skipped lanes.
  2. Permissive
     Report skipped lanes.
  3. Type something.
──────────────────────
  4. Chat about this
Enter to select · ↑/↓ to navigate · Esc to cancel
"""
MENU_PREAMBLE = "Private transcript must not be posted"  # the text the menu's call follows, in its transcript
MENU_QUESTION = "Which policy should be used for this evaluation?"
MENU_ROWS = 4
MARKER = "❯"  # Claude's selection marker, and its composer's prompt

# dev-prose's last response: a prose question, which the scanner would offer as a discussion.
PROSE = ("The buffered append path is about 40% faster on the fixture store, and the synchronous one never loses a "
         "record when the host stops.\n\nHow would you weigh append speed against durability here, and why?")

# The steward's last response, which ends with the line of its Questions row (steward/CLAUDE.md section 9).
STEWARD_LINE = "Q dev-1: pin the fixture fleet's nixpkgs: A pin 24.11, B follow unstable?"
STEWARD = "The fixture fleet's lock file is ready either way; dev-worker waits on your call.\n\n" + STEWARD_LINE

RULE = "─" * 80
FOOTER = "  ⏵⏵ bypass permissions on (shift+tab to cycle)"


def _draw(text: str) -> None:
    """The pane cleared and `text` drawn from its top, as a raw terminal takes lines."""
    sys.stdout.write("\x1b[2J\x1b[H" + text.replace("\n", "\r\n"))
    sys.stdout.flush()


def menu() -> None:
    tty.setraw(0)
    selected = 1
    while True:
        _draw(MENU.replace(f"{MARKER} 1.", "  1.").replace(f"  {selected}.", f"{MARKER} {selected}."))
        key = os.read(0, 1)
        if key == b"\x1b":  # an arrow: ESC [ A for up, ESC [ B for down
            rest = os.read(0, 2)
            step = 1 if rest.endswith(b"B") else -1 if rest.endswith(b"A") else 0
            selected = min(max(selected + step, 1), MENU_ROWS)
        elif key == b"\r":
            _draw(f"RECORDED {selected}\n")
            break
    while os.read(0, 1024):  # the pane stays as it is, until its server goes
        pass


def _said(response: str) -> list[str]:
    """A response as Claude shows it: its first line after the bullet, the others under it."""
    first, *rest = response.split("\n")
    return [f"⏺ {first}", *(f"  {line}" if line else "" for line in rest)]


def composer(response: str) -> None:
    tty.setraw(0)
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    sent, draft, escape = [], "", False
    while True:
        lines = [*_said(response), ""]
        for line in sent:
            lines += [f"> {line}", ""]
        _draw("\n".join([*lines, RULE, f"{MARKER} {draft}", RULE, FOOTER]))
        data = os.read(0, 1024)
        if not data:
            return
        for char in decode(data):
            if escape:  # an escape sequence, to its final letter
                escape = not (char.isalpha() or char == "~")
            elif char == "\x1b":
                escape = True
            elif char == "\r":
                sent, draft = [*sent, draft], ""
            elif char in "\x7f\b":
                draft = draft[:-1]
            elif char == "\n":
                draft += " "
            elif char.isprintable():
                draft += char


PROGRAMS = {"menu": menu, "prose": lambda: composer(PROSE), "steward": lambda: composer(STEWARD)}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in PROGRAMS:
        print(f"usage: panes.py {'|'.join(PROGRAMS)}", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]]()
