"""Manual .lfgbrain export/import. No server, no automatic sync, no secret leakage.

An export is a directory (or zip) the user explicitly saves and shares through their own channel. Import
validates schema and checksums, previews changes, and never silently overwrites: conflicts keep both versions.
Personal scope is excluded unless the user explicitly reclassifies an item and selects it.
"""
import hashlib
import json
import os
import re
import tempfile
import time
import zipfile

from . import brain as B
from . import common as C

BUNDLE_SCHEMA = 1
MANIFEST = "manifest.json"


class Invalid(ValueError):
    pass


def _sha(data):
    return hashlib.sha256(data).hexdigest()


def _json_bytes(value):
    return (json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n").encode()


def _write(path, data):
    C.ensure_dir(os.path.dirname(path))
    with open(path, "wb") as fh:
        fh.write(data)


def me():
    """Who this Mac's exports come from: the account name and the computer's name, e.g. "varun@Varuns-MacBook"."""
    import getpass
    import socket
    try:
        user = getpass.getuser()
    except Exception:  # no login name in this environment
        user = "someone"
    host = (socket.gethostname() or "").split(".")[0]
    return ("%s@%s" % (user, host) if host else user)[:120]


def export_bundle(dest, rid=None, ids=None, include_personal=False, zip_it=False, author=""):
    """Write a .lfgbrain bundle to `dest`. Returns manifest and path."""
    if not dest:
        raise Invalid("choose where to save it")
    # pasted paths often carry quotes
    dest = os.path.abspath(os.path.expanduser(str(dest).strip().strip("'\"").strip()))
    if os.path.isdir(dest) and os.listdir(dest):  # a folder like ~/Desktop: put the bundle inside it
        dest = os.path.join(dest, "%s-brain-%s.lfgbrain" % (re.sub(r"[^\w.-]+", "-", rid or "lfg").strip("-") or "lfg",
                                                            time.strftime("%Y%m%d-%H%M%S")))
    if os.path.exists(dest) and not os.path.isdir(dest) and not (zip_it and dest.endswith(".zip")):
        raise Invalid("that destination is a file")
    if not zip_it and os.path.isdir(dest) and os.listdir(dest):
        raise Invalid("that folder isn't empty")
    if include_personal:
        raise Invalid("personal items must be reclassified to shareable before export")
    selected = B.exportable(rid=rid, ids=ids)
    if not selected:
        raise Invalid("no shareable knowledge selected (accept it and set scope to shareable first)")
    items = [dict(i, scope="shareable", status="accepted") for i in selected]
    manifest = {
        "schema": BUNDLE_SCHEMA,
        "kind": "lfgbrain",
        "created": C.now_iso(),
        "author": str(author or me())[:120],
        "repo": rid or "",
        "count": len(items),
        "types": sorted({i["type"] for i in items}),
        "source": "LFG Desktop",
        "privacy": "shareable only; no personal memory, credentials, or raw transcripts",
    }
    files = {MANIFEST: _json_bytes(manifest)}
    for i in items:
        if i["type"] in ("decision", "contract", "invariant", "suppression", "source", "question"):
            body = ["# %s" % i["statement"], "", "> %s · %s · %s" % (i["type"], i["confidence"], i["scope"]), ""]
            if i.get("rationale"):
                body += [i["rationale"], ""]
            body += ["## Evidence"]
            for e in i.get("evidence") or []:
                body.append("- %s %s %s" % (e.get("type") or "", e.get("ref") or "", e.get("url") or "").strip())
            body += ["", "```json", json.dumps(i, indent=2, sort_keys=True), "```", ""]
            files["%s/%s.md" % (i["type"], i["id"])] = ("\n".join(body)).encode()
        else:
            files["%s/%s.json" % (i["type"], i["id"])] = _json_bytes(i)
    graph = [{"from": i["id"], "to": i["supersedes"], "kind": "supersedes"}
             for i in items if i.get("supersedes")]
    files["graph.jsonl"] = ("\n".join(json.dumps(g, sort_keys=True) for g in graph) + ("\n" if graph else "")).encode()
    sources = [{"id": i["id"], "source": i["source"], "evidence": i.get("evidence", [])} for i in items]
    files["sources.json"] = _json_bytes(sources)
    files["items.jsonl"] = ("\n".join(json.dumps(i, sort_keys=True) for i in items) + "\n").encode()
    checksums = {name: _sha(data) for name, data in files.items()}
    files["checksums.sha256"] = ("\n".join("%s  %s" % (h, n) for n, h in sorted(checksums.items())) + "\n").encode()

    if zip_it:
        target = dest if dest.endswith(".zip") else dest + ".zip"
        if os.path.exists(target):
            raise Invalid("that file already exists")
        C.ensure_dir(os.path.dirname(target) or ".")
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
            for name, data in files.items():
                z.writestr(name, data)
        return {"path": target, "manifest": manifest, "count": len(items)}
    C.ensure_dir(dest)
    for name, data in files.items():
        _write(os.path.join(dest, name), data)
    return {"path": dest, "manifest": manifest, "count": len(items)}


def _read_bundle(path):
    path = os.path.abspath(os.path.expanduser(str(path or "").strip().strip("'\"").strip()))
    if not os.path.exists(path):
        raise Invalid("that bundle is gone")
    if zipfile.is_zipfile(path):
        base = C.lfg_path("desktop", "brain", "incoming")
        C.ensure_dir(base)
        tmp = tempfile.mkdtemp(prefix="lfgbrain-", dir=base)
        with zipfile.ZipFile(path) as z:
            for member in z.namelist():
                if member.startswith("/") or ".." in member.split("/"):
                    raise Invalid("that bundle has unsafe paths")
            z.extractall(tmp)
        path = tmp
    if not os.path.isdir(path):
        raise Invalid("not a .lfgbrain folder or zip")
    return path


def _verify(path):
    manifest = C.read_json(os.path.join(path, MANIFEST), None)
    if not isinstance(manifest, dict) or manifest.get("kind") != "lfgbrain":
        raise Invalid("not an LFG brain bundle")
    if int(manifest.get("schema") or 0) > BUNDLE_SCHEMA:
        raise Invalid("this bundle is from a newer LFG")
    sums_path = os.path.join(path, "checksums.sha256")
    if not os.path.isfile(sums_path):
        raise Invalid("the bundle has no checksums")
    for line in C.read_text(sums_path).splitlines():
        if not line.strip():
            continue
        expected, _, name = line.partition("  ")
        p = os.path.realpath(os.path.join(path, name))
        if not p.startswith(os.path.realpath(path) + os.sep) or not os.path.isfile(p):
            raise Invalid("the bundle is missing a file")
        with open(p, "rb") as fh:
            if _sha(fh.read()) != expected:
                raise Invalid("the bundle was changed or is corrupted")
    return manifest


MAX_RECEIVE = 20 * 1024 * 1024


def receive(files):
    """Save a bundle picked in the file chooser (a zip, or the files of a bundle folder) so it can be previewed and
    imported by path. `files` is [{"path": relative path, "b64": contents}]. Returns {"path": where it was saved}."""
    import base64
    if not isinstance(files, list) or not files:
        raise Invalid("choose a .lfgbrain zip or folder")
    base = C.lfg_path("desktop", "brain", "incoming")
    C.ensure_dir(base)
    dest = tempfile.mkdtemp(prefix="picked-", dir=base)
    total, written = 0, []
    for f in files[:2000]:
        rel = str((f or {}).get("path") or "").replace("\\", "/").lstrip("/")
        parts = [x for x in rel.split("/") if x not in ("", ".")]
        if not parts or ".." in parts:
            raise Invalid("that bundle has unsafe paths")
        try:
            data = base64.b64decode(str(f.get("b64") or ""), validate=True)
        except ValueError:
            raise Invalid("couldn't read that file") from None
        total += len(data)
        if total > MAX_RECEIVE:
            raise Invalid("that bundle is too big (20 MB at most)")
        written.append(os.path.join(dest, *parts))
        _write(written[-1], data)
    if len(written) == 1 and zipfile.is_zipfile(written[0]):
        return {"path": written[0]}
    # A picked folder arrives as "<folder>/manifest.json" ...: point at the folder that holds the manifest.
    for root, _dirs, names in os.walk(dest):
        if MANIFEST in names:
            return {"path": root}
    raise Invalid("that isn't a .lfgbrain bundle (no manifest.json)")


def preview_import(path):
    """Read a bundle and return a safe, non-mutating import plan."""
    path = _read_bundle(path)
    manifest = _verify(path)
    items = []
    items_path = os.path.join(path, "items.jsonl")
    if os.path.isfile(items_path):
        for line in C.read_text(items_path).splitlines():
            try:
                items.append(B._normalize(json.loads(line)))
            except (ValueError, json.JSONDecodeError):
                raise Invalid("the bundle has an invalid item") from None
    else:
        raise Invalid("the bundle has no items")
    current = {i["id"]: i for i in B.items(include_personal=True)}
    additions, updates, conflicts, duplicates = [], [], [], []
    sender = str(manifest.get("author") or "").strip()[:120] or "someone"
    for incoming in items:
        # Group imported knowledge by who it came from: an item someone else imported keeps its first origin,
        # and your own exports coming back are just yours again.
        origin = incoming.get("imported_from") or sender
        incoming["imported_from"] = "" if origin == me() else origin
        if incoming["scope"] == "personal":
            incoming["scope"] = "repository"  # imported personal becomes private local, never exported
        if B.scan_secrets(incoming["statement"] + " " + incoming["rationale"]):
            raise Invalid("the bundle contains something that looks like a secret; refusing to import")
        existing = current.get(incoming["id"])
        if not existing:
            additions.append(incoming)
        elif all(existing.get(k) == incoming.get(k) for k in ("statement", "rationale")):
            duplicates.append(incoming)
        elif existing.get("status") == "accepted" and incoming.get("status") == "accepted" \
                and existing.get("statement") != incoming.get("statement"):
            conflicts.append({"incoming": incoming, "existing": existing})
        else:
            updates.append({"incoming": incoming, "existing": existing})
    return {"path": path, "manifest": manifest, "count": len(items),
            "additions": additions, "updates": updates, "conflicts": conflicts,
            "duplicates": duplicates,
            "summary": {"add": len(additions), "update": len(updates),
                        "conflict": len(conflicts), "duplicate": len(duplicates)}}


def apply_import(path, choices=None):
    """Apply a previewed bundle. conflicts keep both versions by default; choices maps id -> keep|incoming|both."""
    plan = preview_import(path)
    choices = choices or {}
    accepted = []
    for item in plan["additions"]:
        accepted.append(B.propose(dict(item, status="accepted", confidence="human-confirmed",
                                       scope=item["scope"] if item["scope"] != "personal" else "repository")))
    for entry in plan["updates"]:
        incoming = dict(entry["incoming"])
        incoming["status"] = "accepted"
        incoming["confidence"] = "human-confirmed"
        accepted.append(B.propose(incoming))
    for entry in plan["conflicts"]:
        incoming, existing = entry["incoming"], entry["existing"]
        choice = choices.get(incoming["id"], "both")
        if choice == "keep":
            continue
        if choice == "incoming":
            incoming["status"] = "accepted"
            incoming["supersedes"] = existing["id"]
            B.propose(incoming)
            B.set_status(existing["id"], "superseded", superseded_by=incoming["id"])
            accepted.append(incoming)
        else:  # both: keep existing, import incoming as a distinct proposed item with a link
            incoming["id"] = B._id(incoming["id"], "imported", C.now_iso())
            incoming["status"] = "proposed"
            incoming["scope"] = "repository"
            incoming["supersedes"] = existing["id"]
            incoming["confidence"] = "derived"
            accepted.append(B.propose(incoming))
    return {"imported": len(accepted), "skipped_conflicts": sum(
        1 for c in plan["conflicts"] if choices.get(c["incoming"]["id"], "both") == "keep"),
        "items": accepted, "plan": plan["summary"]}


def card(item_id):
    """A readable decision card for manual Slack/Teams sharing (copied by the user)."""
    item = B.get(item_id)
    if not item:
        raise Invalid("knowledge item not found")
    if item["scope"] == "personal":
        raise Invalid("personal knowledge can't be shared")
    lines = ["*%s*" % item["statement"], ""]
    if item.get("rationale"):
        lines += [item["rationale"], ""]
    meta = [item["type"], item["confidence"], item["scope"]]
    if item.get("repo"):
        meta.append(item["repo"])
    if item.get("source"):
        meta.append(item["source"])
    lines.append(" · ".join(x for x in meta if x))
    return {"text": "\n".join(lines), "item": item}
