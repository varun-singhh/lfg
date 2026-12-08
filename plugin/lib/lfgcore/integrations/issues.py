"""Issue trackers: Linear (existing) and Jira (read-first).

Linear uses the config/MCP paths LFG already has where possible. Jira uses a user-provided base URL and
an API token stored in macOS Keychain. Tokens never appear in config, logs, Brain exports, or API responses.
"""
import base64
import json
import re
import urllib.error
import urllib.parse
import urllib.request

from .. import common as C

KEY_RE = re.compile(r"\b([A-Z][A-Z0-9]{1,9}-\d+)\b", re.I)
JIRA_KEY = re.compile(r"^[A-Z][A-Z0-9]{1,9}-\d+$", re.I)


class Invalid(ValueError):
    pass


def detect_key(*texts):
    for t in texts:
        m = KEY_RE.search(str(t or ""))
        if m:
            return m.group(1).upper()
    return ""


def linear_status():
    cfg = C.config().get("linear") or {}
    return {"configured": bool(cfg.get("team") or cfg.get("workspace")),
            "team": cfg.get("team") or "", "workspace": cfg.get("workspace") or "",
            "via": "Claude Code's Linear MCP"}


def linear_issue(key):
    """Read one Linear issue through the existing dev-graph mirror/todos metadata when available."""
    key = str(key or "").strip().upper()
    if not KEY_RE.match(key):
        raise Invalid("not an issue key")
    try:
        from .. import dash
        data = dash.issues()
        for i in data.get("issues", []):
            if key in (i.get("legacyRef"), i.get("slug"), i.get("key")):
                return {"provider": "linear", "key": key, "title": i.get("title"),
                        "status": i.get("status"), "priority": i.get("priority"),
                        "description": i.get("description") or "", "url": i.get("url") or "",
                        "acceptance": i.get("acceptanceCriteria") or ""}
    except Exception:
        pass
    return {"provider": "linear", "key": key, "available": False,
            "why": "not found in the local Linear mirror yet"}


def jira_config():
    raw = C.read_json(C.lfg_path("desktop", "jira.json"), {}) or {}
    return {"base_url": raw.get("base_url") or "", "email": raw.get("email") or "",
            "configured": bool(raw.get("base_url") and raw.get("email")),
            "has_token": _has_token()}


def _has_token():
    try:
        from . import secrets
        return secrets.has_secret("jira-api-token")
    except Exception:
        return False


def save_jira_config(base_url, email, token=""):
    base_url = str(base_url or "").strip().rstrip("/")
    email = str(email or "").strip()
    if not base_url.startswith("https://"):
        raise Invalid("Jira URL must start with https://")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise Invalid("enter the Jira account email")
    if token:
        from . import secrets
        secrets.set_secret("jira-api-token", token)
    C.write_json(C.lfg_path("desktop", "jira.json"), {"base_url": base_url, "email": email})
    return jira_config()


def _jira_request(path):
    cfg = jira_config()
    if not cfg["configured"]:
        raise Invalid("Jira isn't configured")
    from . import secrets
    token = secrets.get_secret("jira-api-token")
    if not token:
        raise Invalid("Jira API token isn't in Keychain")
    auth = base64.b64encode(("%s:%s" % (cfg["email"], token)).encode()).decode()
    url = cfg["base_url"] + path
    req = urllib.request.Request(url, headers={"Authorization": "Basic " + auth, "Accept": "application/json",
                                               "User-Agent": "lfg-desktop/%s" % C.VERSION})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Invalid("Jira sign-in failed; check the email and API token") from None
        if e.code == 404:
            raise Invalid("Jira issue not found") from None
        raise Invalid("Jira request failed (%d)" % e.code) from None
    except (urllib.error.URLError, ValueError, OSError):
        raise Invalid("Jira isn't reachable") from None


def jira_issue(key):
    key = str(key or "").strip().upper()
    if not JIRA_KEY.match(key):
        raise Invalid("not a Jira issue key")
    d = _jira_request("/rest/api/3/issue/%s?fields=summary,status,priority,description,assignee,updated" %
                      urllib.parse.quote(key))
    f = d.get("fields") or {}
    desc = f.get("description")
    if isinstance(desc, dict):
        desc = json.dumps(desc)[:4000]
    return {"provider": "jira", "key": key, "title": f.get("summary") or key,
            "status": (f.get("status") or {}).get("name") or "",
            "priority": (f.get("priority") or {}).get("name") or "",
            "description": str(desc or "")[:4000],
            "assignee": (f.get("assignee") or {}).get("displayName") or "",
            "url": jira_config()["base_url"] + "/browse/" + key,
            "updated": f.get("updated") or ""}


def jira_comment(key, text, confirmed=False):
    """External write: add a comment to Jira. Requires confirmed=True from the UI."""
    if not confirmed:
        raise Invalid("confirmation required")
    if not JIRA_KEY.match(str(key or "").upper()):
        raise Invalid("not a Jira issue key")
    text = str(text or "").strip()
    if not text:
        raise Invalid("write a comment first")
    cfg = jira_config()
    from . import secrets
    token = secrets.get_secret("jira-api-token")
    auth = base64.b64encode(("%s:%s" % (cfg["email"], token)).encode()).decode()
    body = json.dumps({"body": {"type": "doc", "version": 1,
                                "content": [{"type": "paragraph",
                                             "content": [{"type": "text", "text": text}]}]}}).encode()
    req = urllib.request.Request(cfg["base_url"] + "/rest/api/3/issue/%s/comment" % key,
                                 data=body, method="POST",
                                 headers={"Authorization": "Basic " + auth, "Content-Type": "application/json",
                                          "Accept": "application/json", "User-Agent": "lfg-desktop/%s" % C.VERSION})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return {"posted": True, "id": (json.loads(r.read().decode()) or {}).get("id")}
    except urllib.error.HTTPError as e:
        raise Invalid("Jira comment failed (%d)" % e.code) from None
    except (urllib.error.URLError, ValueError, OSError):
        raise Invalid("Jira isn't reachable") from None
