"""The refresh script's rules (design §14.3; contracts C9.3)."""
import importlib.util
import json
import os
import plistlib
import signal
import stat
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

SCRIPT = Path(__file__).resolve().parents[1] / "agent_inbox_refresh.py"
_spec = importlib.util.spec_from_file_location("agent_inbox_refresh", SCRIPT)
r = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(r)

NOW = datetime(2026, 11, 8, 11, 30, tzinfo=timezone.utc)
COMMIT = "f2a6152a425ce760d7972b61b791453e3ea785be"


def kill_all(leader, *pids):
    """SIGKILL to the leader's group and to each process, whichever still exists."""
    for kill, target in ((os.killpg, leader), (os.kill, leader), *((os.kill, pid) for pid in pids)):
        try:
            kill(target, signal.SIGKILL)
        except ProcessLookupError:
            pass


def gone(probe, seconds=5.0):
    """Whether probe() raises ProcessLookupError within seconds: what it signals no longer exists."""
    deadline = time.monotonic() + seconds
    while True:
        try:
            probe()
        except ProcessLookupError:
            return True
        if time.monotonic() >= deadline:
            return False
        time.sleep(0.05)


class RefreshRuleTests(unittest.TestCase):
    def test_refuse_reason(self):
        self.assertIsNone(r.refuse_reason({"HOME": "/Users/johnw"}, 501))
        self.assertEqual(r.refuse_reason({}, 0), "root")
        for key in ("SSH_CONNECTION", "SSH_CLIENT", "SSH_TTY"):
            self.assertEqual(r.refuse_reason({key: "10.55.0.9 51022 10.55.0.1 22"}, 501), "ssh")
        self.assertIsNone(r.refuse_reason({"SSH_TTY": ""}, 501))

    def test_stamp_is_utc_with_milliseconds(self):
        pst = timezone(timedelta(hours=-8))
        self.assertEqual(r.stamp(datetime(2026, 11, 7, 14, 20, 5, 123456, tzinfo=pst)), "2026-11-07T22:20:05.123Z")
        self.assertEqual(r.parse_stamp("2026-11-07T22:20:05.123Z"), datetime(2026, 11, 7, 22, 20, 5, 123000, tzinfo=timezone.utc))

    def test_profile_expiry_is_utc(self):
        # Review Focus 2: plistlib gives a naive UTC datetime.
        xml = plistlib.dumps({"ExpirationDate": datetime(2026, 11, 14, 11, 30), "Name": "iOS Team Provisioning Profile: *"})
        self.assertEqual(r.profile_expiry(xml), datetime(2026, 11, 14, 11, 30, tzinfo=timezone.utc))

    def test_the_six_day_floor(self):
        self.assertTrue(r.long_enough(NOW + timedelta(days=6), NOW))
        self.assertFalse(r.long_enough(NOW + timedelta(days=6) - timedelta(seconds=1), NOW))

    def test_a_device_is_due_from_day_four(self):
        record = {"commit": COMMIT, "expires_at": "2026-11-12T11:30:00.000Z"}  # 4 days after NOW
        self.assertTrue(r.due(None, COMMIT, NOW))
        self.assertTrue(r.due(record, COMMIT, NOW))
        self.assertFalse(r.due({**record, "expires_at": "2026-11-12T11:30:01.000Z"}, COMMIT, NOW))
        self.assertTrue(r.due({**record, "expires_at": "2026-11-15T11:30:00.000Z"}, "0" * 40, NOW))

    def test_classify(self):
        for output, step, cause in (("error: Your session has expired. Please log in.", "build", "session_expired"),
                                    ("Command CodeSign failed with a nonzero exit code: errSecInternalComponent", "build", "keychain_locked"),
                                    ("ERROR: The tunnel connection failed while the system tried to connect", "install", "tunnel_failed"),
                                    ("The device is not paired with this Mac", "install", "device_unpaired"),
                                    ("Unable to Verify App: an internet connection is required", "install", "ppq_unavailable"),
                                    ("** BUILD FAILED **", "build", "build_failed"),
                                    ("ERROR: Failed to install the app on the device", "install", "install_failed"),
                                    ("ERROR: Could not find the pairing record for this device", "install", "device_unpaired"),
                                    ("The device must be paired before it can be used", "install", "device_unpaired"),
                                    ("PPQ did not answer", "install", "ppq_unavailable"),
                                    # Final review I1: devicectl's causes come from devicectl's output only.
                                    ("ERROR: The tunnel connection failed", "build", "build_failed"),
                                    ("The device is not paired with this Mac", "build", "build_failed"),
                                    ("Unable to Verify App", "build", "build_failed"),
                                    ("Starting the pairing session", "install", "install_failed"),
                                    ("ModuleCache.noindex/3PPQ5XKZ2/Foundation.pcm is stale", "install", "install_failed")):
            with self.subTest(output=output, step=step):
                self.assertEqual(r.classify(output, step), cause)

    def test_a_compile_failure_that_names_a_pairing_source_is_build_failed(self):
        # Final review I1: the app's own Pairing sources and the module cache's hashes are no device's cause.
        log = ("CompileSwift normal arm64 /w/src/app/AgentInbox/Views/PairingView.swift (in target 'AgentInbox')\n"
               "CompileSwift normal arm64 /w/src/app/AgentInboxCore/App/PairingFlow.swift (in target 'AgentInboxCore')\n"
               "/w/DerivedData/ModuleCache.noindex/3PPQ5XKZ2/Foundation.pcm\n"
               "/w/src/app/AgentInbox/Views/StreamView.swift:42:7: error: cannot find 'streamRow' in scope\n"
               "** BUILD FAILED **")
        self.assertEqual(r.classify(log, "build"), "build_failed")

    def test_scrub_keeps_the_tail_and_no_secrets(self):
        secrets = ("johnw@example.com", "MIIBszCCAVmgAwIBAgIU", "ghp_A1b2C3d4E5f6G7h8I9j0",
                   "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo0MTIzNDU2Nzg5")
        text = ("\n".join(f"step {i}" for i in range(400)) + f"\nSigning as {secrets[0]}\n"
                f"-----BEGIN CERTIFICATE-----\n{secrets[1]}\n-----END CERTIFICATE-----\n"
                f"token={secrets[2]} blob {secrets[3]}\n** BUILD FAILED **\n")
        detail = r.scrub(text)
        self.assertLessEqual(len(detail), 2000)
        self.assertTrue(detail.endswith("** BUILD FAILED **"))
        for secret in secrets:
            self.assertNotIn(secret, detail)

    def test_write_json_atomic(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "results" / "run.json"
            path.parent.mkdir(mode=0o700)
            r.write_json_atomic(path, {"v": 1, "status": "ok"})
            self.assertEqual(json.loads(path.read_text()), {"v": 1, "status": "ok"})
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
            self.assertEqual(os.listdir(path.parent), ["run.json"])

    def test_run_status(self):
        self.assertEqual(r.run_status([]), "ok")
        self.assertEqual(r.run_status([{"status": "installed"}, {"status": "skipped"}]), "ok")
        self.assertEqual(r.run_status([{"status": "installed"}, {"status": "failed"}]), "partial")
        self.assertEqual(r.run_status([{"status": "failed"}, {"status": "skipped"}]), "failed")

    def test_stamp_refuses_a_naive_time(self):
        # Review Focus 2: a naive time has no zone, and astimezone() would read it in hera's.
        with self.assertRaises(ValueError):
            r.stamp(datetime(2026, 11, 14, 11, 30))

    def test_parse_stamp_takes_only_the_c0_3_form(self):
        # Anything else could come back naive, or in another zone.
        for text in ("2026-11-07", "2026-11-07T22:20:05Z", "2026-11-07T22:20:05.123456Z",
                     "2026-11-07T22:20:05.123+00:00", "2026-11-07 22:20:05.123Z"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                r.parse_stamp(text)

    def test_scrub_masks_a_key_in_any_case_spacing_or_quotes(self):
        for text in ("Password: example-only", "API_KEY = example-only", 'secret="two words"'):
            with self.subTest(text=text):
                self.assertEqual(r.scrub(text), "<key>=<redacted>")

    def test_scrub_masks_a_json_quoted_key(self):
        # Final review M3: the key's own closing quote comes before the colon.
        self.assertEqual(r.scrub('{"password": "hunter2", "api_key": "abc123"}'), '{"<key>=<redacted>, "<key>=<redacted>}')

    def test_scrub_keeps_the_last_40_lines(self):
        detail = r.scrub("\n".join(f"line {i}" for i in range(100)))
        self.assertEqual(detail.splitlines(), [f"line {i}" for i in range(60, 100)])

    def test_scrub_keeps_the_tail_of_a_long_line(self):
        detail = r.scrub("".join(f"{i:03d} " for i in range(200)), limit=40)
        self.assertEqual(detail, "".join(f"{i:03d} " for i in range(190, 200)).strip())

    def test_run_command_kills_the_whole_group_on_timeout(self):
        # Final review I3: a tool that outlives its time is killed with every process it started.
        started = time.monotonic()
        code, output = r.run_command(["/bin/sh", "-c", "sleep 30 & echo $$ $!; exec sleep 30"], 1)
        self.assertLess(time.monotonic() - started, 10)
        self.assertIsNone(code)
        leader, background = map(int, output.split())
        self.addCleanup(kill_all, leader, background)  # nothing outlives the test, even when it fails
        self.assertTrue(gone(lambda: os.killpg(leader, 0)))
        # The re-review's N2: the background sleep too, so that a kill of the leader alone fails here.
        self.assertTrue(gone(lambda: os.kill(background, 0)))

    def test_run_kills_the_whole_group_when_interrupted(self):
        # The re-review's N1: Ctrl-C, or the SIGTERM or SIGHUP that main raises, ends the running tool too.
        with tempfile.TemporaryDirectory() as tmp:
            pids = Path(tmp) / "pids"

            def interrupted(process, *args, **kwargs):
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline and len(pids.read_text().split() if pids.exists() else ()) < 2:
                    time.sleep(0.02)
                raise KeyboardInterrupt

            with mock.patch.object(r.subprocess.Popen, "communicate", interrupted), self.assertRaises(KeyboardInterrupt):
                r._run(["/bin/sh", "-c", 'sleep 30 & echo $$ $! > "$0"; exec sleep 30', str(pids)], 30)
            leader, background = map(int, pids.read_text().split())
        self.addCleanup(kill_all, leader, background)
        self.assertTrue(gone(lambda: os.killpg(leader, 0)))
        self.assertTrue(gone(lambda: os.kill(background, 0)))

    def test_scrub_masks_an_unterminated_pem_block_to_the_end(self):
        # A block cut off before its END line: its short last line is under the 40-character rule.
        text = f"** BUILD FAILED **\n-----BEGIN PRIVATE KEY-----\n{'A' * 64}\nZm9vYmFy\n"
        self.assertEqual(r.scrub(text), "** BUILD FAILED **\n<pem>")


if __name__ == "__main__":
    unittest.main()
