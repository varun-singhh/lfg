"""The dashboard's terminal panel: a real login shell per tab, on a pseudo-terminal, run by `lfg ui` on this computer.

The page draws it with xterm.js. Keystrokes go up as dashboard actions (term_input); output comes back by a request
that waits until there is some (term_poll), from a buffer of the most recent output, so a hidden panel or a reloaded
page picks up where it was. The shell starts in the project's folder with your own environment, like a terminal app,
and only for the dashboard's own page (the same checks as every other dashboard action: 127.0.0.1, its Origin and its
header). Closing a tab, or stopping `lfg ui`, ends its shell. Author: Varun Singh."""
import fcntl
import os
import pty
import signal
import struct
import termios
import threading
import time
import uuid

from . import common as C

KEEP = 512 * 1024        # bytes of recent output kept per terminal, for a page that comes back
MAX_TABS = 8
POLL_WAIT = 20           # seconds a poll waits for output before answering empty
_TERMS, _LOCK = {}, threading.Lock()


class Invalid(ValueError):
    pass


class Term:
    def __init__(self, cwd, cols, rows, repo=""):
        self.id, self.cwd, self.started = uuid.uuid4().hex[:12], cwd, C.now_iso()
        self.repo = repo or ""  # the project it was opened for: each repo tab shows only its own terminals
        self.title = ""  # a name the user gave the tab
        self.shell = os.environ.get("SHELL") or "/bin/zsh"
        self.buf, self.base, self.alive, self.code = bytearray(), 0, True, None
        self.cond = threading.Condition()
        env = dict(os.environ, TERM="xterm-256color", COLORTERM="truecolor", LFG_TERMINAL="1", TERM_PROGRAM="LFG")
        env.pop("CLAUDECODE", None)  # `lfg ui` started from Claude Code: `claude` here is a new session, not nested
        pid, fd = pty.fork()
        if pid == 0:  # the child: the user's shell, in the project folder
            try:
                os.chdir(cwd)
            except OSError:
                os.chdir(C.HOME)
            os.execvpe(self.shell, [self.shell, "-l"], env)
        self.pid, self.fd = pid, fd
        self.resize(cols, rows)
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        while True:
            try:
                data = os.read(self.fd, 65536)
            except OSError:
                data = b""
            if not data:
                break
            with self.cond:
                self.buf += data
                if len(self.buf) > KEEP:
                    cut = len(self.buf) - KEEP
                    del self.buf[:cut]
                    self.base += cut
                self.cond.notify_all()
        try:
            _pid, status = os.waitpid(self.pid, 0)
            self.code = os.waitstatus_to_exitcode(status) if hasattr(os, "waitstatus_to_exitcode") else status >> 8
        except ChildProcessError:
            pass
        try:
            os.close(self.fd)
        except OSError:
            pass
        with self.cond:
            self.alive = False
            self.cond.notify_all()

    def write(self, data):
        if not self.alive:
            raise Invalid("this terminal has ended; open a new one")
        view = memoryview(data)
        while view:
            n = os.write(self.fd, view)
            view = view[n:]

    def resize(self, cols, rows):
        cols, rows = max(2, min(int(cols or 80), 1000)), max(1, min(int(rows or 24), 500))
        try:
            fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        except OSError:
            pass

    def output(self, since, wait):
        """Output after byte `since` (from the start of this terminal), waiting up to `wait` seconds for some."""
        end = time.time() + wait
        with self.cond:
            while self.alive and self.base + len(self.buf) <= since and time.time() < end:
                self.cond.wait(max(0.0, end - time.time()))
            start = max(since, self.base)
            data = bytes(self.buf[start - self.base:])
            return data, start, self.base + len(self.buf)

    def stop(self):
        try:
            os.killpg(os.getpgid(self.pid), signal.SIGHUP)
        except OSError:
            pass

    def view(self):
        return {"id": self.id, "cwd": self.cwd, "repo": self.repo,
                "name": self.title or os.path.basename(self.cwd.rstrip("/")) or "~", "renamed": bool(self.title),
                "shell": os.path.basename(self.shell), "alive": self.alive, "code": self.code, "started": self.started}


def open_term(cwd, cols=80, rows=24, repo=""):
    with _LOCK:
        live = [t for t in _TERMS.values() if t.alive]
        if len(live) >= MAX_TABS:
            raise Invalid("%d terminals are open already; close one first" % MAX_TABS)
        cwd = cwd if cwd and os.path.isdir(cwd) else C.HOME
        t = Term(cwd, cols, rows, repo)
        _TERMS[t.id] = t
    return t.view()


def get(tid):
    t = _TERMS.get(str(tid or ""))
    if not t:
        raise Invalid("that terminal is gone; open a new one")
    return t


def send(tid, text):
    data = str(text or "").encode("utf-8", "surrogatepass")
    if len(data) > 1024 * 1024:
        raise Invalid("that paste is too big")
    get(tid).write(data)
    return {"ok": True}


def poll(tid, since, wait=POLL_WAIT):
    import base64
    t = get(tid)
    try:
        since = max(0, int(since or 0))
    except (TypeError, ValueError):
        since = 0
    data, start, end = t.output(since, min(max(float(wait), 0), POLL_WAIT))
    return {"data": base64.b64encode(data).decode(), "from": start, "next": end, "alive": t.alive, "code": t.code}


def rename(tid, name):
    """Name a terminal tab (empty: back to its folder's name)."""
    t = get(tid)
    t.title = " ".join(str(name or "").split())[:40]
    return t.view()


def close(tid):
    t = get(tid)
    t.stop()
    with _LOCK:
        _TERMS.pop(t.id, None)
    return {"closed": True}


def listing(repo=None):
    """Live terminals only (dead shells stay in the page's own closed state). With `repo`, only that project's."""
    return {"terms": [t.view() for t in _TERMS.values() if t.alive and (repo is None or t.repo == repo)]}


def stop_all():
    for t in list(_TERMS.values()):
        t.stop()
