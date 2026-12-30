"""LFG Flow Builder (workflows.py): validation, storage, DAG execution, human pauses, cancellation, git.commit.

No network and no real Claude: `workflows._run_agent` is patched with a deterministic fake."""
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

_TMP_HOME = tempfile.mkdtemp(prefix="lfg-workflows-test-home-")
os.environ["LFG_HOME"] = _TMP_HOME
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import workflows as W  # noqa: E402

GIT_ENV = {"GIT_AUTHOR_NAME": "T", "GIT_AUTHOR_EMAIL": "t@example.com", "GIT_COMMITTER_NAME": "T",
           "GIT_COMMITTER_EMAIL": "t@example.com"}


def git(root, *args):
    return subprocess.run(["git", *args], cwd=root, check=True, text=True, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE).stdout.strip()


def node(nid, ntype="agent", **kw):
    out = {"id": nid, "type": ntype, "name": nid, "x": 0, "y": 0, "config": {}, "model": "",
           "mode": "default", "tools": {"allow": [], "deny": []}, "timeout": 30, "retries": 0,
           "continue_on_error": False, "inputs": {}}
    out.update(kw)
    return out


def wf(nodes, edges=None, **settings):
    return {"v": 1, "id": "wf1", "name": "Test flow", "description": "", "scope": "global", "repo": "",
            "created": C.now_iso(), "updated": C.now_iso(), "nodes": nodes, "edges": edges or [],
            "settings": dict({"max_parallel": 2, "stop_on_fail": True, "concurrency": 1}, **settings),
            "tags": []}


def wait_for(run_id, status, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        run = W.get_run(run_id)
        if run and run.get("status") == status:
            return run
        time.sleep(0.02)
    raise AssertionError("run %s never became %s: %s" % (run_id, status, W.get_run(run_id)))


def wait_done(run_id, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        run = W.get_run(run_id)
        if run and run.get("status") in W.RUN_TERMINAL:
            return run
        time.sleep(0.02)
    raise AssertionError("run %s never finished: %s" % (run_id, W.get_run(run_id)))


class ValidationTest(unittest.TestCase):
    def setUp(self):
        self._old_home = C.LFG_HOME
        C.LFG_HOME = _TMP_HOME
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)

    def test_cycles_missing_nodes_bad_types_and_duplicates(self):
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("a"), node("b")], [{"from": "a", "to": "b"}, {"from": "b", "to": "a"}]))
        with self.assertRaises(W.Invalid) as ctx:
            W.validate(wf([node("a")], [{"from": "a", "to": "ghost"}]))
        self.assertTrue(any("missing" in p for p in ctx.exception.problems))
        with self.assertRaises(W.Invalid) as ctx:
            W.validate(wf([node("a", "not.a.type")]))
        self.assertTrue(any("unknown type" in p for p in ctx.exception.problems))
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("a"), node("a")]))
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("bad id!")]))

    def test_required_config_for_pr_deploy_http(self):
        # A git.pr with no title is valid: at run time it uses the run's PR_BODY.md (/lfg:ship writes it).
        self.assertTrue(W.validate(wf([node("p", "git.pr")])))
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("d", "deploy")]))
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("h", "http", config={"url": "ftp://example.com/x"})]))
        with self.assertRaises(W.Invalid):
            W.validate(wf([node("h", "http", config={"url": "https://example.com/?token=abc"})]))
        self.assertTrue(W.validate(wf([node("h", "http", config={"url": "https://example.com/hook"}),
                                        node("d", "deploy", config={"command": "make ship"}),
                                        node("p", "git.pr", config={"title": "Add it"})])))

    def test_render_templates(self):
        ctx = {"input": "hello", "params": {"foo": "bar", "n": 3}, "issue": "ENG-1", "repo": "/r", "branch": "b",
               "nodes": {"a": {"output": "out-a"}}}
        self.assertEqual(W.render("{{input}} {{params.foo}} {{nodes.a.output}} {{issue}} {{repo}} {{branch}}",
                                  ctx), "hello bar out-a ENG-1 /r b")
        self.assertEqual(W.render("{{params.missing}}/{{nodes.nope.output}}/{{unknown}}", ctx), "//")
        self.assertEqual(W.render("{{params.n}}", ctx), "3")
        self.assertEqual(W.render("no refs", ctx), "no refs")

    def test_schedule_due_matches_cron_and_timezone(self):
        flow = wf([node("s", "trigger.schedule", config={"cron": "0 9 * * 1-5"})])
        mon = __import__("datetime").datetime(2026, 12, 14, 9, 0)  # Monday
        self.assertTrue(W.schedule_due(flow, mon))
        self.assertFalse(W.schedule_due(flow, mon.replace(hour=10)))
        self.assertFalse(W.schedule_due(flow, mon.replace(day=19)))  # Saturday
        self.assertFalse(W.schedule_due(wf([node("m", "trigger.manual")]), mon))


class StorageTest(unittest.TestCase):
    def setUp(self):
        self._old_home = C.LFG_HOME
        C.LFG_HOME = _TMP_HOME
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)
        self.tmp = tempfile.mkdtemp(prefix="lfg-wf-store-")

    def test_save_load_delete_global(self):
        flow = W.new_workflow("Ship it")
        flow["nodes"] = [node("a", "trigger.manual")]
        saved = W.save_workflow(flow)
        path = C.lfg_path("workflows", saved["id"] + ".json")
        self.assertTrue(os.path.isfile(path))
        self.assertEqual(W.load_workflow(saved["id"])["name"], "Ship it")
        self.assertIn(saved["id"], [w["id"] for w in W.list_workflows()])
        self.assertTrue(W.delete_workflow(saved["id"]))
        self.assertIsNone(W.load_workflow(saved["id"]))
        self.assertFalse(os.path.exists(path))

    def test_repo_scoped_path(self):
        rid = "demo-12345678"
        flow = W.new_workflow("Repo flow", scope="repo", repo=rid)
        flow["nodes"] = [node("a", "trigger.manual")]
        saved = W.save_workflow(flow)
        self.assertEqual(saved["repo"], rid)
        self.assertTrue(os.path.isfile(C.lfg_path("workflows", "repos", rid, saved["id"] + ".json")))
        self.assertFalse(os.path.exists(C.lfg_path("workflows", saved["id"] + ".json")))
        self.assertEqual(W.load_workflow(saved["id"], repo=rid)["id"], saved["id"])
        self.assertIsNone(W.load_workflow(saved["id"], repo="other-00000000"))
        self.assertIn(saved["id"], [w["id"] for w in W.list_workflows(rid)])
        self.assertTrue(W.delete_workflow(saved["id"], repo=rid))
        self.assertIsNone(W.load_workflow(saved["id"], repo=rid))


class RunTest(unittest.TestCase):
    def setUp(self):
        self._old_home = C.LFG_HOME
        C.LFG_HOME = _TMP_HOME
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)
        self.tmp = tempfile.mkdtemp(prefix="lfg-wf-run-")
        self.git_env = mock.patch.dict(os.environ, GIT_ENV)
        self.git_env.start()
        self.addCleanup(self.git_env.stop)
        self.root = os.path.join(self.tmp, "repo")
        os.makedirs(self.root)
        git(self.root, "init", "-q", "-b", "main")
        with open(os.path.join(self.root, "app.py"), "w") as fh:
            fh.write("print('hi')\n")
        git(self.root, "add", "-A")
        git(self.root, "commit", "-qm", "first")
        self.rid = C.repo_id(self.root)

    def start(self, flow, params=None):
        return W.start_run(flow, params or {}, repo=self.root)

    def test_topological_order_edge_conditions_and_templates(self):
        seen = []

        def fake(node, rctx):
            seen.append(node["id"])
            return "out-" + node["id"]

        flow = wf([node("a", config={"prompt": "go {{input}}"}),
                   node("b", config={"prompt": "got {{nodes.a.output}}"}),
                   node("c", config={"prompt": "last {{nodes.b.output}}"})],
                  [{"from": "a", "to": "b", "on": "success"},
                   {"from": "b", "to": "c", "on": "success"}])
        with mock.patch.object(W, "_run_agent", side_effect=fake):
            run = wait_done(self.start(flow, {"input": "ticket"}))
        self.assertEqual(run["status"], "done")
        self.assertEqual(seen, ["a", "b", "c"])
        self.assertEqual(run["nodes"]["a"]["output"], "out-a")
        self.assertEqual(run["nodes"]["c"]["output"], "out-c")
        self.assertEqual([e["event"] for e in run["log"]].count("done"), 3)
        self.assertEqual(run["repo"], self.rid)

    def test_failure_edges_are_followed_and_success_edges_are_not(self):
        def fake(node, rctx):
            if node["id"] == "a":
                raise RuntimeError("boom")
            return "ran " + node["id"]

        flow = wf([node("a"), node("b"), node("c")],
                  [{"from": "a", "to": "b", "on": "success"},
                   {"from": "a", "to": "c", "on": "failure"}])
        with mock.patch.object(W, "_run_agent", side_effect=fake):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["nodes"]["a"]["status"], "failed")
        self.assertEqual(run["nodes"]["b"]["status"], "skipped")
        self.assertEqual(run["nodes"]["c"]["status"], "done")
        self.assertEqual(run["nodes"]["c"]["output"], "ran c")

    def test_continue_on_error_and_always_edges(self):
        def fake(node, rctx):
            if node["id"] == "a":
                raise RuntimeError("boom")
            return "ran " + node["id"]

        flow = wf([node("a", continue_on_error=True), node("b"), node("c")],
                  [{"from": "a", "to": "b", "on": "success"},
                   {"from": "a", "to": "c", "on": "always"}])
        with mock.patch.object(W, "_run_agent", side_effect=fake):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "done")
        self.assertEqual(run["nodes"]["a"]["status"], "failed")
        self.assertEqual(run["nodes"]["b"]["status"], "done")
        self.assertEqual(run["nodes"]["c"]["status"], "done")

    def test_parallel_bound(self):
        active, peak, lock = [], [0], threading.Lock()

        def fake(node, rctx):
            with lock:
                active.append(node["id"])
                peak[0] = max(peak[0], len(active))
            time.sleep(0.15)
            with lock:
                active.remove(node["id"])
            return node["id"]

        flow = wf([node(x) for x in "abcd"], [], max_parallel=2)
        with mock.patch.object(W, "_run_agent", side_effect=fake):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "done")
        self.assertEqual({n["status"] for n in run["nodes"].values()}, {"done"})
        self.assertLessEqual(peak[0], 2)

    def test_human_node_pauses_and_resumes_approve(self):
        flow = wf([node("h", "human", config={"prompt": "Ship?", "choices": ["Approve", "Reject"]})])
        run_id = self.start(flow)
        waiting = wait_for(run_id, "waiting")
        self.assertEqual(waiting["waiting"]["kind"], "human")
        self.assertEqual(waiting["waiting"]["node"], "h")
        W.resume_run(run_id, "Approve")
        run = wait_done(run_id)
        self.assertEqual(run["status"], "done")
        self.assertEqual(run["nodes"]["h"]["status"], "done")
        self.assertEqual(run["nodes"]["h"]["output"], "Approve")
        self.assertIsNone(run["waiting"])

    def test_human_node_reject_fails_the_node(self):
        flow = wf([node("h", "human")])
        run_id = self.start(flow)
        wait_for(run_id, "waiting")
        W.resume_run(run_id, "Reject")
        run = wait_done(run_id)
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["nodes"]["h"]["status"], "failed")

    def test_cancel_marks_run_and_node_cancelled(self):
        started = threading.Event()

        def slow(node, rctx):
            started.set()
            time.sleep(0.4)
            return "late"

        flow = wf([node("a")])
        with mock.patch.object(W, "_run_agent", side_effect=slow):
            run_id = self.start(flow)
            self.assertTrue(started.wait(5))
            self.assertIn(run_id, W.running_run_ids())
            self.assertTrue(W.cancel_run(run_id))
        run = wait_done(run_id)
        self.assertEqual(run["status"], "cancelled")
        self.assertEqual(run["nodes"]["a"]["status"], "cancelled")
        self.assertNotIn(run_id, W.running_run_ids())
        self.assertTrue(W.delete_run(run_id))
        self.assertIsNone(W.get_run(run_id))

    def test_retries_rerun_a_failed_node(self):
        calls = []

        def flaky(node, rctx):
            calls.append(node["id"])
            return "ok"

        flow = wf([node("a", retries=2)])
        with mock.patch.object(W, "_run_agent", side_effect=flaky):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "done")
        self.assertEqual(run["nodes"]["a"]["attempts"], 1)
        self.assertEqual(calls, ["a"])

        calls[:] = []

        def fails(node, rctx):
            calls.append(node["id"])
            raise RuntimeError("still broken")

        with mock.patch.object(W, "_run_agent", side_effect=fails):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["nodes"]["a"]["attempts"], 3)
        self.assertEqual(len(calls), 3)
        self.assertIn("still broken", run["nodes"]["a"]["error"])

    def test_always_edge_fires_after_a_failed_node(self):
        def fake(node, rctx):
            if node["id"] == "a":
                raise RuntimeError("boom")
            return "ran"

        flow = wf([node("a"), node("b")], [{"from": "a", "to": "b", "on": "always"}])
        with mock.patch.object(W, "_run_agent", side_effect=fake):
            run = wait_done(self.start(flow))
        self.assertEqual(run["nodes"]["b"]["status"], "done")
        self.assertEqual(run["nodes"]["b"]["output"], "ran")

    def test_tail_run_returns_only_new_log_entries(self):
        flow = wf([node("a", "trigger.manual")])
        run = wait_done(self.start(flow))
        self.assertGreaterEqual(len(W.tail_run(run["id"])["log"]), 1)
        self.assertEqual(W.tail_run(run["id"], since=99)["log"], [])
        self.assertEqual(W.tail_run("nope"), None)

    def test_git_commit_commits_and_excludes_packet_files(self):
        local = os.path.join(self.root, ".lfg-run")
        os.makedirs(local)
        with open(os.path.join(local, "COMMIT_MSG.md"), "w") as fh:
            fh.write("feat: packet\n")
        with open(os.path.join(local, "PR_BODY.md"), "w") as fh:
            fh.write("Body\n")
        with open(os.path.join(self.root, "app.py"), "w") as fh:
            fh.write("print('bye')\n")
        flow = wf([node("g", "git.commit", config={"message": "feat: change"})])
        with mock.patch.object(C, "current_run", return_value=local):
            run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "done")
        self.assertEqual(run["nodes"]["g"]["status"], "done")
        shown = git(self.root, "show", "--stat", "--format=", "HEAD")
        self.assertIn("app.py", shown)
        self.assertNotIn("COMMIT_MSG.md", shown)
        self.assertNotIn("PR_BODY.md", shown)
        self.assertIn(".lfg-run/COMMIT_MSG.md", git(self.root, "status", "--porcelain", "-uall"))

    def test_git_commit_nothing_to_commit_is_skipped(self):
        flow = wf([node("g", "git.commit", config={"message": "nothing"})])
        run = wait_done(self.start(flow))
        self.assertEqual(run["status"], "done")
        self.assertEqual(run["nodes"]["g"]["status"], "skipped")

    def test_git_pr_pauses_for_confirmation(self):
        flow = wf([node("p", "git.pr", config={"title": "Add it"})])
        run_id = self.start(flow)
        waiting = wait_for(run_id, "waiting")
        self.assertEqual(waiting["waiting"]["kind"], "confirm")
        W.resume_run(run_id, "Cancel")
        run = wait_done(run_id)
        self.assertEqual(run["status"], "failed")
        self.assertEqual(run["nodes"]["p"]["status"], "failed")


if __name__ == "__main__":
    unittest.main()
