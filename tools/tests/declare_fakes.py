"""What the tests of inbox-declare share (contracts C8.12): the loader, the contracts' blocks, the vectors.

`load` gives the tool as a fresh module, and loading it runs nothing. `c812_blocks` reads the command
line and the example record from the contracts themselves, so that no test copies them.
"""
import re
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
