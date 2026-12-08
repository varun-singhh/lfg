"""Needs you: one list of everything across your projects (and their worktrees) that is waiting on you. Claude Code
sessions asking something, pull requests waiting on your review, your own pull requests that need a hand (failing
checks, changes asked for, unanswered comments, conflicts, or approved and ready to merge), runs to look at, todos in
progress, and jobs that failed. Each item says why and opens the page where you deal with it.

GitHub is read with one GraphQL search (`gh api graphql`, read-only) for every repo at once, kept 5 minutes and
refreshed in the background, so the page doesn't wait on it. Everything else is read from LFG's own files.
Author: Varun Singh."""
import json
import os
import re
import threading
import time

from . import common as C
from . import dash

GH_TTL = 300
RUN_DAYS = 21       # runs older than this, still unfinished, are left to the Runs page
NOTE_HOURS = 48     # failed jobs this recent
_PR = ("number title url isDraft updatedAt reviewDecision repository { nameWithOwner } author { login } "
       "commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }")
QUERY = ("query { rev: search(query: \"is:pr is:open archived:false review-requested:@me\", type: ISSUE, first: 50) "
         "{ nodes { ... on PullRequest { %s } } } "
         "mine: search(query: \"is:pr is:open archived:false author:@me\", type: ISSUE, first: 50) "
         "{ nodes { ... on PullRequest { %s mergeable reviewThreads(first: 100) { nodes { isResolved } } } } } }"
         % (_PR, _PR))
_LOCK, _BUSY, _REMOTES = threading.Lock(), {"on": False}, {}


def _cache():
    return C.lfg_path("inbox", "github.json")


def _fetch():
    """Ask GitHub (read-only). Returns the cache record, with `error` when it couldn't."""
    if not C.which("gh"):
        return {"at": time.time(), "error": "the GitHub CLI (gh) isn't installed"}
    cp = C.run(["gh", "api", "graphql", "-f", "query=" + QUERY], cwd=C.HOME, timeout=60)
    if cp.returncode:
        err = (cp.stderr or cp.stdout or "").strip()
        if "auth" in err.lower() or "login" in err.lower():
            err = "gh isn't signed in: run `gh auth login` in your terminal"
        return {"at": time.time(), "error": err[-300:] or "gh api graphql failed"}
    try:
        data = json.loads(cp.stdout or "{}").get("data") or {}
    except ValueError:
        return {"at": time.time(), "error": "GitHub sent something unexpected"}
    rec = {"at": time.time(), "rev": [p for p in (data.get("rev") or {}).get("nodes") or [] if p],
           "mine": [p for p in (data.get("mine") or {}).get("nodes") or [] if p]}
    C.ensure_dir(os.path.dirname(_cache()))
    C.write_json(_cache(), rec)
    return rec


def _refresh_bg():
    with _LOCK:
        if _BUSY["on"]:
            return
        _BUSY["on"] = True

    def go():
        try:
            _fetch()
        finally:
            _BUSY["on"] = False
    threading.Thread(target=go, daemon=True).start()


def github(fresh=False):
    """The cached GitHub lists; a stale copy is answered at once while a new one is read in the background."""
    hit = C.read_json(_cache(), None)
    if fresh or not isinstance(hit, dict):
        hit = _fetch()
    elif time.time() - hit.get("at", 0) > GH_TTL:
        _refresh_bg()
    return dict(hit, loading=_BUSY["on"])


def _slug(root):
    """owner/repo of a checkout's origin, or ''. Remembered per folder."""
    if root not in _REMOTES:
        url = C.run(["git", "remote", "get-url", "origin"], cwd=root, timeout=10).stdout.strip() \
            if root and os.path.isdir(root) else ""
        m = re.search(r"github\.com[:/]+([^/]+/[^/]+?)(?:\.git)?/?$", url)
        _REMOTES[root] = m.group(1).lower() if m else ""
    return _REMOTES[root]


def _projects():
    """{rid: (name, root)} for every project LFG knows, and owner/repo -> the rid to open its PRs in (the main
    checkout over a worktree)."""
    names = {r["id"]: (r["name"], r.get("root") or "") for r in dash.repos()["repos"]}
    by_slug = {}
    for rid, (_n, root) in names.items():
        s = _slug(root)
        if s and (s not in by_slug or os.path.isdir(os.path.join(root, ".git"))):
            by_slug[s] = rid
    return names, by_slug


def _item(section, title, why, tone="", repo="", href="", url="", when="", key=""):
    return {"id": key or "%s:%s:%s" % (section, repo, href or url or title), "section": section, "title": title,
            "why": why, "tone": tone, "repo": repo, "href": href, "url": url, "when": when}


def _checks(p):
    nodes = (p.get("commits") or {}).get("nodes") or []
    return (((nodes[0] if nodes else {}).get("commit") or {}).get("statusCheckRollup") or {}).get("state") or ""


def _sessions():
    from . import claudesess as CS
    out = []
    for x in list(CS._LIVE.values()):
        if x.state != "needs-you" or not x.pending:
            continue
        p = sorted(x.pending.values(), key=lambda v: v.get("at") or "")[0]
        why = {"question": "Asked you a question", "plan": "Wants you to approve its plan"}.get(
            p.get("kind"), "Wants permission to use %s" % p.get("tool"))
        out.append(_item("claude", x.title or "Claude Code session", why + ("" if len(x.pending) == 1 else
                         " (+%d more)" % (len(x.pending) - 1)), "warn", x.rid, "#sessions/%s" % x.sid,
                         when=p.get("at") or "", key="claude:" + x.sid))
    return out


def _reviews(gh, by_slug):
    from . import prreview as PR
    out = []
    for p in gh.get("rev") or []:
        slug = ((p.get("repository") or {}).get("nameWithOwner") or "").lower()
        rid, n = by_slug.get(slug, ""), p.get("number")
        meta = PR._read(rid, n, "meta.json", None) if rid else None
        job = PR._read(rid, n, "job.json", None) if rid else None
        who = (p.get("author") or {}).get("login") or "someone"
        if job:
            why, tone = "The AI is reviewing it", "on"
        elif isinstance(meta, dict) and meta.get("posted"):
            why, tone = "You reviewed it; your review is asked for again", "warn"
        elif isinstance(meta, dict):
            why, tone = "AI review ready: read it and post", "warn"
        else:
            why, tone = "%s asked for your review" % who, "warn"
        if p.get("isDraft"):
            why += " (draft)"
        out.append(_item("review", "#%s %s" % (n, p.get("title") or ""), why, tone, rid,
                         "#review/%s" % n if rid else "", p.get("url") or "", p.get("updatedAt") or "",
                         key="review:%s#%s" % (slug, n)))
    return out


def _mine(gh, by_slug):
    from . import prreview as PR
    act, wait = [], []
    for p in gh.get("mine") or []:
        slug = ((p.get("repository") or {}).get("nameWithOwner") or "").lower()
        rid, n = by_slug.get(slug, ""), p.get("number")
        checks, decision = _checks(p), p.get("reviewDecision") or ""
        threads = sum(1 for t in (p.get("reviewThreads") or {}).get("nodes") or [] if t and not t.get("isResolved"))
        tri = (PR._read(rid, n, "triage.json", None) or {}) if rid else {}
        replied = sum(1 for t in (tri.get("threads") or {}).values() if t.get("posted"))
        reasons = []
        if checks in ("FAILURE", "ERROR"):
            reasons.append("Checks failing")
        if decision == "CHANGES_REQUESTED":
            reasons.append("Changes requested")
        if threads > replied:
            reasons.append("%d unresolved comment%s" % (threads, "" if threads == 1 else "s"))
        if p.get("mergeable") == "CONFLICTING":
            reasons.append("Merge conflicts")
        title = "#%s %s" % (n, p.get("title") or "")
        href, key = "#review/yours/%s" % n if rid else "", "mine:%s#%s" % (slug, n)
        if rid and reasons == ["Merge conflicts"]:  # nothing else to do on it: resolve them
            href = "#conflicts"
        if reasons:
            act.append(_item("mine", title, " · ".join(reasons), "bad" if checks in ("FAILURE", "ERROR") or
                             p.get("mergeable") == "CONFLICTING" else "warn", rid, href, p.get("url") or "",
                             p.get("updatedAt") or "", key=key))
        elif decision == "APPROVED" and not p.get("isDraft") and checks in ("SUCCESS", ""):
            act.append(_item("mine", title, "Approved: ready to merge", "ok", rid, href, p.get("url") or "",
                             p.get("updatedAt") or "", key=key))
        else:
            why = "Draft" if p.get("isDraft") else "Checks running" if checks in ("PENDING", "EXPECTED") \
                else "Waiting for review"
            wait.append(_item("waiting", title, why, "", rid, href, p.get("url") or "", p.get("updatedAt") or "",
                              key=key))
    return act, wait


def _runs(names):
    out, since = [], time.strftime("%Y%m%d", time.localtime(time.time() - RUN_DAYS * 86400))
    for rid in names:
        try:
            rs = dash.runs(rid).get("runs") or []
        except (OSError, ValueError, KeyError, TypeError):  # one broken run folder mustn't hide the rest
            continue
        for r in rs:
            if r.get("owner") or r.get("life") not in ("active", "done"):  # another repo's run; merged or dropped
                continue
            title = re.split(r"\s{2,}", (r.get("title") or r.get("slug") or r["run"]).strip())[0]
            href = "#runs/%s" % r["run"]
            fix = r.get("fix") or {}
            failed = (fix.get("done") or {}).get("failed") or 0
            has_pr = any(str(t.get("text", "")).startswith("PR #") for t in r.get("tags") or [])
            if r.get("life") == "done":
                if not has_pr and r.get("kind") != "pr-fix":
                    out.append(_item("runs", title, "All steps done: commit it and open the PR", "ok", rid, href,
                                     when=r.get("created") or ""))
            elif failed:
                out.append(_item("runs", title, "%d fix%s failed" % (failed, "" if failed == 1 else "es"), "bad",
                                 rid, href, when=r.get("created") or ""))
            elif r.get("ready") == "red":
                out.append(_item("runs", title, "Ship checks failing", "bad", rid, href, when=r.get("created") or ""))
            elif r.get("ready") == "stale":
                out.append(_item("runs", title, "Checks are out of date: run them again", "warn", rid, href,
                                 when=r.get("created") or ""))
            elif r["run"][:8] >= since and r.get("kind") != "pr-fix":
                stage = r.get("stage") or "start"
                out.append(_item("runs", title, "In progress, at %s" % stage, "", rid, href,
                                 when=r.get("created") or ""))
    return out


def _conflicts(names):
    from . import conflicts as CF
    out = []
    for rid in names:
        try:
            cos = CF.checkouts(rid)
        except (OSError, ValueError, CF.Invalid):  # one odd checkout mustn't hide the rest of the page
            continue
        for c in cos:
            left = c["files"] - c["saved"]
            out.append(_item("conflicts", "%s ← %s" % (c["left"]["name"], c["right"]["name"]),
                             "%d file%s in conflict%s" % (left, "" if left == 1 else "s",
                                                         " · all resolved: finish it" if not left else ""),
                             "ok" if not left else "bad", rid, "#conflicts/%s" % c["id"], key="conflicts:" + c["id"]))
    return out


def _todos():
    from . import todos as T
    out = []
    for t in (T.listing().get("todos") or []):
        k = t.get("ticket") or {}
        href, key = "#todos/%s" % t["id"], "todo:" + t["id"]
        if k.get("error") or t.get("linear_error"):
            out.append(_item("todos", t["text"], "Linear: %s" % (k.get("error") or t.get("linear_error"))[:160],
                             "bad", "", href, when=t.get("status_at") or t.get("created") or "", key=key))
        elif t.get("status") == "in_progress":
            lin = (t.get("linear") or {}).get("key")
            out.append(_item("todos", t["text"], "In progress" + (" · %s" % lin if lin else ""), "on", "", href,
                             when=t.get("status_at") or t.get("created") or "", key=key))
    return out


def _failed_jobs():
    from . import notify as N
    cut = time.time() - NOTE_HOURS * 3600
    out = []
    for ev in N.recent(limit=200).get("events") or []:
        if ev.get("ok", True):
            continue
        try:
            ts = time.mktime(time.strptime(ev["ts"][:19], "%Y-%m-%dT%H:%M:%S"))
        except (KeyError, ValueError):
            continue
        if ts >= cut:
            out.append(_item("failed", ev.get("title") or "A job failed", ev.get("body") or "", "bad",
                             ev.get("repo") or "", ev.get("href") or "", when=ev["ts"], key="failed:" + ev["id"]))
    return out


SECTIONS = [("claude", "Claude is waiting on you"), ("conflicts", "Conflicts to resolve"),
            ("review", "Reviews requested from you"), ("mine", "Your pull requests"), ("runs", "Runs that need you"),
            ("todos", "Todos"), ("failed", "Jobs that failed"), ("waiting", "Waiting on others")]


def listing(fresh=False, count_only=False):
    names, by_slug = _projects()
    gh = github(fresh)
    mine, waiting = _mine(gh, by_slug)
    items = _sessions() + _conflicts(names) + _reviews(gh, by_slug) + mine + _runs(names) + _todos()
    shown = {(x["repo"], x["href"]) for x in items}
    for x in _failed_jobs():  # newest first: one per page, and none for a page already listed above
        if (x["repo"], x["href"]) not in shown or not x["href"]:
            shown.add((x["repo"], x["href"]))
            items.append(x)
    items += waiting
    for x in items:
        x["repo_name"] = names.get(x["repo"], ("", ""))[0]
    count = sum(1 for x in items if x["section"] != "waiting" and x["tone"] in ("bad", "warn"))
    if count_only:
        return {"count": count}
    return {"items": items, "sections": SECTIONS, "count": count, "projects": len(names),
            "github": {"at": gh.get("at"), "error": gh.get("error"), "loading": gh.get("loading")}}
