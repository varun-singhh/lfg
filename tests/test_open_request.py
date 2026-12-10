"""`lfg .` -> LFG's Editor: the request handoff and the CLI's path handling."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import cli  # noqa: E402
from lfgcore import common as C  # noqa: E402
from lfgcore import open_request as OR  # noqa: E402


class OpenRequestTest(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.mkdtemp(prefix="lfg-open-")
        self.addCleanup(shutil.rmtree, self.home, True)
        p = mock.patch.object(C, "LFG_HOME", os.path.join(self.home, ".lfg"))
        p.start()
        self.addCleanup(p.stop)

    def test_taken_once(self):
        OR.write("r1", "src/a.py")
        self.assertEqual(OR.take(), {"repo": "r1", "path": "src/a.py", "page": "editor"})
        self.assertEqual(OR.take(), {})

    def test_stale_request_is_ignored(self):
        OR.write("r1")
        self.assertEqual(OR.take(now=__import__("time").time() + 61), {})

    def test_cli_opens_known_repo_and_file(self):
        repo = os.path.join(self.home, "proj")
        os.makedirs(os.path.join(repo, "src"))
        subprocess.run(["git", "init", "-q", repo], check=True)
        f = os.path.join(repo, "src", "a.py")
        open(f, "w").close()
        rid = C.repo_id(repo)
        with mock.patch("lfgcore.dash.repo_ids", return_value=[rid]), \
                mock.patch.object(OR, "bring_forward", return_value="Desktop"):
            self.assertEqual(cli.main([f]), 0)
        self.assertEqual(OR.take(), {"repo": rid, "path": "src/a.py", "page": "editor"})

    def test_cli_refuses_repo_lfg_is_not_on_in(self):
        repo = os.path.join(self.home, "other")
        os.makedirs(repo)
        subprocess.run(["git", "init", "-q", repo], check=True)
        with mock.patch("lfgcore.dash.repo_ids", return_value=[]), self.assertRaises(SystemExit):
            cli.main([repo])
        self.assertEqual(OR.take(), {})

    def test_subcommands_still_win_over_paths(self):
        here = os.getcwd()
        os.chdir(self.home)
        self.addCleanup(os.chdir, here)
        os.makedirs("version")  # a folder named like a subcommand is not opened
        with mock.patch.object(cli, "cmd_open_path") as op:
            try:
                cli.main(["version"])
            except SystemExit:
                pass
        op.assert_not_called()

    def test_route_exists(self):
        from lfgcore import ui
        self.assertIn('if view == "open_request":', open(ui.__file__).read())


if __name__ == "__main__":
    unittest.main()
