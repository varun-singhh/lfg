"""Personal Brain tests: privacy, lifecycle, retrieval, staleness, feedback parsing."""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import brain as B  # noqa: E402
from lfgcore import common as C  # noqa: E402


class BrainTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="lfg-brain-test-home-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self._old_home = C.LFG_HOME
        C.LFG_HOME = self.tmp
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)
        C.ensure_dir(C.LFG_HOME)
        patcher = mock.patch("lfgcore.dash.knowledge", return_value={"available": False})
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_propose_is_personal_and_proposed_by_default(self):
        item = B.propose({"statement": "Money is integer cents", "rationale": "No floats", "repo": "r1"})
        self.assertEqual(item["scope"], "personal")
        self.assertEqual(item["status"], "proposed")
        self.assertEqual(item["confidence"], "derived")
        self.assertTrue(item["id"])

    def test_accept_makes_human_confirmed(self):
        item = B.propose({"statement": "Cursor pagination", "repo": "r1"})
        accepted = B.accept(item["id"])
        self.assertEqual(accepted["status"], "accepted")
        self.assertEqual(accepted["confidence"], "human-confirmed")

    def test_personal_never_exported(self):
        B.propose({"statement": "Private note", "scope": "personal", "repo": "r1"})
        B.accept(B.propose({"statement": "Team rule", "scope": "shareable", "repo": "r1"})["id"],
                 scope="shareable")
        out = B.exportable(rid="r1")
        self.assertEqual([i["statement"] for i in out], ["Team rule"])

    def test_retrieval_excludes_personal(self):
        B.propose({"statement": "Secret personal preference", "scope": "personal", "repo": "r1"})
        accepted = B.accept(B.propose({"statement": "ENG-123 uses cursor pagination",
                                       "scope": "repository", "repo": "r1"})["id"])
        work = {"key": "ENG-123", "branch": "eng-123-x", "worktrees": [], "prs": []}
        got = B.for_work("r1", work)
        self.assertEqual([x["id"] for x in got], [accepted["id"]])
        self.assertNotIn("personal", [x["scope"] for x in got])

    def test_feedback_dict_is_read_by_key(self):
        C.write_json(C.lfg_path("feedback", "r1.json"),
                     {"finding-1": {"verdict": "reject", "note": "Design system handles it", "run": "run1"}})
        B.rebuild("r1")
        items = [i for i in B.items("r1") if i["type"] == "suppression"]
        self.assertEqual(len(items), 1)
        self.assertIn("finding-1", items[0]["id"])
        self.assertEqual(items[0]["rationale"], "Design system handles it")

    def test_knowledge_kind_mapping(self):
        C.ensure_dir(C.lfg_path("repos", "r1", "knowledge"))
        C.write_text(C.lfg_path("repos", "r1", "knowledge", "2026-01-01-lesson.md"),
                     "# A lesson\n\n> lesson · 2026-01-01\n\nUse a queue.\n")
        B.rebuild("r1")
        kinds = {i["type"] for i in B.items("r1")}
        self.assertIn("learning", kinds)
        self.assertNotIn("lesson", kinds)

    def test_verify_marks_stale_without_deleting(self):
        item = B.propose({"statement": "Old path", "paths": ["no/such/file.py"], "repo": "r1"})
        B.accept(item["id"])
        root = tempfile.mkdtemp(prefix="lfg-brain-repo-")
        self.addCleanup(shutil.rmtree, root, True)
        result = B.verify(item["id"], root)
        self.assertIn("missing path: no/such/file.py", result["stale"])
        self.assertIsNotNone(B.get(item["id"]))

    def test_secret_scan(self):
        self.assertTrue(B.scan_secrets("api_key = abcdef1234567890"))
        self.assertTrue(B.scan_secrets("-----BEGIN PRIVATE KEY-----"))
        self.assertFalse(B.scan_secrets("Pagination is cursor-based"))
        self.assertIn("[redacted]", B.redact("token: abcdef1234567890"))

    def test_stats(self):
        B.propose({"statement": "A", "scope": "personal", "repo": "r1"})
        B.accept(B.propose({"statement": "B", "scope": "repository", "repo": "r1"})["id"])
        s = B.stats("r1")
        self.assertEqual(s["count"], 2)
        self.assertEqual(s["personal"], 1)
        self.assertEqual(s["accepted"], 1)


if __name__ == "__main__":
    unittest.main()
