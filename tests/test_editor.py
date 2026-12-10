"""Editor tests: paths stay inside the repo, text round trips keep their line endings, search/replace work."""
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

_TMP_HOME = tempfile.mkdtemp(prefix="lfg-editor-test-home-")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import editor as E  # noqa: E402
from lfgcore import ui  # noqa: E402


def write(root, rel, data, mode="w"):
    p = os.path.join(root, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, mode) as fh:
        fh.write(data)
    return p


class EditorTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.root = tempfile.mkdtemp(prefix="lfg-editor-repo-")
        subprocess.run(["git", "init", "-q", "-b", "main", self.root], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.email", "t@example.com"], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.name", "T"], check=True)
        write(self.root, "a.py", "def hello():\n    return 'Hello World'\n")
        write(self.root, "sub/b.txt", "Hello hello HELLO\r\nsecond Hello line\r\n")
        write(self.root, "node_modules/pkg/n.js", "hello\n")
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_tree_lists_repo_files_and_skips_vendor_dirs(self):
        t = E.tree(self.root)
        self.assertIn("a.py", t["files"])
        self.assertIn(os.path.join("sub", "b.txt").replace(os.sep, "/"), t["files"])
        self.assertFalse(any("node_modules" in f for f in t["files"]))
        self.assertFalse(t["truncated"])

    def test_path_escapes_are_rejected(self):
        for bad in ("../outside.txt", "../../etc/passwd", "/etc/passwd", "sub/../../outside.txt", "C:/x"):
            with self.assertRaises(E.Invalid, msg=bad):
                E.read(self.root, bad)
        outside = tempfile.mkdtemp(prefix="lfg-editor-outside-")
        self.addCleanup(shutil.rmtree, outside, True)
        write(outside, "secret.txt", "secret")
        os.symlink(outside, os.path.join(self.root, "link"))
        with self.assertRaises(E.Invalid):
            E.read(self.root, "link/secret.txt")
        with self.assertRaises(E.Invalid):
            E.write(self.root, "link/new.txt", "x", create=True)

    def test_binary_and_large_files_are_rejected(self):
        write(self.root, "bin.dat", b"\x00\x01\x02hello", "wb")
        with self.assertRaises(E.Invalid):
            E.read(self.root, "bin.dat")
        with open(os.path.join(self.root, "big.txt"), "wb") as fh:
            fh.write(b"a" * (E.MAX_FILE + 1))
        with self.assertRaises(E.Invalid):
            E.read(self.root, "big.txt")

    def test_read_write_round_trip_keeps_crlf_and_mode(self):
        p = os.path.join(self.root, "sub", "b.txt")
        os.chmod(p, 0o755)
        d = E.read(self.root, "sub/b.txt")
        self.assertEqual(d["eol"], "CRLF")
        self.assertEqual(d["text"], "Hello hello HELLO\nsecond Hello line\n")
        r = E.write(self.root, "sub/b.txt", d["text"] + "third line\n", mtime=d["mtime"], eol=d["eol"])
        self.assertTrue(r["saved"])
        with open(p, "rb") as fh:
            raw = fh.read()
        self.assertEqual(raw, b"Hello hello HELLO\r\nsecond Hello line\r\nthird line\r\n")
        self.assertEqual(os.stat(p).st_mode & 0o777, 0o755)

    def test_mtime_conflict_unless_forced(self):
        d = E.read(self.root, "a.py")
        with self.assertRaises(E.Invalid) as ctx:
            E.write(self.root, "a.py", "changed\n", mtime=d["mtime"] - 10)
        self.assertIn("changed on disk", str(ctx.exception))
        self.assertTrue(E.write(self.root, "a.py", "changed\n", mtime=d["mtime"] - 10, force=True)["saved"])
        with open(os.path.join(self.root, "a.py")) as fh:
            self.assertEqual(fh.read(), "changed\n")

    def test_new_file_needs_create(self):
        with self.assertRaises(E.Invalid):
            E.write(self.root, "new/deep/file.txt", "x")
        r = E.write(self.root, "new/deep/file.txt", "x", create=True)
        self.assertTrue(r["saved"])
        self.assertTrue(os.path.isfile(os.path.join(self.root, "new", "deep", "file.txt")))

    def test_search_plain_regex_case_word_and_path_filters(self):
        plain = E.search(self.root, "hello")
        self.assertEqual(plain["total"], 6)
        self.assertEqual({m["path"] for m in plain["matches"]}, {"a.py", "sub/b.txt"})
        self.assertNotIn("node_modules/pkg/n.js", {m["path"] for m in plain["matches"]})
        first = plain["matches"][0]
        self.assertEqual(first["path"], "a.py")
        self.assertEqual((first["line"], first["col"]), (1, 5))

        case = E.search(self.root, "Hello", case=True)
        self.assertEqual(case["total"], 3)
        self.assertEqual({m["path"] for m in case["matches"]}, {"a.py", "sub/b.txt"})

        word = E.search(self.root, "hello", word=True)
        self.assertEqual(word["total"], 6)
        regex = E.search(self.root, r"H.llo", regex=True)
        self.assertEqual(regex["total"], 6)
        self.assertEqual(E.search(self.root, "hello", include="*.py")["total"], 2)
        self.assertEqual(E.search(self.root, "hello", exclude="*.txt")["total"], 2)
        self.assertEqual(E.search(self.root, "hello", include="sub/*")["total"], 4)

    def test_replace_all_with_groups_in_listed_files_only(self):
        r = E.replace_all(self.root, r"(Hello) (World)", "$2 $1", regex=True, paths=["a.py"])
        self.assertEqual(r["counts"], {"a.py": 1})
        self.assertEqual(r["total"], 1)
        with open(os.path.join(self.root, "a.py")) as fh:
            self.assertIn("World Hello", fh.read())
        with open(os.path.join(self.root, "sub", "b.txt"), "rb") as fh:
            self.assertIn(b"Hello hello", fh.read())  # not in paths, untouched

        r = E.replace_all(self.root, "hello", "hi", case=False, paths=["a.py", "sub/b.txt"])
        self.assertEqual(r["files"], 2)
        self.assertEqual(r["counts"]["sub/b.txt"], 4)
        d = E.read(self.root, "sub/b.txt")
        self.assertIn("hi hi hi", d["text"])
        self.assertEqual(d["eol"], "CRLF")  # replacement keeps the file's line endings

        with self.assertRaises(E.Invalid):
            E.replace_all(self.root, "(hello)", "$2", regex=True, paths=["a.py"])

    def test_editor_routes_exist(self):
        for view in ("editor_tree", "editor_file", "editor_search"):
            d = ui.api(view, {})
            self.assertNotEqual(d.get("why"), "unknown view", view)
        for action in ("editor_save", "editor_replace"):
            with self.assertRaises(E.Invalid):
                ui.save(action, {})
        with open(ui.__file__) as fh:
            self.assertIn("def editor_action", fh.read())


if __name__ == "__main__":
    unittest.main()

class GitDirTest(unittest.TestCase):
    def test_never_writes_inside_git(self):
        root = tempfile.mkdtemp(prefix="lfg-ed-git-")
        self.addCleanup(shutil.rmtree, root, True)
        os.makedirs(os.path.join(root, ".git", "hooks"))
        with self.assertRaises(E.Invalid):
            E.write(root, ".git/hooks/pre-commit", "#!/bin/sh\n", create=True)
        self.assertFalse(os.path.exists(os.path.join(root, ".git", "hooks", "pre-commit")))
