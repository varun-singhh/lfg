"""Tests for the god's-eye overview. Read-only, local, no network or real ~/.lfg.

Builds a fake enabled repo with a branch/worktree/session/run/PR and checks the grouping, enabled-repo
discovery and that no source files are written.
"""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import overview as O  # noqa: E402


class OverviewTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp(prefix="lfg-overview-home-")
        self.repo = tempfile.mkdtemp(prefix="lfg-overview-repo-")
        self.addCleanup(shutil.rmtree, self.home, True)
        self.addCleanup(shutil.rmtree, self.repo, True)
        old_home = C.LFG_HOME
        self.addCleanup(setattr, C, "LFG_HOME", old_home)
        C.LFG_HOME = self.home
        # enabled.json names this checkout, even though it has no graph state yet
        os.makedirs(C.lfg_path(), exist_ok=True)
        C.write_json(C.lfg_path("enabled.json"), {"everywhere": False, "repos": {self.repo: {"since": "now"}}})
        os.makedirs(os.path.join(self.repo, ".git"), exist_ok=True)
        C.write_json(C.lfg_path("graphs", "r1", "state.json"), {"repo_root": self.repo})
        self.addCleanup(lambda: shutil.rmtree(C.lfg_path("graphs", "r1"), True))
        # the graph id isn't deterministic in this fixture; make it the known one
        C.write_json(C.lfg_path("graphs", C.repo_id(self.repo), "state.json"), {"repo_root": self.repo})
        self.addCleanup(lambda: shutil.rmtree(C.lfg_path("graphs", C.repo_id(self.repo)), True))

    def test_enabled_repos_include_a_repo_without_a_graph(self):
        other = tempfile.mkdtemp(prefix="lfg-overview-nograph-")
        self.addCleanup(shutil.rmtree, other, True)
        C.write_json(C.lfg_path("enabled.json"), {"everywhere": False,
                                                   "repos": {self.repo: {"since": "now"},
                                                             other: {"since": "now"}}})
        repos = O._enabled_repos()
        roots = {r["root"] for r in repos}
        self.assertIn(os.path.realpath(other), roots)
        self.assertIn(os.path.realpath(self.repo), roots)

    def test_groups_sessions_runs_worktrees_and_prs_by_branch(self):
        rid = C.repo_id(self.repo)
        branches = {"local": ["main", "feat/ENG-123-login"], "merged": [], "default": "main",
                    "current": "feat/ENG-123-login"}
        sessions = {"sessions": [
            {"id": "s1", "title": "Build login", "branch": "feat/ENG-123-login", "state": "needs-you",
             "updated": "2026-12-01T10:00:00Z", "worktree_name": "feat-login", "issues": ["ENG-123"]},
        ]}
        runs = {"runs": [
            {"run": "20261201-1000-login", "title": "Login", "branch": "feat/ENG-123-login",
             "ready": "red", "stage": "build", "issue": "ENG-123", "created": "2026-12-01T10:00:00Z"},
        ]}
        prs = {"prs": [
            {"number": 7, "title": "Add login", "state": "OPEN", "url": "u", "headRefName": "feat/ENG-123-login",
             "baseRefName": "main", "updatedAt": "2026-12-01T11:00:00Z"},
        ]}
        with mock.patch.object(O, "_enabled_repos", return_value=[{"id": rid, "root": self.repo, "name": "app"}]), \
                mock.patch.object(O, "_worktrees",
                                  return_value=[{"path": "/tmp/wt", "branch": "feat/ENG-123-login"}]), \
                mock.patch.object(O, "_issue_keys", return_value=[]), \
                mock.patch("lfgcore.dash.git_branches", return_value=branches), \
                mock.patch("lfgcore.dash.runs", return_value=runs), \
                mock.patch("lfgcore.dash.pr_states", return_value=({}, {})), \
                mock.patch("lfgcore.claudesess.listing", return_value=sessions), \
                mock.patch("lfgcore.prreview.open_prs", return_value=prs):
            out = O.overview()
        self.assertEqual(out["totals"]["repos"], 1)
        repo = out["repos"][0]
        branch = next(b for b in repo["branches"] if b["branch"] == "feat/ENG-123-login")
        self.assertEqual(branch["counts"]["sessions"], 1)
        self.assertEqual(branch["counts"]["runs"], 1)
        self.assertEqual(branch["counts"]["worktrees"], 1)
        self.assertEqual(branch["counts"]["prs"], 1)
        self.assertIn("ENG-123", branch["issue_keys"])
        self.assertEqual(branch["tone"], "warn")  # a session needs you
        self.assertEqual(branch["status"], "needs you")
        self.assertEqual(repo["counts"]["needs_you"], 1)
        self.assertEqual(repo["counts"]["failing"], 0)

    def test_overview_does_not_write_source_files(self):
        before = {}
        for root, _dirs, files in os.walk(self.repo):
            for f in files:
                p = os.path.join(root, f)
                before[p] = os.path.getmtime(p)
        with mock.patch.object(O, "_enabled_repos", return_value=[]), \
                mock.patch("lfgcore.dash.repos", return_value={"repos": []}):
            O.overview()
        after = {}
        for root, _dirs, files in os.walk(self.repo):
            for f in files:
                p = os.path.join(root, f)
                after[p] = os.path.getmtime(p)
        self.assertEqual(before, after)


if __name__ == "__main__":
    unittest.main()
