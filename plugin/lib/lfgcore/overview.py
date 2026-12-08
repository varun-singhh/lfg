"""God's-eye view: every LFG-enabled repo, every branch, its worktrees, PRs, sessions, runs and checks.

Read-only, local, and built from the same authoritative LFG data as the Work Graph. Nothing here mutates a repo.
"""
import os
import re
import time

from . import common as C

_ISSUE_RE = re.compile(r"\b([A-Z][A-Z0-9]+-\d+)\b")


def _enabled_repos():
    """Every project LFG knows (the same list as the project switcher), plus any repo LFG was turned on for that
    has no LFG data yet. Missing folders are left out."""
    from . import dash
    enabled = C.enabled_state()
    known = {}
    for r in dash.repos().get("repos", []):
        if r.get("root"):
            known.setdefault(os.path.realpath(r["root"]), r)
    roots = set(known) | {os.path.realpath(r) for r in (enabled.get("repos") or {})}
    out = []
    for real in sorted(roots):
        if not os.path.isdir(real):
            continue
        meta = known.get(real)
        if meta:
            out.append(dict(meta, root=real))
        else:
            out.append({"id": C.repo_id(real), "name": os.path.basename(real.rstrip("/")),
                        "root": real, "branch": C.git_branch(real)})
    return out


def _worktrees(root):
    try:
        from . import worktree as W
        return [w for w in W.listing(root) if os.path.realpath(w["path"]) != os.path.realpath(root)]
    except Exception:
        return []


def _branch_key(name):
    return re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")


def _add(bucket, branch, kind, item):
    b = bucket.setdefault(branch or "(no branch)", {
        "branch": branch or "", "issues": [], "worktrees": [], "prs": [], "sessions": [],
        "runs": [], "checks": [], "tone": "", "updated": "",
    })
    b[kind].append(item)
    ts = item.get("updated") or item.get("created") or ""
    if ts > b["updated"]:
        b["updated"] = ts
    return b


def _issue_keys(text):
    return sorted(set(_ISSUE_RE.findall(text or "")))


def _tone(entry):
    if any(s.get("state") == "needs-you" for s in entry["sessions"]):
        return "warn"
    if any(r.get("ready") == "red" for r in entry["runs"]):
        return "bad"
    if any((c.get("status") or "").lower() in ("failure", "failed", "error") for c in entry["checks"]):
        return "bad"
    if any(p.get("state") == "OPEN" for p in entry["prs"]):
        return "on"
    if entry["sessions"] or entry["worktrees"]:
        return "on"
    return ""


def _status(entry):
    if entry["tone"] == "warn":
        return "needs you"
    if entry["tone"] == "bad":
        return "failing"
    if entry["tone"] == "on":
        return "active"
    return "quiet"


def _ts(value):
    """Sort key for ISO timestamps; empty values sort last."""
    try:
        return time.mktime(time.strptime(str(value)[:19], "%Y-%m-%dT%H:%M:%S"))
    except (TypeError, ValueError):
        return 0.0


def _repo_overview(meta):
    from . import claudesess as CS
    from . import dash
    from . import prreview as PR

    rid, root = meta["id"], meta["root"]
    bucket = {}
    current = C.git_branch(root) or ""

    for w in _worktrees(root):
        _add(bucket, w.get("branch") or "", "worktrees", w)
    # every local branch exists in the graph, even when nothing is attached yet
    gb = dash.git_branches(root) or {}
    for name in gb.get("local", []):
        bucket.setdefault(name, {"branch": name, "issues": [], "worktrees": [], "prs": [], "sessions": [],
                                 "runs": [], "checks": [], "tone": "", "updated": ""})

    for s in CS.listing(rid, root).get("sessions", []):
        b = _add(bucket, s.get("branch") or "", "sessions",
                 {"id": s["id"], "title": s.get("title") or "Untitled session", "state": s.get("state"),
                  "updated": s.get("updated") or "", "href": "#sessions/" + s["id"],
                  "worktree": s.get("worktree_name") or ""})
        for key in s.get("issues") or []:
            if key not in [i.get("key") for i in b["issues"]]:
                b["issues"].append({"key": key, "href": "#issues"})

    for r in dash.runs(rid).get("runs", []):
        _add(bucket, r.get("branch") or "", "runs",
             {"run": r.get("run"), "title": r.get("title") or r.get("slug") or "", "ready": r.get("ready"),
              "stage": r.get("stage"), "created": r.get("created") or "", "href": "#runs/" + str(r.get("run"))})
        if r.get("issue"):
            key = str(r["issue"])
            b = bucket[r.get("branch") or "(no branch)"]
            if key not in [i.get("key") for i in b["issues"]]:
                b["issues"].append({"key": key, "href": "#issues"})

    prs = PR.open_prs(rid, root, False).get("prs") or []
    for p in prs:
        entry = {"number": p.get("number"), "title": p.get("title") or "", "state": p.get("state") or "OPEN",
                 "url": p.get("url") or "", "head": p.get("headRefName") or "",
                 "base": p.get("baseRefName") or "", "updated": p.get("updatedAt") or "",
                 "href": "#review/%s" % p.get("number")}
        _add(bucket, p.get("headRefName") or "", "prs", entry)
        for key in _issue_keys((p.get("title") or "") + " " + (p.get("body") or "")):
            b = bucket[p.get("headRefName") or "(no branch)"]
            if key not in [i.get("key") for i in b["issues"]]:
                b["issues"].append({"key": key, "href": "#issues"})

    for st in (dash.pr_states(rid)[0] or {}).values():
        if not isinstance(st, dict):
            continue
        branch = st.get("headRefName") or st.get("branch") or ""
        checks = st.get("checks") or []
        if checks:
            _add(bucket, branch, "checks", {"status": st.get("state") or "", "checks": checks,
                                            "updated": st.get("updatedAt") or st.get("updated") or "",
                                            "href": "#checks"})
        elif st.get("state") == "MERGED":
            _add(bucket, branch, "prs", {"number": st.get("number"), "state": "MERGED",
                                         "title": st.get("title") or "",
                                         "href": "#review/%s" % st.get("number")})

    branches = []
    for b in bucket.values():
        b["tone"] = _tone(b)
        b["status"] = _status(b)
        b["issue_keys"] = [i["key"] for i in b["issues"]]
        b["counts"] = {"worktrees": len(b["worktrees"]), "prs": len(b["prs"]),
                       "sessions": len(b["sessions"]), "runs": len(b["runs"]),
                       "checks": len(b["checks"])}
        branches.append(b)
    order = {"warn": 0, "bad": 1, "on": 2, "": 3}
    branches.sort(key=lambda b: (order.get(b["tone"], 9), b["branch"] != current,
                                 -(_ts(b["updated"])), b["branch"]))
    return {"id": rid, "name": meta.get("name") or rid, "root": root, "branch": current,
            "default": gb.get("default") or "", "branches": branches,
            "counts": {"branches": len([b for b in branches if b["branch"]]),
                       "worktrees": sum(len(b["worktrees"]) for b in branches),
                       "prs": sum(len(b["prs"]) for b in branches),
                       "sessions": sum(len(b["sessions"]) for b in branches),
                       "needs_you": sum(1 for b in branches if b["tone"] == "warn"),
                       "failing": sum(1 for b in branches if b["tone"] == "bad")}}


def overview():
    repos = [_repo_overview(r) for r in _enabled_repos()]
    repos.sort(key=lambda r: (r["counts"]["needs_you"] == 0, r["counts"]["failing"] == 0, r["name"].lower()))
    return {"repos": repos, "generated_at": C.now_iso(),
            "totals": {"repos": len(repos),
                       "branches": sum(r["counts"]["branches"] for r in repos),
                       "worktrees": sum(r["counts"]["worktrees"] for r in repos),
                       "prs": sum(r["counts"]["prs"] for r in repos),
                       "sessions": sum(r["counts"]["sessions"] for r in repos),
                       "needs_you": sum(r["counts"]["needs_you"] for r in repos),
                       "failing": sum(r["counts"]["failing"] for r in repos)}}
