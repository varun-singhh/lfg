"""Read-only integration status and per-work-item context for LFG Desktop.

Every provider degrades to {available: false, why} instead of raising. Nothing here writes to an external
service; external actions are separate functions that require explicit confirmation.
"""
import os

from .. import common as C
from . import docker, github, issues, secrets, share, vercel


def _safe(fn, fallback=None):
    try:
        return fn()
    except Exception as e:
        return fallback if fallback is not None else {"available": False, "why": str(e)[:300]}


def status():
    cfg = C.config()
    sonar = {}
    try:
        from .. import sonar as SQ
        sonar = {"server": SQ.server_state(), "last": None}
    except Exception:
        pass
    return {
        "github": _safe(lambda: github.status(C.repo_root() or os.getcwd())),
        "github_actions": _safe(lambda: {"available": bool(C.which("gh"))}),
        "linear": issues.linear_status(),
        "jira": issues.jira_config(),
        "vercel": _safe(vercel.status, {"configured": False, "has_token": False}),
        "docker": _safe(docker.status),
        "sonarqube": {"configured": bool(sonar), "status": sonar},
        "slack": {"mode": "manual", "available": True},
        "teams": {"mode": "manual", "available": True},
        "keychain": _safe(secrets.accounts, {"available": False}),
        "privacy": {"local_only": True, "external_writes": "confirmation-required"},
        "linear_note": "Linear reads use your existing Claude Code MCP sign-in; Jira tokens live in Keychain.",
        "config": {"linear": cfg.get("linear") or {}},
    }


def work_context(rid, work_item, root=None):
    """Everything the Work Item page needs from integrations, each independently degradable."""
    root = root or work_item.get("root") or C.repo_root() or os.getcwd()
    branch = work_item.get("branch") or ""
    key = work_item.get("key") or ""
    prs = work_item.get("prs") or []
    sha = (prs[0].get("headSha") if prs else "") or ""
    out = {"branch": branch, "issue_key": key, "sha": sha, "root": root}
    if key:
        out["issue"] = _safe(lambda: issues.jira_issue(key) if issues.jira_config().get("configured")
                             else issues.linear_issue(key))
    out["actions"] = _safe(lambda: github.actions(root, branch=branch, sha=sha, limit=8),
                           {"runs": [], "available": False})
    if sha:
        out["checks"] = _safe(lambda: github.checks_for_sha(root, sha), {"check_runs": []})
    else:
        out["checks"] = {"check_runs": []}
    out["sonar"] = _sonar_for_branch(rid, branch, root)
    out["vercel"] = _safe(lambda: vercel.deployment_for_sha(sha), {"found": False})
    out["docker"] = _docker_for_root(root)
    return out


def _sonar_for_branch(rid, branch, root):
    try:
        from .. import sonar as SQ
        last = SQ.last(rid)
        out = {"available": bool(last), "last": last, "branch": branch}
        if root:
            out["cloud"] = _safe(lambda: SQ.cloud(root), None)
        return out
    except Exception:
        return {"available": False, "why": "SonarQube isn't configured"}


def _docker_for_root(root):
    st = _safe(docker.status)
    if not st.get("available"):
        return {"available": False, "why": st.get("why") or "Docker isn't running", "containers": []}
    data = _safe(lambda: docker.containers(all=True), {"containers": []})
    containers = []
    for c in data.get("containers", []):
        wd = c.get("working_dir")
        if not wd:
            continue
        wd = os.path.realpath(wd)
        if wd == os.path.realpath(root) or wd.startswith(os.path.realpath(root) + os.sep):
            containers.append(c)
        elif os.path.realpath(root).startswith(wd + os.sep):
            containers.append(c)
    stats = _safe(lambda: docker.stats(), {"stats": []})
    by_name = {s["name"]: s for s in stats.get("stats", [])}
    for c in containers:
        c["stats"] = by_name.get(c["name"])
    return {"available": True, "containers": containers, "count": len(containers)}


def share_item(item_id, channel="slack"):
    """Return a manual share payload. Does not post anything."""
    from .. import brain as B
    item = B.get(item_id)
    if not item:
        raise share.Invalid("knowledge item not found")
    return share.payload(item, channel)


def open_share(item_id, channel="slack"):
    """Open the user's Slack/Teams app/web composer with the text; the user presses send."""
    payload = share_item(item_id, channel)
    url = payload.get("url")
    if not url:
        raise share.Invalid("no share URL for that channel")
    try:
        import webbrowser
        webbrowser.open(url)
    except Exception:
        pass
    return payload
