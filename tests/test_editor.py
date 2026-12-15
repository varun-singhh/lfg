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
        for view in ("editor_tree", "editor_file", "editor_search", "editor_git", "editor_status",
                     "editor_symbol"):
            d = ui.api(view, {})
            self.assertNotEqual(d.get("why"), "unknown view", view)
        for action in ("editor_save", "editor_replace", "editor_check", "editor_mkdir", "editor_rename",
                       "editor_delete", "editor_revert", "editor_ask", "editor_fix_start", "editor_fix_diff",
                       "editor_fix_apply", "editor_fix_discard", "editor_fix_cleanup"):
            with self.assertRaises(E.Invalid):
                ui.save(action, {})
        with open(ui.__file__) as fh:
            self.assertIn("def editor_action", fh.read())


class EditorDiagnosticsTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.root = tempfile.mkdtemp(prefix="lfg-editor-check-")
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_python_syntax_error_line_and_col(self):
        r = E.check(self.root, "x.py", "def broken(:\n    pass\n")
        p = r["problems"][0]
        self.assertEqual(p["severity"], "error")
        self.assertEqual((p["line"], p["col"]), (1, 12))
        self.assertEqual(p["source"], "python")
        self.assertIn("invalid syntax", p["message"])
        self.assertEqual(E.check(self.root, "x.py", "def ok():\n    return 1\n")["problems"], [])

    def test_json_error_line_and_col(self):
        r = E.check(self.root, "x.json", '{"a": 1,\n "b": }\n')
        p = r["problems"][0]
        self.assertEqual((p["line"], p["col"]), (2, 7))
        self.assertEqual(p["source"], "json")
        self.assertEqual(E.check(self.root, "x.json", '{"a": 1}') ["problems"], [])

    def test_js_syntax_error_when_node_is_installed(self):
        if not shutil.which("node"):
            self.skipTest("node isn't installed")
        r = E.check(self.root, "x.js", "function f( {\n")
        self.assertTrue(r["problems"])
        self.assertEqual(r["problems"][0]["source"], "node")
        self.assertEqual(E.check(self.root, "x.js", "function f() { return 1; }\n")["problems"], [])


class EditorGitTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.root = tempfile.mkdtemp(prefix="lfg-editor-gitrepo-")
        subprocess.run(["git", "init", "-q", "-b", "main", self.root], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.email", "t@example.com"], check=True)
        subprocess.run(["git", "-C", self.root, "config", "user.name", "T"], check=True)
        write(self.root, "a.py", "def hello():\n    return 1\n")
        write(self.root, "gone.txt", "delete me\n")
        subprocess.run(["git", "-C", self.root, "add", "."], check=True)
        subprocess.run(["git", "-C", self.root, "commit", "-qm", "one"], check=True)
        self.addCleanup(shutil.rmtree, self.root, True)

    def test_status_and_diff_parsing(self):
        write(self.root, "a.py", "def hello():\n    return 2\nnew = 1\n")
        write(self.root, "new.txt", "hi\n")
        os.remove(os.path.join(self.root, "gone.txt"))
        st = E.status(self.root)
        self.assertEqual(st["branch"], "main")
        self.assertEqual(st["files"], {"a.py": "M", "new.txt": "U", "gone.txt": "D"})
        self.assertEqual(st["counts"]["untracked"], 1)
        self.assertEqual(st["counts"]["adds"], 2)
        g = E.git_file(self.root, "a.py")
        self.assertTrue(g["tracked"])
        self.assertIn("return 1", g["head"])
        self.assertEqual(g["ranges"], [{"type": "modified", "start": 2, "end": 3}])
        self.assertTrue(E.git_file(self.root, "new.txt")["ranges"] == [])
        self.assertFalse(E.git_file(self.root, "new.txt")["tracked"])
        self.assertFalse(E.git_file(self.root, "gone.txt")["exists"])

    def test_revert_file_and_hunk(self):
        write(self.root, "a.py", "def hello():\n    return 2\nnew = 1\n")
        r = E.revert(self.root, "a.py", {"oldStart": 2, "oldLines": 1, "newStart": 2, "newLines": 2})
        self.assertTrue(r["reverted"])
        with open(os.path.join(self.root, "a.py")) as fh:
            self.assertEqual(fh.read(), "def hello():\n    return 1\n")
        write(self.root, "a.py", "def hello():\n    return 2\n")
        r = E.revert(self.root, "a.py")
        self.assertTrue(r["restored"])
        with open(os.path.join(self.root, "a.py")) as fh:
            self.assertEqual(fh.read(), "def hello():\n    return 1\n")
        write(self.root, "fresh.txt", "x\n")
        r = E.revert(self.root, "fresh.txt")
        self.assertTrue(r["deleted"])
        self.assertFalse(os.path.exists(os.path.join(self.root, "fresh.txt")))

    def test_mkdir_and_rename_stay_confined(self):
        r = E.mkdir(self.root, "new/deep/folder")
        self.assertTrue(r["created"])
        self.assertTrue(os.path.isdir(os.path.join(self.root, "new", "deep", "folder")))
        with self.assertRaises(E.Invalid):
            E.mkdir(self.root, "../outside")
        with self.assertRaises(E.Invalid):
            E.mkdir(self.root, "/tmp/absolute")
        with self.assertRaises(E.Invalid):
            E.mkdir(self.root, ".git/evil")
        with self.assertRaises(E.Invalid):
            E.mkdir(self.root, "new/deep/folder")
        r = E.rename(self.root, "a.py", "new/deep/folder/b.py")
        self.assertTrue(r["renamed"])
        self.assertTrue(os.path.isfile(os.path.join(self.root, "new", "deep", "folder", "b.py")))
        with self.assertRaises(E.Invalid):
            E.rename(self.root, "new/deep/folder/b.py", "../escape.py")
        r = E.delete(self.root, "new/deep/folder")
        self.assertTrue(r["deleted"])
        self.assertFalse(os.path.exists(os.path.join(self.root, "new", "deep", "folder")))

    def test_ignored_files_are_listed_without_vendor_contents(self):
        write(self.root, ".gitignore", "node_modules/\n*.log\nbuild/\n")
        write(self.root, "node_modules/pkg/n.js", "x\n")
        write(self.root, "debug.log", "x\n")
        write(self.root, "build/out/b.js", "x\n")
        subprocess.run(["git", "-C", self.root, "add", ".gitignore"], check=True)
        subprocess.run(["git", "-C", self.root, "commit", "-qm", "ignore"], check=True)
        ignored = E.ignored_files(self.root)
        self.assertIn("node_modules/", ignored)
        self.assertIn("build/", ignored)
        self.assertIn("debug.log", ignored)
        self.assertFalse(any("pkg/n.js" in p for p in ignored))
        st = E.status(self.root)
        self.assertIn("node_modules/", st["ignored"])
        self.assertNotIn("node_modules/pkg/n.js", st["files"])

    def test_symbol_search_finds_definition_and_references(self):
        write(self.root, "b.py", "from a import hello\n\nprint(hello())\n")
        s = E.symbol(self.root, "hello", "a.py")
        self.assertEqual([(d["path"], d["line"]) for d in s["definitions"]], [("a.py", 1)])
        paths = {r["path"] for r in s["references"]}
        self.assertIn("a.py", paths)
        self.assertIn("b.py", paths)
        self.assertTrue(all(r["line"] == 1 for r in s["references"] if r["path"] == "a.py"))


class EditorFormatTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        self.root = tempfile.mkdtemp(prefix="lfg-editor-fmt-")
        self.addCleanup(shutil.rmtree, self.root, True)
        write(self.root, "a.py", "x=1\n")
        write(self.root, "a.js", "const x=1\n")

    def test_format_is_a_noop_when_no_formatter_found(self):
        from unittest import mock
        with mock.patch.object(E.shutil, "which", return_value=None):
            py = E.format(self.root, "a.py", "x=1\n")
            js = E.format(self.root, "a.js", "const x=1\n")
        self.assertFalse(py["formatted"])
        self.assertEqual(py["text"], "x=1\n")
        self.assertFalse(js["formatted"])
        self.assertEqual(js["missing"], "prettier")
        self.assertEqual(js["text"], "const x=1\n")

    def test_format_on_save_covers_other_languages(self):
        from unittest import mock
        tool = os.path.join(self.root, "bin", "gofmt")  # the repo's own copy wins over PATH
        os.makedirs(os.path.dirname(tool), exist_ok=True)
        with open(tool, "w") as fh:
            fh.write("#!/bin/sh\ntr -s ' '\n")
        os.chmod(tool, 0o755)
        with mock.patch.object(E.shutil, "which", return_value=None):
            go = E.format(self.root, "main.go", "package  main\n")
            js = E.format(self.root, "data.json", '{"b": 1,   "a": [1,2]}\n')
            rs = E.format(self.root, "lib.rs", "fn  main(){}\n")
            txt = E.format(self.root, "notes.txt", "hi\n")
        self.assertEqual((go["formatted"], go["formatter"], go["text"]), (True, "gofmt", "package main\n"))
        self.assertEqual(js["text"], '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}\n')  # Python's own, order kept
        self.assertEqual(rs["missing"], "rustfmt")
        self.assertEqual((txt["formatted"], txt.get("missing")), (False, None))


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


class DeleteSymlinkTest(unittest.TestCase):
    def test_deleting_a_link_keeps_its_target(self):
        root = tempfile.mkdtemp(prefix="lfg-ed-ln-")
        self.addCleanup(shutil.rmtree, root, True)
        os.makedirs(os.path.join(root, "real"))
        open(os.path.join(root, "real", "keep.txt"), "w").close()
        os.symlink(os.path.join(root, "real"), os.path.join(root, "link"))
        E.delete(root, "link")
        self.assertFalse(os.path.lexists(os.path.join(root, "link")))
        self.assertTrue(os.path.exists(os.path.join(root, "real", "keep.txt")))
