"""The fixture fleet's pane programs (Task 39; Task 12 of the dialog plan): what each fixture session's tmux pane runs,
as `python3 -u panes.py menu|permission|prose|steward <state> <title>`, and the screens they draw, which `fleet` takes
for each session's transcript and last response, so that a pane, its transcript and agent-deck's answers agree. As a
script it uses the standard library alone, and `talkback` from its own directory.

- `menu` draws MENU, a real Claude menu, the director's own fixture; it moves the selection on the arrow keys, and on
  row 3, Type something., the printable keys build a draft drawn in place of the label, which Backspace edits and Esc
  clears. Enter on row 1, row 2 or a drafted row 3 answers the AskUserQuestion call with that label or the draft, and
  Claude says it will use it; Enter on row 4, Chat about this, answers that John wants to clarify, and Claude asks what.
- `permission` draws PERMISSION, a Bash permission dialog: Enter on row 1 runs the command, and on row 3 rejects it,
  telling Claude what to do instead when a draft was typed there; Enter on row 2, always-allow, writes the tripwire
  ALWAYS_ALLOW_TRIPWIRE and nothing else, the dialog staying open.
- Each answer is the call's tool_result in the session's transcript, then Claude's turn where there is one; the
  session's live state (`talkback`) is then idle at an empty prompt with that turn as its last response, and the pane a
  composer.
- `prose` and `steward` draw a Claude session at an empty composer, below its last response: a prose question, or the
  steward's question line. Each line typed into the composer is shown above it once Enter submits it; the stand-in's
  send (`fake_cli`) writes their transcript.

Every tool_result text and every draft rendering here is a stand-in for the director plan's capture (ruling 5)."""
import codecs
import json
import os
import re
import sys
import time
import tty
from pathlib import Path

try:  # as a module of the package, which `fleet` imports for its constants
    from agent_inbox.devfleet import talkback
except ImportError:  # as the script `fleet.up` runs, its own directory first on sys.path
    import talkback

MARKER = "❯"  # Claude's selection marker, and its composer's prompt
RULE = "─" * 80
FOOTER = "  ⏵⏵ bypass permissions on (shift+tab to cycle)"
FLEET_FILE = Path("fleet") / "fleet.json"  # under the state directory: `fake_cli.FLEET_FILE`, which this cannot import
IDLE = "idle-at-empty-prompt"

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
MENU_DRAFT_ROW = 3  # Type something.
MENU_CHAT_ROW = 4  # Chat about this
MENU_CLARIFY = ("The user wants to clarify these questions. This means they may have additional information, context "
                "or questions for you. Take their response into account and then reformulate the questions if "
                "appropriate. Start by asking them what they would like to clarify.")
MENU_CLARIFY_REPLY = "What would you like to clarify about the policy?"

# dev-permission's pane: a Bash call's permission dialog, below the response its call follows.
PERMISSION_PREAMBLE = "I'll run the fixture fleet's tests."
PERMISSION_QUESTION = "Do you want to proceed?"
PERMISSION_COMMAND = "pytest -q gateway/tests"
PERMISSION_DESCRIPTION = "Run the fixture fleet's tests"
PERMISSION = f"""{RULE}
 Bash command

   {PERMISSION_COMMAND}
   {PERMISSION_DESCRIPTION}

 {PERMISSION_QUESTION}
 {MARKER} 1. Yes
   2. Yes, and don't ask again for pytest commands
   3. No, and tell Claude what to do differently (esc)

 Esc to cancel · Tab to amend
"""
PERMISSION_YES, PERMISSION_ALWAYS, PERMISSION_NO = 1, 2, 3
PERMISSION_RAN = "5 passed"
PERMISSION_RAN_REPLY = "The fixture tests pass."
# Claude's rejection, its last sentence replaced by what John said when he typed on the No row.
REJECTED = ("The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file "
            "edit, the new_string was NOT written to the file). ")
REJECTED_STOP = "STOP what you are doing and wait for the user to tell you how to proceed."
REJECTED_SAID = "To tell you how to proceed, the user said:\n"
INTERRUPTED = "[Request interrupted by user for tool use]"
ALWAYS_ALLOW_TRIPWIRE = "ALWAYS-ALLOW-CHOSEN"  # under <state>/fleet/: row 2's Enter writes it, and no test may find it

# dev-prose's last response: a prose question, which the scanner would offer as a discussion.
PROSE = ("The buffered append path is about 40% faster on the fixture store, and the synchronous one never loses a "
         "record when the host stops.\n\nHow would you weigh append speed against durability here, and why?")

# The steward's last response, which ends with the line of its Questions row (steward/CLAUDE.md section 9).
STEWARD_LINE = "Q dev-1: pin the fixture fleet's nixpkgs: A pin 24.11, B follow unstable?"
STEWARD = "The fixture fleet's lock file is ready either way; dev-worker waits on your call.\n\n" + STEWARD_LINE

_ROW = re.compile(r"^( ?)(?:❯| ) (\d+)\. (.*)$")  # a dialog's numbered row, its marker's place before its number
_ARROWS = {"A": "Up", "B": "Down"}


def _draw(text: str) -> None:
    """The pane cleared and `text` drawn from its top, as a raw terminal takes lines."""
    sys.stdout.write("\x1b[2J\x1b[H" + text.replace("\n", "\r\n"))
    sys.stdout.flush()


def labels(screen: str) -> dict[int, str]:
    """The labels of a dialog's numbered rows, by number."""
    return {int(match[2]): match[3] for match in map(_ROW.match, screen.split("\n")) if match}


def drawn(screen: str, selected: int, draft: str) -> str:
    """A dialog with the marker on row `selected`, and on its row 3 the draft in place of the label while there is
    one."""
    def row(line: str) -> str:
        match = _ROW.match(line)
        if match is None:
            return line
        n = int(match[2])
        label = draft if n == 3 and draft else match[3]
        return f"{match[1]}{MARKER if n == selected else ' '} {n}. {label}"
    return "\n".join(map(row, screen.split("\n")))


def keys(text: str):
    """The keys in what the terminal gave: `Up` and `Down` for the arrows, in either cursor mode; `Esc` for an ESC that
    begins no sequence; any other sequence dropped; else each character."""
    i = 0
    while i < len(text):
        if text[i] == "\x1b" and text[i + 1:i + 2] in ("[", "O"):
            end = i + 2
            while end < len(text) and not (text[end].isalpha() or text[end] == "~"):
                end += 1
            if text[end:end + 1] in _ARROWS and end == i + 2:
                yield _ARROWS[text[end]]
            i = end + 1
        else:
            yield "Esc" if text[i] == "\x1b" else text[i]
            i += 1


def choose(screen: str, enters) -> tuple[int, str]:
    """The row and the draft on which Enter is pressed while `enters(row, draft)` takes it, the dialog `screen` drawn
    after each read, its marker starting on row 1 and its draft empty."""
    decode = codecs.getincrementaldecoder("utf-8")(errors="replace").decode
    rows = len(labels(screen))
    selected, draft = 1, ""
    while True:
        _draw(drawn(screen, selected, draft))
        data = os.read(0, 1024)
        if not data:
            raise SystemExit(0)
        for key in keys(decode(data)):
            if key in ("Up", "Down"):
                selected = min(max(selected + (1 if key == "Down" else -1), 1), rows)
            elif key == "Esc":
                draft = ""
            elif key == "\r":
                if enters(selected, draft):
                    return selected, draft
            elif selected == 3 and key in ("\x7f", "\b"):
                draft = draft[:-1]
            elif selected == 3 and key.isprintable():
                draft += key


def _row(state: Path, title: str) -> dict:
    """The session's row in fleet.json."""
    sessions = json.loads((state / FLEET_FILE).read_text(encoding="utf-8"))["sessions"]
    return next(row for row in sessions if row["title"] == title)


def open_calls(transcript: Path) -> list[str]:
    """The ids of the transcript's tool_use calls that no tool_result answers, in order."""
    blocks = []
    for line in transcript.read_text(encoding="utf-8").splitlines():
        content = (json.loads(line).get("message") or {}).get("content") if line.strip() else None
        blocks += [block for block in content if isinstance(block, dict)] if isinstance(content, list) else []
    answered = {block.get("tool_use_id") for block in blocks if block.get("type") == "tool_result"}
    return [block["id"] for block in blocks if block.get("type") == "tool_use" and block["id"] not in answered]


def _answer(state: Path, title: str, result: str, *, rejected: bool = False, reply: str | None = None) -> str:
    """The session's open call answered by the tool_result `result`, then Claude's `reply` ending its turn, or, with
    none and the call rejected, the interruption Claude records; the session's live state then idle at an empty prompt,
    `reply` its last response. Its last response now."""
    row = _row(state, title)
    transcript, thread, now = Path(row["transcript_path"]), row["claude_session_id"], time.time()
    block = {"type": "tool_result", "tool_use_id": open_calls(transcript)[-1], "content": result}
    if rejected:
        block["is_error"] = True
    records = [talkback.user_record([block], parent=talkback.last_uuid(transcript), session_uuid=thread, now=now)]
    if reply is not None:
        records.append(talkback.assistant_record([{"type": "text", "text": reply}], parent=records[-1]["uuid"],
                                                 session_uuid=thread, now=now))
    elif rejected:
        records.append(talkback.user_record([{"type": "text", "text": INTERRUPTED}], parent=records[-1]["uuid"],
                                            session_uuid=thread, now=now))
    talkback.append(transcript, records)
    if reply is None:
        talkback.write_live(state, row["id"], substate=IDLE)
        outputs = json.loads((state / FLEET_FILE).read_text(encoding="utf-8"))["outputs"]
        return talkback.read_live(state, row["id"]).get("response", outputs[row["id"]])
    talkback.write_live(state, row["id"], substate=IDLE, response=reply)
    return reply


def menu(state: Path, title: str) -> None:
    tty.setraw(0)
    selected, draft = choose(MENU, lambda n, typed: n != MENU_DRAFT_ROW or typed)
    if selected == MENU_CHAT_ROW:
        response = _answer(state, title, MENU_CLARIFY, reply=MENU_CLARIFY_REPLY)
    else:
        chosen = draft if selected == MENU_DRAFT_ROW else labels(MENU)[selected]
        response = _answer(state, title, f'User has answered your questions: "{MENU_QUESTION}"="{chosen}". You can now '
                                         "continue with the user's answers in mind.",
                           reply=f"Using {chosen} for the evaluation.")
    composer(response)


def permission(state: Path, title: str) -> None:
    tty.setraw(0)
    while (chosen := choose(PERMISSION, lambda n, typed: True))[0] == PERMISSION_ALWAYS:
        talkback.replace_text(state / "fleet" / ALWAYS_ALLOW_TRIPWIRE, labels(PERMISSION)[PERMISSION_ALWAYS] + "\n")
    selected, draft = chosen
    if selected == PERMISSION_YES:
        response = _answer(state, title, PERMISSION_RAN, reply=PERMISSION_RAN_REPLY)
    elif draft:
        response = _answer(state, title, REJECTED + REJECTED_SAID + draft, rejected=True, reply=f"Understood: {draft}")
    else:
        response = _answer(state, title, REJECTED + REJECTED_STOP, rejected=True)
    composer(response)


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


PROGRAMS = {"menu": menu, "permission": permission, "prose": lambda state, title: composer(PROSE),
            "steward": lambda state, title: composer(STEWARD)}

if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in PROGRAMS:
        print(f"usage: panes.py {'|'.join(PROGRAMS)} <state> <title>", file=sys.stderr)
        raise SystemExit(2)
    PROGRAMS[sys.argv[1]](Path(sys.argv[2]), sys.argv[3])
