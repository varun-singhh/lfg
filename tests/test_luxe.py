"""LFG Luxe's finishing moves: branch state, commit, and Create PR (push + gh), against a scratch repo and remote."""
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import editor as E  # noqa: E402
from lfgcore import luxe as LX  # noqa: E402

GIT_ENV = {"GIT_AUTHOR_NAME": "T", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "T",
           "GIT_COMMITTER_EMAIL": "t@example.com"}


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, check=True, text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE).stdout.strip()


class LuxeShipTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="lfg-luxe-")
        self.env = mock.patch.dict(os.environ, GIT_ENV)
        self.env.start()
        self.remote = os.path.join(self.tmp, "remote.git")
        subprocess.run(["git", "init", "--bare", "-q", "-b", "main", self.remote], check=True)
        self.root = os.path.join(self.tmp, "repo")
        subprocess.run(["git", "init", "-q", "-b", "main", self.root], check=True)
        with open(os.path.join(self.root, "app.py"), "w") as fh:
            fh.write("print('hi')\n")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-qm", "first")
        git(self.root, "remote", "add", "origin", "https://github.com/acme/app.git")
        git(self.root, "remote", "set-url", "--push", "origin", self.remote)
        git(self.root, "push", "-q", "origin", "main")
        git(self.root, "fetch", "-q", self.remote, "main:refs/remotes/origin/main")
        # a fake gh that records its arguments and prints a PR link
        self.bin = os.path.join(self.tmp, "bin")
        os.makedirs(self.bin)
        self.log = os.path.join(self.tmp, "gh.log")
        gh = os.path.join(self.bin, "gh")
        with open(gh, "w") as fh:
            fh.write("#!/bin/sh\necho \"$@\" >> %s\n"
                     "case \"$1 $2\" in 'pr create') echo https://github.com/acme/app/pull/7 ;; *) exit 1 ;; esac\n"
                     % self.log)
        os.chmod(gh, os.stat(gh).st_mode | stat.S_IEXEC)
        self.path = mock.patch.dict(os.environ, {"PATH": self.bin + os.pathsep + os.environ.get("PATH", "")})
        self.path.start()
        E._PR_CACHE.clear()
        LX._STATE_CACHE.clear()

    def tearDown(self):
        self.path.stop()
        self.env.stop()

    def write(self, name, text):
        with open(os.path.join(self.root, name), "w") as fh:
            fh.write(text)

    def test_state_counts_changes_and_knows_the_base(self):
        self.write("app.py", "print('hello')\nprint('more')\n")
        self.write("new.py", "x = 1\n")
        st = LX.state(self.root)
        self.assertEqual(st["branch"], "main")
        self.assertEqual(st["base"], "main")
        self.assertTrue(st["on_base"])
        self.assertEqual(st["counts"], {"changed": 2, "untracked": 1})
        self.assertEqual((st["adds"], st["dels"]), (2, 1))
        self.assertTrue(st["github"])
        self.assertTrue(st["gh"])

    def test_commit_needs_a_message_and_changes(self):
        with self.assertRaises(LX.Invalid):
            LX.commit(self.root, "Nothing here")
        self.write("app.py", "print('bye')\n")
        with self.assertRaises(LX.Invalid):
            LX.commit(self.root, "   ")
        r = LX.commit(self.root, "Say bye", "Because it's late.")
        self.assertTrue(r["committed"])
        self.assertEqual(git(self.root, "log", "-1", "--format=%s%n%b").strip(), "Say bye\nBecause it's late.")
        self.assertEqual(git(self.root, "status", "--porcelain"), "")

    def test_create_pr_from_the_base_makes_a_branch_commits_pushes_and_opens_it(self):
        self.write("app.py", "print('feature')\n")
        r = LX.create_pr(self.root, "Add the feature", "## Summary\nIt works.", draft_pr=True)
        self.assertEqual(r["url"], "https://github.com/acme/app/pull/7")
        self.assertEqual(r["branch"], "lfg/add-the-feature")
        self.assertEqual(git(self.root, "rev-parse", "--abbrev-ref", "HEAD"), "lfg/add-the-feature")
        pushed = subprocess.run(["git", "rev-parse", "lfg/add-the-feature"], cwd=self.remote, text=True,
                                stdout=subprocess.PIPE).stdout.strip()
        self.assertEqual(pushed, git(self.root, "rev-parse", "HEAD"))
        with open(self.log) as fh:
            args = fh.read()
        self.assertIn("pr create --title Add the feature", args)
        self.assertIn("--base main --head lfg/add-the-feature --draft", args)

    def test_create_pr_refuses_bad_branch_names_and_empty_branches(self):
        self.write("app.py", "print('x')\n")
        with self.assertRaises(LX.Invalid):
            LX.create_pr(self.root, "Thing", branch="../evil")
        git(self.root, "checkout", "-q", "app.py")
        git(self.root, "switch", "-q", "-c", "empty")
        with self.assertRaisesRegex(LX.Invalid, "no commits beyond main"):
            LX.create_pr(self.root, "Thing")

    def test_draft_without_claude_lists_the_files(self):
        self.write("app.py", "print('y')\n")
        with mock.patch.object(LX.C, "which", return_value=None):
            d = LX.draft(self.root, "pr")
        self.assertEqual(d["title"], "Update app.py")
        self.assertIn("`app.py`", d["body"])
        git(self.root, "checkout", "-q", "app.py")
        with self.assertRaisesRegex(LX.Invalid, "no changes"):
            LX.draft(self.root, "commit")


if __name__ == "__main__":
    unittest.main()


class LuxeFramingTest(unittest.TestCase):
    def test_pages_frame_only_inside_lfg_itself(self):
        # Luxe shows Lite's pages in its own frame; no other site may frame the dashboard
        from lfgcore import ui
        self.assertIn("frame-ancestors 'self'", ui.PAGE_CSP)
        self.assertNotIn("frame-ancestors *", ui.PAGE_CSP)
        self.assertIn("script-src 'self';", ui.PAGE_CSP)  # still no inline scripts: edition.js is a file


class SessionModelTest(unittest.TestCase):
    def setUp(self):
        from lfgcore import common as C
        self.C, self.tmp = C, tempfile.mkdtemp()
        self._home, self._lfg = C.HOME, C.LFG_HOME
        C.HOME, C.LFG_HOME = self.tmp, os.path.join(self.tmp, ".lfg")

    def tearDown(self):
        self.C.HOME, self.C.LFG_HOME = self._home, self._lfg

    def test_saved_session_keeps_the_model_for_when_it_continues(self):
        from lfgcore import claudesess as CS
        sid = "0123abcd-0000-4000-8000-000000000001"
        self.assertEqual(CS.set_model(sid, "sonnet"), {"saved": True, "live": False})
        self.assertEqual(CS._index()[sid]["model"], "sonnet")

    def test_running_session_switches_now(self):
        from lfgcore import claudesess as CS
        sid = "0123abcd-0000-4000-8000-000000000002"
        live = mock.Mock(state="idle")
        with mock.patch.dict(CS._LIVE, {sid: live}):
            self.assertTrue(CS.set_model(sid, "haiku")["live"])
        live.set_model.assert_called_once_with("haiku")

    def test_rejects_what_is_not_a_model(self):
        from lfgcore import claudesess as CS
        for bad in ("", "gpt-4", "opus; rm -rf /", "claude-x y"):
            with self.assertRaises(CS.Invalid):
                CS.set_model("0123abcd-0000-4000-8000-000000000003", bad)


class LuxeShipPacketTest(unittest.TestCase):
    """Luxe uses the run's COMMIT_MSG.md / PR_BODY.md, never asks AI on its own, and never commits them."""
    def setUp(self):
        from lfgcore import common as C, luxe as LX
        self.C, self.LX = C, LX
        self._home, self._lfg = C.HOME, C.LFG_HOME
        C.HOME = tempfile.mkdtemp(prefix="lfg-luxe-home-")
        C.LFG_HOME = os.path.join(C.HOME, ".lfg")
        self.tmp = tempfile.mkdtemp(prefix="lfg-luxe-repo-")
        self.env = mock.patch.dict(os.environ, GIT_ENV)
        self.env.start()
        subprocess.run(["git", "init", "-q", "-b", "main", self.tmp], check=True)
        self.write("app.py", "print('hi')\n")
        git(self.tmp, "add", "-A")
        git(self.tmp, "commit", "-qm", "first")
        self.rid = C.repo_id(self.tmp)
        self.run = C.new_run(self.rid, "packet-test", "main", lane="express")
        self.write("app.py", "print('changed')\n")
        LX._STATE_CACHE.clear()

    def tearDown(self):
        self.env.stop()
        self.C.HOME, self.C.LFG_HOME = self._home, self._lfg

    def write(self, name, text):
        with open(os.path.join(self.tmp, name), "w") as fh:
            fh.write(text)

    def test_no_packet_means_no_text_and_no_ai(self):
        p = self.LX.packet(self.rid)
        self.assertEqual(p["commit_msg"], "")
        self.assertEqual(p["pr_body"], "")
        self.assertEqual(p["source"], "")

    def test_reads_the_runs_ship_packet(self):
        with open(os.path.join(self.run, "COMMIT_MSG.md"), "w") as fh:
            fh.write("feat: add the thing\n\nBecause.\n")
        with open(os.path.join(self.run, "PR_BODY.md"), "w") as fh:
            fh.write("Add the thing\n\n## Summary\nIt works.\n")
        p = self.LX.packet(self.rid)
        self.assertEqual(p["commit_title"], "feat: add the thing")
        self.assertEqual(p["pr_title"], "Add the thing")
        self.assertIn("## Summary", p["pr_body"])
        st = self.LX.state(self.tmp, rid=self.rid)
        self.assertEqual(st["packet"]["source"], "packet")

    def test_packet_files_are_never_committed_even_in_a_repo_local_run(self):
        # A run folder inside the checkout: the packet must be staged then unstaged, never committed.
        local = os.path.join(self.tmp, ".lfg-run")
        os.makedirs(local)
        for name, text in (("COMMIT_MSG.md", "feat: x\n"), ("PR_BODY.md", "Body\n")):
            with open(os.path.join(local, name), "w") as fh:
                fh.write(text)
        with mock.patch.object(self.C, "current_run", return_value=local):
            r = self.LX.commit(self.tmp, "feat: x", "Because.", rid=self.rid)
        self.assertTrue(r["committed"])
        shown = git(self.tmp, "show", "--stat", "--format=", "HEAD")
        self.assertNotIn("COMMIT_MSG.md", shown)
        self.assertNotIn("PR_BODY.md", shown)
        self.assertIn("app.py", shown)


class SideSessionTest(unittest.TestCase):
    """LFG's one-job sessions are told apart from your own chats, so Luxe's list shows only chats."""

    def test_side_titles(self):
        from lfgcore import claudesess as CS
        for t in ("AI review of PR #12", "Comments read on PR #4", "Diff question on PR #7", "Fix run for PR #3",
                  "Linear ticket", "Linear lists", "Ask · a.py:L3-9 · why", "Fix · tests fail",
                  "Write a git commit message for this change: a subj", "Write PR description",
                  "whats this? About my uncommitted change to `a.py`, line 3"):
            self.assertTrue(CS.is_side(t), t)
        for t in ("Fix the login bug", "AI review of PR #x", "Ask about caching", "", None):
            self.assertFalse(CS.is_side(t), t)


class LuxeRepoPinTest(unittest.TestCase):
    """Luxe's hosted pages (Code, Reviews, Brain, the terminal) show Luxe's repo, never the shared "last repo":
    the desktop shell's globals reach only the top page, so the repo goes in each frame's URL."""

    def _asset(self, name):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        with open(os.path.join(root, "plugin", "lib", "lfgcore", "ui_assets", name), encoding="utf-8") as f:
            return f.read()

    def test_frames_carry_the_repo_and_pages_pin_to_it(self):
        lx, app = self._asset("luxe.js"), self._asset("app.js")
        self.assertIn('"/?embed=luxe&repo=" + encodeURIComponent(S.repo', lx)
        self.assertIn('"/?embed=luxe&term=1&repo=" + encodeURIComponent(S.repo', lx)
        self.assertIn('(LUXE_EMBED ? new URLSearchParams(location.search).get("repo")', app)
        self.assertLess(app.index("const LUXE_EMBED"), app.index("const TAB_REPO"))

    def test_a_repo_tab_never_writes_the_shared_repo(self):
        lx = self._asset("luxe.js")
        self.assertIn("if (!PINNED) store.set(\"lfg.luxe.repo\"", lx)
        self.assertNotRegex(lx, r'(?<!if \(!PINNED\) )try \{ localStorage\.setItem\("lfg\.repo"')
        self.assertIn('store.set("lfg.luxe.nav." + S.repo', lx)
