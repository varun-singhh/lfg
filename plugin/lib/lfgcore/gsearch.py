"""Global search for the dashboard: one read-only query across every repo LFG knows.

Kinds: code (git grep), symbols (the code graphs when they exist, else the Editor's definition patterns),
<<<<<<< HEAD
prs (the Reviews page's cached lists), issues (your todos, with the Linear tickets on them), sessions
=======
prs (the Reviews page's cached lists), issues (the dev-graph mirror the Issues page reads), sessions
>>>>>>> origin/main
(Claude Code transcripts), worktrees, and docs & knowledge. A search never edits a repo, starts a graph
build or a review, or writes a cache of its own: it only reads what LFG already has."""
import concurrent.futures
import glob
import json
import os
import re
import subprocess
import urllib.parse

from . import common as C
from . import dash

KINDS = ("code", "symbols", "prs", "issues", "sessions", "worktrees", "docs")
MIN_Q = 2
GREP_TIMEOUT = 5
MAX_LIMIT = 1000
MAX_WORKERS = 8
_FIRST = {}  # transcript path -> ((mtime_ns, size), first message), so typing doesn't re-read transcripts
_SESS = {}  # transcript path -> ((mtime_ns, size), title, branch, first message)


def _result(kind, q, groups=None, truncated=False, error=None):
    out = {"kind": kind, "q": q, "groups": groups or [], "truncated": bool(truncated)}
    if error:
        out["error"] = error
    return out


def _known_repos():
    """(rid, root, display name) for every repo LFG knows that is on disk right now."""
    try:
        ids = list(dash.repo_ids())
    except Exception:
        ids = []
    names = {}
    try:
        for r in dash.repos().get("repos") or []:
            names[r.get("id")] = r.get("name")
    except Exception:
        pass
    out = []
    for rid in ids:
        try:
            root = dash.repo_root(rid)
        except Exception:
            root = None
        if not root or not os.path.isdir(root):
            continue
        name = names.get(rid) or os.path.basename(root.rstrip("/")) or re.sub(r"-[0-9a-f]{8}$", "", rid)
        out.append((rid, root, name))
    return out


def _cap(groups, limit):
    """Cut the groups to `limit` items in all; True when anything was left out."""
    total = sum(len(g["items"]) for g in groups)
    if total <= limit:
        return groups, False
    out, left = [], limit
    for g in groups:
        if left <= 0:
            break
        items = g["items"][:left]
        if items:
            out.append(dict(g, items=items))
        left -= len(items)
    return out, True


def _grep(root, q, limit):
    """Fixed-string, case-insensitive matches in one repo: [{path, line, text}], and whether more were cut."""
    args = ["git", "grep", "-n", "-I", "--no-color", "-F", "-i", "-z", "-e", q, "--"]
    try:
        p = subprocess.run(args, cwd=root, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=GREP_TIMEOUT)
    except (OSError, subprocess.SubprocessError):
        return [], False
    if p.returncode not in (0, 1):
        return [], False
    out, truncated = [], False
    for raw in p.stdout.split(b"\n"):
        if not raw:
            continue
        parts = raw.split(b"\0", 2)
        if len(parts) != 3:
            continue
        path_b, line_b, text_b = parts
        if not line_b.isdigit():
            continue
        text = text_b.decode("utf-8", "replace")
        if text.endswith("\r"):
            text = text[:-1]
        out.append({"path": path_b.decode("utf-8", "replace"), "line": int(line_b), "text": text[:1000]})
        if len(out) > limit:
            out, truncated = out[:limit], True
            break
    return out, truncated


def _code(q, limit):
    repos = _known_repos()
    if not repos:
        return _result("code", q)

    def work(r):
        rid, root, name = r
        hits, cut = _grep(root, q, limit)
        return rid, name, hits, cut

    groups, truncated = [], False
    workers = min(MAX_WORKERS, len(repos))
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        for rid, name, hits, cut in pool.map(work, repos):
            truncated = truncated or cut
            if not hits:
                continue
            items = [{"title": h["path"], "sub": h["text"].strip()[:240], "path": h["path"],
                      "line": h["line"], "preview": h["text"].strip()[:300], "text": h["text"]} for h in hits]
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("code", q, groups, truncated or capped)


# ---------------------------------------------------------------- symbols

def _rel(root, path):
    """A graph's file path as a repo-relative path, or "" when it is outside the repo."""
    p = str(path or "")
    if not p:
        return ""
    if not os.path.isabs(p):
        return p.replace(os.sep, "/")
    try:
        real = os.path.realpath(root)
        if os.path.commonpath([real, os.path.realpath(p)]) != real:
            return ""
    except (OSError, ValueError):
        return ""
    return os.path.relpath(p, root).replace(os.sep, "/")


def _symbol_kind(word):
    word = (word or "").lower()
    if word == "class":
        return "class"
    if word in ("function", "method"):
        return "fn"
    return word or "fn"


def _crg_symbols(rid, root, q, limit):
    """Definitions from code-review-graph's read-only SQLite store, or None when it isn't there."""
    from . import docs as D
    try:
        db = D.crg_db(rid)
    except Exception:
        db = None
    if not db:
        return None
    try:
        try:
            rows = db.execute("SELECT name, kind, file_path, line_start FROM nodes "
                              "WHERE kind IN ('Function','Class','Method') AND instr(lower(name), lower(?)) > 0 "
                              "LIMIT ?", (q, limit + 1)).fetchall()
        except Exception:
            return None
    finally:
        db.close()
    cut = len(rows) > limit
    items, seen = [], set()
    for name, kind, path, line in rows[:limit]:
        rel = _rel(root, path)
        key = (rel, int(line or 0), name)
        if not rel or key in seen:
            continue
        seen.add(key)
        items.append({"title": name, "sub": "%s · %s:%d" % (_symbol_kind(kind), rel, int(line or 0)),
                      "path": rel, "line": int(line or 0), "kind": _symbol_kind(kind),
                      "preview": "%s %s" % (kind or "", name)})
    return items, cut


def _graphify_symbols(rid, root, q, limit):
    """Definitions from graphify's graph.json, or None when it isn't there."""
    from . import docs as D
    try:
        g = D.graphify_graph(rid)
    except Exception:
        g = None
    if not g:
        return None
    items, seen = [], set()
    cut = False
    for n in g.get("nodes") or []:
        if not isinstance(n, dict) or n.get("file_type") != "code":
            continue
        label = str(n.get("label") or "")
        name = re.sub(r"\(\)$", "", label).strip()
        if not name or q.lower() not in name.lower():
            continue
        rel = _rel(root, n.get("source_file"))
        if not rel:
            continue
        m = re.search(r"\d+", str(n.get("source_location") or ""))
        line = int(m.group()) if m else 0
        kind = "fn" if label.endswith(")") else ("class" if name[:1].isupper() else "fn")
        key = (rel, line, name)
        if key in seen:
            continue
        seen.add(key)
        if len(items) >= limit:
            cut = True
            break
        items.append({"title": name, "sub": "%s · %s:%d" % (kind, rel, line), "path": rel, "line": line,
                      "kind": kind, "preview": label})
    return items, cut


def _regex_symbols(root, q, limit):
    """No graph: grep for the name, then keep lines that are definitions (editor.py's DEF_PATTERNS)."""
    from . import editor as E
    hits, cut = _grep(root, q, max(limit * 4, 400))
    patterns = {}
    items, seen = [], set()
    for h in hits:
        lang = E.lang_for(h["path"])
        if lang not in E.DEF_PATTERNS:
            continue
        if lang not in patterns:
            patterns[lang] = re.compile(E.DEF_PATTERNS[lang].replace("NAME", r"([A-Za-z_$][\w$]*)"), re.M)
        m = patterns[lang].search(h["text"])
        if not m:
            continue
        name = next((g for g in m.groups() if g), "")
        if not name or q.lower() not in name.lower():
            continue
        seg = m.group(0)
        kind = next((k for k in ("class", "interface", "enum", "struct", "trait", "impl", "type")
                     if re.search(r"\b%s\b" % k, seg)), "fn")
        key = (h["path"], h["line"], name)
        if key in seen:
            continue
        seen.add(key)
        if len(items) >= limit:
            cut = True
            break
        items.append({"title": name, "sub": "%s · %s:%d" % (kind, h["path"], h["line"]),
                      "path": h["path"], "line": h["line"], "kind": kind,
                      "preview": h["text"].strip()[:300]})
    return items, cut


def _symbols(q, limit):
    groups, truncated = [], False
    for rid, root, name in _known_repos():
        found = _crg_symbols(rid, root, q, limit)
        if found is None:
            found = _graphify_symbols(rid, root, q, limit)
        if found is None:
            found = _regex_symbols(root, q, limit)
        items, cut = found
        truncated = truncated or cut
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("symbols", q, groups, truncated or capped)


# ---------------------------------------------------------------- pull requests

def _prs(q, limit):
    from . import prreview as PR
    groups = []
    for rid, _root, name in _known_repos():
        prs = {}
        base = C.lfg_path("reviews", rid)
        # The Reviews page's caches, read only: a search must not call gh, settle a review or create a cache.
        for fn in ("open.json", "pending.json", "mine.json"):
            hit = C.read_json(os.path.join(base, fn), None)
            for p in (hit or {}).get("prs") or []:
                if isinstance(p, dict) and p.get("number"):
                    try:
                        prs[int(p["number"])] = p
                    except (TypeError, ValueError):
                        continue
        if not prs:
            try:
                by_n, _ = dash.pr_states(rid)
            except Exception:
                by_n = {}
            for n, p in by_n.items():
                if str(p.get("state") or "OPEN").upper() == "OPEN":
                    prs[int(n)] = p
        items = []
        for n, p in sorted(prs.items(), key=lambda kv: kv[1].get("updatedAt") or "", reverse=True):
            author = p.get("author")
            if isinstance(author, dict):
                author = author.get("login") or author.get("name") or ""
            title = str(p.get("title") or "")
            branch = p.get("headRefName") or ""
            if q.lower() not in " ".join([title, str(n), branch, str(author or "")]).lower():
                continue
            try:
                href = PR.review_href(rid, n)
            except Exception:
                href = "#review/%d" % n
            items.append({"title": title or ("PR #%d" % n),
                          "sub": " · ".join(x for x in ("#%d" % n, str(author or ""), branch) if x),
                          "path": "", "line": 0, "number": n, "branch": branch, "author": author or "",
                          "href": href, "url": p.get("url") or "", "preview": title})
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("prs", q, groups, capped)


# ---------------------------------------------------------------- issues

def _issues(q, limit):
<<<<<<< HEAD
    """The todos and their Linear tickets — the same list the Todos page and Luxe's Issues panel show.
    Read-only: it never refreshes a ticket or writes the todos store, so a keystroke can't touch Linear."""
    from . import todos as T
    try:
        rows = T._load().get("todos") or []
    except Exception:
        rows = []
    names = {}
    try:
        names = {r.get("id"): r.get("name") for r in dash.repos().get("repos") or []}
    except Exception:
        pass
    ql = q.lower()
    groups = []
    for t in rows:
        if not isinstance(t, dict):
            continue
        lin = t.get("linear") if isinstance(t.get("linear"), dict) else {}
        key = str(lin.get("key") or "")
        title = str(t.get("text") or "").strip()
        notes = str(t.get("notes") or "")
        if ql not in (key + " " + title + " " + notes).lower():
            continue
        status = str(t.get("status") or "todo").replace("_", " ")
        url = str(lin.get("url") or "")
        if not url and re.match(r"^[A-Z][A-Z0-9]*-\d+$", key):
            ws = str((C.config().get("linear") or {}).get("workspace") or "")
            if ws:
                url = "https://linear.app/%s/issue/%s" % (ws, key)
        rid = str(t.get("repo") or "")
        item = {"title": title or key, "sub": " · ".join(x for x in (key, status) if x),
                "path": "", "line": 0, "href": "#todos/" + str(t.get("id") or ""), "url": url,
                "key": key, "preview": title or key}
        g = next((g for g in groups if g["repo"] == rid), None)
        if g is None:
            g = {"repo": rid, "name": names.get(rid) or ("Todos" if not rid else rid), "items": []}
            groups.append(g)
        g["items"].append(item)
=======
    groups = []
    for rid, _root, name in _known_repos():
        try:
            d = dash.issues(rid)
        except Exception:
            continue
        if not isinstance(d, dict) or d.get("available") is False:
            continue
        ws = d.get("linear_workspace") or ""
        items = []
        for i in d.get("issues") or []:
            if not isinstance(i, dict):
                continue
            key = str(i.get("legacyRef") or i.get("slug") or "")
            title = str(i.get("title") or key)
            if q.lower() not in (key + " " + title).lower():
                continue
            url = ""
            if ws and re.match(r"^[A-Za-z][A-Za-z0-9]+-\d+$", key):
                url = "https://linear.app/%s/issue/%s" % (ws, key)
            items.append({"title": title, "sub": " · ".join(x for x in (key, str(i.get("status") or "")) if x),
                          "path": "", "line": 0, "href": "#issues", "url": url, "key": key,
                          "preview": title})
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
>>>>>>> origin/main
    groups, capped = _cap(groups, limit)
    return _result("issues", q, groups, capped)


# ---------------------------------------------------------------- sessions

def _session_rows(CS, rid, root):
    """CS.listing without its summary-cache write: the newest transcripts for this checkout and its worktrees.
    (Search only reads; the Sessions page's own listing refreshes that cache.)"""
    base = CS.folder_for(root)
    paths = glob.glob(os.path.join(base, "*.jsonl")) + glob.glob(os.path.join(base + "-worktrees-*", "*.jsonl"))
    stamped = []
    for p in paths:
        try:
            stamped.append((os.path.getmtime(p), p))
        except OSError:
            continue
    out = []
    for _, p in sorted(stamped, reverse=True)[:200]:
        try:
            summary = _session_summary(CS, p)
        except OSError:
            continue
        out.append({"id": os.path.basename(p)[:-6], "title": summary[0], "branch": summary[1], "first": summary[2]})
    return out


def _session_summary(CS, path):
    """(title, branch, first message) of one transcript, read once per file version."""
    st = os.stat(path)
    key = (st.st_mtime_ns, st.st_size)
    hit = _SESS.get(path)
    if hit and hit[0] == key:
        return hit[1], hit[2], hit[3]
    title, branch = "", ""
    with open(path, "rb") as fh:
        for _ in range(80):
            raw = fh.readline()
            if not raw:
                break
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            if ev.get("type") == "custom-title" and ev.get("customTitle"):
                title = str(ev["customTitle"])
            if ev.get("gitBranch") and not branch:
                branch = str(ev["gitBranch"])
            if title and branch:
                break
    first = _first_message(CS, path)
    title = title or _one_line(first) or "Untitled session"
    if len(_SESS) > 500:
        _SESS.clear()
    _SESS[path] = (key, title, branch, first)
    return title, branch, first


def _one_line(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()[:200]


def _first_message(CS, path):
    """The session's first prompt, read only as far as that line (cached by file version)."""
    try:
        st = os.stat(path)
    except OSError:
        return ""
    key = (st.st_mtime_ns, st.st_size)
    hit = _FIRST.get(path)
    if hit and hit[0] == key:
        return hit[1]
    first = ""
    try:
        with open(path, "rb") as fh:
            for raw in fh:
                try:
                    ev = json.loads(raw)
                except ValueError:
                    continue
                if ev.get("isSidechain") or ev.get("isMeta") or ev.get("type") != "user":
                    continue
                content = (ev.get("message") or {}).get("content")
                if not (isinstance(content, str) or any(isinstance(x, dict) and x.get("type") in ("text", "image")
                                                        for x in content or [])):
                    continue
                text = CS._text_of(content).strip()
                if not text or CS.NOISE.match(text):
                    continue
                cmd = CS.COMMAND.search(text)
                if cmd:
                    args = CS.ARGS.search(text)
                    first = "/" + cmd.group(1).strip() + (" " + args.group(1).strip() if args else "")
                else:
                    first = text
                break
    except OSError:
        pass
    first = re.sub(r"\s+", " ", first).strip()[:4000]
    if len(_FIRST) > 500:
        _FIRST.clear()
    _FIRST[path] = (key, first)
    return first


def _sessions(q, limit):
    from . import claudesess as CS
    groups = []
    for rid, root, name in _known_repos():
        try:
            rows = _session_rows(CS, rid, root)
        except Exception:
            continue
        items = []
        for s in rows[:80]:
            title = str(s.get("title") or "Untitled session")
            branch = str(s.get("branch") or "")
            first = str(s.get("first") or "")
            if q.lower() not in (title + " " + branch + " " + first).lower():
                continue
            items.append({"title": title, "sub": " · ".join(x for x in (branch, first[:140]) if x),
                          "path": "", "line": 0, "href": "#sessions/%s" % s.get("id"),
                          "id": s.get("id"), "branch": branch, "preview": first or title})
            if len(items) >= limit:
                break
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("sessions", q, groups, capped)


# ---------------------------------------------------------------- worktrees

def _worktrees(q, limit):
    from . import worktree as W
    groups = []
    for rid, root, name in _known_repos():
        try:
            rows = W.listing(root)
        except Exception:
            continue
        items = []
        for w in rows:
            path = w.get("path") or ""
            wt = os.path.basename(path.rstrip("/"))
            branch = w.get("branch") or ""
            if q.lower() not in (wt + " " + branch + " " + path).lower():
                continue
            items.append({"title": wt, "sub": " · ".join(x for x in (branch, path) if x), "path": path,
                          "line": 0, "href": "#sessions", "branch": branch, "preview": path})
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("worktrees", q, groups, capped)


# ---------------------------------------------------------------- docs & knowledge

def _snippet(text, q, width=180):
    flat = re.sub(r"\s+", " ", str(text or "")).strip()
    if not flat:
        return ""
    i = flat.lower().find(q.lower())
    if i < 0:
        return flat[:width]
    start = max(0, i - width // 3)
    out = flat[start:start + width]
    return ("…" if start else "") + out + ("…" if start + width < len(flat) else "")


def _doc_entries(rid):
    """[{src, path, title, text}] for LFG's docs of one repo: docs page entries, graphify wiki, playbooks."""
    from . import docs as D
    out, seen = [], set()

    def add(src, path, title, text):
        key = (src, path)
        if not path or key in seen:
            return
        seen.add(key)
        out.append({"src": src, "path": path, "title": title or os.path.basename(path), "text": text or ""})

    try:
        idx = dash.docs_index(rid)
    except Exception:
        idx = {}
    trees = [("intro", {"items": idx.get("intro") or [], "folders": []}),
             ("code", {"items": idx.get("code") or [], "folders": []}),
             ("repo", idx.get("root") or {"items": [], "folders": []})]
    for b in idx.get("branches") or []:
        trees.append(("repo", b))
    for _src, tree in trees:
        entries = list(tree.get("items") or [])
        for f in tree.get("folders") or []:
            entries += f.get("items") or []
        for it in entries:
            src, path = it.get("src") or "repo", it.get("path") or ""
            if src not in ("repo", "intro", "gwiki", "playbooks"):
                continue
            try:
                text = dash.doc(rid, src, path).get("text") or ""
            except Exception:
                text = ""
            add(src, path, it.get("title") or "", text)
    try:
        wiki = D.wiki_pages(rid)
    except Exception:
        wiki = []
    for w in wiki:
        path = w.get("path") or ""
        full = D.data(rid, "graphify", "wiki", path)
        text = C.read_text(full) if full else ""
        add("gwiki", path, w.get("title") or "", text)
    pdir = D.playbook_dir(rid)
    for fn in sorted(os.listdir(pdir)) if os.path.isdir(pdir) else []:
        if not fn.endswith(".md"):
            continue
        text = C.read_text(os.path.join(pdir, fn))
        m = re.match(r"^# (.+)", text)
        add("playbooks", fn, m.group(1).strip() if m else fn[:-3], text)
    return out


def _docs(q, limit):
    groups = []
    for rid, _root, name in _known_repos():
        items = []
        for d in _doc_entries(rid):
            if q.lower() not in (d["title"] + "\n" + d["text"]).lower():
                continue
            href = "#docs/%s/%s" % (d["src"], urllib.parse.quote(d["path"], safe=""))
            items.append({"title": d["title"], "sub": "%s · %s" % (d["src"], d["path"]),
                          "path": d["path"], "line": 0, "href": href,
                          "preview": _snippet(d["text"], q) or d["title"]})
        try:
            knowledge = dash.knowledge_list(rid)
        except Exception:
            knowledge = []
        for k in knowledge:
            text = k.get("text") or ""
            if q.lower() not in ((k.get("title") or "") + "\n" + text).lower():
                continue
            items.append({"title": k.get("title") or k.get("file") or "Knowledge",
                          "sub": "Knowledge · %s" % (k.get("kind") or "note"),
                          "path": k.get("file") or "", "line": 0, "href": "#knowledge",
                          "preview": _snippet(text, q)})
        if items:
            groups.append({"repo": rid, "name": name, "items": items})
    groups, capped = _cap(groups, limit)
    return _result("docs", q, groups, capped)


_SEARCH = {"code": _code, "symbols": _symbols, "prs": _prs, "issues": _issues, "sessions": _sessions,
           "worktrees": _worktrees, "docs": _docs}


def search(kind, q, limit=200):
    """One entry point: {"kind", "q", "groups": [{"repo", "name", "items"}], "truncated"}."""
    kind = str(kind or "code").lower()
    q = str(q or "").strip()
    try:
        limit = int(limit)
    except (TypeError, ValueError):
        limit = 200
    limit = max(1, min(limit or 200, MAX_LIMIT))
    if kind not in _SEARCH:
        return _result(kind, q, error="unknown kind")
    if len(q) < MIN_Q:
        return _result(kind, q)
    try:
        return _SEARCH[kind](q, limit)
    except Exception as e:  # one broken repo/tool must not take the palette down
        return _result(kind, q, error=str(e)[:200])
