"""GitHub integrations: PRs (existing) plus Actions workflow runs for a branch/PR/SHA.

Read-only. `gh` uses the user's existing sign-in. Re-running failed jobs is a separate confirmed action.
"""
import json

from .. import common as C


class Invalid(ValueError):
    pass


def _gh(root, *args, timeout=60):
    if not C.which("gh"):
        raise Invalid("the GitHub CLI (gh) isn't installed")
    return C.run(["gh", *args], cwd=root, timeout=timeout)


def _json(cp, what):
    if cp.returncode:
        err = (cp.stderr or cp.stdout or "").strip()
        raise Invalid(err[-400:] or "%s failed" % what)
    try:
        return json.loads(cp.stdout or "[]")
    except ValueError:
        raise Invalid("%s returned something unexpected" % what) from None


def status(root):
    cp = _gh(root, "auth", "status", timeout=20)
    return {"available": cp.returncode == 0,
            "why": "" if cp.returncode == 0 else "gh isn't signed in: run `gh auth login`",
            "repo": repo_info(root) if cp.returncode == 0 else None}


def repo_info(root):
    cp = _gh(root, "repo", "view", "--json", "nameWithOwner,url,defaultBranchRef", timeout=30)
    if cp.returncode:
        return None
    d = _json(cp, "repo view")
    return {"name": d.get("nameWithOwner"), "url": d.get("url"),
            "default_branch": (d.get("defaultBranchRef") or {}).get("name")}


def actions(root, branch="", pr=None, sha="", limit=20):
    """Workflow runs for a branch, PR's head, or commit. Empty list when Actions isn't used."""
    fields = "databaseId,name,status,conclusion,headBranch,headSha,event,createdAt,updatedAt,url,workflowName"
    args = ["run", "list", "--json", fields, "--limit", str(max(1, min(int(limit or 20), 100)))]
    if branch:
        args += ["--branch", branch]
    cp = _gh(root, *args, timeout=45)
    runs = _json(cp, "Actions")
    if sha:
        runs = [r for r in runs if str(r.get("headSha") or "").startswith(str(sha)[:12])]
    if pr:
        runs = [r for r in runs if str(r.get("headSha") or "").startswith(str(pr.get("headSha") or "")[:12])]
    return {"runs": runs, "count": len(runs)}


def run_jobs(root, run_id):
    cp = _gh(root, "run", "view", str(run_id), "--json", "jobs,status,conclusion,name,url", timeout=45)
    d = _json(cp, "run view")
    return {"run": d, "jobs": d.get("jobs") or []}


def job_log(root, job_id, tail=200):
    cp = _gh(root, "run", "view", "--job", str(job_id), "--log", timeout=90)
    if cp.returncode:
        raise Invalid((cp.stderr or cp.stdout or "couldn't read the job log")[-400:])
    lines = (cp.stdout or "").splitlines()
    return {"lines": lines[-max(1, min(int(tail or 200), 2000)):], "total": len(lines)}


def checks_for_sha(root, sha):
    """Combined check runs for a commit (GitHub's own view: tests, Actions, other apps)."""
    cp = _gh(root, "api", "repos/{owner}/{repo}/commits/%s/check-runs" % sha, "--paginate", timeout=45)
    d = _json(cp, "check runs")
    return {"check_runs": d.get("check_runs", []) if isinstance(d, dict) else []}


def rerun_failed(root, run_id, confirmed=False):
    """External write: reruns failed jobs. Requires confirmed=True from the UI's explicit dialog."""
    if not confirmed:
        raise Invalid("confirmation required")
    cp = _gh(root, "run", "rerun", str(run_id), "--failed", timeout=45)
    if cp.returncode:
        raise Invalid((cp.stderr or cp.stdout or "couldn't rerun").strip()[-400:])
    return {"started": True, "run_id": run_id}
