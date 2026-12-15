"""Plan limits for the menu-bar item, the `/` menu's Claude Code commands, and what a notification opens."""
import os
import sys
import tempfile
import time
import types
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import claudesess as CS  # noqa: E402
from lfgcore import common as C  # noqa: E402
from lfgcore import desktop as D  # noqa: E402


class LimitsAndCommandsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="lfg-extras-")
        self._home, self._lfg = C.HOME, C.LFG_HOME
        C.HOME, C.LFG_HOME = self.tmp, os.path.join(self.tmp, ".lfg")

    def tearDown(self):
        C.HOME, C.LFG_HOME = self._home, self._lfg

    def test_limits_come_from_claude_codes_rate_limit_event(self):
        self.assertEqual(CS.limits(), {"known": False})
        soon = time.time() + 3600
        CS.save_limits({"status": "allowed", "unifiedWindows": {
            "five_hour": {"utilization": 0.27, "resetsAt": soon, "status": "allowed"},
            "seven_day": {"utilization": 0.04, "resetsAt": soon * 1000, "status": "allowed"}}})
        got = CS.limits()
        self.assertTrue(got["known"])
        self.assertEqual(got["windows"]["five_hour"]["left"], 73.0)
        self.assertEqual(got["windows"]["seven_day"]["left"], 96.0)
        self.assertAlmostEqual(got["windows"]["seven_day"]["resets_at"], soon, places=0)  # milliseconds read as seconds
        # A window whose reset time passed starts again from nothing used.
        CS.save_limits({"unifiedWindows": {"five_hour": {"utilization": 0.9, "resetsAt": time.time() - 5}}})
        self.assertEqual(CS.limits()["windows"]["five_hour"]["left"], 100.0)
        # Older shape: one window named by rateLimitType.
        CS.save_limits({"rateLimitType": "five_hour", "utilization": 50, "resetsAt": soon})
        self.assertEqual(CS.limits()["windows"]["five_hour"]["left"], 50.0)
        CS.save_limits({"status": "allowed"})  # nothing to keep: the last limits stay
        self.assertEqual(CS.limits()["windows"]["five_hour"]["left"], 50.0)

    def test_slash_menu_lists_claude_code_custom_and_reported_commands(self):
        os.makedirs(os.path.join(self.tmp, ".claude", "commands", "git"))
        with open(os.path.join(self.tmp, ".claude", "commands", "git", "tidy.md"), "w") as fh:
            fh.write("---\ndescription: Tidy the branch\n---\nDo it.\n")
        repo = os.path.join(self.tmp, "repo")
        os.makedirs(os.path.join(repo, ".claude", "commands"))
        with open(os.path.join(repo, ".claude", "commands", "ship-it.md"), "w") as fh:
            fh.write("Ship the current branch\n")
        CS._remember_commands(["compact", "my-plugin:deploy", "git:tidy"])
        got = {x["v"]: x for x in CS.commands(repo)["commands"]}
        self.assertEqual(got["/git:tidy"]["g"], "Your commands")
        self.assertEqual(got["/git:tidy"]["d"], "Tidy the branch")
        self.assertEqual(got["/ship-it"]["d"], "Ship the current branch")
        self.assertEqual(got["/compact"]["g"], "Claude Code")
        self.assertEqual(got["/my-plugin:deploy"]["g"], "Plugin commands")
        self.assertIn("/security-review", got)
        self.assertEqual(sum(1 for v in got if v == "/git:tidy"), 1)

    def test_notification_opens_the_session_that_waits(self):
        old = types.SimpleNamespace(state="needs-you", sid="a" * 36, rid="r1", title="Old one",
                                    pending={"x": {"kind": "permission", "tool": "Bash", "at": "2026-01-01T00:00:00"}})
        new = types.SimpleNamespace(state="needs-you", sid="b" * 36, rid="r2", title="Fix login",
                                    pending={"y": {"kind": "question", "at": "2026-02-01T00:00:00",
                                                   "input": {"questions": [{"question": "Which  database?"}]}}})
        busy = types.SimpleNamespace(state="working", sid="c" * 36, rid="r3", title="Busy", pending={})
        with mock.patch.object(D, "_live_sessions", return_value=[old, busy, new]):
            need = D._first_need()
        self.assertEqual(need["href"], "#sessions/" + "b" * 36)
        self.assertEqual(need["repo"], "r2")
        self.assertEqual(need["what"], "has a question")
        self.assertEqual(need["headline"], "Claude has a question in “Fix login”")
        self.assertEqual(need["detail"], "Which database?")
        with mock.patch.object(D, "_live_sessions", return_value=[busy]):
            self.assertIsNone(D._first_need())


if __name__ == "__main__":
    unittest.main()
