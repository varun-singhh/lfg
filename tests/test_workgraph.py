"""Work Graph tests: deterministic grouping, no mutation, manual corrections survive rebuilds."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from contextlib import ExitStack
from unittest import mock

_TMP_HOME = tempfile.mkdtemp(prefix="lfg-work-test-home-")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import workgraph as WG  # noqa: E402


class WorkGraphTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.root = tempfile.mkdtemp(prefix="lfg-work-repo-")
        subprocess.run(["git", "init", "-q", "-b", "main", self.root], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.email", "t@example.com"], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.name", "T"], check=True)
        with open(os.path.join(self.root, "a.txt"), "w") as fh:
            fh.write("a\n")
        subprocess.run(["git", "-C", self.root, "add", "."], check=True)
        subprocess.run(["git", "-C", self.root, "commit", "-qm", "init"], check=True)
        subprocess.run(["git", "-C", self.root, "checkout", "-qb", "ENG-123-feature"], check=True)
        self.rid = "repo-test-0001"
        C.write_json(C.lfg_path("graphs", self.rid, "state.json"), {"repo_root": self.root})
        run = C.lfg_path("runs", self.rid, "20260101-1000-test")
        os.makedirs(run, exist_ok=True)
        C.write_json(os.path.join(run, "run.json"), {"run": "20260101-1000-test", "branch": "ENG-123-feature",
                                                    "created": "2026-01-01T10:00:00+00:00", "issue": "ENG-123"})
        C.write_json(os.path.join(run, "ready.json"), {"green": False, "checks": [{"name": "tests"}],
                                                       "ts": "2026-01-01T11:00:00+00:00"})
        # Keep every test isolated from the real home's overrides.
        try:
            os.remove(WG._overrides_path())
        except OSError:
            pass
        self.addCleanup(shutil.rmtree, self.root, True)

    def _sessions(self, items):
        return mock.patch("lfgcore.claudesess.listing", return_value={"sessions": items})

    def _prs(self, items):
        stack = ExitStack()
        stack.enter_context(mock.patch("lfgcore.prreview.open_prs", return_value={"prs": items}))
        stack.enter_context(mock.patch("lfgcore.prreview.pending", return_value={"prs": []}))
        return stack

    def _issues(self, items):
        return mock.patch("lfgcore.dash.issues", return_value={"issues": items})

    def test_groups_by_issue_key_and_rolls_up_status(self):
        sessions = [{"id": "s1", "title": "Work on ENG-123", "state": "working", "branch": "ENG-123-feature",
                     "updated": "2026-01-02T10:00:00+00:00", "worktrees": []}]
        with self._sessions(sessions), self._prs([]), self._issues([]):
            data = WG.build(self.rid)
        self.assertEqual(data["count"], 1)
        it = data["items"][0]
        self.assertEqual(it["key"], "ENG-123")
        self.assertEqual(it["status"], "working")
        self.assertEqual(it["counts"]["sessions"], 1)
        self.assertEqual(it["counts"]["runs"], 1)
        self.assertEqual(it["counts"]["checks"], 1)
        self.assertEqual(it["checks"][0]["green"], False)
        self.assertEqual(it["worktrees"], [])
        self.assertTrue(it["url"].startswith("#work/"))

    def test_failing_checks_and_needs_you_status(self):
        with self._sessions([{"id": "s1", "title": "x", "state": "needs-you", "branch": "ENG-123-feature"}]), \
                self._prs([]), self._issues([]):
            it = WG.build(self.rid)["items"][0]
        self.assertEqual(it["status"], "needs-you")
        with self._sessions([]), self._prs([]), self._issues([]):
            it = WG.build(self.rid)["items"][0]
        self.assertEqual(it["status"], "failing")

    def test_pr_attaches_by_head_branch(self):
        pr = {"number": 42, "title": "ENG-123 Add feature", "headRefName": "ENG-123-feature",
              "baseRefName": "main", "state": "OPEN", "url": "https://github.com/x/y/pull/42"}
        C.write_json(C.lfg_path("runs", self.rid, "20260101-1000-test", "ready.json"),
                    {"green": True, "checks": [{"name": "tests"}], "ts": "2026-01-01T11:00:00+00:00"})
        with self._sessions([]), self._prs([pr]), self._issues([]):
            it = WG.build(self.rid)["items"][0]
        self.assertEqual(it["prs"][0]["number"], 42)
        self.assertEqual(it["status"], "active")

    def test_merged_pr_marks_done(self):
        pr = {"number": 42, "title": "ENG-123 Add feature", "headRefName": "ENG-123-feature",
              "baseRefName": "main", "state": "MERGED", "url": "u"}
        with self._sessions([]), self._prs([pr]), self._issues([]):
            it = WG.build(self.rid)["items"][0]
        self.assertEqual(it["status"], "done")

    def test_manual_merge_and_rename_survive_rebuild(self):
        # A session with no branch becomes a separate "sessions" item; merge it into ENG-123.
        sessions = [{"id": "s1", "title": "Unlinked chat", "state": "saved", "branch": ""}]
        with self._sessions(sessions), self._prs([]), self._issues([]):
            data = WG.build(self.rid)
            keys = {i["key"] for i in data["items"]}
            self.assertIn("sessions", keys)
            WG.save_correction(self.rid, "merge", {"target": "ENG-123", "sources": ["sessions"]})
            WG.save_correction(self.rid, "rename", {"key": "ENG-123", "title": "Rate limiting"})
            data = WG.build(self.rid)
        it = next(i for i in data["items"] if i["key"] == "ENG-123")
        self.assertEqual(it["title"], "Rate limiting")
        self.assertEqual(it["confidence"], "manual")
        self.assertEqual(it["counts"]["sessions"], 1)
        self.assertNotIn("sessions", {i["key"] for i in data["items"]})
        # A fresh build reads the persisted overrides.
        self.assertEqual(WG.overrides()[self.rid]["rename"]["ENG-123"], "Rate limiting")

    def test_timeline_includes_session_run_check(self):
        sessions = [{"id": "s1", "title": "Work", "state": "saved", "branch": "ENG-123-feature",
                     "updated": "2026-01-02T10:00:00+00:00"}]
        with self._sessions(sessions), self._prs([]), self._issues([]):
            it = WG.item(self.rid, WG.build(self.rid)["items"][0]["id"])
        kinds = {e["kind"] for e in it["timeline"]}
        self.assertIn("session", kinds)
        self.assertIn("run", kinds)
        self.assertIn("check", kinds)

    def test_does_not_mutate_git(self):
        before = subprocess.check_output(["git", "-C", self.root, "status", "--porcelain"])
        with self._sessions([]), self._prs([]), self._issues([]):
            WG.build(self.rid)
        after = subprocess.check_output(["git", "-C", self.root, "status", "--porcelain"])
        self.assertEqual(before, after)

    def test_status_summary(self):
        with self._sessions([]), self._prs([]), self._issues([]):
            s = WG.status_summary(self.rid)
        self.assertEqual(s["count"], 1)
        self.assertEqual(s["failing"], 1)

    def test_unknown_repo_is_empty(self):
        with self._issues([]):
            self.assertEqual(WG.build("does-not-exist")["count"], 0)


if __name__ == "__main__":
    unittest.main()
