"""Sessions: Claude Code, run from the dashboard (the Sessions page).

A live session is a `claude -p` process that `lfg ui` keeps open, talking Claude Code's stream-json protocol: your
messages go in on stdin, everything Claude does comes back on stdout, and permission prompts come back as
`can_use_tool` requests (`--permission-prompt-tool stdio`) that the page answers with Allow or Deny. It runs in the
project's checkout with the project's own settings (LFG's plugin, skills and guard), and through Headroom whenever
Claude Code is routed there (pinned here, like every LFG run).

What a session says is read back from Claude Code's own transcript (~/.claude/projects/<folder>/<id>.jsonl), the
same file a terminal or desktop session writes. So the list shows every session for the project, wherever it was
started, and any of them can be continued here (`--resume`). Live state (working, waiting for you, the pending
permission prompts) comes from the running process. Nothing here leaves the computer except Claude Code's own API
calls. Author: Varun Singh."""
import base64
import binascii
import glob
import json
import os
import re
import subprocess
import time
import threading
import uuid

from . import common as C
from . import notify as N
from . import sessions as US

PROJECTS = os.path.join(C.HOME, ".claude", "projects")
MODES = {"default": "Ask before edits", "acceptEdits": "Accept edits", "plan": "Plan only"}
MODELS = ("opus", "sonnet", "haiku")
BUILTIN_MODELS = [  # Claude Code's aliases: each always runs the newest model of its family
    {"value": a, "label": "%s (latest)" % a.title(), "family": "Latest of each",
     "description": "Always the newest %s" % a.title()} for a in ("opus", "sonnet", "haiku")
]
# Every Claude model by version, newest first in each family (Anthropic's model list, 2026-11-03). Whether your
# account can run one is decided by Claude when the review starts; `note` says when access is restricted.
MODEL_CATALOG = [
    ("Fable", [("claude-fable-5-2", "Fable 5.2", "Most capable widely released model"),
               ("claude-fable-5-1", "Fable 5.1", ""), ("claude-fable-5", "Fable 5", "")]),
    ("Mythos", [("claude-mythos-5-2", "Mythos 5.2", "Verified organisations only"),
                ("claude-mythos-5-1", "Mythos 5.1", "Verified organisations only")]),
    ("Opus", [("claude-opus-5-5", "Opus 5.5", "Current Opus"), ("claude-opus-5", "Opus 5", ""),
              ("claude-opus-4-8", "Opus 4.8", ""), ("claude-opus-4-7", "Opus 4.7", ""),
              ("claude-opus-4-6", "Opus 4.6", "")]),
    ("Sonnet", [("claude-sonnet-5-5", "Sonnet 5.5", "Current Sonnet"), ("claude-sonnet-5", "Sonnet 5", ""),
                ("claude-sonnet-4-6", "Sonnet 4.6", "")]),
    ("Haiku", [("claude-haiku-5-5", "Haiku 5.5", "Current Haiku"), ("claude-haiku-4-5", "Haiku 4.5", "")]),
]


ACCESS_FILE = ("state", "model-access.json")
_CHECK = {"thread": None}


def _access():
    return C.read_json(C.lfg_path(*ACCESS_FILE), {}) or {}


def _probe(model):
    """Ask your Claude Code for one tiny reply on `model`: ({"ok": bool, "why": str}). Run in an empty folder with no
    tools, MCP servers, skills, hooks or user settings, and not saved as a session, so it costs a few tokens and
    leaves nothing behind."""
    import tempfile
    env = {k: v for k, v in os.environ.items()
           if k not in ("CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT") and not k.startswith("MallocStackLogging")}
    argv = [C.which("claude") or "claude", "-p", "--model", model, "--output-format", "json", "--max-turns", "1",
            "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands", "--tools", "",
            "--setting-sources", "project"]
    with tempfile.TemporaryDirectory(prefix="lfg-model-check-") as tmp:
        try:
            cp = subprocess.run(argv, input="Reply with the single word OK.", cwd=tmp, env=env, capture_output=True,
                                text=True, timeout=180)
        except (OSError, subprocess.TimeoutExpired) as e:
            return {"ok": False, "why": "no answer (%s)" % type(e).__name__}
    try:
        res = json.loads(cp.stdout[cp.stdout.index("{"):]) if "{" in cp.stdout else {}
    except ValueError:
        res = {}
    if cp.returncode == 0 and res and not res.get("is_error"):
        return {"ok": True, "why": ""}
    why = str(res.get("result") or cp.stderr or cp.stdout or "it failed").strip().splitlines()
    return {"ok": False, "why": (why[-1] if why else "it failed")[:240]}


def check_models():
    """Find out which models your Claude Code sign-in can actually run: each versioned model gets one tiny request,
    a few at a time, in the background. Results are kept in ~/.lfg/state/model-access.json and the pickers then
    leave out the ones it can't."""
    if not C.which("claude"):
        raise Invalid("Claude Code (claude) isn't on PATH")
    if _CHECK["thread"] and _CHECK["thread"].is_alive():
        return {"started": False, "running": True}
    ids = [v for _f, rows in MODEL_CATALOG for v, _l, _n in rows]
    state = {"running": True, "started": C.now_iso(), "results": _access().get("results") or {}, "total": len(ids),
             "done": 0}
    C.ensure_dir(C.lfg_path("state"))
    C.write_json(C.lfg_path(*ACCESS_FILE), state)
    lock = threading.Lock()

    def one(m):
        r = dict(_probe(m), at=C.now_iso())
        with lock:
            state["results"][m] = r
            state["done"] += 1
            C.write_json(C.lfg_path(*ACCESS_FILE), state)

    def run():
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(one, ids))
        with lock:
            state.update(running=False, checked_at=C.now_iso())
            C.write_json(C.lfg_path(*ACCESS_FILE), state)
        C.audit("models-checked", {"ok": sorted(k for k, v in state["results"].items() if v.get("ok"))})

    _CHECK["thread"] = threading.Thread(target=run, daemon=True)
    _CHECK["thread"].start()
    return {"started": True, "running": True, "total": len(ids)}


def model_check_state():
    a = _access()
    running = bool(a.get("running")) and bool(_CHECK["thread"] and _CHECK["thread"].is_alive())
    return {"running": running, "done": a.get("done", 0), "total": a.get("total", 0), "checked_at": a.get("checked_at")}


def _models_used():
    """The model ids you have run through Claude Code here (LFG's usage database), newest use first."""
    import sqlite3
    p = C.lfg_path("usage.db")
    if not os.path.exists(p):
        return []
    try:
        con = sqlite3.connect("file:%s?mode=ro" % p, uri=True, timeout=2)
        try:
            rows = con.execute("SELECT model FROM usage WHERE model LIKE 'claude-%' GROUP BY model "
                               "ORDER BY max(ts) DESC").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return []
    return [r[0] for r in rows]


def settings_model():
    """The model Claude Code's settings pick by default (~/.claude/settings.json `model`; only that key is read),
    or "" when it uses its own default."""
    try:
        with open(os.path.join(C.HOME, ".claude", "settings.json")) as fh:
            v = json.load(fh).get("model")
    except (OSError, ValueError, AttributeError):
        return ""
    v = str(v or "").strip()
    return v if MODEL_ID_OK.match(v or "-") else ""


def models():
    """Every Claude model by family and version, for picking one explicitly: your account's extra models from
    Claude Code (~/.claude.json, `additionalModelOptionsCache`; only that key is read), the versioned catalogue,
    and Claude Code's always-latest aliases. Each says whether your account offers it (`account`) or you've run it
    before (`used`), which is what can be known without your sign-in token."""
    used = _models_used()
    checked = _access().get("results") or {}
    try:
        with open(os.path.join(C.HOME, ".claude.json")) as fh:
            extra = json.load(fh).get("additionalModelOptionsCache") or []
    except (OSError, ValueError, AttributeError):
        extra = []
    out = []
    for m in extra if isinstance(extra, list) else []:
        v = str(m.get("value") or "") if isinstance(m, dict) else ""
        if v and MODEL_ID_OK.match(v):
            label, desc = str(m.get("label") or v)[:60], str(m.get("description") or "")[:160]
            head, _, rest = desc.partition("·")
            if head.strip().startswith(label + " "):  # "Fable 5.1 · Most capable…": the version is in the description
                label, desc = head.strip(), rest.strip()
            out.append({"value": v, "label": label + (" · 1M context" if "[1m]" in v else ""),
                        "family": "Your account", "description": desc,
                        "account": True, "used": v.split("[")[0] in used})
    for family, rows in MODEL_CATALOG:
        for v, label, note in rows:
            r = checked.get(v)
            out.append({"value": v, "label": label, "family": family, "description": note, "used": v in used,
                        "account": any(x["value"].split("[")[0] == v for x in out if x.get("account")),
                        "access": None if not r else ("yes" if r.get("ok") else "no"),
                        "why": (r or {}).get("why") or ""})
    out += [dict(m) for m in BUILTIN_MODELS]
    known = {x["value"] for x in out}
    for v in used:  # a model you've run that isn't in the catalogue yet (released after it)
        if v not in known:
            label = re.sub(r"(\d)-(\d)", r"\1.\2", v.replace("claude-", "")).replace("-", " ").title()
            out.append({"value": v, "label": label, "family": "Other",
                        "description": "", "used": True})
    return out


MODEL_ID_OK = re.compile(r"^[A-Za-z0-9._:-]+(\[[0-9a-z]+\])?$")
MAX_ITEMS = 600
SUMMARY_VERSION = 10
_LIVE, _LOCK = {}, threading.RLock()


class Invalid(ValueError):
    pass


def _index_path():
    return C.lfg_path("sessions", "index.json")


def _index():
    d = C.read_json(_index_path(), None)
    return d if isinstance(d, dict) else {}


def _name(renamed, mine, fallback):
    """A session's name: its latest rename, wherever it was made (here, `/rename` in Claude Code, the desktop app: all
    are a custom-title line in the transcript), else the name LFG gave it, else its first message."""
    return renamed or mine.get("title") or fallback


def rename(sid, root, title):
    """Rename a session the way Claude Code's /rename does: a custom-title line in its transcript, so the terminal's
    `claude --resume` and the desktop app show the new name too; LFG's index and a live session follow."""
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")):
        raise Invalid("not a session id")
    title = _one_line(title)[:90]
    if not title:
        raise Invalid("give it a name")
    live = _LIVE.get(sid)
    path = transcript(sid, live.root if live else root)
    if path:
        line = json.dumps({"type": "custom-title", "customTitle": title, "sessionId": sid}) + "\n"
        fd = os.open(path, os.O_WRONLY | os.O_APPEND)
        try:
            os.write(fd, line.encode())  # one appended line, as Claude Code writes its own
        finally:
            os.close(fd)
    _remember(sid, title=title)
    if live:
        live.title = title
    return {"saved": True, "title": title, "everywhere": bool(path)}


def _remember(sid, **kv):
    with _LOCK:
        d = _index()
        d[sid] = dict(d.get(sid) or {}, **kv)
        C.ensure_dir(os.path.dirname(_index_path()))
        C.write_json(_index_path(), d)


def folder_for(path):
    """Claude Code's transcript folder for a working directory: every character but letters and digits becomes -."""
    return os.path.join(PROJECTS, re.sub(r"[^A-Za-z0-9]", "-", os.path.realpath(path)))


def transcript(sid, cwd=None):
    """Path of a session's transcript: in its working directory's folder, else wherever it is."""
    if cwd:
        p = os.path.join(folder_for(cwd), sid + ".jsonl")
        if os.path.exists(p):
            return p
    hits = glob.glob(os.path.join(PROJECTS, "*", sid + ".jsonl"))
    return hits[0] if hits else None


# ---------------------------------------------------------------- reading a transcript

COMMAND = re.compile(r"<command-name>/?([^<]+)</command-name>")
ARGS = re.compile(r"<command-args>(.*?)</command-args>", re.S)
NOISE = re.compile(r"^\s*<(local-command-stdout|local-command-caveat|system-reminder|bash-input|bash-stdout|"
                   r"bash-stderr|user-prompt-submit-hook|task-notification)", re.S)
AGENT_TOOLS = ("Agent", "Task")
INTERACTIVE = {"AskUserQuestion": "question", "ExitPlanMode": "plan"}  # prompts that want an answer, not an OK


def _check_answers(inp, answers):
    """Your answers to AskUserQuestion, keyed by each question's text as Claude Code expects: a chosen label, several
    joined with ", " (multiSelect), or your own words. Every question needs one."""
    qs = (inp or {}).get("questions") or []
    if not isinstance(answers, dict):
        raise Invalid("answers missing")
    out = {}
    for q in qs:
        text = str(q.get("question") or "")
        a = answers.get(text)
        if isinstance(a, list):
            a = ", ".join(str(x).strip() for x in a if str(x).strip())
        a = str(a or "").strip()
        if not a:
            raise Invalid("answer every question (%s)" % (q.get("header") or text[:40]))
        out[text] = a[:4000]
    return out
NOTE = re.compile(r"<task-notification>(.*?)</task-notification>", re.S)
TASK_ID = re.compile(r"\b(?:ID|id|agentId|task_id)[:=]\s*`?([A-Za-z0-9_-]{5,})")
DONE = {"completed": "done", "success": "done", "failed": "failed", "error": "failed", "killed": "stopped",
        "stopped": "stopped", "cancelled": "stopped"}


def _text_of(content):
    if isinstance(content, str):
        return content
    return "\n".join(c.get("text", "") for c in content or [] if isinstance(c, dict) and c.get("type") == "text")


def _result_text(c):
    body = c.get("content")
    if isinstance(body, list):
        body = "\n".join(x.get("text", "") if isinstance(x, dict) else str(x) for x in body)
    return str(body or "")


BUILTIN = {"compact", "clear", "context", "cost", "model", "rewind", "resume", "help", "init", "memory", "config",
           "status", "permissions", "agents", "mcp", "hooks", "login", "logout", "doctor", "export", "branch"}


# Claude Code's own commands that work in a session LFG runs, with what they do (the `/` menu shows them).
CLAUDE_COMMANDS = {
    "compact": "Summarize the conversation so far to free up context (add instructions after it)",
    "context": "Show what's using the context window",
    "cost": "Show what this session has cost",
    "init": "Write a CLAUDE.md for this project",
    "review": "Review a pull request",
    "security-review": "Review the pending changes on this branch for security issues",
    "pr-comments": "Get the comments on a GitHub pull request",
    "release-notes": "Show Claude Code's release notes",
    "todos": "List the current todo items",
    "clear": "Start over with an empty conversation",
    "memory": "Show the CLAUDE.md memory files in use",
    "mcp": "Show the MCP servers and their status",
    "agents": "List the subagents available",
    "add-dir": "Add another folder Claude may work in",
    "export": "Export the conversation",
    "usage": "Show plan usage limits",
}


# ---------------------------------------------------------------- plan limits (for the menu-bar item)
def _limits_path():
    return C.lfg_path("state", "claude-limits.json")


def save_limits(info):
    """Keep the plan's usage windows Claude Code reports with each reply (rate_limit_event): for the five-hour session
    window and the week, how much is used and when it resets."""
    wins = info.get("unifiedWindows") if isinstance(info.get("unifiedWindows"), dict) else {}
    if not wins and info.get("rateLimitType"):
        wins = {info["rateLimitType"]: {"utilization": info.get("utilization"), "resetsAt": info.get("resetsAt"),
                                        "status": info.get("status")}}
    out = {}
    for name, w in wins.items():
        if not isinstance(w, dict):
            continue
        u = w.get("utilization")
        if isinstance(u, (int, float)):
            used = u * 100 if u <= 1 else u
            r = w.get("resetsAt")
            out[str(name)] = {"used": round(min(100.0, max(0.0, used)), 1),
                              "resets_at": (r / 1000 if isinstance(r, (int, float)) and r > 1e11 else r),
                              "status": str(w.get("status") or "")}
    if out:
        C.ensure_dir(os.path.dirname(_limits_path()))
        C.write_json(_limits_path(), {"at": time.time(), "windows": out, "status": str(info.get("status") or "")})


def limits():
    """The last plan limits seen, with how old they are; a window whose reset time passed starts again at 0."""
    d = C.read_json(_limits_path(), None)
    if not isinstance(d, dict) or not isinstance(d.get("windows"), dict):
        return {"known": False}
    now, wins = time.time(), {}
    for name, w in d["windows"].items():
        w = dict(w)
        if isinstance(w.get("resets_at"), (int, float)) and w["resets_at"] <= now:
            w.update(used=0.0, reset=True)
        w["left"] = round(100 - (w.get("used") or 0), 1)
        wins[name] = w
    return {"known": True, "at": d.get("at"), "age": int(now - (d.get("at") or now)), "windows": wins}


def check_limits():
    """Ask Claude Code for the current limits: one tiny reply from the smallest model (it counts, a little, against
    the same limits). Only when the user clicks Check now."""
    exe = C.which("claude")
    if not exe:
        raise Invalid("Claude Code isn't installed")
    from . import prreview as PR
    env, _via = PR._child_env(C.HOME)
    try:
        p = subprocess.run([exe, "-p", "--model", "haiku", "--output-format", "stream-json", "--verbose",
                            "--max-turns", "1", "Reply with just: ok"], cwd=C.HOME, env=env, text=True,
                           stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=90)
    except (OSError, subprocess.TimeoutExpired):
        raise Invalid("Claude Code didn't answer") from None
    for line in (p.stdout or "").splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        if ev.get("type") == "rate_limit_event":
            save_limits(ev.get("rate_limit_info") or {})
    return limits()


def _commands_path():
    return C.lfg_path("state", "claude-commands.json")


def _remember_commands(names):
    names = sorted({str(n).lstrip("/") for n in names if isinstance(n, str) and n.strip()})[:500]
    if names and names != (C.read_json(_commands_path(), []) or []):
        C.ensure_dir(os.path.dirname(_commands_path()))
        C.write_json(_commands_path(), names)


def _command_files(folder, group):
    """Custom slash commands: one Markdown file per command (sub-folders give prefix:name), description from the
    front matter or the first line."""
    out = []
    for path in glob.glob(os.path.join(folder, "**", "*.md"), recursive=True)[:300]:
        rel = os.path.relpath(path, folder)[:-3].replace(os.sep, ":")
        try:
            head = C.read_text(path)[:2000]
        except OSError:
            continue
        m = re.search(r"^description:\s*(.+)$", head, re.M)
        desc = (m.group(1) if m else re.sub(r"^---.*?---\s*", "", head, flags=re.S).strip().split("\n")[0])
        out.append({"v": "/" + rel, "d": _one_line(desc.strip("\"' "))[:160], "g": group})
    return out


def commands(root=None):
    """Every slash command a session can take besides skills: your commands (~/.claude/commands), the project's
    (.claude/commands), and Claude Code's own, from the list Claude Code last reported plus the known ones."""
    out = _command_files(os.path.join(C.HOME, ".claude", "commands"), "Your commands")
    if root:
        out += _command_files(os.path.join(root, ".claude", "commands"), "This project's commands")
    have = {x["v"] for x in out}
    reported = C.read_json(_commands_path(), []) or []
    for name in sorted(set(CLAUDE_COMMANDS) | set(reported)):  # the page leaves out any that are skills already
        if "/" + name in have:
            continue
        plugin = ":" in name
        desc = CLAUDE_COMMANDS.get(name, "Plugin command" if plugin else "Claude Code command")
        out.append({"v": "/" + name, "d": desc, "g": "Plugin commands" if plugin else "Claude Code"})
    return {"commands": out}


def _human(ev):
    """Is this user line a prompt somebody typed (text or an image), not a tool result or Claude Code's own?"""
    c = (ev.get("message") or {}).get("content")
    if ev.get("isMeta") or ev.get("isCompactSummary"):
        return False
    return isinstance(c, str) or any(isinstance(x, dict) and x.get("type") in ("text", "image") for x in c or [])


WT_PATH = re.compile(r"(/[^\s\"'`;|&()]*?(?:\.worktrees|/\.claude/worktrees)/[A-Za-z0-9._-]+)")
WT_MADE = re.compile(r"\bgit\s+(?:-C\s+\S+\s+)?worktree\s+add\b")
LFG_WT_NEW = re.compile(r"\blfg\s+worktree\s+new\s+(?:--?[a-z-]+(?:=\S+)?\s+)*([A-Za-z0-9._][A-Za-z0-9._/-]*)")


def _wt_note(into, text):
    """Remember the worktree folders (their names) a path or a command mentions."""
    for m in WT_PATH.finditer(str(text or "")):
        name = os.path.basename(m.group(1))
        if name not in into and len(into) < 12:
            into.append(name)


def _wt_tool(meta, name, inp):
    """A tool call's worktrees: the files it edits are in one (used); a command that adds one, `lfg worktree new`,
    or Claude Code's EnterWorktree made one."""
    if name == "EnterWorktree":
        n = str(inp.get("name") or inp.get("path") or "").rstrip("/").split("/")[-1]
        if n and n not in meta["wt_made"]:
            meta["wt_made"].append(n)
        return
    _wt_note(meta["wt_used"], inp.get("file_path") or inp.get("notebook_path"))
    cmd = str(inp.get("command") or "") if name == "Bash" else ""
    if not cmd:
        return
    if WT_MADE.search(cmd):
        _wt_note(meta["wt_made"], cmd)
    for m in LFG_WT_NEW.finditer(cmd):
        from . import worktree as W
        n = W.slug(m.group(1))
        if n not in meta["wt_made"]:
            meta["wt_made"].append(n)


def read(path, limit=MAX_ITEMS):
    """A transcript as display items, oldest first: me / ai / tool (with its result) / skill / note. Subagent
    (sidechain) lines and Claude Code's own bookkeeping are left out.

    A rewind leaves the turns it undid in the file: the next prompt then continues from an earlier line (its
    parentUuid), or Claude Code writes a `rewound` marker. Either way the undone turns are dropped here, as Claude
    Code drops them. (Following parentUuid for the whole file isn't safe: parallel tool calls branch it too.)"""
    items, tools, meta = [], {}, {"title": None, "branch": None, "entry": None, "cwd": None, "model": None,
                                   "first": None, "updated": None, "skills": [], "files": [], "issues": [],
                                   "wt_used": [], "wt_made": []}
    if not path or not os.path.exists(path):
        return items, meta
    pos = {}  # each line's uuid -> how many items there were once it was read
    acts, stops = {}, set()  # subagents and background work: tool_use id -> what it is and how it's doing
    with open(path, "rb") as fh:
        for raw in fh:
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            t = ev.get("type")
            if t == "custom-title" and ev.get("customTitle"):
                meta["title"] = ev["customTitle"]
                continue
            if t == "last-prompt" and ev.get("rewound") and ev.get("leafUuid") in pos:
                del items[pos[ev["leafUuid"]]:]
                continue
            if ev.get("isSidechain"):
                continue
            if t == "system" and ev.get("subtype") == "compact_boundary":
                items.append({"k": "note", "text": "Conversation compacted", "ts": ev.get("timestamp")})
            if t not in ("user", "assistant"):
                if ev.get("uuid"):
                    pos[ev["uuid"]] = len(items)
                continue
            if t == "user" and _human(ev) and pos.get(ev.get("parentUuid"), len(items)) < len(items):
                del items[pos[ev["parentUuid"]]:]  # rewound: this prompt continues from before those turns
            meta["branch"] = ev.get("gitBranch") or meta["branch"]
            meta["entry"] = meta["entry"] or ev.get("entrypoint")
            meta["cwd"] = meta["cwd"] or ev.get("cwd")
            _wt_note(meta["wt_used"], ev.get("cwd"))
            meta["updated"] = ev.get("timestamp") or meta["updated"]
            msg = ev.get("message") or {}
            ts = ev.get("timestamp")
            if t == "user":
                content = msg.get("content")
                if isinstance(content, list):
                    for c in content:
                        if isinstance(c, dict) and c.get("type") == "tool_result" and c.get("tool_use_id") in tools:
                            tool = tools[c["tool_use_id"]]
                            tool.update(result=_result_text(c)[:20000], error=bool(c.get("is_error")))
                        if (isinstance(c, dict) and c.get("type") == "tool_result" and c.get("tool_use_id") in tools
                                and isinstance(ev.get("toolUseResult"), dict)):
                            tools[c["tool_use_id"]].update(_line_counts(ev["toolUseResult"]))
                        if isinstance(c, dict) and c.get("type") == "tool_result" and c.get("tool_use_id") in acts:
                            _act_result(acts[c["tool_use_id"]], _result_text(c), bool(c.get("is_error")), ts)
                for m in NOTE.finditer(_text_of(content)):
                    _act_note(acts, m.group(1), ts)
                if not _human(ev):
                    pos[ev.get("uuid")] = len(items)
                    continue
                text = _text_of(content).strip()
                images = [{"u": ev.get("uuid"), "i": i} for i, c in enumerate(content)
                          if isinstance(c, dict) and c.get("type") == "image"] if isinstance(content, list) else []
                if (not text and not images) or NOISE.match(text):
                    pos[ev.get("uuid")] = len(items)
                    continue
                cmd = COMMAND.search(text)
                if cmd:  # a slash command: /lfg:fix and its arguments
                    args = ARGS.search(text)
                    name = cmd.group(1).strip()
                    items.append({"k": "skill", "name": name, "args": (args.group(1).strip() if args else ""),
                                  "ts": ts, "u": ev.get("uuid"), "p": ev.get("parentUuid")})
                    if name not in meta["skills"] and name not in BUILTIN:
                        meta["skills"].append(name)
                    meta["first"] = meta["first"] or "/" + name + (" " + args.group(1).strip() if args else "")
                    pos[ev.get("uuid")] = len(items)
                    continue
                items.append({"k": "me", "text": text[:20000], "ts": ts, "u": ev.get("uuid"), "p": ev.get("parentUuid"),
                              "images": images})
                meta["first"] = meta["first"] or text or "(image)"
            else:
                meta["model"] = msg.get("model") if msg.get("model") not in (None, "<synthetic>") else meta["model"]
                for c in msg.get("content") or []:
                    if not isinstance(c, dict):
                        continue
                    if c.get("type") == "text" and c.get("text", "").strip():
                        items.append({"k": "ai", "text": c["text"], "ts": ts, "u": ev.get("uuid")})
                    elif c.get("type") == "tool_use":
                        it = {"k": "tool", "id": c.get("id"), "name": c.get("name"), "input": c.get("input") or {},
                              "ts": ts}
                        if c.get("name") == "Skill":
                            sk = str((c.get("input") or {}).get("skill") or (c.get("input") or {}).get("name") or "")
                            if sk and sk not in meta["skills"]:
                                meta["skills"].append(sk)
                        tools[c.get("id")] = it
                        items.append(it)
                        inp = c.get("input") or {}
                        if c.get("name") in AGENT_TOOLS or inp.get("run_in_background"):
                            acts[c.get("id")] = {
                                "id": c.get("id"), "kind": "agent" if c.get("name") in AGENT_TOOLS else
                                ("command" if c.get("name") == "Bash" else "task"), "tool": c.get("name"),
                                "label": _one_line(str(inp.get("description") or inp.get("command") or
                                                       c.get("name")))[:120],
                                "type": inp.get("subagent_type"), "background": bool(inp.get("run_in_background")),
                                "status": "running", "started": ts, "at": len(items)}
                        if c.get("name") in ("TaskStop", "KillShell", "KillBash"):
                            stops.add(str(inp.get("task_id") or inp.get("shell_id") or inp.get("id") or ""))
                        _wt_tool(meta, c.get("name"), inp)
                        fp = (c.get("input") or {}).get("file_path") or (c.get("input") or {}).get("notebook_path")
                        if c.get("name") in ("Edit", "MultiEdit", "Write", "NotebookEdit") and fp:
                            it["changes"] = fp
            pos[ev.get("uuid")] = len(items)
    meta["additions"] = meta["deletions"] = 0
    for it in items:  # a file counts as changed once its edit went through (and wasn't rewound)
        fp = it.get("changes")
        if fp and "result" in it and not it.get("error"):
            if fp not in meta["files"]:
                meta["files"].append(fp)
            meta["additions"] += it.pop("adds", 0)
            meta["deletions"] += it.pop("dels", 0)
    meta["issues"] = _issues(" ".join(str(x or "") for x in (meta["branch"], meta["title"], meta["first"])))
    last_me = max([i for i, it in enumerate(items) if it.get("k") in ("me", "skill")] or [-1])
    for a in acts.values():
        if a["status"] == "running" and a.get("task") and a["task"] in stops:
            a["status"] = "stopped"
        elif a["status"] == "running" and not a["background"] and a.get("at", 0) < last_me:
            a["status"] = "stopped"  # you wrote again after it, and it never reported back: that turn was stopped
    meta["activity"] = list(acts.values())
    return items[-limit:], meta


def _line_counts(r):
    """Lines an edit added and removed, from Claude Code's record of it (its patch, or a new file's content)."""
    patch = r.get("structuredPatch") or []
    if not patch and r.get("type") == "create":
        return {"adds": len(str(r.get("content") or "").split("\n")), "dels": 0}
    lines = [ln for h in patch for ln in (h.get("lines") or [])]
    return {"adds": sum(1 for ln in lines if ln[:1] == "+"), "dels": sum(1 for ln in lines if ln[:1] == "-")}


def _act_result(a, text, error, ts):
    """A tool result for a subagent or background job: a foreground one is finished; a background one only started
    (its result carries the id that its later notification and any TaskStop refer to)."""
    if a["background"]:
        m = TASK_ID.search(text or "")
        a["task"] = m.group(1) if m else a.get("task")
        if error:
            a.update(status="failed", ended=ts)
    else:
        a.update(status="failed" if error else "done", ended=ts)


def _act_note(acts, body, ts):
    """<task-notification>: Claude Code's word that background work finished (or failed, or was stopped)."""
    def f(tag):
        m = re.search(r"<%s>(.*?)</%s>" % (tag, tag), body, re.S)
        return m.group(1).strip() if m else ""
    tid, task = f("tool-use-id"), f("task-id")
    a = acts.get(tid) or next((x for x in acts.values() if task and x.get("task") == task), None)
    st = DONE.get(f("status").lower())
    if a and st:
        a.update(status=st, ended=ts, summary=_one_line(f("summary"))[:200] or a.get("summary"))


def _short_input(name, inp):
    """What a tool call was about, in a few words: the file, the command, the search."""
    inp = inp or {}
    for k in ("file_path", "notebook_path", "path"):
        if inp.get(k):
            return "%s %s" % (name, os.path.basename(str(inp[k]).rstrip("/")))
    for k in ("description", "command", "pattern", "query", "url", "skill", "prompt"):
        if inp.get(k):
            return "%s: %s" % (name, _one_line(str(inp[k]))[:70])
    return name


def _epoch(ts):
    try:
        import datetime
        return datetime.datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None


def activity(path, acts, live, turn=True):
    """What this session has running besides the conversation: subagents and background commands, each with what
    it's doing now (from the subagent's own transcript in <session>/subagents/). Running work, plus what finished in
    the last 20 minutes. When LFG isn't running the session and nothing has been written for 15 minutes, running is
    only what the transcript last said, so it's reported as "quiet" instead of claimed as running."""
    subs = {}
    sub_dir = os.path.join(path[:-len(".jsonl")], "subagents") if path and path.endswith(".jsonl") else ""
    for mp in glob.glob(os.path.join(sub_dir, "agent-*.meta.json")) if sub_dir else []:
        m = C.read_json(mp, {}) or {}
        if m.get("toolUseId"):
            subs[m["toolUseId"]] = mp[:-len(".meta.json")] + ".jsonl"
    newest = os.path.getmtime(path) if path and os.path.exists(path) else 0
    out = []
    for a in acts:
        a = dict(a)
        jp = subs.get(a["id"])
        if jp and os.path.exists(jp):
            steps, last, finished = 0, None, False
            with open(jp, "rb") as fh:
                for raw in fh:
                    try:
                        ev = json.loads(raw)
                    except ValueError:
                        continue
                    if ev.get("type") == "assistant":
                        finished = (ev.get("message") or {}).get("stop_reason") == "end_turn"
                    for c in ((ev.get("message") or {}).get("content") or []) if ev.get("type") == "assistant" else []:
                        if isinstance(c, dict) and c.get("type") == "tool_use":
                            steps, last = steps + 1, _short_input(c.get("name"), c.get("input"))
            a.update(steps=steps, now=last, touched=os.path.getmtime(jp))
            if a["status"] == "running" and finished:
                a.update(status="done", ended=a.get("ended") or C.now_iso())  # its own transcript says it's done
            newest = max(newest, a["touched"])
        out.append(a)
    quiet = not live and newest and time.time() - newest > 900
    keep, cutoff = [], time.time() - 1200
    for a in out:
        if a["status"] == "running" and live and not turn and not a.get("background"):
            a.update(status="stopped", ended=a.get("ended") or C.now_iso())  # LFG's turn is over: it can't be running
        if a["status"] == "running":
            if quiet:
                a["status"] = "quiet"
            keep.append(a)
        elif (_epoch(a.get("ended")) or 0) > cutoff:
            keep.append(a)
    return keep[-12:]


ISSUE = re.compile(r"\b([A-Z]{2,10}-\d{1,6})\b")


def _issues(text):
    """Linear-style keys a session mentions (ATO-4251), from its branch (ato-4251-...), title or first message."""
    found = []
    for k in ISSUE.findall(str(text or "").upper()):
        if k not in found and not k.startswith(("UTF-", "SHA-", "ISO-", "HTTP-")) and int(k.split("-")[1]):
            found.append(k)
    return found[:3]


def _wt_name(root, cwd):
    """The worktree folder a session works in, or None for the project's own checkout."""
    if not cwd or not root or os.path.realpath(cwd) == os.path.realpath(root):
        return None
    return os.path.basename(cwd.rstrip("/"))


def where(rid, root):
    """For the new-session screen: the branch checked out right now, the default branch, local branches, and every
    worktree with where it stands (see worktree.status)."""
    from . import worktree as W
    if not root or not os.path.isdir(root):
        return {"branch": "", "worktrees": [], "branches": []}
    sessions = {}
    for s in listing(rid, root)["sessions"]:
        if s.get("worktree_name"):
            sessions[s["worktree_name"]] = sessions.get(s["worktree_name"], 0) + 1
    from . import prreview as PR
    fixes = PR.worktree_prs(rid)
    wts = []
    for w in W.status(root):
        prs = list(fixes.get(os.path.realpath(w["path"]), []))
        m = re.match(r"review-pr-(\d+)$", w["name"])
        if m:
            prs.insert(0, {"n": int(m.group(1)), "role": "review", "href": PR.review_href(rid, int(m.group(1)))})
        wts.append(dict(w, sessions=sessions.get(w["name"], 0), prs=prs))
    branches = C.run(["git", "for-each-ref", "refs/heads", "--format=%(refname:short)"], cwd=root,
                     timeout=10).stdout.split()
    return {"branch": C.git_branch(root), "default": W.default_branch(root), "worktrees": wts,
            "branches": branches[:300]}


def _pr_for(rid, branch):
    if not branch or branch in ("HEAD", "main", "master"):
        return None
    try:
        from . import dash
        pr = dash.pr_states(rid)[1].get(branch)
    except Exception:
        return None
    return {"number": pr["number"], "state": pr.get("state"), "url": pr.get("url")} if pr else None


def _cost(path):
    total = 0.0
    try:
        for models in US._file_usage(path).values():
            for model, t in models.items():
                total += US.cost(model, t) or 0
    except OSError:
        return None
    return round(total, 4)


# ---------------------------------------------------------------- the list

def _summary_cache():
    return C.read_json(C.lfg_path("sessions", "list-cache.json"), {}) or {}


def listing(rid, root):
    """Every Claude Code session for this project (its checkout and LFG's worktrees of it), newest first, with what
    each is about, where it came from, its branch, cost, and whether it's live here right now."""
    if not root:
        return {"sessions": []}
    base = folder_for(root)
    files = glob.glob(os.path.join(base, "*.jsonl")) + glob.glob(os.path.join(base + "-worktrees-*", "*.jsonl"))
    cache, idx, changed, out = _summary_cache(), _index(), False, []
    have = _worktree_names(root)
    stats = {}
    for p in files:  # a transcript deleted (or moved to the trash) while this runs is just left out
        try:
            stats[p] = os.stat(p)
        except OSError:
            continue
    for p in sorted(stats, key=lambda p: -stats[p].st_mtime)[:200]:
        st = stats[p]
        key = "v%d:%s:%d:%d" % (SUMMARY_VERSION, p, st.st_mtime, st.st_size)  # a new version rebuilds them all
        s = cache.get(p)
        if not s or s.get("key") != key:
            items, meta = read(p, limit=1)
            s = {"key": key, "title": meta["title"] or _title(meta["first"]) or "Untitled session",
                 "renamed": meta["title"],
                 "worktree_name": _wt_name(root, meta["cwd"]),
                 "branch": meta["branch"], "entry": meta["entry"], "model": meta["model"], "skills": meta["skills"],
                 "updated": meta["updated"], "cost": _cost(p), "worktree": "-worktrees-" in os.path.dirname(p),
                 "files": len(meta["files"]), "issues": meta["issues"],
                 "wt_used": meta["wt_used"], "wt_made": meta["wt_made"]}
            cache[p], changed = s, True
        sid = os.path.basename(p)[:-6]
        live = _LIVE.get(sid)
        mine = idx.get(sid) or {}
        out.append(dict({k: v for k, v in s.items() if k != "key"}, id=sid,
                        source="lfg" if mine.get("lfg") else
                        {"claude-desktop": "desktop", "cli": "terminal"}.get(s.get("entry"), "background"),
                        state=live.state if live else "saved", title=_name(s.get("renamed"), mine, s["title"]),
                        mode=(live.mode if live else mine.get("mode")), pr=_pr_for(rid, s.get("branch")),
                        worktrees=_session_wts(s, have)))
    for sid, live in list(_LIVE.items()):  # a live session whose transcript isn't written yet
        if live.rid == rid and not any(x["id"] == sid for x in out):
            out.insert(0, {"id": sid, "title": live.title, "branch": live.branch, "source": "lfg", "state": live.state,
                           "model": live.model, "mode": live.mode, "updated": live.started, "cost": None,
                           "skills": []})
    if changed:
        C.ensure_dir(C.lfg_path("sessions"))
        C.write_json(C.lfg_path("sessions", "list-cache.json"), {k: v for k, v in cache.items() if os.path.exists(k)})
    return {"sessions": out, "modes": MODES, "models": list(MODELS)}


def _worktree_names(root):
    """Names (folder names) of this repo's worktrees other than the main checkout."""
    from . import worktree as W
    main = os.path.realpath(C.main_root(root))
    return {os.path.basename(w["path"].rstrip("/")) for w in W.listing(root) if os.path.realpath(w["path"]) != main}


def _session_wts(s, have):
    """The worktrees a session made or works in: [{name, made, exists}], the one it runs in first."""
    out = []
    for name in [s.get("worktree_name")] + list(s.get("wt_made") or []) + list(s.get("wt_used") or []):
        if name and not any(x["name"] == name for x in out):
            out.append({"name": name, "made": name in (s.get("wt_made") or []), "exists": name in have})
    return out


def delete(rid, root, sids):
    """Delete sessions of this project: each transcript (and its folder of subagent and tool output) is moved into
    ~/.lfg/trash/sessions/<when>/, so Claude Code no longer lists or resumes it but it can still be put back by
    moving it home. A session running here is left alone."""
    if not isinstance(sids, list) or not sids:
        raise Invalid("pick the sessions to delete")
    base = folder_for(root) if root else ""
    trash = C.lfg_path("trash", "sessions", time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4])
    done, skipped = [], []
    for sid in sids:
        sid = str(sid)
        if not re.match(r"^[0-9a-f-]{36}$", sid):
            skipped.append({"id": sid, "why": "not a session id"})
            continue
        lv = _LIVE.get(sid)
        if lv and lv.state not in ("ended", "saved"):
            skipped.append({"id": sid, "why": "it's running here: end it first"})
            continue
        p = transcript(sid, root)
        d = os.path.dirname(p) if p else ""
        if not p or not base or not (d == base or d.startswith(base + "-worktrees-")):
            skipped.append({"id": sid, "why": "not a session of this project"})
            continue
        dest = C.ensure_dir(os.path.join(trash, os.path.basename(d)))
        os.replace(p, os.path.join(dest, os.path.basename(p)))
        extra = os.path.join(d, sid)
        if os.path.isdir(extra):
            os.replace(extra, os.path.join(dest, sid))
        _LIVE.pop(sid, None)
        done.append(sid)
    if done:
        C.audit("sessions-deleted", {"repo": rid, "sessions": done, "trash": trash})
    return {"deleted": len(done), "skipped": skipped, "trash": trash if done else None}


LFG_PROMPTS = [  # LFG's own background runs, by how their prompt starts: a readable title instead
    (re.compile(r"^PR mode review for the dashboard\. Review pull request #(\d+)"), "AI review of PR #%s"),
    (re.compile(r"^Comment triage mode for the dashboard\. This is my own pull request #(\d+)"),
     "Comments read on PR #%s"),
    (re.compile(r"^You are answering a reviewer's question about pull request #(\d+)"), "Diff question on PR #%s"),
    (re.compile(r"^Fix mode, started from the LFG dashboard's fix list for my pull request #(\d+)"),
     "Fix run for PR #%s"),
    (re.compile(r"^Create exactly one new Linear issue"), "Linear ticket"),
    (re.compile(r"^Read only\. Call list_teams"), "Linear lists"),
]


SIDE_TITLES = ("Ask · ", "Fix · ", "Review talk · ")  # the Editor's side chats and a review's talk session


SIDE_PREFIXES = (  # LFG's one-shot writers (commit message, PR text), by how their prompt starts
    "Write a git commit message for this change", "Write a GitHub pull request for this change",
    "Write commit message", "Write PR description")


def is_side(title):
    """True for a session LFG started for one job (a PR review, a question on lines, a fix run, a Linear
    ticket, a side chat in the Editor): opened from where it began, kept out of the list of your own chats."""
    t = str(title or "")
    if t.startswith(SIDE_TITLES) or t.startswith(SIDE_PREFIXES) or "About my uncommitted change to `" in t:
        return True
    for _rx, fmt in LFG_PROMPTS:
        head = fmt.split("%s")[0]
        if t == fmt or ("%s" in fmt and t.startswith(head) and t[len(head):].isdigit()):
            return True
    return False


def _title(text):
    for rx, fmt in LFG_PROMPTS:
        m = rx.match(str(text or ""))
        if m:
            return fmt % m.group(1) if "%s" in fmt else fmt
    return _one_line(text)


def _one_line(text):
    text = re.sub(r"\s+", " ", str(text or "")).strip()
    return text[:90] + "…" if len(text) > 90 else text


# ---------------------------------------------------------------- a live session

class Live:
    """One running `claude -p` in stream-json mode, kept open by `lfg ui` between your messages."""

    def __init__(self, sid, rid, root, model, mode, title, resume, fork_of=None, fork_at=None):
        self.sid, self.rid, self.root, self.model, self.mode, self.title = sid, rid, root, model, mode, title
        self.state, self.pending, self.allowed = "starting", {}, set()
        self.started, self.cost, self.error, self.queued = C.now_iso(), None, None, []
        self._branch, self._replies, self._turns = (0, ""), {}, 0
        from . import prreview as PR
        env, self.via = PR._child_env(root)
        env["CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING"] = "1"  # so Rewind can put files back, as in the terminal
        if fork_of:  # a copy of another session (up to one of its lines), under a new id
            where = ["--resume", fork_of, "--fork-session", "--session-id", sid] + \
                (["--resume-session-at", fork_at] if fork_at else [])
        else:
            where = ["--resume", sid] if resume else ["--session-id", sid]
        argv = [C.which("claude") or "claude", "-p", "--input-format", "stream-json", "--output-format",
                "stream-json", "--verbose", "--permission-prompt-tool", "stdio", "--permission-mode", mode] + \
            (["--model", model] if model else []) + where
        self.log = open(os.path.join(C.ensure_dir(C.lfg_path("sessions")), sid + ".stderr"), "ab")
        self.proc = subprocess.Popen(argv, cwd=root, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=self.log, start_new_session=True, close_fds=True)
        self._write({"type": "control_request", "request_id": "init-" + sid[:8], "request": {"subtype": "initialize"}})
        threading.Thread(target=self._read, daemon=True).start()

    @property
    def branch(self):
        """The branch checked out where the session works, read again every few seconds (it can change)."""
        if time.time() - self._branch[0] > 3:
            self._branch = (time.time(), C.git_branch(self.root))
        return self._branch[1]

    def _write(self, obj):
        try:
            self.proc.stdin.write((json.dumps(obj) + "\n").encode())
            self.proc.stdin.flush()
            return True
        except (OSError, ValueError):
            return False

    def _read(self):
        for raw in self.proc.stdout:
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            t = ev.get("type")
            if t == "control_request" and (ev.get("request") or {}).get("subtype") == "can_use_tool":
                self._ask(ev)
            elif t == "control_response":
                r = ev.get("response") or {}
                if str(r.get("request_id")).startswith("init-") and self.state == "starting":
                    self.state = "idle"  # ready for messages and control requests
                box = self._replies.get(r.get("request_id"))
                if box:
                    box.append(r)
                    box[0].set()
            elif t == "system" and ev.get("subtype") == "init":
                self.model = ev.get("model") or self.model
                if isinstance(ev.get("slash_commands"), list):  # what this Claude Code accepts: keep it for the menu
                    _remember_commands(ev["slash_commands"])
                if self.state == "starting":
                    self.state = "idle"
            elif t == "rate_limit_event":
                save_limits(ev.get("rate_limit_info") or {})
            elif t == "assistant" and self.state in ("starting", "idle"):
                self.state = "working"
            elif t == "result":
                self._turns += 1
                self.cost = ev.get("total_cost_usd") if ev.get("total_cost_usd") is not None else self.cost
                if ev.get("is_error"):
                    self.error = str(ev.get("result") or ev.get("subtype") or "the turn failed")[:400]
                self.state = "idle" if not self.pending else "needs-you"
                if self.queued:  # a message sent while Claude was busy goes in now
                    self._send_queued(self.queued.pop(0))
                else:
                    path = transcript(self.sid, self.root)
                    spent = _cost(path) if path else None
                    N.add("session", "Claude finished in “%s”" % _one_line(self.title)[:60],
                          "Done" + (" · $%.2f so far" % spent if spent else ""), "#sessions/" + self.sid,
                          self.rid, ok=not ev.get("is_error"))
        self.state = "ended"
        for box in list(self._replies.values()):  # nobody waits on a reply that can't come now
            box[0].set()
        self.proc.stdout.close()
        self.log.close()
        try:
            self.proc.wait(timeout=5)  # reap it
        except subprocess.TimeoutExpired:
            pass

    def _ask(self, ev):
        req = ev.get("request") or {}
        tool = req.get("tool_name") or "?"
        kind = INTERACTIVE.get(tool, "permission")
        if kind == "permission" and tool in self.allowed:  # "Allow for this session" earlier
            self._answer(ev["request_id"], req, True)
            return
        self.pending[ev["request_id"]] = {"id": ev["request_id"], "tool": tool, "kind": kind,
                                          "input": req.get("input") or {},
                                          "description": req.get("description") or "", "at": C.now_iso(),
                                          "can_remember": kind == "permission"
                                          and bool(req.get("permission_suggestions")),
                                          "raw": req}
        self.state = "needs-you"
        qs = (req.get("input") or {}).get("questions") or []
        head, body = {
            "question": ("Claude has %s for you in “%s”" % ("a question" if len(qs) < 2 else "%d questions" % len(qs),
                                                           _one_line(self.title)[:60]),
                         _one_line(str((qs[0] if qs else {}).get("question") or ""))[:140]),
            "plan": ("Claude's plan is ready in “%s”" % _one_line(self.title)[:60],
                     "Approve it, or say what to change"),
        }.get(kind, ("Claude needs your OK in “%s”" % _one_line(self.title)[:60], "%s: %s" % (
            tool, _one_line(req.get("description") or json.dumps(req.get("input") or {}))[:120])))
        N.add("session", head, body, "#sessions/" + self.sid, self.rid, needs=True)

    def _answer(self, rid_, req, allow, message="", remember=False):
        resp = {"behavior": "allow", "updatedInput": req.get("input") or {}} if allow else \
            {"behavior": "deny", "message": message or "The user said no to this. Ask before trying another way."}
        if allow and remember and req.get("permission_suggestions"):  # saved like the terminal's "don't ask again"
            resp["updatedPermissions"] = req["permission_suggestions"]
        self._write({"type": "control_response", "response": {"subtype": "success", "request_id": rid_,
                                                                "response": resp}})

    def decide(self, request_id, decision, answers=None, message=""):
        """Answer a prompt. A permission: once / session / always / deny. Claude's questions (AskUserQuestion):
        "answer" with {question text: chosen label(s) or your own words}, which goes back as the tool's input, the way
        Claude Code's own picker answers; or "skip". A plan (ExitPlanMode): "approve", or "revise" with what to
        change. Questions and plans are never remembered: each one needs its own answer."""
        p = self.pending.get(request_id)
        if not p:
            raise Invalid("that request was already answered")
        kind, raw = p.get("kind", "permission"), p["raw"]
        if kind == "question":
            if decision == "answer":
                resp = {"behavior": "allow", "updatedInput": dict(raw.get("input") or {},
                                                                  answers=_check_answers(raw.get("input"), answers))}
            elif decision == "skip":
                resp = {"behavior": "deny", "message": "The user skipped these questions without answering. Carry on "
                        "with your best judgement and say which assumptions you made, or ask again later if it "
                        "matters."}
            else:
                raise Invalid("answer the questions, or skip them")
            self._respond(request_id, resp)
        elif kind == "plan":
            if decision == "approve":
                self._respond(request_id, {"behavior": "allow", "updatedInput": raw.get("input") or {}})
            elif decision == "revise":
                self._respond(request_id, {"behavior": "deny", "message": "The user wants changes to the plan before "
                              "you start: %s\nRevise the plan and present it again." % (str(message or "").strip()
                                                                                       or "(no details given)")})
            else:
                raise Invalid("approve the plan, or say what to change")
        else:
            if decision in ("always", "session"):
                self.allowed.add(p["tool"])
            self._answer(request_id, raw, decision in ("once", "always", "session"), remember=decision == "always")
        self.pending.pop(request_id, None)
        self.state = "needs-you" if self.pending else "working"

    def _respond(self, rid_, resp):
        self._write({"type": "control_response", "response": {"subtype": "success", "request_id": rid_,
                                                                "response": resp}})

    def control(self, request, timeout=30):
        """Ask Claude Code something on its control channel and wait for the answer (rewind, context usage)."""
        rid_ = "%s-%s" % (request.get("subtype", "req")[:12], uuid.uuid4().hex[:8])
        box = self._replies[rid_] = [threading.Event()]
        try:
            if not self._write({"type": "control_request", "request_id": rid_, "request": request}) or \
                    not box[0].wait(timeout) or len(box) < 2:
                raise Invalid("Claude Code didn't answer; continue the session and try again")
        finally:
            self._replies.pop(rid_, None)
        r = box[1]
        if r.get("subtype") != "success":
            raise Invalid(str(r.get("error") or "Claude Code said no")[:300])
        return r.get("response") or {}

    def say(self, text, attachments=None):
        content = _content(text, attachments)
        if self.state in ("working", "needs-you") or self.pending:
            self.queued.append(content)  # Claude is mid-turn or waiting on you: it goes in when this turn ends
            return "queued"
        self.error = None
        if not self._write({"type": "user", "message": {"role": "user", "content": content}}):
            self.state = "ended"
            raise Invalid("this session has ended; continue it to start it again")
        self.state = "working"
        return "sent"

    def _idle(self):
        if self.state in ("working", "needs-you", "starting") or self.pending:
            raise Invalid("wait for Claude to finish (or press Stop) first")

    def rewind_preview(self, message):
        """What rewinding the code to before `message` would change: files and lines, or why it can't."""
        self._idle()
        r = self.control({"subtype": "rewind_files", "user_message_id": message, "dry_run": True})
        return {"can": bool(r.get("canRewind")), "why": r.get("error") or "", "files": r.get("filesChanged") or [],
                "insertions": r.get("insertions") or 0, "deletions": r.get("deletions") or 0}

    def rewind(self, message, what):
        """Claude Code's Rewind: undo the conversation from `message` on, the files Claude changed since, or both.
        The rewound prompt comes back so it can be edited and sent again."""
        self._idle()
        if what not in ("both", "chat", "code"):
            raise Invalid("rewind the conversation, the code, or both")
        out = {}
        if what in ("both", "code"):
            r = self.control({"subtype": "rewind_files", "user_message_id": message})
            if not r.get("canRewind", True):
                raise Invalid(r.get("error") or "there's no saved copy of the files from then")
            out["code"] = True
        if what in ("both", "chat"):
            r = self.control({"subtype": "rewind_conversation", "target_message_uuid": message})
            out.update(chat=bool(r.get("rewound", True)), prefill=r.get("prefillText") or "")
        return out

    def context(self):
        """How full the context window is, from Claude Code (/context's summary, no extra API calls)."""
        r = self.control({"subtype": "get_context_usage", "detail": "summary"}, timeout=15)
        return {"percent": r.get("percentage"), "used": r.get("totalTokens"), "max": r.get("maxTokens"),
                "auto_compact_at": r.get("autoCompactThreshold") if r.get("isAutoCompactEnabled") else None,
                "parts": [{"name": c.get("name"), "tokens": c.get("tokens")} for c in r.get("categories") or []
                          if c.get("kind") == "used" and c.get("tokens")]}

    def set_mode(self, mode):
        if mode not in MODES:
            raise Invalid("not a permission mode")
        self._write({"type": "control_request", "request_id": "mode-" + uuid.uuid4().hex[:8],
                     "request": {"subtype": "set_permission_mode", "mode": mode}})
        self.mode = mode
        _remember(self.sid, mode=mode)

    def set_model(self, model):
        """Switch the model for the rest of this session (the next turn on), as /model does in the terminal."""
        self._write({"type": "control_request", "request_id": "model-" + uuid.uuid4().hex[:8],
                     "request": {"subtype": "set_model", "model": model}})
        self.model = model
        _remember(self.sid, model=model)

    def _send_queued(self, content):
        self.error = None
        if self._write({"type": "user", "message": {"role": "user", "content": content}}):
            self.state = "working"

    STOP_GRACE = 8  # seconds Claude Code gets to stop its turn before the process is ended

    def interrupt(self):
        """Stop what Claude is doing, as Esc does in the terminal. Open prompts are answered "no" first (Claude can't
        stop while it waits on one). If the turn hasn't ended after a few seconds (a tool that ignores the
        interrupt, a stuck process), the process is ended; the session can be continued later."""
        self.queued = []
        for rid_ in list(self.pending):
            self._respond(rid_, {"behavior": "deny", "message": "The user stopped this turn."})
            self.pending.pop(rid_, None)
        if self.state == "needs-you":
            self.state = "working"
        turn = self._turns
        if not self._write({"type": "control_request", "request_id": "stop-" + uuid.uuid4().hex[:8],
                            "request": {"subtype": "interrupt"}}):
            self._end_now()
            return
        if self.state in ("working", "starting"):
            threading.Thread(target=self._stop_watch, args=(turn,), daemon=True).start()

    def _stop_watch(self, turn):
        end = time.time() + self.STOP_GRACE
        while time.time() < end:
            if self._turns != turn or self.state not in ("working", "starting") or self.proc.poll() is not None:
                return  # the turn ended: Claude stopped
            time.sleep(0.25)
        self.error = "Claude didn't stop on its own, so LFG ended it. Send a message to continue the session."
        self._end_now()

    def _end_now(self):
        """End the Claude Code process and every tool it started (its own process group)."""
        import signal
        for sig, wait in ((signal.SIGINT, 2), (signal.SIGTERM, 2), (signal.SIGKILL, 1)):
            if self.proc.poll() is not None:
                break
            try:
                os.killpg(self.proc.pid, sig)
            except (OSError, ProcessLookupError):
                break
            try:
                self.proc.wait(timeout=wait)
            except subprocess.TimeoutExpired:
                continue
        self.state = "ended"

    def stop(self):
        try:
            self.proc.stdin.close()
        except OSError:
            pass
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.terminate()
        self.state = "ended"


def _check(text, attachments=None):
    text = str(text or "").strip()
    if not text and not attachments:
        raise Invalid("write a message first")
    if len(text) > 50000:
        raise Invalid("that message is too long")
    return text


def workdir(root, where):
    """Where a new session works: this checkout ("here"), an existing worktree of the repo ("worktree", its path),
    or a new worktree on a new branch forked from `base` ("new"). Never switches anybody's checkout."""
    from . import worktree as W
    where = where if isinstance(where, dict) else {}
    kind = where.get("kind") or "here"
    if kind == "here":
        return root
    if kind == "worktree":
        path = os.path.realpath(str(where.get("path") or ""))
        if not any(os.path.realpath(w["path"]) == path for w in W.listing(root)) or not os.path.isdir(path):
            raise Invalid("that worktree isn't part of this project any more")
        return path
    if kind == "branch":  # an existing branch, in a worktree of its own (or the one it already has)
        branch = str(where.get("branch") or "").strip()
        have = next((w["path"] for w in W.listing(root) if w["branch"] == branch), None)
        if have:
            return have
        try:
            return W.new(root, branch)["path"]
        except (ValueError, RuntimeError) as e:
            raise Invalid("couldn't make the worktree: %s" % e) from None
    if kind == "new":
        branch = str(where.get("branch") or "").strip()
        try:
            return W.new(root, branch, (str(where.get("base") or "").strip() or None))["path"]
        except (ValueError, RuntimeError) as e:
            raise Invalid("couldn't make the worktree: %s" % e) from None
    raise Invalid("unknown place to work")


# ---------------------------------------------------------------- attachments (drag and drop, paste, upload)

IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}
MAX_IMAGE, MAX_FILE, MAX_ATTACH = 5 * 1024 * 1024, 20 * 1024 * 1024, 10


def upload(name, mime, data_b64):
    """Keep a file dropped on the composer in ~/.lfg/uploads (only readable by you) and say where it is."""
    try:
        data = base64.b64decode(str(data_b64 or ""), validate=True)
    except (binascii.Error, ValueError):
        raise Invalid("that file didn't arrive whole") from None
    image = mime in IMAGE_TYPES
    if not data or len(data) > (MAX_IMAGE if image else MAX_FILE):
        raise Invalid("files can be up to %d MB (images %d MB)" % (MAX_FILE >> 20, MAX_IMAGE >> 20))
    base = re.sub(r"[^A-Za-z0-9._-]+", "-", os.path.basename(str(name or "file"))).strip(".-")[:80] or "file"
    top = C.lfg_path("uploads")
    folder = C.ensure_dir(os.path.join(top, time.strftime("%Y%m%d")))
    os.chmod(top, 0o700)
    path = os.path.join(os.path.realpath(folder), "%s-%s" % (uuid.uuid4().hex[:8], base))
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(data)
    return {"path": path, "name": base, "image": image, "type": mime if image else "", "size": len(data)}


def _content(text, attachments):
    """A message as Claude Code takes it: images as image blocks (like a pasted screenshot, [Image #1] in the text)
    and any other file as an @path mention, which Claude Code reads in for the model."""
    text = str(text or "").strip()
    if not attachments:
        return text
    if not isinstance(attachments, list) or len(attachments) > MAX_ATTACH:
        raise Invalid("attach up to %d files at a time" % MAX_ATTACH)
    root, blocks, mentions = os.path.realpath(C.lfg_path("uploads")) + os.sep, [], []
    for a in attachments:
        path = os.path.realpath(str((a or {}).get("path") or ""))
        if not path.startswith(root) or not os.path.isfile(path):
            raise Invalid("an attachment is gone; add it again")
        mime = str((a or {}).get("type") or "")
        if mime in IMAGE_TYPES:
            with open(path, "rb") as fh:
                data = fh.read()
            blocks.append({"type": "image", "source": {"type": "base64", "media_type": mime,
                                                       "data": base64.b64encode(data).decode()}})
        else:
            mentions.append("@" + path)
    tags = " ".join("[Image #%d]" % (i + 1) for i in range(len(blocks)))
    body = "\n".join(x for x in (" ".join(filter(None, (tags, text))), " ".join(mentions)) if x)
    return blocks + [{"type": "text", "text": body}] if blocks else body


def image(sid, root, line, index):
    """One image from a session's transcript (a message's image block), as a data: URL for the page."""
    path = transcript(sid, root) if re.match(r"^[0-9a-f-]{36}$", str(sid or "")) else None
    if not path:
        raise Invalid("that session's transcript is gone")
    with open(path, "rb") as fh:
        for raw in fh:
            if line.encode() not in raw:
                continue
            ev = json.loads(raw)
            if ev.get("uuid") != line:
                continue
            content = (ev.get("message") or {}).get("content")
            c = content[int(index)] if isinstance(content, list) and 0 <= int(index) < len(content) else {}
            src = c.get("source") or {} if isinstance(c, dict) and c.get("type") == "image" else {}
            if src.get("type") == "base64" and src.get("media_type") in IMAGE_TYPES and \
                    len(src.get("data") or "") < 12_000_000:
                return {"src": "data:%s;base64,%s" % (src["media_type"], src["data"])}
            break
    raise Invalid("that image isn't in the transcript")


def start(rid, root, text, model=None, mode="default", title="", where=None, attachments=None):
    """A new session, starting with `text`, in this checkout or a worktree of it (see workdir)."""
    if not root or not os.path.isdir(root):
        raise Invalid("LFG doesn't know where this project is on disk")
    if not C.which("claude"):
        raise Invalid("Claude Code (claude) isn't on PATH")
    text = _check(text, attachments)
    model = str(model or "").strip()  # none: Claude Code's own default, as the project's setup decides
    if model and (len(model) > 80 or not MODEL_ID_OK.match(model)):
        raise Invalid("that isn't a model name Claude Code accepts")
    model = model or None
    mode = mode if mode in MODES else "default"
    sid = str(uuid.uuid4())
    title = _one_line(title or text or "Image")[:90]
    cwd = workdir(root, where)
    with _LOCK:
        live = _LIVE[sid] = Live(sid, rid, cwd, model, mode, title, resume=False)
    _remember(sid, lfg=True, rid=rid, title=title, mode=mode, model=model, created=live.started, root=root, cwd=cwd)
    live.say(text, attachments)
    return {"id": sid}


def fork(rid, root, sid, at, text, attachments=None):
    """Claude Code's fork: a new session with this one's conversation (up to line `at`, else all of it), carried on
    with `text`. The original stays as it was. It works in the same folder."""
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")) or (at and not re.match(r"^[0-9a-f-]{36}$", str(at))):
        raise Invalid("not a session id")
    text = _check(text, attachments)
    path = transcript(sid, root)
    if not path:
        raise Invalid("that session's transcript is gone")
    _items, meta = read(path, limit=1)
    mine = _index().get(sid) or {}
    cwd = meta["cwd"] if meta["cwd"] and os.path.isdir(meta["cwd"]) else root
    new = str(uuid.uuid4())
    title = "Fork: " + _one_line(mine.get("title") or meta["title"] or meta["first"] or "session")[:80]
    mode = mine.get("mode") or "default"
    with _LOCK:
        live = _LIVE[new] = Live(new, rid, cwd, mine.get("model"), mode, title, resume=False, fork_of=sid,
                                 fork_at=at or None)
    _remember(new, lfg=True, rid=rid, title=title, mode=mode, created=live.started, root=root, cwd=cwd,
              forked_from=sid)
    live.say(text, attachments)
    return {"id": new}


def resume(rid, root, sid):
    """Continue a saved session (from the terminal, the desktop app or an earlier LFG session) here."""
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")):
        raise Invalid("not a session id")
    with _LOCK:
        live = _LIVE.get(sid)
        if live and live.state != "ended":
            return {"id": sid, "live": True}
        path = transcript(sid, root)
        if not path:
            raise Invalid("that session's transcript is gone")
        _items, meta = read(path, limit=1)
        cwd = meta["cwd"] if meta["cwd"] and os.path.isdir(meta["cwd"]) else root
        mine = _index().get(sid) or {}
        _LIVE[sid] = Live(sid, rid, cwd, mine.get("model"), mine.get("mode") or "default",
                          mine.get("title") or meta["title"] or _one_line(meta["first"]) or "Session", resume=True)
    _remember(sid, lfg=True, rid=rid, resumed=C.now_iso())
    return {"id": sid, "live": True}


def set_model(sid, model):
    """The model for a session: switched now when it's running, and used when a saved one is continued."""
    model = str(model or "").strip()
    if model not in MODELS and not re.match(r"^claude-[a-z0-9.-]{2,60}(\[1m\])?$", model):
        raise Invalid("not a model")
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")):
        raise Invalid("not a session id")
    with _LOCK:
        live = _LIVE.get(sid)
    if live and live.state != "ended":
        live.set_model(model)
        return {"saved": True, "live": True}
    _remember(sid, model=model)
    return {"saved": True, "live": False}


SID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)


def find(text, rid, root):
    """A session to resume from whatever was pasted: its id, `claude --resume <id>`, or its transcript's path.
    Says whether it belongs to this project (its checkout or a worktree of it), to another project LFG knows, or to
    a folder LFG doesn't, so the page can open it in the right place."""
    from . import dash
    m = SID.search(str(text or ""))
    if not m:
        return {"found": False, "why": "That doesn't contain a session ID. One looks like "
                                       "1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f (Claude Code shows it in /status)."}
    sid = m.group(0).lower()
    path = transcript(sid, root)
    if not path:
        return {"found": False, "id": sid, "why": "No session with that ID on this computer."}
    _items, meta = read(path, limit=1)
    out = {"found": True, "id": sid, "cwd": meta["cwd"], "updated": meta["updated"], "branch": meta["branch"],
           "title": meta["title"] or _one_line(meta["first"]) or "Untitled session", "live": sid in _LIVE}
    folder = os.path.dirname(path)

    def belongs(r):
        base = folder_for(r) if r and os.path.isdir(r) else None
        return bool(base) and (folder == base or folder.startswith(base + "-worktrees-"))
    out["here"] = belongs(root)
    if not out["here"]:
        for r in dash.repos()["repos"]:
            if r["id"] != rid and belongs(r.get("root")):
                out["project"] = {"id": r["id"], "name": r["name"]}
                break
    out["folder_exists"] = bool(meta["cwd"]) and os.path.isdir(meta["cwd"])
    return out


def live(sid):
    l_ = _LIVE.get(sid)
    if not l_:
        raise Invalid("this session isn't running here; press Continue to start it again")
    return l_


def detail(rid, root, sid):
    """One session: what was said and done (from its transcript), plus its live state and open permission prompts."""
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")):
        return {"available": False, "why": "not a session id"}
    l_ = _LIVE.get(sid)
    path = transcript(sid, l_.root if l_ else root)
    items, meta = read(path)
    mine = _index().get(sid) or {}
    from . import headroom as H
    via = l_.via if l_ else ("headroom" if H.base_url(root, use_env=False).rstrip("/") == H.local_url() else "direct")
    return {"available": True, "id": sid, "items": items,
            "title": _name(meta["title"], mine, _title(meta["first"]) or "New session"),
            "branch": (l_.branch if l_ else None) or meta["branch"], "model": (l_.model if l_ else None) or
            meta["model"] or mine.get("model"), "mode": (l_.mode if l_ else mine.get("mode")) or "default",
            "modes": MODES, "source": "lfg" if mine.get("lfg") else
            {"claude-desktop": "desktop", "cli": "terminal"}.get(meta["entry"], "background"),
            "state": l_.state if l_ else "saved", "pending": [{k: v for k, v in p.items() if k != "raw"}
                                                              for p in (l_.pending.values() if l_ else [])],
            "queued": [_text_of(q) if isinstance(q, list) else q for q in l_.queued] if l_ else [],
            "error": l_.error if l_ else None, "forked_from": mine.get("forked_from"),
            "cost": _cost(path) if path else None, "additions": meta.get("additions", 0),
            "deletions": meta.get("deletions", 0),
            "skills": meta["skills"], "via": via, "updated": meta["updated"], "files": meta["files"],
            "issues": meta["issues"], "pr": _pr_for(rid, (l_.branch if l_ else None) or meta["branch"]),
            "worktree_name": _wt_name(root, l_.root if l_ else meta["cwd"]),
            "worktrees": _session_wts({"worktree_name": _wt_name(root, l_.root if l_ else meta["cwd"]),
                                       "wt_made": meta["wt_made"], "wt_used": meta["wt_used"]},
                                      _worktree_names(root) if root else set()),
            "activity": activity(path, meta.get("activity") or [], bool(l_ and l_.state not in ("ended", "saved")),
                                 turn=bool(l_ and l_.state in ("working", "starting", "needs-you")))}


EDIT_TOOLS = ("Edit", "MultiEdit", "Write", "NotebookEdit")


def changes(rid, root, sid, into=""):
    """Every file this session changed, as diffs: Claude Code keeps the exact patch of each Edit and the content of
    each new file in its transcript, so this is what the session itself did (not what git shows now, which can mix in
    other sessions and your own edits). Edits that were denied, failed or rewound are left out. One file's edits stay
    separate hunks, in order, each with when it was made. Changes made by shell commands (sed, a script, a
    formatter) aren't recorded as edits; they're listed as commands to look at."""
    if not re.match(r"^[0-9a-f-]{36}$", str(sid or "")):
        return {"available": False, "why": "not a session id"}
    l_ = _LIVE.get(sid)
    path = transcript(sid, l_.root if l_ else root)
    if not path:
        return {"available": False, "why": "This session's transcript isn't on this computer."}
    items, meta = read(path, limit=10 ** 6)
    kept = {it["id"] for it in items if it.get("k") == "tool" and it.get("name") in EDIT_TOOLS
            and "result" in it and not it.get("error")}
    shells = [{"command": _one_line(str((it.get("input") or {}).get("command") or ""))[:240], "ts": it.get("ts")}
              for it in items if it.get("k") == "tool" and it.get("name") == "Bash" and "result" in it
              and SHELL_WRITES.search(QUIET.sub(" ", str((it.get("input") or {}).get("command") or "")))]
    base = meta.get("cwd") or root or ""
    wts = _worktrees_of(root)
    files, order = {}, []
    with open(path, "rb") as fh:
        for raw in fh:
            try:
                ev = json.loads(raw)
            except ValueError:
                continue
            r = ev.get("toolUseResult")
            if ev.get("type") != "user" or ev.get("isSidechain") or not isinstance(r, dict) or not r.get("filePath"):
                continue
            ids = [c.get("tool_use_id") for c in (ev.get("message") or {}).get("content") or []
                   if isinstance(c, dict) and c.get("type") == "tool_result"]
            if not any(i in kept for i in ids):
                continue
            fp = r["filePath"]
            wt = _worktree_for(wts, fp)
            if wt:  # one of this repo's worktrees: part of the project, shown under that worktree
                rel = "%s/%s" % (wt["name"], os.path.relpath(os.path.realpath(fp), wt["path"]))
            else:
                rel = os.path.relpath(fp, base) if base and fp.startswith(base.rstrip("/") + "/") else fp
            f = files.get(rel)
            if f is None:
                f = files[rel] = {"path": rel, "old_path": "", "status": "added" if r.get("type") == "create" else
                                  "modified", "additions": 0, "deletions": 0, "binary": False, "too_big": False,
                                  "hunks": [], "edits": 0, "first": ev.get("timestamp"), "last": None,
                                  "outside": rel == fp,  # a scratch file or another repo, not this project
                                  "worktree": wt["name"] if wt else None}
                if wt:
                    f["full"] = fp
                order.append(rel)
            f["edits"] += 1
            f["last"] = ev.get("timestamp")
            when = _clock(ev.get("timestamp"))
            patch = r.get("structuredPatch") or []
            if not patch and r.get("type") == "create":
                body = str(r.get("content") or "").split("\n")
                patch = [{"oldStart": 0, "oldLines": 0, "newStart": 1, "newLines": len(body),
                          "lines": ["+" + x for x in body]}]
            for h in patch:
                old, new = int(h.get("oldStart") or 0), int(h.get("newStart") or 0)
                lines = []
                for ln in h.get("lines") or []:
                    t = ln[:1] if ln[:1] in ("+", "-", " ") else " "
                    lines.append({"t": t, "old": old if t != "+" else None, "new": new if t != "-" else None,
                                  "text": ln[1:] if ln[:1] in ("+", "-", " ") else ln})
                    old += t != "+"
                    new += t != "-"
                    f["additions"] += t == "+"
                    f["deletions"] += t == "-"
                f["hunks"].append({"header": "@@ -%s,%s +%s,%s @@%s" % (h.get("oldStart"), h.get("oldLines"),
                                   h.get("newStart"), h.get("newLines"), "  ·  edited " + when if when else ""),
                                   "lines": lines})
    out = sorted((files[k] for k in order), key=lambda f: f["outside"])  # the project's files first
    for f in out:
        if sum(len(h["lines"]) for h in f["hunks"]) > 6000:
            f["too_big"], f["hunks"] = True, []
    used = {f["worktree"] for f in out if f["worktree"]}
    return {"available": True, "id": sid, "files": out, "shell": shells[-30:],
            "additions": sum(f["additions"] for f in out), "deletions": sum(f["deletions"] for f in out),
            "worktrees": [_merge_state(root, w, into) for w in wts if w["name"] in used]}


def _worktrees_of(root):
    """This repo's worktrees other than the main checkout: [{name, path, branch}], deepest path first."""
    from . import worktree as W
    if not root or not os.path.isdir(root):
        return []
    main = os.path.realpath(C.main_root(root))
    out = [{"name": os.path.basename(w["path"].rstrip("/")), "path": os.path.realpath(w["path"]),
            "branch": w.get("branch") or ""} for w in W.listing(root)]
    return sorted((w for w in out if w["path"] != main), key=lambda w: -len(w["path"]))


def _worktree_for(wts, fp):
    real = os.path.realpath(fp)
    return next((w for w in wts if real.startswith(w["path"] + "/")), None)


def _merge_state(root, w, into):
    """Where a worktree's branch stands against the branch you'd merge it into: commits not in it yet, and
    uncommitted changes (which a merge never takes)."""
    into = into or C.git_branch(root)
    out = dict(w, into=into, ahead=0, dirty=0)
    if os.path.isdir(w["path"]):
        st = C.run(["git", "status", "--porcelain"], cwd=w["path"], timeout=20).stdout
        out["dirty"] = len([x for x in st.splitlines() if x.strip()])
    if w["branch"] and into and w["branch"] != into:
        cp = C.run(["git", "rev-list", "--count", "%s..%s" % (into, w["branch"])], cwd=root, timeout=20)
        out["ahead"] = int(cp.stdout.strip() or 0) if cp.returncode == 0 else 0
    return out


QUIET = re.compile(r"\d?>>?\s*/dev/null|\d?>&\d")  # output thrown away, not a file written
SHELL_WRITES = re.compile(r"(\bsed\s+-i|>\s*[^&|\s]|\btee\b|\bmv\b|\bcp\b|\brm\b|\bpatch\b|"
                          r"\bgit\s+(apply|checkout|restore|stash|reset|mv|rm)\b|python3?\s+-\s*<<|\bprettier\b.*--write|\bruff\b.*(format|--fix)|"
                          r"\bblack\b|\bgofmt\b.*-w|\bnpm\s+(install|i)\b|\bpip\s+install\b)")


def _clock(ts):
    """An ISO timestamp as local "Oct 24, 21:05", for a hunk's edited-at label."""
    e = _epoch(ts)
    return time.strftime("%b %d, %H:%M", time.localtime(e)) if e else ""


def stop_all(wait=5, now=False):
    """End every live session together: their input closes, they get `wait` seconds between them to finish, and
    whatever is still running then (or at once, with `now`) is terminated."""
    live = [l_ for l_ in list(_LIVE.values()) if l_.state != "ended"]
    for l_ in live:
        try:
            l_.proc.stdin.close()
        except OSError:
            pass
    end = time.time() + (0 if now else wait)
    for l_ in live:
        try:
            l_.proc.wait(timeout=max(0.0, end - time.time()))
        except subprocess.TimeoutExpired:
            l_.proc.terminate()
        l_.state = "ended"


# ---------------------------------------------------------------- suggestions and @files for the composer

def suggestions(rid, root):
    """What to start a session on, from where this project actually is: your PR's open review comments, failing
    checks, runs in progress, your todos, uncommitted changes. Each is a ready prompt with the LFG skill for it."""
    out = []

    def add(title, prompt, skill, why, tone=""):
        if len(out) < 8 and not any(x["prompt"] == prompt for x in out):
            out.append({"title": title, "prompt": prompt, "skill": skill, "why": why, "tone": tone})
    branch = C.git_branch(root) if root else ""
    try:
        from . import prreview as PR
        for p in (C.read_json(os.path.join(PR.folder(rid), "mine.json"), {}) or {}).get("prs") or []:
            tri = PR._read(rid, p["number"], "triage.json", None) or {}
            worth = [t for t in (tri.get("threads") or {}).values() if not t.get("resolved") and not t.get("posted")
                     and (t.get("worth") or 0) >= 60]
            if worth:
                add("Fix %d review comment%s on PR #%d" % (len(worth), "" if len(worth) == 1 else "s", p["number"]),
                    "/lfg:fix the review comments worth fixing on PR #%d (%s): %s" % (
                        p["number"], p.get("headRefName"), "; ".join(_one_line(t.get("why") or t.get("body"))[:90]
                                                                    for t in worth[:4])),
                    "/lfg:fix", "%s on your PR" % ("Comments" if len(worth) > 1 else "A comment"), "warn")
    except Exception:
        pass
    try:
        from . import dash
        for r in (dash.runs(rid).get("runs") or [])[:20]:
            name = r.get("title") or r.get("slug") or r["run"]
            if r.get("ready") == "red":
                add("Fix the failing checks in “%s”" % _one_line(name)[:50],
                    "/lfg:fix the failing checks of run %s (%s)" % (r["run"], name), "/lfg:fix", "Checks failed",
                    "bad")
            elif r.get("life") == "active" and not r.get("owner"):
                add("Continue “%s”" % _one_line(name)[:56], "/lfg:lfg continue run %s: %s" % (r["run"], name),
                    "/lfg:lfg", "Run in progress" + (" on %s" % r["branch"] if r.get("branch") else ""), "on")
    except Exception:
        pass
    try:
        from . import todos as T
        for t in [t for t in T.listing()["todos"] if t.get("status") in ("in_progress", "todo")
                  and t.get("repo") in ("", rid)][:3]:
            add("Do: %s" % _one_line(t["text"])[:60], "/lfg:lfg %s" % t["text"] + ("\n\n%s" % t["notes"]
                                                                                  if t.get("notes") else ""),
                "/lfg:lfg", "From your todos" + (" (in progress)" if t["status"] == "in_progress" else ""))
    except Exception:
        pass
    if root:
        dirty = [x for x in C.run(["git", "status", "--porcelain"], cwd=root, timeout=10).stdout.splitlines() if x]
        if dirty:
            add("Check your %d uncommitted change%s" % (len(dirty), "" if len(dirty) == 1 else "s"),
                "/lfg:check the uncommitted changes on %s" % branch, "/lfg:check", "Lint, types, tests, build")
            add("Review your changes before you commit",
                "/lfg:review-coach review my uncommitted changes on %s" % branch, "/lfg:review-coach",
                "Standards, spec, blast radius")
    add("Explain how this project fits together", "/lfg:explain the architecture of this project: the main parts "
        "and how a request flows through them", "/lfg:explain", "A map of the code")
    return {"suggestions": out, "branch": branch}


_FILES = {}


def files(root, q, limit=60):
    """Tracked files and folders matching `q` for @-mentions, best first: every word of `q` in the path, matches on
    the name before matches deeper in the path, folders (ending in /) with them. Anything under a hidden folder or
    named with a leading dot (.github, .env.example, .claude) is left out."""
    if not root or not os.path.isdir(root):
        return {"files": []}
    hit = _FILES.get(root)
    if not hit or hit[0] < time.time() - 60:
        cp = C.run(["git", "ls-files"], cwd=root, timeout=20)
        paths = [p for p in (cp.stdout.splitlines() if cp.returncode == 0 else [])
                 if not any(part.startswith(".") for part in p.split("/"))]
        dirs = sorted({"/".join(p.split("/")[:i]) + "/" for p in paths for i in range(1, p.count("/") + 1)})
        hit = _FILES[root] = (time.time(), dirs + paths)
    words = [w for w in re.split(r"\s+", str(q or "").lower()) if w][:4]
    paths = hit[1]
    if words:
        paths = [p for p in paths if all(w in p.lower() for w in words)]

        def rank(p):
            name = p.rstrip("/").rsplit("/", 1)[-1].lower()
            return (not all(w in name for w in words), not name.startswith(words[0]), p.count("/"), len(p))
        paths = sorted(paths, key=rank)
    else:
        paths = [p for p in paths if p.endswith("/") and p.count("/") == 1] + \
            [p for p in paths if "/" not in p]  # nothing typed yet: the top folders and files
    return {"files": paths[:limit], "total": len(paths)}
