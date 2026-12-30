"""`lfg ui`: the LFG dashboard on 127.0.0.1.

One place for everything LFG knows about a repo: runs, the Linear mirror, reviews, security, both code
graphs, generated docs/playbooks, dev-graph, second-brain, token usage (incl. Headroom), tool health, the Claude Code
settings that matter for LFG and every skill Claude Code loads (control.py).
Data comes from dash.py; the page is ui_assets/ (no external resources). Serves files only from ~/.lfg,
never from the repo, never secrets. Changes (settings, todos, reviews...) are POSTs that only the dashboard's own
page can send: Host and Origin must be this dashboard on 127.0.0.1/localhost, with its X-LFG header (which no other
site can add without a CORS preflight this server never grants) and a JSON body. Author: Varun Singh.
"""
import glob
import gzip
import html
import hmac
import http.server
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser

from . import common as C
from . import dash
from . import settings as S

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ui_assets")
ASSET_TYPES = {"html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml"}

# The dashboard itself loads nothing from outside 127.0.0.1.
PAGE_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "media-src 'self' https://github.com https://github-production-user-asset-6210df.s3.amazonaws.com; "
            "connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; "
            "frame-ancestors 'self'")  # 'self': LFG Luxe shows Lite's pages in its own frame; no other site can
# Tool-generated views (graphify graph/call-flow, code-review-graph graph) pull their chart libraries from
# these CDNs. They may load scripts from there, but cannot send data anywhere: no fetch/XHR/beacons, no
# images from other hosts, no forms, and they only render inside the dashboard.
STATIC_CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com "
              "https://cdn.jsdelivr.net https://d3js.org; style-src 'self' 'unsafe-inline' https://unpkg.com "
              "https://cdn.jsdelivr.net; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; "
              "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'")


def _rid(q):
    s = (q.get("repo") or [""])[0]
    return s if s and "/" not in s and ".." not in s and not s.startswith(".") else None


def _arg(q, k):
    return (q.get(k) or [""])[0]


def graph_view(rid, kind):
    """URL of a tool-generated interactive view, generating it on first request. Graph views live in the repo's
    graph data (served by /graphdata/), the health report under ~/.lfg (served by /static/)."""
    from . import graphs as G
    root = dash.repo_root(rid)
    crg, gout = G.data_dir(rid, "crg") or "", G.data_dir(rid, "graphify") or ""
    if kind == "code":
        cands = glob.glob(os.path.join(crg, "*.html")) if crg else []
        if crg and not cands and root and C.which("code-review-graph"):
            C.run(["code-review-graph", "visualize", "--repo", root, "--data-dir", crg],
                  cwd=root, timeout=600, env={"CRG_DATA_DIR": crg})
            cands = glob.glob(os.path.join(crg, "*.html"))
    elif kind == "architecture":
        cands = glob.glob(os.path.join(gout, "graph.html")) if gout else []
        gj = os.path.join(gout, "graph.json")
        if gout and not cands and os.path.exists(gj) and C.which("graphify"):
            C.run(["graphify", "export", "html", "--graph", gj], cwd=gout, timeout=600,
                  env={"GRAPHIFY_OUT": gout, "GRAPHIFY_NO_AUTO_REFRESH": "1"})
            cands = glob.glob(os.path.join(gout, "graph.html"))
    elif kind == "callflow":
        cands = glob.glob(os.path.join(gout, "callflow.html")) if gout else []
    elif kind == "health":
        cands = glob.glob(C.lfg_path("ui", "static", "arch-health", "%s.html" % rid))
    else:
        cands = []
    if not cands:
        return {"message": {"code": "No code graph view yet. Run `lfg graphs ensure` in the repo.",
                            "architecture": "No architecture graph yet. Run `lfg graphs ensure` in the repo.",
                            "callflow": "No call-flow view yet. Run `lfg graphs docs` in the repo.",
                            "health": "No architecture-health report yet. Run /health in the repo."}.get(kind, "?")}
    p = cands[0]
    if kind == "health":
        return {"src": "/static/" + urllib.parse.quote(os.path.relpath(p, C.LFG_HOME)), "size": os.path.getsize(p)}
    sub = "crg" if kind == "code" else "graphify"
    return {"src": "/graphdata/%s/%s/%s" % (urllib.parse.quote(rid), sub, urllib.parse.quote(os.path.basename(p))),
            "size": os.path.getsize(p)}


def api(view, q):
    if view.startswith("desktop_"):  # LFG Desktop: local discovery, power, memory and editor actions
        from . import desktop as D
        try:
            if view == "desktop_health":
                return D.health()
            if view == "desktop_status":
                return D.status()
            if view == "desktop_setup":
                return D.discovery()
            if view == "desktop_preferences":
                return D.preferences()
            if view == "desktop_power":
                return {"power": D.reconcile()}
            if view == "desktop_memory":
                return D.memory_snapshot(int(_arg(q, "limit") or 12))
            if view == "desktop_offer":
                from . import desktop_install as DI
                return dict(DI.offer(fresh=_arg(q, "fresh") == "1"), luxe=D.luxe_available())
            if view in ("desktop_overview", "overview"):
                from . import overview as O
                return O.overview()
            if view in ("desktop_work", "work"):
                from . import workgraph as WG
                return WG.overview(_rid(q))
            if view in ("desktop_work_item", "work_item"):
                from . import workgraph as WG
                return WG.item(_rid(q), _arg(q, "id"))
            if view in ("desktop_work_summary", "work_summary"):
                from . import workgraph as WG
                return WG.status_summary(_rid(q))
            if view in ("desktop_work_integrations", "work_integrations"):
                from . import workgraph as WG
                from .integrations import manager as IM
                wid = _arg(q, "id")
                it = WG.item(_rid(q), wid)
                if it.get("available") is False:
                    return it
                root = it.get("root") or WG.build(_rid(q)).get("root") or dash.repo_root(_rid(q))
                return IM.work_context(_rid(q), it, root)
            if view == "desktop_brain":
                from . import brain as B
                return B.rebuild(_rid(q)) if _arg(q, "refresh") == "1" else {
                    "items": B.items(_rid(q), scope=_arg(q, "scope") or None,
                                     status=_arg(q, "status") or None, typ=_arg(q, "type") or None,
                                     query=_arg(q, "q") or None),
                    "stats": B.stats(_rid(q))}
            if view == "desktop_brain_item":
                from . import brain as B
                item = B.get(_arg(q, "id"))
                return item or {"available": False, "why": "knowledge item not found"}
            if view == "desktop_integrations":
                from .integrations import manager as IM
                return IM.status()
            if view == "desktop_brain_for_work":
                from . import brain as B
                from . import workgraph as WG
                wid = _arg(q, "id")
                it = WG.item(_rid(q), wid)
                if it.get("available") is False:
                    return []
                return B.for_work(_rid(q), it)
            return {"available": False, "why": "unknown desktop view"}
        except (D.Invalid, ValueError) as e:
            return {"available": False, "why": str(e)}
    if view in ("term_poll", "terms"):  # the terminal panel: new output (waits for some), the open terminals
        from . import term as TM
        try:
            return TM.poll(_arg(q, "id"), _arg(q, "since"), _arg(q, "wait") or TM.POLL_WAIT) if view == "term_poll" \
                else TM.listing(_rid(q) if _arg(q, "scope") == "repo" else None)
        except (TM.Invalid, ValueError) as e:
            return {"available": False, "why": str(e)}
    if view == "repos":
        return dash.repos()
    if view == "tools":
        return dash.tools()
    if view == "knowledge":
        return dash.knowledge()
    if view == "brain":
        return dash.brain()
    if view == "guide":
        return dash.guide()
    if view == "guide_doc":
        return dash.guide_doc(_arg(q, "id"))
    if view == "settings":
        return S.config_view()
    if view == "skills":
        return S.skills()
    if view == "skill":
        try:
            return S.skill(_arg(q, "name"))
        except S.Invalid as e:
            return {"available": False, "why": str(e)}
    if view == "claudemd":
        return S.claude_md()
    if view == "ollama":
        return S.ollama_models()
    if view == "rules":
        return S.rules()
    if view == "storage":
        return S.storage()
    if view == "headroom":
        return dash.headroom_detail(int(_arg(q, "days") or 30) if (_arg(q, "days") or "").isdigit() else 30)
    if view == "claude":
        from . import control as K
        return K.claude_view()
    if view == "integrations":
        from . import control as K
        return K.integrations_view()
    if view == "todos":
        from . import todos as T
        d = T.listing()
        # The web page asks for one page at a time; without a limit it keeps the old full payload.
        if (_arg(q, "limit") or "").isdigit():
            page = max(0, int(_arg(q, "offset") or 0))
            limit = max(1, min(500, int(_arg(q, "limit"))))
            rows = d.get("todos") or []
            d["total"] = len(rows)
            d["offset"] = page
            d["limit"] = limit
            d["todos"] = rows[page:page + limit]
        return d
    if view == "inbox":  # Needs you: everything waiting on you, across every project
        from . import inbox as I
        return I.listing(fresh=_arg(q, "fresh") == "1", count_only=_arg(q, "count") == "1")
    if view == "notifications":
        from . import notify as N
        N.page_seen(_arg(q, "visible") == "1")
        from . import claudesess as CS
        live = [x for x in CS._LIVE.values() if x.state != "ended"]
        data = N.recent(_arg(q, "since"), needs_only=_arg(q, "needs") == "1")
        data["sessions"] = {"live": len(live), "needs_you": sum(x.state == "needs-you" for x in live)}
        return data
    if view == "linear_options":  # Linear's teams, projects and people for the Create Linear ticket sheet
        from . import todos as T
        try:
            return T.linear_options(fresh=_arg(q, "fresh") == "1")
        except T.Invalid as e:
            return {"available": False, "why": str(e)}
    if view == "tours":
        from . import control as K
        return K.tours_view()
    if view == "session_commands":  # the `/` menu's commands besides skills: yours, the project's, Claude Code's
        from . import claudesess as CS
        rid = _rid(q)
        return CS.commands(dash.repo_root(rid) if rid else None)
    if view == "allskills":
        from . import control as K
        return K.skills_inventory(_rid(q))
    if view == "skilltext":
        from . import control as K
        return K.skill_text(_arg(q, "id"), _rid(q))
    if view == "open_request":  # `lfg .` from a terminal: which repo/file to show in the Editor
        from . import open_request as OR
        return OR.take()
    if view == "github":
        from . import ghstar
        return ghstar.view()
    if view in ("workflows", "workflow", "workflow_runs"):
        from . import workflows as W
        wf_rid = _rid(q)
        if view == "workflows":
            return {"workflows": W.list_workflows(wf_rid)}
        if view == "workflow_runs":
            return {"runs": W.list_runs(_arg(q, "id"), int(_arg(q, "limit") or 20))}
        return {"workflow": W.load_workflow(_arg(q, "id"), wf_rid)}
    if view == "workflow_run":  # one run's live state (the run panel polls this)
        from . import workflows as W
        r = W.tail_run(_arg(q, "id"), int(_arg(q, "since") or 0))
        if not r:
            return {"available": False, "why": "that run is gone"}
        return {"run": r}
    if view == "luxe_ship":  # Luxe: where the branch stands (changes, commits ahead, its PR)
        from . import luxe as LX
        rid = _rid(q)
        try:
            return LX.state(dash.repo_root(rid) if rid else None, fresh=_arg(q, "fresh") == "1", rid=rid or "")
        except LX.Invalid as e:
            return {"available": False, "why": str(e)}
    if view in ("editor_tree", "editor_file", "editor_search", "editor_git", "editor_status",
                   "editor_symbol", "editor_blame"):  # the Editor page's files, inside the repo only
        from . import editor as E
        rid = _rid(q)
        root = dash.repo_root(rid) if rid else None
        if not root or not os.path.isdir(root):
            return {"available": False, "why": "LFG doesn't know where this project is on disk"}
        try:
            if view == "editor_tree":
                return E.tree(root)
            if view == "editor_file":
                return E.read(root, _arg(q, "path"))
            if view == "editor_git":
                return E.git_file(root, _arg(q, "path"))
            if view == "editor_status":
                return E.status(root)
            if view == "editor_symbol":
                return E.symbol(root, _arg(q, "name"), _arg(q, "path"))
            if view == "editor_blame":
                return E.blame(root, _arg(q, "path"))
            return E.search(root, _arg(q, "q"), regex=_arg(q, "regex") == "1", case=_arg(q, "case") == "1",
                            word=_arg(q, "word") == "1", include=_arg(q, "include"), exclude=_arg(q, "exclude"))
        except E.Invalid as e:
            return {"available": False, "why": str(e)}
    if view == "gsearch":  # ⌘F: one query across every repo LFG knows (read-only, see gsearch.py)
        from . import gsearch as GS
        return GS.search(_arg(q, "kind") or "code", _arg(q, "q"),
                         int(_arg(q, "limit")) if (_arg(q, "limit") or "").isdigit() else 200)
    if view in ("features", "onboarding"):  # about LFG itself, not a repo: work before any project exists
        from . import onboard as OB
        return OB.view()
    if view == "updates":
        from . import updates as UP
        return UP.status_and_maybe_check()
    rid = _rid(q)
    if not rid:
        return {"available": False, "why": "No repo yet. Open Claude Code in a git repo; LFG builds its graphs "
                                           "on the first session."}
    if view in ("conflicts", "conflict", "conflict_prs"):  # Resolve conflicts: what's stopped, one of them, PRs
        from . import conflicts as CF
        try:
            if view == "conflict":
                return CF.detail(rid, _arg(q, "id"))
            if view == "conflict_prs":  # your PRs and their stacks, each against the branch it sits on
                return CF.pr_stacks(rid, fetch=_arg(q, "fresh") == "1")
            return dict(CF.branches(rid), checkouts=CF.checkouts(rid))
        except CF.Invalid as e:
            return {"available": False, "why": str(e)}
    if view == "issues":
        return dash.issues(rid, _arg(q, "branch"))
    if view == "sonar_cloud":
        from . import sonar as SQ
        root = dash.repo_root(rid)
        return (SQ.cloud(root) or {"found": False}) if root and os.path.isdir(root) else {"found": False}
    if view in ("prs", "pr", "pr_outgoing", "mine", "triage", "triage_out", "pr_diff", "pr_fresh"):
        from . import prreview as PR
        root = dash.repo_root(rid)
        if not root or not os.path.isdir(root):
            return {"available": False, "why": "LFG doesn't know where this project is on disk"}
        try:
            if view == "prs":
                return PR.pending(rid, root, fresh=_arg(q, "fresh") == "1")
            if view == "pr":
                return PR.detail(rid, root, _arg(q, "n"))
            if view == "mine":
                return PR.mine(rid, root, fresh=_arg(q, "fresh") == "1")
            if view == "triage":
                return PR.triage_detail(rid, root, _arg(q, "n"))
            if view == "triage_out":
                return PR.replies_out(rid, _arg(q, "n"))
            if view == "pr_fresh":  # what Start fresh would clear, and the fixes still uncommitted
                return PR.fresh_info(rid, root, _arg(q, "n"))
            if view == "pr_diff":
                from . import prdiff as PD
                try:
                    return PD.diff(rid, root, _arg(q, "n"), fresh=_arg(q, "fresh") == "1")
                except PD.Invalid as e:
                    return {"available": False, "why": str(e)}
            return PR.outgoing(rid, _arg(q, "n"))
        except PR.Invalid as e:
            return {"available": False, "why": str(e)}
    if view in ("sessions", "session"):  # Claude Code sessions run from the dashboard
        from . import claudesess as CS
        root = dash.repo_root(rid)
        if view == "session":
            d = CS.detail(rid, root, _arg(q, "id"))
            if isinstance(d, dict):
                d.update(_sess_meta().get(str(d.get("id") or ""), {}))
            return d
        out = CS.listing(rid, root)
        meta = _sess_meta()
        for s in out.get("sessions") or []:
            s.update(meta.get(str(s.get("id") or ""), {}))
            # LFG's one-job sessions (a PR review, a question on lines, a fix run, a side chat): Luxe opens them
            # from where they began and keeps them out of your list of chats
            s["side"] = bool(s.get("thread")) or CS.is_side(s.get("title"))
        if _arg(q, "all") != "1":  # threads and generated-text sessions open from where they were made,
            # not from the Sessions list
            out["threads"] = [s for s in out.get("sessions") or [] if s.get("thread")]
            out["sessions"] = [s for s in out.get("sessions") or []
                               if not s.get("thread") and not s.get("hidden")]
        return out
    if view == "session_find":  # a pasted session id (or `claude --resume <id>`, or a transcript path) to resume
        from . import claudesess as CS
        return CS.find(_arg(q, "q"), rid, dash.repo_root(rid))
    if view == "session_changes":  # every file a session changed, as diffs, from its transcript
        from . import claudesess as CS
        return CS.changes(rid, dash.repo_root(rid), _arg(q, "id"), _arg(q, "into") or "")
    if view == "models":  # the models your Claude Code offers, and the one LFG uses for reviews by default
        from . import claudesess as CS
        from . import prreview as PR
        return {"models": CS.models(), "review_default": PR.review_model(), "check": CS.model_check_state(),
                "settings_model": CS.settings_model()}
    if view == "session_where":
        from . import claudesess as CS
        return CS.where(rid, dash.repo_root(rid))
    if view in ("session_image", "session_context"):  # an image from a transcript; how full the context is
        from . import claudesess as CS
        try:
            if view == "session_image":
                return CS.image(_arg(q, "id"), dash.repo_root(rid), _arg(q, "u"), _arg(q, "i") or "0")
            return CS.live(_arg(q, "id")).context()
        except (CS.Invalid, ValueError) as e:
            return {"available": False, "why": str(e)}
    if view in ("session_suggest", "session_files"):
        from . import claudesess as CS
        root = dash.repo_root(rid)
        return CS.suggestions(rid, root) if view == "session_suggest" else CS.files(root, _arg(q, "q"))
    if view == "runs":
        return dash.runs(rid, _arg(q, "branch"))
    if view == "runs_search":  # vector search over what each run is about (local only)
        return dash.search_runs(rid, _arg(q, "q"))
    if view == "run":
        return dash.run_detail(rid, os.path.basename(_arg(q, "run")))
    if view == "file":
        return dash.run_file(rid, os.path.basename(_arg(q, "run")), _arg(q, "f"))
    if view == "code":
        return dash.code(rid)
    if view == "architecture":
        return dash.architecture(rid)
    if view == "docs":
        return dash.docs_index(rid)
    if view == "doc":
        return dash.doc(rid, _arg(q, "src"), _arg(q, "path"))
    if view == "knowledge_local":
        return {"items": dash.knowledge_list(rid), "dir": dash.knowledge_dir(rid)}
    if view == "view":
        return graph_view(rid, _arg(q, "kind"))
    if view == "reviews":
        return dash.reviews(rid, _arg(q, "branch"))
    if view == "security":
        return dash.security(rid, _arg(q, "branch"))
    if view == "branches":
        return dash.branches(rid)
    if view == "updates_job":
        from . import updates as UP
        return dict(UP.job(), source=UP.source_root(), status_now=UP.status())
    if view == "usage":
        return dash.usage(rid, int(_arg(q, "days")) if (_arg(q, "days") or "").isdigit() else 30)
    if view == "graphs":
        return dash.graph_state(rid)
    if view in ("insight_files", "insight_review", "insight_hotspots", "insight_explain", "insight_why",
                "insight_tests"):
        from . import insights as IN
        return IN.view(view, rid, q)
    return {"available": False, "why": "unknown view"}


MAX_BODY = 600_000
MAX_UPLOAD = 28_000_000  # a file dropped on a session's composer, base64 in JSON (files up to 20 MB)


def save(what, body):
    if what in ("workflow_save", "workflow_delete", "workflow_run", "workflow_cancel", "workflow_resume",
                "workflow_run_delete"):  # the Luxe flow builder: local, explicit, never auto-runs
        from . import workflows as W
        wf_rid = _rid({"repo": [str(body.get("repo") or "")]})
        try:
            if what == "workflow_save":
                try:
                    return {"ok": True, "workflow": W.save_workflow(body.get("workflow") or {}, wf_rid or "")}
                except W.Invalid as e:
                    return {"ok": False, "why": "; ".join(e.problems) if getattr(e, "problems", None) else str(e)}
            if what == "workflow_delete":
                return {"ok": True, "result": W.delete_workflow(str(body.get("id") or ""), wf_rid or "")}
            if what == "workflow_run":
                run = W.start_run(str(body.get("id") or ""), body.get("params") or {}, wf_rid or "")
                return {"ok": True, "run": run}
            if what == "workflow_cancel":
                return {"ok": True, "result": W.cancel_run(str(body.get("run") or body.get("id") or ""))}
            if what == "workflow_resume":
                return {"ok": True, "result": W.resume_run(str(body.get("run") or body.get("id") or ""),
                                                            str(body.get("choice") or ""), bool(body.get("confirm")))}
            return {"ok": True, "result": W.delete_run(str(body.get("run") or body.get("id") or ""))}
        except (W.Invalid, ValueError) as e:
            raise S.Invalid(str(e)) from None
    if what in ("luxe_draft", "luxe_commit", "luxe_pr"):  # Luxe's finishing moves; a PR after the user confirmed it
        from . import luxe as LX
        rid = _rid({"repo": [str(body.get("repo") or "")]})
        root = dash.repo_root(rid) if rid else None
        try:
            if what == "luxe_draft":
                return LX.draft(root, "pr" if body.get("kind") == "pr" else "commit", body.get("hint") or "")
            if what == "luxe_draft_session":
                return LX.draft_session(rid, root, "pr" if body.get("kind") == "pr" else "commit")
            if what == "luxe_packet":
                return LX.packet(rid or "")
            if what == "luxe_commit":
                return LX.commit(root, body.get("title"), body.get("body") or "", rid=rid or "")
            return LX.create_pr(root, body.get("title"), body.get("body") or "", bool(body.get("draft")),
                                str(body.get("branch") or ""), rid=rid or "")
        except LX.Invalid as e:
            raise S.Invalid(str(e)) from None
    if what.startswith("desktop_"):  # local desktop actions; external writes still belong to their own confirmations
        from . import desktop as D
        try:
            if what == "desktop_preferences":
                return D.save_preferences(body.get("values"))
            if what == "desktop_keep_awake":
                return D.set_keep_awake(str(body.get("mode") or "off"))
            if what == "desktop_keep_awake_for":
                return D.keep_awake_for(body.get("minutes"))
            if what == "desktop_allow_sleep":
                return D.allow_sleep_now()
            if what == "desktop_active_work":
                return D.set_active_work(bool(body.get("active")))
            if what == "desktop_work_correct":
                from . import workgraph as WG
                return WG.save_correction(str(body.get("repo") or ""), str(body.get("action") or ""),
                                          body.get("payload") or {})
            if what == "desktop_brain_propose":
                from . import brain as B
                return B.propose(body.get("item") or body)
            if what == "desktop_brain_accept":
                from . import brain as B
                return B.accept(str(body.get("id") or ""), body.get("scope"))
            if what == "desktop_brain_share_all":
                from . import brain as B
                return B.share_all(body.get("repo") or None, bool(body.get("dry_run")))
            if what == "desktop_brain_status":
                from . import brain as B
                return B.set_status(str(body.get("id") or ""), str(body.get("status") or ""),
                                    str(body.get("superseded_by") or ""))
            if what == "desktop_brain_verify":
                from . import brain as B
                return B.verify(str(body.get("id") or ""), body.get("root"))
            if what == "desktop_brain_export":
                from . import share as SH
                return SH.export_bundle(body.get("dest"), body.get("repo"), body.get("ids"),
                                        bool(body.get("include_personal")), bool(body.get("zip")),
                                        body.get("author") or "")
            if what == "desktop_brain_receive":
                from . import share as SH
                return SH.receive(body.get("files"))
            if what == "desktop_brain_import_preview":
                from . import share as SH
                return SH.preview_import(body.get("path"))
            if what == "desktop_brain_import":
                from . import share as SH
                return SH.apply_import(body.get("path"), body.get("choices") or {})
            if what == "desktop_jira_config":
                from .integrations import issues as I
                return I.save_jira_config(body.get("base_url"), body.get("email"), body.get("token") or "")
            if what == "desktop_jira_issue":
                from .integrations import issues as I
                return I.jira_issue(body.get("key"))
            if what == "desktop_jira_comment":
                from .integrations import issues as I
                return I.jira_comment(body.get("key"), body.get("text"), bool(body.get("confirmed")))
            if what == "desktop_vercel_token":
                from .integrations import vercel as V
                return V.save_token(body.get("token"))
            if what == "desktop_vercel_deployments":
                from .integrations import vercel as V
                return V.deployments(body.get("project") or "", body.get("sha") or "")
            if what == "desktop_github_actions":
                from .integrations import github as GH
                return GH.actions(body.get("root") or "", body.get("branch") or "",
                                  sha=body.get("sha") or "")
            if what == "desktop_github_rerun":
                from .integrations import github as GH
                return GH.rerun_failed(body.get("root") or "", body.get("run_id"),
                                       bool(body.get("confirmed")))
            if what == "desktop_docker":
                from .integrations import docker as DK
                if body.get("action") == "containers":
                    return DK.containers(all=True)
                if body.get("action") == "stats":
                    return DK.stats()
                if body.get("action") == "logs":
                    return DK.logs(body.get("name"), body.get("tail") or 100)
                return DK.status()
            if what == "desktop_docker_action":
                from .integrations import docker as DK
                return DK.action(body.get("name"), body.get("action"), bool(body.get("confirmed")))
            if what == "desktop_share":
                from .integrations import manager as IM
                return IM.share_item(body.get("id"), body.get("channel") or "slack")
            if what == "desktop_open_docker":  # the Connections page's Open Docker button
                if sys.platform != "darwin":
                    raise S.Invalid("Start Docker yourself on this system")
                cp = subprocess.run(["/usr/bin/open", "-a", "Docker"], capture_output=True, timeout=15)
                if cp.returncode:
                    raise S.Invalid("Docker Desktop isn't installed: turn on the Ship check pack in Feature packs")
                return {"ok": True}
            if what in ("desktop_install", "desktop_install_open", "desktop_relaunch"):
                from . import desktop_install as DI
                try:
                    if what == "desktop_relaunch":
                        return DI.relaunch()
                    return DI.install(bool(body.get("confirmed"))) if what == "desktop_install" else DI.open_app()
                except DI.Invalid as e:
                    raise D.Invalid(str(e)) from None
            if what == "desktop_open_workspace":
                return D.open_workspace(body.get("repo"), body.get("branch") or "", body.get("path") or "")
            if what == "desktop_open_editor":
                return D.open_editor(body.get("root"), body.get("path") or "", body.get("line") or 1,
                                     body.get("editor") or "auto")
            if what == "desktop_reveal":
                return D.reveal(body.get("path"))
            if what == "desktop_open_iterm":
                return D.open_iterm(body.get("root"), body.get("profile") or "")
            if what == "desktop_check_limits":
                from . import claudesess as CS
                try:
                    return CS.check_limits()
                except CS.Invalid as e:
                    raise D.Invalid(str(e)) from None
            if what == "desktop_memory_action":
                return D.memory_action(str(body.get("action") or ""), body.get("pid"),
                                       bool(body.get("confirmed")))
            raise D.Invalid("unknown desktop action")
        except (D.Invalid, ValueError) as e:
            raise S.Invalid(str(e)) from None
    if what == "config":
        return S.save_config(body.get("values"))
    if what == "skill":
        return S.save_skill(body.get("name"), body.get("text"))
    if what == "skill_reset":
        return S.reset_skill(body.get("name"))
    if what == "claudemd":
        return S.save_claude_md(body.get("text"))
    if what == "ollama_pull":
        return S.pull_model(body.get("name"))
    if what == "storage_cleanup":
        return S.cleanup(body.get("ids"))
    if what == "rule":
        return S.save_rule(body.get("name"), body.get("text"))
    if what == "rule_reset":
        return S.reset_rule(body.get("name"))
    if what.startswith("pr_") or what == "review_talk":
        return pr_action(what, body)
    if what == "session_meta":  # pin a session, or give it your own tags (kept by LFG, not in the transcript)
        return _sess_meta_set(body)
    if what.startswith("term_"):
        return term_action(what, body)
    if what.startswith("editor_"):
        return editor_action(what, body)
    if what.startswith("conflict_"):
        return conflict_action(what, body)
    if what.startswith("todo_"):
        return todo_action(what, body)
    if what.startswith("sess_"):
        return session_action(what, body)
    if what == "sonar_scan":
        return sonar_scan(str(body.get("repo") or ""))
    if what == "run_needed":
        rid = _rid({"repo": [str(body.get("repo") or "")]})
        try:
            return dash.set_needed(rid, body.get("run"), bool(body.get("needed")))
        except ValueError as e:
            raise S.Invalid(str(e)) from None
    if what in ("onboarding_save", "feature_toggle", "pages_show_all", "feature_suggestion"):
        from . import onboard as OB
        if what == "feature_suggestion":
            return OB.answer_suggestion(body.get("feature"), body.get("answer") == "yes")
        if what == "onboarding_save":
            return OB.choose(body.get("features"), everything=bool(body.get("skip")))
        if what == "feature_toggle":
            return OB.toggle(body.get("feature"), bool(body.get("enabled")))
        return OB.set_show_all(body.get("on"))
    if what in ("doc_save", "knowledge_add"):
        rid = _rid({"repo": [str(body.get("repo") or "")]})
        if not rid:
            raise S.Invalid("open a project first")
        return dash.doc_save(rid, body) if what == "doc_save" else dash.knowledge_add(rid, body)
    if what == "github_star":  # the user clicked Star: the only way the dashboard writes to GitHub
        from . import ghstar
        return ghstar.star()
    if what == "models_check":  # after you confirmed: one tiny request per model, to see which ones work
        from . import claudesess as CS
        try:
            return CS.check_models()
        except CS.Invalid as e:
            raise S.Invalid(str(e)) from None
    if what == "engine_restart":
        if Handler.desktop_token:
            raise S.Invalid("LFG Desktop restarts the whole app instead")
        restart_soon()
        return {"ok": True, "restarting": True}
    if what == "updates_apply":
        from . import updates as UP
        try:
            return dict(UP.apply(bool(body.get("confirmed"))), ok=True)
        except ValueError as e:
            raise S.Invalid(str(e)) from None
    if what == "updates_check":
        from . import updates as UP
        return UP.check()
    if what == "run_checks":
        return run_checks(_rid({"repo": [str(body.get("repo") or "")]}), body.get("run"))
    if what == "graphs_build":
        return build_graphs(body.get("repo"), body.get("what"))
    from . import control as K
    actions = {
        "repo_on": lambda: K.repo_on(body.get("root")), "repo_off": lambda: K.repo_off(body.get("root")),
        "everywhere": lambda: K.everywhere(body.get("on")), "headroom": lambda: K.headroom_scope(body.get("scope")),
        "hardened": lambda: K.hardened(body.get("on")), "pack_add": lambda: K.pack_add(body.get("name")),
        "pack_remove": lambda: K.pack_remove(body.get("name")), "change_undo": lambda: K.change_undo(body.get("id")),
        "legacy_fix": lambda: K.legacy_fix(body.get("id")),
        "skill_auto": lambda: K.skill_auto(body.get("id"), bool(body.get("auto"))),
        "tour_done": lambda: K.tour_done(body.get("name"), body.get("how")),
        "omnigraph_restart": K.omnigraph_restart, "sonar_apply": K.sonar_apply,
    }
    if what in actions:
        res = actions[what]()
        return res if isinstance(res, dict) else {"result": res}
    raise S.Invalid("unknown setting")


def session_action(what, body):
    """The Sessions page: start, continue, message, answer a permission prompt, change mode, stop or end a session.
    Each runs Claude Code in the project's checkout, as you would in a terminal there."""
    from . import claudesess as CS
    rid = _rid({"repo": [str(body.get("repo") or "")]})
    root = dash.repo_root(rid) if rid else None
    sid = str(body.get("id") or "")
    try:
        if what == "sess_start":
            th = _thread_meta(body.get("thread")) if body.get("thread") else None
            r = CS.start(rid, root, body.get("text"), body.get("model"), body.get("mode") or "default",
                         where=body.get("where"), attachments=body.get("attachments"))
            if th and isinstance(r, dict) and r.get("id"):  # a thread on a change: hidden from the Sessions list
                _sess_meta_set({"id": r["id"], "thread": th})
            return r
        if what == "sess_upload":
            return CS.upload(body.get("name"), str(body.get("type") or ""), body.get("data"))
        if what == "sess_fork":
            return CS.fork(rid, root, sid, str(body.get("at") or ""), body.get("text"), body.get("attachments"))
        if what in ("sess_rewind", "sess_rewind_preview"):  # a saved session is started again to rewind it
            CS.resume(rid, root, sid)
            live = CS.live(sid)
            for _ in range(50):  # it's ready once Claude Code has answered `initialize`
                if live.state != "starting":
                    break
                time.sleep(0.1)
            msg = str(body.get("message") or "")
            if not re.match(r"^[0-9a-f-]{36}$", msg):
                raise CS.Invalid("pick a message to rewind to")
            if what == "sess_rewind_preview":
                return live.rewind_preview(msg)
            return live.rewind(msg, str(body.get("what") or ""))
        if what == "sess_compact":
            return {"status": CS.live(sid).say("/compact " + CS._one_line(body.get("focus"))[:300]
                                               if body.get("focus") else "/compact")}
        if what == "sess_resume":
            return CS.resume(rid, root, sid)
        if what == "sess_say":
            att = body.get("attachments")
            return {"status": CS.live(sid).say(CS._check(body.get("text"), att), att)}
        if what == "sess_decide":
            CS.live(sid).decide(str(body.get("request") or ""), str(body.get("decision") or ""),
                                answers=body.get("answers"), message=str(body.get("message") or ""))
            return {"saved": True}
        if what == "sess_model":
            return CS.set_model(sid, body.get("model"))
        if what == "sess_mode":
            CS.live(sid).set_mode(str(body.get("mode") or ""))
            return {"saved": True}
        if what == "sess_interrupt":
            CS.live(sid).interrupt()
            return {"saved": True}
        if what == "sess_end":
            CS.live(sid).stop()
            return {"saved": True}
        if what in ("wt_merge", "wt_merge_all", "wt_remove"):  # the worktrees on the Sessions page
            from . import worktree as W
            try:
                if what == "wt_remove":
                    return W.remove(root, str(body.get("name") or ""))
                if what == "wt_merge_all":
                    into = str(body.get("into") or "")
                    return {"done": W.merge_all(root, into, True, bool(body.get("merge_commit")))}
                return W.merge(root, str(body.get("name") or ""), str(body.get("into_branch") or "") or None,
                               bool(body.get("remove")),
                               bool(body.get("merge_commit")))
            except W.NeedsMergeCommit as e:
                return {"needs_merge_commit": True, "why": str(e)}
            except (ValueError, RuntimeError) as e:
                raise CS.Invalid(str(e)) from None
        if what == "sess_delete":  # moved to ~/.lfg/trash/sessions, after you confirmed
            return CS.delete(rid, root, body.get("ids"))
        if what == "thread_delete":  # a thread on a change, and its session (ended first if it's running)
            lv = CS._LIVE.get(sid) if re.match(r"^[0-9a-f-]{36}$", sid) else None
            if lv and lv.state not in ("ended", "saved"):
                lv.stop()
                for _ in range(30):
                    if lv.state in ("ended", "saved"):
                        break
                    time.sleep(0.1)
            r = CS.delete(rid, root, [sid])
            meta = _sess_meta()
            if r.get("deleted") or not CS.transcript(sid, root):
                meta.pop(sid, None)
                C.write_json(_sess_meta_path(), meta)
                r["removed"] = True
            return r
        if what == "sess_rename":  # as Claude Code's /rename: the terminal and the desktop app see it too
            return CS.rename(sid, root, body.get("title"))
    except CS.Invalid as e:
        raise S.Invalid(str(e)) from None
    raise S.Invalid("unknown action")


def conflict_action(what, body):
    """Resolve conflicts: save a file as picked, abort, explain again, check branches or a PR, merge a check."""
    from . import conflicts as CF
    rid = _rid({"repo": [str(body.get("repo") or "")]})
    if not rid:
        raise S.Invalid("pick a project first")
    try:
        if what == "conflict_save":
            return CF.save(rid, str(body.get("id") or ""), str(body.get("file") or ""), str(body.get("digest") or ""),
                           body.get("choices"))
        if what == "conflict_abort":
            return CF.abort(rid, str(body.get("id") or ""))
        if what == "conflict_explain":
            return CF.again(rid, str(body.get("id") or ""))
        if what == "conflict_check":  # would these two branches conflict? (nothing checked out or changed)
            return CF.check(rid, str(body.get("base") or ""), str(body.get("other") or ""))
        if what == "conflict_merge":  # run a checked merge for real, to resolve it
            return CF.start_check(rid, str(body.get("id") or ""))
        if what == "conflict_pr_check":  # one PR's update: its base merged into its branch, checked first
            return CF.pr_check(rid, int(body.get("n") or 0))
        if what == "conflict_apply":  # merge a checked pair with the sides picked, commit it, move the base branch
            return CF.apply_check(rid, str(body.get("id") or ""), body.get("picks"))
    except (CF.Invalid, ValueError) as e:
        raise S.Invalid(str(e)) from None
    raise S.Invalid("unknown action")


def _sess_meta_path():
    return C.lfg_path("state", "session-meta.json")


def _sess_meta():
    m = C.read_json(_sess_meta_path(), {}) or {}
    return m if isinstance(m, dict) else {}


def _thread_meta(t):
    """{path, from, to, kind, q}: the lines of a change a thread is about, or None. Small and checked."""
    if not isinstance(t, dict):
        return None
    path = str(t.get("path") or "")[:400]
    if not path or "\x00" in path:
        raise S.Invalid("a thread needs the file it's about")
    try:
        a, b = int(t.get("from") or 0), int(t.get("to") or 0)
    except (TypeError, ValueError):
        raise S.Invalid("a thread needs the lines it's about") from None
    kind = str(t.get("kind") or "ask")
    if kind not in ("ask", "explain", "fix", "test"):
        kind = "ask"
    return {"path": path, "from": max(0, a), "to": max(a, b), "kind": kind, "q": str(t.get("q") or "")[:600],
            "at": int(time.time())}


def _sess_meta_set(body):
    """{id, pinned?, labels?}: your pin and tags for a session, saved in ~/.lfg/state/session-meta.json."""
    sid = str(body.get("id") or "")
    if not re.match(r"^[0-9a-f-]{36}$", sid):
        raise S.Invalid("that isn't a session")
    meta = _sess_meta()
    cur = dict(meta.get(sid) or {})
    if "pinned" in body:
        cur["pinned"] = bool(body.get("pinned"))
    if "thread" in body:
        cur["thread"] = _thread_meta(body.get("thread"))
    if "hidden" in body:
        cur["hidden"] = bool(body.get("hidden"))
    if "labels" in body:
        labels = []
        for x in body.get("labels") or []:
            x = re.sub(r"[^\w .:/#+-]", "", str(x)).strip()[:24]
            if x and x.lower() not in [y.lower() for y in labels]:
                labels.append(x)
        cur["labels"] = labels[:8]
    cur = {k: v for k, v in cur.items() if v}
    if cur:
        meta[sid] = cur
    else:
        meta.pop(sid, None)
    C.ensure_dir(os.path.dirname(_sess_meta_path()))
    C.write_json(_sess_meta_path(), meta)
    return dict(cur, id=sid, saved=True)


def term_action(what, body):
    """The terminal panel: open a shell in the project's folder, type into it, resize it, close it."""
    from . import term as TM
    try:
        if what == "term_open":
            rid = _rid({"repo": [str(body.get("repo") or "")]})
            t = TM.open_term(dash.repo_root(rid) if rid else None, body.get("cols"), body.get("rows"), rid or "")
            C.audit("terminal-open", {"cwd": t["cwd"]})
            return t
        if what == "term_input":
            return TM.send(body.get("id"), body.get("data"))
        if what == "term_resize":
            TM.get(body.get("id")).resize(body.get("cols"), body.get("rows"))
            return {"saved": True}
        if what == "term_close":
            return TM.close(body.get("id"))
        if what == "term_rename":
            return TM.rename(body.get("id"), body.get("name"))
    except TM.Invalid as e:
        raise S.Invalid(str(e)) from None
    raise S.Invalid("unknown action")


def editor_action(what, body):
    """The Editor page: save a file the user is editing, or replace matches in files they picked."""
    from . import editor as E
    rid = _rid({"repo": [str(body.get("repo") or "")]})
    root = dash.repo_root(rid) if rid else None
    if not root or not os.path.isdir(root):
        raise S.Invalid("LFG doesn't know where this project is on disk")
    if what == "editor_save":
        text = body.get("text")
        note = ""
        if body.get("format"):
            try:
                fmt = E.format(root, str(body.get("path") or ""), text)
                if fmt.get("formatted"):
                    text = fmt.get("text", text)
                elif fmt.get("missing"):
                    note = "missing:" + fmt["missing"]
                elif fmt.get("error"):
                    note = fmt["error"]
            except E.Invalid:
                raise
            except Exception:
                note = ""
        res = E.write(root, str(body.get("path") or ""), text,
                      mtime=body.get("mtime"), force=bool(body.get("force")), create=bool(body.get("create")),
                      eol=body.get("eol"), encoding=body.get("encoding") or "utf-8")
        if body.get("format"):
            res["text"] = text
        if note:
            res["formatNote"] = note
        return res
    if what == "editor_check":
        return E.check(root, str(body.get("path") or ""), body.get("text"))
    if what == "editor_mkdir":
        return E.mkdir(root, str(body.get("path") or ""))
    if what == "editor_rename":
        return E.rename(root, str(body.get("path") or ""), str(body.get("newPath") or body.get("new_path") or ""))
    if what == "editor_delete":
        return E.delete(root, str(body.get("path") or ""))
    if what == "editor_revert":
        return E.revert(root, str(body.get("path") or ""), body.get("hunk") if body.get("hunk") else None)
    if what in ("editor_ask", "editor_fix_start"):
        from . import claudesess as CS
        try:
            if what == "editor_ask":
                return E.ask(rid, root, body.get("question"), body.get("diff") or "", body.get("files") or [],
                             body.get("anchor") or "", body.get("shown") or "")
            return E.fix_start(rid, root, body.get("problem"), body.get("files") or [])
        except (CS.Invalid, ValueError) as e:
            raise S.Invalid(str(e)) from None
    if what == "editor_fix_diff":
        return E.fix_diff(root, str(body.get("worktree") or ""))
    if what == "editor_fix_apply":
        return E.apply_fix(root, str(body.get("worktree") or ""))
    if what == "editor_fix_discard":
        return E.discard_fix(root, str(body.get("worktree") or ""))
    if what == "editor_fix_cleanup":
        return E.cleanup_fix(rid, root, str(body.get("worktree") or ""), body.get("id"))
    if what == "editor_replace":
        return E.replace_all(root, str(body.get("q") or ""), str(body.get("replacement") or ""),
                             regex=bool(body.get("regex")), case=bool(body.get("case")), word=bool(body.get("word")),
                             include=str(body.get("include") or ""), exclude=str(body.get("exclude") or ""),
                             paths=body.get("paths") or [])
    raise S.Invalid("unknown action")


def todo_action(what, body):
    """The Todos page. `todo_linear` files one Linear issue, only from its Create Linear ticket button."""
    from . import todos as T
    tid = str(body.get("id") or "")
    try:
        if what == "todo_add":
            return T.add(body.get("text"), repo=body.get("repo"), notes=body.get("notes") or "")
        if what == "todo_update":
            return T.update(tid, text=body.get("text"), notes=body.get("notes"), status=body.get("status"))
        if what == "todo_delete":
            return T.delete(tid)
        if what == "todo_linear":  # the Create Linear ticket button, after the user confirmed the exact text
            return T.create_linear(tid, body.get("title"), body.get("description") or "", body.get("team") or "",
                                   body.get("project") or "", body.get("assignee") or "")
        if what in ("todo_linear_refresh", "todo_linear_set"):  # the todo's ticket: read it again, or one change
            from . import lintick as LT
            t = T._find(T._load(), tid)
            key = (t.get("linear") or {}).get("key")
            if not key:
                raise T.Invalid("this todo has no Linear ticket")
            try:
                if what == "todo_linear_refresh":
                    return {"reading": LT.refresh([key], fresh_team=bool(body.get("team")))}
                r = LT.act(key, str(body.get("kind") or ""), body.get("value"), body.get("parent") or None)
                if body.get("kind") == "state":  # the todo moves with it now, not at the next read
                    kind = next((x.get("type") for x in LT.team_meta(key.split("-")[0]).get("statuses") or []
                                 if x.get("name") == body.get("value")), None)
                    if LT.FROM_LINEAR.get(kind):
                        T.update(tid, status=LT.FROM_LINEAR[kind], push=False)
                return r
            except LT.Invalid as e:
                raise T.Invalid(str(e)) from None
    except T.Invalid as e:
        raise S.Invalid(str(e)) from None
    raise S.Invalid("unknown action")


def build_graphs(rid, what):
    """Start building/refreshing a repo's code map (or its docs) in the background, like the hooks do."""
    from . import docs as D
    from . import graphs as G
    root = dash.repo_root(rid) if rid in dash.repo_ids() else None
    if not root or not os.path.isdir(root):
        raise S.Invalid("LFG doesn't know where this project is on disk; run `lfg init` in it once")
    if what == "docs":
        D.spawn_background(root)
    elif what in ("update", "rebuild"):
        G.spawn_background(root, rebuild=what == "rebuild")
    else:
        raise S.Invalid("unknown action")
    return {"started": what}


def pr_action(what, body):
    """The Reviews page's actions. They spend AI tokens (start, ask, update), change the reviewer's draft, remove a
    worktree, or write to GitHub (only `pr_post` and `pr_request_reviews`, each after the user confirmed)."""
    from . import prreview as PR
    rid = str(body.get("repo") or "")
    root = dash.repo_root(rid) if rid in dash.repo_ids() else None
    if not root or not os.path.isdir(root):
        raise S.Invalid("LFG doesn't know where this project is on disk")
    n = body.get("n")
    try:
        if what == "pr_start":
            return PR.start(rid, root, n, focus=body.get("focus") or "", model=body.get("model") or "",
                            attachments=body.get("attachments"))
        if what == "pr_ask":  # the review's chat, or one question's discussion
            return PR.ask(rid, root, n, body.get("text"), q=body.get("q") or None)
        if what == "review_talk":  # the review's talk-through: a real session scoped to the PR
            return PR.talk(rid, root, n, body.get("text") or "")
        if what == "pr_comment_add":  # your own comment on lines picked in the Diff tab, posted with the review
            return PR.add_comment(rid, n, body.get("path"), body.get("start"), body.get("end"), body.get("body"),
                                  body.get("severity") or "")
        if what == "pr_comment_remove":
            return PR.remove_comment(rid, n, str(body.get("id") or ""))
        if what == "pr_draft":
            return PR.save_draft(rid, n, body.get("draft"))
        if what == "pr_update":
            return PR.update(rid, root, n)
        if what == "pr_post":
            return PR.post(rid, root, n)
        if what == "pr_close":
            return PR.close(rid, root, n)
        if what == "pr_upload":  # a file attached for the review's AI, kept in ~/.lfg/uploads as Studio does
            from . import claudesess as CS
            try:
                return CS.upload(body.get("name"), str(body.get("type") or ""), body.get("data"))
            except CS.Invalid as e:
                raise PR.Invalid(str(e)) from None
        if what == "pr_start_fresh":  # clear this PR's review (archived) and keep or stash its fixes
            return PR.start_fresh(rid, root, n, fixes=str(body.get("fixes") or "keep"))
        if what == "pr_backlog":  # your review backlog: add, take off, reorder (kept on this computer)
            return PR.backlog_set(rid, add=body.get("add"), remove=body.get("remove"), order=body.get("order"))
        if what == "pr_request_reviews":  # ask the people on your PR for a review (again), after you confirmed
            return PR.request_reviews(rid, root, n, body.get("people"))
        if what == "pr_triage":
            return PR.triage(rid, root, n, focus=body.get("focus") or "", model=body.get("model") or "",
                             attachments=body.get("attachments"))
        if what == "pr_decide":
            return PR.decide(rid, n, body.get("decisions"))
        if what == "pr_replies":
            return PR.post_replies(rid, root, n)
        if what == "pr_fixlist":
            return PR.fixlist(rid, n, remove=body.get("remove"), add=body.get("add"))
        if what == "pr_fixall":
            return PR.fix_all(rid, root, n)
        if what == "pr_chat_fix":  # the review's chat asks for a change: a fix run on the PR's branch does it
            return PR.fix_from_chat(rid, root, n, body.get("text"))
        if what in ("pr_diff_ask", "pr_diff_thread"):  # the Diff tab: local AI threads, never sent to GitHub
            from . import prdiff as PD
            try:
                if what == "pr_diff_ask":
                    return PD.ask(rid, root, n, body.get("text"), thread=body.get("thread"), path=body.get("path"),
                                  side=body.get("side") or "new", start=body.get("start"), end=body.get("end"))
                return PD.thread_action(rid, n, body.get("thread"), body.get("action"))
            except PD.Invalid as e:
                raise S.Invalid(str(e)) from None
    except PR.Invalid as e:
        raise S.Invalid(str(e)) from None
    raise S.Invalid("unknown action")


def sonar_scan(rid):
    """Start `lfg sonar scan` for the repo's checkout in the background (the Checks page's Scan now button)."""
    import subprocess
    import sys
    root = dash.repo_root(rid) if rid in dash.repo_ids() else None
    if not root or not os.path.isdir(root):
        raise S.Invalid("LFG doesn't know where this project is on disk")
    if (dash.sonar_view(rid) or {}).get("scanning"):
        return {"started": False, "running": True}
    lfg = C.lfg_bin() if os.path.exists(C.lfg_bin()) else os.path.abspath(sys.argv[0])
    log = os.path.join(C.ensure_dir(C.lfg_path("repos", rid)), "sonar-scan.log")
    fd = os.open(log, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as out:
        p = subprocess.Popen([sys.executable, lfg, "sonar", "scan"], cwd=root, stdout=out, stderr=out,
                             stdin=subprocess.DEVNULL, start_new_session=True, close_fds=True)
    C.write_json(C.lfg_path("repos", rid, "sonar-running.json"), {"pid": p.pid, "started": C.now_iso()})
    return {"started": True}


def run_checks(rid, run):
    """Re-run `lfg gate` (lint, types, tests, build) for the repo's current run, in the background, where the run's
    code is: its worktree when it has one, else the repo. Only the current run, since that is where the gate
    writes ready.json."""
    import subprocess
    import sys
    root = dash.repo_root(rid) if rid in dash.repo_ids() else None
    cur = C.current_run(rid) if root else None
    if not cur or os.path.basename(cur) != os.path.basename(str(run or "")):
        raise S.Invalid("Checks can only be re-run here for the project's current run; for another run, run "
                        "/lfg:check in it")
    if dash.checks_running(cur):
        return {"started": False, "running": True}
    meta = C.read_json(os.path.join(cur, "run.json"), {}) or {}
    where = next((w["path"] for w in meta.get("worktrees") or [] if os.path.isdir(w.get("path") or "")), root)
    lfg = C.lfg_bin() if os.path.exists(C.lfg_bin()) else os.path.abspath(sys.argv[0])
    logs = C.ensure_dir(os.path.join(cur, "gate-logs"))
    with open(os.path.join(logs, "gate.out"), "wb") as out:
        p = subprocess.Popen([sys.executable, lfg, "gate", "--json"], cwd=where, stdout=out, stderr=out,
                             stdin=subprocess.DEVNULL, start_new_session=True, close_fds=True)
    C.write_json(os.path.join(cur, "gate-running.json"), {"pid": p.pid, "started": C.now_iso(), "where": where})
    return {"started": True}


class Handler(http.server.BaseHTTPRequestHandler):
    server_version = "lfg-ui"
    sys_version = ""
    port = 0
    desktop_token = ""  # non-empty only for the Tauri-launched local engine; never logged

    def log_message(self, *a):
        pass

    def _desktop_request(self):
        """The Tauri shell's per-launch token. Browser mode keeps the Origin/header checks."""
        want = (self.desktop_token or "").encode("utf-8")
        got = (self.headers.get("X-LFG-Desktop") or "").encode("utf-8")
        return bool(want) and hmac.compare_digest(got, want)

    def _send(self, code, body, ctype, csp=PAGE_CSP, extra=None):
        data = body.encode() if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", (extra or {}).pop("Cache-Control", "no-store"))
        if csp:
            self.send_header("Content-Security-Policy", csp)
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):  # the page went away first (a reload, a cancelled poll)
            self.close_connection = True

    def do_GET(self):
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        if host not in ("127.0.0.1", "localhost"):  # DNS-rebinding guard
            return self._send(403, "forbidden", "text/plain")
        u = urllib.parse.urlsplit(self.path)
        if u.path in ("/", "/index.html"):
            return self._asset("index.html")
        if u.path in ("/luxe", "/luxe/"):  # LFG Luxe Edition: the editor-centred workspace
            return self._asset("luxe.html")
        if u.path == "/quick":  # LFG Desktop's floating Quick Ask box
            return self._asset("quick.html")
        if u.path.startswith("/assets/"):
            return self._asset(u.path[len("/assets/"):])
        if u.path.startswith("/api/"):
            # Browser: the dashboard's own X-LFG header. Desktop: the Tauri shell's per-launch token.
            if not self._desktop_request() and self.headers.get("X-LFG") != "1":
                return self._send(403, json.dumps({"why": "forbidden"}), "application/json")
            if u.path == "/api/unlocked":  # editing is always on; kept for pages that still ask
                return self._send(200, json.dumps({"ok": True}), "application/json")
            try:
                body = json.dumps(api(u.path[5:], urllib.parse.parse_qs(u.query)), default=str)
            except Exception as e:  # keep the dashboard up
                body = json.dumps({"available": False, "why": "error: %s" % type(e).__name__})
            return self._send(200, body, "application/json")
        if u.path.startswith("/static/"):
            return self._static(urllib.parse.unquote(u.path[len("/static/"):]))
        if u.path.startswith("/guide/"):
            return self._guide(urllib.parse.unquote(u.path[len("/guide/"):]))
        if u.path.startswith("/graphdata/"):
            return self._graphdata(urllib.parse.unquote(u.path[len("/graphdata/"):]))
        return self._send(404, "not found: %s" % html.escape(u.path), "text/plain")

    def do_POST(self):
        """Changes from the dashboard's own page only: same host and origin, the dashboard's header, and JSON."""
        def no(code, why):
            return self._send(code, json.dumps({"ok": False, "why": why}), "application/json")
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0]
        origins = {"http://%s:%d" % (h, self.port) for h in ("127.0.0.1", "localhost")}
        desktop = self._desktop_request()
        if host not in ("127.0.0.1", "localhost"):
            return no(403, "forbidden")
        if not desktop and (self.headers.get("Origin") not in origins or self.headers.get("X-LFG") != "1"):
            return no(403, "forbidden")
        u = urllib.parse.urlsplit(self.path)
        if not u.path.startswith("/api/save/"):
            return no(404, "not found")
        size = int(self.headers.get("Content-Length") or 0)
        limit = MAX_UPLOAD if u.path in ("/api/save/sess_upload", "/api/save/editor_save",
                                        "/api/save/editor_check", "/api/save/desktop_brain_receive") else MAX_BODY
        if not (self.headers.get("Content-Type") or "").startswith("application/json") or not 0 < size <= limit:
            return no(400, "expected a JSON body")
        try:
            body = json.loads(self.rfile.read(size))
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return no(400, "invalid JSON")
        try:
            res = save(u.path[len("/api/save/"):], body)
        except S.Invalid as e:
            return no(400, str(e))
        except Exception as e:  # keep the dashboard up, never echo internals
            return no(500, "could not save (%s)" % type(e).__name__)
        C.audit("ui-save", {"what": u.path[len("/api/save/"):], "name": body.get("name") or ""})
        res["ok"] = True
        return self._send(200, json.dumps(res), "application/json")

    def _asset(self, name):
        p = os.path.realpath(os.path.join(ASSETS, name))
        ext = p.rsplit(".", 1)[-1]
        if p.startswith(os.path.realpath(ASSETS) + os.sep) and ext in ASSET_TYPES and os.path.isfile(p):
            with open(p, "rb") as fh:
                return self._send(200, fh.read(), ASSET_TYPES[ext] + "; charset=utf-8")
        vendored = os.path.realpath(os.path.join(ASSETS, "vendor")) + os.sep
        if p.startswith(vendored) and ext in ("js", "css") and os.path.isfile(p + ".gz"):
            return self._vendored(p + ".gz", ASSET_TYPES[ext])
        return self._send(404, "not found", "text/plain")

    def _vendored(self, gz, ctype="text/javascript"):
        """A vendored library (ui_assets/vendor), kept gzipped: sent as it is to browsers that take gzip. Its name
        carries its version, so the browser may keep it."""
        with open(gz, "rb") as fh:
            data = fh.read()
        extra = {"Cache-Control": "public, max-age=31536000, immutable", "Vary": "Accept-Encoding"}
        if "gzip" in (self.headers.get("Accept-Encoding") or ""):
            extra["Content-Encoding"] = "gzip"
        else:
            data = gzip.decompress(data)
        return self._send(200, data, ctype + "; charset=utf-8", extra=extra)

    def _static(self, rel):
        """Tool-generated views under ~/.lfg/{graphs,ui,omnigraph}. Never JSON/DB files, never the repo."""
        p = os.path.realpath(os.path.join(C.LFG_HOME, rel))
        allowed = [os.path.realpath(C.lfg_path(d)) + os.sep for d in ("graphs", "ui", "omnigraph")]
        ext = p.rsplit(".", 1)[-1]
        if any(p.startswith(a) for a in allowed) and ext in ASSET_TYPES and os.path.isfile(p):
            with open(p, "rb") as fh:
                return self._send(200, fh.read(), ASSET_TYPES[ext] + "; charset=utf-8", csp=STATIC_CSP)
        return self._send(404, "not found", "text/plain")

    def _graphdata(self, rel):
        """Generated graph views (html/js/css/svg) in a known repo's graph data dir: `<rid>/<crg|graphify>/<file>`.
        Never graph.db/graph.json, never anything else in the repo."""
        from . import graphs as G
        parts = rel.split("/", 2)
        if len(parts) != 3 or parts[0] not in dash.repo_ids() or parts[1] not in G.DATA:
            return self._send(404, "not found", "text/plain")
        base = G.data_dir(parts[0], parts[1])
        if not base:
            return self._send(404, "not found", "text/plain")
        base = os.path.realpath(base)
        p = os.path.realpath(os.path.join(base, parts[2]))
        ext = p.rsplit(".", 1)[-1]
        if p.startswith(base + os.sep) and ext in ASSET_TYPES and os.path.isfile(p):
            with open(p, "rb") as fh:
                return self._send(200, fh.read(), ASSET_TYPES[ext] + "; charset=utf-8", csp=STATIC_CSP)
        return self._send(404, "not found", "text/plain")

    def _guide(self, name):
        """LFG's own user guide (docs/guide.html in the installed folder)."""
        base = os.path.realpath(os.path.join(dash.LFG_ROOT, "docs"))
        p = os.path.realpath(os.path.join(base, name))
        ext = p.rsplit(".", 1)[-1]
        if p.startswith(base + os.sep) and ext in ("html", "css", "svg") and os.path.isfile(p):
            with open(p, "rb") as fh:
                return self._send(200, fh.read(), ASSET_TYPES[ext] + "; charset=utf-8", csp=STATIC_CSP)
        return self._send(404, "not found", "text/plain")


def open_editor(port):
    """Open the dashboard with the edit key in the URL fragment (never sent to a server, never printed). On a Mac the
    URL goes to osascript on its stdin (not in its arguments, where `ps` would show the key), and its errors stay
    out of the terminal: a browser slow to answer ("AppleEvent timed out") still opens the tab when it catches up."""
    url = "http://127.0.0.1:%d/#unlock=%s" % (port, S.edit_key())
    if sys.platform != "darwin" or not C.which("osascript"):
        return webbrowser.open(url)
    try:
        cp = subprocess.run([C.which("osascript")], input='open location "%s"' % url, text=True, timeout=150,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    except (OSError, subprocess.TimeoutExpired):
        cp = None
    if cp is None or (cp.returncode and "-1712" not in (cp.stderr or "")):  # couldn't ask the browser at all
        print("Open http://127.0.0.1:%d in your browser." % port)
        return False
    return True


def watch_jobs(quiet=False):
    """One pass over every project's background jobs: anything that finished is read in and announced (notify.py),
    even when nobody has its page open. Reviews, answers and comment reading, fix runs, Diff-tab threads, Linear
    tickets, the SonarQube scans and checks started from here, and reviews whose PR was merged or closed. `quiet`
    (the first pass after start) marks scans and checks that ended before the dashboard started as seen instead of
    announcing old news."""
    import glob
    from . import notify as N
    from . import prdiff as PD
    from . import prreview as PR
    for rid in dash.repo_ids():
        for d in glob.glob(os.path.join(PR.folder(rid), "pr-*")):
            n = int(os.path.basename(d)[3:]) if os.path.basename(d)[3:].isdigit() else None
            if n is None:
                continue
            if os.path.exists(os.path.join(d, "job.json")):
                PR.settle(rid, n)
            if '"job"' in C.read_text(os.path.join(d, "diffchat.json")):
                PD.settle(rid, n)
        if any(m.get("status") != "closed" for _n, m in PR._metas(rid)):  # merged or closed on GitHub since?
            root = dash.repo_root(rid)
            if root and os.path.isdir(root):
                PR.sync_states(rid, root, PR.open_prs(rid, root))
        if glob.glob(C.lfg_path("runs", rid, "*", "run.json")):  # PR states for the runs' tags, every 10 minutes
            dash.refresh_pr_states(rid)
        for d in glob.glob(C.lfg_path("runs", rid, "*", "fix-job.json")):
            PR.settle_fix(os.path.dirname(d))
        for p in glob.glob(C.lfg_path("runs", rid, "*", "gate-running.json")):
            job = C.read_json(p, None)
            if isinstance(job, dict) and not job.get("announced") and not N.alive(job.get("pid")):
                ready = C.read_json(os.path.join(os.path.dirname(p), "ready.json"), None) or {}
                run = os.path.basename(os.path.dirname(p))
                if not quiet:
                    N.add("checks", "Checks passed" if ready.get("green") else "Checks failed", run,
                          "#runs/%s" % run, rid, ok=bool(ready.get("green")))
                C.write_json(p, dict(job, announced=True))
        p = C.lfg_path("repos", rid, "sonar-running.json")
        job = C.read_json(p, None)
        if isinstance(job, dict) and not job.get("announced") and not N.alive(job.get("pid")):
            from . import sonar as SQ
            res = SQ.last(rid) or {}
            fresh = res.get("ts") and res["ts"] >= (job.get("started") or "")
            if not quiet:
                gate = "passed" if res.get("gate") == "OK" else "failed" if res.get("gate") else "unknown"
                N.add("sonar", "SonarQube scan done: quality gate %s" % gate if fresh
                      else "The SonarQube scan didn't finish",
                      "%s issues on this branch" % res.get("mine", 0) if fresh
                      else "See the scan log on the Checks page",
                      "#checks", rid, ok=bool(fresh and res.get("gate") == "OK"))
            C.write_json(p, dict(job, announced=True))
    from . import lintick as LT
    if os.path.exists(C.lfg_path("todos.json")) and ('"linear_job"' in C.read_text(C.lfg_path("todos.json"))
                                                    or LT.busy()):
        from . import todos as T
        T.listing()


def _watcher(every=4):
    import time
    first = True
    while True:
        try:
            watch_jobs(quiet=first)
            first = False
        except Exception:  # a bad file must never stop the dashboard; the page shows the job's state anyway
            pass
        time.sleep(every)


MALLOC_NOISE = re.compile(rb"^\S+\(\d+\) MallocStackLogging: ")


def _quiet_stderr():
    """On a Mac whose environment sets MallocStackLogging, every process `lfg ui` starts (git, gh, claude) prints
    "Python(pid) MallocStackLogging: …" lines, some in the instant after fork, before its own stderr is set up, so
    they land in the terminal. The variable is dropped for what this process starts, and its stderr goes through a
    filter that drops those lines and passes everything else through. Returns a function that puts stderr back."""
    if sys.platform != "darwin":
        return lambda: None
    for k in [k for k in os.environ if k.startswith("MallocStackLogging")]:
        os.environ.pop(k)  # what this process starts doesn't log (or complain) either
    try:
        real, (r, w) = os.dup(2), os.pipe()
        os.dup2(w, 2)
        os.close(w)
    except OSError:
        return lambda: None

    def pump():
        buf = b""
        while True:
            try:
                chunk = os.read(r, 65536)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
            *lines, buf = buf.split(b"\n")
            out = b"".join(ln + b"\n" for ln in lines if not MALLOC_NOISE.match(ln))
            if out:
                try:
                    os.write(real, out)
                except OSError:
                    pass
        if buf and not MALLOC_NOISE.match(buf):
            os.write(real, buf)
    threading.Thread(target=pump, daemon=True).start()

    def restore():
        try:
            sys.stderr.flush()
            os.dup2(real, 2)
        except (OSError, ValueError):
            pass
    return restore


class Server(http.server.ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        """A page that hangs up before its answer is sent is normal, not an error worth a traceback."""
        if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            return
        super().handle_error(request, client_address)


def _desktop_parent_watch(parent, every=2.0):
    """LFG Desktop's engine belongs to the app that started it. If that app goes away without stopping it
    (a crash, a force quit, a dev rebuild), stop cleanly instead of running on, invisible, as an orphan."""
    import signal
    while True:
        time.sleep(every)
        if os.getppid() != parent:
            os.kill(os.getpid(), signal.SIGINT)  # the same clean shutdown as Ctrl-C: sessions, terminals, power
            return


def serve(port, open_browser=True, desktop_token=""):
    """Serve the dashboard. `desktop_token` is the Tauri shell's per-launch secret (never logged)."""
    Handler.port = port
    Handler.desktop_token = str(desktop_token or "")
    srv = Server(("127.0.0.1", port), Handler)
    srv.daemon_threads = True
    _RESTART["srv"] = srv
    # tool/MCP checks take a few seconds; warm them so the first overview shows every integration
    threading.Thread(target=dash.tools, daemon=True).start()
    from . import notify as N
    N.DESK["port"] = port  # macOS notifications when no dashboard tab is in front
    threading.Thread(target=_watcher, daemon=True).start()  # announces finished AI jobs, scans and checks
    if Handler.desktop_token:
        threading.Thread(target=_desktop_parent_watch, args=(os.getppid(),), daemon=True).start()
    print("LFG dashboard: http://127.0.0.1:%d  (Ctrl-C to stop)" % port)
    if open_browser:
        threading.Timer(0.5, open_editor, (port,)).start()
    restore = _quiet_stderr()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        from . import claudesess as CS
        from . import term as TM
        try:
            print("\nStopping: live sessions get a few seconds to finish (Ctrl-C again to end them now)…")
            CS.stop_all()  # live sessions end with the dashboard; each can be continued later
        except KeyboardInterrupt:
            CS.stop_all(now=True)
        TM.stop_all()  # and its terminals
        try:
            from . import desktop as D
            D.stop_all()  # release any keep-awake assertion
        except Exception:
            pass
        restore()
    if _RESTART["asked"]:
        _reexec()


_RESTART = {"asked": False, "srv": None}


def _reexec():
    """Start this same `lfg ui` again, with the code now installed in ~/.lfg (after Update now). Same port and
    arguments; no new browser tab, since the page that asked reloads itself."""
    argv = [sys.executable] + sys.argv
    if "--no-open" not in argv:
        argv.append("--no-open")
    os.execv(sys.executable, argv)


def restart_soon(delay=0.4):
    """Restart the dashboard server: the normal Ctrl-C shutdown (sessions, terminals, keep-awake), then start
    again. Asked for by the page after an update, never on its own."""
    _RESTART["asked"] = True
    srv = _RESTART["srv"]
    if srv is not None:  # serve_forever returns and the normal shutdown in serve() runs; no signals involved
        threading.Timer(delay, srv.shutdown).start()
