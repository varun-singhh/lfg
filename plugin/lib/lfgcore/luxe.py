"""LFG Luxe: the one-click finishing moves of the Luxe editor. Where the branch stands (changes, commits ahead of
the base, its pull request), an AI-written commit message or PR description, Commit, and Create PR.

Commit is a local write the user clicked. Create PR pushes the branch and opens a pull request on GitHub: an
external write, so the page shows the exact title and description and the user confirms them first. Nothing here
runs on its own.
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import time

from . import common as C
from . import editor as E

DIFF_MAX = 120000


class Invalid(ValueError):
    pass


def _git(root, *args, timeout=60):
    p = subprocess.run(["git", *args], cwd=root, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       timeout=timeout)
    return p.returncode, (p.stdout or "").strip(), (p.stderr or "").strip()


def _ok(root, *args, timeout=60):
    code, out, err = _git(root, *args, timeout=timeout)
    if code != 0:
        raise Invalid((err or out or "git %s failed" % args[0]).splitlines()[-1][:300])
    return out


def _root(root):
    if not root or not os.path.isdir(root):
        raise Invalid("LFG doesn't know where this project is on disk")
    if not E.is_repo(root):
        raise Invalid("this project isn't a git repository")
    return root


def base_branch(root):
    """The branch pull requests go into: origin's default branch, else main or master."""
    code, out, _ = _git(root, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")
    if code == 0 and out.startswith("origin/"):
        return out[len("origin/"):]
    for name in ("main", "master"):
        if _git(root, "rev-parse", "--verify", "--quiet", name)[0] == 0:
            return name
    return "main"


_STATE_CACHE = {}   # realpath -> (at, state); the Changes panel polls, so don't re-run git for every poll
_STATE_TTL = 2.0
_STATE_LOCK = __import__("threading").RLock()


def state(root, fresh=False, rid=""):
    """Where the branch stands, for the Ship panel: branch, base, changed files, commits ahead, upstream, PR.

    Cached for a moment (the UI polls every few seconds, and each uncached call is several git processes plus
    a gh lookup). `fresh=True` is the refresh button: recompute and replace the cached answer."""
    key = (os.path.realpath(root) if root and os.path.isdir(root) else str(root), rid or "")
    now = time.time()
    if not fresh:
        hit = _STATE_CACHE.get(key)
        if hit and now - hit[0] < _STATE_TTL:
            return dict(hit[1])
    with _STATE_LOCK:
        if not fresh:
            hit = _STATE_CACHE.get(key)
            if hit and now - hit[0] < _STATE_TTL:
                return dict(hit[1])
        out = _state_now(root, rid)
        _STATE_CACHE[key] = (time.time(), out)
        if len(_STATE_CACHE) > 30:
            for k in sorted(_STATE_CACHE, key=lambda k: _STATE_CACHE[k][0])[:10]:
                _STATE_CACHE.pop(k, None)
        return dict(out)


def _state_now(root, rid=""):
    root = _root(root)
    branch = _git(root, "rev-parse", "--abbrev-ref", "HEAD")[1]
    base = base_branch(root)
    st = E.status_map(root)
    counts = {"changed": len(st), "untracked": sum(1 for v in st.values() if v == "U")}
    adds = dels = 0
    code, out, _ = _git(root, "diff", "HEAD", "--numstat")
    if code == 0:
        for line in out.splitlines():
            a, d, *_ = (line.split("\t") + ["", ""])[:3]
            adds += int(a) if a.isdigit() else 0
            dels += int(d) if d.isdigit() else 0
    ahead = 0
    ref = "origin/" + base if _git(root, "rev-parse", "--verify", "--quiet", "origin/" + base)[0] == 0 else base
    if branch != base:
        code, out, _ = _git(root, "rev-list", "--count", "%s..HEAD" % ref)
        ahead = int(out) if code == 0 and out.isdigit() else 0
    code, upstream, _ = _git(root, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}")
    unpushed = 0
    if code == 0:
        c2, out, _ = _git(root, "rev-list", "--count", "@{u}..HEAD")
        unpushed = int(out) if c2 == 0 and out.isdigit() else 0
    remote = _git(root, "remote", "get-url", "origin")[1]
    files = [{"path": p, "status": s} for p, s in sorted(st.items())][:400]
    return {"branch": branch, "base": base, "on_base": branch == base, "files": files, "counts": counts,
            "adds": adds, "dels": dels, "ahead": ahead, "upstream": upstream if code == 0 else "",
            "unpushed": unpushed, "github": "github.com" in remote, "gh": bool(shutil.which("gh")),
            "packet": packet(rid) if rid else packet(""),
            "pr": E.pr_for(root, branch) if branch != base else None}


def _diff(root, limit=DIFF_MAX):
    """What a commit or PR would carry: uncommitted changes, plus the branch's commits since the base."""
    parts = []
    code, out, _ = _git(root, "diff", "HEAD")
    if code == 0 and out:
        parts.append(out)
    untracked = [p for p, s in E.status_map(root).items() if s == "U"][:50]
    if untracked:
        parts.append("New files: " + ", ".join(untracked))
    base = base_branch(root)
    branch = _git(root, "rev-parse", "--abbrev-ref", "HEAD")[1]
    if branch != base:
        code, log, _ = _git(root, "log", "--oneline", "%s..HEAD" % base)
        if code == 0 and log:
            parts.append("Commits on this branch:\n" + log)
            code, out, _ = _git(root, "diff", "%s...HEAD" % base)
            if code == 0:
                parts.append(out)
    return "\n\n".join(parts)[:limit]


def _fallback(root, kind):
    st = E.status_map(root)
    names = [os.path.basename(p) for p in sorted(st)][:4]
    title = ("Update " + ", ".join(names)) if names else "Update"
    if len(st) > 4:
        title += " and %d more" % (len(st) - 4)
    body = "" if kind == "commit" else "## Changes\n\n" + "\n".join("- `%s`" % p for p in sorted(st)[:40])
    return {"title": title[:72], "body": body, "by": "LFG"}


def draft(root, kind="commit", hint=""):
    """A commit message (kind "commit") or a PR title and description (kind "pr") written by Claude from the diff.
    Read-only: one short reply from a small model. Without Claude Code, a plain summary of the files."""
    root = _root(root)
    diff = _diff(root)
    if not diff.strip():
        raise Invalid("there are no changes to describe")
    exe = C.which("claude")
    if not exe:
        return _fallback(root, kind)
    ask = ("Write a git commit message for this change: a subject line in the imperative, at most 72 characters, "
           "and a short body only if the change needs explaining." if kind == "commit" else
           "Write a GitHub pull request for this change: a title (at most 72 characters) and a description in "
           "Markdown with a short summary, a list of the changes, and how it was tested if the diff shows it.")
    prompt = ("%s Reply with only JSON: {\"title\": \"...\", \"body\": \"...\"}. %s\n\n%s"
              % (ask, ("The author says: " + str(hint)[:500]) if hint else "", diff))
    from . import prreview as PR
    env, _via = PR._child_env(root)
    try:
        p = subprocess.run([exe, "-p", "--model", "haiku", "--output-format", "json", "--max-turns", "1",
                            "--disallowedTools", "Bash,Edit,Write,NotebookEdit"], input=prompt, cwd=root, env=env,
                           text=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=120)
        text = (json.loads(p.stdout or "{}") or {}).get("result") or ""
        m = re.search(r"\{.*\}", text, re.S)
        got = json.loads(m.group(0)) if m else {}
        title = " ".join(str(got.get("title") or "").split())[:100]
        if title:
            return {"title": title, "body": str(got.get("body") or "").strip()[:20000], "by": "Claude"}
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return _fallback(root, kind)


# ---------------------------------------------------------------- the ship packet
# /lfg:ship writes COMMIT_MSG.md and PR_BODY.md in the current run folder (usually ~/.lfg/runs/<repo>/<run>,
# outside the repo, so they can never be committed). Luxe reads them instead of asking AI every time.

def packet(rid, root=None):
    """{commit_msg, pr_body, commit_title, pr_title, run, source}: the run's ship packet, read from disk.
    Never generated here: /lfg:ship writes it. Empty strings when the run hasn't shipped yet."""
    run = C.current_run(rid) if rid else None
    out = {"commit_msg": "", "pr_body": "", "commit_title": "", "pr_title": "", "run": "", "source": ""}
    if not run:
        return out
    commit = C.read_text(os.path.join(run, "COMMIT_MSG.md")).strip()
    pr = C.read_text(os.path.join(run, "PR_BODY.md")).strip()
    if not commit and not pr:
        return out
    out["run"] = os.path.basename(run)
    out["source"] = "packet"
    out["commit_msg"] = commit
    out["pr_body"] = pr
    out["commit_title"] = commit.splitlines()[0].strip() if commit else ""
    out["pr_title"] = (pr.splitlines()[0].lstrip("# ").strip() if pr else "") or out["commit_title"]
    return out


def draft_session(rid, root, kind="commit"):
    """Start a hidden Claude session that writes a commit message or PR body. It is marked hidden so it never
    mixes with the sessions you work in; the sheet polls it and shows the text. The user can open it from the
    sheet's "open session" if they want to see the conversation."""
    root = _root(root)
    from . import claudesess as CS
    from . import ui as UI
    ask = ("Write a git commit message for this change: a subject line in the imperative, at most 72 characters, "
           "and a short body only if the change needs explaining." if kind == "commit" else
           "Write a GitHub pull request for this change: a title (at most 72 characters) and a description in "
           "Markdown with a short summary, a list of the changes, and how it was tested if the diff shows it.")
    diff = _diff(root)
    if not diff.strip():
        raise Invalid("there are no changes to describe")
    text = ("%s\n\nReply with only JSON: {\"title\": \"...\", \"body\": \"...\"}.\n\n%s" % (ask, diff))
    title = "Write commit message" if kind == "commit" else "Write PR description"
    r = CS.start(rid, root, text, None, "default", title=title)
    UI._sess_meta_set({"id": r["id"], "hidden": True})
    return {"id": r["id"], "kind": kind}


def packet_exclude_paths(rid):
    """Files in a run folder can live inside a repo for other setups; they must never be staged by Luxe."""
    run = C.current_run(rid) if rid else None
    if not run:
        return []
    return [os.path.join(run, "COMMIT_MSG.md"), os.path.join(run, "PR_BODY.md")]


def _stage_all(root, rid):
    """git add -A, then unstage any ship-packet file that lives in this checkout (a repo-local run folder)."""
    _ok(root, "add", "-A")
    for path in packet_exclude_paths(rid):
        if os.path.isfile(path) and os.path.commonpath([os.path.realpath(root)]) == os.path.commonpath(
                [os.path.realpath(root), os.path.realpath(os.path.dirname(path))]):
            rel = os.path.relpath(path, root)
            _git(root, "reset", "-q", "--", rel)


def _slug(text):
    s = re.sub(r"[^a-z0-9]+", "-", str(text or "").lower()).strip("-")[:40].strip("-")
    return s or "change"


def commit(root, title, body="", rid=""):
    """Commit every change in the checkout (the user clicked Commit with this message).

    Luxe passes the run's COMMIT_MSG.md when it exists; the committed message is exactly what the sheet shows.
    Packet files in a repo-local run folder are unstaged first, so they never ride along."""
    root = _root(root)
    title = " ".join(str(title or "").split())
    if not title:
        raise Invalid("write a commit message first")
    if not E.status_map(root):
        raise Invalid("there's nothing to commit")
    _stage_all(root, rid)
    if _git(root, "diff", "--cached", "--quiet")[0] == 0:
        raise Invalid("there's nothing to commit (the run's packet files are kept out of commits)")
    msg = title + ("\n\n" + str(body).strip() if str(body or "").strip() else "")
    fd, path = tempfile.mkstemp(prefix="lfg-commit-", suffix=".txt")
    try:
        with os.fdopen(fd, "w") as fh:
            fh.write(msg + "\n")
        _ok(root, "commit", "-F", path)
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass
    return {"committed": True, "sha": _ok(root, "rev-parse", "--short", "HEAD"), "title": title}


def create_pr(root, title, body="", draft_pr=False, branch="", rid=""):
    """The user confirmed this exact title and description: put the work on its own branch if it's on the base,
    commit what's uncommitted, push the branch, and open the pull request with gh."""
    root = _root(root)
    title = " ".join(str(title or "").split())
    if not title:
        raise Invalid("write a title first")
    gh = shutil.which("gh")
    if not gh:
        raise Invalid("install the GitHub CLI (gh) and run `gh auth login` to open pull requests")
    base = base_branch(root)
    current = _git(root, "rev-parse", "--abbrev-ref", "HEAD")[1]
    steps = []
    if current == base:
        name = str(branch or "").strip() or "lfg/" + _slug(title)
        if not re.match(r"^[A-Za-z0-9._/-]{1,100}$", name) or ".." in name:
            raise Invalid("that isn't a usable branch name")
        _ok(root, "switch", "-c", name)
        current = name
        steps.append("Made branch %s" % name)
    if E.status_map(root):
        commit(root, title, body, rid=rid)
        steps.append("Committed the changes")
    if _git(root, "rev-list", "--count", "%s..HEAD" % base)[1] in ("", "0"):
        raise Invalid("this branch has no commits beyond %s yet" % base)
    _ok(root, "push", "-u", "origin", "HEAD", timeout=180)
    steps.append("Pushed %s" % current)
    fd, body_path = tempfile.mkstemp(prefix="lfg-pr-body-", suffix=".md")
    with os.fdopen(fd, "w") as fh:
        fh.write(str(body or ""))
    argv = [gh, "pr", "create", "--title", title, "--body-file", body_path, "--base", base, "--head", current]
    if draft_pr:
        argv.append("--draft")
    try:
        p = subprocess.run(argv, cwd=root, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120)
    finally:
        try:
            os.unlink(body_path)
        except OSError:
            pass
    if p.returncode != 0:
        err = (p.stderr or p.stdout or "").strip()
        if "already exists" in err:
            m = re.search(r"https://\S+/pull/\d+", err)
            return {"url": m.group(0) if m else "", "existing": True, "steps": steps, "branch": current}
        raise Invalid("GitHub didn't open the pull request: " + (err.splitlines() or ["unknown error"])[-1][:300])
    url = (re.findall(r"https://\S+/pull/\d+", p.stdout or "") or [""])[-1]
    E._PR_CACHE.clear()
    steps.append("Opened the pull request")
    return {"url": url, "steps": steps, "branch": current}
