"""Install LFG Desktop (the macOS app) from its GitHub release.

The app is a shell around the LFG you already have, so installing it changes nothing in ~/.lfg. It downloads the
latest `desktop-v*` release's DMG, checks it against the release's SHA-256 file, and copies LFG.app into
/Applications (or ~/Applications when /Applications isn't writable). No sudo, nothing outside those folders.
"""
import glob
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from . import common as C

REPO = "varun-singhh/lfg"
APP = "LFG.app"
TAG = re.compile(r"^desktop-v(\d+(?:\.\d+)*)$")
_JOB = {"status": "idle", "step": "", "error": "", "path": ""}
_LOCK = threading.Lock()


class Invalid(ValueError):
    pass


def installed():
    """Where LFG.app is, or ''."""
    for d in ("/Applications", os.path.expanduser("~/Applications")):
        p = os.path.join(d, APP)
        if os.path.isdir(p):
            return p
    return ""


def _installed_version(path):
    plist = os.path.join(path, "Contents", "Info.plist")
    try:
        cp = subprocess.run(["/usr/bin/defaults", "read", plist, "CFBundleShortVersionString"],
                            capture_output=True, text=True, timeout=5)
        return cp.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def _cache():
    return C.lfg_path("state", "desktop-release.json")


def latest(fresh=False):
    """The newest LFG Desktop release: {version, tag, dmg_url, sha_url, size}, or {} when there is none yet.
    Asked of GitHub at most every 6 hours; a failure keeps what was known."""
    hit = C.read_json(_cache(), None)
    if not fresh and isinstance(hit, dict) and time.time() - hit.get("at", 0) < 6 * 3600:
        return hit.get("release") or {}
    rel = {}
    try:
        req = urllib.request.Request("https://api.github.com/repos/%s/releases?per_page=30" % REPO,
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "lfg"})
        with urllib.request.urlopen(req, timeout=10) as r:
            releases = json.load(r)
        for x in releases:
            m = TAG.match(x.get("tag_name") or "")
            if not m or x.get("draft") or x.get("prerelease"):
                continue
            assets = {a["name"]: a for a in x.get("assets") or []}
            dmg = next((a for n, a in assets.items() if n.endswith(".dmg")), None)
            if not dmg:
                continue
            sha = assets.get(dmg["name"] + ".sha256")
            rel = {"version": m.group(1), "tag": x["tag_name"], "dmg_url": dmg["browser_download_url"],
                   "sha_url": sha["browser_download_url"] if sha else "", "size": dmg.get("size") or 0,
                   "name": dmg["name"], "notes_url": x.get("html_url") or ""}
            break
    except Exception:
        return (hit or {}).get("release") or {}
    C.ensure_dir(os.path.dirname(_cache()))
    C.write_json(_cache(), {"at": time.time(), "release": rel})
    return rel


def _vt(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "0")[:3]) + (0, 0, 0)[len(re.findall(r"\d+", v or "0")[:3]):]


def newer(a, b):
    """Is version a newer than b (semantic versions, missing parts count as 0)."""
    return bool(a) and _vt(a) > _vt(b)


def offer(fresh=False):
    """What the dashboard shows: is there an app to install, or one already installed."""
    if sys.platform != "darwin":
        return {"available": False, "why": "LFG Desktop is for macOS"}
    path = installed()
    rel = latest(fresh)
    have = _installed_version(path) if path else ""
    return {"available": bool(rel), "release": rel, "installed": bool(path), "path": path,
            "installed_version": have, "update_available": bool(path) and newer(rel.get("version"), have),
            "job": dict(_JOB)}


def _download(url, dest, step):
    """Only this repo's GitHub release assets, over https (GitHub then redirects to its own download host)."""
    if not str(url).startswith("https://github.com/%s/releases/download/" % REPO):
        raise Invalid("refusing to download from %s" % str(url)[:120])
    _JOB["step"] = step
    req = urllib.request.Request(url, headers={"User-Agent": "lfg"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as fh:
        shutil.copyfileobj(r, fh, 1 << 20)


def _install(rel):
    work = tempfile.mkdtemp(prefix="lfg-desktop-")
    mount = os.path.join(work, "mnt")
    try:
        dmg = os.path.join(work, rel["name"])
        _download(rel["dmg_url"], dmg, "Downloading LFG Desktop %s" % rel["version"])
        if rel.get("sha_url"):
            sha = os.path.join(work, "dmg.sha256")
            _download(rel["sha_url"], sha, "Checking the download")
            want = (C.read_text(sha).split() or [""])[0].lower()
            got = hashlib.sha256(open(dmg, "rb").read()).hexdigest()
            if not want or want != got:
                raise Invalid("the download doesn't match its published checksum; nothing was installed")
        _JOB["step"] = "Installing"
        os.makedirs(mount)
        cp = subprocess.run(["/usr/bin/hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen",
                             "-mountpoint", mount, dmg], capture_output=True, text=True, timeout=120)
        if cp.returncode:
            raise Invalid("couldn't open the disk image: %s" % (cp.stderr or cp.stdout).strip()[-200:])
        try:
            src = next(iter(glob.glob(os.path.join(mount, "*.app"))), "")
            if not src:
                raise Invalid("the disk image has no app in it")
            current = installed()  # an update replaces the app where it already is
            writable = os.access("/Applications", os.W_OK)
            target_dir = os.path.dirname(current) if current else \
                "/Applications" if writable else os.path.expanduser("~/Applications")
            os.makedirs(target_dir, exist_ok=True)
            target = os.path.join(target_dir, APP)
            staging = target + ".installing"
            shutil.rmtree(staging, ignore_errors=True)
            if subprocess.run(["/usr/bin/ditto", src, staging], timeout=300).returncode:
                raise Invalid("couldn't copy the app into %s" % target_dir)
            if os.path.exists(target):
                shutil.rmtree(target)
            os.rename(staging, target)
        finally:
            subprocess.run(["/usr/bin/hdiutil", "detach", "-quiet", mount], timeout=60)
        _JOB.update(status="done", step="Installed", path=target)
        C.audit("desktop-install", {"version": rel["version"], "path": target})
    except Exception as e:
        _JOB.update(status="error", error=str(e)[:300], step="")
    finally:
        shutil.rmtree(work, ignore_errors=True)


def install(confirmed=False, wait=False):
    """Start installing the latest LFG Desktop. Needs `confirmed`: it downloads from GitHub and writes an app."""
    if sys.platform != "darwin":
        raise Invalid("LFG Desktop is for macOS")
    if not confirmed:
        raise Invalid("confirmation required")
    rel = latest(fresh=True)
    if not rel:
        raise Invalid("there is no LFG Desktop release yet")
    with _LOCK:
        if _JOB["status"] == "running":
            return dict(_JOB)
        _JOB.update(status="running", step="Starting", error="", path="")
    t = threading.Thread(target=_install, args=(rel,), daemon=True)
    t.start()
    if wait:
        t.join()
    return dict(_JOB)


def open_app():
    path = installed()
    if not path:
        raise Invalid("LFG Desktop isn't installed")
    subprocess.Popen(["/usr/bin/open", path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)
    return {"ok": True, "opened": path}


BUNDLE_ID = "dev.lfg.desktop"


def relaunch():
    """After an update: quit LFG Desktop the normal way (it stops this engine cleanly) and open the new one. Runs
    detached, in its own session, so it outlives the engine that started it."""
    if sys.platform != "darwin" or not installed():
        raise Invalid("LFG Desktop isn't installed")
    # No AppleScript: "tell application to quit" needs macOS Automation permission and fails silently without it.
    # SIGTERM ends the app; its engine notices its parent is gone and shuts down cleanly on its own.
    # Open the installed copy by its path: by bundle id, Launch Services may pick another LFG.app (a local build).
    app = "'LFG.app/Contents/MacOS/'"
    script = ("sleep 1; /usr/bin/pkill -TERM -f %s; "
              "for i in $(seq 1 50); do /usr/bin/pgrep -f %s >/dev/null || break; sleep 0.2; done; "
              "/usr/bin/pkill -KILL -f %s; sleep 0.5; /usr/bin/open -n %s"
              % (app, app, app, shlex.quote(installed())))
    subprocess.Popen(["/bin/sh", "-c", script], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True, close_fds=True)
    return {"ok": True, "relaunching": True}
