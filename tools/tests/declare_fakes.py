"""What the tests of inbox-declare share (contracts C8.12): the loader, the contracts' blocks, the vectors.

`load` gives the tool as a fresh module, and loading it runs nothing. `c812_blocks` reads the command
line and the example record from the contracts themselves, so that no test copies them. `install`
writes fake `tmux` and `ps` into a directory that a test makes the whole of `PATH`; each logs its call
as a JSON line, and neither reaches a tmux server or the process table.
"""
import re
import sys
from datetime import datetime, timezone
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "inbox-declare"
CONTRACTS = Path(__file__).resolve().parents[2] / "docs/superpowers/specs/2026-11-07-agent-inbox-contracts.md"
SESSION = "agentdeck_ares-pipeline_0a1b2c3d"
NOW = datetime(2026, 11, 12, 22, 20, 5, 412999, tzinfo=timezone.utc)
ARGV = ["--ask", "Push the ingest fix to origin/main now?", "--option", "A|Push now|CI starts",
        "--option", "B|Hold|nothing changes", "--recommended", "A", "--blocking", "--deadline", "2h",
        "--default", "B", "--protected"]
ASK = ["--ask", "ZEBRA-QUESTION?"]
WIDE_ASK = "Ship \u201cv2\u201d \u2014 \u65e5\u672c\u8a9e \U0001f680 caf\u00e9?"
PANES = "4242 agentdeck_ares-pipeline_0a1b2c3d\n777 notes for john\n"
TABLE = "    1     0\n 4242     1\n  800  4242\n  900   800\n  777     1\n"


def load():
    """The tool as a fresh module: its name has a hyphen and no .py, so the loader is named."""
    loader = SourceFileLoader("inbox_declare", str(SCRIPT))
    module = module_from_spec(spec_from_loader("inbox_declare", loader))
    loader.exec_module(module)
    return module


def c812_blocks():
    """The fenced blocks of contracts C8.12, in order: [0] the command line, [1] the example record."""
    text = CONTRACTS.read_text(encoding="utf-8")
    section = text[text.index("### 8.12 Declared questions"):text.index("## 9. Refresh and builds")]
    return re.findall(r"^```[a-z]*\n(.*?)^```$", section, flags=re.S | re.M)


# What each fake does, after the line that names TOOL, CALLS_FILE, TEXT and STATUS.
_FAKE_BODY = r'''
import json
import sys

with open(CALLS_FILE, "a", encoding="utf-8") as calls:
    calls.write(json.dumps({"tool": TOOL, "argv": sys.argv[1:]}) + "\n")
if STATUS == 0:
    sys.stdout.buffer.write(TEXT.encode("utf-8"))
else:
    sys.stderr.write("no server running on /tmp/fake\n")
sys.exit(STATUS)
'''


def install(bin_dir: Path, *, panes: str, table: str, tmux_rc: int = 0, ps_rc: int = 0) -> Path:
    """Write executable fakes of tmux and ps into bin_dir, and return the file that logs their calls, made empty.

    With status 0 a fake prints its text, panes for tmux and table for ps; with another it prints
    nothing on stdout and tmux's "no server running" line on stderr.
    """
    bin_dir.mkdir(parents=True, exist_ok=True)
    calls = bin_dir / "calls.jsonl"
    calls.write_text("", encoding="utf-8")
    for tool, text, status in (("tmux", panes, tmux_rc), ("ps", table, ps_rc)):
        program = bin_dir / tool
        program.write_text(f"#!{sys.executable} -I\n"
                           f"TOOL, CALLS_FILE, TEXT, STATUS = {tool!r}, {str(calls)!r}, {text!a}, {status!r}\n"
                           + _FAKE_BODY, encoding="utf-8")
        program.chmod(0o755)
    return calls
