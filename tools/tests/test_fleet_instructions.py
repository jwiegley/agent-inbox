"""The fleet's instruction text, F1a and F1b, word for word (contracts C8.12; design 4.4)."""
import re
import unittest

import declare_fakes

ROOT = declare_fakes.CONTRACTS.parents[3]
FILE = ROOT / "docs" / "fleet-question-instructions.md"
DESIGN = declare_fakes.CONTRACTS.with_name("2026-11-07-agent-inbox-design.md")
LEADS = ("> **The shape of a question.** ", "> **Declaring a question.** ")


class FleetInstructionTests(unittest.TestCase):
    def setUp(self):
        self.paragraphs = FILE.read_text(encoding="utf-8").strip("\n").split("\n\n")

    def test_the_two_paragraphs_are_the_contracts(self):
        quoted = [line[2:] for line in declare_fakes.CONTRACTS.read_text(encoding="utf-8").split("\n") if line.startswith(LEADS)]
        self.assertEqual(len(quoted), 2)
        self.assertEqual(self.paragraphs[2:], quoted)
        self.assertEqual(self.paragraphs[0], "# The fleet's question instructions (F1a, F1b)")
        self.assertEqual(len(self.paragraphs), 4)   # the title, one note, and the two

    def test_they_hold_the_designs_sentences(self):
        design = DESIGN.read_text(encoding="utf-8")
        f1a = re.search(r"\*\*F1a, the shape in the fleet's instructions\.\*\* \"([^\"]+)\"", design)[1]
        f1b = re.search(r"\*\*F1b's text\.\*\* \"([^\"]+)\"", design)[1]
        self.assertEqual(self.paragraphs[2], "**The shape of a question.** " + f1a)
        self.assertEqual(self.paragraphs[3], "**Declaring a question.** " + f1b)

    def test_what_f1b_promises_the_tool_keeps(self):
        self.assertIn("`inbox-declare --help` lists its flags.", self.paragraphs[3])
        self.assertIn("--ask TEXT", declare_fakes.load().HELP)
        self.assertEqual(sorted({c for c in "\n".join(self.paragraphs) if not " " <= c <= "~" and c != "\n"}), [])


if __name__ == "__main__":
    unittest.main()
