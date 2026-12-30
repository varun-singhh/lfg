"""LFG Flow Builder: local, versioned, executable workflow DAGs.

A workflow is a JSON directed acyclic graph, stored user-wide (~/.lfg/workflows/<id>.json) or per repo
(~/.lfg/workflows/repos/<rid>/<id>.json). Nodes are triggers (manual, issue, schedule), agent sessions,
human approvals, tests, reviews, git/CI/docker/deploy steps, HTTP calls, notifications, decisions,
parallel fan-outs, subflows and an end marker. Edges carry a condition ("success"/"failure"/"always")
and only matching edges are followed.

Runs persist in ~/.lfg/workflow-runs/<run_id>.json and execute in a daemon thread per run. A run may
pause on a human/confirmation node (resume_run) and can be stopped (cancel_run), which ends the Claude
sessions it started. Nothing imports ui. Optional integrations (Claude, gh, docker) are imported lazily
and fail soft: a missing tool becomes a skipped/failed node, never an exception that escapes the engine.
Secrets are never written to run files or logs.
"""
import datetime
import importlib.util
import os
import re
import shlex
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from . import common as C

VERSION = 1
NODE_TYPES = ("trigger.manual", "trigger.issue", "trigger.schedule", "agent", "human", "test", "review",
              "git.commit", "git.pr", "ci", "docker", "deploy", "http", "notify", "subflow", "decision",
              "parallel", "end")
EDGE_ON = ("success", "failure", "always")
TERMINAL = ("done", "failed", "skipped", "cancelled")
RUN_TERMINAL = ("done", "failed", "cancelled")
HEAVY = ("agent", "test", "review", "git.commit", "git.pr", "ci", "docker", "deploy", "http", "subflow")
NODE_ID_OK = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
SECRET_KEY = re.compile(r"token|secret|password|passwd|api[_-]?key|auth|signature", re.I)
MAX_OUTPUT, MAX_LOG = 20000, 400
_LOCK = threading.RLock()
RUNNING = {}  # run_id -> live context (thread, cancel event, sessions...). Tests inspect this.


class Invalid(ValueError):
    """A workflow can't be saved/run. `problems` is the list of reasons."""
    def __init__(self, problems):
        self.problems = [problems] if isinstance(problems, str) else list(problems or [])
        super().__init__("; ".join(self.problems) or "invalid workflow")


class _Cancelled(Exception):
    pass


class _Rejected(Exception):
    pass


# ---------------------------------------------------------------- workflows on disk
def _clean_id(value):
    s = str(value or "").strip()
    return s if re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$", s) else ""


def _rid(repo):
    """A repo id for a repo id, or for a checkout path."""
    if not repo:
        return ""
    if os.path.isdir(str(repo)):
        try:
            return C.repo_id(repo)
        except Exception:
            return ""
    return _clean_id(repo)


def _workflow_path(wid, rid="", scope="global"):
    wid = _clean_id(wid)
    if not wid:
        raise Invalid("bad workflow id")
    if scope != "repo":
        return C.lfg_path("workflows", wid + ".json")
    if not _rid(rid):
        raise Invalid("a repo-scoped workflow needs a repo")
    return C.lfg_path("workflows", "repos", _rid(rid), wid + ".json")


def _repo_dirs(rid=""):
    """Repo workflow folders to search: this repo's, or every repo's."""
    base = C.lfg_path("workflows", "repos")
    try:
        names = [rid] if rid else sorted(os.listdir(base))
        return [os.path.join(base, n) for n in names]
    except OSError:
        return []


def new_workflow(name="Untitled workflow", scope="global", repo="", nodes=None, edges=None, settings=None):
    """A fresh workflow dict with an id and timestamps (not saved yet)."""
    now = C.now_iso()
    return {"v": VERSION, "id": uuid.uuid4().hex, "name": str(name or "Untitled workflow"),
            "description": "", "scope": scope if scope in ("repo", "global") else "global",
            "repo": _rid(repo) if scope == "repo" else "", "created": now, "updated": now,
            "nodes": list(nodes or []), "edges": list(edges or []),
            "settings": dict({"max_parallel": 2, "stop_on_fail": True, "concurrency": 1}, **(settings or {})),
            "tags": []}


def save_workflow(wf, repo=None):
    """Validate and atomically write a workflow. Returns the stored dict."""
    if not isinstance(wf, dict):
        raise Invalid("a workflow must be an object")
    wf = dict(wf)
    wf["v"] = VERSION
    wf["id"] = _clean_id(wf.get("id")) or uuid.uuid4().hex
    wf["scope"] = wf.get("scope") if wf.get("scope") in ("repo", "global") else "global"
    if wf["scope"] == "repo":
        wf["repo"] = _rid(wf.get("repo") or repo)
        if not wf["repo"]:
            raise Invalid("a repo-scoped workflow needs a repo")
    else:
        wf["repo"] = ""
    validate(wf)
    wf.setdefault("created", C.now_iso())
    wf["updated"] = C.now_iso()
    wf.setdefault("settings", {"max_parallel": 2, "stop_on_fail": True, "concurrency": 1})
    wf.setdefault("tags", [])
    C.write_json(_workflow_path(wf["id"], wf["repo"], wf["scope"]), wf)
    return wf


def load_workflow(workflow_id, repo=None):
    """The workflow dict, or None. `repo` may be a repo id or a checkout path."""
    wid, rid = _clean_id(workflow_id), _rid(repo)
    if not wid:
        return None
    paths = ([_workflow_path(wid, rid, "repo")] if rid else []) + [_workflow_path(wid)]
    if not rid:
        paths += [os.path.join(d, wid + ".json") for d in _repo_dirs()]
    for path in paths:
        data = C.read_json(path)
        if isinstance(data, dict):
            return data
    return None


def delete_workflow(workflow_id, repo=None):
    """Delete a saved workflow. Returns True when a file was removed."""
    wid, rid = _clean_id(workflow_id), _rid(repo)
    if not wid:
        return False
    paths = ([_workflow_path(wid, rid, "repo")] if rid else []) + [_workflow_path(wid)]
    if not rid:
        paths += [os.path.join(d, wid + ".json") for d in _repo_dirs()]
    gone = False
    for path in paths:
        try:
            os.unlink(path)
            gone = True
        except OSError:
            pass
    return gone


def list_workflows(repo=None):
    """Saved workflows, newest first: global ones plus this repo's (or every repo's)."""
    base = C.lfg_path("workflows")
    paths = []
    try:
        paths = [os.path.join(base, n) for n in os.listdir(base) if n.endswith(".json")]
    except OSError:
        pass
    for d in _repo_dirs(_rid(repo)):
        try:
            paths += [os.path.join(d, n) for n in os.listdir(d) if n.endswith(".json")]
        except OSError:
            pass
    out = [w for w in (C.read_json(p) for p in paths) if isinstance(w, dict)]
    out.sort(key=lambda w: w.get("updated") or w.get("created") or "", reverse=True)
    return out


save, load, delete = save_workflow, load_workflow, delete_workflow


# ---------------------------------------------------------------- validation
def _graph(wf):
    """Topological order and {node: [(pred, on), ...]}. Raises Invalid on cycles."""
    ids = [n["id"] for n in wf.get("nodes") or [] if isinstance(n, dict) and n.get("id")]
    known = set(ids)
    preds = {nid: [] for nid in ids}
    succ = {nid: [] for nid in ids}
    for e in wf.get("edges") or []:
        if not isinstance(e, dict):
            continue
        a, b = e.get("from"), e.get("to")
        if a in known and b in known:
            preds[b].append((a, e.get("on") if e.get("on") in EDGE_ON else "success"))
            succ[a].append(b)
    indeg = {nid: len(preds[nid]) for nid in ids}
    queue = [nid for nid in ids if not indeg[nid]]
    order = []
    while queue:
        nid = queue.pop(0)
        order.append(nid)
        for nxt in succ[nid]:
            indeg[nxt] -= 1
            if not indeg[nxt]:
                queue.append(nxt)
    if len(order) != len(ids):
        raise Invalid(["edges must not form cycles"])
    return order, preds


def _url_problem(url):
    """'' when a workflow HTTP URL is safe to call, else why not (no secrets in URLs)."""
    try:
        u = urllib.parse.urlsplit(str(url or ""))
    except ValueError:
        return "bad url"
    if u.scheme not in ("http", "https") or not u.hostname:
        return "only http/https URLs are allowed"
    if u.username or u.password:
        return "put credentials in a header, not the URL"
    if SECRET_KEY.search(u.query or "") or SECRET_KEY.search(u.fragment or ""):
        return "this URL looks like it carries a secret"
    return ""


def validate(wf):
    """Raise Invalid with every problem found; return True for a runnable workflow."""
    if not isinstance(wf, dict):
        raise Invalid("a workflow must be an object")
    problems = []
    if wf.get("v", VERSION) != VERSION:
        problems.append("unsupported workflow version %r" % (wf.get("v"),))
    nodes = wf.get("nodes")
    if not isinstance(nodes, list):
        raise Invalid(["nodes must be a list"])
    ids, seen = [], set()
    for i, node in enumerate(nodes):
        if not isinstance(node, dict):
            problems.append("node %d isn't an object" % (i + 1))
            continue
        nid = node.get("id")
        if not isinstance(nid, str) or not NODE_ID_OK.match(nid):
            problems.append("bad node id %r" % (nid,))
        elif nid in seen:
            problems.append("duplicate node id %r" % nid)
        else:
            seen.add(nid)
            ids.append(nid)
        ntype = node.get("type")
        if ntype not in NODE_TYPES:
            problems.append("node %s has unknown type %r" % (nid or i + 1, ntype))
        cfg = node.get("config") if isinstance(node.get("config"), dict) else {}
        # An empty title means "use the run's PR_BODY.md (/lfg:ship writes it); validation happens at run time
        # when that packet is missing."
        if ntype == "deploy" and not str(cfg.get("command") or "").strip():
            problems.append("node %s (deploy) needs a command" % nid)
        if ntype == "http":
            if not str(cfg.get("url") or "").strip():
                problems.append("node %s (http) needs a url" % nid)
            else:
                why = _url_problem(str(cfg.get("url")).strip())
                if why:
                    problems.append("node %s (http): %s" % (nid, why))
    known = set(ids)
    for e in wf.get("edges") or []:
        if not isinstance(e, dict):
            problems.append("an edge isn't an object")
            continue
        if e.get("from") not in known:
            problems.append("edge from missing node %r" % (e.get("from"),))
        if e.get("to") not in known:
            problems.append("edge to missing node %r" % (e.get("to"),))
        if e.get("on", "success") not in EDGE_ON:
            problems.append("edge %s -> %s has bad condition %r" % (e.get("from"), e.get("to"), e.get("on")))
    if ids:
        try:
            _graph(wf)
        except Invalid as e:
            problems.extend(p for p in e.problems if p not in problems)
    if problems:
        raise Invalid(problems)
    return True


# ---------------------------------------------------------------- templates + schedule
def _text(value):
    return "" if value is None else str(value)


def render(text, ctx):
    """Fill {{input}}, {{params.foo}}, {{nodes.<id>.output}}, {{issue}}, {{repo}}, {{branch}}.

    Unknown references become an empty string. Never raises on odd input."""
    ctx = ctx if isinstance(ctx, dict) else {}
    params = ctx.get("params") if isinstance(ctx.get("params"), dict) else {}
    nodes = ctx.get("nodes") if isinstance(ctx.get("nodes"), dict) else {}

    def one(match):
        key = (match.group(1) or "").strip()
        if key in ("input", "issue", "repo", "branch"):
            return _text(ctx.get(key))
        if key.startswith("params."):
            return _text(params.get(key[7:]))
        if key.startswith("nodes."):
            nid, _, field = key[6:].partition(".")
            node = nodes.get(nid) if isinstance(nodes.get(nid), dict) else {}
            return _text(node.get(field or "output"))
        return ""
    return re.sub(r"\{\{([^{}]*)\}\}", one, str(text or ""))


def _cron_field(expr, low, high, value):
    for part in str(expr or "").split(","):
        part = part.strip()
        if not part:
            continue
        step = 1
        if "/" in part:
            part, _, step_s = part.partition("/")
            try:
                step = max(1, int(step_s))
            except ValueError:
                return False
        if part == "*":
            start, end = low, high
        elif "-" in part:
            a, _, b = part.partition("-")
            try:
                start, end = int(a), int(b)
            except ValueError:
                return False
        else:
            try:
                start = end = int(part)
            except ValueError:
                return False
        if start <= value <= end and (value - start) % step == 0:
            return True
    return False


def _cron_match(cron, now):
    parts = str(cron or "").split()
    if len(parts) != 5:
        return False
    minute, hour, dom, month, dow = parts
    cron_dow = (now.weekday() + 1) % 7  # cron: 0/7 = Sunday; Python weekday(): Monday = 0
    dom_ok = _cron_field(dom, 1, 31, now.day)
    dow_ok = _cron_field(dow, 0, 7, cron_dow) or (cron_dow == 0 and _cron_field(dow, 0, 7, 7))
    dom_star, dow_star = dom.strip() == "*", dow.strip() == "*"
    if dom_star and dow_star:
        day_ok = True
    elif dom_star:
        day_ok = dow_ok
    elif dow_star:
        day_ok = dom_ok
    else:  # classic cron: when both are restricted, either one matching is enough
        day_ok = dom_ok or dow_ok
    return (_cron_field(minute, 0, 59, now.minute) and _cron_field(hour, 0, 23, now.hour)
            and _cron_field(month, 1, 12, now.month) and day_ok)


def schedule_due(wf, now=None):
    """True when any trigger.schedule cron matches `now` (datetime/epoch; default: now).
    Answers the question only; nothing installs a scheduler."""
    if isinstance(now, (int, float)):
        now = datetime.datetime.fromtimestamp(now)
    now = now or datetime.datetime.now()
    for node in (wf or {}).get("nodes") or []:
        if isinstance(node, dict) and node.get("type") == "trigger.schedule":
            if _cron_match((node.get("config") or {}).get("cron"), now):
                return True
    return False


# ---------------------------------------------------------------- run files
def _run_path(run_id):
    return C.lfg_path("workflow-runs", _clean_id(run_id) + ".json")


def _redact(params):
    return {k: ("***" if SECRET_KEY.search(str(k)) else v) for k, v in (params or {}).items()}


def _public_run(run):
    return dict(run, params=_redact(run.get("params") or {}))


def _persist(rctx):
    """Write the run file. Caller holds _LOCK."""
    if rctx.get("deleted"):
        return
    rctx["run"]["updated"] = C.now_iso()
    C.write_json(_run_path(rctx["run"]["id"]), _public_run(rctx["run"]))


def _log(rctx, node_id, event, detail=""):
    with _LOCK:
        log = rctx["run"].setdefault("log", [])
        log.append({"at": C.now_iso(), "node": node_id or "", "event": str(event)[:80],
                    "detail": str(detail or "")[:500]})
        del log[:-MAX_LOG]
        _persist(rctx)


def _set_node(rctx, node_id, **fields):
    """Update one node's state and persist. A cancelled node never changes again."""
    with _LOCK:
        node = rctx["run"]["nodes"].get(node_id)
        if not node or (node.get("status") == "cancelled" and fields.get("status") != "cancelled"):
            return False
        node.update(fields)
        _persist(rctx)
        return True


def get_run(run_id):
    data = C.read_json(_run_path(run_id))
    return data if isinstance(data, dict) else None


def running_run_ids():
    """Run ids this process is executing right now (for tests and the UI)."""
    return list(RUNNING)


def list_runs(workflow_id=None, limit=20):
    try:
        names = [n for n in os.listdir(C.lfg_path("workflow-runs")) if n.endswith(".json")]
    except OSError:
        return []
    out = [r for r in (C.read_json(C.lfg_path("workflow-runs", n)) for n in names)
           if isinstance(r, dict) and (not workflow_id or r.get("workflow") == workflow_id)]
    out.sort(key=lambda r: r.get("started") or "", reverse=True)
    return out[:max(1, int(limit or 20))]


def tail_run(run_id, since=0):
    """{status, nodes, log[since:], waiting} for UI polling; None for an unknown run."""
    run = get_run(run_id)
    if not run:
        return None
    try:
        since = max(0, int(since or 0))
    except (TypeError, ValueError):
        since = 0
    return {"id": run.get("id"), "status": run.get("status"), "nodes": run.get("nodes") or {},
            "log": (run.get("log") or [])[since:], "waiting": run.get("waiting")}


# ---------------------------------------------------------------- run lifecycle
def _resolve_repo(wf, repo):
    """(repo id, checkout root) for a run, accepting either form for `repo`."""
    wf_repo = wf.get("repo")
    rid = _rid(wf_repo)
    root = os.path.abspath(str(wf_repo)) if wf_repo and os.path.isdir(str(wf_repo)) else ""
    if repo:
        if os.path.isdir(str(repo)):
            root, rid = os.path.abspath(str(repo)), _rid(repo) or rid
        else:
            rid = _rid(repo) or rid
    if not root and rid:
        try:
            from . import dash
            root = dash.repo_root(rid) or ""
        except Exception:
            root = ""
    return rid, root


def _branch(root):
    if not root or not os.path.isdir(root):
        return ""
    try:
        return C.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=root, timeout=10).stdout.strip()
    except Exception:
        return ""


def _issue_text(wf, params):
    if params.get("issue"):
        return str(params["issue"])
    for node in wf.get("nodes") or []:
        if isinstance(node, dict) and node.get("type") == "trigger.issue":
            cfg = node.get("config") or {}
            text = ": ".join(str(x).strip() for x in (cfg.get("issue"), cfg.get("title")) if str(x or "").strip())
            return (text + " " if text else "") + str(cfg.get("url") or "")
    return ""


def _node_state():
    return {"status": "pending", "started": "", "ended": "", "output": "", "error": "",
            "session": "", "exit": 0, "attempts": 0}


def start_run(workflow_id, params=None, repo=None):
    """Validate, persist and start a run in a daemon thread. Returns the run id."""
    wf = workflow_id if isinstance(workflow_id, dict) else load_workflow(workflow_id, repo)
    if not wf:
        raise Invalid(["workflow not found"])
    validate(wf)
    params = dict(params or {})
    rid, root = _resolve_repo(wf, repo)
    settings = wf.get("settings") or {}
    try:
        max_parallel = max(1, min(16, int(settings.get("max_parallel") or 2)))
    except (TypeError, ValueError):
        max_parallel = 2
    try:
        depth = max(0, int(params.get("_depth") or 0))
    except (TypeError, ValueError):
        depth = 0
    run_id = uuid.uuid4().hex
    order, preds = _graph(wf)
    run = {"id": run_id, "workflow": wf.get("id"), "name": wf.get("name") or "Workflow", "repo": rid,
           "root": root, "status": "running", "started": C.now_iso(), "updated": C.now_iso(),
           "params": params, "waiting": None, "log": [],
           "nodes": {n["id"]: _node_state() for n in wf.get("nodes") or []
                     if isinstance(n, dict) and n.get("id")}}
    rctx = {"id": run_id, "wf": wf, "run": run, "rid": rid, "root": root, "order": order, "preds": preds,
            "cancel": threading.Event(), "resume": threading.Event(), "resume_data": {}, "sessions": set(),
            "pause_lock": threading.Lock(), "sem": threading.Semaphore(max_parallel),
            "max_parallel": max_parallel, "stop_on_fail": settings.get("stop_on_fail", True) is not False,
            "issue": _issue_text(wf, params), "branch": _branch(root), "depth": depth}
    with _LOCK:
        C.write_json(_run_path(run_id), _public_run(run))
        RUNNING[run_id] = rctx
    thread = threading.Thread(target=_drive, args=(rctx,), name="lfg-wf-" + run_id[:8], daemon=True)
    rctx["thread"] = thread
    thread.start()
    return run_id


def cancel_run(run_id):
    """Stop a run: mark it cancelled, end its Claude sessions and join the driver."""
    rctx = RUNNING.get(run_id)
    if not rctx:
        run = get_run(run_id)
        if not run or run.get("status") in RUN_TERMINAL:
            return False
        with _LOCK:
            run["status"] = "cancelled"
            run["updated"] = C.now_iso()
            C.write_json(_run_path(run_id), run)
        return True
    rctx["cancel"].set()
    rctx["resume"].set()
    _cancel_remaining(rctx)
    thread = rctx.get("thread")
    if thread and thread is not threading.current_thread():
        thread.join(5)
    return True


def resume_run(run_id, choice="", confirm=False):
    """Answer a waiting human/confirmation node and let the run continue."""
    rctx = RUNNING.get(run_id)
    if not rctx:
        raise Invalid("this run isn't active any more")
    run = rctx["run"]
    if run.get("status") != "waiting" or not run.get("waiting"):
        raise Invalid("this run isn't waiting for anything")
    approved = bool(confirm) or str(choice or "").strip().lower() in ("approve", "approved", "confirm", "yes", "ok")
    rctx["resume_data"] = {"choice": str(choice or ""), "confirm": approved}
    rctx["resume"].clear()
    with _LOCK:
        run["waiting"] = None
        run["status"] = "running"
        _persist(rctx)
    rctx["resume"].set()
    return get_run(run_id)


def delete_run(run_id):
    """Cancel if active and remove the run file."""
    rctx = RUNNING.get(run_id)
    if rctx:
        rctx["deleted"] = True
        cancel_run(run_id)
    try:
        os.unlink(_run_path(run_id))
        return True
    except OSError:
        return False


def wait_run(run_id, timeout=30, interval=0.02):
    """Block until a run leaves running/waiting (or timeout). Returns the run."""
    end = time.time() + max(0.1, float(timeout))
    while time.time() < end:
        run = get_run(run_id)
        if run and run.get("status") in RUN_TERMINAL:
            return run
        time.sleep(interval)
    return get_run(run_id)


def _cancel_remaining(rctx):
    with _LOCK:
        run = rctx["run"]
        for node in run["nodes"].values():
            if node.get("status") in ("pending", "running", "waiting"):
                node.update(status="cancelled", ended=C.now_iso())
        run.update(waiting=None, status="cancelled")
        _persist(rctx)
    _stop_sessions(rctx)


def _stop_sessions(rctx):
    """End the Claude Code sessions this run started (idle sessions stay resumable)."""
    with _LOCK:
        sessions = list(rctx["sessions"])
    for sid in sessions:
        try:
            from . import claudesess as CS
            CS.live(sid).stop()
        except Exception:
            pass


def _edge_fires(state, cfg, on):
    if on == "always":
        return True
    route, status = state.get("route"), state.get("status")
    if route in ("success", "failure"):
        outcome = route
    elif status == "done":
        outcome = "success"
    elif status == "failed":
        outcome = "success" if (cfg or {}).get("continue_on_error") else "failure"
    else:
        return False
    return on == outcome


def _hard_failed(run, cfgs):
    return [nid for nid, n in run["nodes"].items()
            if n.get("status") == "failed" and not (cfgs.get(nid) or {}).get("continue_on_error")]


def _recovery_set(wf, failed_ids):
    """Nodes a failure handler may still reach: failure edges out, then any edges."""
    edges = [e for e in wf.get("edges") or [] if isinstance(e, dict)]
    seen, queue = set(), [e.get("to") for e in edges
                          if e.get("from") in failed_ids and e.get("on", "success") in ("failure", "always")]
    while queue:
        nid = queue.pop()
        if nid in seen:
            continue
        seen.add(nid)
        queue.extend(e.get("to") for e in edges if e.get("from") == nid)
    return seen


def _drive(rctx):
    """The run's scheduler: topological order, conditional edges, bounded parallelism."""
    wf, run = rctx["wf"], rctx["run"]
    order, preds = rctx["order"], rctx["preds"]
    cfgs = {n["id"]: n for n in wf.get("nodes") or [] if isinstance(n, dict) and n.get("id")}
    running, handled = {}, set()
    try:
        while True:
            if rctx["cancel"].is_set():
                _cancel_remaining(rctx)
                break
            new_failures = [nid for nid in _hard_failed(run, cfgs) if nid not in handled]
            if new_failures:
                handled.update(new_failures)
                if rctx["stop_on_fail"]:
                    rctx["recovery"] = _recovery_set(wf, set(_hard_failed(run, cfgs)))
            recovery = rctx.get("recovery")
            for nid in order:
                state = run["nodes"][nid]
                if state.get("status") != "pending":
                    continue
                incoming = preds.get(nid) or []
                if any(run["nodes"][p].get("status") not in TERMINAL for p, _ in incoming):
                    continue
                fires = not incoming or any(_edge_fires(run["nodes"][p], cfgs.get(p), on) for p, on in incoming)
                if not fires:
                    _set_node(rctx, nid, status="skipped", ended=C.now_iso())
                    _log(rctx, nid, "skipped", "no incoming edge fired")
                    continue
                if recovery is not None and nid not in recovery:
                    _set_node(rctx, nid, status="skipped", ended=C.now_iso())
                    _log(rctx, nid, "skipped", "stopped after a failed step")
                    continue
                thread = threading.Thread(target=_node_worker, args=(rctx, cfgs[nid]),
                                          name="lfg-wfn-" + nid[:12], daemon=True)
                running[nid] = thread
                # Claim the node before the thread runs: otherwise a slow thread would still look
                # "pending" here and the next pass would start it a second time.
                _set_node(rctx, nid, status="running", started=C.now_iso())
                thread.start()
            for nid, thread in list(running.items()):
                if not thread.is_alive():
                    running.pop(nid, None)
            if all(n.get("status") in TERMINAL for n in run["nodes"].values()):
                break
            if not running:
                pending = [nid for nid in order if run["nodes"][nid].get("status") == "pending"]
                if not pending:
                    break
                for nid in pending:  # defensive: unreachable after validation
                    _set_node(rctx, nid, status="skipped", ended=C.now_iso())
                continue
            time.sleep(0.02)
    except Exception as e:  # never leave a run stuck in "running"
        _log(rctx, "", "error", "engine: %s" % e)
        with _LOCK:
            for node in run["nodes"].values():
                if node.get("status") not in TERMINAL:
                    node.update(status="cancelled", ended=C.now_iso())
            run["status"] = "failed"
            _persist(rctx)
    finally:
        with _LOCK:
            if rctx["cancel"].is_set():
                run["status"] = "cancelled"
            elif _hard_failed(run, cfgs):
                run["status"] = "failed"
            else:
                run["status"] = "done"
            run["waiting"] = None
            _persist(rctx)
            RUNNING.pop(rctx["id"], None)
    _stop_sessions(rctx)


def _node_worker(rctx, node):
    nid = node["id"]
    try:
        retries = max(0, int(node.get("retries") or 0))
    except (TypeError, ValueError):
        retries = 0
    attempts = 0
    if rctx["cancel"].is_set():
        _set_node(rctx, nid, status="cancelled", ended=C.now_iso())
        return
    _set_node(rctx, nid, status="running", started=C.now_iso())
    while True:
        attempts += 1
        _set_node(rctx, nid, attempts=attempts)
        try:
            if rctx["cancel"].is_set():
                raise _Cancelled()
            if node.get("type") in HEAVY:
                with rctx["sem"]:
                    if rctx["cancel"].is_set():
                        raise _Cancelled()
                    status, output, fields = _dispatch(rctx, node)
            else:
                status, output, fields = _dispatch(rctx, node)
        except _Cancelled:
            _set_node(rctx, nid, status="cancelled", ended=C.now_iso())
            _log(rctx, nid, "cancelled")
            return
        except _Rejected as e:
            _set_node(rctx, nid, status="failed", error=str(e)[:500], ended=C.now_iso())
            _log(rctx, nid, "failed", str(e))
            return
        except Exception as e:
            if attempts <= retries and not rctx["cancel"].is_set():
                time.sleep(min(0.25 * attempts, 2.0))
                continue
            _set_node(rctx, nid, status="failed", error=_err(e), ended=C.now_iso())
            _log(rctx, nid, "failed", _err(e))
            return
        if rctx["cancel"].is_set():
            _set_node(rctx, nid, status="cancelled", ended=C.now_iso())
            _log(rctx, nid, "cancelled")
            return
        fields = dict(fields or {})
        fields.setdefault("output", _clip(output))
        if status == "failed" and attempts <= retries:
            time.sleep(min(0.25 * attempts, 2.0))
            continue
        _set_node(rctx, nid, status=status, ended=C.now_iso(), **fields)
        _log(rctx, nid, status, _clip(output, 200))
        return


def _err(exc, limit=500):
    return (str(exc) or exc.__class__.__name__)[-limit:]


def _clip(text, limit=MAX_OUTPUT):
    return str(text or "")[-limit:]


def _ctx_for(rctx):
    return {"input": rctx["run"]["params"].get("input") or rctx["run"]["params"].get("text") or "",
            "params": rctx["run"]["params"], "issue": rctx.get("issue") or "",
            "repo": rctx.get("root") or rctx.get("rid") or "", "branch": rctx.get("branch") or "",
            "nodes": {nid: {"output": n.get("output") or ""} for nid, n in rctx["run"]["nodes"].items()}}


def _node_prompt(node, rctx):
    cfg = node.get("config") or {}
    ctx = _ctx_for(rctx)
    return "\n\n".join(x for x in (render(cfg.get("prompt") or "", ctx).strip(),
                                   render((node.get("inputs") or {}).get("text") or "", ctx).strip()) if x)


def _wait_resume(rctx, node, kind, prompt, choices):
    """Pause this node until resume_run(); returns the resume data.
    Only one node pauses at a time: a second pause waits for the first to be answered."""
    with rctx["pause_lock"]:
        if rctx["cancel"].is_set():
            raise _Cancelled()
        rctx["resume"].clear()
        with _LOCK:
            rctx["run"]["nodes"][node["id"]].update(status="waiting")
            rctx["run"].update(status="waiting", waiting={"node": node["id"], "kind": kind,
                                                          "prompt": str(prompt or "")[:2000],
                                                          "choices": list(choices or [])})
            _persist(rctx)
        _log(rctx, node["id"], "waiting", "%s: %s" % (kind, str(prompt or "")[:200]))
        while not rctx["resume"].wait(0.1):
            if rctx["cancel"].is_set():
                raise _Cancelled()
        data = dict(rctx.get("resume_data") or {})
        rctx["resume_data"] = {}
        with _LOCK:
            if rctx["cancel"].is_set():
                raise _Cancelled()
            rctx["run"]["nodes"][node["id"]].update(status="running")
            rctx["run"].update(status="running", waiting=None)
            _persist(rctx)
        return data


def _confirmed(rctx, node, prompt):
    """Pause for confirmation unless the run params or node config already gave it."""
    if rctx["run"]["params"].get("confirm") is True or (node.get("config") or {}).get("confirmed") is True:
        return True
    data = _wait_resume(rctx, node, "confirm", prompt, ["Confirm", "Cancel"])
    if not data.get("confirm"):
        raise _Rejected("not confirmed")
    return True


# ---------------------------------------------------------------- node implementations
def _dispatch(rctx, node):
    """Run one node. Returns (status, output, extra node fields) or raises."""
    ntype = node.get("type")
    cfg = node.get("config") or {}
    ctx = _ctx_for(rctx)
    if ntype == "trigger.manual":
        return "done", "", {}
    if ntype == "trigger.issue":
        text = rctx.get("issue") or render(": ".join(str(x) for x in (cfg.get("issue"), cfg.get("title")) if x), ctx)
        rctx["issue"] = text
        return "done", text, {}
    if ntype == "trigger.schedule":
        return "done", str(cfg.get("cron") or ""), {}
    if ntype == "agent":
        result = _run_agent(node, rctx)
        if isinstance(result, dict):
            return "done", result.get("output") or "", {k: result[k] for k in ("session", "exit") if k in result}
        return "done", result or "", {}
    if ntype == "review":
        return "done", _run_review(node, rctx), {}
    if ntype in ("test", "git.commit", "git.pr", "ci", "docker", "deploy", "http", "notify", "subflow"):
        return {"test": _run_test, "git.commit": _git_commit, "git.pr": _git_pr, "ci": _ci,
                "docker": _docker, "deploy": _deploy, "http": _http, "notify": _notify,
                "subflow": _subflow}[ntype](rctx, node)
    if ntype == "human":
        data = _wait_resume(rctx, node, "human", cfg.get("prompt") or "Approve this step?",
                            cfg.get("choices") or ["Approve", "Reject"])
        choice = str(data.get("choice") or "").strip()
        if choice.lower() in ("reject", "no", "deny", "cancel", "stop"):
            raise _Rejected("rejected by the user")
        return "done", choice or "Approve", {}
    if ntype == "decision":
        return _decision(rctx, node)
    if ntype == "parallel":
        try:
            count = max(1, int(cfg.get("count") or 2))
        except (TypeError, ValueError):
            count = 2
        return "done", str(count), {}
    if ntype == "end":
        return "done", "", {}
    raise ValueError("unknown node type %r" % ntype)


def _decision(rctx, node):
    cfg = node.get("config") or {}
    ctx = _ctx_for(rctx)
    left = render(cfg.get("left") if "left" in cfg else cfg.get("expr"), ctx)
    right = render(cfg.get("right"), ctx)
    op = cfg.get("op") or ("empty" if not right else "==")
    if op == "==":
        ok = left == right
    elif op == "!=":
        ok = left != right
    elif op == "contains":
        ok = right in left
    elif op == "empty":
        ok = not left.strip()
    elif op == "not_empty":
        ok = bool(left.strip())
    else:
        raise ValueError("unknown decision operator %r" % op)
    return "done", "true" if ok else "false", {"route": "success" if ok else "failure"}


def _root_of(rctx):
    """The checkout this run works in, or raise."""
    root = rctx["root"]
    if not root or not os.path.isdir(root):
        raise RuntimeError("LFG doesn't know where this project is on disk")
    return root


def _timeout(node, default=1800):
    try:
        return max(30, int(node.get("timeout") or default))
    except (TypeError, ValueError):
        return default


def _tail(cp):
    return ((cp.stdout or "") + ("\n" + cp.stderr if cp.stderr else "")).strip()


def _run_agent(node, rctx):
    """Start a real Claude Code session and wait for its final answer.
    Patched by tests; may return a string or {"output", "session", "exit"}."""
    from . import claudesess as CS
    cfg = node.get("config") or {}
    root = _root_of(rctx)
    prompt = _node_prompt(node, rctx)
    if not prompt:
        raise RuntimeError("this agent step has no prompt")
    model = str(cfg.get("model") or node.get("model") or "").strip() or None
    mode = cfg.get("mode") or node.get("mode") or "default"
    if mode not in CS.MODES:
        mode = "default"
    title = str(cfg.get("title") or node.get("name") or "Workflow agent")[:90]
    where = None
    if cfg.get("worktree"):
        branch = re.sub(r"[^A-Za-z0-9_.-]+", "-", "lfg-wf-%s-%s" % (rctx["id"][:8], node["id"]))
        where = {"kind": "new", "branch": branch[:60]}
    sid = CS.start(rctx["rid"], root, prompt, model=model, mode=mode, title=title, where=where)["id"]
    with _LOCK:
        rctx["sessions"].add(sid)
    _set_node(rctx, node["id"], session=sid)
    timeout = _timeout(node)
    deadline = time.time() + timeout
    while time.time() < deadline:
        if rctx["cancel"].is_set():
            raise _Cancelled()
        try:
            state = CS.live(sid).state
        except Exception:
            try:
                state = CS.detail(rctx["rid"], root, sid).get("state") or "saved"
            except Exception:
                state = "saved"
        if state == "needs-you":
            try:
                pending = CS.detail(rctx["rid"], root, sid).get("pending") or []
            except Exception:
                pending = []
            first = pending[0] if pending else {}
            data = _wait_resume(rctx, node, "human", first.get("description") or first.get("tool")
                                or "Claude needs your input", ["Approve", "Reject"])
            if str(data.get("choice") or "").strip().lower() in ("reject", "no", "deny", "cancel", "stop"):
                raise _Rejected("rejected by the user")
            _answer_session(CS, sid, str(data.get("choice") or ""))
            continue
        if state in ("idle", "saved", "ended"):
            try:
                detail = CS.detail(rctx["rid"], root, sid)
            except Exception:
                detail = {}
            answers = [str(it.get("text") or "") for it in detail.get("items") or []
                       if it.get("k") == "ai" and it.get("text")]
            if answers:
                return answers[-1]
            if state in ("saved", "ended"):
                if detail.get("error"):
                    raise RuntimeError(str(detail["error"])[:400])
                return ""
        time.sleep(2)
    raise RuntimeError("the agent didn't finish within %ss" % timeout)


def _answer_session(CS, sid, choice):
    """Answer the open prompt of a needs-you session so the turn can continue."""
    try:
        live = CS.live(sid)
    except Exception:
        return
    pending = list(getattr(live, "pending", {}).values())
    try:
        if pending:
            first = pending[0]
            kind = first.get("kind")
            live.decide(first["id"], "approve" if kind == "plan" else "skip" if kind == "question" else "once")
        elif choice:
            live.say(choice)
    except Exception:
        pass


def _git(root, *args, timeout=30):
    return C.run(["git", *args], cwd=root, timeout=timeout)


def _run_review(node, rctx):
    root = _root_of(rctx)
    cfg = node.get("config") or {}
    instructions = render(cfg.get("instructions") or "Review this change for bugs and risks.", _ctx_for(rctx))
    prompt = ("%s\n\nReview only: do not edit files. Report concrete problems with file:line and why.\n\n"
              "Branch: %s\n\nDiff (uncommitted + branch):\n%s" % (instructions, rctx.get("branch") or "",
                                                                    _diff_for_review(root)))
    fake = dict(node)
    fake["config"] = dict(cfg, prompt=prompt, mode="plan", title=cfg.get("title") or "Workflow review")
    fake["inputs"] = {}
    return _run_agent(fake, rctx)


def _diff_for_review(root, limit=40000):
    parts = []
    for args in (["diff", "--stat"], ["diff"], ["diff", "--cached"]):
        cp = _git(root, *args, timeout=20)
        if cp.returncode == 0 and cp.stdout.strip():
            parts.append(cp.stdout)
    base = ""
    for name in ("origin/HEAD", "main", "master"):
        cp = _git(root, "merge-base", "HEAD", name, timeout=10)
        if cp.returncode == 0 and cp.stdout.strip():
            base = cp.stdout.strip()
            break
    if base:
        cp = _git(root, "diff", "%s..HEAD" % base, timeout=20)
        if cp.returncode == 0 and cp.stdout.strip():
            parts.append(cp.stdout)
    return ("\n".join(parts) or "(no changes)")[:limit]


def _detect_test(root):
    pkg = os.path.join(root, "package.json")
    if os.path.isfile(pkg) and ((C.read_json(pkg, {}) or {}).get("scripts") or {}).get("test"):
        return [C.which("npm") or "npm", "test"]
    pyproject = C.read_text(os.path.join(root, "pyproject.toml"))
    pytest_cfg = "pytest" in pyproject or any(os.path.exists(os.path.join(root, n))
                                              for n in ("pytest.ini", "conftest.py"))
    if pytest_cfg and importlib.util.find_spec("pytest"):
        return [sys.executable, "-m", "pytest"]
    if os.path.isdir(os.path.join(root, "tests")):
        return [sys.executable, "-m", "unittest", "discover", "-s", "tests"]
    if os.path.isfile(os.path.join(root, "pyproject.toml")):
        return [sys.executable, "-m", "unittest", "discover"]
    if re.search(r"(?m)^test\s*:", C.read_text(os.path.join(root, "Makefile"))):
        return [C.which("make") or "make", "test"]
    return None


def _run_test(rctx, node):
    root = _root_of(rctx)
    cfg = node.get("config") or {}
    cwd = str(cfg.get("cwd") or "").strip()
    cwd = os.path.join(root, cwd) if cwd and not os.path.isabs(cwd) else (cwd or root)
    if not os.path.isdir(cwd):
        raise RuntimeError("test folder doesn't exist: %s" % cwd)
    command = str(cfg.get("command") or "").strip()
    argv = shlex.split(command) if command else _detect_test(cwd)
    if not argv:
        return "skipped", "no tests detected", {"exit": 0}
    cp = C.run(argv, cwd=cwd, timeout=_timeout(node))
    tail = _tail(cp)
    if cp.returncode == 127:
        return "failed", _clip(tail or "command not found: %s" % argv[0]), {"exit": 127}
    return ("done" if cp.returncode == 0 else "failed"), _clip(tail), {"exit": cp.returncode}


def _packet_paths(root, rid):
    """Ship-packet files that live inside this checkout; they never ride along in a commit."""
    paths = []
    try:
        from . import luxe as LX
        paths += LX.packet_exclude_paths(rid)
    except Exception:
        pass
    paths += [os.path.join(root, n) for n in ("COMMIT_MSG.md", "PR_BODY.md") if os.path.isfile(os.path.join(root, n))]
    return paths


def _git_commit(rctx, node):
    root = _root_of(rctx)
    if _git(root, "rev-parse", "--git-dir", timeout=10).returncode != 0:
        raise RuntimeError("this project isn't a git repository")
    add = _git(root, "add", "-A")
    if add.returncode != 0:
        raise RuntimeError(_clip((add.stderr or add.stdout or "git add failed").strip(), 500))
    for path in _packet_paths(root, rctx["rid"]):
        try:
            inside = os.path.commonpath([os.path.realpath(root)]) == os.path.commonpath(
                [os.path.realpath(root), os.path.realpath(path)])
        except ValueError:
            inside = False
        if inside and os.path.isfile(path):
            _git(root, "reset", "-q", "--", os.path.relpath(path, root))
    if _git(root, "diff", "--cached", "--quiet").returncode == 0:
        return "skipped", "nothing to commit", {}
    message = render((node.get("config") or {}).get("message") or "", _ctx_for(rctx)).strip() or _packet_text(
        rctx.get("rid") or "", "COMMIT_MSG.md") or (
        "%s: %s" % (rctx["run"].get("name") or "LFG workflow", node.get("name") or "update"))
    cp = _git(root, "commit", "-m", message, timeout=60)
    if cp.returncode != 0:
        raise RuntimeError(_clip((cp.stderr or cp.stdout or "git commit failed").strip(), 800))
    sha = _git(root, "rev-parse", "--short", "HEAD", timeout=10).stdout.strip()
    return "done", "%s %s" % (sha, message.splitlines()[0]), {"exit": 0}


def _packet_text(rid, name):
    """The run's COMMIT_MSG.md / PR_BODY.md, when /lfg:ship wrote it. Empty string otherwise."""
    try:
        from . import common as C
        run = C.current_run(rid) if rid else None
        if not run:
            return ""
        return C.read_text(os.path.join(run, name)).strip()
    except Exception:
        return ""


def _git_pr(rctx, node):
    root = _root_of(rctx)
    cfg = node.get("config") or {}
    _confirmed(rctx, node, "Push this branch and open a pull request?")
    if not C.which("gh"):
        raise RuntimeError("install the GitHub CLI (gh) to open pull requests")
    packet_title, packet_body = "", ""
    pr_md = _packet_text(rctx.get("rid") or "", "PR_BODY.md")
    if pr_md:
        lines = pr_md.splitlines()
        packet_title = lines[0].lstrip("# ").strip()
        packet_body = "\n".join(lines[1:]).strip()
    title = render(cfg.get("title") or "", _ctx_for(rctx)).strip() or packet_title
    if not title:
        raise RuntimeError("a pull request needs a title (run /lfg:ship to write PR_BODY.md, or set one on this node)")
    body = render(cfg.get("body") or "", _ctx_for(rctx)) or packet_body
    push = _git(root, "push", "-u", "origin", "HEAD", timeout=120)
    if push.returncode != 0:
        raise RuntimeError(_clip((push.stderr or push.stdout or "git push failed").strip(), 800))
    args = ["pr", "create", "--title", title, "--body", body]
    if str(cfg.get("base") or "").strip():
        args += ["--base", str(cfg.get("base")).strip()]
    if cfg.get("draft"):
        args.append("--draft")
    cp = C.run([C.which("gh"), *args], cwd=root, timeout=90)
    if cp.returncode != 0:
        raise RuntimeError(_clip((cp.stderr or cp.stdout or "gh pr create failed").strip(), 800))
    return "done", (cp.stdout or "").strip()[-2000:], {"exit": 0}


def _ci(rctx, node):
    root = _root_of(rctx)
    branch = str((node.get("config") or {}).get("branch") or "").strip() or rctx.get("branch") or ""
    try:
        from .integrations import github as GH
        fn = getattr(GH, "workflow_runs", None) or getattr(GH, "actions", None)
        if not fn:
            return "skipped", "GitHub Actions isn't available", {}
        try:
            result = fn(root, branch=branch, limit=20)
        except TypeError:
            result = fn(root)
        runs = [r for r in ((result.get("runs") if isinstance(result, dict) else result) or [])
                if isinstance(r, dict)]
    except Exception as e:
        return "skipped", "GitHub Actions unavailable: %s" % _err(e, 200), {}
    if not runs:
        return "skipped", "no workflow runs found", {}
    bad = [r for r in runs if r.get("status") != "completed" or r.get("conclusion") != "success"]
    return ("failed" if bad else "done"), "%d run(s), %d not successful" % (len(runs), len(bad)), {
        "exit": 1 if bad else 0}


def _docker(rctx, node):
    root = _root_of(rctx)
    cfg = node.get("config") or {}
    docker = C.which("docker")
    if not docker:
        return "skipped", "Docker isn't installed", {}
    action = cfg.get("action") or "build"
    if action not in ("build", "test", "ps"):
        raise ValueError("unknown docker action %r" % action)
    tag = re.sub(r"[^A-Za-z0-9_.:-]+", "-", str(cfg.get("tag") or "lfg-wf-" + rctx["id"][:8]))
    dockerfile = str(cfg.get("dockerfile") or "Dockerfile")
    if action == "ps":
        commands = [["ps"]]
    elif action == "build":
        commands = [["build", "-t", tag, "-f", dockerfile, "."]]
    else:
        commands = [] if cfg.get("tag") else [["build", "-t", tag, "-f", dockerfile, "."]]
        commands.append(["run", "--rm", tag])
    tail = ""
    for args in commands:
        cp = C.run([docker, *args], cwd=root, timeout=900)
        tail = _tail(cp)
        if cp.returncode != 0:
            return "failed", _clip(tail), {"exit": cp.returncode}
    return "done", _clip(tail), {"exit": 0}


def _deploy(rctx, node):
    root = _root_of(rctx)
    _confirmed(rctx, node, "Run this deploy command?")
    command = render((node.get("config") or {}).get("command") or "", _ctx_for(rctx)).strip()
    argv = shlex.split(command)
    if not argv:
        raise RuntimeError("this deploy step has no command")
    cp = C.run(argv, cwd=root, timeout=_timeout(node))
    tail = _tail(cp)
    return ("done" if cp.returncode == 0 else "failed"), _clip(tail), {"exit": cp.returncode}


def _http(rctx, node):
    cfg = node.get("config") or {}
    url = render(cfg.get("url") or "", _ctx_for(rctx)).strip()
    why = _url_problem(url)
    if why:
        raise RuntimeError(why)
    method = str(cfg.get("method") or "GET").upper()
    if method not in ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"):
        raise RuntimeError("unsupported HTTP method %r" % method)
    body = render(cfg.get("body") or "", _ctx_for(rctx))
    data = body.encode() if body and method not in ("GET", "HEAD") else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"User-Agent": "lfg-workflows", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return "done", resp.read(MAX_OUTPUT).decode("utf-8", "replace"), {"exit": 0}
    except urllib.error.HTTPError as e:
        return "failed", "HTTP %s" % e.code, {"exit": 1}
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise RuntimeError("request failed: %s" % _err(e, 200)) from None


def _notify(rctx, node):
    cfg = node.get("config") or {}
    ctx = _ctx_for(rctx)
    title = render(cfg.get("title") or "%s finished" % (rctx["run"].get("name") or "Workflow"), ctx)
    body = render(cfg.get("body") or "", ctx)
    try:
        from . import notify as N
        N.add("workflow", title, body, href="#workflows", repo=rctx.get("rid") or "")
    except Exception as e:
        return "skipped", "notifications unavailable: %s" % _err(e, 200), {}
    return "done", title, {}


def _subflow(rctx, node):
    cfg = node.get("config") or {}
    sub_id = str(cfg.get("workflow") or "").strip()
    if not sub_id:
        raise RuntimeError("this subflow step has no workflow")
    if rctx["depth"] >= 4:
        raise RuntimeError("subflows are nested too deeply")
    child_params = dict(rctx["run"]["params"], _depth=rctx["depth"] + 1)
    child_id = start_run(sub_id, child_params, repo=(rctx["root"] or rctx["rid"] or None))
    try:
        deadline = time.time() + max(30, int(node.get("timeout") or 1800))
    except (TypeError, ValueError):
        deadline = time.time() + 1800
    while time.time() < deadline:
        if rctx["cancel"].is_set():
            cancel_run(child_id)
            raise _Cancelled()
        child = get_run(child_id)
        if child and child.get("status") in RUN_TERMINAL:
            if child["status"] == "done":
                return "done", "subflow %s" % child["status"], {"exit": 0}
            return "failed", "subflow %s" % child["status"], {"exit": 1}
        time.sleep(0.05)
    cancel_run(child_id)
    raise RuntimeError("the subflow didn't finish in time")
