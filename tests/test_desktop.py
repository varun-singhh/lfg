"""Tests for the local LFG Desktop service layer. No real ~/.lfg, network, or external app is touched."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

_TMP_HOME = tempfile.mkdtemp(prefix="lfg-desktop-test-home-")
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "plugin", "lib"))

from lfgcore import common as C  # noqa: E402
from lfgcore import desktop as D  # noqa: E402
from lfgcore import ui  # noqa: E402


class DesktopPreferencesTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        for f in (D._prefs_path(),):
            try:
                os.remove(f)
            except OSError:
                pass
        D._ACTIVE_WORK = False
        D._CAFFEINATE = None
        D._POWER_CACHE.update(at=0.0, ac=True)
        D._cancel_wake_timer()

    def test_defaults_are_local_and_safe(self):
        p = D.preferences()
        self.assertEqual(p["keep_awake"], "off")
        self.assertTrue(p["close_to_tray"])
        self.assertTrue(p["memory_auto_pause"])
        self.assertNotIn("telemetry", p)

    def test_preferences_round_trip_and_ignore_unknown_keys(self):
        D.save_preferences({"keep_awake": "active", "preferred_editor": "cursor", "secret": "no"})
        p = D.preferences()
        self.assertEqual(p["keep_awake"], "active")
        self.assertEqual(p["preferred_editor"], "cursor")
        self.assertNotIn("secret", p)
        raw = C.read_json(D._prefs_path(), {})
        self.assertEqual(raw["keep_awake"], "active")
        self.assertNotIn("secret", raw)

    def test_invalid_power_mode_is_ignored(self):
        D.save_preferences({"keep_awake": "forever"})
        self.assertEqual(D.preferences()["keep_awake"], "off")

    def test_edition_defaults_to_luxe_and_only_accepts_editions(self):
        self.assertEqual(D.preferences()["edition"], "lite")  # stored default; the app opens Luxe when unset
        D.save_preferences({"edition": "luxe"})
        self.assertEqual(D.preferences()["edition"], "luxe")
        D.save_preferences({"edition": "nonsense"})
        self.assertEqual(D.preferences()["edition"], "luxe")
        with mock.patch.object(C, "PLUGIN_DIR", os.path.join(os.path.dirname(__file__), "..", "plugin")):
            self.assertTrue(D.luxe_available())

    def test_status_reports_edition_and_luxe_availability(self):
        with mock.patch.object(C, "PLUGIN_DIR", os.path.join(os.path.dirname(__file__), "..", "plugin")):
            st = D.status()
            self.assertTrue(st["luxe"])
            self.assertIn(st["edition"], ("lite", "luxe"))
            self.assertEqual(st["preferences"]["edition"], st["edition"])

    def test_discovery_reads_existing_lfg_without_writing(self):
        before = C.read_json(D._prefs_path(), None)
        d = D.discovery()
        self.assertEqual(d["api"], 1)
        self.assertTrue(d["privacy"]["local_only"])
        self.assertFalse(d["privacy"]["brain_sync"])
        self.assertIn("engine", d)
        self.assertEqual(C.read_json(D._prefs_path(), None), before)


class DesktopPowerTest(unittest.TestCase):
    def setUp(self):
        C.LFG_HOME = _TMP_HOME
        D.stop_all()
        D._ACTIVE_WORK = False
        D._POWER_CACHE.update(at=0.0, ac=True)
        D._cancel_wake_timer()
        D.save_preferences({"keep_awake": "off", "keep_awake_until": ""})
        D.stop_all()

    def tearDown(self):
        D.stop_all()

    def _fake_sessions(self, states):
        live = [types.SimpleNamespace(state=s) for s in states]
        return mock.patch.object(D, "_live_sessions", return_value=live)

    def test_off_does_not_start_caffeinate(self):
        with mock.patch.object(D.subprocess, "Popen") as popen:
            D.set_active_work(True)
            popen.assert_not_called()
            self.assertFalse(D.power_state()["active"])

    def test_active_mode_starts_only_for_active_sessions(self):
        with self._fake_sessions(["idle"]), mock.patch.object(D.subprocess, "Popen") as popen:
            popen.return_value.wait.return_value = 0
            D.set_keep_awake("active")
            popen.assert_not_called()
        with self._fake_sessions(["working"]), mock.patch.object(D.subprocess, "Popen") as popen:
            proc = mock.Mock()
            popen.return_value = proc
            D._sync_power()
            popen.assert_called_once_with(["/usr/bin/caffeinate", "-i"],
                                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                          start_new_session=True)
            self.assertTrue(D.power_state()["active"])

    def test_power_only_mode_respects_battery(self):
        with self._fake_sessions(["working"]):
            with mock.patch.object(D, "_run", return_value=subprocess.CompletedProcess([], 0, "Battery Power", "")), \
                    mock.patch.object(D.subprocess, "Popen") as popen:
                D._POWER_CACHE.update(at=0.0, ac=False)
                D.set_keep_awake("active_power")
                popen.assert_not_called()

    def test_one_shot_and_allow_sleep_now(self):
        with mock.patch.object(D.subprocess, "Popen") as popen:
            proc = mock.Mock()
            popen.return_value = proc
            with mock.patch.object(D.time, "time", return_value=1000.0):
                D.keep_awake_for(30)
                self.assertTrue(D.power_state()["active"])
                self.assertTrue(D.power_state()["temporary"])
                D.allow_sleep_now()
                self.assertFalse(D.power_state()["active"])
                proc.terminate.assert_called_once()

    def test_one_shot_expires_on_reconcile(self):
        with mock.patch.object(D.subprocess, "Popen") as popen:
            proc = mock.Mock()
            popen.return_value = proc
            with mock.patch.object(D.time, "time", return_value=1000.0):
                D.keep_awake_for(30)
                self.assertTrue(D.power_state()["active"])
            with mock.patch.object(D.time, "time", return_value=3000.0):
                D.reconcile()
                self.assertFalse(D.power_state()["temporary"])
                self.assertFalse(D.power_state()["active"])
        with self._fake_sessions(["idle"]):
            self.assertFalse(D._active_work())
        D.set_active_work(True)
        self.assertTrue(D._active_work())


class DesktopMemoryTest(unittest.TestCase):
    def test_vm_stat_and_pressure_parsing(self):
        vm = """Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                               1000.
Pages occupied by compressor:             2000.
"""
        def fake_run(argv, timeout=15):
            if argv[:2] == ["/usr/sbin/sysctl", "-n"]:
                return subprocess.CompletedProcess(argv, 0, "4\n", "")
            if argv == ["/usr/bin/vm_stat"]:
                return subprocess.CompletedProcess(argv, 0, vm, "")
            if argv == ["/usr/sbin/sysctl", "-n", "vm.swapusage"]:
                return subprocess.CompletedProcess(argv, 0, "total = 2048.00M used = 1.50G free = 1",
                                                   "")
            return subprocess.CompletedProcess(argv, 0, "", "")
        with mock.patch.object(D, "_run", side_effect=fake_run):
            self.assertEqual(D._memory_level(), "critical")
            self.assertEqual(D._vm_stat()["Pages free"], 1000 * 16384)

    def test_groups_include_all_processes_not_just_top_n(self):
        procs = [
            {"pid": 1, "ppid": 0, "rss": 10, "name": "claude", "group": "claude"},
            {"pid": 2, "ppid": 0, "rss": 20, "name": "python3", "group": "lfg"},
            {"pid": 3, "ppid": 0, "rss": 30, "name": "Docker", "group": "docker"},
        ]
        with mock.patch.object(D, "_processes", return_value=list(procs)), \
                mock.patch.object(D, "_sysctl", return_value=""), \
                mock.patch.object(D, "_vm_stat", return_value={}), \
                mock.patch.object(D, "_memory_level", return_value="normal"):
            snap = D.memory_snapshot(limit=1)
        self.assertEqual(len(snap["processes"]), 1)
        self.assertEqual(snap["groups"]["docker"]["rss"], 30)
        self.assertEqual(snap["groups"]["lfg"]["count"], 1)
        self.assertFalse(snap["actions"]["auto_kill"])
        self.assertNotIn("args", json.dumps(snap))
        self.assertNotIn("env", json.dumps(snap))

    def test_memory_history_trend_and_one_shot_alert(self):
        D._MEMORY.update(last="normal", history=[], alerted="normal")
        self.addCleanup(D._MEMORY.update, last="normal", history=[], alerted="normal")
        clock = iter([1000, 1010, 1020, 1030, 1031])  # one sample per 10 s; the last read is too soon to add one
        with mock.patch.object(D, "_processes", return_value=[]), \
                mock.patch.object(D, "_sysctl", return_value=""), \
                mock.patch.object(D, "_vm_stat", return_value={"Pages free": 1}), \
                mock.patch.object(D.time, "time", side_effect=lambda: next(clock)), \
                mock.patch.object(D, "_memory_level",
                                  side_effect=["normal", "normal", "warning", "critical", "critical"]):
            first = D.memory_snapshot(limit=1)
            D.memory_snapshot(limit=1)
            third = D.memory_snapshot(limit=1)
            fourth = D.memory_snapshot(limit=1)
            self.assertEqual(len(D.memory_snapshot(limit=1)["history"]), 4)
        self.assertEqual(len(fourth["history"]), 4)
        self.assertEqual(first["trend"], "steady")
        self.assertEqual(fourth["trend"], "rising")
        self.assertEqual(third["alert"]["level"], "warning")
        self.assertEqual(fourth["alert"]["level"], "critical")
        # tray alerts are one-shot per level; the page alert remains visible
        D._MEMORY["alerted"] = "high"
        with mock.patch.object(D, "_memory_level", return_value="critical"), \
                mock.patch.object(D, "_processes", return_value=[]), \
                mock.patch.object(D, "_sysctl", return_value=""), \
                mock.patch.object(D, "_vm_stat", return_value={}):
            self.assertIsNone(D._tray_alert_locked("critical"))
            self.assertEqual(D.memory_snapshot(limit=1)["alert"]["level"], "critical")

    def test_stop_process_requires_confirmation_and_refuses_lfg(self):
        with self.assertRaises(D.Invalid):
            D.memory_action("stop_process", 123, confirmed=False)
        proc = {"pid": 123, "name": "python3 · lfg", "group": "lfg", "rss": 1}
        with mock.patch.object(D, "_processes", return_value=[proc]):
            with self.assertRaises(D.Invalid):
                D.memory_action("stop_process", 123, confirmed=True)

    def test_stop_process_terminates_only_a_confirmed_user_process(self):
        proc = {"pid": 4321, "name": "node", "group": "terminal", "rss": 1}
        with mock.patch.object(D, "_processes", return_value=[proc]), \
                mock.patch.object(D, "_run",
                                  return_value=subprocess.CompletedProcess([], 0, "%d\n" % os.getuid(), "")), \
                mock.patch.object(D.os, "kill") as kill:
            r = D.memory_action("stop_process", 4321, confirmed=True)
        self.assertTrue(r["ok"])
        self.assertEqual(r["name"], "node")
        kill.assert_called_once()

    def test_open_workspace_is_one_tab_per_repo(self):
        root = tempfile.mkdtemp(prefix="lfg-ws-repo-")
        self.addCleanup(shutil.rmtree, root, True)
        repo = {"id": "app-1", "name": "app", "root": root, "branch": "main"}
        with mock.patch("lfgcore.dash.repos", return_value={"repos": [repo]}):
            out = D.open_workspace("app-1", "feat/x")
            # the tab is the repo; the branch is only where its branch picker starts
            self.assertEqual((out["root"], out["name"], out["branch"]), (root, "app", "feat/x"))
            with self.assertRaises(D.Invalid):
                D.open_workspace("nope")
            with self.assertRaises(D.Invalid):
                D.open_workspace("app-1", "", "/etc")


class DesktopNativeActionTest(unittest.TestCase):
    def test_editor_rejects_path_traversal(self):
        root = tempfile.mkdtemp(prefix="lfg-desktop-repo-")
        with self.assertRaises(D.Invalid):
            D.open_editor(root, "../outside.txt")

    def test_reveal_rejects_missing_path(self):
        with self.assertRaises(D.Invalid):
            D.reveal("/definitely/not/a/real/lfg/path")

    def test_native_action_requires_known_project(self):
        with mock.patch.object(D, "_known_roots", return_value=set()):
            with self.assertRaises(D.Invalid):
                D.open_editor("/tmp", "")
            with self.assertRaises(D.Invalid):
                D.open_iterm("/tmp")

    def test_iterm_missing_app(self):
        with mock.patch.object(D, "_app_exists", return_value=False):
            with self.assertRaises(D.Invalid):
                D.open_iterm("/tmp")


class DesktopAuthTest(unittest.TestCase):
    def _handler(self, token, headers):
        h = object.__new__(ui.Handler)
        h.desktop_token = token
        h.headers = headers
        return h

    def test_token_is_required_exactly(self):
        h = self._handler("abc123", {"X-LFG-Desktop": "abc123"})
        self.assertTrue(h._desktop_request())
        h.headers = {"X-LFG-Desktop": "abc124"}
        self.assertFalse(h._desktop_request())
        h.headers = {}
        self.assertFalse(h._desktop_request())

    def test_empty_token_never_authenticates(self):
        h = self._handler("", {"X-LFG-Desktop": ""})
        self.assertFalse(h._desktop_request())

    def test_desktop_api_health(self):
        d = ui.api("desktop_health", {})
        self.assertTrue(d["ok"])
        self.assertIn("power", d)

    def test_desktop_api_unknown(self):
        self.assertFalse(ui.api("desktop_nope", {})["available"])

    def test_engine_stops_when_its_app_is_gone(self):
        # The parent (the Tauri app) disappears: the engine shuts itself down instead of lingering as an orphan.
        with mock.patch.object(ui.os, "getppid", side_effect=[1]), \
                mock.patch.object(ui.os, "kill") as kill, \
                mock.patch.object(ui.time, "sleep"):
            ui._desktop_parent_watch(4242, every=0)
        kill.assert_called_once()
        self.assertEqual(kill.call_args[0][0], os.getpid())

    def test_desktop_memory_notification_at_90_percent_once(self):
        D._MEMORY["alerted"] = "normal"
        self.addCleanup(D._MEMORY.update, alerted="normal")
        G = 1024 ** 3
        self.assertIsNone(D._tray_alert_locked("warning", 13 * G, 16 * G))       # 81%: pressure alone isn't enough
        a = D._tray_alert_locked("normal", int(14.5 * G), 16 * G, {"name": "Chrome", "rss": 3 * G})
        self.assertEqual(a["title"], "Memory is 91% full")
        self.assertIn("Chrome", a["body"])
        self.assertIsNone(D._tray_alert_locked("normal", 15 * G, 16 * G))         # still high: no repeat
        self.assertIsNone(D._tray_alert_locked("normal", int(13.9 * G), 16 * G))  # 87%: not re-armed yet
        self.assertIsNone(D._tray_alert_locked("normal", 14 * G, 16 * G))
        self.assertIsNone(D._tray_alert_locked("normal", 12 * G, 16 * G))         # 75%: re-armed
        self.assertIsNotNone(D._tray_alert_locked("normal", int(14.6 * G), 16 * G))
        D._MEMORY["alerted"] = "normal"
        self.assertEqual(D._tray_alert_locked("critical", 0, 0)["title"], "Memory pressure is critical")


class DesktopUpdateTest(unittest.TestCase):
    def test_semver_compare(self):
        from lfgcore import desktop_install as DI
        self.assertTrue(DI.newer("1.1.0", "1.0.0"))
        self.assertTrue(DI.newer("1.10.0", "1.9.3"))
        self.assertTrue(DI.newer("2", "1.9.9"))
        self.assertFalse(DI.newer("1.0.0", "1.0.0"))
        self.assertFalse(DI.newer("1.0.0", "1.0.1"))

    def test_offer_says_when_the_installed_app_is_older(self):
        from lfgcore import desktop_install as DI
        rel = {"version": "1.1.0", "dmg_url": "u", "name": "LFG.dmg"}
        with mock.patch.object(DI, "latest", return_value=rel), mock.patch.object(DI.sys, "platform", "darwin"), \
                mock.patch.object(DI, "installed", return_value="/Applications/LFG.app"):
            with mock.patch.object(DI, "_installed_version", return_value="1.0.0"):
                self.assertTrue(DI.offer()["update_available"])
            with mock.patch.object(DI, "_installed_version", return_value="1.1.0"):
                self.assertFalse(DI.offer()["update_available"])

    def test_relaunch_runs_detached(self):
        from lfgcore import desktop_install as DI
        with mock.patch.object(DI, "installed", return_value="/Applications/LFG.app"), \
                mock.patch.object(DI.sys, "platform", "darwin"), mock.patch.object(DI.subprocess, "Popen") as po:
            self.assertTrue(DI.relaunch()["relaunching"])
        self.assertTrue(po.call_args.kwargs["start_new_session"])
        self.assertIn("open -n /Applications/LFG.app", po.call_args.args[0][2])


class NotificationAgeTest(unittest.TestCase):
    def test_in_app_notifications_last_one_day(self):
        from lfgcore import notify as N
        home = tempfile.mkdtemp(prefix="lfg-notify-")
        self.addCleanup(shutil.rmtree, home, True)
        old_home = C.LFG_HOME
        self.addCleanup(setattr, C, "LFG_HOME", old_home)
        C.LFG_HOME = home
        now = 2_000_000_000.0
        old = {"id": "%d" % int((now - 2 * 86400) * 1e9), "ts": "", "kind": "x", "title": "two days old", "ok": True}
        new = {"id": "%d" % int((now - 3600) * 1e9), "ts": "", "kind": "x", "title": "an hour old", "ok": True}
        C.write_text(N._path(), json.dumps(old) + "\n" + json.dumps(new) + "\n")
        with mock.patch.object(N.time, "time", return_value=now):
            titles = [e["title"] for e in N.recent()["events"]]
        self.assertEqual(titles, ["an hour old"])
        self.assertNotIn("two days old", C.read_text(N._path()))


class DesktopRoutesTest(unittest.TestCase):
    def test_every_desktop_call_in_the_ui_and_app_has_a_server_route(self):
        import glob
        import re
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        used = set()
        for f in glob.glob(os.path.join(here, "plugin", "lib", "lfgcore", "ui_assets", "*.js")) + \
                glob.glob(os.path.join(here, "desktop", "src-tauri", "src", "*.rs")):
            used |= set(re.findall(r"desktop_[a-z_]+", open(f).read()))
        used -= {"desktop_api"}  # the version-probe field, not a route
        routed = set(re.findall(r'"(desktop_[a-z_]+)"', open(ui.__file__).read()))
        self.assertEqual(sorted(used - routed), [])


if __name__ == "__main__":
    unittest.main()


class RestartTest(unittest.TestCase):
    def test_relaunch_needs_no_applescript(self):
        from lfgcore import desktop_install as DI
        with mock.patch.object(DI, "installed", return_value="/Applications/LFG.app"), \
                mock.patch.object(DI.sys, "platform", "darwin"), mock.patch.object(DI.subprocess, "Popen") as po:
            DI.relaunch()
        script = po.call_args.args[0][2]
        self.assertNotIn("osascript", script)
        self.assertIn("open -n /Applications/LFG.app", script)  # by path, never a stale copy found by id

    def test_browser_restart_reexecs_after_clean_shutdown(self):
        from lfgcore import ui
        srv = mock.Mock()
        self.addCleanup(ui._RESTART.update, asked=False, srv=None)
        ui._RESTART["srv"] = srv
        with mock.patch.object(ui.threading, "Timer") as tm:
            ui.restart_soon()
        self.assertTrue(ui._RESTART["asked"])
        self.assertIs(tm.call_args.args[1], srv.shutdown)  # serve() then runs its normal shutdown
        with mock.patch.object(ui.os, "execv") as ex, mock.patch.object(ui.sys, "argv", ["/x/lfg", "ui"]):
            ui._reexec()
        self.assertIn("--no-open", ex.call_args.args[1])

    def test_desktop_engine_refuses_server_restart(self):
        from lfgcore import ui
        src = open(ui.__file__).read()
        self.assertIn('if what == "engine_restart":', src)
        self.assertIn('"restart_app"', open(os.path.join(os.path.dirname(ui.__file__), "..", "..", "..",
                                                       "desktop", "src-tauri", "build.rs")).read())


class SecurityTest(unittest.TestCase):
    def test_installer_downloads_only_from_this_repos_releases(self):
        from lfgcore import desktop_install as DI
        for bad in ("http://github.com/varun-singhh/lfg/releases/download/x.dmg",
                    "https://evil.example/LFG.dmg", "file:///etc/passwd",
                    "https://github.com/someone/lfg/releases/download/x.dmg"):
            with self.assertRaises(DI.Invalid):
                DI._download(bad, "/dev/null", "x")

    def test_credentials_only_over_https(self):
        import urllib.request
        from lfgcore import common as C
        for bad in ("http://jira.example/rest", "file:///etc/passwd"):
            with self.assertRaises(ValueError):
                C.open_authed(urllib.request.Request(bad, headers={"Authorization": "Basic x"}))

    def test_token_calls_never_follow_redirects(self):
        from lfgcore import common as C
        h = C._NoRedirect()
        self.assertIsNone(h.redirect_request(None, None, 302, "Found", {}, "http://elsewhere/"))


class PinnedToolsTest(unittest.TestCase):
    def test_every_python_tool_is_pinned(self):
        from lfgcore import setup as SU
        tools = {t for p in SU.PACKS.values() for t in p.get("uv", [])}
        self.assertEqual(tools - set(SU.UV_PIN), set())
        for v in SU.UV_PIN.values():
            self.assertRegex(v, r"^\d+\.\d+\.\d+$")


class SessionMetaTest(unittest.TestCase):
    def test_pin_and_tags_are_cleaned_and_kept(self):
        from lfgcore import ui
        home = tempfile.mkdtemp(prefix="lfg-meta-")
        self.addCleanup(shutil.rmtree, home, True)
        with mock.patch.object(ui.C, "LFG_HOME", home):
            sid = "11111111-2222-3333-4444-555555555555"
            r = ui._sess_meta_set({"id": sid, "pinned": True, "labels": ["auth", " Auth", "<b>", "x" * 40]})
            self.assertEqual(r["labels"], ["auth", "b", "x" * 24])
            self.assertTrue(ui._sess_meta()[sid]["pinned"])
            ui._sess_meta_set({"id": sid, "pinned": False, "labels": []})
            self.assertNotIn(sid, ui._sess_meta())  # nothing left: forgotten
            with self.assertRaises(ui.S.Invalid):
                ui._sess_meta_set({"id": "../etc/passwd", "pinned": True})


class FinderPathTest(unittest.TestCase):
    def test_tools_are_found_with_finders_bare_path(self):
        from lfgcore import common as C
        tool_dir = tempfile.mkdtemp(prefix="lfg-tools-")
        self.addCleanup(shutil.rmtree, tool_dir, True)
        with mock.patch.dict(os.environ, {"PATH": "/usr/bin:/bin"}), mock.patch.object(C, "TOOL_DIRS", (tool_dir,)):
            p = C.fix_path(login_shell=False)
            self.assertEqual(p.split(os.pathsep), ["/usr/bin", "/bin", tool_dir])
            self.assertEqual(C.fix_path(login_shell=False), p)  # idempotent

    def test_login_shell_path_is_added(self):
        from lfgcore import common as C
        with mock.patch.dict(os.environ, {"PATH": "/usr/bin"}), mock.patch.object(C, "TOOL_DIRS", ()), \
                mock.patch.object(C, "_login_shell_path", return_value="/opt/x/bin:/usr/bin"):
            self.assertEqual(C.fix_path(login_shell=True), "/usr/bin:/opt/x/bin")
