"""Work Graph: one local view of issue <-> branch <-> worktree <-> PR <-> sessions <-> runs <-> checks.

Read-only over LFG's existing data. It never mutates Git, sessions, or PRs. Links are either explicit
(branch name, run.json, PR head branch, session cwd) or inferred (issue key in title/text), and every
inferred link carries lower confidence. Manual link/unlink/merge corrections are stored under
~/.lfg/desktop/workgraph-overrides.json and survive rebuilds. Personal, local, no server.
"""
import hashlib
import os
import re

from . import common as C

ISSUE_KEY = re.compile(r"\b([A-Z][A-Z0-9]{1,9}-\d+)\b", re.I)


def _overrides_path():
    return C.lfg_path("desktop", "workgraph-overrides.json")


def overrides():
    d = C.read_json(_overrides_path(), {}) or {}
    return d if isinstance(d, dict) else {}


def _save_overrides(d):
    C.write_json(_overrides_path(), d)


def _rid(repo):
    return str(repo or "")


def _id(*parts):
    raw = "|".join(str(p or "") for p in parts)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def _keys(*texts):
    out = []
    for t in texts:
        for k in ISSUE_KEY.findall(str(t or "")):
            k = k.upper()
            if k not in out:
                out.append(k)
    return out


def _issue_for(branch, *texts):
    keys = _keys(branch, *texts)
    return keys[0].upper() if keys else ""


def _repo_root(rid):
    try:
        from . import dash
        return dash.repo_root(rid)
    except Exception:
        return None


def _worktrees(root):
    if not root or not os.path.isdir(root):
        return []
    try:
        from . import worktree as W
        main = os.path.realpath(C.main_root(root))
        return [w for w in W.listing(root) if os.path.realpath(w.get("path") or "") != main]
    except Exception:
        return []


def _sessions(rid, root):
    try:
        from . import claudesess as CS
        return CS.listing(rid, root).get("sessions", [])
    except Exception:
        return []


def _runs(rid):
    try:
        from . import dash
        return dash.runs(rid).get("runs", [])
    except Exception:
        return []


def _prs(rid, root):
    if not root or not os.path.isdir(root):
        return []
    try:
        from . import prreview as PR
        out = {p.get("number"): p for p in PR.open_prs(rid, root).get("prs", []) if p.get("number")}
        for p in PR.pending(rid, root).get("prs", []):
            if p.get("number"):
                out[p["number"]] = dict(out.get(p["number"]) or {}, **p)
        return list(out.values())
    except Exception:
        return []


def _pr_states(rid):
    try:
        from . import dash
        return dash.pr_states(rid)[0]
    except Exception:
        return {}


def _issues(rid):
    try:
        from . import dash
        return dash.issues(rid).get("issues", [])
    except Exception:
        return []


def _empty_item(rid, key, kind, title, **extra):
    it = {"id": _id(rid, key), "key": key, "kind": kind, "title": title or key,
          "confidence": "explicit", "repo": rid}
    it.update(extra)
    it.update({"issues": [], "branches": [], "worktrees": [], "prs": [],
               "sessions": [], "runs": [], "checks": []})
    return it


def build(rid, root=None):
    """Assemble work items for one repo. Read-only and deterministic."""
    rid = _rid(rid)
    if not rid:
        return {"repo": "", "root": None, "items": [], "count": 0, "generated": C.now_iso(),
                "overrides": {}}
    root = root or _repo_root(rid)
    wts = _worktrees(root)
    sessions = _sessions(rid, root)
    runs = _runs(rid)
    prs = _prs(rid, root)
    pr_states = _pr_states(rid)
    issues = {}
    for i in _issues(rid):
        if not isinstance(i, dict):
            continue
        key = (i.get("legacyRef") or i.get("key") or _issue_for(i.get("slug")) or i.get("slug") or "").upper()
        if key:
            issues[key] = i
    ov = overrides().get(rid, {})
    items = {}

    def item_for(key, kind, title, **extra):
        if key not in items:
            items[key] = _empty_item(rid, key, kind, title, **extra)
        return items[key]

    for w in wts:
        if not w.get("branch"):
            continue
        key = _issue_for(w["branch"]) or w["branch"]
        it = item_for(key, "branch", w["branch"], branch=w["branch"])
        it["worktrees"].append({"path": w["path"], "branch": w["branch"], "head": w.get("head"),
                                "lfg": bool(w.get("lfg"))})
    for r in runs:
        branch = r.get("branch") or ""
        key = _issue_for(branch, r.get("issue")) or branch or "unrecorded"
        it = item_for(key, "branch", branch or "Unrecorded runs", branch=branch)
        it["runs"].append({"run": r.get("run"), "name": r.get("name"), "status": r.get("status"),
                           "current": r.get("current"), "green": r.get("green"), "pr": r.get("pr"),
                           "created": r.get("created"), "next": r.get("next")})
    for s in sessions:
        branch = s.get("branch") or ""
        key = _issue_for(branch, s.get("title"), " ".join(s.get("issues") or [])) or branch or "sessions"
        it = item_for(key, "branch", branch or "Sessions", branch=branch)
        it["sessions"].append({"id": s.get("id"), "title": s.get("title"), "state": s.get("state"),
                               "source": s.get("source"), "updated": s.get("updated"),
                               "worktree": s.get("worktree_name"), "pr": s.get("pr")})
    for p in prs:
        branch = p.get("headRefName") or p.get("branch") or ""
        key = _issue_for(branch) or branch or "pr-%s" % p.get("number")
        it = item_for(key, "branch", branch or "PR #%s" % p.get("number"), branch=branch)
        it["prs"].append({"number": p.get("number"), "title": p.get("title"), "url": p.get("url"),
                          "state": p.get("state") or "OPEN", "head": branch, "base": p.get("baseRefName"),
                          "headSha": p.get("headRefOid") or p.get("headSha") or "",
                          "review": p.get("review"), "checks": p.get("checks")})
    for key, issue in issues.items():
        it = item_for(key, "issue", issue.get("title") or key, issue=key)
        it["issues"].append({"key": key, "title": issue.get("title"), "status": issue.get("status"),
                             "priority": issue.get("priority"), "url": issue.get("url"),
                             "branch": (issue.get("branches") or [""])[0]})
    for n, p in pr_states.items():
        branch = p.get("headRefName") or ""
        key = _issue_for(branch, p.get("title")) or branch
        if key and key not in items:
            item_for(key, "branch", branch or "PR #%s" % n, branch=branch)
        if key in items:
            it = items[key]
            existing = next((x for x in it["prs"] if x.get("number") == n), None)
            if not existing:
                it["prs"].append({"number": n, "title": p.get("title"), "url": p.get("url"),
                                  "state": p.get("state"), "head": branch,
                                  "base": p.get("baseRefName"),
                                  "headSha": p.get("headRefOid") or p.get("headSha") or ""})
            else:
                existing["state"] = p.get("state")
                existing["url"] = existing.get("url") or p.get("url")
                existing["headSha"] = existing.get("headSha") or p.get("headRefOid") or p.get("headSha") or ""

    for it in items.values():
        for r in it["runs"]:
            run_dir = C.lfg_path("runs", rid, r.get("run") or "")
            ready = C.read_json(os.path.join(run_dir, "ready.json"), None) or {}
            if ready:
                it["checks"].append({"run": r.get("run"), "green": ready.get("green"),
                                     "checks": [c.get("name") for c in ready.get("checks", [])],
                                     "at": ready.get("ts")})

    for target, sources in (ov.get("merge") or {}).items():
        if target not in items:
            continue
        for src in sources:
            if src in items and src != target:
                for field in ("issues", "branches", "worktrees", "prs", "sessions", "runs", "checks"):
                    items[target][field].extend(items[src].get(field, []))
                items[target]["confidence"] = "manual"
                del items[src]

    for key, title in (ov.get("rename") or {}).items():
        if key in items:
            items[key]["title"] = title

    for key, removals in (ov.get("unlink") or {}).items():
        if key not in items:
            continue
        for removal in removals:
            field, ref = removal.get("field"), str(removal.get("ref"))
            if field not in ("issues", "branches", "worktrees", "prs", "sessions", "runs", "checks"):
                continue
            items[key][field] = [x for x in items[key][field]
                                 if str(x.get("id") or x.get("number") or x.get("path") or x.get("run")
                                        or x.get("key") or "") != ref]

    out = list(items.values())
    for it in out:
        it["status"] = _status(it)
        it["updated"] = _updated(it)
        it["counts"] = {"issues": len(it["issues"]), "branches": len(it["branches"]),
                        "worktrees": len(it["worktrees"]), "prs": len(it["prs"]),
                        "sessions": len(it["sessions"]), "runs": len(it["runs"]),
                        "checks": len(it["checks"])}
        it["url"] = "#work/%s" % it["id"]
    out.sort(key=lambda x: x["updated"] or "", reverse=True)
    out.sort(key=lambda x: x["status"] in ("done", "quiet"))
    for idx, it in enumerate(out):
        it["rank"] = idx
    return {"repo": rid, "root": root, "items": out, "count": len(out),
            "generated": C.now_iso(), "overrides": ov}


def _status(it):
    if any(p.get("state") == "MERGED" for p in it["prs"]):
        return "done"
    if any(s.get("state") == "needs-you" for s in it["sessions"]):
        return "needs-you"
    if any(s.get("state") in ("working", "starting") for s in it["sessions"]):
        return "working"
    if any(c.get("green") is False for c in it["checks"]):
        return "failing"
    if it["prs"] or it["runs"] or it["worktrees"]:
        return "active"
    return "quiet"


def _updated(it):
    candidates = []
    for s in it["sessions"]:
        candidates.append(s.get("updated") or "")
    for r in it["runs"]:
        candidates.append(r.get("created") or "")
    for p in it["prs"]:
        candidates.append(p.get("updatedAt") or p.get("updated") or "")
    return max(candidates) if candidates else ""


def item(rid, wid):
    data = build(rid)
    hit = next((x for x in data["items"] if x["id"] == wid), None)
    if not hit:
        return {"available": False, "why": "work item not found"}
    hit["root"] = data.get("root")
    hit["timeline"] = timeline(rid, wid, data)
    return hit


def timeline(rid, wid, data=None):
    data = data or build(rid)
    it = next((x for x in data["items"] if x["id"] == wid), None)
    if not it:
        return []
    events = []
    for issue in it["issues"]:
        events.append({"kind": "issue", "at": issue.get("updated") or "", "title": issue.get("title"),
                       "ref": issue.get("key"), "url": issue.get("url")})
    for s in it["sessions"]:
        events.append({"kind": "session", "at": s.get("updated") or "", "title": s.get("title"),
                       "ref": s.get("id"), "url": "#sessions/%s" % s.get("id")})
    for r in it["runs"]:
        events.append({"kind": "run", "at": r.get("created") or "", "title": r.get("name"),
                       "ref": r.get("run"), "url": "#runs/%s" % r.get("run")})
    for p in it["prs"]:
        events.append({"kind": "pr", "at": p.get("updatedAt") or "", "title": p.get("title"),
                       "ref": "#%s" % p.get("number"), "url": p.get("url")})
    for c in it["checks"]:
        events.append({"kind": "check", "at": c.get("at") or "", "title": "Checks %s" %
                       ("passed" if c.get("green") else "failed" if c.get("green") is False else "ran"),
                       "ref": c.get("run"), "url": "#runs/%s" % c.get("run")})
    events.sort(key=lambda e: e.get("at") or "", reverse=True)
    return events


def save_correction(rid, action, payload):
    """Persist a manual correction. action: link | unlink | merge | rename."""
    rid = _rid(rid)
    data = overrides()
    repo = data.setdefault(rid, {})
    action = str(action or "")
    payload = payload if isinstance(payload, dict) else {}
    if action == "merge":
        target = str(payload.get("target") or "")
        sources = [str(s) for s in payload.get("sources") or [] if s]
        if not target or not sources:
            raise ValueError("target and sources are required")
        merges = repo.setdefault("merge", {})
        merges.setdefault(target, [])
        for s in sources:
            if s != target and s not in merges[target]:
                merges[target].append(s)
    elif action == "link":
        src, dst = str(payload.get("from") or ""), str(payload.get("to") or "")
        if not src or not dst:
            raise ValueError("from and to are required")
        repo.setdefault("merge", {}).setdefault(dst, [])
        if src != dst and src not in repo["merge"][dst]:
            repo["merge"][dst].append(src)
    elif action == "unlink":
        key, field, ref = str(payload.get("key") or ""), str(payload.get("field") or ""), str(payload.get("ref") or "")
        if not key or not field or not ref:
            raise ValueError("key, field and ref are required")
        repo.setdefault("unlink", {}).setdefault(key, []).append({"field": field, "ref": ref})
    elif action == "rename":
        key, title = str(payload.get("key") or ""), str(payload.get("title") or "")
        if not key or not title:
            raise ValueError("key and title are required")
        repo.setdefault("rename", {})[key] = title[:200]
    else:
        raise ValueError("unknown correction")
    _save_overrides(data)
    return {"saved": True, "overrides": repo}


def overview(rid):
    return build(rid)


def status_summary(rid):
    items = build(rid)["items"]
    return {"count": len(items),
            "needs_you": sum(i["status"] == "needs-you" for i in items),
            "working": sum(i["status"] == "working" for i in items),
            "failing": sum(i["status"] == "failing" for i in items),
            "active": sum(i["status"] == "active" for i in items),
            "done": sum(i["status"] == "done" for i in items)}
