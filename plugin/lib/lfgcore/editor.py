"""Editor: read and write the files of the repo the dashboard is showing.

Everything is relative to a repo root and stays inside it: absolute paths, ``..`` escapes and symlinks that
resolve outside the root are rejected before anything is read or written. The tree comes from git (tracked +
untracked, honouring .gitignore) and falls back to a plain walk for folders that are not a git repo. Binary and
very large files are refused; writes keep the file's line endings and mode, and are atomic.

Used by ui.py for the Editor page. Author: Varun Singh.
"""
import fnmatch
import os
import re
import stat
import subprocess
import tempfile

from . import settings as S

Invalid = S.Invalid  # user errors the dashboard shows as-is

SKIP_DIRS = {".git", "node_modules", "__pycache__", ".venv", "dist", "build", "target"}
MAX_FILE = 2 * 1024 * 1024  # 2 MB
MAX_TREE = 20000
MAX_SEARCH = 2000
BIN_SNIFF = 8192


def _root(root):
    if not root:
        raise Invalid("the project's folder is not available")
    root = os.path.realpath(root)
    if not os.path.isdir(root):
        raise Invalid("the project's folder is not available")
    return root


def resolve(root, path):
    """Absolute path for a repo-relative path, or Invalid. The path may not exist yet (a new file)."""
    root = _root(root)
    if not isinstance(path, str) or not path:
        raise Invalid("pick a file first")
    if "\x00" in path:
        raise Invalid("that file name is not valid")
    p = path.replace("\\", "/")
    if os.path.isabs(path) or p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        raise Invalid("use a path inside the project, not an absolute path")
    target = os.path.realpath(os.path.join(root, p))
    try:
        inside = os.path.commonpath([root, target]) == root
    except ValueError:
        inside = False
    if not inside:
        raise Invalid("that path is outside the project")
    return target


def _rel(root, path):
    return os.path.relpath(path, _root(root)).replace(os.sep, "/")


def _skipped(rel):
    return any(part in SKIP_DIRS for part in rel.split("/"))


def _safe_file(root, rel):
    """True when rel is a file that resolves inside root (symlinks out are not files we will touch)."""
    try:
        full = resolve(root, rel)
    except Invalid:
        return False
    return os.path.isfile(full)


def tree(root):
    """Every file in the repo, relative paths. Git's own list when possible (it honours .gitignore)."""
    root = _root(root)
    files = None
    if os.path.exists(os.path.join(root, ".git")):  # only a repo root, not a folder that happens to sit inside one
        try:
            p = subprocess.run(["git", "-C", root, "ls-files", "-z", "-co", "--exclude-standard"],
                               stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
            if p.returncode == 0:
                files = [x for x in p.stdout.decode("utf-8", "surrogateescape").split("\0") if x]
        except (OSError, subprocess.SubprocessError):
            files = None
    if files is None:
        files = []
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = sorted(d for d in dirnames
                                 if d not in SKIP_DIRS and not os.path.islink(os.path.join(dirpath, d)))
            for name in sorted(filenames):
                rel = os.path.relpath(os.path.join(dirpath, name), root).replace(os.sep, "/")
                files.append(rel)
    out, seen = [], set()
    truncated = False
    for rel in sorted(files, key=lambda x: x.replace("\\", "/")):
        rel = rel.replace("\\", "/")
        if rel in seen:
            continue
        seen.add(rel)
        if rel.startswith("../") or rel == ".." or _skipped(rel):
            continue
        if not _safe_file(root, rel):
            continue
        if len(out) >= MAX_TREE:
            truncated = True
            break
        out.append(rel)
    return {"files": out, "truncated": truncated, "root": os.path.basename(root)}


def _detect_eol(data):
    return "CRLF" if b"\r\n" in data else "LF"


def _decode(data):
    try:
        return data.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        return data.decode("latin-1"), "latin-1"


def read(root, path):
    """Text of one file. Newlines are normalized to LF; ``eol`` says what the file uses on disk."""
    full = resolve(root, path)
    if not os.path.exists(full):
        raise Invalid("that file does not exist")
    if not os.path.isfile(full):
        raise Invalid("that is not a file")
    size = os.path.getsize(full)
    if size > MAX_FILE:
        raise Invalid("that file is too large to edit here (over 2 MB)")
    with open(full, "rb") as fh:
        data = fh.read()
    if b"\x00" in data[:BIN_SNIFF]:
        raise Invalid("that looks like a binary file, not text")
    text, encoding = _decode(data)
    eol = _detect_eol(data)
    if eol == "CRLF":
        text = text.replace("\r\n", "\n")
    text = text.replace("\r", "\n")
    st = os.stat(full)
    return {"path": _rel(root, full), "text": text, "mtime": st.st_mtime, "size": st.st_size,
            "eol": eol, "encoding": encoding}


def _write_bytes(full, data, mode):
    parent = os.path.dirname(full)
    fd, tmp = tempfile.mkstemp(prefix=".lfg-edit-", dir=parent)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        if mode is not None:
            os.chmod(tmp, stat.S_IMODE(mode))
        os.replace(tmp, full)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def write(root, path, text, mtime=None, force=False, create=False, eol=None, encoding="utf-8"):
    """Save a file. Existing files need their expected ``mtime`` unless ``force``; new files need ``create``.
    Never inside .git: its hooks and config run code, so the Editor can't write there."""
    root = _root(root)
    full = resolve(root, path)
    if ".git" in _rel(root, full).split("/"):
        raise Invalid("LFG doesn't edit files inside .git")
    if not isinstance(text, str):
        raise Invalid("the file contents must be text")
    exists = os.path.exists(full)
    if exists and not os.path.isfile(full):
        raise Invalid("that is not a file")
    if exists and create and mtime is None:
        raise Invalid("that file already exists")
    if not exists:
        if not create:
            raise Invalid("that file does not exist")
        parent = os.path.dirname(full)
        if os.path.commonpath([root, os.path.realpath(parent)]) != root:
            raise Invalid("that path is outside the project")
        os.makedirs(parent, exist_ok=True)
        full = resolve(root, path)
    else:
        if mtime is not None and not force:
            try:
                changed = abs(os.path.getmtime(full) - float(mtime)) > 1e-6
            except (TypeError, ValueError):
                changed = True
            if changed:
                raise Invalid("this file changed on disk since you opened it")
        mode = os.stat(full).st_mode
        with open(full, "rb") as fh:
            head = fh.read(BIN_SNIFF * 256)
        eol = _detect_eol(head) if eol is None else eol
    if eol is None:
        eol = "LF"
    body = text.replace("\r\n", "\n").replace("\r", "\n")
    if str(eol).upper() == "CRLF":
        body = body.replace("\n", "\r\n")
    try:
        data = body.encode(encoding or "utf-8")
    except (LookupError, UnicodeEncodeError):
        data = body.encode("utf-8")
        encoding = "utf-8"
    mode = os.stat(full).st_mode if exists else None
    _write_bytes(full, data, mode)
    st = os.stat(full)
    return {"path": _rel(root, full), "mtime": st.st_mtime, "size": st.st_size, "eol": eol,
            "encoding": encoding, "saved": True}


def _patterns(value):
    return [p.strip() for p in str(value or "").split(",") if p.strip()]


def _path_selected(rel, include, exclude):
    base = rel.rsplit("/", 1)[-1]

    def hit(pats):
        return any(fnmatch.fnmatch(rel, p) or fnmatch.fnmatch(base, p) or
                   (p.endswith("/") and rel.startswith(p)) for p in pats)

    inc, exc = _patterns(include), _patterns(exclude)
    if inc and not hit(inc):
        return False
    if exc and hit(exc):
        return False
    return True


def _compile(query, regex=False, case=False, word=False):
    if query == "":
        return None
    body = query if regex else re.escape(query)
    if word:
        body = r"\b(?:%s)\b" % body
    try:
        return re.compile(body, 0 if case else re.IGNORECASE)
    except re.error as e:
        raise Invalid("invalid regular expression: %s" % e) from None


def _read_for_search(root, rel):
    try:
        full = resolve(root, rel)
        if not os.path.isfile(full) or os.path.getsize(full) > MAX_FILE:
            return None
        with open(full, "rb") as fh:
            data = fh.read()
    except (Invalid, OSError):
        return None
    if b"\x00" in data[:BIN_SNIFF]:
        return None
    text, _enc = _decode(data)
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _line_starts(text):
    starts = [0]
    for i, ch in enumerate(text):
        if ch == "\n":
            starts.append(i + 1)
    return starts


def _line_col(starts, pos):
    lo, hi = 0, len(starts) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if starts[mid] <= pos:
            lo = mid
        else:
            hi = mid - 1
    return lo + 1, pos - starts[lo] + 1


def search(root, query, regex=False, case=False, word=False, include="", exclude="", limit=MAX_SEARCH):
    """Find matches across the repo's files. One entry per match; columns and lines are 1-based."""
    root = _root(root)
    limit = max(1, min(int(limit or MAX_SEARCH), MAX_SEARCH))
    pat = _compile(query, regex, case, word)
    if pat is None:
        return {"matches": [], "truncated": False, "total": 0}
    out = []
    truncated = False
    for rel in tree(root)["files"]:
        if not _path_selected(rel, include, exclude):
            continue
        text = _read_for_search(root, rel)
        if text is None:
            continue
        starts = _line_starts(text)
        for m in pat.finditer(text):
            if m.start() == m.end():
                continue
            if len(out) >= limit:
                truncated = True
                break
            line, col = _line_col(starts, m.start())
            line_start = starts[line - 1]
            line_end = text.find("\n", m.start())
            if line_end < 0:
                line_end = len(text)
            raw = text[line_start:line_end]
            stripped = raw.strip()
            offset = len(raw) - len(raw.lstrip())
            pos = max(0, min(m.start() - line_start - offset, len(stripped)))
            out.append({"path": rel, "line": line, "col": col, "text": stripped, "len": m.end() - m.start(),
                        "pos": pos})
        if truncated:
            break
    return {"matches": out, "truncated": truncated, "total": len(out)}


def _replacement(repl, regex):
    """Python's re replacement: $1 and ${1} are accepted alongside the usual \\1."""
    if not regex:
        return lambda m: repl
    out, i = [], 0
    while i < len(repl):
        if repl[i] == "$":
            m = re.match(r"\$(?:(\d+)|\{(\d+)\}|(\$)|(&))", repl[i:])
            if m:
                if m.group(3):
                    out.append("$")
                elif m.group(4):
                    out.append(r"\g<0>")
                else:
                    out.append(r"\g<%s>" % (m.group(1) or m.group(2)))
                i += m.end()
                continue
        out.append(repl[i])
        i += 1
    return "".join(out)


def replace_all(root, query, replacement, regex=False, case=False, word=False, include="", exclude="", paths=None):
    """Replace in the listed files only. Returns the number of replacements per changed file."""
    root = _root(root)
    pat = _compile(query, regex, case, word)
    if pat is None or not paths:
        return {"counts": {}, "total": 0, "files": 0}
    repl = replacement if isinstance(replacement, str) else str(replacement or "")
    sub = _replacement(repl, regex)
    try:
        pat.sub(sub, "")  # validate group references before touching any file
    except re.error as e:
        raise Invalid("invalid replacement: %s" % e) from None
    counts = {}
    for rel in paths:
        try:
            rel = str(rel).replace("\\", "/")
            if not _path_selected(rel, include, exclude) or not _safe_file(root, rel):
                continue
            text = _read_for_search(root, rel)
            if text is None:
                continue
            new_text, count = pat.subn(sub, text)
        except (Invalid, OSError, re.error) as e:
            if isinstance(e, re.error):
                raise Invalid("invalid replacement: %s" % e) from None
            continue
        if count:
            enc = "utf-8"
            try:
                with open(resolve(root, rel), "rb") as fh:
                    raw = fh.read()
                _t, enc = _decode(raw)
            except OSError:
                pass
            write(root, rel, new_text, force=True, create=False, encoding=enc)
            counts[rel] = count
    return {"counts": counts, "total": sum(counts.values()), "files": len(counts)}
