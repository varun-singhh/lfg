"""Integration tests: status, read-only behavior, and confirmation gates. No network."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore.integrations import docker, github, issues, manager, secrets, share  # noqa: E402


class IntegrationsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="lfg-int-test-")
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self._old_home = C.LFG_HOME
        C.LFG_HOME = self.tmp
        self.addCleanup(setattr, C, "LFG_HOME", self._old_home)
        C.ensure_dir(C.LFG_HOME)

    def test_status_degrades_without_services(self):
        with mock.patch.object(C, "which", return_value=None), \
                mock.patch("lfgcore.integrations.secrets.available", return_value=False):
            s = manager.status()
        self.assertFalse(s["github"]["available"])
        self.assertFalse(s["docker"]["available"])
        self.assertFalse(s["vercel"]["configured"])
        self.assertTrue(s["privacy"]["local_only"])
        self.assertEqual(s["privacy"]["external_writes"], "confirmation-required")

    def test_github_actions_filters_by_sha_client_side(self):
        cp = subprocess.CompletedProcess([], 0, json.dumps([
            {"databaseId": 1, "headSha": "abc123def456", "name": "CI"},
            {"databaseId": 2, "headSha": "zzz999", "name": "Other"},
        ]), "")
        with mock.patch.object(C, "which", return_value="/usr/bin/gh"), \
                mock.patch.object(C, "run", return_value=cp) as run:
            out = github.actions("/tmp", branch="feature", sha="abc123", limit=5)
        self.assertEqual([r["databaseId"] for r in out["runs"]], [1])
        argv = run.call_args[0][0]
        self.assertIn("--branch", argv)
        self.assertNotIn("--commit", argv)  # gh run list doesn't support it; we filter

    def test_github_rerun_requires_confirmation(self):
        with self.assertRaises(github.Invalid):
            github.rerun_failed("/tmp", 1)
        with mock.patch.object(C, "which", return_value="/usr/bin/gh"), \
                mock.patch.object(C, "run", return_value=subprocess.CompletedProcess([], 0, "", "")):
            self.assertTrue(github.rerun_failed("/tmp", 1, confirmed=True)["started"])

    def test_docker_mutations_require_confirmation(self):
        with self.assertRaises(docker.Invalid):
            docker.action("db", "stop")
        with self.assertRaises(docker.Invalid):
            docker.action("db", "rm", confirmed=True)
        with mock.patch.object(C, "which", return_value="/usr/bin/docker"), \
                mock.patch.object(C, "run", return_value=subprocess.CompletedProcess([], 0, "ok", "")):
            self.assertTrue(docker.action("db", "stop", confirmed=True)["ok"])

    def test_docker_containers_parse_compose_labels(self):
        line = json.dumps({"ID": "abc", "Names": "app-db-1", "Image": "postgres",
                           "State": "running", "Labels": "com.docker.compose.project=app,com.docker.compose.service=db,"
                                     "com.docker.compose.project.working_dir=/tmp/app"})
        cp = subprocess.CompletedProcess([], 0, line + "\n", "")
        with mock.patch.object(C, "which", return_value="/usr/bin/docker"), \
                mock.patch.object(C, "run", return_value=cp):
            out = docker.containers()
        c = out["containers"][0]
        self.assertEqual(c["project"], "app")
        self.assertEqual(c["service"], "db")
        self.assertEqual(c["working_dir"], "/tmp/app")

    def test_jira_config_requires_https_and_valid_email(self):
        with self.assertRaises(issues.Invalid):
            issues.save_jira_config("http://example.com", "a@b.com", "token")
        with self.assertRaises(issues.Invalid):
            issues.save_jira_config("https://example.com", "not-an-email", "token")

    def test_jira_comment_requires_confirmation(self):
        with self.assertRaises(issues.Invalid):
            issues.jira_comment("ENG-1", "hello")
        with self.assertRaises(issues.Invalid):
            issues.jira_comment("bad", "hello", confirmed=True)

    def test_issue_key_detection(self):
        self.assertEqual(issues.detect_key("feature/ENG-123-x"), "ENG-123")
        self.assertEqual(issues.detect_key("no key here"), "")

    def test_keychain_not_available_off_macos(self):
        with mock.patch("sys.platform", "linux"):
            self.assertFalse(secrets.available())
            with self.assertRaises(secrets.Invalid):
                secrets.set_secret("x", "y")

    def test_share_payload_is_manual_and_excludes_personal(self):
        item = {"statement": "S", "rationale": "R", "type": "decision", "confidence": "derived",
                "scope": "shareable", "source": "test"}
        p = share.payload(item, "slack")
        self.assertIn("S", p["text"])
        self.assertEqual(p["channel"], "slack")
        with self.assertRaises(share.Invalid):
            share.payload(dict(item, scope="personal"))

    def test_manager_work_context_degrades(self):
        with mock.patch("lfgcore.integrations.manager.github.actions", side_effect=RuntimeError("no gh")), \
                mock.patch("lfgcore.integrations.manager.docker.status", return_value={"available": False}), \
                mock.patch("lfgcore.integrations.manager.vercel.deployment_for_sha", return_value={"found": False}), \
                mock.patch("lfgcore.integrations.manager._sonar_for_branch", return_value={"available": False}):
            ctx = manager.work_context("r1", {"key": "", "branch": "b", "prs": []}, "/tmp")
        self.assertEqual(ctx["actions"]["runs"], [])
        self.assertFalse(ctx["docker"]["available"])
        self.assertFalse(ctx["vercel"]["found"])


if __name__ == "__main__":
    unittest.main()
