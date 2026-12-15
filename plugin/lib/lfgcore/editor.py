"""Editor: read and write the files of the repo the dashboard is showing.

Everything is relative to a repo root and stays inside it: absolute paths, ``..`` escapes and symlinks that
resolve outside the root are rejected before anything is read or written. The tree comes from git (tracked +
untracked, honouring .gitignore) and falls back to a plain walk for folders that are not a git repo. Binary and
very large files are refused; writes keep the file's line endings and mode, and are atomic.

Used by ui.py for the Editor page. Author: Varun Singh.
"""
import fnmatch
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import time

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


# ---------------------------------------------------------------- problems (diagnostics)
LANG_EXTS = {
    "py": {"py", "pyw"}, "json": {"json", "jsonc"}, "js": {"js", "mjs", "cjs", "jsx"},
    "ts": {"ts", "tsx", "mts", "cts"}, "sh": {"sh", "bash", "zsh", "ksh"},
    "yaml": {"yaml", "yml"}, "toml": {"toml"},
}
PRETTIER_EXTS = {"js", "jsx", "ts", "tsx", "css", "scss", "json", "md", "markdown", "html", "htm",
                 "yaml", "yml", "vue", "mjs", "cjs"}
MAX_PROBLEMS = 300
CHECK_TIMEOUT = 5


def lang_for(path):
    base = path.rsplit("/", 1)[-1]
    ext = base.rsplit(".", 1)[-1].lower() if "." in base else ""
    for lang, exts in LANG_EXTS.items():
        if ext in exts:
            return lang
    if base.lower() in ("dockerfile", "makefile", "jenkinsfile", ".bashrc", ".zshrc", ".profile"):
        return "sh"
    return "text"


def _problem(line, col, end_col, severity, message, source):
    return {"line": max(1, int(line or 1)), "col": max(1, int(col or 1)),
            "endCol": max(1, int(end_col or (col or 1) + 1)),
            "severity": "error" if severity == "error" else "warning",
            "message": str(message or "").strip()[:500], "source": source}


def _run(args, root, data=None, timeout=CHECK_TIMEOUT):
    return subprocess.run(args, cwd=root, input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          timeout=timeout)


def _ruff_json(root, text):
    ruff = shutil.which("ruff")
    if not ruff:
        return []
    try:
        p = _run([ruff, "check", "--no-cache", "--output-format", "json", "-"], root, text.encode("utf-8"))
        data = json.loads(p.stdout.decode("utf-8", "replace") or "[]")
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    out = []
    for item in data if isinstance(data, list) else []:
        loc = item.get("location") or {}
        end = item.get("end_location") or {}
        code = str(item.get("code") or "")
        sev = "error" if code[:1] in ("E", "F") else "warning"
        msg = item.get("message") or code or "problem"
        if code:
            msg = "%s: %s" % (code, msg)
        out.append(_problem(loc.get("row"), loc.get("column"), end.get("column") or (loc.get("column") or 1) + 1,
                            sev, msg, "ruff"))
    return out


def _json_problems(text):
    try:
        json.loads(text)
        return []
    except ValueError as e:
        line = getattr(e, "lineno", 1)
        col = getattr(e, "colno", 1)
        return [_problem(line, col, col + 1, "error", getattr(e, "msg", None) or str(e), "json")]


def _node_problems(root, rel, text):
    node = shutil.which("node")
    if not node:
        return []
    ext = "." + rel.rsplit(".", 1)[-1].lower() if "." in rel.rsplit("/", 1)[-1] else ".js"
    if ext not in (".js", ".mjs", ".cjs"):
        ext = ".js"
    fd, tmp = tempfile.mkstemp(prefix="lfg-check-", suffix=ext)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(text.encode("utf-8"))
        p = _run([node, "--check", tmp], root)
        if p.returncode == 0:
            return []
        err = p.stderr.decode("utf-8", "replace")
        lines = err.splitlines()
        line, col, msg = 1, 1, ""
        m = re.search(r":(\d+)\s*$", lines[0]) if lines else None
        if m:
            line = int(m.group(1))
        for ln in lines:
            if ln.strip() == "^":
                col = ln.index("^") + 1
                break
        for ln in lines:
            if re.match(r"^(?:[A-Za-z]*Error|SyntaxError)", ln.strip()):
                msg = ln.strip()
                break
        if not msg:
            msg = next((ln.strip() for ln in lines if ln.strip()), "syntax error")
        return [_problem(line, col, col + 1, "error", msg, "node")]
    except (OSError, subprocess.SubprocessError):
        return []
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass


def _eslint_problems(root, rel, text):
    eslint = os.path.join(root, "node_modules", ".bin", "eslint")
    if not os.path.isfile(eslint) or not os.access(eslint, os.X_OK):
        return []
    try:
        p = _run([eslint, "--stdin", "--stdin-filename", rel, "-f", "json"], root, text.encode("utf-8"))
        data = json.loads(p.stdout.decode("utf-8", "replace") or "[]")
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    out = []
    for f in data if isinstance(data, list) else []:
        for m in f.get("messages") or []:
            sev = "error" if m.get("fatal") or m.get("severity") == 2 else "warning"
            rule = m.get("ruleId")
            msg = m.get("message") or "problem"
            if rule:
                msg = "%s (%s)" % (msg, rule)
            out.append(_problem(m.get("line"), m.get("column"),
                                m.get("endColumn") or (m.get("column") or 1) + 1, sev, msg, "eslint"))
    return out


def _shell_problems(root, text):
    shellcheck = shutil.which("shellcheck")
    if not shellcheck:
        return []
    try:
        p = _run([shellcheck, "-f", "json", "-"], root, text.encode("utf-8"))
        data = json.loads(p.stdout.decode("utf-8", "replace") or "[]")
    except (OSError, subprocess.SubprocessError, ValueError):
        return []
    out = []
    for c in data if isinstance(data, list) else []:
        sev = "error" if c.get("level") == "error" else "warning"
        msg = c.get("message") or "problem"
        if c.get("code"):
            msg = "SC%s: %s" % (c["code"], msg)
        out.append(_problem(c.get("line"), c.get("column"), c.get("endColumn") or (c.get("column") or 1) + 1,
                            sev, msg, "shellcheck"))
    return out


def _toml_problems(text):
    try:
        import tomllib
    except ImportError:
        return []
    try:
        tomllib.loads(text)
        return []
    except Exception as e:  # tomllib.TOMLDecodeError
        msg = str(e)
        m = re.search(r"line (\d+), column (\d+)", msg)
        line, col = (int(m.group(1)), int(m.group(2))) if m else (1, 1)
        return [_problem(line, col, col + 1, "error", msg, "toml")]


def _yaml_problems(text):
    """PyYAML when it happens to be installed; otherwise the editor says nothing."""
    try:
        import yaml  # not a dependency: LFG only uses it if the machine has it
    except ImportError:
        return []
    try:
        yaml.safe_load(text)
        return []
    except Exception as e:
        mark = getattr(e, "problem_mark", None)
        line, col = (mark.line + 1, mark.column + 1) if mark else (1, 1)
        msg = getattr(e, "problem", None) or str(e)
        return [_problem(line, col, col + 1, "error", msg, "yaml")]


def _in_repo(root, path):
    full = resolve(root, path)
    rel = _rel(root, full)
    if rel in (".", "") or rel.startswith("../"):
        raise Invalid("use a path inside the project, not the project itself")
    if ".git" in rel.split("/"):
        raise Invalid("LFG doesn't edit files inside .git")
    return full, rel


def check(root, path, text):
    """Problems in an unsaved buffer. Nothing is written; every tool has a short timeout."""
    root = _root(root)
    _full, rel = _in_repo(root, path)
    if not isinstance(text, str):
        raise Invalid("the file contents must be text")
    lang = lang_for(rel)
    out = []
    if lang == "py":
        try:
            compile(text, rel, "exec")
        except SyntaxError as e:
            col = e.offset or 1
            end = getattr(e, "end_offset", None) or col + 1
            out.append(_problem(e.lineno or 1, col, end, "error", e.msg or str(e), "python"))
        except (ValueError, TypeError) as e:
            out.append(_problem(1, 1, 2, "error", str(e), "python"))
        out.extend(_ruff_json(root, text))
    elif lang == "json":
        out.extend(_json_problems(text))
    elif lang == "js":
        out.extend(_node_problems(root, rel, text))
    elif lang == "ts":
        out.extend(_eslint_problems(root, rel, text))
    elif lang == "sh":
        out.extend(_shell_problems(root, text))
    elif lang == "toml":
        out.extend(_toml_problems(text))
    elif lang == "yaml":
        out.extend(_yaml_problems(text))
    seen, unique = set(), []
    for p in out:
        key = (p["line"], p["col"], p["message"])
        if key in seen:
            continue
        seen.add(key)
        unique.append(p)
    return {"problems": unique[:MAX_PROBLEMS]}

# ---------------------------------------------------------------- git: status, changes, markers
def _git(root, *args, timeout=30, data=None):
    return subprocess.run(["git", *args], cwd=root, input=data, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, timeout=timeout)


def is_repo(root):
    return os.path.exists(os.path.join(_root(root), ".git"))


def _status_code(xy):
    if xy == "??":
        return "U"
    if "D" in xy:
        return "D"
    if "A" in xy:
        return "A"
    return "M"  # modified, renamed, copied, type change


def status_map(root):
    """{path: M|A|U|D} from git status --porcelain=v1 -z. Empty outside a repo."""
    root = _root(root)
    if not is_repo(root):
        return {}
    try:
        p = _git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all", timeout=20)
    except (OSError, subprocess.SubprocessError):
        return {}
    if p.returncode:
        return {}
    parts = p.stdout.decode("utf-8", "surrogateescape").split("\0")
    out = {}
    i = 0
    while i < len(parts):
        entry = parts[i]
        i += 1
        if len(entry) < 4:
            continue
        xy, path = entry[:2], entry[3:]
        if "R" in xy or "C" in xy:
            i += 1  # the original path follows in its own NUL-separated field
        if not path or path.startswith("../") or ".git" in path.split("/"):
            continue
        out[path] = _status_code(xy)
        if len(out) >= 5000:
            break
    return out


def ignored_files(root, limit=400):
    """What .gitignore hides: files, and ignored folders collapsed to one entry (node_modules/)."""
    root = _root(root)
    if not is_repo(root):
        return []
    try:
        p = _git(root, "ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z", timeout=20)
    except (OSError, subprocess.SubprocessError):
        return []
    if p.returncode:
        return []
    out = []
    for rel in p.stdout.decode("utf-8", "surrogateescape").split("\0"):
        rel = rel.strip()
        if not rel or rel.startswith("../"):
            continue
        parts = rel.rstrip("/").split("/")
        if ".git" in parts:
            continue
        out.append(rel)
        if len(out) >= limit:
            break
    return sorted(out, key=str.lower)


def head_text(root, rel):
    """The file as committed at HEAD, or None when it isn't there (untracked/new)."""
    root = _root(root)
    if not is_repo(root):
        return None
    try:
        p = _git(root, "show", "HEAD:" + rel, timeout=15)
    except (OSError, subprocess.SubprocessError):
        return None
    if p.returncode:
        return None
    data = p.stdout
    if b"\x00" in data[:BIN_SNIFF]:
        return None
    text, _enc = _decode(data)
    return text.replace("\r\n", "\n").replace("\r", "\n")


def blame(root, path):
    """Who last changed each line of the saved file, from `git blame`: [{line, sha, author, time, summary}], one per
    line. Lines not committed yet have no sha."""
    full, rel = _in_repo(root, path)
    if not is_repo(root):
        raise Invalid("this project isn't a git repository")
    try:
        p = _git(root, "blame", "--porcelain", "-w", "--", rel, timeout=30)
    except (OSError, subprocess.SubprocessError):
        raise Invalid("git blame didn't finish") from None
    if p.returncode:
        err = p.stderr.decode("utf-8", "replace").strip()
        raise Invalid("this file isn't in git yet" if "no such path" in err or "not tracked" in err
                      else "git blame failed: %s" % err[-200:])
    commits, out, cur = {}, [], None
    for raw in p.stdout.decode("utf-8", "replace").split("\n"):
        m = re.match(r"^([0-9a-f]{40}) \d+ (\d+)", raw)
        if m:
            cur = commits.setdefault(m.group(1), {"sha": m.group(1)})
            line = int(m.group(2))
            continue
        if cur is None:
            continue
        if raw.startswith("\t"):
            sha = cur["sha"]
            committed = sha.strip("0") != ""
            out.append({"line": line, "sha": sha[:8] if committed else "",
                        "author": cur.get("author", "") if committed else "You",
                        "time": cur.get("time", 0) if committed else 0,
                        "summary": cur.get("summary", "") if committed else "Not committed yet"})
        elif raw.startswith("author "):
            cur["author"] = raw[7:]
        elif raw.startswith("author-time "):
            cur["time"] = int(raw[12:] or 0)
        elif raw.startswith("summary "):
            cur["summary"] = raw[8:]
    return {"path": rel, "lines": out}


def git_file(root, path):
    """HEAD text plus the saved file's changed line ranges, for the gutter's live diff."""
    full, rel = _in_repo(root, path)
    head = head_text(root, rel)
    ranges = []
    if is_repo(root):
        try:
            p = _git(root, "diff", "--no-color", "-U0", "HEAD", "--", rel, timeout=15)
            out = p.stdout.decode("utf-8", "replace") if p.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            out = ""
        for line in out.splitlines():
            m = re.match(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", line)
            if not m:
                continue
            old_n = int(m.group(2) or 1)
            new_start, new_n = int(m.group(3)), int(m.group(4) or 1)
            if old_n == 0:
                ranges.append({"type": "added", "start": new_start, "end": new_start + new_n - 1})
            elif new_n == 0:
                ranges.append({"type": "deleted", "start": max(1, new_start), "end": max(1, new_start)})
            else:
                ranges.append({"type": "modified", "start": new_start, "end": new_start + new_n - 1})
    return {"path": rel, "head": head if head is not None else "", "tracked": head is not None,
            "exists": os.path.isfile(full), "ranges": ranges}


_SHORTSTAT = re.compile(r"(\d+) files? changed")
_INSERT = re.compile(r"(\d+) insertions?\(\+\)")
_DELETE = re.compile(r"(\d+) deletions?\(-\)")
_PR_CACHE = {}
PR_TTL = 60


def _shortstat(root):
    out = {"files": 0, "adds": 0, "dels": 0}
    if not is_repo(root):
        return out
    try:
        p = _git(root, "diff", "--shortstat", "HEAD", timeout=15)
        text = p.stdout.decode("utf-8", "replace") if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return out
    m = _SHORTSTAT.search(text)
    out["files"] = int(m.group(1)) if m else 0
    m = _INSERT.search(text)
    out["adds"] = int(m.group(1)) if m else 0
    m = _DELETE.search(text)
    out["dels"] = int(m.group(1)) if m else 0
    return out


def _branch(root):
    if not is_repo(root):
        return ""
    try:
        p = _git(root, "rev-parse", "--abbrev-ref", "HEAD", timeout=10)
        name = p.stdout.decode("utf-8", "replace").strip() if p.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        name = ""
    return "" if name == "HEAD" else name


def pr_for(root, branch):
    """The branch's PR on GitHub, when gh is installed and can see one. Cached 60 seconds."""
    if not branch or not shutil.which("gh") or not is_repo(root):
        return None
    key = (os.path.realpath(root), branch)
    hit = _PR_CACHE.get(key)
    now = time.time()
    if hit and now - hit[0] < PR_TTL:
        return hit[1]
    pr = None
    try:
        remote = _git(root, "remote", "get-url", "origin", timeout=10)
        url = remote.stdout.decode("utf-8", "replace").strip() if remote.returncode == 0 else ""
        if "github.com" in url:
            p = subprocess.run([shutil.which("gh"), "pr", "view", "--json", "number,title,url,state"],
                               cwd=root, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=12)
            if p.returncode == 0:
                data = json.loads(p.stdout.decode("utf-8", "replace") or "{}")
                if data.get("number"):
                    pr = {"number": data.get("number"), "title": data.get("title") or "",
                          "url": data.get("url") or "", "state": data.get("state") or ""}
    except (OSError, subprocess.SubprocessError, ValueError):
        pr = None
    _PR_CACHE[key] = (now, pr)
    return pr


def status(root):
    """The top bar and Explorer: branch, per-file badges, ignored files, totals, linked PR."""
    root = _root(root)
    files = status_map(root)
    short = _shortstat(root)
    untracked = sum(1 for code in files.values() if code == "U")
    branch = _branch(root)
    return {
        "branch": branch,
        "files": files,
        "ignored": ignored_files(root),
        "counts": {"files": short["files"] + untracked, "adds": short["adds"], "dels": short["dels"],
                   "untracked": untracked},
        "pr": pr_for(root, branch),
        "root": root,
    }


# ---------------------------------------------------------------- creating, renaming, deleting
def mkdir(root, path):
    full, rel = _in_repo(root, path)
    if os.path.lexists(full):
        raise Invalid("that already exists")
    parent = os.path.dirname(full)
    if os.path.commonpath([_root(root), os.path.realpath(parent)]) != _root(root):
        raise Invalid("that path is outside the project")
    os.makedirs(full, exist_ok=False)
    return {"path": rel, "created": True}


def rename(root, path, new_path):
    full, rel = _in_repo(root, path)
    target, new_rel = _in_repo(root, new_path)
    if not os.path.lexists(full):
        raise Invalid("that file does not exist")
    if os.path.lexists(target):
        raise Invalid("a file with that name already exists")
    parent = os.path.dirname(target)
    if os.path.commonpath([_root(root), os.path.realpath(parent)]) != _root(root):
        raise Invalid("that path is outside the project")
    os.makedirs(parent, exist_ok=True)
    os.rename(full, target)
    return {"path": rel, "newPath": new_rel, "renamed": True}


def delete(root, path):
    full, rel = _in_repo(root, path)
    # a symlink is removed itself, never the folder or file it points to
    link = os.path.join(_root(root), str(path).replace("\\", "/").strip("/"))
    inside = os.path.commonpath([_root(root), os.path.realpath(os.path.dirname(link))]) == _root(root)
    if os.path.islink(link) and inside:
        os.unlink(link)
        return {"path": rel, "deleted": True}
    if not os.path.lexists(full):
        raise Invalid("that file does not exist")
    if os.path.isdir(full) and not os.path.islink(full):
        shutil.rmtree(full)
    else:
        os.unlink(full)
    return {"path": rel, "deleted": True}


# ---------------------------------------------------------------- revert
def _lines_for_patch(text):
    if text == "":
        return [], False
    final = text.endswith("\n")
    lines = text.split("\n")
    if final:
        lines.pop()
    return lines, final


def revert(root, path, hunk=None):
    """Restore one file to HEAD, or undo one hunk. An untracked file is deleted."""
    root = _root(root)
    full, rel = _in_repo(root, path)
    head = head_text(root, rel)
    if not hunk:
        if head is None:
            if not os.path.exists(full):
                raise Invalid("that file does not exist")
            if os.path.isdir(full):
                raise Invalid("that is a folder, not a file")
            os.unlink(full)
            return {"path": rel, "deleted": True}
        raw = _git(root, "show", "HEAD:" + rel, timeout=15).stdout
        mode = os.stat(full).st_mode if os.path.exists(full) else None
        _write_bytes(full, raw, mode)
        return {"path": rel, "restored": True}
    if head is None:
        raise Invalid("that file is new: revert deletes it, or delete it in the Explorer")
    if not isinstance(hunk, dict):
        raise Invalid("that change isn't valid")
    try:
        old_start = max(0, int(hunk.get("oldStart", 1)) - 1)
        old_count = max(0, int(hunk.get("oldLines", 0)))
        new_start = max(0, int(hunk.get("newStart", 1)) - 1)
        new_count = max(0, int(hunk.get("newLines", 0)))
    except (TypeError, ValueError):
        raise Invalid("that change isn't valid") from None
    head_lines, head_final = _lines_for_patch(head)
    if os.path.exists(full):
        cur = read(root, rel)
        cur_lines, cur_final = _lines_for_patch(cur["text"])
        eol = cur["eol"]
    else:
        cur_lines, cur_final, eol = [], head_final, "LF"
    replacement = head_lines[old_start:old_start + old_count]
    merged = cur_lines[:new_start] + replacement + cur_lines[new_start + new_count:]
    final = cur_final if cur_lines or not replacement else head_final
    new_text = "\n".join(merged) + ("\n" if final and merged else "")
    res = write(root, rel, new_text, force=True, create=not os.path.exists(full), eol=eol)
    res["reverted"] = True
    return res


# ---------------------------------------------------------------- formatting
# Format on save, per language: (tool, its arguments; {rel} is the file's path in the repo). Each reads the buffer on
# stdin and prints the formatted text. The repo's own copy of a tool wins (node_modules/.bin, .venv/bin), then PATH.
FORMATTERS = [
    (("py", "pyw", "pyi"), [("ruff", ["format", "--stdin-filename", "{rel}", "-"]), ("black", ["-q", "-"])]),
    (("js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts", "css", "scss", "less", "json", "jsonc", "json5", "md",
      "markdown", "mdx", "html", "htm", "vue", "svelte", "astro", "yaml", "yml", "graphql", "gql", "hbs", "handlebars"),
     [("prettier", ["--stdin-filepath", "{rel}"]), ("biome", ["format", "--stdin-file-path={rel}"])]),
    (("go",), [("gofmt", [])]),
    (("rs",), [("rustfmt", ["--emit", "stdout", "--edition", "2021"])]),
    (("sh", "bash", "zsh", "ksh"), [("shfmt", ["-filename", "{rel}"])]),
    (("c", "h", "cc", "cpp", "cxx", "hpp", "hh", "hxx", "m", "mm", "java", "proto", "cs", "cu"),
     [("clang-format", ["--assume-filename={rel}"])]),
    (("swift",), [("swift-format", ["format"]), ("swiftformat", ["stdin", "--quiet"])]),
    (("kt", "kts"), [("ktfmt", ["-"]), ("ktlint", ["--stdin", "-F", "--log-level=none"])]),
    (("rb", "rake", "gemspec"), [("rufo", ["-x"]), ("rubocop", ["-a", "--stdin", "{rel}", "--stderr", "-f", "q"])]),
    (("php",), [("php-cs-fixer", ["fix", "--quiet", "-"])]),
    (("lua",), [("stylua", ["-"])]),
    (("toml",), [("taplo", ["fmt", "-"])]),
    (("tf", "tfvars", "hcl"), [("terraform", ["fmt", "-"])]),
    (("zig",), [("zig", ["fmt", "--stdin"])]),
    (("ex", "exs"), [("mix", ["format", "-"])]),
    (("dart",), [("dart", ["format", "--output=show"])]),
    (("sql",), [("sqlfluff", ["fix", "-", "--dialect", "ansi", "-q"]), ("pg_format", ["-"])]),
    (("xml", "plist", "svg"), [("xmllint", ["--format", "-"])]),
    (("nix",), [("nixfmt", [])]),
    (("hs",), [("ormolu", ["--stdin-input-file", "{rel}"])]),
    (("ml", "mli"), [("ocamlformat", ["--name={rel}", "-"])]),
    (("scala", "sc"), [("scalafmt", ["--stdin"])]),
    (("cmake",), [("cmake-format", ["-"])]),
]


def _formatter_for(ext):
    for exts, tools in FORMATTERS:
        if ext in exts:
            return tools
    return []


def _find_tool(root, name):
    for d in ("node_modules/.bin", ".venv/bin", "venv/bin", "vendor/bin", "bin"):
        p = os.path.join(root, d, name)
        if os.path.isfile(p) and os.access(p, os.X_OK):
            return p
    return shutil.which(name)


def format(root, path, text):
    """Format an unsaved buffer with the formatter for its language (see FORMATTERS), the repo's own copy first.
    Never writes. Without any formatter installed, JSON is still tidied with Python's own; otherwise the text comes
    back as it was, with the tool to install."""
    root = _root(root)
    _full, rel = _in_repo(root, path)
    if not isinstance(text, str):
        return {"text": text, "formatted": False}
    base = rel.rsplit("/", 1)[-1]
    ext = base.rsplit(".", 1)[-1].lower() if "." in base else base.lower()
    tools = _formatter_for(ext)
    if not tools and base.lower() in ("dockerfile", "makefile", "cmakelists.txt"):
        tools = _formatter_for("cmake") if base.lower() == "cmakelists.txt" else []
    tried = False
    for name, args in tools:
        exe = _find_tool(root, name)
        if not exe:
            continue
        tried = True
        try:
            p = _run([exe] + [a.replace("{rel}", rel) for a in args], root, text.encode("utf-8"), 15)
        except (OSError, subprocess.SubprocessError):
            continue
        out = p.stdout.decode("utf-8", "replace")
        if p.returncode == 0 and out.strip():
            return {"text": out, "formatted": True, "formatter": name}
    if ext in ("json", "jsonc") and not tried:  # no Prettier: tidy JSON with Python's own (keeps key order)
        try:
            out = json.dumps(json.loads(text), indent=2, ensure_ascii=False) + ("\n" if text.endswith("\n") else "")
            return {"text": out, "formatted": True, "formatter": "json"}
        except ValueError:
            return {"text": text, "formatted": False, "error": "That JSON doesn't parse, so it wasn't formatted"}
    if tools and not tried:
        return {"text": text, "formatted": False, "missing": tools[0][0]}
    if tried:
        return {"text": text, "formatted": False, "error": "%s couldn't format this file (check it for syntax errors)"
                % tools[0][0]}
    return {"text": text, "formatted": False}

# ---------------------------------------------------------------- go to definition / references
DEF_PATTERNS = {
    "py": r"^\s*(?:async\s+def|def|class)\s+NAME\b",
    "js": (r"\b(?:function\s+NAME|class\s+NAME|(?:const|let|var)\s+NAME)\b"
           r"|NAME\s*[:=]\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)"),
    "ts": (r"\b(?:function\s+NAME|class\s+NAME|(?:const|let|var)\s+NAME|interface\s+NAME|type\s+NAME|enum\s+NAME)\b"
           r"|NAME\s*[:=]\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)"),
    "rs": r"\b(?:fn|struct|enum|trait|impl|type|const|static)\s+NAME\b",
    "go": r"\bfunc\s+(?:\([^)]*\)\s*)?NAME\b|\b(?:type|var|const)\s+NAME\b",
}


def _grep(root, pattern, fixed=False, limit=500):
    """[{path,line,text}] for a whole-word git grep; falls back to a Python scan of the tree."""
    root = _root(root)
    out = []
    args = ["git", "grep", "-n", "-I", "-w"]
    args += ["-F", "-e", pattern] if fixed else ["-E", "-e", pattern]
    if is_repo(root):
        try:
            p = subprocess.run(args, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=15)
            if p.returncode in (0, 1):
                for raw in p.stdout.decode("utf-8", "replace").splitlines():
                    path, sep, rest = raw.partition(":")
                    if not sep:
                        continue
                    line_s, sep2, text = rest.partition(":")
                    if not sep2 or not line_s.isdigit():
                        continue
                    out.append({"path": path, "line": int(line_s), "text": text[:300]})
                    if len(out) >= limit:
                        return out
                # git grep skips untracked files: scan the ones git doesn't know about too
                for hit in _grep_untracked(root, pattern, fixed, limit - len(out)):
                    out.append(hit)
                    if len(out) >= limit:
                        break
                return out
        except (OSError, subprocess.SubprocessError):
            pass
    rx = re.compile(r"\b" + re.escape(pattern) + r"\b")
    for rel in tree(root)["files"]:
        text = _read_for_search(root, rel)
        if text is None:
            continue
        for i, line in enumerate(text.split("\n"), 1):
            if rx.search(line):
                out.append({"path": rel, "line": i, "text": line[:300]})
                if len(out) >= limit:
                    return out
    return out


def _grep_untracked(root, pattern, fixed=False, limit=200):
    """Whole-word matches in files git doesn't track yet (untracked, and ignored files we can open)."""
    if limit <= 0:
        return []
    root = _root(root)
    try:
        p = _git(root, "ls-files", "-z", timeout=15)
        tracked = set(p.stdout.decode("utf-8", "surrogateescape").split("\0")) if p.returncode == 0 else set()
    except (OSError, subprocess.SubprocessError):
        tracked = set()
    try:
        rx = re.compile(r"\b" + re.escape(pattern) + r"\b" if fixed else pattern)
    except re.error:
        return []
    out = []
    for rel in tree(root)["files"]:
        if rel in tracked:
            continue
        text = _read_for_search(root, rel)
        if text is None:
            continue
        for i, line in enumerate(text.split("\n"), 1):
            if rx.search(line):
                out.append({"path": rel, "line": i, "text": line[:300]})
                if len(out) >= limit:
                    return out
    return out


def symbol(root, name, path):
    """Definitions and all whole-word references for one identifier."""
    root = _root(root)
    _full, rel = _in_repo(root, path)
    name = str(name or "").strip()
    if not re.match(r"^[A-Za-z_$][\w$]{0,127}$", name):
        raise Invalid("that isn't a name to look up")
    lang = lang_for(rel)
    template = DEF_PATTERNS.get(lang) or DEF_PATTERNS["js"]
    pattern = template.replace("NAME", re.escape(name))
    hits = _grep(root, name, fixed=True, limit=500)
    definitions = []
    references = []
    for hit in hits:
        line = hit["text"]
        m = re.search(r"\b" + re.escape(name) + r"\b", line)
        if m:
            references.append({"path": hit["path"], "line": hit["line"], "col": m.start() + 1,
                               "text": line})
        try:
            d = re.search(pattern, line)
        except re.error:
            d = None
        if d:
            definitions.append({"path": hit["path"], "line": hit["line"], "col": d.start() + 1,
                                "text": line})
    lang_ok = set(LANG_EXTS.get(lang, set())) | {lang}
    def in_lang(p):
        ext = (p.rsplit(".", 1)[-1] if "." in p.rsplit("/", 1)[-1] else "").lower()
        return lang == "text" or ext in lang_ok
    same = [d for d in definitions if in_lang(d["path"])]
    if same:
        definitions = same
    return {"name": name, "definitions": definitions, "references": references}


# ---------------------------------------------------------------- Claude sessions for the Changes view
def _patch(rel, head, current):
    """A compact unified diff for one file, for prompts and the fix view."""
    import difflib
    old = (head or "").splitlines()
    new = (current or "").splitlines()
    return "\n".join(difflib.unified_diff(old, new, fromfile="a/" + rel, tofile="b/" + rel,
                                          lineterm="", n=3))


def changed_patches(root, paths=None, limit=120000):
    """Diffs of the working tree against HEAD (untracked files included), for prompts."""
    root = _root(root)
    files = status_map(root)
    wanted = [p for p in files if not paths or p in paths]
    if not wanted and paths:
        wanted = [p for p in paths if os.path.isfile(resolve(root, p))]
    out = []
    total = 0
    for rel in wanted[:80]:
        head = head_text(root, rel)
        try:
            full = resolve(root, rel)
            cur = read(root, rel)["text"] if os.path.isfile(full) else ""
        except (Invalid, OSError):
            cur = ""
        patch = _patch(rel, head, cur)
        if not patch:
            continue
        total += len(patch)
        if total > limit:
            out.append("\n[diff truncated]")
            break
        out.append(patch)
    return "\n".join(out)


SIDE_CHAT = ("Ask · ", "Fix · ")  # titles of the Editor's side chats; the Studio groups them together


def _anchor(anchor):
    return re.sub(r"[^\w./:@+-]+", "", str(anchor or ""))[:160]


def ask(rid, root, question, diff, files=None, anchor="", shown=""):
    """A read-only Claude session about the diff (or picked lines). Returns its session id. Its title,
    "Ask · <path>:L<from>-<to> · <question>", lets the Editor put the conversation back under those lines."""
    from . import claudesess as CS
    question = str(question or "").strip()
    if not question:
        raise Invalid("write a question first")
    prompt = (
        "Answer the question about this code change. This is answer-only: do not edit, create or delete any "
        "file, and do not run commands that change anything. Read files if you need context, then answer in "
        "your reply.\n\nQuestion: %s\n\nFiles: %s\n\nDiff:\n%s"
        % (question[:4000], ", ".join(files or [])[:2000] or "(all changed files)", (diff or "")[:90000]))
    label = _anchor(anchor) or ", ".join(files or [])[:80]
    shown = str(shown or question).strip().replace("\n", " ")
    return CS.start(rid, root, prompt, mode="plan", title=SIDE_CHAT[0] + label + " · " + shown[:60])


def fix_start(rid, root, problem, files=None):
    """Start a fix in a fresh LFG worktree; the session may edit only there."""
    from . import claudesess as CS
    from . import worktree as W
    problem = str(problem or "").strip()
    if not problem:
        raise Invalid("describe what to fix first")
    branch = "lfg-fix-%s-%s" % (time.strftime("%Y%m%d-%H%M%S"), os.urandom(2).hex())
    try:
        wt = W.new(root, branch)
    except (ValueError, RuntimeError) as e:
        raise Invalid("couldn't make a worktree: %s" % e) from None
    prompt = (
        "Fix this problem in the files listed below. Work only in this worktree; do not commit or push. "
        "Make the smallest correct change, then summarise what you changed.\n\nProblem: %s\n\nFiles:\n%s"
        % (problem[:6000], "\n".join("- " + p for p in (files or []))[:4000] or "- (the changed files)"))
    try:
        title = SIDE_CHAT[1] + problem.strip().replace("\n", " ")[-60:]
        res = CS.start(rid, root, prompt, mode="acceptEdits", title=title,
                       where={"kind": "worktree", "path": wt["path"]})
    except Exception:
        try:
            W.remove(root, os.path.basename(wt["path"]))
        except (ValueError, RuntimeError, OSError):
            pass
        raise
    return {"id": res["id"], "worktree": wt["path"], "branch": wt["branch"]}


def _worktree_path(root, path):
    """A worktree of this repo, never the main checkout."""
    from . import worktree as W
    root = _root(root)
    if not path:
        raise Invalid("that worktree is gone")
    real = os.path.realpath(str(path))
    for w in W.listing(root):
        if os.path.realpath(w["path"]) == real:
            if real == os.path.realpath(root):
                raise Invalid("that is the project's own checkout")
            return real
    raise Invalid("that worktree isn't part of this project any more")


def fix_diff(root, path):
    """What the fix session changed in its worktree, as a patch."""
    wt = _worktree_path(root, path)
    files = status_map(wt)
    patches = []
    for rel in list(files)[:80]:
        head = head_text(wt, rel)
        try:
            full = resolve(wt, rel)
            cur = read(wt, rel)["text"] if os.path.isfile(full) else ""
        except (Invalid, OSError):
            cur = ""
        patch = _patch(rel, head, cur)
        if patch:
            patches.append(patch)
    return {"files": files, "patch": "\n".join(patches)[:200000],
            "branch": _branch(wt), "worktree": wt}


def apply_fix(root, path):
    """Copy the fix's changed files into the repo. A file the repo changed too is refused."""
    root = _root(root)
    wt = _worktree_path(root, path)
    files = status_map(wt)
    applied, refused = [], []
    for rel in list(files)[:200]:
        try:
            src, _rel_check = _in_repo(wt, rel)
            dest = resolve(root, rel)
        except Invalid as e:
            refused.append({"path": rel, "why": str(e)})
            continue
        base = head_text(wt, rel)
        in_wt = os.path.isfile(src)
        in_repo = os.path.exists(dest)
        if not in_wt:
            if not in_repo:
                continue
            try:
                current = read(root, rel)["text"]
            except (Invalid, OSError) as e:
                refused.append({"path": rel, "why": str(e)})
                continue
            if base is not None and current != base:
                refused.append({"path": rel, "why": "it changed in the project after the fix started"})
                continue
            os.unlink(dest)
            applied.append({"path": rel, "action": "deleted"})
            continue
        try:
            with open(src, "rb") as fh:
                data = fh.read()
        except OSError as e:
            refused.append({"path": rel, "why": str(e)})
            continue
        if len(data) > MAX_FILE:
            refused.append({"path": rel, "why": "it is too large to copy here"})
            continue
        if in_repo:
            try:
                current = read(root, rel)["text"]
            except (Invalid, OSError):
                current = None
            if base is None:
                refused.append({"path": rel, "why": "it already exists in the project"})
                continue
            if current is not None and current != base:
                refused.append({"path": rel, "why": "it changed in the project after the fix started"})
                continue
        elif base is not None:
            refused.append({"path": rel, "why": "it is missing from the project"})
            continue
        parent = os.path.dirname(dest)
        if os.path.commonpath([root, os.path.realpath(parent)]) != root:
            refused.append({"path": rel, "why": "that path is outside the project"})
            continue
        os.makedirs(parent, exist_ok=True)
        _write_bytes(dest, data, os.stat(src).st_mode)
        applied.append({"path": rel, "action": "copied"})
    return {"applied": applied, "refused": refused}


def discard_fix(root, path):
    """Throw away the fix in its worktree (after the user's confirmation in the page)."""
    wt = _worktree_path(root, path)
    try:
        _git(wt, "checkout", "--", ".", timeout=60)
        _git(wt, "clean", "-fd", timeout=60)
    except (OSError, subprocess.SubprocessError) as e:
        raise Invalid("couldn't discard the fix: %s" % e) from None
    return {"discarded": True, "worktree": wt}


def cleanup_fix(rid, root, path, sid=None):
    """Remove the fix's worktree and forget its session (after the user's click)."""
    from . import claudesess as CS
    wt = _worktree_path(root, path)
    cp = _git(root, "worktree", "remove", "--force", wt, timeout=120)
    if cp.returncode:
        raise Invalid("couldn't remove the worktree: %s"
                      % (cp.stderr or cp.stdout).decode("utf-8", "replace")[-300:])
    forgotten = False
    if sid and re.match(r"^[0-9a-f-]{36}$", str(sid)):
        lv = CS._LIVE.get(sid)
        if lv and lv.state not in ("ended", "saved"):
            try:
                lv.stop()
            except (OSError, subprocess.SubprocessError):
                pass
        try:
            CS.delete(rid, root, [sid])
            forgotten = True
        except (CS.Invalid, OSError):
            forgotten = False
    return {"removed": True, "worktree": wt, "forgotten": forgotten}
