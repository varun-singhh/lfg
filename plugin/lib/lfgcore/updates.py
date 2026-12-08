"""Is a newer LFG out? Asks GitHub for the version number in plugin.json (and, when newer, the CHANGELOG), at most
once per `updates.check_interval_hours` while the dashboard is open, or on `lfg update`. Two plain GETs with a
User-Agent; nothing about the user or their code is sent. `updates.auto_check: false` stops the automatic check.
The result is cached in ~/.lfg/state/updates.json; a failed check keeps the last good answer. LFG never updates
on its own: the user runs `git pull && ./install.sh` in their clone, or clicks Update now in the dashboard, which
runs exactly that (apply()).
Author: Varun Singh.
"""
import datetime
import json
import os
import re
import subprocess
import threading
import urllib.request

from . import common as C

REPO = "varun-singhh/lfg"
PLUGIN_JSON_URL = "https://raw.githubusercontent.com/%s/main/plugin/.claude-plugin/plugin.json" % REPO
CHANGELOG_URL = "https://raw.githubusercontent.com/%s/main/CHANGELOG.md" % REPO
NOTES_MAX = 4000
UPDATE_CMD = "git pull && ./install.sh"
_lock = threading.Lock()


def _path():
    return C.lfg_path("state", "updates.json")


def _fetch(url, timeout=5):
    req = urllib.request.Request(url, headers={"User-Agent": "lfg/%s" % C.VERSION})
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 - fixed https URLs
        return r.read(1_000_000).decode("utf-8", "replace")


def version_tuple(v):
    m = re.match(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?", (v or "").strip())
    return tuple(int(x or 0) for x in m.groups()) if m else (0, 0, 0)


def newer(upstream, current):
    return bool(upstream) and version_tuple(upstream) > version_tuple(current)


def notes_since(changelog, current):
    """The CHANGELOG sections for versions newer than `current` (headings like `## 0.4.0 (date)`)."""
    out, keep = [], False
    for line in (changelog or "").splitlines():
        m = re.match(r"^##\s+\[?v?(\d+\.\d+(?:\.\d+)?)", line)
        if m:
            keep = newer(m.group(1), current)
        elif re.match(r"^##\s", line):
            keep = False  # "## Unreleased" and other non-version headings
        if keep:
            out.append(line)
    text = "\n".join(out).strip()
    return text if len(text) <= NOTES_MAX else text[:NOTES_MAX].rsplit("\n", 1)[0] + "\n…"


def _settings():
    u = C.config().get("updates") or {}
    return bool(u.get("auto_check", True)), float(u.get("check_interval_hours") or 24)


def status():
    """The cached answer, as the dashboard and `lfg update --json` show it."""
    st = C.read_json(_path(), {}) or {}
    auto, _ = _settings()
    cur = C.VERSION
    return {"current": cur, "upstream": st.get("upstream"), "update_available": newer(st.get("upstream"), cur),
            "notes": st.get("notes", "") if newer(st.get("upstream"), cur) else "", "checked_at": st.get("checked_at"),
            "error": st.get("error", ""), "auto_check": auto, "command": UPDATE_CMD}


def due(now=None):
    auto, hours = _settings()
    if not auto:
        return False
    last = (C.read_json(_path(), {}) or {}).get("tried_at")
    if not last:
        return True
    try:
        t = datetime.datetime.fromisoformat(str(last).replace("Z", "+00:00"))
        now = now or datetime.datetime.now(t.tzinfo or datetime.timezone.utc)
        return (now - t).total_seconds() >= hours * 3600
    except (TypeError, ValueError):
        return True


def check(fetch=None):
    """Ask GitHub now. Never raises: on failure the last good answer stays and `error` says why."""
    fetch = fetch or _fetch
    with _lock:
        st = C.read_json(_path(), {}) or {}
        st["tried_at"] = C.now_iso()
        try:
            up = json.loads(fetch(PLUGIN_JSON_URL)).get("version")
            if not isinstance(up, str) or not re.match(r"^v?\d+\.\d+", up):
                raise ValueError("no version in plugin.json")
            st.update(upstream=up, checked_at=st["tried_at"], error="", notes="")
            if newer(up, C.VERSION):
                try:
                    st["notes"] = notes_since(fetch(CHANGELOG_URL), C.VERSION)
                except Exception:  # noqa: BLE001 - notes are optional
                    st["notes"] = ""
        except Exception as e:  # noqa: BLE001 - offline, rate-limited, bad JSON: keep the last good answer
            st["error"] = "%s: %s" % (type(e).__name__, str(e)[:160])
        C.write_json(_path(), st)
    return status()


def status_and_maybe_check():
    """For the dashboard: answer from the cache at once; start a background check when one is due."""
    if due() and not _lock.locked():
        threading.Thread(target=check, daemon=True).start()
    return status()


# ---------------------------------------------------------------- Update now (the user's click runs the command)

_JOB = {"status": "idle", "step": "", "log": [], "error": "", "version": ""}
_JOB_LOCK = threading.Lock()


def _source_file():
    return C.lfg_path("state", "source.json")


def record_source(root):
    """Remember the clone LFG was installed from (setup calls this), so Update now knows where to pull."""
    try:
        C.ensure_dir(os.path.dirname(_source_file()))
        C.write_json(_source_file(), {"root": os.path.realpath(root)})
    except OSError:
        pass


def _is_lfg_clone(root):
    if not root or not os.path.isfile(os.path.join(root, "install.sh")) or \
            not os.path.isfile(os.path.join(root, "plugin", ".claude-plugin", "plugin.json")):
        return False
    cp = C.run(["git", "-C", root, "remote", "get-url", "origin"], timeout=10)
    return cp.returncode == 0 and REPO in (cp.stdout or "")


def source_root():
    """The user's LFG clone: the one setup recorded, else LFG_ROOT when it is a clone, else ~/lfg (the README's
    install path). '' when none is found."""
    rec = (C.read_json(_source_file(), {}) or {}).get("root")
    for root in (rec, C.LFG_ROOT, os.path.join(C.HOME, "lfg")):
        if root and _is_lfg_clone(root):
            return os.path.realpath(root)
    return ""


def job():
    return dict(_JOB, log=list(_JOB["log"][-12:]))


def _run_step(argv, cwd, step):
    _JOB["step"] = step
    proc = subprocess.Popen(argv, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            stdin=subprocess.DEVNULL, env=dict(os.environ, NONINTERACTIVE="1"))
    for line in proc.stdout:
        line = line.rstrip()
        if line:
            _JOB["log"].append(line[:300])
            del _JOB["log"][:-200]
    return proc.wait()


def _apply(root, version):
    try:
        label = "Getting %s from GitHub" % (version or "the update")
        if _run_step(["git", "-C", root, "pull", "--ff-only"], root, label):
            raise RuntimeError("`git pull` didn't finish: your clone has changes it can't fast-forward over. "
                               "Run `git pull` in %s and resolve it, then try again." % root)
        if _run_step([os.path.join(root, "install.sh"), "--yes"], root, "Installing"):
            raise RuntimeError("the installer stopped; see the log below, or run ./install.sh in %s" % root)
        _JOB.update(status="done", step="Installed")
    except Exception as e:  # noqa: BLE001 - reported to the page
        _JOB.update(status="error", error=str(e)[:400], step="")


def apply(confirmed=False):
    """Update now: `git pull --ff-only` in the user's clone, then its `./install.sh --yes`. Runs only on the
    user's click; the running dashboard keeps its old code until it is restarted."""
    if not confirmed:
        raise ValueError("confirmation required")
    root = source_root()
    if not root:
        raise ValueError("couldn't find your LFG clone; run `git pull && ./install.sh` where you cloned LFG")
    with _JOB_LOCK:
        if _JOB["status"] == "running":
            return job()
        _JOB.update(status="running", step="Starting", log=[], error="", version=status().get("upstream") or "")
    threading.Thread(target=_apply, args=(root, _JOB["version"]), daemon=True).start()
    return dict(job(), root=root)
