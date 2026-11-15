"""inbox-declare: the command line into the record, and the record's bounds (contracts C8.12)."""
import json
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, ASK, NOW, SESSION

d = declare_fakes.load()
EXAMPLE = json.loads(declare_fakes.c812_blocks()[1])
TWO = ["--option", "A|one", "--option", "B|two"]
NO_FLAG = "argument 3 is no flag of inbox-declare"
LETTERS = "must be one of the options' letters"
DEADLINE = "--deadline must be whole minutes or hours, as 90m or 2h, from 1 minute to 7 days"


def refusal(argv, session=SESSION):
    """The clause that build_record refuses argv with, or None."""
    try:
        d.build_record(argv, session, NOW)
    except d.Refused as e:
        return str(e)
    return None


class CommandLineTests(unittest.TestCase):
    def test_the_contracts_example(self):
        with mock.patch.object(d.uuid, "uuid4", return_value=uuid.UUID(EXAMPLE["id"])):
            record = d.build_record(ARGV, SESSION, NOW)
        self.assertEqual(record, EXAMPLE)
        self.assertEqual(list(record), list(d.KEYS))
        self.assertEqual(d.KEYS, ("v", "id", "at", "tmux_session", "ask", "options", "recommended", "blocking",
                                  "deadline", "default", "protected", "risky", "time_sensitive"))

    def test_the_least_declaration(self):
        record = d.build_record(ASK, SESSION, NOW)
        self.assertEqual({key: record[key] for key in d.KEYS[4:]},
                         {"ask": "ZEBRA-QUESTION?", "options": [], "recommended": None, "blocking": False,
                          "deadline": None, "default": None, "protected": False, "risky": False, "time_sensitive": False})
        self.assertEqual((record["v"], record["at"], record["tmux_session"]), (1, "2026-11-12T22:20:05.412Z", SESSION))
        self.assertRegex(record["id"], r"\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z")
        self.assertNotEqual(record["id"], d.build_record(ASK, SESSION, NOW)["id"])

    def test_the_clock_is_a_datetime_or_unix_seconds(self):
        self.assertEqual(d.build_record(ASK, SESSION, 1794522005.412)["at"], "2026-11-12T22:20:05.412Z")
        self.assertEqual(d.build_record(ASK, SESSION, 1794522005)["at"], "2026-11-12T22:20:05.000Z")
        self.assertEqual(d.build_record(ASK, SESSION, 1794522005.0006)["at"], "2026-11-12T22:20:05.001Z")   # rounded, not cut
        pst = datetime(2026, 11, 12, 14, 20, 5, 412000, tzinfo=timezone(timedelta(hours=-8)))
        self.assertEqual(d.build_record(ASK, SESSION, pst)["at"], "2026-11-12T22:20:05.412Z")
        with self.assertRaises(TypeError):
            d.build_record(ASK, SESSION, datetime(2026, 11, 12, 22, 20, 5))

    def test_the_deadline_runs_from_the_records_own_at(self):
        for given, deadline in (("1m", "2026-11-12T22:21:05.412Z"), ("90m", "2026-11-12T23:50:05.412Z"),
                                ("2h", "2026-11-13T00:20:05.412Z"), ("10080m", "2026-11-19T22:20:05.412Z"),
                                ("168h", "2026-11-19T22:20:05.412Z")):
            self.assertEqual(d.build_record(ASK + ["--deadline", given], SESSION, NOW)["deadline"], deadline)
        self.assertEqual(d.read_arguments(ASK + ["--deadline", "2h"])["deadline_minutes"], 120)
        for given in ("0m", "10081m", "169h", "2d", "30min", "2H", "02h", "1.5h", "h", "", " 2h", "-5m", "\u0662h", "1\u0662h"):
            with self.subTest(given=ascii(given)):
                self.assertEqual(refusal(ASK + ["--deadline", given]), DEADLINE)

    def test_the_flags(self):
        for flag, key in (("--blocking", "blocking"), ("--protected", "protected"), ("--risky", "risky"),
                          ("--time-sensitive", "time_sensitive")):
            record = d.build_record(ASK + [flag], SESSION, NOW)
            self.assertEqual([k for k in ("blocking", "protected", "risky", "time_sensitive") if record[k]], [key])
        four = TWO + ["--option", "C|three", "--option", "D|four|and its consequence"]
        record = d.build_record(ASK + four + ["--recommended", "D", "--deadline", "5m", "--default", "C"], SESSION, NOW)
        self.assertEqual([o["letter"] for o in record["options"]], ["A", "B", "C", "D"])
        self.assertEqual(record["options"][3], {"letter": "D", "label": "four", "consequence": "and its consequence"})
        self.assertEqual((record["recommended"], record["default"]), ("D", "C"))
        self.assertIsNone(d.build_record(ASK + ["--deadline", "5m"], SESSION, NOW)["default"])   # a deadline alone

    def test_a_value_is_taken_as_it_stands(self):   # Review Focus 2
        ask = "--force, or wait for \"CI\" | $HOME = a?"
        self.assertEqual(d.build_record(["--ask", ask], SESSION, NOW)["ask"], ask)
        self.assertEqual(d.build_record(["--ask=" + ask], SESSION, NOW)["ask"], ask)
        swallowed = d.build_record(["--ask", "--blocking"], SESSION, NOW)
        self.assertEqual((swallowed["ask"], swallowed["blocking"]), ("--blocking", False))
        record = d.build_record(ASK + ["--option=A|-1 day|a | b", "--option", "B|--help", "--deadline=2h", "--default=B"],
                                SESSION, NOW)
        self.assertEqual(record["options"], [{"letter": "A", "label": "-1 day", "consequence": "a | b"},
                                             {"letter": "B", "label": "--help", "consequence": None}])
        self.assertEqual(record["default"], "B")

    def test_help_where_a_flag_may_stand(self):
        self.assertIsNone(d.read_arguments(["--help"]))
        self.assertIsNone(d.read_arguments(ASK + ["--help", "stray"]))
        self.assertEqual(d.read_arguments(["--ask", "--help"])["ask"], "--help")
        self.assertEqual(refusal(["stray", "--help"]), "argument 1 is no flag of inbox-declare")
        self.assertEqual(refusal(ASK + ["--help"]), "--help makes no record")
        self.assertEqual(refusal(["--help=x"]), "--help takes no value")

    def test_what_the_command_line_refuses(self):   # Review Focus 3
        for argv, clause in (
                ([], "--ask is required"),
                (["--blocking"], "--ask is required"),
                (ASK + ASK, "--ask is given twice"),
                (ASK + ["--blocking", "--blocking"], "--blocking is given twice"),
                (ASK + ["--deadline", "1h", "--deadline=2h"], "--deadline is given twice"),
                (["--ask"], "--ask needs a value"),
                (ASK + ["--option"], "--option needs a value"),
                (ASK + ["--risky=yes"], "--risky takes no value"),
                (ASK + ["--help=x"], "--help takes no value"),
                (ASK + ["--help="], "--help takes no value"),
                (ASK + ["spilled", "words"], NO_FLAG),
                (["ZEBRA", "--ask", "x"], "argument 1 is no flag of inbox-declare"),
                (ASK + ["--rec", "A"], NO_FLAG),
                (ASK + ["--session", "agentdeck_other"], NO_FLAG),
                (ASK + ["-h"], NO_FLAG),
                (ASK + ["--"], NO_FLAG),
                (ASK + [""], NO_FLAG),
                (ASK + ["--option", "A|one"], "--option must be given not at all, or 2 to 4 times"),
                (ASK + TWO + ["--option", "C|three", "--option", "D|four", "--option", "E|five"],
                 "--option must be given not at all, or 2 to 4 times"),
                (ASK + ["--option", "A|one", "--option", "C|two"], "--option 2 must begin with the letter B and a bar"),
                (ASK + ["--option", "a|one", "--option", "B|two"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--option", "A one", "--option", "B|two"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--option", "B|two", "--option", "A|one"], "--option 1 must begin with the letter A and a bar"),
                (ASK + ["--recommended", "A"], "--recommended " + LETTERS),
                (ASK + TWO + ["--recommended", "C"], "--recommended " + LETTERS),
                (ASK + TWO + ["--recommended", "a"], "--recommended " + LETTERS),
                (ASK + TWO + ["--default", "A"], "--default is given only with --deadline"),
                (ASK + ["--deadline", "2h", "--default", "A"], "--default " + LETTERS),
                (ASK + TWO + ["--deadline", "2h", "--default", "C"], "--default " + LETTERS)):
            with self.subTest(argv=argv):
                self.assertEqual(refusal(argv), clause)

    def test_the_first_failure_is_the_one_named(self):
        wrong = ["--recommended", "Z", "--deadline", "nope", "--default", "Q"]
        self.assertEqual(refusal(["--blocking", "stray"]), "argument 2 is no flag of inbox-declare")   # the walk, then --ask
        self.assertEqual(refusal(ASK + ["--option", "A|one"] + wrong), "--option must be given not at all, or 2 to 4 times")
        self.assertEqual(refusal(ASK + TWO + wrong), "--recommended " + LETTERS)
        self.assertEqual(refusal(ASK + TWO + wrong[2:]), DEADLINE)
        self.assertEqual(refusal(ASK + TWO + ["--default", "Q"]), "--default is given only with --deadline")


def options(first, second="B|two"):
    return ASK + ["--option", first, "--option", second]


class BoundsTests(unittest.TestCase):
    def test_the_ask(self):
        self.assertEqual(len(d.build_record(["--ask", "x" * 500], SESSION, NOW)["ask"]), 500)
        self.assertEqual(d.build_record(["--ask", "  padded?  "], SESSION, NOW)["ask"], "  padded?  ")
        for ask in ("", "x" * 501, "   ", "\u00a0", "two\nlines", "a\ttab", "a\rb", "bell\x07", "del\x7f", "nel\x85",
                    "ls\u2028", "ps\u2029", "half\udc80"):
            with self.subTest(ask=ascii(ask)):
                self.assertEqual(refusal(["--ask", ask]),
                                 "--ask must be one line of 1 to 500 characters, not white space alone")

    def test_text_beyond_ascii_is_kept_as_given(self):   # Review Focus 1
        ask = declare_fakes.WIDE_ASK
        record = d.build_record(["--ask", ask, "--option", "A|\u306f\u3044|\u2192 CI", "--option", "B|\u3044\u3044\u3048"],
                                SESSION, NOW)
        self.assertEqual(record["ask"], ask)
        self.assertEqual(record["options"][0], {"letter": "A", "label": "\u306f\u3044", "consequence": "\u2192 CI"})
        self.assertEqual(len(d.build_record(["--ask", "\U0001f680" * 500], SESSION, NOW)["ask"]), 500)   # characters, not bytes
        self.assertIsNotNone(refusal(["--ask", "\U0001f680" * 501]))

    def test_a_label(self):
        made = d.build_record(options("A|" + "x" * 80 + "|" + "y" * 200, "B|  padded  "), SESSION, NOW)["options"]
        self.assertEqual((len(made[0]["label"]), len(made[0]["consequence"]), made[1]["label"]), (80, 200, "  padded  "))
        self.assertEqual(d.build_record(options("A|go! /now"), SESSION, NOW)["options"][0]["label"], "go! /now")
        for first in ("A|", "A||then", "A|" + "x" * 81, "A|   ", "A|two\nlines", "A|a\tb", "A|half\udc80"):
            with self.subTest(first=ascii(first)):
                self.assertEqual(refusal(options(first)),
                                 "--option 1: its label must be one line of 1 to 80 characters, not white space alone")
        for first in ("A|!rm", "A|/clear", "A|  /compact", "A| !x|fine"):
            with self.subTest(first=first):
                self.assertEqual(refusal(options(first)), "--option 1: its label must not begin with ! or /")

    def test_no_two_labels_are_equal(self):
        for second in ("B|Push now", "B|Push   now", "B| Push now ", "B|Push\u00a0now"):
            with self.subTest(second=ascii(second)):
                self.assertEqual(refusal(options("A|Push now", second)), "--option 2: its label repeats another option's")
        self.assertIsNone(refusal(options("A|Push now", "B|push now")))   # case is not folded
        self.assertEqual(refusal(ASK + ["--option", "A|x", "--option", "B|y", "--option", "C|x"]),
                         "--option 3: its label repeats another option's")

    def test_a_consequence(self):
        self.assertIsNone(d.build_record(options("A|one"), SESSION, NOW)["options"][0]["consequence"])
        for second in ("B|two|", "B|two|" + "y" * 201, "B|two|a\nb", "B|two|a\tb", "B|two|half\udc80"):
            with self.subTest(second=ascii(second)):
                self.assertEqual(refusal(options("A|one", second)),
                                 "--option 2: its consequence must be one line of 1 to 200 characters")

    def test_the_tmux_sessions_name(self):
        self.assertEqual(d.build_record(ASK, "s" * 128, NOW)["tmux_session"], "s" * 128)
        self.assertEqual(d.build_record(ASK, "notes for john", NOW)["tmux_session"], "notes for john")
        for name in ("", "s" * 129, "a\x1bb", "a\nb", "a\x0cb", "half\udc80", None):
            with self.subTest(name=ascii(name)):
                self.assertEqual(refusal(ASK, session=name), "the tmux session's name is out of its bounds")

    def test_no_refusal_echoes_what_was_given(self):   # Review Focus 3
        z = "ZEBRA"
        for argv in ([z], ASK + [z], ASK + ["--" + z], ASK + ["--blocking=" + z], ["--ask", z + "\n" + z],
                     ASK + ["--option", z], ASK + ["--option", "A|" + z * 20, "--option", "B|x"],
                     ASK + ["--option", "A|/" + z, "--option", "B|x"], ASK + ["--option", "A|x|" + z + "\t", "--option", "B|x"],
                     ASK + ["--option", "A|" + z, "--option", "B|" + z], ASK + ["--recommended", z],
                     ASK + ["--deadline", z], ASK + ["--deadline", "1h", "--default", z], ASK + ["--default", z]):
            with self.subTest(argv=argv):
                clause = refusal(argv)
                self.assertIsNotNone(clause)
                self.assertNotIn(z, clause)
                self.assertTrue(d.one_line(clause))


if __name__ == "__main__":
    unittest.main()
