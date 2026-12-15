"""Tests for global search (gsearch.py): code, symbols, caps, sessions/worktrees and the unknown kind."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

_TMP_HOME = tempfile.mkdtemp(prefix="lfg-gsearch-test-home-")
os.environ["LFG_HOME"] = _TMP_HOME
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import claudesess as CS  # noqa: E402
from lfgcore import dash  # noqa: E402
from lfgcore import gsearch as GS  # noqa: E402
from lfgcore import ui  # noqa: E402


def git(root, *args):
    return subprocess.run(["git", "-c", "user.email=t@example.com", "-c", "user.name=t", *args],
                          cwd=root, check=True, capture_output=True, text=True).stdout


class GlobalSearchTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.parent = tempfile.mkdtemp(prefix="lfg-gsearch-repos-")
        self.addCleanup(shutil.rmtree, self.parent, True)
        self.roots = {}
        for rid, folder, files in (
                ("alpha-aaaaaaaa", "alpha", {"a.py": "def hello_alpha():\n    return 'needle here'\n",
                                             "shared.txt": "nothing\n"}),
                ("beta-bbbbbbbb", "beta", {"b.py": "NEEDLE = 1\n", "notes.md": "a needle in prose\n"})):
            root = os.path.join(self.parent, folder)
            os.makedirs(root)
            git(root, "init", "-q", "-b", "main")
            for rel, text in files.items():
                with open(os.path.join(root, rel), "w") as fh:
                    fh.write(text)
            git(root, "add", "-A")
            git(root, "commit", "-q", "-m", "base")
            self.roots[rid] = root
        self.patch = mock.patch.object(dash, "repo_ids", lambda: list(self.roots))
        self.patch.start()
        self.addCleanup(self.patch.stop)
        self.root_patch = mock.patch.object(dash, "repo_root", lambda rid: self.roots.get(rid))
        self.root_patch.start()
        self.addCleanup(self.root_patch.stop)

    def test_code_finds_matches_in_both_repos_with_line_numbers(self):
        d = GS.search("code", "needle")
        self.assertEqual(d["kind"], "code")
        self.assertEqual(d["q"], "needle")
        self.assertFalse(d["truncated"])
        by = {g["repo"]: g for g in d["groups"]}
        self.assertEqual(set(by), {"alpha-aaaaaaaa", "beta-bbbbbbbb"})
        self.assertEqual({it["path"] for it in by["alpha-aaaaaaaa"]["items"]}, {"a.py"})
        hit = by["alpha-aaaaaaaa"]["items"][0]
        self.assertEqual((hit["line"], hit["path"]), (2, "a.py"))
        self.assertIn("needle", hit["preview"])
        self.assertEqual({it["path"] for it in by["beta-bbbbbbbb"]["items"]}, {"b.py", "notes.md"})
        self.assertEqual(by["beta-bbbbbbbb"]["name"], "beta")
        self.assertTrue(all(it["line"] >= 1 for g in d["groups"] for it in g["items"]))

    def test_min_length_and_unknown_kind(self):
        self.assertEqual(GS.search("code", "n"), {"kind": "code", "q": "n", "groups": [], "truncated": False})
        d = GS.search("nope", "needle")
        self.assertEqual(d["groups"], [])
        self.assertEqual(d["error"], "unknown kind")
        self.assertFalse(GS.search("code", "  ")["groups"])

    def test_result_cap_and_truncated(self):
        many = os.path.join(self.roots["alpha-aaaaaaaa"], "many.txt")
        with open(many, "w") as fh:
            fh.write("needle\n" * 30)
        git(self.roots["alpha-aaaaaaaa"], "add", "-A")
        git(self.roots["alpha-aaaaaaaa"], "commit", "-q", "-m", "many")
        d = GS.search("code", "needle", limit=10)
        self.assertTrue(d["truncated"])
        self.assertEqual(sum(len(g["items"]) for g in d["groups"]), 10)
        d = GS.search("code", "needle", limit=3)
        self.assertEqual(sum(len(g["items"]) for g in d["groups"]), 3)
        # the cap cuts across repos in order, keeping whole groups as far as they fit
        self.assertTrue(all(len(g["items"]) <= 3 for g in d["groups"]))

    def test_symbols_finds_a_def(self):
        d = GS.search("symbols", "hello_alpha")
        items = [it for g in d["groups"] for it in g["items"]]
        self.assertTrue(items)
        hit = next(it for it in items if it["path"] == "a.py")
        self.assertEqual((hit["line"], hit["kind"]), (1, "fn"))
        self.assertIn("hello_alpha", hit["title"])
        self.assertEqual({g["repo"] for g in d["groups"]}, {"alpha-aaaaaaaa"})

    def test_sessions_and_worktrees_are_lists_on_empty_data(self):
        empty = tempfile.mkdtemp(prefix="lfg-gsearch-empty-")
        self.addCleanup(shutil.rmtree, empty, True)
        with mock.patch.object(CS, "PROJECTS", empty):
            s = GS.search("sessions", "anything")
            self.assertEqual(s["kind"], "sessions")
            self.assertEqual(s["groups"], [])
            self.assertNotIn("error", s)
        w = GS.search("worktrees", "main")
        self.assertEqual(w["kind"], "worktrees")
        self.assertTrue(all(isinstance(g["items"], list) for g in w["groups"]))
        self.assertNotIn("error", w)
        self.assertTrue(all(it["branch"] for g in w["groups"] for it in g["items"]))
        w2 = GS.search("worktrees", "zzz-no-such-branch")
        self.assertEqual(w2["groups"], [])

    def test_route_uses_kind_q_and_limit(self):
        d = ui.api("gsearch", {"kind": ["code"], "q": ["needle"], "limit": ["2"]})
        self.assertEqual(d["kind"], "code")
        self.assertTrue(d["truncated"])
        self.assertEqual(sum(len(g["items"]) for g in d["groups"]), 2)
        self.assertEqual(ui.api("gsearch", {"q": ["needle"]})["kind"], "code")
        self.assertEqual(ui.api("gsearch", {"kind": ["code"], "q": ["x"]})["groups"], [])


if __name__ == "__main__":
    unittest.main()
