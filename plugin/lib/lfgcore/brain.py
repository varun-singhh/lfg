"""Personal Brain: local, private, verified decisions and learnings.

The index is rebuildable under ~/.lfg/desktop/brain/. Source data stays authoritative: LFG's repository
knowledge files, dev-graph (decisions/principles/invariants/learnings), review feedback and triage decisions,
and decisions the user explicitly saved. The model may propose; only a person accepts/shares.

Scopes: personal (never exported), repository (local only), shareable (manually exportable).
Status: proposed -> accepted -> superseded/rejected/archived.
Confidence: observed | derived | human-confirmed.
"""
import hashlib
import os
import re

from . import common as C

SCHEMA = 1
TYPES = ("decision", "contract", "invariant", "learning", "suppression", "source", "question", "preference")
SCOPES = ("personal", "repository", "shareable")
STATUSES = ("proposed", "accepted", "superseded", "rejected", "archived")
CONFIDENCE = ("observed", "derived", "human-confirmed")
SECRET_PATTERNS = [
    re.compile(r"(?i)\b(api[_-]?key|secret|token|password|passwd|authorization)\b\s*[:=]\s*[^\s,;]{8,}"),
    re.compile(r"\b(ghp|gho|ghs|github_pat|xox[baprs]|sk-[A-Za-z0-9_-]{16,})[A-Za-z0-9_-]{12,}\b"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
]


class Invalid(ValueError):
    pass


def _dir():
    return C.lfg_path("desktop", "brain")


def _index_path():
    return os.path.join(_dir(), "index.json")


def _proposals_path():
    return os.path.join(_dir(), "proposals.json")


def _id(*parts):
    return hashlib.sha256("|".join(str(p or "") for p in parts).encode()).hexdigest()[:20]


def _safe_id(value):
    """An id safe to use in a filename (bundles may come from someone else)."""
    raw = str(value or "").strip()
    if not raw:
        return ""
    if re.match(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$", raw):
        return raw
    return _id("id", raw)


def _all_text(item):
    """Every user-visible text field, for secret scanning before anything leaves the Mac."""
    parts = [item.get("statement", ""), item.get("rationale", ""), item.get("source", ""),
             item.get("author", ""), item.get("repo", ""), item.get("branch", ""),
             " ".join(item.get("paths") or []), " ".join(item.get("symbols") or []),
             " ".join(item.get("tags") or [])]
    for e in item.get("evidence") or []:
        if isinstance(e, dict):
            parts.extend([e.get("type", ""), e.get("ref", ""), e.get("url", ""), e.get("note", "")])
    return " ".join(str(p or "") for p in parts)


def _one_line(value, limit=500):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _now():
    return C.now_iso()


def _normalize(item):
    if not isinstance(item, dict):
        raise Invalid("knowledge item must be an object")
    typ = item.get("type") if item.get("type") in TYPES else "decision"
    scope = item.get("scope") if item.get("scope") in SCOPES else "personal"
    status = item.get("status") if item.get("status") in STATUSES else "proposed"
    confidence = item.get("confidence") if item.get("confidence") in CONFIDENCE else "derived"
    statement = _one_line(item.get("statement") or item.get("title"), 1000)
    if not statement:
        raise Invalid("a statement is required")
    out = {
        "id": _safe_id(item.get("id")) or _id(typ, statement, item.get("repo"), item.get("source")),
        "schema": SCHEMA,
        "type": typ,
        "scope": scope,
        "status": status,
        "confidence": confidence,
        "statement": statement,
        "rationale": _one_line(item.get("rationale") or item.get("body") or item.get("decision"), 4000),
        "repo": _one_line(item.get("repo"), 120),
        "branch": _one_line(item.get("branch"), 200),
        "sha": _one_line(item.get("sha"), 80),
        "paths": [_one_line(p, 500) for p in (item.get("paths") or []) if _one_line(p, 500)][:50],
        "symbols": [_one_line(s, 300) for s in (item.get("symbols") or []) if _one_line(s, 300)][:50],
        "evidence": [_evidence(e) for e in (item.get("evidence") or []) if isinstance(e, dict)][:50],
        "author": _one_line(item.get("author") or item.get("createdBy") or "local", 120),
        "source": _one_line(item.get("source"), 300),
        "imported_from": _one_line(item.get("imported_from"), 120),  # who exported it, for items from a bundle
        "created_at": _one_line(item.get("created_at") or item.get("createdAt") or _now(), 60),
        "updated_at": _one_line(item.get("updated_at") or item.get("updatedAt") or _now(), 60),
        "last_verified_at": _one_line(item.get("last_verified_at"), 60),
        "supersedes": _one_line(item.get("supersedes"), 60),
        "superseded_by": _one_line(item.get("superseded_by"), 60),
        "tags": [_one_line(t, 60) for t in (item.get("tags") or []) if _one_line(t, 60)][:20],
        "stale": [_one_line(s, 300) for s in (item.get("stale") or []) if _one_line(s, 300)][:50],
        "stale_at": _one_line(item.get("stale_at"), 60),
    }
    return out


def _evidence(e):
    return {"type": _one_line(e.get("type"), 40), "ref": _one_line(e.get("ref"), 300),
            "url": _one_line(e.get("url"), 1000), "note": _one_line(e.get("note"), 500)}


def _read_index():
    d = C.read_json(_index_path(), None)
    return d if isinstance(d, dict) and isinstance(d.get("items"), list) else {"schema": SCHEMA, "items": []}


def _write_index(items, rid=""):
    C.ensure_dir(_dir())
    C.write_json(_index_path(), {"schema": SCHEMA, "generated": _now(), "repo": rid, "items": items})


def _proposals():
    d = C.read_json(_proposals_path(), []) or []
    return d if isinstance(d, list) else []


def _write_proposals(items):
    C.ensure_dir(_dir())
    C.write_json(_proposals_path(), items)


def _from_knowledge_file(rid, entry):
    text = entry.get("text") or ""
    body = re.sub(r"^# .*?\n+", "", text, count=1)
    body = re.sub(r"^> \w+ · \S+\s*", "", body).strip()
    kind = (entry.get("kind") if entry.get("kind") in TYPES else
            {"lesson": "learning", "rule": "invariant", "note": "decision"}.get(entry.get("kind"), "decision"))
    if kind not in TYPES:
        kind = "decision"
    return _normalize({
        "id": _id("file", rid, entry.get("file")), "type": kind, "scope": "repository",
        "status": "accepted", "confidence": "human-confirmed", "statement": entry.get("title"),
        "rationale": body[:4000], "repo": rid, "source": "knowledge/%s" % entry.get("file"),
        "created_at": entry.get("date"), "updated_at": entry.get("date"),
    })


def _from_dev_graph(rid, kind, row):
    mapping = {
        "decision": ("decision", "title", "decision", "accepted"),
        "principle": ("invariant", "statement", "rationale", "accepted"),
        "invariant": ("invariant", "statement", "rationale", "accepted"),
        "learning": ("learning", "title", "body", "accepted"),
    }
    if kind not in mapping:
        return None
    typ, st, body, status = mapping[kind]
    return _normalize({
        "id": _id("dev-graph", rid, kind, row.get("slug")), "type": typ, "scope": "repository",
        "status": status, "confidence": "human-confirmed", "statement": row.get(st) or row.get("title"),
        "rationale": row.get(body) or "", "repo": rid,
        "source": "dev-graph/%s/%s" % (kind, row.get("slug") or ""),
        "created_at": row.get("createdAt") or row.get("updatedAt") or "",
        "updated_at": row.get("updatedAt") or row.get("createdAt") or "",
        "paths": row.get("paths") or [], "symbols": row.get("symbols") or [],
    })


def _from_feedback(rid):
    out = []
    raw = C.read_json(C.lfg_path("feedback", rid + ".json"), {}) or {}
    entries = raw.items() if isinstance(raw, dict) else []
    for key, f in entries:
        if not isinstance(f, dict):
            continue
        verdict = f.get("verdict")
        if verdict not in ("accept", "reject"):
            continue
        out.append(_normalize({
            "id": _safe_id("feedback-%s-%s" % (rid, f.get("finding") or f.get("id") or key or f.get("title"))),
            "type": "suppression" if verdict == "reject" else "learning",
            "scope": "repository", "status": "accepted",
            "confidence": "human-confirmed", "statement": f.get("title") or f.get("finding") or key,
            "rationale": f.get("note") or ("Finding accepted" if verdict == "accept" else "Finding dismissed"),
            "repo": rid, "source": "feedback/%s" % (f.get("run") or ""),
            "created_at": f.get("at") or f.get("ts") or "",
        }))
    return out


def rebuild(rid):
    """Rebuild the local index from authoritative sources. Read-only; safe to run any time."""
    items = []
    try:
        from . import dash
        for entry in dash.knowledge_list(rid):
            items.append(_from_knowledge_file(rid, entry))
        kg = dash.knowledge()
        if isinstance(kg, dict) and kg.get("available"):
            for kind in ("decisions", "principles", "invariants", "learnings"):
                singular = {"decisions": "decision", "principles": "principle",
                            "invariants": "invariant", "learnings": "learning"}[kind]
                for row in kg.get(kind) or []:
                    item = _from_dev_graph(rid, singular, row)
                    if item:
                        items.append(item)
    except Exception:
        pass
    items.extend(_from_feedback(rid))
    # Keep explicitly saved proposals (including personal and shareable) across rebuilds.
    by_id = {i["id"]: i for i in items}
    for p in _proposals():
        if isinstance(p, dict) and p.get("id") and (not rid or p.get("repo") in ("", rid)):  # no repo: all of them
            by_id[p["id"]] = _normalize(p)
    out = list(by_id.values())
    out.sort(key=lambda x: x.get("updated_at") or x.get("created_at") or "", reverse=True)
    _write_index(out, rid)
    return {"items": out, "count": len(out), "generated": _now()}


def items(rid=None, scope=None, status=None, typ=None, query=None, include_personal=True):
    data = _read_index()
    if not data["items"] or data.get("repo", "") != (rid or ""):
        data = rebuild(rid or "")
    out = data["items"]
    if rid:
        out = [i for i in out if not i.get("repo") or i.get("repo") == rid]
    if not include_personal:
        out = [i for i in out if i.get("scope") != "personal"]
    if scope:
        out = [i for i in out if i.get("scope") == scope]
    if status:
        out = [i for i in out if i.get("status") == status]
    if typ:
        out = [i for i in out if i.get("type") == typ]
    if query:
        q = str(query).lower()
        out = [i for i in out if q in (i.get("statement", "") + " " + i.get("rationale", "") + " "
                                      + " ".join(i.get("paths", [])) + " " + " ".join(i.get("symbols", []))).lower()]
    return out


def get(item_id):
    data = _read_index()
    for i in data["items"]:
        if i["id"] == item_id:
            return i
    # The index may be for another repo; proposals are global and keep every item.
    for p in _proposals():
        if isinstance(p, dict) and p.get("id") == item_id:
            return _normalize(p)
    if not data["items"]:
        data = rebuild("")
        for i in data["items"]:
            if i["id"] == item_id:
                return i
    return None


def propose(item):
    item = _normalize(item)
    item["status"] = "proposed" if item["status"] not in ("accepted", "rejected") else item["status"]
    item["scope"] = item["scope"] if item["scope"] in SCOPES else "personal"
    item["updated_at"] = _now()
    props = _proposals()
    props = [p for p in props if p.get("id") != item["id"]]
    props.append(item)
    _write_proposals(props)
    rebuild(item.get("repo") or "")
    return item


def accept(item_id, scope=None):
    item = get(item_id)
    if not item:
        raise Invalid("knowledge item not found")
    item["status"] = "accepted"
    item["confidence"] = "human-confirmed"
    if scope in SCOPES:
        item["scope"] = scope
    item["updated_at"] = _now()
    return _replace(item)


SHARE_ALL_SKIP = ("rejected", "archived", "superseded")


def share_all(rid=None, dry_run=False):
    """Make every live item (proposed or accepted, any scope) accepted and shareable in one go. Items that look like
    they hold a secret are left as they are, since export would refuse them anyway. Returns counts."""
    todo, secret = [], 0
    for i in items(rid=rid):
        if i.get("status") in SHARE_ALL_SKIP:
            continue
        if scan_secrets(_all_text(i)):
            secret += 1
            continue
        if i.get("status") == "accepted" and i.get("scope") == "shareable":
            continue
        todo.append(i)
    out = {"changed": len(todo), "personal": sum(i.get("scope") == "personal" for i in todo),
           "proposed": sum(i.get("status") == "proposed" for i in todo), "skipped_secret": secret}
    if dry_run or not todo:
        return out
    now, by_id = _now(), {}
    for i in todo:
        by_id[i["id"]] = dict(i, status="accepted", scope="shareable", confidence="human-confirmed", updated_at=now)
    props = [by_id.pop(p.get("id"), p) for p in _proposals()]
    props.extend(by_id.values())
    _write_proposals(props)
    rebuild(rid or "")
    return out


def set_status(item_id, status, superseded_by=""):
    if status not in STATUSES:
        raise Invalid("unknown status")
    item = get(item_id)
    if not item:
        raise Invalid("knowledge item not found")
    item["status"] = status
    if superseded_by:
        item["superseded_by"] = superseded_by
    item["updated_at"] = _now()
    return _replace(item)


def _replace(item):
    props = _proposals()
    found = False
    for i, p in enumerate(props):
        if p.get("id") == item["id"]:
            props[i] = item
            found = True
            break
    if not found:
        props.append(item)
    _write_proposals(props)
    rebuild(item.get("repo") or "")
    return item


def for_work(rid, work_item, limit=8):
    """A small, cited context bundle for a Work Item. Personal memory is never included."""
    if not work_item:
        return []
    paths = []
    for w in work_item.get("worktrees") or []:
        paths.append(w.get("path") or "")
    branch = work_item.get("branch") or ""
    issue = work_item.get("key") or ""
    pr_titles = [p.get("title") or "" for p in work_item.get("prs") or []]
    terms = set(_words(" ".join([branch, issue] + pr_titles)))
    scored = []
    for i in items(rid=rid, include_personal=False, status="accepted"):
        if i.get("scope") not in ("repository", "shareable"):
            continue
        score = 0
        if issue and issue.lower() in (i.get("statement", "") + " " + i.get("rationale", "")).lower():
            score += 5
        if branch and branch.lower() in (i.get("branch", "") + " " + i.get("statement", "")).lower():
            score += 4
        for p in i.get("paths", []):
            if any(p and (p in w or w in p) for w in paths):
                score += 3
        for s in i.get("symbols", []):
            if any(w in terms for w in _words(s)):
                score += 2
        score += len(terms & set(_words(i.get("statement", "") + " " + i.get("rationale", ""))))
        if score:
            scored.append((score, i))
    scored.sort(key=lambda x: x[0], reverse=True)
    out = []
    for score, i in scored[:max(1, min(int(limit or 8), 30))]:
        out.append({"id": i["id"], "type": i["type"], "statement": i["statement"],
                    "rationale": i["rationale"], "scope": i["scope"], "confidence": i["confidence"],
                    "source": i["source"], "score": score, "paths": i["paths"],
                    "symbols": i["symbols"], "status": i["status"]})
    return out


def _words(text):
    return [w.lower() for w in re.findall(r"[A-Za-z][A-Za-z0-9_.-]{2,}", str(text or "")) if len(w) > 2]


def verify(item_id, root=None):
    """Check that referenced paths/symbols/SHAs still exist; mark stale, never delete."""
    item = get(item_id)
    if not item:
        raise Invalid("knowledge item not found")
    stale = []
    root = root or _repo_root(item.get("repo"))
    if root and os.path.isdir(root):
        for p in item.get("paths", []):
            full = os.path.join(root, p)
            if not os.path.exists(full):
                stale.append("missing path: %s" % p)
        if item.get("sha"):
            cp = C.run(["git", "cat-file", "-e", item["sha"]], cwd=root, timeout=10)
            if cp.returncode:
                stale.append("missing commit: %s" % item["sha"])
    item["last_verified_at"] = _now()
    item["stale"] = stale
    item["stale_at"] = _now() if stale else ""
    _replace(item)
    return {"id": item_id, "stale": stale, "last_verified_at": item["last_verified_at"]}


def _repo_root(rid):
    try:
        from . import dash
        return dash.repo_root(rid)
    except Exception:
        return None


def scan_secrets(text):
    hits = []
    for rx in SECRET_PATTERNS:
        if rx.search(str(text or "")):
            hits.append(rx.pattern[:60])
    return hits


def redact(text):
    out = str(text or "")
    for rx in SECRET_PATTERNS:
        out = rx.sub("[redacted]", out)
    return out


def exportable(rid=None, ids=None):
    """Items that may leave this Mac, after an explicit selection. Never includes personal by default."""
    ids = set(ids or [])
    out = []
    for i in items(rid=rid, include_personal=False):
        if i.get("status") != "accepted":
            continue
        if i.get("scope") != "shareable":
            continue
        if ids and i["id"] not in ids:
            continue
        if scan_secrets(_all_text(i)):
            continue
        out.append(i)
    return out


def all_items():
    """Every item the local Brain knows, across repos, for import conflict checks."""
    out = {i["id"]: i for i in _read_index().get("items", [])}
    for p in _proposals():
        if isinstance(p, dict) and p.get("id"):
            try:
                out[p["id"]] = _normalize(p)
            except Invalid:
                continue
    return list(out.values())


def stats(rid=None):
    out = items(rid=rid, include_personal=True)
    return {"count": len(out),
            "personal": sum(i["scope"] == "personal" for i in out),
            "repository": sum(i["scope"] == "repository" for i in out),
            "shareable": sum(i["scope"] == "shareable" for i in out),
            "proposed": sum(i["status"] == "proposed" for i in out),
            "accepted": sum(i["status"] == "accepted" for i in out),
            "stale": sum(bool(i.get("stale")) for i in out)}
