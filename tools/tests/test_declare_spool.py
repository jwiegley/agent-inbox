"""inbox-declare: the spool and the record's file (contracts C8.12)."""
import json
import os
import shutil
import stat
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import declare_fakes
from declare_fakes import ARGV, NOW, SESSION

d = declare_fakes.load()
DEFAULT = Path(".local") / "state" / "agent-inbox" / "declarations"


def mode(path):
    return stat.S_IMODE(os.stat(path).st_mode)


class SpoolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="declare-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.record = d.build_record(ARGV, SESSION, NOW)
        self.name = self.record["id"] + ".json"

    def test_where_the_spool_is(self):
        home = Path("/Users/someone")
        self.assertEqual(d.spool_dir({}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"AGENT_INBOX_DECLARE_DIR": ""}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"XDG_STATE_HOME": "/elsewhere", "HOME": "/other"}, home), home / DEFAULT)
        self.assertEqual(d.spool_dir({"AGENT_INBOX_DECLARE_DIR": "/var/tmp/spool"}, home), Path("/var/tmp/spool"))
        with self.assertRaises(OSError):
            d.spool_dir({"AGENT_INBOX_DECLARE_DIR": "relative/spool"}, home)
        for no_place in (Path("relative/home"), Path("")):   # a home that is no absolute path, with the variable or without
            for env in ({}, {"AGENT_INBOX_DECLARE_DIR": ""}, {"AGENT_INBOX_DECLARE_DIR": "/var/tmp/spool"}):
                with self.subTest(home=str(no_place), env=env):
                    with self.assertRaises(OSError):
                        d.spool_dir(env, no_place)

    def test_a_record_is_one_file_0600_in_a_spool_made_0700(self):   # Review Focus 5
        for umask in (0o000, 0o277):
            with self.subTest(umask=oct(umask)):
                top = self.tmp / ("umask-%o" % umask)
                spool = top / "state" / "agent-inbox" / "declarations"
                old = os.umask(umask)
                try:
                    path = d.write_record(self.record, spool)
                finally:
                    os.umask(old)
                self.assertEqual(path, spool / self.name)
                self.assertEqual(os.listdir(spool), [self.name])
                self.assertEqual(mode(path), 0o600)
                self.assertEqual([mode(p) for p in (top, top / "state", spool.parent, spool)], [0o700] * 4)
                self.assertEqual(path.read_bytes(), (json.dumps(self.record, ensure_ascii=False) + "\n").encode("utf-8"))
                self.assertEqual(list(json.loads(path.read_bytes().decode("utf-8"))), list(d.KEYS))

    def test_an_existing_spool_is_left_as_it_is(self):
        spool = self.tmp / "spool"
        spool.mkdir()
        os.chmod(spool, 0o755)
        d.write_record(self.record, str(spool))   # a str serves as a Path does
        self.assertEqual(mode(spool), 0o755)
        self.assertEqual(os.listdir(spool), [self.name])

    def test_a_directory_another_declarer_makes_first_is_left_as_it_is(self):
        # Between write_record's look and its mkdir another declarer makes the directory: the spool
        # is there and writable, so the record is written, and that directory keeps the mode it has.
        make = os.mkdir
        for n, theirs in enumerate((("top",), ("spool",), ("top", "spool"))):
            with self.subTest(theirs=theirs):
                top = self.tmp / ("race-%d" % n)
                spool = top / "spool"
                lost = [{"top": top, "spool": spool}[name] for name in theirs]

                def racing(path, mode=0o777):
                    if Path(path) in lost:
                        make(path)
                        os.chmod(path, 0o755)
                    make(path, mode)

                with mock.patch.object(d.os, "mkdir", racing):
                    path = d.write_record(self.record, spool)
                self.assertEqual(path, spool / self.name)
                self.assertEqual(os.listdir(spool), [self.name])
                self.assertEqual(mode(path), 0o600)
                self.assertEqual([mode(p) for p in (top, spool)],
                                 [0o755 if p in lost else 0o700 for p in (top, spool)])

    def test_what_stands_where_the_spool_should_and_is_no_directory(self):
        # Neither is a directory "already there": each is still the OSError of a spool that cannot
        # be made or written, and neither is changed.
        make = os.mkdir
        raced = self.tmp / "raced"

        def racing(path, mode=0o777):
            Path(path).write_text("x")   # a file takes the spool's place before the mkdir
            make(path, mode)

        with mock.patch.object(d.os, "mkdir", racing):
            with self.assertRaises(OSError):
                d.write_record(self.record, raced)
        self.assertEqual(raced.read_text(), "x")
        dangling = self.tmp / "dangling"
        os.symlink(self.tmp / "nowhere", dangling)
        with self.assertRaises(OSError):
            d.write_record(self.record, dangling)
        self.assertTrue(dangling.is_symlink())
        self.assertEqual(sorted(os.listdir(self.tmp)), ["dangling", "raced"])

    def test_the_file_is_written_whole_then_renamed(self):
        seen = []
        rename = os.replace

        def spy(src, dst):
            seen.append((Path(src).parent, Path(src).name, Path(dst).name, mode(src), Path(src).read_bytes()))
            rename(src, dst)

        spool = self.tmp / "spool"
        with mock.patch.object(d.os, "replace", spy):
            path = d.write_record(self.record, spool)
        self.assertEqual(seen, [(spool, "." + self.name + ".tmp", self.name, 0o600, path.read_bytes())])

    def test_a_failed_write_leaves_nothing(self):   # Review Focus 5
        spool = self.tmp / "spool"
        with mock.patch.object(d.os, "replace", side_effect=OSError(28, "No space left on device")):
            with self.assertRaises(OSError):
                d.write_record(self.record, spool)
        self.assertEqual(os.listdir(spool), [])
        blocker = self.tmp / "a-file"
        blocker.write_text("x")
        for where in (blocker, blocker / "declarations"):
            with self.assertRaises(OSError):
                d.write_record(self.record, where)
        self.assertEqual(blocker.read_text(), "x")

    def test_a_write_that_fails_before_the_rename_leaves_nothing(self):   # Review Focus 5
        spool = self.tmp / "spool"
        for name in ("write", "fsync"):
            with self.subTest(failing=name):
                with mock.patch.object(d.os, name, side_effect=OSError(28, "No space left on device")):
                    with self.assertRaises(OSError):
                        d.write_record(self.record, spool)
                self.assertEqual(os.listdir(spool), [])

    def test_a_short_write_is_finished(self):
        write = os.write
        asked = []

        def half(fd, data):   # what a filling disk does before it refuses: it takes less than it was given
            asked.append(len(data))
            return write(fd, bytes(data)[:max(1, len(data) // 2)])

        with mock.patch.object(d.os, "write", half):
            path = d.write_record(self.record, self.tmp / "spool")
        self.assertEqual(path.read_bytes(), (json.dumps(self.record, ensure_ascii=False) + "\n").encode("utf-8"))
        self.assertGreater(len(asked), 2)
        self.assertEqual(os.listdir(self.tmp / "spool"), [self.name])

    def test_a_write_that_fails_part_way_leaves_nothing(self):   # Review Focus 5
        write = os.write
        asked = []

        def half_then_full(fd, data):
            asked.append(len(data))
            if len(asked) > 1:
                raise OSError(28, "No space left on device")
            return write(fd, bytes(data)[:len(data) // 2])

        with mock.patch.object(d.os, "write", half_then_full):
            with self.assertRaises(OSError):
                d.write_record(self.record, self.tmp / "spool")
        self.assertEqual((len(asked), os.listdir(self.tmp / "spool")), (2, []))

    def test_the_file_is_synced_before_it_is_renamed(self):
        order = []
        sync, rename = os.fsync, os.replace
        with mock.patch.object(d.os, "fsync", side_effect=lambda fd: (order.append("fsync"), sync(fd))[1]), \
                mock.patch.object(d.os, "replace", side_effect=lambda a, b: (order.append("replace"), rename(a, b))[1]):
            d.write_record(self.record, self.tmp / "spool")
        self.assertEqual(order, ["fsync", "replace"])

    @unittest.skipIf(os.geteuid() == 0, "root writes anywhere")
    def test_a_spool_that_refuses_writes(self):   # Review Focus 5
        spool = self.tmp / "read-only"
        spool.mkdir()
        os.chmod(spool, 0o500)
        self.addCleanup(os.chmod, spool, 0o700)
        with self.assertRaises(OSError):
            d.write_record(self.record, spool)
        self.assertEqual(os.listdir(spool), [])

    def test_the_id_names_the_file_and_nothing_else(self):
        for bad in ("../escape", "3F2B8C1D-6A4E-4F70-9B21-5C8D7E6F0A14", "3f2b8c1d-6a4e-1f70-9b21-5c8d7e6f0a14",
                    self.record["id"] + "\n", "x", "", None):
            with self.subTest(bad=ascii(bad)):
                with self.assertRaises(ValueError):
                    d.write_record({**self.record, "id": bad}, self.tmp / "spool")
        self.assertEqual(os.listdir(self.tmp), [])

    def test_the_largest_record_the_bounds_allow_fits_as_utf_8(self):   # Review Focus 1
        wide = "\U0001f680"
        argv = ["--ask", wide * 500, "--recommended", "A", "--blocking", "--deadline", "168h", "--default", "D",
                "--protected", "--risky", "--time-sensitive"]
        for letter in "ABCD":
            argv += ["--option", letter + "|" + letter + wide * 79 + "|" + wide * 200]
        record = d.build_record(argv, wide * 128, NOW)
        data = d.write_record(record, self.tmp / "spool").read_bytes()
        self.assertEqual(d.MAX_BYTES, 8192)
        self.assertLessEqual(len(data), d.MAX_BYTES)
        self.assertGreater(len(data), 7000)
        self.assertNotIn(b"\\u", data)
        self.assertEqual(json.loads(data.decode("utf-8")), record)

    def test_a_record_over_8_kib_is_refused(self):
        with self.assertRaises(d.Refused) as caught:
            d.write_record({**self.record, "ask": "x" * 8192}, self.tmp / "spool")
        self.assertEqual(str(caught.exception), "the record is over 8 KiB")
        self.assertEqual(os.listdir(self.tmp), [])

    def test_the_bound_is_8192_bytes_of_the_file(self):
        def padded(pad):   # an ask beyond ASCII, two bytes for its first character, so that bytes and characters differ
            return {**self.record, "ask": "\u00e9" + "x" * pad}

        def size(record):
            return len((json.dumps(record, ensure_ascii=False) + "\n").encode("utf-8"))

        pad = 8192 - size(padded(0))
        spool = self.tmp / "spool"
        path = d.write_record(padded(pad), spool)   # the bound itself is written
        self.assertEqual((path.stat().st_size, len(path.read_text(encoding="utf-8"))), (8192, 8191))
        with self.assertRaises(d.Refused) as caught:
            d.write_record(padded(pad + 1), spool)   # one byte over is not: 8,193 bytes, of 8,192 characters
        self.assertEqual(str(caught.exception), "the record is over 8 KiB")
        self.assertEqual(os.listdir(spool), [self.name])

    def test_text_that_cannot_be_utf_8_makes_nothing(self):
        with self.assertRaises(ValueError):
            d.write_record({**self.record, "ask": "half\udc80"}, self.tmp / "spool")
        self.assertEqual(os.listdir(self.tmp), [])


if __name__ == "__main__":
    unittest.main()
