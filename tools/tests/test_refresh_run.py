"""The refresh run, end to end, with fakes on PATH (design §14.3; contracts C9)."""
import contextlib
import fcntl
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import fakes

SCRIPT = Path(__file__).resolve().parents[1] / "agent_inbox_refresh.py"
IPHONE, IPAD = "00008150-000A1B2C3D4E5F60", "00008142-001C2D3E4F5A6B70"
DEVICES = [{"device_id": "7c1e2b9a40d3", "name": "iPhone", "udid": IPHONE},
           {"device_id": "5a6b7c8d9e0f", "name": "iPad", "udid": IPAD}]
REQUEST = "6f1c0a3e-2b4d-4e5f-8a9b-0c1d2e3f4a5b"


def stamp_in(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def load_script():
    """The script as a fresh module, for runs in this process."""
    spec = importlib.util.spec_from_file_location("agent_inbox_refresh", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def tool_step(argv):
    """A tool call's tool and step: `xcodebuild build`, `git archive`, `devicectl install app`, and so on."""
    if argv[0] == "xcrun":
        return " ".join(argv[1:2] + argv[3:5])
    if argv[0] == "xcodebuild":
        return "xcodebuild " + ("-version" if argv[1:] == ["-version"] else argv[-1])
    if argv[0] == "git":
        return "git " + argv[3]
    return " ".join(argv[:2])


class RunTests(unittest.TestCase):
    def setUp(self):
        # in the temp directory, not among John's checkouts (M63 of the whole-branch review)
        self.tmp = Path(tempfile.mkdtemp(prefix="refresh-test-"))
        self.addCleanup(shutil.rmtree, self.tmp)
        self.repo = self.tmp / "repo"
        project = self.repo / "app" / "AgentInbox.xcodeproj" / "project.pbxproj"
        project.parent.mkdir(parents=True)
        project.write_text("committed\n")
        git = ["git", "-C", str(self.repo), "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
        subprocess.run(["git", "-c", "init.defaultBranch=main", "init", "-q", str(self.repo)], check=True)
        subprocess.run([*git, "add", "-A"], check=True)
        subprocess.run([*git, "commit", "-qm", "app"], check=True)
        self.commit = subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
        project.write_text("uncommitted\n")  # the working tree differs from the approved commit
        self.state = self.tmp / "state"
        (self.state / "builds").mkdir(parents=True)
        (self.state / "refresh").mkdir()
        self.write("builds/approved.json", {"v": 1, "commit": self.commit, "approved_at": stamp_in(-3600),
                                            "approved_by": "terminal", "audit_seq": 905})
        self.write("refresh/devices.json", {"v": 1, "team_id": "ABCDE12345", "devices": DEVICES})
        self.devdir = self.tmp / "Xcode.app" / "Contents" / "Developer"
        self.devdir.mkdir(parents=True)
        self.behaviour = {"online": [IPHONE, IPAD], "state_dir": str(self.state)}
        fakes.install(self.tmp / "bin", self.tmp / "behaviour.json", self.tmp / "calls.jsonl")

    def write(self, name, doc):
        (self.state / name).write_text(json.dumps(doc))

    def installs(self, **devices):
        self.write("refresh/installs.json", {"v": 1, "last_request_id": None, "devices": devices})

    def fresh(self, days):
        return {"commit": self.commit, "expires_at": stamp_in(days * 86400), "installed_at": stamp_in(-86400), "run_id": REQUEST}

    def request(self, request_id=REQUEST, trigger="device", device_id="7c1e2b9a40d3"):
        name = next((d["name"] for d in DEVICES if d["device_id"] == device_id), None)
        self.write("refresh/request.json", {"v": 1, "request_id": request_id, "requested_at": stamp_in(-5), "trigger": trigger,
                                            "device_id": device_id, "device_name": name})

    def run_refresh(self, **env):
        (self.tmp / "behaviour.json").write_text(json.dumps(self.behaviour))
        return subprocess.run([sys.executable, "-I", str(SCRIPT), "--repo", str(self.repo), "--state-dir", str(self.state),
                               "--developer-dir", str(self.devdir), "--xcode-version", "27.2", "--xcode-build", "27B52"],
                              env={"PATH": f"{self.tmp / 'bin'}:/usr/bin:/bin", "HOME": str(self.tmp), "TZ": "UTC", **env},
                              capture_output=True, text=True, timeout=120)

    def run_in_process(self, refresh, *patches):
        """main() in this process, the fakes first on PATH and the patches applied: its exit status."""
        (self.tmp / "behaviour.json").write_text(json.dumps(self.behaviour))
        env = {"PATH": f"{self.tmp / 'bin'}:/usr/bin:/bin", "HOME": str(self.tmp), "TZ": "UTC"}
        with contextlib.ExitStack() as stack:
            stack.enter_context(mock.patch.dict(os.environ, env, clear=True))
            stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
            for patch in patches:
                stack.enter_context(patch)
            return refresh.main(["--repo", str(self.repo), "--state-dir", str(self.state), "--developer-dir", str(self.devdir),
                                 "--xcode-version", "27.2", "--xcode-build", "27B52"])

    def results(self):
        found = [json.loads(p.read_text()) for p in (self.state / "refresh" / "results").glob("*.json")]
        return sorted(found, key=lambda doc: doc["started_at"])

    def device(self, result, name):
        return next(d for d in result["devices"] if d["name"] == name)

    def calls(self, tool=None, word=None):
        lines = (self.tmp / "calls.jsonl").read_text().splitlines() if (self.tmp / "calls.jsonl").exists() else []
        found = [json.loads(line) for line in lines]
        return [c for c in found if (tool is None or c["tool"] == tool) and (word is None or word in c["argv"])]

    def test_a_device_request_builds_installs_and_reports(self):
        self.installs(**{"5a6b7c8d9e0f": self.fresh(7)})
        self.request()
        proc = self.run_refresh()
        self.assertEqual(proc.returncode, 0, proc.stderr)
        [result] = self.results()
        self.assertEqual((result["v"], result["trigger"], result["request_id"], result["commit"], result["status"]),
                         (1, "device", REQUEST, self.commit, "ok"))
        self.assertEqual(result["xcode"], {"developer_dir": str(self.devdir), "version": "27.2", "build": "27B52"})
        iphone = self.device(result, "iPhone")
        self.assertEqual((iphone["status"], iphone["cause"], iphone["udid"]), ("installed", None, IPHONE))
        self.assertGreater(datetime.fromisoformat(iphone["expires_at"]) - datetime.now(timezone.utc), timedelta(days=6, hours=23))
        self.assertEqual((self.device(result, "iPad")["status"], self.device(result, "iPad")["cause"]), ("skipped", None))
        [build] = self.calls("xcodebuild", "build")
        src = build["argv"][build["argv"].index("-project") + 1]
        self.assertEqual(build["argv"][build["argv"].index("-scheme") + 1:build["argv"].index("-scheme") + 7],
                         ["AgentInbox", "-configuration", "Release", "-destination", f"platform=iOS,id={IPHONE}", "-derivedDataPath"])
        for word in ("-allowProvisioningUpdates", "-allowProvisioningDeviceRegistration", "DEVELOPMENT_TEAM=ABCDE12345",
                     f"AI_BUILD_COMMIT={self.commit}"):
            self.assertIn(word, build["argv"])
        self.assertTrue(src.endswith("/app/AgentInbox.xcodeproj"))
        self.assertEqual({c["developer_dir"] for c in self.calls("xcodebuild") + self.calls("xcrun")}, {str(self.devdir)})
        result_file = next((self.state / "refresh" / "results").glob("*.json"))
        self.assertEqual(stat.S_IMODE(result_file.stat().st_mode), 0o600)
        installs = json.loads((self.state / "refresh" / "installs.json").read_text())
        self.assertEqual((installs["last_request_id"], installs["devices"]["7c1e2b9a40d3"]["commit"]), (REQUEST, self.commit))
        self.assertEqual(list((self.state / "refresh" / "work").iterdir()), [])

    def test_the_build_comes_from_git_objects(self):
        self.request()
        self.run_refresh()
        self.assertEqual({c["project_sha256"] for c in self.calls("xcodebuild", "build")},
                         {hashlib.sha256(b"committed\n").hexdigest()})

    def test_nightly_takes_only_due_devices(self):
        self.installs(**{"7c1e2b9a40d3": self.fresh(5), "5a6b7c8d9e0f": self.fresh(4)})
        self.run_refresh()
        [result] = self.results()
        self.assertEqual((result["trigger"], result["request_id"]), ("nightly", None))
        self.assertEqual([self.device(result, n)["status"] for n in ("iPhone", "iPad")], ["skipped", "installed"])

    def test_a_new_approved_commit_makes_every_device_due(self):
        self.installs(**{k: {**self.fresh(7), "commit": "0" * 40} for k in ("7c1e2b9a40d3", "5a6b7c8d9e0f")})
        self.run_refresh()
        self.assertEqual({d["status"] for d in self.results()[0]["devices"]}, {"installed"})

    def test_a_device_off_the_wifi(self):
        self.behaviour["online"] = [IPHONE]
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[0], "iPad")), ("skipped", "not_on_wifi"))
        self.request(request_id="7d2e1b4f-3c5e-4f60-9a1b-2c3d4e5f6a7b", device_id="5a6b7c8d9e0f")
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[1], "iPad")), ("failed", "not_on_wifi"))

    def test_the_six_day_floor(self):
        self.behaviour["profile_seconds"] = 6 * 86400 - 7 * 3600
        self.request()
        self.run_refresh()
        self.assertEqual((lambda d: (d["status"], d["cause"]))(self.device(self.results()[0], "iPhone")), ("failed", "profile_too_short"))
        self.assertEqual(self.calls("xcrun", "install"), [])

    def test_floor_holds_in_hera_zone(self):
        # Review Focus 2: 5 days 20 hours left is refused, whatever hera's zone; a naive local now sees over 6 days under PST or PDT.
        self.behaviour["profile_seconds"] = 6 * 86400 - 4 * 3600
        self.request()
        self.run_refresh(TZ="America/Los_Angeles")
        self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], "profile_too_short")

    def test_every_device_entry_carries_an_expiry(self):
        # Ruling F11 (C9.3): the new build's when installed; for failed and skipped, the one installs.json holds, else null.
        held = self.fresh(5)
        self.installs(**{"7c1e2b9a40d3": held})
        self.behaviour.update(online=[IPHONE], profile_seconds=6 * 86400 - 7 * 3600)
        self.request()
        self.run_refresh()
        [result] = self.results()
        self.assertEqual([tuple(self.device(result, n)[k] for k in ("status", "cause", "expires_at")) for n in ("iPhone", "iPad")],
                         [("failed", "profile_too_short", held["expires_at"]), ("skipped", "not_on_wifi", None)])

    def test_another_xcode_is_refused(self):
        self.behaviour["xcode"] = ["27.3", "27C10"]
        self.run_refresh()
        self.assertEqual({(d["status"], d["cause"]) for d in self.results()[0]["devices"]}, {("failed", "xcode_mismatch")})
        self.assertEqual(self.calls("xcodebuild", "build"), [])

    def test_failures_name_their_cause_and_keep_secrets_out(self):
        for output, cause in (("error: Your session has expired. Please log in.\nSigning as johnw@example.com", "session_expired"),
                              ("Command CodeSign failed: errSecInternalComponent", "keychain_locked")):
            with self.subTest(cause=cause):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                self.behaviour.update(build_output=output, build_rc=65)
                proc = self.run_refresh()
                iphone = self.device(self.results()[0], "iPhone")
                self.assertEqual((iphone["status"], iphone["cause"]), ("failed", cause))
                for text in (iphone["detail"], proc.stdout, proc.stderr):
                    self.assertNotIn("johnw@example.com", text)
                    self.assertNotIn("FAKE-PROFILE", text)

    def test_install_failures(self):
        for behaviour, cause in (({"install_output": "The tunnel connection failed", "install_rc": 1}, "tunnel_failed"),
                                 ({"install_output": "", "install_rc": 0, "confirm": "stale"}, "install_failed")):
            with self.subTest(cause=cause):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                self.behaviour.update(behaviour)
                self.run_refresh()
                self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], cause)

    def test_a_build_without_the_commit_is_not_installed(self):
        self.behaviour["embed_commit"] = False
        self.run_refresh()
        self.assertEqual(self.device(self.results()[0], "iPhone")["cause"], "build_failed")
        self.assertEqual(self.calls("xcrun", "install"), [])

    def test_an_unknown_commit_is_refused(self):
        self.write("builds/approved.json", {"v": 1, "commit": "0" * 40, "approved_at": stamp_in(0), "approved_by": "terminal", "audit_seq": 1})
        self.run_refresh()
        self.assertEqual({d["cause"] for d in self.results()[0]["devices"]}, {"other"})
        self.assertEqual(self.calls("xcodebuild", "build"), [])

    def test_a_request_is_handled_once(self):
        self.request()
        self.run_refresh()
        self.run_refresh()
        self.assertEqual([r["trigger"] for r in self.results()], ["device", "nightly"])

    def test_request_arriving_during_a_run_is_handled_in_that_run(self):
        # Review Focus 3
        later = "7d2e1b4f-3c5e-4f60-9a1b-2c3d4e5f6a7b"
        self.behaviour["request_during_build"] = {"v": 1, "request_id": later, "requested_at": stamp_in(0), "trigger": "manual",
                                                  "device_id": None, "device_name": None}
        self.assertEqual(self.run_refresh().returncode, 0)
        self.assertEqual([(r["trigger"], r["request_id"]) for r in self.results()], [("nightly", None), ("manual", later)])
        self.assertEqual(json.loads((self.state / "refresh" / "installs.json").read_text())["last_request_id"], later)

    def test_never_over_ssh(self):
        proc = self.run_refresh(SSH_CONNECTION="10.55.0.9 51022 10.55.0.1 22")
        self.assertEqual(proc.returncode, 2)
        self.assertIn("refused (ssh)", proc.stderr)
        self.assertFalse((self.state / "refresh" / "results").exists() and any((self.state / "refresh" / "results").iterdir()))
        self.assertEqual(self.calls(), [])

    def test_a_devices_file_without_a_team_is_refused(self):
        self.write("refresh/devices.json", {"v": 1, "devices": DEVICES})
        proc = self.run_refresh()
        self.assertEqual(proc.returncode, 2)
        self.assertIn("is not a readable devices file", proc.stderr)
        self.assertEqual((self.results(), self.calls()), ([], []))

    def test_a_run_in_progress_holds_the_lock(self):
        with open(self.state / "refresh" / "run.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            proc = self.run_refresh()
        self.assertEqual((proc.returncode, proc.stderr.strip()), (0, "another refresh is running"))
        self.assertEqual(self.results(), [])

    def test_the_build_resolves_no_packages(self):
        # The app plan's command (Task 29): the commit's own Package.resolved, never a resolution made that night.
        self.run_refresh()
        builds = self.calls("xcodebuild", "build")
        self.assertEqual(len(builds), 2)
        for build in builds:
            self.assertEqual(build["argv"][build["argv"].index("-allowProvisioningDeviceRegistration") + 1],
                             "-disableAutomaticPackageResolution")

    def test_a_compile_failure_naming_a_pairing_source(self):
        # Final review I1 and M3: the build's own cause, and the failing file named without the work directory.
        self.behaviour.update(build_rc=65, build_output=(
            "CompileSwift normal arm64 {src}/app/AgentInbox/Views/PairingView.swift (in target 'AgentInbox')\n"
            "{src}/app/AgentInbox/Views/StreamView.swift:42:7: error: cannot find 'streamRow' in scope\n** BUILD FAILED **"))
        self.request()
        self.run_refresh()
        iphone = self.device(self.results()[0], "iPhone")
        self.assertEqual((iphone["status"], iphone["cause"]), ("failed", "build_failed"))
        self.assertIn("src/app/AgentInbox/Views/StreamView.swift:42:7: error: cannot find 'streamRow' in scope", iphone["detail"])
        self.assertNotIn(str(self.tmp), iphone["detail"])

    def test_a_device_to_pair_again_fails_even_when_only_due(self):
        # Final review I2: info details' own answer names a cause only John can fix, so a nightly run reports it.
        self.installs(**{"7c1e2b9a40d3": self.fresh(7)})
        for output, cause in (("ERROR: The device must be paired before it can be used.", "device_unpaired"),
                              ("ERROR: The tunnel connection failed while the system tried to connect.", "tunnel_failed")):
            with self.subTest(cause=cause):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                self.behaviour.update(online=[IPHONE], details_output=output)
                self.run_refresh()
                [result] = self.results()
                ipad = self.device(result, "iPad")
                self.assertEqual((result["status"], ipad["status"], ipad["cause"]), ("failed", "failed", cause))
                self.assertEqual(self.calls("xcodebuild", "build"), [])

    def test_every_tool_call_has_its_time_limit(self):
        # Final review I3: devicectl gets its own --timeout and 60 s more; xcodebuild -version, git and security 120 s.
        refresh, seen = load_script(), []
        real = refresh._run

        def recording(argv, timeout, **kwargs):
            seen.append((tool_step(argv), timeout))
            return real(argv, timeout, **kwargs)
        self.installs(**{"5a6b7c8d9e0f": self.fresh(7)})
        self.request()
        self.assertEqual(self.run_in_process(refresh, mock.patch.object(refresh, "_run", recording)), 0)
        self.assertEqual(seen, [("xcodebuild -version", 120), ("git cat-file", 120), ("git archive", 120),
                                ("devicectl info details", 90), ("xcodebuild build", 3600), ("security cms", 120),
                                ("devicectl install app", 660), ("devicectl info apps", 180)])

    def test_devicectl_past_its_time(self):
        # Final review I3: a timed-out info details is not_on_wifi; a timed-out install or confirmation install_failed.
        for step, cause, limit in (("info details", "not_on_wifi", 90), ("install app", "install_failed", 660),
                                   ("info apps", "install_failed", 180)):
            with self.subTest(step=step):
                shutil.rmtree(self.state / "refresh" / "results", ignore_errors=True)
                (self.state / "refresh" / "installs.json").unlink(missing_ok=True)
                refresh = load_script()
                real = refresh._run

                def hung(argv, timeout, _step=f"devicectl {step}", **kwargs):
                    return (None, b"", b"") if tool_step(argv) == _step else real(argv, timeout, **kwargs)
                self.request()
                self.run_in_process(refresh, mock.patch.object(refresh, "_run", hung))
                iphone = self.device(self.results()[0], "iPhone")
                self.assertEqual((iphone["status"], iphone["cause"], iphone["detail"]),
                                 ("failed", cause, f"timed out after {limit} s"))

    def test_an_unexpected_error_is_reported_and_ends_with_1(self):
        refresh = load_script()
        self.installs(**{"5a6b7c8d9e0f": self.fresh(7)})
        self.request()
        boom = mock.patch.object(refresh.Pass, "refresh_device", side_effect=RuntimeError("boom"))
        self.assertEqual(self.run_in_process(refresh, boom), 1)
        [result] = self.results()
        iphone = self.device(result, "iPhone")
        self.assertEqual((result["status"], iphone["status"], iphone["cause"], iphone["detail"]),
                         ("failed", "failed", "other", "unexpected error: RuntimeError: boom"))
        self.assertEqual(list((self.state / "refresh" / "work").iterdir()), [])

    def test_a_killed_run_leaves_no_work_behind(self):
        # Final review M1: a run killed in a pass leaves its work directory, and the next run removes it.
        stale = self.state / "refresh" / "work" / "0b9c4f7e-1d2a-4c3b-8e5f-6a7b8c9d0e1f" / "7c1e2b9a40d3" / "DerivedData"
        stale.mkdir(parents=True)
        (stale / "Build.db").write_bytes(b"x" * 1024)
        self.installs(**{k: self.fresh(7) for k in ("7c1e2b9a40d3", "5a6b7c8d9e0f")})
        self.assertEqual(self.run_refresh().returncode, 0)
        self.assertEqual(list((self.state / "refresh" / "work").iterdir()), [])


if __name__ == "__main__":
    unittest.main()
