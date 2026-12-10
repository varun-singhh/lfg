"""`lfg .` -> LFG's Editor. The CLI leaves a small request in ~/.lfg/state; the open LFG page (Desktop or browser)
asks for it every couple of seconds, takes it, switches to that repo and opens the Editor (and the file). A request
older than a minute is ignored, so a stale one never surprises you later.
Author: Varun Singh.
"""
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser

from . import common as C

MAX_AGE = 60


def _path():
    return C.lfg_path("state", "open-request.json")


def write(rid, rel="", page="editor"):
    C.ensure_dir(os.path.dirname(_path()))
    C.write_json(_path(), {"repo": rid, "path": rel or "", "page": page, "ts": time.time()})


def take(now=None):
    """The pending request, removed so only one window acts on it; {} when there is none or it's stale."""
    req = C.read_json(_path(), None)
    if not isinstance(req, dict):
        return {}
    try:
        os.remove(_path())
    except OSError:
        pass
    if (now or time.time()) - float(req.get("ts") or 0) > MAX_AGE:
        return {}
    return {"repo": str(req.get("repo") or ""), "path": str(req.get("path") or ""), "page": "editor"}


def _dashboard_up(port):
    try:
        with urllib.request.urlopen("http://127.0.0.1:%d/" % port, timeout=1) as r:  # noqa: S310 - loopback
            return r.status == 200
    except Exception:  # noqa: BLE001 - not running
        return False


def bring_forward():
    """Show LFG: LFG Desktop when installed, else the running dashboard in the browser. Says which."""
    if sys.platform == "darwin":
        from . import desktop_install as DI
        if DI.installed():
            subprocess.run(["/usr/bin/open", "-b", DI.BUNDLE_ID], check=False)
            return "Desktop"
    port = int(C.config()["ui"]["port"])
    if _dashboard_up(port):
        webbrowser.open("http://127.0.0.1:%d/#editor" % port)
        return "in your browser"
    return "dashboard (starting it)"
