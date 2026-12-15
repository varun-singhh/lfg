"""Local desktop support for LFG Desktop (Tauri).

Everything here is personal and local: the app discovers the existing ~/.lfg install, keeps its data there,
and never starts a server or shares knowledge. The Tauri shell owns the window/tray; this module owns the
small, testable macOS/system services the desktop UI needs. No command is run through a shell.
"""
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time

from . import common as C

API_VERSION = 1
PREF_DEFAULTS = {
    "tray": True,
    "notifications": True,
    "keep_awake": "off",          # off | active | active_power
    "keep_awake_until": "",       # one-shot Unix timestamp (string), set by the UI
    "memory_monitor": True,
    "memory_auto_pause": True,     # stop starting nonessential jobs at critical pressure; never kills
    "memory_alerts": True,         # a desktop notification when pressure rises to warning/critical
    "close_to_tray": True,
    "global_quick_ask": True,
    "preferred_editor": "auto",   # auto | vscode | cursor
    "iterm_profile": "Default",
    "edition": "lite",             # lite | luxe: which LFG the desktop app opens in
}
_PREF_KEYS = set(PREF_DEFAULTS)
_BOOL_PREFS = {"tray", "notifications", "memory_monitor", "memory_auto_pause", "memory_alerts",
               "close_to_tray", "global_quick_ask"}
_LOCK = threading.RLock()
_CAFFEINATE = None
_ACTIVE_WORK = False
_POWER_CACHE = {"at": 0.0, "ac": True}
_WAKE_TIMER = {"timer": None, "until": 0.0}
_MEMORY = {"last": "normal", "history": [], "alerted": "normal"}


class Invalid(ValueError):
    pass


def open_workspace(repo="", branch="", path=""):
    """Describe a repo workspace the Tauri shell opens as a native tab: one tab per repo, its branch picked inside
    the tab. `branch` is only the tab's starting branch filter. The shell owns windows; this only checks the repo
    (and an optional folder) is one LFG knows. No files are changed."""
    from . import dash
    rid = str(repo or "")
    branch = _one_line(branch, 240)
    path = str(path or "")
    repos = {r["id"]: r for r in dash.repos().get("repos", [])}
    r = repos.get(rid)
    if not r:
        raise Invalid("unknown project")
    root = path or r.get("root") or ""
    if path:
        # Only known LFG roots/worktrees may be opened as a window.
        allowed = {x.get("root") for x in dash.repos().get("repos", [])}
        allowed.update(x.get("path") for x in _worktrees() if x.get("path"))
        if path not in allowed:
            raise Invalid("that folder isn't an LFG project or worktree")
        root = path
    return {"ok": True, "repo": rid, "name": r.get("name") or rid, "branch": branch,
            "root": root, "title": branch or r.get("name") or rid}

def _worktrees(root=None):
    try:
        from . import worktree as W
        if root:
            return W.listing(root)
        from . import dash
        out = []
        for r in dash.repos().get("repos", []):
            if r.get("root"):
                out.extend(W.listing(r["root"]))
        return out
    except Exception:
        return []


def _prefs_path():
    return C.lfg_path("desktop", "preferences.json")


def preferences():
    raw = C.read_json(_prefs_path(), {}) or {}
    if not isinstance(raw, dict):
        raw = {}
    out = dict(PREF_DEFAULTS)
    for k in _PREF_KEYS:
        if k in raw:
            out[k] = raw[k]
    out["keep_awake"] = out["keep_awake"] if out["keep_awake"] in ("off", "active", "active_power") else "off"
    for k in _BOOL_PREFS:
        if not isinstance(out[k], bool):
            out[k] = bool(out[k])
    if out["preferred_editor"] not in ("auto", "vscode", "cursor"):
        out["preferred_editor"] = "auto"
    if out["edition"] not in ("lite", "luxe"):
        out["edition"] = "lite"
    out["iterm_profile"] = _one_line(out["iterm_profile"], 80) or "Default"
    out["keep_awake_until"] = _one_line(out["keep_awake_until"], 40)
    return out


def save_preferences(values):
    if not isinstance(values, dict):
        raise Invalid("preferences must be an object")
    cur = preferences()
    for k, v in values.items():
        if k not in _PREF_KEYS:
            continue
        if k in _BOOL_PREFS:
            cur[k] = bool(v)
        elif k == "keep_awake" and v in ("off", "active", "active_power"):
            cur[k] = v
        elif k == "preferred_editor" and v in ("auto", "vscode", "cursor"):
            cur[k] = v
        elif k == "edition" and v in ("lite", "luxe"):
            cur[k] = v
        elif k == "iterm_profile":
            cur[k] = _one_line(v, 80) or "Default"
        elif k == "keep_awake_until":
            cur[k] = _one_line(v, 40)
    C.write_json(_prefs_path(), cur)
    _sync_power()
    return cur


def _one_line(value, limit=200):
    return re.sub(r"[\x00-\x1f\x7f]+", " ", str(value or "")).strip()[:limit]


def _plugin_version():
    p = os.path.join(C.PLUGIN_DIR, ".claude-plugin", "plugin.json")
    return str((C.read_json(p, {}) or {}).get("version") or C.VERSION)


def luxe_available():
    """Is LFG Luxe part of this LFG? (It ships from 2.0.0; the browser banner only offers it when it exists.)"""
    return os.path.isfile(os.path.join(C.PLUGIN_DIR, "lib", "lfgcore", "ui_assets", "luxe.html"))


def _live_sessions():
    try:
        from . import claudesess as CS
        return [x for x in CS._LIVE.values() if x.state != "ended"]
    except Exception:
        return []


def _active_sessions():
    return [x for x in _live_sessions() if x.state in ("starting", "working", "needs-you")]


def set_active_work(active):
    """The Tauri shell reports whether a background job is active (it owns those jobs, not this module)."""
    global _ACTIVE_WORK
    _ACTIVE_WORK = bool(active)
    return _sync_power()


def discovery():
    """What the desktop shell found. Read-only, and safe to show in the first-run UI."""
    enabled = C.enabled_state()
    repos = []
    try:
        from . import dash
        data = dash.repos()
        if isinstance(data, dict):
            repos = data.get("repos") or []
            if isinstance(repos, dict):
                repos = list(repos.values())
        elif isinstance(data, list):
            repos = data
    except Exception:
        pass
    return {
        "api": API_VERSION,
        "app": "LFG",
        "engine": {"version": _plugin_version(), "path": C.PLUGIN_DIR, "root": C.LFG_ROOT,
                   "home": C.LFG_HOME, "python": sys.version.split()[0]},
        "installed": os.path.isdir(C.PLUGIN_DIR),
        "config": os.path.exists(C.lfg_path("config.json")),
        "enabled_everywhere": bool(enabled.get("everywhere")),
        "enabled_repos": len(enabled.get("repos") or {}),
        "repos": [{"id": r.get("id"), "name": r.get("name"), "root": r.get("root")}
                  for r in repos if isinstance(r, dict)][:100],
        "live_sessions": len(_live_sessions()),
        "active_sessions": len(_active_sessions()),
        "needs_you": len([x for x in _live_sessions() if x.state == "needs-you"]),
        "paths": {"runs": C.lfg_path("runs"), "desktop": C.lfg_path("desktop"),
                  "overrides": C.lfg_path("overrides")},
        "preferences": preferences(),
        "integrations": integration_status(),
        "privacy": {"local_only": True, "telemetry": False, "brain_sync": False,
                    "external_writes": "confirmation-required"},
    }


def health():
    return {"ok": True, "api": API_VERSION, "version": _plugin_version(), "pid": os.getpid(),
            "home": C.LFG_HOME, "live_sessions": len(_live_sessions()), "power": power_state()}


def _memory_status():
    """Cheap tray snapshot: pressure, trend, a one-shot alert, and the recent memory-used series for the menu's
    sparkline. No process scan: that is only for the Memory & Power page."""
    snap = memory_snapshot(limit=0, processes=False)
    total = snap["total"] or 0
    high = total and snap["used"] / total >= HIGH_MEMORY
    top = None
    if high and _MEMORY["alerted"] != "high":  # name the biggest app only when the notification is about to fire
        procs = [p for p in _processes(limit=3) if p["group"] != "lfg"]
        top = procs[0] if procs else None
    with _LOCK:
        alert = _tray_alert_locked(snap["level"], snap["used"], total, top)
    total = snap["total"] or 1
    series = [round(min(1.0, (h.get("used") or max(0, total - h["free"])) / total), 3) for h in snap["history"][-60:]]
    return {"level": snap["level"], "trend": snap["trend"], "alert": alert, "free": snap["free"],
            "used": snap["used"], "total": snap["total"], "series": series}


def _usage_status():
    """Claude Code spend for the tray: today, and the last 14 days as a series. Read from the dashboard's
    background usage cache, so the tray never waits on reading transcripts; empty until it is ready."""
    try:
        from . import dash
        u = dash.in_background("all_usage_30", 120, lambda: dash._all_usage(30), "adding up usage")
    except Exception:
        return {}
    if not u.get("available"):
        return {"pending": True}
    by_day = {d["day"]: d.get("usd") or 0 for d in u.get("days") or []}
    days = [time.strftime("%Y-%m-%d", time.localtime(time.time() - (13 - i) * 86400)) for i in range(14)]
    series = [round(by_day.get(d, 0), 2) for d in days]
    return {"today": round((u.get("spend") or {}).get("today") or 0, 2),
            "week": round((u.get("spend") or {}).get("7d") or 0, 2), "series": series}


def status():
    """Cheap tray/status payload: no repo scans, tool detection, or process listing."""
    prefs = preferences()
    return {"ok": True, "api": API_VERSION, "version": _plugin_version(),
            "luxe": luxe_available(),
            "live_sessions": len(_live_sessions()),
            "active_sessions": len(_active_sessions()),
            "needs_you": len([x for x in _live_sessions() if x.state == "needs-you"]),
            "edition": prefs["edition"],
            "preferences": {"close_to_tray": prefs["close_to_tray"],
                            "notifications": prefs["notifications"],
                            "tray": prefs["tray"],
                            "keep_awake": prefs["keep_awake"],
<<<<<<< HEAD
                            "memory_alerts": prefs["memory_alerts"],
                            "edition": prefs["edition"]},
=======
                            "memory_alerts": prefs["memory_alerts"]},
>>>>>>> origin/main
            "need": _first_need(),
            "memory": _memory_status(),
            "usage": _usage_status(),
            "limits": _limits_status(),
            "power": reconcile()}


def _first_need():
    """The newest thing waiting on you (a question, plan or permission in a session), so a notification can open it."""
    best = None
    for x in _live_sessions():
        if x.state != "needs-you" or not x.pending:
            continue
        p = max(x.pending.values(), key=lambda v: v.get("at") or "")
        if best is None or (p.get("at") or "") > best[0]:
            best = (p.get("at") or "", x, p)
    if not best:
        return None
    _at, x, p = best
    kind = {"question": "has a question", "plan": "has a plan for you to approve"}.get(p.get("kind"), "needs your OK")
    detail = p.get("description") or p.get("tool") or ""
    if p.get("kind") == "question":
        qs = (p.get("input") or {}).get("questions") or []
        detail = str((qs[0] if qs else {}).get("question") or "")
    name = " ".join(str(x.title or "a session").split())[:60]
    headline = {"question": "Claude has a question in “%s”", "plan": "Claude's plan is ready in “%s”"}.get(
        p.get("kind"), "Claude needs your OK in “%s”") % name
    return {"id": x.sid, "repo": x.rid, "title": name, "what": kind, "headline": headline,
            "detail": " ".join(str(detail).split())[:140], "href": "#sessions/" + x.sid}


def _limits_status():
    try:
        from . import claudesess as CS
        return CS.limits()
    except Exception:
        return {"known": False}


def _run(argv, timeout=15):
    try:
        return subprocess.run(argv, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired) as e:
        return subprocess.CompletedProcess(argv, 127, "", str(e))


def _app_exists(name):
    return (os.path.isdir(os.path.join("/Applications", name + ".app"))
            or os.path.isdir(os.path.expanduser("~/Applications/" + name + ".app")))


def _config():
    raw = C.read_json(C.lfg_path("config.json"), {}) or {}
    return raw if isinstance(raw, dict) else {}


def integration_status():
    gh = shutil.which("gh")
    cfg = _config()
    return {
        "git": bool(shutil.which("git")),
        "github": bool(gh),
        "claude": bool(shutil.which("claude")),
        "vscode": bool(shutil.which("code")),
        "cursor": bool(shutil.which("cursor")),
        "iterm": _app_exists("iTerm"),
        "docker": bool(shutil.which("docker")),
        "github_actions": bool(gh),
        "sonarqube": bool(cfg.get("sonarqube")),
        "linear": bool((cfg.get("linear") or {}).get("team")),
        "jira": False,  # configured per repository in the desktop integration phase
        "vercel": bool(shutil.which("vercel")),
        "slack": False,  # manual share targets only; no background workspace ingestion
        "teams": False,
    }


def _known_roots():
    roots = set()
    try:
        from . import dash
        from . import worktree as W
        for r in dash.repos():
            if not isinstance(r, dict) or not r.get("root"):
                continue
            repo_root = os.path.realpath(r["root"])
            roots.add(repo_root)
            try:
                for w in W.listing(repo_root):
                    if w.get("path"):
                        roots.add(os.path.realpath(w["path"]))
            except Exception:
                pass
    except Exception:
        pass
    return roots


def _require_project_root(root):
    root = os.path.realpath(os.path.expanduser(str(root or "")))
    if not os.path.isdir(root):
        raise Invalid("that project folder is gone")
    if not any(root == r or root.startswith(r + os.sep) for r in _known_roots()):
        raise Invalid("that folder isn't one of LFG's projects")
    return root


def open_editor(root, path="", line=1, editor="auto"):
    root = _require_project_root(root)
    target = os.path.realpath(os.path.join(root, path)) if path else root
    if target != root and not target.startswith(root + os.sep):
        raise Invalid("that file is outside the project")
    if path and not os.path.exists(target):
        raise Invalid("that file is gone")
    choices = ["code", "cursor"] if editor == "auto" else ["code" if editor == "vscode" else "cursor"]
    if editor == "auto":
        pref = preferences()["preferred_editor"]
        if pref != "auto":
            choices.insert(0, "code" if pref == "vscode" else "cursor")
    for name in choices:
        exe = shutil.which(name)
        if exe:
            argv = [exe, "--goto", "%s:%d" % (target, max(1, int(line or 1)))] if path else [exe, target]
            subprocess.Popen(argv, cwd=root, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             start_new_session=True)
            return {"opened": name, "path": target}
    raise Invalid("VS Code or Cursor's command-line tool isn't on PATH")


def reveal(path):
    p = os.path.realpath(os.path.expanduser(str(path or "")))
    if not os.path.exists(p):
        raise Invalid("that path is gone")
    if sys.platform != "darwin":
        raise Invalid("Reveal in Finder is macOS only")
    home = os.path.realpath(C.LFG_HOME)
    if not (p == home or p.startswith(home + os.sep)
            or any(p == r or p.startswith(r + os.sep) for r in _known_roots())):
        raise Invalid("that path isn't in LFG's data or a known project")
    subprocess.Popen(["/usr/bin/open", "-R", p], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)
    return {"revealed": p}


def open_iterm(path, profile=""):
    p = _require_project_root(path)
    if sys.platform != "darwin" or not _app_exists("iTerm"):
        raise Invalid("iTerm2 isn't installed")
    profile = _one_line(profile or preferences()["iterm_profile"], 80) or "Default"
    script = '''on run argv
  set p to item 1 of argv
  set profileName to item 2 of argv
  tell application "iTerm"
    activate
    if (count of windows) = 0 then
      create window with profile profileName
    else
      tell current window to create tab with profile profileName
    end if
    tell current session of current window to write text "cd " & quoted form of p
  end tell
end run'''
    cp = _run(["/usr/bin/osascript", "-e", script, p, profile], timeout=20)
    if cp.returncode:
        why = (cp.stderr or cp.stdout or "").strip()
        raise Invalid("iTerm2 didn't open it" + (": " + why[-240:] if why else
                                                ". Allow Automation in System Settings."))
    return {"opened": "iTerm2", "path": p, "profile": profile}


def _sysctl(name):
    cp = _run(["/usr/sbin/sysctl", "-n", name], timeout=5)
    return cp.stdout.strip() if cp.returncode == 0 else ""


def _memory_level():
    try:
        n = int(_sysctl("kern.memorystatus_vm_pressure_level"))
    except ValueError:
        n = 1
    return {1: "normal", 2: "warning", 4: "critical"}.get(n, "normal")


def _vm_stat():
    cp = _run(["/usr/bin/vm_stat"], timeout=5)
    if cp.returncode:
        return {}
    m = re.search(r"page size of (\d+) bytes", cp.stdout)
    page = int(m.group(1)) if m else 4096
    vals = {}
    for line in cp.stdout.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        try:
            vals[k.strip()] = int(v.strip().rstrip(".")) * page
        except ValueError:
            pass
    return vals


def _footprint_reader():
    """macOS's own per-process memory figure (phys_footprint), the number Activity Monitor shows in its Memory
    column. It counts compressed and swapped memory too, which resident size (RSS) leaves out. Readable for the
    user's own processes; others fall back to RSS. None when unavailable (not macOS)."""
    if sys.platform != "darwin":
        return None
    try:
        import ctypes
        lib = ctypes.CDLL("/usr/lib/libproc.dylib", use_errno=True)
        buf = (ctypes.c_uint64 * 12)()  # rusage_info_v0: 16-byte uuid, then 10 uint64 fields

        def read(pid):
            if lib.proc_pid_rusage(int(pid), 0, ctypes.byref(buf)) != 0:
                return None
            return int(buf[2 + 7])  # uuid = 2 words; ri_phys_footprint is the 8th field after it
        return read
    except (OSError, AttributeError):
        return None


_VENV = re.compile(r"/([^/]+)/\.?venv/bin/[^/]+$")
_UVTOOL = re.compile(r"/uv/tools/([^/]+)/bin/[^/]+$")


def _display_name(path):
    """A process's name as a person would recognise it: 'python · ananke-engine' rather than 'python'."""
    base = os.path.basename(path.rstrip("/")) or path[:80]
    if not base.lower().startswith(("python", "node", "ruby", "java")):
        return base[:120]
    m = _VENV.search(path) or _UVTOOL.search(path)
    if m:
        return ("%s · %s" % (base, m.group(1)))[:120]
    if "/.lfg/" in path:
        return ("%s · lfg" % base)[:120]
    return base[:120]


def _lfg_pids(rows):
    """LFG's own processes: this engine and everything it started (Claude sessions, terminals, caffeinate), plus
    other LFG engines and helpers. Command lines are read only to decide this and never leave the function."""
    mine = {os.getpid()}
    kids = {}
    for r in rows:
        kids.setdefault(r["ppid"], []).append(r["pid"])
    stack = [os.getpid()]
    while stack:
        for c in kids.get(stack.pop(), []):
            if c not in mine:
                mine.add(c)
                stack.append(c)
    engines = set()
    cp = _run(["/bin/ps", "-axo", "pid=,command="], timeout=8)
    for line in cp.stdout.splitlines():
        m = re.match(r"\s*(\d+)\s+(.*)$", line)
        if not m:
            continue
        cmd = m.group(2)
        if "/plugin/bin/lfg" in cmd or "/.lfg/" in cmd or "lfgcore" in cmd:
            mine.add(int(m.group(1)))
            if " ui --desktop" in cmd:
                engines.add(int(m.group(1)))
    return mine, engines


def _processes(limit=0):
    """Process list for the Memory view: pid, parent, display name, memory and group. Never args or environment
    in what it returns. Sorted by footprint, the figure Activity Monitor shows."""
    cp = _run(["/bin/ps", "-axo", "pid=,ppid=,rss=,comm="], timeout=8)
    rows = []
    for line in cp.stdout.splitlines():
        m = re.match(r"\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$", line)
        if not m:
            continue
        pid, ppid, rss, path = int(m.group(1)), int(m.group(2)), int(m.group(3)) * 1024, m.group(4)
        rows.append({"pid": pid, "ppid": ppid, "rss": rss, "path": path})
    lfg, engines = _lfg_pids(rows)
    footprint = _footprint_reader()
    out = []
    for r in rows:
        fp = footprint(r["pid"]) if footprint else None
        name = _display_name(r["path"])
        group = "lfg" if r["pid"] in lfg else _process_group(name, r["path"])
        out.append({"pid": r["pid"], "ppid": r["ppid"], "rss": fp if fp is not None else r["rss"],
                    "resident": r["rss"], "name": name, "group": group,
                    "leftover": r["pid"] in engines and r["ppid"] == 1 and r["pid"] != os.getpid()})
    out.sort(key=lambda x: x["rss"], reverse=True)
    if limit:
        return out[:max(1, min(int(limit), 50))]
    return out


def _process_group(name, path=""):
    low, where = name.lower(), path.lower()
    if "claude" in low:
        return "claude"
    if "docker" in low or "com.docker" in low or "vpnkit" in low or "virtualization" in low:
        return "docker"
    if low.startswith("python"):
        return "python"
    if low.startswith("node") or "electron" in low:
        return "node"
    if any(b in where for b in ("google chrome", "safari", "firefox", "arc.app", "webkit", "brave")):
        return "browser"
    if low in ("zsh", "bash", "fish", "tmux", "login", "iterm2", "terminal"):
        return "terminal"
    return "other"


def _group_totals(processes):
    groups = {}
    for p in processes:
        g = groups.setdefault(p["group"], {"rss": 0, "count": 0})
        g["rss"] += p["rss"]
        g["count"] += 1
    return groups


def memory_snapshot(limit=12, processes=True):
    """Memory pressure plus process groups and a short trend. Read-only; process names only, never args/env/files.

    The trend is sampled on each read (the Memory & Power page and tray poll it), so it is honest about what this
    app has observed rather than inventing history."""
    total = int(_sysctl("hw.memsize") or 0)
    vm = _vm_stat()
    swap = _sysctl("vm.swapusage")
    used_swap = 0
    m = re.search(r"used\s*=\s*([\d.]+)([KMGT])", swap)
    if m:
        mult = {"K": 1024, "M": 1024 ** 2, "G": 1024 ** 3, "T": 1024 ** 4}[m.group(2)]
        used_swap = int(float(m.group(1)) * mult)
    free = vm.get("Pages free", 0) + vm.get("Pages speculative", 0)
    compressed = vm.get("Pages occupied by compressor", 0)
    # "Memory used" as Activity Monitor counts it: app memory + wired + compressed.
    used = vm.get("Pages active", 0) + vm.get("Pages wired down", 0) + compressed
    if total:
        used = min(used, total)
    level = _memory_level()
    want_procs = processes
    processes = _processes() if want_procs else []
    now = int(time.time())
    with _LOCK:
        hist = _MEMORY["history"]
        # The tray and the page both read this; one sample per 10 s keeps an hour of history.
        if not hist or now - hist[-1]["t"] >= 10:
            hist.append({"t": now, "level": level, "free": free, "used": used,
                         "compressed": compressed, "swap": used_swap})
        _MEMORY["history"] = hist[-360:]
        history = list(_MEMORY["history"])
        alert = _display_alert(level)
    lfg_procs = [p for p in processes if p["group"] == "lfg"]
    leftover = [p for p in processes if p.get("leftover")]
    return {
        "level": level,
        "trend": _memory_trend(history),
        "history": history,
        "alert": alert,
        "total": total,
        "used": used,
        "free": free,
        "compressed": compressed,
        "swap_used": used_swap,
        "lfg": {"footprint": sum(p["rss"] for p in lfg_procs), "count": len(lfg_procs),
                "leftover": len(leftover), "leftover_footprint": sum(p["rss"] for p in leftover)},
        "pressure": {"normal": 0, "warning": 1, "critical": 2}[level],
        "processes": processes[:max(1, min(int(limit or 12), 50))] if want_procs else [],
        "groups": _group_totals(processes),
        "actions": {"auto_kill": False, "auto_pause_new_jobs": preferences()["memory_auto_pause"],
                    "can_reveal_activity_monitor": sys.platform == "darwin"},
    }


def _display_alert(level):
    """The page's banner. It stays visible while pressure is elevated; the tray has its own one-shot alert."""
    if level == "critical":
        return {"level": level, "title": "Memory pressure is critical",
                "body": "Your Mac is running low on memory. LFG won't kill anything on its own; "
                        "choose what to stop below."}
    if level == "warning":
        return {"level": level, "title": "Memory pressure is elevated",
                "body": "Memory pressure increased. If it keeps rising, your Mac may slow down or apps may quit."}
    return None


HIGH_MEMORY = 0.90   # the desktop notification fires at 90% of RAM in use
REARM_MEMORY = 0.85  # and can fire again once use has dropped below 85%


def _tray_alert_locked(level, used=0, total=0, top=None):
    """The one desktop notification for memory: once when use reaches 90% of RAM (or pressure turns critical),
    then quiet until use falls back under 85% and pressure is normal, so it never nags."""
    frac = (used / total) if total else 0.0
    high = frac >= HIGH_MEMORY or level == "critical"
    if not high:
        if frac < REARM_MEMORY and level != "critical":
            _MEMORY["alerted"] = "normal"
        return None
    if _MEMORY["alerted"] == "high":
        return None
    _MEMORY["alerted"] = "high"
    pct = int(round(frac * 100))
    who = " %s is using the most (%s)." % (top["name"], _gb(top["rss"])) if top else ""
    return {"level": "critical" if level == "critical" or frac >= .95 else "warning",
            "title": "Memory is %d%% full" % pct if total else "Memory pressure is critical",
            "body": "Your Mac is running low on memory.%s Open Memory & Power to choose what to quit; "
                    "LFG never quits anything on its own." % who}


def _gb(n):
    return "%.1f GB" % (n / 1024 ** 3) if n >= 1024 ** 3 else "%d MB" % (n // 1024 ** 2)


def _memory_trend(history):
    """rising | easing | steady, from the last few samples. Pressure increasing is a warning, not a crash claim."""
    if len(history) < 4:
        return "steady"
    recent = history[-4:]
    score = {"normal": 0, "warning": 1, "critical": 2}
    a, b = score.get(recent[0]["level"], 0), score.get(recent[-1]["level"], 0)
    if b > a:
        return "rising"
    if b < a:
        return "easing"
    free_then = recent[0].get("free") or 0
    free_now = recent[-1].get("free") or 0
    if free_then and free_now < free_then * 0.9:
        return "rising"
    if free_then and free_now > free_then * 1.1:
        return "easing"
    return "steady"


def _memory_alert_locked(level, previous=None):
    """Backward-compatible name: a one-shot tray alert."""
    return _tray_alert_locked(level)


def memory_alert():
    """The tray's poll asks for an alert; a page read already consumed it. Kept for backwards compatibility."""
    return None


def memory_action(action, pid=None, confirmed=False):
    """Safe memory actions only. Never kills arbitrary processes.

    - reveal_activity_monitor: opens macOS Activity Monitor for the user.
    - stop_sessions / stop_terminals: LFG-managed work only.
    - stop_process: SIGTERM to one user-owned process the user picked from the top list. It refuses system,
      root, LFG-managed Claude/LFG processes and our own app; never SIGKILL, never automatic."""
    action = str(action or "")
    if action == "reveal_activity_monitor":
        if sys.platform != "darwin":
            raise Invalid("Activity Monitor is macOS only")
        subprocess.Popen(["/usr/bin/open", "-a", "Activity Monitor"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return {"ok": True, "opened": "Activity Monitor"}
    if action == "stop_sessions":
        if not confirmed:
            raise Invalid("confirmation required")
        from . import claudesess as CS
        before = len([x for x in CS._LIVE.values() if x.state != "ended"])
        CS.stop_all()
        return {"ok": True, "stopped": before}
    if action == "stop_terminals":
        if not confirmed:
            raise Invalid("confirmation required")
        from . import term as TM
        before = len(TM.listing().get("terms", []))
        TM.stop_all()
        return {"ok": True, "stopped": before}
    if action == "stop_process":
        if not confirmed:
            raise Invalid("confirmation required")
        return _stop_user_process(pid)
    if action == "stop_leftover_engines":
        if not confirmed:
            raise Invalid("confirmation required")
        stopped = 0
        for p in _processes():
            if p.get("leftover"):
                try:
                    os.kill(p["pid"], signal.SIGINT)  # their own clean shutdown, as Ctrl-C would
                    stopped += 1
                except OSError:
                    pass
        return {"ok": True, "stopped": stopped}
    raise Invalid("unknown memory action")


def _stop_user_process(pid):
    """Terminate one process the user chose, with strict guards. Never used automatically."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        raise Invalid("choose a process") from None
    if pid <= 1:
        raise Invalid("that process can't be stopped")
    if pid == os.getpid():
        raise Invalid("that's LFG itself")
    matches = [p for p in _processes() if p["pid"] == pid]
    if not matches:
        raise Invalid("that process is gone")
    proc = matches[0]
    if proc["group"] == "lfg":
        raise Invalid("that's part of LFG: stop its sessions or terminals instead")
    if sys.platform != "darwin":
        raise Invalid("process actions are macOS only")
    cp = _run(["/bin/ps", "-o", "uid=", "-p", str(pid)], timeout=5)
    try:
        uid = int((cp.stdout or "").strip().split()[0])
    except (ValueError, IndexError):
        raise Invalid("couldn't confirm who owns that process") from None
    if uid != os.getuid():
        raise Invalid("only your own processes can be stopped here")
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError as e:
        raise Invalid("couldn't stop that process: %s" % e) from None
    return {"ok": True, "stopped": 1, "pid": pid, "name": proc["name"]}


def _active_work():
    """Whether LFG has work that should keep the Mac awake. Idle sessions don't count."""
    return bool(_active_sessions() or _ACTIVE_WORK)


def _temporary_until():
    try:
        return float(preferences().get("keep_awake_until") or 0)
    except (TypeError, ValueError):
        return 0.0


def _on_ac_power():
    # pmset is cheap, but power_state() is read often enough to cache it briefly.
    now = time.time()
    if now - _POWER_CACHE["at"] < 10:
        return _POWER_CACHE["ac"]
    cp = _run(["/usr/bin/pmset", "-g", "batt"], timeout=5)
    # Desktops have no battery; only an explicit "Battery Power" means on battery.
    ac = "Battery Power" not in (cp.stdout or "")
    _POWER_CACHE.update(at=now, ac=ac)
    return ac


def _power_mode():
    pref = preferences()
    if pref["keep_awake"] == "off":
        return False
    if pref["keep_awake"] == "active_power":
        return _on_ac_power()
    return True


def _cancel_wake_timer():
    t = _WAKE_TIMER.get("timer")
    _WAKE_TIMER["timer"] = None
    if t is not None:
        try:
            t.cancel()
        except Exception:
            pass


def _schedule_wake_timer(until):
    _cancel_wake_timer()
    delay = max(0.0, until - time.time())
    if delay <= 0:
        return
    t = threading.Timer(delay, _expire_temporary)
    t.daemon = True
    _WAKE_TIMER.update(timer=t, until=until)
    t.start()


def _expire_temporary():
    # Only clear the one-shot that scheduled this timer; a newer one wins.
    if abs(_temporary_until() - float(_WAKE_TIMER.get("until") or 0)) > 0.001:
        return
    _WAKE_TIMER["timer"] = None
    save_preferences({"keep_awake_until": ""})


def _sync_power():
    """Start or release the system-idle assertion. Never keeps the display awake."""
    global _CAFFEINATE
    with _LOCK:
        temporary = _temporary_until() > time.time()
        persistent = _power_mode() and _active_work()
        want = temporary or persistent
        if want and _CAFFEINATE is None:
            try:
                _CAFFEINATE = subprocess.Popen(["/usr/bin/caffeinate", "-i"],
                                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                               start_new_session=True)
            except OSError:
                _CAFFEINATE = None
        elif not want and _CAFFEINATE is not None:
            _stop_caffeinate()
    until = _temporary_until()
    if until > time.time():
        if _WAKE_TIMER.get("timer") is None or abs(float(_WAKE_TIMER.get("until") or 0) - until) > 0.001:
            _schedule_wake_timer(until)
    else:
        _cancel_wake_timer()
    return power_state()


def reconcile():
    """Called by the tray/status poll so Keep Awake follows active work without a timer per session."""
    return _sync_power()


def _stop_caffeinate():
    global _CAFFEINATE
    proc, _CAFFEINATE = _CAFFEINATE, None
    if proc is not None:
        try:
            proc.terminate()
            proc.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            try:
                proc.kill()
            except OSError:
                pass


def power_state():
    until = _temporary_until()
    temporary = until > time.time()
    active_work = _active_work()
    enabled = preferences()["keep_awake"] != "off"
    mode = preferences()["keep_awake"]
    return {"enabled": enabled, "active": _CAFFEINATE is not None,
            "mode": mode, "active_work": active_work,
            "temporary": temporary, "until": until if temporary else 0,
            "reason": "until" if temporary and _CAFFEINATE is not None else
                      "active" if active_work and _power_mode() and _CAFFEINATE is not None else "",
            "keeps_display_awake": False}


def set_keep_awake(mode):
    if mode not in ("off", "active", "active_power"):
        raise Invalid("unknown Keep Awake mode")
    if mode == "off":
        save_preferences({"keep_awake": "off", "keep_awake_until": ""})
    else:
        save_preferences({"keep_awake": mode})
    return _sync_power()


def keep_awake_for(minutes):
    """One-shot 'keep awake until this finishes' action; expires without another call."""
    try:
        minutes = int(minutes)
    except (TypeError, ValueError):
        raise Invalid("minutes must be a number") from None
    if not 1 <= minutes <= 24 * 60:
        raise Invalid("keep-awake time must be between 1 minute and 24 hours")
    until = time.time() + minutes * 60
    save_preferences({"keep_awake_until": str(until)})
    _schedule_wake_timer(until)
    return _sync_power()


def allow_sleep_now():
    """The tray's explicit override: stop any one-shot and turn the persistent mode off."""
    save_preferences({"keep_awake": "off", "keep_awake_until": ""})
    return _sync_power()


def stop_all():
    _cancel_wake_timer()
    _stop_caffeinate()
