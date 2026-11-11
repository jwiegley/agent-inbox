"""The refresh LaunchAgent (design §14.3, §18)."""
import importlib.util
import plistlib
import unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parents[1]
PLIST = TOOLS / "com.newartisans.agent-inbox.refresh.plist"
STATE = "/Users/johnw/.local/share/agent-inbox"


class LaunchAgentTests(unittest.TestCase):
    def setUp(self):
        with PLIST.open("rb") as f:
            self.job = plistlib.load(f)

    def test_the_job(self):
        self.assertEqual(self.job["Label"], "com.newartisans.agent-inbox.refresh")
        self.assertEqual(self.job["ProgramArguments"],
                         ["/etc/profiles/per-user/johnw/bin/python3", "-I", "/Users/johnw/src/sys/agent-inbox/tools/agent_inbox_refresh.py",
                          "--repo", "/Users/johnw/src/sys/agent-inbox", "--state-dir", STATE,
                          "--developer-dir", "/Applications/Xcode.app/Contents/Developer",
                          "--xcode-version", "27.2", "--xcode-build", "27B52"])
        self.assertEqual(self.job["StartCalendarInterval"], {"Hour": 3, "Minute": 30})
        self.assertEqual(self.job["WatchPaths"], [f"{STATE}/refresh/request.json"])
        self.assertEqual(self.job["LimitLoadToSessionType"], "Aqua")   # John's GUI login session, never an SSH one
        self.assertIs(self.job["RunAtLoad"], False)
        self.assertEqual(self.job["EnvironmentVariables"], {"PATH": "/usr/bin:/bin:/usr/sbin:/sbin"})
        self.assertEqual((self.job["StandardOutPath"], self.job["StandardErrorPath"]), (f"{STATE}/refresh/launchd.log",) * 2)
        self.assertFalse({"UserName", "GroupName", "RootDirectory", "KeepAlive"} & set(self.job))
        self.assertEqual(set(self.job), {"Label", "ProgramArguments", "StartCalendarInterval", "WatchPaths", "LimitLoadToSessionType",
                                         "RunAtLoad", "EnvironmentVariables", "StandardOutPath", "StandardErrorPath"})

    def test_its_arguments_parse(self):
        spec = importlib.util.spec_from_file_location("agent_inbox_refresh", TOOLS / "agent_inbox_refresh.py")
        refresh = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(refresh)
        args = refresh.build_parser().parse_args(self.job["ProgramArguments"][3:])
        self.assertEqual((args.xcode_version, args.xcode_build, args.scheme), ("27.2", "27B52", "AgentInbox"))


if __name__ == "__main__":
    unittest.main()
