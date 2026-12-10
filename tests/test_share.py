"""Manual .lfgbrain sharing tests: privacy, round-trip, tamper detection, conflicts."""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import brain as B  # noqa: E402
from lfgcore import common as C  # noqa: E402
from lfgcore import share as S  # noqa: E402


class ShareTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="lfg-share-test-home-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self._old_home = C.LFG_HOME
        C.LFG_HOME = self.tmp
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)
        C.ensure_dir(C.LFG_HOME)
        for p in (B._index_path(), B._proposals_path()):
            try:
                os.remove(p)
            except OSError:
                pass
        patcher = mock.patch("lfgcore.dash.knowledge", return_value={"available": False})
        patcher.start()
        self.addCleanup(patcher.stop)
        files = mock.patch("lfgcore.dash.knowledge_list", return_value=[])
        files.start()
        self.addCleanup(files.stop)

    def _shareable(self, statement="Cursor pagination", rationale="Use a cursor, not an offset"):
        item = B.propose({"statement": statement, "rationale": rationale, "scope": "repository", "repo": "r1"})
        return B.accept(item["id"], scope="shareable")

    def _fresh_mac(self):
        for p in (B._index_path(), B._proposals_path()):
            try:
                os.remove(p)
            except OSError:
                pass

    def test_export_requires_shareable(self):
        B.propose({"statement": "Personal only", "scope": "personal", "repo": "r1"})
        with self.assertRaises(S.Invalid):
            S.export_bundle(os.path.join(self.tmp, "out"), rid="r1")

    def test_round_trip_preserves_items(self):
        item = self._shareable()
        dest = os.path.join(self.tmp, "bundle")
        res = S.export_bundle(dest, rid="r1", author="tester")
        self.assertEqual(res["count"], 1)
        self.assertTrue(os.path.isfile(os.path.join(dest, "manifest.json")))
        self.assertTrue(os.path.isfile(os.path.join(dest, "checksums.sha256")))
        self._fresh_mac()
        plan = S.preview_import(dest)
        self.assertEqual(plan["summary"]["add"], 1)
        self.assertEqual(plan["additions"][0]["id"], item["id"])
        self.assertEqual(plan["additions"][0]["scope"], "shareable")

    def test_zip_round_trip(self):
        self._shareable()
        target = os.path.join(self.tmp, "bundle.zip")
        res = S.export_bundle(target, rid="r1", zip_it=True)
        self.assertEqual(res["path"], target)
        self._fresh_mac()
        plan = S.preview_import(target)
        self.assertEqual(plan["summary"]["add"], 1)

    def test_tampered_bundle_rejected(self):
        self._shareable()
        dest = os.path.join(self.tmp, "bundle")
        S.export_bundle(dest, rid="r1")
        with open(os.path.join(dest, "items.jsonl"), "a") as fh:
            fh.write('{"id":"evil"}\n')
        with self.assertRaises(S.Invalid):
            S.preview_import(dest)

    def test_conflict_keeps_both(self):
        item = self._shareable()
        dest = os.path.join(self.tmp, "bundle")
        S.export_bundle(dest, rid="r1")
        B.accept(B.propose({"id": item["id"], "statement": "Use offset pagination", "repo": "r1"})["id"])
        plan = S.preview_import(dest)
        self.assertEqual(plan["summary"]["conflict"], 1)
        result = S.apply_import(dest)
        self.assertEqual(result["imported"], 1)
        ids = {i["id"] for i in B.all_items()}
        self.assertIn(item["id"], ids)

    def test_secret_bundle_refused(self):
        self._shareable(statement="Use token: abcdef1234567890")
        dest = os.path.join(self.tmp, "bundle")
        with self.assertRaises(S.Invalid):
            S.export_bundle(dest, rid="r1")

    def test_card_excludes_personal(self):
        item = B.propose({"statement": "Private", "scope": "personal", "repo": "r1"})
        with self.assertRaises(S.Invalid):
            S.card(item["id"])

    def test_share_all_makes_everything_exportable(self):
        a = B.propose({"statement": "Repo rule", "scope": "repository", "repo": "r1"})
        B.accept(a["id"])
        B.propose({"statement": "Still a proposal", "scope": "personal", "repo": "r1"})
        gone = B.propose({"statement": "Old idea", "scope": "repository", "repo": "r1"})
        B.set_status(gone["id"], "archived")
        with self.assertRaises(S.Invalid):
            S.export_bundle(os.path.join(self.tmp, "before"), rid="r1")
        plan = B.share_all("r1", dry_run=True)
        self.assertEqual((plan["changed"], plan["proposed"], plan["personal"]), (2, 1, 1))
        self.assertEqual(len(B.exportable(rid="r1")), 0)  # a dry run changes nothing
        self.assertEqual(B.share_all("r1")["changed"], 2)
        self.assertEqual(B.share_all("r1")["changed"], 0)
        res = S.export_bundle(os.path.join(self.tmp, "after"), rid="r1")
        self.assertEqual(res["count"], 2)
        self.assertEqual(B.get(gone["id"])["status"], "archived")

    def test_picked_zip_and_folder_import(self):
        import base64
        self._shareable()
        z = S.export_bundle(os.path.join(self.tmp, "picked.zip"), rid="r1", zip_it=True)["path"]
        d = S.export_bundle(os.path.join(self.tmp, "picked-dir"), rid="r1")["path"]
        self._fresh_mac()
        b64 = lambda p: base64.b64encode(open(p, "rb").read()).decode()  # noqa: E731
        got = S.receive([{"path": "picked.zip", "b64": b64(z)}])["path"]
        self.assertEqual(S.preview_import(got)["summary"]["add"], 1)
        files = []
        for root, _d, names in os.walk(d):
            for n in names:
                full = os.path.join(root, n)
                files.append({"path": "picked-dir/" + os.path.relpath(full, d), "b64": b64(full)})
        got = S.receive(files)["path"]
        self.assertEqual(S.preview_import(got)["summary"]["add"], 1)
        for bad in ([{"path": "../evil", "b64": ""}], [{"path": "x.txt", "b64": "aGk="}], []):
            with self.assertRaises(S.Invalid):
                S.receive(bad)

    def test_imports_are_grouped_by_who_sent_them(self):
        self._shareable()
        mine = S.export_bundle(os.path.join(self.tmp, "mine"), rid="r1")
        self.assertEqual(mine["manifest"]["author"], S.me())
        theirs = S.export_bundle(os.path.join(self.tmp, "theirs"), rid="r1", author="asha@Ashas-Mac")
        self._fresh_mac()
        self.assertEqual(S.preview_import(mine["path"])["additions"][0]["imported_from"], "")  # your own: yours
        S.apply_import(theirs["path"])
        got = [i for i in B.items(rid="r1")]
        self.assertEqual([i["imported_from"] for i in got], ["asha@Ashas-Mac"])
        # Passing it on keeps where it first came from.
        B.accept(got[0]["id"], scope="shareable")
        again = S.export_bundle(os.path.join(self.tmp, "again"), rid="r1", author="ravi@Ravis-Mac")
        self._fresh_mac()
        self.assertEqual(S.preview_import(again["path"])["additions"][0]["imported_from"], "asha@Ashas-Mac")

    def test_export_into_existing_folder_makes_a_bundle_inside(self):
        self._shareable()
        dest = os.path.join(self.tmp, "Exports")
        os.makedirs(dest)
        with open(os.path.join(dest, "x"), "w") as fh:
            fh.write("x")
        res = S.export_bundle(dest, rid="r1")
        self.assertEqual(os.path.dirname(res["path"]), dest)
        self.assertTrue(res["path"].endswith(".lfgbrain"))
        self.assertTrue(os.path.isfile(os.path.join(res["path"], "manifest.json")))
        with open(os.path.join(dest, "x")) as fh:
            self.assertEqual(fh.read(), "x")
        z = S.export_bundle(dest, rid="r1", zip_it=True)
        self.assertTrue(z["path"].endswith(".lfgbrain.zip") and os.path.isfile(z["path"]))

if __name__ == "__main__":
    unittest.main()
