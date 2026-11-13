"""inbox-declare as a program: its exits, its lines, --help, and a run with fake tmux and ps (contracts C8.12)."""
import ast
import io
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, NOW, PANES, SCRIPT, SESSION, TABLE

d = declare_fakes.load()
EXAMPLE = json.loads(declare_fakes.c812_blocks()[1])
NOT_IN_TMUX = "inbox-declare: not in a tmux pane; nothing declared\n"
NO_SPOOL = "inbox-declare: cannot write the spool; nothing declared\n"
DEFAULT = Path(".local") / "state" / "agent-inbox" / "declarations"
STAMP = "%Y-%m-%dT%H:%M:%S.%fZ"


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="declare-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.spool = self.tmp / "spool"
        self.calls = []
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(self.tmp)   # a relative path that got past the tool's checks would be written here, not in the checkout

    def ask(self, argv):
        self.calls.append(argv)
        return PANES if argv[0] == "tmux" else TABLE


class MainTests(Base):
    def main(self, argv, ask=None, env=None, home=None):
        out, err = io.StringIO(), io.StringIO()
        code = d.main(argv, env={"AGENT_INBOX_DECLARE_DIR": str(self.spool)} if env is None else env,
                      home=home or self.tmp / "home", ppid=900, ask=ask or self.ask, now=NOW, stdout=out, stderr=err)
        return code, out.getvalue(), err.getvalue()

    def test_exit_0_prints_the_id_and_nothing_else(self):
        code, out, err = self.main(ARGV)
        self.assertEqual((code, err), (0, ""))
        self.assertRegex(out, r"\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\n\Z")
        self.assertEqual(os.listdir(self.spool), [out.strip() + ".json"])
        record = json.loads((self.spool / (out.strip() + ".json")).read_text(encoding="utf-8"))
        self.assertEqual(record, {**EXAMPLE, "id": out.strip()})
        self.assertEqual(os.listdir(self.tmp), ["spool"])   # nothing but its record

    def test_exit_2_names_the_argument_before_tmux_is_asked(self):
        for argv, line in ((ARGV + ["--deadline", "1h"], "inbox-declare: --deadline is given twice; nothing declared\n"),
                           ([], "inbox-declare: --ask is required; nothing declared\n"),
                           (["--ask", "two\nlines"], "inbox-declare: --ask must be one line of 1 to 500 characters, "
                                                     "not white space alone; nothing declared\n")):
            with self.subTest(argv=argv):
                self.assertEqual(self.main(argv), (2, "", line))
        self.assertEqual((self.calls, os.listdir(self.tmp)), ([], []))

    def test_exit_3_outside_a_pane(self):   # Review Focus 4
        for ask in (lambda argv: None, lambda argv: PANES if argv[0] == "tmux" else None,
                    lambda argv: "777 notes for john\n" if argv[0] == "tmux" else TABLE,
                    lambda argv: "4242 one\n4242 two\n" if argv[0] == "tmux" else TABLE):
            self.assertEqual(self.main(ARGV, ask=ask), (3, "", NOT_IN_TMUX))
        self.assertEqual(os.listdir(self.tmp), [])

    def test_exit_4_and_nothing_written(self):   # Review Focus 5
        blocker = self.tmp / "a-file"
        blocker.write_text("x")
        for env in ({"AGENT_INBOX_DECLARE_DIR": str(blocker / "declarations")}, {"AGENT_INBOX_DECLARE_DIR": "relative/spool"}):
            self.assertEqual(self.main(ARGV, env=env), (4, "", NO_SPOOL))
        with mock.patch.object(d.os, "replace", side_effect=OSError(28, "No space left on device")):
            self.assertEqual(self.main(ARGV), (4, "", NO_SPOOL))
        self.assertEqual((sorted(os.listdir(self.tmp)), os.listdir(self.spool)), (["a-file", "spool"], []))

    def test_no_home_is_exit_4(self):   # the one call of main without a home: write_record is replaced, so nothing can be written
        for none_found in (RuntimeError("no home"), KeyError("getpwuid(): uid not found: 501")):   # the second is Python 3.9's
            with self.subTest(raised=type(none_found).__name__):
                out, err = io.StringIO(), io.StringIO()
                with mock.patch.object(d.Path, "home", side_effect=none_found), \
                        mock.patch.object(d, "write_record") as write:
                    code = d.main(ARGV, env={}, home=None, ppid=900, ask=self.ask, now=NOW, stdout=out, stderr=err)
                self.assertEqual((code, out.getvalue(), err.getvalue()), (4, "", NO_SPOOL))
                write.assert_not_called()

    def test_a_home_that_is_no_absolute_path_is_exit_4(self):
        for home in (Path("relative-home"), Path(".")):   # Path(".") is what Python 3.9 makes of an empty HOME
            for env in ({}, {"AGENT_INBOX_DECLARE_DIR": str(self.spool)}):
                with self.subTest(home=str(home), env=sorted(env)):
                    self.assertEqual(self.main(ARGV, env=env, home=home), (4, "", NO_SPOOL))
        self.assertEqual(os.listdir(self.tmp), [])   # the working directory, where such a home would lead

    def test_only_the_homes_read_makes_exit_4_of_what_is_no_oserror(self):
        for unforeseen in (RuntimeError("x"), KeyError("x")):
            with self.subTest(raised=type(unforeseen).__name__):
                with mock.patch.object(d, "write_record", side_effect=unforeseen):
                    self.assertEqual(self.main(ARGV), (1, "", "inbox-declare: failed unexpectedly\n"))
        self.assertEqual(os.listdir(self.tmp), [])

    def test_the_default_spool_is_under_home(self):
        code, out, _ = self.main(ARGV, env={})
        spool = self.tmp / "home" / DEFAULT
        self.assertEqual((code, os.listdir(spool)), (0, [out.strip() + ".json"]))
        self.assertEqual([stat.S_IMODE(p.stat().st_mode) for p in (spool, spool.parent, spool.parent.parent, self.tmp / "home")],
                         [0o700] * 4)

    def test_the_clock_is_read_in_utc_once_the_session_is_known(self):
        order = []

        class Clock(datetime):
            @classmethod
            def now(cls, tz=None):
                order.append(("clock", tz))
                return cls(2026, 11, 12, 22, 20, 5, 412999, tzinfo=tz)

        def ask(argv):
            order.append(argv[0])
            return self.ask(argv)

        out, err = io.StringIO(), io.StringIO()
        with mock.patch.object(d, "datetime", Clock):   # no `now` is given: the clock is main's own
            code = d.main(ARGV, env={"AGENT_INBOX_DECLARE_DIR": str(self.spool)}, home=self.tmp / "home", ppid=900,
                          ask=ask, stdout=out, stderr=err)
        self.assertEqual((code, err.getvalue()), (0, ""))
        self.assertEqual(order, ["tmux", "ps", ("clock", timezone.utc)])
        record = json.loads((self.spool / (out.getvalue().strip() + ".json")).read_text(encoding="utf-8"))
        self.assertEqual((record["at"], record["deadline"]), (EXAMPLE["at"], EXAMPLE["deadline"]))

    def test_help_asks_nothing_and_writes_nothing(self):
        for argv in (["--help"], ARGV + ["--help"], ["--help", "stray"]):
            self.assertEqual(self.main(argv), (0, d.HELP, ""))
        self.assertEqual((self.calls, os.listdir(self.tmp)), ([], []))
        self.assertIn(declare_fakes.c812_blocks()[0], d.HELP)   # the contracts' command line, its three lines whole
        for word in ("--ask TEXT", "--option 'LETTER|LABEL[|CONSEQUENCE]'", "--recommended LETTER", "--blocking",
                     "--deadline N(m|h)", "--default LETTER", "--protected", "--risky", "--time-sensitive", "--help",
                     "Exit 2", "Exit 3", "Exit 4", "ask your question all the same"):
            self.assertIn(word, d.HELP)
        self.assertTrue(d.HELP.endswith("\n") and "\t" not in d.HELP and max(map(len, d.HELP.split("\n"))) <= 100)

    def test_an_unexpected_failure_is_one_line_without_the_ask(self):
        def broken(argv):
            raise RuntimeError(ARGV[1])
        self.assertEqual(self.main(ARGV, ask=broken), (1, "", "inbox-declare: failed unexpectedly\n"))

    def test_a_stdout_that_cannot_take_its_line_is_exit_1(self):
        class Broken(io.StringIO):
            def flush(self):
                raise BrokenPipeError(32, "Broken pipe")

        for argv in (ARGV, ["--help"]):
            with self.subTest(argv=argv[:1]):
                out, err = Broken(), io.StringIO()
                code = d.main(argv, env={"AGENT_INBOX_DECLARE_DIR": str(self.spool)}, home=self.tmp / "home", ppid=900,
                              ask=self.ask, now=NOW, stdout=out, stderr=err)
                self.assertEqual((code, err.getvalue()), (1, "inbox-declare: failed unexpectedly\n"))
                self.assertTrue(out.closed)   # so that the interpreter does not try the line again as it ends
        self.assertEqual(len(os.listdir(self.spool)), 1)   # the record was written before its id was printed, and stands

    def test_the_ask_is_printed_nowhere(self):
        for argv, ask in ((ARGV, None), (ARGV + ["stray"], None), (ARGV, lambda argv: None), (ARGV + ["--help"], None)):
            _, out, err = self.main(argv, ask=ask)
            for given in ("Push the ingest fix", "Push now", "CI starts", "nothing changes"):
                self.assertNotIn(given, out + err)


class ProgramTests(Base):
    def run_tool(self, argv, *, panes=PANES, table=None, tmux_rc=0, ps_rc=0, env=None, python=sys.executable, tools=True,
                 stdout=subprocess.PIPE):
        bin_dir = self.tmp / "bin"
        table = "%d 4242\n4242 1\n" % os.getpid() if table is None else table   # the tool's parent is this process
        calls = declare_fakes.install(bin_dir, panes=panes, table=table, tmux_rc=tmux_rc, ps_rc=ps_rc)
        if not tools:
            (bin_dir / "tmux").unlink()
        full = {"PATH": str(bin_dir), "HOME": str(self.tmp / "home"), "AGENT_INBOX_DECLARE_DIR": str(self.spool), **(env or {})}
        done = subprocess.run([python, "-I", str(SCRIPT), *argv], env=full, stdin=subprocess.DEVNULL,
                              stdout=stdout, stderr=subprocess.PIPE, text=True)
        return done, [json.loads(line) for line in calls.read_text().splitlines()]

    def test_a_declaration_from_a_pane(self):
        before = datetime.now(timezone.utc)
        done, calls = self.run_tool(ARGV)
        after = datetime.now(timezone.utc)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        record = json.loads((self.spool / (done.stdout.strip() + ".json")).read_text(encoding="utf-8"))
        self.assertEqual({**record, "at": EXAMPLE["at"], "deadline": EXAMPLE["deadline"]}, {**EXAMPLE, "id": done.stdout.strip()})
        self.assertEqual(record["tmux_session"], SESSION)
        at, deadline = (datetime.strptime(record[key], STAMP) for key in ("at", "deadline"))
        self.assertEqual(deadline - at, timedelta(hours=2))
        # `at` is the program's own clock, in UTC, cut to the millisecond: an ordering, and no bound on how long the run took.
        self.assertLessEqual(before.replace(microsecond=before.microsecond // 1000 * 1000, tzinfo=None), at)
        self.assertLessEqual(at, after.replace(tzinfo=None))
        self.assertEqual(calls, [{"tool": "tmux", "argv": ["list-panes", "-a", "-F", "#{pane_pid} #{session_name}"]},
                                 {"tool": "ps", "argv": ["-A", "-o", "pid=", "-o", "ppid="]}])
        self.assertEqual(stat.S_IMODE(self.spool.stat().st_mode), 0o700)

    def test_exit_3_with_no_server_no_tmux_and_no_descent(self):   # Review Focus 4
        done, calls = self.run_tool(ARGV, tmux_rc=1)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertEqual([call["tool"] for call in calls], ["tmux"])
        done, calls = self.run_tool(ARGV, tools=False)
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls), (3, "", NOT_IN_TMUX, []))
        done, calls = self.run_tool(ARGV, ps_rc=1)   # a ps that the sandbox denies
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertEqual([call["tool"] for call in calls], ["tmux", "ps"])
        done, _ = self.run_tool(ARGV, table="%d 1\n4242 1\n" % os.getpid())
        self.assertEqual((done.returncode, done.stdout, done.stderr), (3, "", NOT_IN_TMUX))
        self.assertFalse(self.spool.exists())

    def test_exits_2_and_4_and_help(self):
        done, calls = self.run_tool([])
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls),
                         (2, "", "inbox-declare: --ask is required; nothing declared\n", []))
        (self.tmp / "a-file").write_text("x")
        done, _ = self.run_tool(ARGV, env={"AGENT_INBOX_DECLARE_DIR": str(self.tmp / "a-file" / "declarations")})
        self.assertEqual((done.returncode, done.stdout, done.stderr), (4, "", NO_SPOOL))
        done, calls = self.run_tool(["--help"])
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls), (0, d.HELP, "", []))
        self.assertFalse(self.spool.exists())

    def test_the_default_spool_is_in_the_callers_home(self):
        done, _ = self.run_tool(ARGV, env={"AGENT_INBOX_DECLARE_DIR": ""})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(os.listdir(self.tmp / "home" / DEFAULT), [done.stdout.strip() + ".json"])

    def assert_a_relative_home_is_exit_4(self, python, homes):
        for home in homes:
            for spool in ("", str(self.spool)):
                with self.subTest(home=home, spool=bool(spool)):
                    done, _ = self.run_tool(ARGV, env={"HOME": home, "AGENT_INBOX_DECLARE_DIR": spool}, python=python)
                    self.assertEqual((done.returncode, done.stdout, done.stderr), (4, "", NO_SPOOL))
        self.assertEqual(os.listdir(self.tmp), ["bin"])   # the working directory of each run: nothing under it but the fakes

    def assert_a_closed_stdout_is_exit_1(self, python):
        for argv in (ARGV, ["--help"]):
            with self.subTest(argv=argv[:1]):
                read_end, write_end = os.pipe()
                os.close(read_end)   # a pipe that nobody reads: the tool's line cannot be taken
                try:
                    done, _ = self.run_tool(argv, python=python, stdout=write_end)
                finally:
                    os.close(write_end)
                # Its own exit and its own line: not status 120 with the interpreter's lines about the flush.
                self.assertEqual((done.returncode, done.stderr), (1, "inbox-declare: failed unexpectedly\n"))
        self.assertEqual(len(os.listdir(self.spool)), 1)   # the record was written before its id was printed, and stands

    def test_a_stdout_that_is_a_closed_pipe(self):
        self.assert_a_closed_stdout_is_exit_1(sys.executable)

    def test_a_relative_home_through_the_program(self):
        self.assert_a_relative_home_is_exit_4(sys.executable, ["relative-home"])

    def assert_wide_ask_is_kept(self, python):
        done, _ = self.run_tool(["--ask", declare_fakes.WIDE_ASK], python=python)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        data = (self.spool / (done.stdout.strip() + ".json")).read_bytes()
        self.assertIn(json.dumps(declare_fakes.WIDE_ASK, ensure_ascii=False).encode("utf-8"), data)
        self.assertNotIn(b"\\u", data)

    def test_text_beyond_ascii_through_the_program(self):   # Review Focus 1
        self.assert_wide_ask_is_kept(sys.executable)

    def test_it_runs_by_its_own_first_line(self):
        self.assertEqual(SCRIPT.read_text(encoding="utf-8").split("\n")[0], "#!/usr/bin/env python3")
        self.assertTrue(os.access(SCRIPT, os.X_OK))
        bin_dir = self.tmp / "bin"
        calls = declare_fakes.install(bin_dir, panes=PANES, table=TABLE)
        (bin_dir / "python3").symlink_to(sys.executable)   # the one python3 that /usr/bin/env can find
        env = {"PATH": str(bin_dir), "HOME": str(self.tmp / "home"), "AGENT_INBOX_DECLARE_DIR": str(self.spool)}
        done = subprocess.run([str(SCRIPT), "--help"], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        self.assertEqual((done.returncode, done.stdout, done.stderr, calls.read_text()), (0, d.HELP, "", ""))
        self.assertEqual(os.listdir(self.tmp), ["bin"])

    def test_loading_the_file_runs_nothing(self):
        # Were main run as the file is loaded, all of this would serve it: a command line, a parent that both
        # listings give as a pane's process, and a home and a spool under self.tmp. So such a load is seen
        # four ways, and main's own catch of every exception hides none of them.
        out, err = io.StringIO(), io.StringIO()
        listing = subprocess.CompletedProcess([], 0, stdout=("%d %s\n" % (os.getppid(), SESSION)).encode("utf-8"))
        environ = {"HOME": str(self.tmp / "home"), "AGENT_INBOX_DECLARE_DIR": str(self.spool)}
        with mock.patch.object(subprocess, "run", return_value=listing) as run, \
                mock.patch.dict(os.environ, environ, clear=True), \
                mock.patch.object(sys, "argv", ["inbox-declare", "--ask", "x"]), \
                mock.patch.object(sys, "stdout", out), mock.patch.object(sys, "stderr", err):
            module = declare_fakes.load()
        self.assertEqual((run.call_count, out.getvalue(), err.getvalue(), os.listdir(self.tmp)), (0, "", "", []))
        self.assertTrue(callable(module.build_record) and callable(module.write_record))

    def test_the_source_is_the_standard_librarys_and_python_3_9s(self):
        source = SCRIPT.read_text(encoding="utf-8")
        tree = ast.parse(source, feature_version=(3, 9))
        imported = {alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
        imported |= {node.module.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
        self.assertEqual(imported - set(sys.stdlib_module_names), set())
        self.assertNotIn("argparse", imported)
        self.assertEqual(sorted({c for c in source if not (c == "\n" or " " <= c <= "~")}), [])

    def python_3_9(self):
        """This host's Python 3.9, or the test is skipped."""
        old = "/usr/bin/python3"   # on a Mac with Xcode this is Xcode's own, 3.9.6 on hera; without Xcode it is a stub
        if not (Path("/Applications/Xcode.app").exists() and Path(old).exists()):
            self.skipTest("no Xcode python on this host")
        bare = {"PATH": str(self.tmp / "bin"), "HOME": str(self.tmp / "probe-home")}   # run without -I, Xcode's Python caches bytecode under HOME
        version = subprocess.run([old, "-I", "-B", "-c", "import sys; print('%d.%d' % sys.version_info[:2])"], env=bare,
                                 stdin=subprocess.DEVNULL, capture_output=True, text=True).stdout.strip()
        shutil.rmtree(self.tmp / "probe-home", ignore_errors=True)
        if version != "3.9":
            self.skipTest("this host's /usr/bin/python3 is %s" % version)
        return old

    def test_under_python_3_9_where_this_host_has_one(self):
        old = self.python_3_9()
        done, _ = self.run_tool(ARGV, python=old)
        self.assertEqual((done.returncode, done.stderr), (0, ""))
        self.assertEqual(os.listdir(self.spool), [done.stdout.strip() + ".json"])
        self.assert_wide_ask_is_kept(old)   # Review Focus 1
        self.assertEqual(self.run_tool(["--ask", "two\nlines"], python=old)[0].returncode, 2)

    def test_a_closed_stdout_under_python_3_9(self):
        self.assert_a_closed_stdout_is_exit_1(self.python_3_9())

    def test_a_relative_or_empty_home_under_python_3_9(self):   # 3.9 reads an empty HOME as the working directory
        old = self.python_3_9()
        self.assert_a_relative_home_is_exit_4(old, ["relative-home", ""])


if __name__ == "__main__":
    unittest.main()
