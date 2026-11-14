"""inbox-declare: whose declaration it is, by descent from a tmux pane's process (contracts C8.12; SEC-4)."""
import subprocess
import sys
import unittest
from unittest import mock

import declare_fakes
from declare_fakes import PANES, SESSION, TABLE

d = declare_fakes.load()


def asks(panes, table):
    """An `ask` that gives these two texts, and the list of the tools it was asked for."""
    calls = []

    def ask(argv):
        calls.append(argv)
        return panes if argv[0] == "tmux" else table

    return ask, calls


class DescentTests(unittest.TestCase):
    def test_the_two_listings_are_read_line_by_line(self):
        self.assertEqual(d.pane_sessions(PANES), {4242: SESSION, 777: "notes for john"})
        self.assertEqual(d.pane_sessions("x y\n12\n12 \n\n 7 lead\n-3 minus\n9 ok\n"), {9: "ok"})
        self.assertEqual(d.pane_sessions("5 one\n5 one\n6 one\n6 two\n6 one\n"), {5: "one", 6: None})
        self.assertEqual(d.pane_sessions("4242 a\x0cb\n"), {4242: "a\x0cb"})   # split at line feeds alone
        self.assertEqual(d.pane_sessions("7 name \n"), {7: "name "})           # a name is kept whole, the space at its end too
        self.assertEqual(d.pane_sessions("7\tname\n"), {})                     # one space parts them, and no other white space
        self.assertEqual(d.process_table(TABLE), {1: 0, 4242: 1, 800: 4242, 900: 800, 777: 1})
        self.assertEqual(d.process_table("junk\n5 x\n7\n 8 2 extra\n\n  9   3\n"), {9: 3})

    def test_a_digit_run_longer_than_a_process_id_is_passed_over(self):
        with self.subTest(digits=11):   # ten digits are read, and eleven are some other line
            self.assertEqual(d.pane_sessions("1234567890 ten\n12345678901 eleven\n9 ok\n"), {1234567890: "ten", 9: "ok"})
            self.assertEqual(d.process_table("1234567890 1\n12345678901 1\n1 12345678901\n9 3\n"), {1234567890: 1, 9: 3})
        with self.subTest(digits=5000):   # a forged line that int() itself refuses, from Python 3.11 on: no exception
            forged = "9" * 5000
            self.assertEqual(d.pane_sessions(forged + " forged\n9 ok\n"), {9: "ok"})
            self.assertEqual(d.process_table(forged + " 1\n1 " + forged + "\n9 3\n"), {9: 3})
            ask, _ = asks(PANES + forged + " forged\n", TABLE + forged + " 1\n")
            self.assertEqual(d.find_session(900, ask), SESSION)

    def test_the_first_ancestor_that_is_a_panes_process(self):
        parents, panes = d.process_table(TABLE), d.pane_sessions(PANES)
        self.assertEqual(d.session_of(900, parents, panes), SESSION)
        self.assertEqual(d.session_of(4242, parents, panes), SESSION)             # run at the pane's own shell
        self.assertEqual(d.session_of(900, parents, {**panes, 800: "inner"}), "inner")
        self.assertIsNone(d.session_of(900, parents, {777: "notes for john"}))    # another pane's, not an ancestor
        self.assertIsNone(d.session_of(900, {900: 800}, panes))                   # the table ends first
        self.assertIsNone(d.session_of(5, {5: 6, 6: 5}, panes))                   # a loop ends
        self.assertIsNone(d.session_of(900, parents, {**panes, 800: None}))       # shared by two sessions: nobody's
        self.assertIsNone(d.session_of(0, parents, {0: "kernel"}))

    def test_tmux_is_asked_then_the_process_table(self):
        ask, calls = asks(PANES, TABLE)
        self.assertEqual(d.find_session(900, ask), SESSION)
        self.assertEqual(calls, [["tmux", "list-panes", "-a", "-F", "#{pane_pid} #{session_name}"],
                                 ["ps", "-A", "-o", "pid=", "-o", "ppid="]])
        self.assertEqual((d.TMUX_ARGV, d.PS_ARGV), tuple(calls))

    def test_no_identity(self):   # Review Focus 4
        ask, calls = asks(None, TABLE)
        self.assertIsNone(d.find_session(900, ask))
        self.assertEqual([argv[0] for argv in calls], ["tmux"])   # tmux could not be asked: ps is not run
        self.assertIsNone(d.find_session(4242, asks(PANES, None)[0]))   # ps could not be asked, even at the pane's own process
        for panes, table in ((PANES, None), ("", TABLE), (PANES, ""), (PANES, "  900     1\n"),
                             ("4242 " + "s" * 129 + "\n", TABLE), ("4242 a\x0cb\n", TABLE), ("4242 a\x1bb\n", TABLE),
                             ("4242 half\udc80\n", TABLE), ("4242 one\n4242 two\n", TABLE)):
            with self.subTest(panes=ascii(panes), table=table):
                self.assertIsNone(d.find_session(900, asks(panes, table)[0]))
        self.assertEqual(d.find_session(900, asks("4242 " + "s" * 128 + "\n", TABLE)[0]), "s" * 128)

    def test_asking_a_tool(self):   # Review Focus 4
        python = [sys.executable, "-I", "-c"]
        self.assertEqual(d.ask_tool(python + ["print('7 s')"]), "7 s\n")
        self.assertIsNone(d.ask_tool(python + ["import sys; print('7 s'); sys.exit(1)"]))
        self.assertIsNone(d.ask_tool(["/nonexistent/inbox-declare-test-tool"]))
        self.assertEqual(d.ask_tool(python + ["import sys; sys.stdout.buffer.write(b'7 \\xff\\n')"]), "7 \udcff\n")
        with mock.patch.object(d.subprocess, "run", side_effect=subprocess.TimeoutExpired("tmux", 10)) as run:
            self.assertIsNone(d.ask_tool(["tmux", "list-panes"]))
        self.assertEqual(d.TOOL_TIMEOUT_S, 10)
        self.assertEqual((run.call_args.kwargs["timeout"], run.call_args.kwargs["stdin"]), (10, subprocess.DEVNULL))


if __name__ == "__main__":
    unittest.main()
